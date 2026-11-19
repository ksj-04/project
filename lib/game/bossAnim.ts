// 보스 절차적 본 애니메이션 — GLB에 쓸만한 클립이 없는 리깅 보스(삼두룡/좀비왕)용.
// 원본 GLB 클립은 사실상 정지 포즈(삼두룡: 키 2개·변화량 0, 좀비왕: 숨쉬기 수준)라 걷기/공격이 안 보였다.
// → 레스트 포즈 기준으로 "모델 공간" 회전(정면 +Z, 위 +Y, 좌 +X)을 본마다 계산해 AnimationClip으로 굽는다.
//
// 원리: 본의 레스트 월드 회전 W 에 모델 공간 회전 R 을 적용하려면 로컬을 L' = L · (W⁻¹ R W) 로 둔다.
//       부모가 R_p 만큼 돌면 자식은 R_p · R_c 로 합성 → 일반 FK와 동일하게 자연스럽게 따라간다.
import * as THREE from "three";

type Axis = "x" | "y" | "z";
const AX: Record<Axis, THREE.Vector3> = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const FPS = 30;

const norm = (s: string) => s.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 구간 [a,b]에서 0→1, [c,d]에서 1→0 으로 가는 부드러운 엔벨로프 */
const env = (t: number, a: number, b: number, c: number, d: number) => smooth(a, b, t) * (1 - smooth(c, d, t));

interface PoseCtx {
  rot(key: string, axis: Axis, angle: number): void;
  /** 모델 공간 이동(정규화 키=1 단위) — 루트/엉덩이 본 전용 */
  move(key: string, dx: number, dy: number, dz: number): void;
  /** 피벗(모델 공간 좌표) 기준 회전 — 루트 본을 뒷다리 축으로 들어올릴 때 */
  rotAbout(key: string, axis: Axis, angle: number, pivot: THREE.Vector3): void;
}
type PoseFn = (t: number, P: PoseCtx) => void;

interface BoneRest { bone: THREE.Object3D; L: THREE.Quaternion; W: THREE.Quaternion; Winv: THREE.Quaternion; pos: THREE.Vector3; parentLin: THREE.Matrix3; world: THREE.Vector3 }

function makeRig(root: THREE.Object3D, map: Record<string, string>) {
  root.updateMatrixWorld(true);
  const byNorm = new Map<string, THREE.Object3D>();
  root.traverse((o) => { if (o.name) { const k = norm(o.name); if (!byNorm.has(k)) byNorm.set(k, o); } });
  const rest: Record<string, BoneRest> = {};
  for (const [key, name] of Object.entries(map)) {
    const bone = byNorm.get(norm(name));
    if (!bone) continue;
    const W = new THREE.Quaternion(); bone.getWorldQuaternion(W);
    const parentInv = bone.parent ? bone.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
    const world = new THREE.Vector3(); bone.getWorldPosition(world);
    rest[key] = { bone, L: bone.quaternion.clone(), W, Winv: W.clone().invert(), pos: bone.position.clone(), parentLin: new THREE.Matrix3().setFromMatrix4(parentInv), world };
  }
  return rest;
}

const bake = (name: string, rest: Record<string, BoneRest>, duration: number, pose: PoseFn, loop: boolean) => bakeRaw(name, rest, duration, pose, loop);
/** aim: 특정 오브젝트(예: 낫 피벗)의 "모델 공간 절대 회전"을 프레임마다 지정.
 *  chain = 루트→부모 순 리그 키(이 키들의 델타가 누적돼 부모가 돈 만큼을 상쇄). target(t) = 원하는 모델 공간 회전. */
