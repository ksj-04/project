"use client";

import { useEffect, useRef, useState } from "react";
import Game3D from "./_components/Game3D";
import MenuScene from "./_components/MenuScene";
import GachaScene from "./_components/GachaScene";
import CharacterSelectScene from "./_components/CharacterSelectScene";
import { FrameButton, PlateButton, PlateIcon, TopResources } from "./_components/hudFrames";
import SummonCinematic from "./_components/SummonCinematic";
import AuthScreen from "./_components/AuthScreen";
import SiteFooter from "./_components/SiteFooter";
import {
  STAGES, STARTER_ID, getCharacter, charEmblem, buildEngineOptions,
  PULL_COST_SINGLE, PULL_COST_TEN, PULL_TICKET_SINGLE, PULL_TICKET_TEN, PULL_MILESTONES,
  type Grade, type StageData,
} from "@/lib/game/content3d";
import { loadSave, setActiveUser, defaultSave, type SaveData, type PullResult } from "@/lib/game/save3d";
import { fetchMe, logout, purgeLegacyLocalData, type SessionUser } from "@/lib/game/auth3d";
import { loadProgress, applyRunes, setProgressCache, type Progress } from "@/lib/game/progress3d";
import {
  gachaPull, selectCharacter, upgradeChar, claimSelector, setSensitivity, flushPrefs, settle,
  beginRun, runEvent, endRun, flushPendingRuns, onSessionExpired, onActionError, fetchWeekly, claimWeekly, finishTutorial,
} from "@/lib/game/actions";
import { MenuTour } from "./_components/TutorialUi";
import { challengeFor, applyChallenge, CHALLENGE_LEVEL, type WeeklyChallenge, type WeeklyStatus } from "@/lib/game/weekly";
import { weekKey } from "@/lib/game/quest";
import { WeeklySettlement } from "./_components/WeeklyScenes";
import { preloadLoadArt } from "./_components/LoadingScreen";
import { RuneScene, RankingScene, SurvivalScene } from "./_components/MetaScenes";
import GuideScene from "./_components/GuideScene";
import { AttendanceScene, MissionScene, QuickMenu } from "./_components/QuestScenes";
import { claimableCounts } from "@/lib/game/quest";
import RecoveryCodeModal from "./_components/RecoveryCodeModal";
import { issueRecovery } from "@/lib/game/auth3d";
import { menuAudio } from "@/lib/game/menuAudio";
import SoundToggle from "./_components/SoundToggle";
import { useT } from "@/lib/i18n/react";
import { t, getLang } from "@/lib/i18n";

type Screen = "menu" | "select" | "stages" | "gacha" | "game" | "runes" | "ranking" | "survival" | "guide" | "attend" | "missions" | "tutorial";

// 메인 메뉴 버튼(public/menu-btn/v3 — 불꽃/덩굴/수정 프레임 아트, 영문+한글 라벨 포함, 배경 투명)
// label 은 표시할 때 t()(aria-label·alt). GRADE.label 도 표시하는 쪽(CharacterSelectScene)에서 t()
const MENU_ITEMS: { key: string; label: string; glow: string }[] = [
  { key: "start", label: "게임 시작", glow: "rgba(255,140,30,0.6)" },
  { key: "hero", label: "캐릭터 선택", glow: "rgba(16,185,129,0.6)" },
  { key: "stages", label: "스테이지 선택", glow: "rgba(56,130,248,0.6)" },
  { key: "gacha", label: "뽑기", glow: "rgba(192,38,211,0.6)" },
  { key: "runes", label: "룬 시스템", glow: "rgba(56,200,255,0.6)" },
  { key: "survival", label: "오래 생존하기", glow: "rgba(60,220,90,0.6)" },
  { key: "ranking", label: "랭킹", glow: "rgba(255,190,40,0.6)" },
  { key: "exit", label: "게임 종료", glow: "rgba(244,63,94,0.6)" },
];

const GRADE: Record<Grade, { label: string; ring: string; text: string; plate: string; glow: string }> = {
  common:    { label: "일반",   ring: "ring-slate-400",  text: "text-slate-200",  plate: "linear-gradient(160deg,#cdd6e2,#49566b)", glow: "" },
  epic:      { label: "에픽",   ring: "ring-violet-400", text: "text-violet-300", plate: "linear-gradient(160deg,#c4a6ff,#5b21b6)", glow: "shadow-[0_0_24px_rgba(139,92,246,0.55)]" },
  legendary: { label: "레전드", ring: "ring-amber-400",  text: "text-amber-300",  plate: "linear-gradient(160deg,#ffe07a,#b45309)", glow: "shadow-[0_0_30px_rgba(245,158,11,0.6)]" },
  mythic:    { label: "신화",   ring: "ring-rose-400",   text: "text-rose-300",   plate: "linear-gradient(160deg,#ff9a9a,#b91c1c)", glow: "shadow-[0_0_34px_rgba(239,68,68,0.7)]" },
};

const emptySave = (): SaveData => defaultSave();

// 비회원 체험판 — 처음 온 방문자는 가입 없이 1스테이지를 한 판. 체험을 마쳤거나(판 종료·건너뛰기) 로그인한 적이 있으면
// 다음 방문부터는 바로 로그인 화면(로그인 화면의 「가입 없이 한 판 해보기」로 다시 할 수 있음)
const TRIAL_SEEN_KEY = "pandus_trial_seen";
function trialSeen(): boolean { try { return window.localStorage.getItem(TRIAL_SEEN_KEY) === "1"; } catch { return false; } }
function markTrialSeen() { try { window.localStorage.setItem(TRIAL_SEEN_KEY, "1"); } catch { /* 저장 불가(사생활 보호 모드 등) — 다음 방문에 다시 체험 */ } }

