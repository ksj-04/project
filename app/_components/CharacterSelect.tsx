"use client";

import { useState } from "react";
import { CHARACTERS, GRADES, type ClientProfile } from "@/lib/game/meta";
import { WEAPON_META } from "@/lib/game/content";
import { postJson } from "@/lib/api";
import { GradeBadge, StatChips } from "./ui";

export default function CharacterSelect({
  profile,
  onProfile,
}: {
  profile: ClientProfile;
  onProfile: (p: ClientProfile) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  const act = async (url: string, charId: string, key: string) => {
    setBusy(key);
    setMsg("");
    try {
      const data = await postJson<{ profile: ClientProfile }>(url, { charId });
      onProfile(data.profile);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "오류가 발생했습니다.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black text-white">캐릭터</h2>
          <p className="text-xs text-slate-400">스테이지 클리어 재화로 대원을 영입하세요</p>
        </div>
        {msg && <span className="rounded-lg bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-300">{msg}</span>}
      </div>

      <div className="scroll-slim grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
        {CHARACTERS.map((c) => {
          const owned = profile.characters.includes(c.id);
          const selected = profile.selectedChar === c.id;
          const g = GRADES[c.grade];
          const priceGold = c.price.gold ?? 0;
          const priceDiamond = c.price.diamond ?? 0;
          const free = !priceGold && !priceDiamond;

          return (
            <div
              key={c.id}
              className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br p-4 transition-all ${g.gradient} ${
                selected ? "border-white/60 ring-2 ring-white/40" : g.border
              }`}
              style={selected ? { boxShadow: `0 0 26px ${g.glow}` } : undefined}
            >
              <div className="flex items-start gap-3">
                <div
                  className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-black/30 text-4xl ring-1 ring-white/10"
                  style={{ boxShadow: `inset 0 0 20px ${g.glow}` }}
                >
                  {c.emoji}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <GradeBadge grade={c.grade} />
                    <span className="truncate text-base font-black text-white">{c.name}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-300">
                    <span className="rounded bg-black/30 px-1.5 py-0.5 font-bold">{c.tag}</span>
                    <span>시작 무기 {WEAPON_META[c.startWeapon].icon} {WEAPON_META[c.startWeapon].name}</span>
                  </div>
                </div>
              </div>

              <p className="mt-3 text-xs leading-5 text-slate-300">{c.desc}</p>
              <div className="mt-2">
                <StatChips mods={c.mods} />
              </div>

              <div className="mt-4">
                {selected ? (
                  <button disabled className="w-full rounded-xl bg-white/20 py-2.5 text-sm font-black text-white">
                    ✓ 선택됨
                  </button>
                ) : owned ? (
                  <button
                    onClick={() => act("/api/characters/select", c.id, `sel-${c.id}`)}
                    disabled={busy !== null}
                    className="w-full rounded-xl bg-sky-500 py-2.5 text-sm font-black text-white transition-all hover:bg-sky-400 active:scale-95 disabled:opacity-60"
                  >
                    {busy === `sel-${c.id}` ? "..." : "선택하기"}
                  </button>
                ) : (
                  <button
                    onClick={() => act("/api/characters/buy", c.id, `buy-${c.id}`)}
                    disabled={busy !== null}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-400 py-2.5 text-sm font-black text-white transition-all hover:brightness-110 active:scale-95 disabled:opacity-60"
                  >
                    {busy === `buy-${c.id}`
                      ? "..."
                      : free
                        ? "무료 영입"
                        : priceGold
                          ? `🪙 ${priceGold.toLocaleString()} 영입`
                          : `💎 ${priceDiamond.toLocaleString()} 영입`}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
