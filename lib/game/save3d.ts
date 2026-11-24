// 영구 저장 — 서버(DB) 기반. 로그인 시 서버 세이브로 메모리 캐시를 채우고,
// 바뀔 때마다 cloud.ts 가 서버로 올린다(어느 기기에서 로그인해도 같은 데이터).
import {
  CHARACTERS, STARTER_ID, STAGES, GRADE_META, getCharacter,
  PULL_COST_SINGLE, PULL_COST_TEN, PULL_TICKET_SINGLE, PULL_TICKET_TEN, PULL_MILESTONES,
  CHAR_MAX_LEVEL, upgradeCopyCost, upgradeGoldCost, GACHA_RATES,
  PITY_LEG, PITY_SOFT, PITY_SOFT_STEP, PITY_MYTH, PULL_LOG_MAX,
  type Grade, type CharacterData,
} from "./content3d";
import { queueSave } from "./cloud";
import { emptyQuest, rolled, emptyCounters, type AttendState, type QuestState, type QuestCounters } from "./quest";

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
    ...d, // 출석·임무·천장·소환 기록 등 나머지는 그대로
    gold: ADMIN_GOLD, owned, copies, charLevel, selected,
    clearedStages: STAGES.map((s) => s.id),
    tickets: Math.max(d.tickets, 999),
    pullTotal: Math.max(d.pullTotal, PULL_MILESTONES[PULL_MILESTONES.length - 1]),
    selectorTickets: Math.max(d.selectorTickets, 99),
    milestonesClaimed: [...PULL_MILESTONES],
  };
}

/** 천장 카운터 — leg/myth: 마지막 레전드 이상/신화 이후 소환 수, *Total: 누적 획득 수 */
export interface PityState { leg: number; myth: number; legTotal: number; mythTotal: number }
/** 소환 기록 1건(저장 용량을 아끼려 짧은 키) — i 영웅 id, g 등급, t 시각(ms), n 신규 해금, c 결제(t 뽑기권/g 골드), b 묶음 번호(그 회차 시작 누적 횟수), p 천장 확정 */
export interface PullLogEntry { i: string; g: Grade; t: number; n?: 1; c: "t" | "g"; b: number; p?: 1 }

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
  attend: AttendState;                 // 출석(28일 주기)
  quest: QuestState;                   // 일일/주간 임무 진행
  pity: PityState;                     // 소환 천장
  pullLog: PullLogEntry[];             // 소환 기록(최근순, PULL_LOG_MAX 개)
}

export function defaultSave(): SaveData {
  return {
    gold: 0, owned: [STARTER_ID], copies: {}, charLevel: { [STARTER_ID]: 1 },
    selected: STARTER_ID, sensitivity: 1, clearedStages: [],
    tickets: 3, pullTotal: 0, selectorTickets: 0, milestonesClaimed: [],
    attend: { count: 0, last: "" }, quest: emptyQuest(), pity: { leg: 0, myth: 0, legTotal: 0, mythTotal: 0 }, pullLog: [],
  };
}
const defaults = defaultSave;

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const GRADES = new Set<string>(["common", "epic", "legendary", "mythic"]);
function normCounters(raw: unknown): QuestCounters {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<QuestCounters>, c = emptyCounters();
  for (const k of Object.keys(c) as (keyof QuestCounters)[]) c[k] = Math.max(0, num(o[k]));
  return c;
}
function normQuest(raw: unknown): QuestState {
  const base = emptyQuest();
  if (!raw || typeof raw !== "object") return base;
  const o = raw as Partial<QuestState>, strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    dKey: typeof o.dKey === "string" ? o.dKey : base.dKey, wKey: typeof o.wKey === "string" ? o.wKey : base.wKey,
    d: normCounters(o.d), w: normCounters(o.w), dc: strs(o.dc), wc: strs(o.wc),
    dChest: Array.isArray(o.dChest) ? o.dChest.filter((x): x is number => typeof x === "number") : [], wChest: o.wChest === true,
  };
}
function normLog(raw: unknown): PullLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set(CHARACTERS.map((c) => c.id)), out: PullLogEntry[] = [];
  for (const e of raw) {
    if (!e || typeof e !== "object") continue;
    const x = e as Partial<PullLogEntry>;
    if (typeof x.i !== "string" || !ids.has(x.i) || typeof x.g !== "string" || !GRADES.has(x.g)) continue;
    out.push({ i: x.i, g: x.g as Grade, t: num(x.t), c: x.c === "g" ? "g" : "t", b: num(x.b), ...(x.n ? { n: 1 as const } : {}), ...(x.p ? { p: 1 as const } : {}) });
    if (out.length >= PULL_LOG_MAX) break;
  }
  return out;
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
  const copies: Record<string, number> = d.copies && typeof d.copies === "object" ? { ...d.copies } : {};
  // 해금 사본 수가 낮아진 뒤 — 이미 모아둔 사본이 기준을 넘는 영웅은 자동 해금(다시 뽑지 않아도)
  for (const c of CHARACTERS) {
    const need = GRADE_META[c.grade].copiesToUnlock;
    if (!owned.includes(c.id) && (copies[c.id] ?? 0) >= need) { owned.push(c.id); copies[c.id] -= need; }
  }
  for (const id of owned) if (!charLevel[id]) charLevel[id] = 1;
  return {
    gold: typeof d.gold === "number" ? d.gold : 0,
    owned, copies,
    charLevel, selected,
    sensitivity: typeof d.sensitivity === "number" ? d.sensitivity : 1,
    clearedStages: Array.isArray(d.clearedStages) ? [...d.clearedStages] : [],
    tickets: typeof d.tickets === "number" ? d.tickets : 3,
    pullTotal: typeof d.pullTotal === "number" ? d.pullTotal : 0,
    selectorTickets: typeof d.selectorTickets === "number" ? d.selectorTickets : 0,
    milestonesClaimed: Array.isArray(d.milestonesClaimed) ? [...d.milestonesClaimed] : [],
    attend: d.attend && typeof d.attend === "object" ? { count: Math.max(0, Math.min(28, num(d.attend.count))), last: typeof d.attend.last === "string" ? d.attend.last : "" } : { count: 0, last: "" },
    quest: rolled(normQuest(d.quest)),
    pity: d.pity && typeof d.pity === "object"
      ? { leg: Math.max(0, num(d.pity.leg)), myth: Math.max(0, num(d.pity.myth)), legTotal: Math.max(0, num(d.pity.legTotal)), mythTotal: Math.max(0, num(d.pity.mythTotal)) }
      : { leg: 0, myth: 0, legTotal: 0, mythTotal: 0 },
    pullLog: normLog(d.pullLog),
  };
}

