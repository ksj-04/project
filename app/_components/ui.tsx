"use client";

import { GRADES, INFINITE, type Grade, type StatMods } from "@/lib/game/meta";

export function GradeBadge({ grade, className = "" }: { grade: Grade; className?: string }) {
  const g = GRADES[grade];
  return (
    <span className={`inline-flex items-center justify-center rounded-md px-1.5 py-0.5 text-[10px] font-black text-white ${g.chip} ${className}`}>
      {g.label}
    </span>
  );
}

export function fmtCurrency(n: number): string {
  if (n >= INFINITE) return "∞";
  return n.toLocaleString();
}

export function CurrencyChip({ kind, amount }: { kind: "gold" | "diamond"; amount: number }) {
  const isGold = kind === "gold";
  return (
    <span
      className={`flex items-center gap-1 rounded-full px-3 py-1 text-sm font-black ring-1 ${
        isGold ? "bg-amber-500/15 text-amber-300 ring-amber-500/30" : "bg-sky-500/15 text-sky-300 ring-sky-500/30"
      }`}
    >
      {isGold ? "🪙" : "💎"} {fmtCurrency(amount)}
    </span>
  );
}

const MOD_LABELS: Record<keyof StatMods, { label: string; pct?: boolean }> = {
  hp: { label: "체력" },
  regen: { label: "재생" },
  speed: { label: "이동", pct: true },
  damage: { label: "공격", pct: true },
  fireRate: { label: "연사", pct: true },
  crit: { label: "치명", pct: true },
  pickup: { label: "획득", pct: true },
  projSpeed: { label: "탄속", pct: true },
  area: { label: "범위", pct: true },
};

export function StatChips({ mods }: { mods: StatMods }) {
  const entries = (Object.keys(mods) as (keyof StatMods)[]).filter((k) => (mods[k] ?? 0) !== 0);
  if (entries.length === 0) return <span className="text-[11px] text-slate-500">특수 능력 없음</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {entries.map((k) => {
        const v = mods[k] ?? 0;
        const meta = MOD_LABELS[k];
        const text = meta.pct ? `${v > 0 ? "+" : ""}${Math.round(v * 100)}%` : `${v > 0 ? "+" : ""}${Math.round(v)}`;
        const good = v > 0;
        return (
          <span
            key={k}
            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
              good ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"
            }`}
          >
            {meta.label} {text}
          </span>
        );
      })}
    </div>
  );
}
