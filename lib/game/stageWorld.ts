import * as THREE from "three";

// ─────────────────────────────────────────────────────────────────────────────
// 스테이지 2~8(테마 1~7) 월드 — 지형 형태 · 지면 색 · 물/용암 판정 · 랜드마크 부지.
//  · 각 테마는 완전히 다른 거시 지형(사구/빙하 호수/용암 강·화산/늪 웅덩이/동굴 벽/뿌리 능선/메사·협곡)
//  · 높이는 1m 격자(StageField)로 한 번 구워 쌍선형 샘플 — 시각 메시와 이동/몬스터가 같은 값을 공유
//  · 맵 끝은 성벽 대신 테마별 자연 경계(설산·절벽·동굴 벽 등)로 솟아오름
//  · 중앙(시작 지점) 반경 ~25m는 완만하게 유지 → 전투 공간 확보
//  · 걸어서 갇히는 함정(가파른 벽으로 둘러싸인 구덩이)이 없도록: 파인 곳은 완만하게, 가파른 곳은 '솟은' 지형만
// ─────────────────────────────────────────────────────────────────────────────

export interface StageCollider { x: number; z: number; r: number; top: number; climb: boolean }
export interface Site { x: number; z: number; r: number }

// ── 결정론적 노이즈 ──────────────────────────────────────────────────────────
function h2(ix: number, iz: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
export function vn(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = h2(ix, iz), b = h2(ix + 1, iz), c = h2(ix, iz + 1), d = h2(ix + 1, iz + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
export function fbm(x: number, z: number, oct: number): number {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vn(x * f + i * 17.3, z * f - i * 9.1); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
/** 능선 노이즈(0..1, 1=날카로운 능선) */
export function ridge(x: number, z: number, oct: number): number {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { const r = 1 - Math.abs(2 * vn(x * f + i * 31.7, z * f + i * 5.3) - 1); s += a * r * r; n += a; a *= 0.5; f *= 2.07; }
  return s / n;
}
export function ss(e0: number, e1: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t);
}
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ── 테마별 랜드마크 부지(지형 평탄화 · 큰 프롭 배치 금지 · 랜드마크 배치 좌표 공유) ─────────
export const SITES: Record<number, Record<string, Site>> = {
  // 초원 평원(고대 수호자의 숲) — 북쪽 성소(참배로 끝) · 참배로 양옆 거대 기사 석상 · 동쪽 룬 환상열석 · 서쪽 가시덩굴 룬 관문 · 쓰러진 거상 · 숲속 연못
  0: { sanctum: { x: 0, z: -98, r: 24 }, guardL: { x: -15, z: -62, r: 8 }, guardR: { x: 15, z: -62, r: 8 }, circle: { x: 66, z: -30, r: 17 }, gate: { x: -86, z: -16, r: 14 }, fallen: { x: 70, z: 58, r: 17 }, pond: { x: -50, z: 68, r: 14 } },
  1: { pyramid: { x: -6, z: -86, r: 28 }, bones: { x: 64, z: 26, r: 22 }, ruins: { x: -70, z: 30, r: 24 }, cactusA: { x: 92, z: -64, r: 8 }, cactusB: { x: -104, z: -40, r: 8 } },
  2: { citadel: { x: 0, z: -96, r: 38 }, lake: { x: 50, z: 34, r: 24 }, pillars: { x: -62, z: 18, r: 24 } },
  3: { volcano: { x: 6, z: -112, r: 58 }, lake: { x: -78, z: 42, r: 24 }, castle: { x: 74, z: -18, r: 22 }, fall: { x: 58, z: 56, r: 10 } },
  4: { grove: { x: -56, z: -42, r: 30 }, tree: { x: 62, z: -40, r: 18 }, shrine: { x: 20, z: 78, r: 16 } },
  5: { gate: { x: 0, z: -98, r: 22 }, clusterA: { x: -64, z: -22, r: 16 }, clusterB: { x: 66, z: 10, r: 16 }, clusterC: { x: -20, z: 74, r: 14 } },
  6: { tree: { x: 4, z: -84, r: 26 }, graves: { x: -66, z: 30, r: 22 }, log: { x: 66, z: 40, r: 14 } },
  7: { castle: { x: -34, z: -96, r: 32 }, golem: { x: 74, z: -46, r: 16 }, spires: { x: 60, z: 70, r: 18 } },
};
export const LAVA_Y = -3.0;     // 용암 수면(전역 평면)
export const SWAMP_Y = -0.55;   // 독 늪 수면(전역 평면)
export const ICE_Y = -2.15;     // 얼어붙은 호수 빙판
export const POND_Y = -0.9;     // 초원 숲속 연못 수면(얕게 — 걸어서 건널 수 있음)

/** 초원 참배로(시작 지점 → 북쪽 성소) 중심선까지 거리. 길 구간 밖이면 큰 값 */
export function meadowPathD(x: number, z: number): number {
  if (z > -10 || z < -86) return 99 + Math.min(Math.abs(z + 10), Math.abs(z + 86));
  return Math.abs(x - 2.4 * Math.sin(z * 0.07));
}

// 용암 강 중심선 — 화산 기슭 → 서쪽 용암 호수 / 동쪽 강(폭포 쪽)
export function lavaRiverW(z: number): number { return -34 + 20 * Math.sin(z * 0.024 + 0.4) + 7 * Math.sin(z * 0.07); }
export function lavaRiverE(x: number): number { return 54 + 15 * Math.sin(x * 0.026 + 1.2) + 6 * Math.sin(x * 0.075); }
// 황야 협곡 중심선(회전 좌표)
function canyonD(x: number, z: number): number {
  const u = x * 0.6 + z * 0.8, v = -x * 0.8 + z * 0.6;
  return Math.abs(u - (58 + 18 * Math.sin(v * 0.02) + 6 * Math.sin(v * 0.06)));
}

function flat(h: number, x: number, z: number, s: Site, feather: number, target: number): number {
  const w = ss(s.r + feather, s.r, Math.hypot(x - s.x, z - s.z));
  return h + (target - h) * w;
}

/** 테마별 해석적 지형 높이(격자 굽기 원천) */
export function stageRawHeight(t: number, A: number, x: number, z: number): number {
  const r = Math.hypot(x, z);
  const core = ss(20, 60, r);                     // 0 = 중앙 전투 공간(완만)
  const edge = ss(A - 26, A + 20, r);              // 자연 경계(맵 끝으로 솟음)
  const S = SITES[t] ?? {};
  let h = 0;
  switch (t) {
    case 0: { // 초원 평원 — 완만한 초지(중앙) + 숲 언덕(바깥) + 이끼 노두 + 참배로·성소 평탄화 + 얕은 연못
      h = (fbm(x * 0.013 + 4, z * 0.013 - 9, 4) - 0.5) * 10 * (0.3 + 0.7 * core);
      h += (fbm(x * 0.05 + 2, z * 0.05 + 5, 3) - 0.5) * 1.5;
      h += ss(58, 112, r) * fbm(x * 0.02 - 6, z * 0.02 + 3, 3) * 8;               // 숲 언덕
      h += Math.pow(ridge(x * 0.03 + 8, z * 0.03 - 2, 2), 4) * 2.0 * ss(30, 60, r); // 낮은 이끼 노두
      h *= 1 - 0.75 * ss(9, 2.5, meadowPathD(x, z));                               // 참배로(살짝 다져진 길)
      h = flat(h, x, z, S.sanctum, 18, 0.9);
      h = flat(h, x, z, S.guardL, 9, 0.5);
      h = flat(h, x, z, S.guardR, 9, 0.5);
      h = flat(h, x, z, S.circle, 16, 2.0);                                        // 낮은 언덕 위 환상열석
      h = flat(h, x, z, S.gate, 10, h * 0.5 + 0.4);
      h = flat(h, x, z, S.fallen, 10, h * 0.6);
      const P = S.pond, dp = Math.hypot(x - P.x, z - P.z);
      h += (POND_Y - 0.65 - h) * ss(P.r + 11, P.r - 2, dp);                        // 연못(완만한 물가 — 갇히지 않음)
      h += edge * edge * (26 + fbm(x * 0.03, z * 0.03, 3) * 24);
      break;
    }
    case 1: { // 황금 사막 — 바람 방향으로 늘어선 초승달 사구(완만한 바람받이 + 가파른 미끄럼면)
      const ca = Math.cos(0.55), sa = Math.sin(0.55);
      const u = x * ca + z * sa + (fbm(x * 0.008 + 3, z * 0.008 - 1, 3) - 0.5) * 70, v = -x * sa + z * ca;
      let p = u / 46 + (fbm(v * 0.01, 7.3, 2) - 0.5) * 1.2; p -= Math.floor(p);
      const prof = p < 0.7 ? Math.pow(p / 0.7, 1.6) : Math.pow((1 - p) / 0.3, 1.15);
      const amp = 3 + 8.5 * fbm(v * 0.015 + 11, u * 0.004, 3);
      h = prof * amp * (0.2 + 0.8 * core) + (fbm(x * 0.05, z * 0.05, 3) - 0.5) * 1.4;
      h = flat(h, x, z, S.pyramid, 16, 0.6);
      h = flat(h, x, z, S.ruins, 12, h * 0.4);
      h += edge * edge * (30 + ridge(x * 0.02, z * 0.02, 3) * 28);
      break;
    }
    case 2: { // 설원 빙하 — 완만한 설원 + 바깥 빙하 능선 + 얼어붙은 호수 + 성채 고원
      h = (fbm(x * 0.02 + 5, z * 0.02 - 2, 4) - 0.5) * 7 + Math.sin(x * 0.05) * Math.cos(z * 0.045) * 1.4;
      h += Math.pow(ridge(x * 0.016 + 2, z * 0.016 + 9, 3), 2.2) * 8 * ss(45, 100, r);
      const L = S.lake, dl = Math.hypot(x - L.x, z - L.z);
      h += (ICE_Y - 0.35 - h) * ss(L.r + 14, L.r - 1, dl);
      h = flat(h, x, z, S.citadel, 18, 2.5);
      h = flat(h, x, z, S.pillars, 12, 0.8);
      h += edge * edge * (44 + Math.pow(ridge(x * 0.022, z * 0.022, 4), 1.4) * 60);
      break;
    }
    case 3: { // 용암 지역 — 현무암 대지 + 솟은 현무암 고원 + 용암 강/호수(트렌치) + 화산
      h = (fbm(x * 0.018, z * 0.018, 4) - 0.5) * 6 + 1.6;
      const m = fbm(x * 0.012 + 40, z * 0.012 - 17, 3);
      h += ss(0.56, 0.6, m) * 8 * ss(40, 62, r) + ss(0.64, 0.67, m) * 5 * ss(40, 62, r);
      const dW = Math.abs(x - lavaRiverW(z)) + (z < -70 ? 99 : 0) * ss(-70, -80, z);
      const dE = Math.abs(z - lavaRiverE(x)) + (x < 10 ? 99 : 0) * ss(10, 0, x);
      const dL = Math.hypot(x - S.lake.x, z - S.lake.z) - S.lake.r;
      const carve = Math.max(ss(14, 3.5, dW), ss(14, 3.5, dE), ss(14, 0, dL));
      h += (LAVA_Y - 1.6 - h) * carve;
      const V = S.volcano, dv = Math.hypot(x - V.x, z - V.z);
      h += 66 * Math.pow(Math.max(0, 1 - dv / 64), 1.35) * (1 + (fbm(x * 0.06, z * 0.06, 3) - 0.5) * 0.25);
      h -= ss(12, 4, dv) * 16; // 분화구
      h = flat(h, x, z, S.castle, 12, 3.2);
      h += edge * edge * (32 + ridge(x * 0.025, z * 0.025, 4) * 34);
      break;
    }
    case 4: { // 독기 늪지 — 낮은 지대 + 유기적인 독 웅덩이 + 이끼 둔덕
      h = (fbm(x * 0.03 + 9, z * 0.03 + 1, 4) - 0.5) * 3.2 + 0.45;
      const pool = fbm(x * 0.022 - 13, z * 0.022 + 6, 3);
      h -= ss(0.5, 0.35, pool) * 2.7 * ss(14, 30, r);
      h += Math.max(0, fbm(x * 0.08 + 3, z * 0.08 - 5, 2) - 0.56) * 6;
      h = flat(h, x, z, S.grove, 10, 0.5);
      h = flat(h, x, z, S.shrine, 10, 0.9);
      h += edge * edge * (24 + fbm(x * 0.03, z * 0.03, 3) * 22);
      break;
    }
    case 5: { // 수정 동굴 — 기복 있는 동굴 바닥 + 솟은 암반 대지 + 사방을 두른 높은 동굴 벽
      h = (fbm(x * 0.025, z * 0.025, 4) - 0.5) * 5;
      const m = fbm(x * 0.016 - 8, z * 0.016 + 21, 3);
      h += ss(0.58, 0.62, m) * 7 * ss(36, 58, r);
      h = flat(h, x, z, S.gate, 14, 1.2);
      const wall = ss(A - 24, A + 4, r);
      h += wall * wall * (62 + fbm(x * 0.04, z * 0.04, 4) * 34) + Math.pow(ridge(x * 0.05, z * 0.05, 3), 3) * 10 * wall;
      break;
    }
    case 6: { // 고목의 숲 — 완만한 구릉 + 거대 뿌리 능선 + 세계수 둔덕
      h = (fbm(x * 0.016 + 1, z * 0.016 + 2, 4) - 0.5) * 12 * (0.35 + 0.65 * core);
      h += Math.pow(ridge(x * 0.03 + 5, z * 0.03 - 3, 2), 6) * 2.6;
      h = flat(h, x, z, S.tree, 24, 3.2);
      h = flat(h, x, z, S.graves, 12, h * 0.5 + 0.5);
      h += edge * edge * (28 + fbm(x * 0.03, z * 0.03, 3) * 20);
      break;
    }
    case 7: { // 메마른 황야 — 깎아지른 메사(2단) + 마른 협곡 + 성 유적 부지
      h = (fbm(x * 0.02, z * 0.02, 4) - 0.5) * 4;
      const m = fbm(x * 0.011 + 70, z * 0.011 - 30, 4), keep = ss(40, 64, r);
      h += (ss(0.57, 0.6, m) * 16 + ss(0.66, 0.685, m) * 9) * keep + (fbm(x * 0.07, z * 0.07, 2) - 0.5) * 1.2 * ss(0.57, 0.6, m);
      h -= ss(13, 2, canyonD(x, z)) * 3.6 * ss(30, 48, r);
      h = flat(h, x, z, S.castle, 14, 2.6);
      h = flat(h, x, z, S.golem, 10, h);
      h += edge * edge * (34 + ss(0.45, 0.5, fbm(x * 0.02, z * 0.02, 3)) * 30);
      break;
    }
  }
  return h;
}

/** 1m 격자로 구운 테마 지형 + 물/색/부지 판정 */
export class StageField {
  private grid: Float32Array;
  private n: number; private half: number;
  constructor(readonly theme: number, readonly arena: number, size: number) {
    this.half = size / 2; this.n = Math.ceil(size);
    const N = this.n, g = new Float32Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) {
      const z = -this.half + (j / N) * size;
      for (let i = 0; i <= N; i++) g[j * (N + 1) + i] = stageRawHeight(theme, arena, -this.half + (i / N) * size, z);
    }
    this.grid = g;
  }
  height(x: number, z: number): number {
    const N = this.n, span = this.half * 2;
    const fx = (x + this.half) / span * N, fz = (z + this.half) / span * N;
    if (fx < 0 || fz < 0 || fx >= N || fz >= N) return stageRawHeight(this.theme, this.arena, x, z);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, R = N + 1, k = j * R + i, g = this.grid;
    return (g[k] * (1 - tx) + g[k + 1] * tx) * (1 - tz) + (g[k + R] * (1 - tx) + g[k + R + 1] * tx) * tz;
  }
  /** 물/용암 위(스캐터·지면커버 배치 금지) */
  water(x: number, z: number): boolean {
    if (this.theme === 0) { const P = SITES[0].pond; return Math.hypot(x - P.x, z - P.z) < P.r + 1.5; }
    if (this.theme === 3) return this.height(x, z) < LAVA_Y + 0.15;
    if (this.theme === 4) return this.height(x, z) < SWAMP_Y - 0.05;
    if (this.theme === 2) { const L = SITES[2].lake; return Math.hypot(x - L.x, z - L.z) < L.r + 2; }
    return false;
  }
  /** 랜드마크 부지(큰 프롭 배치 금지) */
  reserved(x: number, z: number, pad = 0): boolean {
    const S = SITES[this.theme]; if (!S) return false;
    for (const k in S) { const s = S[k]; if (Math.hypot(x - s.x, z - s.z) < s.r + pad) return true; }
    if (this.theme === 0 && meadowPathD(x, z) < 4 + pad) return true; // 참배로 위엔 큰 프롭 금지
    if (this.theme === 3) { if (Math.abs(x - lavaRiverW(z)) < 9 && z > -75) return true; if (Math.abs(z - lavaRiverE(x)) < 9 && x > 5) return true; }
    return false;
  }

  /** 지면 버텍스 색 — 1.0 초과 성분은 셰이더에서 발광(블룸)으로 바뀜 */
  color(x: number, z: number, y: number, slope: number, ao: number, out: THREE.Color): THREE.Color {
    const c = out, t = this.theme;
    const mix = (hex: number, k: number) => { if (k <= 0) return; _t.setHex(hex); c.lerp(_t, Math.min(1, k)); };
    switch (t) {
      case 0: { // 초원: 짙은 초지 + 서늘한/마른 패치 + 라벤더 들판 기운 + 숲 바닥(낙엽·이끼) + 참배로 흙 + 연못가 진흙
        const r = Math.hypot(x, z);
        c.setHex(0x52803c);
        mix(0x3b6632, ss(0.55, 0.3, fbm(x * 0.03, z * 0.03, 3)) * 0.7);
        mix(0x86984a, ss(0.6, 0.82, fbm(x * 0.025 + 7, z * 0.025 - 3, 3)) * 0.45);
        mix(0x56657a, ss(0.6, 0.76, fbm(x * 0.04 - 11, z * 0.04 + 6, 2)) * 0.22 * (1 - ss(60, 90, r)));
        const f = ss(66, 104, r);
        mix(0x3e3826, f * 0.7);                                                     // 숲 바닥 낙엽
        mix(0x2f4526, f * ss(0.45, 0.7, fbm(x * 0.08, z * 0.08, 2)) * 0.65);       // 숲 바닥 이끼
        mix(0x666a5c, ss(0.35, 0.7, slope));                                        // 노두 바위
        mix(0x7e6e52, ss(4.2, 1.2, meadowPathD(x, z)) * 0.85);                      // 참배로 흙
        const P = SITES[0].pond, dp = Math.hypot(x - P.x, z - P.z);
        mix(0x3f3a2a, ss(P.r + 6, P.r, dp) * 0.8);                                  // 연못가 진흙
        const Sa = SITES[0].sanctum; mix(0x6f6e60, ss(Sa.r + 2, Sa.r - 6, Math.hypot(x - Sa.x, z - Sa.z)) * 0.45);
        c.multiplyScalar(0.93 + vn(x * 0.6, z * 0.6) * 0.12);
        break;
      }
      case 1: { // 사막: 사구 마루 밝게 / 미끄럼면 그늘 / 경사 사암 노출 / 바람 무늬
        const ca = Math.cos(0.55), sa = Math.sin(0.55);
        const u = x * ca + z * sa + (fbm(x * 0.008 + 3, z * 0.008 - 1, 3) - 0.5) * 70, v = -x * sa + z * ca;
        let p = u / 46 + (fbm(v * 0.01, 7.3, 2) - 0.5) * 1.2; p -= Math.floor(p);
        c.setHex(0xd8b578);
        mix(0xf3d9a0, ss(0.5, 0.7, p) * (1 - ss(0.7, 0.76, p)) * 0.8);   // 마루 햇빛
        mix(0xa98352, ss(0.72, 0.9, p) * 0.55);                          // 미끄럼면 그늘
        mix(0xc7a066, ss(0.55, 0.8, fbm(x * 0.04, z * 0.04, 3)) * 0.5);  // 넓은 얼룩
        mix(0x9b6a45, ss(0.3, 0.6, slope));                              // 사암 노출
        c.multiplyScalar(0.94 + Math.sin(u * 1.6 + vn(x * 0.3, z * 0.3) * 4) * 0.035); // 바람 무늬
        if (y > 20) mix(0x8a5d3d, ss(20, 40, y) * 0.6);
        break;
      }
      case 2: { // 설원: 눈 + 그늘 푸른빛 + 노출 암반 + 얼음 호수 주변 + 바람결
        c.setHex(0xd6e2ee);
        mix(0x9cb2cb, ss(0.55, 0.25, fbm(x * 0.03 + 7, z * 0.03, 3)) * 0.7);
        mix(0x4a5566, ss(0.42, 0.75, slope));
        if (slope > 0.42) mix(0xd2deea, ss(0.5, 0.7, fbm(x * 0.2, z * 0.2, 2)) * 0.5); // 바위 위 눈 얼룩
        const L = SITES[2].lake, dl = Math.hypot(x - L.x, z - L.z);
        mix(0x88b8d4, ss(L.r + 10, L.r, dl) * 0.6);
        c.multiplyScalar(0.95 + vn(x * 0.5, z * 0.25) * 0.08);
        if (y > 26) mix(0xe6eef6, 0.35);
        break;
      }
      case 3: { // 용암: 현무암 + 재 + 발광 균열 + 용암 가장자리 작열 테두리 + 화산 사면
        c.setHex(0x2b2220);
        mix(0x161010, ss(0.5, 0.25, fbm(x * 0.05, z * 0.05, 3)) * 0.8);
        mix(0x5a4a44, ss(6, 14, y) * 0.5);                                         // 고지대 재
        mix(0x1a1412, ss(0.3, 0.7, slope) * 0.7);
        mix(0x3a1a10, ss(LAVA_Y + 2.5, LAVA_Y + 0.2, y) * 0.8); // 용암가 그을린 띠(발광은 applyGroundGlow)
        const V = SITES[3].volcano, dv = Math.hypot(x - V.x, z - V.z);
        if (dv < 64) mix(0x3c302c, ss(64, 20, dv) * 0.5);
        break;
      }
      case 4: { // 늪: 진흙(물가) + 이끼 + 보랏빛 균사 + 둔덕 밝은 이끼
        c.setHex(0x34442a);
        mix(0x24311d, ss(0.5, 0.3, fbm(x * 0.04, z * 0.04, 3)) * 0.8);
        mix(0x5a7034, ss(0.55, 0.75, fbm(x * 0.06 + 4, z * 0.06, 3)) * 0.6);
        mix(0x4a2d58, ss(0.62, 0.78, fbm(x * 0.05 - 9, z * 0.05 + 3, 3)) * 0.7);
        mix(0x2a2318, ss(SWAMP_Y + 0.7, SWAMP_Y - 0.1, y) * 0.9);                  // 물가 진흙
        mix(0x6f8a40, ss(1.1, 2.4, y) * 0.5);                                      // 둔덕 마른 이끼
        mix(0x3a3328, ss(0.4, 0.7, slope));
        break;
      }
      case 5: { // 수정 동굴: 보랏빛 암반 + 발광 수정 광맥(파랑/분홍) + 벽면 어둡게
        c.setHex(0x3a3552);
        mix(0x272338, ss(0.5, 0.25, fbm(x * 0.04, z * 0.04, 3)) * 0.8);
        mix(0x5a5684, ss(0.6, 0.8, fbm(x * 0.07 + 2, z * 0.07, 3)) * 0.4);
        mix(0x1e1a2c, ss(0.35, 0.75, slope) * 0.8);
        if (y > 18) mix(0x15121f, ss(18, 50, y) * 0.7); // 광맥 발광은 applyGroundGlow
        break;
      }
      case 6: { // 고목 숲: 검은 부엽토 + 이끼 + 낙엽 + 뿌리 능선 나무껍질
        c.setHex(0x3b3023);
        mix(0x4e5e34, ss(0.5, 0.72, fbm(x * 0.05 + 1, z * 0.05 + 8, 3)) * 0.75);
        mix(0x7a5530, ss(0.6, 0.8, fbm(x * 0.09 - 6, z * 0.09, 2)) * 0.45);
        const rd = Math.pow(ridge(x * 0.03 + 5, z * 0.03 - 3, 2), 6);
        mix(0x4a3826, ss(0.25, 0.6, rd) * 0.8);
        mix(0x2a241c, ss(0.35, 0.7, slope) * 0.7);
        break;
      }
      case 7: { // 황야: 붉은 지층 띠(높이) + 갈라진 점토 평지 + 협곡 바닥
        const BANDS = [0xb8693e, 0xd8a06a, 0x95512f, 0xe2b57e, 0x7c4a30, 0xc98450];
        const bi = (y * 0.42 + vn(x * 0.03, z * 0.03) * 1.4);
        const b0 = Math.floor(bi), bf = bi - b0;
        c.setHex(BANDS[((b0 % 6) + 6) % 6]); _t.setHex(BANDS[(((b0 + 1) % 6) + 6) % 6]); c.lerp(_t, ss(0.75, 1, bf));
        const flatK = 1 - ss(0.25, 0.5, slope);
        _t.setHex(0xc79b6c); c.lerp(_t, flatK * 0.55);
        const crack = Math.min(Math.abs(vn(x * 0.32, z * 0.32) - 0.5), Math.abs(vn(x * 0.75 + 3, z * 0.75) - 0.5) * 1.4);
        mix(0x4e3020, ss(0.03, 0.0, crack) * flatK * 0.85);
        mix(0x6a4430, ss(10, 2, canyonD(x, z)) * 0.5);
        break;
      }
    }
    // 베이크드 AO(오목부 음영)
    c.multiplyScalar(1 - Math.min(0.3, Math.max(0, ao)));
    return c;
  }
}
const _t = new THREE.Color();

/** 테마 지면 디테일 노멀맵(캔버스 높이 → Sobel) — 사구 물결/눈결/현무암 균열/이끼 덩이/결정면/낙엽/갈라진 점토 */
export function makeDetailNormal(theme: number, repeat: number, aniso: number): THREE.Texture {
  const S = 256, rnd = mulberry(0x51a6e + theme * 977);
  const cv = document.createElement("canvas"); cv.width = cv.height = S;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = "#808080"; ctx.fillRect(0, 0, S, S);
  const blob = (n: number, r0: number, r1: number, a: number) => {
    for (let i = 0; i < n; i++) {
      const x = rnd() * S, y = rnd() * S, r = r0 + rnd() * (r1 - r0), v = rnd() < 0.5 ? 210 : 50;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, `rgba(${v},${v},${v},${a})`); g.addColorStop(1, "rgba(128,128,128,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.fill();
      }
    }
  };
  const cracks = (n: number, w: number, dark: number) => {
    ctx.lineWidth = w; ctx.strokeStyle = `rgb(${dark},${dark},${dark})`; ctx.lineJoin = "round";
    for (let i = 0; i < n; i++) { let x = rnd() * S, y = rnd() * S; ctx.beginPath(); ctx.moveTo(x, y); for (let s = 0; s < 6; s++) { x += (rnd() - 0.5) * 46; y += (rnd() - 0.5) * 46; ctx.lineTo(x, y); } ctx.stroke(); }
  };
  switch (theme) {
    case 0: blob(110, 5, 20, 0.35); ctx.lineCap = "round"; for (let i = 0; i < 420; i++) { const x = rnd() * S, y = rnd() * S, a = -Math.PI / 2 + (rnd() - 0.5) * 1.1, l = 5 + rnd() * 9, v = rnd() < 0.5 ? 205 : 60; ctx.strokeStyle = `rgba(${v},${v},${v},0.45)`; ctx.lineWidth = 1.2 + rnd(); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke(); } break;
    case 1: blob(30, 20, 60, 0.25); ctx.lineWidth = 2.2; for (let y = 0; y < S; y += 9) { ctx.strokeStyle = "rgba(200,200,200,0.55)"; ctx.beginPath(); for (let x = 0; x <= S; x += 4) { const yy = y + Math.sin(x * 0.07 + y * 0.3) * 3; if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); } ctx.stroke(); } break;
    case 2: blob(70, 10, 40, 0.3); ctx.lineWidth = 1.5; for (let i = 0; i < 160; i++) { const x = rnd() * S, y = rnd() * S; ctx.strokeStyle = "rgba(220,220,220,0.4)"; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 18 + rnd() * 20, y + (rnd() - 0.5) * 4); ctx.stroke(); } break;
    case 3: blob(50, 12, 36, 0.35); cracks(26, 3, 30); cracks(30, 1.2, 60); break;
    case 4: blob(120, 6, 26, 0.4); break;
    case 5: blob(30, 14, 40, 0.3); for (let i = 0; i < 80; i++) { const x = rnd() * S, y = rnd() * S, r = 6 + rnd() * 14; ctx.fillStyle = `rgba(${rnd() < 0.5 ? 220 : 50},${0},${0},0)`; ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath(); const v = rnd() < 0.5 ? 200 : 60; ctx.fillStyle = `rgba(${v},${v},${v},0.35)`; ctx.fill(); } break;
    case 6: blob(60, 8, 30, 0.35); for (let i = 0; i < 300; i++) { const x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI; const v = rnd() < 0.5 ? 200 : 60; ctx.fillStyle = `rgba(${v},${v},${v},0.35)`; ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, 0, 5, 2.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); } break;
    case 7: blob(30, 16, 50, 0.25); cracks(60, 2.4, 40); break;
  }
  const d = ctx.getImageData(0, 0, S, S).data, at = (x: number, y: number) => d[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  const out = ctx.createImageData(S, S), o = out.data, k = theme === 3 || theme === 7 ? 2.6 : 2.2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * k, dy = (at(x, y + 1) - at(x, y - 1)) * k, il = 1 / Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    o[i] = (-dx * il * 0.5 + 0.5) * 255; o[i + 1] = (-dy * il * 0.5 + 0.5) * 255; o[i + 2] = il * 255; o[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(repeat, repeat); tex.anisotropy = aniso; tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/** 지형 발광 패치(픽셀 셰이더, 월드 좌표) — 용암: 갈라진 균열 + 용암가 작열 / 수정: 파랑·분홍 광맥. 평지에만, 블룸으로 빛남 */
export function applyGroundGlow(mat: THREE.MeshStandardMaterial, theme: number) {
  const lava = theme === 3;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGW; varying vec3 vGN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGW = (modelMatrix * vec4(position, 1.0)).xyz; vGN = normalize(mat3(modelMatrix) * normal);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vGW; varying vec3 vGN;
        float gH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(gH(i), gH(i+vec2(1,0)), f.x), mix(gH(i+vec2(0,1)), gH(i+vec2(1,1)), f.x), f.y); }
        vec2 gH2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
        // 보로노이 경계(F2-F1) — 각진 다각형 균열선
        float gEdge(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 r = g + gH2(i + g) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
          return sqrt(d2) - sqrt(d1); }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        {
          vec2 p = vGW.xz;
          float flatk = smoothstep(0.75, 0.92, normalize(vGN).y);
          float patchy = smoothstep(0.38, 0.62, gN(p * 0.045)) * flatk;                                    // 일부 구역·평지만 빛남(끊긴 균열)
          float lines = 0.0;
          if (patchy > 0.003) { // 빛나지 않는 구역은 보로노이(9셀 탐색) 계산 자체를 건너뜀
            float big = 1.0 - smoothstep(0.0, 0.05, gEdge(p * ${lava ? "0.14" : "0.11"}));               // 굵은 균열
            float fine = patchy > 0.4 ? 1.0 - smoothstep(0.0, 0.04, gEdge(p * ${lava ? "0.42" : "0.33"} + 7.0)) : 0.0; // 잔금(진한 구역만)
            lines = (big * 0.9 + fine * 0.35 * patchy) * patchy;
          }
          ${lava
            ? `float rim = smoothstep(${(LAVA_Y + 0.7).toFixed(2)}, ${(LAVA_Y + 0.02).toFixed(2)}, vGW.y);
               totalEmissiveRadiance += vec3(1.25, 0.27, 0.03) * lines + vec3(0.9, 0.18, 0.02) * rim;`
            : `float inside = 1.0 - smoothstep(118.0, 132.0, length(p));
               vec3 cA = vec3(0.3, 0.85, 1.5), cB = vec3(1.35, 0.45, 1.5);
               totalEmissiveRadiance += mix(cA, cB, smoothstep(0.42, 0.58, gN(p * 0.02))) * lines * inside * 0.6;`}
        }`);
  };
  mat.customProgramCacheKey = () => "stageglow_" + theme;
}
