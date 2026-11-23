// ═══════════════════════════════════════════════════════════════
//  절차적 고품질 효과음 엔진 (WebAudio)
//  - 외부 음원 파일 없이 노이즈·필터·피치 엔벨로프·FM(금속/종)·왜곡·포먼트로
//    실제 소리에 가까운 타격/베기/총성/폭발/번개/얼음/마법/보스 포효를 합성한다.
//  - 마스터: 드라이 + 절차적 리버브(공간감) → 컴프레서(리미터) → 출력
//  - 같은 소리 연타 제한(rate limit) + 동시 발음 수 제한으로 성능/귀 피로 방지
// ═══════════════════════════════════════════════════════════════

export type SfxElem = "phys" | "fire" | "ice" | "dark" | "holy" | "poison" | "lightning" | "earth";
export type SfxName =
  | "swing" | "swingHeavy" | "slashHit" | "hitHeavy" | "hitTick" | "metalHit" | "punch" | "megaPunch" | "darkSlash" | "crit"
  | "rifle" | "shotgun" | "bow" | "arrowHit" | "bulletHit" | "laser" | "flame" | "magicShot" | "orbHit"
  | "cast" | "elemHit" | "explosion" | "thunder" | "zap" | "slam" | "quake" | "roar" | "whooshBig" | "charge" | "beam"
  | "spike" | "meteorFall" | "teleport" | "alarm" | "chime" | "pluck" | "tick" | "thud" | "darkCast"
  | "xp" | "coin" | "heal" | "levelUp" | "upgrade" | "jump" | "doubleJump" | "hurt" | "die" | "bossDeath" | "gameOver" | "chest" | "key"
  | "uiHover" | "uiClick" | "uiConfirm" | "uiBack" | "uiStart" | "uiMagic";

export interface PlayOpts { vol?: number; pitch?: number; size?: number; delay?: number; dur?: number; elem?: SfxElem; freq?: number }

/** 이펙트 색 → 속성(보스 스킬 사운드 테마) */
export function elemOfColor(hex: number): SfxElem {
  const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.18) return "phys";
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
  if (h < 36 || h >= 340) return "fire";
  if (h < 66) return "holy";
  if (h < 165) return "poison";
  if (h < 232) return "ice";
  return "dark";
}

// 같은 소리 최소 간격(초) — 대량 타격 시 소리가 뭉개지지 않게
const RATE: Partial<Record<SfxName, number>> = {
  slashHit: 0.05, hitTick: 0.045, hitHeavy: 0.06, bulletHit: 0.05, arrowHit: 0.05, orbHit: 0.07, metalHit: 0.08, crit: 0.07,
  rifle: 0.06, shotgun: 0.1, bow: 0.06, laser: 0.07, flame: 0.12, magicShot: 0.06, swing: 0.06,
  explosion: 0.07, slam: 0.07, elemHit: 0.06, spike: 0.06, zap: 0.05, tick: 0.035, xp: 0.035, coin: 0.05, die: 0.045,
  hurt: 0.12, quake: 0.5, roar: 0.4, thunder: 0.15, chime: 0.03, pluck: 0.03, alarm: 0.05,
};
// 소리별 음량 보정(오프라인 렌더 측정값 기준으로 체감 음량을 맞춤)
const GAIN: Partial<Record<SfxName, number>> = {
  alarm: 4, magicShot: 2.2, bow: 1.8, crit: 1.8, teleport: 2.5, tick: 2.5, jump: 2, doubleJump: 1.8, spike: 2, die: 1.6,
  xp: 1.8, hitTick: 1.4, arrowHit: 1.5, bulletHit: 1.3, orbHit: 1.6, zap: 1.6, pluck: 1.6, swing: 1.3, laser: 1.4, flame: 1.3,
};
const PRIORITY = new Set<SfxName>(["roar", "bossDeath", "levelUp", "gameOver", "hurt", "explosion", "megaPunch", "thunder"]);
type NoiseK = 0 | 1 | 2; // 화이트·핑크·브라운

export class SoundFx {
  private ctx: BaseAudioContext | null = null;
  private bus!: GainNode; private dry!: GainNode; private rev!: GainNode;
  private nb: AudioBuffer[] = [];
  private curves = new Map<number, Float32Array<ArrayBuffer>>();
  private last = new Map<string, number>();
  private busy: number[] = [];
  private vol = 1;

  constructor(ctx?: BaseAudioContext) {
    try { if (typeof localStorage !== "undefined" && localStorage.getItem("pd_mute") === "1") this.vol = 0; } catch { /* 저장소 차단 */ }
    if (ctx) this.init(ctx);
  }

