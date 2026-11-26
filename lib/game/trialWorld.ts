import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { vn, ss, mulberry, type StageCollider } from "./stageWorld";
import { rockify, sweep, lathe, greatHelm, greatSword, knightStatue } from "./stageLandmarks";
import { noiseTexture, stoneDetail, sandNormal, ashlarTextures, statueTextures, woodTexture, ritualTexture, runeColumnTexture, bannerTexture, paintMask, MASK_SPAN, type MaskStamp } from "./trialTextures";

// ─────────────────────────────────────────────────────────────────────────────
// 주간 도전 전용 맵 「시련의 원형투기장」 — 붉은 일식 아래의 거대한 원형 투기장.
//  · 전부 코드로 만든 지오메트리 + 코드로 그린 텍스처(외부 이미지·생성형 에셋 없음)
//  · 구역: 중앙 흑대리석 단(시련의 심장·사슬·오벨리스크) → 청동 화로 링의 석판 바닥 → 고른 모래 경기장
//          (거상 석상·무너진 열주·무기의 무덤·방책·우리) → 포디움 벽(횃불·문장 띠)·4대 관문·계단식 관중석·아케이드
//  · 조명: 낮은 석양빛(일식 방향) 키라이트 + 보랏빛 하늘 반사 + IBL. 화로·횃불·심장의 불빛은 정점·바닥 셰이더가
//          규칙적인 배치를 이용해 '가까운 몇 개'만 계산(O(1)) — 실제 점광원 없이 바닥·벽·석상이 불빛에 물든다
//  · 성능: 재질별 병합(정점색으로 색·접지 음영), 반복 소품은 병합/인스턴스, 애니메이션은 유니폼만 갱신(입자는 GPU)
// ─────────────────────────────────────────────────────────────────────────────

const TAU = Math.PI * 2;
export const TRIAL_ARENA = 112;               // 플레이 반경(이동은 arena-2 까지)
export const TRIAL_NAME = "시련의 원형투기장";
const R_WALL = 112.6;                         // 포디움 벽 안쪽 면
const GATES = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
const GATE_W = 6.2;                           // 관문 개구부 반폭(m)
const GATE_HALF = GATE_W / R_WALL;            // 개구부 반각
const STATUE_A = [1, 3, 5, 7].map((k) => (k * Math.PI) / 4);
const BRAZIER_R = 30;
const TORCH_N = 64;
const COLLAPSE: [number, number][] = [[1.86, 2.14], [4.93, 5.17]]; // 무너진 관중석 구간(rad)
/** 일식(해) 방향 — 키라이트·그림자·하늘 일식 위치 */
export const TRIAL_SUN_DIR = new THREE.Vector3(-0.66, 0.4, -0.62).normalize();
// 따뜻한 노을빛 키라이트 ↔ 서늘한 푸른 하늘 반사(보색 대비) — 한 가지 주황으로 뭉개지지 않게
export const TRIAL_PRESET = {
  sun: 0xffc596, si: 3.15, hs: 0x8e96b6, hg: 0x5a4636, hi: 1.05, am: 0x67646e, ai: 0.14, sr: 3.2,
  fog: 0x3a2c38, fogNear: 160, fogFar: 640, envI: 0.62,
};

const gateDist = (a: number) => { const m = (((a + Math.PI / 4) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2); return Math.abs(m - Math.PI / 4); };
const inCollapse = (a: number) => { const w = ((a % TAU) + TAU) % TAU; return COLLAPSE.some(([a0, a1]) => w >= a0 && w <= a1); };

/** 지면 높이 — 단(0.45m, 완만한 경사로) · 모래 구역의 잔물결 둔덕 · 벽 밑에 쌓인 모래 */
export function trialHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  let h = 0.45 * (1 - ss(14.4, 16.6, r));
  const s = ss(38, 58, r);
  if (s > 0) h += s * ((vn(x * 0.055 + 3, z * 0.055 - 7) - 0.5) * 0.75 + (vn(x * 0.16 - 2, z * 0.16 + 5) - 0.5) * 0.16);
  const w = ss(100, 113, r);
  if (w > 0) h += w * 0.95 * (0.7 + 0.3 * vn(Math.atan2(z, x) * 9 + 4, 1.3));
  return h;
}

// ── 공용 도구 ─────────────────────────────────────────────────────────────────
function noOut<T extends THREE.Material>(m: T): T { m.userData.outlineParameters = { visible: false }; return m; }
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** 각도 θ·반경 R 에 놓는 로컬 프레임: 로컬 +z = 중앙을 향함, 로컬 +x = 각도가 커지는 방향 */
function frame(theta: number, R: number, y = 0): THREE.Matrix4 {
  const ry = Math.atan2(-Math.cos(theta), -Math.sin(theta));
  return new THREE.Matrix4().makeRotationY(ry).setPosition(Math.cos(theta) * R, y, Math.sin(theta) * R);
}
function at(g: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry { g.applyMatrix4(m); return g; }

/** 재질별 병합 — 정점색(색·접지 음영) 굽기, 필요한 키만 UV 유지 */
class Batch {
  private groups = new Map<string, THREE.BufferGeometry[]>();
  constructor(private uvKeys: Set<string>) {}
  add(key: string, g: THREE.BufferGeometry, color: number | THREE.Color = 0xffffff, ao?: (x: number, y: number, z: number, ny: number) => number) {
    const keepUv = this.uvKeys.has(key);
    for (const n of Object.keys(g.attributes)) if (n !== "position" && n !== "normal" && !(keepUv && n === "uv")) g.deleteAttribute(n);
    if (!g.attributes.normal) g.computeVertexNormals();
    const cnt = g.attributes.position.count;
    if (keepUv && !g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(cnt * 2), 2));
    if (!g.index) { const ix = cnt > 65535 ? new Uint32Array(cnt) : new Uint16Array(cnt); for (let i = 0; i < cnt; i++) ix[i] = i; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
    const C = color instanceof THREE.Color ? color : new THREE.Color(color), p = g.attributes.position, nm = g.attributes.normal, col = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) { const k = ao ? ao(p.getX(i), p.getY(i), p.getZ(i), nm.getY(i)) : 1; col[i * 3] = C.r * k; col[i * 3 + 1] = C.g * k; col[i * 3 + 2] = C.b * k; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    let l = this.groups.get(key); if (!l) { l = []; this.groups.set(key, l); } l.push(g);
  }
  build(group: THREE.Group, mats: Record<string, THREE.Material>, opt: { shadow: (k: string) => boolean; name?: (k: string) => string }) {
    for (const [key, list] of this.groups) {
      const mat = mats[key]; if (!mat) { for (const g of list) g.dispose(); continue; }
      const merged = mergeGeometries(list, false); for (const g of list) g.dispose(); if (!merged) continue;
      const m = new THREE.Mesh(merged, mat); m.castShadow = opt.shadow(key); m.receiveShadow = true; m.name = opt.name?.(key) ?? key;
      group.add(m);
    }
    this.groups.clear();
  }
}

/** 단면 폴리라인(r,y)을 축 회전 — 단면 모서리마다 정점을 따로 둬 각진 몰딩/계단이 또렷. ao = 점별 음영 */
interface PP { r: number; y: number; ao?: number }
function revolve(pts: PP[], a0: number, a1: number, seg: number, edgeCol?: (e: number) => number): { g: THREE.BufferGeometry; cols: Float32Array } {
  const pos: number[] = [], idx: number[] = [], col: number[] = [], C = new THREE.Color();
  for (let e = 0; e < pts.length - 1; e++) {
    const p0 = pts[e], p1 = pts[e + 1], base = pos.length / 3;
    C.setHex(edgeCol ? edgeCol(e) : 0xffffff);
    for (let s = 0; s <= seg; s++) {
      const a = a0 + ((a1 - a0) * s) / seg, c = Math.cos(a), sn = Math.sin(a);
      pos.push(c * p0.r, p0.y, sn * p0.r, c * p1.r, p1.y, sn * p1.r);
      const k0 = p0.ao ?? 1, k1 = p1.ao ?? 1;
      col.push(C.r * k0, C.g * k0, C.b * k0, C.r * k1, C.g * k1, C.b * k1);
    }
    for (let s = 0; s < seg; s++) { const i = base + s * 2; idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return { g, cols: new Float32Array(col) };
}
/** [0,2π]에서 무너진 구간(과 추가로 뺄 구간)을 제외한 연속 구간들 */
function intervals(excl: [number, number][]): [number, number][] {
  const ex = [...excl].sort((a, b) => a[0] - b[0]); const out: [number, number][] = []; let cur = 0;
  for (const [a, b] of ex) { if (a > cur) out.push([cur, a]); cur = Math.max(cur, b); }
  if (cur < TAU) out.push([cur, TAU]); return out;
}

// ── 셰이더 공용(불빛) ────────────────────────────────────────────────────────
// 규칙적으로 놓인 불(안쪽 화로 8 · 관문 화로 8 · 벽 횃불 64 · 시련의 심장)을 '가장 가까운 몇 개'만 계산 → 점광원 없이 O(1)
const FIRE_GLSL = `
uniform float uTgTime; uniform float uTgFireK;
float tgAtt(vec3 d, float R){ float dd = dot(d, d); float f = clamp(1.0 - dd / (R * R), 0.0, 1.0); return f * f / (1.0 + dd * 0.06); }
float tgLam(vec3 n, vec3 d){ return max(dot(n, normalize(d)) * 0.8 + 0.2, 0.0); }
vec3 tgFire(vec3 wp, vec3 n){
  vec3 acc = vec3(0.0);
  float a = atan(wp.z, wp.x), r = length(wp.xz);
  if (abs(r - ${BRAZIER_R.toFixed(1)}) < 20.0) {
    float st = 0.7853982, k0 = floor((a - st * 0.5) / st + 0.5);
    for (int j = -1; j <= 1; j++) {
      float aa = (k0 + float(j)) * st + st * 0.5;
      vec3 d = vec3(cos(aa) * ${BRAZIER_R.toFixed(1)}, 4.1, sin(aa) * ${BRAZIER_R.toFixed(1)}) - wp;
      float fl = 0.84 + 0.1 * sin(uTgTime * 9.1 + aa * 7.0) + 0.06 * sin(uTgTime * 15.3 + aa * 3.0);
      acc += vec3(1.0, 0.58, 0.28) * tgAtt(d, 19.0) * tgLam(n, d) * fl;
    }
  }
  if (r > 82.0) {
    float st = 1.5707963, ga = floor(a / st + 0.5) * st;
    for (int j = -1; j <= 1; j += 2) {
      float aa = ga + float(j) * 0.095;
      vec3 d = vec3(cos(aa) * 104.0, 4.4, sin(aa) * 104.0) - wp;
      float fl = 0.84 + 0.1 * sin(uTgTime * 8.3 + aa * 5.0) + 0.06 * sin(uTgTime * 14.1 + aa * 9.0);
      acc += vec3(1.0, 0.58, 0.28) * tgAtt(d, 19.0) * tgLam(n, d) * fl;
    }
    float st2 = ${(TAU / TORCH_N).toFixed(7)}, k1 = floor((a - st2 * 0.5) / st2 + 0.5);
    for (int j = -1; j <= 1; j++) {
      float aa = (k1 + float(j)) * st2 + st2 * 0.5;
      float gd = abs(mod(aa + 0.7853982, 1.5707963) - 0.7853982);
      if (gd < 0.085) continue;
      vec3 d = vec3(cos(aa) * 111.9, 6.5, sin(aa) * 111.9) - wp;
      float fl = 0.8 + 0.2 * sin(uTgTime * 11.0 + aa * 31.0);
      acc += vec3(1.0, 0.6, 0.3) * tgAtt(d, 11.0) * tgLam(n, d) * 0.6 * fl;
    }
  }
  if (r < 34.0) {
    vec3 d = vec3(0.0, 11.5, 0.0) - wp;
    acc += vec3(1.0, 0.1, 0.07) * tgAtt(d, 34.0) * tgLam(n, d) * 2.4 * (0.75 + 0.25 * sin(uTgTime * 2.2));
  }
  return acc * uTgFireK;
}`;

interface Shared { time: THREE.IUniform; fireK: THREE.IUniform; noise: THREE.Texture }
interface EnvOpt {
  key: string; fire?: boolean;
  tri?: { a: THREE.Texture; h: THREE.Texture; s: number; b: number; m?: number; joint?: number };
  dirt?: number;   // 지면 근처 그을음·흙 얼룩(0..1)
  dust?: number;   // 윗면에 쌓인 모래 먼지(0..1)
  wind?: boolean;  // 천(깃발): uv.y=1이 매달린 쪽
  patina?: number; // 청동 녹(0..1)
}
/** 표준 PBR 재질에 트라이플래너·불빛·먼지·바람을 주입(같은 옵션 조합은 셰이더 프로그램 공유) */
function envMat(m: THREE.MeshStandardMaterial, U: Shared, o: EnvOpt): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTgTime = U.time; sh.uniforms.uTgFireK = U.fireK; sh.uniforms.tgNoise = { value: U.noise };
    if (o.tri) { sh.uniforms.uTriA = { value: o.tri.a }; sh.uniforms.uTriH = { value: o.tri.h }; sh.uniforms.uTriS = { value: o.tri.s }; sh.uniforms.uTriB = { value: o.tri.b }; }
    sh.vertexShader = "varying vec3 vTgP; varying vec3 vTgN;\n" + (o.wind ? "uniform float uTgTime;\n" : "") + sh.vertexShader
      .replace("#include <begin_vertex>", o.wind ? `#include <begin_vertex>
        { float hang = pow(clamp(1.0 - uv.y, 0.0, 1.0), 1.25);
          float ph = position.x * 0.31 + position.z * 0.23;
          float w = sin(uTgTime * 2.2 + ph + uv.y * 5.0) * 0.42 + sin(uTgTime * 3.9 + ph * 1.7 + uv.y * 11.0) * 0.12;
          transformed += normal * w * hang + vec3(0.0, -abs(w) * 0.08 * hang, 0.0); }` : "#include <begin_vertex>")
      .replace("#include <project_vertex>", `#include <project_vertex>
        { vec4 tgW = vec4(transformed, 1.0); vec3 tgNo = objectNormal;
          #ifdef USE_INSTANCING
            tgW = instanceMatrix * tgW; tgNo = mat3(instanceMatrix) * tgNo;
          #endif
          tgW = modelMatrix * tgW; vTgP = tgW.xyz; vTgN = normalize(mat3(modelMatrix) * tgNo); }`);
    let frag = "varying vec3 vTgP; varying vec3 vTgN;\nuniform sampler2D tgNoise;\n" + FIRE_GLSL + "\n";
    if (o.tri) frag += "uniform sampler2D uTriA; uniform sampler2D uTriH; uniform float uTriS; uniform float uTriB;\n";
    let mapPart = "#include <map_fragment>\n float tgCav = 1.0; float triH = 0.5;\n";
    if (o.tri) mapPart += `
      vec3 tw = pow(abs(normalize(vTgN)), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
      vec2 uvX = vTgP.zy * uTriS, uvY = vTgP.xz * uTriS, uvZ = vTgP.xy * uTriS;
      vec3 triA = texture2D(uTriA, uvX).rgb * tw.x + texture2D(uTriA, uvY).rgb * tw.y + texture2D(uTriA, uvZ).rgb * tw.z;
      diffuseColor.rgb *= mix(vec3(1.0), triA * 2.0, ${(o.tri.m ?? 0.7).toFixed(2)});
      triH = texture2D(uTriH, uvX).r * tw.x + texture2D(uTriH, uvY).r * tw.y + texture2D(uTriH, uvZ).r * tw.z;
      tgCav = mix(${(1 - (o.tri.joint ?? 0.45)).toFixed(2)}, 1.0, smoothstep(0.12, 0.5, triH)); // 줄눈·패인 곳 음영
      diffuseColor.rgb *= tgCav;`;
    if (o.patina) mapPart += `
      { float pn = texture2D(tgNoise, vTgP.xz * 0.21 + vTgP.y * 0.13).g; float up = normalize(vTgN).y;
        float k = smoothstep(0.55, 0.85, pn + up * 0.18) * ${o.patina.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.26, 0.2), k); }`;
    if (o.dirt) mapPart += `\n diffuseColor.rgb *= mix(${(1 - o.dirt).toFixed(2)}, 1.0, smoothstep(0.2, 2.6, vTgP.y));`;
    if (o.dust) mapPart += `\n { float up = normalize(vTgN).y; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.25, 0.15), smoothstep(0.62, 0.95, up) * ${o.dust.toFixed(2)} * (0.55 + 0.45 * texture2D(tgNoise, vTgP.xz * 0.37).a)); }`;
    sh.fragmentShader = frag + sh.fragmentShader
      .replace("#include <map_fragment>", mapPart)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n" + (o.tri ? "roughnessFactor = clamp(roughnessFactor + (0.55 - triH) * 0.3, 0.25, 1.0);" : "") + (o.patina ? "roughnessFactor = mix(roughnessFactor, 0.85, smoothstep(0.55, 0.85, texture2D(tgNoise, vTgP.xz * 0.21 + vTgP.y * 0.13).g) * " + o.patina.toFixed(2) + ");" : ""))
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + (o.tri ? `
        { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float hx = dFdx(triH), hy = dFdy(triH);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
          vec3 grad = sign(det) * (hx * r1 + hy * r2) * uTriB; normal = normalize(abs(det) * normal - grad); }` : ""))
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + (o.fire ? "totalEmissiveRadiance += diffuseColor.rgb * tgFire(vTgP, normalize(vTgN));" : ""))
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= tgCav; reflectedLight.indirectSpecular *= tgCav;");
  };
  m.customProgramCacheKey = () => "tg_" + o.key;
  return noOut(m);
}

