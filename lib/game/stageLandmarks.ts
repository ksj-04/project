import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { StageField, SITES, LAVA_Y, SWAMP_Y, ICE_Y, POND_Y, lavaRiverW, lavaRiverE, vn, fbm, mulberry, ss, type StageCollider, type Site } from "./stageWorld";

// ─────────────────────────────────────────────────────────────────────────────
// 스테이지 2~8 랜드마크 — 스테이지 선택 카드 아트를 바탕으로 한 절차적 고퀄 지형물.
//  사막: 거대 선인장 숲 · 반쯤 묻힌 거수 해골 · 모래에 잠긴 신전 유적 · 계단 피라미드 · 모래폭풍 벽 · 회오리
//  설원: 얼어붙은 성채 · 얼음에 갇힌 거대 기둥 · 빙판 호수 · 빙정 군락 · 지면 눈보라
//  용암: 용암 바다/강 · 분화하는 화산(분화구·용암류·연기 기둥·불티) · 용암 폭포 · 불탄 성채 · 흑요석 첨탑
//  늪지: 독 늪물 · 거대 독버섯 군락 · 이끼 늘어진 뒤틀린 고목 · 촉수 뿌리 · 룬 선돌 · 보랏빛 안개
//  수정: 거대 발광 수정 군락 · 쇠창살 고대 관문 · 석순 · 빛기둥 · 떠다니는 수정 · 발광 웅덩이
//  고목: 세계수(거대 뿌리·가지·늘어진 이끼) · 뒤틀린 고목 숲 · 기울어진 묘비 · 쓰러진 거목 · 지면 안개
//  황야: 첨탑 성 유적 · 잠든 바위 거인 · 사암 첨탑(후두) · 붉은 먼지 폭풍
// 성능: 재질별 지오메트리 병합(draw call 최소화) + 반복 소품은 InstancedMesh. 애니메이션은 유니폼/행렬만 갱신.
// ─────────────────────────────────────────────────────────────────────────────

export interface StageCtx {
  theme: number; arena: number; size: number;
  group: THREE.Group; colliders: StageCollider[]; anim: ((t: number, dt: number) => void)[];
  field: StageField; aniso: number;
  /** 라이브 위치 참조(값 복사 X) — 숲 수관이 카메라↔플레이어 시선을 가리면 그 부분만 뚫어 보이게 */
  focus?: { player: THREE.Vector3; camera: THREE.Vector3 };
}

const TAU = Math.PI * 2;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ── 재질/지오메트리 도구 ────────────────────────────────────────────────────
function noOut<T extends THREE.Material>(m: T): T { m.userData.outlineParameters = { visible: false }; return m; }
function std(color: number, o: THREE.MeshStandardMaterialParameters = {}) { return noOut(new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...o })); }
/** 병합용 정규화 — 인덱스 유지(정점 재사용 → 정점 셰이더 작업 ≈1/4~1/6) + position/normal/uv만.
 *  인덱스 없는 지오메트리(각진 결정 등)는 0..n-1 인덱스를 붙여 병합 규칙(전부 인덱스 있음)을 맞춤 */
function prep(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const q = g;
  for (const k of Object.keys(q.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") q.deleteAttribute(k);
  if (!q.attributes.normal) q.computeVertexNormals();
  if (!q.attributes.uv) q.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(q.attributes.position.count * 2), 2));
  if (!q.index) { const n = q.attributes.position.count, ix = n > 65535 ? new Uint32Array(n) : new Uint16Array(n); for (let i = 0; i < n; i++) ix[i] = i; q.setIndex(new THREE.BufferAttribute(ix, 1)); }
  return q;
}
function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry { return mergeGeometries(geos.map(prep), false) ?? new THREE.BufferGeometry(); }
function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; return m;
}
export type XF = { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; s?: number; sx?: number; sy?: number; sz?: number };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
export function xf<G extends THREE.BufferGeometry>(g: G, o: XF): G {
  _e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, "YXZ"); _q.setFromEuler(_e);
  const s = o.s ?? 1; _s.set((o.sx ?? 1) * s, (o.sy ?? 1) * s, (o.sz ?? 1) * s);
  g.applyMatrix4(_m.compose(_p.set(o.x ?? 0, o.y ?? 0, o.z ?? 0), _q, _s)); return g;
}
/** 3D 값 노이즈(암석 변위용) */
function n3(x: number, y: number, z: number): number { return (vn(x + z * 1.71, y - z * 0.93) + vn(y * 1.31 - x * 0.41 + 7.7, z + x * 0.63 - 3.1)) * 0.5; }
/** 유기적 암석화 — 정점 용접 후 법선 방향 노이즈 변위(갈라짐 없는 울퉁불퉁한 표면) + 평면 UV */
export function rockify(src: THREE.BufferGeometry, amp: number, freq: number, seed = 0): THREE.BufferGeometry {
  let g = src.index ? src.toNonIndexed() : src.clone();
  g.deleteAttribute("normal"); g.deleteAttribute("uv");
  g = mergeVertices(g, 1e-3); g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = (n3(x * freq + seed, y * freq, z * freq) - 0.5) * 2 * amp + (n3(x * freq * 3.1, y * freq * 3.1 + seed, z * freq * 3.1) - 0.5) * amp * 0.45;
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
  }
  g.computeVertexNormals();
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) + p.getZ(i) * 0.7) * 0.18; uv[i * 2 + 1] = p.getY(i) * 0.18; }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}
/** 경로를 따라 굵기가 변하는 튜브(나무 줄기·뿌리·가지·뼈·촉수·선인장 팔) */
export function sweep(pts: THREE.Vector3[], radius: (t: number, a: number) => number, radial = 10, segs = 0): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  const N = segs || Math.max(8, pts.length * 7);
  const fr = curve.computeFrenetFrames(N, false);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const P = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i <= N; i++) {
    const t = i / N; curve.getPointAt(t, P);
    const Nn = fr.normals[i], B = fr.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU, r = radius(t, a);
      d.copy(Nn).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
      pos.push(P.x + d.x * r, P.y + d.y * r, P.z + d.z * r); nor.push(d.x, d.y, d.z); uv.push(j / radial, t * curve.getLength() * 0.12);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** 뾰족한 육각 결정(프리즘 + 피라미드 끝) */
function crystalGeo(r: number, h: number, sides = 6): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry([V3(0, -h * 0.05, 0).toArray(), [r * 0.85, 0], [r, h * 0.12], [r * 0.92, h * 0.74], [0, h]].map((a) => new THREE.Vector2(a[0], a[1])), sides);
  return g.toNonIndexed(); // 평면 셰이딩(각진 결정면)
}

// ── 절차 텍스처(색 + 노멀) ────────────────────────────────────────────────────
type TexKind = "stone" | "brick" | "bark" | "bone" | "cap";
// 픽셀 생성은 시드 고정 → 같은 조합의 캔버스는 페이지 세션 동안 재사용(다시 하기·다음 판 맵 생성이 빨라짐). 텍스처 객체는 매번 새로.
const texCanvasCache = new Map<string, { a: HTMLCanvasElement; h: HTMLCanvasElement }>();
function makeTex(kind: TexKind, base: string, dark: string, light: string, seed: number, aniso: number, rep = 1): { map: THREE.Texture; normal: THREE.Texture } {
  const key = `${kind}|${base}|${dark}|${light}|${seed}`;
  let cv = texCanvasCache.get(key);
  if (!cv) { cv = paintTex(kind, base, dark, light, seed); texCanvasCache.set(key, cv); }
  const mk = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = aniso; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
  return { map: mk(cv.a, true), normal: mk(cv.h, false) };
}
function paintTex(kind: TexKind, base: string, dark: string, light: string, seed: number): { a: HTMLCanvasElement; h: HTMLCanvasElement } {
  const S = 256, rnd = mulberry(seed);
  const a = document.createElement("canvas"); a.width = a.height = S; const ac = a.getContext("2d")!;
  const h = document.createElement("canvas"); h.width = h.height = S; const hc = h.getContext("2d")!;
  ac.fillStyle = base; ac.fillRect(0, 0, S, S); hc.fillStyle = "#808080"; hc.fillRect(0, 0, S, S);
  const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, al: number) => { c.globalAlpha = al; c.fillStyle = col; for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { c.beginPath(); c.arc(x + ox, y + oy, r, 0, TAU); c.fill(); } c.globalAlpha = 1; };
  for (let i = 0; i < 60; i++) { const x = rnd() * S, y = rnd() * S, r = 8 + rnd() * 34, dk = rnd() < 0.5; dot(ac, x, y, r, dk ? dark : light, 0.12 + rnd() * 0.12); dot(hc, x, y, r, dk ? "#606060" : "#a0a0a0", 0.25); }
  if (kind === "brick") {
    const rows = 8, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * 0.5, cols = 4, cw = S / cols;
      for (let c = -1; c <= cols; c++) {
        const x0 = (c + off) * cw, y0 = r * rh, sh = 0.85 + rnd() * 0.3;
        ac.globalAlpha = 0.18; ac.fillStyle = rnd() < 0.5 ? dark : light; ac.fillRect(x0 + 2, y0 + 2, cw - 4, rh - 4); ac.globalAlpha = 1;
        hc.fillStyle = `rgb(${150 * sh},${150 * sh},${150 * sh})`; hc.fillRect(x0 + 2, y0 + 2, cw - 4, rh - 4);
      }
      ac.fillStyle = dark; ac.globalAlpha = 0.7; ac.fillRect(0, r * rh, S, 2.5); ac.globalAlpha = 1;
      hc.fillStyle = "#303030"; hc.fillRect(0, r * rh, S, 3);
      for (let c = -1; c <= cols; c++) { const x0 = (c + off) * cw; ac.fillStyle = dark; ac.globalAlpha = 0.6; ac.fillRect(x0, r * rh, 2.5, rh); ac.globalAlpha = 1; hc.fillStyle = "#303030"; hc.fillRect(x0, r * rh, 3, rh); }
    }
  } else if (kind === "bark") {
    for (let i = 0; i < 110; i++) { const x = rnd() * S, w = 1.5 + rnd() * 4; let y = rnd() * S; const len = 40 + rnd() * 140; hc.strokeStyle = rnd() < 0.6 ? "#2a2a2a" : "#c0c0c0"; ac.strokeStyle = rnd() < 0.6 ? dark : light; hc.lineWidth = w; ac.lineWidth = w * 0.8; ac.globalAlpha = 0.5;
      hc.beginPath(); ac.beginPath(); hc.moveTo(x, y); ac.moveTo(x, y); for (let s = 0; s < 6; s++) { const nx = x + Math.sin(y * 0.05 + i) * 4, ny = y + len / 6; hc.lineTo(nx, ny); ac.lineTo(nx, ny); y = ny; } hc.stroke(); ac.stroke(); ac.globalAlpha = 1; }
  } else if (kind === "cap") {
    for (let i = 0; i < 400; i++) dot(ac, rnd() * S, rnd() * S, 1 + rnd() * 3, rnd() < 0.5 ? dark : light, 0.25);
  } else {
    for (let i = 0; i < 26; i++) { let x = rnd() * S, y = rnd() * S; hc.strokeStyle = "#2e2e2e"; hc.lineWidth = 1.5 + rnd() * 2; ac.strokeStyle = dark; ac.lineWidth = 1 + rnd(); ac.globalAlpha = 0.55; hc.beginPath(); ac.beginPath(); hc.moveTo(x, y); ac.moveTo(x, y); for (let s = 0; s < 5; s++) { x += (rnd() - 0.5) * 50; y += (rnd() - 0.5) * 50; hc.lineTo(x, y); ac.lineTo(x, y); } hc.stroke(); ac.stroke(); ac.globalAlpha = 1; }
    for (let i = 0; i < 900; i++) dot(ac, rnd() * S, rnd() * S, 0.6 + rnd() * 1.6, rnd() < 0.5 ? dark : light, 0.3);
    if (kind === "bone") for (let i = 0; i < 140; i++) { const x = rnd() * S, y = rnd() * S; dot(hc, x, y, 1 + rnd() * 2, "#404040", 0.6); }
  }
  const d = hc.getImageData(0, 0, S, S).data, at = (x: number, y: number) => d[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  const out = hc.createImageData(S, S), o = out.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 3, dy = (at(x, y + 1) - at(x, y - 1)) * 3, il = 1 / Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    o[i] = (-dx * il * 0.5 + 0.5) * 255; o[i + 1] = (-dy * il * 0.5 + 0.5) * 255; o[i + 2] = il * 255; o[i + 3] = 255;
  }
  hc.putImageData(out, 0, 0);
  return { a, h };
}
function texMat(kind: TexKind, cols: [string, string, string], seed: number, aniso: number, o: THREE.MeshStandardMaterialParameters = {}, rep = 1) {
  const t = makeTex(kind, cols[0], cols[1], cols[2], seed, aniso, rep);
  const m = std(0xffffff, { map: t.map, normalMap: t.normal, ...o }); m.normalScale.set(1.1, 1.1); return m;
}
/** 부드러운 연기/먼지 퍼프 텍스처 */
let _puff: THREE.Texture | null = null;
function puffTex(): THREE.Texture {
  if (_puff) return _puff;
  const S = 128, cv = document.createElement("canvas"); cv.width = cv.height = S; const c = cv.getContext("2d")!, rnd = mulberry(77);
  for (let i = 0; i < 14; i++) { const x = S / 2 + (rnd() - 0.5) * 40, y = S / 2 + (rnd() - 0.5) * 40, r = 22 + rnd() * 30; const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, "rgba(255,255,255,0.35)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); }
  _puff = new THREE.CanvasTexture(cv); _puff.colorSpace = THREE.SRGBColorSpace; return _puff;
}

// ── 셰이더(fog 포함) ─────────────────────────────────────────────────────────
const NOISE_GLSL = `
  float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float nz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }
  float fb(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * nz(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.9375; }
  float fb3(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ s += a * nz(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.875; }`;
// InstancedMesh 지원 필수 — instanceMatrix를 곱하지 않으면 모든 인스턴스가 원점 한 곳에 겹쳐 그려짐(시작 지점에 떠 있던 결정 버그)
const VERT = `
  #include <fog_pars_vertex>
  varying vec2 vUv; varying vec3 vW; varying vec3 vN; varying vec3 vV;
  void main(){
    vUv = uv; vec4 lp = vec4(position, 1.0); vec3 ln = normal;
    #ifdef USE_INSTANCING
      lp = instanceMatrix * lp; ln = mat3(instanceMatrix) * ln;
    #endif
    vec4 w = modelMatrix * lp; vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * ln); vV = normalize(cameraPosition - w.xyz);
    vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
function shader(uniforms: Record<string, THREE.IUniform>, frag: string, o: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), vertexShader: VERT, fog: true,
    fragmentShader: `#include <fog_pars_fragment>\nvarying vec2 vUv; varying vec3 vW; varying vec3 vN; varying vec3 vV;\n${NOISE_GLSL}\n${frag}`, ...o,
  });
  Object.assign(m.uniforms, uniforms); // 공유 유니폼(uTime 등)은 merge 복제 없이 그대로 참조
  return noOut(m);
}
const FOG_END = "#include <fog_fragment>";
function lavaMat(T: THREE.IUniform, bright = 1, uvFlow = false): THREE.ShaderMaterial {
  return shader({ uTime: T, uB: { value: bright } }, `uniform float uTime; uniform float uB;
    void main(){
      vec2 p = ${uvFlow ? "vec2(vUv.x * 3.0, vUv.y * 6.0 - uTime * 0.9)" : "vW.xz * 0.09 + vec2(uTime * 0.03, uTime * 0.018)"};
      float f = fb(p) + 0.5 * fb(p * 2.6 - uTime * 0.12);
      float crust = smoothstep(0.62, 0.95, f);
      float vein = 1.0 - smoothstep(0.0, 0.07, abs(fb(p * 1.7 + 3.0) - 0.5));
      vec3 hot = mix(vec3(0.7, 0.07, 0.01), vec3(1.6, 0.42, 0.04), smoothstep(0.3, 0.9, f)) * uB;
      vec3 col = mix(hot, vec3(0.05, 0.022, 0.018) + vec3(1.3, 0.3, 0.04) * vein * 0.8, crust * 0.92);
      gl_FragColor = vec4(col, 1.0);
      ${FOG_END}
    }`, { side: THREE.DoubleSide });
}
function toxicMat(T: THREE.IUniform): THREE.ShaderMaterial {
  return shader({ uTime: T }, `uniform float uTime;
    void main(){
      vec2 p = vW.xz * 0.05;
      float a = fb(p + vec2(uTime * 0.02, -uTime * 0.015)), b = fb(p * 2.2 - vec2(uTime * 0.03, uTime * 0.02));
      vec3 deep = vec3(0.05, 0.02, 0.07), mid = vec3(0.22, 0.08, 0.3), scum = vec3(0.16, 0.24, 0.07);
      vec3 col = mix(deep, mid, smoothstep(0.3, 0.75, a));
      col = mix(col, scum, smoothstep(0.62, 0.8, b) * 0.7);
      vec2 cell = floor(vW.xz * 0.45); float r = hsh(cell); vec2 c = (cell + 0.5 + (vec2(hsh(cell + 3.1), hsh(cell + 7.3)) - 0.5) * 0.6) / 0.45;
      float ph = fract(uTime * (0.15 + r * 0.25) + r * 9.0);
      float bub = smoothstep(0.26, 0.0, length(vW.xz - c) - ph * 0.5) * step(0.82, r) * (1.0 - ph);
      col += vec3(0.6, 2.2, 0.5) * bub;
      float fres = pow(1.0 - clamp(vV.y, 0.0, 1.0), 3.0);
      col += vec3(0.25, 0.1, 0.35) * fres;
      gl_FragColor = vec4(col, 1.0);
      ${FOG_END}
    }`);
}
function iceLakeMat(T: THREE.IUniform): THREE.ShaderMaterial {
  return shader({ uTime: T }, `uniform float uTime;
    void main(){
      vec2 p = vW.xz * 0.09;
      float n = fb(p);
      float crack = 1.0 - smoothstep(0.0, 0.035, abs(fb(p * 1.6 + 5.0) - 0.5));
      float crack2 = 1.0 - smoothstep(0.0, 0.02, abs(nz(p * 6.0) - 0.5));
      vec3 deep = vec3(0.05, 0.22, 0.38), surf = vec3(0.55, 0.82, 0.95);
      vec3 col = mix(deep, surf, smoothstep(0.25, 0.8, n));
      col = mix(col, vec3(0.95, 1.0, 1.0), crack * 0.75 + crack2 * 0.25);
      float fres = pow(1.0 - clamp(vV.y, 0.0, 1.0), 4.0);
      col = mix(col, vec3(0.85, 0.93, 1.0), fres * 0.7);
      float sp = step(0.985, hsh(floor(vW.xz * 2.0))) * (0.5 + 0.5 * sin(uTime * 3.0 + hsh(floor(vW.xz * 2.0)) * 40.0));
      col += vec3(2.0) * sp;
      gl_FragColor = vec4(col, 1.0);
      ${FOG_END}
    }`);
}
function crystalMat(T: THREE.IUniform, core: THREE.Color, rim: THREE.Color, power = 1): THREE.ShaderMaterial {
  return shader({ uTime: T, uCore: { value: core }, uRim: { value: rim }, uP: { value: power } }, `uniform float uTime; uniform vec3 uCore; uniform vec3 uRim; uniform float uP;
    void main(){
      vec3 n = normalize(vN);
      float fres = pow(1.0 - abs(dot(n, normalize(vV))), 2.2);
      float facet = 0.55 + 0.45 * dot(n, normalize(vec3(0.4, 0.8, 0.3)));
      float band = 0.5 + 0.5 * sin(vW.y * 0.9 - uTime * 1.4 + vW.x * 0.3);
      vec3 col = uCore * (0.35 + 0.65 * facet) + uRim * fres * 2.4 * uP;
      col += uRim * band * 0.35 * uP;
      gl_FragColor = vec4(col, 1.0);
      ${FOG_END}
    }`);
}
/** 반투명 장막 — mode 0: 수평 안개층 / 1: 원통 모래폭풍 벽 / 2: 빛기둥 */
function veilMat(T: THREE.IUniform, color: THREE.Color, opacity: number, mode: 0 | 1 | 2, scale = 1, speed = 1, additive = false): THREE.ShaderMaterial {
  return shader({ uTime: T, uC: { value: color }, uO: { value: opacity }, uS: { value: scale }, uSp: { value: speed } }, `uniform float uTime; uniform vec3 uC; uniform float uO; uniform float uS; uniform float uSp;
    void main(){
      float a;
      ${mode === 0 ? `vec2 p = vW.xz * 0.025 * uS; a = fb3(p + vec2(uTime * 0.03, uTime * 0.012) * uSp) * nz(p * 0.7 - vec2(uTime * 0.02, -uTime * 0.025) * uSp); a = smoothstep(0.22, 0.5, a); a *= 1.0 - smoothstep(0.35, 0.5, length(vUv - 0.5));`
        : mode === 1 ? `vec2 p = vec2(vUv.x * 40.0 * uS, vUv.y * 4.0) + vec2(uTime * 0.12 * uSp, -uTime * 0.05 * uSp); a = fb3(p) * nz(p * 2.1 + 9.0) * 2.2; a *= smoothstep(1.0, 0.25, vUv.y) * smoothstep(0.0, 0.06, vUv.y);`
        : `float streak = fb3(vec2(vUv.x * 18.0 * uS, vUv.y * 1.5 - uTime * 0.05 * uSp)); a = smoothstep(0.25, 0.75, streak) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);`}
      gl_FragColor = vec4(uC, clamp(a * uO, 0.0, 1.0));
      ${FOG_END}
    }`, { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
}

// ── 공용 배치 도구 ──────────────────────────────────────────────────────────
type InstSpec = { x: number; y: number; z: number; s: number; sx?: number; sy?: number; sz?: number; rx?: number; ry?: number; rz?: number };
function inst(geo: THREE.BufferGeometry, mat: THREE.Material, list: InstSpec[], shadow = true): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  list.forEach((o, i) => { _e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, "YXZ"); _q.setFromEuler(_e); im.setMatrixAt(i, _m.compose(_p.set(o.x, o.y, o.z), _q, _s.set((o.sx ?? 1) * o.s, (o.sy ?? 1) * o.s, (o.sz ?? 1) * o.s))); });
  im.count = list.length; im.castShadow = shadow; im.receiveShadow = true; im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); return im;
}
function ring(rng: () => number, c: Site, n: number, rMin: number, rMax: number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) { const a = rng() * TAU, r = rMin + Math.sqrt(rng()) * (rMax - rMin); out.push({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r }); }
  return out;
}
/** 화면 전역에서 무작위 지점(중앙 전투 공간·부지·물 회피) */
function scatterPts(ctx: StageCtx, rng: () => number, n: number, rMin: number, rMax: number, pad = 4): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = []; let tries = 0;
  while (out.length < n && tries++ < n * 60) {
    const a = rng() * TAU, r = rMin + Math.sqrt(rng()) * (rMax - rMin), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (ctx.field.reserved(x, z, pad) || ctx.field.water(x, z)) continue;
    out.push({ x, z });
  }
  return out;
}
function col(ctx: StageCtx, x: number, z: number, r: number, h: number, climb = false) { ctx.colliders.push({ x, z, r, top: ctx.field.height(x, z) + h, climb }); }
function smoke(ctx: StageCtx, at: THREE.Vector3, n: number, color: number, size: number, rise: number, spread: number, life: number, op: number) {
  const tex = puffTex(), sprites: { s: THREE.Sprite; ph: number; dx: number; dz: number }[] = [], rng = mulberry(at.x * 31 + at.z * 17 + n);
  for (let i = 0; i < n; i++) {
    const m = noOut(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, opacity: 0, fog: true }));
    const s = new THREE.Sprite(m); ctx.group.add(s);
    sprites.push({ s, ph: i / n, dx: (rng() - 0.5) * spread, dz: (rng() - 0.5) * spread });
  }
  ctx.anim.push((t) => {
    for (const p of sprites) {
      const k = (t / life + p.ph) % 1, e = Math.sqrt(k);
      p.s.position.set(at.x + p.dx * e * 2 + Math.sin(t * 0.3 + p.ph * 9) * 2 * k, at.y + k * rise, at.z + p.dz * e * 2);
      const sc = size * (0.5 + k * 1.6); p.s.scale.set(sc, sc, 1);
      (p.s.material as THREE.SpriteMaterial).opacity = op * Math.sin(k * Math.PI);
      (p.s.material as THREE.SpriteMaterial).rotation = p.ph * 6 + t * 0.05;
    }
  });
}
function embers(ctx: StageCtx, at: THREE.Vector3, n: number, color: THREE.Color, rise: number, spread: number, size = 0.5) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), seed = new Float32Array(n), rng = mulberry(n * 7 + at.x);
  for (let i = 0; i < n; i++) seed[i] = rng();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const m = noOut(new THREE.PointsMaterial({ color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, map: puffTex(), fog: true }));
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; ctx.group.add(pts);
  ctx.anim.push((t) => {
    for (let i = 0; i < n; i++) {
      const s = seed[i], k = (t * (0.12 + s * 0.2) + s * 13) % 1, a = s * 91 + t * 0.4;
      pos[i * 3] = at.x + Math.cos(a) * spread * (0.2 + k) * (0.4 + s); pos[i * 3 + 1] = at.y + k * rise; pos[i * 3 + 2] = at.z + Math.sin(a) * spread * (0.2 + k) * (0.4 + s);
    }
    g.attributes.position.needsUpdate = true;
  });
}

