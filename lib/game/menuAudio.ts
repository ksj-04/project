// ═══════════════════════════════════════════════════════════════
//  사이트(메뉴) 오디오 — 절차적 판타지 오케스트라 BGM + 메뉴 효과음
//  - 음원 파일 없이 WebAudio로 실시간 작곡·합성(D단조, 80BPM, 16마디 루프)
//    패드(현악 앙상블) · 저음 드론 · 현악 스타카토 오스티나토 · 타이코 북 · 합창 · 호른/플루트 선율
//    + 모닥불 타닥임 · 바람 앰비언스
//  - 루프마다 편성이 바뀜(인트로 → 북·선율 → 숨 고르기 → 절정 …) → 반복 피로 감소
//  - 브라우저 자동재생 정책: 첫 클릭/키 입력 때 시작
//  - 음소거 상태는 localStorage("pd_mute")에 저장(게임 효과음에도 적용)
// ═══════════════════════════════════════════════════════════════
import { SoundFx, type SfxName } from "./sfx";

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const BPM = 80, E8 = 60 / BPM / 2; // 8분음표 길이
const LOOP = 128; // 16마디 × 8

type Chord = { root: number; pad: [number, number, number] };
const CH: Record<string, Chord> = {
  Dm: { root: 38, pad: [57, 62, 65] }, Bb: { root: 34, pad: [58, 62, 65] }, F: { root: 41, pad: [57, 60, 65] }, C: { root: 36, pad: [55, 60, 64] },
  Gm: { root: 43, pad: [55, 58, 62] }, A: { root: 33, pad: [57, 61, 64] },
};
const PROG = ["Dm", "Bb", "F", "C", "Dm", "Bb", "Gm", "A"]; // 2마디씩
// 주선율 [음, 길이(8분음표)] — 2마디(16)씩 맞춤
const MELODY: [number, number][] = [
  [69, 4], [74, 2], [76, 2], [77, 6], [76, 2],
  [74, 4], [77, 2], [74, 2], [70, 8],
  [72, 4], [77, 2], [79, 2], [81, 6], [79, 2],
  [76, 4], [79, 2], [76, 2], [72, 8],
  [81, 6], [79, 2], [77, 4], [76, 4],
  [77, 4], [74, 4], [70, 4], [74, 4],
  [79, 4], [77, 2], [74, 2], [70, 4], [74, 4],
  [73, 4], [76, 4], [69, 8],
];
const MEL_AT = new Map<number, [number, number]>();
{ let s = 0; for (const [m, l] of MELODY) { MEL_AT.set(s, [m, l]); s += l; } }

class MenuAudio {
  private ctx: AudioContext | null = null;
  private fx: SoundFx | null = null;
  private music: GainNode | null = null; private rev: GainNode | null = null; private dry: GainNode | null = null;
  private noise: AudioBuffer | null = null; private brown: AudioBuffer | null = null;
  private timer = 0; private step = 0; private next = 0; private playing = false;
  private amb: AudioScheduledSourceNode[] = [];
  private want = false; // 현재 화면이 음악을 원하는지
  private installed = false; private unlocked = false;
  private _muted = false; private subs = new Set<(m: boolean) => void>();
  private lastHover = 0;

  private prefLoaded = false;
  get muted() {
    if (!this.prefLoaded && typeof window !== "undefined") { this.prefLoaded = true; try { this._muted = localStorage.getItem("pd_mute") === "1"; } catch { /* 무시 */ } }
    return this._muted;
  }
  subscribe(fn: (m: boolean) => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }

