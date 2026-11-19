// Mixamo FBX 캐릭터 모델 로더 + 애니메이션 상태머신 (클라이언트 전용).
// public/models/<charId>/model.fbx (With Skin) + run/attack/jump/idle/death.fbx (Without Skin)
// 파일이 없으면 null을 돌려주고, 호출부는 기존 도형 모델로 폴백한다.
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildBossProcClips, BOSS_PROFILES, cutClip as cutBossClip, type ClipSpec } from "./bossAnim";

export interface LoadedCharModel {
  group: THREE.Group;
  update(dt: number): void;           // 매 프레임 믹서 갱신
  setLocomotion(moving: boolean): void; // 정지/이동 → idle/run
  setAirborne(air: boolean): void;      // 공중 → jump
  triggerAttack(): void;                // 공격 모션 1회
  triggerSkill(): void;                 // 스킬 시전 모션 1회(전용 클립이 없으면 공격 모션)
  dispose(): void;
}

// 캐릭터별 클립 보정 — AI 생성(Tripo) 클립은 앞뒤에 긴 대기 구간이 붙어 있어 실제 동작 구간만 잘라 쓴다.
// from/to = 원본 클립 내 구간(초), speed = 재생 배속. (public/models/<id>/model.glb 내장 클립 기준)
interface ClipCut { from: number; to: number; speed: number; }
const CLIP_TUNE: Record<string, { attack?: ClipCut; skill?: ClipCut }> = {
  // 원펀맨(신규 모델): "strong one punch" 는 0.9~2.3초만 실제 펀치, 서술형 클립(자세를 낮췄다 내지르는 동작)은 0.45~2.3초
  onepunch: { attack: { from: 0.9, to: 2.3, speed: 1.7 }, skill: { from: 0.45, to: 2.3, speed: 1.5 } },
};
function cutClip(clip: THREE.AnimationClip | null, cut?: ClipCut): THREE.AnimationClip | null {
  if (!clip || !cut) return clip;
  const fps = 30;
  return THREE.AnimationUtils.subclip(clip, `${clip.name}_cut`, Math.round(cut.from * fps), Math.round(cut.to * fps), fps);
}

// 파일 존재 확인(HEAD) — 결과를 세션 동안 캐시해 재시작·챕터 이동 때 같은 404/200 왕복을 반복하지 않는다.
const existsCache = new Map<string, Promise<boolean>>();
function exists(url: string): Promise<boolean> {
  let p = existsCache.get(url);
  if (!p) {
    p = fetch(url, { method: "HEAD" }).then((r) => r.ok, () => false);
    existsCache.set(url, p);
  }
  return p;
}

// 공용 GLTFLoader(meshopt 디코더 포함) — 호출마다 새 로더를 만들지 않는다.
let sharedGltf: GLTFLoader | null = null;
function gltfLoader(): GLTFLoader {
  if (!sharedGltf) { sharedGltf = new GLTFLoader(); sharedGltf.setMeshoptDecoder(MeshoptDecoder); }
  return sharedGltf;
}

// 비동기 로드 결과 메모이즈 — 같은 키는 한 번만 내려받고 파싱한다(재시작/챕터 이동 시 즉시 재사용).
// 실패(null/예외)는 캐시하지 않아 다음 호출에서 다시 시도한다.
function memo<T>(cache: Map<string, Promise<T | null>>, key: string, load: () => Promise<T | null>): Promise<T | null> {
  const hit = cache.get(key);
  if (hit) return hit;
  const p = load().then((v) => { if (v == null) cache.delete(key); return v; }, (e) => { cache.delete(key); throw e; });
  cache.set(key, p);
  return p;
}

interface Slot { obj: THREE.Object3D; animations: THREE.AnimationClip[]; }

// 루트 모션 제거 — 엉덩이(Hips) 위치 트랙을 지워 캐릭터가 전후/좌우로 쏠리지 않게(제자리 고정)
function stripRootMotion(clip: THREE.AnimationClip | null): THREE.AnimationClip | null {
  if (!clip) return clip;
  clip.tracks = clip.tracks.filter((t) => !(/\.position$/.test(t.name) && /hips/i.test(t.name)));
  return clip;
}

// 슬롯 하나를 GLB 우선, 없으면 FBX로 로드 (둘 다 없으면 null)
async function loadSlot(fbx: FBXLoader, gltf: GLTFLoader, base: string, name: string): Promise<Slot | null> {
  const glbUrl = `${base}/${name}.glb`;
  if (await exists(glbUrl)) {
    try { const g = await new Promise<GLTF>((res, rej) => gltf.load(glbUrl, res, undefined, rej)); return { obj: g.scene, animations: g.animations ?? [] }; }
    catch (e) { console.warn(`[char-model] ${name}.glb 로드 실패:`, e); }
  }
  const fbxUrl = `${base}/${name}.fbx`;
  if (await exists(fbxUrl)) {
    try { const o = await new Promise<THREE.Group>((res, rej) => fbx.load(fbxUrl, (x) => res(x as unknown as THREE.Group), undefined, rej)); return { obj: o, animations: o.animations ?? [] }; }
    catch (e) { console.warn(`[char-model] ${name}.fbx 로드 실패:`, e); }
  }
  return null;
}

// ----- 군인 소총 (손 본에 부착) -----
// 위치/회전이 안 맞으면 아래 3개 상수만 조절하면 됨 (손 본 로컬 기준)
// 값은 dev 튜너(__rifle.suggest)로 왼손(포어그립) 위치에 맞춰 보정함 — 양손으로 가슴 앞에 소총을 든 자세
const RIFLE_SCALE = 1.15;
const RIFLE_POS: [number, number, number] = [0.0, 0.07, -0.084];        // 월드 단위 오프셋(그립이 오른손에 오도록)
const RIFLE_ROT: [number, number, number] = [-1.20, 0.078, 0.053];      // 라디안(총열이 전방-포어그립 방향)

function buildRifle(): THREE.Group {
  const g = new THREE.Group(); g.name = "rifle";
  const metal = new THREE.MeshStandardMaterial({ color: 0x23272d, metalness: 0.6, roughness: 0.42 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14171b, metalness: 0.4, roughness: 0.6 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  add(new THREE.BoxGeometry(0.07, 0.1, 0.5), metal, 0, 0, 0.1);                   // 몸통
  const barrel = add(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 10), metal, 0, 0.02, 0.46); barrel.rotation.x = Math.PI / 2; // 총열
  const mag = add(new THREE.BoxGeometry(0.05, 0.18, 0.08), dark, 0, -0.13, 0.06); mag.rotation.x = -0.18; // 탄창
  add(new THREE.BoxGeometry(0.055, 0.085, 0.22), dark, 0, -0.01, -0.22);          // 개머리판
  const grip = add(new THREE.BoxGeometry(0.05, 0.13, 0.055), dark, 0, -0.09, -0.03); grip.rotation.x = 0.35; // 손잡이
  add(new THREE.BoxGeometry(0.02, 0.045, 0.04), metal, 0, 0.08, 0.2);             // 조준기
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; (m.material as THREE.Material).userData.outlineParameters = { visible: false }; } });
  return g; // 총열 +Z 방향, 길이 ~0.85
}

