import type { PlayerStats, WeaponId } from "./types";
import { t } from "@/lib/i18n";

// ---------------------------------------------------------------------------
// Weapons
// ---------------------------------------------------------------------------

export interface WeaponMeta {
  name: string;
  icon: string;
  description: string;
  maxLevel: number;
}

export const WEAPON_META: Record<WeaponId, WeaponMeta> = {
  pistol: { name: t("탕탕건"), icon: "🔫", description: t("가장 가까운 적을 정조준해 강하게 쏩니다."), maxLevel: 8 },
  shotgun: { name: t("산탄총"), icon: "💥", description: t("근거리에 부채꼴로 탄을 흩뿌립니다."), maxLevel: 8 },
  smg: { name: t("기관단총"), icon: "🌀", description: t("약하지만 아주 빠르게 연사합니다."), maxLevel: 8 },
  laser: { name: t("관통 레이저"), icon: "⚡", description: t("적을 꿰뚫는 고속 광선을 발사합니다."), maxLevel: 8 },
  orbit: { name: t("회전 칼날"), icon: "🌪️", description: t("몸 주위를 도는 칼날로 적을 벱니다."), maxLevel: 8 },
  missile: { name: t("유도 미사일"), icon: "🚀", description: t("적을 추적해 폭발하는 미사일입니다."), maxLevel: 8 },
  frost: { name: t("빙결탄"), icon: "❄️", description: t("명중한 적을 얼려 느리게 만듭니다."), maxLevel: 8 },
};

export type FirePattern = "aimed" | "spread" | "orbit";

export interface WeaponConfig {
  pattern: FirePattern;
  cooldown: number; // ms base
  count: number; // projectiles or blades
  damage: number;
  spread: number; // radians total for spread
  projSpeed: number;
  pierce: number;
  radius: number;
  life: number; // ms
  homing: number;
  slow: number; // 0..1 slow strength, duration handled in engine
  aoe: number; // explosion radius on hit (0 = none)
  knockback: number; // base knockback impulse applied to enemies on hit
  color: string;
}

export function weaponConfig(id: WeaponId, level: number): WeaponConfig {
  const L = level - 1; // 0-based
  switch (id) {
    case "pistol":
      return {
        pattern: "aimed",
        cooldown: Math.max(160, 460 - L * 34),
        count: 1 + Math.floor(L / 3),
        damage: 14 + L * 6,
        spread: 0.12,
        projSpeed: 0.62,
        pierce: L >= 5 ? 1 : 0,
        radius: 6,
        life: 900,
        homing: 0,
        slow: 0,
        aoe: 0,
        knockback: 0.3 + L * 0.02,
        color: "#fde047",
      };
    case "shotgun":
      return {
        pattern: "spread",
        cooldown: Math.max(520, 900 - L * 44),
        count: 5 + L,
        damage: 9 + L * 4,
        spread: 0.9,
        projSpeed: 0.5,
        pierce: 0,
        radius: 5,
        life: 320,
        homing: 0,
        slow: 0,
        aoe: 0,
        knockback: 0.5,
        color: "#fb923c",
      };
    case "smg":
      return {
        pattern: "aimed",
        cooldown: Math.max(70, 150 - L * 9),
        count: 1,
        damage: 6 + L * 3,
        spread: 0.28,
        projSpeed: 0.66,
        pierce: 0,
        radius: 4,
        life: 700,
        homing: 0,
        slow: 0,
        aoe: 0,
        knockback: 0.1,
        color: "#a5f3fc",
      };
    case "laser":
      return {
        pattern: "aimed",
        cooldown: Math.max(360, 760 - L * 50),
        count: 1 + Math.floor(L / 4),
        damage: 20 + L * 9,
        spread: 0.05,
        projSpeed: 1.15,
        pierce: 3 + L,
        radius: 4,
        life: 620,
        homing: 0,
        slow: 0,
        aoe: 0,
        knockback: 0.16,
        color: "#f472b6",
      };
    case "orbit":
      return {
        pattern: "orbit",
        cooldown: 0,
        count: 2 + Math.floor((L + 1) / 2),
        damage: 10 + L * 5,
        spread: 0,
        projSpeed: 2.4 + L * 0.15, // angular speed
        pierce: 0,
        radius: 14,
        life: 0,
        homing: 0,
        slow: 0,
        aoe: 0,
        knockback: 0.24,
        color: "#c4b5fd",
      };
    case "missile":
      return {
        pattern: "aimed",
        cooldown: Math.max(620, 1200 - L * 66),
        count: 1 + Math.floor(L / 2),
        damage: 26 + L * 10,
        spread: 0.5,
        projSpeed: 0.36,
        pierce: 0,
        radius: 7,
        life: 1600,
        homing: 0.006 + L * 0.0006,
        slow: 0,
        aoe: 46 + L * 5,
        knockback: 0.6,
        color: "#fca5a5",
      };
    case "frost":
      return {
        pattern: "aimed",
        cooldown: Math.max(320, 640 - L * 34),
        count: 1 + Math.floor(L / 3),
        damage: 8 + L * 4,
        spread: 0.2,
        projSpeed: 0.5,
        pierce: 1 + Math.floor(L / 2),
        radius: 6,
        life: 900,
        homing: 0,
        slow: 0.5,
        aoe: 0,
        knockback: 0.22,
        color: "#7dd3fc",
      };
  }
}

