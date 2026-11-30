"use client";

import { useEffect, useRef, useState } from "react";
import { Engine3D, type BuffInfo, type BuildInfo, type EngineOptions, type GameResult3D, type Hud3D, type RuneHud, type ShopItem, type Upgrade3D } from "@/lib/game/engine3d";
import { RUNE_SKILL_NAME, type RuneSkillKey } from "@/lib/game/runeSkills";
import { isAdminActive } from "@/lib/game/save3d";
import type { WeeklyChallenge } from "@/lib/game/weekly";
import { TrialHud } from "./WeeklyScenes";
import LoadingScreen, { waitLoadArt, type LoadInfo } from "./LoadingScreen";
import { UI, SceneTitle, Panel, SubHead, Btn, Slot, UiStyles, ShardIcon, TITLE_FONT } from "./mmoUi";
import { chamfer } from "./questUi";
import { SURV_EVENT_BY_ID, type EventHud, type SurvEventKind } from "@/lib/game/mobs";
import { shardsForRun, RUNE_BY_SKILL, type RunReward } from "@/lib/game/progress3d";
import { UpgradeCard, RerollButton } from "./UpgradeCards";
import { BuffIcon, hasBuffIcon } from "./BuffIcons";
import { TraitArt, hasTraitArt } from "./TraitIcons";
import { TutorialGuide, TutHighlight, TutSkipButton, TutSkipConfirm, TutStyles } from "./TutorialUi";
import { TUT_STEPS, type TutFocus } from "@/lib/game/tutorial";
import { t, tj, getLang } from "@/lib/i18n";

type Phase = "playing" | "levelup" | "paused" | "over";

