// 세이브 데이터 — 규칙(순수 함수)과 클라이언트 표시용 캐시.
// 재화·캐릭터를 바꾸는 모든 처리(op*)는 서버(app/api/action, app/api/run)가 실행하고 결과를 저장한다.
// 클라이언트는 서버가 돌려준 세이브를 캐시에 넣어 화면에 보여 줄 뿐, 직접 저장하지 않는다(lib/game/actions.ts).
import {
  CHARACTERS, STARTER_ID, STAGES, GRADE_META, getCharacter,
  PULL_COST_SINGLE, PULL_COST_TEN, PULL_TICKET_SINGLE, PULL_TICKET_TEN, PULL_MILESTONES,
  CHAR_MAX_LEVEL, upgradeCopyCost, upgradeGoldCost, GACHA_RATES,
  PITY_LEG, PITY_SOFT, PITY_SOFT_STEP, PITY_MYTH, PULL_LOG_MAX,
  type Grade, type CharacterData,
} from "./content3d";
import { emptyQuest, rolled, emptyCounters, type AttendState, type QuestState, type QuestCounters } from "./quest";

/** 0 이상 1 미만 난수(서버는 crypto 기반을 넘긴다) */
export type Rng = () => number;

// ───────── 클라이언트 캐시 (로그인한 계정의 세이브 사본) ─────────
let activeUser: string | null = null;
let adminMode = false;
let cache: SaveData | null = null;

// 로그인한 사용자/관리자 여부를 설정 — serverSave 는 서버에서 받은 세이브(없으면 새 계정 기본값)
export function setActiveUser(username: string | null, admin = false, serverSave?: unknown) {
  activeUser = username;
  adminMode = admin;
  cache = username ? normalizeSave(serverSave) : null;
}
/** 서버 응답으로 받은 최신 세이브를 캐시에 반영 */
export function setSaveCache(serverSave: unknown) { if (activeUser) cache = normalizeSave(serverSave); }
export function isAdminActive(): boolean { return adminMode; }
export function activeUsername(): string | null { return activeUser; }

/** 화면 표시용 세이브(사본) */
export function loadSave(): SaveData {
  return prepareSave(cache, adminMode);
}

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
/** 저장된(또는 손상된) 세이브 → 규칙에 맞게 정리된 새 사본(관리자면 관리자 혜택 적용) */
export function prepareSave(raw: unknown, admin: boolean): SaveData {
  const d = normalizeSave(raw);
  return admin ? applyAdmin(d) : d;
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
  weeklyClaimed: string[];             // 순위 보상을 정산받은 주간 키(최근 12주)
  tutorial: number;                    // 훈련(튜토리얼) — 0 아직 안 봄 · 1 건너뜀 · 2 끝까지 마침(보상 지급됨)
}

export function defaultSave(): SaveData {
  return {
    gold: 0, owned: [STARTER_ID], copies: {}, charLevel: { [STARTER_ID]: 1 },
    selected: STARTER_ID, sensitivity: 1, clearedStages: [],
    tickets: 3, pullTotal: 0, selectorTickets: 0, milestonesClaimed: [],
    attend: { count: 0, last: "" }, quest: emptyQuest(), pity: { leg: 0, myth: 0, legTotal: 0, mythTotal: 0 }, pullLog: [],
    weeklyClaimed: [], tutorial: 0,
  };
}
const defaults = defaultSave;

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const GRADES = new Set<string>(["common", "epic", "legendary", "mythic"]);
const CHAR_IDS = new Set(CHARACTERS.map((c) => c.id));
const STAGE_IDS = new Set(STAGES.map((s) => s.id));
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
  const out: PullLogEntry[] = [];
  for (const e of raw) {
    if (!e || typeof e !== "object") continue;
    const x = e as Partial<PullLogEntry>;
    if (typeof x.i !== "string" || !CHAR_IDS.has(x.i) || typeof x.g !== "string" || !GRADES.has(x.g)) continue;
    out.push({ i: x.i, g: x.g as Grade, t: num(x.t), c: x.c === "g" ? "g" : "t", b: num(x.b), ...(x.n ? { n: 1 as const } : {}), ...(x.p ? { p: 1 as const } : {}) });
    if (out.length >= PULL_LOG_MAX) break;
  }
  return out;
}
const numMap = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (CHAR_IDS.has(k) && typeof x === "number" && Number.isFinite(x)) out[k] = Math.max(0, Math.floor(x));
  return out;
};

