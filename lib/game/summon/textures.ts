import * as THREE from "three";
import { t } from "@/lib/i18n";

// ─────────────────────────────────────────────────────────────────────────────
// 소환 시네마틱 — 절차적 텍스처(캔버스 생성, 다운로드 없음)
//  · 제단 상판: 방사형 현무암 판석(알베도/노멀) + 새겨진 소환진(홈) + 발광 마스크(점화용)
//  · 석재 타일(제단 측면·오벨리스크): 블록 쌓기 알베도/노멀
//  · 오벨리스크 룬 띠(발광 마스크)
//  · 카드 앞면(금속 테두리·문장·이름판·등급 보석) / 뒷면(양각 문양 + 발광)
// 모든 형태는 각진 컷(챔퍼) — 둥근 모서리 없음.
// ─────────────────────────────────────────────────────────────────────────────

export type Grade = "common" | "epic" | "legendary" | "mythic";
export const GRADE: Record<Grade, { name: string; css: string; rank: number; metalHi: string; metalMid: string; metalLo: string }> = {
  common:    { name: "일반",   css: "#a9c6ff", rank: 0, metalHi: "#e8eef6", metalMid: "#8e99a8", metalLo: "#3a414c" },
  epic:      { name: "에픽",   css: "#b884ff", rank: 1, metalHi: "#f0e4ff", metalMid: "#8e6cc6", metalLo: "#33224f" },
  legendary: { name: "레전드", css: "#ffb53d", rank: 2, metalHi: "#fff0bf", metalMid: "#c08a2c", metalLo: "#5a3a0c" },
  mythic:    { name: "신화",   css: "#ff3352", rank: 3, metalHi: "#ffc3b0", metalMid: "#9a1a2a", metalLo: "#2a0508" },
};
export const toGrade = (g: string): Grade => (g in GRADE ? (g as Grade) : "common");

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const TAU = Math.PI * 2;
const FONT = "'Pretendard','Noto Sans KR','Malgun Gothic','Apple SD Gothic Neo',sans-serif";

function canvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")!];
}
function tex(c: HTMLCanvasElement, srgb: boolean, aniso = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.needsUpdate = true; return t;
}
/** 높이 캔버스 → 탄젠트 노멀맵(Sobel). wrap=true면 타일 경계를 감아 샘플 */
function normalFrom(h: HTMLCanvasElement, strength: number, wrap: boolean): HTMLCanvasElement {
  const W = h.width, H = h.height, src = h.getContext("2d")!.getImageData(0, 0, W, H).data;
  const [c, x] = canvas(W, H), img = x.createImageData(W, H), o = img.data;
  const at = (px: number, py: number) => {
    if (wrap) { px = (px + W) % W; py = (py + H) % H; } else { px = Math.max(0, Math.min(W - 1, px)); py = Math.max(0, Math.min(H - 1, py)); }
    return src[(py * W + px) * 4] / 255;
  };
  for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
    const dx = (at(xx + 1, y) - at(xx - 1, y)) * strength, dy = (at(xx, y + 1) - at(xx, y - 1)) * strength;
    const il = 1 / Math.hypot(dx, dy, 1), i = (y * W + xx) * 4;
    o[i] = (-dx * il * 0.5 + 0.5) * 255; o[i + 1] = (dy * il * 0.5 + 0.5) * 255; o[i + 2] = il * 255; o[i + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}
function speckle(ctx: CanvasRenderingContext2D, W: number, H: number, n: number, r: () => number, cols: string[], rMin: number, rMax: number, aMin: number, aMax: number) {
  for (let i = 0; i < n; i++) { ctx.globalAlpha = aMin + r() * (aMax - aMin); ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.beginPath(); ctx.arc(r() * W, r() * H, rMin + r() * (rMax - rMin), 0, TAU); ctx.fill(); }
  ctx.globalAlpha = 1;
}
function cracks(ctx: CanvasRenderingContext2D, W: number, H: number, n: number, r: () => number, color: string, width: number) {
  ctx.strokeStyle = color; ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (let i = 0; i < n; i++) {
    let x = r() * W, y = r() * H, a = r() * TAU; ctx.lineWidth = width * (0.5 + r()); ctx.beginPath(); ctx.moveTo(x, y);
    const seg = 4 + Math.floor(r() * 6);
    for (let s = 0; s < seg; s++) { a += (r() - 0.5) * 1.1; const l = 6 + r() * 22; x += Math.cos(a) * l; y += Math.sin(a) * l; ctx.lineTo(x, y); }
    ctx.stroke();
  }
}

// ── 룬 글리프(직선 획 — 엘더 푸타르크풍) : 단위 상자 [-0.5,0.5] 선분 목록 ─────────────
const GLYPHS: number[][][] = [
  [[0, -0.5, 0, 0.5], [0, -0.2, 0.32, -0.45], [0, 0.05, 0.32, -0.2]],
  [[-0.2, -0.5, -0.2, 0.5], [-0.2, -0.5, 0.25, -0.2], [0.25, -0.2, -0.2, 0.05], [-0.2, 0.05, 0.28, 0.5]],
  [[0, -0.5, 0, 0.5], [-0.32, -0.5, 0, -0.15], [0.32, -0.5, 0, -0.15]],
  [[-0.25, -0.5, -0.25, 0.5], [0.25, -0.5, 0.25, 0.5], [-0.25, -0.1, 0.25, 0.15]],
  [[0, -0.5, 0, 0.5], [-0.3, -0.3, 0.3, 0.3], [0.3, -0.3, -0.3, 0.3]],
  [[-0.3, -0.5, 0.3, 0.5], [0.3, -0.5, -0.3, 0.5]],
  [[0, -0.5, 0, 0.5], [0, -0.5, 0.3, -0.25], [0.3, -0.25, 0, 0]],
  [[-0.3, 0.5, 0, -0.5], [0, -0.5, 0.3, 0.5], [-0.15, 0.05, 0.15, 0.05]],
  [[-0.28, -0.5, -0.28, 0.5], [-0.28, -0.5, 0.28, -0.1], [-0.28, 0.1, 0.28, 0.5]],
  [[0, -0.5, 0.3, 0], [0.3, 0, 0, 0.5], [0, 0.5, -0.3, 0], [-0.3, 0, 0, -0.5]],
  [[-0.3, -0.5, -0.3, 0.5], [0.3, -0.5, 0.3, 0.5], [-0.3, -0.5, 0.3, 0.5]],
  [[0, -0.5, 0, 0.5], [-0.3, -0.15, 0, 0.15], [0.3, -0.15, 0, 0.15]],
];
function glyph(ctx: CanvasRenderingContext2D, k: number, x: number, y: number, size: number, rot: number) {
  const g = GLYPHS[k % GLYPHS.length]; ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.beginPath();
  for (const [x0, y0, x1, y1] of g) { ctx.moveTo(x0 * size, y0 * size); ctx.lineTo(x1 * size, y1 * size); }
  ctx.stroke(); ctx.restore();
}

/** 소환진 — 동심 고리·룬 띠·8각 별·육망성·눈금. 선 굵기 lw(px), 반지름 R(px) */
function sigil(ctx: CanvasRenderingContext2D, c: number, R: number, lw: number) {
  ctx.lineCap = "square"; ctx.lineJoin = "miter";
  const ring = (f: number, w = 1) => { ctx.lineWidth = lw * w; ctx.beginPath(); ctx.arc(c, c, R * f, 0, TAU); ctx.stroke(); };
  ring(0.955, 1.3); ring(0.925); ring(0.805, 1.2); ring(0.78); ring(0.6, 1.2); ring(0.42); ring(0.4); ring(0.21, 1.1);
  ctx.lineWidth = lw * 0.8;
  for (let i = 0; i < 96; i++) { const a = (i / 96) * TAU, l = i % 4 === 0 ? 0.9 : 0.935; ctx.beginPath(); ctx.moveTo(c + Math.cos(a) * R * l, c + Math.sin(a) * R * l); ctx.lineTo(c + Math.cos(a) * R * 0.955, c + Math.sin(a) * R * 0.955); ctx.stroke(); }
  ctx.lineWidth = lw * 0.9;
  for (let i = 0; i < 30; i++) { const a = (i / 30) * TAU; glyph(ctx, i * 7 + 3, c + Math.cos(a) * R * 0.865, c + Math.sin(a) * R * 0.865, R * 0.085, a + Math.PI / 2); }
  for (let i = 0; i < 22; i++) { const a = (i / 22) * TAU + 0.07; glyph(ctx, i * 5 + 1, c + Math.cos(a) * R * 0.69, c + Math.sin(a) * R * 0.69, R * 0.075, a - Math.PI / 2); }
  // 8각 별 {8/3}
  ctx.lineWidth = lw * 1.1; ctx.beginPath();
  for (let i = 0; i <= 8; i++) { const a = ((i * 3) % 8) / 8 * TAU - Math.PI / 2, x = c + Math.cos(a) * R * 0.6, y = c + Math.sin(a) * R * 0.6; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
  ctx.stroke();
  // 육망성
  for (const off of [0, Math.PI]) { ctx.beginPath(); for (let i = 0; i <= 3; i++) { const a = (i / 3) * TAU + off - Math.PI / 2, x = c + Math.cos(a) * R * 0.4, y = c + Math.sin(a) * R * 0.4; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.stroke(); }
  // 중심 문장
  ctx.lineWidth = lw; glyph(ctx, 9, c, c, R * 0.22, 0); glyph(ctx, 4, c, c, R * 0.12, Math.PI / 4);
}

export interface AltarTex { map: THREE.Texture; normal: THREE.Texture; emissive: THREE.Texture }
/** 제단 상판 — 방사형 판석 + 새겨진 소환진. 원판 캡 UV(평면 투영)에 맞춘 정사각 텍스처 */
export function makeAltarTop(S = 1024): AltarTex {
  const r = rng(0xa17a), c = S / 2, R = S * 0.495;
  const [ac, a] = canvas(S), [hc, h] = canvas(S), [ec, e] = canvas(S);
  a.fillStyle = "#121214"; a.fillRect(0, 0, S, S); h.fillStyle = "#1e1e1e"; h.fillRect(0, 0, S, S); e.fillStyle = "#000"; e.fillRect(0, 0, S, S);
  // 판석(고리별 분할) — 같은 난수 순서로 알베도/높이에 동시에 그림
  const edges = [0, 0.13, 0.27, 0.42, 0.58, 0.74, 0.88, 1.0], counts = [1, 7, 13, 19, 25, 31, 37];
  for (let k = 0; k < counts.length; k++) {
    const r0 = edges[k] * R, r1 = edges[k + 1] * R, n = counts[k], off = r() * TAU;
    for (let j = 0; j < n; j++) {
      const a0 = off + (j / n) * TAU + (r() - 0.5) * 0.04, a1 = off + ((j + 1) / n) * TAU + (r() - 0.5) * 0.04, gap = 2.6;
      const tone = 34 + r() * 26, warm = (r() - 0.5) * 6;
      const poly = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        if (k === 0) { ctx.arc(c, c, r1 - gap, 0, TAU); return; }
        const steps = Math.max(3, Math.ceil((a1 - a0) * 14));
        for (let s = 0; s <= steps; s++) { const t = a0 + (a1 - a0) * s / steps, rr = r1 - gap + (r() - 0.5) * 1.2; const x = c + Math.cos(t) * rr, y = c + Math.sin(t) * rr; if (s === 0) ctx.moveTo(x + Math.cos(t + Math.PI / 2) * gap, y + Math.sin(t + Math.PI / 2) * gap); else ctx.lineTo(x, y); }
        for (let s = steps; s >= 0; s--) { const t = a0 + (a1 - a0) * s / steps, rr = r0 + gap; ctx.lineTo(c + Math.cos(t) * rr, c + Math.sin(t) * rr); }
        ctx.closePath();
      };
      poly(a); a.fillStyle = `rgb(${tone + warm},${tone},${tone - warm + 3})`; a.fill();
      poly(h); h.fillStyle = `rgb(${150 + r() * 50},${150},${150})`; h.fill();
    }
  }
  // 표면 결: 스페클·마모·균열·그을음
  speckle(a, S, S, 9000, r, ["#0a0a0c", "#4a4a50", "#2a2a2e", "#5e5a54"], 0.4, 1.8, 0.15, 0.5);
  speckle(h, S, S, 7000, r, ["#000", "#fff"], 0.4, 1.6, 0.05, 0.22);
  cracks(a, S, S, 70, r, "rgba(4,4,6,0.85)", 1.3); cracks(h, S, S, 70, r, "rgba(0,0,0,0.9)", 1.6);
  const soot = a.createRadialGradient(c, c, 0, c, c, R * 0.6); soot.addColorStop(0, "rgba(0,0,0,0.55)"); soot.addColorStop(1, "rgba(0,0,0,0)"); a.fillStyle = soot; a.fillRect(0, 0, S, S);
  // 소환진: 높이=깊은 홈 / 알베도=그을린 홈 / 발광 마스크=선
  h.strokeStyle = "#000"; sigil(h, c, R, 6.5);
  a.strokeStyle = "rgba(8,6,6,0.95)"; sigil(a, c, R, 5.5);
  e.strokeStyle = "#fff"; sigil(e, c, R, 3.4);
  // 가장자리 마감(원판 밖)
  for (const ctx of [a, h]) { ctx.save(); ctx.globalCompositeOperation = "destination-in"; ctx.beginPath(); ctx.arc(c, c, R, 0, TAU); ctx.fill(); ctx.restore(); }
  return { map: tex(ac, true), normal: tex(normalFrom(hc, 5, false), false), emissive: tex(ec, true) };
}

/** 석재 블록 타일(반복) — 제단 측면·오벨리스크 */
export function makeStoneTile(S = 512): { map: THREE.Texture; normal: THREE.Texture } {
  const r = rng(0x570e), [ac, a] = canvas(S), [hc, h] = canvas(S);
  a.fillStyle = "#18181b"; a.fillRect(0, 0, S, S); h.fillStyle = "#202020"; h.fillRect(0, 0, S, S);
  const rows = 4, rh = S / rows;
  for (let y = 0; y < rows; y++) {
    const cols = 2, cw = S / cols, off = (y % 2) * cw / 2;
    for (let x = -1; x <= cols; x++) {
      const x0 = x * cw + off + 2.5, y0 = y * rh + 2.5, w = cw - 5, hh = rh - 5, tone = 40 + r() * 24;
      a.fillStyle = `rgb(${tone},${tone - 1},${tone + 2})`; a.fillRect(x0, y0, w, hh);
      const g = h.createLinearGradient(x0, y0, x0, y0 + hh); g.addColorStop(0, "#d0d0d0"); g.addColorStop(0.08, "#a8a8a8"); g.addColorStop(0.92, "#a0a0a0"); g.addColorStop(1, "#707070");
      h.fillStyle = g; h.fillRect(x0, y0, w, hh);
    }
  }
  speckle(a, S, S, 5000, r, ["#08080a", "#4c4c52", "#2c2c30"], 0.4, 1.6, 0.15, 0.5);
  speckle(h, S, S, 4000, r, ["#000", "#fff"], 0.4, 1.5, 0.05, 0.25);
  cracks(a, S, S, 26, r, "rgba(4,4,6,0.8)", 1.1); cracks(h, S, S, 26, r, "rgba(0,0,0,0.85)", 1.4);
  const m = tex(ac, true), n = tex(normalFrom(hc, 4, true), false);
  for (const t of [m, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return { map: m, normal: n };
}

/** 오벨리스크 세로 룬 띠 — 발광 마스크(흰 선) */
export function makeRuneStrip(seed: number): THREE.Texture {
  const W = 96, H = 768, r = rng(seed), [c, x] = canvas(W, H);
  x.fillStyle = "#000"; x.fillRect(0, 0, W, H); x.strokeStyle = "#fff"; x.lineWidth = 4.2; x.lineCap = "square";
  x.beginPath(); x.moveTo(10, 8); x.lineTo(10, H - 8); x.moveTo(W - 10, 8); x.lineTo(W - 10, H - 8); x.stroke();
  for (let i = 0; i < 11; i++) glyph(x, Math.floor(r() * 12), W / 2, 40 + i * 66, 46, 0);
  return tex(c, true);
}

// ── 카드 ─────────────────────────────────────────────────────────────────────
export const CARD_W = 512, CARD_H = 716, CARD_CH = 40; // 텍스처 크기 · 챔퍼(px)
function chamferPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ch: number) {
  ctx.beginPath(); ctx.moveTo(x + ch, y); ctx.lineTo(x + w - ch, y); ctx.lineTo(x + w, y + ch); ctx.lineTo(x + w, y + h - ch); ctx.lineTo(x + w - ch, y + h); ctx.lineTo(x + ch, y + h); ctx.lineTo(x, y + h - ch); ctx.lineTo(x, y + ch); ctx.closePath();
}
/** 금속 테두리(베벨 느낌: 밝은 윗면 → 어두운 아랫면 그라데이션 + 하이라이트/섀도 선) */
function metalFrame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ch: number, width: number, g: Grade) {
  const m = GRADE[g];
  const grad = ctx.createLinearGradient(x, y, x + w * 0.35, y + h);
  grad.addColorStop(0, m.metalHi); grad.addColorStop(0.18, m.metalMid); grad.addColorStop(0.45, m.metalLo); grad.addColorStop(0.62, m.metalMid); grad.addColorStop(0.8, m.metalHi); grad.addColorStop(1, m.metalLo);
  ctx.save(); chamferPath(ctx, x, y, w, h, ch); ctx.lineWidth = width; ctx.strokeStyle = grad; ctx.stroke();
  chamferPath(ctx, x - width / 2 + 1, y - width / 2 + 1, w + width - 2, h + width - 2, ch + width * 0.4); ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.stroke();
  chamferPath(ctx, x + width / 2 - 1, y + width / 2 - 1, w - width + 2, h - width + 2, Math.max(2, ch - width * 0.4)); ctx.lineWidth = 2; ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.stroke();
  ctx.restore();
}
function gem(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  ctx.save(); ctx.translate(x, y);
  const g = ctx.createLinearGradient(-s, -s, s, s); g.addColorStop(0, "#ffffff"); g.addColorStop(0.35, color); g.addColorStop(1, "#000000");
  ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.75, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.75, 0); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = "rgba(0,0,0,0.8)"; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(0, s); ctx.moveTo(-s * 0.75, 0); ctx.lineTo(s * 0.75, 0); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.stroke();
  ctx.restore();
}

/** 엠블럼(테두리 액자 + 그림 + 이름 명판) 안에서 캐릭터 그림이 실제로 차지하는 영역을 픽셀로 감지.
 *  탐색은 액자 테두리·하단 이름 글자를 피한 안쪽 판(x 14~86%, y 18~67%)에서, 어두운 무채색 바탕판과
 *  구분되는 밝거나 채도 높은 픽셀만 센다. 잡티는 행/열 누적 분포의 2~98% 구간으로 걸러냄. 이미지별 캐시. */
const artBoxCache = new Map<string, { x: number; y: number; w: number; h: number; textTop: number }>();
function emblemArtBox(img: HTMLImageElement): { x: number; y: number; w: number; h: number; textTop: number } {
  const hit = artBoxCache.get(img.src); if (hit) return hit;
  const W = img.naturalWidth, H = img.naturalHeight, [, c] = canvas(W, H); c.drawImage(img, 0, 0);
  const d = c.getImageData(0, 0, W, H).data;
  // 하단 이름 글자(밝은 크림색 무채색 획)가 시작되는 줄 — 엠블럼마다 높이가 달라 이미지별로 찾음
  let textTop = Math.round(H * 0.67);
  for (let py = Math.round(H * 0.52); py < Math.round(H * 0.85); py++) {
    let n = 0;
    for (let px = Math.round(W * 0.2); px < Math.round(W * 0.8); px++) {
      const k = (py * W + px) * 4, r = d[k], g = d[k + 1], b = d[k + 2];
      if ((r + g + b) / 3 > 150 && Math.max(r, g, b) - Math.min(r, g, b) < 70 && r >= b) n++;
    }
    if (n > W * 0.07) { textTop = py; break; }
  }
  const X0 = Math.round(W * 0.14), X1 = Math.round(W * 0.86), Y0 = Math.round(H * 0.18), Y1 = textTop - 2;
  const colN = new Float64Array(W), rowN = new Float64Array(H); let total = 0;
  for (let py = Y0; py < Y1; py++) for (let px = X0; px < X1; px++) {
    const k = (py * W + px) * 4, r = d[k], g = d[k + 1], b = d[k + 2], a = d[k + 3];
    if (a < 128) continue;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), lum = (r + g + b) / 3;
    if (lum > 105 || mx - mn > 48) { colN[px]++; rowN[py]++; total++; }
  }
  const box = { x: W * 0.2, y: H * 0.2, w: W * 0.6, h: H * 0.45, textTop }; // 감지 실패 시 폴백
  if (total > 50) {
    const span = (arr: Float64Array, lo: number, hi: number) => {
      let acc = 0, a = lo, b = hi;
      for (let i = lo; i < hi; i++) { acc += arr[i]; if (acc >= total * 0.02) { a = i; break; } }
      acc = 0; for (let i = hi - 1; i >= lo; i--) { acc += arr[i]; if (acc >= total * 0.02) { b = i + 1; break; } }
      return [a, b];
    };
    const [x0, x1] = span(colN, X0, X1), [y0, y1] = span(rowN, Y0, Y1);
    box.x = x0; box.y = y0; box.w = Math.max(8, x1 - x0); box.h = Math.max(8, y1 - y0);
  }
  artBoxCache.set(img.src, box); return box;
}

