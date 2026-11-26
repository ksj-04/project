import * as THREE from "three";
import { mulberry } from "./stageWorld";

// ─────────────────────────────────────────────────────────────────────────────
// 「시련의 원형투기장」 절차 텍스처 — 전부 코드로 그린다(외부 이미지·생성형 에셋 없음).
//  · 픽셀은 고정 시드라 페이지 세션 동안 한 번만 만들고 재사용(다시 하기·다음 판이 빠름)
//  · 노멀맵은 높이 → 소벨. 반복 타일(가장자리 이음) 보장
// ─────────────────────────────────────────────────────────────────────────────

const TAU = Math.PI * 2;
const cache = new Map<string, unknown>();
function memo<T>(key: string, make: () => T): T { let v = cache.get(key) as T | undefined; if (v === undefined) { v = make(); cache.set(key, v); } return v; }

/** 이음매 없이 반복되는 값 노이즈(격자 period) */
function tiler(period: number, seed: number) {
  const g = new Float32Array(period * period), rnd = mulberry(seed);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % period) + period) % period, x1 = (x0 + 1) % period, y0 = ((yi % period) + period) % period, y1 = (y0 + 1) % period;
    const a = g[y0 * period + x0], b = g[y0 * period + x1], c = g[y1 * period + x0], d = g[y1 * period + x1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}
/** 반복 fbm — (u,v)는 0..1 텍스처 좌표, base = 첫 옥타브 격자 수 */
function tfbm(base: number, oct: number, seed: number) {
  const ts = Array.from({ length: oct }, (_, i) => tiler(base << i, seed + i * 101));
  return (u: number, v: number) => { let s = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { const p = base << i; s += a * ts[i](u * p, v * p); n += a; a *= 0.5; } return s / n; };
}
function stretch(a: Float32Array) { let lo = Infinity, hi = -Infinity; for (const x of a) { if (x < lo) lo = x; if (x > hi) hi = x; } const k = 1 / Math.max(1e-6, hi - lo); for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) * k; return a; }

function dataTex(data: Uint8Array, S: number, W = S, srgb = false): THREE.DataTexture {
  const t = new THREE.DataTexture(data, W, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}
/** 높이(0..1) → 탄젠트 공간 노멀(RGBA8) */
function heightToNormal(h: Float32Array, S: number, k: number, W = S): Uint8Array {
  const out = new Uint8Array(W * S * 4), at = (x: number, y: number) => h[((y + S) % S) * W + ((x + W) % W)];
  for (let y = 0; y < S; y++) for (let x = 0; x < W; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * k, dy = (at(x, y + 1) - at(x, y - 1)) * k, il = 1 / Math.hypot(dx, dy, 1), i = (y * W + x) * 4;
    // 셰이더에서 월드 xz 평면에 직접 얹는다: r = -∂h/∂u(→x), g = -∂h/∂v(→z). DataTexture 는 뒤집지 않으므로 행(y) = v
    out[i] = (-dx * il * 0.5 + 0.5) * 255; out[i + 1] = (-dy * il * 0.5 + 0.5) * 255; out[i + 2] = il * 255; out[i + 3] = 255;
  }
  return out;
}

// ── 1) 매크로 노이즈(4채널, 256 반복) — 셰이더의 큰 얼룩·변주를 텍스처 한 번 샘플로 ──────────────
export function noiseTexture(): THREE.DataTexture {
  const px = memo("noise", () => {
    const S = 256, ch = [tfbm(4, 5, 11), tfbm(8, 4, 23), tfbm(16, 3, 37), tfbm(32, 3, 53)];
    const arr = ch.map(() => new Float32Array(S * S));
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) for (let c = 0; c < 4; c++) arr[c][y * S + x] = ch[c](x / S, y / S);
    arr.forEach(stretch);
    const d = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 4; c++) d[i * 4 + c] = Math.round(arr[c][i] * 255);
    return d;
  });
  return dataTex(px, 256);
}