// ── 바닥(단 · 석판 · 모래) 셰이더 ─────────────────────────────────────────────
function groundMat(U: Shared, tex: { stoneA: THREE.Texture; stoneN: THREE.Texture; sandN: THREE.Texture; mask: { value: THREE.Texture | null } }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTgTime = U.time; sh.uniforms.uTgFireK = U.fireK; sh.uniforms.tgNoise = { value: U.noise };
    sh.uniforms.tgStoneA = { value: tex.stoneA }; sh.uniforms.tgStoneN = { value: tex.stoneN }; sh.uniforms.tgSandN = { value: tex.sandN }; sh.uniforms.tgMask = tex.mask;
    sh.vertexShader = "varying vec3 vTgP; varying vec3 vTgN;\n" + sh.vertexShader.replace("#include <project_vertex>", `#include <project_vertex>
      vTgP = (modelMatrix * vec4(transformed, 1.0)).xyz; vTgN = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = `varying vec3 vTgP; varying vec3 vTgN;
uniform sampler2D tgNoise; uniform sampler2D tgStoneA; uniform sampler2D tgStoneN; uniform sampler2D tgSandN; uniform sampler2D tgMask;
${FIRE_GLSL}
float tgH(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 tgH2(vec2 p){ return vec2(tgH(p), tgH(p + 17.31)); }
// 보로노이 경계(F2-F1) — 불에 그을려 갈라진 땅의 각진 금(그을음 구역에서만 계산)
float tgVor(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 r = g + tgH2(i + g) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return sqrt(d2) - sqrt(d1); }
` + sh.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
  vec2 gp = vTgP.xz;
  float gr = length(gp), gang = atan(gp.y, gp.x);
  vec2 grd = gp / max(gr, 1e-4), gtn = vec2(-grd.y, grd.x);
  float gpx = max(length(fwidth(gp)), 1e-4);                 // 픽셀 하나가 덮는 월드 길이(m) — 먼 곳 무늬 앨리어싱 억제
  vec4 gmk = texture2D(tgMask, gp / ${MASK_SPAN.toFixed(1)} + 0.5);
  vec4 gnL = texture2D(tgNoise, gp * 0.0061 + vec2(0.13, 0.71));
  vec4 gnM = texture2D(tgNoise, gp * 0.033 + vec2(0.57, 0.21));
  // 석판 위로 모래가 밀려든 경계 — 굵은 굴곡 + 잔물결(가장자리가 흐릿하게 번지지 않고 또렷하게 들쭉날쭉)
  vec4 gnH = texture2D(tgNoise, gp * 0.21 + vec2(0.31, 0.83));
  float rSand = 45.0 + (gnL.r - 0.5) * 16.0 + (gnM.g - 0.5) * 6.0 + (gnH.r - 0.5) * 1.6;
  float sandW = smoothstep(rSand - 0.35, rSand + 0.45, gr);
  sandW = max(sandW, smoothstep(0.35, 0.55, gmk.a + (gnH.g - 0.5) * 0.3));
  sandW *= smoothstep(16.3, 16.9, gr);
  vec3 gAlb; float gRough; float gMetal = 0.0; vec2 gNp = vec2(0.0); float gAO = 1.0; vec3 gEm = vec3(0.0);
  if (gr < 16.9) {
    // ── 시련의 단: 붉은 흑대리석(광택) + 흰 결 + 금 상감 고리 · 큰 판석 줄눈 · 바깥 경사로 계단석
    float vein = 1.0 - smoothstep(0.0, 0.028 + gpx * 0.5, abs(texture2D(tgNoise, gp * 0.045 + 0.3).g - 0.5));
    float vein2 = 1.0 - smoothstep(0.0, 0.016 + gpx * 0.5, abs(texture2D(tgNoise, gp * 0.12 + 0.7).b - 0.5));
    vec3 m0 = mix(vec3(0.03, 0.012, 0.013), vec3(0.075, 0.03, 0.028), gnM.r);
    gAlb = mix(m0, vec3(0.5, 0.38, 0.3), vein * 0.5 + vein2 * 0.25);
    gRough = 0.16 + gnM.b * 0.12;
    float ring = gr < 5.1 ? 0.0 : gr < 9.9 ? 1.0 : 2.0;
    float nseg = ring < 0.5 ? 1.0 : ring < 1.5 ? 8.0 : 16.0;
    float sa = fract((gang / 6.2831853) * nseg + ring * 0.5);
    float slab = min(min(abs(gr - 5.1), abs(gr - 9.9)), ring < 0.5 ? 9.0 : min(sa, 1.0 - sa) * 6.2831853 * gr / nseg);
    float sj = 1.0 - smoothstep(0.02, 0.02 + gpx * 1.2, slab);
    gAlb *= 1.0 - sj * 0.75; gRough = mix(gRough, 0.7, sj);
    float gold = 1.0 - smoothstep(0.09, 0.09 + gpx, abs(gr - 14.1));
    gold = max(gold, 1.0 - smoothstep(0.05, 0.05 + gpx, abs(gr - 9.6)));
    gold = max(gold, 1.0 - smoothstep(0.07, 0.07 + gpx, abs(gr - 4.8)));
    gold = max(gold, (1.0 - smoothstep(0.045, 0.045 + gpx, abs(fract(gang / 6.2831853 * 8.0 + 0.5) - 0.5) * 6.2831853 / 8.0 * gr)) * step(9.6, gr) * step(gr, 14.1));
    gAlb = mix(gAlb, vec3(0.78, 0.52, 0.2), gold); gRough = mix(gRough, 0.28, gold); gMetal = gold;
    float rampK = smoothstep(14.3, 14.55, gr);
    if (rampK > 0.0) {
      float st = fract((gr - 14.45) / 0.55);
      float ed = 1.0 - smoothstep(0.0, 0.06 + gpx, min(st, 1.0 - st) * 0.55);
      vec3 stepC = vec3(0.3, 0.25, 0.21) * (0.8 + 0.3 * gnM.a) * (0.75 + 0.5 * tgH(vec2(floor((gr - 14.45) / 0.55), floor(gang * 12.0))));
      gAlb = mix(gAlb, mix(stepC, stepC * 0.45, ed), rampK); gRough = mix(gRough, 0.82, rampK); gMetal *= 1.0 - rampK;
      gNp += grd * ed * 0.4 * rampK;
    }
  } else {
    vec3 pav = vec3(0.0); float pavR = 0.8; vec2 pavN = vec2(0.0); float pavAO = 1.0; float lane = 0.0; float hole = 0.0; float holeE = 1.0;
    if (sandW < 0.999) {
      // ── 동심원 석판: 링 폭 2m · 둘레 2.4m 내외 · 링마다 엇갈림. 돌마다 색·기울기·결 오프셋이 다르고 모서리는 둥글게 닳음
      float R0 = 16.9, W = 2.0;
      float rr = gr - R0, ringI = floor(rr / W), fr = rr / W - ringI;
      float rm = R0 + (ringI + 0.5) * W;
      float n = max(8.0, floor(6.2831853 * rm / 2.4));
      float a01 = gang / 6.2831853 + 0.5 + tgH(vec2(ringI, 3.1));
      float sa = a01 * n, seg = floor(sa), ft = sa - seg;
      seg = mod(seg, n);
      float segL = 6.2831853 * gr / n;
      vec2 sid = vec2(ringI, seg);
      float sh = tgH(sid), sh2 = tgH(sid + 7.7), sh3 = tgH(sid + 3.3);
      float dR = min(fr, 1.0 - fr) * W, dT = min(ft, 1.0 - ft) * segL;
      // 모서리는 돌마다 다르게 깨지고(고주파 노이즈) 줄눈 폭도 들쭉날쭉 — 타일처럼 반듯한 격자 느낌 제거
      float chip = (texture2D(tgNoise, gp * 0.9).a - 0.5) * 0.09 + (gnH.b - 0.5) * 0.05;
      float e = min(dR, dT) + chip;
      float jw = 0.022 + gpx * 0.7 + gnH.a * 0.02;
      float joint = 1.0 - smoothstep(jw, jw + 0.02 + gpx, e);
      float bev = 1.0 - smoothstep(jw, jw + 0.11, e);
      vec2 edir = (dR < dT) ? grd * (fr < 0.5 ? -1.0 : 1.0) : gtn * (ft < 0.5 ? -1.0 : 1.0);
      vec2 suv = gp * 0.33 + vec2(sh, sh2) * 7.0;
      vec3 sd = textureGrad(tgStoneA, suv, dFdx(gp * 0.33), dFdy(gp * 0.33)).rgb;
      vec3 snr = textureGrad(tgStoneN, suv, dFdx(gp * 0.33), dFdy(gp * 0.33)).xyz * 2.0 - 1.0;
      // 돌 색: 회백·담황 트래버틴이 섞이고, 가끔 짙은 회석·장밋빛 돌
      vec3 stoneC = mix(vec3(0.33, 0.31, 0.28), vec3(0.47, 0.43, 0.36), sh);
      stoneC = mix(stoneC, vec3(0.23, 0.22, 0.21), step(0.86, sh2) * 0.85);
      stoneC = mix(stoneC, vec3(0.44, 0.34, 0.3), step(sh2, 0.1) * 0.7);
      stoneC *= 0.58 + sd * 0.9;
      stoneC *= mix(0.84, 1.0, smoothstep(0.0, 0.22, e));            // 가장자리 때
      stoneC *= 0.92 + 0.16 * gnM.a;                                  // 넓은 얼룩(밟혀 닳은 곳·그늘진 곳)
      // 금 간 돌(일부): 돌 중심을 지나는 가는 금 — 옅게
      if (sh3 > 0.86) {
        vec2 lc = vec2((ft - 0.5) * segL, (fr - 0.5) * W);
        float ca = sh * 6.2831853; vec2 cn = vec2(cos(ca), sin(ca));
        float cd = abs(dot(lc, cn) + (texture2D(tgNoise, gp * 0.6).r - 0.5) * 0.5);
        float crack = (1.0 - smoothstep(0.008, 0.008 + gpx, cd)) * smoothstep(0.1, 0.5, e);
        stoneC *= 1.0 - crack * 0.45;
      }
      // 줄눈: 어두운 흙 ↔ 바깥쪽일수록 모래가 차서 밝음
      vec3 jointC = mix(vec3(0.085, 0.07, 0.058), vec3(0.34, 0.26, 0.17), clamp(smoothstep(26.0, 44.0, gr) * 0.8 + (gnM.b - 0.4) * 0.6, 0.0, 1.0));
      pav = mix(stoneC, jointC, joint);
      pavR = mix(0.7 - 0.14 * sh * smoothstep(40.0, 20.0, gr), 0.95, joint);
      pavN = edir * bev * bev * 0.45 * (1.0 - joint) + (vec2(sh, sh2) - 0.5) * 0.05 + snr.xy * 0.3 * (1.0 - joint);
      pavAO = 1.0 - joint * 0.5;
      hole = step(sh3, 0.03) * step(24.0, gr);   // 빠진 판석 — 모래로 메워짐(주변 돌보다 꺼진 구덩이)
      holeE = smoothstep(0.0, 0.32, e);
      // 청동 상감 길(8방향) — 단에서 모래 경계까지. 낮은 해에 번쩍이지 않게 거칠고 어두운 고동색 + 녹
      float sec = 0.7853982, la = gang - sec * floor(gang / sec + 0.5), ld = abs(la) * gr;
      lane = (1.0 - smoothstep(0.16, 0.16 + gpx * 1.2, ld)) * (1.0 - hole);
      float groove = (1.0 - smoothstep(0.22, 0.22 + gpx, ld)) - lane;
      float notch = step(0.86, fract(gr * 0.5)) * lane;
      vec3 bronze = mix(vec3(0.27, 0.15, 0.06), vec3(0.1, 0.2, 0.15), smoothstep(0.45, 0.8, gnM.r) * 0.8);
      pav = mix(pav, vec3(0.05, 0.04, 0.035), clamp(groove, 0.0, 1.0));
      pav = mix(pav, bronze * (1.0 - notch * 0.6), lane);
      pavR = mix(pavR, 0.52 + notch * 0.3, lane);
      pavN = mix(pavN, vec2(0.0), lane);
    }
    vec3 sand = vec3(0.0); float sandR = 0.93; vec2 sandN = vec2(0.0);
    float sw = max(sandW, hole);
    if (sw > 0.001) {
      // ── 고른 모래: 넓은 색 얼룩 · 갈퀴로 고른 동심원 결(전투로 흐트러진 곳은 끊김) · 고운 입자 노멀 · 젖은 얼룩
      // 황금빛 경기장 모래(정점 조명이 서늘해도 창백해지지 않게 채도 유지)
      sand = mix(vec3(0.4, 0.27, 0.14), vec3(0.55, 0.39, 0.21), gnL.g * 0.55 + gnM.r * 0.45);
      sand = mix(sand, vec3(0.3, 0.2, 0.12), smoothstep(0.62, 0.86, gnM.a) * 0.4);    // 젖거나 다져진 얼룩
      sand = mix(sand, vec3(0.6, 0.47, 0.3), smoothstep(0.66, 0.9, gnH.b) * 0.25);    // 햇볕에 바랜 마른 모래
      // 갈퀴로 고른 동심원 결 — 일부 넓은 구역에만, 흔들리며 이어지다 사라짐(전투로 흐트러진 곳은 굵은 노이즈로 지워짐)
      float rake = smoothstep(0.42, 0.62, gnL.b) * smoothstep(52.0, 64.0, gr) * (1.0 - smoothstep(98.0, 106.0, gr));
      rake *= 1.0 - smoothstep(0.5, 0.8, gnM.g) * 0.9;
      rake *= 1.0 - smoothstep(0.1, 0.32, gpx / 0.55);
      float ph = gr * 11.4240 + (gnM.r - 0.5) * 3.0 + (gnH.a - 0.5) * 0.8;  // 2π/0.55 + 손으로 그은 듯 흔들린 선
      sand *= 1.0 + sin(ph) * 0.025 * rake;
      sandN += grd * cos(ph) * 0.075 * rake;
      vec3 sn = texture2D(tgSandN, gp * 0.85).xyz * 2.0 - 1.0;
      vec3 sn2 = texture2D(tgSandN, gp * 0.19 + 0.5).xyz * 2.0 - 1.0;
      sandN += sn.xy * 0.26 + sn2.xy * 0.12;
      float glint = step(0.985, tgH(floor(gp * 18.0))) * (1.0 - smoothstep(0.02, 0.06, gpx));
      sandR = 0.93 - glint * 0.6;
    }
    // 빠진 판석 자리: 그늘진 구덩이(가장자리로 갈수록 어둡고, 안쪽으로 기운 모래면)
    float hk = hole * (1.0 - sandW);
    sand *= 1.0 - hk * (0.22 + 0.4 * (1.0 - holeE));
    gAlb = mix(pav, sand, sw); gRough = mix(pavR, sandR, sw); gNp = mix(pavN, sandN, sw); gMetal = lane * (1.0 - sw) * 0.92; gAO = mix(pavAO, 1.0 - hk * 0.4 * (1.0 - holeE), sw);
  }
  // 그을음(불탄 자국) + 갈라진 틈의 잔불(맥동)
  float sc = gmk.g;
  gAlb *= mix(1.0, 0.12, smoothstep(0.08, 0.75, sc) * (0.75 + 0.25 * gnH.r)); gRough = mix(gRough, 0.97, sc); gMetal *= 1.0 - sc;
  if (sc > 0.5) { // 한가운데의 가는 금(보로노이 경계) 사이로만 잔불이 숨 쉼 — 웅덩이처럼 번지지 않게
    float ed = tgVor(gp * 1.35 + gnH.rg * 0.8);
    float cr = 1.0 - smoothstep(0.0, 0.035 + gpx * 1.4, ed);
    float core = smoothstep(0.5, 0.92, sc);
    float pulse = 0.5 + 0.5 * sin(uTgTime * 1.4 + gp.x * 0.35 + gp.y * 0.2);
    gAlb *= 1.0 - cr * 0.6 * core;
    gEm += vec3(1.9, 0.45, 0.06) * cr * core * core * (0.35 + 0.65 * pulse);
  }
  // 오래된 핏자국·녹물 얼룩(아주 옅게)
  gAlb = mix(gAlb, gAlb * vec3(0.5, 0.3, 0.26), gmk.b * 0.6);
  // 접지 음영: 마스크(석상·기둥·화로 밑) + 벽 밑
  gAO *= 1.0 - gmk.r * 0.78;
  gAO *= 1.0 - smoothstep(103.0, 112.6, gr) * 0.5;
  vec3 gNW = normalize(vTgN + vec3(gNp.x, 0.0, gNp.y));
  diffuseColor.rgb = gAlb;
  gEm += gAlb * tgFire(vTgP, gNW);
  // 단 위 심장의 붉은 반사광(광택 대리석이 붉게 젖음)
  gEm += gAlb * vec3(1.0, 0.12, 0.08) * (1.0 - smoothstep(4.0, 18.0, gr)) * 0.5 * (0.7 + 0.3 * sin(uTgTime * 2.2));`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n roughnessFactor = gRough;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n metalnessFactor = gMetal;")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n normal = normalize((viewMatrix * vec4(gNW, 0.0)).xyz);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += gEm;")
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO; reflectedLight.directDiffuse *= mix(1.0, gAO, 0.6);");
  };
  m.customProgramCacheKey = () => "tg_ground";
  return noOut(m);
}

