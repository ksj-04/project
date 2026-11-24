// 메타 진행: 룬 시스템 · 랭킹 · 오래 생존하기 기록 — 서버(DB) 기반(계정별 진행 + 전체 유저 랭킹)
import { activeUsername, isAdminActive, loadSave, writeSave, type SaveData } from "./save3d";
import { queueProgress } from "./cloud";
import type { EngineOptions, GameResult3D } from "./engine3d";

// ───────────────────────── 룬 ─────────────────────────
export type RuneId = "might" | "life" | "swift" | "fury" | "ward" | "regen";
export interface RuneDef {
  id: RuneId; name: string; stat: string; glyph: string;
  per: number;               // 레벨당 증가량
  fmt: (v: number) => string; // 총 효과 표기
  color: string; glow: string; desc: string;
}
export const RUNE_MAX = 10;
const pct = (v: number) => `+${Math.round(v * 1000) / 10}%`;
export const RUNES: RuneDef[] = [
  { id: "might", name: "힘의 룬",   stat: "공격력",       glyph: "ᚦ", per: 0.04,  fmt: pct, color: "#ff5a4a", glow: "rgba(255,90,74,0.7)",  desc: "모든 공격의 피해가 증가합니다." },
  { id: "life",  name: "생명의 룬", stat: "최대 체력",    glyph: "ᛟ", per: 0.06,  fmt: pct, color: "#3fe08a", glow: "rgba(63,224,138,0.7)", desc: "최대 체력이 증가합니다." },
  { id: "swift", name: "신속의 룬", stat: "이동 속도",    glyph: "ᚱ", per: 0.025, fmt: pct, color: "#5ad7ff", glow: "rgba(90,215,255,0.7)", desc: "이동 속도가 빨라집니다." },
  { id: "fury",  name: "광폭의 룬", stat: "공격 속도",    glyph: "ᛉ", per: 0.03,  fmt: pct, color: "#ffb02e", glow: "rgba(255,176,46,0.7)", desc: "공격 속도가 빨라집니다." },
  { id: "ward",  name: "수호의 룬", stat: "받는 피해",    glyph: "ᛞ", per: 0.025, fmt: (v) => `-${Math.round(v * 1000) / 10}%`, color: "#b48cff", glow: "rgba(180,140,255,0.7)", desc: "적에게 받는 피해가 감소합니다." },
  { id: "regen", name: "재생의 룬", stat: "초당 회복",    glyph: "ᛚ", per: 0.4,   fmt: (v) => `+${Math.round(v * 10) / 10}/s`, color: "#ff6fb0", glow: "rgba(255,111,176,0.7)", desc: "매 초 체력이 자연 회복됩니다." },
];
export const RUNE_BY_ID = Object.fromEntries(RUNES.map((r) => [r.id, r])) as Record<RuneId, RuneDef>;

/** 현재 레벨 → 다음 레벨 강화 비용 */
export function runeCost(lv: number): { shards: number; gold: number } {
  return { shards: 2 + 2 * lv, gold: 50 * (lv + 1) + 20 * lv * lv };
}

