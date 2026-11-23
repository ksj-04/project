// 영구 저장 — 서버(DB) 기반. 로그인 시 서버 세이브로 메모리 캐시를 채우고,
// 바뀔 때마다 cloud.ts 가 서버로 올린다(어느 기기에서 로그인해도 같은 데이터).
import {
  CHARACTERS, STARTER_ID, STAGES, GRADE_META, getCharacter,
  PULL_COST_SINGLE, PULL_COST_TEN, PULL_TICKET_SINGLE, PULL_TICKET_TEN, PULL_MILESTONES,
  CHAR_MAX_LEVEL, upgradeCopyCost, upgradeGoldCost, rollGachaChar,
  type Grade,
} from "./content3d";
import { queueSave } from "./cloud";

// ───────── 계정 연동 (사용자별 저장 / 관리자 모드) ─────────
let activeUser: string | null = null;
let adminMode = false;
let cache: SaveData | null = null; // 현재 계정의 세이브(서버 원본의 메모리 사본)

// 로그인한 사용자/관리자 여부를 설정 — serverSave 는 서버에서 받은 세이브(없으면 새 계정 기본값)
export function setActiveUser(username: string | null, admin = false, serverSave?: unknown) {
  activeUser = username;
  adminMode = admin;
  cache = username ? normalizeSave(serverSave) : null;
}
export function isAdminActive(): boolean { return adminMode; }
export function activeUsername(): string | null { return activeUser; }

// 관리자: 모든 캐릭터 해금 + 최대 강화 + 재화·모든 스테이지 클리어
const ADMIN_GOLD = 999_999_999;
function applyAdmin(d: SaveData): SaveData {
  const owned = CHARACTERS.map((c) => c.id);
  const copies = { ...d.copies };
  const charLevel = { ...d.charLevel };
  for (const c of CHARACTERS) { copies[c.id] = Math.max(copies[c.id] ?? 0, 9999); charLevel[c.id] = CHAR_MAX_LEVEL; }
  const selected = owned.includes(d.selected) ? d.selected : STARTER_ID;
  return {
    gold: ADMIN_GOLD, owned, copies, charLevel, selected,
    sensitivity: d.sensitivity,
    clearedStages: STAGES.map((s) => s.id),
    tickets: Math.max(d.tickets, 999),
    pullTotal: Math.max(d.pullTotal, PULL_MILESTONES[PULL_MILESTONES.length - 1]),
    selectorTickets: Math.max(d.selectorTickets, 99),
    milestonesClaimed: [...PULL_MILESTONES],
  };
}

export interface SaveData {
  gold: number;
  owned: string[];                     // 보유(해금 완료) 캐릭터
  copies: Record<string, number>;      // 캐릭터별 사본 수
  charLevel: Record<string, number>;   // 캐릭터별 강화 레벨 (1~)
  selected: string;
  sensitivity: number;
  clearedStages: string[];
  tickets: number;                     // 뽑기권 (게임 플레이로 획득)
  pullTotal: number;                   // 누적 뽑기 횟수
  selectorTickets: number;             // 지정 선택권 (마일스톤 보상)
  milestonesClaimed: number[];
}

function defaults(): SaveData {
  return {
    gold: 0, owned: [STARTER_ID], copies: {}, charLevel: { [STARTER_ID]: 1 },
    selected: STARTER_ID, sensitivity: 1, clearedStages: [],
    tickets: 3, pullTotal: 0, selectorTickets: 0, milestonesClaimed: [],
  };
}

export function loadSave(): SaveData {
  const d = readSave();
  return adminMode ? applyAdmin(d) : d;
}

/** 서버에서 받은(또는 손상된) 세이브를 현재 게임 규칙에 맞게 정리 */
function normalizeSave(raw: unknown): SaveData {
  const base = defaults();
  if (!raw || typeof raw !== "object") return base;
  const d = raw as Partial<SaveData>;
  const ids = new Set(CHARACTERS.map((c) => c.id));
  let owned = Array.isArray(d.owned) ? d.owned.filter((id) => ids.has(id)) : [];
  if (!owned.includes(STARTER_ID)) owned = [STARTER_ID, ...owned];
  const selected = typeof d.selected === "string" && owned.includes(d.selected) ? d.selected : STARTER_ID;
  const charLevel: Record<string, number> = d.charLevel && typeof d.charLevel === "object" ? { ...d.charLevel } : {};
  for (const id of owned) if (!charLevel[id]) charLevel[id] = 1;
  return {
    gold: typeof d.gold === "number" ? d.gold : 0,
    owned, copies: d.copies && typeof d.copies === "object" ? { ...d.copies } : {},
    charLevel, selected,
    sensitivity: typeof d.sensitivity === "number" ? d.sensitivity : 1,
    clearedStages: Array.isArray(d.clearedStages) ? [...d.clearedStages] : [],
    tickets: typeof d.tickets === "number" ? d.tickets : 3,
    pullTotal: typeof d.pullTotal === "number" ? d.pullTotal : 0,
    selectorTickets: typeof d.selectorTickets === "number" ? d.selectorTickets : 0,
    milestonesClaimed: Array.isArray(d.milestonesClaimed) ? [...d.milestonesClaimed] : [],
  };
}