export default function Home() {
  // 로그인 확인 전 화면은 서버에서도 렌더링되므로 useT()(서버·클라이언트 같은 언어). 그 뒤 화면은 전역 t() 사용
  const { t: ssrT } = useT();
  const [save, setSave] = useState<SaveData>(emptySave);
  const [screen, setScreen] = useState<Screen>("menu");
  const [runKey, setRunKey] = useState(0);
  const [stage, setStage] = useState<StageData>(STAGES[0]);
  const [preview, setPreview] = useState<string>(STARTER_ID);
  const [pullResults, setPullResults] = useState<PullResult[] | null>(null);
  const [pullMilestones, setPullMilestones] = useState<number[]>([]);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  // 비회원 체험판 진행 중 여부 · 체험 후 로그인 화면이 열 탭
  const [guestPlay, setGuestPlay] = useState(false);
  const [guestKey, setGuestKey] = useState(0);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [progress, setProgress] = useState<Progress | null>(null);
  // 이번 판 종류 — stage: 스테이지 / survival: 오래 생존하기 / challenge: 주간 도전(시련 조건은 시작 시점에 고정)
  const [runMode, setRunMode] = useState<"stage" | "survival" | "challenge">("stage");
  const [runCh, setRunCh] = useState<WeeklyChallenge | null>(null);
  const survivalRun = runMode !== "stage";
  // 주간 시즌 현황(이번 주 순위 · 지난주 정산) + 정산 창
  const [weekly, setWeekly] = useState<WeeklyStatus | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const autoSettled = useRef(false);
  const refreshWeekly = () => fetchWeekly().then((w) => { setWeekly(w); return w; });

  // 복구 코드 안내(가입·재설정·재발급 직후 1회)
  const [recovery, setRecovery] = useState<{ code: string; reason: "signup" | "reset" | "issue" | "first" } | null>(null);
  // 서버에서 받은 계정 데이터로 게임 상태 구성(로그인·세션 복원 공통)
  const enter = (u: SessionUser, serverSave: unknown, serverProgress: unknown) => {
    markTrialSeen(); setGuestPlay(false); setAuthMode("login"); // 로그인한 적이 있으면 로그아웃 뒤에도 체험판 대신 로그인 화면
    setActiveUser(u.username, u.isAdmin, serverSave);
    setProgressCache(serverProgress);
    setExpired(false);
    setUser(u); setSave(loadSave()); setProgress(loadProgress());
    // 지난번에 서버로 못 보낸 판 결과가 있으면 다시 보낸다
    void flushPendingRuns().then((applied) => { if (applied) { setSave(loadSave()); setProgress(loadProgress()); setToast(t("지난번에 저장하지 못한 전투 기록을 반영했습니다.")); } });
    // 복구 코드가 없는 계정(복구 기능 이전에 가입) → 자동 발급해 안내
    if (u.needsRecovery) void issueRecovery().then((r) => { if (r.ok) setRecovery({ code: r.code, reason: "first" }); });
    // 주간 시즌 — 지난주 정산 보상이 있으면 접속 직후 한 번 정산 창을 띄운다
    autoSettled.current = false;
    void refreshWeekly().then((w) => {
      if (!autoSettled.current && w && !w.last.claimed && (w.last.challenge || w.last.score)) { autoSettled.current = true; setSettleOpen(true); }
    });
    // 훈련을 아직 안 본 계정 → 로그인하자마자 훈련장으로(끝나면 메뉴 안내). 건너뛰었거나 마친 계정은 메뉴
    setScreen(loadSave().tutorial === 0 ? "tutorial" : "menu");
  };
  // 훈련 종료 — completed=true(끝까지)면 보상 + 메뉴 안내, false(건너뜀)면 바로 메뉴. 서버에 결과를 남겨 다시 묻지 않는다
  const [tourPending, setTourPending] = useState(false);
  const finishTraining = (completed: boolean) => {
    setScreen("menu"); setTourPending(completed);
    void finishTutorial(completed).then((o) => {
      if (!o.ok) return;
      setSave(o.save);
      if (o.granted.tickets || o.granted.gold) setToast(t("훈련 완료 보상 — 뽑기권 {tickets}장 · 골드 {gold}", { tickets: o.granted.tickets ?? 0, gold: (o.granted.gold ?? 0).toLocaleString() }));
    });
  };
  const claimSettlement = async (): Promise<boolean> => {
    const o = await claimWeekly();
    if (!o.ok) { setToast(t(o.error)); return false; }
    setSave(o.save); setProgress(o.progress);
    void refreshWeekly();
    return true;
  };
  // 로그인 만료(다른 기기에서 비밀번호 재설정 등) · 서버 연결 실패 알림 — 저장 실패가 조용히 묻히지 않게
  const [expired, setExpired] = useState(false);
  const [toast, setToast] = useState("");
  useEffect(() => {
    const offE = onSessionExpired(() => setExpired(true));
    const offT = onActionError((m) => setToast(t(m))); // 서버·연결 오류 문구(한국어 원문) → 번역
    return () => { offE(); offT(); };
  }, []);
  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(""), 4500); return () => window.clearTimeout(id); }, [toast]);
  const relogin = () => {
    setExpired(false); setActiveUser(null); setProgressCache(null);
    setUser(null); setSave(emptySave()); setScreen("menu");
  };
  const overlays = (
    <>
      {toast && (
        <div role="status" className="pointer-events-none fixed left-1/2 top-4 z-[90] w-[min(92vw,520px)] -translate-x-1/2 rounded-md border border-amber-400/50 bg-black/85 px-4 py-2.5 text-center text-sm font-bold text-amber-100 shadow-[0_6px_20px_rgba(0,0,0,0.6)]">{toast}</div>
      )}
      {expired && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-lg border border-amber-500/50 bg-[#120e09] p-5 text-center text-white shadow-2xl">
            <p className="text-base font-black text-amber-200">{t("로그인이 만료되었습니다")}</p>
            <p className="mt-2 text-[13px] leading-5 text-slate-300">{t("다시 로그인하면 이어서 할 수 있어요.")}<br />{t("저장하지 못한 전투 기록은 로그인 후 자동으로 반영됩니다.")}</p>
            <button onClick={relogin} className="mt-4 w-full rounded-md bg-amber-500 py-2.5 text-sm font-black text-stone-900 hover:bg-amber-400">{t("다시 로그인")}</button>
          </div>
        </div>
      )}
    </>
  );
  const reissueRecovery = () => {
    if (!window.confirm(t("복구 코드를 새로 발급할까요?\n이전 복구 코드는 더 이상 쓸 수 없게 됩니다."))) return;
    void issueRecovery().then((r) => { if (r.ok) setRecovery({ code: r.code, reason: "issue" }); else window.alert(t(r.error)); });
  };
  // 로그인 세션 복원(서버 세션 쿠키) — 예전 브라우저 저장 계정은 폐기
  useEffect(() => {
    purgeLegacyLocalData();
    let alive = true;
    void fetchMe().then((me) => {
      if (!alive) return;
      if (me) enter(me.user, me.save, me.progress);
      // 로그인 전 첫 방문 → 가입 요구 대신 체험판부터(#signup 링크로 온 사람은 가입 화면으로)
      else if (!trialSeen() && window.location.hash !== "#signup") setGuestPlay(true);
      setAuthReady(true);
    });
    return () => { alive = false; };
  }, []);
  // 사이트 음악/메뉴 효과음 — 게임 플레이 중엔 음악을 내리고, 메뉴로 돌아오면 다시 재생
  useEffect(() => { menuAudio.install(); }, []);
  useEffect(() => { menuAudio.setScene(screen !== "game" && screen !== "tutorial" && !guestPlay); }, [screen, guestPlay]);
  // 체험판 시작(로그인 화면의 「가입 없이 한 판 해보기」) / 끝(건너뛰기·판 종료 후 회원가입·로그인 버튼) → 해당 탭의 로그인 화면
  const startTrial = () => { setGuestKey((n) => n + 1); setGuestPlay(true); };
  const endTrial = (mode: "login" | "signup") => { markTrialSeen(); setAuthMode(mode); setGuestPlay(false); };
  const startRun = (mode: "stage" | "survival" | "challenge") => {
    setRunMode(mode); setRunCh(mode === "challenge" ? challengeFor(weekKey()) : null);
    setRunKey((n) => n + 1); setScreen("game");
  };
  useEffect(() => { if (screen === "select") setPreview(save.selected); }, [screen, save.selected]);
  // 로딩 화면 아트(문·배경) 미리 받기 — 고른 스테이지 + 오래 생존하기(초원)·주간 도전(투기장 실제 렌더). 시작 순간 그림이 이미 있게
  useEffect(() => { if (user) for (const id of new Set([stage.id, "plain", "trial"])) preloadLoadArt(id); }, [user, stage.id]);

  const handleAuth = (u: SessionUser, serverSave: unknown, serverProgress: unknown, rc?: { code: string; reason: "signup" | "reset" }) => {
    enter(rc ? { ...u, needsRecovery: false } : u, serverSave, serverProgress); // 화면(훈련장/메뉴)은 enter 가 정한다
    if (rc) setRecovery(rc);
  };
  const handleLogout = () => {
    void (async () => {
      await flushPrefs(); await settle(); // 보내는 중인 요청을 끝낸 뒤 로그아웃
      await logout();
      setActiveUser(null); setProgressCache(null);
      setUser(null);
      setSave(emptySave());
      setScreen("menu");
    })();
  };

  // 인증 게이트 — 로그인 전에는 로그인/회원가입 화면
  // 로그인 확인 전(서버 HTML 포함)에도 게임 소개·안내 링크를 보여 줌 — 가입 전 방문자와 검색엔진이 읽을 수 있는 내용
  if (!authReady) return (
    <main className="flex min-h-[100dvh] w-full flex-col items-center bg-[#05070f] text-white">
      <span className="mt-[30vh] text-sm font-bold text-slate-400">{ssrT("불러오는 중…")}</span>
      <SiteFooter plain intro className="relative z-[1] mb-4 mt-[20vh] px-4" />
    </main>
  );
  if (!user) {
    // 비회원 체험판 — 1스테이지(초원 평원) · 기본 영웅 Lv1 · 룬 없음. 서버(판 기록·랭킹·보상)는 부르지 않는다(로그인 전이라 401)
    if (guestPlay) {
      const char = getCharacter(STARTER_ID), first = STAGES[0];
      return (
        <Game3D
          key={`guest-${guestKey}`}
          opts={{ ...applyRunes(buildEngineOptions(char, 1)), startTheme: first.theme, startChapter: first.startChapter }}
          loadInfo={{ mode: "stage", artId: first.id, kicker: t("체험 플레이 · 제 1 전장"), title: first.name, desc: t("가입 없이 한 판 — 영웅이 쓰러질 때까지 싸워 보세요. 체험 기록은 저장되지 않습니다."), danger: first.difficulty, heroId: char.id, heroLevel: 1 }}
          onResult={() => { markTrialSeen(); return null; }} // 한 판을 끝까지 했으면 결과 창에서 탭을 닫아도 다음엔 로그인 화면
          guest={{ onAuth: endTrial }}
        />
      );
    }
    return <><AuthScreen initialMode={authMode} onAuth={handleAuth} onTrial={startTrial} /><div className="fixed right-3 top-3 z-50"><SoundToggle /></div></>;
  }

  // 훈련장(튜토리얼) — 주간 도전 투기장 맵에서 교관이 조작·기능을 하나씩. 판 기록(서버 run)은 남기지 않는다
  if (screen === "tutorial") {
    const char = getCharacter(save.selected), lv = save.charLevel[char.id] ?? 1;
    return (
      <>
        <Game3D
          key={`tut-${runKey}`}
          opts={{ ...applyRunes(buildEngineOptions(char, lv)), sensitivity: save.sensitivity, tutorial: true }}
          loadInfo={{ mode: "tutorial", artId: "trial", kicker: t("기초 훈련"), title: t("훈련장"), desc: t("훈련 교관과 함께 이동 · 전투 · 성장의 기본을 하나씩 익힙니다. 언제든 건너뛸 수 있습니다."), danger: 0, heroId: char.id, heroLevel: lv }}
          sensitivity={save.sensitivity}
          onSensitivity={(v) => setSave(setSensitivity(v))}
          onTutorialEnd={finishTraining}
          onExit={() => finishTraining(false)}
        />
        {overlays}
      </>
    );
  }

  if (screen === "game") {
    const ch = runMode === "challenge" ? runCh : null;
    const char = getCharacter(ch ? ch.heroId : save.selected);
    const opts = ch
      // 주간 도전: 지정 영웅 · 강화 Lv 고정 · 개인 룬 미적용 + 시련 효과(모두 같은 조건)
      ? { ...applyChallenge(buildEngineOptions(char, CHALLENGE_LEVEL), ch), sensitivity: save.sensitivity }
      : survivalRun
        ? { ...applyRunes(buildEngineOptions(char, save.charLevel[char.id] ?? 1)), sensitivity: save.sensitivity, survival: true } // 오래 생존하기: 전용 대형 맵 「태초의 왕국」·웨이브 1부터
        : { ...applyRunes(buildEngineOptions(char, save.charLevel[char.id] ?? 1)), sensitivity: save.sensitivity, startTheme: stage.theme, startChapter: stage.startChapter };
    // 판 기록은 서버가 검증: 시작 시각 기록 → 도중 보스/중간보스 → 종료 결과(서버가 점수·보상 계산)
    return (
      <>
        <Game3D
          key={runKey}
          opts={opts}
          loadInfo={ch
            ? { mode: "challenge", artId: "trial", kicker: t("주간 시련 · 제 {n}회", { n: ch.no }), title: t(ch.title), desc: t(ch.mods[0].lore), danger: 0, heroId: char.id, heroLevel: CHALLENGE_LEVEL, trial: ch }
            : survivalRun
              ? { mode: "survival", artId: "plain", kicker: t("오래 생존하기"), title: t("태초의 왕국"), desc: t("포탈 없는 무한의 전장 — 150초마다 보스가 강림하고, 버틸수록 적이 강해집니다."), danger: 0, heroId: char.id, heroLevel: save.charLevel[char.id] ?? 1 }
              : { mode: "stage", artId: stage.id, kicker: t("제 {n} 전장", { n: STAGES.findIndex((s) => s.id === stage.id) + 1 }), title: stage.name, desc: stage.desc, danger: stage.difficulty, heroId: char.id, heroLevel: save.charLevel[char.id] ?? 1 }}
          challenge={ch}
          rankLabel={ch ? t("주간 도전 순위") : undefined}
          sensitivity={save.sensitivity}
          onSensitivity={(v) => setSave(setSensitivity(v))}
          onStart={() => beginRun({ charId: char.id, mode: runMode, stageId: ch ? ch.week : survivalRun ? "survival" : stage.id })}
          onStageClear={() => { void runEvent("clear").then((o) => { if (o?.ok) setSave(o.save); }); }}
          onMiniKill={() => { void runEvent("elite").then((o) => { if (o?.ok) setSave(o.save); }); }}
          onResult={async (r) => {
            const o = await endRun(r, false);
            if (!o.ok) return null;
            setSave(o.save); setProgress(o.progress);
            if (ch) void refreshWeekly();
            return o.reward;
          }}
          onAbandon={(s) => {
            void endRun({ kills: s.kills, time: s.time, survival: s.survival, level: 1, chapter: 1, gold: 0 }, true)
              .then((o) => { if (o.ok) { setSave(o.save); setProgress(o.progress); } });
          }}
          onExit={() => { setSave(loadSave()); setProgress(loadProgress()); setScreen(survivalRun ? "survival" : "menu"); }}
        />
        {overlays}
      </>
    );
  }

  const doPull = async (count: number, payWith: "ticket" | "gold") => {
    const out = await gachaPull(count === 10 ? 10 : 1, payWith);
    if (!out.ok) return;
    setSave(out.save);
    setPullResults(out.results);
    setPullMilestones(out.milestones);
  };

  return (
    <main className="relative flex min-h-[100dvh] w-full flex-col items-center overflow-y-auto bg-gradient-to-b from-[#0b1020] to-[#05070f] px-4 py-8 text-white">
      <div className={`pointer-events-none absolute inset-0 opacity-40 [background:radial-gradient(circle_at_50%_25%,rgba(56,189,248,0.22),transparent_60%)] ${screen === "menu" ? "hidden" : ""}`} />

      {/* 상단 바 */}
      <div className="relative z-30 -mt-5 flex w-full flex-wrap items-center justify-between gap-2">
        <h1 className={screen === "menu" ? "invisible" : ""}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/ui/logo-pandus.webp" alt={t("팬더스")} draggable={false} className="h-14 w-auto select-none sm:h-16" />
        </h1>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <div data-tour="resources"><TopResources gold={save.gold} tickets={save.tickets} shards={(progress ?? loadProgress()).shards} name={user ? (user.isAdmin ? t("관리자") : user.displayName) : null} /></div>
          {/* 로그아웃 + 그 아래 세로로 가이드·복구 코드·사운드(레이아웃을 밀지 않도록 겹쳐 띄움) */}
          <div className="relative">
            <LogoutButton onClick={handleLogout} />
            <div className="absolute left-1/2 top-full z-30 mt-1.5 flex -translate-x-1/2 flex-col items-center gap-1.5">
              {screen === "menu" && <div data-tour="guide"><GuideButton onClick={() => setScreen("guide")} /></div>}
              {screen === "menu" && <RecoveryButton onClick={reissueRecovery} />}
              <SoundToggle />
            </div>
          </div>
        </div>
      </div>

      {/* 가이드(게임 하는 방법) */}
      {screen === "guide" && <GuideScene onBack={() => setScreen("menu")} onReplay={() => { setRunKey((n) => n + 1); setScreen("tutorial"); }} />}

      {/* 메인 메뉴 — 생동감 있는 아트 배경 + 실제 메뉴 버튼 */}
      {screen === "menu" && (
        <>
          <MenuScene heroImg={charEmblem(save.selected)} heroName={getCharacter(save.selected).name} stageIcon={stage.icon} stageName={stage.name} />
          {(() => { const cc = claimableCounts(save.quest, save.attend); return <QuickMenu attend={cc.attend} mission={cc.mission} onAttend={() => { setSave(loadSave()); setScreen("attend"); }} onMission={() => { setSave(loadSave()); setScreen("missions"); }} />; })()}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 px-4 pb-3">
            <div className="pointer-events-auto grid w-full max-w-xl grid-cols-4 gap-1.5 sm:gap-2 lg:max-w-5xl lg:grid-cols-8">
              {MENU_ITEMS.map((m) => (
                <MenuButton key={m.key} tour={m.key} img={`/menu-btn/v3/${m.key}.webp`} label={t(m.label)} glowColor={m.glow}
                  sfx={m.key === "start" || m.key === "survival" ? "uiStart" : m.key === "gacha" || m.key === "runes" ? "uiMagic" : m.key === "exit" ? "uiBack" : "uiConfirm"}
                  onClick={() => {
                    switch (m.key) {
                      case "start": startRun("stage"); break;
                      case "hero": setScreen("select"); break;
                      case "stages": setScreen("stages"); break;
                      case "gacha": setScreen("gacha"); break;
                      case "runes": setProgress(loadProgress()); setSave(loadSave()); setScreen("runes"); break;
                      case "survival": setProgress(loadProgress()); void refreshWeekly(); setScreen("survival"); break;
                      case "ranking": setScreen("ranking"); break;
                      case "exit": quitGame(); break;
                    }
                  }} />
              ))}
            </div>
            <p className="text-center text-[11px] font-bold text-slate-300/80 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">{t("WASD 이동 · Space 점프 · 마우스 시점 · ESC 메뉴")}</p>
            <SiteFooter variant="bar" />
          </div>
        </>
      )}

      {/* 캐릭터 선택 — 풀스크린 씬 */}
      {screen === "select" && (
        <CharacterSelectScene
          save={save} user={user} shards={(progress ?? loadProgress()).shards} preview={preview} grade={GRADE}
          onPreview={setPreview}
          onSelect={(id) => { void selectCharacter(id).then(setSave); }}
          onUpgrade={(id) => { void upgradeChar(id).then(setSave); }}
          onClaim={(id) => { void claimSelector(id).then(setSave); }}
          onBack={() => setScreen("menu")}
          onLogout={handleLogout}
        />
      )}

      {/* 스테이지 선택 — 아치 캐러셀 */}
      {screen === "stages" && (
        <StageSelect
          stage={stage}
          clearedStages={save.clearedStages}
          onSelect={setStage}
          onStart={() => startRun("stage")}
          onBack={() => setScreen("menu")}
        />
      )}

      {/* 소환(뽑기) — 풀스크린 몰입형 씬 */}
      {screen === "gacha" && (
        <GachaScene
          gold={save.gold}
          tickets={save.tickets}
          selectorTickets={save.selectorTickets}
          shards={(progress ?? loadProgress()).shards}
          pullTotal={save.pullTotal}
          costSingle={PULL_COST_SINGLE}
          costTen={PULL_COST_TEN}
          ticketCostSingle={PULL_TICKET_SINGLE}
          ticketCostTen={PULL_TICKET_TEN}
          milestones={PULL_MILESTONES}
          odds={t("일반 70% · 에픽 22% · 레전드 7.5% · 신화 0.5%")}
          owned={save.owned}
          pity={save.pity}
          pullLog={save.pullLog}
          user={user}
          onPull={(n, p) => { void doPull(n, p); }}
          onBack={() => setScreen("menu")}
          onLogout={handleLogout}
        />
      )}

      {/* 룬 시스템 */}
      {screen === "runes" && progress && (
        <RuneScene progress={progress} save={save} onChange={(p, s) => { setProgress(p); setSave(s); }} onBack={() => setScreen("menu")} />
      )}

      {/* 출석부 · 임무 게시판 */}
      {screen === "attend" && <AttendanceScene save={save} onChange={(s) => { setSave(s); setProgress(loadProgress()); }} onBack={() => setScreen("menu")} />}
      {screen === "missions" && <MissionScene save={save} onChange={(s) => { setSave(s); setProgress(loadProgress()); }} onBack={() => setScreen("menu")} />}

      {/* 랭킹 */}
      {screen === "ranking" && (
        <RankingScene me={user.username} onBack={() => setScreen("menu")} />
      )}

      {/* 오래 생존하기 로비 */}
      {screen === "survival" && progress && (
        <SurvivalScene me={user.username} progress={progress} heroId={save.selected} heroName={getCharacter(save.selected).name} weekly={weekly}
          onStart={() => startRun("survival")} onChallenge={() => startRun("challenge")} onSettle={() => setSettleOpen(true)}
          onBack={() => setScreen("menu")} onProgress={setProgress} />
      )}

      {/* 주간 정산(지난주 순위 보상) */}
      {settleOpen && weekly && <WeeklySettlement status={weekly} onClaim={claimSettlement} onClose={() => setSettleOpen(false)} />}

      {/* 훈련을 마친 직후 메뉴 안내(코치 마크) — 복구 코드·정산 창이 먼저 닫힌 뒤에 */}
      {screen === "menu" && tourPending && !recovery && !settleOpen && !expired && <MenuTour onDone={() => setTourPending(false)} />}

      {/* 뽑기 연출 — 실시간 3D 소환 시네마틱(제단 점화 → 수렴 → 폭발 → 카드 현현·공개) */}
      {pullResults && (
        <SummonCinematic
          results={pullResults}
          getChar={(id) => ({ ...getCharacter(id), img: charEmblem(id) })}
          milestonesHit={pullMilestones}
          onClose={() => { setPullResults(null); setPullMilestones([]); }}
        />
      )}

      {/* 복구 코드 안내 */}
      {recovery && user && <RecoveryCodeModal code={recovery.code} username={user.username} reason={recovery.reason} onDone={() => setRecovery(null)} />}
      {overlays}

      {/* 풀스크린 씬(메뉴·뽑기·선택·스테이지·룬·랭킹·생존)에는 푸터 없음 */}
      {!["menu", "gacha", "select", "stages", "runes", "ranking", "survival", "guide", "attend", "missions"].includes(screen) && <SiteFooter className="mt-auto pt-10" />}
    </main>
  );
}