// ── 2) 석판(트래버틴) 미세 결 — 알베도(평균 0.5) + 노멀 ───────────────────────────────
export function stoneDetail(): { albedo: THREE.DataTexture; normal: THREE.DataTexture } {
  const px = memo("stone", () => {
    const S = 256, rnd = mulberry(0x57a0e), f1 = tfbm(6, 4, 71), f2 = tfbm(24, 2, 83), f3 = tfbm(3, 3, 97); // 3m 반복에 256px(≈85px/m)면 충분 — 생성 시간 1/4
    const h = new Float32Array(S * S), alb = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, i = y * S + x;
      const a = f1(u, v), b = f2(u, v), c = f3(u, v);
      // 결 방향으로 살짝 늘어난 층리 + 굵은 얼룩
      const strata = Math.sin((v + a * 0.18) * TAU * 7) * 0.5 + 0.5;
      h[i] = 0.55 + (a - 0.5) * 0.35 + (b - 0.5) * 0.18;
      alb[i] = 0.5 + (c - 0.5) * 0.34 + (a - 0.5) * 0.2 + (strata - 0.5) * 0.05 + (b - 0.5) * 0.12;
    }
    // 트래버틴 구멍(가로로 길쭉한 작은 공극) — 높이 파이고 어둡게
    for (let n = 0; n < 200; n++) {
      const cx = rnd() * S, cy = rnd() * S, rx = 0.9 + rnd() * 3.2, ry = rx * (0.3 + rnd() * 0.35), dep = 0.25 + rnd() * 0.35;
      for (let yy = Math.floor(cy - ry - 1); yy <= cy + ry + 1; yy++) for (let xx = Math.floor(cx - rx - 1); xx <= cx + rx + 1; xx++) {
        const dx = (xx - cx) / rx, dy = (yy - cy) / ry, d = dx * dx + dy * dy; if (d > 1) continue;
        const k = (1 - d), i = ((yy + S) % S) * S + ((xx + S) % S);
        h[i] -= dep * k; alb[i] -= 0.16 * k;
      }
    }
    // 잔 긁힘(밟혀 닳은 자국)
    for (let n = 0; n < 70; n++) {
      let x = rnd() * S, y = rnd() * S; const a = rnd() * TAU, len = 6 + rnd() * 20;
      for (let s = 0; s < len; s++) { x += Math.cos(a); y += Math.sin(a); const i = ((Math.floor(y) + S) % S) * S + ((Math.floor(x) + S) % S); h[i] -= 0.05; alb[i] += 0.04; }
    }
    const A = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) { const g = Math.max(0, Math.min(1, alb[i])); A[i * 4] = g * 255; A[i * 4 + 1] = g * 248; A[i * 4 + 2] = g * 236; A[i * 4 + 3] = 255; }
    return { A, N: heightToNormal(h, S, 1.8) };
  });
  return { albedo: dataTex(px.A, 256), normal: dataTex(px.N, 256) };
}

// ── 3) 모래 결(노멀) — 고운 입자 + 바람 잔물결 ─────────────────────────────────────────
export function sandNormal(): THREE.DataTexture {
  const px = memo("sand", () => {
    const S = 256, g = tfbm(64, 2, 131), w = tfbm(4, 3, 151), h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, warp = w(u, v);
      const rip = Math.sin((v * 9 + warp * 1.6) * TAU) * 0.5 + 0.5;
      h[y * S + x] = g(u, v) * 0.9 + rip * 0.1; // 잔물결은 아주 약하게(반복 무늬가 줄무늬로 보이지 않게)
    }
    return heightToNormal(h, S, 3.2);
  });
  return dataTex(px, 256);
}

