// 리그 없는 정적 몬스터 GLB(악마 imp · 늑대 wolf)에 코드로 뼈대를 세우고 걷기/공격 클립을 굽는다.
// 1) 메시 꼭짓점을 분석해 다리 기둥·머리·꼬리·무기 위치를 자동 탐지
// 2) 그 위치에 뼈를 만들고 꼭짓점마다 부드러운 가중치(경계는 smoothstep 블렌딩)를 입혀 SkinnedMesh 로 교체
// 3) 걷기(루프)·공격(1회) 클립을 키프레임으로 생성
// 입력 root: loadEnemyTemplate 의 정규화된 템플릿(키 1.0, 발 y=0, x/z 중심, 정면 +Z).
import * as THREE from "three";
import type { BossProcClips } from "./bossAnim";

const FPS = 30;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

type Bake = { geo: THREE.BufferGeometry; pos: Float32Array; n: number; mesh: THREE.Mesh };
/** 템플릿 안의 단일 메시를 템플릿 루트 공간(float)으로 굽는다 — 양자화(Int16) 속성도 실수로 풀어 둔다 */
function bakeMesh(root: THREE.Object3D): Bake | null {
  let mesh: THREE.Mesh | null = null;
  root.traverse((o) => { const m = o as THREE.Mesh; if (!mesh && m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh) mesh = m; });
  if (!mesh) return null;
  const m = mesh as THREE.Mesh;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const mat = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
  const nmat = new THREE.Matrix3().getNormalMatrix(mat);
  const src = m.geometry as THREE.BufferGeometry;
  const P = src.getAttribute("position"), N = src.getAttribute("normal"), UV = src.getAttribute("uv");
  const n = P.count, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(mat); pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    if (N) { v.fromBufferAttribute(N, i).applyMatrix3(nmat).normalize(); nor[i * 3] = v.x; nor[i * 3 + 1] = v.y; nor[i * 3 + 2] = v.z; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  if (N) geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); else geo.computeVertexNormals();
  if (UV) { const uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = UV.getX(i); uv[i * 2 + 1] = UV.getY(i); } geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); }
  if (src.index) geo.setIndex(Array.from(src.index.array as ArrayLike<number>));
  return { geo, pos, n, mesh: m };
}

/** 1차원 값들을 간격(gap)이 큰 곳에서 끊어 군집화 — 반환: [시작값, 끝값, 개수, 평균] 목록 */
function clusters1D(vals: number[], gap: number): { lo: number; hi: number; n: number; mean: number }[] {
  const s = [...vals].sort((a, b) => a - b); const out: { lo: number; hi: number; n: number; mean: number }[] = [];
  let lo = s[0], sum = s[0], cnt = 1;
  for (let i = 1; i < s.length; i++) {
    if (s[i] - s[i - 1] > gap) { out.push({ lo, hi: s[i - 1], n: cnt, mean: sum / cnt }); lo = s[i]; sum = 0; cnt = 0; }
    sum += s[i]; cnt++;
  }
  out.push({ lo, hi: s[s.length - 1], n: cnt, mean: sum / cnt });
  return out;
}

