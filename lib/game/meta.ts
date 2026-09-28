// Shared game metadata: characters, equipment, grades, gacha, rewards, admin.
// Client + server safe (pure data / functions only — no server-only imports).

import { baseStats } from "./content";
import type { PlayerStats, WeaponId } from "./types";

// ---------------------------------------------------------------------------
// Rarity grades
// ---------------------------------------------------------------------------

export type Grade = "N" | "R" | "SR" | "SSR" | "S";

export interface GradeInfo {
  label: string;
  order: number;
  mult: number; // equipment stat multiplier
  rate: number; // gacha probability
  text: string;
  chip: string; // bg for the small grade chip
  border: string;
  glow: string; // box-shadow color
  gradient: string; // card background gradient
}

export const GRADES: Record<Grade, GradeInfo> = {
  N: { label: "N", order: 0, mult: 1.0, rate: 0.55, text: "text-slate-200", chip: "bg-slate-600", border: "border-slate-500", glow: "rgba(148,163,184,0.35)", gradient: "from-slate-700/80 to-slate-800/80" },
  R: { label: "R", order: 1, mult: 1.6, rate: 0.3, text: "text-sky-300", chip: "bg-sky-500", border: "border-sky-400", glow: "rgba(56,189,248,0.5)", gradient: "from-sky-800/70 to-slate-800/80" },
  SR: { label: "SR", order: 2, mult: 2.4, rate: 0.1, text: "text-violet-300", chip: "bg-violet-500", border: "border-violet-400", glow: "rgba(167,139,250,0.55)", gradient: "from-violet-800/70 to-slate-800/80" },
  SSR: { label: "SSR", order: 3, mult: 3.4, rate: 0.04, text: "text-amber-300", chip: "bg-amber-500", border: "border-amber-400", glow: "rgba(251,191,36,0.6)", gradient: "from-amber-700/70 to-slate-800/80" },
  S: { label: "S", order: 4, mult: 4.6, rate: 0.01, text: "text-rose-300", chip: "bg-rose-500", border: "border-rose-400", glow: "rgba(251,113,133,0.65)", gradient: "from-rose-700/70 to-slate-800/80" },
};

export const GRADE_ORDER: Grade[] = ["N", "R", "SR", "SSR", "S"];

// ---------------------------------------------------------------------------
// Stat modifiers
// ---------------------------------------------------------------------------

export interface StatMods {
  hp?: number; // flat maxHp
  regen?: number; // flat hp/s
  speed?: number; // % (0.1 = +10%)
  damage?: number; // additive to damageMult
  fireRate?: number; // additive to fireRateMult
  crit?: number; // flat crit chance
  pickup?: number; // % pickup range
  projSpeed?: number; // additive to projectileSpeedMult
  area?: number; // additive to areaMult
}

// ---------------------------------------------------------------------------
// Characters (10)
// ---------------------------------------------------------------------------

export interface CharacterDef {
  id: string;
  name: string;
  emoji: string;
  grade: Grade;
  color: string; // in-game body color
  desc: string;
  tag: string; // short playstyle tag
  startWeapon: WeaponId;
  price: { gold?: number; diamond?: number };
  mods: StatMods;
}

