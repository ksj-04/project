// 메타 진행: 룬 시스템 · 랭킹 · 오래 생존하기 기록 — 서버(DB) 기반(계정별 진행 + 전체 유저 랭킹)
// 진행 데이터를 바꾸는 처리(op*)는 서버가 실행한다. 클라이언트는 서버가 돌려준 값을 캐시에 넣어 보여 줄 뿐.
import { isAdminActive, type Rng, type SaveData } from "./save3d";
import type { EngineOptions, GameResult3D } from "./engine3d";
import { RS, RUNE_SKILL_LV, RUNE_SKILL_NAME as SN, runeSkillTier, type RuneSkillKey, type RuneSkillOpts } from "./runeSkills";
import { t, tl, getLang, type Lang } from "@/lib/i18n";

// ───────────────────────── 룬 ─────────────────────────
// 공용 룬 = 스택 + 스킬: 레벨마다 스탯이 쌓이고(per), 각인 Lv 4·7·10(RUNE_SKILL_LV)에서 조건부 스킬이 깨어나 강해진다.
export type RuneId = "might" | "life" | "swift" | "fury" | "ward" | "regen";
/** 룬 스킬 — tiers = 스킬 I·II·III(각인 Lv 4·7·10) 수치, text = 그 수치의 효과 설명, short = 수치만 짧게(단계 표) */
export interface RuneSkillDef { key: RuneSkillKey; name: string; tiers: readonly [number, number, number]; text: (v: number) => string; short: (v: number) => string; }
export interface RuneDef {
  id: RuneId; name: string; stat: string; glyph: string;
  per: number;               // 레벨당 증가량(스택)
  fmt: (v: number) => string; // 총 효과 표기
  color: string; glow: string; desc: string;
  skill: RuneSkillDef;
}
export const RUNE_MAX = 10;
const pct = (v: number) => `+${Math.round(v * 1000) / 10}%`;
const p0 = (v: number) => `${Math.round(v * 100)}%`;
const n0 = (v: number) => Math.round(v * 100); // 비율 → 정수 %(번역 문장의 {자리표시자}용)
// 표시 문구는 t() 로 감싼다(클라이언트는 고른 언어, 서버는 한국어 — 안내 페이지가 표시할 때 다시 번역)
export const RUNES: RuneDef[] = [
  { id: "might", name: t("힘의 룬"),   stat: t("공격력"),       glyph: "ᚦ", per: 0.04,  fmt: pct, color: "#ff5a4a", glow: "rgba(255,90,74,0.7)",  desc: t("모든 공격의 피해가 증가합니다."),
    skill: { key: "execute", name: t(SN.execute), tiers: [0.2, 0.35, 0.5], text: (v) => t("체력이 {hp}% 이하인 적에게 주는 피해 +{v}%", { hp: n0(RS.executeHp), v: n0(v) }), short: (v) => `+${p0(v)}` } },
  { id: "life",  name: t("생명의 룬"), stat: t("최대 체력"),    glyph: "ᛟ", per: 0.06,  fmt: pct, color: "#3fe08a", glow: "rgba(63,224,138,0.7)", desc: t("최대 체력이 증가합니다."),
    skill: { key: "undying", name: t(SN.undying), tiers: [0.3, 0.45, 0.6], text: (v) => t("쓰러질 피해를 받으면 판마다 1번, 체력 {v}%로 버티고 {sec}초간 무적", { v: n0(v), sec: RS.undyingInvuln }), short: (v) => t("체력 {n}%", { n: n0(v) }) } },
  { id: "swift", name: t("신속의 룬"), stat: t("이동 속도"),    glyph: "ᚱ", per: 0.025, fmt: pct, color: "#5ad7ff", glow: "rgba(90,215,255,0.7)", desc: t("이동 속도가 빨라집니다."),
    skill: { key: "desperate", name: t(SN.desperate), tiers: [0.2, 0.3, 0.4], text: (v) => t("내 체력이 {hp}% 이하일 때 이동 속도 +{v}%", { hp: n0(RS.desperateHp), v: n0(v) }), short: (v) => `+${p0(v)}` } },
  { id: "fury",  name: t("광폭의 룬"), stat: t("공격 속도"),    glyph: "ᛉ", per: 0.03,  fmt: pct, color: "#ffb02e", glow: "rgba(255,176,46,0.7)", desc: t("공격 속도가 빨라집니다."),
    skill: { key: "frenzy", name: t(SN.frenzy), tiers: [5, 8, 10], text: (v) => t("적을 처치할 때마다 공격 속도 +{per}% 중첩 (최대 {n}중첩 = +{total}% · 마지막 처치 후 {dur}초 유지)", { per: n0(RS.frenzyPer), n: v, total: n0(v * RS.frenzyPer), dur: RS.frenzyDur }), short: (v) => t("{n}중첩", { n: v }) } },
  { id: "ward",  name: t("수호의 룬"), stat: t("받는 피해"),    glyph: "ᛞ", per: 0.025, fmt: (v) => `-${Math.round(v * 1000) / 10}%`, color: "#b48cff", glow: "rgba(180,140,255,0.7)", desc: t("적에게 받는 피해가 감소합니다."),
    skill: { key: "aegis", name: t(SN.aegis), tiers: [15, 11, 8], text: (v) => t("{n}초마다 피해를 한 번 완전히 막아 내는 결계가 생깁니다", { n: v }), short: (v) => t("{n}초", { n: v }) } },
  { id: "regen", name: t("재생의 룬"), stat: t("초당 회복"),    glyph: "ᛚ", per: 0.4,   fmt: (v) => `+${Math.round(v * 10) / 10}/s`, color: "#ff6fb0", glow: "rgba(255,111,176,0.7)", desc: t("매 초 체력이 자연 회복됩니다."),
    skill: { key: "firstAid", name: t(SN.firstAid), tiers: [0.2, 0.3, 0.4], text: (v) => t("체력이 {hp}% 이하로 떨어지면 최대 체력의 {v}%를 즉시 회복 (재사용 {cd}초)", { hp: n0(RS.firstAidHp), v: n0(v), cd: RS.firstAidCd }), short: (v) => t("{n}% 회복", { n: n0(v) }) } },
];
export const RUNE_BY_ID = Object.fromEntries(RUNES.map((r) => [r.id, r])) as Record<RuneId, RuneDef>;
/** 스킬 키 → 룬(엔진 HUD·빌드 화면에서 이름·색을 찾을 때) */
export const RUNE_BY_SKILL = Object.fromEntries(RUNES.map((r) => [r.skill.key, r])) as Record<RuneSkillKey, RuneDef>;
export { RUNE_SKILL_LV, runeSkillTier };
/** 각인 레벨에서의 스킬 수치(잠겨 있으면 0) */
export function runeSkillValue(id: RuneId, lv: number): number {
  const t = runeSkillTier(lv);
  return t ? RUNE_BY_ID[id].skill.tiers[t - 1] : 0;
}
/** 진행 데이터 → 엔진에 넘길 룬 스킬(깨어난 것만) */
export function runeSkillOpts(p: Progress): RuneSkillOpts {
  const out: RuneSkillOpts = {};
  for (const r of RUNES) { const v = runeSkillValue(r.id, p.runes[r.id]); if (v) out[r.skill.key] = v; }
  return out;
}