/** 지면 안개/먼지 — 지형을 그대로 따라 lift만큼 떠 있는 곡면 안개층 2겹(평면/스프라이트처럼 지형과 만나는 곳이 칼같이 잘리지 않음) */
function mist(ctx: StageCtx, T: THREE.IUniform, color: number, op: number, lift: number) {
  const floor = ctx.theme === 4 ? SWAMP_Y : ctx.theme === 3 ? LAVA_Y : -1e9;
  const c = new THREE.Color(color);
  for (const [k, sc, sp] of [[1, 1, 1]] as [number, number, number][]) { // 1겹(전체 화면 반투명 오버드로 절감)
    const g = new THREE.PlaneGeometry(ctx.size, ctx.size, 110, 110); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, Math.max(ctx.field.height(p.getX(i), p.getZ(i)), floor) + lift * k);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, veilMat(T, c, op / k, 0, sc, sp)); m.renderOrder = 1; m.frustumCulled = false; ctx.group.add(m);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
export function buildStageWorld(ctx: StageCtx) {
  const T: THREE.IUniform = { value: 0 };
  ctx.anim.push((t) => { T.value = t; });
  switch (ctx.theme) {
    case 0: meadow(ctx, T); break;
    case 1: desert(ctx, T); break;
    case 2: snow(ctx, T); break;
    case 3: lava(ctx, T); break;
    case 4: swamp(ctx, T); break;
    case 5: crystal(ctx, T); break;
    case 6: deadwood(ctx, T); break;
    case 7: badland(ctx, T); break;
  }
}

// ── 0. 초원 평원 — 고대 수호자의 숲 ─────────────────────────────────────────
// 카드 아트: 안개 낀 고대 숲 · 빛줄기 · 이끼 덮인 거대 기사 석상 · 녹색 룬이 빛나는 선돌 · 가시덩굴 감긴 석조 아치 · 쓰러진 석판 · 푸른 들꽃

/** 윗면 이끼(월드 법선 + 3D 노이즈) — 석상·선돌·유적에 세월의 이끼. InstancedMesh 지원 */
function mossify<M extends THREE.MeshStandardMaterial>(mat: M, amount: number, color = 0x4c6a2a): M {
  const mc = new THREE.Color(color);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uMossC = { value: mc }; sh.uniforms.uMossK = { value: amount };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vMW; varying vec3 vMN;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        { vec4 mw = vec4(transformed, 1.0); vec3 mn = objectNormal;
          #ifdef USE_INSTANCING
            mw = instanceMatrix * mw; mn = mat3(instanceMatrix) * mn;
          #endif
          vMW = (modelMatrix * mw).xyz; vMN = normalize(mat3(modelMatrix) * mn); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vMW; varying vec3 vMN; uniform vec3 uMossC; uniform float uMossK;
        float mH(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float mN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(mH(i), mH(i+vec3(1,0,0)), f.x), mix(mH(i+vec3(0,1,0)), mH(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(mH(i+vec3(0,0,1)), mH(i+vec3(1,0,1)), f.x), mix(mH(i+vec3(0,1,1)), mH(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        { float up = smoothstep(0.1, 0.8, normalize(vMN).y);
          float n = mN(vMW * 0.42) * 0.62 + mN(vMW * 1.9) * 0.38;
          // 노이즈가 주도 — 윗면이라도 전부 덮지 않고 군데군데 이끼 패치(돌 바탕이 드러남)
          float k = smoothstep(0.78 - uMossK * 0.36, 0.98 - uMossK * 0.3, up * 0.42 + n * 0.72);
          vec3 moss = uMossC * (0.62 + 0.76 * mN(vMW * 3.3));
          diffuseColor.rgb = mix(diffuseColor.rgb, moss, clamp(k, 0.0, 0.94)); }`);
  };
  mat.customProgramCacheKey = () => `moss_${amount}_${color}`;
  return mat;
}
/** 시선 뚫기 — 카메라와 플레이어 사이 원통 안의 잎을 디더로 지워 수관이 캐릭터를 가리지 않게(그림자는 그대로) */
function canopyCut<M extends THREE.MeshStandardMaterial>(mat: M, focus: StageCtx["focus"]): M {
  if (!focus) return mat;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uPl = { value: focus.player }; sh.uniforms.uCam = { value: focus.camera };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLW;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        { vec4 lw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            lw = instanceMatrix * lw;
          #endif
          vLW = (modelMatrix * lw).xyz; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLW; uniform vec3 uPl; uniform vec3 uCam;")
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        { vec3 a = uCam, b = uPl + vec3(0.0, 1.6, 0.0), ab = b - a;
          float t = clamp(dot(vLW - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
          float keep = smoothstep(4.5, 9.5, length(vLW - (a + ab * t)));
          if (t > 0.02 && t < 0.985 && keep < fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453)) discard; }`);
  };
  mat.customProgramCacheKey = () => "canopycut";
  return mat;
}
/** 룬 문자 텍스처(흰 글자/검은 바탕 → alphaMap) — 세로 줄 또는 원형 배열 */
function runeTex(seed: number, mode: "column" | "ring", n = 6): THREE.CanvasTexture {
  const W = mode === "ring" ? 512 : 64, H = mode === "ring" ? 512 : 64 * n;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const c = cv.getContext("2d")!;
  c.fillStyle = "#000"; c.fillRect(0, 0, W, H); c.strokeStyle = "#fff"; c.lineCap = "round"; c.lineJoin = "round"; c.shadowColor = "#fff";
  // 고대 룬(줄기 + 비스듬한 가지) — 글자마다 난수를 고정해 번짐 패스와 선명 패스가 같은 모양
  const glyph = (g: () => number, cx: number, cy: number, sz: number, rot: number) => {
    c.save(); c.translate(cx, cy); c.rotate(rot); c.beginPath();
    const h = sz * 0.42, w = sz * 0.26, sx = (g() - 0.5) * w * 0.6;
    c.moveTo(sx, -h); c.lineTo(sx, h);
    const br = 1 + Math.floor(g() * 3);
    for (let i = 0; i < br; i++) { const y = -h + g() * h * 1.4, d = g() < 0.5 ? -1 : 1, up = g() < 0.5 ? -1 : 1; c.moveTo(sx, y); c.lineTo(sx + d * w, y + up * w * (0.6 + g() * 0.6)); if (g() < 0.35) c.lineTo(sx + d * w, y + up * w * 1.6); }
    if (g() < 0.3) { c.moveTo(sx - w, -h * 0.2); c.lineTo(sx + w, h * 0.3); }
    c.stroke(); c.restore();
  };
  const cells: [number, number, number, number][] = mode === "column"
    ? Array.from({ length: n }, (_, i) => [32, 32 + i * 64, 50, 0])
    : Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * TAU; return [256 + Math.cos(a) * 196, 256 + Math.sin(a) * 196, 46, a + Math.PI / 2]; });
  for (const blur of [10, 0]) {
    c.shadowBlur = blur; c.lineWidth = blur ? 7 : 4.5; c.globalAlpha = blur ? 0.55 : 1;
    cells.forEach(([cx, cy, sz, rot], i) => glyph(mulberry(seed + i * 131), cx, cy, sz, rot));
  }
  if (mode === "ring") { c.globalAlpha = 1; c.shadowBlur = 8; c.lineWidth = 3; for (const rr of [150, 238]) { c.beginPath(); c.arc(256, 256, rr, 0, TAU); c.stroke(); } }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; return t;
}
/** 잎 다발 카드 텍스처(투명 배경 위 수백 장의 잎 + 잔가지) */
function leafTex(seed: number, aniso: number): THREE.CanvasTexture {
  const S = 256, rnd = mulberry(seed), cv = document.createElement("canvas"); cv.width = cv.height = S; const c = cv.getContext("2d")!;
  c.strokeStyle = "#3a2c1c"; c.lineCap = "round";
  for (let i = 0; i < 9; i++) { const a = rnd() * TAU, l = 60 + rnd() * 60; c.lineWidth = 2 + rnd() * 2.5; c.beginPath(); c.moveTo(S / 2, S / 2); c.quadraticCurveTo(S / 2 + Math.cos(a + 0.4) * l * 0.5, S / 2 + Math.sin(a + 0.4) * l * 0.5, S / 2 + Math.cos(a) * l, S / 2 + Math.sin(a) * l); c.stroke(); }
  for (let i = 0; i < 260; i++) {
    const a = rnd() * TAU, d = Math.pow(rnd(), 0.65) * 108, x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d * 0.92;
    const L = 11 + rnd() * 10, Wd = 4.5 + rnd() * 3.5, rot = rnd() * TAU, lit = rnd();
    const hue = 82 + rnd() * 34, sat = 30 + rnd() * 26, lig = 14 + lit * 26 + (d < 60 ? 4 : 0);
    c.save(); c.translate(x, y); c.rotate(rot);
    c.fillStyle = `hsl(${hue},${sat}%,${lig}%)`; c.beginPath(); c.moveTo(-L / 2, 0); c.quadraticCurveTo(0, -Wd, L / 2, 0); c.quadraticCurveTo(0, Wd, -L / 2, 0); c.fill();
    c.strokeStyle = `hsla(${hue},${sat}%,${Math.max(6, lig - 9)}%,0.8)`; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-L / 2, 0); c.lineTo(L / 2, 0); c.stroke();
    c.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}
/** 들꽃(라벤더) 카드 — 가는 줄기 + 끝에 푸른보랏빛 꽃송이 이삭 */
function lavenderTex(seed: number): THREE.CanvasTexture {
  const S = 128, rnd = mulberry(seed), cv = document.createElement("canvas"); cv.width = cv.height = S; const c = cv.getContext("2d")!;
  for (let i = 0; i < 9; i++) {
    const x0 = 20 + rnd() * 88, top = 12 + rnd() * 40, bend = (rnd() - 0.5) * 18;
    c.strokeStyle = `hsl(${95 + rnd() * 20},35%,${24 + rnd() * 10}%)`; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x0, S); c.quadraticCurveTo(x0 + bend * 0.3, (S + top) / 2, x0 + bend, top); c.stroke();
    for (let k = 0; k < 16; k++) { const t = k / 16, yy = top + t * 34, xx = x0 + bend * (1 - t * 0.5) + (rnd() - 0.5) * 3; c.fillStyle = `hsl(${246 + rnd() * 30},${40 + rnd() * 20}%,${64 + rnd() * 16}%)`; c.beginPath(); c.ellipse(xx, yy, 2.4 + rnd(), 3.2 + rnd() * 1.4, rnd(), 0, TAU); c.fill(); }
  }
  for (let i = 0; i < 14; i++) { const x0 = rnd() * S, h = 30 + rnd() * 50; c.strokeStyle = `hsl(${88 + rnd() * 25},40%,${22 + rnd() * 14}%)`; c.lineWidth = 1.3; c.beginPath(); c.moveTo(x0, S); c.lineTo(x0 + (rnd() - 0.5) * 14, S - h); c.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** 고사리 잎(중심 잎줄기 + 양옆 작은 잎) */
function fernTex(seed: number): THREE.CanvasTexture {
  const W = 64, H = 256, rnd = mulberry(seed), cv = document.createElement("canvas"); cv.width = W; cv.height = H; const c = cv.getContext("2d")!;
  c.strokeStyle = "#3f5426"; c.lineWidth = 2; c.beginPath(); c.moveTo(W / 2, H); c.lineTo(W / 2, 6); c.stroke();
  for (let k = 0; k < 26; k++) { const t = k / 26, y = H - 10 - t * (H - 22), len = (1 - t) * 26 + 4; for (const s of [-1, 1]) { c.fillStyle = `hsl(${88 + rnd() * 18},${40 + rnd() * 15}%,${22 + rnd() * 14}%)`; c.beginPath(); c.moveTo(W / 2, y); c.quadraticCurveTo(W / 2 + s * len * 0.6, y - 7, W / 2 + s * len, y - 3 - t * 4); c.quadraticCurveTo(W / 2 + s * len * 0.5, y + 2, W / 2, y + 3); c.fill(); } }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function lathe(pts: [number, number][], seg: number, fold?: (a: number, y: number) => number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  if (fold) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), k = fold(Math.atan2(x, z), p.getY(i)); p.setX(i, x * k); p.setZ(i, z * k); } g.computeVertexNormals(); }
  return g;
}
/** 그레이트 헬름(원통형 투구) — 로컬 y=0이 목 아래, +z가 얼굴 */
export function greatHelm(stone: THREE.BufferGeometry[], dark: THREE.BufferGeometry[], o: XF) {
  const part = (g: THREE.BufferGeometry, list: THREE.BufferGeometry[]) => list.push(xf(g, o));
  part(new THREE.CylinderGeometry(1.05, 1.18, 0.6, 22).translate(0, 0.2, 0), stone);
  part(lathe([[1.22, 0.4], [1.31, 1.4], [1.31, 2.3], [1.12, 2.85], [0.62, 3.15], [0.02, 3.22]], 30).scale(1, 1, 1.06), stone);
  part(new THREE.BoxGeometry(0.2, 2.6, 0.32).translate(0, 1.75, 1.36), stone);                                   // 세로 보강대
  part(new THREE.TorusGeometry(1.32, 0.09, 6, 34).rotateX(Math.PI / 2).scale(1, 1, 1.06).translate(0, 1.95, 0), stone); // 이마 띠
  part(new THREE.BoxGeometry(2.05, 0.2, 0.42).translate(0, 1.72, 1.2), dark);                                   // 눈구멍
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) part(new THREE.BoxGeometry(0.13, 0.13, 0.4).translate(0.42 + i * 0.22, 0.95 + j * 0.27, 1.25), dark); // 숨구멍
}
/** 대검(칼끝 아래) — 로컬 y=0이 크로스가드, 칼날은 -len까지 */
export function greatSword(stone: THREE.BufferGeometry[], len: number, o: XF) {
  stone.push(xf(new THREE.SphereGeometry(0.42, 12, 10).translate(0, 2.0, 0), o));
  stone.push(xf(new THREE.CylinderGeometry(0.2, 0.23, 1.9, 10).translate(0, 1.0, 0), o));
  stone.push(xf(new THREE.BoxGeometry(3.8, 0.36, 0.5), o));
  for (const s of [-1, 1]) stone.push(xf(new THREE.SphereGeometry(0.3, 10, 8).translate(s * 1.95, 0, 0), o));
  stone.push(xf(new THREE.CylinderGeometry(0.64, 0.08, len, 4, 6).rotateY(Math.PI / 4).scale(1, 1, 0.26).translate(0, -len / 2 - 0.15, 0), o));
}
/** 거대 기사 석상 — 3단 받침대 위, 두 손을 대검 폼멜에 얹고 선 판금 기사. 로컬 y=0 받침대 바닥, +z 정면 */
export function knightStatue(variant: number): { stone: THREE.BufferGeometry[]; dark: THREE.BufferGeometry[]; mossAt: THREE.Vector3[]; top: number } {
  const stone: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], mossAt: THREE.Vector3[] = [];
  stone.push(rockify(new THREE.BoxGeometry(10, 1.6, 10, 5, 2, 5), 0.1, 0.7, 1 + variant).translate(0, 0.8, 0));
  stone.push(rockify(new THREE.BoxGeometry(8.6, 1.5, 8.6, 4, 2, 4), 0.08, 0.7, 2 + variant).translate(0, 2.35, 0));
  stone.push(new THREE.BoxGeometry(9.0, 0.35, 9.0).translate(0, 3.22, 0));
  stone.push(rockify(new THREE.BoxGeometry(7.6, 0.6, 7.6, 3, 1, 3), 0.05, 0.9, 3 + variant).translate(0, 3.65, 0));
  const y0 = 3.95;
  for (const s of [-1, 1]) {
    stone.push(new THREE.BoxGeometry(1.25, 0.75, 2.3, 1, 1, 2).translate(s * 1.2, y0 + 0.37, 0.35));             // 사바톤
    stone.push(lathe([[0.5, 0], [0.63, 0.6], [0.58, 2.2], [0.67, 3.4], [0.6, 4.6], [0.7, 5.0]], 16).translate(s * 1.2, y0 + 0.6, 0)); // 그리브
    stone.push(new THREE.SphereGeometry(0.62, 14, 10).scale(1, 0.85, 0.9).translate(s * 1.2, y0 + 4.3, 0.42));   // 무릎
  }
  stone.push(lathe([[3.05, 0], [2.95, 1.2], [2.7, 3.0], [2.35, 4.6], [2.1, 5.4]], 48, (a, y) => 1 + 0.075 * Math.sin(a * 11 + 1) * (1 - y / 6) + 0.02 * Math.sin(a * 23)).scale(1, 1, 0.8).translate(0, y0 + 4.2, 0)); // 겉옷 자락(주름)
  stone.push(new THREE.TorusGeometry(2.12, 0.22, 8, 42).rotateX(Math.PI / 2).scale(1, 1, 0.8).translate(0, y0 + 9.55, 0)); // 허리띠
  stone.push(new THREE.BoxGeometry(0.9, 0.7, 0.3).translate(0, y0 + 9.55, 1.72));
  stone.push(lathe([[2.1, 0], [2.3, 1.2], [2.42, 2.4], [2.3, 3.4], [1.85, 4.2], [1.15, 4.7], [1.0, 5.2]], 40).scale(1, 1, 0.78).translate(0, y0 + 9.6, 0)); // 흉갑
  stone.push(new THREE.BoxGeometry(0.22, 3.0, 0.4).rotateX(-0.12).translate(0, y0 + 11.6, 1.82));                 // 흉갑 능선
  for (const s of [-1, 1]) {
    if (variant === 1 && s === -1) { mossAt.push(V3(-2.6, y0 + 13.4, 0)); continue; }                              // 한쪽 견갑이 떨어져 나간 석상
    for (let k = 0; k < 3; k++) { const r = 1.75 - k * 0.22; stone.push(new THREE.SphereGeometry(r, 20, 9, 0, TAU, 0, Math.PI / 2).scale(1.05, 0.62, 1).rotateZ(-s * (0.42 + k * 0.14)).translate(s * (2.55 + k * 0.18), y0 + 13.75 - k * 0.55, 0)); }
    mossAt.push(V3(s * 3.9, y0 + 12.6, 0.4), V3(s * 3.6, y0 + 12.4, -0.8));
  }
  const hz = 3.35, hy = y0 + 8.95;
  for (const s of [-1, 1]) {
    stone.push(sweep([V3(s * 2.75, y0 + 13.2, -0.1), V3(s * 2.95, y0 + 11.6, 0.5), V3(s * 2.45, y0 + 10.25, 1.55), V3(s * 1.2, hy + 0.15, hz - 0.35), V3(s * 0.42, hy, hz)], (t) => 0.7 - t * 0.2, 12, 26)); // 팔
    stone.push(new THREE.SphereGeometry(0.66, 12, 9).translate(s * 2.6, y0 + 10.6, 1.25));                       // 팔꿈치
    stone.push(rockify(new THREE.BoxGeometry(0.95, 1.05, 1.15, 2, 2, 2), 0.05, 1.5, 7 + s).translate(s * 0.48, hy, hz + 0.05)); // 건틀릿
    mossAt.push(V3(s * 2.7, y0 + 10.2, 1.4));
  }
  greatSword(stone, hy - 1.1 - (y0 - 0.25), { x: 0, y: hy - 0.95, z: hz });
  mossAt.push(V3(-1.7, hy - 1.05, hz), V3(1.8, hy - 1.05, hz));
  { // 망토(등 뒤 반원통 + 주름)
    const cape = new THREE.CylinderGeometry(2.55, 3.3, 12.4, 32, 8, true, Math.PI * 0.55, Math.PI * 0.9), p = cape.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), y = p.getY(i), a = Math.atan2(x, z), k = 1 + 0.07 * Math.sin(a * 9) * (0.4 + 0.6 * (0.5 - y / 12.4)); p.setX(i, x * k); p.setZ(i, z * k * 0.85); }
    cape.computeVertexNormals(); stone.push(cape.translate(0, y0 + 7.9, -0.25));
  }
  greatHelm(stone, dark, { y: y0 + 14.35, ry: variant === 1 ? 0.12 : -0.06, rx: variant === 1 ? 0.08 : 0 });
  mossAt.push(V3(0, y0 + 17.3, 0.8));
  return { stone, dark, mossAt, top: y0 + 14.35 + 3.22 };
}
/** 숲의 거목 — 곧은 줄기 + 판근 + 굵은 가지(가지 끝 = 수관 잎 다발 자리) */
function forestTree(rng: () => number, H: number): { wood: THREE.BufferGeometry[]; tips: THREE.Vector3[]; R: number } {
  const wood: THREE.BufferGeometry[] = [], tips: THREE.Vector3[] = [], R = H * 0.038 + 0.4;
  const trunk: THREE.Vector3[] = []; const lx = (rng() - 0.5) * 0.08, lz = (rng() - 0.5) * 0.08;
  for (let i = 0; i <= 6; i++) { const t = i / 6, y = -1.5 + t * H * 0.78; trunk.push(V3(lx * y + Math.sin(t * 4 + lx * 40) * 0.35, y, lz * y + Math.cos(t * 3 + lz * 40) * 0.35)); }
  // 해상도: 줄기 10각×20단 · 판근 6각×8단 · 가지 6각×12단 · 잔가지 4각×6단(나무 한 그루 ≈2.3천 삼각형 — 매끈한 법선+껍질 텍스처로 실루엣 유지)
  wood.push(sweep(trunk, (t, a) => R * (1.2 - t * 0.55 + (t < 0.1 ? (0.1 - t) * 7 : 0)) * (1 + 0.06 * Math.sin(a * 5 + t * 12) + 0.03 * Math.sin(a * 13)), 10, 20));
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + rng() * 0.6, L = R * (3 + rng() * 1.6); wood.push(sweep([V3(0, R * 1.6, 0), V3(Math.cos(a) * L * 0.4, R * 0.5, Math.sin(a) * L * 0.4), V3(Math.cos(a) * L, -1.3, Math.sin(a) * L)], (t) => R * 0.62 * (1 - t * 0.82), 6, 8)); }
  const top = trunk[trunk.length - 1]; tips.push(top.clone().add(V3(0, H * 0.1, 0)));
  const nb = 4 + Math.floor(rng() * 3);
  for (let i = 0; i < nb; i++) {
    const t0 = 0.5 + rng() * 0.38, idx = Math.min(5, Math.round(t0 * 6)), base = trunk[idx].clone(), a = i / nb * TAU + rng() * 0.8;
    const dir = V3(Math.cos(a), 0.75 + rng() * 0.5, Math.sin(a)).normalize(), L = H * (0.24 + rng() * 0.12), r = R * (0.5 - (t0 - 0.5) * 0.4);
    const p1 = base.clone().addScaledVector(dir, L * 0.5).add(V3(0, L * 0.06, 0)), p2 = base.clone().addScaledVector(dir, L).add(V3(0, L * 0.18, 0));
    wood.push(sweep([base, p1, p2], (t) => r * (1 - t * 0.7), 6, 12)); tips.push(p2.clone());
    for (let k = 0; k < 2; k++) { const b2 = k === 0 ? p1 : p2, a2 = a + (rng() - 0.5) * 1.8, d2 = V3(Math.cos(a2), 0.6 + rng() * 0.6, Math.sin(a2)).normalize(), e = b2.clone().addScaledVector(d2, L * 0.45); wood.push(sweep([b2, b2.clone().lerp(e, 0.5).add(V3(0, 0.4, 0)), e], (t) => r * 0.45 * (1 - t * 0.7), 4, 6)); tips.push(e); }
  }
  return { wood, tips, R };
}
/** 숲속 연못 수면(얕은 청록 · 하늘 반사 · 잔물결 · 햇빛 반짝임) */
function pondMat(T: THREE.IUniform, c: Site): THREE.ShaderMaterial {
  return shader({ uTime: T, uC: { value: new THREE.Vector2(c.x, c.z) }, uR: { value: c.r + 4 } }, `uniform float uTime; uniform vec2 uC; uniform float uR;
    void main(){
      vec2 p = vW.xz;
      float n1 = fb3(p * 0.32 + vec2(uTime * 0.05, uTime * 0.03)), n2 = fb3(p * 0.95 - vec2(uTime * 0.07, -uTime * 0.04));
      vec3 nrm = normalize(vec3((n1 - 0.5) * 0.32 + (n2 - 0.5) * 0.18, 1.0, (n2 - 0.5) * 0.32 - (n1 - 0.5) * 0.14));
      vec3 V = normalize(vV); float fres = pow(1.0 - clamp(dot(nrm, V), 0.0, 1.0), 3.0);
      float d = length(p - uC) / uR;
      vec3 base = mix(vec3(0.025, 0.075, 0.06), vec3(0.11, 0.17, 0.11), smoothstep(0.45, 1.0, d));
      vec3 col = mix(base, vec3(0.4, 0.5, 0.48), 0.05 + fres * 0.42); // 숲 그늘의 어두운 물(하늘 반사는 비스듬히 볼 때만)
      vec3 H = normalize(normalize(vec3(0.5, 0.75, 0.35)) + V);
      col += vec3(1.5, 1.42, 1.25) * pow(max(dot(nrm, H), 0.0), 140.0);
      gl_FragColor = vec4(col, 1.0);
      ${FOG_END}
    }`);
}

