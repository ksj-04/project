import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OutlineEffect } from "three/examples/jsm/effects/OutlineEffect.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { clone as skeletonClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { buildCharacterModel } from "./charModel";
import { loadCharacterModel, loadEnemyTemplate, loadEnvModel, loadTerrainModel, loadInstanceTemplate, type LoadedCharModel, type EnemyTemplate } from "./modelLoader";

// 툰 외곽선(OutlineEffect)으로 씬을 렌더해 컴포저 버퍼에 쓰는 커스텀 패스.
// 이후 UnrealBloomPass가 발광을 합성한다.
class OutlineRenderPass extends Pass {
  constructor(private outline: OutlineEffect, private rScene: THREE.Scene, private rCamera: THREE.Camera) {
    super();
    this.clear = true;
    this.needsSwap = false;
  }
  render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    if (this.clear) renderer.clear();
    this.outline.render(this.rScene, this.rCamera);
  }
}

// ---------------------------------------------------------------------------
// 3D 서바이벌 (Three.js) — 메가봉크풍 (풀 기능판 v3)
// 커스텀 카메라(고정/자유 토글), 신규 몹(해골/고블린/슬라임/박쥐/좀비/오크),
// 신규 무기(볼트/산탄/회전오브/레이저/화염), 보스 2페이즈 + 패턴,
// 보스 처치 포탈 → 다음 챕터, 넓고 가파른 지형, 코인+상점, 미니맵,
// 피격/사망 이펙트, ESC 메뉴, 모바일 조이스틱, 사운드, 희귀도 특성.
// ---------------------------------------------------------------------------

export interface MiniDot { x: number; z: number; t: "n" | "e" | "b" | "h" | "c" | "m"; }
export interface BossHud { hp: number; max: number; name: string; }
export type Rarity = "common" | "rare" | "epic" | "legendary";
export interface Hud3D {
  level: number; xp: number; xpToNext: number;
  hp: number; maxHp: number; kills: number; time: number; gold: number; mapName: string; chapter: number;
  keys: number; stamina: number; chestKind: "silver" | "gold" | null;
  boss: BossHud | null; mini: BossHud | null; bossIn: number | null; portal: boolean;
  ult: { charge: number; max: number; name: string } | null; // 궁극기(차원 붕괴 등) 게이지
  minimap: { px: number; pz: number; r: number; yaw: number; dots: MiniDot[] };
}
export interface Upgrade3D { id: string; title: string; description: string; icon: string; rarity: Rarity; }
export interface ShopItem { id: string; title: string; description: string; icon: string; cost: number; level: number; maxLevel: number; }
export interface GameResult3D { kills: number; level: number; time: number; gold: number; chapter: number; }
export interface Engine3DCallbacks {
  onHud: (hud: Hud3D) => void;
  onLevelUp: (choices: Upgrade3D[]) => void;
  onGameOver: (result: GameResult3D) => void;
  onPause: (paused: boolean) => void;
  onMiniKill?: () => void;
  onNotice?: (text: string, kind?: "legend" | "evolve") => void; // 전설 전환/진화 알림
}

type Mode = "playing" | "levelup" | "paused" | "gameover";
export type WeaponType = "bolt" | "spread" | "orbit" | "laser" | "flame" | "melee";

export interface EngineOptions {
  maxHp?: number; moveSpeed?: number; damageMult?: number; fireRateMult?: number;
  pickupRange?: number; startWeapon?: WeaponType; color?: number; maxJumps?: number; sensitivity?: number;
  startTheme?: number; startChapter?: number; ability?: string; demo?: boolean; charId?: string;
  preview?: "monsters"; // DEV 전용: 몬스터 프리뷰(스폰 정지 + 스켈레톤·사신 고정 배치 + 고정 카메라)
}

interface Parts { legL?: THREE.Object3D; legR?: THREE.Object3D; armL?: THREE.Object3D; armR?: THREE.Object3D; }
interface EnemyType { id: string; scale: number; speed: number; hp: number; damage: number; minTime: number; yOffset: number; xp: number; gold: number; }
interface Enemy {
  id: number; obj: THREE.Object3D; kind: string; isBoss: boolean; isElite: boolean;
  scale: number; yOffset: number; hp: number; maxHp: number; speed: number; radius: number; damage: number;
  contactCd: number; orbitCd: number; phase: number; flash: number;
  flashMats: THREE.MeshStandardMaterial[]; parts: Parts; knock: THREE.Vector3;
  xp: number; gold: number; name: string;
  bossTimer: number; state: "chase" | "charge" | "slam" | "skill"; stateTime: number; chargeDir: THREE.Vector3; slammed: boolean; phase2: boolean;
  isMini: boolean; dropsKey: boolean; stun: number; slow: number;
  model?: { mixer: THREE.AnimationMixer; walk: THREE.AnimationAction | null; attack: THREE.AnimationAction | null; attacking: boolean; skill?: THREE.AnimationAction | null; skilling?: boolean };
  atkT?: number;  // 정적 모델 절차적 공격(돌진) 모션 남은 시간
  hitT?: number;  // 피격 리코일(움찔) 남은 시간
  skillCd?: number;   // 보스 스킬 쿨다운(초) 남은 시간
  skilled?: boolean;  // 이번 스킬 시전에서 효과 발동 여부
  bossKind?: string;  // 보스 서브종류(spirit/cleopatra/...) — kind는 "boss" 고정이라 별도 보관
}
interface Chest { group: THREE.Group; x: number; z: number; kind: "silver" | "gold"; }
interface Projectile { mesh: THREE.Mesh; vel: THREE.Vector3; damage: number; knockback: number; life: number; pierce: number; hit: Set<number>; age?: number; behavior?: "home" | "boom"; speed?: number; boomT?: number; ricochet?: number; isArrow?: boolean; }
interface Pickup { mesh: THREE.Mesh; kind: "xp" | "gold" | "heal" | "magnet"; value: number; float: number; magnetized: boolean; }
interface Particle { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number; }
interface Shock { mesh: THREE.Mesh; r: number; maxR: number; dmg: number; cx: number; cz: number; hit: boolean; }
interface Weapon { type: WeaponType; level: number; timer: number; }
interface Feat { x: number; z: number; r: number; h: number; } // 지형 특징(양수=산, 음수=분지/호수)
interface Water { x: number; z: number; r: number; y: number; color: number; } // 물/용암 시각
interface MapTheme { name: string; sky: number; fog: number; ground: number; accent: number; prop: "tree" | "cactus" | "ice" | "lavarock" | "mushroom" | "crystal" | "deadtree" | "rock"; propColor: number; tAmp: number; tFreq: number; feats: Feat[]; water: Water[]; }

const UP = new THREE.Vector3(0, 1, 0);
const ARENA = 145; // 훨씬 넓은 맵 (gen_maps.py ARENA와 동일해야 함)
const REAPER_MODEL_HEIGHT = 2.4;   // 유닛 키 리깅 사신을 절차적 사신(~2.4 유닛) 높이로 스케일
const BOSS_MODEL_HEIGHT = 3.3;     // 유닛 키 보스 모델 높이 배수(기존 절차적 보스 크기와 동일)
const MONSTER_SCALE = 1.3;         // 일반 몬스터 전역 크기 배수(실사 모델이 날씬해 보이는 것 보정 — 더 큼직하게)
// 모델별 정면 보정(라디안) — 모델의 저작 전방이 three +Z가 아닐 때 플레이어를 향하도록 회전 보정.
// 대부분 모델은 +Z 정면이라 0. 슬라임/늑대는 측면 저작이라 보정.
const ENEMY_YAW: Record<string, number> = {}; // 모든 모델이 +Z 정면 저작 → 보정 불필요
const STATIC_ATK_DUR = 0.42;       // 정적 모델 절차적 공격(돌진) 모션 길이(초)
const STATIC_HIT_DUR = 0.18;       // 피격 리코일 길이(초)(def.scale와 곱)
const BOSS_KINDS = ["spirit", "cleopatra", "yeti", "dragon", "zombieking", "joker", "scorpion", "mummy"];
// 보스별 10초 쿨다운 스킬 — 사용자가 넣은 Meshy 애니 클립을 시전 모션으로 사용(clip 정규식으로 anims에서 선택).
// pattern: nova=제자리 폭발 링, radial=사방 충격파, line=플레이어 방향 돌진 충격파 3연. cast=시전시간, hit=시전 후 효과 발동까지.
interface BossSkill { clip: RegExp; name: string; color: number; pattern: "nova" | "radial" | "line"; dmgMul: number; cast: number; hit: number; slow?: number }
const BOSS_SKILLS: Record<string, BossSkill> = {
  spirit:    { clip: /Skill_02|Weapon_Combo/i,          name: "자연의 분노", color: 0x7be06a, pattern: "nova",   dmgMul: 1.3, cast: 1.7, hit: 1.0 },
  cleopatra: { clip: /Weapon_Combo|Sword_Judgment/i,    name: "파라오의 심판", color: 0xffd24a, pattern: "radial", dmgMul: 1.5, cast: 1.8, hit: 1.1 },
  mummy:     { clip: /Thrust_Slash/i,                    name: "관통 창격", color: 0xd9b25a, pattern: "line",   dmgMul: 1.4, cast: 1.5, hit: 0.8 },
  yeti:      { clip: /_360_Power_Spin|Skill_01/i,        name: "빙결 회전", color: 0x9fe8ff, pattern: "radial", dmgMul: 1.2, cast: 1.6, hit: 0.9, slow: 2.2 },
  joker:     { clip: /Weapon_Combo|Sword_Judgment/i,     name: "광대의 저주", color: 0xcf5bff, pattern: "nova",   dmgMul: 1.3, cast: 1.7, hit: 1.0 },
};
const RIFT_SHATTER_COUNT = 8; // 시공간 균열: 이 개수 쌓이면 일제히 파쇄
const RIFT_ULT_KILLS = 30;   // 차원 붕괴: 처치 누적으로 게이지 충전
const ONEPUNCH_ULT_KILLS = 30; // 원펀맨 진화 후: 처치 누적으로 궁극기 게이지 충전
const ONEPUNCH_TRAIT_MAX = 10;      // 원펀맨: 공통(common) 특성 최대 레벨
const ONEPUNCH_TRAIT_MAX_RARE = 6;  // 원펀맨: 희귀/에픽 특성 최대 레벨(도달 시 전설 전환)
// 원펀맨 전용 — 레벨이 추적되는 특성(각 10레벨 도달 시 레전드/진화)
const LEVELABLE_TRAITS = new Set(["damage", "attack_speed", "multishot", "move_speed", "max_hp", "pickup", "knockback", "jump"]);

const THEMES: MapTheme[] = [
  { name: "초원", sky: 0x7fb0dc, fog: 0x86b7d8, ground: 0x3c6b3a, accent: 0x7cf3a0, prop: "tree", propColor: 0x2f6b36, tAmp: 1.0, tFreq: 1.0,
    feats: [{ x: -30, z: 24, r: 16, h: 12 }, { x: 32, z: -16, r: 14, h: 13 }, { x: 20, z: 42, r: 16, h: 11 }, { x: -52, z: -44, r: 20, h: 14 }],
    water: [] },
  { name: "사막", sky: 0xdcc184, fog: 0xd0b478, ground: 0xa88f4e, accent: 0xffd36b, prop: "cactus", propColor: 0x4e7d3a, tAmp: 0.8, tFreq: 0.7,
    feats: [{ x: 34, z: 20, r: 20, h: 16 }, { x: -38, z: -12, r: 22, h: 18 }, { x: 12, z: -44, r: 18, h: 13 }, { x: -24, z: 44, r: 18, h: 12 }],
    water: [] },
  { name: "설원", sky: 0xb8d6ea, fog: 0xc2dcec, ground: 0xaec4d4, accent: 0x9fe6ff, prop: "ice", propColor: 0x9ad3ef, tAmp: 0.6, tFreq: 1.0,
    feats: [{ x: 34, z: 26, r: 11, h: 26 }, { x: -30, z: 16, r: 10, h: 28 }, { x: 18, z: -38, r: 11, h: 22 }, { x: -24, z: -30, r: 16, h: 18 }],
    water: [] },
  { name: "용암", sky: 0x180c0c, fog: 0x2a1210, ground: 0x281818, accent: 0xff6a2a, prop: "lavarock", propColor: 0x6b2b1a, tAmp: 1.1, tFreq: 1.2,
    feats: [{ x: 22, z: -16, r: 16, h: 15 }, { x: -30, z: 24, r: 13, h: 14 }, { x: -44, z: -36, r: 14, h: 20 }, { x: 44, z: 34, r: 13, h: 17 }],
    water: [] },
  { name: "독기 늪지", sky: 0x33432f, fog: 0x2b3a2b, ground: 0x283524, accent: 0x9bff5a, prop: "mushroom", propColor: 0x8a3ab0, tAmp: 0.8, tFreq: 1.3,
    feats: [{ x: -26, z: -22, r: 18, h: 11 }, { x: 30, z: 26, r: 17, h: 12 }, { x: 44, z: -18, r: 13, h: 10 }, { x: -46, z: 34, r: 13, h: 9 }],
    water: [] },
  { name: "수정 동굴", sky: 0x27223c, fog: 0x221d34, ground: 0x2f2a44, accent: 0x8be9ff, prop: "crystal", propColor: 0x6fb7ff, tAmp: 1.3, tFreq: 1.7,
    feats: [{ x: 30, z: 22, r: 8, h: 26 }, { x: -26, z: 16, r: 7, h: 24 }, { x: 12, z: -36, r: 8, h: 28 }, { x: -40, z: -26, r: 9, h: 22 }, { x: -6, z: 34, r: 7, h: 20 }],
    water: [] },
  { name: "고목의 숲", sky: 0x514132, fog: 0x3f3428, ground: 0x42382b, accent: 0xd8b36b, prop: "deadtree", propColor: 0x33261a, tAmp: 1.0, tFreq: 0.9,
    feats: [{ x: 34, z: 22, r: 18, h: 20 }, { x: -32, z: -20, r: 20, h: 18 }, { x: 10, z: 44, r: 16, h: 16 }, { x: -10, z: -40, r: 16, h: 14 }],
    water: [] },
  { name: "메마른 황야", sky: 0xaa845f, fog: 0x977254, ground: 0x614a32, accent: 0xffb36b, prop: "rock", propColor: 0x54402e, tAmp: 1.2, tFreq: 0.6,
    feats: [{ x: 32, z: 26, r: 20, h: 20 }, { x: -38, z: -22, r: 22, h: 22 }, { x: 6, z: -40, r: 15, h: 13 }, { x: 44, z: -30, r: 14, h: 15 }],
    water: [] },
];

// 테마별 Blender 생성 지형 GLB 파일명 (public/models/env/terrain/<name>.glb). 없으면 절차적 지형 폴백.
const TERRAIN_FILES = ["grassland", "desert", "snow", "lava", "swamp", "crystal", "ancient", "wasteland"];

// 레벨업 때 제시되는 능력치 특성 (공용)
const STAT_TRAITS: { id: string; title: string; description: string; icon: string; rarity: Rarity }[] = [
  { id: "damage", title: "공격력 증가", description: "전체 데미지 +12%", icon: "⚔️", rarity: "common" },
  { id: "attack_speed", title: "공격 속도", description: "전체 공격속도 +12%", icon: "⚡", rarity: "common" },
  { id: "move_speed", title: "이동 속도", description: "이동 속도 +1.2", icon: "👟", rarity: "common" },
  { id: "max_hp", title: "최대 체력", description: "최대 체력 +25 / 회복", icon: "❤️", rarity: "common" },
  { id: "jump", title: "점프력", description: "점프 +15%", icon: "🦘", rarity: "common" },
  { id: "pickup", title: "획득 범위", description: "흡수 범위 +2", icon: "🧲", rarity: "rare" },
  { id: "knockback", title: "강한 타격", description: "넉백 +4", icon: "💥", rarity: "rare" },
  { id: "multishot", title: "추가 발사체", description: "발사체 개수 +1", icon: "🎯", rarity: "epic" },
];

const WEAPON_META: Record<WeaponType, { title: string; icon: string; desc: string; max: number }> = {
  bolt: { title: "볼트", icon: "🔫", desc: "가장 가까운 적을 정조준", max: 8 },
  spread: { title: "산탄", icon: "💥", desc: "부채꼴로 흩뿌림", max: 8 },
  orbit: { title: "회전 오브", icon: "🌀", desc: "주위를 도는 오브", max: 8 },
  laser: { title: "관통 레이저", icon: "⚡", desc: "적을 꿰뚫는 고속 광선", max: 8 },
  flame: { title: "화염방사", icon: "🔥", desc: "근거리 화염 난사", max: 8 },
  melee: { title: "강타", icon: "👊", desc: "주변 적을 후려쳐 날려버림", max: 8 },
};

class Sfx {
  private ctx: AudioContext | null = null;
  ensure() {
    if (!this.ctx) { const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; try { this.ctx = new AC(); } catch { this.ctx = null; } }
    if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume();
  }
  blip(freq: number, dur: number, type: OscillatorType = "square", gain = 0.04) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq; o.connect(g); g.connect(this.ctx.destination);
    const t = this.ctx.currentTime; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.start(t); o.stop(t + dur);
  }
}

export class Engine3D {
  private host: HTMLElement;
  private cb: Engine3DCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raf = 0; private lastT = 0; private mode: Mode = "playing"; private time = 0;

  // 커스텀 카메라
  private camYaw = 0; private camPitch = 0.85; private camDist = 24; private camLocked = false;
  private camShake = 0; // 타격 임팩트 카메라 흔들림(감쇠)
  private pointerDown = false; private lastPX = 0; private lastPY = 0;
  private camSensitivity = 1; private lastPauseToggle = 0; private lastUnlockT = 0;
  private camTarget = new THREE.Vector3(); private camFollow = 8;

  private player: THREE.Group; private charRoot: THREE.Group; private bodyGroup!: THREE.Group;
  private legL!: THREE.Group; private legR!: THREE.Group; private armL!: THREE.Group; private armR!: THREE.Group;
  private playerAngle = 0; private runPhase = 0;
  private moveSpeed = 8; private maxHp = 100; private hp = 100; private invuln = 0;
  private jumpY = 0; private velY = 0; private grounded = true; private gravity = 26; private jumpForce = 10; private jumpQueued = false;
  private maxJumps = 1; private jumpsUsed = 0;
  private joyX = 0; private joyZ = 0;
  private playerColor?: number;
  private sprintHeld = false; private stamina = 1; private sprinting = false;
  private ability = "none"; private abTimerA = 1.5; private stillTime = 0; private trailAccum = 0;
  private movingNow = false; private stealth = false; private abilityDmgMul = 1;
  private abTimerB = 2; private shield = 0; private voidGauge = 0; private killStacks = 0;
  // 차원파쇄자(rift): 시공간 균열 누적 + 차원 붕괴 게이지
  private riftMarks: { mesh: THREE.Mesh; x: number; z: number }[] = [];
  private collapseGauge = 0; private fxNodes: HTMLElement[] = [];
  // 원펀맨(onepunch): 특성 레벨 추적 + 진화 + 궁극기
  private opTraitLevels: Record<string, number> = {};
  private opEvolved = false; private opUltGauge = 0; private opUltTimer = 0; private opMeteorCd = 0;
  private opLegends = new Set<string>(); private opLegendTimers: Record<string, number> = {};
  private opRedOv: HTMLElement | null = null;
  private meteors: { mesh: THREE.Mesh; x: number; z: number; y: number; vy: number }[] = [];
  private demo = false; private demoDir = 0; private demoTurnCd = 0;
  private sun!: THREE.DirectionalLight; private hemi!: THREE.HemisphereLight;
  private patches: { mesh: THREE.Mesh; x: number; z: number; r: number; life: number; maxLife: number; dmg: number; slow: number; tick: number }[] = [];
  private keyCount = 0;
  private chests: Chest[] = []; private chestKindNearby: "silver" | "gold" | null = null;
  private nextMiniTime = 20; private nextSilverChest = 18; private enemyPowerMul = 1;

  private level = 1; private xp = 0; private xpToNext = 5; private kills = 0; private gold = 0; private pickupRange = 4.5;
  private damageMult = 1; private fireRateMult = 1; private extraProjectiles = 0; private projectileKnockback = 6;
  private weapons: Weapon[] = [{ type: "bolt", level: 1, timer: 0 }];
  private orbitMeshes: THREE.Mesh[] = []; private orbitPhase = 0; private detectRange = 26; private shootSfxCd = 0;

  private spawnInterval = 1.0; private spawnTimer = 0; private enemiesPerWave = 6;
  private maxEnemies = 100; private despawnDist = 95; private spawnMin = 36; private spawnMax = 58;
  private nextBossTime = 300; private boss: Enemy | null = null;
  private chapter = 1; private themeIndex = 0; private enemyUid = 1;

  private portal: { group: THREE.Group; x: number; z: number } | null = null;

  private enemies: Enemy[] = []; private projectiles: Projectile[] = []; private pickups: Pickup[] = [];
  private particles: Particle[] = []; private shocks: Shock[] = [];
  private rings: { mesh: THREE.Mesh; life: number; maxLife: number; maxScale: number }[] = [];
  private hitTexts: { sprite: THREE.Sprite; life: number; maxLife: number; vy: number }[] = [];
  private hitTexTextures = new Map<string, THREE.Texture>();
  private hitTextCd = 0;
  private outline: OutlineEffect;
  private auraA!: THREE.Mesh; private auraB!: THREE.Mesh;
  private gradMap!: THREE.DataTexture;

  private keys = new Set<string>();
  private theme: MapTheme;
  private envGroup: THREE.Group;
  private enemyTypes: EnemyType[];
  private templates: Record<string, THREE.Group> = {};

  private boltGeo!: THREE.SphereGeometry; private boltMat!: THREE.MeshStandardMaterial;
  private arrowGeo!: THREE.BufferGeometry; private arrowMat!: THREE.MeshStandardMaterial;
  private spreadGeo!: THREE.SphereGeometry; private spreadMat!: THREE.MeshStandardMaterial;
  private laserMat!: THREE.MeshStandardMaterial; private flameMat!: THREE.MeshStandardMaterial;
  private orbGeo!: THREE.SphereGeometry; private orbMat!: THREE.MeshStandardMaterial;
  private xpGeo!: THREE.BufferGeometry; private xpMat!: THREE.MeshStandardMaterial;
  private goldGeo!: THREE.BufferGeometry; private goldMat!: THREE.MeshStandardMaterial;
  private healGeo!: THREE.BufferGeometry; private healMat!: THREE.MeshStandardMaterial;
  private magnetGeo!: THREE.BufferGeometry; private magnetMat!: THREE.MeshStandardMaterial;
  private partGeo!: THREE.SphereGeometry; private partMats = new Map<number, THREE.MeshBasicMaterial>();
  private ringGeo!: THREE.RingGeometry; private discGeo!: THREE.CircleGeometry;
  private attackSwing = 0; private nextMagnetDrop = 35;

  private shop: { id: string; title: string; icon: string; desc: string; base: number; level: number; max: number; apply: () => void }[] = [];
  private sfx = new Sfx();
  private hudAccum = 0;
  // 포스트프로세싱 (Bloom)
  private composer!: EffectComposer; private bloom!: UnrealBloomPass;
  // 전투 이펙트
  private slashes: { mesh: THREE.Mesh; life: number; maxLife: number }[] = [];
  private shieldDome?: THREE.Mesh;
  // 실제 3D 모델 (있으면 도형 대체)
  private charId = "none"; private charAnim: LoadedCharModel | null = null;
  private proceduralGroup?: THREE.Group; private destroyed = false;
  // 엘리트 고블린 (실제 3D 모델)
  private goblinTpl: EnemyTemplate | null = null; private nextGoblinTime = 18;
  private enemyTpls: Record<string, EnemyTemplate> = {}; // 드롭인 몬스터 GLB(id별). public/models/enemies/<id>/ 에 있으면 자동 교체
  private enemyModelH: Record<string, number> = {};     // 몬스터별 기준 높이(절차적 모델 bbox). 유닛 키 GLB를 여기에 맞춤
  private cloudGroup: THREE.Group | null = null; // 하늘 구름(테마별, 천천히 드리프트). envGroup 소속이라 챕터마다 재생성
  private reaperTpl: EnemyTemplate | null = null; // Blender 리깅 사신(중간보스) — 있으면 절차적 buildReaper 대신 사용
  private bossTpls: Record<string, EnemyTemplate> = {}; // Blender 정적 보스 모델(kind별). 있으면 절차적 buildBoss 대신 사용
  private preview: "monsters" | null = null; // DEV 프리뷰 모드
  private previewDone = false;
  private previewWait = 0;
  // 환경 3D 프롭 (CC0 자연 에셋)
  private envCache = new Map<string, THREE.Group>(); private propGroup?: THREE.Group; private envToken = 0;
  private terrainMesh?: THREE.Object3D; private terrainToken = 0;
  private grassToken = 0;
  // 지형물 충돌체 (큰 프롭). climb=위에 올라설 수 있음, 아니면 수평 차단만
  private colliders: { x: number; z: number; r: number; top: number; climb: boolean }[] = [];

  private bKeyDown: (e: KeyboardEvent) => void; private bKeyUp: (e: KeyboardEvent) => void; private bResize: () => void;
  private bPDown: (e: PointerEvent) => void; private bPMove: (e: PointerEvent) => void; private bPUp: (e: PointerEvent) => void; private bWheel: (e: WheelEvent) => void;
  private bLock: () => void;