/** 현재 레벨 → 다음 레벨 강화 비용 */
export function runeCost(lv: number): { shards: number; gold: number } {
  return { shards: 2 + 2 * lv, gold: 50 * (lv + 1) + 20 * lv * lv };
}

// ───────────────────────── 영웅 전용 룬 ─────────────────────────
export type HeroStat = "dmg" | "hp" | "speed" | "rate" | "ward" | "regen" | "crit" | "lifesteal" | "killHeal" | "skill" | "cdr" | "xp" | "boss";
export const HERO_STAT: Record<HeroStat, { label: string; fmt: (v: number) => string }> = {
  dmg: { label: t("공격력"), fmt: pct }, hp: { label: t("최대 체력"), fmt: pct }, speed: { label: t("이동 속도"), fmt: pct }, rate: { label: t("공격 속도"), fmt: pct },
  ward: { label: t("받는 피해"), fmt: (v) => `-${Math.round(v * 1000) / 10}%` }, regen: { label: t("초당 회복"), fmt: (v) => `+${Math.round(v * 10) / 10}/s` },
  crit: { label: t("치명타 확률"), fmt: pct }, lifesteal: { label: t("피해 흡혈"), fmt: pct }, killHeal: { label: t("처치 시 회복"), fmt: (v) => `+${Math.round(v * 10) / 10} HP` },
  skill: { label: t("스킬 피해"), fmt: pct }, cdr: { label: t("스킬 쿨타임"), fmt: (v) => `-${Math.round(v * 1000) / 10}%` }, xp: { label: t("경험치 획득"), fmt: pct },
  boss: { label: t("보스 피해"), fmt: pct },
};
export interface HeroRuneDef { charId: string; name: string; title: string; glyph: string; color: string; glow: string; lore: string; stats: { k: HeroStat; per: number }[]; }
export const HERO_RUNE_MAX = 5;
export const HERO_RUNES: HeroRuneDef[] = [
  { charId: "knight", name: t("불굴의 성벽"), title: t("수호기사의 맹세"), glyph: "ᛉ", color: "#9fc4ff", glow: "rgba(140,190,255,0.75)", lore: t("무너지지 않는 방패에 새겨진 맹세의 각인."), stats: [{ k: "ward", per: 0.04 }, { k: "hp", per: 0.05 }] },
  { charId: "skiskel", name: t("철갑탄 개조"), title: t("전장의 탄도학"), glyph: "ᛏ", color: "#c8d27a", glow: "rgba(200,210,120,0.75)", lore: t("총열을 개조해 더 빠르고 무겁게 쏟아붓는다."), stats: [{ k: "rate", per: 0.05 }, { k: "skill", per: 0.04 }] },
  { charId: "archer", name: t("매의 눈"), title: t("명사수의 시야"), glyph: "ᚨ", color: "#9be86a", glow: "rgba(150,232,106,0.75)", lore: t("바람마저 읽어내는 사냥꾼의 눈동자."), stats: [{ k: "crit", per: 0.04 }, { k: "rate", per: 0.02 }] },
  { charId: "frost", name: t("영구동토"), title: t("얼어붙은 시간"), glyph: "ᛁ", color: "#8fe4ff", glow: "rgba(143,228,255,0.8)", lore: t("결코 녹지 않는 서리가 마력의 흐름을 가속한다."), stats: [{ k: "cdr", per: 0.04 }, { k: "skill", per: 0.04 }] },
  { charId: "pyro", name: t("업화"), title: t("지옥불의 계약"), glyph: "ᚲ", color: "#ff8a3a", glow: "rgba(255,120,40,0.8)", lore: t("모든 것을 태우고서야 꺼지는 업보의 불꽃."), stats: [{ k: "skill", per: 0.08 }] },
  { charId: "mechanic", name: t("과부하 코어"), title: t("한계 돌파 회로"), glyph: "ᛜ", color: "#55dcff", glow: "rgba(85,220,255,0.8)", lore: t("안전장치를 해제한 동력로가 포탑을 폭주시킨다."), stats: [{ k: "cdr", per: 0.05 }, { k: "rate", per: 0.03 }] },
  { charId: "chrono", name: t("시간 가속"), title: t("흐름을 비트는 자"), glyph: "ᛃ", color: "#b5a6ff", glow: "rgba(170,150,255,0.8)", lore: t("남들보다 조금 더 빨리 흐르는 시간 속에서 성장한다."), stats: [{ k: "xp", per: 0.08 }, { k: "speed", per: 0.02 }] },
  { charId: "onepunch", name: t("파괴의 주먹"), title: t("한계를 넘은 일격"), glyph: "ᚢ", color: "#ffd84a", glow: "rgba(255,216,74,0.8)", lore: t("보스라 해도 예외는 없다. 단지 조금 더 단단할 뿐."), stats: [{ k: "boss", per: 0.10 }, { k: "speed", per: 0.02 }] },
  { charId: "bloodmage", name: t("혈계 각성"), title: t("피의 군주"), glyph: "ᛒ", color: "#ff4a6a", glow: "rgba(255,60,90,0.8)", lore: t("흘린 피는 모두 군주의 것이 된다."), stats: [{ k: "lifesteal", per: 0.01 }, { k: "killHeal", per: 0.3 }] },
  { charId: "rift", name: t("차원 공명"), title: t("멸망의 서약"), glyph: "ᛞ", color: "#c48bff", glow: "rgba(190,120,255,0.85)", lore: t("찢어진 차원의 틈에서 멸망의 공명이 울린다."), stats: [{ k: "skill", per: 0.05 }, { k: "cdr", per: 0.03 }] },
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
// "골드" 티어는 용어집의 재화 "골드"(중국어 金币)와 뜻이 달라 사전 대신 여기서 번역한다(중국어 黄金)
const GOLD_TIER: Record<Lang, string> = { ko: "골드", en: "Gold", zh: "黄金", ja: "ゴールド", ar: "ذهبي" };
/** 생존 티어 표시 이름 — name 은 한국어 원문 그대로 두고 표시할 때 이걸 쓴다(안내 페이지는 lang 을 넘긴다) */
export function survTierName(tier: SurvTier, lang: Lang = getLang()): string { return tier.id === "gold" ? GOLD_TIER[lang] : tl(lang, tier.name); }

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

/** 저장된(또는 손상된) 진행 데이터 → 규칙에 맞게 정리된 새 사본(관리자면 룬 조각 넉넉히) */
export function normalizeProgress(raw: unknown, admin: boolean): Progress {
  const d = defaults();
  try {
    if (raw && typeof raw === "object") {
      const o = raw as Partial<Progress>;
      const runes = emptyRunes();
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
      for (const r of RUNES) { const v = Number(o.runes?.[r.id]); runes[r.id] = Number.isFinite(v) ? Math.max(0, Math.min(RUNE_MAX, Math.floor(v))) : 0; }
      Object.assign(d, {
        shards: n(o.shards), runes,
        bestSurvival: n(o.bestSurvival),
        bestSurvivalWave: n(o.bestSurvivalWave),
        survivalRuns: n(o.survivalRuns),
        heroRunes: Object.fromEntries(HERO_RUNES.map((h) => { const v = Number(o.heroRunes?.[h.charId]); return [h.charId, Number.isFinite(v) ? Math.max(0, Math.min(HERO_RUNE_MAX, Math.floor(v))) : 0]; })),
        tierClaimed: Array.isArray(o.tierClaimed) ? [...new Set(o.tierClaimed.filter((x) => typeof x === "string"))] : [],
        runePity: o.runePity && typeof o.runePity === "object"
          ? Object.fromEntries(Object.entries(o.runePity).filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0).map(([k, v]) => [k, Math.min(100, v as number)]))
          : {},
      });
    }
  } catch { /* ignore */ }
  if (admin) d.shards = Math.max(d.shards, 99_999);
  return d;
}