export const CHARACTERS: CharacterDef[] = [
  { id: "rookie", name: "신병", emoji: "🪖", grade: "N", color: "#38bdf8", desc: "균형 잡힌 기본 대원. 모든 상황에 무난합니다.", tag: "밸런스", startWeapon: "pistol", price: { gold: 0 }, mods: {} },
  { id: "gunner", name: "거너", emoji: "🔫", grade: "R", color: "#22d3ee", desc: "연사에 특화된 돌격병. 빠른 사격 속도를 자랑합니다.", tag: "연사", startWeapon: "smg", price: { gold: 800 }, mods: { fireRate: 0.25, speed: 0.05 } },
  { id: "bulwark", name: "방패병", emoji: "🛡️", grade: "R", color: "#60a5fa", desc: "튼튼한 방어형. 체력과 재생이 높지만 조금 느립니다.", tag: "탱커", startWeapon: "shotgun", price: { gold: 1200 }, mods: { hp: 60, regen: 1.0, speed: -0.08 } },
  { id: "ranger", name: "레인저", emoji: "🏹", grade: "R", color: "#34d399", desc: "기동력과 수집에 강한 정찰병.", tag: "기동", startWeapon: "pistol", price: { gold: 1500 }, mods: { speed: 0.2, pickup: 0.6 } },
  { id: "sniper", name: "저격수", emoji: "🎯", grade: "SR", color: "#f472b6", desc: "한 방이 강력한 명사수. 치명타 확률이 높습니다.", tag: "폭딜", startWeapon: "laser", price: { gold: 3200 }, mods: { damage: 0.4, crit: 0.15, hp: -20 } },
  { id: "frostweaver", name: "서리술사", emoji: "❄️", grade: "SR", color: "#7dd3fc", desc: "적을 얼려 묶는 제어형. 범위가 넓습니다.", tag: "제어", startWeapon: "frost", price: { diamond: 40 }, mods: { area: 0.25, projSpeed: 0.15 } },
  { id: "rocketeer", name: "로케티어", emoji: "🚀", grade: "SR", color: "#fca5a5", desc: "광역 폭발에 특화. 몰린 적을 한 번에 쓸어담습니다.", tag: "광역", startWeapon: "missile", price: { diamond: 60 }, mods: { area: 0.3, damage: 0.15 } },
  { id: "blademaster", name: "검귀", emoji: "🌀", grade: "SSR", color: "#c4b5fd", desc: "회전 칼날로 근접을 지배하는 전설의 검사.", tag: "근접", startWeapon: "orbit", price: { diamond: 100 }, mods: { speed: 0.12, damage: 0.25, area: 0.15 } },
  { id: "berserker", name: "광전사", emoji: "🔥", grade: "SSR", color: "#fb923c", desc: "체력을 내주고 압도적 화력을 얻는 광기의 전사.", tag: "하이리스크", startWeapon: "shotgun", price: { diamond: 120 }, mods: { damage: 0.5, fireRate: 0.2, hp: -30, speed: 0.08 } },
  { id: "valkyrie", name: "발키리", emoji: "⚡", grade: "S", color: "#fde047", desc: "모든 능력이 뛰어난 최강의 신화 대원.", tag: "올라운드", startWeapon: "laser", price: { diamond: 220 }, mods: { damage: 0.3, fireRate: 0.15, crit: 0.1, speed: 0.1, hp: 20 } },
];

export function getCharacter(id: string): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

// ---------------------------------------------------------------------------
// Equipment pool
// ---------------------------------------------------------------------------

export type EquipSlot = "weapon" | "armor" | "accessory";

export interface EquipDef {
  id: string;
  name: string;
  emoji: string;
  slot: EquipSlot;
  desc: string;
  base: StatMods; // scaled by grade multiplier
}

export const SLOT_META: Record<EquipSlot, { name: string; emoji: string }> = {
  weapon: { name: "무기", emoji: "⚔️" },
  armor: { name: "방어구", emoji: "🦺" },
  accessory: { name: "악세서리", emoji: "💍" },
};

export const EQUIPMENT: EquipDef[] = [
  { id: "barrel", name: "강화 총열", emoji: "🔩", slot: "weapon", desc: "공격력 증가", base: { damage: 0.08 } },
  { id: "trigger", name: "속사 방아쇠", emoji: "⚙️", slot: "weapon", desc: "공격 속도 증가", base: { fireRate: 0.07 } },
  { id: "rounds", name: "고속탄", emoji: "💠", slot: "weapon", desc: "탄속 증가", base: { projSpeed: 0.1 } },
  { id: "magazine", name: "확장 탄창", emoji: "🧨", slot: "weapon", desc: "범위 증가", base: { area: 0.08 } },
  { id: "vest", name: "방탄 조끼", emoji: "🦺", slot: "armor", desc: "최대 체력 증가", base: { hp: 18 } },
  { id: "regenmod", name: "재생 모듈", emoji: "✚", slot: "armor", desc: "체력 재생 증가", base: { regen: 0.4 } },
  { id: "plating", name: "합금 갑옷", emoji: "🛡️", slot: "armor", desc: "최대 체력 대폭 증가", base: { hp: 26 } },
  { id: "scope", name: "정밀 조준경", emoji: "🔭", slot: "accessory", desc: "치명타 확률 증가", base: { crit: 0.04 } },
  { id: "magnet", name: "자석 코어", emoji: "🧲", slot: "accessory", desc: "획득 범위 증가", base: { pickup: 0.2 } },
  { id: "boots", name: "질주 부츠", emoji: "👟", slot: "accessory", desc: "이동 속도 증가", base: { speed: 0.06 } },
  { id: "charm", name: "행운의 부적", emoji: "🍀", slot: "accessory", desc: "치명타 + 획득 범위", base: { crit: 0.025, pickup: 0.12 } },
];

