import type { EngineOptions, WeaponType } from "./engine3d";
import { t } from "@/lib/i18n";

// ---------------------------------------------------------------------------
// 데이터 기반 콘텐츠
// - CharacterData: 캐릭터별 기본 스탯 / 시작 무기 / 등급 / 고유 능력
// - 가챠(인형뽑기)로 사본을 모아 해금하고, 사본+골드로 업그레이드하는 성장 구조
// 이름·설명·등급 라벨은 표시 전용이라 t() 로 감싼다(서버에서는 항상 한국어 — 랭킹 DB 의 char_name 등은 한국어로 저장).
// 로직(비교·키)은 id 만 쓴다.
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
  // 해금 사본 수 — 주당 소환 ≈80회(출석·임무 수입) 기준: 일반 ≈4일, 에픽 ≈2주, 레전드(특정) ≈3주, 신화 ≈천장 2회
  common:    { label: t("일반"),   color: "#e5e7eb", ring: "#9ca3af", copiesToUnlock: 10 },
  epic:      { label: t("에픽"),   color: "#b388ff", ring: "#7c3aed", copiesToUnlock: 15 },
  legendary: { label: t("레전드"), color: "#ffd84d", ring: "#f59e0b", copiesToUnlock: 5 },
  mythic:    { label: t("신화"),   color: "#ff5a5a", ring: "#dc2626", copiesToUnlock: 2 },
};

export const CHARACTERS: CharacterData[] = [
  // ───────── 일반 (3) ─────────
  { id: "knight", name: t("수습 기사"), icon: "🛡️", desc: t("방어력 최대의 입문 탱커"), grade: "common", color: 0x9fb3c8,
    startWeapon: "melee", stats: { maxHp: 170, moveSpeed: 7.2, damageMult: 1.05, fireRateMult: 1 },
    abilityName: t("수호 강타"), ability: "knight" },
  { id: "skiskel", name: t("군인"), icon: "🪖", desc: t("소총 사격·수류탄 투척 특화"), grade: "common", color: 0x6f7a52,
    startWeapon: "bolt", stats: { maxHp: 120, moveSpeed: 8, damageMult: 1.1, fireRateMult: 1.15 },
    abilityName: t("수류탄 투척"), ability: "skiskel" },
  { id: "archer", name: t("견습 궁수"), icon: "🏹", desc: t("사거리·연사 특화"), grade: "common", color: 0x8fc46a,
    startWeapon: "spread", stats: { maxHp: 90, moveSpeed: 8.4, damageMult: 1, fireRateMult: 1.3 },
    abilityName: t("연속 사격"), ability: "archer" },

  // ───────── 에픽 (2) ─────────
  { id: "frost", name: t("빙설의 소환사"), icon: "❄️", desc: t("빙결·광역 제어"), grade: "epic", color: 0x8fd4ff,
    startWeapon: "orbit", stats: { maxHp: 88, moveSpeed: 8, damageMult: 1.2, fireRateMult: 1.05 },
    abilityName: t("빙결 연쇄"), ability: "frost" },
  { id: "pyro", name: t("화염술사"), icon: "🔥", desc: t("메테오·화염진"), grade: "epic", color: 0xff7a2a,
    startWeapon: "flame", stats: { maxHp: 92, moveSpeed: 8, damageMult: 1.25, fireRateMult: 1.05 },
    abilityName: t("작열 강림"), ability: "pyro" },

  // ───────── 레전드 (4) ─────────
  { id: "mechanic", name: t("기계공학자"), icon: "🤖", desc: t("자율 전투 포탑 2기"), grade: "legendary", color: 0x8a94a0,
    startWeapon: "spread", stats: { maxHp: 120, moveSpeed: 7.6, damageMult: 1.2, fireRateMult: 1.05 },
    abilityName: t("자동 포탑"), ability: "mechanic" },
  { id: "chrono", name: t("시공의 방랑자"), icon: "⏳", desc: t("시간 정지·획득 2배"), grade: "legendary", color: 0x9b8cff,
    startWeapon: "orbit", stats: { maxHp: 100, moveSpeed: 8.4, damageMult: 1.2, fireRateMult: 1.1 },
    abilityName: t("시간 정지"), ability: "chrono" },
  { id: "onepunch", name: t("일격의 지배자"), icon: "👊", desc: t("불꽃 건틀릿 일격으로 적을 날려버리는 격투가"), grade: "legendary", color: 0xf2c84b,
    startWeapon: "melee", stats: { maxHp: 140, moveSpeed: 8.2, damageMult: 1.4, fireRateMult: 1 },
    abilityName: t("지배의 일격"), ability: "onepunch" },
  { id: "bloodmage", name: t("혈마법사"), icon: "🩸", desc: t("흡혈·처치 누적 성장"), grade: "legendary", color: 0x6b2b3a,
    startWeapon: "orbit", stats: { maxHp: 110, moveSpeed: 8.4, damageMult: 1.25, fireRateMult: 1.1 },
    abilityName: t("피의 각인"), ability: "bloodmage" },

  // ───────── 신화 (1) ─────────
  { id: "rift", name: t("차원파쇄자 : 아포칼립스"), icon: "🗡️", desc: t("시공간 균열을 쌓아 한 번에 파쇄하고, 차원 붕괴로 전장을 소멸시키는 멸망의 기사"), grade: "mythic", color: 0xb06bff,
    startWeapon: "melee", stats: { maxHp: 150, moveSpeed: 8.6, damageMult: 1.45, fireRateMult: 1.1 },
    abilityName: t("시공간 균열 / 차원 붕괴"), ability: "rift" },
];