type BoneDef = { name: string; parent: string | null; at: [number, number, number] }; // at = 루트 공간 위치(바인드 포즈)
/** 뼈 계층 생성 + 꼭짓점 가중치(최대 4개) 적용 → SkinnedMesh 로 교체 */
function skin(root: THREE.Object3D, bake: Bake, defs: BoneDef[], weightsOf: (x: number, y: number, z: number) => Record<string, number>) {
  const bones: Record<string, THREE.Bone> = {}; const list: THREE.Bone[] = [];
  for (const d of defs) {
    const b = new THREE.Bone(); b.name = d.name; bones[d.name] = b; list.push(b);
    const p = d.parent ? defs.find((x) => x.name === d.parent)!.at : [0, 0, 0];
    b.position.set(d.at[0] - p[0], d.at[1] - p[1], d.at[2] - p[2]);
    if (d.parent) bones[d.parent].add(b);
  }
  const idx = new Uint16Array(bake.n * 4), wgt = new Float32Array(bake.n * 4);
  const bi = Object.fromEntries(defs.map((d, i) => [d.name, i]));
  for (let i = 0; i < bake.n; i++) {
    const w = weightsOf(bake.pos[i * 3], bake.pos[i * 3 + 1], bake.pos[i * 3 + 2]);
    const top = Object.entries(w).filter(([, v]) => v > 1e-3).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, [, v]) => a + v, 0) || 1;
    top.forEach(([k, v], j) => { idx[i * 4 + j] = bi[k]; wgt[i * 4 + j] = v / sum; });
    if (!top.length) { idx[i * 4] = 0; wgt[i * 4] = 1; }
  }
  bake.geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(idx, 4));
  bake.geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(wgt, 4));
  const sm = new THREE.SkinnedMesh(bake.geo, bake.mesh.material);
  sm.name = `${bake.mesh.name || "creature"}_skinned`; sm.castShadow = true; sm.frustumCulled = false;
  sm.add(list[0]);
  root.add(sm);
  sm.updateMatrixWorld(true);
  sm.bind(new THREE.Skeleton(list));
  bake.mesh.removeFromParent();
  return bones;
}

/** 키프레임 클립 생성 — f(t)가 뼈별 {회전 오일러(XYZ), 위치 오프셋}을 돌려준다 */
type Pose = Record<string, { r?: [number, number, number]; p?: [number, number, number] }>;
function bakeClip(name: string, dur: number, bones: Record<string, THREE.Bone>, f: (t: number) => Pose): THREE.AnimationClip {
  const n = Math.round(dur * FPS) + 1, times = Array.from({ length: n }, (_, i) => (i / (n - 1)) * dur);
  const poses = times.map((t) => f(t));
  const names = new Set<string>(); poses.forEach((p) => Object.keys(p).forEach((k) => names.add(k)));
  const tracks: THREE.KeyframeTrack[] = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const k of names) {
    const b = bones[k]; if (!b) continue;
    const qv: number[] = [], pv: number[] = []; let hasP = false;
    for (const p of poses) {
      const r = p[k]?.r ?? [0, 0, 0]; q.setFromEuler(e.set(r[0], r[1], r[2], "XYZ")); qv.push(q.x, q.y, q.z, q.w);
      const o = p[k]?.p; if (o) hasP = true; pv.push(b.position.x + (o?.[0] ?? 0), b.position.y + (o?.[1] ?? 0), b.position.z + (o?.[2] ?? 0));
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, qv));
    if (hasP) tracks.push(new THREE.VectorKeyframeTrack(`${b.name}.position`, times, pv));
  }
  return new THREE.AnimationClip(name, dur, tracks);
}