// 본 찾기 — GLTFLoader가 이름의 콜론(:)을 지우는 등 변형해도 매칭되게 정규화 비교
function findBone(root: THREE.Object3D, suffix: string): THREE.Object3D | null {
  const want = suffix.toLowerCase();
  let found: THREE.Object3D | null = null;
  root.traverse((o) => { if (!found && o.name.replace(/[^a-zA-Z]/g, "").toLowerCase().endsWith(want)) found = o; });
  return found;
}

type Vec3 = readonly [number, number, number];

// 소총 롤 보정 — RIFLE_ROT는 총열 방향만 맞춘 값(setFromUnitVectors는 롤을 무시)이라 총이 옆으로 누워
// 탄창/손잡이가 아래가 아닌 옆을 향했다. 실제 대기 포즈에서 총열 축을 기준으로 돌려 총의 +Y(탄창 반대)가
// 월드 위쪽을 향하게 맞추고, 그립점이 손에 그대로 오도록 위치를 다시 계산한다.
function alignRifleUp(rifle: THREE.Object3D) {
  rifle.updateWorldMatrix(true, false);
  const wq = new THREE.Quaternion(); rifle.getWorldQuaternion(wq);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(wq);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(wq);
  const want = new THREE.Vector3(0, 1, 0).addScaledVector(fwd, -fwd.y); // 월드 위를 총열에 수직인 평면에 투영
  if (want.lengthSq() < 1e-4) return; // 총열이 수직이면 보정 불가
  want.normalize();
  const ang = Math.atan2(new THREE.Vector3().crossVectors(up, want).dot(fwd), up.dot(want));
  rifle.rotateZ(ang); // 로컬 Z(총열) 축 회전 = 월드 fwd 축 회전
  // 그립점이 손 본 원점에 오도록: position = −(q · grip · scale)
  const g = new THREE.Vector3(...RIFLE_GRIP).multiply(rifle.scale).applyQuaternion(rifle.quaternion);
  rifle.position.copy(g.negate());
}

function attachRifle(root: THREE.Object3D): THREE.Object3D | null {
  const hand = findBone(root, "righthand") ?? findBone(root, "lefthand");
  if (!hand) { console.warn("[char-model] 군인 손 본을 찾지 못해 소총 미부착"); return null; }
  root.updateWorldMatrix(true, true);
  const ws = new THREE.Vector3(); hand.getWorldScale(ws);
  const inv = 1 / (ws.x || 1); // 본 월드 스케일 보정 → 월드 단위로 맞춤
  const rifle = buildRifle();
  const apply = (pos: Vec3, rot: Vec3, scale: number) => {
    rifle.scale.setScalar(inv * scale);
    rifle.position.set(pos[0] * inv, pos[1] * inv, pos[2] * inv);
    rifle.rotation.set(rot[0], rot[1], rot[2]);
  };
  apply(RIFLE_POS, RIFLE_ROT, RIFLE_SCALE);
  hand.add(rifle);
  if (process.env.NODE_ENV !== "production") installRifleTuner(apply, root, hand, inv);
  return rifle;
}

// 소총 로컬에서 오른손이 쥐는 그립점 (buildRifle 손잡이 위치 기준)
const RIFLE_GRIP: Vec3 = [0, -0.09, -0.03];

// ----- 개발용 소총 위치 실시간 튜너 (dev 전용, 프로덕션 빌드엔 안 들어감) -----
// 브라우저 콘솔/자동화에서:
//   __rifle.set([x,y,z], [rx,ry,rz], scale)  → 재컴파일 없이 즉시 반영 + 현재값 로그
//   __rifle.suggest()  → 왼손 본 위치로부터 총열 방향·그립 위치를 계산해 자동 적용
//   __rifle.log()      → 복붙용 RIFLE_* 라인 출력
// 값이 맞으면 그 라인을 위 RIFLE_POS/ROT/SCALE 상수에 그대로 적는다.
function installRifleTuner(apply: (pos: Vec3, rot: Vec3, scale: number) => void, root: THREE.Object3D, hand: THREE.Object3D, inv: number) {
  if (typeof window === "undefined") return;
  const st: { pos: [number, number, number]; rot: [number, number, number]; scale: number } = {
    pos: [...RIFLE_POS], rot: [...RIFLE_ROT], scale: RIFLE_SCALE,
  };
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const api = {
    set(pos?: [number, number, number] | null, rot?: [number, number, number] | null, scale?: number | null) {
      if (pos) st.pos = pos;
      if (rot) st.rot = rot;
      if (scale != null) st.scale = scale;
      apply(st.pos, st.rot, st.scale);
      return api.log();
    },
    // 왼손 본을 포어그립 목표로 삼아: 총열(+Z)이 오른손→왼손 방향을 향하게 회전,
    // 그립점이 오른손(= 소총 부모 원점)에 오도록 위치를 역산.
    suggest(scale = st.scale) {
      root.updateWorldMatrix(true, true);
      const left = findBone(root, "lefthand");
      if (!left) { console.warn("[rifle] 왼손 본 없음"); return api.log(); }
      // 왼손 위치를 오른손 로컬로 변환 → RIFLE_POS 단위(월드 스케일)로 환산
      const lw = new THREE.Vector3(); left.getWorldPosition(lw);
      const lLocal = hand.worldToLocal(lw.clone());           // 손 로컬 단위
      const dir = lLocal.clone().multiplyScalar(inv).normalize(); // 방향(스케일 무관)
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      // 그립점을 회전·스케일 적용 후 원점에 맞추는 위치 역산 (RIFLE_POS 단위)
      const grip = new THREE.Vector3(RIFLE_GRIP[0], RIFLE_GRIP[1], RIFLE_GRIP[2]).multiplyScalar(scale).applyQuaternion(q);
      const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
      st.rot = [e.x, e.y, e.z];
      st.pos = [-grip.x, -grip.y, -grip.z];
      st.scale = scale;
      apply(st.pos, st.rot, st.scale);
      console.log(`[rifle] foregrip 목표(왼손) 로컬=${JSON.stringify([r3(dir.x), r3(dir.y), r3(dir.z)])}`);
      return api.log();
    },
    // 캐릭터 루트 전방(+약간 아래)을 향해 총열을 겨누도록 회전/위치 역산.
    // fwdSign: 모델 전방이 -Z이면 -1. downDeg: 총구를 아래로 기울이는 각(도).
    aimForward(downDeg = 10, scale = st.scale, fwdSign = 1) {
      root.updateWorldMatrix(true, true);
      const rootQ = new THREE.Quaternion(); root.getWorldQuaternion(rootQ);
      const handQ = new THREE.Quaternion(); hand.getWorldQuaternion(handQ);
      const handRel = rootQ.clone().invert().multiply(handQ); // 루트 기준 손 회전
      const d = (Math.PI / 180) * downDeg;
      const fwdRoot = new THREE.Vector3(0, -Math.sin(d), fwdSign * Math.cos(d)).normalize();
      const dir = fwdRoot.clone().applyQuaternion(handRel.clone().invert()); // 손 로컬로 변환
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      const grip = new THREE.Vector3(RIFLE_GRIP[0], RIFLE_GRIP[1], RIFLE_GRIP[2]).multiplyScalar(scale).applyQuaternion(q);
      const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
      st.rot = [e.x, e.y, e.z];
      st.pos = [-grip.x, -grip.y, -grip.z];
      st.scale = scale;
      apply(st.pos, st.rot, st.scale);
      return api.log();
    },
    log() {
      console.log(`[rifle] RIFLE_POS=[${st.pos.map(r3).join(", ")}]  RIFLE_ROT=[${st.rot.map(r3).join(", ")}]  RIFLE_SCALE=${r3(st.scale)}`);
      return { ...st };
    },
  };
  (window as unknown as { __rifle: typeof api }).__rifle = api;
}

