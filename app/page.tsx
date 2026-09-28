"use client";

import { useCallback, useEffect, useState } from "react";
import Leaderboard from "./_components/Leaderboard";
import GameClient from "./_components/GameClient";
import StageSelect from "./_components/StageSelect";
import CharacterSelect from "./_components/CharacterSelect";
import Shop from "./_components/Shop";
import { CurrencyChip } from "./_components/ui";
import { getCharacter, equippedItems, type ClientProfile } from "@/lib/game/meta";
import { readJson } from "@/lib/api";

type View = "loading" | "app" | "game" | "error";
type Tab = "stage" | "character" | "shop" | "ranking";

interface GameUser {
  username: string;
  displayName: string;
  bestScore: number;
  bestStage: number;
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "stage", label: "스테이지", icon: "🗺️" },
  { id: "character", label: "캐릭터", icon: "🦸" },
  { id: "shop", label: "상점", icon: "🎁" },
  { id: "ranking", label: "랭킹", icon: "🏆" },
];

export default function Home() {
  const [view, setView] = useState<View>("loading");
  const [user, setUser] = useState<GameUser | null>(null);
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [tab, setTab] = useState<Tab>("stage");
  const [rankKey, setRankKey] = useState(0);
  const [gameStage, setGameStage] = useState(0);
  const [bootError, setBootError] = useState("");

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
    setView("loading");
    setBootError("");
    try {
      // Try existing session; otherwise auto-create a guest (no login screen).
      let res = await fetch("/api/auth/me", { cache: "no-store" });
      let data = await readJson(res);
      if (!data.user) {
        res = await fetch("/api/auth/guest", { method: "POST" });
        data = await readJson(res);
        if (!res.ok) {
          throw new Error(typeof data.error === "string" ? data.error : "게스트 시작에 실패했습니다.");
        }
      }
      if (!data.user) throw new Error("세션을 만들 수 없습니다. 쿠키가 차단되어 있는지 확인해 주세요.");
      setUser(data.user as GameUser);

      // Profile must load, or the app would otherwise hang on the loading screen.
      const pres = await fetch("/api/profile", { cache: "no-store" });
      const pdata = await readJson(pres);
      if (!pres.ok || !pdata.profile) {
        throw new Error(typeof pdata.error === "string" ? pdata.error : "프로필을 불러오지 못했습니다.");
      }
      setProfile(pdata.profile as ClientProfile);
      setView("app");
    } catch (e) {
      setBootError(e instanceof Error ? e.message : "서버에 연결하지 못했습니다.");
      setView("error");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void boot();
  }, [boot]);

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

  if (view === "error") {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-[#070b16] px-6 text-center text-slate-300">
        <div className="text-2xl font-black text-white">
          <span className="text-sky-400">탕탕</span> 서바이버즈
        </div>
        <p className="max-w-sm text-sm font-bold text-rose-300">{bootError}</p>
        <button
          onClick={() => void boot()}
          className="rounded-full bg-sky-500 px-7 py-3 font-black text-white transition-all hover:bg-sky-400 active:scale-95"
        >
          다시 시도
        </button>
        <p className="max-w-sm text-xs text-slate-500">
          문제가 계속되면 개발 서버(npm run dev)가 하나만 실행 중인지, 서버에 데이터 저장 권한이 있는지 확인해 주세요.
        </p>
      </div>
    );
  }

  if (view === "loading" || !profile || !user) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-[#070b16] text-slate-400">
        <div className="text-2xl font-black text-white">
          <span className="text-sky-400">탕탕</span> 서바이버즈
        </div>
        <div className="text-sm">불러오는 중...</div>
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
            <span className="text-sky-400">탕탕</span> 서바이버즈
          </span>
          {profile.isAdmin && (
            <span className="rounded-md bg-rose-500 px-2 py-0.5 text-[10px] font-black text-white">관리자</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <CurrencyChip kind="gold" amount={profile.gold} />
          <CurrencyChip kind="diamond" amount={profile.diamond} />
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