// ── 4) 마름돌(애슐러) — 투기장 벽·관문·관중석 트라이플래너용(알베도 평균 0.5 + 높이) ────────────────
export function ashlarTextures(): { albedo: THREE.DataTexture; height: THREE.DataTexture } {
  const px = memo("ashlar", () => {
    const S = 512, rnd = mulberry(0xa541a), grainF = tfbm(16, 4, 211), bigF = tfbm(4, 3, 223), streakN = tfbm(32, 2, 227);
    const H = new Float32Array(S * S).fill(0.1), Al = new Float32Array(S * S).fill(0.28);
    // 노이즈는 픽셀당 한 번만(블록 루프에서 배열 조회) — 블록마다 다시 계산하면 수백 ms
    const G = new Float32Array(S * S), B = new Float32Array(S * S), ST = new Float32Array(S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { G[y * S + x] = grainF(x / S, y / S); B[y * S + x] = bigF(x / S, y / S); }
    for (let x = 0; x < S; x++) ST[x] = Math.max(0, streakN((x / S) * 4, 0.1) - 0.55) * 2.2;
    const grain = (u: number, v: number) => G[Math.floor(v * S) * S + Math.floor(u * S)], big = (u: number, v: number) => B[Math.floor(v * S) * S + Math.floor(u * S)];
    const rows = 5, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      let x = (r % 2) * rh * 0.7 + rnd() * 30;
      const y0 = r * rh;
      const start = x;
      while (x < start + S) {
        const w = rh * (1.5 + rnd() * 1.4), tone = 0.5 + (rnd() - 0.5) * 0.18, bev = 5 + rnd() * 4, chip = rnd();
        for (let yy = 0; yy < rh; yy++) for (let xx = 0; xx < w; xx++) {
          const gx = Math.floor(x + xx) % S, gy = Math.floor(y0 + yy), i = gy * S + gx;
          const e = Math.min(xx, w - 1 - xx, yy, rh - 1 - yy) - 2.2; // 줄눈 폭 ≈2px
          if (e < 0) continue;
          let k = Math.min(1, e / bev); k = 1 - (1 - k) * (1 - k);     // 둥근 모서리
          // 깨진 모서리: 블록마다 한 귀퉁이가 떨어져 나감
          const cxn = chip < 0.25 ? xx : chip < 0.5 ? w - xx : 999, cyn = chip < 0.5 ? yy : 999;
          if (cxn + cyn < 14 + (chip * 40) % 10) continue;
          H[i] = 0.55 + k * 0.4 + (grain(gx / S, gy / S) - 0.5) * 0.16;
          // 위에서 흘러내린 얼룩(세로 줄무늬) — 블록 윗단에서 시작
          const streak = ST[gx] * (1 - yy / rh * 0.6);
          Al[i] = tone + (grain(gx / S, gy / S) - 0.5) * 0.22 + (big(gx / S, gy / S) - 0.5) * 0.16 - streak * 0.22 - (1 - k) * 0.08;
        }
        x += w;
      }
    }
    // 이끼·지의류 점(아주 약하게) + 잔 구멍
    for (let n = 0; n < 900; n++) { const i = Math.floor(rnd() * S) * S + Math.floor(rnd() * S); H[i] -= 0.12; Al[i] -= 0.1; }
    const A = new Uint8Array(S * S * 4), Hd = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) {
      const g = Math.max(0, Math.min(1, Al[i])), hh = Math.max(0, Math.min(1, H[i]));
      A[i * 4] = g * 255; A[i * 4 + 1] = g * 246; A[i * 4 + 2] = g * 230; A[i * 4 + 3] = 255;
      Hd[i * 4] = Hd[i * 4 + 1] = Hd[i * 4 + 2] = hh * 255; Hd[i * 4 + 3] = 255;
    }
    return { A, Hd };
  });
  return { albedo: dataTex(px.A, 512), height: dataTex(px.Hd, 512) };
}

// ── 5) 석상 돌(풍화) — 고운 결 + 빗물 자국(세로) + 잔 구멍 ────────────────────────────────
export function statueTextures(): { albedo: THREE.DataTexture; height: THREE.DataTexture } {
  const px = memo("statue", () => {
    const S = 256, g = tfbm(16, 4, 307), b = tfbm(4, 3, 311), st = tfbm(24, 2, 313), rnd = mulberry(0x57a7);
    const A = new Uint8Array(S * S * 4), Hd = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, i = (y * S + x) * 4;
      const streak = Math.max(0, st(u * 3, v * 0.25) - 0.5) * 2;
      const al = 0.5 + (g(u, v) - 0.5) * 0.25 + (b(u, v) - 0.5) * 0.22 - streak * 0.18;
      const hh = 0.5 + (g(u, v) - 0.5) * 0.5 + (b(u, v) - 0.5) * 0.2;
      A[i] = al * 255; A[i + 1] = al * 247; A[i + 2] = al * 235; A[i + 3] = 255;
      Hd[i] = Hd[i + 1] = Hd[i + 2] = Math.max(0, Math.min(1, hh)) * 255; Hd[i + 3] = 255;
    }
    for (let n = 0; n < 400; n++) { const i = (Math.floor(rnd() * S) * S + Math.floor(rnd() * S)) * 4; Hd[i] = Hd[i + 1] = Hd[i + 2] = 40; A[i] *= 0.8; A[i + 1] *= 0.8; A[i + 2] *= 0.8; }
    return { A, Hd };
  });
  return { albedo: dataTex(px.A, 256), height: dataTex(px.Hd, 256) };
}

