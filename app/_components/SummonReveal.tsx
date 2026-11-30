"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { t } from "@/lib/i18n";

// 뽑기 초고퀄 소환 연출 — Three.js(WebGL) 풀 3D.
//  셰이더 소용돌이 포털 + 입체 마법진 + GPU 파티클 화염/방사 스파크 + 코어 라이트 플레어 +
//  카메라 펀치/쉐이크 + UnrealBloom. 3D 카드(룬 뒷면→플립 공개). 배경(던전)은 비쳐 보이게.
//  타임라인: 0~1.15s 빌드업 → 임팩트(섬광·폭발·펀치) → 카드 상승·플립(스태거) → 완료.

const RUNES = ["ᚠ", "ᚱ", "ᚹ", "ᛉ", "ᛊ", "ᛏ", "ᛗ", "ᛖ", "ᛜ", "ᚦ"];
const REVEAL = 1.15, PER = 0.14;
type Char = { img: string; name: string; grade: string };
export type SummonResult = { id: string; isNew: boolean };

const GC: Record<string, { b: string; p1: string; p2: string; lab: string; name: string }> = {
  common:    { b: "#aab4c6", p1: "#cdd6e2", p2: "#49566b", lab: "#d7dee8", name: "일반" },
  epic:      { b: "#b49bff", p1: "#c4a6ff", p2: "#5b21b6", lab: "#d8c9ff", name: "에픽" },
  legendary: { b: "#ffcf5a", p1: "#ffe07a", p2: "#b45309", lab: "#ffe9a8", name: "레전드" },
  mythic:    { b: "#ff8a94", p1: "#ff9a9a", p2: "#b91c1c", lab: "#ffc4ca", name: "신화" },
};
const gc = (g: string) => GC[g] ?? GC.common;
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

