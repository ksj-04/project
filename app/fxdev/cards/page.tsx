"use client";
// DEV 전용: 강화 선택 카드(일반/레어/에픽/전설) + 새로고침 버튼 미리보기 (/fxdev/cards). 프로덕션 기능 아님.
import { useState } from "react";
import type { Upgrade3D } from "@/lib/game/engine3d";
import { TRAIT_BY_ID } from "@/lib/game/traits";
import { UpgradeCard, RerollButton } from "../../_components/UpgradeCards";

const trait = (id: string, lv = 0): Upgrade3D => {
  const t = TRAIT_BY_ID[id];
  return { id, title: lv > 0 ? `${t.title} Lv.${lv + 1}` : t.title, description: t.desc, icon: "✦", rarity: t.rarity };
};
const ROWS: { label: string; cards: Upgrade3D[] }[] = [
  { label: "일반 선택지", cards: [
    { id: "damage", title: "공격력 증가", description: "전체 데미지 +12%", icon: "⚔️", rarity: "common" },
    trait("kn_whirl", 2),
    { id: "double_jump", title: "2단 점프", description: "공중에서 한 번 더 점프", icon: "🪽", rarity: "epic" },
  ] },
  { label: "스킬 선택지", cards: [trait("fr_lance"), trait("py_phoenix", 1), { id: "attack_speed", title: "공격 속도", description: "전체 공격속도 +12%", icon: "⚡", rarity: "common" }] },
  { label: "골드 상자(전설)", cards: [trait("op_l_one"), trait("kn_l_excalibur", 1), trait("ri_l_hole")] },
];

export default function CardGallery() {
  const [left, setLeft] = useState(3);
  const [picked, setPicked] = useState("");
  if (process.env.NODE_ENV === "production") return null;
  return (
    <div className="flex min-h-screen flex-col items-center gap-10 bg-slate-950 px-4 py-10">
      {ROWS.map((row) => (
        <section key={row.label} className="flex w-full flex-col items-center gap-4">
          <h2 className="text-sm font-black tracking-[0.3em] text-slate-400">{row.label}</h2>
          <div className="ugc-grid">
            {row.cards.map((o, i) => <UpgradeCard key={o.id} o={o} index={i} onPick={setPicked} />)}
          </div>
        </section>
      ))}
      <RerollButton left={left} max={3} onClick={() => setLeft((n) => Math.max(0, n - 1))} />
      <div className="flex gap-3 text-xs text-slate-400">
        <button className="underline" onClick={() => setLeft(3)}>새로고침 횟수 초기화</button>
        <span>선택: {picked || "-"}</span>
      </div>
    </div>
  );
}