interface AimSpec { key: string; chain: string[]; target: (t: number) => THREE.Quaternion }
function bakeRaw(name: string, rest: Record<string, BoneRest>, duration: number, pose: PoseFn, loop: boolean, hold?: THREE.Object3D[], aims?: AimSpec[]): THREE.AnimationClip {
  const n = Math.max(2, Math.round(duration * FPS) + 1);
  const times = new Float32Array(n);
  const rotF = new Map<string, THREE.Quaternion[]>();
  const posF = new Map<string, THREE.Vector3[]>();
  const tmpQ = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const t = loop ? (i / (n - 1)) * duration : Math.min(duration, i / FPS);
    times[i] = t;
    const P: PoseCtx = {
      rot(key, axis, angle) {
        if (!rest[key] || angle === 0) return;
        let arr = rotF.get(key); if (!arr) { arr = []; rotF.set(key, arr); }
        const q = arr[i] ?? (arr[i] = new THREE.Quaternion());
        tmpQ.setFromAxisAngle(AX[axis], angle);
        q.premultiply(tmpQ); // 나중 호출이 바깥(모델 공간)에서 적용
      },
      move(key, dx, dy, dz) {
        if (!rest[key]) return;
        let arr = posF.get(key); if (!arr) { arr = []; posF.set(key, arr); }
        const v = arr[i] ?? (arr[i] = new THREE.Vector3());
        v.x += dx; v.y += dy; v.z += dz;
      },
      rotAbout(key, axis, angle, pivot) {
        const r = rest[key]; if (!r || angle === 0) return;
        P.rot(key, axis, angle);
        const rel = r.world.clone().sub(pivot);
        const d = rel.clone().applyAxisAngle(AX[axis], angle).sub(rel);
        P.move(key, d.x, d.y, d.z);
      },
    };
    pose(t, P);
    // 절대 방향 지정: W' = Rchain · R · W  →  R = Rchain⁻¹ · W* · W⁻¹
    for (const a of aims ?? []) {
      const r = rest[a.key]; if (!r) continue;
      const chain = new THREE.Quaternion();
      for (const k of a.chain) { const qk = rotF.get(k)?.[i]; if (qk) chain.multiply(qk); }
      const R = chain.invert().multiply(a.target(t)).multiply(r.Winv);
      let arr = rotF.get(a.key); if (!arr) { arr = []; rotF.set(a.key, arr); }
      arr[i] = R;
    }
  }
  const tracks: THREE.KeyframeTrack[] = [];
  const q = new THREE.Quaternion(), d = new THREE.Quaternion();
  for (const [key, arr] of rotF) {
    const r = rest[key]; const vals = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const R = arr[i] ?? new THREE.Quaternion();
      d.copy(r.Winv).multiply(R).multiply(r.W);       // W⁻¹ R W
      q.copy(r.L).multiply(d);                          // L' = L · (W⁻¹ R W)
      if (i > 0 && q.dot(new THREE.Quaternion(vals[(i - 1) * 4], vals[(i - 1) * 4 + 1], vals[(i - 1) * 4 + 2], vals[(i - 1) * 4 + 3])) < 0) { q.x = -q.x; q.y = -q.y; q.z = -q.z; q.w = -q.w; }
      vals.set([q.x, q.y, q.z, q.w], i * 4);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${r.bone.name}.quaternion`, times, vals));
  }
  for (const [key, arr] of posF) {
    const r = rest[key]; const vals = new Float32Array(n * 3); const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.copy(arr[i] ?? new THREE.Vector3()).applyMatrix3(r.parentLin).add(r.pos); // 모델 공간 → 부모 로컬
      vals.set([v.x, v.y, v.z], i * 3);
    }
    tracks.push(new THREE.VectorKeyframeTrack(`${r.bone.name}.position`, times, vals));
  }
  // hold: 이 클립이 건드리지 않는 본도 '기준 포즈'로 고정(안 그러면 재생 시 바인드 포즈로 되돌아감)
  if (hold?.length) {
    const rotNames = new Set([...rotF.keys()].map((k) => rest[k].bone.name));
    const posNames = new Set([...posF.keys()].map((k) => rest[k].bone.name));
    const t2 = new Float32Array([0, duration]);
    for (const b of hold) {
      if (!rotNames.has(b.name)) { const q0 = b.quaternion; tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, t2, [q0.x, q0.y, q0.z, q0.w, q0.x, q0.y, q0.z, q0.w])); }
      if (!posNames.has(b.name)) { const p0 = b.position; tracks.push(new THREE.VectorKeyframeTrack(`${b.name}.position`, t2, [p0.x, p0.y, p0.z, p0.x, p0.y, p0.z])); }
    }
  }
  return new THREE.AnimationClip(name, duration, tracks);
}

export interface BossProcClips { walk: THREE.AnimationClip; attack: THREE.AnimationClip; slam?: THREE.AnimationClip; skills: THREE.AnimationClip[]; }

// ======================================================================
// 삼두룡 (Tripo 리그: 정면 +Z. 리깅된 목 2개 = +X쪽 Head_1~7, −X쪽 bone_68~79(턱 3갈래). 가운데 머리는 몸통 고정)
// ======================================================================
const DRAGON_MAP: Record<string, string> = {
  root: "tripoRoot", sp0: "tripoSpine_0", sp1: "tripoSpine_1", sp2: "tripoSpine_2",
  // 뒷다리 (A=+X쪽, B=−X쪽)
  hipA: "bone_89", thighA: "bone_90", shinA: "bone_91", footA: "bone_92",
  hipB: "bone_81", thighB: "bone_82", shinB: "bone_83", footB: "bone_84",
  // 앞다리 (Head_0 자식으로 리깅됨)
  fshA: "bone_12", fupA: "bone_13", fdnA: "bone_14", fpawA: "bone_15",
  fshB: "bone_28", fupB: "bone_29", fdnB: "bone_30", fpawB: "bone_31",
  // 날개
  wA0: "bone_56", wA1: "bone_57", wA2: "bone_58", wA3: "bone_59", wA4: "bone_60",
  wB0: "bone_44", wB1: "bone_45", wB2: "bone_46", wB3: "bone_47", wB4: "bone_48",
  // 꼬리
  t0: "bone_97", t1: "bone_98", t2: "tripoTail_0", t3: "tripoTail_1", t4: "tripoTail_2", t5: "tripoTail_3",
  // 목/머리 A(+X)
  nA1: "tripoHead_1", nA2: "tripoHead_2", nA3: "tripoHead_3", hA: "tripoHead_4", hA2: "tripoHead_5",
  // 목/머리 B(−X): 68-69 목, 70 머리, 71 아래턱, 77 위턱
  nB1: "bone_68", nB2: "bone_69", hB: "bone_70", jawB: "bone_71", jawB2: "bone_74", upB: "bone_77",
};

/** 화염 브레스 좌우 휩쓸기 각도(라디안, +면 모델 +X쪽) — 애니와 게임 판정이 같은 함수를 공유 */
export const DRAGON_BREATH = { dur: 3.0, start: 0.75, end: 2.55 };
export function dragonBreathYaw(t: number): number {
  const u = clamp01((t - DRAGON_BREATH.start) / (DRAGON_BREATH.end - DRAGON_BREATH.start));
  return -0.6 + 1.2 * (0.5 - 0.5 * Math.cos(Math.PI * u));
}
/** 운석우 시전 길이/발동 타이밍 */
export const DRAGON_METEOR = { dur: 2.6, hit: 1.15 };

function dragonClips(root: THREE.Object3D): BossProcClips | null {
  const R = makeRig(root, DRAGON_MAP);
  if (!R.root || !R.hipA || !R.nA1) return null;
  const pivot = R.hipA.world.clone().add(R.hipB?.world ?? R.hipA.world).multiplyScalar(0.5); pivot.x = 0; // 뒷다리 축

  // 공통: 몸 들어올리기(뒷다리 축으로 앞을 듦) + 뒷다리 수직 유지
  const rear = (P: PoseCtx, a: number) => { // a>0 이면 앞을 듦
    P.rotAbout("root", "x", -a, pivot);
    P.rot("hipA", "x", a); P.rot("hipB", "x", a);
    if (a > 0) { P.rot("t0", "x", a * 1.1); P.rot("t1", "x", a * 0.4); } // 몸이 들리면 꼬리가 땅에 박히지 않게 꼬리 뿌리를 들어줌
  };
  const tailSway = (P: PoseCtx, ph: number, amp: number, lift = 0) => { // lift>0 = 꼬리를 위로 말아 올림
    ["t0", "t1", "t2", "t3", "t4", "t5"].forEach((k, i) => { P.rot(k, "y", Math.sin(ph - i * 0.7) * amp * (0.5 + i * 0.18)); if (lift) P.rot(k, "x", lift * 0.2); });
  };
  const wings = (P: PoseCtx, flap: number, spread: number) => { // flap>0 = 내려침, spread>0 = 펼침(위로)
    P.rot("wA0", "z", -flap + spread * 0.3); P.rot("wB0", "z", flap - spread * 0.3);
    P.rot("wA2", "z", -flap * 0.6); P.rot("wB2", "z", flap * 0.6);
    P.rot("wA3", "z", -flap * 0.4 + spread * 0.25); P.rot("wB3", "z", flap * 0.4 - spread * 0.25);
  };
  const necks = (P: PoseCtx, pitch: number, yaw: number, headPitch: number, jaw: number, sway = 0) => {
    // pitch>0 = 목을 숙임(앞/아래), <0 = 하늘로 치켜듦
    P.rot("nA1", "x", pitch * 0.5); P.rot("nA2", "x", pitch * 0.3); P.rot("nA3", "x", pitch * 0.2);
    P.rot("nB1", "x", pitch * 0.5); P.rot("nB2", "x", pitch * 0.5);
    P.rot("nA1", "y", yaw * 0.6 + sway); P.rot("nA2", "y", yaw * 0.4);
    P.rot("nB1", "y", yaw * 0.6 - sway); P.rot("nB2", "y", yaw * 0.4);
    P.rot("hA", "x", headPitch); P.rot("hB", "x", headPitch);
    P.rot("jawB", "x", jaw * 0.6); P.rot("jawB2", "x", jaw * 0.3); P.rot("upB", "x", -jaw * 0.35);
    P.rot("hA2", "x", -jaw * 0.25); // A목은 턱 본이 없어 주둥이를 살짝 들어 '포효' 느낌
  };

  // ----- 걷기(1.5초 주기, 대각 보행) -----
  const WALK = 1.5;
  const walk = bake("Proc_Walk", R, WALK, (t, P) => {
    const ph = (t / WALK) * Math.PI * 2;
    const leg = (hip: string, shin: string, side: 1 | -1, p: number, amp: number) => {
      P.rot(hip, "x", -Math.sin(p) * amp);                     // 앞뒤 스윙(−=앞)
      const lift = Math.max(0, Math.cos(p));                   // 앞으로 나가는 구간에 발 듦
      P.rot(hip, "z", side * lift * 0.22);
      P.rot(shin, "x", lift * 0.35);
    };
    leg("hipA", "shinA", 1, ph, 0.38); leg("hipB", "shinB", -1, ph + Math.PI, 0.38);
    leg("fupA", "fdnA", 1, ph + Math.PI, 0.45); leg("fupB", "fdnB", -1, ph, 0.45);
    P.move("root", 0, -Math.abs(Math.cos(ph)) * 0.012, 0);   // 걸음마다 무게 실림
    P.rot("sp1", "z", Math.sin(ph) * 0.05); P.rot("sp0", "y", Math.sin(ph) * 0.04);
    tailSway(P, ph, 0.12);
    wings(P, Math.sin(ph * 2) * 0.05, 0.05);
    necks(P, Math.sin(ph * 2) * 0.06, 0, 0, 0.1 + Math.sin(ph) * 0.05, Math.sin(ph) * 0.12);
  }, true);

  // ----- 공격(1.2초): 일어서며 앞발 치켜듦 → 내리찍기 + 두 머리 물기 -----
  const attack = bake("Proc_Attack", R, 1.2, (t, P) => {
    const up = env(t, 0.0, 0.42, 0.5, 0.68);          // 일어서기
    const slam = env(t, 0.5, 0.62, 0.8, 1.15);        // 내리찍기
    rear(P, up * 0.32 - slam * 0.06);
    const claw = up * -1.0 + slam * 0.35;
    P.rot("fupA", "x", claw); P.rot("fupB", "x", claw); P.rot("fdnA", "x", up * 0.6); P.rot("fdnB", "x", up * 0.6);
    necks(P, -up * 0.5 + slam * 0.75, 0, -up * 0.2 + slam * 0.25, up * 0.6 + slam * 0.9);
    wings(P, -up * 0.35 + slam * 0.4, up * 0.6);
    tailSway(P, t * 6, 0.1 + up * 0.15, up);
  }, false);

  // ----- 스킬1: 천공의 운석우(2.6초) — 크게 일어서 날개를 두 번 퍼덕이며 하늘로 포효 -----
  const meteor = bake("Proc_Skill_Meteor", R, DRAGON_METEOR.dur, (t, P) => {
    const up = env(t, 0.0, 0.7, 2.0, 2.55);
    rear(P, up * 0.48);
    const flapT = clamp01((t - 0.35) / 1.5);
    const flap = up * Math.sin(flapT * Math.PI * 4) * 0.55;  // 퍼덕임 2회
    wings(P, flap, up * 0.9);
    const roar = env(t, 0.85, 1.05, 1.8, 2.2);
    necks(P, -up * 0.85, 0, -roar * 0.35, roar * 1.1, Math.sin(t * 9) * 0.06 * roar);
    P.rot("fupA", "x", -up * 0.7); P.rot("fupB", "x", -up * 0.7); P.rot("fdnA", "x", up * 0.8); P.rot("fdnB", "x", up * 0.8);
    tailSway(P, t * 5, 0.15, up);
  }, false);

  // ----- 스킬2: 삼중 화염 브레스(3.0초) — 숨 들이켜기 → 목을 내밀고 좌→우로 휩쓸며 화염 -----
  const B = DRAGON_BREATH;
  const breath = bake("Proc_Skill_Breath", R, B.dur, (t, P) => {
    const inhale = env(t, 0.0, 0.55, 0.6, 0.8);
    const blow = env(t, 0.6, 0.8, B.end, B.dur - 0.05);
    rear(P, inhale * 0.18 - blow * 0.05);
    const yaw = blow > 0.01 ? dragonBreathYaw(t) : 0;
    necks(P, -inhale * 0.55 + blow * 0.45, yaw * blow, -inhale * 0.15 - blow * 0.2, inhale * 0.2 + blow * 1.2, Math.sin(t * 22) * 0.025 * blow);
    P.rot("sp1", "y", yaw * blow * 0.25); P.rot("sp2", "y", yaw * blow * 0.2);
    wings(P, -inhale * 0.25 + blow * 0.1, inhale * 0.5 + blow * 0.3);
    P.rot("fupA", "x", -blow * 0.15); P.rot("fupB", "x", -blow * 0.15);
    tailSway(P, t * 4, 0.12 + blow * 0.1);
  }, false);

  return { walk, attack, skills: [meteor, breath] };
}

// ======================================================================
// 좀비왕 (Mixamo 리그: 정면 +Z, 왼쪽 +X)
// ======================================================================
const ZK_MAP: Record<string, string> = {
  hips: "mixamorigHips", sp: "mixamorigSpine", sp1: "mixamorigSpine1", sp2: "mixamorigSpine2", neck: "mixamorigNeck", head: "mixamorigHead",
  shL: "mixamorigLeftShoulder", armL: "mixamorigLeftArm", foreL: "mixamorigLeftForeArm", handL: "mixamorigLeftHand",
  shR: "mixamorigRightShoulder", armR: "mixamorigRightArm", foreR: "mixamorigRightForeArm", handR: "mixamorigRightHand",
  upL: "mixamorigLeftUpLeg", legL: "mixamorigLeftLeg", footL: "mixamorigLeftFoot",
  upR: "mixamorigRightUpLeg", legR: "mixamorigRightLeg", footR: "mixamorigRightFoot",
};
export const ZK_PLAGUE = { dur: 2.8, start: 0.85, end: 2.35 };
export function zkPlagueYaw(t: number): number {
  const u = clamp01((t - ZK_PLAGUE.start) / (ZK_PLAGUE.end - ZK_PLAGUE.start));
  return Math.sin(u * Math.PI * 2) * 0.45; // 좌우로 한 번 흔들며 토함
}
export const ZK_GRAVES = { dur: 2.3, hit: 1.0 };

function zombieKingClips(root: THREE.Object3D): BossProcClips | null {
  const R = makeRig(root, ZK_MAP);
  if (!R.hips || !R.armL || !R.upL) return null;
  const arms = (P: PoseCtx, fwd: number, out: number, elbow: number, sway = 0) => {
    // fwd>0: 팔을 앞으로 듦(라디안), out>0: 옆으로 벌림, elbow>0: 팔꿈치 굽힘
    P.rot("armL", "x", -fwd - sway); P.rot("armR", "x", -fwd + sway);
    P.rot("armL", "z", out); P.rot("armR", "z", -out);
    P.rot("foreL", "x", -elbow); P.rot("foreR", "x", -elbow);
  };
  const torso = (P: PoseCtx, lean: number, twist = 0, roll = 0) => { // lean>0 앞으로 숙임
    P.rot("sp", "x", lean * 0.35); P.rot("sp1", "x", lean * 0.35); P.rot("sp2", "x", lean * 0.3);
    P.rot("sp1", "y", twist); P.rot("sp", "z", roll);
  };

  // ----- 걷기(1.7초): 앞으로 팔 뻗고 비틀거리는 좀비 걸음 -----
  const WALK = 1.7;
  const walk = bake("Proc_Walk", R, WALK, (t, P) => {
    const ph = (t / WALK) * Math.PI * 2;
    const leg = (up: string, leg: string, p: number, drag: number) => {
      P.rot(up, "x", -Math.sin(p) * 0.42);
      P.rot(leg, "x", Math.max(0, Math.cos(p)) * 0.55 * drag + 0.08);
    };
    leg("upL", "legL", ph, 1.0); leg("upR", "legR", ph + Math.PI, 0.55); // 오른다리는 질질 끌기
    P.move("hips", 0, -Math.abs(Math.sin(ph)) * 0.018 - 0.01, 0);
    P.rot("hips", "z", Math.sin(ph) * 0.07); P.rot("hips", "y", Math.sin(ph) * 0.08);
    torso(P, 0.32, -Math.sin(ph) * 0.1, -Math.sin(ph) * 0.05);
    // 팔은 척추 숙임(0.32)에 딸려 뒤로 돌아가므로 그만큼 더 들어 '앞으로 뻗은' 좀비 팔을 만든다
    arms(P, 1.55 + Math.sin(ph * 2) * 0.06, -0.12, 0.25 + Math.sin(ph) * 0.1, Math.sin(ph) * 0.18);
    P.rot("neck", "z", 0.18 + Math.sin(ph * 0.5) * 0.08); P.rot("head", "x", -0.15 + Math.sin(ph * 2) * 0.06); P.rot("head", "y", Math.sin(ph) * 0.12);
  }, true);

  // ----- 공격(1.1초): 두 팔을 머리 위로 → 내려찍기 -----
  const attack = bake("Proc_Attack", R, 1.1, (t, P) => {
    const wind = env(t, 0.0, 0.38, 0.42, 0.55);
    const hit = env(t, 0.42, 0.55, 0.75, 1.05);
    torso(P, 0.25 - wind * 0.45 + hit * 0.55);
    arms(P, 1.0 + wind * 1.75 + hit * 0.45, -0.1 + wind * 0.15, 0.3 + wind * 0.5 - hit * 0.25);
    P.move("hips", 0, -hit * 0.05, hit * 0.02);
    P.rot("upL", "x", -hit * 0.35); P.rot("legL", "x", hit * 0.4); P.rot("upR", "x", hit * 0.2);
    P.rot("head", "x", -wind * 0.3 + hit * 0.25);
  }, false);

  // ----- 스킬1: 역병 토사(2.8초) — 몸을 젖혔다가 앞으로 꺾으며 독을 좌우로 토해냄 -----
  const Z = ZK_PLAGUE;
  const plague = bake("Proc_Skill_Plague", R, Z.dur, (t, P) => {
    const back = env(t, 0.0, 0.6, 0.65, 0.85);
    const spew = env(t, 0.7, 0.9, Z.end, Z.dur - 0.05);
    const yaw = spew > 0.01 ? zkPlagueYaw(t) : 0;
    torso(P, 0.2 - back * 0.55 + spew * 0.55, yaw * spew * 0.5);
    arms(P, 0.5 - back * 0.2 + spew * 0.1, 0.25 + back * 0.6 + spew * 0.5, 0.5 + back * 0.4, Math.sin(t * 14) * 0.08 * spew);
    P.rot("neck", "x", -back * 0.35 + spew * 0.3); P.rot("head", "x", -back * 0.4 + spew * 0.15);
    P.rot("neck", "y", yaw * spew * 0.4); P.rot("head", "y", yaw * spew * 0.3);
    P.rot("head", "z", Math.sin(t * 25) * 0.05 * spew); // 토할 때 경련
    P.move("hips", 0, -spew * 0.02, 0);
    P.rot("upL", "x", -spew * 0.25); P.rot("legL", "x", spew * 0.3); // 한 발 내딛음
  }, false);

  // ----- 스킬2: 무덤의 손아귀(2.3초) — 두 팔을 하늘로 들었다가 땅을 강타 -----
  const G = ZK_GRAVES;
  const graves = bake("Proc_Skill_Graves", R, G.dur, (t, P) => {
    const raise = env(t, 0.0, 0.7, 0.8, 0.95);
    const slam = env(t, 0.8, 0.98, 1.6, 2.2);
    torso(P, 0.15 - raise * 0.4 + slam * 1.05);
    arms(P, 0.8 + raise * 2.1 + slam * 0.75, raise * 0.35, 0.2 + raise * 0.1 - slam * 0.1);
    P.rot("head", "x", -raise * 0.5 + slam * 0.2);
    P.move("hips", 0, -slam * 0.14, -slam * 0.02);
    P.rot("upL", "x", -slam * 0.7); P.rot("legL", "x", slam * 1.1); P.rot("footL", "x", -slam * 0.3);
    P.rot("upR", "x", slam * 0.25); P.rot("legR", "x", slam * 0.9);
  }, false);

  return { walk, attack, skills: [plague, graves] };
}

// ======================================================================
// 전갈 (Tripo 리그: 정면 +Z. 몸통 bone_1(뒤)→bone_6(머리), 다리 3쌍, 집게 2개, 꼬리 bone_41~49(독침))
// ======================================================================
const SC_MAP: Record<string, string> = {
  root: "tripoRoot", b1: "bone_1", b2: "bone_2", b3: "bone_3", b5: "bone_5", head: "bone_6",
  // 다리 (A=+X쪽, B=−X쪽) 1=앞, 3=뒤 — 각 [어깨, 무릎]
  a1: "bone_23", a1k: "bone_24", b1l: "bone_26", b1k: "bone_27",
  a2: "bone_29", a2k: "bone_30", b2l: "tripoSpine_0", b2k: "bone_33",
  a3: "bone_35", a3k: "bone_36", b3l: "bone_38", b3k: "bone_39",
  // 집게: 팔 3마디 + 집게손 + 집게 손가락
  cA0: "bone_9", cA1: "bone_10", cA2: "bone_11", cA3: "bone_12", cAf: "bone_13", cAg: "bone_14",
  cB0: "bone_16", cB1: "bone_17", cB2: "bone_18", cB3: "bone_19", cBf: "bone_20", cBg: "bone_21",
  // 꼬리
  t0: "bone_41", t1: "bone_42", t2: "bone_43", t3: "bone_44", t4: "bone_45", t5: "bone_46", t6: "bone_47", t7: "bone_48",
};
/** 독침 난사: 꼬리를 젖혔다가 연속으로 내뻗으며 독 덩이 발사 (shots = 발사 시각들) */
export const SC_VENOM = { dur: 2.6, shots: [0.95, 1.2, 1.45, 1.7, 1.95] };
/** 모래 잠행: 0~sinkEnd 파고듦 → (지하 이동) → emerge 부터 솟구침, hit = 분출 판정 */
export const SC_BURROW = { dur: 3.0, sinkEnd: 0.9, emerge: 1.85, hit: 2.0, depth: 0.75 };
export const SC_SLAM_HIT = 0.62;

/** 스키닝이 적용된 현재 포즈 기준 메시 최저점(y)
 *  주의: skeleton.boneMatrices 는 렌더 시에만 갱신되므로 측정 전에 skeleton.update() 를 직접 호출해야
 *  현재 포즈가 반영된다(안 하면 바인드 포즈 값이 나와 접지가 틀어짐 — 전갈이 떠 있던 원인). */
function posedMinY(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  let mn = Infinity; const v = new THREE.Vector3();
  root.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.geometry) return;
    sm.skeleton.update();
    const pos = sm.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) { sm.getVertexPosition(i, v); v.applyMatrix4(sm.matrixWorld); if (v.y < mn) mn = v.y; }
  });
  return mn;
}

function scorpionClips(root: THREE.Object3D, base: THREE.AnimationClip | null): BossProcClips | null {
  // 바인드 포즈는 좌우 비대칭(−X쪽 다리 3개가 들려 있음) → 원본 정지 포즈(대칭)를 기준으로 삼고,
  // 그 포즈의 실제 최저점(다리 끝)이 지면(y=0)에 닿도록 템플릿을 내린다.
  if (base) { new THREE.AnimationMixer(root).clipAction(base).play().getMixer().update(0); } // (믹서는 버림 — stop 하면 원래 값으로 복원되므로)
  const inner = root.children[0];
  const mn = posedMinY(root);
  if (inner && isFinite(mn) && Math.abs(mn) < 0.5) { inner.position.y -= mn; root.updateMatrixWorld(true); }
  const R = makeRig(root, SC_MAP);
  if (!R.root || !R.a1 || !R.t0) return null;
  const hold: THREE.Object3D[] = []; root.traverse((o) => { if ((o as THREE.Bone).isBone) hold.push(o); });
  const bake = (name: string, rest: Record<string, BoneRest>, duration: number, pose: PoseFn, loop: boolean) => bakeRaw(name, rest, duration, pose, loop, hold);
  // f>0: 다리 끝을 앞으로, l>0: 다리를 들어올림 (A/B 쪽 부호 자동 처리)
  const leg = (P: PoseCtx, key: string, knee: string, side: 1 | -1, f: number, l: number) => {
    P.rot(key, "y", -side * f); P.rot(key, "z", side * l); P.rot(knee, "z", -side * l * 0.6);
  };
  const tail = (P: PoseCtx, curl: number, sway: number, coil = 0) => { // curl>0: 꼬리를 앞으로 내뻗음(찌르기), coil>0: 바짝 말아 올림
    const ks = ["t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7"];
    ks.forEach((k, i) => { P.rot(k, "x", curl * (i < 3 ? 0.32 : 0.12) - coil * 0.09); P.rot(k, "y", sway * (0.3 + i * 0.08)); });
  };
  const claws = (P: PoseCtx, raise: number, open: number, inward = 0, sw = 0) => {
    P.rot("cA0", "z", raise * 0.5); P.rot("cB0", "z", -raise * 0.5);
    P.rot("cA0", "y", inward + sw); P.rot("cB0", "y", -inward + sw);
    P.rot("cA1", "x", -raise * 0.4); P.rot("cB1", "x", -raise * 0.4);
    P.rot("cAf", "y", open * 0.5); P.rot("cAg", "y", -open * 0.35);
    P.rot("cBf", "y", -open * 0.5); P.rot("cBg", "y", open * 0.35);
  };
  const LEGS: [string, string, 1 | -1, number][] = [ // [어깨, 무릎, 쪽, 위상] — 삼각 보행(A1·B2·A3 / B1·A2·B3)
    ["a1", "a1k", 1, 0], ["b2l", "b2k", -1, 0], ["a3", "a3k", 1, 0],
    ["b1l", "b1k", -1, Math.PI], ["a2", "a2k", 1, Math.PI], ["b3l", "b3k", -1, Math.PI],
  ];

  // ----- 걷기(0.9초 주기, 삼각 보행) -----
  const WALK = 0.9;
  const walk = bake("Proc_Walk", R, WALK, (t, P) => {
    const ph = (t / WALK) * Math.PI * 2;
    for (const [k, kn, s, o] of LEGS) { const p = ph + o; leg(P, k, kn, s, Math.sin(p) * 0.28, Math.max(0, Math.cos(p)) * 0.3); }
    P.move("root", 0, Math.abs(Math.sin(ph * 2)) * 0.006, 0);
    P.rot("b1", "y", Math.sin(ph) * 0.04); P.rot("b3", "y", -Math.sin(ph) * 0.03);
    tail(P, Math.sin(ph * 2) * 0.05, Math.sin(ph) * 0.12);
    claws(P, 0.1 + Math.sin(ph) * 0.05, 0.2 + Math.max(0, Math.sin(ph * 2)) * 0.4, 0.05, Math.sin(ph) * 0.08);
  }, true);

  // ----- 공격(1.0초): 두 집게 벌렸다가 앞으로 내지르며 집기 -----
  const attack = bake("Proc_Attack", R, 1.0, (t, P) => {
    const wind = env(t, 0, 0.32, 0.36, 0.48), snap = env(t, 0.38, 0.5, 0.65, 0.95);
    claws(P, wind * 0.6 - snap * 0.1, wind * 1.0 - snap * 0.8, -wind * 0.4 + snap * 0.45);
    P.rot("b3", "x", -wind * 0.12 + snap * 0.1); P.move("root", 0, 0, snap * 0.04 - wind * 0.02);
    tail(P, -wind * 0.25 + snap * 0.2, 0);
  }, false);

  // ----- 슬램(1.3초): 꼬리를 한껏 젖혔다가 땅에 내리꽂기 -----
  const slam = bake("Proc_Slam", R, 1.3, (t, P) => {
    const wind = env(t, 0, 0.45, 0.5, 0.6), hit = env(t, 0.52, SC_SLAM_HIT, 0.85, 1.25);
    tail(P, -wind * 0.6 + hit * 1.5, 0, wind);
    P.rot("b1", "x", -wind * 0.15 + hit * 0.12); P.move("root", 0, wind * 0.03 - hit * 0.02, 0);
    claws(P, wind * 0.4, wind * 0.6, 0);
    for (const [k, kn, s] of LEGS) leg(P, k, kn, s, 0, wind * 0.15);
  }, false);

  // ----- 스킬1: 독침 난사 — 꼬리를 말아 올리고 연속으로 찌르듯 독을 쏨 -----
  const V = SC_VENOM;
  const venom = bake("Proc_Skill_Venom", R, V.dur, (t, P) => {
    const up = env(t, 0, 0.7, 2.1, 2.55);
    let jab = 0; for (const s of V.shots) jab += env(t, s - 0.1, s, s + 0.02, s + 0.18);
    tail(P, -up * 0.35 + jab * 0.45, Math.sin(t * 3) * 0.2 * up, up * 0.8);
    P.rot("b1", "x", -up * 0.18); P.rot("b3", "x", up * 0.08);
    claws(P, up * 0.7, up * 1.0, -up * 0.3, Math.sin(t * 7) * 0.1 * up);
    for (const [k, kn, s, o] of LEGS) leg(P, k, kn, s, 0, up * 0.12 + Math.max(0, Math.sin(t * 10 + o)) * 0.05 * up);
  }, false);

  // ----- 스킬2: 모래 잠행 — 다리로 땅을 파며 가라앉음 → 지하 → 솟구치며 등장 -----
  const B = SC_BURROW;
  const burrow = bake("Proc_Skill_Burrow", R, B.dur, (t, P) => {
    const sink = smooth(0.15, B.sinkEnd, t) * (1 - smooth(B.emerge, B.emerge + 0.35, t));
    const dig = (t < B.sinkEnd + 0.1 || t > B.emerge) ? 1 : 0;
    P.move("root", 0, -sink * B.depth + env(t, B.emerge + 0.2, B.emerge + 0.35, B.emerge + 0.45, B.emerge + 0.8) * 0.08, 0);
    for (const [k, kn, s, o] of LEGS) { const p = t * 22 + o; leg(P, k, kn, s, Math.sin(p) * 0.35 * dig, (0.2 + Math.max(0, Math.cos(p)) * 0.3) * dig); }
    const rise = env(t, B.emerge, B.emerge + 0.3, B.emerge + 0.6, B.dur);
    claws(P, rise * 1.0, rise * 1.2, -rise * 0.2);
    tail(P, -rise * 0.3, Math.sin(t * 9) * 0.15 * dig, rise);
    P.rot("b3", "x", -rise * 0.25);
  }, false);

  return { walk, attack, slam, skills: [venom, burrow] };
}

// ======================================================================
// 보스 클립 프로필 — 원본(Meshy) 클립에서 필요한 구간만 잘라(from~to초) 배속(speed)을 구워 쓴다.
// 스킬 타이밍(hit 등)은 engine3d BOSS_SKILLS 에서 "잘라낸 뒤의 시간" 기준으로 맞춘다.
// walkSpeed = 걷기 클립 1배속일 때 이동 속도(유닛 키 대비 초당) — 실제 이동속도에 맞춰 재생속도를 조절해 발 미끄러짐 제거.
// ======================================================================
export interface ClipSpec { re: RegExp; from?: number; to?: number; speed?: number }
export interface BossProfile { walk: ClipSpec; run?: ClipSpec; attack: ClipSpec; slam?: ClipSpec; slamHit?: number; skills: ClipSpec[]; walkSpeed: number; runSpeed?: number }
const P_ = (re: RegExp, from?: number, to?: number, speed?: number): ClipSpec => ({ re, from, to, speed });
export const BOSS_PROFILES: Record<string, BossProfile> = {
  boss_spirit: {
    walk: P_(/^Walking$/), run: P_(/^Running$/), walkSpeed: 0.62, runSpeed: 1.9,
    attack: P_(/Sweep_Kick/, 1.2, 2.7, 1.25), slam: P_(/Weapon_Combo_1/, 0.3, 1.9, 1.0), slamHit: 0.95,
    skills: [P_(/Skill_02/, 0, 1.3, 0.8), P_(/Run_and_Jump/, 0, 2.33, 0.95)],
  },
  boss_cleopatra: {
    walk: P_(/^Walking$/), run: P_(/^Running$/), walkSpeed: 0.62, runSpeed: 1.9,
    attack: P_(/^Weapon_Combo$/, 0.8, 2.3, 1.2), slam: P_(/Sword_Judgment/, 0.4, 2.3, 1.1), slamHit: 0.82,
    skills: [P_(/Sword_Judgment/, 0, 3.0, 1.0), P_(/Axe_Stance/, 1.8, 4.6, 1.0)],
  },
  boss_yeti: {
    walk: P_(/^Walking$/), run: P_(/^Running$/), walkSpeed: 0.6, runSpeed: 1.8,
    attack: P_(/Elbow_Strike/, 0.3, 1.5, 1.1), slam: P_(/_360_Power_Spin/, 0.8, 2.3, 1.0), slamHit: 0.95,
    skills: [P_(/Skill_01/, 0, 1.07, 0.65), P_(/Jumping_Punch/, 0, 2.67, 1.0)],
  },
  boss_joker: {
    walk: P_(/^Walking$/), run: P_(/^Running$/), walkSpeed: 0.62, runSpeed: 1.9,
    attack: P_(/^Weapon_Combo$/, 0.5, 1.9, 1.2), slam: P_(/Sword_Judgment/, 0.3, 2.1, 1.0), slamHit: 0.95,
    skills: [P_(/Weapon_Combo_1/, 0.3, 2.4, 1.0), P_(/Dive_Down/, 0, 2.9, 1.0)],
  },
  boss_mummy: {
    walk: P_(/^Walking$/), run: P_(/^Running$/), walkSpeed: 0.62, runSpeed: 1.9,
    attack: P_(/Thrust_Slash/, 0.8, 2.0, 1.1), slam: P_(/^Attack$/, 0.6, 2.0, 1.0), slamHit: 0.7,
    skills: [P_(/^Attack$/, 0, 2.8, 1.0), P_(/Female_Crouch/, 1.2, 3.6, 1.0)],
  },
  boss_scorpion: {
    walk: P_(/Proc_Walk/), walkSpeed: 0.5, attack: P_(/Proc_Attack/), slam: P_(/Proc_Slam/), slamHit: SC_SLAM_HIT,
    skills: [P_(/Proc_Skill_Venom/), P_(/Proc_Skill_Burrow/)],
  },
  boss_final1: {
    walk: P_(/Proc_Walk/), walkSpeed: 0.62, attack: P_(/Proc_Attack/), slam: P_(/Proc_Slam/), slamHit: 0.62,
    skills: [P_(/Proc_Skill_Cleave/), P_(/Proc_Skill_Blink/), P_(/Proc_Skill_Rain/), P_(/Proc_Skill_Nova/), P_(/Proc_Skill_Rend/)],
  },
  boss_final2: {
    walk: P_(/Proc_Walk/), walkSpeed: 0.45, attack: P_(/Proc_Attack/), slam: P_(/Proc_Slam/), slamHit: 0.72,
    skills: [P_(/Proc_Skill_Leap/), P_(/Proc_Skill_Breath/), P_(/Proc_Skill_Tentacle/), P_(/Proc_Skill_Stars/), P_(/Proc_Skill_Gravity/), P_(/Proc_Skill_Orbs/), P_(/Proc_Skill_Roar/)],
  },
  boss_dragon: {
    walk: P_(/Proc_Walk/), walkSpeed: 0.28, attack: P_(/Proc_Attack/), slam: P_(/Proc_Attack/), slamHit: 0.62,
    skills: [P_(/Proc_Skill_Meteor/), P_(/Proc_Skill_Breath/)],
  },
  boss_zombieking: {
    walk: P_(/Proc_Walk/), walkSpeed: 0.3, attack: P_(/Proc_Attack/), slam: P_(/Proc_Attack/), slamHit: 0.5,
    skills: [P_(/Proc_Skill_Plague/), P_(/Proc_Skill_Graves/)],
  },
};

/** 클립 구간 자르기 + 배속 굽기(시간축 스케일) */
export function cutClip(clip: THREE.AnimationClip, spec: ClipSpec): THREE.AnimationClip {
  const from = spec.from ?? 0, to = Math.min(spec.to ?? clip.duration, clip.duration), sp = spec.speed ?? 1;
  let c = clip;
  if (from > 0.001 || to < clip.duration - 0.001) c = THREE.AnimationUtils.subclip(clip, `${clip.name}_cut`, Math.round(from * 30), Math.round(to * 30), 30);
  else c = clip.clone();
  if (Math.abs(sp - 1) > 0.001) { for (const tr of c.tracks) { const tt = tr.times; for (let i = 0; i < tt.length; i++) tt[i] /= sp; } c.duration /= sp; }
  else c.resetDuration();
  return c;
}

// ======================================================================
// 사신 (중간보스, Mixamo 리그: 정면 +Z, 왼쪽 +X, 레스트 = T포즈)
// 낫은 modelLoader.rigScythe 가 만든 "scythePivot"(로컬: 자루 +X, 날 −Z)을 aim 으로 절대 방향 지정.
// 몸·낫 모두 키프레임(파라미터 묶음) 사이를 smoothstep 으로 보간 → 끊김 없는 연결.
// ======================================================================
const RP_MAP: Record<string, string> = {
  hips: "mixamorigHips", sp: "mixamorigSpine", sp1: "mixamorigSpine1", sp2: "mixamorigSpine2", neck: "mixamorigNeck", head: "mixamorigHead",
  shL: "mixamorigLeftShoulder", armL: "mixamorigLeftArm", foreL: "mixamorigLeftForeArm", handL: "mixamorigLeftHand",
  shR: "mixamorigRightShoulder", armR: "mixamorigRightArm", foreR: "mixamorigRightForeArm", handR: "mixamorigRightHand",
  upL: "mixamorigLeftUpLeg", legL: "mixamorigLeftLeg", footL: "mixamorigLeftFoot",
  upR: "mixamorigRightUpLeg", legR: "mixamorigRightLeg", footR: "mixamorigRightFoot",
  scy: "scythePivot",
};
const RP_CHAIN = ["hips", "sp", "sp1", "sp2", "shR", "armR", "foreR", "handR"];
/** 사신 스킬 타이밍(엔진과 공유) */
export const RP_WHIRL = { dur: 2.7, spinFrom: 0.55, spinTo: 2.15, turns: 3 };
export const RP_HARVEST = { dur: 2.8, hit: 1.12 };
export const RP_ATTACK_HIT = 0.42;

interface RpPose {
  lean: number; twist: number; roll: number; head: number; headYaw: number; drop: number;
  rZ: number; rX: number; rY: number; rE: number; // 오른팔: 내림(z) · 앞으로(x, −=앞) · 수평 스윙(y) · 팔꿈치
  lZ: number; lX: number; lY: number; lE: number;
  legB: number; knee: number; toe: number; legS: number; // 다리: 뒤로 · 무릎 · 발끝 · 벌림
  lSw: number; rSw: number; lKn: number; rKn: number;  // 보행: 다리별 앞 스윙(+=앞) · 추가 무릎 굽힘
  hipY: number; hipZ: number; bob: number;             // 엉덩이 요·롤, 상하(+=위)
  shaft: [number, number, number]; blade: [number, number, number]; // 낫: 자루(손→머리)·날 방향(모델 공간)
}
const RP_GLIDE: RpPose = {
  lean: 0.2, twist: 0, roll: 0, head: 0.1, headYaw: 0, drop: 0,
  rZ: 1.15, rX: -0.45, rY: 0.1, rE: 1.0,
  lZ: 1.05, lX: -0.55, lY: -0.2, lE: 0.7,
  legB: 0.18, knee: 0.4, toe: 0.55, legS: 0,
  lSw: 0, rSw: 0, lKn: 0, rKn: 0, hipY: 0, hipZ: 0, bob: 0,
  shaft: [-0.22, 1, 0.22], blade: [0, 0.05, 1],
};
const lerpN = (a: number, b: number, k: number) => a + (b - a) * k;
function rpMix(a: RpPose, b: RpPose, k: number): RpPose {
  const o = { ...a } as RpPose;
  for (const key of Object.keys(a) as (keyof RpPose)[]) {
    const va = a[key], vb = b[key];
    if (Array.isArray(va)) (o as unknown as Record<string, unknown>)[key] = (va as number[]).map((x, i) => lerpN(x, (vb as number[])[i], k));
    else (o as unknown as Record<string, number>)[key] = lerpN(va as number, vb as number, k);
  }
  return o;
}
/** 키프레임 [t, 포즈부분] 보간(부분 포즈는 RP_GLIDE 위에 덮어씀) */
function rpTrack(keys: [number, Partial<RpPose>][], base: RpPose = RP_GLIDE): (t: number) => RpPose {
  const full = keys.map(([t, p]) => [t, { ...base, ...p }] as [number, RpPose]);
  return (t) => {
    if (t <= full[0][0]) return full[0][1];
    for (let i = 0; i < full.length - 1; i++) {
      const [t0, p0] = full[i], [t1, p1] = full[i + 1];
      if (t <= t1) { const u = (t - t0) / Math.max(1e-4, t1 - t0); return rpMix(p0, p1, u * u * (3 - 2 * u)); }
    }
    return full[full.length - 1][1];
  };
}
/** 자루·날 방향 → 피벗 회전(로컬 자루 +X, 날 −Z 를 목표 방향으로) */
function scytheQuat(shaft: number[], blade: number[], spinY = 0): THREE.Quaternion {
  const s = new THREE.Vector3(shaft[0], shaft[1], shaft[2]).normalize();
  const b = new THREE.Vector3(blade[0], blade[1], blade[2]); b.addScaledVector(s, -b.dot(s));
  if (b.lengthSq() < 1e-6) b.set(0, 0, 1).addScaledVector(s, -s.z); b.normalize();
  const m1 = new THREE.Matrix4().makeBasis(s, b, new THREE.Vector3().crossVectors(s, b));
  const s0 = new THREE.Vector3(1, 0, 0), b0 = new THREE.Vector3(0, 0, -1);
  const m0 = new THREE.Matrix4().makeBasis(s0, b0, new THREE.Vector3().crossVectors(s0, b0));
  const q = new THREE.Quaternion().setFromRotationMatrix(m1.multiply(m0.transpose()));
  if (spinY) q.premultiply(new THREE.Quaternion().setFromAxisAngle(AX.y, spinY));
  return q;
}

function reaperClips(root: THREE.Object3D): BossProcClips | null {
  const R = makeRig(root, RP_MAP);
  if (!R.hips || !R.armR || !R.scy) return null;
  const hold: THREE.Object3D[] = []; root.traverse((o) => { if ((o as THREE.Bone).isBone) hold.push(o); });
  const apply = (P: PoseCtx, p: RpPose, spinY = 0) => {
    P.rot("sp", "x", p.lean * 0.35); P.rot("sp1", "x", p.lean * 0.35); P.rot("sp2", "x", p.lean * 0.3);
    P.rot("sp", "z", p.roll * 0.5); P.rot("sp1", "z", p.roll * 0.5);
    P.rot("sp", "y", p.twist * 0.3); P.rot("sp1", "y", p.twist * 0.35); P.rot("sp2", "y", p.twist * 0.35);
    P.rot("neck", "x", p.head * 0.5); P.rot("head", "x", p.head * 0.5); P.rot("head", "y", p.headYaw);
    P.rot("armR", "z", p.rZ); P.rot("armR", "x", p.rX); P.rot("armR", "y", p.rY); P.rot("foreR", "y", p.rE);
    P.rot("armL", "z", -p.lZ); P.rot("armL", "x", p.lX); P.rot("armL", "y", p.lY); P.rot("foreL", "y", -p.lE);
    for (const [up, leg, foot, sd] of [["upL", "legL", "footL", 1], ["upR", "legR", "footR", -1]] as const) {
      P.rot(up, "x", p.legB); P.rot(up, "z", sd * p.legS); P.rot(leg, "x", p.knee); P.rot(foot, "x", p.toe);
    }
    if (spinY) P.rot("hips", "y", spinY);
    if (p.drop) P.move("hips", 0, -p.drop, 0);
  };
  const clip = (name: string, dur: number, loop: boolean, at: (t: number) => { p: RpPose; spin?: number }) =>
    bakeRaw(name, R, dur, (t, P) => { const { p, spin } = at(t); apply(P, p, spin ?? 0); }, loop, hold,
      [{ key: "scy", chain: RP_CHAIN, target: (t) => { const { p, spin } = at(t); return scytheQuat(p.shaft, p.blade, spin ?? 0); } }]);

  // ----- 부유 이동(2.4초 루프): 몸을 앞으로 기울여 미끄러지듯, 로브·다리는 뒤로 흩날림 -----
  const GL = 2.4;
  const walk = clip("Proc_Walk", GL, true, (t) => {
    const w = (t / GL) * Math.PI * 2, s = Math.sin(w), c = Math.cos(w);
    const p: RpPose = { ...RP_GLIDE,
      lean: RP_GLIDE.lean + s * 0.03, roll: Math.sin(w + 0.6) * 0.05, twist: Math.sin(w) * 0.06, head: 0.08 + c * 0.04, headYaw: Math.sin(w * 0.5) * 0.08,
      lX: RP_GLIDE.lX + s * 0.12, lE: RP_GLIDE.lE + c * 0.15, lY: RP_GLIDE.lY + Math.sin(w + 1) * 0.1, // 왼손: 허공을 더듬는 갈퀴손
      legB: RP_GLIDE.legB + 0.06 + s * 0.06, knee: RP_GLIDE.knee + Math.sin(w + 0.8) * 0.1,
      shaft: [RP_GLIDE.shaft[0] + s * 0.04, 1, RP_GLIDE.shaft[2] + c * 0.04], blade: RP_GLIDE.blade };
    return { p };
  });

  // ----- 공격(1.15초): 낫을 오른쪽 뒤로 크게 젖혔다가 → 오른쪽에서 왼쪽으로 수평 베기 → 원위치 -----
  const atk = rpTrack([
    [0, {}],
    [0.3, { twist: -0.75, lean: 0.05, rZ: 0.55, rX: -0.25, rY: -0.9, rE: 0.5, lZ: 0.7, lX: -1.0, lY: -0.5, lE: 1.2, head: -0.05, headYaw: 0.25,
      shaft: [-0.75, 0.45, -0.5], blade: [0.2, 0.9, 0.1] }],                                                  // 와인드업
    [RP_ATTACK_HIT, { twist: 0.15, lean: 0.3, rZ: 0.35, rX: -1.15, rY: 0.0, rE: 0.15, lZ: 0.6, lX: -1.1, lY: 0.2, lE: 0.9,
      shaft: [-0.1, -0.05, 1], blade: [1, 0, 0.1], drop: 0.02 }],                                             // 정면 통과(타격)
    [0.62, { twist: 0.75, lean: 0.32, rZ: 0.5, rX: -0.9, rY: 0.9, rE: 0.25, lZ: 1.0, lX: -0.4, lY: 0.5, lE: 0.6, headYaw: -0.2,
      shaft: [0.8, 0.0, 0.55], blade: [0.5, 0.05, -0.85] }],                                                  // 팔로스루
    [1.15, {}],
  ]);
  const attack = clip("Proc_Attack", 1.15, false, (t) => ({ p: atk(t) }));

  // ----- 스킬1: 칠흑의 낫폭풍 — 낫을 옆으로 뻗고 3회전하며 돌진 -----
  const W = RP_WHIRL;
  const whirlPose: Partial<RpPose> = { lean: 0.12, twist: 0, rZ: 0.25, rX: -0.2, rY: -0.2, rE: 0.1, lZ: 0.35, lX: -0.3, lY: 0.4, lE: 0.3, legB: 0.35, knee: 0.6, legS: 0.12,
    shaft: [-1, -0.08, 0.15], blade: [0, 0.05, -1], head: 0.15 };
  const wh = rpTrack([
    [0, {}],
    [W.spinFrom, { twist: -0.9, lean: 0.35, drop: 0.04, rZ: 0.6, rX: -0.1, rY: -0.7, rE: 0.4, lZ: 0.6, lX: -0.9, lE: 1.0,
      shaft: [-0.7, -0.35, -0.6], blade: [0.3, 0.2, -0.9] }],                                                 // 몸을 비틀어 힘 모으기
    [W.spinFrom + 0.12, whirlPose], [W.spinTo - 0.1, whirlPose],
    [W.dur, {}],
  ]);
  // 회전각: 시작·끝에서 속도 0(가속→등속→감속) — u − sin(2πu)/2π
  const spinAt = (t: number) => { const u = clamp01((t - W.spinFrom) / (W.spinTo - W.spinFrom)); return -(u - Math.sin(2 * Math.PI * u) / (2 * Math.PI)) * Math.PI * 2 * W.turns; };
  const whirl = clip("Proc_Skill_Whirl", W.dur, false, (t) => ({ p: wh(t), spin: t > W.spinFrom ? spinAt(t) : 0 }));

  // ----- 스킬2: 영혼 수확 — 낫을 하늘로 치켜들어 혼을 모은 뒤 땅에 내리꽂음 -----
  const H = RP_HARVEST;
  const hv = rpTrack([
    [0, {}],
    [0.75, { lean: -0.25, head: -0.45, rZ: -0.35, rX: -0.6, rY: 0.1, rE: 0.2, lZ: -0.3, lX: -0.7, lY: -0.2, lE: 0.3, legB: 0.05, knee: 0.2, legS: 0.1,
      shaft: [0.05, 1, 0.05], blade: [0, 0, 1] }],                                                            // 낫을 하늘로
    [0.95, { lean: -0.3, head: -0.5, rZ: -0.45, rX: -0.75, rE: 0.25, lZ: -0.4, lX: -0.8, lE: 0.35, shaft: [0.05, 1, -0.15], blade: [0, -0.2, 1] }],
    [H.hit, { lean: 0.65, head: 0.25, drop: 0.08, rZ: 0.5, rX: -1.3, rY: 0.15, rE: 0.1, lZ: 0.45, lX: -1.25, lY: -0.1, lE: 0.25, legB: 0.45, knee: 0.8,
      shaft: [-0.05, -0.45, 1], blade: [0, -1, -0.2] }],                                                      // 내리꽂기
    [1.75, { lean: 0.6, head: 0.2, drop: 0.07, rZ: 0.5, rX: -1.25, rY: 0.15, rE: 0.1, lZ: 0.45, lX: -1.2, lE: 0.25, legB: 0.45, knee: 0.8,
      shaft: [-0.05, -0.5, 1], blade: [0, -1, -0.15] }],
    [H.dur, {}],
  ]);
  const harvest = clip("Proc_Skill_Harvest", H.dur, false, (t) => ({ p: hv(t) }));

  return { walk, attack, skills: [whirl, harvest] };
}

// ======================================================================
// 공용 인간형 리그(Mixamo T포즈) — 키프레임 포즈(RpPose) → 클립. aimKey 가 있으면 무기 피벗 방향을 절대 지정.
// ======================================================================
const HUMAN_MAP: Record<string, string> = { ...RP_MAP, scy: "weaponPivot" };
function humanoid(root: THREE.Object3D, withWeapon: boolean) {
  const R = makeRig(root, HUMAN_MAP);
  if (!R.hips || !R.armR || !R.upL || (withWeapon && !R.scy)) return null;
  const hold: THREE.Object3D[] = []; root.traverse((o) => { if ((o as THREE.Bone).isBone) hold.push(o); });
  const apply = (P: PoseCtx, p: RpPose, spinY = 0) => {
    P.rot("sp", "x", p.lean * 0.35); P.rot("sp1", "x", p.lean * 0.35); P.rot("sp2", "x", p.lean * 0.3);
    P.rot("sp", "z", p.roll * 0.5); P.rot("sp1", "z", p.roll * 0.5);
    P.rot("sp", "y", p.twist * 0.3); P.rot("sp1", "y", p.twist * 0.35); P.rot("sp2", "y", p.twist * 0.35);
    P.rot("neck", "x", p.head * 0.5); P.rot("head", "x", p.head * 0.5); P.rot("head", "y", p.headYaw);
    P.rot("armR", "z", p.rZ); P.rot("armR", "x", p.rX); P.rot("armR", "y", p.rY); P.rot("foreR", "y", p.rE);
    P.rot("armL", "z", -p.lZ); P.rot("armL", "x", p.lX); P.rot("armL", "y", p.lY); P.rot("foreL", "y", -p.lE);
    for (const [up, leg, foot, sd, sw, kn] of [["upL", "legL", "footL", 1, p.lSw, p.lKn], ["upR", "legR", "footR", -1, p.rSw, p.rKn]] as const) {
      P.rot(up, "x", p.legB - sw); P.rot(up, "z", sd * p.legS); P.rot(leg, "x", p.knee + kn); P.rot(foot, "x", p.toe - kn * 0.3);
    }
    if (p.hipZ) P.rot("hips", "z", p.hipZ);
    if (p.hipY || spinY) P.rot("hips", "y", p.hipY + spinY);
    if (p.drop || p.bob) P.move("hips", 0, -p.drop + p.bob, 0);
  };
  const clip = (name: string, dur: number, loop: boolean, at: (t: number) => { p: RpPose; spin?: number }) =>
    bakeRaw(name, R, dur, (t, P) => { const { p, spin } = at(t); apply(P, p, spin ?? 0); }, loop, hold,
      withWeapon ? [{ key: "scy", chain: RP_CHAIN, target: (t) => { const { p, spin } = at(t); return scytheQuat(p.shaft, p.blade, spin ?? 0); } }] : undefined);
  return { clip };
}

// ----- 10웨이브 최종보스 1페이지 「심연의 군주」: 대검(자루 = 손잡이→칼끝, 날 = 칼날 폭 방향) -----
export const F1 = {
  cleave: { dur: 2.0, hit: 0.95 },
  blink: { dur: 2.7, beats: [0.65, 1.35, 2.05] },
  rain: { dur: 2.6, hit: 1.1 },
  nova: { dur: 3.0, hit: 0.95, chan: 1.35 },
  rend: { dur: 2.8, hit: 1.55 },
  slamHit: 0.62,
};
const F1_BASE: RpPose = { ...RP_GLIDE,
  lean: 0.06, head: 0.05, rZ: 1.25, rX: -0.3, rY: 0.05, rE: 0.45, lZ: 1.3, lX: -0.1, lY: 0, lE: 0.25,
  legB: 0, knee: 0.06, toe: 0, shaft: [-0.35, -0.72, 0.6], blade: [-0.2, 0.3, -0.9] };
function final1Clips(root: THREE.Object3D): BossProcClips | null {
  const H = humanoid(root, true); if (!H) return null;
  const tr = (k: [number, Partial<RpPose>][]) => rpTrack(k, F1_BASE);
  // 걷기(1.3초): 위압적인 보폭 — 대검은 오른쪽 아래로 늘어뜨려 칼끝이 땅을 스침
  const WK = 1.3;
  const walk = H.clip("Proc_Walk", WK, true, (t) => {
    const w = (t / WK) * Math.PI * 2, s = Math.sin(w), c = Math.cos(w);
    return { p: { ...F1_BASE, lSw: s * 0.42, rSw: -s * 0.42, lKn: Math.max(0, c) * 0.55, rKn: Math.max(0, -c) * 0.55, bob: -Math.abs(s) * 0.012,
      hipY: s * 0.08, twist: -s * 0.12, roll: c * 0.03, lX: -0.1 - s * 0.35, lE: 0.3 + Math.max(0, -s) * 0.3, rX: -0.3 + s * 0.12,
      shaft: [-0.35 + s * 0.05, -0.72, 0.6 + s * 0.08], head: 0.05 + Math.abs(c) * 0.02 } };
  });
  // 기본 공격(1.0초): 오른쪽 위에서 왼쪽 아래로 대각 베기
  const atk = tr([[0, {}],
    [0.32, { twist: -0.6, rZ: 0.2, rX: -1.6, rY: -0.5, rE: 0.9, lZ: 0.8, lX: -0.8, lE: 1.0, lean: -0.05, shaft: [-0.4, 0.75, -0.5], blade: [0.3, 0.3, 0.9] }],
    [0.5, { twist: 0.5, lean: 0.3, rZ: 0.6, rX: -0.9, rY: 0.6, rE: 0.2, lZ: 1.1, lX: -0.4, shaft: [0.6, -0.55, 0.6], blade: [0.5, 0.6, -0.6], drop: 0.02, lSw: 0.3, lKn: 0.25 }],
    [1.0, {}]]);
  const attack = H.clip("Proc_Attack", 1.0, false, (t) => ({ p: atk(t) }));
  // 슬램(1.3초): 양손으로 머리 위까지 들어 올렸다가 땅에 내리꽂기
  const sl = tr([[0, {}],
    [0.42, { lean: -0.25, head: -0.2, rZ: -0.2, rX: -2.5, rY: 0.2, rE: 0.4, lZ: -0.3, lX: -2.5, lY: -0.2, lE: 0.5, shaft: [0, 0.6, -0.8], blade: [1, 0, 0] }],
    [F1.slamHit, { lean: 0.7, head: 0.2, drop: 0.07, rZ: 0.4, rX: -1.3, rE: 0.1, lZ: 0.4, lX: -1.3, lE: 0.1, lSw: 0.45, lKn: 0.5, rSw: -0.3, shaft: [0, -0.65, 0.75], blade: [1, 0, 0] }],
    [0.95, { lean: 0.65, drop: 0.07, rZ: 0.4, rX: -1.25, lZ: 0.4, lX: -1.25, lSw: 0.45, lKn: 0.5, rSw: -0.3, shaft: [0, -0.7, 0.7], blade: [1, 0, 0] }],
    [1.3, {}]]);
  const slam = H.clip("Proc_Slam", 1.3, false, (t) => ({ p: sl(t) }));
  // 스킬1 심연 참격: 대검을 머리 위로 → 초승달 검기 3줄기를 내리베며 날림
  const C = F1.cleave;
  const cv = tr([[0, {}],
    [0.75, { lean: -0.3, head: -0.25, rZ: -0.25, rX: -2.6, rE: 0.3, lZ: -0.3, lX: -2.6, lE: 0.4, rSw: -0.2, shaft: [0, 0.75, -0.65], blade: [1, 0, 0] }],
    [C.hit, { lean: 0.6, head: 0.15, drop: 0.05, rZ: 0.3, rX: -1.4, rE: 0.1, lZ: 0.35, lX: -1.4, lE: 0.1, lSw: 0.5, lKn: 0.45, rSw: -0.35, shaft: [0, -0.4, 0.9], blade: [1, 0, 0] }],
    [1.45, { lean: 0.55, drop: 0.05, rZ: 0.3, rX: -1.35, lZ: 0.35, lX: -1.35, lSw: 0.5, lKn: 0.45, rSw: -0.35, shaft: [0, -0.45, 0.88], blade: [1, 0, 0] }],
    [C.dur, {}]]);
  const cleave = H.clip("Proc_Skill_Cleave", C.dur, false, (t) => ({ p: cv(t) }));
  // 스킬2 그림자 순보 연참: 박자마다 순간이동 → 좌·우·좌 수평 베기
  const B = F1.blink;
  const hor = (dir: 1 | -1): Partial<RpPose> => ({ twist: dir * 0.7, lean: 0.25, rZ: 0.5, rX: -1.1, rY: dir * 0.8, rE: 0.15, lZ: 1.0, lX: -0.4, shaft: [dir * 0.9, -0.05, 0.45], blade: [0, 0, dir * -1], lSw: 0.25, lKn: 0.3, drop: 0.03 });
  const wind = (dir: 1 | -1): Partial<RpPose> => ({ twist: -dir * 0.75, rZ: 0.5, rX: -0.9, rY: -dir * 0.9, rE: 0.6, lZ: 1.0, lX: -0.5, shaft: [-dir * 0.85, 0.2, -0.4], blade: [0, 0.3, dir], drop: 0.04, knee: 0.3 });
  const bk = tr([[0, {}], [B.beats[0] - 0.2, wind(-1)], [B.beats[0], hor(-1)], [B.beats[1] - 0.2, wind(1)], [B.beats[1], hor(1)], [B.beats[2] - 0.2, wind(-1)], [B.beats[2], hor(-1)], [B.dur, {}]]);
  const blink = H.clip("Proc_Skill_Blink", B.dur, false, (t) => ({ p: bk(t) }));
  // 스킬3 공허의 검우: 대검을 하늘로 치켜든 뒤 땅에 꽂으며 무릎 꿇음 → 하늘에서 검들이 쏟아짐
  const RN = F1.rain;
  const rn = tr([[0, {}],
    [0.85, { lean: -0.35, head: -0.5, rZ: -1.2, rX: -0.3, rE: 0.1, lZ: 0.3, lX: 0.2, lY: 0.4, lE: 0.2, shaft: [-0.1, 1, 0.1], blade: [1, 0, 0] }],
    [RN.hit, { lean: 0.55, head: 0.25, drop: 0.16, rZ: 0.6, rX: -1.0, rE: 0.2, lZ: 0.9, lX: -0.6, lE: 0.6, lSw: 0.7, lKn: 1.0, rSw: -0.5, rKn: 1.2, shaft: [-0.05, -1, 0.15], blade: [1, 0, 0] }],
    [2.0, { lean: 0.5, head: 0.15, drop: 0.16, rZ: 0.6, rX: -1.0, rE: 0.2, lZ: 0.9, lX: -0.6, lE: 0.6, lSw: 0.7, lKn: 1.0, rSw: -0.5, rKn: 1.2, shaft: [-0.05, -1, 0.15], blade: [1, 0, 0] }],
    [RN.dur, {}]]);
  const rain = H.clip("Proc_Skill_Rain", RN.dur, false, (t) => ({ p: rn(t) }));
  // 스킬4 심연 폭발: 대검을 땅에 꽂고 양팔로 버팀(인력 채널) → 폭발 후 뽑아 듦
  const NV = F1.nova;
  const plant: Partial<RpPose> = { lean: 0.35, head: -0.1, drop: 0.1, rZ: 0.8, rX: -0.9, rY: 0.35, rE: 0.4, lZ: 0.8, lX: -0.9, lY: -0.35, lE: 0.4, lSw: 0.35, lKn: 0.6, rSw: -0.2, rKn: 0.4, shaft: [0, -1, 0.2], blade: [1, 0, 0] };
  const nv = tr([[0, {}],
    [0.7, { lean: -0.2, head: -0.3, rZ: -0.1, rX: -2.4, rE: 0.4, lZ: -0.1, lX: -2.4, lE: 0.5, shaft: [0, 1, 0.2], blade: [1, 0, 0] }],
    [NV.hit, plant], [NV.hit + NV.chan - 0.05, { ...plant, head: -0.45, lean: 0.2 }],
    [NV.hit + NV.chan + 0.2, { lean: -0.2, head: -0.35, rZ: 0.2, rX: -1.8, rE: 0.3, lZ: 1.0, lX: -0.2, shaft: [-0.2, 0.9, 0.3], blade: [1, 0, 0] }],
    [NV.dur, {}]]);
  const nova = H.clip("Proc_Skill_Nova", NV.dur, false, (t) => ({ p: nv(t) }));
  // 스킬5 차원 절단: 웅크려 힘을 모은 뒤 X자로 두 번 베어 공간을 가름
  const RD = F1.rend;
  const rd = tr([[0, {}],
    [0.9, { lean: 0.45, drop: 0.12, knee: 0.55, rZ: 0.6, rX: -0.3, rY: -0.9, rE: 0.8, lZ: 0.9, lX: -0.6, twist: -0.8, shaft: [-0.7, -0.4, -0.55], blade: [0, 1, 0] }],
    [1.2, { lean: 0.1, drop: 0.02, twist: 0.6, rZ: -0.4, rX: -1.6, rY: 0.5, rE: 0.2, lZ: 0.8, lX: -0.7, shaft: [0.65, 0.65, 0.4], blade: [-0.5, 0.5, 0.7], lSw: 0.3 }],
    [RD.hit, { lean: 0.4, drop: 0.06, twist: -0.6, rZ: 0.7, rX: -1.2, rY: -0.6, rE: 0.2, lZ: 0.8, lX: -0.7, shaft: [-0.7, -0.5, 0.5], blade: [0.5, 0.5, 0.7], lSw: 0.4, lKn: 0.35 }],
    [2.1, { lean: 0.35, drop: 0.05, twist: -0.5, rZ: 0.7, rX: -1.15, rY: -0.55, lZ: 0.8, lX: -0.7, shaft: [-0.7, -0.55, 0.45], blade: [0.5, 0.5, 0.7], lSw: 0.4, lKn: 0.35 }],
    [RD.dur, {}]]);
  const rend = H.clip("Proc_Skill_Rend", RD.dur, false, (t) => ({ p: rd(t) }));
  return { walk, attack, slam, skills: [cleave, blink, rain, nova, rend] };
}

// ----- 10웨이브 최종보스 2페이지 「공허의 포식자」: 웅크린 거대 괴수(무기 없음) -----
export const F2 = {
  leap: { dur: 2.7, hit: 1.85, leap: [0.6, 1.8] as [number, number] },
  breath: { dur: 3.4, start: 0.95, end: 2.85 },
  tentacle: { dur: 2.6, hit: 0.85 },
  stars: { dur: 2.8, hit: 1.15 },
  gravity: { dur: 3.6, hit: 0.85, chan: 2.0 },
  orbs: { dur: 2.6, shots: [0.8, 1.3, 1.8] },
  roar: { dur: 3.0, hit: 0.95 },
  slamHit: 0.72,
};
export function f2BreathYaw(t: number): number {
  const u = clamp01((t - F2.breath.start) / (F2.breath.end - F2.breath.start));
  return Math.sin(u * Math.PI * 2) * 0.7; // 좌→우→좌 크게 휩쓸기
}
const F2_BASE: RpPose = { ...RP_GLIDE,
  lean: 0.45, head: -0.25, headYaw: 0, rZ: 1.15, rX: -0.75, rY: 0.15, rE: 0.55, lZ: 1.15, lX: -0.75, lY: -0.15, lE: 0.55,
  legB: -0.15, knee: 0.4, toe: -0.1, legS: 0.12 };
function final2Clips(root: THREE.Object3D): BossProcClips | null {
  const H0 = humanoid(root, false); if (!H0) return null;
  // 다리 아래 촉수 일부가 종아리에 스킨돼 있어 무릎을 크게 굽히면 촉수 조각이 땅으로 튐 → 무릎·다리 동작을 절반으로 눌러 구움
  const tame = (p: RpPose): RpPose => ({ ...p, knee: F2_BASE.knee + (p.knee - F2_BASE.knee) * 0.45, lKn: p.lKn * 0.4, rKn: p.rKn * 0.4, legB: F2_BASE.legB + (p.legB - F2_BASE.legB) * 0.5 });
  const H = { clip: (name: string, dur: number, loop: boolean, at: (t: number) => { p: RpPose; spin?: number }) => H0.clip(name, dur, loop, (t) => { const r = at(t); return { ...r, p: tame(r.p) }; }) };
  const tr = (k: [number, Partial<RpPose>][]) => rpTrack(k, F2_BASE);
  // 걷기(1.9초): 육중하게 좌우로 기우뚱 — 팔은 앞으로 늘어져 흔들림
  const WK = 1.9;
  const walk = H.clip("Proc_Walk", WK, true, (t) => {
    const w = (t / WK) * Math.PI * 2, s = Math.sin(w), c = Math.cos(w);
    // 다리 아래로 촉수가 스킨돼 있어 보폭이 크면 촉수가 땅까지 휘청 → 짧은 보폭 + 큰 몸통 기우뚱으로 무게감
    return { p: { ...F2_BASE, lSw: s * 0.2, rSw: -s * 0.2, bob: -Math.abs(s) * 0.02,
      hipZ: s * 0.11, roll: -s * 0.1, twist: -s * 0.16, lX: -0.75 - s * 0.3, rX: -0.75 + s * 0.3, lE: 0.55 + Math.max(0, s) * 0.3, rE: 0.55 + Math.max(0, -s) * 0.3,
      head: -0.25 + Math.abs(c) * 0.05, headYaw: s * 0.1 } };
  });
  // 할퀴기(1.2초)
  const atk = tr([[0, {}],
    [0.4, { twist: -0.7, rZ: 0.4, rX: -1.7, rY: -0.6, rE: 1.0, lean: 0.3, head: -0.35 }],
    [0.6, { twist: 0.6, rZ: 0.9, rX: -0.9, rY: 0.8, rE: 0.2, lean: 0.6, drop: 0.03, lSw: 0.25, lKn: 0.25 }],
    [1.2, {}]]);
  const attack = H.clip("Proc_Attack", 1.2, false, (t) => ({ p: atk(t) }));
  // 슬램(1.45초): 양팔 들어 내리찍기
  const sl = tr([[0, {}],
    [0.5, { lean: -0.15, head: -0.6, rZ: -0.3, rX: -2.3, rE: 0.6, lZ: -0.3, lX: -2.3, lE: 0.6, bob: 0.03 }],
    [F2.slamHit, { lean: 0.85, head: 0.1, drop: 0.08, rZ: 0.6, rX: -1.3, rE: 0.1, lZ: 0.6, lX: -1.3, lE: 0.1, knee: 0.7 }],
    [1.05, { lean: 0.8, drop: 0.08, rZ: 0.6, rX: -1.25, lZ: 0.6, lX: -1.25, knee: 0.7 }],
    [1.45, {}]]);
  const slam = H.clip("Proc_Slam", 1.45, false, (t) => ({ p: sl(t) }));
  // 스킬1 포식 도약
  const L = F2.leap;
  const lp = tr([[0, {}],
    [L.leap[0], { lean: 0.8, drop: 0.12, knee: 0.9, head: -0.5, rZ: 1.3, rX: 0.3, lZ: 1.3, lX: 0.3 }],                 // 웅크림
    [L.leap[0] + 0.35, { lean: -0.1, bob: 0.05, knee: 0.1, legB: 0.3, head: -0.6, rZ: -0.4, rX: -2.2, rE: 0.4, lZ: -0.4, lX: -2.2, lE: 0.4 }], // 도약(팔 치켜듦)
    [L.hit, { lean: 0.9, drop: 0.1, knee: 0.8, head: 0.15, rZ: 0.5, rX: -1.3, rE: 0.1, lZ: 0.5, lX: -1.3, lE: 0.1 }],     // 착지 강타
    [2.2, { lean: 0.85, drop: 0.09, knee: 0.75, rZ: 0.5, rX: -1.25, lZ: 0.5, lX: -1.25 }],
    [L.dur, {}]]);
  const leap = H.clip("Proc_Skill_Leap", L.dur, false, (t) => ({ p: lp(t) }));
  // 스킬2 공허 브레스: 몸을 젖혀 들이마셨다가 머리를 앞으로 내밀고 좌우로 휩쓸며 토해냄
  const BR = F2.breath;
  const breath = H.clip("Proc_Skill_Breath", BR.dur, false, (t) => {
    const inhale = env(t, 0, 0.7, 0.75, BR.start), blow = env(t, BR.start - 0.15, BR.start, BR.end, BR.dur - 0.05);
    const yaw = blow > 0.01 ? f2BreathYaw(t) : 0;
    const p = rpMix(F2_BASE, { ...F2_BASE, lean: -0.1, head: -0.8, rZ: 0.6, rX: -0.3, rY: 0.6, lZ: 0.6, lX: -0.3, lY: -0.6, bob: 0.02 }, inhale);
    return { p: { ...rpMix(p, { ...F2_BASE, lean: 0.55, head: 0.15, rZ: 1.2, rX: -0.4, lZ: 1.2, lX: -0.4, knee: 0.5 }, blow), twist: yaw * blow * 0.55, headYaw: yaw * blow * 0.5 } };
  });
  // 스킬3 촉수 지옥: 양손을 땅에 박음
  const TN = F2.tentacle;
  const tn = tr([[0, {}],
    [0.55, { lean: 0.1, head: -0.6, rZ: -0.2, rX: -2.1, lZ: -0.2, lX: -2.1, bob: 0.02 }],
    [TN.hit, { lean: 1.0, drop: 0.12, head: 0.1, rZ: 0.8, rX: -1.4, rE: 0.05, lZ: 0.8, lX: -1.4, lE: 0.05, knee: 0.85 }],
    [2.1, { lean: 0.95, drop: 0.12, head: 0.0, rZ: 0.8, rX: -1.35, lZ: 0.8, lX: -1.35, knee: 0.85 }],
    [TN.dur, {}]]);
  const tentacle = H.clip("Proc_Skill_Tentacle", TN.dur, false, (t) => ({ p: tn(t) }));
  // 스킬4 별의 붕괴: 하늘을 향해 양팔을 벌리고 포효
  const ST = F2.stars;
  const raiseSky: Partial<RpPose> = { lean: -0.35, head: -0.9, rZ: -0.9, rX: -0.6, rE: 0.2, lZ: -0.9, lX: -0.6, lE: 0.2, bob: 0.03, legS: 0.25 };
  const stp = tr([[0, {}], [0.8, raiseSky], [ST.hit, { ...raiseSky, lean: -0.45, head: -1.0 }], [2.1, raiseSky], [ST.dur, {}]]);
  const stars = H.clip("Proc_Skill_Stars", ST.dur, false, (t) => ({ p: { ...stp(t), headYaw: Math.sin(t * 22) * 0.05 * env(t, 0.8, 1.0, 2.0, 2.3) } }));
  // 스킬5 중력 붕괴: 양팔을 크게 벌려 끌어당김(채널) → 두 팔을 모아 붕괴
  const GV = F2.gravity;
  const spread: Partial<RpPose> = { lean: 0.05, head: -0.35, rZ: 0.2, rX: -0.4, rY: -0.3, rE: 0.2, lZ: 0.2, lX: -0.4, lY: 0.3, lE: 0.2, legS: 0.3, knee: 0.5, drop: 0.04 };
  const gv = tr([[0, {}], [GV.hit, spread], [GV.hit + GV.chan - 0.3, { ...spread, rY: 0.0, lY: 0.0, rX: -0.9, lX: -0.9 }],
    [GV.hit + GV.chan, { lean: 0.6, head: 0.1, rZ: 0.9, rX: -1.5, rY: 0.7, rE: 0.4, lZ: 0.9, lX: -1.5, lY: -0.7, lE: 0.4, drop: 0.08, knee: 0.7 }],
    [GV.dur, {}]]);
  const gravity = H.clip("Proc_Skill_Gravity", GV.dur, false, (t) => ({ p: gv(t) }));
  // 스킬6 공허 구체: 박자마다 양손을 번갈아 앞으로 내지름
  const OB = F2.orbs;
  const push = (r: boolean): Partial<RpPose> => r ? { twist: 0.4, rZ: 0.3, rX: -1.5, rY: 0.1, rE: 0.0, lean: 0.5 } : { twist: -0.4, lZ: 0.3, lX: -1.5, lY: -0.1, lE: 0.0, lean: 0.5 };
  const ob = tr([[0, {}], [OB.shots[0] - 0.25, { twist: -0.4, rE: 1.2, rX: -0.6, lean: 0.3 }], [OB.shots[0], push(true)],
    [OB.shots[1] - 0.2, { twist: 0.4, lE: 1.2, lX: -0.6, lean: 0.3 }], [OB.shots[1], push(false)],
    [OB.shots[2] - 0.2, { twist: -0.4, rE: 1.2, rX: -0.6, lean: 0.3 }], [OB.shots[2], push(true)], [OB.dur, {}]]);
  const orbs = H.clip("Proc_Skill_Orbs", OB.dur, false, (t) => ({ p: ob(t) }));
  // 스킬7 종말의 포효
  const RO = F2.roar;
  const roarP: Partial<RpPose> = { lean: -0.3, head: -0.75, rZ: 0.3, rX: -0.6, rY: -0.5, rE: 0.5, lZ: 0.3, lX: -0.6, lY: 0.5, lE: 0.5, legS: 0.3, knee: 0.55, drop: 0.05 };
  const ro = tr([[0, {}], [0.6, { lean: 0.8, head: 0.2, rZ: 1.2, lZ: 1.2, rX: -0.2, lX: -0.2, drop: 0.08, knee: 0.7 }], [RO.hit, roarP], [2.4, roarP], [RO.dur, {}]]);
  const roar = H.clip("Proc_Skill_Roar", RO.dur, false, (t) => ({ p: { ...ro(t), headYaw: Math.sin(t * 26) * 0.06 * env(t, RO.hit, RO.hit + 0.1, 2.3, 2.5) } }));
  return { walk, attack, slam, skills: [leap, breath, tentacle, stars, gravity, orbs, roar] };
}

/** 절차적 클립을 쓰는 보스 템플릿 id → 빌더 (root = 정규화(키 1)된 템플릿 루트, 레스트 포즈 상태) */
export function buildBossProcClips(id: string, root: THREE.Object3D, emb: THREE.AnimationClip[] = []): BossProcClips | null {
  if (id === "boss_scorpion") return scorpionClips(root, emb[0] ?? null);
  if (id === "reaper") return reaperClips(root);
  if (id === "boss_final1") return final1Clips(root);
  if (id === "boss_final2") return final2Clips(root);
  if (id === "boss_dragon") return dragonClips(root);
  if (id === "boss_zombieking") return zombieKingClips(root);
  return null;
}
