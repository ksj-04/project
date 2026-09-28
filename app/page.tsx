"use client";

import { useCallback, useEffect, useState } from "react";
import AuthPanel, { type AuthedUser } from "./_components/AuthPanel";
import Leaderboard from "./_components/Leaderboard";
import GameClient from "./_components/GameClient";
import { STAGES, WEAPON_META } from "@/lib/game/content";

type View = "loading" | "auth" | "menu" | "game";

export default function Home() {
  const [view, setView] = useState<View>("loading");
  const [user, setUser] = useState<AuthedUser | null>(null);
  const [rankKey, setRankKey] = useState(0);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json();
      if (data.user) {
        setUser(data.user);
        setView("menu");
      } else {
        setUser(null);
        setView("auth");
      }
    } catch {
      setView("auth");
    }
  }, []);

  useEffect(() => {
    // Restore session on mount; state updates happen after await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshUser();
  }, [refreshUser]);

  const handleAuth = (u: AuthedUser) => {
    setUser(u);
    setView("menu");
    setRankKey((k) => k + 1);
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setView("auth");
  };

  const exitGame = () => {
    setView("menu");
    setRankKey((k) => k + 1);
    void refreshUser();
  };

  if (view === "game" && user) {
    return <GameClient displayName={user.displayName} onExit={exitGame} />;
  }

  return (
    <div className="min-h-[100dvh] w-full bg-gradient-to-b from-[#0b1020] via-[#0d1228] to-[#050710] text-white">
      <div className="mx-auto flex min-h-[100dvh] max-w-6xl flex-col px-5 py-8 sm:px-8">
        {/* Header */}
        <header className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl">
              <span className="text-sky-400">탕탕</span> 서바이버즈
            </h1>
            <p className="text-xs font-bold text-slate-400">로그라이크 생존 액션</p>
          </div>
          {user && view === "menu" && (
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-sm font-black text-white">{user.displayName}</div>
                <div className="text-[11px] text-slate-400">@{user.username}</div>
              </div>
              <button
                onClick={logout}
                className="rounded-lg bg-white/10 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-white/20"
              >
                로그아웃
              </button>
            </div>
          )}
        </header>

        {view === "loading" && (
          <div className="flex flex-1 items-center justify-center text-slate-400">불러오는 중...</div>
        )}

        {view === "auth" && (
          <div className="grid flex-1 items-center gap-10 lg:grid-cols-2">
            <div>
              <h2 className="text-4xl font-black leading-tight sm:text-5xl">
                몰려오는 적을 <span className="text-rose-400">쓸어버려라</span>
              </h2>
              <p className="mt-4 max-w-md leading-7 text-slate-300">
                자동으로 발사되는 무기로 끝없이 밀려드는 적을 처치하고, 레벨업마다 무작위로 등장하는
                강화를 골라 나만의 빌드를 완성하세요. 12개 스테이지가 점점 더 거세집니다.
              </p>
              <ul className="mt-6 flex flex-col gap-2 text-sm text-slate-300">
                <li>⚔️ 7종 무기 조합과 스탯 강화 시스템</li>
                <li>🎲 레벨업마다 무작위 스킬 선택지</li>
                <li>🏆 회원 전용 실시간 점수 랭킹</li>
                <li>🌐 서버에 안전하게 저장되는 내 기록</li>
              </ul>
            </div>
            <div className="flex justify-center lg:justify-end">
              <AuthPanel onAuth={handleAuth} />
            </div>
          </div>
        )}

        {view === "menu" && user && (
          <div className="grid flex-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
            {/* Left: play + build info */}
            <div className="flex flex-col gap-6">
              <div className="rounded-3xl border border-white/10 bg-slate-950/60 p-6">
                <div className="grid grid-cols-2 gap-3">
                  <StatCard label="최고 점수" value={user.bestScore.toLocaleString()} accent />
                  <StatCard label="최고 스테이지" value={`${user.bestStage} / ${STAGES.length}`} />
                </div>
                <button
                  onClick={() => setView("game")}
                  className="mt-5 w-full rounded-2xl bg-gradient-to-r from-rose-500 to-orange-400 py-4 text-xl font-black text-white transition-all hover:brightness-110"
                >
                  ▶ 게임 시작
                </button>
                <p className="mt-3 text-center text-xs text-slate-400">
                  이동: WASD / 방향키 · 무기: 자동 발사
                </p>
              </div>

              <div className="rounded-3xl border border-white/10 bg-slate-950/60 p-6">
                <h3 className="mb-3 text-sm font-black text-white">무기 도감</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {Object.entries(WEAPON_META).map(([id, w]) => (
                    <div key={id} className="rounded-xl bg-white/5 p-3">
                      <div className="text-lg">{w.icon}</div>
                      <div className="text-xs font-black text-white">{w.name}</div>
                      <div className="mt-0.5 text-[10px] leading-4 text-slate-400">{w.description}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: leaderboard */}
            <div className="min-h-[360px] lg:h-[calc(100dvh-8rem)]">
              <Leaderboard refreshKey={rankKey} />
            </div>
          </div>
        )}

        <footer className="mt-8 text-center text-[11px] text-slate-600">
          탕탕 서바이버즈 · Next.js + Canvas · 데이터는 서버(SQLite)에 저장됩니다
        </footer>
      </div>
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-2xl bg-white/5 p-4">
      <div className={`text-3xl font-black ${accent ? "text-yellow-300" : "text-white"}`}>{value}</div>
      <div className="mt-1 text-xs font-bold text-slate-400">{label}</div>
    </div>
  );
}