let pCache: unknown = null; // 현재 계정의 진행 데이터(서버 원본의 메모리 사본)
/** 서버에서 받은 진행 데이터로 채운다(로그아웃 시 null) */
export function setProgressCache(serverProgress: unknown) { pCache = serverProgress && typeof serverProgress === "object" ? JSON.parse(JSON.stringify(serverProgress)) : null; }
/** 화면 표시용 진행 데이터(사본) */
export function loadProgress(): Progress { return normalizeProgress(pCache, isAdminActive()); }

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

/** 룬 각인 결과(성공 여부와 무관하게 재료 소모) */
export type RuneRoll = { ok: true; success: boolean; chance: number; level: number; pityGained: number } | { ok: false; reason: string };
// 재료는 성공·실패와 무관하게 소모. 실패해도 레벨은 내려가지 않고 장인의 기운이 쌓이며, 성공하면 기운 초기화.
function rollRune(p: Progress, s: SaveData, kind: "common" | "hero", id: string, cost: { shards: number; gold: number }, admin: boolean, rng: Rng, apply: () => number): RuneRoll {
  const ch = runeChance(p, kind, id), key = pityKey(kind, id);
  p.shards -= cost.shards;
  const success = rng() * 100 < ch.total;
  let gained = 0, level: number;
  if (success) { level = apply(); delete p.runePity[key]; }
  else {
    gained = Math.min(100 - ch.total, pityGain(ch.base));
    p.runePity[key] = (p.runePity[key] ?? 0) + gained;
    level = kind === "hero" ? (p.heroRunes[id] ?? 0) : p.runes[id as RuneId];
  }
  if (!admin) s.gold -= cost.gold;
  return { ok: true, success, chance: ch.total, level, pityGained: gained };
}
/** 공용 룬 각인 — p·s 를 직접 바꾼다 */
export function opUpgradeRune(p: Progress, s: SaveData, id: RuneId, admin: boolean, rng: Rng): RuneRoll {
  if (!RUNE_BY_ID[id]) return { ok: false, reason: "알 수 없는 룬입니다." };
  const lv = p.runes[id];
  if (lv >= RUNE_MAX) return { ok: false, reason: "이미 최대 레벨입니다." };
  const c = runeCost(lv);
  if (p.shards < c.shards) return { ok: false, reason: "룬 조각이 부족합니다." };
  if (!admin && s.gold < c.gold) return { ok: false, reason: "골드가 부족합니다." };
  return rollRune(p, s, "common", id, c, admin, rng, () => (p.runes[id] = lv + 1));
}