// ── 6) 룬 문자 — 격자 점을 잇는 획(세로 줄기 + 가지)으로 만든 '룬 비슷한' 글리프 ─────────────────
function drawGlyph(c: CanvasRenderingContext2D, cx: number, cy: number, s: number, rnd: () => number) {
  const P = (gx: number, gy: number) => [cx + (gx - 1) * s * 0.42, cy + (gy - 1.5) * s * 0.34] as const;
  c.beginPath();
  const stem = Math.floor(rnd() * 3); // 0,1,2 — 줄기 위치
  const [sx0, sy0] = P(stem, 0), [sx1, sy1] = P(stem, 3); c.moveTo(sx0, sy0); c.lineTo(sx1, sy1);
  const n = 1 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const gy = Math.floor(rnd() * 4), gx = stem === 1 ? (rnd() < 0.5 ? 0 : 2) : stem === 0 ? 1 + Math.floor(rnd() * 2) : Math.floor(rnd() * 2);
    const gy2 = Math.max(0, Math.min(3, gy + (rnd() < 0.5 ? -1 : 1)));
    const [ax, ay] = P(stem, gy), [bx, by] = P(gx, gy2); c.moveTo(ax, ay); c.lineTo(bx, by);
  }
  if (rnd() < 0.3) { const [ax, ay] = P(0, 0), [bx, by] = P(2, 0); c.moveTo(ax, ay); c.lineTo(bx, by); }
  c.stroke();
}

/** 의식 문양(바닥 데칼) — 흰 선(알파). 동심원 · 룬 고리 2줄 · 8각 별 · 꼭짓점 원 · 방사선 */
export function ritualTexture(): THREE.CanvasTexture {
  const cv = memo("ritual", () => {
    const S = 1024, c = document.createElement("canvas"); c.width = c.height = S;
    const x = c.getContext("2d")!, rnd = mulberry(0x7a1a1), C = S / 2;
    x.strokeStyle = "#fff"; x.fillStyle = "#fff"; x.lineCap = "round"; x.lineJoin = "round";
    const ring = (r: number, w: number) => { x.lineWidth = w; x.beginPath(); x.arc(C, C, r, 0, TAU); x.stroke(); };
    ring(500, 7); ring(482, 2.5); ring(392, 3); ring(374, 6); ring(250, 4); ring(232, 2); ring(96, 5); ring(78, 2);
    // 바깥 룬 고리
    const glyphRing = (r: number, n: number, s: number, w: number) => {
      x.lineWidth = w;
      for (let i = 0; i < n; i++) { const a = (i / n) * TAU; x.save(); x.translate(C + Math.cos(a) * r, C + Math.sin(a) * r); x.rotate(a + Math.PI / 2); drawGlyph(x, 0, 0, s, rnd); x.restore(); }
    };
    glyphRing(437, 48, 46, 3.2); glyphRing(312, 32, 40, 3);
    // 8각 별(두 겹 사각형) + 꼭짓점 원
    x.lineWidth = 5;
    for (const off of [0, Math.PI / 4]) { x.beginPath(); for (let k = 0; k <= 4; k++) { const a = off + (k / 4) * TAU; const px = C + Math.cos(a) * 374, py = C + Math.sin(a) * 374; if (k) x.lineTo(px, py); else x.moveTo(px, py); } x.stroke(); }
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; x.lineWidth = 3; x.beginPath(); x.arc(C + Math.cos(a) * 374, C + Math.sin(a) * 374, 26, 0, TAU); x.stroke(); x.beginPath(); x.arc(C + Math.cos(a) * 374, C + Math.sin(a) * 374, 9, 0, TAU); x.fill(); }
    // 안쪽 방사선 + 작은 삼각 표식
    x.lineWidth = 2.5;
    for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU + TAU / 32; x.beginPath(); x.moveTo(C + Math.cos(a) * 100, C + Math.sin(a) * 100); x.lineTo(C + Math.cos(a) * 228, C + Math.sin(a) * 228); x.stroke(); }
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; x.save(); x.translate(C + Math.cos(a) * 160, C + Math.sin(a) * 160); x.rotate(a); x.beginPath(); x.moveTo(-14, -10); x.lineTo(16, 0); x.lineTo(-14, 10); x.closePath(); x.fill(); x.restore(); }
    glyphRing(164, 12, 30, 2.6);
    return c;
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}