// ───────────────────────── 영웅 전용 룬 ─────────────────────────
export type HeroStat = "dmg" | "hp" | "speed" | "rate" | "ward" | "regen" | "crit" | "lifesteal" | "killHeal" | "skill" | "cdr" | "xp" | "boss";
export const HERO_STAT: Record<HeroStat, { label: string; fmt: (v: number) => string }> = {
  dmg: { label: "공격력", fmt: pct }, hp: { label: "최대 체력", fmt: pct }, speed: { label: "이동 속도", fmt: pct }, rate: { label: "공격 속도", fmt: pct },
  ward: { label: "받는 피해", fmt: (v) => `-${Math.round(v * 1000) / 10}%` }, regen: { label: "초당 회복", fmt: (v) => `+${Math.round(v * 10) / 10}/s` },
  crit: { label: "치명타 확률", fmt: pct }, lifesteal: { label: "피해 흡혈", fmt: pct }, killHeal: { label: "처치 시 회복", fmt: (v) => `+${Math.round(v * 10) / 10} HP` },
  skill: { label: "스킬 피해", fmt: pct }, cdr: { label: "스킬 쿨타임", fmt: (v) => `-${Math.round(v * 1000) / 10}%` }, xp: { label: "경험치 획득", fmt: pct },
  boss: { label: "보스 피해", fmt: pct },
};
export interface HeroRuneDef { charId: string; name: string; title: string; glyph: string; color: string; glow: string; lore: string; stats: { k: HeroStat; per: number }[]; }
export const HERO_RUNE_MAX = 5;
export const HERO_RUNES: HeroRuneDef[] = [
  { charId: "knight", name: "불굴의 성벽", title: "수호기사의 맹세", glyph: "ᛉ", color: "#9fc4ff", glow: "rgba(140,190,255,0.75)", lore: "무너지지 않는 방패에 새겨진 맹세의 각인.", stats: [{ k: "ward", per: 0.04 }, { k: "hp", per: 0.05 }] },
  { charId: "skiskel", name: "철갑탄 개조", title: "전장의 탄도학", glyph: "ᛏ", color: "#c8d27a", glow: "rgba(200,210,120,0.75)", lore: "총열을 개조해 더 빠르고 무겁게 쏟아붓는다.", stats: [{ k: "rate", per: 0.05 }, { k: "skill", per: 0.04 }] },
  { charId: "archer", name: "매의 눈", title: "명사수의 시야", glyph: "ᚨ", color: "#9be86a", glow: "rgba(150,232,106,0.75)", lore: "바람마저 읽어내는 사냥꾼의 눈동자.", stats: [{ k: "crit", per: 0.04 }, { k: "rate", per: 0.02 }] },
  { charId: "frost", name: "영구동토", title: "얼어붙은 시간", glyph: "ᛁ", color: "#8fe4ff", glow: "rgba(143,228,255,0.8)", lore: "결코 녹지 않는 서리가 마력의 흐름을 가속한다.", stats: [{ k: "cdr", per: 0.04 }, { k: "skill", per: 0.04 }] },
  { charId: "pyro", name: "업화", title: "지옥불의 계약", glyph: "ᚲ", color: "#ff8a3a", glow: "rgba(255,120,40,0.8)", lore: "모든 것을 태우고서야 꺼지는 업보의 불꽃.", stats: [{ k: "skill", per: 0.08 }] },
  { charId: "mechanic", name: "과부하 코어", title: "한계 돌파 회로", glyph: "ᛜ", color: "#55dcff", glow: "rgba(85,220,255,0.8)", lore: "안전장치를 해제한 동력로가 포탑을 폭주시킨다.", stats: [{ k: "cdr", per: 0.05 }, { k: "rate", per: 0.03 }] },
  { charId: "chrono", name: "시간 가속", title: "흐름을 비트는 자", glyph: "ᛃ", color: "#b5a6ff", glow: "rgba(170,150,255,0.8)", lore: "남들보다 조금 더 빨리 흐르는 시간 속에서 성장한다.", stats: [{ k: "xp", per: 0.08 }, { k: "speed", per: 0.02 }] },
  { charId: "onepunch", name: "파괴의 주먹", title: "한계를 넘은 일격", glyph: "ᚢ", color: "#ffd84a", glow: "rgba(255,216,74,0.8)", lore: "보스라 해도 예외는 없다. 단지 조금 더 단단할 뿐.", stats: [{ k: "boss", per: 0.10 }, { k: "speed", per: 0.02 }] },
  { charId: "bloodmage", name: "혈계 각성", title: "피의 군주", glyph: "ᛒ", color: "#ff4a6a", glow: "rgba(255,60,90,0.8)", lore: "흘린 피는 모두 군주의 것이 된다.", stats: [{ k: "lifesteal", per: 0.01 }, { k: "killHeal", per: 0.3 }] },
  { charId: "rift", name: "차원 공명", title: "멸망의 서약", glyph: "ᛞ", color: "#c48bff", glow: "rgba(190,120,255,0.85)", lore: "찢어진 차원의 틈에서 멸망의 공명이 울린다.", stats: [{ k: "skill", per: 0.05 }, { k: "cdr", per: 0.03 }] },
];
export const HERO_RUNE_BY_CHAR = Object.fromEntries(HERO_RUNES.map((r) => [r.charId, r])) as Record<string, HeroRuneDef>;
export function heroRuneCost(lv: number): { shards: number; gold: number } { return { shards: 5 + 5 * lv, gold: 200 * (lv + 1) }; }

