import * as THREE from "three";

// ---------------------------------------------------------------------------
// VFX 엔진 — 전투 이펙트 전용 (셰이더 + GPU 인스턴싱)
// - 파티클: 단일 InstancedBufferGeometry(1 draw call). 빌보드/속도 방향 스트레치,
//   가산·알파 혼합을 한 패스에서 처리(프리멀티플라이드 블렌딩).
// - 메시 이펙트: 검기(초승달), 충격파, 마법진, 기둥, 화구, 리본(번개/빔), 그을음, 결정 가시.
// - 모든 색은 HDR(>1)로 출력 → 엔진의 UnrealBloom이 발광을 합성한다.
// - 모든 지오메트리에 normal을 넣고 outlineParameters.visible=false 를 지정한다
//   (OutlineEffect가 normal 없는 오브젝트를 외곽선 패스에서 한 번 더 그려 가산이 2배가 되는 것 방지).
// ---------------------------------------------------------------------------

const MAXP = 7000;
const STR = 24; // 파티클 시뮬레이션 스트라이드
export const TEX_GLOW = 0, TEX_FLARE = 1, TEX_SMOKE = 2, TEX_RING = 3;

export interface PartOpts {
  tex?: number; life: number; size: number; size1?: number;
  color: number; color1?: number; hdr?: number; alpha?: number; add?: number;
  drag?: number; grav?: number; stretch?: number; rot?: number; spin?: number;
}