// ═══════════════════════════════ 늑대(4족) ═══════════════════════════════
function rigWolf(root: THREE.Object3D): BossProcClips | null {
  const bake = bakeMesh(root); if (!bake) return null;
  const { pos, n } = bake;
  let zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < n; i++) { zMin = Math.min(zMin, pos[i * 3 + 2]); zMax = Math.max(zMax, pos[i * 3 + 2]); }
  const L = zMax - zMin;
  // 다리 기둥: 바닥 띠(y<0.2) 꼭짓점을 z로 앞/뒤, x로 좌/우 군집화
  const band: number[] = []; for (let i = 0; i < n; i++) if (pos[i * 3 + 1] < 0.2) band.push(i);
  if (band.length < 40) return null;
  const zc = clusters1D(band.map((i) => pos[i * 3 + 2]), L * 0.06).sort((a, b) => b.n - a.n).slice(0, 2).sort((a, b) => b.mean - a.mean); // [앞, 뒤]
  if (zc.length < 2) return null;
  const legs: { key: string; x: number; z: number; r: number; top: number; front: boolean }[] = [];
  for (const [gi, g] of zc.entries()) {
    const ids = band.filter((i) => pos[i * 3 + 2] >= g.lo - 1e-6 && pos[i * 3 + 2] <= g.hi + 1e-6);
    const cx = ids.reduce((a, i) => a + pos[i * 3], 0) / ids.length;
    for (const side of [1, -1]) {
      const s = ids.filter((i) => Math.sign(pos[i * 3] - cx || 1) === side); if (!s.length) return null;
      const x = s.reduce((a, i) => a + pos[i * 3], 0) / s.length, z = s.reduce((a, i) => a + pos[i * 3 + 2], 0) / s.length;
      const d = s.map((i) => Math.hypot(pos[i * 3] - x, pos[i * 3 + 2] - z)).sort((a, b) => a - b);
      const front = gi === 0;
      legs.push({ key: `${front ? "F" : "B"}${side > 0 ? "L" : "R"}`, x, z, r: d[Math.floor(d.length * 0.9)] * 1.2 + 0.01, top: front ? 0.46 : 0.5, front });
    }
  }
  // 다리는 비스듬히 서 있어 발바닥 위치만으로는 위쪽 다리를 놓친다 → 높이 0.04 간격으로 각 다리 중심을 따라 올라가며 추적.
  // 같은 높이에서 꼭짓점은 가장 가까운 다리 중심에 배정하고, 중심 이동은 한 칸에 0.03 이내로 제한(몸통 쪽으로 끌려가지 않게).
  const STEP = 0.04;
  const trace = legs.map((g) => ({ cur: [g.x, g.z] as [number, number], pts: [] as { y: number; x: number; z: number; r: number }[] }));
  for (let y0 = 0; y0 < 0.5; y0 += STEP) {
    const bucket: number[][] = legs.map(() => []);
    for (let i = 0; i < n; i++) {
      const y = pos[i * 3 + 1]; if (y < y0 || y >= y0 + STEP) continue;
      let bi = -1, bd = Infinity;
      trace.forEach((t, k) => { const d = Math.hypot(pos[i * 3] - t.cur[0], pos[i * 3 + 2] - t.cur[1]); if (d < bd) { bd = d; bi = k; } });
      if (bi >= 0 && bd < legs[bi].r * 1.6) bucket[bi].push(i);
    }
    trace.forEach((t, k) => {
      const ids = bucket[k];
      if (ids.length >= 6 && y0 < legs[k].top) {
        const cx = ids.reduce((a, i) => a + pos[i * 3], 0) / ids.length, cz = ids.reduce((a, i) => a + pos[i * 3 + 2], 0) / ids.length;
        const dx = cx - t.cur[0], dz = cz - t.cur[1], dl = Math.hypot(dx, dz), lim = 0.03;
        if (dl > lim) { t.cur = [t.cur[0] + (dx / dl) * lim, t.cur[1] + (dz / dl) * lim]; } else t.cur = [cx, cz];
        const ds = ids.map((i) => Math.hypot(pos[i * 3] - t.cur[0], pos[i * 3 + 2] - t.cur[1])).sort((a, b) => a - b);
        t.pts.push({ y: y0 + STEP / 2, x: t.cur[0], z: t.cur[1], r: Math.max(legs[k].r * 0.8, ds[Math.floor(ds.length * 0.9)] * 1.2 + 0.01) });
      } else t.pts.push({ y: y0 + STEP / 2, x: t.cur[0], z: t.cur[1], r: legs[k].r });
    });
  }
  /** 높이 y 에서 다리 k 의 중심·반경(구간 선형 보간) */
  const legAt = (k: number, y: number) => {
    const p = trace[k].pts; const f = Math.min(p.length - 1.001, Math.max(0, (y - p[0].y) / STEP)); const i = Math.floor(f), u = f - i;
    const a = p[i], b = p[i + 1] ?? a; return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, r: a.r + (b.r - a.r) * u };
  };
  const neckZ = zMax - L * 0.24, tailZ = zMin + L * 0.17;
  // 뼈 위치도 추적한 중심선 기준(무릎 = y 0.24, 어깨/엉덩이 = 다리 상단)
  legs.forEach((g, k) => { const top = legAt(k, g.top - 0.04); g.x = top.x; g.z = top.z; });
  const kneeOf = (k: number) => legAt(k, 0.24);
  const defs: BoneDef[] = [
    { name: "wolf_root", parent: null, at: [0, 0, 0] },
    { name: "wolf_body", parent: "wolf_root", at: [0, 0.62, 0] },
    { name: "wolf_head", parent: "wolf_body", at: [0, 0.68, neckZ] },
    { name: "wolf_tail", parent: "wolf_body", at: [0, 0.66, tailZ] },
  ];
  legs.forEach((g, k) => {
    const kn = kneeOf(k);
    defs.push({ name: `wolf_${g.key}u`, parent: "wolf_body", at: [g.x, g.top, g.z] });
    defs.push({ name: `wolf_${g.key}l`, parent: `wolf_${g.key}u`, at: [kn.x, 0.24, kn.z] });
  });
  const bones = skin(root, bake, defs, (x, y, z) => {
    const w: Record<string, number> = {};
    // 다리: 가까운 다리 기둥 안 + 몸통 아래쪽 → 엉덩이/어깨 부근에서 몸통과 블렌딩
    let best: (typeof legs)[0] | null = null, bd = Infinity, br = 0;
    legs.forEach((g, k) => { const c = legAt(k, y); const d = Math.hypot(x - c.x, z - c.z); if (d < bd) { bd = d; best = g; br = c.r; } });
    let leg = 0;
    if (best && bd < br) {
      const gb = best as (typeof legs)[0];
      leg = (1 - ss(gb.top - 0.12, gb.top, y)) * (1 - ss(br * 0.75, br, bd)); // 몸통(가슴·배)이 다리에 끌려 늘어나지 않게 블렌딩을 아래로
      const lower = 1 - ss(0.2, 0.3, y);
      w[`wolf_${gb.key}l`] = leg * lower; w[`wolf_${gb.key}u`] = leg * (1 - lower);
    }
    const rest = 1 - leg;
    const head = ss(neckZ - L * 0.06, neckZ + L * 0.04, z) * ss(0.42, 0.5, y);
    const tail = (1 - ss(tailZ - L * 0.02, tailZ + L * 0.06, z)) * ss(0.38, 0.5, y);
    w.wolf_head = rest * head; w.wolf_tail = rest * tail * (1 - head);
    w.wolf_body = rest * (1 - head) * (1 - tail);
    return w;
  });
  // 속보(trot): 대각선 다리 쌍이 같은 위상(FL+BR / FR+BL). 한 주기 0.5초(빠른 이동속도에 맞춤)
  const T = 0.5;
  const walk = bakeClip("wolf_walk", T, bones, (t) => {
    const ph = (t / T) * Math.PI * 2, p: Pose = {};
    for (const g of legs) {
      const off = (g.key === "FL" || g.key === "BR") ? 0 : Math.PI;
      const s = Math.sin(ph + off), c = Math.cos(ph + off);
      const swing = -s * (g.front ? 0.55 : 0.5);              // 음수 = 앞으로 내딛음
      const lift = Math.max(0, c);                              // 앞으로 옮기는 반주기에 무릎을 접는다
      p[`wolf_${g.key}u`] = { r: [swing, 0, 0] };
      p[`wolf_${g.key}l`] = { r: [(g.front ? 0.7 : -0.6) * lift, 0, 0] };
    }
    p.wolf_body = { r: [Math.sin(ph * 2) * 0.03, Math.sin(ph) * 0.03, 0], p: [0, Math.abs(Math.sin(ph)) * 0.025 - 0.012, 0] };
    p.wolf_head = { r: [-Math.sin(ph * 2 + 0.6) * 0.06, -Math.sin(ph) * 0.04, 0] };
    p.wolf_tail = { r: [0.12 + Math.sin(ph * 2) * 0.05, Math.sin(ph) * 0.35, 0] };
    return p;
  });
  // 공격: 웅크림 → 앞으로 덮치며 물기 → 복귀 (0.6초)
  const A = 0.6;
  const attack = bakeClip("wolf_attack", A, bones, (t) => {
    const k = t / A, crouch = ss(0, 0.3, k) * (1 - ss(0.3, 0.45, k)), lunge = ss(0.3, 0.45, k) * (1 - ss(0.6, 1, k));
    const p: Pose = {};
    for (const g of legs) {
      p[`wolf_${g.key}u`] = { r: [g.front ? -0.45 * lunge + 0.2 * crouch : 0.3 * lunge - 0.2 * crouch, 0, 0] };
      p[`wolf_${g.key}l`] = { r: [(g.front ? 0.4 : -0.5) * crouch, 0, 0] };
    }
    p.wolf_body = { r: [0.12 * crouch - 0.1 * lunge, 0, 0], p: [0, -0.06 * crouch + 0.04 * lunge, 0.12 * lunge] };
    p.wolf_head = { r: [0.25 * crouch - 0.45 * lunge * Math.sin(k * Math.PI * 3), 0, 0] }; // 덮칠 때 턱을 두 번 들썩
    p.wolf_tail = { r: [0.3 * lunge, Math.sin(k * Math.PI * 4) * 0.3, 0] };
    return p;
  });
  return { walk, attack, skills: [] };
}