// ───────────────────────── 오래 생존하기 티어 ─────────────────────────
export interface SurvTier { id: string; name: string; min: number; color: string; glow: string; reward: number; }
export const SURV_TIERS: SurvTier[] = [
  { id: "bronze", name: "브론즈", min: 0, color: "#d08a52", glow: "rgba(208,138,82,0.7)", reward: 0 },
  { id: "silver", name: "실버", min: 180, color: "#d6e0ec", glow: "rgba(214,224,236,0.7)", reward: 10 },
  { id: "gold", name: "골드", min: 360, color: "#ffd45a", glow: "rgba(255,212,90,0.75)", reward: 20 },
  { id: "platinum", name: "플래티넘", min: 600, color: "#5ef0d2", glow: "rgba(94,240,210,0.75)", reward: 35 },
  { id: "diamond", name: "다이아몬드", min: 900, color: "#7ab8ff", glow: "rgba(122,184,255,0.8)", reward: 50 },
  { id: "master", name: "마스터", min: 1200, color: "#d27bff", glow: "rgba(210,123,255,0.85)", reward: 80 },
];
export function tierOf(sec: number): number { let i = 0; SURV_TIERS.forEach((t, k) => { if (sec >= t.min) i = k; }); return i; }

export interface Progress {
  shards: number;                       // 룬 조각
  runes: Record<RuneId, number>;        // 룬 레벨
  heroRunes: Record<string, number>;    // 영웅 전용 룬 레벨
  bestSurvival: number;                 // 오래 생존하기 최고 기록(초)
  bestSurvivalWave: number;
  survivalRuns: number;
  tierClaimed: string[];                // 보상 수령한 생존 티어
  runePity: Record<string, number>;     // 장인의 기운(실패 누적 확률 보너스, %p) — 키: 공용 룬 id 또는 "hero:<charId>"
}
function emptyRunes(): Record<RuneId, number> { return { might: 0, life: 0, swift: 0, fury: 0, ward: 0, regen: 0 }; }
function defaults(): Progress { return { shards: 0, runes: emptyRunes(), heroRunes: {}, bestSurvival: 0, bestSurvivalWave: 0, survivalRuns: 0, tierClaimed: [], runePity: {} }; }

let pCache: unknown = null; // 현재 계정의 진행 데이터(서버 원본의 메모리 사본)
/** 로그인 시 서버에서 받은 진행 데이터로 채운다(로그아웃 시 null) */
export function setProgressCache(serverProgress: unknown) { pCache = serverProgress && typeof serverProgress === "object" ? JSON.parse(JSON.stringify(serverProgress)) : null; }