function meadow(ctx: StageCtx, T: THREE.IUniform) {
  const { field, group, aniso } = ctx, S = SITES[0], rng = mulberry(0x9a55e), gy = (x: number, z: number) => field.height(x, z);
  const greyStone = mossify(texMat("stone", ["#8e8f88", "#4e504a", "#b8b9ae"], 81, aniso, { roughness: 0.92 }), 0.6);
  const flagStone = mossify(texMat("stone", ["#8a8a82", "#4a4b45", "#b2b2a6"], 88, aniso, { roughness: 0.9 }), 0.42);
  const statueStone = mossify(texMat("stone", ["#93948c", "#55574f", "#c2c3b6"], 82, aniso, { roughness: 0.9, side: THREE.DoubleSide }), 0.55);
  const brick = mossify(texMat("brick", ["#808178", "#40423c", "#aaaca0"], 83, aniso, { roughness: 0.95 }, 1), 0.5);
  const darkGap = std(0x070807, { roughness: 1 });
  const runeMat = (seed: number, mode: "column" | "ring", n = 6) => std(0x061206, { emissive: 0x58ff84, emissiveIntensity: 2.7, alphaMap: runeTex(seed, mode, n), transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const ironM = std(0x2c2a28, { metalness: 0.75, roughness: 0.5 });
  const hanging: THREE.BufferGeometry[] = [];
  const hang = (x: number, y: number, z: number, len: number) => { const l = len * (0.5 + rng()); const m = new THREE.PlaneGeometry(0.18 + rng() * 0.25, l); m.translate(0, -l / 2, 0); hanging.push(xf(m, { x, y, z, ry: rng() * TAU })); };

  // ── 참배로 양옆의 거대 기사 석상 2기 ───────────────────────────────
  {
    const st: THREE.BufferGeometry[] = [], dk: THREE.BufferGeometry[] = [];
    for (const [k, site] of [[0, S.guardL], [1, S.guardR]] as [number, Site][]) {
      const y = gy(site.x, site.z) - 0.3, ry = Math.atan2(0 - site.x, -30 - site.z);
      const k0 = knightStatue(k), o: XF = { x: site.x, y, z: site.z, ry };
      for (const g of k0.stone) st.push(xf(g, o)); for (const g of k0.dark) dk.push(xf(g, o));
      const cr = Math.cos(ry), sr = Math.sin(ry);
      for (const p of k0.mossAt) hang(site.x + p.x * cr + p.z * sr, y + p.y, site.z - p.x * sr + p.z * cr, 2.6);
      col(ctx, site.x, site.z, 6.4, 3.95);                       // 받침대(점프로도 못 오르는 높이 → 벽)
      col(ctx, site.x, site.z, 3.4, k0.top);                    // 석상 몸체
    }
    if (dk.length) group.add(mesh(merge(dk), darkGap, false));
    group.add(mesh(merge(st), statueStone));
  }
  // ── 북쪽 성소: 판석 광장 + 무너진 열주 + 뒤쪽 성벽 잔해 + 룬 비석과 꽂힌 성검 ───
  const flags: InstSpec[] = [];
  {
    const Sa = S.sanctum, cy = gy(Sa.x, Sa.z), geos: THREE.BufferGeometry[] = [], rr = mulberry(0x5a7c);
    for (let r = 2.2; r < Sa.r - 1; r += 2.05) {
      const n = Math.floor(TAU * r / 2.05);
      for (let i = 0; i < n; i++) {
        const a = (i + (r % 2) * 0.5) / n * TAU, x = Sa.x + Math.cos(a) * r, z = Sa.z + Math.sin(a) * r;
        if (rr() < 0.06 + ss(Sa.r - 8, Sa.r, r) * 0.55) continue;                           // 깨져 사라진 판석(바깥일수록 많이)
        flags.push({ x, y: gy(x, z) + 0.05 + (rr() - 0.5) * 0.05, z, s: 1, sx: 1.85 + rr() * 0.2, sy: 1, sz: 1.75 + rr() * 0.2, ry: -a, rx: (rr() - 0.5) * 0.05, rz: (rr() - 0.5) * 0.05 });
      }
    }
    // 열주(남쪽 입구는 비움) — 일부는 부러지고, 두 쌍은 들보가 남음
    const colAt: THREE.Vector3[] = [];
    for (let i = 0; i < 12; i++) {
      const a = Math.PI / 2 + (i / 12) * TAU; if (Math.abs(Math.sin(a) - 1) < 0.12) continue;   // 남쪽(+z) 입구
      const x = Sa.x + Math.cos(a) * 17.5, z = Sa.z + Math.sin(a) * 17.5, y = gy(x, z) - 0.3, broken = i % 3 === 1, h = broken ? 3 + rr() * 3 : 10 + rr() * 1.5;
      const fl = new THREE.CylinderGeometry(1.0, 1.12, h, 20, 6), p = fl.attributes.position;
      for (let k = 0; k < p.count; k++) { const ang = Math.atan2(p.getZ(k), p.getX(k)), f = 1 - 0.06 * Math.pow(Math.abs(Math.cos(ang * 6)), 4); p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); if (broken && p.getY(k) > h / 2 - 0.01) p.setY(k, p.getY(k) - rr() * 1.4); }
      fl.computeVertexNormals(); geos.push(xf(fl, { x, y: y + h / 2 + 0.8, z }));
      geos.push(xf(new THREE.BoxGeometry(2.7, 0.8, 2.7), { x, y: y + 0.4, z }));
      if (!broken) { geos.push(xf(new THREE.BoxGeometry(2.6, 0.7, 2.6), { x, y: y + h + 1.15, z })); colAt.push(V3(x, y + h + 1.5, z)); }
      col(ctx, x, z, 1.55, h + 0.8);
    }
    for (let i = 0; i + 1 < colAt.length; i += 3) { const a = colAt[i], b = colAt[i + 1]; if (a.distanceTo(b) > 12) continue; const m = a.clone().lerp(b, 0.5); geos.push(xf(new THREE.BoxGeometry(a.distanceTo(b) + 2.4, 1.1, 1.8), { x: m.x, y: m.y + 0.35, z: m.z, ry: -Math.atan2(b.z - a.z, b.x - a.x) })); }
    for (let i = 0; i < 7; i++) { const a = rr() * TAU, d = 8 + rr() * 14, x = Sa.x + Math.cos(a) * d, z = Sa.z + Math.sin(a) * d; if (z > Sa.z + 10 && Math.abs(x - Sa.x) < 6) continue; geos.push(xf(new THREE.CylinderGeometry(1.05, 1.05, 2.0, 18), { x, y: gy(x, z) + 0.85, z, rz: Math.PI / 2, ry: rr() * TAU })); col(ctx, x, z, 1.25, 1.95, true); }
    // 뒤쪽(북쪽) 성벽 잔해 — 위가 무너진 벽 3토막
    for (const [ang, w] of [[-Math.PI / 2 - 0.55, 11], [-Math.PI / 2, 13], [-Math.PI / 2 + 0.6, 10]] as [number, number][]) {
      const x = Sa.x + Math.cos(ang) * 23, z = Sa.z + Math.sin(ang) * 23, h = 6, wall = new THREE.BoxGeometry(w, h, 2.2, 10, 3, 1), wp = wall.attributes.position;
      for (let k = 0; k < wp.count; k++) if (wp.getY(k) > h / 2 - 0.01) wp.setY(k, wp.getY(k) - Math.abs(Math.sin(wp.getX(k) * 0.45 + ang * 5)) * h * 0.55 - rr() * 1.2);
      wall.computeVertexNormals(); const wu = wall.attributes.uv; for (let k = 0; k < wu.count; k++) wu.setXY(k, wu.getX(k) * w / 5, wu.getY(k) * h / 5);
      geos.push(xf(wall, { x, y: gy(x, z) + h / 2 - 0.6, z, ry: -ang - Math.PI / 2 }));
      for (let s = -1; s <= 1; s++) { const off = s * w * 0.33, ox = x + Math.cos(ang + Math.PI / 2) * off, oz = z + Math.sin(ang + Math.PI / 2) * off; col(ctx, ox, oz, w * 0.19 + 0.6, h * 0.55); }
    }
    group.add(mesh(merge(geos), brick));
    // 중앙 2단 제단(걸어 올라섬) + 룬 비석 + 꽂힌 성검
    const dg: THREE.BufferGeometry[] = [];
    dg.push(xf(rockify(new THREE.CylinderGeometry(6.6, 6.9, 0.7, 28, 1), 0.06, 0.8, 4), { x: Sa.x, y: cy + 0.05 - 0.05, z: Sa.z }));
    dg.push(xf(rockify(new THREE.CylinderGeometry(4.8, 5.0, 0.7, 24, 1), 0.06, 0.8, 5), { x: Sa.x, y: cy + 0.35, z: Sa.z }));
    col(ctx, Sa.x, Sa.z, 6.8, 0.3, true); col(ctx, Sa.x, Sa.z, 4.9, 0.6, true);
    const mono = rockify(new THREE.BoxGeometry(3.4, 11, 1.7, 3, 10, 2), 0.12, 0.55, 9); dg.push(xf(mono, { x: Sa.x, y: cy + 0.6 + 5.4, z: Sa.z - 1.2 }));
    dg.push(xf(rockify(new THREE.ConeGeometry(2.45, 2.2, 4, 1), 0.08, 0.6, 10), { x: Sa.x, y: cy + 0.6 + 11.9 - 0.1, z: Sa.z - 1.2, ry: Math.PI / 4, sz: 0.5 }));
    col(ctx, Sa.x, Sa.z - 1.2, 2.2, 12.5);
    greatSword(dg, 3.6, { x: Sa.x, y: cy + 0.6 + 3.1, z: Sa.z + 2.4, rx: -0.1 }); col(ctx, Sa.x, Sa.z + 2.4, 0.8, 5.4);
    group.add(mesh(merge(dg), greyStone));
    const rg: THREE.BufferGeometry[] = [];
    for (const sz of [1, -1]) rg.push(xf(new THREE.PlaneGeometry(1.3, 8.2), { x: Sa.x, y: cy + 0.6 + 5.6, z: Sa.z - 1.2 + sz * 0.98, ry: sz > 0 ? 0 : Math.PI }));
    group.add(mesh(merge(rg), runeMat(0x77a1, "column", 8), false));
    const ringM = new THREE.Mesh(new THREE.CircleGeometry(4.2, 48), runeMat(0x77b2, "ring")); ringM.rotation.x = -Math.PI / 2; ringM.position.set(Sa.x, cy + 0.72, Sa.z); group.add(ringM);
    ctx.anim.push((t) => { ringM.rotation.z = t * 0.05; });
    embers(ctx, V3(Sa.x, cy + 1, Sa.z), 70, new THREE.Color(0.7, 2.3, 0.9), 14, 6, 0.5);
    // 참배로 판석(가운데 길을 따라 3열, 군데군데 빠짐)
    for (let z = -16; z > Sa.z + Sa.r - 2; z -= 1.95) {
      const cx = 2.4 * Math.sin(z * 0.07);
      for (const off of [-2.05, 0, 2.05]) { if (rr() < 0.17) continue; const x = cx + off + (rr() - 0.5) * 0.2; flags.push({ x, y: gy(x, z) + 0.05, z, s: 1, sx: 1.85 + rr() * 0.15, sy: 1, sz: 1.75 + rr() * 0.15, ry: (rr() - 0.5) * 0.06, rx: (rr() - 0.5) * 0.05, rz: (rr() - 0.5) * 0.05 }); }
    }
    group.add(inst(rockify(new THREE.BoxGeometry(1, 0.26, 1, 3, 1, 3), 0.035, 2.2, 6), flagStone, flags, false));
  }
  // ── 동쪽 언덕의 룬 환상열석(삼석탑 + 쓰러진 선돌 + 제단 + 룬 고리) ──────────
  {
    const C = S.circle, cy = gy(C.x, C.z), geos: THREE.BufferGeometry[] = [], runes: THREE.BufferGeometry[] = [], rr = mulberry(0xc1c1e);
    const R = 11.5, N = 11;
    for (let i = 0; i < N; i++) {
      const a = i / N * TAU, x = C.x + Math.cos(a) * R, z = C.z + Math.sin(a) * R, y = gy(x, z) - 0.6, toC = Math.atan2(C.x - x, C.z - z);
      if (i === 4) { geos.push(xf(rockify(new THREE.BoxGeometry(2.4, 6.4, 1.3, 3, 8, 2), 0.16, 0.55, 40 + i), { x, y: y + 1.1, z, ry: toC, rx: Math.PI / 2 - 0.12 })); col(ctx, x, z, 2.6, 1.8, true); continue; } // 쓰러진 선돌
      const h = i === 8 ? 2.6 : (i === 0 || i === 1 ? 7.2 : 5.2 + rr() * 2.2), lean = (rr() - 0.5) * 0.12;
      geos.push(xf(rockify(new THREE.BoxGeometry(2.4, h, 1.3, 3, Math.max(3, Math.round(h * 1.3)), 2), 0.16, 0.55, 40 + i), { x, y: y + h / 2, z, ry: toC, rz: lean }));
      if (h > 4) runes.push(xf(new THREE.PlaneGeometry(1.05, h * 0.62), { x: x + Math.sin(toC) * 0.92, y: y + h * 0.52, z: z + Math.cos(toC) * 0.92, ry: toC, rz: lean }));
      col(ctx, x, z, 1.45, h);
    }
    { const a0 = 0, a1 = TAU / N, p0 = V3(C.x + Math.cos(a0) * R, 0, C.z + Math.sin(a0) * R), p1 = V3(C.x + Math.cos(a1) * R, 0, C.z + Math.sin(a1) * R), m = p0.clone().lerp(p1, 0.5); const top = Math.max(gy(p0.x, p0.z), gy(p1.x, p1.z)) - 0.6 + 7.2; geos.push(xf(rockify(new THREE.BoxGeometry(p0.distanceTo(p1) + 2.6, 1.3, 1.6, 6, 1, 2), 0.14, 0.6, 61), { x: m.x, y: top + 0.6, z: m.z, ry: -Math.atan2(p1.z - p0.z, p1.x - p0.x) })); } // 삼석탑 들보
    geos.push(xf(rockify(new THREE.CylinderGeometry(3.3, 3.8, 0.9, 22, 1), 0.12, 0.6, 62), { x: C.x, y: cy + 0.15, z: C.z }));
    col(ctx, C.x, C.z, 3.7, 0.62, true);
    group.add(mesh(merge(geos), greyStone));
    group.add(mesh(merge(runes), runeMat(0x2c1, "column", 7), false));
    const ringM = new THREE.Mesh(new THREE.CircleGeometry(3.1, 48), runeMat(0x2c7, "ring")); ringM.rotation.x = -Math.PI / 2; ringM.position.set(C.x, cy + 0.64, C.z); group.add(ringM);
    ctx.anim.push((t) => { ringM.rotation.z = -t * 0.08; });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.8, 40, 20, 1, true), veilMat(T, new THREE.Color(0.45, 1.6, 0.7), 0.16, 2, 0.7, 0.8, true)); beam.position.set(C.x, cy + 20.6, C.z); group.add(beam);
    embers(ctx, V3(C.x, cy + 0.6, C.z), 90, new THREE.Color(0.6, 2.4, 0.9), 16, 10, 0.5);
  }
  // ── 서쪽의 가시덩굴 룬 관문(룬 기둥 · 쐐기돌 아치 · 쇠 가시 · 감긴 가시덩굴) ──────
  {
    const G = S.gate, gy0 = gy(G.x, G.z) - 0.4, yaw = Math.atan2(-G.x, -G.z), cr = Math.cos(yaw), sr = Math.sin(yaw), rr = mulberry(0x6a7e);
    const P = (lx: number, ly: number, lz: number) => V3(G.x + lx * cr + lz * sr, gy0 + ly, G.z - lx * sr + lz * cr);
    const geos: THREE.BufferGeometry[] = [], iron: THREE.BufferGeometry[] = [], runes: THREE.BufferGeometry[] = [], vines: THREE.BufferGeometry[] = [], thorns: InstSpec[] = [], spikes: InstSpec[] = [];
    const HW = 6.2, PH = 11, AR = HW;                                           // 기둥 간격 반폭 · 기둥 높이 · 아치 반지름
    for (const s of [-1, 1]) {
      for (let k = 0; k < 5; k++) { const p = P(s * HW, 1.1 + k * 2.2, 0); geos.push(xf(rockify(new THREE.BoxGeometry(2.7, 2.15, 2.9, 2, 2, 2), 0.1, 0.9, 70 + k + s * 9), { x: p.x, y: p.y, z: p.z, ry: yaw + (rr() - 0.5) * 0.05 })); }
      for (const hh of [3.3, 8.6]) { const p = P(s * HW, hh, 0); iron.push(xf(new THREE.BoxGeometry(2.95, 0.36, 3.15), { x: p.x, y: p.y, z: p.z, ry: yaw })); }
      const rp = P(s * HW, PH * 0.5, 1.62); runes.push(xf(new THREE.PlaneGeometry(1.1, 7), { x: rp.x, y: rp.y, z: rp.z, ry: yaw }));
      const rb = P(s * HW, PH * 0.5, -1.62); runes.push(xf(new THREE.PlaneGeometry(1.1, 7), { x: rb.x, y: rb.y, z: rb.z, ry: yaw + Math.PI }));
      const pb = P(s * HW, 0, 0); col(ctx, pb.x, pb.z, 2.0, PH + AR + 2);
      // 기둥을 감고 아치로 올라가는 가시덩굴
      const pts: THREE.Vector3[] = []; for (let k = 0; k <= 16; k++) { const t = k / 16, a = t * TAU * 2.2 + (s > 0 ? 1 : 0); pts.push(P(s * HW + Math.cos(a) * 1.75, 0.2 + t * PH, Math.sin(a) * 1.85)); }
      for (let k = 1; k <= 6; k++) { const u = (k / 6) * Math.PI * 0.55, a = s < 0 ? Math.PI - u : u, rr2 = AR + 1.35; pts.push(P(Math.cos(a) * rr2, PH + 0.9 + Math.sin(a) * rr2, (k % 2 ? 1 : -1) * 1.5)); } // 아치 등을 타고 꼭대기 쪽으로
      vines.push(sweep(pts, (t) => 0.2 * (1 - t * 0.5), 6, 120));
      const c2 = new THREE.CatmullRomCurve3(pts); for (let k = 0; k < 70; k++) { const q = c2.getPointAt(k / 70); thorns.push({ x: q.x, y: q.y, z: q.z, s: 0.5 + rr() * 0.4, rx: rr() * TAU, ry: rr() * TAU, rz: rr() * TAU }); }
    }
    // 아치(쐐기돌 11개) + 쐐기돌 룬 + 바깥쪽 쇠 가시
    const NV = 11;
    for (let k = 0; k < NV; k++) {
      const a = Math.PI - (k + 0.5) / NV * Math.PI, c = P(Math.cos(a) * AR, PH + 0.9 + Math.sin(a) * AR, 0), key = k === (NV - 1) / 2;
      // 쐐기돌: 로컬 y(두께)가 아치 반지름 방향을 향하도록 rz 회전(Euler YXZ → 관문 방향 yaw 적용)
      geos.push(xf(rockify(new THREE.BoxGeometry(2.0, key ? 3.2 : 2.5, key ? 3.3 : 2.9, 2, 2, 2), 0.08, 0.9, 90 + k), { x: c.x, y: c.y, z: c.z, ry: yaw, rz: a - Math.PI / 2 }));
      const o = P(Math.cos(a) * (AR + 1.7), PH + 0.9 + Math.sin(a) * (AR + 1.7), 0); spikes.push({ x: o.x, y: o.y, z: o.z, s: 1, sy: 1.6 + rr() * 0.8, rx: 0, ry: yaw, rz: a - Math.PI / 2 });
      if (key) for (const sz of [1, -1]) { const kp = P(0, PH + 0.9 + AR, sz * 1.7); runes.push(xf(new THREE.PlaneGeometry(1.4, 2.2), { x: kp.x, y: kp.y, z: kp.z, ry: yaw + (sz > 0 ? 0 : Math.PI) })); }
    }
    for (let k = 0; k < 6; k++) { const lx = (rr() - 0.5) * 22, lz = 4 + rr() * 8 * (rr() < 0.5 ? -1 : 1), p = P(lx, 0, lz); if (Math.abs(lx) < 3) continue; const s = 0.8 + rr() * 0.7; geos.push(xf(rockify(new THREE.BoxGeometry(2.4, 2.0, 2.6, 2, 2, 2), 0.14, 0.9, 120 + k), { x: p.x, y: gy(p.x, p.z) + 0.5 * s, z: p.z, s, ry: rr() * TAU, rx: (rr() - 0.5) * 0.6 })); col(ctx, p.x, p.z, 1.6 * s, 1.5 * s, true); }
    group.add(mesh(merge(geos), brick));
    group.add(mesh(merge(iron), ironM));
    const spikeGeo = new THREE.ConeGeometry(0.32, 1.6, 6).translate(0, 0.8, 0); group.add(inst(spikeGeo, ironM, spikes));
    group.add(mesh(merge(runes), runeMat(0x6a71, "column", 7), false));
    const vineM = texMat("bark", ["#3d3a24", "#1c1a10", "#5e5a38"], 84, aniso, { roughness: 0.9 });
    group.add(mesh(merge(vines), vineM));
    group.add(inst(new THREE.ConeGeometry(0.09, 0.55, 5).translate(0, 0.27, 0), vineM, thorns, false));
    const kp = P(0, PH + AR, 0); embers(ctx, V3(kp.x, gy0 + 1, kp.z), 60, new THREE.Color(0.6, 2.3, 0.9), 16, 7, 0.45);
  }
  // ── 쓰러진 거상(옆으로 누운 투구 · 부서진 흉갑 · 비스듬히 꽂힌 대검 · 받침대 잔해) ──
  {
    const F = S.fallen, y = gy(F.x, F.z), st: THREE.BufferGeometry[] = [], dk: THREE.BufferGeometry[] = [];
    greatHelm(st, dk, { x: F.x - 6, y: y + 2.9, z: F.z + 2, s: 2.1, rz: Math.PI / 2 - 0.25, ry: 0.7 });
    st.push(xf(lathe([[2.1, 0], [2.3, 1.2], [2.42, 2.4], [2.3, 3.4], [1.85, 4.2], [1.15, 4.7]], 30).scale(1, 1, 0.78), { x: F.x + 5, y: y + 1.2, z: F.z - 3, s: 1.9, rz: Math.PI / 2 + 0.2, ry: -0.5 }));
    greatSword(st, 9, { x: F.x + 1, y: y + 6.0, z: F.z + 9, s: 1.7, rx: 0.45, rz: -0.25 });
    col(ctx, F.x + 1.4, F.z + 7.4, 1.1, 6); // 비스듬히 박힌 칼날(땅에 들어가는 쪽)
    for (let k = 0; k < 9; k++) { const a = k / 9 * TAU, d = 9 + rng() * 6, x = F.x + Math.cos(a) * d, z = F.z + Math.sin(a) * d, s = 0.7 + rng() * 1.1; st.push(xf(rockify(new THREE.BoxGeometry(2.6, 1.8, 2.4, 2, 2, 2), 0.16, 0.8, 130 + k), { x, y: gy(x, z) + 0.4 * s, z, s, ry: rng() * TAU, rx: (rng() - 0.5) * 0.7 })); col(ctx, x, z, 1.6 * s, 1.3 * s, true); }
    group.add(mesh(merge(st), statueStone)); if (dk.length) group.add(mesh(merge(dk), darkGap, false));
    col(ctx, F.x - 6, F.z + 2, 4.6, 5.2, true); col(ctx, F.x - 2.5, F.z + 4.5, 3.2, 4.6, true); col(ctx, F.x + 5, F.z - 3, 4.6, 4.4, true); col(ctx, F.x + 9, F.z - 6, 3.2, 3.8, true);
    col(ctx, F.x + 1, F.z + 9, 1.1, 8);
    hang(F.x - 6, y + 5.5, F.z + 2, 2.2); hang(F.x + 5, y + 4.6, F.z - 3, 2);
  }
  // ── 숲의 거목(바깥 고리 숲 + 초지 가장자리 몇 그루) + 잎 다발 수관 ──────────
  const leaves: InstSpec[] = [];
  {
    const bark = mossify(texMat("bark", ["#5a5246", "#2a251e", "#867a68"], 85, aniso, { roughness: 0.95 }), 0.5, 0x3e5a26), wood: THREE.BufferGeometry[] = [];
    // 바깥 고리 = 거목 숲 / 초지 가장자리(44~72m) = 중간 키 나무(빈 초원과 숲을 잇는 층)
    const spots = [...scatterPts(ctx, rng, 44, 74, ctx.arena - 4, 6).map((p) => ({ ...p, big: true })), ...scatterPts(ctx, rng, 20, 44, 72, 7).map((p) => ({ ...p, big: false }))];
    for (const p of spots) {
      const H = p.big ? 22 + rng() * 11 : 13 + rng() * 7, y = gy(p.x, p.z), ry = rng() * TAU, tr = forestTree(rng, H), cr = Math.cos(ry), sr = Math.sin(ry);
      for (const g of tr.wood) wood.push(xf(g, { x: p.x, y, z: p.z, ry }));
      for (const tp of tr.tips) {
        const cx = p.x + tp.x * cr + tp.z * sr, cz = p.z - tp.x * sr + tp.z * cr, cyy = y + tp.y, n = 9 + Math.floor(rng() * 5), R = H * 0.13;
        for (let k = 0; k < n; k++) { const a = rng() * TAU, d = Math.sqrt(rng()) * R; leaves.push({ x: cx + Math.cos(a) * d, y: cyy + (rng() - 0.35) * R * 0.75, z: cz + Math.sin(a) * d, s: 4.4 + rng() * 2.8, rx: -Math.PI / 2 + (rng() - 0.5) * 1.3, ry: rng() * TAU, rz: rng() * TAU }); }
      }
      col(ctx, p.x, p.z, tr.R * 1.5 + 0.35, H);
    }
    group.add(mesh(merge(wood), bark));
    const leafM = canopyCut(new THREE.MeshStandardMaterial({ map: leafTex(0x1eaf, aniso), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.82, metalness: 0 }), ctx.focus);
    noOut(leafM);
    const lim = inst(new THREE.PlaneGeometry(1, 1), leafM, leaves, true), lc = new THREE.Color();
    for (let i = 0; i < leaves.length; i++) { const v = 0.78 + rng() * 0.42; lc.setRGB(v * (0.92 + rng() * 0.12), v, v * (0.85 + rng() * 0.1)); lim.setColorAt(i, lc); }
    if (lim.instanceColor) lim.instanceColor.needsUpdate = true;
    group.add(lim);
  }
  // ── 이끼 바위 · 쓰러진 석판 · 쓰러진 통나무 ────────────────────────────
  {
    const rocks = [0, 1, 2].map((k) => rockify(new THREE.IcosahedronGeometry(1, 3), 0.22, 1.2, 140 + k * 7));
    const lists: InstSpec[][] = [[], [], []];
    for (const p of scatterPts(ctx, rng, 30, 26, ctx.arena - 12, 4)) {
      const k = Math.floor(rng() * 3), s = 1.1 + rng() * 2.2, sx = 1 + rng() * 0.5, sy = 0.55 + rng() * 0.35, sz = 0.9 + rng() * 0.4;
      lists[k].push({ x: p.x, y: gy(p.x, p.z) - s * 0.25, z: p.z, s, sx, sy, sz, ry: rng() * TAU });
      col(ctx, p.x, p.z, s * Math.max(sx, sz) * 0.92, s * (sy - 0.25), true); // 실제 윗면 높이(묻힌 깊이 제외) · 가장 긴 반지름
    }
    const boulderM = mossify(texMat("stone", ["#7e8078", "#40433c", "#a8aa9e"], 86, aniso, { roughness: 0.95 }), 0.95);
    lists.forEach((l, k) => { if (l.length) group.add(inst(rocks[k], boulderM, l)); });
    const slab = rockify(new THREE.BoxGeometry(5, 0.8, 2.8, 5, 1, 3), 0.1, 0.8, 150), sl: InstSpec[] = [];
    for (const p of scatterPts(ctx, rng, 16, 18, 96, 4)) { const s = 0.7 + rng() * 0.6; sl.push({ x: p.x, y: gy(p.x, p.z) + 0.25 * s, z: p.z, s, ry: rng() * TAU, rz: (rng() - 0.5) * 0.5, rx: (rng() - 0.5) * 0.3 }); col(ctx, p.x, p.z, 2.4 * s, 0.9 * s + 0.2, true); }
    group.add(inst(slab, greyStone, sl));
    const logs: THREE.BufferGeometry[] = [], logM = mossify(texMat("bark", ["#4e4434", "#221d16", "#76694f"], 87, aniso, { roughness: 0.96 }), 0.8, 0x3f5c26);
    for (const p of scatterPts(ctx, rng, 7, 34, ctx.arena - 18, 6)) {
      const a = rng() * TAU, L = 9 + rng() * 7, r = 0.75 + rng() * 0.45, pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 4; k++) { const t = k / 4 - 0.5, x = p.x + Math.cos(a) * t * L, z = p.z + Math.sin(a) * t * L; pts.push(V3(x, gy(x, z) + r * 0.7, z)); }
      logs.push(sweep(pts, (t, ang) => r * (1 + 0.07 * Math.sin(ang * 5 + t * 9)) * (t > 0.92 ? 0.9 : 1), 12, 24));
      for (const q of [pts[0], pts[2], pts[4]]) col(ctx, q.x, q.z, r * 1.25 + 0.25, r * 1.6, true);
      col(ctx, (pts[0].x + pts[2].x) / 2, (pts[0].z + pts[2].z) / 2, r * 1.25 + 0.25, r * 1.6, true); col(ctx, (pts[2].x + pts[4].x) / 2, (pts[2].z + pts[4].z) / 2, r * 1.25 + 0.25, r * 1.6, true);
    }
    group.add(mesh(merge(logs), logM));
  }
  // ── 숲속 연못(수면 · 수련잎 · 갈대) ────────────────────────────────
  {
    const P = S.pond, w = new THREE.Mesh(new THREE.CircleGeometry(P.r + 9, 64), pondMat(T, P)); w.rotation.x = -Math.PI / 2; w.position.set(P.x, POND_Y, P.z); w.renderOrder = 1; group.add(w);
    const pads: InstSpec[] = []; for (let k = 0; k < 34; k++) { const a = rng() * TAU, d = Math.sqrt(rng()) * (P.r - 1.5); pads.push({ x: P.x + Math.cos(a) * d, y: POND_Y + 0.03, z: P.z + Math.sin(a) * d, s: 0.55 + rng() * 0.6, ry: rng() * TAU }); }
    group.add(inst(new THREE.CircleGeometry(1, 16, 0.35, TAU - 0.7).rotateX(-Math.PI / 2), std(0x3c6a2c, { roughness: 0.55, side: THREE.DoubleSide }), pads, false));
    const reeds: InstSpec[] = []; for (let k = 0; k < 260; k++) { const a = rng() * TAU, d = P.r - 1 + rng() * 5; if (vn(Math.cos(a) * 3 + 4, Math.sin(a) * 3) < 0.4) continue; const x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d; reeds.push({ x, y: Math.max(gy(x, z), POND_Y) - 0.1, z, s: 1, sx: 0.8 + rng() * 0.5, sy: 1.5 + rng() * 1.3, sz: 0.8 + rng() * 0.5, rx: (rng() - 0.5) * 0.2, rz: (rng() - 0.5) * 0.2 }); }
    group.add(inst(new THREE.ConeGeometry(0.05, 1, 4).translate(0, 0.5, 0), std(0x6f7a3c, { roughness: 0.9 }), reeds, false));
  }
  // ── 들꽃(라벤더) 군락 · 숲 고사리 ─────────────────────────────────
  {
    const cross = (w: number, h: number) => merge([new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0).rotateY(Math.PI / 2)]);
    const lav: InstSpec[] = [];
    for (let k = 0; k < 9000 && lav.length < 3400; k++) {
      const a = rng() * TAU, r = 9 + Math.sqrt(rng()) * 92, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (fbm(x * 0.04 - 11, z * 0.04 + 6, 2) < 0.56 || field.water(x, z) || field.reserved(x, z, 1)) continue;
      lav.push({ x, y: gy(x, z) - 0.05, z, s: 0.75 + rng() * 0.6, ry: rng() * TAU });
    }
    const lavT = lavenderTex(0x1a7); // 그늘에서도 꽃빛이 죽지 않게 꽃 텍스처를 약한 자체광으로 한 번 더(블룸 임계 아래)
    group.add(inst(cross(1.1, 1.0), noOut(new THREE.MeshStandardMaterial({ map: lavT, emissiveMap: lavT, emissive: 0xffffff, emissiveIntensity: 0.16, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 })), lav, false));
    const fern = merge(Array.from({ length: 6 }, (_, i) => { const g = new THREE.PlaneGeometry(0.42, 1.5, 1, 4).translate(0, 0.75, 0), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const t = p.getY(k) / 1.5; p.setZ(k, -t * t * 0.55); } g.computeVertexNormals(); return g.rotateX(-0.75).rotateY(i / 6 * TAU); }));
    const ferns: InstSpec[] = [];
    for (let k = 0; k < 4000 && ferns.length < 950; k++) { const a = rng() * TAU, r = 58 + Math.sqrt(rng()) * (ctx.arena - 60), x = Math.cos(a) * r, z = Math.sin(a) * r; if (field.water(x, z) || field.reserved(x, z, 0)) continue; ferns.push({ x, y: gy(x, z) - 0.05, z, s: 0.9 + rng() * 0.9, ry: rng() * TAU }); }
    group.add(inst(fern, noOut(new THREE.MeshStandardMaterial({ map: fernTex(0xfe2), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 })), ferns, false));
  }
  if (hanging.length) group.add(mesh(merge(hanging), mossMat(0x4a5e32), false));
  // ── 빛줄기(햇살이 숲 틈으로) · 지면 안개 · 떠다니는 빛가루 ─────────────────
  for (const [x, z] of [[-30, -40], [36, -70], [-62, 12], [24, 34], [-22, 92], [92, -8], [-98, -62], [52, 100], [8, -24]] as [number, number][]) {
    const y = gy(x, z), m = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 7.5, 86, 22, 1, true), veilMat(T, new THREE.Color(1.18, 1.14, 0.96), 0.065, 2, 0.7, 0.4, true));
    m.position.set(x - 10, y + 40, z - 6); m.rotation.set(0.14, 0, 0.3); group.add(m);
    embers(ctx, V3(x, y, z), 30, new THREE.Color(1.6, 1.5, 1.0), 26, 6, 0.32);
  }
  mist(ctx, T, 0xc4d2c6, 0.3, 1.1);
}

