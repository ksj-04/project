"use client";

import { STAGES, WEAPON_META } from "@/lib/game/content";
import { getCharacter, stageReward, type ClientProfile } from "@/lib/game/meta";

export default function StageSelect({
  profile,
  onPlay,
}: {
  profile: ClientProfile;
  onPlay: (stageIndex: number) => void;
}) {
  const character = getCharacter(profile.selectedChar);

  return (
    <div className="flex h-full flex-col">
      {/* selected character banner */}
      <div className="mb-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-black/40 text-2xl ring-1 ring-white/10">
          {character.emoji}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-black text-white">{character.name}</div>
          <div className="text-[11px] text-slate-400">
            출전 · 시작 무기 {WEAPON_META[character.startWeapon].icon} {WEAPON_META[character.startWeapon].name}
          </div>
        </div>
        <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-black text-emerald-300">
          클리어 {profile.clearedStage}/{STAGES.length}
        </span>
      </div>

      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto pr-1">
        <div className="flex flex-col gap-2.5">
          {STAGES.map((s, i) => {
            const cleared = i < profile.clearedStage;
            const unlocked = i <= profile.clearedStage;
            const isNext = i === profile.clearedStage;
            const r = stageReward(i);
            const showFirst = !cleared;

            return (
              <div
                key={i}
                className={`relative flex items-center gap-3 rounded-2xl border p-3 transition-all ${
                  isNext
                    ? "border-sky-400/60 bg-sky-500/10 shadow-[0_0_24px_rgba(56,189,248,0.15)]"
                    : unlocked
                      ? "border-white/10 bg-slate-900/70"
                      : "border-white/5 bg-slate-900/40 opacity-60"
                }`}
              >
                {/* stage number badge */}
                <div
                  className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl text-white ${
                    cleared
                      ? "bg-gradient-to-br from-emerald-500 to-teal-500"
                      : isNext
                        ? "bg-gradient-to-br from-sky-500 to-cyan-400"
                        : "bg-slate-700"
                  }`}
                >
                  <span className="text-[9px] font-bold opacity-80">STAGE</span>
                  <span className="text-xl font-black leading-none">{i + 1}</span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-black text-white">{s.name}</span>
                    {cleared && <span className="text-emerald-400">✓</span>}
                    {i === STAGES.length - 1 && (
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-black text-rose-300">
                        최종
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px]">
                    <span className="text-amber-300">🪙 {showFirst ? r.firstGold : r.gold}</span>
                    <span className="text-sky-300">💎 {showFirst ? r.firstDiamond : r.diamond}</span>
                    {showFirst && unlocked && (
                      <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 font-black text-fuchsia-300">
                        첫 클리어 보너스
                      </span>
                    )}
                  </div>
                </div>

                {unlocked ? (
                  <button
                    onClick={() => onPlay(i)}
                    className={`shrink-0 rounded-xl px-5 py-2.5 text-sm font-black text-white transition-all active:scale-95 ${
                      cleared
                        ? "bg-white/10 hover:bg-white/20"
                        : "bg-gradient-to-r from-rose-500 to-orange-400 hover:brightness-110"
                    }`}
                  >
                    {cleared ? "재도전" : "▶ 플레이"}
                  </button>
                ) : (
                  <div className="shrink-0 px-4 py-2.5 text-xl text-slate-500">🔒</div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
