"use client";

import { useEffect, useState } from "react";
import Game3D from "./_components/Game3D";
import MenuScene from "./_components/MenuScene";
import GachaScene from "./_components/GachaScene";
import CharacterSelectScene from "./_components/CharacterSelectScene";
import { FrameStat, FramePlate, FrameButton, FrameBadge } from "./_components/hudFrames";
import CardReveal from "./_components/CardReveal";
import AuthScreen from "./_components/AuthScreen";
import SiteFooter from "./_components/SiteFooter";
import {
  STAGES, STARTER_ID, getCharacter, charEmblem, buildEngineOptions,
  PULL_COST_SINGLE, PULL_COST_TEN, PULL_MILESTONES,
  type Grade, type StageData,
} from "@/lib/game/content3d";
import {
  loadSave, selectCharacter, setSensitivity, clearStage,
  gachaPull, claimSelector, upgradeChar, grantPullTickets, setActiveUser,
  type SaveData, type PullResult,
} from "@/lib/game/save3d";
import { fetchMe, logout, purgeLegacyLocalData, type SessionUser } from "@/lib/game/auth3d";
import { loadProgress, applyRunes, recordRun, setProgressCache, type Progress } from "@/lib/game/progress3d";
import { flushCloud, setCloudEnabled } from "@/lib/game/cloud";
import { RuneScene, RankingScene, SurvivalScene } from "./_components/MetaScenes";
import GuideScene from "./_components/GuideScene";
import RecoveryCodeModal from "./_components/RecoveryCodeModal";
import { issueRecovery } from "@/lib/game/auth3d";
import { menuAudio } from "@/lib/game/menuAudio";
import SoundToggle from "./_components/SoundToggle";

type Screen = "menu" | "select" | "stages" | "gacha" | "game" | "runes" | "ranking" | "survival" | "guide";

// 메인 메뉴 버튼(public/menu-btn/v3 — 불꽃/덩굴/수정 프레임 아트, 영문+한글 라벨 포함, 배경 투명)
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

function emptySave(): SaveData {
  return { gold: 0, owned: [STARTER_ID], copies: {}, charLevel: { [STARTER_ID]: 1 }, selected: STARTER_ID, sensitivity: 1, clearedStages: [], tickets: 3, pullTotal: 0, selectorTickets: 0, milestonesClaimed: [] };
}