export function baseStats(): PlayerStats {
  return {
    maxHp: 100,
    hp: 100,
    speed: 0.19,
    damageMult: 1,
    fireRateMult: 1,
    pickupRange: 46,
    regen: 0,
    projectileSpeedMult: 1,
    areaMult: 1,
    critChance: 0.05,
  };
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

export interface EnemyDef {
  kind: string;
  radius: number;
  hp: number;
  speed: number;
  damage: number;
  score: number;
  xp: number;
  color: string;
  boss?: boolean;
}

export const ENEMY_DEFS: Record<string, EnemyDef> = {
  grunt: { kind: "grunt", radius: 12, hp: 22, speed: 0.055, damage: 8, score: 10, xp: 4, color: "#f87171" },
  runner: { kind: "runner", radius: 9, hp: 14, speed: 0.11, damage: 6, score: 14, xp: 5, color: "#fbbf24" },
  swarm: { kind: "swarm", radius: 7, hp: 8, speed: 0.085, damage: 4, score: 6, xp: 2, color: "#a3e635" },
  tank: { kind: "tank", radius: 18, hp: 90, speed: 0.038, damage: 14, score: 30, xp: 12, color: "#60a5fa" },
  brute: { kind: "brute", radius: 22, hp: 180, speed: 0.05, damage: 20, score: 55, xp: 20, color: "#c084fc" },
  boss: { kind: "boss", radius: 40, hp: 1400, speed: 0.042, damage: 30, score: 500, xp: 160, color: "#f43f5e", boss: true },
  boss_final: { kind: "boss_final", radius: 54, hp: 5200, speed: 0.05, damage: 42, score: 2500, xp: 400, color: "#e11d48", boss: true },
};

// ---------------------------------------------------------------------------
// Stages — 12 stages, difficulty ramps steadily
// ---------------------------------------------------------------------------

export interface StageDef {
  name: string;
  clearTime: number; // seconds of survival to reach the boss
  spawnEvery: number; // ms between spawn ticks
  batch: number; // enemies per tick
  maxEnemies: number;
  hpMult: number;
  speedMult: number;
  dmgMult: number;
  pool: { kind: string; weight: number }[];
  boss: string;
}

export const STAGES: StageDef[] = [
  { name: t("훈련장"), clearTime: 45, spawnEvery: 1100, batch: 2, maxEnemies: 40, hpMult: 1.0, speedMult: 1.0, dmgMult: 1.0,
    pool: [{ kind: "grunt", weight: 8 }, { kind: "runner", weight: 2 }], boss: "boss" },
  { name: t("폐허 거리"), clearTime: 48, spawnEvery: 1000, batch: 2, maxEnemies: 50, hpMult: 1.18, speedMult: 1.04, dmgMult: 1.05,
    pool: [{ kind: "grunt", weight: 7 }, { kind: "runner", weight: 4 }, { kind: "swarm", weight: 3 }], boss: "boss" },
  { name: t("지하 터널"), clearTime: 52, spawnEvery: 920, batch: 3, maxEnemies: 60, hpMult: 1.4, speedMult: 1.08, dmgMult: 1.1,
    pool: [{ kind: "grunt", weight: 6 }, { kind: "runner", weight: 5 }, { kind: "swarm", weight: 4 }, { kind: "tank", weight: 1 }], boss: "boss" },
  { name: t("무너진 다리"), clearTime: 55, spawnEvery: 860, batch: 3, maxEnemies: 70, hpMult: 1.7, speedMult: 1.12, dmgMult: 1.16,
    pool: [{ kind: "grunt", weight: 5 }, { kind: "runner", weight: 5 }, { kind: "swarm", weight: 5 }, { kind: "tank", weight: 2 }], boss: "boss" },
  { name: t("공장 지대"), clearTime: 58, spawnEvery: 800, batch: 4, maxEnemies: 80, hpMult: 2.1, speedMult: 1.16, dmgMult: 1.22,
    pool: [{ kind: "runner", weight: 5 }, { kind: "swarm", weight: 6 }, { kind: "tank", weight: 3 }, { kind: "brute", weight: 1 }], boss: "boss" },
  { name: t("붉은 사막"), clearTime: 60, spawnEvery: 760, batch: 4, maxEnemies: 90, hpMult: 2.5, speedMult: 1.2, dmgMult: 1.28,
    pool: [{ kind: "runner", weight: 5 }, { kind: "swarm", weight: 6 }, { kind: "tank", weight: 3 }, { kind: "brute", weight: 2 }], boss: "boss" },
  { name: t("얼어붙은 항구"), clearTime: 62, spawnEvery: 720, batch: 5, maxEnemies: 100, hpMult: 3.0, speedMult: 1.24, dmgMult: 1.34,
    pool: [{ kind: "runner", weight: 4 }, { kind: "swarm", weight: 7 }, { kind: "tank", weight: 4 }, { kind: "brute", weight: 2 }], boss: "boss" },
  { name: t("폭풍의 평원"), clearTime: 64, spawnEvery: 680, batch: 5, maxEnemies: 110, hpMult: 3.6, speedMult: 1.28, dmgMult: 1.4,
    pool: [{ kind: "runner", weight: 4 }, { kind: "swarm", weight: 7 }, { kind: "tank", weight: 5 }, { kind: "brute", weight: 3 }], boss: "boss" },
  { name: t("용암 협곡"), clearTime: 66, spawnEvery: 640, batch: 6, maxEnemies: 120, hpMult: 4.3, speedMult: 1.32, dmgMult: 1.48,
    pool: [{ kind: "swarm", weight: 7 }, { kind: "tank", weight: 5 }, { kind: "brute", weight: 4 }], boss: "boss" },
  { name: t("적의 요새"), clearTime: 70, spawnEvery: 600, batch: 6, maxEnemies: 135, hpMult: 5.2, speedMult: 1.36, dmgMult: 1.56,
    pool: [{ kind: "swarm", weight: 6 }, { kind: "tank", weight: 6 }, { kind: "brute", weight: 5 }], boss: "boss" },
  { name: t("심연의 문"), clearTime: 74, spawnEvery: 560, batch: 7, maxEnemies: 150, hpMult: 6.3, speedMult: 1.4, dmgMult: 1.66,
    pool: [{ kind: "swarm", weight: 6 }, { kind: "tank", weight: 6 }, { kind: "brute", weight: 6 }], boss: "boss" },
  { name: t("최후의 결전"), clearTime: 80, spawnEvery: 520, batch: 7, maxEnemies: 170, hpMult: 7.6, speedMult: 1.45, dmgMult: 1.78,
    pool: [{ kind: "swarm", weight: 5 }, { kind: "tank", weight: 7 }, { kind: "brute", weight: 7 }], boss: "boss_final" },
];