// ═══════════════════════════════ 악마(2족, 꼬마 체형 + 삼지창) ═══════════════════════════════
function rigImp(root: THREE.Object3D): BossProcClips | null {
  const bake = bakeMesh(root); if (!bake) return null;
  const { pos, n } = bake;
  // 메시가 한 덩어리(몸·삼지창·꼬리가 붙어 있음)라 창만 떼어 움직이면 찢어진다 → 창은 손에 쥔 채 몸과 함께 움직인다.
  // 발: 발바닥 띠(y<0.05)를 x로 군집화(창 자루 끝은 y≈0.06 부터라 이 띠에 안 걸린다)
  const band: number[] = []; for (let i = 0; i < n; i++) if (pos[i * 3 + 1] < 0.05) band.push(i);
  const feet = clusters1D(band.map((i) => pos[i * 3]), 0.02).sort((a, b) => b.n - a.n).slice(0, 2).sort((a, b) => a.mean - b.mean);
  if (feet.length < 2) return null;
  const bodyX = (feet[0].mean + feet[1].mean) / 2, hipY = 0.17;
  const footZ = (c: { lo: number; hi: number }) => { const ids = band.filter((i) => pos[i * 3] >= c.lo - 1e-6 && pos[i * 3] <= c.hi + 1e-6); return ids.reduce((a, i) => a + pos[i * 3 + 2], 0) / Math.max(1, ids.length); };
  const legs = feet.map((c, k) => ({ key: k === 0 ? "R" : "L", x: (c.lo + c.hi) / 2, z: footZ(c), half: (c.hi - c.lo) / 2 + 0.02 }));
  let zMin = Infinity; for (let i = 0; i < n; i++) zMin = Math.min(zMin, pos[i * 3 + 2]);
  const defs: BoneDef[] = [
    { name: "imp_root", parent: null, at: [0, 0, 0] },
    { name: "imp_body", parent: "imp_root", at: [bodyX, hipY, 0] },
    { name: "imp_head", parent: "imp_body", at: [bodyX, 0.46, 0] },
    { name: "imp_tail", parent: "imp_body", at: [bodyX - 0.12, 0.2, zMin + 0.1] },
    ...legs.map((g) => ({ name: `imp_leg${g.key}`, parent: "imp_root", at: [g.x, hipY, g.z] as [number, number, number] })),
  ];
  const bones = skin(root, bake, defs, (x, y, z) => {
    const w: Record<string, number> = {};
    // 다리: 엉덩이 아래 + 발 기둥 안(창 자루 끝은 기둥 밖이라 몸통에 남는다)
    let leg = 0, key = "";
    for (const g of legs) { const d = Math.abs(x - g.x); const v = (1 - ss(hipY - 0.05, hipY + 0.03, y)) * (1 - ss(g.half * 0.85, g.half * 1.15, d)); if (v > leg) { leg = v; key = g.key; } }
    if (key) w[`imp_leg${key}`] = leg;
    const rest = 1 - leg;
    // 꼬리: 몸 뒤쪽 + 왼쪽 아래(앞모습 기준 화면 왼쪽으로 늘어진 꼬리)
    const tail = (1 - ss(zMin + 0.07, zMin + 0.12, z)) * (1 - ss(bodyX - 0.16, bodyX - 0.1, x)) * (1 - ss(0.32, 0.4, y)) * ss(0.03, 0.06, y);
    // 머리: 위쪽(창을 든 쪽 바깥은 제외 — 창 자루가 머리와 같이 꺾이지 않게)
    const head = ss(0.42, 0.52, y) * (1 - ss(bodyX + 0.13, bodyX + 0.17, x));
    w.imp_tail = rest * tail; w.imp_head = rest * head * (1 - tail);
    w.imp_body = rest * (1 - head) * (1 - tail);
    return w;
  });
  // 종종걸음: 짧은 다리를 빠르게, 몸은 좌우로 뒤뚱(롤) + 통통 튐. 한 주기 0.42초
  const T = 0.42;
  const walk = bakeClip("imp_walk", T, bones, (t) => {
    const ph = (t / T) * Math.PI * 2, s = Math.sin(ph), p: Pose = {};
    p.imp_legL = { r: [-s * 0.55, 0, 0], p: [0, Math.max(0, -Math.cos(ph)) * 0.015, 0] };
    p.imp_legR = { r: [s * 0.55, 0, 0], p: [0, Math.max(0, Math.cos(ph)) * 0.015, 0] };
    p.imp_body = { r: [0.05, s * 0.07, s * 0.08], p: [0, Math.abs(Math.cos(ph)) * 0.025, 0] };
    p.imp_head = { r: [Math.sin(ph * 2) * 0.03, -s * 0.05, -s * 0.06] };
    p.imp_tail = { r: [0, Math.sin(ph + 1) * 0.4, Math.sin(ph) * 0.12] };
    return p;
  });
  // 공격: 몸을 뒤로 젖혔다가 엉덩이를 축으로 앞으로 찌르듯 덮침(창이 앞으로 내리꽂힌다), 0.55초
  const A = 0.55;
  const attack = bakeClip("imp_attack", A, bones, (t) => {
    const k = t / A, wind = ss(0, 0.35, k) * (1 - ss(0.35, 0.5, k)), stab = ss(0.35, 0.5, k) * (1 - ss(0.7, 1, k));
    return {
      imp_body: { r: [-0.18 * wind + 0.42 * stab, 0, 0], p: [0, 0.02 * wind, 0.06 * stab] },
      imp_head: { r: [0.12 * wind - 0.15 * stab, 0, 0] },
      imp_legL: { r: [-0.3 * stab, 0, 0] }, imp_legR: { r: [0.25 * stab, 0, 0] },
      imp_tail: { r: [0, Math.sin(k * Math.PI * 4) * 0.5, 0] },
    };
  });
  return { walk, attack, skills: [] };
}

/** 리그 없는 정적 몬스터에 절차 리그 + 클립을 만든다(대상이 아니거나 분석 실패 시 null → 기존 정적 모션 유지) */
export function rigCreature(id: string, root: THREE.Object3D): BossProcClips | null {
  try {
    if (id === "wolf") return rigWolf(root);
    if (id === "imp") return rigImp(root);
  } catch (e) { console.warn(`[creature-rig] ${id} 리깅 실패:`, e); }
  return null;
}