// 이미지가 있으면 그 이미지를, 로드 실패(파일 없음)하면 CSS 폴백(children)을 렌더.
// → 유저가 아트를 넣기 전에도 레이아웃이 그대로 동작하고, 아트를 넣으면 자동 교체.
// textArt: 그림에 한국어 글자가 그려져 있음 → 한국어가 아닌 언어에서는 HTML 폴백(children)을 쓴다.
// overlay: 그림 위에 겹쳐 그릴 HTML(그림 속 한국어 명판을 덮는 번역 명판 등).
function TryImg({ src, alt, className = "", textArt = false, overlay, children }: { src: string; alt: string; className?: string; textArt?: boolean; overlay?: React.ReactNode; children: React.ReactNode }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  if (failed || (textArt && getLang() !== "ko")) return <>{children}</>;
  // eslint-disable-next-line @next/next/no-img-element
  const img = <img src={src} alt={alt} draggable={false} onError={() => setFailed(true)} className={className} />;
  return overlay ? <span className="relative flex h-full max-w-full">{img}{overlay}</span> : img;
}

// 아치 아트 — public/stages/<id>.png. 없으면 돌 명판 스타일의 CSS 폴백.
// dim: 잠긴 스테이지는 흑백·저명도로 처리해 자연스럽게 비활성 표현.
// 아트 하단 명판에 한국어 이름·설명·난이도가 그려져 있어, 다른 언어에서는 같은 자리를 번역한 HTML 명판으로 덮는다.
function ArchCard({ stage, dim = false }: { stage: StageData; dim?: boolean }) {
  const plate = getLang() !== "ko" && (
    <span className={`pointer-events-none absolute inset-x-[6%] bottom-[0.5%] top-[71.5%] flex flex-col items-center justify-center rounded-[3px] border-[3px] border-[#4a4743] bg-[linear-gradient(180deg,#35332f,#1a1917)] px-[5%] text-center shadow-[inset_0_2px_10px_rgba(0,0,0,0.75)] [container-type:size] ${dim ? "brightness-[0.45] grayscale-[0.6]" : ""}`}>
      <span className="font-black leading-tight text-amber-300 [text-shadow:_0_2px_4px_rgba(0,0,0,0.9)]" style={{ fontSize: "19cqh" }}>{stage.name}</span>
      <span className="mt-[2%] font-bold leading-tight text-stone-200 [text-shadow:_0_1px_2px_rgba(0,0,0,0.9)]" style={{ fontSize: "11cqh" }}>{stage.desc}</span>
      <span className="mt-[3%] leading-none tracking-widest" style={{ fontSize: "13cqh" }}>{"🔥".repeat(stage.difficulty)}</span>
    </span>
  );
  return (
    <TryImg src={`/stages/${stage.id}.png`} alt={stage.name} overlay={plate || undefined}
      className={`h-full w-auto max-w-full select-none object-contain drop-shadow-[0_10px_30px_rgba(0,0,0,0.7)] ${dim ? "brightness-[0.45] grayscale-[0.6]" : ""}`}>
      <div className="flex h-full w-[min(72vw,360px)] flex-col items-center justify-end rounded-[14%_14%_8%_8%/10%_10%_6%_6%] border-4 border-stone-600/70 bg-gradient-to-b from-stone-800/60 to-stone-950/90 p-5 text-center shadow-[0_10px_30px_rgba(0,0,0,0.7)]">
        <span className="text-[22vh] leading-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]">{stage.icon}</span>
        <div className="mt-auto w-full rounded-lg border border-stone-600/70 bg-stone-900/80 px-3 py-2">
          <div className="text-xl font-black text-amber-300 [text-shadow:_0_2px_4px_rgba(0,0,0,0.9)]">{stage.name}</div>
          <div className="mt-0.5 text-[11px] font-bold leading-4 text-stone-300">{stage.desc}</div>
          <div className="mt-1 text-sm tracking-widest">{"🔥".repeat(stage.difficulty)}</div>
        </div>
      </div>
    </TryImg>
  );
}

