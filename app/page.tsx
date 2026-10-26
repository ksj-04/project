"use client";

import { useEffect, useState } from "react";
import Game3D from "./_components/Game3D";
import MenuBackground from "./_components/MenuBackground";
import CharacterPreview from "./_components/CharacterPreview";
import AuthScreen from "./_components/AuthScreen";
import SiteFooter from "./_components/SiteFooter";
import {
  CHARACTERS, STAGES, STARTER_ID, GRADE_META, getCharacter, buildEngineOptions,
  PULL_COST_SINGLE, PULL_COST_TEN, PULL_MILESTONES,
  CHAR_MAX_LEVEL, upgradeCopyCost, upgradeGoldCost,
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
      {screen === "menu" && (
        <>
          <MenuBackground />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-black/55 to-black/85" />
        </>
      )}
      <div className="pointer-events-none absolute inset-0 opacity-40 [background:radial-gradient(circle_at_50%_25%,rgba(56,189,248,0.22),transparent_60%)]" />

      {/* 상단 바 */}
      <div className="relative z-10 flex w-full max-w-5xl flex-wrap items-center justify-between gap-2">
        <h1 className={`text-2xl font-black sm:text-3xl ${screen === "menu" ? "invisible" : ""}`}><span className="text-sky-400">서바이버</span> 오브 미스</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border-2 border-black/50 bg-amber-500/20 px-3 py-1.5 text-base font-black text-amber-300 ring-1 ring-amber-500/40">🪙 {save.gold}</span>
          <span className="rounded-full border-2 border-black/50 bg-sky-500/20 px-3 py-1.5 text-base font-black text-sky-300 ring-1 ring-sky-500/40">🎟 {save.tickets}</span>
          {save.selectorTickets > 0 && <span className="rounded-full border-2 border-black/50 bg-fuchsia-500/20 px-3 py-1.5 text-base font-black text-fuchsia-300 ring-1 ring-fuchsia-500/40">⭐ {save.selectorTickets}</span>}
          {user && (
            <span className={`rounded-full border-2 border-black/50 px-3 py-1.5 text-sm font-black ring-1 ${user.isAdmin ? "bg-rose-500/25 text-rose-200 ring-rose-500/50" : "bg-slate-700/40 text-slate-200 ring-white/15"}`}>
              {user.isAdmin ? "🛡 관리자" : `👤 ${user.displayName}`}
            </span>
          )}
          <button onClick={handleLogout} className="rounded-full border-2 border-black/50 bg-slate-800/70 px-3 py-1.5 text-sm font-black text-slate-300 ring-1 ring-white/10 transition-all hover:bg-slate-700 hover:text-white">로그아웃</button>
        </div>
      </div>

      {/* 메인 메뉴 */}
      {screen === "menu" && (
        <div className="relative z-10 mt-6 flex w-full max-w-md flex-col items-center">
          <div className="mb-6 mt-4 select-none text-center">
            <h1
              className="text-6xl font-black leading-none tracking-tight sm:text-7xl"
              style={{ backgroundImage: "linear-gradient(180deg,#ffe25a 0%,#ff8c1a 45%,#ff3b1a 78%,#c81414 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextStroke: "3px #2a0a00", filter: "drop-shadow(0 3px 0 rgba(0,0,0,0.6)) drop-shadow(0 0 18px rgba(255,120,20,0.55))" }}
            >
              서바이버 오브 미스
            </h1>
            <div className="mt-2 text-sm font-black tracking-[0.35em] text-amber-200/90 [text-shadow:_0_2px_4px_rgba(0,0,0,0.8)]">ROGUELIKE SURVIVAL</div>
          </div>

          <div className="mb-5 flex items-center gap-3 rounded-2xl border-2 border-black/60 bg-slate-900/70 px-4 py-2 shadow-[0_3px_0_rgba(0,0,0,0.5)]">
            <span className="text-3xl" style={{ fontFamily: "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif" }}>{getCharacter(save.selected).icon}</span>
            <div className="text-left">
              <div className="text-sm font-black text-white">{getCharacter(save.selected).name}</div>
              <div className="text-xs font-bold text-emerald-300">{stage.icon} {stage.name}</div>
            </div>
          </div>

          <div className="flex w-full flex-col gap-2.5">
            <MenuRow onClick={() => { setRunKey((n) => n + 1); setScreen("game"); }} tone="from-amber-400 to-amber-600" text="text-black" label="GAME START" sub="게임 시작" />
            <MenuRow onClick={() => setScreen("select")} tone="from-emerald-500 to-emerald-700" label="SELECT HERO" sub="캐릭터 선택" />
            <MenuRow onClick={() => setScreen("stages")} tone="from-sky-500 to-sky-700" label="STAGES" sub="스테이지 선택" />
            <MenuRow onClick={() => setScreen("gacha")} tone="from-fuchsia-500 to-violet-700" label="GACHA" sub="인형 뽑기" />
            <MenuRow onClick={() => { try { window.close(); } catch { /* ignore */ } }} tone="from-rose-600 to-rose-800" label="EXIT" sub="게임 종료" />
          </div>
          <p className="mt-5 text-center text-[11px] font-bold text-slate-500">v2.0 · WASD 이동 · Space 점프 · 마우스 시점 · ESC 메뉴</p>
        </div>
      )}

      {/* 캐릭터 선택 */}
      {screen === "select" && (() => {
        const pc = getCharacter(preview);
        const owned = save.owned.includes(pc.id);
        const isSel = save.selected === pc.id;
        const g = GRADE[pc.grade];
        const copies = save.copies[pc.id] ?? 0;
        const need = GRADE_META[pc.grade].copiesToUnlock;
        const lv = save.charLevel[pc.id] ?? 1;
        const maxed = lv >= CHAR_MAX_LEVEL;
        const upCopies = upgradeCopyCost(pc.grade, lv);
        const upGold = upgradeGoldCost(pc.grade, lv);
        const canUpgrade = owned && !maxed && copies >= upCopies && save.gold >= upGold;
        return (
          <div className="relative z-10 mt-6 w-full max-w-5xl">
            <h2 className="mb-4 text-center text-3xl font-black tracking-wide">캐릭터 선택</h2>
            <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                {CHARACTERS.map((c) => {
                  const u = save.owned.includes(c.id);
                  const sel = preview === c.id;
                  const cg = GRADE[c.grade];
                  return (
                    <button key={c.id} onClick={() => setPreview(c.id)}
                      className={`relative flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 bg-slate-900/80 p-1 ring-2 transition-all hover:-translate-y-0.5 ${sel ? "border-emerald-300 ring-emerald-400" : `border-black/50 ${cg.ring}`}`}>
                      {save.selected === c.id && <span className="absolute right-1 top-1 z-10 text-[10px]">✅</span>}
                      <span className={`flex h-11 w-11 items-center justify-center rounded-xl text-2xl sm:h-12 sm:w-12 sm:text-3xl ${!u ? "opacity-60 grayscale" : ""}`}
                        style={{ backgroundImage: `radial-gradient(circle at 34% 26%, rgba(255,255,255,0.5), rgba(255,255,255,0) 55%), ${cg.plate}`, boxShadow: "inset 0 2px 3px rgba(255,255,255,0.4), inset 0 -4px 7px rgba(0,0,0,0.45), 0 4px 7px rgba(0,0,0,0.5)" }}>
                        <span className="drop-shadow-[0_2px_2px_rgba(0,0,0,0.5)]" style={{ fontFamily: "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif" }}>{c.icon}</span>
                      </span>
                      <span className="text-center text-[9px] font-black leading-tight text-white">{c.name}</span>
                      {!u && <span className="absolute bottom-1 right-1 text-xs">🔒</span>}
                    </button>
                  );
                })}
              </div>
              {/* 상세 패널 */}
              <div className="rounded-2xl border-2 border-black/60 bg-slate-900/85 p-4 shadow-[0_4px_0_rgba(0,0,0,0.5)]">
                <div className="flex items-center justify-between">
                  <span className={`rounded-md px-2 py-0.5 text-[10px] font-black ${g.text} ring-1 ${g.ring}`}>{g.label}</span>
                  {owned ? <span className="text-xs font-black text-emerald-300">Lv.{lv}/{CHAR_MAX_LEVEL}{isSel ? " · 사용 중" : ""}</span> : <span className="text-xs font-black text-slate-400">미보유</span>}
                </div>
                <div className="mt-2 flex flex-col items-center">
                  <div className={`relative h-48 w-full overflow-hidden rounded-2xl ring-2 ring-white/15 ${g.glow}`}
                    style={{ background: "radial-gradient(circle at 50% 30%, rgba(60,70,100,0.5), rgba(5,7,15,0.92))", boxShadow: "inset 0 2px 6px rgba(255,255,255,0.12), inset 0 -10px 24px rgba(0,0,0,0.6)" }}>
                    <CharacterPreview ability={pc.ability} color={pc.color} className="absolute inset-0 h-full w-full" />
                    <span className="absolute left-2 top-2 rounded-lg bg-black/45 px-1.5 py-0.5 text-xl ring-1 ring-white/15" style={{ fontFamily: "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif" }}>{pc.icon}</span>
                    <span className={`absolute right-2 top-2 rounded-md px-2 py-0.5 text-[10px] font-black ${g.text} bg-black/45 ring-1 ${g.ring}`}>{g.label}</span>
                  </div>
                  <div className="mt-3 text-xl font-black text-white">{pc.name}</div>
                  <div className="text-center text-[11px] text-slate-400">{pc.desc}</div>
                </div>
                <div className="mt-3 flex flex-col gap-1.5">
                  <StatBar icon="❤️" label="체력" value={pc.stats.maxHp} pct={pc.stats.maxHp / 180} color="bg-rose-500" />
                  <StatBar icon="👟" label="이동" value={pc.stats.moveSpeed} pct={pc.stats.moveSpeed / 12} color="bg-emerald-500" />
                  <StatBar icon="⚔️" label="공격" value={`x${pc.stats.damageMult}`} pct={pc.stats.damageMult / 1.5} color="bg-amber-500" />
                  <StatBar icon="⚡" label="연사" value={`x${pc.stats.fireRateMult}`} pct={pc.stats.fireRateMult / 1.5} color="bg-sky-500" />
                </div>
                <div className="mt-3 rounded-xl bg-black/40 p-3 ring-1 ring-white/10">
                  <div className="text-[10px] font-black uppercase tracking-widest text-fuchsia-300">고유 능력</div>
                  <div className="text-sm font-black text-white">{pc.abilityName}</div>
                  <div className="mt-1 text-[11px] leading-4 text-slate-300">{pc.desc}</div>
                </div>

                {/* 사본 진행도 */}
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[10px] font-bold text-slate-300"><span>🧩 사본</span><span>{copies}{owned ? "" : ` / ${need}`}</span></div>
                  <div className="h-2.5 overflow-hidden rounded-full border border-black/50 bg-black/50">
                    <div className="h-full bg-gradient-to-r from-fuchsia-400 to-violet-500" style={{ width: `${Math.min(100, owned ? (upCopies ? (copies / upCopies) * 100 : 0) : (copies / need) * 100)}%` }} />
                  </div>
                </div>

                {owned ? (
                  <div className="mt-3 flex flex-col gap-2">
                    <button onClick={() => setSave(selectCharacter(pc.id))} disabled={isSel}
                      className={`w-full rounded-xl border-2 border-black/50 py-2.5 text-base font-black ${isSel ? "bg-emerald-700 text-white" : "bg-emerald-500 text-black hover:bg-emerald-400"}`}>
                      {isSel ? "선택됨 ✓" : "이 영웅 선택"}
                    </button>
                    <button onClick={() => setSave(upgradeChar(pc.id))} disabled={!canUpgrade}
                      className={`w-full rounded-xl border-2 border-black/50 py-2.5 text-sm font-black ${maxed ? "bg-slate-700 text-slate-400" : canUpgrade ? "bg-amber-500 text-black hover:bg-amber-400" : "bg-slate-700 text-slate-400"}`}>
                      {maxed ? "최대 강화 ★" : `강화 (🧩${upCopies} · 🪙${upGold})`}
                    </button>
                  </div>
                ) : save.selectorTickets > 0 ? (
                  <button onClick={() => setSave(claimSelector(pc.id))}
                    className="mt-3 w-full rounded-xl border-2 border-black/50 bg-fuchsia-500 py-3 text-base font-black text-white hover:bg-fuchsia-400">
                    ⭐ 지정 선택권으로 해금
                  </button>
                ) : (
                  <div className="mt-3 w-full rounded-xl border-2 border-black/50 bg-slate-800 py-3 text-center text-sm font-black text-slate-300">
                    🔒 뽑기로 사본 {need}개 모으면 해금
                  </div>
                )}
              </div>
            </div>
            <div className="mt-6 flex justify-center"><BigBtn onClick={() => setScreen("menu")} className="from-slate-600 to-slate-500">← 뒤로</BigBtn></div>
          </div>
        );
      })()}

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
                  <span className={`text-5xl ${!unlocked ? "grayscale" : ""}`}>{s.icon}</span>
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

      {/* 가챠(인형뽑기) */}
      {screen === "gacha" && (() => {
        const next = PULL_MILESTONES.find((m) => save.pullTotal < m);
        const prevM = [...PULL_MILESTONES].reverse().find((m) => save.pullTotal >= m) ?? 0;
        const mPct = next ? ((save.pullTotal - prevM) / (next - prevM)) * 100 : 100;
        return (
          <div className="relative z-10 mt-8 w-full max-w-2xl">
            <h2 className="mb-1 text-center text-3xl font-black">🎪 인형 뽑기</h2>
            <p className="mb-4 text-center text-xs text-slate-400">뽑기권(🎟)은 스테이지 클리어·중간보스 처치 시 50% 확률로 3장 획득. 골드로도 뽑을 수 있어요.</p>

            {/* 뽑기 기계 */}
            <div className="mx-auto mb-5 flex w-full max-w-sm flex-col items-center rounded-3xl border-4 border-fuchsia-900/60 bg-gradient-to-b from-fuchsia-600/30 to-slate-900/60 p-5 shadow-[0_8px_0_rgba(0,0,0,0.4)]">
              <div className="text-6xl">🎰</div>
              <div className="mt-2 text-center text-[11px] font-bold text-slate-300">일반 70% · 에픽 22% · 레전드 7.5% · 신화 0.5%</div>
            </div>

            {/* 뽑기 버튼 */}
            <div className="grid grid-cols-2 gap-2">
              <PullBtn disabled={save.tickets < 1} onClick={() => doPull(1, "ticket")} tone="from-sky-500 to-sky-700">🎟 1회 (뽑기권)</PullBtn>
              <PullBtn disabled={save.tickets < 10} onClick={() => doPull(10, "ticket")} tone="from-sky-600 to-indigo-700">🎟 10연 (뽑기권)</PullBtn>
              <PullBtn disabled={save.gold < PULL_COST_SINGLE} onClick={() => doPull(1, "gold")} tone="from-amber-500 to-amber-700" textTone="text-black">🪙 1회 ({PULL_COST_SINGLE})</PullBtn>
              <PullBtn disabled={save.gold < PULL_COST_TEN} onClick={() => doPull(10, "gold")} tone="from-amber-500 to-orange-700" textTone="text-black">🪙 10연 ({PULL_COST_TEN})</PullBtn>
            </div>

            {/* 누적 보상 진행도 */}
            <div className="mt-5 rounded-2xl bg-slate-900/80 p-4 ring-1 ring-white/10">
              <div className="mb-1 flex justify-between text-xs font-bold text-slate-300">
                <span>⭐ 누적 뽑기 보상 (지정 선택권)</span>
                <span>{save.pullTotal}{next ? ` / ${next}` : " · 전부 달성"}</span>
              </div>
              <div className="h-3 overflow-hidden rounded-full border border-black/50 bg-black/50">
                <div className="h-full bg-gradient-to-r from-fuchsia-400 to-amber-400" style={{ width: `${mPct}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PULL_MILESTONES.map((m) => (
                  <span key={m} className={`rounded-full px-2 py-0.5 text-[10px] font-black ${save.pullTotal >= m ? "bg-amber-500 text-black" : "bg-slate-700 text-slate-400"}`}>{m}회 ⭐</span>
                ))}
              </div>
              <p className="mt-2 text-[10px] text-slate-500">지정 선택권(⭐)은 캐릭터 선택 화면에서 원하는 캐릭터를 즉시 해금하는 데 쓸 수 있어요.</p>
            </div>

            <div className="mt-6 flex justify-center">
              <BigBtn onClick={() => setScreen("menu")} className="from-slate-600 to-slate-500">← 뒤로</BigBtn>
            </div>
          </div>
        );
      })()}

      {/* 뽑기 결과 모달 */}
      {pullResults && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md" onClick={() => { setPullResults(null); setPullMilestones([]); }}>
          <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-slate-950/95 p-6 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-4 text-2xl font-black text-white">✨ 뽑기 결과 ✨</h3>
            <div className={`grid gap-2 ${pullResults.length > 1 ? "grid-cols-5" : "grid-cols-1 justify-items-center"}`}>
              {pullResults.map((r, i) => {
                const c = getCharacter(r.id);
                const cg = GRADE[c.grade];
                return (
                  <div key={i} className={`flex flex-col items-center gap-1 rounded-xl border-2 border-black/50 bg-slate-900/80 p-2 ring-2 ${cg.ring} ${cg.glow}`}
                    style={{ animation: `pop 0.3s ease-out both`, animationDelay: `${i * 0.05}s` }}>
                    <span className={`flex h-12 w-12 items-center justify-center rounded-xl text-2xl ${c.grade === "mythic" || c.grade === "legendary" ? "animate-pulse" : ""}`}
                      style={{ backgroundImage: `radial-gradient(circle at 34% 26%, rgba(255,255,255,0.5), rgba(255,255,255,0) 55%), ${cg.plate}`, boxShadow: "inset 0 2px 3px rgba(255,255,255,0.4), inset 0 -4px 7px rgba(0,0,0,0.45)" }}>
                      <span style={{ fontFamily: "'Segoe UI Emoji','Noto Color Emoji','Apple Color Emoji',sans-serif" }}>{c.icon}</span>
                    </span>
                    <span className={`text-[9px] font-black ${cg.text}`}>{cg.label}</span>
                    <span className="text-[9px] font-bold text-white leading-tight">{c.name}</span>
                    {r.isNew ? <span className="rounded bg-emerald-500 px-1 text-[8px] font-black text-black">NEW!</span>
                      : <span className="text-[8px] text-slate-400">+1 사본</span>}
                  </div>
                );
              })}
            </div>
            {pullMilestones.length > 0 && (
              <div className="mt-4 rounded-xl bg-fuchsia-600/30 p-2 text-sm font-black text-fuchsia-200 ring-1 ring-fuchsia-500/50">
                ⭐ 누적 보상 달성! 지정 선택권 +{pullMilestones.length}
              </div>
            )}
            <button onClick={() => { setPullResults(null); setPullMilestones([]); }} className="mt-5 rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 px-8 py-2.5 text-base font-black text-white hover:brightness-110">확인</button>
          </div>
          <style>{`@keyframes pop{0%{transform:scale(0.4);opacity:0}100%{transform:scale(1);opacity:1}}`}</style>
        </div>
      )}

      <SiteFooter className="mt-auto pt-10" />
    </main>
  );
}

function BigBtn({ children, onClick, className = "" }: { children: React.ReactNode; onClick: () => void; className?: string }) {
  return <button onClick={onClick} className={`w-64 rounded-full bg-gradient-to-r px-8 py-3.5 text-lg font-black text-white shadow-lg transition-all hover:brightness-110 active:scale-95 ${className}`}>{children}</button>;
}
function PullBtn({ children, onClick, disabled, tone, textTone = "text-white" }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; tone: string; textTone?: string }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`rounded-2xl border-2 border-black/60 bg-gradient-to-b ${tone} ${textTone} px-4 py-4 text-base font-black shadow-[0_4px_0_rgba(0,0,0,0.5)] transition-all hover:brightness-110 active:translate-y-0.5 disabled:opacity-40 disabled:grayscale`}>
      {children}
    </button>
  );
}
function MenuRow({ label, sub, onClick, tone, text = "text-white" }: { label: string; sub?: string; onClick: () => void; tone: string; text?: string }) {
  return (
    <button onClick={onClick}
      className={`flex w-full items-baseline justify-center gap-2 rounded-xl border-2 border-black/60 bg-gradient-to-b ${tone} px-6 py-3 ${text} shadow-[0_4px_0_rgba(0,0,0,0.5)] transition-all hover:brightness-110 active:translate-y-0.5 active:shadow-[0_2px_0_rgba(0,0,0,0.5)] [text-shadow:_0_1px_1px_rgba(0,0,0,0.5)]`}>
      <span className="text-xl font-black tracking-wide">{label}</span>
      {sub && <span className="text-xs font-bold opacity-80">{sub}</span>}
    </button>
  );
}
function StatBar({ icon, label, value, pct, color }: { icon: string; label: string; value: number | string; pct: number; color: string }) {
  const w = Math.max(6, Math.min(100, pct * 100));
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-[11px] font-bold text-slate-300">{icon}{label}</span>
      <div className="h-3 flex-1 overflow-hidden rounded-full border border-black/50 bg-black/50">
        <div className={`h-full ${color}`} style={{ width: `${w}%` }} />
      </div>
      <span className="w-10 shrink-0 text-right text-[11px] font-black text-white">{value}</span>
    </div>
  );
}
