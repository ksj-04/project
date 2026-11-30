// ─────────────────────────────────────────────────────────────────────────────
// 출석 · 임무(일일/주간) 규칙 — 데이터 정의 + 날짜 키 + 진행도 계산(순수 함수).
// 저장/지급은 save3d.ts 가 담당(여기선 SaveData 를 읽기만).
//  · 출석: 28일 주기 누적 출석(빠진 날은 건너뛰지 않고 다음 칸부터). 7·14·21·28일째는 특별 보상
//  · 일일 임무: 매일 자정(현지 시각) 초기화. 임무마다 활동 점수 → 40/80/120점 상자
//  · 주간 임무: 매주 월요일 자정 초기화. 전부 완료하면 주간 완주 상자
// 임무 제목·설명·보상 이름은 표시 전용이라 t() 로 감싼다(서버에서는 한국어). 로직은 id·key 만 쓴다.
// ─────────────────────────────────────────────────────────────────────────────
import { t } from "@/lib/i18n";

export interface Reward { gold?: number; tickets?: number; shards?: number; selector?: number }
export type RewardKind = keyof Reward;
export const REWARD_ORDER: RewardKind[] = ["selector", "tickets", "shards", "gold"];
export const REWARD_NAME: Record<RewardKind, string> = { gold: t("골드"), tickets: t("뽑기권"), shards: t("룬 조각"), selector: t("지정 선택권") };

/** 임무 진행 카운터 — 일일/주간 각각 따로 누적 */
export interface QuestCounters { attend: number; runs: number; kills: number; clears: number; elites: number; pulls: number; playSec: number; survRuns: number }
export type CounterKey = keyof QuestCounters;
export const emptyCounters = (): QuestCounters => ({ attend: 0, runs: 0, kills: 0, clears: 0, elites: 0, pulls: 0, playSec: 0, survRuns: 0 });

export interface AttendState { count: number; last: string }   // 현재 주기에서 받은 일수(0~28) · 마지막 수령 날짜 키
export interface QuestState {
  dKey: string; wKey: string;               // 현재 일일/주간 키(바뀌면 초기화)
  d: QuestCounters; w: QuestCounters;       // 진행 카운터
  dc: string[]; wc: string[];               // 보상 받은 임무 id
  dChest: number[]; wChest: boolean;        // 받은 활동 상자(점수) · 주간 완주 상자
}