  /** 1회 설치: 첫 사용자 입력 시 오디오 잠금 해제 + 전역 클릭/호버 효과음 */
  install() {
    if (this.installed || typeof window === "undefined") return;
    this.installed = true;
    void this.muted; // 저장된 음소거 설정 로드
    if (process.env.NODE_ENV !== "production") (window as unknown as { __menuAudio: MenuAudio }).__menuAudio = this; // 개발용 점검 핸들
    const unlock = () => {
      this.ensure();
      if (!this.unlocked && this.ctx) { this.unlocked = true; if (this.want && !this._muted) this.startMusic(); }
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    window.addEventListener("touchstart", unlock, { capture: true, passive: true });
    document.addEventListener("click", (e) => this.onClick(e), true);
    document.addEventListener("pointerover", (e) => this.onHover(e), true);
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else { void this.ctx.resume(); this.next = Math.max(this.next, this.ctx.currentTime + 0.08); }
    });
  }

  /** 화면 전환 시 호출 — 게임 플레이 중엔 false */
  setScene(active: boolean) {
    this.want = active;
    if (active) { if (this.unlocked && !this._muted) this.startMusic(); }
    else this.stopMusic();
  }

  toggleMute() { this.setMuted(!this._muted); }
  setMuted(m: boolean) {
    this._muted = m;
    try { localStorage.setItem("pd_mute", m ? "1" : "0"); } catch { /* 무시 */ }
    this.fx?.setVolume(m ? 0 : 1);
    if (m) this.stopMusic(); else if (this.want && this.unlocked) this.startMusic();
    for (const f of this.subs) f(m);
  }

  /** 메뉴 효과음 재생 */
  ui(name: SfxName) { if (this._muted || !this.want) return; this.ensure(); this.fx?.play(name); }

  // ───────── 내부 ─────────
  private ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      let c: AudioContext; try { c = new AC(); } catch { return; }
      this.build(c);
    }
    if (this.ctx && this.ctx.state === "suspended" && !document.hidden) void this.ctx.resume();
  }
  /** 오디오 그래프 구성(테스트 시 OfflineAudioContext 주입 가능) */
  private build(c: BaseAudioContext) {
    {
      this.ctx = c as AudioContext;
      this.fx = new SoundFx(c); this.fx.setVolume(this._muted ? 0 : 0.9);
      // 음악 버스: 드라이 + 대성당 리버브 → 컴프레서
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.3;
      this.music = c.createGain(); this.music.gain.value = 0; this.music.connect(comp); comp.connect(c.destination);
      this.dry = c.createGain(); this.dry.connect(this.music);
      const conv = c.createConvolver(); conv.buffer = this.ir(c, 3.4);
      const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 5200;
      const wet = c.createGain(); wet.gain.value = 0.55;
      this.rev = c.createGain(); this.rev.connect(conv); conv.connect(lp); lp.connect(wet); wet.connect(this.music);
      const sr = c.sampleRate, n = sr * 4;
      this.noise = c.createBuffer(1, n, sr); this.brown = c.createBuffer(1, n, sr);
      const wd = this.noise.getChannelData(0), bd = this.brown.getChannelData(0); let b = 0;
      for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; wd[i] = x; b = (b + 0.02 * x) / 1.02; bd[i] = b * 3.5; }
    }
  }
  private ir(c: BaseAudioContext, sec: number) {
    const sr = c.sampleRate, n = Math.floor(sr * sec), buf = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n; lp += ((Math.random() * 2 - 1) - lp) * (0.45 - t * 0.35); d[i] = lp * 1.7 * Math.pow(1 - t, 2.2) * Math.min(1, i / (sr * 0.02)); } }
    return buf;
  }
  private startMusic() {
    this.ensure(); const c = this.ctx; if (!c || !this.music) return;
    const g = this.music.gain; g.cancelScheduledValues(c.currentTime); g.setValueAtTime(g.value, c.currentTime); g.linearRampToValueAtTime(0.55, c.currentTime + 2.5);
    if (this.playing) return;
    this.playing = true; this.step = 0; this.next = c.currentTime + 0.15;
    this.startAmbience();
    this.timer = window.setInterval(() => this.tick(), 90);
  }
  private stopMusic() {
    const c = this.ctx; if (!c || !this.music || !this.playing) return;
    const g = this.music.gain; g.cancelScheduledValues(c.currentTime); g.setValueAtTime(g.value, c.currentTime); g.linearRampToValueAtTime(0, c.currentTime + 1.2);
    this.playing = false; window.clearInterval(this.timer);
    const amb = this.amb; this.amb = [];
    window.setTimeout(() => { for (const s of amb) { try { s.stop(); } catch { /* 이미 정지 */ } } }, 1300);
  }
  private tick() {
    const c = this.ctx; if (!c || !this.playing) return;
    while (this.next < c.currentTime + 0.6) { this.schedule(this.step, this.next); this.next += E8; this.step++; }
  }

  // 한 칸(8분음표) 스케줄
  private schedule(step: number, t: number) {
    const loop = Math.floor(step / LOOP), s = step % LOOP, bar = s >> 3, e = s & 7;
    const chord = CH[PROG[bar >> 1]], secB = bar >= 8;
    const intro = loop === 0, drums = loop >= 1, melody = loop === 1 || (loop >= 3 && loop % 2 === 1), horn = loop >= 3 && loop % 2 === 1;
    if ((s & 15) === 0) { // 코드 전환(2마디)
      const len = E8 * 16;
      for (const m of chord.pad) this.pad(t, m, len + 1.6, intro ? 0.85 : 1);
      this.bass(t, chord.root, len);
      if (secB || loop >= 2) this.choir(t, chord.pad, len, secB ? 1 : 0.6);
      if (s === 0 && loop >= 1) this.impact(t);
    }
    // 현악 스타카토 오스티나토(인트로는 서서히 커짐)
    const tones = [chord.root + 24, ...chord.pad, chord.pad[0] + 12], pat = [0, 1, 2, 3, 4, 3, 2, 1];
    const ov = intro ? Math.min(1, s / 64) * 0.8 : secB && loop % 2 === 0 ? 0.75 : 1;
    if (ov > 0.05) this.pluck(t, tones[pat[e]], (e === 0 ? 1 : e === 4 ? 0.8 : 0.6) * ov);
    // 타이코 북
    if (drums) {
      if (e === 0) this.taiko(t, 1, bar % 2 === 0 ? 1 : 0.8);
      if (e === 3) this.taiko(t, 0.55, 0.5);
      if (e === 4) this.taiko(t, 0.8, 0.75);
      if (e === 6 && bar % 2 === 1) this.taiko(t, 0.6, 0.55);
      if (bar % 4 === 3 && e >= 6) this.taiko(t, 0.5, 0.45 + (e - 6) * 0.15); // 필인
      if (e % 2 === 1 && loop >= 2) this.shaker(t);
    }
    // 주선율
    if (melody) { const n = MEL_AT.get(s); if (n) { this.lead(t, n[0], n[1] * E8); if (horn) this.horn(t, n[0] - 12, n[1] * E8); } }
    // 루프 끝: 다음 루프로 빨려드는 스웰
    if (s === LOOP - 8) this.swell(t, E8 * 8);
    // 모닥불 타닥임
    if (Math.random() < 0.35) this.crackle(t + Math.random() * E8);
  }

  // ───────── 악기 ─────────
  private out(send: number, vol: number) {
    const c = this.ctx!, o = c.createGain(); o.gain.value = vol; o.connect(this.dry!);
    const s = c.createGain(); s.gain.value = send; o.connect(s); s.connect(this.rev!); return o;
  }
  private env(p: AudioParam, t: number, a: number, g: number, hold: number, rel: number) {
    p.setValueAtTime(0.0001, t); p.linearRampToValueAtTime(g, t + a); p.setValueAtTime(g, t + a + hold); p.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }
  /** 현악 앙상블 패드: 디튠 톱니 2 → 숨쉬는 로우패스 */
  private pad(t: number, m: number, len: number, k: number) {
    const c = this.ctx!, o = this.out(0.55, 0.05 * k), f = mtof(m);
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 800; lp.Q.value = 0.6;
    const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 0.12 + Math.random() * 0.08; lg.gain.value = 300; l.connect(lg); lg.connect(lp.frequency);
    const g = c.createGain(); this.env(g.gain, t, 1.4, 1, Math.max(0.2, len - 3.2), 1.8);
    for (const d of [-8, 7]) { const os = c.createOscillator(); os.type = "sawtooth"; os.frequency.value = f; os.detune.value = d; os.connect(lp); os.start(t); os.stop(t + len + 0.3); }
    lp.connect(g); g.connect(o); l.start(t); l.stop(t + len + 0.3);
  }
  private bass(t: number, m: number, len: number) {
    const c = this.ctx!, o = this.out(0.2, 0.16), f = mtof(m);
    const s = c.createOscillator(); s.frequency.value = f; const g = c.createGain(); this.env(g.gain, t, 0.6, 1, len - 1.2, 1.2); s.connect(g); g.connect(o); s.start(t); s.stop(t + len + 0.2);
    const sw = c.createOscillator(); sw.type = "sawtooth"; sw.frequency.value = f * 2; const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 280;
    const g2 = c.createGain(); this.env(g2.gain, t, 0.4, 0.35, len - 1, 1); sw.connect(lp); lp.connect(g2); g2.connect(o); sw.start(t); sw.stop(t + len + 0.2);
  }
  /** 합창 "아—": 톱니 → 3포먼트 */
  private choir(t: number, ms: number[], len: number, k: number) {
    const c = this.ctx!, o = this.out(0.75, 0.035 * k), mix = c.createGain();
    for (const m of ms) for (const d of [-6, 6]) {
      const os = c.createOscillator(); os.type = "sawtooth"; os.frequency.value = mtof(m + 12); os.detune.value = d;
      const v = c.createOscillator(), vg = c.createGain(); v.frequency.value = 4.8 + Math.random(); vg.gain.value = 3; v.connect(vg); vg.connect(os.frequency);
      os.connect(mix); os.start(t); os.stop(t + len + 2); v.start(t); v.stop(t + len + 2);
    }
    const g = c.createGain(); this.env(g.gain, t, 1.8, 1, Math.max(0.2, len - 3), 2);
    for (const [f, q, a] of [[750, 5, 1], [1150, 6, 0.55], [2850, 8, 0.25]]) { const bq = c.createBiquadFilter(); bq.type = "bandpass"; bq.frequency.value = f; bq.Q.value = q; const ga = c.createGain(); ga.gain.value = a; mix.connect(bq); bq.connect(ga); ga.connect(g); }
    g.connect(o);
  }
  /** 현악 스타카토 */
  private pluck(t: number, m: number, k: number) {
    const c = this.ctx!, o = this.out(0.35, 0.05 * k), f = mtof(m);
    const os = c.createOscillator(); os.type = "sawtooth"; os.frequency.value = f;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(2600, t); lp.frequency.exponentialRampToValueAtTime(700, t + 0.2);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(1, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    os.connect(lp); lp.connect(g); g.connect(o); os.start(t); os.stop(t + 0.3);
  }
  /** 타이코 북: 피치 하강 사인 + 가죽 노이즈 */
  private taiko(t: number, size: number, k: number) {
    const c = this.ctx!, o = this.out(0.3, 0.42 * k);
    const s = c.createOscillator(); s.frequency.setValueAtTime(95 * (1.3 - size * 0.3), t); s.frequency.exponentialRampToValueAtTime(42, t + 0.28 * size);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(1, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55 * size + 0.15);
    s.connect(g); g.connect(o); s.start(t); s.stop(t + 0.9);
    const n = c.createBufferSource(); n.buffer = this.noise; const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 700;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.45, t + 0.003); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    n.connect(lp); lp.connect(ng); ng.connect(o); n.start(t, Math.random() * 3); n.stop(t + 0.2);
  }
  private shaker(t: number) {
    const c = this.ctx!, o = this.out(0.2, 0.05);
    const n = c.createBufferSource(); n.buffer = this.noise; const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 6000;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(1, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    n.connect(hp); hp.connect(g); g.connect(o); n.start(t, Math.random() * 3); n.stop(t + 0.1);
  }
  /** 플루트/호른풍 선율: 삼각+사인, 늦게 걸리는 비브라토 */
  private lead(t: number, m: number, len: number) {
    const c = this.ctx!, o = this.out(0.5, 0.11), f = mtof(m);
    const g = c.createGain(); this.env(g.gain, t, 0.07, 1, Math.max(0.05, len - 0.25), 0.45);
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2800;
    const v = c.createOscillator(), vg = c.createGain(); v.frequency.value = 5.2; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.6, len * 0.6)); v.connect(vg);
    for (const [w, mul, a] of [["triangle", 1, 1], ["sine", 2, 0.25]] as [OscillatorType, number, number][]) {
      const os = c.createOscillator(); os.type = w; os.frequency.value = f * mul; vg.connect(os.frequency);
      const ga = c.createGain(); ga.gain.value = a; os.connect(ga); ga.connect(lp); os.start(t); os.stop(t + len + 0.6);
    }
    // 숨소리
    const n = c.createBufferSource(); n.buffer = this.noise; const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = f * 2; bp.Q.value = 2;
    const ng = c.createGain(); ng.gain.value = 0.05; n.connect(bp); bp.connect(ng); ng.connect(lp); n.start(t, Math.random() * 3); n.stop(t + len + 0.5);
    lp.connect(g); g.connect(o); v.start(t); v.stop(t + len + 0.6);
  }
  /** 금관 호른(선율 한 옥타브 아래로 받침) */
  private horn(t: number, m: number, len: number) {
    const c = this.ctx!, o = this.out(0.55, 0.06), f = mtof(m);
    const os = c.createOscillator(); os.type = "sawtooth"; os.frequency.value = f;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(1300, t + 0.15); lp.Q.value = 1.2;
    const g = c.createGain(); this.env(g.gain, t, 0.1, 1, Math.max(0.05, len - 0.3), 0.5);
    os.connect(lp); lp.connect(g); g.connect(o); os.start(t); os.stop(t + len + 0.7);
  }
  /** 루프 시작 시네마틱 히트 */
  private impact(t: number) {
    const c = this.ctx!, o = this.out(0.6, 0.5);
    const s = c.createOscillator(); s.frequency.setValueAtTime(60, t); s.frequency.exponentialRampToValueAtTime(30, t + 1.2);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(1, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 2);
    s.connect(g); g.connect(o); s.start(t); s.stop(t + 2.1);
    const n = c.createBufferSource(); n.buffer = this.brown; const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(1500, t); lp.frequency.exponentialRampToValueAtTime(150, t + 1.5);
    const ng = c.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.7, t + 0.01); ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    n.connect(lp); lp.connect(ng); ng.connect(o); n.start(t, Math.random()); n.stop(t + 1.9);
  }
  private swell(t: number, len: number) {
    const c = this.ctx!, o = this.out(0.6, 0.14);
    const n = c.createBufferSource(); n.buffer = this.noise; const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(4000, t + len);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + len - 0.02); g.gain.linearRampToValueAtTime(0.0001, t + len + 0.05);
    n.connect(bp); bp.connect(g); g.connect(o); n.start(t, Math.random()); n.stop(t + len + 0.1);
  }
  private crackle(t: number) {
    const c = this.ctx!, o = this.out(0.15, 0.06 + Math.random() * 0.08);
    const n = c.createBufferSource(); n.buffer = this.noise; const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 900 + Math.random() * 2800; bp.Q.value = 1.4;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(1, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.015 + Math.random() * 0.03);
    n.connect(bp); bp.connect(g); g.connect(o); n.start(t, Math.random() * 3); n.stop(t + 0.06);
  }
  /** 상시 앰비언스: 바람 + 모닥불 저음 웅웅 */
  private startAmbience() {
    const c = this.ctx!, t = c.currentTime;
    const wind = c.createBufferSource(); wind.buffer = this.brown; wind.loop = true;
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 420; bp.Q.value = 0.7;
    const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 0.07; lg.gain.value = 220; l.connect(lg); lg.connect(bp.frequency);
    const wg = c.createGain(); wg.gain.value = 0.05; const l2 = c.createOscillator(), l2g = c.createGain(); l2.frequency.value = 0.11; l2g.gain.value = 0.025; l2.connect(l2g); l2g.connect(wg.gain);
    wind.connect(bp); bp.connect(wg); wg.connect(this.out(0.3, 1));
    const fire = c.createBufferSource(); fire.buffer = this.brown; fire.loop = true; const flp = c.createBiquadFilter(); flp.type = "lowpass"; flp.frequency.value = 180;
    const fg = c.createGain(); fg.gain.value = 0.05; fire.connect(flp); flp.connect(fg); fg.connect(this.out(0.1, 1));
    for (const s of [wind, l, l2, fire]) s.start(t);
    this.amb = [wind, l, l2, fire];
  }

  // ───────── 전역 클릭/호버 → 메뉴 효과음 ─────────
  private onClick(e: Event) {
    if (!this.want || this._muted) return;
    const el = (e.target as Element | null)?.closest?.("button, a, [role=button]") as HTMLElement | null;
    if (!el || (el as HTMLButtonElement).disabled) return;
    const tag = el.dataset.sfx;
    if (tag === "none") return;
    let name: SfxName = "uiClick";
    if (tag) name = tag as SfxName;
    else {
      const label = `${el.getAttribute("aria-label") ?? ""} ${el.textContent ?? ""}`;
      if (/뒤로|닫기|취소|←/.test(label)) name = "uiBack";
      else if (/시작/.test(label)) name = "uiStart";
      else if (/소환|뽑기|연차/.test(label)) name = "uiMagic";
      else if (/선택|확인|강화|구매|해금|받기/.test(label)) name = "uiConfirm";
    }
    this.ui(name);
  }
  private onHover(e: PointerEvent) {
    if (!this.want || this._muted || e.pointerType === "touch") return;
    const el = (e.target as Element | null)?.closest?.("[data-hover]");
    if (!el || (e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) return;
    const now = performance.now(); if (now - this.lastHover < 60) return; this.lastHover = now;
    this.ui("uiHover");
  }
}

export const menuAudio = new MenuAudio();