// ── 1. 황금 사막 ─────────────────────────────────────────────────────────────
function saguaro(rng: () => number, H: number): THREE.BufferGeometry[] {
  const R = H * 0.075, ribs = 14, rib = (a: number) => 1 + 0.07 * Math.pow(Math.abs(Math.cos(a * ribs / 2)), 0.6);
  const out: THREE.BufferGeometry[] = [];
  const lean = (rng() - 0.5) * 0.08;
  out.push(sweep([V3(0, -1, 0), V3(H * lean * 0.3, H * 0.35, 0), V3(H * lean, H * 0.75, 0), V3(H * lean * 1.1, H, 0)], (t, a) => R * rib(a) * (t > 0.93 ? Math.sqrt(Math.max(0, 1 - (t - 0.93) / 0.07)) * 0.9 + 0.1 : 1), 28, 40));
  const arms = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < arms; i++) {
    const a = rng() * TAU, y0 = H * (0.35 + rng() * 0.25), out1 = H * (0.16 + rng() * 0.08), up = H * (0.22 + rng() * 0.2), ca = Math.cos(a), sa = Math.sin(a), r = R * (0.62 + rng() * 0.12);
    out.push(sweep([V3(ca * R * 0.3, y0, sa * R * 0.3), V3(ca * out1 * 0.7, y0 + up * 0.02, sa * out1 * 0.7), V3(ca * out1, y0 + up * 0.25, sa * out1), V3(ca * out1 * 1.03, y0 + up, sa * out1 * 1.03)],
      (t, ang) => r * rib(ang) * (t > 0.9 ? Math.sqrt(Math.max(0, 1 - (t - 0.9) / 0.1)) * 0.85 + 0.15 : 1), 20, 26));
  }
  return out;
}
function desert(ctx: StageCtx, T: THREE.IUniform) {
  const { field, group, aniso } = ctx, S = SITES[1], rng = mulberry(0xde5e17), gy = (x: number, z: number) => field.height(x, z);
  const sand = texMat("brick", ["#c9a46a", "#8f6a3e", "#e8cc94"], 11, aniso, { roughness: 0.95 }, 2);
  const sandRock = texMat("stone", ["#b88d5c", "#7a5534", "#dcb983"], 12, aniso, { roughness: 0.95 });
  // 거대 선인장 숲(원경 거목 + 중경) — 한 재질로 병합
  const cactusGeos: THREE.BufferGeometry[] = [];
  const cacMat = texMat("bark", ["#56753a", "#2f4620", "#86a35a"], 13, aniso, { roughness: 0.75 });
  const giants: { x: number; z: number; h: number }[] = [
    { x: S.cactusA.x, z: S.cactusA.z, h: 30 }, { x: S.cactusB.x, z: S.cactusB.z, h: 26 }, { x: 108, z: 22, h: 24 }, { x: -40, z: 104, h: 28 }, { x: 30, z: 112, h: 22 }, { x: -96, z: 70, h: 24 },
  ];
  for (const p of scatterPts(ctx, rng, 16, 34, ctx.arena - 18, 6)) giants.push({ ...p, h: 8 + rng() * 7 });
  for (const g of giants) {
    const y = gy(g.x, g.z) - 0.6, ry = rng() * TAU;
    for (const geo of saguaro(rng, g.h)) cactusGeos.push(xf(geo, { x: g.x, y, z: g.z, ry }));
    col(ctx, g.x, g.z, g.h * 0.085 + 0.4, g.h);
  }
  group.add(mesh(merge(cactusGeos), cacMat));
  // 선인장 꽃(정수리)
  const flower = std(0xf2a6c0, { emissive: 0x7a2040, emissiveIntensity: 0.4, roughness: 0.6 });
  group.add(inst(new THREE.IcosahedronGeometry(0.5, 0), flower, giants.map((g) => ({ x: g.x, y: gy(g.x, g.z) + g.h * 0.995, z: g.z, s: g.h * 0.035 }))));

  // 반쯤 묻힌 거수 해골(척추 + 갈비뼈 아치 + 두개골 + 뿔)
  {
    const B = S.bones, bone = texMat("bone", ["#e8dcc0", "#a89676", "#fff6e0"], 14, aniso, { roughness: 0.7 });
    const geos: THREE.BufferGeometry[] = [], yaw = 0.7, cy = Math.cos(yaw), sy = Math.sin(yaw);
    const at = (u: number, h: number, w: number) => V3(B.x + cy * u - sy * w, gy(B.x + cy * u - sy * w, B.z + sy * u + cy * w) + h, B.z + sy * u + cy * w);
    const spine: THREE.Vector3[] = []; for (let i = 0; i <= 12; i++) { const u = -26 + i * 4.2; spine.push(at(u, 2.6 + Math.sin(i / 12 * Math.PI) * 4 - (i > 9 ? (i - 9) * 1.6 : 0), 0)); }
    geos.push(sweep(spine, (t) => 1.3 * (1 - t * 0.55), 10, 60));
    for (let i = 1; i < 12; i++) { const c = spine[i], v = rockify(new THREE.DodecahedronGeometry(1.9 - i * 0.07, 1), 0.25, 0.9, i); geos.push(xf(v, { x: c.x, y: c.y + 0.9, z: c.z, sy: 1.5 })); }
    for (let i = 2; i < 10; i++) {
      const u = -26 + i * 4.2, span = 9 + Math.sin(i / 10 * Math.PI) * 4, h0 = spine[i].y - gy(spine[i].x, spine[i].z);
      for (const side of [-1, 1]) {
        const pts = [at(u, h0, 0), at(u + 0.6, h0 + 3.2, side * span * 0.45), at(u + 1.2, h0 + 1.2, side * span * 0.9), at(u + 1.6, -2.5, side * span)];
        geos.push(sweep(pts, (t) => 0.62 * (1 - t * 0.55), 8, 24));
      }
    }
    const sk = at(30, 3.2, 0), skull = rockify(new THREE.SphereGeometry(5, 20, 14), 0.5, 0.35, 3);
    geos.push(xf(skull, { x: sk.x, y: sk.y, z: sk.z, sx: 1.5, sy: 0.85, sz: 1.0, ry: -yaw }));
    const snout = rockify(new THREE.ConeGeometry(3.4, 9, 14, 3), 0.35, 0.4, 5);
    const sn = at(37, 2.0, 0); geos.push(xf(snout, { x: sn.x, y: sn.y, z: sn.z, rz: Math.PI / 2, ry: -yaw + Math.PI, sy: 1, sx: 0.8 }));
    for (const side of [-1, 1]) { const b0 = at(28, 6.5, side * 3), b1 = at(24, 13, side * 9), b2 = at(16, 16, side * 10), b3 = at(12, 13, side * 8); geos.push(sweep([b0, b1, b2, b3], (t) => 1.1 * (1 - t * 0.9), 10, 30)); }
    const g = merge(geos); group.add(mesh(g, bone));
    const sock = std(0x1a0f08, { emissive: 0xffa030, emissiveIntensity: 2.2 });
    for (const side of [-1, 1]) { const e = at(31.5, 4.6, side * 3.1); const m = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), sock); m.position.copy(e); group.add(m); }
    for (let i = 0; i < 12; i += 2) col(ctx, spine[i].x, spine[i].z, 2.4, spine[i].y - gy(spine[i].x, spine[i].z) + 1.5, true);
    col(ctx, sk.x, sk.z, 6.5, 7);
  }
  // 모래에 잠긴 신전 유적(부러진 홈기둥 · 기울어진 석판 · 금빛 상형문자 오벨리스크 · 쓰러진 기둥 드럼)
  {
    const R = S.ruins, geos: THREE.BufferGeometry[] = [], rr = mulberry(0x51e);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * TAU, x = R.x + Math.cos(a) * 15, z = R.z + Math.sin(a) * 11, y = gy(x, z) - 0.8, h = 4 + rr() * 9;
      const fl = new THREE.CylinderGeometry(1.3, 1.45, h, 20, 6); const p = fl.attributes.position;
      for (let k = 0; k < p.count; k++) { const ang = Math.atan2(p.getZ(k), p.getX(k)), f = 1 - 0.06 * Math.pow(Math.abs(Math.cos(ang * 5)), 4); p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); if (p.getY(k) > h / 2 - 0.01) p.setY(k, p.getY(k) - rr() * 1.6); }
      fl.computeVertexNormals(); geos.push(xf(fl, { x, y: y + h / 2, z, rx: (rr() - 0.5) * 0.12, rz: (rr() - 0.5) * 0.12 }));
      geos.push(xf(new THREE.BoxGeometry(3.4, 0.9, 3.4), { x, y: y + 0.45, z }));
      if (h > 9) geos.push(xf(new THREE.BoxGeometry(3.6, 1.1, 3.6), { x, y: y + h - 0.6, z, ry: rr() }));
      col(ctx, x, z, 1.7, h);
    }
    for (let i = 0; i < 6; i++) { const x = R.x + (rr() - 0.5) * 26, z = R.z + (rr() - 0.5) * 20; geos.push(xf(rockify(new THREE.BoxGeometry(7, 1.2, 4, 4, 1, 3), 0.18, 0.4, i), { x, y: gy(x, z) + 0.2, z, ry: rr() * TAU, rx: (rr() - 0.5) * 0.5, rz: 0.3 + rr() * 0.4 })); col(ctx, x, z, 3.2, 1.8, true); }
    for (let i = 0; i < 5; i++) { const x = R.x + (rr() - 0.5) * 22, z = R.z + (rr() - 0.5) * 18; geos.push(xf(new THREE.CylinderGeometry(1.35, 1.35, 2.2, 18), { x, y: gy(x, z) + 0.9, z, rz: Math.PI / 2, ry: rr() * TAU })); col(ctx, x, z, 1.6, 2.1, true); }
    const ob = { x: R.x + 2, z: R.z - 2 }; const oy = gy(ob.x, ob.z);
    geos.push(xf(new THREE.CylinderGeometry(1.2, 2.2, 18, 4, 1), { x: ob.x, y: oy + 9, z: ob.z, ry: Math.PI / 4, rz: 0.12 }));
    geos.push(xf(new THREE.ConeGeometry(1.25, 2.4, 4), { x: ob.x + 1.1, y: oy + 19.1, z: ob.z, ry: Math.PI / 4, rz: 0.12 }));
    group.add(mesh(merge(geos), sandRock));
    const glyph = std(0x3a2a10, { emissive: 0xffb43a, emissiveIntensity: 2.4 });
    const gl: THREE.BufferGeometry[] = []; for (let k = 0; k < 7; k++) gl.push(xf(new THREE.BoxGeometry(0.5, 0.9, 2.7 - k * 0.18), { x: ob.x + 1.55 - k * 0.12 + (3 + k * 2) * 0.12, y: oy + 3 + k * 2, z: ob.z, rz: 0.12 }));
    group.add(mesh(merge(gl), glyph, false));
    col(ctx, ob.x, ob.z, 2.6, 18);
  }
  // 계단 피라미드(벽돌 사암 · 침식 · 입구 · 금빛 갓돌 + 하늘로 솟는 빛)
  {
    const P = S.pyramid, y0 = gy(P.x, P.z) - 0.4, geos: THREE.BufferGeometry[] = [], L = 9, base = 46, step = 4.2, rr = mulberry(0x9a7);
    for (let i = 0; i < L; i++) {
      const s = base * (1 - i / (L + 1)), b = new THREE.BoxGeometry(s, step, s, 1, 1, 1);
      const uv = b.attributes.uv; for (let k = 0; k < uv.count; k++) { const top = k >= 8 && k < 16; uv.setXY(k, uv.getX(k) * s / 6, uv.getY(k) * (top ? s : step) / 6); } // 벽돌 크기 일정
      geos.push(xf(b, { x: P.x, y: y0 + step * (i + 0.5), z: P.z }));
      for (let k = 0; k < 3; k++) { const a = rr() * TAU, d = s * 0.5; geos.push(xf(rockify(new THREE.BoxGeometry(3, 2, 3), 0.3, 0.5, i * 7 + k), { x: P.x + Math.cos(a) * d, y: y0 + step * (i + 1) - 0.3, z: P.z + Math.sin(a) * d, ry: rr() })); }
    }
    geos.push(xf(new THREE.BoxGeometry(8, 9, 6), { x: P.x, y: y0 + 4.5, z: P.z + base / 2 })); // 입구 돌출부
    group.add(mesh(merge(geos), sand));
    const door = std(0x050302, { roughness: 1 }); const dm = new THREE.Mesh(new THREE.BoxGeometry(3.6, 6, 0.6), door); dm.position.set(P.x, y0 + 3, P.z + base / 2 + 3.05); group.add(dm);
    const capMat = std(0xffd27a, { emissive: 0xffa82a, emissiveIntensity: 1.6, metalness: 0.6, roughness: 0.25 });
    const topY = y0 + step * L; const cap = mesh(new THREE.ConeGeometry(4.2, 6, 4), capMat); cap.position.set(P.x, topY + 3, P.z); cap.rotation.y = Math.PI / 4; group.add(cap);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.2, 120, 16, 1, true), veilMat(T, new THREE.Color(1.8, 1.2, 0.5), 0.35, 2, 0.6, 1, true));
    beam.position.set(P.x, topY + 66, P.z); group.add(beam);
    col(ctx, P.x, P.z, base * 0.52, step * L, true);
  }
  // 모래폭풍 벽(맵 가장자리) + 회오리 2개
  const storm = new THREE.Mesh(new THREE.CylinderGeometry(ctx.arena + 6, ctx.arena + 26, 90, 96, 1, true), veilMat(T, new THREE.Color(0.86, 0.68, 0.42), 0.95, 1, 1, 1));
  storm.position.y = 30; storm.renderOrder = 2; group.add(storm);
  for (const [dx, dz] of [[70, -10], [-56, -64]]) {
    const y = gy(dx, dz), tw = new THREE.Mesh(new THREE.CylinderGeometry(9, 1.2, 40, 32, 1, true), veilMat(T, new THREE.Color(0.9, 0.74, 0.5), 0.85, 1, 0.35, 3));
    tw.position.set(dx, y + 20, dz); group.add(tw); ctx.anim.push((_t, dt) => { tw.rotation.y += dt * 2.4; });
  }
}

