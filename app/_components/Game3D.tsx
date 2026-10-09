"use client";

import { useEffect, useRef, useState } from "react";
import { Engine3D, type EngineOptions, type GameResult3D, type Hud3D, type ShopItem, type Upgrade3D } from "@/lib/game/engine3d";
import { addGold } from "@/lib/game/save3d";

type Phase = "playing" | "levelup" | "paused" | "over";

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

const RARITY: Record<string, { label: string; border: string; bg: string; glow: string; ribbon: string; badge: string; ring: string; plate: string }> = {
  common: { label: "COMMON", border: "border-slate-500", bg: "bg-gradient-to-b from-slate-800/90 to-slate-900/90", glow: "", ribbon: "bg-slate-600/70 text-slate-200", badge: "bg-slate-700", ring: "ring-slate-400", plate: "linear-gradient(145deg,#7c8aa0,#2b3444)" },
  rare: { label: "RARE", border: "border-sky-400", bg: "bg-gradient-to-b from-sky-900/80 to-slate-900/90", glow: "shadow-[0_0_28px_rgba(56,189,248,0.4)]", ribbon: "bg-sky-500/80 text-white", badge: "bg-sky-600", ring: "ring-sky-300", plate: "linear-gradient(145deg,#56c7f8,#0b4f86)" },
  epic: { label: "EPIC", border: "border-fuchsia-400", bg: "bg-gradient-to-b from-fuchsia-900/80 to-slate-900/90", glow: "shadow-[0_0_32px_rgba(217,70,239,0.5)]", ribbon: "bg-fuchsia-500/80 text-white", badge: "bg-fuchsia-600", ring: "ring-fuchsia-300", plate: "linear-gradient(145deg,#ef7bf5,#7e1a93)" },
  legendary: { label: "LEGENDARY", border: "border-amber-400", bg: "bg-gradient-to-b from-amber-800/80 to-slate-900/90", glow: "shadow-[0_0_40px_rgba(251,191,36,0.6)]", ribbon: "bg-amber-400/90 text-black", badge: "bg-amber-500", ring: "ring-amber-300", plate: "linear-gradient(145deg,#ffd964,#a65a0b)" },
};

