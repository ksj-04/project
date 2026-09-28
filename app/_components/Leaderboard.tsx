"use client";

import { useCallback, useEffect, useState } from "react";
import { readJson } from "@/lib/api";

interface Entry {
  rank: number;
  username: string;
  displayName: string;
  bestScore: number;
  bestStage: number;
  gamesPlayed: number;
  isMe: boolean;
}

interface Me {
  displayName: string;
  bestScore: number;
  bestStage: number;
  rank: number | null;
}

export default function Leaderboard({ refreshKey }: { refreshKey: number }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");

  const load = useCallback(async () => {
    setState("loading");
    try {
      const res = await fetch("/api/scores", { cache: "no-store" });
      const data = await readJson(res);
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "불러오기 실패");
      setEntries((data.leaderboard as Entry[]) ?? []);
      setMe((data.me as Me) ?? null);
      setState("ok");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    // Fetch leaderboard on mount / refresh; state updates happen after await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, refreshKey]);

  return (
    <div className="flex h-full flex-col rounded-3xl border border-white/10 bg-slate-950/60 p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-black text-white">🏆 실시간 랭킹</h2>
        <button
          onClick={() => void load()}
          className="rounded-lg bg-white/10 px-3 py-1 text-xs font-bold text-slate-300 hover:bg-white/20"
        >
          새로고침
        </button>
      </div>

      {me && (
        <div className="mb-3 flex items-center justify-between rounded-2xl bg-sky-500/15 px-4 py-2 ring-1 ring-sky-500/40">
          <div className="text-sm font-bold text-sky-200">
            내 순위{" "}
            <span className="text-white">{me.rank ? `${me.rank}위` : "기록 없음"}</span>
          </div>
          <div className="text-sm font-black text-white">{me.bestScore.toLocaleString()} 점</div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {state === "loading" && <p className="py-8 text-center text-slate-400">불러오는 중...</p>}
        {state === "error" && (
          <p className="py-8 text-center text-rose-400">랭킹을 불러오지 못했습니다.</p>
        )}
        {state === "ok" && entries.length === 0 && (
          <p className="py-8 text-center text-slate-400">
            아직 기록이 없습니다. 첫 번째 도전자가 되어 보세요!
          </p>
        )}
        {state === "ok" && (
          <ul className="flex flex-col gap-1.5">
            {entries.map((e) => (
              <li
                key={e.username}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 ${
                  e.isMe ? "bg-sky-500/20 ring-1 ring-sky-400/50" : "bg-white/5"
                }`}
              >
                <span
                  className={`w-8 text-center text-sm font-black ${
                    e.rank === 1 ? "text-yellow-300"
                    : e.rank === 2 ? "text-slate-200"
                    : e.rank === 3 ? "text-amber-500"
                    : "text-slate-400"
                  }`}
                >
                  {e.rank <= 3 ? ["🥇", "🥈", "🥉"][e.rank - 1] : e.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-white">
                    {e.displayName}
                    {e.isMe && <span className="ml-1 text-xs text-sky-300">(나)</span>}
                  </div>
                  <div className="truncate text-[11px] text-slate-400">
                    @{e.username} · 스테이지 {e.bestStage} · {e.gamesPlayed}판
                  </div>
                </div>
                <span className="text-sm font-black text-yellow-300">
                  {e.bestScore.toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
