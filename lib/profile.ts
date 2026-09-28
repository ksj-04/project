import "server-only";
import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import {
  CHARACTERS,
  INFINITE,
  PULL_COST_MULTI,
  PULL_COST_SINGLE,
  PULL_MULTI_COUNT,
  getEquip,
  rollItem,
  stageReward,
  type Grade,
  type Loadout,
  type OwnedItem,
} from "./game/meta";
import { STAGES } from "./game/content";

interface ProfileRow {
  gold: number;
  diamond: number;
  characters: string;
  equipment: string;
  loadout: string;
  selected_char: string;
  cleared_stage: number;
  is_admin: number;
}

export interface Profile {
  gold: number;
  diamond: number;
  characters: string[];
  equipment: OwnedItem[];
  loadout: Loadout;
  selectedChar: string;
  clearedStage: number;
  isAdmin: boolean;
}

function parseRow(row: ProfileRow): Profile {
  const admin = row.is_admin === 1;
  let characters: string[] = [];
  let equipment: OwnedItem[] = [];
  let loadout: Loadout = {};
  try { characters = JSON.parse(row.characters); } catch { characters = ["rookie"]; }
  try { equipment = JSON.parse(row.equipment); } catch { equipment = []; }
  try { loadout = JSON.parse(row.loadout); } catch { loadout = {}; }

  if (admin) {
    // Admin: everything unlocked, unlimited currency, all stages cleared.
    characters = CHARACTERS.map((c) => c.id);
  }

  return {
    gold: admin ? INFINITE : row.gold,
    diamond: admin ? INFINITE : row.diamond,
    characters,
    equipment,
    loadout,
    selectedChar: row.selected_char || "rookie",
    clearedStage: admin ? STAGES.length : row.cleared_stage,
    isAdmin: admin,
  };
}

export function getProfile(userId: number): Profile | null {
  const row = getDb()
    .prepare(
      "SELECT gold, diamond, characters, equipment, loadout, selected_char, cleared_stage, is_admin FROM users WHERE id = ?"
    )
    .get<ProfileRow>(userId);
  return row ? parseRow(row) : null;
}

function saveCurrency(userId: number, gold: number, diamond: number) {
  getDb()
    .prepare("UPDATE users SET gold = ?, diamond = ? WHERE id = ?")
    .run(gold, diamond, userId);
}

export function buyCharacter(userId: number, charId: string): { ok: true; profile: Profile } | { ok: false; error: string } {
  const profile = getProfile(userId);
  if (!profile) return { ok: false, error: "프로필을 찾을 수 없습니다." };
  const def = CHARACTERS.find((c) => c.id === charId);
  if (!def) return { ok: false, error: "존재하지 않는 캐릭터입니다." };
  if (profile.characters.includes(charId)) return { ok: false, error: "이미 보유한 캐릭터입니다." };

  if (!profile.isAdmin) {
    const priceGold = def.price.gold ?? 0;
    const priceDiamond = def.price.diamond ?? 0;
    if (profile.gold < priceGold) return { ok: false, error: "골드가 부족합니다." };
    if (profile.diamond < priceDiamond) return { ok: false, error: "다이아가 부족합니다." };
    saveCurrency(userId, profile.gold - priceGold, profile.diamond - priceDiamond);
  }

  const chars = [...profile.characters, charId];
  getDb().prepare("UPDATE users SET characters = ? WHERE id = ?").run(JSON.stringify(chars), userId);
  return { ok: true, profile: getProfile(userId)! };
}

export function selectCharacter(userId: number, charId: string): { ok: true; profile: Profile } | { ok: false; error: string } {
  const profile = getProfile(userId);
  if (!profile) return { ok: false, error: "프로필을 찾을 수 없습니다." };
  if (!profile.characters.includes(charId)) return { ok: false, error: "보유하지 않은 캐릭터입니다." };
  getDb().prepare("UPDATE users SET selected_char = ? WHERE id = ?").run(charId, userId);
  return { ok: true, profile: getProfile(userId)! };
}

export function pull(userId: number, count: 1 | 31): { ok: true; profile: Profile; results: OwnedItem[] } | { ok: false; error: string } {
  const profile = getProfile(userId);
  if (!profile) return { ok: false, error: "프로필을 찾을 수 없습니다." };
  const cost = count === PULL_MULTI_COUNT ? PULL_COST_MULTI : PULL_COST_SINGLE * count;

  if (!profile.isAdmin) {
    if (profile.diamond < cost) return { ok: false, error: "다이아가 부족합니다." };
    saveCurrency(userId, profile.gold, profile.diamond - cost);
  }

  const results: OwnedItem[] = [];
  for (let i = 0; i < count; i++) {
    const { itemId, grade } = rollItem();
    results.push({ uid: randomUUID(), itemId, grade: grade as Grade });
  }

  const equipment = [...profile.equipment, ...results];
  getDb().prepare("UPDATE users SET equipment = ? WHERE id = ?").run(JSON.stringify(equipment), userId);
  return { ok: true, profile: getProfile(userId)!, results };
}

export function setLoadout(userId: number, slot: "weapon" | "armor" | "accessory", uid: string | null): { ok: true; profile: Profile } | { ok: false; error: string } {
  const profile = getProfile(userId);
  if (!profile) return { ok: false, error: "프로필을 찾을 수 없습니다." };

  if (uid !== null) {
    const item = profile.equipment.find((e) => e.uid === uid);
    if (!item) return { ok: false, error: "보유하지 않은 장비입니다." };
    const def = getEquip(item.itemId);
    if (!def || def.slot !== slot) return { ok: false, error: "잘못된 슬롯입니다." };
  }

  const loadout: Loadout = { ...profile.loadout };
  if (uid === null) delete loadout[slot];
  else loadout[slot] = uid;

  getDb().prepare("UPDATE users SET loadout = ? WHERE id = ?").run(JSON.stringify(loadout), userId);
  return { ok: true, profile: getProfile(userId)! };
}

export function clearStage(userId: number, stageIndex: number): { ok: true; profile: Profile; reward: { gold: number; diamond: number; firstClear: boolean } } | { ok: false; error: string } {
  const profile = getProfile(userId);
  if (!profile) return { ok: false, error: "프로필을 찾을 수 없습니다." };
  if (stageIndex < 0 || stageIndex >= STAGES.length) return { ok: false, error: "잘못된 스테이지입니다." };

  const r = stageReward(stageIndex);
  const firstClear = stageIndex + 1 > profile.clearedStage;
  const gold = firstClear ? r.firstGold : r.gold;
  const diamond = firstClear ? r.firstDiamond : r.diamond;

  if (!profile.isAdmin) {
    const newCleared = Math.max(profile.clearedStage, stageIndex + 1);
    getDb()
      .prepare("UPDATE users SET gold = gold + ?, diamond = diamond + ?, cleared_stage = ? WHERE id = ?")
      .run(gold, diamond, newCleared, userId);
  }

  return { ok: true, profile: getProfile(userId)!, reward: { gold, diamond, firstClear } };
}