// 현재 '포즈된'(스키닝 적용된) 발바닥이 지면(y=0)에 정확히 닿도록 root.y 를 미세 보정.
// 정규화는 바인드 포즈(T/A 포즈) 기준이라, 실제 대기(idle) 포즈에선 발이 살짝 뜨거나 묻힐 수 있음 → 보정으로 자연스럽게 접지.
function groundPosedToFloor(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  let found = false;
  root.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if ((sm as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh && sm.geometry) {
      try {
        sm.computeBoundingBox(); // 현재 본 포즈(스키닝) 기준 바운딩 — three r151+ 지원
        if (sm.boundingBox) { tmp.copy(sm.boundingBox).applyMatrix4(sm.matrixWorld); box.union(tmp); found = true; }
      } catch { /* 무시 */ }
    } else {
      const m = o as THREE.Mesh;
      if ((m as unknown as { isMesh?: boolean }).isMesh && m.geometry) {
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        if (m.geometry.boundingBox) { tmp.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld); box.union(tmp); found = true; }
      }
    }
  });
  // 안전장치: 비정상적으로 큰 보정은 무시(모델 손상 방지). 발바닥을 y=0 로.
  if (found && isFinite(box.min.y) && Math.abs(box.min.y) < 0.6) root.position.y -= box.min.y;
}