// ── 2. 설원 빙하 ────────────────────────────────────────────────────────────
function icicles(list: { x: number; y: number; z: number; len: number }[], mat: THREE.Material): THREE.InstancedMesh {
  const geo = new THREE.ConeGeometry(0.28, 1, 6); geo.rotateX(Math.PI); geo.translate(0, -0.5, 0); // 밑동 y=0, 끝 y=-1(아래로 늘어짐)
  return inst(geo, mat, list.map((p) => ({ x: p.x, y: p.y, z: p.z, s: p.len * 0.5, sy: 2 })), false);
}
function snow(ctx: StageCtx, T: THREE.IUniform) {
  const { field, group, aniso } = ctx, S = SITES[2], rng = mulberry(0x5a0e), gy = (x: number, z: number) => field.height(x, z);
  const stone = texMat("brick", ["#8e9aa8", "#56606e", "#c4d0dc"], 21, aniso, { roughness: 0.85 }, 1);
  const rock = texMat("stone", ["#7f8b99", "#4c5664", "#b8c6d4"], 22, aniso, { roughness: 0.9 });
  const snowCap = std(0xf4f8ff, { roughness: 0.75 });
  const ice = noOut(new THREE.MeshStandardMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.62, roughness: 0.08, metalness: 0.05, emissive: 0x2a6a8a, emissiveIntensity: 0.35 }));
  const ic: { x: number; y: number; z: number; len: number }[] = [];
  // 얼어붙은 성채 — 성벽 + 관문 + 원형 탑 + 본성(눈 덮개 · 고드름)
  {
    const C = S.citadel, y0 = gy(C.x, C.z) - 1, geos: THREE.BufferGeometry[] = [], caps: THREE.BufferGeometry[] = [];
    const wallZ = C.z + 18, H = 15;
    for (const [x0, x1] of [[-34, -5], [5, 34]] as [number, number][]) {
      const w = x1 - x0, cx = C.x + (x0 + x1) / 2;
      const b = new THREE.BoxGeometry(w, H, 4.5); const uv = b.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * w / 5, uv.getY(k) * H / 5);
      geos.push(xf(b, { x: cx, y: y0 + H / 2, z: wallZ }));
      for (let m = x0 + 1.4; m < x1; m += 3.2) { geos.push(xf(new THREE.BoxGeometry(1.8, 2, 4.8), { x: C.x + m, y: y0 + H + 1, z: wallZ })); caps.push(xf(new THREE.BoxGeometry(2.0, 0.5, 5.0), { x: C.x + m, y: y0 + H + 2.2, z: wallZ })); }
      for (let m = x0 + 0.6; m < x1; m += 0.9) ic.push({ x: C.x + m, y: y0 + H - 0.2, z: wallZ + 2.4, len: 1 + rng() * 3.2 });
      col(ctx, cx - w / 4, wallZ, w / 4 + 1, H); col(ctx, cx + w / 4, wallZ, w / 4 + 1, H);
    }
    // 관문 아치
    geos.push(xf(new THREE.BoxGeometry(12, 5, 5), { x: C.x, y: y0 + H - 2.5, z: wallZ }));
    const arch = new THREE.TorusGeometry(5, 1.2, 8, 20, Math.PI); geos.push(xf(arch, { x: C.x, y: y0 + H - 5.5, z: wallZ + 2.2 }));
    // 탑
    for (const [tx, tz, th] of [[-36, 18, 26], [36, 18, 24], [-26, -8, 32], [26, -8, 30]] as [number, number, number][]) {
      const x = C.x + tx, z = C.z + tz, b = gy(x, z) - 1, R = 5.2;
      const cyl = new THREE.CylinderGeometry(R, R * 1.12, th, 24, 4); const uv = cyl.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 6, uv.getY(k) * th / 5);
      geos.push(xf(cyl, { x, y: b + th / 2, z }));
      for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; geos.push(xf(new THREE.BoxGeometry(1.8, 2.2, 1.4), { x: x + Math.cos(a) * R, y: b + th + 1.1, z: z + Math.sin(a) * R, ry: -a })); ic.push({ x: x + Math.cos(a) * (R + 0.5), y: b + th - 0.3, z: z + Math.sin(a) * (R + 0.5), len: 2 + rng() * 4 }); }
      caps.push(xf(new THREE.CylinderGeometry(R * 0.95, R * 0.95, 0.8, 24), { x, y: b + th + 0.2, z }));
      const roof = new THREE.ConeGeometry(R * 1.15, th * 0.45, 24); caps.push(xf(roof, { x, y: b + th + th * 0.225 + 0.6, z }));
      col(ctx, x, z, R + 0.6, th);
    }
    // 본성
    const kx = C.x, kz = C.z - 12, kb = gy(kx, kz) - 1;
    const keep = new THREE.BoxGeometry(22, 34, 16); const uv = keep.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 4, uv.getY(k) * 6);
    geos.push(xf(keep, { x: kx, y: kb + 17, z: kz }));
    caps.push(xf(new THREE.ConeGeometry(15, 12, 4), { x: kx, y: kb + 40, z: kz, ry: Math.PI / 4, sz: 0.75 }));
    for (let m = -10; m <= 10; m += 1.1) ic.push({ x: kx + m, y: kb + 33.6, z: kz + 8.3, len: 2 + rng() * 5 });
    col(ctx, kx, kz, 12, 34);
    group.add(mesh(merge(geos), stone)); group.add(mesh(merge(caps), snowCap));
    const win = std(0x0a1a28, { emissive: 0x6ad4ff, emissiveIntensity: 1.6 }); const wg: THREE.BufferGeometry[] = [];
    for (let r = 0; r < 3; r++) for (let c = -2; c <= 2; c++) wg.push(xf(new THREE.BoxGeometry(1.4, 2.6, 0.4), { x: kx + c * 4, y: kb + 12 + r * 7, z: kz + 8.1 }));
    group.add(mesh(merge(wg), win, false));
  }
  // 얼음에 갇힌 거대 기둥(홈기둥 + 주두 + 얼음 껍질 + 고드름)
  {
    const P = S.pillars, geos: THREE.BufferGeometry[] = [], sheaths: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU + 0.3, x = P.x + Math.cos(a) * 14, z = P.z + Math.sin(a) * 14, y = gy(x, z) - 0.5, broken = i % 3 === 2, h = broken ? 10 + rng() * 6 : 24 + rng() * 10;
      const c = new THREE.CylinderGeometry(2.2, 2.5, h, 24, 8); const p = c.attributes.position;
      for (let k = 0; k < p.count; k++) { const ang = Math.atan2(p.getZ(k), p.getX(k)), f = 1 - 0.07 * Math.pow(Math.abs(Math.cos(ang * 6)), 3); p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); if (broken && p.getY(k) > h / 2 - 0.01) p.setY(k, p.getY(k) - rng() * 2.2); }
      c.computeVertexNormals(); geos.push(xf(c, { x, y: y + h / 2, z }));
      geos.push(xf(new THREE.BoxGeometry(6, 1.6, 6), { x, y: y + 0.8, z }));
      if (!broken) { geos.push(xf(new THREE.CylinderGeometry(3.4, 2.4, 1.8, 24), { x, y: y + h + 0.9, z })); geos.push(xf(new THREE.BoxGeometry(7, 1.4, 7), { x, y: y + h + 2.5, z })); for (let k = 0; k < 14; k++) { const b = k / 14 * TAU; ic.push({ x: x + Math.cos(b) * 3.6, y: y + h + 1.7, z: z + Math.sin(b) * 3.6, len: 2 + rng() * 5 }); } }
      const sh = rockify(new THREE.CylinderGeometry(3.1, 3.6, h * 0.72, 18, 6), 0.55, 0.35, i); sheaths.push(xf(sh, { x, y: y + h * 0.36, z }));
      col(ctx, x, z, 3.4, h);
    }
    group.add(mesh(merge(geos), rock)); group.add(mesh(merge(sheaths), ice, false));
  }
  group.add(icicles(ic, ice));
  // 빙판 호수 + 호숫가 빙정 군락
  {
    const L = S.lake, lake = new THREE.Mesh(new THREE.CircleGeometry(L.r + 3, 64), iceLakeMat(T)); lake.rotation.x = -Math.PI / 2; lake.position.set(L.x, ICE_Y, L.z); lake.receiveShadow = true; lake.renderOrder = 1; group.add(lake);
    const shardMat = crystalMat(T, new THREE.Color(0.35, 0.7, 0.95), new THREE.Color(0.7, 1.4, 2.0), 0.6);
    const list: { x: number; y: number; z: number; s: number; sy: number; rx: number; ry: number; rz: number }[] = [];
    for (const p of ring(rng, L, 26, L.r + 2, L.r + 9)) list.push({ x: p.x, y: gy(p.x, p.z) - 0.4, z: p.z, s: 0.9 + rng() * 1.4, sy: 1, rx: (rng() - 0.5) * 0.7, ry: rng() * TAU, rz: (rng() - 0.5) * 0.7 });
    for (const p of scatterPts(ctx, rng, 30, 40, ctx.arena - 14, 3)) list.push({ x: p.x, y: gy(p.x, p.z) - 0.4, z: p.z, s: 0.7 + rng() * 1.6, sy: 1, rx: (rng() - 0.5) * 0.6, ry: rng() * TAU, rz: (rng() - 0.5) * 0.6 });
    group.add(inst(crystalGeo(1, 5), shardMat, list));
    list.forEach((p) => col(ctx, p.x, p.z, Math.max(0.6, p.s * 0.8), p.s * 4, true)); // 모든 빙정(작은 것은 점프로 올라섬)
  }
  // 지면 눈보라 안개층
  mist(ctx, T, 0xe4eef8, 0.32, 1.2); // 지면 눈보라
}