export function loadProgress(): Progress {
  const d = defaults();
  try {
    if (pCache) {
      const o = pCache as Partial<Progress>;
      const runes = emptyRunes();
      for (const r of RUNES) { const v = Number(o.runes?.[r.id]); runes[r.id] = Number.isFinite(v) ? Math.max(0, Math.min(RUNE_MAX, Math.floor(v))) : 0; }
      Object.assign(d, {
        shards: typeof o.shards === "number" ? Math.max(0, o.shards) : 0, runes,
        bestSurvival: typeof o.bestSurvival === "number" ? o.bestSurvival : 0,
        bestSurvivalWave: typeof o.bestSurvivalWave === "number" ? o.bestSurvivalWave : 0,
        survivalRuns: typeof o.survivalRuns === "number" ? o.survivalRuns : 0,
        heroRunes: Object.fromEntries(HERO_RUNES.map((h) => { const v = Number(o.heroRunes?.[h.charId]); return [h.charId, Number.isFinite(v) ? Math.max(0, Math.min(HERO_RUNE_MAX, Math.floor(v))) : 0]; })),
        tierClaimed: Array.isArray(o.tierClaimed) ? o.tierClaimed.filter((x) => typeof x === "string") : [],
        runePity: o.runePity && typeof o.runePity === "object"
          ? Object.fromEntries(Object.entries(o.runePity).filter(([, v]) => typeof v === "number" && v > 0).map(([k, v]) => [k, Math.min(100, v as number)]))
          : {},
      });
    }
  } catch { /* ignore */ }
  if (isAdminActive()) d.shards = Math.max(d.shards, 99_999);
  return d;
}
function writeProgress(p: Progress) {
  if (!activeUsername()) return;
  pCache = JSON.parse(JSON.stringify(p));
  queueProgress(pCache);
}
/** 룬 조각 지급(출석·임무 보상) */
export function addShards(n: number): Progress {
  const p = loadProgress(); if (n > 0) { p.shards += n; writeProgress(p); } return p;
}

// ───────────────────────── 룬 각인(확률) ─────────────────────────
// 다음 레벨로 올릴 때의 기본 성공 확률(%) — 인덱스 = 현재 레벨
export const RUNE_RATE = [100, 95, 90, 80, 70, 60, 50, 40, 30, 20];
export const HERO_RUNE_RATE = [100, 75, 55, 40, 25];
/** 실패 시 쌓이는 장인의 기운(%p): 기본 확률의 30%, 최소 3%p */
export const pityGain = (base: number) => Math.max(3, Math.round(base * 0.3));
const pityKey = (kind: "common" | "hero", id: string) => (kind === "hero" ? `hero:${id}` : id);
/** 현재 성공 확률 = 기본 + 장인의 기운(최대 100) */
export function runeChance(p: Progress, kind: "common" | "hero", id: string): { base: number; bonus: number; total: number } {
  const lv = kind === "hero" ? (p.heroRunes[id] ?? 0) : p.runes[id as RuneId];
  const base = (kind === "hero" ? HERO_RUNE_RATE : RUNE_RATE)[lv] ?? 0;
  const bonus = p.runePity?.[pityKey(kind, id)] ?? 0;
  return { base, bonus, total: Math.min(100, base + bonus) };
}

export type RuneUpgrade =
  | { ok: true; success: boolean; chance: number; level: number; pityGained: number; progress: Progress; save: SaveData }
  | { ok: false; reason: string };
// 재료는 성공·실패와 무관하게 소모. 실패해도 레벨은 내려가지 않고 장인의 기운이 쌓이며, 성공하면 기운 초기화.
function rollRune(p: Progress, s: SaveData, kind: "common" | "hero", id: string, cost: { shards: number; gold: number }, apply: () => number): RuneUpgrade {
  const ch = runeChance(p, kind, id), key = pityKey(kind, id);
  p.shards -= cost.shards;
  const success = Math.random() * 100 < ch.total;
  let gained = 0, level: number;
  if (success) { level = apply(); delete p.runePity[key]; }
  else {
    gained = Math.min(100 - ch.total, pityGain(ch.base));
    p.runePity[key] = (p.runePity[key] ?? 0) + gained;
    level = kind === "hero" ? (p.heroRunes[id] ?? 0) : p.runes[id as RuneId];
  }
  writeProgress(p);
  if (!isAdminActive()) { s.gold -= cost.gold; writeSave(s); }
  return { ok: true, success, chance: ch.total, level, pityGained: gained, progress: p, save: s };
}
export function upgradeRune(id: RuneId): RuneUpgrade {
  const p = loadProgress(), s = loadSave();
  const lv = p.runes[id];
  if (lv >= RUNE_MAX) return { ok: false, reason: "이미 최대 레벨입니다." };
  const c = runeCost(lv);
  if (p.shards < c.shards) return { ok: false, reason: "룬 조각이 부족합니다." };
  if (s.gold < c.gold) return { ok: false, reason: "골드가 부족합니다." };
  return rollRune(p, s, "common", id, c, () => (p.runes[id] = lv + 1));
}

