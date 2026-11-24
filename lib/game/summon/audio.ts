import type { SummonPlan } from "./engine";
import { GRADE } from "./textures";

// ─────────────────────────────────────────────────────────────────────────────
// 소환 시네마틱 사운드 — 샘플 없이 WebAudio 합성 + 컨볼루션 리버브(석조 홀 잔향).
// 엔진 타임라인과 같은 시각표로 시작 시점에 전부 예약 → 화면과 정확히 맞물림.
//  정적 지진음 → 점화 금속 틱(룬) → 상승음(필터 노이즈 스윕) → 등급 예고 화음 → 폭발(서브 드롭+노이즈) →
//  카드 바람소리 → 뒤집기 금속 울림(고등급은 금관 팡파레 + 합창 패드)
// ─────────────────────────────────────────────────────────────────────────────

const IGN0 = 0.55, IGN1 = 1.95;

export class SummonAudio {
  private ctx: AudioContext | null = null; private out!: GainNode; private wet!: GainNode; private nodes: AudioScheduledSourceNode[] = [];
  private t0 = 0;

  start(plan: SummonPlan, cardCount: number) {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
    } catch { return; }
    const ctx = this.ctx; if (ctx.state === "suspended") ctx.resume().catch(() => {});
    this.t0 = ctx.currentTime + 0.05;
    const master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
    master.connect(comp).connect(ctx.destination);
    // 리버브(지수 감쇠 노이즈 임펄스 3.2초)
    const conv = ctx.createConvolver(), len = Math.floor(ctx.sampleRate * 3.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    conv.buffer = ir; this.wet = ctx.createGain(); this.wet.gain.value = 0.42; this.wet.connect(conv).connect(master);
    this.out = ctx.createGain(); this.out.gain.value = 1; this.out.connect(master); this.out.connect(this.wet);

    this.rumble(0, plan.burst + 0.1);
    for (let i = 0; i < 18; i++) this.tick(IGN0 + (i / 18) * (IGN1 - IGN0) + Math.random() * 0.03, 1500 + Math.random() * 1400);
    this.riser(IGN1 - 0.2, plan.burst);
    const tr = GRADE[plan.teaseGrade].rank; if (tr >= 1) this.chord(plan.tease, tr, 0.9, 0.11);
    this.impact(plan.burst);
    if (cardCount === 1) this.whoosh(plan.emerge, 1.1); else for (let i = 0; i < Math.min(cardCount, 10); i += 2) this.whoosh(plan.emerge + i * 0.075, 0.7);
    for (const f of plan.flips) {
      const r = GRADE[f.grade].rank, mid = f.t + f.dur * 0.5;
      if (r >= 2) { this.swell(f.t - 0.75, 0.75, r); this.chord(mid, r, 2.6, r === 3 ? 0.2 : 0.16); this.impact(mid, 0.55); }
      this.shing(mid, r);
    }
  }

  private at(t: number) { return this.t0 + Math.max(0, t); }
  private noiseBuf(sec: number, brown = false) {
    const ctx = this.ctx!, n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
    return b;
  }
  private src(buf: AudioBuffer) { const s = this.ctx!.createBufferSource(); s.buffer = buf; this.nodes.push(s); return s; }
  private osc(type: OscillatorType, f: number) { const o = this.ctx!.createOscillator(); o.type = type; o.frequency.value = f; this.nodes.push(o); return o; }
  private env(g: GainNode, t: number, a: number, peak: number, d: number) { const p = g.gain; p.setValueAtTime(0.0001, this.at(t)); p.exponentialRampToValueAtTime(peak, this.at(t + a)); p.exponentialRampToValueAtTime(0.0001, this.at(t + a + d)); }