export function getEquip(id: string): EquipDef | undefined {
  return EQUIPMENT.find((e) => e.id === id);
}

export interface OwnedItem {
  uid: string;
  itemId: string;
  grade: Grade;
}

export interface Loadout {
  weapon?: string; // uid
  armor?: string;
  accessory?: string;
}

/** Shape returned by /api/profile — safe to import on the client. */
export interface ClientProfile {
  gold: number;
  diamond: number;
  characters: string[];
  equipment: OwnedItem[];
  loadout: Loadout;
  selectedChar: string;
  clearedStage: number;
  isAdmin: boolean;
}

/** Resolve equipped OwnedItems from a profile's loadout. */
export function equippedItems(profile: ClientProfile): OwnedItem[] {
  const out: OwnedItem[] = [];
  for (const slot of ["weapon", "armor", "accessory"] as const) {
    const uid = profile.loadout[slot];
    if (!uid) continue;
    const item = profile.equipment.find((e) => e.uid === uid);
    if (item) out.push(item);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Gacha
// ---------------------------------------------------------------------------

export const PULL_COST_SINGLE = 10;
export const PULL_COST_MULTI = 300;
export const PULL_MULTI_COUNT = 31;

export function rollGrade(): Grade {
  const r = Math.random();
  let acc = 0;
  for (const g of GRADE_ORDER) {
    acc += GRADES[g].rate;
    if (r < acc) return g;
  }
  return "N";
}

export function rollItem(): { itemId: string; grade: Grade } {
  const item = EQUIPMENT[Math.floor(Math.random() * EQUIPMENT.length)];
  return { itemId: item.id, grade: rollGrade() };
}

// ---------------------------------------------------------------------------
// Stat computation for a run
// ---------------------------------------------------------------------------

export function scaleMods(base: StatMods, mult: number): StatMods {
  const out: StatMods = {};
  for (const k of Object.keys(base) as (keyof StatMods)[]) {
    out[k] = (base[k] ?? 0) * mult;
  }
  return out;
}

export function computeStats(character: CharacterDef, equipped: OwnedItem[]): PlayerStats {
  const s = baseStats();
  const all: StatMods[] = [character.mods];
  for (const item of equipped) {
    const def = getEquip(item.itemId);
    if (def) all.push(scaleMods(def.base, GRADES[item.grade].mult));
  }
  const sum = (k: keyof StatMods) => all.reduce((a, m) => a + (m[k] ?? 0), 0);

  s.maxHp = Math.max(40, s.maxHp + sum("hp"));
  s.hp = s.maxHp;
  s.regen += sum("regen");
  s.speed *= 1 + sum("speed");
  s.damageMult += sum("damage");
  s.fireRateMult += sum("fireRate");
  s.critChance += sum("crit");
  s.pickupRange *= 1 + sum("pickup");
  s.projectileSpeedMult += sum("projSpeed");
  s.areaMult += sum("area");
  return s;
}

// ---------------------------------------------------------------------------
// Stage rewards & progression
// ---------------------------------------------------------------------------

export interface StageReward {
  gold: number;
  diamond: number;
  firstGold: number;
  firstDiamond: number;
}

export function stageReward(stageIndex: number): StageReward {
  const n = stageIndex + 1;
  return {
    gold: 40 + n * 12,
    diamond: 0,
    firstGold: 150 + n * 60,
    firstDiamond: 12 + n * 3,
  };
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export const ADMIN_USERNAME = "test1234";
export const INFINITE = 999_999_999;