export interface CardFace { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture; redraw: (img: HTMLImageElement) => void }
/** 카드 앞면 — 등급 금속 테두리 + 문장(엠블럼 상단 크레스트) + 이름판 + 등급 보석 + NEW 표식 */
export function makeCardFront(name: string, grade: Grade, isNew: boolean): CardFace {
  const [c, x] = canvas(CARD_W, CARD_H), [ec, e] = canvas(CARD_W, CARD_H), m = GRADE[grade];
  const W = CARD_W, H = CARD_H, CH = CARD_CH;
  const draw = (img?: HTMLImageElement) => {
    x.clearRect(0, 0, W, H); e.fillStyle = "#000"; e.fillRect(0, 0, W, H);
    x.save(); chamferPath(x, 0, 0, W, H, CH); x.clip();
    // 바탕: 등급색이 스민 어두운 금속판
    const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#15161c"); bg.addColorStop(1, "#07080b"); x.fillStyle = bg; x.fillRect(0, 0, W, H);
    speckle(x, W, H, 2600, rng(name.length * 977 + m.rank), ["#000", "#2a2c34"], 0.4, 1.3, 0.2, 0.5);
    // 그림 창
    const ax = 42, ay = 48, aw = W - 84, ah = 452;
    x.save(); x.beginPath(); x.rect(ax, ay, aw, ah); x.clip();
    const back = x.createRadialGradient(W / 2, ay + ah * 0.45, 10, W / 2, ay + ah * 0.45, ah * 0.75);
    back.addColorStop(0, m.css); back.addColorStop(0.35, "rgba(30,26,40,0.95)"); back.addColorStop(1, "#050507"); x.fillStyle = back; x.fillRect(ax, ay, aw, ah);
    x.globalAlpha = 0.18; x.strokeStyle = m.metalHi; x.lineWidth = 1;
    for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU; x.beginPath(); x.moveTo(W / 2, ay + ah * 0.45); x.lineTo(W / 2 + Math.cos(a) * 600, ay + ah * 0.45 + Math.sin(a) * 600); x.stroke(); }
    x.globalAlpha = 1;
    if (img && img.naturalWidth) { // 엠블럼에서 캐릭터 그림(방패·검 등)만 자동 감지 → 그림 창 정중앙에 크게
      const b = emblemArtBox(img);
      // 감지 영역에 여백을 붙여 잘라 오되, 정사각에 가깝게(가로세로 중 긴 쪽 기준) — 그림 중심 = 잘라낸 영역 중심
      const side = Math.max(b.w, b.h) * 1.32, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const sx = cx - side / 2, sy = cy - side / 2, s = Math.min(aw * 0.98, ah * 0.98) / side, dw = side * s;
      // 오프스크린에 그린 뒤 가장자리를 원형으로 부드럽게 지움 → 엠블럼 바탕판 경계선이 안 보이게
      const [oc, o] = canvas(Math.ceil(dw), Math.ceil(dw));
      o.drawImage(img, sx, sy, side, side, 0, 0, dw, dw);
      o.globalCompositeOperation = "destination-in";
      const fm = o.createRadialGradient(dw / 2, dw / 2, dw * 0.36, dw / 2, dw / 2, dw * 0.5); fm.addColorStop(0, "rgba(0,0,0,1)"); fm.addColorStop(1, "rgba(0,0,0,0)");
      o.fillStyle = fm; o.fillRect(0, 0, dw, dw);
      // 이름 글자 줄 아래는 지움(위로 살짝 페이드) — 그림에 엠블럼 원래 이름이 비치지 않게
      const cut = (b.textTop - 1 - sy) * (dw / side);
      if (cut < dw) { const lg = o.createLinearGradient(0, cut - dw * 0.07, 0, cut); lg.addColorStop(0, "rgba(0,0,0,1)"); lg.addColorStop(1, "rgba(0,0,0,0)"); o.fillStyle = lg; o.fillRect(0, 0, dw, dw); }
      x.shadowColor = "rgba(0,0,0,0.85)"; x.shadowBlur = 26; x.shadowOffsetY = 10;
      x.drawImage(oc, W / 2 - dw / 2, ay + ah / 2 - dw / 2);
      x.shadowColor = "transparent"; x.shadowBlur = 0; x.shadowOffsetY = 0;
    }
    const vig = x.createRadialGradient(W / 2, ay + ah / 2, ah * 0.3, W / 2, ay + ah / 2, ah * 0.8); vig.addColorStop(0, "rgba(0,0,0,0)"); vig.addColorStop(1, "rgba(0,0,0,0.7)"); x.fillStyle = vig; x.fillRect(ax, ay, aw, ah);
    x.restore();
    metalFrame(x, ax - 4, ay - 4, aw + 8, ah + 8, 14, 7, grade);
    // 이름판
    const py = ay + ah + 18, ph = H - py - 34;
    const pl = x.createLinearGradient(0, py, 0, py + ph); pl.addColorStop(0, "#1c1d24"); pl.addColorStop(1, "#0b0c10"); x.fillStyle = pl; chamferPath(x, 42, py, W - 84, ph, 16); x.fill();
    metalFrame(x, 42, py, W - 84, ph, 16, 4, grade);
    x.textAlign = "center"; x.textBaseline = "middle";
    // 표시 글자는 번역(등급명·캐릭터명 = 용어집 키). 길어진 번역은 아래 measureText 루프로 줄여 맞춘다
    const gradeLabel = t(m.name), label = t(name);
    let gs = 22; x.font = `800 ${gs}px ${FONT}`; while (x.measureText(gradeLabel).width > W - 130 && gs > 14) { gs -= 1; x.font = `800 ${gs}px ${FONT}`; }
    x.fillStyle = m.css; x.fillText(gradeLabel, W / 2, py + 30);
    for (let i = 0; i <= m.rank; i++) { const gx = W / 2 + (i - m.rank / 2) * 22; gem(x, gx, py + 56, 8, m.css); gem(e, gx, py + 56, 8, "#ffffff"); }
    let fs = 44; x.font = `900 ${fs}px ${FONT}`; while (x.measureText(label).width > W - 130 && fs > 22) { fs -= 2; x.font = `900 ${fs}px ${FONT}`; }
    const ng = x.createLinearGradient(0, py + 70, 0, py + 120); ng.addColorStop(0, "#ffffff"); ng.addColorStop(1, m.rank >= 2 ? m.metalHi : "#c9d2de");
    x.shadowColor = "rgba(0,0,0,0.9)"; x.shadowBlur = 6; x.shadowOffsetY = 2; x.fillStyle = ng; x.fillText(label, W / 2, py + 96); x.shadowColor = "transparent"; x.shadowBlur = 0; x.shadowOffsetY = 0;
    x.restore();
    // 바깥 테두리 + 모서리 장식 + 상단 보석
    metalFrame(x, 9, 9, W - 18, H - 18, CH - 6, 16, grade);
    x.strokeStyle = m.metalHi; x.lineWidth = 2.2; x.globalAlpha = 0.85;
    for (const [cx, cy, sx, sy] of [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]] as [number, number, number, number][]) {
      x.beginPath(); x.moveTo(cx + sx * 34, cy + sy * 58); x.lineTo(cx + sx * 34, cy + sy * 34); x.lineTo(cx + sx * 58, cy + sy * 34); x.moveTo(cx + sx * 26, cy + sy * 74); x.lineTo(cx + sx * 26, cy + sy * 46); x.lineTo(cx + sx * 46, cy + sy * 26); x.lineTo(cx + sx * 74, cy + sy * 26); x.stroke();
    }
    x.globalAlpha = 1;
    gem(x, W / 2, 20, 16, m.css); gem(e, W / 2, 20, 16, "#ffffff");
    if (isNew) {
      x.save(); x.translate(W - 70, 70); x.rotate(Math.PI / 4);
      const rb = x.createLinearGradient(0, -16, 0, 16); rb.addColorStop(0, "#ff4a5e"); rb.addColorStop(1, "#8a0a1c"); x.fillStyle = rb; x.fillRect(-90, -17, 180, 34);
      x.strokeStyle = "rgba(255,220,220,0.8)"; x.lineWidth = 2; x.strokeRect(-90, -17, 180, 34);
      x.font = `900 22px ${FONT}`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#fff"; x.fillText("NEW", 0, 1); x.restore();
    }
    map.needsUpdate = true; emissive.needsUpdate = true;
  };
  const map = tex(c, true), emissive = tex(ec, true);
  draw();
  return { map, emissive, redraw: (img) => draw(img) };
}

