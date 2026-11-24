import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GRADE, toGrade, rng, makeAltarTop, makeStoneTile, makeRuneStrip, makeCardFront, makeCardBack, makeDot, makeFlare, makeStreak, CARD_W, CARD_H, CARD_CH, type Grade } from "./textures";

// ─────────────────────────────────────────────────────────────────────────────
// 소환 시네마틱 엔진 — 실시간 PBR 장면 + 결정론적 타임라인(모든 효과 = f(t)).
//  정적(와이드 강하) → 점화(새겨진 소환진·기둥 룬이 차례로 불붙음, 룬마다 불똥) → 수렴(불꽃 줄기 소용돌이 + 번개,
//  등급 예고 색 전환) → 폭발(섬광·충격파·돌 파편·색수차) → 현현(빛기둥 속 카드 응결/비행 정렬) → 뒤집기(고등급은 서스펜스)
//  t를 바로 옮겨도 같은 화면이 나오므로 건너뛰기/검증이 정확하다.
// ─────────────────────────────────────────────────────────────────────────────

export interface SummonCardIn { img: string; name: string; grade: string; isNew: boolean }
export interface SummonPlan { end: number; burst: number; tease: number; teaseGrade: Grade; emerge: number; flips: { t: number; dur: number; grade: Grade; i: number }[] }

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => { const k = clamp01(v); return k * k * (3 - 2 * k); };
const easeOut = (v: number) => 1 - Math.pow(1 - clamp01(v), 3);
const easeInOut = (v: number) => { const k = clamp01(v); return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
const h1 = (i: number, k: number) => { const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); };
const TAU = Math.PI * 2;

// 타임라인(초)
const IGN0 = 0.55, IGN1 = 1.95, TEASE = 2.55, BURST = 3.25, EMERGE = 3.5;
const R_ALTAR = 6, TOP_Y = 0.5, CORE = V(0, 3.0, 0);
const BASE_ENERGY = new THREE.Color("#6fa8ff");