// ── 사용자 셰이더(안개 포함) ──────────────────────────────────────────────────
const SH_VERT = `#include <fog_pars_vertex>
varying vec2 vUv; varying vec3 vW; varying vec3 vN; varying vec3 vV;
void main(){
  vUv = uv; vec4 lp = vec4(position, 1.0); vec3 ln = normal;
  #ifdef USE_INSTANCING
    lp = instanceMatrix * lp; ln = mat3(instanceMatrix) * ln;
  #endif
  vec4 w = modelMatrix * lp; vW = w.xyz; vN = normalize(mat3(modelMatrix) * ln); vV = normalize(cameraPosition - w.xyz);
  vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
function shaderMat(uniforms: Record<string, THREE.IUniform>, frag: string, o: Partial<THREE.ShaderMaterialParameters> = {}, vert = SH_VERT): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), vertexShader: vert, fog: true, fragmentShader: `#include <fog_pars_fragment>\nvarying vec2 vUv; varying vec3 vW; varying vec3 vN; varying vec3 vV;\n${frag}`, ...o });
  Object.assign(m.uniforms, uniforms);
  return noOut(m);
}
/** 불꽃 — 원통형 빌보드(인스턴스), 노이즈로 일렁이는 물방울꼴, HDR(블룸) */
function flameMat(U: Shared): THREE.ShaderMaterial {
  const vert = `#include <fog_pars_vertex>
varying vec2 vUv; varying float vSeed;
void main(){
  vUv = uv;
  vec4 c4 = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); vec3 c = c4.xyz;
  float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
  vSeed = fract(sin(dot(c.xz, vec2(12.9898, 78.233))) * 43758.5453);
  vec3 tc = cameraPosition - c; tc.y = 0.0; tc = normalize(tc + vec3(1e-4, 0.0, 0.0));
  vec3 rt = vec3(tc.z, 0.0, -tc.x);
  vec3 wp = c + rt * position.x * sx + vec3(0.0, position.y * sy, 0.0);
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0); gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: vert,
    fragmentShader: `#include <fog_pars_fragment>
uniform float uTgTime; uniform sampler2D tgNoise; varying vec2 vUv; varying float vSeed;
void main(){
  vec2 uv = vUv; float t = uTgTime * 1.7 + vSeed * 10.0;
  vec2 q = vec2(uv.x * 0.9 + vSeed, uv.y * 1.3 - t);
  float n1 = texture2D(tgNoise, q * 0.4).r, n2 = texture2D(tgNoise, q * 0.9 + 0.3).g;
  float x = (uv.x - 0.5) * 2.0 + (n1 - 0.5) * 0.7 * uv.y;
  float w = mix(0.9, 0.04, pow(uv.y, 0.75));
  float shape = (1.0 - smoothstep(w * 0.45, w, abs(x))) * smoothstep(0.0, 0.07, uv.y) * (1.0 - smoothstep(0.45, 1.0, uv.y + (n2 - 0.5) * 0.5));
  float core = (1.0 - smoothstep(0.0, w * 0.55, abs(x))) * (1.0 - smoothstep(0.08, 0.5, uv.y));
  vec3 col = mix(vec3(1.3, 0.22, 0.03), vec3(2.6, 1.05, 0.28), shape);
  col = mix(col, vec3(3.4, 2.4, 1.3), core * 0.85);
  float a = clamp(shape * (0.7 + 0.3 * n2), 0.0, 1.0);
  gl_FragColor = vec4(col, a);
  #include <fog_fragment>
}`,
  });
  m.uniforms.uTgTime = U.time; m.uniforms.tgNoise = { value: U.noise };
  return noOut(m);
}
/** GPU 불티 — 위치·수명은 셰이더가 시간으로 계산(매 프레임 CPU 갱신 없음) */
function emberPoints(U: Shared, bases: THREE.Vector3[], per: number, o: { rise: number; spread: number; size: number; color: [number, number, number]; life: number }, viewH: THREE.IUniform): THREE.Points {
  const n = bases.length * per, pos = new Float32Array(n * 3), seed = new Float32Array(n), rng = mulberry(0xe3b + n);
  bases.forEach((b, i) => { for (let k = 0; k < per; k++) { const j = i * per + k; pos[j * 3] = b.x; pos[j * 3 + 1] = b.y; pos[j * 3 + 2] = b.z; seed[j] = rng(); } });
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTgTime: U.time, uViewH: viewH, uRise: { value: o.rise }, uSpread: { value: o.spread }, uSize: { value: o.size }, uCol: { value: new THREE.Vector3(...o.color) }, uLife: { value: o.life } },
    vertexShader: `uniform float uTgTime; uniform float uViewH; uniform float uRise; uniform float uSpread; uniform float uSize; uniform float uLife; attribute float aSeed; varying float vA;
void main(){
  float life = uLife * (0.7 + aSeed * 0.6), k = fract(uTgTime / life + aSeed * 7.13), sw = aSeed * 50.0;
  vec3 p = position;
  p.x += (sin(uTgTime * 1.3 + sw) * 0.35 + cos(sw)) * uSpread * k;
  p.z += (cos(uTgTime * 1.1 + sw) * 0.35 + sin(sw)) * uSpread * k;
  p.y += k * uRise * (0.7 + aSeed * 0.6);
  vA = sin(k * 3.14159) * (0.65 + 0.35 * sin(uTgTime * 17.0 + sw));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize * (0.6 + aSeed * 0.8) * uViewH * projectionMatrix[1][1] * 0.5 / -mv.z;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `uniform vec3 uCol; varying float vA;
void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; gl_FragColor = vec4(uCol * (0.6 + 1.4 * smoothstep(0.25, 0.0, d)), a); }`,
  });
  const pts = new THREE.Points(g, noOut(m)); pts.frustumCulled = false; return pts;
}

// ═════════════════════════════════════════════════════════════════════════════
export interface TrialCtx {
  group: THREE.Group; colliders: StageCollider[]; anim: ((t: number, dt: number) => void)[];
  renderer: THREE.WebGLRenderer; aniso: number;
  focus: { player: THREE.Vector3; camera: THREE.Vector3 };
}
export interface TrialBuilt { ground: THREE.Mesh; envRT: THREE.WebGLRenderTarget | null }

