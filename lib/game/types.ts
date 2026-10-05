export interface Vec {
  x: number;
  y: number;
}

export type WeaponId =
  | "pistol"
  | "shotgun"
  | "smg"
  | "laser"
  | "orbit"
  | "missile"
  | "frost";

export interface WeaponInstance {
  id: WeaponId;
  level: number;
  cooldown: number; // ms remaining until next shot
  phase: number; // for orbiting / periodic weapons
}

export interface PlayerStats {
  maxHp: number;
  hp: number;
  speed: number;
  damageMult: number;
  fireRateMult: number; // >1 = faster
  pickupRange: number;
  regen: number; // hp per second
  projectileSpeedMult: number;
  areaMult: number;
  critChance: number;
}

export interface Bullet {
  id: number;
  pos: Vec;
  vel: Vec;
  radius: number;
  damage: number;
  pierce: number;
  life: number; // ms
  color: string;
  weapon: WeaponId;
  hitSet: Set<number>;
  homing: number; // turn rate for missiles, 0 = none
  slow: number; // frost slow factor applied on hit (0 = none)
  knockback: number; // impulse (px/ms) pushed into the enemy on hit
  trail: boolean;
}

export interface Enemy {
  id: number;
  pos: Vec;
  vel: Vec;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  score: number;
  xp: number;
  color: string;
  kind: string;
  boss: boolean;
  slowUntil: number; // timestamp until which movement is slowed
  hitFlash: number;
  contactCd: number; // ms until it can damage the player again
  orbitCd: number; // ms until an orbiting blade can hit it again
}

export interface Orb {
  id: number;
  pos: Vec;
  vel: Vec;
  xp: number;
  kind: "xp" | "heal" | "magnet";
}

export interface Particle {
  pos: Vec;
  vel: Vec;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface DamageText {
  pos: Vec;
  value: number;
  life: number;
  crit: boolean;
}

export type UpgradeKind = "weapon-new" | "weapon-level" | "stat";

export interface UpgradeOption {
  id: string;
  kind: UpgradeKind;
  title: string;
  description: string;
  icon: string;
  rarity: "common" | "rare" | "epic";
  apply: (engineMutable: UpgradeTarget) => void;
}

// A narrow surface the upgrade closures are allowed to touch.
export interface UpgradeTarget {
  stats: PlayerStats;
  weapons: WeaponInstance[];
  addWeapon: (id: WeaponId) => void;
  levelWeapon: (id: WeaponId) => void;
}

export interface HudState {
  hp: number;
  maxHp: number;
  level: number;
  xp: number;
  xpToNext: number;
  stage: number;
  stageName: string;
  stageProgress: number; // 0..1
  score: number;
  kills: number;
  time: number; // seconds survived
  weapons: { id: WeaponId; level: number; name: string; icon: string }[];
  status: "playing" | "levelup" | "gameover" | "stageclear" | "victory";
}

export interface GameResult {
  score: number;
  stage: number;
  kills: number;
  duration: number;
  victory: boolean;
}
