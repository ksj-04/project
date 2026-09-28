"use client";

import { useMemo, useState } from "react";
import {
  GRADES,
  GRADE_ORDER,
  PULL_COST_MULTI,
  PULL_COST_SINGLE,
  PULL_MULTI_COUNT,
  SLOT_META,
  getEquip,
  scaleMods,
  type ClientProfile,
  type EquipSlot,
  type OwnedItem,
} from "@/lib/game/meta";
import { postJson } from "@/lib/api";
import { GradeBadge, StatChips } from "./ui";

type Tab = "gacha" | "inventory";

export default function Shop({
  profile,
  onProfile,
}: {
  profile: ClientProfile;
  onProfile: (p: ClientProfile) => void;
}) {
  const [tab, setTab] = useState<Tab>("gacha");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [reveal, setReveal] = useState<OwnedItem[] | null>(null);

  const pull = async (count: 1 | 31) => {
    setBusy(true);
    setMsg("");
    try {
      const data = await postJson<{ profile: ClientProfile; results: OwnedItem[] }>(
        "/api/shop/pull",
        { count }
      );
      onProfile(data.profile);
      const sorted = [...data.results].sort(
        (a, b) => GRADES[b.grade].order - GRADES[a.grade].order
      );
      setReveal(sorted);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "뽑기에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const equip = async (slot: EquipSlot, uid: string | null) => {
    setBusy(true);
    setMsg("");
    try {
      const data = await postJson<{ profile: ClientProfile }>("/api/loadout", { slot, uid });
      onProfile(data.profile);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "장착에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex rounded-xl bg-black/40 p-1">
          {(["gacha", "inventory"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-lg px-4 py-1.5 text-sm font-black transition-all ${
                tab === t ? "bg-violet-500 text-white" : "text-slate-400 hover:text-white"
              }`}
            >
              {t === "gacha" ? "🎁 뽑기" : "🎒 인벤토리"}
            </button>
          ))}
        </div>
        {msg && <span className="rounded-lg bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-300">{msg}</span>}
      </div>

      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto pr-1">
        {tab === "gacha" ? (
          <GachaTab profile={profile} busy={busy} onPull={pull} />
        ) : (
          <InventoryTab profile={profile} busy={busy} onEquip={equip} />
        )}
      </div>

      {reveal && <RevealModal items={reveal} onClose={() => setReveal(null)} />}
    </div>
  );
}

function GachaTab({
  profile,
  busy,
  onPull,
}: {
  profile: ClientProfile;
  busy: boolean;
  onPull: (count: 1 | 31) => void;
}) {
  const canSingle = profile.isAdmin || profile.diamond >= PULL_COST_SINGLE;
  const canMulti = profile.isAdmin || profile.diamond >= PULL_COST_MULTI;

  return (
    <div className="flex flex-col gap-4">
      <div className="relative overflow-hidden rounded-3xl border border-violet-400/30 bg-gradient-to-br from-violet-700/50 via-fuchsia-700/30 to-slate-900/60 p-6">
        <div className="shine pointer-events-none absolute inset-0" />
        <div className="relative">
          <p className="text-xs font-black uppercase tracking-[0.3em] text-fuchsia-300">Equipment Gacha</p>
          <h3 className="mt-1 text-2xl font-black text-white">장비 뽑기</h3>
          <p className="mt-1 text-sm text-slate-300">
            무기 · 방어구 · 악세서리를 뽑아 대원을 강화하세요. 최고 등급은 <span className="font-black text-rose-300">S</span>급!
          </p>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {GRADE_ORDER.slice().reverse().map((g) => (
              <span key={g} className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${GRADES[g].chip} text-white`}>
                {GRADES[g].label} {(GRADES[g].rate * 100).toFixed(GRADES[g].rate < 0.05 ? 1 : 0)}%
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          onClick={() => onPull(1)}
          disabled={busy || !canSingle}
          className="flex flex-col items-center gap-1 rounded-2xl border border-white/10 bg-slate-900/70 py-5 font-black text-white transition-all hover:border-sky-400 active:scale-95 disabled:opacity-50"
        >
          <span className="text-2xl">🎁</span>
          <span>1회 뽑기</span>
          <span className="text-sm text-sky-300">💎 {PULL_COST_SINGLE}</span>
        </button>
        <button
          onClick={() => onPull(31)}
          disabled={busy || !canMulti}
          className="relative flex flex-col items-center gap-1 overflow-hidden rounded-2xl border border-amber-400/40 bg-gradient-to-br from-amber-600/30 to-slate-900/70 py-5 font-black text-white transition-all hover:border-amber-300 active:scale-95 disabled:opacity-50"
        >
          <span className="absolute right-2 top-2 rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-black">
            +1 보너스
          </span>
          <span className="text-2xl">🎉</span>
          <span>{PULL_MULTI_COUNT}회 뽑기</span>
          <span className="text-sm text-amber-300">💎 {PULL_COST_MULTI}</span>
        </button>
      </div>
      <p className="text-center text-xs text-slate-500">
        보유 다이아: {profile.isAdmin ? "∞" : profile.diamond.toLocaleString()} 💎
        {!profile.isAdmin && profile.diamond < PULL_COST_SINGLE && " · 스테이지를 클리어해 다이아를 모으세요"}
      </p>
    </div>
  );
}

function itemMods(item: OwnedItem) {
  const def = getEquip(item.itemId);
  return def ? scaleMods(def.base, GRADES[item.grade].mult) : {};
}

function InventoryTab({
  profile,
  busy,
  onEquip,
}: {
  profile: ClientProfile;
  busy: boolean;
  onEquip: (slot: EquipSlot, uid: string | null) => void;
}) {
  const bySlot = useMemo(() => {
    const map: Record<EquipSlot, OwnedItem[]> = { weapon: [], armor: [], accessory: [] };
    for (const it of profile.equipment) {
      const def = getEquip(it.itemId);
      if (def) map[def.slot].push(it);
    }
    for (const k of Object.keys(map) as EquipSlot[]) {
      map[k].sort((a, b) => GRADES[b.grade].order - GRADES[a.grade].order);
    }
    return map;
  }, [profile.equipment]);

  const slots: EquipSlot[] = ["weapon", "armor", "accessory"];

  return (
    <div className="flex flex-col gap-4">
      {/* equipped loadout */}
      <div className="grid grid-cols-3 gap-2">
        {slots.map((slot) => {
          const uid = profile.loadout[slot];
          const item = uid ? profile.equipment.find((e) => e.uid === uid) : undefined;
          const def = item ? getEquip(item.itemId) : undefined;
          return (
            <div key={slot} className="rounded-2xl border border-white/10 bg-slate-900/70 p-3 text-center">
              <div className="text-[11px] font-bold text-slate-400">
                {SLOT_META[slot].emoji} {SLOT_META[slot].name}
              </div>
              {item && def ? (
                <button
                  onClick={() => onEquip(slot, null)}
                  disabled={busy}
                  className={`mt-2 w-full rounded-xl border-2 bg-black/30 p-2 ${GRADES[item.grade].border}`}
                  title="탭하여 해제"
                >
                  <div className="text-2xl">{def.emoji}</div>
                  <div className="mt-1 flex items-center justify-center gap-1">
                    <GradeBadge grade={item.grade} />
                    <span className="truncate text-[10px] font-bold text-white">{def.name}</span>
                  </div>
                </button>
              ) : (
                <div className="mt-2 flex h-[76px] items-center justify-center rounded-xl border-2 border-dashed border-white/10 text-xs text-slate-600">
                  비어 있음
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* owned items */}
      {profile.equipment.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-sm text-slate-500">
          아직 장비가 없습니다. 뽑기로 장비를 획득하세요!
        </div>
      ) : (
        slots.map((slot) =>
          bySlot[slot].length === 0 ? null : (
            <div key={slot}>
              <h4 className="mb-2 text-sm font-black text-slate-300">
                {SLOT_META[slot].emoji} {SLOT_META[slot].name}
              </h4>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {bySlot[slot].map((item) => {
                  const def = getEquip(item.itemId)!;
                  const equipped = profile.loadout[slot] === item.uid;
                  const g = GRADES[item.grade];
                  return (
                    <button
                      key={item.uid}
                      onClick={() => onEquip(slot, equipped ? null : item.uid)}
                      disabled={busy}
                      className={`rounded-2xl border-2 bg-gradient-to-br p-3 text-left transition-all active:scale-95 ${g.gradient} ${
                        equipped ? "border-white/60 ring-2 ring-white/30" : g.border
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-2xl">{def.emoji}</span>
                        <GradeBadge grade={item.grade} />
                      </div>
                      <div className="mt-1 truncate text-xs font-black text-white">{def.name}</div>
                      <div className="mt-1">
                        <StatChips mods={itemMods(item)} />
                      </div>
                      <div className={`mt-2 text-center text-[11px] font-black ${equipped ? "text-emerald-300" : "text-slate-400"}`}>
                        {equipped ? "✓ 장착 중 (탭 해제)" : "장착하기"}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )
        )
      )}
    </div>
  );
}

function RevealModal({ items, onClose }: { items: OwnedItem[]; onClose: () => void }) {
  const best = items[0]?.grade;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-3xl border border-white/10 bg-slate-950/95 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-center">
          <p className="text-xs font-black uppercase tracking-[0.3em] text-fuchsia-300">Result</p>
          <h3 className="mt-1 text-2xl font-black text-white">
            {best && GRADES[best].order >= 3 ? "🎉 대박!" : "획득 결과"}
          </h3>
        </div>
        <div className="scroll-slim mt-5 grid max-h-[52vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {items.map((it, idx) => {
            const def = getEquip(it.itemId)!;
            const g = GRADES[it.grade];
            return (
              <div
                key={it.uid}
                className={`animate-pop rounded-2xl border-2 bg-gradient-to-br p-2 text-center ${g.gradient} ${g.border}`}
                style={{ animationDelay: `${Math.min(idx * 45, 900)}ms` }}
              >
                <div className="text-2xl">{def.emoji}</div>
                <div className="mt-1 flex justify-center">
                  <GradeBadge grade={it.grade} />
                </div>
                <div className="mt-0.5 truncate text-[10px] font-bold text-white">{def.name}</div>
              </div>
            );
          })}
        </div>
        <button
          onClick={onClose}
          className="mt-5 w-full rounded-xl bg-violet-500 py-3 text-base font-black text-white transition-all hover:bg-violet-400 active:scale-95"
        >
          확인
        </button>
      </div>
    </div>
  );
}
