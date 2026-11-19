"use client";

import { useEffect, useRef, useState } from "react";
import { Engine3D, type BuffInfo, type BuildInfo, type EngineOptions, type GameResult3D, type Hud3D, type ShopItem, type Upgrade3D } from "@/lib/game/engine3d";
import { addGold, isAdminActive } from "@/lib/game/save3d";
import type { RunReward } from "@/lib/game/progress3d";
import { UpgradeCard, RerollButton } from "./UpgradeCards";
import { BuffIcon, hasBuffIcon } from "./BuffIcons";
import { TraitArt, hasTraitArt } from "./TraitIcons";

type Phase = "playing" | "levelup" | "paused" | "over";

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

const REROLL_MAX = 3; // 강화 선택 새로고침: 한 게임당 총 횟수(엔진 REROLLS_PER_GAME 과 동일)

export default function Game3D({ opts, onExit, onEarnedSilver, sensitivity = 1, onSensitivity, onStageClear, onMiniKill, onResult }: { opts?: EngineOptions; onExit?: () => void; onEarnedSilver?: (n: number) => void; sensitivity?: number; onSensitivity?: (v: number) => void; onStageClear?: () => void; onMiniKill?: () => void; onResult?: (r: GameResult3D) => RunReward | null }) {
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
  const [rollSeq, setRollSeq] = useState(0); // 선택지가 새로 뽑힐 때마다 증가 → 카드 등장 애니메이션 재생
  const rollShownAt = useRef(0);             // 선택지 표시 시각(단축키 오입력 방지)
  const [result, setResult] = useState<GameResult3D | null>(null);
  const [reward, setReward] = useState<RunReward | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [shopItems, setShopItems] = useState<ShopItem[]>([]);
  const [touch, setTouch] = useState(false);
  const [locked, setLocked] = useState(false);
  const [sens, setSens] = useState(sensitivity);
  const [toast, setToast] = useState("");
  const [notice, setNotice] = useState<{ text: string; kind: "legend" | "evolve" | "transcend" } | null>(null);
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
      setToast(hud.survival ? `WAVE ${hud.chapter} · 적이 더 강해집니다` : `CHAPTER ${hud.chapter} · ${hud.mapName}`);
      const id = setTimeout(() => setToast(""), 2200);
      return () => clearTimeout(id);
    }
  }, [hud?.chapter, hud?.mapName, hud?.survival]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), notice.kind === "transcend" ? 4200 : notice.kind === "evolve" ? 3200 : 2600);
    return () => clearTimeout(id);
  }, [notice]);

  const toggleLock = () => { const n = !locked; setLocked(n); engineRef.current?.setCameraLocked(n); };
  const changeSens = (v: number) => { setSens(v); engineRef.current?.setSensitivity(v); onSensitivity?.(v); };
  const isAdmin = isAdminActive(); // 관리자: 보스 즉시 소환 버튼 노출
  const [summoning, setSummoning] = useState(false);
  // 관리자 무적 — 판이 바뀌어도(엔진 재생성) 유지
  const [god, setGod] = useState(false);
  const godRef = useRef(false);
  const toggleGod = () => { const n = !godRef.current; godRef.current = n; setGod(n); engineRef.current?.setGodMode(n); };
  const summonBoss = async () => {
    if (summoning) return;
    setSummoning(true);
    try { await engineRef.current?.spawnBossNow(); } // 보스 GLB 로드 완료까지 대기(절차적 폴백 방지)
    finally { setSummoning(false); }
  };

  // 일시정지 진입 시 현재 카메라 고정 상태 + 보유 버프/능력치 동기화
  const [build, setBuild] = useState<BuildInfo | null>(null);
  useEffect(() => {
    if (phase !== "paused") return;
    setLocked(engineRef.current?.isCameraLocked() ?? false);
    setBuild(engineRef.current?.getBuildInfo() ?? null);
  }, [phase]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setHud(null); setPhase("playing"); setResult(null); setReward(null); setShopOpen(false); awarded.current = false; stageClearedRef.current = false;

    const engine = new Engine3D(host, {
      onHud: (h) => setHud(h),
      onLevelUp: (c) => { setChoices(c); setRerolls(engine.getRerollsLeft()); setRollSeq((n) => n + 1); rollShownAt.current = performance.now(); setPhase("levelup"); },
      onGameOver: (r) => { setResult(r); setPhase("over"); },
      onPause: (paused) => setPhase(paused ? "paused" : "playing"),
      onMiniKill: () => onMiniKill?.(),
      onNotice: (text, kind) => setNotice({ text, kind: kind ?? "legend" }),
    }, opts);
    engineRef.current = engine;
    engine.start();
    if (godRef.current) engine.setGodMode(true);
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
    setReward(onResult?.(result) ?? null); // 랭킹 기록 + 룬 조각 지급
    setCountSilver(0);
    const target = result.gold, dur = 900, t0 = performance.now();
    let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / dur); setCountSilver(Math.floor(target * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [phase, result, onEarnedSilver, onResult]);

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

  // 먼저 playing 으로 돌린 뒤 엔진에 알린다 — 경험치가 넘쳐 연속 레벨업이면 엔진이 곧바로 onLevelUp 을 다시 호출해 levelup 으로 되돌린다.
  const pick = (id: string) => { setPhase("playing"); engineRef.current?.chooseUpgrade(id); };
  const reroll = () => { engineRef.current?.rerollUpgrades(); };
  // 강화 선택 단축키: 1·2·3 = 카드 선택, R = 새로고침 (표시 직후 0.4초는 오입력 방지로 무시)
  useEffect(() => {
    if (phase !== "levelup") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || performance.now() - rollShownAt.current < 400) return;
      if (e.code === "KeyR") { reroll(); return; }
      const i = ["Digit1", "Digit2", "Digit3"].indexOf(e.code);
      if (i >= 0 && choices[i]) pick(choices[i].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, choices]);
  const resume = () => { engineRef.current?.resume(); setShopOpen(false); };
  const restart = () => setRunId((n) => n + 1);
  const openShop = () => { setShopItems(engineRef.current?.getShopItems() ?? []); setShopOpen(true); };
  const buy = (id: string) => { engineRef.current?.buyShopItem(id); setShopItems(engineRef.current?.getShopItems() ?? []); setBuild(engineRef.current?.getBuildInfo() ?? null); };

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
            <StageHeader chapter={hud.chapter} mapName={hud.mapName} survival={hud.survival} />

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
      {notice?.kind === "transcend" && (
        <div className="pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2 px-4">
          <div className="rounded-2xl p-[2px]" style={{ backgroundImage: "linear-gradient(100deg,#ffffff,#bff6ff 25%,#ffc8f0 50%,#9a8aff 75%,#fff2b8)", boxShadow: "0 0 30px rgba(190,246,255,0.7), 0 0 60px rgba(255,190,240,0.4)", animation: "noticePop 0.45s cubic-bezier(0.2,1.4,0.4,1) both" }}>
            <div className="relative flex items-center gap-3 overflow-hidden rounded-[14px] bg-[#0c0a1c]/90 px-7 py-3.5 text-center">
              <span className="pointer-events-none absolute inset-0 opacity-60" style={{ background: "linear-gradient(115deg,transparent 30%,rgba(255,255,255,0.35) 48%,transparent 66%)", animation: "transSweep 1.6s ease-in-out infinite" }} />
              <span className="text-2xl" style={{ backgroundImage: TRANS_GRAD, WebkitBackgroundClip: "text", color: "transparent" }}>✦</span>
              <div className="relative flex flex-col items-start leading-tight">
                <span className="text-[10px] font-black uppercase tracking-[0.4em]" style={{ backgroundImage: TRANS_GRAD, WebkitBackgroundClip: "text", color: "transparent" }}>TRANSCENDENCE</span>
                <span className="text-lg font-black sm:text-2xl" style={{ backgroundImage: TRANS_GRAD, WebkitBackgroundClip: "text", color: "transparent", filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.8))" }}>{notice.text}</span>
              </div>
              <span className="text-2xl" style={{ backgroundImage: TRANS_GRAD, WebkitBackgroundClip: "text", color: "transparent" }}>✦</span>
            </div>
          </div>
          <style>{`@keyframes noticePop{0%{transform:translateY(-16px) scale(0.8);opacity:0}100%{transform:translateY(0) scale(1);opacity:1}}@keyframes transSweep{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}`}</style>
        </div>
      )}
      {notice && notice.kind !== "transcend" && (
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
        <div className="pointer-events-none absolute left-1/2 top-[70px] z-10 flex w-[min(94vw,660px)] -translate-x-1/2 flex-col gap-2 sm:top-[84px]">
          {hud.boss && <FinalBossBar name={hud.boss.name} hp={hud.boss.hp} max={hud.boss.max} />}
          {hud.mini && <div className="mx-auto w-[84%]"><BossBar name={hud.mini.name} hp={hud.mini.hp} max={hud.mini.max} /></div>}
        </div>
      )}

      {/* 조작 안내 */}
      {hud && phase === "playing" && hud.time < 8 && (
        <div className="pointer-events-none absolute bottom-8 left-1/2 z-10 -translate-x-1/2 rounded-full border border-amber-500/40 bg-[#0b1424]/80 px-4 py-2 text-xs font-bold text-amber-100 backdrop-blur sm:text-sm">
          WASD 이동 · Shift 질주 · Space 점프 · 마우스 시점 · 휠 줌 · ESC 메뉴
        </div>
      )}

      {/* 관리자 전용 — 보스 즉시 소환 + 무적 토글 */}
      {isAdmin && phase === "playing" && (
        <div className="pointer-events-none absolute right-3 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-2">
        <button
          onClick={summonBoss}
          disabled={!!hud?.boss || summoning}
          aria-label="보스 즉시 소환 (관리자)"
          className="pointer-events-auto rounded-xl border border-rose-300/60 bg-gradient-to-b from-rose-600/90 to-red-800/90 px-3 py-2.5 text-xs font-black text-white shadow-[0_4px_14px_rgba(0,0,0,0.55),0_0_16px_rgba(244,63,94,0.4)] backdrop-blur transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:grayscale sm:text-sm"
        >
          {summoning ? <>로딩<br />중…</> : <>🐲<br />보스<br />소환</>}
        </button>
        <button
          onClick={toggleGod}
          aria-pressed={god}
          aria-label={`무적 ${god ? "끄기" : "켜기"} (관리자)`}
          title="관리자 무적"
          className={`pointer-events-auto w-full rounded-lg border px-2 py-1 text-[10px] font-black leading-tight shadow-[0_3px_10px_rgba(0,0,0,0.5)] backdrop-blur transition active:scale-95 sm:text-[11px] ${god ? "border-amber-200/80 bg-gradient-to-b from-amber-400/90 to-yellow-600/90 text-[#2a1a00] shadow-[0_0_12px_rgba(251,191,36,0.55)]" : "border-slate-400/50 bg-slate-800/85 text-slate-300 hover:brightness-125"}`}
        >
          무적<br />{god ? "ON" : "OFF"}
        </button>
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

      {/* 레벨업 — 코드로 그린 등급 카드(UpgradeCards.tsx) + 게임당 3회 새로고침 */}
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

            {/* 강화 카드 3장 — key 에 rollSeq 를 넣어 새로 뽑힐 때마다 등장 애니메이션 재생 */}
            <div className="ugc-grid mt-5 sm:mt-7">
              {choices.map((o, i) => <UpgradeCard key={`${rollSeq}-${o.id}`} o={o} index={i} onPick={pick} />)}
            </div>

            {/* 새로고침(리롤) — 한 게임당 3회 */}
            <div className="mt-5 sm:mt-7">
              <RerollButton left={rerolls} max={REROLL_MAX} onClick={reroll} />
            </div>
          </div>
        </div>
      )}

      {/* ESC 일시정지 메뉴 — 고퀄 장식 패널(삼중 금테 + 다크 그라데이션 + 비네트 + 코너 보석) */}
      {phase === "paused" && !shopOpen && (
        <div className="absolute inset-0 z-20 flex justify-center overflow-y-auto bg-black/65 px-4 py-10 backdrop-blur-md">
          {/* 좌: 일시정지 메뉴 / 우: 보유 버프·능력치 (좁은 화면에선 세로로 쌓임) */}
          <div className="my-auto flex w-full max-w-[880px] flex-col items-center gap-7 lg:flex-row lg:items-stretch lg:justify-center">
          <div className="w-full max-w-[380px] shrink-0">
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
          {build && <BuildPanel build={build} />}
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
      {phase === "over" && result && <GameOverPanel result={result} gold={countSilver} reward={reward} onRestart={restart} onExit={() => onExit?.()} />}
    </div>
  );
}

// ===== 판타지 MMORPG HUD 공용 디자인 컴포넌트 =====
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
function StageHeader({ chapter, mapName, channel = "01", survival = false }: { chapter: number; mapName: string; channel?: string; survival?: boolean }) {
  return (
    <div className="relative w-full [container-type:inline-size]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/ui/panel-stage.webp" alt="" draggable={false} className="block w-full select-none" />
      <span className="absolute font-black uppercase leading-none tracking-[0.18em] text-amber-200/80"
        style={{ left: "10.5%", top: "27%", fontSize: "4.3cqw", textShadow: "0 1px 2px #000" }}>{survival ? "SURVIVAL" : "STAGE"}</span>
      <span className="absolute truncate font-black leading-none text-amber-100"
        style={{ left: "10.5%", right: "27%", top: "44%", fontSize: "10cqw", textShadow: "0 2px 3px #000, 0 0 8px rgba(255,200,90,0.35)" }}>
        {survival ? `WAVE ${chapter}` : `${chapter}. ${mapName}`}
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

// 해골 문장(벡터) — 보스바 메달리온·게임오버 엠블럼 공용. eye=눈구멍 안광 색.
function SkullIcon({ className = "", eye = "#ff4a3d" }: { className?: string; eye?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id="skullBone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fffaf0" /><stop offset=".55" stopColor="#d9d2c2" /><stop offset="1" stopColor="#8f8676" /></linearGradient>
      </defs>
      <path d="M32 6C18 6 9 16 9 29c0 8 3.5 13 8 16.5V52a4 4 0 0 0 4 4h3v-5h4v5h8v-5h4v5h3a4 4 0 0 0 4-4v-6.5C51.5 42 55 37 55 29 55 16 46 6 32 6Z" fill="url(#skullBone)" stroke="#2a2118" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M15 20c3-6 9-9.5 17-9.5" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".55" />
      <ellipse cx="22.5" cy="30" rx="6.5" ry="7" fill="#150608" />
      <ellipse cx="41.5" cy="30" rx="6.5" ry="7" fill="#150608" />
      <circle cx="22.5" cy="31" r="2.6" fill={eye} style={{ filter: `drop-shadow(0 0 3px ${eye})` }} />
      <circle cx="41.5" cy="31" r="2.6" fill={eye} style={{ filter: `drop-shadow(0 0 3px ${eye})` }} />
      <path d="M32 37.5l-3.2 6.5h6.4Z" fill="#150608" />
    </svg>
  );
}

// 보스/중간보스 체력바 — 해골 메달리온 + 금장 베벨 프레임 + 잔상(피해 트레일) + 눈금 + 선단 글로우.
// 중간보스 전용(보랏빛 영혼색) — 최종보스는 FinalBossBar. 체력 25% 이하면 채움이 맥동.
const BOSS_BAR_THEME = {
  mini: { tag: "중간보스", fill: "linear-gradient(180deg,#ecc8ff 0%,#b45cf7 36%,#7526cb 70%,#3a0f7c 100%)", glow: "180,92,247", name: "#f0e0ff", chip: "linear-gradient(180deg,#8f3fe0,#44137f)", eye: "#c98bff", plate: "radial-gradient(circle at 35% 30%,#3b1a63,#12071f 75%)", seg: 5 },
} as const;
function BossBar({ name, hp, max }: { name: string; hp: number; max: number }) {
  const pct = Math.max(0, Math.min(100, (hp / max) * 100));
  const low = pct <= 25;
  const t = BOSS_BAR_THEME.mini;
  const label = name.replace(/\s*\(.*?\)\s*/g, "").trim() || name; // "사신 (중간보스)" → "사신" (태그 칩이 대신 표시)
  const gold = "linear-gradient(180deg,#ffe9a8 0%,#d4a742 28%,#7a5718 58%,#b98c33 82%,#f4d58a 100%)";
  return (
    <div className="animate-float relative flex items-center" style={{ filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.6))" }}>
      {/* 메달리온 */}
      <div className={`relative z-10 -mr-2.5 shrink-0 rotate-45 rounded-[7px] p-[2px] h-10 w-10`}
        style={{ backgroundImage: gold, boxShadow: `0 0 14px rgba(${t.glow},0.55), 0 0 0 1px rgba(0,0,0,0.8)` }}>
        <div className="flex h-full w-full items-center justify-center rounded-[5px]" style={{ background: t.plate, boxShadow: "inset 0 2px 4px rgba(0,0,0,0.7), inset 0 0 0 1px rgba(0,0,0,0.6)" }}>
          <SkullIcon className="h-[78%] w-[78%] -rotate-45" eye={t.eye} />
        </div>
      </div>
      <div className="min-w-0 flex-1">
        {/* 이름줄: 태그 칩 + 이름 / 체력 수치 */}
        <div className="mb-[3px] flex items-end justify-between gap-2 pl-4 pr-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 rounded-[3px] px-1.5 py-[1px] text-[9px] font-black leading-[14px] tracking-[0.12em] text-white"
              style={{ background: t.chip, border: "1px solid rgba(255,225,160,0.55)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35)", textShadow: "0 1px 1px rgba(0,0,0,0.8)" }}>{t.tag}</span>
            <span className={`truncate font-black tracking-wide text-[13px]`}
              style={{ color: t.name, textShadow: `0 1px 2px #000, 0 0 10px rgba(${t.glow},0.7)` }}>{label}</span>
          </div>
          <span className="shrink-0 text-[11px] font-black tabular-nums text-white/90 [text-shadow:_0_1px_2px_#000]">
            {Math.ceil(hp).toLocaleString()}<span className="text-white/45"> / {Math.round(max).toLocaleString()}</span>
            <span className="ml-1.5" style={{ color: low ? "#ff6b5e" : "#ffe08a" }}>{Math.ceil(pct)}%</span>
          </span>
        </div>
        {/* 게이지: 금장 베벨 → 트랙 */}
        <div className="rounded-l-sm rounded-r-md p-[2px]" style={{ backgroundImage: gold, boxShadow: "0 0 0 1px rgba(0,0,0,0.85)" }}>
          <div className={`relative overflow-hidden rounded-l-[1px] rounded-r-[4px] h-[13px]`}
            style={{ background: "linear-gradient(180deg,#02040a,#0d1220)", boxShadow: "inset 0 2px 5px rgba(0,0,0,0.95), inset 0 0 0 1px rgba(0,0,0,0.9)" }}>
            {/* 피해 잔상(늦게 따라 줄어듦) */}
            <div className="absolute inset-y-0 left-0 transition-[width] delay-300 duration-700 ease-out" style={{ width: `${pct}%`, background: "linear-gradient(180deg,#fff6d8,#ffc46b)", opacity: 0.85 }} />
            {/* 채움 */}
            <div className={`absolute inset-y-0 left-0 overflow-hidden transition-[width] duration-150 ${low ? "animate-pulse" : ""}`}
              style={{ width: `${pct}%`, background: t.fill, boxShadow: `0 0 12px rgba(${t.glow},0.8)` }}>
              <span className="shine absolute inset-0" />
            </div>
            {/* 선단 글로우 */}
            {pct > 0.5 && pct < 99.5 && (
              <span className="absolute inset-y-0 w-[3px] -translate-x-1/2 transition-[left] duration-150" style={{ left: `${pct}%`, background: "#fff", boxShadow: `0 0 8px 2px rgba(${t.glow},1), 0 0 3px #fff` }} />
            )}
            {/* 상단 광택 + 하단 음영 */}
            <span className="pointer-events-none absolute inset-x-0 top-0 h-[45%]" style={{ background: "linear-gradient(180deg,rgba(255,255,255,0.38),rgba(255,255,255,0.04))" }} />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[30%] bg-black/25" />
            {/* 눈금 */}
            <span className="pointer-events-none absolute inset-0" style={{ backgroundImage: `repeating-linear-gradient(90deg, transparent 0, transparent calc(${100 / t.seg}% - 1.5px), rgba(0,0,0,0.6) calc(${100 / t.seg}% - 1.5px), rgba(0,0,0,0.6) ${100 / t.seg}%)` }} />
          </div>
        </div>
      </div>
    </div>
  );
}

// 최종보스 체력바 — 뿔 달린 해골 문장(회전 오라) + 화살촉형 금장 프레임 + 흐르는 에너지 채움
// + 피해 잔상 + 선단 플레어 + 10칸 눈금 + 50% 각성 마커 + 페이즈 표시. 각성(이름에 "각성") 시 화염색으로 전환.
function FinalBossBar({ name, hp, max }: { name: string; hp: number; max: number }) {
  const pct = Math.max(0, Math.min(100, (hp / max) * 100));
  const low = pct <= 25;
  const enraged = name.includes("각성");
  const label = name.replace(/\s*\(.*?\)\s*/g, "").trim() || name;
  const glow = enraged ? "255,128,40" : "255,62,58";
  const fill = enraged
    ? "linear-gradient(180deg,#fff3c2 0%,#ffb53d 24%,#f4561d 56%,#8c1109 100%)"
    : "linear-gradient(180deg,#ffbdb0 0%,#f5483b 30%,#b4121b 66%,#52050c 100%)";
  const gold = "linear-gradient(180deg,#fff0bd 0%,#e0b34c 24%,#7a5718 55%,#c0923a 80%,#ffe9a8 100%)";
  const arrow = "polygon(0 0, calc(100% - 15px) 0, 100% 50%, calc(100% - 15px) 100%, 0 100%)";
  return (
    <div className="animate-float relative" style={{ filter: "drop-shadow(0 8px 18px rgba(0,0,0,0.7))" }}>
      {/* 이름줄 */}
      <div className="mb-1.5 flex items-center justify-center gap-2.5 pl-12">
        <span className="h-px flex-1" style={{ background: `linear-gradient(90deg,transparent,rgba(${glow},0.8))` }} />
        <span className="shrink-0 rounded-[3px] px-2 py-[1px] text-[9px] font-black leading-[15px] tracking-[0.22em] text-white"
          style={{ background: "linear-gradient(180deg,#e03a2e,#6f0a10)", border: "1px solid rgba(255,225,160,0.7)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.4), 0 0 10px rgba(255,60,50,0.6)", textShadow: "0 1px 1px rgba(0,0,0,0.8)" }}>FINAL BOSS</span>
        <span className="shrink-0 bg-clip-text text-[21px] font-black leading-none tracking-[0.08em] text-transparent"
          style={{ backgroundImage: "linear-gradient(180deg,#fff6dc 10%,#ffd27a 48%,#e2622f 100%)", filter: `drop-shadow(0 2px 1px #000) drop-shadow(0 0 10px rgba(${glow},0.75))` }}>{label}</span>
        {enraged && (
          <span className="shrink-0 animate-pulse rounded-[3px] px-2 py-[1px] text-[10px] font-black leading-[15px] tracking-[0.18em]"
            style={{ color: "#2a0d02", background: "linear-gradient(180deg,#ffe58a,#ff8a1f)", border: "1px solid #fff2c4", boxShadow: "0 0 12px rgba(255,150,40,0.9)" }}>각성</span>
        )}
        <span className="h-px flex-1" style={{ background: `linear-gradient(90deg,rgba(${glow},0.8),transparent)` }} />
      </div>

      <div className="relative flex items-center">
        {/* 문장 */}
        <div className="relative z-10 -mr-5 h-[62px] w-[62px] shrink-0">
          <span aria-hidden className="spinSlow absolute -inset-2 rounded-full opacity-80" style={{ background: `conic-gradient(from 0deg, transparent 0 10%, rgba(${glow},0.9) 18%, transparent 30% 60%, rgba(${glow},0.9) 68%, transparent 80%)`, filter: "blur(5px)" }} />
          <svg viewBox="0 0 64 30" aria-hidden className="absolute -top-[15px] left-1/2 w-[76px] -translate-x-1/2">
            <defs><linearGradient id="hornG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff2c9" /><stop offset=".5" stopColor="#d9a53e" /><stop offset="1" stopColor="#6b4610" /></linearGradient></defs>
            <path d="M23 29C9 27 1 17 3 2c4 10 11 15 23 17z" fill="url(#hornG)" stroke="#2a1a05" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M41 29c14-2 22-12 20-27-4 10-11 15-23 17z" fill="url(#hornG)" stroke="#2a1a05" strokeWidth="1.2" strokeLinejoin="round" />
          </svg>
          <div className="relative h-full w-full rounded-full p-[3px]" style={{ backgroundImage: "linear-gradient(150deg,#fff0bd,#d4a742 30%,#6e4f14 58%,#f4d58a)", boxShadow: `0 0 18px rgba(${glow},0.75), 0 0 0 1px rgba(0,0,0,0.85)` }}>
            <div className="flex h-full w-full items-center justify-center rounded-full" style={{ background: "radial-gradient(circle at 38% 28%,#7a161d,#1c0508 72%)", boxShadow: "inset 0 3px 8px rgba(0,0,0,0.85), inset 0 0 0 1px rgba(0,0,0,0.7)" }}>
              <SkullIcon className="h-[66%] w-[66%]" eye={enraged ? "#ffb02e" : "#ff4a3d"} />
            </div>
          </div>
        </div>

        {/* 게이지 */}
        <div className="min-w-0 flex-1">
          <div className="p-[3px]" style={{ backgroundImage: gold, clipPath: arrow }}>
            <div className="p-[1.5px]" style={{ background: "#05070c", clipPath: arrow }}>
              <div className="relative h-[24px] overflow-hidden" style={{ clipPath: arrow, background: "linear-gradient(180deg,#02040a,#111728)", boxShadow: "inset 0 3px 7px rgba(0,0,0,0.95)" }}>
                {/* 피해 잔상 */}
                <div className="absolute inset-y-0 left-0 transition-[width] delay-300 duration-700 ease-out" style={{ width: `${pct}%`, background: "linear-gradient(180deg,#fffbe6,#ffd27a)", opacity: 0.9 }} />
                {/* 채움 + 흐르는 에너지 */}
                <div className={`absolute inset-y-0 left-0 overflow-hidden transition-[width] duration-150 ${low ? "animate-pulse" : ""}`} style={{ width: `${pct}%`, background: fill, boxShadow: `0 0 16px rgba(${glow},0.9)` }}>
                  <span className="barFlow absolute inset-0" />
                  <span className="shine absolute inset-0" />
                </div>
                {/* 선단 플레어 */}
                {pct > 0.5 && pct < 99.5 && (
                  <span className="absolute inset-y-0 w-[4px] -translate-x-1/2 transition-[left] duration-150" style={{ left: `${pct}%`, background: "#fff", boxShadow: `0 0 14px 4px rgba(${glow},1), 0 0 4px 1px #fff` }} />
                )}
                {/* 광택 / 음영 / 눈금 */}
                <span className="pointer-events-none absolute inset-x-0 top-0 h-[42%]" style={{ background: "linear-gradient(180deg,rgba(255,255,255,0.42),rgba(255,255,255,0.03))" }} />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[28%] bg-black/30" />
                <span className="pointer-events-none absolute inset-0" style={{ backgroundImage: "repeating-linear-gradient(90deg, transparent 0, transparent calc(10% - 1.5px), rgba(0,0,0,0.55) calc(10% - 1.5px), rgba(0,0,0,0.55) 10%)" }} />
                {/* 50% 각성 마커 */}
                {!enraged && <span className="pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2" style={{ background: "linear-gradient(180deg,#fff2c4,#f0a92c)", boxShadow: "0 0 6px rgba(255,200,90,0.9)" }} />}
                {/* 수치 */}
                <span className="absolute inset-0 flex items-center justify-center pl-4 text-[12px] font-black tabular-nums tracking-wide text-white [text-shadow:_0_1px_2px_#000,_0_0_6px_rgba(0,0,0,0.9)]">
                  {Math.ceil(hp).toLocaleString()}<span className="text-white/60">&nbsp;/ {Math.round(max).toLocaleString()}</span>
                </span>
              </div>
            </div>
          </div>
          {/* 하단: 페이즈 / 퍼센트 */}
          <div className="mt-1 flex items-center justify-between pl-7 pr-5 text-[10px] font-black tracking-[0.16em]">
            <span className="flex items-center gap-1.5 text-amber-100/80 [text-shadow:_0_1px_2px_#000]">
              PHASE
              {[1, 2].map((n) => {
                const on = n === 1 || enraged;
                return <span key={n} className="h-[7px] w-[7px] rotate-45" style={{ background: on ? (n === 2 ? "#ff9a2e" : "#ff4a3d") : "rgba(255,255,255,0.15)", border: "1px solid rgba(255,225,160,0.7)", boxShadow: on ? `0 0 7px rgba(${glow},1)` : "none" }} />;
              })}
              {!enraged && <span className="ml-1 font-bold tracking-normal text-white/45">체력 50% 이하 각성</span>}
            </span>
            <span className="tabular-nums [text-shadow:_0_1px_2px_#000]" style={{ color: low ? "#ff6b5e" : "#ffe08a", fontSize: "13px" }}>{Math.ceil(pct)}%</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// 게임 오버 문장 좌우 날개(벡터 깃털 3장). flip=우측.
function WingIcon({ flip = false, className = "" }: { flip?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 120 72" aria-hidden className={className} style={{ transform: flip ? "scaleX(-1)" : undefined, filter: "drop-shadow(0 3px 4px rgba(0,0,0,0.7))" }}>
      <defs><linearGradient id="wingG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3cf" /><stop offset=".45" stopColor="#dba941" /><stop offset="1" stopColor="#6b4610" /></linearGradient></defs>
      <g fill="url(#wingG)" stroke="#2a1a05" strokeWidth="1.2" strokeLinejoin="round">
        <path d="M118 38C88 36 46 28 3 3c24 24 58 42 115 49z" />
        <path d="M118 49C92 50 58 46 20 30c24 19 56 30 98 31z" />
        <path d="M118 59C98 62 72 61 44 51c20 14 46 20 74 17z" />
      </g>
    </svg>
  );
}

const EMBERS = [
  [6, 5, 7.5, 0, 30], [14, 3, 9, 2.2, -18], [23, 6, 6.5, 4.1, 24], [31, 4, 8.5, 1.1, -30], [40, 3, 10, 5.3, 14], [48, 5, 7, 3.2, -12],
  [57, 4, 9.5, 0.6, 26], [65, 6, 6.8, 4.7, -22], [73, 3, 8.2, 2.8, 18], [81, 5, 7.6, 6.1, -26], [89, 4, 9.2, 1.7, 12], [95, 3, 8, 3.9, -16],
] as const; // [left%, size px, 주기 s, 지연 s, 가로 흐름 px]

// 게임 오버 — 불씨 배경 + 날개 달린 해골 문장(회전 광선) + 금장 패널(타이틀/전적/획득 골드/버튼).
function GameOverPanel({ result, gold, reward, onRestart, onExit }: { result: GameResult3D; gold: number; reward: RunReward | null; onRestart: () => void; onExit: () => void }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center overflow-hidden p-4 backdrop-blur-md"
      style={{ background: "radial-gradient(70% 60% at 50% 38%, rgba(110,12,20,0.62), rgba(8,2,4,0.93) 78%)" }}>
      {EMBERS.map(([l, sz, dur, delay, dx]) => (
        <span key={l} aria-hidden className="ember" style={{ left: `${l}%`, width: sz, height: sz, animationDuration: `${dur}s`, animationDelay: `${delay}s`, ["--dx" as string]: `${dx}px` }} />
      ))}
      <div className="animate-float relative w-full max-w-[540px] pt-[52px]">
        {/* 문장: 회전 광선 + 날개 + 해골 */}
        <div className="pointer-events-none absolute left-1/2 top-0 z-10 flex h-[104px] w-[104px] -translate-x-1/2 items-center justify-center">
          <span aria-hidden className="spinSlow absolute -inset-16 rounded-full opacity-70"
            style={{ background: "repeating-conic-gradient(from 0deg, rgba(255,90,70,0.5) 0deg 7deg, transparent 7deg 22deg)", WebkitMaskImage: "radial-gradient(circle, #000 18%, transparent 68%)", maskImage: "radial-gradient(circle, #000 18%, transparent 68%)" }} />
          <WingIcon className="absolute right-[82%] top-[18%] w-[128px]" />
          <WingIcon flip className="absolute left-[82%] top-[18%] w-[128px]" />
          <div className="animate-pop relative h-full w-full rounded-full p-[4px]"
            style={{ backgroundImage: "linear-gradient(150deg,#fff0bd,#d4a742 30%,#6e4f14 58%,#f4d58a)", boxShadow: "0 0 34px rgba(235,50,60,0.75), 0 10px 22px rgba(0,0,0,0.7), 0 0 0 1px rgba(0,0,0,0.8)" }}>
            <div className="flex h-full w-full items-center justify-center rounded-full" style={{ background: "radial-gradient(circle at 38% 28%,#7d171f,#1c0508 72%)", boxShadow: "inset 0 4px 10px rgba(0,0,0,0.85), inset 0 0 0 2px rgba(0,0,0,0.6), inset 0 0 0 3px rgba(244,213,138,0.35)" }}>
              <SkullIcon className="h-[62%] w-[62%]" />
            </div>
          </div>
        </div>

        <OrnatePanel className="px-5 pb-7 pt-[70px] sm:px-8">
          <span aria-hidden className="pointer-events-none absolute -top-10 h-64 w-[130%] blur-2xl" style={{ background: "radial-gradient(50% 50% at 50% 50%, rgba(225,38,52,0.42), transparent 70%)" }} />
          <div className="relative flex items-center gap-3 text-[10px] font-black tracking-[0.5em] text-rose-200/70">
            <span className="h-px w-10" style={{ background: "linear-gradient(90deg,transparent,rgba(254,205,211,0.7))" }} />DEFEATED<span className="h-px w-10" style={{ background: "linear-gradient(90deg,rgba(254,205,211,0.7),transparent)" }} />
          </div>
          {/* 타이틀: 어두운 외곽선 레이어 + 금속 그라데이션 레이어 */}
          <h2 className="relative mt-1 text-[58px] font-black leading-[1.1] tracking-[0.08em]">
            <span aria-hidden className="absolute inset-0" style={{ color: "#1d0206", WebkitTextStroke: "9px #1d0206", filter: "drop-shadow(0 0 18px rgba(240,50,60,0.75))" }}>게임 오버</span>
            <span aria-hidden className="absolute inset-0" style={{ color: "#f4d58a", WebkitTextStroke: "4px #c9963a" }}>게임 오버</span>
            <span className="relative bg-clip-text text-transparent" style={{ backgroundImage: "linear-gradient(180deg,#fff1ec 8%,#ff8a80 36%,#e0202f 62%,#7a0b1a 100%)" }}>게임 오버</span>
          </h2>
          <div className="relative mt-1 text-[13px] font-bold tracking-[0.2em] text-slate-300/75">
            {result.survival ? <>생존 기록 <b className="text-amber-200">{fmtTime(result.time)}</b>{reward?.newBestSurvival && <span className="ml-2 rounded bg-amber-400/90 px-1.5 py-0.5 text-[11px] tracking-normal text-stone-900">신기록!</span>}</> : "영웅이 쓰러졌습니다"}
          </div>
          <OrnateDivider className="relative my-5" />
          <div className="relative grid w-full grid-cols-4 gap-2 text-center">
            <Stat icon="chapter" label={result.survival ? "웨이브" : "챕터"} value={String(result.chapter)} delay={0.1} />
            <Stat icon="level" label="레벨" value={String(result.level)} delay={0.18} />
            <Stat icon="kills" label="처치" value={result.kills.toLocaleString()} delay={0.26} />
            <Stat icon="time" label="생존" value={fmtTime(result.time)} delay={0.34} />
          </div>
          {/* 획득 골드 명판 */}
          <div className="animate-float relative mt-5 w-full rounded-2xl p-[1.5px]" style={{ animationDelay: "0.45s", backgroundImage: "linear-gradient(160deg,#fff0bd,#b98c33 40%,#6e4f14 60%,#f4d58a)", boxShadow: "0 0 26px rgba(240,180,60,0.32), 0 6px 14px rgba(0,0,0,0.5)" }}>
            <div className="relative flex items-center justify-center gap-4 overflow-hidden rounded-[14.5px] px-5 py-3.5" style={{ background: "linear-gradient(180deg,#3a2b11,#1a1307 55%,#0f0b05)", boxShadow: "inset 0 1px 0 rgba(255,236,176,0.3), inset 0 -4px 10px rgba(0,0,0,0.6)" }}>
              <span aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(40% 120% at 34% 50%, rgba(255,200,90,0.28), transparent 70%)" }} />
              <span className="shine pointer-events-none absolute inset-0" />
              <CoinIcon className="relative h-12 w-12 shrink-0" />
              <div className="relative text-left">
                <div className="text-[11px] font-black tracking-[0.24em] text-amber-200/75">획득 골드</div>
                <div className="text-[34px] font-black leading-none tabular-nums text-amber-300" style={{ textShadow: "0 0 16px rgba(255,200,90,0.7), 0 2px 2px rgba(0,0,0,0.9)" }}>+{gold.toLocaleString()}</div>
              </div>
            </div>
          </div>
          {reward && (
            <div className="animate-float relative mt-3 grid w-full grid-cols-3 gap-2 text-center" style={{ animationDelay: "0.5s" }}>
              {[
                { k: "룬 조각", v: `+${reward.shards}`, c: "#e6c2ff", g: "rgba(190,120,255,0.55)" },
                { k: "점수", v: reward.score.toLocaleString(), c: "#ffe7a8", g: "rgba(255,200,90,0.45)" },
                { k: result.survival ? "생존 랭킹" : "점수 랭킹", v: reward.rank ? `#${reward.rank}` : "-", c: "#a8e4ff", g: "rgba(90,200,255,0.5)" },
              ].map((x) => (
                <div key={x.k} className="rounded-xl border border-amber-200/25 px-2 py-2" style={{ background: "linear-gradient(180deg,rgba(40,30,60,0.85),rgba(12,10,20,0.9))", boxShadow: `inset 0 1px 0 rgba(255,255,255,0.08), 0 0 14px ${x.g}` }}>
                  <div className="text-[10px] font-black tracking-[0.2em] text-slate-300/70">{x.k}</div>
                  <div className="mt-0.5 text-lg font-black tabular-nums" style={{ color: x.c, textShadow: `0 0 10px ${x.g}` }}>{x.v}</div>
                </div>
              ))}
            </div>
          )}
          <div className="animate-float relative mt-6 flex w-full justify-center gap-3" style={{ animationDelay: "0.55s" }}>
            <button onClick={onRestart} className="relative flex flex-1 items-center justify-center gap-2 overflow-hidden rounded-xl px-6 py-3.5 text-lg font-black tracking-wide transition-all hover:-translate-y-[1px] hover:brightness-110 active:translate-y-[1px] active:scale-[0.98]"
              style={{ color: "#3a2204", background: "linear-gradient(180deg,#fff0b8 0%,#f7c545 38%,#e09a1c 72%,#a8650c 100%)", border: "1px solid #6e480c", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.75), inset 0 -3px 0 rgba(120,66,6,0.55), 0 6px 16px rgba(0,0,0,0.55), 0 0 20px rgba(247,197,69,0.4)", textShadow: "0 1px 0 rgba(255,244,200,0.7)" }}>
              <span className="shine pointer-events-none absolute inset-0" />
              <svg viewBox="0 0 24 24" className="relative h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 12a8 8 0 1 0 2.600-5.900M4 4v4.500h4.500" /></svg>
              <span className="relative">다시 도전</span>
            </button>
            <button onClick={onExit} className="flex flex-1 items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-lg font-black tracking-wide text-amber-100 transition-all hover:-translate-y-[1px] hover:brightness-125 active:translate-y-[1px] active:scale-[0.98]"
              style={{ background: "linear-gradient(180deg,#2a3857,#0e1626)", border: "1px solid rgba(255,214,130,0.55)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.16), inset 0 -3px 0 rgba(0,0,0,0.45), 0 6px 16px rgba(0,0,0,0.55)", textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 11l8-7 8 7M6.500 9.500V20h11V9.500" /></svg>
              메뉴로
            </button>
          </div>
        </OrnatePanel>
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

// ===== 일시정지 우측: 내 빌드(능력치 + 보유 버프와 중첩 수) =====
const RARITY_UI: Record<BuffInfo["rarity"], { ko: string; c: string; g: string; bg: string }> = {
  legendary: { ko: "전설", c: "#ffd36b", g: "255,190,60", bg: "linear-gradient(150deg,#ffcf5a,#a8610a 55%,#2a1402)" },
  epic: { ko: "에픽", c: "#d9a6ff", g: "190,110,255", bg: "linear-gradient(150deg,#c36cf6,#6a1f9c 55%,#1d0631)" },
  rare: { ko: "레어", c: "#8fd3ff", g: "56,170,255", bg: "linear-gradient(150deg,#4fb4f5,#17578f 55%,#061a31)" },
  common: { ko: "일반", c: "#d5dce6", g: "148,163,184", bg: "linear-gradient(150deg,#aab4c3,#566173 55%,#141a24)" },
};
const KIND_KO: Record<BuffInfo["kind"], string> = { skill: "스킬", stat: "강화", shop: "상점" };
// 상점/특수 강화 → 공용 벡터 아이콘 키
const BUFF_ART: Record<string, string> = { s_hp: "max_hp", s_dmg: "damage", s_haste: "attack_speed", s_speed: "move_speed", s_magnet: "pickup", leg_transcend: "leg_power" };

function BuffArt({ b }: { b: BuffInfo }) {
  if (b.kind === "skill" && hasTraitArt(b.id)) return <TraitArt id={b.id} className="h-full w-full" />;
  const key = BUFF_ART[b.id] ?? b.id;
  return (
    <span className="flex h-full w-full items-center justify-center" style={{ background: `radial-gradient(circle at 34% 24%, rgba(255,255,255,.45), rgba(255,255,255,0) 52%), ${RARITY_UI[b.rarity].bg}` }}>
      {hasBuffIcon(key) ? <BuffIcon o={{ id: key, icon: b.icon }} className="h-[70%] w-[70%]" /> : <span className="text-xl leading-none">{b.icon}</span>}
    </span>
  );
}

function BuildPanel({ build }: { build: BuildInfo }) {
  const total = build.buffs.reduce((s, b) => s + b.stacks, 0);
  const [tip, setTip] = useState<{ b: BuffInfo; x: number; y: number; right: number } | null>(null);
  return (
    <div className="w-full max-w-[460px]">
      <OrnatePanel className="h-full px-4 pb-5 pt-5 sm:px-6">
        {/* 제목 */}
        <div className="flex w-full items-end justify-between">
          <h3 className="bg-clip-text text-[22px] font-black tracking-[0.12em] text-transparent" style={{ backgroundImage: "linear-gradient(180deg,#fff6dc 10%,#f4d58a 50%,#c9963a 100%)", filter: "drop-shadow(0 2px 1px rgba(0,0,0,0.9))" }}>내 빌드</h3>
          <span className="pb-1 text-[11px] font-black tracking-wide text-amber-100/70 [text-shadow:_0_1px_2px_#000]">
            버프 <b className="text-amber-300">{build.buffs.length}</b>종 · 총 스택 <b className="text-amber-300">{total}</b>
          </span>
        </div>
        <OrnateDivider className="my-3" />

        {/* 능력치 */}
        <div className="mb-2 w-full text-left text-[11px] font-black tracking-[0.3em] text-amber-200/70">능력치</div>
        <div className="grid w-full grid-cols-2 gap-1.5">
          {build.stats.map((s) => (
            <div key={s.key} className="flex items-center justify-between rounded-lg px-2.5 py-1.5"
              style={{ background: "linear-gradient(180deg,rgba(44,58,94,0.55),rgba(10,16,30,0.75))", border: "1px solid rgba(243,201,110,0.18)" }}>
              <span className="text-[11px] font-bold text-slate-300/85">{s.label}</span>
              <span className="text-[12px] font-black tabular-nums [text-shadow:_0_1px_2px_#000]" style={{ color: s.up ? "#ffd36b" : "#eef2f7" }}>{s.value}</span>
            </div>
          ))}
        </div>

        <OrnateDivider className="my-4" />

        {/* 보유 버프 + 스택 */}
        <div className="mb-2 w-full text-left text-[11px] font-black tracking-[0.3em] text-amber-200/70">보유 버프</div>
        {build.buffs.length === 0 ? (
          <div className="w-full rounded-xl border border-dashed border-amber-200/20 px-4 py-6 text-center text-xs font-bold text-slate-400">
            아직 얻은 버프가 없습니다<br />레벨업·상자·상점으로 강화를 얻어 보세요
          </div>
        ) : (
          <div className="flex max-h-[44vh] w-full flex-col gap-1.5 overflow-y-auto pr-1 [scrollbar-color:rgba(243,201,110,0.45)_transparent] [scrollbar-width:thin] lg:max-h-[max(150px,calc(100dvh-480px))]">
            {build.buffs.map((b) => {
              const r = RARITY_UI[b.rarity];
              const maxed = b.max > 0 && b.stacks >= b.max;
              const show = (el: HTMLElement) => { const rc = el.getBoundingClientRect(); setTip({ b, x: rc.left, y: rc.top + rc.height / 2, right: rc.right }); };
              return (
                <div key={b.id} className="relative flex items-center gap-2.5 rounded-xl p-1.5 pr-2.5"
                  style={{ background: b.transcended ? "linear-gradient(90deg,rgba(200,240,255,0.28),rgba(255,200,240,0.14) 35%,rgba(14,12,26,0.88) 60%)" : b.evolved ? "linear-gradient(90deg,rgba(255,214,107,0.26),rgba(26,18,6,0.85) 50%)" : `linear-gradient(90deg,rgba(${r.g},0.16),rgba(10,16,30,0.82) 45%)`, border: b.transcended ? "1px solid rgba(230,250,255,0.9)" : b.evolved ? "1px solid rgba(255,220,130,0.75)" : `1px solid rgba(${r.g},0.35)` }}>
                  {/* 아이콘 — 마우스를 올리면 상세 툴팁(터치: 탭) */}
                  <button type="button" aria-label={`${b.title} 상세 보기`}
                    onMouseEnter={(e) => show(e.currentTarget)} onMouseLeave={() => setTip(null)} onFocus={(e) => show(e.currentTarget)} onBlur={() => setTip(null)}
                    onClick={(e) => { if (tip?.b.id === b.id) setTip(null); else show(e.currentTarget); }}
                    className="relative h-11 w-11 shrink-0 cursor-help overflow-hidden rounded-lg transition-transform hover:scale-110 focus:outline-none"
                    style={{ boxShadow: b.transcended ? "0 0 0 2px #ffffff, 0 0 16px rgba(190,246,255,0.95), 0 0 26px rgba(255,190,240,0.6)" : b.evolved ? "0 0 0 2px #ffe08a, 0 0 14px rgba(255,200,90,0.85)" : `0 0 0 1.5px rgba(${r.g},0.85), 0 0 10px rgba(${r.g},0.45)` }}>
                    <BuffArt b={b} />
                    {b.evolved && <span className="pointer-events-none absolute inset-0 shine" />}
                  </button>
                  {/* 이름 · 등급 · 설명 */}
                  <div className="min-w-0 flex-1 text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-black [text-shadow:_0_1px_2px_#000]" style={{ color: b.transcended ? "#f2fcff" : b.evolved ? "#ffe9a8" : "#ffffff" }}>{b.title}</span>
                      {b.transcended
                        ? <span className="shrink-0 rounded px-1 text-[9px] font-black leading-[14px] text-[#1a1030]" style={{ background: TRANS_GRAD }}>초월</span>
                        : b.evolved
                        ? <span className="shrink-0 rounded px-1 text-[9px] font-black leading-[14px] text-[#2a1402]" style={{ background: "linear-gradient(180deg,#fff2b8,#f0b43c)" }}>각성</span>
                        : <span className="shrink-0 rounded px-1 text-[9px] font-black leading-[14px]" style={{ color: r.c, border: `1px solid rgba(${r.g},0.6)` }}>{r.ko}</span>}
                      <span className="shrink-0 text-[9px] font-bold text-slate-400">{KIND_KO[b.kind]}</span>
                    </div>
                    <div className="truncate text-[10.5px] text-slate-400">{b.description}</div>
                  </div>
                  {/* 스택 */}
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[17px] font-black leading-none tabular-nums" style={{ color: maxed ? "#ffd36b" : "#ffffff", textShadow: `0 0 8px rgba(${r.g},0.8), 0 1px 2px #000` }}>
                      ×{b.stacks}
                    </span>
                    {b.max > 0 && b.max <= 10 ? <Pips b={b} /> : (
                      <span className="text-[9px] font-bold text-slate-400">{b.max > 0 ? `최대 ${b.max}` : "무제한"}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </OrnatePanel>
      {tip && <BuffTooltip tip={tip} />}
    </div>
  );
}

// 초월(전설 Lv10) 공통 무지갯빛 백광 그라데이션
const TRANS_GRAD = "linear-gradient(100deg,#ffffff 0%,#bff6ff 28%,#ffd0f4 58%,#fff2b8 100%)";
const STAR = "polygon(50% 0,62% 36%,100% 38%,70% 60%,80% 100%,50% 76%,20% 100%,30% 60%,0 38%,38% 36%)";
// 레벨 칸 — 스킬 특성은 고유 레벨(등급색) · 숙련(청백) · Lv8 각성(금별) · 전설 Lv9 초월 수련(백광) · Lv10 초월(무지갯빛 큰 별)
function Pips({ b, big = false }: { b: BuffInfo; big?: boolean }) {
  const r = RARITY_UI[b.rarity];
  const bl = b.base ?? b.max;
  const s = big ? 8 : 5;
  const skill = b.kind === "skill";
  return (
    <span className="flex items-center" style={{ gap: big ? 5 : 3 }}>
      {[...Array(b.max)].map((_, i) => {
        const on = i < b.stacks;
        const trans = skill && b.max > 8 && i === b.max - 1, beyond = skill && i === 8 && !trans;
        const evo = skill && i === 7, mastery = skill && i >= bl && i < 7;
        const c = trans ? "#ffffff" : beyond ? "#f0e4ff" : evo ? "#ffd66b" : mastery ? "#bfe6ff" : r.c;
        const star = evo || trans, sz = trans ? s + 6 : evo ? s + 3 : s;
        return <span key={i} className={star ? "" : "rotate-45 rounded-[1px]"}
          style={{ width: sz, height: sz, background: on ? (trans ? TRANS_GRAD : c) : "rgba(255,255,255,0.14)", boxShadow: on ? `0 0 ${big ? 8 : 5}px ${trans ? "#bff6ff" : c}` : "none", clipPath: star ? STAR : undefined }} />;
      })}
    </span>
  );
}

// 버프 상세 툴팁 — 아이콘 옆(공간이 넓은 쪽)에 고정 위치로 표시
function BuffTooltip({ tip }: { tip: { b: BuffInfo; x: number; y: number; right: number } }) {
  const { b } = tip; const r = RARITY_UI[b.rarity];
  const W = 320;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const left = tip.x - W - 14 >= 8 ? tip.x - W - 14 : Math.min(vw - W - 8, tip.right + 14);
  const top = Math.max(150, Math.min(vh - 150, tip.y));
  const toneStyle = (t?: string) => t === "trans" ? { chip: TRANS_GRAD, ink: "#1a1030", text: "#f0f9ff" }
    : t === "evo" ? { chip: "linear-gradient(180deg,#fff2b8,#f0b43c)", ink: "#2a1402", text: "#ffe9a8" }
    : t === "next" ? { chip: "rgba(255,255,255,0.08)", ink: "#cbd5e1", text: "#94a3b8" }
    : t === "mastery" ? { chip: "rgba(125,200,255,0.18)", ink: "#bfe6ff", text: "#dbeafe" }
    : { chip: `rgba(${r.g},0.2)`, ink: r.c, text: "#e2e8f0" };
  return (
    <div role="tooltip" className="pointer-events-none fixed z-50" style={{ left, top, width: W, transform: "translateY(-50%)", animation: "tipIn .14s ease-out both" }}>
      <style>{`@keyframes tipIn{from{opacity:0;transform:translateY(-50%) scale(.96)}to{opacity:1;transform:translateY(-50%) scale(1)}}`}</style>
      <div className="rounded-2xl p-[1.5px]" style={{ backgroundImage: b.transcended ? "linear-gradient(160deg,#ffffff,#bff6ff 30%,#ffc8f0 55%,#7a6aff 75%,#fff2b8)" : b.evolved ? "linear-gradient(160deg,#fff2c0,#d9a53e 45%,#6e4f14 70%,#ffe9a8)" : `linear-gradient(160deg,${r.c},rgba(${r.g},0.25) 55%,${r.c})`, boxShadow: `0 18px 40px rgba(0,0,0,0.7), 0 0 22px rgba(${b.transcended ? "190,246,255" : b.evolved ? "255,200,90" : r.g},${b.transcended ? 0.55 : 0.35})` }}>
        <div className="rounded-[15px] px-4 py-3.5" style={{ background: "linear-gradient(180deg,#141d33 0%,#0a1020 60%,#05080f 100%)" }}>
          {/* 헤더 */}
          <div className="flex items-center gap-3">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl" style={{ boxShadow: b.evolved ? "0 0 0 2px #ffe08a, 0 0 16px rgba(255,200,90,0.8)" : `0 0 0 1.5px ${r.c}` }}><BuffArt b={b} /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-black tracking-[0.18em]">
                <span style={{ color: r.c }}>{r.ko}</span><span className="text-slate-500">·</span><span className="text-slate-400">{KIND_KO[b.kind]}</span>
                {b.transcended
                  ? <span className="rounded px-1 leading-[14px] tracking-normal text-[#1a1030]" style={{ background: TRANS_GRAD }}>초월</span>
                  : b.evolved && <span className="rounded px-1 leading-[14px] tracking-normal text-[#2a1402]" style={{ background: "linear-gradient(180deg,#fff2b8,#f0b43c)" }}>각성</span>}
              </div>
              <div className="truncate text-[17px] font-black leading-tight" style={b.transcended
                ? { backgroundImage: TRANS_GRAD, WebkitBackgroundClip: "text", color: "transparent", filter: "drop-shadow(0 1px 1px #000) drop-shadow(0 0 6px rgba(190,246,255,0.6))" }
                : b.evolved
                ? { backgroundImage: "linear-gradient(180deg,#fff8de,#ffd66b 55%,#e09a2c)", WebkitBackgroundClip: "text", color: "transparent", filter: "drop-shadow(0 1px 1px #000)" }
                : { color: "#fff", textShadow: "0 1px 2px #000" }}>{b.title}</div>
              {b.evolved && b.baseTitle && <div className={`text-[10px] font-bold ${b.transcended ? "text-cyan-100/70" : "text-amber-200/60"}`}>{b.baseTitle}에서 {b.transcended ? "초월" : "각성"}</div>}
            </div>
            <div className="text-right">
              <div className="text-[22px] font-black leading-none tabular-nums text-white [text-shadow:_0_1px_2px_#000]">×{b.stacks}</div>
              <div className="mt-0.5 text-[9px] font-bold text-slate-400">{b.max > 0 ? `최대 ${b.max}` : "무제한"}</div>
            </div>
          </div>
          {b.max > 0 && b.max <= 10 && <div className="mt-2.5 flex justify-center"><Pips b={b} big /></div>}
          <div className="my-3 h-px w-full" style={{ background: "linear-gradient(90deg,transparent,rgba(243,201,110,0.5),transparent)" }} />
          {/* 상세 */}
          <div className="flex flex-col gap-2">
            {b.detail.map((d) => {
              const t = toneStyle(d.tone);
              return (
                <div key={d.label} className="flex items-start gap-2">
                  <span className="mt-[1px] shrink-0 rounded px-1.5 text-[9.5px] font-black leading-[16px]" style={{ background: t.chip, color: t.ink }}>{d.tone === "next" ? "🔒 " : ""}{d.label}</span>
                  <span className="text-[11.5px] leading-[1.45]" style={{ color: t.text }}>{d.text}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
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

const STAT_ICONS: Record<string, React.ReactNode> = {
  chapter: <path d="M6 21V4m0 1h11.500l-2.500 3.500 2.500 3.500H6" />,
  level: <path d="M12 3.500l2.600 5.400 5.900.800-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900-4.300-4.100 5.900-.800z" />,
  kills: <path d="M4 4l11 11M20 4L9 15M12.500 17.500l5-5M6.500 12.500l5 5M16 16l4 4M8 16l-4 4" />,
  time: <><circle cx="12" cy="12" r="8.500" /><path d="M12 7.500V12l3 2" /></>,
};
function Stat({ label, value, icon, delay = 0 }: { label: string; value: string; icon: keyof typeof STAT_ICONS; delay?: number }) {
  return (
    <div className="animate-float relative overflow-hidden rounded-xl px-1 pb-2.5 pt-2"
      style={{ animationDelay: `${delay}s`, background: "linear-gradient(180deg,rgba(44,58,94,0.8),rgba(10,16,30,0.92))", border: "1px solid rgba(243,201,110,0.3)", boxShadow: "inset 0 1px 0 rgba(255,236,182,0.18), inset 0 -8px 14px rgba(0,0,0,0.4), 0 4px 10px rgba(0,0,0,0.45)" }}>
      <span aria-hidden className="pointer-events-none absolute inset-x-3 top-0 h-[2px]" style={{ background: "linear-gradient(90deg,transparent,#f4d58a,transparent)" }} />
      <svg viewBox="0 0 24 24" className="mx-auto h-[18px] w-[18px]" fill="none" stroke="#f4cf7a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ filter: "drop-shadow(0 0 4px rgba(244,207,122,0.6))" }}>{STAT_ICONS[icon]}</svg>
      <div className="mt-1.5 text-[26px] font-black leading-none tabular-nums text-white [text-shadow:_0_2px_2px_rgba(0,0,0,0.9)]">{value}</div>
      <div className="mt-1.5 text-[11px] font-bold tracking-widest text-amber-200/70">{label}</div>
    </div>
  );
}
