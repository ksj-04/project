import type { EngineOptions, WeaponType } from "./engine3d";

// ---------------------------------------------------------------------------
// 데이터 기반 콘텐츠
// - CharacterData: 캐릭터별 기본 스탯 / 시작 무기 / 등급 / 고유 능력
// - 가챠(인형뽑기)로 사본을 모아 해금하고, 사본+골드로 업그레이드하는 성장 구조
// ---------------------------------------------------------------------------

export type Grade = "common" | "epic" | "legendary" | "mythic";

export interface CharStats { maxHp: number; moveSpeed: number; damageMult: number; fireRateMult: number; }

export interface CharacterData {
  id: string; name: string; icon: string; desc: string;
  grade: Grade; color: number;
  startWeapon: WeaponType; stats: CharStats;
  abilityName: string; ability: string; jumps?: number;
}

// 등급 메타 (색/라벨/해금에 필요한 사본 수)
export interface GradeMeta { label: string; color: string; ring: string; copiesToUnlock: number; }
export const GRADE_META: Record<Grade, GradeMeta> = {
  common:    { label: "일반",   color: "#e5e7eb", ring: "#9ca3af", copiesToUnlock: 100 },
  epic:      { label: "에픽",   color: "#b388ff", ring: "#7c3aed", copiesToUnlock: 800 },
  legendary: { label: "레전드", color: "#ffd84d", ring: "#f59e0b", copiesToUnlock: 4000 },
  mythic:    { label: "신화",   color: "#ff5a5a", ring: "#dc2626", copiesToUnlock: 50000 },
};