// ── 날짜 키(한국 시각 KST 고정) ─────────────────────────────────────────────
// 보상 지급을 서버(UTC)가 판정하므로 브라우저·서버의 시간대와 무관하게 항상 한국 자정 기준으로 계산한다.
const pad = (n: number) => String(n).padStart(2, "0");
const KST_MS = 9 * 3600_000;
/** UTC 필드가 한국 시각이 되도록 옮긴 Date */
const kst = (d: Date) => new Date(d.getTime() + KST_MS);
const fmtUtc = (x: Date) => `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
/** 한국 날짜 (y, m, d) 의 자정을 실제 시각(ms)으로 */
const kstMidnight = (y: number, m: number, d: number) => Date.UTC(y, m, d) - KST_MS;
export function dayKey(d = new Date()): string { return fmtUtc(kst(d)); }
/** 주간 키 = 그 주 월요일 날짜 */
export function weekKey(d = new Date()): string { const x = kst(d); const m = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate() - ((x.getUTCDay() + 6) % 7))); return fmtUtc(m); }
/** 주간 키(월요일 날짜) → 그 주 월요일 0시(한국)의 실제 시각(ms) */
export function weekStartMs(key: string): number { const [y, m, d] = key.split("-").map(Number); return kstMidnight(y, m - 1, d); }
/** 주간 키를 n주 옮긴 키(-1 = 지난주) */
export function shiftWeek(key: string, n: number): string { return fmtUtc(new Date(weekStartMs(key) + KST_MS + n * 7 * 86_400_000)); }
/** 1970-01-05(월) 기준 몇 번째 주인지 — 매주 순환(지정 영웅 등)에 사용 */
export function weekIndex(key: string): number { return Math.round((weekStartMs(key) - weekStartMs("1970-01-05")) / (7 * 86_400_000)); }
/** "11월 4주차" — 그 주 월요일이 속한 달 기준 */
export function weekLabel(key: string): string { const [, m, d] = key.split("-").map(Number); return t("{m}월 {w}주차", { m, w: Math.ceil(d / 7) }); }
/** 다음 일일/주간 초기화까지 남은 ms */
export function msToNextDay(now = new Date()): number { const x = kst(now); return kstMidnight(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate() + 1) - now.getTime(); }
export function msToNextWeek(now = new Date()): number { const x = kst(now); return kstMidnight(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate() + (7 - ((x.getUTCDay() + 6) % 7))) - now.getTime(); }
export function fmtRemain(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const hms = `${pad(h)}:${pad(m)}:${pad(x)}`;
  return d > 0 ? t("{d}일 {hms}", { d, hms }) : hms;
}

export function emptyQuest(now = new Date()): QuestState {
  return { dKey: dayKey(now), wKey: weekKey(now), d: emptyCounters(), w: emptyCounters(), dc: [], wc: [], dChest: [], wChest: false };
}
/** 날짜가 바뀌었으면 해당 구간을 초기화한 사본 */
export function rolled(q: QuestState, now = new Date()): QuestState {
  const dk = dayKey(now), wk = weekKey(now), r: QuestState = { ...q, d: { ...q.d }, w: { ...q.w }, dc: [...q.dc], wc: [...q.wc], dChest: [...q.dChest] };
  if (r.dKey !== dk) { r.dKey = dk; r.d = emptyCounters(); r.dc = []; r.dChest = []; }
  if (r.wKey !== wk) { r.wKey = wk; r.w = emptyCounters(); r.wc = []; r.wChest = false; }
  return r;
}

// ── 출석 ────────────────────────────────────────────────────────────────────
export const ATTEND_DAYS = 28;
export const ATTEND: Reward[] = [
  { gold: 3000 }, { tickets: 5 }, { gold: 5000 }, { shards: 10 }, { tickets: 8 }, { gold: 8000 }, { tickets: 30 },
  { gold: 5000 }, { shards: 15 }, { tickets: 10 }, { gold: 10000 }, { shards: 20 }, { tickets: 12 }, { tickets: 50 },
  { gold: 8000 }, { tickets: 10 }, { shards: 25 }, { gold: 12000 }, { tickets: 15 }, { shards: 30 }, { tickets: 70 },
  { gold: 10000 }, { shards: 30 }, { tickets: 15 }, { gold: 15000 }, { shards: 40 }, { tickets: 20 }, { selector: 1 },
];
export const isBigDay = (day: number) => day % 7 === 0; // 1-based
/** 화면 표시용 — 28일 다 받았고 오늘 아직이면 새 주기(0일)로 보여줌 */
export function attendView(a: AttendState, now = new Date()): { count: number; claimedToday: boolean; nextDay: number } {
  const today = dayKey(now), claimedToday = a.last === today;
  const count = !claimedToday && a.count >= ATTEND_DAYS ? 0 : a.count;
  return { count, claimedToday, nextDay: claimedToday ? Math.min(ATTEND_DAYS, count + 1) : count + 1 };
}

// ── 임무 ────────────────────────────────────────────────────────────────────
export type MissionIcon = "seal" | "swords" | "skull" | "crown" | "elite" | "summon" | "hourglass" | "tower";
export interface Mission { id: string; title: string; desc: string; key: CounterKey; goal: number; reward: Reward; points?: number; icon: MissionIcon }

export const DAILY: Mission[] = [
  { id: "d_attend", title: t("출석 확인"), desc: t("출석부에서 오늘의 출석 보상을 받으세요"), key: "attend", goal: 1, reward: { gold: 2000 }, points: 20, icon: "seal" },
  { id: "d_runs", title: t("전장의 부름"), desc: t("전투를 3회 치르세요"), key: "runs", goal: 3, reward: { tickets: 5 }, points: 20, icon: "swords" },
  { id: "d_kills", title: t("토벌 의뢰"), desc: t("몬스터를 300마리 처치하세요"), key: "kills", goal: 300, reward: { gold: 4000 }, points: 20, icon: "skull" },
  { id: "d_boss", title: t("군주 처단"), desc: t("스테이지 보스를 1회 처치하세요"), key: "clears", goal: 1, reward: { tickets: 10 }, points: 20, icon: "crown" },
  { id: "d_pull", title: t("차원의 문"), desc: t("영웅 소환을 10회 진행하세요"), key: "pulls", goal: 10, reward: { gold: 3000 }, points: 20, icon: "summon" },
  { id: "d_time", title: t("끝없는 행군"), desc: t("전투에서 15분 이상 버티세요(누적)"), key: "playSec", goal: 900, reward: { shards: 10 }, points: 20, icon: "hourglass" },
];
export const DAILY_CHESTS: { at: number; reward: Reward }[] = [
  { at: 40, reward: { tickets: 5 } },
  { at: 80, reward: { gold: 8000 } },
  { at: 120, reward: { tickets: 15 } },
];
export const DAILY_MAX_POINTS = DAILY.reduce((s, m) => s + (m.points ?? 0), 0);

export const WEEKLY: Mission[] = [
  { id: "w_attend", title: t("성실한 순례자"), desc: t("이번 주에 5일 출석하세요"), key: "attend", goal: 5, reward: { tickets: 30 }, icon: "seal" },
  { id: "w_runs", title: t("백전노장"), desc: t("전투를 20회 치르세요"), key: "runs", goal: 20, reward: { gold: 30000 }, icon: "swords" },
  { id: "w_kills", title: t("대토벌"), desc: t("몬스터를 4,000마리 처치하세요"), key: "kills", goal: 4000, reward: { tickets: 30 }, icon: "skull" },
  { id: "w_boss", title: t("군주 사냥꾼"), desc: t("스테이지 보스를 8회 처치하세요"), key: "clears", goal: 8, reward: { tickets: 40 }, icon: "crown" },
  { id: "w_elite", title: t("정예 섬멸"), desc: t("중간 보스를 15회 처치하세요"), key: "elites", goal: 15, reward: { shards: 60 }, icon: "elite" },
  { id: "w_pull", title: t("차원의 순례"), desc: t("영웅 소환을 60회 진행하세요"), key: "pulls", goal: 60, reward: { gold: 40000 }, icon: "summon" },
  { id: "w_surv", title: t("불멸의 의지"), desc: t("오래 생존하기를 3회 치르세요"), key: "survRuns", goal: 3, reward: { shards: 40 }, icon: "tower" },
];
// 지정 선택권은 출석 28일째·누적 소환 보상에만(해금 사본 수가 낮아 매주 지급하면 과함)
export const WEEKLY_CHEST: Reward = { tickets: 60, shards: 30 };

export function missionProgress(m: Mission, c: QuestCounters): number { return Math.min(m.goal, c[m.key]); }
export const missionDone = (m: Mission, c: QuestCounters) => c[m.key] >= m.goal;
export function dailyPoints(q: QuestState): number { return DAILY.reduce((s, m) => s + (q.dc.includes(m.id) ? (m.points ?? 0) : 0), 0); }

/** 받을 수 있는 보상 수 — 메뉴 알림 배지용 */
export function claimableCounts(q: QuestState, a: AttendState, now = new Date()): { attend: number; mission: number } {
  const r = rolled(q, now), av = attendView(a, now);
  let mission = 0;
  for (const m of DAILY) if (!r.dc.includes(m.id) && missionDone(m, r.d)) mission++;
  for (const m of WEEKLY) if (!r.wc.includes(m.id) && missionDone(m, r.w)) mission++;
  const pts = dailyPoints(r); for (const c of DAILY_CHESTS) if (pts >= c.at && !r.dChest.includes(c.at)) mission++;
  if (!r.wChest && WEEKLY.every((m) => r.wc.includes(m.id))) mission++;
  return { attend: av.claimedToday ? 0 : 1, mission };
}

export function addRewards(a: Reward, b: Reward): Reward {
  const o: Reward = { ...a };
  for (const k of REWARD_ORDER) if (b[k]) o[k] = (o[k] ?? 0) + (b[k] ?? 0);
  return o;
}
export function rewardEntries(r: Reward): { kind: RewardKind; amount: number }[] {
  return REWARD_ORDER.filter((k) => (r[k] ?? 0) > 0).map((k) => ({ kind: k, amount: r[k]! }));
}