/** 영웅 전용 룬 각인 — 보유한 영웅만 가능 */
export function opUpgradeHeroRune(p: Progress, s: SaveData, charId: string, admin: boolean, rng: Rng): RuneRoll {
  if (!HERO_RUNE_BY_CHAR[charId]) return { ok: false, reason: "전용 룬이 없는 영웅입니다." };
  if (!s.owned.includes(charId)) return { ok: false, reason: "보유한 영웅만 각인할 수 있습니다." };
  const lv = p.heroRunes[charId] ?? 0;
  if (lv >= HERO_RUNE_MAX) return { ok: false, reason: "이미 최대 레벨입니다." };
  const c = heroRuneCost(lv);
  if (p.shards < c.shards) return { ok: false, reason: "룬 조각이 부족합니다." };
  if (!admin && s.gold < c.gold) return { ok: false, reason: "골드가 부족합니다." };
  return rollRune(p, s, "hero", charId, c, admin, rng, () => (p.heroRunes[charId] = lv + 1));
}

/** 생존 티어 보상 수령 */
export function opClaimTier(p: Progress, id: string): boolean {
  const t = SURV_TIERS.find((x) => x.id === id);
  if (!t || t.reward <= 0 || p.tierClaimed.includes(id) || p.bestSurvival < t.min) return false;
  p.tierClaimed.push(id); p.shards += t.reward; return true;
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

/** 엔진 옵션에 룬 효과 적용(공용 룬 스탯·스킬 + 해당 영웅의 전용 룬) */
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
    runeSkills: runeSkillOpts(p),
  };
}