// 고퀄 자물쇠 아이콘 — 금속 고리 + 골드 바디 + 열쇠구멍 + 하이라이트 (벡터, 모든 해상도 선명).
function LockIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <defs>
        <linearGradient id="lkBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe9a8" />
          <stop offset="0.45" stopColor="#f2b64e" />
          <stop offset="1" stopColor="#9c540f" />
        </linearGradient>
        <linearGradient id="lkShackle" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eef3fb" />
          <stop offset="0.55" stopColor="#b7c1d2" />
          <stop offset="1" stopColor="#7c8899" />
        </linearGradient>
      </defs>
      {/* 고리 */}
      <path d="M20 30 V22 a12 12 0 0 1 24 0 V30" stroke="#2b3240" strokeWidth="9" strokeLinecap="round" />
      <path d="M20 30 V22 a12 12 0 0 1 24 0 V30" stroke="url(#lkShackle)" strokeWidth="6" strokeLinecap="round" />
      {/* 바디 */}
      <rect x="13" y="29" width="38" height="29" rx="7" fill="url(#lkBody)" stroke="#5a3410" strokeWidth="2.5" />
      {/* 하이라이트 */}
      <rect x="18" y="33" width="7" height="20" rx="3.5" fill="#ffffff" opacity="0.28" />
      {/* 열쇠구멍 */}
      <circle cx="32" cy="41" r="4.5" fill="#4a2a0c" />
      <path d="M30 41 h4 l-1.2 10 h-1.6 z" fill="#4a2a0c" />
    </svg>
  );
}