/** 임무 진행 기록(전투 결과·보스 처치·소환 등) — 일일/주간 카운터에 동시에 더함 */
export function recordActivity(delta: Partial<QuestCounters>): SaveData {
  const d = loadSave(); bumpQuest(d, delta); writeSave(d); return d;
}
function bumpQuest(d: SaveData, delta: Partial<QuestCounters>) {
  d.quest = rolled(d.quest);
  for (const [k, v] of Object.entries(delta) as [keyof QuestCounters, number][]) {
    if (!v || v < 0) continue;
    d.quest.d[k] += Math.floor(v); d.quest.w[k] += Math.floor(v);
  }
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

export interface PullResult { id: string; grade: Grade; isNew: boolean; copies: number; need: number; pity?: boolean }

/** 천장 반영 등급 추첨 — 레전드 확률에 소프트 천장 가산, 하드 천장 도달 시 확정 */
function rollPityGrade(p: PityState): { grade: Grade; forced: boolean } {
  if (p.myth + 1 >= PITY_MYTH) return { grade: "mythic", forced: true };
  if (p.leg + 1 >= PITY_LEG) return { grade: Math.random() < GACHA_RATES.mythic / (GACHA_RATES.mythic + GACHA_RATES.legendary) ? "mythic" : "legendary", forced: true };
  const soft = Math.max(0, p.leg + 1 - PITY_SOFT + 1) * PITY_SOFT_STEP; // PITY_SOFT 회째부터 회당 가산
  const r = Math.random(), m = GACHA_RATES.mythic, l = GACHA_RATES.legendary + soft, e = GACHA_RATES.epic;
  return { grade: r < m ? "mythic" : r < m + l ? "legendary" : r < m + l + e ? "epic" : "common", forced: false };
}
function pickOfGrade(g: Grade): CharacterData {
  const pool = CHARACTERS.filter((c) => c.grade === g), list = pool.length ? pool : CHARACTERS;
  return list[Math.floor(Math.random() * list.length)];
}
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
  const batch = d.pullTotal, now = Date.now(), logs: PullLogEntry[] = [];
  for (let i = 0; i < count; i++) {
    const roll = rollPityGrade(d.pity), c = pickOfGrade(roll.grade);
    // 천장 카운터: 레전드 이상이면 레전드 천장, 신화면 신화 천장 초기화
    d.pity.leg = c.grade === "legendary" || c.grade === "mythic" ? 0 : d.pity.leg + 1;
    d.pity.myth = c.grade === "mythic" ? 0 : d.pity.myth + 1;
    if (c.grade === "legendary") d.pity.legTotal++;
    if (c.grade === "mythic") d.pity.mythTotal++;
    d.copies[c.id] = (d.copies[c.id] ?? 0) + 1;
    const need = GRADE_META[c.grade].copiesToUnlock;
    let isNew = false;
    if (!d.owned.includes(c.id) && d.copies[c.id] >= need) {
      d.owned.push(c.id); d.copies[c.id] -= need; d.charLevel[c.id] = 1; isNew = true; unlockedNow.push(c.id);
    }
    results.push({ id: c.id, grade: c.grade, isNew, copies: d.copies[c.id], need, ...(roll.forced ? { pity: true } : {}) });
    logs.push({ i: c.id, g: c.grade, t: now, c: payWith === "gold" ? "g" : "t", b: batch, ...(isNew ? { n: 1 as const } : {}), ...(roll.forced ? { p: 1 as const } : {}) });
  }
  d.pullLog = [...logs.reverse(), ...d.pullLog].slice(0, PULL_LOG_MAX); // 최근순(같은 묶음 안에서도 나중 것이 위)
  bumpQuest(d, { pulls: count });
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