// ── 3. 용암 지역 ────────────────────────────────────────────────────────────
function lava(ctx: StageCtx, T: THREE.IUniform) {
  const { field, group, aniso } = ctx, S = SITES[3], rng = mulberry(0x1a7a), gy = (x: number, z: number) => field.height(x, z);
  // 용암 바다(전역 평면 — 지형이 파인 강/호수/분화구에서만 보임)
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(ctx.size, ctx.size, 1, 1), lavaMat(T, 1)); sea.rotation.x = -Math.PI / 2; sea.position.y = LAVA_Y; sea.renderOrder = 1; group.add(sea);
  const basalt = texMat("stone", ["#2c2422", "#120d0c", "#4a3c38"], 31, aniso, { roughness: 0.95, emissive: 0x000000 });
  // 화산: 분화구 용암 + 사면 용암류 + 연기 기둥 + 불티 분수 + 분화구 광원
  {
    const V = S.volcano, cy = gy(V.x, V.z);
    const crater = new THREE.Mesh(new THREE.CircleGeometry(9, 40), lavaMat(T, 1.1)); crater.rotation.x = -Math.PI / 2; crater.position.set(V.x, cy + 1.2, V.z); group.add(crater);
    const flowMat = lavaMat(T, 0.85, true);
    for (let i = 0; i < 5; i++) {
      const a0 = -Math.PI / 2 + (i - 2) * 0.55 + (rng() - 0.5) * 0.2; const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 22; k++) { const d = 10 + k * 2.6, a = a0 + Math.sin(k * 0.4 + i) * 0.12; const x = V.x + Math.cos(a) * d, z = V.z - Math.sin(a) * d; pts.push(V3(x, gy(x, z) + 0.25, z)); }
      const pos: number[] = [], uv: number[] = [], idx: number[] = [], w = 1.3;
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k], q = pts[Math.min(pts.length - 1, k + 1)], d = V3().subVectors(q, p).setY(0).normalize(), side = V3(-d.z, 0, d.x), ww = w * (1 + k * 0.05);
        for (const s of [-1, 1]) { const x = p.x + side.x * ww * s, z = p.z + side.z * ww * s; pos.push(x, gy(x, z) + 0.3, z); uv.push((s + 1) / 2, k / 4); }
        if (k < pts.length - 1) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      group.add(new THREE.Mesh(g, flowMat));
    }
    smoke(ctx, V3(V.x, cy + 2, V.z), 22, 0x2a2220, 26, 90, 10, 14, 0.85);
    smoke(ctx, V3(V.x, cy + 1, V.z), 8, 0xff7a30, 12, 18, 4, 3, 0.5);
    embers(ctx, V3(V.x, cy + 1, V.z), 260, new THREE.Color(3.2, 1.1, 0.2), 60, 14, 0.9);
  }
  // 용암 폭포(현무암 절벽 위에서 동쪽 강으로) + 증기 + 튀는 불꽃
  {
    const F = S.fall, rz = lavaRiverE(F.x), x = F.x, z = rz - 10, top = LAVA_Y + 22;
    const cliff = rockify(new THREE.BoxGeometry(26, 30, 14, 10, 10, 6), 1.6, 0.18, 4); group.add(mesh(xf(cliff, { x, y: top - 15 + 2, z: z - 7 }), basalt));
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(8, 24, 1, 12), lavaMat(T, 1.1, true)); fall.position.set(x, top - 12 + 1, z + 0.6); fall.rotation.z = Math.PI; group.add(fall); // uv.y 뒤집어 아래로 흐름
    const pool = new THREE.Mesh(new THREE.CircleGeometry(7, 32), veilMat(T, new THREE.Color(1.6, 0.6, 0.12), 0.5, 0, 6, 3, true)); pool.rotation.x = -Math.PI / 2; pool.position.set(x, LAVA_Y + 0.15, z + 4); group.add(pool);
    smoke(ctx, V3(x, LAVA_Y + 1, z + 4), 10, 0x8a7a74, 9, 24, 6, 6, 0.45);
    embers(ctx, V3(x, LAVA_Y + 0.5, z + 4), 90, new THREE.Color(3, 1.2, 0.2), 9, 6, 0.6);
    col(ctx, x, z - 7, 13, 30);
  }
  // 불탄 성채 유적(원형 탑 + 무너진 성벽 + 아치 창 · 그을린 석재에 작열하는 틈)
  {
    const C = S.castle, geos: THREE.BufferGeometry[] = [], rr = mulberry(0xca57);
    const charred = texMat("brick", ["#4a3e38", "#16100e", "#6e5c54"], 32, aniso, { roughness: 0.95 }, 1);
    const tx = C.x - 6, tz = C.z - 4, tb = gy(tx, tz) - 1, th = 28;
    const tower = new THREE.CylinderGeometry(6, 6.8, th, 24, 8); const tp = tower.attributes.position;
    for (let k = 0; k < tp.count; k++) if (tp.getY(k) > th / 2 - 4) { const a = Math.atan2(tp.getZ(k), tp.getX(k)); tp.setY(k, tp.getY(k) - Math.max(0, Math.sin(a * 3) * 4 + rr() * 1.5)); }
    tower.computeVertexNormals(); const uv = tower.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 7, uv.getY(k) * th / 5);
    geos.push(xf(tower, { x: tx, y: tb + th / 2, z: tz }));
    for (const [ox, oz, w, h, ry] of [[10, 6, 18, 12, 0.2], [-2, 14, 14, 8, 1.4], [14, -8, 12, 15, -0.6]] as [number, number, number, number, number][]) {
      const x = C.x + ox, z = C.z + oz, b = gy(x, z) - 1, wall = new THREE.BoxGeometry(w, h, 3, 8, 4, 1); const wp = wall.attributes.position;
      for (let k = 0; k < wp.count; k++) if (wp.getY(k) > h / 2 - 0.01) wp.setY(k, wp.getY(k) - Math.abs(Math.sin(wp.getX(k) * 0.7)) * h * 0.45 - rr() * 1.2);
      wall.computeVertexNormals(); const wu = wall.attributes.uv; for (let k = 0; k < wu.count; k++) wu.setXY(k, wu.getX(k) * w / 5, wu.getY(k) * h / 5);
      geos.push(xf(wall, { x, y: b + h / 2, z, ry })); col(ctx, x, z, w * 0.45, h * 0.6);
    }
    for (let i = 0; i < 14; i++) { const x = C.x + (rr() - 0.5) * 30, z = C.z + (rr() - 0.5) * 26, ry = rr() * TAU, s = 0.6 + rr() * 1.4; geos.push(xf(rockify(new THREE.BoxGeometry(2, 1.4, 2), 0.25, 0.8, i), { x, y: gy(x, z) + 0.4, z, ry, s })); col(ctx, x, z, s * 1.15, 0.4 + s * 0.75, true); }
    group.add(mesh(merge(geos), charred)); col(ctx, tx, tz, 7, th);
    const fire = std(0x200800, { emissive: 0xff6a1a, emissiveIntensity: 2.6 });
    const wg: THREE.BufferGeometry[] = []; for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + r; wg.push(xf(new THREE.BoxGeometry(1.2, 2.4, 0.5), { x: tx + Math.cos(a) * 6.1, y: tb + 7 + r * 6, z: tz + Math.sin(a) * 6.1, ry: -a + Math.PI / 2 })); }
    group.add(mesh(merge(wg), fire, false));
    smoke(ctx, V3(tx, tb + th - 2, tz), 10, 0x3a3230, 10, 40, 4, 9, 0.55);
  }
  // 흑요석 첨탑(검은 결정 + 주황 발광 테두리)
  {
    const obs = crystalMat(T, new THREE.Color(0.03, 0.02, 0.03), new THREE.Color(1.6, 0.42, 0.08), 0.45), list: { x: number; y: number; z: number; s: number; sy: number; rx: number; ry: number; rz: number }[] = [];
    for (const p of scatterPts(ctx, rng, 34, 30, ctx.arena - 16, 4)) { const s = 1 + rng() * 2.2; list.push({ x: p.x, y: gy(p.x, p.z) - 0.6, z: p.z, s, sy: 1.1, rx: (rng() - 0.5) * 0.5, ry: rng() * TAU, rz: (rng() - 0.5) * 0.5 }); col(ctx, p.x, p.z, s * 0.9, s * 5.4); }
    group.add(inst(crystalGeo(1, 6, 5), obs, list));
  }
  // 열기 아지랑이(붉은 안개층)
  mist(ctx, T, 0x3a1c12, 0.3, 1.5); // 화산재 연무
  void lavaRiverW;
}