export async function loadCharacterModel(charId: string, targetHeight = 2.3): Promise<LoadedCharModel | null> {
  if (typeof window === "undefined" || !charId) return null;
  const base = `/models/${encodeURIComponent(charId)}`;
  const fbxL = new FBXLoader();
  const gltfL = gltfLoader(); // meshopt 압축 GLB 대비(비압축이면 무해)

  const modelSlot = await loadSlot(fbxL, gltfL, base, "model");
  if (!modelSlot) return null; // 모델 없음 → 도형 폴백
  const root = modelSlot.obj as THREE.Group;

  const slotClip = async (name: string): Promise<THREE.AnimationClip | null> => {
    const s = await loadSlot(fbxL, gltfL, base, name);
    return s?.animations?.[0] ?? null;
  };
  // model.glb 에 여러 모션이 내장된 경우(Tripo/Meshy 등 한 파일 다중 클립)엔 이름으로 매핑한다.
  // 분리 파일(run.glb/attack.glb/…)이 있으면 항상 그쪽을 우선 → 기존 Mixamo 캐릭터와 100% 호환.
  const emb = modelSlot.animations ?? [];
  const multi = emb.length > 1;
  const byName = (re: RegExp) => emb.find((c) => re.test(c.name)) ?? null;
  const [runFile, attackFile, jumpFile, idleFile, deathClip] = await Promise.all([
    slotClip("run"), slotClip("attack"), slotClip("jump"), slotClip("idle"), slotClip("death"),
  ]);
  // 이동/대기/점프/사망 성격의 클립 판별 — 나머지(=액션)를 공격 후보로 쓰기 위함
  const isLoco = (c: THREE.AnimationClip) => /run|walk|걷기|jog|jump|점프|idle|wait|대기|death|die|사망/i.test(c.name);
  const runClip = runFile ?? (multi ? (byName(/run/i) ?? byName(/walk|걷기/i)) : null);
  const jumpClip = jumpFile ?? (multi ? byName(/jump|점프/i) : null);
  const attackEmb = multi ? byName(/beam|fire|fir|deploy|attack|cast|shoot|spell|slash|punch|kick|smash|slam|staff|cane|strike|combo|magic|공격|발사/i) : null;
  // 공격: 분리 attack.glb > 내장 공격류 클립 > 이동/대기/점프가 아닌 '나머지' 액션 클립(Tripo 서술형 이름 대응) > 단일내장 폴백
  const attackLeftover = multi ? (emb.find((c) => !isLoco(c)) ?? null) : null;
  const attackSrc = attackFile ?? attackEmb ?? attackLeftover ?? (idleFile && !multi ? emb[0] : null) ?? null;
  // 스킬 시전: 공격으로 쓰이지 않은 또 다른 액션 클립(있을 때만). 없으면 triggerSkill 은 공격 모션으로 대체.
  const skillSrc = multi ? (emb.find((c) => !isLoco(c) && c !== attackSrc) ?? null) : null;
  const tune = CLIP_TUNE[charId];
  const attackClip = cutClip(attackSrc, tune?.attack);
  const skillClip = cutClip(skillSrc, tune?.skill);
  // 대기: 전용 idle.glb > 내장 idle/wait 클립 > (단일 내장이면) 그 클립
  let idleClip: THREE.AnimationClip | null = idleFile ?? (multi ? (byName(/idle/i) ?? byName(/wait|대기/i)) : emb[0]) ?? null;
  // 전용 idle이 없으면 '중립' 모션(걷기/달리기)을 복제해 0프레임에 정지 → 서 있을 때 공격 포즈가 아닌 자연스러운 기립 자세.
  // (공격/점프 클립은 서 있는 포즈로 부적합하므로 최후의 수단으로만 사용)
  let idleFrozen = false;
  if (!idleClip) {
    const neutral = (multi ? (byName(/walk|걷기/i) ?? byName(/run|jog/i)) : null) ?? runClip ?? attackClip;
    if (neutral) { idleClip = neutral.clone(); idleFrozen = true; }
  }
  // 모든 클립에서 루트 모션(엉덩이 이동) 제거 → 공격/이동 시 캐릭터가 튀지 않게
  for (const c of [idleClip, runClip, attackClip, skillClip, jumpClip, deathClip]) stripRootMotion(c);

  // ----- 정규화: 크기 → 목표 키, 발바닥 y=0, x/z 중심 -----
  let box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3(); box.getSize(size);
  const s = size.y > 0.0001 ? targetHeight / size.y : 1;
  root.scale.setScalar(s);
  box = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3(); box.getCenter(center);
  root.position.x -= center.x; root.position.z -= center.z; root.position.y -= box.min.y;

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) if (mat) (mat as THREE.Material).userData.outlineParameters = { visible: false }; // 사실적 모델엔 툰 외곽선 제외
  });

  const rifle = charId === "skiskel" ? attachRifle(root) : null; // 군인: 오른손에 소총

  // ----- 애니메이션 상태머신 -----
  const mixer = new THREE.AnimationMixer(root);
  const makeAction = (clip: THREE.AnimationClip | null, loop: boolean) => {
    if (!clip) return null;
    const a = mixer.clipAction(clip);
    if (!loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    return a;
  };
  const idle = makeAction(idleClip, true);
  if (idle && idleFrozen) idle.setEffectiveTimeScale(0); // 정지된 대기 포즈
  const run = makeAction(runClip, true);
  const attack = makeAction(attackClip, true);  // 반복(loop) — 계속 때려도 끊기지 않게
  const skill = makeAction(skillClip, false);   // 스킬 시전(1회 재생 후 마지막 포즈 유지 → 곧 다른 상태로 전환)
  const jump = makeAction(jumpClip, false);
  makeAction(deathClip, false); // (게임오버 연출용 — 추후 연결)
  // 액션별 재생 배속(CLIP_TUNE) — 지정이 없으면 1배속
  const speed = new Map<THREE.AnimationAction, number>();
  if (attack && tune?.attack) speed.set(attack, tune.attack.speed);
  if (skill && tune?.skill) speed.set(skill, tune.skill.speed);
  const skillDur = skill && skillClip ? skillClip.duration / (speed.get(skill) ?? 1) : 0;

  let current: THREE.AnimationAction | null = idle ?? run ?? null;
  current?.play();
  // 대기 포즈를 한 번 적용한 뒤, 그 '실제 포즈'의 발바닥을 지면에 정확히 맞춤 → 뜨거나 묻히지 않고 자연스럽게 접지.
  mixer.update(0);
  if (rifle) alignRifleUp(rifle); // 대기 포즈 기준으로 소총 롤(탄창 아래) 보정
  groundPosedToFloor(root);
  let moving = false, airborne = false, attackHold = 0, skillHold = 0;

  const crossfade = (to: THREE.AnimationAction | null, dur = 0.35) => {
    if (!to || to === current) return;
    if (current) current.fadeOut(dur);
    to.reset().setEffectiveWeight(1).fadeIn(dur).play();
    to.setEffectiveTimeScale(to === idle && idleFrozen ? 0 : (speed.get(to) ?? 1)); // 정지 Idle은 0프레임 유지
    current = to;
  };
  // 매 프레임 원하는 상태: 스킬 시전 > 점프 > 공격(이동 중에도 보이게) > 이동(걷기) > 대기
  const desired = (): THREE.AnimationAction | null => {
    if (skillHold > 0 && skill) return skill;
    if (airborne && jump) return jump;
    if (attackHold > 0 && attack) return attack;
    if (moving && run) return run;
    return idle ?? run ?? null;
  };

  const group = new THREE.Group(); group.add(root);
  return {
    group,
    update: (dt) => { if (attackHold > 0) attackHold -= dt; if (skillHold > 0) skillHold -= dt; mixer.update(dt); crossfade(desired(), skillHold > 0 ? 0.12 : 0.35); },
    setLocomotion: (mv) => { moving = mv; },
    setAirborne: (air) => { airborne = air; },
    triggerAttack: () => { attackHold = 1.0; }, // 공격 들어올 때마다 갱신 → 연속 공격이면 계속 반복
    triggerSkill: () => {
      if (!skill) { attackHold = 1.0; return; }
      skillHold = skillDur;
      if (current === skill) skill.reset().setEffectiveTimeScale(speed.get(skill) ?? 1).play(); // 연속 시전 → 처음부터 다시
    },
    dispose: () => { mixer.stopAllAction(); mixer.uncacheRoot(root); },
  };
}

// ----- 적(몬스터) 모델 템플릿 -----
// public/models/enemies/<id>/model.glb(+ idle/run/attack) 을 로드해 "유닛 키(1.0)"로 정규화.
// 엔진이 SkeletonUtils.clone 으로 인스턴스를 복제해 사용한다.
export interface EnemyTemplate {
  root: THREE.Group; // 유닛 키(1.0), 발 y=0, x/z 중심
  clips: { idle: THREE.AnimationClip | null; run: THREE.AnimationClip | null; attack: THREE.AnimationClip | null };
  anims: THREE.AnimationClip[]; // model.glb 내장 전체 클립(루트모션 제거) — 보스 스킬 등 이름으로 선택
  /** 보스 프로필(bossAnim BOSS_PROFILES)로 잘라 만든 상태별 클립 */
  boss?: { walk: THREE.AnimationClip | null; run: THREE.AnimationClip | null; attack: THREE.AnimationClip | null; slam: THREE.AnimationClip | null; slamHit: number; skills: (THREE.AnimationClip | null)[]; walkSpeed: number; runSpeed: number };
}

// 보스용 루트 모션 처리 — 엉덩이의 수평(x/z) 이동만 첫 키로 고정하고 세로(y)는 유지.
// (웅크리기·점프·무릎 꿇기 높이가 살아 있어야 슬램/도약 스킬이 땅에 붙어 보인다)
function flattenRootMotion(clip: THREE.AnimationClip): THREE.AnimationClip {
  for (const t of clip.tracks) {
    if (!(/\.position$/.test(t.name) && /hips/i.test(t.name))) continue;
    const v = t.values; const x0 = v[0], z0 = v[2];
    for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; }
  }
  return clip;
}

