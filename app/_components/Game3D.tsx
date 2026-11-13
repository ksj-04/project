"use client";

import { useEffect, useRef, useState } from "react";
import { Engine3D, type EngineOptions, type GameResult3D, type Hud3D, type ShopItem, type Upgrade3D } from "@/lib/game/engine3d";
import { addGold } from "@/lib/game/save3d";
import { BuffIcon } from "./BuffIcons";

type Phase = "playing" | "levelup" | "paused" | "over";

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

// 등급별 색: 크리스탈 프레임(edge=밝은 테두리, deep=깊은 색), 외곽 글로우, 아이콘 보석판.
type Rarity = { label: string; ring: string; plate: string; edge: string; deep: string; glow: string };
// 보내준 프레임 에셋(투명 PNG). legendary는 에셋이 없어 CSS 프레임으로 폴백.
const FRAME_SRC: Record<string, string | null> = {
  common: "/ui/frame-common.webp",
  rare: "/ui/frame-rare.png",
  epic: "/ui/frame-epic.png",
  legendary: null,
};
const RARITY: Record<string, Rarity> = {
  common:    { label: "COMMON",    ring: "ring-slate-300/70",   plate: "linear-gradient(145deg,#aab6c6,#2b3444)", edge: "#cbd5e1", deep: "#334155", glow: "rgba(148,163,184,0.5)" },
  rare:      { label: "RARE",      ring: "ring-sky-300/70",     plate: "linear-gradient(145deg,#56c7f8,#0b4f86)", edge: "#7dd3fc", deep: "#0c4a6e", glow: "rgba(56,189,248,0.6)" },
  epic:      { label: "EPIC",      ring: "ring-fuchsia-300/70", plate: "linear-gradient(145deg,#ef7bf5,#7e1a93)", edge: "#e9a8ff", deep: "#581c87", glow: "rgba(192,132,252,0.6)" },
  legendary: { label: "LEGENDARY", ring: "ring-amber-300/70",   plate: "linear-gradient(145deg,#ffd964,#a65a0b)", edge: "#fcd34d", deep: "#92400e", glow: "rgba(251,191,36,0.65)" },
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
  const [rerolls, setRerolls] = useState(0);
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
      onLevelUp: (c) => { setChoices(c); setRerolls(engine.getRerollsLeft()); setPhase("levelup"); },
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
    const bg = ctx.createRadialGradient(c, c, R * 0.08, c, c, R);
    bg.addColorStop(0, "rgba(22,34,60,0.82)"); bg.addColorStop(1, "rgba(5,9,18,0.92)");
    ctx.fillStyle = bg; ctx.fill();
    ctx.clip(); // 원 밖으로 안 넘치게
    // 거리 링 + 십자선(금색 레이더 그리드)
    ctx.strokeStyle = "rgba(212,175,55,0.18)"; ctx.lineWidth = 1;
    for (const rr of [0.34, 0.68]) { ctx.beginPath(); ctx.arc(c, c, R * rr, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(c, c - R); ctx.lineTo(c, c + R); ctx.moveTo(c - R, c); ctx.lineTo(c + R, c); ctx.stroke();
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
    // 테두리 원(금장)
    ctx.strokeStyle = "rgba(212,175,55,0.55)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.stroke();
    // 플레이어(항상 중앙, 위쪽을 향함)
    ctx.fillStyle = "#4ea8ff";
    ctx.beginPath(); ctx.moveTo(c, c - 6); ctx.lineTo(c - 4.5, c + 4.5); ctx.lineTo(c + 4.5, c + 4.5); ctx.closePath(); ctx.fill();
  }, [hud]);

  const pick = (id: string) => { engineRef.current?.chooseUpgrade(id); setPhase("playing"); };
  const reroll = () => { engineRef.current?.rerollUpgrades(); };
  const resume = () => { engineRef.current?.resume(); setShopOpen(false); };
  const restart = () => setRunId((n) => n + 1);
  const openShop = () => { setShopItems(engineRef.current?.getShopItems() ?? []); setShopOpen(true); };
  const buy = (id: string) => { engineRef.current?.buyShopItem(id); setShopItems(engineRef.current?.getShopItems() ?? []); };

  const hpPct = hud ? Math.max(0, (hud.hp / hud.maxHp) * 100) : 100;
  const xpPct = hud ? (hud.xp / hud.xpToNext) * 100 : 0;
  const staPct = hud ? Math.round(hud.stamina * 100) : 0;
  const isLegendChoice = choices.length > 0 && choices.every((c) => c.rarity === "legendary");
  // 미니맵 나침반 글자 위치(베젤)
  const compass: { d: string; s: React.CSSProperties }[] = [
    { d: "N", s: { top: 4, left: "50%", transform: "translateX(-50%)" } },
    { d: "E", s: { right: 4, top: "50%", transform: "translateY(-50%)" } },
    { d: "S", s: { bottom: 4, left: "50%", transform: "translateX(-50%)" } },
    { d: "W", s: { left: 4, top: "50%", transform: "translateY(-50%)" } },
  ];

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#0b1020] select-none">
      <div ref={hostRef} className="absolute inset-0 h-full w-full" />

      {/* ===== 우측 상단 클러스터: 미니맵 · 스테이지/채널 · 전황 ===== */}
      <div className="pointer-events-none absolute right-2 top-2 z-10 flex w-[124px] flex-col items-end gap-1.5 sm:right-3 sm:top-3 sm:w-[156px]">
        {/* 원형 미니맵(금장 레이더) */}
        <div className="relative">
          <div className="rounded-full bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 p-[2px] shadow-[0_0_0_2px_rgba(0,0,0,0.75),0_6px_16px_rgba(0,0,0,0.55)]">
            <div className="rounded-full bg-gradient-to-b from-[#16233f] to-[#060b14] p-[3px]">
              <div className="rounded-full p-[1px] ring-1 ring-inset ring-amber-300/40">
                <canvas ref={miniRef} width={150} height={150} className="block h-[118px] w-[118px] rounded-full sm:h-[150px] sm:w-[150px]" />
              </div>
            </div>
          </div>
          {compass.map((c) => (
            <span key={c.d} className="pointer-events-none absolute text-[9px] font-black text-amber-100/90 [text-shadow:_0_1px_2px_#000]" style={c.s}>{c.d}</span>
          ))}
        </div>

        {hud && (
          <>
            {/* 스테이지 & 채널 — STAGE 헤더 에셋(덩굴 프레임 + 파란 오브) */}
            <StageHeader chapter={hud.chapter} mapName={hud.mapName} />

            {/* 전황: 처치 · 상자(골드) · 열쇠 · 시간 — 2x2 석판 에셋 */}
            <div className="grid w-full grid-cols-2 gap-1">
              <StatPanel src="/ui/panel-skull.webp" value={hud.kills} color="#ff6565" />
              <StatPanel src="/ui/panel-chest.webp" value={hud.gold} color="#ffd36b" />
              <StatPanel src="/ui/panel-key.webp" value={hud.keys} color="#ffcf55" />
              <StatPanel src="/ui/panel-time.webp" value={fmtTime(hud.time)} color="#eef2f7" />
            </div>

            {/* 보스 타이머 — 용암 프레임 에셋 */}
            {hud.bossIn != null && <BossPanel time={fmtTime(hud.bossIn)} urgent={hud.bossIn <= 30} />}

            {/* 범례 — 사슬 바(생명력·상자·자석 텍스트 내장) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ui/panel-legend.webp" alt="생명력 · 상자 · 자석" draggable={false} className="block w-full select-none" />
          </>
        )}
      </div>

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

      {/* ===== 좌측 상단: 플레이어 유닛 프레임(에셋 HUD) ===== */}
      {hud && (
        <div className="pointer-events-none absolute left-1.5 top-1.5 z-10 w-[258px] [container-type:inline-size] sm:left-3 sm:top-3 sm:w-[384px]">
          <div className="relative">
            {/* 내부 패널(프레임 뒤) */}
            <div className="absolute z-0" style={{ left: "4.3%", right: "4.3%", top: "10.5%", bottom: "10.5%", borderRadius: "1.7cqw", background: "linear-gradient(180deg,#17211a,#0a0f0c)" }} />

            {/* ===== 게이지(프레임 뒤) — 컨테이너=트랙 창 bbox, 프레임 창이 트랙 모양으로 클립 ===== */}
            <div className="absolute z-[1]" style={{ left: "27.25%", width: "65.23%", top: "41%", height: "14.16%" }}>
              <div className="absolute inset-0" style={{ background: "#0a0e0c" }} />
              <div className="absolute inset-y-0 left-0" style={{ width: `${hpPct}%`, background: "linear-gradient(180deg,#ff7a7a,#e01e1e 55%,#8a0f0f)", boxShadow: "inset 0 2px 3px rgba(255,255,255,0.4)" }} />
            </div>
            <div className="absolute z-[1]" style={{ left: "27.25%", width: "65.23%", top: "61.95%", height: "7.08%" }}>
              <div className="absolute inset-0" style={{ background: "#0a0e0c" }} />
              <div className="absolute inset-y-0 left-0" style={{ width: `${xpPct}%`, background: "linear-gradient(180deg,#8fe6ff,#22a6d6 60%,#0e6a9c)" }} />
            </div>
            <div className="absolute z-[1]" style={{ left: "27.34%", width: "65.14%", top: "74.63%", height: "6.78%" }}>
              <div className="absolute inset-0" style={{ background: "#0a0e0c" }} />
              <div className="absolute inset-y-0 left-0" style={{ width: `${staPct}%`, background: "linear-gradient(90deg,#ffd23b,#9be86a 70%,#49d0c0)" }} />
            </div>

            {/* 프레임(트랙이 뚫린 상태) — 흐름에 두어 높이 결정 + 게이지 위를 덮어 트랙 모양으로 노출 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/ui/hud-frame.png" alt="" draggable={false} className="relative z-[2] block h-auto w-full select-none" />

            {/* ===== 상단 오버레이(프레임 위) ===== */}
            <div className="absolute inset-0 z-[3]">
              {/* 레벨(룬 원 중앙) */}
              <div className="absolute left-[15%] top-[48.4%] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center leading-none">
                <span className="font-extrabold tracking-widest text-amber-200/90 [text-shadow:_0_1px_2px_#000]" style={{ fontSize: "1.6cqw" }}>LV</span>
                <span className="font-black text-white [text-shadow:_0_2px_4px_#000,0_0_10px_rgba(255,220,150,0.5)]" style={{ fontSize: "5.2cqw" }}>{hud.level}</span>
              </div>
              {/* 맵 이름 */}
              <div className="absolute left-[27.5%] top-[22%] flex max-w-[48%] -translate-y-1/2 items-center" style={{ gap: "0.8cqw" }}>
                <span className="shrink-0 drop-shadow-[0_1px_2px_#000]" style={{ fontSize: "2.5cqw" }}>🧭</span>
                <span className="truncate font-black text-amber-100 [text-shadow:_0_2px_3px_#000,0_0_10px_rgba(255,200,90,0.4)]" style={{ fontSize: "2.9cqw" }}>{hud.mapName}</span>
              </div>
              {/* ESC 버튼(명판 위) */}
              <button onClick={() => engineRef.current?.togglePause()} aria-label="일시정지"
                className="pointer-events-auto absolute flex items-center justify-center font-black text-slate-100 transition hover:brightness-125"
                style={{ left: "79%", right: "6.4%", top: "15%", bottom: "64%", fontSize: "1.95cqw", letterSpacing: "0.05em", textShadow: "0 1px 2px #000" }}>
                ❚❚ ESC
              </button>
              {/* 체력 수치(프레임 위) */}
              <div className="absolute flex items-center justify-center font-black text-white" style={{ left: "27.25%", width: "65.23%", top: "41%", height: "14.16%", fontSize: "2.3cqw", textShadow: "0 2px 3px #000, 0 0 4px rgba(0,0,0,0.8)", gap: "0.4cqw" }}>❤ {hud.hp} / {hud.maxHp}</div>
              {/* 질주 라벨(프레임 위) */}
              <div className="absolute flex items-center font-black text-white" style={{ left: "27.34%", width: "65.14%", top: "74.63%", height: "6.78%", paddingLeft: "3cqw", fontSize: "1.5cqw", textShadow: "0 1px 2px #000", gap: "0.3cqw" }}>⚡ 질주</div>
            </div>
          </div>

          {/* 궁극기 게이지(차원 붕괴 등) — 프레임 아래 */}
          {hud.ult && (() => {
            const ready = hud.ult!.charge >= hud.ult!.max;
            const pct = Math.min(100, (hud.ult!.charge / hud.ult!.max) * 100);
            return (
              <div className="mt-1 flex items-center gap-1.5 px-1">
                <span className={`shrink-0 rounded border border-black/60 px-1.5 py-0.5 text-[9px] font-black text-white ${ready ? "bg-gradient-to-b from-fuchsia-400 to-purple-600 animate-pulse" : "bg-gradient-to-b from-violet-600 to-purple-800"}`}>🗡 {hud.ult!.name}</span>
                <div className="flex-1">
                  <StatBar pct={pct} grad={ready ? "from-fuchsia-300 to-purple-600" : "from-violet-400 to-purple-700"} h="h-3">
                    <span className="text-[8px]">{ready ? "READY! 자동 발동" : `${hud.ult!.charge} / ${hud.ult!.max}`}</span>
                  </StatBar>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 보스 / 중간보스 체력바 — 상단 중앙(고급 금장 바) */}
      {hud && (hud.boss || hud.mini) && (
        <div className="pointer-events-none absolute left-1/2 top-[70px] z-10 flex w-[min(90vw,560px)] -translate-x-1/2 flex-col gap-1.5 sm:top-[84px]">
          {hud.boss && <BossBar name={hud.boss.name} hp={hud.boss.hp} max={hud.boss.max} big />}
          {hud.mini && <BossBar name={hud.mini.name} hp={hud.mini.hp} max={hud.mini.max} />}
        </div>
      )}

      {/* 조작 안내 */}
      {hud && phase === "playing" && hud.time < 8 && (
        <div className="pointer-events-none absolute bottom-8 left-1/2 z-10 -translate-x-1/2 rounded-full border border-amber-500/40 bg-[#0b1424]/80 px-4 py-2 text-xs font-bold text-amber-100 backdrop-blur sm:text-sm">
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

      {/* 레벨업 — 보내준 프레임/헤더/버튼 에셋으로 구성 */}
      {phase === "levelup" && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center overflow-y-auto bg-black/70 px-4 py-6 backdrop-blur-md">
          <div className="flex w-full max-w-4xl flex-col items-center">
            {/* 헤더 */}
            {isLegendChoice ? (
              <div className="text-center">
                <p className="text-sm font-black uppercase tracking-[0.5em] text-amber-300 [text-shadow:_0_0_12px_rgba(251,191,36,0.8)]"><span className="animate-pulse">⭐ LEGENDARY CHEST ⭐</span></p>
                <h2 className="mt-1 text-3xl font-black tracking-wide text-white [text-shadow:_0_2px_12px_rgba(0,0,0,0.85),_0_0_26px_rgba(251,191,36,0.4)] sm:text-4xl">전설 특성을 선택하세요</h2>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/ui/level-up-title.png" alt="LEVEL UP · 강화를 선택하세요" draggable={false}
                className="h-auto w-full max-w-[520px] select-none drop-shadow-[0_4px_14px_rgba(0,0,0,0.6)]" />
            )}

            {/* 강화 카드 3장 */}
            <div className="mt-4 grid w-full grid-cols-3 gap-3 sm:mt-6 sm:gap-7">
              {choices.map((o) => {
                const r = RARITY[o.rarity];
                const frame = FRAME_SRC[o.rarity];
                return (
                  <button key={o.id} onClick={() => pick(o.id)}
                    className="group relative block w-full transition-transform duration-150 hover:-translate-y-1.5 focus:outline-none active:scale-95">
                    {frame ? (
                      <div className="relative w-full aspect-[4/5]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={frame} alt={r.label} draggable={false}
                          className="absolute inset-0 h-full w-full select-none object-fill transition duration-200 group-hover:brightness-110" />
                        <CardContent o={o} r={r} />
                      </div>
                    ) : (
                      <LegendaryCard o={o} r={r} />
                    )}
                  </button>
                );
              })}
            </div>

            {/* 새로고침(리롤) 버튼 */}
            <button onClick={reroll} disabled={rerolls <= 0} aria-label={`강화 선택 새로고침 · ${rerolls}회 남음`}
              className="group relative mt-4 block transition-transform duration-150 hover:scale-[1.04] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:mt-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/ui/btn-reroll.png" alt="새로고침" draggable={false}
                className="h-auto w-[440px] max-w-[88vw] select-none drop-shadow-[0_4px_12px_rgba(0,0,0,0.55)] transition duration-150 group-hover:brightness-110 group-disabled:grayscale" />
            </button>
          </div>
        </div>
      )}

      {/* ESC 일시정지 메뉴 — 고퀄 장식 패널(삼중 금테 + 다크 그라데이션 + 비네트 + 코너 보석) */}
      {phase === "paused" && !shopOpen && (
        <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-black/65 px-4 py-10 backdrop-blur-md">
          <div className="w-full max-w-[380px]">
            <OrnatePanel className="px-5 pb-6 pt-5 sm:px-7">
              {/* 제목(박스 안 상단) + 뒤 광채 */}
              <div className="relative mb-1 flex w-full flex-col items-center">
                <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-24 -translate-y-1/2"
                  style={{ background: "radial-gradient(58% 120% at 50% 50%, rgba(243,194,96,0.30), transparent 70%)" }} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/ui/title-pause.png" alt="일시정지" draggable={false}
                  className="relative w-[210px] max-w-[70%] select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.7)]" />
              </div>
              <OrnateDivider className="mb-4" />

              {/* 보유 골드 */}
              {hud && <GoldDisplay gold={hud.gold} />}
              {/* 메뉴 버튼 */}
              <div className="mt-4 flex w-full flex-col gap-2.5">
                <BarButton src="/ui/btn-resume.png" alt="계속하기" onClick={resume} />
                <BarButton src="/ui/btn-shop.png" alt="상점" onClick={openShop} />
                <BarButton src="/ui/btn-restart.png" alt="다시하기" onClick={restart} />
                <BarButton src="/ui/btn-exit.png" alt="나가기" onClick={() => onExit?.()} />
              </div>

              <OrnateDivider className="my-5" />
              {/* 설정: 카메라 고정 / 민감도 */}
              <div className="flex w-full flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black text-slate-100 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">시점</span>
                  <button onClick={toggleLock} className={`rounded-lg px-3 py-1.5 text-xs font-black shadow-[0_2px_6px_rgba(0,0,0,0.5)] ${locked ? "bg-amber-500 text-black" : "bg-sky-600 text-white"}`}>
                    {locked ? "🔒 고정됨" : "🔓 자유"}
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-black text-slate-100 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">민감도</span>
                  <input type="range" min={0.3} max={2.5} step={0.1} value={sens} onChange={(e) => changeSens(parseFloat(e.target.value))} className="flex-1 accent-sky-400" />
                  <span className="w-10 text-right text-xs font-black text-sky-300 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">{sens.toFixed(1)}x</span>
                </div>
              </div>
            </OrnatePanel>
          </div>
        </div>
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

// ===== 판타지 MMORPG HUD 공용 디자인 컴포넌트 =====
// 다크 네이비 패널 + 금색 장식 테두리(모서리 금장 스터드)
function Frame({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const corners = ["-left-[3px] -top-[3px]", "-right-[3px] -top-[3px]", "-left-[3px] -bottom-[3px]", "-right-[3px] -bottom-[3px]"];
  return (
    <div className={`relative rounded-lg border-2 border-amber-600/70 bg-gradient-to-b from-[#13203c]/92 to-[#080e1c]/94 shadow-[0_6px_20px_rgba(0,0,0,0.55)] backdrop-blur-sm ${className}`}>
      <span className="pointer-events-none absolute inset-0 rounded-[6px] ring-1 ring-inset ring-amber-300/25" />
      {corners.map((p) => (
        <span key={p} className={`pointer-events-none absolute h-[7px] w-[7px] rotate-45 border border-amber-200/80 bg-amber-400 shadow-[0_0_4px_rgba(251,191,36,0.8)] ${p}`} />
      ))}
      {children}
    </div>
  );
}

// 공용 스탯 바(체력/경험치/스태미나/궁극기) — 그라데이션 채움 + 상단 하이라이트 + 중앙 수치
function StatBar({ pct, grad, h = "h-4", children }: { pct: number; grad: string; h?: string; children?: React.ReactNode }) {
  return (
    <div className={`relative w-full overflow-hidden rounded-md border border-black/70 bg-[#05080f]/85 ring-1 ring-inset ring-amber-300/10 ${h}`}>
      <div className={`h-full bg-gradient-to-b ${grad} transition-[width] duration-200`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 rounded-t-md bg-white/20" />
      {children != null && (
        <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white [text-shadow:_0_1px_2px_rgba(0,0,0,0.95)]">{children}</span>
      )}
    </div>
  );
}

// ===== 우측 HUD: 보내준 석판/프레임 에셋(검정 배경 투명화한 /ui/panel-*.webp) =====
// 아트가 프레임을 그려주므로, 빈 패널 영역에 숫자·텍스트만 % 좌표로 얹는다.

// STAGE 헤더: 덩굴+금속 프레임(좌측 패널에 STAGE/챕터·맵이름) + 우측 파란 오브(CH/채널).
function StageHeader({ chapter, mapName, channel = "01" }: { chapter: number; mapName: string; channel?: string }) {
  return (
    <div className="relative w-full [container-type:inline-size]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/ui/panel-stage.webp" alt="" draggable={false} className="block w-full select-none" />
      <span className="absolute font-black uppercase leading-none tracking-[0.18em] text-amber-200/80"
        style={{ left: "10.5%", top: "27%", fontSize: "4.3cqw", textShadow: "0 1px 2px #000" }}>STAGE</span>
      <span className="absolute truncate font-black leading-none text-amber-100"
        style={{ left: "10.5%", right: "27%", top: "44%", fontSize: "10cqw", textShadow: "0 2px 3px #000, 0 0 8px rgba(255,200,90,0.35)" }}>
        {chapter}. {mapName}
      </span>
      {/* 오브 중앙(이미지 기준 ~86.5%, 50%) */}
      <span className="absolute -translate-x-1/2 font-bold uppercase leading-none tracking-wider text-sky-100/80"
        style={{ left: "81.8%", top: "28%", fontSize: "3.7cqw", textShadow: "0 1px 2px #000" }}>CH</span>
      <span className="absolute -translate-x-1/2 -translate-y-1/2 font-black leading-none text-teal-100"
        style={{ left: "81.8%", top: "50%", fontSize: "8.8cqw", textShadow: "0 2px 3px #000, 0 0 9px rgba(90,225,255,0.6)" }}>{channel}</span>
    </div>
  );
}

// 전황 석판 패널: 좌측에 아이콘(아트에 내장), 우측 빈칸에 수치만 얹는다.
// 숫자가 길면(골드 등) 폰트를 비례 축소해 패널 밖으로 넘치지 않게 한다.
function StatPanel({ src, value, color, maxChars = 4 }: { src: string; value: number | string; color: string; maxChars?: number }) {
  const s = typeof value === "number" ? value.toLocaleString() : value;
  const scale = s.length > maxChars ? maxChars / s.length : 1;
  const fs = scale < 1 ? `calc(21cqw * ${scale})` : "21cqw";
  return (
    <div className="relative w-full [container-type:inline-size]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" draggable={false} className="block w-full select-none" />
      <span className="absolute flex items-center justify-center font-black tabular-nums leading-none"
        style={{ left: "34%", right: "5%", top: 0, bottom: 0, color, fontSize: fs, textShadow: "0 0.05em 0.1em rgba(0,0,0,0.95)" }}>
        {/* 숫자 글리프가 line-height 기준 살짝 위로 뜨는 걸 보정해 시각적 중앙에 맞춤 */}
        <span className="inline-block" style={{ transform: "translateY(5%)" }}>{s}</span>
      </span>
    </div>
  );
}

// 보스 타이머: 용암/악마 프레임. 좌측 악마 아이콘(아트 내장), 우측에 BOSS m:ss.
function BossPanel({ time, urgent }: { time: string; urgent?: boolean }) {
  return (
    <div className={`relative w-full [container-type:inline-size] ${urgent ? "animate-pulse" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/ui/panel-boss.webp" alt="" draggable={false} className="block w-full select-none" />
      <span className="absolute flex items-center justify-center whitespace-nowrap font-black leading-none tracking-wide"
        style={{ left: "25%", right: "5%", top: 0, bottom: 0, fontSize: "10.2cqw", color: urgent ? "#ff5a4a" : "#ff8a3c", textShadow: "0 2px 3px #000, 0 0 10px rgba(255,90,30,0.65)" }}>
        <span className="inline-block" style={{ transform: "translateY(5%)" }}>BOSS {time}</span>
      </span>
    </div>
  );
}

// 보스/중간보스 체력바 — 금장 프레임 + 눈금 + 붉은(보스)/금색(미니) 채움
function BossBar({ name, hp, max, big = false }: { name: string; hp: number; max: number; big?: boolean }) {
  const pct = Math.max(0, (hp / max) * 100);
  return (
    <Frame className={`px-3 ${big ? "py-1.5" : "py-1"}`}>
      <div className={`mb-0.5 text-center font-black tracking-wider ${big ? "text-[13px] text-rose-200" : "text-[11px] text-amber-200"}`}>
        {big ? "👹 " : "⭐ "}{name}
      </div>
      <div className={`relative w-full overflow-hidden rounded border border-black/70 bg-[#05080f]/85 ${big ? "h-4" : "h-3"}`}>
        <div className={`h-full bg-gradient-to-b ${big ? "from-rose-400 via-red-500 to-red-800" : "from-amber-300 to-amber-600"} transition-[width] duration-150`} style={{ width: `${pct}%` }} />
        <span className="pointer-events-none absolute inset-0 top-0 h-1/2 bg-white/15" />
        <div className="pointer-events-none absolute inset-y-0 left-0 flex w-full justify-evenly">
          {[0, 1, 2, 3].map((i) => <span key={i} className="w-px bg-black/35" />)}
        </div>
        {big && <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-white [text-shadow:_0_1px_2px_#000]">{Math.ceil(hp)} / {max}</span>}
      </div>
    </Frame>
  );
}

// 프레임 위에 올리는 카드 내용(아이콘·제목·구분선·설명) — 프레임 비율 기준 % 배치.
function CardContent({ o, r }: { o: Upgrade3D; r: Rarity }) {
  return (
    <div className="absolute inset-0">
      {/* 아이콘 보석판 — 상단 등급 라벨 아래로 내려 배치 */}
      <span className={`absolute left-1/2 top-[23%] flex aspect-square w-[36%] -translate-x-1/2 items-center justify-center rounded-2xl ring-2 ${r.ring}`}
        style={{ backgroundImage: `radial-gradient(circle at 34% 26%, rgba(255,255,255,0.6), rgba(255,255,255,0) 52%), ${r.plate}`, boxShadow: "inset 0 3px 5px rgba(255,255,255,0.55), inset 0 -8px 14px rgba(0,0,0,0.5), 0 9px 16px rgba(0,0,0,0.6)" }}>
        <BuffIcon o={o} className="h-[64%] w-[64%]" />
      </span>
      {/* 제목 */}
      <span className="absolute left-1/2 top-[60%] w-[90%] -translate-x-1/2 text-center font-black leading-tight text-white [text-shadow:_0_1px_3px_rgba(0,0,0,0.9)]"
        style={{ fontSize: "clamp(13px,1.9vw,20px)" }}>{o.title}</span>
      {/* 구분선 */}
      <span className="absolute left-1/2 top-[73.5%] h-px w-[54%] -translate-x-1/2" style={{ background: `linear-gradient(90deg, transparent, ${r.edge}, transparent)`, opacity: 0.6 }} />
      {/* 설명 */}
      <span className="absolute left-1/2 top-[79%] w-[86%] -translate-x-1/2 text-center font-semibold leading-snug text-slate-200/95 [text-shadow:_0_1px_2px_rgba(0,0,0,0.9)]"
        style={{ fontSize: "clamp(10px,1.35vw,13.5px)" }}>{o.description}</span>
    </div>
  );
}

// legendary 등급은 전용 프레임 에셋이 없어 CSS 크리스탈 프레임으로 폴백.
function LegendaryCard({ o, r }: { o: Upgrade3D; r: Rarity }) {
  return (
    <div className="relative w-full aspect-[4/5]">
      <span className="pointer-events-none absolute -inset-1.5 rounded-[1.6rem] opacity-60 blur-xl" style={{ background: `radial-gradient(60% 62% at 50% 42%, ${r.glow}, transparent 72%)` }} />
      <div className="absolute inset-0 rounded-[1.4rem] p-[3px]" style={{ backgroundImage: `linear-gradient(150deg, ${r.edge}, ${r.deep} 42%, #05070f 68%, ${r.edge})`, boxShadow: `0 12px 30px rgba(0,0,0,0.6), 0 0 24px ${r.glow}` }}>
        <div className="relative h-full w-full overflow-hidden rounded-[1.2rem] bg-gradient-to-b from-[#1b140a]/95 to-[#070b16]/97 ring-1 ring-inset ring-white/10">
          <span className="absolute left-1/2 top-2 -translate-x-1/2 px-6 py-1 text-[11px] font-black uppercase tracking-[0.22em] text-white"
            style={{ background: `linear-gradient(90deg, transparent, ${r.deep} 14%, ${r.edge} 50%, ${r.deep} 86%, transparent)`, clipPath: "polygon(12% 0, 88% 0, 100% 50%, 88% 100%, 12% 100%, 0 50%)", textShadow: "0 1px 2px rgba(0,0,0,0.85)" }}>{r.label}</span>
          <CardContent o={o} r={r} />
        </div>
      </div>
    </div>
  );
}

// 고퀄 금화 아이콘(벡터) — 광택·별 음각·림.
function CoinIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.5))" }}>
      <defs>
        <radialGradient id="coinF" cx="0.38" cy="0.32" r="0.78"><stop offset="0" stopColor="#fff6c4" /><stop offset=".5" stopColor="#f7ce51" /><stop offset="1" stopColor="#c6861c" /></radialGradient>
        <linearGradient id="coinR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe9a8" /><stop offset="1" stopColor="#9c6512" /></linearGradient>
      </defs>
      <circle cx="16" cy="16" r="15" fill="url(#coinR)" stroke="#6e480c" strokeWidth="1" />
      <circle cx="16" cy="16" r="11.5" fill="url(#coinF)" stroke="#b8771a" strokeWidth="1" />
      <path d="M16 7.5 l2.3 4.9 5.4 .6 -4 3.7 1.1 5.3 -4.8 -2.7 -4.8 2.7 1.1 -5.3 -4 -3.7 5.4 -.6 Z" fill="#fff4c0" stroke="#b8771a" strokeWidth=".6" strokeLinejoin="round" />
      <ellipse cx="11.5" cy="11" rx="3.2" ry="2" fill="#fff" opacity=".55" transform="rotate(-30 11.5 11)" />
    </svg>
  );
}

// 보유 골드 표시 — 금테 명판 + 금화 + 실시간 수치.
function GoldDisplay({ gold }: { gold: number }) {
  return (
    <div className="mx-auto mt-3 flex w-fit items-center gap-2 rounded-full py-1.5 pl-1.5 pr-5"
      style={{ background: "linear-gradient(180deg,#2a2010,#140f08)", border: "1px solid rgba(255,214,130,0.55)", boxShadow: "inset 0 1px 0 rgba(255,236,176,0.3), inset 0 -2px 6px rgba(0,0,0,0.5), 0 4px 14px rgba(0,0,0,0.5), 0 0 16px rgba(240,180,60,0.28)" }}>
      <CoinIcon className="h-7 w-7 shrink-0" />
      <span className="text-[13px] font-black tracking-wide text-amber-200/90 [text-shadow:_0_1px_2px_rgba(0,0,0,0.9)]">
        보유 골드 <span className="tabular-nums text-amber-300" style={{ fontSize: "15px", textShadow: "0 0 10px rgba(255,200,90,0.6), 0 1px 2px rgba(0,0,0,0.9)" }}>{gold.toLocaleString()}</span>
      </span>
    </div>
  );
}

// 고퀄 장식 패널 — 삼중 금테(폴리시드 골드/다크 림/골드 헤어라인) + 다크 그라데이션 내부
// + 라디얼 비네트 + 상단 광택 + 코너 보석 스터드(발광) + 외곽 앰비언트 글로우.
// className은 내부 컨텐츠 패널의 패딩 등에 적용된다.
function OrnatePanel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const studs: [string, string][] = [
    ["-left-1.5 -top-1.5", "135deg"], ["-right-1.5 -top-1.5", "225deg"],
    ["-left-1.5 -bottom-1.5", "45deg"], ["-right-1.5 -bottom-1.5", "315deg"],
  ];
  return (
    <div className="relative">
      {/* 외곽 앰비언트 글로우 */}
      <span aria-hidden className="pointer-events-none absolute -inset-5 rounded-[34px] opacity-70 blur-2xl"
        style={{ background: "radial-gradient(60% 62% at 50% 36%, rgba(243,194,96,0.26), transparent 72%)" }} />
      {/* 1) 바깥 폴리시드 골드 테 */}
      <div className="relative rounded-[26px] p-[4px] shadow-[0_26px_70px_rgba(0,0,0,0.7),0_0_0_1px_rgba(0,0,0,0.7)]"
        style={{ backgroundImage: "linear-gradient(150deg,#ffe9a8 0%,#d4a742 20%,#8a641f 44%,#5a420f 60%,#b98c33 78%,#ffe9a8 100%)" }}>
        {/* 2) 다크 림 */}
        <div className="rounded-[22px] p-[2px]" style={{ background: "linear-gradient(180deg,#14181f,#05070c)", boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.6)" }}>
          {/* 3) 안쪽 골드 헤어라인 */}
          <div className="rounded-[20px] p-[1.5px]" style={{ backgroundImage: "linear-gradient(160deg,#f4d58a,#9a7024 50%,#f0cf80)" }}>
            {/* 컨텐츠 패널 */}
            <div className={`relative overflow-hidden rounded-[18px] ${className}`}
              style={{ background: "linear-gradient(180deg,#1b2846 0%,#0c1528 52%,#05090f 100%)", boxShadow: "inset 0 2px 0 rgba(255,236,182,0.2), inset 0 0 46px rgba(0,0,0,0.65), inset 0 -26px 50px rgba(0,0,0,0.55)" }}>
              {/* 라디얼 비네트(모서리 어둡게) */}
              <span aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(120% 90% at 50% 20%, transparent 55%, rgba(0,0,0,0.5) 100%)" }} />
              {/* 상단 광택 */}
              <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-24" style={{ background: "linear-gradient(180deg, rgba(255,255,255,0.1), transparent)" }} />
              {/* 내부 헤어라인 */}
              <span aria-hidden className="pointer-events-none absolute inset-[7px] rounded-[13px] ring-1 ring-inset ring-amber-200/20" />
              <div className="relative flex flex-col items-center">{children}</div>
            </div>
          </div>
        </div>
      </div>
      {/* 코너 보석 스터드(발광) */}
      {studs.map(([p, ang]) => (
        <span key={p} aria-hidden className={`pointer-events-none absolute h-4 w-4 rotate-45 rounded-[3px] ${p}`}
          style={{ backgroundImage: `linear-gradient(${ang},#fff2cf,#f0c252 45%,#9c6b18)`, border: "1px solid rgba(70,46,8,0.95)", boxShadow: "0 0 10px rgba(251,191,36,0.75), 0 2px 4px rgba(0,0,0,0.6), inset 0 1px 2px rgba(255,255,255,0.7)" }} />
      ))}
    </div>
  );
}

// 중앙에 작은 보석이 박힌 금색 장식 구분선.
function OrnateDivider({ className = "" }: { className?: string }) {
  return (
    <div className={`flex w-full items-center justify-center ${className}`}>
      <span className="h-px flex-1" style={{ background: "linear-gradient(90deg,transparent,rgba(243,201,110,0.55))" }} />
      <span className="mx-2 h-2 w-2 rotate-45 rounded-[1px]" style={{ backgroundImage: "linear-gradient(135deg,#ffe9a8,#c6861c)", boxShadow: "0 0 7px rgba(251,191,36,0.85), inset 0 1px 1px rgba(255,255,255,0.6)" }} />
      <span className="h-px flex-1" style={{ background: "linear-gradient(90deg,rgba(243,201,110,0.55),transparent)" }} />
    </div>
  );
}

// 일시정지 메뉴용 가로 바 버튼 — 라벨이 이미지에 포함되어 있어 텍스트 오버레이 불필요.
function BarButton({ src, alt, onClick }: { src: string; alt: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={alt}
      className="group relative block w-full transition-transform duration-150 hover:scale-[1.03] active:scale-95 focus:outline-none">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} draggable={false}
        className="h-auto w-full select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)] transition duration-150 group-hover:brightness-110" />
    </button>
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