/** 서버에 저장된(또는 손상된) 세이브를 현재 게임 규칙에 맞게 정리한 새 사본 */
export function normalizeSave(raw: unknown): SaveData {
  const base = defaults();
  if (!raw || typeof raw !== "object") return base;
  const d = raw as Partial<SaveData>;
  let owned = Array.isArray(d.owned) ? [...new Set(d.owned.filter((id) => CHAR_IDS.has(id)))] : [];
  if (!owned.includes(STARTER_ID)) owned = [STARTER_ID, ...owned];
  const selected = typeof d.selected === "string" && owned.includes(d.selected) ? d.selected : STARTER_ID;
  const charLevel = numMap(d.charLevel);
  const copies = numMap(d.copies);
  // 해금 사본 수가 낮아진 뒤 — 이미 모아둔 사본이 기준을 넘는 영웅은 자동 해금(다시 뽑지 않아도)
  for (const c of CHARACTERS) {
    const need = GRADE_META[c.grade].copiesToUnlock;
    if (!owned.includes(c.id) && (copies[c.id] ?? 0) >= need) { owned.push(c.id); copies[c.id] -= need; }
  }
  for (const id of owned) charLevel[id] = Math.max(1, Math.min(CHAR_MAX_LEVEL, charLevel[id] || 1));
  return {
    gold: Math.max(0, num(d.gold)),
    owned, copies,
    charLevel, selected,
    sensitivity: Math.max(0.2, Math.min(3, num(d.sensitivity, 1))),
    clearedStages: Array.isArray(d.clearedStages) ? [...new Set(d.clearedStages.filter((id) => STAGE_IDS.has(id)))] : [],
    tickets: Math.max(0, num(d.tickets, 3)),
    pullTotal: Math.max(0, num(d.pullTotal)),
    selectorTickets: Math.max(0, num(d.selectorTickets)),
    milestonesClaimed: Array.isArray(d.milestonesClaimed) ? d.milestonesClaimed.filter((m) => typeof m === "number") : [],
    attend: d.attend && typeof d.attend === "object" ? { count: Math.max(0, Math.min(28, num(d.attend.count))), last: typeof d.attend.last === "string" ? d.attend.last : "" } : { count: 0, last: "" },
    quest: rolled(normQuest(d.quest)),
    pity: d.pity && typeof d.pity === "object"
      ? { leg: Math.max(0, num(d.pity.leg)), myth: Math.max(0, num(d.pity.myth)), legTotal: Math.max(0, num(d.pity.legTotal)), mythTotal: Math.max(0, num(d.pity.mythTotal)) }
      : { leg: 0, myth: 0, legTotal: 0, mythTotal: 0 },
    pullLog: normLog(d.pullLog),
    weeklyClaimed: Array.isArray(d.weeklyClaimed) ? [...new Set(d.weeklyClaimed.filter((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)))].slice(-12) : [],
    tutorial: Math.max(0, Math.min(2, Math.floor(num(d.tutorial)))),
  };
}

/** 훈련 종료 — done=true(끝까지 마침)면 처음 한 번만 보상, false(건너뜀)면 다시 묻지 않게 표시만 */
export function opTutorial(d: SaveData, done: boolean, reward: { tickets: number; gold: number }): { tickets: number; gold: number } {
  if (!done) { d.tutorial = Math.max(d.tutorial, 1); return { tickets: 0, gold: 0 }; }
  if (d.tutorial >= 2) return { tickets: 0, gold: 0 };
  d.tutorial = 2; d.tickets += reward.tickets; d.gold += reward.gold;
  return { ...reward };
}

// ───────── 규칙(순수 함수) — 인자로 받은 세이브 d 를 직접 바꾼다 ─────────

/** 임무 진행 기록(전투 결과·보스 처치·소환 등) — 일일/주간 카운터에 동시에 더함 */
export function bumpQuest(d: SaveData, delta: Partial<QuestCounters>) {
  d.quest = rolled(d.quest);
  for (const [k, v] of Object.entries(delta) as [keyof QuestCounters, number][]) {
    if (!(k in d.quest.d) || !v || v < 0) continue;
    d.quest.d[k] += Math.floor(v); d.quest.w[k] += Math.floor(v);
  }
}