// 환경 프롭(나무/바위/풀 등) GLB 로드 — 유닛 키(1.0)로 정규화한 템플릿 반환(복제해서 배치)
// 템플릿은 세션 동안 캐시(호출부는 항상 clone 해서 쓰므로 공유 안전).
const envModelCache = new Map<string, Promise<THREE.Group | null>>();
export function loadEnvModel(name: string): Promise<THREE.Group | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  return memo(envModelCache, name, () => loadEnvModelImpl(name));
}
async function loadEnvModelImpl(name: string): Promise<THREE.Group | null> {
  const url = `/models/env/${encodeURIComponent(name)}.glb`;
  if (!(await exists(url))) return null;
  const gltfL = gltfLoader(); // meshopt(EXT_meshopt_compression) 압축 GLB 디코드 — three 내장 디코더(외부 파일 불필요)
  const gltf = await new Promise<GLTF>((res, rej) => gltfL.load(url, res, undefined, rej)).catch(() => null);
  if (!gltf) return null;
  const root = gltf.scene;
  let box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3(); box.getSize(size);
  const s = size.y > 0.0001 ? 1 / size.y : 1;
  root.scale.setScalar(s);
  box = new THREE.Box3().setFromObject(root);
  const c = new THREE.Vector3(); box.getCenter(c);
  root.position.set(-c.x, -box.min.y, -c.z);
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  const wrap = new THREE.Group(); wrap.add(root);
  return wrap;
}

// 스테이지 지형 GLB 로드 — 월드 좌표(+Y up)가 이미 구워져 있어 정규화 없이 그대로 반환.
// (Blender 생성물: engine3d terrainHeight 거시형태 + 디테일/버텍스컬러 + 바위)
export async function loadTerrainModel(name: string): Promise<THREE.Group | null> {
  if (typeof window === "undefined" || !name) return null;
  const url = `/models/env/terrain/${encodeURIComponent(name)}.glb`;
  if (!(await exists(url))) return null;
  const gltfL = gltfLoader();
  const gltf = await new Promise<GLTF>((res, rej) => gltfL.load(url, res, undefined, rej)).catch(() => null);
  if (!gltf) return null;
  const root = gltf.scene;
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return root;
}

// 인스턴싱용 원본 지오메트리(정규화 X, GLB 원좌표). 잔디 카펫 등 대량 배치(InstancedMesh)용.
// 지오메트리는 세션 동안 캐시(호출부는 읽기 전용으로 사용하거나 clone 후 가공).
const instanceTplCache = new Map<string, Promise<{ geometry: THREE.BufferGeometry } | null>>();
export function loadInstanceTemplate(name: string): Promise<{ geometry: THREE.BufferGeometry } | null> {
  if (typeof window === "undefined" || !name) return Promise.resolve(null);
  return memo(instanceTplCache, name, () => loadInstanceTemplateImpl(name));
}
async function loadInstanceTemplateImpl(name: string): Promise<{ geometry: THREE.BufferGeometry } | null> {
  const url = `/models/env/${encodeURIComponent(name)}.glb`;
  if (!(await exists(url))) return null;
  const gltfL = gltfLoader();
  const gltf = await new Promise<GLTF>((res, rej) => gltfL.load(url, res, undefined, rej)).catch(() => null);
  if (!gltf) return null;
  let geo: THREE.BufferGeometry | null = null;
  gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !geo) geo = (m.geometry as THREE.BufferGeometry).clone(); });
  return geo ? { geometry: geo } : null;
}

// 멀티메시 로우폴리 GLB(나무/바위/꽃/버섯 등)를 InstancedMesh용 단일 지오메트리로 병합.
// - 각 서브메시의 머티리얼 색을 버텍스 컬러로 베이크(버텍스 컬러가 이미 있으면 머티리얼 색을 곱함) → 단일 vertexColors 머티리얼로 렌더 가능.
// - 월드 변환 적용 후 position/normal/color 만 남겨 병합(속성 불일치 방지).
// - 바닥(minY)·수평 중심을 원점에 맞추고 높이를 1단위로 정규화 → 호출부에서 scale=원하는 월드 높이로 배치.
const mergedTplCache = new Map<string, Promise<{ geometry: THREE.BufferGeometry } | null>>();
export function loadMergedTemplate(name: string): Promise<{ geometry: THREE.BufferGeometry } | null> {
  if (typeof window === "undefined" || !name) return Promise.resolve(null);
  return memo(mergedTplCache, name, () => loadMergedTemplateImpl(name));
}
async function loadMergedTemplateImpl(name: string): Promise<{ geometry: THREE.BufferGeometry } | null> {
  const url = `/models/env/${encodeURIComponent(name)}.glb`;
  if (!(await exists(url))) return null;
  const gltfL = gltfLoader();
  const gltf = await new Promise<GLTF>((res, rej) => gltfL.load(url, res, undefined, rej)).catch(() => null);
  if (!gltf) return null;
  const parts: THREE.BufferGeometry[] = [];
  gltf.scene.updateWorldMatrix(true, true);
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    const src = m.geometry as THREE.BufferGeometry;
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const pos = g.getAttribute("position");
    const nrm = g.getAttribute("normal");
    const n = pos.count;
    const srcCol = g.getAttribute("color");
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial | undefined;
    const mc = mat && (mat as THREE.MeshStandardMaterial).color ? (mat as THREE.MeshStandardMaterial).color : new THREE.Color(0xffffff);
    const colors = new Float32Array(n * 3);
    if (srcCol) {
      for (let i = 0; i < n; i++) { colors[i * 3] = srcCol.getX(i) * mc.r; colors[i * 3 + 1] = srcCol.getY(i) * mc.g; colors[i * 3 + 2] = srcCol.getZ(i) * mc.b; }
    } else {
      for (let i = 0; i < n; i++) { colors[i * 3] = mc.r; colors[i * 3 + 1] = mc.g; colors[i * 3 + 2] = mc.b; }
    }
    const clean = new THREE.BufferGeometry();
    clean.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3).copy(pos as THREE.BufferAttribute));
    clean.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nrm.count * 3), 3).copy(nrm as THREE.BufferAttribute));
    clean.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    clean.applyMatrix4(m.matrixWorld); // 월드 변환(위치/스케일/회전) 반영
    parts.push(clean);
  });
  if (!parts.length) return null;
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (!merged) return null;
  // 정규화: 수평 중심·바닥을 원점으로, 높이 1단위
  merged.computeBoundingBox();
  const bb = merged.boundingBox!;
  const size = new THREE.Vector3(); bb.getSize(size);
  const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  merged.translate(-cx, -bb.min.y, -cz);
  const h = size.y > 1e-4 ? size.y : 1;
  merged.scale(1 / h, 1 / h, 1 / h);
  merged.computeBoundingSphere();
  return { geometry: merged };
}