// ── 4. 독기 늪지 ────────────────────────────────────────────────────────────
function gnarled(rng: () => number, H: number, R: number, depth: number, moss: THREE.BufferGeometry[] | null, mossLen = 4): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const grow = (base: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, lv: number) => {
    const pts = [base.clone()], d = dir.clone(); let p = base.clone();
    for (let i = 0; i < 4; i++) { d.add(V3((rng() - 0.5) * 0.7, (rng() - 0.3) * 0.4, (rng() - 0.5) * 0.7)).normalize(); p = p.clone().addScaledVector(d, len / 4); pts.push(p); }
    out.push(sweep(pts, (t, a) => r * (1 - t * 0.78) * (1 + 0.08 * Math.sin(a * 3 + t * 9)), lv === 0 ? 10 : 6, lv === 0 ? 26 : 10));
    if (moss && lv >= 1) for (let k = 1; k < pts.length; k++) if (rng() < 0.75) { const q = pts[k], l = mossLen * (0.5 + rng()); const m = new THREE.PlaneGeometry(0.16 + rng() * 0.22, l, 1, 1); m.translate(0, -l / 2, 0); moss.push(xf(m, { x: q.x, y: q.y, z: q.z, ry: rng() * TAU })); }
    if (lv < depth) { const n = lv === 0 ? 4 + Math.floor(rng() * 2) : 2 + Math.floor(rng() * 2); for (let i = 0; i < n; i++) { const t = 0.45 + rng() * 0.5, idx = Math.min(pts.length - 1, Math.round(t * (pts.length - 1))); const a = rng() * TAU; grow(pts[idx], V3(Math.cos(a), 0.35 + rng() * 0.6, Math.sin(a)).normalize(), len * (0.45 + rng() * 0.2), r * (1 - t * 0.78) * 0.7, lv + 1); } }
  };
  grow(V3(0, -1.5, 0), V3(0, 1, 0), H, R, 0);
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + rng() * 0.5; out.push(sweep([V3(0, H * 0.06, 0), V3(Math.cos(a) * R * 1.8, H * 0.02, Math.sin(a) * R * 1.8), V3(Math.cos(a) * R * 3.4, -0.6, Math.sin(a) * R * 3.4), V3(Math.cos(a) * R * 4.4, -1.6, Math.sin(a) * R * 4.4)], (t) => R * 0.55 * (1 - t * 0.85), 6, 10)); }
  return out;
}
function mossMat(color: number): THREE.MeshStandardMaterial {
  const S = 64, cv = document.createElement("canvas"); cv.width = 16; cv.height = S; const c = cv.getContext("2d")!;
  const g = c.createLinearGradient(0, 0, 0, S); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.7, "rgba(255,255,255,0.75)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, 16, S);
  c.globalCompositeOperation = "destination-out"; for (let i = 0; i < 10; i++) { c.fillRect(Math.floor(Math.random() * 16), 0, 1, S * (0.3 + Math.random() * 0.7)); }
  const t = new THREE.CanvasTexture(cv);
  return std(color, { alphaMap: t, transparent: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1, depthWrite: true });
}
function swamp(ctx: StageCtx, T: THREE.IUniform) {
  const { field, group, aniso } = ctx, S = SITES[4], rng = mulberry(0x5ab9), gy = (x: number, z: number) => field.height(x, z);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(ctx.size, ctx.size, 1, 1), toxicMat(T)); water.rotation.x = -Math.PI / 2; water.position.y = SWAMP_Y; water.renderOrder = 1; group.add(water);
  // 거대 독버섯 군락(휘어진 대 + 돔 갓 + 주름 + 발광 반점)
  {
    const G = S.grove, stems: THREE.BufferGeometry[] = [], capsG: THREE.BufferGeometry[] = [], gills: THREE.BufferGeometry[] = [], spots: { x: number; y: number; z: number; s: number }[] = [];
    const shrooms: { x: number; z: number; h: number }[] = [{ x: G.x, z: G.z, h: 22 }, { x: G.x + 14, z: G.z + 8, h: 15 }, { x: G.x - 12, z: G.z + 12, h: 17 }, { x: G.x + 4, z: G.z - 15, h: 12 }];
    for (const p of ring(rng, G, 10, 6, G.r)) shrooms.push({ ...p, h: 4 + rng() * 6 });
    for (const p of scatterPts(ctx, rng, 14, 30, ctx.arena - 16, 3)) shrooms.push({ ...p, h: 3 + rng() * 7 });
    for (const m of shrooms) {
      const y = gy(m.x, m.z), h = m.h, r = h * 0.08, bend = V3((rng() - 0.5) * h * 0.25, 0, (rng() - 0.5) * h * 0.25);
      const top = V3(m.x + bend.x, y + h, m.z + bend.z);
      stems.push(sweep([V3(m.x, y - 1, m.z), V3(m.x + bend.x * 0.2, y + h * 0.4, m.z + bend.z * 0.2), V3(m.x + bend.x * 0.7, y + h * 0.8, m.z + bend.z * 0.7), top], (t) => r * (1.6 - t * 0.8 + (t < 0.1 ? (0.1 - t) * 6 : 0)), 14, 24));
      const CR = h * 0.42, prof: THREE.Vector2[] = []; for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI / 2; prof.push(new THREE.Vector2(Math.sin(a) * CR * (1 + 0.08 * Math.sin(i)), Math.cos(a) * CR * 0.62)); } prof.push(new THREE.Vector2(CR * 0.9, -CR * 0.06));
      const tilt = (rng() - 0.5) * 0.35;
      capsG.push(xf(new THREE.LatheGeometry(prof, 32), { x: top.x, y: top.y - CR * 0.1, z: top.z, rx: tilt, rz: tilt * 0.6 }));
      gills.push(xf(new THREE.CylinderGeometry(CR * 0.88, r * 1.2, CR * 0.18, 32, 1, true), { x: top.x, y: top.y - CR * 0.12, z: top.z, rx: tilt, rz: tilt * 0.6 }));
      for (let k = 0; k < Math.round(h * 1.2); k++) { const a = rng() * TAU, u = 0.15 + rng() * 0.75, ph = u * Math.PI / 2; spots.push({ x: top.x + Math.cos(a) * Math.sin(ph) * CR, y: top.y - CR * 0.1 + Math.cos(ph) * CR * 0.62 + 0.05, z: top.z + Math.sin(a) * Math.sin(ph) * CR, s: CR * (0.05 + rng() * 0.06) }); }
      col(ctx, m.x, m.z, r * 1.8 + 0.4, h); // 모든 버섯(대 굵기로 막고, 갓 높이에 올라섬)
    }
    const capMat = texMat("cap", ["#6a3486", "#3a1650", "#a060c0"], 41, aniso, { roughness: 0.55, emissive: 0x2a0a3a, emissiveIntensity: 0.5 });
    group.add(mesh(merge(stems), texMat("bark", ["#cdbfa6", "#8a7a64", "#efe4cc"], 42, aniso, { roughness: 0.8 })));
    group.add(mesh(merge(capsG), capMat));
    group.add(mesh(merge(gills), std(0x2a1430, { emissive: 0x8a3ad0, emissiveIntensity: 0.9, side: THREE.DoubleSide }), false));
    const spotMat = std(0x9effa0, { emissive: 0x5aff7a, emissiveIntensity: 2.2 });
    group.add(inst(new THREE.SphereGeometry(1, 8, 6), spotMat, spots.map((s) => ({ ...s, sy: 0.4 })), false));
    embers(ctx, V3(G.x, gy(G.x, G.z) + 1, G.z), 160, new THREE.Color(0.6, 2.2, 0.8), 18, 26, 0.6); // 떠도는 포자
  }
  // 이끼 늘어진 뒤틀린 고목(거목 1 + 다수)
  {
    const bark = texMat("bark", ["#3a2e2a", "#161010", "#5a4a40"], 43, aniso, { roughness: 0.95 }), geos: THREE.BufferGeometry[] = [], moss: THREE.BufferGeometry[] = [];
    const trees = [{ x: S.tree.x, z: S.tree.z, h: 28 }, ...scatterPts(ctx, rng, 16, 36, ctx.arena - 14, 4).map((p) => ({ ...p, h: 10 + rng() * 9 }))];
    for (const t of trees) {
      const y = gy(t.x, t.z), ry = rng() * TAU, lm: THREE.BufferGeometry[] = [];
      for (const g of gnarled(rng, t.h, t.h * 0.07, 2, lm, t.h * 0.22)) geos.push(xf(g, { x: t.x, y, z: t.z, ry }));
      for (const m of lm) moss.push(xf(m, { x: t.x, y, z: t.z, ry })); // 이끼도 나무와 같은 변환(로컬 → 월드)
      col(ctx, t.x, t.z, t.h * 0.07 + 0.8, t.h);
    }
    group.add(mesh(merge(geos), bark));
    const mm = mossMat(0x3e5030); group.add(mesh(merge(moss), mm, false));
  }
  // 물에서 솟은 촉수 뿌리
  {
    const geos: THREE.BufferGeometry[] = [];
    let n = 0, tries = 0;
    while (n < 14 && tries++ < 900) {
      const a = rng() * TAU, r = 30 + rng() * (ctx.arena - 46), x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!field.water(x, z) || field.reserved(x, z, 3)) continue;
      const H = 5 + rng() * 7, d = rng() * TAU, pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 8; k++) { const t = k / 8, sw = Math.sin(t * Math.PI * 1.6) * H * 0.3; pts.push(V3(x + Math.cos(d) * sw + Math.cos(d) * t * t * H * 0.6, SWAMP_Y - 1 + t * H, z + Math.sin(d) * sw + Math.sin(d) * t * t * H * 0.6)); }
      geos.push(sweep(pts, (t) => (0.7 - t * 0.6) * (H / 9), 10, 30)); n++;
    }
    if (geos.length) group.add(mesh(merge(geos), std(0x2c1636, { roughness: 0.45, emissive: 0x3a0a4a, emissiveIntensity: 0.5 })));
  }
  // 룬 선돌 원(발광 룬)
  {
    const R = S.shrine, geos: THREE.BufferGeometry[] = [], runes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, x = R.x + Math.cos(a) * 11, z = R.z + Math.sin(a) * 11, y = gy(x, z) - 0.4, h = 5 + (i % 2) * 2.5; geos.push(xf(rockify(new THREE.BoxGeometry(2.2, h, 1.4, 2, 6, 2), 0.22, 0.6, i), { x, y: y + h / 2, z, ry: -a + Math.PI / 2, rz: (rng() - 0.5) * 0.15 })); runes.push(xf(new THREE.PlaneGeometry(0.9, h * 0.55), { x: x - Math.cos(a) * 0.75, y: y + h * 0.5, z: z - Math.sin(a) * 0.75, ry: -a - Math.PI / 2 })); col(ctx, x, z, 1.3, h); }
    geos.push(xf(rockify(new THREE.CylinderGeometry(4, 4.6, 1.2, 16), 0.2, 0.5, 9), { x: R.x, y: gy(R.x, R.z) + 0.3, z: R.z })); col(ctx, R.x, R.z, 4.5, 0.95, true); // 제단(걸어 올라섬)
    group.add(mesh(merge(geos), texMat("stone", ["#4e5a44", "#232a1e", "#7a8a62"], 44, aniso)));
    const rm = std(0x0a200a, { emissive: 0x6aff5a, emissiveIntensity: 2.4, side: THREE.DoubleSide }); group.add(mesh(merge(runes), rm, false));
    embers(ctx, V3(R.x, gy(R.x, R.z) + 1, R.z), 60, new THREE.Color(0.6, 2.4, 0.6), 10, 5, 0.5);
  }
  mist(ctx, T, 0x8a5aa6, 0.55, 1.0); // 보랏빛 독안개
}

// ── 5. 수정 동굴 ────────────────────────────────────────────────────────────
function crystalCluster(rng: () => number, H: number, n: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const big = i === 0, h = big ? H : H * (0.25 + rng() * 0.55), r = h * (big ? 0.13 : 0.11 + rng() * 0.05);
    const a = rng() * TAU, tilt = big ? (rng() - 0.5) * 0.2 : 0.25 + rng() * 0.6, off = big ? 0 : H * (0.08 + rng() * 0.18);
    out.push(xf(crystalGeo(r, h), { x: Math.cos(a) * off, y: -h * 0.06, z: Math.sin(a) * off, rx: Math.sin(a) * tilt, rz: -Math.cos(a) * tilt, ry: rng() * TAU }));
  }
  return out;
}
function crystal(ctx: StageCtx, T: THREE.IUniform) {
  const { field, group, aniso } = ctx, S = SITES[5], rng = mulberry(0xc7a1), gy = (x: number, z: number) => field.height(x, z);
  const rock = texMat("stone", ["#3e3858", "#1a1628", "#6a6494"], 51, aniso, { roughness: 0.9 });
  const pal: [THREE.Color, THREE.Color][] = [
    [new THREE.Color(0.25, 0.55, 0.95), new THREE.Color(0.6, 1.5, 2.6)],
    [new THREE.Color(0.75, 0.3, 0.9), new THREE.Color(2.2, 0.9, 2.6)],
    [new THREE.Color(0.45, 0.25, 0.95), new THREE.Color(1.3, 0.9, 2.8)],
  ];
  const groups: THREE.BufferGeometry[][] = [[], [], []], bases: THREE.BufferGeometry[] = [];
  const big: { s: Site; h: number; c: number }[] = [{ s: S.clusterA, h: 30, c: 0 }, { s: S.clusterB, h: 34, c: 1 }, { s: S.clusterC, h: 24, c: 2 }];
  for (const b of big) {
    const y = gy(b.s.x, b.s.z);
    for (const g of crystalCluster(rng, b.h, 9)) groups[b.c].push(xf(g, { x: b.s.x, y, z: b.s.z }));
    bases.push(xf(rockify(new THREE.SphereGeometry(b.h * 0.22, 18, 12), 1.2, 0.18, b.c), { x: b.s.x, y: y - b.h * 0.08, z: b.s.z, sy: 0.45 }));
    col(ctx, b.s.x, b.s.z, b.h * 0.22, b.h * 0.6);
  }
  for (const p of scatterPts(ctx, rng, 26, 30, ctx.arena - 18, 4)) {
    const h = 4 + rng() * 9, c = Math.floor(rng() * 3), y = gy(p.x, p.z);
    for (const g of crystalCluster(rng, h, 4 + Math.floor(rng() * 3))) groups[c].push(xf(g, { x: p.x, y, z: p.z }));
    col(ctx, p.x, p.z, Math.max(0.8, h * 0.2), h * 0.6); // 모든 수정 군락
  }
  groups.forEach((gs, i) => { if (gs.length) group.add(mesh(merge(gs), crystalMat(T, pal[i][0], pal[i][1]), false)); });
  // 석순(동굴 벽 쪽 밀집 + 중간 일부)
  {
    const geo = rockify(new THREE.ConeGeometry(1, 4, 9, 6), 0.18, 0.9, 2), list: { x: number; y: number; z: number; s: number; sy: number; ry: number; rx: number; rz: number }[] = [];
    for (const p of scatterPts(ctx, rng, 70, ctx.arena - 46, ctx.arena - 6, 2)) { const s = 1.2 + rng() * 2.6, sy = 1 + rng() * 1.6; list.push({ x: p.x, y: gy(p.x, p.z) - 0.5, z: p.z, s, sy, ry: rng() * TAU, rx: (rng() - 0.5) * 0.2, rz: (rng() - 0.5) * 0.2 }); col(ctx, p.x, p.z, s * 0.9, s * sy * 3.5); }
    for (const p of scatterPts(ctx, rng, 24, 28, ctx.arena - 46, 4)) { const s = 0.8 + rng() * 1.6; list.push({ x: p.x, y: gy(p.x, p.z) - 0.4, z: p.z, s, sy: 1 + rng(), ry: rng() * TAU, rx: 0, rz: 0 }); col(ctx, p.x, p.z, s * 0.9, s * 4); }
    group.add(mesh(merge(bases), rock)); group.add(inst(geo, rock, list));
  }
  // 쇠창살 고대 관문(석조 아치 + 반쯤 열린 쇠창살 + 룬 + 아치에 자란 수정)
  {
    const G = S.gate, y = gy(G.x, G.z) - 0.6, geos: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) { geos.push(xf(new THREE.BoxGeometry(4, 18, 4.4), { x: G.x + sx * 9, y: y + 9, z: G.z })); geos.push(xf(new THREE.BoxGeometry(5.4, 2, 5.6), { x: G.x + sx * 9, y: y + 1, z: G.z })); col(ctx, G.x + sx * 9, G.z, 3, 18); }
    geos.push(xf(new THREE.TorusGeometry(9, 2.2, 6, 28, Math.PI), { x: G.x, y: y + 18, z: G.z }));
    geos.push(xf(new THREE.BoxGeometry(4, 3.6, 4.6), { x: G.x, y: y + 27.5, z: G.z }));
    const stoneG = merge(geos); group.add(mesh(stoneG, texMat("brick", ["#4a4560", "#1e1a2c", "#7a74a0"], 52, aniso, {}, 1)));
    const bars: THREE.BufferGeometry[] = [];
    for (let i = -3; i <= 3; i++) { const bx = G.x + i * 2.2, bh = 10 - Math.abs(i) * 0.6; bars.push(xf(new THREE.CylinderGeometry(0.22, 0.22, bh, 6), { x: bx, y: y + 17 - bh / 2 + 2, z: G.z })); bars.push(xf(new THREE.ConeGeometry(0.4, 1.4, 6), { x: bx, y: y + 17 - bh + 1.3, z: G.z, rx: Math.PI })); }
    for (let k = 0; k < 4; k++) bars.push(xf(new THREE.BoxGeometry(15, 0.4, 0.4), { x: G.x, y: y + 9 + k * 2.6, z: G.z }));
    group.add(mesh(merge(bars), std(0x3a3436, { metalness: 0.7, roughness: 0.45 })));
    const rune = std(0x10102a, { emissive: 0x7ab8ff, emissiveIntensity: 2.6 }); const rg: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) rg.push(xf(new THREE.BoxGeometry(0.2, 1.2, 1.2), { x: G.x + sx * 6.9, y: y + 4 + k * 2.8, z: G.z, rx: k * 0.6 }));
    group.add(mesh(merge(rg), rune, false));
    const cg: THREE.BufferGeometry[] = []; for (const [ox, oy] of [[-10, 19], [7, 24], [11, 15], [-4, 27]] as [number, number][]) for (const g of crystalCluster(rng, 5 + rng() * 3, 4)) cg.push(xf(g, { x: G.x + ox, y: y + oy, z: G.z + 1.5, rx: 0.6 }));
    group.add(mesh(merge(cg), crystalMat(T, pal[1][0], pal[1][1]), false));
  }
  // 빛기둥 + 떠다니는 먼지
  for (const p of [{ x: -30, z: -40 }, { x: 40, z: -52 }, { x: 10, z: 30 }, { x: -70, z: 50 }, { x: 80, z: 50 }]) {
    const y = gy(p.x, p.z), m = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 9, 90, 24, 1, true), veilMat(T, new THREE.Color(0.55, 0.75, 1.3), 0.14, 2, 0.8, 0.6, true));
    m.position.set(p.x, y + 44, p.z); m.rotation.z = 0.12; group.add(m);
    embers(ctx, V3(p.x, y, p.z), 50, new THREE.Color(0.9, 1.3, 2.0), 40, 7, 0.4);
  }
  // 떠다니는 수정 조각(회전·부유)
  {
    const geo = crystalGeo(0.5, 2.4), n = 46, mat = crystalMat(T, pal[0][0], pal[0][1]), im = new THREE.InstancedMesh(geo, mat, n), seeds: { x: number; y: number; z: number; ph: number; s: number }[] = [];
    for (const p of scatterPts(ctx, rng, n, 20, ctx.arena - 20, 2)) seeds.push({ x: p.x, y: gy(p.x, p.z) + 4 + rng() * 10, z: p.z, ph: rng() * TAU, s: 0.6 + rng() * 1.2 });
    im.count = seeds.length; im.frustumCulled = false; group.add(im);
    ctx.anim.push((t) => { seeds.forEach((s, i) => { _e.set(Math.sin(t * 0.5 + s.ph) * 0.4, t * 0.6 + s.ph, 0.3); _q.setFromEuler(_e); im.setMatrixAt(i, _m.compose(_p.set(s.x, s.y + Math.sin(t * 0.9 + s.ph) * 0.9, s.z), _q, _s.setScalar(s.s))); }); im.instanceMatrix.needsUpdate = true; });
  }
  // 발광 웅덩이
  for (const p of scatterPts(ctx, rng, 7, 26, ctx.arena - 30, 6)) {
    const y = gy(p.x, p.z), m = new THREE.Mesh(new THREE.CircleGeometry(3 + rng() * 3, 28), veilMat(T, new THREE.Color(0.5, 1.6, 2.6), 0.85, 0, 8, 2, true)); m.rotation.x = -Math.PI / 2; m.position.set(p.x, y + 0.12, p.z); group.add(m);
  }
}