export function getCharacter(id: string): CharacterData {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

// 캐릭터 엠블럼 카드 이미지(카드+이름 명판, 168x260) — CHARACTERS 순서 = cemb-0~9
export function charEmblem(id: string): string {
  return `/ui/cemb-${Math.max(0, CHARACTERS.findIndex((c) => c.id === id))}.webp`;
}

// 기본 보유 캐릭터 (수습 기사는 바로 사용 가능)
export const STARTER_ID = CHARACTERS[0].id;

// ───────── 가챠(인형뽑기) ─────────
export const PULL_COST_SINGLE = 10000;  // 1회 = 10,000 골드
export const PULL_COST_TEN = 50000;     // 10회 = 50,000 골드
export const PULL_TICKET_SINGLE = 10;   // 1회 = 뽑기권 10장
export const PULL_TICKET_TEN = 100;     // 10회 = 뽑기권 100장
// 등급별 뽑기 확률
export const GACHA_RATES: Record<Grade, number> = { common: 0.70, epic: 0.22, legendary: 0.075, mythic: 0.005 };
// 누적 뽑기 횟수 보상(지정 선택권) 마일스톤
export const PULL_MILESTONES = [300, 500, 1000, 1500, 2500];
// 천장 — 레전드 이상: PITY_LEG 회째 확정, PITY_SOFT 회째부터 회당 +PITY_SOFT_STEP 확률 상승 / 신화: PITY_MYTH 회째 확정
export const PITY_LEG = 80;
export const PITY_SOFT = 66;
export const PITY_SOFT_STEP = 0.06;
export const PITY_MYTH = 300;
export const PULL_LOG_MAX = 200; // 소환 기록 보관 개수(최근순)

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
// 레벨업 사본 비용(현재 레벨 → 다음 레벨) — 1→10 합계: 일반·에픽 90, 레전드 25, 신화 15
// (희귀할수록 사본이 덜 나오므로 개수는 적게, 대신 도달 기간은 길게)
export function upgradeCopyCost(grade: Grade, level: number): number {
  if (grade === "mythic") return Math.ceil(level / 4);       // 1,1,1,1,2,2,2,2,3
  if (grade === "legendary") return Math.ceil(level / 2);    // 1,1,2,2,3,3,4,4,5
  return 2 * level;                                          // 일반·에픽: 2,4,…,18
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
  { id: "plain", name: t("초원 평원"), icon: "🌿", desc: t("완만한 언덕의 입문 스테이지"), theme: 0, startChapter: 1, difficulty: 1 },
  { id: "desert", name: t("황금 사막"), icon: "🏜️", desc: t("선인장이 솟은 모래 벌판"), theme: 1, startChapter: 2, difficulty: 1 },
  { id: "snow", name: t("설원 빙하"), icon: "❄️", desc: t("얼음 기둥이 늘어선 혹한지"), theme: 2, startChapter: 3, difficulty: 2 },
  { id: "swamp", name: t("독기 늪지"), icon: "🍄", desc: t("독버섯이 자라는 음습한 늪"), theme: 4, startChapter: 4, difficulty: 2 },
  { id: "crystal", name: t("수정 동굴"), icon: "💎", desc: t("빛나는 수정이 솟은 지하 동굴"), theme: 5, startChapter: 5, difficulty: 3 },
  { id: "deadwood", name: t("고목의 숲"), icon: "🌲", desc: t("말라죽은 나무가 늘어선 숲"), theme: 6, startChapter: 6, difficulty: 3 },
  { id: "badland", name: t("메마른 황야"), icon: "⛰️", desc: t("바위투성이 황무지"), theme: 7, startChapter: 7, difficulty: 4 },
  { id: "lava", name: t("용암 지옥"), icon: "🌋", desc: t("작열하는 마그마의 최종 전장"), theme: 3, startChapter: 8, difficulty: 4 },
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