// 스테이지 번호 보석 — 커팅/하이라이트가 있는 에메랄드 젬 (벡터, 선명).
function StageNumGem({ n }: { n: number }) {
  return (
    <span className="relative flex h-11 w-11 items-center justify-center sm:h-12 sm:w-12">
      <svg viewBox="0 0 48 48" className="absolute inset-0 h-full w-full drop-shadow-[0_2px_7px_rgba(16,185,129,0.65)]" aria-hidden>
        <defs>
          <linearGradient id="gemFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#9bffdd" />
            <stop offset="0.5" stopColor="#26c98d" />
            <stop offset="1" stopColor="#0a6b45" />
          </linearGradient>
        </defs>
        <path d="M24 1.5 L46.5 24 L24 46.5 L1.5 24 Z" fill="url(#gemFill)" stroke="#e4fff5" strokeWidth="2" strokeLinejoin="round" />
        {/* 커팅 패싯 하이라이트/섀도 */}
        <path d="M24 1.5 L35 13 L24 24 L13 13 Z" fill="#ffffff" opacity="0.26" />
        <path d="M1.5 24 L13 13 L24 24 L13 35 Z" fill="#ffffff" opacity="0.10" />
        <path d="M46.5 24 L35 13 L24 24 L35 35 Z" fill="#00140b" opacity="0.16" />
        <path d="M24 46.5 L35 35 L24 24 L13 35 Z" fill="#00140b" opacity="0.24" />
      </svg>
      <span className="relative text-base font-black text-white [text-shadow:_0_1px_2px_rgba(0,0,0,0.9)] sm:text-lg">{n}</span>
    </span>
  );
}

