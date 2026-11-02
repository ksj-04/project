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
import { currentUser, logout, type SessionUser } from "@/lib/game/auth3d";

type Screen = "menu" | "select" | "stages" | "gacha" | "game";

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

  // 로그인 세션 복원
  useEffect(() => {
    const u = currentUser();
    if (u) { setActiveUser(u.username, u.isAdmin); setUser(u); setSave(loadSave()); }
    setAuthReady(true);
  }, []);
  useEffect(() => { if (screen === "select") setPreview(save.selected); }, [screen, save.selected]);

  const handleAuth = (u: SessionUser) => {
    setActiveUser(u.username, u.isAdmin);
    setUser(u);
    setSave(loadSave());
    setScreen("menu");
  };
  const handleLogout = () => {
    logout();
    setActiveUser(null);
    setUser(null);
    setSave(emptySave());
    setScreen("menu");
  };

  // 인증 게이트 — 로그인 전에는 로그인/회원가입 화면
  if (!authReady) return <main className="flex min-h-[100dvh] w-full items-center justify-center bg-[#05070f] text-white"><span className="text-sm font-bold text-slate-400">불러오는 중…</span></main>;
  if (!user) return <AuthScreen onAuth={handleAuth} />;

  if (screen === "game") {
    const char = getCharacter(save.selected);
    const opts = { ...buildEngineOptions(char, save.charLevel[char.id] ?? 1), sensitivity: save.sensitivity, startTheme: stage.theme, startChapter: stage.startChapter };
    return (
      <Game3D
        key={runKey}
        opts={opts}
        sensitivity={save.sensitivity}
        onSensitivity={(v) => setSave(setSensitivity(v))}
        onStageClear={() => { clearStage(stage.id); setSave(grantPullTickets().save); }}
        onMiniKill={() => setSave(grantPullTickets().save)}
        onExit={() => { setSave(loadSave()); setScreen("menu"); }}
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
          <FrameButton src="/ui/btn-logout.webp" size="46px" onClick={handleLogout} title="로그아웃" glow="rgba(255,120,40,0.6)" />
        </div>
      </div>

      {/* 메인 메뉴 — 생동감 있는 아트 배경 + 실제 메뉴 버튼 */}
      {screen === "menu" && (
        <>
          <MenuScene heroImg={charEmblem(save.selected)} heroName={getCharacter(save.selected).name} stageIcon={stage.icon} stageName={stage.name} />
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 px-4 pb-3">
            <div className="pointer-events-auto grid w-full max-w-2xl grid-cols-5 gap-2 sm:gap-3">
              <MenuButton onClick={() => { setRunKey((n) => n + 1); setScreen("game"); }} img="/menu-btn/start.webp" label="게임 시작" glowColor="rgba(255,140,30,0.6)" />
              <MenuButton onClick={() => setScreen("select")} img="/menu-btn/hero.webp" label="캐릭터 선택" glowColor="rgba(16,185,129,0.6)" />
              <MenuButton onClick={() => setScreen("stages")} img="/menu-btn/stages.webp" label="스테이지 선택" glowColor="rgba(56,189,248,0.6)" />
              <MenuButton onClick={() => setScreen("gacha")} img="/menu-btn/gacha.webp" label="뽑기" glowColor="rgba(192,38,211,0.6)" />
              <MenuButton onClick={quitGame} img="/menu-btn/exit.webp" label="게임 종료" glowColor="rgba(244,63,94,0.6)" />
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

      {/* 스테이지 선택 */}
      {screen === "stages" && (
        <div className="relative z-10 mt-8 w-full max-w-4xl">
          <h2 className="mb-1 text-center text-2xl font-black">스테이지 선택</h2>
          <p className="mb-4 text-center text-xs text-slate-400">맵마다 지형·난이도가 다릅니다. 뒤쪽 스테이지일수록 몹·보스가 강해집니다.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STAGES.map((s, i) => {
              const selected = stage.id === s.id;
              const unlocked = i === 0 || save.clearedStages.includes(STAGES[i - 1].id);
              const cleared = save.clearedStages.includes(s.id);
              return (
                <button key={s.id} disabled={!unlocked} onClick={() => { if (unlocked) setStage(s); }}
                  className={`relative flex flex-col items-center gap-2 rounded-2xl bg-slate-900/80 p-4 text-center ring-2 transition-all ${!unlocked ? "cursor-not-allowed opacity-60 ring-white/5" : selected ? "ring-emerald-400 hover:-translate-y-0.5" : "ring-white/10 hover:-translate-y-0.5"}`}>
                  <StageIcon stage={s} locked={!unlocked} />
                  <span className="text-sm font-black text-white">{s.name}</span>
                  <span className="text-[11px] leading-4 text-slate-400">{s.desc}</span>
                  <span className="mt-1 flex gap-0.5 text-xs">{"🔥".repeat(s.difficulty)}<span className="text-slate-600">{"·".repeat(4 - s.difficulty)}</span></span>
                  {cleared && <span className="absolute left-2 top-2 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-black text-black">클리어 ★</span>}
                  {selected && unlocked && <span className="absolute right-2 top-2 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-black text-white">선택됨 ✓</span>}
                  {!unlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-2xl bg-black/60">
                      <span className="text-3xl">🔒</span>
                      <span className="px-2 text-[10px] font-bold text-slate-300">이전 스테이지를<br />클리어하세요</span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mt-6 flex justify-center gap-3">
            <BigBtn onClick={() => { setRunKey((n) => n + 1); setScreen("game"); }} className="from-fuchsia-500 to-sky-500">이 스테이지로 시작 ▶</BigBtn>
            <BigBtn onClick={() => setScreen("menu")} className="from-slate-600 to-slate-500">← 뒤로</BigBtn>
          </div>
        </div>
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

      {/* 뽑기 연출 — 영상(10연차) + 카드 이미지에 캐릭터 공개 */}
      {pullResults && (
        <CardReveal
          results={pullResults}
          getChar={(id) => ({ ...getCharacter(id), img: charEmblem(id) })}
          milestonesHit={pullMilestones}
          onClose={() => { setPullResults(null); setPullMilestones([]); }}
        />
      )}

      {screen !== "menu" && screen !== "gacha" && screen !== "select" && <SiteFooter className="mt-auto pt-10" />}
    </main>
  );
}

// 스테이지 아이콘 — public/stages/<id>.webp가 있으면 이미지, 없으면 이모지로 폴백.
function StageIcon({ stage, locked }: { stage: StageData; locked: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className={`text-5xl ${locked ? "grayscale" : ""}`}>{stage.icon}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/stages/${stage.id}.webp`} alt={stage.name} draggable={false} onError={() => setFailed(true)}
    className={`h-16 w-16 object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] ${locked ? "grayscale" : ""}`} />;
}

function BigBtn({ children, onClick, className = "" }: { children: React.ReactNode; onClick: () => void; className?: string }) {
  return <button onClick={onClick} className={`w-64 rounded-full bg-gradient-to-r px-8 py-3.5 text-lg font-black text-white shadow-lg transition-all hover:brightness-110 active:scale-95 ${className}`}>{children}</button>;
}
// 메뉴 버튼 — 18.png에서 추출·업스케일한 고퀄 보석 타일 이미지(라벨 포함). 호버 시 부양+글로우.
function MenuButton({ img, label, onClick, glowColor }: { img: string; label: string; onClick: () => void; glowColor: string }) {
  return (
    <button onClick={onClick} aria-label={label}
      className="group relative block w-full transition-transform duration-200 hover:-translate-y-1.5 active:translate-y-0 active:scale-95">
      {/* 색상 글로우(항상 은은, 호버 시 강조) */}
      <span className="pointer-events-none absolute inset-[9%] rounded-2xl opacity-45 blur-md transition-opacity duration-200 group-hover:opacity-100" style={{ boxShadow: `0 0 22px ${glowColor}` }} />
      <img src={img} alt={label} draggable={false}
        className="relative block h-auto w-full select-none drop-shadow-[0_4px_5px_rgba(0,0,0,0.55)] transition duration-200 group-hover:brightness-110" />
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