// ── 캔버스 텍스처 ─────────────────────────────────────────────────────────────
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function tex(size: number, draw: (c: CanvasRenderingContext2D, s: number) => void) {
  const cv = document.createElement("canvas"); cv.width = cv.height = size; const c = cv.getContext("2d")!; draw(c, size);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// 앞면: 등급 테두리 + 엠블럼 카드 이미지(이름 명판 포함) + 하단 등급·NEW 표시. 이미지 로드 후 다시 그림.
const emblemCache = new Map<string, HTMLImageElement>();
function frontTex(char: Char, isNew: boolean) {
  const cv = document.createElement("canvas"); cv.width = 320; cv.height = 448; const ctx = cv.getContext("2d")!; const w = 320, h = 448; const C = gc(char.grade);
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
  const draw = (img?: HTMLImageElement) => {
    ctx.clearRect(0, 0, w, h);
    const bg = ctx.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, "#1c2434"); bg.addColorStop(1, "#0c121e"); ctx.fillStyle = bg; roundRect(ctx, 8, 8, w - 16, h - 16, 26); ctx.fill();
    ctx.lineWidth = 10; ctx.strokeStyle = C.b; ctx.shadowColor = C.b; ctx.shadowBlur = 26; roundRect(ctx, 14, 14, w - 28, h - 28, 22); ctx.stroke(); ctx.shadowBlur = 0;
    const cx = w / 2;
    if (img) { const ew = 236, eh = ew * 260 / 168; ctx.drawImage(img, cx - ew / 2, 24, ew, eh); }
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    // 번역된 글자가 길면(영어 등) 칸 너비에 맞게 글꼴을 줄인다
    const fitFont = (txt: string, px: number, maxW: number) => { ctx.font = `bold ${px}px sans-serif`; const tw = ctx.measureText(txt).width; if (tw > maxW) ctx.font = `bold ${Math.floor((px * maxW) / tw)}px sans-serif`; };
    const gradeName = t(C.name);
    fitFont(gradeName, 30, 118); ctx.fillStyle = C.lab; ctx.fillText(gradeName, cx - 58, 414);
    if (isNew) { ctx.fillStyle = "#22c55e"; roundRect(ctx, cx + 4, 394, 104, 40, 10); ctx.fill(); ctx.fillStyle = "#06240f"; ctx.font = "bold 28px sans-serif"; ctx.fillText("NEW!", cx + 56, 415); }
    else { const copy = t("+1 사본"); ctx.fillStyle = "#94a3b8"; fitFont(copy, 28, 112); ctx.fillText(copy, cx + 56, 414); }
    tx.needsUpdate = true;
  };
  const cached = emblemCache.get(char.img);
  if (cached?.complete) draw(cached);
  else {
    draw();
    const img = cached ?? new Image(); emblemCache.set(char.img, img);
    img.addEventListener("load", () => draw(img), { once: true });
    if (!cached) img.src = char.img;
  }
  return tx;
}
function backTex(rune: string) {
  const cv = document.createElement("canvas"); cv.width = 320; cv.height = 448; const ctx = cv.getContext("2d")!; const w = 320, h = 448;
  const bg = ctx.createLinearGradient(0, 0, w, h); bg.addColorStop(0, "#16233f"); bg.addColorStop(1, "#0a1120"); ctx.fillStyle = bg; roundRect(ctx, 8, 8, w - 16, h - 16, 26); ctx.fill();
  ctx.lineWidth = 9; ctx.strokeStyle = "#5aa0ff"; ctx.shadowColor = "#4a90ff"; ctx.shadowBlur = 24; roundRect(ctx, 14, 14, w - 28, h - 28, 22); ctx.stroke();
  ctx.lineWidth = 3; ctx.strokeStyle = "rgba(120,180,255,0.4)"; roundRect(ctx, 34, 34, w - 68, h - 68, 16); ctx.stroke(); ctx.shadowBlur = 0;
  ctx.font = "220px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#bfe0ff"; ctx.shadowColor = "#6ab0ff"; ctx.shadowBlur = 40; ctx.fillText(rune, w / 2, h / 2 + 10); ctx.shadowBlur = 0;
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function circleTex() {
  return tex(512, (ctx, S) => {
    const cx = S / 2; ctx.translate(cx, cx);
    const gold = ctx.createLinearGradient(0, -220, 0, 220); gold.addColorStop(0, "#ffe9a8"); gold.addColorStop(1, "#b07a22");
    ctx.strokeStyle = gold; ctx.shadowColor = "#ffcf6a"; ctx.shadowBlur = 16;
    ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, 236, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(0, 0, 214, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 5; for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 218, Math.sin(a) * 218); ctx.lineTo(Math.cos(a) * 232, Math.sin(a) * 232); ctx.stroke(); }
    ctx.lineWidth = 12; for (let r = 0; r < 3; r++) { ctx.save(); ctx.rotate((r * Math.PI * 2) / 3); ctx.beginPath(); ctx.ellipse(0, 0, 160, 78, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
  });
}
function sparkTex() {
  return tex(64, (ctx, S) => { const c = S / 2; const g = ctx.createRadialGradient(c, c, 0, c, c, c); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.3, "rgba(255,230,150,0.9)"); g.addColorStop(1, "rgba(255,120,30,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, S, S); });
}
function flareTex() {
  return tex(256, (ctx, S) => {
    const c = S / 2; ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(c, c, 0, c, c, 40); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,240,200,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, 40, 0, Math.PI * 2); ctx.fill();
    // 십자 광선
    const streak = (w: number, h: number) => { const lg = ctx.createLinearGradient(c - w, c, c + w, c); lg.addColorStop(0, "rgba(255,230,180,0)"); lg.addColorStop(0.5, "rgba(255,245,210,0.95)"); lg.addColorStop(1, "rgba(255,230,180,0)"); ctx.fillStyle = lg; ctx.fillRect(c - w, c - h, w * 2, h * 2); };
    streak(c, 3); ctx.save(); ctx.translate(c, c); ctx.rotate(Math.PI / 2); ctx.translate(-c, -c); streak(c, 3); ctx.restore();
  });
}

const PORTAL_FRAG = `
  varying vec2 vUv; uniform float uTime; uniform float uOpacity;
  void main(){
    vec2 p = vUv - 0.5; float r = length(p); float a = atan(p.y, p.x);
    float sw = a*3.0 + uTime*1.6 - r*11.0;
    float v = 0.5 + 0.5*sin(sw);
    v *= smoothstep(0.5, 0.12, r);
    float donut = smoothstep(0.08, 0.2, r);
    v *= donut;
    float hue = 0.5 + 0.5*sin(sw*0.5 + uTime);
    vec3 col = mix(vec3(0.55,0.25,1.0), vec3(0.25,0.6,1.0), hue);
    gl_FragColor = vec4(col * v * 2.4, v * uOpacity);
  }`;
const PORTAL_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

function chime(strong: boolean) {
  if (typeof window === "undefined") return;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; const ac = new AC();
    (strong ? [523, 784, 1046, 1568, 2093] : [1046, 1568, 2093]).forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = "sine"; o.frequency.value = f; const t = ac.currentTime + i * 0.05; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.72); });
    if (strong) { const o = ac.createOscillator(), g = ac.createGain(); o.type = "sine"; o.frequency.setValueAtTime(150, ac.currentTime); o.frequency.exponentialRampToValueAtTime(42, ac.currentTime + 0.5); g.gain.setValueAtTime(0.0001, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.6); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.62); }
    setTimeout(() => ac.close().catch(() => {}), 1800);
  } catch { /* ignore */ }
}