/** 세로 룬 띠(오벨리스크·석주 홈) — 흰 획(알파) */
export function runeColumnTexture(seed = 3): THREE.CanvasTexture {
  const cv = memo("runecol" + seed, () => {
    const W = 64, H = 512, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d")!, rnd = mulberry(0x51e0 + seed);
    x.strokeStyle = "#fff"; x.lineWidth = 3.2; x.lineCap = "round"; x.lineJoin = "round";
    for (let i = 0; i < 9; i++) drawGlyph(x, W / 2, 30 + i * 54, 40, rnd);
    return c;
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.wrapT = THREE.RepeatWrapping; return t;
}

// ── 7) 시련의 깃발 — 진홍 모직 + 금실 테두리 + 문장(일식 원반·교차한 두 검·가시 왕관) + 술 ─────────────
export function bannerTexture(): THREE.CanvasTexture {
  const cv = memo("banner", () => {
    const W = 256, H = 768, c = document.createElement("canvas"); c.width = W; c.height = H;
    const x = c.getContext("2d")!, rnd = mulberry(0xba22e);
    // 천(위는 진하고 아래로 갈수록 바랜 진홍) + 모직 결
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#5a0c10"); g.addColorStop(0.55, "#7a141a"); g.addColorStop(1, "#4a0a0e");
    x.fillStyle = g; x.fillRect(0, 0, W, H - 60);
    for (let i = 0; i < 2600; i++) { x.globalAlpha = 0.05 + rnd() * 0.06; x.fillStyle = rnd() < 0.5 ? "#000" : "#c84a40"; x.fillRect(rnd() * W, rnd() * (H - 60), 1 + rnd() * 2, 1); }
    for (let yy = 0; yy < H - 60; yy += 3) { x.globalAlpha = 0.05; x.fillStyle = "#000"; x.fillRect(0, yy, W, 1); }
    x.globalAlpha = 1;
    // 아래 끝: 세 갈래 제비꼬리 + 금술 — 알파로 잘라낸다
    const gold = (a = 1) => { const gg = x.createLinearGradient(0, 0, W, 0); gg.addColorStop(0, `rgba(150,104,40,${a})`); gg.addColorStop(0.5, `rgba(240,200,110,${a})`); gg.addColorStop(1, `rgba(150,104,40,${a})`); return gg; };
    // 테두리(이중 금실)
    x.strokeStyle = gold(); x.lineWidth = 7; x.strokeRect(16, 16, W - 32, H - 110);
    x.lineWidth = 2; x.strokeRect(28, 28, W - 56, H - 134);
    // 상단 장식 띠
    x.fillStyle = gold(); x.fillRect(16, 60, W - 32, 5);
    for (let k = 0; k < 7; k++) { const cx = 40 + k * ((W - 80) / 6); x.beginPath(); x.moveTo(cx, 70); x.lineTo(cx + 9, 86); x.lineTo(cx, 102); x.lineTo(cx - 9, 86); x.closePath(); x.fill(); }
    // 문장 — 가운데
    const C = W / 2, Y = 330;
    x.save(); x.translate(C, Y);
    // 일식 원반 — 길고 짧은 불꽃 광선 12쌍(톱니바퀴처럼 보이지 않게 가늘고 길게, 살짝 휘어짐)
    x.fillStyle = gold();
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * TAU, L = k % 2 ? 84 : 112, w = k % 2 ? 0.07 : 0.1;
      x.beginPath(); x.moveTo(Math.cos(a - w) * 66, Math.sin(a - w) * 66);
      x.quadraticCurveTo(Math.cos(a + 0.04) * (L * 0.8), Math.sin(a + 0.04) * (L * 0.8), Math.cos(a + 0.05) * L, Math.sin(a + 0.05) * L);
      x.quadraticCurveTo(Math.cos(a + w * 0.6) * (L * 0.7), Math.sin(a + w * 0.6) * (L * 0.7), Math.cos(a + w) * 66, Math.sin(a + w) * 66);
      x.closePath(); x.fill();
    }
    x.beginPath(); x.arc(0, 0, 72, 0, TAU); x.fill();
    x.fillStyle = "#3a070a"; x.beginPath(); x.arc(0, 0, 66, 0, TAU); x.fill();
    x.strokeStyle = gold(); x.lineWidth = 4; x.beginPath(); x.arc(0, 0, 58, 0, TAU); x.stroke();
    // 교차한 두 검
    const sword = (rot: number) => {
      x.save(); x.rotate(rot); x.fillStyle = gold();
      x.beginPath(); x.moveTo(-7, -120); x.lineTo(7, -120); x.lineTo(7, 70); x.lineTo(0, 92); x.lineTo(-7, 70); x.closePath(); x.fill(); // 칼날(위가 손잡이 쪽)
      x.fillStyle = "#3a070a"; x.fillRect(-1.5, -112, 3, 175); // 피 홈
      x.fillStyle = gold(); x.fillRect(-30, -126, 60, 9); x.fillRect(-5, -160, 10, 36); x.beginPath(); x.arc(0, -166, 10, 0, TAU); x.fill(); // 가드·손잡이·폼멜
      x.restore();
    };
    sword(0.62); sword(-0.62);
    // 가시 왕관(위)
    x.fillStyle = gold(); x.beginPath(); x.moveTo(-46, -112); for (let k = 0; k <= 6; k++) { const px = -46 + k * (92 / 6); x.lineTo(px, k % 2 ? -150 : -126); } x.lineTo(46, -108); x.closePath(); x.fill();
    x.fillStyle = "#3a070a"; x.fillRect(-40, -122, 80, 6);
    x.restore();
    // 아래 문양 띠 + 룬 한 줄
    x.fillStyle = gold(); x.fillRect(16, 520, W - 32, 4);
    x.strokeStyle = gold(); x.lineWidth = 3; x.lineCap = "round";
    for (let k = 0; k < 4; k++) drawGlyph(x, 52 + k * 51, 568, 34, rnd);
    x.fillRect(16, 612, W - 32, 4);
    // 제비꼬리 — 바닥을 투명하게 깎는다
    x.globalCompositeOperation = "destination-out";
    x.beginPath(); x.moveTo(0, H - 140); x.lineTo(W / 4, H - 60); x.lineTo(W / 2, H - 130); x.lineTo((3 * W) / 4, H - 60); x.lineTo(W, H - 140); x.lineTo(W, H); x.lineTo(0, H); x.closePath(); x.fill();
    x.globalCompositeOperation = "source-over";
    // 술(꼬리 끝 금실)
    x.strokeStyle = gold(); x.lineWidth = 2;
    for (const [tx, ty] of [[W / 4, H - 60], [(3 * W) / 4, H - 60]]) for (let k = -6; k <= 6; k++) { x.beginPath(); x.moveTo(tx + k * 1.6, ty - 4); x.lineTo(tx + k * 2.2, ty + 38 + rnd() * 10); x.stroke(); }
    return c;
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

// ── 7-2) 나무결(UV: u=둘레, v=길이) — 세로 결 + 옹이 + 갈라짐. 평균 밝기 ≈0.5(색은 정점색이 담당) ───────────
export function woodTexture(): THREE.DataTexture {
  const px = memo("wood", () => {
    const W = 128, H = 512, rnd = mulberry(0x3000d), f = tfbm(8, 3, 401), g = tfbm(32, 2, 409);
    const d = new Uint8Array(W * H * 4);
    const knots = Array.from({ length: 5 }, () => ({ x: rnd() * W, y: rnd() * H, r: 4 + rnd() * 7 }));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      let warp = (f(u, v * 0.25) - 0.5) * 18;
      for (const k of knots) { const dx = x - k.x, dy = (y - k.y) * 0.5, dd = Math.hypot(dx, dy); if (dd < k.r * 3) warp += (k.r * 3 - dd) * Math.sign(dx || 1) * 0.6; }
      const ring = Math.sin((x + warp) * 0.55) * 0.5 + 0.5, fine = g(u, v);
      let val = 0.42 + ring * 0.12 + (fine - 0.5) * 0.18;
      for (const k of knots) { const dd = Math.hypot(x - k.x, (y - k.y) * 0.5); if (dd < k.r) val -= (1 - dd / k.r) * 0.22; }
      if (Math.abs(((x * 7 + Math.floor(y / 97) * 13) % W) - 3) < 0.6) val -= 0.12; // 판자 이음 · 갈라짐
      const i = (y * W + x) * 4, c = Math.max(0, Math.min(1, val));
      d[i] = c * 255; d[i + 1] = c * 236; d[i + 2] = c * 214; d[i + 3] = 255;
    }
    return d;
  });
  return dataTex(px, 512, 128);
}

// ── 8) 부드러운 퍼프(연기·구름) ───────────────────────────────────────────────
export function puffTexture(): THREE.CanvasTexture {
  const cv = memo("puff", () => {
    const S = 128, c = document.createElement("canvas"); c.width = c.height = S; const x = c.getContext("2d")!, rnd = mulberry(0x9f0f);
    for (let i = 0; i < 22; i++) { const px = S / 2 + (rnd() - 0.5) * 46, py = S / 2 + (rnd() - 0.5) * 34, r = 18 + rnd() * 26; const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, "rgba(255,255,255,0.42)"); g.addColorStop(0.6, "rgba(255,255,255,0.16)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill(); }
    return c;
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; return t;
}

// ── 9) 바닥 마스크(투기장 전체 1장) — R=접지 음영(AO) · G=그을음 · B=불빛 웅덩이 · A=쌓인 모래 ──────────
export interface MaskStamp { x: number; z: number; r: number; k: number; ch: 0 | 1 | 2 | 3; soft?: number }
export const MASK_SPAN = 256; // 월드 [-128, 128]
// 캔버스(GPU)에 그린 뒤 getImageData 로 읽어오면 동기 되읽기 ×4 로 0.7초 가까이 멈췄다 → 배열에 직접 래스터(가산 합성, 선형 감쇠).
// 0.5m/픽셀이면 접지 음영·그을음·모래 둔덕 같은 부드러운 큰 무늬엔 충분
export function paintMask(stamps: MaskStamp[]): THREE.DataTexture {
  const S = 512, k = S / MASK_SPAN, F = new Float32Array(S * S * 4);
  for (const s of stamps) {
    const px = (s.x + MASK_SPAN / 2) * k, py = (s.z + MASK_SPAN / 2) * k, r = s.r * k, soft = Math.min(0.99, s.soft ?? 0), inv = 1 / (1 - soft);
    const x0 = Math.max(0, Math.floor(px - r)), x1 = Math.min(S - 1, Math.ceil(px + r)), y0 = Math.max(0, Math.floor(py - r)), y1 = Math.min(S - 1, Math.ceil(py + r));
    for (let y = y0; y <= y1; y++) {
      const dy = (y + 0.5 - py) / r;
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - px) / r, d = Math.sqrt(dx * dx + dy * dy); if (d >= 1) continue;
        F[(y * S + x) * 4 + s.ch] += s.k * (d <= soft ? 1 : 1 - (d - soft) * inv);
      }
    }
  }
  const D = new Uint8Array(S * S * 4);
  for (let i = 0; i < D.length; i++) D[i] = Math.min(255, Math.round(F[i] * 255));
  const t = dataTex(D, S); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