/** 영웅 전용 룬 강화 — 보유한 영웅만 가능 */
export function upgradeHeroRune(charId: string): RuneUpgrade {
  const p = loadProgress(), s = loadSave();
  if (!HERO_RUNE_BY_CHAR[charId]) return { ok: false, reason: "전용 룬이 없는 영웅입니다." };
  if (!s.owned.includes(charId)) return { ok: false, reason: "보유한 영웅만 각인할 수 있습니다." };
  const lv = p.heroRunes[charId] ?? 0;
  if (lv >= HERO_RUNE_MAX) return { ok: false, reason: "이미 최대 레벨입니다." };
  const c = heroRuneCost(lv);
  if (p.shards < c.shards) return { ok: false, reason: "룬 조각이 부족합니다." };
  if (s.gold < c.gold) return { ok: false, reason: "골드가 부족합니다." };
  return rollRune(p, s, "hero", charId, c, () => (p.heroRunes[charId] = lv + 1));
}

/** 생존 티어 보상 수령 */
export function claimTier(id: string): Progress | null {
  const p = loadProgress(); const t = SURV_TIERS.find((x) => x.id === id);
  if (!t || t.reward <= 0 || p.tierClaimed.includes(id) || p.bestSurvival < t.min) return null;
  p.tierClaimed.push(id); p.shards += t.reward; writeProgress(p); return p;
}

/** 룬 총 효과(실수) */
export function runeTotal(p: Progress, id: RuneId): number { return p.runes[id] * RUNE_BY_ID[id].per; }
export function heroStatTotal(p: Progress, charId: string): Partial<Record<HeroStat, number>> {
  const def = HERO_RUNE_BY_CHAR[charId], lv = p.heroRunes[charId] ?? 0, out: Partial<Record<HeroStat, number>> = {};
  if (def) for (const s of def.stats) out[s.k] = s.per * lv;
  return out;
}
/** 룬 전투력(표시용) */
export function runePower(p: Progress, charId?: string): number {
  const base = RUNES.reduce((a, r) => a + p.runes[r.id] * 120, 0);
  const hero = charId ? (p.heroRunes[charId] ?? 0) * 450 : Object.values(p.heroRunes).reduce((a, v) => a + v * 450, 0);
  return base + hero;
}

/** 엔진 옵션에 룬 효과 적용(공용 룬 + 해당 영웅의 전용 룬) */
export function applyRunes(o: EngineOptions, p: Progress = loadProgress()): EngineOptions {
  const h = o.charId ? heroStatTotal(p, o.charId) : {};
  const g = (k: HeroStat) => h[k] ?? 0;
  return {
    ...o,
    damageMult: (o.damageMult ?? 1) * (1 + runeTotal(p, "might") + g("dmg")),
    maxHp: o.maxHp != null ? Math.round(o.maxHp * (1 + runeTotal(p, "life") + g("hp"))) : o.maxHp,
    moveSpeed: o.moveSpeed != null ? o.moveSpeed * (1 + runeTotal(p, "swift") + g("speed")) : o.moveSpeed,
    fireRateMult: (o.fireRateMult ?? 1) * (1 + runeTotal(p, "fury") + g("rate")),
    damageTakenMult: Math.max(0.3, 1 - runeTotal(p, "ward") - g("ward")),
    regenPerSec: runeTotal(p, "regen") + g("regen"),
    critChance: g("crit"), lifesteal: g("lifesteal"), killHeal: g("killHeal"),
    skillDmgMult: 1 + g("skill"), cooldownMult: Math.max(0.5, 1 - g("cdr")), xpMult: 1 + g("xp"), bossDmgMult: 1 + g("boss"),
  };
}

/** 한 판 결과로 얻는 룬 조각 */
export function shardsForRun(r: GameResult3D): number {
  return 1 + Math.floor(r.time / 45) + Math.floor(r.kills / 120) + (r.survival ? Math.floor(r.time / 60) + (r.chapter - 1) * 2 : 0);
}

