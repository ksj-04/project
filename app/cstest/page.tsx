"use client";
// 임시 검증 페이지(캐릭터선택 실제 씬) — 작업 후 삭제.
import CharacterSelectScene from "../_components/CharacterSelectScene";
import { CHARACTERS } from "@/lib/game/content3d";
import { defaultSave, type SaveData } from "@/lib/game/save3d";

const GRADE = {
  common: { label: "일반", ring: "ring-slate-400", text: "text-slate-200", plate: "linear-gradient(160deg,#cdd6e2,#49566b)", glow: "" },
  epic: { label: "에픽", ring: "ring-violet-400", text: "text-violet-300", plate: "linear-gradient(160deg,#c4a6ff,#5b21b6)", glow: "shadow-[0_0_24px_rgba(139,92,246,0.55)]" },
  legendary: { label: "레전드", ring: "ring-amber-400", text: "text-amber-300", plate: "linear-gradient(160deg,#ffe07a,#b45309)", glow: "shadow-[0_0_30px_rgba(245,158,11,0.6)]" },
  mythic: { label: "신화", ring: "ring-rose-400", text: "text-rose-300", plate: "linear-gradient(160deg,#ff9a9a,#b91c1c)", glow: "shadow-[0_0_34px_rgba(239,68,68,0.7)]" },
};

export default function CsTest() {
  const ids = CHARACTERS.map((c) => c.id);
  const sel = ids[0];
  const save: SaveData = {
    ...defaultSave(),
    gold: 999999999, owned: ids, copies: {}, charLevel: {}, selected: sel,
    sensitivity: 1, clearedStages: [], tickets: 3, pullTotal: 0, selectorTickets: 0, milestonesClaimed: [],
  };
  return (
    <CharacterSelectScene
      save={save}
      user={{ displayName: "테스트", isAdmin: false }}
      preview={sel}
      grade={GRADE}
      onPreview={() => {}} onSelect={() => {}} onUpgrade={() => {}} onClaim={() => {}} onBack={() => {}} onLogout={() => {}}
    />
  );
}