// 몬스터별 무기 프롭 부착 스펙(손 본 로컬 기준). 값은 /mondev 스크린샷으로 튜닝.
// 무기 GLB는 본체와 동일한 미터 스케일이므로 scale≈1이면 정규화(uniform)가 함께 적용돼 비율이 맞는다.
interface AttachSpec { file: string; bone: string; pos: [number, number, number]; rot: [number, number, number]; scale: number; }
const ENEMY_ATTACH: Record<string, AttachSpec[]> = {
  knight: [
    { file: "weapon_sword",  bone: "righthand", pos: [0, 0.03, 0], rot: [0, 0, -Math.PI / 2], scale: 1.0 },
    { file: "weapon_shield", bone: "lefthand",  pos: [0, 0.03, 0], rot: [0, 0, -Math.PI / 2], scale: 1.0 },
  ],
  boss_cleopatra: [
    { file: "weapon_staff", bone: "righthand", pos: [0, 0.03, 0], rot: [0, 0, -Math.PI / 2], scale: 1.0 },
  ],
  boss_mummy: [
    { file: "weapon_spear", bone: "righthand", pos: [0, 0.03, 0], rot: [0, 0, -Math.PI / 2], scale: 1.0 },
  ],
  boss_joker: [
    { file: "weapon_cane", bone: "righthand", pos: [0, 0.03, 0], rot: [0, 0, -Math.PI / 2], scale: 1.0 },
  ],
};

// 본체 GLB에 "손 본 100% 스킨"으로 같이 들어있는 무기(예: reaper 낫)를 다시 쥐여주는 스펙.
// 원본은 자루가 손가락 방향(=팔 연장선)으로 박혀 있어 주먹이 자루를 쥐지 않고 팔에서 막대가 뻗어 나온 꼴.
// → 스킨 메시를 손 본 로컬 정적 메시로 굽고, 자루의 grip 지점을 손바닥(palm)으로 옮긴 뒤 rot(손 본 로컬, XYZ 오일러)로 재배치.
// 단위는 손 본 로컬(Mixamo cm). rot은 idle에서 날이 머리 위·정면, attack에서 위로 들었다 앞쪽 아래로 베도록 탐색·튜닝한 값.
interface RegripSpec { bone: string; grip: Vec3; palm: Vec3; rot: Vec3; scale: number; }
const ENEMY_REGRIP: Record<string, RegripSpec> = {
  // (reaper 는 rigScythe 로 대체 — 낫 방향을 애니 클립이 직접 제어)
};

// 사신 낫 리그: 손에 100% 스킨된 낫 메시를 정적 메시로 굽고, 오른손 아래 "scythePivot"에 붙인다.
// 피벗은 바인드 포즈에서 월드(=모델 공간) 회전이 단위행렬이고 위치는 그립(손 위치를 자루 축에 투영한 점).
// → 피벗 로컬 좌표계 = 바인드 모델 좌표계: 자루(손잡이→머리) = +X, 날 방향 = −Z.
//   bossAnim 의 사신 클립이 매 프레임 피벗 회전을 계산해 "자루·날 방향"을 모델 공간에서 정확히 지정한다.
export const SCYTHE_SCALE = 0.85;
function rigScythe(root: THREE.Object3D) {
  const hand = findBone(root, "righthand") as THREE.Bone | null;
  if (!hand) return;
  root.updateMatrixWorld(true);
  let target: THREE.SkinnedMesh | null = null;
  root.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (target || !sm.isSkinnedMesh) return;
    const bi = sm.skeleton.bones.indexOf(hand); if (bi < 0) return;
    const si = sm.geometry.getAttribute("skinIndex"), sw = sm.geometry.getAttribute("skinWeight");
    for (let i = 0; i < si.count; i += 37) if (si.getX(i) !== bi || sw.getX(i) < 0.99) return;
    target = sm;
  });
  if (!target) return;
  const sm = target as THREE.SkinnedMesh;
  sm.skeleton.update();
  // 바인드 포즈 월드(템플릿 루트 공간) 정점
  const src = sm.geometry; const pos = src.getAttribute("position"); const n = pos.count;
  const world = new Float32Array(n * 3); const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { sm.getVertexPosition(i, v); v.applyMatrix4(sm.matrixWorld); world[i * 3] = v.x; world[i * 3 + 1] = v.y; world[i * 3 + 2] = v.z; }
  // 자루 축 = 모델 X. 그립 = 손 월드 위치의 x, 자루 중심선의 y/z(손잡이 쪽 구간 평균)
  const hw = hand.getWorldPosition(new THREE.Vector3());
  let sy = 0, sz = 0, cnt = 0;
  for (let i = 0; i < n; i++) { const x = world[i * 3]; if (Math.abs(x - hw.x) < 0.08) { sy += world[i * 3 + 1]; sz += world[i * 3 + 2]; cnt++; } }
  const grip = new THREE.Vector3(hw.x, cnt ? sy / cnt : hw.y, cnt ? sz / cnt : hw.z);
  const g = src.clone(); g.deleteAttribute("skinIndex"); g.deleteAttribute("skinWeight");
  const p2 = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < n; i++) p2.setXYZ(i, (world[i * 3] - grip.x) * SCYTHE_SCALE, (world[i * 3 + 1] - grip.y) * SCYTHE_SCALE, (world[i * 3 + 2] - grip.z) * SCYTHE_SCALE);
  p2.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingBox(); g.computeBoundingSphere();
  // 날 끝(가장 −Z 인 점)·자루 머리(가장 +X) — 궤적 이펙트용
  let tip = new THREE.Vector3(0, 0, 1e9), head = new THREE.Vector3(-1e9, 0, 0);
  for (let i = 0; i < n; i++) { const x = p2.getX(i), y = p2.getY(i), z = p2.getZ(i); if (z < tip.z) tip = new THREE.Vector3(x, y, z); if (x > head.x) head = new THREE.Vector3(x, y, z); }
  const mesh = new THREE.Mesh(g, sm.material); mesh.name = "scytheMesh"; mesh.castShadow = true; mesh.frustumCulled = false;
  // 피벗: 월드 = T(grip) (회전·스케일 없음, 템플릿 루트 공간) → 손 로컬로 환산
  const pivot = new THREE.Object3D(); pivot.name = "scythePivot";
  new THREE.Matrix4().copy(hand.matrixWorld).invert().multiply(new THREE.Matrix4().makeTranslation(grip.x, grip.y, grip.z)).decompose(pivot.position, pivot.quaternion, pivot.scale);
  pivot.userData.tip = tip.toArray(); pivot.userData.head = head.toArray();
  pivot.add(mesh); hand.add(pivot);
  sm.removeFromParent();
}