/** 한 판 결과로 얻는 룬 조각 */
export function shardsForRun(r: GameResult3D): number {
  return 1 + Math.floor(r.time / 45) + Math.floor(r.kills / 120) + (r.survival ? Math.floor(r.time / 60) + (r.chapter - 1) * 2 : 0);
}

// ───────────────────────── 랭킹 ─────────────────────────
export interface RankRecord {
  username: string; displayName: string; charId: string; charName: string;
  mode: "stage" | "survival" | "challenge"; score: number; time: number; kills: number; level: number; chapter: number; at: number;
  week?: string | null; // 주간 도전 기록이면 그 주의 키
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

export type Board = "score" | "survival" | "kills" | "challenge";
export const BOARDS: { id: Board; label: string }[] = [
  { id: "score", label: t("최고 점수") },
  { id: "survival", label: t("오래 생존") },
  { id: "kills", label: t("최다 처치") },
  { id: "challenge", label: t("주간 도전") },
];
const boardVal = (b: Board, r: RankRecord) => b === "score" ? r.score : b === "survival" || b === "challenge" ? r.time : r.kills;

/** 랭킹 기간 — all: 전체, week: since(이번 주 월요일 0시, 한국) 이후 기록만 */
export interface BoardFilter { since?: number; week?: string }
/**
 * 보드별 유저 최고 기록 1건씩, 내림차순(같으면 먼저 세운 기록이 위).
 * 주간 도전 기록(조건이 다른 판)은 일반 보드에서 빠지고, challenge 보드는 filter.week 주의 도전 기록만.
 */
export function leaderboard(b: Board, all = loadRanking(), filter: BoardFilter = {}): RankRecord[] {
  const best = new Map<string, RankRecord>();
  for (const r of all) {
    if (b === "challenge") { if (r.mode !== "challenge" || (filter.week && r.week !== filter.week)) continue; }
    else if (r.mode === "challenge" || (b === "survival" && r.mode !== "survival")) continue;
    if (filter.since != null && r.at < filter.since) continue;
    const cur = best.get(r.username);
    if (!cur || boardVal(b, r) > boardVal(b, cur) || (boardVal(b, r) === boardVal(b, cur) && r.at < cur.at)) best.set(r.username, r);
  }
  return [...best.values()].sort((a, c) => boardVal(b, c) - boardVal(b, a) || a.at - c.at);
}
export function boardValue(b: Board, r: RankRecord): number { return boardVal(b, r); }

export interface RunReward { shards: number; score: number; newBestSurvival: boolean; bestSurvival: number; rank: number | null; }

/**
 * 한 판 결과(서버가 검증·보정한 값)로 룬 조각 지급 + 생존 최고 기록 갱신 — p 를 직접 바꾼다. 랭킹 순위는 서버가 채운다.
 * countBest=false(주간 도전): 조건이 다른 판이라 오래 생존하기 개인 최고 기록·티어에는 넣지 않는다.
 */
export function opRunProgress(p: Progress, r: GameResult3D, countBest = true): Omit<RunReward, "rank"> {
  const score = runScore(r);
  const shards = shardsForRun(r); p.shards += shards;
  let newBestSurvival = false;
  if (r.survival && countBest) {
    p.survivalRuns++;
    if (r.time > p.bestSurvival) { p.bestSurvival = r.time; newBestSurvival = true; }
    p.bestSurvivalWave = Math.max(p.bestSurvivalWave, r.chapter);
  }
  return { shards, score, newBestSurvival, bestSurvival: p.bestSurvival };
}