// ───────────────────────── 랭킹 ─────────────────────────
export interface RankRecord {
  username: string; displayName: string; charId: string; charName: string;
  mode: "stage" | "survival"; score: number; time: number; kills: number; level: number; chapter: number; at: number;
}
/** 점수 = 처치×10 + 챕터(웨이브)×1000 + 레벨×50 + 생존 초 */
export function runScore(r: GameResult3D): number { return r.kills * 10 + r.chapter * 1000 + r.level * 50 + r.time; }

// 전체 유저 랭킹(서버) — 마지막으로 받은 목록을 캐시
let rankCache: RankRecord[] = [];
export function loadRanking(): RankRecord[] { return rankCache; }
/** 서버에서 최신 랭킹을 받아 캐시 갱신 */
export async function fetchRanking(): Promise<RankRecord[]> {
  try { const r = await fetch("/api/ranking", { cache: "no-store" }); const j = await r.json(); if (Array.isArray(j?.records)) rankCache = j.records as RankRecord[]; } catch { /* 오프라인: 캐시 유지 */ }
  return rankCache;
}

export type Board = "score" | "survival" | "kills";
export const BOARDS: { id: Board; label: string; unit: string }[] = [
  { id: "score", label: "최고 점수", unit: "점" },
  { id: "survival", label: "오래 생존", unit: "" },
  { id: "kills", label: "최다 처치", unit: "킬" },
];
const boardVal = (b: Board, r: RankRecord) => b === "score" ? r.score : b === "survival" ? r.time : r.kills;

/** 보드별 유저 최고 기록 1건씩, 내림차순 */
export function leaderboard(b: Board, all = loadRanking()): RankRecord[] {
  const best = new Map<string, RankRecord>();
  for (const r of all) {
    if (b === "survival" && r.mode !== "survival") continue;
    const cur = best.get(r.username);
    if (!cur || boardVal(b, r) > boardVal(b, cur) || (boardVal(b, r) === boardVal(b, cur) && r.at < cur.at)) best.set(r.username, r);
  }
  return [...best.values()].sort((a, c) => boardVal(b, c) - boardVal(b, a) || a.at - c.at);
}
export function boardValue(b: Board, r: RankRecord): number { return boardVal(b, r); }

export interface RunReward { shards: number; score: number; newBestSurvival: boolean; bestSurvival: number; rank: number | null; }

/** 게임 종료 시 1회 호출 — 랭킹 기록 + 룬 조각 지급 + 생존 최고 기록 갱신 */
export function recordRun(r: GameResult3D, who: { username: string; displayName: string }, charId: string, charName: string): RunReward {
  const score = runScore(r);
  const rec: RankRecord = { username: who.username, displayName: who.displayName, charId, charName, mode: r.survival ? "survival" : "stage", score, time: r.time, kills: r.kills, level: r.level, chapter: r.chapter, at: Date.now() };
  rankCache = [...rankCache, rec]; const all = rankCache;
  // 서버에 기록(이름은 서버가 계정 정보로 채운다)
  void fetch("/api/ranking", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
    body: JSON.stringify({ charId, charName, mode: rec.mode, score, time: r.time, kills: r.kills, level: r.level, chapter: r.chapter }) }).catch(() => { /* ignore */ });

  const p = loadProgress();
  const shards = shardsForRun(r); p.shards += shards;
  let newBestSurvival = false;
  if (r.survival) {
    p.survivalRuns++;
    if (r.time > p.bestSurvival) { p.bestSurvival = r.time; newBestSurvival = true; }
    p.bestSurvivalWave = Math.max(p.bestSurvivalWave, r.chapter);
  }
  writeProgress(p);
  const board: Board = r.survival ? "survival" : "score";
  const idx = leaderboard(board, all).findIndex((x) => x.username === who.username);
  return { shards, score, newBestSurvival, bestSurvival: p.bestSurvival, rank: idx >= 0 ? idx + 1 : null };
}