export default function Game3D({ opts, onExit, onEarnedSilver, sensitivity = 1, onSensitivity, onStageClear, onMiniKill }: { opts?: EngineOptions; onExit?: () => void; onEarnedSilver?: (n: number) => void; sensitivity?: number; onSensitivity?: (v: number) => void; onStageClear?: () => void; onMiniKill?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine3D | null>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const awarded = useRef(false);
  const [countSilver, setCountSilver] = useState(0);
  const [runId, setRunId] = useState(0);

  const [hud, setHud] = useState<Hud3D | null>(null);
  const [phase, setPhase] = useState<Phase>("playing");
  const [choices, setChoices] = useState<Upgrade3D[]>([]);
  const [result, setResult] = useState<GameResult3D | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopItems, setShopItems] = useState<ShopItem[]>([]);
  const [touch, setTouch] = useState(false);
  const [locked, setLocked] = useState(false);
  const [sens, setSens] = useState(sensitivity);
  const [toast, setToast] = useState("");
  const [notice, setNotice] = useState<{ text: string; kind: "legend" | "evolve" } | null>(null);
  const prevChapter = useRef(1);
  const stageClearedRef = useRef(false);

  // 보스 처치(포탈 등장) 시 1회 스테이지 클리어 처리
  useEffect(() => {
    if (hud?.portal && !stageClearedRef.current) { stageClearedRef.current = true; onStageClear?.(); }
  }, [hud?.portal, onStageClear]);

  useEffect(() => {
    try { setTouch(window.matchMedia("(pointer: coarse)").matches); } catch { setTouch(false); }
  }, []);

  useEffect(() => {
    if (hud && hud.chapter !== prevChapter.current) {
      prevChapter.current = hud.chapter;
      setToast(`CHAPTER ${hud.chapter} · ${hud.mapName}`);
      const id = setTimeout(() => setToast(""), 2200);
      return () => clearTimeout(id);
    }
  }, [hud?.chapter, hud?.mapName]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), notice.kind === "evolve" ? 3200 : 2600);
    return () => clearTimeout(id);
  }, [notice]);

  const toggleLock = () => { const n = !locked; setLocked(n); engineRef.current?.setCameraLocked(n); };
  const changeSens = (v: number) => { setSens(v); engineRef.current?.setSensitivity(v); onSensitivity?.(v); };

  // 일시정지 진입 시 현재 카메라 고정 상태 동기화
  useEffect(() => { if (phase === "paused") setLocked(engineRef.current?.isCameraLocked() ?? false); }, [phase]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setHud(null); setPhase("playing"); setResult(null); setShopOpen(false); awarded.current = false; stageClearedRef.current = false;

    const engine = new Engine3D(host, {
      onHud: (h) => setHud(h),
      onLevelUp: (c) => { setChoices(c); setPhase("levelup"); },
      onGameOver: (r) => { setResult(r); setPhase("over"); },
      onPause: (paused) => setPhase(paused ? "paused" : "playing"),
      onMiniKill: () => onMiniKill?.(),
      onNotice: (text, kind) => setNotice({ text, kind: kind ?? "legend" }),
    }, opts);
    engineRef.current = engine;
    engine.start();
    return () => { engine.destroy(); engineRef.current = null; };
    // opts는 생성 시에만 사용 — 중간에 바뀌어도 엔진을 재생성하지 않음
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  // 게임 오버 → 실버 지급 + 카운트업
  useEffect(() => {
    if (phase !== "over" || !result || awarded.current) return;
    awarded.current = true;
    addGold(result.gold);
    onEarnedSilver?.(result.gold);
    setCountSilver(0);
    const target = result.gold, dur = 900, t0 = performance.now();
    let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / dur); setCountSilver(Math.floor(target * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [phase, result, onEarnedSilver]);

  // 미니맵 그리기
  useEffect(() => {
    const cv = miniRef.current;
    if (!cv || !hud) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const S = cv.width;
    const c = S / 2;
    // 플레이어 중심 + 시점(카메라 yaw) 회전 — 화면 전방이 미니맵 위쪽
    const view = 70; // 미니맵이 보여주는 반경(월드 단위)
    const scale = (S / 2 / view) * 0.92;
    const ca = Math.cos(hud.minimap.yaw), sa = Math.sin(hud.minimap.yaw);
    const px = hud.minimap.px, pz = hud.minimap.pz;
    const R = (S / 2) * 0.92;
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(10,14,24,0.72)"; ctx.fill();
    ctx.clip(); // 원 밖으로 안 넘치게
    // 좌표 변환: 월드 → 플레이어 상대 → 시점 회전 → 화면
    const toScreen = (wx: number, wz: number) => {
      const rx = wx - px, rz = wz - pz;
      const sx = rx * ca - rz * sa, sz = rx * sa + rz * ca;
      return [c + sx * scale, c + sz * scale] as const;
    };
    for (const d of hud.minimap.dots) {
      const [mx, my] = toScreen(d.x, d.z);
      if (d.t === "c") { ctx.fillStyle = "#ffcf4d"; ctx.strokeStyle = "#7a5a10"; ctx.lineWidth = 1; ctx.fillRect(mx - 3, my - 3, 6, 6); ctx.strokeRect(mx - 3, my - 3, 6, 6); continue; }
      if (d.t === "h") { ctx.fillStyle = "#ff3b5c"; ctx.beginPath(); ctx.arc(mx, my, 3, 0, Math.PI * 2); ctx.fill(); continue; }
      if (d.t === "m") { ctx.fillStyle = "#ff4b4b"; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(mx, my, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); continue; }
      ctx.fillStyle = d.t === "b" ? "#ff3b3b" : d.t === "e" ? "#00e5ff" : "#f87171";
      const r = d.t === "b" ? 4 : d.t === "e" ? 2.5 : 1.6;
      ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // 테두리 원
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.stroke();
    // 플레이어(항상 중앙, 위쪽을 향함)
    ctx.fillStyle = "#4ea8ff";
    ctx.beginPath(); ctx.moveTo(c, c - 6); ctx.lineTo(c - 4.5, c + 4.5); ctx.lineTo(c + 4.5, c + 4.5); ctx.closePath(); ctx.fill();
  }, [hud]);

  const pick = (id: string) => { engineRef.current?.chooseUpgrade(id); setPhase("playing"); };
  const resume = () => { engineRef.current?.resume(); setShopOpen(false); };
  const restart = () => setRunId((n) => n + 1);
  const openShop = () => { setShopItems(engineRef.current?.getShopItems() ?? []); setShopOpen(true); };
  const buy = (id: string) => { engineRef.current?.buyShopItem(id); setShopItems(engineRef.current?.getShopItems() ?? []); };

  const hpPct = hud ? Math.max(0, (hud.hp / hud.maxHp) * 100) : 100;
  const xpPct = hud ? (hud.xp / hud.xpToNext) * 100 : 0;
  const isLegendChoice = choices.length > 0 && choices.every((c) => c.rarity === "legendary");

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#0b1020] select-none">
      <div ref={hostRef} className="absolute inset-0 h-full w-full" />

      {/* 미니맵 (철제 레이더 테두리) */}
      <div className="pointer-events-none absolute right-3 top-3 z-10 rounded-full bg-gradient-to-b from-slate-400 to-slate-700 p-[3px] shadow-[0_0_0_2px_rgba(0,0,0,0.7),0_4px_10px_rgba(0,0,0,0.5)]">
        <div className="rounded-full bg-gradient-to-b from-slate-700 to-slate-900 p-[3px]">
          <canvas ref={miniRef} width={150} height={150} className="block rounded-full ring-1 ring-black/60" />
        </div>
        <span className="absolute left-1/2 top-[6px] -translate-x-1/2 text-[9px] font-black text-white/80">N</span>
      </div>
      {hud && (
        <div className="pointer-events-none absolute right-3 top-[176px] z-10 flex w-[162px] flex-wrap justify-center gap-x-2 gap-y-0.5 rounded-lg border border-black/60 bg-black/50 px-2 py-1 text-[9px] font-bold text-slate-200 backdrop-blur">
          <span className="text-rose-300">♥생명력</span>
          <span className="text-amber-300">■상자</span>
          <span className="text-red-400">●자석</span>
        </div>
      )}

      {/* 좌상단 메뉴 버튼 (터치/클릭용) */}
      {phase === "playing" && (
        <button onClick={() => engineRef.current?.togglePause()} className="absolute left-3 top-3 z-20 rounded-lg bg-black/50 px-3 py-1.5 text-xs font-bold text-slate-200 backdrop-blur hover:bg-black/70">
          ⏸ 메뉴 (ESC)
        </button>
      )}

      {/* 전설 전환 / 진화 알림 배너 */}
      {notice && (
        <div className="pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2 px-4">
          <div
            className={`flex items-center gap-2 rounded-2xl border-2 px-6 py-3 text-center shadow-2xl backdrop-blur ${notice.kind === "evolve" ? "border-rose-300 bg-gradient-to-b from-rose-600/90 to-orange-700/90" : "border-amber-300 bg-gradient-to-b from-amber-500/90 to-yellow-600/90"}`}
            style={{ animation: "noticePop 0.35s cubic-bezier(0.2,1.4,0.4,1) both" }}
          >
            <span className="text-2xl">{notice.kind === "evolve" ? "🔥" : "⭐"}</span>
            <div className="flex flex-col items-start leading-tight">
              <span className={`text-[10px] font-black uppercase tracking-[0.3em] ${notice.kind === "evolve" ? "text-rose-100" : "text-amber-900"}`}>{notice.kind === "evolve" ? "EVOLUTION" : "LEGEND UNLOCKED"}</span>
              <span className="text-lg font-black text-white [text-shadow:_0_2px_3px_rgba(0,0,0,0.6)] sm:text-xl">{notice.text}</span>
            </div>
          </div>
          <style>{`@keyframes noticePop{0%{transform:translateY(-16px) scale(0.8);opacity:0}100%{transform:translateY(0) scale(1);opacity:1}}`}</style>
        </div>
      )}

      {/* 챕터 진입 토스트 */}
      {toast && (
        <div className="pointer-events-none absolute left-1/2 top-1/3 z-20 -translate-x-1/2 rounded-2xl bg-fuchsia-600/80 px-8 py-4 text-2xl font-black text-white shadow-2xl backdrop-blur">
          {toast}
        </div>
      )}

      {/* HUD */}
      {hud && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2.5 p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2 pl-28 text-white">
            <HudChip tone="from-fuchsia-700 to-fuchsia-500">CH.{hud.chapter}</HudChip>
            <HudChip tone="from-slate-800 to-slate-700">⏱ {fmtTime(hud.time)}</HudChip>
            <HudChip tone="from-emerald-800 to-emerald-600">🗺 {hud.mapName}</HudChip>
            <HudChip tone="from-rose-800 to-rose-600">☠ {hud.kills}</HudChip>
            <HudChip tone="from-amber-700 to-amber-500">🪙 {hud.gold}</HudChip>
            <HudChip tone="from-yellow-700 to-yellow-500">🔑 {hud.keys}</HudChip>
            {hud.bossIn != null && (
              <HudChip tone={hud.bossIn <= 30 ? "from-red-700 to-red-500 animate-pulse" : "from-purple-800 to-purple-600"}>👹 보스 {fmtTime(hud.bossIn)}</HudChip>
            )}
          </div>

          <div className="flex max-w-xl flex-col gap-2">
            {/* 체력바 */}
            <div className="relative h-7 w-full overflow-hidden rounded-lg border-2 border-black/70 bg-slate-950/80 shadow-[0_2px_0_rgba(0,0,0,0.6)] ring-1 ring-white/10">
              <div className="h-full bg-gradient-to-b from-rose-400 via-red-500 to-red-700 transition-[width] duration-200" style={{ width: `${hpPct}%` }} />
              <span className="absolute inset-0 flex items-center justify-center text-sm font-black text-white [text-shadow:_0_1px_2px_rgba(0,0,0,0.9)]">❤ {hud.hp} / {hud.maxHp}</span>
            </div>
            {/* 경험치바 */}
            <div className="flex items-center gap-2">
              <span className="rounded-md border-2 border-black/70 bg-gradient-to-b from-sky-400 to-sky-600 px-2 py-0.5 text-sm font-black text-white shadow-[0_2px_0_rgba(0,0,0,0.5)]">Lv.{hud.level}</span>
              <div className="h-4 flex-1 overflow-hidden rounded-lg border-2 border-black/70 bg-slate-950/80 shadow-[0_2px_0_rgba(0,0,0,0.6)]">
                <div className="h-full bg-gradient-to-b from-cyan-200 via-sky-400 to-sky-600 transition-[width] duration-150" style={{ width: `${xpPct}%` }} />
              </div>
            </div>
            {/* 궁극기 게이지 (차원 붕괴 등) */}
            {hud.ult && (() => {
              const ready = hud.ult.charge >= hud.ult.max;
              const pct = Math.min(100, (hud.ult.charge / hud.ult.max) * 100);
              return (
                <div className="flex items-center gap-2">
                  <span className={`rounded-md border-2 border-black/70 bg-gradient-to-b px-2 py-0.5 text-[11px] font-black text-white shadow-[0_2px_0_rgba(0,0,0,0.5)] ${ready ? "from-fuchsia-400 to-purple-600 animate-pulse" : "from-violet-500 to-purple-800"}`}>🗡 {hud.ult.name}</span>
                  <div className="relative h-4 flex-1 overflow-hidden rounded-lg border-2 border-black/70 bg-slate-950/80 shadow-[0_2px_0_rgba(0,0,0,0.6)]">
                    <div className={`h-full bg-gradient-to-b transition-[width] duration-150 ${ready ? "from-fuchsia-300 via-fuchsia-400 to-purple-600" : "from-violet-300 via-violet-400 to-purple-700"}`} style={{ width: `${pct}%` }} />
                    <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white [text-shadow:_0_1px_2px_rgba(0,0,0,0.9)]">{ready ? "READY! 자동 발동" : `${hud.ult.charge} / ${hud.ult.max}`}</span>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* 보스 / 중간보스 체력바 — 우측 상단 (미니맵 아래) */}
      {(hud?.boss || hud?.mini) && (
        <div className="pointer-events-none absolute right-3 top-[214px] z-10 flex w-56 flex-col gap-2">
          {hud.boss && (
            <div className="rounded-xl border-2 border-black/70 bg-black/55 p-1.5 shadow-[0_3px_0_rgba(0,0,0,0.5)] backdrop-blur">
              <div className="mb-0.5 truncate text-right text-[11px] font-black tracking-wide text-rose-300">👹 {hud.boss.name}</div>
              <div className="h-4 w-full overflow-hidden rounded-md border border-black/60 bg-black/70">
                <div className="h-full bg-gradient-to-b from-rose-400 to-rose-700 transition-[width] duration-150" style={{ width: `${Math.max(0, (hud.boss.hp / hud.boss.max) * 100)}%` }} />
              </div>
            </div>
          )}
          {hud.mini && (
            <div className="rounded-xl border-2 border-black/70 bg-black/55 p-1.5 shadow-[0_3px_0_rgba(0,0,0,0.5)] backdrop-blur">
              <div className="mb-0.5 truncate text-right text-[11px] font-black tracking-wide text-amber-300">⭐ {hud.mini.name}</div>
              <div className="h-3 w-full overflow-hidden rounded-md border border-black/60 bg-black/70">
                <div className="h-full bg-gradient-to-b from-amber-300 to-amber-600 transition-[width] duration-150" style={{ width: `${Math.max(0, (hud.mini.hp / hud.mini.max) * 100)}%` }} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* 조작 안내 */}
      {hud && phase === "playing" && hud.time < 8 && (
        <div className="pointer-events-none absolute bottom-20 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/60 px-4 py-2 text-xs font-bold text-white backdrop-blur sm:text-sm">
          WASD 이동 · Shift 질주 · Space 점프 · 마우스 시점 · 휠 줌 · ESC 메뉴
        </div>
      )}

      {/* 포탈 안내 */}
      {hud?.portal && phase === "playing" && (
        <div className="pointer-events-none absolute bottom-28 left-1/2 z-10 -translate-x-1/2 animate-pulse rounded-full bg-fuchsia-600/80 px-5 py-2.5 text-base font-black text-white shadow-lg backdrop-blur">
          🌀 보스 처치! 포탈로 들어가 다음 챕터로 →
        </div>
      )}

      {/* 보물상자 안내 */}
      {hud?.chestKind && phase === "playing" && (
        <div className={`pointer-events-none absolute bottom-28 left-1/2 z-10 -translate-x-1/2 rounded-full px-5 py-2.5 text-base font-black text-white shadow-lg backdrop-blur ${hud.chestKind === "gold" ? "bg-amber-500/85" : "bg-slate-400/80"}`}>
          {hud.keys > 0 ? `🔑 ${hud.chestKind === "gold" ? "골드" : "은색"} 상자 — 다가가면 자동으로 열려요` : "🔑 열쇠가 필요합니다 (중간보스 처치)"}
        </div>
      )}

      {/* 스태미나 게이지 */}
      {hud && phase === "playing" && (
        <div className="pointer-events-none absolute bottom-5 left-1/2 z-10 w-56 -translate-x-1/2">
          <div className="mb-1 text-center text-[10px] font-black tracking-widest text-emerald-200/80">⚡ STAMINA (Shift 질주)</div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-black/50 ring-1 ring-white/15">
            <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-300 transition-[width] duration-75" style={{ width: `${Math.round(hud.stamina * 100)}%` }} />
          </div>
        </div>
      )}

      {/* 모바일 조이스틱 + 점프 */}
      {touch && phase === "playing" && (
        <>
          <Joystick onMove={(x, z) => engineRef.current?.setMove(x, z)} />
          <button
            onPointerDown={(e) => { e.preventDefault(); engineRef.current?.pressJump(); }}
            className="absolute bottom-10 right-8 z-20 h-20 w-20 rounded-full bg-sky-500/70 text-sm font-black text-white ring-2 ring-white/30 backdrop-blur active:scale-95"
          >
            점프
          </button>
        </>
      )}

      {/* 레벨업 (고퀄 특성 카드) */}
      {phase === "levelup" && (
        <Overlay>
          <p className={`text-center text-sm font-black uppercase tracking-[0.4em] ${isLegendChoice ? "text-amber-300" : "text-sky-400"}`}>
            <span className="animate-pulse">{isLegendChoice ? "⭐ LEGENDARY CHEST ⭐" : "✦ LEVEL UP ✦"}</span>
          </p>
          <h2 className="mt-1 text-center text-3xl font-black text-white drop-shadow">{isLegendChoice ? "전설 특성을 선택하세요" : "강화를 선택하세요"}</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {choices.map((o) => {
              const r = RARITY[o.rarity];
              return (
                <button key={o.id} onClick={() => pick(o.id)}
                  className={`group relative flex flex-col items-center gap-3 overflow-hidden rounded-2xl border-2 ${r.border} ${r.bg} p-5 text-center transition-all duration-150 hover:-translate-y-1 hover:scale-[1.04] active:scale-95 ${r.glow}`}>
                  <span className={`absolute inset-x-0 top-0 py-1 text-[10px] font-black uppercase tracking-widest ${r.ribbon}`}>{r.label}</span>
                  <span className={`relative mt-6 flex h-20 w-20 items-center justify-center rounded-2xl ring-2 ${r.ring}`}
                    style={{ backgroundImage: `radial-gradient(circle at 34% 26%, rgba(255,255,255,0.6), rgba(255,255,255,0) 52%), ${r.plate}`, boxShadow: "inset 0 3px 5px rgba(255,255,255,0.55), inset 0 -7px 12px rgba(0,0,0,0.5), 0 9px 16px rgba(0,0,0,0.6)" }}>
                    <span className="text-5xl drop-shadow-[0_3px_3px_rgba(0,0,0,0.55)]">{o.icon}</span>
                  </span>
                  <span className="text-lg font-black text-white">{o.title}</span>
                  <span className="text-xs font-medium leading-5 text-slate-200/90">{o.description}</span>
                  <span className={`pointer-events-none absolute -inset-10 translate-x-[-60%] rotate-12 bg-white/10 blur-xl transition-transform duration-500 group-hover:translate-x-[60%]`} />
                </button>
              );
            })}
          </div>
        </Overlay>
      )}

      {/* ESC 일시정지 메뉴 */}
      {phase === "paused" && !shopOpen && (
        <Overlay>
          <h2 className="text-center text-3xl font-black text-white">일시정지</h2>
          {hud && <p className="mt-2 text-center text-sm font-bold text-amber-300">🪙 보유 골드 {hud.gold}</p>}
          <div className="mt-6 flex flex-col gap-3">
            <MenuBtn onClick={resume} className="from-emerald-500 to-teal-400">계속하기 ▶</MenuBtn>
            <MenuBtn onClick={openShop} className="from-amber-500 to-yellow-400">🛒 상점</MenuBtn>
            <MenuBtn onClick={restart} className="from-sky-500 to-cyan-400">다시하기 ↻</MenuBtn>
            <MenuBtn onClick={() => onExit?.()} className="from-slate-600 to-slate-500">나가기 ⏏</MenuBtn>
          </div>

          {/* 설정: 카메라 고정 / 민감도 */}
          <div className="mx-auto mt-6 w-full max-w-sm rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-200">시점</span>
              <button onClick={toggleLock} className={`rounded-lg px-3 py-1.5 text-xs font-black ${locked ? "bg-amber-500 text-black" : "bg-sky-600 text-white"}`}>
                {locked ? "🔒 고정됨" : "🔓 자유"}
              </button>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold text-slate-200">민감도</span>
              <input type="range" min={0.3} max={2.5} step={0.1} value={sens} onChange={(e) => changeSens(parseFloat(e.target.value))} className="flex-1 accent-sky-400" />
              <span className="w-10 text-right text-xs font-black text-sky-300">{sens.toFixed(1)}x</span>
            </div>
          </div>
        </Overlay>
      )}

      {/* 상점 */}
      {phase === "paused" && shopOpen && (
        <Overlay>
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-black text-white">🛒 상점</h2>
            <span className="rounded-full bg-amber-500/20 px-3 py-1 text-sm font-black text-amber-300 ring-1 ring-amber-500/40">🪙 {hud?.gold ?? 0}</span>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {shopItems.map((it) => {
              const maxed = it.level >= it.maxLevel;
              const afford = (hud?.gold ?? 0) >= it.cost;
              return (
                <button key={it.id} disabled={maxed || !afford} onClick={() => buy(it.id)}
                  className={`flex items-center justify-between gap-3 rounded-xl border-2 p-3 text-left transition-all ${maxed ? "border-slate-700 opacity-50" : afford ? "border-amber-500/60 bg-slate-900/80 hover:scale-[1.02] hover:border-amber-300" : "border-slate-700 bg-slate-900/60 opacity-70"}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{it.icon}</span>
                    <div>
                      <div className="text-sm font-black text-white">{it.title} <span className="text-slate-400">Lv.{it.level}</span></div>
                      <div className="text-xs text-slate-400">{it.description}</div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg bg-black/40 px-2 py-1 text-xs font-black text-amber-300">{maxed ? "MAX" : `🪙 ${it.cost}`}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-5 flex justify-center">
            <MenuBtn onClick={() => setShopOpen(false)} className="from-slate-600 to-slate-500">← 뒤로</MenuBtn>
          </div>
        </Overlay>
      )}

      {/* 게임 오버 */}
      {phase === "over" && result && (
        <Overlay>
          <div className="text-center text-5xl">💀</div>
          <h2 className="mt-2 text-center text-4xl font-black text-rose-400">게임 오버</h2>
          <div className="mx-auto mt-6 grid max-w-md grid-cols-5 gap-2 text-center">
            <Stat label="챕터" value={String(result.chapter)} />
            <Stat label="레벨" value={String(result.level)} />
            <Stat label="처치" value={String(result.kills)} />
            <Stat label="골드" value={String(result.gold)} />
            <Stat label="생존" value={fmtTime(result.time)} />
          </div>
          <div className="mx-auto mt-5 w-fit rounded-2xl bg-amber-500/15 px-6 py-3 text-center ring-1 ring-amber-500/40">
            <div className="text-xs font-bold text-amber-200/80">획득 골드</div>
            <div className="text-3xl font-black text-amber-300">🪙 {countSilver}</div>
          </div>
          <div className="mt-6 flex justify-center gap-3">
            <MenuBtn onClick={restart} className="from-sky-500 to-cyan-400">다시 도전</MenuBtn>
            <MenuBtn onClick={() => onExit?.()} className="from-slate-600 to-slate-500">메뉴로</MenuBtn>
          </div>
        </Overlay>
      )}
    </div>
  );
}

function HudChip({ children, tone }: { children: React.ReactNode; tone: string }) {
  return (
    <span className={`rounded-lg border-2 border-black/70 bg-gradient-to-b ${tone} px-2.5 py-1 text-sm font-black text-white shadow-[0_2px_0_rgba(0,0,0,0.5)] [text-shadow:_0_1px_1px_rgba(0,0,0,0.8)]`}>
      {children}
    </span>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="w-full max-w-2xl rounded-3xl border border-white/10 bg-slate-950/90 p-6 shadow-2xl sm:p-8">{children}</div>
    </div>
  );
}

function MenuBtn({ children, onClick, className = "" }: { children: React.ReactNode; onClick: () => void; className?: string }) {
  return (
    <button onClick={onClick} className={`rounded-full bg-gradient-to-r px-8 py-3 text-lg font-black text-white shadow transition-all hover:brightness-110 active:scale-95 ${className}`}>
      {children}
    </button>
  );
}

function Joystick({ onMove }: { onMove: (x: number, z: number) => void }) {
  const base = useRef<HTMLDivElement>(null);
  const active = useRef(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const R = 46;
  const handle = (e: React.PointerEvent) => {
    if (!active.current || !base.current) return;
    const r = base.current.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > R) { dx = (dx / len) * R; dy = (dy / len) * R; }
    setKnob({ x: dx, y: dy });
    onMove(dx / R, -dy / R);
  };
  const start = (e: React.PointerEvent) => { active.current = true; e.currentTarget.setPointerCapture(e.pointerId); handle(e); };
  const end = () => { active.current = false; setKnob({ x: 0, y: 0 }); onMove(0, 0); };
  return (
    <div ref={base} onPointerDown={start} onPointerMove={handle} onPointerUp={end} onPointerCancel={end}
      className="absolute bottom-10 left-8 z-20 h-32 w-32 touch-none rounded-full bg-black/30 ring-2 ring-white/20 backdrop-blur">
      <div style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/50 ring-2 ring-white/40" />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/5 p-3 ring-1 ring-white/5">
      <div className="text-xl font-black text-white">{value}</div>
      <div className="mt-1 text-xs font-bold text-slate-400">{label}</div>
    </div>
  );
}