// ── 6. 고목의 숲 ────────────────────────────────────────────────────────────
function deadwood(ctx: StageCtx, T: THREE.IUniform) {
  const { field, group, aniso } = ctx, S = SITES[6], rng = mulberry(0xdead), gy = (x: number, z: number) => field.height(x, z);
  const bark = texMat("bark", ["#3c3328", "#15110c", "#5e5240"], 61, aniso, { roughness: 0.95 });
  const moss: THREE.BufferGeometry[] = [];
  // 세계수(초거대 뒤틀린 줄기 + 판근 + 3단 가지 + 늘어진 이끼)
  {
    const W = S.tree, y = gy(W.x, W.z), geos: THREE.BufferGeometry[] = [], H = 46, R = 5.6;
    const trunk: THREE.Vector3[] = []; for (let i = 0; i <= 8; i++) { const t = i / 8; trunk.push(V3(W.x + Math.sin(t * 5) * 2.4 * t, y - 2 + t * H, W.z + Math.cos(t * 4) * 2 * t)); }
    geos.push(sweep(trunk, (t, a) => R * (1.35 - t * 0.85 + (t < 0.12 ? (0.12 - t) * 6 : 0)) * (1 + 0.14 * Math.sin(a * 5 + t * 14) + 0.06 * Math.sin(a * 11)), 22, 70));
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + rng() * 0.3, L = 14 + rng() * 10; geos.push(sweep([V3(W.x, y + 6, W.z), V3(W.x + Math.cos(a) * L * 0.3, y + 3.5, W.z + Math.sin(a) * L * 0.3), V3(W.x + Math.cos(a) * L * 0.65, y + 0.6, W.z + Math.sin(a) * L * 0.65), V3(W.x + Math.cos(a) * L, y - 2, W.z + Math.sin(a) * L)], (t, ang) => R * 0.62 * (1 - t * 0.85) * (1 + 0.1 * Math.sin(ang * 3)), 12, 30)); }
    const sub = mulberry(0x77);
    for (let i = 0; i < 7; i++) {
      const t0 = 0.55 + i * 0.06, base = trunk[Math.round(t0 * 8)].clone(), a = i / 7 * TAU + sub(), dir = V3(Math.cos(a), 0.55 + sub() * 0.4, Math.sin(a)).normalize();
      const grow = (b: THREE.Vector3, d: THREE.Vector3, len: number, r: number, lv: number) => {
        const pts = [b.clone()]; let p = b.clone(); const dd = d.clone();
        for (let k = 0; k < 4; k++) { dd.add(V3((sub() - 0.5) * 0.5, (sub() - 0.45) * 0.35, (sub() - 0.5) * 0.5)).normalize(); p = p.clone().addScaledVector(dd, len / 4); pts.push(p); }
        geos.push(sweep(pts, (t) => r * (1 - t * 0.8), lv === 0 ? 10 : 6, lv === 0 ? 24 : 12));
        if (lv >= 1) for (let k = 2; k < pts.length; k++) if (sub() < 0.8) { const q = pts[k], l = 3 + sub() * 6; const m = new THREE.PlaneGeometry(0.2 + sub() * 0.25, l); m.translate(0, -l / 2, 0); moss.push(xf(m, { x: q.x, y: q.y, z: q.z, ry: sub() * TAU })); }
        if (lv < 2) for (let k = 0; k < 3; k++) { const idx = 2 + Math.floor(sub() * 3), ang = sub() * TAU; grow(pts[idx], V3(Math.cos(ang), 0.4 + sub() * 0.5, Math.sin(ang)).normalize(), len * 0.55, r * 0.5, lv + 1); }
      };
      grow(base, dir, 22 - i * 1.2, R * 0.42, 0);
    }
    group.add(mesh(merge(geos), bark));
    col(ctx, W.x, W.z, R * 1.5, H);
    embers(ctx, V3(W.x, y + 2, W.z), 120, new THREE.Color(0.8, 1.8, 1.0), 30, 22, 0.55); // 떠도는 영혼불
  }
  // 뒤틀린 고목 숲
  {
    const geos: THREE.BufferGeometry[] = [];
    for (const p of scatterPts(ctx, rng, 18, 30, ctx.arena - 12, 5)) {
      const h = 12 + rng() * 10, ry = rng() * TAU, y = gy(p.x, p.z), lm: THREE.BufferGeometry[] = [];
      for (const g of gnarled(rng, h, h * 0.075, 2, lm, h * 0.18)) geos.push(xf(g, { x: p.x, y, z: p.z, ry }));
      for (const m of lm) moss.push(xf(m, { x: p.x, y, z: p.z, ry }));
      col(ctx, p.x, p.z, h * 0.075 + 0.8, h);
    }
    group.add(mesh(merge(geos), bark));
  }
  group.add(mesh(merge(moss), mossMat(0x46543a), false));
  // 기울어진 묘비 + 십자가 + 무너진 영묘
  {
    const G = S.graves, geos: THREE.BufferGeometry[] = [], st = texMat("stone", ["#5e6258", "#2a2c26", "#8a8e80"], 62, aniso);
    for (let i = 0; i < 30; i++) {
      const x = G.x + (rng() - 0.5) * 36, z = G.z + (rng() - 0.5) * 32, y = gy(x, z) - 0.5, h = 2 + rng() * 2;
      const slab = merge([new THREE.BoxGeometry(1.6, h, 0.4).translate(0, h / 2, 0), new THREE.CylinderGeometry(0.8, 0.8, 0.4, 12, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, h, 0)]);
      const cross = i % 5 === 0 ? merge([new THREE.BoxGeometry(0.4, h * 1.3, 0.4).translate(0, h * 0.65, 0), new THREE.BoxGeometry(1.6, 0.4, 0.4).translate(0, h * 0.95, 0)]) : null;
      geos.push(xf(cross ?? slab, { x, y, z, ry: rng() * TAU, rx: (rng() - 0.5) * 0.5, rz: (rng() - 0.5) * 0.5 }));
      col(ctx, x, z, 0.95, h * 0.95, true); // 묘비(막고, 점프로 올라섬)
    }
    const mx = G.x - 4, mz = G.z - 10, my = gy(mx, mz) - 0.5;
    for (const [ox, oz] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) { const h = 7 + rng() * 2; geos.push(xf(new THREE.CylinderGeometry(0.9, 1, h, 12), { x: mx + ox, y: my + h / 2, z: mz + oz })); col(ctx, mx + ox, mz + oz, 1.2, h); }
    geos.push(xf(new THREE.BoxGeometry(14, 1.2, 12), { x: mx, y: my + 8, z: mz, rz: 0.12, rx: -0.08 }));
    geos.push(xf(new THREE.BoxGeometry(15, 0.8, 13), { x: mx, y: my + 0.4, z: mz }));
    group.add(mesh(merge(geos), st));
  }
  // 쓰러진 거목(속이 빈 통나무)
  {
    const L = S.log, y = gy(L.x, L.z), a = 0.9, len = 30, pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) { const t = i / 6 - 0.5, x = L.x + Math.cos(a) * t * len, z = L.z + Math.sin(a) * t * len; pts.push(V3(x, Math.max(gy(x, z), y - 1) + 2.4 + Math.sin(i) * 0.4, z)); }
    group.add(mesh(sweep(pts, (t, ang) => 3.2 * (1 + 0.1 * Math.sin(ang * 4 + t * 10)) * (t > 0.95 ? 0.85 : 1), 18, 40), bark));
    for (let i = 0; i <= 6; i += 2) col(ctx, pts[i].x, pts[i].z, 3.4, 4.6, true);
  }
  // 지면 안개(골짜기에 고임) + 빛줄기
  mist(ctx, T, 0xa8aea6, 0.5, 1.0); // 숲 안개
  for (const p of [{ x: -20, z: -30 }, { x: 34, z: -6 }, { x: -44, z: 60 }, { x: 60, z: -70 }]) {
    const y = gy(p.x, p.z), m = new THREE.Mesh(new THREE.CylinderGeometry(2, 5.5, 70, 20, 1, true), veilMat(T, new THREE.Color(1.1, 1.0, 0.75), 0.12, 2, 0.7, 0.5, true));
    m.position.set(p.x + 8, y + 34, p.z); m.rotation.z = 0.25; group.add(m);
  }
}

// ── 7. 메마른 황야 ──────────────────────────────────────────────────────────
function badland(ctx: StageCtx, T: THREE.IUniform) {
  const { field, group, aniso } = ctx, S = SITES[7], rng = mulberry(0xbad1), gy = (x: number, z: number) => field.height(x, z);
  const brick = texMat("brick", ["#9a6a4c", "#4e3022", "#c49470"], 71, aniso, { roughness: 0.95 }, 1);
  const rockM = texMat("stone", ["#8a5a3e", "#3e2418", "#b88462"], 72, aniso, { roughness: 0.95 });
  // 첨탑 성 유적 — 부서진 첨탑 3개 + 이어진 아치 다리 + 성벽 + 잔해
  {
    const C = S.castle, geos: THREE.BufferGeometry[] = [], rr = mulberry(0xca5);
    const towers: [number, number, number, number][] = [[-12, -6, 46, 5], [8, -12, 36, 4.2], [16, 6, 28, 4.6], [-18, 12, 22, 4]];
    const tops: THREE.Vector3[] = [];
    for (const [ox, oz, h, w] of towers) {
      const x = C.x + ox, z = C.z + oz, b = gy(x, z) - 1;
      const t = new THREE.CylinderGeometry(w * 0.72, w, h, 4, 10); t.rotateY(Math.PI / 4); const p = t.attributes.position;
      for (let k = 0; k < p.count; k++) if (p.getY(k) > h / 2 - h * 0.18) { const a = Math.atan2(p.getZ(k), p.getX(k)); p.setY(k, p.getY(k) - Math.max(0, Math.sin(a * 2 + ox) * h * 0.14 + rr() * 2)); }
      t.computeVertexNormals(); const uv = t.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * w * 1.1, uv.getY(k) * h / 5);
      geos.push(xf(t, { x, y: b + h / 2, z }));
      geos.push(xf(new THREE.BoxGeometry(w * 2.4, 3, w * 2.4), { x, y: b + 1.5, z }));
      for (let k = 0; k < 3; k++) geos.push(xf(new THREE.BoxGeometry(w * 1.6, 0.8, w * 1.6), { x, y: b + h * (0.3 + k * 0.2), z, ry: Math.PI / 4 }));
      tops.push(V3(x, b + h * 0.62, z)); col(ctx, x, z, w + 0.6, h);
    }
    for (const [i, j] of [[0, 1], [1, 2], [0, 3]] as [number, number][]) { const a = tops[i], b = tops[j], mid = a.clone().add(b).multiplyScalar(0.5), d = a.distanceTo(b); const arch = new THREE.TorusGeometry(d / 2, 1.1, 5, 18, Math.PI); arch.rotateY(-Math.atan2(b.z - a.z, b.x - a.x)); geos.push(xf(arch, { x: mid.x, y: mid.y - d * 0.18, z: mid.z })); }
    for (const [ox, oz, w, h, ry] of [[0, 18, 26, 9, 0], [-22, -2, 18, 7, 1.4], [22, -18, 16, 6, -0.8]] as [number, number, number, number, number][]) {
      const x = C.x + ox, z = C.z + oz, b = gy(x, z) - 1, wall = new THREE.BoxGeometry(w, h, 2.6, 10, 3, 1), wp = wall.attributes.position;
      for (let k = 0; k < wp.count; k++) if (wp.getY(k) > h / 2 - 0.01) wp.setY(k, wp.getY(k) - Math.abs(Math.sin(wp.getX(k) * 0.5 + ox)) * h * 0.5 - rr() * 1.5);
      wall.computeVertexNormals(); const wu = wall.attributes.uv; for (let k = 0; k < wu.count; k++) wu.setXY(k, wu.getX(k) * w / 5, wu.getY(k) * h / 5);
      geos.push(xf(wall, { x, y: b + h / 2, z, ry })); col(ctx, x, z, w * 0.42, h * 0.6);
    }
    for (let i = 0; i < 22; i++) { const x = C.x + (rr() - 0.5) * 44, z = C.z + (rr() - 0.5) * 40, ry = rr() * TAU, s = 0.6 + rr() * 1.8; geos.push(xf(rockify(new THREE.BoxGeometry(2, 1.4, 2), 0.25, 0.8, i), { x, y: gy(x, z) + 0.3, z, ry, s })); col(ctx, x, z, s * 1.15, 0.3 + s * 0.75, true); }
    group.add(mesh(merge(geos), brick));
    const win = std(0x0c0604, { roughness: 1 }), wg: THREE.BufferGeometry[] = [];
    for (const [ox, oz, h, w] of towers) { const x = C.x + ox, z = C.z + oz, b = gy(x, z) - 1; for (let k = 1; k < 4; k++) wg.push(xf(new THREE.BoxGeometry(1.1, 2.8, 0.3), { x, y: b + h * k * 0.2 + 2, z: z + w * 0.86 - k * 0.12 })); }
    group.add(mesh(merge(wg), win, false));
  }
  // 잠든 바위 거인(바위 덩이 몸통 · 늘어진 팔 · 빛나는 눈과 균열)
  {
    const G = S.golem, y = gy(G.x, G.z) - 0.8, geos: THREE.BufferGeometry[] = [], yaw = Math.atan2(-G.x, -G.z);
    const P = (lx: number, ly: number, lz: number) => V3(G.x + Math.cos(yaw) * lx + Math.sin(yaw) * lz, y + ly, G.z - Math.sin(yaw) * lx + Math.cos(yaw) * lz);
    const blob = (lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, seed: number) => { const p = P(lx, ly, lz); geos.push(xf(rockify(new THREE.IcosahedronGeometry(1, 3), 0.18, 1.6, seed), { x: p.x, y: p.y, z: p.z, sx, sy, sz, ry: yaw + seed })); };
    blob(-3, 4, 0, 2.6, 4.6, 2.8, 1); blob(3, 4, 0, 2.6, 4.6, 2.8, 2);              // 다리
    blob(0, 9.5, 0, 5.4, 3.2, 3.8, 3);                                              // 골반
    blob(0, 15, 0.6, 7.6, 6.2, 5.4, 4);                                             // 몸통
    blob(-7.6, 19, 0.4, 3.6, 3.2, 3.6, 5); blob(7.6, 19, 0.4, 3.6, 3.2, 3.6, 6);    // 어깨
    blob(-9.4, 13.5, 1.2, 2.2, 4.4, 2.2, 7); blob(9.4, 13.5, 1.2, 2.2, 4.4, 2.2, 8); // 위팔
    blob(-10, 6.5, 2.4, 2.4, 4, 2.4, 9); blob(10, 6.5, 2.4, 2.4, 4, 2.4, 10);       // 아래팔
    blob(-10.2, 1.6, 3.2, 3.2, 2.4, 3.2, 11); blob(10.2, 1.6, 3.2, 3.2, 2.4, 3.2, 12); // 주먹
    blob(0, 23.2, 1.6, 3.2, 2.8, 3, 13);                                            // 머리
    group.add(mesh(merge(geos), rockM));
    const eye = std(0x200800, { emissive: 0xff8a2a, emissiveIntensity: 3 }), eyes: THREE.Mesh[] = [];
    for (const sx of [-1.1, 1.1]) { const p = P(sx, 23.6, 4.5); const m = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), eye); m.position.copy(p); group.add(m); eyes.push(m); }
    const cr = std(0x200800, { emissive: 0xff6a1a, emissiveIntensity: 1.8 }), cg: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 9; k++) { const p = P((rng() - 0.5) * 9, 12 + rng() * 7, 5.4); cg.push(xf(new THREE.BoxGeometry(0.25, 1.6 + rng() * 2, 0.25), { x: p.x, y: p.y, z: p.z, rz: (rng() - 0.5) * 1.2, ry: yaw })); }
    group.add(mesh(merge(cg), cr, false));
    ctx.anim.push((t) => { const k = 2.4 + Math.sin(t * 1.3) * 1.2; eye.emissiveIntensity = k; cr.emissiveIntensity = k * 0.6; });
    col(ctx, G.x, G.z, 8, 24);
  }
  // 사암 첨탑(후두) 군락
  {
    const prof: THREE.Vector2[] = []; for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push(new THREE.Vector2(1 + 0.3 * Math.sin(t * 9) - t * 0.35 + (t > 0.85 ? 0.6 : 0), t * 10)); } prof.push(new THREE.Vector2(0, 10));
    const geo = rockify(new THREE.LatheGeometry(prof, 12), 0.12, 0.7, 4), list: { x: number; y: number; z: number; s: number; sy: number; ry: number }[] = [];
    for (const p of ring(rng, S.spires, 9, 0, S.spires.r)) { const s = 1.3 + rng() * 1.2; list.push({ x: p.x, y: gy(p.x, p.z) - 0.5, z: p.z, s, sy: 1 + rng() * 0.8, ry: rng() * TAU }); col(ctx, p.x, p.z, s * 1.1, s * 14); }
    for (const p of scatterPts(ctx, rng, 18, 36, ctx.arena - 14, 4)) { const s = 0.8 + rng() * 1.2; list.push({ x: p.x, y: gy(p.x, p.z) - 0.5, z: p.z, s, sy: 0.7 + rng(), ry: rng() * TAU }); col(ctx, p.x, p.z, s * 1.1, s * 9); }
    group.add(inst(geo, rockM, list));
  }
  // 붉은 먼지 폭풍(가장자리) + 낮은 먼지층
  const storm = new THREE.Mesh(new THREE.CylinderGeometry(ctx.arena + 8, ctx.arena + 30, 80, 96, 1, true), veilMat(T, new THREE.Color(0.66, 0.42, 0.28), 0.8, 1, 0.8, 0.7));
  storm.position.y = 26; group.add(storm);
  mist(ctx, T, 0xc09468, 0.3, 1.3); // 붉은 먼지
  void fbm; void ss; void lavaRiverE;
}