function readSave(): SaveData {
  // 호출자가 결과를 수정해 writeSave 하므로 사본을 돌려준다
  return cache ? normalizeSave(cache) : defaults();
}

export function writeSave(data: SaveData) {
  if (!activeUser) return;
  cache = normalizeSave(data);
  queueSave(cache);
}

export function clearStage(id: string): SaveData {
  const d = loadSave();
  if (!d.clearedStages.includes(id)) { d.clearedStages.push(id); writeSave(d); }
  return d;
}

export function setSensitivity(v: number): SaveData {
  const d = loadSave(); d.sensitivity = Math.max(0.2, Math.min(3, v)); writeSave(d); return d;
}

export function addGold(amount: number): SaveData {
  const d = loadSave(); d.gold += amount; writeSave(d); return d;
}

export function selectCharacter(id: string): SaveData {
  const d = loadSave();
  if (d.owned.includes(id)) { d.selected = id; writeSave(d); }
  return d;
}

// 뽑기권/골드 획득 (스테이지 클리어·중간보스 처치 시 50% 확률 3장)
export function grantPullTickets(): { save: SaveData; granted: number } {
  const d = loadSave();
  const granted = Math.random() < 0.5 ? 3 : 0;
  if (granted) { d.tickets += granted; writeSave(d); }
  return { save: d, granted };
}

export interface PullResult { id: string; grade: Grade; isNew: boolean; copies: number; need: number; }
export interface PullOutcome { save: SaveData; results: PullResult[]; unlocked: string[]; milestones: number[]; ok: boolean; }

export function pullCost(count: number): number {
  return count === 10 ? PULL_COST_TEN : PULL_COST_SINGLE * count;
}
export function pullTicketCost(count: number): number {
  return count === 10 ? PULL_TICKET_TEN : PULL_TICKET_SINGLE * count;
}

// 가챠 뽑기 — payWith: "ticket"(무료 뽑기권) | "gold"(골드 구매)
export function gachaPull(count: number, payWith: "ticket" | "gold"): PullOutcome {
  const d = loadSave();
  if (payWith === "ticket") {
    const cost = pullTicketCost(count);
    if (d.tickets < cost) return { save: d, results: [], unlocked: [], milestones: [], ok: false };
    d.tickets -= cost;
  } else {
    const cost = pullCost(count);
    if (d.gold < cost) return { save: d, results: [], unlocked: [], milestones: [], ok: false };
    d.gold -= cost;
  }
  const results: PullResult[] = [];
  const unlockedNow: string[] = [];
  for (let i = 0; i < count; i++) {
    const c = rollGachaChar();
    d.copies[c.id] = (d.copies[c.id] ?? 0) + 1;
    const need = GRADE_META[c.grade].copiesToUnlock;
    let isNew = false;
    if (!d.owned.includes(c.id) && d.copies[c.id] >= need) {
      d.owned.push(c.id); d.copies[c.id] -= need; d.charLevel[c.id] = 1; isNew = true; unlockedNow.push(c.id);
    }
    results.push({ id: c.id, grade: c.grade, isNew, copies: d.copies[c.id], need });
  }
  const prev = d.pullTotal; d.pullTotal += count;
  const reached: number[] = [];
  for (const m of PULL_MILESTONES) {
    if (prev < m && d.pullTotal >= m && !d.milestonesClaimed.includes(m)) {
      d.milestonesClaimed.push(m); d.selectorTickets += 1; reached.push(m);
    }
  }
  writeSave(d);
  return { save: d, results, unlocked: unlockedNow, milestones: reached, ok: true };
}

// 지정 선택권으로 원하는 캐릭터 즉시 해금
export function claimSelector(id: string): SaveData {
  const d = loadSave();
  if (d.selectorTickets > 0 && !d.owned.includes(id)) {
    d.selectorTickets--; d.owned.push(id); d.charLevel[id] = 1; writeSave(d);
  }
  return d;
}

// 사본 + 골드로 캐릭터 강화
export function upgradeChar(id: string): SaveData {
  const d = loadSave();
  const c = getCharacter(id);
  if (!d.owned.includes(id)) return d;
  const lv = d.charLevel[id] ?? 1;
  if (lv >= CHAR_MAX_LEVEL) return d;
  const cc = upgradeCopyCost(c.grade, lv), gc = upgradeGoldCost(c.grade, lv);
  if ((d.copies[id] ?? 0) < cc || d.gold < gc) return d;
  d.copies[id] -= cc; d.gold -= gc; d.charLevel[id] = lv + 1; writeSave(d);
  return d;
}