function regripSkinnedProps(root: THREE.Object3D, id: string) {
  const spec = ENEMY_REGRIP[id];
  if (!spec) return;
  const hand = findBone(root, spec.bone) as THREE.Bone | null;
  if (!hand || !(hand as THREE.Bone).isBone) return;
  root.updateMatrixWorld(true);
  const targets: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh) return;
    const bi = sm.skeleton.bones.indexOf(hand);
    if (bi < 0) return;
    const si = sm.geometry.getAttribute("skinIndex"), sw = sm.geometry.getAttribute("skinWeight");
    if (!si || !sw) return;
    for (let i = 0; i < si.count; i++) if (si.getX(i) !== bi || sw.getX(i) < 0.99) return; // 손 본에 100% 묶인 메시만(=무기)
    targets.push(sm);
  });
  const fix = new THREE.Matrix4()
    .makeTranslation(spec.palm[0], spec.palm[1], spec.palm[2])
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(spec.rot[0], spec.rot[1], spec.rot[2])))
    .multiply(new THREE.Matrix4().makeScale(spec.scale, spec.scale, spec.scale))
    .multiply(new THREE.Matrix4().makeTranslation(-spec.grip[0], -spec.grip[1], -spec.grip[2]));
  for (const sm of targets) {
    const bi = sm.skeleton.bones.indexOf(hand);
    // 바인드 공간 → 손 본 로컬: three 스키닝(bindMatrixInverse·boneWorld·boneInverse·bindMatrix)을 손 본 기준으로 풀어 씀
    const toHand = new THREE.Matrix4().copy(hand.matrixWorld).invert()
      .multiply(sm.matrixWorld).multiply(sm.bindMatrixInverse)
      .multiply(hand.matrixWorld).multiply(sm.skeleton.boneInverses[bi]).multiply(sm.bindMatrix);
    const g = sm.geometry.clone();
    g.deleteAttribute("skinIndex"); g.deleteAttribute("skinWeight");
    g.applyMatrix4(toHand).applyMatrix4(fix);
    const mesh = new THREE.Mesh(g, sm.material);
    mesh.name = `${sm.name}_held`; mesh.castShadow = true; mesh.frustumCulled = false;
    hand.add(mesh);
    sm.removeFromParent();
  }
}

// 대검 등 독립 무기 GLB를 "weaponPivot"(손 자식)에 부착 — 피벗 로컬 = 바인드 모델 좌표계 회전(단위),
// 무기 로컬: 손잡이 중심이 원점, 칼끝 방향 = +X, 칼날 폭 방향 = −Z (bossAnim 의 scytheQuat 규약과 동일).
// 원본 검: +Y 로 뻗음(y=0 칼끝 … 가드 y≈0.76 … 손잡이 … 폼멜 y≈0.98), 폭은 X.
async function attachAimWeapon(root: THREE.Object3D, url: string, gltf: GLTFLoader, o: { grip: number; length: number }) {
  const hand = findBone(root, "righthand"); if (!hand) return;
  if (!(await exists(url))) { console.warn(`[enemy-model] ${url} 없음`); return; }
  const g = await new Promise<GLTF>((res, rej) => gltf.load(url, res, undefined, rej)).catch(() => null); if (!g) return;
  g.scene.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(g.scene); const L = bb.max.y - bb.min.y || 1;
  const gripY = bb.min.y + L * o.grip, s = o.length / L;
  // 무기 → 피벗 로컬: 평행이동(−그립) → 축 교환(−Y→+X, +X→−Z, Z→ −Y·…) → 스케일
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)); // 열: 원본 X,Y,Z 가 가는 곳
  const xf = new THREE.Matrix4().makeScale(s, s, s).multiply(basis).multiply(new THREE.Matrix4().makeTranslation(-(bb.min.x + bb.max.x) / 2, -gripY, -(bb.min.z + bb.max.z) / 2));
  const holder = new THREE.Group(); holder.name = "weaponMesh";
  g.scene.traverse((c) => { const m = c as THREE.Mesh; if (!m.isMesh) return; const geo = m.geometry.clone().applyMatrix4(m.matrixWorld).applyMatrix4(xf); const mesh = new THREE.Mesh(geo, m.material); mesh.castShadow = true; mesh.frustumCulled = false; holder.add(mesh); });
  root.updateMatrixWorld(true);
  const hw = hand.getWorldPosition(new THREE.Vector3());
  const pivot = new THREE.Object3D(); pivot.name = "weaponPivot";
  new THREE.Matrix4().copy(hand.matrixWorld).invert().multiply(new THREE.Matrix4().makeTranslation(hw.x, hw.y, hw.z)).decompose(pivot.position, pivot.quaternion, pivot.scale);
  pivot.userData.tip = [(gripY - bb.min.y) * s, 0, 0]; // 칼끝 = 그립에서 +X 로 (gripY − minY)·s
  pivot.add(holder); hand.add(pivot);
}

// 설정된 몬스터의 무기 프롭 GLB를 손 본에 부착(정규화·중심 조정 끝난 root에 대해 호출).
async function attachEnemyProps(root: THREE.Object3D, base: string, id: string, gltf: GLTFLoader, outline: boolean) {
  const specs = ENEMY_ATTACH[id];
  if (!specs) return;
  root.updateWorldMatrix(true, true);
  for (const spec of specs) {
    // bone="root" → 리그 없는 정적 모델: 정규화된 inner에 고정 부착
    const bone = spec.bone === "root" ? (root.children[0] ?? root) : findBone(root, spec.bone);
    if (!bone) { console.warn(`[enemy-model] ${id}: '${spec.bone}' 본 없음 → ${spec.file} 미부착`); continue; }
    const url = `${base}/${spec.file}.glb`;
    if (!(await exists(url))) { console.warn(`[enemy-model] ${id}: ${url} 없음`); continue; }
    const g = await new Promise<GLTF>((res, rej) => gltf.load(url, res, undefined, rej)).catch(() => null);
    if (!g) continue;
    const prop = g.scene;
    prop.scale.setScalar(spec.scale);
    prop.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    prop.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
    prop.traverse((o) => {
      const me = o as THREE.Mesh;
      if (!me.isMesh) return;
      me.castShadow = true; me.frustumCulled = false;
      if (!outline) { const mats = Array.isArray(me.material) ? me.material : [me.material]; for (const mt of mats) if (mt) (mt as THREE.Material).userData.outlineParameters = { visible: false }; }
    });
    // 피벗으로 감싸 엔진이 상황별로 무기 자세를 바꿀 수 있게 함(걷기: 세워 들기 / 전투: 원래 그립).
    // userData.axis = 피벗 로컬에서 "손 → 무기 끝" 방향(무기의 가장 긴 축 중 손에서 먼 쪽).
    const pivot = new THREE.Group(); pivot.name = "propPivot"; pivot.add(prop);
    pivot.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(prop); const sz = new THREE.Vector3(); bb.getSize(sz);
    const ax = sz.x >= sz.y && sz.x >= sz.z ? "x" : sz.y >= sz.z ? "y" : "z";
    const far = Math.abs(bb.max[ax]) >= Math.abs(bb.min[ax]) ? 1 : -1;
    pivot.userData.axis = [ax === "x" ? far : 0, ax === "y" ? far : 0, ax === "z" ? far : 0]; // 배열(복제 시 userData가 JSON 복사되므로)
    bone.add(pivot);
  }
}

