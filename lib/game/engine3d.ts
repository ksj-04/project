import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OutlineEffect } from "./outlineEffect"; // three 예제 OutlineEffect 의 성능 개선판(렌더 결과 동일)
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

/** 초원 지면 텍스처 원본 캔버스(고정 시드 절차 생성) — 페이지 세션 동안 재사용 */
let GRASS_CANVAS: { albedo: HTMLCanvasElement; normal: HTMLCanvasElement; rough: HTMLCanvasElement } | null = null;

// 시네마틱 컬러 그레이딩(대형 맵 전용) — 톤매핑 이후(표시 공간) LUT처럼 적용:
// 채도·대비 소폭 상승 + 스플릿 토닝(그늘은 푸르게, 하이라이트는 따뜻하게) + 비네트. 풀스크린 1패스, 텍스처 샘플 1회.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.12 }, uCon: { value: 1.07 }, uVig: { value: 0.34 }, uShadow: { value: new THREE.Vector3(0.93, 0.98, 1.08) }, uHigh: { value: new THREE.Vector3(1.05, 1.01, 0.94) } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat, uCon, uVig; uniform vec3 uShadow, uHigh; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb = (c.rgb - 0.5) * uCon + 0.5;
      c.rgb *= mix(uShadow, uHigh, smoothstep(0.15, 0.75, l));
      float d = distance(vUv, vec2(0.5));
      c.rgb *= 1.0 - uVig * smoothstep(0.38, 0.86, d);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), c.a);
    }`,
};
import { clone as skeletonClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { buildCharacterModel } from "./charModel";
import { Vfx, TEX_FLARE, TEX_RING } from "./vfx";
import { SoundFx, elemOfColor, type SfxElem } from "./sfx";
import { DRAGON_BREATH, DRAGON_METEOR, ZK_PLAGUE, ZK_GRAVES, SC_VENOM, SC_BURROW, RP_WHIRL, RP_HARVEST, F1, F2, dragonBreathYaw, zkPlagueYaw, f2BreathYaw } from "./bossAnim";
// 중간보스(사신) 스킬 — 클립은 bossAnim reaperClips(Proc_Skill_Whirl / Proc_Skill_Harvest)
const REAPER_SKILLS = [
  { clip: /Proc_Skill_Whirl/, name: t("칠흑의 낫폭풍"), color: 0x9b4dff, cast: RP_WHIRL.dur },
  { clip: /Proc_Skill_Harvest/, name: t("영혼 수확"), color: 0xb06bff, cast: RP_HARVEST.dur },
];
import { SkillRuntime, type SkillHost } from "./skills";
import { TRAIT_BY_ID, TRAIT_EVO, EVO_LV, TRAIT_TRANS, TRANS_LV, TRANS_COLOR, transEffectText, ACTIVE_TRAITS, traitsFor, skillTraitsFor, legendTraitsFor, palOf, evoEffectText, masteryText, type FxPalette, type TraitDef } from "./traits";
import { loadCharacterModel, loadEnemyTemplate, loadEnvModel, loadTerrainModel, loadInstanceTemplate, loadMergedTemplate, type LoadedCharModel, type EnemyTemplate } from "./modelLoader";
import { StageField, stageRawHeight, makeDetailNormal, applyGroundGlow, meadowPathD, type StageCollider } from "./stageWorld";
import { buildStageWorld } from "./stageLandmarks";
import { buildTrialWorld, trialHeight, TRIAL_ARENA, TRIAL_NAME, TRIAL_PRESET, TRIAL_SUN_DIR } from "./trialWorld";
import { SPECIALS, SPECIAL_BY_ID, AFFIXES, AFFIX_BY_ID, SURV_EVENTS, SURV_EVENT_BY_ID, type SpecialKind, type AffixId, type SurvEventKind, type EventHud } from "./mobs";
import { TUT_STEPS } from "./tutorial";
import { RS, RUNE_SKILL_NAME, type RuneSkillOpts } from "./runeSkills";
import { t, getLang } from "@/lib/i18n";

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

export interface MiniDot { x: number; z: number; t: "n" | "e" | "b" | "h" | "c" | "m" | "p" | "v"; gold?: boolean; ev?: SurvEventKind; }
/** name 은 표시 언어로 번역된 이름. 각성(2페이즈)이면 끝에 " (각성)" 표식이 붙는다 — 화면에선 괄호째 지워지는 로직용 표식(Game3D 가 includes("각성") 으로 판별). enraged 도 같은 뜻 */
export interface BossHud { hp: number; max: number; name: string; enraged?: boolean; }
export type Rarity = "common" | "rare" | "epic" | "legendary";
export interface Hud3D {
  level: number; xp: number; xpToNext: number;
  hp: number; maxHp: number; kills: number; time: number; gold: number; mapName: string; chapter: number;
  keys: number; stamina: number; chestKind: "silver" | "gold" | null;
  boss: BossHud | null; mini: BossHud | null; bossIn: number | null; portal: boolean;
  survival: boolean; // 오래 생존하기 모드(포탈 없음·무한 웨이브)
  ult: { charge: number; max: number; name: string } | null; // 궁극기(차원 붕괴 등) 게이지
  minimap: { px: number; pz: number; r: number; yaw: number; dots: MiniDot[] };
  event: EventHud | null; // 오래 생존하기 전장 이벤트(추적 창)
  tut: { i: number; prog: number; done: boolean } | null; // 튜토리얼 단계(lib/game/tutorial.ts TUT_STEPS 번호) · 목표 진행 · 달성 여부
  runes: RuneHud | null; // 룬 스킬 상태(HUD 표식) — 상태가 있는 스킬을 하나도 안 가졌으면 null
}
/** 룬 스킬 HUD — 가진 스킬만 채운다. aegis·firstAid = 충전 0~1(1 = 준비됨) */
export interface RuneHud { undying?: boolean; rush?: boolean; frenzy?: { n: number; max: number }; aegis?: number; firstAid?: number; }
export interface Upgrade3D { id: string; title: string; description: string; icon: string; rarity: Rarity; }
export interface ShopItem { id: string; title: string; description: string; icon: string; cost: number; level: number; maxLevel: number; }
/** 일시정지 화면 '보유 버프' 항목 — stacks=중첩(레벨) 수, max=최대(0이면 무제한) */
export interface BuffInfo {
  id: string; title: string; description: string; icon: string; rarity: Rarity; kind: "skill" | "stat" | "shop"; stacks: number; max: number;
  evolved?: boolean; transcended?: boolean; baseTitle?: string; base?: number; // 각성/초월 여부 / 원래 이름 / 고유 레벨 최대치(스킬)
  detail: { label: string; text: string; tone?: "evo" | "next" | "mastery" | "trans" }[]; // 마우스 오버 툴팁 상세
}
/** 일시정지 화면 '능력치' 항목 — up=기본값보다 강화됨(강조 표시) */
export interface StatInfo { key: string; label: string; value: string; up: boolean; }
export interface BuildInfo { buffs: BuffInfo[]; stats: StatInfo[]; }
export interface GameResult3D { kills: number; level: number; time: number; gold: number; chapter: number; survival: boolean; }
export interface Engine3DCallbacks {
  onHud: (hud: Hud3D) => void;
  onLevelUp: (choices: Upgrade3D[]) => void;
  onGameOver: (result: GameResult3D) => void;
  onPause: (paused: boolean) => void;
  onMiniKill?: () => void;
  onNotice?: (text: string, kind?: "legend" | "evolve" | "transcend") => void; // 전설 전환/진화/초월 알림
  onReady?: () => void; // 첫 화면 준비 완료(셰이더 예열 끝) — 그 전까진 로딩 화면
  onLoadProgress?: (p: number, label: string) => void; // 로딩 진행(0~1)과 지금 하는 일 — 로딩 화면 진행 막대
}

type Mode = "playing" | "levelup" | "paused" | "gameover";
const SURVIVAL_BOSS_EVERY = 150; // 오래 생존하기: 보스 등장 주기(초)
export type WeaponType = "bolt" | "spread" | "orbit" | "laser" | "flame" | "melee";

export interface EngineOptions {
  maxHp?: number; moveSpeed?: number; damageMult?: number; fireRateMult?: number;
  pickupRange?: number; startWeapon?: WeaponType; color?: number; maxJumps?: number; sensitivity?: number;
  startTheme?: number; startChapter?: number; ability?: string; demo?: boolean; charId?: string;
  preview?: "monsters"; // DEV 전용: 몬스터 프리뷰(스폰 정지 + 스켈레톤·사신 고정 배치 + 고정 카메라)
  survival?: boolean;        // 오래 생존하기: 포탈 없이 보스가 주기적으로 등장하며 끝없이 강해진다
  damageTakenMult?: number;  // 룬(수호): 받는 피해 배율
  regenPerSec?: number;      // 룬(재생): 초당 체력 회복
  // 영웅 전용 룬
  critChance?: number;       // 추가 치명타 확률(치명타 = 2배)
  lifesteal?: number;        // 가한 피해의 일부를 체력으로 흡수
  killHeal?: number;         // 처치 시 체력 회복
  skillDmgMult?: number;     // 캐릭터 스킬 피해 배율
  cooldownMult?: number;     // 캐릭터 스킬 재사용 대기시간 배율
  xpMult?: number;           // 경험치 획득 배율
  bossDmgMult?: number;      // 보스·중간보스 대상 피해 배율
  runeSkills?: RuneSkillOpts; // 공용 룬 스킬(각인 Lv 4·7·10에서 깨어남) — lib/game/runeSkills.ts
  // 주간 도전(시련) 보정 — lib/game/weekly.ts
  enemyHpMult?: number;      // 적 체력 배율(보스 포함)
  enemyDmgMult?: number;     // 적 공격력 배율(보스 포함)
  enemySpeedMult?: number;   // 적 이동 속도 배율(보스 포함)
  spawnMult?: number;        // 웨이브당 출현 수 배율
  eliteMult?: number;        // 정예 몬스터 출현 확률 배율
  healMult?: number;         // 모든 회복(회복 아이템·웨이브 회복·재생) 배율. 0이면 회복 아이템이 나오지 않음
  survivalBossEvery?: number; // 오래 생존하기 보스 강림 주기(초, 기본 150)
  trial?: boolean;            // 주간 도전 전용 맵 「시련의 원형투기장」(survival 과 함께) — lib/game/trialWorld.ts
  tutorial?: boolean;         // 튜토리얼(훈련장): 투기장 맵 + 자동 스폰 없음 + 단계별 목표(lib/game/tutorial.ts). 쓰러지지 않음
}

interface Parts { legL?: THREE.Object3D; legR?: THREE.Object3D; armL?: THREE.Object3D; armR?: THREE.Object3D; }
interface EnemyType { id: string; scale: number; speed: number; hp: number; damage: number; minTime: number; yOffset: number; xp: number; gold: number; base?: string; weight?: number; cap?: number; }
interface Enemy {
  id: number; obj: THREE.Object3D; kind: string; isBoss: boolean; isElite: boolean;
  scale: number; yOffset: number; hp: number; maxHp: number; speed: number; radius: number; damage: number;
  contactCd: number; orbitCd: number; phase: number; flash: number;
  flashMats: THREE.MeshStandardMaterial[]; parts: Parts; knock: THREE.Vector3;
  xp: number; gold: number; name: string;
  bossTimer: number; state: "chase" | "charge" | "slam" | "skill"; stateTime: number; chargeDir: THREE.Vector3; slammed: boolean; phase2: boolean;
  isMini: boolean; dropsKey: boolean; stun: number; slow: number;
  reach?: number; // 접촉 공격 사거리 여유(반경에 더함, 기본 0.7)
  model?: {
    mixer: THREE.AnimationMixer; walk: THREE.AnimationAction | null; attack: THREE.AnimationAction | null; attacking: boolean; skill?: THREE.AnimationAction | null; skilling?: boolean; skills?: (THREE.AnimationAction | null)[];
    run?: THREE.AnimationAction | null; slam?: THREE.AnimationAction | null; loco?: THREE.AnimationAction | null; // 보스: 달리기/슬램 클립, 현재 이동 클립
    walkSpeed?: number; runSpeed?: number; // 1배속 걷기/달리기 속도(유닛 키 대비) — 재생속도 = 실제속도 / (이 값 × 키)
    props?: THREE.Object3D[]; propW?: number; // 손에 든 무기 피벗들, 걷기용 '세워 들기' 가중치(0~1)
  };
  leapFrom?: THREE.Vector3; leapTo?: THREE.Vector3; // 도약 스킬 시작/착지 지점
  burrowed?: boolean; // 땅속(무적·비표시)
  flyY?: number; // 비행 고도(행성 낙하 등) — 지면 높이에 더해짐
  slamHit?: number;   // 슬램 클립 기준 타격 시점
  scyPivot?: THREE.Object3D; trailPrev?: THREE.Vector3; // 사신 낫 피벗 / 궤적 직전 날 끝
  marks?: { x: number; z: number }[]; // 영혼 수확 표식 위치
  skillEvery?: number; // 스킬 간격(초, 기본 10)
  beatIdx?: number;    // 다단 스킬 진행 박자
  lines?: { ax: number; az: number; bx: number; bz: number }[]; // 차원 절단 선
  skillIdx?: number;  // 다음에 쓸 보스 스킬 번호(여러 스킬 번갈아 사용)
  curSkill?: number;  // 현재 시전 중인 스킬 번호
  lockYaw?: number;   // 브레스류 시전 중 고정 방향(플레이어를 계속 따라 돌지 않게)
  chanTick?: number;  // 지속형 스킬 판정/장판 생성 타이머
  mouths?: THREE.Object3D[]; // 브레스 발사 지점(머리 본)
  atkT?: number;  // 정적 모델 절차적 공격(돌진) 모션 남은 시간
  hitT?: number;  // 피격 리코일(움찔) 남은 시간
  skillCd?: number;   // 보스 스킬 쿨다운(초) 남은 시간
  skilled?: boolean;  // 이번 스킬 시전에서 효과 발동 여부
  bossKind?: string;  // 보스 서브종류(spirit/cleopatra/...) — kind는 "boss" 고정이라 별도 보관
  burn?: number; burnDps?: number; // 화상(점화 특성) 남은 시간/초당 피해
  dead?: boolean;     // 처치됨(지연 스킬이 죽은 적을 다시 때리지 않도록)
  // ----- 특수 몬스터 · 정예 접두어(lib/game/mobs.ts) -----
  special?: SpecialKind | "treasure"; // 고유 행동
  aiS?: number; aiT?: number;         // 행동 상태 · 상태 타이머
  aimX?: number; aimZ?: number;       // 조준·돌진 방향(예고선과 같은 방향으로 고정)
  buffT?: number;                     // 주술사 광분(이동 속도 +35%) 남은 시간
  affix?: AffixId[];                  // 정예 접두어
  affT?: number;                      // 접두어/특수 행동 보조 타이머
  ward?: number; wardMax?: number; wardT?: number; wardMesh?: THREE.Mesh; // 수호 보호막
  // ----- 성능: 화면 밖 컬링 / 애니메이션 LOD / 그림자 LOD / 오브젝트 풀 -----
  animAcc?: number;            // 건너뛴 믹서 업데이트 누적 시간(LOD)
  meshes?: THREE.Mesh[];       // 그림자 on/off 토글 대상(스폰 시 1회 수집)
  shadowOn?: boolean;          // 현재 그림자 캐스팅 여부
  pooled?: PooledEnemy;        // 풀에서 꺼낸/돌려줄 렌더 리소스(일반 몬스터만)
}
// 일반 몬스터 렌더 리소스 묶음 — 처치/디스폰 시 버리지 않고 재사용(SkeletonUtils.clone·재질 복제·믹서 바인딩 비용 제거)
interface PooledEnemy { key: string; obj: THREE.Group; mats: THREE.MeshStandardMaterial[]; parts: Parts; model: Enemy["model"]; meshes: THREE.Mesh[]; }
const POOL_CAP = 40; // 종류별 보관 상한
interface Chest { group: THREE.Group; x: number; z: number; kind: "silver" | "gold"; }
interface Projectile { mesh: THREE.Mesh; vel: THREE.Vector3; damage: number; knockback: number; life: number; pierce: number; hit: Set<number>; age?: number; behavior?: "home" | "boom"; speed?: number; boomT?: number; ricochet?: number; isArrow?: boolean; wtype?: WeaponType; col?: number; hot?: number; }
interface Pickup { mesh: THREE.Mesh; kind: "xp" | "gold" | "heal" | "magnet"; value: number; float: number; magnetized: boolean; }
interface Particle { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; maxLife: number; }
interface Shock { mesh: THREE.Mesh; r: number; maxR: number; dmg: number; cx: number; cz: number; hit: boolean; }
interface Weapon { type: WeaponType; level: number; timer: number; }
interface Feat { x: number; z: number; r: number; h: number; } // 지형 특징(양수=산, 음수=분지/호수)
interface Water { x: number; z: number; r: number; y: number; color: number; } // 물/용암 시각
interface MapTheme { name: string; sky: number; fog: number; ground: number; accent: number; prop: "tree" | "cactus" | "ice" | "lavarock" | "mushroom" | "crystal" | "deadtree" | "rock"; propColor: number; tAmp: number; tFreq: number; feats: Feat[]; water: Water[]; }

const UP = new THREE.Vector3(0, 1, 0);
// 자동 충돌체 스캔용 임시 벡터/행렬(재사용 — 프레임 분할 스캔에서도 할당 없음)
const _acA = new THREE.Vector3(), _acB = new THREE.Vector3(), _acC = new THREE.Vector3(), _acP = new THREE.Vector3(), _acAB = new THREE.Vector3(), _acAC = new THREE.Vector3();
const _acMW = new THREE.Matrix4(), _acIM = new THREE.Matrix4();
const ARENA_BASE = 145; // 기본 맵 반경(gen_maps.py ARENA와 동일) — 오래 생존하기는 this.arena 로 확장
const REALM_ARENA = 220; // 오래 생존하기 전용 맵 반경(면적 ≈2.3배)
// 「태초의 왕국」 랜드마크 배치(개울·흙길·초원 유적/제단과 겹치지 않는 좌표)
const RL_PLAZA_R = 22;                              // 중앙 왕국 광장(시작 지점)
const RL_CASTLE = { x: -60, z: -165, r: 34 };       // 북쪽 고성 유적
const RL_LAKE = { x: -150, z: 40, r: 30 };          // 서쪽 호수
const RL_SHRINE = { x: 150, z: 70, r: 22 };         // 동쪽 수정 성소
const RL_LAKE_Y = -2.6;                             // 호수 수면 높이
const REALM_FOG = 0xcfdbe6;                         // 대기 원근 색(옅은 하늘빛 연무)
// 초원 랜드마크 예약 구역 — 유적(주요 탐험지)·제단(보스 전투 공간). 스캐터가 이 구역엔 큰 프롭을 두지 않음.
const GR_RUINS = { x: -58, z: 56, r: 26 };
const GR_ALTAR = { x: 72, z: -64, r: 20 };
const REAPER_MODEL_HEIGHT = 2.4;   // 유닛 키 리깅 사신을 절차적 사신(~2.4 유닛) 높이로 스케일
const BOSS_MODEL_HEIGHT = 3.3;     // 유닛 키 보스 모델 높이 배수(기존 절차적 보스 크기와 동일)
// 심연의 군주 「심연 행성 낙하」 타임라인(시전 경과 초) — 비상 → 행성 형성 → 조준 추적 → 고정 → 투하 → 충돌 → 착지
const PLANET = { rise: 1.1, fly: 12, hit: 0.45, lock: 2.6, launch: 2.95, impact: 4.15, land0: 4.6, land1: 5.35, dur: 6.0, R: 6.5, blast: 12 };
const MONSTER_SCALE = 1.3;         // 일반 몬스터 전역 크기 배수(실사 모델이 날씬해 보이는 것 보정 — 더 큼직하게)
// 모델별 정면 보정(라디안) — 모델의 저작 전방이 three +Z가 아닐 때 플레이어를 향하도록 회전 보정.
// 대부분 모델은 +Z 정면이라 0. 슬라임/늑대는 측면 저작이라 보정.
const ENEMY_YAW: Record<string, number> = {}; // 모든 모델이 +Z 정면 저작 → 보정 불필요
/** 생존 이벤트 진행 상태 */
interface SevState { kind: SurvEventKind; phase: 0 | 1; t: number; x: number; z: number; prog: number; obj: THREE.Group | null; mob: Enemy | null; spawnT: number; ring: THREE.ShaderMaterial | null; base: { fog: THREE.Color; bg: THREE.Color | null; sun: THREE.Color; hs: THREE.Color; hg: THREE.Color } | null }
const KIND_NAME: Record<string, string> = { skeleton: t("해골 전사"), slime: t("슬라임"), goblin: t("고블린"), imp: t("임프"), bat: t("박쥐"), wolf: t("늑대"), zombie: t("좀비"), knight: t("망령 기사"), orc: t("오크") };
/** 정예 이름 = 접두어 + 몬스터 이름. 아랍어는 수식어가 뒤로, 중·일은 띄어 쓰지 않는다 */
const eliteName = (prefixes: string[], base: string) => {
  const lang = getLang();
  if (lang === "ar") return `${base} ${prefixes.join(" ")}`;
  if (lang === "zh" || lang === "ja") return `${prefixes.join("")}${base}`;
  return `${prefixes.join(" ")} ${base}`;
};
const TAU = Math.PI * 2;
const STATIC_ATK_DUR = 0.42;       // 정적 모델 절차적 공격(돌진) 모션 길이(초)
const STATIC_HIT_DUR = 0.18;       // 피격 리코일 길이(초)(def.scale와 곱)
// 스테이지(테마)별 최종 보스 — 초원순대로 강해지고 용암(삼두룡)이 최강. themeIndex로 조회.
interface StageBossDef { kind: string; name: string; hpMul: number; dmgMul: number; scale: number; yOff: number; radius: number; skillEvery?: number }
// 오래 생존하기 10웨이브마다 등장하는 최종보스 — 1페이지(클레오파트라 크기) 처치 시 2페이지(삼두룡 크기)
const FINAL_DEFS: Record<string, StageBossDef> = {
  final1: { kind: "final1", name: t("심연의 군주"), hpMul: 6, dmgMul: 1.6, scale: 2.0, yOff: 0, radius: 2.6, skillEvery: 5.5 },
  final2: { kind: "final2", name: t("공허의 포식자"), hpMul: 9, dmgMul: 1.9, scale: 4.0, yOff: 0, radius: 5.2, skillEvery: 5 },
};
const STAGE_BOSS_DEFS: Record<number, StageBossDef> = {
  0: { kind: "spirit", name: t("정령의 신"), hpMul: 1.0, dmgMul: 1.0, scale: 2.0, yOff: 0.2, radius: 2.6 },
  1: { kind: "cleopatra", name: t("클레오파트라"), hpMul: 1.25, dmgMul: 1.1, scale: 2.0, yOff: 0.1, radius: 2.4 },
  2: { kind: "yeti", name: t("설인 예티"), hpMul: 1.5, dmgMul: 1.2, scale: 2.1, yOff: 0.2, radius: 2.8 },
  3: { kind: "dragon", name: t("삼두룡"), hpMul: 3.8, dmgMul: 1.9, scale: 4.0, yOff: 0.5, radius: 5.2 },
  4: { kind: "zombieking", name: t("좀비왕"), hpMul: 1.75, dmgMul: 1.3, scale: 3.4, yOff: 0.1, radius: 4.3 },
  5: { kind: "joker", name: t("조커"), hpMul: 2.1, dmgMul: 1.4, scale: 1.9, yOff: 0.1, radius: 2.4 },
  6: { kind: "scorpion", name: t("전갈"), hpMul: 2.4, dmgMul: 1.5, scale: 3.5, yOff: 0, radius: 4.8 }, // 접지는 템플릿(정지 포즈 최저점=0)에서 맞춤
  7: { kind: "mummy", name: t("미라"), hpMul: 2.8, dmgMul: 1.6, scale: 2.0, yOff: 0.1, radius: 2.6 },
};
// 보스별 10초 쿨다운 스킬 — 사용자가 넣은 Meshy 애니 클립을 시전 모션으로 사용(clip 정규식으로 anims에서 선택).
// pattern: nova=제자리 폭발 링, radial=사방 충격파, line=플레이어 방향 돌진 충격파 3연. cast=시전시간, hit=시전 후 효과 발동까지.
// meteor=하늘에서 불덩이 낙하(예고 원), breath=좌우로 휩쓰는 화염 브레스, plague=독 토사(원뿔+독 장판), graves=땅에서 뼈 손아귀 분출+좀비 소환.
// chan=hit 이후 지속 시간(브레스류). 여러 개면 순서대로 번갈아 사용.
// 스킬 클립은 bossAnim BOSS_PROFILES.skills[i] (잘라낸 클립)와 같은 순서. cast/hit 등은 "잘라낸 클립 시간" 기준.
// pattern: thornRing=가시 고리 3연 확산, leapSlam=도약 강타(+가시 고리), sunBeams=태양 광선 낙하, sandstorm=추적 모래 회오리,
//          frostRoar=빙결 포효(감속), iceLeap=빙산 도약 강타, cards=카드 부채꼴 3연사, diveBomb=순간이동 후 하늘에서 강림+폭탄,
//          sandLine=모래 가시 일직선 분출, spearThrow=저주의 창 투척(+해골 소환), venom=독침 난사(포물선), burrow=모래 잠행 후 발밑 분출,
//          meteor/breath/plague/graves = 삼두룡/좀비왕. chan=hit 이후 지속 시간, leap=[도약 시작, 착지] 구간(보스가 실제로 이동)
type BossPattern = "thornRing" | "leapSlam" | "sunBeams" | "sandstorm" | "frostRoar" | "iceLeap" | "cards" | "diveBomb" | "sandLine" | "spearThrow" | "venom" | "burrow" | "meteor" | "breath" | "plague" | "graves"
  | "abyssCleave" | "shadowBlink" | "swordRain" | "abyssNova" | "dimensionRend"                                       // 최종보스 1페이지
  | "voidLeap" | "voidBreath" | "tentacleHell" | "voidStars" | "gravityCollapse" | "voidOrbs" | "apocalypseRoar"       // 최종보스 2페이지
  // 추가 스킬 — 스테이지 보스 각 1개 + 최종보스 1·2페이지 각 3개
  | "rootPrison" | "sunSeal" | "avalanche" | "lavaRift" | "deathLegion" | "roulette" | "quicksand" | "curseHunt"
  | "abyssCross" | "bladeDance" | "abyssEclipse" | "laserGrid" | "blackHole" | "cataclysm" | "planetFall";
/** anim: 시전 모션으로 재사용할 기존 스킬 클립 번호(새 스킬은 전용 클립이 없어 같은 보스의 클립을 빌려 쓴다 — cast/hit도 그 클립 기준) */
interface BossSkill { name: string; color: number; pattern: BossPattern; dmgMul: number; cast: number; hit: number; chan?: number; leap?: [number, number]; anim?: number }
const BOSS_SKILLS: Record<string, BossSkill[]> = {
  spirit: [
    { name: t("가시덩굴 회오리"), color: 0x8ee05a, pattern: "thornRing", dmgMul: 1.2, cast: 1.62, hit: 1.05 },
    { name: t("대지 도약 강타"), color: 0x9ce86a, pattern: "leapSlam", dmgMul: 1.5, cast: 2.45, hit: 1.75, leap: [0.5, 1.7] },
    { name: t("정령수의 뿌리 감옥"), color: 0x7ee04a, pattern: "rootPrison", dmgMul: 1.4, cast: 1.62, hit: 1.05, anim: 0 },
  ],
  cleopatra: [
    { name: t("태양신의 심판"), color: 0xffd24a, pattern: "sunBeams", dmgMul: 1.4, cast: 3.0, hit: 1.3 },
    { name: t("사막의 모래폭풍"), color: 0xe8c27a, pattern: "sandstorm", dmgMul: 0.35, cast: 2.8, hit: 1.7 },
    { name: t("파라오의 태양 봉인"), color: 0xffc83a, pattern: "sunSeal", dmgMul: 1.5, cast: 3.0, hit: 1.3, anim: 0 },
  ],
  yeti: [
    { name: t("빙하의 포효"), color: 0x9fe8ff, pattern: "frostRoar", dmgMul: 1.1, cast: 1.64, hit: 0.75 },
    { name: t("빙산 강타"), color: 0xbff4ff, pattern: "iceLeap", dmgMul: 1.5, cast: 2.67, hit: 1.85, leap: [0.6, 1.75] },
    { name: t("만년설 대눈사태"), color: 0xaee8ff, pattern: "avalanche", dmgMul: 1.3, cast: 1.64, hit: 0.75, anim: 0 },
  ],
  joker: [
    { name: t("죽음의 카드"), color: 0xcf5bff, pattern: "cards", dmgMul: 0.7, cast: 2.1, hit: 1.6 },
    { name: t("마술사의 강림"), color: 0xb84dff, pattern: "diveBomb", dmgMul: 1.5, cast: 2.9, hit: 0.9 },
    { name: t("죽음의 룰렛"), color: 0xff4adf, pattern: "roulette", dmgMul: 1.6, cast: 2.1, hit: 1.6, anim: 0 },
  ],
  mummy: [
    { name: t("사막의 창격"), color: 0xe0b860, pattern: "sandLine", dmgMul: 1.3, cast: 2.8, hit: 1.25 },
    { name: t("저주받은 창"), color: 0xc79a3a, pattern: "spearThrow", dmgMul: 1.4, cast: 2.4, hit: 1.5 },
    { name: t("왕가의 저주 추적"), color: 0xe8b84a, pattern: "curseHunt", dmgMul: 1.2, cast: 2.8, hit: 1.25, anim: 0 },
  ],
  scorpion: [
    { name: t("독침 난사"), color: 0xb04dff, pattern: "venom", dmgMul: 0.8, cast: SC_VENOM.dur, hit: SC_VENOM.shots[0] },
    { name: t("모래 잠행"), color: 0xd8b070, pattern: "burrow", dmgMul: 1.6, cast: SC_BURROW.dur, hit: SC_BURROW.hit },
    { name: t("독사막 유사지옥"), color: 0xc06aff, pattern: "quicksand", dmgMul: 1.7, cast: SC_VENOM.dur, hit: SC_VENOM.shots[0], anim: 0 },
  ],
  // 10웨이브 최종보스 — 1페이지 「심연의 군주」(대검) 스킬 9개
  final1: [
    { name: t("심연 참격"), color: 0x9b4dff, pattern: "abyssCleave", dmgMul: 1.3, cast: F1.cleave.dur, hit: F1.cleave.hit },
    { name: t("그림자 순보 연참"), color: 0x7a3acc, pattern: "shadowBlink", dmgMul: 1.1, cast: F1.blink.dur, hit: F1.blink.beats[0] },
    { name: t("공허의 검우"), color: 0xb06bff, pattern: "swordRain", dmgMul: 1.2, cast: F1.rain.dur, hit: F1.rain.hit },
    { name: t("심연 폭발"), color: 0x6a2aff, pattern: "abyssNova", dmgMul: 1.8, cast: F1.nova.dur, hit: F1.nova.hit, chan: F1.nova.chan },
    { name: t("차원 절단"), color: 0xd08cff, pattern: "dimensionRend", dmgMul: 1.7, cast: F1.rend.dur, hit: F1.rend.hit },
    { name: t("심연 십자 낙인"), color: 0xa85cff, pattern: "abyssCross", dmgMul: 1.5, cast: F1.cleave.dur, hit: F1.cleave.hit, anim: 0 },
    { name: t("공허의 검무"), color: 0xc48bff, pattern: "bladeDance", dmgMul: 1.0, cast: F1.rain.dur, hit: F1.rain.hit, anim: 2 },
    { name: t("심연의 일식"), color: 0x7a2aff, pattern: "abyssEclipse", dmgMul: 2.2, cast: F1.nova.dur, hit: F1.nova.hit, anim: 3 },
    { name: t("심연 행성 낙하"), color: 0x9b4dff, pattern: "planetFall", dmgMul: 2.6, cast: PLANET.dur, hit: PLANET.hit, anim: 2 },
  ],
  // 10웨이브 최종보스 — 2페이지 「공허의 포식자」 스킬 7개
  final2: [
    { name: t("포식의 도약"), color: 0xffc04a, pattern: "voidLeap", dmgMul: 1.6, cast: F2.leap.dur, hit: F2.leap.hit, leap: F2.leap.leap },
    { name: t("공허의 숨결"), color: 0xb06bff, pattern: "voidBreath", dmgMul: 0.35, cast: F2.breath.dur, hit: F2.breath.start, chan: F2.breath.end - F2.breath.start },
    { name: t("촉수 지옥"), color: 0xffb030, pattern: "tentacleHell", dmgMul: 1.2, cast: F2.tentacle.dur, hit: F2.tentacle.hit },
    { name: t("별의 붕괴"), color: 0xffd24a, pattern: "voidStars", dmgMul: 1.2, cast: F2.stars.dur, hit: F2.stars.hit },
    { name: t("중력 붕괴"), color: 0x8a4dff, pattern: "gravityCollapse", dmgMul: 2.0, cast: F2.gravity.dur, hit: F2.gravity.hit, chan: F2.gravity.chan },
    { name: t("공허 구체"), color: 0xc06aff, pattern: "voidOrbs", dmgMul: 0.8, cast: F2.orbs.dur, hit: F2.orbs.shots[0] },
    { name: t("종말의 포효"), color: 0xffe08a, pattern: "apocalypseRoar", dmgMul: 1.3, cast: F2.roar.dur, hit: F2.roar.hit },
    { name: t("천공 섬멸 격자포"), color: 0xffd24a, pattern: "laserGrid", dmgMul: 1.4, cast: F2.roar.dur, hit: F2.roar.hit, anim: 6 },
    { name: t("사건의 지평선"), color: 0x9a4dff, pattern: "blackHole", dmgMul: 1.8, cast: F2.gravity.dur, hit: F2.gravity.hit, anim: 4 },
    { name: t("멸망의 성운 낙하"), color: 0xff9a3a, pattern: "cataclysm", dmgMul: 1.5, cast: F2.stars.dur, hit: F2.stars.hit, anim: 3 },
  ],
  // 절차적 애니(bossAnim.ts) 보스 — 타이밍은 클립과 같은 상수를 공유
  dragon: [
    { name: t("천공의 운석우"), color: 0xff5a1a, pattern: "meteor", dmgMul: 1.1, cast: DRAGON_METEOR.dur, hit: DRAGON_METEOR.hit },
    { name: t("삼중 화염 브레스"), color: 0xff7a1a, pattern: "breath", dmgMul: 0.32, cast: DRAGON_BREATH.dur, hit: DRAGON_BREATH.start, chan: DRAGON_BREATH.end - DRAGON_BREATH.start },
    { name: t("용암 대지 분열"), color: 0xff4a10, pattern: "lavaRift", dmgMul: 1.3, cast: DRAGON_METEOR.dur, hit: DRAGON_METEOR.hit, anim: 0 },
  ],
  zombieking: [
    { name: t("역병 토사"), color: 0x8fe03a, pattern: "plague", dmgMul: 0.28, cast: ZK_PLAGUE.dur, hit: ZK_PLAGUE.start, chan: ZK_PLAGUE.end - ZK_PLAGUE.start },
    { name: t("무덤의 손아귀"), color: 0x9aff6a, pattern: "graves", dmgMul: 1.0, cast: ZK_GRAVES.dur, hit: ZK_GRAVES.hit },
    { name: t("망자의 군단"), color: 0x6aff4a, pattern: "deathLegion", dmgMul: 1.4, cast: ZK_GRAVES.dur, hit: ZK_GRAVES.hit, anim: 1 },
  ],
};
// 보스별 발사 지점(본 이름 — 정규화 비교). 삼두룡은 리깅된 두 머리 + 그 사이(가운데 머리)를 추정. 전갈은 독침, 미라는 창 든 손.
const BOSS_MOUTHS: Record<string, string[]> = { final2: ["mixamorigHead"], final1: ["mixamorigRightHand"], dragon: ["tripoHead_6", "bone_75"], zombieking: ["mixamorigHead"], scorpion: ["bone_48"], mummy: ["mixamorigRightHand"], joker: ["mixamorigRightHand"] };
const RIFT_SHATTER_COUNT = 8; // 시공간 균열: 이 개수 쌓이면 일제히 파쇄
const RIFT_ULT_KILLS = 30;   // 차원 붕괴: 처치 누적으로 게이지 충전
const ONEPUNCH_ULT_KILLS = 30; // 원펀맨 진화 후: 처치 누적으로 궁극기 게이지 충전
const ONEPUNCH_TRAIT_MAX = 10;      // 원펀맨: 공용 스탯 특성 최대 레벨
// 원펀맨 전용 — 레벨이 추적되는 특성(각 10레벨 도달 시 레전드/진화)
const LEVELABLE_TRAITS = new Set(["damage", "attack_speed", "jump"]);
const REROLLS_PER_GAME = 3;         // 강화 선택 새로고침: 한 게임당 총 횟수(레벨업마다 충전되지 않음)

const THEMES: MapTheme[] = [
  // 초원 — 스테이지 1은 안개 낀 고대 숲 색(대형 맵은 REALM 색을 따로 씀)
  { name: t("초원"), sky: 0x8fb4c6, fog: 0xb2c3b9, ground: 0xbcd9a0, accent: 0x7cf3a0, prop: "tree", propColor: 0x2f6b36, tAmp: 1.0, tFreq: 1.0,
    feats: [{ x: -30, z: 24, r: 16, h: 12 }, { x: 32, z: -16, r: 14, h: 13 }, { x: 20, z: 42, r: 16, h: 11 }, { x: -52, z: -44, r: 20, h: 14 }],
    water: [] },
  { name: t("사막"), sky: 0xdcc184, fog: 0xd0b478, ground: 0xa88f4e, accent: 0xffd36b, prop: "cactus", propColor: 0x4e7d3a, tAmp: 0.8, tFreq: 0.7,
    feats: [{ x: 34, z: 20, r: 20, h: 16 }, { x: -38, z: -12, r: 22, h: 18 }, { x: 12, z: -44, r: 18, h: 13 }, { x: -24, z: 44, r: 18, h: 12 }],
    water: [] },
  { name: t("설원"), sky: 0xb8d6ea, fog: 0xc2dcec, ground: 0xaec4d4, accent: 0x9fe6ff, prop: "ice", propColor: 0x9ad3ef, tAmp: 0.6, tFreq: 1.0,
    feats: [{ x: 34, z: 26, r: 11, h: 26 }, { x: -30, z: 16, r: 10, h: 28 }, { x: 18, z: -38, r: 11, h: 22 }, { x: -24, z: -30, r: 16, h: 18 }],
    water: [] },
  { name: t("용암"), sky: 0x180c0c, fog: 0x2a1210, ground: 0x281818, accent: 0xff6a2a, prop: "lavarock", propColor: 0x6b2b1a, tAmp: 1.1, tFreq: 1.2,
    feats: [{ x: 22, z: -16, r: 16, h: 15 }, { x: -30, z: 24, r: 13, h: 14 }, { x: -44, z: -36, r: 14, h: 20 }, { x: 44, z: 34, r: 13, h: 17 }],
    water: [] },
  { name: t("독기 늪지"), sky: 0x33432f, fog: 0x2b3a2b, ground: 0x283524, accent: 0x9bff5a, prop: "mushroom", propColor: 0x8a3ab0, tAmp: 0.8, tFreq: 1.3,
    feats: [{ x: -26, z: -22, r: 18, h: 11 }, { x: 30, z: 26, r: 17, h: 12 }, { x: 44, z: -18, r: 13, h: 10 }, { x: -46, z: 34, r: 13, h: 9 }],
    water: [] },
  { name: t("수정 동굴"), sky: 0x27223c, fog: 0x221d34, ground: 0x2f2a44, accent: 0x8be9ff, prop: "crystal", propColor: 0x6fb7ff, tAmp: 1.3, tFreq: 1.7,
    feats: [{ x: 30, z: 22, r: 8, h: 26 }, { x: -26, z: 16, r: 7, h: 24 }, { x: 12, z: -36, r: 8, h: 28 }, { x: -40, z: -26, r: 9, h: 22 }, { x: -6, z: 34, r: 7, h: 20 }],
    water: [] },
  { name: t("고목의 숲"), sky: 0x514132, fog: 0x3f3428, ground: 0x42382b, accent: 0xd8b36b, prop: "deadtree", propColor: 0x33261a, tAmp: 1.0, tFreq: 0.9,
    feats: [{ x: 34, z: 22, r: 18, h: 20 }, { x: -32, z: -20, r: 20, h: 18 }, { x: 10, z: 44, r: 16, h: 16 }, { x: -10, z: -40, r: 16, h: 14 }],
    water: [] },
  { name: t("메마른 황야"), sky: 0xaa845f, fog: 0x977254, ground: 0x614a32, accent: 0xffb36b, prop: "rock", propColor: 0x54402e, tAmp: 1.2, tFreq: 0.6,
    feats: [{ x: 32, z: 26, r: 20, h: 20 }, { x: -38, z: -22, r: 22, h: 22 }, { x: 6, z: -40, r: 15, h: 13 }, { x: 44, z: -30, r: 14, h: 15 }],
    water: [] },
];

// 테마별 Blender 생성 지형 GLB 파일명 (public/models/env/terrain/<name>.glb). 없으면 절차적 지형 폴백.
const TERRAIN_FILES = ["grassland", "desert", "snow", "lava", "swamp", "crystal", "ancient", "wasteland"];

// 레벨업 때 제시되는 공용 스탯 특성 — 일반(common) 등급은 이 3종뿐.
// 그 외 선택지는 2단 점프(epic)와 캐릭터 전용 스킬 특성(rare/epic, traits.ts)으로만 구성된다.
const STAT_TRAITS: { id: string; title: string; description: string; icon: string; rarity: Rarity }[] = [
  { id: "damage", title: t("공격력 증가"), description: t("전체 데미지 +{n}%", { n: 12 }), icon: "⚔️", rarity: "common" },
  { id: "attack_speed", title: t("공격 속도"), description: t("전체 공격속도 +{n}%", { n: 12 }), icon: "⚡", rarity: "common" },
  { id: "jump", title: t("점프력"), description: t("점프 +{n}%", { n: 15 }), icon: "🦘", rarity: "common" },
];

// 모든 스킬이 최대 레벨일 때만 등장하는 대체 전설 카드
const LEG_TRANSCEND: Upgrade3D = { id: "leg_transcend", title: t("초월"), description: t("전체 데미지 +{a}% · 최대 체력 +{b} / 완전 회복", { a: 30, b: 60 }), icon: "👑", rarity: "legendary" };



export class Engine3D {
  private host: HTMLElement;
  private cb: Engine3DCallbacks;
  private renderer: THREE.WebGLRenderer;
  private statsEl: HTMLDivElement | null = null; // 개발용 FPS·draw call 오버레이(F3 토글)
  private fpsSmooth = 0;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raf = 0; private lastT = 0; private mode: Mode = "playing"; private time = 0;

  // 커스텀 카메라
  private camYaw = 0; private camPitch = 0.85; private camDist = 24; private camLocked = false;
  private cineUntil = -1; private cineW = 0; // 보스 시네마틱 카메라(행성 낙하)
  private camShake = 0; // 타격 임팩트 카메라 흔들림(감쇠)
  private pointerDown = false; private lastPX = 0; private lastPY = 0;
  private camSensitivity = 1; private lastPauseToggle = 0; private lastUnlockT = 0;
  private camTarget = new THREE.Vector3(); private camFollow = 8;

  private player: THREE.Group; private charRoot: THREE.Group; private bodyGroup!: THREE.Group;
  private legL!: THREE.Group; private legR!: THREE.Group; private armL!: THREE.Group; private armR!: THREE.Group;
  private playerAngle = 0; private runPhase = 0;
  private moveSpeed = 8; private maxHp = 100; private hp = 100; private invuln = 0;
  private playerSlowT = 0; // 보스 빙결 감속 남은 시간
  private jumpY = 0; private velY = 0; private grounded = true; private gravity = 26; private jumpForce = 10; private jumpQueued = false;
  private maxJumps = 1; private jumpsUsed = 0;
  private prevGroundH = NaN; // 직전 프레임 발밑 높이(지형/지형물 윗면) — 착지·낙하 연속성(NaN = 기준 없음: 시작·챕터 이동 직후)
  private fpCache = new Map<string, { r: number; top: number } | null>(); // 프롭 템플릿 실측 footprint(반경·높이, 단위 스케일)
  private joyX = 0; private joyZ = 0;
  private playerColor?: number;
  private sprintHeld = false; private stamina = 1; private sprinting = false;
  private ability = "none"; private abTimerA = 1.5; private stillTime = 0; private trailAccum = 0;
  private movingNow = false; private stealth = false; private abilityDmgMul = 1;
  private moveSpeedNow = 0; // 이번 프레임 실제 수평 이동속도(경사 감속 포함) — 달리기 애니 배속용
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
  private sun!: THREE.DirectionalLight; private hemi!: THREE.HemisphereLight; private ambient!: THREE.AmbientLight;
  private patches: { mesh: THREE.Mesh; x: number; z: number; r: number; life: number; maxLife: number; dmg: number; slow: number; tick: number; color: number }[] = [];
  private keyCount = 0;
  private chests: Chest[] = []; private chestKindNearby: "silver" | "gold" | null = null;
  private nextMiniTime = 40; private nextSilverChest = 18; private enemyPowerMul = 1;
  /** 주간 도전 보정(기본 1 = 영향 없음) */
  private mod = { hp: 1, dmg: 1, spd: 1, spawn: 1, elite: 1, heal: 1, bossEvery: SURVIVAL_BOSS_EVERY };
  /** 새로 생성된 적에 주간 도전 보정 적용 — 모든 스폰 경로에서 push 직후 호출 */
  private modEnemy(e: Enemy | undefined) {
    if (!e || (this.mod.hp === 1 && this.mod.dmg === 1 && this.mod.spd === 1)) return;
    e.hp *= this.mod.hp; e.maxHp *= this.mod.hp; e.damage *= this.mod.dmg; e.speed *= this.mod.spd;
  }

  private level = 1; private xp = 0; private xpToNext = 5; private kills = 0; private gold = 0; private pickupRange = 4.5;
  private damageMult = 1; private fireRateMult = 1; private extraProjectiles = 0; private projectileKnockback = 6;
  private weapons: Weapon[] = [{ type: "bolt", level: 1, timer: 0 }];
  private orbitMeshes: THREE.Mesh[] = []; private orbitPhase = 0; private detectRange = 26; private shootSfxCd = 0;

  private spawnInterval = 1.0; private spawnTimer = 0; private enemiesPerWave = 6;
  private maxEnemies = 100; private despawnDist = 95; private spawnMin = 36; private spawnMax = 58;
  private nextBossTime = 300; private boss: Enemy | null = null;
  private survival = false; private dmgTakenMult = 1; private regen = 0; private regenHudT = 0;
  private critBonus = 0; private lifesteal = 0; private killHeal = 0; private xpMult = 1; private bossDmgMult = 1;
  // 공용 룬 스킬(lib/game/runeSkills.ts) — rs = 깨어난 스킬 수치, 나머지는 판 동안의 상태
  private rs: RuneSkillOpts = {};
  private rsUndyingUsed = false;            // 불굴의 의지: 이번 판에 썼는지
  private rsRushOn = false;                 // 궁지의 질주: 지금 발동 중인지(켜지는 순간 알림)
  private rsFrenzy = 0; private rsFrenzyT = 0; // 전투 광란: 중첩 수 · 남은 유지 시간
  private rsAegisT = 0;                     // 수호 결계: 다시 차오르기까지 남은 시간(0 = 준비됨)
  private rsFirstAidT = 0;                  // 응급 치유: 재사용 대기 남은 시간(0 = 준비됨)
  private chapter = 1; private themeIndex = 0; private enemyUid = 1;

  private portal: {
    group: THREE.Group; x: number; z: number; t: number; gy: number; hg: number;
    gate: THREE.Group; ground: THREE.Object3D[]; circle: THREE.Mesh; circle2: THREE.Mesh; gem: THREE.Mesh;
    beamMats: THREE.ShaderMaterial[]; vortexMat: THREE.ShaderMaterial; rimMat: THREE.ShaderMaterial; glowMat: THREE.ShaderMaterial;
    pulse: THREE.MeshBasicMaterial[]; shards: THREE.Object3D[]; obelisks: { obj: THREE.Object3D; y: number; tip: THREE.Mesh }[];
    motes: THREE.Points; moteD: Float32Array; swirl: THREE.Points; swirlD: Float32Array; swirlMat: THREE.PointsMaterial;
    bolts: THREE.LineSegments; boltMat: THREE.LineBasicMaterial; boltT: number; vis: number;
  } | null = null;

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
  // 전투 VFX 엔진 + 캐릭터 전용 스킬/특성 런타임
  private vfx!: Vfx; private skills!: SkillRuntime; private pal: FxPalette = palOf("none"); private meleeAlt = false;

  private shop: { id: string; title: string; icon: string; desc: string; base: number; level: number; max: number; apply: () => void }[] = [];
  private sfx = new SoundFx();
  private hudAccum = 0;
  // ----- 성능 -----
  private enemyPool = new Map<string, PooledEnemy[]>(); // 일반 몬스터 렌더 리소스 풀
  private spawnQueue = 0;                                // 프레임 분산 스폰 대기 수(한 프레임에 몰아서 만들지 않음)
  private frustum = new THREE.Frustum(); private frustumM = new THREE.Matrix4(); private cullSphere = new THREE.Sphere();
  // 적응형 해상도: 프레임이 계속 무거우면 렌더 해상도(pixelRatio)를 단계적으로 낮추고, 여유가 생기면 되돌린다.
  private prMax = 1; private prMin = 0.75; private prCur = 1; private qSum = 0; private qN = 0; private qT = 0; private qCool = 0;
  private bossLoading = new Set<string>();               // 진행 중인 보스 템플릿 로드(중복 방지)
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
  // 초원(테마0) 전용: Height Map 기반 지형 + 흙길/개울 커브. heightmap이 있으면 terrainHeight가 이를 샘플.
  private arena = ARENA_BASE; // 맵 반경(모드별)
  private realm = false;      // 오래 생존하기 전용 대형 맵(왕국 랜드마크·시네마틱 그레이딩)
  private trial = false;      // 주간 도전 전용 맵(시련의 원형투기장 — 절차 지형·건축·일식 하늘)
  private tutorial = false;   // 튜토리얼(훈련장) — 같은 투기장 맵, 단계별 목표(updateTutorial)
  /** 식생 밀도 배수 — 대형 맵에서 면적이 늘어난 만큼(멀리 있는 타일은 거리 컷으로 숨기므로 비용은 제한적) */
  private get densK() { return this.realm ? 1.7 : 1; }
  /** 지형 판의 아레나 바깥 여유 폭(양쪽 합) — 대형 맵은 산자락이 원경 산맥 발치까지 이어지도록 넓게 */
  private get terrainMargin() { return this.realm ? 220 : 60; }
  private heightmap: Float32Array | null = null; // (hmN+1)^2 그리드 높이값
  private stageField: StageField | null = null;   // 스테이지 2~8 지형(1m 격자로 구운 테마 지형 · 물/부지 판정)
  private stageColliders: StageCollider[] = [];   // 스테이지 랜드마크 충돌체(프롭 재배치로 colliders가 초기화돼도 유지)
  private hmN = 256;                              // 그리드 분할 수
  private hmHalf = 0;                             // 그리드가 덮는 월드 반경(= SIZE/2)
  private scatterToken = 0;                       // 초원 인스턴스 프롭 비동기 로드 가드
  private grWater?: THREE.Mesh; private grWaterBase?: Float32Array; private grSparkle?: THREE.Points; private waterT = 0; // 개울 물결/반짝임 애니메이션
  private grWaterUniforms?: { uTime: { value: number } }; // 개울 물 셰이더(onBeforeCompile) 시간 유니폼
  private grWindUniforms?: { uTime: { value: number } };  // 잔디 바람 셰이더 시간 유니폼(전 잔디 레이어 공유)
  private grMist?: THREE.Points; private grMistSpeed?: Float32Array; private grMistY0 = 0; private grMistH = 0; // 폭포 물방울 파티클
  private ambPts?: THREE.Points; private ambVel?: Float32Array; private ambY0 = 0; private ambYr = 60; // 테마별 환경 파티클(모래먼지/눈/불티/포자 등)
  private lavaUniforms?: { uTime: { value: number } }; // 용암 흐름 셰이더 시간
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
    this.tutorial = !!opts.tutorial && !this.demo;
    this.survival = (opts.survival ?? false) || this.tutorial; // 훈련장은 생존 규칙(포탈 없음) 위에서 돈다 — 스폰·보스·이벤트는 꺼 둠
    this.mod = {
      hp: opts.enemyHpMult ?? 1, dmg: opts.enemyDmgMult ?? 1, spd: opts.enemySpeedMult ?? 1,
      spawn: opts.spawnMult ?? 1, elite: opts.eliteMult ?? 1, heal: Math.max(0, opts.healMult ?? 1),
      bossEvery: Math.max(60, opts.survivalBossEvery ?? SURVIVAL_BOSS_EVERY),
    };
    if (this.survival) this.nextBossTime = this.mod.bossEvery;
    this.dmgTakenMult = opts.damageTakenMult ?? 1; this.regen = opts.regenPerSec ?? 0;
    this.critBonus = opts.critChance ?? 0; this.lifesteal = opts.lifesteal ?? 0; this.killHeal = opts.killHeal ?? 0;
    this.xpMult = opts.xpMult ?? 1; this.bossDmgMult = opts.bossDmgMult ?? 1;
    this.rs = { ...(opts.runeSkills ?? {}) };
    this.themeIndex = opts.startTheme != null ? ((opts.startTheme % THEMES.length) + THEMES.length) % THEMES.length : Math.floor(Math.random() * THEMES.length);
    // 오래 생존하기: 전용 대형 맵 「태초의 왕국」 — 초원(높이맵) 파이프라인 위에 반경 220의 광역 월드 + 왕국 랜드마크
    if (this.survival) { this.themeIndex = 0; this.realm = true; this.arena = REALM_ARENA; this.hmN = 400; }
    // 주간 도전: 같은 생존 규칙 + 전용 맵(원형 투기장). 테마 번호는 환경 외 용도(몬스터 등)만 쓰이므로 용암(붉은 톤)으로 둔다
    if (this.survival && (opts.trial || this.tutorial)) { this.trial = true; this.realm = false; this.arena = TRIAL_ARENA; this.themeIndex = 3; }
    this.theme = THEMES[this.themeIndex];
    if (this.trial) this.theme = { ...this.theme, name: this.tutorial ? t("훈련장") : t(TRIAL_NAME), fog: TRIAL_PRESET.fog, water: [] };

    // antialias 끔: 실제 렌더는 컴포저의 MSAA 렌더타겟에서 이뤄지고 캔버스엔 최종 합성만 그려 기본 프레임버퍼 MSAA는 낭비였다.
    // 고DPI(레티나·4K) 화면에서 픽셀 수가 4배가 되지 않도록 pixelRatio 상한 1.5 + 적응형 해상도.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.prMax = Math.min(window.devicePixelRatio || 1, 1.5); this.prMin = Math.min(1, this.prMax) * 0.75; this.prCur = this.prMax;
    this.renderer.setPixelRatio(this.prCur);
    this.renderer.setSize(host.clientWidth, host.clientHeight);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; // three r18x에서 PCFSoft는 제거되어 PCF로 대체됨(경고만 출력) — 동일 동작을 명시. 부드러움은 shadow.radius로 조절
    this.renderer.info.autoReset = false; // 프레임당 draw call 집계(멀티패스 합산) — 개발용 계측 오버레이에서 사용
    // 셰이더 오류 로그 조회는 개발 중에만 — 배포판에선 프로그램마다 로그를 읽어오는 비용을 없앤다
    this.renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
    // 색 관리: sRGB 출력 + Neutral 톤매핑(하이라이트만 압축, 색상/채도 왜곡 최소). 최종 합성은 OutputPass가 적용(이중 적용 없음)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    host.appendChild(this.renderer.domElement);
    // 검은 외곽선(툰 느낌) 효과
    this.outline = new OutlineEffect(this.renderer, { defaultThickness: 0.0042, defaultColor: [0, 0, 0], defaultAlpha: 0.9 });
    // 툰 그라데이션(단계식 음영) 램프
    const ramp = new Uint8Array([84, 150, 205, 255]);
    this.gradMap = new THREE.DataTexture(ramp, ramp.length, 1, THREE.RedFormat);
    this.gradMap.minFilter = THREE.NearestFilter; this.gradMap.magFilter = THREE.NearestFilter; this.gradMap.needsUpdate = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, host.clientWidth / host.clientHeight, 0.1, Math.max(600, this.arena * 3.4 + 80)); // 하늘돔(arena×3.2)까지 보이게
    this.setupPostFx(host.clientWidth, host.clientHeight);
    this.vfx = new Vfx(this.scene, this.camera); this.pal = palOf(this.ability);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x3a3630, 1.0);
    this.scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0xffffff, 0); // 기본 꺼짐 — 테마별로 그림자 완화용으로만 켜짐(중복 조명 방지)
    this.scene.add(this.ambient);
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(60, 100, 45); sun.castShadow = true;
    sun.shadow.camera.left = -70; sun.shadow.camera.right = 70; sun.shadow.camera.top = 70; sun.shadow.camera.bottom = -70;
    sun.shadow.camera.far = 240; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    this.scene.add(sun); this.scene.add(sun.target); this.sun = sun;

    this.envGroup = new THREE.Group(); this.scene.add(this.envGroup);
    this.player = new THREE.Group(); // 환경 빌드 전에 생성 — 숲 수관 시선 뚫기가 플레이어 위치를 라이브 참조
    this.buildEnvironment();

    this.charRoot = new THREE.Group();
    this.buildCharacter(this.charRoot);
    this.player.add(this.charRoot);
    this.buildAura();
    this.player.position.y = this.terrainHeight(0, 0);
    this.scene.add(this.player);
    this.skills = new SkillRuntime(this.makeSkillHost(), this.ability);
    this.skills.skillMul = opts.skillDmgMult ?? 1; this.skills.cdMul = opts.cooldownMult ?? 1; // 영웅 전용 룬
    if (!this.demo) { if (!this.tutorial) { this.loadGoblinTemplate(); this.loadReaperTemplate(); } this.queueFxWarm(); } // 훈련장엔 엘리트 고블린·사신이 없음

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
      // 특수 몬스터(원거리·자폭·돌격·지원) — 기존 모델(base)에 소품·색을 입히고 고유 행동(specialAI). 가중치로 드물게
      ...SPECIALS.map((s) => ({ id: s.id, scale: s.scale, speed: s.speed, hp: s.hp, damage: s.damage, minTime: s.minTime, yOffset: s.yOffset, xp: s.xp, gold: s.gold, base: s.base, weight: s.weight, cap: s.cap })),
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
    // enemyTypes 정의 이후 호출(드롭인 GLB 로드). 일반 몬스터 → 현재 스테이지 보스 순(다른 스테이지 보스는 필요할 때 로드)
    if (!this.demo) void this.loadAllEnemyTemplates().then(() => { if (!this.tutorial) this.loadBossTemplates(); });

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
    // 캐릭터 팔레트로 회전 오브/기본 탄 색을 맞춘다
    this.orbMat.color.setHex(this.pal.hot); this.orbMat.emissive.setHex(this.pal.c); this.orbMat.emissiveIntensity = 2.2;
    this.boltMat.color.setHex(this.pal.hot); this.boltMat.emissive.setHex(this.pal.c); this.spreadMat.color.setHex(this.pal.hot); this.spreadMat.emissive.setHex(this.pal.c);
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
    if (this.trial) return trialHeight(x, z); // 주간 도전 투기장(해석식 — 시각 메시와 같은 함수)
    // 초원(테마0): Height Map 기반 — 시각 메시와 물리(이동/충돌/몬스터)가 동일 소스를 공유
    if (this.themeIndex === 0 && this.heightmap) return this.sampleHeightmap(x, z);
    // 스테이지 1~8: 테마별 고유 거시 지형(숲 초지/사구/빙하/용암 강·화산/늪/동굴 벽/뿌리 능선/메사) — 맵 끝은 자연 경계로 솟음
    // (테마0 + 대형 맵(오래 생존하기)만 기존 Height Map 초원을 사용)
    if (this.themeIndex !== 0 || !this.realm) {
      const f = this.stageField;
      return f && f.theme === this.themeIndex ? f.height(x, z) : stageRawHeight(this.themeIndex, this.arena, x, z);
    }
    const t = this.theme;
    // 스테이지별 고유 지형 형태(사구/봉우리/균열/메사 등) — 각 스테이지 완전히 다른 실루엣
    let h = this.themeHeight(x, z);
    // 스테이지별 지형 특징(완만한 둔덕) — 산처럼 높지 않게 축소(높은 지형은 시그니처 지형물 1개로 대체)
    for (const ft of t.feats) { const dx = x - ft.x, dz = z - ft.z; h += 0.4 * ft.h * Math.exp(-(dx * dx + dz * dz) / (2 * ft.r * ft.r)); }
    // 맵 끝: 급벽(벽 안쪽으로 가파르게 떨어짐)
    const r = Math.hypot(x, z);
    if (r > this.arena) h -= (r - this.arena) * (r - this.arena) * 0.14;
    return h;
  }
  // 테마별 고유 지형 형태 — 스테이지마다 완전히 다른 실루엣(절차적). 플레이어는 지면을 따라 이동하므로 가파름 허용.
  private themeHeight(x: number, z: number): number {
    const vn = (sx: number, sz: number) => this.fbm(x * sx + 11, z * sz - 7, 4); // 0..1 자연 기복
    switch (this.themeIndex) {
      case 1: return Math.sin(x * 0.028 + Math.sin(z * 0.02) * 2.2) * 3.2 + Math.sin(z * 0.05) * 1.8 + (vn(0.05, 0.05) - 0.5) * 2.5;                               // 사막: 완만한 사구
      case 2: return (vn(0.04, 0.04) - 0.5) * 7 + Math.sin(x * 0.06) * Math.cos(z * 0.05) * 2;                                                                    // 설원: 완만한 설원
      case 3: return Math.round(vn(0.035, 0.035) * 3) / 3 * 5 - this.smoothstep(0.08, 0.0, Math.abs(this.valueNoise(x * 0.06, z * 0.06) - 0.5)) * 5;              // 용암: 갈라진 평지 + 얕은 균열
      case 4: return (vn(0.055, 0.055) - 0.5) * 3.5 + Math.sin(x * 0.08) * Math.cos(z * 0.08) * 1.2;                                                              // 늪지: 평탄 + 낮은 둔덕/웅덩이
      case 5: return (vn(0.05, 0.05) - 0.5) * 6 + Math.abs(this.valueNoise(x * 0.1, z * 0.1) - 0.5) * 4;                                                          // 수정 동굴: 약한 기복
      case 6: return (vn(0.03, 0.03) - 0.5) * 8 + Math.sin(x * 0.05) * Math.sin(z * 0.045) * 2.5;                                                                 // 고목 숲: 완만한 구릉
      case 7: return Math.floor(vn(0.024, 0.024) * 3) / 3 * 7 + (vn(0.1, 0.1) - 0.5) * 1.5;                                                                       // 황야: 낮은 메사
      default: { const f = this.theme.tFreq; return (Math.sin(x * 0.07 * f) * 3.4 + Math.cos(z * 0.062 * f) * 3.4 + Math.sin((x + z) * 0.045 * f) * 2.8) * this.theme.tAmp; }
    }
  }
  private inWater(x: number, z: number): boolean {
    if (this.trial) return false;
    if (this.themeIndex === 0 && this.heightmap) return this.grStreamDist(x, z) < 4.2 || (this.realm && Math.hypot(x - RL_LAKE.x, z - RL_LAKE.z) < RL_LAKE.r + 1.5); // 초원: 개울(+대형 맵 호수)
    if (this.stageField && this.stageField.theme === this.themeIndex) return this.stageField.water(x, z); // 용암 강/독 늪/빙판 호수
    for (const w of this.theme.water) { const dx = x - w.x, dz = z - w.z; if (dx * dx + dz * dz < w.r * w.r) return true; }
    return false;
  }

  // ===== 초원(테마0) Height Map 지형 =====
  // 개울 중심선 X(z) — 완만하게 사행(蛇行)하는 남북 물줄기(원점 시작 지점과 겹치지 않도록 동쪽으로 오프셋)
  private grStreamX(z: number): number { return 42 + 24 * Math.sin(z * 0.016) + 10 * Math.sin(z * 0.052 + 0.7); }
  private grStreamDist(x: number, z: number): number { return Math.abs(x - this.grStreamX(z)); }
  // 흙길 중심선 Z(x) — 동서로 가로지르는 길
  private grPathZ(x: number): number { return -26 + 22 * Math.sin(x * 0.014) + 8 * Math.cos(x * 0.045); }
  private grPathDist(x: number, z: number): number { return Math.abs(z - this.grPathZ(x)); }
  // 프롭 배치 금지 영역(개울/흙길 위) — 나무·바위가 물/길을 막지 않도록
  private grBlocked(x: number, z: number): boolean { return this.grStreamDist(x, z) < 6 || this.grPathDist(x, z) < 3.4 || (this.realm && this.realmReserved(x, z)); }
  /** 대형 맵 랜드마크 부지(광장·고성·성소·호숫가) — 나무/바위 같은 큰 프롭 배치 금지 */
  private realmReserved(x: number, z: number): boolean {
    const d = (c: { x: number; z: number }) => Math.hypot(x - c.x, z - c.z);
    return Math.hypot(x, z) < RL_PLAZA_R + 5 || d(RL_CASTLE) < RL_CASTLE.r + 9 || d(RL_SHRINE) < RL_SHRINE.r + 7 || d(RL_LAKE) < RL_LAKE.r + 7;
  }
  // 시드 기반 난수(mulberry32) — 새로고침해도 배치가 바뀌지 않도록 결정론적 배치에 사용
  private makeRng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // 경사도(높이맵 기울기 크기) — 잔디/식생이 급경사(바위)에 붙지 않도록 판정
  private grSlope(x: number, z: number): number {
    const d = 1.2;
    const hx = this.terrainHeight(x + d, z) - this.terrainHeight(x - d, z);
    const hz = this.terrainHeight(x, z + d) - this.terrainHeight(x, z - d);
    return Math.hypot(hx, hz) / (2 * d);
  }
  private smoothstep(e0: number, e1: number, v: number): number { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
  // --- 결정론적 값 노이즈(반복 패턴 없는 자연 기복용) ---
  private hash2(ix: number, iz: number): number {
    let h = (ix * 374761393 + iz * 668265263) | 0;
    h = (h ^ (h >> 13)) * 1274126177 | 0;
    h = h ^ (h >> 16);
    return (h >>> 0) / 4294967295;
  }
  private valueNoise(x: number, z: number): number {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = this.hash2(ix, iz), b = this.hash2(ix + 1, iz);
    const c = this.hash2(ix, iz + 1), d = this.hash2(ix + 1, iz + 1);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }
  private fbm(x: number, z: number, oct: number): number {
    let sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (let i = 0; i < oct; i++) { sum += amp * this.valueNoise(x * freq, z * freq); norm += amp; amp *= 0.5; freq *= 2; }
    return sum / norm; // 0..1
  }
  // 개울 카브를 뺀 자연 지형 높이 — 넓은 초원 + 자연 언덕/계곡 + 외곽 고지대(좌표/크기/시작점 유지)
  private grBaseHeight(x: number, z: number): number {
    const r = Math.hypot(x, z);
    // 1) 넓은 롤링 힐/계곡 — 저주파 FBM(반복 없는 자연 기복)
    let h = (this.fbm(x * 0.012 + 11.3, z * 0.012 - 5.7, 4) - 0.5) * 20;   // ≈ -10..+10
    // 2) 중간 디테일(완만한 굴곡)
    h += (this.fbm(x * 0.045 - 3.1, z * 0.045 + 8.9, 3) - 0.5) * 5;
    // 3) 시작 지점(원점) 주변은 완만하게 — 전투 공간 확보(시작 좌표 유지)
    const spawnFlat = this.smoothstep(0, 30, r);
    h *= 0.4 + 0.6 * spawnFlat;
    // 4) 외곽 완만한 고지대 — 맵을 분지(bowl)처럼 감싸는 둔덕(대형 맵은 더 높은 능선)
    const rim = this.smoothstep(this.realm ? this.arena * 0.66 : 90, this.arena, r);
    h += rim * rim * (this.realm ? 16 : 15);
    // 4-1) 대형 맵 랜드마크 부지 — 광장·고성·성소는 평탄화, 호수는 분지로 파냄(경계는 부드럽게 블렌드)
    if (this.realm) {
      const flat = (cx: number, cz: number, rad: number, target: number, feather: number) => {
        const w = this.smoothstep(rad + feather, rad, Math.hypot(x - cx, z - cz)); h += (target - h) * w;
      };
      flat(0, 0, RL_PLAZA_R + 2, 0.4, 10);
      flat(RL_CASTLE.x, RL_CASTLE.z, RL_CASTLE.r + 6, 5, 18);
      flat(RL_SHRINE.x, RL_SHRINE.z, RL_SHRINE.r, 3, 14);
      const wl = this.smoothstep(RL_LAKE.r + 14, RL_LAKE.r * 0.45, Math.hypot(x - RL_LAKE.x, z - RL_LAKE.z));
      h += (-5.5 - h) * wl;
    }
    // 5) 맵 끝: 기본 맵은 급벽(아레나 벽과 동일 낙차) / 대형 맵은 벽 대신 산자락으로 솟아 원경 산맥과 이어짐
    if (r > this.arena) {
      const o = r - this.arena;
      if (this.realm) { const k = this.smoothstep(0, 70, o); h += 26 * k + (this.fbm(x * 0.02 + 4, z * 0.02 - 9, 3) - 0.5) * 16 * k; } // 완만한 산자락 구릉
      else h -= o * o * 0.14;
    }
    return h;
  }
  // 초원 최종 지형 높이 — 자연 지형에 개울 트렌치를 '등고선 상대'로 침식(물이 늘 둑 아래 고임)
  private grHeightRaw(x: number, z: number): number {
    const h = this.grBaseHeight(x, z);
    const sd = this.grStreamDist(x, z), streamW = 10;
    if (sd < streamW) {
      const t = this.smoothstep(0, 1, (streamW - sd) / streamW);
      return h - 2.4 * t; // STREAM_DEPTH=2.4, 주변 지형 등고선을 따라 파임 → 자연 연결
    }
    return h;
  }
  // 개울 수면 높이 — 중심선의 자연 지형 기준(채널 바닥 +0.8)으로 지형을 따라가 '붕 뜸' 방지
  private grWaterY(z: number): number {
    return this.grBaseHeight(this.grStreamX(z), z) - 2.4 + 0.8; // -STREAM_DEPTH + WATER_DEPTH
  }
  // Height Map 그리드 생성((hmN+1)^2). SIZE(지형 평면) 전체를 덮음.
  private buildHeightmap() {
    const SIZE = this.arena * 2 + this.terrainMargin; this.hmHalf = SIZE / 2;
    const N = this.hmN, span = SIZE;
    const grid = new Float32Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) {
      const z = -this.hmHalf + (j / N) * span;
      for (let i = 0; i <= N; i++) {
        const x = -this.hmHalf + (i / N) * span;
        grid[j * (N + 1) + i] = this.grHeightRaw(x, z);
      }
    }
    this.heightmap = grid;
  }
  // 바이리니어 샘플 — 임의 (x,z)의 연속 높이(물리/배치 공용)
  private sampleHeightmap(x: number, z: number): number {
    const N = this.hmN, span = this.hmHalf * 2;
    const fx = THREE.MathUtils.clamp((x + this.hmHalf) / span, 0, 1) * N;
    const fz = THREE.MathUtils.clamp((z + this.hmHalf) / span, 0, 1) * N;
    const i0 = Math.floor(fx), j0 = Math.floor(fz);
    const i1 = Math.min(i0 + 1, N), j1 = Math.min(j0 + 1, N);
    const tx = fx - i0, tz = fz - j0;
    const g = this.heightmap!, W = N + 1;
    const h00 = g[j0 * W + i0], h10 = g[j0 * W + i1], h01 = g[j1 * W + i0], h11 = g[j1 * W + i1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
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
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(this.arena / 3, this.arena / 3); tex.anisotropy = 4;
    return tex;
  }
  // 초원 전용 PBR 지면 텍스처 세트 — 알베도(잔디/이끼/흙/자갈 혼합) + 노멀(미세 입체) + 러프니스(젖은 이끼↔마른 자갈).
  // Vertex Color가 매크로 색(존/바이옴)을 담당하므로 알베도는 밝기·미세 색만 변조(존 색을 덮지 않음). 고정 시드 → 새로고침해도 동일.
  private makeGrasslandTextureSet(): { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } {
    // 픽셀 생성(수백 ms)은 시드가 고정이라 페이지 세션 동안 캔버스를 재사용 — 다시 하기·다음 판은 즉시. 텍스처 객체는 판마다 새로.
    const cv = GRASS_CANVAS ??= this.paintGrasslandCanvases();
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const mk = (c: HTMLCanvasElement, srgb: boolean) => {
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(this.arena / 7, this.arena / 7); t.anisotropy = aniso;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
    };
    return { map: mk(cv.albedo, true), normal: mk(cv.normal, false), rough: mk(cv.rough, false) };
  }
  private paintGrasslandCanvases(): { albedo: HTMLCanvasElement; normal: HTMLCanvasElement; rough: HTMLCanvasElement } {
    const S = 512;
    const rnd = this.makeRng(0x7e44a1c3);
    // --- 높이 필드(노멀/러프니스의 원천) ---
    const hcv = document.createElement("canvas"); hcv.width = hcv.height = S;
    const hx = hcv.getContext("2d")!;
    hx.fillStyle = "#808080"; hx.fillRect(0, 0, S, S);
    for (let i = 0; i < 90; i++) { // 뭉친 풀 클럼프(부드러운 둔덕/골)
      const x = rnd() * S, y = rnd() * S, r = 14 + rnd() * 48, v = rnd() < 0.5 ? 195 : 65;
      const g = hx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${v},${v},${v},0.5)`); g.addColorStop(1, "rgba(128,128,128,0)");
      hx.fillStyle = g; hx.beginPath(); hx.arc(x, y, r, 0, Math.PI * 2); hx.fill();
    }
    hx.lineWidth = 1.2; hx.lineCap = "round"; // 잔디 결(방향성 스트로크)
    for (let i = 0; i < 2400; i++) {
      const x = rnd() * S, y = rnd() * S, a = -Math.PI / 2 + (rnd() - 0.5) * 0.7, len = 3 + rnd() * 7, v = rnd() < 0.5 ? 175 : 85;
      hx.strokeStyle = `rgba(${v},${v},${v},0.5)`; hx.beginPath(); hx.moveTo(x, y); hx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); hx.stroke();
    }
    const hdata = hx.getImageData(0, 0, S, S).data;
    const hAt = (x: number, y: number) => hdata[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255; // 타일 경계 wrap 샘플
    // --- 노멀 맵(Sobel) ---
    const ncv = document.createElement("canvas"); ncv.width = ncv.height = S;
    const nx = ncv.getContext("2d")!; const nimg = nx.createImageData(S, S); const nd = nimg.data;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dX = (hAt(x + 1, y) - hAt(x - 1, y)) * 2.6, dY = (hAt(x, y + 1) - hAt(x, y - 1)) * 2.6;
      let nxv = -dX, nyv = -dY; const nzv = 1, il = 1 / Math.hypot(nxv, nyv, nzv); nxv *= il; nyv *= il;
      const o = (y * S + x) * 4;
      nd[o] = (nxv * 0.5 + 0.5) * 255; nd[o + 1] = (nyv * 0.5 + 0.5) * 255; nd[o + 2] = nzv * il * 255; nd[o + 3] = 255;
    }
    nx.putImageData(nimg, 0, 0);
    // --- 알베도(잔디/이끼/흙/자갈 혼합 — 밝기·미세 색만) ---
    const acv = document.createElement("canvas"); acv.width = acv.height = S;
    const ax = acv.getContext("2d")!;
    ax.fillStyle = "#9fb07a"; ax.fillRect(0, 0, S, S); // 중립 잔디 베이스
    const blob = (fill: string, n: number, rmin: number, rmax: number, amin: number, amax: number) => {
      for (let i = 0; i < n; i++) { const x = rnd() * S, y = rnd() * S, r = rmin + rnd() * (rmax - rmin); ax.globalAlpha = amin + rnd() * (amax - amin); ax.fillStyle = fill; ax.beginPath(); ax.arc(x, y, r, 0, Math.PI * 2); ax.fill(); }
    };
    blob("#7f9960", 34, 18, 60, 0.12, 0.22); // 짙은 잔디
    blob("#b9c98a", 30, 16, 52, 0.12, 0.22); // 밝은 초원
    blob("#5f7f58", 18, 14, 40, 0.14, 0.24); // 이끼(청록 녹)
    blob("#9c7b4e", 14, 10, 34, 0.10, 0.20); // 흙 얼룩
    ax.globalAlpha = 1;
    for (let i = 0; i < 2200; i++) { const x = rnd() * S, y = rnd() * S, r = 0.5 + rnd() * 1.8; ax.globalAlpha = 0.15 + rnd() * 0.4; ax.fillStyle = rnd() < 0.5 ? "#8f9a74" : "#b5b79a"; ax.beginPath(); ax.arc(x, y, r, 0, Math.PI * 2); ax.fill(); } // 자갈 스페클
    ax.globalAlpha = 1; ax.lineWidth = 1; ax.lineCap = "round";
    for (let i = 0; i < 1800; i++) { const x = rnd() * S, y = rnd() * S, a = -Math.PI / 2 + (rnd() - 0.5) * 0.7, len = 3 + rnd() * 6; ax.strokeStyle = rnd() < 0.5 ? "rgba(70,90,50,0.25)" : "rgba(200,215,160,0.25)"; ax.beginPath(); ax.moveTo(x, y); ax.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ax.stroke(); } // 잔디 결
    ax.globalAlpha = 1;
    // --- 러프니스(둔덕=약간 매끈 / 골·이끼=거침) ---
    const rcv = document.createElement("canvas"); rcv.width = rcv.height = S;
    const rx = rcv.getContext("2d")!; const rimg = rx.createImageData(S, S); const rdt = rimg.data;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const o = (y * S + x) * 4, v = THREE.MathUtils.clamp(0.9 - (hAt(x, y) - 0.5) * 0.25, 0.72, 1.0) * 255;
      rdt[o] = v; rdt[o + 1] = v; rdt[o + 2] = v; rdt[o + 3] = 255;
    }
    rx.putImageData(rimg, 0, 0);
    return { albedo: acv, normal: ncv, rough: rcv };
  }
  // 잔디 바람 애니메이션 — GPU 버텍스에서 끝단만 월드 방향으로 흔들림(밑동 고정). CPU 비용 없음(유니폼 1개).
  // position.y(유닛 높이 0~1) 제곱을 마스크로 써 꼭대기일수록 더 휘고, 월드 좌표 위상으로 '이동하는 돌풍' 표현.
  private applyGrassWind(mat: THREE.Material, amp: number) {
    const u = this.grWindUniforms!;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = u.uTime;
      shader.vertexShader = "uniform float uTime;\n" + shader.vertexShader.replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          mvPosition = batchingMatrix * mvPosition;
        #endif
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        // 카메라 거리 LOD — 멀수록 해시 기반으로 일부 인스턴스를 컬링(원거리 저밀도, GPU·CPU 비용 0)
        float camDist = distance(cameraPosition.xz, mvPosition.xz);
        float cullFrac = smoothstep(55.0, 130.0, camDist) * 0.72;
        float hsh = fract(sin(dot(floor(mvPosition.xz * 1.3), vec2(12.9898, 78.233))) * 43758.5453);
        bool culled = hsh < cullFrac;
        float wMask = clamp(position.y, 0.0, 1.0); wMask *= wMask;
        float wph = uTime * 1.5 + mvPosition.x * 0.18 + mvPosition.z * 0.15;
        float gust = sin(wph) + 0.4 * sin(wph * 2.3 + 1.0);
        mvPosition.x += gust * wMask * ${amp.toFixed(3)};
        mvPosition.z += gust * wMask * ${(amp * 0.55).toFixed(3)};
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;
        if (culled) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`,
      );
    };
    mat.customProgramCacheKey = () => "grasswind_" + amp.toFixed(3); // 커스텀 셰이더 프로그램 공유 방지
    mat.needsUpdate = true;
  }
  // 그라데이션 하늘돔 + 빛나는 태양 (스타일라이즈드)
  private buildSky() {
    // 대형 맵: 짙은 천정의 푸른빛 → 지평선의 따뜻한 연무(황금빛 오후 하늘)
    const top = new THREE.Color(this.realm ? 0x3f72c4 : this.theme.sky);
    const bottom = new THREE.Color(this.realm ? 0xf0dcc0 : this.theme.fog);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: top }, bottom: { value: bottom }, expo: { value: 0.65 } },
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 top; uniform vec3 bottom; uniform float expo; varying vec3 vP; void main(){ float h = pow(max(normalize(vP).y, 0.0), expo); gl_FragColor = vec4(mix(bottom, top, h), 1.0); }",
    });
    this.noOutline(skyMat);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(this.arena * 3.2, 32, 16), skyMat);
    sky.frustumCulled = false; this.envGroup.add(sky);
    // 빛나는 태양 (Bloom으로 발광) + 헤일로
    const sunCol = this.themeIndex === 3 ? 0xff7a3a : this.themeIndex === 2 ? 0xffffff : 0xfff2c0;
    const d = this.sun.position.clone().normalize().multiplyScalar(this.arena * 2.6);
    const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(15, 24, 24), new THREE.MeshBasicMaterial({ color: sunCol, fog: false }));
    sunMesh.position.copy(d); this.noOutline(sunMesh.material as THREE.Material); this.envGroup.add(sunMesh);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(28, 24, 24), new THREE.MeshBasicMaterial({ color: sunCol, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    halo.position.copy(d); this.noOutline(halo.material as THREE.Material); this.envGroup.add(halo);
    if (this.realm) { this.buildRealmClouds(); this.buildRealmEnvMap(top, bottom, sunCol); } else { this.buildClouds(); this.disposeEnvMap(); }
  }
  // 대형 맵 환경광(IBL) — 하늘 그라데이션 + 태양을 PMREM 으로 구워 scene.environment 로 사용.
  // 모든 PBR 재질(돌·물·나무·금속)이 하늘빛을 은은하게 반사 → 평평한 '직접광만' 느낌 탈피. 맵 생성 시 1회만 계산.
  private envRT: THREE.WebGLRenderTarget | null = null;
  private disposeEnvMap() { if (this.envRT) { this.envRT.dispose(); this.envRT = null; } this.scene.environment = null; }
  private buildRealmEnvMap(top: THREE.Color, bottom: THREE.Color, sunCol: number) {
    this.disposeEnvMap();
    const es = new THREE.Scene();
    const sm = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { top: { value: top }, bottom: { value: bottom }, ground: { value: new THREE.Color(0x5d6a3e) } },
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 top; uniform vec3 bottom; uniform vec3 ground; varying vec3 vP; void main(){ float y = normalize(vP).y; vec3 c = y > 0.0 ? mix(bottom, top, pow(y, 0.5)) : mix(bottom, ground, min(1.0, -y * 4.0)); gl_FragColor = vec4(c, 1.0); }" });
    es.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), sm));
    const sun = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(sunCol).multiplyScalar(8) }));
    sun.position.copy(this.sun.position).normalize().multiplyScalar(80); es.add(sun);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pm.fromScene(es, 0.03); pm.dispose();
    this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = 0.55;
    sm.dispose(); (sun.material as THREE.Material).dispose();
    this.hemi.intensity = Math.min(this.hemi.intensity, 0.72); // IBL 이 반사광을 맡으므로 반구광은 낮춤(과노출 방지)
  }
  // 대형 맵 구름 — 부드러운 구름 퍼프 수백 장을 카메라를 향하는 빌보드로(InstancedMesh 1 draw call).
  // 위는 햇빛을 받아 밝고 아래는 그늘(높이 그라데이션), 멀수록 연무에 녹아듦.
  private buildRealmClouds() {
    const rng = this.makeRng(0xc10ad5);
    const S = 128, cv = document.createElement("canvas"); cv.width = cv.height = S; const cx = cv.getContext("2d")!;
    for (let i = 0; i < 26; i++) { // 여러 겹의 부드러운 원으로 뭉게 퍼프
      const x = S / 2 + (rng() - 0.5) * S * 0.42, y = S / 2 + (rng() - 0.5) * S * 0.3, r = S * (0.14 + rng() * 0.2);
      const gr = cx.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, "rgba(255,255,255,0.55)"); gr.addColorStop(0.6, "rgba(255,255,255,0.22)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      cx.fillStyle = gr; cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.fill();
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { map: { value: tex }, lit: { value: new THREE.Color(0xfff6ea) }, shade: { value: new THREE.Color(0x9aa8c0) }, fogCol: { value: new THREE.Color(REALM_FOG) } },
      vertexShader: `varying vec2 vUv; varying float vH; varying float vD;
        void main(){
          vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float sc = length(instanceMatrix[0].xyz);
          vec4 mv = viewMatrix * vec4(c, 1.0); mv.xy += position.xy * sc;
          vUv = uv; vH = position.y + 0.5; vD = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 lit; uniform vec3 shade; uniform vec3 fogCol; varying vec2 vUv; varying float vH; varying float vD;
        void main(){
          float a = texture2D(map, vUv).a; if (a < 0.01) discard;
          vec3 col = mix(shade, lit, smoothstep(0.15, 0.85, vH));
          col = mix(col, fogCol, smoothstep(350.0, 900.0, vD) * 0.7);
          gl_FragColor = vec4(col * 1.05, a * 0.92);
        }`,
    });
    this.noOutline(mat);
    const puffs: THREE.Matrix4[] = [];
    for (let c = 0; c < 20; c++) {
      const a = (c / 20) * Math.PI * 2 + rng() * 0.3, d = 140 + rng() * 420, y = 95 + rng() * 85;
      const cxw = Math.cos(a) * d, czw = Math.sin(a) * d, len = 40 + rng() * 60, n = 14 + Math.floor(rng() * 10);
      for (let k = 0; k < n; k++) {
        const u = (rng() - 0.5) * 2, s = 22 + rng() * 34 * (1 - Math.abs(u) * 0.5);
        puffs.push(new THREE.Matrix4().compose(new THREE.Vector3(cxw + Math.cos(a + Math.PI / 2) * u * len, y + (rng() - 0.3) * 10 * (1 - Math.abs(u)), czw + Math.sin(a + Math.PI / 2) * u * len + (rng() - 0.5) * 18), new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
      }
    }
    const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, puffs.length);
    puffs.forEach((m, i) => inst.setMatrixAt(i, m)); inst.instanceMatrix.needsUpdate = true; inst.frustumCulled = false; inst.renderOrder = -1;
    const group = new THREE.Group(); group.add(inst);
    this.cloudGroup = group; this.envGroup.add(group);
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
    const RING = this.arena * 2.2; // 스카이돔(this.arena*3.2) 안쪽
    const count = 16;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const rad = RING * (0.78 + Math.random() * 0.36);
      const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad;
      const cy = this.arena * (0.32 + Math.random() * 0.8); // 넓은 고도 분포 → 카메라 각도 무관 일부는 하늘에 보임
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
    this.envGroup.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      if (m.userData.sharedRes) { if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose(); return; } // 공유 리소스(인스턴스 프롭·그림자 대역)는 유지(다음 방문 시 재업로드 방지)
      m.geometry?.dispose(); const mm = m.material; if (Array.isArray(mm)) mm.forEach((x) => x.dispose()); else mm?.dispose();
    });
    for (const im of this.tileKeep) { im.geometry.dispose(); const mm = im.material; if (Array.isArray(mm)) mm.forEach((x) => x.dispose()); else mm.dispose(); im.dispose(); } // 타일로 나눈 원본 인스턴스(지오메트리 소유자)
    this.tileKeep = []; this.terrainTiles = [];
    this.envGroup.clear(); this.coverChunks = []; this.realmAnim = [];
    this.grWater = undefined; this.grWaterBase = undefined; this.grWaterUniforms = undefined; this.grWindUniforms = undefined; this.grSparkle = undefined; this.grMist = undefined; this.grMistSpeed = undefined; this.ambPts = undefined; this.ambVel = undefined; this.lavaUniforms = undefined; // 이전 개울/폭포/파티클/용암 참조 해제
    if (this.trial) { this.buildTrialEnvironment(); return; }
    // 대형 맵(오래 생존하기 · 테마0): Height Map 초원 / 스테이지 1~8: 테마별 StageField(1m 격자로 구운 고유 지형)
    const legacyGrass = this.themeIndex === 0 && this.realm;
    if (legacyGrass) { this.buildHeightmap(); this.stageField = null; }
    else { this.heightmap = null; this.stageField = new StageField(this.themeIndex, this.arena, this.arena * 2 + this.terrainMargin); }
    this.stageColliders = [];
    this.resetAutoColliders(); // 새 지형 → 자동 충돌체 처음부터
    this.prevGroundH = NaN; // 챕터 이동(새 지형) 직후엔 높이 연속성 기준 초기화 → 순간 낙하/착지 오판 방지
    this.scene.background = new THREE.Color(this.theme.fog);
    // 테마별 안개(near/far) — 늪·용암은 짙게, 사막·초원은 멀리까지
    const fogND: [number, number][] = [[66, 262], [155, 400], [95, 280], [60, 210], [50, 185], [75, 235], [85, 255], [120, 340]];
    const [fn, ff] = this.realm ? [150, 640] : (fogND[this.themeIndex] ?? [110, 300]);
    this.scene.fog = new THREE.Fog(this.realm ? REALM_FOG : this.theme.fog, fn, ff); // 대형 맵: 옅은 대기 원근(먼 산맥이 푸르게 바래 보이게)
    if (this.realm) this.scene.background = new THREE.Color(REALM_FOG);
    this.buildSky();
    // 테마별 고급 조명 프리셋 — 스테이지마다 distinct 무드(햇빛 색·방향·세기 / 하늘·지면 반사광 / 보강광 / 소프트 섀도우).
    // 전역 조명이지만 매 빌드에서 현재 테마값으로 완전히 덮어써 교차 영향 없음.
    type LP = { sun: number; si: number; pos: [number, number, number]; hs: number; hg: number; hi: number; am: number; ai: number; sr: number };
    const LPS: LP[] = [
      { sun: 0xfff0d4, si: 2.05, pos: [62, 92, 38], hs: 0xd2e4e6, hg: 0x5a6a3e, hi: 1.02, am: 0xb6c6c0, ai: 0.36, sr: 3.6 }, // 초원(고대 숲): 안개 사이로 드는 부드러운 햇살
      { sun: 0xfff0d0, si: 2.3, pos: [84, 86, 36], hs: 0xe8d8a4, hg: 0xb49660, hi: 1.00, am: 0xd8c8a0, ai: 0.40, sr: 2.4 }, // 사막: 강한 햇빛·마른 그림자
      { sun: 0xf2f7ff, si: 2.1, pos: [58, 96, 56], hs: 0xdaeeff, hg: 0xbcc8d2, hi: 1.25, am: 0xcfe0ee, ai: 0.62, sr: 3.6 }, // 설원: 차갑고 밝은 눈 반사
      { sun: 0xff8a4a, si: 1.5, pos: [46, 78, 62], hs: 0x3a1e16, hg: 0x180c08, hi: 0.70, am: 0x5a1e0c, ai: 0.55, sr: 3.0 }, // 용암: 어둡고 붉은 키라이트
      { sun: 0xc2d49a, si: 1.5, pos: [54, 92, 48], hs: 0x4e5e3e, hg: 0x242e1c, hi: 0.90, am: 0x2e3a26, ai: 0.50, sr: 3.4 }, // 늪지: 탁한 녹색 음산
      { sun: 0xaccbe6, si: 1.3, pos: [50, 90, 54], hs: 0x33496e, hg: 0x241d38, hi: 0.85, am: 0x22324a, ai: 0.60, sr: 3.6 }, // 수정 동굴: 어둡고 청록 발광
      { sun: 0xecc878, si: 1.8, pos: [68, 90, 50], hs: 0x6e5e3c, hg: 0x362a1e, hi: 1.00, am: 0x4a3e2a, ai: 0.42, sr: 3.2 }, // 고목 숲: 앰버 먼지빛
      { sun: 0xffe0b0, si: 2.1, pos: [80, 84, 40], hs: 0xd8b680, hg: 0x6e5436, hi: 1.00, am: 0xc0a070, ai: 0.42, sr: 2.6 }, // 황야: 뜨거운 아지랑이
    ];
    // 대형 맵: 황금빛 오후 — 낮은 해(긴 그림자) · 따뜻한 키라이트 · 푸른 하늘 반사광
    const lp = this.realm ? { sun: 0xffdcae, si: 2.55, pos: [90, 62, 40] as [number, number, number], hs: 0xb9d6ff, hg: 0x8a7a52, hi: 0.72, am: 0xd8c4a0, ai: 0.22, sr: 3.2 } : (LPS[this.themeIndex] ?? LPS[0]);
    this.sun.color.setHex(lp.sun); this.sun.intensity = lp.si;
    this.sun.position.set(lp.pos[0], lp.pos[1], lp.pos[2]); this.sun.target.position.set(0, 0, 0); this.sun.target.updateMatrixWorld();
    this.sun.shadow.radius = lp.sr;
    this.hemi.color.setHex(lp.hs); this.hemi.groundColor.setHex(lp.hg); this.hemi.intensity = lp.hi;
    this.ambient.color.setHex(lp.am); this.ambient.intensity = lp.ai;
    // 지형 (넓게)
    const SIZE = this.arena * 2 + this.terrainMargin;
    const SEG = this.realm ? 380 : 240; // 대형 맵: 플레이 구역 정점 간격(≈1.7m) 유지
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, this.terrainHeight(pos.getX(i), -pos.getY(i)));
    geo.computeVertexNormals();
    // 베이크드 AO용 주변 높이: 방금 계산한 정점 높이 격자를 쌍선형 보간(정점당 terrainHeight 4회 추가 호출 → 0회).
    // 테마 지형 공식(fbm 다중 옥타브)이 무거워 맵 로딩 시간의 상당 부분을 차지하던 부분.
    const STEP = SIZE / SEG, HALF = SIZE / 2;
    const gridH = (x: number, z: number): number => {
      const fx = (x + HALF) / STEP, fz = (z + HALF) / STEP;
      if (fx < 0 || fz < 0 || fx >= SEG || fz >= SEG) return this.terrainHeight(x, z);
      const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, r = SEG + 1, k = iz * r + ix;
      const h00 = pos.getZ(k), h10 = pos.getZ(k + 1), h01 = pos.getZ(k + r), h11 = pos.getZ(k + r + 1);
      return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
    };
    const colors = new Float32Array(pos.count * 3);
    if (legacyGrass) {
      // 초원: 밝고 화려한 높이대별 풀색 + 경사 노출암 + 흙길/개울 둑 (Low Poly, 경사는 노멀로 판정)
      const nrm = geo.attributes.normal;
      const deepGrass = new THREE.Color(0x4c8a55); // 계곡 깊은 초록(차분·서늘한 톤)
      const meadow = new THREE.Color(0x82b25c);    // 저지대 초원(네온 → 자연 채도)
      const highland = new THREE.Color(0xbcc06a);  // 고지대 올리브·연두
      const peak = new THREE.Color(0xdcd49a);      // 정상/외곽 따뜻한 밀빛 풀
      const rock = new THREE.Color(0x978a79);      // 급경사 노출 바위/흙
      const dirt = new THREE.Color(0xad7d47);      // 흙길
      const sand = new THREE.Color(0xd8c489);      // 개울 둑 모래
      const warmTint = new THREE.Color(0xb4a257);  // 건조한 올리브(따뜻한 넓은 패치)
      const coolTint = new THREE.Color(0x3f9068);  // 촉촉한 청록(서늘한 넓은 패치)
      const c = new THREE.Color(), dirtTmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = -pos.getY(i), y = pos.getZ(i);
        // 높이대 그라데이션: 계곡 → 초원 → 고지대 → 정상
        const hN = THREE.MathUtils.clamp((y + 6) / 30, 0, 1);
        if (hN < 0.35) c.copy(deepGrass).lerp(meadow, hN / 0.35);
        else if (hN < 0.7) c.copy(meadow).lerp(highland, (hN - 0.35) / 0.35);
        else c.copy(highland).lerp(peak, (hN - 0.7) / 0.3);
        // 경사 노출암: 가파를수록 바위/흙색 (노멀 z = 평평함, 1-z = 경사)
        const slope = THREE.MathUtils.clamp(1 - nrm.getZ(i), 0, 1);
        c.lerp(rock, this.smoothstep(0.16, 0.5, slope));
        // 위치 기반 흙 패치 — 평지에 간헐적 흙빛을 섞어 단조로운 녹색 방지
        const patch = this.fbm(x * 0.03 + 50, z * 0.03 + 20, 2);
        c.lerp(dirt, this.smoothstep(0.6, 0.82, patch) * (1 - slope) * 0.45);
        // 대규모 바이옴 변주(저주파·수십 m 스케일) — 넓은 구역을 건조한 올리브↔촉촉한 청록으로 갈라 '전체가 같은 초록' 단조로움 해소
        const warmth = this.fbm(x * 0.012 + 11, z * 0.012 - 7, 3);
        if (warmth > 0.5) c.lerp(warmTint, this.smoothstep(0.5, 0.86, warmth) * 0.24 * (1 - slope));
        else c.lerp(coolTint, this.smoothstep(0.5, 0.18, warmth) * 0.18 * (1 - slope));
        // 미세 색 변주(면 단조로움 방지)
        c.multiplyScalar(0.95 + this.valueNoise(x * 0.35, z * 0.35) * 0.1);
        // 과채도(네온 녹색) 완화 — 휘도 쪽으로 소량 수렴(할당 없이 in-place)
        const lum = c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
        c.r += (lum - c.r) * 0.09; c.g += (lum - c.g) * 0.09; c.b += (lum - c.b) * 0.09;
        // 흙길: 폭을 노이즈로 변조(직선·일정폭 탈피) + 톱니형 경계로 잔디와 자연 연결
        const pd = this.grPathDist(x, z);
        const pw = 2.4 + (this.valueNoise(x * 0.11 + 7, z * 0.11 - 4) - 0.5) * 2.6; // 중심 흙폭 1.1~3.7 변동
        const edge = pw + 2.3;
        if (pd < edge) {
          const e = this.smoothstep(edge, pw * 0.6, pd);
          const ragged = Math.min(0.95, e * (0.55 + 0.6 * this.valueNoise(x * 0.5 + 9, z * 0.5 - 4))); // 가장자리 톱니
          const dv = 0.82 + this.valueNoise(x * 0.3, z * 0.3) * 0.34;  // 흙 밝기 디테일
          dirtTmp.copy(dirt).multiplyScalar(dv);
          c.lerp(dirtTmp, ragged);
        }
        // 개울 둑(모래)
        const sd = this.grStreamDist(x, z);
        if (sd < 9) c.lerp(sand, this.smoothstep(9, 3.0, sd) * 0.8);
        if (this.realm) { // 대형 맵: 호숫가 모래톱 + 호수 바닥 진흙, 고성 마당 흙
          const dl = Math.hypot(x - RL_LAKE.x, z - RL_LAKE.z);
          if (dl < RL_LAKE.r + 10) c.lerp(dl < RL_LAKE.r - 3 ? dirt : sand, this.smoothstep(RL_LAKE.r + 10, RL_LAKE.r, dl) * 0.85);
          const dc = Math.hypot(x - RL_CASTLE.x, z - RL_CASTLE.z);
          if (dc < RL_CASTLE.r + 4) c.lerp(dirt, this.smoothstep(RL_CASTLE.r + 4, RL_CASTLE.r - 6, dc) * 0.55 * (0.6 + 0.4 * this.valueNoise(x * 0.2, z * 0.2)));
        }
        // 베이크드 AO — 주변보다 낮은 골/주름을 어둡게(오목부 음영) → 자연광 입체감
        const hn = (gridH(x + 2.2, z) + gridH(x - 2.2, z) + gridH(x, z + 2.2) + gridH(x, z - 2.2)) * 0.25;
        c.multiplyScalar(1 - THREE.MathUtils.clamp((hn - y) * 0.10, 0, 0.26));
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      }
    } else {
      // 스테이지 2~8: 테마별 고유 팔레트(사구 마루/미끄럼면, 눈·빙판, 현무암+발광 균열, 늪 진흙·이끼, 수정 광맥, 부엽토, 붉은 지층) + 베이크드 AO
      const nrm = geo.attributes.normal, field = this.stageField!;
      const c = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = -pos.getY(i), y = pos.getZ(i);
        const slope = THREE.MathUtils.clamp(1 - nrm.getZ(i), 0, 1);
        const hn = (gridH(x + 2.2, z) + gridH(x - 2.2, z) + gridH(x, z + 2.2) + gridH(x, z - 2.2)) * 0.25;
        field.color(x, z, y, slope, (hn - y) * 0.09, c);
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      }
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    let terrainMat: THREE.MeshStandardMaterial;
    if (this.themeIndex === 0) {
      // 초원(스테이지 1·대형 맵 공통): 스무스 셰이딩 + 알베도/노멀/러프니스 PBR 세트. Vertex Color=매크로 색, 텍스처=마이크로 디테일·미세 입체
      const set = this.makeGrasslandTextureSet();
      terrainMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, flatShading: false, metalness: 0, roughness: 1, map: set.map, normalMap: set.normal, roughnessMap: set.rough });
      terrainMat.normalScale.set(0.7, 0.7);
    } else {
      // 스무스 셰이딩 + 테마 디테일 노멀(사구 물결/눈결/균열/이끼/결정면/낙엽/점토) — 색은 버텍스 팔레트가 담당
      const t = this.themeIndex, aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      terrainMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: t === 2 ? 0.72 : 0.96, metalness: 0, flatShading: false, vertexColors: true, normalMap: makeDetailNormal(t, this.arena / 2.6, aniso) });
      terrainMat.normalScale.set(0.85, 0.85);
      if (t === 3 || t === 5) applyGroundGlow(terrainMat, t); // 용암 균열·수정 광맥 발광(픽셀 셰이더 — 정점 해상도와 무관하게 선명)
    }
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
    // 맵 끝 벽 없음 — 스테이지 1~8은 지형이 맵 끝에서 숲 언덕·설산·절벽·동굴 벽 등 자연 경계로 솟고,
    // 대형 맵은 산자락이 경계(이동 제한은 코드로 처리) → 지평선 원경이 끊기지 않음
    // 프롭/장식 — 별도 그룹(propGroup)에 담아 CC0 3D 에셋 로드 시 교체
    this.propGroup = new THREE.Group(); this.envGroup.add(this.propGroup);
    if (legacyGrass) {
      // 초원: Height Map 지형(= 폴백 GLB 미사용) + 개울 메시 + InstancedMesh 프롭
      this.colliders = [];
      this.envStandardize(this.envGroup); // 지형/벽 리얼 PBR(먼저) — 물/다리/랜드마크는 이후에 만들어 광택·발광 유지
      this.buildGrasslandStream();        // 개울(물결·반짝임) + 나무다리
      this.buildGrasslandLandmarks();     // 유적·정령석·폭포·제단·빛나는 식물
      if (this.realm) this.buildRealm();  // 오래 생존하기 대형 맵: 왕국 광장·고성·호수·수정 성소·산맥·떠 있는 섬
      this.envJob(this.buildGrasslandScatter());  // 나무/바위/꽃/풀/버섯 InstancedMesh(비동기 로드)
      this.envJob(this.buildGrasslandGroundCover()); // 고급 잔디 + 물가 식생 + 들꽃(클럼프 밀도·LOD·색/크기 변화)
      this.envJob(this.buildGrasslandHeroProps()); // 업로드한 고디테일 GLB 랜드마크(유적/분수대/마차/큰나무 등, 텍스처 보존)
    } else {
      // 도형 폴백 프롭(600여 개 × 고유 지오메트리/재질)을 먼저 만들었다가 곧바로 GLB로 갈아끼우던 낭비 제거 —
      // GLB 에셋(작고 캐시됨)이 준비되면 바로 배치하고, 로드에 실패했을 때만 폴백(ensureEnvModels).
      this.colliders = [];
      this.envStandardize(this.envGroup); // 환경(지형)은 리얼 PBR(툰X) — 랜드마크는 이후에 만들어 셰이더·발광 유지
      // 스테이지 랜드마크(절차적 고퀄 지형물 + 용암/늪/빙판/모래폭풍 셰이더) — 즉시 배치, 충돌체는 stageColliders로 보존
      buildStageWorld({
        theme: this.themeIndex, arena: this.arena, size: this.arena * 2 + this.terrainMargin,
        group: this.envGroup, colliders: this.stageColliders, anim: this.realmAnim, field: this.stageField!,
        aniso: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
        focus: { player: this.player.position, camera: this.camera.position }, // 라이브 참조(수관 시선 뚫기)
      });
      this.colliders.push(...this.stageColliders);
      // GLB 프롭 로드(→ spawnProps(true)가 colliders 재구성) 완료 후 히어로 배치 → 충돌체 리셋 경쟁 방지
      const th = this.themeIndex;
      this.envJob(this.ensureEnvModels().then(() => { if (this.destroyed || this.themeIndex !== th) return; return this.buildThemeHeroProps(); }));
      // 지형 GLB는 모두 같은 메시의 색만 바뀐 것(모양 동일)이라 미사용 → 테마별 고유 절차적 지형 유지
      this.envJob(this.ensureGroundCover()); // 테마별 초밀도 지면 커버(InstancedMesh)
    }
    this.buildThemeParticles(); // 테마별 환경 파티클(초원 포함 전 테마)
    this.tileEnvironment(this.envGroup); // 맵 전체 병합 메시·대량 인스턴스 → 칸별 컬링
    this.autoCollidePass(8);    // 랜드마크 자동 충돌체 — 프레임당 8ms씩 이어서(포털 이동 순간 멈춤 최소화, 시작 지점은 항상 비어 있음). 늦게 붙는 GLB 프롭은 1초마다 추가 스캔
    this.warmEnvironment();     // 환경 셰이더 예열(첫 등장 멈춤 방지)
  }
  // 주간 도전 「시련의 원형투기장」 — 지형·건축·하늘·조명·IBL 을 trialWorld 가 만들고, 여기선 전역 조명/안개/그림자 범위와
  // 엔진 공용 후처리(칸별 컬링 · 자동 충돌체 · 셰이더 예열)만 맡는다
  private buildTrialEnvironment() {
    this.heightmap = null; this.stageField = null;
    this.stageColliders = []; this.resetAutoColliders(); this.prevGroundH = NaN;
    const P = TRIAL_PRESET;
    this.scene.fog = new THREE.Fog(P.fog, P.fogNear, P.fogFar); this.scene.background = new THREE.Color(P.fog);
    this.sun.color.setHex(P.sun); this.sun.intensity = P.si; this.sun.shadow.radius = P.sr;
    // 낮은 석양빛 → 긴 그림자. 해를 멀리(170m) 두고 그림자 깊이를 넉넉히 — 해 쪽 관중석·석상의 그림자도 잘리지 않게
    const sc = this.sun.shadow.camera; sc.left = -78; sc.right = 78; sc.top = 78; sc.bottom = -78; sc.near = 1; sc.far = 430; sc.updateProjectionMatrix();
    this.sun.position.copy(TRIAL_SUN_DIR).multiplyScalar(170); this.sun.target.position.set(0, 0, 0); this.sun.target.updateMatrixWorld();
    this.hemi.color.setHex(P.hs); this.hemi.groundColor.setHex(P.hg); this.hemi.intensity = P.hi;
    this.ambient.color.setHex(P.am); this.ambient.intensity = P.ai;
    this.colliders = [];
    const built = buildTrialWorld({
      group: this.envGroup, colliders: this.stageColliders, anim: this.realmAnim, renderer: this.renderer,
      aniso: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
      focus: { player: this.player.position, camera: this.camera.position },
    });
    this.colliders.push(...this.stageColliders);
    this.terrainMesh = built.ground;
    this.disposeEnvMap();
    if (built.envRT) { this.envRT = built.envRT; this.scene.environment = built.envRT.texture; this.scene.environmentIntensity = P.envI; }
    this.propGroup = new THREE.Group(); this.envGroup.add(this.propGroup);
    this.tileEnvironment(this.envGroup);
    this.autoCollidePass(8);
    this.warmEnvironment();
  }
  // 초원 개울 — 중심선을 따라 리본 메시(수면은 지형 등고선을 따름). 물결 애니메이션 + 반짝임(물방울 빛) + 나무다리.
  private buildGrasslandStream() {
    const half = 3.8;              // 물폭 절반
    const z0 = -this.arena, z1 = this.arena, steps = 120;
    const positions: number[] = [];
    const shore: number[] = [];   // 0=중앙(깊음) ~ 1=둑(얕음)
    const indices: number[] = [];
    for (let s = 0; s <= steps; s++) {
      const z = z0 + (z1 - z0) * (s / steps);
      const cx = this.grStreamX(z);
      const y = this.grWaterY(z); // 지형 등고선을 따르는 수면(붕 뜸 방지)
      positions.push(cx - half, y, z); shore.push(1); // 왼쪽 둑(얕음)
      positions.push(cx, y, z);        shore.push(0); // 중앙(깊음)
      positions.push(cx + half, y, z); shore.push(1); // 오른쪽 둑(얕음)
    }
    for (let s = 0; s < steps; s++) {
      const a = s * 3, b = (s + 1) * 3;
      indices.push(a, b, a + 1, a + 1, b, b + 1);         // 왼쪽 쿼드
      indices.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2); // 오른쪽 쿼드
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute("aShore", new THREE.Float32BufferAttribute(shore, 1));
    g.setIndex(indices); g.computeVertexNormals();
    // 맑고 광택 있는 물 — GPU 파동/노멀 흔들림 + 얕음(둑)·깊음(중앙) 색·투명도 차이(onBeforeCompile)
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 1.0, roughness: 0.1, metalness: 0.2, emissive: 0x12405a, emissiveIntensity: 0.18, side: THREE.DoubleSide });
    mat.depthWrite = false; // 투명 — 얕은 물 아래 바닥이 비침
    this.noOutline(mat);
    const uniforms = { uTime: { value: 0 } };
    this.grWaterUniforms = uniforms;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.vertexShader = "uniform float uTime;\nattribute float aShore;\nvarying float vShore;\n" + shader.vertexShader
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vShore = aShore;
          float t = uTime;
          transformed.y += sin(transformed.z * 0.28 + t * 1.5) * 0.06 + sin(transformed.x * 0.5 + transformed.z * 0.2 + t * 2.4) * 0.035; // 약한 파동(흐름 방향 이동)`)
        .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
          float dzz = cos(position.z * 0.28 + uTime * 1.5) * 0.0168 + cos(position.x * 0.5 + position.z * 0.2 + uTime * 2.4) * 0.007;
          float dxx = cos(position.x * 0.5 + position.z * 0.2 + uTime * 2.4) * 0.0175;
          objectNormal = normalize(vec3(-dxx, 1.0, -dzz)); // 파동 기울기로 노멀 흔들기 → 반짝임 이동`);
      shader.fragmentShader = "varying float vShore;\n" + shader.fragmentShader
        .replace("#include <color_fragment>", `#include <color_fragment>
          vec3 deepCol = vec3(0.07, 0.30, 0.50);    // 깊은 물(진한 청색)
          vec3 shallowCol = vec3(0.40, 0.80, 0.86); // 얕은 물(맑은 청록)
          diffuseColor.rgb *= mix(deepCol, shallowCol, vShore);
          diffuseColor.a *= mix(0.88, 0.5, vShore);  // 중앙 불투명 / 가장자리 투명`);
    };
    mat.customProgramCacheKey = () => "grwater"; // 커스텀 물 셰이더 프로그램 공유 방지
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; this.envGroup.add(mesh);
    this.grWater = mesh;
    // 수면 반짝임(물방울/윤슬) — 작은 발광 점들(블룸으로 반짝). 시드로 고정 배치.
    const rng = this.makeRng(0x9a73c1d5);
    const sp: number[] = [];
    for (let i = 0; i < 520; i++) {
      const z = z0 + rng() * (z1 - z0);
      const x = this.grStreamX(z) + (rng() - 0.5) * 2 * half * 0.9;
      if (Math.hypot(x, z) > this.arena - 3) continue;
      sp.push(x, this.grWaterY(z) + 0.06, z);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    const sm = new THREE.PointsMaterial({ color: 0xdff6ff, size: 0.32, sizeAttenuation: true, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.noOutline(sm);
    const pts = new THREE.Points(sg, sm); pts.frustumCulled = false; this.envGroup.add(pts);
    this.grSparkle = pts;
    this.buildGrasslandBridge(); // 개울을 가로지르는 나무다리(건널 수 있게 충돌 포함)
  }
  // 개울 물결(잔잔한 상하 파동) + 반짝임 명멸 — 매 프레임 갱신
  private updateGrasslandWater(dt: number) {
    this.waterT += dt;
    if (this.grWaterUniforms) this.grWaterUniforms.uTime.value = this.waterT; // 물 파동/반짝임은 GPU 셰이더에서 처리(CPU 정점 루프 제거)
    if (this.grWindUniforms) this.grWindUniforms.uTime.value = this.waterT;   // 잔디 바람(GPU) 시간 갱신
    if (this.grSparkle) (this.grSparkle.material as THREE.PointsMaterial).opacity = 0.35 + (Math.sin(this.waterT * 3.1) * 0.5 + 0.5) * 0.4;
    // 폭포 물방울 파티클 — 위로 피어오르다 꼭대기에서 바닥으로 재순환
    const mist = this.grMist, sp = this.grMistSpeed;
    if (mist && sp) {
      const pos = mist.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + sp[i] * dt;
        if (y > this.grMistY0 + this.grMistH) y = this.grMistY0;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
  }
  // 개울을 가로지르는 작은 나무다리 — 흙길이 개울과 만나는 지점에 배치. 데크 위를 걸을 수 있도록 climb 충돌체 등록.
  private buildGrasslandBridge() {
    // 흙길(E-W)과 개울(N-S)이 교차하는 지점 탐색
    let bx = 0, best = 1e9;
    for (let x = -120; x <= 130; x += 1) { const z = this.grPathZ(x); const d = Math.abs(this.grStreamX(z) - x); if (d < best) { best = d; bx = x; } }
    const bz = this.grPathZ(bx);
    const cx = this.grStreamX(bz), cz = bz;             // 다리 중심(개울 중심선 위)
    // 흙길 접선 방향(다리 길이축)
    let dx = 2, dz = this.grPathZ(bx + 1) - this.grPathZ(bx - 1);
    const dl = Math.hypot(dx, dz); dx /= dl; dz /= dl;
    const span = 24, hw = span / 2;                     // 양쪽 둑까지 넉넉히
    const endLx = cx - dx * hw, endLz = cz - dz * hw, endRx = cx + dx * hw, endRz = cz + dz * hw;
    // 양쪽 둑 높이에 각각 맞춰 다리를 기울인다(한쪽 둑이 낮아도 끝이 공중에 뜨지 않게)
    const yL = this.terrainHeight(endLx, endLz) + 0.25, yR = this.terrainHeight(endRx, endRz) + 0.25;
    const deckY = (yL + yR) / 2, tilt = Math.atan2(yR - yL, span);
    const deckAt = (off: number) => deckY + (yR - yL) * (off / span); // 길이축 위치별 데크 높이
    const yaw = Math.atan2(-dz, dx);                    // local +X 를 흙길 방향으로
    const group = new THREE.Group(); group.position.set(cx, deckY, cz); group.rotation.set(0, yaw, tilt);
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.85, metalness: 0, flatShading: true });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9, metalness: 0, flatShading: true });
    this.noOutline(wood); this.noOutline(darkWood);
    // 널빤지 데크
    const planks = 13, pw = span / planks;
    for (let i = 0; i < planks; i++) {
      const pl = new THREE.Mesh(new THREE.BoxGeometry(pw * 0.9, 0.16, 4.2), i % 2 ? darkWood : wood);
      pl.position.set(-hw + pw * (i + 0.5), 0, 0); pl.castShadow = true; pl.receiveShadow = true; group.add(pl);
    }
    // 세로 보강목 2개
    for (const zz of [-1.7, 1.7]) { const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 0.2, 0.3), darkWood); beam.position.set(0, -0.12, zz); beam.castShadow = true; group.add(beam); }
    // 난간(기둥 + 가로대)
    for (const zz of [-2.0, 2.0]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(span, 0.14, 0.14), wood); rail.position.set(0, 0.95, zz); rail.castShadow = true; group.add(rail);
      for (let i = 0; i <= 5; i++) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.1, 0.2), wood); post.position.set(-hw + (span / 5) * i, 0.5, zz); post.castShadow = true; group.add(post); }
    }
    this.envGroup.add(group);
    // 교각: 데크 밑에서 개울 바닥까지 내려오는 받침 기둥(다리가 떠 보이지 않게)
    const px = -dz, pz = dx; // 다리 폭 방향(로컬 Z)
    for (const f of [-0.92, -0.55, -0.2, 0.2, 0.55, 0.92]) for (const sd of [-1.7, 1.7]) {
      const off = f * hw, x = cx + dx * off + px * sd, z = cz + dz * off + pz * sd, top = deckAt(off) - 0.15, bot = this.terrainHeight(x, z) - 0.6;
      if (top - bot < 0.2) continue;
      const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, top - bot, 8), darkWood); pile.position.set(x, (top + bot) / 2, z); pile.castShadow = true; this.envGroup.add(pile);
    }
    // 데크 위를 걸을 수 있도록 climb 충돌체를 길이축을 따라 연속 배치(기울기에 맞춘 높이)
    for (let off = -hw + 2; off <= hw - 2; off += 2) {
      this.colliders.push({ x: cx + dx * off, z: cz + dz * off, r: 2.6, top: deckAt(off), climb: true });
    }
  }

  // 정령의 숲 랜드마크 — 고대 석조 유적 / 마법의 제단(보스 공간) / 작은 폭포 / 푸른 정령석 / 빛나는 식물.
  // 기존 지형·개울은 삭제·교체하지 않고 그 위에 추가. 큰 오브젝트는 충돌체 등록, 전투/이동 공간은 비움.
  private buildGrasslandLandmarks() {
    const rng = this.makeRng(0x1a2d3e4f);
    const TAU = Math.PI * 2;
    const stone = new THREE.MeshStandardMaterial({ color: 0x9a968e, roughness: 0.95, metalness: 0, flatShading: true });
    const darkStone = new THREE.MeshStandardMaterial({ color: 0x6f6b63, roughness: 0.95, metalness: 0, flatShading: true });
    const crystalMat = new THREE.MeshStandardMaterial({ color: 0x7fd3ff, emissive: 0x2f8fe0, emissiveIntensity: 1.7, roughness: 0.25, metalness: 0.2, flatShading: true });
    const runeMat = new THREE.MeshStandardMaterial({ color: 0x5fe6d8, emissive: 0x27c8b6, emissiveIntensity: 1.5, roughness: 0.5, metalness: 0, transparent: true, opacity: 0.9 });
    const glowMat = new THREE.MeshStandardMaterial({ color: 0x9ff0e0, emissive: 0x3fe0c0, emissiveIntensity: 1.6, roughness: 0.4, flatShading: true });
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x3f7d45, roughness: 0.9, flatShading: true });
    for (const mm of [stone, darkStone, crystalMat, runeMat, glowMat, stemMat]) this.noOutline(mm);

    // 반복 프리미티브는 geometry 1개를 공유(재사용)하고 변환만 모아 InstancedMesh로 생성(각 1 draw call)
    const IDQ = new THREE.Quaternion();
    const glowStemGeo = new THREE.CylinderGeometry(0.03, 0.05, 1, 5); // 유닛 높이 → scale.y로 길이 조절
    const glowBulbGeo = new THREE.IcosahedronGeometry(1, 0);
    const glowStemM: THREE.Matrix4[] = [];
    const glowBulbM: THREE.Matrix4[] = [];

    // 빛나는 식물(약한 발광) 무리 — 변환만 수집(끝에서 InstancedMesh로 묶음)
    const addGlowPlants = (cx: number, cz: number, count: number, rad: number) => {
      for (let i = 0; i < count; i++) {
        const ang = rng() * TAU, rr = rng() * rad;
        const x = cx + Math.cos(ang) * rr, z = cz + Math.sin(ang) * rr;
        if (this.inWater(x, z)) continue;
        const gy = this.terrainHeight(x, z), sh = 0.4 + rng() * 0.5, br = 0.12 + rng() * 0.08;
        glowStemM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, gy + sh / 2, z), IDQ, new THREE.Vector3(1, sh, 1)));
        glowBulbM.push(new THREE.Matrix4().compose(new THREE.Vector3(x, gy + sh, z), IDQ, new THREE.Vector3(br, br, br)));
      }
    };
    // (삭제됨) 절차적 고대 석조 유적 + 푸른 정령석 — 업로드한 GLB(유적/비석)로 대체.

    // ---------- 마법의 제단 (최종 보스 전투 공간: 중앙 개방) ----------
    {
      const { x: ax, z: az } = GR_ALTAR, gy = this.terrainHeight(ax, az);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(5, 40), runeMat); disc.rotation.x = -Math.PI / 2; disc.position.set(ax, gy + 0.06, az); this.envGroup.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.18, 8, 44), crystalMat); ring.rotation.x = -Math.PI / 2; ring.position.set(ax, gy + 0.12, az); this.envGroup.add(ring);
      const pil = 8, octGeo = new THREE.OctahedronGeometry(0.5, 0); // 결정 공유 geometry
      for (let i = 0; i < pil; i++) {
        const ang = (i / pil) * TAU, px = ax + Math.cos(ang) * 9, pz = az + Math.sin(ang) * 9, pgy = this.terrainHeight(px, pz), h = 3.2 + rng() * 0.8;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, h, 6), stone); col.position.set(px, pgy + h / 2, pz); col.castShadow = true; this.envGroup.add(col);
        const crys = new THREE.Mesh(octGeo, crystalMat); crys.position.set(px, pgy + h + 0.5, pz); this.envGroup.add(crys); // 발광 결정: 블룸으로 표현 → 그림자 생략
        this.colliders.push({ x: px, z: pz, r: 0.7, top: pgy + h, climb: false });
      }
      addGlowPlants(ax, az, 6, 11);
    }

    // ---------- 작은 폭포 (개울과 연결 + 물방울 파티클) ----------
    {
      const zf = -40, sx = this.grStreamX(zf), side = -1, waterY = this.grWaterY(zf);
      const rockX = sx + side * 5, rockZ = zf, rbY = this.grBaseHeight(rockX, rockZ);
      const rock = this.realm // 대형 맵: 고해상도 절리 바위(화강암 + 이끼)
        ? new THREE.Mesh(this.hqRockGeo(5), this.getHqKit().rock)
        : new THREE.Mesh(new THREE.DodecahedronGeometry(3, 0), darkStone);
      if (this.realm) { rock.position.set(rockX, rbY - 0.4, rockZ); rock.scale.set(6.6, 5.4, 6.6); }
      else { rock.position.set(rockX, rbY + 0.8, rockZ); rock.scale.set(1.7, 1.4, 1.7); }
      rock.rotation.y = rng() * TAU; rock.castShadow = true; rock.receiveShadow = true; this.envGroup.add(rock);
      { // 폭포 바위 — 실측 크기로(대형 맵은 6.6배 고해상도 바위라 고정 반경 2.6이면 대부분 뚫렸음)
        rock.updateMatrixWorld(true); const rb = new THREE.Box3().setFromObject(rock);
        this.colliders.push({ x: rockX, z: rockZ, r: Math.max(rb.max.x - rockX, rockX - rb.min.x, rb.max.z - rockZ, rockZ - rb.min.z) * 0.86, top: rb.max.y - 0.15, climb: true });
      }
      const topY = rbY + (this.realm ? 3.4 : 3.6), fallX = sx + side * (this.realm ? 1.4 : 2.2), fallH = topY - waterY; // 대형 맵: 고퀄 바위 가장자리(곡면) 높이에 맞춤
      const wfMat = new THREE.MeshStandardMaterial({ color: 0xafe6ff, transparent: true, opacity: 0.6, roughness: 0.1, metalness: 0.1, emissive: 0x2a6f8f, emissiveIntensity: 0.3, side: THREE.DoubleSide });
      this.noOutline(wfMat);
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(3, fallH), wfMat); fall.rotation.y = Math.PI / 2; fall.position.set(fallX, (topY + waterY) / 2, zf); this.envGroup.add(fall);
      if (!this.realm) { const lip = new THREE.Mesh(new THREE.CircleGeometry(1.8, 16), wfMat); lip.rotation.x = -Math.PI / 2; lip.position.set(fallX, topY, zf); this.envGroup.add(lip); } // 대형 맵: 곡면 바위 위에 뜨는 원판 대신 물줄기만
      const mc = 150, mp: number[] = [], spd: number[] = [];
      for (let i = 0; i < mc; i++) { const a = rng() * TAU, rr = rng() * 2.4; mp.push(fallX + Math.cos(a) * rr, waterY + rng() * 2.4, zf + Math.sin(a) * rr); spd.push(0.5 + rng() * 1.4); }
      const mg = new THREE.BufferGeometry(); mg.setAttribute("position", new THREE.Float32BufferAttribute(mp, 3));
      const mm = new THREE.PointsMaterial({ color: 0xeafbff, size: 0.28, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }); this.noOutline(mm);
      const mist = new THREE.Points(mg, mm); mist.frustumCulled = false; this.envGroup.add(mist);
      this.grMist = mist; this.grMistSpeed = Float32Array.from(spd); this.grMistY0 = waterY; this.grMistH = 2.4;
      addGlowPlants(rockX, rockZ, 5, 3);
    }

    // ---------- 수집한 반복 프리미티브(빛나는 식물) → InstancedMesh(각 1 draw call, geometry 공유) ----------
    const buildInst = (geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], shadow: boolean) => {
      if (!mats.length) { geo.dispose(); return; }
      const inst = new THREE.InstancedMesh(geo, mat, mats.length);
      for (let i = 0; i < mats.length; i++) inst.setMatrixAt(i, mats[i]);
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = shadow; inst.receiveShadow = false; inst.frustumCulled = false;
      this.envGroup.add(inst);
    };
    buildInst(glowStemGeo, stemMat, glowStemM, false);
    buildInst(glowBulbGeo, glowMat, glowBulbM, false);         // 약한 발광 구슬
  }

  // ======================= 「태초의 왕국」(오래 생존하기 전용 대형 맵) =======================
  // 성능 원칙: 정적 구조물은 '재질 종류별로 1개 지오메트리'로 병합(성 전체가 draw call 몇 회), 정점색으로 색을 굽는다.
  // 움직이는 것(떠 있는 수정·섬·불꽃·수면)만 별도 메시/InstancedMesh 로 두고 realmAnim 에서 갱신.
  private realmAnim: ((t: number, dt: number) => void)[] = [];
  private buildRealm() {
    const rng = this.makeRng(0x6e41a5c3), TAU = Math.PI * 2, g = (x: number, z: number) => this.terrainHeight(x, z);
    const groups = new Map<string, THREE.BufferGeometry[]>(); const C = new THREE.Color();
    // 파트 추가: 변환 적용 → 비인덱스화 → uv 제거 → 정점색(밝기 지터) — 같은 키끼리 나중에 병합
    const add = (key: string, geo: THREE.BufferGeometry, m: THREE.Matrix4, color: number, jitter = 0.12) => {
      geo.applyMatrix4(m);
      const ng = geo.index ? geo.toNonIndexed() : geo; if (ng !== geo) geo.dispose();
      ng.deleteAttribute("uv");
      const n = ng.attributes.position.count, arr = new Float32Array(n * 3), k = 1 - jitter + rng() * jitter * 2; C.setHex(color).multiplyScalar(k);
      for (let i = 0; i < n; i++) { arr[i * 3] = C.r; arr[i * 3 + 1] = C.g; arr[i * 3 + 2] = C.b; }
      ng.setAttribute("color", new THREE.BufferAttribute(arr, 3));
      let list = groups.get(key); if (!list) { list = []; groups.set(key, list); } list.push(ng);
    };
    const M = (x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) =>
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(sx, sy, sz));
    const box = () => new THREE.BoxGeometry(1, 1, 1);
    const col = (x: number, z: number, r: number, top: number) => this.colliders.push({ x, z, r, top, climb: false });
    const STONE = [0x9b958a, 0x8c867b, 0xa8a196, 0x7f796f], stoneC = () => STONE[Math.floor(rng() * STONE.length)];

    // ─────────── 1) 중앙 왕국 광장(시작 지점) ───────────
    const py = g(0, 0) + 0.06;
    {
      const floorTex = this.makeFlagstoneTexture();
      const fm = new THREE.MeshStandardMaterial({ map: floorTex.map, normalMap: floorTex.normal, roughness: 0.88, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      fm.normalScale.set(0.9, 0.9); this.noOutline(fm);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(RL_PLAZA_R, 72), fm); floor.rotation.x = -Math.PI / 2; floor.position.set(0, py, 0); floor.receiveShadow = true; this.envGroup.add(floor);
      add("carved", new THREE.TorusGeometry(RL_PLAZA_R, 0.55, 12, 128), M(0, py + 0.05, 0, 0, 1, 1, 0.6, Math.PI / 2), 0xb3ab9c, 0.04); // 경계석
      // 바닥 룬 문장(발광) — 이중 원 + 8방 광선
      add("glow", new THREE.RingGeometry(5.4, 5.9, 64), M(0, py + 0.04, 0, 0, 1, 1, 1, -Math.PI / 2), 0x48e6ff, 0);
      add("glow", new THREE.RingGeometry(8.6, 8.85, 64), M(0, py + 0.04, 0, 0, 1, 1, 1, -Math.PI / 2), 0x48e6ff, 0);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; add("glow", new THREE.PlaneGeometry(0.22, 2.6), M(Math.cos(a) * 7.2, py + 0.045, Math.sin(a) * 7.2, -a + Math.PI / 2, 1, 1, 1, -Math.PI / 2), 0x48e6ff, 0); }
      // 오벨리스크 8개(위에 떠 있는 수정은 애니메이션)
      const crysPos: THREE.Vector3[] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + TAU / 16, x = Math.cos(a) * 18, z = Math.sin(a) * 18, b = g(x, z);
        add("carved", new THREE.CylinderGeometry(1.25, 1.5, 0.9, 4), M(x, b + 0.45, z, Math.PI / 4), 0x8a8478);
        add("carved", new THREE.CylinderGeometry(0.5, 0.85, 7.2, 4), M(x, b + 4.5, z, Math.PI / 4), stoneC());
        add("carved", new THREE.ConeGeometry(0.62, 1.2, 4), M(x, b + 8.7, z, Math.PI / 4), 0xc9b98a); // 금박 캡
        add("glow", new THREE.BoxGeometry(0.12, 4.5, 0.12), M(x - Math.cos(a) * 0.62, b + 4.6, z - Math.sin(a) * 0.62, -a), 0x5ff0ff, 0); // 룬 홈
        crysPos.push(new THREE.Vector3(x, b + 10.6, z)); col(x, z, 1.3, b + 9);
      }
      const cryM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7ff4ff).multiplyScalar(2.2), toneMapped: false }); this.noOutline(cryM);
      const cry = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.75, 0), cryM, 8); cry.frustumCulled = false; this.envGroup.add(cry);
      const tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), tv = new THREE.Vector3(), ts = new THREE.Vector3(1, 1.6, 1);
      this.realmAnim.push((t) => { crysPos.forEach((p, i) => { tv.set(p.x, p.y + Math.sin(t * 1.4 + i) * 0.35, p.z); tq.setFromAxisAngle(UP, t * 0.8 + i); cry.setMatrixAt(i, tm.compose(tv, tq, ts)); }); cry.instanceMatrix.needsUpdate = true; });
      // 화로 4개(불꽃 깜빡임 + 불티)
      const fire: THREE.Vector3[] = [];
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + TAU / 8, x = Math.cos(a) * 12.5, z = Math.sin(a) * 12.5, b = g(x, z);
        add("carved", new THREE.CylinderGeometry(0.45, 0.65, 1.6, 24), M(x, b + 0.8, z), 0x6f6a62);
        add("trim", new THREE.CylinderGeometry(1.15, 0.7, 0.7, 24), M(x, b + 1.9, z), 0x3b332c);
        add("glow", new THREE.CylinderGeometry(0.95, 0.95, 0.1, 24), M(x, b + 2.2, z), 0xff9a3a, 0);
        fire.push(new THREE.Vector3(x, b + 2.25, z)); col(x, z, 1.1, b + 2.3);
      }
      const flameM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a2a).multiplyScalar(2.4), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }); this.noOutline(flameM);
      const flames = new THREE.InstancedMesh(new THREE.ConeGeometry(0.75, 2.4, 8, 1, true).translate(0, 1.2, 0), flameM, 8); flames.frustumCulled = false; this.envGroup.add(flames);
      this.realmAnim.push((t) => {
        fire.forEach((p, i) => {
          for (let j = 0; j < 2; j++) { const s = j ? 0.55 : 1, f = 0.85 + Math.sin(t * 13 + i * 2 + j) * 0.12 + Math.sin(t * 7.3 + i) * 0.08; tv.copy(p); tq.setFromAxisAngle(UP, t * (j ? -3 : 2)); ts.set(s, s * f * (j ? 1.3 : 1), s); flames.setMatrixAt(i * 2 + j, tm.compose(tv, tq, ts)); }
          if (Math.random() < 0.35) this.vfx.emit(p.x + (Math.random() - 0.5) * 0.8, p.y + 1.2, p.z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.6, 2.5 + Math.random() * 2, (Math.random() - 0.5) * 0.6, { life: 1.1, size: 0.12, size1: 0.03, color: 0xffd080, color1: 0xff5a1a, hdr: 2.4, drag: 0.6 });
        });
        flames.instanceMatrix.needsUpdate = true;
      });
    }

    // ─────────── 2) 북쪽 고성 유적 ───────────
    {
      const { x: cx, z: cz, r: R } = RL_CASTLE, base = g(cx, cz) - 0.6, N = 14;
      const gateA = Math.atan2(0 - cz, 0 - cx); // 광장(원점)을 향한 정문
      const seg = 2 * R * Math.sin(Math.PI / N), thick = 2.6;
      for (let i = 1; i < N; i++) { // i=0 은 정문 자리(비움)
        const a = gateA + (i / N) * TAU, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R, ry = -a - Math.PI / 2;
        const ruined = rng() < 0.28, h = ruined ? 3 + rng() * 2.5 : 8 + rng() * 2.4;
        add("stone", box(), M(x, base + h / 2, z, ry, seg + 0.6, h, thick), stoneC(), 0.06);
        add("stone", box(), M(x, base + 0.4, z, ry, seg + 1.2, 0.8, thick + 0.8), 0x77716a); // 기단
        const tx = -Math.sin(a), tz = Math.cos(a), cn = Math.floor(seg / 2.2);
        if (!ruined) for (let k = 0; k < cn; k++) { if (rng() < 0.18) continue; const t = (k + 0.5) * seg / cn - seg / 2; add("stone", box(), M(x + tx * t, base + h + 0.6, z + tz * t, ry, 1.1, 1.2, thick * 1.05), stoneC()); }
        else for (let k = 0; k < 5; k++) { const rx = x + (rng() - 0.5) * seg, rz = z + (rng() - 0.5) * 6; add("stone", new THREE.DodecahedronGeometry(0.6 + rng() * 1.1, 1), M(rx, g(rx, rz) + 0.3, rz, rng() * TAU), stoneC()); } // 무너진 잔해
        for (let s = -seg / 2; s <= seg / 2; s += 3) col(x + tx * s, z + tz * s, 1.8, base + h);
      }
      // 탑(벽 이음새) — 정문 양옆은 더 크게
      for (let i = 0; i < N; i++) {
        const a = gateA + ((i + 0.5) / N) * TAU, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
        const gate = i === 0 || i === N - 1, ruined = !gate && rng() < 0.25;
        const tr = gate ? 3.9 : 3.1, th = ruined ? 7 + rng() * 2 : gate ? 18 : 13.5 + rng() * 2.5;
        add("stone", new THREE.CylinderGeometry(tr, tr + 0.35, th, 32, 4), M(x, base + th / 2, z), stoneC(), 0.06);
        if (!ruined) {
          add("stone", new THREE.CylinderGeometry(tr + 0.5, tr + 0.2, 0.9, 32), M(x, base + th + 0.2, z), 0x8f897e); // 돌출 난간
          add("roof", new THREE.ConeGeometry(tr + 0.9, tr * 2.1, 32, 3), M(x, base + th + 0.65 + tr * 1.05, z), i % 2 ? 0x7a2e2a : 0x35507a, 0.08);
          add("glow", box(), M(x + Math.cos(gateA) * (tr + 0.02), base + th * 0.62, z + Math.sin(gateA) * (tr + 0.02), -gateA + Math.PI / 2, 0.55, 1.1, 0.12), 0xffb85a, 0); // 창문 불빛
        }
        col(x, z, tr + 0.3, base + th);
      }
      // 정문 아치(양 탑 사이 상인방)
      { const a0 = gateA - (0.5 / N) * TAU, a1 = gateA + (0.5 / N) * TAU, x0 = cx + Math.cos(a0) * R, z0 = cz + Math.sin(a0) * R, x1 = cx + Math.cos(a1) * R, z1 = cz + Math.sin(a1) * R;
        add("stone", box(), M((x0 + x1) / 2, base + 10.5, (z0 + z1) / 2, -gateA - Math.PI / 2, Math.hypot(x1 - x0, z1 - z0), 2.4, thick + 0.6), 0x8a8478); }
      // 본성(킵): 사각 성채 + 네 모서리 탑 + 중앙 거대 첨탑 + 불 켜진 창 + 깃발
      const kx = cx - Math.cos(gateA) * 6, kz = cz - Math.sin(gateA) * 6, kry = -gateA + Math.PI / 2;
      add("stone", box(), M(kx, base + 7, kz, kry, 20, 14, 17), 0x9a9488, 0.04);
      for (const [ox, oz] of [[-10, -8.5], [10, -8.5], [-10, 8.5], [10, 8.5]] as [number, number][]) {
        const c = Math.cos(kry), s = Math.sin(kry), x = kx + ox * c + oz * s, z = kz - ox * s + oz * c;
        add("stone", new THREE.CylinderGeometry(2.4, 2.7, 21, 28, 4), M(x, base + 10.5, z), stoneC());
        add("roof", new THREE.ConeGeometry(3.2, 6.5, 28, 3), M(x, base + 24.2, z), 0x7a2e2a);
        col(x, z, 2.8, base + 21);
      }
      add("stone", new THREE.CylinderGeometry(4.6, 5.2, 32, 40, 6), M(kx, base + 16, kz), 0xa39d90, 0.04);
      add("stone", new THREE.CylinderGeometry(5.4, 4.8, 1.2, 40), M(kx, base + 32.4, kz), 0x8f897e);
      add("roof", new THREE.ConeGeometry(5.9, 12, 40, 4), M(kx, base + 39, kz), 0x35507a);
      add("trim", new THREE.CylinderGeometry(0.12, 0.12, 6, 6), M(kx, base + 47.5, kz), 0x3b332c);
      for (let k = 0; k < 4; k++) { const a = gateA + (k / 4) * TAU; for (const hh of [12, 18, 24, 29]) add("glow", box(), M(kx + Math.cos(a) * 4.75, base + hh, kz + Math.sin(a) * 4.75, -a + Math.PI / 2, 0.7, 1.5, 0.12), 0xffc070, 0); }
      for (const side of [-1, 1]) { // 정면 깃발
        const c = Math.cos(kry), s = Math.sin(kry), ox = side * 5, oz = -8.65, x = kx + ox * c + oz * s, z = kz - ox * s + oz * c;
        add("banner", new THREE.PlaneGeometry(2.6, 7.5), M(x, base + 9.5, z, kry + Math.PI), 0xa41d24, 0.04);
        add("glow", new THREE.PlaneGeometry(1.2, 1.2), M(x - Math.sin(kry) * 0.02, base + 11, z - Math.cos(kry) * 0.02, kry + Math.PI), 0xffd27a, 0); // 문장
      }
      for (let ox = -9; ox <= 9; ox += 4.5) for (let oz = -7.5; oz <= 7.5; oz += 5) { const c = Math.cos(kry), s = Math.sin(kry); col(kx + ox * c + oz * s, kz - ox * s + oz * c, 3.2, base + 14); }
      // 안뜰의 부러진 기둥들
      for (let k = 0; k < 6; k++) { const a = gateA + (rng() - 0.5) * 1.6, d = 12 + rng() * 8, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, h = 1.5 + rng() * 3.5;
        add("carved", new THREE.CylinderGeometry(0.7, 0.8, h, 24), M(x, g(x, z) + h / 2, z, 0, 1, 1, 1, (rng() - 0.5) * 0.15), stoneC()); col(x, z, 0.9, g(x, z) + h); }
    }

    // ─────────── 3) 서쪽 호수 ───────────
    {
      const { x: lx, z: lz, r: R } = RL_LAKE;
      const wn = this.makeWaterNormalTexture();
      const wm = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.07, metalness: 0.3, transparent: true, opacity: 0.9, normalMap: wn, emissive: 0x0a2a3e, emissiveIntensity: 0.5 });
      wm.normalScale.set(0.45, 0.45); this.noOutline(wm);
      // 수심 그라데이션: 가장자리(얕음) 청록 → 중앙(깊음) 짙은 남색
      const wg = new THREE.CircleGeometry(R + 9, 64, 0, TAU), wp = wg.attributes.position, wc = new Float32Array(wp.count * 3), shallow = new THREE.Color(0x4fb2c4), deep = new THREE.Color(0x14456e);
      for (let k = 0; k < wp.count; k++) { const d = Math.hypot(wp.getX(k), wp.getY(k)) / (R + 9); C.copy(deep).lerp(shallow, this.smoothstep(0.35, 1, d)); wc[k * 3] = C.r; wc[k * 3 + 1] = C.g; wc[k * 3 + 2] = C.b; }
      wg.setAttribute("color", new THREE.BufferAttribute(wc, 3));
      const water = new THREE.Mesh(wg, wm); water.rotation.x = -Math.PI / 2; water.position.set(lx, RL_LAKE_Y, lz); water.receiveShadow = true; this.envGroup.add(water);
      this.realmAnim.push((_t, dt) => { wn.offset.x += dt * 0.012; wn.offset.y += dt * 0.007; });
      // 갈대(호숫가) + 수련 잎(수면) — InstancedMesh 2회
      const reedM = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: false, roughness: 0.9 }); this.noOutline(reedM);
      const reeds = new THREE.InstancedMesh(new THREE.ConeGeometry(0.11, 1, 5).translate(0, 0.5, 0), reedM, 260); reeds.frustumCulled = false;
      const lilyM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }); this.noOutline(lilyM);
      const lilies = new THREE.InstancedMesh(new THREE.CircleGeometry(0.7, 9, 0.3, TAU - 0.6), lilyM, 46); lilies.frustumCulled = false;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), cc = new THREE.Color();
      for (let i = 0; i < 260; i++) { const a = rng() * TAU, d = R + 3 + rng() * 9, x = lx + Math.cos(a) * d, z = lz + Math.sin(a) * d, h = 1.4 + rng() * 1.8; q.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.3, 0, (rng() - 0.5) * 0.3)); reeds.setMatrixAt(i, m4.compose(v.set(x, Math.max(RL_LAKE_Y, g(x, z)) - 0.1, z), q, s.set(1, h, 1))); reeds.setColorAt(i, cc.setHSL(0.22 + rng() * 0.07, 0.55, 0.16 + rng() * 0.1)); }
      for (let i = 0; i < 46; i++) { const a = rng() * TAU, d = Math.sqrt(rng()) * (R - 2), x = lx + Math.cos(a) * d, z = lz + Math.sin(a) * d, sc = 0.7 + rng() * 0.9; q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, rng() * TAU)); lilies.setMatrixAt(i, m4.compose(v.set(x, RL_LAKE_Y + 0.03, z), q, s.set(sc, sc, sc))); lilies.setColorAt(i, cc.setHSL(0.3, 0.5, 0.3 + rng() * 0.1)); }
      this.envGroup.add(reeds, lilies);
      col(lx, lz, R - 1, 99); // 깊은 물 진입 차단
      // 호숫가 선착장(나무 데크)
      const da = Math.atan2(-lz, -lx), dx0 = lx + Math.cos(da) * (R - 1), dz0 = lz + Math.sin(da) * (R - 1);
      add("wood", box(), M(dx0, RL_LAKE_Y + 0.55, dz0, -da, 9, 0.3, 2.6), 0x8a6440);
      for (const t of [-4, -1.3, 1.3, 4]) for (const sd of [-1, 1]) add("wood", new THREE.CylinderGeometry(0.16, 0.16, 2.6, 6), M(dx0 + Math.cos(da) * t - Math.sin(da) * sd * 1.1, RL_LAKE_Y - 0.4, dz0 + Math.sin(da) * t + Math.cos(da) * sd * 1.1), 0x5e4328);
    }

    // ─────────── 4) 동쪽 수정 성소 ───────────
    {
      const { x: sx, z: sz } = RL_SHRINE, b = g(sx, sz);
      add("carved", new THREE.CylinderGeometry(10.4, 10.8, 0.5, 72), M(sx, b + 0.2, sz), 0x8f8b84, 0.03);
      add("glow", new THREE.RingGeometry(9.2, 9.7, 64), M(sx, b + 0.47, sz, 0, 1, 1, 1, -Math.PI / 2), 0x5fe8d8, 0); // 단 위 룬 고리
      add("glow", new THREE.RingGeometry(4.2, 4.5, 48), M(sx, b + 0.47, sz, 0, 1, 1, 1, -Math.PI / 2), 0x5fe8d8, 0);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; add("glow", new THREE.PlaneGeometry(0.16, 4.5), M(sx + Math.cos(a) * 6.85, b + 0.475, sz + Math.sin(a) * 6.85, -a + Math.PI / 2, 1, 1, 1, -Math.PI / 2), 0x5fe8d8, 0); }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU, x = sx + Math.cos(a) * 13.5, z = sz + Math.sin(a) * 13.5, gy = g(x, z), h = 4 + rng() * 1.6, tilt = (rng() - 0.5) * 0.12;
        add("carved", box(), M(x, gy + h / 2 - 0.3, z, -a, 1.5, h, 0.8, 0, tilt), stoneC());
        add("glow", box(), M(x - Math.cos(a) * 0.42, gy + h * 0.55, z - Math.sin(a) * 0.42, -a, 0.18, h * 0.55, 0.06, 0, tilt), 0x6ff0e0, 0);
        col(x, z, 1.1, gy + h);
      }
      const big = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x9ff6ff, emissive: 0x3fd8ff, emissiveIntensity: 2.4, roughness: 0.15, metalness: 0.3, flatShading: true }));
      this.noOutline(big.material as THREE.Material); big.scale.set(3, 8, 3); this.envGroup.add(big);
      const orbit = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.8, 0), big.material as THREE.Material, 6); orbit.frustumCulled = false; this.envGroup.add(orbit);
      const beamM = new THREE.MeshBasicMaterial({ color: 0x8ff4ff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); this.noOutline(beamM);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.4, 170, 16, 1, true), beamM); beam.position.set(sx, b + 95, sz); this.envGroup.add(beam);
      const tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), tv = new THREE.Vector3(), ts = new THREE.Vector3(1, 1.8, 1);
      this.realmAnim.push((t) => {
        big.position.set(sx, b + 11 + Math.sin(t * 0.9) * 0.8, sz); big.rotation.y = t * 0.35;
        for (let i = 0; i < 6; i++) { const a = t * 0.6 + (i / 6) * TAU; tv.set(sx + Math.cos(a) * 6.5, b + 10 + Math.sin(t * 1.7 + i) * 1.4, sz + Math.sin(a) * 6.5); tq.setFromAxisAngle(UP, t * 1.5 + i); orbit.setMatrixAt(i, tm.compose(tv, tq, ts)); }
        orbit.instanceMatrix.needsUpdate = true; beamM.opacity = 0.16 + Math.sin(t * 1.3) * 0.05;
      });
      col(sx, sz, 2.5, b + 3);
    }

    // ─────────── 5) 원경: 지평선 산맥(1 draw call) + 떠 있는 섬 ───────────
    {
      // 고해상도 능선 산: 방사형 격자(각도 72 × 높이 28) + 오목한 사면 프로파일 + 능선 노이즈(ridged) →
      // 부드러운 노멀로 계산한 뒤 '경사·높이'로 색칠(완만한 고지대 면에만 눈이 쌓이고 급사면은 암벽 노출)
      const parts: THREE.BufferGeometry[] = [], rock = new THREE.Color(), snow = new THREE.Color(0xf1f5fa), forest = new THREE.Color(0x2f4429), stoneCol = new THREE.Color(0x515a66), dark = new THREE.Color(0x353c46);
      const NA = 72, NY = 28;
      const ridged = (u: number, v: number) => { let s = 0, amp = 0.55, f = 1; for (let o = 0; o < 4; o++) { s += amp * (1 - Math.abs(this.valueNoise(u * f, v * f) * 2 - 1)); amp *= 0.5; f *= 2.1; } return s; };
      for (let i = 0; i < 46; i++) {
        const a = (i / 46) * TAU + rng() * 0.12, d = this.arena + 110 + rng() * 210, H = 80 + rng() * 120 * (0.6 + (d - this.arena) / 400), Rb = 55 + rng() * 55;
        const ox = Math.cos(a) * d, oz = Math.sin(a) * d, seed = i * 13.7;
        const pos = new Float32Array((NA + 1) * (NY + 1) * 3), idx: number[] = [];
        for (let y = 0; y <= NY; y++) {
          const t = y / NY;
          for (let k = 0; k <= NA; k++) {
            const ang = (k / NA) * TAU, ca = Math.cos(ang), sa = Math.sin(ang);
            const rid = ridged(ang * 1.9 + seed, t * 3.2 + seed); // 방사형 능선(골짜기·지릉)
            const r = Rb * Math.pow(1 - t, 1.3) * (0.62 + rid * 0.62) + (t > 0.98 ? 0 : 0);
            const hh = H * t * (0.92 + this.valueNoise(ang * 3 + seed, 7) * 0.16);
            const o = (y * (NA + 1) + k) * 3; pos[o] = ox + ca * r; pos[o + 1] = hh - 22; pos[o + 2] = oz + sa * r;
            if (y < NY && k < NA) { const p0 = y * (NA + 1) + k, p1 = p0 + 1, p2 = p0 + NA + 1, p3 = p2 + 1; idx.push(p0, p2, p1, p1, p2, p3); }
          }
        }
        const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
        const nrm = geo.attributes.normal, colr = new Float32Array(pos.length);
        for (let v = 0; v < pos.length / 3; v++) {
          const t = Math.min(1, (pos[v * 3 + 1] + 22) / H), up = nrm.getY(v), ang = Math.atan2(pos[v * 3 + 2] - oz, pos[v * 3] - ox);
          rock.copy(stoneCol).lerp(dark, this.smoothstep(0.75, 0.35, up) * 0.6).multiplyScalar(0.85 + this.valueNoise(ang * 9 + seed, t * 14) * 0.3); // 급사면은 어두운 암벽
          if (t < 0.3) rock.lerp(forest, this.smoothstep(0.3, 0.06, t) * this.smoothstep(0.35, 0.7, up));                    // 산기슭 침엽수림
          const snowLine = 0.5 + (this.valueNoise(ang * 4 + seed, 2) - 0.5) * 0.18;
          rock.lerp(snow, this.smoothstep(snowLine, snowLine + 0.12, t) * this.smoothstep(0.45, 0.72, up));               // 완만한 고지대 면에만 눈
          colr[v * 3] = rock.r; colr[v * 3 + 1] = rock.g; colr[v * 3 + 2] = rock.b;
        }
        geo.setAttribute("color", new THREE.BufferAttribute(colr, 3)); parts.push(geo);
      }
      const mg = mergeGeometries(parts, false); for (const p of parts) p.dispose();
      if (mg) { const mm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }); this.noOutline(mm); const mtn = new THREE.Mesh(mg, mm); mtn.frustumCulled = false; this.envGroup.add(mtn); }
      // 떠 있는 섬 7개(섬마다 1 메시 — 천천히 오르내리며 회전)
      const treeGeo = this.makeProceduralTree("giant1"), tree2 = this.makeProceduralTree("elder");
      const islandM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }); this.noOutline(islandM);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + 0.35, d = this.arena * 1.18 + rng() * 75, R = 12 + rng() * 11, H = 18 + rng() * 14, yb = 72 + rng() * 50;
        const ip: THREE.BufferGeometry[] = [];
        const rk = new THREE.ConeGeometry(R, H, 36, 10).toNonIndexed(); rk.deleteAttribute("uv"); rk.rotateX(Math.PI); rk.translate(0, -H / 2, 0);
        const rp = rk.attributes.position, rc = new Float32Array(rp.count * 3);
        for (let k = 0; k < rp.count; k++) { const yy = rp.getY(k), w = 0.85 + this.valueNoise(Math.atan2(rp.getZ(k), rp.getX(k)) * 3 + i, yy * 0.3) * 0.3; rp.setX(k, rp.getX(k) * w); rp.setZ(k, rp.getZ(k) * w); C.setHex(0x6f6352).lerp(new THREE.Color(0x4a4038), this.smoothstep(0, -H, yy)); rc[k * 3] = C.r; rc[k * 3 + 1] = C.g; rc[k * 3 + 2] = C.b; }
        rk.setAttribute("color", new THREE.BufferAttribute(rc, 3)); rk.computeVertexNormals(); ip.push(rk);
        const top = new THREE.CylinderGeometry(R * 1.04, R * 0.98, 2.4, 36).toNonIndexed(); top.deleteAttribute("uv"); top.translate(0, 1.1, 0);
        const tc = new Float32Array(top.attributes.position.count * 3); C.setHex(0x6aa64c); for (let k = 0; k < tc.length; k += 3) { tc[k] = C.r; tc[k + 1] = C.g; tc[k + 2] = C.b; }
        top.setAttribute("color", new THREE.BufferAttribute(tc, 3)); ip.push(top);
        for (let k = 0; k < 3 + Math.floor(rng() * 3); k++) { const src = rng() < 0.3 && tree2 ? tree2 : treeGeo; if (!src) continue; const tg = src.clone(); const ta = rng() * TAU, td = rng() * R * 0.6, sc = 7 + rng() * 6; tg.applyMatrix4(M(Math.cos(ta) * td, 2.2, Math.sin(ta) * td, rng() * TAU, sc, sc, sc)); ip.push(tg); }
        const ig = mergeGeometries(ip, false); for (const p of ip) p.dispose(); if (!ig) continue;
        const isl = new THREE.Mesh(ig, islandM); isl.position.set(Math.cos(a) * d, yb, Math.sin(a) * d); isl.frustumCulled = true; this.envGroup.add(isl);
        const ph = rng() * TAU; this.realmAnim.push((t, dt) => { isl.position.y = yb + Math.sin(t * 0.25 + ph) * 2.6; isl.rotation.y += dt * 0.012; });
      }
      treeGeo?.dispose(); tree2?.dispose();
    }

    // ─────────── 병합 → 재질별 1 메시 ───────────
    // 석조물·지붕: 트라이플래너 돌벽돌/기와 텍스처 + 범프 + 부드러운 음영(고해상도 곡면)
    const brick = this.makeStoneBrickTextures(), shingle = this.makeRoofTextures();
    const MATS: Record<string, () => THREE.Material> = {
      stone: () => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }); this.applyTriplanar(m, brick.albedo, brick.height, 0.1, 0.7); return m; },
      roof: () => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 }); this.applyTriplanar(m, shingle.albedo, shingle.height, 0.28, 0.6); return m; },
      carved: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.02 }), // 매끈하게 다듬은 석물(오벨리스크·화로·선돌)
      trim: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.2, flatShading: true }),
      wood: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true }),
      banner: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }),
      glow: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: new THREE.Color(2.2, 2.2, 2.2) }),
    };
    for (const [key, list] of groups) {
      const merged = mergeGeometries(list, false); for (const p of list) p.dispose(); if (!merged) continue;
      const mat = MATS[key](); this.noOutline(mat);
      const mesh = new THREE.Mesh(merged, mat); mesh.frustumCulled = false;
      const solid = key !== "glow" && key !== "banner"; mesh.castShadow = solid; mesh.receiveShadow = solid;
      this.envGroup.add(mesh);
      if (key === "glow") { const gm = mat as THREE.MeshBasicMaterial; this.realmAnim.push((t) => gm.color.setScalar(1.9 + Math.sin(t * 1.6) * 0.35)); } // 룬·창문 은은한 맥동
    }
  }
  /**
   * 트라이플래너 매핑 — UV 없이 월드 좌표로 텍스처를 3축 투영해 노멀 방향으로 섞는다(병합 지오메트리에도 균일한 텍셀 밀도).
   * 알베도(곱) + 높이맵 기반 범프(노멀 교란) + 줄눈은 거칠게(러프니스). 정점색(파트별 색조)은 그대로 곱해진다.
   */
  private applyTriplanar(mat: THREE.MeshStandardMaterial, albedo: THREE.Texture, height: THREE.Texture, scale: number, bump: number, moss?: { color: number; amount: number }) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTriA = { value: albedo }; sh.uniforms.uTriH = { value: height }; sh.uniforms.uTriS = { value: scale }; sh.uniforms.uTriB = { value: bump };
      sh.uniforms.uMossC = { value: new THREE.Color(moss?.color ?? 0x000000) }; sh.uniforms.uMossA = { value: moss?.amount ?? 0 };
      sh.vertexShader = "varying vec3 vTriP; varying vec3 vTriN;\n" + sh.vertexShader.replace("#include <project_vertex>",
        "#include <project_vertex>\n vTriP = (modelMatrix * vec4(transformed, 1.0)).xyz; vTriN = normalize(mat3(modelMatrix) * objectNormal);");
      sh.fragmentShader = "uniform sampler2D uTriA; uniform sampler2D uTriH; uniform float uTriS; uniform float uTriB; uniform vec3 uMossC; uniform float uMossA; varying vec3 vTriP; varying vec3 vTriN;\n" + sh.fragmentShader
        .replace("#include <map_fragment>", `#include <map_fragment>
          vec3 tw = pow(abs(normalize(vTriN)), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
          vec2 uvX = vTriP.zy * uTriS, uvY = vTriP.xz * uTriS, uvZ = vTriP.xy * uTriS;
          vec3 triA = texture2D(uTriA, uvX).rgb * tw.x + texture2D(uTriA, uvY).rgb * tw.y + texture2D(uTriA, uvZ).rgb * tw.z;
          diffuseColor.rgb *= mix(vec3(1.0), triA * 2.1, 0.62); // 평균 밝기 ≈1 유지, 대비는 완만하게(멀리서 자글거림 방지)
          float triH = texture2D(uTriH, uvX).r * tw.x + texture2D(uTriH, uvY).r * tw.y + texture2D(uTriH, uvZ).r * tw.z;
          // 윗면 이끼: 위를 향한 면 + 높이맵의 오목한 곳부터 덮임
          float mossK = uMossA * smoothstep(0.45, 0.85, normalize(vTriN).y + (0.5 - triH) * 0.35);
          diffuseColor.rgb = mix(diffuseColor.rgb, uMossC * (0.75 + triH * 0.5), mossK);`)
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + (0.55 - triH) * 0.35, 0.3, 1.0);")
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float hx = dFdx(triH), hy = dFdy(triH);
            vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
            vec3 grad = sign(det) * (hx * r1 + hy * r2) * uTriB; normal = normalize(abs(det) * normal - grad); }`);
    };
    mat.customProgramCacheKey = () => "triplanar_" + scale + "_" + bump + "_" + (moss ? 1 : 0);
    mat.needsUpdate = true;
  }
  /** 성벽 돌벽돌(알베도 + 높이) — 크기가 다른 마름돌 + 깊은 줄눈 + 이끼·그을음 얼룩. 타일링 */
  private makeStoneBrickTextures(): { albedo: THREE.Texture; height: THREE.Texture } {
    const S = 512, rnd = this.makeRng(0x0b51c4);
    const a = document.createElement("canvas"); a.width = a.height = S; const ax = a.getContext("2d")!;
    const h = document.createElement("canvas"); h.width = h.height = S; const hx = h.getContext("2d")!;
    ax.fillStyle = "#4a463f"; ax.fillRect(0, 0, S, S); hx.fillStyle = "#1a1a1a"; hx.fillRect(0, 0, S, S);
    const rows = 10, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      let x = r % 2 ? -rh * 0.9 : 0;
      while (x < S) {
        const w = rh * (1.3 + rnd() * 1.2), y = r * rh, pad = 2.2;
        const v = 120 + Math.floor((rnd() - 0.5) * 46), warm = Math.floor((rnd() - 0.5) * 18);
        for (const dx of [0, -S]) { // 가로 타일링 이음
          ax.fillStyle = `rgb(${v + warm},${v + 2},${v - 8 - warm})`; ax.beginPath(); ax.roundRect(x + dx + pad, y + pad, w - pad * 2, rh - pad * 2, 3); ax.fill();
          const g = hx.createLinearGradient(0, y, 0, y + rh); const hv = 170 + Math.floor(rnd() * 50); g.addColorStop(0, `rgb(${hv},${hv},${hv})`); g.addColorStop(1, `rgb(${hv - 40},${hv - 40},${hv - 40})`);
          hx.fillStyle = g; hx.beginPath(); hx.roundRect(x + dx + pad, y + pad, w - pad * 2, rh - pad * 2, 4); hx.fill();
        }
        for (let k = 0; k < 9; k++) { ax.globalAlpha = 0.06 + rnd() * 0.1; ax.fillStyle = rnd() < 0.5 ? "#2f2b26" : "#d4cbbb"; ax.beginPath(); ax.arc(x + rnd() * w, y + rnd() * rh, 2 + rnd() * 9, 0, Math.PI * 2); ax.fill(); ax.globalAlpha = 1; }
        if (rnd() < 0.18) { ax.globalAlpha = 0.35; ax.fillStyle = "#4d6a35"; ax.beginPath(); ax.ellipse(x + w * 0.5, y + rh * 0.85, w * 0.45, rh * 0.25, 0, 0, Math.PI * 2); ax.fill(); ax.globalAlpha = 1; } // 이끼
        if (rnd() < 0.2) { hx.strokeStyle = "#202020"; hx.lineWidth = 1.5; hx.beginPath(); let cx2 = x + rnd() * w, cy2 = y + 3; hx.moveTo(cx2, cy2); for (let s = 0; s < 4; s++) { cx2 += (rnd() - 0.5) * 14; cy2 += rh / 4; hx.lineTo(cx2, cy2); } hx.stroke(); } // 균열
        x += w;
      }
    }
    const mk = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; return t; };
    return { albedo: mk(a), height: mk(h) };
  }
  /** 지붕 기와(비늘형 슬레이트) — 겹친 반원 기와 줄 */
  private makeRoofTextures(): { albedo: THREE.Texture; height: THREE.Texture } {
    const S = 256, rnd = this.makeRng(0x9007f1);
    const a = document.createElement("canvas"); a.width = a.height = S; const ax = a.getContext("2d")!;
    const h = document.createElement("canvas"); h.width = h.height = S; const hx = h.getContext("2d")!;
    ax.fillStyle = "#6e6e6e"; ax.fillRect(0, 0, S, S); hx.fillStyle = "#303030"; hx.fillRect(0, 0, S, S);
    const tw = 32, th = 22;
    for (let r = -1; r < S / th + 1; r++) for (let c = -1; c < S / tw + 1; c++) {
      const x = c * tw + (r % 2 ? tw / 2 : 0), y = r * th, v = 150 + Math.floor((rnd() - 0.5) * 50);
      ax.fillStyle = `rgb(${v},${v},${v})`; ax.beginPath(); ax.moveTo(x, y); ax.lineTo(x + tw, y); ax.lineTo(x + tw, y + th * 0.55); ax.quadraticCurveTo(x + tw / 2, y + th * 1.25, x, y + th * 0.55); ax.closePath(); ax.fill();
      ax.strokeStyle = "rgba(30,30,30,0.6)"; ax.lineWidth = 1.4; ax.stroke();
      const g = hx.createLinearGradient(0, y, 0, y + th); g.addColorStop(0, "#606060"); g.addColorStop(1, "#e0e0e0");
      hx.fillStyle = g; hx.beginPath(); hx.moveTo(x, y); hx.lineTo(x + tw, y); hx.lineTo(x + tw, y + th * 0.55); hx.quadraticCurveTo(x + tw / 2, y + th * 1.25, x, y + th * 0.55); hx.closePath(); hx.fill();
    }
    const mk = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; return t; };
    return { albedo: mk(a), height: mk(h) };
  }
  // ───────── 대형 맵 고퀄리티 자연물 키트(바위·관목·그루터기) — 템플릿/재질은 1회 생성 후 재사용 ─────────
  private hqKit: { rock: THREE.MeshStandardMaterial; leaf: THREE.MeshStandardMaterial; leafDepth: THREE.MeshDepthMaterial; bark: THREE.MeshStandardMaterial; geos: Map<string, THREE.BufferGeometry> } | null = null;
  private getHqKit() {
    if (this.hqKit) return this.hqKit;
    const S = 512, rnd = this.makeRng(0x6a7e15);
    // 화강암: 다중 스케일 얼룩 + 광물 반점 + 균열(높이맵)
    const ga = document.createElement("canvas"); ga.width = ga.height = S; const gx = ga.getContext("2d")!;
    const gh = document.createElement("canvas"); gh.width = gh.height = S; const hx = gh.getContext("2d")!;
    gx.fillStyle = "#7c7a74"; gx.fillRect(0, 0, S, S); hx.fillStyle = "#808080"; hx.fillRect(0, 0, S, S);
    const blob = (c: CanvasRenderingContext2D, n: number, r0: number, r1: number, cols: string[], a0: number, a1: number) => { for (let i = 0; i < n; i++) { const x = rnd() * S, y = rnd() * S, r = r0 + rnd() * (r1 - r0); for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { c.globalAlpha = a0 + rnd() * (a1 - a0); c.fillStyle = cols[Math.floor(rnd() * cols.length)]; c.beginPath(); c.arc(x + dx, y + dy, r, 0, Math.PI * 2); c.fill(); } } c.globalAlpha = 1; };
    blob(gx, 60, 30, 110, ["#5f5d58", "#9a978f", "#6e6a61", "#8b8478"], 0.08, 0.18);
    blob(gx, 2600, 0.6, 2.4, ["#3d3b37", "#c9c5bb", "#a9a398", "#55524c"], 0.25, 0.6);
    blob(hx, 70, 20, 90, ["#a0a0a0", "#606060"], 0.15, 0.3);
    for (let i = 0; i < 12; i++) { let x = rnd() * S, y = rnd() * S; hx.strokeStyle = "#303030"; gx.strokeStyle = "rgba(40,38,34,0.35)"; hx.lineWidth = 0.8 + rnd() * 1.2; gx.lineWidth = hx.lineWidth * 0.6; hx.beginPath(); gx.beginPath(); hx.moveTo(x, y); gx.moveTo(x, y); for (let s = 0; s < 6; s++) { x += (rnd() - 0.5) * 50; y += (rnd() - 0.5) * 50; hx.lineTo(x, y); gx.lineTo(x, y); } hx.stroke(); gx.stroke(); }
    // 나무껍질: 세로 섬유 골 + 가로 갈라짐
    const ba = document.createElement("canvas"); ba.width = ba.height = 256; const bx = ba.getContext("2d")!;
    const bh = document.createElement("canvas"); bh.width = bh.height = 256; const bhx = bh.getContext("2d")!;
    bx.fillStyle = "#5a4330"; bx.fillRect(0, 0, 256, 256); bhx.fillStyle = "#808080"; bhx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) { const x = rnd() * 256, w = 2 + rnd() * 6, v = Math.floor(rnd() * 60); bx.fillStyle = `rgba(${40 + v},${28 + v * 0.7},${18 + v * 0.5},0.55)`; bhx.fillStyle = `rgba(${200 - v * 2},${200 - v * 2},${200 - v * 2},0.6)`; for (const dx of [-256, 0, 256]) { bx.fillRect(x + dx, 0, w, 256); bhx.fillRect(x + dx, 0, w * 0.6, 256); } }
    for (let i = 0; i < 26; i++) { const y = rnd() * 256, x = rnd() * 256; bhx.fillStyle = "#1c1c1c"; bhx.fillRect(x, y, 10 + rnd() * 26, 2); bx.fillStyle = "rgba(30,20,12,0.7)"; bx.fillRect(x, y, 10 + rnd() * 26, 2); }
    // 잎 카드: 투명 배경 위 잎사귀 수십 장(알파 테스트)
    const la = document.createElement("canvas"); la.width = la.height = 256; const lx = la.getContext("2d")!;
    for (let i = 0; i < 140; i++) {
      const x = 22 + rnd() * 212, y = 22 + rnd() * 212, d = Math.hypot(x - 128, y - 128); if (d > 118) continue;
      const a = rnd() * Math.PI * 2, l = 12 + rnd() * 14, g = 90 + Math.floor(rnd() * 90);
      lx.save(); lx.translate(x, y); lx.rotate(a);
      lx.fillStyle = `rgb(${Math.floor(g * 0.45)},${g},${Math.floor(g * 0.35)})`; lx.beginPath(); lx.ellipse(0, 0, l, l * 0.42, 0, 0, Math.PI * 2); lx.fill();
      lx.strokeStyle = "rgba(220,240,180,0.35)"; lx.lineWidth = 1; lx.beginPath(); lx.moveTo(-l, 0); lx.lineTo(l, 0); lx.stroke(); lx.restore();
    }
    const mk = (c: HTMLCanvasElement, srgb = false) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
    const rock = new THREE.MeshStandardMaterial({ color: 0x8e8a82, roughness: 0.92, metalness: 0 }); this.applyTriplanar(rock, mk(ga), mk(gh), 0.32, 1.1, { color: 0x3f5a28, amount: 0.9 }); this.noOutline(rock);
    const bark = new THREE.MeshStandardMaterial({ color: 0xa48c74, roughness: 0.95, metalness: 0 }); this.applyTriplanar(bark, mk(ba), mk(bh), 0.7, 1.2, { color: 0x56713a, amount: 0.5 }); this.noOutline(bark);
    const leafTex = mk(la, true); leafTex.wrapS = leafTex.wrapT = THREE.ClampToEdgeWrapping;
    const leaf = new THREE.MeshStandardMaterial({ map: leafTex, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82, metalness: 0 }); this.noOutline(leaf);
    const leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.42 }); // 잎 모양 그대로 그림자
    this.hqKit = { rock, leaf, leafDepth, bark, geos: new Map() };
    return this.hqKit;
  }
  /** 바위: 고해상도 구 → 다중 노이즈 변형 + 평면 절단(절리면) + 바닥 평탄 → 부드러운 노멀. 단위 높이로 정규화 */
  private hqRockGeo(seed: number): THREE.BufferGeometry {
    const key = "rock" + seed, kit = this.getHqKit(); const hit = kit.geos.get(key); if (hit) return hit;
    const rnd = this.makeRng(0x4c0c + seed * 7919);
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 7); g.deleteAttribute("normal"); g.deleteAttribute("uv"); g = mergeVertices(g);
    const p = g.attributes.position, v = new THREE.Vector3(), so = seed * 17.3;
    const cuts = [...Array(5 + Math.floor(rnd() * 4))].map(() => ({ n: new THREE.Vector3(rnd() - 0.5, rnd() * 1.0 - 0.15, rnd() - 0.5).normalize(), d: 0.42 + rnd() * 0.32 }));
    const sx = 0.85 + rnd() * 0.45, sz = 0.85 + rnd() * 0.45, sy = 0.72 + rnd() * 0.35;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const n1 = this.fbm(v.x * 1.6 + so, v.z * 1.6 + v.y * 1.3 - so, 4), n2 = this.fbm(v.x * 5 - so, v.y * 5 + v.z * 3.4, 3);
      v.multiplyScalar(1 + (n1 - 0.5) * 0.8 + (n2 - 0.5) * 0.16);
      for (const c of cuts) { const dd = v.dot(c.n); if (dd > c.d) v.addScaledVector(c.n, -(dd - c.d) * 0.97); } // 절리면(평평하게 깎인 면 — 각진 바위 실루엣)
      v.set(v.x * sx, v.y * sy, v.z * sz);
      if (v.y < -0.18) v.y = -0.18 + (v.y + 0.18) * 0.15; // 바닥은 납작하게(지면에 안착)
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals(); g.computeBoundingBox();
    const bb = g.boundingBox!, h = Math.max(0.01, bb.max.y - bb.min.y);
    g.translate(-(bb.max.x + bb.min.x) / 2, -bb.min.y - h * 0.06, -(bb.max.z + bb.min.z) / 2); g.scale(1 / h, 1 / h, 1 / h); // 살짝 묻힘
    kit.geos.set(key, g); return g;
  }
  /** 관목: 잎 카드 다발(반구 분포) — 노멀은 덤불 중심에서 바깥 방향(구형)이라 부드럽게 음영. 단위 높이 */
  private hqBushGeo(seed: number): THREE.BufferGeometry {
    const key = "bush" + seed, kit = this.getHqKit(); const hit = kit.geos.get(key); if (hit) return hit;
    const rnd = this.makeRng(0xb05 + seed * 104729), parts: THREE.BufferGeometry[] = [], C = new THREE.Color();
    const N = 46;
    for (let i = 0; i < N; i++) {
      const th = rnd() * Math.PI * 2, ph = Math.acos(1 - rnd() * 1.25), r = 0.35 + rnd() * 0.25;
      const c = new THREE.Vector3(Math.sin(ph) * Math.cos(th) * r * 1.25, 0.45 + Math.cos(ph) * r * 0.9, Math.sin(ph) * Math.sin(th) * r * 1.25);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * Math.PI, rnd() * Math.PI * 2, rnd() * Math.PI));
      const s = 0.5 + rnd() * 0.35;
      const pl = new THREE.PlaneGeometry(s, s).toNonIndexed(); pl.applyQuaternion(q); pl.translate(c.x, c.y, c.z);
      const nrm = new Float32Array(pl.attributes.position.count * 3), col = new Float32Array(nrm.length);
      const out = c.clone().sub(new THREE.Vector3(0, 0.3, 0)).normalize();
      const shade = 0.72 + (c.y / 0.9) * 0.35 + rnd() * 0.12; C.setRGB(shade * (0.9 + rnd() * 0.15), shade, shade * 0.85);
      for (let k = 0; k < nrm.length; k += 3) { nrm[k] = out.x; nrm[k + 1] = out.y; nrm[k + 2] = out.z; col[k] = C.r; col[k + 1] = C.g; col[k + 2] = C.b; }
      pl.setAttribute("normal", new THREE.BufferAttribute(nrm, 3)); pl.setAttribute("color", new THREE.BufferAttribute(col, 3)); parts.push(pl);
    }
    const g = mergeGeometries(parts, false)!; for (const pp of parts) pp.dispose();
    g.computeBoundingBox(); const bb = g.boundingBox!, h = Math.max(0.01, bb.max.y - bb.min.y);
    g.translate(0, -bb.min.y, 0); g.scale(1 / h, 1 / h, 1 / h);
    kit.geos.set(key, g); return g;
  }
  /** 그루터기: 뿌리가 퍼진 고해상도 원통 + 불규칙한 윗면. 단위 높이 */
  private hqStumpGeo(): THREE.BufferGeometry {
    const kit = this.getHqKit(); const hit = kit.geos.get("stump"); if (hit) return hit;
    let g: THREE.BufferGeometry = new THREE.CylinderGeometry(0.42, 0.5, 1, 40, 10); g.deleteAttribute("normal"); g.deleteAttribute("uv"); g = mergeVertices(g);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i) + 0.5, z = p.getZ(i), a = Math.atan2(z, x), r = Math.hypot(x, z);
      if (r < 1e-3) { p.setY(i, y + (this.valueNoise(x * 9, z * 9) - 0.5) * 0.06); continue; }
      const roots = Math.pow(Math.max(0, Math.sin(a * 5 + 1.3)), 6) * Math.pow(1 - y, 4) * 0.55; // 뿌리 5갈래
      const k = 1 + roots + (this.valueNoise(a * 6, y * 4) - 0.5) * 0.12;
      const top = y > 0.98 ? (this.valueNoise(a * 3, 1) - 0.5) * 0.12 : 0; // 톱날처럼 부러진 윗면
      p.setXYZ(i, Math.cos(a) * r * k, y + top, Math.sin(a) * r * k);
    }
    g.computeVertexNormals(); kit.geos.set("stump", g); return g;
  }
  /** 광장 바닥 판석 텍스처(알베도 + 노멀) — 불규칙 판석 + 줄눈 + 마모 얼룩 */
  private makeFlagstoneTexture(): { map: THREE.Texture; normal: THREE.Texture } {
    const S = 512, rnd = this.makeRng(0x51a9e0);
    const a = document.createElement("canvas"); a.width = a.height = S; const ax = a.getContext("2d")!;
    const h = document.createElement("canvas"); h.width = h.height = S; const hx = h.getContext("2d")!;
    ax.fillStyle = "#5d574f"; ax.fillRect(0, 0, S, S); hx.fillStyle = "#202020"; hx.fillRect(0, 0, S, S);
    const rows = 8, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 40;
      while (x < S) {
        const w = 40 + rnd() * 50, y = r * rh;
        const v = 128 + Math.floor((rnd() - 0.5) * 50), tint = Math.floor((rnd() - 0.5) * 16);
        ax.fillStyle = `rgb(${v + tint},${v - 4},${v - 12 - tint})`;
        const pad = 3, rr = 6;
        ax.beginPath(); ax.roundRect(x + pad, y + pad, w - pad * 2, rh - pad * 2, rr); ax.fill();
        hx.fillStyle = `rgb(${190 + Math.floor(rnd() * 40)},${190},${190})`; hx.beginPath(); hx.roundRect(x + pad, y + pad, w - pad * 2, rh - pad * 2, rr); hx.fill();
        for (let k = 0; k < 6; k++) { ax.globalAlpha = 0.08 + rnd() * 0.1; ax.fillStyle = rnd() < 0.5 ? "#3b3630" : "#c9c0b0"; ax.beginPath(); ax.arc(x + rnd() * w, y + rnd() * rh, 4 + rnd() * 14, 0, Math.PI * 2); ax.fill(); ax.globalAlpha = 1; }
        x += w;
      }
    }
    const hd = hx.getImageData(0, 0, S, S).data, at = (x: number, y: number) => hd[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
    const n = document.createElement("canvas"); n.width = n.height = S; const nx = n.getContext("2d")!; const img = nx.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const dX = (at(x + 1, y) - at(x - 1, y)) * 3, dY = (at(x, y + 1) - at(x, y - 1)) * 3, il = 1 / Math.hypot(dX, dY, 1), o = (y * S + x) * 4; img.data[o] = (-dX * il * 0.5 + 0.5) * 255; img.data[o + 1] = (-dY * il * 0.5 + 0.5) * 255; img.data[o + 2] = il * 255; img.data[o + 3] = 255; }
    nx.putImageData(img, 0, 0);
    const mk = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5); t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
    return { map: mk(a, true), normal: mk(n, false) };
  }
  /** 호수 물결 노멀 텍스처(타일링) — 여러 크기의 원형 파문을 합친 높이장에서 노멀 계산 */
  private makeWaterNormalTexture(): THREE.Texture {
    const S = 256, rnd = this.makeRng(0x3a7e11);
    const hf = new Float32Array(S * S);
    for (let k = 0; k < 70; k++) { const cx = rnd() * S, cy = rnd() * S, r = 8 + rnd() * 40, amp = (rnd() - 0.5) * 1.2;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let dx = Math.abs(x - cx), dy = Math.abs(y - cy); dx = Math.min(dx, S - dx); dy = Math.min(dy, S - dy); const d = Math.hypot(dx, dy); if (d < r) hf[y * S + x] += amp * Math.cos((d / r) * Math.PI * 0.5) ** 2; } }
    const at = (x: number, y: number) => hf[((y + S) % S) * S + ((x + S) % S)];
    const c = document.createElement("canvas"); c.width = c.height = S; const cx2 = c.getContext("2d")!; const img = cx2.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const dX = at(x + 1, y) - at(x - 1, y), dY = at(x, y + 1) - at(x, y - 1), il = 1 / Math.hypot(dX, dY, 1), o = (y * S + x) * 4; img.data[o] = (-dX * il * 0.5 + 0.5) * 255; img.data[o + 1] = (-dY * il * 0.5 + 0.5) * 255; img.data[o + 2] = il * 255; img.data[o + 3] = 255; }
    cx2.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 7); t.colorSpace = THREE.NoColorSpace; return t;
  }

  // 절차적 대형 나무 — 줄기(테이퍼 실린더) + 가지 + 여러 수관 클럼프(저폴리 다면체)를 1개 지오메트리로 병합.
  // 정점색 베이크(줄기 갈색 / 수관 녹색·가을·발광색), 유닛 높이 정규화 → 스캐터의 InstancedMesh 템플릿으로 사용(draw call 1).
  // 결정론적(고정 시드) — 새로고침해도 동일 형태. 인스턴스별 크기/회전/틴트로 반복감 완화.
  private makeProceduralTree(kind: string): THREE.BufferGeometry | null {
    const rng = this.makeRng(kind === "giant1" ? 0x70a1 : kind === "giant2" ? 0x70a2 : kind === "elder" ? 0x70a3 : 0x70a4);
    const TAU = Math.PI * 2, UPV = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
    const parts: THREE.BufferGeometry[] = [];
    const addPart = (geo: THREE.BufferGeometry, color: number, mx: THREE.Matrix4) => {
      geo.applyMatrix4(mx);
      const g = geo.index ? geo.toNonIndexed() : geo; // 인덱스 유무 통일 → mergeGeometries 실패(콘솔 에러) 방지
      if (g !== geo) geo.dispose();
      g.deleteAttribute("uv"); g.deleteAttribute("normal");
      const n = g.attributes.position.count, arr = new Float32Array(n * 3); C.set(color);
      for (let i = 0; i < n; i++) { arr[i * 3] = C.r; arr[i * 3 + 1] = C.g; arr[i * 3 + 2] = C.b; }
      g.setAttribute("color", new THREE.BufferAttribute(arr, 3)); parts.push(g);
    };
    const cfg = kind === "giant1" ? { th: 6.0, tr: 0.62, branches: 5, clumps: 9, cr: [1.6, 2.6] as [number, number], spread: 3.0, trunk: 0x6a4a30, leaf: [0x3f7d38, 0x5a9a44] as [number, number] }
      : kind === "giant2" ? { th: 5.2, tr: 0.70, branches: 6, clumps: 10, cr: [1.5, 2.4] as [number, number], spread: 3.4, trunk: 0x5e4328, leaf: [0x7a7f35, 0xb0923f] as [number, number] } // 가을빛
      : kind === "elder" ? { th: 5.5, tr: 0.50, branches: 4, clumps: 8, cr: [1.3, 2.0] as [number, number], spread: 2.4, trunk: 0x4a5560, leaf: [0x2fd9b0, 0x8fe9d4] as [number, number] } // 판타지 발광 수관
      : { th: 3.6, tr: 0.32, branches: 3, clumps: 6, cr: [1.0, 1.6] as [number, number], spread: 1.7, trunk: 0x6b4a2e, leaf: [0x4f8a3e, 0x6fae55] as [number, number] }; // 활엽수
    const leafHex = () => C.set(cfg.leaf[0]).lerp(new THREE.Color(cfg.leaf[1]), rng()).getHex();
    // 줄기(아래가 굵은 테이퍼)
    addPart(new THREE.CylinderGeometry(cfg.tr * 0.5, cfg.tr, cfg.th, 7, 1), cfg.trunk, new THREE.Matrix4().makeTranslation(0, cfg.th / 2, 0));
    // 가지 + 가지 끝 수관
    for (let i = 0; i < cfg.branches; i++) {
      const ang = (i / cfg.branches) * TAU + rng() * 0.6, tilt = 0.5 + rng() * 0.5;
      const by = cfg.th * (0.55 + rng() * 0.35), bl = cfg.spread * (0.7 + rng() * 0.5);
      const dir = new THREE.Vector3(Math.cos(ang) * Math.sin(tilt), Math.cos(tilt) + 0.35, Math.sin(ang) * Math.sin(tilt)).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(UPV, dir);
      const mid = new THREE.Vector3(0, by, 0).addScaledVector(dir, bl / 2);
      addPart(new THREE.CylinderGeometry(cfg.tr * 0.16, cfg.tr * 0.3, bl, 5), cfg.trunk, new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
      const end = new THREE.Vector3(0, by, 0).addScaledVector(dir, bl);
      const cr = cfg.cr[0] + rng() * (cfg.cr[1] - cfg.cr[0]);
      addPart(new THREE.IcosahedronGeometry(cr, 0), leafHex(), new THREE.Matrix4().compose(end, new THREE.Quaternion().setFromAxisAngle(UPV, rng() * TAU), new THREE.Vector3(1, 0.85, 1)));
    }
    // 상단 크라운 클럼프(불규칙 군집 — 단일 구 지양)
    const topY = cfg.th * 0.95, crownN = Math.max(0, cfg.clumps - cfg.branches);
    for (let i = 0; i < crownN; i++) {
      const a = rng() * TAU, rr = rng() * cfg.spread * 0.6;
      const pos = new THREE.Vector3(Math.cos(a) * rr, topY + rng() * cfg.spread * 0.5, Math.sin(a) * rr);
      const cr = cfg.cr[0] + rng() * (cfg.cr[1] - cfg.cr[0]);
      addPart(new THREE.IcosahedronGeometry(cr, 0), leafHex(), new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(UPV, rng() * TAU), new THREE.Vector3(1, 0.9, 1)));
    }
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return this.fallbackGrasslandGeo("tree");
    merged.computeVertexNormals();
    merged.computeBoundingBox();
    const bb = merged.boundingBox!, h = Math.max(0.001, bb.max.y - bb.min.y);
    merged.translate(-(bb.max.x + bb.min.x) / 2, -bb.min.y, -(bb.max.z + bb.min.z) / 2); // 수평 중심·바닥 원점
    merged.scale(1 / h, 1 / h, 1 / h); // 유닛 높이
    return merged;
  }

  // 히어로 GLB 마무리 — 외곽선 제거 + 그림자. 고폴리(≈4만 삼각형) 바위는 그림자 패스에서 다시 그리면 비용이 두 배라
  // 같은 크기의 저폴리 대역(화면엔 안 그림, colorWrite off)이 그림자를 대신 드리우고, 납작한 이끼는 그림자를 생략.
  // (나무·건물처럼 모양이 복잡한 것은 대역 그림자가 어색하므로 원래대로)
  private shadowProxyMat: THREE.MeshBasicMaterial | null = null; private shadowProxyGeo: THREE.BufferGeometry | null = null;
  private finishHeroProp(g: THREE.Object3D, name: string) {
    const heavy: THREE.Mesh[] = [], blob = /바위|rock|이끼|moss/i.test(name);
    g.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = true; m.receiveShadow = true;
      const mm = Array.isArray(m.material) ? m.material : [m.material]; for (const x of mm) if (x) x.userData.outlineParameters = { visible: false };
      if (blob && (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 > 8000) heavy.push(m);
    });
    for (const m of heavy) {
      m.castShadow = false;
      if (/이끼|moss/i.test(name)) continue;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox!, c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3());
      const mat = this.shadowProxyMat ??= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
      mat.userData.outlineParameters = { visible: false };
      const proxy = new THREE.Mesh(this.shadowProxyGeo ??= new THREE.IcosahedronGeometry(0.5, 2), mat);
      proxy.position.copy(c); proxy.scale.set(s.x * 0.92, s.y * 0.96, s.z * 0.92); proxy.castShadow = true; proxy.receiveShadow = false; proxy.name = "shadowProxy";
      proxy.userData.sharedRes = true; // 공유 지오메트리·재질 — 맵 교체 때 개별 dispose 금지
      m.add(proxy);
    }
  }
  // 업로드한 고디테일 GLB로 1스테이지 구성 — 저폴리/절차 나무·유적은 제거하고 GLB 위주로 배치.
  // 텍스처 보존(loadEnvModel) + noOutline(검은 툰 아웃라인 제거 → 부드럽게) + 지면에 살짝 묻어 접지 + 결정론적 자연 배치.
  private async buildGrasslandHeroProps() {
    const rng = this.makeRng(0x4b1dc0de);
    const loaded = new Map<string, THREE.Group | null>();
    const get = async (name: string) => { if (!loaded.has(name)) loaded.set(name, await loadEnvModel(name)); return loaded.get(name) ?? null; };
    // 클론에 toon 아웃라인 제거 + 그림자 설정(디테일 GLB가 거칠어 보이는 주원인 = 검은 아웃라인) — 고폴리 바위·이끼는 그림자 대역
    const finish = (g: THREE.Object3D, name: string) => this.finishHeroProp(g, name);
    // 쓸 모델을 먼저 한꺼번에 병렬로 받아 둔다(아래 배치 코드는 순서대로 기다리므로 예전엔 모델을 하나씩 차례로 받았다). 배치 순서·난수는 그대로
    await Promise.all(["유적", ...(this.realm ? [] : ["분수대"]), "낡은 마차", "버려진 캠핑장", "비석", "바위", "이끼", "큰나무", "긴 나무", "죽은 나무"].map(get));
    if (this.destroyed || this.themeIndex !== 0) return;
    // GLB 1개 배치 — 유닛 높이 → h, 지형에 살짝 묻어(sink) 자연 접지, 선택적 충돌체
    const place = async (name: string, x: number, z: number, h: number, o?: { r?: number; climb?: boolean; sink?: number }) => {
      const tpl = await get(name); if (!tpl || this.destroyed || this.themeIndex !== 0) return;
      const g = tpl.clone(true);
      g.scale.multiplyScalar(h);
      const gy = this.terrainHeight(x, z);
      g.position.set(x, gy - (o?.sink ?? 0.2), z); // 살짝 묻어 바닥과 자연스럽게 붙게
      g.rotation.y = rng() * Math.PI * 2;
      g.name = name; finish(g, name); this.envGroup.add(g);
      if (o?.r) { // 모델 실제 footprint(바운딩박스)로 충돌 반경 자동화 → 비주얼 안으로 못 들어감
        const box = new THREE.Box3().setFromObject(g);
        const rr = Math.max(o.r, Math.max(box.max.x - x, x - box.min.x, box.max.z - z, z - box.min.z) * 0.86); // 중심 기준 실측 반경
        this.colliders.push({ x, z, r: rr, top: o.climb ? box.max.y - 0.12 : box.max.y, climb: !!o.climb }); // 실제 윗면 높이(점프로 올라섬)
      }
    };

    // ── 랜드마크(단일) ──
    await place("유적", -82, 18, 8.0, { r: 5.0, climb: true });
    if (!this.realm) await place("분수대", -22, -8, 3.6, { r: 2.6 }); // 대형 맵은 이 자리에 왕국 광장
    await place("낡은 마차", 30, 40, 2.9, { r: 2.2 });
    await place("버려진 캠핑장", 40, 47, 2.6, { r: 3.0 });
    for (const [bx, bz] of [[-73, 27], [-89, 12], [-78, 7], [-70, 15], [-86, 24], [-66, 10]] as [number, number][]) await place("비석", bx, bz, 1.9 + rng() * 0.6, { r: 0.8 });
    // 바위 자연 산포(올라서기) — 밀도↑
    if (await get("바위")) { let n = 0, t = 0; while (n < 14 && t < 600) { t++; const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (this.arena - 10); const x = Math.cos(a) * rr, z = Math.sin(a) * rr; if (rr < 18 || this.grBlocked(x, z) || this.inWater(x, z)) continue; await place("바위", x, z, 2.6 + rng() * 2.4, { r: 2.2, climb: true }); n++; } }
    // 이끼 패치 자연 산포(장식)
    if (await get("이끼")) { let n = 0, t = 0; while (n < 20 && t < 800) { t++; const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (this.arena - 6); const x = Math.cos(a) * rr, z = Math.sin(a) * rr; if (this.grBlocked(x, z) || this.inWater(x, z)) continue; await place("이끼", x, z, 0.35 + rng() * 0.4, { sink: 0.05 }); n++; } }

    // ── GLB 나무 자연 군집(외곽 숲 밀집 / 중앙 개방 / 길·개울 회피) ──
    const treeSpecs: { name: string; count: number; h: [number, number] }[] = [
      { name: "큰나무", count: 26, h: [9, 14] },
      { name: "긴 나무", count: 26, h: [11, 16] },
      { name: "죽은 나무", count: 16, h: [7, 10] },
    ];
    for (const ts of treeSpecs) {
      if (this.destroyed || this.themeIndex !== 0) return;
      if (!(await get(ts.name))) continue;
      let n = 0, tries = 0;
      while (n < ts.count && tries < ts.count * 40) {
        tries++;
        const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (this.arena - 8);
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        if (rr < 22 || this.grBlocked(x, z) || this.inWater(x, z)) continue;         // 중앙 개방 + 길/개울 회피
        if (rng() > 0.35 + 0.65 * this.smoothstep(22, 110, rr)) continue;            // 외곽일수록 밀집(중간 거리도 채움)
        await place(ts.name, x, z, ts.h[0] + rng() * (ts.h[1] - ts.h[0]), { r: 1.4 });
        n++;
      }
    }
  }

  // 테마별 히어로 GLB 배치 — 스테이지1에 올린 업로드 GLB를 각 테마 제목에 맞게 선별.
  // noOutline(매끈) + 접지(sink) + 시드 배치 + 충돌체. envGroup은 챕터마다 재생성되므로 themeIndex 가드로 중단.
  private async buildThemeHeroProps() {
    interface LM { a: string; x: number; z: number; h: number; r?: number; climb?: boolean; sink?: number }
    interface SC { a: string; count: number; h: [number, number]; inner: number; r?: number; climb?: boolean; sink?: number }
    // 스테이지 2~8은 절차적 랜드마크(stageLandmarks)가 주인공 — 1스테이지용 유적·분수대·마차·캠핑장 GLB를 재사용하지 않고,
    // 각 테마 분위기에 맞는 바위/고사목/이끼만 랜드마크 부지·물을 피해 자연 산포.
    const CFG: Record<number, { landmarks: LM[]; scatter: SC[] }> = {
      0: { landmarks: [], scatter: [ // 초원 — 이끼 덮인 바위·이끼 카펫
        { a: "바위", count: 6, h: [2.4, 4.6], inner: 26, r: 2.2, climb: true },
        { a: "이끼", count: 12, h: [0.4, 0.9], inner: 8, sink: 0.05 },
      ] },
      1: { landmarks: [], scatter: [ // 사막 — 사암 바위·말라죽은 고목
        { a: "바위", count: 5, h: [2.4, 5.2], inner: 24, r: 2.2, climb: true },
        { a: "죽은 나무", count: 4, h: [5, 8], inner: 26, r: 1.3 },
      ] },
      2: { landmarks: [], scatter: [ // 설원 — 눈 덮인 바위·얼어붙은 고사목
        { a: "바위", count: 6, h: [2.2, 5.0], inner: 22, r: 2.2, climb: true },
        { a: "죽은 나무", count: 5, h: [6, 9], inner: 24, r: 1.3 },
      ] },
      3: { landmarks: [], scatter: [ // 용암 — 화산암·탄 고사목
        { a: "바위", count: 6, h: [2.6, 6.0], inner: 22, r: 2.3, climb: true },
        { a: "죽은 나무", count: 5, h: [5, 8.5], inner: 24, r: 1.3 },
      ] },
      4: { landmarks: [], scatter: [ // 늪지 — 이끼 바위·늪 바닥 이끼
        { a: "바위", count: 4, h: [2.0, 4.2], inner: 22, r: 2.0, climb: true },
        { a: "이끼", count: 10, h: [0.4, 0.9], inner: 10, sink: 0.05 },
      ] },
      5: { landmarks: [], scatter: [ // 수정 동굴 — 암석·동굴 이끼
        { a: "바위", count: 6, h: [2.4, 5.6], inner: 20, r: 2.3, climb: true },
        { a: "이끼", count: 5, h: [0.35, 0.8], inner: 12, sink: 0.05 },
      ] },
      6: { landmarks: [], scatter: [ // 고목의 숲 — 고사목·이끼 바위·이끼
        { a: "죽은 나무", count: 6, h: [7, 11], inner: 22, r: 1.4 },
        { a: "바위", count: 4, h: [2.0, 4.4], inner: 20, r: 2.0, climb: true },
        { a: "이끼", count: 8, h: [0.4, 0.9], inner: 12, sink: 0.05 },
      ] },
      7: { landmarks: [], scatter: [ // 황야 — 메사 바위·마른 고사목
        { a: "바위", count: 6, h: [2.6, 6.2], inner: 20, r: 2.4, climb: true },
        { a: "죽은 나무", count: 4, h: [5, 8], inner: 24, r: 1.3 },
      ] },
    };
    const theme = this.themeIndex;
    const cfg = CFG[theme]; if (!cfg || this.destroyed) return;
    const rng = this.makeRng(0x4b1d0000 + theme);
    const loaded = new Map<string, THREE.Group | null>();
    const get = async (n: string) => { if (!loaded.has(n)) loaded.set(n, await loadEnvModel(n)); return loaded.get(n) ?? null; };
    // 이 테마가 쓰는 모델을 먼저 병렬로 받아 둔다(배치 순서·난수는 그대로)
    await Promise.all([...new Set([...cfg.landmarks, ...cfg.scatter].map((s) => (s as { a: string }).a))].map(get));
    if (this.destroyed || this.themeIndex !== theme) return;
    const finish = (g: THREE.Object3D, name: string) => this.finishHeroProp(g, name);
    const place = async (name: string, x: number, z: number, h: number, o?: { r?: number; climb?: boolean; sink?: number }) => {
      const tpl = await get(name); if (!tpl || this.destroyed || this.themeIndex !== theme) return;
      const g = tpl.clone(true); g.scale.multiplyScalar(h); g.name = name; // "이끼" 등은 자동 충돌체 제외
      const gy = this.terrainHeight(x, z);
      g.position.set(x, gy - (o?.sink ?? 0.2), z); g.rotation.y = rng() * Math.PI * 2;
      finish(g, name); this.envGroup.add(g);
      if (o?.r) { // 모델 실제 footprint(바운딩박스)로 충돌 반경 자동화 → 비주얼 안으로 못 들어감
        const box = new THREE.Box3().setFromObject(g);
        const rr = Math.max(o.r, Math.max(box.max.x - x, x - box.min.x, box.max.z - z, z - box.min.z) * 0.86); // 중심 기준 실측 반경
        this.colliders.push({ x, z, r: rr, top: o.climb ? box.max.y - 0.12 : box.max.y, climb: !!o.climb }); // 실제 윗면 높이(점프로 올라섬)
      }
    };
    for (const lm of cfg.landmarks) { if (this.destroyed || this.themeIndex !== theme) return; await place(lm.a, lm.x, lm.z, lm.h, { r: lm.r, climb: lm.climb, sink: lm.sink }); }
    for (const sc of cfg.scatter) {
      if (this.destroyed || this.themeIndex !== theme) return;
      if (!(await get(sc.a))) continue;
      let n = 0, t = 0;
      while (n < sc.count && t < sc.count * 40) {
        t++;
        const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (this.arena - 8);
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        if (rr < sc.inner || this.inWater(x, z) || this.stageField?.reserved(x, z, 3)) continue;
        await place(sc.a, x, z, sc.h[0] + rng() * (sc.h[1] - sc.h[0]), { r: sc.r, climb: sc.climb, sink: sc.sink });
        n++;
      }
    }
  }

  // 테마별 환경 파티클 — 모래먼지/눈/불티/독포자/빛입자/낙엽. GPU Points, 플레이어 주변으로 wrap.
  private buildThemeParticles() {
    const C: Record<number, { n: number; color: number; size: number; mode: number; op: number }> = {
      0: { n: 180, color: 0xe8f8b8, size: 0.45, mode: 2, op: 0.7 }, // 초원: 숲 빛가루/반딧불
      1: { n: 300, color: 0xe8d6a0, size: 0.6, mode: 0, op: 0.45 }, // 사막: 모래먼지(드리프트)
      2: { n: 440, color: 0xffffff, size: 0.5, mode: 1, op: 0.85 }, // 설원: 눈송이(낙하)
      3: { n: 280, color: 0xff7a2a, size: 0.5, mode: 3, op: 0.9 },  // 용암: 불티(상승)
      4: { n: 240, color: 0x9bff5a, size: 0.55, mode: 2, op: 0.5 }, // 늪지: 독포자(부유)
      5: { n: 220, color: 0x8be9ff, size: 0.5, mode: 2, op: 0.8 },  // 수정: 빛입자(부유)
      6: { n: 200, color: 0xd8b36b, size: 0.55, mode: 1, op: 0.6 }, // 고목숲: 낙엽(낙하)
      7: { n: 260, color: 0xc8a06e, size: 0.6, mode: 0, op: 0.4 },  // 황야: 먼지(드리프트)
    };
    const c = C[this.themeIndex]; if (!c) return;
    const R = this.arena, H = 56;
    const pos = new Float32Array(c.n * 3), vel = new Float32Array(c.n * 3);
    for (let i = 0; i < c.n; i++) {
      pos[i * 3] = (Math.random() * 2 - 1) * R; pos[i * 3 + 1] = Math.random() * H; pos[i * 3 + 2] = (Math.random() * 2 - 1) * R;
      if (c.mode === 1) { vel[i * 3] = (Math.random() - 0.5) * 0.6; vel[i * 3 + 1] = -(1.2 + Math.random() * 1.8); vel[i * 3 + 2] = (Math.random() - 0.5) * 0.6; }       // 낙하
      else if (c.mode === 3) { vel[i * 3] = (Math.random() - 0.5) * 0.4; vel[i * 3 + 1] = 2 + Math.random() * 3; vel[i * 3 + 2] = (Math.random() - 0.5) * 0.4; }          // 상승
      else if (c.mode === 0) { vel[i * 3] = 1.6 + Math.random() * 2.2; vel[i * 3 + 1] = (Math.random() - 0.5) * 0.3; vel[i * 3 + 2] = (Math.random() - 0.5) * 0.6; }       // 드리프트
      else { vel[i * 3] = (Math.random() - 0.5) * 0.5; vel[i * 3 + 1] = (Math.random() - 0.5) * 0.4; vel[i * 3 + 2] = (Math.random() - 0.5) * 0.5; }                       // 부유
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: c.color, size: c.size, sizeAttenuation: true, transparent: true, opacity: c.op, depthWrite: false, blending: (c.mode === 3 || c.mode === 2) ? THREE.AdditiveBlending : THREE.NormalBlending, fog: true });
    this.noOutline(m);
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; this.envGroup.add(pts);
    this.ambPts = pts; this.ambVel = vel; this.ambY0 = 0; this.ambYr = H;
  }
  // 환경 파티클 갱신 — 플레이어 주변 영역으로 순환(끝에 닿으면 반대편/위아래로 wrap)
  private updateThemeParticles(dt: number) {
    const pts = this.ambPts, vel = this.ambVel; if (!pts || !vel) return;
    const pos = pts.geometry.attributes.position as THREE.BufferAttribute;
    const R = this.arena, H = this.ambYr, px = this.player.position.x, pz = this.player.position.z;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i) + vel[i * 3] * dt, y = pos.getY(i) + vel[i * 3 + 1] * dt, z = pos.getZ(i) + vel[i * 3 + 2] * dt;
      if (y < this.ambY0) y = H; else if (y > H) y = this.ambY0;
      if (x - px > R) x -= 2 * R; else if (x - px < -R) x += 2 * R;
      if (z - pz > R) z -= 2 * R; else if (z - pz < -R) z += 2 * R;
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
  }

  // 초원 환경 오브젝트 배치 — 에셋별 InstancedMesh 1개(=draw call 1), 시드 기반 결정론적 배치.
  // 배치 규칙: 중앙 개방 / 외곽 숲 밀집(forest) / 개울가 식생(stream) / 유적 지역 공간 확보 / 이동로 비방해.
  // 나무/그루터기/바위는 충돌체 등록(기존 이동/충돌 재사용). 꽃/버섯/정령식물은 장식(충돌 X).
  private async buildGrasslandScatter() {
    const token = ++this.scatterToken;
    const rng = this.makeRng(0x5eed1a2b);        // 고정 시드 → 새로고침해도 동일 배치
    // 유적·제단 예약 구역엔 큰 프롭을 두지 않아 탐험/보스 전투 공간 확보
    const inReserved = (x: number, z: number) =>
      (x - GR_RUINS.x) ** 2 + (z - GR_RUINS.z) ** 2 < GR_RUINS.r * GR_RUINS.r ||
      (x - GR_ALTAR.x) ** 2 + (z - GR_ALTAR.z) ** 2 < GR_ALTAR.r * GR_ALTAR.r;
    type Kind = "tree" | "stump" | "rock" | "rockbig" | "bush" | "deco";
    const dk = this.densK; // 대형 맵(오래 생존하기): 넓어진 면적만큼 개수 증가
    type Mode = "forest" | "scatter" | "stream";
    interface Spec { asset: string; count: number; h: [number, number]; kind: Kind; mode: Mode; tint?: boolean; emissive?: number; tintColor?: number; wide?: number; warm?: boolean; }
    const specs: Spec[] = [
      // 둥근 활엽수
      { asset: "common_tree_1", count: 30, h: [5.0, 7.5], kind: "tree", mode: "forest", tint: true },
      { asset: "common_tree_2", count: 28, h: [5.0, 7.5], kind: "tree", mode: "forest", tint: true },
      { asset: "common_tree_3", count: 24, h: [4.8, 7.0], kind: "tree", mode: "forest", tint: true },
      // 높은 침엽수
      { asset: "pine_tree_1", count: 24, h: [6.0, 9.0], kind: "tree", mode: "forest", tint: true },
      { asset: "pine_tree_2", count: 20, h: [6.0, 9.0], kind: "tree", mode: "forest", tint: true },
      { asset: "pine_tree_3", count: 16, h: [6.0, 8.5], kind: "tree", mode: "forest", tint: true },
      // 작은 어린 나무(묘목)
      { asset: "common_tree_3", count: 22, h: [1.8, 3.0], kind: "tree", mode: "scatter", tint: true },
      // 넓은 수관의 거대한 고목
      { asset: "common_tree_1", count: 7, h: [9.5, 12.5], kind: "tree", mode: "forest", tint: true, wide: 1.5 },
      // 판타지 정령 나무(은은한 발광)
      { asset: "common_tree_2", count: 6, h: [6.5, 9.0], kind: "tree", mode: "scatter", emissive: 0x2fd9b0, tintColor: 0xbfeede },
      // 그루터기
      { asset: "tree_stump_1", count: 12, h: [0.8, 1.3], kind: "stump", mode: "scatter" },
      // 다양한 바위
      { asset: "stone_1", count: 16, h: [1.0, 2.4], kind: "rock", mode: "scatter" },
      { asset: "stone_2", count: 14, h: [1.0, 2.2], kind: "rock", mode: "scatter" },
      { asset: "stone_3", count: 12, h: [0.8, 1.8], kind: "rock", mode: "scatter" },
      { asset: "stone_5", count: 8, h: [2.4, 3.8], kind: "rockbig", mode: "forest" },
      { asset: "stone_4", count: 14, h: [0.7, 1.6], kind: "rock", mode: "stream" },   // 개울가 바위
      // 관목
      { asset: "bush_1", count: 28, h: [0.8, 1.5], kind: "bush", mode: "scatter", tint: true },
      { asset: "bush_2", count: 24, h: [0.8, 1.5], kind: "bush", mode: "scatter", tint: true },
      { asset: "bush_3", count: 16, h: [0.8, 1.4], kind: "bush", mode: "forest", tint: true },
      // 버섯
      { asset: "mushroom_1", count: 18, h: [0.3, 0.55], kind: "deco", mode: "forest" },
      { asset: "mushroom_3", count: 14, h: [0.3, 0.55], kind: "deco", mode: "forest" },
      { asset: "mushroom_group_1", count: 10, h: [0.45, 0.8], kind: "deco", mode: "forest" },
      // 야생화 / 작은 꽃
      { asset: "flower_1", count: 55, h: [0.3, 0.5], kind: "deco", mode: "scatter" },
      { asset: "flower_3", count: 45, h: [0.3, 0.5], kind: "deco", mode: "scatter" },
      // 작은 정령 식물(개울가 중심, 은은한 발광)
      { asset: "plant_3", count: 30, h: [0.4, 0.8], kind: "deco", mode: "stream", emissive: 0x4fe8c8, tintColor: 0xaff0e0 },
      { asset: "plant_1", count: 26, h: [0.4, 0.75], kind: "deco", mode: "scatter" },
      // ── 보강(배열 끝에 추가 → 기존 배치 불변) ──
      // 가을빛 활엽수: 녹색 숲에 붉은·주황 단풍을 섞어 화려함·색 다양화(warm 틴트로 단풍색 유지)
      { asset: "common_tree_1_autumn", count: 12, h: [5.0, 7.5], kind: "tree", mode: "forest", tint: true, warm: true },
      { asset: "common_tree_2_autumn", count: 10, h: [5.0, 7.5], kind: "tree", mode: "forest", tint: true, warm: true },
      { asset: "common_tree_3_autumn", count: 9, h: [4.8, 7.0], kind: "tree", mode: "scatter", tint: true, warm: true },
      // 큰 고목(특별 지역 강조): 넓은 수관·고사목
      { asset: "common_tree_dead_1", count: 5, h: [8.0, 11.0], kind: "tree", mode: "forest", tint: true, warm: true, wide: 1.3 },
      // 수변 지대: 개울가 작은 나무 + 열매 덤불
      { asset: "common_tree_3", count: 10, h: [2.2, 3.4], kind: "tree", mode: "stream", tint: true },
      { asset: "bush_berries_1", count: 14, h: [0.7, 1.2], kind: "bush", mode: "stream", tint: true },
      // 관목·버섯 다양화(반복감 완화)
      { asset: "bush_4", count: 16, h: [0.8, 1.5], kind: "bush", mode: "scatter", tint: true },
      { asset: "bush_5", count: 12, h: [0.8, 1.4], kind: "bush", mode: "forest", tint: true },
      { asset: "mushroom_2", count: 12, h: [0.3, 0.55], kind: "deco", mode: "forest" },
      // 개울가 크기가 다른 바위(큰 바위 / 작은 자갈 — 기존 stone_4 중간 바위와 함께 크기 다양화)
      { asset: "stone_2", count: 9, h: [1.8, 3.2], kind: "rockbig", mode: "stream" },
      { asset: "stone_1", count: 13, h: [0.4, 0.9], kind: "rock", mode: "stream" },
      // ── PHASE 2: 절차적 대형 식생(파일 없는 종류 — 줄기+가지+여러 수관 클럼프 병합, 단일 구 덩어리 지양) ──
      { asset: "proc:broadleaf", count: 14, h: [5.0, 7.0], kind: "tree", mode: "forest" },           // 4번째 활엽수(고유 실루엣)
      { asset: "proc:giant1", count: 4, h: [10.0, 13.0], kind: "tree", mode: "forest", wide: 1.3 },  // 거대 고목 1
      { asset: "proc:giant2", count: 3, h: [9.0, 12.0], kind: "tree", mode: "forest", wide: 1.4 },   // 거대 고목 2(가을빛)
      { asset: "proc:elder", count: 3, h: [8.0, 11.0], kind: "tree", mode: "scatter", emissive: 0x2fd9b0, tintColor: 0xffffff }, // 판타지 특수 고목(발광 수관)
    ];
    const isCollider = (k: Kind) => k === "tree" || k === "stump" || k === "rock" || k === "rockbig";
    const isBig = (k: Kind) => k !== "deco"; // 나무/바위/관목 = 큰 오브젝트(유적·중앙개방·경로 규칙 적용)
    const geoCache = new Map<string, THREE.BufferGeometry | null>();
    // 쓸 에셋을 먼저 병렬로 받아 둔다(아래 루프는 종류마다 순서대로 기다리므로 예전엔 하나씩 차례로 받았다). 배치 순서·난수는 그대로
    await Promise.all([...new Set(specs.filter((s) => s.kind !== "tree" && !s.asset.startsWith("proc:")).map((s) => s.asset))].map((a) => loadMergedTemplate(a).catch(() => null)));

    for (const sp of specs) {
      if (sp.kind === "tree") continue; // 나무는 업로드한 GLB(큰나무/긴나무/죽은나무)로 대체 — 저폴리/절차 나무 미사용
      let cached = geoCache.get(sp.asset);
      if (cached === undefined) {
        cached = sp.asset.startsWith("proc:")           // 절차적 나무(파일 없는 종류는 Three.js로 생성)
          ? this.makeProceduralTree(sp.asset.slice(5))
          : (await loadMergedTemplate(sp.asset))?.geometry ?? null;
        geoCache.set(sp.asset, cached);
      }
      if (this.destroyed || token !== this.scatterToken || this.themeIndex !== 0) return; // 파괴/챕터변경 중단
      const isRock = sp.kind === "rock" || sp.kind === "rockbig";
      let geo: THREE.BufferGeometry | null, mat: THREE.MeshStandardMaterial, leafy = false;
      if (this.realm && (isRock || sp.kind === "bush" || sp.kind === "stump")) {
        // 대형 맵: 고퀄리티 자연물 키트(고해상도 절리 바위 · 잎 카드 관목 · 뿌리 그루터기) — 템플릿/재질 공유
        const kit = this.getHqKit(); let hs = 0; for (const ch of sp.asset) hs = (hs * 31 + ch.charCodeAt(0)) >>> 0;
        geo = isRock ? this.hqRockGeo((hs + (sp.kind === "rockbig" ? 3 : 0)) % 7) : sp.kind === "bush" ? this.hqBushGeo(hs % 5) : this.hqStumpGeo();
        mat = isRock ? kit.rock : sp.kind === "bush" ? kit.leaf : kit.bark; leafy = sp.kind === "bush";
      } else {
        geo = cached ? cached.clone() : this.fallbackGrasslandGeo(sp.kind); // 복제 → 개별 dispose 안전
        if (!geo) continue;
        if (isRock) { const welded = mergeVertices(geo); welded.computeVertexNormals(); geo.dispose(); geo = welded; } // 정점 용접+평균 노멀 → 각진 바위를 둥근 바위로(블록감 완화)
        mat = new THREE.MeshStandardMaterial({
          vertexColors: true, roughness: isRock ? 0.85 : 0.92, metalness: 0.0, flatShading: !isRock, // 바위는 스무스 셰이딩
          emissive: new THREE.Color(sp.emissive ?? 0x000000), emissiveIntensity: sp.emissive ? 0.6 : 0,
        });
        this.noOutline(mat);
      }
      if (!geo) continue;
      sp.count = Math.round(sp.count * dk);
      const inst = new THREE.InstancedMesh(geo, mat, sp.count);
      const shadow = sp.kind !== "deco";
      inst.castShadow = shadow; inst.receiveShadow = shadow; inst.frustumCulled = false;
      if (leafy) inst.customDepthMaterial = this.getHqKit().leafDepth; // 잎 모양 그대로 그림자(사각 판 그림자 방지)
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
      const big = isBig(sp.kind);
      // 바위·그루터기 충돌체는 템플릿 실측 크기(단위 높이 기준) — 넓적한 돌도 가장자리까지 막고 윗면 높이에 정확히 올라섬
      geo.computeBoundingBox(); const bb = geo.boundingBox!;
      const fpR = Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z) * 0.86, fpTop = bb.max.y;
      let n = 0, tries = 0;
      while (n < sp.count && tries < sp.count * 50) {
        tries++;
        let x: number, z: number;
        if (sp.mode === "stream") {
          const zc = -this.arena + rng() * 2 * this.arena, side = rng() < 0.5 ? -1 : 1, off = 3.5 + rng() * 6;
          x = this.grStreamX(zc) + side * off; z = zc;
        } else {
          const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (this.arena - 6);
          x = Math.cos(a) * rr; z = Math.sin(a) * rr;
        }
        const r = Math.hypot(x, z);
        if (r > this.arena - 6 || r < 12) continue;        // 아레나 안 + 시작 지점 개방
        if (this.inWater(x, z)) continue;             // 개울 위 금지
        if (big) { if (this.grBlocked(x, z) || inReserved(x, z)) continue; } // 큰 오브젝트: 길/개울/유적/제단 금지
        else if (this.grPathDist(x, z) < 2.0) continue;                   // 장식: 길 중앙만 비움
        // 배치 밀도: forest=중앙 개방·외곽 밀집 / scatter(큰 것)=중앙 성김 / stream·deco=균일
        if (sp.mode === "forest") { if (rng() > 0.1 + 0.9 * this.smoothstep(30, 120, r)) continue; }
        else if (sp.mode === "scatter" && big) { if (rng() > 0.35 + 0.65 * this.smoothstep(16, 46, r)) continue; }
        // 급경사(바위 노출면)엔 큰 오브젝트 금지
        if (big && this.grSlope(x, z) > 0.8) continue;
        const H = sp.h[0] + rng() * (sp.h[1] - sp.h[0]);
        const wob = (sp.wide ?? 1) * (0.9 + rng() * 0.2); // 폭 변형(+ 고목은 넓은 수관)
        q.setFromAxisAngle(UP, rng() * Math.PI * 2);      // 회전값 변화
        const baseY = this.terrainHeight(x, z);           // 지형 높이에 정확히 안착
        pos.set(x, baseY - 0.05, z);
        scl.set(H * wob, H, H * wob);
        m.compose(pos, q, scl); inst.setMatrixAt(n, m);
        if (sp.emissive) { col.setHex(sp.tintColor ?? 0xffffff); inst.setColorAt(n, col); }
        else if (sp.tint) {
          const t = 0.84 + rng() * 0.24;
          if (sp.warm) col.setRGB(t * (1.02 + rng() * 0.06), t * 0.9, t * 0.8); // 가을빛·고사목: 따뜻한 밝기 변주(붉은·주황 유지)
          else col.setRGB(t, t * (0.95 + rng() * 0.1), t * 0.9);                  // 활엽수/관목: 녹색 밝기 변주
          inst.setColorAt(n, col);
        }
        if (isCollider(sp.kind)) this.colliders.push({ x, z, r: Math.max(0.35, fpR * H * wob), top: baseY - 0.05 + fpTop * H * 0.95, climb: true });
        n++;
      }
      inst.count = n;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.addChunked(inst);
    }
  }
  // 로우폴리 프롭 지오메트리 폴백(GLB 로드 실패 시) — 단위 높이로 정규화된 vertexColors 지오메트리
  private fallbackGrasslandGeo(kind: "tree" | "stump" | "rock" | "rockbig" | "bush" | "deco"): THREE.BufferGeometry | null {
    const colorGeo = (g: THREE.BufferGeometry, hex: number) => {
      const c = new THREE.Color(hex); const n = g.attributes.position.count; const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      g.setAttribute("color", new THREE.BufferAttribute(arr, 3)); return g;
    };
    const norm = (g: THREE.BufferGeometry) => {
      g.computeBoundingBox(); const bb = g.boundingBox!; const sz = new THREE.Vector3(); bb.getSize(sz);
      g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const h = sz.y > 1e-4 ? sz.y : 1; g.scale(1 / h, 1 / h, 1 / h); g.computeBoundingSphere(); return g;
    };
    if (kind === "rock" || kind === "rockbig") {
      const r = colorGeo(new THREE.DodecahedronGeometry(0.6, 0), 0x8a8178); r.scale(1, 0.8, 1.1);
      return norm(r);
    }
    if (kind === "bush" || kind === "deco") {
      const parts = [colorGeo(new THREE.IcosahedronGeometry(0.5, 0), 0x3f8a3a)];
      const b = colorGeo(new THREE.IcosahedronGeometry(0.38, 0), 0x4f9a46); b.translate(0.3, 0.1, 0.1); parts.push(b);
      return norm(this.mergeGeos(parts, parts[0]));
    }
    // tree / stump
    const parts: THREE.BufferGeometry[] = [];
    const trunk = colorGeo(new THREE.CylinderGeometry(0.12, 0.2, 1.0, 6), 0x6e4524); trunk.translate(0, 0.5, 0); parts.push(trunk);
    if (kind === "tree") {
      const cols = [0x3f7d35, 0x468a3a, 0x356b2d];
      for (let i = 0; i < 3; i++) { const c = colorGeo(new THREE.IcosahedronGeometry(0.6 - i * 0.12, 0), cols[i]); c.translate((Math.random() - 0.5) * 0.3, 1.15 + i * 0.4, (Math.random() - 0.5) * 0.3); parts.push(c); }
    }
    return norm(this.mergeGeos(parts, trunk));
  }

  // 초원 전용 고급 지면 커버 — 메인 잔디(클럼프 밀도·거리 LOD·경사/물/길 반응·크기/색 변화)
  // + 물가 식생 + 들꽃. 각 레이어 = InstancedMesh 1개(draw call 1). 기존 ensureGroundCover 대신 테마0에서 사용.
  private async buildGrasslandGroundCover() {
    const token = ++this.grassToken;
    const rng = this.makeRng(0x6a55e3d1); // 고정 시드 → 새로고침해도 동일 배치
    this.grWindUniforms = { uTime: { value: 0 } }; // 전 잔디 레이어가 공유할 바람 시간 유니폼
    // 아래 레이어들이 차례로 기다리는 에셋을 먼저 병렬로 받아 둔다(결과는 로더 캐시에 남아 아래에서 즉시 반환)
    await Promise.all([loadInstanceTemplate("bl_grassblade"), ...["grass_3", "plant_2", "flower_2", "flower_1", "grass_2", "grass_1", "grass_4", "plant_3"].map((n) => loadMergedTemplate(n))].map((p) => p.catch(() => null)));
    // ---------- Layer A: 메인 잔디 블레이드 ----------
    const bladeTpl = await loadInstanceTemplate("bl_grassblade");
    if (this.destroyed || token !== this.grassToken || this.themeIndex !== 0) return;
    if (bladeTpl) {
      const CAP = Math.round(105000 * this.densK);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
      this.noOutline(mat); this.applyGrassWind(mat, 0.14); // 짧은 초원 잔디: 약한 흔들림
      const inst = new THREE.InstancedMesh(bladeTpl.geometry, mat, CAP);
      inst.receiveShadow = true; inst.castShadow = false; inst.frustumCulled = false;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
      let n = 0, tries = 0;
      while (n < CAP && tries < CAP * 2) {
        tries++;
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (this.arena - 3);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (this.inWater(x, z)) continue;
        // 거리 LOD: 외곽일수록 성김(성능)
        if (rng() > 1 - this.smoothstep(90, this.arena, r) * 0.7) continue;
        // 클럼프 밀도: 노이즈 패치로 풍성한 곳/성긴 곳 구분(균일 배치 방지)
        if (rng() > this.smoothstep(0.32, 0.72, this.fbm(x * 0.05 + 3, z * 0.05 - 2, 2))) continue;
        // 급경사(바위)엔 잔디 거의 없음
        const slope = this.grSlope(x, z);
        if (slope > 0.5 && rng() > this.smoothstep(0.85, 0.5, slope)) continue;
        // 흙길 가장자리 부드럽게(확률적 페이드)
        const pd = this.grPathDist(x, z);
        if (pd < 4.5 && rng() > this.smoothstep(2.2, 4.5, pd)) continue;
        // 플레이어 시작 공간은 성기게
        if (r < 12 && rng() > 0.35) continue;
        const h = 0.7 + rng() * 1.6;              // 높이 다양화
        const w = 0.8 + rng() * 0.5;              // 폭 다양화
        q.setFromAxisAngle(UP, rng() * Math.PI * 2);
        p.set(x, this.terrainHeight(x, z) - 0.05, z);
        s.set(w, h, w);
        m.compose(p, q, s); inst.setMatrixAt(n, m);
        // 색 변화: 지형과 동일한 저주파 바이옴(촉촉한 초록↔건조한 올리브)에 맞춰 넓은 구역별로 색조가 갈림 + 블레이드별 밝기/색조 지터(반복감·네온 억제)
        const warm = this.fbm(x * 0.012 + 11, z * 0.012 - 7, 3);
        const b = 0.78 + rng() * 0.34;
        const jg = (rng() - 0.5) * 0.08;
        col.setRGB(b * (0.60 + warm * 0.36 + jg), b * (0.80 + warm * 0.10 + jg), b * (0.50 + (1 - warm) * 0.22));
        inst.setColorAt(n, col);
        n++;
      }
      inst.count = n; inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.addChunked(inst);
    }
    // ---------- Layer B: 물가 식생(개울 둑 키 큰 풀/갈대) ----------
    if (this.destroyed || token !== this.grassToken || this.themeIndex !== 0) return;
    let reedTpl = await loadMergedTemplate("grass_3");
    if (this.destroyed || token !== this.grassToken || this.themeIndex !== 0) return;
    if (!reedTpl) reedTpl = await loadMergedTemplate("plant_2");
    if (this.destroyed || token !== this.grassToken || this.themeIndex !== 0) return;
    if (reedTpl) {
      const CAP = Math.round(2600 * this.densK);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true });
      this.noOutline(mat); this.applyGrassWind(mat, 0.26); // 개울가 갈대: 크게 흔들림
      const inst = new THREE.InstancedMesh(reedTpl.geometry, mat, CAP);
      inst.receiveShadow = true; inst.castShadow = true; inst.frustumCulled = false;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
      let n = 0, tries = 0;
      while (n < CAP && tries < CAP * 6) {
        tries++;
        const z = -this.arena + rng() * 2 * this.arena;
        const side = rng() < 0.5 ? -1 : 1;
        const off = 4.2 + rng() * 4.5;            // 물가~둑
        const x = this.grStreamX(z) + side * off;
        if (Math.hypot(x, z) > this.arena - 3 || this.inWater(x, z)) continue;
        const h = 1.0 + rng() * 1.8;
        q.setFromAxisAngle(UP, rng() * Math.PI * 2);
        p.set(x, this.terrainHeight(x, z) - 0.05, z);
        s.set(h * (0.7 + rng() * 0.3), h, h * (0.7 + rng() * 0.3));
        m.compose(p, q, s); inst.setMatrixAt(n, m);
        const b = 0.8 + rng() * 0.3;
        col.setRGB(b * 0.85, b, b * 0.82); inst.setColorAt(n, col); // 촉촉한 청록빛 풀
        n++;
      }
      inst.count = n; inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.addChunked(inst);
    }
    // ---------- Layer C: 들꽃(풍성한 잔디 패치에 드문드문 — 화려함) ----------
    for (const name of ["flower_2", "flower_1"]) {
      if (this.destroyed || token !== this.grassToken || this.themeIndex !== 0) return;
      const tpl = await loadMergedTemplate(name);
      if (this.destroyed || token !== this.grassToken || this.themeIndex !== 0) return;
      if (!tpl) continue;
      const CAP = Math.round(650 * this.densK);
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: true });
      this.noOutline(mat); this.applyGrassWind(mat, 0.07); // 들꽃: 아주 약한 흔들림
      const inst = new THREE.InstancedMesh(tpl.geometry, mat, CAP);
      inst.receiveShadow = false; inst.castShadow = false; inst.frustumCulled = false;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
      let n = 0, tries = 0;
      while (n < CAP && tries < CAP * 12) {
        tries++;
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (this.arena - 6);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (this.inWater(x, z) || this.grPathDist(x, z) < 3 || r < 12) continue;
        if (this.fbm(x * 0.05 + 3, z * 0.05 - 2, 2) < 0.55) continue; // 잔디 풍성한 패치에만
        if (this.grSlope(x, z) > 0.45) continue;
        const h = 0.35 + rng() * 0.4;
        q.setFromAxisAngle(UP, rng() * Math.PI * 2);
        p.set(x, this.terrainHeight(x, z) - 0.03, z);
        s.set(h, h, h);
        m.compose(p, q, s); inst.setMatrixAt(n, m);
        n++;
      }
      inst.count = n; inst.instanceMatrix.needsUpdate = true;
      this.addChunked(inst);
    }
    // ---------- Layer D: 추가 잔디 종류(긴 잔디 / 넓은 잎 풀 / 숲속 이끼 식물) — 각 InstancedMesh 1개 ----------
    const tufts: { asset: string; cap: number; h: [number, number]; forest?: boolean; wind: number; tint: [number, number, number] }[] = [
      { asset: "grass_2", cap: 5200, h: [1.8, 3.2], wind: 0.22, tint: [0.72, 0.98, 0.56] }, // 긴 잔디
      { asset: "grass_1", cap: 3600, h: [0.8, 1.5], wind: 0.12, tint: [0.80, 0.96, 0.64] }, // 넓은 잎 풀
      { asset: "grass_4", cap: 3000, h: [0.5, 1.0], forest: true, wind: 0.06, tint: [0.56, 0.80, 0.52] }, // 숲속 이끼 식물(외곽 숲 바닥)
      { asset: "plant_2", cap: 2600, h: [0.7, 1.3], wind: 0.10, tint: [0.62, 0.90, 0.56] }, // 양치식물(넓은 잎)
      { asset: "plant_3", cap: 2200, h: [0.4, 0.9], forest: true, wind: 0.05, tint: [0.52, 0.78, 0.50] }, // 숲 뿌리식물/이끼덩이(나무 많은 외곽)
    ];
    if (this.realm) for (const tf of tufts) tf.cap = Math.round(tf.cap * this.densK); // 대형 맵: 같은 밀도 유지
    for (const tf of tufts) {
      if (this.destroyed || token !== this.grassToken || this.themeIndex !== 0) return;
      const tpl = await loadMergedTemplate(tf.asset);
      if (this.destroyed || token !== this.grassToken || this.themeIndex !== 0) return;
      if (!tpl) continue;
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true });
      this.noOutline(mat); this.applyGrassWind(mat, tf.wind);
      const inst = new THREE.InstancedMesh(tpl.geometry, mat, tf.cap);
      inst.receiveShadow = true; inst.castShadow = false; inst.frustumCulled = false;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
      let n = 0, tries = 0;
      while (n < tf.cap && tries < tf.cap * 8) {
        tries++;
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (this.arena - 4);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (this.inWater(x, z)) continue;
        if (this.grPathDist(x, z) < 3.2) continue;                               // 흙길 비움(겹침 방지)
        if (r < 12 && rng() > 0.3) continue;                                      // 시작 공간 성기게
        if (rng() > 1 - this.smoothstep(90, this.arena, r) * 0.7) continue;            // 거리 LOD
        const slope = this.grSlope(x, z);
        if (slope > 0.5 && rng() > this.smoothstep(0.85, 0.5, slope)) continue;   // 급경사 회피(바위 주변)
        // 밀도 분포: 숲 이끼는 외곽 숲, 그 외는 풍성한 잔디 패치에만(균일 배치 방지)
        if (tf.forest) { if (rng() > 0.15 + 0.85 * this.smoothstep(60, 130, r)) continue; }
        else if (this.fbm(x * 0.05 + 3, z * 0.05 - 2, 2) < 0.42) continue;
        const h = tf.h[0] + rng() * (tf.h[1] - tf.h[0]), w = 0.8 + rng() * 0.5;
        q.setFromAxisAngle(UP, rng() * Math.PI * 2);
        p.set(x, this.terrainHeight(x, z) - 0.05, z);
        s.set(w, h, w);
        m.compose(p, q, s); inst.setMatrixAt(n, m);
        const warm = this.fbm(x * 0.012 + 11, z * 0.012 - 7, 3), b = 0.8 + rng() * 0.3, jg = (rng() - 0.5) * 0.08;
        col.setRGB(b * (tf.tint[0] + warm * 0.1 + jg), b * (tf.tint[1] + jg), b * (tf.tint[2] + (1 - warm) * 0.1));
        inst.setColorAt(n, col);
        n++;
      }
      inst.count = n; inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.addChunked(inst);
    }
  }
  // 테마별 지면 커버(잔디/자갈/잉걸/결정). 각 항목 = InstancedMesh 1개(draw call 1). basic=발광(블룸).
  private groundCoverCfg(): { asset: string; count: number; tint: number; scale: [number, number]; basic?: boolean }[] {
    switch (this.themeIndex) {
      case 0: return [{ asset: "bl_grassblade", count: 88000, tint: 0xa4b48c, scale: [0.8, 1.5] }];                                   // 초원(스테이지 1): 숲 그늘의 차분한 풀색(형광 녹색 X) · 거리 LOD 타일
      case 1: return [{ asset: "bl_grassblade", count: 13000, tint: 0xc3a85c, scale: [0.55, 1.0] }, { asset: "bl_pebble", count: 9000, tint: 0xd8c48a, scale: [0.7, 1.5] }]; // 사막: 마른풀+모래자갈
      case 2: return [{ asset: "bl_grassblade", count: 6000, tint: 0xb6bcae, scale: [0.5, 0.9] }, { asset: "bl_pebble", count: 5500, tint: 0xe6edf4, scale: [0.6, 1.2] }];    // 설원: 성긴 마른풀+눈알갱이
      case 3: return [{ asset: "bl_ember", count: 3500, tint: 0xffffff, scale: [0.5, 1.1], basic: true }, { asset: "bl_pebble", count: 7000, tint: 0x3a2a22, scale: [0.5, 1.0] }]; // 용암: 빛나는 잉걸+검은돌
      case 4: return [{ asset: "bl_grassblade", count: 20000, tint: 0x7e8a62, scale: [0.9, 1.6] }];                                    // 늪: 어두운 잔디
      case 5: return [{ asset: "bl_shard", count: 3200, tint: 0xffffff, scale: [0.55, 1.2], basic: true }, { asset: "bl_pebble", count: 5500, tint: 0x6c7088, scale: [0.5, 1.0] }]; // 수정: 작은 결정+돌
      case 6: return [{ asset: "bl_grassblade", count: 20000, tint: 0xcabf78, scale: [0.85, 1.4] }, { asset: "bl_pebble", count: 5500, tint: 0x7c6a4e, scale: [0.5, 1.1] }];   // 고목: 마른풀+돌
      case 7: return [{ asset: "bl_grassblade", count: 14000, tint: 0xc2a868, scale: [0.55, 1.0] }, { asset: "bl_pebble", count: 10000, tint: 0x9a8260, scale: [0.6, 1.4] }];  // 황야: 마른풀+자갈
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
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * (this.arena - 4);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (this.inWater(x, z)) continue;
        if (this.themeIndex === 0 && (this.realm ? this.grPathDist(x, z) < 3.0 : meadowPathD(x, z) < 3.3)) continue; // 초원: 흙길·참배로엔 잔디 X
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
      this.addChunked(inst, 24, true); // 24m 칸(LOD 판정 세밀하게) + 중거리 밀도 줄이기
    }
  }
  // 테마별 Blender 지형 GLB 로드 후 절차적 지형 평면을 교체(없으면 폴백 유지)
  private async ensureTerrainModel() {
    if (this.themeIndex === 0) return; // 초원: Height Map 절차 지형 사용(GLB 지형과 물리 불일치 방지)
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
      case 0: return { big: [], deco: ["bl_grass_big", "bl_grass2", "bl_flowerpatch"] }; // 스테이지 1: 나무·바위는 절차적 고퀄 랜드마크가 담당(둥근 장난감 나무·원뿔 침엽수·회색 로우폴리 돌·빨간 버섯 제외)
      case 1: return { big: ["bl_dead1", "bl_rockbig2"], deco: ["bl_rock1", "bl_rock2", "bl_grass_dry"] };
      case 2: return { big: ["bl_dead2", "bl_rockbig1"], deco: ["bl_rock1", "bl_ice1"] };
      case 3: return { big: ["bl_deadbig1", "bl_dead2", "bl_rockbig2"], deco: ["bl_lava1", "bl_lavabig1", "bl_rock2"] };
      case 4: return { big: ["bl_dead1", "bl_bush1", "bl_rockbig1"], deco: ["bl_mushroom1", "bl_mushroom2", "bl_grass_big", "bl_bush2"] };
      case 5: return { big: ["bl_crystalbig1", "bl_crystaltall1", "bl_rockbig2"], deco: ["bl_crystal1", "bl_rock1"] };
      case 6: return { big: ["bl_deadbig1", "bl_dead1", "bl_dead2"], deco: ["bl_grass_big", "bl_rock1", "bl_mushroom1"] };
      case 7: return { big: ["bl_dead2", "bl_rockbig2", "bl_rockbig1"], deco: ["bl_rock1", "bl_rock2", "bl_grass_dry"] };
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
    this.clearPropGroup(pg);
    this.colliders = this.stageColliders.slice(); // 테마마다 재구성(스테이지 랜드마크 충돌체는 유지)
    const assets = this.themeAssets();
    const bigOk = useGLB && assets.big.some((n) => this.envCache.has(n));
    const decoOk = useGLB && assets.deco.some((n) => this.envCache.has(n));
    const rng = this.makeRng(0x7a0000 + this.themeIndex); // 시드 → 새로고침해도 동일 배치(스테이지1과 동일 원칙)
    // GLB 프롭은 개별 복제 대신 이름별 변환행렬을 모아 InstancedMesh로 그린다(프롭 600여 개 × 메시 수만큼이던 draw call → 종류 수만큼).
    const inst = new Map<string, THREE.Matrix4[]>();
    const tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();
    const place = (name: string, x: number, y: number, z: number, rotY: number, s: number) => {
      let arr = inst.get(name); if (!arr) { arr = []; inst.set(name, arr); }
      arr.push(new THREE.Matrix4().compose(tmpP.set(x, y, z), tmpQ.setFromAxisAngle(UP, rotY), tmpS.setScalar(s)));
    };
    // 큰 프롭 (넓어진 맵에 맞춰 밀도↑)
    for (let i = 0; i < (assets.big.length ? 80 : 0); i++) { // 랜드마크가 주인공 → 잡프롭 밀도↓(스테이지 1은 큰 GLB 프롭 없음)
      const a = rng() * Math.PI * 2, r = 8 + rng() * (this.arena - 12); const x = Math.cos(a) * r, z = Math.sin(a) * r; if (this.inWater(x, z) || this.stageField?.reserved(x, z, 2)) continue;      if (bigOk) {
        const name = assets.big[Math.floor(rng() * assets.big.length)]; if (!this.envCache.has(name)) continue; const s = this.envScale(name); const gy = this.terrainHeight(x, z);
        this.registerCollider(name, x, z, gy, s); place(name, x, gy - 0.15, z, rng() * Math.PI * 2, s); // 살짝 묻어 지면 접지
      } else {
        const obj = this.buildProp(); obj.scale.setScalar(0.8 + rng());
        obj.position.set(x, this.terrainHeight(x, z) - 0.15, z); obj.rotation.y = rng() * Math.PI * 2; pg.add(obj);
      }
    }
    // 바닥 장식
    for (let i = 0; i < (this.themeIndex === 0 ? 240 : 200); i++) {
      const a = rng() * Math.PI * 2, r = 4 + rng() * (this.arena - 8); const x = Math.cos(a) * r, z = Math.sin(a) * r; if (this.inWater(x, z)) continue;
      if (decoOk) {
        const name = assets.deco[Math.floor(rng() * assets.deco.length)]; if (!this.envCache.has(name)) continue; const s = this.envScale(name); const gy = this.terrainHeight(x, z);
        this.registerCollider(name, x, z, gy, s); place(name, x, gy - 0.08, z, rng() * Math.PI * 2, s);
      } else {
        const obj = this.buildGroundDeco(); obj.scale.setScalar(0.8 + rng() * 0.7);
        obj.position.set(x, this.terrainHeight(x, z) - 0.08, z); obj.rotation.y = rng() * Math.PI * 2; pg.add(obj);
      }
    }
    // 이름별 InstancedMesh 생성 — 템플릿 내부 각 메시의 상대 변환을 인스턴스 행렬에 곱해 원래 배치와 동일하게
    const rel = new THREE.Matrix4(), inv = new THREE.Matrix4(), tmpM = new THREE.Matrix4();
    for (const [name, mats] of inst) {
      const tpl = this.envCache.get(name); if (!tpl) continue;
      tpl.updateMatrixWorld(true); inv.copy(tpl.matrixWorld).invert();
      tpl.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        rel.multiplyMatrices(inv, m.matrixWorld);
        const im = new THREE.InstancedMesh(m.geometry, m.material, mats.length); im.name = name; // 이름 → 풀/꽃 등은 자동 충돌체에서 제외
        for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, tmpM.multiplyMatrices(mats[i], rel));
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = m.castShadow && !/grass|flower/.test(name); im.receiveShadow = m.receiveShadow; // 풀·꽃 장식의 그림자는 보이지 않을 만큼 작아 생략(그림자 패스 절감)
        im.computeBoundingSphere(); im.userData.sharedRes = true; // 지오메트리/재질은 envCache 템플릿과 공유 — 개별 dispose 금지
        pg.add(im);
      });
    }
    if (useGLB) {
      this.envStandardize(pg); // 프롭 리얼 PBR(툰X)
      // 검은 툰 아웃라인 제거 → 디테일 GLB가 매끈하게(스테이지1 히어로 프롭과 동일 처리)
      pg.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const mm = Array.isArray(m.material) ? m.material : [m.material]; for (const x of mm) if (x) x.userData.outlineParameters = { visible: false }; });
    }
  }
  // 맵 전체에 깔린 InstancedMesh(지면 커버·식생 수만 개)를 64m 타일로 나눠 envGroup에 추가 —
  // 하나로 두면 frustumCulled=false라 카메라 뒤·화면 밖까지 매 프레임 전부 그렸다. 타일별로 시야/그림자 절두체 컬링.
  // 지면 장식 타일 거리 컷: 플레이어에서 먼 타일은 통째로 숨긴다(맵 전체 120만~240만 삼각형의 대부분이 이것)
  private coverChunks: THREE.InstancedMesh[] = []; private coverT = 0;
  private updateCoverLod(dt: number) {
    if ((this.coverT -= dt) > 0) return; this.coverT = 0.25;
    const p = this.camera.position, pl = this.player.position, D = 70; // 카메라에서 타일의 가장 가까운 가장자리까지 70 이내만 그림
    for (const c of this.coverChunks) {
      const bs = c.boundingSphere; if (!bs) continue;
      const d = Math.hypot(bs.center.x - p.x, bs.center.z - p.z) - bs.radius * 0.7, vis = d < D;
      if (c.visible !== vis) c.visible = vis;
      // 지면 커버 LOD — 플레이어 주변 칸은 전부, 그 밖은 같은 잎을 35%만 그림(칸 안 순서가 무작위라 고르게 성겨짐 · 가짜 대역 없음)
      const full = c.userData.fullCount as number | undefined;
      if (vis && full) { const dp = Math.hypot(bs.center.x - pl.x, bs.center.z - pl.z) - bs.radius * 0.7, n = dp < 10 ? full : Math.max(1, Math.round(full * 0.35)); if (c.count !== n) c.count = n; }
    }
  }
  private addChunked(inst: THREE.InstancedMesh, tile = 64, thinLod = false) {
    const n = inst.count;
    if (n < 300) { this.envGroup.add(inst); return; }
    const buckets = new Map<number, number[]>();
    const m = new THREE.Matrix4(), col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      inst.getMatrixAt(i, m);
      const key = Math.floor((m.elements[12] + 512) / tile) * 4096 + Math.floor((m.elements[14] + 512) / tile);
      let b = buckets.get(key); if (!b) { b = []; buckets.set(key, b); } b.push(i);
    }
    for (const idx of buckets.values()) {
      const c = new THREE.InstancedMesh(inst.geometry, inst.material, idx.length);
      for (let k = 0; k < idx.length; k++) {
        inst.getMatrixAt(idx[k], m); c.setMatrixAt(k, m);
        if (inst.instanceColor) { inst.getColorAt(idx[k], col); c.setColorAt(k, col); }
      }
      c.instanceMatrix.needsUpdate = true; if (c.instanceColor) c.instanceColor.needsUpdate = true;
      c.castShadow = inst.castShadow; c.receiveShadow = inst.receiveShadow; c.renderOrder = inst.renderOrder; c.name = inst.name; c.customDepthMaterial = inst.customDepthMaterial;
      c.computeBoundingSphere(); c.frustumCulled = true;
      if (c.boundingSphere) c.boundingSphere.radius += 2; // 바람 셰이더 흔들림 여유
      this.envGroup.add(c);
      if (thinLod) { c.userData.fullCount = idx.length; c.count = Math.max(1, Math.round(idx.length * 0.35)); } // 처음엔 성기게 → 0.25초 안에 주변 칸만 전부
      if (!c.castShadow) this.coverChunks.push(c); // 지면 장식(풀·조약돌 등) — 거리 컷 대상
    }
    inst.dispose(); // 원본(분할 전) 인스턴스 버퍼는 GPU에 올라가지 않음
  }
  // ── 공간 타일링(시야·그림자 절두체 컬링) ─────────────────────────────────────
  // 재질별로 맵 전체를 한 메시로 합친 숲·유적·지형은 바운딩 구가 맵 전체라 화면/그림자 밖이어도 매 프레임 통째로 그려졌다
  // (어디서 보든 삼각형 ≈86만). 큰 병합 메시는 삼각형 중심 기준 TILE m 칸으로 인덱스만 나눠(정점 버퍼는 공유 → 메모리 거의 그대로)
  // 칸마다 컬링되게 하고, 맵 전체에 흩어진 대량 인스턴스(잎·들꽃·고사리·판석)는 칸별 InstancedMesh로 나눈다.
  private tileEnvironment(root: THREE.Object3D) {
    const TILE = 56, meshes: THREE.Mesh[] = [], insts: THREE.InstancedMesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh || !m.frustumCulled || m.userData.sharedRes || m.userData.noTile) return;
      if ((m as THREE.InstancedMesh).isInstancedMesh) { if ((m as THREE.InstancedMesh).count >= 150) insts.push(m as THREE.InstancedMesh); return; }
      const g = m.geometry, pos = g.attributes.position; if (!pos) return;
      const tris = (g.index ? g.index.count : pos.count) / 3; if (tris < 3000) return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const sc = m.getWorldScale(new THREE.Vector3()), R = (g.boundingSphere?.radius ?? 0) * Math.max(sc.x, sc.y, sc.z);
      if (R >= 60) meshes.push(m);
    });
    const v = new THREE.Vector3(), wpos = new THREE.Vector3();
    for (const m of meshes) {
      const g = m.geometry, pos = g.attributes.position, idx = g.index, n = idx ? idx.count : pos.count;
      m.updateWorldMatrix(true, false);
      const buckets = new Map<number, number[]>();
      for (let t = 0; t < n; t += 3) {
        const i0 = idx ? idx.getX(t) : t, i1 = idx ? idx.getX(t + 1) : t + 1, i2 = idx ? idx.getX(t + 2) : t + 2;
        wpos.set(0, 0, 0); for (const i of [i0, i1, i2]) wpos.add(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)); wpos.multiplyScalar(1 / 3);
        const k = (Math.floor(wpos.x / TILE) + 64) * 256 + (Math.floor(wpos.z / TILE) + 64);
        let b = buckets.get(k); if (!b) { b = []; buckets.set(k, b); } b.push(i0, i1, i2);
      }
      if (buckets.size < 2) continue;
      const parent = m.parent; if (!parent) continue;
      for (const list of buckets.values()) {
        const tg = new THREE.BufferGeometry();
        for (const name of Object.keys(g.attributes)) tg.setAttribute(name, g.attributes[name]); // 정점 버퍼 공유
        const maxI = list.reduce((a, b) => (b > a ? b : a), 0);
        tg.setIndex(new THREE.BufferAttribute(maxI > 65535 ? new Uint32Array(list) : new Uint16Array(list), 1));
        const bb = new THREE.Box3(); for (const i of list) bb.expandByPoint(v.fromBufferAttribute(pos, i));
        tg.boundingBox = bb; tg.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
        const tm = new THREE.Mesh(tg, m.material);
        tm.position.copy(m.position); tm.quaternion.copy(m.quaternion); tm.scale.copy(m.scale);
        tm.castShadow = m.castShadow; tm.receiveShadow = m.receiveShadow; tm.renderOrder = m.renderOrder; tm.name = m.name;
        tm.customDepthMaterial = m.customDepthMaterial; tm.userData = { ...m.userData, tileOf: true };
        parent.add(tm);
        if (m === this.terrainMesh) this.terrainTiles.push(tm);
      }
      parent.remove(m); // 원본 메시는 화면에서 제거(정점 버퍼는 타일들이 공유하므로 dispose하지 않음)
      if (m === this.terrainMesh) this.terrainMesh = this.terrainTiles[0];
    }
    const mm = new THREE.Matrix4(), col = new THREE.Color();
    for (const im of insts) {
      const parent = im.parent; if (!parent) continue;
      im.updateWorldMatrix(true, false);
      const buckets = new Map<number, number[]>();
      for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, mm); v.setFromMatrixPosition(mm).applyMatrix4(im.matrixWorld); const k = (Math.floor(v.x / TILE) + 64) * 256 + (Math.floor(v.z / TILE) + 64); let b = buckets.get(k); if (!b) { b = []; buckets.set(k, b); } b.push(i); }
      if (buckets.size < 2) continue;
      for (const list of buckets.values()) {
        const c = new THREE.InstancedMesh(im.geometry, im.material, list.length);
        list.forEach((src, k) => { im.getMatrixAt(src, mm); c.setMatrixAt(k, mm); if (im.instanceColor) { im.getColorAt(src, col); c.setColorAt(k, col); } });
        c.instanceMatrix.needsUpdate = true; if (c.instanceColor) c.instanceColor.needsUpdate = true;
        c.position.copy(im.position); c.quaternion.copy(im.quaternion); c.scale.copy(im.scale);
        c.castShadow = im.castShadow; c.receiveShadow = im.receiveShadow; c.renderOrder = im.renderOrder; c.name = im.name; c.customDepthMaterial = im.customDepthMaterial;
        c.userData = { ...im.userData, sharedRes: true }; // 지오메트리·재질은 원본과 공유 — 개별 dispose 금지
        c.computeBoundingSphere(); parent.add(c);
        if (!c.castShadow) this.coverChunks.push(c); // 그림자 없는 잔장식(들꽃·고사리·판석·갈대)은 거리 컷 대상
      }
      parent.remove(im); this.tileKeep.push(im); // 원본 인스턴스는 보관(지오메트리 소유자 — 맵 교체 때 함께 해제)
    }
  }
  private terrainTiles: THREE.Mesh[] = [];
  private tileKeep: THREE.InstancedMesh[] = [];
  // 환경 셰이더 예열 — 맵을 만든 직후(그리고 늦게 붙은 프롭이 생기면) 모든 환경 재질을 백그라운드 컴파일 후
  // 4×4 오프스크린에 한 번 그려(그림자·외곽선 패스 포함) 링크. 랜드마크가 처음 화면에 들어오는 순간의 멈춤 방지.
  private envWarmBusy = false;
  private warmEnvironment() {
    if (this.destroyed || this.envWarmBusy) return;
    this.envWarmBusy = true;
    const draw = () => {
      this.envWarmBusy = false; if (this.destroyed) return;
      const off: THREE.Object3D[] = [];
      this.envGroup.traverse((o) => { if (o.frustumCulled && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite)) { o.frustumCulled = false; off.push(o); } });
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.warmRT ??= new THREE.WebGLRenderTarget(4, 4));
      try { this.outline.render(this.scene, this.camera); } catch { /* 예열 실패는 무시(실제 등장 시 컴파일) */ }
      finally { this.renderer.setRenderTarget(prev); for (const o of off) o.frustumCulled = true; }
    };
    // 텍스처를 한 프레임에 하나씩 미리 올린 뒤 그린다 — 화면 밖 프롭 텍스처 수십 장이 이 한 번의 그리기에 몰려 수백 ms 멈추던 문제
    void Promise.all([this.compileFor(this.envGroup), this.preuploadTextures(this.envGroup)]).then(() => { if (!this.destroyed) this.touchPrograms(); }).then(draw, draw);
  }
  // 프롭 그룹 비우기 — 도형 폴백(개체마다 고유 지오메트리·재질)은 GPU 메모리에서 해제, 공유 GLB 리소스는 유지
  private clearPropGroup(pg: THREE.Group) {
    for (let i = pg.children.length - 1; i >= 0; i--) {
      const c = pg.children[i]; pg.remove(c);
      if (c.userData.sharedRes) { (c as THREE.InstancedMesh).dispose(); continue; }
      c.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.geometry?.dispose(); const mm = m.material; if (Array.isArray(mm)) mm.forEach((x) => x.dispose()); else mm?.dispose(); });
    }
  }
  // 테마 에셋 로드 후 프롭을 GLB로 배치 (데모/메뉴 배경·프리뷰에서도 로드). 에셋은 병렬 로드.
  // 하나도 로드되지 않으면(에셋 없음/네트워크 오류) 그때만 도형 폴백을 만든다.
  private async ensureEnvModels() {
    const token = ++this.envToken;
    const assets = this.themeAssets();
    const names = [...new Set([...assets.big, ...assets.deco])].filter((n) => !this.envCache.has(n));
    await Promise.all(names.map(async (n) => {
      try { const m = await loadEnvModel(n); if (m && !this.destroyed && token === this.envToken) this.envCache.set(n, m); } catch { /* skip */ }
    }));
    if (this.destroyed || token !== this.envToken) return; // 파괴/테마변경 시 중단
    const any = [...assets.big, ...assets.deco].some((n) => this.envCache.has(n));
    this.spawnProps(any);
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
    void this.prepareFirstFrame();
  }

  // ----- 셰이더 예열 -----
  // 셰이더는 처음 그릴 때 컴파일되는데, 윈도 크롬(D3D 변환)에선 프로그램 하나에 수십~수백 ms라 첫 화면에서 백여 개가
  // 한꺼번에 동기 컴파일되며 수 초간 멈췄다. → 첫 렌더 전에 compileAsync(KHR_parallel_shader_compile: 여러 스레드 병렬,
  // 메인 스레드 비차단)로 전부 컴파일해 두고, 그동안은 로딩 화면을 보여 준다.
  private ready = false;
  private async prepareFirstFrame() {
    const mark = (n: string) => { if (this.perfRec) performance.mark(`eng:${n}`); };
    const prog = (p: number, label: string) => { if (!this.destroyed) this.cb.onLoadProgress?.(Math.max(0, Math.min(1, p)), label); };
    let catalog: THREE.Group | null = null;
    try {
      mark("pre0");
      prog(0.3, t("셰이더를 벼리는 중")); // 여기까지(맵·지형 생성) 약 30%
      this.scene.updateMatrixWorld(true);
      catalog = this.warmCatalog();
      if (this.fxWarm) catalog.add(this.fxWarm.obj); // 전투 이펙트 재질 전종
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      // 진행 추적 — 셰이더(3) 30% · 영웅 10% · 맵 구성 10% · 몬스터 10%. 라벨은 아직 남은 일 중 앞선 것
      const envN = Math.max(1, this.envJobs.length);
      let sh = 0, hero = 0, env = this.envJobs.length ? 0 : envN, mob = 0; // 비동기 맵 작업이 없는 맵(투기장)은 처음부터 완료
      const step = () => prog(0.3 + (sh / 3) * 0.3 + hero * 0.1 + (env / envN) * 0.1 + mob * 0.1,
        sh < 3 ? t("셰이더를 벼리는 중") : !hero ? t("영웅을 깨우는 중") : env < envN ? t("전장을 세우는 중") : !mob ? t("몬스터를 깨우는 중") : t("빛과 그림자를 맞추는 중"));
      const track = (pr: Promise<unknown>, on: () => void) => pr.then(() => { on(); step(); });
      // 로딩 중에도 몬스터 예열 큐를 돌린다(평소엔 플레이 중에만 돎) — 한 번에 하나, 프레임 간격으로
      let pumping = !this.demo;
      void (async () => { while (pumping && !this.destroyed) { this.warmStep(true); await wait(16); } })();
      const all = Promise.all([
        track(this.compileFor(this.scene), () => sh++), track(this.compileFor(catalog), () => sh++), track(this.compilePostFx(), () => sh++),
        // 플레이어 실모델·맵 프롭(내려받기·컴파일)까지 기다려 시작 직후 모델 교체·컴파일 멈춤을 없앤다 — 늦으면 그대로 시작
        track(Promise.race([this.charModelP, wait(6000)]), () => { hero = 1; }),
        Promise.race([Promise.all(this.envJobs.map((j) => track(j, () => env++))), wait(7000)]),
        // 초반 몬스터 모델(로드+텍스처 업로드+셰이더) — 네트워크가 느리면 6초에서 끊고 시작(그 전 스폰은 절차적 몬스터)
        track(Promise.race([this.enemyEarlyP ?? Promise.resolve(), wait(6000)]), () => { mob = 1; }),
      ]);
      mark("pre1"); // 여기까지 = 컴파일 요청(동기)
      await Promise.race([all, wait(20000)]);
      pumping = false;
      if (this.destroyed) return;
      prog(0.9, t("빛과 그림자를 맞추는 중"));
      // 기다리는 동안 붙은 것(프롭·모델)까지 한 번 더 — 이미 컴파일된 재질은 즉시 통과
      this.scene.updateMatrixWorld(true);
      await Promise.race([this.compileFor(this.scene), wait(5000)]);
      mark("pre2"); // 병렬 컴파일 완료 대기
      prog(0.94, t("전장의 문을 여는 중"));
      this.envJobs = [];
    } catch { /* 예열 실패 — 그냥 첫 렌더에서 컴파일 */ }
    if (this.destroyed) return;
    // 남은 소수의 변형(그림자 깊이·후처리 패스)은 로딩 화면 뒤에서 한 번 실제로 그려 마무리
    // — 플레이 중 처음 나오는 것들(카탈로그)도 이때 플레이어 곁에 잠깐 세워 그림자 깊이 변형까지 만든다
    try {
      this.updateCamera(0);
      if (catalog) {
        const p = this.player.position; catalog.position.set(p.x, p.y, p.z);
        catalog.traverse((o) => { o.frustumCulled = false; });
        this.scene.add(catalog);
      }
      this.composer.render();
    } catch { /* 무시 */ }
    finally {
      if (catalog) { if (this.fxWarm) catalog.remove(this.fxWarm.obj); this.scene.remove(catalog); } // 재질은 해제하지 않음(프로그램 유지 — 마지막 사용 재질이 dispose되면 셰이더가 지워진다)
      if (this.fxWarm) { this.warmKeep.push(this.fxWarm.obj); this.fxWarm.release(); this.fxWarm = null; }
    }
    this.touchPrograms(); // 화면 밖이라 아직 한 번도 안 쓰인 프로그램의 '첫 사용' 동기 확인까지 로딩 화면 뒤에서
    // 실제 해상도로 몇 프레임 더 그려 둔다 — 첫 실제 프레임들에서 그래픽 드라이버가 늦게 만드는 상태(렌더 타깃·셰이더 변형)
    // 비용이 게임 화면이 아니라 로딩 화면 뒤에서 치러지게(배포판 측정: 시작 직후 수백 ms 프레임)
    for (let i = 0; i < 3 && !this.destroyed; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      try { this.updateCamera(0.016); this.composer.render(); } catch { /* 무시 */ }
    }
    if (this.destroyed) return;
    this.touchPrograms();
    mark("pre3");
    prog(1, t("전장의 문을 여는 중"));
    this.ready = true; this.lastT = performance.now();
    this.cb.onReady?.();
  }
  /**
   * 컴파일된 프로그램의 '첫 사용'(유니폼·속성 위치 조회 — GPU 프로세스와 동기 왕복)을 미리 해 둔다.
   * 컴파일이 끝났어도 처음 그리는 순간 이 왕복이 GPU 작업이 밀려 있으면 수십~수백 ms 걸려,
   * 시작 직후 화면에 처음 들어오는 프롭마다 끊겼다. 이미 한 번 쓴 프로그램은 즉시 통과.
   */
  private touchedPrograms = new WeakSet<object>();
  private touchPrograms() {
    for (const p of (this.renderer.info.programs ?? []) as unknown as { getUniforms(): unknown; getAttributes(): unknown }[]) {
      if (this.touchedPrograms.has(p)) continue;
      this.touchedPrograms.add(p);
      try { p.getUniforms(); p.getAttributes(); } catch { /* 무시 */ }
    }
  }
  /** obj 의 텍스처를 한 프레임에 하나씩 GPU 로 미리 올린다(큰 텍스처 업로드가 한 프레임에 몰려 끊기지 않게) */
  private async preuploadTextures(obj: THREE.Object3D) {
    const set = new Set<THREE.Texture>();
    obj.traverse((o) => {
      const m = (o as THREE.Mesh).material; if (!m) return;
      for (const mm of Array.isArray(m) ? m : [m]) for (const v of Object.values(mm)) if ((v as THREE.Texture)?.isTexture) set.add(v as THREE.Texture);
    });
    for (const t of set) {
      if (this.destroyed) return;
      const tp = this.renderer.properties.get(t) as { __version?: number };
      if (t.version === 0 || tp.__version === t.version || !t.image) continue; // 이미 GPU 에 있음(또는 아직 올릴 이미지 없음) — 프레임 낭비 없이 통과
      try { this.renderer.initTexture(t); } catch { /* 무시 — 실제 사용 때 업로드 */ }
      await new Promise((r) => requestAnimationFrame(r));
    }
  }
  /**
   * 플레이 중에 처음 등장하는 것들의 견본 — 첫 화면 장면엔 없어서 시작 예열에 안 잡히고, 등장 순간 셰이더 컴파일로 끊겼다.
   * 실제 생성 코드와 같은 그림자 설정으로 만든다(receive/castShadow 가 셰이더 변형을 가른다).
   */
  private warmCatalog(): THREE.Group {
    const g = new THREE.Group(); g.name = "warmCatalog";
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = false) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; g.add(m); };
    // 투사체(fire: 그림자 없음) · 회전 오브
    mesh(this.boltGeo, this.boltMat); mesh(this.arrowGeo, this.arrowMat); mesh(this.spreadGeo, this.spreadMat);
    mesh(this.boltGeo, this.laserMat); mesh(this.spreadGeo, this.flameMat); mesh(this.orbGeo, this.orbMat);
    // 픽업(dropPickup: 그림자 드리움)
    mesh(this.xpGeo, this.xpMat, true); mesh(this.goldGeo, this.goldMat, true); mesh(this.healGeo, this.healMat, true); mesh(this.magnetGeo, this.magnetMat, true);
    // 일반 몬스터(절차 템플릿 — spawnEnemy 와 같이 그림자 드리움. 드롭인 GLB 몬스터는 로드 시 prewarm)
    for (const k of Object.keys(this.templates)) { const t = this.templates[k].clone(true); t.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; }); g.add(t); }
    // 상자(spawnChest)
    for (const k of ["silver", "gold"] as const) { const c = this.buildChest(k); c.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; }); g.add(c); }
    // 특수 몬스터 소품·화살·보호막·바닥 예고선(정점 알파) — 처음 나오는 순간의 셰이더 컴파일 멈춤 방지
    { const P = this.pm(); for (const m of Object.values(P)) mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), m, true); }
    { const r = this.arrowRes(); mesh(r.geo, r.mat); }
    { const tmp = new THREE.Object3D(); this.addWardBubble({ obj: tmp, radius: 0.5 } as unknown as Enemy, true, 1); const b = tmp.children[0]; if (b) g.add(b); }
    { const n = this.teleLines.length; this.teleLine(0, 0, 0, 1, 2, 0.5, 0xff3a2a, 0.01); const t = this.teleLines.splice(n, 1)[0]; if (t) { this.scene.remove(t.mesh); g.add(t.mesh); } }
    if (this.survival && !this.trial) { // 생존 이벤트 구조물(제단·결계 고리)
      const a = this.buildAltar(0, 0), w = this.buildWard(0, 0); this.scene.remove(a.g); this.scene.remove(w.g); g.add(a.g, w.g);
    }
    return g;
  }
  /**
   * 후처리 패스(블룸·출력·그레이딩) 재질 — 장면 그래프 밖이라 compileFor(장면)에 안 잡힌다.
   * 각 패스 재질을 전체화면 사각형에 붙인 임시 장면으로, 그 패스가 실제로 그리는 대상(마지막 패스=화면, 나머지=버퍼) 기준 컴파일.
   */
  private compilePostFx(): Promise<unknown> {
    const r = this.renderer, jobs: Promise<unknown>[] = [], prev = r.getRenderTarget();
    // 실제 후처리가 쓰는 전체화면 삼각형과 같은 속성 구성(position + uv, 노멀 없음) — 노멀이 있으면 프로그램 키가 달라져 헛컴파일된다
    const quad = new THREE.BufferGeometry(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    quad.setAttribute("position", new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
    quad.setAttribute("uv", new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
    const passes = this.composer.passes.filter((p) => p.enabled);
    try {
      passes.forEach((p, i) => {
        const mats = new Set<THREE.Material>();
        for (const v of Object.values(p) as unknown[]) {
          if ((v as THREE.Material)?.isMaterial) mats.add(v as THREE.Material);
          else if (Array.isArray(v)) for (const x of v) if ((x as THREE.Material)?.isMaterial) mats.add(x as THREE.Material);
        }
        if (!mats.size) return;
        const s = new THREE.Scene(); for (const m of mats) s.add(new THREE.Mesh(quad, m));
        r.setRenderTarget(i === passes.length - 1 ? null : this.composer.readBuffer);
        jobs.push(r.compileAsync(s, cam));
      });
    } catch { /* 무시 — 첫 렌더에서 컴파일 */ }
    finally { r.setRenderTarget(prev); }
    return Promise.all(jobs).catch(() => {}).finally(() => quad.dispose());
  }
  /**
   * obj(장면 전체 또는 새로 붙일 객체)의 셰이더를 실제 렌더와 같은 조건으로 비동기 병렬 컴파일.
   * - 렌더타겟: 합성기 버퍼(선형·톤매핑 없음) — 화면 대상으로 컴파일하면 프로그램 키가 달라 실제 렌더 때 다시 컴파일된다
   * - 외곽선 패스 변형까지 포함
   */
  private compileFor(obj: THREE.Object3D): Promise<unknown> {
    const r = this.renderer, target = obj === this.scene ? null : this.scene;
    const prev = r.getRenderTarget(), jobs: Promise<unknown>[] = [];
    r.setRenderTarget(this.composer.readBuffer);
    try {
      jobs.push(r.compileAsync(obj, this.camera, target));
      jobs.push(this.outline.compile(obj, this.camera, target));
    } catch { /* 예열 실패는 무시(실제 등장 시 컴파일) */ }
    finally { r.setRenderTarget(prev); }
    return Promise.all(jobs).catch(() => {});
  }
  destroy() {
    this.destroyed = true;
    this.charAnim?.dispose(); this.charAnim = null;
    this.warmRT?.dispose(); this.warmRT = null; this.disposeEnvMap(); this.hitSpriteKeep.dispose(); this.warmQ = []; this.warmKeep = [];
    if (this.planetK) { const K = this.planetK; for (const r of [K.geo, K.crust, K.atmo, K.ringGeo, K.ring, K.debGeo, K.debMat, K.warn, K.beamGeo, K.beam]) r.dispose(); this.planetK = null; }
    cancelAnimationFrame(this.raf);
    this.unlockPointer();
    window.removeEventListener("keydown", this.bKeyDown); window.removeEventListener("keyup", this.bKeyUp); window.removeEventListener("resize", this.bResize);
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.bPDown); el.removeEventListener("pointermove", this.bPMove);
    window.removeEventListener("pointerup", this.bPUp); el.removeEventListener("wheel", this.bWheel);
    document.removeEventListener("pointerlockchange", this.bLock);
    this.statsEl?.remove(); this.statsEl = null;
    for (const n of this.fxNodes) n.remove(); this.fxNodes = [];
    for (const m of this.meteors) this.scene.remove(m.mesh); this.meteors = [];
    this.clearBossFx();
    this.vfx.dispose();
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
    // NaN/Inf 방화벽: 어떤 셰이더든 픽셀 하나라도 NaN(음수의 pow/sqrt, 0 벡터 normalize 등)을 내면
    // 블룸의 밉 블러가 그 값을 화면 전체로 번지게 해 3D 화면이 통째로 사라진다(컨테이너 배경만 보임 — 카메라를 돌리거나 줌해
    // 그 픽셀이 화면 밖으로 나가야 돌아옴). 블룸 입력(고휘도 추출) 단계에서 NaN/Inf 를 0 으로 걸러 번짐을 원천 차단한다.
    // (isnan 은 ANGLE 이 최적화에 지워지지 않게 에뮬레이션하고, clamp 는 D3D 에서 NaN→0 이라 이중 안전장치)
    {
      const hp = this.bloom.materialHighPassFilter, src = "vec4 texel = texture2D( tDiffuse, vUv );";
      if (hp.fragmentShader.includes(src)) {
        hp.fragmentShader = hp.fragmentShader.replace(src, src + "\n\t\t\ttexel = ( any( isnan( texel ) ) || any( isinf( texel ) ) ) ? vec4( 0.0 ) : clamp( texel, 0.0, 65000.0 );");
        hp.needsUpdate = true;
      } else console.warn("[bloom] 고휘도 추출 셰이더 형식이 바뀌어 NaN 방화벽을 넣지 못함 — three 업데이트 확인 필요");
    }
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    if (this.realm) this.composer.addPass(new ShaderPass(GradeShader)); // 대형 맵: 시네마틱 그레이딩
    else if (this.trial) { // 투기장: 그늘은 보랏빛·청록, 하이라이트는 노을빛 + 조금 짙은 비네트
      const gp = new ShaderPass(GradeShader); const u = gp.uniforms;
      u.uSat.value = 1.08; u.uCon.value = 1.08; u.uVig.value = 0.42;
      u.uShadow.value = new THREE.Vector3(0.9, 0.93, 1.1); u.uHigh.value = new THREE.Vector3(1.07, 0.99, 0.9);
      this.composer.addPass(gp);
    }
  }

  // ----- 입력 -----
  private onKey(e: KeyboardEvent, down: boolean) {
    if (!this.ready) return; // 로딩(셰이더 예열) 중엔 입력 무시 — ESC 로 일시정지된 채 시작하지 않게
    this.sfx.ensure();
    if (e.code === "Escape") { if (down) this.togglePause(); return; }
    if (e.code === "F3") { e.preventDefault(); if (down) this.toggleStats(); return; } // 개발용 FPS·draw call 계측 토글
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
  // 관리자 전용: 현재 스테이지 보스를 즉시 소환(이미 보스가 있거나 포탈 열림이면 무시).
  // 보스 GLB는 진입 후 비동기 순차 로드되므로, 로드 전에 눌러도 절차적 폴백이 아니라
  // 실제 3D 모델로 뜨도록 해당 보스 템플릿을 먼저 보장 로드한 뒤 스폰한다.
  // 이번에 나올 보스 정의: 오래 생존하기 10·20·30… 웨이브는 최종보스(1페이지), 그 외엔 스테이지 보스
  private nextBossDef(): StageBossDef {
    if (this.survival && this.chapter % 10 === 0) return FINAL_DEFS.final1;
    return STAGE_BOSS_DEFS[this.themeIndex] ?? STAGE_BOSS_DEFS[0];
  }
  async spawnBossNow(kindOverride?: string) {
    if (this.preview || this.boss || this.portal || this.destroyed) return;
    if (this.survival && !kindOverride) { // 오래 생존하기: 이번 웨이브 보스들(1~3마리 또는 최종보스)을 로드 완료 후 소환
      if (this.chapter % 10 === 0) await this.ensureBossTpl("final1");
      else { if (!this.survNextKinds) this.prepareSurvivalWave(); await Promise.all((this.survNextKinds ?? []).map((k) => this.ensureBossTpl(k))); }
      if (this.boss || this.portal || this.destroyed) return;
      this.spawnSurvivalWave(); this.nextBossTime = this.time + 9999; return;
    }
    const def = (kindOverride && FINAL_DEFS[kindOverride]) || this.nextBossDef();
    if (def && !this.bossTpls[def.kind]) {
      try { const t = await loadEnemyTemplate(`boss_${def.kind}`, false); if (t && !this.destroyed) { this.bossTpls[def.kind] = t; if (def.kind === "final1") this.warmPlanet(); } }
      catch (e) { console.warn(`[enemy-model] boss_${def.kind} 소환 전 로드 실패:`, e); }
    }
    if (def.kind === "final1" && !this.bossTpls.final2) { // 2페이지도 미리 로드(전환 시 끊김 방지)
      loadEnemyTemplate("boss_final2", false).then((t) => { if (t && !this.destroyed) this.bossTpls.final2 = t; }).catch(() => {});
    }
    if (this.boss || this.portal || this.destroyed) return;
    this.spawnBoss(def);
    this.nextBossTime = this.time + 9999;
  }

  /** DEV 전용: 현재 캐릭터의 전용 특성을 모두 lv까지 올린다(연출 검증용 — /fxdev) */
  devGrantTraits(lv = 3) { for (const t of traitsFor(this.ability)) for (let i = this.skills.raw(t.id); i < Math.min(lv, t.max); i++) this.skills.add(t.id); }
  chooseUpgrade(id: string) {
    if (this.mode !== "levelup") return; this.tutPicks++;
    if (this.tutorial) this.xpToNext = Math.max(this.xpToNext, 9999); // 훈련장: 카드는 한 번에 한 장만(남은 보석으로 연달아 레벨업하지 않게)
    this.applyUpgrade(id); this.mode = "playing"; this.lastT = performance.now(); this.tryLevelUp(); if (this.mode === "playing") this.lockPointer(); this.pushHud(); }
  togglePause() {
    const now = performance.now(); if (now - this.lastPauseToggle < 200) return; this.lastPauseToggle = now;
    if (this.mode === "playing") { this.mode = "paused"; this.unlockPointer(); this.cb.onPause(true); }
    else if (this.mode === "paused") this.resume();
  }
  resume() { if (this.mode !== "paused") return; this.tutResumes++; this.mode = "playing"; this.lastT = performance.now(); this.keys.clear(); this.joyX = 0; this.joyZ = 0; this.sprintHeld = false; this.cb.onPause(false); this.lockPointer(); }
  setSensitivity(v: number) { this.camSensitivity = Math.max(0.2, Math.min(3, v)); }
  getGold() { return this.gold; }
  getShopItems(): ShopItem[] { return this.shop.map((s) => ({ id: s.id, title: s.title, icon: s.icon, description: s.desc, cost: Math.round(s.base * (s.level + 1)), level: s.level, maxLevel: s.max })); }
  private pickCounts: Record<string, number> = {}; // 레벨업으로 고른 스탯 강화 id → 횟수
  /** 일시정지 화면용: 지금까지 얻은 버프(특성·스탯 강화·상점)와 현재 능력치 */
  getBuildInfo(): BuildInfo {
    const RANK: Record<Rarity, number> = { legendary: 0, epic: 1, rare: 2, common: 3 };
    const buffs: BuffInfo[] = [];
    // 캐릭터 전용 스킬 특성(전설 포함)
    // 특성 문구(traits.ts)는 표시할 때 번역 — 이미 번역돼 있으면 t() 는 그대로 돌려준다
    for (const td of traitsFor(this.ability)) {
      const lv = this.skills.raw(td.id); if (lv <= 0) continue;
      const evo = TRAIT_EVO[td.id], evolved = lv >= EVO_LV, active = ACTIVE_TRAITS.has(td.id);
      const over = Math.max(0, Math.min(lv, EVO_LV - 1) - td.base);
      const detail: BuffInfo["detail"] = [{ label: t("개요"), text: t(td.desc) }];
      detail.push({ label: t("고유 레벨"), text: lv >= td.base ? t("Lv{lv} / {base} (완성)", { lv: td.base, base: td.base }) : `Lv${lv} / ${td.base}` });
      if (over > 0) detail.push({ label: t("숙련 +{n}", { n: over }), text: active ? t("이 스킬 피해 +{a}% · 재사용 -{b}%", { a: 15 * over, b: 6 * over }) : t("기본 공격 피해 +{n}%", { n: 8 * over }), tone: "mastery" });
      if (evo) {
        if (evolved) detail.push({ label: t("각성"), text: `${t(evo.flavor)} — ${t(evoEffectText(td.id))}`, tone: "evo" });
        else detail.push({ label: t("Lv{n} 각성", { n: EVO_LV }), text: `${t(evo.title)}: ${t(evo.flavor)} — ${t(evoEffectText(td.id))}`, tone: "next" });
      }
      const tr = TRAIT_TRANS[td.id], transcended = lv >= TRANS_LV;
      if (tr) {
        if (lv === TRANS_LV - 1) detail.push({ label: t("초월 수련"), text: active ? t("이 스킬 피해 +{a}% · 재사용 -{b}%", { a: 20, b: 5 }) : t("기본 공격 피해 +{n}%", { n: 10 }), tone: "mastery" });
        if (transcended) detail.push({ label: t("초월"), text: `${t(tr.flavor)} — ${t(transEffectText(td.id))}`, tone: "trans" });
        else detail.push({ label: t("Lv{n} 초월", { n: TRANS_LV }), text: `${t(tr.title)}: ${t(tr.flavor)} — ${t(transEffectText(td.id))}`, tone: "next" });
      }
      const title = transcended && tr ? tr.title : evolved && evo ? evo.title : td.title;
      const desc = transcended && tr ? tr.flavor : evolved && evo ? evo.flavor : td.desc;
      buffs.push({ id: td.id, title: t(title), baseTitle: t(td.title), base: td.base, evolved, transcended, description: t(desc), icon: "✦", rarity: td.rarity, kind: "skill", stacks: lv, max: td.max, detail });
    }
    buffs.sort((a, b) => Number(!!b.transcended) - Number(!!a.transcended) || Number(!!b.evolved) - Number(!!a.evolved) || RANK[a.rarity] - RANK[b.rarity] || b.stacks - a.stacks);
    // 스탯 강화/상점 누적 효과 문구
    const pctUp = (base: number, n: number) => `+${Math.round((Math.pow(base, n) - 1) * 100)}%`;
    const total: Record<string, (n: number) => string> = {
      damage: (n) => t("전체 데미지 {v}", { v: pctUp(1.12, n) }), attack_speed: (n) => t("공격 속도 {v}", { v: pctUp(1.12, n) }), jump: (n) => t("점프력 {v}", { v: pctUp(1.15, n) }),
      double_jump: (n) => t("공중 점프 +{n}회", { n }), leg_transcend: (n) => t("전체 데미지 {v} · 최대 체력 +{hp}", { v: pctUp(1.3, n), hp: 60 * n }),
      s_hp: (n) => t("최대 체력 +{n}", { n: 30 * n }), s_dmg: (n) => t("전체 데미지 {v}", { v: pctUp(1.15, n) }), s_haste: (n) => t("공격 속도 {v}", { v: pctUp(1.12, n) }),
      s_speed: (n) => t("이동 속도 +{n}", { n: (0.8 * n).toFixed(1) }), s_magnet: (n) => t("획득 범위 +{n}", { n: 2 * n }), s_heal: (n) => t("체력 전체 회복 {n}회 사용", { n }),
    };
    // 레벨업 스탯 강화
    const statDefs: Record<string, { title: string; description: string; icon: string; rarity: Rarity; max: number }> = {
      ...Object.fromEntries(STAT_TRAITS.map((s) => [s.id, { ...s, max: this.ability === "onepunch" ? this.traitCap() : 0 }])),
      double_jump: { title: t("다단 점프"), description: t("공중에서 한 번 더 점프"), icon: "🪽", rarity: "epic", max: 2 },
      leg_transcend: { title: LEG_TRANSCEND.title, description: LEG_TRANSCEND.description, icon: LEG_TRANSCEND.icon, rarity: "legendary", max: 0 },
    };
    for (const [id, n] of Object.entries(this.pickCounts)) {
      const d = statDefs[id]; if (!d || n <= 0) continue;
      buffs.push({ id, title: d.title, description: d.description, icon: d.icon, rarity: d.rarity, kind: "stat", stacks: n, max: d.max,
        detail: [{ label: t("1회당"), text: d.description }, { label: t("누적 ×{n}", { n }), text: total[id]?.(n) ?? t("{n}회 적용", { n }) }] });
    }
    // 상점 구매
    for (const s of this.shop) if (s.level > 0) buffs.push({ id: s.id, title: s.title, description: s.desc, icon: s.icon, rarity: "common", kind: "shop", stacks: s.level, max: s.max >= 99 ? 0 : s.max,
      detail: [{ label: t("1회당"), text: s.desc }, { label: t("누적 ×{n}", { n: s.level }), text: total[s.id]?.(s.level) ?? t("{n}회 구매", { n: s.level }) }, ...(s.max < 99 && s.level < s.max ? [{ label: t("다음 구매"), text: `🪙 ${Math.round(s.base * (s.level + 1))}`, tone: "next" as const }] : [])] });

    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const m = this.skills.mods;
    const crit = m.crit + this.critBonus;
    const taken = this.dmgTakenMult * m.dmgTaken;
    const stats: StatInfo[] = [
      { key: "hp", label: t("체력"), value: `${Math.max(0, Math.round(this.hp))} / ${this.maxHp}`, up: this.maxHp > 100 },
      { key: "dmg", label: t("공격력"), value: pct(this.damageMult), up: this.damageMult > 1.001 },
      { key: "aspd", label: t("공격 속도"), value: pct(this.aspd()), up: this.aspd() > 1.001 },
      { key: "skill", label: t("스킬 피해"), value: pct(this.skills.skillMul), up: this.skills.skillMul > 1.001 },
      { key: "crit", label: t("치명타 확률"), value: `${Math.round(crit * 100)}%`, up: crit > 0 },
      { key: "cd", label: t("재사용 대기"), value: pct(this.skills.cdMul), up: this.skills.cdMul < 0.999 },
      { key: "taken", label: t("받는 피해"), value: pct(taken), up: taken < 0.999 },
      { key: "move", label: t("이동 속도"), value: this.moveSpeed.toFixed(1), up: this.moveSpeed > 8.01 },
      { key: "jump", label: t("점프"), value: t("{n}단 · {pct}", { n: this.maxJumps, pct: pct(this.jumpForce / 10) }), up: this.maxJumps > 1 || this.jumpForce > 10.01 },
      { key: "pickup", label: t("획득 범위"), value: this.pickupRange.toFixed(1), up: this.pickupRange > 4.51 },
    ];
    // 기본값이 아닐 때만 표시하는 부가 능력치
    if (this.lifesteal > 0) stats.push({ key: "ls", label: t("흡혈"), value: `${(this.lifesteal * 100).toFixed(1)}%`, up: true });
    if (this.regen > 0) stats.push({ key: "regen", label: t("체력 재생"), value: t("{n}/초", { n: this.regen.toFixed(1) }), up: true });
    if (this.killHeal > 0) stats.push({ key: "kh", label: t("처치 회복"), value: `+${this.killHeal}`, up: true });
    if (this.xpMult > 1.001) stats.push({ key: "xp", label: t("경험치 획득"), value: pct(this.xpMult), up: true });
    if (this.bossDmgMult > 1.001) stats.push({ key: "boss", label: t("보스 피해"), value: pct(this.bossDmgMult), up: true });
    if (m.pierce > 0) stats.push({ key: "pierce", label: t("관통"), value: `+${m.pierce}`, up: true });
    if (m.ricochet > 0) stats.push({ key: "rico", label: t("도탄"), value: `+${m.ricochet}`, up: true });
    // 공용 룬 스킬(깨어난 것만) — 지금 상태(준비·재사용 대기·중첩). 이름(runeSkills.ts)은 표시할 때 번역
    const rs = this.rs, N = RUNE_SKILL_NAME, ready = (sec: number) => (sec > 0 ? t("{n}초", { n: Math.ceil(sec) }) : t("준비"));
    if (rs.execute) stats.push({ key: "rs_ex", label: t(N.execute), value: `+${pct(rs.execute)}`, up: true });
    if (rs.undying) stats.push({ key: "rs_un", label: t(N.undying), value: this.rsUndyingUsed ? t("사용함") : t("대기"), up: !this.rsUndyingUsed });
    if (rs.desperate) stats.push({ key: "rs_de", label: t(N.desperate), value: `+${pct(rs.desperate)}`, up: this.rsRushOn });
    if (rs.frenzy) stats.push({ key: "rs_fr", label: t(N.frenzy), value: t("{n}/{max}중첩", { n: this.rsFrenzy, max: rs.frenzy }), up: this.rsFrenzy > 0 });
    if (rs.aegis) stats.push({ key: "rs_ae", label: t(N.aegis), value: ready(this.rsAegisT), up: this.rsAegisT <= 0 });
    if (rs.firstAid) stats.push({ key: "rs_fa", label: t(N.firstAid), value: ready(this.rsFirstAidT), up: this.rsFirstAidT <= 0 });
    return { buffs, stats };
  }
  buyShopItem(id: string): boolean { const it = this.shop.find((s) => s.id === id); if (!it || it.level >= it.max) return false; const cost = Math.round(it.base * (it.level + 1)); if (this.gold < cost) return false; this.gold -= cost; it.level++; it.apply(); this.sfx.play("coin"); this.pushHud(); return true; }

  // ----- 루프 -----
  private loop = (t: number) => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.ready) { this.lastT = t; return; } // 셰이더 예열 중(로딩 화면) — 게임 시간도 흐르지 않음
    const rawDt = (t - this.lastT) / 1000;
    let dt = rawDt; this.lastT = t; if (dt > 0.05) dt = 0.05; else if (dt < 0) dt = 0; // 첫 프레임 rAF 시각이 start() 시각보다 이를 수 있음(음수 dt → 게임 시간 역행 방지)
    const pr = this.perfRec, p0 = pr ? performance.now() : 0;
    if (this.mode === "playing") { this.update(dt); this.hudAccum += dt; if (this.hudAccum >= 0.1) { this.hudAccum = 0; this.pushHud(); } this.adaptQuality(rawDt); this.warmStep(); }
    const p1 = pr ? performance.now() : 0;
    if (this.statsEl || pr) this.renderer.info.reset(); // 프레임 시작 시 리셋 → 모든 패스 draw call 합산
    this.updateCamera(dt); this.composer.render();
    if (pr) { const p2 = performance.now(), r = this.renderer.info.render; pr.push({ t: this.time, upd: p1 - p0, ren: p2 - p1, gap: rawDt * 1000, calls: r.calls, tri: r.triangles, en: this.enemies.length, pr: this.prCur }); }
    if (this.statsEl) this.updateStats(dt);
  };
  /** DEV 계측: 프레임마다 갱신·렌더 시간(ms)·draw call 기록 */
  private perfRec: { t: number; upd: number; ren: number; gap: number; calls: number; tri: number; en: number; pr: number }[] | null = null;
  private autopilot = false;
  /** DEV 전용 — 자동 조종(배회) + 프레임 계측 시작. 실제 모델·스폰은 그대로(데모 모드와 다름). gap = 직전 프레임과의 실제 간격(ms) */
  devPerf(): { t: number; upd: number; ren: number; gap: number; calls: number; tri: number; en: number; pr: number }[] {
    this.autopilot = true; this.setGodMode(true); this.perfRec = [];
    return this.perfRec;
  }
  // 적응형 해상도 — 1.5초 평균 프레임시간이 길면(≈45fps 미만) pixelRatio를 0.125씩 낮추고, 충분히 빠르면(≈58fps 이상) 되돌림.
  private adaptQuality(rawDt: number) {
    if (rawDt <= 0 || rawDt > 0.25) return; // 탭 전환·일시정지 복귀 등 비정상 프레임 제외
    this.qSum += rawDt; this.qN++; this.qT += rawDt; if (this.qCool > 0) this.qCool -= rawDt;
    if (this.qT < 1.5) return;
    const avg = this.qSum / this.qN; this.qSum = 0; this.qN = 0; this.qT = 0;
    let next = this.prCur;
    if (avg > 1 / 45 && this.prCur > this.prMin) next = Math.max(this.prMin, this.prCur - 0.125);
    else if (avg < 1 / 58 && this.prCur < this.prMax && this.qCool <= 0) next = Math.min(this.prMax, this.prCur + 0.125);
    if (next === this.prCur) {
      // 해상도를 최저까지 내렸는데도 계속 느리면(저사양 GPU) 무거운 기능을 단계적으로 끔 — 한 번 내리면 그 판 동안 유지
      if (avg > 1 / 45 && this.prCur <= this.prMin && this.qCool <= 0) this.lowerQualityTier();
      return;
    }
    if (next < this.prCur) this.qCool = 6; // 낮춘 직후 곧바로 다시 올려 출렁이지 않게
    this.prCur = next;
    this.renderer.setPixelRatio(next); this.composer.setPixelRatio(next); this.resize();
  }
  // 1단계: MSAA 4x 끄기(HalfFloat 렌더타겟의 가장 큰 채움 비용) / 2단계: 그림자 맵 2048 → 1024
  private qTier = 0;
  private lowerQualityTier() {
    if (this.qTier >= 2) return;
    this.qTier++; this.qCool = 6;
    if (this.qTier === 1) {
      for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) { rt.samples = 0; rt.dispose(); } // 다음 사용 때 MSAA 없이 재생성
    } else {
      this.sun.shadow.mapSize.set(1024, 1024); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; // 다음 프레임에 새 크기로 재생성
    }
  }
  // 개발용 성능 계측 오버레이(F3) — FPS/draw call/삼각형. 그래픽 요소가 아닌 측정 도구.
  private toggleStats() {
    if (this.statsEl) { this.statsEl.remove(); this.statsEl = null; return; }
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;top:8px;left:50%;transform:translateX(-50%);z-index:50;padding:4px 10px;border-radius:6px;background:rgba(8,14,26,.72);color:#9ff0e0;font:12px/1.4 ui-monospace,monospace;pointer-events:none;white-space:nowrap";
    el.textContent = "FPS -- · draw -- · tri --";
    this.host.appendChild(el); this.statsEl = el;
  }
  private updateStats(dt: number) {
    const fps = dt > 0 ? 1 / dt : 0;
    this.fpsSmooth = this.fpsSmooth ? this.fpsSmooth * 0.9 + fps * 0.1 : fps;
    const r = this.renderer.info.render;
    this.statsEl!.textContent = `FPS ${this.fpsSmooth.toFixed(0)} · draw ${r.calls} · tri ${(r.triangles / 1000).toFixed(0)}k`;
  }
  private update(dt: number) {
    this.time += dt; if (this.invuln > 0) this.invuln -= dt; if (this.shootSfxCd > 0) this.shootSfxCd -= dt; if (this.hitTextCd > 0) this.hitTextCd -= dt;
    if (this.regen > 0 && this.hp > 0 && this.hp < this.maxHp) { // 재생의 룬
      this.hp = Math.min(this.maxHp, this.hp + this.regen * this.mod.heal * dt);
      if ((this.regenHudT -= dt) <= 0) { this.regenHudT = 0.5; this.pushHud(); }
    }
    this.updateRuneSkills(dt);
    if (this.demo || this.autopilot) this.demoPilot(dt);
    this.updatePlayer(dt); this.updateCoverLod(dt); this.updateSpawns(dt); this.updateWeapons(dt);
    this.updateProjectiles(dt); this.updateEnemies(dt); this.updateShocks(dt); this.updateBossFx(dt); this.updatePickups(dt);
    this.updateMobShots(dt); this.updateTeleLines(dt); this.updateSurvEvents(dt); // 특수 몬스터 화살·예고선 · 생존 이벤트
    if (this.wardMat) this.wardMat.uniforms.uT.value = this.time;
    this.updatePortal(dt); this.updateChests(dt); this.updateParticles(dt); this.updateRings(dt); this.updateSlashes(dt); this.updateHitTexts(dt);
    this.updateAbilities(dt);
    this.vfx.update(dt);
    if (this.cloudGroup) this.cloudGroup.rotation.y += dt * 0.004; // 구름 드리프트
    if (this.grWater) this.updateGrasslandWater(dt);               // 개울 물결/반짝임
    for (const f of this.realmAnim) f(this.time, dt);              // 대형 맵 애니메이션(수정·불꽃·섬·수면)
    if (this.ambPts) this.updateThemeParticles(dt);               // 테마별 환경 파티클
    if (this.autoJob) this.autoCollidePass(4);                   // 진행 중 스캔을 프레임당 4ms씩(끊김 방지)
    else if ((this.autoColT -= dt) <= 0) { this.autoColT = 1; this.autoCollidePass(4); } // 늦게 로드된 프롭 → 자동 충돌체(새 메시만)
    if (this.lavaUniforms) this.lavaUniforms.uTime.value = this.time; // 용암 흐름
    if (this.tutorial) this.updateTutorial(dt);
    if (this.hp <= 0 && !this.demo && !this.tutorial) this.endGame();
  }
  // ----- 공용 룬 스킬(lib/game/runeSkills.ts) -----
  /** 궁지의 질주: 체력이 낮으면 이동 속도 배율 */
  private rushMul(): number { const v = this.rs.desperate; return v && this.hp > 0 && this.hp <= this.maxHp * RS.desperateHp ? 1 + v : 1; }
  /** 실제 공격 속도 = 기본·강화 배율 × 전투 광란 중첩 */
  private aspd(): number { return this.fireRateMult * (1 + this.rsFrenzy * RS.frenzyPer); }
  private updateRuneSkills(dt: number) {
    if (this.rsFrenzyT > 0 && (this.rsFrenzyT -= dt) <= 0) this.rsFrenzy = 0; // 전투 광란: 마지막 처치 후 유지 시간이 끝나면 중첩 소멸
    if (this.rsAegisT > 0 && (this.rsAegisT -= dt) <= 0) { // 수호 결계: 다시 차오름
      const p = this.player.position; this.vfx.shockwave(p.x, p.y + 0.15, p.z, 1.6, 0xb48cff, { life: 0.45 });
    }
    if (this.rsFirstAidT > 0) this.rsFirstAidT -= dt;
    if (this.rs.desperate) { // 궁지의 질주: 켜지는 순간 알림 + 발동 중엔 발밑 잔상
      const on = this.rushMul() > 1, p = this.player.position;
      if (on && !this.rsRushOn) { this.spawnHitText(p.clone(), `${t(RUNE_SKILL_NAME.desperate)}!`, "#5ad7ff"); this.pushHud(); }
      else if (!on && this.rsRushOn) this.pushHud();
      this.rsRushOn = on;
      if (on && this.movingNow && Math.random() < 0.6) this.vfx.emit(p.x + (Math.random() - 0.5) * 0.6, p.y + 0.25, p.z + (Math.random() - 0.5) * 0.6, 0, 0.6, 0, { life: 0.45, size: 0.26, size1: 0.02, color: 0x5ad7ff, color1: 0x1a5aff, hdr: 1.8 });
    }
  }
  /** 수호 결계: 차 있으면 이번 피해를 막고 true */
  private runeAegisBlock(): boolean {
    if (!this.rs.aegis || this.rsAegisT > 0) return false;
    this.rsAegisT = this.rs.aegis; this.invuln = 0.5;
    const p = this.player.position;
    this.spawnHitText(p.clone(), t("결계!"), "#c8a8ff"); this.vfx.shockwave(p.x, p.y + 1, p.z, 2.6, 0xb48cff, { hot: 0xffffff, life: 0.5 });
    this.sfx.blip(980, 0.1, "triangle", 0.05); this.pushHud();
    return true;
  }
  /** 피해를 받은 직후 — 불굴의 의지(쓰러짐 방지) → 응급 치유(위험 체력 즉시 회복) */
  private runeAfterHurt() {
    const p = this.player.position;
    if (this.hp <= 0 && this.rs.undying && !this.rsUndyingUsed && !this.tutorial) {
      this.rsUndyingUsed = true; this.hp = this.maxHp * this.rs.undying; this.invuln = RS.undyingInvuln;
      this.announce(t(RUNE_SKILL_NAME.undying), "#3fe08a"); this.vfx.pillar(p.x, p.y, p.z, 1.4, 5, 0x3fe08a, { hot: 0xeaffef, life: 0.9 });
    }
    if (this.hp > 0 && this.rs.firstAid && this.rsFirstAidT <= 0 && this.hp <= this.maxHp * RS.firstAidHp && this.mod.heal > 0) {
      this.rsFirstAidT = RS.firstAidCd;
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * this.rs.firstAid * this.mod.heal);
      this.spawnHitText(p.clone(), `${t(RUNE_SKILL_NAME.firstAid)}!`, "#ff8fc4"); this.vfx.circle(p.x, p.y + 0.1, p.z, 2.2, 0xff6fb0, { hot: 0xffe0ef, life: 0.7 });
    }
  }
  /** HUD 표식용 상태 — 상태가 있는 스킬(불굴·질주·광란·결계·응급)만 */
  private runeHud(): RuneHud | null {
    const s = this.rs, h: RuneHud = {};
    if (s.undying) h.undying = !this.rsUndyingUsed;
    if (s.desperate) h.rush = this.rsRushOn;
    if (s.frenzy) h.frenzy = { n: this.rsFrenzy, max: s.frenzy };
    if (s.aegis) h.aegis = this.rsAegisT > 0 ? 1 - this.rsAegisT / s.aegis : 1;
    if (s.firstAid) h.firstAid = this.rsFirstAidT > 0 ? 1 - this.rsFirstAidT / RS.firstAidCd : 1;
    return Object.keys(h).length ? h : null;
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
    const spd = this.moveSpeed * (this.sprinting ? 1.7 : 1) * (this.playerSlowT > 0 ? 0.55 : 1) * this.rushMul(); // 보스 빙결 시 감속 · 궁지의 질주(룬)
    if (moving) {
      move.normalize();
      let step = spd * dt;
      // 경사도 기반 이동(전 스테이지): 오르막 감속 + 급경사 등반 제한(메사 절벽·화산·맵 끝 산자락) — 진행 방향 높이변화로 판정
      if ((this.heightmap || this.stageField) && step > 1e-4) {
        const curH = this.terrainHeight(this.player.position.x, this.player.position.z);
        const aheadH = this.terrainHeight(this.player.position.x + move.x * step, this.player.position.z + move.z * step);
        const slope = (aheadH - curH) / step;        // +오르막 / -내리막
        const MAX_CLIMB = 1.1;                        // 이보다 가파른 오르막은 못 오름(절벽) — 점프는 별도
        if (slope > MAX_CLIMB) step = 0;
        else if (slope > 0) step *= 1 - this.smoothstep(0, MAX_CLIMB, slope) * 0.65; // 최저 35% 속도
      }
      // 0.35m 이하로 나눠 이동하며 매 단계 충돌 해결 — 빠른 프레임/질주에도 얇은 벽을 건너뛰지 않음
      const nSub = Math.max(1, Math.ceil(step / 0.35));
      for (let k = 0; k < nSub; k++) {
        this.player.position.x += move.x * step / nSub; this.player.position.z += move.z * step / nSub;
        if (k < nSub - 1) this.resolveCollision(this.player.position.y);
      }
      this.moveSpeedNow = dt > 0 ? step / dt : 0;
      const maxR = this.arena - 2; const r = Math.hypot(this.player.position.x, this.player.position.z);
      if (r > maxR) { this.player.position.x *= maxR / r; this.player.position.z *= maxR / r; }
      const target = Math.atan2(move.x, move.z);
      this.playerAngle = this.lerpAngle(this.playerAngle, target, Math.min(1, 14 * dt));
    } else this.moveSpeedNow = 0;
    // 보이는 회전은 판정용 playerAngle 을 부드럽게 따라간다(정지 사격 시 적 쪽으로 홱 도는 스냅 제거)
    this.charRoot.rotation.y = this.lerpAngle(this.charRoot.rotation.y, this.playerAngle, Math.min(1, (moving ? 24 : 16) * dt));
    if (this.jumpQueued) {
      if (this.grounded) { this.velY = this.jumpForce; this.grounded = false; this.jumpsUsed = 1; this.sfx.play("jump"); this.tutJumps++; }
      else if (this.jumpsUsed < this.maxJumps) { this.velY = this.jumpForce * 0.95; this.jumpsUsed++; this.sfx.play("doubleJump"); this.tutJumps++; } // 2단(이상) 점프
    }
    this.jumpQueued = false; this.velY -= this.gravity * dt; this.jumpY += this.velY * dt;
    if (this.jumpY <= 0) {
      if (!this.grounded) { // 착지 먼지 + 낙하 강타 특성
        const lx = this.player.position.x, lz = this.player.position.z, ly = this.terrainHeight(lx, lz);
        this.vfx.shockwave(lx, ly, lz, 2.2, 0xe8dcc8, { life: 0.3, int: 0.7 }); this.vfx.smoke(lx, ly + 0.1, lz, 3, 0.8, 0x9a8f80, 1.2, 0.8);
        this.skills.onLand();
      }
      this.jumpY = 0; this.velY = 0; this.grounded = true; this.jumpsUsed = 0;
    }
    // 지형물 충돌: 수평 차단 + 바위 위 올라서기(support=상단 높이). footY=이전 프레임 발 높이
    const support = this.resolveCollision(this.player.position.y);
    { const mr = this.arena - 2, rr = Math.hypot(this.player.position.x, this.player.position.z); if (rr > mr) { this.player.position.x *= mr / rr; this.player.position.z *= mr / rr; } }
    const groundH = Math.max(this.terrainHeight(this.player.position.x, this.player.position.z), support);
    // 절대 높이 연속성 — 공중에서 지형물 위로 넘어가면(바닥이 솟음) 튀어오르지 않고 그 높이에 착지,
    // 지형물/절벽에서 걸어 내려가면(바닥이 꺼짐) 순간이동 대신 자연 낙하. 큰 변화(텔레포트·챕터 이동)는 무시.
    const dG = groundH - this.prevGroundH;
    if (Math.abs(dG) < 12) {
      if (!this.grounded && dG > 0) {
        this.jumpY -= dG;
        if (this.jumpY <= 0) { this.jumpY = 0; this.velY = 0; this.grounded = true; this.jumpsUsed = 0; this.skills.onLand(); }
      } else if (this.grounded && dG < -0.8) { // 0.8m 이상 턱(바위·지형물 가장자리, 절벽)에서만 낙하 — 일반 내리막은 지면을 따라감
        this.jumpY = -dG; this.velY = 0; this.grounded = false; this.jumpsUsed = Math.max(this.jumpsUsed, 1);
      }
    }
    this.prevGroundH = groundH;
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
      this.charAnim.setLocomotion(moving && this.grounded, this.moveSpeedNow);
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
    // 시네마틱(행성 낙하): 카메라를 뒤로 빼고 시선을 하늘 쪽으로 — 플레이어는 화면 아래에 유지
    this.cineW += ((this.time < this.cineUntil ? 1 : 0) - this.cineW) * (1 - Math.exp(-dt * 2.4));
    const cw = this.cineW > 0.002 ? this.cineW : 0;
    const pitch = this.camPitch + (Math.min(this.camPitch, 0.34) - this.camPitch) * cw, dist = this.camDist * (1 + 0.5 * cw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    this.camera.position.set(
      this.camTarget.x + dist * cp * Math.sin(this.camYaw),
      this.camTarget.y + dist * sp + 6 * cw,
      this.camTarget.z + dist * cp * Math.cos(this.camYaw)
    );
    // 벽/지형 통과 방지: 카메라를 아레나 안쪽 + 지면 위로 고정
    const camR = Math.hypot(this.camera.position.x, this.camera.position.z);
    const maxR = this.arena - 2.5;
    if (camR > maxR) { const f = maxR / camR; this.camera.position.x *= f; this.camera.position.z *= f; }
    const minY = this.terrainHeight(this.camera.position.x, this.camera.position.z) + 1.6;
    if (this.camera.position.y < minY) this.camera.position.y = minY;
    if (this.camShake > 0) { // 타격 임팩트 흔들림
      const k = this.camShake;
      this.camera.position.x += (Math.random() - 0.5) * k; this.camera.position.y += (Math.random() - 0.5) * k; this.camera.position.z += (Math.random() - 0.5) * k;
      this.camShake = Math.max(0, this.camShake - dt * 3.5);
    }
    if (cw > 0) this.camera.lookAt(this.camTarget.x, this.camTarget.y + 12 * cw, this.camTarget.z);
    else this.camera.lookAt(this.camTarget);
    // 태양(그림자)이 플레이어를 따라오도록
    if (this.trial) this.sun.position.copy(this.player.position).addScaledVector(TRIAL_SUN_DIR, 170); // 일식 방향의 낮은 해(그림자 범위는 buildTrialEnvironment)
    else if (this.realm) this.sun.position.set(this.player.position.x + 38, this.player.position.y + 34, this.player.position.z + 17); // 낮은 해 → 길고 극적인 그림자
    else this.sun.position.set(this.player.position.x + 24, this.player.position.y + 42, this.player.position.z + 18);
    this.sun.target.position.copy(this.player.position); this.sun.target.updateMatrixWorld();
  }

  // ----- 스폰 -----
  private updateSpawns(dt: number) {
    if (this.preview) { this.setupPreview(); return; } // DEV 프리뷰: 자동 스폰 대신 고정 배치
    if (this.tutorial) return; // 훈련장: 몬스터·상자는 단계마다 교관이 직접 꺼낸다(tutGo)
    if (!this.boss && !this.portal && this.time >= this.nextBossTime && !this.finalTransition) {
      if (this.survival) this.spawnSurvivalWave(); else this.spawnBoss(this.nextBossDef());
      this.nextBossTime = this.time + 9999;
    }
    if (this.time >= this.nextMiniTime && !this.portal) { this.spawnMiniBoss(); this.nextMiniTime = this.time + 40; }
    // 엘리트 고블린(실제 3D 모델) — 가끔 1마리씩, 최대 3마리
    if (this.goblinTpl && this.time >= this.nextGoblinTime && !this.portal && this.enemies.filter((e) => e.kind === "goblin_elite").length < 3) {
      this.spawnGoblinElite(); this.nextGoblinTime = this.time + 20 + Math.random() * 12;
    }
    if (this.time >= this.nextSilverChest && this.chests.length < 4) { const cr = Math.random(); if (cr < 0.70) this.spawnChest("silver"); else if (cr < 0.74) this.spawnChest("gold"); this.nextSilverChest = this.time + 24; }
    if (this.time >= this.nextMagnetDrop) { this.dropPickup(this.spawnPos(), "magnet", 1); this.nextMagnetDrop = this.time + 40; }
    // 대기 중인 스폰을 프레임당 최대 3마리씩 처리(한 프레임에 수십 마리를 생성하던 끊김 제거)
    for (let n = 0; n < 3 && this.spawnQueue > 0; n++) { this.spawnQueue--; if (this.enemies.length < this.maxEnemies) this.spawnEnemy(); }
    this.spawnTimer -= dt; if (this.spawnTimer > 0) return;
    // 오래 생존하기: 시간이 지날수록 스폰 간격 단축(최소 0.4초)
    this.spawnTimer = (this.survival ? Math.max(0.4, this.spawnInterval - this.time / 900) : this.spawnInterval) * this.evSpawnK; // 혈월·저주: 더 자주
    const room = this.maxEnemies - this.enemies.length - this.spawnQueue;
    if (room <= 0) return;
    const bonus = Math.floor(this.time / 18);
    this.spawnQueue += Math.min(Math.round((this.enemiesPerWave + bonus) * this.mod.spawn), room);
  }
  private chapterMul() { return 1 + (this.chapter - 1) * 0.45; }
  private spawnPos(): THREE.Vector3 {
    const a = Math.random() * Math.PI * 2, radius = this.spawnMin + Math.random() * (this.spawnMax - this.spawnMin);
    let x = this.player.position.x + Math.cos(a) * radius, z = this.player.position.z + Math.sin(a) * radius;
    const r = Math.hypot(x, z); if (r > this.arena - 2) { const f = (this.arena - 2) / r; x *= f; z *= f; }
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
  // 리깅 모델 복제 — 스킨 메시의 경계 구/상자는 템플릿에서 한 번만 계산해 복제본에 복사한다.
  // (three 는 스킨 메시가 처음 컬링·상자 계산될 때 정점마다 뼈 변환을 적용해 구하는데, 적이 새로 나올 때마다 이게 돌아
  //  플레이 초반 수백 ms 끊김의 큰 몫이었다. 자세 변화 여유로 반경을 30% 키움)
  private rigClone(root: THREE.Object3D): THREE.Object3D {
    const c = skeletonClone(root);
    const src: THREE.SkinnedMesh[] = [], dst: THREE.SkinnedMesh[] = [];
    root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) src.push(o as THREE.SkinnedMesh); });
    c.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) dst.push(o as THREE.SkinnedMesh); });
    if (src.length === dst.length) for (let i = 0; i < src.length; i++) {
      const s = src[i];
      if (!s.userData.bvReady) { s.computeBoundingBox(); s.computeBoundingSphere(); if (s.boundingSphere) s.boundingSphere.radius *= 1.3; if (s.boundingBox) s.boundingBox.expandByScalar(s.boundingSphere ? s.boundingSphere.radius * 0.15 : 0); s.userData.bvReady = true; }
      if (s.boundingSphere) dst[i].boundingSphere = s.boundingSphere.clone();
      if (s.boundingBox) dst[i].boundingBox = s.boundingBox.clone();
    }
    return c;
  }
  // EnemyTemplate(유닛 키 리깅 모델)로 스켈레탈 애니 인스턴스 생성 — 걷기(run) 루프 + 접촉 시 attack 1회.
  private makeAnimatedClone(tpl: EnemyTemplate, skillClips: (THREE.AnimationClip | null)[] = [], extra: { run?: THREE.AnimationClip | null; slam?: THREE.AnimationClip | null } = {}): { obj: THREE.Group; mats: THREE.MeshStandardMaterial[]; model: NonNullable<Enemy["model"]> } {
    const obj = this.rigClone(tpl.root) as THREE.Group;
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
    const skills = skillClips.map((c) => mk(c, false));
    const run = mk(extra.run ?? null, true), slam = mk(extra.slam ?? null, false);
    walk?.play();
    const model: NonNullable<Enemy["model"]> = { mixer, walk, attack, skill: skills[0] ?? null, skills, attacking: false, skilling: false, run, slam, loco: walk };
    // 1회성 동작(공격/슬램/스킬)이 끝나면 현재 이동 클립(걷기/달리기)으로 부드럽게 복귀
    const back = (a: THREE.AnimationAction) => { a.fadeOut(0.25); const l = model.loco ?? walk; l?.reset().setEffectiveWeight(1).fadeIn(0.25).play(); };
    mixer.addEventListener("finished", (e: { action?: THREE.AnimationAction }) => {
      if ((e.action === attack || (slam && e.action === slam)) && model.attacking) { model.attacking = false; back(e.action!); }
      if (e.action && e.action === model.skill && model.skilling) { model.skilling = false; back(e.action); }
    });
    return { obj, mats, model };
  }
  // forceId/at: 보스 소환 등으로 특정 몬스터를 특정 위치에 생성(엘리트 X)
  private spawnEnemy(forceId?: string, at?: { x: number; z: number }) {
    // 가중치 추첨(특수 몬스터는 드물게) — 동시 상한을 넘은 특수 몬스터는 후보에서 뺀다
    const avail = this.enemyTypes.filter((t) => this.time >= t.minTime && (!t.cap || this.enemies.reduce((n, e) => n + (e.kind === t.id ? 1 : 0), 0) < t.cap));
    let type = forceId ? this.enemyTypes.find((t) => t.id === forceId) : undefined;
    if (!type && !forceId) { const W = avail.reduce((s, t) => s + (t.weight ?? 1), 0); let r = Math.random() * W; for (const t of avail) { r -= t.weight ?? 1; if (r <= 0) { type = t; break; } } type ??= avail[avail.length - 1]; }
    if (!type) return;
    const def = SPECIAL_BY_ID[type.id], vis = type.base ?? type.id; // 특수 몬스터: 기존 모델(vis)을 빌려 씀
    const elite = !forceId && this.time > 25 && Math.random() < 0.08 * this.mod.elite;
    const p = at ?? this.spawnPos();
    const hpScale = (1 + this.time / 70) * this.chapterMul();
    const scale = type.scale * (elite ? 1.5 : 1);
    // 드롭인: public/models/enemies/<id>/ 에 GLB가 있으면 그 모델로, 없으면 절차적 도형으로 폴백.
    // 유닛 키로 로드되므로 해당 몬스터의 원래(절차적) 높이에 자동 맞춤 → 네 모델을 아무 크기로 넣어도 됨.
    const tpl = this.enemyTpls[vis];
    // 오브젝트 풀: 같은 종류(GLB/절차 구분)의 렌더 리소스가 남아 있으면 재사용 → 스폰 순간 끊김 제거
    const key = `${type.id}|${tpl ? "glb" : "proc"}`;
    let res = this.enemyPool.get(key)?.pop();
    if (res) this.resetPooled(res);
    else {
      if (tpl) { const a = this.makeAnimatedClone(tpl); res = { key, obj: a.obj, mats: a.mats, parts: {}, model: a.model, meshes: [] }; }
      else { const c = this.cloneModel(vis); res = { key, obj: c.obj, mats: c.mats, parts: c.parts, model: undefined, meshes: [] }; }
      if (def) this.dressSpecial(def.id, res.obj, res.mats, !!tpl, tpl ? 1 : (this.enemyModelH[vis] ?? 1.8)); // 소품·색(풀에 그대로 남아 재사용)
      for (const m of res.mats) { m.userData.be0 = m.userData.be; m.userData.bi0 = m.userData.bi; } // 원래 발광값(엘리트 색 복원용)
      res.obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) res!.meshes.push(o as THREE.Mesh); });
    }
    const { obj, mats, parts, model } = res;
    obj.scale.setScalar(tpl ? scale * (this.enemyModelH[vis] ?? 1.8) * MONSTER_SCALE : scale);
    obj.position.set(p.x, this.terrainHeight(p.x, p.z) + type.yOffset, p.z);
    for (const m of res.meshes) m.castShadow = true;
    // 정예: 접두어 1개(오래 버틸수록 2개까지) — 접두어 색으로 빛난다
    const affix: AffixId[] = [];
    if (elite) {
      const pool = AFFIXES.map((a) => a.id); affix.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      if (this.time > 300 && Math.random() < 0.3) affix.push(pool[Math.floor(Math.random() * pool.length)]);
      const c = AFFIX_BY_ID[affix[0]].color;
      for (const m of mats) { m.emissive.setHex(c); m.emissiveIntensity = 0.24; m.userData.be = c; m.userData.bi = 0.24; } // 은은하게(형체가 단색 덩어리로 뭉개지지 않게) — 구분은 접두어 입자가 맡음
    }
    this.scene.add(obj);
    const hp = type.hp * hpScale * (elite ? 4 : 1) * this.enemyPowerMul * this.evHpMul;
    const baseName = def?.name ?? KIND_NAME[type.id] ?? type.id;
    const e: Enemy = {
      pooled: res, meshes: res.meshes, shadowOn: true, animAcc: 0,
      id: this.enemyUid++, obj, kind: type.id, isBoss: false, isElite: elite, scale, yOffset: type.yOffset,
      hp, maxHp: hp, speed: type.speed * (elite ? 0.9 : 1) * (affix.includes("haste") ? 1.55 : 1) * this.evSpdMul, radius: 0.6 * scale, damage: type.damage * (elite ? 1.5 : 1) * this.chapterMul() * this.enemyPowerMul,
      contactCd: 0, orbitCd: 0, phase: Math.random() * Math.PI * 2, flash: 0, flashMats: mats, parts,
      knock: new THREE.Vector3(), xp: type.xp * (elite ? 5 : 1), gold: type.gold * (elite ? 6 : 1),
      name: elite ? eliteName(affix.map((a) => AFFIX_BY_ID[a].name), baseName) : baseName, bossTimer: 0, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(), slammed: false, phase2: false,
      isMini: false, dropsKey: false, stun: 0, slow: 0, model,
      special: def?.id, aiS: 0, aiT: 1 + Math.random() * 1.6, affix: affix.length ? affix : undefined,
    };
    this.enemies.push(e);
    this.modEnemy(e);
    if (affix.includes("ward")) { e.wardMax = e.ward = e.maxHp * 0.5; e.wardT = 0; this.addWardBubble(e, !!tpl, tpl ? 1 : (this.enemyModelH[vis] ?? 1.8)); }
  }

  // ======================= 특수 몬스터 · 정예 접두어 · 생존 이벤트 (데이터: lib/game/mobs.ts) =======================
  // 소품 재질 — 색은 정점색으로 굽고(부품 여러 개 = 메시 1개), 발광 부품만 따로(그림자·외곽선 없음 → 몬스터당 draw call 1~2회 추가)
  private propMats: Record<"vc" | "ember" | "venom" | "gold", THREE.MeshStandardMaterial> | null = null;
  private pm() {
    if (this.propMats) return this.propMats;
    const S = (o: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(o); this.noOutline(m); return m; };
    return (this.propMats = {
      vc: S({ vertexColors: true, roughness: 0.62, metalness: 0.18 }),
      gold: S({ color: 0xffd060, emissive: 0xffa020, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.7 }),
      ember: S({ color: 0xffb070, emissive: 0xff4a10, emissiveIntensity: 2.4, roughness: 0.4 }),
      venom: S({ color: 0x9cff9a, emissive: 0x2aff5a, emissiveIntensity: 2.2, roughness: 0.3 }),
    });
  }
  /** 소품 부품들(비율 좌표, 각자 변환 적용됨)을 색을 구워 하나의 메시로 */
  private bakeProp(parts: [THREE.BufferGeometry, number][], mat?: THREE.Material): THREE.Mesh {
    const list = parts.map(([g, hex]) => {
      const ng = g.index ? g.toNonIndexed() : g; if (ng !== g) g.dispose();
      for (const k of Object.keys(ng.attributes)) if (k !== "position" && k !== "normal") ng.deleteAttribute(k);
      if (!ng.attributes.normal) ng.computeVertexNormals();
      const c = new THREE.Color(hex), n = ng.attributes.position.count, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      ng.setAttribute("color", new THREE.BufferAttribute(arr, 3)); return ng;
    });
    const merged = mergeGeometries(list, false) ?? list[0]; for (const g of list) if (g !== merged) g.dispose();
    return new THREE.Mesh(merged, mat ?? this.pm().vc);
  }
  private findBoneIn(root: THREE.Object3D, names: string[]): THREE.Object3D | null {
    for (const n of names) { let f: THREE.Object3D | null = null; root.traverse((o) => { if (!f && (o as THREE.Bone).isBone && o.name.replace(/[^a-zA-Z]/g, "").toLowerCase().endsWith(n)) f = o; }); if (f) return f; }
    return null;
  }
  /**
   * 소품 부착 — 위치·회전은 '모델 키 = 1' 비율 좌표(+Z 정면, +X 왼쪽, 발 = 0)로 적는다. H = obj 로컬 단위의 모델 키(GLB 1, 절차 ≈1.8).
   * 뼈(몸통)가 있으면 그 뼈에 달아 걷기 동작을 따라가고, 정적 GLB 는 정규화된 inner(절차 흔들림이 적용되는 노드)에 단다.
   */
  private attachProp(obj: THREE.Object3D, prop: THREE.Object3D, pos: [number, number, number], rot: [number, number, number], H: number, glb: boolean, bones: string[] = []) {
    obj.updateMatrixWorld(true);
    const parent = (glb && bones.length ? this.findBoneIn(obj, bones) : null) ?? (glb ? obj.children[0] ?? obj : obj);
    const M = new THREE.Matrix4().compose(new THREE.Vector3(pos[0] * H, pos[1] * H, pos[2] * H), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])), new THREE.Vector3(H, H, H));
    new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(obj.matrixWorld).multiply(M).decompose(prop.position, prop.quaternion, prop.scale);
    prop.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = false; o.frustumCulled = false; } }); // 작은 소품은 그림자 생략(그림자 패스 draw call 절약)
    parent.add(prop);
  }
  /** 특수 몬스터 외형 — 몸 색 + 역할을 읽히게 하는 소품(활·화살통 / 불씨 핵 / 거대 방패·투구 깃 / 해골 지팡이) */
  private dressSpecial(kind: SpecialKind, obj: THREE.Object3D, mats: THREE.MeshStandardMaterial[], glb: boolean, H: number) {
    const P = this.pm();
    const tint = (r: number, g: number, b: number, em = 0, ei = 0) => { const k = new THREE.Color(r, g, b); for (const m of mats) { m.color.multiply(k); if (em) { m.emissive.setHex(em); m.emissiveIntensity = ei; m.userData.be = em; m.userData.bi = ei; } } };
    // 부품 변환: 비율 좌표의 위치·회전(YXZ)으로 미리 옮겨 둔 뒤 하나로 굽는다
    const at = (g: THREE.BufferGeometry, pos: [number, number, number], rot: [number, number, number]) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])), new THREE.Vector3(1, 1, 1)));
    const C = { wood: 0x5a3a22, bone: 0xd8cfb8, leather: 0x3a2618, iron: 0x3c4048, bronze: 0xa06c34, crest: 0x9a1a1a };
    const TORSO = ["spine2", "spine1", "spine"], Z: [number, number, number] = [0, 0, 0];
    if (kind === "archer") {
      tint(0.74, 0.8, 0.7, 0x0e2a12, 0.35);
      const R = 0.3, arc = Math.PI * 0.86, bp: [number, number, number] = [0.2, 0.52, 0.16], br: [number, number, number] = [0, -Math.PI / 2, 0.18], qp: [number, number, number] = [-0.08, 0.6, -0.13], qr: [number, number, number] = [-0.25, 0, 0.4];
      const parts: [THREE.BufferGeometry, number][] = [
        [at(new THREE.TorusGeometry(R, 0.016, 5, 20, arc).rotateZ(-arc / 2), bp, br), C.wood],
        [at(new THREE.CylinderGeometry(0.004, 0.004, 2 * R * Math.sin(arc / 2), 4).translate(R * Math.cos(arc / 2), 0, 0), bp, br), C.bone],
        [at(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 6).translate(R, 0, 0), bp, br), C.leather],
        [at(new THREE.CylinderGeometry(0.055, 0.045, 0.34, 8), qp, qr), C.leather],
      ];
      for (let i = 0; i < 4; i++) { const a = i * 1.6; parts.push([at(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 4).translate(Math.cos(a) * 0.022, 0.24, Math.sin(a) * 0.022), qp, qr), C.wood], [at(new THREE.ConeGeometry(0.018, 0.05, 4).rotateX(Math.PI).translate(Math.cos(a) * 0.022, 0.31, Math.sin(a) * 0.022), qp, qr), C.crest]); }
      this.attachProp(obj, this.bakeProp(parts), Z, Z, H, glb, TORSO);
    } else if (kind === "bomber") {
      tint(1.0, 0.5, 0.36, 0xff3a0a, 0.55);
      const core = new THREE.Group();
      core.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), P.ember));
      const spikes: [THREE.BufferGeometry, number][] = [];
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; spikes.push([new THREE.ConeGeometry(0.035, 0.14, 4).rotateZ(-Math.PI / 2).rotateY(-a).translate(Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17), C.iron]); }
      core.add(this.bakeProp(spikes));
      this.attachProp(obj, core, [0, 0.3, 0.04], Z, H, glb);
    } else if (kind === "shield") {
      tint(0.52, 0.56, 0.68);
      // GLB 기사의 원래 방패(왼손)를 탑실드 크기로 키운다 — 손을 따라 움직이는 진짜 '들고 있는' 방패
      let grown = false;
      obj.traverse((o) => { if (o.name === "propPivot" && o.parent && o.parent.name.replace(/[^a-zA-Z]/g, "").toLowerCase().endsWith("lefthand")) { o.scale.multiplyScalar(2.1); grown = true; } });
      if (!grown) { // 절차 기사/방패 없음 → 몸 앞 왼쪽에 큰 방패
        const s = new THREE.Shape(); s.moveTo(-0.2, -0.3); s.lineTo(0.2, -0.3); s.lineTo(0.2, 0.16); s.quadraticCurveTo(0.2, 0.32, 0, 0.34); s.quadraticCurveTo(-0.2, 0.32, -0.2, 0.16); s.lineTo(-0.2, -0.3);
        const sp: [number, number, number] = [0.2, 0.42, 0.24];
        this.attachProp(obj, this.bakeProp([[at(new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }), sp, Z), C.iron], [at(new THREE.SphereGeometry(0.07, 10, 8, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0.02, 0.04), sp, Z), C.bronze]]), Z, Z, H, glb, TORSO);
      }
      // 투구 위 붉은 깃(멀리서도 방패 기사로 읽힘)
      const crest: [THREE.BufferGeometry, number][] = [];
      for (let i = 0; i < 5; i++) crest.push([new THREE.BoxGeometry(0.02, 0.09 - Math.abs(i - 2) * 0.012, 0.05).translate(0, 0.97 + 0.045, (i - 2) * 0.045 - 0.01), C.crest]);
      this.attachProp(obj, this.bakeProp(crest), Z, Z, H, glb, ["head"]);
    } else if (kind === "shaman") {
      tint(0.7, 1.0, 0.66, 0x0a3a12, 0.3);
      const sp: [number, number, number] = [-0.24, 0.02, 0.1], sr: [number, number, number] = [0.05, 0, -0.1];
      const staff: [THREE.BufferGeometry, number][] = [
        [at(new THREE.CylinderGeometry(0.014, 0.02, 0.9, 6).translate(0, 0.45, 0), sp, sr), C.wood],
        [at(new THREE.SphereGeometry(0.06, 10, 8).scale(1, 1.1, 1.2).translate(0, 0.93, 0), sp, sr), C.bone],
      ];
      for (const sg of [-1, 1]) staff.push([at(new THREE.ConeGeometry(0.012, 0.09, 4).rotateZ(sg * 0.7).translate(sg * 0.05, 0.97, 0), sp, sr), C.bone]);
      const g = new THREE.Group(); g.add(this.bakeProp(staff));
      g.add(new THREE.Mesh(at(new THREE.SphereGeometry(0.04, 10, 8).translate(0, 1.02, 0.02), sp, sr), P.venom));
      this.attachProp(obj, g, Z, Z, H, glb);
    }
  }
  // ── 수호 보호막(구) ──
  private wardMat: THREE.ShaderMaterial | null = null; private wardGeo: THREE.SphereGeometry | null = null;
  private addWardBubble(e: Enemy, glb: boolean, H: number) {
    if (!this.wardMat) {
      this.wardGeo = new THREE.SphereGeometry(1, 24, 16);
      this.wardMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
        vertexShader: "varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: "uniform float uT; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0), 2.2); float a = 0.08 + f * 0.85; gl_FragColor = vec4(vec3(0.35, 0.72, 1.6) * a * (0.85 + 0.15 * sin(uT * 4.0)), a); }",
      });
      this.noOutline(this.wardMat);
    }
    const s = e.obj.scale.x || 1, worldH = (glb ? 1 : H) * s;
    const b = new THREE.Mesh(this.wardGeo!, this.wardMat); b.name = "wardBubble"; b.frustumCulled = false; b.renderOrder = 5;
    b.position.set(0, (worldH * 0.52) / s, 0); b.scale.setScalar(Math.max(worldH * 0.62, e.radius * 2.2) / s);
    e.obj.add(b); e.wardMesh = b;
  }
  // ── 바닥 예고선(조준·돌진 방향) — 지형을 따라 깔리고 시간이 갈수록 짙어진다 ──
  private teleLines: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; max: number }[] = [];
  private teleLine(x: number, z: number, dx: number, dz: number, len: number, w: number, color: number, life: number) {
    const N = 14, pos = new Float32Array((N + 1) * 6), col = new Float32Array((N + 1) * 8), idx: number[] = [], C = new THREE.Color(color), sx = -dz, sz = dx;
    for (let i = 0; i <= N; i++) {
      const t = i / N, px = x + dx * len * t, pz = z + dz * len * t, y = this.terrainHeight(px, pz) + 0.17, a = 1 - t * 0.7;
      pos.set([px - sx * w * 0.5, y, pz - sz * w * 0.5, px + sx * w * 0.5, y, pz + sz * w * 0.5], i * 6);
      col.set([C.r, C.g, C.b, a, C.r, C.g, C.b, a], i * 8);
      if (i < N) { const b = i * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 4)); g.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, color: new THREE.Color(1.25, 1.25, 1.25) });
    this.noOutline(mat);
    const mesh = new THREE.Mesh(g, mat); mesh.renderOrder = 9; mesh.frustumCulled = false; this.scene.add(mesh);
    this.teleLines.push({ mesh, mat, life, max: life });
  }
  private updateTeleLines(dt: number) {
    for (let i = this.teleLines.length - 1; i >= 0; i--) {
      const t = this.teleLines[i]; t.life -= dt; const k = 1 - Math.max(0, t.life) / t.max;
      t.mat.opacity = (0.2 + 0.6 * k * k) * (0.8 + 0.2 * Math.sin(this.time * 28)); // 처음엔 희미하게 → 발사 직전 짙게
      if (t.life <= 0) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mat.dispose(); this.teleLines.splice(i, 1); }
    }
  }
  // ── 몬스터 화살(해골 궁수) ──
  private mobShots: { mesh: THREE.Mesh; vx: number; vz: number; life: number; dmg: number }[] = [];
  private mobArrow: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial } | null = null;
  private arrowRes() {
    if (this.mobArrow) return this.mobArrow;
    const shaft = new THREE.CylinderGeometry(0.035, 0.035, 1.1, 5).rotateX(Math.PI / 2), head = new THREE.ConeGeometry(0.09, 0.28, 5).rotateX(Math.PI / 2).translate(0, 0, 0.68), fl = new THREE.BoxGeometry(0.18, 0.012, 0.2).translate(0, 0, -0.48);
    const mat = new THREE.MeshStandardMaterial({ color: 0xe8d8b8, emissive: 0xff3a1a, emissiveIntensity: 1.1, roughness: 0.5 }); this.noOutline(mat);
    return (this.mobArrow = { geo: this.mergeGeos([shaft, head, fl], shaft), mat });
  }
  private fireArrow(x: number, z: number, dx: number, dz: number, dmg: number) {
    const r = this.arrowRes(), m = new THREE.Mesh(r.geo, r.mat);
    m.position.set(x, this.terrainHeight(x, z) + 1.25, z); m.rotation.y = Math.atan2(dx, dz); this.scene.add(m);
    this.mobShots.push({ mesh: m, vx: dx * 27, vz: dz * 27, life: 1.15, dmg });
    this.sfx.blip(560, 0.05, "triangle", 0.035);
  }
  private updateMobShots(dt: number) {
    const p = this.player.position;
    for (let i = this.mobShots.length - 1; i >= 0; i--) {
      const s = this.mobShots[i], m = s.mesh; s.life -= dt;
      m.position.x += s.vx * dt; m.position.z += s.vz * dt; m.position.y = this.terrainHeight(m.position.x, m.position.z) + 1.25;
      this.vfx.streak(m.position.x, m.position.y, m.position.z, -s.vx, 0, -s.vz, 1.6, 0.12, 0xff6a3a, 0.08);
      let dead = s.life <= 0 || Math.hypot(m.position.x, m.position.z) > this.arena - 1;
      // 화살은 가슴 높이 — 높이 뛰면(점프 1.1m 이상) 넘긴다
      if (!dead && this.invuln <= 0 && this.jumpY < 1.1 && Math.hypot(p.x - m.position.x, p.z - m.position.z) < 0.85) { this.hurtPlayer(s.dmg); this.vfx.hit(m.position.x, m.position.y, m.position.z, 0xff5a3a, 1); dead = true; }
      if (dead) { this.scene.remove(m); this.mobShots.splice(i, 1); }
    }
  }
  /** 특수 몬스터 행동 — 이동 속도와 방향을 돌려준다(기본은 플레이어 쪽으로) */
  private pendingBlasts: Enemy[] = [];
  private specialAI(e: Enemy, dt: number, dist: number, dx: number, dz: number): { spd: number; dx: number; dz: number } {
    const o = e.obj.position; e.aiT = (e.aiT ?? 1) - dt;
    const side = (k: number) => { const sd = e.id % 2 ? 1 : -1; return { spd: e.speed * k, dx: -dz * sd, dz: dx * sd }; };
    switch (e.special) {
      case "archer": {
        if (e.aiS === 1) { // 시위를 당기는 중 — 예고선 방향 고정
          if (e.aiT <= 0) {
            this.fireArrow(o.x + (e.aimX ?? dx) * 0.8, o.z + (e.aimZ ?? dz) * 0.8, e.aimX ?? dx, e.aimZ ?? dz, e.damage);
            e.aiS = 0; e.aiT = 2.2 + Math.random() * 1.3; e.state = "chase"; e.lockYaw = undefined;
            if (e.model?.attack && !e.model.attacking) { e.model.attacking = true; (e.model.loco ?? e.model.walk)?.fadeOut(0.1); e.model.attack.reset().setEffectiveWeight(1).fadeIn(0.1).play(); } else e.atkT = STATIC_ATK_DUR;
          }
          return { spd: 0, dx, dz };
        }
        if (dist < 10.5) return { spd: e.speed * 1.1, dx: -dx, dz: -dz }; // 가까우면 물러남
        if (dist > 19) return { spd: e.speed, dx, dz };
        if (e.aiT <= 0) {
          e.aiS = 1; e.aiT = 0.8; e.aimX = dx; e.aimZ = dz; e.state = "skill"; e.lockYaw = Math.atan2(dx, dz);
          this.teleLine(o.x, o.z, dx, dz, 21, 0.36, 0xff3a2a, 0.8); this.sfx.blip(300, 0.14, "sine", 0.03);
          return { spd: 0, dx, dz };
        }
        return side(0.45); // 사거리 안에서는 옆걸음
      }
      case "bomber": {
        if (e.aiS === 1) { // 점화 — 깜빡이며 달아오름
          if (Math.random() < dt * 14) { e.flash = 0.05; this.vfx.emit(o.x, o.y + 0.5, o.z, (Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4, { life: 0.4, size: 0.18, size1: 0.04, color: 0xffe0a0, color1: 0xff4a10, hdr: 2.4 }); }
          if (e.aiT <= 0) { e.aiS = 9; this.pendingBlasts.push(e); }
          return { spd: 0, dx, dz };
        }
        if (Math.random() < dt * 6) this.vfx.emit(o.x, o.y + 0.4, o.z, 0, 1.2, 0, { life: 0.5, size: 0.12, size1: 0.03, color: 0xffc070, color1: 0xff3a0a, hdr: 2.2 });
        if (dist < 2.9 && e.aiS === 0) { e.aiS = 1; e.aiT = 0.85; this.vfx.circle(o.x, this.terrainHeight(o.x, o.z), o.z, 3.6, 0xff4a1a, { hot: 0xffd0a0, life: 0.85, int: 2.2, spin: 2 }); this.sfx.blip(880, 0.08, "square", 0.04); }
        return { spd: e.aiS === 9 ? 0 : e.speed, dx, dz };
      }
      case "shield": {
        const s = e.aiS ?? 0;
        if (s === 1) { if (e.aiT <= 0) { e.aiS = 2; e.aiT = 0.85; e.state = "charge"; e.slammed = false; } return { spd: 0, dx, dz }; }
        if (s === 2) { // 돌진 — 예고선 방향으로 일직선
          if (Math.random() < dt * 24) this.vfx.smoke(o.x, this.terrainHeight(o.x, o.z) + 0.2, o.z, 1, 1.2, 0x8a7a66, 1.2, 0.8);
          if (!e.slammed && dist < e.radius + 1.6 && this.invuln <= 0 && this.grounded) { e.slammed = true; this.hurtPlayer(e.damage * 1.4); this.camShake = Math.min(1, this.camShake + 0.5); this.sfx.play("slam", { size: 0.8, vol: 0.7 }); }
          if (e.aiT <= 0) { e.aiS = 3; e.aiT = 2; e.state = "chase"; e.lockYaw = undefined; this.spawnHitText(o.clone().setY(o.y + 3.4), t("휘청!"), "#ffd45a"); }
          return { spd: 15, dx: e.aimX ?? dx, dz: e.aimZ ?? dz };
        }
        if (s === 3) { // 휘청 — 방패가 내려감(받는 피해 +60%)
          if (Math.random() < dt * 8) { const a = this.time * 6 + Math.random(); this.vfx.emit(o.x + Math.cos(a) * 0.8, o.y + 3.3, o.z + Math.sin(a) * 0.8, 0, 0.4, 0, { life: 0.5, size: 0.22, size1: 0.1, color: 0xffe680, hdr: 2.2 }); }
          if (e.aiT <= 0) { e.aiS = 0; e.aiT = 3.5 + Math.random() * 2.5; }
          return { spd: 0.4, dx, dz };
        }
        if (e.aiT <= 0 && dist < 20 && dist > 4.5) {
          e.aiS = 1; e.aiT = 0.85; e.aimX = dx; e.aimZ = dz; e.state = "skill"; e.lockYaw = Math.atan2(dx, dz);
          this.teleLine(o.x, o.z, dx, dz, 15 * 0.85 + 2, 2.6, 0xff8a2a, 0.85); this.sfx.play("slam", { size: 0.4, vol: 0.3 });
        }
        return { spd: e.speed, dx, dz };
      }
      case "shaman": {
        if (e.aiS === 1) { if (e.aiT <= 0) { this.shamanPulse(e); e.aiS = 0; e.aiT = 5 + Math.random() * 1.5; } return { spd: 0, dx, dz }; }
        if (Math.random() < dt * 3) this.vfx.motes(o.x, this.terrainHeight(o.x, o.z), o.z, 1.4, 1, 0x5aff7a, 2.4, 0.16);
        if (e.aiT <= 0 && dist < 32) { e.aiS = 1; e.aiT = 0.7; this.vfx.circle(o.x, this.terrainHeight(o.x, o.z), o.z, 10, 0x3aff6a, { hot: 0xd0ffd0, life: 0.75, int: 1.6, spin: -1.2 }); return { spd: 0, dx, dz }; }
        if (dist < 13) return { spd: e.speed, dx: -dx, dz: -dz };
        if (dist > 22) return { spd: e.speed, dx, dz };
        return side(0.4);
      }
      case "treasure": { // 보물 고블린 — 플레이어 반대쪽으로 흔들리며 도망(경계 근처는 안쪽으로 꺾어 벽에 끼지 않게), 금화를 흘림
        const r = Math.hypot(o.x, o.z); let fx = -dx, fz = -dz; const wob = Math.sin(this.time * 1.7 + e.id) * 0.6;
        fx += dz * wob; fz += -dx * wob;
        if (r > this.arena - 16) { const k = this.smoothstep(this.arena - 16, this.arena - 5, r); fx += (-o.x / r) * k * 1.8; fz += (-o.z / r) * k * 1.8; }
        const l = Math.hypot(fx, fz) || 1;
        if ((e.affT = (e.affT ?? 0) - dt) <= 0) { e.affT = 0.7; this.dropPickup(o.clone(), "gold", 2); }
        if (Math.random() < dt * 10) this.vfx.emit(o.x, o.y + 1.3, o.z, (Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2, { life: 0.6, size: 0.16, size1: 0.05, color: 0xfff0a0, color1: 0xffb020, hdr: 2.4, grav: 6 });
        return { spd: Math.min(this.moveSpeed * 0.95, 8.6) * (dist < 32 ? 1 : 0.7), dx: fx / l, dz: fz / l };
      }
    }
    return { spd: e.speed, dx, dz };
  }
  /** 불씨 박쥐 폭발 — self: 스스로 터짐(플레이어 피해) / 처치당해 터짐(플레이어 무해, 주변 몬스터만) */
  private bomberBlast(e: Enemy, self: boolean) {
    if (e.aiS === 2) return; e.aiS = 2;
    const o = e.obj.position, gy = this.terrainHeight(o.x, o.z), R = 3.6;
    this.vfx.explosion(o.x, gy + 0.4, o.z, R, 0xff5a1a, 0xffe0a0, { deep: 0x3a0a00 });
    this.camShake = Math.min(1, this.camShake + (self ? 0.35 : 0.2)); this.sfx.play("slam", { size: 0.7, vol: 0.6 });
    if (self) this.hitAt(o.x, o.z, R, e.damage);
    const dmg = (self ? 25 : 60) * this.chapterMul(), ox = o.x, oz = o.z;
    for (const t of [...this.enemies]) {
      if (t === e || t.dead || t.isBoss || t.special === "treasure") continue;
      const ddx = t.obj.position.x - ox, ddz = t.obj.position.z - oz, d = Math.hypot(ddx, ddz);
      if (d < R) this.damageEnemy(t, dmg, new THREE.Vector3(ddx, 0, ddz).normalize().multiplyScalar(8), true);
    }
    if (self) { const i = this.enemies.indexOf(e); if (i >= 0) { this.enemies.splice(i, 1); this.scene.remove(e.obj); this.disposeEnemy(e); } } // 스스로 터지면 보상 없음
  }
  /** 역병 주술사 — 주변 몬스터 체력 30% 회복 + 4초 광분 */
  private shamanPulse(e: Enemy) {
    const o = e.obj.position, gy = this.terrainHeight(o.x, o.z);
    this.vfx.shockwave(o.x, gy, o.z, 10, 0x3aff6a, { hot: 0xd0ffd0, life: 0.6, int: 1.8 }); this.sfx.blip(420, 0.25, "sine", 0.04);
    let n = 0;
    for (const t of this.enemies) {
      if (t.isBoss || t.isMini || t.dead || t.special === "treasure") continue;
      if (Math.hypot(t.obj.position.x - o.x, t.obj.position.z - o.z) > 10) continue;
      t.hp = Math.min(t.maxHp, t.hp + t.maxHp * 0.3); t.buffT = 4;
      if (n++ < 14) this.vfx.motes(t.obj.position.x, this.terrainHeight(t.obj.position.x, t.obj.position.z), t.obj.position.z, 0.8, 3, 0x5aff7a, 3, 0.18);
    }
  }
  /** 정예 접두어 — 매 프레임 효과(불길 자국 · 잔상 · 서리 · 분열 기운 · 보호막 재생) */
  private affixTick(e: Enemy, dt: number, moving: boolean) {
    const o = e.obj.position, A = e.affix!;
    if (A.includes("blaze")) {
      if (Math.random() < dt * 14) this.vfx.flame(o.x + (Math.random() - 0.5) * 0.9, o.y + 0.5 + Math.random() * 1.3, o.z + (Math.random() - 0.5) * 0.9, 0, 2.6, 0, 0.9, 0xffd080, 0xff3a0a, 0.45);
      if ((e.affT = (e.affT ?? 0) - dt) <= 0 && moving) { e.affT = 0.75; this.addPool(o.x, o.z, 1.6, 3.2, e.damage * 0.2, 0xff6a2a, 0x3a0a00); }
    }
    if (A.includes("haste") && Math.random() < dt * 12) this.vfx.emit(o.x, o.y + 0.9 + Math.random(), o.z, 0, 0, 0, { life: 0.35, size: 0.5, size1: 0.1, color: 0x9effc8, color1: 0x2a8a5a, hdr: 1.8, alpha: 0.6 });
    if (A.includes("frost") && Math.random() < dt * 10) this.vfx.emit(o.x + (Math.random() - 0.5) * 1.2, o.y + 0.4 + Math.random() * 1.8, o.z + (Math.random() - 0.5) * 1.2, 0, -0.6, 0, { life: 0.9, size: 0.14, size1: 0.05, color: 0xffffff, color1: 0x9fe8ff, hdr: 2 });
    if (A.includes("split") && Math.random() < dt * 5) this.vfx.motes(o.x, this.terrainHeight(o.x, o.z), o.z, 0.9, 1, 0xc070ff, 2.2, 0.16);
    if (A.includes("ward") && e.wardMax) {
      if ((e.wardT = (e.wardT ?? 0) - dt) <= 0 && (e.ward ?? 0) < e.wardMax) { e.ward = e.wardMax; this.vfx.shockwave(o.x, this.terrainHeight(o.x, o.z), o.z, 2.4, 0x4ab0ff, { life: 0.4 }); }
      if (e.wardMesh) e.wardMesh.visible = (e.ward ?? 0) > 0;
    }
  }
  /** 분열 — 작은 분신 셋(체력 45% · 크기 72%) */
  private splitSpawn(e: Enemy) {
    const o = e.obj.position.clone(), kind = e.kind; // 복제 — 풀에서 같은 몸을 다시 꺼내 쓸 수 있다
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + Math.random(), at = { x: o.x + Math.cos(a) * 1.8, z: o.z + Math.sin(a) * 1.8 }, n0 = this.enemies.length;
      this.spawnEnemy(kind, at); const c = this.enemies[n0]; if (!c || this.enemies.length === n0) continue;
      c.obj.scale.multiplyScalar(0.72); c.scale *= 0.72; c.radius *= 0.72; c.maxHp *= 0.45; c.hp = c.maxHp; c.xp = Math.max(1, Math.round(c.xp * 0.5)); c.gold = Math.max(1, Math.round(c.gold * 0.5));
    }
    this.vfx.burst(o.x, o.y + 1, o.z, 0xc070ff, 24, 7);
  }

  // ── 오래 생존하기 전장 이벤트(주간 도전 제외) ──
  private sev: SevState | null = null;
  private nextSevT = 80; private lastSev: SurvEventKind | null = null;
  private evHpMul = 1; private evSpawnK = 1; private evSpdMul = 1; private evLootMul = 1;
  /** 이벤트 자리 — 반경 clear 안이 물·지형물(손으로 둔 것 + 자동 충돌체) 없이 평평한 곳. 못 찾으면 플레이어 발밑 근처 */
  /** 빈 자리 찾기 — dir(라디안, x=cos·z=sin)을 주면 그 방향부터 좌우로 넓혀 가며 찾는다 */
  private sevPlace(dMin: number, dMax: number, clear: number, dir?: number): { x: number; z: number } {
    const p = this.player.position;
    const ok = (x: number, z: number) => {
      const h0 = this.terrainHeight(x, z);
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * TAU, rr = i === 8 ? 0 : clear, sx = x + Math.cos(a) * rr, sz = z + Math.sin(a) * rr;
        if (this.inWater(sx, sz) || Math.abs(this.terrainHeight(sx, sz) - h0) > Math.max(1.4, clear * 0.32)) return false;
      }
      if (this.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + clear + 1)) return false;
      return !this.autoCols.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + clear + 0.5);
    };
    for (let k = 0; k < 60; k++) {
      const a = dir != null ? dir + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.16 : Math.random() * TAU, d = dMin + Math.random() * (dMax - dMin);
      let x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      const r = Math.hypot(x, z), lim = this.arena - 14; if (r > lim) { x *= lim / r; z *= lim / r; }
      if (Math.abs(this.terrainHeight(x, z) - this.terrainHeight(p.x, p.z)) > 6) continue; // 절벽 위·아래는 피함
      if (ok(x, z)) return { x, z };
    }
    return { x: p.x + 6, z: p.z };
  }
  /** 진행률 고리(각도만큼 밝게) — 제단 의식 · 결계 */
  private progRing(color: number, r0: number, r1: number): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uProg: { value: 0 }, uC: { value: new THREE.Color(color) }, uT: { value: 0 } },
      vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform float uProg; uniform vec3 uC; uniform float uT; varying vec2 vP; void main(){ float a = atan(vP.x, vP.y) / 6.2831853 + 0.5; float on = step(a, uProg); gl_FragColor = vec4(uC * (on * 1.7 + 0.16) * (0.85 + 0.15 * sin(uT * 6.0)), 1.0); }",
    });
    this.noOutline(mat);
    const mesh = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 72, 1), mat); mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = 8; mesh.frustumCulled = false;
    return { mesh, mat };
  }
  /** 저주의 제단 — 낮은 돌 단 + 뼈 가시 고리 + 떠 있는 붉은 수정 + 빛기둥 */
  private buildAltar(x: number, z: number): { g: THREE.Group; ring: THREE.ShaderMaterial } {
    const g = new THREE.Group(); g.position.set(x, this.terrainHeight(x, z), z);
    const S = (o: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(o); this.noOutline(m); return m; };
    const stone = S({ color: 0x3a302c, roughness: 0.85 }), bone = S({ color: 0xd8cfb8, roughness: 0.65 }), red = S({ color: 0xff6a5a, emissive: 0xff1a10, emissiveIntensity: 2.6, roughness: 0.3, flatShading: true });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, y = 0, cast = true) => { const me = new THREE.Mesh(geo, m); me.position.y = y; me.castShadow = cast; me.receiveShadow = true; g.add(me); return me; };
    add(new THREE.CylinderGeometry(2.9, 3.2, 0.24, 10), stone, 0.1);
    add(new THREE.CylinderGeometry(1.4, 1.7, 0.3, 8), stone, 0.36);
    add(new THREE.CylinderGeometry(0.34, 0.5, 1.5, 6), stone, 1.2);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; const h = add(new THREE.ConeGeometry(0.17, 1.7, 6), bone, 0.9); h.position.x = Math.cos(a) * 2.75; h.position.z = Math.sin(a) * 2.75; h.rotation.z = Math.cos(a) * 0.35; h.rotation.x = -Math.sin(a) * 0.35; }
    const cry = add(new THREE.OctahedronGeometry(0.5, 0).scale(1, 1.8, 1), red, 2.6, false); cry.name = "altarCrystal";
    const beamM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.15, 0.1), transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }); this.noOutline(beamM);
    const beam = add(new THREE.CylinderGeometry(0.55, 1.0, 46, 14, 1, true), beamM, 24, false); beam.renderOrder = 6;
    const ring = this.progRing(0xff3a2a, 3.05, 3.4); ring.mesh.position.y = 0.06; g.add(ring.mesh);
    const zone = new THREE.Mesh(new THREE.RingGeometry(0.2, 3.0, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.05, 0.04), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.noOutline(zone.material as THREE.Material); zone.rotation.x = -Math.PI / 2; zone.position.y = 0.26; zone.renderOrder = 7; g.add(zone);
    this.scene.add(g);
    return { g, ring: ring.mat };
  }
  /** 결계 — 푸른 고리 + 룬 비석 + 빛기둥 */
  private buildWard(x: number, z: number): { g: THREE.Group; ring: THREE.ShaderMaterial } {
    const g = new THREE.Group(); g.position.set(x, this.terrainHeight(x, z), z);
    const stone = new THREE.MeshStandardMaterial({ color: 0x4a5260, roughness: 0.8 }), rune = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.4, 2.4), toneMapped: false });
    this.noOutline(stone); this.noOutline(rune);
    const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 3.2, 4).rotateY(Math.PI / 4), stone); ob.position.y = 1.6; ob.castShadow = true; g.add(ob);
    for (let k = 0; k < 4; k++) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.2, 0.04), rune); const a = (k / 4) * TAU + Math.PI / 4; st.position.set(Math.cos(a) * 0.42, 1.6, Math.sin(a) * 0.42); st.rotation.y = -a + Math.PI / 2; g.add(st); }
    const beamM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.8, 1.6), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }); this.noOutline(beamM);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 40, 14, 1, true), beamM); beam.position.y = 21; beam.renderOrder = 6; g.add(beam);
    const edge = this.progRing(0x3a9aff, 5.75, 6.1); edge.mesh.position.y = 0.08; edge.mat.uniforms.uProg.value = 1; g.add(edge.mesh);
    const ring = this.progRing(0x8fd4ff, 6.25, 6.7); ring.mesh.position.y = 0.09; g.add(ring.mesh);
    this.scene.add(g);
    return { g, ring: ring.mat };
  }
  /** 보물 고블린 — 고블린 모델 + 황금빛 + 등에 금화 자루 */
  private spawnTreasure(x: number, z: number): Enemy {
    const tpl = this.enemyTpls["goblin"] ?? this.goblinTpl;
    let obj: THREE.Group, mats: THREE.MeshStandardMaterial[], parts: Parts = {}, model: Enemy["model"];
    if (tpl) { const a = this.makeAnimatedClone(tpl); obj = a.obj; mats = a.mats; model = a.model; } else { const c = this.cloneModel("goblin"); obj = c.obj; mats = c.mats; parts = c.parts; }
    const H = tpl ? 1 : (this.enemyModelH["goblin"] ?? 1.6), P = this.pm();
    for (const m of mats) { m.color.multiply(new THREE.Color(1.15, 0.95, 0.55)); m.emissive.setHex(0xffa020); m.emissiveIntensity = 0.32; m.userData.be = 0xffa020; m.userData.bi = 0.32; }
    const sack = new THREE.Group();
    sack.add(this.bakeProp([[new THREE.SphereGeometry(0.18, 12, 10).scale(1, 1.15, 0.9), 0x4a3020], [new THREE.CylinderGeometry(0.05, 0.08, 0.06, 8).translate(0, 0.22, 0), 0x3a2618]]));
    sack.add(this.bakeProp(Array.from({ length: 5 }, (_, i) => [new THREE.CylinderGeometry(0.04, 0.04, 0.012, 10).rotateX(0.5 + i * 0.3).translate(-0.06 + i * 0.03, 0.27 + (i % 2) * 0.02, 0.02), 0xffd060] as [THREE.BufferGeometry, number]), P.gold));
    this.attachProp(obj, sack, [0, 0.55, -0.17], [0.3, 0, 0], H, !!tpl, ["spine2", "spine1", "spine"]);
    const scale = 1.15;
    obj.scale.setScalar(tpl ? scale * (this.enemyModelH["goblin"] ?? 1.8) * MONSTER_SCALE : scale);
    obj.position.set(x, this.terrainHeight(x, z), z); obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.scene.add(obj);
    const hp = 55 * (1 + this.time / 70) * this.chapterMul();
    const e: Enemy = {
      id: this.enemyUid++, obj, kind: "treasure", isBoss: false, isElite: false, scale, yOffset: 0,
      hp, maxHp: hp, speed: 8, radius: 0.6 * scale, damage: 0, contactCd: 0, orbitCd: 0, phase: 0, flash: 0, flashMats: mats, parts,
      knock: new THREE.Vector3(), xp: 20, gold: 0, name: t("보물 고블린"), bossTimer: 0, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(), slammed: false, phase2: false,
      isMini: false, dropsKey: true, stun: 0, slow: 0, model, special: "treasure", aiS: 0, aiT: 0,
    };
    this.enemies.push(e);
    this.vfx.pillar(x, this.terrainHeight(x, z), z, 1.6, 9, 0xffc040, { hot: 0xfff0c0, life: 0.8 });
    return e;
  }
  private goldShower(x: number, z: number, n: number, each: number) {
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, d = Math.random() * 2.6; this.dropPickup(new THREE.Vector3(x + Math.cos(a) * d, this.terrainHeight(x, z) + 0.6, z + Math.sin(a) * d), "gold", each); }
  }
  private startSurvEvent(force?: SurvEventKind) {
    const pool = SURV_EVENTS.map((d) => d.id).filter((k) => k !== this.lastSev);
    const kind = force ?? pool[Math.floor(Math.random() * pool.length)]; this.lastSev = kind;
    const d = SURV_EVENT_BY_ID[kind];
    const s: SevState = { kind, phase: 0, t: 0, x: 0, z: 0, prog: 0, obj: null, mob: null, spawnT: 1, ring: null, base: null };
    if (kind === "altar") { const q = this.sevPlace(26, 40, 3.6); s.x = q.x; s.z = q.z; s.t = 40; const b = this.buildAltar(q.x, q.z); s.obj = b.g; s.ring = b.ring; }
    else if (kind === "siege") { const q = this.sevPlace(14, 22, 6.8); s.x = q.x; s.z = q.z; s.t = 60; const b = this.buildWard(q.x, q.z); s.obj = b.g; s.ring = b.ring; }
    else if (kind === "goblin") { const q = this.sevPlace(20, 28, 1.5); s.x = q.x; s.z = q.z; s.t = 24; s.phase = 1; s.mob = this.spawnTreasure(q.x, q.z); }
    else { // 혈월
      s.t = 45; s.phase = 1; this.evSpawnK = 0.55; this.evSpdMul = 1.15; this.evLootMul = 2;
      const fog = this.scene.fog as THREE.Fog | null;
      s.base = { fog: fog ? fog.color.clone() : new THREE.Color(), bg: this.scene.background instanceof THREE.Color ? this.scene.background.clone() : null, sun: this.sun.color.clone(), hs: this.hemi.color.clone(), hg: this.hemi.groundColor.clone() };
    }
    this.sev = s;
    this.announce(`${t(d.name)}!`, d.css); this.sfx.play("chest", { vol: 0.5 }); // 할 일·보상은 추적 창에
  }
  private endSurvEvent() {
    const s = this.sev; if (!s) return;
    if (s.obj) { this.scene.remove(s.obj); s.obj.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose(); (m.material as THREE.Material).dispose(); }); }
    if (s.kind === "bloodmoon") this.bloodTint(s, 0);
    this.evHpMul = 1; this.evSpawnK = 1; this.evSpdMul = 1; this.evLootMul = 1;
    this.sev = null; this.nextSevT = this.time + 65 + Math.random() * 30;
  }
  private bloodTint(s: SevState, k: number) {
    const b = s.base; if (!b) return;
    const fog = this.scene.fog as THREE.Fog | null, red = new THREE.Color(0x5a1216);
    if (fog) fog.color.copy(b.fog).lerp(red, k * 0.85);
    if (b.bg && this.scene.background instanceof THREE.Color) this.scene.background.copy(b.bg).lerp(red, k * 0.85);
    this.sun.color.copy(b.sun).lerp(new THREE.Color(0xff5a48), k * 0.75);
    this.hemi.color.copy(b.hs).lerp(new THREE.Color(0x9a3030), k * 0.7); this.hemi.groundColor.copy(b.hg).lerp(new THREE.Color(0x3a1010), k * 0.6);
  }
  private updateSurvEvents(dt: number) {
    if (!this.survival || this.trial || this.demo || this.preview) return;
    const s = this.sev;
    if (!s) { if (this.time >= this.nextSevT && this.bossList.length === 0 && !this.boss && this.nextBossTime - this.time > 32) this.startSurvEvent(); return; }
    s.t -= dt;
    const p = this.player.position, d = Math.hypot(p.x - s.x, p.z - s.z);
    if (s.ring) s.ring.uniforms.uT.value = this.time;
    switch (s.kind) {
      case "altar": {
        const cry = s.obj?.getObjectByName("altarCrystal"); if (cry) { cry.rotation.y += dt * (s.phase ? 3 : 1); cry.position.y = 2.6 + Math.sin(this.time * 2) * 0.2; }
        if (s.phase === 0) {
          if (d < 3.1) { s.prog = Math.min(1, s.prog + dt / 3); if (Math.random() < dt * 20) this.vfx.emit(p.x + (Math.random() - 0.5) * 2, p.y + 0.2, p.z + (Math.random() - 0.5) * 2, 0, 3 + Math.random() * 2, 0, { life: 0.7, size: 0.2, size1: 0.05, color: 0xff8a6a, color1: 0xff1a10, hdr: 2.4 }); }
          else s.prog = Math.max(0, s.prog - dt * 0.5);
          if (s.ring) s.ring.uniforms.uProg.value = s.prog;
          if (s.prog >= 1) {
            s.phase = 1; s.t = 45; this.evHpMul = 1.5; this.evSpawnK = 1 / 1.6;
            this.vfx.pillar(s.x, this.terrainHeight(s.x, s.z), s.z, 4, 30, 0xff2a1a, { hot: 0xffc0a0, life: 1.2 }); this.camShake = Math.min(1, this.camShake + 0.6);
            this.announce(t("저주를 받아들였다 — {n}초를 버텨라", { n: 45 }), "#ff6a5a"); this.sfx.play("bossDeath");
          } else if (s.t <= 0) { this.announce(t("제단이 무너졌다"), "#b8a090"); this.endSurvEvent(); }
        } else {
          if (s.ring) s.ring.uniforms.uProg.value = Math.max(0, s.t / 45);
          if (s.t <= 0) {
            this.goldShower(p.x, p.z, 12, 4 + this.chapter); this.announce(t("저주를 이겨냈다!"), "#ffd45a");
            this.endSurvEvent(); this.openChest("silver");
          }
        }
        break;
      }
      case "siege": {
        const inside = d < 6;
        if (inside) { s.prog = Math.min(1, s.prog + dt / 25); if (Math.random() < dt * 8) this.vfx.motes(p.x, p.y, p.z, 1.2, 1, 0x8fd4ff, 3, 0.18); }
        if (s.ring) s.ring.uniforms.uProg.value = s.prog;
        if ((s.spawnT -= dt) <= 0) { // 결계를 노리고 몰려듦
          s.spawnT = 3.6;
          for (let k = 0; k < 5 && this.enemies.length < this.maxEnemies + 20; k++) { const a = Math.random() * TAU; this.spawnEnemy(undefined, { x: s.x + Math.cos(a) * 16, z: s.z + Math.sin(a) * 16 }); }
        }
        if (s.prog >= 1) {
          this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.35 * this.mod.heal); this.keyCount++;
          this.goldShower(s.x, s.z, 10, 4 + this.chapter); this.vfx.pillar(s.x, this.terrainHeight(s.x, s.z), s.z, 6, 24, 0x6ac0ff, { hot: 0xe0f4ff, life: 1.1 });
          this.announce(t("결계 완성! 체력 회복 · 열쇠 획득"), "#9fd8ff"); this.sfx.play("key"); this.endSurvEvent();
        } else if (s.t <= 0) { this.announce(t("결계가 흩어졌다"), "#b8a090"); this.endSurvEvent(); }
        break;
      }
      case "goblin": {
        const m = s.mob;
        if (!m || m.dead) { this.announce(t("보물 고블린 처치! 금화 · 열쇠 획득"), "#ffd45a"); this.endSurvEvent(); break; }
        s.x = m.obj.position.x; s.z = m.obj.position.z;
        if (s.t <= 0) { // 달아남
          const o = m.obj.position; this.vfx.pillar(o.x, this.terrainHeight(o.x, o.z), o.z, 1.6, 10, 0xffc040, { hot: 0xfff0c0, life: 0.8 });
          const i = this.enemies.indexOf(m); if (i >= 0) { this.enemies.splice(i, 1); this.scene.remove(m.obj); this.disposeEnemy(m); }
          this.announce(t("보물 고블린이 달아났다"), "#b8a090"); this.endSurvEvent();
        }
        break;
      }
      case "bloodmoon": {
        this.bloodTint(s, Math.max(0, Math.min(1, (45 - s.t) / 2.5, s.t / 2.5)));
        if (s.t <= 0) { this.announce(t("혈월이 진다"), "#ffb0a0"); this.endSurvEvent(); }
        break;
      }
    }
  }
  private evHud(): EventHud | null {
    const s = this.sev; if (!s) return null;
    const name = t(SURV_EVENT_BY_ID[s.kind].name), remain = Math.max(0, Math.ceil(s.t)), p = this.player.position;
    switch (s.kind) {
      case "altar": return s.phase === 0
        ? { kind: s.kind, title: name, line: s.prog > 0 ? t("저주를 받아들이는 중…") : t("제단에 올라 {n}초간 머물러라", { n: 3 }), remain, prog: s.prog, active: false }
        : { kind: s.kind, title: name, line: t("저주 — 적 체력 +{hp}% · 출현 +{sp}%", { hp: 50, sp: 60 }), remain, prog: 1 - s.t / 45, active: true };
      case "siege": return { kind: s.kind, title: name, line: Math.hypot(p.x - s.x, p.z - s.z) < 6 ? t("결계를 지키는 중") : t("결계 안으로 들어가라"), remain, prog: s.prog, active: Math.hypot(p.x - s.x, p.z - s.z) < 6 };
      case "goblin": return { kind: s.kind, title: name, line: t("금화를 흘리며 달아난다 — 쓰러뜨려라"), remain, prog: s.mob ? 1 - Math.max(0, s.mob.hp) / s.mob.maxHp : null, active: true };
      default: return { kind: s.kind, title: name, line: t("경험치 · 금화 {n}배 — 적이 몰려온다", { n: 2 }), remain, prog: null, active: true };
    }
  }

  // ======================= 튜토리얼(훈련장) — 단계 글은 lib/game/tutorial.ts, 화면은 Game3D TutorialGuide =======================
  // 목표가 있는 단계는 달성하면 잠시(1.3초) 뒤 저절로 다음 단계로, 설명 단계는 화면의 「다음」(tutNext)으로 넘긴다.
  private tutI = 0; private tutProg = 0; private tutDone = false; private tutWait = 0;
  private tutBase = 0; private tutYaw = 0; private tutMob: Enemy | null = null;
  private tutJumps = 0; private tutPicks = 0; private tutChests = 0; private tutResumes = 0; // 엔진 곳곳에서 세는 행동 횟수
  /** 화면 「다음」 — 설명 단계(또는 목표를 이미 이룬 단계)만 넘어간다. 마지막 단계의 종료는 화면이 처리 */
  tutNext() {
    if (!this.tutorial) return;
    const st = TUT_STEPS[this.tutI];
    if (!st || this.tutI >= TUT_STEPS.length - 1 || (st.goal && !this.tutDone)) return;
    this.tutGo(this.tutI + 1);
  }
  /** 카메라가 보는 수평 방향(이동 W 방향) — (x, z) 단위 벡터 */
  private camFwd(): { x: number; z: number } { return { x: -Math.sin(this.camYaw), z: -Math.cos(this.camYaw) }; }
  /** 정면 부채꼴에 훈련용 몬스터(약하고 느림) — 체력·속도·공격력은 시간·챕터 배율과 무관하게 고정 */
  private tutSpawn(kind: string, n: number, dist: number, hp: number, spd: number): Enemy[] {
    const p = this.player.position, f = this.camFwd(), base = Math.atan2(f.x, f.z), out: Enemy[] = [];
    for (let k = 0; k < n; k++) {
      const a = base + (k - (n - 1) / 2) * 0.34;
      let x = p.x + Math.sin(a) * dist, z = p.z + Math.cos(a) * dist;
      const r = Math.hypot(x, z), lim = this.arena - 8; if (r > lim) { x *= lim / r; z *= lim / r; }
      const before = this.enemies.length; this.spawnEnemy(kind, { x, z });
      const e = this.enemies.length > before ? this.enemies[this.enemies.length - 1] : null; if (!e) continue;
      e.hp = e.maxHp = hp; e.speed = spd; e.damage = Math.min(e.damage, 4); out.push(e);
      this.vfx.pillar(x, this.terrainHeight(x, z), z, 1.1, 6, 0xffb060, { hot: 0xfff0d0, life: 0.6 }); // 소환 표시
    }
    return out;
  }
  /** 예고선 훈련용 궁수 — 몇 대는 버티고(한 방에 쓰러지면 예고선을 못 봄) 나오자마자 첫 시위를 당긴다 */
  private tutArcher() {
    const e = this.tutSpawn("archer", 1, 16, 110, 1.4)[0] ?? null;
    if (e) { e.aiT = 0.45; e.damage = Math.min(e.damage, 6); }
    this.tutMob = e;
  }
  private tutGems(n: number) {
    const p = this.player.position, f = this.camFwd();
    for (let k = 0; k < n; k++) { const d = 4.5 + k * 1.6; this.dropPickup(new THREE.Vector3(p.x + f.x * d, 0, p.z + f.z * d), "xp", 1); }
  }
  private tutChest() {
    const f = this.camFwd(), q = this.sevPlace(7, 9, 1.4, Math.atan2(f.z, f.x)); // sevPlace 는 x=cos·z=sin 각도
    this.keyCount = Math.max(1, this.keyCount);
    this.spawnChest("silver", new THREE.Vector3(q.x, 0, q.z));
    this.vfx.pillar(q.x, this.terrainHeight(q.x, q.z), q.z, 1.2, 7, 0xd8e0ea, { hot: 0xffffff, life: 0.7 });
  }
  private tutGo(i: number) {
    this.tutI = i; this.tutProg = 0; this.tutDone = false; this.tutWait = 0; this.tutMob = null;
    switch (TUT_STEPS[i]?.id) {
      case "look": this.tutYaw = this.camYaw; break;
      case "jump": this.tutBase = this.tutJumps; break;
      case "fight": this.xpToNext = Math.max(this.xpToNext, 9999); this.tutBase = this.kills; this.tutSpawn("skeleton", 5, 15, 16, 2.2); break; // 싸우는 동안엔 레벨업으로 끊기지 않게
      case "levelup": this.xpToNext = Math.max(1, Math.ceil(this.xp) + 3); this.tutBase = this.tutPicks; this.tutGems(4); break;
      case "telegraph": this.xpToNext = Math.max(this.xpToNext, 9999); this.tutArcher(); break;
      case "chest": this.tutBase = this.tutChests; this.tutChest(); break;
      case "pause": this.tutBase = this.tutResumes; break;
    }
    this.pushHud();
  }
  private updateTutorial(dt: number) {
    const st = TUT_STEPS[this.tutI]; if (!st?.goal) return;
    if (this.tutDone) { if ((this.tutWait -= dt) <= 0) this.tutGo(this.tutI + 1); return; }
    const need = st.goal.need;
    switch (st.id) {
      case "move": this.tutProg += this.moveSpeedNow * dt; break;
      case "look": { let d = this.camYaw - this.tutYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.tutYaw = this.camYaw; this.tutProg += Math.abs(d) * 180 / Math.PI; break; }
      case "sprint": if (this.sprinting) this.tutProg += dt; break;
      case "jump": this.tutProg = this.tutJumps - this.tutBase; break;
      case "fight":
        this.tutProg = this.kills - this.tutBase;
        if (this.tutProg < need && !this.enemies.some((e) => e.kind === "skeleton")) this.tutSpawn("skeleton", need - this.tutProg, 14, 16, 2.2); // 어디로 사라졌으면 다시
        break;
      case "levelup":
        this.tutProg = this.tutPicks - this.tutBase;
        if (this.tutProg < need && this.mode === "playing" && this.xp < this.xpToNext && !this.pickups.some((g) => g.kind === "xp")) this.tutGems(4); // 보석을 못 찾으면 다시
        break;
      case "telegraph":
        this.tutProg = this.tutMob?.dead ? 1 : 0;
        if (!this.tutProg && (!this.tutMob || !this.enemies.includes(this.tutMob))) this.tutArcher();
        break;
      case "chest":
        this.tutProg = this.tutChests - this.tutBase;
        if (!this.tutProg && this.chests.length === 0) this.tutChest();
        break;
      case "pause": this.tutProg = this.tutResumes - this.tutBase; break;
    }
    if (this.tutProg >= need) {
      this.tutProg = need; this.tutDone = true; this.tutWait = 1.3;
      this.sfx.play("upgrade", { vol: 0.7 });
      const p = this.player.position; this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.15, p.z), 0xffd27a, 5);
      this.pushHud();
    }
  }

  // 엘리트 고블린 템플릿(실제 3D 모델) 로드
  private async loadGoblinTemplate() {
    let tpl: EnemyTemplate | null = null;
    try { tpl = await loadEnemyTemplate("goblin"); } catch (e) { console.warn("[enemy-model] goblin 로드 오류:", e); }
    if (this.destroyed || !tpl) return;
    await this.prewarm(tpl); // 예열이 끝난 뒤에야 등장(그 전엔 소환 안 함) — 첫 등장 순간 컴파일 멈춤 방지
    if (!this.destroyed) this.goblinTpl = tpl;
  }
  // 전 일반 몬스터 드롭인 로드 — public/models/enemies/<id>/ 에 GLB가 있으면 enemyTpls에 등록.
  // 실사 모델용으로 외곽선 OFF(outline=false). 없으면 절차적 폴백.
  // 등장 시간(minTime) 순으로 3개씩 병렬 로드(예전엔 1개씩 직렬이라 늦게 나오는 몬스터는 한참 뒤에야 모델이 붙었다).
  // 초반(24초 안)에 나오는 몬스터 모델의 로드+예열 완료 — 로딩 화면이 이것까지(상한 있음) 기다려,
  // 시작 직후 모델 텍스처 업로드·셰이더 링크가 게임 화면에서 끊김으로 나타나지 않게 한다
  private enemyEarlyP: Promise<void> | null = null;
  private async loadAllEnemyTemplates() {
    // 특수 몬스터는 기존 모델 공유(따로 받지 않음). 훈련장은 해골(궁수도 해골 모델)만
    const queue = this.enemyTypes.filter((t) => !t.base && (!this.tutorial || t.id === "skeleton")).sort((a, b) => a.minTime - b.minTime);
    const settle = new Map<string, () => void>(), early: Promise<void>[] = [];
    for (const t of queue) if (t.minTime <= 24) early.push(new Promise<void>((r) => settle.set(t.id, r)));
    this.enemyEarlyP = Promise.all(early).then(() => {});
    const worker = async () => {
      for (let t = queue.shift(); t && !this.destroyed; t = queue.shift()) {
        // 예열이 끝난 뒤에 등록 — 그 전까지는 절차적 몬스터로 스폰(로드 전과 같음). 로더는 기다리지 않고 다음 모델로
        const id = t.id;
        try {
          const tpl = await loadEnemyTemplate(id, false);
          if (!this.destroyed && tpl) void this.prewarm(tpl).then(() => { if (!this.destroyed) this.enemyTpls[id] = tpl; settle.get(id)?.(); });
          else settle.get(id)?.();
        } catch (e) { console.warn(`[enemy-model] ${id} 로드 오류:`, e); settle.get(id)?.(); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
  // 새로 로드된 모델의 셰이더를 미리 컴파일 → 첫 등장 순간의 프레임 멈춤(셰이더 컴파일) 방지.
  // compileAsync만으로는 그림자 깊이·외곽선 패스 변형이 빠지고, 로드 시점의 조명 상태로 컴파일돼 실제 등장 때 다시 컴파일됐다.
  // → 예열 큐에 넣어 플레이 중 실제 장면 상태로 (1) 비동기 컴파일 후 (2) 4×4 오프스크린에 한 번 그려 모든 패스를 링크한다.
  // 예열 복제본의 재질은 해제하지 않고 보관 — 마지막 사용 재질이 dispose되면 three가 셰이더 프로그램을 지우므로,
  // 중간보스처럼 죽고(재질 해제) 40초 뒤 다시 나오는 적이 매번 재컴파일되던 끊김도 이것으로 사라진다.
  /** 예열 큐에 넣고, 예열(컴파일·첫 사용·한 번 그리기)이 끝나면 resolve */
  private prewarm(tpl: EnemyTemplate): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    const o = this.rigClone(tpl.root);
    o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.castShadow = true; });
    return this.warmObject(o);
  }
  private warmObject(o: THREE.Object3D): Promise<void> {
    return new Promise((done) => { this.warmQ.push({ o, done }); });
  }
  private warmQ: { o: THREE.Object3D; done: () => void }[] = []; private warmBusy = false; private warmRT: THREE.WebGLRenderTarget | null = null;
  private warmKeep: THREE.Object3D[] = [];
  private warmStep(loading = false) {
    if (this.warmBusy || this.warmQ.length === 0 || (!loading && this.time < 0.3) || this.destroyed) return;
    const { o, done } = this.warmQ.shift()!; this.warmBusy = true;
    o.traverse((c) => { c.frustumCulled = false; });
    const p = this.player.position; o.position.set(p.x, p.y, p.z);
    const draw = () => {
      if (this.destroyed) return;
      this.scene.add(o);
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.warmRT ??= new THREE.WebGLRenderTarget(4, 4));
      try { this.outline.render(this.scene, this.camera); }
      catch { /* 예열 실패는 무시(실제 등장 시 컴파일) */ }
      finally { this.renderer.setRenderTarget(prev); this.scene.remove(o); this.warmKeep.push(o); this.warmBusy = false; done(); }
    };
    // 텍스처를 한 프레임에 하나씩 올리고 → 병렬 컴파일 → 첫 사용 확인 → 한 번 그려 남은 변형(그림자 깊이) 링크
    void Promise.all([this.compileFor(o), this.preuploadTextures(o)]).then(() => { if (!this.destroyed) this.touchPrograms(); }).then(draw, draw);
  }
  /** 이펙트 재질 전종 + 피격 텍스트 스프라이트 예열(첫 스킬 순간의 컴파일 끊김 방지) */
  private queueFxWarm() {
    const w = this.vfx.warmGroup();
    this.hitSpriteKeep.map = this.makeTextTexture("!", "#ffffff");
    const sp = new THREE.Sprite(this.hitSpriteKeep); sp.scale.setScalar(0.001); w.obj.add(sp);
    // 시작 예열(prepareFirstFrame)에서 카탈로그와 함께 컴파일·한 번 그린 뒤 이펙트 재질을 풀로 돌려 재사용
    this.fxWarm = w;
  }
  private fxWarm: { obj: THREE.Object3D; release: () => void } | null = null;
  // 피격 텍스트 스프라이트 셰이더 유지용(절대 dispose하지 않음 — 모든 텍스트가 사라질 때마다 프로그램이 지워지던 문제)
  private hitSpriteKeep = new THREE.SpriteMaterial({ map: null, transparent: true, depthWrite: false, depthTest: false });
  // 사신(중간보스) 리깅 템플릿 로드 — 버텍스컬러라 외곽선 유지
  private async loadReaperTemplate() {
    let tpl: EnemyTemplate | null = null;
    try { tpl = await loadEnemyTemplate("reaper", false); } catch (e) { console.warn("[enemy-model] reaper 로드 오류:", e); }
    if (this.destroyed || !tpl) return;
    // 실제 중간보스와 같은 경로(재질 복제 + 믹서)로 만든 인스턴스도 예열 — 낫 피벗 등 템플릿 외 부착물 포함
    const a = this.makeAnimatedClone(tpl, REAPER_SKILLS.map((s) => tpl.anims.find((c) => s.clip.test(c.name)) ?? null));
    a.obj.scale.setScalar(2.7 * REAPER_MODEL_HEIGHT); a.obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    await Promise.all([this.prewarm(tpl), this.warmObject(a.obj)]); // 예열이 끝난 뒤 등록(그 전 소환은 절차적 사신)
    if (!this.destroyed) this.reaperTpl = tpl;
  }
  // 스테이지 최종보스 모델 로드(있는 것만; 없으면 절차적 buildBoss 폴백).
  // 현재 스테이지 보스만 로드 — 예전엔 시작하자마자 8종 보스(~50MB)를 전부 받아 맵/몬스터 로딩과 대역폭을 다퉜다.
  // 다른 스테이지 보스는 챕터 이동 시(advanceChapter), 최종보스는 웨이브가 가까워지면 로드.
  private loadBossTemplates() {
    if (this.survival) this.prepareSurvivalWave(); // 오래 생존하기: 이번 웨이브 보스들을 미리 정하고 로드
    else this.ensureBossTpl((STAGE_BOSS_DEFS[this.themeIndex] ?? STAGE_BOSS_DEFS[0]).kind);
    this.ensureFinalBossTpls();
  }

  // ===================== 오래 생존하기 보스 웨이브 =====================
  // 규칙: 10·20·30… 웨이브 = 지정 최종보스(1페이지 → 2페이지)만 / 그 외 1~9 = 1마리, 11~19 = 2마리, 21~ = 3마리(서로 다른 보스).
  // 매 웨이브 직전 웨이브와 다른 보스가 나오며, 8종을 고르게 돌아가도록 등장 횟수가 적은 보스를 우선 뽑는다.
  private bossList: Enemy[] = [];                 // 현재 살아 있는 보스(동시 다수)
  private survKindUse: Record<string, number> = {}; // 보스 종류별 등장 횟수(골고루 순환)
  private survPrevKinds: string[] = [];           // 직전 웨이브 보스(연속 중복 방지)
  private survNextKinds: string[] | null = null;  // 다음에 나올 보스(미리 로드)
  private survBossCount(w: number): number { return w % 10 === 0 ? 1 : w >= 20 ? 3 : w >= 10 ? 2 : 1; }
  private pickSurvKinds(n: number): string[] {
    const all = Object.values(STAGE_BOSS_DEFS).map((d) => d.kind);
    const out: string[] = [];
    while (out.length < n) {
      let cand = all.filter((k) => !out.includes(k) && !this.survPrevKinds.includes(k));
      if (!cand.length) cand = all.filter((k) => !out.includes(k));
      const min = Math.min(...cand.map((k) => this.survKindUse[k] ?? 0));
      const pool = cand.filter((k) => (this.survKindUse[k] ?? 0) === min);
      out.push(pool[Math.floor(Math.random() * pool.length)]);
    }
    return out;
  }
  /** 다음(현재 chapter) 웨이브 보스를 정하고 모델을 미리 로드 — 등장 순간 로딩 끊김 방지 */
  private prepareSurvivalWave() {
    const w = this.chapter;
    if (w % 10 === 0) { this.survNextKinds = null; this.ensureFinalBossTpls(); return; }
    this.survNextKinds = this.pickSurvKinds(this.survBossCount(w));
    for (const k of this.survNextKinds) void this.ensureBossTpl(k);
  }
  /** 이번 웨이브 보스 등장(동시 다수는 플레이어 둘레에 고르게 배치, 마리수에 따라 체력 보정) */
  private spawnSurvivalWave() {
    const w = this.chapter;
    if (w % 10 === 0) { this.spawnBoss(FINAL_DEFS.final1); return; }
    const kinds = this.survNextKinds ?? this.pickSurvKinds(this.survBossCount(w));
    this.survNextKinds = null; this.survPrevKinds = kinds;
    const n = kinds.length, hpScale = n === 1 ? 1 : n === 2 ? 0.85 : 0.75;
    const base = Math.random() * Math.PI * 2, p = this.player.position;
    kinds.forEach((k, i) => {
      this.survKindUse[k] = (this.survKindUse[k] ?? 0) + 1;
      const src = Object.values(STAGE_BOSS_DEFS).find((d) => d.kind === k) ?? STAGE_BOSS_DEFS[0];
      const a = base + (i / n) * Math.PI * 2, d = 30;
      let x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      const r = Math.hypot(x, z), lim = this.arena - 12; if (r > lim) { x *= lim / r; z *= lim / r; }
      this.spawnBoss({ ...src, hpMul: src.hpMul * hpScale }, new THREE.Vector3(x, 0, z));
    });
    this.waveBossMax = n > 1 ? this.bossList.reduce((s, b) => s + b.maxHp, 0) : 0;
    if (n > 1) this.announce(t("보스 {n}마리 출현!", { n }), "#ff5a3a");
  }
  private waveBossMax = 0; // 동시 출현 웨이브의 총 체력(합산 체력바 기준 — 한 마리를 잡아도 바가 튀지 않게)
  private ensureBossTpl(kind: string): Promise<void> {
    if (this.demo || this.destroyed || this.bossTpls[kind] || this.bossLoading.has(kind)) return Promise.resolve();
    this.bossLoading.add(kind);
    return loadEnemyTemplate(`boss_${kind}`, false)
      // 예열이 끝난 뒤 등록 → 이 Promise 를 기다려 소환하는 웨이브 보스는 이미 컴파일된 상태로 등장
      .then((t) => (t && !this.destroyed ? this.prewarm(t).then(() => { if (this.destroyed) return; this.bossTpls[kind] = t; if (kind === "final1") this.warmPlanet(); }) : undefined))
      .catch((e) => console.warn(`[enemy-model] boss_${kind} 로드 오류:`, e))
      .finally(() => this.bossLoading.delete(kind));
  }
  // 오래 생존하기: 10·20·30… 웨이브 최종보스(2페이지 포함) — 해당 웨이브 2단계 전부터 미리 로드
  private ensureFinalBossTpls() {
    const w = this.chapter % 10;
    if (!this.survival || (w > 0 && w < 8)) return;
    void this.ensureBossTpl("final1").then(() => this.ensureBossTpl("final2"));
  }
  // 정적 보스 템플릿 복제(믹서 없음 — 기존 isBoss bob/AI가 애니). 재질 복제로 플래시/각성 색 적용.
  private cloneBossTemplate(tpl: EnemyTemplate): { group: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
    const group = this.rigClone(tpl.root) as THREE.Group;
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
    const clone = this.rigClone(tpl.root) as THREE.Group;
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
      xp: 10, gold: 24, name: t("엘리트 고블린"), bossTimer: 0, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(),
      slammed: false, phase2: false, isMini: false, dropsKey: false, stun: 0, slow: 0, model,
    });
    this.modEnemy(this.enemies[this.enemies.length - 1]);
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
    let scyPivot: THREE.Object3D | undefined;
    if (this.reaperTpl) {
      const tpl = this.reaperTpl;
      const a = this.makeAnimatedClone(tpl, REAPER_SKILLS.map((s) => tpl.anims.find((c) => s.clip.test(c.name)) ?? null));
      obj = a.obj; mats = a.mats; model = a.model;
      obj.scale.setScalar(scale * REAPER_MODEL_HEIGHT);
      scyPivot = obj.getObjectByName("scythePivot") ?? undefined;
    } else {
      const c = this.buildReaper(); obj = c.obj; mats = c.mats;
      obj.scale.setScalar(scale);
      for (const m of mats) { m.userData.be = m.emissive.getHex(); m.userData.bi = m.emissiveIntensity; }
    }
    obj.position.set(p.x, this.terrainHeight(p.x, p.z), p.z);
    obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.scene.add(obj);
    const hp = 1200 * this.chapterMul() * (1 + this.time / 120); // 중간보스 체력(기존 420 → 약 2.9배)
    this.enemies.push({
      id: this.enemyUid++, obj, kind: "reaper", isBoss: false, isElite: true, scale, yOffset: 0,
      hp, maxHp: hp, speed: 2.7, radius: 0.6 * scale, damage: 18 * this.chapterMul(), contactCd: 0, orbitCd: 0,
      phase: 0, flash: 0, flashMats: mats, parts: {}, knock: new THREE.Vector3(), xp: 10, gold: 25, name: t("사신 (중간보스)"),
      bossTimer: 0, state: "chase", stateTime: 0, chargeDir: new THREE.Vector3(), slammed: false, phase2: false,
      isMini: true, dropsKey: true, stun: 0, slow: 0, model, reach: 2.4, // 낫 길이만큼 넓은 공격 범위(기본 0.7)
      skillCd: 4.5, skillIdx: 0, scyPivot,
    });
    this.modEnemy(this.enemies[this.enemies.length - 1]);
    this.spawnBurst(obj.position, 0x9b4dff, 28, 8); this.spawnRing(obj.position.clone().setY(this.terrainHeight(p.x, p.z) + 0.2), 0x9b4dff, 11); this.sfx.play("roar", { pitch: 1.35, dur: 1.0, vol: 0.75 }); this.sfx.play("teleport", { pitch: 0.6 });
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
  private spawnBoss(defIn?: StageBossDef, at?: THREE.Vector3) {
    const p = at ?? this.spawnPos();
    const def = defIn ?? this.nextBossDef();
    // Blender 정적 보스 모델이 있으면 사용(유닛 키 → def.scale×BOSS_MODEL_HEIGHT), 없으면 절차적
    const tpl = this.bossTpls[def.kind];
    let group: THREE.Group, mats: THREE.MeshStandardMaterial[], model: Enemy["model"];
    if (tpl && (tpl.clips.run || tpl.clips.attack)) {
      // 애니(리깅) 보스: reaper처럼 믹서 클론 — updateBossAI(이동/돌진/슬램/스킬)와 공존, 걷기/공격/스킬 클립 재생
      const b = tpl.boss;
      const a = this.makeAnimatedClone(tpl, b?.skills ?? [], { run: b?.run, slam: b?.slam }); group = a.obj; mats = a.mats; model = a.model;
      if (b) { model.walkSpeed = b.walkSpeed; model.runSpeed = b.runSpeed; }
      const props: THREE.Object3D[] = []; group.traverse((o) => { if (o.name === "propPivot") props.push(o); });
      if (props.length) { model.props = props; model.propW = 1; }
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
      isMini: false, dropsKey: false, stun: 0, slow: 0, model, bossKind: def.kind, skillCd: def.skillEvery ? 3 : 8, skillIdx: 0, slamHit: tpl?.boss?.slamHit,
      skillEvery: def.skillEvery,
    };
    const wpv = group.getObjectByName("weaponPivot"); if (wpv) boss.scyPivot = wpv; // 대검 궤적 이펙트
    // 브레스 발사 지점(머리 본) 수집
    const mouthNames = (BOSS_MOUTHS[def.kind] ?? []).map((n) => n.replace(/[^a-zA-Z0-9]/g, "").toLowerCase());
    if (mouthNames.length) {
      const found: THREE.Object3D[] = [];
      for (const n of mouthNames) { let hit: THREE.Object3D | null = null; group.traverse((o) => { if (!hit && o.name.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() === n) hit = o; }); if (hit) found.push(hit); }
      if (found.length) boss.mouths = found;
    }
    this.enemies.push(boss); this.modEnemy(boss); this.bossList.push(boss); if (!this.boss) this.boss = boss;
    this.spawnBurst(group.position, 0xff3030, 48, 10); this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.2, p.z), 0xff3030, 18); this.sfx.play("roar", { pitch: Math.max(0.55, 1.2 - boss.scale * 0.18), dur: 1.8 }); this.sfx.play("quake", { dur: 1.6, vol: 0.8 });
    if (def.kind === "final1" || def.kind === "final2") { // 최종보스 등장 연출
      const gy = this.terrainHeight(p.x, p.z), f2 = def.kind === "final2", col = f2 ? 0xffc04a : 0x9b4dff;
      this.vfx.pillar(p.x, gy, p.z, f2 ? 9 : 5, 80, col, { hot: 0xffffff, life: 1.4, int: 2 });
      this.vfx.shockwave(p.x, gy, p.z, f2 ? 40 : 26, col, { hot: 0xffffff, life: 1.2, int: 2 });
      this.vfx.smoke(p.x, gy + 1, p.z, 14, f2 ? 6 : 3.5, 0x0c0612, 3, f2 ? 8 : 4);
      this.camShake = Math.min(1.4, this.camShake + 1.0);
      this.announce(f2 ? t("{name} — 진정한 공포가 깨어났다", { name: def.name }) : t("WAVE {n} · {name} 강림", { n: this.chapter, name: def.name }), f2 ? "#ffc04a" : "#b06bff");
    }
  }
  private finalTransition = false; // 1페이지 처치 → 2페이지 등장 사이(일반 보스 스폰·웨이브 진행 금지)
  // 1페이지 처치: 웨이브는 넘기지 않고, 시체에서 2페이지가 깨어남
  private beginFinalPhase2(at: THREE.Vector3) {
    this.finalTransition = true;
    const gy = this.terrainHeight(at.x, at.z);
    this.vfx.explosion(at.x, gy, at.z, 10, 0x9b4dff, 0xf0e0ff, { deep: 0x1a0628, smoke: true });
    this.vfx.circle(at.x, gy, at.z, 18, 0xffc04a, { hot: 0xffffff, life: 2.2, spin: -4, int: 2.4 });
    this.announce(t("심연이 갈라진다…"), "#d9a8ff");
    for (let i = 0; i < 10; i++) this.after(i * 0.16, () => { const a = Math.random() * Math.PI * 2, d = 3 + Math.random() * 12; const x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d; this.vfx.lightning(new THREE.Vector3(x, gy + 40, z), new THREE.Vector3(x, this.terrainHeight(x, z), z), 0xffc04a, { width: 0.8 }); this.camShake = Math.min(1.2, this.camShake + 0.2); });
    this.after(2.0, () => {
      this.finalTransition = false;
      if (this.destroyed || this.boss) return;
      if (!this.bossTpls.final2) { loadEnemyTemplate("boss_final2", false).then((t) => { if (t && !this.destroyed) { this.bossTpls.final2 = t; if (!this.boss) this.spawnBoss(FINAL_DEFS.final2, at); } }); return; }
      this.spawnBoss(FINAL_DEFS.final2, at);
    });
  }

  // ----- 무기 -----
  private updateWeapons(dt: number) {
    for (const w of this.weapons) {
      if (w.type === "orbit") { this.updateOrbit(w, dt); continue; }
      if (w.type === "melee") { this.updateMelee(w, dt); continue; }
      w.timer -= dt; if (w.timer > 0) continue;
      const target = this.nearestEnemy(this.detectRange); if (!target) { w.timer = 0.05; continue; }
      const st = this.weaponStats(w.type, w.level); w.timer = st.interval / this.aspd();
      const base = new THREE.Vector3().subVectors(target.obj.position, this.player.position); base.y = 0; base.normalize();
      const count = st.count + this.extraProjectiles; const start = -st.arc * (count - 1) * 0.5;
      for (let i = 0; i < count; i++) this.fire(w.type, base.clone().applyAxisAngle(UP, start + st.arc * i), st.damage, st.speed, st.life, st.pierce);
      this.skills.onFire(base.x, base.z);
      if (this.shootSfxCd <= 0) { this.playShot(w.type); this.shootSfxCd = 0.08; }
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
    else if (type === "flame") mesh.visible = false; // 화염방사는 파티클로만 표현
    else mesh.scale.setScalar(type === "laser" ? 0.5 : 0.62);
    const muzzle = new THREE.Vector3(this.player.position.x + dir.x * 0.8, this.player.position.y + 1.1, this.player.position.z + dir.z * 0.8);
    mesh.position.copy(muzzle);
    this.scene.add(mesh);
    const M = this.skills.mods;
    const dmgMod = (isArrow ? M.arrowDmg : (type === "bolt" || type === "spread") ? M.bulletDmg : 1) * this.skills.baseMul; // baseMul: 상시형 특성 숙련·각성
    const col = type === "laser" ? 0xff5cf0 : type === "flame" ? 0xff7a1a : this.pal.c;
    const hot = type === "laser" ? 0xffe0ff : type === "flame" ? 0xffe9a0 : this.pal.hot;
    const proj: Projectile = { mesh, vel: dir.clone().multiplyScalar(speed), damage: damage * this.damageMult * dmgMod, knockback: this.projectileKnockback, life, pierce: pierce + (type === "flame" ? 0 : M.pierce), hit: new Set(), age: 0, speed, isArrow, wtype: type, col, hot };
    if (this.ability === "archer") { proj.ricochet = 2 + M.ricochet; proj.pierce += 1; } // 견습 궁수: 도탄·관통
    this.projectiles.push(proj);
    // 발사 모션 + 총구 섬광
    this.attackSwing = 1; this.charAnim?.triggerAttack();
    if (type !== "flame") this.vfx.muzzle(muzzle.x, muzzle.y, muzzle.z, dir.x, dir.z, col, type === "laser" ? 1.5 : type === "spread" ? 0.8 : 1.1, hot);
    // 이동 중엔 이동 방향을 보게 두고, 정지 중에만 적 쪽으로 회전(튐/홱도는 현상 방지)
    if (!this.movingNow) this.playerAngle = Math.atan2(dir.x, dir.z); // 보이는 회전은 update 에서 부드럽게 추종
  }
  // 점사 등 특성으로 인한 추가 발사(기본 원거리 무기 1발)
  private refire(dx: number, dz: number) {
    const w = this.weapons.find((x) => x.type !== "orbit" && x.type !== "melee"); if (!w) return;
    const st = this.weaponStats(w.type, w.level);
    this.fire(w.type, new THREE.Vector3(dx, 0, dz), st.damage, st.speed, st.life, st.pierce);
  }
  private updateOrbit(w: Weapon, dt: number) {
    const st = this.weaponStats("orbit", w.level);
    if (this.orbitMeshes.length !== st.count) { for (const m of this.orbitMeshes) this.scene.remove(m); this.orbitMeshes = []; for (let i = 0; i < st.count; i++) { const m = new THREE.Mesh(this.orbGeo, this.orbMat); this.scene.add(m); this.orbitMeshes.push(m); } }
    this.orbitPhase += dt * st.speed; const dist = 3.6;
    for (let i = 0; i < this.orbitMeshes.length; i++) {
      const a = this.orbitPhase + (i / this.orbitMeshes.length) * Math.PI * 2;
      const ox = this.player.position.x + Math.cos(a) * dist, oz = this.player.position.z + Math.sin(a) * dist;
      this.orbitMeshes[i].position.set(ox, this.player.position.y + 1, oz);
      // 오브 잔광 + 꼬리(공전 접선 방향)
      this.vfx.glow(ox, this.player.position.y + 1, oz, 2.1, this.pal.c, 1.5); this.vfx.streak(ox, this.player.position.y + 1, oz, -Math.sin(a), 0, Math.cos(a), 2.4, 0.42, this.pal.c, 0.26, this.pal.hot);
      if (Math.random() < 0.3) this.vfx.emit(ox, this.player.position.y + 1, oz, (Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2, { life: 0.5, size: 0.18, size1: 0.02, color: this.pal.hot, color1: this.pal.c, hdr: 2.2 });
      for (const e of this.enemies) { if (e.orbitCd > 0) continue; const dx = e.obj.position.x - ox, dz = e.obj.position.z - oz; if (dx * dx + dz * dz <= (e.radius + 0.42) ** 2) { this.damageEnemy(e, st.damage * this.damageMult * this.skills.baseMul, new THREE.Vector3(dx, 0, dz).normalize().multiplyScalar(this.projectileKnockback * 0.5)); e.orbitCd = 0.25; } }
    }
  }
  // 고릴라 착지 쿵 — 광역 넉백 + 기절
  // 근접 강타 — 주변 적을 후려침
  private updateMelee(w: Weapon, dt: number) {
    w.timer -= dt; if (w.timer > 0) return;
    const interval = Math.max(0.35, 0.82 - w.level * 0.04);
    w.timer = interval / this.aspd();
    const range = 4.0 + w.level * 0.25 + this.skills.mods.meleeRange, dmg = (16 + w.level * 7) * this.damageMult;
    const x = this.player.position.x, z = this.player.position.z;
    // 가장 가까운 적을 향해 회전(정지 중일 때)
    let nearest: Enemy | null = null, bestD = Infinity;
    for (const e of this.enemies) { const dx = e.obj.position.x - x, dz = e.obj.position.z - z; const d2 = dx * dx + dz * dz; if (d2 < bestD) { bestD = d2; nearest = e; } }
    if (nearest && !this.movingNow) this.playerAngle = Math.atan2(nearest.obj.position.x - x, nearest.obj.position.z - z); // 보이는 회전은 update 에서 부드럽게 추종
    // 사거리 내 모든 적 타격
    let hitAny = false;
    this.meleeNow = true;
    for (const e of this.enemies) {
      const dx = e.obj.position.x - x, dz = e.obj.position.z - z; const d2 = dx * dx + dz * dz; const rr = range + e.radius;
      if (d2 <= rr * rr) { const d = Math.sqrt(d2) || 1; this.damageEnemy(e, dmg, new THREE.Vector3(dx / d, 0, dz / d).multiplyScalar(this.projectileKnockback + 8)); hitAny = true; }
    }
    this.meleeNow = false;
    // 휘두름 + 타격음(캐릭터별: 기사=검, 원펀맨=주먹, 차원파쇄자=차원 참격)
    const ab = this.ability;
    this.sfx.play(ab === "onepunch" ? "swingHeavy" : "swing", { vol: 0.7, pitch: ab === "rift" ? 0.8 : 1 });
    if (hitAny) {
      if (ab === "onepunch") this.sfx.play("megaPunch", { vol: 0.85 });
      else if (ab === "rift") { this.sfx.play("darkSlash", { vol: 0.75 }); this.sfx.play("slashHit", { vol: 0.6, pitch: 0.85 }); }
      else this.sfx.play("slashHit", { vol: 0.8 });
    }
    this.attackSwing = 1; this.charAnim?.triggerAttack(); // 계속 때리기(모델은 공격 애니메이션 반복)
    this.meleeFx(x, z, range, hitAny);
    this.skills.onMelee(this.playerAngle);
    if (hitAny) this.tryHitText(new THREE.Vector3(x, this.player.position.y, z), false);
  }
  // 근접 공격 연출 — 캐릭터별(검기/주먹 충격/차원 참격)
  private meleeFx(x: number, z: number, range: number, hitAny: boolean) {
    const P = this.pal, v = this.vfx, yaw = this.playerAngle, y = this.player.position.y, gy = this.terrainHeight(x, z);
    const fx = Math.sin(yaw), fz = Math.cos(yaw); const alt = (this.meleeAlt = !this.meleeAlt);
    if (this.ability === "onepunch") {
      const ix = x + fx * 2.2, iz = z + fz * 2.2;
      v.emit(ix, y + 1.25, iz, 0, 0, 0, { tex: TEX_RING, life: 0.24, size: 0.8, size1: 6.5, color: P.hot, color1: P.c, hdr: 2.6 });
      v.emit(ix, y + 1.25, iz, 0, 0, 0, { tex: TEX_FLARE, life: 0.16, size: 2.4, size1: 5.5, color: 0xffffff, color1: P.c, hdr: 3.2 });
      v.streak(x + fx * 0.8, y + 1.25, z + fz * 0.8, fx, 0, fz, 3.4, 0.9, P.c, 0.14, 0xffffff);
      for (let i = 0; i < 10; i++) { const s = (Math.random() - 0.5) * 1.6, sp = 10 + Math.random() * 14; v.emit(ix, y + 1.25, iz, (fx + fz * s) * sp, (Math.random() - 0.3) * 6, (fz - fx * s) * sp, { life: 0.22, size: 0.1, size1: 0.02, color: 0xffffff, color1: P.c, hdr: 2.8, drag: 4, stretch: 0.45 }); }
      v.shockwave(x, gy, z, range * 1.05, P.c, { hot: 0xffffff, life: 0.36, int: 2 });
      v.flash(ix, y + 1.4, iz, P.c, 30, 12, 0.18);
    } else {
      v.slash(x, y + 1.15, z, yaw, { radius: range * 0.98, arc: 3.5, color: P.c, hot: P.hot, tilt: alt ? 0.34 : -0.34, flip: alt, life: 0.3, int: 2.7, sparks: 12 });
      if (this.ability === "rift") {
        v.slash(x, y + 1.15, z, yaw, { radius: range * 0.8, arc: 3.0, color: P.deep, hot: P.c, tilt: alt ? -0.5 : 0.5, flip: !alt, life: 0.36, int: 1.6, body: 0.5, sparks: 0 });
        v.ribbon([new THREE.Vector3(x - fz * range * 0.9 + fx * 1.4, y + (alt ? 2.2 : 0.4), z + fx * range * 0.9 + fz * 1.4), new THREE.Vector3(x + fz * range * 0.9 + fx * 1.4, y + (alt ? 0.4 : 2.2), z - fx * range * 0.9 + fz * 1.4)], 0.36, 0xffffff, { hot: 0xffffff, life: 0.3, int: 3.4, taper: true });
      }
      v.shockwave(x, gy, z, range, P.c, { life: 0.3, int: 0.9 });
    }
    if (hitAny) this.camShake = Math.min(0.8, this.camShake + (this.ability === "onepunch" ? 0.16 : 0.07));
  }
  // 스킬 런타임이 엔진을 조작하는 최소 인터페이스
  private makeSkillHost(): SkillHost {
    return {
      vfx: this.vfx, player: this.player,
      enemies: () => this.enemies,
      angle: () => this.playerAngle, moving: () => this.movingNow,
      dmgMult: () => this.damageMult, ground: (x, z) => this.terrainHeight(x, z),
      hit: (e, dmg, kx, kz, quiet) => this.damageEnemy(e as Enemy, dmg, new THREE.Vector3(kx, 0, kz), quiet),
      heal: (n) => { this.hp = Math.min(this.maxHp, this.hp + n); },
      maxHp: () => this.maxHp,
      shake: (n) => { this.camShake = Math.min(1.1, this.camShake + n); },
      sfx: (f, d, t, g) => this.sfx.blip(f, d, t, g, this.charElem()),
      patch: (x, z, r, life, dmg, slow, color) => this.addPatch(x, z, r, life, dmg, slow, color),
      refire: (dx, dz) => this.refire(dx, dz),
      mulFireRate: (f) => { this.fireRateMult *= f; },
      addRift: (x, z) => { if (this.ability === "rift") this.addRift(x, z); },
      killStacks: () => this.killStacks,
      invuln: (t) => { this.invuln = Math.max(this.invuln, t); },
      anim: (kind) => { if (kind === "skill") this.charAnim?.triggerSkill(); else this.charAnim?.triggerAttack(); this.attackSwing = 1; },
    };
  }
  // ===== 캐릭터 고유 능력 =====
  private updateAbilities(dt: number) {
    this.updatePatches(dt);
    this.updateMeteors(dt);
    if (this.abTimerA > 0) this.abTimerA -= dt;
    if (this.abTimerB > 0) this.abTimerB -= dt;
    this.skills.update(dt); // 캐릭터 전용 기본 능력 + 강화 특성
    const p = this.player.position;
    const gy = () => this.terrainHeight(p.x, p.z) + 0.1;
    switch (this.ability) {
      case "herb": // 약초 치유: 주기 회복
        if (this.abTimerA <= 0) { this.abTimerA = 4; const b = this.hp; this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05); if (this.hp > b) { this.spawnRing(new THREE.Vector3(p.x, gy(), p.z), 0x6fae55, 3); this.pushHud(); } }
        break;
      case "spirit": // 수호 정령: 오빗 무기 + 보조 충격파
        if (this.abTimerA <= 0) { this.abTimerA = 5; this.playerBlast(p.x, p.z, 5, 12 * this.damageMult, 0x7fd0ff); }
        break;
      case "plague": // 역병 전염: 독 장판
        if (this.abTimerA <= 0) { this.abTimerA = 1.2; this.addPatch(p.x, p.z, 3.2, 2.6, 7 * this.damageMult, 0.6, 0x7bb661); }
        break;
      case "paladin": // 신성 보호막 재생
        if (this.shield <= 0 && this.abTimerA <= 0) { this.abTimerA = 5; this.shield = 1; this.spawnRing(new THREE.Vector3(p.x, gy(), p.z), 0xffe6a3, 3.2); }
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
          if (this.riftMarks.length >= RIFT_SHATTER_COUNT - this.skills.mods.riftCount) this.shatterRifts();
        }
        // 액티브 — 처치 누적 게이지가 가득 차면 차원 붕괴 발동
        if (this.collapseGauge >= RIFT_ULT_KILLS - this.skills.mods.riftKills) { this.collapseGauge = 0; this.dimensionCollapse(); }
        break;
    }
  }
  // 차원파쇄자 — 바닥에 찢어진 차원의 균열을 남긴다
  private addRift(x: number, z: number) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xb06bff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    this.noOutline(mat);
    { // 공간이 찢어지는 균열선 + 섬광
      const gy0 = this.terrainHeight(x, z); const a = Math.random() * Math.PI * 2; const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 5; i++) pts.push(new THREE.Vector3(x + Math.cos(a) * (i - 2.5) * 0.5 + (Math.random() - 0.5) * 0.5, gy0 + 0.2 + i * 0.55, z + Math.sin(a) * (i - 2.5) * 0.5 + (Math.random() - 0.5) * 0.5));
      this.vfx.ribbon(pts, 0.55, this.pal.c, { hot: 0xffffff, life: 0.45, int: 3, taper: true });
      this.vfx.emit(x, gy0 + 1.5, z, 0, 0, 0, { tex: TEX_FLARE, life: 0.2, size: 1.4, size1: 3, color: 0xffffff, color1: this.pal.c, hdr: 3 });
    }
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
    const dmg = (34 + this.chapter * 5) * this.damageMult * this.skills.mods.shatterMul; const sr = 5.2 + this.skills.mods.shatterR;
    this.camShake = Math.min(1, this.camShake + 0.35);
    for (const r of this.riftMarks) {
      const gy = this.terrainHeight(r.x, r.z);
      this.vfx.explosion(r.x, gy, r.z, sr * 0.8, this.pal.c, 0xffffff, { deep: this.pal.deep, smoke: false });
      for (let k = 0; k < 4; k++) { const a = Math.random() * Math.PI * 2, d = Math.random() * sr * 0.6; this.vfx.spike(r.x + Math.cos(a) * d, gy, r.z + Math.sin(a) * d, 1.6 + Math.random() * 2.2, 0.35 + Math.random() * 0.3, this.pal.deep, this.pal.hot, { life: 0.9, tiltX: Math.sin(a) * 0.6, tiltZ: -Math.cos(a) * 0.6 }); }
      this.spawnRing(new THREE.Vector3(r.x, gy + 0.12, r.z), 0xd4a3ff, 5.5);
      this.spawnBurst(new THREE.Vector3(r.x, gy + 0.5, r.z), 0xb06bff, 14, 8);
      for (const e of [...this.enemies]) {
        const dx = e.obj.position.x - r.x, dz = e.obj.position.z - r.z; const d2 = dx * dx + dz * dz;
        if (d2 <= sr * sr) { const d = Math.sqrt(d2) || 1; this.damageEnemy(e, dmg, new THREE.Vector3(dx / d, 0, dz / d).multiplyScalar(e.isBoss ? 3 : 14)); if (!e.isBoss) e.stun = Math.max(e.stun, 1.4); else e.slow = Math.max(e.slow, 1.0); }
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
    { const gy0 = this.terrainHeight(p.x, p.z); this.vfx.circle(p.x, gy0, p.z, 22, this.pal.c, { hot: 0xffffff, life: 1.6, spin: -5, int: 2.6 }); this.vfx.pillar(p.x, gy0, p.z, 5, 60, this.pal.c, { hot: 0xffffff, life: 1.1, int: 3 }); this.vfx.explosion(p.x, gy0, p.z, 12, this.pal.c, 0xffffff, { deep: this.pal.deep, smoke: false }); this.vfx.shockwave(p.x, gy0, p.z, 60, 0xffffff, { life: 1.1, int: 2.4 }); this.camShake = 1.1; }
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
  // 공용 스탯 특성 최대 레벨(10) — 도달 시 전설 전환/진화
  private traitCap(): number { return ONEPUNCH_TRAIT_MAX; }
  // 특성 적용 후 레벨 추적 — 최대 레벨 도달 시 레전드 스킬 전환 또는 진화
  private onepunchTrait(id: string) {
    if (!LEVELABLE_TRAITS.has(id)) return;
    const cap = this.traitCap();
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
      // 공격 속도 10레벨
      attack_speed: { name: t("초속공"), icon: "🌀", desc: t("공격속도 대폭 상승 + {n}초마다 전방위 탄막 난사", { n: 2.2 }), apply: () => { this.fireRateMult *= 1.6; } },
    };
    const L = legends[id]; if (!L) return;
    L.apply();
    this.opLegends.add(id);
    const p = this.player.position;
    this.cb.onNotice?.(t("전설 스킬 획득 · {icon} {name}", { icon: L.icon, name: L.name }), "legend");
    this.announce(t("전설 스킬 · {name}", { name: L.name }), "#ffd21e");
    this.spawnHitText(new THREE.Vector3(p.x, p.y + 1.2, p.z), `${L.icon} ${L.name}`, "#ffe08a");
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.12, p.z), 0xffd21e, 11);
    this.spawnBurst(new THREE.Vector3(p.x, p.y + 1, p.z), 0xffd21e, 28, 11);
    this.sfx.blip(880, 0.2, "triangle", 0.07); this.sfx.blip(1200, 0.12, "square", 0.05);
    this.pushHud();
  }
  // 전설 스킬 지속 효과 (각 전설마다 고유 연출)
  private updateOnepunchLegends(dt: number) {
    if (this.opLegends.size === 0) return;
    const tick = (k: string, every: number): boolean => {
      const t = (this.opLegendTimers[k] ?? every) - dt;
      if (t <= 0) { this.opLegendTimers[k] = every; return true; }
      this.opLegendTimers[k] = t; return false;
    };
    if (this.opLegends.has("attack_speed") && tick("attack_speed", 2.2)) this.radialShrapnel(16, 26 * this.damageMult, 0xffd21e);
  }
  // 진화 — "그가 진화했습니다" + 액티브 궁극기 해금
  private evolveOnepunch() {
    this.opEvolved = true;
    this.damageMult *= 1.5; this.maxHp += 120; this.hp = this.maxHp;
    const p = this.player.position;
    this.cb.onNotice?.(t("그가 진화했습니다!"), "evolve");
    this.announce(t("그가 진화했습니다"), "#ff4a2a");
    this.spawnRing(new THREE.Vector3(p.x, this.terrainHeight(p.x, p.z) + 0.12, p.z), 0xff4a2a, 20);
    this.spawnBurst(new THREE.Vector3(p.x, p.y + 1.2, p.z), 0xff6a2a, 56, 13);
    this.sfx.play("roar", { pitch: 0.8, dur: 1.4 }); this.sfx.play("explosion", { size: 0.9, vol: 0.7 });
    this.pushHud();
  }
  // 궁극기 — 화면이 빨개지며 이글이글, 운석 강림, 적 소멸, 3초간 거대화
  private startOnepunchUlt() {
    this.opUltTimer = 3; this.opMeteorCd = 0;
    this.charRoot.scale.setScalar(2.4);
    this.redScreenFx();
    this.announce(t("멸망의 주먹"), "#ff3a1a");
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
      this.vfx.glow(m.x, m.y, m.z, 6, 0xff5a1a, 2.2); this.vfx.streak(m.x, m.y + 2, m.z, 0, -1, 0, 8, 1.6, 0xff5a1a, 0.24, 0xffe9a0);
      for (let k = 0; k < 2; k++) this.vfx.flame(m.x + (Math.random() - 0.5), m.y + 1 + Math.random(), m.z + (Math.random() - 0.5), 0, 3, 0, 2.2, 0xffe9a0, 0xd4220a, 0.4);
      if (m.y <= this.terrainHeight(m.x, m.z) + 0.5) { this.meteorImpact(m.x, m.z); this.scene.remove(m.mesh); this.meteors.splice(i, 1); }
    }
  }
  private meteorImpact(x: number, z: number) {
    const gy = this.terrainHeight(x, z);
    this.vfx.explosion(x, gy, z, 7, 0xff5a1a, 0xffe9a0, { deep: 0xd4220a }); this.camShake = Math.min(1, this.camShake + 0.25);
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
    this.vfx.shockwave(x, gy, z, radius, color, { life: 0.5, int: 2.2 }); this.vfx.fireball(x, gy + radius * 0.2, z, radius * 0.5, color, 0xffffff, 0.34, 0.15);
    this.vfx.burst(x, gy + 0.4, z, color, 18, 8); this.vfx.flash(x, gy + 1.2, z, color, 30, radius * 2.4, 0.28);
    for (const e of [...this.enemies]) { const dx = e.obj.position.x - x, dz = e.obj.position.z - z; const d2 = dx * dx + dz * dz; if (d2 <= radius * radius) { const d = Math.sqrt(d2) || 1; this.damageEnemy(e, dmg, new THREE.Vector3(dx / d, 0, dz / d).multiplyScalar(e.isBoss ? 3 : 12)); } }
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
    this.projectiles.push({ mesh, vel: dir.clone().multiplyScalar(speed), damage, knockback: this.projectileKnockback, life, pierce: 999, hit: new Set(), age: 0, behavior, speed, boomT: 0.85, col: color, hot: 0xffffff });
  }
  private addPatch(x: number, z: number, r: number, life: number, dmg: number, slow: number, color: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    this.noOutline(mat);
    const mesh = new THREE.Mesh(this.discGeo, mat); mesh.rotation.x = -Math.PI / 2; mesh.scale.setScalar(r); mesh.position.set(x, this.terrainHeight(x, z) + 0.08, z);
    this.scene.add(mesh); this.patches.push({ mesh, x, z, r, life, maxLife: life, dmg, slow, tick: 0, color });
  }
  private updatePatches(dt: number) {
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const pt = this.patches[i]; pt.life -= dt; pt.tick -= dt;
      (pt.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.4 * (pt.life / pt.maxLife));
      // 장판 위로 피어오르는 불꽃/기운
      if (Math.random() < Math.min(1, pt.r * pt.r * 0.05)) { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * pt.r; const fx = pt.x + Math.cos(a) * d, fz = pt.z + Math.sin(a) * d; this.vfx.flame(fx, this.terrainHeight(fx, fz) + 0.2, fz, 0, 1.5 + Math.random() * 3, 0, 0.9 + Math.random() * 0.6, 0xffffff, pt.color, 0.5); }
      if (pt.tick <= 0) { pt.tick = 0.3; for (const e of [...this.enemies]) { const dx = e.obj.position.x - pt.x, dz = e.obj.position.z - pt.z; if (dx * dx + dz * dz <= pt.r * pt.r) { this.damageEnemy(e, pt.dmg, new THREE.Vector3(), true); if (pt.slow > 0) e.slow = Math.max(e.slow, pt.slow); } } }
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
      { // 투사체 잔광/꼬리
        const m = p.mesh.position, sp = Math.hypot(p.vel.x, p.vel.z) || 1, ux = p.vel.x / sp, uz = p.vel.z / sp, c = p.col ?? this.pal.c, h = p.hot ?? this.pal.hot;
        if (p.wtype === "flame") { for (let k = 0; k < 2; k++) this.vfx.flame(m.x, m.y + (Math.random() - 0.5) * 0.4, m.z, p.vel.x * 0.5 + (Math.random() - 0.5) * 3, Math.random() * 2, p.vel.z * 0.5 + (Math.random() - 0.5) * 3, 0.6 + (p.age ?? 0) * 2.6, (p.age ?? 0) < 0.12 ? 0xffe9a0 : 0xffb030, 0xff4a10, 0.28); }
        else if (p.wtype === "laser") { this.vfx.streak(m.x, m.y, m.z, ux, 0, uz, 5.5, 0.34, c, 0.2, h); this.vfx.glow(m.x, m.y, m.z, 1.6, h, 2.6); }
        else if (p.isArrow) { this.vfx.streak(m.x - ux * 0.6, m.y, m.z - uz * 0.6, ux, 0, uz, 2.6, 0.16, c, 0.18, h); if (Math.random() < 0.35) this.vfx.emit(m.x, m.y, m.z, (Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2, { life: 0.4, size: 0.14, size1: 0.02, color: h, color1: c, hdr: 2 }); }
        else if (p.behavior) { this.vfx.glow(m.x, m.y, m.z, 1.9, c, 1.8); this.vfx.streak(m.x, m.y, m.z, ux, 0, uz, 1.8, 0.34, c, 0.22, h); }
        else { this.vfx.streak(m.x, m.y, m.z, ux, 0, uz, p.wtype === "spread" ? 1.6 : 3.2, p.wtype === "spread" ? 0.2 : 0.24, c, 0.14, h); this.vfx.glow(m.x, m.y, m.z, p.wtype === "spread" ? 0.9 : 1.3, h, 2.2); }
      }
      if (p.isArrow) p.mesh.rotation.y = Math.atan2(p.vel.x, p.vel.z); // 화살 진행 방향 정렬
      p.life -= dt;
      let dead = p.life <= 0;
      if (!dead) for (const e of [...this.enemies]) {
        if (p.hit.has(e.id) || e.dead) continue;
        const dx = e.obj.position.x - p.mesh.position.x, dz = e.obj.position.z - p.mesh.position.z;
        if (dx * dx + dz * dz <= (e.radius + 0.3) ** 2) {
          this.damageEnemy(e, p.damage, p.vel.clone().setY(0).normalize().multiplyScalar(p.knockback)); p.hit.add(e.id);
          this.skills.onProjectileHit(p.mesh.position.x, p.mesh.position.z, e, p.damage, !!p.isArrow, p.vel.x, p.vel.z);
          if (Math.random() < 0.16) this.tryHitText(e.obj.position, e.isBoss || e.isMini); // 만화 타격 텍스트
          // 총잡이 도탄: 가까운 다른 적으로 튕김
          if (p.ricochet && p.ricochet > 0) { const nxt = this.nearestEnemyTo(p.mesh.position, 24, p.hit); if (nxt) { p.ricochet--; const dir = new THREE.Vector3(nxt.obj.position.x - p.mesh.position.x, 0, nxt.obj.position.z - p.mesh.position.z).normalize(); p.vel.copy(dir.multiplyScalar(p.speed ?? p.vel.length())); break; } }
          if (p.pierce <= 0) { dead = true; break; } p.pierce--;
        }
      }
      if (dead) { this.scene.remove(p.mesh); this.projectiles.splice(i, 1); }
    }
  }
  // ===================== 중간보스(사신) AI =====================
  // 추적 중 9초마다 스킬: 칠흑의 낫폭풍(회전 돌진) ↔ 영혼 수확(표식 → 망령 낫 강타). 각 스킬은 클립 타이밍과 동기.
  private updateReaperAI(e: Enemy, dt: number, dist: number): number {
    const m = e.model!; if (e.skillCd != null) e.skillCd -= dt;
    if (e.state === "chase") {
      if ((e.skillCd ?? 0) <= 0 && dist < 45 && !m.attacking) {
        const idx = (e.skillIdx ?? 0) % REAPER_SKILLS.length; const sk = REAPER_SKILLS[idx];
        const act = m.skills?.[idx]; if (!act) return e.speed;
        e.curSkill = idx; e.skillIdx = idx + 1; e.state = "skill"; e.stateTime = sk.cast; e.skilled = false; e.chanTick = 0; e.skillCd = 9;
        m.skill = act; m.skilling = true; (m.loco ?? m.walk)?.fadeOut(0.18); m.attack?.fadeOut(0.1); act.reset().setEffectiveWeight(1).fadeIn(0.18).play();
        this.announce(sk.name, "#" + sk.color.toString(16).padStart(6, "0"));
        const gy = this.terrainHeight(e.obj.position.x, e.obj.position.z);
        this.vfx.circle(e.obj.position.x, gy, e.obj.position.z, 5, sk.color, { hot: 0xe8d0ff, life: 0.9, spin: -3, int: 2 });
        this.vfx.smoke(e.obj.position.x, gy + 0.5, e.obj.position.z, 6, 2.4, 0x14081e, 2, 2);
        if (idx === 1) this.harvestMarks(e, sk.color);
        this.sfx.play("cast", { elem: "dark", vol: 0.8 }); this.sfx.play("whooshBig", { vol: 0.8 });
        return 0;
      }
      return e.speed;
    }
    e.stateTime -= dt;
    const sk = REAPER_SKILLS[e.curSkill ?? 0]; const el = sk.cast - e.stateTime;
    let spd = 0;
    if (e.curSkill === 0) spd = this.whirlTick(e, el, dt);
    else if (!e.skilled && el >= RP_HARVEST.hit) { e.skilled = true; this.harvestStrike(e); }
    if (e.stateTime <= 0) { e.state = "chase"; e.marks = undefined; }
    return spd;
  }
  // 낫폭풍: 회전 구간 동안 플레이어 쪽으로 돌진 + 0.22초마다 원형 베기 판정 + 보랏빛 참격/연기 소용돌이
  private whirlTick(e: Enemy, el: number, dt: number): number {
    const W = RP_WHIRL; if (el < W.spinFrom || el > W.spinTo) return 0;
    const x = e.obj.position.x, z = e.obj.position.z, gy = this.terrainHeight(x, z), H = e.obj.scale.x;
    const R = H * 0.95; // 낫 끝 반경(모델 키 대비)
    e.chanTick = (e.chanTick ?? 0) - dt;
    if (e.chanTick <= 0) {
      e.chanTick = 0.22;
      this.hitAt(x, z, R, e.damage * 0.55);
      const yaw = Math.random() * Math.PI * 2;
      this.vfx.slash(x, gy + H * 0.45, z, yaw, { radius: R, color: 0x9b4dff, hot: 0xf0e0ff, arc: 2.6, width: 0.35, tilt: 0.12, life: 0.3, int: 2.6, sparks: 6, grow: 0.1 });
      this.vfx.shockwave(x, gy, z, R * 0.9, 0x6a2aaa, { hot: 0xd0b0ff, life: 0.35, int: 1.2 });
      this.camShake = Math.min(0.6, this.camShake + 0.12); this.sfx.blip(180 + Math.random() * 60, 0.06, "sawtooth", 0.035);
    }
    for (let k = 0; k < 3; k++) { const a = Math.random() * Math.PI * 2, d = R * (0.4 + Math.random() * 0.6); this.vfx.emit(x + Math.cos(a) * d, gy + 0.4 + Math.random() * H * 0.5, z + Math.sin(a) * d, -Math.sin(a) * 12, 1.5, Math.cos(a) * 12, { tex: 2, life: 0.5, size: 1.6, size1: 3, color: 0x2a1040, color1: 0x0a0410, hdr: 1, alpha: 0.6, add: 0, drag: 2.5 }); }
    return e.phase2 ? 12 : 10; // 돌진 속도
  }
  // 영혼 수확 1단계: 플레이어 위치·진행 방향 앞에 사신의 표식 3개(예고)
  private harvestMarks(e: Enemy, color: number) {
    const p = this.player.position; const fx = Math.sin(this.playerAngle), fz = Math.cos(this.playerAngle);
    e.marks = [{ x: p.x, z: p.z }, { x: p.x + fx * 7 + fz * 4, z: p.z + fz * 7 - fx * 4 }, { x: p.x + fx * 7 - fz * 4, z: p.z + fz * 7 + fx * 4 }];
    for (const mk of e.marks) {
      const gy = this.terrainHeight(mk.x, mk.z);
      this.vfx.circle(mk.x, gy, mk.z, 4, color, { hot: 0xf0e0ff, life: RP_HARVEST.hit + 0.35, spin: 2.2, int: 2.4 });
      this.vfx.decal(mk.x, gy, mk.z, 3.6, 0x12061c, 0x9b4dff, RP_HARVEST.hit + 2);
    }
  }
  // 영혼 수확 2단계: 낫을 내리꽂는 순간 각 표식에서 거대한 망령의 낫이 솟아 베고, 뜯겨나온 혼이 사신에게 흡수
  private harvestStrike(e: Enemy) {
    const x = e.obj.position.x, z = e.obj.position.z, gy = this.terrainHeight(x, z), H = e.obj.scale.x;
    const fx = Math.sin(e.obj.rotation.y), fz = Math.cos(e.obj.rotation.y);
    // 낫이 꽂힌 지점: 어두운 균열 + 충격파(밝은 폭발 대신 — 블룸 과포화 방지)
    const ix = x + fx * H * 0.6, iz = z + fz * H * 0.6;
    this.vfx.shockwave(ix, gy, iz, 9, 0x7a3acc, { hot: 0xd8c0ff, life: 0.6, int: 1.6 });
    this.vfx.decal(ix, gy, iz, 4, 0x0c0414, 0x9b4dff, 3);
    this.spikeBurst(ix, iz, 7, 2.2, 3, 0.45, 0x1a0a28, 0x9b4dff);
    this.vfx.smoke(ix, gy + 0.4, iz, 6, 2.6, 0x12061c, 2.4, 2);
    this.camShake = Math.min(1.1, this.camShake + 0.7); this.sfx.blip(60, 0.5, "sawtooth", 0.1);
    (e.marks ?? []).forEach((mk, i) => this.after(i * 0.14, () => {
      const my = this.terrainHeight(mk.x, mk.z); const yaw = Math.atan2(mk.x - x, mk.z - z);
      // 땅에서 솟아 내리긋는 거대한 망령의 낫(세로 초승달 2겹: 밝은 날 + 어두운 잔상)
      this.vfx.slash(mk.x, my + 3.2, mk.z, yaw, { radius: 5.2, color: 0x8a3ae0, hot: 0xe8d8ff, arc: 2.9, width: 0.38, tilt: Math.PI / 2, life: 0.45, int: 1.9, sparks: 10, grow: 0.22 });
      this.vfx.slash(mk.x, my + 3.2, mk.z, yaw + 0.25, { radius: 4.6, color: 0x3a1066, hot: 0x9b6bd0, arc: 2.6, width: 0.5, tilt: Math.PI / 2, life: 0.55, int: 1.1, sparks: 0, flip: true });
      this.vfx.pillar(mk.x, my, mk.z, 2.4, 12, 0x6a2aaa, { hot: 0xc8a8ff, life: 0.5, int: 1.2 });
      this.spikeBurst(mk.x, mk.z, 8, 3, 3.6, 0.45, 0x2a1040, 0xb06bff);
      this.vfx.smoke(mk.x, my + 0.4, mk.z, 5, 2.4, 0x14081e, 2.6, 1.6);
      const hit = this.hitAt(mk.x, mk.z, 4, e.damage * 1.5);
      // 혼 흡수: 표식에서 사신 쪽으로 날아가는 영혼 입자
      for (let k = 0; k < 10; k++) { const dx = x - mk.x, dz = z - mk.z, d = Math.hypot(dx, dz) || 1, sp = 9 + Math.random() * 6; this.vfx.emit(mk.x + (Math.random() - 0.5) * 3, my + 1 + Math.random() * 3, mk.z + (Math.random() - 0.5) * 3, dx / d * sp, 2 + Math.random() * 2, dz / d * sp, { tex: 0, life: Math.min(1.6, d / sp), size: 0.5, size1: 0.15, color: 0xf0e0ff, color1: 0x9b4dff, hdr: 2.4, stretch: 0.6, drag: 0.2 }); }
      if (hit) { e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.04); this.spawnHitText(e.obj.position.clone().setY(e.obj.position.y + H * 1.1), t("흡혼"), "#d9a8ff"); }
      this.camShake = Math.min(1, this.camShake + 0.25); this.sfx.blip(120 - i * 15, 0.25, "sawtooth", 0.07);
    }));
  }
  // 낫 궤적: 공격·스킬 중 날 끝을 따라 보랏빛 리본 잔상
  private scytheTrail(e: Enemy) {
    const m = e.model!; const pv = e.scyPivot!; const tipA = pv.userData.tip as number[] | undefined;
    if (!tipA || !(m.attacking || m.skilling)) { e.trailPrev = undefined; return; }
    e.obj.updateMatrixWorld(true);
    const tip = pv.localToWorld(new THREE.Vector3(tipA[0], tipA[1], tipA[2]));
    const prev = e.trailPrev;
    if (prev && prev.distanceToSquared(tip) > 0.04) {
      // 사신 중심 기준 극좌표(각도·반경·높이)로 보간 → 프레임 간격이 커도 휘두른 궤적이 원호로 매끄럽게
      const c = e.obj.position;
      const a0 = Math.atan2(prev.z - c.z, prev.x - c.x), a1 = Math.atan2(tip.z - c.z, tip.x - c.x);
      let da = a1 - a0; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      const r0 = Math.hypot(prev.x - c.x, prev.z - c.z), r1 = Math.hypot(tip.x - c.x, tip.z - c.z);
      const nSeg = Math.min(16, Math.max(2, Math.ceil(Math.abs(da) / 0.07)));
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= nSeg; i++) { const u = i / nSeg, a = a0 + da * u, r = r0 + (r1 - r0) * u; pts.push(new THREE.Vector3(c.x + Math.cos(a) * r, prev.y + (tip.y - prev.y) * u, c.z + Math.sin(a) * r)); }
      this.vfx.ribbon(pts, e.obj.scale.x * 0.16, 0x9b4dff, { hot: 0xf0e0ff, life: 0.26, int: 2.4, body: 0.15 });
      if (Math.random() < 0.5) this.vfx.emit(tip.x, tip.y, tip.z, (Math.random() - 0.5) * 2, -1, (Math.random() - 0.5) * 2, { life: 0.5, size: 0.25, size1: 0.04, color: 0xf0e0ff, color1: 0x9b4dff, hdr: 2.4 });
    }
    e.trailPrev = tip;
  }
  // 적 발밑 지면 높이 — 몸집 큰 보스(전갈·삼두룡·좀비왕 등)는 중심 한 점만 쓰면 비탈에서 다리가 뜨므로
  // 몸 아래 5점(중심 + 앞뒤좌우)의 평균을 사용
  private groundUnder(e: Enemy): number {
    const x = e.obj.position.x, z = e.obj.position.z;
    const c = this.terrainHeight(x, z);
    if (!e.isBoss || e.radius < 4) return c;
    const r = e.radius * 0.55, fx = Math.sin(e.obj.rotation.y), fz = Math.cos(e.obj.rotation.y);
    return (c + this.terrainHeight(x + fx * r, z + fz * r) + this.terrainHeight(x - fx * r, z - fz * r) + this.terrainHeight(x + fz * r, z - fx * r) + this.terrainHeight(x - fz * r, z + fx * r)) / 5;
  }
  // 보스 이동 애니: 걷기/달리기 전환 + 실제 이동속도에 맞춘 재생속도(발 미끄러짐 방지)
  private bossLoco(e: Enemy, spd: number) {
    const m = e.model!; const H = e.obj.scale.x;
    const dashing = e.state === "charge" && e.stateTime <= 1.1;
    if (!m.attacking && !m.skilling) {
      const want = dashing && m.run ? m.run : m.walk;
      if (want && want !== m.loco) { m.loco?.fadeOut(0.2); want.reset().setEffectiveWeight(1).fadeIn(0.2).play(); m.loco = want; }
    }
    const moveSpd = dashing ? (e.phase2 ? 22 : 16) : (e.state === "chase" ? spd : 0);
    if (m.walk) m.walk.timeScale = THREE.MathUtils.clamp(moveSpd / ((m.walkSpeed ?? 0.6) * H), 0.35, 1.6);
    if (m.run) m.run.timeScale = THREE.MathUtils.clamp(moveSpd / ((m.runSpeed ?? 1.8) * H), 0.7, 1.8);
  }
  // 보스 무기 자세: 걷는 동안엔 왕홀처럼 세워 들고(살짝 앞으로 기울임), 공격·스킬·돌진 중엔 원래 그립으로 복귀.
  // (원래 그립은 주먹 축과 수직이라 팔을 내린 걷기 자세에선 무기가 수평으로 뒤에 삐죽 튀어나왔다)
  private updateBossProps(e: Enemy, dt: number) {
    const m = e.model!; const walking = !m.attacking && !m.skilling && e.state === "chase";
    m.propW = THREE.MathUtils.damp(m.propW ?? 1, walking ? 1 : 0, 8, dt);
    const w = m.propW; if (w < 0.001) { for (const pv of m.props!) pv.quaternion.identity(); return; }
    e.obj.updateMatrixWorld(true);
    const yaw = e.obj.rotation.y; const want = new THREE.Vector3(Math.sin(yaw) * 0.22, 1, Math.cos(yaw) * 0.22).normalize();
    const hq = new THREE.Quaternion(), q = new THREE.Quaternion(), id = new THREE.Quaternion();
    for (const pv of m.props!) {
      const ax = pv.userData.axis as number[] | undefined; if (!ax || !pv.parent) continue;
      const axis = new THREE.Vector3(ax[0], ax[1], ax[2]);
      pv.parent.getWorldQuaternion(hq);
      const dLocal = want.clone().applyQuaternion(hq.invert());
      q.setFromUnitVectors(axis, dLocal);
      pv.quaternion.copy(id).slerp(q, w);
    }
  }
  private damageEnemy(e: Enemy, dmg: number, knock: THREE.Vector3, quiet = false) {
    if (e.dead || e.burrowed) return; // 땅속/공중 강림 중엔 무적
    let d = dmg; let crit = false;
    if (!quiet) { d = this.skills.modifyDamage(e, d); const cc = this.skills.mods.crit + this.critBonus; if (cc > 0 && Math.random() < cc) { d *= 2; crit = true; } }
    if (e.isBoss || e.isMini) d *= this.bossDmgMult; // 영웅 룬: 보스 피해
    if (this.rs.execute && e.hp <= e.maxHp * RS.executeHp) d *= 1 + this.rs.execute; // 힘의 룬 스킬: 처형자
    if (this.ability === "assassin" && Math.random() < 0.28) { d *= 2.8; crit = true; } // 그림자 암살자 치명타
    if (this.ability === "brawler") d *= 1 + (1 - this.hp / this.maxHp) * 1.4; // 격투가: 체력 낮을수록 강함
    if (this.ability === "onepunch" && !e.isBoss) { d = e.maxHp + 99999; crit = true; knock.multiplyScalar(2.6); } // 원펀맨: 펀치로 공중에 날려 삭제
    d *= this.abilityDmgMul;
    // 방패 기사: 방패를 든 동안 75% 막음 · 돌진 뒤 휘청일 땐 +60%
    if (e.special === "shield") {
      const s = e.aiS ?? 0;
      if (s === 0 || s === 1) { d *= 0.25; if (!quiet && Math.random() < 0.3) { const q = e.obj.position; this.vfx.hit(q.x, q.y + 1.6, q.z, 0x7ab8ff, 0.9, 0xe0f0ff); } }
      else if (s === 3) d *= 1.6;
    }
    // 수호: 보호막이 먼저 받는다(깨지면 4초 뒤 다시 차오름)
    if (e.wardMax && (e.ward ?? 0) > 0) {
      const a = Math.min(e.ward!, d); e.ward! -= a; d -= a; e.wardT = 4;
      if (e.ward! <= 0) { const q = e.obj.position; this.vfx.burst(q.x, q.y + 1.2, q.z, 0x6ab8ff, 26, 8); this.sfx.blip(1200, 0.08, "triangle", 0.04); }
    }
    e.hp -= d; e.flash = 0.1; e.hitT = STATIC_HIT_DUR; // 피격 플래시 + 정적모델 움찔
    if (!e.isBoss) e.knock.add(knock); else e.knock.add(knock.multiplyScalar(0.04));
    if (this.ability === "bloodmage") this.hp = Math.min(this.maxHp, this.hp + d * 0.06); // 흡혈
    if (this.lifesteal > 0) this.hp = Math.min(this.maxHp, this.hp + Math.min(d, e.maxHp) * this.lifesteal); // 영웅 룬: 흡혈
    if (this.ability === "frost") e.slow = Math.max(e.slow, 1.8); // 빙설: 피격 둔화
    if (crit) this.tryHitText(e.obj.position, true);
    if (!quiet) this.hitSfx(e, crit);
    if (!quiet) { // 타격 스파크 + 특성 훅(점화/메아리 등)
      const q = e.obj.position; this.vfx.hit(q.x, q.y + Math.min(2.2, 0.9 + e.radius * 0.3), q.z, this.pal.c, e.isBoss ? 1.7 : crit ? 1.6 : 1, this.pal.hot);
      this.skills.onHit(e, d);
    }
    if (e.hp <= 0) this.killEnemy(e);
  }

  // ----- 적 + 보스 패턴 -----
  private updateEnemies(dt: number) {
    const p = this.player.position;
    // 직전 프레임 카메라 기준 시야 절두체(적 모델은 스키닝 때문에 frustumCulled=false라 three가 스스로 컬링하지 않음)
    this.camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.frustumM.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const cam = this.camera.position;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.contactCd > 0) e.contactCd -= dt; if (e.orbitCd > 0) e.orbitCd -= dt; if (e.stun > 0) e.stun -= dt; if (e.slow > 0) e.slow -= dt;
      if (e.flash > 0) { e.flash -= dt; const on = e.flash > 0; for (const m of e.flashMats) { if (on) { m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = 1; } else { m.emissive.setHex(m.userData.be as number); m.emissiveIntensity = m.userData.bi as number; } } }
      const toX = p.x - e.obj.position.x, toZ = p.z - e.obj.position.z; const dist = Math.hypot(toX, toZ) || 1;
      if (dist > this.despawnDist && !e.isBoss) { this.scene.remove(e.obj); this.disposeEnemy(e); this.enemies.splice(i, 1); continue; }
      let spd = e.speed, mvx = toX / dist, mvz = toZ / dist;
      if (e.isBoss) spd = this.updateBossAI(e, dt, toX / dist, toZ / dist);
      else if (e.isMini && e.model?.skills?.some(Boolean)) spd = this.updateReaperAI(e, dt, dist);
      else if (e.special) { const r = this.specialAI(e, dt, dist, mvx, mvz); spd = r.spd; mvx = r.dx; mvz = r.dz; } // 원거리·자폭·돌격·지원·도망
      if (e.buffT && e.buffT > 0) { e.buffT -= dt; spd *= 1.35; } // 주술사 광분
      if (e.affix) { if (e.affix.includes("haste") && ((this.time + e.id * 0.37) % 3) < 0.4) spd *= 2.2; this.affixTick(e, dt, spd > 0.1); } // 질풍: 3초마다 짧은 돌진
      if (e.stun > 0) spd = 0; // 기절 중 이동 정지
      else if (e.slow > 0) spd *= 0.4; // 빙결/감속
      if (this.stealth && !e.isBoss) spd *= 0.3; // 수풀 은신 중 접근 둔화
      if (this.preview) spd = 0; // DEV 프리뷰: 제자리 고정
      e.obj.position.x += mvx * spd * dt; e.obj.position.z += mvz * spd * dt;
      if (e.knock.lengthSq() > 0.0001) { e.obj.position.addScaledVector(e.knock, dt); e.knock.multiplyScalar(Math.pow(0.0025, dt)); }
      // 아레나 밖으로 못 나가게
      const er = Math.hypot(e.obj.position.x, e.obj.position.z);
      if (er > this.arena - 1) { const f = (this.arena - 1) / er; e.obj.position.x *= f; e.obj.position.z *= f; }
      if ((e.state === "skill" || e.state === "charge") && e.lockYaw != null) e.obj.rotation.y = e.lockYaw; // 브레스·도약·돌진: 방향 고정(피할 수 있게)
      else e.obj.rotation.y = e.special === "treasure" ? Math.atan2(mvx, mvz) : Math.atan2(toX, toZ) + (ENEMY_YAW[e.kind] ?? 0); // 플레이어 바라보기(도망치는 고블린은 달리는 쪽) + 모델별 정면 보정

      e.phase += dt * e.speed * 2.2; const s = Math.sin(e.phase); const groundY = this.groundUnder(e);
      // ----- 성능 LOD(일반 몬스터만 — 보스/중간보스는 항상 풀 퀄리티) -----
      let animStep = 0;
      if (!e.isBoss && !e.isMini) {
        const op = e.obj.position;
        const h = e.model ? e.obj.scale.y : (this.enemyModelH[e.kind] ?? 2) * e.scale;
        this.cullSphere.center.set(op.x, op.y + h * 0.5, op.z); this.cullSphere.radius = h + 2;
        const vis = this.frustum.intersectsSphere(this.cullSphere);
        if (e.obj.visible !== vis) e.obj.visible = vis; // 화면 밖 → 렌더·그림자 패스 모두 생략
        const camD = Math.hypot(op.x - cam.x, op.z - cam.z);
        animStep = !vis ? 0.25 : camD > 60 ? 1 / 15 : camD > 38 ? 1 / 30 : 0; // 멀수록 뼈대 애니 갱신 빈도↓
        // 그림자: 플레이어 근처만 캐스팅(히스테리시스로 경계에서 깜빡임 방지) — 40→24로 줄여 그림자 패스 드로우콜 대폭 감소
        if (e.meshes) {
          const want = e.shadowOn ? dist < 28 : dist < 24;
          if (want !== e.shadowOn) { e.shadowOn = want; for (const m of e.meshes) m.castShadow = want; }
        }
        // 외곽선: 카메라에서 먼 몬스터는 외곽선 패스 생략(멀리선 두께가 1px 미만이라 차이가 거의 안 보임)
        const m0 = e.flashMats[0];
        if (m0) {
          if (m0.userData.olBase === undefined) for (const m of e.flashMats) m.userData.olBase = m.userData.outlineParameters?.visible !== false;
          if (m0.userData.olBase) {
            const cur = m0.userData.outlineParameters?.visible !== false, want = cur ? camD < 40 : camD < 35;
            if (want !== cur) for (const m of e.flashMats) m.userData.outlineParameters = { ...(m.userData.outlineParameters ?? {}), visible: want };
          }
        }
      }
      if (e.model) {
        if (e.isBoss && e.model.walkSpeed) this.bossLoco(e, spd);
        e.animAcc = (e.animAcc ?? 0) + dt;
        if (e.animAcc >= animStep) { e.model.mixer.update(e.animAcc); e.animAcc = 0; }
        if (e.model.props) this.updateBossProps(e, dt);
        if (e.scyPivot) this.scytheTrail(e);
        if (e.model.walk || e.model.attack) {
          // 스켈레탈 애니 보유 모델
          const floatY = e.kind === "reaper" ? 0.5 + Math.sin(e.phase * 0.8) * 0.25 : 0;
          e.obj.position.y = groundY + e.yOffset + floatY + (e.flyY ?? 0);
        } else {
          // 정적 GLB(Meshy 등): 절차적 전신 모션(걷기 뒤뚱 + 공격 돌진 + 피격 움찔)
          e.obj.position.y = groundY + e.yOffset + this.animateStaticEnemy(e, dt) + (e.flyY ?? 0);
        }
      } else {
        let bob = 0;
        if (e.kind === "slime") { const w = Math.sin(e.phase * 1.6); e.obj.scale.set(e.scale * (1 - w * 0.12), e.scale * (1 + w * 0.18), e.scale * (1 - w * 0.12)); bob = Math.max(0, w) * 0.25; }
        else if (e.kind === "bat") { if (e.parts.armL && e.parts.armR) { const f = Math.sin(e.phase * 3) * 0.9; e.parts.armL.rotation.z = f; e.parts.armR.rotation.z = -f; } bob = Math.sin(e.phase * 1.5) * 0.25; }
        else if (e.parts.legL && e.parts.legR) { const amp = e.kind === "goblin" ? 0.9 : e.kind === "orc" ? 0.5 : 0.7; e.parts.legL.rotation.x = s * amp; e.parts.legR.rotation.x = -s * amp; if (e.parts.armL && e.parts.armR) { e.parts.armL.rotation.x = -s * amp * 0.8; e.parts.armR.rotation.x = s * amp * 0.8; } bob = Math.abs(s) * 0.1; }
        else if (e.kind === "reaper") bob = 0.4 + Math.sin(e.phase * 0.8) * 0.22; // 사신 공중 부양
        else if (e.isBoss) bob = Math.abs(Math.sin(e.phase * 0.6)) * 0.3;
        e.obj.position.y = groundY + e.yOffset + bob + (e.flyY ?? 0);
      }

      if (!e.burrowed && e.special !== "bomber" && e.special !== "treasure" && dist <= e.radius + (e.reach ?? 0.7) && e.contactCd <= 0 && this.invuln <= 0 && this.grounded) { // 공중(점프)·땅속엔 접촉 데미지 X · 자폭 박쥐·보물 고블린은 몸통 박치기 없음
        this.hurtPlayer(e.damage); e.contactCd = 0.6;
        if (e.affix?.includes("frost")) this.slowPlayer(1.8); // 서리 낀: 둔화
        if (e.model?.attack && !e.model.attacking && !e.model.skilling) { e.model.attacking = true; (e.model.loco ?? e.model.walk)?.fadeOut(0.1); e.model.attack.reset().setEffectiveWeight(1).fadeIn(0.1).play(); }
        else e.atkT = STATIC_ATK_DUR; // 정적/절차 모델 → 돌진 모션
        // 타격 임팩트: 접촉 지점 버스트 + 카메라 흔들림 + 사운드
        const ix = (p.x + e.obj.position.x) / 2, iz = (p.z + e.obj.position.z) / 2;
        this.spawnBurst(new THREE.Vector3(ix, p.y + 1.0, iz), 0xff5a3a, 10, 7);
        this.spawnRing(new THREE.Vector3(ix, p.y + 0.6, iz), 0xff7a4a, 3);
        this.camShake = Math.min(0.8, this.camShake + (e.isBoss ? 0.6 : e.isMini ? 0.4 : 0.22));
        this.sfx.play(e.isBoss || e.isMini ? "slam" : "hitHeavy", { size: 0.6, vol: e.isBoss ? 0.8 : 0.6 });
      }
    }
    // 자폭은 순회가 끝난 뒤 처리(폭발이 다른 몬스터를 쓰러뜨려 배열이 바뀌어도 순회가 꼬이지 않게)
    if (this.pendingBlasts.length) { const l = this.pendingBlasts; this.pendingBlasts = []; for (const b of l) if (!b.dead) this.bomberBlast(b, true); }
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
  // ===================== 보스 AI =====================
  // chase(추적) → [스킬(10초 쿨) | 돌진(예비동작 후 질주) | 슬램(전용 클립 타격 타이밍에 충격파)] → chase
  private updateBossAI(e: Enemy, dt: number, nx: number, nz: number): number {
    if (!e.phase2 && e.hp < e.maxHp * 0.5) {
      e.phase2 = true; e.speed *= 1.35; e.name = e.name + " (각성)";
      for (const m of e.flashMats) { m.userData.be = 0xff2200; m.userData.bi = 0.7; }
      const gy = this.terrainHeight(e.obj.position.x, e.obj.position.z);
      this.vfx.explosion(e.obj.position.x, gy, e.obj.position.z, 9, 0xff3a1a, 0xffd0a0, { deep: 0x8a1004, smoke: true }); this.vfx.shockwave(e.obj.position.x, gy, e.obj.position.z, 26, 0xff2200, { life: 0.9, int: 2.4 });
      this.camShake = Math.min(1.2, this.camShake + 0.8); this.announce(e.name, "#ff4a2a"); this.sfx.play("roar", { pitch: Math.max(0.55, 1.15 - e.scale * 0.18), dur: 1.6 }); this.sfx.play("explosion", { size: 1.2, vol: 0.8 });
    }
    const chargeSpd = e.phase2 ? 22 : 16; const cd = e.phase2 ? 2.4 : 4.2;
    const WIND = 0.55, DASH = 1.1; // 돌진: 예비동작 → 질주
    e.bossTimer -= dt;
    if (e.skillCd != null) e.skillCd -= dt;
    const list = e.bossKind ? BOSS_SKILLS[e.bossKind] : undefined;
    const m = e.model;
    const playOnce = (act: THREE.AnimationAction) => { if (!m) return; m.loco?.fadeOut(0.12); m.attack?.fadeOut(0.08); if (m.slam && m.slam !== act) m.slam.fadeOut(0.08); act.reset().setEffectiveWeight(1).fadeIn(0.12).play(); };
    if (e.state === "chase") {
      // 10초 쿨다운 스킬 우선 — 각성 시 쿨타임 단축. 스킬이 여러 개면 번갈아 사용.
      if (list?.length && (e.skillCd ?? 0) <= 0) {
        const idx = (e.skillIdx ?? 0) % list.length; const sk = list[idx];
        e.curSkill = idx; e.skillIdx = idx + 1;
        e.state = "skill"; e.stateTime = sk.cast; e.skilled = false; e.chanTick = 0; e.skillCd = (e.skillEvery ?? 10) * (e.phase2 ? 0.7 : 1);
        e.lockYaw = undefined;
        const act = m?.skills?.[sk.anim ?? idx] ?? null;
        if (m && act) { m.skill = act; m.skilling = true; m.attacking = false; playOnce(act); }
        else { e.atkT = STATIC_ATK_DUR * 1.6; } // 클립 없는 보스: 절차적 돌진 연출로 대체
        this.withElem(sk.color, () => this.bossSkillStart(e, sk, nx, nz));
        this.announce(sk.name, "#" + sk.color.toString(16).padStart(6, "0"));
        // 시전: 짐승 포효(보스 덩치별 음높이) + 속성 기 모으기
        this.sfx.play("roar", { pitch: Math.max(0.55, 1.2 - e.scale * 0.2) * (0.92 + Math.random() * 0.16), dur: 0.9, vol: 0.75 });
        this.sfx.play("cast", { elem: elemOfColor(sk.color), vol: 0.7 });
        return 0;
      }
      if (e.bossTimer <= 0) {
        if (Math.random() < 0.45) {
          e.state = "charge"; e.stateTime = WIND + DASH; e.chargeDir.set(nx, 0, nz); e.lockYaw = Math.atan2(nx, nz);
          this.sfx.play("roar", { pitch: Math.max(0.6, 1.3 - e.scale * 0.2), dur: 0.6, vol: 0.55 }); this.sfx.play("whooshBig", { vol: 0.9, delay: WIND }); this.sfx.play("quake", { dur: DASH, vol: 0.5, delay: WIND });
          for (const mt of e.flashMats) { mt.emissive.setHex(0xff3030); mt.emissiveIntensity = 0.9; }
          // 돌진 경로 예고선
          const gy = this.terrainHeight(e.obj.position.x, e.obj.position.z);
          const pts: THREE.Vector3[] = []; for (let i = 0; i <= 8; i++) { const d = e.radius + i * (chargeSpd * DASH / 8); const px = e.obj.position.x + nx * d, pz = e.obj.position.z + nz * d; pts.push(new THREE.Vector3(px, this.terrainHeight(px, pz) + 0.35, pz)); }
          this.vfx.ribbon(pts, e.radius * 1.2, 0xff3a2a, { hot: 0xffb0a0, life: WIND + 0.15, int: 1.4, body: 0.3 });
          this.vfx.smoke(e.obj.position.x, gy + 0.3, e.obj.position.z, 5, 2.2, 0x4a4036, 1.4, e.radius);
        } else {
          const slamAct = m?.slam ?? m?.attack ?? null;
          e.state = "slam"; e.slammed = false;
          e.stateTime = m?.slam ? m.slam.getClip().duration : 0.9;
          if (m && slamAct && !m.skilling) { m.attacking = true; playOnce(slamAct); }
          // 슬램 착탄 지점 예고
          const gy = this.terrainHeight(e.obj.position.x, e.obj.position.z);
          this.vfx.circle(e.obj.position.x, gy, e.obj.position.z, e.radius + 4, 0xff5a2a, { hot: 0xffd0a0, life: m?.slam ? (e.slamHit ?? 0.5) : 0.5, spin: 2, int: 1.6 });
        }
      }
      return e.speed;
    }
    if (e.state === "charge") {
      e.stateTime -= dt;
      if (e.stateTime > DASH) { // 예비동작: 제자리에서 땅을 긁으며 힘을 모음
        if (Math.random() < dt * 10) { const gy = this.terrainHeight(e.obj.position.x, e.obj.position.z); this.vfx.smoke(e.obj.position.x - nx * e.radius, gy + 0.2, e.obj.position.z - nz * e.radius, 1, 1.6, 0x5a4a3a, 1.2, e.radius * 0.6); }
        return 0;
      }
      e.obj.position.x += e.chargeDir.x * chargeSpd * dt; e.obj.position.z += e.chargeDir.z * chargeSpd * dt;
      if (Math.random() < dt * 14) { const gy = this.terrainHeight(e.obj.position.x, e.obj.position.z); this.vfx.smoke(e.obj.position.x, gy + 0.3, e.obj.position.z, 1, 2.4, 0x5a4a3a, 1.5, e.radius * 0.7); } // 질주 흙먼지
      if (e.stateTime <= 0) { e.state = "chase"; e.bossTimer = cd; e.lockYaw = undefined; for (const mt of e.flashMats) { mt.emissive.setHex(mt.userData.be as number); mt.emissiveIntensity = mt.userData.bi as number; } }
      return 0;
    }
    if (e.state === "skill") { // 시전 → hit 타이밍에 효과 발동(+지속형/이동형은 매 프레임)
      e.stateTime -= dt;
      const sk = list?.[e.curSkill ?? 0];
      const el = sk ? sk.cast - e.stateTime : 0; // 시전 경과 시간 = 클립 재생 시간
      if (sk) this.withElem(sk.color, () => { // 이 스킬에서 나는 모든 소리(지연 폭발 포함)에 속성 질감
        this.bossSkillTick(e, sk, el);
        if (!e.skilled && el >= sk.hit) { this.bossSkillEffect(e, sk); e.skilled = true; }
        if (sk.chan && el >= sk.hit && el <= sk.hit + sk.chan) this.bossChannel(e, sk, el, dt);
      });
      if (e.stateTime <= 0) {
        e.state = "chase"; e.bossTimer = cd; e.lockYaw = undefined;
        if (e.burrowed) { e.burrowed = false; e.obj.visible = true; }
        e.flyY = 0;
      }
      return 0;
    }
    // slam
    e.stateTime -= dt;
    const slamDur = m?.slam ? m.slam.getClip().duration : 0.9;
    const hitAt = m?.slam ? (e.slamHit ?? 0.5) : 0.5;
    if (!e.slammed && slamDur - e.stateTime >= hitAt) {
      const x = e.obj.position.x, z = e.obj.position.z, gy = this.terrainHeight(x, z);
      const fx = Math.sin(e.obj.rotation.y), fz = Math.cos(e.obj.rotation.y);
      const ix = x + fx * e.radius * 0.6, iz = z + fz * e.radius * 0.6; // 무기/주먹이 닿는 앞쪽
      this.spawnShock(ix, iz, 26); if (e.phase2) this.after(0.25, () => this.spawnShock(ix, iz, 20));
      this.vfx.explosion(ix, gy, iz, 4 + e.radius * 0.6, 0xffa05a, 0xfff0d0, { smoke: true, deep: 0x5a3a20 });
      this.vfx.smoke(ix, gy + 0.3, iz, 6, 3, 0x4a4036, 2.2, e.radius);
      this.hitAt(ix, iz, e.radius + 2.5, e.damage * 1.1);
      this.camShake = Math.min(1.1, this.camShake + 0.55);
      e.slammed = true; this.sfx.play("slam", { size: 1.3 }); this.sfx.play("elemHit", { elem: "earth", vol: 0.6 });
    }
    if (e.stateTime <= 0) { e.state = "chase"; e.bossTimer = cd; }
    return 0;
  }

  // ----- 보스 스킬: 시전 시작(위치/방향 준비) -----
  private bossSkillStart(e: Enemy, sk: BossSkill, nx: number, nz: number) {
    const p = this.player.position; const pos = e.obj.position;
    const gy = this.terrainHeight(pos.x, pos.z);
    this.spawnRing(new THREE.Vector3(pos.x, gy + 0.2, pos.z), sk.color, 22);
    if (sk.chan && (sk.pattern === "breath" || sk.pattern === "plague")) e.lockYaw = Math.atan2(nx, nz); // 브레스류: 시전 방향 고정(옆으로 피할 수 있게)
    if (sk.leap) { // 도약: 플레이어 앞까지 날아가 착지 — 착지점 예고
      const d = Math.hypot(p.x - pos.x, p.z - pos.z);
      const reach = Math.min(d - e.radius * 0.5, 34); const ux = (p.x - pos.x) / (d || 1), uz = (p.z - pos.z) / (d || 1);
      e.leapFrom = pos.clone(); e.leapTo = new THREE.Vector3(pos.x + ux * Math.max(0, reach), 0, pos.z + uz * Math.max(0, reach));
      e.lockYaw = Math.atan2(ux, uz);
      const ty = this.terrainHeight(e.leapTo.x, e.leapTo.z);
      this.vfx.circle(e.leapTo.x, ty, e.leapTo.z, e.radius + 5, sk.color, { hot: 0xffffff, life: sk.leap[1], spin: 2.5, int: 2.2 });
    }
    if (sk.pattern === "diveBomb") { // 연기 속으로 사라졌다가 플레이어 머리 위에서 강림
      this.vfx.smoke(pos.x, gy + 1, pos.z, 10, 3.4, 0x2a1038, 3, e.radius); this.vfx.burst(pos.x, gy + 3, pos.z, sk.color, 30, 10, 0xffffff);
      for (let i = 0; i < 14; i++) this.confetti(pos.x, gy + 3, pos.z, 10);
      const a = Math.random() * Math.PI * 2;
      pos.x = p.x + Math.cos(a) * 1.5; pos.z = p.z + Math.sin(a) * 1.5;
      e.lockYaw = Math.atan2(-Math.cos(a), -Math.sin(a));
      const ty = this.terrainHeight(pos.x, pos.z);
      this.vfx.circle(pos.x, ty, pos.z, 6.5, sk.color, { hot: 0xffffff, life: sk.hit, spin: -3, int: 2.4 });
      e.burrowed = true; // 착지 전까지 무적·접촉 X
    }
    if (sk.pattern === "burrow") e.lockYaw = Math.atan2(nx, nz);
    if (sk.pattern === "planetFall") { // 하늘로 비상(비행 중 무적·접촉 X) + 시네마틱 카메라
      e.burrowed = true; e.flyY = 0; e.lockYaw = Math.atan2(nx, nz);
      this.cineUntil = this.time + PLANET.impact + 0.5;
      this.vfx.shockwave(pos.x, gy, pos.z, 14, sk.color, { hot: 0xffffff, life: 0.7, int: 2.4 });
      this.vfx.smoke(pos.x, gy + 0.3, pos.z, 12, 3.6, 0x1a0c26, 2.6, e.radius * 1.4);
      this.vfx.burst(pos.x, gy + 1, pos.z, sk.color, 34, 14, 0xffffff);
      this.camShake = Math.min(1.2, this.camShake + 0.5); this.sfx.blip(55, 0.9, "sawtooth", 0.09);
    }
    if (sk.pattern === "voidBreath" || sk.pattern === "abyssCleave") e.lockYaw = Math.atan2(nx, nz);
    if (sk.pattern === "shadowBlink") e.beatIdx = 0;
    if (sk.pattern === "dimensionRend") { // X자 절단선: 플레이어 위치에서 교차하는 두 대각선(길이 64) 예고
      const yaw = Math.atan2(p.x - pos.x, p.z - pos.z); e.lockYaw = yaw; e.lines = [];
      for (const off of [Math.PI / 4, -Math.PI / 4]) {
        const a = yaw + off, dx = Math.sin(a) * 32, dz = Math.cos(a) * 32;
        const ln = { ax: p.x - dx, az: p.z - dz, bx: p.x + dx, bz: p.z + dz }; e.lines.push(ln);
        const pts: THREE.Vector3[] = []; for (let i = 0; i <= 16; i++) { const u = i / 16, x = ln.ax + (ln.bx - ln.ax) * u, z = ln.az + (ln.bz - ln.az) * u; pts.push(new THREE.Vector3(x, this.terrainHeight(x, z) + 0.4, z)); }
        this.vfx.ribbon(pts, 3.2, 0xd08cff, { hot: 0xffffff, life: sk.hit, int: 1.2, body: 0.35 });
      }
      this.vfx.circle(p.x, this.terrainHeight(p.x, p.z), p.z, 5, 0xd08cff, { hot: 0xffffff, life: sk.hit, spin: 6, int: 2.4 });
    }
  }
  // ===================== 추가 보스 스킬 =====================
  // 공통 도우미: 지면 위 선분 예고 리본
  private groundLine(ax: number, az: number, bx: number, bz: number, w: number, color: number, life: number, hot = 0xffffff, int = 1.2) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 18; i++) { const u = i / 18, x = ax + (bx - ax) * u, z = az + (bz - az) * u; pts.push(new THREE.Vector3(x, this.terrainHeight(x, z) + 0.35, z)); }
    this.vfx.ribbon(pts, w, color, { hot, life, int, body: 0.35 });
  }
  /** 선분들 중 하나라도 플레이어와 가까우면 1회 피해 */
  private hitLines(lines: { ax: number; az: number; bx: number; bz: number }[], w: number, dmg: number): boolean {
    if (this.invuln > 0) return false; const p = this.player.position;
    for (const l of lines) if (this.segDist(p.x, p.z, l.ax, l.az, l.bx, l.bz) < w) { this.hurtPlayer(dmg); return true; }
    return false;
  }
  /** 예고 원 → delay 뒤 폭발(판정 + 연출 콜백) */
  private warnBlast(x: number, z: number, r: number, delay: number, color: number, hot: number, dmg: number, fx: (gy: number) => void, jumpable = false) {
    const gy = this.terrainHeight(x, z);
    this.vfx.circle(x, gy, z, r, color, { hot, life: delay + 0.12, spin: 3, int: 2.2 });
    this.after(delay, () => { fx(gy); this.hitAt(x, z, r, dmg, jumpable); });
  }
  /** 일정 시간 플레이어를 (cx,cz) 쪽으로 끌어당김 — 보스가 죽으면 즉시 중단 */
  private pullPlayer(e: Enemy, cx: number, cz: number, dur: number, speed: number, radius: number) {
    for (let t = 0; t < dur; t += 0.05) this.after(t, () => {
      if (e.dead) return; const p = this.player.position; const dx = cx - p.x, dz = cz - p.z, d = Math.hypot(dx, dz);
      if (d < 0.5 || d > radius) return;
      const k = Math.min(d - 0.4, speed * 0.05) / d; p.x += dx * k; p.z += dz * k;
    });
  }
  /** 하늘에서 내리꽂히는 유성 줄기(낙하 직전 섬광) */
  private skyStreak(x: number, z: number, color: number, hot: number, h = 26) {
    const gy = this.terrainHeight(x, z);
    for (let i = 0; i < 6; i++) this.vfx.emit(x + (Math.random() - 0.5) * 0.8, gy + h - i * 1.5, z + (Math.random() - 0.5) * 0.8, 0, -90, 0, { life: 0.26, size: 1.3, size1: 0.4, color: hot, color1: color, hdr: 3, stretch: 2.4 });
  }

  /** 새 스킬 패턴 처리 — 처리했으면 true */
  private bossSkillExtra(e: Enemy, sk: BossSkill, dmg: number): boolean {
    const x = e.obj.position.x, z = e.obj.position.z, gy = this.terrainHeight(x, z);
    const p = this.player.position, px = p.x, pz = p.z, pgy = this.terrainHeight(px, pz);
    const toP = Math.atan2(px - x, pz - z), P2 = e.phase2;
    const shake = (v: number) => { this.camShake = Math.min(1.2, this.camShake + v); };
    const C = sk.color;
    switch (sk.pattern) {
      // ───── 정령의 신: 뿌리 감옥 — 가시 고리로 가두고 안쪽에서 뿌리가 차례로 폭발, 마지막에 정령수 대폭발 ─────
      case "rootPrison": {
        const R = P2 ? 8 : 7;
        shake(0.45); this.sfx.blip(70, 0.45, "sawtooth", 0.08);
        this.vfx.circle(px, pgy, pz, R, C, { hot: 0xeaffd0, life: 2.4, spin: -1.6, int: 2.4 });
        this.vfx.circle(px, pgy, pz, R * 0.55, 0x4a8a1a, { hot: 0xd8ffa0, life: 2.4, spin: 2.4, int: 1.6 });
        this.leafStorm(px, pgy, pz, R);
        this.after(0.2, () => this.spikeRing(px, pz, R, 0x3a5a1a, 0x9ce86a, 4.6, dmg * 0.5)); // 감옥 벽(점프로 넘기)
        const n = P2 ? 5 : 4;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, d = R * (0.35 + Math.random() * 0.45);
          const bx = px + Math.cos(a) * d, bz = pz + Math.sin(a) * d;
          this.after(0.35 + i * 0.22, () => this.warnBlast(bx, bz, 2.6, 0.7, C, 0xeaffd0, dmg * 0.8, (g) => {
            this.spikeBurst(bx, bz, 9, 2, 4, 0.5, 0x4a3018, 0x9ce86a); this.vfx.pillar(bx, g, bz, 1.6, 9, C, { hot: 0xeaffd0, life: 0.6, int: 2.2 });
            this.leafStorm(bx, g, bz, 2.4); shake(0.18); this.sfx.blip(120, 0.15, "square", 0.05);
          }));
        }
        this.after(0.6, () => this.warnBlast(px, pz, R * 0.5, 1.5, 0xc8ff6a, 0xffffff, dmg * 1.3, (g) => {
          this.vfx.pillar(px, g, pz, R * 0.5, 26, C, { hot: 0xffffff, life: 1.1, int: 3 });
          this.vfx.shockwave(px, g, pz, R * 1.6, C, { hot: 0xffffff, life: 0.8, int: 2.6 });
          this.spikeBurst(px, pz, 16, R * 0.5, 6, 0.7, 0x4a3018, 0xc8ff6a); this.leafStorm(px, g, pz, R);
          this.vfx.motes(px, g, pz, R * 0.6, 40, 0xd8ffa0, 8, 0.24); this.vfx.flash(px, g + 3, pz, C, 70, 24, 0.5);
          shake(0.6); this.sfx.blip(55, 0.6, "sawtooth", 0.1);
        }));
        return true;
      }
      // ───── 클레오파트라: 태양 봉인 — 플레이어 둘레 네 오벨리스크를 잇는 태양 광선 결계(변 + 대각선) ─────
      case "sunSeal": {
        const S = P2 ? 9 : 8, rot = Math.random() * Math.PI / 2;
        const cs: [number, number][] = [0, 1, 2, 3].map((k) => { const a = rot + Math.PI / 4 + k * Math.PI / 2; return [px + Math.cos(a) * S, pz + Math.sin(a) * S]; });
        const lines = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]].map(([i, j]) => ({ ax: cs[i][0], az: cs[i][1], bx: cs[j][0], bz: cs[j][1] }));
        shake(0.4); this.sfx.blip(220, 0.5, "triangle", 0.07);
        for (const [cx, cz] of cs) { // 오벨리스크 강림
          const g = this.terrainHeight(cx, cz);
          this.vfx.pillar(cx, g, cz, 0.9, 30, 0xffd24a, { hot: 0xffffff, life: 2.2, int: 2.6 });
          this.spikeBurst(cx, cz, 4, 0.5, 5.5, 0.7, 0xc8a050, 0xfff0a0);
          this.vfx.circle(cx, g, cz, 2.2, 0xffd24a, { hot: 0xffffff, life: 2.2, spin: 4, int: 2.4 });
        }
        for (const l of lines) this.groundLine(l.ax, l.az, l.bx, l.bz, 2.6, 0xffc83a, 1.15, 0xfff4c0, 1.1);
        this.vfx.circle(px, pgy, pz, S * 0.8, 0xffd24a, { hot: 0xffffff, life: 1.3, spin: 1.2, int: 1.4 });
        this.after(1.15, () => {
          for (const l of lines) {
            const a = new THREE.Vector3(l.ax, this.terrainHeight(l.ax, l.az) + 1.2, l.az), b = new THREE.Vector3(l.bx, this.terrainHeight(l.bx, l.bz) + 1.2, l.bz);
            this.vfx.lightning(a, b, 0xffd24a, { width: 1.1, jag: 0.3, branches: 3, hot: 0xffffff, life: 0.35 });
            this.groundLine(l.ax, l.az, l.bx, l.bz, 3.2, 0xffe08a, 0.4, 0xffffff, 3);
            for (let u = 0.15; u < 1; u += 0.25) { const mx = l.ax + (l.bx - l.ax) * u, mz = l.az + (l.bz - l.az) * u; this.vfx.burst(mx, this.terrainHeight(mx, mz) + 1, mz, 0xffd24a, 6, 7, 0xffffff); }
          }
          this.hitLines(lines, 1.6, dmg);
          this.vfx.flash(px, pgy + 4, pz, 0xffd24a, 90, 30, 0.5); this.vfx.shockwave(px, pgy, pz, S * 1.4, 0xffd24a, { hot: 0xffffff, life: 0.6, int: 2.4 });
          shake(0.55); this.sfx.blip(880, 0.3, "sawtooth", 0.06); this.sfx.blip(110, 0.5, "sawtooth", 0.08);
        });
        return true;
      }
      // ───── 설인 예티: 대눈사태 — 부채꼴 세 갈래로 빙산 가시가 연쇄 돌진 ─────
      case "avalanche": {
        const ways = P2 ? [-0.5, -0.25, 0, 0.25, 0.5] : [-0.35, 0, 0.35]; const L = 36;
        shake(0.5); this.sfx.blip(60, 0.5, "sawtooth", 0.09);
        this.vfx.shockwave(x, gy, z, 12, C, { hot: 0xffffff, life: 0.6, int: 2.2 }); this.snowBurst(x, gy, z, 8);
        for (const off of ways) {
          const a = toP + off, dx = Math.sin(a), dz = Math.cos(a);
          this.groundLine(x, z, x + dx * L, z + dz * L, 3.6, C, 0.55, 0xffffff, 1.0);
          for (let k = 0; k < 18; k++) {
            const d = e.radius + 1 + k * 2, sx = x + dx * d, sz = z + dz * d;
            this.after(0.55 + k * 0.05, () => {
              const g = this.terrainHeight(sx, sz);
              this.vfx.spike(sx, g, sz, 3.4 + Math.random() * 1.8, 1.1, 0x9fd8ff, 0xffffff, { life: 1.3, tiltX: dz * 0.4, tiltZ: -dx * 0.4 });
              if (k % 3 === 0) { this.snowBurst(sx, g, sz, 2); this.vfx.shockwave(sx, g, sz, 3, 0xbff4ff, { hot: 0xffffff, life: 0.35, int: 1.6 }); }
              if (this.hitAt(sx, sz, 2.2, dmg)) this.slowPlayer(1.6);
              if (k % 4 === 0) this.sfx.blip(300 - k * 10, 0.05, "square", 0.03);
            });
          }
        }
        return true;
      }
      // ───── 삼두룡: 용암 대지 분열 — 보스에서 방사형으로 대지가 갈라지며 용암이 분출, 균열에 용암 웅덩이 ─────
      case "lavaRift": {
        const n = P2 ? 8 : 6, L = 32;
        shake(0.7); this.sfx.blip(45, 0.7, "sawtooth", 0.1);
        this.vfx.explosion(x, gy, z, 8, 0xff5a1a, 0xffd0a0, { deep: 0x8a1004, smoke: true });
        for (let i = 0; i < n; i++) {
          const a = toP + (i / n) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
          this.groundLine(x, z, x + dx * L, z + dz * L, 3, 0xff4a10, 0.95, 0xffd080, 1.4);
          for (let k = 0; k < 11; k++) {
            const d = e.radius + 1.5 + k * 2.8, sx = x + dx * d, sz = z + dz * d;
            this.after(0.95 + k * 0.045, () => {
              const g = this.terrainHeight(sx, sz);
              this.vfx.pillar(sx, g, sz, 1.2, 7 + Math.random() * 4, 0xff5a1a, { hot: 0xffe0a0, life: 0.55, int: 2.6 });
              if (k % 2 === 0) this.vfx.explosion(sx, g, sz, 2.4, 0xff6a1a, 0xfff0c0, { smoke: false, decal: true, deep: 0x5a0a02 });
              if (k % 4 === 1) this.addPool(sx, sz, 2.2, 3.5, dmg * 0.18, 0xff5a1a, 0x3a0802);
              this.hitAt(sx, sz, 2.1, dmg);
            });
          }
        }
        this.after(0.95, () => { shake(0.6); this.sfx.blip(70, 0.5, "sawtooth", 0.09); });
        return true;
      }
      // ───── 좀비왕: 망자의 군단 — 역병 노바 + 사방에 무덤이 열리며 좀비 군단 소환 ─────
      case "deathLegion": {
        const R = P2 ? 13 : 11;
        shake(0.5); this.sfx.blip(50, 0.6, "sawtooth", 0.1);
        this.vfx.circle(x, gy, z, R, C, { hot: 0xeaffd0, life: 1.1, spin: -2.6, int: 2.4 });
        this.vfx.smoke(x, gy + 0.4, z, 10, 3.4, 0x1e2a16, 2.6, R * 0.6);
        this.after(1.0, () => {
          this.vfx.shockwave(x, gy, z, R * 1.1, C, { hot: 0xffffff, life: 0.7, int: 2.6 });
          this.vfx.pillar(x, gy, z, 3, 22, 0x6aff4a, { hot: 0xeaffd0, life: 0.9, int: 2.4 });
          this.spikeRing(x, z, R * 0.6, 0xcfc6a8, 0x9aff6a, 3.6, dmg * 0.6);
          this.hitAt(x, z, R, dmg, true); // 점프로 회피 가능한 노바
          shake(0.6);
        });
        const summon = P2 ? 6 : 4;
        for (let i = 0; i < summon; i++) {
          const a = (i / summon) * Math.PI * 2 + Math.random() * 0.4, d = 6 + Math.random() * 3, gx = x + Math.cos(a) * d, gz = z + Math.sin(a) * d;
          const g = this.terrainHeight(gx, gz);
          this.vfx.decal(gx, g, gz, 2.2, 0x1a2412, 0x6aa040, 3);
          this.after(1.2 + i * 0.12, () => {
            this.spikeBurst(gx, gz, 6, 1.6, 2.8, 0.35, 0xcfc6a8, 0x9aff6a); this.vfx.burst(gx, g + 0.6, gz, 0x9aff6a, 14, 7, 0xeaffd0);
            if (!this.preview && !e.dead) this.spawnEnemy("zombie", { x: gx, z: gz });
          });
        }
        for (let i = 0; i < 3; i++) { const a = Math.random() * Math.PI * 2, d = 2 + Math.random() * 6; this.after(1.3, () => this.addPool(px + Math.cos(a) * d, pz + Math.sin(a) * d, 2.6, 4, dmg * 0.15, 0x8fe03a, 0x1a2a0a)); }
        return true;
      }
      // ───── 조커: 죽음의 룰렛 — 플레이어 둘레 8칸 중 안전칸 2개만 남기고 전부 폭발 ─────
      case "roulette": {
        const R = 10, N = 8, safe0 = Math.floor(Math.random() * N), safe = new Set([safe0, (safe0 + 1) % N]);
        const rot = Math.random() * Math.PI * 2;
        shake(0.35); this.sfx.blip(660, 0.2, "square", 0.05);
        this.vfx.circle(px, pgy, pz, R, C, { hot: 0xffffff, life: 1.6, spin: 6, int: 2 });
        for (let k = 0; k < N; k++) { // 칸 경계선
          const a = rot + (k / N) * Math.PI * 2; this.groundLine(px, pz, px + Math.cos(a) * R, pz + Math.sin(a) * R, 0.5, 0xffffff, 1.5, 0xffffff, 1.4);
        }
        for (let k = 0; k < N; k++) {
          const a = rot + ((k + 0.5) / N) * Math.PI * 2, cx = px + Math.cos(a) * R * 0.58, cz = pz + Math.sin(a) * R * 0.58, g = this.terrainHeight(cx, cz);
          if (safe.has(k)) { this.vfx.circle(cx, g, cz, 2.6, 0x7aff4a, { hot: 0xffffff, life: 1.5, spin: -4, int: 2 }); continue; }
          this.vfx.circle(cx, g, cz, 3.2, k % 2 ? 0xff4adf : 0xb84dff, { hot: 0xffffff, life: 1.45, spin: 5, int: 2.4 });
          this.after(1.45 + k * 0.03, () => {
            this.vfx.explosion(cx, g, cz, 3.6, k % 2 ? 0xff4adf : 0xb84dff, 0xffffff, { smoke: false });
            for (let c = 0; c < 6; c++) this.confetti(cx, g + 1, cz, 8);
          });
        }
        this.after(1.45, () => {
          const q = this.player.position, d = Math.hypot(q.x - px, q.z - pz);
          if (d < R) { let a = Math.atan2(q.z - pz, q.x - px) - rot; a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); const k = Math.floor(a / (Math.PI * 2 / N)); if (!safe.has(k) && this.invuln <= 0) this.hurtPlayer(dmg); }
          shake(0.55); this.sfx.blip(90, 0.4, "sawtooth", 0.08); this.sfx.blip(1320, 0.15, "square", 0.04);
        });
        return true;
      }
      // ───── 전갈: 유사지옥 — 플레이어를 소용돌이 중심으로 끌어당긴 뒤 독침 분출 ─────
      case "quicksand": {
        const R = P2 ? 12 : 10, dur = 1.9;
        shake(0.4); this.sfx.blip(80, 0.6, "sawtooth", 0.07);
        this.vfx.circle(px, pgy, pz, R, 0xd8b070, { hot: 0xfff0c0, life: dur + 0.4, spin: 7, int: 1.8 });
        this.vfx.circle(px, pgy, pz, 3.6, C, { hot: 0xffffff, life: dur + 0.4, spin: -9, int: 2.6 });
        this.vfx.decal(px, pgy, pz, R * 0.8, 0x3a2a14, 0xd8b070, dur + 1.5);
        for (let t = 0; t < dur; t += 0.1) this.after(t, () => { // 모래 소용돌이 입자
          for (let k = 0; k < 4; k++) { const a = Math.random() * Math.PI * 2, d = 2 + Math.random() * R; this.vfx.emit(px + Math.cos(a) * d, pgy + 0.3, pz + Math.sin(a) * d, -Math.sin(a) * 9 - Math.cos(a) * 4, 0.6, Math.cos(a) * 9 - Math.sin(a) * 4, { tex: 2, life: 0.8, size: 0.8, size1: 1.6, color: 0xc8a060, hdr: 1, alpha: 0.55, add: 0, drag: 1 }); }
        });
        this.pullPlayer(e, px, pz, dur, P2 ? 4.2 : 3.4, R + 2);
        this.after(dur, () => this.warnBlast(px, pz, 3.8, 0.35, C, 0xffffff, dmg, (g) => {
          this.spikeBurst(px, pz, 14, 3.4, 6, 0.6, 0x3a1a4a, 0xc06aff); this.vfx.burst(px, g + 1, pz, C, 30, 12, 0xffffff);
          this.vfx.pillar(px, g, pz, 3.5, 14, C, { hot: 0xffffff, life: 0.7, int: 2.6 });
          this.addPool(px, pz, 4, 4, dmg * 0.2, 0xb04dff, 0x2a0a3a); shake(0.6); this.sfx.blip(60, 0.5, "sawtooth", 0.1);
        }));
        return true;
      }
      // ───── 미라: 왕가의 저주 추적 — 플레이어 위치를 쫓는 저주 낙인 4연타 → 대형 모래 기둥 ─────
      case "curseHunt": {
        const n = P2 ? 5 : 4;
        shake(0.3); this.sfx.blip(140, 0.4, "sawtooth", 0.06);
        for (let i = 0; i < n; i++) this.after(i * 0.5, () => {
          if (e.dead) return; const q = this.player.position, qx = q.x, qz = q.z;
          this.warnBlast(qx, qz, 3.2, 0.7, C, 0xfff0c0, dmg, (g) => {
            this.vfx.pillar(qx, g, qz, 2.6, 16, 0xe8b84a, { hot: 0xfff4d0, life: 0.6, int: 2.6 });
            this.spikeBurst(qx, qz, 8, 2.4, 3.6, 0.45, 0xc8a050, 0xfff0a0); this.vfx.smoke(qx, g + 0.4, qz, 5, 2.4, 0x6a5638, 2.4, 1.6);
            this.vfx.decal(qx, g, qz, 3, 0x2a1a06, 0xe8b84a, 3); shake(0.25); this.sfx.blip(100, 0.2, "sawtooth", 0.06);
          });
        });
        this.after(n * 0.5 + 0.2, () => { if (e.dead) return; const q = this.player.position, qx = q.x, qz = q.z;
          this.warnBlast(qx, qz, 5.5, 0.9, 0xffd24a, 0xffffff, dmg * 1.4, (g) => {
            this.vfx.pillar(qx, g, qz, 5, 34, 0xe8b84a, { hot: 0xffffff, life: 1, int: 3 });
            this.vfx.shockwave(qx, g, qz, 14, 0xe8b84a, { hot: 0xffffff, life: 0.7, int: 2.6 });
            this.spikeBurst(qx, qz, 18, 5, 5, 0.6, 0xc8a050, 0xfff0a0); this.vfx.flash(qx, g + 3, qz, 0xffd24a, 80, 26, 0.5);
            shake(0.7); this.sfx.blip(50, 0.6, "sawtooth", 0.1);
          });
        });
        return true;
      }

      // ═════ 심연의 군주(최종보스 1페이지) ═════
      // 심연 십자 낙인: 플레이어 위치에 거대한 십자 참격 3연(매번 45° 회전, 위치 재조준)
      case "abyssCross": {
        const n = P2 ? 4 : 3, L = 28;
        for (let i = 0; i < n; i++) this.after(i * 0.75, () => {
          if (e.dead) return; const q = this.player.position, cx = q.x, cz = q.z, g = this.terrainHeight(cx, cz);
          const base = Math.random() * Math.PI / 2 + i * Math.PI / 4;
          const lines = [0, Math.PI / 2].map((o) => { const a = base + o, dx = Math.sin(a) * L, dz = Math.cos(a) * L; return { ax: cx - dx, az: cz - dz, bx: cx + dx, bz: cz + dz }; });
          for (const l of lines) this.groundLine(l.ax, l.az, l.bx, l.bz, 2.8, C, 0.8, 0xf0e0ff, 1.1);
          this.vfx.circle(cx, g, cz, 4, C, { hot: 0xffffff, life: 0.8, spin: 6, int: 2.4 });
          this.sfx.blip(260, 0.1, "square", 0.04);
          this.after(0.8, () => {
            for (const l of lines) {
              const yaw = Math.atan2(l.bx - l.ax, l.bz - l.az);
              this.groundLine(l.ax, l.az, l.bx, l.bz, 3.6, 0xd8b0ff, 0.35, 0xffffff, 3.2);
              for (const u of [0.2, 0.5, 0.8]) { const mx = l.ax + (l.bx - l.ax) * u, mz = l.az + (l.bz - l.az) * u; this.vfx.slash(mx, this.terrainHeight(mx, mz) + 1.6, mz, yaw + Math.PI / 2, { radius: 7, color: C, hot: 0xffffff, arc: 1.6, width: 0.3, tilt: Math.PI / 2, life: 0.32, int: 2.6, sparks: 8 }); }
            }
            this.vfx.pillar(cx, g, cz, 2, 24, 0x7a2aff, { hot: 0xffffff, life: 0.5, int: 2.6 }); this.vfx.decal(cx, g, cz, 5, 0x0c0414, C, 3);
            this.hitLines(lines, 1.7, dmg); shake(0.5); this.sfx.blip(110, 0.25, "sawtooth", 0.08);
          });
        });
        return true;
      }
      // 공허의 검무: 영혼검 10자루가 군주를 중심으로 회전하며 나선형으로 퍼져나감
      case "bladeDance": {
        const n = P2 ? 12 : 10, life = 2.6, R0 = 3, R1 = 24, spin = 2.2, cx = x, cz = z;
        shake(0.4); this.sfx.blip(180, 0.5, "sawtooth", 0.06);
        this.vfx.circle(cx, gy, cz, R1, C, { hot: 0xf0e0ff, life: 0.5, spin: 3, int: 1.2 });
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2;
          const sw = this.vfx.fresMesh(this.vfx.geo.crystal, 0x6a2aff, 0xf0e0ff, 0.9, 2.2);
          sw.mesh.scale.set(0.32, 0.12, 2.6);
          let last = 0;
          this.vfx.add(sw.mesh, life, (k) => {
            const t = k * life, r = R0 + (R1 - R0) * Math.min(1, t / (life * 0.85)), a = a0 + t * spin * (1 + (1 - t / life) * 0.6);
            const sx = cx + Math.cos(a) * r, sz = cz + Math.sin(a) * r, g = this.terrainHeight(sx, sz);
            sw.mesh.position.set(sx, g + 1.4 + Math.sin(t * 6 + i) * 0.3, sz); sw.mesh.rotation.set(0.25, -a, 0);
            sw.mat.uniforms.uT.value = Math.min(1, t * 4) * (1 - Math.max(0, (t - life + 0.3) / 0.3));
            if (t - last > 0.03) { last = t; this.vfx.emit(sx, g + 1.4, sz, 0, 0.5, 0, { life: 0.35, size: 0.7, size1: 0.1, color: 0xf0e0ff, color1: C, hdr: 2.4 }); if (!e.dead) this.hitAt(sx, sz, 1.5, dmg * 0.6); }
          }, [sw.entry]);
        }
        for (let t = 0.2; t < life; t += 0.4) this.after(t, () => this.sfx.blip(220 + Math.random() * 80, 0.06, "square", 0.03));
        return true;
      }
      case "planetFall": this.planetFall(e, sk, dmg); return true;
      // 심연의 일식: 플레이어 상공에 검은 태양 → 붕괴하며 대폭발 + 12갈래 심연창 방사
      case "abyssEclipse": {
        const cx = px, cz = pz, g = pgy, R = P2 ? 10 : 9, T = 1.8, H = 15;
        shake(0.5); this.sfx.blip(40, 1.2, "sawtooth", 0.09);
        const sun = this.vfx.fresMesh(this.vfx.geo.sphere, 0x08020e, 0x9b4dff, 1, 2.4);
        this.vfx.add(sun.mesh, T + 0.15, (k) => {
          const t = k * (T + 0.15), s = t < T ? 1 + t * 2.4 : (1 + T * 2.4) * (1 - (t - T) / 0.15);
          sun.mesh.position.set(cx, g + H - Math.max(0, t - T + 0.4) * 12, cz); sun.mesh.scale.setScalar(Math.max(0.05, s));
          if (Math.random() < 0.6) { const a = Math.random() * Math.PI * 2, d = s * 2.6; this.vfx.emit(cx + Math.cos(a) * d, g + H + (Math.random() - 0.5) * d, cz + Math.sin(a) * d, -Math.cos(a) * 6, 0, -Math.sin(a) * 6, { life: 0.4, size: 0.4, size1: 0.05, color: 0xe0c0ff, color1: C, hdr: 2.6, stretch: 0.8 }); }
        }, [sun.entry]);
        this.vfx.circle(cx, g, cz, R, C, { hot: 0xffffff, life: T + 0.1, spin: -2, int: 2.4 });
        this.vfx.circle(cx, g, cz, R * 0.5, 0x3a0a6a, { hot: 0xd0a0ff, life: T + 0.1, spin: 4, int: 2 });
        this.vfx.pillar(cx, g, cz, 0.6, H, C, { hot: 0xffffff, life: T, int: 1.2 });
        this.after(T, () => {
          this.vfx.explosion(cx, g, cz, R, 0x6a2aff, 0xf0e0ff, { deep: 0x12041e, smoke: true });
          this.vfx.pillar(cx, g, cz, R * 0.7, 40, C, { hot: 0xffffff, life: 1, int: 3.2 });
          for (let k = 0; k < 3; k++) this.after(k * 0.12, () => this.vfx.shockwave(cx, g, cz, R * (1.6 + k * 0.8), k === 1 ? 0xffffff : C, { hot: 0xffffff, life: 0.7, int: 2.6 }));
          this.vfx.flash(cx, g + 4, cz, C, 140, 40, 0.7);
          this.hitAt(cx, cz, R, dmg); shake(1); this.sfx.blip(35, 1, "sawtooth", 0.12);
          // 12갈래 심연창: 예고 0.6초 후 분출
          const lines = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2 + 0.13; return { ax: cx + Math.cos(a) * R, az: cz + Math.sin(a) * R, bx: cx + Math.cos(a) * (R + 22), bz: cz + Math.sin(a) * (R + 22) }; });
          for (const l of lines) this.groundLine(l.ax, l.az, l.bx, l.bz, 2, C, 0.6, 0xf0e0ff, 1);
          this.after(0.6, () => {
            for (const l of lines) for (let u = 0; u <= 1; u += 0.2) { const sx = l.ax + (l.bx - l.ax) * u, sz = l.az + (l.bz - l.az) * u; this.vfx.spike(sx, this.terrainHeight(sx, sz), sz, 4.5, 0.6, 0x1a0a28, 0xb06bff, { life: 1, delay: u * 0.2 }); }
            this.hitLines(lines, 1.4, dmg * 0.6); shake(0.4); this.sfx.blip(90, 0.3, "sawtooth", 0.07);
          });
        });
        return true;
      }

      // ═════ 공허의 포식자(최종보스 2페이지) ═════
      // 천공 섬멸 격자포: 하늘에서 평행 광선 다발이 3차례(가로·세로·대각) 내리쏟아져 격자로 전장을 지짐
      case "laserGrid": {
        const n = 6, gap = 6, L = 36;
        shake(0.5); this.sfx.blip(70, 0.8, "sawtooth", 0.08);
        for (let w = 0; w < 3; w++) this.after(w * 1.05, () => {
          if (e.dead) return; const q = this.player.position, cx = q.x, cz = q.z;
          const a = toP + [Math.PI / 2, 0, Math.PI / 4][w], ux = Math.sin(a), uz = Math.cos(a), vx = uz, vz = -ux; // u=광선 방향, v=간격 방향
          const sh = (w === 1 ? 0.5 : 0) * gap + (Math.random() - 0.5) * 1.2;
          const lines = Array.from({ length: n }, (_, i) => { const o = (i - (n - 1) / 2) * gap + sh; const mx = cx + vx * o, mz = cz + vz * o; return { ax: mx - ux * L, az: mz - uz * L, bx: mx + ux * L, bz: mz + uz * L }; });
          for (const l of lines) this.groundLine(l.ax, l.az, l.bx, l.bz, 2.2, C, 0.85, 0xffffff, 1.2);
          this.sfx.blip(440 + w * 110, 0.15, "square", 0.04);
          this.after(0.85, () => {
            for (const l of lines) {
              this.groundLine(l.ax, l.az, l.bx, l.bz, 3.4, 0xffe08a, 0.4, 0xffffff, 3.4);
              for (let u = 0; u <= 1; u += 0.25) { const sx = l.ax + (l.bx - l.ax) * u, sz = l.az + (l.bz - l.az) * u, g = this.terrainHeight(sx, sz);
                this.vfx.pillar(sx, g, sz, 1.1, 40, C, { hot: 0xffffff, life: 0.4, int: 3 });
                if (u === 0.5) this.vfx.explosion(sx, g, sz, 2.4, 0xffb030, 0xffffff, { smoke: false }); }
            }
            this.hitLines(lines, 1.5, dmg); shake(0.6); this.sfx.blip(120, 0.3, "sawtooth", 0.08);
          });
        });
        return true;
      }
      // 사건의 지평선: 플레이어 곁에 블랙홀 — 강착원반이 돌며 빨아들이다 내파 → 대폭발
      case "blackHole": {
        const a = Math.random() * Math.PI * 2, cx = px + Math.cos(a) * 7, cz = pz + Math.sin(a) * 7, g = this.terrainHeight(cx, cz), T = 2.8, R = 9;
        shake(0.6); this.sfx.blip(30, 1.5, "sawtooth", 0.1);
        const core = this.vfx.fresMesh(this.vfx.geo.sphere, 0x020004, 0xc06aff, 1, 2.8);
        this.vfx.add(core.mesh, T + 0.2, (k) => {
          const t = k * (T + 0.2), s = t < T ? Math.min(2.8, 0.3 + t * 2) : 2.8 * (1 - (t - T) / 0.2);
          core.mesh.position.set(cx, g + 3.2, cz); core.mesh.scale.setScalar(Math.max(0.05, s));
          for (let j = 0; j < 3; j++) { const b = Math.random() * Math.PI * 2, d = 4 + Math.random() * 10; this.vfx.emit(cx + Math.cos(b) * d, g + 3.2 + (Math.random() - 0.5) * 1.6, cz + Math.sin(b) * d, -Math.cos(b) * d * 1.6 - Math.sin(b) * 8, 0, -Math.sin(b) * d * 1.6 + Math.cos(b) * 8, { life: 0.55, size: 0.35, size1: 0.05, color: j ? 0xffc04a : 0xe0b0ff, color1: 0x6a2aff, hdr: 2.6, stretch: 0.9 }); }
        }, [core.entry]);
        for (let t = 0; t < T; t += 0.45) this.after(t, () => { this.vfx.circle(cx, g + 3.2, cz, 6.5, 0xffb030, { hot: 0xffffff, life: 0.55, spin: 9, int: 1.8 }); this.vfx.circle(cx, g, cz, R, C, { hot: 0xffffff, life: 0.5, spin: -5, int: 1.6 }); });
        this.pullPlayer(e, cx, cz, T, 5.4, 28);
        for (let t = 0.4; t < T; t += 0.5) this.after(t, () => { if (!e.dead) this.hitAt(cx, cz, 3, dmg * 0.35); });
        this.after(T, () => {
          this.vfx.explosion(cx, g, cz, R, 0x8a4dff, 0xffffff, { deep: 0x12041e, smoke: true });
          this.vfx.pillar(cx, g, cz, 4, 60, 0xffc04a, { hot: 0xffffff, life: 0.9, int: 3.4 });
          for (let k = 0; k < 4; k++) this.after(k * 0.1, () => this.vfx.shockwave(cx, g, cz, R + k * 7, k % 2 ? 0xffc04a : C, { hot: 0xffffff, life: 0.8, int: 2.6 }));
          this.vfx.motes(cx, g, cz, R, 70, 0xffd28a, 12, 0.3); this.vfx.flash(cx, g + 3, cz, 0xffc04a, 160, 44, 0.8);
          this.hitAt(cx, cz, R, dmg); shake(1.1); this.sfx.blip(28, 1.2, "sawtooth", 0.12);
        });
        return true;
      }
      // 멸망의 성운 낙하: 보스를 중심으로 3겹 고리의 유성우가 바깥으로 번지고, 마지막에 플레이어에게 거대 유성
      case "cataclysm": {
        shake(0.6); this.sfx.blip(40, 1, "sawtooth", 0.1);
        this.vfx.pillar(x, gy, z, 5, 70, C, { hot: 0xffffff, life: 1.2, int: 2.6 });
        for (let ring = 0; ring < 3; ring++) {
          const r = 9 + ring * 8, cnt = 9 + ring * 5, delay = 0.8 + ring * 0.5, rot = Math.random();
          for (let k = 0; k < cnt; k++) {
            const a = rot + (k / cnt) * Math.PI * 2, mx = x + Math.cos(a) * r, mz = z + Math.sin(a) * r;
            this.after(ring * 0.25, () => this.warnBlast(mx, mz, 3, delay - ring * 0.25, 0xff7a2a, 0xffe0a0, dmg * 0.8, (g) => {
              this.vfx.explosion(mx, g, mz, 3.2, 0xff8a2a, 0xfff0c0, { smoke: k % 3 === 0, deep: 0x5a1a04 });
            }));
            this.after(delay - 0.22, () => this.skyStreak(mx, mz, 0xff7a2a, 0xffffff));
          }
          this.after(delay, () => { shake(0.45); this.sfx.blip(70 - ring * 10, 0.35, "sawtooth", 0.08); });
        }
        this.after(2.3, () => { if (e.dead) return; const q = this.player.position, qx = q.x, qz = q.z;
          this.after(0.9, () => this.skyStreak(qx, qz, 0xffc04a, 0xffffff, 34));
          this.warnBlast(qx, qz, 7, 1.15, 0xffc04a, 0xffffff, dmg * 1.5, (g) => {
            this.vfx.explosion(qx, g, qz, 8, 0xffa030, 0xffffff, { deep: 0x5a1004, smoke: true });
            this.vfx.pillar(qx, g, qz, 6, 50, 0xffd24a, { hot: 0xffffff, life: 1, int: 3.2 });
            for (let k = 0; k < 3; k++) this.after(k * 0.12, () => this.vfx.shockwave(qx, g, qz, 12 + k * 8, k === 1 ? 0xffffff : 0xffc04a, { hot: 0xffffff, life: 0.8, int: 2.8 }));
            this.vfx.flash(qx, g + 4, qz, 0xffc04a, 160, 44, 0.8); shake(1.2); this.sfx.blip(30, 1.2, "sawtooth", 0.12);
          });
        });
        return true;
      }
    }
    return false;
  }

  // ═════════════ 심연 행성 낙하(최종보스 1페이지) ═════════════
  // 행성 재질/형상은 1회 생성 후 보관(최종보스 로드 시 예열 → 시전 순간 셰이더 컴파일 끊김 없음)
  private planetK: {
    geo: THREE.SphereGeometry; crust: THREE.ShaderMaterial; atmo: THREE.ShaderMaterial;
    ringGeo: THREE.RingGeometry; ring: THREE.ShaderMaterial; debGeo: THREE.IcosahedronGeometry; debMat: THREE.MeshStandardMaterial;
    warn: THREE.ShaderMaterial; beamGeo: THREE.CylinderGeometry; beam: THREE.ShaderMaterial;
  } | null = null;
  private getPlanetKit() {
    if (this.planetK) return this.planetK;
    const NOISE = /* glsl */`
      float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * n3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }`;
    const VS = /* glsl */`
      varying vec3 vP; varying vec3 vN; varying vec3 vW;
      void main(){ vP = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
    const add = (m: THREE.ShaderMaterial, side: THREE.Side = THREE.FrontSide) => {
      m.transparent = true; m.depthWrite = false; m.side = side; m.fog = false;
      m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
      m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneFactor;
      m.userData.outlineParameters = { visible: false }; return m;
    };
    // 지각: 어두운 암반 대륙 + 능선형 마그마 균열(맥동) + 형성 시 디졸브 가장자리 + 대기권 진입 시 전면 가열
    const crust = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uHeat: { value: 0 }, uForm: { value: 0 }, uDir: { value: new THREE.Vector3(0, -1, 0) } },
      vertexShader: VS,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform float uHeat; uniform float uForm; uniform vec3 uDir;
        varying vec3 vP; varying vec3 vN; varying vec3 vW;
        ${NOISE}
        void main(){
          vec3 p = normalize(vP);
          float dis = n3(p * 5.0) * 0.65 + fbm(p * 2.2) * 0.45;
          if (dis > uForm) discard;
          float edge = smoothstep(0.1, 0.0, uForm - dis);
          float c = fbm(p * 2.4);
          float r = abs(fbm(p * 3.6 + vec3(0.0, uTime * 0.04, 0.0)) - 0.5);
          float crack = smoothstep(0.045, 0.0, r);
          float glowC = smoothstep(0.16, 0.0, r);
          float crater = smoothstep(0.62, 0.7, n3(p * 7.0 + 3.0));
          vec3 N = normalize(vN); vec3 V = normalize(cameraPosition - vW);
          vec3 L = normalize(vec3(0.45, 0.8, 0.35));
          float dif = max(dot(N, L), 0.0) * 0.9 + 0.12;
          vec3 rock = mix(vec3(0.05, 0.025, 0.08), vec3(0.24, 0.17, 0.3), smoothstep(0.32, 0.72, c));
          rock = mix(rock, vec3(0.38, 0.3, 0.42), smoothstep(0.66, 0.8, c) * 0.6); // 고지대(밝은 암반)
          rock *= 1.0 - crater * 0.45;
          rock *= 0.8 + 0.4 * n3(p * 18.0);
          vec3 col = rock * dif;
          float pulse = 0.7 + 0.3 * sin(uTime * 3.2 + c * 14.0);
          vec3 magma = mix(vec3(0.5, 0.1, 1.0), vec3(1.0, 0.82, 1.0), crack);
          col += magma * (crack * 3.0 + glowC * 0.7) * pulse * (0.7 + uHeat * 0.8);
          col += vec3(0.7, 0.3, 1.0) * crater * glowC * 0.6;
          float lead = max(dot(N, uDir), 0.0);
          col += mix(vec3(1.0, 0.35, 0.15), vec3(1.0, 0.92, 0.75), lead * lead) * pow(lead, 1.8) * uHeat * 2.0;
          float fr = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          col += mix(vec3(0.55, 0.25, 1.0), vec3(1.0, 0.5, 0.3), uHeat) * fr * 1.2;
          col += vec3(0.85, 0.6, 1.0) * edge * 6.0;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    crust.userData.outlineParameters = { visible: false };
    // 대기: 가장자리가 부드럽게 빛나는 헤일로(진입 시 주황 플라스마)
    const atmo = add(new THREE.ShaderMaterial({
      uniforms: { uHeat: { value: 0 }, uA: { value: 0 } },
      vertexShader: VS,
      fragmentShader: /* glsl */`
        uniform float uHeat; uniform float uA; varying vec3 vP; varying vec3 vN; varying vec3 vW;
        void main(){
          vec3 V = normalize(cameraPosition - vW);
          float f = 1.0 - abs(dot(normalize(vN), V));
          float g = pow(f, 1.6) * (1.0 - pow(f, 6.0)) * 1.1;
          vec3 c = mix(vec3(0.5, 0.2, 1.0), vec3(1.0, 0.5, 0.22), uHeat) * (0.75 + uHeat * 0.9);
          gl_FragColor = vec4(c * g * uA, 0.0);
        }`,
    }), THREE.BackSide);
    // 고리: 줄무늬 띠 + 빛 알갱이
    const ring = add(new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uA: { value: 0 } },
      vertexShader: /* glsl */`varying vec2 vQ; void main(){ vQ = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform float uA; varying vec2 vQ;
        float h(float x){ return fract(sin(x * 91.7) * 43758.5); }
        void main(){
          float r = length(vQ); float t = (r - 1.55) / 1.15;
          float ang = atan(vQ.y, vQ.x);
          float bands = 0.45 + 0.55 * sin(t * 46.0 + h(floor(t * 9.0)) * 6.0) * sin(t * 13.0 + 1.3);
          float gap = smoothstep(0.42, 0.46, t) * (1.0 - smoothstep(0.5, 0.54, t));
          float edge = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.85, t);
          float sp = step(0.985, h(floor(ang * 60.0 + uTime * 2.0) + floor(t * 24.0) * 17.0));
          float a = edge * (0.35 + 0.65 * bands) * (1.0 - gap * 0.85);
          vec3 c = mix(vec3(0.4, 0.15, 0.85), vec3(0.95, 0.7, 1.0), bands * 0.6) * a * 0.85 + vec3(1.0, 0.9, 1.0) * sp * edge * 1.8;
          gl_FragColor = vec4(c * uA, 0.0);
        }`,
    }), THREE.DoubleSide);
    // 지면 조준 문양: 외곽 링 + 회전 룬 + 채워지는 게이지 + 고정 시 붉게
    const warn = add(new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFill: { value: 0 }, uLock: { value: 0 }, uA: { value: 0 } },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform float uFill; uniform float uLock; uniform float uA; varying vec2 vUv;
        void main(){
          vec2 q = vUv * 2.0 - 1.0; float r = length(q); if (r > 1.0) discard;
          float ang = atan(q.y, q.x);
          vec3 cA = mix(vec3(0.6, 0.25, 1.0), vec3(1.0, 0.3, 0.2), uLock);
          vec3 cH = mix(vec3(0.95, 0.85, 1.0), vec3(1.0, 0.85, 0.6), uLock);
          float rim = smoothstep(0.93, 0.965, r) * smoothstep(1.0, 0.985, r);
          float rim2 = smoothstep(0.79, 0.8, r) * smoothstep(0.815, 0.805, r);
          float runes = step(0.5, fract(ang / 6.2832 * 48.0 + uTime * 0.25)) * smoothstep(0.82, 0.83, r) * smoothstep(0.91, 0.9, r);
          float tick = step(0.82, fract(ang / 6.2832 * 12.0 - uTime * 0.4)) * smoothstep(0.55, 0.57, r) * smoothstep(0.64, 0.62, r);
          float star = 0.0; for (int i = 0; i < 3; i++) { float a = float(i) * 1.0472 + uTime * 0.15; vec2 d = vec2(cos(a), sin(a)); star += smoothstep(0.018, 0.0, abs(dot(q, vec2(-d.y, d.x)))) * step(r, 0.8); }
          float inside = step(r, uFill);
          float waves = (0.55 + 0.45 * sin(r * 34.0 - uTime * 9.0)) * inside * 0.32;
          float front = exp(-abs(r - uFill) * 55.0) * step(0.02, uFill);
          float core = smoothstep(0.12, 0.0, r) * 0.8;
          float blink = 1.0 + uLock * 0.6 * sin(uTime * 22.0);
          vec3 col = cA * (rim * 1.9 + rim2 * 1.0 + runes * 0.8 + tick * 1.0 + star * 0.6 + waves * 0.7 + core * 0.6) * blink + cH * front * 1.7;
          gl_FragColor = vec4(col * uA, 0.0);
        }`,
    }), THREE.DoubleSide);
    warn.polygonOffset = true; warn.polygonOffsetFactor = -4;
    // 인력 광선(행성 → 조준점): 흐르는 줄무늬
    const beam = add(new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uA: { value: 0 }, uLock: { value: 0 } },
      vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform float uA; uniform float uLock; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
        void main(){
          float f = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
          float core = pow(f, 3.0);
          float stripes = 0.5 + 0.5 * sin(vUv.y * 60.0 + uTime * 26.0);
          vec3 c = mix(vec3(0.55, 0.25, 1.0), vec3(1.0, 0.35, 0.25), uLock) * (core * 0.8 + stripes * core * 0.6) + vec3(1.0) * pow(f, 12.0) * 0.8;
          gl_FragColor = vec4(c * uA * smoothstep(0.0, 0.08, vUv.y), 0.0);
        }`,
    }), THREE.DoubleSide);
    const debMat = new THREE.MeshStandardMaterial({ color: 0x2a2232, roughness: 0.85, metalness: 0.1, emissive: 0x6a2acc, emissiveIntensity: 0.22, flatShading: true });
    debMat.userData.outlineParameters = { visible: false };
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true); beamGeo.translate(0, 0.5, 0);
    this.planetK = { geo: new THREE.SphereGeometry(1, 96, 64), crust, atmo, ringGeo: new THREE.RingGeometry(1.55, 2.7, 160, 1), ring, debGeo: new THREE.IcosahedronGeometry(1, 0), debMat, warn, beamGeo, beam };
    return this.planetK;
  }
  /** 최종보스 로드 시 행성 셰이더 예열 */
  private warmPlanet() {
    if (this.planetK || this.destroyed) return;
    const K = this.getPlanetKit(), g = new THREE.Group();
    for (const [geo, mat] of [[K.geo, K.crust], [K.geo, K.atmo], [K.ringGeo, K.ring], [K.debGeo, K.debMat], [K.geo, K.warn], [K.beamGeo, K.beam]] as [THREE.BufferGeometry, THREE.Material][]) {
      const m = new THREE.Mesh(geo, mat); m.scale.setScalar(0.001); g.add(m);
    }
    void this.warmObject(g);
  }
  /** 비상 → 체공 → 착지 (매 프레임) */
  private planetFlight(e: Enemy, sk: BossSkill, el: number) {
    const P = PLANET, pos = e.obj.position, H = e.scale * BOSS_MODEL_HEIGHT;
    let fy: number;
    if (el < P.rise) { const u = el / P.rise; fy = P.fly * (1 - (1 - u) ** 3); }
    else if (el < P.land0) fy = P.fly + Math.sin((el - P.rise) * 2.4) * 0.5;
    else if (el < P.land1) { const u = (el - P.land0) / (P.land1 - P.land0); fy = P.fly * (1 - u * u); }
    else fy = 0;
    e.flyY = fy;
    if (fy > 0.4 && e.burrowed) {
      const up = el < P.rise, down = el >= P.land0, by = pos.y + H * 0.5;
      for (let j = 0; j < 2; j++) { // 몸을 휘감는 보랏빛 기류
        const a = Math.random() * Math.PI * 2, d = e.radius * (0.4 + Math.random() * 0.7);
        this.vfx.emit(pos.x + Math.cos(a) * d, by + (Math.random() - 0.5) * H, pos.z + Math.sin(a) * d, -Math.sin(a) * 4, up ? -12 : down ? 12 : -2.5, Math.cos(a) * 4,
          { life: 0.5, size: 0.75, size1: 0.06, color: 0xf0e0ff, color1: sk.color, hdr: 2.6, stretch: 1.8 });
      }
      if (Math.random() < 0.35) { // 발밑으로 쏟아지는 하강 기류(지면 먼지)
        const gy = this.terrainHeight(pos.x, pos.z), a = Math.random() * Math.PI * 2;
        this.vfx.emit(pos.x + Math.cos(a) * 2, gy + 0.4, pos.z + Math.sin(a) * 2, Math.cos(a) * 9, 0.6, Math.sin(a) * 9, { life: 0.8, size: 1.2, size1: 2.6, color: 0x3a2a4a, alpha: 0.5, add: 0, drag: 2 });
      }
    }
    if (e.burrowed && el >= P.land1) { // 착지 강타
      e.burrowed = false; e.flyY = 0;
      const gy = this.terrainHeight(pos.x, pos.z);
      this.vfx.explosion(pos.x, gy, pos.z, 6, sk.color, 0xf0e0ff, { deep: 0x12041e, smoke: true });
      this.vfx.shockwave(pos.x, gy, pos.z, 16, sk.color, { hot: 0xffffff, life: 0.6, int: 2.6 });
      this.vfx.smoke(pos.x, gy + 0.3, pos.z, 10, 3.2, 0x1e1028, 2.4, e.radius * 1.5);
      this.hitAt(pos.x, pos.z, e.radius + 4, e.damage * 0.9, true);
      this.camShake = Math.min(1.2, this.camShake + 0.55); this.sfx.play("slam", { size: 1.5 });
    }
  }
  /** 행성 형성 → 조준 → 투하 → 충돌 (타격 시점에 1회 호출, 이후 타이머/이펙트로 진행) */
  private planetFall(e: Enemy, sk: BossSkill, dmg: number) {
    const P = PLANET, K = this.getPlanetKit(), C = sk.color, R = P.R, RB = P.blast;
    const tLock = P.lock - P.hit, tLaunch = P.launch - P.hit, tImp = P.impact - P.hit;
    const bp = e.obj.position, p0 = this.player.position;
    // 행성 정지 위치: 카메라가 바라보는 쪽(플레이어 너머) 하늘 — 시네마틱 카메라 화면 안에 들어오게
    const hx = p0.x - Math.sin(this.camYaw) * 18, hz = p0.z - Math.cos(this.camYaw) * 18;
    const hy = Math.max(this.terrainHeight(hx, hz), this.terrainHeight(p0.x, p0.z)) + 21;
    const pc = new THREE.Vector3(hx, hy, hz), launchFrom = new THREE.Vector3(), dir = new THREE.Vector3(0, -1, 0);
    let tx = p0.x, tz = p0.z, ty = this.terrainHeight(tx, tz), locked = false, gone = false;
    this.sfx.play("quake", { dur: 2.2, vol: 0.9 }); this.sfx.play("cast", { elem: "dark", vol: 1, pitch: 0.8 }); this.sfx.play("charge", { dur: 2.4, pitch: 0.6, vol: 0.7 });
    this.camShake = Math.min(1.2, this.camShake + 0.35);

    // ── 행성 본체(지각·대기·고리·공전 파편) ──
    const g = new THREE.Group(), crust = new THREE.Mesh(K.geo, K.crust), atmo = new THREE.Mesh(K.geo, K.atmo);
    const ringPivot = new THREE.Group(), ring = new THREE.Mesh(K.ringGeo, K.ring);
    ring.rotation.x = -Math.PI / 2; ringPivot.rotation.set(0.38, 0, 0.3); ringPivot.add(ring);
    const ND = 42, deb = new THREE.InstancedMesh(K.debGeo, K.debMat, ND), dum = new THREE.Object3D();
    const dd = Array.from({ length: ND }, (_, i) => ({ r: 1.5 + Math.random() * 1.6, a: Math.random() * Math.PI * 2, w: (0.35 + Math.random() * 0.6) * (i % 5 === 0 ? -1 : 1), inc: (Math.random() - 0.5) * 0.7, s: 0.025 + Math.random() * 0.06, sp: Math.random() * 6, out: 0 }));
    deb.frustumCulled = false; crust.frustumCulled = false; atmo.frustumCulled = false; ring.frustumCulled = false;
    g.add(crust, atmo, ringPivot, deb); g.position.copy(pc); g.scale.setScalar(0.01);
    let lastBolt = 0;
    this.vfx.add(g, tImp, (k, dt) => {
      const t = k * tImp;
      if (e.dead && !gone) { gone = true; g.visible = false; this.vfx.explosion(pc.x, pc.y, pc.z, R, C, 0xffffff, { smoke: true, deep: 0x12041e }); }
      if (gone) return;
      const form = Math.min(1, t / 1.35), fe = 1 - (1 - form) ** 3;
      let heat = 0, sc = R * (0.35 + 0.65 * fe);
      if (t < tLaunch) {
        const wind = Math.max(0, (t - tLock) / (tLaunch - tLock)); // 투하 직전: 살짝 들어올리며 응축
        pc.set(hx, hy + Math.sin(t * 1.7) * 0.4 + wind * wind * 3, hz);
        sc *= 1 + Math.sin(t * 9) * 0.015 + wind * 0.06; heat = wind * 0.3;
        launchFrom.copy(pc);
      } else {
        const u = Math.min(1, (t - tLaunch) / (tImp - tLaunch)), s = u ** 2.3;
        const end = new THREE.Vector3(tx, ty + R * 0.25, tz);
        dir.subVectors(end, launchFrom).normalize();
        pc.lerpVectors(launchFrom, end, s); heat = Math.min(1, 0.3 + u * 1.4);
        this.camShake = Math.min(1.2, this.camShake + dt * (0.6 + u * 2));
        // 대기권 진입 불꽃 꼬리 + 연기 + 떨어지는 불씨
        for (let j = 0; j < 4; j++) {
          const ox = (Math.random() - 0.5) * R * 1.3, oy = (Math.random() - 0.5) * R * 1.3, oz = (Math.random() - 0.5) * R * 1.3;
          const sp = 8 + Math.random() * 14;
          this.vfx.emit(pc.x - dir.x * R * 0.7 + ox, pc.y - dir.y * R * 0.7 + oy, pc.z - dir.z * R * 0.7 + oz, -dir.x * sp, -dir.y * sp, -dir.z * sp,
            { life: 0.4 + Math.random() * 0.3, size: R * (0.14 + Math.random() * 0.12), size1: R * 0.03, color: j % 3 ? 0xffb070 : 0xffe0c0, color1: j % 2 ? 0x7a2aff : 0xff4a1a, hdr: 1.7, drag: 1.5 });
        }
        if (Math.random() < 0.7) this.vfx.emit(pc.x - dir.x * R, pc.y - dir.y * R, pc.z - dir.z * R, -dir.x * 4 + (Math.random() - 0.5) * 3, 2, -dir.z * 4 + (Math.random() - 0.5) * 3,
          { life: 1.6, size: R * 0.6, size1: R * 1.5, color: 0x2a1a34, color1: 0x120a18, alpha: 0.55, add: 0, drag: 1.2 });
        if (Math.random() < 0.5) { const a = Math.random() * Math.PI * 2; this.vfx.emit(pc.x + Math.cos(a) * R, pc.y, pc.z + Math.sin(a) * R, Math.cos(a) * 6, 4, Math.sin(a) * 6, { life: 1.1, size: 0.5, size1: 0.1, color: 0xffe0a0, color1: 0xff5a2a, hdr: 2.6, grav: 14 }); }
      }
      g.position.copy(pc); g.scale.setScalar(sc);
      crust.rotation.y += dt * (0.22 + heat * 2.2); crust.rotation.x += dt * 0.04;
      // 대기: 진입 시 진행 반대 방향으로 늘어진 플라스마 코마
      atmo.lookAt(pc.x - dir.x, pc.y - dir.y, pc.z - dir.z);
      atmo.scale.set(1.3, 1.3, 1.3 + heat * 0.8); atmo.position.set(-dir.x * heat * 0.35, -dir.y * heat * 0.35, -dir.z * heat * 0.35);
      ring.rotation.z += dt * 0.5;
      ringPivot.scale.setScalar(1 + heat * 0.5);
      K.crust.uniforms.uTime.value = this.time; K.crust.uniforms.uHeat.value = heat; K.crust.uniforms.uForm.value = form * 1.3;
      (K.crust.uniforms.uDir.value as THREE.Vector3).copy(dir);
      K.atmo.uniforms.uHeat.value = heat; K.atmo.uniforms.uA.value = fe;
      K.ring.uniforms.uTime.value = this.time; K.ring.uniforms.uA.value = fe * Math.max(0, 1 - heat * 1.6);
      // 공전 파편(진입하면 바깥으로 흩어짐)
      for (let i = 0; i < ND; i++) {
        const d = dd[i]; d.a += dt * d.w; d.sp += dt * 3; if (heat > 0.35) d.out += dt * (2 + i % 3);
        const rr = d.r + d.out, ca = Math.cos(d.a), sa = Math.sin(d.a);
        dum.position.set(ca * rr, Math.sin(d.a * 2 + i) * 0.15 + sa * rr * d.inc, sa * rr);
        dum.rotation.set(d.sp, d.sp * 0.7, 0); dum.scale.setScalar(d.s * fe * Math.max(0, 1 - d.out * 0.4));
        dum.updateMatrix(); deb.setMatrixAt(i, dum.matrix);
      }
      deb.instanceMatrix.needsUpdate = true;
      // 형성: 사방에서 빨려드는 심연 에너지
      if (t < 1.8) for (let j = 0; j < 4; j++) {
        const v = new THREE.Vector3().randomDirection(), d = R * (2.4 + Math.random() * 1.5), spd = d / 0.5;
        this.vfx.emit(pc.x + v.x * d, pc.y + v.y * d, pc.z + v.z * d, -v.x * spd, -v.y * spd, -v.z * spd, { life: 0.5, size: 0.55, size1: 0.1, color: 0xe0c8ff, color1: C, hdr: 2.6, stretch: 1.4 });
      }
      // 군주 ↔ 행성을 잇는 심연 번개
      if (t < tLaunch && t - lastBolt > 0.22 && !e.dead) {
        lastBolt = t; const H = e.scale * BOSS_MODEL_HEIGHT;
        const a = new THREE.Vector3(bp.x + (Math.random() - 0.5) * 1.5, bp.y + H * (0.75 + Math.random() * 0.3), bp.z + (Math.random() - 0.5) * 1.5);
        const b = new THREE.Vector3(pc.x + (Math.random() - 0.5) * R, pc.y - sc * 0.8, pc.z + (Math.random() - 0.5) * R);
        this.vfx.lightning(a, b, C, { width: 0.45, jag: 0.9, branches: 2, hot: 0xffffff, life: 0.18 });
      }
    });

    // ── 지면 조준 문양(지형을 따라 굽음) + 인력 광선 ──
    const SEG = 28, warnGeo = new THREE.PlaneGeometry(RB * 2, RB * 2, SEG, SEG); warnGeo.rotateX(-Math.PI / 2);
    const wpos = warnGeo.attributes.position as THREE.BufferAttribute, base = Float32Array.from(wpos.array as Float32Array);
    const fitGround = () => {
      for (let i = 0; i < wpos.count; i++) { const x = base[i * 3], z = base[i * 3 + 2]; wpos.setY(i, this.terrainHeight(tx + x, tz + z) + 0.28); }
      wpos.needsUpdate = true;
    };
    fitGround();
    const tg = new THREE.Group(), warn = new THREE.Mesh(warnGeo, K.warn), beam = new THREE.Mesh(K.beamGeo, K.beam);
    warn.frustumCulled = false; beam.frustumCulled = false; warn.renderOrder = 9; beam.renderOrder = 11;
    tg.add(warn, beam);
    const up = new THREE.Vector3(0, 1, 0), bv = new THREE.Vector3();
    let lockFlashT = -1;
    this.vfx.add(tg, tImp + 0.05, (k, dt) => {
      const t = k * (tImp + 0.05);
      if (e.dead) { tg.visible = false; return; }
      if (!locked) {
        const q = this.player.position, dx = q.x - tx, dz = q.z - tz, d = Math.hypot(dx, dz), mv = Math.min(d, 16 * dt);
        if (d > 0.01) { tx += (dx / d) * mv; tz += (dz / d) * mv; ty = this.terrainHeight(tx, tz); fitGround(); }
        if (t >= tLock) { // 조준 고정 — 이제 피해야 한다
          locked = true; lockFlashT = t;
          this.vfx.shockwave(tx, ty, tz, RB, 0xff5a3a, { hot: 0xffffff, life: 0.45, int: 2.6 });
          this.vfx.flash(tx, ty + 3, tz, 0xff5a3a, 60, 30, 0.35);
          this.sfx.play("alarm", { freq: 880 }); this.sfx.play("alarm", { freq: 660, delay: 0.14 });
        }
      }
      warn.position.set(tx, 0, tz);
      const fill = Math.min(1, t / tImp);
      K.warn.uniforms.uTime.value = this.time; K.warn.uniforms.uFill.value = fill; K.warn.uniforms.uLock.value = locked ? 1 : 0;
      K.warn.uniforms.uA.value = Math.min(1, t * 3) * (lockFlashT >= 0 && t - lockFlashT < 0.15 ? 2.2 : 1);
      // 인력 광선: 조준점 → 행성 아랫면
      bv.set(pc.x - tx, pc.y - ty, pc.z - tz); const L = bv.length();
      beam.position.set(tx, ty, tz); beam.quaternion.setFromUnitVectors(up, bv.normalize());
      const bw = (locked ? 1.1 : 0.6) + Math.sin(this.time * 18) * 0.12;
      beam.scale.set(bw, Math.max(0.1, L - R * 0.6), bw);
      K.beam.uniforms.uTime.value = this.time; K.beam.uniforms.uLock.value = locked ? 1 : 0;
      K.beam.uniforms.uA.value = Math.min(1, Math.max(0, t - 0.6) * 2) * (t > tLaunch ? Math.max(0, 1 - (t - tLaunch) * 3) : 1);
      if (Math.random() < 0.5) { const a = Math.random() * Math.PI * 2, d = RB * (0.9 + Math.random() * 0.15); this.vfx.emit(tx + Math.cos(a) * d, this.terrainHeight(tx + Math.cos(a) * d, tz + Math.sin(a) * d) + 0.3, tz + Math.sin(a) * d, 0, 3 + Math.random() * 4, 0, { life: 0.7, size: 0.35, size1: 0.05, color: locked ? 0xffb090 : 0xe0c8ff, color1: locked ? 0xff3a2a : C, hdr: 2.2 }); }
    }, [], [warnGeo]);

    // ── 투하와 함께 쏟아지는 운석 파편 ──
    for (let i = 0; i < 9; i++) this.after(tLaunch + 0.05 + i * 0.08, () => {
      if (e.dead) return;
      // 카메라 반대편(화면 안쪽) 반원에만 — 카메라 바로 앞 폭발로 화면이 하얗게 덮이지 않게
      const fwd = Math.atan2(-Math.cos(this.camYaw), -Math.sin(this.camYaw)), a = fwd + (i / 8 - 0.5) * 2.6 + (Math.random() - 0.5) * 0.3;
      const d = RB * 0.8 + Math.random() * 9, mx = tx + Math.cos(a) * d, mz = tz + Math.sin(a) * d;
      this.after(0.52, () => this.skyStreak(mx, mz, 0xff7a3a, 0xffffff, 30));
      this.warnBlast(mx, mz, 2.8, 0.74, 0xff6a3a, 0xffe0c0, dmg * 0.35, (gg) => {
        this.vfx.explosion(mx, gg, mz, 2.6, 0xff7a3a, 0xffd8b0, { smoke: false, deep: 0x3a0c18 });
        this.spikeBurst(mx, mz, 4, 1.2, 2.2, 0.4, 0x24182c, 0xb06bff);
        this.camShake = Math.min(1.2, this.camShake + 0.12); this.sfx.play("explosion", { size: 0.6, vol: 0.55 });
      });
    });
    this.after(tLaunch, () => { if (!e.dead) { this.sfx.play("meteorFall", { dur: tImp - tLaunch, vol: 1.1, pitch: 0.8 }); this.sfx.play("whooshBig", { vol: 1 }); } });

    // ── 충돌: 대폭발 · 하늘을 찌르는 불기둥 · 4겹 충격파 · 가시 고리 2겹(점프) · 분화구와 용암 ──
    this.after(tImp, () => {
      if (e.dead) return;
      const x = tx, z = tz, gg = ty;
      this.hitAt(x, z, RB, dmg);
      this.vfx.flash(x, gg + 6, z, 0xffe8ff, 110, 60, 0.6);
      this.vfx.flash(x, gg + 2, z, C, 80, 45, 1.1);
      this.vfx.explosion(x, gg, z, RB * 1.1, 0x7a2aff, 0xf4e8ff, { deep: 0x12041e, smoke: true });
      this.vfx.explosion(x, gg, z, RB * 0.65, 0xff8a3a, 0xffffff, { smoke: false });
      this.vfx.fireball(x, gg + 2, z, RB * 0.55, 0x9b4dff, 0xffe0ff, 0.6, 0.3);
      this.vfx.pillar(x, gg, z, RB * 0.3, 90, C, { hot: 0xf0d8ff, life: 1.0, int: 1.3 });
      this.vfx.pillar(x, gg, z, RB * 0.12, 120, 0xffb070, { hot: 0xfff0e0, life: 0.6, int: 1.6 });
      for (let k = 0; k < 4; k++) this.after(k * 0.11, () => this.vfx.shockwave(x, gg, z, RB * (1.4 + k * 0.75), k % 2 ? 0xffffff : k === 2 ? 0xff7a3a : C, { hot: 0xffffff, life: 0.9, int: 2.8 }));
      this.vfx.decal(x, gg, z, RB * 1.05, 0x0a0410, C, 7);
      this.spikeBurst(x, z, 26, RB * 0.9, 7, 1.1, 0x1c1224, 0xb06bff);
      this.vfx.smoke(x, gg + 0.5, z, 26, 5.5, 0x1a0e22, 4, RB * 0.9);
      this.vfx.motes(x, gg, z, RB, 90, 0xe0c0ff, 14, 0.32);
      for (let i = 0; i < 60; i++) { // 행성 잔해 비산
        const a = Math.random() * Math.PI * 2, sp = 12 + Math.random() * 26;
        this.vfx.emit(x, gg + 1.5 + Math.random() * 3, z, Math.cos(a) * sp, 10 + Math.random() * 22, Math.sin(a) * sp, { life: 1.2 + Math.random() * 0.8, size: 0.55 + Math.random() * 0.5, size1: 0.15, color: i % 3 ? 0xffd2a0 : 0xe0c0ff, color1: i % 2 ? 0x9b4dff : 0xff4a1a, hdr: 2.6, grav: 26, drag: 0.4 });
      }
      // 팽창하는 심연 에너지 돔
      const dome = this.vfx.fresMesh(this.vfx.geo.sphere, 0x3a0a6a, 0xd8b0ff, 0.15, 1.2);
      this.vfx.add(dome.mesh, 0.8, (k) => { dome.mesh.position.set(x, gg, z); dome.mesh.scale.setScalar(RB * (0.3 + 1.6 * (1 - (1 - k) ** 3))); dome.mat.uniforms.uT.value = 1 - k; }, [dome.entry]);
      this.camShake = 1.2; this.sfx.play("explosion", { size: 2.6, vol: 1.2 }); this.sfx.play("thunder", { vol: 0.8, size: 1.2 }); this.sfx.play("elemHit", { elem: "dark", size: 1.6 }); this.sfx.play("quake", { dur: 2, vol: 0.8, delay: 0.2 });
      // 가시 고리 2겹 — 점프로 넘긴다
      this.after(0.3, () => this.spikeRing(x, z, RB + 5, 0x1c1224, 0xc48bff, 6, dmg * 0.45));
      this.after(0.65, () => this.spikeRing(x, z, RB + 12, 0x1c1224, 0xff8a5a, 6.5, dmg * 0.45));
      // 분화구 용암 웅덩이
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + Math.random() * 0.6, d = RB * (0.3 + Math.random() * 0.45); this.addPool(x + Math.cos(a) * d, z + Math.sin(a) * d, 2.4 + Math.random() * 0.8, 5, dmg * 0.1, 0xb04dff, 0x1a0624); }
    });
  }

  // 점-선분 거리(XZ)
  private segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1; const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2));
    return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
  }

  // ----- 보스 스킬: 시전 중 매 프레임(도약 이동/잠행/투척 조준) -----
  private bossSkillTick(e: Enemy, sk: BossSkill, el: number) {
    const pos = e.obj.position;
    if (sk.leap && e.leapFrom && e.leapTo) {
      const [l0, l1] = sk.leap;
      if (el >= l0 && el <= l1 + 0.05) {
        const u = Math.min(1, (el - l0) / (l1 - l0)); const s = u * u * (3 - 2 * u);
        pos.x = e.leapFrom.x + (e.leapTo.x - e.leapFrom.x) * s; pos.z = e.leapFrom.z + (e.leapTo.z - e.leapFrom.z) * s;
        if (Math.random() < 0.5) this.vfx.emit(pos.x, pos.y + e.scale * 1.2, pos.z, 0, -2, 0, { life: 0.5, size: 1.4, size1: 0.1, color: sk.color, hdr: 1.6, alpha: 0.6 });
      }
      if (el < l0 && el > l0 - 0.1 && Math.random() < 0.5) { const gy = this.terrainHeight(pos.x, pos.z); this.vfx.smoke(pos.x, gy + 0.3, pos.z, 4, 2.6, 0x5a4a3a, 2, e.radius); } // 도약 흙먼지
    }
    if (sk.pattern === "planetFall") this.planetFlight(e, sk, el);
    if (sk.pattern === "diveBomb" && e.burrowed && el < sk.hit) { // 낙하 잔상
      if (Math.random() < 0.6) { this.vfx.emit(pos.x + (Math.random() - 0.5) * 2, pos.y + e.scale * BOSS_MODEL_HEIGHT * (0.6 + Math.random()), pos.z + (Math.random() - 0.5) * 2, 0, 12, 0, { life: 0.35, size: 0.9, size1: 0.1, color: sk.color, hdr: 2.2, stretch: 2 }); }
    }
    if (sk.pattern === "shadowBlink") { // 박자 0.18초 전 순간이동 → 박자에 베기
      const beats = F1.blink.beats; const k = e.beatIdx ?? 0;
      if (k < beats.length * 2) {
        const bi = k >> 1, tele = (k & 1) === 0;
        if (tele && el >= beats[bi] - 0.2) { // 플레이어 옆/뒤로 순보
          const p = this.player.position, gy0 = this.terrainHeight(pos.x, pos.z);
          this.vfx.smoke(pos.x, gy0 + 1, pos.z, 6, 2.6, 0x14081e, 2, 2); this.vfx.burst(pos.x, gy0 + 2, pos.z, sk.color, 14, 6);
          const a = this.playerAngle + Math.PI + (bi - 1) * 1.6 + (Math.random() - 0.5) * 0.4; // 뒤·좌·우를 돌며
          pos.x = p.x + Math.sin(a) * (e.radius + 3); pos.z = p.z + Math.cos(a) * (e.radius + 3);
          e.lockYaw = Math.atan2(p.x - pos.x, p.z - pos.z);
          const gy1 = this.terrainHeight(pos.x, pos.z); this.vfx.smoke(pos.x, gy1 + 1, pos.z, 6, 2.6, 0x14081e, 2, 2); this.vfx.flash(pos.x, gy1 + 3, pos.z, sk.color, 40, 18, 0.25);
          e.beatIdx = k + 1; this.sfx.blip(320, 0.06, "square", 0.04);
        } else if (!tele && el >= beats[bi]) { // 베기
          const yaw = e.obj.rotation.y, gy1 = this.terrainHeight(pos.x, pos.z), R = e.radius + 5.5;
          const cx = pos.x + Math.sin(yaw) * 2, cz = pos.z + Math.cos(yaw) * 2;
          this.vfx.slash(cx, gy1 + 3.2, cz, yaw, { radius: R, color: sk.color, hot: 0xf0e0ff, arc: 2.6, width: 0.4, tilt: bi % 2 ? -0.25 : 0.25, life: 0.32, int: 2.4, sparks: 12, flip: bi % 2 === 1 });
          this.hitAt(cx + Math.sin(yaw) * R * 0.5, cz + Math.cos(yaw) * R * 0.5, R * 0.75, e.damage * sk.dmgMul);
          this.camShake = Math.min(0.9, this.camShake + 0.3); this.sfx.blip(140, 0.12, "sawtooth", 0.06);
          e.beatIdx = k + 1;
        }
      }
    }
    if (sk.pattern === "burrow") {
      const B = SC_BURROW;
      if (!e.burrowed && el >= B.sinkEnd && el < B.emerge) { // 완전히 잠김 → 플레이어 발밑으로 이동, 예고
        e.burrowed = true; e.obj.visible = false;
        const gy = this.terrainHeight(pos.x, pos.z); this.vfx.smoke(pos.x, gy + 0.3, pos.z, 8, 3.4, 0x6a5638, 2.4, e.radius); this.vfx.burst(pos.x, gy + 0.5, pos.z, 0xd8b070, 24, 8);
        const p = this.player.position; e.leapTo = new THREE.Vector3(p.x, 0, p.z);
        pos.x = p.x; pos.z = p.z;
        const ty = this.terrainHeight(p.x, p.z);
        this.vfx.circle(p.x, ty, p.z, 7, 0xd8b070, { hot: 0xfff0c0, life: B.emerge - el + 0.2, spin: 4, int: 2.4 });
      }
      if (e.burrowed && el < B.emerge && Math.random() < 0.4) { const gy = this.terrainHeight(pos.x, pos.z); this.vfx.smoke(pos.x + (Math.random() - 0.5) * 6, gy + 0.2, pos.z + (Math.random() - 0.5) * 6, 1, 1.8, 0x6a5638, 1.4, 1); } // 땅이 들썩임
      if (e.burrowed && el >= B.emerge) { e.burrowed = false; e.obj.visible = true; }
    }
  }

  // ----- 보스 스킬: 타격 시점 효과 -----
  private bossSkillEffect(e: Enemy, sk: BossSkill) {
    const x = e.obj.position.x, z = e.obj.position.z, gy = this.terrainHeight(x, z);
    const dmg = e.damage * sk.dmgMul; const p = this.player.position;
    const toP = Math.atan2(p.x - x, p.z - z);
    const shake = (v: number) => { this.camShake = Math.min(1.2, this.camShake + v); };
    if (this.bossSkillExtra(e, sk, dmg)) return; // 추가 스킬(아래 bossSkillExtra)
    switch (sk.pattern) {
      case "meteor": { // 천공의 운석우: 플레이어 주변에 예고 원 → 불덩이 연속 낙하
        shake(0.5); this.sfx.blip(60, 0.6, "sawtooth", 0.1);
        const n = e.phase2 ? 16 : 11;
        for (let i = 0; i < n; i++) { const first = i === 0; this.after(i * 0.13 + (first ? 0 : Math.random() * 0.08), () => this.spawnBossMeteor(dmg, first)); }
        return;
      }
      case "graves": { // 무덤의 손아귀: 지면 강타 → 플레이어 발밑/주변에 무덤 예고 → 뼈 손아귀 분출 + 좀비 소환
        this.vfx.shockwave(x, gy, z, 14, sk.color, { hot: 0xeaffd0, life: 0.6, int: 2.2 }); this.vfx.smoke(x, gy + 0.3, z, 7, 2.6, 0x26331c, 2, 3);
        shake(0.6); this.sfx.blip(55, 0.5, "sawtooth", 0.1);
        const n = e.phase2 ? 9 : 6; const summon = e.phase2 ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, d = i === 0 ? 0 : 3.5 + Math.random() * 8;
          const gx = p.x + Math.cos(a) * d, gz = p.z + Math.sin(a) * d; const g2 = this.terrainHeight(gx, gz);
          this.vfx.circle(gx, g2, gz, 3.2, sk.color, { hot: 0xeaffd0, life: 0.95, spin: -2.5, int: 2.2 });
          this.vfx.decal(gx, g2, gz, 2.6, 0x1a2412, 0x6aa040, 3.2);
          const doSummon = i > 0 && i <= summon;
          this.after(0.9, () => {
            this.spikeBurst(gx, gz, 7, 2.2, 3.4, 0.4, 0xcfc6a8, 0x9aff6a);
            this.vfx.burst(gx, g2 + 0.6, gz, 0x9aff6a, 18, 9, 0xeaffd0); this.vfx.smoke(gx, g2 + 0.3, gz, 4, 2, 0x1e2a16, 2.4, 1.2);
            this.hitAt(gx, gz, 3.4, dmg);
            if (doSummon && !this.preview) this.spawnEnemy("zombie", { x: gx, z: gz });
            shake(0.18); this.sfx.blip(90, 0.18, "square", 0.05);
          });
        }
        return;
      }
      case "breath": case "plague": { // 지속형: 시작 섬광만, 판정은 bossChannel
        const mp = this.mouthPoints(e)[0]; if (mp) this.vfx.flash(mp.x, mp.y, mp.z, sk.color, 60, 30, 0.4);
        this.sfx.blip(sk.pattern === "breath" ? 90 : 120, 0.5, "sawtooth", 0.09);
        return;
      }
      case "thornRing": { // 가시덩굴 회오리: 보스 중심으로 가시 고리가 3겹으로 퍼짐(점프로 회피)
        shake(0.45); this.vfx.shockwave(x, gy, z, 8, sk.color, { hot: 0xeaffd0, life: 0.5 }); this.leafStorm(x, gy, z, e.radius + 2);
        const rings = e.phase2 ? [6, 11, 16, 21] : [6, 11, 16];
        rings.forEach((r, i) => this.after(i * 0.24, () => this.spikeRing(x, z, e.radius * 0.5 + r, 0x5d7a2a, 0xc8ff7a, 3.6, dmg)));
        this.sfx.blip(110, 0.4, "sawtooth", 0.08);
        return;
      }
      case "leapSlam": case "iceLeap": { // 도약 착지: 폭발 + 가시/빙산 고리 확산 + 충격파
        const ice = sk.pattern === "iceLeap";
        const col = ice ? 0x9fd8ff : 0x7a9a3a, hot = ice ? 0xffffff : 0xdcffa0;
        this.vfx.explosion(x, gy, z, e.radius + 4, ice ? 0x9fe8ff : 0x9ce86a, hot, { deep: ice ? 0x3a7aaa : 0x3a5a1a, smoke: true });
        this.spawnShock(x, z, dmg * 0.6, ice ? 0x9fe8ff : 0x9ce86a);
        this.hitAt(x, z, e.radius + 3.5, dmg);
        this.spikeBurst(x, z, 12, e.radius + 2, 4.5, 0.6, col, hot);
        const rings = e.phase2 ? [e.radius + 6, e.radius + 11, e.radius + 16] : [e.radius + 6, e.radius + 11];
        rings.forEach((r, i) => this.after(0.15 + i * 0.2, () => this.spikeRing(x, z, r, col, hot, ice ? 4.2 : 3.4, dmg * 0.7)));
        if (ice) { if (Math.hypot(p.x - x, p.z - z) < e.radius + 12) this.slowPlayer(1.6); this.snowBurst(x, gy, z, e.radius + 6); }
        else this.leafStorm(x, gy, z, e.radius + 4);
        shake(0.9); this.sfx.blip(55, 0.5, "sawtooth", 0.1);
        return;
      }
      case "frostRoar": { // 빙하의 포효: 빙결 충격파 2연 + 얼음 가시 고리 + 눈보라, 범위 안이면 감속
        shake(0.6);
        this.spawnShock(x, z, dmg * 0.8, 0x9fe8ff); this.after(0.3, () => this.spawnShock(x, z, dmg * 0.6, 0xcff6ff));
        this.vfx.flash(x, gy + 5, z, 0x9fe8ff, 60, 40, 0.5);
        [e.radius + 5, e.radius + 10].forEach((r, i) => this.after(0.1 + i * 0.22, () => this.spikeRing(x, z, r, 0x9fd8ff, 0xffffff, 4, dmg * 0.6)));
        this.snowBurst(x, gy, z, 24);
        if (Math.hypot(p.x - x, p.z - z) < 26) this.slowPlayer(2.6);
        for (let i = 0; i < 10; i++) this.after(i * 0.2, () => this.snowBurst(this.player.position.x, this.terrainHeight(this.player.position.x, this.player.position.z), this.player.position.z, 10)); // 눈보라
        this.sfx.blip(130, 0.6, "sawtooth", 0.09);
        return;
      }
      case "sunBeams": { // 태양신의 심판: 플레이어 발밑/주변에 태양 문양 → 하늘에서 광선 낙하(2파)
        shake(0.4); this.vfx.pillar(x, gy, z, 3, 30, sk.color, { hot: 0xffffff, life: 0.6, int: 2.4 });
        const wave = (n: number, spread: number) => {
          const q = this.player.position;
          for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, d = i === 0 ? 0 : 4 + Math.random() * spread;
            const bx = q.x + Math.cos(a) * d, bz = q.z + Math.sin(a) * d; const by = this.terrainHeight(bx, bz);
            this.vfx.circle(bx, by, bz, 3.4, sk.color, { hot: 0xffffff, life: 0.85, spin: 3, int: 2.6 });
            this.after(0.85, () => {
              this.vfx.pillar(bx, by, bz, 3.2, 45, sk.color, { hot: 0xffffff, life: 0.55, int: 3 });
              this.vfx.explosion(bx, by, bz, 3.6, sk.color, 0xffffff, { smoke: false, deep: 0xb07a10 });
              this.hitAt(bx, bz, 3.4, dmg); shake(0.15);
            });
          }
        };
        wave(e.phase2 ? 9 : 6, 9); this.after(0.7, () => wave(e.phase2 ? 6 : 4, 7));
        this.sfx.blip(300, 0.4, "triangle", 0.07);
        return;
      }
      case "sandstorm": { // 사막의 모래폭풍: 플레이어를 쫓는 모래 회오리 소환
        shake(0.4); this.vfx.shockwave(x, gy, z, 12, sk.color, { life: 0.7 }); this.vfx.smoke(x, gy + 1, z, 10, 3.4, 0x8a7046, 3, e.radius + 2);
        const n = e.phase2 ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const a = toP + (i - (n - 1) / 2) * 1.1 + Math.PI / 2 * (i % 2 ? 1 : -1) * 0.3;
          this.bossFx.twisters.push({ x: x + Math.sin(a) * (e.radius + 4), z: z + Math.cos(a) * (e.radius + 4), life: 6.5, tick: 0, dmg, seed: Math.random() * 10, spd: 6 + i * 0.6 });
        }
        this.sfx.blip(90, 0.6, "sawtooth", 0.08);
        return;
      }
      case "cards": { // 죽음의 카드: 지팡이를 휘두르며 카드 부채꼴 3연사(각성 시 마지막에 전방위)
        const hy = e.obj.position.y + e.scale * BOSS_MODEL_HEIGHT * 0.5;
        for (let w = 0; w < 3; w++) this.after(w * 0.28, () => {
          const q = this.player.position; const base = Math.atan2(q.x - e.obj.position.x, q.z - e.obj.position.z);
          for (let i = 0; i < 9; i++) this.spawnCard(e.obj.position.x, hy, e.obj.position.z, base + (i - 4) * 0.17 + (w % 2 ? 0.085 : 0), dmg);
          this.sfx.blip(700 + w * 120, 0.06, "square", 0.04);
        });
        if (e.phase2) this.after(0.9, () => { for (let i = 0; i < 18; i++) this.spawnCard(e.obj.position.x, hy, e.obj.position.z, (i / 18) * Math.PI * 2, dmg); });
        return;
      }
      case "diveBomb": { // 마술사의 강림: 착지 폭발 + 주변에 깜짝 폭탄
        e.burrowed = false;
        this.vfx.explosion(x, gy, z, 7, sk.color, 0xffd0ff, { deep: 0x4a0a6a, smoke: true });
        this.spawnShock(x, z, dmg * 0.6, sk.color); this.hitAt(x, z, 6.5, dmg);
        for (let i = 0; i < 24; i++) this.confetti(x, gy + 2, z, 14);
        shake(0.9);
        const n = e.phase2 ? 9 : 6;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + Math.random() * 0.3, d = 8 + Math.random() * 3;
          const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d; const by = this.terrainHeight(bx, bz);
          this.vfx.circle(bx, by, bz, 3.4, 0xff5adf, { hot: 0xffffff, life: 1.0, spin: 5, int: 2.4 });
          this.after(1.0, () => { this.vfx.explosion(bx, by, bz, 4, 0xff5adf, 0xffffff, { deep: 0x6a0a8a, smoke: false }); for (let k = 0; k < 8; k++) this.confetti(bx, by + 1, bz, 10); this.hitAt(bx, bz, 3.4, dmg * 0.7); shake(0.12); });
        }
        this.sfx.blip(200, 0.4, "square", 0.08);
        return;
      }
      case "sandLine": { // 사막의 창격: 창을 내리꽂으면 플레이어 쪽으로 모래 가시가 일직선 분출(각성 시 3갈래)
        shake(0.6); this.vfx.explosion(x + Math.sin(toP) * e.radius, gy, z + Math.cos(toP) * e.radius, 4, sk.color, 0xfff0c0, { deep: 0x6a4a1a });
        const dirs = e.phase2 ? [toP - 0.38, toP, toP + 0.38] : [toP];
        for (const a of dirs) for (let i = 0; i < 10; i++) {
          const d = e.radius + 2 + i * 3.4; const sx = x + Math.sin(a) * d, sz = z + Math.cos(a) * d;
          this.after(i * 0.065, () => {
            this.spikeBurst(sx, sz, 4, 1.4, 3.6 + i * 0.15, 0.55, 0xc9a050, 0xfff0c0);
            this.vfx.smoke(sx, this.terrainHeight(sx, sz) + 0.3, sz, 2, 2, 0x8a7046, 2, 1);
            this.hitAt(sx, sz, 2.4, dmg);
          });
        }
        this.sfx.blip(80, 0.4, "sawtooth", 0.09);
        return;
      }
      case "spearThrow": { // 저주받은 창: 손에서 창을 던져 착탄 → 모래 폭발 + 저주 장판 + 해골 근위병 소환
        const hand = this.mouthPoints(e)[0] ?? new THREE.Vector3(x, e.obj.position.y + e.scale * 2, z);
        this.spawnSpear(hand, new THREE.Vector3(p.x, 0, p.z), dmg, e.phase2 ? 3 : 2);
        this.sfx.blip(160, 0.3, "sawtooth", 0.07);
        return;
      }
      case "venom": { // 독침 난사: 독침에서 포물선 독 덩이 연사 → 독 장판
        const t0 = SC_VENOM.shots[0];
        SC_VENOM.shots.forEach((s, i) => this.after(s - t0, () => {
          const tip = this.mouthPoints(e)[0] ?? new THREE.Vector3(x, e.obj.position.y + e.scale * 3, z);
          const q = this.player.position; const a = Math.random() * Math.PI * 2, d = i === 0 ? 0 : 1.5 + Math.random() * 5;
          this.spawnGlob(tip, new THREE.Vector3(q.x + Math.cos(a) * d, 0, q.z + Math.sin(a) * d), dmg);
          this.vfx.muzzle(tip.x, tip.y, tip.z, Math.sin(toP), Math.cos(toP), sk.color, 2);
          this.sfx.blip(260, 0.08, "square", 0.04);
        }));
        if (e.phase2) this.after(1.1, () => { for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const tip = this.mouthPoints(e)[0] ?? new THREE.Vector3(x, e.obj.position.y + 8, z); this.spawnGlob(tip, new THREE.Vector3(x + Math.sin(a) * 14, 0, z + Math.cos(a) * 14), dmg); } });
        return;
      }
      // ================= 최종보스 1페이지 「심연의 군주」 =================
      case "abyssCleave": { // 심연 참격: 내리벤 자리에서 초승달 검기 5줄기가 부채꼴로 날아감 + 지면 균열
        const yaw = e.obj.rotation.y, fx = Math.sin(yaw), fz = Math.cos(yaw);
        const ix = x + fx * (e.radius + 2), iz = z + fz * (e.radius + 2);
        this.vfx.shockwave(ix, gy, iz, 10, sk.color, { hot: 0xffffff, life: 0.5, int: 2 }); this.spikeBurst(ix, iz, 8, 2.5, 3.2, 0.5, 0x1a0a28, sk.color);
        this.hitAt(ix, iz, 5, dmg);
        const n = e.phase2 ? 7 : 5;
        for (let i = 0; i < n; i++) this.spawnWave(ix, gy + 1.6, iz, yaw + (i - (n - 1) / 2) * 0.22, dmg * 0.8, sk.color);
        for (let i = 1; i <= 8; i++) this.after(i * 0.04, () => { const d = e.radius + 2 + i * 3; const sx = x + fx * d, sz = z + fz * d; this.vfx.decal(sx, this.terrainHeight(sx, sz), sz, 2.2, 0x0c0414, sk.color, 2.5); });
        shake(0.8); this.sfx.blip(70, 0.4, "sawtooth", 0.1);
        return;
      }
      case "shadowBlink": return; // 박자별 처리(bossSkillTick)
      case "swordRain": { // 공허의 검우: 하늘에서 거대한 망령검이 표식마다 내리꽂힘(첫 검은 플레이어 정조준)
        this.vfx.shockwave(x, gy, z, 12, sk.color, { hot: 0xffffff, life: 0.6, int: 1.8 }); this.vfx.pillar(x, gy, z, 3, 50, sk.color, { hot: 0xffffff, life: 0.6, int: 1.6 });
        const n = e.phase2 ? 20 : 14;
        for (let i = 0; i < n; i++) this.after(i * 0.11, () => {
          const q = this.player.position; const a = Math.random() * Math.PI * 2, d = i === 0 ? 0 : 2.5 + Math.random() * 11;
          this.spawnFallingSword(e, q.x + Math.cos(a) * d, q.z + Math.sin(a) * d, dmg, sk.color);
        });
        shake(0.6); this.sfx.blip(220, 0.4, "triangle", 0.07);
        return;
      }
      case "abyssNova": { // 심연 폭발: 땅에 꽂은 대검 중심으로 플레이어를 빨아들임(채널) → 종료 시 대폭발
        this.vfx.circle(x, gy, z, 18, sk.color, { hot: 0xffffff, life: F1.nova.chan + 0.2, spin: -5, int: 2.4 });
        this.bossFx.pull = { x, z, t: F1.nova.chan, str: e.phase2 ? 11 : 8.5, col: sk.color };
        this.after(F1.nova.chan, () => {
          const g2 = this.terrainHeight(x, z);
          this.vfx.fireball(x, g2 + 2, z, 7, 0x3a1060, 0xc8a8ff, 0.5, 0.55); this.vfx.decal(x, g2, z, 10, 0x08020e, sk.color, 4);
          this.vfx.shockwave(x, g2, z, 13, sk.color, { hot: 0xe8d8ff, life: 0.6, int: 1.4 }); this.vfx.smoke(x, g2 + 1, z, 8, 4, 0x0c0612, 3, 6);
          for (let r = 0; r < 3; r++) this.after(r * 0.14, () => this.spawnShock(x, z, dmg * 0.5, sk.color));
          this.spikeRing(x, z, 9, 0x1a0a28, sk.color, 5, dmg * 0.6); this.after(0.18, () => this.spikeRing(x, z, 15, 0x1a0a28, sk.color, 4.4, dmg * 0.5));
          this.hitAt(x, z, 10, dmg);
          this.camShake = Math.min(1.4, this.camShake + 1.1); this.sfx.blip(45, 0.7, "sawtooth", 0.12);
        });
        this.sfx.blip(90, 0.6, "sawtooth", 0.08);
        return;
      }
      case "dimensionRend": { // 차원 절단: 예고된 X자 선을 따라 공간이 연쇄 폭발
        for (const ln of e.lines ?? []) {
          for (let i = 0; i <= 16; i++) this.after(i * 0.025, () => {
            const u = i / 16, sx = ln.ax + (ln.bx - ln.ax) * u, sz = ln.az + (ln.bz - ln.az) * u, sy = this.terrainHeight(sx, sz);
            // 화구는 4칸마다 하나만(겹치면 블룸 과포화로 화면이 하얗게 날아감), 나머지는 어두운 균열+가시
            if (i % 4 === 0) this.vfx.fireball(sx, sy + 1, sz, 2.2, 0x7a3acc, 0xd8c0ff, 0.35, 0.3);
            this.vfx.decal(sx, sy, sz, 2.4, 0x0c0414, sk.color, 3);
            if (i % 2 === 0) this.vfx.spike(sx, sy, sz, 4 + Math.random() * 2, 0.5, 0x1a0a28, sk.color, { life: 1 });
          });
          const pts: THREE.Vector3[] = []; for (let i = 0; i <= 16; i++) { const u = i / 16, px2 = ln.ax + (ln.bx - ln.ax) * u, pz2 = ln.az + (ln.bz - ln.az) * u; pts.push(new THREE.Vector3(px2, this.terrainHeight(px2, pz2) + 1.5, pz2)); }
          this.vfx.ribbon(pts, 1.0, 0xe8d8ff, { hot: 0xffffff, life: 0.3, int: 1.6 }); this.vfx.ribbon(pts, 3.6, 0x5a1a9a, { hot: sk.color, life: 0.5, int: 0.8 });
          if (this.segDist(p.x, p.z, ln.ax, ln.az, ln.bx, ln.bz) < 2.6) this.hitAt(p.x, p.z, 1, dmg);
        }
        shake(1.0); this.sfx.blip(55, 0.6, "sawtooth", 0.12);
        return;
      }
      // ================= 최종보스 2페이지 「공허의 포식자」 =================
      case "voidLeap": { // 포식의 도약: 착지 대폭발 + 촉수 가시 고리 3겹 + 충격파
        const col = sk.color;
        this.vfx.explosion(x, gy, z, e.radius + 5, col, 0xfff0c0, { deep: 0x3a1a04, smoke: true });
        this.spawnShock(x, z, dmg * 0.6, col); this.after(0.2, () => this.spawnShock(x, z, dmg * 0.5, 0x9b4dff));
        this.hitAt(x, z, e.radius + 4, dmg);
        this.spikeBurst(x, z, 16, e.radius + 3, 7, 0.9, 0x1a1008, col);
        [e.radius + 7, e.radius + 13, e.radius + 19].forEach((r, i) => this.after(0.12 + i * 0.18, () => this.spikeRing(x, z, r, 0x1a1008, col, 5.5, dmg * 0.6)));
        shake(1.3); this.sfx.blip(40, 0.6, "sawtooth", 0.12);
        return;
      }
      case "voidBreath": { const mp = this.mouthPoints(e)[0]; if (mp) this.vfx.flash(mp.x, mp.y, mp.z, sk.color, 70, 40, 0.5); this.sfx.blip(70, 0.6, "sawtooth", 0.1); return; }
      case "tentacleHell": { // 촉수 지옥: 플레이어를 뒤쫓아 거대 촉수가 연쇄로 솟음
        this.vfx.shockwave(x, gy, z, 16, sk.color, { hot: 0xfff0c0, life: 0.6, int: 1.8 }); this.vfx.smoke(x, gy + 0.5, z, 10, 4, 0x140c04, 2.5, 5);
        const n = e.phase2 ? 16 : 11;
        for (let i = 0; i < n; i++) this.after(i * 0.2, () => {
          const q = this.player.position; const fx = Math.sin(this.playerAngle), fz = Math.cos(this.playerAngle);
          const tx = q.x + fx * 1.5 + (Math.random() - 0.5) * 2, tz = q.z + fz * 1.5 + (Math.random() - 0.5) * 2, ty = this.terrainHeight(tx, tz);
          this.vfx.circle(tx, ty, tz, 3.2, sk.color, { hot: 0xfff0c0, life: 0.55, spin: 5, int: 2.2 }); this.vfx.decal(tx, ty, tz, 3, 0x140c04, sk.color, 2.5);
          this.after(0.55, () => {
            const t2 = this.terrainHeight(tx, tz);
            for (let k = 0; k < 4; k++) { const a = Math.random() * Math.PI * 2, d = Math.random() * 1.6; this.vfx.spike(tx + Math.cos(a) * d, t2, tz + Math.sin(a) * d, 8 + Math.random() * 4, 0.8 + Math.random() * 0.4, 0x1a1008, sk.color, { life: 1.3, tiltX: Math.sin(a) * 0.35, tiltZ: -Math.cos(a) * 0.35, delay: k * 0.03 }); }
            this.vfx.burst(tx, t2 + 1, tz, sk.color, 14, 9); this.hitAt(tx, tz, 3, dmg);
            this.camShake = Math.min(1, this.camShake + 0.15); this.sfx.blip(80, 0.12, "square", 0.05);
          });
        });
        shake(0.7);
        return;
      }
      case "voidStars": { // 별의 붕괴: 금빛·보랏빛 별이 쏟아짐
        shake(0.6); this.sfx.blip(60, 0.6, "sawtooth", 0.1);
        const n = e.phase2 ? 24 : 16;
        for (let i = 0; i < n; i++) { const first = i === 0; this.after(i * 0.1 + (first ? 0 : Math.random() * 0.06), () => this.spawnBossMeteor(dmg, first, i % 2 ? { c: 0xffc04a, hot: 0xfff4c0, deep: 0x8a4a04 } : { c: 0x9b4dff, hot: 0xf0e0ff, deep: 0x2a0a40 })); }
        return;
      }
      case "gravityCollapse": { // 중력 붕괴: 강한 인력 채널 → 종료 시 붕괴 대폭발(반경 16)
        this.vfx.circle(x, gy, z, 22, sk.color, { hot: 0xffffff, life: F2.gravity.chan + 0.2, spin: -6, int: 2.4 });
        this.bossFx.pull = { x, z, t: F2.gravity.chan, str: e.phase2 ? 15 : 12, col: sk.color };
        this.after(F2.gravity.chan, () => {
          const g2 = this.terrainHeight(x, z);
          // 밝은 대폭발 대신: 어두운 화구 + 충격파 + 균열 가시 고리(블룸 과포화 방지)
          this.vfx.fireball(x, g2 + 3, z, 9, 0x3a1a6a, 0xb08cff, 0.6, 0.6); this.vfx.decal(x, g2, z, 14, 0x08020e, 0x8a4dff, 4);
          this.vfx.shockwave(x, g2, z, 18, 0xffc04a, { hot: 0xfff0c0, life: 0.7, int: 1.4 }); this.vfx.smoke(x, g2 + 1, z, 10, 5, 0x0c0612, 3, 8);
          this.spikeRing(x, z, 8, 0x1a1008, 0xffc04a, 6, dmg * 0.4); this.after(0.15, () => this.spikeRing(x, z, 14, 0x1a1008, 0x8a4dff, 5, dmg * 0.4));
          this.vfx.pillar(x, g2, z, 6, 50, 0x8a4dff, { hot: 0xd8c0ff, life: 0.6, int: 0.9 });
          for (let r = 0; r < 4; r++) this.after(r * 0.12, () => this.spawnShock(x, z, dmg * 0.4, r % 2 ? 0xffc04a : sk.color));
          this.hitAt(x, z, 16, dmg);
          this.camShake = Math.min(1.5, this.camShake + 1.3); this.sfx.blip(35, 0.8, "sawtooth", 0.14);
        });
        this.sfx.blip(60, 0.8, "sawtooth", 0.09);
        return;
      }
      case "voidOrbs": { // 공허 구체: 박자마다 추적 구체 부채꼴 발사
        const t0 = F2.orbs.shots[0];
        F2.orbs.shots.forEach((s, w) => this.after(s - t0, () => {
          const mp = this.mouthPoints(e)[0] ?? new THREE.Vector3(x, e.obj.position.y + 10, z);
          const base = Math.atan2(this.player.position.x - mp.x, this.player.position.z - mp.z); const n = e.phase2 ? 7 : 5;
          for (let i = 0; i < n; i++) this.spawnOrb(mp, base + (i - (n - 1) / 2) * 0.32 + (w % 2 ? 0.16 : 0), dmg, w % 2 ? 0xffc04a : sk.color);
          this.vfx.flash(mp.x, mp.y, mp.z, sk.color, 50, 30, 0.3); this.sfx.blip(300, 0.1, "square", 0.05);
        }));
        return;
      }
      case "apocalypseRoar": { // 종말의 포효: 충격파 4연 + 예고된 자리에 낙뢰 14발
        for (let r = 0; r < 4; r++) this.after(r * 0.25, () => this.spawnShock(x, z, dmg * 0.45, r % 2 ? 0xffe08a : 0x9b4dff));
        this.vfx.shockwave(x, gy, z, 40, sk.color, { hot: 0xffffff, life: 1.0, int: 1.6 });
        const n = e.phase2 ? 20 : 14;
        for (let i = 0; i < n; i++) this.after(0.2 + i * 0.11, () => {
          const q = this.player.position; const a = Math.random() * Math.PI * 2, d = i % 4 === 0 ? 0 : 3 + Math.random() * 14;
          const lx = q.x + Math.cos(a) * d, lz = q.z + Math.sin(a) * d, ly = this.terrainHeight(lx, lz);
          this.vfx.circle(lx, ly, lz, 3, 0xffe08a, { hot: 0xffffff, life: 0.6, spin: 6, int: 2.4 });
          this.after(0.6, () => { const l2 = this.terrainHeight(lx, lz); this.vfx.lightning(new THREE.Vector3(lx + (Math.random() - 0.5) * 6, l2 + 45, lz + (Math.random() - 0.5) * 6), new THREE.Vector3(lx, l2, lz), 0xffe08a, { width: 1.1, branches: 3 }); this.vfx.explosion(lx, l2, lz, 3.2, 0xffe08a, 0xffffff, { smoke: false, deep: 0x6a4a04 }); this.hitAt(lx, lz, 3.2, dmg); this.camShake = Math.min(1, this.camShake + 0.12); });
        });
        shake(1.2); this.sfx.blip(50, 0.9, "sawtooth", 0.12);
        return;
      }
      case "burrow": { // 모래 잠행: 발밑에서 솟구치며 분출
        this.vfx.explosion(x, gy, z, e.radius + 3, 0xd8b070, 0xfff0c0, { deep: 0x6a4a1a, smoke: true });
        this.spawnShock(x, z, dmg * 0.5, 0xd8b070);
        this.spikeBurst(x, z, 14, e.radius + 2, 5, 0.7, 0xc9a050, 0xfff0c0);
        this.hitAt(x, z, e.radius + 3, dmg);
        this.after(0.2, () => this.spikeRing(x, z, e.radius + 7, 0xc9a050, 0xfff0c0, 3.6, dmg * 0.6));
        shake(1.0); this.sfx.blip(50, 0.5, "sawtooth", 0.1);
        return;
      }
    }
  }
  // 브레스 발사 지점(월드) — 리깅된 머리 본 + (2개 이상이면) 그 사이 가운데 머리 추정점
  private mouthPoints(e: Enemy): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    if (!e.mouths?.length) { const h = e.scale * BOSS_MODEL_HEIGHT; const fx = Math.sin(e.obj.rotation.y), fz = Math.cos(e.obj.rotation.y); out.push(new THREE.Vector3(e.obj.position.x + fx * h * 0.3, e.obj.position.y + h * 0.75, e.obj.position.z + fz * h * 0.3)); return out; }
    e.obj.updateMatrixWorld(true);
    for (const b of e.mouths) out.push(b.getWorldPosition(new THREE.Vector3()));
    if (out.length >= 2) { const c = out[0].clone().add(out[1]).multiplyScalar(0.5); const fx = Math.sin(e.obj.rotation.y), fz = Math.cos(e.obj.rotation.y); c.x += fx * 0.8; c.z += fz * 0.8; c.y += 0.4; out.push(c); }
    return out;
  }
  // 지속형 보스 스킬(브레스/역병 토사) — 시전 중 매 프레임: 화염/독 입자 + 원뿔 판정 + 지면 흔적
  private bossChannel(e: Enemy, sk: BossSkill, el: number, dt: number) {
    if (sk.pattern === "abyssNova" || sk.pattern === "gravityCollapse") { this.vortexTick(e, sk, dt); return; }
    if (sk.pattern !== "breath" && sk.pattern !== "plague" && sk.pattern !== "voidBreath") return;
    if (sk.pattern === "voidBreath") { this.voidBreathTick(e, sk, el, dt); return; }
    const breath = sk.pattern === "breath";
    const yaw = (e.lockYaw ?? e.obj.rotation.y) + (breath ? dragonBreathYaw(el) : zkPlagueYaw(el));
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const mouths = this.mouthPoints(e);
    const range = breath ? 30 : 17;
    for (const m of mouths) {
      const gy = this.terrainHeight(m.x + fx * range * 0.6, m.z + fz * range * 0.6);
      const pitch = Math.atan2(Math.max(0, m.y - gy), range * 0.75); // 지면 쪽으로 기울여 쏨
      const dx = fx * Math.cos(pitch), dy = -Math.sin(pitch), dz = fz * Math.cos(pitch);
      const per = breath ? 4 : 5;
      for (let k = 0; k < per; k++) {
        const sp = (breath ? 46 : 22) * (0.8 + Math.random() * 0.4), s = (Math.random() - 0.5) * 0.28, su = (Math.random() - 0.5) * 0.2;
        const vx = (dx + fz * s) * sp, vy = (dy + su) * sp, vz = (dz - fx * s) * sp;
        if (breath) this.vfx.flame(m.x, m.y, m.z, vx, vy, vz, 2.6 + Math.random() * 1.6, 0xffe9a0, 0xd4220a, 0.75);
        else {
          this.vfx.flame(m.x, m.y, m.z, vx, vy + 3, vz, 2.6 + Math.random() * 1.4, 0xd8ff7a, 0x2f6a10, 0.9); // 역병 독기
          this.vfx.emit(m.x, m.y, m.z, vx * 1.1, vy + 6, vz * 1.1, { life: 0.9, size: 0.6, size1: 0.2, color: 0xc8ff5a, color1: 0x4a8a1a, hdr: 1.8, grav: 22, stretch: 0.4, drag: 0.4 }); // 토사물 방울(포물선)
        }
      }
      this.vfx.glow(m.x, m.y, m.z, breath ? 3.2 : 2.2, sk.color, 2.4);
    }
    // 원뿔 판정(보스 중심 기준 수평 각도·거리) + 틱 피해
    const p = this.player.position; const bx = e.obj.position.x, bz = e.obj.position.z;
    const px = p.x - bx, pz = p.z - bz; const pd = Math.hypot(px, pz) || 1;
    const along = (px * fx + pz * fz), side = Math.abs(px * fz - pz * fx);
    const halfW = 2.2 + along * (breath ? 0.26 : 0.32); // 멀수록 넓어지는 원뿔
    e.chanTick = (e.chanTick ?? 0) - dt;
    if (e.chanTick <= 0) {
      e.chanTick = 0.2;
      if (along > 0 && pd < range + e.radius && side < halfW && this.invuln <= 0) this.hurtPlayer(e.damage * sk.dmgMul);
      // 지면 흔적: 화염=그을음+잔불 / 역병=독 장판(밟으면 지속 피해)
      const d = e.radius + 3 + Math.random() * (range - 4);
      const gx = bx + fx * d + (Math.random() - 0.5) * 2, gz = bz + fz * d + (Math.random() - 0.5) * 2; const g2 = this.terrainHeight(gx, gz);
      if (breath) { this.vfx.decal(gx, g2, gz, 2.4 + Math.random(), 0x2a0a02, 0xff6a1a, 3); for (let i = 0; i < 3; i++) this.vfx.flame(gx + (Math.random() - 0.5) * 2, g2 + 0.3, gz + (Math.random() - 0.5) * 2, 0, 3 + Math.random() * 2, 0, 1.6, 0xffe9a0, 0xd4220a, 0.6); }
      else this.addPool(gx, gz, 2.2 + Math.random() * 1.2, 4.5, e.damage * 0.12, 0x9aff4a, 0x1c3a0a);
    }
    if (Math.random() < dt * 6) this.camShake = Math.min(0.5, this.camShake + 0.08);
  }

  // ===================== 보스 스킬 부산물(타이머·운석·투사체·회오리·장판) =====================
  private bossFx: {
    timers: { t: number; fn: () => void }[];
    meteors: { mesh: THREE.Mesh; x: number; z: number; y: number; vy: number; dmg: number; pal?: { c: number; hot: number; deep: number } }[];
    pools: { x: number; z: number; r: number; life: number; tick: number; dmg: number; color: number }[];
    shots: { mesh: THREE.Object3D; p: THREE.Vector3; v: THREE.Vector3; g: number; life: number; dmg: number; r: number; kind: "card" | "glob" | "spear" | "wave" | "orb" | "fsword"; color: number; summon?: number; yaw?: number; hit?: boolean; land?: number }[];
    twisters: { x: number; z: number; life: number; tick: number; dmg: number; seed: number; spd: number }[];
    pull?: { x: number; z: number; t: number; str: number; col: number }; // 인력(심연 폭발·중력 붕괴)
  } = { timers: [], meteors: [], pools: [], shots: [], twisters: [] };
  /** 초승달 검기 — 지면 위를 미끄러지듯 직진, 닿으면 피해(관통) */
  private spawnWave(x: number, y: number, z: number, yaw: number, dmg: number, color: number) {
    const life = 1.4, R = 4.2;
    const fx = this.vfx.slash(x, y, z, yaw, { radius: R, color, hot: 0xf8f0ff, arc: 2.2, width: 0.42, tilt: 0.05, life, int: 2.2, sparks: 0, grow: 0 });
    const sp = 28;
    this.bossFx.shots.push({ mesh: fx.obj, p: fx.obj.position, v: new THREE.Vector3(Math.sin(yaw) * sp, 0, Math.cos(yaw) * sp), g: 0, life, dmg, r: R, kind: "wave", color, yaw });
  }
  /** 하늘에서 떨어지는 망령검(보스 대검 메시 복제) — 예고 0.6초 후 낙하, 꽂힌 채 잠시 빛나다 사라짐 */
  private spawnFallingSword(e: Enemy, tx: number, tz: number, dmg: number, color: number) {
    const ty = this.terrainHeight(tx, tz);
    this.vfx.circle(tx, ty, tz, 3, color, { hot: 0xffffff, life: 0.75, spin: 4, int: 2.4 });
    const src = e.obj.getObjectByName("weaponMesh"); const tipLen = ((e.scyPivot?.userData.tip as number[] | undefined)?.[0] ?? 0.5);
    this.after(0.6, () => {
      let mesh: THREE.Object3D;
      const S = e.obj.scale.x * 0.9;
      if (src) {
        mesh = src.clone(); const mat = new THREE.MeshStandardMaterial({ color: 0x1a0a28, emissive: color, emissiveIntensity: 1.6, metalness: 0.6, roughness: 0.3 }); this.noOutline(mat);
        mesh.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.material = mat; });
        mesh.scale.setScalar(S); mesh.rotation.set(0, Math.random() * Math.PI * 2, -Math.PI / 2); // 칼끝(+X) → 아래
      } else { mesh = new THREE.Mesh(new THREE.ConeGeometry(0.5, 6, 6), new THREE.MeshBasicMaterial({ color })); mesh.rotation.x = Math.PI; }
      const land = ty + tipLen * S;
      mesh.position.set(tx, land + 40, tz); this.scene.add(mesh);
      this.bossFx.shots.push({ mesh, p: mesh.position, v: new THREE.Vector3(0, -80, 0), g: 0, life: 3, dmg, r: 3, kind: "fsword", color, land });
    });
  }
  /** 추적 공허 구체 */
  private spawnOrb(from: THREE.Vector3, yaw: number, dmg: number, color: number) {
    const mat = new THREE.MeshBasicMaterial({ color }); this.noOutline(mat);
    const mesh = new THREE.Mesh(this.orbGeo, mat); mesh.scale.setScalar(2.4); mesh.position.copy(from); this.scene.add(mesh);
    this.bossFx.shots.push({ mesh, p: mesh.position, v: new THREE.Vector3(Math.sin(yaw) * 16, -2, Math.cos(yaw) * 16), g: 0, life: 4.5, dmg, r: 2.2, kind: "orb", color });
  }
  /** 인력 채널 시각효과(심연 폭발·중력 붕괴) — 끌림은 updateBossFx 의 pull 이 처리 */
  private vortexTick(e: Enemy, sk: BossSkill, dt: number) {
    const x = e.obj.position.x, z = e.obj.position.z, gy = this.terrainHeight(x, z); const big = sk.pattern === "gravityCollapse";
    const R = big ? 26 : 18;
    for (let k = 0; k < (big ? 10 : 7); k++) { // 바깥에서 중심으로 소용돌이치며 빨려드는 입자
      const a = Math.random() * Math.PI * 2, d = R * (0.5 + Math.random() * 0.5), sx = x + Math.cos(a) * d, sz = z + Math.sin(a) * d;
      const tx = -Math.cos(a) * 0.8 - Math.sin(a) * 0.6, tz = -Math.sin(a) * 0.8 + Math.cos(a) * 0.6, sp = d * 1.3;
      this.vfx.emit(sx, gy + 0.5 + Math.random() * 3, sz, tx * sp, 0.5, tz * sp, { life: 0.75, size: 0.35, size1: 0.05, color: k % 3 ? sk.color : 0xffffff, color1: sk.color, hdr: 2.2, stretch: 1.2, drag: 0.5 });
    }
    if (Math.random() < dt * 8) this.vfx.emit(x + (Math.random() - 0.5) * R, gy + 0.3, z + (Math.random() - 0.5) * R, 0, 0, 0, { tex: 2, life: 0.9, size: 3, size1: 0.5, color: 0x14081e, hdr: 1, alpha: 0.5, add: 0 });
    if (Math.random() < dt * 3) this.vfx.shockwave(x, gy, z, R, sk.color, { hot: 0xd8c0ff, life: 0.5, int: 0.8 });
    this.camShake = Math.min(0.5, this.camShake + dt * 0.8);
  }
  /** 공허의 숨결: 머리에서 보랏빛·금빛 광류를 좌우로 휩쓸어 뿜음 */
  private voidBreathTick(e: Enemy, sk: BossSkill, el: number, dt: number) {
    const yaw = (e.lockYaw ?? e.obj.rotation.y) + f2BreathYaw(el), fx = Math.sin(yaw), fz = Math.cos(yaw), range = 36;
    const m = this.mouthPoints(e)[0]; if (!m) return;
    const gy = this.terrainHeight(m.x + fx * range * 0.6, m.z + fz * range * 0.6); const pitch = Math.atan2(Math.max(0, m.y - gy), range * 0.7);
    const dx = fx * Math.cos(pitch), dy = -Math.sin(pitch), dz = fz * Math.cos(pitch);
    for (let k = 0; k < 6; k++) { const sp = 52 * (0.8 + Math.random() * 0.4), s = (Math.random() - 0.5) * 0.26, su = (Math.random() - 0.5) * 0.18;
      this.vfx.flame(m.x, m.y, m.z, (dx + fz * s) * sp, (dy + su) * sp, (dz - fx * s) * sp, 3 + Math.random() * 2, k % 2 ? 0xfff0c0 : 0xf0e0ff, k % 2 ? 0xc08010 : 0x5a1a9a, 0.75); }
    const end = new THREE.Vector3(m.x + dx * range, m.y + dy * range, m.z + dz * range);
    this.vfx.ribbon([m.clone(), m.clone().lerp(end, 0.5), end], 2.2, sk.color, { hot: 0xffffff, life: 0.06, int: 2.4 });
    this.vfx.glow(m.x, m.y, m.z, 5, sk.color, 2.6);
    const p = this.player.position, bx = e.obj.position.x, bz = e.obj.position.z, px = p.x - bx, pz = p.z - bz;
    const along = px * fx + pz * fz, side = Math.abs(px * fz - pz * fx);
    e.chanTick = (e.chanTick ?? 0) - dt;
    if (e.chanTick <= 0) {
      e.chanTick = 0.18;
      if (along > 0 && along < range + e.radius && side < 2.6 + along * 0.22 && this.invuln <= 0) this.hurtPlayer(e.damage * sk.dmgMul);
      const d = e.radius + 3 + Math.random() * (range - 4), gx = bx + fx * d, gz = bz + fz * d;
      this.vfx.decal(gx, this.terrainHeight(gx, gz), gz, 2.6, 0x0c0414, 0xc08010, 3);
    }
    this.camShake = Math.min(0.6, this.camShake + dt * 0.6);
  }
  private cardGeo: THREE.PlaneGeometry | null = null;
  private after(t: number, fn: () => void) {
    const el = this.sfx.elem; // 예약 시점의 사운드 속성을 기억 → 지연 폭발도 같은 속성 질감으로
    this.bossFx.timers.push({ t, fn: el ? () => { const prev = this.sfx.elem; this.sfx.elem = el; try { fn(); } finally { this.sfx.elem = prev; } } : fn });
  }
  /** 보스 스킬 실행 동안 사운드 속성 지정 */
  private withElem<T>(color: number, fn: () => T): T {
    const prev = this.sfx.elem; this.sfx.elem = elemOfColor(color);
    try { return fn(); } finally { this.sfx.elem = prev; }
  }
  /** 캐릭터별 기본 속성(스킬 효과음 질감) */
  private charElem(): SfxElem {
    switch (this.ability) { case "frost": return "ice"; case "pyro": return "fire"; case "mechanic": return "lightning"; case "chrono": return "holy"; case "bloodmage": case "rift": return "dark"; default: return "phys"; }
  }
  /** 원거리 발사음 — 무기·캐릭터별 */
  private playShot(type: WeaponType) {
    const a = this.ability, magic = a === "frost" || a === "pyro" || a === "chrono" || a === "bloodmage" || a === "rift";
    if (type === "laser") this.sfx.play("laser", { vol: 0.8 });
    else if (type === "flame") this.sfx.play("flame", { vol: 0.8 });
    else if (a === "archer") this.sfx.play("bow", { vol: 0.9 });
    else if (magic) this.sfx.play("magicShot", { vol: 0.75, pitch: a === "bloodmage" || a === "rift" ? 0.7 : a === "frost" ? 1.25 : 1 });
    else if (type === "spread") this.sfx.play("shotgun", { vol: 0.75 });
    else this.sfx.play("rifle", { vol: 0.7 });
  }
  /** 적 피격음 — 캐릭터 무기 재질 + 보스 갑옷 + 치명타 */
  private meleeNow = false;
  private hitSfx(e: Enemy, crit: boolean) {
    if (crit) this.sfx.play("crit", { vol: 0.6 });
    if (e.isBoss || e.isMini) this.sfx.play("metalHit", { vol: 0.32, pitch: 0.8 + Math.random() * 0.3 });
    if (this.meleeNow) return; // 근접은 updateMelee에서 처리
    switch (this.ability) {
      case "archer": this.sfx.play("arrowHit", { vol: 0.55 }); break;
      case "skiskel": case "mechanic": this.sfx.play("bulletHit", { vol: 0.5 }); break;
      case "frost": this.sfx.play("orbHit", { elem: "ice", vol: 0.5 }); break;
      case "pyro": this.sfx.play("orbHit", { elem: "fire", vol: 0.45 }); break;
      case "chrono": this.sfx.play("orbHit", { elem: "holy", vol: 0.45 }); break;
      case "bloodmage": case "rift": this.sfx.play("orbHit", { elem: "dark", vol: 0.5 }); break;
      default: this.sfx.play("hitTick", { vol: 0.5 });
    }
  }
  /** 원형 범위 판정(점프 회피 가능 여부 선택) */
  private hitAt(x: number, z: number, r: number, dmg: number, jumpable = false) {
    const p = this.player.position;
    if (this.invuln > 0 || (jumpable && !this.grounded)) return false;
    if (Math.hypot(p.x - x, p.z - z) < r) { this.hurtPlayer(dmg); return true; }
    return false;
  }
  private slowPlayer(t: number) { this.playerSlowT = Math.max(this.playerSlowT, t); }
  /** 한 지점에 가시 다발 */
  private spikeBurst(x: number, z: number, n: number, spread: number, h: number, r: number, color: number, hot: number) {
    const gy = this.terrainHeight(x, z);
    this.sfx.play("spike", { vol: Math.min(1.2, 0.5 + n * 0.04), pitch: 0.85 + Math.random() * 0.3 });
    for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * spread; this.vfx.spike(x + Math.cos(a) * d, gy, z + Math.sin(a) * d, h * (0.6 + Math.random() * 0.6), r * (0.7 + Math.random() * 0.5), color, hot, { life: 1.2, tiltX: Math.sin(a) * 0.45, tiltZ: -Math.cos(a) * 0.45, delay: k * 0.02 }); }
  }
  /** 반지름 r 고리를 따라 가시가 솟음 — 고리 선 위에 있으면 피해(점프로 회피) */
  private spikeRing(cx: number, cz: number, r: number, color: number, hot: number, h: number, dmg: number) {
    const n = Math.max(10, Math.round(r * 1.5));
    this.sfx.play("spike", { vol: 1.2, pitch: 0.75 }); this.sfx.play("slam", { size: 0.7, vol: 0.6 });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.1; const sx = cx + Math.cos(a) * r, sz = cz + Math.sin(a) * r;
      this.vfx.spike(sx, this.terrainHeight(sx, sz), sz, h * (0.7 + Math.random() * 0.5), 0.55 + Math.random() * 0.3, color, hot, { life: 1.1, tiltX: Math.sin(a) * 0.35, tiltZ: -Math.cos(a) * 0.35 });
    }
    this.vfx.shockwave(cx, this.terrainHeight(cx, cz), cz, r + 1, hot, { life: 0.35, int: 1.4 });
    const p = this.player.position; const pd = Math.hypot(p.x - cx, p.z - cz);
    if (Math.abs(pd - r) < 1.9 && this.grounded && this.invuln <= 0) this.hurtPlayer(dmg);
  }
  private leafStorm(x: number, y: number, z: number, r: number) {
    for (let i = 0; i < 30; i++) { const a = Math.random() * Math.PI * 2, d = Math.random() * r, sp = 4 + Math.random() * 8; this.vfx.emit(x + Math.cos(a) * d, y + 0.5 + Math.random() * 3, z + Math.sin(a) * d, Math.cos(a) * sp, 3 + Math.random() * 6, Math.sin(a) * sp, { life: 1 + Math.random() * 0.8, size: 0.35, size1: 0.2, color: i % 2 ? 0x9ce86a : 0xd8e05a, color1: 0x4a7a1a, hdr: 1.4, grav: 6, drag: 1.4, spin: (Math.random() - 0.5) * 12 }); }
  }
  private snowBurst(x: number, y: number, z: number, r: number) {
    for (let i = 0; i < 26; i++) { const a = Math.random() * Math.PI * 2, d = Math.random() * r; this.vfx.emit(x + Math.cos(a) * d, y + 0.5 + Math.random() * 6, z + Math.sin(a) * d, Math.cos(a) * 3 + 2, -1 - Math.random() * 2, Math.sin(a) * 3, { life: 1.2 + Math.random(), size: 0.22, size1: 0.08, color: 0xffffff, color1: 0x9fe8ff, hdr: 1.8, drag: 0.6 }); }
  }
  private confetti(x: number, y: number, z: number, sp: number) {
    const cols = [0xff4adf, 0x4adfff, 0xffe04a, 0x7aff4a, 0xb84dff];
    const a = Math.random() * Math.PI * 2;
    this.vfx.emit(x, y, z, Math.cos(a) * sp * Math.random(), 4 + Math.random() * sp, Math.sin(a) * sp * Math.random(), { life: 1 + Math.random(), size: 0.3, size1: 0.22, color: cols[Math.floor(Math.random() * cols.length)], hdr: 1.8, grav: 9, drag: 1.2, spin: (Math.random() - 0.5) * 16 });
  }
  private addPool(x: number, z: number, r: number, life: number, dmg: number, color: number, deep: number) {
    if (this.bossFx.pools.length >= 16) return;
    this.bossFx.pools.push({ x, z, r, life, tick: 0, dmg, color });
    this.vfx.decal(x, this.terrainHeight(x, z), z, r, deep, color, life);
  }
  private spawnBossMeteor(dmg: number, first: boolean, pal?: { c: number; hot: number; deep: number }) {
    const p = this.player.position;
    // 첫 운석은 플레이어 위치 정조준, 나머지는 주변 흩뿌림(현재 위치 기준 → 계속 움직여야 피함)
    const a = Math.random() * Math.PI * 2, d = first ? 0 : 2 + Math.random() * 10;
    const tx = p.x + Math.cos(a) * d, tz = p.z + Math.sin(a) * d; const gy = this.terrainHeight(tx, tz);
    const mc = pal?.c ?? 0xff5a1a;
    let mat = this.partMats.get(mc); if (!mat) { mat = new THREE.MeshBasicMaterial({ color: mc }); this.noOutline(mat); this.partMats.set(mc, mat); }
    const mesh = new THREE.Mesh(this.orbGeo, mat); mesh.scale.setScalar(3.2); mesh.position.set(tx + 6, gy + 46, tz - 4); this.scene.add(mesh);
    this.bossFx.meteors.push({ mesh, x: tx, z: tz, y: gy + 46, vy: -26, dmg, pal });
    this.vfx.circle(tx, gy, tz, 4.6, pal?.c ?? 0xff4a1a, { hot: pal?.hot ?? 0xffe0a0, life: 1.05, spin: 3, int: 2.4 }); // 낙하 예고
  }
  /** 회전하며 날아가는 카드 투사체 */
  private spawnCard(x: number, y: number, z: number, yaw: number, dmg: number) {
    if (!this.cardGeo) this.cardGeo = new THREE.PlaneGeometry(1.1, 1.6);
    const red = Math.random() < 0.5;
    const mat = new THREE.MeshBasicMaterial({ color: red ? 0xffd0e8 : 0xe8d8ff, side: THREE.DoubleSide }); this.noOutline(mat);
    const mesh = new THREE.Mesh(this.cardGeo, mat); mesh.position.set(x, y, z); this.scene.add(mesh);
    const sp = 24;
    this.bossFx.shots.push({ mesh, p: mesh.position, v: new THREE.Vector3(Math.sin(yaw) * sp, 0, Math.cos(yaw) * sp), g: 0, life: 2.2, dmg, r: 1.5, kind: "card", color: red ? 0xff3a8a : 0xb84dff });
  }
  /** 포물선 독 덩이 — T초 후 target 에 떨어지도록 초속 계산 */
  private spawnGlob(from: THREE.Vector3, target: THREE.Vector3, dmg: number) {
    let mat = this.partMats.get(0xc06aff); if (!mat) { mat = new THREE.MeshBasicMaterial({ color: 0xc06aff }); this.noOutline(mat); this.partMats.set(0xc06aff, mat); }
    const mesh = new THREE.Mesh(this.orbGeo, mat); mesh.scale.setScalar(2.2); mesh.position.copy(from); this.scene.add(mesh);
    const T = 0.8, g = 40; const ty = this.terrainHeight(target.x, target.z);
    const v = new THREE.Vector3((target.x - from.x) / T, (ty - from.y + 0.5 * g * T * T) / T, (target.z - from.z) / T);
    this.vfx.circle(target.x, ty, target.z, 2.8, 0xb04dff, { hot: 0xf0c0ff, life: T, spin: 4, int: 2 });
    this.bossFx.shots.push({ mesh, p: mesh.position, v, g, life: T + 0.5, dmg, r: 2.8, kind: "glob", color: 0xb04dff });
  }
  /** 저주받은 창 — 포물선으로 날아가 꽂힘 */
  private spawnSpear(from: THREE.Vector3, target: THREE.Vector3, dmg: number, summon: number) {
    const g = new THREE.Group();
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.7 }), tipMat = new THREE.MeshStandardMaterial({ color: 0xffd060, emissive: 0xffa020, emissiveIntensity: 1.4, metalness: 0.6 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6, 8), shaftMat); shaft.rotation.x = Math.PI / 2; g.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.4, 8), tipMat); tip.rotation.x = Math.PI / 2; tip.position.z = 3.6; g.add(tip);
    g.position.copy(from); this.scene.add(g);
    const T = 0.6, gr = 30; const ty = this.terrainHeight(target.x, target.z);
    const v = new THREE.Vector3((target.x - from.x) / T, (ty - from.y + 0.5 * gr * T * T) / T, (target.z - from.z) / T);
    this.vfx.circle(target.x, ty, target.z, 4.6, 0xc79a3a, { hot: 0xfff0c0, life: T, spin: 3, int: 2.2 });
    this.bossFx.shots.push({ mesh: g, p: g.position, v, g: gr, life: T + 0.4, dmg, r: 4.6, kind: "spear", color: 0xc79a3a, summon });
  }
  private updateBossFx(dt: number) {
    const F = this.bossFx; const p = this.player.position;
    if (this.playerSlowT > 0) { this.playerSlowT -= dt; if (Math.random() < dt * 8) this.vfx.emit(p.x + (Math.random() - 0.5), p.y + 0.4 + Math.random() * 1.2, p.z + (Math.random() - 0.5), 0, 0.6, 0, { life: 0.6, size: 0.2, size1: 0.05, color: 0xffffff, color1: 0x9fe8ff, hdr: 2 }); } // 빙결 표시
    for (let i = F.timers.length - 1; i >= 0; i--) { const q = F.timers[i]; q.t -= dt; if (q.t <= 0) { F.timers.splice(i, 1); q.fn(); } }
    if (F.pull) { // 인력: 중심으로 끌어당김(가까울수록 약하게 — 중심에서 갇히지 않게 반경 3에서 멈춤)
      F.pull.t -= dt; const dx = F.pull.x - p.x, dz = F.pull.z - p.z, d = Math.hypot(dx, dz);
      if (d > 3) { const k = F.pull.str * Math.min(1, d / 10) * dt; p.x += (dx / d) * k; p.z += (dz / d) * k; }
      if (Math.random() < dt * 20) this.vfx.emit(p.x + (Math.random() - 0.5), p.y + 0.5 + Math.random(), p.z + (Math.random() - 0.5), dx / (d || 1) * 6, 0, dz / (d || 1) * 6, { life: 0.3, size: 0.25, size1: 0.05, color: 0xffffff, color1: F.pull.col, hdr: 2.2, stretch: 1 });
      if (F.pull.t <= 0) F.pull = undefined;
    }
    for (let i = F.meteors.length - 1; i >= 0; i--) {
      const m = F.meteors[i];
      m.vy -= 40 * dt; m.y += m.vy * dt;
      const gy = this.terrainHeight(m.x, m.z); const k = Math.max(0, (m.y - gy) / 46); // 비스듬히 떨어짐
      m.mesh.position.set(m.x + 6 * k, m.y, m.z - 4 * k); m.mesh.rotation.x += dt * 7; m.mesh.rotation.z += dt * 5;
      const mp = m.mesh.position; const C = m.pal?.c ?? 0xff5a1a, HOT = m.pal?.hot ?? 0xffe9a0, DEEP = m.pal?.deep ?? 0xd4220a;
      this.vfx.glow(mp.x, mp.y, mp.z, 7, C, 2.4); this.vfx.streak(mp.x - 1.2, mp.y + 2, mp.z + 0.8, -0.6, -1, 0.4, 9, 2, C, 0.22, HOT);
      for (let j = 0; j < 2; j++) this.vfx.flame(mp.x + (Math.random() - 0.5) * 1.5, mp.y + 1, mp.z + (Math.random() - 0.5) * 1.5, 0, 4, 0, 2.6, HOT, DEEP, 0.45);
      if (m.y <= gy + 0.6) {
        this.scene.remove(m.mesh); F.meteors.splice(i, 1);
        this.vfx.explosion(m.x, gy, m.z, 6.5, C, HOT, { deep: DEEP });
        for (let j = 0; j < 5; j++) this.vfx.flame(m.x + (Math.random() - 0.5) * 4, gy + 0.3, m.z + (Math.random() - 0.5) * 4, 0, 3, 0, 2, HOT, DEEP, 1.2); // 잔불
        this.camShake = Math.min(1, this.camShake + 0.3); this.sfx.blip(70, 0.25, "sawtooth", 0.07);
        this.hitAt(m.x, m.z, 5, m.dmg);
      }
    }
    for (let i = F.shots.length - 1; i >= 0; i--) {
      const s = F.shots[i]; s.life -= dt;
      s.v.y -= s.g * dt; s.p.addScaledVector(s.v, dt);
      const gy = this.terrainHeight(s.p.x, s.p.z);
      let dead = s.life <= 0;
      if (s.kind === "wave") { // 초승달 검기: 호의 앞쪽 지점 기준 판정(관통, 1회)
        const y = s.yaw ?? 0, fx = Math.sin(y), fz = Math.cos(y); const cx = s.p.x + fx * s.r, cz = s.p.z + fz * s.r;
        s.p.y = this.terrainHeight(cx, cz) + 1.6;
        const px = p.x - cx, pz = p.z - cz, along = px * fx + pz * fz, side = Math.abs(px * fz - pz * fx);
        if (!s.hit && Math.abs(along) < 1.8 && side < s.r * 0.85 && this.invuln <= 0) { this.hurtPlayer(s.dmg); s.hit = true; }
        if (Math.random() < 0.6) this.vfx.emit(cx + (Math.random() - 0.5) * s.r, s.p.y - 1, cz, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, { life: 0.5, size: 0.3, size1: 0.05, color: 0xf0e0ff, color1: s.color, hdr: 2.2 });
        if (dead) { F.shots.splice(i, 1); } // 메시는 vfx 수명으로 정리
        continue;
      }
      if (s.kind === "orb") { // 추적 구체: 플레이어 쪽으로 선회(초당 1.6rad), 지면 위 1.6 높이 유지
        const tx = p.x - s.p.x, tz = p.z - s.p.z, want = Math.atan2(tx, tz), cur = Math.atan2(s.v.x, s.v.z); let da = want - cur;
        while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        const na = cur + Math.max(-1.6 * dt, Math.min(1.6 * dt, da)), sp = Math.hypot(s.v.x, s.v.z) + dt * 4;
        s.v.set(Math.sin(na) * sp, 0, Math.cos(na) * sp); s.p.y += ((gy + 1.6) - s.p.y) * Math.min(1, dt * 3);
        this.vfx.glow(s.p.x, s.p.y, s.p.z, 3.6, s.color, 2.6); this.vfx.streak(s.p.x, s.p.y, s.p.z, -s.v.x, 0, -s.v.z, 3, 1, s.color, 0.2, 0xffffff);
        if (Math.hypot(tx, tz) < s.r && this.invuln <= 0) { this.hurtPlayer(s.dmg); dead = true; }
        if (dead) { this.vfx.explosion(s.p.x, gy, s.p.z, 3, s.color, 0xffffff, { smoke: false }); this.scene.remove(s.mesh); ((s.mesh as THREE.Mesh).material as THREE.Material).dispose(); F.shots.splice(i, 1); }
        continue;
      }
      if (s.kind === "fsword") { // 망령검 낙하 → 꽂힘
        if (!s.hit) {
          this.vfx.streak(s.p.x, s.p.y + 4, s.p.z, 0, 1, 0, 10, 1.4, s.color, 0.18, 0xffffff);
          if (s.p.y <= (s.land ?? gy)) {
            s.p.y = s.land ?? gy; s.v.set(0, 0, 0); s.hit = true; s.life = 1.2;
            this.vfx.explosion(s.p.x, gy, s.p.z, 3.4, s.color, 0xf8f0ff, { smoke: false, deep: 0x12041e }); this.spikeBurst(s.p.x, s.p.z, 5, 1.6, 2.4, 0.35, 0x1a0a28, s.color);
            this.hitAt(s.p.x, s.p.z, s.r, s.dmg); this.camShake = Math.min(1, this.camShake + 0.14); this.sfx.blip(260, 0.06, "square", 0.04);
          }
        } else if (Math.random() < 0.3) this.vfx.motes(s.p.x, gy, s.p.z, 1, 1, s.color, 3, 0.25);
        if (dead) { this.scene.remove(s.mesh); s.mesh.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material).dispose(); }); F.shots.splice(i, 1); }
        continue;
      }
      if (s.kind === "card") {
        s.mesh.rotation.set(-Math.PI / 2, 0, s.mesh.rotation.z + dt * 18); // 수평으로 누워 회전
        this.vfx.glow(s.p.x, s.p.y, s.p.z, 1.6, s.color, 2.2); this.vfx.streak(s.p.x, s.p.y, s.p.z, s.v.x, 0, s.v.z, 2.4, 0.5, s.color, 0.12, 0xffffff);
        if (Math.hypot(p.x - s.p.x, p.z - s.p.z) < s.r && this.invuln <= 0) { this.hurtPlayer(s.dmg); this.vfx.hit(s.p.x, s.p.y, s.p.z, s.color, 1.2); dead = true; }
      } else {
        if (s.kind === "spear") { s.mesh.lookAt(s.p.clone().add(s.v)); this.vfx.streak(s.p.x, s.p.y, s.p.z, -s.v.x, -s.v.y, -s.v.z, 4, 0.6, s.color, 0.2, 0xfff0c0); }
        else { this.vfx.glow(s.p.x, s.p.y, s.p.z, 3.4, s.color, 2.4); if (Math.random() < 0.6) this.vfx.emit(s.p.x, s.p.y, s.p.z, 0, -1, 0, { life: 0.5, size: 0.5, size1: 0.1, color: 0xe0a0ff, color1: s.color, hdr: 2, grav: 10 }); }
        if (s.v.y < 0 && s.p.y <= gy + 0.3) { // 착탄
          dead = true;
          if (s.kind === "glob") {
            this.vfx.explosion(s.p.x, gy, s.p.z, 3.4, s.color, 0xf0c0ff, { smoke: false, deep: 0x3a0a5a });
            this.hitAt(s.p.x, s.p.z, s.r, s.dmg); this.addPool(s.p.x, s.p.z, 2.8, 4, s.dmg * 0.15, 0xc06aff, 0x2a0a3a);
          } else {
            this.vfx.explosion(s.p.x, gy, s.p.z, 5.5, 0xe0b860, 0xfff0c0, { deep: 0x6a4a1a, smoke: true });
            this.spikeBurst(s.p.x, s.p.z, 9, 3.4, 4, 0.55, 0xc9a050, 0xfff0c0);
            this.hitAt(s.p.x, s.p.z, s.r, s.dmg); this.addPool(s.p.x, s.p.z, 4.2, 5, s.dmg * 0.12, 0xffc04a, 0x3a2a0a);
            this.camShake = Math.min(1, this.camShake + 0.5);
            if (!this.preview) for (let k = 0; k < (s.summon ?? 0); k++) { const a = (k / Math.max(1, s.summon ?? 1)) * Math.PI * 2; this.spawnEnemy("skeleton", { x: s.p.x + Math.cos(a) * 3, z: s.p.z + Math.sin(a) * 3 }); }
          }
          this.sfx.blip(90, 0.2, "sawtooth", 0.06);
        }
      }
      if (dead) { this.scene.remove(s.mesh); if (s.kind === "card") ((s.mesh as THREE.Mesh).material as THREE.Material).dispose(); else if (s.kind === "spear") s.mesh.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) { me.geometry.dispose(); (me.material as THREE.Material).dispose(); } }); F.shots.splice(i, 1); }
    }
    for (let i = F.twisters.length - 1; i >= 0; i--) { // 모래 회오리: 플레이어 추적 + 소용돌이 입자
      const w = F.twisters[i]; w.life -= dt; w.tick -= dt;
      const dx = p.x - w.x, dz = p.z - w.z, d = Math.hypot(dx, dz) || 1;
      w.x += (dx / d) * w.spd * dt + Math.sin(this.time * 2 + w.seed) * 2 * dt; w.z += (dz / d) * w.spd * dt + Math.cos(this.time * 2.3 + w.seed) * 2 * dt;
      const gy = this.terrainHeight(w.x, w.z); const fade = Math.min(1, w.life / 0.6, (6.5 - w.life) / 0.4);
      // 깔때기 모양 소용돌이(아래 좁고 위로 넓게) — 모래 연기 + 밝은 모래 띠
      for (let k = 0; k < 12; k++) {
        const h = Math.random() * 16, r = 0.9 + h * 0.38, a = this.time * 8 + w.seed + h * 0.7 + Math.random() * 0.5;
        this.vfx.emit(w.x + Math.cos(a) * r, gy + h, w.z + Math.sin(a) * r, -Math.sin(a) * r * 5, 3, Math.cos(a) * r * 5, { tex: 2, life: 0.5, size: 1.6 + h * 0.16, size1: 2.6 + h * 0.2, color: 0xf0d49a, color1: 0x9a7a44, hdr: 1.15, alpha: 0.8 * fade, add: 0, drag: 2 });
      }
      for (let k = 0; k < 3; k++) { const h = Math.random() * 14, r = 1 + h * 0.36, a = this.time * 11 + w.seed + k * 2.1; this.vfx.emit(w.x + Math.cos(a) * r, gy + h, w.z + Math.sin(a) * r, -Math.sin(a) * r * 7, 1.5, Math.cos(a) * r * 7, { life: 0.35, size: 0.5, size1: 0.2, color: 0xfff0c0, color1: 0xe0b860, hdr: 2.2, stretch: 1.5 }); }
      if (Math.random() < dt * 1.5) this.vfx.pillar(w.x, gy, w.z, 2.8, 15, 0xc8a060, { hot: 0xe8d0a0, life: 0.7, int: 0.45, body: 0.2 }); // 모래 기둥 맥동(가끔·은은하게)
      if (Math.random() < dt * 4) this.vfx.smoke(w.x, gy + 0.3, w.z, 2, 2.6, 0x8a7046, 1.2, 2.5); // 바닥 흙먼지
      if (Math.random() < 0.5) this.vfx.emit(w.x + (Math.random() - 0.5) * 3, gy + Math.random() * 8, w.z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 8, 4, (Math.random() - 0.5) * 8, { life: 0.6, size: 0.12, size1: 0.04, color: 0xfff0c0, hdr: 2, grav: 4 });
      if (w.tick <= 0 && d < 3.2 && this.invuln <= 0) { w.tick = 0.35; this.hurtPlayer(w.dmg); }
      if (w.life <= 0) F.twisters.splice(i, 1);
    }
    for (let i = F.pools.length - 1; i >= 0; i--) {
      const o = F.pools[i]; o.life -= dt; o.tick -= dt;
      if (Math.random() < dt * 3) this.vfx.motes(o.x, this.terrainHeight(o.x, o.z), o.z, o.r * 0.8, 1, o.color, 2, 0.22); // 거품/기운
      if (o.tick <= 0 && this.grounded && Math.hypot(p.x - o.x, p.z - o.z) < o.r && this.invuln <= 0) { o.tick = 0.5; this.hurtPlayer(o.dmg); }
      if (o.life <= 0) F.pools.splice(i, 1);
    }
  }
  private clearBossFx() {
    for (const m of this.bossFx.meteors) this.scene.remove(m.mesh);
    for (const s of this.bossFx.shots) this.scene.remove(s.mesh);
    this.bossFx = { timers: [], meteors: [], pools: [], shots: [], twisters: [] };
    this.playerSlowT = 0;
  }
  private disposeEnemy(e: Enemy) {
    e.dead = true;
    if (e.wardMesh) { e.wardMesh.removeFromParent(); e.wardMesh = undefined; } // 풀로 돌아가는 몸에서 보호막 떼기(공유 지오메트리·재질이라 해제하지 않음)
    // 일반 몬스터는 풀로 반납(다음 스폰에서 재사용). 풀이 가득 차면 기존처럼 해제.
    const res = e.pooled;
    if (res) {
      let list = this.enemyPool.get(res.key);
      if (!list) { list = []; this.enemyPool.set(res.key, list); }
      if (list.length < POOL_CAP) { res.model?.mixer.stopAllAction(); list.push(res); return; }
    }
    for (const m of e.flashMats) m.dispose(); if (e.model) { e.model.mixer.stopAllAction(); e.model.mixer.uncacheRoot(e.obj); }
  }
  // 풀에서 꺼낸 리소스를 갓 생성한 상태로 되돌림
  private resetPooled(res: PooledEnemy) {
    const o = res.obj;
    o.visible = true; o.rotation.set(0, 0, 0);
    const inner = o.children[0]; if (inner && res.model && !res.model.walk && !res.model.attack) { inner.position.set(0, 0, 0); inner.rotation.set(0, 0, 0); inner.scale.setScalar(1); }
    for (const m of res.mats) { m.userData.be = m.userData.be0; m.userData.bi = m.userData.bi0; m.emissive.setHex(m.userData.be as number); m.emissiveIntensity = m.userData.bi as number; }
    const md = res.model;
    if (md) {
      md.mixer.stopAllAction(); md.attacking = false; md.skilling = false; md.loco = md.walk;
      md.walk?.reset().setEffectiveWeight(1).play();
    }
  }
  private killEnemy(e: Enemy) {
    const idx = this.enemies.indexOf(e); if (idx < 0) return;
    e.dead = true;
    this.enemies.splice(idx, 1); this.scene.remove(e.obj); this.disposeEnemy(e); this.kills++;
    if (e.isBoss) { const bi = this.bossList.indexOf(e); if (bi >= 0) this.bossList.splice(bi, 1); }
    if (e.isBoss && e.bossKind === "final1") { this.boss = null; this.beginFinalPhase2(e.obj.position.clone()); } // 2페이지로(웨이브 유지)
    else if (e.isBoss) {
      this.boss = this.bossList[0] ?? null; // 동시 출현 보스가 남았으면 다음 보스를 대표로
      this.spawnBurst(e.obj.position, 0xffcc33, 70, 12); this.spawnRing(new THREE.Vector3(e.obj.position.x, this.terrainHeight(e.obj.position.x, e.obj.position.z) + 0.2, e.obj.position.z), 0xffd700, 20); this.sfx.play("bossDeath");
      if (this.bossList.length > 0) this.announce(t("{name} 처치! 남은 보스 {n}", { name: e.name, n: this.bossList.length }), "#ffd45a");
      else {
        this.waveBossMax = 0;
        if (this.survival) { // 포탈 대신 다음 웨이브: 같은 맵에서 난이도 상승 + 체력 일부 회복
          this.spawnChest("gold", e.obj.position.clone()); // 생존 모드: 웨이브의 마지막 보스 처치 시 골드 상자(포탈 모드에선 상자 없음)
          this.chapter++; this.nextBossTime = this.time + this.mod.bossEvery; this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.25 * this.mod.heal);
          this.ensureFinalBossTpls(); // 최종보스 웨이브가 다가오면 모델 미리 로드
          this.prepareSurvivalWave(); // 다음 웨이브 보스(다른 보스) 미리 결정·로드
          this.announce(t("WAVE {n} · 적이 더 강해집니다", { n: this.chapter }), "#ff7a5a");
        } else this.spawnPortal(e.obj.position.x, e.obj.position.z);
      }
    }
    else { this.spawnBurst(e.obj.position, e.isMini ? 0xffcc33 : e.isElite ? 0x00e5ff : 0xdddddd, e.isMini ? 30 : e.isElite ? 20 : 8, e.isMini ? 8 : 6); if (e.isMini || e.isElite) this.tryHitText(e.obj.position, true); if (e.isMini) this.cb.onMiniKill?.(); this.sfx.play(e.isMini || e.isElite ? "slam" : "die", { size: 0.6, vol: e.isMini || e.isElite ? 0.6 : 0.7 }); }
    this.skills.onKill(e); // 빙결 처치 폭발 / 선혈 폭발 등
    if (e.special === "bomber" && e.aiS !== 2) this.bomberBlast(e, false); // 먼저 쓰러뜨리면 그 자리에서 터져 주변 몬스터만 다침
    if (e.special === "treasure") this.goldShower(e.obj.position.x, e.obj.position.z, 14, 5 + this.chapter * 2); // 보물 고블린: 금화 더미(+열쇠는 dropsKey)
    if (this.killHeal > 0) this.hp = Math.min(this.maxHp, this.hp + this.killHeal); // 영웅 룬: 처치 회복
    if (this.rs.frenzy) { this.rsFrenzy = Math.min(this.rs.frenzy, this.rsFrenzy + 1); this.rsFrenzyT = RS.frenzyDur; } // 광폭의 룬 스킬: 전투 광란
    if (this.ability === "void" && !e.isBoss) this.voidGauge++; // 블랙홀 게이지 충전
    if (this.ability === "rift" && !e.isBoss) this.collapseGauge++; // 차원 붕괴 게이지 충전
    if (this.ability === "onepunch" && this.opEvolved && this.opUltTimer <= 0 && !e.isBoss) this.opUltGauge++; // 멸망의 주먹 게이지 충전(궁극기 중에는 정지)
    if (this.ability === "bloodmage") { this.killStacks++; this.maxHp += 1; } // 혈마법사: 처치 누적 성장
    const lootMul = ((this.ability === "miner" || this.ability === "chrono") ? 2 : 1) * this.evLootMul; // 광부/시공: 재화·경험치 2배 · 혈월 2배
    this.dropPickup(e.obj.position, "xp", e.xp * lootMul); this.dropPickup(e.obj.position, "gold", e.gold * lootMul);
    if (this.ability === "miner" && Math.random() < 0.05) this.dropPickup(e.obj.position, "gold", 3);
    if (e.dropsKey) { this.keyCount++; this.spawnBurst(e.obj.position.clone().setY(e.obj.position.y + 1), 0xffe14a, 20, 6); this.sfx.play("key"); }
    const healOk = this.mod.heal > 0; // 주간 도전 '회복 불가'면 회복 아이템 자체가 나오지 않음
    if (e.isBoss) { for (let i = 0; i < 6; i++) this.dropPickup(e.obj.position, "gold", 18); if (healOk) this.dropPickup(e.obj.position, "heal", 1); }
    else if (e.isMini) { if (healOk) this.dropPickup(e.obj.position, "heal", 1); }
    else if (healOk && Math.random() < 0.03) this.dropPickup(e.obj.position, "heal", 1);
    // 분열은 맨 끝에 — 같은 종류의 몸(풀)이 분신으로 재사용되면 e.obj 위치가 옮겨지므로 드롭이 모두 끝난 뒤
    if (e.affix?.includes("split") && !e.isBoss) this.splitSpawn(e);
  }
  private hurtPlayer(dmg: number) {
    if (this.godMode) return; // 관리자 무적
    // 성기사: 보호막이 피해를 막고 신성 폭발
    if (this.shield > 0) { this.shield = 0; this.invuln = 0.6; this.playerBlast(this.player.position.x, this.player.position.z, 6, 30 * this.damageMult, 0xffe6a3); this.spawnHitText(this.player.position.clone(), t("방어!"), "#ffe6a3"); this.abTimerA = 4; return; }
    if (this.ability === "assassin" && Math.random() < 0.24) { this.spawnHitText(this.player.position.clone(), t("회피!"), "#9fe6ff"); this.invuln = 0.25; return; } // 그림자 암살자 회피
    if (this.runeAegisBlock()) return; // 수호의 룬 스킬: 수호 결계(회피가 먼저 — 회피한 공격엔 결계를 쓰지 않음)
    dmg = this.skills.onHurt(dmg) * this.dmgTakenMult; // 철벽(피해 감소·반격) + 수호의 룬
    this.hp -= dmg; this.invuln = 0.3;
    if (this.tutorial) this.hp = Math.max(this.hp, this.maxHp * 0.3); // 훈련장: 맞아도 쓰러지지 않음(아픈 건 보여 줌)
    if (this.hp <= 0) { const rw = this.skills.tryRewind(); if (rw > 0) { this.hp = this.maxHp * rw; this.invuln = 2; this.announce(t(this.skills.reviveLabel), this.skills.reviveLabel === "되감기" ? "#b9a8ff" : "#ff4a6a"); } }
    this.runeAfterHurt(); // 생명의 룬 스킬: 불굴의 의지(영웅 부활이 먼저) · 재생의 룬 스킬: 응급 치유
    this.spawnBurst(new THREE.Vector3(this.player.position.x, this.player.position.y + 1, this.player.position.z), 0xff4444, 6, 4); this.sfx.play("hurt");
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
  // 차원문(고퀄리티): 이중 역회전 룬 마법진 + 바닥 광휘 + 금테 장식 돌 고리 문(룬 돌기·왕관 보석·날개 가시)
  // + 도메인 워핑 소용돌이(셰이더) + 안쪽으로 핥는 에너지 테두리 + 번개 아크 + 빨려드는 입자 + 공전 결정 + 4개의 오벨리스크
  // + 이중 빛기둥 + 나선 상승 입자. 등장은 단계적(마법진 → 오벨리스크 상승 → 문 탄성 등장 → 소용돌이 개방).
  // (포인트 조명은 툰 지형에 딱 끊기는 조명 경계가 생겨 쓰지 않는다 — 발광은 가산 블렌딩 재질 + Bloom 으로)
  private spawnPortal(x: number, z: number) {
    const y0 = this.terrainHeight(x, z);
    const root = new THREE.Group(); root.position.set(x, y0, z);
    const add = THREE.AdditiveBlending;
    const glowMat = (color: number, opacity = 1) => { const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: add, depthWrite: false, side: THREE.DoubleSide }); this.noOutline(m); return m; };
    const VS_UV = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }";
    const NOISE = [
      "float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }",
      "float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1.0,0.0)),f.x), mix(h(i+vec2(0.0,1.0)),h(i+vec2(1.0,1.0)),f.x), f.y); }",
      "float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }",
    ].join("\n");

    // 경사진 지형에 반쯤 묻히지 않도록 마법진 범위 안 최고 높이 위에 깐다
    let hMax = y0;
    for (let i = 0; i < 20; i++) for (const rr of [2, 4.2, 5.4]) { const a = (i / 20) * TAU; hMax = Math.max(hMax, this.terrainHeight(x + Math.cos(a) * rr, z + Math.sin(a) * rr)); }
    const hg = hMax - y0 + 0.08;

    // 1) 바닥 룬 마법진 2장(바깥: 보라, 안쪽: 청백 — 서로 반대로 회전) — 1024px 캔버스로 선명하게
    const runeTex = (draw: (g: CanvasRenderingContext2D, C: number) => void) => {
      const cv = document.createElement("canvas"); cv.width = cv.height = 1024;
      const g = cv.getContext("2d")!; draw(g, 512);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; return tex;
    };
    const ring = (g: CanvasRenderingContext2D, C: number, r: number, w: number, al = 1) => { g.globalAlpha = al; g.lineWidth = w; g.beginPath(); g.arc(C, C, r, 0, TAU); g.stroke(); g.globalAlpha = 1; };
    const poly = (g: CanvasRenderingContext2D, C: number, r: number, nv: number, step: number, off: number) => { g.beginPath(); for (let i = 0; i <= nv; i++) { const a = off + ((i * step) / nv) * TAU - Math.PI / 2; const px = C + Math.cos(a) * r, py = C + Math.sin(a) * r; if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke(); };
    const glyphBand = (g: CanvasRenderingContext2D, C: number, r: number, text: string, size: number) => {
      g.font = `bold ${size}px serif`; g.textAlign = "center"; g.textBaseline = "middle";
      for (let i = 0; i < text.length; i++) { const a = (i / text.length) * TAU; g.save(); g.translate(C + Math.cos(a) * r, C + Math.sin(a) * r); g.rotate(a + Math.PI / 2); g.fillText(text[i], 0, 0); g.restore(); }
    };
    const outerTex = runeTex((g, C) => {
      g.strokeStyle = g.fillStyle = "#ead6ff"; g.shadowColor = "#a46bff"; g.shadowBlur = 22;
      ring(g, C, 496, 3, 0.7); ring(g, C, 474, 2); ring(g, C, 398, 6); ring(g, C, 380, 2); ring(g, C, 300, 3); ring(g, C, 142, 5); ring(g, C, 96, 2);
      for (let i = 0; i < 144; i++) { const a = (i / 144) * TAU, l = i % 6 === 0 ? 22 : 10; g.lineWidth = i % 6 === 0 ? 3 : 1.5; g.beginPath(); g.moveTo(C + Math.cos(a) * 474, C + Math.sin(a) * 474); g.lineTo(C + Math.cos(a) * (474 + l), C + Math.sin(a) * (474 + l)); g.stroke(); }
      glyphBand(g, C, 436, "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ", 40);
      g.lineWidth = 4; poly(g, C, 380, 3, 1, 0); poly(g, C, 380, 3, 1, Math.PI / 3); // 육망성
      g.lineWidth = 2.5; poly(g, C, 300, 4, 1, 0); poly(g, C, 300, 4, 1, Math.PI / 4); // 팔망성
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU - Math.PI / 2, px = C + Math.cos(a) * 380, py = C + Math.sin(a) * 380; g.lineWidth = 3; g.beginPath(); g.arc(px, py, 30, 0, TAU); g.stroke(); g.beginPath(); g.arc(px, py, 9, 0, TAU); g.fill(); }
      for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; g.lineWidth = i % 2 ? 1.5 : 3; g.beginPath(); g.moveTo(C + Math.cos(a) * 96, C + Math.sin(a) * 96); g.lineTo(C + Math.cos(a) * (i % 2 ? 128 : 142), C + Math.sin(a) * (i % 2 ? 128 : 142)); g.stroke(); }
      g.beginPath(); g.arc(C, C, 30, 0, TAU); g.fill();
    });
    const innerTex = runeTex((g, C) => {
      g.strokeStyle = g.fillStyle = "#d4f6ff"; g.shadowColor = "#4fd0ff"; g.shadowBlur = 20;
      ring(g, C, 500, 4); ring(g, C, 478, 1.5); ring(g, C, 370, 3); ring(g, C, 250, 2);
      glyphBand(g, C, 428, "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ✦ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ✦", 38);
      g.lineWidth = 6; for (let i = 0; i < 12; i++) { const a0 = (i / 12) * TAU; g.beginPath(); g.arc(C, C, 320, a0 + 0.06, a0 + TAU / 12 - 0.06); g.stroke(); } // 끊긴 호
      g.lineWidth = 3; poly(g, C, 370, 3, 1, Math.PI); poly(g, C, 250, 5, 2, 0); // 역삼각 + 오망성
    });
    const circleMat = new THREE.MeshBasicMaterial({ map: outerTex, transparent: true, opacity: 0.95, blending: add, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); this.noOutline(circleMat);
    const circle = new THREE.Mesh(new THREE.CircleGeometry(4.4, 96), circleMat);
    circle.rotation.x = -Math.PI / 2; circle.position.y = hg; root.add(circle);
    const circle2Mat = new THREE.MeshBasicMaterial({ map: innerTex, transparent: true, opacity: 0.9, blending: add, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }); this.noOutline(circle2Mat);
    const circle2 = new THREE.Mesh(new THREE.CircleGeometry(2.5, 96), circle2Mat);
    circle2.rotation.x = -Math.PI / 2; circle2.position.y = hg + 0.02; root.add(circle2);
    // 바닥 광휘(퍼져 나가는 물결)
    const groundGlow = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: add, polygonOffset: true, polygonOffsetFactor: -1,
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
      vertexShader: VS_UV,
      fragmentShader: "uniform float uTime; uniform float uOpen; varying vec2 vUv; void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; if (r > 1.0) discard; float glow = pow(max(1.0 - r, 0.0), 1.8); float wv = 0.5 + 0.5 * sin(r * 26.0 - uTime * 4.0); vec3 col = mix(vec3(0.75, 0.55, 1.0), vec3(0.35, 0.8, 1.0), smoothstep(0.2, 0.9, r)); gl_FragColor = vec4(col, clamp(glow * (0.32 + 0.22 * wv) * uOpen, 0.0, 1.0)); }",
    }); this.noOutline(groundGlow);
    const glowDisc = new THREE.Mesh(new THREE.CircleGeometry(5.6, 64), groundGlow);
    glowDisc.rotation.x = -Math.PI / 2; glowDisc.position.y = hg - 0.02; root.add(glowDisc);

    // 2) 이중 빛기둥(넓은 외피 + 가는 심) — 위로 흐르는 줄무늬, 등장 순간 살짝 밝아짐
    // (양면 가산 블렌딩이라 겹이 쌓이므로 섬광·세기를 낮게 — 높으면 Bloom 과 합쳐 화면을 하얗게 덮는다)
    const beamMats: THREE.ShaderMaterial[] = [];
    for (const [r0, r1, hh, col, str] of [[2.7, 3.1, 20, 0xa46bff, 0.12], [0.55, 0.95, 26, 0xe0ccff, 0.2]] as const) {
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: add, side: THREE.DoubleSide,
        uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uFlash: { value: 1 }, uStr: { value: str }, uColor: { value: new THREE.Color(col) } },
        vertexShader: VS_UV,
        fragmentShader: "uniform float uTime; uniform float uOpen; uniform float uFlash; uniform float uStr; uniform vec3 uColor; varying vec2 vUv; void main(){ float fade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6); float streak = 0.5 + 0.5 * sin(vUv.x * 6.2832 * 12.0 + vUv.y * 8.0 - uTime * 4.0); float flow = 0.6 + 0.4 * sin(vUv.y * 30.0 - uTime * 6.0 + vUv.x * 6.2832 * 3.0); float a = fade * (uStr * streak * flow * uOpen + uFlash * 0.1); gl_FragColor = vec4(mix(uColor * 1.3, vec3(1.0), uFlash * 0.2), clamp(a, 0.0, 1.0)); }",
      }); this.noOutline(m); beamMats.push(m);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, hh, 48, 1, true), m); beam.position.y = hg + hh / 2; root.add(beam);
    }

    // 3) 문(카메라를 향해 회전하는 그룹) — 금테 돌 고리 + 룬 돌기 + 왕관 보석 + 날개 가시 + 소용돌이 막
    const gy = hg + 3.3;
    const gate = new THREE.Group(); gate.position.y = gy; root.add(gate);
    const stoneM = new THREE.MeshStandardMaterial({ color: 0x3a3440, roughness: 0.9, metalness: 0.1, flatShading: true });
    const darkM = new THREE.MeshStandardMaterial({ color: 0x2a2531, roughness: 0.85, flatShading: true });
    const goldM = new THREE.MeshStandardMaterial({ color: 0xd8b25a, emissive: 0x4a3208, emissiveIntensity: 0.6, roughness: 0.35, metalness: 0.75, flatShading: true });
    gate.add(new THREE.Mesh(new THREE.TorusGeometry(2.42, 0.32, 14, 64), stoneM));
    gate.add(new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.09, 8, 80), goldM));   // 바깥 금테
    gate.add(new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.07, 8, 80), goldM));   // 안쪽 금테
    const pulse: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 12; i++) { // 룬 돌기 12개(꼭대기는 왕관 자리라 비움) — 앞·뒤 양면 룬이 차례로 맥동
      const a = (i / 12) * TAU + Math.PI / 12; const cx = Math.cos(a) * 2.42, cy = Math.sin(a) * 2.42;
      const k = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.46, 0.78), darkM); k.position.set(cx, cy, 0); k.rotation.z = a; gate.add(k);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.82), goldM); cap.position.set(Math.cos(a) * 2.8, Math.sin(a) * 2.8, 0); cap.rotation.z = a; gate.add(cap);
      const rm = glowMat(0xe2c8ff, 0.9); pulse.push(rm);
      for (const sz of [1, -1]) { const rune = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.26), rm); rune.position.set(cx, cy, sz * 0.4); rune.rotation.z = a; gate.add(rune); }
    }
    for (const a of [0.32, -0.32, Math.PI - 0.32, Math.PI + 0.32]) { // 좌우 날개 가시
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.3, 4), darkM); sp.position.set(Math.cos(a) * 3.3, Math.sin(a) * 3.3, 0); sp.rotation.z = a - Math.PI / 2; gate.add(sp);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.4, 4), goldM); tip.position.set(Math.cos(a) * 3.95, Math.sin(a) * 3.95, 0); tip.rotation.z = a - Math.PI / 2; gate.add(tip);
    }
    // 왕관(꼭대기 쐐기돌 + 떠 있는 보석)
    const key = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 0.9, 6), stoneM); key.position.set(0, 2.85, 0); gate.add(key);
    const keyRim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 6, 24), goldM); keyRim.position.set(0, 3.25, 0); keyRim.rotation.x = Math.PI / 2; gate.add(keyRim);
    for (const sx of [-1, 1]) { const horn = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.8, 4), goldM); horn.position.set(sx * 0.45, 3.55, 0); horn.rotation.z = -sx * 0.45; gate.add(horn); }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), glowMat(0xd8f4ff)); gem.scale.y = 1.6; gem.position.set(0, 3.85, 0); gate.add(gem);
    const gemHalo = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), glowMat(0x9a6bff, 0.35)); gem.add(gemHalo); // 보석의 세로 늘림을 그대로 물려받음

    // 소용돌이 막: 도메인 워핑 fbm 나선 + 사건의 지평선(어두운 고리) + 하얀 핵 + 별 반짝임 + 다색 테두리
    const vortexMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uNear: { value: 0 }, uVis: { value: 1 } },
      vertexShader: VS_UV,
      fragmentShader: [
        "uniform float uTime; uniform float uOpen; uniform float uNear; uniform float uVis; varying vec2 vUv;",
        NOISE,
        "void main(){",
        "  vec2 p = vUv - 0.5; float r = length(p) * 2.0; if (r > uOpen) discard;",
        "  float a = atan(p.y, p.x);",
        "  float sw = a + 3.6 / (r + 0.22) - uTime * (1.4 + uNear * 1.4);",
        "  vec2 c = vec2(cos(sw), sin(sw));",
        "  float f = fbm(c * (r * 3.0 + 1.0) * 1.3 + vec2(0.0, -uTime * 0.6));",
        "  float g = fbm(c * (2.0 + r * 4.0) + vec2(-uTime * 0.9, uTime * 0.4) + f * 1.5);",
        "  float arms = pow(clamp(0.5 + 0.5 * sin(sw * 4.0 + g * 4.0), 0.0, 1.0), 2.0);",
        "  vec3 deep = vec3(0.04, 0.0, 0.12), vio = vec3(0.45, 0.12, 0.95), mag = vec3(0.95, 0.3, 0.95), cyan = vec3(0.35, 0.85, 1.0), hot = vec3(1.0, 0.95, 1.0);",
        "  vec3 col = mix(deep, vio, smoothstep(0.2, 0.9, g));",
        "  col = mix(col, mag, arms * 0.6 * g);",
        "  col += cyan * pow(clamp(f, 0.0, 1.0), 3.0) * 1.1 * (1.0 - r);",
        "  float hole = smoothstep(0.1, 0.2, r) * smoothstep(0.42, 0.24, r);",
        "  col = mix(col, deep * 0.3, hole * 0.6);",
        "  col = mix(col, hot, smoothstep(0.24, 0.0, r) * (0.85 + 0.15 * sin(uTime * 6.0)));",
        "  vec2 sp = vec2(fract(sw / 6.2832) * 40.0, r * 14.0 - uTime * 2.5);",
        "  col += hot * step(0.975, h(floor(sp))) * smoothstep(0.5, 0.0, length(fract(sp) - 0.5)) * 1.6;",
        "  float rim = smoothstep(uOpen - 0.24, uOpen, r);",
        "  col += mix(vio, cyan, 0.5 + 0.5 * sin(a * 3.0 + uTime * 2.0)) * rim * (1.8 + uNear);",
        "  gl_FragColor = vec4(clamp(col * (1.25 + uNear * 0.35), 0.0, 6.0), clamp(smoothstep(uOpen, uOpen - 0.04, r) * uVis, 0.0, 1.0));",
        "}",
      ].join("\n"),
    }); this.noOutline(vortexMat);
    gate.add(new THREE.Mesh(new THREE.CircleGeometry(2.08, 96), vortexMat));
    // 에너지 테두리: 돌 고리 안쪽에서 소용돌이로 핥아 들어오는 불꽃 혀
    const rimMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: add, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
      vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: [
        "uniform float uTime; uniform float uOpen; varying vec2 vP;",
        NOISE,
        "void main(){",
        "  float r = length(vP); float a = atan(vP.y, vP.x); vec2 c = vec2(cos(a), sin(a));",
        "  float d = 2.1 - r;",
        "  float nz = n(c * 5.0 + vec2(uTime * 0.7, -uTime * 1.3)) * 0.65 + n(c * 11.0 - vec2(uTime * 1.9, uTime * 0.4)) * 0.35;",
        "  float len = 0.08 + nz * nz * 0.75;",
        "  float I = smoothstep(len, 0.0, d) * step(0.0, d) + smoothstep(0.06, 0.0, abs(d)) * 0.8;",
        "  vec3 col = mix(vec3(0.55, 0.2, 1.0), vec3(0.97, 0.9, 1.0), smoothstep(0.2, 0.0, abs(d)));",
        "  col = mix(col, vec3(0.4, 0.9, 1.0), 0.4 * n(c * 3.0 + uTime * 0.5));",
        "  gl_FragColor = vec4(clamp(col * 1.6, 0.0, 6.0), clamp(I * 0.9 * uOpen, 0.0, 1.0));",
        "}",
      ].join("\n"),
    }); this.noOutline(rimMat);
    const rimFx = new THREE.Mesh(new THREE.RingGeometry(1.2, 2.2, 128, 1), rimMat); rimFx.position.z = 0.03; gate.add(rimFx);

    // 번개 아크: 테두리를 따라 달리거나 중심으로 내리꽂는 지그재그 선(주기적으로 다시 그림)
    const boltMat = new THREE.LineBasicMaterial({ color: 0xf0e0ff, transparent: true, opacity: 0, blending: add, depthWrite: false }); this.noOutline(boltMat);
    const boltGeo = new THREE.BufferGeometry(); boltGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6 * 8 * 2 * 3), 3));
    const bolts = new THREE.LineSegments(boltGeo, boltMat); bolts.frustumCulled = false; gate.add(bolts);

    // 부드러운 점 텍스처(입자용)
    const dcv = document.createElement("canvas"); dcv.width = dcv.height = 64; const dg = dcv.getContext("2d")!;
    const grd = dg.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.25, "rgba(255,255,255,0.85)"); grd.addColorStop(1, "rgba(255,255,255,0)");
    dg.fillStyle = grd; dg.fillRect(0, 0, 64, 64); const dotTex = new THREE.CanvasTexture(dcv);

    // 빨려드는 입자(문 평면 안에서 나선을 그리며 중심으로)
    const SN = 160, sPos = new Float32Array(SN * 3), swirlD = new Float32Array(SN * 2);
    for (let i = 0; i < SN; i++) { swirlD[i * 2] = Math.random() * TAU; swirlD[i * 2 + 1] = 0.2 + Math.random() * 2.3; }
    const sGeo = new THREE.BufferGeometry(); sGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    const swirlMat = new THREE.PointsMaterial({ map: dotTex, color: 0xf2e4ff, size: 0.2, transparent: true, opacity: 0, blending: add, depthWrite: false }); this.noOutline(swirlMat);
    const swirl = new THREE.Points(sGeo, swirlMat); swirl.frustumCulled = false; gate.add(swirl);

    // 4) 문 주위를 도는 룬 결정 6개(밝은 심 + 반투명 외피)
    const shards: THREE.Object3D[] = [];
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), glowMat(i % 2 ? 0xd8f4ff : 0xf0dcff)); s.scale.y = 1.9;
      s.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), glowMat(i % 2 ? 0x4fb8ff : 0x9a6bff, 0.3)));
      root.add(s); shards.push(s);
    }

    // 5) 마법진 네 모서리의 오벨리스크(땅에서 솟아오름) + 떠 있는 발광 끝
    const obelisks: { obj: THREE.Object3D; y: number; tip: THREE.Mesh }[] = [];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i / 4) * TAU, ox = Math.cos(a) * 5.0, oz = Math.sin(a) * 5.0;
      const ob = new THREE.Group(); const oy = this.terrainHeight(x + ox, z + oz) - y0 - 0.15; ob.position.set(ox, oy - 3, oz); ob.rotation.y = -a;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.38, 2.4, 4), stoneM); body.position.y = 1.2; body.rotation.y = Math.PI / 4; ob.add(body);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.3, 4), darkM); base.position.y = 0.15; base.rotation.y = Math.PI / 4; ob.add(base);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.33, 0.12, 4), goldM); band.position.y = 1.7; band.rotation.y = Math.PI / 4; ob.add(band);
      const bm = glowMat(0xe2c8ff, 0.9); pulse.push(bm);
      for (const s of [1, -1]) { const rn = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.8), bm); rn.position.set(s * 0.31, 1.0, 0); rn.rotation.y = Math.PI / 2; ob.add(rn); }
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), glowMat(0xd8f4ff)); tip.scale.y = 1.7; tip.position.y = 2.85; ob.add(tip);
      root.add(ob); obelisks.push({ obj: ob, y: oy, tip });
    }

    // 6) 나선을 그리며 상승하는 빛 입자
    const PN = 130, pos = new Float32Array(PN * 3), moteD = new Float32Array(PN * 3);
    for (let i = 0; i < PN; i++) { moteD[i * 3] = Math.random() * TAU; moteD[i * 3 + 1] = 0.4 + Math.random() * 3.6; moteD[i * 3 + 2] = 1.2 + Math.random() * 2.4; pos[i * 3 + 1] = hg + Math.random() * 12; }
    const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pMat = new THREE.PointsMaterial({ map: dotTex, color: 0xe6d2ff, size: 0.22, transparent: true, opacity: 0.9, blending: add, depthWrite: false }); this.noOutline(pMat);
    const motes = new THREE.Points(pGeo, pMat); motes.frustumCulled = false; root.add(motes);

    this.toonify(root); stoneM.dispose(); darkM.dispose(); goldM.dispose(); // 돌·금 장식만 툰 재질로(발광 재질은 Basic/Shader/Points 라 그대로)
    gate.scale.setScalar(0.001);
    const ground = [circle, circle2, glowDisc]; for (const g of ground) g.scale.setScalar(0.001);
    this.scene.add(root);
    this.portal = {
      group: root, x, z, t: 0, gy, hg, gate, ground, circle, circle2, gem,
      beamMats, vortexMat, rimMat, glowMat: groundGlow, pulse, shards, obelisks,
      motes, moteD, swirl, swirlD, swirlMat, bolts, boltMat, boltT: 0, vis: 1,
    };
    // 개방 연출: 빛기둥 섬광 + 충격파 + 화면 흔들림
    // (거대 빛기둥 섬광은 보스 사망 폭발과 겹쳐 화면을 하얗게 덮어서 뺐다 — 바닥 충격파 + 소량 입자만)
    this.vfx.shockwave(x, y0 + hg, z, 9, 0xb37bff, { hot: 0xe6d2ff, life: 0.9, int: 1.4 });
    this.camShake = Math.min(1.2, this.camShake + 0.2);
    this.spawnBurst(new THREE.Vector3(x, y0 + gy, z), 0xb37bff, 26, 9);
    this.spawnBurst(new THREE.Vector3(x, y0 + hg + 0.3, z), 0x9fe6ff, 14, 6);
    this.sfx.play("teleport", { vol: 0.9 });
  }
  private regenPortalBolts() {
    const p = this.portal; if (!p) return;
    const arr = p.bolts.geometry.getAttribute("position") as THREE.BufferAttribute;
    const S = 8, pts: [number, number][] = [];
    for (let b = 0; b < 6; b++) {
      pts.length = 0;
      const radial = Math.random() < 0.35, a0 = Math.random() * TAU, span = 0.5 + Math.random() * 0.7;
      for (let s = 0; s <= S; s++) {
        const k = s / S, j = s === 0 || s === S ? 0 : (Math.random() - 0.5);
        if (radial) { const r = 2.08 - k * (1.5 + Math.random() * 0.2), a = a0 + k * 0.6 + j * 0.3; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
        else { const r = 2.08 + j * 0.28, a = a0 + k * span; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      }
      for (let s = 0; s < S; s++) { const o = (b * S + s) * 6; arr.setXYZ(o / 3, pts[s][0], pts[s][1], 0.08); arr.setXYZ(o / 3 + 1, pts[s + 1][0], pts[s + 1][1], 0.08); }
    }
    arr.needsUpdate = true;
  }
  private updatePortal(dt: number) {
    const p = this.portal; if (!p) return;
    p.t += dt; const t = p.t;
    const cl = (v: number) => Math.min(1, Math.max(0, v));
    const back = (k: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
    const elastic = (k: number) => k <= 0 ? 0 : k >= 1 ? 1 : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * (TAU / 3)) + 1;
    const out3 = (k: number) => 1 - Math.pow(1 - k, 3);
    // 단계: 마법진(0~0.55s) → 오벨리스크 상승 → 문 탄성 등장(0.3~1.2s) → 소용돌이 개방(0.55~1.2s)
    const kG = cl(t / 0.55), kGate = cl((t - 0.3) / 0.9), open = out3(cl((t - 0.55) / 0.65));
    const d = Math.hypot(this.player.position.x - p.x, this.player.position.z - p.z);
    const near = cl(1 - (d - 2.5) / 8); // 가까이 갈수록 소용돌이가 빨라지고 밝아짐
    for (const g of p.ground) g.scale.setScalar(Math.max(0.001, back(kG)));
    p.gate.scale.setScalar(Math.max(0.001, elastic(kGate)));
    p.gate.position.y = p.hg + 0.6 + (p.gy - p.hg - 0.6) * out3(kGate) + Math.sin(t * 1.6) * 0.12 * open;
    const cam = this.camera.position; p.gate.rotation.y = Math.atan2(cam.x - p.x, cam.z - p.z); // 문은 카메라를 향해(수평 회전만)
    // 플레이어가 문 뒤(카메라 반대편)에 있으면 소용돌이 막이 캐릭터를 가리므로 반투명하게
    { const cx = cam.x - p.x, cz = cam.z - p.z, cl2 = Math.hypot(cx, cz) || 1, vx = this.player.position.x - p.x, vz = this.player.position.z - p.z;
      const along = (vx * cx + vz * cz) / cl2, lat = Math.abs(vx * cz - vz * cx) / cl2;
      const hidden = along < 0.5 && along > -7 && lat < 3.6;
      p.vis += ((hidden ? 0.28 : 1) - p.vis) * Math.min(1, dt * 8); }
    p.vortexMat.uniforms.uTime.value = t; p.vortexMat.uniforms.uOpen.value = open; p.vortexMat.uniforms.uNear.value = near; p.vortexMat.uniforms.uVis.value = p.vis;
    p.rimMat.uniforms.uTime.value = t; p.rimMat.uniforms.uOpen.value = open;
    p.glowMat.uniforms.uTime.value = t; p.glowMat.uniforms.uOpen.value = kG;
    const flash = Math.pow(Math.max(0, 1 - t / 0.9), 2);
    for (const m of p.beamMats) { m.uniforms.uTime.value = t; m.uniforms.uOpen.value = cl(t / 0.5); m.uniforms.uFlash.value = flash; }
    p.circle.rotation.z += dt * 0.22 * (1 + near); p.circle2.rotation.z -= dt * 0.45 * (1 + near);
    p.gem.position.y = 3.85 + Math.sin(t * 2.2) * 0.1; p.gem.rotation.y += dt * 1.6;
    const fade = cl(t / 0.8);
    p.pulse.forEach((m, i) => { m.opacity = fade * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * 4 - i * 0.55))); });
    p.shards.forEach((s, i) => {
      const a = t * 0.9 + (i / p.shards.length) * TAU;
      s.position.set(Math.cos(a) * 3.9, p.gy + Math.sin(t * 2 + i) * 0.6, Math.sin(a) * 3.9);
      const ks = Math.max(0.001, kGate); s.rotation.y += dt * 2.5; s.scale.set(ks, ks * 1.9, ks);
    });
    p.obelisks.forEach((o, i) => {
      o.obj.position.y = o.y - 3 * (1 - out3(cl((t - 0.1 - i * 0.08) / 0.7)));
      o.tip.position.y = 2.85 + Math.sin(t * 2.4 + i) * 0.12; o.tip.rotation.y += dt * 2;
    });
    // 상승 입자(나선)
    const ma = p.motes.geometry.getAttribute("position") as THREE.BufferAttribute, md = p.moteD;
    for (let i = 0; i < ma.count; i++) {
      let y = ma.getY(i) + md[i * 3 + 2] * dt; if (y > p.hg + 12) { y = p.hg; md[i * 3] = Math.random() * TAU; }
      md[i * 3] += dt * 0.7; const r = md[i * 3 + 1] * (1 - (y - p.hg) / 30);
      ma.setXYZ(i, Math.cos(md[i * 3]) * r, y, Math.sin(md[i * 3]) * r);
    }
    ma.needsUpdate = true;
    // 빨려드는 입자
    const sa = p.swirl.geometry.getAttribute("position") as THREE.BufferAttribute, sd = p.swirlD, sp = 1 + near * 0.8;
    for (let i = 0; i < sa.count; i++) {
      let r = sd[i * 2 + 1]; r -= dt * (0.35 + (2.6 - r) * 0.55) * sp; sd[i * 2] += dt * (1.1 + 1.8 / (r + 0.3)) * sp;
      if (r < 0.1) { r = 2.0 + Math.random() * 0.6; sd[i * 2] = Math.random() * TAU; }
      sd[i * 2 + 1] = r; sa.setXYZ(i, Math.cos(sd[i * 2]) * r, Math.sin(sd[i * 2]) * r, 0.06);
    }
    sa.needsUpdate = true; p.swirlMat.opacity = open * 0.95 * p.vis;
    // 번개 아크(깜빡이며 다시 그림)
    p.boltT -= dt;
    if (p.boltT <= 0) { this.regenPortalBolts(); p.boltT = 0.05 + Math.random() * 0.09; p.boltMat.opacity = open * (0.35 + Math.random() * 0.65) * (0.7 + near * 0.3); }
    if (d < 2.6 && t > 1.1) this.advanceChapter();
  }
  private disposePortal() {
    const p = this.portal; if (!p) return;
    this.scene.remove(p.group);
    p.group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); const mt = m.material as THREE.Material | THREE.Material[] | undefined; if (mt) (Array.isArray(mt) ? mt : [mt]).forEach((x) => { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); }); });
    this.portal = null;
  }
  private advanceChapter() {
    if (this.portal) this.disposePortal();
    this.chapter++;
    this.themeIndex = (this.themeIndex + 1) % THEMES.length; this.theme = THEMES[this.themeIndex];
    // 정리
    for (const e of this.enemies) { this.scene.remove(e.obj); this.disposeEnemy(e); } this.enemies = []; this.boss = null; this.bossList = []; this.spawnQueue = 0;
    this.ensureBossTpl((STAGE_BOSS_DEFS[this.themeIndex] ?? STAGE_BOSS_DEFS[0]).kind); // 새 스테이지 보스 모델 미리 로드
    for (const p of this.projectiles) this.scene.remove(p.mesh); this.projectiles = [];
    for (const g of this.pickups) this.scene.remove(g.mesh); this.pickups = [];
    for (const s of this.shocks) { this.scene.remove(s.mesh); s.mesh.geometry.dispose(); (s.mesh.material as THREE.Material).dispose(); } this.shocks = [];
    this.clearBossFx();
    for (const r of this.rings) { this.scene.remove(r.mesh); (r.mesh.material as THREE.Material).dispose(); } this.rings = [];
    for (const h of this.hitTexts) { this.scene.remove(h.sprite); (h.sprite.material as THREE.Material).dispose(); } this.hitTexts = [];
    for (const pt of this.patches) { this.scene.remove(pt.mesh); (pt.mesh.material as THREE.Material).dispose(); } this.patches = [];
    this.stealth = false; this.abilityDmgMul = 1; this.stillTime = 0; this.abTimerA = 1.5;
    this.vfx.clear(); this.skills.reset(); this.skills.rebuild();
    for (const c of this.chests) this.scene.remove(c.group); this.chests = [];
    this.buildEnvironment();
    this.player.position.set(0, this.terrainHeight(0, 0), 0); this.jumpY = 0; this.velY = 0;
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.4);
    this.nextBossTime = this.time + 300; this.spawnTimer = 1; this.nextMiniTime = this.time + 40; this.nextSilverChest = this.time + 15; this.nextMagnetDrop = this.time + 30;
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
    this.mode = "levelup"; this.unlockPointer(); this.tutChests++;
    this.spawnBurst(this.player.position.clone().setY(this.player.position.y + 1), kind === "gold" ? 0xffcf4d : 0xc0c8d0, 30, 7);
    this.sfx.play("chest", { vol: kind === "gold" ? 1.1 : 0.8 });
    if (kind === "gold") {
      // 골드 상자: 필드의 적이 2배 이상 강해짐 + 레전드 선택
      this.enemyPowerMul *= 2;
      for (const e of this.enemies) { if (e.isBoss) continue; e.maxHp *= 2; e.hp *= 2; e.damage *= 2; }
      this.spawnRing(this.player.position.clone().setY(this.terrainHeight(this.player.position.x, this.player.position.z) + 0.1), 0xff3030, 14);
    }
    this.lastRollKind = kind === "gold" ? "legendary" : "normal";
    this.cb.onLevelUp(kind === "gold" ? this.rollLegendary(3) : this.rollChoices(3));
    this.pushHud();
  }
  // 골드 상자: 캐릭터 전용 전설 스킬(traits.ts legendary, 최대 Lv3). 전부 최대 레벨이면 '초월'로 채운다.
  private rollLegendary(n: number): Upgrade3D[] {
    const pool: Upgrade3D[] = [];
    for (const t of legendTraitsFor(this.ability)) { const lv = this.skills.raw(t.id); if (lv >= t.max) continue; pool.push(this.traitChoice(t, lv)); }
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    if (pool.length === 0) pool.push({ ...LEG_TRANSCEND }); // 전설 스킬을 모두 완성한 경우(또는 전설 스킬이 없는 캐릭터)
    return pool.slice(0, n);
  }

  // ----- 충격파 -----
  private spawnShock(cx: number, cz: number, dmg: number, color = 0xff5a2a) {
    const shockMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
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
    this.sfx.play("teleport", { pitch: 1.3 }); this.sfx.play("upgrade", { vol: 0.6 });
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
        else if (g.kind === "gold") { this.gold += g.value; this.sfx.play("coin", { vol: 0.5 }); }
        else if (g.kind === "magnet") this.activateMagnet();
        else { this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.3 * this.mod.heal); this.spawnBurst(new THREE.Vector3(p.x, p.y + 1, p.z), 0xff3b5c, 12, 4); this.sfx.play("heal"); }
        this.scene.remove(g.mesh); this.pickups.splice(i, 1);
      }
    }
  }

  // ----- 파티클 -----
  private spawnBurst(pos: THREE.Vector3, color: number, count: number, spd: number) { this.vfx.burst(pos.x, pos.y, pos.z, color, count, spd); }
  private updateParticles(dt: number) { for (let i = this.particles.length - 1; i >= 0; i--) { const p = this.particles[i]; p.vel.y -= 18 * dt; p.mesh.position.addScaledVector(p.vel, dt); p.life -= dt; p.mesh.scale.setScalar(Math.max(0.01, p.life / p.maxLife)); if (p.life <= 0) { this.scene.remove(p.mesh); this.particles.splice(i, 1); } } }
  // 바닥에 퍼지는 링 이펙트 (타격/자석/시전)
  private spawnRing(pos: THREE.Vector3, color: number, maxScale: number) { this.vfx.shockwave(pos.x, pos.y - 0.12, pos.z, maxScale * 0.8 + 0.4, color, { life: 0.5 }); }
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
  private gainXp(amount: number) { this.xp += amount * this.xpMult; this.tryLevelUp(); }
  // 레벨업 성장 — 오래 생존하기: 체력 +150, 공격력 +3%, 이동 속도 +0.4 ↔ 받는 피해 +0.15배, 체력 재생 -0.05/초
  //               게임 시작(스테이지): 위 수치의 절반(이동 속도는 +0.2)
  private levelGrowth() {
    const k = this.survival ? 1 : 0.5;
    const hp = 150 * k;
    this.maxHp += hp; this.hp = Math.min(this.maxHp, this.hp + hp);
    this.damageMult *= 1 + 0.03 * k;
    this.moveSpeed += this.survival ? 0.4 : 0.2; // 이동 속도는 별도 수치(생존 0.4 · 스테이지 0.2)
    this.dmgTakenMult += 0.15 * k;
    this.regen = Math.max(0, this.regen - 0.05 * k);
    this.spawnHitText(this.player.position.clone().setY(this.player.position.y + 1.2), `+${hp} HP`, "#7dff9a");
  }
  private godMode = false;
  /** 관리자 전용: 무적 on/off */
  setGodMode(b: boolean) { this.godMode = b; if (b && this.hp < this.maxHp) { this.hp = this.maxHp; this.pushHud(); } }
  private tryLevelUp() { if (this.mode !== "playing") return; if (this.xp < this.xpToNext) return; this.xp -= this.xpToNext; this.level++; this.levelGrowth(); this.xpToNext = Math.floor(this.xpToNext * 1.35); this.mode = "levelup"; this.unlockPointer(); this.sfx.play("levelUp"); this.lastRollKind = "normal"; this.cb.onLevelUp(this.rollChoices(3)); this.pushHud(); }

  // ----- 강화 선택 새로고침(리롤) — 레벨업/상자 선택지를 다시 뽑는다. 한 게임당 총 REROLLS_PER_GAME 회(충전 없음) -----
  private rerollsLeft = REROLLS_PER_GAME;
  private lastRollKind: "normal" | "legendary" = "normal";
  getRerollsLeft() { return this.rerollsLeft; }
  rerollUpgrades() {
    if (this.mode !== "levelup" || this.rerollsLeft <= 0) return;
    this.rerollsLeft--;
    this.sfx.play("teleport", { vol: 0.7 });
    this.cb.onLevelUp(this.lastRollKind === "legendary" ? this.rollLegendary(3) : this.rollChoices(3));
  }
  // 일반 선택지 = 공용 스탯 3종(common) + 2단 점프(epic) + 캐릭터 전용 스킬 특성(rare/epic)
  private rollChoices(n: number): Upgrade3D[] {
    const pool: Upgrade3D[] = [];
    const op = this.ability === "onepunch";
    for (const s of STAT_TRAITS) {
      if (op) {
        const lv = this.opTraitLevels[s.id] ?? 0;
        if (lv >= this.traitCap()) continue;                          // 최대 레벨(전설 전환) 도달 시 제외
        if (this.opEvolved && (s.id === "jump" || s.id === "damage")) continue; // 진화 후 점프·힘 제외
        const label = s.id === "damage" ? t("힘(공격력)") : s.title;
        pool.push({ id: s.id, title: `${label} Lv.${lv + 1}`, description: s.description, icon: s.icon, rarity: s.rarity });
      } else {
        pool.push({ id: s.id, title: s.title, description: s.description, icon: s.icon, rarity: s.rarity });
      }
    }
    if (this.maxJumps < 3) pool.push({ id: "double_jump", title: t("{n}단 점프", { n: this.maxJumps + 1 }), description: t("공중에서 한 번 더 점프"), icon: "🪽", rarity: "epic" });
    // 캐릭터 전용 스킬 특성 — 매 선택지에 최소 1장(50% 2장, 15% 3장) 보장
    const traitPool: Upgrade3D[] = [];
    for (const t of skillTraitsFor(this.ability)) { const lv = this.skills.raw(t.id); if (lv >= t.max) continue; traitPool.push(this.traitChoice(t, lv)); }
    if (pool.length === 0 && traitPool.length === 0) pool.push({ ...LEG_TRANSCEND });
    const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    shuffle(pool); shuffle(traitPool);
    const roll = Math.random();
    const want = Math.min(traitPool.length, n, roll < 0.15 ? 3 : roll < 0.65 ? 2 : 1);
    const picks = [...traitPool.slice(0, want), ...pool.slice(0, n - want)];
    if (picks.length < n) picks.push(...traitPool.slice(want, want + n - picks.length));
    return shuffle(picks);
  }
  // 특성 선택 카드 — 다음 레벨이 숙련 구간이면 숙련 효과, Lv8 이면 각성 이름/효과를 보여준다
  private traitChoice(d: TraitDef, lv: number): Upgrade3D {
    const next = lv + 1, evo = TRAIT_EVO[d.id], tr = TRAIT_TRANS[d.id];
    if (next === TRANS_LV && tr) return { id: d.id, title: `${tr.title} Lv.${next}`, description: t("초월 — {flavor} ({effect})", { flavor: tr.flavor, effect: transEffectText(d.id) }), icon: "✦", rarity: d.rarity };
    if (next > EVO_LV && tr) {
      const effect = ACTIVE_TRAITS.has(d.id) ? t("이 스킬 피해 +{a}% · 재사용 -{b}%", { a: 20, b: 5 }) : t("기본 공격 피해 +{n}%", { n: 10 });
      return { id: d.id, title: `${evo?.title ?? d.title} Lv.${next}`, description: t("초월 수련 — {effect} · Lv{lv} 초월「{title}」까지 {n}단계", { effect, lv: TRANS_LV, title: tr.title, n: TRANS_LV - next }), icon: "✦", rarity: d.rarity };
    }
    if (next === EVO_LV && evo) return { id: d.id, title: `${evo.title} Lv.${next}`, description: t("각성 — {flavor} ({effect})", { flavor: evo.flavor, effect: evoEffectText(d.id) }), icon: "✦", rarity: d.rarity };
    if (next > d.base) return { id: d.id, title: `${d.title} Lv.${next}`, description: t("숙련 — {effect} · Lv{lv} 각성까지 {n}단계", { effect: masteryText(d.id), lv: EVO_LV, n: EVO_LV - next }), icon: "✦", rarity: d.rarity };
    return { id: d.id, title: lv > 0 ? `${d.title} Lv.${next}` : d.title, description: d.desc, icon: "✦", rarity: d.rarity };
  }
  private applyUpgrade(id: string) {
    if (TRAIT_BY_ID[id]) { // 캐릭터 전용 특성
      this.skills.add(id); this.sfx.play("upgrade");
      const evo = TRAIT_EVO[id];
      if (this.skills.raw(id) === EVO_LV && evo) { this.cb.onNotice?.(`${TRAIT_BY_ID[id].title} → ${evo.title}`, "evolve"); this.announce(t("각성 · {title}", { title: evo.title }), "#ffe08a"); }
      const tr = TRAIT_TRANS[id];
      if (this.skills.raw(id) === TRANS_LV && tr) {
        this.cb.onNotice?.(`${evo?.title ?? TRAIT_BY_ID[id].title} → ${tr.title}`, "transcend");
        const c = "#" + (TRANS_COLOR[this.ability] ?? 0xffffff).toString(16).padStart(6, "0");
        this.announce(t("초월 · {title}", { title: tr.title }), c); this.camShake = Math.min(1.4, this.camShake + 1);
      }
      return;
    }
    this.pickCounts[id] = (this.pickCounts[id] ?? 0) + 1; // 스탯 강화 중첩 수(일시정지 '보유 버프' 표시용)
    switch (id) {
      case "damage": this.damageMult *= 1.12; break;
      case "attack_speed": this.fireRateMult *= 1.12; break;
      case "jump": this.jumpForce *= 1.15; break;
      case "double_jump": this.maxJumps += 1; break;
      case "leg_transcend": this.damageMult *= 1.3; this.maxHp += 60; this.hp = this.maxHp; break;
    }
    if (this.ability === "onepunch") this.onepunchTrait(id); // 원펀맨: 특성 레벨 추적/진화
  }
  private buildShop() {
    this.shop = [
      { id: "s_hp", title: t("강철 체력"), icon: "❤️", desc: t("최대 체력 +{n}", { n: 30 }), base: 12, level: 0, max: 6, apply: () => { this.maxHp += 30; this.hp += 30; } },
      { id: "s_dmg", title: t("공격 강화"), icon: "⚔️", desc: t("전체 데미지 +{n}%", { n: 15 }), base: 18, level: 0, max: 6, apply: () => { this.damageMult *= 1.15; } },
      { id: "s_haste", title: t("속사"), icon: "⚡", desc: t("공격속도 +{n}%", { n: 12 }), base: 18, level: 0, max: 6, apply: () => { this.fireRateMult *= 1.12; } },
      { id: "s_speed", title: t("민첩"), icon: "👟", desc: t("이동 속도 +{n}", { n: 0.8 }), base: 15, level: 0, max: 5, apply: () => { this.moveSpeed += 0.8; } },
      { id: "s_magnet", title: t("자석"), icon: "🧲", desc: t("획득 범위 +{n}", { n: 2 }), base: 12, level: 0, max: 5, apply: () => { this.pickupRange += 2; } },
      { id: "s_heal", title: t("응급 치료"), icon: "✚", desc: t("체력 전체 회복"), base: 10, level: 0, max: 99, apply: () => { this.hp = this.maxHp; } },
    ];
  }
  private endGame() { if (this.mode === "gameover") return; this.mode = "gameover"; this.unlockPointer(); this.sfx.play("gameOver"); this.cb.onGameOver({ kills: this.kills, level: this.level, time: Math.floor(this.time), gold: this.gold, chapter: this.chapter, survival: this.survival }); }
  private pushHud() {
    const dots: MiniDot[] = [];
    for (const e of this.enemies) { if (dots.length >= 140) break; dots.push({ x: e.obj.position.x, z: e.obj.position.z, t: e.isBoss ? "b" : e.isMini ? "b" : e.isElite ? "e" : "n" }); }
    for (const g of this.pickups) { if (g.kind === "heal") dots.push({ x: g.mesh.position.x, z: g.mesh.position.z, t: "h" }); else if (g.kind === "magnet") dots.push({ x: g.mesh.position.x, z: g.mesh.position.z, t: "m" }); }
    for (const c of this.chests) dots.push({ x: c.x, z: c.z, t: "c", gold: c.kind === "gold" });
    if (this.portal) dots.push({ x: this.portal.x, z: this.portal.z, t: "p" });
    if (this.sev && this.sev.kind !== "bloodmoon") dots.push({ x: this.sev.x, z: this.sev.z, t: "v", ev: this.sev.kind }); // 이벤트 위치(제단·결계·고블린)
    const miniE = this.enemies.find((e) => e.isMini) ?? null;
    const bossIn = this.boss || this.portal || this.tutorial ? null : Math.max(0, Math.round(this.nextBossTime - this.time));
    this.cb.onHud({
      level: this.level, xp: this.xp, xpToNext: this.xpToNext, hp: Math.max(0, Math.round(this.hp)), maxHp: this.maxHp,
      kills: this.kills, time: Math.floor(this.time), gold: this.gold, mapName: this.theme.name, chapter: this.chapter,
      keys: this.keyCount, stamina: this.stamina, chestKind: this.chestKindNearby,
      // 보스 다수 동시 출현 시: 체력은 합산, 이름은 나열
      boss: this.waveBossMax > 0 && this.bossList.length > 0
        ? { hp: this.bossList.reduce((s, b) => s + Math.max(0, b.hp), 0), max: this.waveBossMax, name: `${this.bossList.map((b) => b.name).join(" · ")} (${this.bossList.length})` }
        : this.boss ? { hp: Math.max(0, this.boss.hp), max: this.boss.maxHp, name: this.boss.name } : null,
      mini: miniE ? { hp: Math.max(0, miniE.hp), max: miniE.maxHp, name: miniE.name } : null,
      bossIn,
      portal: !!this.portal,
      survival: this.survival,
      ult: this.ability === "rift"
        ? { charge: Math.min(this.collapseGauge, RIFT_ULT_KILLS - this.skills.mods.riftKills), max: RIFT_ULT_KILLS - this.skills.mods.riftKills, name: "차원 붕괴" }
        : (this.ability === "onepunch" && this.opEvolved)
          ? { charge: Math.min(this.opUltGauge, ONEPUNCH_ULT_KILLS), max: ONEPUNCH_ULT_KILLS, name: "멸망의 주먹" }
          : null,
      minimap: { px: this.player.position.x, pz: this.player.position.z, r: this.arena, yaw: this.camYaw, dots },
      event: this.evHud(),
      tut: this.tutorial ? { i: this.tutI, prog: this.tutProg, done: this.tutDone } : null,
      runes: this.runeHud(),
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
    this.charModelP = this.loadRealModel(root).catch(() => {});
  }
  /** 플레이어 실모델 로드·부착 완료(없거나 실패해도 끝나면 resolve) — 시작 예열이 기다린다 */
  private charModelP: Promise<unknown> = Promise.resolve();
  /** 맵 비동기 구성(GLB 프롭·지면 커버·랜드마크) — 시작 예열이 (상한 시간까지) 기다린 뒤 한 번 더 컴파일 */
  private envJobs: Promise<unknown>[] = [];
  private envJob(p: Promise<unknown>) { this.envJobs.push(p.catch(() => {})); }
  // 실제 3D 모델(Mixamo FBX)이 public/models/<id>/ 에 있으면 도형을 대체
  private async loadRealModel(root: THREE.Group) {
    if (this.demo) return; // 메뉴 배경 데모는 도형 유지
    let model: LoadedCharModel | null = null;
    try { model = await loadCharacterModel(this.charId); } catch (e) { console.warn(`[char-model] "${this.charId}" 로드 중 오류:`, e); model = null; }
    if (this.destroyed) { model?.dispose(); return; }
    if (!model) return; // 파일 없음 → 도형 폴백 유지
    // 붙이기 전에 셰이더를 병렬 컴파일 — 모델이 나타나는 순간 1~2초 멈추던 원인(그동안은 도형 모델이 대신 보임)
    await this.compileFor(model.group);
    if (this.destroyed) { model.dispose(); return; }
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
  // 템플릿 실측 footprint — 회전돼도 덮이도록 원점 기준 최대 수평 반경(×0.86) + 실제 높이. 단위 스케일 값(이후 s 곱).
  private propFootprint(name: string): { r: number; top: number } | null {
    if (this.fpCache.has(name)) return this.fpCache.get(name) ?? null;
    const tpl = this.envCache.get(name); if (!tpl) return null;
    const b = new THREE.Box3().setFromObject(tpl);
    const fp = b.isEmpty() ? null : { r: Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z) * 0.86, top: b.max.y };
    this.fpCache.set(name, fp); return fp;
  }
  private registerCollider(name: string, x: number, z: number, baseY: number, s: number) {
    const cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    // 바위류(바위·용암석·얼음덩이·작은 수정): 실제 모델 크기로 막고, 점프로 윗면에 올라설 수 있음
    const fp = /rock|lava|ice1|crystal1/.test(name) ? this.propFootprint(name) : null;
    if (fp) this.colliders.push({ x, z, r: Math.max(0.4, fp.r * s), top: baseY + fp.top * s * 0.94, climb: true });
    else if (/rockbig/.test(name)) this.colliders.push({ x, z, r: s * 0.6, top: baseY + s * 0.85, climb: true });
    else if (/rock/.test(name)) this.colliders.push({ x, z, r: s * 0.58, top: baseY + s * 0.7, climb: true });       // 모든 바위(템플릿 없을 때 폴백)
    else if (/pine|tree|palm|dead/.test(name)) this.colliders.push({ x, z, r: cl(s * 0.16, 0.85, 1.4), top: baseY + s * 4, climb: false }); // 나무(넓게 막음)
    else if (/cactus/.test(name)) this.colliders.push({ x, z, r: cl(s * 0.16, 0.5, 0.85), top: baseY + s * 3, climb: false });
    else if (/stump/.test(name)) this.colliders.push({ x, z, r: s * 0.52, top: baseY + s * 0.55, climb: true });     // 그루터기(올라서기)
    else if (/crystalbig|crystaltall/.test(name)) this.colliders.push({ x, z, r: s * 0.4, top: baseY + s * 2, climb: false });
  }
  // ── 자동 충돌체(지오메트리 실측) ──────────────────────────────────────────
  // 손으로 둔 원형 충돌체는 석상·갈비뼈·고사목 가지·아치처럼 넓게 퍼진 모양을 다 덮지 못해 '몸이 뚫고 지나가는' 틈이 생겼다.
  // 환경의 단단한 메시 표면을 샘플링해 몸 높이(지면 +0.75~3.2m)에 실제로 걸리는 1m 칸마다 작은 충돌체를 만든다.
  //  · 칸 윗면 = 그 칸에서 가장 높은 표면 → 낮은 바위·쓰러진 석판은 점프로 올라섬, 기둥·줄기는 벽
  //  · 아치 아래·높은 가지 아래(몸 높이에 표면 없음)는 그대로 지나감
  //  · 장식(그림자 없는 것: 룬·이끼 가닥·판석·풀) · 반투명/알파 컷(잎·꽃·고사리) · 셰이더(물·용암·안개·빛줄기) · 풀/꽃/이끼 이름은 제외
  // 비동기로 늦게 붙는 GLB 프롭도 1초마다 '새로 붙은 메시'만 스캔(이미 본 메시는 WeakSet으로 건너뜀).
  private autoCols: { x: number; z: number; r: number; top: number; climb: boolean; src: THREE.Object3D }[] = [];
  private autoSeen = new WeakSet<THREE.Object3D>();
  private autoColT = 0;
  private autoSeenOnce = false;
  private resetAutoColliders() { this.autoCols = []; this.autoSeen = new WeakSet(); this.autoColT = 0; this.autoJob = null; this.autoSeenOnce = false; this.colGridArr = null; }
  private static readonly NON_SOLID = /grass|flower|mushroom|fern|reed|lily|leaf|풀|꽃|cloud|sky|water|nocol/i; // nocol: 손이 닿지 않는 원경 구조물(투기장 관중석 등) — 스캔 생략 // 이끼 둔덕은 단단함(높으면 점프로 올라섬)
  private solidForCollision(m: THREE.Mesh): boolean {
    if (!m.visible || !m.castShadow || m === this.terrainMesh) return false;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const x of mats) {
      if (!x || x.transparent || x.alphaTest > 0 || (x as THREE.ShaderMaterial).isShaderMaterial || (x as THREE.MeshBasicMaterial).isMeshBasicMaterial || (x as THREE.PointsMaterial).isPointsMaterial) return false;
    }
    for (let p: THREE.Object3D | null = m; p && p !== this.envGroup; p = p.parent) if (p.name && Engine3D.NON_SOLID.test(p.name)) return false;
    return true;
  }
  private attachedToEnv(o: THREE.Object3D): boolean { for (let p = o.parent; p; p = p.parent) if (p === this.envGroup) return true; return false; }
  // 진행 중인 스캔 작업 — 게임 중 늦게 붙은 프롭은 프레임당 몇 ms씩 나눠 처리(끊김 없이), 맵 로딩 때는 한 번에.
  private autoJob: { meshes: THREE.Mesh[]; mi: number; s: number; t: number; cells: Map<number, { top: number; body: boolean; src: THREE.Object3D }>; high: number[] } | null = null;
  private autoCollidePass(budgetMs = Infinity) {
    if (!this.autoJob) {
      // 떼어낸(교체된) 오브젝트의 충돌체 정리
      if (this.autoCols.length && !this.autoCols.every((c) => this.attachedToEnv(c.src))) { this.autoCols = this.autoCols.filter((c) => this.attachedToEnv(c.src)); this.colGridArr = null; }
      const todo: THREE.Mesh[] = []; let fresh = 0;
      this.envGroup.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || this.autoSeen.has(m)) return; this.autoSeen.add(m); fresh++; if (this.solidForCollision(m)) todo.push(m); });
      if (fresh && this.autoSeenOnce) this.warmEnvironment(); // 늦게 붙은 프롭(GLB) 셰이더도 미리 컴파일(맵 생성 직후 첫 스캔은 buildEnvironment가 예열)
      this.autoSeenOnce = true;
      if (!todo.length) return;
      this.envGroup.updateMatrixWorld(true);
      this.autoJob = { meshes: todo, mi: 0, s: 0, t: 0, cells: new Map(), high: [] };
    }
    const job = this.autoJob, cells = job.cells, high = job.high, t0 = performance.now();
    const LO = 0.75, HI = 3.6, OFF = 2048; // HI: 점프 중 몸통 높이까지(가드·낮은 가지에 머리가 박히지 않게)
    const a = _acA, b = _acB, c = _acC, p = _acP, ab = _acAB, ac = _acAC, mw = _acMW, im = _acIM;
    const mark = (x: number, y: number, z: number, src: THREE.Object3D) => {
      const h = y - this.terrainHeight(x, z); if (h < LO) return;
      const k = (Math.floor(x) + OFF) * 8192 + (Math.floor(z) + OFF);
      let e = cells.get(k); if (!e) { e = { top: y, body: false, src }; cells.set(k, e); } else if (y > e.top) e.top = y;
      if (h <= HI) e.body = true;
    };
    while (job.mi < job.meshes.length) {
      const m = job.meshes[job.mi], geo = m.geometry, pos = geo.attributes.position as THREE.BufferAttribute | undefined;
      if (!pos || !this.attachedToEnv(m)) { job.mi++; job.s = 0; job.t = 0; continue; }
      const idx = geo.index, tris = idx ? idx.count / 3 : pos.count / 3;
      const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh) : null, n = inst ? inst.count : 1;
      for (; job.s < n; job.s++, job.t = 0) {
        if (inst) { inst.getMatrixAt(job.s, im); mw.multiplyMatrices(m.matrixWorld, im); } else mw.copy(m.matrixWorld);
        for (; job.t < tris; job.t++) {
          if ((job.t & 255) === 0 && performance.now() - t0 > budgetMs) return; // 예산 초과 → 다음 프레임에 이어서
          const t = job.t, i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          a.fromBufferAttribute(pos, i0).applyMatrix4(mw); b.fromBufferAttribute(pos, i1).applyMatrix4(mw); c.fromBufferAttribute(pos, i2).applyMatrix4(mw);
          const maxY = Math.max(a.y, b.y, c.y), minY = Math.min(a.y, b.y, c.y), cx = (a.x + b.x + c.x) / 3, cz = (a.z + b.z + c.z) / 3, g = this.terrainHeight(cx, cz);
          if (maxY < g + LO - 0.5) continue;                 // 지면 근처 삼각형(판석·뿌리 밑동 등)은 건너뜀
          if (minY > g + HI + 1.5) { high.push(Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x), Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z), maxY); continue; } // 머리 위 — 샘플링 생략
          ab.subVectors(b, a); ac.subVectors(c, a);
          const e = Math.max(ab.length(), ac.length(), b.distanceTo(c));
          if (e < 0.7) { mark(cx, (a.y + b.y + c.y) / 3, cz, m); continue; } // 작은 삼각형은 중심 1점(고폴리 메시 가속)
          const q = Math.min(24, Math.ceil(e / 0.6));
          for (let i = 0; i <= q; i++) for (let j = 0; j <= q - i; j++) { p.copy(a).addScaledVector(ab, i / q).addScaledVector(ac, j / q); mark(p.x, p.y, p.z, m); }
        }
      }
      job.mi++; job.s = 0; job.t = 0;
    }
    // 2차: 머리 위 삼각형은 '막힌 칸'의 윗면만 올림(나무 줄기 위로 올라서는 일 방지) — 빈 칸엔 충돌체를 만들지 않음
    for (let i = 0; i < high.length; i += 5) {
      for (let gx = Math.floor(high[i]); gx <= Math.floor(high[i + 1]); gx++) for (let gz = Math.floor(high[i + 2]); gz <= Math.floor(high[i + 3]); gz++) {
        const e = cells.get((gx + OFF) * 8192 + (gz + OFF)); if (e && e.body && high[i + 4] > e.top) e.top = high[i + 4];
      }
    }
    this.ensureColGrid(); // 손으로 둔 충돌체와의 중복 검사는 공간 해시로(칸 수 × 전체 충돌체 순회 X)
    for (const [k, e] of cells) {
      if (!e.body) continue;
      const x = Math.floor(k / 8192) - OFF + 0.5, z = (k % 8192) - OFF + 0.5;
      if (Math.hypot(x, z) < 3) continue; // 시작 지점은 항상 비움(갇힘 방지)
      let dup = false; // 손으로 둔 충돌체가 이미 그 칸을 덮으면(같거나 더 높은 윗면) 생략
      const near = this.colBucket(x, z);
      if (near) for (const cc of near) { const dx = x - cc.x, dz = z - cc.z, rr = cc.r - 0.5; if (rr > 0 && dx * dx + dz * dz < rr * rr && cc.top >= e.top - 0.3) { dup = true; break; } }
      if (!dup) this.autoCols.push({ x, z, r: 0.78, top: e.top, climb: true, src: e.src });
    }
    this.autoJob = null; this.colGridArr = null;
  }
  // 충돌체 공간 해시(6m 칸) — 수천 개여도 플레이어 주변 칸만 검사
  private colGrid = new Map<number, { x: number; z: number; r: number; top: number }[]>();
  private colGridArr: unknown[] | null = null; private colGridLen = -1; private colGridAuto = -1;
  private colBucket(x: number, z: number) { return this.colGrid.get((Math.floor(x / 6) + 512) * 2048 + (Math.floor(z / 6) + 512)); }
  private ensureColGrid() {
    if (this.colGridArr === this.colliders && this.colGridLen === this.colliders.length && this.colGridAuto === this.autoCols.length) return;
    this.colGrid.clear();
    const add = (c: { x: number; z: number; r: number; top: number }) => {
      for (let gx = Math.floor((c.x - c.r) / 6); gx <= Math.floor((c.x + c.r) / 6); gx++) for (let gz = Math.floor((c.z - c.r) / 6); gz <= Math.floor((c.z + c.r) / 6); gz++) {
        const k = (gx + 512) * 2048 + (gz + 512); let l = this.colGrid.get(k); if (!l) { l = []; this.colGrid.set(k, l); } l.push(c);
      }
    };
    for (const c of this.colliders) add(c); for (const c of this.autoCols) add(c);
    this.colGridArr = this.colliders; this.colGridLen = this.colliders.length; this.colGridAuto = this.autoCols.length;
  }
  // 플레이어 충돌 해결: 수평 차단 + 올라선 지형물의 상단 높이 반환(그 위를 지면으로)
  // 겹친 칸 충돌체에서 밀려나 옆 칸에 들어가는 경우까지 3회 반복해 안정화.
  private resolveCollision(footY: number): number {
    this.ensureColGrid();
    let support = -Infinity; // 지형이 음수(계곡)여도 떠지 않게
    for (let it = 0; it < 3; it++) {
      const list = this.colBucket(this.player.position.x, this.player.position.z); if (!list) break;
      let pushed = false;
      for (const c of list) {
        const dx = this.player.position.x - c.x, dz = this.player.position.z - c.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= c.r * c.r) continue;
        if (footY >= c.top - 0.35) { if (c.top > support) support = c.top; } // 윗면보다 높으면(점프 등) 어떤 지형물이든 위에 올라섬
        else { const d = Math.sqrt(d2) || 0.0001; this.player.position.x = c.x + (dx / d) * c.r; this.player.position.z = c.z + (dz / d) * c.r; pushed = true; } // 차단
      }
      if (!pushed) break;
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
  // 고목숲 — 전갈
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