export const CHARACTERS: CharacterData[] = [
  // ───────── 일반 (6) ─────────
  { id: "knight", name: "수습 기사", icon: "🛡️", desc: "방어력 최대의 입문 탱커", grade: "common", color: 0x9fb3c8,
    startWeapon: "melee", stats: { maxHp: 170, moveSpeed: 7.2, damageMult: 1.05, fireRateMult: 1 },
    abilityName: "수호 강타", ability: "knight" },
  { id: "skiskel", name: "군인", icon: "🪖", desc: "소총 사격·수류탄 투척 특화", grade: "common", color: 0x6f7a52,
    startWeapon: "bolt", stats: { maxHp: 120, moveSpeed: 8, damageMult: 1.1, fireRateMult: 1.15 },
    abilityName: "수류탄 투척", ability: "skiskel" },
  { id: "archer", name: "견습 궁수", icon: "🏹", desc: "사거리·연사 특화", grade: "common", color: 0x8fc46a,
    startWeapon: "spread", stats: { maxHp: 90, moveSpeed: 8.4, damageMult: 1, fireRateMult: 1.3 },
    abilityName: "연속 사격", ability: "archer" },
  { id: "herb", name: "약초꾼", icon: "🌿", desc: "회복·수집 특화", grade: "common", color: 0x6fae55,
    startWeapon: "bolt", stats: { maxHp: 110, moveSpeed: 7.6, damageMult: 1, fireRateMult: 1.05 },
    abilityName: "약초 치유", ability: "herb" },
  { id: "spirit", name: "정령술사", icon: "🔮", desc: "회전 정령 방어·지원", grade: "common", color: 0x7fd0ff,
    startWeapon: "orbit", stats: { maxHp: 95, moveSpeed: 7.8, damageMult: 1.05, fireRateMult: 1 },
    abilityName: "수호 정령", ability: "spirit" },
  { id: "miner", name: "광부", icon: "⛏️", desc: "경험치·골드 획득 특화", grade: "common", color: 0xc79a53,
    startWeapon: "bolt", stats: { maxHp: 100, moveSpeed: 8, damageMult: 1, fireRateMult: 1.05 },
    abilityName: "노다지", ability: "miner" },

  // ───────── 에픽 (6) ─────────
  { id: "assassin", name: "그림자 암살자", icon: "🥷", desc: "치명타·회피 특화", grade: "epic", color: 0x2b2d3a,
    startWeapon: "bolt", stats: { maxHp: 82, moveSpeed: 10.5, damageMult: 1.3, fireRateMult: 1.25 },
    abilityName: "그림자 베기", ability: "assassin" },
  { id: "frost", name: "빙설의 소환사", icon: "❄️", desc: "빙결·광역 제어", grade: "epic", color: 0x8fd4ff,
    startWeapon: "orbit", stats: { maxHp: 88, moveSpeed: 8, damageMult: 1.2, fireRateMult: 1.05 },
    abilityName: "빙결 연쇄", ability: "frost" },
  { id: "paladin", name: "성기사", icon: "✨", desc: "보호막·신성 폭발", grade: "epic", color: 0xffe6a3,
    startWeapon: "melee", stats: { maxHp: 150, moveSpeed: 7.4, damageMult: 1.15, fireRateMult: 0.95 },
    abilityName: "신성 보호막", ability: "paladin" },
  { id: "plague", name: "역병 의사", icon: "🧪", desc: "독 장판·전염", grade: "epic", color: 0x7bb661,
    startWeapon: "laser", stats: { maxHp: 95, moveSpeed: 8, damageMult: 1.2, fireRateMult: 1.05 },
    abilityName: "역병 전염", ability: "plague" },
  { id: "pyro", name: "화염술사", icon: "🔥", desc: "메테오·화염진", grade: "epic", color: 0xff7a2a,
    startWeapon: "flame", stats: { maxHp: 92, moveSpeed: 8, damageMult: 1.25, fireRateMult: 1.05 },
    abilityName: "작열 강림", ability: "pyro" },
  { id: "brawler", name: "격투가", icon: "🥊", desc: "저체력일수록 폭발적", grade: "epic", color: 0xe0773a,
    startWeapon: "melee", stats: { maxHp: 120, moveSpeed: 8.6, damageMult: 1.15, fireRateMult: 1.1 },
    abilityName: "배수진", ability: "brawler" },

  // ───────── 레전드 (4) ─────────
  { id: "mechanic", name: "기계공학자", icon: "🤖", desc: "자율 전투 포탑 2기", grade: "legendary", color: 0x8a94a0,
    startWeapon: "spread", stats: { maxHp: 120, moveSpeed: 7.6, damageMult: 1.2, fireRateMult: 1.05 },
    abilityName: "자동 포탑", ability: "mechanic" },
  { id: "chrono", name: "시공의 방랑자", icon: "⏳", desc: "시간 정지·획득 2배", grade: "legendary", color: 0x9b8cff,
    startWeapon: "orbit", stats: { maxHp: 100, moveSpeed: 8.4, damageMult: 1.2, fireRateMult: 1.1 },
    abilityName: "시간 정지", ability: "chrono" },
  { id: "onepunch", name: "원펀맨", icon: "👊", desc: "한 방으로 날려버리는 격투", grade: "legendary", color: 0xf2c84b,
    startWeapon: "melee", stats: { maxHp: 140, moveSpeed: 8.2, damageMult: 1.4, fireRateMult: 1 },
    abilityName: "진지한 한 방", ability: "onepunch" },
  { id: "bloodmage", name: "혈마법사", icon: "🩸", desc: "흡혈·처치 누적 성장", grade: "legendary", color: 0x6b2b3a,
    startWeapon: "orbit", stats: { maxHp: 110, moveSpeed: 8.4, damageMult: 1.25, fireRateMult: 1.1 },
    abilityName: "피의 각인", ability: "bloodmage" },

  // ───────── 신화 (2) ─────────
  { id: "void", name: "종말의 현신", icon: "🕳️", desc: "차원 균열·블랙홀", grade: "mythic", color: 0x9b6bff,
    startWeapon: "laser", stats: { maxHp: 130, moveSpeed: 8.4, damageMult: 1.4, fireRateMult: 1.15 },
    abilityName: "블랙홀", ability: "void" },
  { id: "rift", name: "차원파쇄자 : 아포칼립스", icon: "🗡️", desc: "시공간 균열을 쌓아 한 번에 파쇄하고, 차원 붕괴로 전장을 소멸시키는 멸망의 기사", grade: "mythic", color: 0xb06bff,
    startWeapon: "melee", stats: { maxHp: 150, moveSpeed: 8.6, damageMult: 1.45, fireRateMult: 1.1 },
    abilityName: "시공간 균열 / 차원 붕괴", ability: "rift" },
];