function fmtTime(s: number) {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

const REROLL_MAX = 3; // 강화 선택 새로고침: 한 게임당 총 횟수(엔진 REROLLS_PER_GAME 과 동일)
const TUT_FOCUS_LABEL: Record<TutFocus, string> = { frame: "체력 · 경험치 · 스태미나", minimap: "미니맵", stats: "처치 · 금화 · 열쇠 · 시간" };

// guest: 비회원 체험판 — 서버 기록 없이 한 판. 건너뛰기·나가기·판 종료 후 버튼이 onAuth 로 로그인/회원가입 화면을 연다(다시하기 없음)
export default function Game3D({ opts, challenge, rankLabel, loadInfo, onExit, onEarnedSilver, sensitivity = 1, onSensitivity, onStart, onStageClear, onMiniKill, onResult, onAbandon, onTutorialEnd, guest }: { opts?: EngineOptions; challenge?: WeeklyChallenge | null; rankLabel?: string; loadInfo?: LoadInfo; onExit?: () => void; onEarnedSilver?: (n: number) => void; sensitivity?: number; onSensitivity?: (v: number) => void; onStart?: () => void; onStageClear?: () => void; onMiniKill?: () => void; onResult?: (r: GameResult3D) => Promise<RunReward | null> | RunReward | null; onAbandon?: (s: { kills: number; time: number; survival: boolean }) => void; onTutorialEnd?: (completed: boolean) => void; guest?: { onAuth: (mode: "login" | "signup") => void } }) {
  const tutorial = !!opts?.tutorial;
  const rootRef = useRef<HTMLDivElement>(null);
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
      setToast(hud.survival ? t("WAVE {n} · 적이 더 강해집니다", { n: hud.chapter }) : `CHAPTER ${hud.chapter} · ${t(hud.mapName)}`);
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

  // 로딩 화면 — 엔진이 셰이더 예열·맵 구성을 끝내면(onReady) 걷힌다
  const [ready, setReady] = useState(false);
  const [veilGone, setVeilGone] = useState(false);
  const [load, setLoad] = useState({ p: 0.03, label: "전장 지도를 펼치는 중" });
  // 걷히는 연출(문 안으로 들어가기) 길이만큼 기다렸다가 내린다
  useEffect(() => { if (!ready) return; const id = window.setTimeout(() => setVeilGone(true), loadInfo ? 1250 : 420); return () => window.clearTimeout(id); }, [ready, loadInfo]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setHud(null); setPhase("playing"); setResult(null); setReward(null); setShopOpen(false); awarded.current = false; stageClearedRef.current = false; setReady(false); setVeilGone(false);
    setLoad({ p: 0.03, label: "전장 지도를 펼치는 중" });

    // 엔진 생성(맵 구성 1~2초 동기 작업)은 로딩 화면이 그려진 뒤에 — 클릭으로 시작하면 React 가 화면을 그리기 전에
    // 이펙트를 실행해, 메뉴가 멈춘 채로 보였다. 문 그림 디코드(최대 0.9초) → 두 프레임 뒤면 로딩 화면이 그림까지 다 그려져 있다
    // (이후 애니메이션은 합성 스레드라 엔진이 메인 스레드를 쓰는 동안에도 계속 움직임).
    let engine: Engine3D | null = null, cancelled = false, raf1 = 0, raf2 = 0;
    void (loadInfo ? waitLoadArt(loadInfo.artId) : Promise.resolve()).then(() => { if (!cancelled) raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => {
      if (cancelled) return;
      const eng: Engine3D = new Engine3D(host, {
        onHud: (h) => setHud(h),
        onLevelUp: (c) => { setChoices(c); setRerolls(eng.getRerollsLeft()); setRollSeq((n) => n + 1); rollShownAt.current = performance.now(); setPhase("levelup"); },
        onGameOver: (r) => { setResult(r); setPhase("over"); },
        onPause: (paused) => setPhase(paused ? "paused" : "playing"),
        onMiniKill: () => onMiniKill?.(),
        onNotice: (text, kind) => setNotice({ text, kind: kind ?? "legend" }),
        onReady: () => setReady(true),
        onLoadProgress: (p, label) => setLoad({ p, label }),
      }, opts);
      engine = eng; engineRef.current = eng;
      if (process.env.NODE_ENV !== "production") (window as unknown as { __eng?: unknown }).__eng = eng; // dev: 헤드리스 검증용
      eng.start();
      onStart?.(); // 서버에 판 시작 기록(시작 시각 기준으로 결과를 검증)
      if (godRef.current) eng.setGodMode(true);
    }); }); });
    return () => { cancelled = true; cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); engine?.destroy(); engineRef.current = null; };
    // opts는 생성 시에만 사용 — 중간에 바뀌어도 엔진을 재생성하지 않음
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  // 게임 오버 → 서버가 결과를 검증해 골드·룬 조각 지급 + 랭킹 기록(1회)
  const runIdRef = useRef(runId);
  useEffect(() => { runIdRef.current = runId; }, [runId]);
  useEffect(() => {
    if (phase !== "over" || !result || awarded.current) return;
    awarded.current = true;
    onEarnedSilver?.(result.gold);
    const forRun = runId;
    void Promise.resolve(onResult?.(result) ?? null).then((rw) => { if (runIdRef.current === forRun) setReward(rw); }); // 응답 전에 다시 하기를 눌렀으면 무시
  }, [phase, result, onEarnedSilver, onResult, runId]);
  // 획득 골드 카운트업 — 지급과 분리. (예전엔 같은 이펙트에 있어서, 보상 기록으로 부모가 리렌더되며
  // onResult 가 새 함수가 되면 정리 함수가 애니메이션을 취소하고 awarded 가드로 재시작도 안 돼 "+0"에서 멈췄다)
  useEffect(() => {
    if (phase !== "over" || !result) return;
    const target = result.gold, dur = 900, t0 = performance.now();
    let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - t0) / dur); setCountSilver(Math.round(target * k)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); setCountSilver(target); }; // 중간에 정리돼도 최종값은 보이게
  }, [phase, result]);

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
    // 적·보스는 점, 아이템(상자·생명력·자석)과 포탈은 아이콘 — 아이콘은 점 위에 그려 가려지지 않게
    const icons: typeof hud.minimap.dots = [];
    for (const d of hud.minimap.dots) {
      if (d.t === "c" || d.t === "h" || d.t === "m" || d.t === "p" || d.t === "v") { icons.push(d); continue; }
      const [mx, my] = toScreen(d.x, d.z);
      ctx.fillStyle = d.t === "b" ? "#ff3b3b" : d.t === "e" ? "#00e5ff" : "#f87171";
      const r = d.t === "b" ? 4 : d.t === "e" ? 2.5 : 1.6;
      ctx.beginPath(); ctx.arc(mx, my, r, 0, Math.PI * 2); ctx.fill();
    }
    for (const d of icons) {
      const [mx, my] = toScreen(d.x, d.z);
      // 범위 밖이면 원 테두리 안쪽에 붙여 방향만 표시
      const dx = mx - c, dy = my - c, dl = Math.hypot(dx, dy), lim = R - 8;
      const ix = dl > lim ? c + (dx / dl) * lim : mx, iy = dl > lim ? c + (dy / dl) * lim : my;
      if (d.t === "c") drawMiniChest(ctx, ix, iy, !!d.gold);
      else if (d.t === "h") drawMiniHeart(ctx, ix, iy);
      else if (d.t === "m") drawMiniMagnet(ctx, ix, iy);
      else if (d.t === "v") drawMiniEvent(ctx, ix, iy, d.ev ? SURV_EVENT_BY_ID[d.ev].css : "#ffd45a", performance.now() / 1000);
      else drawMiniPortal(ctx, ix, iy, performance.now() / 1000);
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
  // 끝나지 않은 판을 버릴 때(일시정지 → 다시하기/나가기) 그때까지의 처치·시간을 임무 기록용으로 넘김
  const abandon = () => { if (phase !== "over" && hud && (hud.kills > 0 || hud.time > 0)) onAbandon?.({ kills: hud.kills, time: hud.time, survival: !!hud.survival }); };
  const restart = () => { abandon(); setRunId((n) => n + 1); };
  const openShop = () => { setShopItems(engineRef.current?.getShopItems() ?? []); setShopOpen(true); };
  const buy = (id: string) => { engineRef.current?.buyShopItem(id); setShopItems(engineRef.current?.getShopItems() ?? []); setBuild(engineRef.current?.getBuildInfo() ?? null); };

  // ===== 튜토리얼(훈련장) — 교관 대화창 · 건너뛰기 · 마치기 =====
  const tut = tutorial ? hud?.tut ?? null : null;
  const [skipAsk, setSkipAsk] = useState(false);
  const tutEnded = useRef(false);
  const endTutorial = (completed: boolean) => { if (tutEnded.current) return; tutEnded.current = true; onTutorialEnd?.(completed); };
  const tutLast = !!tut && tut.i >= TUT_STEPS.length - 1;
  const tutNext = () => { if (tutLast) endTutorial(true); else engineRef.current?.tutNext(); };
  // Enter = 다음(설명 단계 · 목표를 이룬 단계) — 마우스가 시점에 묶여 있어도 넘길 수 있게
  useEffect(() => {
    if (!tut || skipAsk || phase !== "playing") return;
    const st = TUT_STEPS[tut.i]; if (!st || (st.goal && !tut.done)) return;
    const k = (e: KeyboardEvent) => { if ((e.code === "Enter" || e.code === "NumpadEnter") && !e.repeat) { e.preventDefault(); tutNext(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const tutFocus = tut ? TUT_STEPS[tut.i]?.focus : undefined;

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
    <div ref={rootRef} className="relative h-[100dvh] w-full overflow-hidden bg-[#0b1020] select-none">
      <div ref={hostRef} className="absolute inset-0 h-full w-full" />

      {/* ===== 우측 상단 클러스터: 미니맵 · 스테이지/채널 · 전황 ===== */}
      <div className="pointer-events-none absolute right-2 top-2 z-10 flex w-[124px] flex-col items-end gap-1.5 sm:right-3 sm:top-3 sm:w-[156px]">
        {/* 원형 미니맵(금장 레이더) */}
        <div className="relative" data-tut="minimap">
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
            <StageHeader chapter={hud.chapter} mapName={hud.mapName} survival={hud.survival} training={tutorial} />

            {/* 전황: 처치 · 상자(골드) · 열쇠 · 시간 — 2x2 석판 에셋 */}
            <div className="grid w-full grid-cols-2 gap-1" data-tut="stats">
              <StatPanel src="/ui/panel-skull.webp" value={hud.kills} color="#ff6565" />
              <StatPanel src="/ui/panel-gold.webp" value={hud.gold} color="#ffd36b" area={{ left: "45%", right: "11%" }} maxChars={4} wide />
              <StatPanel src="/ui/panel-key.webp" value={hud.keys} color="#ffcf55" />
              <StatPanel src="/ui/panel-time.webp" value={fmtTime(hud.time)} color="#eef2f7" />
            </div>

            {/* 보스 타이머 — 용암 프레임 에셋 */}
            {hud.bossIn != null && <BossPanel time={fmtTime(hud.bossIn)} urgent={hud.bossIn <= 30} />}

            {/* 범례 — 사슬 바(생명력·상자·자석 텍스트 내장). 한국어가 아니면 글자가 박힌 그림 대신 같은 톤의 HTML 바 */}
            {getLang() === "ko"
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src="/ui/panel-legend.webp" alt={t("생명력 · 상자 · 자석")} draggable={false} className="block w-full select-none" />
              : <LegendBar />}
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
                <span className="text-lg font-black sm:text-2xl" style={{ backgroundImage: TRANS_GRAD, WebkitBackgroundClip: "text", color: "transparent", filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.8))" }}>{t(notice.text)}</span>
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
              <span className="text-lg font-black text-white [text-shadow:_0_2px_3px_rgba(0,0,0,0.6)] sm:text-xl">{t(notice.text)}</span>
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
          <div className="relative" data-tut="frame">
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
                <span className="truncate font-black text-amber-100 [text-shadow:_0_2px_3px_#000,0_0_10px_rgba(255,200,90,0.4)]" style={{ fontSize: "2.9cqw" }}>{t(hud.mapName)}</span>
              </div>
              {/* ESC 버튼(명판 위) */}
              <button onClick={() => engineRef.current?.togglePause()} aria-label={t("일시정지")}
                className="pointer-events-auto absolute flex items-center justify-center font-black text-slate-100 transition hover:brightness-125"
                style={{ left: "79%", right: "6.4%", top: "15%", bottom: "64%", fontSize: "1.95cqw", letterSpacing: "0.05em", textShadow: "0 1px 2px #000" }}>
                ❚❚ ESC
              </button>
              {/* 체력 수치(프레임 위) */}
              <div className="absolute flex items-center justify-center font-black text-white" style={{ left: "27.25%", width: "65.23%", top: "41%", height: "14.16%", fontSize: "2.3cqw", textShadow: "0 2px 3px #000, 0 0 4px rgba(0,0,0,0.8)", gap: "0.4cqw" }}>❤ {hud.hp} / {hud.maxHp}</div>
              {/* 질주 라벨(프레임 위) */}
              <div className="absolute flex items-center font-black text-white" style={{ left: "27.34%", width: "65.14%", top: "74.63%", height: "6.78%", paddingLeft: "3cqw", fontSize: "1.5cqw", textShadow: "0 1px 2px #000", gap: "0.3cqw" }}>{t("⚡ 질주")}</div>
            </div>
          </div>

          {/* 궁극기 게이지(차원 붕괴 등) — 프레임 아래 */}
          {hud.ult && (() => {
            const ready = hud.ult!.charge >= hud.ult!.max;
            const pct = Math.min(100, (hud.ult!.charge / hud.ult!.max) * 100);
            return (
              <div className="mt-1 flex items-center gap-1.5 px-1">
                <span className={`shrink-0 rounded border border-black/60 px-1.5 py-0.5 text-[9px] font-black text-white ${ready ? "bg-gradient-to-b from-fuchsia-400 to-purple-600 animate-pulse" : "bg-gradient-to-b from-violet-600 to-purple-800"}`}>🗡 {t(hud.ult!.name)}</span>
                <div className="flex-1">
                  <StatBar pct={pct} grad={ready ? "from-fuchsia-300 to-purple-600" : "from-violet-400 to-purple-700"} h="h-3">
                    <span className="text-[8px]">{ready ? t("READY! 자동 발동") : `${hud.ult!.charge} / ${hud.ult!.max}`}</span>
                  </StatBar>
                </div>
              </div>
            );
          })()}
          {/* 룬 스킬 상태(불굴·질주·광란·결계·응급) */}
          {hud.runes && <RuneSkillHud r={hud.runes} />}
          {/* 주간 도전: 이번 판에 걸린 시련(저주·축복) 표식 */}
          {challenge && <TrialHud ch={challenge} />}
          {/* 오래 생존하기: 전장 이벤트 추적 창 */}
          {hud.event && <EventTracker ev={hud.event} />}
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
      {hud && phase === "playing" && hud.time < 8 && !tutorial && (
        <div className="pointer-events-none absolute bottom-8 left-1/2 z-10 -translate-x-1/2 rounded-full border border-amber-500/40 bg-[#0b1424]/80 px-4 py-2 text-xs font-bold text-amber-100 backdrop-blur sm:text-sm">
          {t("WASD 이동 · Shift 질주 · Space 점프 · 마우스 시점 · 휠 줌 · ESC 메뉴")}
        </div>
      )}

      {/* 관리자 전용 — 보스 즉시 소환 + 무적 토글 */}
      {isAdmin && phase === "playing" && (
        <div className="pointer-events-none absolute right-3 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-2">
        <button
          onClick={summonBoss}
          disabled={!!hud?.boss || summoning}
          aria-label={t("보스 즉시 소환 (관리자)")}
          className="pointer-events-auto rounded-xl border border-rose-300/60 bg-gradient-to-b from-rose-600/90 to-red-800/90 px-3 py-2.5 text-xs font-black text-white shadow-[0_4px_14px_rgba(0,0,0,0.55),0_0_16px_rgba(244,63,94,0.4)] backdrop-blur transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:grayscale sm:text-sm"
        >
          {summoning ? <span className="whitespace-pre-line">{t("로딩\n중…")}</span> : <>🐲<br /><span className="whitespace-pre-line">{t("보스\n소환")}</span></>}
        </button>
        <button
          onClick={toggleGod}
          aria-pressed={god}
          aria-label={god ? t("무적 끄기 (관리자)") : t("무적 켜기 (관리자)")}
          title={t("관리자 무적")}
          className={`pointer-events-auto w-full rounded-lg border px-2 py-1 text-[10px] font-black leading-tight shadow-[0_3px_10px_rgba(0,0,0,0.5)] backdrop-blur transition active:scale-95 sm:text-[11px] ${god ? "border-amber-200/80 bg-gradient-to-b from-amber-400/90 to-yellow-600/90 text-[#2a1a00] shadow-[0_0_12px_rgba(251,191,36,0.55)]" : "border-slate-400/50 bg-slate-800/85 text-slate-300 hover:brightness-125"}`}
        >
          {t("무적")}<br />{god ? "ON" : "OFF"}
        </button>
        </div>
      )}

      {/* 포탈 안내 */}
      {hud?.portal && phase === "playing" && (
        <div className="pointer-events-none absolute bottom-28 left-1/2 z-10 -translate-x-1/2 animate-pulse rounded-full bg-fuchsia-600/80 px-5 py-2.5 text-base font-black text-white shadow-lg backdrop-blur">
          {t("🌀 보스 처치! 포탈로 들어가 다음 챕터로 →")}
        </div>
      )}

      {/* 보물상자 안내 */}
      {hud?.chestKind && phase === "playing" && (
        <div className={`pointer-events-none absolute bottom-28 left-1/2 z-10 -translate-x-1/2 rounded-full px-5 py-2.5 text-base font-black text-white shadow-lg backdrop-blur ${hud.chestKind === "gold" ? "bg-amber-500/85" : "bg-slate-400/80"}`}>
          {hud.keys > 0
            ? (hud.chestKind === "gold" ? t("🔑 골드 상자 — 다가가면 자동으로 열려요") : t("🔑 은색 상자 — 다가가면 자동으로 열려요"))
            : t("🔑 열쇠가 필요합니다 (중간보스 처치)")}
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
            {t("점프")}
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
                <h2 className="mt-1 text-3xl font-black tracking-wide text-white [text-shadow:_0_2px_12px_rgba(0,0,0,0.85),_0_0_26px_rgba(251,191,36,0.4)] sm:text-4xl">{t("전설 특성을 선택하세요")}</h2>
              </div>
            ) : getLang() === "ko" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/ui/level-up-title.png" alt={t("LEVEL UP · 강화를 선택하세요")} draggable={false}
                className="h-auto w-full max-w-[520px] select-none drop-shadow-[0_4px_14px_rgba(0,0,0,0.6)]" />
            ) : (
              // 한국어가 아니면 글자가 박힌 제목 그림 대신 같은 구성의 HTML 제목
              <div className="text-center">
                <p className="text-sm font-black uppercase tracking-[0.5em] text-sky-300 [text-shadow:_0_0_12px_rgba(56,189,248,0.8)]">✦ LEVEL UP ✦</p>
                <h2 className="mt-1 text-3xl font-black tracking-wide text-white [text-shadow:_0_2px_12px_rgba(0,0,0,0.85),_0_0_26px_rgba(56,189,248,0.45)] sm:text-4xl">{t("강화를 선택하세요")}</h2>
              </div>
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
                {getLang() === "ko"
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src="/ui/title-pause.png" alt={t("일시정지")} draggable={false}
                      className="relative w-[210px] max-w-[70%] select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.7)]" />
                  // 한국어가 아니면 글자가 박힌 제목 그림 대신 금빛 HTML 제목
                  : <h2 className="relative bg-clip-text py-2 text-center text-[32px] font-black leading-tight tracking-[0.12em] text-transparent"
                      style={{ backgroundImage: "linear-gradient(180deg,#fff6dc 10%,#f4d58a 50%,#c9963a 100%)", filter: "drop-shadow(0 3px 3px rgba(0,0,0,0.9))" }}>{t("일시정지")}</h2>}
              </div>
              <OrnateDivider className="mb-4" />

              {/* 보유 골드 */}
              {hud && <GoldDisplay gold={hud.gold} />}
              {/* 메뉴 버튼 */}
              <div className="mt-4 flex w-full flex-col gap-2.5">
                <BarButton src="/ui/btn-resume.png" tone="teal" alt={t("계속하기")} onClick={resume} />
                <BarButton src="/ui/btn-shop.png" tone="gold" alt={t("상점")} onClick={openShop} />
                {/* 훈련장: 다시하기 없음 · 나가기 = 튜토리얼 건너뛰기(확인 창) / 체험판: 다시하기 없음 · 나가기 = 로그인 화면 */}
                {!tutorial && !guest && <BarButton src="/ui/btn-restart.png" tone="blue" alt={t("다시하기")} onClick={restart} />}
                <BarButton src="/ui/btn-exit.png" tone="iron" alt={tutorial ? t("튜토리얼 건너뛰기") : guest ? t("체험 끝내고 로그인") : t("나가기")} onClick={() => { if (tutorial) { setSkipAsk(true); return; } if (guest) { guest.onAuth("login"); return; } abandon(); onExit?.(); }} />
              </div>

              <OrnateDivider className="my-5" />
              {/* 설정: 카메라 고정 / 민감도 */}
              <div className="flex w-full flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black text-slate-100 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">{t("시점")}</span>
                  <button onClick={toggleLock} className={`rounded-lg px-3 py-1.5 text-xs font-black shadow-[0_2px_6px_rgba(0,0,0,0.5)] ${locked ? "bg-amber-500 text-black" : "bg-sky-600 text-white"}`}>
                    {locked ? t("🔒 고정됨") : t("🔓 자유")}
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-black text-slate-100 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">{t("민감도")}</span>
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
        <ShopPanel items={shopItems} gold={hud?.gold ?? 0} onBuy={buy} onBack={() => setShopOpen(false)} />
      )}

      {/* 튜토리얼 — HUD 강조 테 · 건너뛰기 · 교관 대화창(레벨업·일시정지 중엔 위로 줄여서) · 건너뛰기 확인 */}
      {tutorial && ready && tut && (
        <>
          <TutStyles />
          {tutFocus && phase === "playing" && <TutHighlight sel={`[data-tut="${tutFocus}"]`} rootRef={rootRef} dim={!TUT_STEPS[tut.i].goal} label={t(TUT_FOCUS_LABEL[tutFocus])} />}
          {phase === "playing" && <TutSkipButton onClick={() => setSkipAsk(true)} />}
          <TutorialGuide index={tut.i} prog={tut.prog} done={tut.done} compact={phase !== "playing"} touch={touch} onNext={tutNext} onFinish={() => endTutorial(true)} />
          {skipAsk && <TutSkipConfirm onSkip={() => endTutorial(false)} onCancel={() => setSkipAsk(false)} />}
        </>
      )}

      {/* 비회원 체험 — 건너뛰기(→ 로그인 화면). 로딩 화면(z-60) 위에도 떠서 맵을 다 받기 전에도 건너뛸 수 있다 */}
      {guest && phase === "playing" && <TutSkipButton label={t("건너뛰고 로그인")} z="z-[70]" onClick={() => guest.onAuth("login")} />}

      {/* 게임 오버 */}
      {phase === "over" && result &&<GameOverPanel result={result} gold={countSilver} reward={reward} rankLabel={rankLabel} trial={challenge?.title} onRestart={restart} onExit={() => onExit?.()} guest={guest} />}
      {!veilGone && (loadInfo
        ? <LoadingScreen info={loadInfo} progress={load.p} label={load.label} done={ready} />
        : <LoadingVeil done={ready} tip={LOAD_TIPS[runId % LOAD_TIPS.length]} trial={challenge?.title} />)}
    </div>
  );
}

/** 룬 스킬 표식 — 유닛 프레임 아래 작은 각인 칩(가진 스킬만). 룬 색으로 밝으면 지금 쓸 수 있음/발동 중, 아래 가는 막대 = 충전·중첩 */
function RuneSkillHud({ r }: { r: RuneHud }) {
  const items: { k: RuneSkillKey; on: boolean; fill?: number; tag: string }[] = [];
  if (r.undying != null) items.push({ k: "undying", on: r.undying, tag: r.undying ? t("대기") : t("사용함") });
  if (r.rush != null) items.push({ k: "desperate", on: r.rush, tag: r.rush ? t("발동") : t("대기") });
  if (r.frenzy) items.push({ k: "frenzy", on: r.frenzy.n > 0, fill: r.frenzy.n / r.frenzy.max, tag: `×${r.frenzy.n}` });
  if (r.aegis != null) items.push({ k: "aegis", on: r.aegis >= 1, fill: r.aegis, tag: r.aegis >= 1 ? t("준비") : t("충전") });
  if (r.firstAid != null) items.push({ k: "firstAid", on: r.firstAid >= 1, fill: r.firstAid, tag: r.firstAid >= 1 ? t("준비") : t("충전") });
  return (
    <div className="mt-1 flex flex-wrap gap-1 px-1">
      {items.map((it) => {
        const def = RUNE_BY_SKILL[it.k];
        return (
          <div key={it.k} className={`relative flex items-center gap-1 overflow-hidden rounded-[3px] py-[3px] pl-1 pr-1.5 ${it.k === "desperate" && it.on ? "animate-pulse" : ""}`}
            style={{ background: "rgba(10,9,8,0.82)", border: `1px solid ${it.on ? def.color : "#4a3c28"}`, boxShadow: it.on ? `0 0 8px ${def.glow}` : "none", opacity: it.on ? 1 : 0.72 }}>
            <span className="text-[12px] font-black leading-none" style={{ color: it.on ? def.color : "#7a7265", textShadow: "0 1px 1px #000" }}>{def.glyph}</span>
            <span className="hidden text-[10px] font-bold leading-none text-slate-100 [text-shadow:_0_1px_1px_#000] sm:inline">{t(RUNE_SKILL_NAME[it.k])}</span>
            <span className="text-[9px] font-black leading-none tabular-nums" style={{ color: it.on ? def.color : "#8a8276" }}>{it.tag}</span>
            {it.fill != null && <span className="absolute bottom-0 left-0 h-[2px]" style={{ width: `${Math.min(1, it.fill) * 100}%`, background: def.color, opacity: 0.85 }} />}
          </div>
        );
      })}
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
function StageHeader({ chapter, mapName, channel = "01", survival = false, training = false }: { chapter: number; mapName: string; channel?: string; survival?: boolean; training?: boolean }) {
  return (
    <div className="relative w-full [container-type:inline-size]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/ui/panel-stage.webp" alt="" draggable={false} className="block w-full select-none" />
      <span className="absolute font-black uppercase leading-none tracking-[0.18em] text-amber-200/80"
        style={{ left: "10.5%", top: "27%", fontSize: "4.3cqw", textShadow: "0 1px 2px #000" }}>{training ? "TRAINING" : survival ? "SURVIVAL" : "STAGE"}</span>
      <span className="absolute truncate font-black leading-none text-amber-100"
        style={{ left: "10.5%", right: "27%", top: "44%", fontSize: "10cqw", textShadow: "0 2px 3px #000, 0 0 8px rgba(255,200,90,0.35)" }}>
        {training ? t(mapName) : survival ? `WAVE ${chapter}` : `${chapter}. ${t(mapName)}`}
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
function StatPanel({ src, value, color, maxChars = 4, area, wide = false }: { src: string; value: number | string; color: string; maxChars?: number; area?: { left: string; right: string }; wide?: boolean }) {
  const s = typeof value === "number" ? value.toLocaleString() : value;
  const scale = s.length > maxChars ? maxChars / s.length : 1;
  const fs = scale < 1 ? `calc(21cqw * ${scale})` : "21cqw";
  return (
    <div className="relative w-full [container-type:inline-size]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" draggable={false} className="block w-full select-none" style={wide ? { width: "120%", maxWidth: "none", marginLeft: "-5%" } : undefined} /* wide: 칸보다 살짝 넓게(높이는 옆 석판과 동일) */ />
      <span className="absolute flex items-center justify-center font-black tabular-nums leading-none"
        style={{ left: area?.left ?? "34%", right: area?.right ?? "5%", top: 0, bottom: 0, color, fontSize: fs, textShadow: "0 0.05em 0.1em rgba(0,0,0,0.95)" }}>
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
  const th = BOSS_BAR_THEME.mini;
  const label = t(name.replace(/\s*\(.*?\)\s*/g, "").trim() || name); // "사신 (중간보스)" → "사신" (태그 칩이 대신 표시)
  const gold = "linear-gradient(180deg,#ffe9a8 0%,#d4a742 28%,#7a5718 58%,#b98c33 82%,#f4d58a 100%)";
  return (
    <div className="animate-float relative flex items-center" style={{ filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.6))" }}>
      {/* 메달리온 */}
      <div className={`relative z-10 -mr-2.5 shrink-0 rotate-45 rounded-[7px] p-[2px] h-10 w-10`}
        style={{ backgroundImage: gold, boxShadow: `0 0 14px rgba(${th.glow},0.55), 0 0 0 1px rgba(0,0,0,0.8)` }}>
        <div className="flex h-full w-full items-center justify-center rounded-[5px]" style={{ background: th.plate, boxShadow: "inset 0 2px 4px rgba(0,0,0,0.7), inset 0 0 0 1px rgba(0,0,0,0.6)" }}>
          <SkullIcon className="h-[78%] w-[78%] -rotate-45" eye={th.eye} />
        </div>
      </div>
      <div className="min-w-0 flex-1">
        {/* 이름줄: 태그 칩 + 이름 / 체력 수치 */}
        <div className="mb-[3px] flex items-end justify-between gap-2 pl-4 pr-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 rounded-[3px] px-1.5 py-[1px] text-[9px] font-black leading-[14px] tracking-[0.12em] text-white"
              style={{ background: th.chip, border: "1px solid rgba(255,225,160,0.55)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35)", textShadow: "0 1px 1px rgba(0,0,0,0.8)" }}>{t(th.tag)}</span>
            <span className={`truncate font-black tracking-wide text-[13px]`}
              style={{ color: th.name, textShadow: `0 1px 2px #000, 0 0 10px rgba(${th.glow},0.7)` }}>{label}</span>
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
              style={{ width: `${pct}%`, background: th.fill, boxShadow: `0 0 12px rgba(${th.glow},0.8)` }}>
              <span className="shine absolute inset-0" />
            </div>
            {/* 선단 글로우 */}
            {pct > 0.5 && pct < 99.5 && (
              <span className="absolute inset-y-0 w-[3px] -translate-x-1/2 transition-[left] duration-150" style={{ left: `${pct}%`, background: "#fff", boxShadow: `0 0 8px 2px rgba(${th.glow},1), 0 0 3px #fff` }} />
            )}
            {/* 상단 광택 + 하단 음영 */}
            <span className="pointer-events-none absolute inset-x-0 top-0 h-[45%]" style={{ background: "linear-gradient(180deg,rgba(255,255,255,0.38),rgba(255,255,255,0.04))" }} />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[30%] bg-black/25" />
            {/* 눈금 */}
            <span className="pointer-events-none absolute inset-0" style={{ backgroundImage: `repeating-linear-gradient(90deg, transparent 0, transparent calc(${100 / th.seg}% - 1.5px), rgba(0,0,0,0.6) calc(${100 / th.seg}% - 1.5px), rgba(0,0,0,0.6) ${100 / th.seg}%)` }} />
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
  const enraged = name.includes("각성"); // 엔진이 각성 시 이름 뒤에 붙이는 한국어 " (각성)" 표식으로 판단(번역 전 원문)
  const label = t(name.replace(/\s*\(.*?\)\s*/g, "").trim() || name);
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
            style={{ color: "#2a0d02", background: "linear-gradient(180deg,#ffe58a,#ff8a1f)", border: "1px solid #fff2c4", boxShadow: "0 0 12px rgba(255,150,40,0.9)" }}>{t("각성")}</span>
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
              {!enraged && <span className="ml-1 font-bold tracking-normal text-white/45">{t("체력 50% 이하 각성")}</span>}
            </span>
            <span className="tabular-nums [text-shadow:_0_1px_2px_#000]" style={{ color: low ? "#ff6b5e" : "#ffe08a", fontSize: "13px" }}>{Math.ceil(pct)}%</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ===== 전장 입장 로딩 화면 — 셰이더 예열·맵 구성 동안(첫 방문 수 초, 다음부턴 브라우저 셰이더 캐시로 짧아짐) =====
const LOAD_TIPS = [
  "Space를 두 번 누르면 공중에서 한 번 더 뛸 수 있는 특성이 있습니다.",
  "중간보스를 처치하면 열쇠가 나옵니다 — 상자는 열쇠로 엽니다.",
  "황금 상자는 강력한 전설 스킬을 주지만, 필드의 적도 함께 강해집니다.",
  "보스의 충격파는 점프로 피할 수 있습니다.",
  "자석을 주우면 필드에 흩어진 경험치와 골드를 한 번에 끌어옵니다.",
  "강화 선택지는 1·2·3 키로 고르고, R 로 새로고침할 수 있습니다(판당 3회).",
  "ESC 메뉴에서 보유 버프와 현재 능력치를 확인할 수 있습니다.",
];
/** 로딩 막 — 동작은 transform/opacity 만(메인 스레드가 맵을 만드는 동안에도 합성 스레드에서 부드럽게 움직임) */
function LoadingVeil({ done, tip, trial }: { done: boolean; tip: string; trial?: string }) {
  return (
    <div aria-live="polite" aria-busy={!done}
      className="absolute inset-0 z-[60] flex flex-col items-center justify-center transition-opacity duration-[400ms]"
      style={{ opacity: done ? 0 : 1, pointerEvents: done ? "none" : "auto", background: "radial-gradient(120% 90% at 50% 45%, #15110c 0%, #090706 55%, #030202 100%)" }}>
      <style>{`
        @keyframes lvSweep { 0% { transform: translateX(-110%); } 100% { transform: translateX(260%); } }
        @keyframes lvTurn { to { transform: rotate(360deg); } }
        @keyframes lvBreath { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
        @media (prefers-reduced-motion: reduce) { .lv-anim { animation: none !important; } }
      `}</style>
      {/* 룬 문양 — 아주 느리게 도는 청동 고리 */}
      <svg viewBox="0 0 120 120" className="lv-anim h-24 w-24" style={{ animation: "lvTurn 14s linear infinite", filter: "drop-shadow(0 3px 6px rgba(0,0,0,0.9))" }} aria-hidden>
        <defs><linearGradient id="lvB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f0d79c" /><stop offset="0.5" stopColor="#9c7840" /><stop offset="1" stopColor="#4a3416" /></linearGradient></defs>
        <circle cx="60" cy="60" r="52" fill="none" stroke="url(#lvB)" strokeWidth="2.5" />
        <circle cx="60" cy="60" r="44" fill="none" stroke="#6a5230" strokeWidth="1" strokeDasharray="2 5" />
        {Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return <path key={i} d={`M${(60 + Math.cos(a) * 52).toFixed(2)} ${(60 + Math.sin(a) * 52).toFixed(2)} L${(60 + Math.cos(a) * 40).toFixed(2)} ${(60 + Math.sin(a) * 40).toFixed(2)}`} stroke="url(#lvB)" strokeWidth="2" />; })}
        <path d="M60 30 L84 60 L60 90 L36 60 Z" fill="#140e08" stroke="url(#lvB)" strokeWidth="2" />
        <path d="M60 42 L72 60 L60 78 L48 60 Z" fill="#5a120c" stroke="#e0b878" strokeWidth="0.8" />
      </svg>
      <div className="lv-anim mt-5 text-[22px] tracking-[0.3em]" style={{ fontFamily: "var(--font-title), 'Nanum Myeongjo', serif", fontWeight: 800, color: "#e7cf9c", textShadow: "0 -1px 0 #000, 0 2px 6px rgba(0,0,0,0.9)", animation: "lvBreath 2.4s ease-in-out infinite" }}>
        {trial ? t("시련의 문을 여는 중") : t("전장으로 향하는 중")}
      </div>
      {trial && <div className="mt-1 text-[13px] font-bold" style={{ color: "#c9a45c" }}>{t(trial)}</div>}
      {/* 진행 홈 — 청동 테 안에서 빛줄기가 흐른다(진행률을 알 수 없는 작업이라 무한 표시) */}
      <div className="mt-5 overflow-hidden rounded-[2px] p-px" style={{ width: "min(72vw, 320px)", height: 10, background: "linear-gradient(180deg,#a8854c,#3e2c14 60%,#8a6a3a)" }}>
        <div className="relative h-full w-full overflow-hidden rounded-[1px]" style={{ background: "linear-gradient(180deg,#050403,#16130f)", boxShadow: "inset 0 1px 2px rgba(0,0,0,0.95)" }}>
          <div className="lv-anim absolute inset-y-0 left-0 w-2/5" style={{ background: "linear-gradient(90deg,transparent,#d9a948 45%,#fff0c8 50%,#d9a948 55%,transparent)", animation: "lvSweep 1.5s cubic-bezier(.45,.05,.55,.95) infinite", willChange: "transform" }} />
        </div>
      </div>
      <p className="mt-6 text-center text-[13px] leading-5" style={{ color: UI.dim, maxWidth: "min(86vw, 460px)" }}>
        <span className="font-bold" style={{ color: "#b89a66", marginRight: 8 }}>TIP</span>{t(tip)}
      </p>
    </div>
  );
}

// 게임 오버 — 메타 화면(룬·랭킹·생존)과 같은 "석판 제목 + 흑철 창" 톤. 불씨·회전 광선·날개 연출 없음.
export function GameOverPanel({ result, gold, reward, rankLabel, trial, onRestart, onExit, guest }: { result: GameResult3D; gold: number; reward: RunReward | null; rankLabel?: string; trial?: string; onRestart: () => void; onExit: () => void; guest?: { onAuth: (mode: "login" | "signup") => void } }) {
  const stats: [string, string][] = [
    [result.survival ? t("웨이브") : t("챕터"), String(result.chapter)],
    [t("레벨"), String(result.level)],
    [t("처치"), result.kills.toLocaleString()],
    [t("생존 시간"), fmtTime(result.time)],
  ];
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto p-4"
      style={{ background: "radial-gradient(80% 70% at 50% 40%, rgba(40,6,8,0.72), rgba(4,3,3,0.92) 75%)", backdropFilter: "blur(3px) grayscale(0.6)" }}>
      <UiStyles />
      <div className="uiIn flex w-full max-w-[500px] flex-col items-center gap-3">
        <SceneTitle title={t("패배")} desc={trial ? t("시련 · {name}", { name: t(trial) }) : result.survival ? undefined : t("영웅이 쓰러졌습니다")} />
        {result.survival && (
          <p className="-mt-1 text-center text-[13px] font-bold text-slate-200/85 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">
            {trial ? t("시련 생존 기록") : t("생존 기록")} <span style={{ color: UI.gold }}>{fmtTime(result.time)}</span>
            {reward?.newBestSurvival && <span className="ml-2 rounded-[2px] px-1.5 py-0.5 text-[11px]" style={{ color: "#1a1206", background: UI.gold }}>{t("신기록")}</span>}
          </p>
        )}

        <Panel title={t("전투 결과")} className="w-full">
          {/* 전적 */}
          <div className="grid grid-cols-4 divide-x text-center" style={{ borderColor: UI.line }}>
            {stats.map(([k, v]) => (
              <div key={k} className="px-1" style={{ borderColor: UI.line }}>
                <div className="text-[11px]" style={{ color: UI.dim }}>{k}</div>
                <div className="mt-0.5 text-xl font-bold tabular-nums" style={{ color: UI.text }}>{v}</div>
              </div>
            ))}
          </div>

          {/* 획득 보상 — 전리품 목록 형식. 체험판은 회원이었다면 받았을 양을 보여 주되 "저장 안 됨" 표시 */}
          <SubHead className="!mt-5">{guest ? t("이번 판 전리품") : t("획득 보상")}</SubHead>
          <div className="space-y-1.5">
            <LootRow icon={<CoinIcon className="h-7 w-7" />} name={t("골드")} value={`+${gold.toLocaleString()}`} color="#e8c77a" note={guest ? t("저장 안 됨") : undefined} />
            {guest
              ? <LootRow icon={<ShardIcon className="h-7 w-7" />} name={t("룬 조각")} value={`+${shardsForRun(result)}`} color="#c9b2e6" note={t("저장 안 됨")} />
              : reward && <LootRow icon={<ShardIcon className="h-7 w-7" />} name={t("룬 조각")} value={`+${reward.shards}`} color="#c9b2e6" />}
          </div>

          {reward && !guest && (
            <>
              <SubHead>{t("기록")}</SubHead>
              <div className="flex items-center justify-between text-[13px]">
                <span style={{ color: UI.dim }}>{t("점수")}</span>
                <span className="font-bold tabular-nums" style={{ color: UI.text }}>{reward.score.toLocaleString()}</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[13px]">
                <span style={{ color: UI.dim }}>{rankLabel ? t(rankLabel) : result.survival ? t("생존 랭킹") : t("점수 랭킹")}</span>
                <span className="font-bold tabular-nums" style={{ color: reward.rank && reward.rank <= 3 ? UI.gold : UI.text }}>{reward.rank ? t("{n}위", { n: reward.rank }) : "-"}</span>
              </div>
            </>
          )}

          {guest ? (
            // 체험판 — 가입 권유 후 회원가입/로그인 화면으로(다시 도전 없음)
            <div className="mt-5">
              <div className="rounded-[3px] px-4 py-3 text-center" style={{ border: "1px solid rgba(214,183,122,0.45)", background: "linear-gradient(180deg,rgba(214,183,122,0.14),rgba(214,183,122,0.04))" }}>
                <p className="whitespace-pre-line text-[15px] font-bold leading-[23px]" style={{ color: "#f2dcaa", fontFamily: TITLE_FONT, textShadow: "0 1px 2px #000" }}>
                  {t("기록과 룬 조각을 저장하려면\n가입해서 플레이를 더 즐겁게 즐기세요!")}
                </p>
                <p className="mt-1.5 text-[12px] leading-[18px]" style={{ color: UI.dim }}>{t("가입하면 판 기록·랭킹·룬 조각·골드가 계정에 쌓이고, 영웅 소환과 룬 각인을 할 수 있어요.")}</p>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Btn onClick={() => guest.onAuth("signup")} className="py-3 text-base">{t("회원가입")}</Btn>
                <Btn variant="secondary" onClick={() => guest.onAuth("login")} className="py-3 text-base">{t("로그인")}</Btn>
              </div>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-2 gap-2">
              <Btn onClick={onRestart} className="py-3 text-base">{t("다시 도전")}</Btn>
              <Btn variant="secondary" onClick={onExit} className="py-3 text-base">{t("메뉴로")}</Btn>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function LootRow({ icon, name, value, color, note }: { icon: React.ReactNode; name: string; value: string; color: string; note?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-[2px] px-1 py-1" style={{ background: "linear-gradient(90deg,rgba(214,183,122,0.08),transparent 70%)" }}>
      <Slot size={44}>{icon}</Slot>
      <span className="text-[14px] font-bold" style={{ color: UI.text }}>{name}</span>
      {note && <span className="rounded-[2px] px-1.5 py-0.5 text-[10.5px] font-bold" style={{ color: UI.dim, border: `1px solid ${UI.line}` }}>{note}</span>}
      <span className="ml-auto pr-2 text-xl font-bold tabular-nums" style={{ color, textShadow: "0 1px 2px #000" }}>{value}</span>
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
        {tj("보유 골드 {gold}", { gold: <span className="tabular-nums text-amber-300" style={{ fontSize: "15px", textShadow: "0 0 10px rgba(255,200,90,0.6), 0 1px 2px rgba(0,0,0,0.9)" }}>{gold.toLocaleString()}</span> })}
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

// ===== 인게임 상점 — 떠돌이 상인(삼중 금테 패널 · 종류별 메달리온 · 강화 보석 칸 · 금화 가격 버튼 · 구매 연출) =====
// 상품별 테마색(RGB)·벡터 아이콘 키. 응급 치료는 전용 아이콘.
const SHOP_UI: Record<string, { g: string; art?: string; tag: string }> = {
  s_hp: { g: "255,72,98", art: "max_hp", tag: "생존" },
  s_dmg: { g: "255,150,56", art: "damage", tag: "공격" },
  s_haste: { g: "255,206,60", art: "attack_speed", tag: "공격" },
  s_speed: { g: "86,186,255", art: "move_speed", tag: "기동" },
  s_magnet: { g: "184,112,255", art: "pickup", tag: "보조" },
  s_heal: { g: "72,226,138", tag: "회복" },
};
function HealIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden style={{ filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.5))" }}>
      <defs>
        <linearGradient id="shpHeal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d9ffe8" /><stop offset=".5" stopColor="#4ee08f" /><stop offset="1" stopColor="#13894a" /></linearGradient>
        <radialGradient id="shpHealGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#9effc8" stopOpacity=".7" /><stop offset="1" stopColor="#9effc8" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="32" cy="32" r="28" fill="url(#shpHealGlow)" />
      <path d="M25 10 h14 a3 3 0 0 1 3 3 v12 h12 a3 3 0 0 1 3 3 v8 a3 3 0 0 1 -3 3 H42 v12 a3 3 0 0 1 -3 3 H25 a3 3 0 0 1 -3 -3 V39 H10 a3 3 0 0 1 -3 -3 v-8 a3 3 0 0 1 3 -3 h12 V13 a3 3 0 0 1 3 -3 Z" fill="url(#shpHeal)" stroke="#0b5a30" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M26 14 h7 v14 H13 v-1 a2 2 0 0 1 2 -2 h11 Z" fill="#fff" opacity=".45" />
    </svg>
  );
}
function ShopArt({ id, icon }: { id: string; icon: string }) {
  const art = SHOP_UI[id]?.art;
  if (id === "s_heal") return <HealIcon className="h-[78%] w-[78%]" />;
  return art && hasBuffIcon(art) ? <BuffIcon o={{ id: art, icon }} className="h-[74%] w-[74%]" /> : <span className="text-2xl leading-none">{icon}</span>;
}

export function ShopPanel({ items, gold, onBuy, onBack }: { items: ShopItem[]; gold: number; onBuy: (id: string) => void; onBack: () => void }) {
  const [fx, setFx] = useState<{ id: string; n: number } | null>(null); // 구매 연출(카드 섬광 + "+1 강화")
  const buyNow = (it: ShopItem) => { onBuy(it.id); setFx((p) => ({ id: it.id, n: (p?.n ?? 0) + 1 })); };
  return (
    <div className="absolute inset-0 z-20 flex justify-center overflow-y-auto bg-black/65 px-4 py-10 backdrop-blur-md">
      <div className="my-auto w-full max-w-[780px]">
        <OrnatePanel className="px-4 pb-6 pt-5 sm:px-7">
          {/* 헤더 — 상인 문장 + 제목 / 보유 골드 */}
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="shp-crest relative grid h-12 w-12 shrink-0 place-items-center rounded-full">
                <svg viewBox="0 0 48 48" className="h-8 w-8" aria-hidden>
                  <defs><linearGradient id="shpBag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe7a3" /><stop offset="1" stopColor="#b47714" /></linearGradient></defs>
                  <path d="M17 12 q7 -6 14 0 l-3 4 h-8 Z" fill="url(#shpBag)" stroke="#5a3a08" strokeWidth="1.3" strokeLinejoin="round" />
                  <path d="M19 16 h10 q12 8 11 18 q-1 8 -16 8 q-15 0 -16 -8 q-1 -10 11 -18 Z" fill="url(#shpBag)" stroke="#5a3a08" strokeWidth="1.4" strokeLinejoin="round" />
                  <path d="M18 17 h12" stroke="#5a3a08" strokeWidth="2" strokeLinecap="round" />
                  <text x="24" y="36" textAnchor="middle" fontSize="13" fontWeight="900" fill="#5a3a08">G</text>
                  <path d="M14 26 q2 -5 6 -8" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".55" fill="none" />
                </svg>
              </span>
              <div className="leading-tight">
                <h2 className="bg-clip-text text-[26px] font-black tracking-[0.16em] text-transparent" style={{ backgroundImage: "linear-gradient(180deg,#fff6dc 10%,#f4d58a 50%,#c9963a 100%)", filter: "drop-shadow(0 2px 1px rgba(0,0,0,0.9))" }}>{t("상점")}</h2>
                <p className="text-[11px] font-bold tracking-[0.22em] text-amber-100/55">{t("떠돌이 상인 · 전투 보급품")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-full py-1 pl-1 pr-4"
              style={{ background: "linear-gradient(180deg,#2a2010,#140f08)", border: "1px solid rgba(255,214,130,0.55)", boxShadow: "inset 0 1px 0 rgba(255,236,176,0.3), inset 0 -2px 6px rgba(0,0,0,0.5), 0 4px 14px rgba(0,0,0,0.5), 0 0 16px rgba(240,180,60,0.28)" }}>
              <CoinIcon className="h-7 w-7 shrink-0" />
              <span className="text-[12px] font-black text-amber-200/80 [text-shadow:_0_1px_2px_#000]">{t("보유")}</span>
              <span key={gold} className="shp-gold text-[17px] font-black tabular-nums text-amber-300" style={{ textShadow: "0 0 10px rgba(255,200,90,0.6), 0 1px 2px rgba(0,0,0,0.9)" }}>{gold.toLocaleString()}</span>
            </div>
          </div>
          <OrnateDivider className="my-4" />

          {/* 상품 목록 */}
          <div className="grid w-full gap-3 sm:grid-cols-2">
            {items.map((it) => {
              const ui = SHOP_UI[it.id] ?? { g: "243,194,96", tag: "보급" };
              const maxed = it.level >= it.maxLevel, afford = gold >= it.cost, can = !maxed && afford;
              const unlimited = it.maxLevel >= 50;
              const flash = fx?.id === it.id;
              const title = t(it.title);
              return (
                <button key={it.id} type="button" disabled={!can} onClick={() => buyNow(it)} data-sfx="none"
                  aria-label={maxed ? t("{name} 최대 강화", { name: title }) : t("{name} {cost} 골드로 구매", { name: title, cost: it.cost })}
                  className={`shp-card group relative flex w-full items-center gap-3 rounded-2xl p-2.5 pr-3 text-left ${can ? "shp-can" : ""} ${maxed ? "shp-max" : ""}`}
                  style={{ ["--g" as string]: ui.g }}>
                  {flash && <span key={fx!.n} aria-hidden className="shp-flash pointer-events-none absolute inset-0 rounded-2xl" />}
                  {flash && <span key={"t" + fx!.n} aria-hidden className="shp-plus pointer-events-none absolute right-6 top-1 text-sm font-black" style={{ color: `rgb(${ui.g})` }}>{t("+1 강화")}</span>}
                  {/* 메달리온 아이콘 */}
                  <span className="shp-medal relative grid h-[60px] w-[60px] shrink-0 place-items-center rounded-[14px]">
                    <ShopArt id={it.id} icon={it.icon} />
                    {!unlimited && it.level > 0 && <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-1.5 text-[10px] font-black leading-[16px] text-[#2a1402]" style={{ background: "linear-gradient(180deg,#ffe9a8,#d79a2a)", boxShadow: "0 1px 3px rgba(0,0,0,0.7)" }}>Lv {it.level}</span>}
                  </span>
                  {/* 이름 · 효과 · 강화 칸 */}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-black text-[#fff3d6] [text-shadow:_0_1px_2px_#000]">{title}</span>
                      <span className="shrink-0 rounded px-1 text-[9.5px] font-black tracking-wider" style={{ color: `rgb(${ui.g})`, background: `rgba(${ui.g},0.14)`, boxShadow: `inset 0 0 0 1px rgba(${ui.g},0.4)` }}>{t(ui.tag)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] font-semibold text-slate-300/85">{t(it.description)}</span>
                    {unlimited
                      ? <span className="mt-1.5 block text-[10.5px] font-bold text-emerald-300/80">{t("즉시 사용 · 구매 제한 없음")}{it.level > 0 ? " · " + t("{n}회 사용", { n: it.level }) : ""}</span>
                      : <span className="mt-1.5 flex gap-1">{Array.from({ length: it.maxLevel }, (_, i) => <i key={i} className={`shp-pip ${i < it.level ? "on" : ""}`} />)}</span>}
                  </span>
                  {/* 가격 / MAX */}
                  {maxed
                    ? <span className="shp-stamp shrink-0">MAX</span>
                    : <span className={`shp-price shrink-0 ${afford ? "" : "short"}`}>
                        <CoinIcon className="h-5 w-5 shrink-0" />
                        <b className="tabular-nums">{it.cost.toLocaleString()}</b>
                        {!afford && <em>{t("골드 부족")}</em>}
                      </span>}
                </button>
              );
            })}
          </div>

          <OrnateDivider className="mt-5 mb-4" />
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] font-semibold text-slate-400">{t("강화는 이번 판 동안 유지됩니다 · 금화는 몬스터와 상자에서 획득")}</p>
            <button type="button" onClick={onBack} className="shp-back">
              <span aria-hidden>←</span> {t("돌아가기")}
            </button>
          </div>
        </OrnatePanel>
      </div>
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
          <h3 className="bg-clip-text text-[22px] font-black tracking-[0.12em] text-transparent" style={{ backgroundImage: "linear-gradient(180deg,#fff6dc 10%,#f4d58a 50%,#c9963a 100%)", filter: "drop-shadow(0 2px 1px rgba(0,0,0,0.9))" }}>{t("내 빌드")}</h3>
          <span className="pb-1 text-[11px] font-black tracking-wide text-amber-100/70 [text-shadow:_0_1px_2px_#000]">
            {tj("버프 {n}종 · 총 스택 {total}", { n: <b className="text-amber-300">{build.buffs.length}</b>, total: <b className="text-amber-300">{total}</b> })}
          </span>
        </div>
        <OrnateDivider className="my-3" />

        {/* 능력치 */}
        <div className="mb-2 w-full text-left text-[11px] font-black tracking-[0.3em] text-amber-200/70">{t("능력치")}</div>
        <div className="grid w-full grid-cols-2 gap-1.5">
          {build.stats.map((s) => (
            <div key={s.key} className="flex items-center justify-between rounded-lg px-2.5 py-1.5"
              style={{ background: "linear-gradient(180deg,rgba(44,58,94,0.55),rgba(10,16,30,0.75))", border: "1px solid rgba(243,201,110,0.18)" }}>
              <span className="text-[11px] font-bold text-slate-300/85">{t(s.label)}</span>
              <span className="text-[12px] font-black tabular-nums [text-shadow:_0_1px_2px_#000]" style={{ color: s.up ? "#ffd36b" : "#eef2f7" }}>{t(s.value)}</span>
            </div>
          ))}
        </div>

        <OrnateDivider className="my-4" />

        {/* 보유 버프 + 스택 */}
        <div className="mb-2 w-full text-left text-[11px] font-black tracking-[0.3em] text-amber-200/70">{t("보유 버프")}</div>
        {build.buffs.length === 0 ? (
          <div className="w-full rounded-xl border border-dashed border-amber-200/20 px-4 py-6 text-center text-xs font-bold text-slate-400">
            {t("아직 얻은 버프가 없습니다")}<br />{t("레벨업·상자·상점으로 강화를 얻어 보세요")}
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
                  <button type="button" aria-label={t("{name} 상세 보기", { name: t(b.title) })}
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
                      <span className="truncate text-[13px] font-black [text-shadow:_0_1px_2px_#000]" style={{ color: b.transcended ? "#f2fcff" : b.evolved ? "#ffe9a8" : "#ffffff" }}>{t(b.title)}</span>
                      {b.transcended
                        ? <span className="shrink-0 rounded px-1 text-[9px] font-black leading-[14px] text-[#1a1030]" style={{ background: TRANS_GRAD }}>{t("초월")}</span>
                        : b.evolved
                        ? <span className="shrink-0 rounded px-1 text-[9px] font-black leading-[14px] text-[#2a1402]" style={{ background: "linear-gradient(180deg,#fff2b8,#f0b43c)" }}>{t("각성")}</span>
                        : <span className="shrink-0 rounded px-1 text-[9px] font-black leading-[14px]" style={{ color: r.c, border: `1px solid rgba(${r.g},0.6)` }}>{t(r.ko)}</span>}
                      <span className="shrink-0 text-[9px] font-bold text-slate-400">{t(KIND_KO[b.kind])}</span>
                    </div>
                    <div className="truncate text-[10.5px] text-slate-400">{t(b.description)}</div>
                  </div>
                  {/* 스택 */}
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[17px] font-black leading-none tabular-nums" style={{ color: maxed ? "#ffd36b" : "#ffffff", textShadow: `0 0 8px rgba(${r.g},0.8), 0 1px 2px #000` }}>
                      ×{b.stacks}
                    </span>
                    {b.max > 0 && b.max <= 10 ? <Pips b={b} /> : (
                      <span className="text-[9px] font-bold text-slate-400">{b.max > 0 ? t("최대 {n}", { n: b.max }) : t("무제한")}</span>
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
  const toneStyle = (tone?: string) => tone === "trans" ? { chip: TRANS_GRAD, ink: "#1a1030", text: "#f0f9ff" }
    : tone === "evo" ? { chip: "linear-gradient(180deg,#fff2b8,#f0b43c)", ink: "#2a1402", text: "#ffe9a8" }
    : tone === "next" ? { chip: "rgba(255,255,255,0.08)", ink: "#cbd5e1", text: "#94a3b8" }
    : tone === "mastery" ? { chip: "rgba(125,200,255,0.18)", ink: "#bfe6ff", text: "#dbeafe" }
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
                <span style={{ color: r.c }}>{t(r.ko)}</span><span className="text-slate-500">·</span><span className="text-slate-400">{t(KIND_KO[b.kind])}</span>
                {b.transcended
                  ? <span className="rounded px-1 leading-[14px] tracking-normal text-[#1a1030]" style={{ background: TRANS_GRAD }}>{t("초월")}</span>
                  : b.evolved && <span className="rounded px-1 leading-[14px] tracking-normal text-[#2a1402]" style={{ background: "linear-gradient(180deg,#fff2b8,#f0b43c)" }}>{t("각성")}</span>}
              </div>
              <div className="truncate text-[17px] font-black leading-tight" style={b.transcended
                ? { backgroundImage: TRANS_GRAD, WebkitBackgroundClip: "text", color: "transparent", filter: "drop-shadow(0 1px 1px #000) drop-shadow(0 0 6px rgba(190,246,255,0.6))" }
                : b.evolved
                ? { backgroundImage: "linear-gradient(180deg,#fff8de,#ffd66b 55%,#e09a2c)", WebkitBackgroundClip: "text", color: "transparent", filter: "drop-shadow(0 1px 1px #000)" }
                : { color: "#fff", textShadow: "0 1px 2px #000" }}>{t(b.title)}</div>
              {b.evolved && b.baseTitle && <div className={`text-[10px] font-bold ${b.transcended ? "text-cyan-100/70" : "text-amber-200/60"}`}>{b.transcended ? t("{name}에서 초월", { name: t(b.baseTitle) }) : t("{name}에서 각성", { name: t(b.baseTitle) })}</div>}
            </div>
            <div className="text-right">
              <div className="text-[22px] font-black leading-none tabular-nums text-white [text-shadow:_0_1px_2px_#000]">×{b.stacks}</div>
              <div className="mt-0.5 text-[9px] font-bold text-slate-400">{b.max > 0 ? t("최대 {n}", { n: b.max }) : t("무제한")}</div>
            </div>
          </div>
          {b.max > 0 && b.max <= 10 && <div className="mt-2.5 flex justify-center"><Pips b={b} big /></div>}
          <div className="my-3 h-px w-full" style={{ background: "linear-gradient(90deg,transparent,rgba(243,201,110,0.5),transparent)" }} />
          {/* 상세 */}
          <div className="flex flex-col gap-2">
            {b.detail.map((d) => {
              const ts = toneStyle(d.tone);
              return (
                <div key={d.label} className="flex items-start gap-2">
                  <span className="mt-[1px] shrink-0 rounded px-1.5 text-[9.5px] font-black leading-[16px]" style={{ background: ts.chip, color: ts.ink }}>{d.tone === "next" ? "🔒 " : ""}{t(d.label)}</span>
                  <span className="text-[11.5px] leading-[1.45]" style={{ color: ts.text }}>{t(d.text)}</span>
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
// 그림 속 라벨이 한국어라, 다른 언어에서는 같은 색조의 HTML 바(tone)에 번역된 라벨을 그린다.
const BAR_TONE = {
  teal: { bg: "linear-gradient(180deg,#7ff0da 0%,#1fa88f 38%,#0d6a5a 70%,#0a4a40 100%)", rim: "#c6fff2" },
  gold: { bg: "linear-gradient(180deg,#ffe39a 0%,#c99a3a 38%,#8a6420 70%,#5a3e10 100%)", rim: "#ffeec0" },
  blue: { bg: "linear-gradient(180deg,#9ad8ff 0%,#2a8ee0 38%,#16589c 70%,#0c3a70 100%)", rim: "#d4efff" },
  iron: { bg: "linear-gradient(180deg,#8a9099 0%,#4b525c 38%,#30353d 70%,#1c2026 100%)", rim: "#c9ced6" },
} as const;
function BarButton({ src, alt, tone, onClick }: { src: string; alt: string; tone: keyof typeof BAR_TONE; onClick: () => void }) {
  const ko = getLang() === "ko", c = BAR_TONE[tone];
  return (
    <button onClick={onClick} aria-label={alt}
      className="group relative block w-full transition-transform duration-150 hover:scale-[1.03] active:scale-95 focus:outline-none">
      {ko
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={src} alt={alt} draggable={false}
            className="h-auto w-full select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)] transition duration-150 group-hover:brightness-110" />
        : <span className="flex min-h-[46px] w-full items-center justify-center rounded-[10px] px-6 py-2 text-[17px] font-black leading-tight tracking-[0.06em] text-white drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)] transition duration-150 group-hover:brightness-110"
            style={{ background: c.bg, border: `2px solid ${c.rim}`, boxShadow: "inset 0 1px 0 rgba(255,255,255,0.5), inset 0 -3px 6px rgba(0,0,0,0.45), 0 0 0 1px rgba(0,0,0,0.75)", textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>{alt}</span>}
    </button>
  );
}

// 미니맵 범례(생명력 · 상자 · 자석) — 한국어가 아닐 때 글자 박힌 사슬 바 그림 대신 쓰는 HTML 바
function LegendBar() {
  return (
    <div className="flex w-full flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-[4px] px-1.5 py-1 text-[9.5px] font-black leading-tight sm:text-[11px]"
      style={{ background: "linear-gradient(180deg,#26282c,#121315)", border: "1px solid #5a5d63", boxShadow: "inset 0 0 0 1px #000, 0 2px 4px rgba(0,0,0,0.6)", textShadow: "0 1px 1px #000" }}>
      <span className="whitespace-nowrap" style={{ color: "#ff9a9a" }}>❤ {t("생명력")}</span>
      <span className="whitespace-nowrap" style={{ color: "#f2c46b" }}>📦 {t("상자")}</span>
      <span className="whitespace-nowrap" style={{ color: "#8fc8ff" }}>🧲 {t("자석")}</span>
    </div>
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

// ===== 미니맵 아이콘(캔버스) — 상자·생명력·자석·포탈 =====
// 작은 크기(약 12px)에서도 형태가 읽히도록 굵은 외곽선 + 단순 실루엣.
function drawMiniChest(ctx: CanvasRenderingContext2D, x: number, y: number, gold: boolean) {
  ctx.save(); ctx.translate(x, y);
  ctx.lineWidth = 1.4; ctx.strokeStyle = "#1a0f04";
  ctx.fillStyle = gold ? "#e0a92c" : "#9aa4b0";               // 몸통
  ctx.beginPath(); ctx.rect(-6, -1, 12, 6.5); ctx.fill(); ctx.stroke();
  ctx.fillStyle = gold ? "#f6d06a" : "#c9d1da";               // 둥근 뚜껑
  ctx.beginPath(); ctx.moveTo(-6, -1); ctx.lineTo(-6, -3); ctx.quadraticCurveTo(0, -8, 6, -3); ctx.lineTo(6, -1); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#3a2408"; ctx.fillRect(-1.2, -1.6, 2.4, 3);  // 자물쇠
  ctx.restore();
}
function drawMiniHeart(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save(); ctx.translate(x, y + 0.5);
  ctx.beginPath();
  ctx.moveTo(0, 5.5); ctx.bezierCurveTo(-7, 0.5, -6.5, -6, -2.6, -5.2); ctx.bezierCurveTo(-1.2, -4.9, -0.4, -4, 0, -3);
  ctx.bezierCurveTo(0.4, -4, 1.2, -4.9, 2.6, -5.2); ctx.bezierCurveTo(6.5, -6, 7, 0.5, 0, 5.5); ctx.closePath();
  ctx.fillStyle = "#ff3b5c"; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = "#3a0610"; ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.beginPath(); ctx.arc(-2.6, -2.4, 1.2, 0, Math.PI * 2); ctx.fill(); // 광택
  ctx.restore();
}
function drawMiniMagnet(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save(); ctx.translate(x, y);
  // 말굽(U) — 굵은 외곽선 위에 빨강, 끝은 은색
  ctx.lineCap = "butt";
  ctx.beginPath(); ctx.moveTo(-4, -5.5); ctx.lineTo(-4, 0.5); ctx.arc(0, 0.5, 4, Math.PI, 0, true); ctx.lineTo(4, -5.5);
  ctx.lineWidth = 5.2; ctx.strokeStyle = "#1a0606"; ctx.stroke();
  ctx.lineWidth = 3; ctx.strokeStyle = "#e8323a"; ctx.stroke();
  ctx.fillStyle = "#e6ecf2"; ctx.strokeStyle = "#1a0606"; ctx.lineWidth = 1;
  for (const sx of [-4, 4]) { ctx.beginPath(); ctx.rect(sx - 1.6, -6.6, 3.2, 2.6); ctx.fill(); ctx.stroke(); }
  ctx.restore();
}
/** 생존 이벤트 위치 — 맥동하는 마름모(이벤트 색) */
function drawMiniEvent(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, t: number) {
  ctx.save(); ctx.translate(x, y);
  const p = 1 + Math.sin(t * 5) * 0.15;
  ctx.globalAlpha = 0.35; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, 9 * p, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
  ctx.rotate(Math.PI / 4); ctx.fillStyle = "#14100b"; ctx.fillRect(-4.6, -4.6, 9.2, 9.2);
  ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.strokeRect(-4.6, -4.6, 9.2, 9.2);
  ctx.fillStyle = color; ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
  ctx.restore();
}
/** 전장 이벤트 문양(청동 선화) — 제단 · 금화 자루 · 결계 · 핏빛 달 */
function EventGlyph({ kind, color }: { kind: SurvEventKind; color: string }) {
  const p: Record<SurvEventKind, React.ReactNode> = {
    altar: <><path d="M8 28h20M10 28l2-6h12l2 6" /><path d="M14 22v-5h8v5" /><path d="M18 16c-3-3-1-6 0-9 1 3 3 6 0 9z" /></>,
    goblin: <><path d="M12 12c0-3 3-4 6-4s6 1 6 4" /><path d="M11 13h14l2 13c0 2-4 3-9 3s-9-1-9-3z" /><circle cx="18" cy="20" r="3" /></>,
    siege: <><circle cx="18" cy="18" r="11" /><circle cx="18" cy="18" r="6.5" /><path d="M18 7v4M18 25v4M7 18h4M25 18h4" /></>,
    bloodmoon: <><path d="M23 7a11 11 0 1 0 6 15 9 9 0 0 1-6-15z" /><path d="M15 21c0 2 1.2 3 2.2 3s2.2-1 2.2-3c0-1.5-2.2-4-2.2-4s-2.2 2.5-2.2 4z" /></>,
  };
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center" style={{ clipPath: chamfer(4), background: "radial-gradient(circle at 50% 35%, #2a231b, #0c0a08 75%)", boxShadow: "inset 0 0 0 1px #5a4a32" }}>
      <svg viewBox="0 0 36 34" className="h-6 w-6" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{p[kind]}</svg>
    </span>
  );
}
/** 전장 이벤트 추적 창(MMORPG 퀘스트 추적기 톤) — 이름 · 남은 시간 · 지금 할 일 · 진행도 */
function EventTracker({ ev }: { ev: EventHud }) {
  const c = SURV_EVENT_BY_ID[ev.kind].css;
  return (
    <div className="pointer-events-none mt-1.5 w-[92%] max-w-[300px]" style={{ clipPath: chamfer(6), background: `linear-gradient(180deg, ${c}66, #2a2218 40%, #120e0a)`, padding: 1 }} role="status" aria-live="polite">
      <div className="px-2.5 py-2" style={{ clipPath: chamfer(5), background: "linear-gradient(180deg,rgba(26,20,14,0.95),rgba(10,8,6,0.95))" }}>
        <div className="flex items-center gap-2">
          <EventGlyph kind={ev.kind} color={c} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[12.5px] font-bold tracking-[0.04em]" style={{ color: "#f1ddb0", fontFamily: TITLE_FONT }}>
                {t(ev.title)}{ev.active && <span className="ml-1.5 text-[10px] font-bold" style={{ color: c }}>{t("진행 중")}</span>}
              </span>
              <span className="shrink-0 text-[12px] font-bold tabular-nums" style={{ color: ev.remain <= 10 ? "#ff8a7a" : "#e8d6ae" }}>{fmtTime(ev.remain)}</span>
            </div>
            <div className="truncate text-[11px]" style={{ color: "#c9b892" }}>{t(ev.line)}</div>
          </div>
        </div>
        {ev.prog != null && (
          <div className="mt-1.5 h-[5px] w-full" style={{ background: "#0a0806", boxShadow: "inset 0 0 0 1px #3a2f22" }}>
            <div className="h-full" style={{ width: `${Math.round(Math.max(0, Math.min(1, ev.prog)) * 100)}%`, background: `linear-gradient(90deg, ${c}99, ${c})`, transition: "width 120ms linear" }} />
          </div>
        )}
      </div>
    </div>
  );
}
function drawMiniPortal(ctx: CanvasRenderingContext2D, x: number, y: number, t: number) {
  ctx.save(); ctx.translate(x, y);
  const pulse = 1 + Math.sin(t * 4) * 0.12;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 9 * pulse);
  g.addColorStop(0, "rgba(240,225,255,0.95)"); g.addColorStop(0.45, "rgba(170,110,255,0.75)"); g.addColorStop(1, "rgba(120,60,255,0)");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 9 * pulse, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(t * 2.2); ctx.strokeStyle = "#f0e2ff"; ctx.lineWidth = 1.3; // 소용돌이 두 갈래
  for (let k = 0; k < 2; k++) { ctx.beginPath(); for (let i = 0; i <= 14; i++) { const a = k * Math.PI + i * 0.32, r = 1 + i * 0.36; const px = Math.cos(a) * r, py = Math.sin(a) * r; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.stroke(); }
  ctx.restore();
}