  /** 사용자 제스처에서 호출 — 컨텍스트 생성/재개 */
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try { this.init(new AC()); } catch { this.ctx = null; }
    }
    const c = this.ctx as AudioContext | null;
    if (c && c.state === "suspended" && typeof c.resume === "function") void c.resume();
  }
  setVolume(v: number) { this.vol = Math.max(0, Math.min(1.5, v)); if (this.bus) this.bus.gain.value = 0.62 * this.vol; }

  private init(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 8; comp.attack.value = 0.002; comp.release.value = 0.22;
    this.bus = ctx.createGain(); this.bus.gain.value = 0.62 * this.vol;
    // 저역 살짝 보강(타격의 무게감) + 거친 초고역 정리
    const shelf = ctx.createBiquadFilter(); shelf.type = "lowshelf"; shelf.frequency.value = 120; shelf.gain.value = 3;
    const top = ctx.createBiquadFilter(); top.type = "lowpass"; top.frequency.value = 15000;
    this.bus.connect(shelf); shelf.connect(top); top.connect(comp); comp.connect(ctx.destination);
    this.dry = ctx.createGain(); this.dry.connect(this.bus);
    // 절차적 리버브(야외 전장 — 2.3초 꼬리, 고역 감쇠)
    const conv = ctx.createConvolver(); conv.buffer = this.makeIR(ctx, 2.3);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 4800;
    const wet = ctx.createGain(); wet.gain.value = 0.42;
    this.rev = ctx.createGain(); this.rev.connect(conv); conv.connect(lp); lp.connect(wet); wet.connect(this.bus);
    // 노이즈 버퍼(3초)
    const sr = ctx.sampleRate, n = Math.floor(sr * 3);
    const w = ctx.createBuffer(1, n, sr), p = ctx.createBuffer(1, n, sr), b = ctx.createBuffer(1, n, sr);
    const wd = w.getChannelData(0), pd = p.getChannelData(0), bd = b.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 2 - 1; wd[i] = x;
      b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759; b2 = 0.969 * b2 + x * 0.153852; b3 = 0.8665 * b3 + x * 0.3104856;
      b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898; pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11; b6 = x * 0.115926;
      br = (br + 0.02 * x) / 1.02; bd[i] = br * 3.5;
    }
    this.nb = [w, p, b];
  }
  private makeIR(ctx: BaseAudioContext, sec: number) {
    const sr = ctx.sampleRate, n = Math.floor(sr * sec), ir = ctx.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n, x = Math.random() * 2 - 1;
        lp += (x - lp) * (0.5 - t * 0.38); // 시간이 갈수록 어두워지는 꼬리
        const early = i < sr * 0.08 && Math.random() < 0.004 ? (Math.random() * 2 - 1) * 2.5 : 0; // 초기 반사
        d[i] = (lp * 1.6 + early) * Math.pow(1 - t, 2.6) * Math.min(1, i / (sr * 0.012));
      }
    }
    return ir;
  }
  private curve(k: number) {
    let c = this.curves.get(k);
    if (!c) { c = new Float32Array(new ArrayBuffer(1024 * 4)); for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); } this.curves.set(k, c); }
    return c;
  }

  // ───────── 합성 기본 요소 ─────────
  /** 보이스 출력(드라이 + 리버브 센드) */
  private V(send: number, vol: number): GainNode {
    const c = this.ctx!, o = c.createGain(); o.gain.value = vol; o.connect(this.dry);
    if (send > 0) { const s = c.createGain(); s.gain.value = send; o.connect(s); s.connect(this.rev); }
    return o;
  }
  private env(p: AudioParam, t: number, a: number, g: number, dur: number, hold = 0) {
    p.setValueAtTime(0.0001, t); p.linearRampToValueAtTime(g, t + a);
    if (hold > 0) p.setValueAtTime(g, t + a + hold);
    p.exponentialRampToValueAtTime(0.0001, Math.max(t + a + hold + 0.005, t + dur));
  }
  /** 필터링된 노이즈 버스트 */
  private N(dst: AudioNode, t: number, dur: number, g: number, o: { k?: NoiseK; a?: number; hold?: number; ft?: BiquadFilterType; f?: number[]; q?: number; ft2?: BiquadFilterType; f2?: number; q2?: number; dist?: number; trem?: number } = {}) {
    const c = this.ctx!, src = c.createBufferSource(); src.buffer = this.nb[o.k ?? 0];
    let node: AudioNode = src;
    if (o.ft) {
      const bq = c.createBiquadFilter(); bq.type = o.ft; bq.Q.value = o.q ?? 0.8;
      const f = o.f ?? [1000]; bq.frequency.setValueAtTime(f[0], t);
      for (let i = 1; i < f.length; i++) bq.frequency.exponentialRampToValueAtTime(Math.max(20, f[i]), t + (dur * i) / (f.length - 1));
      node.connect(bq); node = bq;
    }
    if (o.ft2) { const bq = c.createBiquadFilter(); bq.type = o.ft2; bq.frequency.value = o.f2 ?? 1000; bq.Q.value = o.q2 ?? 0.7; node.connect(bq); node = bq; }
    if (o.dist) { const ws = c.createWaveShaper(); ws.curve = this.curve(o.dist); node.connect(ws); node = ws; }
    const gn = c.createGain(); this.env(gn.gain, t, o.a ?? 0.003, g, dur, o.hold);
    node.connect(gn);
    if (o.trem) { // 진폭 떨림(전기 지직거림/지진 울렁임)
      const tg = c.createGain(); tg.gain.value = 0.5; const lfo = c.createOscillator(); lfo.type = "square"; lfo.frequency.value = o.trem;
      const lg = c.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(tg.gain); gn.connect(tg); tg.connect(dst);
      lfo.start(t); lfo.stop(t + dur + 0.05);
    } else gn.connect(dst);
    src.start(t, Math.random() * 1.8); src.stop(t + dur + 0.05);
  }
  /** 피치 엔벨로프 톤 */
  private T(dst: AudioNode, t: number, dur: number, g: number, o: { w?: OscillatorType; f: number; f1?: number; fd?: number; a?: number; hold?: number; vib?: [number, number]; dist?: number; lp?: number; det?: number }) {
    const c = this.ctx!, os = c.createOscillator(); os.type = o.w ?? "sine"; if (o.det) os.detune.value = o.det;
    os.frequency.setValueAtTime(o.f, t);
    if (o.f1 != null) os.frequency.exponentialRampToValueAtTime(Math.max(15, o.f1), t + (o.fd ?? dur));
    if (o.vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = o.vib[0]; lg.gain.value = o.vib[1]; l.connect(lg); lg.connect(os.frequency); l.start(t); l.stop(t + dur + 0.05); }
    let node: AudioNode = os;
    if (o.dist) { const ws = c.createWaveShaper(); ws.curve = this.curve(o.dist); node.connect(ws); node = ws; }
    if (o.lp) { const bq = c.createBiquadFilter(); bq.type = "lowpass"; bq.frequency.value = o.lp; node.connect(bq); node = bq; }
    const gn = c.createGain(); this.env(gn.gain, t, o.a ?? 0.002, g, dur, o.hold); node.connect(gn); gn.connect(dst);
    os.start(t); os.stop(t + dur + 0.05);
  }
  /** FM 금속/종(비정수 배음 → 쇳소리, 정수 배음 → 종소리) */
  private B(dst: AudioNode, t: number, f: number, dur: number, g: number, ratio = 1.4, idx = 2.5) {
    const c = this.ctx!, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), gn = c.createGain();
    car.frequency.value = f; mod.frequency.value = f * ratio;
    mg.gain.setValueAtTime(f * idx, t); mg.gain.exponentialRampToValueAtTime(f * idx * 0.08 + 1, t + dur * 0.7);
    mod.connect(mg); mg.connect(car.frequency); car.connect(gn); gn.connect(dst);
    this.env(gn.gain, t, 0.0015, g, dur);
    car.start(t); mod.start(t); car.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
  }
  /** 파편/불꽃 튀는 잔소리 */
  private crackle(dst: AudioNode, t: number, n: number, span: number, g: number, lo: number, hi: number, k: NoiseK = 0) {
    for (let i = 0; i < n; i++) { const tt = t + Math.random() * span, f = lo + Math.random() * (hi - lo); this.N(dst, tt, 0.012 + Math.random() * 0.03, g * (0.4 + Math.random() * 0.6), { k, a: 0.0008, ft: "bandpass", f: [f], q: 1.6 }); }
  }

  // ───────── 재생 ─────────
  play(name: SfxName, o: PlayOpts = {}) {
    const c = this.ctx; if (!c || this.vol <= 0) return;
    const now = c.currentTime, t = now + (o.delay ?? 0) + 0.004;
    const key = o.freq ? name + (o.freq | 0) : name;
    const rl = RATE[name] ?? 0.025, lk = this.last.get(key);
    if (lk != null && t - lk < rl) return;
    this.last.set(key, t);
    if (this.busy.length > 40) this.busy = this.busy.filter((x) => x > now);
    if (this.busy.length > 48 && !PRIORITY.has(name)) return;
    try { const len = this.recipe(name, t, o); if (len > 0) this.busy.push(t + len); } catch { /* 오디오 오류는 게임 진행에 영향 X */ }
  }

  private recipe(name: SfxName, t: number, o: PlayOpts): number {
    const p = o.pitch ?? 1, v = (o.vol ?? 1) * (GAIN[name] ?? 1), s = o.size ?? 1;
    const r = (a: number, b: number) => a + Math.random() * (b - a);
    const jp = p * r(0.94, 1.06); // 매번 미세하게 다른 음높이(반복 피로 감소)
    switch (name) {
      // ═════ 근접 ═════
      case "swing": { const out = this.V(0.08, v);
        this.N(out, t, 0.22, 0.42, { k: 0, a: 0.07, ft: "bandpass", f: [500 * jp, 2600 * jp, 900 * jp], q: 1.3 });
        this.N(out, t, 0.2, 0.2, { k: 1, a: 0.06, ft: "lowpass", f: [700] }); return 0.25; }
      case "swingHeavy": { const out = this.V(0.12, v);
        this.N(out, t, 0.4, 0.62, { k: 1, a: 0.14, ft: "bandpass", f: [220 * jp, 1100 * jp, 300 * jp], q: 1.1 });
        this.N(out, t, 0.38, 0.35, { k: 2, a: 0.12, ft: "lowpass", f: [500] }); return 0.45; }
      case "slashHit": { const out = this.V(0.1, v);
        this.N(out, t, 0.035, 0.55, { a: 0.0008, ft: "highpass", f: [2600] });
        this.T(out, t, 0.15, 0.75, { f: 170 * jp, f1: 55 * jp, fd: 0.1 });
        this.N(out, t, 0.11, 0.42, { k: 1, a: 0.002, ft: "bandpass", f: [1200 * jp, 450 * jp], q: 0.9, dist: 8 });
        this.B(out, t + 0.002, 2600 * jp, 0.13, 0.06, 1.73, 1.6); return 0.18; }
      case "hitHeavy": { const out = this.V(0.14, v);
        this.N(out, t, 0.03, 0.5, { a: 0.0008, ft: "highpass", f: [1800] });
        this.T(out, t, 0.26, 0.95, { f: 120 * jp, f1: 38, fd: 0.18, dist: 2.5 });
        this.N(out, t, 0.22, 0.6, { k: 2, a: 0.003, ft: "lowpass", f: [1400, 220] }); return 0.3; }
      case "hitTick": { const out = this.V(0.06, v);
        this.N(out, t, 0.028, 0.45, { a: 0.0006, ft: "bandpass", f: [3000 * jp], q: 0.9 });
        this.T(out, t, 0.07, 0.4, { f: 260 * jp, f1: 110 * jp, fd: 0.05 });
        this.N(out, t, 0.06, 0.22, { k: 1, a: 0.002, ft: "bandpass", f: [900 * jp], q: 1, dist: 5 }); return 0.09; }
      case "metalHit": { const out = this.V(0.2, v);
        this.N(out, t, 0.03, 0.5, { a: 0.0008, ft: "highpass", f: [2200] });
        this.B(out, t, 620 * jp, 0.5, 0.28, 2.76, 3.4); this.B(out, t, 1490 * jp, 0.32, 0.14, 1.41, 2);
        this.T(out, t, 0.14, 0.55, { f: 130 * jp, f1: 60, fd: 0.1 }); return 0.55; }
      case "punch": { const out = this.V(0.12, v);
        this.T(out, t, 0.24, 1.0, { f: 150 * jp, f1: 42, fd: 0.16, dist: 3 });
        this.N(out, t, 0.17, 0.7, { k: 2, a: 0.002, ft: "lowpass", f: [1000, 200] });
        this.N(out, t, 0.022, 0.5, { a: 0.0006, ft: "highpass", f: [1800] }); return 0.26; }
      case "megaPunch": { const out = this.V(0.38, v);
        this.N(out, t, 0.05, 0.95, { a: 0.0005, ft: "highpass", f: [2600] }); // 공기 찢는 파열음
        this.T(out, t, 0.3, 1.0, { f: 170, f1: 40, fd: 0.2, dist: 4 });
        this.T(out, t, 0.85, 1.0, { f: 62, f1: 26, fd: 0.6, dist: 1.5 });
        this.N(out, t, 0.9, 0.95, { k: 2, a: 0.004, ft: "lowpass", f: [2200, 120] });
        this.crackle(out, t + 0.05, 8, 0.5, 0.25, 300, 2000, 1); return 1.0; }
      case "darkSlash": { const out = this.V(0.3, v);
        this.N(out, t, 0.3, 0.5, { k: 1, a: 0.05, ft: "bandpass", f: [300 * jp, 1800 * jp, 500 * jp], q: 1.6 });
        this.T(out, t, 0.4, 0.45, { w: "sawtooth", f: 95 * jp, f1: 45, fd: 0.35, lp: 650, dist: 3 });
        this.B(out, t + 0.03, 1900 * jp, 0.3, 0.07, 2.41, 2.2); return 0.45; }
      case "crit": { const out = this.V(0.25, v);
        this.N(out, t, 0.12, 0.3, { a: 0.001, ft: "highpass", f: [6000, 3500] });
        this.B(out, t, 3200 * jp, 0.38, 0.14, 1.5, 2); this.B(out, t + 0.01, 4410 * jp, 0.3, 0.08, 2.0, 1.2); return 0.4; }

      // ═════ 원거리 ═════
      case "rifle": { const out = this.V(0.3, v);
        this.N(out, t, 0.06, 0.85, { a: 0.0006, ft: "highpass", f: [1500] });
        this.N(out, t, 0.18, 0.75, { k: 1, a: 0.001, ft: "lowpass", f: [2600, 600] });
        this.T(out, t, 0.14, 0.65, { f: 115 * jp, f1: 38, fd: 0.1, dist: 2 });
        this.N(out, t + 0.02, 0.42, 0.25, { k: 2, a: 0.02, ft: "lowpass", f: [420] }); return 0.45; }
      case "shotgun": { const out = this.V(0.35, v);
        this.N(out, t, 0.08, 1.0, { a: 0.0006, ft: "highpass", f: [1100] });
        this.N(out, t, 0.3, 0.9, { k: 1, a: 0.001, ft: "lowpass", f: [1900, 280] });
        this.T(out, t, 0.22, 0.85, { f: 92 * jp, f1: 30, fd: 0.16, dist: 3 });
        this.N(out, t + 0.03, 0.6, 0.3, { k: 2, a: 0.03, ft: "lowpass", f: [360] });
        this.N(out, t + 0.28, 0.03, 0.14, { a: 0.0008, ft: "bandpass", f: [2400], q: 3 }); // 장전음
        this.N(out, t + 0.36, 0.03, 0.12, { a: 0.0008, ft: "bandpass", f: [1800], q: 3 }); return 0.7; }
      case "bow": { const out = this.V(0.08, v);
        this.N(out, t, 0.03, 0.38, { a: 0.0008, ft: "bandpass", f: [3200], q: 1.5 }); // 시위 튕김
        this.T(out, t, 0.18, 0.32, { w: "triangle", f: 215 * jp, f1: 190 * jp, fd: 0.15, lp: 1800 });
        this.T(out, t, 0.1, 0.1, { f: 430 * jp, f1: 380 * jp });
        this.N(out, t + 0.01, 0.2, 0.2, { k: 0, a: 0.04, ft: "bandpass", f: [1200, 2400], q: 1.6 }); return 0.22; }
      case "arrowHit": { const out = this.V(0.06, v);
        this.T(out, t, 0.07, 0.5, { f: 380 * jp, f1: 140 * jp, fd: 0.05 });
        this.N(out, t, 0.05, 0.45, { a: 0.0008, ft: "bandpass", f: [1700 * jp], q: 1 });
        this.N(out, t, 0.1, 0.25, { k: 1, a: 0.002, ft: "lowpass", f: [500] }); return 0.12; }
      case "bulletHit": { const out = this.V(0.06, v);
        this.N(out, t, 0.03, 0.5, { a: 0.0006, ft: "highpass", f: [2200] });
        this.T(out, t, 0.07, 0.45, { f: 230 * jp, f1: 90, fd: 0.05 });
        this.N(out, t, 0.05, 0.28, { k: 1, a: 0.001, ft: "bandpass", f: [900], q: 1, dist: 6 }); return 0.08; }
      case "laser": { const out = this.V(0.22, v);
        this.T(out, t, 0.22, 0.24, { w: "sawtooth", f: 2400 * jp, f1: 280 * jp, fd: 0.18, lp: 4200 });
        this.T(out, t, 0.2, 0.3, { f: 1300 * jp, f1: 160 * jp, fd: 0.18 });
        this.N(out, t, 0.08, 0.15, { a: 0.001, ft: "highpass", f: [4500] }); return 0.25; }
      case "flame": { const out = this.V(0.14, v);
        this.N(out, t, 0.38, 0.5, { k: 1, a: 0.04, ft: "bandpass", f: [750, 420], q: 0.6 });
        this.N(out, t, 0.36, 0.42, { k: 2, a: 0.03, ft: "lowpass", f: [320] });
        this.crackle(out, t, 5, 0.3, 0.16, 1500, 5000); return 0.4; }
      case "magicShot": { const out = this.V(0.3, v);
        this.T(out, t, 0.14, 0.22, { f: 900 * jp, f1: 1350 * jp, fd: 0.1 });
        this.T(out, t, 0.12, 0.1, { w: "triangle", f: 1800 * jp, f1: 2600 * jp, fd: 0.1 });
        this.N(out, t, 0.14, 0.16, { a: 0.01, ft: "bandpass", f: [1500, 4000], q: 1.2 }); return 0.2; }
      case "orbHit": { // 오브 공전 타격(속성별)
        const e = o.elem ?? "dark", out = this.V(0.18, v);
        if (e === "ice") { this.N(out, t, 0.04, 0.35, { a: 0.0008, ft: "highpass", f: [3000] }); for (let i = 0; i < 3; i++) this.B(out, t + i * 0.018, r(2400, 5200), 0.18, 0.08, 2.37, 1.1); }
        else if (e === "holy") { this.B(out, t, 1568 * jp, 0.35, 0.12, 2, 1.2); this.B(out, t + 0.02, 2349 * jp, 0.3, 0.07, 2, 1); this.N(out, t, 0.04, 0.2, { a: 0.001, ft: "highpass", f: [4000] }); }
        else if (e === "fire") { this.N(out, t, 0.2, 0.4, { k: 1, a: 0.004, ft: "lowpass", f: [3000, 400] }); this.crackle(out, t, 3, 0.15, 0.12, 1500, 4000); }
        else { this.T(out, t, 0.12, 0.4, { f: 240 * jp, f1: 90, fd: 0.09 }); this.N(out, t, 0.09, 0.3, { k: 1, a: 0.002, ft: "bandpass", f: [700 * jp], q: 1.4, dist: 7 }); this.N(out, t, 0.03, 0.25, { a: 0.0008, ft: "highpass", f: [3000] }); }
        return 0.25; }

      // ═════ 마법/속성 ═════
      case "cast": { // 시전(기 모으기) — 속성별 질감
        const e = o.elem ?? "dark", out = this.V(0.5, v);
        const f0 = { fire: 300, ice: 1100, dark: 150, holy: 660, poison: 380, lightning: 1300, earth: 120, phys: 260 }[e] * p;
        for (const k of [1, 1.5, 2.01]) this.T(out, t, 0.75, 0.16 / k, { f: f0 * k, f1: f0 * k * 1.15, fd: 0.7, a: 0.16 });
        this.N(out, t, 0.65, 0.12, { a: 0.3, ft: "highpass", f: [4000, 8000] });
        if (e === "dark") this.T(out, t, 0.9, 0.3, { w: "sawtooth", f: 55, f1: 82, fd: 0.8, a: 0.2, lp: 420, dist: 2 });
        else if (e === "fire") this.N(out, t, 0.8, 0.35, { k: 1, a: 0.25, ft: "bandpass", f: [300, 900], q: 0.7 });
        else if (e === "ice") for (let i = 0; i < 4; i++) this.B(out, t + i * 0.09, r(2200, 4600), 0.35, 0.05, 2.37, 1);
        else if (e === "lightning") this.N(out, t + 0.1, 0.6, 0.18, { a: 0.1, ft: "bandpass", f: [2600], q: 1, trem: 38 });
        else if (e === "holy") { this.B(out, t, 1046 * p, 0.9, 0.08, 2, 1); this.B(out, t + 0.08, 1568 * p, 0.8, 0.06, 2, 1); }
        else if (e === "poison") for (let i = 0; i < 5; i++) this.T(out, t + i * 0.1 + r(0, 0.05), 0.06, 0.1, { f: r(250, 500), f1: r(700, 1000), fd: 0.05 });
        return 0.95; }
      case "darkCast": return this.recipe("cast", t, { ...o, elem: o.elem ?? "dark", vol: v * 0.8 });
      case "elemHit": { const e = o.elem ?? "phys", out = this.V(0.38, v);
        if (e === "fire") {
          this.N(out, t, 0.55 * s, 0.8, { k: 1, a: 0.005, ft: "lowpass", f: [4200, 300] });
          this.T(out, t, 0.32, 0.6, { f: 95, f1: 38, fd: 0.25, dist: 2 });
          this.crackle(out, t + 0.03, 7, 0.45 * s, 0.2, 1200, 5000);
        } else if (e === "ice") {
          this.N(out, t, 0.09, 0.65, { a: 0.0006, ft: "highpass", f: [2600] });
          for (let i = 0; i < 6; i++) this.B(out, t + r(0, 0.08), r(1900, 6000), 0.3, 0.11, 2.37, 1.3);
          this.T(out, t, 0.12, 0.45, { f: 150, f1: 70, fd: 0.1 });
        } else if (e === "lightning") return this.recipe("zap", t, o);
        else if (e === "dark") {
          this.T(out, t, 0.55 * s, 0.55, { w: "sawtooth", f: 72, f1: 38, fd: 0.45, lp: 520, dist: 4 });
          this.N(out, t, 0.5 * s, 0.75, { k: 2, a: 0.004, ft: "lowpass", f: [800, 140] });
          this.N(out, t, 0.4, 0.25, { a: 0.002, ft: "bandpass", f: [2400, 300], q: 1.2 });
        } else if (e === "holy") {
          this.B(out, t, 1046 * p, 1.2, 0.22, 2, 1.4); this.B(out, t + 0.01, 1568 * p, 1.0, 0.15, 2, 1.2); this.B(out, t + 0.02, 2093 * p, 0.8, 0.1, 2, 1);
          this.N(out, t, 0.5, 0.18, { a: 0.04, ft: "highpass", f: [6000] });
          this.T(out, t, 0.3, 0.45, { f: 220, f1: 100, fd: 0.25 });
        } else if (e === "poison") {
          this.N(out, t, 0.16, 0.55, { k: 1, a: 0.002, ft: "bandpass", f: [700], q: 1.5, dist: 6 });
          for (let i = 0; i < 6; i++) this.T(out, t + 0.05 + r(0, 0.4), 0.05, 0.13, { f: r(280, 700), f1: r(800, 1300), fd: 0.04 });
          this.T(out, t, 0.18, 0.4, { f: 160, f1: 70, fd: 0.15 });
        } else { // phys / earth — 바위가 부서지는 충격
          this.N(out, t, 0.5 * s, 0.9, { k: 2, a: 0.003, ft: "lowpass", f: [900, 120] });
          this.T(out, t, 0.42 * s, 0.85, { f: 82, f1: 32, fd: 0.32, dist: 2 });
          this.crackle(out, t + 0.02, 7, 0.38, 0.24, 300, 1600, 2);
        }
        return 0.7 * s; }
      case "explosion": { const out = this.V(0.45, v), z = Math.max(0.4, Math.min(2.6, s));
        this.N(out, t, 0.06, 0.7, { a: 0.0008, ft: "highpass", f: [1500] });
        this.T(out, t, 0.9 * z, 1.0, { f: 75 * jp, f1: 27, fd: 0.6 * z, dist: 1.5 });
        this.N(out, t, 1.1 * z, 1.0, { k: 2, a: 0.004, ft: "lowpass", f: [2600, 700, 130], q: 0.5 });
        this.N(out, t, 0.7 * z, 0.45, { k: 1, a: 0.01, ft: "bandpass", f: [650, 200], q: 0.6 });
        this.crackle(out, t + 0.08, Math.round(6 + z * 5), 0.9 * z, 0.2, 400, 3200, 1);
        return 1.3 * z; }
      case "thunder": { const out = this.V(0.5, v);
        this.N(out, t, 0.09, 0.95, { a: 0.0005, ft: "highpass", f: [2500] });
        this.N(out, t, 0.35, 0.6, { a: 0.001, ft: "bandpass", f: [3000, 1200], q: 0.8, trem: 45 });
        this.N(out, t + 0.05, 2.4 * s, 0.95, { k: 2, a: 0.08, ft: "lowpass", f: [420, 160, 70], trem: 7 });
        this.T(out, t, 0.6, 0.55, { f: 60, f1: 30, fd: 0.5 }); return 2.5 * s; }
      case "zap": { const out = this.V(0.22, v);
        this.N(out, t, 0.04, 0.7, { a: 0.0005, ft: "highpass", f: [3800] });
        this.N(out, t, 0.28, 0.6, { a: 0.001, ft: "bandpass", f: [2600 * jp, 1500 * jp], q: 0.9, trem: 52 });
        this.T(out, t, 0.24, 0.22, { w: "sawtooth", f: 120, f1: 95, lp: 2200, vib: [31, 30] }); return 0.3; }

      // ═════ 보스/대형 ═════
      case "slam": { const out = this.V(0.35, v), z = Math.max(0.5, Math.min(2.2, s));
        this.N(out, t, 0.04, 0.5, { a: 0.0006, ft: "highpass", f: [1300] });
        this.T(out, t, 0.7 * z, 1.0, { f: 66 * jp, f1: 24, fd: 0.5 * z, dist: 2 });
        this.N(out, t, 0.6 * z, 0.9, { k: 2, a: 0.003, ft: "lowpass", f: [760, 100] });
        this.crackle(out, t + 0.03, 8, 0.42 * z, 0.24, 250, 1800, 2); return 0.9 * z; }
      case "quake": { const d = Math.max(0.6, Math.min(4, o.dur ?? 1.5)), out = this.V(0.2, v);
        this.N(out, t, d, 0.85, { k: 2, a: d * 0.3, hold: d * 0.2, ft: "lowpass", f: [150], trem: 9 });
        this.T(out, t, d, 0.4, { f: 38, a: d * 0.3, vib: [8, 3] });
        this.crackle(out, t + d * 0.15, 10, d * 0.75, 0.16, 200, 900, 2); return d; }
      case "roar": { // 짐승 포효: 톱니파(비브라토·피치 곡선) + 숨소리 → 왜곡 → 3포먼트 공명
        const c = this.ctx!, d = Math.max(0.6, Math.min(2.4, o.dur ?? 1.3)), out = this.V(0.5, v), f0 = 72 * p;
        const mix = c.createGain(); mix.gain.value = 0.5;
        const oscs: OscillatorNode[] = [];
        for (const [w, mul, det] of [["sawtooth", 1, 0], ["sawtooth", 1, 14], ["square", 0.5, 0]] as [OscillatorType, number, number][]) {
          const os = c.createOscillator(); os.type = w; os.detune.value = det;
          os.frequency.setValueAtTime(f0 * mul * 0.85, t); os.frequency.linearRampToValueAtTime(f0 * mul * 1.35, t + d * 0.22); os.frequency.linearRampToValueAtTime(f0 * mul * 0.78, t + d);
          const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 6.5 + Math.random() * 2; lg.gain.value = f0 * mul * 0.06; l.connect(lg); lg.connect(os.frequency); l.start(t); l.stop(t + d + 0.1);
          os.connect(mix); oscs.push(os);
        }
        const br = c.createBufferSource(); br.buffer = this.nb[1]; const bg = c.createGain(); bg.gain.value = 0.9; br.connect(bg); bg.connect(mix);
        const ws = c.createWaveShaper(); ws.curve = this.curve(7); mix.connect(ws);
        const env = c.createGain(); this.env(env.gain, t, 0.16, 1, d, d * 0.45);
        for (const [f, q, g] of [[420 * p, 2.4, 1], [1050 * p, 3, 0.7], [2500 * p, 4, 0.32]]) { const bq = c.createBiquadFilter(); bq.type = "bandpass"; bq.frequency.value = f; bq.Q.value = q; const gg = c.createGain(); gg.gain.value = g; ws.connect(bq); bq.connect(gg); gg.connect(env); }
        const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3400; env.connect(lp); lp.connect(out);
        for (const os of oscs) { os.start(t); os.stop(t + d + 0.1); }
        br.start(t, Math.random()); br.stop(t + d + 0.1);
        this.T(out, t, d, 0.35, { f: f0 * 0.5, a: 0.15, hold: d * 0.4, lp: 200 }); // 흉강 울림
        return d + 0.2; }
      case "whooshBig": { const out = this.V(0.18, v);
        this.N(out, t, 0.5, 0.7, { k: 1, a: 0.2, ft: "bandpass", f: [220 * jp, 1000 * jp, 300 * jp], q: 1 });
        this.N(out, t, 0.45, 0.35, { k: 2, a: 0.18, ft: "lowpass", f: [400] }); return 0.5; }
      case "charge": { const d = Math.max(0.3, Math.min(3.5, o.dur ?? 1)), out = this.V(0.35, v);
        this.T(out, t, d + 0.08, 0.2, { w: "sawtooth", f: 90 * p, f1: 420 * p, fd: d, a: d * 0.85, lp: 1600, vib: [11, 8] });
        this.T(out, t, d + 0.08, 0.17, { f: 180 * p, f1: 840 * p, fd: d, a: d * 0.85 });
        this.N(out, t, d + 0.08, 0.18, { a: d * 0.9, ft: "highpass", f: [2500, 8000] }); return d + 0.1; }
      case "beam": { const d = Math.max(0.3, Math.min(4, o.dur ?? 1)), out = this.V(0.25, v);
        this.T(out, t, d, 0.2, { w: "sawtooth", f: 110 * p, a: 0.05, hold: d * 0.75, lp: 900, vib: [17, 6] });
        this.T(out, t, d, 0.16, { w: "sawtooth", f: 111.7 * p, a: 0.05, hold: d * 0.75, lp: 1400 });
        this.N(out, t, d, 0.2, { a: 0.05, hold: d * 0.75, ft: "bandpass", f: [1800], q: 2 }); return d; }
      case "spike": { const out = this.V(0.16, v);
        this.N(out, t, 0.26, 0.55, { k: 2, a: 0.002, ft: "lowpass", f: [650, 150] });
        this.crackle(out, t, 6, 0.18, 0.22, 400, 2200, 1);
        this.B(out, t + 0.01, 900 * jp, 0.22, 0.07, 3.1, 2); return 0.3; }
      case "meteorFall": { const d = Math.max(0.4, Math.min(3, o.dur ?? 1.2)), out = this.V(0.3, v);
        this.T(out, t, d, 0.2, { f: 1700 * p, f1: 360 * p, fd: d, a: d * 0.35 });
        this.N(out, t, d, 0.55, { k: 1, a: d * 0.7, ft: "bandpass", f: [1300, 300], q: 0.8 });
        this.N(out, t, d, 0.6, { k: 2, a: d * 0.85, ft: "lowpass", f: [220] }); return d; }
      case "teleport": { const out = this.V(0.35, v);
        this.N(out, t, 0.32, 0.4, { a: 0.03, ft: "bandpass", f: [300, 3200], q: 4 });
        this.T(out, t, 0.26, 0.18, { f: 400 * p, f1: 1600 * p, fd: 0.22 }); return 0.35; }
      case "alarm": { const f = o.freq ?? 880, out = this.V(0.2, v);
        this.B(out, t, f, 0.28, 0.2, 2, 0.8); this.T(out, t, 0.16, 0.05, { w: "square", f, lp: 2600 }); return 0.3; }

      // ═════ 음정 있는 소리(기존 신호음 대체) ═════
      case "chime": { const f = (o.freq ?? 880) * p, d = Math.min(2.2, (o.dur ?? 0.4) * 1.6 + 0.25), out = this.V(0.55, v);
        this.B(out, t, f, d, 0.26, 2, 1.1); this.B(out, t + 0.004, f * 2.005, d * 0.6, 0.06, 3.5, 0.8);
        this.N(out, t, 0.18, 0.05, { a: 0.005, ft: "highpass", f: [Math.min(9000, f * 4)] }); return d; }
      case "pluck": { const f = (o.freq ?? 440) * p, out = this.V(0.3, v);
        this.T(out, t, 0.24, 0.32, { w: "triangle", f, lp: Math.min(9000, f * 5) }); this.T(out, t, 0.12, 0.08, { f: f * 2 });
        this.N(out, t, 0.02, 0.12, { a: 0.0006, ft: "bandpass", f: [Math.min(8000, f * 3)], q: 1.5 }); return 0.25; }
      case "tick": { const out = this.V(0.08, v);
        this.N(out, t, 0.025, 0.32, { a: 0.0005, ft: "bandpass", f: [3500 * jp], q: 2 }); this.B(out, t, 2800 * jp, 0.06, 0.06, 1.7, 1); return 0.07; }
      case "thud": { const out = this.V(0.25, v), d = Math.max(0.12, Math.min(1.5, o.dur ?? 0.3));
        this.T(out, t, d, 0.7, { f: (o.freq ?? 110) * 1.3, f1: Math.max(28, (o.freq ?? 110) * 0.5), fd: d * 0.7 });
        this.N(out, t, d * 0.7, 0.35, { k: 2, a: 0.004, ft: "lowpass", f: [500, 120] }); return d; }

      // ═════ UI/진행 ═════
      case "xp": { const out = this.V(0.2, v * 0.8);
        this.T(out, t, 0.1, 0.16, { f: 1300 * jp, f1: 1560 * jp, fd: 0.06 }); this.T(out, t, 0.07, 0.05, { f: 2600 * jp }); return 0.1; }
      case "coin": { const out = this.V(0.3, v);
        this.B(out, t, 1976 * jp, 0.35, 0.18, 2, 1.1); this.B(out, t + 0.07, 2637 * jp, 0.5, 0.17, 2, 1.1); return 0.55; }
      case "heal": { const out = this.V(0.55, v);
        [784, 988, 1175, 1568].forEach((f, i) => this.B(out, t + i * 0.05, f, 0.9, 0.12, 2, 0.9));
        this.N(out, t, 0.7, 0.1, { a: 0.2, ft: "highpass", f: [5000, 9000] }); return 1.0; }
      case "levelUp": { const out = this.V(0.6, v);
        [523, 659, 784, 1046, 1318].forEach((f, i) => this.B(out, t + i * 0.07, f, 1.1 - i * 0.08, 0.17, 2, 1));
        this.N(out, t, 0.6, 0.18, { a: 0.35, ft: "bandpass", f: [800, 6000], q: 0.9 });
        this.T(out, t + 0.35, 1.0, 0.07, { f: 2093, a: 0.05, vib: [6, 8] }); return 1.4; }
      case "upgrade": { const out = this.V(0.5, v);
        this.B(out, t, 1318, 0.5, 0.18, 2, 1); this.B(out, t + 0.06, 1976, 0.7, 0.14, 2, 1);
        this.N(out, t, 0.3, 0.1, { a: 0.05, ft: "highpass", f: [6000] }); return 0.8; }
      case "jump": { const out = this.V(0.05, v);
        this.N(out, t, 0.15, 0.3, { k: 1, a: 0.025, ft: "bandpass", f: [380, 950], q: 1 }); this.T(out, t, 0.06, 0.12, { f: 140, f1: 90 }); return 0.16; }
      case "doubleJump": { const out = this.V(0.1, v);
        this.N(out, t, 0.22, 0.38, { k: 0, a: 0.03, ft: "bandpass", f: [600, 2200], q: 1.3 }); return 0.23; }
      case "hurt": { const out = this.V(0.12, v);
        this.N(out, t, 0.03, 0.4, { a: 0.0006, ft: "highpass", f: [2000] });
        this.T(out, t, 0.18, 0.85, { f: 145, f1: 58, fd: 0.13, dist: 3 });
        this.N(out, t, 0.13, 0.5, { k: 1, a: 0.002, ft: "bandpass", f: [850, 320], q: 1, dist: 6 });
        this.T(out, t + 0.01, 0.16, 0.12, { w: "sawtooth", f: 190, f1: 125, lp: 900 }); return 0.2; }
      case "die": { const out = this.V(0.1, v * 0.8);
        this.N(out, t, 0.2, 0.32, { k: 1, a: 0.003, ft: "lowpass", f: [1400, 300] }); this.T(out, t, 0.13, 0.28, { f: 210 * jp, f1: 70, fd: 0.1 }); return 0.2; }
      case "bossDeath": {
        this.recipe("explosion", t, { vol: v, size: 2.2 }); this.recipe("quake", t + 0.2, { vol: v * 0.8, dur: 1.8 });
        const out = this.V(0.7, v); [392, 494, 587, 784].forEach((f, i) => this.B(out, t + 0.5 + i * 0.12, f, 1.8, 0.14, 2, 1)); return 2.6; }
      case "gameOver": { const out = this.V(0.6, v);
        this.T(out, t, 1.6, 0.18, { w: "sawtooth", f: 220, f1: 55, fd: 1.4, lp: 700 }); this.T(out, t, 1.9, 0.4, { f: 110, f1: 40, fd: 1.6 });
        this.B(out, t + 0.1, 196, 1.8, 0.12, 1.41, 1.5); return 2; }
      case "chest": { const out = this.V(0.35, v);
        this.N(out, t, 0.32, 0.25, { k: 1, a: 0.05, ft: "bandpass", f: [420, 600], q: 4 });
        for (let i = 0; i < 6; i++) this.B(out, t + 0.2 + i * 0.05 + r(0, 0.03), r(2000, 3200), 0.3, 0.09, 2, 1.1); return 0.7; }
      case "key": { const out = this.V(0.35, v);
        for (let i = 0; i < 3; i++) this.B(out, t + i * 0.06, [2400, 3200, 2800][i], 0.3, 0.12, 2.6, 1.4); return 0.5; }

      // ═════ 사이트 UI(메뉴) ═════
      case "uiHover": { const out = this.V(0.25, v * 0.6);
        this.T(out, t, 0.06, 0.07, { f: 2350 * jp, f1: 2650 * jp, fd: 0.04 });
        this.N(out, t, 0.03, 0.06, { a: 0.001, ft: "bandpass", f: [5200], q: 2 }); return 0.07; }
      case "uiClick": { const out = this.V(0.15, v);
        this.N(out, t, 0.03, 0.32, { a: 0.0006, ft: "bandpass", f: [2800 * jp], q: 2 });
        this.T(out, t, 0.07, 0.2, { f: 900 * jp, f1: 600 * jp, fd: 0.05 });
        this.B(out, t, 1800 * jp, 0.12, 0.05, 2, 0.8); return 0.12; }
      case "uiConfirm": { const out = this.V(0.45, v);
        this.N(out, t, 0.26, 0.16, { a: 0.08, ft: "bandpass", f: [700, 4200], q: 1.2 });
        this.B(out, t + 0.02, 1318 * p, 0.55, 0.15, 2, 1); this.B(out, t + 0.07, 1976 * p, 0.7, 0.12, 2, 1);
        this.T(out, t, 0.16, 0.08, { f: 660 * p, f1: 990 * p, fd: 0.12 }); return 0.8; }
      case "uiBack": { const out = this.V(0.35, v);
        this.N(out, t, 0.22, 0.18, { a: 0.03, ft: "bandpass", f: [3000, 700], q: 1.2 });
        this.B(out, t, 988 * p, 0.35, 0.12, 2, 0.9); this.B(out, t + 0.06, 740 * p, 0.45, 0.1, 2, 0.9); return 0.55; }
      case "uiStart": { const out = this.V(0.55, v);
        this.N(out, t, 0.5, 0.35, { k: 1, a: 0.3, ft: "bandpass", f: [250, 3500], q: 1 }); // 차오르는 바람
        this.T(out, t + 0.32, 1.3, 0.9, { f: 62, f1: 33, fd: 0.9, dist: 1.4 }); // 북 울림
        this.N(out, t + 0.32, 1.1, 0.6, { k: 2, a: 0.004, ft: "lowpass", f: [700, 120] });
        this.B(out, t + 0.33, 3100, 0.6, 0.08, 1.5, 2); // 검 뽑는 쇳소리
        [587, 880, 1175, 1760].forEach((f, i) => this.B(out, t + 0.34 + i * 0.05, f, 1.4 - i * 0.15, 0.13, 2, 1));
        this.N(out, t + 0.34, 0.9, 0.1, { a: 0.2, ft: "highpass", f: [5000, 9000] }); return 1.8; }
      case "uiMagic": { const out = this.V(0.6, v);
        this.T(out, t, 0.8, 0.25, { f: 110, f1: 220, fd: 0.7, a: 0.3, lp: 600 });
        [1046, 1318, 1568, 2093, 2637].forEach((f, i) => this.B(out, t + i * 0.055, f, 0.8, 0.1, 2, 1.1));
        this.N(out, t, 0.8, 0.14, { a: 0.25, ft: "highpass", f: [4000, 9000] }); return 1.0; }
    }
    return 0;
  }

  /** 현재 시전 중인 속성(보스 스킬 등) — 자동 변환 소리에 속성 질감 레이어를 더한다 */
  elem: SfxElem | null = null;
  /** 기존 신호음(freq, dur, wave, gain) 호출을 실제 효과음으로 자동 변환 */
  blip(f: number, dur: number, type: OscillatorType = "square", gain = 0.04, elem: SfxElem | null = this.elem) {
    const v = Math.min(2, Math.max(0.35, gain / 0.06));
    const layer = (size: number, k = 0.7) => { if (elem && elem !== "phys") this.play("elemHit", { elem, vol: v * k, size }); };
    if (type === "sawtooth") {
      if (dur >= 1.3) { if (elem && elem !== "phys" && f >= 100) return this.play("cast", { elem, vol: v, dur }); return this.play(f < 100 ? "quake" : "charge", { vol: v, dur: Math.min(3.5, dur) }); }
      if (f <= 60) { const size = Math.min(2.2, 0.75 + dur * 0.9); layer(Math.min(1.6, size)); return this.play(dur >= 0.5 ? "explosion" : "slam", { vol: v, size }); }
      if (f <= 110) { const size = Math.min(1.6, 0.55 + dur); layer(size * 0.8, 0.6); return this.play(dur >= 0.45 ? "explosion" : "slam", { vol: v * 0.9, size }); }
      if (f <= 200) { if (dur < 0.4) layer(0.5, 0.5); return this.play(dur >= 0.4 ? "whooshBig" : "hitHeavy", { vol: v }); }
      if (f <= 700) { if (dur >= 0.4) return this.play("cast", { vol: v * 0.8, elem: elem ?? "dark" }); return this.play(elem === "lightning" ? "zap" : "slashHit", { vol: v, pitch: Math.min(1.6, Math.max(0.7, f / 300)) }); }
      return this.play("zap", { vol: v });
    }
    if (type === "square") {
      if (f < 200) return this.play("hitHeavy", { vol: v });
      if (f <= 700) return this.play(dur <= 0.1 ? "hitTick" : "slashHit", { vol: v, pitch: Math.min(1.5, Math.max(0.7, f / 400)) });
      if (dur <= 0.08) return this.play("tick", { vol: v, pitch: Math.min(1.6, Math.max(0.6, f / 1500)) });
      return this.play("alarm", { vol: v, freq: f });
    }
    if (f < 160) return this.play("thud", { vol: v, freq: f, dur });
    if (type === "triangle" && dur <= 0.2) return this.play("pluck", { vol: v, freq: f });
    return this.play("chime", { vol: v, freq: f, dur });
  }
}