export interface CardBack { map: THREE.Texture; normal: THREE.Texture; emissive: THREE.Texture }
let _back: CardBack | null = null;
/** 카드 뒷면 — 브러시드 흑철 + 양각 소환 문장(노멀) + 문장 발광 마스크. 모든 카드 공유 */
export function makeCardBack(): CardBack {
  if (_back) return _back;
  const W = CARD_W, H = CARD_H, CH = CARD_CH, r = rng(0xbac4);
  const [ac, a] = canvas(W, H), [hc, h] = canvas(W, H), [ec, e] = canvas(W, H);
  a.fillStyle = "#16171c"; a.fillRect(0, 0, W, H); h.fillStyle = "#808080"; h.fillRect(0, 0, W, H); e.fillStyle = "#000"; e.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) { const y = r() * H; a.globalAlpha = 0.08 + r() * 0.08; a.strokeStyle = r() < 0.5 ? "#3a3c46" : "#050507"; a.beginPath(); a.moveTo(0, y); a.lineTo(W, y + (r() - 0.5) * 3); a.stroke(); } // 브러시드 결
  a.globalAlpha = 1;
  // 테두리 홈(높이) + 이중 챔퍼선
  for (const [ins, w] of [[22, 6], [40, 3]] as [number, number][]) {
    chamferPath(h, ins, ins, W - ins * 2, H - ins * 2, CH - ins * 0.4); h.lineWidth = w; h.strokeStyle = "#ffffff"; h.stroke();
    chamferPath(a, ins, ins, W - ins * 2, H - ins * 2, CH - ins * 0.4); a.lineWidth = w; a.strokeStyle = "#3e4150"; a.stroke();
  }
  // 중앙 양각 문장
  const cx = W / 2, cy = H / 2, R = 190;
  h.save(); h.translate(cx - R, cy - R); h.strokeStyle = "#ffffff"; sigil(h, R, R, 8); h.restore();
  a.save(); a.translate(cx - R, cy - R); a.strokeStyle = "#4a4d5c"; sigil(a, R, R, 5); a.restore();
  e.save(); e.translate(cx - R, cy - R); e.strokeStyle = "#ffffff"; sigil(e, R, R, 3); e.restore();
  for (const yy of [92, H - 92]) for (const ctx of [a, e]) { ctx.strokeStyle = ctx === a ? "#4a4d5c" : "#ffffff"; ctx.lineWidth = ctx === a ? 3 : 2; for (let i = 0; i < 7; i++) glyph(ctx, i * 3 + (yy > cy ? 5 : 0), cx + (i - 3) * 40, yy, 26, 0); }
  speckle(a, W, H, 2500, r, ["#000", "#2c2e36"], 0.4, 1.3, 0.2, 0.5);
  for (const ctx of [a, h, e]) { ctx.save(); ctx.globalCompositeOperation = "destination-in"; chamferPath(ctx, 0, 0, W, H, CH); ctx.fill(); ctx.restore(); }
  _back = { map: tex(ac, true), normal: tex(normalFrom(hc, 3, false), false), emissive: tex(ec, true) };
  return _back;
}

