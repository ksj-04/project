"use client";

import { useCallback, useEffect, useState } from "react";
import AuthPanel, { type AuthedUser } from "./_components/AuthPanel";
import Leaderboard from "./_components/Leaderboard";
import GameClient from "./_components/GameClient";
import StageSelect from "./_components/StageSelect";
import CharacterSelect from "./_components/CharacterSelect";
import Shop from "./_components/Shop";
import { CurrencyChip } from "./_components/ui";
import { getCharacter, equippedItems, type ClientProfile } from "@/lib/game/meta";
import { readJson } from "@/lib/api";

type View = "loading" | "auth" | "app" | "game";
type Tab = "stage" | "character" | "shop" | "ranking";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "stage", label: "스테이지", icon: "🗺️" },
  { id: "character", label: "캐릭터", icon: "🦸" },
  { id: "shop", label: "상점", icon: "🎁" },
  { id: "ranking", label: "랭킹", icon: "🏆" },
];

export default function Home() {
  const [view, setView] = useState<View>("loading");
  const [user, setUser] = useState<AuthedUser | null>(null);
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [tab, setTab] = useState<Tab>("stage");
  const [rankKey, setRankKey] = useState(0);
  const [gameStage, setGameStage] = useState(0);

  const loadProfile = useCallback(async () => {
    try {
      const res = await fetch("/api/profile", { cache: "no-store" });
      const data = await readJson(res);
      if (data.profile) setProfile(data.profile as ClientProfile);
    } catch {
      /* ignore */
    }
  }, []);

  const boot = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await readJson(res);
      if (data.user) {
        setUser(data.user as AuthedUser);
        await loadProfile();
        setView("app");
      } else {
        setUser(null);
        setView("auth");
      }
    } catch {
      setView("auth");
    }
  }, [loadProfile]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void boot();
  }, [boot]);

  const handleAuth = async (u: AuthedUser) => {
    setUser(u);
    await loadProfile();
    setView("app");
    setRankKey((k) => k + 1);
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setProfile(null);
    setView("auth");
  };

  const startGame = (stageIndex: number) => {
    setGameStage(stageIndex);
    setView("game");
  };

  const exitGame = () => {
    setView("app");
    setTab("stage");
    setRankKey((k) => k + 1);
    void loadProfile();
  };

  // ----- game view -----
  if (view === "game" && user && profile) {
    const character = getCharacter(profile.selectedChar);
    return (
      <GameClient
        displayName={user.displayName}
        startStage={gameStage}
        character={character}
        equipped={equippedItems(profile)}
        onExit={exitGame}
        onReward={(p) => setProfile(p)}
      />
    );
  }

  // ----- auth view -----
  if (view === "auth") {
    return (
      <div className="min-h-[100dvh] w-full bg-gradient-to-b from-[#0b1020] via-[#0d1228] to-[#050710] text-white">
        <div className="mx-auto grid min-h-[100dvh] max-w-6xl items-center gap-10 px-5 py-8 sm:px-8 lg:grid-cols-2">
          <div>
            <h1 className="text-3xl font-black tracking-tight sm:text-5xl">
              <span className="text-sky-400">탕탕</span> 서바이버즈
            </h1>
            <p className="mt-3 max-w-md leading-7 text-slate-300">
              몰려오는 적을 쓸어담는 로그라이크 액션. 캐릭터를 모으고, 장비를 뽑고, 스테이지를
              정복해 랭킹에 이름을 올리세요.
            </p>
            <ul className="mt-6 flex flex-col gap-2 text-sm text-slate-300">
              <li>🦸 10종 캐릭터와 등급별 장비 뽑기</li>
              <li>🗺️ 12개 스테이지 · 클리어 보상</li>
              <li>🎲 레벨업 무작위 강화</li>
              <li>🏆 회원 전용 실시간 랭킹</li>
            </ul>
          </div>
          <div className="flex justify-center lg:justify-end">
            <AuthPanel onAuth={handleAuth} />
          </div>
        </div>
      </div>
    );
  }

  if (view === "loading" || !profile || !user) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#070b16] text-slate-400">
        불러오는 중...
      </div>
    );
  }

  // ----- app shell -----
  return (
    <div className="flex h-[100dvh] w-full flex-col bg-gradient-to-b from-[#0b1020] to-[#050710] text-white">
      {/* top bar */}
      <header className="flex items-center justify-between gap-2 border-b border-white/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-lg font-black">
            <span className="text-sky-400">탕탕</span>
          </span>
          {profile.isAdmin && (
            <span className="rounded-md bg-rose-500 px-2 py-0.5 text-[10px] font-black text-white">
              관리자
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <CurrencyChip kind="gold" amount={profile.gold} />
          <CurrencyChip kind="diamond" amount={profile.diamond} />
          <button
            onClick={logout}
            className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-bold text-slate-300 hover:bg-white/20"
            title={`${user.displayName} 로그아웃`}
          >
            나가기
          </button>
        </div>
      </header>

      {/* content */}
      <main className="mx-auto min-h-0 w-full max-w-2xl flex-1 px-4 py-4">
        {tab === "stage" && <StageSelect profile={profile} onPlay={startGame} />}
        {tab === "character" && <CharacterSelect profile={profile} onProfile={setProfile} />}
        {tab === "shop" && <Shop profile={profile} onProfile={setProfile} />}
        {tab === "ranking" && <Leaderboard refreshKey={rankKey} />}
      </main>

      {/* bottom nav */}
      <nav className="border-t border-white/10 bg-slate-950/80 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto flex max-w-2xl">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] font-bold transition-colors ${
                tab === t.id ? "text-sky-400" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              <span className={`text-xl transition-transform ${tab === t.id ? "scale-110" : ""}`}>{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