export default function Home() {
  const [save, setSave] = useState<SaveData>(emptySave);
  const [screen, setScreen] = useState<Screen>("menu");
  const [runKey, setRunKey] = useState(0);
  const [stage, setStage] = useState<StageData>(STAGES[0]);
  const [preview, setPreview] = useState<string>(STARTER_ID);
  const [pullResults, setPullResults] = useState<PullResult[] | null>(null);
  const [pullMilestones, setPullMilestones] = useState<number[]>([]);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [survivalRun, setSurvivalRun] = useState(false); // 이번 판이 오래 생존하기인지

  // 복구 코드 안내(가입·재설정·재발급 직후 1회)
  const [recovery, setRecovery] = useState<{ code: string; reason: "signup" | "reset" | "issue" | "first" } | null>(null);
  // 서버에서 받은 계정 데이터로 게임 상태 구성(로그인·세션 복원 공통)
  const enter = (u: SessionUser, serverSave: unknown, serverProgress: unknown) => {
    setActiveUser(u.username, u.isAdmin, serverSave);
    setProgressCache(serverProgress);
    setCloudEnabled(true);
    setUser(u); setSave(loadSave()); setProgress(loadProgress());
    // 복구 코드가 없는 계정(복구 기능 이전에 가입) → 자동 발급해 안내
    if (u.needsRecovery) void issueRecovery().then((r) => { if (r.ok) setRecovery({ code: r.code, reason: "first" }); });
  };
  const reissueRecovery = () => {
    if (!window.confirm("복구 코드를 새로 발급할까요?\n이전 복구 코드는 더 이상 쓸 수 없게 됩니다.")) return;
    void issueRecovery().then((r) => { if (r.ok) setRecovery({ code: r.code, reason: "issue" }); else window.alert(r.error); });
  };
  // 로그인 세션 복원(서버 세션 쿠키) — 예전 브라우저 저장 계정은 폐기
  useEffect(() => {
    purgeLegacyLocalData();
    let alive = true;
    void fetchMe().then((me) => { if (!alive) return; if (me) enter(me.user, me.save, me.progress); setAuthReady(true); });
    return () => { alive = false; };
  }, []);
  // 사이트 음악/메뉴 효과음 — 게임 플레이 중엔 음악을 내리고, 메뉴로 돌아오면 다시 재생
  useEffect(() => { menuAudio.install(); }, []);
  useEffect(() => { menuAudio.setScene(screen !== "game"); }, [screen]);
  const startRun = (survival: boolean) => { setSurvivalRun(survival); setRunKey((n) => n + 1); setScreen("game"); };
  useEffect(() => { if (screen === "select") setPreview(save.selected); }, [screen, save.selected]);

  const handleAuth = (u: SessionUser, serverSave: unknown, serverProgress: unknown, rc?: { code: string; reason: "signup" | "reset" }) => {
    enter(rc ? { ...u, needsRecovery: false } : u, serverSave, serverProgress);
    if (rc) setRecovery(rc);
    setScreen("menu");
  };
  const handleLogout = () => {
    void (async () => {
      await flushCloud(); // 마지막 변경 저장 후 로그아웃
      await logout();
      setCloudEnabled(false);
      setActiveUser(null); setProgressCache(null);
      setUser(null);
      setSave(emptySave());
      setScreen("menu");
    })();
  };

  // 인증 게이트 — 로그인 전에는 로그인/회원가입 화면
  if (!authReady) return <main className="flex min-h-[100dvh] w-full items-center justify-center bg-[#05070f] text-white"><span className="text-sm font-bold text-slate-400">불러오는 중…</span></main>;
  if (!user) return <><AuthScreen onAuth={handleAuth} /><div className="fixed right-3 top-3 z-50"><SoundToggle /></div></>;

  if (screen === "game") {
    const char = getCharacter(save.selected);
    const base = applyRunes(buildEngineOptions(char, save.charLevel[char.id] ?? 1));
    const opts = survivalRun
      ? { ...base, sensitivity: save.sensitivity, survival: true } // 오래 생존하기: 전용 대형 맵 「태초의 왕국」·웨이브 1부터
      : { ...base, sensitivity: save.sensitivity, startTheme: stage.theme, startChapter: stage.startChapter };
    return (
      <Game3D
        key={runKey}
        opts={opts}
        sensitivity={save.sensitivity}
        onSensitivity={(v) => setSave(setSensitivity(v))}
        onStageClear={() => { if (!survivalRun) clearStage(stage.id); setSave(grantPullTickets().save); }}
        onMiniKill={() => setSave(grantPullTickets().save)}
        onResult={(r) => { const rw = recordRun(r, user, char.id, char.name); setProgress(loadProgress()); return rw; }}
        onExit={() => { setSave(loadSave()); setProgress(loadProgress()); setScreen(survivalRun ? "survival" : "menu"); }}
      />
    );
  }

  const doPull = (count: number, payWith: "ticket" | "gold") => {
    const out = gachaPull(count, payWith);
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
          <img src="/ui/logo-pandus.webp" alt="팬더스" draggable={false} className="h-14 w-auto select-none sm:h-16" />
        </h1>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <FrameStat src="/ui/chip-gold.webp"   value={save.gold}    size="46px" panel={{ left: 43, right: 4, top: 24, bottom: 24 }} fontSize="15px" color="#ffe8ad" maxChars={6} glow="rgba(255,196,80,0.55)" />
          <FrameStat src="/ui/chip-ticket.webp" value={save.tickets} size="46px" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="15px" color="#d6efff" maxChars={4} glow="rgba(90,190,255,0.55)" />
          {save.selectorTickets > 0 && <FrameStat src="/ui/chip-star.webp" value={save.selectorTickets} size="46px" panel={{ left: 46, right: 6, top: 26, bottom: 26 }} fontSize="15px" color="#f1d4ff" maxChars={4} glow="rgba(200,110,255,0.55)" />}
          {user?.isAdmin
            ? <FrameBadge src="/ui/badge-admin.webp" size="46px" alt="관리자" glow="rgba(255,80,66,0.6)" />
            : user && <FramePlate src="/ui/plate-user.webp" text={user.displayName} size="46px" panel={{ left: 14, right: 12, top: 28, bottom: 28 }} fontSize="14px" color="#ece6d4" glow="rgba(210,180,120,0.4)" />}
          {screen === "menu" && <GuideButton onClick={() => setScreen("guide")} />}
          {screen === "menu" && <RecoveryButton onClick={reissueRecovery} />}
          <SoundToggle />
          <FrameButton src="/ui/btn-logout.webp" size="46px" onClick={handleLogout} title="로그아웃" glow="rgba(255,120,40,0.6)" />
        </div>
      </div>

      {/* 가이드(게임 하는 방법) */}
      {screen === "guide" && <GuideScene onBack={() => setScreen("menu")} />}

      {/* 메인 메뉴 — 생동감 있는 아트 배경 + 실제 메뉴 버튼 */}
      {screen === "menu" && (
        <>
          <MenuScene heroImg={charEmblem(save.selected)} heroName={getCharacter(save.selected).name} stageIcon={stage.icon} stageName={stage.name} />
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 px-4 pb-3">
            <div className="pointer-events-auto grid w-full max-w-xl grid-cols-4 gap-1.5 sm:gap-2 lg:max-w-5xl lg:grid-cols-8">
              {MENU_ITEMS.map((m) => (
                <MenuButton key={m.key} img={`/menu-btn/v3/${m.key}.webp`} label={m.label} glowColor={m.glow}
                  sfx={m.key === "start" || m.key === "survival" ? "uiStart" : m.key === "gacha" || m.key === "runes" ? "uiMagic" : m.key === "exit" ? "uiBack" : "uiConfirm"}
                  onClick={() => {
                    switch (m.key) {
                      case "start": startRun(false); break;
                      case "hero": setScreen("select"); break;
                      case "stages": setScreen("stages"); break;
                      case "gacha": setScreen("gacha"); break;
                      case "runes": setProgress(loadProgress()); setSave(loadSave()); setScreen("runes"); break;
                      case "survival": setProgress(loadProgress()); setScreen("survival"); break;
                      case "ranking": setScreen("ranking"); break;
                      case "exit": quitGame(); break;
                    }
                  }} />
              ))}
            </div>
            <p className="text-center text-[11px] font-bold text-slate-300/80 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)]">WASD 이동 · Space 점프 · 마우스 시점 · ESC 메뉴</p>
            <SiteFooter variant="bar" />
          </div>
        </>
      )}

      {/* 캐릭터 선택 — 풀스크린 씬 */}
      {screen === "select" && (
        <CharacterSelectScene
          save={save} user={user} preview={preview} grade={GRADE}
          onPreview={setPreview}
          onSelect={(id) => setSave(selectCharacter(id))}
          onUpgrade={(id) => setSave(upgradeChar(id))}
          onClaim={(id) => setSave(claimSelector(id))}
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
          onStart={() => startRun(false)}
          onBack={() => setScreen("menu")}
        />
      )}

      {/* 소환(뽑기) — 풀스크린 몰입형 씬 */}
      {screen === "gacha" && (
        <GachaScene
          gold={save.gold}
          tickets={save.tickets}
          selectorTickets={save.selectorTickets}
          pullTotal={save.pullTotal}
          costSingle={PULL_COST_SINGLE}
          costTen={PULL_COST_TEN}
          milestones={PULL_MILESTONES}
          odds="일반 70% · 에픽 22% · 레전드 7.5% · 신화 0.5%"
          user={user}
          onPull={doPull}
          onBack={() => setScreen("menu")}
          onLogout={handleLogout}
        />
      )}

      {/* 룬 시스템 */}
      {screen === "runes" && progress && (
        <RuneScene progress={progress} save={save} onChange={(p, s) => { setProgress(p); setSave(s); }} onBack={() => setScreen("menu")} />
      )}

      {/* 랭킹 */}
      {screen === "ranking" && (
        <RankingScene me={user.username} onBack={() => setScreen("menu")} />
      )}

      {/* 오래 생존하기 로비 */}
      {screen === "survival" && progress && (
        <SurvivalScene me={user.username} progress={progress} heroId={save.selected} heroName={getCharacter(save.selected).name}
          onStart={() => startRun(true)} onBack={() => setScreen("menu")} onProgress={setProgress} />
      )}

      {/* 뽑기 연출 — 영상(10연차) + 카드 이미지에 캐릭터 공개 */}
      {pullResults && (
        <CardReveal
          results={pullResults}
          getChar={(id) => ({ ...getCharacter(id), img: charEmblem(id) })}
          milestonesHit={pullMilestones}
          onClose={() => { setPullResults(null); setPullMilestones([]); }}
        />
      )}

      {/* 복구 코드 안내 */}
      {recovery && user && <RecoveryCodeModal code={recovery.code} username={user.username} reason={recovery.reason} onDone={() => setRecovery(null)} />}

      {/* 풀스크린 씬(메뉴·뽑기·선택·스테이지·룬·랭킹·생존)에는 푸터 없음 */}
      {!["menu", "gacha", "select", "stages", "runes", "ranking", "survival", "guide"].includes(screen) && <SiteFooter className="mt-auto pt-10" />}
    </main>
  );
}