type MatKind = "slash" | "ring" | "circle" | "pillar" | "ball" | "ribbon" | "decal" | "fres";
interface Fx {
  obj: THREE.Object3D; life: number; max: number;
  mats: { kind: MatKind; mat: THREE.ShaderMaterial }[];
  upd?: (k: number, dt: number, fx: Fx) => void;
  ownGeo?: THREE.BufferGeometry[];
  onEnd?: () => void;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const ease3 = (k: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const VERT = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG_HEAD = /* glsl */`
precision highp float;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
uniform sampler2D uNoise; uniform float uT; uniform float uTime; uniform float uSeed;
uniform vec3 uColor; uniform vec3 uHot; uniform float uInt; uniform float uBody; uniform float uP;
float nz(vec2 p){ return texture2D(uNoise, p).r; }
`;

const FRAGS: Record<MatKind, string> = {
  // 초승달 검기: 머리가 호를 따라 휩쓸고, 꼬리가 노이즈로 침식되며 따라온다
  slash: FRAG_HEAD + /* glsl */`
void main(){
  float u = vUv.x, v = vUv.y;
  float head = smoothstep(0.0, 0.42, uT) * 1.2;
  float tail = smoothstep(0.12, 1.0, uT) * 1.25 - 0.1;
  float still = step(1.5, uP);
  float along = mix(smoothstep(tail - 0.05, tail + 0.4, u) * (1.0 - smoothstep(head - 0.04, head, u)), 1.0, still);
  float n = nz(vec2(u * 1.6 - uT * 1.2 + uSeed - uTime * still * 1.5, v * 0.6 + uSeed));
  float n2 = nz(vec2(u * 4.0 + uSeed, v * 1.5 - uT * 0.8 - uTime * still * 2.0));
  v = clamp(v, 0.0, 1.0);
  float edge = pow(v, 2.2) * (1.0 - smoothstep(0.9, 1.0, v));
  float streak = smoothstep(0.35, 0.8, n2) * pow(v, 1.2) * 0.55;
  float body = edge * (0.5 + 1.1 * n) + streak;
  float taper = pow(max(0.0, sin(clamp(u, 0.0, 1.0) * 3.14159)), 0.55);
  float fade = mix(1.0 - smoothstep(0.7, 1.0, uT), smoothstep(0.0, 0.1, uT) * (1.0 - smoothstep(0.8, 1.0, uT)), still);
  float a = clamp(along * body * taper * (1.0 + still * 0.6), 0.0, 1.0) * fade;
  float core = smoothstep(0.45, 0.95, a) + pow(v, 9.0) * along * taper * 0.9;
  vec3 col = mix(uColor, uHot, clamp(core, 0.0, 1.0));
  gl_FragColor = vec4(col * a * uInt, a * uBody);
}`,
  // 지면 충격파: 노이즈로 일그러진 링이 퍼져나간다
  ring: FRAG_HEAD + /* glsl */`
void main(){
  vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float ang = atan(p.y, p.x);
  float n = nz(vec2(ang / 6.2832 * 3.0 + uSeed, r * 0.6 - uT * 0.9));
  float e = 1.0 - pow(clamp(1.0 - uT, 0.0, 1.0), 3.0);
  float rad = mix(0.12, 0.93, e);
  float w = mix(0.3, 0.1, uT) * (0.55 + n);
  float ring = smoothstep(rad - w, rad, r) * (1.0 - smoothstep(rad, rad + 0.035, r));
  float inner = (1.0 - smoothstep(0.0, rad, r)) * 0.22 * (1.0 - uT);
  float a = (ring * (0.55 + 0.9 * n) + inner) * pow(clamp(1.0 - uT, 0.0, 1.0), 1.4) * (1.0 - smoothstep(0.96, 1.0, r));
  vec3 col = mix(uColor, uHot, smoothstep(0.5, 1.0, ring * (0.4 + n)));
  gl_FragColor = vec4(col * a * uInt, a * uBody);
}`,
  // 마법진: 이중 테두리 + 눈금 + 육망성 + 역회전 사각
  circle: FRAG_HEAD + /* glsl */`
float ln(float d, float w){ return 1.0 - smoothstep(0.0, w, abs(d)); }
float poly(vec2 p, float n, float rad, float rot){
  float an = 6.2832 / n; float aa = atan(p.y, p.x) + rot;
  float d = cos(floor(0.5 + aa / an) * an - aa) * length(p);
  return ln(d - rad, 0.011) * step(length(p), rad * 2.05);
}
void main(){
  vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float a0 = atan(p.y, p.x);
  float rot = uTime * uP;
  float m = ln(r - 0.95, 0.016) + ln(r - 0.85, 0.009) + ln(r - 0.44, 0.009) + ln(r - 0.2, 0.008);
  float tk = step(0.55, fract((a0 + rot) / 6.2832 * 40.0)) * step(0.86, r) * step(r, 0.94) * 0.8;
  float tk2 = step(0.8, fract((a0 - rot * 1.7) / 6.2832 * 12.0)) * step(0.2, r) * step(r, 0.44) * 0.35;
  m += tk + tk2;
  m += poly(p, 3.0, 0.425, rot) + poly(p, 3.0, 0.425, rot + 3.14159);
  m += poly(p, 4.0, 0.31, -rot * 1.6) * 0.8;
  float glow = exp(-r * 2.2) * 0.12 + (1.0 - smoothstep(0.0, 0.95, r)) * 0.06;
  float fade = smoothstep(0.0, 0.12, uT) * (1.0 - smoothstep(0.7, 1.0, uT));
  float grow = smoothstep(0.0, 0.18, uT);
  float a = (clamp(m, 0.0, 1.6) + glow) * fade * step(r, 0.98 * grow + 0.02);
  vec3 col = mix(uColor, uHot, clamp(m - 0.5, 0.0, 1.0));
  gl_FragColor = vec4(col * a * uInt, a * uBody);
}`,
  // 빛/화염 기둥: 위로 흐르는 노이즈 + 중심 코어
  pillar: FRAG_HEAD + /* glsl */`
void main(){
  float f = abs(dot(normalize(vN), vec3(0.0, 0.0, 1.0)));
  float n = nz(vec2(vUv.x * 2.0 + uSeed, vUv.y * 1.3 - uTime * 2.4));
  float n2 = nz(vec2(vUv.x * 5.0 - uSeed, vUv.y * 3.0 - uTime * 4.0));
  float vert = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.3) * smoothstep(0.0, 0.04, vUv.y);
  float core = pow(clamp(f, 0.0, 1.0), 3.0);
  float a = vert * (0.25 + 0.75 * n + 0.5 * n2 * n) * (0.35 + core * 1.1);
  a *= smoothstep(0.0, 0.1, uT) * (1.0 - smoothstep(0.55, 1.0, uT));
  vec3 col = mix(uColor, uHot, clamp(core * (0.4 + n) + (1.0 - vUv.y) * 0.25, 0.0, 1.0));
  gl_FragColor = vec4(col * a * uInt, a * uBody);
}`,
  // 폭발 화구: 프레넬 + 노이즈 침식
  ball: FRAG_HEAD + /* glsl */`
void main(){
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float n = nz(vUv * vec2(3.0, 1.5) + uSeed) * 0.65 + nz(vUv * vec2(7.0, 3.5) - uSeed) * 0.35;
  float dis = smoothstep(uT * 1.25 - 0.25, uT * 1.25 + 0.12, n);
  float a = dis * (1.0 - uT) * (0.55 + 0.45 * (1.0 - f));
  vec3 col = mix(uColor, uHot, clamp(dis * (1.0 - uT * 1.4) + (1.0 - f) * 0.3, 0.0, 1.0));
  gl_FragColor = vec4(col * a * uInt, a * uBody);
}`,
  // 리본(번개/빔/참격선): 가로 프로파일 + 세로 스크롤 노이즈
  ribbon: FRAG_HEAD + /* glsl */`
void main(){
  float x = abs(vUv.x * 2.0 - 1.0);
  float n = nz(vec2(vUv.x * 0.7 + uSeed, vUv.y * uP - uTime * 3.0));
  float prof = pow(max(0.0, 1.0 - x), 2.4);
  float core = pow(max(0.0, 1.0 - x), 9.0);
  float ends = smoothstep(0.0, 0.06, vUv.y) * smoothstep(0.0, 0.06, 1.0 - vUv.y);
  float fade = (1.0 - smoothstep(0.35, 1.0, uT));
  float a = (prof * (0.35 + 0.9 * n) + core * 1.2) * ends * fade;
  vec3 col = mix(uColor, uHot, clamp(core * 1.4 + prof * n * 0.4, 0.0, 1.0));
  gl_FragColor = vec4(col * a * uInt, clamp(a, 0.0, 1.0) * uBody);
}`,
  // 그을음/균열 데칼: 어두운 얼룩 + 식어가는 불씨 균열
  decal: FRAG_HEAD + /* glsl */`
void main(){
  vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float ang = atan(p.y, p.x);
  float n = nz(vUv * 1.7 + uSeed); float n2 = nz(vUv * 4.0 - uSeed);
  float edge = 0.62 + n * 0.36;
  float dark = (1.0 - smoothstep(edge * 0.35, edge, r)) * (0.5 + 0.5 * n2);
  float rays = smoothstep(0.62, 0.9, nz(vec2(ang / 6.2832 * 2.0 + uSeed, r * 0.15 + uSeed)));
  float crack = rays * (1.0 - smoothstep(0.1, edge, r));
  float cool = pow(clamp(1.0 - uT, 0.0, 1.0), 2.5);
  float fade = 1.0 - smoothstep(0.6, 1.0, uT);
  float ember = (crack + (1.0 - smoothstep(0.0, 0.35, r)) * 0.6) * cool;
  vec3 col = mix(uColor, uHot, clamp(ember, 0.0, 1.0)) * ember * uInt;
  gl_FragColor = vec4(col * fade, dark * 0.72 * fade * uBody);
}`,
  // 결정/에너지 메시: 프레넬 림 + 세로 그라디언트 (반불투명 실체감)
  fres: FRAG_HEAD + /* glsl */`
void main(){
  float f = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.6);
  float n = nz(vUv * 2.0 + vec2(uSeed, -uTime * 0.6));
  vec3 col = mix(uColor * (0.55 + 0.45 * n), uHot, clamp(f * 0.95 + pow(clamp(vUv.y, 0.0, 1.0), 4.0) * 0.4, 0.0, 1.0));
  float a = uT;
  gl_FragColor = vec4(col * a * uInt, a * uBody);
}`,
};

const P_VERT = /* glsl */`
attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iColor; attribute vec4 iMisc; attribute float iAdd;
varying vec2 vUv; varying vec4 vColor; varying float vAdd; varying float vTex;
void main(){
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  vec2 c = position.xy; float size = iMisc.x; vec2 off;
  if (iMisc.w > 0.0) {
    vec3 vv = (viewMatrix * vec4(iVel, 0.0)).xyz;
    float sp = length(vv.xy);
    vec2 dir = sp > 1e-4 ? vv.xy / sp : vec2(0.0, 1.0);
    vec2 perp = vec2(-dir.y, dir.x);
    float len = size * (1.0 + iMisc.w * length(iVel));
    off = dir * c.y * len + perp * c.x * size;
  } else {
    float s = sin(iMisc.y), co = cos(iMisc.y);
    off = vec2(c.x * co - c.y * s, c.x * s + c.y * co) * size;
  }
  mv.xy += off;
  gl_Position = projectionMatrix * mv;
  vUv = position.xy + 0.5; vColor = iColor; vAdd = iAdd; vTex = iMisc.z;
}`;
const P_FRAG = /* glsl */`
precision highp float;
uniform sampler2D uAtlas;
varying vec2 vUv; varying vec4 vColor; varying float vAdd; varying float vTex;
void main(){
  float t = floor(vTex + 0.5);
  vec2 cell = vec2(mod(t, 2.0), floor(t / 2.0));
  vec2 uv = (cell + clamp(vUv, 0.02, 0.98)) * 0.5;
  float a = texture2D(uAtlas, uv).r * vColor.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor.rgb * a * 0.82, a * (1.0 - vAdd));
}`;

function blendSetup(m: THREE.ShaderMaterial) {
  m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.fog = false;
  m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  m.userData.outlineParameters = { visible: false };
}

function makeNoiseTexture(size = 128): THREE.DataTexture {
  const acc = new Float32Array(size * size);
  const octs: [number, number][] = [[4, 0.5], [8, 0.25], [16, 0.15], [32, 0.1]];
  for (const [per, amp] of octs) {
    const g = new Float32Array(per * per); for (let i = 0; i < g.length; i++) g[i] = Math.random();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * per, fy = (y / size) * per; const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0; const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const x1 = (x0 + 1) % per, y1 = (y0 + 1) % per;
      const a = g[y0 * per + x0], b = g[y0 * per + x1], c = g[y1 * per + x0], d = g[y1 * per + x1];
      acc[y * size + x] += (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * amp;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < acc.length; i++) { const v = Math.max(0, Math.min(255, Math.round(acc[i] * 255))); data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255; }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return tex;
}

function makeAtlas(): THREE.Texture {
  const C = 256; const cv = document.createElement("canvas"); cv.width = C * 2; cv.height = C * 2;
  const g = cv.getContext("2d")!; g.fillStyle = "#000"; g.fillRect(0, 0, C * 2, C * 2);
  g.globalCompositeOperation = "lighter";
  const blob = (cx: number, cy: number, r: number, a: number, pow = 5) => {
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (let i = 0; i <= 10; i++) { const t = i / 10; const v = Math.exp(-t * t * pow) * (1 - t) * a; gr.addColorStop(t, `rgba(255,255,255,${v.toFixed(4)})`); }
    g.fillStyle = gr; g.fillRect(cx - r, cy - r, r * 2, r * 2);
  };
  // 0: 부드러운 글로우
  blob(C / 2, C / 2, C * 0.48, 1, 7.5);
  // 1: 4방향 플레어
  { const cx = C + C / 2, cy = C / 2; blob(cx, cy, C * 0.26, 1, 5);
    const spike = (rot: number, len: number, a: number) => { g.save(); g.translate(cx, cy); g.rotate(rot); g.scale(1, 0.045); blob(0, 0, len, a, 2.4); g.restore(); };
    spike(0, C * 0.47, 1); spike(Math.PI / 2, C * 0.47, 1); spike(Math.PI / 4, C * 0.3, 0.5); spike(-Math.PI / 4, C * 0.3, 0.5); }
  // 2: 연기 뭉치
  { const cx = C / 2, cy = C + C / 2;
    for (let i = 0; i < 16; i++) { const a = Math.random() * Math.PI * 2, d = Math.random() * C * 0.2; blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d, C * rnd(0.12, 0.24), 0.3, 3); } }
  // 3: 얇은 링
  { const cx = C + C / 2, cy = C + C / 2; g.strokeStyle = "rgba(255,255,255,0.95)"; g.lineWidth = 7; g.shadowColor = "#fff"; g.shadowBlur = 16;
    g.beginPath(); g.arc(cx, cy, C * 0.34, 0, Math.PI * 2); g.stroke(); g.shadowBlur = 0; }
  const tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  return tex;
}

export type VfxHandle = Fx;
export class Vfx {
  time = 0;
  private scene: THREE.Scene; private camera: THREE.Camera;
  private noise: THREE.DataTexture; private atlas: THREE.Texture;
  // 파티클
  private sim = new Float32Array(MAXP * STR); private count = 0;
  private aPos: THREE.InstancedBufferAttribute; private aVel: THREE.InstancedBufferAttribute;
  private aCol: THREE.InstancedBufferAttribute; private aMisc: THREE.InstancedBufferAttribute; private aAdd: THREE.InstancedBufferAttribute;
  private pGeo: THREE.InstancedBufferGeometry; private pMesh: THREE.Mesh;
  // 메시 이펙트
  private fx: Fx[] = [];
  private pool = new Map<MatKind, THREE.ShaderMaterial[]>();
  private arcGeos = new Map<string, THREE.BufferGeometry>();
  private colCache = new Map<number, [number, number, number]>();
  private lights: { l: THREE.PointLight; life: number; max: number; peak: number }[] = [];
  private hitBudget = 14;
  readonly geo: { plane: THREE.BufferGeometry; cyl: THREE.BufferGeometry; sphere: THREE.BufferGeometry; cone: THREE.BufferGeometry; crystal: THREE.BufferGeometry; box: THREE.BufferGeometry };

  constructor(scene: THREE.Scene, camera: THREE.Camera) {
    this.scene = scene; this.camera = camera;
    this.noise = makeNoiseTexture(); this.atlas = makeAtlas();
    const plane = new THREE.PlaneGeometry(1, 1); plane.rotateX(-Math.PI / 2);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true); cyl.translate(0, 0.5, 0);
    const cone = new THREE.ConeGeometry(1, 1, 6, 1); cone.translate(0, 0.5, 0);
    this.geo = { plane, cyl, sphere: new THREE.SphereGeometry(1, 24, 16), cone, crystal: new THREE.OctahedronGeometry(1, 0), box: new THREE.BoxGeometry(1, 1, 1) };

    // 파티클 인스턴스 버퍼
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (n: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aPos = mk(3); this.aVel = mk(3); this.aCol = mk(4); this.aMisc = mk(4); this.aAdd = mk(1);
    g.setAttribute("iPos", this.aPos); g.setAttribute("iVel", this.aVel); g.setAttribute("iColor", this.aCol); g.setAttribute("iMisc", this.aMisc); g.setAttribute("iAdd", this.aAdd);
    g.instanceCount = 0; this.pGeo = g;
    const pm = new THREE.ShaderMaterial({ vertexShader: P_VERT, fragmentShader: P_FRAG, uniforms: { uAtlas: { value: this.atlas } } });
    blendSetup(pm);
    this.pMesh = new THREE.Mesh(g, pm); this.pMesh.frustumCulled = false; this.pMesh.renderOrder = 12;
    scene.add(this.pMesh);

    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 18, 2); l.position.set(0, -500, 0); scene.add(l);
      this.lights.push({ l, life: 0, max: 1, peak: 0 });
    }
  }