// outline=true: 스타일라이즈드(버텍스컬러) 몬스터는 툰 외곽선 유지(절차적 적과 룩 일치).
// outline=false(기본): 사실적 Mixamo 모델(고블린 등)은 외곽선 제외.
// 템플릿은 세션 동안 캐시 — 엔진은 SkeletonUtils.clone 으로만 사용(원본 불변)하므로 재시작/챕터 이동 때 즉시 재사용.
const enemyTplCache = new Map<string, Promise<EnemyTemplate | null>>();
export function loadEnemyTemplate(id: string, outline = false): Promise<EnemyTemplate | null> {
  if (typeof window === "undefined" || !id) return Promise.resolve(null);
  return memo(enemyTplCache, `${id}|${outline ? 1 : 0}`, () => loadEnemyTemplateImpl(id, outline));
}
async function loadEnemyTemplateImpl(id: string, outline: boolean): Promise<EnemyTemplate | null> {
  const base = `/models/enemies/${encodeURIComponent(id)}`;
  const fbxL = new FBXLoader();
  const gltfL = gltfLoader();
  const m = await loadSlot(fbxL, gltfL, base, "model");
  if (!m) return null;
  const clipOf = async (n: string) => (await loadSlot(fbxL, gltfL, base, n))?.animations?.[0] ?? null;
  const [idleF, runF, attackF] = await Promise.all([clipOf("idle"), clipOf("run"), clipOf("attack")]);

  // 클립 결정: model.glb에 클립이 여러 개(Meshy=한 파일 다중 클립)면 이름으로 매핑,
  // 아니면 기존 방식(내장 1개=idle, run/attack은 별도 파일) 그대로.
  const emb = m.animations ?? [];
  const byName = (re: RegExp) => emb.find((c) => re.test(c.name)) ?? null;
  let idle: THREE.AnimationClip | null, run: THREE.AnimationClip | null, attack: THREE.AnimationClip | null;
  if (emb.length > 1) {
    run = runF ?? byName(/run/i) ?? byName(/walk/i);
    attack = attackF ?? byName(/slash|attack|combo|judg|kick|punch|bite|swing|strike|cast|spell|smash|slam|cane|staff|scythe/i);
    const walkEmb = byName(/walk/i);
    idle = idleF ?? byName(/idle/i) ?? (walkEmb && walkEmb !== run ? walkEmb : null);
  } else {
    run = runF; attack = attackF; idle = idleF ?? m.animations[0] ?? null;
  }

  const inner = m.obj as THREE.Group;
  let box = new THREE.Box3().setFromObject(inner);
  const size = new THREE.Vector3(); box.getSize(size);
  const s = size.y > 0.0001 ? 1 / size.y : 1;
  inner.scale.setScalar(s);
  box = new THREE.Box3().setFromObject(inner);
  const c = new THREE.Vector3(); box.getCenter(c);
  inner.position.set(-c.x, -box.min.y, -c.z);
  inner.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh) return;
    me.castShadow = true; me.frustumCulled = false;
    if (!outline) {
      const mats = Array.isArray(me.material) ? me.material : [me.material];
      for (const mt of mats) if (mt) (mt as THREE.Material).userData.outlineParameters = { visible: false };
    }
  });
  const root = new THREE.Group(); root.add(inner);
  // 절차적 본 애니(삼두룡/좀비왕): GLB 클립이 정지 포즈라 걷기/공격/스킬 클립을 코드로 구워 교체.
  // 레스트 포즈 상태에서 만들어야 하므로 소품 부착/믹서 적용 전에 호출.
  if (id === "reaper") rigScythe(root); // 낫을 피벗으로 분리(절차적 클립이 피벗 방향 제어)
  if (id === "boss_final1") await attachAimWeapon(root, `${base}/weapon_sword.glb`, gltfL, { grip: 0.86, length: 0.72 }); // 대검(몸 키의 72%)
  const proc = buildBossProcClips(id, root, emb);
  regripSkinnedProps(root, id);
  await attachEnemyProps(root, base, id, gltfL, outline);
  const prof = BOSS_PROFILES[id];
  if (prof) {
    // 보스: 프로필대로 상태별 클립을 잘라 구성(원본은 세로 루트모션 유지)
    for (const c of emb) flattenRootMotion(c);
    const pool = [...(proc ? [proc.walk, proc.attack, ...(proc.slam ? [proc.slam] : []), ...proc.skills] : []), ...emb];
    const pick = (s?: ClipSpec) => { if (!s) return null; const c = pool.find((x) => s.re.test(x.name)); return c ? cutBossClip(c, s) : null; };
    const boss = { walk: pick(prof.walk), run: pick(prof.run), attack: pick(prof.attack), slam: pick(prof.slam), slamHit: prof.slamHit ?? 0.5, skills: prof.skills.map(pick), walkSpeed: prof.walkSpeed, runSpeed: prof.runSpeed ?? prof.walkSpeed * 3 };
    return { root, clips: { idle: idle ?? null, run: boss.walk, attack: boss.attack }, anims: [...(proc?.skills ?? []), ...emb], boss };
  }
  for (const c of emb) stripRootMotion(c); // 전체 내장 클립도 루트모션 제거(스킬용)
  if (proc) return { root, clips: { idle: stripRootMotion(idle), run: proc.walk, attack: proc.attack }, anims: [...proc.skills, ...emb] };
  return { root, clips: { idle: stripRootMotion(idle), run: stripRootMotion(run), attack: stripRootMotion(attack) }, anims: emb };
}