  constructor(host: HTMLElement, cb: Engine3DCallbacks, opts: EngineOptions = {}) {
    this.host = host; this.cb = cb;
    // 캐릭터/메타 옵션 적용
    if (opts.maxHp != null) { this.maxHp = opts.maxHp; this.hp = opts.maxHp; }
    if (opts.moveSpeed != null) this.moveSpeed = opts.moveSpeed;
    if (opts.damageMult != null) this.damageMult = opts.damageMult;
    if (opts.fireRateMult != null) this.fireRateMult = opts.fireRateMult;
    if (opts.pickupRange != null) this.pickupRange = opts.pickupRange;
    if (opts.maxJumps != null) this.maxJumps = opts.maxJumps;
    if (opts.sensitivity != null) this.camSensitivity = opts.sensitivity;
    if (opts.startWeapon) this.weapons = [{ type: opts.startWeapon, level: 1, timer: 0 }];
    this.ability = opts.ability ?? "none";
    this.charId = opts.charId ?? opts.ability ?? "none";
    if (this.ability === "herb") this.pickupRange += 2; // 약초꾼: 수집 범위
    this.demo = opts.demo ?? false;
    this.preview = opts.preview ?? null;
    this.playerColor = opts.color;
    if (opts.startChapter != null && opts.startChapter > 1) this.chapter = opts.startChapter;
    this.themeIndex = opts.startTheme != null ? ((opts.startTheme % THEMES.length) + THEMES.length) % THEMES.length : Math.floor(Math.random() * THEMES.length);
    this.theme = THEMES[this.themeIndex];

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(host.clientWidth, host.clientHeight);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    // 검은 외곽선(툰 느낌) 효과
    this.outline = new OutlineEffect(this.renderer, { defaultThickness: 0.0042, defaultColor: [0, 0, 0], defaultAlpha: 0.9 });
    // 툰 그라데이션(단계식 음영) 램프
    const ramp = new Uint8Array([84, 150, 205, 255]);
    this.gradMap = new THREE.DataTexture(ramp, ramp.length, 1, THREE.RedFormat);
    this.gradMap.minFilter = THREE.NearestFilter; this.gradMap.magFilter = THREE.NearestFilter; this.gradMap.needsUpdate = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, host.clientWidth / host.clientHeight, 0.1, 600);
    this.setupPostFx(host.clientWidth, host.clientHeight);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x3a3630, 1.0);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(60, 100, 45); sun.castShadow = true;
    sun.shadow.camera.left = -70; sun.shadow.camera.right = 70; sun.shadow.camera.top = 70; sun.shadow.camera.bottom = -70;
    sun.shadow.camera.far = 240; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    this.scene.add(sun); this.scene.add(sun.target); this.sun = sun;

    this.envGroup = new THREE.Group(); this.scene.add(this.envGroup);
    this.buildEnvironment();

    this.player = new THREE.Group();
    this.charRoot = new THREE.Group();
    this.buildCharacter(this.charRoot);
    this.player.add(this.charRoot);
    this.buildAura();
    this.player.position.y = this.terrainHeight(0, 0);
    this.scene.add(this.player);
    if (!this.demo) { this.loadGoblinTemplate(); this.loadReaperTemplate(); this.loadBossTemplates(); }

    this.initSharedAssets();
    this.enemyTypes = [
      // 밸런싱: 역할 명확화 — 약골돌격(goblin/imp/bat) · 균형(skeleton/wolf) · 탱커(slime/zombie/knight/orc)
      { id: "skeleton", scale: 1.0, speed: 3.4, hp: 22, damage: 7, minTime: 0, yOffset: 0, xp: 1, gold: 1 },   // 기본 졸개
      { id: "slime", scale: 1.0, speed: 2.5, hp: 34, damage: 6, minTime: 6, yOffset: 0.1, xp: 1, gold: 1 },    // 느린 물컹 탱커
      { id: "goblin", scale: 0.9, speed: 5.4, hp: 14, damage: 6, minTime: 12, yOffset: 0, xp: 1, gold: 1 },    // 빠른 약골
      { id: "imp", scale: 0.85, speed: 5.9, hp: 13, damage: 8, minTime: 16, yOffset: 0, xp: 1, gold: 1 },      // 빠른 돌격
      { id: "bat", scale: 0.8, speed: 6.6, hp: 9, damage: 5, minTime: 20, yOffset: 1.6, xp: 1, gold: 1 },      // 최고속 비행 떼
      { id: "wolf", scale: 1.0, speed: 6.8, hp: 34, damage: 12, minTime: 24, yOffset: 0, xp: 2, gold: 2 },     // 빠른 맹공
      { id: "zombie", scale: 1.0, speed: 2.3, hp: 56, damage: 13, minTime: 28, yOffset: 0, xp: 2, gold: 2 },   // 느린 탱커
      { id: "knight", scale: 1.0, speed: 3.0, hp: 95, damage: 17, minTime: 34, yOffset: 0, xp: 3, gold: 3 },   // 중장갑 탱커
      { id: "orc", scale: 1.4, speed: 2.1, hp: 120, damage: 20, minTime: 40, yOffset: 0, xp: 4, gold: 4 },     // 최강 졸개(브루트)
    ];
    this.templates = {
      skeleton: this.buildSkeleton(), slime: this.buildSlime(), goblin: this.buildGoblin(),
      imp: this.buildImp(), bat: this.buildBat(), wolf: this.buildWolf(),
      zombie: this.buildZombie(), knight: this.buildKnight(), orc: this.buildOrc(),
    };
    for (const k of Object.keys(this.templates)) this.toonify(this.templates[k]);
    // 몬스터별 기준 높이(절차적 모델 bbox) — 드롭인 GLB(유닛 키)를 이 높이에 맞춰 스케일
    for (const k of Object.keys(this.templates)) {
      const bb = new THREE.Box3().setFromObject(this.templates[k]); const sz = new THREE.Vector3(); bb.getSize(sz);
      this.enemyModelH[k] = sz.y > 0.1 ? sz.y : 1.8;
    }
    if (!this.demo) this.loadAllEnemyTemplates(); // enemyTypes 정의 이후 호출(드롭인 GLB 로드)

    this.buildShop();
    this.camTarget.set(0, this.player.position.y + 1.4, 0);
    this.updateCamera(0.016);

    this.bKeyDown = (e) => this.onKey(e, true); this.bKeyUp = (e) => this.onKey(e, false); this.bResize = () => this.resize();
    this.bPDown = (e) => this.onPointerDown(e); this.bPMove = (e) => this.onPointerMove(e); this.bPUp = () => { this.pointerDown = false; }; this.bWheel = (e) => this.onWheel(e);
    this.bLock = () => this.onLockChange();
  }

  private initSharedAssets() {
    this.boltGeo = new THREE.SphereGeometry(0.28, 10, 10);
    this.boltMat = new THREE.MeshStandardMaterial({ color: 0xffe14a, emissive: 0xffb400, emissiveIntensity: 1.8 });
    this.arrowGeo = this.makeArrowGeo();
    this.arrowMat = new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffb020, emissiveIntensity: 1.5, roughness: 0.4 });
    this.spreadGeo = new THREE.SphereGeometry(0.2, 8, 8);
    this.spreadMat = new THREE.MeshStandardMaterial({ color: 0xff9a3c, emissive: 0xff6a00, emissiveIntensity: 1.6 });
    this.laserMat = new THREE.MeshStandardMaterial({ color: 0xff5cf0, emissive: 0xff2ae0, emissiveIntensity: 2 });
    this.flameMat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff4400, emissiveIntensity: 1.8 });
    this.orbGeo = new THREE.SphereGeometry(0.42, 12, 12);
    this.orbMat = new THREE.MeshStandardMaterial({ color: 0x8be9ff, emissive: 0x33c9ff, emissiveIntensity: 1.6 });
    this.xpGeo = new THREE.OctahedronGeometry(0.34);
    this.xpMat = new THREE.MeshStandardMaterial({ color: 0x5dff86, emissive: 0x22cc55, emissiveIntensity: 1.3, flatShading: true });
    this.goldGeo = this.makeCoinGeo();
    this.goldMat = new THREE.MeshStandardMaterial({ color: 0xffd54a, emissive: 0xffb300, emissiveIntensity: 1.2, metalness: 0.45, roughness: 0.28 });
    this.healGeo = this.makeHeartGeo();
    this.healMat = new THREE.MeshStandardMaterial({ color: 0xff3b5c, emissive: 0xff1744, emissiveIntensity: 1.3, roughness: 0.35, flatShading: true });
    this.magnetGeo = this.makeMagnetGeo();
    this.magnetMat = new THREE.MeshStandardMaterial({ color: 0xff4b4b, emissive: 0xd81b1b, emissiveIntensity: 1.1, metalness: 0.4, roughness: 0.4, flatShading: true });
    this.partGeo = new THREE.SphereGeometry(0.14, 6, 6);
    this.ringGeo = new THREE.RingGeometry(0.6, 0.78, 28);
    this.discGeo = new THREE.CircleGeometry(1, 24);
    this.noOutline([this.boltMat, this.arrowMat, this.spreadMat, this.laserMat, this.flameMat, this.orbMat]);
  }
  // 화살 지오메트리 — 자루 + 촉 + 깃 (궁수 투사체)
  private makeArrowGeo(): THREE.BufferGeometry {
    const shaft = new THREE.CylinderGeometry(0.03, 0.03, 0.62, 6); shaft.rotateX(Math.PI / 2);
    const head = new THREE.ConeGeometry(0.075, 0.2, 8); head.rotateX(Math.PI / 2); head.translate(0, 0, 0.4);
    const finA = new THREE.BoxGeometry(0.015, 0.14, 0.14); finA.translate(0, 0.06, -0.28);
    const finB = new THREE.BoxGeometry(0.015, 0.14, 0.14); finB.translate(0, -0.06, -0.28);
    return mergeGeometries([shaft, head, finA, finB], false) ?? shaft;
  }
  // 하트 모양 지오메트리 (생명력 회복 픽업)
  private makeHeartGeo(): THREE.BufferGeometry {
    const s = new THREE.Shape();
    s.moveTo(0, 0.35);
    s.bezierCurveTo(0, 0.55, -0.3, 0.75, -0.55, 0.5);
    s.bezierCurveTo(-0.9, 0.15, -0.5, -0.25, 0, -0.65);
    s.bezierCurveTo(0.5, -0.25, 0.9, 0.15, 0.55, 0.5);
    s.bezierCurveTo(0.3, 0.75, 0, 0.55, 0, 0.35);
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2 });
    geo.center(); geo.scale(0.5, 0.5, 0.5);
    return geo;
  }
  // 서로 다른 지오메트리(인덱스 유무가 섞인)를 안전하게 병합 — 모두 non-indexed로 통일
  private mergeGeos(geos: THREE.BufferGeometry[], fallback: THREE.BufferGeometry): THREE.BufferGeometry {
    const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    const merged = mergeGeometries(nonIndexed, false);
    return merged ?? fallback;
  }
  // 귀여운 금화(코인) 지오메트리 — 테두리 림 + 앞면 별 엠보스
  private makeCoinGeo(): THREE.BufferGeometry {
    const body = new THREE.CylinderGeometry(0.33, 0.33, 0.12, 26); body.rotateX(Math.PI / 2);
    const rim = new THREE.TorusGeometry(0.33, 0.04, 8, 26);
    const s = new THREE.Shape();
    const spikes = 5, outer = 0.17, inner = 0.072;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / (spikes * 2)) * Math.PI * 2 + Math.PI / 2;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
    }
    s.closePath();
    const star = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }); star.translate(0, 0, 0.05);
    return this.mergeGeos([body, rim, star], body);
  }
  // 자석(U자 말굽) 지오메트리
  private makeMagnetGeo(): THREE.BufferGeometry {
    const arc = new THREE.TorusGeometry(0.34, 0.16, 8, 16, Math.PI);
    const legL = new THREE.CylinderGeometry(0.16, 0.16, 0.34, 8); legL.translate(-0.34, -0.17, 0);
    const legR = new THREE.CylinderGeometry(0.16, 0.16, 0.34, 8); legR.translate(0.34, -0.17, 0);
    const merged = this.mergeGeos([arc, legL, legR], arc);
    merged.rotateZ(Math.PI); merged.center();
    return merged;
  }

  // ----- 지형/환경 -----
  private terrainHeight(x: number, z: number): number {
    const t = this.theme, f = t.tFreq;
    // 울퉁불퉁한 베이스 노이즈 (전체적으로 가파르게)
    let h = (Math.sin(x * 0.07 * f) * 3.4 + Math.cos(z * 0.062 * f) * 3.4 + Math.sin((x + z) * 0.045 * f) * 2.8 + Math.sin(x * 0.15) * 1.3 + Math.cos(z * 0.16) * 1.3) * t.tAmp;
    // 스테이지별 지형 특징(산/호수) — 가우시안 돌출/함몰
    for (const ft of t.feats) { const dx = x - ft.x, dz = z - ft.z; h += ft.h * Math.exp(-(dx * dx + dz * dz) / (2 * ft.r * ft.r)); }
    // 맵 끝: 급벽(벽 안쪽으로 가파르게 떨어짐)
    const r = Math.hypot(x, z);
    if (r > ARENA) h -= (r - ARENA) * (r - ARENA) * 0.14;
    return h;
  }
  private inWater(x: number, z: number): boolean {
    for (const w of this.theme.water) { const dx = x - w.x, dz = z - w.z; if (dx * dx + dz * dz < w.r * w.r) return true; }
    return false;
  }
  // 테마별 스타일라이즈드 바닥 텍스처 (캔버스 절차 생성 — 다운로드 불필요)
  private makeGroundTexture(): THREE.Texture {
    const S = 256;
    const cv = document.createElement("canvas"); cv.width = cv.height = S;
    const ctx = cv.getContext("2d")!;
    const base = new THREE.Color(this.theme.ground);
    const dark = base.clone().multiplyScalar(0.78), light = base.clone().multiplyScalar(1.2);
    ctx.fillStyle = `#${base.getHexString()}`; ctx.fillRect(0, 0, S, S);
    // 자연스러운 얼룩(패치)
    for (let i = 0; i < 40; i++) { const x = Math.random() * S, y = Math.random() * S, r = 10 + Math.random() * 40; ctx.globalAlpha = 0.06 + Math.random() * 0.08; ctx.fillStyle = `#${(Math.random() < 0.5 ? dark : light).getHexString()}`; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    // 작은 스페클(결)
    for (let i = 0; i < 2600; i++) { const x = Math.random() * S, y = Math.random() * S, r = 0.4 + Math.random() * 2; ctx.globalAlpha = 0.18 + Math.random() * 0.35; ctx.fillStyle = `#${(Math.random() < 0.5 ? dark : light).getHexString()}`; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    const prop = this.theme.prop;
    if (prop === "cactus" || prop === "rock") { // 사막/황야: 모래 물결
      ctx.strokeStyle = `#${dark.getHexString()}`; ctx.lineWidth = 1; ctx.globalAlpha = 0.15;
      for (let y = 0; y < S; y += 7) { ctx.beginPath(); for (let x = 0; x <= S; x += 6) { const yy = y + Math.sin(x * 0.12 + y) * 2.2; if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); } ctx.stroke(); }
    } else if (prop === "ice" || prop === "crystal") { // 설원/수정: 반짝임
      for (let i = 0; i < 140; i++) { ctx.globalAlpha = 0.3 + Math.random() * 0.5; ctx.fillStyle = "#ffffff"; ctx.fillRect(Math.random() * S, Math.random() * S, 1.4, 1.4); }
    } else if (prop === "lavarock") { // 용암지대: 균열 발광
      ctx.strokeStyle = "#ff6a2a"; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.35;
      for (let i = 0; i < 18; i++) { ctx.beginPath(); let x = Math.random() * S, y = Math.random() * S; ctx.moveTo(x, y); for (let s = 0; s < 5; s++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; ctx.lineTo(x, y); } ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(ARENA / 3, ARENA / 3); tex.anisotropy = 4;
    return tex;
  }
  // 그라데이션 하늘돔 + 빛나는 태양 (스타일라이즈드)
  private buildSky() {
    const top = new THREE.Color(this.theme.sky);
    const bottom = new THREE.Color(this.theme.fog);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: top }, bottom: { value: bottom }, expo: { value: 0.65 } },
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 top; uniform vec3 bottom; uniform float expo; varying vec3 vP; void main(){ float h = pow(max(normalize(vP).y, 0.0), expo); gl_FragColor = vec4(mix(bottom, top, h), 1.0); }",
    });
    this.noOutline(skyMat);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(ARENA * 3.2, 32, 16), skyMat);
    sky.frustumCulled = false; this.envGroup.add(sky);
    // 빛나는 태양 (Bloom으로 발광) + 헤일로
    const sunCol = this.themeIndex === 3 ? 0xff7a3a : this.themeIndex === 2 ? 0xffffff : 0xfff2c0;
    const d = this.sun.position.clone().normalize().multiplyScalar(ARENA * 2.6);
    const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(15, 24, 24), new THREE.MeshBasicMaterial({ color: sunCol, fog: false }));
    sunMesh.position.copy(d); this.noOutline(sunMesh.material as THREE.Material); this.envGroup.add(sunMesh);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(28, 24, 24), new THREE.MeshBasicMaterial({ color: sunCol, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    halo.position.copy(d); this.noOutline(halo.material as THREE.Material); this.envGroup.add(halo);
    this.buildClouds();
  }
  // 하늘 구름 — 테마색으로 은은히 물든 로우폴리 뭉게구름. cloudGroup을 통째로 천천히 회전시켜 드리프트.
  private buildClouds() {
    const group = new THREE.Group();
    // 눈/수정/고목은 살짝 푸르게·회색, 용암은 잿빛 주황, 나머지는 밝은 흰색
    const tint = new THREE.Color(this.theme.sky).lerp(new THREE.Color(0xffffff), 0.86);
    if (this.themeIndex === 3) tint.setHex(0xb59a86); // 용암: 밝은 화산재 구름
    const emiss = this.themeIndex === 3 ? 0x5a443a : 0x6a7688; // 살짝 자체발광 → 그늘진 아랫면도 또렷(하지만 과발광 X)
    const puffMat = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, metalness: 0, emissive: new THREE.Color(emiss), flatShading: true, fog: false });
    this.noOutline(puffMat);
    const puff = new THREE.IcosahedronGeometry(1, 1);
    const RING = ARENA * 2.2; // 스카이돔(ARENA*3.2) 안쪽
    const count = 16;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const rad = RING * (0.78 + Math.random() * 0.36);
      const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad;
      const cy = ARENA * (0.32 + Math.random() * 0.8); // 넓은 고도 분포 → 카메라 각도 무관 일부는 하늘에 보임
      const cloud = new THREE.Group(); cloud.position.set(cx, cy, cz);
      const blobs = 5 + Math.floor(Math.random() * 4);
      const base = 32 + Math.random() * 30;
      for (let j = 0; j < blobs; j++) {
        const m = new THREE.Mesh(puff, puffMat);
        m.position.set((Math.random() - 0.5) * base * 2.4, (Math.random() - 0.5) * base * 0.5, (Math.random() - 0.5) * base * 1.2);
        const s = base * (0.6 + Math.random() * 0.7);
        m.scale.set(s, s * 0.62, s); m.castShadow = false; m.receiveShadow = false;
        cloud.add(m);
      }
      cloud.lookAt(0, cy, 0); // 살짝 중심을 향하게(납작면이 아래로)
      group.add(cloud);
    }
    this.cloudGroup = group; this.envGroup.add(group);
  }
  private buildEnvironment() {
    // 기존 환경 정리
    this.envGroup.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry?.dispose(); const mm = m.material; if (Array.isArray(mm)) mm.forEach((x) => x.dispose()); else mm?.dispose(); } });
    this.envGroup.clear();
    this.scene.background = new THREE.Color(this.theme.fog);
    // 테마별 안개(near/far) — 늪·용암은 짙게, 사막·초원은 멀리까지
    const fogND: [number, number][] = [[130, 360], [155, 400], [95, 280], [60, 210], [50, 185], [75, 235], [85, 255], [120, 340]];
    const [fn, ff] = fogND[this.themeIndex] ?? [110, 300];
    this.scene.fog = new THREE.Fog(this.theme.fog, fn, ff);
    this.buildSky();
    // 테마별 조명 보정
    this.hemi.color.setHex(this.theme.sky); this.hemi.groundColor.setHex(this.theme.ground); this.hemi.intensity = 0.95;
    this.sun.color.setHex(this.themeIndex === 3 ? 0xffb080 : this.themeIndex === 2 ? 0xeaf4ff : 0xfff3df);
    this.sun.intensity = this.themeIndex === 3 ? 1.2 : 1.55;
    // 지형 (넓게)
    const SIZE = ARENA * 2 + 60;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, 240, 240);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, this.terrainHeight(pos.getX(i), -pos.getY(i)));
    geo.computeVertexNormals();
    // 버텍스 음영 — 낮은 곳은 어둡게, 높은 곳은 밝게/강조색 섞어 입체감
    const gcol = new THREE.Color(this.theme.ground);
    const low = gcol.clone().multiplyScalar(0.62);
    const high = gcol.clone().lerp(new THREE.Color(this.theme.accent), 0.14);
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp((pos.getZ(i) + 7) / 26, 0, 1);
      const c = low.clone().lerp(high, t);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const terrainMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, vertexColors: true });
    terrainMat.map = this.makeGroundTexture(); // 스타일라이즈드 바닥결
    this.noOutline(terrainMat);
    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.rotation.x = -Math.PI / 2; terrain.receiveShadow = true; this.envGroup.add(terrain);
    this.terrainMesh = terrain; // 폴백 지형 — Blender GLB 로드 시 교체
    // 물/용암 (호수)
    for (const w of this.theme.water) {
      const isLava = (w.color & 0xff0000) >= 0xcc0000 && (w.color & 0x00ff00) < 0x8000;
      const wmat = new THREE.MeshStandardMaterial({ color: w.color, transparent: true, opacity: isLava ? 0.9 : 0.78, roughness: 0.2, metalness: 0.1, emissive: isLava ? 0xff3a00 : 0x0a2a40, emissiveIntensity: isLava ? 0.8 : 0.25 });
      this.noOutline(wmat);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(w.r, 40), wmat);
      disc.rotation.x = -Math.PI / 2; disc.position.set(w.x, w.y, w.z); this.envGroup.add(disc);
    }
    // 맵 끝 고정 벽 (아주 높은 돌벽) — 바닥 깊이 아래(-18)까지 내려 파인 곳도 모두 막음
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x6b6256, roughness: 1, flatShading: true, side: THREE.DoubleSide });
    const WALL_H = 56, WALL_Y = 10; // 상단 +38, 하단 -18
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA + 2, ARENA + 2, WALL_H, 128, 1, true), wallMat);
    wall.position.y = WALL_Y; wall.receiveShadow = true; this.envGroup.add(wall);
    // 안쪽 보조 벽(이중) — 틈/파인 지면 완전 차단
    const wall2 = new THREE.Mesh(new THREE.CylinderGeometry(ARENA - 1, ARENA - 1, WALL_H, 128, 1, true), wallMat);
    wall2.position.y = WALL_Y; this.envGroup.add(wall2);
    // 벽 위 성가퀴(merlon)
    const merlonMat = new THREE.MeshStandardMaterial({ color: this.theme.accent, emissive: this.theme.accent, emissiveIntensity: 0.35, flatShading: true });
    const merlonGeo = new THREE.BoxGeometry(3.2, 3.4, 1.8);
    const topY = WALL_Y + WALL_H / 2 - 1;
    for (let i = 0; i < 80; i++) { const a = (i / 80) * Math.PI * 2, x = Math.cos(a) * (ARENA + 2), z = Math.sin(a) * (ARENA + 2); const m = new THREE.Mesh(merlonGeo, merlonMat); m.position.set(x, topY, z); m.rotation.y = -a; m.castShadow = true; this.envGroup.add(m); }
    // 프롭/장식 — 별도 그룹(propGroup)에 담아 CC0 3D 에셋 로드 시 교체
    this.propGroup = new THREE.Group(); this.envGroup.add(this.propGroup);
    this.spawnProps(false); // 우선 도형 프롭(즉시 표시·폴백)
    this.envStandardize(this.envGroup); // 환경은 리얼 PBR(툰X)
    this.ensureEnvModels(); // CC0 자연 3D 에셋 로드 → 교체
    this.ensureTerrainModel(); // Blender 고퀄 지형 GLB 로드 → 절차적 지형 교체
    this.ensureGroundCover(); // 테마별 초밀도 지면 커버(InstancedMesh)
  }
  // 테마별 지면 커버(잔디/자갈/잉걸/결정). 각 항목 = InstancedMesh 1개(draw call 1). basic=발광(블룸).
  private groundCoverCfg(): { asset: string; count: number; tint: number; scale: [number, number]; basic?: boolean }[] {
    switch (this.themeIndex) {
      case 0: return [{ asset: "bl_grassblade", count: 135000, tint: 0xffffff, scale: [0.9, 1.8] }];                                   // 초원: 울창한 잔디
      case 1: return [{ asset: "bl_grassblade", count: 22000, tint: 0xc3a85c, scale: [0.55, 1.0] }, { asset: "bl_pebble", count: 16000, tint: 0xd8c48a, scale: [0.7, 1.5] }]; // 사막: 마른풀+모래자갈
      case 2: return [{ asset: "bl_grassblade", count: 10000, tint: 0xb6bcae, scale: [0.5, 0.9] }, { asset: "bl_pebble", count: 9000, tint: 0xe6edf4, scale: [0.6, 1.2] }];    // 설원: 성긴 마른풀+눈알갱이
      case 3: return [{ asset: "bl_ember", count: 18000, tint: 0xffffff, scale: [0.5, 1.1], basic: true }, { asset: "bl_pebble", count: 12000, tint: 0x3a2a22, scale: [0.5, 1.0] }]; // 용암: 빛나는 잉걸+검은돌
      case 4: return [{ asset: "bl_grassblade", count: 95000, tint: 0x9ec47e, scale: [0.9, 1.6] }];                                    // 늪: 어두운 잔디
      case 5: return [{ asset: "bl_shard", count: 19000, tint: 0xffffff, scale: [0.55, 1.2], basic: true }, { asset: "bl_pebble", count: 9000, tint: 0x6c7088, scale: [0.5, 1.0] }]; // 수정: 작은 결정+돌
      case 6: return [{ asset: "bl_grassblade", count: 62000, tint: 0xcabf78, scale: [0.85, 1.4] }, { asset: "bl_pebble", count: 9000, tint: 0x7c6a4e, scale: [0.5, 1.1] }];   // 고목: 마른풀+돌
      case 7: return [{ asset: "bl_grassblade", count: 24000, tint: 0xc2a868, scale: [0.55, 1.0] }, { asset: "bl_pebble", count: 18000, tint: 0x9a8260, scale: [0.6, 1.4] }];  // 황야: 마른풀+자갈
      default: return [];
    }
  }
  // 테마별 지면 커버를 InstancedMesh로 한 번에 — 지면을 '맨바닥'이 아니라 특색 있는 지면으로
  private async ensureGroundCover() {
    const covers = this.groundCoverCfg();
    if (!covers.length) return;
    const token = ++this.grassToken;
    for (const c of covers) {
      const tpl = await loadInstanceTemplate(c.asset);
      if (this.destroyed || token !== this.grassToken) return;
      if (!tpl) continue;
      const mat = c.basic
        ? new THREE.MeshBasicMaterial({ color: c.tint, vertexColors: true })               // 발광(unlit) → 블룸
        : new THREE.MeshStandardMaterial({ color: c.tint, vertexColors: true, roughness: 0.95, metalness: 0.0 });
      this.noOutline(mat);
      const inst = new THREE.InstancedMesh(tpl.geometry, mat, c.count);
      inst.receiveShadow = !c.basic; inst.castShadow = false; inst.frustumCulled = false;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
      let n = 0;
      for (let i = 0; i < c.count; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * (ARENA - 4);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (this.inWater(x, z)) continue;
        const s = c.scale[0] + Math.random() * (c.scale[1] - c.scale[0]);
        q.setFromAxisAngle(UP, Math.random() * Math.PI * 2);
        pos.set(x, this.terrainHeight(x, z) - 0.04, z);
        scl.set(s, s * (0.85 + Math.random() * 0.4), s);
        m.compose(pos, q, scl); inst.setMatrixAt(n, m);
        const t = 0.84 + Math.random() * 0.3; col.setRGB(t, t, t); inst.setColorAt(n, col); // 밝기 변화
        n++;
      }
      inst.count = n;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.envGroup.add(inst);
    }
  }
  // 테마별 Blender 지형 GLB 로드 후 절차적 지형 평면을 교체(없으면 폴백 유지)
  private async ensureTerrainModel() {
    const token = ++this.terrainToken;
    const name = TERRAIN_FILES[this.themeIndex];
    let root: THREE.Object3D | null = null;
    try { root = await loadTerrainModel(name); } catch { root = null; }
    if (!root) return; // 폴백: 절차적 지형 유지
    if (this.destroyed || token !== this.terrainToken) return;
    // 외곽선: 넓은 지형 메시는 끄고(노이즈성 외곽선 방지), 바위는 유지해 스타일 강조
    root.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      m.receiveShadow = true;
      if (m.name.startsWith("terrain")) this.noOutline(m.material as THREE.Material | THREE.Material[]);
      else m.castShadow = true;
    });
    this.envStandardize(root); // 지형 리얼 PBR(툰 밴딩 제거)
    this.envGroup.add(root);
    // 기존 절차적 지형 제거
    const old = this.terrainMesh as THREE.Mesh | undefined;
    if (old) { this.envGroup.remove(old); old.geometry?.dispose(); const mm = old.material; if (Array.isArray(mm)) mm.forEach((x) => x.dispose()); else (mm as THREE.Material)?.dispose(); }
    this.terrainMesh = root;
  }
  // 테마별 사용할 Blender 생성 프롭 (big=나무/큰것, deco=풀/꽃/돌 등). public/models/env/bl_*.glb
  private themeAssets(): { big: string[]; deco: string[] } {
    switch (this.themeIndex) {
      case 0: return { big: ["bl_tree1", "bl_tree2", "bl_tree3", "bl_pine1", "bl_bush2", "bl_rockbig1"], deco: ["bl_grass1", "bl_grass2", "bl_grass_big", "bl_flowerpatch", "bl_flowerY", "bl_rock1", "bl_rock2", "bl_mushroom1"] };
      case 1: return { big: ["bl_palm1", "bl_cactus1", "bl_dead1"], deco: ["bl_rock1", "bl_rock2", "bl_grass_dry", "bl_stump1"] };
      case 2: return { big: ["bl_pine_snow", "bl_tree_snow", "bl_dead2"], deco: ["bl_rock1", "bl_ice1", "bl_grass_dry"] };
      case 3: return { big: ["bl_dead1", "bl_deadbig1", "bl_dead2"], deco: ["bl_lava1", "bl_lavabig1", "bl_lava1"] };
      case 4: return { big: ["bl_tree1", "bl_tree3", "bl_dead1", "bl_bush1", "bl_rockbig1"], deco: ["bl_mushroom1", "bl_mushroom2", "bl_grass_big", "bl_grass1", "bl_rock1", "bl_bush2"] };
      case 5: return { big: ["bl_crystalbig1", "bl_crystaltall1", "bl_crystalbig1"], deco: ["bl_crystal1", "bl_ice1", "bl_rock1"] };
      case 6: return { big: ["bl_deadbig1", "bl_tree1", "bl_tree3", "bl_dead1"], deco: ["bl_grass_big", "bl_grass1", "bl_rock1", "bl_mushroom1", "bl_stump1"] };
      case 7: return { big: ["bl_dead2", "bl_deadbig1", "bl_rockbig2"], deco: ["bl_rock1", "bl_rock2", "bl_grass_dry", "bl_stump1"] };
      default: return { big: ["bl_tree1", "bl_tree2"], deco: ["bl_grass1", "bl_rock1", "bl_flowerY"] };
    }
  }
  private envScale(name: string): number {
    const r = (a: number, b: number) => a + Math.random() * (b - a);
    if (/palm/.test(name)) return r(4.2, 5.6);
    if (/tree|pine|dead/.test(name)) return r(3.6, 5.8);
    if (/cactus/.test(name)) return r(3.0, 4.2);
    if (/rockbig/.test(name)) return r(2.2, 3.4);
    if (/crystalbig|crystaltall/.test(name)) return r(2.6, 4.0);
    if (/bush/.test(name)) return r(1.6, 2.6);
    if (/stump/.test(name)) return r(1.2, 2.0);
    if (/lava/.test(name)) return r(0.9, 1.8);
    if (/rock/.test(name)) return r(0.8, 1.5);
    if (/crystal|ice/.test(name)) return r(0.9, 1.8);
    if (/flower|mushroom/.test(name)) return r(0.5, 0.95);
    return r(0.7, 1.45); // grass
  }
  // 프롭 배치 — useGLB면 CC0 모델 복제, 아니면 도형 폴백
  private spawnProps(useGLB: boolean) {
    const pg = this.propGroup; if (!pg) return;
    for (let i = pg.children.length - 1; i >= 0; i--) pg.remove(pg.children[i]);
    this.colliders = []; // 테마마다 재구성
    const assets = this.themeAssets();
    const bigOk = useGLB && assets.big.some((n) => this.envCache.has(n));
    const decoOk = useGLB && assets.deco.some((n) => this.envCache.has(n));
    // 큰 프롭 (넓어진 맵에 맞춰 밀도↑)
    for (let i = 0; i < (bigOk ? 230 : 220); i++) {
      const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * (ARENA - 12); const x = Math.cos(a) * r, z = Math.sin(a) * r; if (this.inWater(x, z)) continue;
      let obj: THREE.Object3D;
      if (bigOk) { const name = assets.big[Math.floor(Math.random() * assets.big.length)]; const tpl = this.envCache.get(name); if (!tpl) continue; const s = this.envScale(name); obj = tpl.clone(true); obj.scale.setScalar(s); this.registerCollider(name, x, z, this.terrainHeight(x, z), s); }
      else { obj = this.buildProp(); obj.scale.setScalar(0.8 + Math.random()); }
      obj.position.set(x, this.terrainHeight(x, z), z); obj.rotation.y = Math.random() * Math.PI * 2; pg.add(obj);
    }
    // 바닥 장식
    for (let i = 0; i < (decoOk ? 380 : 400); i++) {
      const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * (ARENA - 8); const x = Math.cos(a) * r, z = Math.sin(a) * r; if (this.inWater(x, z)) continue;
      let obj: THREE.Object3D;
      if (decoOk) { const name = assets.deco[Math.floor(Math.random() * assets.deco.length)]; const tpl = this.envCache.get(name); if (!tpl) continue; const s = this.envScale(name); obj = tpl.clone(true); obj.scale.setScalar(s); this.registerCollider(name, x, z, this.terrainHeight(x, z), s); }
      else { obj = this.buildGroundDeco(); obj.scale.setScalar(0.8 + Math.random() * 0.7); }
      obj.position.set(x, this.terrainHeight(x, z), z); obj.rotation.y = Math.random() * Math.PI * 2; pg.add(obj);
    }
    if (useGLB) this.envStandardize(pg); // 프롭 리얼 PBR(툰X, 외곽선X)
  }
  // 테마 에셋 로드 후 프롭을 GLB로 교체 (데모/메뉴 배경·프리뷰에서도 로드)
  private async ensureEnvModels() {
    const token = ++this.envToken;
    const assets = this.themeAssets();
    const names = [...new Set([...assets.big, ...assets.deco])].filter((n) => !this.envCache.has(n));
    for (const n of names) {
      try { const m = await loadEnvModel(n); if (m) this.envCache.set(n, m); } catch { /* skip */ }
      if (this.destroyed || token !== this.envToken) return; // 파괴/테마변경 시 중단
    }
    if (this.destroyed || token !== this.envToken) return;
    this.spawnProps(true);
  }

  // ----- 생명주기 -----
  start() {
    window.addEventListener("resize", this.bResize);
    if (!this.demo) {
      window.addEventListener("keydown", this.bKeyDown); window.addEventListener("keyup", this.bKeyUp);
      const el = this.renderer.domElement;
      el.addEventListener("pointerdown", this.bPDown); el.addEventListener("pointermove", this.bPMove);
      window.addEventListener("pointerup", this.bPUp); el.addEventListener("wheel", this.bWheel, { passive: false });
      document.addEventListener("pointerlockchange", this.bLock);
    } else {
      this.camPitch = 0.72; this.camDist = 30; // 데모: 전경을 넓게
    }
    this.lastT = performance.now(); this.pushHud(); this.loop(this.lastT);
  }
  destroy() {
    this.destroyed = true;
    this.charAnim?.dispose(); this.charAnim = null;
    cancelAnimationFrame(this.raf);
    this.unlockPointer();
    window.removeEventListener("keydown", this.bKeyDown); window.removeEventListener("keyup", this.bKeyUp); window.removeEventListener("resize", this.bResize);
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.bPDown); el.removeEventListener("pointermove", this.bPMove);
    window.removeEventListener("pointerup", this.bPUp); el.removeEventListener("wheel", this.bWheel);
    document.removeEventListener("pointerlockchange", this.bLock);
    for (const n of this.fxNodes) n.remove(); this.fxNodes = [];
    for (const m of this.meteors) this.scene.remove(m.mesh); this.meteors = [];
    this.composer.dispose();
    this.renderer.dispose(); el.remove();
  }
  private lockPointer() {
    // 락 해제 직후 ~1.4초는 브라우저가 재획득을 거부함 → 쿨다운으로 시도 자체를 건너뜀
    if (performance.now() - this.lastUnlockT < 1400) return;
    try {
      const r = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (r && typeof r.then === "function") r.catch(() => { /* 재획득 불가 — 무시 */ });
    } catch { /* ignore */ }
  }
  private unlockPointer() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch { /* ignore */ } }
  private isPointerLocked() { return typeof document !== "undefined" && document.pointerLockElement === this.renderer.domElement; }
  // 잠금이 예기치 않게 풀리면(ESC/포커스 이탈) 일시정지
  private onLockChange() { if (!this.isPointerLocked()) { this.lastUnlockT = performance.now(); if (this.mode === "playing") this.togglePause(); } }
  private resize() { const w = this.host.clientWidth, h = this.host.clientHeight; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h); this.outline.setSize(w, h); this.composer.setSize(w, h); this.bloom.setSize(w, h); }
  // Bloom(글로우) 포스트프로세싱 파이프라인 — 툰 외곽선 렌더 → 발광 합성 → 출력
  private setupPostFx(w: number, h: number) {
    const dpr = this.renderer.getPixelRatio();
    // HalfFloat + MSAA(4x) 렌더타겟 — HDR 발광 + 안티앨리어싱 유지
    const rt = new THREE.WebGLRenderTarget(Math.floor(w * dpr), Math.floor(h * dpr), { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setSize(w, h);
    this.composer.addPass(new OutlineRenderPass(this.outline, this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.72, 0.6, 0.78); // strength, radius, threshold
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  // ----- 입력 -----
  private onKey(e: KeyboardEvent, down: boolean) {
    this.sfx.ensure();
    if (e.code === "Escape") { if (down) this.togglePause(); return; }
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") { this.sprintHeld = down; return; }
    if (e.code === "Space") { e.preventDefault(); if (down) this.jumpQueued = true; return; }
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) { e.preventDefault(); if (down) this.keys.add(k); else this.keys.delete(k); }
  }
  private onPointerDown(e: PointerEvent) { this.pointerDown = true; this.lastPX = e.clientX; this.lastPY = e.clientY; this.sfx.ensure(); if (this.mode === "playing") this.lockPointer(); }
  private onPointerMove(e: PointerEvent) {
    const locked = this.isPointerLocked();
    let dx: number, dy: number;
    if (locked) { dx = e.movementX; dy = e.movementY; }
    else {
      dx = e.clientX - this.lastPX; dy = e.clientY - this.lastPY;
      this.lastPX = e.clientX; this.lastPY = e.clientY;
      if (e.pointerType === "touch" && !this.pointerDown) return; // 터치는 드래그만, 마우스는 이동만으로 회전
    }
    if (this.camLocked) return;
    dx = Math.max(-80, Math.min(80, dx)); dy = Math.max(-80, Math.min(80, dy));
    const base = (locked ? 0.0022 : 0.005) * this.camSensitivity;
    this.camYaw -= dx * base;
    this.camPitch = Math.max(0.25, Math.min(1.45, this.camPitch - dy * base));
  }
  private onWheel(e: WheelEvent) { e.preventDefault(); this.camDist = Math.max(10, Math.min(54, this.camDist + Math.sign(e.deltaY) * 2)); }

  setMove(x: number, z: number) { this.joyX = x; this.joyZ = z; this.sfx.ensure(); }
  pressJump() { this.jumpQueued = true; this.sfx.ensure(); }
  setCameraLocked(b: boolean) { this.camLocked = b; }
  isCameraLocked() { return this.camLocked; }

  chooseUpgrade(id: string) { if (this.mode !== "levelup") return; this.applyUpgrade(id); this.mode = "playing"; this.lastT = performance.now(); this.tryLevelUp(); if (this.mode === "playing") this.lockPointer(); this.pushHud(); }
  togglePause() {
    const now = performance.now(); if (now - this.lastPauseToggle < 200) return; this.lastPauseToggle = now;
    if (this.mode === "playing") { this.mode = "paused"; this.unlockPointer(); this.cb.onPause(true); }
    else if (this.mode === "paused") this.resume();
  }
  resume() { if (this.mode !== "paused") return; this.mode = "playing"; this.lastT = performance.now(); this.keys.clear(); this.joyX = 0; this.joyZ = 0; this.sprintHeld = false; this.cb.onPause(false); this.lockPointer(); }
  setSensitivity(v: number) { this.camSensitivity = Math.max(0.2, Math.min(3, v)); }
  getGold() { return this.gold; }
  getShopItems(): ShopItem[] { return this.shop.map((s) => ({ id: s.id, title: s.title, icon: s.icon, description: s.desc, cost: Math.round(s.base * (s.level + 1)), level: s.level, maxLevel: s.max })); }
  buyShopItem(id: string): boolean { const it = this.shop.find((s) => s.id === id); if (!it || it.level >= it.max) return false; const cost = Math.round(it.base * (it.level + 1)); if (this.gold < cost) return false; this.gold -= cost; it.level++; it.apply(); this.sfx.blip(660, 0.08, "square", 0.05); this.pushHud(); return true; }

  // ----- 루프 -----
  private loop = (t: number) => {
    this.raf = requestAnimationFrame(this.loop);
    let dt = (t - this.lastT) / 1000; this.lastT = t; if (dt > 0.05) dt = 0.05;
    if (this.mode === "playing") { this.update(dt); this.hudAccum += dt; if (this.hudAccum >= 0.1) { this.hudAccum = 0; this.pushHud(); } }
    this.updateCamera(dt); this.composer.render();
  };
  private update(dt: number) {
    this.time += dt; if (this.invuln > 0) this.invuln -= dt; if (this.shootSfxCd > 0) this.shootSfxCd -= dt; if (this.hitTextCd > 0) this.hitTextCd -= dt;
    if (this.demo) this.demoPilot(dt);
    this.updatePlayer(dt); this.updateSpawns(dt); this.updateWeapons(dt);
    this.updateProjectiles(dt); this.updateEnemies(dt); this.updateShocks(dt); this.updatePickups(dt);
    this.updatePortal(dt); this.updateChests(dt); this.updateParticles(dt); this.updateRings(dt); this.updateSlashes(dt); this.updateHitTexts(dt);
    this.updateAbilities(dt);
    if (this.cloudGroup) this.cloudGroup.rotation.y += dt * 0.004; // 구름 드리프트
    if (this.hp <= 0 && !this.demo) this.endGame();
  }
  // 데모(메뉴 배경) 자동 조종: 천천히 배회 + 카메라 회전 + 무적
  private demoPilot(dt: number) {
    this.camYaw += dt * 0.18;
    this.demoTurnCd -= dt;
    if (this.demoTurnCd <= 0) { this.demoTurnCd = 1.5 + Math.random() * 2; this.demoDir = Math.random() * Math.PI * 2; }
    this.joyX = Math.sin(this.demoDir) * 0.7; this.joyZ = Math.cos(this.demoDir) * 0.7;
    this.hp = this.maxHp; // 무적
  }

  // ----- 플레이어 -----
  private updatePlayer(dt: number) {
    const fwd = new THREE.Vector3(); this.camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    let ix = 0, iz = 0;
    if (this.keys.has("w") || this.keys.has("arrowup")) iz += 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) iz -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) ix += 1;
    if (this.keys.has("a") || this.keys.has("arrowleft")) ix -= 1;
    ix += this.joyX; iz += this.joyZ;
    const move = new THREE.Vector3().addScaledVector(fwd, iz).addScaledVector(right, ix);
    const moving = move.lengthSq() > 0.0004;
    this.movingNow = moving;
    // 질주(Shift) + 스태미나
    this.sprinting = this.sprintHeld && moving && this.stamina > 0.02;
    if (this.sprinting) this.stamina = Math.max(0, this.stamina - dt * 0.5);
    else this.stamina = Math.min(1, this.stamina + dt * 0.35);
    const spd = this.moveSpeed * (this.sprinting ? 1.7 : 1);
    if (moving) {
      move.normalize();
      this.player.position.x += move.x * spd * dt; this.player.position.z += move.z * spd * dt;
      const maxR = ARENA - 2; const r = Math.hypot(this.player.position.x, this.player.position.z);
      if (r > maxR) { this.player.position.x *= maxR / r; this.player.position.z *= maxR / r; }
      const target = Math.atan2(move.x, move.z);
      this.playerAngle = this.lerpAngle(this.playerAngle, target, Math.min(1, 14 * dt));
      this.charRoot.rotation.y = this.playerAngle;
    }
    if (this.jumpQueued) {
      if (this.grounded) { this.velY = this.jumpForce; this.grounded = false; this.jumpsUsed = 1; this.sfx.blip(300, 0.12, "sine", 0.05); }
      else if (this.jumpsUsed < this.maxJumps) { this.velY = this.jumpForce * 0.95; this.jumpsUsed++; this.sfx.blip(440, 0.12, "sine", 0.05); } // 2단(이상) 점프
    }
    this.jumpQueued = false; this.velY -= this.gravity * dt; this.jumpY += this.velY * dt;
    if (this.jumpY <= 0) {
      this.jumpY = 0; this.velY = 0; this.grounded = true; this.jumpsUsed = 0;
    }
    // 지형물 충돌: 수평 차단 + 바위 위 올라서기(support=상단 높이). footY=이전 프레임 발 높이
    const support = this.resolveCollision(this.player.position.y);
    { const mr = ARENA - 2, rr = Math.hypot(this.player.position.x, this.player.position.z); if (rr > mr) { this.player.position.x *= mr / rr; this.player.position.z *= mr / rr; } }
    const groundH = Math.max(this.terrainHeight(this.player.position.x, this.player.position.z), support);
    this.player.position.y = groundH + this.jumpY;
    this.animateCharacter(dt, moving);
    // 공격 펀치 모션 (도형 모델일 때만 — 실제 모델은 공격 애니메이션 사용)
    if (this.attackSwing > 0) {
      this.attackSwing = Math.max(0, this.attackSwing - dt * 5);
      if (!this.charAnim) { const punch = -this.attackSwing * 1.5; this.armR.rotation.x += punch; this.armL.rotation.x += punch * 0.4; }
    }
    // 오라 회전 + 맥동
    this.auraA.rotation.z += dt * 1.2; this.auraB.rotation.z -= dt * 1.8;
    const pulse = 0.32 + Math.sin(this.time * 4) * 0.12;
    (this.auraA.material as THREE.MeshBasicMaterial).opacity = pulse;
    (this.auraB.material as THREE.MeshBasicMaterial).opacity = pulse + 0.06;
    const sc = this.sprinting ? 1.15 : 1; this.auraA.scale.setScalar(sc); this.auraB.scale.setScalar(sc);
    // 보호막 돔
    if (this.shieldDome) {
      const on = this.shield > 0;
      this.shieldDome.visible = on;
      if (on) { this.shieldDome.rotation.y += dt * 1.6; this.shieldDome.rotation.x += dt * 0.7; (this.shieldDome.material as THREE.MeshBasicMaterial).opacity = 0.22 + Math.sin(this.time * 6) * 0.07; }
    }
  }
  private animateCharacter(dt: number, moving: boolean) {
    // 실제 모델이 로드됐으면 스켈레탈 애니메이션으로 구동
    if (this.charAnim) {
      this.charAnim.update(dt);
      this.charAnim.setAirborne(!this.grounded);
      this.charAnim.setLocomotion(moving && this.grounded);
      return;
    }
    const L = THREE.MathUtils.lerp;
    if (!this.grounded) {
      this.legL.rotation.x = L(this.legL.rotation.x, -0.7, 0.2); this.legR.rotation.x = L(this.legR.rotation.x, 0.6, 0.2);
      this.armL.rotation.x = L(this.armL.rotation.x, -2, 0.2); this.armR.rotation.x = L(this.armR.rotation.x, -2, 0.2);
      this.bodyGroup.rotation.x = L(this.bodyGroup.rotation.x, -0.1, 0.2); this.charRoot.position.y = L(this.charRoot.position.y, 0.1, 0.2); return;
    }
    if (moving) {
      this.runPhase += dt * 9; const s = Math.sin(this.runPhase);
      this.armL.rotation.x = s; this.armR.rotation.x = -s; this.legL.rotation.x = -s * 0.75; this.legR.rotation.x = s * 0.75;
      this.charRoot.position.y = Math.abs(s) * 0.16; this.charRoot.rotation.z = Math.sin(this.runPhase * 0.5) * 0.05;
      this.bodyGroup.rotation.x = L(this.bodyGroup.rotation.x, 0.22, 0.15);
    } else {
      const b = Math.sin(this.time * 2) * 0.03;
      this.armL.rotation.x = L(this.armL.rotation.x, b, 0.1); this.armR.rotation.x = L(this.armR.rotation.x, -b, 0.1);
      this.legL.rotation.x = L(this.legL.rotation.x, 0, 0.1); this.legR.rotation.x = L(this.legR.rotation.x, 0, 0.1);
      this.charRoot.position.y = L(this.charRoot.position.y, 0, 0.1); this.charRoot.rotation.z = L(this.charRoot.rotation.z, 0, 0.1);
      this.bodyGroup.rotation.x = L(this.bodyGroup.rotation.x, 0.05, 0.1);
    }
  }
  private updateCamera(dt: number) {
    const goal = new THREE.Vector3(this.player.position.x, this.player.position.y + 1.4, this.player.position.z);
    const t = 1 - Math.exp(-this.camFollow * dt);
    this.camTarget.lerp(goal, t);
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    this.camera.position.set(
      this.camTarget.x + this.camDist * cp * Math.sin(this.camYaw),
      this.camTarget.y + this.camDist * sp,
      this.camTarget.z + this.camDist * cp * Math.cos(this.camYaw)
    );
    // 벽/지형 통과 방지: 카메라를 아레나 안쪽 + 지면 위로 고정
    const camR = Math.hypot(this.camera.position.x, this.camera.position.z);
    const maxR = ARENA - 2.5;
    if (camR > maxR) { const f = maxR / camR; this.camera.position.x *= f; this.camera.position.z *= f; }
    const minY = this.terrainHeight(this.camera.position.x, this.camera.position.z) + 1.6;
    if (this.camera.position.y < minY) this.camera.position.y = minY;
    if (this.camShake > 0) { // 타격 임팩트 흔들림
      const k = this.camShake;
      this.camera.position.x += (Math.random() - 0.5) * k; this.camera.position.y += (Math.random() - 0.5) * k; this.camera.position.z += (Math.random() - 0.5) * k;
      this.camShake = Math.max(0, this.camShake - dt * 3.5);
    }
    this.camera.lookAt(this.camTarget);
    // 태양(그림자)이 플레이어를 따라오도록
    this.sun.position.set(this.player.position.x + 24, this.player.position.y + 42, this.player.position.z + 18);
    this.sun.target.position.copy(this.player.position); this.sun.target.updateMatrixWorld();
  }

  // ----- 스폰 -----
  private updateSpawns(dt: number) {
    if (this.preview) { this.setupPreview(); return; } // DEV 프리뷰: 자동 스폰 대신 고정 배치
    if (!this.boss && !this.portal && this.time >= this.nextBossTime) { this.spawnBoss(); this.nextBossTime = this.time + 9999; }
    if (this.time >= this.nextMiniTime && !this.portal) { this.spawnMiniBoss(); this.nextMiniTime = this.time + 20; }
    // 엘리트 고블린(실제 3D 모델) — 가끔 1마리씩, 최대 3마리
    if (this.goblinTpl && this.time >= this.nextGoblinTime && !this.portal && this.enemies.filter((e) => e.kind === "goblin_elite").length < 3) {
      this.spawnGoblinElite(); this.nextGoblinTime = this.time + 20 + Math.random() * 12;
    }
    if (this.time >= this.nextSilverChest && this.chests.length < 4) { const cr = Math.random(); if (cr < 0.70) this.spawnChest("silver"); else if (cr < 0.74) this.spawnChest("gold"); this.nextSilverChest = this.time + 24; }
    if (this.time >= this.nextMagnetDrop) { this.dropPickup(this.spawnPos(), "magnet", 1); this.nextMagnetDrop = this.time + 40; }
    this.spawnTimer -= dt; if (this.spawnTimer > 0) return; this.spawnTimer = this.spawnInterval;
    if (this.enemies.length >= this.maxEnemies) return;
    const bonus = Math.floor(this.time / 18);
    const count = Math.min(this.enemiesPerWave + bonus, this.maxEnemies - this.enemies.length);
    for (let i = 0; i < count; i++) this.spawnEnemy();
  }
  private chapterMul() { return 1 + (this.chapter - 1) * 0.45; }
  private spawnPos(): THREE.Vector3 {
    const a = Math.random() * Math.PI * 2, radius = this.spawnMin + Math.random() * (this.spawnMax - this.spawnMin);
    let x = this.player.position.x + Math.cos(a) * radius, z = this.player.position.z + Math.sin(a) * radius;
    const r = Math.hypot(x, z); if (r > ARENA - 2) { const f = (ARENA - 2) / r; x *= f; z *= f; }
    return new THREE.Vector3(x, 0, z);
  }
  private cloneModel(kind: string): { obj: THREE.Group; mats: THREE.MeshStandardMaterial[]; parts: Parts } {
    const obj = this.templates[kind].clone(true);
    const mats: THREE.MeshStandardMaterial[] = [];
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mm = mesh.material as (THREE.Material & { isMeshStandardMaterial?: boolean; isMeshToonMaterial?: boolean }) | undefined;
      if (mesh.isMesh && mm && !Array.isArray(mesh.material) && (mm.isMeshStandardMaterial || mm.isMeshToonMaterial)) {
        const c = (mesh.material as THREE.MeshStandardMaterial).clone();
        c.userData.be = c.emissive.getHex(); c.userData.bi = c.emissiveIntensity; mesh.material = c; mats.push(c as unknown as THREE.MeshStandardMaterial);
      }
    });
    return { obj, mats, parts: { legL: obj.getObjectByName("legL"), legR: obj.getObjectByName("legR"), armL: obj.getObjectByName("armL"), armR: obj.getObjectByName("armR") } };
  }
  // EnemyTemplate(유닛 키 리깅 모델)로 스켈레탈 애니 인스턴스 생성 — 걷기(run) 루프 + 접촉 시 attack 1회.
  private makeAnimatedClone(tpl: EnemyTemplate, skillClip: THREE.AnimationClip | null = null): { obj: THREE.Group; mats: THREE.MeshStandardMaterial[]; model: NonNullable<Enemy["model"]> } {
    const obj = skeletonClone(tpl.root) as THREE.Group;
    const mats: THREE.MeshStandardMaterial[] = [];
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mm = mesh.material as (THREE.Material & { isMeshStandardMaterial?: boolean }) | undefined;
      if (mesh.isMesh && mm && !Array.isArray(mesh.material) && mm.isMeshStandardMaterial) {
        const c = (mesh.material as THREE.MeshStandardMaterial).clone();
        c.userData.be = c.emissive.getHex(); c.userData.bi = c.emissiveIntensity; mesh.material = c; mats.push(c as unknown as THREE.MeshStandardMaterial);
      }
    });
    const mixer = new THREE.AnimationMixer(obj);
    const mk = (clip: THREE.AnimationClip | null, loop: boolean) => { if (!clip) return null; const a = mixer.clipAction(clip); if (!loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } return a; };
    const walk = mk(tpl.clips.run ?? tpl.clips.idle, true);
    const attack = mk(tpl.clips.attack, false);
    const skill = mk(skillClip, false);
    walk?.play();
    const model = { mixer, walk, attack, skill, attacking: false, skilling: false };
    mixer.addEventListener("finished", (e: { action?: THREE.AnimationAction }) => {
      if (e.action === attack && model.attacking) { model.attacking = false; walk?.reset().fadeIn(0.15).play(); }
      if (e.action === skill && model.skilling) { model.skilling = false; walk?.reset().fadeIn(0.15).play(); }
    });
    return { obj, mats, model };
  }
  private spawnEnemy() {
    const avail = this.enemyTypes.filter((t) => this.time >= t.minTime);
    const type = avail[Math.floor(Math.random() * avail.length)];
    const elite = this.time > 25 && Math.random() < 0.08;
    const p = this.spawnPos();
    const hpScale = (1 + this.time / 70) * this.chapterMul();
    const scale = type.scale * (elite ? 1.5 : 1);
    // 드롭인: public/models/enemies/<id>/ 에 GLB가 있으면 그 모델로, 없으면 절차적 도형으로 폴백.
    // 유닛 키로 로드되므로 해당 몬스터의 원래(절차적) 높이에 자동 맞춤 → 네 모델을 아무 크기로 넣어도 됨.
    let obj: THREE.Group, mats: THREE.MeshStandardMaterial[], parts: Parts, model: Enemy["model"];
    const tpl = this.enemyTpls[type.id];
    if (tpl) {
      const a = this.makeAnimatedClone(tpl);
      obj = a.obj; mats = a.mats; parts = {}; model = a.model;
      obj.scale.setScalar(scale * (this.enemyModelH[type.id] ?? 1.8) * MONSTER_SCALE);
    } else {
      const c = this.cloneModel(type.id); obj = c.obj; mats = c.mats; parts = c.parts;
      obj.scale.setScalar(scale);
    }
    obj.position.set(p.x, this.terrainHeight(p.x, p.z) + type.yOffset, p.z);
    obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    if (elite) for (const m of mats) { m.emissive.setHex(0x00e5ff); m.emissiveIntensity = 0.4; m.userData.be = 0x00e5ff; m.userData.bi = 0.4; }
    this.scene.add(obj);
    const hp = type.hp * hpScale * (elite ? 4 : 1) * this.enemyPowerMul;
    this.enemies.push({
      id: this.enemyUid++, obj, kind: type.id, isBoss: false, isElite: elite, scale, yOffset: type.yOffset,
      hp, maxHp: hp, speed: type.speed * (elite ? 0.9 : 1), radius: 0.6 * scale, damage: type.damage * (elite ? 1.5 : 1) * this.chapterMul() * this.enemyPowerMul,
      contactCd: 0, orbitCd: 0, phase: Math.random() * Math.PI * 2, flash: 0, flashMats: mats, parts,
      knock: new THREE.Vector3(), xp: type.xp * (elite ? 5 : 1), gold: type.gold * (elite ? 6 : 1),
      name: elite ? "엘리트 " + type.id : type.id, bossTimer: 0, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(), slammed: false, phase2: false,
      isMini: false, dropsKey: false, stun: 0, slow: 0, model,
    });
  }

  // 엘리트 고블린 템플릿(실제 3D 모델) 로드
  private async loadGoblinTemplate() {
    let tpl: EnemyTemplate | null = null;
    try { tpl = await loadEnemyTemplate("goblin"); } catch (e) { console.warn("[enemy-model] goblin 로드 오류:", e); }
    if (this.destroyed || !tpl) return;
    this.goblinTpl = tpl;
  }
  // 전 일반 몬스터 드롭인 로드 — public/models/enemies/<id>/ 에 GLB가 있으면 enemyTpls에 등록.
  // 실사 모델용으로 외곽선 OFF(outline=false). 없으면 절차적 폴백.
  private async loadAllEnemyTemplates() {
    for (const t of this.enemyTypes) {
      try { const tpl = await loadEnemyTemplate(t.id, false); if (!this.destroyed && tpl) this.enemyTpls[t.id] = tpl; }
      catch (e) { console.warn(`[enemy-model] ${t.id} 로드 오류:`, e); }
    }
  }
  // 사신(중간보스) 리깅 템플릿 로드 — 버텍스컬러라 외곽선 유지
  private async loadReaperTemplate() {
    let tpl: EnemyTemplate | null = null;
    try { tpl = await loadEnemyTemplate("reaper", false); } catch (e) { console.warn("[enemy-model] reaper 로드 오류:", e); }
    if (this.destroyed || !tpl) return;
    this.reaperTpl = tpl;
  }
  // 스테이지 최종보스 정적 모델 로드(있는 것만; 없으면 절차적 buildBoss 폴백)
  private async loadBossTemplates() {
    for (const kind of BOSS_KINDS) {
      try { const t = await loadEnemyTemplate(`boss_${kind}`, false); if (!this.destroyed && t) this.bossTpls[kind] = t; }
      catch (e) { console.warn(`[enemy-model] boss_${kind} 로드 오류:`, e); }
    }
  }
  // 정적 보스 템플릿 복제(믹서 없음 — 기존 isBoss bob/AI가 애니). 재질 복제로 플래시/각성 색 적용.
  private cloneBossTemplate(tpl: EnemyTemplate): { group: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
    const group = skeletonClone(tpl.root) as THREE.Group;
    const mats: THREE.MeshStandardMaterial[] = [];
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      const mm = m.material as (THREE.Material & { isMeshStandardMaterial?: boolean }) | undefined;
      if (m.isMesh && mm && !Array.isArray(m.material) && mm.isMeshStandardMaterial) {
        const c = (m.material as THREE.MeshStandardMaterial).clone();
        c.userData.be = c.emissive.getHex(); c.userData.bi = c.emissiveIntensity; m.material = c; mats.push(c as unknown as THREE.MeshStandardMaterial);
      }
    });
    return { group, mats };
  }
  // 엘리트 고블린 스폰 (SkeletonUtils 복제 + 애니메이션)
  private spawnGoblinElite() {
    const tpl = this.goblinTpl; if (!tpl) return;
    const p = this.spawnPos();
    const clone = skeletonClone(tpl.root) as THREE.Group;
    const height = 2.7;
    clone.scale.setScalar(height);
    clone.position.set(p.x, this.terrainHeight(p.x, p.z), p.z);
    clone.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.scene.add(clone);
    const mixer = new THREE.AnimationMixer(clone);
    const mk = (clip: THREE.AnimationClip | null, loop: boolean) => { if (!clip) return null; const a = mixer.clipAction(clip); if (!loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } return a; };
    const walk = mk(tpl.clips.run ?? tpl.clips.idle, true);
    const attack = mk(tpl.clips.attack, false);
    walk?.play();
    const model = { mixer, walk, attack, attacking: false };
    mixer.addEventListener("finished", (e: { action?: THREE.AnimationAction }) => {
      if (e.action === attack && model.attacking) { model.attacking = false; walk?.reset().fadeIn(0.15).play(); }
    });
    const hp = 320 * this.chapterMul() * (1 + this.time / 90) * this.enemyPowerMul;
    this.enemies.push({
      id: this.enemyUid++, obj: clone, kind: "goblin_elite", isBoss: false, isElite: true, scale: height, yOffset: 0,
      hp, maxHp: hp, speed: 3.3, radius: 0.55 * height, damage: 15 * this.chapterMul() * this.enemyPowerMul,
      contactCd: 0, orbitCd: 0, phase: 0, flash: 0, flashMats: [], parts: {}, knock: new THREE.Vector3(),
      xp: 10, gold: 24, name: "엘리트 고블린", bossTimer: 0, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(),
      slammed: false, phase2: false, isMini: false, dropsKey: false, stun: 0, slow: 0, model,
    });
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.1, p.z), 0x00e5ff, 12);
    this.spawnBurst(new THREE.Vector3(p.x, 1.5, p.z), 0x00e5ff, 24, 8);
  }
  // DEV 몬스터 프리뷰: 템플릿 로드되면 스켈레톤·사신·보스를 카메라 앞에 고정 배치
  private setupPreview() {
    if (this.previewDone || !this.reaperTpl) return; // 비동기 로드 대기
    if (!this.enemyTpls.knight && this.previewWait++ < 300) return; // knight 등 드롭인 템플릿 로드 대기(최대 ~5s)
    this.previewDone = true;
    this.camYaw = Math.PI; this.camPitch = 0.36; this.camDist = 16; // 사신+낫 전체 확인
    const pushEnemy = (obj: THREE.Group, mats: THREE.MeshStandardMaterial[], kind: string, x: number, z: number, scale: number, radius: number, model?: Enemy["model"]) => {
      obj.scale.setScalar(scale); obj.position.set(x, this.terrainHeight(x, z), z);
      obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      this.scene.add(obj);
      this.enemies.push({
        id: this.enemyUid++, obj, kind, isBoss: false, isElite: false, scale, yOffset: 0,
        hp: 1e9, maxHp: 1e9, speed: 0, radius, damage: 0, contactCd: 1e9, orbitCd: 0, phase: 0, flash: 0,
        flashMats: mats, parts: {}, knock: new THREE.Vector3(), xp: 0, gold: 0, name: kind,
        bossTimer: 0, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(), slammed: false, phase2: false,
        isMini: false, dropsKey: false, stun: 0, slow: 0, model,
      });
    };
    const animated = (tpl: EnemyTemplate, kind: string, x: number, z: number, scale: number, radius: number) => {
      const a = this.makeAnimatedClone(tpl);
      if (tpl.clips.idle && a.model) { a.model.walk?.stop(); a.model.mixer.clipAction(tpl.clips.idle).play(); }
      pushEnemy(a.obj, a.mats, kind, x, z, scale, radius, a.model);
    };
    const staticBoss = (tpl: EnemyTemplate, kind: string, x: number, z: number, scale: number, radius: number) => {
      const c = this.cloneBossTemplate(tpl); pushEnemy(c.group, c.mats, kind, x, z, scale, radius);
    };
    // 앞줄: 일반 몬스터 가까이(방향 체크) — 전부 플레이어(원점)=카메라를 향해야 정상
    const H = (id: string) => (this.enemyModelH[id] ?? 1.8) * MONSTER_SCALE; // 인게임과 동일 크기
    // 사신+낫(Mixamo 애니) 근접 확인
    animated(this.reaperTpl, "reaper", 0, 2.5, 2.7 * REAPER_MODEL_HEIGHT, 1.3);
    if (this.enemyTpls.skeleton) animated(this.enemyTpls.skeleton, "skeleton", -3, 2, H("skeleton"), 1.0);
    if (this.enemyTpls.knight) animated(this.enemyTpls.knight, "knight", 3, 2, H("knight"), 1.1); // 무기 부착 QA
  }
  // 중간보스: 주기적으로 강한 적 1마리 → 처치 시 열쇠 드랍
  private spawnMiniBoss() {
    const p = this.spawnPos();
    const scale = 2.7; // 중간보스 크게(기존 절차적 사신급)
    // Blender 리깅 사신이 로드돼 있으면 애니 인스턴스로, 아니면 절차적 buildReaper 폴백
    let obj: THREE.Group, mats: THREE.MeshStandardMaterial[], model: Enemy["model"];
    if (this.reaperTpl) {
      const a = this.makeAnimatedClone(this.reaperTpl);
      obj = a.obj; mats = a.mats; model = a.model;
      obj.scale.setScalar(scale * REAPER_MODEL_HEIGHT);
    } else {
      const c = this.buildReaper(); obj = c.obj; mats = c.mats;
      obj.scale.setScalar(scale);
      for (const m of mats) { m.userData.be = m.emissive.getHex(); m.userData.bi = m.emissiveIntensity; }
    }
    obj.position.set(p.x, this.terrainHeight(p.x, p.z), p.z);
    obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.scene.add(obj);
    const hp = 420 * this.chapterMul() * (1 + this.time / 120);
    this.enemies.push({
      id: this.enemyUid++, obj, kind: "reaper", isBoss: false, isElite: true, scale, yOffset: 0,
      hp, maxHp: hp, speed: 2.7, radius: 0.6 * scale, damage: 18 * this.chapterMul(), contactCd: 0, orbitCd: 0,
      phase: 0, flash: 0, flashMats: mats, parts: {}, knock: new THREE.Vector3(), xp: 10, gold: 25, name: "사신 (중간보스)",
      bossTimer: 0, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(), slammed: false, phase2: false,
      isMini: true, dropsKey: true, stun: 0, slow: 0, model,
    });
    this.spawnBurst(obj.position, 0x9b4dff, 28, 8); this.spawnRing(obj.position.clone().setY(this.terrainHeight(p.x, p.z) + 0.2), 0x9b4dff, 11); this.sfx.blip(110, 0.35, "sawtooth", 0.08);
  }
  // 사신(그림 리퍼) 중간보스
  private buildReaper(): { obj: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
    const g = new THREE.Group();
    const robe = new THREE.MeshStandardMaterial({ color: 0x241a30, roughness: 0.9, flatShading: true });
    const robeD = new THREE.MeshStandardMaterial({ color: 0x160f20, roughness: 0.95, flatShading: true });
    const bone = new THREE.MeshStandardMaterial({ color: 0xe9e4d4, roughness: 0.6, flatShading: true });
    const metal = new THREE.MeshStandardMaterial({ color: 0xbfc4cc, metalness: 0.7, roughness: 0.3, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0xb06bff, emissive: 0x9b4dff, emissiveIntensity: 1.8 });
    // 로브(원뿔 몸통)
    const robeBody = this.mk(new THREE.ConeGeometry(0.75, 2.0, 10), robe, 0, 1.0, 0); g.add(robeBody);
    g.add(this.mk(new THREE.ConeGeometry(0.5, 0.8, 10), robeD, 0, 1.9, 0)); // 어깨 망토
    // 후드
    const hood = this.mk(new THREE.SphereGeometry(0.42, 12, 12, 0, Math.PI * 2, 0, Math.PI * 0.75), robe, 0, 2.2, 0.02); g.add(hood);
    g.add(this.mk(new THREE.SphereGeometry(0.28, 10, 10), robeD, 0, 2.18, 0.12)); // 얼굴 그림자
    g.add(this.mk(new THREE.SphereGeometry(0.07, 8, 8), eye, -0.12, 2.2, 0.3)); g.add(this.mk(new THREE.SphereGeometry(0.07, 8, 8), eye, 0.12, 2.2, 0.3)); // 빛나는 눈
    // 소매 + 해골 손
    g.add(this.mk(new THREE.CapsuleGeometry(0.14, 0.5, 4, 8), robe, -0.6, 1.7, 0.2));
    g.add(this.mk(new THREE.SphereGeometry(0.13, 8, 8), bone, -0.72, 1.36, 0.34));
    g.add(this.mk(new THREE.CapsuleGeometry(0.14, 0.5, 4, 8), robe, 0.6, 1.7, 0.2));
    g.add(this.mk(new THREE.SphereGeometry(0.13, 8, 8), bone, 0.72, 1.36, 0.34));
    // 큰 낫 (오른쪽)
    g.add(this.mk(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 7), new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 1, flatShading: true }), 0.95, 1.9, 0.3));
    const bladeMat = metal;
    const blade = this.mk(new THREE.TorusGeometry(0.6, 0.08, 6, 16, Math.PI * 0.9), bladeMat, 1.1, 3.1, 0.3); blade.rotation.z = -0.6; g.add(blade);
    this.toonify(g);
    const mats: THREE.MeshStandardMaterial[] = []; const seen = new Set<THREE.Material>();
    g.traverse((o) => { const me = o as THREE.Mesh; const mt = me.material as THREE.MeshStandardMaterial | undefined; if (me.isMesh && mt && !Array.isArray(me.material) && !seen.has(mt)) { seen.add(mt); mats.push(mt); } });
    return { obj: g, mats };
  }
  private spawnBoss() {
    const p = this.spawnPos();
    // 스테이지(테마)별 최종 보스 — 초원순대로 강해지고 용암(삼두룡)이 최강
    const defs: Record<number, { kind: string; name: string; hpMul: number; dmgMul: number; scale: number; yOff: number; radius: number }> = {
      0: { kind: "spirit", name: "정령의 신", hpMul: 1.0, dmgMul: 1.0, scale: 2.0, yOff: 0.2, radius: 2.6 },
      1: { kind: "cleopatra", name: "클레오파트라", hpMul: 1.25, dmgMul: 1.1, scale: 2.0, yOff: 0.1, radius: 2.4 },
      2: { kind: "yeti", name: "설인 예티", hpMul: 1.5, dmgMul: 1.2, scale: 2.1, yOff: 0.2, radius: 2.8 },
      3: { kind: "dragon", name: "삼두룡", hpMul: 3.8, dmgMul: 1.9, scale: 2.6, yOff: 0.5, radius: 3.4 },
      4: { kind: "zombieking", name: "좀비왕", hpMul: 1.75, dmgMul: 1.3, scale: 2.0, yOff: 0.1, radius: 2.6 },
      5: { kind: "joker", name: "조커", hpMul: 2.1, dmgMul: 1.4, scale: 1.9, yOff: 0.1, radius: 2.4 },
      6: { kind: "scorpion", name: "거대 전갈", hpMul: 2.4, dmgMul: 1.5, scale: 2.1, yOff: 0.3, radius: 3.0 },
      7: { kind: "mummy", name: "미라", hpMul: 2.8, dmgMul: 1.6, scale: 2.0, yOff: 0.1, radius: 2.6 },
    };
    const def = defs[this.themeIndex] ?? defs[0];
    // Blender 정적 보스 모델이 있으면 사용(유닛 키 → def.scale×BOSS_MODEL_HEIGHT), 없으면 절차적
    const tpl = this.bossTpls[def.kind];
    let group: THREE.Group, mats: THREE.MeshStandardMaterial[], model: Enemy["model"];
    if (tpl && (tpl.clips.run || tpl.clips.attack)) {
      // 애니(리깅) 보스: reaper처럼 믹서 클론 — updateBossAI(이동/돌진/슬램/스킬)와 공존, 걷기/공격/스킬 클립 재생
      const sk = BOSS_SKILLS[def.kind];
      const skillClip = sk ? (tpl.anims.find((c) => sk.clip.test(c.name)) ?? null) : null;
      const a = this.makeAnimatedClone(tpl, skillClip); group = a.obj; mats = a.mats; model = a.model;
      group.scale.setScalar(def.scale * BOSS_MODEL_HEIGHT);
    } else if (tpl) { const c = this.cloneBossTemplate(tpl); group = c.group; mats = c.mats; group.scale.setScalar(def.scale * BOSS_MODEL_HEIGHT); }
    else { const c = this.buildBoss(def.kind); group = c.group; mats = c.mats; group.scale.setScalar(def.scale); }
    group.position.set(p.x, this.terrainHeight(p.x, p.z) + def.yOff, p.z);
    group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.scene.add(group);
    const hp = 1100 * this.chapterMul() * def.hpMul;
    const boss: Enemy = {
      id: this.enemyUid++, obj: group, kind: "boss", isBoss: true, isElite: false, scale: def.scale, yOffset: def.yOff,
      hp, maxHp: hp, speed: 2.2 + (this.chapter - 1) * 0.18, radius: def.radius, damage: 28 * this.chapterMul() * def.dmgMul, contactCd: 0, orbitCd: 0, phase: 0, flash: 0,
      flashMats: mats, parts: {}, knock: new THREE.Vector3(), xp: 70 + this.chapter * 8, gold: 120 + this.chapter * 20, name: def.name,
      bossTimer: 6, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(), slammed: false, phase2: false,
      isMini: false, dropsKey: false, stun: 0, slow: 0, model, bossKind: def.kind, skillCd: 8,
    };
    this.enemies.push(boss); this.boss = boss;
    this.spawnBurst(group.position, 0xff3030, 48, 10); this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.2, p.z), 0xff3030, 18); this.sfx.blip(80, 0.6, "sawtooth", 0.09);
  }

  // ----- 무기 -----
  private updateWeapons(dt: number) {
    for (const w of this.weapons) {
      if (w.type === "orbit") { this.updateOrbit(w, dt); continue; }
      if (w.type === "melee") { this.updateMelee(w, dt); continue; }
      w.timer -= dt; if (w.timer > 0) continue;
      const target = this.nearestEnemy(this.detectRange); if (!target) { w.timer = 0.05; continue; }
      const st = this.weaponStats(w.type, w.level); w.timer = st.interval / this.fireRateMult;
      const base = new THREE.Vector3().subVectors(target.obj.position, this.player.position); base.y = 0; base.normalize();
      const count = st.count + this.extraProjectiles; const start = -st.arc * (count - 1) * 0.5;
      for (let i = 0; i < count; i++) this.fire(w.type, base.clone().applyAxisAngle(UP, start + st.arc * i), st.damage, st.speed, st.life, st.pierce);
      if (this.shootSfxCd <= 0) { this.sfx.blip(w.type === "laser" ? 980 : w.type === "flame" ? 300 : w.type === "spread" ? 420 : 760, 0.05, "square", 0.03); this.shootSfxCd = 0.08; }
    }
  }
  private weaponStats(type: WeaponType, level: number) {
    switch (type) {
      case "bolt": return { interval: Math.max(0.25, 0.7 - level * 0.04), damage: 12 + level * 5, count: 1 + Math.floor((level - 1) / 3), speed: 32, arc: 0.14, life: 2.2, pierce: 0 };
      case "spread": return { interval: Math.max(0.5, 1.1 - level * 0.05), damage: 7 + level * 3, count: 4 + level, speed: 23, arc: 0.22, life: 0.6, pierce: 0 };
      case "orbit": return { interval: 0, damage: 8 + level * 4, count: 2 + level, speed: 2.4, arc: 0, life: 0, pierce: 0 };
      case "laser": return { interval: Math.max(0.4, 0.95 - level * 0.05), damage: 16 + level * 7, count: 1, speed: 60, arc: 0, life: 0.9, pierce: 3 + level };
      case "flame": return { interval: 0.25, damage: 4 + level * 2, count: 3 + level, speed: 15, arc: 0.5, life: 0.38, pierce: 0 };
      case "melee": return { interval: Math.max(0.35, 0.82 - level * 0.04), damage: 16 + level * 7, count: 0, speed: 0, arc: 0, life: 0, pierce: 0 };
    }
  }
  private fire(type: WeaponType, dir: THREE.Vector3, damage: number, speed: number, life: number, pierce: number) {
    // 궁수: 볼트/산탄 투사체를 화살로 발사
    const isArrow = this.ability === "archer" && (type === "bolt" || type === "spread");
    const geo = isArrow ? this.arrowGeo : (type === "spread" || type === "flame" ? this.spreadGeo : this.boltGeo);
    const mat = isArrow ? this.arrowMat : (type === "laser" ? this.laserMat : type === "flame" ? this.flameMat : type === "spread" ? this.spreadMat : this.boltMat);
    const mesh = new THREE.Mesh(geo, mat);
    if (isArrow) mesh.rotation.y = Math.atan2(dir.x, dir.z);
    const muzzle = new THREE.Vector3(this.player.position.x + dir.x * 0.8, this.player.position.y + 1.1, this.player.position.z + dir.z * 0.8);
    mesh.position.copy(muzzle);
    this.scene.add(mesh);
    const proj: Projectile = { mesh, vel: dir.clone().multiplyScalar(speed), damage: damage * this.damageMult, knockback: this.projectileKnockback, life, pierce, hit: new Set(), age: 0, speed, isArrow };
    if (this.ability === "archer") { proj.ricochet = 2; proj.pierce += 1; } // 견습 궁수: 도탄·관통
    this.projectiles.push(proj);
    // 발사 모션 + 총구 섬광
    this.attackSwing = 1; this.charAnim?.triggerAttack();
    const flashCol = type === "laser" ? 0xff5cf0 : type === "flame" ? 0xff7a1a : type === "spread" ? 0xff9a3c : 0xffe14a;
    this.spawnBurst(muzzle, flashCol, 4, 4);
    // 이동 중엔 이동 방향을 보게 두고, 정지 중에만 적 쪽으로 회전(튐/홱도는 현상 방지)
    if (!this.movingNow) { this.charRoot.rotation.y = Math.atan2(dir.x, dir.z); this.playerAngle = this.charRoot.rotation.y; }
  }
  private updateOrbit(w: Weapon, dt: number) {
    const st = this.weaponStats("orbit", w.level);
    if (this.orbitMeshes.length !== st.count) { for (const m of this.orbitMeshes) this.scene.remove(m); this.orbitMeshes = []; for (let i = 0; i < st.count; i++) { const m = new THREE.Mesh(this.orbGeo, this.orbMat); this.scene.add(m); this.orbitMeshes.push(m); } }
    this.orbitPhase += dt * st.speed; const dist = 3.6;
    for (let i = 0; i < this.orbitMeshes.length; i++) {
      const a = this.orbitPhase + (i / this.orbitMeshes.length) * Math.PI * 2;
      const ox = this.player.position.x + Math.cos(a) * dist, oz = this.player.position.z + Math.sin(a) * dist;
      this.orbitMeshes[i].position.set(ox, this.player.position.y + 1, oz);
      for (const e of this.enemies) { if (e.orbitCd > 0) continue; const dx = e.obj.position.x - ox, dz = e.obj.position.z - oz; if (dx * dx + dz * dz <= (e.radius + 0.42) ** 2) { this.damageEnemy(e, st.damage * this.damageMult, new THREE.Vector3(dx, 0, dz).normalize().multiplyScalar(this.projectileKnockback * 0.5)); e.orbitCd = 0.25; } }
    }
  }
  // 고릴라 착지 쿵 — 광역 넉백 + 기절
  // 근접 강타 — 주변 적을 후려침
  private updateMelee(w: Weapon, dt: number) {
    w.timer -= dt; if (w.timer > 0) return;
    const interval = Math.max(0.35, 0.82 - w.level * 0.04);
    w.timer = interval / this.fireRateMult;
    const range = 4.0 + w.level * 0.25, dmg = (16 + w.level * 7) * this.damageMult;
    const x = this.player.position.x, z = this.player.position.z;
    // 가장 가까운 적을 향해 회전(정지 중일 때)
    let nearest: Enemy | null = null, bestD = Infinity;
    for (const e of this.enemies) { const dx = e.obj.position.x - x, dz = e.obj.position.z - z; const d2 = dx * dx + dz * dz; if (d2 < bestD) { bestD = d2; nearest = e; } }
    if (nearest && !this.movingNow) { this.playerAngle = Math.atan2(nearest.obj.position.x - x, nearest.obj.position.z - z); this.charRoot.rotation.y = this.playerAngle; }
    // 사거리 내 모든 적 타격
    let hitAny = false;
    for (const e of this.enemies) {
      const dx = e.obj.position.x - x, dz = e.obj.position.z - z; const d2 = dx * dx + dz * dz; const rr = range + e.radius;
      if (d2 <= rr * rr) { const d = Math.sqrt(d2) || 1; this.damageEnemy(e, dmg, new THREE.Vector3(dx / d, 0, dz / d).multiplyScalar(this.projectileKnockback + 8)); hitAny = true; }
    }
    this.attackSwing = 1; this.charAnim?.triggerAttack(); // 계속 때리기(모델은 공격 애니메이션 반복)
    this.spawnRing(new THREE.Vector3(x, this.terrainHeight(x, z) + 0.1, z), 0xffe14a, range);
    this.spawnSlash(this.ability === "onepunch" ? 0xffd88a : 0xbfeeff); // 검기 궤적
    if (hitAny) { this.tryHitText(new THREE.Vector3(x, this.player.position.y, z), false); if (this.shootSfxCd <= 0) { this.sfx.blip(170, 0.07, "square", 0.045); this.shootSfxCd = 0.08; } }
  }
  // ===== 캐릭터 고유 능력 =====
  private updateAbilities(dt: number) {
    this.updatePatches(dt);
    this.updateMeteors(dt);
    if (this.abTimerA > 0) this.abTimerA -= dt;
    if (this.abTimerB > 0) this.abTimerB -= dt;
    const p = this.player.position;
    const gy = () => this.terrainHeight(p.x, p.z) + 0.1;
    switch (this.ability) {
      case "skiskel": // 군인: 주기적 수류탄 투척(폭발 + 화염 장판)
        if (this.abTimerA <= 0) {
          this.abTimerA = 3.5;
          const t = this.randomEnemy(42) ?? this.nearestEnemy(64);
          if (t) { this.playerBlast(t.obj.position.x, t.obj.position.z, 5.5, 42 * this.damageMult, 0xffcf4d); this.addPatch(t.obj.position.x, t.obj.position.z, 3.2, 1.6, 14 * this.damageMult, 0, 0xff8a2a); this.sfx.blip(90, 0.25, "sawtooth", 0.06); }
        }
        break;
      case "knight": // 수호 강타: 주기적 충격파
        if (this.abTimerA <= 0) { this.abTimerA = 3; this.playerBlast(p.x, p.z, 6, 16 * this.damageMult, 0x9fb3c8); }
        break;
      case "herb": // 약초 치유: 주기 회복
        if (this.abTimerA <= 0) { this.abTimerA = 4; const b = this.hp; this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05); if (this.hp > b) { this.spawnRing(new THREE.Vector3(p.x, gy(), p.z), 0x6fae55, 3); this.pushHud(); } }
        break;
      case "spirit": // 수호 정령: 오빗 무기 + 보조 충격파
        if (this.abTimerA <= 0) { this.abTimerA = 5; this.playerBlast(p.x, p.z, 5, 12 * this.damageMult, 0x7fd0ff); }
        break;
      case "pyro": // 작열 강림: 메테오 + 화염진
        if (this.abTimerA <= 0) { this.abTimerA = 2; const t = this.randomEnemy(34) ?? this.nearestEnemy(60); if (t) { this.playerBlast(t.obj.position.x, t.obj.position.z, 5, 26 * this.damageMult, 0xff7a2a); this.addPatch(t.obj.position.x, t.obj.position.z, 3.6, 2.2, 10 * this.damageMult, 0, 0xff6a2a); } }
        break;
      case "plague": // 역병 전염: 독 장판
        if (this.abTimerA <= 0) { this.abTimerA = 1.2; this.addPatch(p.x, p.z, 3.2, 2.6, 7 * this.damageMult, 0.6, 0x7bb661); }
        break;
      case "frost": // 빙설: 주기적 전체 빙결
        if (this.abTimerA <= 0) { this.abTimerA = 6; this.spawnRing(new THREE.Vector3(p.x, gy(), p.z), 0x8fd4ff, 14); for (const e of this.enemies) { const dx = e.obj.position.x - p.x, dz = e.obj.position.z - p.z; if (dx * dx + dz * dz <= 16 * 16) { e.slow = Math.max(e.slow, 3); if (!e.isBoss) e.stun = Math.max(e.stun, 1.2); } } }
        break;
      case "mechanic": // 자동 포탑: 유도탄 연사
        if (this.abTimerA <= 0) { this.abTimerA = 0.9; for (let i = 0; i < 2; i++) { const a = Math.random() * Math.PI * 2; this.fireSpecial(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), "home", 16 * this.damageMult, 0x8a94a0, 22, 2.2); } }
        break;
      case "chrono": // 시공의 방랑자: 시간 정지
        if (this.abTimerA <= 0) { this.abTimerA = 8; this.spawnRing(new THREE.Vector3(p.x, gy(), p.z), 0x9b8cff, 24); for (const e of this.enemies) e.stun = Math.max(e.stun, e.isBoss ? 1.2 : 2.6); this.sfx.blip(120, 0.3, "sine", 0.06); }
        break;
      case "paladin": // 신성 보호막 재생
        if (this.shield <= 0 && this.abTimerA <= 0) { this.abTimerA = 5; this.shield = 1; this.spawnRing(new THREE.Vector3(p.x, gy(), p.z), 0xffe6a3, 3.2); }
        break;
      case "bloodmage": // 피의 사격 (누적 강화)
        if (this.abTimerA <= 0) { this.abTimerA = 1.2; const t = this.nearestEnemy(40); if (t) { const dir = new THREE.Vector3(t.obj.position.x - p.x, 0, t.obj.position.z - p.z).normalize(); this.fireSpecial(dir, "home", 20 * this.damageMult * (1 + this.killStacks * 0.02), 0xb4324a, 24, 2.4); } }
        break;
      case "void": // 종말의 현신: 블랙홀 게이지
        if (this.voidGauge >= 25) { this.voidGauge = 0; this.blackhole(); }
        else if (this.abTimerA <= 0) { this.abTimerA = 0.5; const t = this.randomEnemy(44); if (t) this.fireSpecial(new THREE.Vector3(t.obj.position.x - p.x, 0, t.obj.position.z - p.z).normalize(), "home", 18 * this.damageMult, 0x9b6bff, 26, 2); }
        break;
      case "onepunch": // 원펀맨: 전설 특성 지속효과 + 진화 후 멸망의 주먹(운석 강림) 궁극기
        this.updateOnepunchLegends(dt);
        if (this.opUltTimer > 0) {
          this.opUltTimer -= dt; this.opMeteorCd -= dt;
          if (this.opMeteorCd <= 0) { this.opMeteorCd = 0.16; this.spawnMeteor(); }
          if (this.opUltTimer <= 0) this.endOnepunchUlt();
        } else if (this.opEvolved && this.opUltGauge >= ONEPUNCH_ULT_KILLS) {
          this.opUltGauge = 0; this.startOnepunchUlt();
        }
        break;
      case "rift": // 차원파쇄자: 시공간 균열(패시브) + 차원 붕괴(액티브)
        // 패시브 — 공격 궤적에 균열을 남기고, 일정 개수가 쌓이면 일제히 파쇄
        if (this.abTimerA <= 0 && this.enemies.length > 0) {
          this.abTimerA = 0.3;
          const t = this.nearestEnemy(32) ?? this.randomEnemy(44);
          const rx = t ? t.obj.position.x : p.x + (Math.random() - 0.5) * 6;
          const rz = t ? t.obj.position.z : p.z + (Math.random() - 0.5) * 6;
          this.addRift(rx, rz);
          if (this.riftMarks.length >= RIFT_SHATTER_COUNT) this.shatterRifts();
        }
        // 액티브 — 처치 누적 게이지가 가득 차면 차원 붕괴 발동
        if (this.collapseGauge >= RIFT_ULT_KILLS) { this.collapseGauge = 0; this.dimensionCollapse(); }
        break;
    }
  }
  // 차원파쇄자 — 바닥에 찢어진 차원의 균열을 남긴다
  private addRift(x: number, z: number) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xb06bff, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false });
    this.noOutline(mat);
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2; mesh.rotation.z = Math.random() * Math.PI;
    mesh.scale.setScalar(1.5 + Math.random() * 0.6);
    mesh.position.set(x, this.terrainHeight(x, z) + 0.07, z);
    this.scene.add(mesh); this.riftMarks.push({ mesh, x, z });
    this.spawnBurst(new THREE.Vector3(x, this.terrainHeight(x, z) + 0.3, z), 0xd4a3ff, 4, 4);
  }
  // 모든 균열이 유리처럼 깨지며 연쇄 폭발 + 강력한 경직
  private shatterRifts() {
    if (this.riftMarks.length === 0) return;
    const dmg = (34 + this.chapter * 5) * this.damageMult;
    for (const r of this.riftMarks) {
      const gy = this.terrainHeight(r.x, r.z);
      this.spawnRing(new THREE.Vector3(r.x, gy + 0.12, r.z), 0xd4a3ff, 5.5);
      this.spawnBurst(new THREE.Vector3(r.x, gy + 0.5, r.z), 0xb06bff, 14, 8);
      for (const e of this.enemies) {
        const dx = e.obj.position.x - r.x, dz = e.obj.position.z - r.z; const d2 = dx * dx + dz * dz;
        if (d2 <= 5.2 * 5.2) { const d = Math.sqrt(d2) || 1; this.damageEnemy(e, dmg, new THREE.Vector3(dx / d, 0, dz / d).multiplyScalar(e.isBoss ? 3 : 14)); if (!e.isBoss) e.stun = Math.max(e.stun, 1.4); else e.slow = Math.max(e.slow, 1.0); }
      }
      this.scene.remove(r.mesh); (r.mesh.material as THREE.Material).dispose();
    }
    this.riftMarks = [];
    this.sfx.blip(520, 0.16, "square", 0.06); this.sfx.blip(170, 0.3, "sawtooth", 0.05);
  }
  // 차원 붕괴 — 화면이 흑백으로 암전되고 거미줄처럼 깨지며 전장의 모든 적을 소멸
  private dimensionCollapse() {
    const p = this.player.position;
    this.screenCollapseFx();
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.12, p.z), 0xffffff, 44);
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.12, p.z), 0xb06bff, 60);
    this.spawnBurst(new THREE.Vector3(p.x, p.y + 1, p.z), 0xb06bff, 64, 15);
    const dmg = 99999 * this.damageMult;
    for (const e of [...this.enemies]) {
      this.spawnBurst(e.obj.position.clone().setY(e.obj.position.y + 0.6), 0xd4a3ff, 9, 7);
      this.damageEnemy(e, e.isBoss ? 1500 * this.damageMult : dmg, new THREE.Vector3());
    }
    this.shatterRifts();
    this.sfx.blip(60, 0.7, "sawtooth", 0.09); this.sfx.blip(880, 0.22, "square", 0.05);
  }
  // 차원 붕괴 화면 연출 — 흑백 + 거미줄 균열 오버레이 (DOM)
  private screenCollapseFx() {
    if (typeof document === "undefined") return;
    const ov = document.createElement("div");
    ov.style.cssText = "position:absolute;inset:0;z-index:30;pointer-events:none;opacity:1;transition:opacity .35s ease-out;background:radial-gradient(circle at 50% 50%,rgba(176,107,255,0.12),rgba(0,0,0,0.55));backdrop-filter:grayscale(1) contrast(1.5) brightness(0.65);-webkit-backdrop-filter:grayscale(1) contrast(1.5) brightness(0.65);";
    // 거미줄처럼 뻗어나가는 균열 SVG
    const lines: string[] = [];
    const cx = 50, cy = 50;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.2;
      let x = cx, y = cy; let path = `M${cx} ${cy}`;
      const segs = 3 + Math.floor(Math.random() * 3);
      for (let s = 0; s < segs; s++) { x += Math.cos(a) * (12 + Math.random() * 10) + (Math.random() - 0.5) * 8; y += Math.sin(a) * (12 + Math.random() * 10) + (Math.random() - 0.5) * 8; path += ` L${x.toFixed(1)} ${y.toFixed(1)}`; }
      lines.push(`<path d="${path}" stroke="rgba(255,255,255,0.9)" stroke-width="0.4" fill="none"/>`);
    }
    for (let ring = 10; ring < 46; ring += 12) lines.push(`<circle cx="${cx}" cy="${cy}" r="${ring}" stroke="rgba(214,163,255,0.5)" stroke-width="0.3" fill="none"/>`);
    ov.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;filter:drop-shadow(0 0 2px rgba(176,107,255,0.8))">${lines.join("")}</svg>`;
    this.host.appendChild(ov); this.fxNodes.push(ov);
    window.setTimeout(() => { ov.style.opacity = "0"; }, 650);
    window.setTimeout(() => { ov.remove(); this.fxNodes = this.fxNodes.filter((n) => n !== ov); }, 1050);
  }

  // ===== 원펀맨: 특성 레벨 / 진화 / 궁극기 =====
  // 특성별 최대 레벨 — 공통 10, 희귀/에픽 6 (도달 시 전설로 전환)
  private traitCap(id: string): number {
    const d = STAT_TRAITS.find((s) => s.id === id);
    return d && d.rarity !== "common" ? ONEPUNCH_TRAIT_MAX_RARE : ONEPUNCH_TRAIT_MAX;
  }
  // 특성 적용 후 레벨 추적 — 최대 레벨 도달 시 레전드 스킬 전환 또는 진화
  private onepunchTrait(id: string) {
    if (!LEVELABLE_TRAITS.has(id)) return;
    const cap = this.traitCap(id);
    const lv = (this.opTraitLevels[id] = (this.opTraitLevels[id] ?? 0) + 1);
    if (lv < cap) return;
    if (id === "jump" || id === "damage") {
      // 점프·힘이 모두 10이면 진화
      if (!this.opEvolved && (this.opTraitLevels["jump"] ?? 0) >= ONEPUNCH_TRAIT_MAX && (this.opTraitLevels["damage"] ?? 0) >= ONEPUNCH_TRAIT_MAX) this.evolveOnepunch();
    } else {
      this.grantTraitLegend(id);
    }
  }
  // 특성 최대 레벨 달성 시 해당 특성의 전설 스킬로 전환 (즉시 보너스 + 지속 효과 등록)
  private grantTraitLegend(id: string) {
    const legends: Record<string, { name: string; icon: string; desc: string; apply: () => void }> = {
      // 공통(10레벨)
      attack_speed: { name: "초속공", icon: "🌀", desc: "공격속도 대폭 상승 + 2.2초마다 전방위 탄막 난사", apply: () => { this.fireRateMult *= 1.6; } },
      move_speed: { name: "질풍신속", icon: "🌪️", desc: "이동속도 급상승 + 달릴 때 불타는 잔상 장판", apply: () => { this.moveSpeed += 4; } },
      max_hp: { name: "불멸의 심장", icon: "💗", desc: "최대 체력 +150 / 완전 회복 + 매초 체력 재생", apply: () => { this.maxHp += 150; this.hp = this.maxHp; } },
      // 희귀(6레벨)
      pickup: { name: "자력 코어", icon: "🧲", desc: "획득 범위 대폭 증가 + 3초마다 전 재화 자동 흡수", apply: () => { this.pickupRange += 12; } },
      knockback: { name: "충격파 군주", icon: "💥", desc: "넉백 급증 + 2.6초마다 주변을 휩쓰는 대형 충격파", apply: () => { this.projectileKnockback += 20; this.damageMult *= 1.15; } },
      // 에픽(6레벨)
      multishot: { name: "탄막 지옥", icon: "🎆", desc: "발사체 +4 + 1.6초마다 유도 미사일 세례", apply: () => { this.extraProjectiles += 4; } },
    };
    const L = legends[id]; if (!L) return;
    L.apply();
    this.opLegends.add(id);
    const p = this.player.position;
    this.cb.onNotice?.(`전설 스킬 획득 · ${L.icon} ${L.name}`, "legend");
    this.announce(`전설 스킬 · ${L.name}`, "#ffd21e");
    this.spawnHitText(new THREE.Vector3(p.x, p.y + 1.2, p.z), `${L.icon} ${L.name}`, "#ffe08a");
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.12, p.z), 0xffd21e, 11);
    this.spawnBurst(new THREE.Vector3(p.x, p.y + 1, p.z), 0xffd21e, 28, 11);
    this.sfx.blip(880, 0.2, "triangle", 0.07); this.sfx.blip(1200, 0.12, "square", 0.05);
    this.pushHud();
  }
  // 전설 스킬 지속 효과 (각 전설마다 고유 연출)
  private updateOnepunchLegends(dt: number) {
    if (this.opLegends.size === 0) return;
    const p = this.player.position;
    const tick = (k: string, every: number): boolean => {
      const t = (this.opLegendTimers[k] ?? every) - dt;
      if (t <= 0) { this.opLegendTimers[k] = every; return true; }
      this.opLegendTimers[k] = t; return false;
    };
    if (this.opLegends.has("attack_speed") && tick("attack_speed", 2.2)) this.radialShrapnel(16, 26 * this.damageMult, 0xffd21e);
    if (this.opLegends.has("move_speed") && this.movingNow && tick("move_speed", 0.12)) this.addPatch(p.x, p.z, 2.6, 1.6, 12 * this.damageMult, 0, 0xff7a2a);
    if (this.opLegends.has("max_hp") && tick("max_hp", 1.0)) { const b = this.hp; this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.025); if (this.hp > b) this.pushHud(); }
    if (this.opLegends.has("pickup") && tick("pickup", 3.0)) this.activateMagnet();
    if (this.opLegends.has("knockback") && tick("knockback", 2.6)) this.playerBlast(p.x, p.z, 8, 34 * this.damageMult, 0xff5a2a);
    if (this.opLegends.has("multishot") && tick("multishot", 1.6)) { for (let i = 0; i < 3; i++) { const a = Math.random() * Math.PI * 2; this.fireSpecial(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), "home", 28 * this.damageMult, 0xff8a2a, 24, 2.4); } }
  }
  // 진화 — "그가 진화했습니다" + 액티브 궁극기 해금
  private evolveOnepunch() {
    this.opEvolved = true;
    this.damageMult *= 1.5; this.maxHp += 120; this.hp = this.maxHp;
    const p = this.player.position;
    this.cb.onNotice?.("그가 진화했습니다!", "evolve");
    this.announce("그가 진화했습니다", "#ff4a2a");
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.12, p.z), 0xff4a2a, 20);
    this.spawnBurst(new THREE.Vector3(p.x, p.y + 1.2, p.z), 0xff6a2a, 56, 13);
    this.sfx.blip(120, 0.5, "sawtooth", 0.08); this.sfx.blip(520, 0.25, "triangle", 0.06);
    this.pushHud();
  }
  // 궁극기 — 화면이 빨개지며 이글이글, 운석 강림, 적 소멸, 3초간 거대화
  private startOnepunchUlt() {
    this.opUltTimer = 3; this.opMeteorCd = 0;
    this.charRoot.scale.setScalar(2.4);
    this.redScreenFx();
    this.announce("멸망의 주먹", "#ff3a1a");
    const p = this.player.position;
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.12, p.z), 0xff3a1a, 54);
    this.spawnBurst(new THREE.Vector3(p.x, p.y + 1, p.z), 0xff6a2a, 60, 15);
    for (const e of [...this.enemies]) { this.spawnBurst(e.obj.position.clone().setY(e.obj.position.y + 0.6), 0xff8a2a, 8, 9); this.damageEnemy(e, e.isBoss ? 900 * this.damageMult : 99999, new THREE.Vector3(0, 14, 0)); }
    this.sfx.blip(70, 0.6, "sawtooth", 0.09);
  }
  private endOnepunchUlt() {
    this.opUltTimer = 0; this.charRoot.scale.setScalar(1);
    if (this.opRedOv) { this.opRedOv.remove(); this.fxNodes = this.fxNodes.filter((n) => n !== this.opRedOv); this.opRedOv = null; }
  }
  // 하늘에서 운석 낙하
  private spawnMeteor() {
    const p = this.player.position;
    const ang = Math.random() * Math.PI * 2, rad = Math.random() * 38;
    const tx = p.x + Math.cos(ang) * rad, tz = p.z + Math.sin(ang) * rad;
    let mat = this.partMats.get(0xff3a1a); if (!mat) { mat = new THREE.MeshBasicMaterial({ color: 0xff3a1a }); this.noOutline(mat); this.partMats.set(0xff3a1a, mat); }
    const mesh = new THREE.Mesh(this.orbGeo, mat); mesh.scale.setScalar(2.0);
    const y = this.terrainHeight(tx, tz) + 42; mesh.position.set(tx, y, tz); this.scene.add(mesh);
    this.meteors.push({ mesh, x: tx, z: tz, y, vy: -46 });
  }
  private updateMeteors(dt: number) {
    if (this.meteors.length === 0) return;
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.vy -= 36 * dt; m.y += m.vy * dt; m.mesh.position.y = m.y; m.mesh.rotation.x += dt * 8; m.mesh.rotation.z += dt * 6;
      if (m.y <= this.terrainHeight(m.x, m.z) + 0.5) { this.meteorImpact(m.x, m.z); this.scene.remove(m.mesh); this.meteors.splice(i, 1); }
    }
  }
  private meteorImpact(x: number, z: number) {
    const gy = this.terrainHeight(x, z);
    this.spawnRing(new THREE.Vector3(x, gy + 0.12, z), 0xff5a1a, 8);
    this.spawnBurst(new THREE.Vector3(x, gy + 0.6, z), 0xff6a2a, 22, 11);
    for (const e of [...this.enemies]) { const dx = e.obj.position.x - x, dz = e.obj.position.z - z; if (dx * dx + dz * dz <= 7.5 * 7.5) this.damageEnemy(e, e.isBoss ? 300 * this.damageMult : 99999, new THREE.Vector3(0, 14, 0)); }
    this.sfx.blip(80, 0.25, "sawtooth", 0.06);
  }
  // 궁극기 중 화면 빨간 이글이글 오버레이
  private redScreenFx() {
    if (typeof document === "undefined") return;
    this.ensureFxStyles();
    const ov = document.createElement("div");
    ov.style.cssText = "position:absolute;inset:0;z-index:28;pointer-events:none;background:radial-gradient(circle at 50% 62%,rgba(255,110,30,0.22),rgba(170,10,0,0.52));animation:opblaze .4s ease-in-out infinite alternate;";
    this.host.appendChild(ov); this.opRedOv = ov; this.fxNodes.push(ov);
  }
  // 화면 중앙 큰 안내 문구 (DOM 오버레이)
  private announce(text: string, color: string) {
    if (typeof document === "undefined") return;
    const el = document.createElement("div");
    el.textContent = text;
    el.style.cssText = `position:absolute;left:50%;top:32%;transform:translate(-50%,-50%);z-index:35;pointer-events:none;font-weight:900;font-size:clamp(28px,6vw,64px);color:${color};-webkit-text-stroke:3px rgba(0,0,0,0.85);text-shadow:0 4px 18px rgba(0,0,0,0.7);opacity:0;transition:opacity .25s ease-out,top .6s ease-out;white-space:nowrap;`;
    this.host.appendChild(el); this.fxNodes.push(el);
    requestAnimationFrame(() => { el.style.opacity = "1"; el.style.top = "28%"; });
    window.setTimeout(() => { el.style.opacity = "0"; }, 1500);
    window.setTimeout(() => { el.remove(); this.fxNodes = this.fxNodes.filter((n) => n !== el); }, 1900);
  }
  private ensureFxStyles() {
    if (typeof document === "undefined" || document.getElementById("op-fx-style")) return;
    const st = document.createElement("style"); st.id = "op-fx-style";
    st.textContent = "@keyframes opblaze{0%{opacity:.4}100%{opacity:.78}}";
    document.head.appendChild(st);
  }
  // 종말의 현신: 블랙홀 — 전 적을 끌어당기고 큰 피해
  private blackhole() {
    const p = this.player.position;
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.1, p.z), 0x9b6bff, 30);
    this.spawnBurst(new THREE.Vector3(p.x, p.y + 1, p.z), 0x9b6bff, 44, 11);
    for (const e of [...this.enemies]) {
      if (e.isBoss) { this.damageEnemy(e, 140 * this.damageMult, new THREE.Vector3()); continue; }
      e.obj.position.x += (p.x - e.obj.position.x) * 0.6; e.obj.position.z += (p.z - e.obj.position.z) * 0.6;
      this.damageEnemy(e, 80 * this.damageMult, new THREE.Vector3());
    }
    this.sfx.blip(80, 0.5, "sawtooth", 0.08);
  }
  private randomEnemy(maxDist: number): Enemy | null {
    const p = this.player.position;
    const near = this.enemies.filter((e) => { const dx = e.obj.position.x - p.x, dz = e.obj.position.z - p.z; return dx * dx + dz * dz <= maxDist * maxDist; });
    return near.length ? near[Math.floor(Math.random() * near.length)] : null;
  }
  private nearestEnemyTo(pos: THREE.Vector3, maxDist: number, exclude?: Set<number>): Enemy | null {
    let best: Enemy | null = null, bd = maxDist * maxDist;
    for (const e of this.enemies) { if (exclude?.has(e.id)) continue; const dx = e.obj.position.x - pos.x, dz = e.obj.position.z - pos.z; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  private playerBlast(x: number, z: number, radius: number, dmg: number, color: number) {
    const gy = this.terrainHeight(x, z);
    this.spawnRing(new THREE.Vector3(x, gy + 0.12, z), color, radius);
    this.spawnBurst(new THREE.Vector3(x, gy + 0.4, z), color, 16, 7);
    for (const e of this.enemies) { const dx = e.obj.position.x - x, dz = e.obj.position.z - z; const d2 = dx * dx + dz * dz; if (d2 <= radius * radius) { const d = Math.sqrt(d2) || 1; this.damageEnemy(e, dmg, new THREE.Vector3(dx / d, 0, dz / d).multiplyScalar(e.isBoss ? 3 : 12)); } }
    this.sfx.blip(260, 0.1, "square", 0.04);
  }
  private radialShrapnel(count: number, dmg: number, color: number) {
    for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2; this.fireSpecial(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), undefined, dmg, color, 22, 0.6); }
    this.spawnBurst(new THREE.Vector3(this.player.position.x, this.player.position.y + 0.6, this.player.position.z), color, 12, 6);
  }
  private fireSpecial(dir: THREE.Vector3, behavior: "home" | "boom" | undefined, damage: number, color: number, speed: number, life: number) {
    let mat = this.partMats.get(color); if (!mat) { mat = new THREE.MeshBasicMaterial({ color }); this.noOutline(mat); this.partMats.set(color, mat); }
    const mesh = new THREE.Mesh(this.boltGeo, mat);
    mesh.position.set(this.player.position.x, this.player.position.y + 1.1, this.player.position.z);
    this.scene.add(mesh);
    this.projectiles.push({ mesh, vel: dir.clone().multiplyScalar(speed), damage, knockback: this.projectileKnockback, life, pierce: 999, hit: new Set(), age: 0, behavior, speed, boomT: 0.85 });
  }
  private addPatch(x: number, z: number, r: number, life: number, dmg: number, slow: number, color: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });
    this.noOutline(mat);
    const mesh = new THREE.Mesh(this.discGeo, mat); mesh.rotation.x = -Math.PI / 2; mesh.scale.setScalar(r); mesh.position.set(x, this.terrainHeight(x, z) + 0.08, z);
    this.scene.add(mesh); this.patches.push({ mesh, x, z, r, life, maxLife: life, dmg, slow, tick: 0 });
  }
  private updatePatches(dt: number) {
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const pt = this.patches[i]; pt.life -= dt; pt.tick -= dt;
      (pt.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.4 * (pt.life / pt.maxLife));
      if (pt.tick <= 0) { pt.tick = 0.3; for (const e of this.enemies) { const dx = e.obj.position.x - pt.x, dz = e.obj.position.z - pt.z; if (dx * dx + dz * dz <= pt.r * pt.r) { this.damageEnemy(e, pt.dmg, new THREE.Vector3()); if (pt.slow > 0) e.slow = Math.max(e.slow, pt.slow); } } }
      if (pt.life <= 0) { this.scene.remove(pt.mesh); (pt.mesh.material as THREE.Material).dispose(); this.patches.splice(i, 1); }
    }
  }
  private nearestEnemy(maxDist: number): Enemy | null {
    let best: Enemy | null = null, bestD = maxDist * maxDist; const p = this.player.position;
    for (const e of this.enemies) { const dx = e.obj.position.x - p.x, dz = e.obj.position.z - p.z; const d = dx * dx + dz * dz; if (d < bestD) { bestD = d; best = e; } }
    return best;
  }
  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]; p.age = (p.age ?? 0) + dt;
      // 유도/부메랑 거동
      if (p.behavior === "home") { const t = this.nearestEnemyTo(p.mesh.position, 34, p.hit); if (t) { const dir = new THREE.Vector3(t.obj.position.x - p.mesh.position.x, 0, t.obj.position.z - p.mesh.position.z).normalize(); p.vel.lerp(dir.multiplyScalar(p.speed ?? 18), 0.12); } p.mesh.rotation.y += dt * 12; }
      else if (p.behavior === "boom") { p.mesh.rotation.y += dt * 18; if (p.age > (p.boomT ?? 0.85)) { const dir = new THREE.Vector3(this.player.position.x - p.mesh.position.x, 0, this.player.position.z - p.mesh.position.z).normalize(); p.vel.copy(dir.multiplyScalar(p.speed ?? 20)); if (p.age > (p.boomT ?? 0.85) + 0.15 && p.mesh.position.distanceTo(this.player.position) < 1.4) p.life = 0; } }
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.position.y = this.terrainHeight(p.mesh.position.x, p.mesh.position.z) + 1.1; // 언덕 따라감
      if (p.isArrow) p.mesh.rotation.y = Math.atan2(p.vel.x, p.vel.z); // 화살 진행 방향 정렬
      p.life -= dt;
      let dead = p.life <= 0;
      if (!dead) for (const e of this.enemies) {
        if (p.hit.has(e.id)) continue;
        const dx = e.obj.position.x - p.mesh.position.x, dz = e.obj.position.z - p.mesh.position.z;
        if (dx * dx + dz * dz <= (e.radius + 0.3) ** 2) {
          this.damageEnemy(e, p.damage, p.vel.clone().setY(0).normalize().multiplyScalar(p.knockback)); p.hit.add(e.id);
          this.spawnBurst(p.mesh.position.clone(), 0xfff2a0, 5, 5); // 타격 스파크
          if (Math.random() < 0.16) this.tryHitText(e.obj.position, e.isBoss || e.isMini); // 만화 타격 텍스트
          // 총잡이 도탄: 가까운 다른 적으로 튕김
          if (p.ricochet && p.ricochet > 0) { const nxt = this.nearestEnemyTo(p.mesh.position, 24, p.hit); if (nxt) { p.ricochet--; const dir = new THREE.Vector3(nxt.obj.position.x - p.mesh.position.x, 0, nxt.obj.position.z - p.mesh.position.z).normalize(); p.vel.copy(dir.multiplyScalar(p.speed ?? p.vel.length())); break; } }
          if (p.pierce <= 0) { dead = true; break; } p.pierce--;
        }
      }
      if (dead) { this.scene.remove(p.mesh); this.projectiles.splice(i, 1); }
    }
  }
  private damageEnemy(e: Enemy, dmg: number, knock: THREE.Vector3) {
    let d = dmg; let crit = false;
    if (this.ability === "assassin" && Math.random() < 0.28) { d *= 2.8; crit = true; } // 그림자 암살자 치명타
    if (this.ability === "brawler") d *= 1 + (1 - this.hp / this.maxHp) * 1.4; // 격투가: 체력 낮을수록 강함
    if (this.ability === "onepunch" && !e.isBoss) { d = e.maxHp + 99999; crit = true; knock.multiplyScalar(2.6); this.spawnBurst(new THREE.Vector3(e.obj.position.x, e.obj.position.y + 1.3, e.obj.position.z), 0xfff2a0, 12, 13); } // 원펀맨: 펀치로 공중에 날려 삭제
    d *= this.abilityDmgMul;
    e.hp -= d; e.flash = 0.1; e.hitT = STATIC_HIT_DUR; // 피격 플래시 + 정적모델 움찔
    if (!e.isBoss) e.knock.add(knock); else e.knock.add(knock.multiplyScalar(0.04));
    if (this.ability === "bloodmage") this.hp = Math.min(this.maxHp, this.hp + d * 0.06); // 흡혈
    if (this.ability === "frost") e.slow = Math.max(e.slow, 1.8); // 빙설: 피격 둔화
    if (crit) this.tryHitText(e.obj.position, true);
    if (e.hp <= 0) this.killEnemy(e);
  }

  // ----- 적 + 보스 패턴 -----
  private updateEnemies(dt: number) {
    const p = this.player.position;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.contactCd > 0) e.contactCd -= dt; if (e.orbitCd > 0) e.orbitCd -= dt; if (e.stun > 0) e.stun -= dt; if (e.slow > 0) e.slow -= dt;
      if (e.flash > 0) { e.flash -= dt; const on = e.flash > 0; for (const m of e.flashMats) { if (on) { m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = 1; } else { m.emissive.setHex(m.userData.be as number); m.emissiveIntensity = m.userData.bi as number; } } }
      const toX = p.x - e.obj.position.x, toZ = p.z - e.obj.position.z; const dist = Math.hypot(toX, toZ) || 1;
      if (dist > this.despawnDist && !e.isBoss) { this.scene.remove(e.obj); this.disposeEnemy(e); this.enemies.splice(i, 1); continue; }
      let spd = e.speed;
      if (e.isBoss) spd = this.updateBossAI(e, dt, toX / dist, toZ / dist);
      if (e.stun > 0) spd = 0; // 기절 중 이동 정지
      else if (e.slow > 0) spd *= 0.4; // 빙결/감속
      if (this.stealth && !e.isBoss) spd *= 0.3; // 수풀 은신 중 접근 둔화
      if (this.preview) spd = 0; // DEV 프리뷰: 제자리 고정
      e.obj.position.x += (toX / dist) * spd * dt; e.obj.position.z += (toZ / dist) * spd * dt;
      if (e.knock.lengthSq() > 0.0001) { e.obj.position.addScaledVector(e.knock, dt); e.knock.multiplyScalar(Math.pow(0.0025, dt)); }
      // 아레나 밖으로 못 나가게
      const er = Math.hypot(e.obj.position.x, e.obj.position.z);
      if (er > ARENA - 1) { const f = (ARENA - 1) / er; e.obj.position.x *= f; e.obj.position.z *= f; }
      e.obj.rotation.y = Math.atan2(toX, toZ) + (ENEMY_YAW[e.kind] ?? 0); // 플레이어 바라보기 + 모델별 정면 보정

      e.phase += dt * e.speed * 2.2; const s = Math.sin(e.phase); const groundY = this.terrainHeight(e.obj.position.x, e.obj.position.z);
      if (e.model) {
        e.model.mixer.update(dt);
        if (e.model.walk || e.model.attack) {
          // 스켈레탈 애니 보유 모델
          const floatY = e.kind === "reaper" ? 0.5 + Math.sin(e.phase * 0.8) * 0.25 : 0;
          e.obj.position.y = groundY + e.yOffset + floatY;
        } else {
          // 정적 GLB(Meshy 등): 절차적 전신 모션(걷기 뒤뚱 + 공격 돌진 + 피격 움찔)
          e.obj.position.y = groundY + e.yOffset + this.animateStaticEnemy(e, dt);
        }
      } else {
        let bob = 0;
        if (e.kind === "slime") { const w = Math.sin(e.phase * 1.6); e.obj.scale.set(e.scale * (1 - w * 0.12), e.scale * (1 + w * 0.18), e.scale * (1 - w * 0.12)); bob = Math.max(0, w) * 0.25; }
        else if (e.kind === "bat") { if (e.parts.armL && e.parts.armR) { const f = Math.sin(e.phase * 3) * 0.9; e.parts.armL.rotation.z = f; e.parts.armR.rotation.z = -f; } bob = Math.sin(e.phase * 1.5) * 0.25; }
        else if (e.parts.legL && e.parts.legR) { const amp = e.kind === "goblin" ? 0.9 : e.kind === "orc" ? 0.5 : 0.7; e.parts.legL.rotation.x = s * amp; e.parts.legR.rotation.x = -s * amp; if (e.parts.armL && e.parts.armR) { e.parts.armL.rotation.x = -s * amp * 0.8; e.parts.armR.rotation.x = s * amp * 0.8; } bob = Math.abs(s) * 0.1; }
        else if (e.kind === "reaper") bob = 0.4 + Math.sin(e.phase * 0.8) * 0.22; // 사신 공중 부양
        else if (e.isBoss) bob = Math.abs(Math.sin(e.phase * 0.6)) * 0.3;
        e.obj.position.y = groundY + e.yOffset + bob;
      }

      if (dist <= e.radius + 0.7 && e.contactCd <= 0 && this.invuln <= 0 && this.grounded) { // 공중(점프)엔 접촉 데미지 X
        this.hurtPlayer(e.damage); e.contactCd = 0.6;
        if (e.model?.attack && !e.model.attacking && !e.model.skilling) { e.model.attacking = true; e.model.walk?.fadeOut(0.1); e.model.attack.reset().fadeIn(0.1).play(); }
        else e.atkT = STATIC_ATK_DUR; // 정적/절차 모델 → 돌진 모션
        // 타격 임팩트: 접촉 지점 버스트 + 카메라 흔들림 + 사운드
        const ix = (p.x + e.obj.position.x) / 2, iz = (p.z + e.obj.position.z) / 2;
        this.spawnBurst(new THREE.Vector3(ix, p.y + 1.0, iz), 0xff5a3a, 10, 7);
        this.spawnRing(new THREE.Vector3(ix, p.y + 0.6, iz), 0xff7a4a, 3);
        this.camShake = Math.min(0.8, this.camShake + (e.isBoss ? 0.6 : e.isMini ? 0.4 : 0.22));
        this.sfx.blip(e.isBoss ? 70 : 120, 0.18, "square", 0.06);
      }
    }
    this.separateEnemies();
  }
  // 정적 GLB 적 절차적 전신 모션 — inner(정규화 모델)에 걷기 뒤뚱/호버/돌진/피격움찔 적용, 월드 bob 반환
  private animateStaticEnemy(e: Enemy, dt: number): number {
    const inner = e.obj.children[0] as THREE.Object3D | undefined;
    const p = e.phase, s = Math.sin(p);
    if (e.atkT && e.atkT > 0) e.atkT -= dt;
    if (e.hitT && e.hitT > 0) e.hitT -= dt;
    const atk = e.atkT && e.atkT > 0 ? Math.sin((1 - e.atkT / STATIC_ATK_DUR) * Math.PI) : 0; // 0→1→0 돌진
    const hit = e.hitT && e.hitT > 0 ? e.hitT / STATIC_HIT_DUR : 0;                             // 1→0 움찔
    if (inner) { inner.position.set(0, 0, 0); inner.rotation.set(0, 0, 0); inner.scale.setScalar(1); }
    let bob = 0;
    if (e.kind === "reaper") {
      bob = 0.5 + Math.sin(p * 0.8) * 0.25; // 부양
      if (inner) { inner.rotation.z = Math.sin(p * 0.6) * 0.05; inner.position.z = atk * 0.5; inner.rotation.x = -atk * 0.3; }
    } else if (e.kind === "slime") {
      const w = Math.sin(p * 1.6);
      if (inner) inner.scale.set(1 - w * 0.12, 1 + w * 0.18, 1 - w * 0.12); // 말랑 바운스
      bob = Math.max(0, w) * 0.22 + atk * 0.12;
      if (inner) inner.position.z = atk * 0.3;
    } else if (e.kind === "bat") {
      bob = Math.sin(p * 1.5) * 0.3; // 호버
      if (inner) { inner.rotation.z = Math.sin(p * 3) * 0.14; inner.position.z = atk * 0.4; inner.rotation.x = -atk * 0.3; }
    } else {
      // 인간형/사족: 좌우 뒤뚱 + 스텝 상하 + 공격 앞 돌진
      bob = Math.abs(s) * 0.06;
      if (inner) { inner.rotation.z = s * 0.05; inner.rotation.x = Math.sin(p * 2) * 0.02 - atk * 0.42; inner.position.z = atk * 0.5; }
    }
    if (inner && hit > 0) { inner.position.z -= hit * 0.18; inner.scale.multiplyScalar(1 - hit * 0.08); } // 피격 리코일
    return bob;
  }
  // 적끼리 겹치지 않도록 밀어냄 (뭉침 방지)
  private separateEnemies() {
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (a.isBoss) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]; if (b.isBoss) continue;
        const dx = b.obj.position.x - a.obj.position.x, dz = b.obj.position.z - a.obj.position.z;
        const min = a.radius + b.radius, d2 = dx * dx + dz * dz;
        if (d2 > 0.0001 && d2 < min * min) {
          const d = Math.sqrt(d2), push = (min - d) * 0.5, nx = dx / d, nz = dz / d;
          a.obj.position.x -= nx * push; a.obj.position.z -= nz * push;
          b.obj.position.x += nx * push; b.obj.position.z += nz * push;
        }
      }
    }
  }
  private updateBossAI(e: Enemy, dt: number, nx: number, nz: number): number {
    if (!e.phase2 && e.hp < e.maxHp * 0.5) { e.phase2 = true; e.speed *= 1.35; e.name = e.name + " (각성)"; for (const m of e.flashMats) { m.userData.be = 0xff2200; m.userData.bi = 0.7; } this.spawnBurst(e.obj.position, 0xff2200, 40, 10); this.sfx.blip(70, 0.5, "sawtooth", 0.09); }
    const chargeSpd = e.phase2 ? 22 : 16; const cd = e.phase2 ? 2.4 : 4.2;
    e.bossTimer -= dt;
    if (e.skillCd != null) e.skillCd -= dt;
    const sk = e.bossKind ? BOSS_SKILLS[e.bossKind] : undefined;
    if (e.state === "chase") {
      // 10초 쿨다운 스킬 우선(사용자 애니 시전 모션) — 각성 시 쿨타임 단축
      if (sk && (e.skillCd ?? 0) <= 0) {
        e.state = "skill"; e.stateTime = sk.cast; e.skilled = false; e.skillCd = e.phase2 ? 7 : 10;
        if (e.model?.skill) { e.model.skilling = true; e.model.walk?.fadeOut(0.12); e.model.attack?.fadeOut(0.05); e.model.skill.reset().fadeIn(0.12).play(); }
        else { e.atkT = STATIC_ATK_DUR * 1.6; } // 정적(joker): 절차적 돌진 연출로 대체
        const gy = this.terrainHeight(e.obj.position.x, e.obj.position.z);
        this.spawnRing(new THREE.Vector3(e.obj.position.x, gy + 0.2, e.obj.position.z), sk.color, 22);
        this.sfx.blip(150, 0.3, "sawtooth", 0.07);
        return 0;
      }
      if (e.bossTimer <= 0) { if (Math.random() < 0.5) { e.state = "charge"; e.stateTime = 1.1; e.chargeDir.set(nx, 0, nz); for (const m of e.flashMats) { m.emissive.setHex(0xff3030); m.emissiveIntensity = 0.9; } } else { e.state = "slam"; e.stateTime = 0.9; e.slammed = false; } }
      return e.speed;
    }
    if (e.state === "charge") { e.stateTime -= dt; e.obj.position.x += e.chargeDir.x * chargeSpd * dt; e.obj.position.z += e.chargeDir.z * chargeSpd * dt; if (e.stateTime <= 0) { e.state = "chase"; e.bossTimer = cd; for (const m of e.flashMats) { m.emissive.setHex(m.userData.be as number); m.emissiveIntensity = m.userData.bi as number; } } return 0; }
    if (e.state === "skill") { // 제자리 시전 → hit 타이밍에 효과 발동
      e.stateTime -= dt;
      if (sk && !e.skilled && e.stateTime <= sk.cast - sk.hit) { this.bossSkillEffect(e, sk); e.skilled = true; }
      if (e.stateTime <= 0) { e.state = "chase"; e.bossTimer = cd; }
      return 0;
    }
    e.stateTime -= dt;
    if (!e.slammed && e.stateTime <= 0.4) { this.spawnShock(e.obj.position.x, e.obj.position.z, 26); if (e.phase2) this.spawnShock(e.obj.position.x, e.obj.position.z, 20); e.slammed = true; this.sfx.blip(70, 0.4, "sawtooth", 0.09); }
    if (e.stateTime <= 0) { e.state = "chase"; e.bossTimer = cd; }
    return 0;
  }
  // 보스 스킬 효과 — 시전 애니의 "타격" 타이밍에 호출. spawnShock(링 충격파, 점프로 회피) 재사용.
  private bossSkillEffect(e: Enemy, sk: BossSkill) {
    const x = e.obj.position.x, z = e.obj.position.z;
    const dmg = e.damage * sk.dmgMul;
    this.camShake = Math.min(1.0, this.camShake + 0.55);
    this.spawnBurst(new THREE.Vector3(x, e.obj.position.y + 1.6, z), sk.color, 44, 11);
    this.spawnRing(new THREE.Vector3(x, this.terrainHeight(x, z) + 0.2, z), sk.color, 20);
    this.sfx.blip(90, 0.45, "sawtooth", 0.1);
    if (sk.pattern === "line") { // 플레이어 방향으로 지면 충격파 3연
      const dx = this.player.position.x - x, dz = this.player.position.z - z; const d = Math.hypot(dx, dz) || 1;
      for (let i = 0; i < 3; i++) { const t = 2.5 + i * 3.4; this.spawnShock(x + (dx / d) * t, z + (dz / d) * t, dmg); }
    } else { // nova/radial: 제자리 폭발(각성/radial은 2중)
      this.spawnShock(x, z, dmg);
      if (sk.pattern === "radial" || e.phase2) this.spawnShock(x, z, dmg * 0.85);
    }
  }
  private disposeEnemy(e: Enemy) { for (const m of e.flashMats) m.dispose(); if (e.model) { e.model.mixer.stopAllAction(); e.model.mixer.uncacheRoot(e.obj); } }
  private killEnemy(e: Enemy) {
    const idx = this.enemies.indexOf(e); if (idx < 0) return;
    this.enemies.splice(idx, 1); this.scene.remove(e.obj); this.disposeEnemy(e); this.kills++;
    if (e.isBoss) { this.boss = null; this.spawnBurst(e.obj.position, 0xffcc33, 70, 12); this.spawnRing(new THREE.Vector3(e.obj.position.x, this.terrainHeight(e.obj.position.x, e.obj.position.z) + 0.2, e.obj.position.z), 0xffd700, 20); this.sfx.blip(180, 0.4, "triangle", 0.08); this.spawnPortal(e.obj.position.x, e.obj.position.z); this.spawnChest("gold", e.obj.position.clone()); }
    else { this.spawnBurst(e.obj.position, e.isMini ? 0xffcc33 : e.isElite ? 0x00e5ff : 0xdddddd, e.isMini ? 30 : e.isElite ? 20 : 8, e.isMini ? 8 : 6); if (e.isMini || e.isElite) this.tryHitText(e.obj.position, true); if (e.isMini) this.cb.onMiniKill?.(); this.sfx.blip(220, 0.05, "square", 0.025); }
    // 빙설: 빙결된 적 처치 시 광역 서리 폭발
    if (this.ability === "frost" && (e.slow > 0 || e.stun > 0)) this.playerBlast(e.obj.position.x, e.obj.position.z, 4.5, 18 * this.damageMult, 0x9fe6ff);
    if (this.ability === "void" && !e.isBoss) this.voidGauge++; // 블랙홀 게이지 충전
    if (this.ability === "rift" && !e.isBoss) this.collapseGauge++; // 차원 붕괴 게이지 충전
    if (this.ability === "onepunch" && this.opEvolved && this.opUltTimer <= 0 && !e.isBoss) this.opUltGauge++; // 멸망의 주먹 게이지 충전(궁극기 중에는 정지)
    if (this.ability === "bloodmage") { this.killStacks++; this.maxHp += 1; } // 혈마법사: 처치 누적 성장
    const lootMul = (this.ability === "miner" || this.ability === "chrono") ? 2 : 1; // 광부/시공: 재화·경험치 2배
    this.dropPickup(e.obj.position, "xp", e.xp * lootMul); this.dropPickup(e.obj.position, "gold", e.gold * lootMul);
    if (this.ability === "miner" && Math.random() < 0.05) this.dropPickup(e.obj.position, "gold", 3);
    if (e.dropsKey) { this.keyCount++; this.spawnBurst(e.obj.position.clone().setY(e.obj.position.y + 1), 0xffe14a, 20, 6); this.sfx.blip(880, 0.14, "triangle", 0.05); }
    if (e.isBoss) { for (let i = 0; i < 6; i++) this.dropPickup(e.obj.position, "gold", 18); this.dropPickup(e.obj.position, "heal", 1); }
    else if (e.isMini) this.dropPickup(e.obj.position, "heal", 1);
    else if (Math.random() < 0.03) this.dropPickup(e.obj.position, "heal", 1);
  }
  private hurtPlayer(dmg: number) {
    // 성기사: 보호막이 피해를 막고 신성 폭발
    if (this.shield > 0) { this.shield = 0; this.invuln = 0.6; this.playerBlast(this.player.position.x, this.player.position.z, 6, 30 * this.damageMult, 0xffe6a3); this.spawnHitText(this.player.position.clone(), "방어!", "#ffe6a3"); this.abTimerA = 4; return; }
    if (this.ability === "assassin" && Math.random() < 0.24) { this.spawnHitText(this.player.position.clone(), "회피!", "#9fe6ff"); this.invuln = 0.25; return; } // 그림자 암살자 회피
    this.hp -= dmg; this.invuln = 0.3; this.spawnBurst(new THREE.Vector3(this.player.position.x, this.player.position.y + 1, this.player.position.z), 0xff4444, 6, 4); this.sfx.blip(140, 0.12, "sawtooth", 0.05);
    this.pushHud();
  }

  // ----- 검기 궤적(슬래시) -----
  private spawnSlash(color = 0xbfeeff) {
    const geo = new THREE.RingGeometry(1.15, 1.75, 30, 1, Math.PI * 0.16, Math.PI * 0.68);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    this.noOutline(mat);
    const mesh = new THREE.Mesh(geo, mat);
    const p = this.player.position, fx = Math.sin(this.playerAngle), fz = Math.cos(this.playerAngle);
    mesh.position.set(p.x + fx * 0.7, p.y + 1.1, p.z + fz * 0.7);
    mesh.rotation.y = this.playerAngle; mesh.rotation.z = -0.3;
    this.scene.add(mesh);
    this.slashes.push({ mesh, life: 0.22, maxLife: 0.22 });
  }
  private updateSlashes(dt: number) {
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i]; s.life -= dt; const k = Math.max(0, s.life / s.maxLife);
      s.mesh.scale.setScalar(1 + (1 - k) * 0.55);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.95 * k;
      if (s.life <= 0) { this.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); s.mesh.geometry.dispose(); this.slashes.splice(i, 1); }
    }
  }

  // ----- 포탈 / 챕터 -----
  private spawnPortal(x: number, z: number) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.3, 14, 36), new THREE.MeshStandardMaterial({ color: 0x9b6bff, emissive: 0x7b3bff, emissiveIntensity: 1.6, flatShading: true }));
    g.add(ring);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.5, 32), new THREE.MeshBasicMaterial({ color: 0xcbb3ff, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    g.add(disc);
    g.position.set(x, this.terrainHeight(x, z) + 2.2, z);
    this.toonify(g);
    this.scene.add(g);
    this.portal = { group: g, x, z };
    this.spawnBurst(g.position, 0x9b6bff, 40, 8);
  }
  private updatePortal(dt: number) {
    if (!this.portal) return;
    this.portal.group.rotation.z += dt * 1.5;
    const d = Math.hypot(this.player.position.x - this.portal.x, this.player.position.z - this.portal.z);
    if (d < 2.6) this.advanceChapter();
  }
  private advanceChapter() {
    if (this.portal) { this.scene.remove(this.portal.group); this.portal = null; }
    this.chapter++;
    this.themeIndex = (this.themeIndex + 1) % THEMES.length; this.theme = THEMES[this.themeIndex];
    // 정리
    for (const e of this.enemies) { this.scene.remove(e.obj); this.disposeEnemy(e); } this.enemies = []; this.boss = null;
    for (const p of this.projectiles) this.scene.remove(p.mesh); this.projectiles = [];
    for (const g of this.pickups) this.scene.remove(g.mesh); this.pickups = [];
    for (const s of this.shocks) { this.scene.remove(s.mesh); s.mesh.geometry.dispose(); (s.mesh.material as THREE.Material).dispose(); } this.shocks = [];
    for (const r of this.rings) { this.scene.remove(r.mesh); (r.mesh.material as THREE.Material).dispose(); } this.rings = [];
    for (const h of this.hitTexts) { this.scene.remove(h.sprite); (h.sprite.material as THREE.Material).dispose(); } this.hitTexts = [];
    for (const pt of this.patches) { this.scene.remove(pt.mesh); (pt.mesh.material as THREE.Material).dispose(); } this.patches = [];
    this.stealth = false; this.abilityDmgMul = 1; this.stillTime = 0; this.abTimerA = 1.5;
    for (const c of this.chests) this.scene.remove(c.group); this.chests = [];
    this.buildEnvironment();
    this.player.position.set(0, this.terrainHeight(0, 0), 0); this.jumpY = 0; this.velY = 0;
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.4);
    this.nextBossTime = this.time + 300; this.spawnTimer = 1; this.nextMiniTime = this.time + 20; this.nextSilverChest = this.time + 15; this.nextMagnetDrop = this.time + 30;
    this.sfx.blip(520, 0.3, "triangle", 0.07);
    this.pushHud();
  }

  // ----- 보물상자 / 열쇠 -----
  private buildChest(kind: "silver" | "gold"): THREE.Group {
    const g = new THREE.Group();
    const col = kind === "gold" ? 0xffcf4d : 0xc0c8d0;
    const emi = kind === "gold" ? 0xffaa00 : 0x8899aa;
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.9, flatShading: true });
    const metal = new THREE.MeshStandardMaterial({ color: col, emissive: emi, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.3, flatShading: true });
    const base = this.mk(new THREE.BoxGeometry(1.1, 0.7, 0.8), wood, 0, 0.35, 0); g.add(base);
    const lid = this.mk(new THREE.BoxGeometry(1.14, 0.35, 0.84), wood, 0, 0.85, 0); g.add(lid);
    g.add(this.mk(new THREE.BoxGeometry(1.18, 0.12, 0.88), metal, 0, 0.72, 0));
    g.add(this.mk(new THREE.BoxGeometry(0.2, 0.3, 0.1), metal, 0, 0.6, 0.44));
    this.toonify(g);
    return g;
  }
  private spawnChest(kind: "silver" | "gold", at?: THREE.Vector3) {
    const pos = at ?? this.spawnPos();
    const g = this.buildChest(kind);
    g.position.set(pos.x, this.terrainHeight(pos.x, pos.z) + 0.1, pos.z);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.scene.add(g);
    this.chests.push({ group: g, x: pos.x, z: pos.z, kind });
  }
  private updateChests(dt: number) {
    const p = this.player.position; this.chestKindNearby = null;
    for (let i = this.chests.length - 1; i >= 0; i--) {
      const c = this.chests[i];
      c.group.rotation.y += dt * 0.6;
      c.group.position.y = this.terrainHeight(c.x, c.z) + 0.1 + Math.sin(this.time * 2 + i) * 0.06;
      const d = Math.hypot(p.x - c.x, p.z - c.z);
      if (d < 3) this.chestKindNearby = c.kind;
      if (d < 1.6 && this.keyCount > 0 && this.mode === "playing") {
        this.keyCount--; this.scene.remove(c.group); this.chests.splice(i, 1);
        this.openChest(c.kind); return;
      }
    }
  }
  private openChest(kind: "silver" | "gold") {
    this.mode = "levelup"; this.unlockPointer();
    this.spawnBurst(this.player.position.clone().setY(this.player.position.y + 1), kind === "gold" ? 0xffcf4d : 0xc0c8d0, 30, 7);
    this.sfx.blip(kind === "gold" ? 700 : 500, 0.2, "triangle", 0.06);
    if (kind === "gold") {
      // 골드 상자: 필드의 적이 2배 이상 강해짐 + 레전드 선택
      this.enemyPowerMul *= 2;
      for (const e of this.enemies) { if (e.isBoss) continue; e.maxHp *= 2; e.hp *= 2; e.damage *= 2; }
      this.spawnRing(this.player.position.clone().setY(this.terrainHeight(this.player.position.x, this.player.position.z) + 0.1), 0xff3030, 14);
    }
    this.cb.onLevelUp(kind === "gold" ? this.rollLegendary(3) : this.rollChoices(3));
    this.pushHud();
  }
  private rollLegendary(n: number): Upgrade3D[] {
    const pool: Upgrade3D[] = [
      { id: "leg_damage", title: "광폭화", description: "전체 데미지 +40%", icon: "💢", rarity: "legendary" },
      { id: "leg_haste", title: "초속공", description: "공격속도 +30%", icon: "🌀", rarity: "legendary" },
      { id: "leg_multi", title: "다중포화", description: "발사체 개수 +2", icon: "🎆", rarity: "legendary" },
      { id: "leg_hp", title: "불멸의 심장", description: "최대 체력 +80 / 완전 회복", icon: "💗", rarity: "legendary" },
      { id: "leg_speed", title: "질풍신속", description: "이동 속도 +2.5", icon: "🌪️", rarity: "legendary" },
      { id: "leg_jump", title: "비상", description: "추가 점프 +1", icon: "🪽", rarity: "legendary" },
      { id: "leg_power", title: "파괴의 일격", description: "데미지 +20% · 넉백 +10", icon: "☄️", rarity: "legendary" },
    ];
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    return pool.slice(0, n);
  }

  // ----- 충격파 -----
  private spawnShock(cx: number, cz: number, dmg: number) {
    const shockMat = new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
    this.noOutline(shockMat);
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.3, 40), shockMat);
    mesh.rotation.x = -Math.PI / 2; mesh.position.set(cx, this.terrainHeight(cx, cz) + 0.3, cz); this.scene.add(mesh);
    this.shocks.push({ mesh, r: 1, maxR: 16, dmg, cx, cz, hit: false });
  }
  private updateShocks(dt: number) {
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      const s = this.shocks[i]; s.r += 20 * dt; s.mesh.scale.setScalar(s.r);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 * (1 - s.r / s.maxR));
      const pd = Math.hypot(this.player.position.x - s.cx, this.player.position.z - s.cz);
      if (!s.hit && Math.abs(pd - s.r) < 1.6 && this.invuln <= 0 && this.grounded) { this.hurtPlayer(s.dmg); s.hit = true; } // 공중이면 충격파 회피
      if (s.r >= s.maxR) { this.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); s.mesh.geometry.dispose(); this.shocks.splice(i, 1); }
    }
  }

  // ----- 픽업 -----
  private dropPickup(pos: THREE.Vector3, kind: Pickup["kind"], value: number) {
    let mesh: THREE.Mesh;
    if (kind === "xp") mesh = new THREE.Mesh(this.xpGeo, this.xpMat);
    else if (kind === "gold") { mesh = new THREE.Mesh(this.goldGeo, this.goldMat); }
    else if (kind === "magnet") mesh = new THREE.Mesh(this.magnetGeo, this.magnetMat);
    else mesh = new THREE.Mesh(this.healGeo, this.healMat);
    const ox = pos.x + (Math.random() - 0.5) * 1.2, oz = pos.z + (Math.random() - 0.5) * 1.2;
    const yoff = kind === "magnet" ? 1.0 : 0.7;
    mesh.position.set(ox, this.terrainHeight(ox, oz) + yoff, oz); mesh.castShadow = true; this.scene.add(mesh);
    this.pickups.push({ mesh, kind, value, float: Math.random() * Math.PI * 2, magnetized: false });
  }
  // 자석 획득 → 필드의 모든 픽업을 플레이어에게 흡수
  private activateMagnet() {
    for (const g of this.pickups) if (g.kind !== "magnet") g.magnetized = true;
    this.spawnRing(this.player.position.clone().setY(this.player.position.y + 0.3), 0xff4b4b, 14);
    this.spawnBurst(this.player.position.clone().setY(this.player.position.y + 1), 0xff4b4b, 18, 7);
    this.sfx.blip(520, 0.25, "triangle", 0.06);
  }
  private updatePickups(dt: number) {
    const p = this.player.position;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const g = this.pickups[i]; g.float += dt * 3; g.mesh.rotation.y += dt * (g.kind === "gold" ? 3.2 : 2.5);
      const toX = p.x - g.mesh.position.x, toZ = p.z - g.mesh.position.z; const dist = Math.hypot(toX, toZ) || 1;
      if (g.magnetized) { const speed = 14 + (1 - Math.min(1, dist / 60)) * 26; g.mesh.position.x += (toX / dist) * speed * dt; g.mesh.position.z += (toZ / dist) * speed * dt; }
      else if (dist < this.pickupRange) { const speed = 6 + (1 - dist / this.pickupRange) * 18; g.mesh.position.x += (toX / dist) * speed * dt; g.mesh.position.z += (toZ / dist) * speed * dt; }
      const yoff = g.kind === "magnet" ? 1.0 : 0.7;
      g.mesh.position.y = this.terrainHeight(g.mesh.position.x, g.mesh.position.z) + yoff + Math.sin(g.float) * 0.1;
      if (dist < 0.9) {
        if (g.kind === "xp") this.gainXp(g.value);
        else if (g.kind === "gold") { this.gold += g.value; this.sfx.blip(900, 0.04, "square", 0.02); }
        else if (g.kind === "magnet") this.activateMagnet();
        else { this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.3); this.spawnBurst(new THREE.Vector3(p.x, p.y + 1, p.z), 0xff3b5c, 12, 4); this.sfx.blip(660, 0.1, "triangle", 0.05); }
        this.scene.remove(g.mesh); this.pickups.splice(i, 1);
      }
    }
  }

  // ----- 파티클 -----
  private spawnBurst(pos: THREE.Vector3, color: number, count: number, spd: number) {
    let mat = this.partMats.get(color); if (!mat) { mat = new THREE.MeshBasicMaterial({ color }); this.noOutline(mat); this.partMats.set(color, mat); }
    for (let i = 0; i < count; i++) { const mesh = new THREE.Mesh(this.partGeo, mat); mesh.position.copy(pos); this.scene.add(mesh); const a = Math.random() * Math.PI * 2; this.particles.push({ mesh, vel: new THREE.Vector3(Math.cos(a) * spd * Math.random(), 2 + Math.random() * spd, Math.sin(a) * spd * Math.random()), life: 0.5, maxLife: 0.5 }); }
  }
  private updateParticles(dt: number) { for (let i = this.particles.length - 1; i >= 0; i--) { const p = this.particles[i]; p.vel.y -= 18 * dt; p.mesh.position.addScaledVector(p.vel, dt); p.life -= dt; p.mesh.scale.setScalar(Math.max(0.01, p.life / p.maxLife)); if (p.life <= 0) { this.scene.remove(p.mesh); this.particles.splice(i, 1); } } }
  // 바닥에 퍼지는 링 이펙트 (타격/자석/시전)
  private spawnRing(pos: THREE.Vector3, color: number, maxScale: number, up = false) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    this.noOutline(mat);
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    if (up) mesh.rotation.x = 0; else mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(pos); mesh.scale.setScalar(0.4); this.scene.add(mesh);
    this.rings.push({ mesh, life: 0.4, maxLife: 0.4, maxScale });
  }
  private updateRings(dt: number) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.life -= dt; const k = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(0.4 + k * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 * (1 - k));
      if (r.life <= 0) { this.scene.remove(r.mesh); (r.mesh.material as THREE.Material).dispose(); this.rings.splice(i, 1); }
    }
  }
  // 만화 타격 텍스트 (CRASH! / CRANG! ...)
  private makeTextTexture(text: string, color: string): THREE.Texture {
    const key = `${text}|${color}`; const cached = this.hitTexTextures.get(key); if (cached) return cached;
    const cv = document.createElement("canvas"); cv.width = 256; cv.height = 128;
    const ctx = cv.getContext("2d")!;
    ctx.font = "900 72px 'Arial Black', Arial, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineJoin = "round"; ctx.miterLimit = 2;
    ctx.lineWidth = 14; ctx.strokeStyle = "#000000"; ctx.strokeText(text, 128, 70);
    ctx.fillStyle = color; ctx.fillText(text, 128, 70);
    const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 4; this.hitTexTextures.set(key, tex); return tex;
  }
  private spawnHitText(pos: THREE.Vector3, text: string, color: string) {
    const tex = this.makeTextTexture(text, color);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
    const sp = new THREE.Sprite(mat); sp.scale.set(3.4, 1.7, 1);
    sp.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.6 + Math.random() * 0.6, (Math.random() - 0.5) * 1.2));
    this.scene.add(sp); this.hitTexts.push({ sprite: sp, life: 0.7, maxLife: 0.7, vy: 2.4 });
  }
  private readonly hitWords = ["CRASH!", "CRANG!", "BONK!", "POW!", "ZAP!", "BAM!", "SMASH!"];
  private tryHitText(pos: THREE.Vector3, big = false) {
    if (this.hitTextCd > 0) return; this.hitTextCd = big ? 0.12 : 0.22;
    const word = this.hitWords[Math.floor(Math.random() * this.hitWords.length)];
    this.spawnHitText(pos, word, big ? "#ffd21e" : "#ff8a1e");
  }
  private updateHitTexts(dt: number) {
    for (let i = this.hitTexts.length - 1; i >= 0; i--) {
      const h = this.hitTexts[i]; h.life -= dt; const k = h.life / h.maxLife;
      h.sprite.position.y += h.vy * dt; h.vy *= Math.pow(0.1, dt);
      const pop = k > 0.8 ? (1 - k) / 0.2 : 1; // 등장 시 팝
      const s = (0.6 + pop * 0.4);
      h.sprite.scale.set(3.4 * s, 1.7 * s, 1);
      (h.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, k * 1.6);
      if (h.life <= 0) { this.scene.remove(h.sprite); (h.sprite.material as THREE.Material).dispose(); this.hitTexts.splice(i, 1); }
    }
  }

  // ----- 레벨업 (희귀도 특성) -----
  private gainXp(amount: number) { this.xp += amount; this.tryLevelUp(); }
  private tryLevelUp() { if (this.mode !== "playing") return; if (this.xp < this.xpToNext) return; this.xp -= this.xpToNext; this.level++; this.xpToNext = Math.floor(this.xpToNext * 1.35); this.mode = "levelup"; this.unlockPointer(); this.sfx.blip(520, 0.12, "triangle", 0.06); this.cb.onLevelUp(this.rollChoices(3)); this.pushHud(); }
  private rollChoices(n: number): Upgrade3D[] {
    const pool: Upgrade3D[] = [];
    for (const type of ["bolt", "spread", "orbit", "laser", "flame", "melee"] as WeaponType[]) {
      const owned = this.weapons.find((w) => w.type === type); const meta = WEAPON_META[type];
      if (!owned) pool.push({ id: `weapon_new_${type}`, title: `${meta.title} 획득`, description: meta.desc, icon: meta.icon, rarity: "epic" });
      else if (owned.level < meta.max) pool.push({ id: `weapon_up_${type}`, title: `${meta.title} Lv.${owned.level + 1}`, description: "무기 강화", icon: meta.icon, rarity: "rare" });
    }
    const op = this.ability === "onepunch";
    for (const s of STAT_TRAITS) {
      if (op) {
        const lv = this.opTraitLevels[s.id] ?? 0;
        if (lv >= this.traitCap(s.id)) continue;                      // 최대 레벨(전설 전환) 도달 시 제외
        if (this.opEvolved && (s.id === "jump" || s.id === "damage")) continue; // 진화 후 점프·힘 제외
        const label = s.id === "damage" ? "힘(공격력)" : s.title;
        pool.push({ id: s.id, title: `${label} Lv.${lv + 1}`, description: s.description, icon: s.icon, rarity: s.rarity });
      } else {
        pool.push({ id: s.id, title: s.title, description: s.description, icon: s.icon, rarity: s.rarity });
      }
    }
    if (this.maxJumps < 3) pool.push({ id: "double_jump", title: this.maxJumps === 1 ? "2단 점프" : "3단 점프", description: "공중에서 한 번 더 점프", icon: "🪽", rarity: "epic" });
    if (pool.length === 0) pool.push({ id: "leg_hp", title: "불멸의 심장", description: "최대 체력 +80 / 완전 회복", icon: "💗", rarity: "legendary" });
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    return pool.slice(0, n);
  }
  private applyUpgrade(id: string) {
    if (id.startsWith("weapon_new_")) { const t = id.slice(11) as WeaponType; if (!this.weapons.find((w) => w.type === t)) this.weapons.push({ type: t, level: 1, timer: 0 }); return; }
    if (id.startsWith("weapon_up_")) { const t = id.slice(10) as WeaponType; const w = this.weapons.find((x) => x.type === t); if (w) w.level++; return; }
    switch (id) {
      case "damage": this.damageMult *= 1.12; break;
      case "attack_speed": this.fireRateMult *= 1.12; break;
      case "multishot": this.extraProjectiles += 1; break;
      case "move_speed": this.moveSpeed += 1.2; break;
      case "max_hp": this.maxHp += 25; this.hp = Math.min(this.maxHp, this.hp + 25); break;
      case "pickup": this.pickupRange += 2; break;
      case "knockback": this.projectileKnockback += 4; break;
      case "jump": this.jumpForce *= 1.15; break;
      case "double_jump": this.maxJumps += 1; break;
      case "leg_damage": this.damageMult *= 1.4; break;
      case "leg_haste": this.fireRateMult *= 1.3; break;
      case "leg_multi": this.extraProjectiles += 2; break;
      case "leg_hp": this.maxHp += 80; this.hp = this.maxHp; break;
      case "leg_speed": this.moveSpeed += 2.5; break;
      case "leg_jump": this.maxJumps += 1; break;
      case "leg_power": this.damageMult *= 1.2; this.projectileKnockback += 10; break;
    }
    if (this.ability === "onepunch") this.onepunchTrait(id); // 원펀맨: 특성 레벨 추적/진화
  }
  private buildShop() {
    this.shop = [
      { id: "s_hp", title: "강철 체력", icon: "❤️", desc: "최대 체력 +30", base: 12, level: 0, max: 6, apply: () => { this.maxHp += 30; this.hp += 30; } },
      { id: "s_dmg", title: "공격 강화", icon: "⚔️", desc: "전체 데미지 +15%", base: 18, level: 0, max: 6, apply: () => { this.damageMult *= 1.15; } },
      { id: "s_haste", title: "속사", icon: "⚡", desc: "공격속도 +12%", base: 18, level: 0, max: 6, apply: () => { this.fireRateMult *= 1.12; } },
      { id: "s_speed", title: "민첩", icon: "👟", desc: "이동 속도 +0.8", base: 15, level: 0, max: 5, apply: () => { this.moveSpeed += 0.8; } },
      { id: "s_magnet", title: "자석", icon: "🧲", desc: "획득 범위 +2", base: 12, level: 0, max: 5, apply: () => { this.pickupRange += 2; } },
      { id: "s_heal", title: "응급 치료", icon: "✚", desc: "체력 전체 회복", base: 10, level: 0, max: 99, apply: () => { this.hp = this.maxHp; } },
    ];
  }
  private endGame() { if (this.mode === "gameover") return; this.mode = "gameover"; this.unlockPointer(); this.sfx.blip(110, 0.5, "sawtooth", 0.07); this.cb.onGameOver({ kills: this.kills, level: this.level, time: Math.floor(this.time), gold: this.gold, chapter: this.chapter }); }
  private pushHud() {
    const dots: MiniDot[] = [];
    for (const e of this.enemies) { if (dots.length >= 140) break; dots.push({ x: e.obj.position.x, z: e.obj.position.z, t: e.isBoss ? "b" : e.isMini ? "b" : e.isElite ? "e" : "n" }); }
    for (const g of this.pickups) { if (g.kind === "heal") dots.push({ x: g.mesh.position.x, z: g.mesh.position.z, t: "h" }); else if (g.kind === "magnet") dots.push({ x: g.mesh.position.x, z: g.mesh.position.z, t: "m" }); }
    for (const c of this.chests) dots.push({ x: c.x, z: c.z, t: "c" });
    const miniE = this.enemies.find((e) => e.isMini) ?? null;
    const bossIn = this.boss || this.portal ? null : Math.max(0, Math.round(this.nextBossTime - this.time));
    this.cb.onHud({
      level: this.level, xp: this.xp, xpToNext: this.xpToNext, hp: Math.max(0, Math.round(this.hp)), maxHp: this.maxHp,
      kills: this.kills, time: Math.floor(this.time), gold: this.gold, mapName: this.theme.name, chapter: this.chapter,
      keys: this.keyCount, stamina: this.stamina, chestKind: this.chestKindNearby,
      boss: this.boss ? { hp: Math.max(0, this.boss.hp), max: this.boss.maxHp, name: this.boss.name } : null,
      mini: miniE ? { hp: Math.max(0, miniE.hp), max: miniE.maxHp, name: miniE.name } : null,
      bossIn,
      portal: !!this.portal,
      ult: this.ability === "rift"
        ? { charge: Math.min(this.collapseGauge, RIFT_ULT_KILLS), max: RIFT_ULT_KILLS, name: "차원 붕괴" }
        : (this.ability === "onepunch" && this.opEvolved)
          ? { charge: Math.min(this.opUltGauge, ONEPUNCH_ULT_KILLS), max: ONEPUNCH_ULT_KILLS, name: "멸망의 주먹" }
          : null,
      minimap: { px: this.player.position.x, pz: this.player.position.z, r: ARENA, yaw: this.camYaw, dots },
    });
  }

  // ----- 빌더 -----
  private mk(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m; }

  // 캐릭터 (도형 모델 먼저 생성 → 실제 FBX 모델이 있으면 비동기 교체)
  private buildCharacter(root: THREE.Group) {
    const m = buildCharacterModel(this.ability, this.playerColor);
    this.bodyGroup = m.body; this.armL = m.armL; this.armR = m.armR; this.legL = m.legL; this.legR = m.legR;
    this.proceduralGroup = m.group;
    root.add(m.group);
    this.toonify(root);
    this.loadRealModel(root);
  }
  // 실제 3D 모델(Mixamo FBX)이 public/models/<id>/ 에 있으면 도형을 대체
  private async loadRealModel(root: THREE.Group) {
    if (this.demo) return; // 메뉴 배경 데모는 도형 유지
    let model: LoadedCharModel | null = null;
    try { model = await loadCharacterModel(this.charId); } catch (e) { console.warn(`[char-model] "${this.charId}" 로드 중 오류:`, e); model = null; }
    if (this.destroyed) { model?.dispose(); return; }
    if (!model) return; // 파일 없음 → 도형 폴백 유지
    if (this.proceduralGroup) this.proceduralGroup.visible = false; // 도형 숨김
    root.position.y = 0; root.rotation.z = 0;
    root.add(model.group);
    this.charAnim = model;
  }
  // 발밑 오라 (파랑/주황 회전 링)
  private buildAura() {
    const outer = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.5, 40), new THREE.MeshBasicMaterial({ color: 0x33c9ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = 0.06; this.noOutline(outer.material as THREE.Material); this.auraA = outer; this.player.add(outer);
    const inner = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 36), new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.4, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    inner.rotation.x = -Math.PI / 2; inner.position.y = 0.05; this.noOutline(inner.material as THREE.Material); this.auraB = inner; this.player.add(inner);
    // 회전하는 투명 보호막 돔 (보호막 활성 시 표시)
    const domeMat = new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true });
    this.noOutline(domeMat);
    const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55, 1), domeMat);
    dome.position.y = 1.05; dome.visible = false; this.player.add(dome); this.shieldDome = dome;
  }
  private noOutline(mat: THREE.Material | THREE.Material[]) { const arr = Array.isArray(mat) ? mat : [mat]; for (const m of arr) m.userData.outlineParameters = { visible: false }; }
  // 큰 프롭을 충돌체로 등록 — 바위는 올라설 수 있고(climb), 나무/선인장/수정은 수평 차단만
  private registerCollider(name: string, x: number, z: number, baseY: number, s: number) {
    const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    if (/rockbig/.test(name)) this.colliders.push({ x, z, r: s * 0.6, top: baseY + s * 0.85, climb: true });
    else if (/rock/.test(name)) this.colliders.push({ x, z, r: s * 0.58, top: baseY + s * 0.7, climb: true });       // 모든 바위
    else if (/pine|tree|palm|dead/.test(name)) this.colliders.push({ x, z, r: cl(s * 0.16, 0.85, 1.4), top: baseY + s * 4, climb: false }); // 나무(넓게 막음)
    else if (/cactus/.test(name)) this.colliders.push({ x, z, r: cl(s * 0.16, 0.5, 0.85), top: baseY + s * 3, climb: false });
    else if (/stump/.test(name)) this.colliders.push({ x, z, r: s * 0.52, top: baseY + s * 0.55, climb: true });     // 그루터기(올라서기)
    else if (/crystalbig|crystaltall/.test(name)) this.colliders.push({ x, z, r: s * 0.4, top: baseY + s * 2, climb: false });
  }
  // 플레이어 충돌 해결: 수평 차단 + 올라선 지형물의 상단 높이 반환(그 위를 지면으로)
  private resolveCollision(footY: number): number {
    let support = -Infinity; // 지형이 음수(계곡)여도 떠지 않게
    for (const c of this.colliders) {
      const dx = this.player.position.x - c.x, dz = this.player.position.z - c.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= c.r * c.r) continue;
      if (c.climb && footY >= c.top - 0.35) { if (c.top > support) support = c.top; } // 위에 올라섬
      else { const d = Math.sqrt(d2) || 0.0001; this.player.position.x = c.x + (dx / d) * c.r; this.player.position.z = c.z + (dz / d) * c.r; } // 차단
    }
    return support;
  }
  // 환경(지형/프롭/벽) → 리얼 PBR. 툰 대신 부드러운 MeshStandard 음영 + 외곽선 제거(실사 느낌).
  // 캐릭터/적은 toonify 유지(카툰) → 실사환경+카툰캐릭 조합. ShaderMaterial(하늘)/Basic은 건드리지 않음.
  private envStandardize(obj: THREE.Object3D) {
    const cache = new Map<THREE.Material, THREE.Material>();
    const conv = (src: THREE.Material): THREE.Material => {
      if (!src) return src;
      const toon = src as THREE.MeshToonMaterial;
      if ((toon as unknown as { isMeshToonMaterial?: boolean }).isMeshToonMaterial) {
        const hit = cache.get(src); if (hit) return hit;
        const t = new THREE.MeshStandardMaterial({ color: toon.color.getHex(), transparent: toon.transparent, opacity: toon.opacity, side: toon.side, roughness: 0.94, metalness: 0.0 });
        if (toon.map) t.map = toon.map;
        (t as unknown as { flatShading: boolean }).flatShading = (toon as unknown as { flatShading: boolean }).flatShading;
        t.vertexColors = toon.vertexColors; t.emissive.copy(toon.emissive); t.emissiveIntensity = toon.emissiveIntensity;
        t.userData = { ...toon.userData, outlineParameters: { visible: false } };
        cache.set(src, t); return t;
      }
      const std = src as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial) { std.roughness = Math.max(0.82, std.roughness); std.metalness = 0.0; std.userData.outlineParameters = { visible: false }; }
      return src;
    };
    obj.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; if (Array.isArray(m.material)) m.material = m.material.map(conv); else m.material = conv(m.material); });
  }
  // 표준 머티리얼 → 툰 머티리얼(단계식 음영) 변환. 발광/투명/외곽선 설정 보존.
  private toonify(obj: THREE.Object3D) {
    const cache = new Map<THREE.Material, THREE.Material>();
    const conv = (src: THREE.Material): THREE.Material => {
      const s = src as THREE.MeshStandardMaterial;
      if (!s || !s.isMeshStandardMaterial) return src;
      const hit = cache.get(src); if (hit) return hit;
      const t = new THREE.MeshToonMaterial({ color: s.color.getHex(), gradientMap: this.gradMap, transparent: s.transparent, opacity: s.opacity, side: s.side });
      if (s.map) t.map = s.map;
      (t as unknown as { flatShading: boolean }).flatShading = s.flatShading; t.emissive.copy(s.emissive); t.emissiveIntensity = s.emissiveIntensity;
      t.vertexColors = s.vertexColors; // 지형 버텍스 음영 유지
      t.userData = { ...s.userData };
      cache.set(src, t); return t;
    };
    obj.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      if (Array.isArray(m.material)) m.material = m.material.map(conv);
      else m.material = conv(m.material);
    });
  }
  private buildSkeleton(): THREE.Group {
    const g = new THREE.Group();
    const bone = new THREE.MeshStandardMaterial({ color: 0xe9e4d4, roughness: 0.6, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8 });
    const eye = new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xff2a2a, emissiveIntensity: 1.5 });
    g.add(this.mk(new THREE.BoxGeometry(0.5, 0.2, 0.3), bone, 0, 0.9, 0));
    g.add(this.mk(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 6), bone, 0, 1.25, 0));
    for (let i = 0; i < 3; i++) g.add(this.mk(new THREE.TorusGeometry(0.26, 0.04, 6, 12), bone, 0, 1.15 + i * 0.16, 0));
    const skull = this.mk(new THREE.SphereGeometry(0.28, 12, 12), bone, 0, 1.72, 0.03); skull.scale.set(1, 1.05, 1.05); g.add(skull);
    g.add(this.mk(new THREE.BoxGeometry(0.3, 0.1, 0.25), bone, 0, 1.55, 0.08));
    g.add(this.mk(new THREE.SphereGeometry(0.06, 8, 8), eye, -0.1, 1.74, 0.25)); g.add(this.mk(new THREE.SphereGeometry(0.06, 8, 8), eye, 0.1, 1.74, 0.25));
    const metal = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.6, roughness: 0.3, flatShading: true });
    const arm = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.3, 1.45, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.07, 0.75, 4, 6), bone, 0, -0.45, 0)); pv.add(this.mk(new THREE.SphereGeometry(0.1, 6, 6), dark, 0, -0.9, 0)); g.add(pv); return pv; };
    arm(-1, "armL"); const ar = arm(1, "armR");
    ar.add(this.mk(new THREE.BoxGeometry(0.07, 0.95, 0.14), metal, 0, -0.62, 0.14)); // 검날
    ar.add(this.mk(new THREE.BoxGeometry(0.26, 0.07, 0.1), dark, 0, -0.16, 0.14)); // 가드
    const leg = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.16, 0.85, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.08, 0.7, 4, 6), bone, 0, -0.42, 0)); pv.add(this.mk(new THREE.BoxGeometry(0.16, 0.1, 0.3), bone, 0, -0.78, 0.06)); g.add(pv); };
    leg(-1, "legL"); leg(1, "legR");
    return g;
  }
  private buildSlime(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0x5ee07a, roughness: 0.25, transparent: true, opacity: 0.92, flatShading: true });
    const shine = new THREE.MeshStandardMaterial({ color: 0xcff8d8, transparent: true, opacity: 0.8, roughness: 0.1 });
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const black = new THREE.MeshStandardMaterial({ color: 0x141414 });
    // 큰 둥근 몸통 (바닥 살짝 눌린 물방울)
    const b = this.mk(new THREE.IcosahedronGeometry(0.72, 1), body, 0, 0.6, 0); b.scale.set(1.15, 0.9, 1.15); g.add(b);
    // 윗방울 2개
    g.add(this.mk(new THREE.SphereGeometry(0.14, 8, 8), body, -0.22, 1.1, -0.1));
    g.add(this.mk(new THREE.SphereGeometry(0.1, 8, 8), body, 0.26, 1.02, 0.05));
    // 하이라이트
    const hl = this.mk(new THREE.SphereGeometry(0.16, 8, 8), shine, -0.28, 0.92, 0.3); hl.scale.set(1, 0.7, 1); g.add(hl);
    // 큰 눈 + 눈동자 + 반짝임
    g.add(this.mk(new THREE.SphereGeometry(0.16, 10, 10), white, -0.22, 0.68, 0.56)); g.add(this.mk(new THREE.SphereGeometry(0.16, 10, 10), white, 0.22, 0.68, 0.56));
    g.add(this.mk(new THREE.SphereGeometry(0.08, 8, 8), black, -0.22, 0.66, 0.68)); g.add(this.mk(new THREE.SphereGeometry(0.08, 8, 8), black, 0.22, 0.66, 0.68));
    g.add(this.mk(new THREE.SphereGeometry(0.03, 6, 6), white, -0.25, 0.71, 0.73)); g.add(this.mk(new THREE.SphereGeometry(0.03, 6, 6), white, 0.19, 0.71, 0.73));
    // 활짝 웃는 입
    const mouth = this.mk(new THREE.TorusGeometry(0.16, 0.035, 6, 14, Math.PI), black, 0, 0.5, 0.6); mouth.rotation.x = Math.PI; g.add(mouth);
    return g;
  }
  private buildGoblin(): THREE.Group {
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0x7faa3e, roughness: 0.8, flatShading: true });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 1, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0xffe033, emissive: 0xffcc00, emissiveIntensity: 1.2 });
    g.add(this.mk(new THREE.SphereGeometry(0.34, 10, 10), skin, 0, 0.75, 0)); g.add(this.mk(new THREE.BoxGeometry(0.5, 0.25, 0.4), cloth, 0, 0.55, 0));
    const head = this.mk(new THREE.SphereGeometry(0.33, 12, 12), skin, 0, 1.2, 0.05); head.scale.set(1.05, 0.95, 1); g.add(head);
    const earL = this.mk(new THREE.ConeGeometry(0.12, 0.5, 5), skin, -0.36, 1.28, 0); earL.rotation.z = 1.1; g.add(earL);
    const earR = this.mk(new THREE.ConeGeometry(0.12, 0.5, 5), skin, 0.36, 1.28, 0); earR.rotation.z = -1.1; g.add(earR);
    g.add(this.mk(new THREE.ConeGeometry(0.07, 0.22, 6), skin, 0, 1.16, 0.33));
    g.add(this.mk(new THREE.SphereGeometry(0.05, 8, 8), eye, -0.12, 1.26, 0.27)); g.add(this.mk(new THREE.SphereGeometry(0.05, 8, 8), eye, 0.12, 1.26, 0.27));
    const metal = new THREE.MeshStandardMaterial({ color: 0xcfd4da, metalness: 0.6, roughness: 0.3, flatShading: true });
    const arm = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.34, 0.9, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.1, 0.4, 4, 6), skin, 0, -0.25, 0)); g.add(pv); return pv; };
    arm(-1, "armL"); const gr = arm(1, "armR");
    gr.add(this.mk(new THREE.BoxGeometry(0.05, 0.4, 0.12), metal, 0, -0.55, 0.06)); // 단검 날
    gr.add(this.mk(new THREE.BoxGeometry(0.16, 0.06, 0.08), cloth, 0, -0.32, 0.06)); // 손잡이
    const leg = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.18, 0.5, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.11, 0.3, 4, 6), skin, 0, -0.2, 0)); pv.add(this.mk(new THREE.BoxGeometry(0.2, 0.1, 0.26), skin, 0, -0.42, 0.05)); g.add(pv); };
    leg(-1, "legL"); leg(1, "legR");
    return g;
  }
  private buildBat(): THREE.Group {
    const g = new THREE.Group();
    const fur = new THREE.MeshStandardMaterial({ color: 0x3a2b45, roughness: 0.9, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0xff3366, emissive: 0xff2244, emissiveIntensity: 1.4 });
    g.add(this.mk(new THREE.SphereGeometry(0.3, 10, 10), fur, 0, 1.0, 0));
    g.add(this.mk(new THREE.ConeGeometry(0.1, 0.22, 5), fur, -0.14, 1.28, 0)); g.add(this.mk(new THREE.ConeGeometry(0.1, 0.22, 5), fur, 0.14, 1.28, 0));
    g.add(this.mk(new THREE.SphereGeometry(0.05, 6, 6), eye, -0.1, 1.05, 0.26)); g.add(this.mk(new THREE.SphereGeometry(0.05, 6, 6), eye, 0.1, 1.05, 0.26));
    const wing = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.28, 1.0, 0); const w = this.mk(new THREE.BoxGeometry(0.7, 0.05, 0.45), fur, side * 0.35, 0, 0); g.add(pv); pv.add(w); };
    wing(-1, "armL"); wing(1, "armR");
    return g;
  }
  private buildZombie(): THREE.Group {
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0x6f8f5a, roughness: 0.9, flatShading: true });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x3a4a5a, roughness: 1, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0xaaff66, emissive: 0x88dd33, emissiveIntensity: 1.1 });
    const torso = this.mk(new THREE.BoxGeometry(0.6, 0.8, 0.4), cloth, 0, 1.15, 0); g.add(torso);
    const head = this.mk(new THREE.SphereGeometry(0.3, 12, 12), skin, 0, 1.72, 0.05); head.scale.set(1, 1.05, 1); g.add(head);
    g.add(this.mk(new THREE.SphereGeometry(0.05, 6, 6), eye, -0.1, 1.74, 0.26)); g.add(this.mk(new THREE.SphereGeometry(0.05, 6, 6), eye, 0.1, 1.74, 0.26));
    // 앞으로 뻗은 팔
    const arm = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.4, 1.4, 0.1); pv.rotation.x = -1.3; pv.add(this.mk(new THREE.CapsuleGeometry(0.11, 0.6, 4, 6), skin, 0, -0.35, 0)); g.add(pv); };
    arm(-1, "armL"); arm(1, "armR");
    const leg = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.18, 0.75, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.14, 0.55, 4, 6), cloth, 0, -0.35, 0)); pv.add(this.mk(new THREE.BoxGeometry(0.22, 0.12, 0.34), skin, 0, -0.66, 0.06)); g.add(pv); };
    leg(-1, "legL"); leg(1, "legR");
    return g;
  }
  private buildOrc(): THREE.Group {
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0x5a7d34, roughness: 0.85, flatShading: true });
    const skinD = new THREE.MeshStandardMaterial({ color: 0x45622a, roughness: 0.9, flatShading: true });
    const tusk = new THREE.MeshStandardMaterial({ color: 0xe8e4d0, roughness: 0.5 });
    const eye = new THREE.MeshStandardMaterial({ color: 0xff5522, emissive: 0xff3300, emissiveIntensity: 1.2 });
    const torso = this.mk(new THREE.SphereGeometry(0.7, 12, 12), skin, 0, 1.15, 0); torso.scale.set(1.25, 1.1, 1); g.add(torso);
    g.add(this.mk(new THREE.BoxGeometry(0.7, 0.3, 0.5), skinD, 0, 0.7, 0));
    g.add(this.mk(new THREE.SphereGeometry(0.34, 10, 10), skin, -0.72, 1.4, 0)); g.add(this.mk(new THREE.SphereGeometry(0.34, 10, 10), skin, 0.72, 1.4, 0));
    const head = this.mk(new THREE.SphereGeometry(0.36, 12, 12), skin, 0, 1.6, 0.35); head.scale.set(1, 0.9, 1); g.add(head);
    g.add(this.mk(new THREE.BoxGeometry(0.46, 0.1, 0.18), skinD, 0, 1.72, 0.52));
    g.add(this.mk(new THREE.SphereGeometry(0.06, 8, 8), eye, -0.13, 1.6, 0.62)); g.add(this.mk(new THREE.SphereGeometry(0.06, 8, 8), eye, 0.13, 1.6, 0.62));
    const tl = this.mk(new THREE.ConeGeometry(0.06, 0.25, 5), tusk, -0.1, 1.42, 0.6); tl.rotation.x = Math.PI; g.add(tl);
    const tr = this.mk(new THREE.ConeGeometry(0.06, 0.25, 5), tusk, 0.1, 1.42, 0.6); tr.rotation.x = Math.PI; g.add(tr);
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: 1, flatShading: true });
    const arm = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.78, 1.42, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.2, 0.7, 4, 8), skin, 0, -0.45, 0.05)); pv.add(this.mk(new THREE.SphereGeometry(0.26, 10, 10), skin, 0, -0.9, 0.08)); g.add(pv); return pv; };
    arm(-1, "armL"); const or = arm(1, "armR");
    or.add(this.mk(new THREE.CylinderGeometry(0.09, 0.11, 1.1, 7), wood, 0, -1.35, 0.1)); // 몽둥이 자루
    or.add(this.mk(new THREE.DodecahedronGeometry(0.3, 0), wood, 0, -1.95, 0.1)); // 몽둥이 머리
    const leg = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.3, 0.7, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.22, 0.4, 4, 8), skinD, 0, -0.3, 0)); pv.add(this.mk(new THREE.BoxGeometry(0.3, 0.14, 0.4), skin, 0, -0.56, 0.07)); g.add(pv); };
    leg(-1, "legL"); leg(1, "legR");
    return g;
  }
  // 작은 빨간 임프(악마)
  private buildImp(): THREE.Group {
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0xd43a2a, roughness: 0.8, flatShading: true });
    const horn = new THREE.MeshStandardMaterial({ color: 0x2a1410, roughness: 0.7, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0xffe033, emissive: 0xffcc00, emissiveIntensity: 1.3 });
    g.add(this.mk(new THREE.SphereGeometry(0.3, 10, 10), skin, 0, 0.7, 0)); // 몸
    const head = this.mk(new THREE.SphereGeometry(0.3, 12, 12), skin, 0, 1.15, 0.03); head.scale.set(1.1, 0.95, 1); g.add(head);
    const hl = this.mk(new THREE.ConeGeometry(0.07, 0.3, 5), horn, -0.16, 1.4, 0); hl.rotation.z = 0.4; g.add(hl);
    const hr = this.mk(new THREE.ConeGeometry(0.07, 0.3, 5), horn, 0.16, 1.4, 0); hr.rotation.z = -0.4; g.add(hr);
    g.add(this.mk(new THREE.SphereGeometry(0.05, 8, 8), eye, -0.12, 1.18, 0.26)); g.add(this.mk(new THREE.SphereGeometry(0.05, 8, 8), eye, 0.12, 1.18, 0.26));
    // 박쥐 날개
    const wing = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.26, 0.85, -0.05); pv.add(this.mk(new THREE.BoxGeometry(0.4, 0.04, 0.3), horn, side * 0.2, 0, 0)); g.add(pv); };
    wing(-1, "armL"); wing(1, "armR");
    const leg = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.14, 0.45, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.08, 0.25, 4, 6), skin, 0, -0.18, 0)); g.add(pv); };
    leg(-1, "legL"); leg(1, "legR");
    return g;
  }
  // 늑대(네발)
  private buildWolf(): THREE.Group {
    const g = new THREE.Group();
    const fur = new THREE.MeshStandardMaterial({ color: 0x3b3b44, roughness: 0.95, flatShading: true });
    const furD = new THREE.MeshStandardMaterial({ color: 0x27272e, roughness: 0.95, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0xffd21e, emissive: 0xffaa00, emissiveIntensity: 1.3 });
    const body = this.mk(new THREE.CapsuleGeometry(0.34, 0.8, 6, 10), fur, 0, 0.75, 0); body.rotation.z = Math.PI / 2; g.add(body);
    const head = this.mk(new THREE.SphereGeometry(0.3, 12, 12), fur, 0, 0.9, 0.6); head.scale.set(1, 0.9, 1.1); g.add(head);
    g.add(this.mk(new THREE.ConeGeometry(0.12, 0.3, 6), furD, 0, 0.86, 0.9)); // 주둥이
    const el = this.mk(new THREE.ConeGeometry(0.1, 0.24, 5), fur, -0.15, 1.18, 0.5); g.add(el);
    const er = this.mk(new THREE.ConeGeometry(0.1, 0.24, 5), fur, 0.15, 1.18, 0.5); g.add(er);
    g.add(this.mk(new THREE.SphereGeometry(0.05, 8, 8), eye, -0.12, 0.96, 0.82)); g.add(this.mk(new THREE.SphereGeometry(0.05, 8, 8), eye, 0.12, 0.96, 0.82));
    g.add(this.mk(new THREE.CapsuleGeometry(0.08, 0.4, 4, 6), fur, 0, 0.85, -0.7)); // 꼬리
    const leg = (x: number, z: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(x, 0.5, z); pv.add(this.mk(new THREE.CapsuleGeometry(0.1, 0.4, 4, 6), furD, 0, -0.25, 0)); g.add(pv); };
    leg(-0.22, 0.45, "armL"); leg(0.22, 0.45, "armR"); // 앞발
    leg(-0.22, -0.45, "legL"); leg(0.22, -0.45, "legR"); // 뒷발
    return g;
  }
  // 푸른 기사(갑옷)
  private buildKnight(): THREE.Group {
    const g = new THREE.Group();
    const armor = new THREE.MeshStandardMaterial({ color: 0x3f6fd6, metalness: 0.4, roughness: 0.45, flatShading: true });
    const armorD = new THREE.MeshStandardMaterial({ color: 0x2b4e9e, metalness: 0.4, roughness: 0.5, flatShading: true });
    const metal = new THREE.MeshStandardMaterial({ color: 0xcdd3db, metalness: 0.7, roughness: 0.3, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0x9fe6ff, emissive: 0x4fb8ff, emissiveIntensity: 1.2 });
    g.add(this.mk(new THREE.BoxGeometry(0.62, 0.72, 0.42), armor, 0, 1.15, 0)); // 흉갑
    g.add(this.mk(new THREE.SphereGeometry(0.24, 10, 10), armorD, -0.42, 1.5, 0)); // 어깨
    g.add(this.mk(new THREE.SphereGeometry(0.24, 10, 10), armorD, 0.42, 1.5, 0));
    const head = this.mk(new THREE.SphereGeometry(0.27, 12, 12), metal, 0, 1.78, 0.03); head.scale.set(1, 1.05, 1); g.add(head);
    g.add(this.mk(new THREE.BoxGeometry(0.34, 0.08, 0.2), armorD, 0, 1.82, 0.16)); // 투구 바이저
    g.add(this.mk(new THREE.BoxGeometry(0.22, 0.04, 0.06), eye, 0, 1.78, 0.26)); // 눈 슬릿
    const metalArm = metal;
    const arm = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.44, 1.46, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.13, 0.42, 4, 8), armor, 0, -0.3, 0)); pv.add(this.mk(new THREE.SphereGeometry(0.14, 8, 8), metalArm, 0, -0.62, 0)); g.add(pv); return pv; };
    arm(-1, "armL"); const kr = arm(1, "armR");
    kr.add(this.mk(new THREE.BoxGeometry(0.12, 0.2, 0.5), metal, 0, -0.7, 0.2)); // 도끼머리
    kr.add(this.mk(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 6), new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: 1, flatShading: true }), 0, -0.6, 0.0)); // 자루
    const leg = (side: number, name: string) => { const pv = new THREE.Group(); pv.name = name; pv.position.set(side * 0.2, 0.8, 0); pv.add(this.mk(new THREE.CapsuleGeometry(0.15, 0.46, 4, 8), armorD, 0, -0.32, 0)); pv.add(this.mk(new THREE.BoxGeometry(0.24, 0.12, 0.36), metal, 0, -0.64, 0.06)); g.add(pv); };
    leg(-1, "legL"); leg(1, "legR");
    return g;
  }
  private buildBoss(kind: string): { group: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
    const g = new THREE.Group();
    switch (kind) {
      case "cleopatra": this.bossCleopatra(g); break;
      case "yeti": this.bossYeti(g); break;
      case "dragon": this.bossDragon(g); break;
      case "zombieking": this.bossZombieKing(g); break;
      case "joker": this.bossJoker(g); break;
      case "scorpion": this.bossScorpion(g); break;
      case "mummy": this.bossMummy(g); break;
      default: this.bossSpirit(g);
    }
    this.toonify(g);
    const mats: THREE.MeshStandardMaterial[] = []; const seen = new Set<THREE.Material>();
    g.traverse((o) => { const me = o as THREE.Mesh; const mt = me.material as THREE.MeshStandardMaterial | undefined; if (me.isMesh && mt && !Array.isArray(me.material) && !seen.has(mt)) { seen.add(mt); mt.userData.be = mt.emissive.getHex(); mt.userData.bi = mt.emissiveIntensity; mats.push(mt); } });
    return { group: g, mats };
  }
  // 초원 — 정령의 신
  private bossSpirit(g: THREE.Group) {
    const teal = new THREE.MeshStandardMaterial({ color: 0x4fe3d0, emissive: 0x2fd0c0, emissiveIntensity: 0.6, transparent: true, opacity: 0.85, roughness: 0.4, flatShading: true });
    const tealD = new THREE.MeshStandardMaterial({ color: 0x2aa89a, emissive: 0x1f9088, emissiveIntensity: 0.5, transparent: true, opacity: 0.85, roughness: 0.4, flatShading: true });
    const glow = new THREE.MeshStandardMaterial({ color: 0xcffff6, emissive: 0xaff5ec, emissiveIntensity: 1.2, flatShading: true });
    g.add(this.mk(new THREE.ConeGeometry(1.0, 2.4, 10), teal, 0, 1.2, 0));
    g.add(this.mk(new THREE.SphereGeometry(0.6, 14, 12), tealD, 0, 2.5, 0));
    g.add(this.mk(new THREE.SphereGeometry(0.1, 8, 8), glow, -0.22, 2.55, 0.5)); g.add(this.mk(new THREE.SphereGeometry(0.1, 8, 8), glow, 0.22, 2.55, 0.5));
    for (const s of [-1, 1]) { const c = this.mk(new THREE.ConeGeometry(0.1, 0.7, 5), glow, s * 0.32, 3.1, 0); c.rotation.z = s * 0.3; g.add(c); }
    g.add(this.mk(new THREE.ConeGeometry(0.1, 0.85, 5), glow, 0, 3.25, 0));
    g.add(this.mk(new THREE.CylinderGeometry(0.06, 0.06, 3, 6), tealD, 1.1, 1.6, 0.2));
    g.add(this.mk(new THREE.SphereGeometry(0.28, 12, 12), glow, 1.1, 3.2, 0.2));
    g.add(this.mk(new THREE.SphereGeometry(0.18, 8, 8), glow, -1.2, 2.0, 0.4)); g.add(this.mk(new THREE.SphereGeometry(0.14, 8, 8), glow, 1.4, 1.4, -0.3));
  }
  // 사막 — 클레오파트라
  private bossCleopatra(g: THREE.Group) {
    const gold = new THREE.MeshStandardMaterial({ color: 0xf2c44a, metalness: 0.6, roughness: 0.3, flatShading: true });
    const goldD = new THREE.MeshStandardMaterial({ color: 0xb98a1e, metalness: 0.6, roughness: 0.35, flatShading: true });
    const skin = new THREE.MeshStandardMaterial({ color: 0xe6b88a, roughness: 0.5, flatShading: true });
    const blue = new THREE.MeshStandardMaterial({ color: 0x2f6fd6, roughness: 0.5, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.5 });
    g.add(this.mk(new THREE.CylinderGeometry(0.5, 0.9, 2.2, 10), gold, 0, 1.1, 0));
    g.add(this.mk(new THREE.CylinderGeometry(0.4, 0.5, 0.5, 10), skin, 0, 2.3, 0));
    g.add(this.mk(new THREE.SphereGeometry(0.42, 14, 14), skin, 0, 2.8, 0));
    g.add(this.mk(new THREE.BoxGeometry(1.0, 0.7, 0.3), blue, 0, 2.95, -0.25));
    g.add(this.mk(new THREE.BoxGeometry(0.3, 0.9, 0.2), gold, -0.5, 2.6, 0.1)); g.add(this.mk(new THREE.BoxGeometry(0.3, 0.9, 0.2), gold, 0.5, 2.6, 0.1));
    g.add(this.mk(new THREE.ConeGeometry(0.12, 0.3, 5), gold, 0, 3.25, 0.25));
    g.add(this.mk(new THREE.SphereGeometry(0.05, 8, 8), dark, -0.14, 2.82, 0.38)); g.add(this.mk(new THREE.SphereGeometry(0.05, 8, 8), dark, 0.14, 2.82, 0.38));
    g.add(this.mk(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6), goldD, 1.0, 1.4, 0.1));
    g.add(this.mk(new THREE.TorusGeometry(0.18, 0.05, 6, 14), gold, 1.0, 3.0, 0.1));
  }
  // 설원 — 예티
  private bossYeti(g: THREE.Group) {
    const fur = new THREE.MeshStandardMaterial({ color: 0xeaf4ff, roughness: 0.95, flatShading: true });
    const ice = new THREE.MeshStandardMaterial({ color: 0x9fe6ff, emissive: 0x4fb8ff, emissiveIntensity: 0.5, roughness: 0.2, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14202a, roughness: 0.6 });
    const belly = this.mk(new THREE.SphereGeometry(1.3, 14, 14), fur, 0, 1.5, 0); belly.scale.set(1.1, 1.2, 1); g.add(belly);
    g.add(this.mk(new THREE.SphereGeometry(0.75, 14, 12), fur, 0, 2.9, 0.1));
    g.add(this.mk(new THREE.BoxGeometry(0.7, 0.3, 0.2), dark, 0, 2.7, 0.62));
    g.add(this.mk(new THREE.SphereGeometry(0.1, 8, 8), ice, -0.25, 3.05, 0.62)); g.add(this.mk(new THREE.SphereGeometry(0.1, 8, 8), ice, 0.25, 3.05, 0.62));
    for (const s of [-1, 1]) { const h = this.mk(new THREE.ConeGeometry(0.14, 0.6, 5), ice, s * 0.4, 3.5, 0); h.rotation.z = s * 0.2; g.add(h); }
    g.add(this.mk(new THREE.SphereGeometry(0.5, 10, 10), fur, -1.4, 1.6, 0.1)); g.add(this.mk(new THREE.SphereGeometry(0.5, 10, 10), fur, 1.4, 1.6, 0.1));
    for (const s of [-1, 1]) g.add(this.mk(new THREE.ConeGeometry(0.18, 0.7, 5), ice, s * 0.5, 2.3, -0.9));
  }
  // 늪지 — 좀비왕
  private bossZombieKing(g: THREE.Group) {
    const skin = new THREE.MeshStandardMaterial({ color: 0x5f8a4a, roughness: 0.9, flatShading: true });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x2e3a46, roughness: 1, flatShading: true });
    const gold = new THREE.MeshStandardMaterial({ color: 0xf2c44a, metalness: 0.6, roughness: 0.3, flatShading: true });
    const metal = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.7, roughness: 0.3, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0xaaff66, emissive: 0x88dd33, emissiveIntensity: 1.3 });
    g.add(this.mk(new THREE.BoxGeometry(1.1, 1.5, 0.7), cloth, 0, 1.4, 0));
    g.add(this.mk(new THREE.ConeGeometry(1.1, 2, 8), cloth, 0, 1.3, -0.45));
    g.add(this.mk(new THREE.SphereGeometry(0.5, 12, 12), skin, 0, 2.6, 0.05));
    g.add(this.mk(new THREE.SphereGeometry(0.08, 8, 8), eye, -0.18, 2.65, 0.42)); g.add(this.mk(new THREE.SphereGeometry(0.08, 8, 8), eye, 0.18, 2.65, 0.42));
    g.add(this.mk(new THREE.CylinderGeometry(0.5, 0.5, 0.25, 10), gold, 0, 3.05, 0.05));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g.add(this.mk(new THREE.ConeGeometry(0.08, 0.3, 4), gold, Math.cos(a) * 0.46, 3.25, 0.05 + Math.sin(a) * 0.46)); }
    g.add(this.mk(new THREE.SphereGeometry(0.4, 10, 10), skin, -1.2, 1.7, 0)); g.add(this.mk(new THREE.SphereGeometry(0.4, 10, 10), skin, 1.2, 1.7, 0));
    g.add(this.mk(new THREE.BoxGeometry(0.16, 2.4, 0.3), metal, 1.5, 1.6, 0.3));
    g.add(this.mk(new THREE.BoxGeometry(0.5, 0.14, 0.2), gold, 1.5, 0.5, 0.3));
  }
  // 수정동굴 — 조커
  private bossJoker(g: THREE.Group) {
    const purple = new THREE.MeshStandardMaterial({ color: 0x7b3fd6, roughness: 0.6, flatShading: true });
    const green = new THREE.MeshStandardMaterial({ color: 0x3fb84a, roughness: 0.6, flatShading: true });
    const white = new THREE.MeshStandardMaterial({ color: 0xf3ece0, roughness: 0.5, flatShading: true });
    const red = new THREE.MeshStandardMaterial({ color: 0xd4352f, roughness: 0.5 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xf2c44a, metalness: 0.6, roughness: 0.3, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x14121a, roughness: 0.6 });
    g.add(this.mk(new THREE.BoxGeometry(0.55, 1.6, 0.6), purple, -0.28, 1.3, 0));
    g.add(this.mk(new THREE.BoxGeometry(0.55, 1.6, 0.6), green, 0.28, 1.3, 0));
    g.add(this.mk(new THREE.SphereGeometry(0.5, 14, 14), white, 0, 2.6, 0.05));
    g.add(this.mk(new THREE.SphereGeometry(0.12, 8, 8), red, 0, 2.5, 0.5));
    g.add(this.mk(new THREE.SphereGeometry(0.06, 8, 8), dark, -0.18, 2.68, 0.42)); g.add(this.mk(new THREE.SphereGeometry(0.06, 8, 8), dark, 0.18, 2.68, 0.42));
    const smile = this.mk(new THREE.TorusGeometry(0.22, 0.04, 6, 14, Math.PI), red, 0, 2.45, 0.46); smile.rotation.x = Math.PI; g.add(smile);
    const hats: [number, THREE.Material][] = [[-0.4, green], [0, purple], [0.4, green]];
    for (const [x, m] of hats) { const c = this.mk(new THREE.ConeGeometry(0.16, 0.7, 6), m, x, 3.3, 0); c.rotation.z = -x * 0.6; g.add(c); g.add(this.mk(new THREE.SphereGeometry(0.08, 8, 8), gold, x * 1.5, 3.5, 0)); }
    g.add(this.mk(new THREE.CapsuleGeometry(0.14, 0.6, 4, 8), purple, -0.8, 1.6, 0.2)); g.add(this.mk(new THREE.CapsuleGeometry(0.14, 0.6, 4, 8), green, 0.8, 1.6, 0.2));
    g.add(this.mk(new THREE.BoxGeometry(0.3, 0.44, 0.03), white, 1.0, 1.2, 0.3));
  }
  // 고목숲 — 거대 전갈
  private bossScorpion(g: THREE.Group) {
    const sh = new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.6, metalness: 0.2, flatShading: true });
    const shD = new THREE.MeshStandardMaterial({ color: 0x1c1a22, roughness: 0.7, flatShading: true });
    const glow = new THREE.MeshStandardMaterial({ color: 0x5aff6a, emissive: 0x2fd04a, emissiveIntensity: 1.0, roughness: 0.4, flatShading: true });
    const body = this.mk(new THREE.SphereGeometry(1.1, 14, 12), sh, 0, 0.9, 0); body.scale.set(1.3, 0.7, 1.6); g.add(body);
    g.add(this.mk(new THREE.SphereGeometry(0.55, 12, 12), sh, 0, 0.9, 1.3));
    g.add(this.mk(new THREE.SphereGeometry(0.09, 8, 8), glow, -0.2, 1.1, 1.7)); g.add(this.mk(new THREE.SphereGeometry(0.09, 8, 8), glow, 0.2, 1.1, 1.7));
    for (const s of [-1, 1]) { g.add(this.mk(new THREE.CapsuleGeometry(0.16, 0.7, 4, 8), sh, s * 1.0, 0.8, 1.6)); g.add(this.mk(new THREE.ConeGeometry(0.22, 0.6, 6), shD, s * 1.3, 0.8, 2.2)); }
    for (let i = 0; i < 5; i++) { const t = i / 4; g.add(this.mk(new THREE.SphereGeometry(0.3 - t * 0.06, 10, 10), sh, 0, 0.9 + t * 1.8, -1.3 - Math.sin(t * 2) * 0.2 + t * 0.3)); }
    g.add(this.mk(new THREE.ConeGeometry(0.16, 0.6, 6), glow, 0, 2.7, -0.3));
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) g.add(this.mk(new THREE.CapsuleGeometry(0.07, 0.5, 4, 6), shD, s * 0.9, 0.5, 0.6 - i * 0.5));
  }
  // 황야 — 미라
  private bossMummy(g: THREE.Group) {
    const wrap = new THREE.MeshStandardMaterial({ color: 0xd8cdab, roughness: 0.95, flatShading: true });
    const wrapD = new THREE.MeshStandardMaterial({ color: 0xb3a585, roughness: 0.95, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0x7fe0ff, emissive: 0x3fb8ff, emissiveIntensity: 1.4 });
    g.add(this.mk(new THREE.BoxGeometry(0.9, 1.5, 0.6), wrap, 0, 1.4, 0));
    g.add(this.mk(new THREE.BoxGeometry(0.95, 0.2, 0.62), wrapD, 0, 1.7, 0)); g.add(this.mk(new THREE.BoxGeometry(0.95, 0.2, 0.62), wrapD, 0, 1.1, 0));
    g.add(this.mk(new THREE.SphereGeometry(0.46, 12, 12), wrap, 0, 2.5, 0.05));
    g.add(this.mk(new THREE.SphereGeometry(0.08, 8, 8), eye, -0.16, 2.55, 0.4)); g.add(this.mk(new THREE.SphereGeometry(0.08, 8, 8), eye, 0.16, 2.55, 0.4));
    for (const s of [-1, 1]) { const a = this.mk(new THREE.CapsuleGeometry(0.16, 0.9, 4, 8), wrap, s * 0.7, 1.7, 0.5); a.rotation.x = -1.2; g.add(a); }
    g.add(this.mk(new THREE.BoxGeometry(0.1, 0.8, 0.05), wrapD, -0.3, 0.7, 0.35)); g.add(this.mk(new THREE.BoxGeometry(0.1, 0.6, 0.05), wrapD, 0.35, 0.8, 0.35));
  }
  // 용암 — 삼두룡(최강)
  private bossDragon(g: THREE.Group) {
    const scale = new THREE.MeshStandardMaterial({ color: 0x7a1f1f, roughness: 0.6, flatShading: true });
    const scaleD = new THREE.MeshStandardMaterial({ color: 0x521414, roughness: 0.65, flatShading: true });
    const belly = new THREE.MeshStandardMaterial({ color: 0xd98a2a, roughness: 0.6, flatShading: true });
    const eye = new THREE.MeshStandardMaterial({ color: 0xffd000, emissive: 0xffaa00, emissiveIntensity: 2 });
    const fire = new THREE.MeshStandardMaterial({ color: 0xff5a1a, emissive: 0xff3a00, emissiveIntensity: 1.2 });
    const body = this.mk(new THREE.SphereGeometry(1.5, 14, 14), scale, 0, 1.6, 0); body.scale.set(1.2, 1.1, 1.3); g.add(body);
    g.add(this.mk(new THREE.SphereGeometry(1.0, 12, 12), belly, 0, 1.3, 0.6));
    const neck = (x: number) => {
      g.add(this.mk(new THREE.CylinderGeometry(0.22, 0.3, 1.4, 8), scaleD, x, 2.6, 0.5));
      const h = this.mk(new THREE.SphereGeometry(0.45, 12, 12), scale, x * 1.3, 3.3, 0.9); h.scale.set(1, 0.9, 1.3); g.add(h);
      g.add(this.mk(new THREE.ConeGeometry(0.18, 0.5, 6), scaleD, x * 1.3, 3.25, 1.35));
      g.add(this.mk(new THREE.SphereGeometry(0.09, 8, 8), eye, x * 1.3 - 0.15, 3.42, 1.3)); g.add(this.mk(new THREE.SphereGeometry(0.09, 8, 8), eye, x * 1.3 + 0.15, 3.42, 1.3));
      g.add(this.mk(new THREE.SphereGeometry(0.14, 8, 8), fire, x * 1.3, 3.3, 1.75));
      for (const s of [-1, 1]) g.add(this.mk(new THREE.ConeGeometry(0.08, 0.4, 5), scaleD, x * 1.3 + s * 0.2, 3.7, 0.8));
    };
    neck(-1); neck(0); neck(1);
    for (const s of [-1, 1]) { const w = this.mk(new THREE.BoxGeometry(2.2, 0.1, 1.4), scaleD, s * 2.2, 2.2, -0.6); w.rotation.z = s * 0.3; g.add(w); }
    for (const s of [-1, 1]) g.add(this.mk(new THREE.CapsuleGeometry(0.35, 0.7, 4, 8), scale, s * 0.8, 0.6, 0.2));
    g.add(this.mk(new THREE.ConeGeometry(0.4, 2.4, 7), scaleD, 0, 1.0, -1.8));
  }
  private buildProp(): THREE.Group {
    const g = new THREE.Group(); const color = this.theme.propColor;
    const add = (m: THREE.Mesh) => { m.castShadow = true; m.receiveShadow = true; g.add(m); };
    const shade = (c: number, f: number) => new THREE.Color(c).multiplyScalar(f).getHex();
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    switch (this.theme.prop) {
      case "tree": { // 풍성한 다층 수관 + 랜덤 변형
        const barks = [0x6e4524, 0x7a4a24, 0x5e3c1e];
        const trunkMat = new THREE.MeshStandardMaterial({ color: barks[Math.floor(Math.random() * 3)], roughness: 1, flatShading: true });
        const th = rnd(1.2, 2.0);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, th, 7), trunkMat); trunk.position.y = th / 2; trunk.rotation.z = rnd(-0.05, 0.05); add(trunk);
        const shades = [color, shade(color, 0.82), shade(color, 1.12)];
        const blobs = 2 + Math.floor(Math.random() * 2);
        for (let i = 0; i < blobs; i++) { const lm = new THREE.MeshStandardMaterial({ color: shades[i % 3], roughness: 1, flatShading: true }); const r = rnd(0.7, 1.0) - i * 0.14; const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), lm); b.position.set(rnd(-0.45, 0.45), th + 0.3 + i * 0.5, rnd(-0.45, 0.45)); b.scale.y = rnd(0.85, 1.05); add(b); }
        break;
      }
      case "cactus": {
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });
        const h = rnd(1.4, 2.2);
        const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, h, 5, 10), mat); b.position.y = h / 2 + 0.3; add(b);
        const arms = 1 + Math.floor(Math.random() * 2);
        for (let i = 0; i < arms; i++) { const side = i === 0 ? 1 : -1; const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, rnd(0.5, 0.9), 4, 8), mat); arm.position.set(side * 0.45, rnd(1.0, 1.5), 0); arm.rotation.z = side * Math.PI / 3; add(arm); const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.4, 4, 8), mat); up.position.set(side * 0.72, rnd(1.4, 1.8), 0); add(up); }
        if (Math.random() < 0.4) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff5a7a, emissive: 0xff2a5a, emissiveIntensity: 0.4, roughness: 0.5 })); f.position.y = h + 0.3; add(f); }
        break;
      }
      case "ice": {
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.92, flatShading: true });
        for (let i = 0; i < 3; i++) { const hgt = rnd(1.2, 2.2); const c = new THREE.Mesh(new THREE.ConeGeometry(rnd(0.25, 0.45), hgt, 6), mat); c.position.set(rnd(-0.4, 0.4), hgt / 2, rnd(-0.4, 0.4)); c.rotation.z = rnd(-0.15, 0.15); add(c); }
        break;
      }
      case "lavarock": {
        const mat = new THREE.MeshStandardMaterial({ color, emissive: 0xff5a1a, emissiveIntensity: 0.5, roughness: 1, flatShading: true });
        for (let i = 0; i < 2; i++) { const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(rnd(0.7, 1.2), 0), mat); rock.position.set(rnd(-0.4, 0.4), rnd(0.4, 0.7), rnd(-0.4, 0.4)); rock.scale.y = 0.7; add(rock); }
        break;
      }
      case "mushroom": {
        const count = 1 + Math.floor(Math.random() * 2);
        for (let k = 0; k < count; k++) { const ox = rnd(-0.4, 0.4), oz = rnd(-0.4, 0.4), sc = rnd(0.7, 1.1);
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * sc, 0.22 * sc, 1.0 * sc, 7), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9, flatShading: true })); stem.position.set(ox, 0.5 * sc, oz); add(stem);
          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.66 * sc, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4, roughness: 0.6, flatShading: true })); cap.position.set(ox, 1.0 * sc, oz); cap.scale.y = 0.8; add(cap);
        }
        break;
      }
      case "crystal": {
        const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.3, flatShading: true });
        const n = 3 + Math.floor(Math.random() * 2);
        for (let i = 0; i < n; i++) { const hgt = rnd(1.0, 1.8); const c = new THREE.Mesh(new THREE.ConeGeometry(rnd(0.14, 0.28), hgt, 5), mat); c.position.set(rnd(-0.5, 0.5), hgt / 2, rnd(-0.3, 0.3)); c.rotation.z = rnd(-0.3, 0.3); add(c); }
        break;
      }
      case "deadtree": {
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
        const h = rnd(2.0, 2.8);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, h, 6), mat); trunk.position.y = h / 2; add(trunk);
        for (let i = 0; i < 4; i++) { const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.1, rnd(0.7, 1.1), 5), mat); const a = i * 1.7; br.position.set(Math.cos(a) * 0.3, h * 0.55 + i * 0.3, Math.sin(a) * 0.3); br.rotation.z = Math.cos(a) * 1.0; br.rotation.x = Math.sin(a) * 1.0; add(br); }
        break;
      }
      case "rock": {
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
        const n = 2 + Math.floor(Math.random() * 2);
        for (let i = 0; i < n; i++) { const s = rnd(0.4, 1.0); const r = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), mat); r.position.set(rnd(-0.6, 0.6), s * 0.5, rnd(-0.6, 0.6)); r.scale.set(rnd(1, 1.3), rnd(0.7, 0.95), rnd(1, 1.3)); r.rotation.set(rnd(0, 1), rnd(0, 3), rnd(0, 1)); add(r); }
        break;
      }
    }
    return g;
  }
  // 작은 바닥 장식 (풀숲 / 낙엽 / 자갈)
  private buildGroundDeco(): THREE.Group {
    const g = new THREE.Group();
    const r = Math.random();
    if (r < 0.5) { // 풀숲
      const mat = new THREE.MeshStandardMaterial({ color: this.theme.propColor, roughness: 1, flatShading: true });
      for (let i = 0; i < 5; i++) { const blade = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5 + Math.random() * 0.3, 4), mat); blade.position.set((Math.random() - 0.5) * 0.6, 0.25, (Math.random() - 0.5) * 0.6); blade.rotation.z = (Math.random() - 0.5) * 0.4; blade.castShadow = true; g.add(blade); }
    } else if (r < 0.8) { // 자갈
      const mat = new THREE.MeshStandardMaterial({ color: 0x6a6258, roughness: 1, flatShading: true });
      for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14 + Math.random() * 0.12, 0), mat); s.position.set((Math.random() - 0.5) * 0.7, 0.08, (Math.random() - 0.5) * 0.7); s.scale.y = 0.6; s.castShadow = true; g.add(s); }
    } else { // 낙엽
      const cols = [0xc06a2a, 0xd89a2a, 0x9a5a1a];
      for (let i = 0; i < 4; i++) { const mat = new THREE.MeshStandardMaterial({ color: cols[i % 3], roughness: 1, flatShading: true }); const leaf = new THREE.Mesh(new THREE.CircleGeometry(0.16, 5), mat); leaf.rotation.x = -Math.PI / 2; leaf.position.set((Math.random() - 0.5) * 0.9, 0.03, (Math.random() - 0.5) * 0.9); g.add(leaf); }
    }
    return g;
  }
  private lerpAngle(a: number, b: number, t: number): number { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }
}