export default function SummonReveal({ results, getChar, milestonesHit, onClose, startAt = 0 }:
  { results: SummonResult[]; getChar: (id: string) => Char; milestonesHit: number[]; onClose: () => void; startAt?: number }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState(0);
  const single = results.length === 1;
  const topGrade = results.some((r) => getChar(r.id).grade === "mythic") ? "mythic"
    : results.some((r) => getChar(r.id).grade === "legendary") ? "legendary" : "normal";

  useEffect(() => {
    const t1 = window.setTimeout(() => { setPhase(1); chime(topGrade !== "normal"); }, REVEAL * 1000);
    const t2 = window.setTimeout(() => setPhase(2), (REVEAL + results.length * PER + 0.9) * 1000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [results.length, topGrade]);

  useEffect(() => {
    const mount = mountRef.current; if (!mount) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const W = () => mount.clientWidth, H = () => mount.clientHeight;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W(), H()); renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
    mount.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(46, W() / H(), 0.1, 100); cam.position.set(0, 0, 6.2);

    const spark = sparkTex(), flare = flareTex();
    // 배경 보라 글로우
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial({ map: spark, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.22, color: new THREE.Color(0x7a4bff) }));
    glow.position.z = -3; scene.add(glow);
    // 셰이더 소용돌이 포털
    const portalMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 } }, vertexShader: PORTAL_VERT, fragmentShader: PORTAL_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const portal = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 6.6), portalMat); portal.position.z = -2.2; scene.add(portal);
    // 마법진
    const circle = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: circleTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    circle.position.z = -1.5; scene.add(circle);
    // 코어 플레어(임팩트 십자광)
    const flareMesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ map: flare, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
    flareMesh.position.z = -1.2; scene.add(flareMesh);
    // 임팩트 섬광
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: spark, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
    flash.position.z = 1.6; scene.add(flash);

    // 화염 파티클(상승)
    const FN = 1000;
    const fGeo = new THREE.BufferGeometry();
    const fPos = new Float32Array(FN * 3), fCol = new Float32Array(FN * 3);
    const fv = new Float32Array(FN * 3), flife = new Float32Array(FN), fmax = new Float32Array(FN), fhue = new Float32Array(FN);
    const resetF = (i: number, boom: boolean) => {
      fPos[i * 3] = (Math.random() - 0.5) * 3.6; fPos[i * 3 + 1] = -2.7 + Math.random() * 0.3; fPos[i * 3 + 2] = (Math.random() - 0.5) * 1.0;
      fv[i * 3] = (Math.random() - 0.5) * 1.4; fv[i * 3 + 1] = (boom ? 4.6 : 2.9) + Math.random() * 2.6; fv[i * 3 + 2] = (Math.random() - 0.5) * 1.1;
      flife[i] = 0; fmax[i] = 0.5 + Math.random() * 1.0; fhue[i] = 0.04 + Math.random() * 0.08;
      const c = new THREE.Color().setHSL(fhue[i], 1, 0.6); fCol[i * 3] = c.r; fCol[i * 3 + 1] = c.g; fCol[i * 3 + 2] = c.b;
    };
    for (let i = 0; i < FN; i++) { resetF(i, false); flife[i] = Math.random() * fmax[i]; }
    fGeo.setAttribute("position", new THREE.BufferAttribute(fPos, 3)); fGeo.setAttribute("color", new THREE.BufferAttribute(fCol, 3));
    const fire = new THREE.Points(fGeo, new THREE.PointsMaterial({ map: spark, size: 0.5, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true, sizeAttenuation: true }));
    scene.add(fire);

    // 방사형 스파크(임팩트 1회)
    const SN = 500; const sGeo = new THREE.BufferGeometry();
    const sPos = new Float32Array(SN * 3), sv = new Float32Array(SN * 3), slife = new Float32Array(SN), smax = new Float32Array(SN), sCol = new Float32Array(SN * 3);
    for (let i = 0; i < SN; i++) { slife[i] = 999; smax[i] = 1; }
    sGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3)); sGeo.setAttribute("color", new THREE.BufferAttribute(sCol, 3));
    const sparks = new THREE.Points(sGeo, new THREE.PointsMaterial({ map: spark, size: 0.34, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true, sizeAttenuation: true }));
    scene.add(sparks);
    const burstSparks = () => { for (let i = 0; i < SN; i++) { sPos[i * 3] = 0; sPos[i * 3 + 1] = -0.3; sPos[i * 3 + 2] = 0; const a = Math.random() * Math.PI * 2, sp = 5 + Math.random() * 9, up = 1 + Math.random() * 6; sv[i * 3] = Math.cos(a) * sp; sv[i * 3 + 1] = up; sv[i * 3 + 2] = Math.sin(a) * sp * 0.5; slife[i] = 0; smax[i] = 0.5 + Math.random() * 0.7; const c = new THREE.Color().setHSL(0.09 + Math.random() * 0.04, 1, 0.65); sCol[i * 3] = c.r; sCol[i * 3 + 1] = c.g; sCol[i * 3 + 2] = c.b; } };

    // 카드
    const cols = single ? 1 : Math.min(5, results.length);
    const rows = Math.ceil(results.length / cols);
    const cw = single ? 2.0 : 0.96, ch = single ? 2.8 : 1.34, gx = 0.18, gy = 0.26;
    const totalW = cols * cw + (cols - 1) * gx, totalH = rows * ch + (rows - 1) * gy;
    const cards: { mesh: THREE.Mesh; ty: number; }[] = [];
    results.forEach((r, i) => {
      const ch2 = getChar(r.id);
      const back = new THREE.MeshBasicMaterial({ map: backTex(RUNES[i % RUNES.length]), transparent: true });
      const front = new THREE.MeshBasicMaterial({ map: frontTex(ch2, r.isNew), transparent: true });
      const side = new THREE.MeshBasicMaterial({ color: 0x0a0f1a });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, 0.04), [side, side, side, side, front, back]);
      const col = i % cols, row = Math.floor(i / cols);
      const tx = -totalW / 2 + cw / 2 + col * (cw + gx);
      const ty = totalH / 2 - ch / 2 - row * (ch + gy) - 0.1;
      mesh.position.set(tx, ty - 3, 0); mesh.rotation.y = Math.PI; mesh.scale.setScalar(0.01); mesh.visible = false;
      scene.add(mesh); cards.push({ mesh, ty });
    });

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, cam));
    const bloom = new UnrealBloomPass(new THREE.Vector2(W(), H()), 0.45, 0.6, 0.62);
    composer.addPass(bloom); composer.addPass(new OutputPass()); composer.setSize(W(), H());

    const resize = () => { const w = W(), h = H(); renderer.setSize(w, h); composer.setSize(w, h); bloom.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
    const ro = new ResizeObserver(resize); ro.observe(mount);

    const clock = new THREE.Clock(); let t = startAt, raf = 0, boomed = startAt >= REVEAL;
    if (boomed) burstSparks();
    const loop = () => {
      const dt = Math.min(0.05, clock.getDelta()); t += dt;
      portalMat.uniforms.uTime.value = t;
      portalMat.uniforms.uOpacity.value = t < REVEAL ? ease(t / 1.0) : Math.max(0.12, 1 - (t - REVEAL) * 1.1);
      (glow.material as THREE.MeshBasicMaterial).opacity = (t < REVEAL ? 0.22 : Math.max(0.08, 0.22 - (t - REVEAL) * 0.2));
      circle.rotation.z += dt * 0.5;
      const cin = ease(t / 1.1);
      circle.scale.setScalar(t < REVEAL ? 0.2 + cin * 0.8 : 1 + (t - REVEAL) * 0.9);
      (circle.material as THREE.Material).opacity = t < REVEAL ? cin : Math.max(0, 1 - (t - REVEAL) * 1.7);
      // 임팩트
      if (t >= REVEAL && !boomed) { boomed = true; for (let i = 0; i < FN; i++) resetF(i, true); burstSparks(); }
      const fl = flash.material as THREE.MeshBasicMaterial; fl.opacity = t >= REVEAL && t < REVEAL + 0.4 ? (1 - (t - REVEAL) / 0.4) * 0.6 : 0; flash.scale.setScalar(1 + (t - REVEAL) * 7);
      const flm = flareMesh.material as THREE.MeshBasicMaterial; const ftp = t - REVEAL; flm.opacity = ftp > -0.1 && ftp < 1.2 ? Math.max(0, 1 - Math.abs(ftp - 0.15) / 0.8) * 0.55 : 0; flareMesh.scale.setScalar(1.2 + Math.max(0, ftp) * 1.5); flareMesh.rotation.z = t * 0.3;
      // 카메라 펀치/쉐이크 + 완만한 푸시
      let camZ = t < REVEAL ? 6.2 - cin * 0.25 : 5.55 + Math.min(1, (t - REVEAL) / 0.9) * 0.5;
      const shk = t >= REVEAL && t < REVEAL + 0.4 ? (1 - (t - REVEAL) / 0.4) * 0.13 : 0;
      cam.position.set((Math.random() - 0.5) * shk, (Math.random() - 0.5) * shk, camZ); cam.lookAt(0, -0.05, 0);
      // 화염
      const intens = t < 0.3 ? t / 0.3 : (t >= REVEAL && t < REVEAL + 0.7 ? 1.5 : (t > 4.2 ? Math.max(0, 1 - (t - 4.2) / 1.5) : 0.85));
      for (let i = 0; i < FN; i++) {
        flife[i] += dt;
        if (flife[i] >= fmax[i]) { if (Math.random() < intens) resetF(i, false); else { fCol[i * 3] = fCol[i * 3 + 1] = fCol[i * 3 + 2] = 0; continue; } }
        fPos[i * 3] += fv[i * 3] * dt; fPos[i * 3 + 1] += fv[i * 3 + 1] * dt; fPos[i * 3 + 2] += fv[i * 3 + 2] * dt; fv[i * 3 + 1] -= 3.6 * dt;
        const tt = flife[i] / fmax[i], f = 1 - tt; const c = new THREE.Color().setHSL(fhue[i], 1, 0.35 + 0.3 * f);
        fCol[i * 3] = c.r * (0.4 + f); fCol[i * 3 + 1] = c.g * (0.4 + f); fCol[i * 3 + 2] = c.b * (0.4 + f);
      }
      fGeo.attributes.position.needsUpdate = true; fGeo.attributes.color.needsUpdate = true;
      // 방사 스파크
      for (let i = 0; i < SN; i++) {
        if (slife[i] > smax[i]) { sCol[i * 3] = sCol[i * 3 + 1] = sCol[i * 3 + 2] = 0; continue; }
        slife[i] += dt; sPos[i * 3] += sv[i * 3] * dt; sPos[i * 3 + 1] += sv[i * 3 + 1] * dt; sPos[i * 3 + 2] += sv[i * 3 + 2] * dt; sv[i * 3 + 1] -= 7 * dt; sv[i * 3] *= 0.97; sv[i * 3 + 2] *= 0.97;
        const f = Math.max(0, 1 - slife[i] / smax[i]); const base = new THREE.Color().setHSL(0.1, 1, 0.65);
        sCol[i * 3] = base.r * f; sCol[i * 3 + 1] = base.g * 0.8 * f; sCol[i * 3 + 2] = base.b * 0.4 * f;
      }
      sGeo.attributes.position.needsUpdate = true; sGeo.attributes.color.needsUpdate = true;
      // 카드
      for (let i = 0; i < cards.length; i++) {
        const cd = cards[i]; const tc = t - (REVEAL + i * PER);
        if (tc < 0) { cd.mesh.visible = false; continue; }
        cd.mesh.visible = true; const rise = ease(tc / 0.5), flip = ease((tc - 0.3) / 0.6);
        cd.mesh.position.y = (cd.ty - 3) + 3 * rise; cd.mesh.scale.setScalar(0.3 + 0.7 * rise);
        cd.mesh.rotation.y = Math.PI * (1 - flip); cd.mesh.position.z = Math.sin(flip * Math.PI) * 0.45;
      }
      composer.render(); raf = requestAnimationFrame(loop);
    };
    if (!reduce) raf = requestAnimationFrame(loop); else composer.render();

    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); const mat = m.material; if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else if (mat) (mat as THREE.Material).dispose(); });
      composer.dispose(); renderer.dispose(); if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 z-[70] flex select-none items-center justify-center" style={{ background: "radial-gradient(circle at 50% 46%, rgba(6,6,14,0.32), rgba(0,0,0,0.82) 85%)", backdropFilter: "blur(2px)" }}
      onClick={phase >= 2 ? onClose : undefined}>
      <div ref={mountRef} className="absolute inset-0" />
      {phase === 0 && (
        <div className="pointer-events-none absolute left-1/2 top-[11%] -translate-x-1/2 font-black text-amber-100" style={{ fontSize: "min(4vh,2.4vw)", textShadow: "0 0 18px rgba(255,190,80,0.9)" }}>{t("차원의 문이 열린다…")}</div>
      )}
      {phase >= 2 && (
        <div className="absolute left-1/2 bottom-[6%] flex -translate-x-1/2 flex-col items-center gap-3">
          {milestonesHit.length > 0 && (
            <div className="rounded-full bg-fuchsia-600/35 px-5 py-2 text-base font-black text-fuchsia-100 ring-1 ring-fuchsia-400/60 backdrop-blur-sm">{t("⭐ 지정 선택권 +{n}", { n: milestonesHit.length })}</div>
          )}
          <button onClick={onClose} className="rounded-xl border-2 border-amber-200/60 bg-gradient-to-b from-amber-400 to-orange-700 px-10 py-3 text-xl font-black text-white shadow-[0_4px_0_rgba(0,0,0,0.5),0_0_24px_rgba(255,170,60,0.6)] transition-all hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0.5">{t("확인")}</button>
        </div>
      )}
    </div>
  );
}
