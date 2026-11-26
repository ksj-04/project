// 주간 시즌 — 주간 도전(오래 생존하기 전용 시련) + 주간 랭킹 순위 보상. 서버·클라이언트 공용(순수 함수).
//  · 주는 한국 시각 월요일 0시에 바뀐다(quest.ts weekKey).
//  · 주간 도전: 매주 "지정 영웅"(보유하지 않아도 대여) · 고정 강화 Lv.5 · 개인 룬 미적용 + 저주 2개 · 축복 1개.
//    모두가 같은 조건이라 순위가 공정하다. 조건은 주간 키만으로 결정(서버 저장 불필요).
//  · 보상: 지난주 "주간 도전"(생존 시간)과 "주간 점수"(일반 게임·오래 생존하기 최고 점수) 순위에 따라 다음 접속 때 정산.
import { CHARACTERS } from "./content3d";
import { weekIndex, weekLabel } from "./quest";
import type { EngineOptions } from "./engine3d";
import type { Reward } from "./quest";

export const CHALLENGE_LEVEL = 5;

export type ModKind = "curse" | "bless";
export type ModGlyph = "horde" | "iron" | "frenzy" | "brutal" | "famine" | "elite" | "tyrant" | "frail" | "sage" | "gale" | "lure" | "wrath" | "haste" | "vigor";
export interface ChallengeMod {
  id: ModGlyph; kind: ModKind;
  name: string;      // 짧은 이름(아이콘 아래)
  effect: string;    // 수치 효과 한 줄
  lore: string;      // 짧은 설정 문구
  title?: string;    // 저주가 이 주의 대표일 때 시련 이름
  art?: { src: string; pos: string }; // 대표 저주일 때 배너 일러스트(기존 배경 아트의 구도 크롭)
  apply: (o: EngineOptions) => EngineOptions;
}
const mul = (v: number | undefined, k: number, base = 1) => (v ?? base) * k;

export const CURSES: ChallengeMod[] = [
  { id: "horde", kind: "curse", name: "군세", effect: "적 출현 수 +40%", lore: "지평선 너머로 끝없는 군세가 밀려온다.", title: "끝없는 군세", art: { src: "/ui/stage-select-bg.jpg", pos: "22% 42%" }, apply: (o) => ({ ...o, spawnMult: mul(o.spawnMult, 1.4) }) },
  { id: "iron", kind: "curse", name: "강철 피부", effect: "적 체력 +50%", lore: "적의 살갗이 강철처럼 단단해졌다.", title: "강철의 군단", art: { src: "/ui/gacha-bg.jpg", pos: "50% 38%" }, apply: (o) => ({ ...o, enemyHpMult: mul(o.enemyHpMult, 1.5) }) },
  { id: "frenzy", kind: "curse", name: "광란", effect: "적 이동 속도 +20%", lore: "피 냄새에 미쳐 날뛰는 짐승들의 밤.", title: "광란의 밤", art: { src: "/ui/gacha-bg.jpg", pos: "88% 62%" }, apply: (o) => ({ ...o, enemySpeedMult: mul(o.enemySpeedMult, 1.2) }) },
  { id: "brutal", kind: "curse", name: "잔혹", effect: "받는 피해 +35%", lore: "한 번의 실수가 곧 죽음이다.", title: "잔혹한 계절", art: { src: "/ui/stage-select-bg.jpg", pos: "88% 30%" }, apply: (o) => ({ ...o, enemyDmgMult: mul(o.enemyDmgMult, 1.35) }) },
  { id: "famine", kind: "curse", name: "기근", effect: "회복 효과 -60%", lore: "대지가 메말라 상처가 아물지 않는다.", title: "기근의 시대", art: { src: "/ui/stage-select-bg.jpg", pos: "50% 88%" }, apply: (o) => ({ ...o, healMult: mul(o.healMult, 0.4) }) },
  { id: "elite", kind: "curse", name: "정예의 피", effect: "정예 출현 2.5배", lore: "선택받은 자들만이 전장에 선다.", title: "정예의 피", art: { src: "/ui/gacha-bg.jpg", pos: "8% 55%" }, apply: (o) => ({ ...o, eliteMult: mul(o.eliteMult, 2.5) }) },
  { id: "tyrant", kind: "curse", name: "폭군", effect: "보스 주기 150→120초", lore: "왕좌를 노리는 폭군들이 쉴 틈 없이 몰려온다.", title: "폭군의 시대", art: { src: "/ui/stage-select-bg.jpg", pos: "26% 26%" }, apply: (o) => ({ ...o, survivalBossEvery: 120 }) },
  { id: "frail", kind: "curse", name: "쇠약", effect: "최대 체력 -30%", lore: "저주받은 몸이 무겁게 가라앉는다.", title: "쇠약의 저주", art: { src: "/ui/stage-select-bg.jpg", pos: "50% 40%" }, apply: (o) => ({ ...o, maxHp: o.maxHp != null ? Math.round(o.maxHp * 0.7) : o.maxHp }) },
];
export const BLESSINGS: ChallengeMod[] = [
  { id: "sage", kind: "bless", name: "현자의 가호", effect: "경험치 획득 +35%", lore: "고대 현자의 지혜가 성장을 이끈다.", apply: (o) => ({ ...o, xpMult: mul(o.xpMult, 1.35) }) },
  { id: "gale", kind: "bless", name: "질풍", effect: "이동 속도 +15%", lore: "등 뒤로 바람이 분다.", apply: (o) => ({ ...o, moveSpeed: o.moveSpeed != null ? o.moveSpeed * 1.15 : o.moveSpeed }) },
  { id: "lure", kind: "bless", name: "끌어당김", effect: "획득 범위 +60%", lore: "전리품이 스스로 주인을 찾아온다.", apply: (o) => ({ ...o, pickupRange: mul(o.pickupRange, 1.6, 4.5) }) },
  { id: "wrath", kind: "bless", name: "분노", effect: "공격력 +20%", lore: "끓어오르는 분노가 칼끝에 실린다.", apply: (o) => ({ ...o, damageMult: mul(o.damageMult, 1.2) }) },
  { id: "haste", kind: "bless", name: "신속한 손", effect: "공격 속도 +15%", lore: "손이 눈보다 빠르다.", apply: (o) => ({ ...o, fireRateMult: mul(o.fireRateMult, 1.15) }) },
  { id: "vigor", kind: "bless", name: "강인함", effect: "최대 체력 +30%", lore: "굳건한 육체는 쉽게 쓰러지지 않는다.", apply: (o) => ({ ...o, maxHp: o.maxHp != null ? Math.round(o.maxHp * 1.3) : o.maxHp }) },
];
/** 같은 주에 함께 나오면 서로 상쇄돼 의미가 없는 조합 */
const COUNTERS: Partial<Record<ModGlyph, ModGlyph>> = { frail: "vigor", frenzy: "gale" };