  // ----- 내부 유틸 -----
  private col(hex: number): [number, number, number] {
    let c = this.colCache.get(hex);
    if (!c) { const t = new THREE.Color(hex); c = [t.r, t.g, t.b]; this.colCache.set(hex, c); }
    return c;
  }
  /**
   * 각성(Lv8) 특성 연출 틴트 — 설정되어 있는 동안 생성되는 모든 이펙트의 색을 각성색 쪽으로 물들이고
   * 밝기·크기를 키운다(스킬 런타임이 각성 특성의 시전 구간에서만 켠다).
   */
  evo: number | null = null;
  /** 초월(전설 Lv10) — evo 색으로 더 강하게 물들이고 더 크고 밝게 */
  trans = false;
  private evoCache = new Map<number, number>();
  private tint(hex: number, amt = this.trans ? 0.68 : 0.55): number {
    const evo = this.evo; if (evo == null) return hex;
    const key = hex * 31 + evo + amt; let r = this.evoCache.get(key);
    if (r == null) { r = new THREE.Color(hex).lerp(new THREE.Color(evo), amt).getHex(); this.evoCache.set(key, r); }
    return r;
  }
  private mat(kind: MatKind, color: number, hot: number, int: number, body: number, p = 1): THREE.ShaderMaterial {
    let m = this.pool.get(kind)?.pop();
    if (!m) {
      m = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAGS[kind],
        uniforms: { uNoise: { value: this.noise }, uT: { value: 0 }, uTime: { value: 0 }, uSeed: { value: 0 }, uColor: { value: new THREE.Color() }, uHot: { value: new THREE.Color() }, uInt: { value: 1 }, uBody: { value: 0 }, uP: { value: 1 } },
      });
      blendSetup(m);
    }
    const u = m.uniforms;
    if (this.evo != null) { color = this.tint(color); hot = this.tint(hot, 0.3); int *= this.trans ? 1.45 : 1.3; }
    (u.uColor.value as THREE.Color).setHex(color); (u.uHot.value as THREE.Color).setHex(hot);
    u.uInt.value = int; u.uBody.value = body; u.uP.value = p; u.uT.value = 0; u.uSeed.value = Math.random() * 10; u.uTime.value = this.time;
    return m;
  }
  /** 셰이더 예열용: 이펙트 재질 전 종류를 하나씩 담은 그룹. 예열 렌더 후 release()로 재질을 풀에 반납(이후 재사용 → 프로그램 유지) */
  warmGroup(): { obj: THREE.Group; release: () => void } {
    const g = new THREE.Group(); const used: Fx["mats"] = [];
    for (const kind of Object.keys(FRAGS) as MatKind[]) {
      const mat = this.mat(kind, 0xffffff, 0xffffff, 0, 0);
      const m = new THREE.Mesh(kind === "slash" ? this.arcGeo(2.5, 0.46) : kind === "pillar" ? this.geo.cyl : this.geo.plane, mat);
      m.scale.setScalar(0.001); g.add(m); used.push({ kind, mat });
    }
    let done = false;
    return { obj: g, release: () => {
      if (done) return; done = true;
      for (const u of used) { let arr = this.pool.get(u.kind); if (!arr) { arr = []; this.pool.set(u.kind, arr); } arr.push(u.mat); }
      for (const m of [...g.children]) if ((m as THREE.Mesh).material && used.some((u) => u.mat === (m as THREE.Mesh).material)) g.remove(m);
    } };
  }
  /** 커스텀 이펙트 등록 — upd(k:0..1 진행도) */
  add(obj: THREE.Object3D, life: number, upd?: Fx["upd"], mats: Fx["mats"] = [], ownGeo?: THREE.BufferGeometry[], onEnd?: () => void): Fx {
    const f: Fx = { obj, life, max: life, mats, upd, ownGeo, onEnd };
    this.scene.add(obj); this.fx.push(f); return f;
  }
  /** 프레넬 결정 재질 메시(가시/검/구체 등 실체형 이펙트용) */
  fresMesh(geo: THREE.BufferGeometry, color: number, hot: number, body = 0.85, int = 1.6): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; entry: Fx["mats"][number] } {
    const mat = this.mat("fres", color, hot, int, body); mat.uniforms.uT.value = 1;
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 10;
    return { mesh, mat, entry: { kind: "fres", mat } };
  }

  // ----- 파티클 -----
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, o: PartOpts) {
    if (this.count >= MAXP) return;
    const s = this.sim, i = this.count++ * STR;
    const evo = this.evo != null;
    const tr = evo && this.trans;
    const hdr = (o.hdr ?? 1.6) * (tr ? 1.3 : evo ? 1.2 : 1);
    const c0 = this.col(evo ? this.tint(o.color) : o.color), c1 = this.col(evo ? this.tint(o.color1 ?? o.color) : (o.color1 ?? o.color));
    if (evo) { const k = tr ? 1.3 : 1.15; o = { ...o, size: o.size * k, size1: (o.size1 ?? o.size) * k }; }
    s[i] = x; s[i + 1] = y; s[i + 2] = z; s[i + 3] = vx; s[i + 4] = vy; s[i + 5] = vz;
    s[i + 6] = 0; s[i + 7] = o.life; s[i + 8] = o.size; s[i + 9] = o.size1 ?? o.size;
    s[i + 10] = c0[0] * hdr; s[i + 11] = c0[1] * hdr; s[i + 12] = c0[2] * hdr;
    s[i + 13] = c1[0] * hdr; s[i + 14] = c1[1] * hdr; s[i + 15] = c1[2] * hdr;
    s[i + 16] = o.alpha ?? 1; s[i + 17] = o.add ?? 1; s[i + 18] = o.drag ?? 0; s[i + 19] = o.grav ?? 0;
    s[i + 20] = o.stretch ?? 0; s[i + 21] = o.rot ?? Math.random() * 6.283; s[i + 22] = o.spin ?? 0; s[i + 23] = o.tex ?? 0;
  }
  private updateParticles(dt: number) {
    const s = this.sim; const P = this.aPos.array as Float32Array, V = this.aVel.array as Float32Array, C = this.aCol.array as Float32Array, M = this.aMisc.array as Float32Array, A = this.aAdd.array as Float32Array;
    let n = this.count;
    for (let k = 0; k < n; k++) {
      let i = k * STR;
      s[i + 6] += dt;
      if (s[i + 6] >= s[i + 7]) { // 사망 → 마지막 파티클로 덮어쓰고 재검사
        n--; if (k < n) { s.copyWithin(i, n * STR, n * STR + STR); k--; } continue;
      }
      i = k * STR;
      const dr = s[i + 18]; if (dr > 0) { const f = Math.exp(-dr * dt); s[i + 3] *= f; s[i + 4] *= f; s[i + 5] *= f; }
      s[i + 4] -= s[i + 19] * dt;
      s[i] += s[i + 3] * dt; s[i + 1] += s[i + 4] * dt; s[i + 2] += s[i + 5] * dt;
      s[i + 21] += s[i + 22] * dt;
      const t = s[i + 6] / s[i + 7];
      const fade = Math.min(1, (1 - t) * 2.6) * Math.min(1, t * 14 + 0.25);
      const k3 = k * 3, k4 = k * 4;
      P[k3] = s[i]; P[k3 + 1] = s[i + 1]; P[k3 + 2] = s[i + 2];
      V[k3] = s[i + 3]; V[k3 + 1] = s[i + 4]; V[k3 + 2] = s[i + 5];
      C[k4] = s[i + 10] + (s[i + 13] - s[i + 10]) * t; C[k4 + 1] = s[i + 11] + (s[i + 14] - s[i + 11]) * t; C[k4 + 2] = s[i + 12] + (s[i + 15] - s[i + 12]) * t;
      C[k4 + 3] = s[i + 16] * fade;
      M[k4] = s[i + 8] + (s[i + 9] - s[i + 8]) * t; M[k4 + 1] = s[i + 21]; M[k4 + 2] = s[i + 23]; M[k4 + 3] = s[i + 20];
      A[k] = s[i + 17];
    }
    this.count = n; this.pGeo.instanceCount = n;
    for (const [a, sz] of [[this.aPos, 3], [this.aVel, 3], [this.aCol, 4], [this.aMisc, 4], [this.aAdd, 1]] as [THREE.InstancedBufferAttribute, number][]) {
      a.clearUpdateRanges(); if (n > 0) { a.addUpdateRange(0, n * sz); a.needsUpdate = true; }
    }
  }

  update(dt: number) {
    this.time += dt; this.hitBudget = 14;
    this.updateParticles(dt);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.life -= dt; const k = Math.min(1, 1 - f.life / f.max);
      for (const m of f.mats) { m.mat.uniforms.uTime.value = this.time; if (m.kind !== "fres") m.mat.uniforms.uT.value = k; }
      f.upd?.(k, dt, f);
      if (f.life <= 0) { this.endFx(f); this.fx.splice(i, 1); }
    }
    for (const L of this.lights) {
      if (L.life <= 0) continue; L.life -= dt;
      const k = Math.max(0, L.life / L.max); L.l.intensity = L.peak * k * k;
      if (L.life <= 0) { L.l.intensity = 0; L.l.position.set(0, -500, 0); }
    }
  }
  private endFx(f: Fx) {
    this.scene.remove(f.obj);
    for (const m of f.mats) { let arr = this.pool.get(m.kind); if (!arr) { arr = []; this.pool.set(m.kind, arr); } if (arr.length < 40) arr.push(m.mat); else m.mat.dispose(); }
    if (f.ownGeo) for (const g of f.ownGeo) g.dispose();
    f.onEnd?.();
  }
  /** 수동 종료(지속형 이펙트 제거) */
  kill(f: Fx) { const i = this.fx.indexOf(f); if (i >= 0) { this.endFx(f); this.fx.splice(i, 1); } }
  clear() { for (const f of this.fx) this.endFx(f); this.fx = []; this.count = 0; this.pGeo.instanceCount = 0; }
  dispose() {
    this.clear(); this.scene.remove(this.pMesh); this.pGeo.dispose(); (this.pMesh.material as THREE.Material).dispose();
    for (const arr of this.pool.values()) for (const m of arr) m.dispose();
    for (const g of this.arcGeos.values()) g.dispose();
    for (const g of Object.values(this.geo)) g.dispose();
    for (const L of this.lights) this.scene.remove(L.l);
    this.noise.dispose(); this.atlas.dispose();
  }

  // ----- 기본 프리미티브 -----
  flash(x: number, y: number, z: number, color: number, intensity = 40, dist = 16, life = 0.28) {
    let best = this.lights[0]; for (const L of this.lights) if (L.life < best.life) best = L;
    if (best.life > 0 && best.peak * (best.life / best.max) > intensity) return;
    best.l.color.setHex(this.tint(color)); best.l.position.set(x, y, z); best.l.distance = dist; best.l.intensity = intensity;
    best.life = life; best.max = life; best.peak = intensity;
  }

  private arcGeo(arc: number, width: number): THREE.BufferGeometry {
    const key = arc.toFixed(2) + "|" + width.toFixed(2); const c = this.arcGeos.get(key); if (c) return c;
    const seg = 44; const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const u = i / seg, th = (u - 0.5) * arc; const wi = 1 - width * Math.pow(Math.sin(Math.PI * u), 0.75);
      pos.push(Math.sin(th), 0, Math.cos(th), Math.sin(th) * wi, 0, Math.cos(th) * wi);
      uv.push(u, 1, u, 0); nor.push(0, 1, 0, 0, 1, 0);
      if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx); this.arcGeos.set(key, g); return g;
  }

  /** 초승달 검기. yaw=정면 방향, tilt=정면축 기준 기울기(π/2면 세로베기) */
  slash(x: number, y: number, z: number, yaw: number, o: { radius: number; color: number; hot?: number; arc?: number; width?: number; tilt?: number; life?: number; flip?: boolean; int?: number; body?: number; sparks?: number; grow?: number; still?: boolean }): Fx {
    const arc = o.arc ?? 2.5, tilt = o.tilt ?? 0, life = o.life ?? 0.3, R = o.radius;
    const mat = this.mat("slash", o.color, o.hot ?? 0xffffff, o.int ?? 2.4, o.body ?? 0.18, o.still ? 2 : 1);
    const mesh = new THREE.Mesh(this.arcGeo(arc, o.width ?? 0.46), mat); mesh.renderOrder = 11;
    const grp = new THREE.Group(); grp.rotation.order = "YXZ"; grp.position.set(x, y, z); grp.rotation.y = yaw; grp.rotation.z = tilt;
    const sx = o.flip ? -1 : 1; mesh.scale.set(R * sx, R, R); grp.add(mesh);
    const grow = o.grow ?? 0.18;
    const fxr = this.add(grp, life, (k) => { const s = R * (1 + ease3(k) * grow); mesh.scale.set(s * sx, s, s); }, [{ kind: "slash", mat }]);
    const n = o.sparks ?? 9; const ct = Math.cos(tilt), st = Math.sin(tilt), cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (let i = 0; i < n; i++) {
      const th = rnd(-arc / 2, arc / 2) * 0.85; const lx = Math.sin(th) * R * sx, lz = Math.cos(th) * R;
      const tx = Math.cos(th) * sx * (o.flip ? -1 : 1), tz = -Math.sin(th); // 접선(휩쓰는 방향)
      const ox = lx * ct, oy = lx * st, sp = rnd(4, 11);
      const vx0 = (tx * 0.7 + Math.sin(th) * sx * 0.6) * ct, vy0 = (tx * 0.7) * st + rnd(0, 2), vz0 = tz * 0.7 + Math.cos(th) * 0.6;
      this.emit(x + ox * cy + lz * sy, y + oy, z - ox * sy + lz * cy, (vx0 * cy + vz0 * sy) * sp, vy0 * sp * 0.5 + 1, (-vx0 * sy + vz0 * cy) * sp,
        { life: rnd(0.2, 0.45), size: rnd(0.07, 0.13), size1: 0.02, color: o.hot ?? 0xffffff, color1: o.color, hdr: 2.6, drag: 3, grav: 6, stretch: 0.5 });
    }
    return fxr;
  }

  /** 지면 충격파 링 */
  shockwave(x: number, y: number, z: number, radius: number, color: number, o: { hot?: number; life?: number; int?: number; body?: number } = {}) {
    const mat = this.mat("ring", color, o.hot ?? 0xffffff, o.int ?? 2.0, o.body ?? 0.12);
    const mesh = new THREE.Mesh(this.geo.plane, mat); mesh.position.set(x, y + 0.12, z); mesh.scale.set(radius * 2.15, 1, radius * 2.15);
    mesh.rotation.y = Math.random() * 6.28; mesh.renderOrder = 9;
    this.add(mesh, o.life ?? 0.55, undefined, [{ kind: "ring", mat }]);
  }

  /** 지면 마법진 */
  circle(x: number, y: number, z: number, radius: number, color: number, o: { hot?: number; life?: number; spin?: number; int?: number; body?: number } = {}): Fx {
    const mat = this.mat("circle", color, o.hot ?? 0xffffff, (o.int ?? 1.8) * 0.62, o.body ?? 0.1, o.spin ?? 0.8);
    const mesh = new THREE.Mesh(this.geo.plane, mat); mesh.position.set(x, y + 0.14, z); mesh.scale.set(radius * 2, 1, radius * 2); mesh.renderOrder = 8;
    return this.add(mesh, o.life ?? 1, undefined, [{ kind: "circle", mat }]);
  }

  /** 빛/화염 기둥 */
  pillar(x: number, y: number, z: number, radius: number, height: number, color: number, o: { hot?: number; life?: number; int?: number; body?: number } = {}) {
    const mat = this.mat("pillar", color, o.hot ?? 0xffffff, o.int ?? 2.2, o.body ?? 0.08);
    const mesh = new THREE.Mesh(this.geo.cyl, mat); mesh.position.set(x, y, z); mesh.renderOrder = 10;
    this.add(mesh, o.life ?? 0.7, (k) => {
      const r = radius * (0.55 + 0.45 * sstep(0, 0.12, k)) * (1 - sstep(0.55, 1, k) * 0.85);
      mesh.scale.set(r, height * sstep(0, 0.1, k), r);
    }, [{ kind: "pillar", mat }]);
  }

  /** 폭발 화구 */
  fireball(x: number, y: number, z: number, radius: number, color: number, hot: number, life = 0.42, body = 0.25) {
    const mat = this.mat("ball", color, hot, 2.6, body);
    const mesh = new THREE.Mesh(this.geo.sphere, mat); mesh.position.set(x, y, z); mesh.rotation.set(rnd(0, 6), rnd(0, 6), 0); mesh.renderOrder = 10;
    this.add(mesh, life, (k) => { mesh.scale.setScalar(radius * (0.25 + 0.75 * ease3(k * 1.3))); }, [{ kind: "ball", mat }]);
  }

  /** 지면 그을음/균열 데칼 */
  decal(x: number, y: number, z: number, radius: number, color: number, hot: number, life = 2.6) {
    const mat = this.mat("decal", color, hot, 2.2, 1);
    const mesh = new THREE.Mesh(this.geo.plane, mat); mesh.position.set(x, y + 0.09, z); mesh.scale.set(radius * 2, 1, radius * 2); mesh.rotation.y = Math.random() * 6.28; mesh.renderOrder = 7;
    this.add(mesh, life, undefined, [{ kind: "decal", mat }]);
  }

  /** 카메라를 향하는 리본(폴리라인) — 번개/빔/참격선 */
  ribbon(pts: THREE.Vector3[], width: number, color: number, o: { hot?: number; life?: number; int?: number; body?: number; taper?: boolean; rep?: number } = {}) {
    const n = pts.length; if (n < 2) return;
    const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), nor = new Float32Array(n * 6), idx: number[] = [];
    const tan = new THREE.Vector3(), side = new THREE.Vector3(), toCam = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      tan.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      toCam.subVectors(this.camera.position, pts[i]).normalize();
      side.crossVectors(tan, toCam); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize();
      const u = i / (n - 1); const w = width * 0.5 * (o.taper ? Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.9 + 0.05))) : 1);
      pos.set([pts[i].x - side.x * w, pts[i].y - side.y * w, pts[i].z - side.z * w, pts[i].x + side.x * w, pts[i].y + side.y * w, pts[i].z + side.z * w], i * 6);
      uv.set([0, u, 1, u], i * 4); nor.set([0, 1, 0, 0, 1, 0], i * 6);
      if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); g.setIndex(idx);
    const mat = this.mat("ribbon", color, o.hot ?? 0xffffff, o.int ?? 2.6, o.body ?? 0, o.rep ?? 2);
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 11;
    this.add(mesh, o.life ?? 0.2, undefined, [{ kind: "ribbon", mat }], [g]);
  }

  /** 번개: 지그재그 본줄기 + 가지 + 타격점 섬광 */
  lightning(a: THREE.Vector3, b: THREE.Vector3, color: number, o: { width?: number; jag?: number; branches?: number; hot?: number; life?: number } = {}) {
    const d = a.distanceTo(b); const segs = Math.max(4, Math.round(d / 1.1)); const jag = o.jag ?? 0.8;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; const p = new THREE.Vector3().lerpVectors(a, b, t);
      if (i > 0 && i < segs) { p.x += rnd(-jag, jag); p.y += rnd(-jag, jag) * 0.7; p.z += rnd(-jag, jag); }
      pts.push(p);
    }
    this.ribbon(pts, o.width ?? 0.5, color, { hot: o.hot ?? 0xffffff, life: o.life ?? 0.2, int: 3.2, rep: 1 });
    this.ribbon(pts, (o.width ?? 0.5) * 2.6, color, { hot: color, life: (o.life ?? 0.2) * 0.8, int: 0.9, rep: 1 });
    for (let k = 0; k < (o.branches ?? 2); k++) {
      const s = pts[1 + Math.floor(Math.random() * Math.max(1, segs - 1))]; const bp = [s.clone()]; const cur = s.clone();
      const dir = new THREE.Vector3(rnd(-1, 1), rnd(-0.6, 0.4), rnd(-1, 1)).normalize();
      for (let j = 0; j < 3; j++) { cur.addScaledVector(dir, rnd(0.6, 1.3)); cur.x += rnd(-0.4, 0.4); cur.z += rnd(-0.4, 0.4); bp.push(cur.clone()); }
      this.ribbon(bp, (o.width ?? 0.5) * 0.55, color, { life: (o.life ?? 0.2) * 0.8, int: 2.2, taper: true, rep: 1 });
    }
    this.emit(b.x, b.y, b.z, 0, 0, 0, { tex: TEX_FLARE, life: 0.16, size: 2.2, size1: 3.2, color: 0xffffff, color1: color, hdr: 3 });
    for (let i = 0; i < 6; i++) this.emit(b.x, b.y, b.z, rnd(-7, 7), rnd(1, 8), rnd(-7, 7), { life: rnd(0.15, 0.35), size: 0.09, size1: 0.02, color: 0xffffff, color1: color, hdr: 2.8, drag: 3, grav: 10, stretch: 0.5 });
    this.flash(b.x, b.y + 0.5, b.z, color, 26, 12, 0.18);
  }

  /** 결정 가시(얼음/암석/혈정)가 지면에서 솟는다 */
  spike(x: number, y: number, z: number, h: number, r: number, color: number, hot: number, o: { life?: number; tiltX?: number; tiltZ?: number; delay?: number; body?: number } = {}) {
    const { mesh, mat, entry } = this.fresMesh(this.geo.cone, color, hot, o.body ?? 0.92, 1.05);
    mesh.position.set(x, y - 0.1, z); mesh.rotation.set(o.tiltX ?? rnd(-0.22, 0.22), rnd(0, 6.28), o.tiltZ ?? rnd(-0.22, 0.22)); mesh.scale.set(r, 0.001, r);
    const delay = o.delay ?? 0; const life = (o.life ?? 1.1) + delay; const dk = delay / life;
    this.add(mesh, life, (k) => {
      if (k < dk) { mat.uniforms.uT.value = 0; return; }
      const q = (k - dk) / (1 - dk);
      const rise = q < 0.14 ? ease3(q / 0.14) * 1.12 : q < 0.22 ? 1.12 - (q - 0.14) / 0.08 * 0.12 : 1;
      const out = sstep(0.72, 1, q);
      mesh.scale.set(r * (1 - out * 0.3), Math.max(0.001, h * rise * (1 - out * 0.9)), r * (1 - out * 0.3));
      mat.uniforms.uT.value = 1 - out;
    }, [entry]);
  }

  // ----- 합성 이펙트 -----
  /** 타격 스파크(프레임당 예산 제한) */
  hit(x: number, y: number, z: number, color: number, scale = 1, hot = 0xffffff) {
    if (this.hitBudget <= 0) return; this.hitBudget--;
    this.emit(x, y, z, 0, 0, 0, { tex: TEX_FLARE, life: 0.13, size: 1.3 * scale, size1: 2.5 * scale, color: hot, color1: color, hdr: 2.8, spin: rnd(-6, 6) });
    this.emit(x, y, z, 0, 0, 0, { tex: TEX_RING, life: 0.2, size: 0.5 * scale, size1: 2.6 * scale, color, hdr: 1.8, alpha: 0.8 });
    const n = Math.round(5 * Math.min(2, scale)) + 2;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, sp = rnd(5, 13) * Math.sqrt(scale);
      this.emit(x, y, z, Math.cos(a) * sp, rnd(-1, 7), Math.sin(a) * sp, { life: rnd(0.16, 0.38), size: rnd(0.06, 0.11), size1: 0.015, color: hot, color1: color, hdr: 2.6, drag: 3.5, grav: 12, stretch: 0.45 });
    }
  }
  /** 방사형 불꽃 파편 */
  burst(x: number, y: number, z: number, color: number, count: number, speed: number, hot = 0xffffff) {
    const n = Math.min(count, 60);
    this.emit(x, y, z, 0, 0, 0, { tex: TEX_GLOW, life: 0.22, size: 0.5 + speed * 0.1, size1: 1.2 + speed * 0.2, color, hdr: 1.4, alpha: 0.5 });
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, sp = speed * rnd(0.35, 1.15), up = rnd(0.2, 1) * speed * 0.7 + 1.5;
      if (i % 3 === 0) this.emit(x, y, z, Math.cos(a) * sp * 0.6, up * 0.7, Math.sin(a) * sp * 0.6, { tex: TEX_GLOW, life: rnd(0.35, 0.7), size: rnd(0.18, 0.32), size1: 0.03, color, hdr: 2.2, drag: 1.8, grav: 9 });
      else this.emit(x, y, z, Math.cos(a) * sp, up, Math.sin(a) * sp, { life: rnd(0.25, 0.55), size: rnd(0.07, 0.12), size1: 0.02, color: hot, color1: color, hdr: 2.6, drag: 2.2, grav: 14, stretch: 0.4 });
    }
  }
  /** 연기 뭉치(알파 혼합) */
  smoke(x: number, y: number, z: number, n: number, size: number, color = 0x2a2420, up = 2.2, spread = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, d = Math.random() * spread;
      this.emit(x + Math.cos(a) * d, y + rnd(0, 0.6), z + Math.sin(a) * d, Math.cos(a) * rnd(0.3, 1.6), rnd(up * 0.5, up), Math.sin(a) * rnd(0.3, 1.6),
        { tex: TEX_SMOKE, life: rnd(0.7, 1.4), size: size * rnd(0.6, 1), size1: size * rnd(1.6, 2.4), color, hdr: 1, alpha: 0.5, add: 0, drag: 1.2, spin: rnd(-1, 1) });
    }
  }
  /** 풀 폭발: 화구 + 충격파 + 파편 + 연기 + 섬광 + 그을음 */
  explosion(x: number, y: number, z: number, radius: number, color: number, hot = 0xfff2c0, o: { smoke?: boolean; decal?: boolean; deep?: number } = {}) {
    const deep = o.deep ?? color;
    this.fireball(x, y + radius * 0.3, z, radius * 0.72, color, hot, 0.4 + radius * 0.012);
    this.shockwave(x, y, z, radius * 1.15, color, { hot, life: 0.5 });
    this.emit(x, y + 0.6, z, 0, 0, 0, { tex: TEX_FLARE, life: 0.16, size: radius * 1.0, size1: radius * 2.1, color: 0xffffff, color1: hot, hdr: 2.6 });
    this.emit(x, y + 0.5, z, 0, 0, 0, { tex: TEX_GLOW, life: 0.35, size: radius * 1.2, size1: radius * 2.2, color: hot, color1: deep, hdr: 1.3, alpha: 0.7 });
    const n = Math.min(34, Math.round(10 + radius * 3.5));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, sp = rnd(0.5, 1.2) * (6 + radius * 2.2);
      this.emit(x, y + 0.4, z, Math.cos(a) * sp, rnd(2, 6 + radius * 1.6), Math.sin(a) * sp, { life: rnd(0.35, 0.8), size: rnd(0.08, 0.16), size1: 0.02, color: hot, color1: deep, hdr: 2.8, drag: 1.8, grav: 13, stretch: 0.35 });
    }
    for (let i = 0; i < Math.min(12, Math.round(radius * 2)); i++) { // 화염 뭉치
      const a = Math.random() * 6.283, d = Math.random() * radius * 0.55;
      this.emit(x + Math.cos(a) * d, y + rnd(0.2, radius * 0.45), z + Math.sin(a) * d, Math.cos(a) * rnd(0.5, 3), rnd(1, 4), Math.sin(a) * rnd(0.5, 3),
        { tex: TEX_SMOKE, life: rnd(0.3, 0.6), size: radius * 0.4, size1: radius * 0.85, color: hot, color1: deep, hdr: 1.4, alpha: 0.85, add: 0.8, drag: 2, spin: rnd(-2, 2) });
    }
    if (o.smoke !== false) this.smoke(x, y + 0.5, z, Math.min(7, Math.round(2 + radius * 0.7)), radius * 0.55, 0x241f1c, 2.6, radius * 0.4);
    if (o.decal !== false) this.decal(x, y, z, radius * 1.05, deep, hot, 2.8);
    this.flash(x, y + 1.2, z, color, 30 + radius * 9, 10 + radius * 2.4, 0.32);
  }
  /** 총구/시전 섬광 */
  muzzle(x: number, y: number, z: number, dx: number, dz: number, color: number, scale = 1, hot = 0xffffff) {
    this.emit(x, y, z, dx * 2, 0, dz * 2, { tex: TEX_FLARE, life: 0.09, size: 1.5 * scale, size1: 2.3 * scale, color: hot, color1: color, hdr: 3 });
    for (let i = 0; i < 4; i++) {
      const s = rnd(-0.4, 0.4), sp = rnd(8, 18);
      this.emit(x, y, z, (dx + dz * s) * sp, rnd(-1, 2.5), (dz - dx * s) * sp, { life: rnd(0.08, 0.2), size: 0.08 * scale, size1: 0.02, color: hot, color1: color, hdr: 2.6, drag: 5, stretch: 0.4 });
    }
  }
  /** 투사체 꼬리(매 프레임 호출) — 진행 방향으로 늘어난 잔광 */
  streak(x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, width: number, color: number, life = 0.16, hot?: number) {
    this.emit(x, y, z, dx, dy, dz, { life, size: width, size1: width * 0.3, color: hot ?? color, color1: color, hdr: 2.4, stretch: Math.max(0.01, len / width - 1) });
  }
  /** 따라다니는 광구(매 프레임 호출) */
  glow(x: number, y: number, z: number, size: number, color: number, hdr = 1.8, tex = TEX_GLOW) {
    this.emit(x, y, z, 0, 0, 0, { tex, life: 0.07, size, color, hdr, alpha: 0.9, rot: this.time * 3 });
  }
  /** 화염 한 덩이(화염방사/화상/잔불) */
  flame(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, hot: number, deep: number, life = 0.4) {
    this.emit(x, y, z, vx, vy, vz, { tex: TEX_SMOKE, life, size: size * 0.45, size1: size * 1.35, color: hot, color1: deep, hdr: 1.25, alpha: 0.8, add: 0.8, drag: 1.6, grav: -3.5, spin: rnd(-3, 3) });
  }
  /** 위로 떠오르는 잔광 입자(차징/오라/회복) */
  motes(x: number, y: number, z: number, radius: number, n: number, color: number, up = 3, size = 0.16) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * radius;
      this.emit(x + Math.cos(a) * d, y + rnd(0, 0.5), z + Math.sin(a) * d, 0, rnd(up * 0.4, up), 0, { tex: TEX_GLOW, life: rnd(0.5, 1.1), size: size * rnd(0.6, 1.3), size1: 0.02, color, hdr: 2.2, drag: 0.6 });
    }
  }
}