export function getCharacter(id: string): CharacterData {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

// 기본 보유 캐릭터 (수습 기사는 바로 사용 가능)
export const STARTER_ID = CHARACTERS[0].id;

// ───────── 가챠(인형뽑기) ─────────
export const PULL_COST_SINGLE = 10;   // 1장 = 10 골드
export const PULL_COST_TEN = 90;      // 10장 = 90 골드
// 등급별 뽑기 확률
export const GACHA_RATES: Record<Grade, number> = { common: 0.70, epic: 0.22, legendary: 0.075, mythic: 0.005 };
// 누적 뽑기 횟수 보상(지정 선택권) 마일스톤
export const PULL_MILESTONES = [300, 500, 1000, 1500, 2000];

export function rollGachaGrade(): Grade {
  const r = Math.random();
  let acc = 0;
  for (const g of ["mythic", "legendary", "epic", "common"] as Grade[]) {
    acc += GACHA_RATES[g];
    if (r < acc) return g;
  }
  return "common";
}
export function rollGachaChar(): CharacterData {
  const grade = rollGachaGrade();
  const pool = CHARACTERS.filter((c) => c.grade === grade);
  const list = pool.length ? pool : CHARACTERS;
  return list[Math.floor(Math.random() * list.length)];
}

// ───────── 캐릭터 업그레이드 (사본 + 골드) ─────────
export const CHAR_MAX_LEVEL = 10;
// 레벨업 비용: 등급·레벨 비례
export function upgradeCopyCost(grade: Grade, level: number): number {
  const base = grade === "mythic" ? 20 : grade === "legendary" ? 12 : grade === "epic" ? 6 : 3;
  return base * level;
}
export function upgradeGoldCost(grade: Grade, level: number): number {
  const base = grade === "mythic" ? 400 : grade === "legendary" ? 250 : grade === "epic" ? 120 : 60;
  return base * level;
}
// 레벨당 성장 (level 1 = 기본)
export function charLevelBonus(level: number) {
  const n = Math.max(0, level - 1);
  return { dmgMult: 1 + n * 0.08, hpMult: 1 + n * 0.06 };
}

// 스테이지(맵) 선택 — theme는 engine의 THEMES 인덱스, startChapter로 난이도 상승
export interface StageData { id: string; name: string; icon: string; desc: string; theme: number; startChapter: number; difficulty: 1 | 2 | 3 | 4; }
export const STAGES: StageData[] = [
  { id: "plain", name: "초원 평원", icon: "🌿", desc: "완만한 언덕의 입문 스테이지", theme: 0, startChapter: 1, difficulty: 1 },
  { id: "desert", name: "황금 사막", icon: "🏜️", desc: "선인장이 솟은 모래 벌판", theme: 1, startChapter: 2, difficulty: 1 },
  { id: "snow", name: "설원 빙하", icon: "❄️", desc: "얼음 기둥이 늘어선 혹한지", theme: 2, startChapter: 3, difficulty: 2 },
  { id: "swamp", name: "독기 늪지", icon: "🍄", desc: "독버섯이 자라는 음습한 늪", theme: 4, startChapter: 4, difficulty: 2 },
  { id: "crystal", name: "수정 동굴", icon: "💎", desc: "빛나는 수정이 솟은 지하 동굴", theme: 5, startChapter: 5, difficulty: 3 },
  { id: "deadwood", name: "고목의 숲", icon: "🌲", desc: "말라죽은 나무가 늘어선 숲", theme: 6, startChapter: 6, difficulty: 3 },
  { id: "badland", name: "메마른 황야", icon: "⛰️", desc: "바위투성이 황무지", theme: 7, startChapter: 7, difficulty: 4 },
  { id: "lava", name: "용암 지옥", icon: "🌋", desc: "작열하는 마그마의 최종 전장", theme: 3, startChapter: 8, difficulty: 4 },
];

// 캐릭터 + 레벨 → 엔진 옵션(최종 플레이어 스탯)
export function buildEngineOptions(char: CharacterData, level: number): EngineOptions {
  const b = charLevelBonus(level);
  return {
    maxHp: Math.round(char.stats.maxHp * b.hpMult),
    moveSpeed: char.stats.moveSpeed,
    damageMult: char.stats.damageMult * b.dmgMult,
    fireRateMult: char.stats.fireRateMult,
    pickupRange: 4.5,
    startWeapon: char.startWeapon,
    color: char.color,
    maxJumps: char.jumps ?? 1,
    ability: char.ability,
    charId: char.id,
  };
}