// 클리어 / 선택됨 배지 — 이미지 우선, 없으면 CSS 알약.
function StageBadge({ kind }: { kind: "cleared" | "selected" }) {
  const cleared = kind === "cleared";
  const src = cleared ? "/ui/badge-cleared.png" : "/ui/badge-selected.png";
  const label = cleared ? t("클리어 ★") : t("선택됨 ✓");
  return (
    <TryImg src={src} alt={label} textArt className="h-7 w-auto select-none drop-shadow-[0_3px_6px_rgba(0,0,0,0.7)] sm:h-8">
      <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-black shadow-[0_3px_6px_rgba(0,0,0,0.6)] ${cleared
        ? "border-amber-300/70 bg-gradient-to-b from-amber-400 to-amber-600 text-stone-900"
        : "border-emerald-300/70 bg-gradient-to-b from-emerald-400 to-emerald-600 text-white"}`}>{label}</span>
    </TryImg>
  );
}

// 좌/우 이동 화살표 — 이미지 우선(/ui/arrow-prev|next.webp), 없으면 불꽃 쉐브론.
function NavArrow({ dir, onClick }: { dir: "prev" | "next"; onClick: () => void }) {
  const prev = dir === "prev";
  return (
    <button onClick={onClick} aria-label={prev ? t("이전 스테이지") : t("다음 스테이지")}
      className="group fixed top-1/2 z-40 -translate-y-1/2 transition-transform duration-150 hover:scale-110 active:scale-95"
      style={prev ? { left: "clamp(6px,2.5vw,52px)" } : { right: "clamp(6px,2.5vw,52px)" }}>
      <TryImg src={prev ? "/ui/arrow-prev.png" : "/ui/arrow-next.png"} alt=""
        className="h-14 w-auto select-none drop-shadow-[0_0_12px_rgba(255,120,30,0.7)] sm:h-20">
        <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-orange-500/60 bg-black/50 text-3xl font-black text-orange-400 shadow-[0_0_14px_rgba(255,120,30,0.55)] sm:h-16 sm:w-16 sm:text-4xl">
          {prev ? "‹" : "›"}
        </span>
      </TryImg>
    </button>
  );
}

// 스테이지 선택 캐러셀 — 중앙 아치가 크게, 좌우 아치가 흐릿하게 엿보이는 구조.
function StageSelect({ stage, clearedStages, onSelect, onStart, onBack }: {
  stage: StageData; clearedStages: string[];
  onSelect: (s: StageData) => void; onStart: () => void; onBack: () => void;
}) {
  const n = STAGES.length;
  const [view, setView] = useState(() => Math.max(0, STAGES.findIndex((s) => s.id === stage.id)));
  const isUnlocked = (i: number) => i === 0 || clearedStages.includes(STAGES[i - 1].id);
  const go = (i: number) => {
    const next = ((i % n) + n) % n;
    setView(next);
    if (isUnlocked(next)) onSelect(STAGES[next]);
  };

  const cur = STAGES[view];
  const unlocked = isUnlocked(view);
  const cleared = clearedStages.includes(cur.id);
  const selected = unlocked && stage.id === cur.id;

  return (
    <section className="relative z-10 flex w-full max-w-6xl flex-1 flex-col items-center pb-4 pt-2">
      {/* 배경 — 판타지 풍경 이미지 + 가독성용 어두운 오버레이 */}
      <div className="pointer-events-none fixed inset-0 z-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ui/stage-select-bg.jpg" alt="" draggable={false} className="h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/45 to-black/75" />
      </div>

      {/* 타이틀 */}
      <div className="relative z-10 flex flex-col items-center">
        {/* 타이틀 — 장식 배너 이미지 */}
        <TryImg src="/ui/title-stages.png" alt={t("스테이지 선택")} textArt className="h-16 w-auto max-w-[90vw] select-none object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] sm:h-20">
          <h2 className="text-center text-3xl font-black tracking-wide text-amber-300 [text-shadow:_0_2px_0_#5a3a10,_0_4px_10px_rgba(0,0,0,0.8)] sm:text-4xl">{t("스테이지 선택")}</h2>
        </TryImg>
        {/* 설명 — HTML 텍스트(선명), 타이틀 바로 밑 */}
        <p className="-mt-1 max-w-2xl px-4 text-center text-sm font-bold text-slate-200/90 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)] sm:text-base">
          {t("땅마다 지정 난이도가 다릅니다. 뒤쪽 스테이지일수록 몹·보스가 강해집니다.")}
        </p>
      </div>

      {/* 캐러셀 */}
      <div className="relative z-10 flex w-full flex-1 items-center justify-center">
        <NavArrow dir="prev" onClick={() => go(view - 1)} />
        <NavArrow dir="next" onClick={() => go(view + 1)} />

        {/* 좌측 미리보기 아치 */}
        <button onClick={() => go(view - 1)} aria-hidden tabIndex={-1}
          className="absolute left-[2%] top-1/2 hidden h-[34vh] max-h-[360px] -translate-y-1/2 opacity-45 blur-[0.5px] transition hover:opacity-70 xl:block">
          <ArchCard stage={STAGES[(view - 1 + n) % n]} />
        </button>
        {/* 우측 미리보기 아치 */}
        <button onClick={() => go(view + 1)} aria-hidden tabIndex={-1}
          className="absolute right-[2%] top-1/2 hidden h-[34vh] max-h-[360px] -translate-y-1/2 opacity-45 blur-[0.5px] transition hover:opacity-70 xl:block">
          <ArchCard stage={STAGES[(view + 1) % n]} />
        </button>

        {/* 중앙 아치 */}
        <div className="relative z-20 flex h-[58vh] max-h-[560px] min-h-[320px] items-center justify-center">
          {/* 상단 배지 + 번호 */}
          <div className="absolute -top-1 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 sm:gap-3">
            {cleared ? <StageBadge kind="cleared" /> : <span className="w-16" />}
            <StageNumGem n={view + 1} />
            {selected ? <StageBadge kind="selected" /> : <span className="w-16" />}
          </div>

          <ArchCard stage={cur} dim={!unlocked} />

          {/* 잠금 오버레이 — 하드 박스 대신 부드러운 비네트 + 고퀄 자물쇠 */}
          {!unlocked && (
            <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-3"
              style={{ background: "radial-gradient(ellipse 58% 42% at 50% 46%, rgba(2,4,10,0.6) 0%, rgba(2,4,10,0.25) 55%, transparent 78%)" }}>
              <LockIcon className="h-16 w-16 drop-shadow-[0_6px_14px_rgba(0,0,0,0.85)] sm:h-20 sm:w-20" />
              <span className="whitespace-pre-line text-center text-sm font-black text-amber-100/95 [text-shadow:_0_2px_5px_rgba(0,0,0,0.95)] sm:text-base">{t("이전 스테이지를\n클리어하세요")}</span>
            </div>
          )}
        </div>
      </div>

      {/* 시작 / 뒤로 버튼 */}
      <div className="relative z-10 mt-2 flex items-center justify-center gap-4">
        <button onClick={() => { if (unlocked) onStart(); }} disabled={!unlocked} aria-label={t("이 스테이지로 시작")}
          className="group relative transition-transform duration-150 hover:scale-[1.03] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100">
          <TryImg src="/ui/btn-stage-start.png" alt={t("이 스테이지로 시작")} textArt className="h-14 w-auto select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] sm:h-16">
            <span className="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/60 bg-gradient-to-r from-fuchsia-500 via-purple-500 to-sky-500 px-8 py-3.5 text-lg font-black text-white shadow-[0_6px_18px_rgba(168,85,247,0.5)]">{t("이 스테이지로 시작")} ▶</span>
          </TryImg>
        </button>
        <button onClick={onBack} aria-label={t("뒤로")}
          className="group relative transition-transform duration-150 hover:scale-[1.03] active:scale-95">
          <TryImg src="/ui/btn-stage-back.png" alt={t("뒤로")} textArt className="h-14 w-auto select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] sm:h-16">
            <span className="inline-flex items-center gap-2 rounded-full border border-stone-500/60 bg-gradient-to-b from-stone-600 to-stone-800 px-8 py-3.5 text-lg font-black text-stone-100 shadow-[0_6px_18px_rgba(0,0,0,0.5)]">{t("← 뒤로")}</span>
          </TryImg>
        </button>
      </div>

      {/* 하단 스테이지 선택 점 */}
      <div className="relative z-10 mt-4 flex items-center justify-center gap-2">
        {STAGES.map((s, i) => {
          const on = i === view;
          const open = isUnlocked(i);
          return (
            <button key={s.id} onClick={() => go(i)} aria-label={`${i + 1}. ${s.name}`}
              className="relative flex flex-col items-center">
              {on && <span className="absolute -top-4 text-sm leading-none">🔥</span>}
              <span className={`h-3 w-3 rounded-full border transition-all ${on
                ? "scale-125 border-amber-200 bg-amber-400 shadow-[0_0_8px_rgba(255,180,60,0.8)]"
                : open ? "border-slate-400 bg-slate-500 hover:bg-slate-300" : "border-slate-700 bg-slate-800"}`} />
            </button>
          );
        })}
      </div>
    </section>
  );
}
// 메뉴 버튼 — 18.png에서 추출·업스케일한 고퀄 보석 타일 이미지(라벨 포함). 호버 시 부양+글로우.
function MenuButton({ img, label, onClick, glowColor, sfx, tour }: { img: string; label: string; onClick: () => void; glowColor: string; sfx: string; tour?: string }) {
  return (
    <button onClick={onClick} aria-label={label} data-sfx={sfx} data-hover="" data-tour={tour}
      className="group relative block w-full transition-transform duration-200 hover:-translate-y-1.5 active:translate-y-0 active:scale-95">
      {/* 색상 글로우(항상 은은, 호버 시 강조) */}
      <span className="pointer-events-none absolute inset-[9%] rounded-2xl opacity-45 blur-md transition-opacity duration-200 group-hover:opacity-100" style={{ boxShadow: `0 0 22px ${glowColor}` }} />
      <img src={img} alt={label} draggable={false}
        className="relative block h-auto w-full select-none drop-shadow-[0_4px_5px_rgba(0,0,0,0.55)] transition duration-200 group-hover:brightness-110" />
    </button>
  );
}

// 상단 바 작은 '가이드' 버튼 — 펼친 교본 선화 + 금테(다른 프레임 칩과 같은 높이)
// 복구 코드 재발급(분실 대비) — 가이드 버튼과 같은 소형 명판
function RecoveryButton({ onClick }: { onClick: () => void }) {
  return <PlateButton icon={<PlateIcon kind="key" />} label={t("복구 코드")} title={t("복구 코드 재발급")} onClick={onClick} />;
}
function GuideButton({ onClick }: { onClick: () => void }) {
  return <PlateButton icon={<PlateIcon kind="guide" />} label={t("가이드")} title={t("가이드 — 게임 하는 방법")} onClick={onClick} />;
}
// 로그아웃 — 버튼 그림(btn-logout.webp)에 한국어 「로그아웃」이 그려져 있어, 다른 언어에서는 같은 줄의 글자 명판 버튼으로
function LogoutButton({ onClick }: { onClick: () => void }) {
  return getLang() === "ko"
    ? <FrameButton src="/ui/btn-logout.webp" size="46px" onClick={onClick} title={t("로그아웃")} glow="rgba(255,120,40,0.6)" />
    : <PlateButton icon={null} label={t("로그아웃")} onClick={onClick} />;
}

// 게임 종료: 탭 닫기 시도 → 브라우저가 막으면(직접 연 탭은 스크립트로 못 닫음) 빈 페이지로 이동해 게임을 내림
function quitGame() {
  if (!window.confirm(t("게임을 종료할까요?"))) return;
  window.close();
  window.open("", "_self")?.close();   // 일부 브라우저(구형 크롬/엣지)는 이 우회로 닫힘
  window.setTimeout(() => { if (!window.closed) window.location.replace("about:blank"); }, 150);
}
