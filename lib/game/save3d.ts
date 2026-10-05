// 영구 저장 (Godot의 Global/저장 등가물) — localStorage 기반
import { CHARACTERS, META_UPGRADES, metaCost } from "./content3d";

const KEY = "survival3d_save_v1";

export interface SaveData {
  silver: number;
  unlocked: string[];
  selected: string;
  meta: Record<string, number>;
  sensitivity: number;
  clearedStages: string[];
}

function defaults(): SaveData {
  return { silver: 0, unlocked: [CHARACTERS[0].id], selected: CHARACTERS[0].id, meta: {}, sensitivity: 1, clearedStages: [] };
}

export function loadSave(): SaveData {
  if (typeof window === "undefined") return defaults();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return defaults();
    const d = JSON.parse(raw) as Partial<SaveData>;
    const base = defaults();
    const first = CHARACTERS[0].id;
    const ids = new Set(CHARACTERS.map((c) => c.id));
    let unlocked = Array.isArray(d.unlocked) ? d.unlocked.filter((id) => ids.has(id)) : [];
    if (!unlocked.includes(first)) unlocked = [first, ...unlocked]; // 기본 캐릭터는 항상 보유
    const selected = typeof d.selected === "string" && unlocked.includes(d.selected) ? d.selected : first;
    return {
      silver: typeof d.silver === "number" ? d.silver : 0,
      unlocked: unlocked.length ? unlocked : base.unlocked,
      selected,
      meta: d.meta && typeof d.meta === "object" ? d.meta : {},
      sensitivity: typeof d.sensitivity === "number" ? d.sensitivity : 1,
      clearedStages: Array.isArray(d.clearedStages) ? d.clearedStages : [],
    };
  } catch { return defaults(); }
}

export function clearStage(id: string): SaveData {
  const d = loadSave();
  if (!d.clearedStages.includes(id)) { d.clearedStages.push(id); writeSave(d); }
  return d;
}

export function setSensitivity(v: number): SaveData {
  const d = loadSave(); d.sensitivity = Math.max(0.2, Math.min(3, v)); writeSave(d); return d;
}

export function writeSave(data: SaveData) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

export function addSilver(amount: number): SaveData {
  const d = loadSave(); d.silver += amount; writeSave(d); return d;
}

export function unlockCharacter(id: string): SaveData {
  const d = loadSave();
  const ch = CHARACTERS.find((c) => c.id === id);
  if (ch && !d.unlocked.includes(id) && d.silver >= ch.unlockCost) {
    d.silver -= ch.unlockCost; d.unlocked.push(id); d.selected = id; writeSave(d);
  }
  return d;
}

export function selectCharacter(id: string): SaveData {
  const d = loadSave();
  if (d.unlocked.includes(id)) { d.selected = id; writeSave(d); }
  return d;
}

export function buyMeta(id: string): SaveData {
  const d = loadSave();
  const u = META_UPGRADES.find((m) => m.id === id);
  if (!u) return d;
  const level = d.meta[id] ?? 0;
  if (level >= u.max) return d;
  const cost = metaCost(u, level);
  if (d.silver < cost) return d;
  d.silver -= cost; d.meta[id] = level + 1; writeSave(d);
  return d;
}

// 메타 전체 초기화 + 사용한 실버 100% 환불
export function resetMeta(): SaveData {
  const d = loadSave();
  let refund = 0;
  for (const u of META_UPGRADES) {
    const level = d.meta[u.id] ?? 0;
    for (let i = 0; i < level; i++) refund += metaCost(u, i);
  }
  d.silver += refund; d.meta = {}; writeSave(d);
  return d;
}