export interface WeeklyChallenge {
  week: string;          // 주간 키(월요일 날짜)
  label: string;         // "11월 4주차"
  no: number;            // 시즌 회차(표시용)
  title: string;         // 시련 이름
  heroId: string;        // 지정 영웅
  mods: ChallengeMod[];  // [대표 저주, 저주, 축복]
  art: { src: string; pos: string };
}

/** 주간 키 → 문자열 해시 기반 결정적 난수 */
function rngOf(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  let s = h >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 이 주의 시련 — 주간 키만으로 결정(서버·클라이언트가 같은 결과) */
export function challengeFor(week: string): WeeklyChallenge {
  const idx = weekIndex(week), r = rngOf(`pandus-trial:${week}`);
  const hero = CHARACTERS[((idx * 7) % CHARACTERS.length + CHARACTERS.length) % CHARACTERS.length]; // 7과 10은 서로소 → 10주에 한 번씩 모두, 연속 중복 없음
  const pool = [...CURSES];
  const c1 = pool.splice(Math.floor(r() * pool.length), 1)[0];
  const c2 = pool.splice(Math.floor(r() * pool.length), 1)[0];
  const blessPool = BLESSINGS.filter((b) => COUNTERS[c1.id] !== b.id && COUNTERS[c2.id] !== b.id);
  const b = blessPool[Math.floor(r() * blessPool.length)];
  return { week, label: weekLabel(week), no: idx - weekIndex("2026-11-23") + 1, title: c1.title!, heroId: hero.id, mods: [c1, c2, b], art: c1.art! };
}

/** 엔진 옵션에 시련 효과 적용(개인 룬은 호출하는 쪽에서 적용하지 않는다) */
export function applyChallenge(o: EngineOptions, ch: WeeklyChallenge): EngineOptions {
  return ch.mods.reduce<EngineOptions>((acc, m) => m.apply(acc), { ...o, survival: true, trial: true }); // 전용 맵 「시련의 원형투기장」
}

// ───────── 순위 보상 ─────────
export type WeeklyBoard = "challenge" | "score";
export interface Bracket { from: number; to: number | null; label: string; reward: Reward }
/** to=null: 그 이하 전원(기록만 있으면 참가 보상) */
export const BRACKETS: Record<WeeklyBoard, Bracket[]> = {
  challenge: [
    { from: 1, to: 1, label: "1위", reward: { tickets: 120, shards: 60, gold: 50000 } },
    { from: 2, to: 2, label: "2위", reward: { tickets: 100, shards: 50, gold: 40000 } },
    { from: 3, to: 3, label: "3위", reward: { tickets: 80, shards: 40, gold: 30000 } },
    { from: 4, to: 10, label: "4 ~ 10위", reward: { tickets: 50, shards: 25, gold: 20000 } },
    { from: 11, to: 30, label: "11 ~ 30위", reward: { tickets: 30, shards: 15, gold: 12000 } },
    { from: 31, to: null, label: "참가", reward: { tickets: 12, shards: 6, gold: 6000 } },
  ],
  score: [
    { from: 1, to: 1, label: "1위", reward: { tickets: 70, shards: 35, gold: 30000 } },
    { from: 2, to: 2, label: "2위", reward: { tickets: 60, shards: 30, gold: 25000 } },
    { from: 3, to: 3, label: "3위", reward: { tickets: 50, shards: 25, gold: 20000 } },
    { from: 4, to: 10, label: "4 ~ 10위", reward: { tickets: 30, shards: 15, gold: 12000 } },
    { from: 11, to: 30, label: "11 ~ 30위", reward: { tickets: 18, shards: 9, gold: 8000 } },
    { from: 31, to: null, label: "참가", reward: { tickets: 8, shards: 4, gold: 4000 } },
  ],
};
export const BOARD_NAME: Record<WeeklyBoard, string> = { challenge: "주간 도전", score: "주간 점수" };
export function bracketOf(board: WeeklyBoard, rank: number | null): Bracket | null {
  if (!rank || rank < 1) return null;
  return BRACKETS[board].find((b) => rank >= b.from && (b.to == null || rank <= b.to)) ?? null;
}

/** 한 보드에서의 내 위치 — best: 최고 기록(초 또는 점수), total: 참가 인원 */
export interface Standing { rank: number; best: number; total: number }
export interface WeeklyStatus {
  week: string;
  cur: { challenge: Standing | null; score: Standing | null };
  last: { week: string; challenge: Standing | null; score: Standing | null; reward: Reward; claimed: boolean };
}