// 카드 디졸브(오브젝트 좌표 노이즈 임계) — 빛으로 응결하듯 나타남, 가장자리 발광
function addDissolve(mat: THREE.MeshStandardMaterial, uDis: THREE.IUniform, uDisColor: THREE.IUniform) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDis = uDis; sh.uniforms.uDisColor = uDisColor;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vDisP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDisP = position;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uDis; uniform vec3 uDisColor; varying vec3 vDisP;
        float dH(vec3 p){ return fract(sin(dot(p, vec3(17.1, 113.5, 61.7))) * 43758.5453); }
        float dN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(dH(i), dH(i+vec3(1,0,0)), f.x), mix(dH(i+vec3(0,1,0)), dH(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(dH(i+vec3(0,0,1)), dH(i+vec3(1,0,1)), f.x), mix(dH(i+vec3(0,1,1)), dH(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        float dn = dN(vDisP * 4.5) * 0.7 + dN(vDisP * 11.0) * 0.3;
        float dEdge = uDis * 1.12 - dn;
        if (dEdge < 0.0) discard;`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += uDisColor * (1.0 - smoothstep(0.0, 0.05, dEdge)) * step(uDis, 0.999) * 2.2;`);
  };
  mat.customProgramCacheKey = () => "summonDissolve";
}

const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

interface CardObj {
  g: THREE.Group; front: THREE.MeshStandardMaterial; back: THREE.MeshStandardMaterial; edge: THREE.MeshStandardMaterial;
  uDis: THREE.IUniform; uDisColor: THREE.IUniform; rays: THREE.Mesh; raysU: { uAlpha: THREE.IUniform; uColor: THREE.IUniform; uTime: THREE.IUniform };
  halo: THREE.Sprite; flash: THREE.Sprite; trail?: THREE.Mesh; target: THREE.Vector3; scale: number; grade: Grade; rank: number; order: number; flip: { t: number; dur: number };
  color: THREE.Color; img: HTMLImageElement; redraw: (img: HTMLImageElement) => void;
}

export class SummonEngine {
  readonly plan: SummonPlan;
  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer; private bloom: UnrealBloomPass; private final: ShaderPass;
  private raf = 0; private last = 0; private t = 0; private frozen = false; private doneFired = false; private disposed = false;
  private single: boolean; private cards: CardObj[] = []; private topRank: number; private teaseColor: THREE.Color;
  private ro: ResizeObserver;
  // 장면 요소
  private altarU = { uIgnite: { value: 0 }, uPower: { value: 0 }, uTime: { value: 0 } };
  private altarTop!: THREE.MeshStandardMaterial;
  private strips: { u: { uReveal: THREE.IUniform; uPower: THREE.IUniform; uColor: THREE.IUniform }; delay: number; top: THREE.Vector3 }[] = [];
  private coreLight = new THREE.PointLight(0x88aaff, 0, 40, 2); private floorLight = new THREE.PointLight(0x88aaff, 0, 18, 2); private cardSpot = new THREE.SpotLight(0xfff2dd, 0, 30, 0.42, 0.6, 2);
  private sparks!: { geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array; n: number };
  private ign!: { geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array; n: number; src: { x: number; z: number; t0: number; vx: number; vy: number; vz: number; life: number }[] };
  private dust!: { geo: THREE.BufferGeometry; pos: Float32Array; base: Float32Array; mat: THREE.PointsMaterial; n: number };
  private debris!: { im: THREE.InstancedMesh; d: { x: number; z: number; vx: number; vy: number; vz: number; ax: THREE.Vector3; w: number; s: number }[] };
  private bolt!: { geo: THREE.BufferGeometry; pos: Float32Array; mat: THREE.MeshBasicMaterial };
  private beam!: { m: THREE.Mesh; u: { uAlpha: THREE.IUniform; uColor: THREE.IUniform; uTime: THREE.IUniform } };
  private shock!: { m: THREE.Mesh; u: { uAlpha: THREE.IUniform; uColor: THREE.IUniform }; wall: THREE.Mesh; wallU: { uAlpha: THREE.IUniform; uTime: THREE.IUniform } };
  private coreFlare!: THREE.Sprite; private coreInner!: THREE.Sprite; private streak!: THREE.Sprite;
  private mist: { s: THREE.Sprite; a: number; r: number; y: number; sc: number }[] = [];
  private tmp = new THREE.Color(); private tv = new THREE.Vector3(); private tv2 = new THREE.Vector3();

  constructor(private host: HTMLElement, input: SummonCardIn[], private cb: { onDone?: () => void } = {}) {
    this.single = input.length === 1;
    const W = host.clientWidth || 1280, H = host.clientHeight || 720;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75)); this.renderer.setSize(W, H);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0; this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement); this.renderer.domElement.style.display = "block";
    this.camera = new THREE.PerspectiveCamera(38, W / H, 0.1, 200);
    this.scene.background = new THREE.Color("#030407"); this.scene.fog = new THREE.FogExp2("#05070c", 0.032);
    const pmrem = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose();
    this.scene.environmentIntensity = 0.22;

    // 카드/타임라인 계획
    const grades = input.map((c) => toGrade(c.grade));
    this.topRank = Math.max(...grades.map((g) => GRADE[g].rank));
    const teaseGrade = (["common", "epic", "legendary", "mythic"] as Grade[])[this.topRank];
    this.teaseColor = new THREE.Color(GRADE[teaseGrade].css);
    const flips: SummonPlan["flips"] = [];
    if (this.single) {
      const hi = GRADE[grades[0]].rank >= 2;
      flips.push({ t: hi ? 5.75 : 5.0, dur: hi ? 0.95 : 0.7, grade: grades[0], i: 0 });
    } else {
      const idx = grades.map((g, i) => ({ g, i, r: GRADE[g].rank }));
      const normal = idx.filter((o) => o.r < 2), high = idx.filter((o) => o.r >= 2).sort((a, b) => a.r - b.r || a.i - b.i);
      let t = 5.0;
      for (const o of normal) { flips.push({ t, dur: 0.55, grade: o.g, i: o.i }); t += 0.17; }
      t += 0.35;
      for (const o of high) { t += 0.75; flips.push({ t, dur: 0.9, grade: o.g, i: o.i }); t += 0.9 + 0.25; }
    }
    const lastFlip = flips.reduce((m, f) => Math.max(m, f.t + f.dur), 0);
    this.plan = { end: lastFlip + 1.0, burst: BURST, tease: TEASE, teaseGrade, emerge: EMERGE, flips };

    this.buildWorld();
    this.buildFx();
    input.forEach((c, i) => this.buildCard(c, i, grades[i], flips.find((f) => f.i === i)!));

    // 후처리: 렌더 → 블룸 → 출력(톤매핑/sRGB) → 시네마 패스(색수차·비네트·그레인·섬광)
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.7, 0.5, 0.88); this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.final = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uCA: { value: 0.002 }, uFlash: { value: 0 }, uFlashColor: { value: new THREE.Color(1, 1, 1) }, uVig: { value: 0.85 }, uGrain: { value: 0.045 }, uRes: { value: new THREE.Vector2(W, H) } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uCA, uFlash, uVig, uGrain; uniform vec3 uFlashColor; uniform vec2 uRes; varying vec2 vUv;
        void main(){
          vec2 c = vUv - 0.5; float d = length(c); vec2 off = c * uCA * (0.35 + d * 1.6);
          vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
          col *= 1.0 - smoothstep(0.32, 0.92, d) * uVig;
          float g = fract(sin(dot(floor(vUv * uRes) + fract(uTime * 7.13) * 91.7, vec2(12.9898, 78.233))) * 43758.5453);
          col += (g - 0.5) * uGrain;
          col = mix(col, uFlashColor, clamp(uFlash, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.composer.addPass(this.final);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.resize();
    this.apply(0);
    this.renderer.compile(this.scene, this.camera); // 셰이더 선컴파일 → 시작 직후 끊김 방지
    this.last = performance.now(); this.raf = requestAnimationFrame(this.loop);
  }

  // ── 장면: 바닥·제단·오벨리스크·조명 ─────────────────────────────────────────
  private buildWorld() {
    const stone = makeStoneTile(512), top = makeAltarTop(1024);
    // 주변 바닥(멀리 안개로 사라짐)
    const fm = stone.map.clone(), fn = stone.normal.clone(); for (const t of [fm, fn]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(24, 24); t.needsUpdate = true; }
    const floor = new THREE.Mesh(new THREE.CircleGeometry(70, 64), new THREE.MeshStandardMaterial({ map: fm, normalMap: fn, color: 0x6a6a72, roughness: 0.92, metalness: 0 }));
    floor.rotation.x = -Math.PI / 2; this.scene.add(floor);
    // 제단(옆면: 석재 블록, 윗면: 소환진 판석, 아랫면: 숨김)
    const side = stone.map.clone(), sideN = stone.normal.clone(); for (const t of [side, sideN]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 0.5); t.needsUpdate = true; }
    this.altarTop = new THREE.MeshStandardMaterial({ map: top.map, normalMap: top.normal, emissiveMap: top.emissive, emissive: BASE_ENERGY.clone(), emissiveIntensity: 1, roughness: 0.86, metalness: 0 });
    this.altarTop.normalScale.set(1.4, 1.4);
    const U = this.altarU;
    this.altarTop.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uIgnite, uPower, uTime;")
        .replace("#include <emissivemap_fragment>", `
          #ifdef USE_EMISSIVEMAP
            vec4 emissiveColor = texture2D(emissiveMap, vEmissiveMapUv);
            vec2 pc = vEmissiveMapUv - 0.5; float rf = length(pc) * 2.0; float ang = atan(pc.y, pc.x); if (ang < 0.0) ang += 6.2831853;
            float tIgn = clamp((1.0 - rf) * 0.6, 0.0, 0.6) + ang / 6.2831853 * 0.35;
            float lit = smoothstep(tIgn, tIgn + 0.012, uIgnite);
            float hot = lit * (1.0 - smoothstep(0.0, 0.05, uIgnite - tIgn)) * 3.5;
            float flick = 0.82 + 0.18 * sin(uTime * 21.0 + rf * 37.0 + ang * 5.0) * sin(uTime * 7.3 + ang * 3.0);
            totalEmissiveRadiance *= emissiveColor.rgb * (lit * uPower * flick + hot);
          #endif`);
    };
    this.altarTop.customProgramCacheKey = () => "summonAltar";
    const sideMat = new THREE.MeshStandardMaterial({ map: side, normalMap: sideN, color: 0x8a8a92, roughness: 0.9 });
    const altar = new THREE.Mesh(new THREE.CylinderGeometry(R_ALTAR, R_ALTAR + 0.35, TOP_Y, 96, 1), [sideMat, this.altarTop, sideMat]);
    altar.position.y = TOP_Y / 2; this.scene.add(altar);
    const step = new THREE.Mesh(new THREE.CylinderGeometry(R_ALTAR + 0.9, R_ALTAR + 1.25, 0.18, 96, 1), sideMat); step.position.y = 0.09; this.scene.add(step);
    // 오벨리스크 6기(각진 4면 + 피라미드 꼭대기) + 안쪽 면 룬 띠
    const pm = stone.map.clone(), pn = stone.normal.clone(); for (const t of [pm, pn]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 3.2); t.needsUpdate = true; }
    const pillarMat = new THREE.MeshStandardMaterial({ map: pm, normalMap: pn, color: 0x7c7c86, roughness: 0.88 });
    const shaftGeo = new THREE.CylinderGeometry(0.55, 0.82, 7.5, 4, 1); shaftGeo.rotateY(Math.PI / 4); shaftGeo.translate(0, 3.75 + 0.55, 0);
    const capGeo = new THREE.ConeGeometry(0.62, 1.0, 4); capGeo.rotateY(Math.PI / 4); capGeo.translate(0, 7.5 + 0.55 + 0.5, 0);
    const baseGeo = new THREE.BoxGeometry(2.0, 0.55, 2.0); baseGeo.translate(0, 0.275, 0);
    const stripGeo = new THREE.PlaneGeometry(0.34, 5.6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + Math.PI / 6, px = Math.sin(a) * 9.2, pz = Math.cos(a) * 9.2;
      const g = new THREE.Group(); g.position.set(px, 0, pz); g.rotation.y = a + Math.PI; // 로컬 +z가 중심을 향함
      for (const geo of [baseGeo, shaftGeo, capGeo]) g.add(new THREE.Mesh(geo, pillarMat));
      const u = { uReveal: { value: 0 }, uPower: { value: 0 }, uColor: { value: BASE_ENERGY.clone() } };
      const strip = new THREE.Mesh(stripGeo, new THREE.ShaderMaterial({
        uniforms: { map: { value: makeRuneStrip(0x77 + i) }, ...u }, ...ADD,
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `uniform sampler2D map; uniform float uReveal, uPower; uniform vec3 uColor; varying vec2 vUv;
          void main(){ float m = texture2D(map, vUv).r; float lit = smoothstep(vUv.y - 0.03, vUv.y, uReveal); float hot = lit * (1.0 - smoothstep(0.0, 0.08, uReveal - vUv.y)) * 3.0;
            gl_FragColor = vec4(uColor * m * (lit * uPower * 1.6 + hot), 1.0); }`,
      }));
      const fd = ((0.82 + 0.55) / 2) * Math.SQRT1_2 + 0.012;
      strip.position.set(0, 0.55 + 0.5 + 2.8, fd); strip.rotation.x = -Math.atan(((0.82 - 0.55) * Math.SQRT1_2) / 7.5);
      g.add(strip); this.scene.add(g);
      this.strips.push({ u, delay: i * 0.12, top: V(px * 0.94, 6.5, pz * 0.94) });
    }
    // 조명: 차가운 달빛 림 + 약한 천공광 + 코어/바닥 에너지 광원 + 카드 스팟
    this.scene.add(new THREE.HemisphereLight(0x2a3450, 0x050506, 0.75));
    const moon = new THREE.DirectionalLight(0x8ea4d0, 1.8); moon.position.set(-6, 14, -10); this.scene.add(moon);
    this.coreLight.position.copy(CORE); this.scene.add(this.coreLight);
    this.floorLight.position.set(0, 1.2, 0); this.scene.add(this.floorLight);
    this.cardSpot.position.set(0, 7.5, 9); this.cardSpot.target.position.set(0, 2.9, 1); this.scene.add(this.cardSpot, this.cardSpot.target);
  }

  // ── 효과: 불꽃 줄기·점화 불똥·먼지·파편·번개·빛기둥·충격파·코어 플레어·안개 ─────────
  private buildFx() {
    const dot = makeDot(), flare = makeFlare(), streak = makeStreak();
    const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, ...ADD });
    const mkLines = (n: number) => {
      const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 6), col = new Float32Array(n * 6);
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const l = new THREE.LineSegments(geo, lineMat); l.frustumCulled = false; this.scene.add(l); return { geo, pos, col, n };
    };
    this.sparks = mkLines(900);
    // 점화 불똥 — 소환진 룬 위치에서 점화 순간에 튀어오름(셰이더 점화 시각과 동일 공식)
    const r = rng(0x1607), src: SummonEngine["ign"]["src"] = [];
    for (let i = 0; i < 420; i++) {
      const rf = [0.955, 0.865, 0.69, 0.6, 0.4][Math.floor(r() * 5)], ang = r() * TAU;
      const x = Math.sin(ang) * rf * R_ALTAR, z = Math.cos(ang) * rf * R_ALTAR; // uv 각도 = atan2(x, z)
      const tIgn = Math.min(0.6, (1 - rf) * 0.6) + (ang / TAU) * 0.35;
      const out = 0.6 + r() * 1.6, sp = 1.6 + r() * 3.4;
      src.push({ x, z, t0: IGN0 + tIgn * (IGN1 - IGN0) + r() * 0.05, vx: Math.sin(ang) * out * (r() - 0.3), vy: sp, vz: Math.cos(ang) * out * (r() - 0.3), life: 0.45 + r() * 0.6 });
    }
    this.ign = { ...mkLines(420), src };
    // 먼지(공중에 떠도는 미세 입자)
    { const n = 520, geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), base = new Float32Array(n * 3), rr = rng(0xd057);
      for (let i = 0; i < n; i++) { const a = rr() * TAU, d = Math.sqrt(rr()) * 13; base[i * 3] = Math.sin(a) * d; base[i * 3 + 1] = 0.3 + rr() * 7.5; base[i * 3 + 2] = Math.cos(a) * d; }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({ map: dot, size: 0.05, sizeAttenuation: true, color: 0xb8c4dc, ...ADD, opacity: 0.8 });
      const p = new THREE.Points(geo, mat); p.frustumCulled = false; this.scene.add(p); this.dust = { geo, pos, base, mat, n }; }
    // 돌 파편(각진 다면체, 폭발 때 사방으로)
    { const n = 80, geo = new THREE.IcosahedronGeometry(1, 0), p = geo.attributes.position, rr = rng(0xdeb5);
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.6 + rr() * 0.8), p.getY(i) * (0.35 + rr() * 0.6), p.getZ(i) * (0.6 + rr() * 0.8));
      geo.computeVertexNormals();
      const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.9, flatShading: true }), n); im.frustumCulled = false; this.scene.add(im);
      const d: SummonEngine["debris"]["d"] = [];
      for (let i = 0; i < n; i++) { const a = rr() * TAU, rad = rr() * 2.4, sp = 4 + rr() * 9; d.push({ x: Math.sin(a) * rad, z: Math.cos(a) * rad, vx: Math.sin(a) * sp, vy: 3 + rr() * 7, vz: Math.cos(a) * sp, ax: V(rr() - 0.5, rr() - 0.5, rr() - 0.5).normalize(), w: 4 + rr() * 12, s: 0.05 + rr() * 0.16 }); }
      this.debris = { im, d }; }
    // 번개(카메라를 향하는 리본) — 기둥 꼭대기 6 + 가지 6, 각 22점
    { const geo = new THREE.BufferGeometry(), pos = new Float32Array(12 * 21 * 6 * 3); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, ...ADD });
      const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; this.scene.add(m); this.bolt = { geo, pos, mat }; }
    // 빛기둥
    { const u = { uAlpha: { value: 0 }, uColor: { value: BASE_ENERGY.clone() }, uTime: { value: 0 } };
      const geo = new THREE.CylinderGeometry(1, 1, 40, 48, 1, true); geo.translate(0, 20, 0);
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, ...ADD, side: THREE.DoubleSide,
        vertexShader: "varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: `uniform float uAlpha, uTime; uniform vec3 uColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
          float nn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }
          void main(){ float face = pow(abs(dot(normalize(vN), vV)), 1.6); float fade = pow(1.0 - vUv.y, 2.2);
            float s = nn(vec2(vUv.x * 28.0, vUv.y * 9.0 - uTime * 2.6)) * 0.55 + 0.6;
            gl_FragColor = vec4(uColor * face * fade * s * uAlpha, 1.0); }` }));
      m.position.y = TOP_Y; this.scene.add(m); this.beam = { m, u }; }
    // 충격파(바닥 고리) + 먼지 벽
    { const u = { uAlpha: { value: 0 }, uColor: { value: new THREE.Color(1, 1, 1) } };
      const g = new THREE.RingGeometry(0.82, 1, 160, 1); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, ...ADD, side: THREE.DoubleSide,
        vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: "uniform float uAlpha; uniform vec3 uColor; varying vec3 vP; void main(){ float r = length(vP.xz); float k = smoothstep(0.82, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r)); gl_FragColor = vec4(uColor * k * uAlpha, 1.0); }" }));
      m.position.y = TOP_Y + 0.03;
      const wu = { uAlpha: { value: 0 }, uTime: { value: 0 } };
      const wg = new THREE.CylinderGeometry(1, 1, 1.6, 96, 1, true); wg.translate(0, 0.8, 0);
      const wall = new THREE.Mesh(wg, new THREE.ShaderMaterial({ uniforms: wu, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `uniform float uAlpha, uTime; varying vec2 vUv; float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
          float nn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }
          void main(){ float n = nn(vec2(vUv.x * 60.0, vUv.y * 5.0 + uTime * 3.0)) * nn(vec2(vUv.x * 23.0 + 4.0, vUv.y * 2.0)); float a = smoothstep(0.15, 0.6, n) * (1.0 - vUv.y) * uAlpha;
            gl_FragColor = vec4(vec3(0.42, 0.38, 0.36), a); }` }));
      wall.position.y = TOP_Y; this.scene.add(m, wall); this.shock = { m, u, wall, wallU: wu }; }
    // 코어 플레어 + 내핵 + 아나모픽 스트릭
    const spr = (map: THREE.Texture) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, ...ADD, fog: false })); s.position.copy(CORE); this.scene.add(s); return s; };
    this.coreFlare = spr(flare); this.coreInner = spr(dot); this.streak = spr(streak);
    // 낮게 깔린 안개(제단 둘레)
    const fogTex = makeDot(); const rr = rng(0x3157);
    for (let i = 0; i < 16; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fogTex, color: 0x26324a, transparent: true, depthWrite: false, opacity: 0.16 })); this.scene.add(s); this.mist.push({ s, a: (i / 16) * TAU + rr() * 0.3, r: R_ALTAR + 0.8 + rr() * 3, y: 0.6 + rr() * 0.8, sc: 6 + rr() * 5 }); }
  }

  // ── 카드 ────────────────────────────────────────────────────────────────────
  private buildCard(c: SummonCardIn, i: number, grade: Grade, flip: { t: number; dur: number }) {
    const w = 1, h = (CARD_H / CARD_W) * w, ch = (CARD_CH / CARD_W) * w;
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2 + ch, -h / 2); shape.lineTo(w / 2 - ch, -h / 2); shape.lineTo(w / 2, -h / 2 + ch); shape.lineTo(w / 2, h / 2 - ch);
    shape.lineTo(w / 2 - ch, h / 2); shape.lineTo(-w / 2 + ch, h / 2); shape.lineTo(-w / 2, h / 2 - ch); shape.lineTo(-w / 2, -h / 2 + ch); shape.closePath();
    const faceGeo = () => { const g = new THREE.ShapeGeometry(shape); const p = g.attributes.position, uv = g.attributes.uv; for (let k = 0; k < p.count; k++) uv.setXY(k, (p.getX(k) + w / 2) / w, (p.getY(k) + h / 2) / h); return g; };
    const edgeGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }); edgeGeo.translate(0, 0, -0.012);
    const m = GRADE[grade], color = new THREE.Color(m.css);
    const uDis = { value: 0 }, uDisColor = { value: new THREE.Color(1.4, 1.6, 2.0) };
    const face = makeCardFront(c.name, grade, c.isNew), back = makeCardBack();
    const front = new THREE.MeshStandardMaterial({ map: face.map, emissiveMap: face.emissive, emissive: color, emissiveIntensity: 0, roughness: 0.42, metalness: 0.25, envMapIntensity: 2.2 });
    const backM = new THREE.MeshStandardMaterial({ map: back.map, normalMap: back.normal, emissiveMap: back.emissive, emissive: BASE_ENERGY.clone(), emissiveIntensity: 0.4, roughness: 0.36, metalness: 0.6, envMapIntensity: 2.4 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x5c616c, roughness: 0.28, metalness: 1, envMapIntensity: 3 });
    for (const mm of [front, backM, edge]) addDissolve(mm, uDis, uDisColor);
    const g = new THREE.Group();
    const fm = new THREE.Mesh(faceGeo(), front); fm.position.z = 0.0168;
    const bm = new THREE.Mesh(faceGeo(), backM); bm.rotation.y = Math.PI; bm.position.z = -0.0168;
    g.add(new THREE.Mesh(edgeGeo, edge), fm, bm);
    // 뒤 광선(서스펜스/공개) · 후광 · 공개 섬광
    const raysU = { uAlpha: { value: 0 }, uColor: { value: color.clone() }, uTime: { value: 0 } };
    const rays = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: raysU, ...ADD, side: THREE.DoubleSide,
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform float uAlpha, uTime; uniform vec3 uColor; varying vec2 vUv;
        void main(){ vec2 p = vUv - 0.5; float a = atan(p.y, p.x), r = length(p);
          float ray = pow(abs(sin(a * 11.0 + uTime * 0.5)), 14.0) + pow(abs(sin(a * 7.0 - uTime * 0.35 + 1.3)), 22.0) * 0.8;
          float k = (ray * smoothstep(0.5, 0.06, r) + pow(smoothstep(0.32, 0.0, r), 2.0) * 0.22) * uAlpha;
          gl_FragColor = vec4(uColor * 1.5 * k, 1.0); }` }));
    rays.position.z = -0.08; rays.scale.setScalar(4.2); g.add(rays);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeDot(), color: color.clone().multiplyScalar(0.9), ...ADD, opacity: 0 })); halo.position.z = -0.1; halo.scale.set(1.9, 2.5, 1); g.add(halo);
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeFlare(), color: color.clone().lerp(new THREE.Color(1, 1, 1), 0.3).multiplyScalar(1.6), ...ADD, opacity: 0, fog: false })); flash.position.z = 0.2; g.add(flash); // 십자 플레어(둥근 빛덩이 아님)
    // 배치
    let target: THREE.Vector3, scale: number;
    if (this.single) { target = V(0, 2.9, 1.0); scale = 1.55; }
    else { const col = i % 5, row = Math.floor(i / 5); target = V((col - 2) * 1.04, row === 0 ? 3.62 : 2.24, 1.0); scale = 0.84; }
    g.scale.setScalar(scale); g.visible = false; this.scene.add(g);
    // 비행 꼬리(10연)
    let trail: THREE.Mesh | undefined;
    if (!this.single) {
      const tg = new THREE.BufferGeometry(); tg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(15 * 6 * 3), 3));
      trail = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 1.2, 1.9), side: THREE.DoubleSide, ...ADD, opacity: 0.9 }));
      trail.frustumCulled = false; this.scene.add(trail);
    }
    const img = new Image(); img.decoding = "async"; img.onload = () => face.redraw(img); img.src = c.img;
    this.cards.push({ g, front, back: backM, edge, uDis, uDisColor, rays, raysU, halo, flash, trail, target, scale, grade, rank: m.rank, order: i, flip, color, img, redraw: face.redraw });
  }

  // ── 타임라인 곡선 ──────────────────────────────────────────────────────────
  private power(t: number) {
    if (t < IGN0) return 0.14;
    if (t < IGN1) return 0.14 + ease((t - IGN0) / (IGN1 - IGN0)) * 0.51;
    if (t < BURST) return 0.65 + Math.pow((t - IGN1) / (BURST - IGN1), 2) * 1.2;
    const k = t - BURST; return 0.55 + 6 * Math.exp(-k * 5) + 0.6 * Math.exp(-k * 0.9);
  }
  private energy(t: number, out: THREE.Color) {
    out.copy(BASE_ENERGY);
    if (this.topRank >= 1) out.lerp(this.teaseColor, ease((t - TEASE) / 0.3));
    return out;
  }
  private shake(t: number) {
    let a = 0;
    if (t > IGN1 && t < BURST) a = 0.05 * ((t - IGN1) / (BURST - IGN1)) ** 2;
    if (t >= BURST) a += 0.38 * Math.exp(-(t - BURST) * 4.5);
    if (this.topRank >= 3 && t > TEASE && t < BURST) a += 0.05;
    for (const f of this.plan.flips) { if (GRADE[f.grade].rank < 2) continue; const m = f.t + f.dur * 0.5; if (t > m) a += 0.16 * Math.exp(-(t - m) * 5); }
    return a;
  }
  private camFit(): number { // 결과 화면 카메라 거리(화면비에 맞춰 카드가 다 들어오게)
    const halfW = this.single ? 1.05 : 2.95, halfH = this.single ? 1.35 : 1.55;
    const vt = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return Math.max(halfH / vt, halfW / (vt * this.camera.aspect)) + 1.0 + 0.4;
  }
  private camera_(t: number) {
    const wide = V(0, 11, 17), ig = V(3.7, 5.4, 13.8), ga = V(-2.7, 3.9, 10.05); // 기둥(30°+60°k) 사이 ±15°로만 이동 → 기둥이 중앙을 가리지 않음
    const finY = this.single ? 2.9 : 2.93, finD = this.camFit();
    const fin = V(0, finY + 0.1, 1.0 + finD), finLook = V(0, finY, 1.0);
    const pos = V(), look = V();
    if (t < IGN1) { const k = easeInOut(t / IGN1); pos.lerpVectors(wide, ig, k); look.lerpVectors(V(0, 0.5, 0), V(0, 1.4, 0), k); }
    else if (t < BURST) { const k = easeInOut((t - IGN1) / (BURST - IGN1)); const a = THREE.MathUtils.lerp(Math.atan2(ig.x, ig.z), Math.atan2(ga.x, ga.z), k), d = THREE.MathUtils.lerp(Math.hypot(ig.x, ig.z), Math.hypot(ga.x, ga.z), k); pos.set(Math.sin(a) * d, THREE.MathUtils.lerp(ig.y, ga.y, k), Math.cos(a) * d); look.lerpVectors(V(0, 1.4, 0), V(0, 2.6, 0), k); }
    else if (t < EMERGE + 1.3) { const k = easeInOut((t - BURST - 0.15) / (EMERGE + 1.15 - BURST)); const kick = Math.exp(-(t - BURST) * 6) * Math.min(1, (t - BURST) * 30); pos.lerpVectors(ga, fin, k).addScaledVector(V().copy(ga).normalize(), kick * 1.4); look.lerpVectors(V(0, 2.6, 0), finLook, k); }
    else { pos.copy(fin); look.copy(finLook); pos.x += Math.sin(t * 0.35) * 0.12; pos.y += Math.sin(t * 0.27) * 0.06; }
    const s = this.shake(t); pos.x += (Math.sin(t * 37.1) * 0.6 + Math.sin(t * 61.7 + 1) * 0.4) * s; pos.y += (Math.sin(t * 43.3 + 2) * 0.6 + Math.sin(t * 71.9) * 0.4) * s;
    this.camera.position.copy(pos); this.camera.lookAt(look);
  }

  // ── t → 장면 상태(결정론적) ────────────────────────────────────────────────
  private apply(t: number) {
    const P = this.power(t), E = this.energy(t, this.tmp), uT = t;
    this.camera_(t);
    // 제단·기둥
    this.altarU.uIgnite.value = clamp01((t - IGN0) / (IGN1 - IGN0)); this.altarU.uPower.value = P; this.altarU.uTime.value = uT;
    this.altarTop.emissive.copy(E);
    for (const s of this.strips) { s.u.uReveal.value = clamp01((t - IGN0 - 0.4 - s.delay) / 1.3) * 1.05; s.u.uPower.value = P; (s.u.uColor.value as THREE.Color).copy(E); }
    // 조명
    this.coreLight.color.copy(E); this.floorLight.color.copy(E);
    const coreI = t < IGN1 ? 0 : t < BURST ? 60 * ((t - IGN1) / (BURST - IGN1)) ** 1.5 : 30 + 260 * Math.exp(-(t - BURST) * 4.5);
    this.coreLight.intensity = coreI; this.floorLight.intensity = 6 + P * 22;
    this.cardSpot.intensity = 260 * ease((t - EMERGE - 0.4) / 1.0);
    // 코어
    const gk = clamp01((t - IGN1) / (BURST - IGN1));
    let coreS = 0, coreA = 0;
    if (t >= IGN1 - 0.2 && t < BURST - 0.12) { coreS = 0.6 + gk * 2.6 + Math.sin(t * 31) * 0.12 * gk; coreA = clamp01((t - IGN1 + 0.2) / 0.4); }
    else if (t >= BURST - 0.12 && t < BURST) { const k = (t - (BURST - 0.12)) / 0.12; coreS = (3.2 * (1 - k) + 0.4 * k); coreA = 1.4; }
    else if (t >= BURST) { const k = t - BURST; coreS = 0.4 + 5 * (1 - Math.exp(-k * 9)); coreA = 1.2 * Math.exp(-k * 6); }
    for (const [s, mul, white, gain] of [[this.coreFlare, 0.7, 0.25, 1.0], [this.coreInner, 0.3, 0.8, 1.4]] as [THREE.Sprite, number, number, number][]) {
      s.scale.setScalar(Math.max(0.0001, coreS * mul)); const sm = s.material as THREE.SpriteMaterial; sm.color.copy(E).lerp(new THREE.Color(1, 1, 1), white).multiplyScalar(gain * coreA); sm.opacity = 1;
    }
    this.streak.scale.set(Math.max(0.0001, coreS * (t >= BURST ? 3.5 : 3.2)), Math.max(0.0001, coreS * 0.09), 1);
    (this.streak.material as THREE.SpriteMaterial).color.copy(E).lerp(new THREE.Color(1, 1, 1), 0.3).multiplyScalar(1.4 * coreA);
    // 빛기둥
    let bR = 0.0001, bA = 0;
    if (t >= IGN1 && t < BURST) { bR = 0.22; bA = 0.25 * gk; }
    else if (t >= BURST) { const k = t - BURST; bR = 0.7 + 0.9 * Math.exp(-k * 3); bA = 0.35 + 1.3 * Math.exp(-k * 2.4); const settle = this.single ? EMERGE + 1.2 : EMERGE + 1.6; if (t > settle) bA *= 0.35 + 0.65 * Math.exp(-(t - settle) * 1.2); }
    this.beam.m.scale.set(bR, 1, bR); this.beam.u.uAlpha.value = bA; this.beam.u.uTime.value = uT; (this.beam.u.uColor.value as THREE.Color).copy(E);
    // 충격파
    const sk = (t - BURST) / 0.95;
    if (sk > 0 && sk < 1) { const R = 0.5 + easeOut(sk) * 17; this.shock.m.scale.setScalar(R); this.shock.u.uAlpha.value = 2.0 * (1 - sk) ** 1.8; (this.shock.u.uColor.value as THREE.Color).copy(E).lerp(new THREE.Color(1, 1, 1), 0.4); this.shock.wall.scale.set(R * 0.97, 0.4 + (1 - sk) * 0.8, R * 0.97); this.shock.wallU.uAlpha.value = 0.55 * (1 - sk); this.shock.wallU.uTime.value = uT; this.shock.m.visible = this.shock.wall.visible = true; }
    else this.shock.m.visible = this.shock.wall.visible = false;
    // 수렴 불꽃 줄기(소용돌이 → 코어)
    { const { pos, col, n, geo } = this.sparks;
      for (let i = 0; i < n; i++) {
        const s0 = IGN1 - 0.2 + h1(i, 1) * (BURST - IGN1 - 0.25), life = 0.55 + h1(i, 2) * 0.45, k = (t - s0) / life, o = i * 6;
        if (k <= 0 || k >= 1) { for (let j = 0; j < 6; j++) col[o + j] = 0; continue; }
        const r0 = 1.4 + h1(i, 3) * 4.6, a0 = h1(i, 4) * TAU, spin = 2.2 + h1(i, 5) * 2.5;
        const at = (kk: number, out: Float32Array, off: number) => { const kc = clamp01(kk), rr = r0 * Math.pow(1 - kc, 1.5), aa = a0 + spin * kc; out[off] = Math.sin(aa) * rr; out[off + 1] = TOP_Y + 0.05 + (CORE.y - TOP_Y) * Math.pow(kc, 1.35); out[off + 2] = Math.cos(aa) * rr; };
        at(k, pos, o); at(k - 0.09, pos, o + 3);
        const b = 2.2 * (1 - k * 0.2) * Math.sin(Math.min(1, k * 6) * Math.PI / 2);
        col[o] = E.r * b + 0.4 * b; col[o + 1] = E.g * b + 0.4 * b; col[o + 2] = E.b * b + 0.4 * b; col[o + 3] = E.r * b * 0.15; col[o + 4] = E.g * b * 0.15; col[o + 5] = E.b * b * 0.15;
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; }
    // 점화 불똥(탄도)
    { const { pos, col, src, geo } = this.ign;
      src.forEach((s, i) => {
        const tau = t - s.t0, k = tau / s.life, o = i * 6;
        if (k <= 0 || k >= 1) { for (let j = 0; j < 6; j++) col[o + j] = 0; return; }
        const p = (tt: number, off: number) => { const T = Math.max(0, tt); pos[off] = s.x + s.vx * T; pos[off + 1] = TOP_Y + 0.02 + s.vy * T - 4.2 * T * T; pos[off + 2] = s.z + s.vz * T; };
        p(tau, o); p(tau - 0.035, o + 3);
        const b = 4 * (1 - k); const hot = this.tv2.set(1.0, 0.75, 0.45);
        col[o] = (E.r * 0.5 + hot.x) * b; col[o + 1] = (E.g * 0.5 + hot.y) * b; col[o + 2] = (E.b * 0.5 + hot.z) * b; col[o + 3] = col[o] * 0.2; col[o + 4] = col[o + 1] * 0.2; col[o + 5] = col[o + 2] * 0.2;
      });
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; }
    // 먼지(표류 + 폭발 때 바깥으로 밀림)
    { const { pos, base, n, mat, geo } = this.dust, push = t > BURST ? 3.5 * easeOut((t - BURST) / 1.6) : 0;
      for (let i = 0; i < n; i++) {
        const bx = base[i * 3], by = base[i * 3 + 1], bz = base[i * 3 + 2], d = Math.hypot(bx, bz) || 1;
        pos[i * 3] = bx + Math.sin(t * 0.21 + i) * 0.35 + (bx / d) * push; pos[i * 3 + 1] = by + Math.sin(t * 0.33 + i * 1.7) * 0.25 + t * 0.03; pos[i * 3 + 2] = bz + Math.cos(t * 0.19 + i * 0.7) * 0.35 + (bz / d) * push;
      }
      geo.attributes.position.needsUpdate = true; mat.color.copy(E).lerp(new THREE.Color(0.8, 0.8, 0.85), 0.5).multiplyScalar(0.18 + P * 0.32); }
    // 파편
    { const { im, d } = this.debris, mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = this.tv;
      d.forEach((s, i) => {
        const tau = t - BURST;
        if (tau <= 0) { im.setMatrixAt(i, mtx.makeScale(0, 0, 0)); return; }
        let x = s.x + s.vx * tau, y = TOP_Y + s.vy * tau - 4.9 * tau * tau, z = s.z + s.vz * tau; let spin = tau;
        const floorY = Math.hypot(x, z) < R_ALTAR ? TOP_Y : 0.02;
        if (y < floorY) { const tl = (s.vy + Math.sqrt(s.vy * s.vy + 4 * 4.9 * (TOP_Y - floorY))) / 9.8; const slide = Math.min(tau - tl, 0.5); x = s.x + s.vx * (tl + slide * 0.3); z = s.z + s.vz * (tl + slide * 0.3); y = floorY + s.s * 0.4; spin = tl; }
        p.set(x, y, z); q.setFromAxisAngle(s.ax, spin * s.w); sc.setScalar(s.s); im.setMatrixAt(i, mtx.compose(p, q, sc));
      });
      im.instanceMatrix.needsUpdate = true; }
    // 번개(기둥 꼭대기 → 코어, 깜빡이며 재생성)
    this.updateBolts(t, E);
    // 안개
    this.mist.forEach((m, i) => { const push = t > BURST ? 4 * easeOut((t - BURST) / 1.4) : 0, a = m.a + t * 0.04 * (i % 2 ? 1 : -1); m.s.position.set(Math.sin(a) * (m.r + push), m.y, Math.cos(a) * (m.r + push)); m.s.scale.set(m.sc, m.sc * 0.45, 1); (m.s.material as THREE.SpriteMaterial).opacity = 0.16 * (t > BURST ? Math.max(0.35, 1 - (t - BURST) * 0.6) : 1); (m.s.material as THREE.SpriteMaterial).color.copy(E).multiplyScalar(0.12 + P * 0.05).lerp(new THREE.Color(0x1c2436), 0.6); });
    // 카드
    for (const c of this.cards) this.updateCard(c, t, E);
    // 화면 효과
    const fu = this.final.uniforms;
    let flash = t >= BURST ? 0.8 * Math.max(0, 1 - (t - BURST) / 0.22) ** 2 : 0;
    let ca = 0.0018 + (t >= BURST ? 0.022 * Math.exp(-(t - BURST) * 5) : 0) + (t > TEASE && t < BURST ? 0.004 * (t - TEASE) : 0);
    let expo = 1 + (t >= BURST ? 0.35 * Math.exp(-(t - BURST) * 5) : 0);
    const fc = fu.uFlashColor.value as THREE.Color; fc.setRGB(1, 1, 1).lerp(E, 0.25);
    for (const f of this.plan.flips) {
      const r = GRADE[f.grade].rank; if (r < 2) continue;
      const m = f.t + f.dur * 0.5, k = t - m; if (k < 0) continue;
      const fl = (r === 3 ? 0.42 : 0.28) * Math.exp(-k * 11); if (fl > flash) { flash = fl; fc.set(GRADE[f.grade].css).lerp(new THREE.Color(1, 1, 1), 0.55); }
      ca += (r === 3 ? 0.012 : 0.007) * Math.exp(-k * 7); expo += 0.18 * Math.exp(-k * 7);
    }
    fu.uFlash.value = flash; fu.uCA.value = ca; fu.uTime.value = uT; this.renderer.toneMappingExposure = expo;
    // 블룸: 평소 0.7, 폭발 직후 잠깐 강하게, 카드 공개 구간은 낮춰 카드 그림이 번지지 않게
    this.bloom.strength = t > EMERGE + 1.2 ? 0.5 : 0.7 + (t >= BURST ? 0.4 * Math.exp(-(t - BURST) * 4) : 0);
  }

  private updateBolts(t: number, E: THREE.Color) {
    const { pos, geo, mat } = this.bolt; pos.fill(0);
    const on = t > IGN1 + 0.25 && t < BURST;
    if (on) {
      const camDir = this.tv.copy(this.camera.position);
      let w = 0; const seed = Math.floor(t * 24);
      const ribbon = (pts: THREE.Vector3[], width: number) => {
        for (let k = 0; k < pts.length - 1; k++) {
          const a = pts[k], b = pts[k + 1], dir = this.tv2.subVectors(b, a).normalize(), view = new THREE.Vector3().subVectors(camDir, a).normalize(), side = new THREE.Vector3().crossVectors(dir, view).normalize().multiplyScalar(width * (1 - k / pts.length * 0.6));
          const q = [a.x - side.x, a.y - side.y, a.z - side.z, a.x + side.x, a.y + side.y, a.z + side.z, b.x + side.x, b.y + side.y, b.z + side.z, a.x - side.x, a.y - side.y, a.z - side.z, b.x + side.x, b.y + side.y, b.z + side.z, b.x - side.x, b.y - side.y, b.z - side.z];
          for (let j = 0; j < 18; j++) pos[w++] = q[j];
        }
      };
      const jag = (from: THREE.Vector3, to: THREE.Vector3, n: number, amp: number, sd: number) => {
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k < n; k++) { const f = k / (n - 1), p = new THREE.Vector3().lerpVectors(from, to, f); const env = Math.sin(f * Math.PI) * amp; p.x += (h1(sd, k * 3) - 0.5) * env; p.y += (h1(sd, k * 3 + 1) - 0.5) * env; p.z += (h1(sd, k * 3 + 2) - 0.5) * env; pts.push(p); }
        return pts;
      };
      const intensity = ((t - IGN1 - 0.25) / (BURST - IGN1 - 0.25));
      this.strips.forEach((s, i) => {
        if (h1(seed + i * 13, 7) > 0.2 + intensity * 0.35) return; // 간헐적으로 번쩍(한 번에 2~3줄기)
        const main = jag(s.top, CORE, 22, 0.95, seed * 31 + i);
        ribbon(main, 0.03 + intensity * 0.02);
        if (h1(seed, i) > 0.4) { const from = main[6 + Math.floor(h1(seed, i + 5) * 8)], to = from.clone().add(V((h1(seed, i + 9) - 0.5) * 3, -1 - h1(seed, i + 2) * 2, (h1(seed, i + 3) - 0.5) * 3)); ribbon(jag(from, to, 8, 0.45, seed * 17 + i), 0.014); }
      });
      mat.color.copy(E).lerp(new THREE.Color(1, 1, 1), 0.55).multiplyScalar(1.4 + intensity * 1.0);
    }
    geo.attributes.position.needsUpdate = true; geo.setDrawRange(0, pos.length / 3);
  }

  private cardPath(c: CardObj, t: number, out: { p: THREE.Vector3; ry: number; rz: number; s: number; dis: number }) {
    if (this.single) {
      const k = (t - EMERGE) / 1.15, e = easeOut(k);
      out.p.set(0, THREE.MathUtils.lerp(0.7, c.target.y, e), THREE.MathUtils.lerp(0, c.target.z, e));
      out.ry = Math.PI + (1 - e) * 4 * Math.PI; out.rz = 0; out.s = c.scale * (0.55 + 0.45 * e); out.dis = clamp01((t - EMERGE) / 0.75);
      if (k >= 1) out.p.y += Math.sin((t - EMERGE) * 1.7) * 0.035;
      return;
    }
    const st = EMERGE + c.order * 0.075, k = (t - st) / 1.1, e = easeOut(k), a = (c.order / 10) * TAU + 0.4;
    const P0 = CORE, P1 = V(Math.sin(a) * 3.6, CORE.y + Math.cos(a) * 1.7, Math.cos(a) * 1.4 + 0.6), P2 = V(c.target.x * 1.25, c.target.y + 0.4, c.target.z + 1.6), P3 = c.target;
    const u = e, iu = 1 - u;
    out.p.set(0, 0, 0).addScaledVector(P0, iu * iu * iu).addScaledVector(P1, 3 * iu * iu * u).addScaledVector(P2, 3 * iu * u * u).addScaledVector(P3, u * u * u);
    out.ry = Math.PI + (1 - e) * 3 * Math.PI; out.rz = (1 - e) * (c.order % 2 ? 0.9 : -0.9); out.s = c.scale * (0.2 + 0.8 * e); out.dis = clamp01(k / 0.45);
    if (k >= 1) out.p.y += Math.sin((t - st) * 1.5 + c.order) * 0.02;
  }

  private updateCard(c: CardObj, t: number, E: THREE.Color) {
    const st = this.single ? EMERGE : EMERGE + c.order * 0.075;
    if (t < st) { c.g.visible = false; if (c.trail) c.trail.visible = false; return; }
    c.g.visible = true;
    const o = { p: new THREE.Vector3(), ry: 0, rz: 0, s: 1, dis: 0 };
    this.cardPath(c, t, o);
    const hi = c.rank >= 2, f = c.flip, fk = (t - f.t) / f.dur;
    // 서스펜스(고등급): 떨림 + 뒷면 달아오름 + 광선 예열
    const pre = hi ? clamp01((t - (f.t - 0.75)) / 0.75) * (fk < 0 ? 1 : 0) : 0;
    if (pre > 0) { const a = 0.025 * pre; o.p.x += Math.sin(t * 53) * a; o.p.y += Math.sin(t * 47 + 1) * a; o.rz += Math.sin(t * 41) * a * 1.5; }
    // 뒤집기(π → 2π)
    let ry = o.ry;
    if (fk > 0) ry = Math.PI + easeInOut(fk) * Math.PI;
    const pop = fk > 0 && fk < 1.6 ? Math.sin(Math.min(1, fk / 1.6) * Math.PI) * (hi ? 0.1 : 0.05) : 0;
    c.g.position.copy(o.p); c.g.rotation.set(0, ry, o.rz); c.g.scale.setScalar(o.s * (1 + pop));
    // 광선·후광은 카메라 기준 항상 카드 '뒤'(카드가 뒷면을 보일 땐 로컬 z 부호가 반대)
    const behind = Math.cos(ry) >= 0 ? -1 : 1; c.rays.position.z = 0.08 * behind; c.halo.position.z = 0.1 * behind; c.flash.position.z = -0.2 * behind;
    c.uDis.value = o.dis; (c.uDisColor.value as THREE.Color).copy(E).multiplyScalar(1.6).lerp(new THREE.Color(1.6, 1.6, 1.6), 0.4);
    // 공개 후: 앞면 보석 발광 · 금속 테두리 등급색 · 후광 · 광선
    const revealed = clamp01((fk - 0.5) / 0.3);
    c.front.emissiveIntensity = revealed * (0.9 + (hi ? 0.6 + Math.sin(t * 3) * 0.25 : 0));
    c.edge.color.set(0x5c616c).lerp(this.tmp2.set(GRADE[c.grade].metalMid), revealed);
    c.back.emissive.copy(E).lerp(c.color, pre); c.back.emissiveIntensity = 0.35 + pre * 2.6 + (fk > 0 ? 0 : Math.sin(t * 2 + c.order) * 0.08);
    const raysA = hi ? Math.max(pre * 0.5, revealed * (0.6 + Math.sin(t * 1.3) * 0.08)) : revealed * (c.rank === 1 ? 0.35 : 0.15) * Math.exp(-Math.max(0, fk - 1) * 0.8);
    c.raysU.uAlpha.value = raysA; c.raysU.uTime.value = t + c.order;
    (c.halo.material as THREE.SpriteMaterial).opacity = revealed * (hi ? 0.45 : 0.2);
    const fl = fk > 0.45 ? Math.exp(-(fk - 0.45) * f.dur * (hi ? 7 : 10)) : 0;
    (c.flash.material as THREE.SpriteMaterial).opacity = fl * 0.6; c.flash.scale.setScalar(0.5 + (1 - fl) * (hi ? 4 : 2.5));
    // 비행 꼬리
    if (c.trail) {
      const flying = t - st < 1.15; c.trail.visible = flying;
      if (flying) {
        const pos = c.trail.geometry.attributes.position.array as Float32Array, pts: THREE.Vector3[] = [], tmp = { p: new THREE.Vector3(), ry: 0, rz: 0, s: 1, dis: 0 };
        for (let k = 0; k < 16; k++) { this.cardPath(c, Math.max(st, t - k * 0.028), tmp); pts.push(tmp.p.clone()); }
        let w = 0; const cam = this.camera.position;
        for (let k = 0; k < 15; k++) {
          const a = pts[k], b = pts[k + 1], dir = new THREE.Vector3().subVectors(b, a); if (dir.lengthSq() < 1e-8) dir.set(0, 1, 0); dir.normalize();
          const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3().subVectors(cam, a).normalize()).normalize(), wa = 0.065 * (1 - k / 15), wb = 0.065 * (1 - (k + 1) / 15);
          const q = [a.x - side.x * wa, a.y - side.y * wa, a.z - side.z * wa, a.x + side.x * wa, a.y + side.y * wa, a.z + side.z * wa, b.x + side.x * wb, b.y + side.y * wb, b.z + side.z * wb, a.x - side.x * wa, a.y - side.y * wa, a.z - side.z * wa, b.x + side.x * wb, b.y + side.y * wb, b.z + side.z * wb, b.x - side.x * wb, b.y - side.y * wb, b.z - side.z * wb];
          for (let j = 0; j < 18; j++) pos[w++] = q[j];
        }
        c.trail.geometry.attributes.position.needsUpdate = true;
        (c.trail.material as THREE.MeshBasicMaterial).color.copy(E).lerp(new THREE.Color(1, 1, 1), 0.5).multiplyScalar(0.9 * (1 - clamp01((t - st) / 1.15)));
      }
    }
  }
  private tmp2 = new THREE.Color();

  // ── 루프/제어 ────────────────────────────────────────────────────────────────
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    // rAF 시각이 생성 시점(performance.now)보다 이를 수 있음(셰이더 선컴파일로 생성이 길어질 때) → 음수 dt 차단
    const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000)); this.last = Math.max(this.last, now);
    if (!this.frozen) this.t += dt;
    const tt = Math.min(this.t, this.plan.end + 600);
    this.apply(tt);
    this.composer.render();
    if (!this.doneFired && this.t >= this.plan.end) { this.doneFired = true; this.cb.onDone?.(); }
  };
  get time() { return this.t; }
  /** 건너뛰기 — 모든 카드가 공개된 마지막 상태로 */
  skip() { this.t = Math.max(this.t, this.plan.end); this.frozen = false; this.apply(this.t); this.composer.render(); if (!this.doneFired) { this.doneFired = true; this.cb.onDone?.(); } }
  /** 디버그/검증: 특정 시점으로 이동(freeze=true면 정지) */
  seek(t: number, freeze = true) { this.t = t; this.frozen = freeze; this.apply(t); this.composer.render(); }
  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h); this.composer.setSize(w, h); this.bloom.setSize(w, h);
    (this.final.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.ro.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mt of mats) { for (const v of Object.values(mt)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose(); mt.dispose(); }
    });
    this.scene.environment?.dispose();
    this.composer.dispose(); this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