export function buildTrialWorld(ctx: TrialCtx): TrialBuilt {
  const { group, colliders, anim } = ctx;
  const rng = mulberry(0x7a1a7), g = trialHeight;
  const U: Shared = { time: { value: 0 }, fireK: { value: 2.3 }, noise: noiseTexture() };
  const viewH: THREE.IUniform = { value: ctx.renderer.domElement.height || 900 };
  anim.push((t) => { U.time.value = t; viewH.value = ctx.renderer.domElement.height || 900; });
  const B = new Batch(new Set(["wood", "cloth"]));
  const stamps: MaskStamp[] = [];
  const col = (x: number, z: number, r: number, top: number, climb = false) => colliders.push({ x, z, r, top, climb });
  const shade = (base: number, k = 0.55, h = 2.4) => (_x: number, y: number) => k + (1 - k) * ss(base, base + h, y); // 아래쪽 접지 음영
  /** revolve 결과는 이미 정점색(단면 음영)을 가짐 — Batch 의 색 덮어쓰기를 되돌려 보존 */
  const addRaw = (key: string, gg: THREE.BufferGeometry) => {
    const saved = (gg.getAttribute("color") as THREE.BufferAttribute).array.slice() as Float32Array;
    B.add(key, gg, 0xffffff);
    gg.setAttribute("color", new THREE.BufferAttribute(saved, 3));
  };
  const gateSpots: number[] = []; // 관문 앞 우리·거치대(무기 도구 정의 뒤에 배치)
  // 깨진 석재 덩어리 — 변형(정점 용접+노이즈)은 비싸서 4종만 만들고 복제·크기만 바꿔 쓴다(수백 번 rockify 하던 비용 제거)
  const ROCKS = [0, 1, 2, 3].map((i) => rockify(new THREE.BoxGeometry(1, 0.7, 0.85, 3, 2, 3), 0.085, 1.5, i * 13 + 5));
  const rock = (sx: number, sy: number, sz: number) => ROCKS[Math.floor(rng() * ROCKS.length)].clone().scale(sx, sy, sz);

  // ── 재질 ────────────────────────────────────────────────────────────────
  const ash = ashlarTextures(), stat = statueTextures(), wood = woodTexture();
  const MATS: Record<string, THREE.Material> = {
    ashlar: envMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 }), U, { key: "ashlar", fire: true, tri: { a: ash.albedo, h: ash.height, s: 1 / 7.6, b: 0.85, m: 0.66, joint: 0.45 }, dirt: 0.35, dust: 0.5 }),
    stands: null as unknown as THREE.Material, // 아래에서 ashlar 공유
    statue: envMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74 }), U, { key: "statue", fire: true, tri: { a: stat.albedo, h: stat.height, s: 0.22, b: 0.32, m: 0.45, joint: 0.22 }, dirt: 0.4, dust: 0.5 }),
    bronze: envMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.9 }), U, { key: "bronze", fire: true, patina: 0.6 }),
    gold: envMat(new THREE.MeshStandardMaterial({ color: 0xd9a64e, roughness: 0.3, metalness: 1 }), U, { key: "gold", fire: true }),
    iron: envMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.75 }), U, { key: "iron", fire: true, dust: 0.3 }),
    steel: envMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.55 }), U, { key: "steel", fire: true, dust: 0.35 }), // 낡은 쇠(완전 금속이면 어두운 하늘만 비쳐 검게 보임)
    wood: envMat(new THREE.MeshStandardMaterial({ vertexColors: true, map: wood, color: new THREE.Color(2, 2, 2), roughness: 0.86 }), U, { key: "wood", fire: true, dust: 0.4 }), // 결 텍스처 평균 ≈0.48 → ×2 로 정점색 밝기 유지
    cloth: envMat(new THREE.MeshStandardMaterial({ map: bannerTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 }), U, { key: "cloth", fire: true, wind: true }),
    glow: noOut(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: new THREE.Color(2, 2, 2) })),
    void: noOut(new THREE.MeshBasicMaterial({ color: 0x050303 })),
  };
  MATS.stands = MATS.ashlar;
  (MATS.wood as THREE.MeshStandardMaterial).map!.anisotropy = ctx.aniso;
  const glowM = MATS.glow as THREE.MeshBasicMaterial;
  anim.push((t) => glowM.color.setScalar(1.75 + Math.sin(t * 1.5) * 0.3));

  // ── 1) 바닥 — 극좌표 격자(중앙 촘촘 · 바깥 2m), 높이는 trialHeight 와 동일 ─────────────────
  const maskU: { value: THREE.Texture | null } = { value: null };
  const sd = stoneDetail(), sandN = sandNormal();
  sd.albedo.anisotropy = sd.normal.anisotropy = sandN.anisotropy = ctx.aniso;
  let ground: THREE.Mesh;
  {
    // 바닥 무늬는 픽셀 셰이더가 그리므로 정점은 지형 굴곡만 따라가면 된다(경사로 0.5m · 바깥 2.5m)
    const radii: number[] = []; for (let r = 0; r < 13; r += 1.5) radii.push(r); for (let r = 13; r < 18; r += 0.5) radii.push(r); for (let r = 18; r < 34; r += 4) radii.push(r); for (let r = 34; r <= 132; r += 2.5) radii.push(r);
    const SEG = 320, NR = radii.length, pos = new Float32Array(NR * (SEG + 1) * 3), idx: number[] = [];
    for (let i = 0; i < NR; i++) for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * TAU, x = Math.cos(a) * radii[i], z = Math.sin(a) * radii[i], o = (i * (SEG + 1) + j) * 3;
      pos[o] = x; pos[o + 1] = g(x, z); pos[o + 2] = z;
    }
    for (let i = 0; i < NR - 1; i++) for (let j = 0; j < SEG; j++) { const a = i * (SEG + 1) + j, b = a + SEG + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    ground = new THREE.Mesh(geo, groundMat(U, { stoneA: sd.albedo, stoneN: sd.normal, sandN, mask: maskU }));
    ground.receiveShadow = true; ground.name = "trial_ground"; group.add(ground);
    ground.userData.noTile = true; // 정점 수가 적어 칸 나누기(컬링) 이득보다 분할 비용이 큼 — 픽셀 비용은 컬링과 무관
  }

  // ── 2) 시련의 단 — 오벨리스크 4 · 사슬 · 떠 있는 심장 · 의식 문양 · 빛기둥 ─────────────────────
  {
    const top = 0.45, HEART = V3(0, 11.5, 0);
    // 의식 문양(바닥 데칼, 맥동)
    const ritual = ritualTexture(); ritual.anisotropy = ctx.aniso;
    const decalM = noOut(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.22, 0.1), alphaMap: ritual, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(27, 27), decalM); decal.rotation.x = -Math.PI / 2; decal.position.y = top + 0.012; decal.renderOrder = 2; decal.name = "decal_ritual"; group.add(decal);
    anim.push((t) => { const k = 0.75 + 0.25 * Math.sin(t * 2.2); decalM.color.setRGB(1.5 * k, 0.22 * k, 0.1 * k); decal.rotation.z = t * 0.01; });
    // 오벨리스크(대각선 4) — 받침 3단 + 사각 첨탑 + 금 피라미디온 + 룬 홈(발광)
    const runeCol = runeColumnTexture(5);
    const runeM = noOut(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.3, 0.12), alphaMap: runeCol, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }));
    const anchors: THREE.Vector3[] = [];
    for (const a of STATUE_A) {
      const x = Math.cos(a) * 11.6, z = Math.sin(a) * 11.6, b = g(x, z), M = frame(a, 11.6, b);
      B.add("ashlar", at(new THREE.BoxGeometry(3.4, 0.6, 3.4), new THREE.Matrix4().makeTranslation(0, 0.3, 0).premultiply(M)), 0x3a3634);
      B.add("ashlar", at(new THREE.BoxGeometry(2.8, 0.55, 2.8), new THREE.Matrix4().makeTranslation(0, 0.87, 0).premultiply(M)), 0x2e2a29);
      B.add("gold", at(new THREE.BoxGeometry(2.9, 0.1, 2.9), new THREE.Matrix4().makeTranslation(0, 1.18, 0).premultiply(M)));
      const sh = new THREE.CylinderGeometry(0.78, 1.18, 9.2, 4, 6).rotateY(Math.PI / 4);
      B.add("ashlar", at(sh, new THREE.Matrix4().makeTranslation(0, 1.2 + 4.6, 0).premultiply(M)), 0x24201f, shade(b + 1.2, 0.7, 3));
      B.add("gold", at(new THREE.ConeGeometry(0.98, 1.5, 4).rotateY(Math.PI / 4), new THREE.Matrix4().makeTranslation(0, 1.2 + 9.2 + 0.75, 0).premultiply(M)));
      // 네 면의 룬 홈 — 기울어진 면에 맞춰 살짝 앞
      for (let f = 0; f < 4; f++) {
        const fa = (f / 4) * TAU, tilt = Math.atan2(1.18 - 0.78, 9.2);
        const pl = new THREE.PlaneGeometry(0.62, 7.6).rotateX(-tilt).translate(0, 0, 0.98 * 0.98 * Math.SQRT1_2 * 1.0 + 0.04).rotateY(fa);
        const mesh = new THREE.Mesh(at(pl, new THREE.Matrix4().makeTranslation(0, 1.2 + 4.4, 0).premultiply(M)), runeM); mesh.name = "glow_rune"; group.add(mesh);
      }
      col(x, z, 1.9, b + 10.4);
      anchors.push(V3(x, b + 10.0, z).lerp(V3(0, b + 10, 0), 0.06));
      stamps.push({ x, z, r: 4.2, k: 0.8, ch: 0, soft: 0.3 });
    }
    // 심장을 붙든 쇠고리 + 네 사슬(현수선)
    B.add("iron", new THREE.TorusGeometry(2.5, 0.16, 8, 48).rotateX(Math.PI / 2).translate(HEART.x, HEART.y, HEART.z), 0x3a3330);
    for (let k = 0; k < 4; k++) { const a = STATUE_A[k]; B.add("iron", new THREE.SphereGeometry(0.28, 10, 8).translate(Math.cos(a) * 2.5, HEART.y, Math.sin(a) * 2.5), 0x463c36); }
    {
      const link = new THREE.TorusGeometry(0.3, 0.075, 6, 12).scale(1, 1.55, 1);
      const mats: THREE.Matrix4[] = [];
      for (let k = 0; k < 4; k++) {
        const a = STATUE_A[k], A = anchors[k], Bp = V3(Math.cos(a) * 2.5, HEART.y, Math.sin(a) * 2.5);
        const L = A.distanceTo(Bp), n = Math.floor(L / 0.62), sag = 1.6;
        const P = (t: number) => V3().lerpVectors(A, Bp, t).add(V3(0, -sag * 4 * t * (1 - t), 0));
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n, p = P(t), tan = P(Math.min(1, t + 0.01)).sub(P(Math.max(0, t - 0.01))).normalize();
          const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), tan);
          if (i % 2) q.multiply(new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), Math.PI / 2));
          mats.push(new THREE.Matrix4().compose(p, q, V3(1, 1, 1)));
        }
      }
      const im = new THREE.InstancedMesh(link, MATS.iron, mats.length); mats.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true; im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); im.name = "nocol_chains";
      link.setAttribute("color", new THREE.BufferAttribute(new Float32Array(link.attributes.position.count * 3).fill(0.11), 3));
      group.add(im);
    }
    // 시련의 심장 — 붉은 수정(프레넬 테두리 · 흐르는 띠 · 박동) + 공전하는 파편 + 룬 고리 2 + 빛기둥
    const crysM = shaderMat({ uTgTime: U.time }, `uniform float uTgTime;
      void main(){
        vec3 n = normalize(vN), v = normalize(vV);
        float fres = pow(1.0 - abs(dot(n, v)), 2.4);
        float facet = 0.5 + 0.5 * dot(n, normalize(vec3(0.3, 0.8, 0.4)));
        float beat = pow(0.5 + 0.5 * sin(uTgTime * 2.2), 3.0);
        float band = 0.5 + 0.5 * sin(vW.y * 2.2 - uTgTime * 2.6 + vW.x * 0.6);
        vec3 core = vec3(0.55, 0.03, 0.04) * (0.4 + 0.6 * facet) + vec3(1.6, 0.12, 0.08) * band * 0.4;
        vec3 col = core + vec3(2.6, 0.9, 0.45) * fres * 1.6 + vec3(1.4, 0.15, 0.08) * beat * 0.9;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`);
    const heart = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0).scale(1.55, 2.6, 1.55), crysM); heart.position.copy(HEART); heart.name = "glow_heart"; group.add(heart);
    const shards = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.34, 0).scale(1, 1.9, 1), crysM, 7); shards.frustumCulled = false; shards.name = "glow_shards"; group.add(shards);
    const ringTex = ritualTexture();
    const ringM = noOut(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.55, 0.2), alphaMap: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }));
    const ringA = new THREE.Mesh(new THREE.RingGeometry(3.3, 4.5, 96, 1), ringM), ringB = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.0, 72, 1), ringM);
    ringA.position.copy(HEART); ringB.position.copy(HEART); ringA.name = ringB.name = "glow_ring"; group.add(ringA, ringB);
    const beamM = shaderMat({ uTgTime: U.time }, `uniform float uTgTime;
      void main(){
        float s = 0.5 + 0.5 * sin(vUv.x * 6.2831853 * 6.0 + vUv.y * 9.0 - uTgTime * 1.3);
        float s2 = 0.5 + 0.5 * sin(vUv.x * 6.2831853 * 13.0 - vUv.y * 17.0 - uTgTime * 2.1);
        float fade = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
        float a = (0.35 + 0.65 * s * s2) * fade * edge * 0.55;
        gl_FragColor = vec4(vec3(1.5, 0.2, 0.12) * a, a);
        #include <fog_fragment>
      }`, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.7, 120, 24, 1, true).translate(0, 60, 0), beamM); beam.position.set(0, HEART.y, 0); beam.name = "glow_beam"; beam.renderOrder = 3; group.add(beam);
    const tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), tv = V3(), ts = V3(1, 1, 1), e = new THREE.Euler();
    anim.push((t) => {
      heart.position.y = HEART.y + Math.sin(t * 0.9) * 0.35; heart.rotation.y = t * 0.45;
      const beat = 1 + Math.pow(0.5 + 0.5 * Math.sin(t * 2.2), 3) * 0.07; heart.scale.setScalar(beat);
      for (let i = 0; i < 7; i++) { const a = t * 0.7 + (i / 7) * TAU; tv.set(Math.cos(a) * 3.9, heart.position.y + Math.sin(t * 1.6 + i * 2) * 1.1, Math.sin(a) * 3.9); tq.setFromEuler(e.set(t * 0.9 + i, t * 1.3 + i * 0.5, 0)); shards.setMatrixAt(i, tm.compose(tv, tq, ts)); }
      shards.instanceMatrix.needsUpdate = true;
      ringA.position.y = ringB.position.y = heart.position.y;
      ringA.rotation.set(Math.PI / 2 + 0.38, 0, t * 0.35); ringB.rotation.set(Math.PI / 2 - 0.5, 0.3, -t * 0.6);
    });
    // 단 가장자리의 작은 불티 기둥(심장으로 빨려 올라가는 잔광)
    group.add(emberPoints(U, [HEART.clone().setY(1.0)], 90, { rise: 11, spread: 7, size: 0.16, color: [2.2, 0.35, 0.15], life: 4.5 }, viewH));
  }

  // ── 3) 청동 화로 — 안쪽 8개(반경 30) + 관문 좌우 8개(반경 104, 석주 받침) ───────────────────
  const flames: THREE.Matrix4[] = [], emberAt: THREE.Vector3[] = [];
  const brazier = (x: number, z: number, lift: number, big: boolean) => {
    const b = g(x, z), y0 = b + lift, M = new THREE.Matrix4().makeTranslation(x, y0, z), s = big ? 1.12 : 1;
    if (lift > 0) { // 관문 화로 받침(석주) — 지면 아래 0.3m 부터 받침 윗면까지
      B.add("ashlar", at(new THREE.CylinderGeometry(1.05, 1.25, lift + 0.3, 12).translate(0, -(lift + 0.3) / 2, 0), M.clone()), 0x4a443e, shade(b, 0.5, 1.5));
      B.add("ashlar", at(new THREE.CylinderGeometry(1.25, 1.25, 0.22, 12).translate(0, 0.02, 0), M.clone()), 0x3a3531);
    }
    B.add("ashlar", at(new THREE.CylinderGeometry(0.72 * s, 0.9 * s, 0.34, 10).translate(0, 0.17, 0), M.clone()), 0x2c2826);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + 0.3, c = Math.cos(a), sn = Math.sin(a);
      B.add("bronze", at(sweep([V3(c * 0.62 * s, 0.32, sn * 0.62 * s), V3(c * 0.85 * s, 1.2 * s, sn * 0.85 * s), V3(c * 0.42 * s, 2.3 * s, sn * 0.42 * s), V3(c * 0.3 * s, 2.62 * s, sn * 0.3 * s)], (t) => 0.085 * s * (1 - t * 0.35), 6, 12), M.clone()), 0x9a6a38);
      B.add("bronze", at(new THREE.SphereGeometry(0.13 * s, 8, 6).translate(c * 0.85 * s, 1.2 * s, sn * 0.85 * s), M.clone()), 0xb07a40);
    }
    B.add("bronze", at(new THREE.CylinderGeometry(0.1 * s, 0.15 * s, 2.3 * s, 8).translate(0, 1.45 * s, 0), M.clone()), 0x8a5e32);
    B.add("bronze", at(lathe([[0.18, 2.5], [0.62, 2.56], [0.98, 2.78], [1.16, 3.1], [1.26, 3.24], [1.2, 3.28], [1.06, 3.12], [0.9, 2.95], [0.2, 2.9]].map(([r, y]) => [r * s, y * s] as [number, number]), 28), M.clone()), 0xa8743e);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; B.add("bronze", at(new THREE.ConeGeometry(0.07 * s, 0.34 * s, 5).translate(Math.cos(a) * 1.22 * s, 3.42 * s, Math.sin(a) * 1.22 * s), M.clone()), 0xb5844a); }
    B.add("glow", at(new THREE.CylinderGeometry(0.92 * s, 0.86 * s, 0.12, 20).translate(0, 3.02 * s, 0), M.clone()), 0xff5a1a);
    const fy = y0 + 3.0 * s;
    flames.push(new THREE.Matrix4().compose(V3(x, fy, z), new THREE.Quaternion(), V3(2.5 * s, 3.9 * s, 1)));
    flames.push(new THREE.Matrix4().compose(V3(x + 0.25, fy - 0.05, z - 0.2), new THREE.Quaternion(), V3(1.6 * s, 2.7 * s, 1)));
    emberAt.push(V3(x, fy + 0.6, z));
    col(x, z, lift > 0 ? 1.4 : 1.15, fy + 0.4);
    stamps.push({ x, z, r: 2.6, k: 0.6, ch: 0, soft: 0.2 }, { x, z, r: 3.4, k: 0.55, ch: 1, soft: 0.0 });
  };
  for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * Math.PI) / 4; brazier(Math.cos(a) * BRAZIER_R, Math.sin(a) * BRAZIER_R, 0, true); }
  for (const ga of GATES) for (const sgn of [-1, 1]) { const a = ga + sgn * 0.095; brazier(Math.cos(a) * 104, Math.sin(a) * 104, 1.3, false); }

  // ── 4) 포디움 벽(관문 사이) + 계단식 관중석 + 통로 벽(출입구) + 아케이드 ────────────────────────
  const STONE = 0x8b7d6c, STONE_D = 0x5a4f45, STONE_DD = 0x3d352e;
  const ATTIC = { r: 153, y: 36.5 }; // 아케이드 기둥 받침(반경·높이) — 대형 깃발 위치에 사용
  {
    // 포디움 단면(안쪽 면): 기단 → 벽면 → 문장 띠(돌출) → 벽면 → 코니스 → 난간 → 통로
    const pod: PP[] = [
      { r: 112.35, y: -1.2, ao: 0.45 }, { r: 112.35, y: 1.5, ao: 0.62 }, { r: 112.75, y: 1.85, ao: 0.85 }, { r: 112.75, y: 5.45, ao: 1 },
      { r: 112.45, y: 5.6, ao: 0.8 }, { r: 112.45, y: 6.95, ao: 0.95 }, { r: 112.75, y: 7.05, ao: 0.8 }, { r: 112.75, y: 7.6, ao: 1 },
      { r: 112.15, y: 7.8, ao: 0.75 }, { r: 111.95, y: 8.25, ao: 0.95 }, { r: 111.95, y: 8.6, ao: 1 }, { r: 112.6, y: 8.6, ao: 1 },
      { r: 112.6, y: 9.85, ao: 1 }, { r: 112.85, y: 10.05, ao: 1 }, { r: 113.3, y: 10.05, ao: 1 }, { r: 113.3, y: 9.2, ao: 0.7 }, { r: 115.6, y: 9.2, ao: 0.85 },
    ];
    const podCol = (e: number) => (e <= 1 ? STONE_D : e >= 4 && e <= 6 ? STONE_DD : e >= 8 && e <= 10 ? 0x7c6f60 : STONE);
    for (let k = 0; k < 4; k++) {
      const a0 = GATES[k] + GATE_HALF + 0.004, a1 = (k === 3 ? TAU : GATES[k + 1]) - GATE_HALF - 0.004;
      const { g: gg, cols } = revolve(pod, a0, a1, 72, podCol);
      gg.setAttribute("color", new THREE.BufferAttribute(cols, 3)); addRaw("ashlar", gg);
    }
    // 관중석 — 아래 12열 · 통로 · 출입구 벽 · 위 12열 · 꼭대기 통로 · 아케이드 받침
    const D = 1.36, Hs = 0.93;
    const tiers = (r0: number, y0: number, n: number): PP[] => {
      const out: PP[] = [];
      for (let i = 0; i < n; i++) { const r = r0 + i * D, y = y0 + i * Hs; out.push({ r, y, ao: 0.5 }, { r, y: y + Hs - 0.07, ao: 0.92 }, { r: r - 0.07, y: y + Hs, ao: 1 }, { r: r + D - 0.02, y: y + Hs, ao: 0.68 }); }
      return out;
    };
    const lowA = tiers(115.6, 9.2, 5);                     // 무너진 구간에도 남는 아래 5열
    const r5 = 115.6 + 5 * D, y5 = 9.2 + 5 * Hs;
    const lowB = tiers(r5, y5, 7);
    const rV = r5 + 7 * D, yV = y5 + 7 * Hs;              // 통로(프라이킨크티오)
    const walk: PP[] = [{ r: rV, y: yV, ao: 0.6 }, { r: rV + 2.2, y: yV, ao: 0.55 }, { r: rV + 2.2, y: yV + 3.4, ao: 1 }, { r: rV + 1.95, y: yV + 3.6, ao: 0.9 }, { r: rV + 2.5, y: yV + 3.6, ao: 1 }];
    const up = tiers(rV + 2.5, yV + 3.6, 12);
    const rT = rV + 2.5 + 12 * D, yT = yV + 3.6 + 12 * Hs;  // 꼭대기 통로
    const topW: PP[] = [{ r: rT, y: yT, ao: 0.6 }, { r: rT + 1.8, y: yT, ao: 0.6 }, { r: rT + 1.8, y: yT + 1.35, ao: 1 }, { r: rT + 3.6, y: yT + 1.35, ao: 1 }];
    const standCol = (alt: number) => (e: number) => (e % 4 === 0 ? alt : e % 4 === 3 ? 0x958675 : STONE);
    const ok = intervals(COLLAPSE);
    {
      const { g: g1, cols } = revolve(lowA, 0, TAU, 300, standCol(0x7a6c5c)); g1.setAttribute("color", new THREE.BufferAttribute(cols, 3)); addRaw("stands", g1);
    }
    for (const [a0, a1] of ok) {
      const seg = Math.max(4, Math.round((a1 - a0) / TAU * 300));
      for (const [pp, colf] of [[lowB, standCol(0x7a6c5c)], [walk, (e: number) => (e === 1 ? 0x6e6256 : e >= 2 ? 0x7d6f60 : STONE)], [up, standCol(0x7a6c5c)], [topW, () => 0x7d6f60]] as [PP[], (e: number) => number][]) {
        const { g: gg, cols } = revolve(pp, a0, a1, seg, colf); gg.setAttribute("color", new THREE.BufferAttribute(cols, 3)); addRaw("stands", gg);
      }
    }
    // 아래 5열 연결부(무너진 구간 위로 튀어나온 위 관중석의 끝 단면) — 들쭉날쭉한 돌덩이로 덮음
    for (const [a0, a1] of COLLAPSE) for (const ea of [a0, a1]) {
      for (let k = 0; k < 14; k++) {
        const rr = r5 + rng() * (rT - r5), yy = 9.2 + (rr - 115.6) / D * Hs + rng() * 2.5, a = ea + (rng() - 0.5) * 0.02 * (ea === a0 ? 1 : -1);
        B.add("stands", rock(2 + rng() * 2.5, (1.6 + rng() * 2.2) / 0.7, (2 + rng() * 2.5) / 0.85).rotateY(rng() * TAU).rotateZ((rng() - 0.5) * 0.3).translate(Math.cos(a) * rr, yy, Math.sin(a) * rr), STONE_D);
      }
      // 무너진 구간 안쪽: 깨진 계단 덩어리 + 아래로 쏟아진 잔해 더미
    }
    for (const [a0, a1] of COLLAPSE) {
      for (let k = 0; k < 70; k++) {
        const a = a0 + rng() * (a1 - a0), rr = r5 - 0.5 + rng() * 12, yy = y5 + (rng() - 0.3) * 2.2;
        const s = 0.8 + rng() * 1.6;
        B.add("stands", rock(s * 1.7, s * 1.3, s * 1.5).rotateY(rng() * TAU).rotateX((rng() - 0.5) * 0.6).translate(Math.cos(a) * rr, yy, Math.sin(a) * rr), rng() < 0.5 ? STONE : STONE_D);
      }
    }
    // 계단 통로(12°마다) — 단 높이 절반짜리 디딤돌
    for (let k = 0; k < 30; k++) {
      const a = (k / 30) * TAU + TAU / 60;
      const rows: [number, number, number][] = [];
      for (let i = 0; i < 5; i++) rows.push([115.6 + i * D, 9.2 + i * Hs, 0]);
      if (!inCollapse(a)) { for (let i = 0; i < 7; i++) rows.push([r5 + i * D, y5 + i * Hs, 0]); for (let i = 0; i < 12; i++) rows.push([rV + 2.5 + i * D, yV + 3.6 + i * Hs, 0]); }
      const M = frame(a, 0);
      for (const [rr, yy] of rows) B.add("stands", at(new THREE.BoxGeometry(1.5, Hs * 0.5, D * 0.5).translate(0, yy + Hs * 1.25, -(rr + D * 0.25)), M), 0x6c6052, (_x, y) => (y < yy + Hs * 1.05 ? 0.6 : 1));
    }
    // 통로 벽 출입구(6°마다) — 검은 아치 구멍 + 돌 테두리
    {
      const arch = (w: number, hh: number) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, hh - w / 2); s.absarc(0, hh - w / 2, w / 2, 0, Math.PI, false); s.lineTo(-w / 2, 0); return s; };
      const hole = new THREE.ShapeGeometry(arch(1.7, 2.75), 10);
      // 테두리: 구멍을 감싸 도는 하나의 외곽선(구멍이 바닥선에 닿아 삼각분할이 깨지지 않게)
      const frameS = (() => { const w = 0.85, h = 2.75, W = 1.18, H = 3.1, s = new THREE.Shape(); s.moveTo(-W, 0); s.lineTo(-w, 0); s.lineTo(-w, h - w); s.absarc(0, h - w, w, Math.PI, 0, true); s.lineTo(w, 0); s.lineTo(W, 0); s.lineTo(W, H - W); s.absarc(0, H - W, W, 0, Math.PI, false); s.lineTo(-W, 0); return s; })();
      const fr = new THREE.ExtrudeGeometry(frameS, { depth: 0.28, bevelEnabled: false, curveSegments: 10 });
      for (let k = 0; k < 60; k++) {
        const a = (k / 60) * TAU + TAU / 120; if (inCollapse(a)) continue;
        const M = frame(a, rV + 2.2, yV + 0.02);
        B.add("void", at(hole.clone().translate(0, 0, 0.03), M), 0x050303);
        B.add("stands", at(fr.clone(), M), 0x5e5247);
      }
      hole.dispose(); fr.dispose();
    }
    // 아케이드(꼭대기 바깥 벽) — 기둥 + 아치 받침 + 엔타블러처 + 석상 + 차양 돛대
    {
      const yA = yT + 1.35, R_A = rT + 2.4, NB = 120;
      ATTIC.r = R_A; ATTIC.y = yA;
      const spandrel = (() => { const s = new THREE.Shape(), w = 3.28; s.moveTo(-w, 0); s.absarc(0, 0, w, Math.PI, 0, true); s.lineTo(w, w + 0.4); s.lineTo(-w, w + 0.4); s.lineTo(-w, 0); return new THREE.ExtrudeGeometry(s, { depth: 1.5, bevelEnabled: false, curveSegments: 12 }); })();
      for (let k = 0; k < NB; k++) {
        const a = (k / NB) * TAU, mid = a + TAU / NB / 2;
        if (inCollapse(a) || inCollapse(mid)) continue;
        const M = frame(a, R_A, yA);
        B.add("stands", at(new THREE.BoxGeometry(1.55, 6.4, 1.8).translate(0, 3.2, 0), M), STONE, shade(yA, 0.7, 1.5));
        B.add("stands", at(new THREE.BoxGeometry(1.85, 0.45, 2.1).translate(0, 0.22, 0), M), STONE_D);
        B.add("stands", at(new THREE.BoxGeometry(1.8, 0.35, 2.0).translate(0, 6.55, 0), M), 0x7a6c5c);
        if (!inCollapse(a + TAU / NB)) B.add("stands", at(spandrel.clone().translate(0, 6.6 - 3.28, -0.75), frame(mid, R_A, yA)), 0x84766a);
      }
      spandrel.dispose();
      const ent: PP[] = [{ r: R_A - 1.0, y: yA + 6.95, ao: 0.75 }, { r: R_A - 1.0, y: yA + 8.2, ao: 1 }, { r: R_A - 1.45, y: yA + 8.55, ao: 0.85 }, { r: R_A - 1.45, y: yA + 9.0, ao: 1 }, { r: R_A + 1.2, y: yA + 9.0, ao: 1 }];
      for (const [a0, a1] of ok) { const { g: gg, cols } = revolve(ent, a0, a1, Math.max(4, Math.round((a1 - a0) / TAU * 240)), (e) => (e === 2 ? 0x6a5e52 : 0x8d7f6e)); gg.setAttribute("color", new THREE.BufferAttribute(cols, 3)); addRaw("stands", gg); }
      // 꼭대기 석상(15°마다) — 망토 두른 수호자 입상(간략 실루엣)
      const yS = yA + 9.0;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * TAU + TAU / 48; if (inCollapse(a)) continue;
        const M = frame(a, R_A - 0.2, yS);
        B.add("statue", at(new THREE.BoxGeometry(1.6, 0.9, 1.6).translate(0, 0.45, 0), M), 0x7d7064);
        B.add("statue", at(lathe([[0.0, 0.9], [0.75, 0.92], [0.7, 2.4], [0.52, 3.6], [0.62, 3.95], [0.32, 4.2], [0.0, 4.25]], 12), M), 0x8a7c6e);
        B.add("statue", at(new THREE.SphereGeometry(0.33, 10, 8).translate(0, 4.5, 0.05), M), 0x8a7c6e);
        B.add("statue", at(new THREE.CylinderGeometry(0.06, 0.06, 4.6, 5).translate(0.62, 3.0, 0.2), M), 0x6f6357); // 창
      }
      // 차양 돛대(7.5°마다) — 나무 기둥 + 쇠 고리
      for (let k = 0; k < 48; k++) {
        const a = (k / 48) * TAU; if (inCollapse(a)) continue;
        const M = frame(a, R_A + 0.9, yS);
        B.add("wood", at(new THREE.CylinderGeometry(0.16, 0.22, 12, 7, 1).translate(0, 5.5, 0), M), 0x6a4a30);
        B.add("iron", at(new THREE.TorusGeometry(0.3, 0.06, 5, 10).rotateX(Math.PI / 2).translate(0, 11.3, 0), M), 0x2a2522);
      }
    }
    // 관중석 아래 바깥 지지벽(바깥에서 보이는 받침) — 일부 각도에서 하늘과 맞닿는 실루엣
    {
      const outer: PP[] = [{ r: rT + 3.6, y: yT + 1.35, ao: 1 }, { r: rT + 3.6, y: -2, ao: 0.5 }];
      for (const [a0, a1] of ok) { const { g: gg, cols } = revolve(outer, a1, a0, Math.max(4, Math.round((a1 - a0) / TAU * 160)), () => STONE_D); gg.setAttribute("color", new THREE.BufferAttribute(cols, 3)); addRaw("stands", gg); }
    }
  }
  // 벽 횃불(64 − 관문 자리) — 쇠 받침 + 작은 불꽃 · 벽 문장 띠의 청동 방패
  {
    for (let i = 0; i < TORCH_N; i++) {
      const a = ((i + 0.5) / TORCH_N) * TAU; if (gateDist(a) < 0.085) continue;
      const M = frame(a, 112.45, 0);
      B.add("iron", at(new THREE.BoxGeometry(0.14, 0.14, 0.75).translate(0, 5.75, 0.36), M), 0x2a2420);
      B.add("iron", at(lathe([[0.05, 0], [0.22, 0.08], [0.3, 0.34], [0.26, 0.36], [0.05, 0.12]], 10).translate(0, 5.8, 0.72), M), 0x352c26);
      const p = V3(0, 6.1, 0.72).applyMatrix4(M);
      flames.push(new THREE.Matrix4().compose(p, new THREE.Quaternion(), V3(0.8, 1.35, 1)));
      if (i % 2 === 0) emberAt.push(p.clone().add(V3(0, 0.3, 0)));
      // 사이사이 청동 방패(둥근 방패 + 엇갈린 창)
      const sa = a + TAU / TORCH_N / 2; if (gateDist(sa) < 0.1) continue;
      const S = frame(sa, 112.42, 0);
      B.add("bronze", at(lathe([[0, 0.12], [0.6, 0.08], [0.78, 0.02], [0.8, -0.02], [0.0, -0.02]], 20).rotateX(Math.PI / 2).translate(0, 6.27, 0.02), S), 0x9a6a3a);
      B.add("bronze", at(new THREE.SphereGeometry(0.2, 10, 8, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 6.27, 0.1), S), 0xc08a4a);
      for (const sg of [-1, 1]) B.add("iron", at(new THREE.CylinderGeometry(0.035, 0.035, 2.6, 5).rotateZ(sg * 0.75).translate(0, 6.27, -0.02), S), 0x3a302a);
    }
  }

  // ── 5) 4대 관문 — 탑문(파일론) · 아치 · 박공 · 일식 문장 · 내려진 쇠창살 · 어둠 속 붉은 빛 ────────────────
  {
    const archShape = (w: number, spring: number, topY: number) => { const s = new THREE.Shape(); s.moveTo(-w, spring); s.absarc(0, spring, w, Math.PI, 0, true); s.lineTo(w, topY); s.lineTo(-w, topY); s.lineTo(-w, spring); return s; };
    const lintel = new THREE.ExtrudeGeometry(archShape(GATE_W, 8.6, 17.8), { depth: 8, bevelEnabled: false, curveSegments: 20 });
    const ped = (() => { const s = new THREE.Shape(); s.moveTo(-10.6, 0); s.lineTo(10.6, 0); s.lineTo(0, 4.6); s.lineTo(-10.6, 0); return new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: false }); })();
    const tunnelGlowM = shaderMat({ uTgTime: U.time }, `uniform float uTgTime;
      void main(){ vec2 c = vUv - vec2(0.5, 0.32); float d = length(c * vec2(1.0, 1.4)); float a = smoothstep(0.62, 0.0, d) * (0.75 + 0.25 * sin(uTgTime * 1.3));
        gl_FragColor = vec4(vec3(1.2, 0.14, 0.06) * a * 0.9, 1.0);
        #include <fog_fragment>
      }`);
    for (const ga of GATES) {
      const M0 = frame(ga, 118.9, 0), base = g(Math.cos(ga) * 110, Math.sin(ga) * 110);
      const L = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z).premultiply(M0);
      // 탑문 2(아래 기단 · 몸체 · 세로 홈 패널 · 띠 · 꼭대기 계단식 관)
      for (const sg of [-1, 1]) {
        const cx = sg * (GATE_W + 2.7);
        B.add("ashlar", at(new THREE.BoxGeometry(6.2, 2.2, 8.9).translate(0, 0.1, 0), L(cx, 0, 4.2)), STONE_D, shade(base, 0.55, 1.6));
        B.add("ashlar", at(new THREE.BoxGeometry(5.4, 17.6, 8.2).translate(0, 8.8, 0), L(cx, 0, 4.1)), STONE, shade(base, 0.5, 2.4));
        B.add("ashlar", at(new THREE.BoxGeometry(2.6, 9.5, 0.35).translate(0, 7.6, 0), L(cx, 0, 8.3)), 0x5e5248);
        B.add("ashlar", at(new THREE.BoxGeometry(5.9, 0.7, 8.7).translate(0, 13.4, 0), L(cx, 0, 4.1)), STONE_D);
        for (let k = 0; k < 3; k++) B.add("ashlar", at(new THREE.BoxGeometry(5.9 - k * 1.3, 0.75, 8.6 - k * 1.3).translate(0, 17.95 + k * 0.75, 0), L(cx, 0, 4.1)), k === 1 ? STONE_D : STONE);
        B.add("bronze", at(lathe([[0, 0.18], [0.85, 0.12], [1.05, 0.02], [1.08, -0.03], [0, -0.03]], 24).rotateX(Math.PI / 2).translate(0, 10.6, 0), L(cx, 0, 8.5)), 0xa07040);
        B.add("bronze", at(new THREE.SphereGeometry(0.28, 12, 8, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 10.6, 0.12), L(cx, 0, 8.5)), 0xc89350);
        const wx = Math.cos(ga) * 116 + Math.cos(ga + Math.PI / 2) * cx, wz = Math.sin(ga) * 116 + Math.sin(ga + Math.PI / 2) * cx;
        stamps.push({ x: Math.cos(ga) * 111 + Math.cos(ga + Math.PI / 2) * cx, z: Math.sin(ga) * 111 + Math.sin(ga + Math.PI / 2) * cx, r: 5.5, k: 0.7, ch: 0, soft: 0.2 }, { x: wx, z: wz, r: 6, k: 0.7, ch: 3, soft: 0.3 });
      }
      // 아치 상인방 + 아치 테두리(쐐기돌 띠) + 쐐기돌
      B.add("ashlar", at(lintel.clone(), L(0, 0, 0.1)), 0x857767, shade(8.5, 0.75, 1.2));
      B.add("ashlar", at(new THREE.TorusGeometry(GATE_W + 0.25, 0.42, 8, 32, Math.PI).translate(0, 8.6, 0), L(0, 0, 8.3)), STONE_D);
      B.add("ashlar", at(new THREE.BoxGeometry(1.5, 2.1, 0.9).translate(0, 8.6 + GATE_W + 0.6, 0), L(0, 0, 8.3)), STONE_DD);
      // 박공 + 코니스 + 일식 문장(청동 원반 + 광륜 + 룬 고리 발광)
      B.add("ashlar", at(new THREE.BoxGeometry(22.6, 0.8, 9.2).translate(0, 18.2, 0), L(0, 0, 4.1)), STONE_D);
      B.add("ashlar", at(ped.clone(), L(0, 18.6, 6.4)), 0x857767);
      B.add("ashlar", at(new THREE.BoxGeometry(22.8, 0.45, 2.6).translate(0, 18.6 + 0.2, 0), L(0, 0, 7.6)), STONE);
      const sig = L(0, 19.9, 8.65);
      B.add("bronze", at(new THREE.CylinderGeometry(1.25, 1.25, 0.3, 32).rotateX(Math.PI / 2), sig.clone()), 0x2a1a12);
      for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; B.add("gold", at(new THREE.ConeGeometry(0.16, 0.7, 4).rotateZ(-Math.PI / 2 + a).translate(Math.cos(a) * 1.55, Math.sin(a) * 1.55, 0), sig.clone())); }
      B.add("glow", at(new THREE.TorusGeometry(1.02, 0.07, 6, 40), sig.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.18))), 0xff5c2a);
      // 쇠창살(조금 들린 채) + 아래 쇠가시
      for (let k = -8; k <= 8; k++) B.add("iron", at(new THREE.CylinderGeometry(0.09, 0.09, 13.5, 6).translate(k * 0.72, 2.2 + 6.75, 0), L(0, 0, 4.8)), 0x2e2723);
      for (let k = -8; k <= 8; k++) B.add("iron", at(new THREE.ConeGeometry(0.13, 0.55, 5).rotateX(Math.PI).translate(k * 0.72, 2.0, 0), L(0, 0, 4.8)), 0x3a302a);
      for (const hy of [3.2, 5.8, 8.4, 11]) B.add("iron", at(new THREE.BoxGeometry(GATE_W * 2, 0.16, 0.2).translate(0, hy, 0), L(0, 0, 4.8)), 0x2a2420);
      // 통로 안(어둠) + 깊은 곳의 붉은 빛
      B.add("void", at(new THREE.BoxGeometry(GATE_W * 2 + 0.4, 0.3, 9).translate(0, 15.2, 0), L(0, 0, -0.4)), 0x050303);
      for (const sg of [-1, 1]) B.add("void", at(new THREE.BoxGeometry(0.3, 16, 9).translate(0, 7, 0), L(sg * (GATE_W + 0.1), 0, -0.4)), 0x060404);
      const back = new THREE.Mesh(at(new THREE.PlaneGeometry(GATE_W * 2 + 0.4, 15), L(0, 7.2, -4.6)), tunnelGlowM); back.name = "glow_tunnel"; group.add(back);
      // 관문 앞 바닥: 깊게 파인 바퀴·발자국 길(모래 마스크) + 우리 2 + 무기 거치대
      stamps.push({ x: Math.cos(ga) * 106, z: Math.sin(ga) * 106, r: 9, k: 0.45, ch: 2, soft: 0.1 });
      gateSpots.push(ga);
    }
    lintel.dispose(); ped.dispose();
  }

  // ── 6) 거상 석상 4(대각선) — 대검을 짚고 선 수호 기사, 3단 받침 ─────────────────────────────
  {
    const SC = 1.2;
    STATUE_A.forEach((a, i) => {
      const R = 99.5, x = Math.cos(a) * R, z = Math.sin(a) * R, b = g(x, z) - 0.2;
      const st = knightStatue(i % 2), M = frame(a, R, b).multiply(new THREE.Matrix4().makeScale(SC, SC, SC));
      for (const p of st.stone) B.add("statue", at(p, M), i % 2 ? 0x958a7e : 0x8e8378, shade(b, 0.55, 3));
      for (const p of st.dark) B.add("statue", at(p, M), 0x141110);
      col(x, z, 6.6, b + 4.6 * SC); stamps.push({ x, z, r: 10.5, k: 0.85, ch: 0, soft: 0.35 }, { x, z, r: 9.5, k: 0.8, ch: 3, soft: 0.5 });
      // 받침 둘째 단 앞면의 청동 명판(발광 글줄)
      const P = frame(a, R - 4.3 * SC - 0.08, b);
      B.add("bronze", at(new THREE.BoxGeometry(3.2, 1.3, 0.14).translate(0, 2.4, 0), P), 0x7a5230);
      B.add("glow", at(new THREE.BoxGeometry(2.6, 0.08, 0.05).translate(0, 2.55, 0.08), P), 0xff7a30);
    });
  }

  // ── 7) 경기장 소품 — 무너진 열주 · 쓰러진 거상 머리 · 무기의 무덤 · 방책 · 잔해 · 불탄 자국 ───────────────
  // 7-1 열주(플루트 기둥): 서 있는 것(일부 부러짐) + 상인방 + 굴러다니는 원통 조각
  function column(x: number, z: number, h: number, broken: boolean, tilt: number) {
    const b = g(x, z), rot = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt * 0.6, rng() * TAU, tilt)).setPosition(x, b - 0.15, z);
    B.add("statue", at(new THREE.CylinderGeometry(1.25, 1.35, 0.5, 20).translate(0, 0.25, 0), rot.clone()), 0x8a7d70);
    B.add("statue", at(new THREE.TorusGeometry(1.0, 0.18, 6, 24).rotateX(Math.PI / 2).translate(0, 0.62, 0), rot.clone()), 0x8a7d70);
    // 닫힌 원통(윗면 포함) — 부러진 단면은 위치만으로 정한 변위라 같은 자리 정점이 갈라지지 않음
    const sh = new THREE.CylinderGeometry(0.8, 0.95, h, 40, Math.max(2, Math.round(h)), false), p = sh.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vz = p.getZ(i), vy = p.getY(i), ang = Math.atan2(vz, vx), k = 1 - 0.055 * Math.pow(0.5 + 0.5 * Math.cos(ang * 20), 2);
      let yy = vy;
      if (broken && vy > h / 2 - 0.01) yy -= vn(Math.cos(ang) * 1.3 + x, Math.sin(ang) * 1.3 + z) * 1.5 * Math.min(1, Math.hypot(vx, vz) / 0.8) + vn(vx * 3 + x, vz * 3 + z) * 0.35;
      p.setXYZ(i, vx * k, yy, vz * k);
    }
    sh.computeVertexNormals();
    B.add("statue", at(sh.translate(0, 0.7 + h / 2, 0), rot.clone()), 0x9a8d7f, shade(b, 0.6, 2));
    if (!broken) {
      B.add("statue", at(lathe([[0.82, 0], [1.05, 0.22], [1.2, 0.45], [0, 0.45]], 24).translate(0, 0.7 + h, 0), rot.clone()), 0x8a7d70);
      B.add("statue", at(new THREE.BoxGeometry(2.6, 0.5, 2.6).translate(0, 0.7 + h + 0.7, 0), rot.clone()), 0x857868);
    } else {
      // 부러진 윗부분 — 근처에 굴러다니는 원통 조각
      const n = 1 + Math.floor(rng() * 2);
      for (let k = 0; k < n; k++) {
        const a = rng() * TAU, d = 3 + rng() * 4, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, len = 1.6 + rng() * 2;
        const drum = new THREE.CylinderGeometry(0.85, 0.88, len, 32, 1).rotateZ(Math.PI / 2).rotateY(rng() * TAU).translate(px, g(px, pz) + 0.6, pz);
        B.add("statue", drum, 0x978a7c, shade(g(px, pz), 0.65, 1)); col(px, pz, 1.0, g(px, pz) + 1.4, true);
        stamps.push({ x: px, z: pz, r: 2.6, k: 0.6, ch: 0, soft: 0.2 }, { x: px, z: pz, r: 3.2, k: 0.6, ch: 3, soft: 0.2 });
      }
    }
    col(x, z, 1.25, b + h + 0.7);
    stamps.push({ x, z, r: 2.8, k: 0.7, ch: 0, soft: 0.25 }, { x, z, r: 3.5, k: 0.6, ch: 3, soft: 0.3 });
  }
  const colonnades: [number, number, number][] = [[0.55, 74, 5], [1.98, 86, 4], [2.72, 64, 5], [3.94, 82, 6], [5.12, 70, 4], [5.92, 90, 4]];
  for (const [a, r, n] of colonnades) {
    for (let i = 0; i < n; i++) {
      const aa = a + (i - (n - 1) / 2) * (6.4 / r), x = Math.cos(aa) * r, z = Math.sin(aa) * r;
      const broken = rng() < 0.55, h = broken ? 2.2 + rng() * 4 : 7.4;
      column(x, z, h, broken, broken ? (rng() - 0.5) * 0.06 : 0);
    }
    // 서 있는 두 기둥 위 상인방 한 조각(쓰러져 걸친 것)
    const aa = a - 0.5 * (6.4 / r), x = Math.cos(aa) * (r + 3), z = Math.sin(aa) * (r + 3);
    B.add("statue", new THREE.BoxGeometry(6.8, 1.0, 1.4).rotateY(-aa + 0.35).rotateZ(0.12).translate(x, g(x, z) + 0.5, z), 0x8f8274, shade(g(x, z), 0.6, 1));
    col(x, z, 1.6, g(x, z) + 1.0, true);
  }
  // 7-2 쓰러진 거상의 머리(투구) + 부러진 대검 — 반쯤 모래에 묻힘
  {
    const a = 2.95, r = 70, x = Math.cos(a) * r, z = Math.sin(a) * r, b = g(x, z);
    const st: THREE.BufferGeometry[] = [], dk: THREE.BufferGeometry[] = [];
    greatHelm(st, dk, { s: 3.2, rz: 1.18, rx: -0.2, ry: 0.6, y: b - 1.6, x, z });
    for (const p of st) B.add("statue", p, 0x8a7f74, shade(b - 1, 0.5, 4));
    for (const p of dk) B.add("statue", p, 0x120f0e);
    const sw: THREE.BufferGeometry[] = []; greatSword(sw, 9, { s: 1.4, rx: 0.5, rz: -0.35, x: x + 9, y: b + 4.6, z: z - 4 });
    for (const p of sw) B.add("statue", p, 0x8f857a, shade(b, 0.6, 2));
    col(x, z, 5.6, b + 5.2); col(x + 9, z - 4, 1.4, b + 3);
    stamps.push({ x, z, r: 9, k: 0.8, ch: 0, soft: 0.3 }, { x, z, r: 10, k: 0.9, ch: 3, soft: 0.4 }, { x: x + 8, z: z - 3.5, r: 3, k: 0.6, ch: 0, soft: 0.2 });
  }
  // 7-3 무기의 무덤 — 모래에 꽂힌 검·창·도끼 + 쓰러진 방패·투구, 가운데 돌무더기
  // 무기 — 칼날은 가운데 능선이 선 마름모 단면(빛을 받는 면이 생겨 금속감), 실물보다 조금 크게(멀리서도 읽히게)
  const sword = (M: THREE.Matrix4, len: number) => {
    const S = M.clone().multiply(new THREE.Matrix4().makeScale(1.3, 1.3, 1.3)); len /= 1.3;
    B.add("steel", at(new THREE.CylinderGeometry(0.085, 0.012, len, 4, 3).scale(1, 1, 0.26).rotateY(Math.PI / 4).translate(0, len / 2, 0), S.clone()), 0xc8c6c0);
    B.add("steel", at(new THREE.BoxGeometry(0.66, 0.075, 0.12).translate(0, len + 0.02, 0), S.clone()), 0x8a7048);
    B.add("wood", at(new THREE.CylinderGeometry(0.042, 0.048, 0.36, 6).translate(0, len + 0.24, 0), S.clone()), 0x3a2418);
    B.add("steel", at(new THREE.SphereGeometry(0.07, 8, 6).translate(0, len + 0.45, 0), S.clone()), 0x9a8058);
  };
  const spear = (M: THREE.Matrix4, len: number) => {
    B.add("wood", at(new THREE.CylinderGeometry(0.045, 0.05, len, 6).translate(0, len / 2, 0), M.clone()), 0x6a4a2c);
    B.add("steel", at(new THREE.ConeGeometry(0.1, 0.62, 4).scale(1, 1, 0.4).translate(0, len + 0.31, 0), M.clone()), 0xbcbab4);
    B.add("steel", at(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 6).translate(0, len - 0.02, 0), M.clone()), 0x7a6648);
  };
  const axe = (M: THREE.Matrix4) => {
    B.add("wood", at(new THREE.CylinderGeometry(0.04, 0.045, 1.25, 6).translate(0, 0.62, 0), M.clone()), 0x4a3020);
    const s = new THREE.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(0.35, 0.05, 0.42, 0.28); s.lineTo(0.42, -0.28); s.quadraticCurveTo(0.35, -0.05, 0, 0);
    B.add("steel", at(new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }).translate(0.02, 0, -0.02).translate(0, 1.1, 0), M.clone()), 0x8e8c88);
  };
  const shield = (M: THREE.Matrix4, painted: boolean) => {
    B.add("wood", at(new THREE.CylinderGeometry(0.62, 0.62, 0.07, 18), M.clone()), painted ? 0x5a1a16 : 0x6a4a30);
    B.add("steel", at(new THREE.TorusGeometry(0.62, 0.035, 5, 22).rotateX(Math.PI / 2), M.clone()), 0x6a5a48);
    B.add("steel", at(new THREE.SphereGeometry(0.15, 8, 6, 0, TAU, 0, Math.PI / 2).translate(0, 0.03, 0), M.clone()), 0x8a7458);
  };
  const helm = (M: THREE.Matrix4) => {
    B.add("steel", at(new THREE.SphereGeometry(0.24, 10, 7, 0, TAU, 0, Math.PI * 0.6), M.clone()), 0x77736e);
    B.add("steel", at(new THREE.BoxGeometry(0.06, 0.22, 0.42).translate(0, 0.16, 0), M.clone()), 0x5e3a2a);
  };
  const graves: [number, number][] = [[0.22, 58], [1.25, 66], [2.4, 78], [3.55, 60], [4.55, 72], [5.55, 62], [6.1, 84]];
  for (const [a, r] of graves) {
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r, cb = g(cx, cz);
    // 가운데 돌무더기(깨진 석재를 쌓은 무덤) + 꼭대기에 꽂힌 대검
    for (let k = 0; k < 11; k++) {
      const s = 0.55 + rng() * 0.55, lay = k < 6 ? 0 : k < 9 ? 1 : 2;
      B.add("statue", rock(s * 1.4, s * 1.07, s * 1.18).rotateY(rng() * TAU).rotateZ((rng() - 0.5) * 0.4).rotateX((rng() - 0.5) * 0.3).translate(cx + (rng() - 0.5) * (2.6 - lay), cb + 0.3 + lay * 0.55, cz + (rng() - 0.5) * (2.6 - lay)), rng() < 0.5 ? 0x9a8e80 : 0x7d7266, shade(cb, 0.6, 1));
    }
    sword(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.08, rng() * TAU, -0.06)).setPosition(cx, cb + 1.2, cz), 1.6);
    col(cx, cz, 1.6, cb + 0.9, true);
    for (let k = 0; k < 22; k++) {
      const aa = rng() * TAU, d = 1.6 + Math.sqrt(rng()) * 6, x = cx + Math.cos(aa) * d, z = cz + Math.sin(aa) * d, b = g(x, z);
      const kind = rng(), tilt = (rng() - 0.5) * 0.7, M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt, rng() * TAU, (rng() - 0.5) * 0.7)).setPosition(x, b - 0.35, z);
      if (kind < 0.42) sword(M, 1.0 + rng() * 0.4); else if (kind < 0.7) spear(M, 1.8 + rng() * 0.8); else if (kind < 0.82) axe(M);
      else if (kind < 0.93) shield(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((rng() - 0.5) * 0.25, rng() * TAU, (rng() - 0.5) * 0.25)).setPosition(x, b + 0.03, z), rng() < 0.6);
      else helm(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rng() * 0.5, rng() * TAU, 0.5 + rng())).setPosition(x, b + 0.12, z));
      stamps.push({ x, z, r: 0.9, k: 0.35, ch: 0, soft: 0 });
    }
    stamps.push({ x: cx, z: cz, r: 8.5, k: 0.4, ch: 2, soft: 0.2 }, { x: cx, z: cz, r: 3.4, k: 0.7, ch: 0, soft: 0.3 }, { x: cx, z: cz, r: 4.5, k: 0.6, ch: 3, soft: 0.4 });
  }
  // 7-4 나무 방책(뾰족한 X자 말뚝 줄) — 바깥 링 몇 구간
  const barricades: [number, number, number][] = [[0.95, 88, 4], [2.3, 92, 3], [4.2, 90, 4], [5.42, 86, 3], [3.5, 96, 3]];
  for (const [a, r, n] of barricades) {
    for (let i = 0; i < n; i++) {
      const aa = a + (i - (n - 1) / 2) * (4.6 / r), x = Math.cos(aa) * r, z = Math.sin(aa) * r, b = g(x, z), M = frame(aa, r, b);
      const ok2 = rng() > 0.18; // 일부는 부서져 쓰러짐
      const R = ok2 ? M : M.clone().multiply(new THREE.Matrix4().makeRotationX(1.2)).multiply(new THREE.Matrix4().makeTranslation(0, -0.3, 0));
      B.add("wood", at(new THREE.CylinderGeometry(0.2, 0.2, 4.4, 8).rotateZ(Math.PI / 2).translate(0, 0.95, 0), R.clone()), 0x5a3e28);
      for (let k = 0; k < 4; k++) for (const sg of [-1, 1]) {
        const st = new THREE.CylinderGeometry(0.02, 0.11, 2.5, 6).translate(0, 1.25, 0).rotateX(sg * 0.85).translate(-1.6 + k * 1.07, 0.1, 0);
        B.add("wood", at(st, R.clone()), 0x6a4a30);
      }
      col(x, z, 1.3, b + 1.6); col(x + Math.cos(aa + Math.PI / 2) * 1.6, z + Math.sin(aa + Math.PI / 2) * 1.6, 1.0, b + 1.6); col(x - Math.cos(aa + Math.PI / 2) * 1.6, z - Math.sin(aa + Math.PI / 2) * 1.6, 1.0, b + 1.6);
      stamps.push({ x, z, r: 3.2, k: 0.4, ch: 0, soft: 0.1 });
    }
  }
  // 7-5 쇠 우리(관문 곁) · 무기 거치대
  function cage(a: number, r: number, side: number) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r, b = g(x, z), M = frame(a, r, b).multiply(new THREE.Matrix4().makeRotationY(side * 0.2));
    const w = 3.4, d = 2.8, h = 3.0;
    B.add("wood", at(new THREE.BoxGeometry(w + 0.3, 0.3, d + 0.3).translate(0, 0.15, 0), M.clone()), 0x3a2a1e);
    B.add("iron", at(new THREE.BoxGeometry(w + 0.2, 0.18, d + 0.2).translate(0, h, 0), M.clone()), 0x2c2622);
    for (let i = 0; i <= 8; i++) for (const zz of [-d / 2, d / 2]) { if (zz > 0 && side > 0 && i >= 3 && i <= 5) continue; B.add("iron", at(new THREE.CylinderGeometry(0.045, 0.045, h, 5).translate(-w / 2 + (i / 8) * w, h / 2 + 0.15, zz), M.clone()), i % 3 ? 0x2e2824 : 0x4a3428); }
    for (let i = 1; i < 6; i++) for (const xx of [-w / 2, w / 2]) B.add("iron", at(new THREE.CylinderGeometry(0.045, 0.045, h, 5).translate(xx, h / 2 + 0.15, -d / 2 + (i / 6) * d), M.clone()), 0x2e2824);
    if (side > 0) B.add("iron", at(new THREE.BoxGeometry(1.3, h, 0.08).translate(0.65, h / 2 + 0.15, 0).rotateY(-1.1).translate(-0.2, 0, d / 2 + 0.05), M.clone()), 0x2c2622); // 열린 문
    col(x, z, 2.4, b + h);
    stamps.push({ x, z, r: 4, k: 0.55, ch: 0, soft: 0.2 });
  }
  function rack(a: number, r: number) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r, b = g(x, z), M = frame(a, r, b);
    for (const xx of [-1.4, 1.4]) B.add("wood", at(new THREE.CylinderGeometry(0.09, 0.11, 2.4, 6).translate(xx, 1.2, 0), M.clone()), 0x4e3422);
    for (const yy of [0.5, 2.1]) B.add("wood", at(new THREE.CylinderGeometry(0.07, 0.07, 3.0, 6).rotateZ(Math.PI / 2).translate(0, yy, 0), M.clone()), 0x5a3c26);
    for (let k = 0; k < 5; k++) { const S = M.clone().multiply(new THREE.Matrix4().makeTranslation(-1.0 + k * 0.5, 0.05, 0.12).multiply(new THREE.Matrix4().makeRotationX(-0.16))); if (k % 2) spear(S, 2.4); else sword(S, 1.3); }
    col(x, z, 1.7, b + 2.4);
  }
  for (const ga of gateSpots) { for (const sg of [-1, 1]) cage(ga + sg * 0.2, 104.5, sg); rack(ga + 0.135, 100.5); rack(ga - 0.135, 100.5); }
  // 7-6 잔해(벽 밑 · 무너진 관중석 아래로 쏟아진 돌) — 인스턴스 2종
  {
    const list: THREE.Matrix4[] = [], big: THREE.Matrix4[] = [];
    for (let i = 0; i < 260; i++) {
      const a = rng() * TAU; if (gateDist(a) < 0.07) continue;
      const r = 106 + rng() * 6, x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.25 + rng() * 0.55;
      list.push(new THREE.Matrix4().compose(V3(x, g(x, z) + s * 0.25, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 3, rng() * 3, rng() * 3)), V3(s, s * (0.6 + rng() * 0.5), s)));
    }
    for (const [a0, a1] of COLLAPSE) for (let i = 0; i < 46; i++) {
      const a = a0 + rng() * (a1 - a0), r = 100 + rng() * 11, x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.8 + rng() * 1.8;
      big.push(new THREE.Matrix4().compose(V3(x, g(x, z) + s * 0.3, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 3, rng() * 3, rng() * 3)), V3(s, s * (0.6 + rng() * 0.4), s * (0.8 + rng() * 0.4))));
      if (s > 1.6 && r < 110) col(x, z, s * 0.9, g(x, z) + s * 0.9, true);
      stamps.push({ x, z, r: s * 2.2, k: 0.6, ch: 0, soft: 0.2 }, { x, z, r: s * 2.8, k: 0.8, ch: 3, soft: 0.3 });
    }
    // 무너진 마름돌 덩어리 — 모서리가 살아 있는 각진 블록(둥근 바위가 아니라 깨진 석재)
    const rk = rockify(new THREE.BoxGeometry(1.6, 1, 1.25, 3, 2, 3), 0.07, 1.6, 7);
    const mk = (geo: THREE.BufferGeometry, ms: THREE.Matrix4[], name: string) => {
      const im = new THREE.InstancedMesh(geo, MATS.ashlar, ms.length); ms.forEach((m, i) => im.setMatrixAt(i, m));
      const c = new THREE.Color(); for (let i = 0; i < ms.length; i++) im.setColorAt(i, c.setHex(rng() < 0.5 ? STONE : STONE_D));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
      im.instanceMatrix.needsUpdate = true; im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); im.name = name; group.add(im);
    };
    mk(rk, list, "rubble_small"); mk(rockify(new THREE.BoxGeometry(1.5, 1, 1.2, 4, 3, 4), 0.1, 1.1, 11), big, "rubble_big");
  }
  // 7-7 불탄 자국(전투의 흔적) — 마스크 그을음 + 잔불
  const scorch: [number, number, number][] = [[0.9, 54, 4.5], [2.05, 70, 4], [3.3, 88, 5], [4.0, 52, 4], [5.0, 84, 4.6], [5.75, 76, 4], [1.55, 96, 3.5]];
  for (const [a, r, s] of scorch) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    stamps.push({ x, z, r: s, k: 0.95, ch: 1, soft: 0.25 });
    for (let k = 0; k < 4; k++) { const aa = rng() * TAU, d = s * (0.6 + rng() * 0.5); stamps.push({ x: x + Math.cos(aa) * d, z: z + Math.sin(aa) * d, r: s * (0.3 + rng() * 0.3), k: 0.7, ch: 1, soft: 0.1 }); }
    emberAt.push(V3(x, g(x, z) + 0.2, z));
  }
  // 7-8 오래된 핏자국·녹물(옅게) + 모래 둔덕
  for (let i = 0; i < 46; i++) { const a = rng() * TAU, r = 20 + Math.sqrt(rng()) * 86; stamps.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, r: 1.2 + rng() * 3.2, k: 0.35 + rng() * 0.4, ch: 2, soft: 0.1 }); }
  for (let i = 0; i < 90; i++) { const a = (i / 90) * TAU + rng() * 0.05; stamps.push({ x: Math.cos(a) * 112, z: Math.sin(a) * 112, r: 7 + rng() * 6, k: 0.9, ch: 3, soft: 0.35 }); }

  // ── 8) 깃발 — 관문 탑문 2 · 벽 사이 8 · 아케이드 대형 12 (바람에 나부낌) ───────────────────────
  {
    const banner = (M: THREE.Matrix4, w: number, h: number) => {
      const pg = new THREE.PlaneGeometry(w, h, 4, 16).translate(0, -h / 2, 0);
      B.add("cloth", at(pg, M), 0xffffff);
      B.add("iron", at(new THREE.CylinderGeometry(0.06, 0.06, w + 0.5, 6).rotateZ(Math.PI / 2).translate(0, 0.05, 0), M.clone()), 0x2a2420);
    };
    for (const ga of GATES) for (const sg of [-1, 1]) banner(frame(ga, 110.62, 0).multiply(new THREE.Matrix4().makeTranslation(sg * (GATE_W + 2.7), 16.6, 0.3)), 2.6, 7.8);
    for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * Math.PI) / 4; banner(frame(a, 111.8, 0).multiply(new THREE.Matrix4().makeTranslation(0, 9.75, 0.25)), 2.4, 7.2); }
    for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU + TAU / 24; if (inCollapse(a)) continue; banner(frame(a, ATTIC.r - 1.62, 0).multiply(new THREE.Matrix4().makeTranslation(0, ATTIC.y + 8.4, 0)), 3.4, 8.2); }
  }

  // ── 9) 불꽃 인스턴스 · 불티 ────────────────────────────────────────────────
  {
    const fm = flameMat(U), quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(quad, fm, flames.length); flames.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; im.renderOrder = 4; im.name = "glow_flames"; group.add(im);
    group.add(emberPoints(U, emberAt, 26, { rise: 6.5, spread: 1.6, size: 0.13, color: [2.4, 0.8, 0.22], life: 2.8 }, viewH));
  }

  // ── 10) 하늘(붉은 일식 · 노을 · 구름 띠 · 별) + 원경 산맥 ──────────────────────────────────
  const skyMat = (() => {
    const sun = TRIAL_SUN_DIR.clone();
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uSun: { value: sun }, uTgTime: U.time, tgNoise: { value: U.noise } },
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 uSun; uniform float uTgTime; uniform sampler2D tgNoise; varying vec3 vP;
        void main(){
          vec3 d = normalize(vP); float h = d.y, cs = dot(d, uSun);
          vec3 zen = vec3(0.045, 0.03, 0.075), mid = vec3(0.2, 0.075, 0.1), hor = vec3(0.85, 0.3, 0.12);
          vec3 col = mix(hor, mid, smoothstep(-0.02, 0.22, h)); col = mix(col, zen, smoothstep(0.18, 0.8, h));
          float sw = pow(max(cs, 0.0), 6.0); col += vec3(1.1, 0.42, 0.14) * sw * (1.0 - smoothstep(0.0, 0.55, h)) * 0.9;
          col = mix(col, col * vec3(0.55, 0.5, 0.95), smoothstep(0.1, -0.85, cs) * 0.65);
          // 구름 띠(지평선 근처, 일식 쪽 가장자리는 불타는 빛)
          vec2 cuv = d.xz / (h + 0.18) * 0.22 + vec2(uTgTime * 0.0025, 0.0);
          float cl = texture2D(tgNoise, cuv).r * 0.6 + texture2D(tgNoise, cuv * 2.7 + 0.31).g * 0.4;
          float band = smoothstep(0.42, 0.72, cl) * smoothstep(-0.02, 0.07, h) * (1.0 - smoothstep(0.18, 0.5, h));
          vec3 cloudC = mix(vec3(0.07, 0.035, 0.05), vec3(0.95, 0.38, 0.16), pow(max(cs, 0.0), 3.0) * 0.9 + 0.08);
          col = mix(col, cloudC, band * 0.85);
          // 붉은 일식: 검은 원반 + 다이아몬드 링 + 코로나(방사 줄기)
          vec3 u = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), v = cross(u, uSun);
          float ang = acos(clamp(cs, -1.0, 1.0)), R = 0.058, th = atan(dot(d, v), dot(d, u));
          float streak = texture2D(tgNoise, vec2(th * 0.9, uTgTime * 0.01)).r * 0.7 + texture2D(tgNoise, vec2(th * 2.3, 0.37)).g * 0.3;
          float cor = exp(-max(ang - R, 0.0) * (22.0 - streak * 10.0)) * step(R, ang);
          col += vec3(2.2, 0.75, 0.32) * cor * (0.55 + streak * 0.9) * 1.6;
          col += vec3(4.0, 2.0, 1.1) * (smoothstep(R - 0.004, R, ang) - smoothstep(R, R + 0.005, ang));
          col = mix(col, vec3(0.012, 0.0, 0.002), 1.0 - smoothstep(R - 0.0025, R, ang));
          // 별(천정 근처)
          vec2 sp = floor(d.xz / (h + 1.0) * 380.0); float st = fract(sin(dot(sp, vec2(12.9898, 78.233))) * 43758.5453);
          col += vec3(0.9, 0.85, 1.0) * step(0.9975, st) * smoothstep(0.35, 0.8, h) * (0.6 + 0.4 * sin(uTgTime * 2.0 + st * 60.0));
          col = mix(col, vec3(0.06, 0.035, 0.04), smoothstep(0.0, -0.12, h));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    return noOut(m);
  })();
  {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(350, 48, 24), skyMat); sky.frustumCulled = false; sky.renderOrder = -10; sky.name = "sky_dome"; group.add(sky);
    // 원경 산맥 — 투기장을 두른 하나의 이어진 산줄기(능선 노이즈: 봉우리·안부·지릉). 일식 쪽 사면만 붉게 물듦 · 1 draw call
    {
      const NA = 420, NR = 18, R0 = 215, R1 = 345, pos = new Float32Array((NA + 1) * (NR + 1) * 3), idx: number[] = [];
      // 큰 덩어리는 부드러운 fbm, 위쪽 옥타브만 능선 — 칼날처럼 뾰족한 봉우리 대신 산괴·능선·골짜기
      const ridgeN = (u: number, v: number) => { let s = 0, a = 0.55, f = 1; for (let o = 0; o < 5; o++) { const raw = vn(u * f + o * 7.3, v * f - o * 3.1), n = o < 2 ? raw : 1 - Math.abs(raw * 2 - 1); s += a * (o < 2 ? n : n * n * 0.8); a *= 0.5; f *= 2.05; } return Math.pow(s, 1.25); };
      for (let i = 0; i <= NR; i++) {
        const t = i / NR, r = R0 + (R1 - R0) * t, bell = Math.sin(Math.PI * Math.pow(t, 0.8)); // 안쪽 기슭 → 능선 → 바깥 기슭
        for (let k = 0; k <= NA; k++) {
          const a = (k / NA) * TAU, u = Math.cos(a) * 9 + 40, v = Math.sin(a) * 9 + 40; // 원 둘레를 따라 이음매 없이
          const massif = 0.45 + 0.75 * vn(Math.cos(a) * 2.2 + 5, Math.sin(a) * 2.2 + 5);  // 큰 산괴 ↔ 낮은 고개
          const h = ridgeN(u + t * 1.7, v - t * 1.3) * 190 * massif * bell - 18;
          const o = (i * (NA + 1) + k) * 3; pos[o] = Math.cos(a) * r; pos[o + 1] = h; pos[o + 2] = Math.sin(a) * r;
          if (i < NR && k < NA) { const p0 = i * (NA + 1) + k, p2 = p0 + NA + 1; idx.push(p0, p0 + 1, p2, p0 + 1, p2 + 1, p2); }
        }
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const nrm = geo.attributes.normal, cc = new Float32Array(pos.length), C = new THREE.Color(), dark = new THREE.Color(0x100c0f), warm = new THREE.Color(0x5a2214), rim = new THREE.Color(0x2a1a22);
      for (let q = 0; q < pos.length / 3; q++) {
        const lit = Math.max(0, nrm.getX(q) * TRIAL_SUN_DIR.x + nrm.getY(q) * TRIAL_SUN_DIR.y + nrm.getZ(q) * TRIAL_SUN_DIR.z), hh = pos[q * 3 + 1];
        C.copy(dark).lerp(rim, ss(20, 110, hh) * 0.6).lerp(warm, Math.pow(lit, 1.6) * 0.85);
        cc[q * 3] = C.r; cc[q * 3 + 1] = C.g; cc[q * 3 + 2] = C.b;
      }
      geo.setAttribute("color", new THREE.BufferAttribute(cc, 3));
      const mm = noOut(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
      const mtn = new THREE.Mesh(geo, mm); mtn.frustumCulled = false; mtn.name = "sky_mountains"; group.add(mtn);
    }
  }

  // ── 11) 대기 — 플레이어 주변을 맴도는 재·불티(GPU, 주변 감싸기) + 벽 밑 낮은 연무 ─────────────────
  {
    const n = 320, pos = new Float32Array(n * 3), seed = new Float32Array(n), r2 = mulberry(0xa5e);
    for (let i = 0; i < n; i++) { pos[i * 3] = (r2() * 2 - 1) * 45; pos[i * 3 + 1] = r2() * 26; pos[i * 3 + 2] = (r2() * 2 - 1) * 45; seed[i] = r2(); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const uP = { value: V3() };
    const m = noOut(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTgTime: U.time, uViewH: viewH, uP },
      vertexShader: `uniform float uTgTime; uniform float uViewH; uniform vec3 uP; attribute float aSeed; varying float vA; varying float vHot;
        void main(){
          vec3 p = position + vec3(uTgTime * (0.9 + aSeed * 0.8), sin(uTgTime * 0.6 + aSeed * 30.0) * 1.5 + uTgTime * (aSeed > 0.8 ? 0.9 : -0.25), uTgTime * 0.35 * (aSeed - 0.5));
          p.xz = mod(p.xz - uP.xz + 45.0, 90.0) - 45.0 + uP.xz;
          p.y = mod(p.y, 26.0) + uP.y - 3.0;
          vHot = step(0.8, aSeed);
          vA = (0.35 + 0.65 * vHot) * (0.6 + 0.4 * sin(uTgTime * (2.0 + aSeed * 4.0) + aSeed * 40.0));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (vHot > 0.5 ? 0.11 : 0.09) * uViewH * projectionMatrix[1][1] * 0.5 / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying float vA; varying float vHot;
        void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; vec3 c = mix(vec3(0.5, 0.42, 0.4), vec3(2.4, 0.75, 0.2), vHot); gl_FragColor = vec4(c, a * (vHot > 0.5 ? 1.0 : 0.45)); }`,
    }));
    const pts = new THREE.Points(geo, m); pts.frustumCulled = false; pts.name = "fx_ash"; group.add(pts);
    anim.push(() => uP.value.copy(ctx.focus.player));
    // 벽 밑 연무(고리) — 가장자리에서만 보임(전면 반투명 겹침 없음)
    const hz = new THREE.RingGeometry(90, 114, 128, 3).rotateX(-Math.PI / 2), hp = hz.attributes.position;
    for (let i = 0; i < hp.count; i++) hp.setY(i, g(hp.getX(i), hp.getZ(i)) + 1.1);
    const hazeM = shaderMat({ uTgTime: U.time, tgNoise: { value: U.noise } }, `uniform float uTgTime; uniform sampler2D tgNoise;
      void main(){ float r = length(vW.xz); vec2 p = vW.xz * 0.018;
        float a = texture2D(tgNoise, p + vec2(uTgTime * 0.004, uTgTime * 0.002)).r * texture2D(tgNoise, p * 2.3 - vec2(uTgTime * 0.003, 0.0)).g;
        a = smoothstep(0.12, 0.5, a) * smoothstep(90.0, 104.0, r) * (1.0 - smoothstep(111.0, 114.0, r));
        gl_FragColor = vec4(vec3(0.36, 0.26, 0.27), a * 0.2);
        #include <fog_fragment>
      }`, { transparent: true, depthWrite: false });
    const haze = new THREE.Mesh(hz, hazeM); haze.renderOrder = 1; haze.name = "fx_haze"; group.add(haze);
  }

  // ── 12) 병합 · 마스크 · 환경광 ─────────────────────────────────────────────
  B.build(group, MATS, { shadow: (k) => k !== "glow" && k !== "void" && k !== "cloth", name: (k) => (k === "stands" ? "nocol_stands" : k === "cloth" ? "nocol_cloth" : k === "glow" ? "glow_static" : k) });
  maskU.value = paintMask(stamps);

  // IBL — 하늘(일식 코로나 포함)을 PMREM 으로 구워 금속·광택 대리석이 노을빛을 반사
  let envRT: THREE.WebGLRenderTarget | null = null;
  try {
    const es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat));
    const pm = new THREE.PMREMGenerator(ctx.renderer); envRT = pm.fromScene(es, 0.04); pm.dispose();
  } catch { envRT = null; }
  return { ground, envRT };
}