// 이미지가 있으면 그 이미지를, 로드 실패(파일 없음)하면 CSS 폴백(children)을 렌더.
// → 유저가 아트를 넣기 전에도 레이아웃이 그대로 동작하고, 아트를 넣으면 자동 교체.
function TryImg({ src, alt, className = "", children }: { src: string; alt: string; className?: string; children: React.ReactNode }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  if (failed) return <>{children}</>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} draggable={false} onError={() => setFailed(true)} className={className} />;
}

// 아치 아트 — public/stages/<id>.png. 없으면 돌 명판 스타일의 CSS 폴백.
// dim: 잠긴 스테이지는 흑백·저명도로 처리해 자연스럽게 비활성 표현.
function ArchCard({ stage, dim = false }: { stage: StageData; dim?: boolean }) {
  return (
    <TryImg src={`/stages/${stage.id}.png`} alt={stage.name}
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
  const label = cleared ? "클리어 ★" : "선택됨 ✓";
  return (
    <TryImg src={src} alt={label} className="h-7 w-auto select-none drop-shadow-[0_3px_6px_rgba(0,0,0,0.7)] sm:h-8">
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
    <button onClick={onClick} aria-label={prev ? "이전 스테이지" : "다음 스테이지"}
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
        <TryImg src="/ui/title-stages.png" alt="스테이지 선택" className="h-16 w-auto max-w-[90vw] select-none object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] sm:h-20">
          <h2 className="text-center text-3xl font-black tracking-wide text-amber-300 [text-shadow:_0_2px_0_#5a3a10,_0_4px_10px_rgba(0,0,0,0.8)] sm:text-4xl">스테이지 선택</h2>
        </TryImg>
        {/* 설명 — HTML 텍스트(선명), 타이틀 바로 밑 */}
        <p className="-mt-1 max-w-2xl px-4 text-center text-sm font-bold text-slate-200/90 [text-shadow:_0_1px_3px_rgba(0,0,0,0.95)] sm:text-base">
          땅마다 지정 난이도가 다릅니다. 뒤쪽 스테이지일수록 몹·보스가 강해집니다.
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
              <span className="text-center text-sm font-black text-amber-100/95 [text-shadow:_0_2px_5px_rgba(0,0,0,0.95)] sm:text-base">이전 스테이지를<br />클리어하세요</span>
            </div>
          )}
        </div>
      </div>

      {/* 시작 / 뒤로 버튼 */}
      <div className="relative z-10 mt-2 flex items-center justify-center gap-4">
        <button onClick={() => { if (unlocked) onStart(); }} disabled={!unlocked} aria-label="이 스테이지로 시작"
          className="group relative transition-transform duration-150 hover:scale-[1.03] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100">
          <TryImg src="/ui/btn-stage-start.png" alt="이 스테이지로 시작" className="h-14 w-auto select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] sm:h-16">
            <span className="inline-flex items-center gap-2 rounded-full border border-fuchsia-300/60 bg-gradient-to-r from-fuchsia-500 via-purple-500 to-sky-500 px-8 py-3.5 text-lg font-black text-white shadow-[0_6px_18px_rgba(168,85,247,0.5)]">이 스테이지로 시작 ▶</span>
          </TryImg>
        </button>
        <button onClick={onBack} aria-label="뒤로"
          className="group relative transition-transform duration-150 hover:scale-[1.03] active:scale-95">
          <TryImg src="/ui/btn-stage-back.png" alt="뒤로" className="h-14 w-auto select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] sm:h-16">
            <span className="inline-flex items-center gap-2 rounded-full border border-stone-500/60 bg-gradient-to-b from-stone-600 to-stone-800 px-8 py-3.5 text-lg font-black text-stone-100 shadow-[0_6px_18px_rgba(0,0,0,0.5)]">← 뒤로</span>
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
function MenuButton({ img, label, onClick, glowColor, sfx }: { img: string; label: string; onClick: () => void; glowColor: string; sfx: string }) {
  return (
    <button onClick={onClick} aria-label={label} data-sfx={sfx} data-hover=""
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
  return (
    <button onClick={onClick} aria-label="복구 코드 재발급" title="복구 코드 재발급"
      className="group flex h-[38px] items-center gap-1.5 rounded-lg px-2.5 transition hover:-translate-y-[1px] active:translate-y-0"
      style={{ background: "linear-gradient(180deg,#1c263c,#0b111d)", border: "1px solid rgba(125,211,252,0.5)", boxShadow: "inset 0 1px 0 rgba(200,236,255,0.15), 0 3px 8px rgba(0,0,0,0.55)" }}>
      <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="#7dd3fc" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
        <circle cx="8" cy="15" r="4" /><path d="M10.8 12.2 20 3M16 7l3 3M18 5l2 2" />
      </svg>
      <span className="text-[13px] font-bold tracking-wider text-sky-100 [text-shadow:_0_1px_2px_#000] group-hover:text-white">복구 코드</span>
    </button>
  );
}
function GuideButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label="가이드 — 게임 하는 방법" title="가이드"
      className="group flex h-[38px] items-center gap-1.5 rounded-lg px-2.5 transition hover:-translate-y-[1px] active:translate-y-0"
      style={{ background: "linear-gradient(180deg,#1c263c,#0b111d)", border: "1px solid rgba(233,201,122,0.55)", boxShadow: "inset 0 1px 0 rgba(255,236,182,0.18), 0 3px 8px rgba(0,0,0,0.55)" }}>
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="#e9c97a" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
        <path d="M12 6.5C10 5 6.5 4.5 3.5 5v13c3-.5 6.5 0 8.5 1.5 2-1.5 5.5-2 8.5-1.5V5c-3-.5-6.5 0-8.5 1.5z" />
        <path d="M12 6.5v13" />
      </svg>
      <span className="text-[13px] font-bold tracking-wider text-[#f1dfae] [text-shadow:_0_1px_2px_#000] group-hover:text-white">가이드</span>
    </button>
  );
}

// 게임 종료: 탭 닫기 시도 → 브라우저가 막으면(직접 연 탭은 스크립트로 못 닫음) 빈 페이지로 이동해 게임을 내림
function quitGame() {
  if (!window.confirm("게임을 종료할까요?")) return;
  window.close();
  window.open("", "_self")?.close();   // 일부 브라우저(구형 크롬/엣지)는 이 우회로 닫힘
  window.setTimeout(() => { if (!window.closed) window.location.replace("about:blank"); }, 150);
}