  /** 저역 지진음 — 점점 커지다 폭발에서 끊김 */
  private rumble(t: number, end: number) {
    const ctx = this.ctx!, n = this.src(this.noiseBuf(end - t + 0.5, true)), lp = ctx.createBiquadFilter(), g = ctx.createGain(), sub = this.osc("sine", 38), sg = ctx.createGain();
    lp.type = "lowpass"; lp.frequency.setValueAtTime(90, this.at(t)); lp.frequency.linearRampToValueAtTime(260, this.at(end));
    g.gain.setValueAtTime(0.0001, this.at(t)); g.gain.exponentialRampToValueAtTime(0.5, this.at(IGN1)); g.gain.exponentialRampToValueAtTime(1.0, this.at(end - 0.05)); g.gain.exponentialRampToValueAtTime(0.0001, this.at(end + 0.1));
    sg.gain.setValueAtTime(0.0001, this.at(t)); sg.gain.exponentialRampToValueAtTime(0.25, this.at(end - 0.05)); sg.gain.exponentialRampToValueAtTime(0.0001, this.at(end + 0.1));
    sub.frequency.linearRampToValueAtTime(55, this.at(end));
    n.connect(lp).connect(g).connect(this.out); sub.connect(sg).connect(this.out);
    n.start(this.at(t)); n.stop(this.at(end + 0.2)); sub.start(this.at(t)); sub.stop(this.at(end + 0.2));
  }
  /** 룬 점화 — 짧은 금속성 틱 */
  private tick(t: number, f: number) {
    const ctx = this.ctx!, o = this.osc("triangle", f), o2 = this.osc("sine", f * 2.76), g = ctx.createGain();
    this.env(g, t, 0.003, 0.07, 0.22); o.connect(g); o2.connect(g); g.connect(this.out);
    o.start(this.at(t)); o2.start(this.at(t)); o.stop(this.at(t + 0.3)); o2.stop(this.at(t + 0.3));
  }
  /** 상승음 — 밴드패스 노이즈 스윕 + 상승 톤 */
  private riser(t: number, end: number) {
    const ctx = this.ctx!, n = this.src(this.noiseBuf(end - t + 0.2)), bp = ctx.createBiquadFilter(), g = ctx.createGain(), o = this.osc("sawtooth", 110), lp = ctx.createBiquadFilter(), og = ctx.createGain();
    bp.type = "bandpass"; bp.Q.value = 1.4; bp.frequency.setValueAtTime(300, this.at(t)); bp.frequency.exponentialRampToValueAtTime(7000, this.at(end));
    g.gain.setValueAtTime(0.0001, this.at(t)); g.gain.exponentialRampToValueAtTime(0.35, this.at(end - 0.02)); g.gain.exponentialRampToValueAtTime(0.0001, this.at(end + 0.05));
    o.frequency.setValueAtTime(110, this.at(t)); o.frequency.exponentialRampToValueAtTime(880, this.at(end)); lp.type = "lowpass"; lp.frequency.value = 1800;
    og.gain.setValueAtTime(0.0001, this.at(t)); og.gain.exponentialRampToValueAtTime(0.06, this.at(end - 0.02)); og.gain.exponentialRampToValueAtTime(0.0001, this.at(end + 0.05));
    n.connect(bp).connect(g).connect(this.out); o.connect(lp).connect(og).connect(this.out);
    n.start(this.at(t)); n.stop(this.at(end + 0.1)); o.start(this.at(t)); o.stop(this.at(end + 0.1));
  }
  /** 폭발/충격 — 서브 드롭 + 저역 노이즈 버스트 + 고역 파편음 */
  private impact(t: number, vol = 1) {
    const ctx = this.ctx!, o = this.osc("sine", 140), g = ctx.createGain();
    o.frequency.setValueAtTime(140, this.at(t)); o.frequency.exponentialRampToValueAtTime(30, this.at(t + 0.9)); this.env(g, t, 0.005, 0.9 * vol, 1.1);
    o.connect(g).connect(this.out); o.start(this.at(t)); o.stop(this.at(t + 1.3));
    const n = this.src(this.noiseBuf(1.6)), lp = ctx.createBiquadFilter(), ng = ctx.createGain(); lp.type = "lowpass"; lp.frequency.setValueAtTime(5000, this.at(t)); lp.frequency.exponentialRampToValueAtTime(200, this.at(t + 1.4));
    this.env(ng, t, 0.004, 0.75 * vol, 1.4); n.connect(lp).connect(ng).connect(this.out); n.start(this.at(t)); n.stop(this.at(t + 1.6));
    const hn = this.src(this.noiseBuf(0.5)), hp = ctx.createBiquadFilter(), hg = ctx.createGain(); hp.type = "highpass"; hp.frequency.value = 3500;
    this.env(hg, t + 0.02, 0.003, 0.25 * vol, 0.4); hn.connect(hp).connect(hg).connect(this.out); hn.start(this.at(t)); hn.stop(this.at(t + 0.5));
  }
  /** 카드 바람소리 */
  private whoosh(t: number, dur: number) {
    const ctx = this.ctx!, n = this.src(this.noiseBuf(dur + 0.2)), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    bp.type = "bandpass"; bp.Q.value = 2.2; bp.frequency.setValueAtTime(400, this.at(t)); bp.frequency.exponentialRampToValueAtTime(2400, this.at(t + dur * 0.5)); bp.frequency.exponentialRampToValueAtTime(600, this.at(t + dur));
    g.gain.setValueAtTime(0.0001, this.at(t)); g.gain.exponentialRampToValueAtTime(0.22, this.at(t + dur * 0.45)); g.gain.exponentialRampToValueAtTime(0.0001, this.at(t + dur));
    n.connect(bp).connect(g).connect(this.out); n.start(this.at(t)); n.stop(this.at(t + dur + 0.1));
  }
  /** 고등급 서스펜스 — 고조되는 패드 */
  private swell(t: number, dur: number, rank: number) {
    const ctx = this.ctx!, base = rank === 3 ? 110 : 146.8;
    for (const m of [1, 1.5, 2, 3]) {
      const o = this.osc("sawtooth", base * m), lp = ctx.createBiquadFilter(), g = ctx.createGain();
      lp.type = "lowpass"; lp.frequency.setValueAtTime(400, this.at(t)); lp.frequency.exponentialRampToValueAtTime(3500, this.at(t + dur));
      g.gain.setValueAtTime(0.0001, this.at(t)); g.gain.exponentialRampToValueAtTime(0.05, this.at(t + dur)); g.gain.exponentialRampToValueAtTime(0.0001, this.at(t + dur + 0.08));
      o.connect(lp).connect(g).connect(this.out); o.start(this.at(t)); o.stop(this.at(t + dur + 0.1));
    }
  }
  /** 화음 — 에픽(신비), 레전드(장조 금관), 신화(웅장한 단조→장조) */
  private chord(t: number, rank: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const sets: Record<number, number[]> = { 1: [293.7, 349.2, 440, 587.3], 2: [261.6, 329.6, 392, 523.3, 659.3], 3: [220, 261.6, 329.6, 440, 554.4, 659.3] };
    for (const [k, f] of (sets[rank] ?? sets[1]).entries()) {
      for (const det of [-4, 4]) {
        const o = this.osc(rank >= 2 ? "sawtooth" : "triangle", f), lp = ctx.createBiquadFilter(), g = ctx.createGain();
        o.detune.value = det; lp.type = "lowpass"; lp.frequency.setValueAtTime(rank >= 2 ? 900 : 2400, this.at(t)); lp.frequency.exponentialRampToValueAtTime(rank >= 2 ? 3200 : 2400, this.at(t + 0.25));
        const st = t + k * 0.03; g.gain.setValueAtTime(0.0001, this.at(st)); g.gain.exponentialRampToValueAtTime(vol / 4, this.at(st + 0.06)); g.gain.exponentialRampToValueAtTime(0.0001, this.at(st + dur));
        o.connect(lp).connect(g).connect(this.out); o.start(this.at(st)); o.stop(this.at(st + dur + 0.05));
      }
    }
  }
  /** 뒤집기 — 금속 울림(부분음이 비정수배인 종소리) */
  private shing(t: number, rank: number) {
    const ctx = this.ctx!, base = 1180 + rank * 140;
    for (const [m, a] of [[1, 0.12], [2.41, 0.06], [3.9, 0.04], [5.2, 0.025]] as [number, number][]) {
      const o = this.osc("sine", base * m), g = ctx.createGain(); this.env(g, t, 0.002, a * (1 + rank * 0.25), 0.9 + rank * 0.3);
      o.connect(g).connect(this.out); o.start(this.at(t)); o.stop(this.at(t + 1.6));
    }
    const n = this.src(this.noiseBuf(0.08)), hp = this.ctx!.createBiquadFilter(), ng = this.ctx!.createGain(); hp.type = "highpass"; hp.frequency.value = 4000; this.env(ng, t, 0.001, 0.12, 0.06);
    n.connect(hp).connect(ng).connect(this.out); n.start(this.at(t)); n.stop(this.at(t + 0.1));
  }

  /** 건너뛰기/닫기 — 예약된 소리 모두 정지 */
  stop() {
    if (!this.ctx) return;
    const ctx = this.ctx; this.ctx = null;
    try { this.out.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05); } catch { /* ignore */ }
    setTimeout(() => { for (const n of this.nodes) { try { n.stop(); } catch { /* ignore */ } } ctx.close().catch(() => {}); }, 220);
  }
}