/** 부드러운 방사형 점(스파크·먼지·플레어 코어) */
export function makeDot(): THREE.Texture {
  const S = 64, [c, x] = canvas(S), g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,0.55)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, S, S);
  return tex(c, true);
}
/** 렌즈 플레어 — 코어 + 십자 스파이크 */
export function makeFlare(): THREE.Texture {
  const S = 256, [c, x] = canvas(S), m = S / 2;
  const g = x.createRadialGradient(m, m, 0, m, m, m); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.08, "rgba(255,255,255,0.8)"); g.addColorStop(0.3, "rgba(255,255,255,0.12)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = "lighter";
  for (const [w, h, al] of [[m, 2.2, 0.9], [2.2, m, 0.9], [m * 0.6, 1.2, 0.5], [1.2, m * 0.6, 0.5]] as [number, number, number][]) {
    const lg = x.createRadialGradient(m, m, 0, m, m, Math.max(w, h)); lg.addColorStop(0, `rgba(255,255,255,${al})`); lg.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = lg; x.save(); x.translate(m, m); if (w === h) x.rotate(Math.PI / 4); x.fillRect(-w, -h, w * 2, h * 2); x.restore();
  }
  return tex(c, true);
}
/** 아나모픽 렌즈 스트릭(가로로 긴 빛줄) */
export function makeStreak(): THREE.Texture {
  const W = 512, H = 32, [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, W, 0); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = "destination-in"; const v = x.createLinearGradient(0, 0, 0, H); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(0.5, "rgba(0,0,0,1)"); v.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = v; x.fillRect(0, 0, W, H);
  return tex(c, true);
}