export function opClearStage(d: SaveData, id: string) {
  if (STAGE_IDS.has(id) && !d.clearedStages.includes(id)) d.clearedStages.push(id);
}
export function opSensitivity(d: SaveData, v: number) {
  if (Number.isFinite(v)) d.sensitivity = Math.max(0.2, Math.min(3, v));
}
export function opSelect(d: SaveData, id: string): boolean {
  if (!d.owned.includes(id)) return false;
  d.selected = id; return true;
}
/** 스테이지 클리어·중간보스 처치 시 50% 확률로 뽑기권 3장 — 지급량 반환 */
export function opGrantTickets(d: SaveData, rng: Rng): number {
  const granted = rng() < 0.5 ? 3 : 0;
  d.tickets += granted;
  return granted;
}

export interface PullResult { id: string; grade: Grade; isNew: boolean; copies: number; need: number; pity?: boolean }

/** 천장 반영 등급 추첨 — 레전드 확률에 소프트 천장 가산, 하드 천장 도달 시 확정 */
function rollPityGrade(p: PityState, rng: Rng): { grade: Grade; forced: boolean } {
  if (p.myth + 1 >= PITY_MYTH) return { grade: "mythic", forced: true };
  if (p.leg + 1 >= PITY_LEG) return { grade: rng() < GACHA_RATES.mythic / (GACHA_RATES.mythic + GACHA_RATES.legendary) ? "mythic" : "legendary", forced: true };
  const soft = Math.max(0, p.leg + 1 - PITY_SOFT + 1) * PITY_SOFT_STEP; // PITY_SOFT 회째부터 회당 가산
  const r = rng(), m = GACHA_RATES.mythic, l = GACHA_RATES.legendary + soft, e = GACHA_RATES.epic;
  return { grade: r < m ? "mythic" : r < m + l ? "legendary" : r < m + l + e ? "epic" : "common", forced: false };
}
function pickOfGrade(g: Grade, rng: Rng): CharacterData {
  const pool = CHARACTERS.filter((c) => c.grade === g), list = pool.length ? pool : CHARACTERS;
  return list[Math.floor(rng() * list.length)];
}

export function pullCost(count: number): number {
  return count === 10 ? PULL_COST_TEN : PULL_COST_SINGLE * count;
}
export function pullTicketCost(count: number): number {
  return count === 10 ? PULL_TICKET_TEN : PULL_TICKET_SINGLE * count;
}

export type PullOp = { ok: true; results: PullResult[]; unlocked: string[]; milestones: number[] } | { ok: false; reason: string };
// 가챠 뽑기 — payWith: "ticket"(무료 뽑기권) | "gold"(골드 구매). count 는 1 또는 10
export function opGachaPull(d: SaveData, count: number, payWith: "ticket" | "gold", rng: Rng, now = Date.now()): PullOp {
  if (count !== 1 && count !== 10) return { ok: false, reason: "잘못된 소환 횟수입니다." };
  if (payWith === "ticket") {
    const cost = pullTicketCost(count);
    if (d.tickets < cost) return { ok: false, reason: "뽑기권이 부족합니다." };
    d.tickets -= cost;
  } else {
    const cost = pullCost(count);
    if (d.gold < cost) return { ok: false, reason: "골드가 부족합니다." };
    d.gold -= cost;
  }
  const results: PullResult[] = [];
  const unlockedNow: string[] = [];
  const batch = d.pullTotal, logs: PullLogEntry[] = [];
  for (let i = 0; i < count; i++) {
    const roll = rollPityGrade(d.pity, rng), c = pickOfGrade(roll.grade, rng);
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
  return { ok: true, results, unlocked: unlockedNow, milestones: reached };
}

// 지정 선택권으로 원하는 캐릭터 즉시 해금
export function opClaimSelector(d: SaveData, id: string): boolean {
  if (!CHAR_IDS.has(id) || d.selectorTickets <= 0 || d.owned.includes(id)) return false;
  d.selectorTickets--; d.owned.push(id); d.charLevel[id] = 1;
  return true;
}

// 사본 + 골드로 캐릭터 강화
export function opUpgradeChar(d: SaveData, id: string): boolean {
  if (!CHAR_IDS.has(id) || !d.owned.includes(id)) return false;
  const c = getCharacter(id);
  const lv = d.charLevel[id] ?? 1;
  if (lv >= CHAR_MAX_LEVEL) return false;
  const cc = upgradeCopyCost(c.grade, lv), gc = upgradeGoldCost(c.grade, lv);
  if ((d.copies[id] ?? 0) < cc || d.gold < gc) return false;
  d.copies[id] -= cc; d.gold -= gc; d.charLevel[id] = lv + 1;
  return true;
}
