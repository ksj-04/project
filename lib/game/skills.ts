import * as THREE from "three";
import { Vfx, TEX_FLARE, TEX_GLOW, TEX_RING, TEX_SMOKE } from "./vfx";
import { palOf, TRAIT_BY_ID, ACTIVE_TRAITS, EVO_COLOR, EVO_LV, TRANS_LV, TRANS_COLOR, traitsFor, type FxPalette } from "./traits";

// 보조 tick id → 소속 특성(지속형 스킬의 내부 타이머)
const TICK_TRAIT: Record<string, string> = {
  fr_bliz_t: "fr_blizzard", fr_bliz_ring: "fr_blizzard", fr_dom_t: "fr_l_domain", fr_dom_f: "fr_l_domain",
  py_hell_t: "py_l_hell", py_hell_w: "py_l_hell", bl_rain_t: "bl_l_rain", bl_rain_w: "bl_l_rain",
  so_gs_blink: "so_l_gunship", so_gs_gun: "so_l_gunship", so_gs_shell: "so_l_gunship",
  ch_haste_t: "ch_l_haste",
};
const BASE_CTX = "@base"; // 캐릭터 기본 공격(상시형 특성의 숙련·각성 보너스가 적용되는 대상)
import { makeDrone, droneTip, type DroneParts } from "./droneModel";
import { makeGunship, animateGunship, type GunshipParts } from "./gunshipModel";
const SHIP_V = new THREE.Vector3();

// ---------------------------------------------------------------------------
// 캐릭터 전용 스킬 런타임
// - 각 캐릭터의 기본 능력 + 강화 특성(traits.ts)의 효과와 연출을 담당.
// - 엔진(engine3d)은 SkillHost 인터페이스로 최소한의 기능만 노출한다.
// ---------------------------------------------------------------------------

export interface SkEnemy {
  id: number; obj: THREE.Object3D; radius: number; isBoss: boolean; hp: number; maxHp: number; stun: number; slow: number;
  burn?: number; burnDps?: number;
}
export interface SkillHost {
  vfx: Vfx; player: THREE.Object3D;
  enemies(): SkEnemy[];
  angle(): number; moving(): boolean;
  dmgMult(): number; ground(x: number, z: number): number;
  /** dmg는 최종 피해(배율 포함). quiet=true면 타격 연출/특성 훅 생략(지속 피해용) */
  hit(e: SkEnemy, dmg: number, kx: number, kz: number, quiet?: boolean): void;
  heal(n: number): void; maxHp(): number;
  shake(n: number): void;
  sfx(freq: number, dur: number, type?: OscillatorType, gain?: number): void;
  patch(x: number, z: number, r: number, life: number, dmg: number, slow: number, color: number): void;
  refire(dx: number, dz: number): void;
  mulFireRate(f: number): void;
  addRift(x: number, z: number): void;
  killStacks(): number;
  /** 플레이어 무적 시간 부여(초) */
  invuln(t: number): void;
  /** 캐릭터 모델 모션 재생 — skill 은 전용 시전 모션(없으면 공격 모션) */
  anim(kind: "attack" | "skill"): void;
}

type ShotKind = "orb" | "lance" | "wave" | "rocket" | "bat" | "phoenix" | "arrow" | "gale" | "drone";
interface Shot {
  kind: ShotKind; x: number; z: number; h: number; vx: number; vz: number; speed: number; life: number; age: number;
  r: number; dmg: number; pierce: number; knock: number; home: number; hit: Set<number>;
  color: number; hot: number; size: number;
  obj?: THREE.Object3D; fx?: ReturnType<Vfx["add"]>; dr?: DroneParts;
  onHit?: (e: SkEnemy, s: Shot) => void; onEnd?: (s: Shot) => void; acc: number;
  ctx?: string | null; // 발사한 특성(숙련/각성 배율·각성 이펙트 유지)
}
interface Zone { x: number; z: number; r: number; life: number; max: number; every: number; t: number; tick?: (zn: Zone) => void; upd?: (zn: Zone, dt: number) => void; end?: (zn: Zone) => void; data?: Record<string, number>; ctx?: string | null; }
interface Fall { t: number; dur: number; sx: number; sy: number; sz: number; tx: number; ty: number; tz: number; arc: number; size: number; color: number; hot: number; deep: number; smoke: boolean; onLand: () => void; ctx?: string | null; }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;
const GOLD = 0xffd98a; // 전설 스킬 공용 금빛
type Col3 = [number, number, number];

export class SkillRuntime {
  lv: Record<string, number> = {};
  /** 영웅 전용 룬: 스킬 피해 배율 / 재사용 대기시간 배율 */
  skillMul = 1; cdMul = 1;
  mods = { pierce: 0, ricochet: 0, crit: 0, dmgTaken: 1, bulletDmg: 1, arrowDmg: 1, meleeRange: 0, riftCount: 0, riftKills: 0, shatterMul: 1, shatterR: 0 };
  private P: FxPalette;
  private cd: Record<string, number> = {};
  private tasks: { t: number; fn: () => void }[] = [];
  private shots: Shot[] = []; private zones: Zone[] = []; private falls: Fall[] = [];
  private mines: { x: number; z: number; y: number; arm: number; blink: number; fx: ReturnType<Vfx["add"]> }[] = [];
  private drones: { d: DroneParts; fx: ReturnType<Vfx["add"]>; cd: number; yaw: number; recoil: number; heat: number }[] = [];
  private tmpV = new THREE.Vector3();
  private hands: { pivot: THREE.Group; fx: ReturnType<Vfx["add"]>; len: number; ang: number; spd: number }[] = [];
  private touch = new Map<number, number>();
  private inEcho = false; private chain = 0; private burnT = 0; private dronePhase = 0;
  private ship: { grp: THREE.Group; parts: GunshipParts; fx: ReturnType<Vfx["add"]>; ang: number; trail: number } | null = null; // 건쉽(so_l_gunship)
  /** 치명상 부활 시 화면에 띄울 문구(되감기 / 불사의 진조) */
  reviveLabel = "되감기";

  constructor(private h: SkillHost, private ability: string) { this.P = palOf(ability); }

  /** 실제 보유 레벨(0~8) */
  raw(id: string): number { return this.lv[id] ?? 0; }
  /** 특성 고유 공식에 쓰는 '실효 레벨' — 원래 설계 최대치(base)에서 멈춘다(그 이후는 숙련/각성 배율로 강화) */
  L(id: string): number { const r = this.lv[id] ?? 0; const b = TRAIT_BY_ID[id]?.base; return b != null ? Math.min(r, b) : r; }
  evolved(id: string): boolean { return this.raw(id) >= EVO_LV; }
  /** 전설 Lv10 초월 */
  transcended(id: string): boolean { return this.raw(id) >= TRANS_LV; }
  /** 숙련 레벨 수(원래 최대치 초과 ~ Lv7) */
  private over(id: string): number { const b = TRAIT_BY_ID[id]?.base ?? 0; return Math.max(0, Math.min(this.raw(id), EVO_LV - 1) - b); }
  /** 초월 수련 레벨 수(전설 Lv9) */
  private beyond(id: string): number { return Math.max(0, Math.min(this.raw(id), TRANS_LV - 1) - EVO_LV); }
  /** 발동형 특성 자체 피해 배율 / 재사용 배율 */
  traitDmgMul(id: string): number { return (1 + 0.15 * this.over(id)) * (this.evolved(id) ? 1.6 : 1) * (1 + 0.2 * this.beyond(id)) * (this.transcended(id) ? 1.5 : 1); }
  private traitCdMul(id: string): number { return (1 - 0.06 * this.over(id)) * (this.evolved(id) ? 0.75 : 1) * (1 - 0.05 * this.beyond(id)) * (this.transcended(id) ? 0.8 : 1); }
  /** 상시형 특성들의 숙련·각성·초월 → 기본 공격 피해 배율(recalc 에서 갱신) */
  baseMul = 1; private baseEvo = false; private baseTrans = false;
  private anyTrans = false; private auraT = 0; private pulseT = 5; private flourishCd = 0;
  // 현재 시전 중인 특성 컨텍스트 — dm() 배율과 각성 이펙트 색을 결정. 지연 실행(after/투사체/장판/낙하)에도 이어진다.
  private ctx: string | null = null;
  private echoArm = new Map<string, number>(); // 각성/초월 연속 발동 남은 횟수(연속 발동분은 다시 예약하지 않음)
  private setCtx(c: string | null) {
    this.ctx = c;
    const evo = c == null ? false : c === BASE_CTX ? this.baseEvo : this.evolved(c);
    const tr = c == null ? false : c === BASE_CTX ? this.baseTrans : this.transcended(c);
    this.h.vfx.trans = tr;
    this.h.vfx.evo = tr ? (TRANS_COLOR[this.ability] ?? 0xffffff) : evo ? (EVO_COLOR[this.ability] ?? 0xffffff) : null;
  }
  private ctxMul(): number { const c = this.ctx; return c == null ? 1 : c === BASE_CTX ? this.baseMul : this.traitDmgMul(c); }
  private withCtx<A extends unknown[], R>(c: string | null, fn: (...a: A) => R): (...a: A) => R {
    return (...a: A) => { const prev = this.ctx; this.setCtx(c); try { return fn(...a); } finally { this.setCtx(prev); } };
  }
  /** 전설 스킬 레벨 배율: Lv1 ×1 · Lv2 ×1.5 · Lv3 ×2 */
  private ls(n: number): number { return 1 + 0.5 * (n - 1); }
  /** 보유 특성으로부터 엔진이 읽는 수치(mods)를 다시 계산 */
  private recalc() {
    const m = this.mods, L = (id: string) => this.L(id);
    const ae = L("kn_l_aegis");
    m.dmgTaken = (1 - 0.08 * L("kn_bulwark")) * (ae ? 0.75 - 0.05 * ae : 1);
    m.pierce = L("so_ap") + (L("so_l_minigun") ? 3 : 0); m.bulletDmg = 1 + 0.06 * L("so_ap");
    const de = L("ar_l_deadeye");
    m.ricochet = L("ar_ricochet") + (de ? 3 : 0); m.arrowDmg = (1 + 0.05 * L("ar_ricochet")) * (1 + 0.25 * de);
    m.crit = 0.07 * L("ar_eagle") + (de ? 0.3 + 0.1 * de : 0);
    m.meleeRange = 0.5 * L("op_wave");
    const rl = L("ri_l_lord");
    m.riftCount = L("ri_fast") + (rl ? 2 : 0); m.riftKills = 4 * L("ri_collapse") + (rl ? 8 : 0);
    m.shatterMul = (1 + 0.2 * L("ri_shatter")) * (rl ? 2 + rl : 1); m.shatterR = 0.3 * L("ri_shatter") + (rl ? 2 + rl : 0);
    // ----- 각성(Lv8) 상시형 추가 수치 -----
    const ev = (id: string) => this.evolved(id);
    if (ev("kn_bulwark")) m.dmgTaken *= 0.9;
    if (ev("so_ap")) m.pierce += 2;
    if (ev("so_l_minigun")) m.pierce += 2;
    if (ev("ar_ricochet")) m.ricochet += 2;
    if (ev("ar_eagle")) m.crit += 0.1;
    if (ev("ar_l_deadeye")) m.crit += 0.1;
    if (ev("op_wave")) m.meleeRange += 1;
    if (ev("ri_shatter")) { m.shatterMul *= 1.5; m.shatterR += 1; }
    if (ev("ri_l_lord")) m.shatterMul *= 1.3;
    if (ev("ri_fast")) m.riftCount += 1;
    if (ev("ri_collapse")) m.riftKills += 4;
    // ----- 초월(전설 Lv10) 상시형 추가 수치 -----
    const tr = (id: string) => this.transcended(id);
    if (tr("so_l_minigun")) m.pierce += 3;
    if (tr("ar_l_deadeye")) m.crit += 0.15;
    if (tr("ri_l_lord")) m.shatterMul *= 1.5;
    // 상시형 특성의 숙련·각성·초월 → 기본 공격 배율
    let bm = 1, be = false, bt = false, any = false;
    for (const t of traitsFor(this.ability)) {
      if (this.transcended(t.id)) any = true;
      if (ACTIVE_TRAITS.has(t.id) || this.raw(t.id) <= 0) continue;
      bm *= (1 + 0.08 * this.over(t.id)) * (this.evolved(t.id) ? 1.35 : 1) * (1 + 0.1 * this.beyond(t.id)) * (this.transcended(t.id) ? 1.5 : 1);
      if (this.evolved(t.id)) be = true;
      if (this.transcended(t.id)) bt = true;
    }
    this.baseMul = bm; this.baseEvo = be; this.baseTrans = bt; this.anyTrans = any;
  }
  /** 특성 1레벨 획득. 즉시 반영되는 수치(mods)를 갱신한다 */
  add(id: string) {
    const def = TRAIT_BY_ID[id]; if (!def || this.raw(id) >= def.max) return;
    const n = (this.lv[id] = this.raw(id) + 1);
    this.recalc();
    if (n <= def.base) { // 고유 레벨 구간에서만 즉시 효과(숙련 구간은 배율로만 강화)
      switch (id) {
        case "me_overclock": this.h.mulFireRate(1.08); break;
        case "so_l_minigun": this.h.mulFireRate(n === 1 ? 1.6 : 1.15); break;
        case "me_drone": case "me_l_legion": this.buildDrones(); break;
        case "ch_hands": this.buildHands(); break;
        case "so_l_gunship": this.buildShip(); break;
        case "ch_l_haste": this.h.mulFireRate(n === 1 ? 1.35 : 1.1); break;
      }
    }
    const p = this.h.player.position, gy = this.h.ground(p.x, p.z), v = this.h.vfx;
    if (n === TRANS_LV) { // ★★ 초월 — 각성 연출을 넘어서는 강림 시퀀스
      if (id === "so_l_minigun" || id === "ch_l_haste") this.h.mulFireRate(1.2);
      this.transcendCinematic(p.x, p.y, p.z, gy);
      return;
    }
    if (n === EVO_LV) { // ★ 각성
      if (id === "me_overclock" || id === "so_l_minigun" || id === "ch_l_haste") this.h.mulFireRate(1.25);
      const ec = EVO_COLOR[this.ability] ?? 0xffffff;
      v.pillar(p.x, gy, p.z, 3, 52, ec, { hot: 0xffffff, life: 1.4, int: 3.4 });
      v.circle(p.x, gy, p.z, 9, ec, { hot: 0xffffff, life: 1.8, spin: -3.5, int: 2.8 });
      v.circle(p.x, gy, p.z, 5.5, this.P.c, { hot: ec, life: 1.8, spin: 5, int: 2.4 });
      for (let k = 0; k < 3; k++) this.after(k * 0.14, () => v.shockwave(p.x, gy, p.z, 12 + k * 8, k === 1 ? 0xffffff : ec, { hot: 0xffffff, life: 0.8, int: 2.8 }));
      v.motes(p.x, gy, p.z, 7, 60, ec, 9, 0.26); v.flash(p.x, p.y + 2, p.z, ec, 120, 32, 0.7);
      this.h.shake(0.7); this.h.sfx(523, 0.5, "triangle", 0.07); this.h.sfx(784, 0.6, "sine", 0.06); this.h.sfx(1046, 0.7, "sine", 0.05);
      return;
    }
    // 획득 연출
    v.circle(p.x, gy, p.z, 3.2, this.P.c, { hot: this.P.hot, life: 0.9, spin: 2.4 });
    v.motes(p.x, gy, p.z, 2.2, 18, this.P.hot, 5);
    if (def.rarity === "legendary") { // 전설: 금빛 기둥 + 이중 마법진 + 충격파
      v.pillar(p.x, gy, p.z, 2.4, 44, GOLD, { hot: 0xffffff, life: 1.1, int: 3 });
      v.circle(p.x, gy, p.z, 7.5, GOLD, { hot: 0xffffff, life: 1.6, spin: -3, int: 2.6 });
      v.circle(p.x, gy, p.z, 4.6, this.P.c, { hot: 0xffffff, life: 1.6, spin: 5, int: 2.2 });
      v.shockwave(p.x, gy, p.z, 22, GOLD, { hot: 0xffffff, life: 0.8, int: 2.6 });
      v.motes(p.x, gy, p.z, 6, 46, GOLD, 8, 0.24); v.flash(p.x, p.y + 2, p.z, GOLD, 90, 28, 0.6);
      this.h.shake(0.5); this.h.sfx(660, 0.4, "triangle", 0.07); this.h.sfx(990, 0.5, "sine", 0.05); this.h.sfx(110, 0.5, "sawtooth", 0.05);
    }
  }

  // ----- 초월(전설 Lv10) 연출 -----
  /** Lv10 도달 순간: 하늘이 열리며 초월색 기둥 3개가 내리꽂히고, 3중 문장·5연 충격파·빛의 비 */
  private transcendCinematic(x: number, y: number, z: number, gy: number) {
    const v = this.h.vfx, tc = TRANS_COLOR[this.ability] ?? 0xffffff, ec = EVO_COLOR[this.ability] ?? GOLD;
    v.flash(x, y + 3, z, tc, 110, 40, 0.8);
    v.circle(x, gy, z, 13, tc, { hot: 0xffffff, life: 2.6, spin: -2.2, int: 3 });
    v.circle(x, gy, z, 9, ec, { hot: 0xffffff, life: 2.6, spin: 3.4, int: 2.8 });
    v.circle(x, gy, z, 5, this.P.c, { hot: 0xffffff, life: 2.6, spin: -6, int: 2.6 });
    for (let k = 0; k < 3; k++) { // 세 줄기 천광
      const a = (k / 3) * TAU, bx = x + Math.cos(a) * 6, bz = z + Math.sin(a) * 6;
      this.after(0.12 + k * 0.16, () => { v.pillar(bx, this.gy(bx, bz), bz, 1.3, 70, ec, { hot: tc, life: 1.3, int: 2.6 }); v.shockwave(bx, this.gy(bx, bz), bz, 6, tc, { hot: 0xffffff, life: 0.5, int: 2.6 }); this.h.sfx(660 + k * 220, 0.4, "sine", 0.05); });
    }
    this.after(0.62, () => {
      v.pillar(x, gy, z, 3, 90, this.P.c, { hot: tc, life: 1.5, int: 2.6 });
      for (let k = 0; k < 5; k++) this.after(k * 0.12, () => v.shockwave(x, gy, z, 10 + k * 9, k % 2 ? ec : tc, { hot: 0xffffff, life: 0.9, int: 2.4 }));
      v.motes(x, gy, z, 10, 110, tc, 14, 0.3); this.h.shake(1);
      this.area(x, z, 16, this.dm(260), 18); // 강림 충격: 주변 적 일소
      this.h.sfx(130, 0.9, "sawtooth", 0.08); this.h.sfx(1046, 0.9, "sine", 0.06); this.h.sfx(1568, 1.1, "sine", 0.05);
    });
    for (let i = 0; i < 40; i++) this.after(0.6 + Math.random() * 1.4, () => { // 빛의 비
      const a = Math.random() * TAU, d = Math.random() * 14, rx = x + Math.cos(a) * d, rz = z + Math.sin(a) * d;
      v.emit(rx, this.gy(rx, rz) + 22, rz, 0, -60, 0, { life: 0.36, size: 0.7, size1: 0.2, color: 0xffffff, color1: tc, hdr: 3, stretch: 2.2 });
    });
  }
  /** 초월 특성 시전 시: 발밑 초월 문장 + 백광 기둥 + 주변 초월 폭발(피해) */
  private transFlourish() {
    if (this.flourishCd > 0) return; this.flourishCd = 1.4;
    const v = this.h.vfx, p = this.h.player.position, gy = this.gy(p.x, p.z), tc = TRANS_COLOR[this.ability] ?? 0xffffff;
    v.circle(p.x, gy, p.z, 7.5, tc, { hot: 0xffffff, life: 0.9, spin: 6, int: 2.6 });
    v.pillar(p.x, gy, p.z, 1.4, 34, tc, { hot: 0xffffff, life: 0.6, int: 3 });
    v.shockwave(p.x, gy, p.z, 9, tc, { hot: 0xffffff, life: 0.55, int: 2.6 });
    v.motes(p.x, gy, p.z, 5, 26, tc, 8, 0.22);
    this.area(p.x, p.z, 8, this.dm(70), 10);
    this.h.sfx(880, 0.25, "sine", 0.04);
  }
  /** 매 프레임: 초월 문장 오라 + 상시형 초월의 5초 공명 폭발 */
  private updateTrans(dt: number) {
    if (this.flourishCd > 0) this.flourishCd -= dt;
    if (!this.anyTrans) return;
    const v = this.h.vfx, p = this.h.player.position, gy = this.gy(p.x, p.z), tc = TRANS_COLOR[this.ability] ?? 0xffffff;
    if ((this.auraT -= dt) <= 0) {
      this.auraT = 0.85;
      v.circle(p.x, gy, p.z, 3.4, tc, { hot: 0xffffff, life: 0.95, spin: 2.6, int: 1.5 });
      v.motes(p.x, gy, p.z, 2.2, 5, tc, 4, 0.14);
    }
    if (this.baseTrans && (this.pulseT -= dt) <= 0) { // 상시형 초월: 초월 공명
      this.pulseT = 5;
      this.setCtx(BASE_CTX);
      v.circle(p.x, gy, p.z, 10, tc, { hot: 0xffffff, life: 0.8, spin: -5, int: 2.6 });
      for (let k = 0; k < 3; k++) this.after(k * 0.1, () => v.shockwave(p.x, gy, p.z, 8 + k * 6, k === 1 ? 0xffffff : tc, { hot: 0xffffff, life: 0.6, int: 2.8 }));
      v.pillar(p.x, gy, p.z, 2.2, 40, tc, { hot: 0xffffff, life: 0.7, int: 3 }); v.flash(p.x, p.y + 2, p.z, tc, 80, 26, 0.4);
      this.area(p.x, p.z, 11, this.dm(120), 14);
      this.h.sfx(523, 0.3, "triangle", 0.05); this.h.sfx(1046, 0.4, "sine", 0.04);
      this.setCtx(null);
    }
  }

  // ----- 유틸 -----
  private after(t: number, fn: () => void) { this.tasks.push({ t, fn: this.withCtx(this.ctx, fn) }); }
  private tick(id: string, period: number, dt: number): boolean {
    const trait = TICK_TRAIT[id] ?? (TRAIT_BY_ID[id] ? id : id.endsWith("_base") ? BASE_CTX : null);
    period *= this.cdMul; // 영웅 룬: 재사용 대기시간 감소
    if (trait && trait !== BASE_CTX) period *= this.traitCdMul(trait); // 숙련/각성: 재사용 감소
    const t = (this.cd[id] ?? Math.min(period, 1.2 + Math.random())) - dt;
    if (t <= 0) {
      this.cd[id] = Math.max(0.15, period);
      this.setCtx(trait);
      // 각성: 주 스킬이 발동하면 0.45초 뒤 한 번 더 연속 발동 / 초월: 0.4·0.8초 뒤 두 번 더(연속 발동분은 다시 예약하지 않음)
      if (trait === id && period >= 0.9 && this.evolved(id)) { // 초고속 반복형(유성 연사 등)은 이미 연속이라 제외
        const left = this.echoArm.get(id) ?? 0;
        if (left > 0) { if (left > 1) this.echoArm.set(id, left - 1); else this.echoArm.delete(id); }
        else if (this.transcended(id)) {
          this.echoArm.set(id, 2); this.after(0.4, () => { this.cd[id] = 0; }); this.after(0.8, () => { this.cd[id] = 0; });
        } else { this.echoArm.set(id, 1); this.after(0.45, () => { this.cd[id] = 0; }); }
      }
      if (trait === id && period >= 0.9 && this.transcended(id)) this.pendFlourish = id; // 초월 강림 — 대상이 없어 retry 되면 취소
      return true;
    }
    this.cd[id] = t; this.setCtx(null); return false;
  }
  private retry(id: string) { this.cd[id] = 0.3; if (this.pendFlourish === id) this.pendFlourish = null; }
  private pendFlourish: string | null = null;
  private nearest(x: number, z: number, maxD: number, ex?: Set<number>): SkEnemy | null {
    let best: SkEnemy | null = null, bd = maxD * maxD;
    for (const e of this.h.enemies()) { if (ex?.has(e.id)) continue; const dx = e.obj.position.x - x, dz = e.obj.position.z - z; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  private near(maxD: number): SkEnemy | null { const p = this.h.player.position; return this.nearest(p.x, p.z, maxD); }
  private randoms(maxD: number, n: number): SkEnemy[] {
    const p = this.h.player.position; const pool = this.h.enemies().filter((e) => { const dx = e.obj.position.x - p.x, dz = e.obj.position.z - p.z; return dx * dx + dz * dz <= maxD * maxD; });
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    return pool.slice(0, n);
  }
  /** 적이 가장 밀집한 지점(샘플링) */
  private cluster(maxD: number): { x: number; z: number } | null {
    const c = this.randoms(maxD, 6); if (c.length === 0) return null;
    let best = c[0], bn = -1; const all = this.h.enemies();
    for (const e of c) { let n = 0; for (const o of all) { const dx = o.obj.position.x - e.obj.position.x, dz = o.obj.position.z - e.obj.position.z; if (dx * dx + dz * dz < 36) n++; } if (n > bn) { bn = n; best = e; } }
    return { x: best.obj.position.x, z: best.obj.position.z };
  }
  /** 원형 범위 피해. 맞은 수 반환 */
  private area(x: number, z: number, r: number, dmg: number, knock: number, fn?: (e: SkEnemy) => void, quiet = false): number {
    const arr = this.h.enemies(); let n = 0;
    for (let i = arr.length - 1; i >= 0; i--) {
      const e = arr[i]; if (!e) continue;
      const dx = e.obj.position.x - x, dz = e.obj.position.z - z; const rr = r + e.radius; const d2 = dx * dx + dz * dz;
      if (d2 > rr * rr) continue;
      const d = Math.sqrt(d2) || 1; fn?.(e);
      this.h.hit(e, dmg, (dx / d) * knock, (dz / d) * knock, quiet); n++;
    }
    return n;
  }
  /** 직선(캡슐) 범위 피해 */
  private line(x: number, z: number, dx: number, dz: number, len: number, w: number, dmg: number, knock: number, fn?: (e: SkEnemy) => void): number {
    const arr = this.h.enemies(); let n = 0;
    for (let i = arr.length - 1; i >= 0; i--) {
      const e = arr[i]; if (!e) continue;
      const ex = e.obj.position.x - x, ez = e.obj.position.z - z; const t = ex * dx + ez * dz;
      if (t < -e.radius || t > len + e.radius) continue;
      const px = ex - dx * t, pz = ez - dz * t;
      if (px * px + pz * pz > (w * 0.5 + e.radius) ** 2) continue;
      fn?.(e); this.h.hit(e, dmg, dx * knock, dz * knock); n++;
    }
    return n;
  }
  private dm(v: number) { return v * this.h.dmgMult() * this.skillMul * this.ctxMul(); }
  private gy(x: number, z: number) { return this.h.ground(x, z); }
  private aim(maxD: number): { dx: number; dz: number; e: SkEnemy | null } {
    const p = this.h.player.position; const e = this.near(maxD);
    if (e) { const dx = e.obj.position.x - p.x, dz = e.obj.position.z - p.z; const d = Math.hypot(dx, dz) || 1; return { dx: dx / d, dz: dz / d, e }; }
    const a = this.h.angle(); return { dx: Math.sin(a), dz: Math.cos(a), e: null };
  }

  private shoot(kind: ShotKind, x: number, z: number, dx: number, dz: number, o: Partial<Shot> & { speed: number; life: number; dmg: number }): Shot {
    const s: Shot = { kind, x, z, h: 1.1, vx: dx * o.speed, vz: dz * o.speed, age: 0, r: 0.6, pierce: 0, knock: 6, home: 0, hit: new Set(), color: this.P.c, hot: this.P.hot, size: 0.4, acc: 0, ctx: this.ctx, ...o };
    const v = this.h.vfx;
    if (kind === "lance") {
      const { mesh, entry } = v.fresMesh(v.geo.crystal, s.color, s.hot, 0.8, 1.9); mesh.scale.set(0.2 * s.size * 2.5, 0.2 * s.size * 2.5, 1.5 * s.size * 2.5);
      s.obj = mesh; s.fx = v.add(mesh, 99, undefined, [entry]);
    } else if (kind === "wave") {
      s.fx = v.slash(x, this.gy(x, z) + s.h, z, Math.atan2(dx, dz), { radius: s.r * 1.15, arc: 1.9, width: 0.5, color: s.color, hot: s.hot, life: s.life + 0.1, still: true, sparks: 6, grow: 0.5, int: 1.7, body: 0.3 });
      s.obj = s.fx.obj;
    } else if (kind === "drone") { // 기계공학자 기본 공격: 소형 돌격 드론
      const dr = makeDrone(s.color, 0.62, true); dr.grp.position.set(x, this.gy(x, z) + s.h, z); dr.grp.rotation.y = Math.atan2(dx, dz);
      s.dr = dr; s.obj = dr.grp; s.fx = v.add(dr.grp, 99);
    }
    this.shots.push(s); return s;
  }
  private fall(tx: number, tz: number, dur: number, off: [number, number, number], size: number, col: [number, number, number], onLand: () => void, arc = 0, smoke = true, from?: [number, number, number]) {
    const ty = this.gy(tx, tz);
    const s = from ?? [tx + off[0], ty + off[1], tz + off[2]];
    this.falls.push({ t: 0, dur, sx: s[0], sy: s[1], sz: s[2], tx, ty, tz, arc, size, color: col[0], hot: col[1], deep: col[2], smoke, onLand, ctx: this.ctx });
  }

  // =========================================================================
  update(dt: number) {
    const h = this.h, v = h.vfx, P = this.P, p = h.player.position;
    const px = p.x, pz = p.z, py = p.y, gyp = this.gy(px, pz);

    for (let i = this.tasks.length - 1; i >= 0; i--) { const t = this.tasks[i]; t.t -= dt; if (t.t <= 0) { this.tasks.splice(i, 1); t.fn(); } }
    this.chain = 0;

    this.setCtx(null);
    switch (this.ability) {
      case "knight": this.upKnight(dt, px, py, pz, gyp); break;
      case "skiskel": this.upSoldier(dt, px, py, pz); break;
      case "archer": this.upArcher(dt, px, py, pz); break;
      case "frost": this.upFrost(dt, px, py, pz, gyp); break;
      case "pyro": this.upPyro(dt, px, py, pz, gyp); break;
      case "mechanic": this.upMechanic(dt, px, py, pz, gyp); break;
      case "chrono": this.upChrono(dt, px, py, pz, gyp); break;
      case "onepunch": this.upOnepunch(dt, px, py, pz, gyp); break;
      case "bloodmage": this.upBlood(dt, px, py, pz, gyp); break;
      case "rift": this.upRift(dt, px, py, pz); break;
    }
    this.upLegendsX(dt, px, py, pz, gyp);
    this.setCtx(null);
    if (this.pendFlourish) { const f = this.pendFlourish; this.pendFlourish = null; this.setCtx(f); this.transFlourish(); this.setCtx(null); }
    this.updateTrans(dt);

    // 화상 지속 피해
    this.burnT -= dt;
    if (this.burnT <= 0) {
      this.burnT = 0.25; const arr = h.enemies(); let shown = 0;
      for (let i = arr.length - 1; i >= 0; i--) {
        const e = arr[i]; if (!e || !e.burn || e.burn <= 0) continue;
        e.burn -= 0.25;
        if (shown++ < 24) { const q = e.obj.position; v.flame(q.x + rnd(-0.4, 0.4), q.y + rnd(0.6, 1.6), q.z + rnd(-0.4, 0.4), 0, rnd(1.5, 3), 0, 0.9, 0xffd060, 0xff4a10, 0.45); }
        h.hit(e, (e.burnDps ?? 0) * 0.25, 0, 0, true);
      }
    }
    this.updateShots(dt); this.updateZones(dt); this.updateFalls(dt);
    if (this.touch.size > 200) this.touch.clear();
    void P;
  }

  private updateShots(dt: number) {
    const v = this.h.vfx;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]; s.age += dt; s.life -= dt; s.acc += dt;
      this.setCtx(s.ctx ?? null);
      if (s.home > 0) {
        const t = this.nearest(s.x, s.z, 36, s.hit);
        if (t) { const dx = t.obj.position.x - s.x, dz = t.obj.position.z - s.z; const d = Math.hypot(dx, dz) || 1; const k = Math.min(1, s.home * dt); s.vx += (dx / d * s.speed - s.vx) * k; s.vz += (dz / d * s.speed - s.vz) * k; }
      }
      s.x += s.vx * dt; s.z += s.vz * dt;
      const y = this.gy(s.x, s.z) + s.h; const sp = Math.hypot(s.vx, s.vz) || 1; const dx = s.vx / sp, dz = s.vz / sp;
      if (s.obj) { s.obj.position.set(s.x, y, s.z); s.obj.rotation.y = Math.atan2(dx, dz); }
      this.drawShot(s, y, dx, dz, dt);
      let dead = s.life <= 0;
      if (!dead) {
        const arr = this.h.enemies();
        for (let j = arr.length - 1; j >= 0; j--) {
          const e = arr[j]; if (!e || s.hit.has(e.id)) continue;
          const ex = e.obj.position.x - s.x, ez = e.obj.position.z - s.z;
          if (ex * ex + ez * ez > (e.radius + s.r) ** 2) continue;
          s.hit.add(e.id);
          if (s.dmg > 0) this.h.hit(e, s.dmg, dx * s.knock, dz * s.knock);
          s.onHit?.(e, s);
          if (s.pierce <= 0) { dead = true; break; } s.pierce--;
        }
      }
      if (dead) { s.onEnd?.(s); if (s.fx) v.kill(s.fx); this.shots.splice(i, 1); }
    }
    this.setCtx(null);
  }
  private drawShot(s: Shot, y: number, dx: number, dz: number, dt: number) {
    const v = this.h.vfx;
    switch (s.kind) {
      case "orb":
        v.glow(s.x, y, s.z, s.size * 3.2, s.color, 1.6); v.glow(s.x, y, s.z, s.size * 1.4, s.hot, 2.6);
        v.streak(s.x, y, s.z, dx, 0, dz, 1.7, s.size * 0.8, s.color, 0.2, s.hot);
        break;
      case "drone": {
        const dr = s.dr; if (!dr) break;
        const g = dr.grp, yaw = g.rotation.y, prev = (g.userData.py as number | undefined) ?? yaw;
        let dy = yaw - prev; if (dy > Math.PI) dy -= TAU; else if (dy < -Math.PI) dy += TAU;
        g.userData.py = yaw;
        const bank = Math.max(-0.7, Math.min(0.7, -dy / Math.max(dt, 1e-3) * 0.09));
        g.rotation.z += (bank - g.rotation.z) * Math.min(1, dt * 10); g.rotation.x = 0.32; // 전진 기울기 + 선회 뱅킹
        const sp = Math.min(1, s.age * 5); g.scale.setScalar(sp); // 발진 시 전개
        dr.body.position.y = Math.sin(s.age * 18 + s.x) * 0.04;
        for (const r of dr.rotors) r.rotation.y += dt * 46;
        // 추진 화염 + 비행운
        const bx = s.x - dx * 0.42, bz = s.z - dz * 0.42;
        v.glow(bx, y - 0.05, bz, 0.9, s.color, 2.2); v.glow(s.x + dx * 0.4, y - 0.04, s.z + dz * 0.4, 0.35, 0xffffff, 2.6);
        v.streak(bx, y - 0.05, bz, -dx, 0, -dz, 1.6, 0.16, s.color, 0.14, s.hot);
        if (s.acc > 0.03) { s.acc = 0; v.emit(bx, y - 0.05, bz, -dx * 2 + rnd(-0.5, 0.5), rnd(-0.4, 0.4), -dz * 2 + rnd(-0.5, 0.5), { tex: TEX_GLOW, life: 0.3, size: 0.18, size1: 0.02, color: 0xffffff, color1: s.color, hdr: 2.4 }); }
        break; }
      case "arrow":
        v.streak(s.x, y, s.z, dx, 0, dz, 2.4, 0.14, s.color, 0.16, s.hot); v.glow(s.x, y, s.z, 0.7, s.hot, 2);
        break;
      case "lance":
        v.streak(s.x, y, s.z, dx, 0, dz, 2.6, s.size * 0.9, s.color, 0.24, s.hot); v.glow(s.x + dx, y, s.z + dz, s.size * 2.4, s.hot, 2);
        if (Math.random() < 0.6) v.emit(s.x, y, s.z, rnd(-1, 1), rnd(-0.5, 1.5), rnd(-1, 1), { tex: TEX_GLOW, life: 0.5, size: 0.2, size1: 0.02, color: s.hot, color1: s.color, hdr: 2, grav: 3 });
        break;
      case "wave":
        if (Math.random() < 0.7) { const o = rnd(-s.r, s.r); v.emit(s.x - dz * o, y + rnd(-0.4, 0.4), s.z + dx * o, -dx * 4, rnd(0, 2), -dz * 4, { life: 0.3, size: 0.09, size1: 0.02, color: s.hot, color1: s.color, hdr: 2.6, stretch: 0.5 }); }
        break;
      case "rocket":
        v.glow(s.x, y, s.z, 1.5, 0xffd9a0, 2.6); v.streak(s.x, y, s.z, dx, 0, dz, 1.4, 0.3, 0xdfe6ee, 0.08, 0xffffff);
        v.flame(s.x - dx * 0.6, y, s.z - dz * 0.6, -dx * 5 + rnd(-1, 1), rnd(-0.5, 1), -dz * 5 + rnd(-1, 1), 0.7, 0xffe9a0, 0xff5a1a, 0.3);
        if (s.acc > 0.05) { s.acc = 0; v.smoke(s.x - dx, y, s.z - dz, 1, 0.7, 0x3a3632, 0.8, 0.1); }
        break;
      case "bat": {
        const f = Math.sin(s.age * 26) * 0.7;
        v.glow(s.x, y + f * 0.2, s.z, 0.9, s.color, 1.6);
        v.streak(s.x - dz * 0.35, y + f * 0.35, s.z + dx * 0.35, -dz, f, dx, 0.8, 0.22, s.color, 0.1, 0x3a0612);
        v.streak(s.x + dz * 0.35, y + f * 0.35, s.z - dx * 0.35, dz, f, -dx, 0.8, 0.22, s.color, 0.1, 0x3a0612);
        v.streak(s.x, y, s.z, dx, 0, dz, 1.2, 0.16, s.color, 0.18);
        break; }
      case "gale":
        v.streak(s.x, y, s.z, dx, 0, dz, 4.5, 0.5, s.color, 0.26, s.hot); v.glow(s.x + dx, y, s.z + dz, 2.2, s.hot, 2.2);
        if (s.acc > 0.045) { s.acc = 0; v.emit(s.x, y, s.z, -dx * 3, 0, -dz * 3, { tex: TEX_RING, life: 0.3, size: 0.8, size1: 3.4, color: s.color, hdr: 1.5, alpha: 0.7 }); }
        for (let k = 0; k < 2; k++) { const a = s.age * 22 + k * Math.PI; v.emit(s.x - dz * Math.cos(a) * 1.1, y + Math.sin(a) * 1.1, s.z + dx * Math.cos(a) * 1.1, -dx * 6, 0, -dz * 6, { life: 0.28, size: 0.16, size1: 0.03, color: s.hot, color1: s.color, hdr: 2.2, stretch: 0.3 }); }
        break;
      case "phoenix": {
        const flap = Math.sin(s.age * 13);
        v.glow(s.x + dx * 1.4, y, s.z + dz * 1.4, 3, 0xffe9a0, 1.8); v.glow(s.x, y, s.z, 5, s.color, 0.7);
        for (let k = 0; k < 3; k++) v.flame(s.x - dx * rnd(0, 2.2) + rnd(-0.5, 0.5), y + rnd(-0.4, 0.6), s.z - dz * rnd(0, 2.2) + rnd(-0.5, 0.5), -dx * 6, rnd(0, 2), -dz * 6, 1.7, 0xffd060, 0xff4a10, 0.42);
        for (const sd of [-1, 1]) for (let w = 1; w <= 3; w++) {
          const o = w * 1.05 * sd; v.flame(s.x - dz * o - dx * w * 0.5, y + 0.3 + flap * w * 0.45, s.z + dx * o - dz * w * 0.5, -dx * 4, rnd(0, 1.5), -dz * 4, 1.25 - w * 0.2, 0xffc040, 0xff4a10, 0.3);
        }
        v.streak(s.x, y, s.z, dx, 0, dz, 5, 0.7, 0xff7a22, 0.3, 0xffffff);
        if (s.acc > 0.14) { s.acc = 0; this.h.patch(s.x, s.z, 2.2, 1.6, this.dm(8), 0, 0xff6a2a); }
        void dt; break; }
    }
  }
  private updateZones(dt: number) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const zn = this.zones[i]; zn.life -= dt; zn.t -= dt;
      this.setCtx(zn.ctx ?? null);
      zn.upd?.(zn, dt);
      if (zn.t <= 0) { zn.t = zn.every; zn.tick?.(zn); }
      if (zn.life <= 0) { zn.end?.(zn); this.zones.splice(i, 1); }
    }
    this.setCtx(null);
  }
  private zone(x: number, z: number, r: number, life: number, every: number, o: Pick<Zone, "tick" | "upd" | "end" | "data">) { const zn: Zone = { x, z, r, life, max: life, every, t: every, ctx: this.ctx, ...o }; this.zones.push(zn); return zn; }
  private updateFalls(dt: number) {
    const v = this.h.vfx;
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const f = this.falls[i]; f.t += dt; const k = Math.min(1, f.t / f.dur);
      this.setCtx(f.ctx ?? null);
      const kk = f.arc > 0 ? k : k * k; // 낙하는 가속, 투척은 등속 + 포물선
      const x = f.sx + (f.tx - f.sx) * kk, z = f.sz + (f.tz - f.sz) * kk, y = f.sy + (f.ty - f.sy) * kk + Math.sin(Math.PI * k) * f.arc;
      const ddx = f.tx - f.sx, ddy = f.ty - f.sy, ddz = f.tz - f.sz; const dl = Math.hypot(ddx, ddy, ddz) || 1;
      v.glow(x, y, z, f.size * 2.3, f.color, 1.3); v.glow(x, y, z, f.size * 1.1, f.hot, 2.2);
      v.streak(x, y, z, ddx / dl, ddy / dl, ddz / dl, f.size * 5, f.size * 0.9, f.color, 0.22, f.hot);
      for (let n = 0; n < 2; n++) v.flame(x + rnd(-0.3, 0.3) * f.size, y + rnd(-0.3, 0.3) * f.size, z + rnd(-0.3, 0.3) * f.size, rnd(-1, 1), rnd(0, 2), rnd(-1, 1), f.size * 1.3, f.hot, f.deep, 0.4);
      if (f.smoke && Math.random() < 0.4) v.smoke(x, y, z, 1, f.size * 0.9, 0x2a2420, 1, 0.2);
      if (k >= 1) { this.falls.splice(i, 1); f.onLand(); }
    }
    this.setCtx(null);
  }

  // ----- 공용 폭발 -----
  private boom(x: number, z: number, r: number, dmg: number, col: [number, number, number], o: { knock?: number; fn?: (e: SkEnemy) => void; smoke?: boolean; decal?: boolean; shake?: number } = {}) {
    const y = this.gy(x, z);
    this.h.vfx.explosion(x, y, z, r, col[0], col[1], { deep: col[2], smoke: o.smoke, decal: o.decal });
    this.area(x, z, r, dmg, o.knock ?? 12, o.fn);
    this.h.shake(o.shake ?? Math.min(0.5, 0.08 + r * 0.035));
    this.h.sfx(70 + Math.random() * 30, 0.22, "sawtooth", 0.05);
  }
  private pal3(): [number, number, number] { return [this.P.c, this.P.hot, this.P.deep]; }

  // ----- 전설 스킬 공용 연출 -----
  /** 초대형 직선 광선: 3겹 리본 + 궤적을 따라 터지는 충격파/빛기둥 + 직선 피해 */
  private megaBeam(dx: number, dz: number, len: number, w: number, dmg: number, col: Col3, o: { knock?: number; fn?: (e: SkEnemy) => void; pillars?: boolean } = {}) {
    const v = this.h.vfx, q = this.h.player.position; const qx = q.x, qz = q.z, y0 = q.y + 1.3;
    const ex = qx + dx * len, ez = qz + dz * len;
    const a = new THREE.Vector3(qx + dx * 1.2, y0, qz + dz * 1.2), b = new THREE.Vector3(ex, this.gy(ex, ez) + 1.3, ez);
    v.ribbon([a, b], w * 1.3, col[0], { hot: 0xffffff, life: 0.5, int: 3, rep: 5, taper: false });
    v.ribbon([a, b], w * 0.4, 0xffffff, { life: 0.34, int: 4, rep: 3 });
    v.ribbon([a.clone().setY(y0 + 0.9), b.clone().setY(b.y + 2.6)], w * 0.55, col[2], { hot: col[0], life: 0.55, int: 2, rep: 6 });
    const steps = Math.ceil(len / 5);
    for (let i = 0; i < steps; i++) this.after(i * 0.03, () => {
      const x = qx + dx * (3 + i * 5), z = qz + dz * (3 + i * 5), g = this.gy(x, z);
      v.shockwave(x, g, z, w * 0.7 + i * 0.3, col[0], { life: 0.45, int: 2.4 }); v.burst(x, g + 0.6, z, col[0], 8, 10, col[1]);
      v.decal(x, g, z, w * 0.45, col[2], 0xffffff, 2); v.smoke(x, g, z, 2, 1.6, 0x8a7a66, 3, 1.5);
      if (o.pillars) v.pillar(x, g, z, w * 0.22, 15, col[0], { hot: 0xffffff, life: 0.5, int: 2.6 });
    });
    v.flash(qx + dx * 3, y0 + 1, qz + dz * 3, 0xffffff, 120, 30, 0.5);
    this.line(qx, qz, dx, dz, len, w, dmg, o.knock ?? 26, o.fn);
    this.h.shake(1); this.h.sfx(60, 0.6, "sawtooth", 0.09); this.h.sfx(900, 0.2, "square", 0.05);
  }
  /** 특이점: 범위 내 적을 끌어당기며 지속 피해 → 종료 시 내파 */
  private singularity(x: number, z: number, r: number, life: number, pull: number, tickDmg: number, endR: number, endDmg: number, core: number) {
    const v = this.h.vfx, P = this.P, y = this.gy(x, z), cy = y + 1.2 + core;
    const m = v.fresMesh(v.geo.sphere, 0x08010f, P.c, 1, 2.4); m.mesh.position.set(x, cy, z);
    v.add(m.mesh, life, (k) => { m.mesh.scale.setScalar((core + Math.sin(v.time * 14) * core * 0.1) * Math.min(1, k * 8) * (k > 0.92 ? (1 - k) / 0.08 : 1)); }, [m.entry]);
    v.circle(x, y, z, r * 0.62, P.c, { hot: P.hot, life: life + 0.1, spin: 4.5, int: 1.8 });
    this.zone(x, z, r, life, 0.4, {
      upd: (zn, ddt) => {
        const cnt = Math.round(4 + r * 0.25);
        for (let i = 0; i < cnt; i++) { const a = rnd(0, TAU), q = rnd(0.35, 1) * zn.r; v.emit(zn.x + Math.cos(a) * q, cy + rnd(-1.5, 2.5), zn.z + Math.sin(a) * q, -Math.cos(a) * q * 2 - Math.sin(a) * 6, 0, -Math.sin(a) * q * 2 + Math.cos(a) * 6, { life: 0.45, size: 0.15, size1: 0.03, color: P.hot, color1: P.c, hdr: 2.4, stretch: 0.2 }); }
        v.glow(zn.x, cy, zn.z, core * 4.6, P.c, 1.5); v.emit(zn.x, cy, zn.z, 0, 0, 0, { tex: TEX_RING, life: 0.08, size: core * 2.8, color: P.hot, hdr: 2, rot: v.time * 5 });
        for (const e of this.h.enemies()) { if (e.isBoss) continue; const dx = zn.x - e.obj.position.x, dz = zn.z - e.obj.position.z, l = Math.hypot(dx, dz); if (l > zn.r || l < 0.8) continue; const st = Math.min(l - 0.6, pull * ddt); e.obj.position.x += dx / l * st; e.obj.position.z += dz / l * st; }
      },
      tick: (zn) => this.area(zn.x, zn.z, zn.r * 0.6, tickDmg, 0, undefined, true),
      end: (zn) => { this.boom(zn.x, zn.z, endR, endDmg, [P.c, 0xffffff, P.deep], { smoke: false, shake: Math.min(1, 0.3 + endR * 0.04) }); v.shockwave(zn.x, y, zn.z, endR * 1.7, 0xffffff, { life: 0.6 }); },
    });
  }

  // ========================= 수습 기사 =========================
  private upKnight(dt: number, px: number, py: number, pz: number, gy: number) {
    const v = this.h.vfx, P = this.P;
    const G = this.L("kn_guard");
    if (this.tick("kn_base", 3 - 0.25 * G, dt)) {
      const r = 6 + 0.6 * G;
      v.shockwave(px, gy, pz, r, P.c, { hot: P.hot, life: 0.55, int: 2.4 }); v.circle(px, gy, pz, r * 0.72, 0xffd98a, { life: 0.7, spin: 2 });
      v.burst(px, gy + 0.5, pz, P.c, 14, 8, P.hot); v.flash(px, py + 1, pz, P.c, 26, 12);
      this.area(px, pz, r, this.dm(16 * (1 + 0.4 * G)), 12); this.h.shake(0.12); this.h.sfx(220, 0.12, "square", 0.04);
    }
    let n = this.L("kn_whirl");
    if (n && this.tick("kn_whirl", 4.2 - 0.3 * n, dt)) {
      const r = 5 + 0.4 * n, d = this.dm(26 + 10 * n) * 0.5; const a = this.h.angle();
      const cut = (flip: boolean, tilt: number) => { const q = this.h.player.position; v.slash(q.x, q.y + 1.1, q.z, a, { radius: r, arc: 6.1, width: 0.34, color: P.c, hot: P.hot, life: 0.34, flip, tilt, sparks: 16, int: 2.8 }); this.area(q.x, q.z, r, d, 14); this.h.sfx(300, 0.08, "sawtooth", 0.04); };
      cut(false, 0.08); this.after(0.17, () => cut(true, -0.1)); this.h.shake(0.15);
    }
    n = this.L("kn_wave");
    if (n && this.tick("kn_wave", 3.4 - 0.3 * n, dt)) {
      const t = this.aim(30); if (!t.e) this.retry("kn_wave");
      else {
        const cnt = n >= 5 ? 3 : n >= 3 ? 2 : 1; const base = Math.atan2(t.dx, t.dz);
        for (let i = 0; i < cnt; i++) { const a = base + (i - (cnt - 1) / 2) * 0.3; this.shoot("wave", px, pz, Math.sin(a), Math.cos(a), { speed: 26, life: 0.95, r: 2.3, dmg: this.dm(22 + 9 * n), pierce: 999, knock: 9 }); }
        v.slash(px, py + 1.1, pz, base, { radius: 3, arc: 2.2, color: P.c, hot: P.hot, life: 0.22, tilt: 0.5 }); this.h.sfx(520, 0.1, "triangle", 0.05);
      }
    }
    n = this.L("kn_quake");
    if (n && this.tick("kn_quake", 6 - 0.5 * n, dt)) {
      const t = this.aim(26); if (!t.e) this.retry("kn_quake");
      else {
        const cnt = 5 + n, d = this.dm(30 + 12 * n);
        v.slash(px, py + 1, pz, Math.atan2(t.dx, t.dz), { radius: 3.4, arc: 1.6, color: 0xffd98a, hot: 0xffffff, life: 0.25, tilt: Math.PI / 2 });
        for (let i = 0; i < cnt; i++) this.after(0.08 + i * 0.065, () => {
          const x = px + t.dx * (2.6 + i * 2.5), z = pz + t.dz * (2.6 + i * 2.5), y = this.gy(x, z); const sc = 1 + i * 0.06;
          v.spike(x, y, z, 3.2 * sc, 0.8 * sc, 0x6e573c, 0xffc878, { life: 1.2 });
          for (let k = 0; k < 3; k++) v.spike(x + rnd(-1.2, 1.2), y, z + rnd(-1.2, 1.2), rnd(1.2, 2.2), rnd(0.35, 0.5), 0x5c4831, 0xffb866, { life: 1.0, tiltX: rnd(-0.6, 0.6), tiltZ: rnd(-0.6, 0.6) });
          v.decal(x, y, z, 2.6, 0xff8a2a, 0xffe2a8, 2.2); v.smoke(x, y, z, 2, 1.4, 0x6b5a48, 2.4, 0.8); v.burst(x, y + 0.3, z, 0xffc070, 8, 7);
          this.area(x, z, 2.8, d, 6, (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 0.6); }); this.h.shake(0.1);
        });
        this.h.sfx(90, 0.3, "sawtooth", 0.06);
      }
    }
    n = this.L("kn_judgment");
    if (n && this.tick("kn_judgment", 9 - 0.8 * n, dt)) {
      const c = this.cluster(34); if (!c) this.retry("kn_judgment");
      else {
        const r = 6 + 0.5 * n, y = this.gy(c.x, c.z), sc = r / 6;
        v.circle(c.x, y, c.z, r, 0xffd98a, { hot: 0xffffff, life: 1.25, spin: 1.6, int: 2.2 });
        const grp = new THREE.Group(); const mats: ReturnType<Vfx["fresMesh"]>["entry"][] = [];
        const part = (geo: THREE.BufferGeometry, sx: number, sy: number, sz: number, yy: number, col: number) => { const m = v.fresMesh(geo, col, 0xffffff, 0.8, 2.2); m.mesh.scale.set(sx, sy, sz); m.mesh.position.y = yy; grp.add(m.mesh); mats.push(m.entry); };
        part(v.geo.crystal, 0.75, 4.6, 0.2, 4.6, 0xffe2a0); part(v.geo.box, 3, 0.36, 0.5, 9.3, 0xffc45a); part(v.geo.box, 0.36, 2, 0.36, 10.4, 0x9fd0ff); part(v.geo.crystal, 0.5, 0.5, 0.5, 11.6, 0xffe2a0);
        grp.scale.setScalar(sc); grp.position.set(c.x, y + 46, c.z); grp.rotation.y = rnd(0, TAU);
        v.add(grp, 1.25, (k) => {
          const q = Math.min(1, Math.max(0, (k - 0.2) / 0.36)); grp.position.y = y + 46 * (1 - q * q) - 0.6 * q;
          const out = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1; for (const m of mats) m.mat.uniforms.uT.value = out;
          if (q < 1) v.streak(c.x, grp.position.y + 4, c.z, 0, -1, 0, 9, 1.2 * sc, 0xffe2a0, 0.2, 0xffffff);
        }, mats);
        this.after(1.25 * 0.56, () => {
          this.boom(c.x, c.z, r, this.dm(80 + 35 * n), [0xffd98a, 0xffffff, P.c], { fn: (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 1); }, shake: 0.7, knock: 16 });
          v.pillar(c.x, y, c.z, r * 0.42, 30, 0xffe9b0, { life: 0.9, int: 2.8 }); v.shockwave(c.x, y, c.z, r * 1.6, 0xffffff, { life: 0.7 });
        });
        this.h.sfx(880, 0.3, "triangle", 0.05);
      }
    }
    // ----- 전설 -----
    n = this.L("kn_l_aegis"); // 불멸의 성채: 무적 성채 → 종료 시 성광 대폭발
    if (n && this.tick("kn_l_aegis", 11 - n, dt)) {
      const dur = 2.5 + 0.5 * n, s = this.ls(n); this.h.invuln(dur);
      v.pillar(px, gy, pz, 2.6, 18, GOLD, { hot: 0xffffff, life: 0.7, int: 2.8 }); v.shockwave(px, gy, pz, 9, GOLD, { hot: 0xffffff, life: 0.5, int: 2.4 });
      this.h.sfx(520, 0.3, "triangle", 0.06); this.h.sfx(780, 0.4, "sine", 0.04);
      this.zone(px, pz, 5.5, dur, 0.3, {
        upd: (zn) => {
          const q = this.h.player.position; zn.x = q.x; zn.z = q.z;
          v.emit(q.x, this.gy(q.x, q.z) + 0.15, q.z, 0, 0, 0, { tex: TEX_RING, life: 0.08, size: 11, color: GOLD, hdr: 1.8, rot: v.time * 2 });
          v.glow(q.x, q.y + 1.3, q.z, 6.5, GOLD, 0.9);
          for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), b = rnd(0, 1.45); v.emit(q.x + Math.cos(a) * Math.cos(b) * 2.6, q.y + 0.2 + Math.sin(b) * 2.9, q.z + Math.sin(a) * Math.cos(b) * 2.6, 0, 1.2, 0, { tex: TEX_FLARE, life: 0.35, size: 0.36, size1: 0.04, color: 0xffffff, color1: GOLD, hdr: 2.6 }); }
        },
        tick: (zn) => this.area(zn.x, zn.z, zn.r, this.dm(45 * s), 10, undefined, true),
        end: (zn) => {
          const y = this.gy(zn.x, zn.z);
          this.boom(zn.x, zn.z, 13, this.dm(520 * s), [GOLD, 0xffffff, P.c], { shake: 0.85, knock: 24, fn: (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 1.5); } });
          v.pillar(zn.x, y, zn.z, 4.5, 36, GOLD, { hot: 0xffffff, life: 0.9, int: 3 }); v.shockwave(zn.x, y, zn.z, 24, 0xffffff, { life: 0.7, int: 2.2 });
        },
      });
    }
    n = this.L("kn_l_excalibur"); // 성검 엑스칼리버: 초거대 빛의 검기
    if (n && this.tick("kn_l_excalibur", 7.5 - n, dt)) {
      const t = this.aim(50); if (!t.e) this.retry("kn_l_excalibur");
      else {
        const s = this.ls(n);
        v.pillar(px, gy, pz, 1.7, 40, GOLD, { hot: 0xffffff, life: 0.6, int: 3.2 }); v.circle(px, gy, pz, 5.5, GOLD, { hot: 0xffffff, life: 0.6, spin: 7, int: 2.4 });
        v.motes(px, gy, pz, 4, 24, GOLD, 9, 0.2); this.h.anim("skill"); this.h.sfx(1200, 0.4, "sine", 0.05);
        this.after(0.45, () => {
          const q = this.h.player.position; const a2 = this.aim(50);
          v.slash(q.x, q.y + 1.2, q.z, Math.atan2(a2.dx, a2.dz), { radius: 6, arc: 2.4, color: GOLD, hot: 0xffffff, life: 0.3, tilt: Math.PI / 2, int: 3.2 });
          this.megaBeam(a2.dx, a2.dz, 50, 9, this.dm(720 * s), [GOLD, 0xffffff, P.c], { pillars: true, fn: (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 1.2); } });
        });
      }
    }
    n = this.L("kn_l_crusade"); // 천상의 심판단: 성검이 끊임없이 낙하
    if (n && this.tick("kn_l_crusade", 0.62 - 0.1 * n, dt)) {
      const t = this.randoms(34, 1)[0];
      if (t) {
        const tx = t.obj.position.x + rnd(-1, 1), tz = t.obj.position.z + rnd(-1, 1), s = this.ls(n);
        v.circle(tx, this.gy(tx, tz), tz, 3.6, GOLD, { hot: 0xffffff, life: 0.42, spin: 6, int: 1.8 });
        this.fall(tx, tz, 0.34, [rnd(-4, 4), 42, rnd(-4, 4)], 0.75, [GOLD, 0xffffff, P.c], () => {
          const y = this.gy(tx, tz);
          this.boom(tx, tz, 4.4, this.dm(135 * s), [GOLD, 0xffffff, P.c], { shake: 0.1, smoke: false });
          v.pillar(tx, y, tz, 0.9, 20, GOLD, { hot: 0xffffff, life: 0.45, int: 3 }); v.spike(tx, y, tz, 4.2, 0.5, 0xfff0c0, 0xffffff, { life: 0.7 });
        }, 0, false);
      }
    }
  }

  // ========================= 군인 =========================
  private upSoldier(dt: number, px: number, py: number, pz: number) {
    const v = this.h.vfx; const col: [number, number, number] = [0xff9a2a, 0xfff0b8, 0xd43a0a];
    if (this.tick("so_base", 3.5, dt)) {
      const t = this.randoms(42, 1)[0] ?? this.near(64);
      if (!t) this.retry("so_base");
      else {
        const tx = t.obj.position.x, tz = t.obj.position.z; const N = this.L("so_napalm"), C = this.L("so_cluster");
        v.circle(tx, this.gy(tx, tz), tz, 5.5, 0xff5a2a, { life: 0.6, spin: 3, int: 1.3 });
        this.fall(tx, tz, 0.5, [0, 0, 0], 0.35, [0xffcf4d, 0xffffff, 0xff7a2a], () => {
          this.boom(tx, tz, 5.5, this.dm(42), col);
          this.h.patch(tx, tz, 3.2 + 0.5 * N, 1.6 + 0.6 * N, this.dm(14 * (1 + 0.3 * N)), 0, 0xff8a2a);
          for (let i = 0; i < (C ? C + 1 : 0); i++) {
            const a = (i / (C + 1)) * TAU + rnd(0, 0.6), d = rnd(3.4, 5.2); const bx = tx + Math.cos(a) * d, bz = tz + Math.sin(a) * d;
            this.fall(bx, bz, 0.3 + i * 0.05, [0, 0, 0], 0.22, [0xffcf4d, 0xffffff, 0xff7a2a], () => this.boom(bx, bz, 3, this.dm(18 + 6 * C), col, { shake: 0.08 }), 2.2, false, [tx, this.gy(tx, tz) + 0.6, tz]);
          }
        }, 5, false, [px, py + 1.4, pz]);
        this.h.sfx(420, 0.08, "square", 0.04);
      }
    }
    let n = this.L("so_rocket");
    if (n && this.tick("so_rocket", 4.2 - 0.35 * n, dt)) {
      if (!this.near(44)) this.retry("so_rocket");
      else {
        const a0 = this.h.angle();
        for (let i = 0; i < (n >= 4 ? 2 : 1); i++) {
          const a = a0 + (i ? -1 : 1) * 0.9; const L = n;
          this.shoot("rocket", px, pz, Math.sin(a), Math.cos(a), { speed: 21, life: 3, r: 0.8, dmg: 0, home: 4.5, h: 1.5, onHit: (_e, s) => this.boom(s.x, s.z, 4, this.dm(50 + 20 * L), col), onEnd: (s) => { if (s.life <= 0) this.boom(s.x, s.z, 4, this.dm(50 + 20 * L), col); } });
          v.muzzle(px + Math.sin(a), py + 1.5, pz + Math.cos(a), Math.sin(a), Math.cos(a), 0xff9a2a, 1.6); v.smoke(px - Math.sin(a), py + 1.4, pz - Math.cos(a), 3, 0.9, 0x55504a, 1, 0.3);
        }
        this.h.sfx(160, 0.25, "sawtooth", 0.05);
      }
    }
    n = this.L("so_airstrike");
    if (n && this.tick("so_airstrike", 10 - 0.8 * n, dt)) {
      const c = this.cluster(40); if (!c) this.retry("so_airstrike");
      else {
        const cnt = 4 + n, a = rnd(0, TAU), ax = Math.cos(a), az = Math.sin(a), d = this.dm(55 + 18 * n);
        for (let i = 0; i < cnt; i++) {
          const o = (i - (cnt - 1) / 2) * 4.2; const x = c.x + ax * o + rnd(-1, 1), z = c.z + az * o + rnd(-1, 1);
          v.circle(x, this.gy(x, z), z, 4.2, 0xff3a1a, { life: 0.55 + i * 0.11, spin: 4, int: 1.4 });
          this.after(0.1 + i * 0.11, () => this.fall(x, z, 0.42, [-ax * 14, 42, -az * 14], 0.55, [0xffb23a, 0xffffff, 0xff4a0a], () => this.boom(x, z, 4.5, d, col, { shake: 0.28 })));
        }
        this.h.sfx(60, 0.6, "sawtooth", 0.05); this.h.sfx(1200, 0.5, "sine", 0.02);
      }
    }
    // ----- 전설 -----
    n = this.L("so_l_nuke"); // 전술 핵 타격
    if (n && this.tick("so_l_nuke", 15 - 1.5 * n, dt)) {
      const c = this.cluster(46); if (!c) this.retry("so_l_nuke");
      else {
        const s = this.ls(n), y = this.gy(c.x, c.z), R = 16;
        v.circle(c.x, y, c.z, R, 0xff2a1a, { hot: 0xffe0a0, life: 1.7, spin: 2.5, int: 2 }); v.circle(c.x, y, c.z, R * 0.45, 0xffd24a, { life: 1.7, spin: -5, int: 1.8 });
        this.h.sfx(880, 0.5, "square", 0.04); this.after(0.5, () => this.h.sfx(880, 0.5, "square", 0.04));
        this.after(0.4, () => this.fall(c.x, c.z, 1.25, [-22, 64, -12], 1.7, [0xffe9a0, 0xffffff, 0xff4a0a], () => {
          this.boom(c.x, c.z, R, this.dm(1600 * s), [0xffb23a, 0xffffff, 0xd43a0a], { shake: 1.1, knock: 30, fn: (e) => { e.burn = 5; e.burnDps = this.dm(40 * s); } });
          v.flash(c.x, y + 6, c.z, 0xffffff, 200, 60, 0.9);
          v.pillar(c.x, y, c.z, 5.5, 34, 0xff8a2a, { hot: 0xffffff, life: 1.5, int: 3 }); v.pillar(c.x, y, c.z, 2.6, 44, 0xffe9a0, { hot: 0xffffff, life: 1.1, int: 3.4 });
          for (let k = 0; k < 4; k++) this.after(k * 0.14, () => { v.fireball(c.x, y + 5 + k * 6, c.z, 6 + k * 2.4, 0xff7a22, 0xffe9a0, 0.9, 0.4); v.shockwave(c.x, y, c.z, R * (1.1 + k * 0.5), k % 2 ? 0xffffff : 0xffb23a, { life: 0.9, int: 2.2 }); });
          for (let k = 0; k < 14; k++) { const a = rnd(0, TAU), d = rnd(2, R * 0.9); v.smoke(c.x + Math.cos(a) * d, y, c.z + Math.sin(a) * d, 2, 2.6, 0x2a2420, 4, 1.5); }
          this.h.patch(c.x, c.z, R * 0.62, 6, this.dm(32 * s), 0, 0xff6a2a);
          this.h.sfx(40, 1.4, "sawtooth", 0.1); this.h.sfx(70, 0.9, "square", 0.06);
        }, 0, true));
      }
    }
    n = this.L("so_l_gunship"); // 건쉽 화력 지원: 선회하며 기관포 + 105mm
    if (n && this.ship) {
      const sh = this.ship, P = sh.parts, s = this.ls(n), tt = v.time; sh.ang += dt * 0.5;
      // 선회 비행: 반경·고도가 천천히 출렁이고, 선회 중심 쪽으로 깊게 뱅크(좌측 사격면이 지면을 향함)
      const R = 18 + Math.sin(tt * 0.37) * 1.6, sx = px + Math.cos(sh.ang) * R, sz = pz + Math.sin(sh.ang) * R, sy = py + 15 + Math.sin(tt * 0.6) * 0.8;
      sh.grp.position.set(sx, sy, sz); sh.grp.rotation.y = -sh.ang;
      P.body.rotation.z = 0.5 + Math.sin(tt * 0.9) * 0.05; P.body.rotation.x = Math.sin(tt * 0.6 + 1.2) * 0.04;
      animateGunship(P, tt, dt);
      sh.grp.updateMatrixWorld(true);
      // 배기 열기 + 날개 끝 비행운
      if ((sh.trail -= dt) <= 0) {
        sh.trail = 0.035;
        for (const nz of P.nozzles) { nz.getWorldPosition(SHIP_V); v.emit(SHIP_V.x, SHIP_V.y, SHIP_V.z, rnd(-0.3, 0.3), rnd(-0.2, 0.3), rnd(-0.3, 0.3), { tex: TEX_GLOW, life: 0.28, size: 0.9, size1: 0.2, color: 0xffb060, color1: 0xff4a1a, hdr: 2.2, drag: 2 }); }
        for (const w of P.wingtips) { w.getWorldPosition(SHIP_V); v.emit(SHIP_V.x, SHIP_V.y, SHIP_V.z, 0, 0, 0, { tex: TEX_SMOKE, life: 0.9, size: 0.18, size1: 0.6, color: 0xe8f0ff, hdr: 1, alpha: 0.35, add: 0, drag: 0.5 }); }
      }
      if (this.tick("so_gs_gun", 0.1, dt)) {
        const t = this.randoms(28, 1)[0];
        if (t) {
          P.gunMuzzle.getWorldPosition(SHIP_V); const m = SHIP_V.clone();
          const q = t.obj.position, to = new THREE.Vector3(q.x + rnd(-0.6, 0.6), q.y + 0.8, q.z + rnd(-0.6, 0.6));
          v.ribbon([m, to], 0.2, 0xffd24a, { hot: 0xffffff, life: 0.09, int: 3.4 });
          v.hit(to.x, to.y, to.z, 0xffb23a, 0.9, 0xffffff);
          v.glow(m.x, m.y, m.z, 1.3, 0xffd24a, 2.6); v.emit(m.x, m.y, m.z, 0, 0, 0, { tex: TEX_FLARE, life: 0.06, size: 1.1, size1: 1.6, color: 0xffffff, color1: 0xffb23a, hdr: 3 });
          // 탄피 배출
          v.emit(m.x, m.y, m.z, rnd(-2, 2), rnd(0.5, 2), rnd(-2, 2), { life: 0.7, size: 0.08, size1: 0.06, color: 0xffd27a, color1: 0xb8862a, hdr: 1.4, grav: 14, drag: 0.4, stretch: 0.2 });
          P.spin = 34;
          this.h.hit(t, this.dm(34 * s), 0, 0, true);
        }
      }
      if (this.tick("so_gs_shell", 1.7 - 0.2 * n, dt)) {
        const c = this.cluster(30);
        if (c) {
          P.cannonMuzzle.getWorldPosition(SHIP_V); const m = SHIP_V.clone(); P.recoil = 1;
          v.muzzle(m.x, m.y, m.z, c.x - m.x, c.z - m.z, 0xff9a2a, 2.6); v.smoke(m.x, m.y, m.z, 4, 0.9, 0x5a5048, 0.6, 0.4);
          this.h.sfx(90, 0.3, "sawtooth", 0.05);
          this.fall(c.x, c.z, 0.5, [0, 0, 0], 0.6, [0xffcf4d, 0xffffff, 0xff7a2a], () => this.boom(c.x, c.z, 6.5, this.dm(330 * s), col, { shake: 0.3 }), 0, false, [m.x, m.y, m.z]);
        }
      }
    }
  }
  private buildShip() {
    // 고퀄리티 전투 건쉽 모델(gunshipModel.ts) — 지오메트리/재질은 모듈 캐시라 재생성해도 가볍다
    const v = this.h.vfx; if (this.ship) v.kill(this.ship.fx);
    const parts = makeGunship(1.15);
    this.ship = { grp: parts.grp, parts, fx: v.add(parts.grp, 1e9), ang: this.ship?.ang ?? rnd(0, TAU), trail: 0 };
  }

  // ========================= 견습 궁수 =========================
  private upArcher(dt: number, px: number, py: number, pz: number) {
    const v = this.h.vfx, P = this.P;
    let n = this.L("ar_gale");
    if (n && this.tick("ar_gale", 4 - 0.3 * n, dt)) {
      const t = this.aim(34); if (!t.e) this.retry("ar_gale");
      else {
        this.shoot("gale", px, pz, t.dx, t.dz, { speed: 36, life: 1.1, r: 1.7, dmg: this.dm(40 + 16 * n), pierce: 999, knock: 16 });
        v.muzzle(px + t.dx, py + 1.2, pz + t.dz, t.dx, t.dz, P.c, 2.2, P.hot); v.shockwave(px, this.gy(px, pz), pz, 3.5, P.c, { life: 0.35 });
        this.h.sfx(700, 0.16, "triangle", 0.05);
      }
    }
    n = this.L("ar_rain");
    if (n && this.tick("ar_rain", 7 - 0.6 * n, dt)) {
      const c = this.cluster(36); if (!c) this.retry("ar_rain");
      else {
        const r = 5 + 0.4 * n, y = this.gy(c.x, c.z), d = this.dm(10 + 5 * n);
        v.circle(c.x, y, c.z, r, P.c, { hot: P.hot, life: 1.9, spin: 1.2 });
        v.streak(px, py + 3, pz, 0, 1, 0, 6, 0.3, P.c, 0.3, P.hot);
        this.after(0.35, () => this.zone(c.x, c.z, r, 1.35, 0.2, {
          upd: (zn) => { for (let i = 0; i < 5; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * zn.r; v.emit(zn.x + Math.cos(a) * q - 1.2, y + rnd(9, 15), zn.z + Math.sin(a) * q, 4, -52, 0, { life: 0.26, size: 0.12, color: P.hot, color1: P.c, hdr: 2.6, stretch: 0.42 }); } },
          tick: (zn) => {
            this.area(zn.x, zn.z, zn.r, d, 3);
            for (let i = 0; i < 6; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * zn.r; const hx = zn.x + Math.cos(a) * q, hz = zn.z + Math.sin(a) * q; v.hit(hx, this.gy(hx, hz) + 0.2, hz, P.c, 0.7, P.hot); }
          },
        }));
        this.h.sfx(900, 0.2, "triangle", 0.04);
      }
    }
    // ----- 전설 -----
    n = this.L("ar_l_storm"); // 천궁의 폭풍: 사방 유도 화살 16발
    if (n && this.tick("ar_l_storm", 1.7 - 0.25 * n, dt)) {
      if (!this.near(40)) this.retry("ar_l_storm");
      else {
        const d = this.dm(58 * this.ls(n)) * this.mods.arrowDmg, off = rnd(0, TAU);
        for (let i = 0; i < 16; i++) { const a = off + (i / 16) * TAU; this.shoot("arrow", px, pz, Math.sin(a), Math.cos(a), { speed: 30, life: 1.7, r: 0.65, dmg: d, pierce: 1, knock: 5, home: 5.5, h: 1.3, color: GOLD, hot: 0xffffff }); }
        v.shockwave(px, this.gy(px, pz), pz, 5, GOLD, { hot: 0xffffff, life: 0.35, int: 2 }); v.burst(px, py + 1.2, pz, P.c, 14, 9, 0xffffff);
        this.h.anim("attack"); this.h.sfx(1100, 0.1, "triangle", 0.04);
      }
    }
    n = this.L("ar_l_dragon"); // 용살의 화살: 전장 관통 + 스친 적 폭발
    if (n && this.tick("ar_l_dragon", 8 - n, dt)) {
      const t = this.aim(50); if (!t.e) this.retry("ar_l_dragon");
      else {
        const s = this.ls(n), bc: Col3 = [GOLD, 0xffffff, P.deep]; let booms = 0;
        v.circle(px, this.gy(px, pz), pz, 5, GOLD, { hot: 0xffffff, life: 0.7, spin: 6, int: 2.4 }); v.flash(px, py + 2, pz, GOLD, 80, 24, 0.5);
        this.h.anim("skill");
        this.shoot("gale", px, pz, t.dx, t.dz, { speed: 46, life: 1.25, r: 3.8, dmg: this.dm(680 * s), pierce: 999, knock: 22, h: 1.6, color: GOLD, hot: 0xffffff,
          onHit: (e, sh) => { if (booms++ < 14) { const q = e.obj.position; v.explosion(q.x, this.gy(q.x, q.z), q.z, 3.6, GOLD, 0xffffff, { deep: P.deep, smoke: false }); this.area(q.x, q.z, 3.6, sh.dmg * 0.25, 8, undefined, true); } },
          onEnd: (sh) => { this.boom(sh.x, sh.z, 9, this.dm(380 * s), bc, { shake: 0.6 }); v.pillar(sh.x, this.gy(sh.x, sh.z), sh.z, 3, 26, GOLD, { hot: 0xffffff, life: 0.8, int: 3 }); } });
        // 용의 형상: 화살을 감싸는 이중 나선 불꽃
        this.zone(px, pz, 1, 1.25, 99, { data: { x: px, z: pz }, upd: (zn, ddt) => {
          const D = zn.data!; D.x += t.dx * 46 * ddt; D.z += t.dz * 46 * ddt; const y = this.gy(D.x, D.z) + 1.6;
          for (let k = 0; k < 2; k++) { const a = v.time * 24 + k * Math.PI; v.flame(D.x - t.dz * Math.cos(a) * 2.6, y + Math.sin(a) * 2.6, D.z + t.dx * Math.cos(a) * 2.6, -t.dx * 8, 0, -t.dz * 8, 1.6, 0xffffff, GOLD, 0.45); }
          v.glow(D.x + t.dx * 2, y, D.z + t.dz * 2, 6, GOLD, 2.2); v.streak(D.x, y, D.z, t.dx, 0, t.dz, 9, 1.3, GOLD, 0.3, 0xffffff);
        } });
        this.h.shake(0.5); this.h.sfx(300, 0.5, "sawtooth", 0.07); this.h.sfx(1400, 0.3, "triangle", 0.05);
      }
    }
  }

  // ========================= 빙설의 소환사 =========================
  private iceBurst(x: number, y: number, z: number, n: number, spd: number) {
    const v = this.h.vfx;
    for (let i = 0; i < n; i++) { const a = rnd(0, TAU), s = rnd(0.3, 1) * spd; v.emit(x, y, z, Math.cos(a) * s, rnd(1, 6), Math.sin(a) * s, { tex: Math.random() < 0.3 ? TEX_FLARE : TEX_GLOW, life: rnd(0.5, 1), size: rnd(0.14, 0.3), size1: 0.02, color: 0xffffff, color1: this.P.c, hdr: 2.2, drag: 2.4, grav: 4, spin: rnd(-4, 4) }); }
    v.emit(x, y + 0.4, z, 0, 0.5, 0, { tex: TEX_SMOKE, life: 0.7, size: 1.2, size1: 2.8, color: 0xcfefff, hdr: 0.7, alpha: 0.16, add: 0.7 });
  }
  private upFrost(dt: number, px: number, py: number, pz: number, gy: number) {
    const v = this.h.vfx, P = this.P; const N = this.L("fr_nova");
    if (this.tick("fr_base", 6 - 0.5 * N, dt)) {
      v.shockwave(px, gy, pz, 16, P.c, { hot: P.hot, life: 0.85, int: 2.2 }); v.circle(px, gy, pz, 7, P.c, { hot: P.hot, life: 1.1, spin: -1.4 });
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, rr = i % 2 ? 4.2 : 6.8; const x = px + Math.cos(a) * rr, z = pz + Math.sin(a) * rr; v.spike(x, this.gy(x, z), z, rnd(1.6, 3), rnd(0.4, 0.7), P.deep, P.hot, { delay: rr * 0.02, life: 1.1, tiltX: Math.sin(a) * 0.4, tiltZ: -Math.cos(a) * 0.4 }); }
      this.iceBurst(px, py + 1, pz, 26, 12); v.flash(px, py + 1.5, pz, P.c, 40, 20, 0.4);
      const d = N ? this.dm(14 * N) : 0; const arr = this.h.enemies();
      for (let i = arr.length - 1; i >= 0; i--) {
        const e = arr[i]; if (!e) continue; const dx = e.obj.position.x - px, dz = e.obj.position.z - pz; if (dx * dx + dz * dz > 256) continue;
        e.slow = Math.max(e.slow, 3); if (!e.isBoss) e.stun = Math.max(e.stun, 1.2 + 0.2 * N);
        if (d > 0) this.h.hit(e, d, 0, 0);
      }
      this.h.sfx(1400, 0.25, "sine", 0.04); this.h.sfx(200, 0.2, "triangle", 0.04);
    }
    let n = this.L("fr_lance");
    if (n && this.tick("fr_lance", 2.2 - 0.2 * n, dt)) {
      const cnt = 1 + Math.floor(n / 2); const ex = new Set<number>(); let any = false;
      for (let i = 0; i < cnt; i++) {
        const t = this.nearest(px, pz, 30, ex); if (!t) break; ex.add(t.id); any = true;
        const dx = t.obj.position.x - px, dz = t.obj.position.z - pz, d = Math.hypot(dx, dz) || 1;
        this.shoot("lance", px + dx / d, pz + dz / d, dx / d, dz / d, { speed: 32, life: 1.2, r: 0.9, dmg: this.dm(24 + 9 * n), pierce: 3, knock: 5, size: 0.42, onHit: (e, s) => { e.slow = Math.max(e.slow, 2); this.iceBurst(s.x, this.gy(s.x, s.z) + 1.1, s.z, 5, 5); } });
        v.muzzle(px + dx / d, py + 1.2, pz + dz / d, dx / d, dz / d, P.c, 1.3, P.hot);
      }
      if (!any) this.retry("fr_lance"); else this.h.sfx(1100, 0.07, "triangle", 0.035);
    }
    n = this.L("fr_spikes");
    if (n && this.tick("fr_spikes", 4.5 - 0.4 * n, dt)) {
      const ts = this.randoms(30, 3 + n); if (ts.length === 0) this.retry("fr_spikes");
      const d = this.dm(26 + 10 * n);
      ts.forEach((t, i) => { const x = t.obj.position.x, z = t.obj.position.z; this.after(i * 0.07, () => this.iceSpikes(x, z, 2.4, d, 0.8)); });
    }
    n = this.L("fr_blizzard");
    if (n) {
      const r = 6 + 0.6 * n;
      for (let i = 0; i < 4; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * r; v.emit(px + Math.cos(a) * q, py + rnd(0.2, 3.4), pz + Math.sin(a) * q, -Math.sin(a) * 9 - Math.cos(a) * 2, rnd(-1.5, 0.5), Math.cos(a) * 9 - Math.sin(a) * 2, { tex: Math.random() < 0.2 ? TEX_FLARE : TEX_GLOW, life: rnd(0.4, 0.8), size: rnd(0.1, 0.24), color: 0xffffff, color1: P.c, hdr: 2, stretch: Math.random() < 0.5 ? 0.12 : 0, drag: 0.5 }); }
      if (this.tick("fr_bliz_t", 0.5, dt)) this.area(px, pz, r, this.dm(5 + 3 * n), 0, (e) => { e.slow = Math.max(e.slow, 1); }, true);
      if (this.tick("fr_bliz_ring", 1.6, dt)) v.shockwave(px, gy, pz, r, P.c, { life: 0.9, int: 0.6, body: 0 });
    }
    n = this.L("fr_comet");
    if (n && this.tick("fr_comet", 10 - 0.8 * n, dt)) {
      const c = this.cluster(36); if (!c) this.retry("fr_comet");
      else {
        const r = 7 + 0.5 * n, y = this.gy(c.x, c.z), L = n;
        v.circle(c.x, y, c.z, r, P.c, { hot: P.hot, life: 1.15, spin: -2, int: 2.2 });
        this.after(0.3, () => this.fall(c.x, c.z, 0.7, [-16, 44, -9], 1.5, [P.c, 0xffffff, P.deep], () => {
          this.boom(c.x, c.z, r, this.dm(90 + 40 * L), [P.c, 0xffffff, P.deep], { smoke: false, shake: 0.75, fn: (e) => { e.slow = Math.max(e.slow, 4); if (!e.isBoss) e.stun = Math.max(e.stun, 1.5); } });
          for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, rr = r * rnd(0.35, 0.8); const x = c.x + Math.cos(a) * rr, z = c.z + Math.sin(a) * rr; v.spike(x, this.gy(x, z), z, rnd(2.4, 4.6), rnd(0.6, 1), P.deep, P.hot, { life: 1.6, tiltX: Math.sin(a) * 0.5, tiltZ: -Math.cos(a) * 0.5 }); }
          v.spike(c.x, y, c.z, 6.5, 1.5, P.c, 0xffffff, { life: 1.8 }); v.pillar(c.x, y, c.z, r * 0.3, 22, P.c, { hot: 0xffffff, life: 0.8 });
          this.iceBurst(c.x, y + 1, c.z, 36, 16); this.h.patch(c.x, c.z, r * 0.7, 3, this.dm(6), 1, 0x8fd4ff);
        }, 0, false));
        this.h.sfx(1600, 0.4, "sine", 0.04);
      }
    }
    // ----- 전설 -----
    n = this.L("fr_l_iceage"); // 빙하기: 전장 전체 빙결
    if (n && this.tick("fr_l_iceage", 13 - 1.5 * n, dt)) {
      const arr = this.h.enemies(); if (arr.length === 0) this.retry("fr_l_iceage");
      else {
        const d = this.dm(330 * this.ls(n)); let shown = 0;
        v.shockwave(px, gy, pz, 60, 0xffffff, { hot: P.c, life: 1.1, int: 2.6 }); v.shockwave(px, gy, pz, 34, P.c, { hot: 0xffffff, life: 0.8, int: 2.4 });
        v.circle(px, gy, pz, 16, P.c, { hot: 0xffffff, life: 1.8, spin: -1.2, int: 2.4 }); v.flash(px, py + 3, pz, 0xcfefff, 160, 60, 0.7);
        this.iceBurst(px, py + 1, pz, 60, 22); this.h.anim("skill");
        for (let i = arr.length - 1; i >= 0; i--) {
          const e = arr[i]; if (!e) continue; const q = e.obj.position;
          e.slow = Math.max(e.slow, 7); e.stun = Math.max(e.stun, e.isBoss ? 1.5 + 0.5 * n : 4);
          if (shown++ < 40) v.spike(q.x, this.gy(q.x, q.z), q.z, 2.6 + e.radius * 1.4, 0.7 + e.radius * 0.5, P.c, 0xffffff, { life: 3.6, body: 0.5 });
          this.h.hit(e, d, 0, 0, shown > 16);
        }
        this.h.shake(0.8); this.h.sfx(1800, 0.6, "sine", 0.06); this.h.sfx(120, 0.6, "triangle", 0.07);
      }
    }
    n = this.L("fr_l_domain"); // 절대 영역: 영구 동토 오라
    if (n) {
      const r = 9 + n, s = this.ls(n);
      for (let i = 0; i < 5; i++) { const a = rnd(0, TAU); v.emit(px + Math.cos(a) * r, gy + rnd(0.1, 2.4), pz + Math.sin(a) * r, -Math.sin(a) * 5, rnd(0.5, 2), Math.cos(a) * 5, { tex: Math.random() < 0.3 ? TEX_FLARE : TEX_GLOW, life: rnd(0.5, 0.9), size: rnd(0.14, 0.3), size1: 0.02, color: 0xffffff, color1: P.c, hdr: 2.2, drag: 0.6 }); }
      v.emit(px, gy + 0.12, pz, 0, 0, 0, { tex: TEX_RING, life: 0.08, size: r * 2, color: P.c, hdr: 1.1, rot: -v.time });
      if (this.tick("fr_dom_t", 0.4, dt)) this.area(px, pz, r, this.dm(46 * s), 0, (e) => { e.slow = Math.max(e.slow, 2); }, true);
      if (this.tick("fr_dom_f", 2.6, dt)) {
        v.shockwave(px, gy, pz, r, 0xffffff, { hot: P.c, life: 0.5, int: 2 });
        for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + rnd(0, 0.4), x = px + Math.cos(a) * r * 0.85, z = pz + Math.sin(a) * r * 0.85; v.spike(x, this.gy(x, z), z, rnd(2, 3.4), rnd(0.4, 0.7), P.deep, P.hot, { life: 1.2, tiltX: -Math.sin(a) * 0.4, tiltZ: Math.cos(a) * 0.4 }); }
        this.area(px, pz, r, this.dm(90 * s), 0, (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 1.3); });
        this.h.sfx(1500, 0.12, "triangle", 0.035);
      }
    }
    n = this.L("fr_l_lances"); // 천 개의 얼음창: 사방 관통 난사
    if (n && this.tick("fr_l_lances", 2.3 - 0.35 * n, dt)) {
      if (!this.near(38)) this.retry("fr_l_lances");
      else {
        const d = this.dm(98 * this.ls(n)), off = rnd(0, TAU);
        for (let i = 0; i < 12; i++) { const a = off + (i / 12) * TAU; this.shoot("lance", px + Math.sin(a) * 1.2, pz + Math.cos(a) * 1.2, Math.sin(a), Math.cos(a), { speed: 34, life: 1.3, r: 1.1, dmg: d, pierce: 999, knock: 6, size: 0.55, onHit: (e) => { e.slow = Math.max(e.slow, 3); if (!e.isBoss) e.stun = Math.max(e.stun, 0.6); } }); }
        v.shockwave(px, gy, pz, 6, P.c, { hot: 0xffffff, life: 0.4, int: 2.2 }); this.iceBurst(px, py + 1.2, pz, 16, 10);
        this.h.sfx(1300, 0.12, "triangle", 0.04);
      }
    }
  }
  private iceSpikes(x: number, z: number, r: number, dmg: number, stun: number) {
    const v = this.h.vfx, P = this.P, y = this.gy(x, z);
    v.spike(x, y, z, rnd(2.8, 3.6), 0.8, P.c, P.hot, { life: 1.15 });
    for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + rnd(0, 0.8); v.spike(x + Math.cos(a) * 0.9, y, z + Math.sin(a) * 0.9, rnd(1.2, 2.1), rnd(0.35, 0.5), P.deep, P.hot, { life: 1.0, tiltX: Math.sin(a) * 0.55, tiltZ: -Math.cos(a) * 0.55 }); }
    v.shockwave(x, y, z, r * 1.2, P.c, { life: 0.4 }); this.iceBurst(x, y + 0.6, z, 8, 6);
    this.area(x, z, r, dmg, 4, (e) => { e.slow = Math.max(e.slow, 2); if (!e.isBoss) e.stun = Math.max(e.stun, stun); });
    this.h.sfx(1300 + Math.random() * 300, 0.06, "triangle", 0.03);
  }

  // ========================= 화염술사 =========================
  private upPyro(dt: number, px: number, py: number, pz: number, gy: number) {
    const v = this.h.vfx, P = this.P, col = this.pal3(); const M = this.L("py_meteor");
    if (this.tick("py_base", 2, dt)) {
      const cnt = 1 + (M >= 2 ? 1 : 0) + (M >= 4 ? 1 : 0); const ts = this.randoms(34, cnt); if (ts.length === 0) { const t = this.near(60); if (t) ts.push(t); }
      if (ts.length === 0) this.retry("py_base");
      ts.forEach((t, i) => {
        const x = t.obj.position.x, z = t.obj.position.z;
        v.circle(x, this.gy(x, z), z, 5, P.c, { hot: P.hot, life: 0.62 + i * 0.14, spin: 2.5, int: 1.5 });
        this.after(i * 0.14, () => this.fall(x, z, 0.46, [rnd(8, 13), 36, rnd(-6, 6)], 0.9, col, () => {
          this.boom(x, z, 5, this.dm(26 * (1 + 0.2 * M)), col); this.h.patch(x, z, 3.6, 2.2, this.dm(10), 0, 0xff6a2a);
        }));
      });
    }
    let n = this.L("py_pillar");
    if (n && this.tick("py_pillar", 3.6 - 0.3 * n, dt)) {
      const ts = this.randoms(30, 2 + Math.floor(n / 2)); if (ts.length === 0) this.retry("py_pillar");
      const d = this.dm(30 + 12 * n);
      for (const t of ts) {
        const x = t.obj.position.x, z = t.obj.position.z, y = this.gy(x, z);
        v.circle(x, y, z, 2.8, P.c, { hot: P.hot, life: 0.8, spin: 5, int: 1.8 });
        this.after(0.45, () => {
          v.pillar(x, y, z, 2.3, 13, P.c, { hot: P.hot, life: 0.85, int: 2.6 }); v.pillar(x, y, z, 1.1, 16, P.hot, { hot: 0xffffff, life: 0.6, int: 3 });
          v.burst(x, y + 0.4, z, P.c, 16, 9, P.hot); v.decal(x, y, z, 3, P.deep, P.hot, 2.4); v.flash(x, y + 2, z, P.c, 50, 16, 0.4);
          for (let k = 0; k < 8; k++) v.flame(x + rnd(-1.4, 1.4), y + rnd(0, 2), z + rnd(-1.4, 1.4), 0, rnd(6, 14), 0, 1.6, P.hot, P.deep, 0.6);
          this.area(x, z, 2.6, d, 5); this.h.shake(0.12); this.h.sfx(140, 0.18, "sawtooth", 0.045);
        });
      }
    }
    n = this.L("py_ring");
    if (n && this.tick("py_ring", 5 - 0.4 * n, dt)) {
      const R = 9 + n, d = this.dm(28 + 11 * n); const seen = new Set<number>();
      v.shockwave(px, gy, pz, R, P.c, { hot: P.hot, life: 0.7, int: 3 }); v.flash(px, py + 1, pz, P.c, 40, 18, 0.5);
      this.zone(px, pz, R, 0.6, 99, {
        upd: (zn) => {
          const cur = zn.r * (1 - Math.pow(zn.life / zn.max, 3));
          for (let i = 0; i < 14; i++) { const a = rnd(0, TAU); const x = zn.x + Math.cos(a) * cur, z = zn.z + Math.sin(a) * cur; v.flame(x, this.gy(x, z) + rnd(0.1, 1.2), z, Math.cos(a) * 3, rnd(2, 6), Math.sin(a) * 3, 1.5, P.hot, P.deep, 0.45); }
          const arr = this.h.enemies();
          for (let i = arr.length - 1; i >= 0; i--) { const e = arr[i]; if (!e || seen.has(e.id)) continue; const dx = e.obj.position.x - zn.x, dz = e.obj.position.z - zn.z, dd = Math.hypot(dx, dz) || 1; if (dd <= cur + e.radius) { seen.add(e.id); this.h.hit(e, d, dx / dd * 10, dz / dd * 10); } }
        },
      });
      this.h.sfx(180, 0.3, "sawtooth", 0.05);
    }
    n = this.L("py_breath");
    if (n && this.tick("py_breath", 5 - 0.4 * n, dt)) {
      const rng = 9 + n; const t = this.aim(rng + 4); if (!t.e) this.retry("py_breath");
      else {
        const d = this.dm(9 + 4 * n);
        this.zone(px, pz, rng, 1.0, 0.2, {
          data: { dx: t.dx, dz: t.dz },
          upd: (zn, ddt) => {
            const q = this.h.player.position; zn.x = q.x; zn.z = q.z; const D = zn.data!;
            const a = this.near(rng + 4); if (a) { const ax = a.obj.position.x - q.x, az = a.obj.position.z - q.z, al = Math.hypot(ax, az) || 1; D.dx += (ax / al - D.dx) * Math.min(1, ddt * 3); D.dz += (az / al - D.dz) * Math.min(1, ddt * 3); const l = Math.hypot(D.dx, D.dz) || 1; D.dx /= l; D.dz /= l; }
            for (let i = 0; i < 7; i++) { const s = rnd(-0.42, 0.42), sp = rnd(15, 24); const fx = D.dx + D.dz * s, fz = D.dz - D.dx * s; v.flame(q.x + D.dx * 1.2, q.y + 1.35, q.z + D.dz * 1.2, fx * sp, rnd(-1, 2.5), fz * sp, rnd(0.8, 1.7), i % 3 ? 0xffc850 : 0xffe9a0, 0xff4a10, rnd(0.34, 0.5)); }
            v.glow(q.x + D.dx * 1.3, q.y + 1.35, q.z + D.dz * 1.3, 1.6, P.hot, 1.8);
            if (Math.random() < 0.5) v.flash(q.x + D.dx * 4, q.y + 1.5, q.z + D.dz * 4, P.c, 24, 14, 0.2);
          },
          tick: (zn) => {
            const D = zn.data!; const arr = this.h.enemies();
            for (let i = arr.length - 1; i >= 0; i--) { const e = arr[i]; if (!e) continue; const ex = e.obj.position.x - zn.x, ez = e.obj.position.z - zn.z, el = Math.hypot(ex, ez) || 1; if (el > rng + e.radius) continue; if ((ex * D.dx + ez * D.dz) / el < 0.86 && el > 2.5) continue; this.h.hit(e, d, D.dx * 3, D.dz * 3); }
          },
        });
        this.h.sfx(110, 0.9, "sawtooth", 0.04);
      }
    }
    n = this.L("py_phoenix");
    if (n && this.tick("py_phoenix", 11 - n, dt)) {
      const t = this.aim(40); if (!t.e) this.retry("py_phoenix");
      else {
        const L = n;
        this.shoot("phoenix", px, pz, t.dx, t.dz, { speed: 25, life: 1.6, r: 3.1, dmg: this.dm(70 + 30 * L), pierce: 999, knock: 7, h: 2, onEnd: (s) => this.boom(s.x, s.z, 5.5, this.dm(40 + 15 * L), col) });
        v.circle(px, gy, pz, 4.5, P.c, { hot: P.hot, life: 0.9, spin: 4 }); v.burst(px, py + 1.5, pz, P.c, 26, 10, P.hot); v.flash(px, py + 2, pz, P.c, 60, 20, 0.5);
        this.h.sfx(660, 0.5, "sawtooth", 0.05); this.h.shake(0.2);
      }
    }
    // ----- 전설 -----
    n = this.L("py_l_sun"); // 태양 강림
    if (n && this.tick("py_l_sun", 16 - 2 * n, dt)) {
      const c = this.cluster(40); if (!c) this.retry("py_l_sun");
      else {
        const s = this.ls(n), y = this.gy(c.x, c.z), R = 15;
        v.circle(c.x, y, c.z, R, P.c, { hot: P.hot, life: 2.5, spin: 1.6, int: 2.2 }); v.circle(c.x, y, c.z, R * 0.5, 0xffe9a0, { hot: 0xffffff, life: 2.5, spin: -4, int: 2 });
        const sun = v.fresMesh(v.geo.sphere, 0xffb23a, 0xffffff, 0.35, 3.4);
        v.add(sun.mesh, 2.3, (k) => {
          const q = Math.min(1, k / 0.92); const sy = y + 44 - 38 * q * q; sun.mesh.position.set(c.x, sy, c.z); sun.mesh.scale.setScalar(2 + 4.5 * q); sun.mesh.rotation.y += 0.03;
          v.glow(c.x, sy, c.z, 26 + 16 * q, 0xff8a22, 1.5); v.glow(c.x, sy, c.z, 12 + 8 * q, 0xffffff, 2.4);
          for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), rr = 3 + 5 * q; v.flame(c.x + Math.cos(a) * rr, sy + rnd(-rr, rr) * 0.6, c.z + Math.sin(a) * rr, Math.cos(a) * 4, rnd(1, 5), Math.sin(a) * 4, 2.6, 0xffe9a0, 0xd4220a, 0.5); }
        }, [sun.entry]);
        this.h.anim("skill"); this.h.sfx(90, 2, "sawtooth", 0.05);
        this.after(2.1, () => {
          this.boom(c.x, c.z, R, this.dm(1450 * s), [P.c, 0xffffff, P.deep], { shake: 1.1, knock: 26, fn: (e) => { e.burn = 6; e.burnDps = this.dm(45 * s); } });
          v.flash(c.x, y + 5, c.z, 0xfff0c0, 220, 60, 0.9); v.pillar(c.x, y, c.z, 6, 40, P.c, { hot: 0xffffff, life: 1.2, int: 3.2 });
          for (let k = 0; k < 3; k++) this.after(k * 0.12, () => v.shockwave(c.x, y, c.z, R * (1.2 + k * 0.6), k === 1 ? 0xffffff : P.c, { hot: P.hot, life: 0.9, int: 2.6 }));
          for (let k = 0; k < 18; k++) { const a = rnd(0, TAU), d = rnd(1, R); v.flame(c.x + Math.cos(a) * d, y + rnd(0, 2), c.z + Math.sin(a) * d, 0, rnd(6, 16), 0, 2.4, P.hot, P.deep, 0.8); }
          this.h.patch(c.x, c.z, R * 0.65, 6, this.dm(36 * s), 0, 0xff6a2a); this.h.sfx(45, 1.2, "sawtooth", 0.1);
        });
      }
    }
    n = this.L("py_l_hell"); // 지옥불 화신: 영구 화염 오라 (처치 폭발은 onKill)
    if (n) {
      const r = 7 + n, s = this.ls(n);
      for (let i = 0; i < 6; i++) { const a = rnd(0, TAU), q = i < 4 ? r : rnd(0.5, r); const x = px + Math.cos(a) * q, z = pz + Math.sin(a) * q; v.flame(x, this.gy(x, z) + rnd(0, 0.6), z, -Math.sin(a) * 3, rnd(3, 8), Math.cos(a) * 3, rnd(1, 1.9), i % 2 ? 0xffe9a0 : 0xffc850, 0xd4220a, rnd(0.35, 0.6)); }
      v.glow(px, py + 1.2, pz, 5, P.c, 1.1);
      if (this.tick("py_hell_t", 0.35, dt)) this.area(px, pz, r, this.dm(42 * s), 0, (e) => { e.burn = 3; e.burnDps = Math.max(e.burnDps ?? 0, this.dm(20 * s)); }, true);
      if (this.tick("py_hell_w", 1.8, dt)) v.shockwave(px, gy, pz, r, P.c, { hot: P.hot, life: 0.6, int: 1.6 });
    }
    n = this.L("py_l_apoc"); // 종말의 유성우: 끊임없는 유성
    if (n && this.tick("py_l_apoc", 0.42 - 0.07 * n, dt)) {
      const t = this.randoms(40, 1)[0]; const a0 = rnd(0, TAU), r0 = rnd(4, 26);
      const x = t ? t.obj.position.x + rnd(-1.5, 1.5) : px + Math.cos(a0) * r0, z = t ? t.obj.position.z + rnd(-1.5, 1.5) : pz + Math.sin(a0) * r0, s = this.ls(n);
      v.circle(x, this.gy(x, z), z, 5.5, P.c, { hot: P.hot, life: 0.5, spin: 3, int: 1.4 });
      this.fall(x, z, 0.44, [rnd(9, 15), 40, rnd(-7, 7)], 1.1, col, () => { this.boom(x, z, 5.8, this.dm(125 * s), col, { shake: 0.12 }); this.h.patch(x, z, 3.4, 1.8, this.dm(14 * s), 0, 0xff6a2a); });
    }
  }

  // ========================= 기계공학자 =========================
  private buildDrones() {
    const v = this.h.vfx; for (const d of this.drones) v.kill(d.fx); this.drones = [];
    const base = this.L("me_drone");
    const cnt = (base ? 1 + Math.floor(base / 2) : 0) + (this.L("me_l_legion") ? 8 : 0); // 드론 군단: +8기
    for (let i = 0; i < cnt; i++) {
      const d = makeDrone(this.P.c, base && i < cnt - (this.L("me_l_legion") ? 8 : 0) ? 1.05 : 0.85);
      this.drones.push({ d, fx: v.add(d.grp, 1e9), cd: rnd(0, 0.8), yaw: rnd(0, TAU), recoil: 0, heat: 0 });
    }
  }
  private upMechanic(dt: number, px: number, py: number, pz: number, gy: number) {
    const v = this.h.vfx, P = this.P; const M = this.L("me_missile"), O = this.L("me_overclock");
    if (this.tick("me_base", 0.9 * Math.pow(0.92, O), dt)) {
      if (!this.near(40)) this.retry("me_base");
      else {
        const cnt = 2 + (M >= 2 ? 1 : 0) + (M >= 4 ? 1 : 0);
        for (let i = 0; i < cnt; i++) {
          const a = rnd(0, TAU);
          this.shoot("drone", px + Math.cos(a) * 0.8, pz + Math.sin(a) * 0.8, Math.cos(a), Math.sin(a), { speed: 23, life: 2.2, r: 0.6, dmg: this.dm(16 * (1 + 0.15 * M)), pierce: 1, home: 5.5, size: 0.3, h: 1.6,
            onHit: M >= 3 ? (_e, s) => { v.explosion(s.x, this.gy(s.x, s.z) + 0.6, s.z, 1.8, P.c, P.hot, { deep: P.deep, smoke: false, decal: false }); this.area(s.x, s.z, 2, s.dmg * 0.4, 4, undefined, true); } : undefined,
            onEnd: (s) => { // 자폭 섬광 + 파편
              const y = this.gy(s.x, s.z) + s.h; v.hit(s.x, y, s.z, P.c, 0.9, P.hot);
              for (let k = 0; k < 6; k++) v.emit(s.x, y, s.z, rnd(-5, 5), rnd(1, 5), rnd(-5, 5), { tex: TEX_GLOW, life: 0.35, size: 0.12, size1: 0.02, color: 0xffffff, color1: P.c, hdr: 2.6, grav: 10, stretch: 0.25 });
              if (Math.random() < 0.5) v.smoke(s.x, y, s.z, 1, 0.5, 0x3a4250, 0.5, 0.3);
            } });
        }
        v.muzzle(px, py + 1.8, pz, 0, 0, P.c, 1.1); v.circle(px, gy, pz, 1.6, P.c, { hot: P.hot, life: 0.3, spin: 6, int: 1.2 });
      }
    }
    let n = this.L("me_tesla");
    if (n && this.tick("me_tesla", 2.4 - 0.2 * n, dt)) {
      let t = this.near(18); if (!t) this.retry("me_tesla");
      else {
        const d = this.dm(18 + 8 * n); const seen = new Set<number>(); let from = new THREE.Vector3(px, py + 1.6, pz);
        for (let j = 0; j < 3 + n && t; j++) {
          seen.add(t.id); const to = new THREE.Vector3(t.obj.position.x, t.obj.position.y + 1.1, t.obj.position.z);
          v.lightning(from, to, P.c, { width: 0.42, jag: 0.7, branches: j === 0 ? 2 : 1 });
          const cur: SkEnemy = t; if (!cur.isBoss) cur.stun = Math.max(cur.stun, 0.25);
          this.h.hit(cur, d, 0, 0); from = to; t = this.nearest(to.x, to.z, 9, seen);
        }
        this.h.sfx(1800, 0.06, "square", 0.03); this.h.sfx(240, 0.1, "sawtooth", 0.03);
      }
    }
    n = this.L("me_drone"); const LGN = this.L("me_l_legion");
    if (n || LGN) {
      this.dronePhase += dt * (LGN ? 2.2 : 1.5);
      const many = this.drones.length > 4, dDmg = this.dm(10 + 4 * n + (LGN ? 40 * this.ls(LGN) : 0)), dCd = LGN ? 0.28 : 0.8;
      this.drones.forEach((d, i) => {
        const dp = d.d, g = dp.grp, dir = many && i % 2 ? -1 : 1;
        const orb = many && i % 2 ? 5.4 : 3.3;
        const a = dir * this.dronePhase + (i / this.drones.length) * TAU; const x = px + Math.cos(a) * orb, z = pz + Math.sin(a) * orb, y = py + 3.1 + Math.sin(this.dronePhase * 2 + i) * 0.2;
        g.position.set(x, y, z);
        // 조준: 사거리 내 적을 바라보고, 없으면 선회 방향(접선)을 바라본다
        const tgt = this.nearest(x, z, 17);
        const want = tgt ? Math.atan2(tgt.obj.position.x - x, tgt.obj.position.z - z) : Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir);
        let dy = want - d.yaw; dy = ((dy + Math.PI) % TAU + TAU) % TAU - Math.PI; d.yaw += dy * Math.min(1, dt * 9);
        g.rotation.y = d.yaw;
        g.rotation.z += (Math.max(-0.45, Math.min(0.45, -dy * 0.6)) - g.rotation.z) * Math.min(1, dt * 6); // 회전 뱅킹
        g.rotation.x = tgt ? 0.12 : 0.22;
        dp.body.position.y = Math.sin(v.time * 3.2 + i * 1.7) * 0.06;
        d.recoil = Math.max(0, d.recoil - dt * 6); d.heat = Math.max(0, d.heat - dt * 3);
        dp.barrel.position.z = 0.12 - d.recoil * 0.14;
        for (const r of dp.rotors) r.rotation.y += dt * 38;
        // 하부 추진 코어 광원 + 반중력 파티클
        const s = dp.scale; v.glow(x, y - 0.22 * s, z, 1.1 * s, P.c, 1.5 + d.heat);
        if (Math.random() < (many ? 0.12 : 0.3)) v.emit(x + rnd(-0.15, 0.15), y - 0.25 * s, z + rnd(-0.15, 0.15), 0, -rnd(1.5, 3), 0, { tex: TEX_GLOW, life: 0.35, size: 0.14 * s, size1: 0.02, color: 0xffffff, color1: P.c, hdr: 2.2 });
        d.cd -= dt;
        if (d.cd <= 0) {
          if (!tgt || Math.abs(dy) > 0.6) d.cd = 0.08;
          else {
            d.cd = dCd; const to = new THREE.Vector3(tgt.obj.position.x, tgt.obj.position.y + 1, tgt.obj.position.z);
            const tip = droneTip(dp, this.tmpV).clone(); d.recoil = 1; d.heat = 1.2;
            v.ribbon([tip, to], 0.42 * s, P.c, { hot: 0xffffff, life: 0.16, int: 3.4 });
            v.ribbon([tip, to], 0.12 * s, 0xffffff, { life: 0.1, int: 4 });
            v.emit(tip.x, tip.y, tip.z, 0, 0, 0, { tex: TEX_FLARE, life: 0.1, size: 0.9 * s, size1: 1.5 * s, color: 0xffffff, color1: P.c, hdr: 3, spin: rnd(-6, 6) });
            v.hit(to.x, to.y, to.z, P.c, 0.85, P.hot);
            for (let k = 0; k < 3; k++) v.emit(to.x, to.y, to.z, rnd(-4, 4), rnd(1, 5), rnd(-4, 4), { tex: TEX_GLOW, life: 0.28, size: 0.1, size1: 0.02, color: 0xffffff, color1: P.c, hdr: 2.6, grav: 9, stretch: 0.3 });
            this.h.hit(tgt, dDmg, 0, 0, true);
          }
        }
      });
    }
    n = this.L("me_mine");
    if (n) {
      if (this.mines.length < 6 + n && this.tick("me_mine", 2.2 - 0.2 * n, dt)) {
        const s = v.fresMesh(v.geo.sphere, 0x2a3440, P.c, 0.95, 1.3); s.mesh.scale.set(0.42, 0.2, 0.42); s.mesh.position.set(px, gy + 0.18, pz);
        this.mines.push({ x: px, z: pz, y: gy + 0.3, arm: 0.5, blink: 0, fx: v.add(s.mesh, 1e9, undefined, [s.entry]) });
      }
      const d = this.dm(40 + 15 * n);
      for (let i = this.mines.length - 1; i >= 0; i--) {
        const m = this.mines[i]; m.arm -= dt; m.blink -= dt;
        if (m.blink <= 0) { m.blink = 0.5; v.emit(m.x, m.y + 0.2, m.z, 0, 0, 0, { tex: TEX_FLARE, life: 0.25, size: 0.9, color: 0xff3a2a, hdr: 2.6 }); }
        if (m.arm > 0) continue;
        if (this.nearest(m.x, m.z, 2.3)) { v.kill(m.fx); this.mines.splice(i, 1); this.boom(m.x, m.z, 4, d, [0xffb23a, 0xffffff, 0xe0480a]); }
      }
    }
    n = this.L("me_orbital");
    if (n && this.tick("me_orbital", 9 - 0.7 * n, dt)) {
      const c = this.cluster(40); if (!c) this.retry("me_orbital");
      else {
        const d = this.dm(10 + 5 * n), L = n;
        v.circle(c.x, this.gy(c.x, c.z), c.z, 3.4, P.c, { hot: 0xffffff, life: 2.2, spin: 6, int: 2 });
        this.after(0.35, () => this.zone(c.x, c.z, 3, 1.8, 0.2, {
          data: { acc: 0 },
          upd: (zn, ddt) => {
            const t = this.nearest(zn.x, zn.z, 16); if (t) { const dx = t.obj.position.x - zn.x, dz = t.obj.position.z - zn.z, l = Math.hypot(dx, dz) || 1; const st = Math.min(l, 7 * ddt); zn.x += dx / l * st; zn.z += dz / l * st; }
            const y = this.gy(zn.x, zn.z); const D = zn.data!; D.acc += ddt;
            if (D.acc > 0.07) { D.acc = 0; v.pillar(zn.x, y, zn.z, 1.0, 60, P.c, { hot: 0xffffff, life: 0.22, int: 3.4 }); v.pillar(zn.x, y, zn.z, 2.2, 60, P.deep, { hot: P.c, life: 0.26, int: 1.1 }); }
            v.glow(zn.x, y + 0.5, zn.z, 6, P.c, 2); v.glow(zn.x, y + 0.5, zn.z, 3, 0xffffff, 3);
            for (let i = 0; i < 3; i++) { const a = rnd(0, TAU), sp = rnd(6, 14); v.emit(zn.x, y + 0.3, zn.z, Math.cos(a) * sp, rnd(2, 9), Math.sin(a) * sp, { life: rnd(0.2, 0.45), size: 0.1, size1: 0.02, color: 0xffffff, color1: P.c, hdr: 2.8, drag: 2, grav: 12, stretch: 0.4 }); }
            v.flash(zn.x, y + 2, zn.z, P.c, 36, 16, 0.15);
          },
          tick: (zn) => { this.area(zn.x, zn.z, zn.r, d, 2); v.decal(zn.x, this.gy(zn.x, zn.z), zn.z, 1.8, P.deep, 0xffffff, 1.6); this.h.shake(0.06); },
          end: (zn) => this.boom(zn.x, zn.z, 4.5, this.dm(30 + 12 * L), [P.c, 0xffffff, P.deep]),
        }));
        this.h.sfx(2000, 0.5, "sine", 0.03); this.h.sfx(90, 1.2, "sawtooth", 0.035);
      }
    }
    // ----- 전설 -----
    n = this.L("me_l_sat"); // 섬멸 위성포: 추적하는 초대형 광선
    if (n && this.tick("me_l_sat", 10 - n, dt)) {
      const c = this.cluster(44); if (!c) this.retry("me_l_sat");
      else {
        const s = this.ls(n), d = this.dm(115 * s);
        v.circle(c.x, this.gy(c.x, c.z), c.z, 8, P.c, { hot: 0xffffff, life: 3, spin: 7, int: 2.4 }); v.circle(c.x, this.gy(c.x, c.z), c.z, 4, 0xffffff, { life: 3, spin: -10, int: 2 });
        this.h.sfx(2400, 0.6, "sine", 0.04);
        this.after(0.4, () => this.zone(c.x, c.z, 7.5, 2.5, 0.2, {
          data: { acc: 0 },
          upd: (zn, ddt) => {
            const t = this.nearest(zn.x, zn.z, 22); if (t) { const dx = t.obj.position.x - zn.x, dz = t.obj.position.z - zn.z, l = Math.hypot(dx, dz) || 1; const st = Math.min(l, 9 * ddt); zn.x += dx / l * st; zn.z += dz / l * st; }
            const y = this.gy(zn.x, zn.z); const D = zn.data!; D.acc += ddt;
            if (D.acc > 0.07) { D.acc = 0; v.pillar(zn.x, y, zn.z, 3.2, 80, P.c, { hot: 0xffffff, life: 0.22, int: 3.6 }); v.pillar(zn.x, y, zn.z, 6.4, 80, P.deep, { hot: P.c, life: 0.26, int: 1.2 }); v.shockwave(zn.x, y, zn.z, 9, P.c, { life: 0.3, int: 1.4 }); }
            v.glow(zn.x, y + 0.5, zn.z, 16, P.c, 2); v.glow(zn.x, y + 0.5, zn.z, 8, 0xffffff, 3);
            for (let i = 0; i < 6; i++) { const a = rnd(0, TAU), sp = rnd(8, 20); v.emit(zn.x, y + 0.3, zn.z, Math.cos(a) * sp, rnd(3, 14), Math.sin(a) * sp, { life: rnd(0.25, 0.5), size: 0.14, size1: 0.02, color: 0xffffff, color1: P.c, hdr: 2.8, drag: 2, grav: 12, stretch: 0.4 }); }
            v.flash(zn.x, y + 2, zn.z, P.c, 60, 24, 0.15);
          },
          tick: (zn) => { this.area(zn.x, zn.z, zn.r, d, 3); v.decal(zn.x, this.gy(zn.x, zn.z), zn.z, 4.5, P.deep, 0xffffff, 2); this.h.shake(0.12); },
          end: (zn) => this.boom(zn.x, zn.z, 11, this.dm(520 * s), [P.c, 0xffffff, P.deep], { shake: 0.8 }),
        }));
        this.h.sfx(70, 2.6, "sawtooth", 0.05);
      }
    }
    n = this.L("me_l_storm"); // 초전도 폭풍: 연쇄 번개 + 낙뢰
    if (n && this.tick("me_l_storm", 0.95 - 0.12 * n, dt)) {
      let t = this.near(24);
      if (t) {
        const d = this.dm(96 * this.ls(n)); const seen = new Set<number>(); let from = new THREE.Vector3(px, py + 1.6, pz);
        for (let j = 0; j < 14 && t; j++) {
          seen.add(t.id); const cur: SkEnemy = t; const to = new THREE.Vector3(cur.obj.position.x, cur.obj.position.y + 1.1, cur.obj.position.z);
          v.lightning(from, to, P.c, { width: 0.55, jag: 0.8, branches: j === 0 ? 3 : 1 });
          if (j % 4 === 0) { v.lightning(new THREE.Vector3(to.x + rnd(-3, 3), to.y + 32, to.z + rnd(-3, 3)), to, 0xffffff, { width: 0.8, jag: 1.4, branches: 2 }); v.flash(to.x, to.y + 1, to.z, P.c, 40, 14, 0.12); }
          if (!cur.isBoss) cur.stun = Math.max(cur.stun, 0.45);
          this.h.hit(cur, d, 0, 0, j > 5); from = to; t = this.nearest(to.x, to.z, 11, seen);
        }
        this.h.sfx(1900, 0.07, "square", 0.03); this.h.sfx(200, 0.12, "sawtooth", 0.03);
      }
    }
  }

  // ========================= 시공의 방랑자 =========================
  private buildHands() {
    const v = this.h.vfx; for (const hd of this.hands) v.kill(hd.fx); this.hands = [];
    const n = this.L("ch_hands");
    for (const [len, spd, w] of [[3.4 + 0.3 * n, 2.1, 0.34], [5 + 0.5 * n, -3.4, 0.22]] as [number, number, number][]) {
      const pivot = new THREE.Group();
      const b = v.fresMesh(v.geo.crystal, this.P.c, 0xffffff, 0.55, 2.2); b.mesh.scale.set(w, 0.07, len / 2); b.mesh.position.z = len / 2 + 0.6; pivot.add(b.mesh);
      const t = v.fresMesh(v.geo.crystal, 0xffd98a, 0xffffff, 0.7, 2.4); t.mesh.scale.set(w * 1.5, 0.09, 0.7); t.mesh.position.z = len + 0.3; pivot.add(t.mesh);
      this.hands.push({ pivot, fx: v.add(pivot, 1e9, undefined, [b.entry, t.entry]), len: len + 0.9, ang: rnd(0, TAU), spd });
    }
  }
  private upChrono(dt: number, px: number, py: number, pz: number, gy: number) {
    const v = this.h.vfx, P = this.P; const S = this.L("ch_stop"), C = this.L("ch_collapse");
    if (this.tick("ch_base", 8 - 0.4 * S, dt)) {
      const dur = 2.6 + 0.3 * S;
      v.circle(px, gy, pz, 15, P.c, { hot: P.hot, life: 1.6, spin: -0.5, int: 2 }); v.circle(px, gy, pz, 6, 0xffd98a, { life: 1.6, spin: 1.2, int: 1.6 });
      v.shockwave(px, gy, pz, 26, P.c, { hot: P.hot, life: 0.9, int: 1.8 }); v.motes(px, gy, pz, 12, 40, P.hot, 2, 0.2); v.flash(px, py + 2, pz, P.c, 50, 26, 0.6);
      for (const e of this.h.enemies()) e.stun = Math.max(e.stun, e.isBoss ? 1.2 : dur);
      this.h.sfx(120, 0.3, "sine", 0.06); this.h.sfx(1500, 0.5, "sine", 0.02);
      if (C) this.after(dur * 0.85, () => {
        const d = this.dm(30 + 15 * C); const arr = this.h.enemies(); let shown = 0;
        for (let i = arr.length - 1; i >= 0; i--) {
          const e = arr[i]; if (!e || e.stun <= 0) continue; const q = e.obj.position;
          if (shown++ < 36) { v.emit(q.x, q.y + 1, q.z, 0, 0, 0, { tex: TEX_RING, life: 0.3, size: 4.5, size1: 0.3, color: P.c, hdr: 2.2 }); v.emit(q.x, q.y + 1, q.z, 0, 0, 0, { tex: TEX_FLARE, life: 0.22, size: 0.6, size1: 3.6, color: 0xffffff, color1: P.c, hdr: 3 }); }
          this.h.hit(e, d, 0, 0, shown > 14);
        }
        this.h.shake(0.3); this.h.sfx(300, 0.2, "square", 0.05);
      });
    }
    let n = this.L("ch_hands");
    if (n) {
      const d = this.dm(14 + 7 * n); const now = v.time;
      for (const hd of this.hands) {
        hd.ang += hd.spd * dt; hd.pivot.position.set(px, py + 1.0, pz); hd.pivot.rotation.y = hd.ang;
        const sx = Math.sin(hd.ang), sz = Math.cos(hd.ang);
        v.streak(px + sx * hd.len, py + 1, pz + sz * hd.len, sz * Math.sign(hd.spd), 0, -sx * Math.sign(hd.spd), 1.6, 0.3, P.c, 0.22, P.hot);
        const arr = this.h.enemies();
        for (let i = arr.length - 1; i >= 0; i--) {
          const e = arr[i]; if (!e) continue; const ex = e.obj.position.x - px, ez = e.obj.position.z - pz; const t = ex * sx + ez * sz;
          if (t < 0 || t > hd.len + e.radius) continue; const perp = Math.abs(ex * sz - ez * sx); if (perp > e.radius + 0.55) continue;
          if ((this.touch.get(e.id) ?? 0) > now) continue; this.touch.set(e.id, now + 0.45);
          this.h.hit(e, d, sz * Math.sign(hd.spd) * 6, -sx * Math.sign(hd.spd) * 6);
        }
      }
    }
    n = this.L("ch_field");
    if (n && this.tick("ch_field", 6 - 0.4 * n, dt)) {
      const c = this.cluster(30); if (!c) this.retry("ch_field");
      else {
        const r = 5 + 0.4 * n, y = this.gy(c.x, c.z), d = this.dm(8 + 4 * n);
        v.circle(c.x, y, c.z, r, P.c, { hot: P.hot, life: 3.1, spin: -1.8, int: 1.7, body: 0.25 }); v.shockwave(c.x, y, c.z, r, P.c, { life: 0.5 });
        this.zone(c.x, c.z, r, 3, 0.4, {
          upd: (zn) => { for (let i = 0; i < 2; i++) { const a = rnd(0, TAU); v.emit(zn.x + Math.cos(a) * zn.r, y + rnd(0.2, 2.6), zn.z + Math.sin(a) * zn.r, -Math.cos(a) * 5 - Math.sin(a) * 5, 0.5, -Math.sin(a) * 5 + Math.cos(a) * 5, { tex: TEX_GLOW, life: 0.8, size: 0.22, size1: 0.03, color: P.hot, color1: P.c, hdr: 2.2, drag: 0.8 }); } },
          tick: (zn) => this.area(zn.x, zn.z, zn.r, d, 0, (e) => { e.slow = Math.max(e.slow, 1); }, true),
        });
        this.h.sfx(260, 0.3, "sine", 0.04);
      }
    }
    // ----- 전설 -----
    n = this.L("ch_l_world"); // 정지된 세계: 보스 포함 전체 5초 정지 (피해 2배는 modifyDamage)
    if (n && this.tick("ch_l_world", 12 - n, dt)) {
      const arr = this.h.enemies(); if (arr.length === 0) this.retry("ch_l_world");
      else {
        v.circle(px, gy, pz, 30, P.c, { hot: 0xffffff, life: 5, spin: -0.3, int: 1.8 }); v.circle(px, gy, pz, 18, GOLD, { hot: 0xffffff, life: 5, spin: 0.6, int: 1.6 }); v.circle(px, gy, pz, 8, P.c, { hot: 0xffffff, life: 5, spin: -1.4, int: 2 });
        v.shockwave(px, gy, pz, 70, 0xffffff, { hot: P.c, life: 1.2, int: 2.4 }); v.motes(px, gy, pz, 22, 80, P.hot, 1.2, 0.22); v.flash(px, py + 3, pz, P.c, 150, 60, 0.8);
        let shown = 0;
        for (const e of arr) {
          e.stun = Math.max(e.stun, e.isBoss ? 2.5 + 0.5 * n : 5);
          if (shown++ < 30) { const q = e.obj.position; v.emit(q.x, q.y + 1.2, q.z, 0, 0, 0, { tex: TEX_RING, life: 0.6, size: 0.6, size1: 4.2, color: GOLD, color1: P.c, hdr: 2.2 }); }
        }
        this.h.anim("skill"); this.h.shake(0.5); this.h.sfx(90, 0.8, "sine", 0.08); this.h.sfx(1700, 0.7, "sine", 0.03); this.h.sfx(2200, 0.05, "square", 0.04);
      }
    }
    n = this.L("ch_l_erase"); // 존재 말소: 주변 적 삭제 + 보스 최대 체력 비례 피해
    if (n && this.tick("ch_l_erase", 9.5 - n, dt)) {
      const R = 14 + 2 * n; const inR = this.h.enemies().filter((e) => { const dx = e.obj.position.x - px, dz = e.obj.position.z - pz; return dx * dx + dz * dz <= R * R; });
      if (inR.length === 0) this.retry("ch_l_erase");
      else {
        v.circle(px, gy, pz, R, P.c, { hot: 0xffffff, life: 1.1, spin: -9, int: 2.6 }); v.shockwave(px, gy, pz, R, 0xffffff, { hot: P.c, life: 0.5, int: 2.6 });
        this.h.anim("skill"); let left = 30 + 10 * n, shown = 0;
        for (const e of inR) {
          const q = e.obj.position;
          if (shown++ < 34) { v.pillar(q.x, this.gy(q.x, q.z), q.z, 0.5 + e.radius * 0.5, 16, P.c, { hot: 0xffffff, life: 0.4, int: 3.2 }); v.emit(q.x, q.y + 1, q.z, 0, 0, 0, { tex: TEX_RING, life: 0.32, size: 5, size1: 0.2, color: 0xffffff, color1: P.c, hdr: 2.6 }); }
          if (e.isBoss) this.h.hit(e, e.maxHp * (0.05 + 0.025 * n), 0, 0, true);
          else if (left-- > 0) this.h.hit(e, e.maxHp * 20 + 99999, 0, 0, true);
        }
        this.h.shake(0.6); this.h.sfx(2600, 0.25, "sine", 0.05); this.h.sfx(60, 0.5, "sawtooth", 0.07);
      }
    }
  }

  // ========================= 일격의 지배자(onepunch) =========================
  private upOnepunch(dt: number, px: number, py: number, pz: number, gy: number) {
    const v = this.h.vfx, P = this.P;
    let n = this.L("op_barrage");
    if (n && this.tick("op_barrage", 4 - 0.3 * n, dt)) {
      if (!this.near(12)) this.retry("op_barrage");
      else {
        const cnt = 8 + 2 * n, d = this.dm(30 + 10 * n);
        for (let i = 0; i < cnt; i++) this.after(i * (0.8 / cnt), () => {
          const q = this.h.player.position; const t = this.aim(12); const a = Math.atan2(t.dx, t.dz) + rnd(-0.6, 0.6), dist = rnd(2, 7);
          const x = q.x + Math.sin(a) * dist, z = q.z + Math.cos(a) * dist, y = q.y + rnd(0.7, 2);
          v.emit(x, y, z, 0, 0, 0, { tex: TEX_RING, life: 0.22, size: 0.6, size1: 4.6, color: P.hot, color1: P.c, hdr: 2.4 });
          v.hit(x, y, z, P.c, 2.1); v.streak(q.x + Math.sin(a) * 1.2, y, q.z + Math.cos(a) * 1.2, Math.sin(a), 0, Math.cos(a), dist, 0.5, P.c, 0.14, 0xffffff);
          this.area(x, z, 2.3, d, 14); this.h.shake(0.07); this.h.sfx(150 + Math.random() * 80, 0.05, "square", 0.04);
        });
      }
    }
    n = this.L("op_serious");
    if (n && this.tick("op_serious", 12 - n, dt)) {
      if (!this.near(40)) this.retry("op_serious");
      else {
        const L = n; this.h.anim("skill");
        v.circle(px, gy, pz, 4.5, P.c, { hot: 0xffffff, life: 0.7, spin: 7, int: 2.4 });
        this.zone(px, pz, 5, 0.5, 99, { upd: (zn) => { const q = this.h.player.position; for (let i = 0; i < 5; i++) { const a = rnd(0, TAU), r = rnd(3, 6); v.emit(q.x + Math.cos(a) * r, q.y + rnd(0, 3), q.z + Math.sin(a) * r, -Math.cos(a) * r * 3, 0, -Math.sin(a) * r * 3, { life: 0.3, size: 0.16, size1: 0.03, color: 0xffffff, color1: P.c, hdr: 2.6, stretch: 0.25 }); } void zn; } });
        this.after(0.5, () => {
          const q = this.h.player.position; const t = this.aim(44); const len = 36, w = 5.5; const y0 = q.y + 1.3;
          const a = new THREE.Vector3(q.x + t.dx * 1.2, y0, q.z + t.dz * 1.2), b = new THREE.Vector3(q.x + t.dx * len, this.gy(q.x + t.dx * len, q.z + t.dz * len) + 1.3, q.z + t.dz * len);
          v.ribbon([a, b], 7, P.c, { hot: 0xffffff, life: 0.45, int: 3, rep: 5, taper: false }); v.ribbon([a, b], 2.2, 0xffffff, { life: 0.3, int: 4, rep: 3 });
          v.ribbon([a.clone().setY(y0 + 0.8), b.clone().setY(b.y + 2.4)], 3, P.deep, { hot: P.c, life: 0.5, int: 2, rep: 6 });
          for (let i = 0; i < 7; i++) this.after(i * 0.035, () => { const x = q.x + t.dx * (3 + i * 5), z = q.z + t.dz * (3 + i * 5), gyy = this.gy(x, z); v.shockwave(x, gyy, z, 4 + i * 0.5, P.c, { life: 0.45, int: 2.4 }); v.burst(x, gyy + 0.6, z, P.c, 10, 10); v.smoke(x, gyy, z, 2, 1.6, 0x8a7a66, 3, 1.5); v.decal(x, gyy, z, 2.6, P.deep, 0xffffff, 2); });
          v.flash(q.x + t.dx * 3, y0 + 1, q.z + t.dz * 3, 0xffffff, 120, 30, 0.5);
          this.line(q.x, q.z, t.dx, t.dz, len, w, this.dm(200 + 80 * L), 30);
          this.h.shake(1); this.h.sfx(60, 0.6, "sawtooth", 0.09); this.h.sfx(900, 0.2, "square", 0.05);
        });
      }
    }
    n = this.L("op_after"); // 잔상 난무: 적들 사이를 순간 이동하듯 오가며 타격
    if (n && this.tick("op_after", 3.3 - 0.3 * n, dt)) {
      const ts = this.randoms(17, 4 + n); if (ts.length === 0) this.retry("op_after");
      else {
        const d = this.dm(36 + 13 * n); let lx = px, lz = pz;
        ts.forEach((t, i) => this.after(i * 0.08, () => {
          const q = t.obj.position, x = q.x, z = q.z, y = this.gy(x, z) + 1.2; const dx = x - lx, dz = z - lz, l = Math.hypot(dx, dz) || 1;
          v.streak(x, y, z, dx / l, 0, dz / l, Math.min(l, 14), 0.7, P.c, 0.2, 0xffffff); v.glow(lx, y, lz, 2.4, P.hot, 1.4); // 잔상
          v.emit(x, y, z, 0, 0, 0, { tex: TEX_RING, life: 0.22, size: 0.6, size1: 5, color: 0xffffff, color1: P.c, hdr: 2.6 }); v.hit(x, y, z, P.c, 2, 0xffffff);
          this.area(x, z, 2.8, d, 15); this.h.shake(0.06); this.h.sfx(180 + Math.random() * 90, 0.05, "square", 0.04);
          lx = x; lz = z;
        }));
        this.h.anim("attack");
      }
    }
    n = this.L("op_upper"); // 회오리 어퍼컷: 흡인 회오리 → 하늘로 날림
    if (n && this.tick("op_upper", 7 - 0.6 * n, dt)) {
      const c = this.cluster(18); if (!c) this.retry("op_upper");
      else {
        const r = 5.5 + 0.5 * n, y = this.gy(c.x, c.z), d = this.dm(18 + 8 * n), L = n;
        v.slash(px, py + 1.2, pz, this.h.angle(), { radius: 3.4, arc: 2.6, color: P.c, hot: 0xffffff, life: 0.3, tilt: Math.PI / 2.4, int: 3 }); this.h.anim("skill");
        v.circle(c.x, y, c.z, r, P.c, { hot: 0xffffff, life: 2.3, spin: 8, int: 1.8 });
        this.zone(c.x, c.z, r, 2.2, 0.3, {
          upd: (zn, ddt) => {
            for (let i = 0; i < 6; i++) { const hgt = rnd(0, 11), a = v.time * 9 + hgt * 0.9 + i * 1.05, rr = 0.8 + hgt * 0.34; v.emit(zn.x + Math.cos(a) * rr, y + hgt, zn.z + Math.sin(a) * rr, -Math.sin(a) * 12, 5, Math.cos(a) * 12, { life: 0.3, size: 0.3, size1: 0.05, color: 0xffffff, color1: P.c, hdr: 2, stretch: 0.3, alpha: 0.8 }); }
            if (Math.random() < 0.5) v.smoke(zn.x + rnd(-1, 1), y, zn.z + rnd(-1, 1), 1, 1.4, 0xc9bda6, 6, 0.6);
            for (const e of this.h.enemies()) { if (e.isBoss) continue; const dx = zn.x - e.obj.position.x, dz = zn.z - e.obj.position.z, l = Math.hypot(dx, dz); if (l > zn.r * 1.5 || l < 0.6) continue; const st = Math.min(l - 0.5, 10 * ddt); e.obj.position.x += dx / l * st; e.obj.position.z += dz / l * st; }
          },
          tick: (zn) => this.area(zn.x, zn.z, zn.r, d, 0, undefined, true),
          end: (zn) => { this.boom(zn.x, zn.z, r + 1.5, this.dm(90 + 35 * L), [P.c, 0xffffff, P.deep], { knock: 26, shake: 0.5, fn: (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 1); } }); v.pillar(zn.x, y, zn.z, 2.4, 26, 0xffffff, { hot: P.c, life: 0.6, int: 2.6 }); },
        });
        this.h.sfx(240, 0.9, "sawtooth", 0.04);
      }
    }
    // ----- 전설 -----
    n = this.L("op_l_one"); // 절대 일격: 보스 최대 체력 비례 — 하늘이 갈라지는 일격
    if (n && this.tick("op_l_one", 12 - 2 * n, dt)) {
      let tg: SkEnemy | null = null, best = -1;
      for (const e of this.h.enemies()) { const dx = e.obj.position.x - px, dz = e.obj.position.z - pz, d2 = dx * dx + dz * dz; if (d2 > 18 * 18) continue; const sc = (e.isBoss ? 1e9 : 0) + e.maxHp; if (sc > best) { best = sc; tg = e; } }
      if (!tg) this.retry("op_l_one");
      else {
        const pct = [0.25, 0.35, 0.5][n - 1] ?? 0.5, s = this.ls(n), target: SkEnemy = tg;
        this.h.anim("skill"); this.h.invuln(1.1);
        v.circle(px, gy, pz, 6, P.c, { hot: 0xffffff, life: 0.75, spin: 9, int: 2.8 }); v.circle(px, gy, pz, 3, 0xffffff, { life: 0.75, spin: -14, int: 2.4 });
        this.zone(px, pz, 6, 0.55, 99, { upd: () => { const q = this.h.player.position; for (let i = 0; i < 8; i++) { const a = rnd(0, TAU), r = rnd(4, 9); v.emit(q.x + Math.cos(a) * r, q.y + rnd(0, 4), q.z + Math.sin(a) * r, -Math.cos(a) * r * 3, 0, -Math.sin(a) * r * 3, { life: 0.3, size: 0.2, size1: 0.03, color: 0xffffff, color1: P.c, hdr: 2.8, stretch: 0.3 }); } v.glow(q.x, q.y + 1.4, q.z, 5, 0xffffff, 2); } });
        this.h.sfx(1500, 0.5, "sine", 0.05);
        this.after(0.55, () => {
          const q = this.h.player.position; let dx = target.obj.position.x - q.x, dz = target.obj.position.z - q.z; const l = Math.hypot(dx, dz);
          if (target.hp <= 0 || l < 0.01) { dx = Math.sin(this.h.angle()); dz = Math.cos(this.h.angle()); } else { dx /= l; dz /= l; }
          const len = 64, w = 14, col: Col3 = [P.c, 0xffffff, P.deep];
          // 보스: 최대 체력 비례 피해(선 판정 안의 모든 보스)
          for (const e of [...this.h.enemies()]) { if (!e.isBoss) continue; const ex = e.obj.position.x - q.x, ez = e.obj.position.z - q.z, tt = ex * dx + ez * dz; if (tt < -e.radius || tt > len + e.radius) continue; const ox = ex - dx * tt, oz = ez - dz * tt; if (ox * ox + oz * oz > (w * 0.5 + e.radius) ** 2) continue; this.h.hit(e, e.maxHp * pct, 0, 0, true); }
          this.megaBeam(dx, dz, len, w, this.dm(900 * s), col, { knock: 40, pillars: true });
          // 주먹의 풍압으로 갈라지는 하늘 + 원뿔 충격파
          const ix = q.x + dx * 3, iz = q.z + dz * 3, iy = q.y + 1.4;
          for (let k = 0; k < 4; k++) v.emit(ix + dx * k * 4, iy, iz + dz * k * 4, dx * 30, 0, dz * 30, { tex: TEX_RING, life: 0.5, size: 2 + k * 2, size1: 18 + k * 8, color: 0xffffff, color1: P.c, hdr: 2.6, alpha: 0.9 });
          v.pillar(q.x + dx * 20, this.gy(q.x + dx * 20, q.z + dz * 20), q.z + dz * 20, 7, 70, 0xffffff, { hot: P.c, life: 0.9, int: 2.2 });
          v.shockwave(q.x, this.gy(q.x, q.z), q.z, 46, 0xffffff, { hot: P.c, life: 0.9, int: 2.8 }); v.flash(ix, iy + 2, iz, 0xffffff, 260, 70, 0.8);
          this.h.sfx(35, 1.2, "sawtooth", 0.11); this.h.sfx(1200, 0.25, "square", 0.06);
        });
      }
    }
    n = this.L("op_l_flurry"); // 패왕 연권: 전방 초고속 주먹 세례
    if (n && this.tick("op_l_flurry", 6.2 - 0.8 * n, dt)) {
      if (!this.near(22)) this.retry("op_l_flurry");
      else {
        const d = this.dm(165 * this.ls(n));
        this.zone(px, pz, 22, 1.5, 0.06, {
          upd: (zn) => { const q = this.h.player.position; zn.x = q.x; zn.z = q.z; },
          tick: (zn) => {
            const t = this.aim(22); const a = Math.atan2(t.dx, t.dz) + rnd(-0.55, 0.55), dist = rnd(2.5, 20);
            const x = zn.x + Math.sin(a) * dist, z = zn.z + Math.cos(a) * dist, y = this.gy(x, z) + rnd(0.8, 2.4);
            v.emit(x, y, z, 0, 0, 0, { tex: TEX_RING, life: 0.22, size: 0.8, size1: 7, color: 0xffffff, color1: P.c, hdr: 2.6 });
            v.emit(x, y, z, 0, 0, 0, { tex: TEX_FLARE, life: 0.14, size: 2.2, size1: 5, color: 0xffffff, color1: P.c, hdr: 3 });
            v.streak(zn.x + Math.sin(a) * 1.2, y, zn.z + Math.cos(a) * 1.2, Math.sin(a), 0, Math.cos(a), dist, 0.8, P.c, 0.12, 0xffffff);
            this.area(x, z, 3.4, d, 18); this.h.shake(0.07); this.h.anim("attack"); this.h.sfx(140 + Math.random() * 120, 0.04, "square", 0.04);
          },
          end: (zn) => { const t = this.aim(22); const x = zn.x + t.dx * 8, z = zn.z + t.dz * 8; this.boom(x, z, 10, d * 2.5, [P.c, 0xffffff, P.deep], { knock: 30, shake: 0.8 }); v.shockwave(x, this.gy(x, z), z, 20, 0xffffff, { life: 0.6, int: 2.4 }); },
        });
        v.circle(px, gy, pz, 4, P.c, { hot: 0xffffff, life: 1.5, spin: 10, int: 2.2 });
      }
    }
    n = this.L("op_l_flip"); // 지각 붕괴
    if (n && this.tick("op_l_flip", 10.5 - n, dt)) {
      const R = 18 + 2 * n; if (!this.near(R)) this.retry("op_l_flip");
      else {
        const s = this.ls(n);
        this.h.anim("skill"); v.circle(px, gy, pz, R, P.c, { hot: 0xffffff, life: 0.9, spin: 3, int: 2 });
        this.after(0.3, () => {
          const q = this.h.player.position, cx = q.x, cz = q.z, y = this.gy(cx, cz);
          for (let i = 0; i < 46; i++) { const a = rnd(0, TAU), rr = Math.sqrt(Math.random()) * R; const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr; v.spike(x, this.gy(x, z), z, rnd(2.4, 6.5), rnd(0.7, 1.6), 0x6e573c, 0xffc878, { delay: rr * 0.012, life: 1.5, tiltX: Math.sin(a) * 0.5, tiltZ: -Math.cos(a) * 0.5 }); }
          for (let k = 0; k < 3; k++) this.after(k * 0.1, () => v.shockwave(cx, y, cz, R * (0.5 + k * 0.4), k === 1 ? 0xffffff : P.c, { hot: 0xffffff, life: 0.7, int: 2.6 }));
          for (let k = 0; k < 16; k++) { const a = rnd(0, TAU), d = rnd(2, R); v.smoke(cx + Math.cos(a) * d, y, cz + Math.sin(a) * d, 2, 2.4, 0x7a6a55, 5, 1.5); v.burst(cx + Math.cos(a) * d, y + 0.5, cz + Math.sin(a) * d, 0xffc878, 6, 12); }
          v.decal(cx, y, cz, R * 0.6, P.deep, 0xffffff, 3); v.flash(cx, y + 3, cz, P.c, 160, 50, 0.6);
          this.area(cx, cz, R, this.dm(960 * s), 32, (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 2.2); else e.slow = Math.max(e.slow, 2); });
          this.h.shake(1.1); this.h.sfx(45, 1, "sawtooth", 0.1); this.h.sfx(90, 0.5, "square", 0.06);
        });
      }
    }
    void py;
  }
  onMelee(yaw: number) {
    const n = this.L("op_wave"); if (!n) return;
    const p = this.h.player.position;
    this.shoot("wave", p.x, p.z, Math.sin(yaw), Math.cos(yaw), { speed: 30, life: 0.35 + 0.05 * n, r: 2.2, dmg: this.dm(20 + 10 * n), pierce: 999, knock: 16 });
  }
  onLand() {
    const n = this.L("op_leap"); if (!n) return;
    const p = this.h.player.position, P = this.P, v = this.h.vfx, r = 6 + n, y = this.gy(p.x, p.z);
    v.explosion(p.x, y, p.z, r * 0.6, P.c, 0xffffff, { deep: P.deep }); v.shockwave(p.x, y, p.z, r * 1.25, 0xffffff, { life: 0.6, int: 2.6 });
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, rr = rnd(2, r * 0.7); const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr; v.spike(x, this.gy(x, z), z, rnd(1.4, 2.8), rnd(0.45, 0.7), 0x6e573c, 0xffc878, { life: 0.9, tiltX: Math.sin(a) * 0.7, tiltZ: -Math.cos(a) * 0.7 }); }
    this.area(p.x, p.z, r, this.dm(60 + 25 * n), 16, (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 0.8); });
    this.h.shake(0.6); this.h.sfx(70, 0.35, "sawtooth", 0.08);
  }

  // ========================= 혈마법사 =========================
  private bloodBurst(x: number, y: number, z: number, n: number, spd: number) {
    const v = this.h.vfx;
    for (let i = 0; i < n; i++) { const a = rnd(0, TAU), s = rnd(0.3, 1) * spd; v.emit(x, y, z, Math.cos(a) * s, rnd(2, 8), Math.sin(a) * s, { tex: TEX_GLOW, life: rnd(0.4, 0.8), size: rnd(0.16, 0.34), size1: 0.04, color: 0xff3a52, color1: 0x7a0a1e, hdr: 1.9, add: 0.55, drag: 1.5, grav: 16, stretch: 0.14 }); }
  }
  private upBlood(dt: number, px: number, py: number, pz: number, gy: number) {
    const v = this.h.vfx, P = this.P; const B = this.L("bl_bolt");
    if (this.tick("bl_base", 1.2, dt)) {
      const ex = new Set<number>(); const cnt = 1 + (B >= 2 ? 1 : 0) + (B >= 4 ? 1 : 0);
      for (let i = 0; i < cnt; i++) {
        const t = this.nearest(px, pz, 40, ex) ?? this.near(40); if (!t) break; ex.add(t.id);
        const dx = t.obj.position.x - px, dz = t.obj.position.z - pz, d = Math.hypot(dx, dz) || 1; const s = (i - (cnt - 1) / 2) * 0.5;
        this.shoot("orb", px, pz, dx / d + dz / d * s, dz / d - dx / d * s, { speed: 24, life: 2.4, r: 0.6, dmg: this.dm(20 * (1 + 0.15 * B) * (1 + this.h.killStacks() * 0.02)), pierce: 2, home: 5, size: 0.36, onHit: (_e, sh) => this.bloodBurst(sh.x, this.gy(sh.x, sh.z) + 1.1, sh.z, 5, 5) });
        v.muzzle(px + dx / d, py + 1.2, pz + dz / d, dx / d, dz / d, P.c, 1.1, P.hot);
      }
    }
    let n = this.L("bl_lance");
    if (n && this.tick("bl_lance", 3.5 - 0.3 * n, dt)) {
      const t = this.aim(30); if (!t.e) this.retry("bl_lance");
      else {
        const cnt = 3 + n, base = Math.atan2(t.dx, t.dz);
        for (let i = 0; i < cnt; i++) { const a = base + (i / (cnt - 1) - 0.5) * 0.95; this.shoot("lance", px, pz, Math.sin(a), Math.cos(a), { speed: 31, life: 0.9, r: 0.8, dmg: this.dm(22 + 9 * n), pierce: 4, knock: 5, size: 0.4, color: P.c, hot: P.hot, onHit: (_e, s) => this.bloodBurst(s.x, this.gy(s.x, s.z) + 1.1, s.z, 4, 5) }); }
        v.slash(px, py + 1.1, pz, base, { radius: 2.6, arc: 1.8, color: P.c, hot: P.hot, life: 0.24 }); v.circle(px, gy, pz, 2.6, P.c, { life: 0.5, spin: 5 });
        this.h.sfx(400, 0.12, "sawtooth", 0.04);
      }
    }
    n = this.L("bl_pool");
    if (n && this.tick("bl_pool", 6 - 0.4 * n, dt)) {
      const r = 4.5 + 0.4 * n; const x = px, z = pz;
      v.circle(x, gy, z, r, P.c, { hot: P.hot, life: 4.1, spin: 0.5, int: 1.5, body: 0.35 }); v.shockwave(x, gy, z, r, P.c, { life: 0.5 }); this.bloodBurst(x, gy + 0.4, z, 14, 6);
      this.h.patch(x, z, r, 4, this.dm(7 + 3 * n), 0.4, 0x8a0a22);
      this.zone(x, z, r, 4, 0.5, {
        upd: (zn) => { if (Math.random() < 0.6) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * zn.r; v.emit(zn.x + Math.cos(a) * q, gy + 0.1, zn.z + Math.sin(a) * q, 0, rnd(1, 3), 0, { tex: TEX_GLOW, life: rnd(0.5, 1), size: rnd(0.15, 0.35), size1: 0.03, color: 0xff3a52, color1: 0x7a0a1e, hdr: 1.8, add: 0.7 }); } },
        tick: (zn) => { let inside = 0; for (const e of this.h.enemies()) { const dx = e.obj.position.x - zn.x, dz = e.obj.position.z - zn.z; if (dx * dx + dz * dz <= zn.r * zn.r) inside++; } if (inside > 0) { this.h.heal(this.h.maxHp() * 0.01); const q = this.h.player.position; v.motes(q.x, q.y, q.z, 0.8, 3, 0xff6a7a, 3); } },
      });
    }
    n = this.L("bl_bats");
    if (n && this.tick("bl_bats", 7 - 0.5 * n, dt)) {
      if (!this.near(36)) this.retry("bl_bats");
      else {
        const cnt = 5 + 2 * n;
        for (let i = 0; i < cnt; i++) this.after(i * 0.04, () => { const q = this.h.player.position; const a = rnd(0, TAU); this.shoot("bat", q.x + Math.cos(a), q.z + Math.sin(a), Math.cos(a), Math.sin(a), { speed: 17, life: 3.5, r: 0.7, dmg: this.dm(16 + 7 * n), pierce: 1, home: 6, h: rnd(1.2, 2.4), color: 0xc4183a, hot: 0xff8a9a, onHit: (_e, s) => { this.h.heal(1); this.bloodBurst(s.x, this.gy(s.x, s.z) + 1.2, s.z, 3, 4); } }); });
        v.circle(px, gy, pz, 3, P.deep, { hot: P.c, life: 0.8, spin: -5 }); v.smoke(px, py + 1, pz, 4, 1.4, 0x2a060e, 2, 1); this.h.sfx(1900, 0.2, "square", 0.02);
      }
    }
    n = this.L("bl_moon");
    if (n && this.tick("bl_moon", 14 - n, dt)) {
      const d = this.dm(12 + 6 * n);
      const moon = v.fresMesh(v.geo.sphere, 0xa00a22, 0xff8a9a, 0.9, 2.2); moon.mesh.scale.setScalar(0.01);
      const mfx = v.add(moon.mesh, 3.1, (k) => { const q = this.h.player.position; moon.mesh.position.set(q.x, q.y + 15 * Math.min(1, k * 5) + 2, q.z - 5); moon.mesh.scale.setScalar(3.2 * Math.min(1, k * 6) * (k > 0.85 ? (1 - k) / 0.15 : 1)); moon.mesh.rotation.y += 0.01; }, [moon.entry]);
      void mfx;
      v.shockwave(px, gy, pz, 24, P.c, { hot: P.hot, life: 1, int: 2 }); v.circle(px, gy, pz, 10, P.c, { hot: P.hot, life: 2.8, spin: 0.6, int: 1.6 });
      this.h.sfx(80, 1.2, "sine", 0.06);
      this.zone(px, pz, 24, 2.6, 0.5, {
        upd: (zn) => { const q = this.h.player.position; zn.x = q.x; zn.z = q.z; v.glow(q.x, q.y + 17, q.z - 5, 15, 0xff1a3a, 1.3); },
        tick: (zn) => {
          const q = this.h.player.position; const top = new THREE.Vector3(q.x, q.y + 17, q.z - 5); const arr = this.h.enemies(); let beams = 0, any = false;
          for (let i = arr.length - 1; i >= 0; i--) {
            const e = arr[i]; if (!e) continue; const dx = e.obj.position.x - zn.x, dz = e.obj.position.z - zn.z; if (dx * dx + dz * dz > zn.r * zn.r) continue; any = true;
            if (beams < 9 && Math.random() < 0.5) { beams++; const from = new THREE.Vector3(e.obj.position.x, e.obj.position.y + 1, e.obj.position.z); const mid = from.clone().lerp(top, 0.5); mid.y += 3; v.ribbon([from, mid, top], 0.5, 0xff2a4a, { hot: 0xffc0c8, life: 0.3, int: 2.4, taper: true }); this.bloodBurst(from.x, from.y, from.z, 3, 3); }
            this.h.hit(e, d, 0, 0, true);
          }
          if (any) this.h.heal(this.h.maxHp() * 0.005);
        },
      });
    }
    // ----- 전설 ----- (불사의 진조: 흡혈은 onHit, 부활은 tryRewind)
    n = this.L("bl_l_rain"); // 핏빛 호우: 끝없는 피의 비
    if (n) {
      const r = 13 + n, s = this.ls(n);
      for (let i = 0; i < 7; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * r; v.emit(px + Math.cos(a) * q - 0.8, gy + rnd(9, 15), pz + Math.sin(a) * q, 3, -46, 0, { life: 0.3, size: 0.13, color: 0xff6a7a, color1: 0x8a0a22, hdr: 2.2, stretch: 0.4 }); }
      v.glow(px, py + 13, pz, 22, 0x8a0a22, 0.5);
      if (this.tick("bl_rain_t", 0.4, dt)) {
        const hitN = this.area(px, pz, r, this.dm(44 * s), 0, undefined, true);
        if (hitN > 0) this.h.heal(this.h.maxHp() * 0.004);
        for (let i = 0; i < 5; i++) { const a = rnd(0, TAU), q = Math.sqrt(Math.random()) * r, x = px + Math.cos(a) * q, z = pz + Math.sin(a) * q; this.bloodBurst(x, this.gy(x, z) + 0.2, z, 2, 3); }
      }
      if (this.tick("bl_rain_w", 2.2, dt)) v.shockwave(px, gy, pz, r, P.c, { life: 0.9, int: 0.8, body: 0 });
    }
    n = this.L("bl_l_spear"); // 처형의 혈창: 가장 강한 적에게 거대한 혈창
    if (n && this.tick("bl_l_spear", 5.6 - 0.7 * n, dt)) {
      let tg: SkEnemy | null = null, best = -1;
      for (const e of this.h.enemies()) { const dx = e.obj.position.x - px, dz = e.obj.position.z - pz; if (dx * dx + dz * dz > 40 * 40) continue; const sc = (e.isBoss ? 1e9 : 0) + e.hp; if (sc > best) { best = sc; tg = e; } }
      if (!tg) this.retry("bl_l_spear");
      else {
        const target: SkEnemy = tg, s = this.ls(n), x = target.obj.position.x, z = target.obj.position.z, y = this.gy(x, z);
        v.circle(x, y, z, 6, P.c, { hot: P.hot, life: 0.95, spin: -6, int: 2.4 });
        const grp = new THREE.Group(); const mats: ReturnType<Vfx["fresMesh"]>["entry"][] = [];
        const part = (sx: number, sy: number, sz: number, yy: number, col: number) => { const m = v.fresMesh(v.geo.crystal, col, 0xffc0c8, 0.85, 2.4); m.mesh.scale.set(sx, sy, sz); m.mesh.position.y = yy; grp.add(m.mesh); mats.push(m.entry); };
        part(0.55, 7, 0.55, 7, 0xc4183a); part(1.5, 2.2, 0.3, 2.2, 0xff2a4a); part(0.3, 2.2, 1.5, 2.2, 0xff2a4a);
        grp.position.set(x, y + 50, z);
        v.add(grp, 1.0, (k) => {
          const q = Math.min(1, Math.max(0, (k - 0.25) / 0.3)); grp.position.y = y + 50 * (1 - q * q) - 1.2 * q; grp.rotation.y += 0.2;
          const out = k > 0.8 ? 1 - (k - 0.8) / 0.2 : 1; for (const m of mats) m.mat.uniforms.uT.value = out;
          if (q < 1) v.streak(x, grp.position.y + 6, z, 0, -1, 0, 12, 1.4, 0xff2a4a, 0.2, 0xffc0c8);
        }, mats);
        this.after(0.55, () => {
          if (target.hp > 0) this.h.hit(target, this.dm(780 * s) + (target.isBoss ? target.maxHp * 0.03 * n : 0), 0, 0);
          this.boom(x, z, 7.5, this.dm(320 * s), [P.c, P.hot, P.deep], { shake: 0.7, smoke: false });
          this.bloodBurst(x, y + 1, z, 40, 16); v.pillar(x, y, z, 2.2, 30, P.c, { hot: P.hot, life: 0.7, int: 3 }); v.decal(x, y, z, 5, 0x7a0a1e, 0xff2a4a, 3);
          for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; this.shoot("lance", x + Math.sin(a), z + Math.cos(a), Math.sin(a), Math.cos(a), { speed: 30, life: 0.9, r: 0.9, dmg: this.dm(110 * s), pierce: 6, knock: 5, size: 0.45, onHit: (_e, sh) => this.bloodBurst(sh.x, this.gy(sh.x, sh.z) + 1.1, sh.z, 4, 5) }); }
          this.h.heal(this.h.maxHp() * 0.05);
        });
        this.h.anim("skill"); this.h.sfx(200, 0.5, "sawtooth", 0.06); this.h.sfx(1400, 0.3, "sine", 0.04);
      }
    }
  }

  // ========================= 차원파쇄자 =========================
  private upRift(dt: number, px: number, py: number, pz: number) {
    const v = this.h.vfx, P = this.P;
    let n = this.L("ri_blade");
    if (n && this.tick("ri_blade", 4 - 0.3 * n, dt)) {
      const t = this.aim(30); if (!t.e) this.retry("ri_blade");
      else {
        const len = 18, ex = px + t.dx * len, ez = pz + t.dz * len;
        const a = new THREE.Vector3(px + t.dx, py + 1.2, pz + t.dz), b = new THREE.Vector3(ex, this.gy(ex, ez) + 1.2, ez);
        v.slash(px, py + 1.2, pz, Math.atan2(t.dx, t.dz), { radius: 4, arc: 2.6, color: P.c, hot: P.hot, life: 0.3, tilt: rnd(-0.5, 0.5), int: 3 });
        v.ribbon([a, b], 3.4, P.c, { hot: 0xffffff, life: 0.4, int: 3, rep: 4, taper: true, body: 0.15 }); v.ribbon([a, b], 0.6, 0xffffff, { life: 0.5, int: 4, rep: 2 });
        this.after(0.14, () => v.ribbon([a, b], 5.5, P.deep, { hot: P.c, life: 0.45, int: 1.6, rep: 7, taper: true }));
        for (let i = 0; i < 16; i++) { const k = Math.random(); v.emit(a.x + (b.x - a.x) * k, a.y + rnd(-0.5, 0.8), a.z + (b.z - a.z) * k, rnd(-3, 3), rnd(0, 5), rnd(-3, 3), { tex: TEX_FLARE, life: rnd(0.3, 0.7), size: rnd(0.3, 0.7), size1: 0.03, color: 0xffffff, color1: P.c, hdr: 2.6, spin: rnd(-5, 5) }); }
        this.line(px, pz, t.dx, t.dz, len, 3.4, this.dm(40 + 16 * n), 6);
        this.h.addRift(ex, ez); this.h.shake(0.25); this.h.sfx(1300, 0.12, "square", 0.04); this.h.sfx(100, 0.25, "sawtooth", 0.05);
      }
    }
    n = this.L("ri_storm");
    if (n && this.tick("ri_storm", 8 - 0.6 * n, dt)) {
      if (!this.near(16)) this.retry("ri_storm");
      else {
        const cnt = 5 + 2 * n, d = this.dm(28 + 11 * n);
        for (let i = 0; i < cnt; i++) this.after(i * 0.1, () => {
          const q = this.h.player.position; const t = this.randoms(13, 1)[0]; const a0 = rnd(0, TAU), r0 = rnd(2, 11);
          const x = t ? t.obj.position.x : q.x + Math.cos(a0) * r0, z = t ? t.obj.position.z : q.z + Math.sin(a0) * r0, y = this.gy(x, z) + 1.2; const yaw = rnd(0, TAU);
          v.slash(x - Math.sin(yaw) * 2, y, z - Math.cos(yaw) * 2, yaw, { radius: 3.6, arc: 2.4, color: P.c, hot: 0xffffff, life: 0.26, tilt: rnd(-1.2, 1.2), int: 3, sparks: 6 });
          const o = new THREE.Vector3(Math.cos(yaw) * 4.2, rnd(-0.6, 0.6), -Math.sin(yaw) * 4.2);
          v.ribbon([new THREE.Vector3(x, y, z).sub(o), new THREE.Vector3(x, y, z).add(o)], 0.5, 0xffffff, { hot: 0xffffff, life: 0.32, int: 3.4, taper: true });
          this.area(x, z, 3, d, 5); this.h.sfx(900 + Math.random() * 600, 0.05, "square", 0.03);
        });
        this.h.shake(0.2);
      }
    }
    n = this.L("ri_void");
    if (n && this.tick("ri_void", 9 - 0.6 * n, dt)) {
      const c = this.cluster(30); if (!c) this.retry("ri_void");
      else {
        const r = 9 + 0.6 * n, y = this.gy(c.x, c.z), d = this.dm(9 + 4 * n), L = n;
        const core = v.fresMesh(v.geo.sphere, 0x08010f, P.c, 1, 2.4); core.mesh.position.set(c.x, y + 1.8, c.z);
        v.add(core.mesh, 2.5, (k) => { core.mesh.scale.setScalar((1.2 + Math.sin(v.time * 14) * 0.12) * Math.min(1, k * 8) * (k > 0.92 ? (1 - k) / 0.08 : 1)); }, [core.entry]);
        v.circle(c.x, y, c.z, r * 0.62, P.c, { hot: P.hot, life: 2.6, spin: 4.5, int: 1.8 });
        this.zone(c.x, c.z, r, 2.5, 0.4, {
          upd: (zn, ddt) => {
            for (let i = 0; i < 5; i++) { const a = rnd(0, TAU), q = rnd(0.35, 1) * zn.r; v.emit(zn.x + Math.cos(a) * q, y + 1.8 + rnd(-1.5, 2.5), zn.z + Math.sin(a) * q, -Math.cos(a) * q * 2 - Math.sin(a) * 6, 0, -Math.sin(a) * q * 2 + Math.cos(a) * 6, { life: 0.45, size: 0.15, size1: 0.03, color: P.hot, color1: P.c, hdr: 2.4, stretch: 0.2 }); }
            v.glow(zn.x, y + 1.8, zn.z, 5.5, P.c, 1.5); v.emit(zn.x, y + 1.8, zn.z, 0, 0, 0, { tex: TEX_RING, life: 0.08, size: 3.4, color: P.hot, hdr: 2, rot: v.time * 5 });
            for (const e of this.h.enemies()) { if (e.isBoss) continue; const dx = zn.x - e.obj.position.x, dz = zn.z - e.obj.position.z, l = Math.hypot(dx, dz); if (l > zn.r || l < 0.8) continue; const st = Math.min(l - 0.6, 8 * ddt); e.obj.position.x += dx / l * st; e.obj.position.z += dz / l * st; }
          },
          tick: (zn) => this.area(zn.x, zn.z, zn.r * 0.6, d, 0, undefined, true),
          end: (zn) => { this.boom(zn.x, zn.z, 6, this.dm(50 + 20 * L), [P.c, 0xffffff, P.deep], { smoke: false, shake: 0.5 }); v.shockwave(zn.x, y, zn.z, 10, 0xffffff, { life: 0.6 }); },
        });
        this.h.sfx(70, 1.6, "sawtooth", 0.05);
      }
    }
    // ----- 전설 ----- (균열의 지배자는 mods 로만 작동)
    n = this.L("ri_l_end"); // 종말의 일섬: 화면 전체 참격 + 체력 절반 이하 즉시 소멸
    if (n && this.tick("ri_l_end", 9.5 - n, dt)) {
      if (!this.near(42)) this.retry("ri_l_end");
      else {
        const d = this.dm(540 * this.ls(n)), R = 44, y = py + 1.3, base = rnd(0, TAU);
        this.h.anim("skill");
        v.slash(px, y, pz, this.h.angle(), { radius: 7, arc: 5.6, color: P.c, hot: 0xffffff, life: 0.4, int: 3.4, sparks: 20 });
        for (let k = 0; k < 3; k++) this.after(k * 0.07, () => {
          const a = base + k * 1.05 + rnd(-0.15, 0.15), ox = Math.cos(a) * R, oz = Math.sin(a) * R, off = rnd(-4, 4);
          const A = new THREE.Vector3(px - ox - oz * off * 0.05, y + rnd(-0.4, 1.4), pz - oz + ox * off * 0.05), B = new THREE.Vector3(px + ox, y + rnd(-0.4, 1.4), pz + oz);
          v.ribbon([A, B], 5, P.c, { hot: 0xffffff, life: 0.5, int: 3.2, rep: 6, taper: true, body: 0.15 }); v.ribbon([A, B], 0.9, 0xffffff, { life: 0.6, int: 4.5, rep: 2 });
          this.after(0.16, () => v.ribbon([A, B], 9, P.deep, { hot: P.c, life: 0.5, int: 1.6, rep: 9, taper: true }));
          this.h.sfx(1500 + k * 300, 0.1, "square", 0.04);
        });
        this.after(0.3, () => {
          v.flash(px, y + 2, pz, 0xffffff, 240, 70, 0.4); v.shockwave(px, this.gy(px, pz), pz, R, 0xffffff, { hot: P.c, life: 0.7, int: 2.4 });
          let shown = 0;
          for (const e of [...this.h.enemies()]) {
            const dx = e.obj.position.x - px, dz = e.obj.position.z - pz; if (dx * dx + dz * dz > R * R) continue;
            const q = e.obj.position; if (shown++ < 36) { v.slash(q.x, q.y + 1, q.z, rnd(0, TAU), { radius: 2.2 + e.radius, arc: 2.6, color: P.c, hot: 0xffffff, life: 0.24, tilt: rnd(-1.2, 1.2), int: 3, sparks: 4 }); }
            this.h.hit(e, d, 0, 0, shown > 14);
            if (!e.isBoss && e.hp > 0 && e.hp <= e.maxHp * 0.5) this.h.hit(e, e.maxHp * 20 + 99999, 0, 0, true); // 처형
          }
          this.h.addRift(px + rnd(-6, 6), pz + rnd(-6, 6)); this.h.shake(1); this.h.sfx(55, 0.8, "sawtooth", 0.09);
        });
      }
    }
    n = this.L("ri_l_hole"); // 초거대 특이점
    if (n && this.tick("ri_l_hole", 15 - 2 * n, dt)) {
      const c = this.cluster(34); if (!c) this.retry("ri_l_hole");
      else {
        const s = this.ls(n); this.h.anim("skill");
        this.singularity(c.x, c.z, 20, 4, 14, this.dm(88 * s), 14, this.dm(1650 * s), 3.2);
        v.circle(c.x, this.gy(c.x, c.z), c.z, 20, P.c, { hot: 0xffffff, life: 4.1, spin: -2, int: 1.6 });
        this.h.shake(0.4); this.h.sfx(50, 3.6, "sawtooth", 0.07); this.h.sfx(400, 0.4, "sine", 0.05);
      }
    }
  }

  // ----- 엔진 훅 -----
  /** 기본 무기 발사 시 */
  onFire(dx: number, dz: number) {
    const n = this.L("so_burst");
    if (n && Math.random() < 0.12 * n) { this.after(0.07, () => this.h.refire(dx, dz)); this.after(0.14, () => this.h.refire(dx, dz)); }
    if (this.L("so_l_minigun")) { // 미니건 폭주: 매 사격마다 좌우로 2발 추가 난사
      const a = Math.atan2(dx, dz);
      for (const [i, sgn] of [[1, -1], [2, 1]] as [number, number][]) this.after(0.035 * i, () => { const b = a + sgn * rnd(0.03, 0.14); this.h.refire(Math.sin(b), Math.cos(b)); });
    }
  }
  /** 기본 투사체가 적에 명중 */
  onProjectileHit(x: number, z: number, e: SkEnemy, dmg: number, isArrow: boolean, vx: number, vz: number) {
    if (!isArrow) return;
    let n = this.L("ar_split");
    if (n && Math.random() < 0.2 * n) {
      const base = Math.atan2(vx, vz);
      for (const s of [-0.6, 0.6]) { const a = base + s; const sh = this.shoot("arrow", x, z, Math.sin(a), Math.cos(a), { speed: 28, life: 0.55, r: 0.5, dmg: dmg * 0.5, pierce: 0, knock: 4 }); sh.hit.add(e.id); }
    }
    n = this.L("ar_explosive");
    if (n && Math.random() < 0.1 + 0.06 * n) this.boom(x, z, 3 + 0.2 * n, this.dm(20 + 10 * n), [0xffa63a, 0xfff0b8, 0xd43a0a], { shake: 0.08, smoke: false });
    n = this.L("ar_l_deadeye"); // 신궁의 경지: 모든 화살이 명중 시 폭발
    if (n) { this.h.vfx.explosion(x, this.gy(x, z) + 0.6, z, 3.2, GOLD, 0xffffff, { deep: this.P.deep, smoke: false, decal: false }); this.area(x, z, 3.2, this.dm(46 * this.ls(n)), 5, undefined, true); }
  }
  /** 피해 계산 전 보정 */
  modifyDamage(e: SkEnemy, d: number): number {
    const n = this.L("fr_shatter"); if (n && (e.slow > 0 || e.stun > 0)) d *= 1 + 0.1 * n;
    if (this.ability === "chrono" && e.stun > 0) d *= 1 + 0.06 * this.L("ch_stop");
    const w = this.L("ch_l_world"); if (w && e.stun > 0) d *= 1.75 + 0.25 * w; // 정지된 세계: 멈춘 적에게 피해 2배~
    return d;
  }
  /** 피해 적용 후 (quiet 피해는 호출되지 않음) */
  onHit(e: SkEnemy, d: number) {
    let n = this.L("py_ignite");
    if (n) { e.burn = 3; e.burnDps = this.dm(3 + 2 * n); }
    n = this.L("ch_echo");
    if (n && !this.inEcho && Math.random() < 0.1 * n) this.after(0.5, () => {
      if (e.hp <= 0) return; const q = e.obj.position, v = this.h.vfx;
      v.emit(q.x, q.y + 1, q.z, 0, 0, 0, { tex: TEX_RING, life: 0.25, size: 3.4, size1: 0.4, color: this.P.c, hdr: 2.2 }); v.hit(q.x, q.y + 1, q.z, this.P.c, 1.3, this.P.hot);
      this.inEcho = true; this.h.hit(e, d * 0.6, 0, 0, true); this.inEcho = false;
    });
    n = this.L("ch_l_paradox"); // 시간 역설: 모든 공격이 두 번 더 적중
    if (n && !this.inEcho) for (const delay of [0.22, 0.44]) this.after(delay, () => {
      if (e.hp <= 0) return; const q = e.obj.position, v = this.h.vfx;
      if (Math.random() < 0.45) { v.emit(q.x + rnd(-0.5, 0.5), q.y + 1 + rnd(-0.3, 0.5), q.z + rnd(-0.5, 0.5), 0, 0, 0, { tex: TEX_RING, life: 0.22, size: 2.8, size1: 0.3, color: GOLD, color1: this.P.c, hdr: 2.2 }); v.hit(q.x, q.y + 1, q.z, GOLD, 1.1, 0xffffff); }
      this.inEcho = true; this.h.hit(e, d * (0.5 + 0.1 * n), 0, 0, true); this.inEcho = false;
    });
    n = this.L("bl_l_lord"); // 불사의 진조: 모든 타격이 체력 흡수
    if (n) this.h.heal(0.3 + 0.25 * n);
  }
  // ========================= 추가 전설(캐릭터당 3종) =========================
  private blades: { mesh: THREE.Mesh; fx: ReturnType<Vfx["add"]> }[] = []; private bladeAng = 0;
  private swarm: { x: number; z: number } | null = null;
  private buildBlades() {
    const v = this.h.vfx; for (const b of this.blades) v.kill(b.fx); this.blades = [];
    for (let i = 0; i < 6; i++) { const m = v.fresMesh(v.geo.crystal, this.P.c, 0xffffff, 0.85, 2.2); m.mesh.scale.set(0.32, 0.1, 2.3); this.blades.push({ mesh: m.mesh, fx: v.add(m.mesh, 1e9, undefined, [m.entry]) }); }
  }
  /** 고리(반지름 r, 두께 w) 위의 적에게만 피해 */
  private ringHit(x: number, z: number, r: number, w: number, dmg: number, knock: number) {
    const arr = this.h.enemies();
    for (let i = arr.length - 1; i >= 0; i--) { const e = arr[i]; if (!e) continue; const dx = e.obj.position.x - x, dz = e.obj.position.z - z, d = Math.hypot(dx, dz) || 1; if (Math.abs(d - r) > w + e.radius) continue; this.h.hit(e, dmg, dx / d * knock, dz / d * knock); }
  }
  private alive(e: SkEnemy) { return this.h.enemies().includes(e) && e.hp > 0; }
  private upLegendsX(dt: number, px: number, py: number, pz: number, gy: number) {
    const v = this.h.vfx, P = this.P, col = this.pal3(); let n = 0;
    const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    switch (this.ability) {
      // ───────────── 수습 기사 ─────────────
      case "knight": {
        n = this.L("kn_l_valkyrie"); // 발키리 강하
        if (n && this.tick("kn_l_valkyrie", 12 - 1.5 * n, dt)) {
          const c = this.cluster(32); if (!c) this.retry("kn_l_valkyrie");
          else {
            const s = this.ls(n), cy = this.gy(c.x, c.z);
            v.pillar(px, gy, pz, 1.6, 34, GOLD, { hot: 0xffffff, life: 0.6, int: 2.6 });
            for (let i = 0; i < 36; i++) { const side = i % 2 ? 1 : -1, a = rnd(0.15, 1.25), sp = rnd(7, 13); v.emit(px, py + 1.8, pz, side * Math.cos(a) * sp, Math.sin(a) * sp, rnd(-2.5, 2.5), { life: rnd(0.55, 0.95), size: 0.5, size1: 0.1, color: 0xffffff, color1: GOLD, hdr: 2.4, drag: 2.2, stretch: 0.4, spin: rnd(-6, 6) }); }
            v.circle(c.x, cy, c.z, 10, GOLD, { hot: 0xffffff, life: 0.95, spin: 4, int: 2.4 }); v.circle(c.x, cy, c.z, 5, P.c, { hot: 0xffffff, life: 0.95, spin: -6, int: 2 });
            this.h.anim("skill"); this.h.invuln(1); this.h.sfx(520, 0.4, "triangle", 0.05); this.h.sfx(780, 0.5, "sine", 0.04);
            this.fall(c.x, c.z, 0.7, [0, 44, 0], 1.7, [GOLD, 0xffffff, P.c], () => {
              this.boom(c.x, c.z, 9, this.dm(560 * s), [GOLD, 0xffffff, P.deep], { shake: 0.9, knock: 22 });
              v.pillar(c.x, cy, c.z, 3.4, 40, GOLD, { hot: 0xffffff, life: 0.9, int: 3 }); v.flash(c.x, cy + 3, c.z, GOLD, 120, 34, 0.6);
              for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // 십자 성광
                v.ribbon([V3(c.x, cy + 0.5, c.z), V3(c.x + dx * 18, this.gy(c.x + dx * 18, c.z + dz * 18) + 0.5, c.z + dz * 18)], 2.6, GOLD, { hot: 0xffffff, life: 0.55, int: 3, body: 0.3 });
                this.line(c.x, c.z, dx, dz, 18, 3.2, this.dm(260 * s), 16);
              }
              for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + Math.PI / 8; this.shoot("wave", c.x, c.z, Math.sin(a), Math.cos(a), { speed: 26, life: 0.75, r: 2.6, dmg: this.dm(170 * s), pierce: 999, knock: 8, color: GOLD, hot: 0xffffff }); }
              for (let k = 0; k < 3; k++) this.after(k * 0.1, () => v.shockwave(c.x, cy, c.z, 10 + k * 7, k === 1 ? 0xffffff : GOLD, { hot: 0xffffff, life: 0.7, int: 2.6 }));
            });
          }
        }
        n = this.L("kn_l_pillars"); // 성역의 열두 기둥
        if (n && this.tick("kn_l_pillars", 10 - n, dt)) {
          if (!this.near(16)) this.retry("kn_l_pillars");
          else {
            const s = this.ls(n), R = 9.5, d = this.dm(170 * s);
            this.h.anim("skill"); v.circle(px, gy, pz, R + 1.5, P.c, { hot: 0xffffff, life: 1.4, spin: -2, int: 2 });
            for (let k = 0; k < 12; k++) this.after(k * 0.075, () => {
              const q = this.h.player.position, a = (k / 12) * TAU, x = q.x + Math.cos(a) * R, z = q.z + Math.sin(a) * R, y = this.gy(x, z);
              v.pillar(x, y, z, 1.5, 28, k % 3 ? P.c : GOLD, { hot: 0xffffff, life: 0.75, int: 2.8 }); v.shockwave(x, y, z, 4, P.c, { hot: 0xffffff, life: 0.4, int: 2.2 });
              v.burst(x, y + 1, z, P.c, 8, 8, 0xffffff); this.area(x, z, 3.3, d, 6); this.h.sfx(620 + k * 35, 0.08, "triangle", 0.03);
            });
            this.after(1.15, () => {
              const q = this.h.player.position, y = this.gy(q.x, q.z);
              for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; v.ribbon([V3(q.x + Math.cos(a) * R, y + 6, q.z + Math.sin(a) * R), V3(q.x, y + 1.5, q.z)], 0.9, GOLD, { hot: 0xffffff, life: 0.35, int: 3 }); }
              this.boom(q.x, q.z, R + 1, this.dm(520 * s), [P.c, 0xffffff, P.deep], { shake: 0.8, knock: 20, smoke: false });
              v.pillar(q.x, y, q.z, 4.2, 46, 0xffffff, { hot: GOLD, life: 0.8, int: 2.6 }); v.flash(q.x, y + 3, q.z, P.c, 100, 30, 0.5);
            });
          }
        }
        n = this.L("kn_l_blades"); // 성검 호위진(상시 회전)
        if (n) {
          if (!this.blades.length) this.buildBlades();
          const s = this.ls(n), R = 4.4 + 0.4 * n, spd = 3.4 * (this.evolved("kn_l_blades") ? 1.35 : 1) * (this.transcended("kn_l_blades") ? 1.25 : 1);
          this.bladeAng += dt * spd;
          const pos: [number, number][] = [];
          for (let i = 0; i < this.blades.length; i++) {
            const a = this.bladeAng + (i / this.blades.length) * TAU, x = px + Math.cos(a) * R, z = pz + Math.sin(a) * R; pos.push([x, z]);
            const m = this.blades[i].mesh; m.position.set(x, py + 1.3 + Math.sin(this.bladeAng * 2 + i) * 0.22, z); m.rotation.set(0, -a, 0.35);
            if (Math.random() < 0.6) v.emit(x, py + 1.3, z, 0, 0.4, 0, { life: 0.32, size: 0.45, size1: 0.05, color: 0xffffff, color1: P.c, hdr: 2.2 });
          }
          if (this.tick("kn_l_blades", 0.3, dt)) for (const [x, z] of pos) this.area(x, z, 1.7, this.dm(60 * s), 5);
        }
        break;
      }
      // ───────────── 군인 ─────────────
      case "skiskel": {
        n = this.L("so_l_artillery"); // 포병 일제 사격
        if (n && this.tick("so_l_artillery", 13 - 1.5 * n, dt)) {
          const c = this.cluster(42); if (!c) this.retry("so_l_artillery");
          else {
            const s = this.ls(n), dx0 = c.x - px, dz0 = c.z - pz, l = Math.hypot(dx0, dz0) || 1, ux = dx0 / l, uz = dz0 / l, vx = uz, vz = -ux;
            this.h.sfx(1200, 0.08, "square", 0.04); this.after(0.12, () => this.h.sfx(1200, 0.08, "square", 0.04)); // 무전 신호
            v.flash(px, py + 2, pz, P.c, 40, 14, 0.3);
            for (let row = 0; row < 3; row++) for (let k = 0; k < 9; k++) {
              const along = Math.max(4, l - 12) + k * 3.4, o = (row - 1) * 4.6;
              const x = px + ux * along + vx * o + rnd(-1, 1), z = pz + uz * along + vz * o + rnd(-1, 1);
              this.after(0.55 + k * 0.11 + row * 0.04, () => {
                v.circle(x, this.gy(x, z), z, 3.4, P.c, { hot: P.hot, life: 0.5, spin: 3, int: 1.6 });
                this.fall(x, z, 0.45, [rnd(-5, 5), 55, rnd(-5, 5)], 0.75, col, () => this.boom(x, z, 4.4, this.dm(165 * s), col, { shake: 0.14, smoke: k % 2 === 0 }));
              });
            }
          }
        }
        n = this.L("so_l_railgun"); // 전술 레일건
        if (n && this.tick("so_l_railgun", 9 - n, dt)) {
          const t = this.aim(55); if (!t.e) this.retry("so_l_railgun");
          else {
            const s = this.ls(n), dx = t.dx, dz = t.dz;
            this.h.anim("skill"); this.h.sfx(200, 0.7, "sawtooth", 0.04); this.h.sfx(1400, 0.7, "sine", 0.025);
            for (let i = 0; i < 14; i++) this.after(i * 0.05, () => { // 전자기 충전: 사방에서 모여드는 섬광
              const q = this.h.player.position, a = rnd(0, TAU), r = rnd(3, 6), tx = q.x + dx * 1.2, tz = q.z + dz * 1.2, ty = q.y + 1.3;
              v.lightning(V3(tx + Math.cos(a) * r, ty + rnd(-1, 2), tz + Math.sin(a) * r), V3(tx, ty, tz), P.c, { width: 0.18, jag: 0.4, branches: 0, life: 0.1 });
              v.glow(tx, ty, tz, 1 + i * 0.12, P.hot, 2.4);
            });
            this.after(0.75, () => {
              this.megaBeam(dx, dz, 64, 3, this.dm(780 * s), [P.c, 0xffffff, P.deep], { pillars: true, knock: 32 });
              const q = this.h.player.position;
              for (let i = 1; i <= 6; i++) this.after(i * 0.05, () => { const x = q.x + dx * i * 10, z = q.z + dz * i * 10; this.boom(x, z, 4, this.dm(140 * s), col, { shake: 0.15, smoke: false }); });
            });
          }
        }
        n = this.L("so_l_drones"); // 자폭 드론 편대
        if (n && this.tick("so_l_drones", 11 - n, dt)) {
          if (!this.near(38)) this.retry("so_l_drones");
          else {
            const s = this.ls(n); this.h.sfx(300, 0.5, "sawtooth", 0.03);
            for (let i = 0; i < 8; i++) this.after(i * 0.08, () => {
              const q = this.h.player.position, a = (i / 8) * TAU;
              this.shoot("drone", q.x, q.z, Math.sin(a), Math.cos(a), { speed: 17, life: 3.2, r: 1.2, dmg: this.dm(60 * s), pierce: 0, home: 6, knock: 5, h: 2.4, color: P.c, hot: P.hot,
                onEnd: (sh) => { this.boom(sh.x, sh.z, 4.6, this.dm(240 * s), col, { shake: 0.16, smoke: false }); v.flash(sh.x, this.gy(sh.x, sh.z) + 2, sh.z, P.c, 40, 14, 0.25); } });
            });
          }
        }
        break;
      }
      // ───────────── 견습 궁수 ─────────────
      case "archer": {
        n = this.L("ar_l_sky"); // 천공 낙화살
        if (n && this.tick("ar_l_sky", 10 - n, dt)) {
          const c = this.cluster(42); if (!c) this.retry("ar_l_sky");
          else {
            const s = this.ls(n), R = 13, y = this.gy(c.x, c.z);
            this.h.anim("attack"); v.ribbon([V3(px, py + 1.6, pz), V3(px, py + 34, pz)], 0.6, GOLD, { hot: 0xffffff, life: 0.4, int: 3 });
            v.circle(c.x, y, c.z, R, P.c, { hot: GOLD, life: 2, spin: 1.5, int: 1.8 });
            this.after(0.35, () => v.burst(c.x, y + 26, c.z, GOLD, 30, 14, 0xffffff));
            for (let i = 0; i < 48; i++) this.after(0.5 + i * 0.026, () => {
              const a = rnd(0, TAU), d = Math.sqrt(Math.random()) * R, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, yy = this.gy(x, z);
              v.emit(x - 1.2, yy + 18, z, 6, -80, 0, { life: 0.22, size: 0.5, size1: 0.3, color: 0xffffff, color1: i % 3 ? P.c : GOLD, hdr: 2.6, stretch: 2.6 });
              this.after(0.22, () => { v.hit(x, yy + 0.4, z, P.c, 0.8, 0xffffff); this.area(x, z, 2, this.dm(52 * s), 3, undefined, i % 3 !== 0); });
            });
          }
        }
        n = this.L("ar_l_tempest"); // 폭풍의 화살진
        if (n && this.tick("ar_l_tempest", 9 - n, dt)) {
          if (!this.near(28)) this.retry("ar_l_tempest");
          else {
            const s = this.ls(n), ox = px, oz = pz; this.h.anim("attack"); this.h.sfx(260, 1, "sawtooth", 0.03);
            for (let k = 0; k < 3; k++) {
              this.zone(ox, oz, 3.8, 2.8, 0.2, {
                data: { a: (k / 3) * TAU, r: 1 },
                upd: (zn, ddt) => {
                  const D = zn.data!; D.r += ddt * 8; D.a += ddt * 2.3; zn.x = ox + Math.cos(D.a) * D.r; zn.z = oz + Math.sin(D.a) * D.r;
                  const y = this.gy(zn.x, zn.z);
                  for (let j = 0; j < 5; j++) { const b = rnd(0, TAU), h = rnd(0, 6), rr = 0.8 + h * 0.45; v.emit(zn.x + Math.cos(b) * rr, y + h, zn.z + Math.sin(b) * rr, -Math.sin(b) * 9, 3, Math.cos(b) * 9, { life: 0.35, size: 0.3, size1: 0.05, color: j % 2 ? 0xffffff : P.c, color1: GOLD, hdr: 2, stretch: 0.5 }); }
                  for (const e of this.h.enemies()) { if (e.isBoss) continue; const dx = zn.x - e.obj.position.x, dz = zn.z - e.obj.position.z, l = Math.hypot(dx, dz); if (l > 6 || l < 0.6) continue; const st = Math.min(l - 0.5, 9 * ddt); e.obj.position.x += dx / l * st; e.obj.position.z += dz / l * st; }
                },
                tick: (zn) => { this.area(zn.x, zn.z, 3.8, this.dm(72 * s), 0, undefined, true); v.shockwave(zn.x, this.gy(zn.x, zn.z), zn.z, 3.6, P.c, { hot: 0xffffff, life: 0.25, int: 1.6 }); },
                end: (zn) => this.boom(zn.x, zn.z, 5, this.dm(200 * s), [P.c, 0xffffff, P.deep], { smoke: false, shake: 0.2 }),
              });
            }
          }
        }
        n = this.L("ar_l_hunt"); // 사냥꾼의 표식
        if (n && this.tick("ar_l_hunt", 11 - n, dt)) {
          const ts = this.randoms(46, 80).sort((a, b) => b.hp - a.hp).slice(0, 5); if (!ts.length) this.retry("ar_l_hunt");
          else {
            const s = this.ls(n); this.h.sfx(880, 0.3, "triangle", 0.04);
            ts.forEach((t, i) => {
              const q = t.obj.position; v.circle(q.x, this.gy(q.x, q.z), q.z, t.radius + 2, 0xff4a3a, { hot: GOLD, life: 1.05 + i * 0.1, spin: 5, int: 2.4 });
              this.after(1 + i * 0.1, () => {
                if (!this.alive(t)) return; const x = t.obj.position.x, z = t.obj.position.z, y = this.gy(x, z);
                v.ribbon([V3(x + 2, y + 30, z - 1), V3(x, y + 0.6, z)], 1, GOLD, { hot: 0xffffff, life: 0.3, int: 3.4 });
                v.pillar(x, y, z, 0.9, 20, GOLD, { hot: 0xffffff, life: 0.5, int: 3 }); v.shockwave(x, y, z, 5, GOLD, { hot: 0xffffff, life: 0.45 });
                const execute = !t.isBoss && t.hp < t.maxHp * 0.25;
                const dmg = execute ? t.hp + 1 : this.dm(620 * s) * (1 + (1 - t.hp / t.maxHp));
                this.h.hit(t, dmg, 0, 0); this.area(x, z, 3.2, this.dm(130 * s), 6);
                if (execute) v.burst(x, y + 1.2, z, 0xff4a3a, 20, 10, GOLD);
                this.h.sfx(1300 - i * 80, 0.12, "square", 0.04);
              });
            });
          }
        }
        break;
      }
      // ───────────── 빙설의 소환사 ─────────────
      case "frost": {
        const freeze = (e: SkEnemy, t: number) => { if (e.isBoss) e.slow = Math.max(e.slow, t); else e.stun = Math.max(e.stun, t); };
        n = this.L("fr_l_glacier"); // 빙하 붕괴
        if (n && this.tick("fr_l_glacier", 10 - n, dt)) {
          const t = this.aim(40); if (!t.e) this.retry("fr_l_glacier");
          else {
            const s = this.ls(n), ux = t.dx, uz = t.dz, ox = px, oz = pz, pts: [number, number][] = [];
            this.h.anim("skill"); this.h.sfx(90, 0.8, "sawtooth", 0.05);
            for (let k = 0; k < 14; k++) {
              const d = 3 + k * 2.5, x = ox + ux * d, z = oz + uz * d; pts.push([x, z]);
              this.after(k * 0.04, () => {
                const y = this.gy(x, z);
                v.spike(x, y, z, 6 + rnd(0, 3), 1.7, P.c, P.hot, { life: 1.7 }); v.spike(x + uz * 1.8, y, z - ux * 1.8, 3.5, 1, P.c, P.hot, { life: 1.6, tiltX: -0.3 }); v.spike(x - uz * 1.8, y, z + ux * 1.8, 3.5, 1, P.c, P.hot, { life: 1.6, tiltX: 0.3 });
                this.area(x, z, 2.8, this.dm(150 * s), 10, (e) => freeze(e, 1.8)); if (k % 3 === 0) this.h.shake(0.12);
              });
            }
            this.after(1.5, () => { // 붕괴
              for (const [x, z] of pts) { const y = this.gy(x, z); this.iceBurst(x, y + 2, z, 8, 9); v.shockwave(x, y, z, 3.6, P.c, { hot: 0xffffff, life: 0.4 }); this.area(x, z, 3.2, this.dm(240 * s), 12); }
              this.h.shake(0.6); this.h.sfx(70, 0.6, "sawtooth", 0.08);
            });
          }
        }
        n = this.L("fr_l_aurora"); // 오로라 장막
        if (n && this.tick("fr_l_aurora", 12 - n, dt)) {
          if (!this.near(20)) this.retry("fr_l_aurora");
          else {
            const s = this.ls(n), R = 18, cx = px, cz = pz;
            for (let band = 0; band < 3; band++) { // 하늘의 오로라 띠
              // 카메라 높이(15~25)와 겹치지 않게 낮게 — 겹치면 화면 전체가 하얗게 덮인다
              const pts: THREE.Vector3[] = []; for (let i = 0; i <= 40; i++) { const a = (i / 40) * TAU; pts.push(V3(cx + Math.cos(a) * (R - band * 2.5), py + 6.5 + band * 1.2 + Math.sin(a * 5 + band) * 0.8, cz + Math.sin(a) * (R - band * 2.5))); }
              v.ribbon(pts, 2.4 - band * 0.5, [0x7affc8, 0xb28cff, 0x8fdcff][band], { hot: 0xffffff, life: 2.6, int: 0.9, body: 0.4 });
            }
            for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R; v.ribbon([V3(x, py + 7, z), V3(x, this.gy(x, z) + 0.3, z)], 1.1, i % 2 ? 0x7affc8 : 0xb28cff, { hot: 0xffffff, life: 2.4, int: 0.8, body: 0.35 }); }
            v.circle(cx, gy, cz, R, P.c, { hot: 0xffffff, life: 2.6, spin: 1, int: 1.8 });
            this.area(cx, cz, R, this.dm(280 * s), 4, (e) => freeze(e, 2.4));
            this.zone(cx, cz, R, 2.4, 0.4, { tick: (zn) => this.area(zn.x, zn.z, zn.r, this.dm(42 * s), 0, undefined, true), upd: () => { for (let j = 0; j < 4; j++) { const a = rnd(0, TAU), d = rnd(0, R); v.emit(cx + Math.cos(a) * d, py + rnd(1, 7), cz + Math.sin(a) * d, 0, -2, 0, { life: 0.8, size: 0.25, size1: 0.05, color: 0xffffff, color1: 0x7affc8, hdr: 2.2 }); } } });
            this.h.shake(0.4); this.h.sfx(660, 1.2, "sine", 0.04); this.h.sfx(990, 1.4, "sine", 0.03);
          }
        }
        n = this.L("fr_l_wyrm"); // 빙룡 강림
        if (n && this.tick("fr_l_wyrm", 12 - n, dt)) {
          const c = this.cluster(36); if (!c) this.retry("fr_l_wyrm");
          else {
            const s = this.ls(n), dx0 = c.x - px, dz0 = c.z - pz, l = Math.hypot(dx0, dz0) || 1, ux = dx0 / l, uz = dz0 / l;
            const sx = px - ux * 10, sz = pz - uz * 10, ex = c.x + ux * 26, ez = c.z + uz * 26, T = 2.3, SEG = 14;
            const segs = [...Array(SEG)].map((_, i) => { const k = 1 - i / SEG; const m = v.fresMesh(v.geo.crystal, P.c, 0xffffff, 0.8, 2); m.mesh.scale.set(1.1 * k + 0.25, 0.8 * k + 0.2, 1.8 * k + 0.6); v.add(m.mesh, T + 0.3, undefined, [m.entry]); return m.mesh; });
            const hist: [number, number, number][] = [];
            this.h.anim("skill"); this.h.sfx(140, 1.6, "sawtooth", 0.04);
            this.zone(sx, sz, 3.4, T, 0.14, {
              data: { t: 0 },
              upd: (zn, ddt) => {
                const D = zn.data!; D.t += ddt; const u = Math.min(1, D.t / T);
                zn.x = sx + (ex - sx) * u + uz * Math.sin(u * TAU * 1.5) * 7; zn.z = sz + (ez - sz) * u - ux * Math.sin(u * TAU * 1.5) * 7;
                const y = this.gy(zn.x, zn.z) + 3.2 + Math.sin(u * TAU * 2) * 1.4; hist.unshift([zn.x, y, zn.z]); if (hist.length > SEG * 4) hist.pop();
                segs.forEach((m, i) => { const h = hist[Math.min(hist.length - 1, i * 3)], h2 = hist[Math.min(hist.length - 1, i * 3 + 2)]; m.position.set(h[0], h[1], h[2]); m.rotation.y = Math.atan2(h[0] - h2[0], h[2] - h2[2]); });
                for (let j = 0; j < 3; j++) v.emit(zn.x + rnd(-1, 1), y + rnd(-1, 1), zn.z + rnd(-1, 1), rnd(-2, 2), rnd(-1, 1), rnd(-2, 2), { life: 0.6, size: 0.4, size1: 0.05, color: 0xffffff, color1: P.c, hdr: 2.4 });
              },
              tick: (zn) => { this.area(zn.x, zn.z, 3.6, this.dm(120 * s), 8, (e) => freeze(e, 1.4)); v.shockwave(zn.x, this.gy(zn.x, zn.z), zn.z, 3.4, P.c, { hot: 0xffffff, life: 0.35, int: 1.6 }); },
              end: (zn) => { this.boom(zn.x, zn.z, 7, this.dm(300 * s), [P.c, 0xffffff, P.deep], { smoke: false, shake: 0.4 }); this.iceBurst(zn.x, this.gy(zn.x, zn.z) + 2, zn.z, 20, 12); },
            });
          }
        }
        break;
      }
      // ───────────── 화염술사 ─────────────
      case "pyro": {
        const burn = (s: number) => (e: SkEnemy) => { e.burn = 4; e.burnDps = Math.max(e.burnDps ?? 0, this.dm(26 * s)); };
        n = this.L("py_l_dragon"); // 화염룡 소환
        if (n && this.tick("py_l_dragon", 11 - n, dt)) {
          if (!this.near(16)) this.retry("py_l_dragon");
          else {
            const s = this.ls(n), T = 3, hist: [number, number, number][] = [];
            this.h.anim("skill"); this.h.sfx(80, 2.4, "sawtooth", 0.04);
            this.zone(px, pz, 3.4, T, 0.18, {
              data: { t: 0 },
              upd: (zn, ddt) => {
                const D = zn.data!; D.t += ddt; const q = this.h.player.position, a = (D.t / T) * TAU * 3, R = 7 + Math.sin(D.t * 5) * 1.5;
                zn.x = q.x + Math.cos(a) * R; zn.z = q.z + Math.sin(a) * R; const y = this.gy(zn.x, zn.z) + 2.6 + Math.sin(D.t * 7) * 0.8;
                hist.unshift([zn.x, y, zn.z]); if (hist.length > 30) hist.pop();
                v.glow(zn.x, y, zn.z, 3.4, P.c, 2); v.glow(zn.x, y, zn.z, 1.6, 0xffffff, 2.6);
                for (let j = 0; j < 3; j++) v.flame(zn.x + rnd(-0.6, 0.6), y + rnd(-0.4, 0.4), zn.z + rnd(-0.6, 0.6), rnd(-1, 1), rnd(1, 3), rnd(-1, 1), 1.9, P.hot, P.deep, 0.45);
                for (let i = 3; i < hist.length; i += 3) { const h = hist[i], k = 1 - i / 30; v.flame(h[0], h[1], h[2], 0, rnd(0.5, 2), 0, 1.6 * k + 0.3, i % 2 ? 0xffe9a0 : P.hot, P.deep, 0.32); }
              },
              tick: (zn) => this.area(zn.x, zn.z, 3.6, this.dm(95 * s), 6, burn(s)),
              end: () => { const q = this.h.player.position; this.boom(q.x, q.z, 10, this.dm(380 * s), col, { shake: 0.5, fn: burn(s) }); v.shockwave(q.x, this.gy(q.x, q.z), q.z, 14, P.c, { hot: 0xffffff, life: 0.7, int: 2.6 }); },
            });
          }
        }
        n = this.L("py_l_nova"); // 초신성
        if (n && this.tick("py_l_nova", 12 - n, dt)) {
          if (!this.near(18)) this.retry("py_l_nova");
          else {
            const s = this.ls(n), T = 1.3, R = 17;
            const star = v.fresMesh(v.geo.sphere, 0xffd060, 0xffffff, 0.3, 3.2);
            v.add(star.mesh, T, (k) => { const q = this.h.player.position; star.mesh.position.set(q.x, q.y + 4.5, q.z); star.mesh.scale.setScalar(0.3 + 2.2 * k * k); v.glow(q.x, q.y + 4.5, q.z, 6 + 10 * k, P.c, 1.6);
              for (let j = 0; j < 4; j++) { const a = rnd(0, TAU), b = rnd(-1, 1), d = 7; v.emit(q.x + Math.cos(a) * d, q.y + 4.5 + b * d, q.z + Math.sin(a) * d, -Math.cos(a) * d * 3, -b * d * 3, -Math.sin(a) * d * 3, { life: 0.33, size: 0.4, size1: 0.1, color: 0xffffff, color1: P.c, hdr: 2.6, stretch: 0.8 }); } }, [star.entry]);
            this.h.anim("skill"); this.h.sfx(60, 1.3, "sawtooth", 0.05); this.h.sfx(400, 1.3, "sine", 0.03);
            this.after(T, () => {
              const q = this.h.player.position, y = this.gy(q.x, q.z);
              this.boom(q.x, q.z, R, this.dm(980 * s), [P.c, 0xffffff, P.deep], { shake: 1.1, knock: 30, fn: burn(s) });
              for (let k = 0; k < 4; k++) this.after(k * 0.1, () => v.shockwave(q.x, y, q.z, R * (0.8 + k * 0.45), k % 2 ? 0xffffff : P.c, { hot: P.hot, life: 0.85, int: 2.8 }));
              v.flash(q.x, y + 4, q.z, 0xfff0c0, 180, 50, 0.8); v.pillar(q.x, y, q.z, 5, 40, P.c, { hot: 0xffffff, life: 0.9, int: 3 });
              for (let k = 0; k < 24; k++) { const a = (k / 24) * TAU; v.flame(q.x, y + 2, q.z, Math.cos(a) * 26, rnd(1, 5), Math.sin(a) * 26, 2.6, P.hot, P.deep, 0.6); }
            });
          }
        }
        n = this.L("py_l_volcano"); // 화산 분화
        if (n && this.tick("py_l_volcano", 13 - 1.5 * n, dt)) {
          const c = this.cluster(38); if (!c) this.retry("py_l_volcano");
          else {
            const s = this.ls(n), y = this.gy(c.x, c.z);
            v.circle(c.x, y, c.z, 7, P.c, { hot: P.hot, life: 0.8, spin: 3, int: 2 });
            this.after(0.6, () => {
              v.spike(c.x, y - 0.2, c.z, 7, 5.5, 0x4a2a18, P.c, { life: 3.6, tiltX: 0, tiltZ: 0, body: 0.95 }); // 화산체
              this.boom(c.x, c.z, 7, this.dm(360 * s), col, { shake: 0.8, fn: burn(s) });
              v.pillar(c.x, y + 6, c.z, 2.2, 26, P.c, { hot: 0xffffff, life: 1.4, int: 3 });
              this.h.patch(c.x, c.z, 6.5, 5, this.dm(34 * s), 0, 0xff5a1a);
              for (let i = 0; i < 20; i++) this.after(0.1 + i * 0.12, () => { // 용암탄
                const a = rnd(0, TAU), d = rnd(5, 16), tx = c.x + Math.cos(a) * d, tz = c.z + Math.sin(a) * d;
                v.circle(tx, this.gy(tx, tz), tz, 3, P.c, { hot: P.hot, life: 0.85, spin: 4, int: 1.4 });
                this.fall(tx, tz, 0.85, [0, 0, 0], 0.85, col, () => { this.boom(tx, tz, 3.8, this.dm(140 * s), col, { shake: 0.1, smoke: false, fn: burn(s) }); this.h.patch(tx, tz, 2.4, 2.5, this.dm(16 * s), 0, 0xff5a1a); }, 9, true, [c.x, y + 7, c.z]);
                if (i % 4 === 0) { v.flame(c.x, y + 7, c.z, 0, 14, 0, 3.2, P.hot, P.deep, 0.7); this.h.sfx(90, 0.2, "sawtooth", 0.04); }
              });
            });
          }
        }
        break;
      }
      // ───────────── 기계공학자 ─────────────
      case "mechanic": {
        n = this.L("me_l_mech"); // 강습 포탑 투하
        if (n && this.tick("me_l_mech", 14 - 1.5 * n, dt)) {
          const c = this.cluster(34); if (!c) this.retry("me_l_mech");
          else {
            const s = this.ls(n), y = this.gy(c.x, c.z);
            v.circle(c.x, y, c.z, 6, P.c, { hot: 0xffffff, life: 0.8, spin: 5, int: 2.2 }); this.h.sfx(1100, 0.1, "square", 0.04);
            this.fall(c.x, c.z, 0.65, [0, 60, 0], 1.4, [P.c, 0xffffff, P.deep], () => {
              this.boom(c.x, c.z, 6.5, this.dm(320 * s), [P.c, 0xffffff, P.deep], { shake: 0.6, knock: 18 });
              const dr = makeDrone(P.c, 2.4); dr.grp.position.set(c.x, y + 1.8, c.z); v.add(dr.grp, 6.2);
              const tip = new THREE.Vector3(); let yaw = 0;
              this.zone(c.x, c.z, 20, 6, 0.14, {
                upd: (_zn, ddt) => { for (const r of dr.rotors) r.rotation.y += ddt * 30; const t = this.nearest(c.x, c.z, 20); if (t) { const want = Math.atan2(t.obj.position.x - c.x, t.obj.position.z - c.z); yaw += Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)) * Math.min(1, ddt * 10); dr.grp.rotation.y = yaw; } },
                tick: () => {
                  const t = this.nearest(c.x, c.z, 20); if (!t) return; droneTip(dr, tip);
                  const q = t.obj.position, to = V3(q.x, q.y + 1, q.z);
                  for (const o of [-0.35, 0.35]) v.ribbon([tip.clone().add(V3(Math.cos(yaw) * o, 0, -Math.sin(yaw) * o)), to], 0.28, P.c, { hot: 0xffffff, life: 0.1, int: 3.2 });
                  v.hit(to.x, to.y, to.z, P.c, 0.9, 0xffffff); v.glow(tip.x, tip.y, tip.z, 1.4, P.c, 2.4);
                  this.h.hit(t, this.dm(62 * s), 0, 0); this.area(q.x, q.z, 1.8, this.dm(22 * s), 2, undefined, true);
                  if (Math.random() < 0.3) this.h.sfx(1500, 0.04, "square", 0.02);
                },
                end: () => { this.boom(c.x, c.z, 5.5, this.dm(260 * s), [P.c, 0xffffff, P.deep], { shake: 0.4, smoke: false }); },
              });
            });
          }
        }
        n = this.L("me_l_emp"); // EMP 폭풍
        if (n && this.tick("me_l_emp", 10 - n, dt)) {
          if (!this.near(20)) this.retry("me_l_emp");
          else {
            const s = this.ls(n), R = 20, ts = this.randoms(R, 10);
            this.h.anim("skill"); this.h.sfx(50, 0.8, "sawtooth", 0.07); this.h.sfx(2000, 0.3, "square", 0.03);
            for (let k = 0; k < 3; k++) this.after(k * 0.12, () => v.shockwave(px, gy, pz, R * (0.5 + k * 0.3), k === 1 ? 0xffffff : P.c, { hot: 0xffffff, life: 0.7, int: 2.8 }));
            v.circle(px, gy, pz, R, P.c, { hot: 0xffffff, life: 0.9, spin: 6, int: 2.2 }); v.flash(px, py + 2, pz, P.c, 120, 36, 0.5);
            for (const t of ts) { const q = t.obj.position; v.lightning(V3(px, py + 1.4, pz), V3(q.x, q.y + 1, q.z), P.c, { width: 0.45, branches: 2, life: 0.25 }); }
            this.area(px, pz, R, this.dm(180 * s), 6, (e) => { if (e.isBoss) e.slow = Math.max(e.slow, 1.6); else e.stun = Math.max(e.stun, 2.2); });
            this.after(0.5, () => { for (let i = 1; i < ts.length; i++) { const a = ts[i - 1], b = ts[i]; if (!this.alive(a) || !this.alive(b)) continue; v.lightning(V3(a.obj.position.x, a.obj.position.y + 1, a.obj.position.z), V3(b.obj.position.x, b.obj.position.y + 1, b.obj.position.z), 0xffffff, { width: 0.3, branches: 1, life: 0.2 }); this.h.hit(b, this.dm(130 * s), 0, 0); } this.h.sfx(1800, 0.2, "square", 0.03); });
          }
        }
        n = this.L("me_l_swarm"); // 나노 스웜(상시 추적)
        if (n) {
          const s = this.ls(n); if (!this.swarm) this.swarm = { x: px, z: pz };
          const sw = this.swarm, t = this.nearest(px, pz, 15), tx = t ? t.obj.position.x : px + Math.sin(v.time) * 2.5, tz = t ? t.obj.position.z : pz + Math.cos(v.time) * 2.5;
          const k = Math.min(1, dt * 4); sw.x += (tx - sw.x) * k; sw.z += (tz - sw.z) * k;
          const y = this.gy(sw.x, sw.z) + 1.4;
          for (let j = 0; j < 6; j++) { const a = rnd(0, TAU), r = rnd(0.5, 3.2); v.emit(sw.x + Math.cos(a) * r, y + rnd(-1, 1.4), sw.z + Math.sin(a) * r, -Math.sin(a) * 7, rnd(-1, 1), Math.cos(a) * 7, { life: 0.3, size: 0.12, size1: 0.05, color: j % 2 ? 0xffffff : P.c, hdr: 2.6, drag: 1 }); }
          v.glow(sw.x, y, sw.z, 3.2, P.c, 1.2);
          if (this.tick("me_l_swarm", 0.25, dt)) this.area(sw.x, sw.z, 4.2, this.dm(34 * s), 0, undefined, true);
        }
        break;
      }
      // ───────────── 시공의 방랑자 ─────────────
      case "chrono": {
        n = this.L("ch_l_echoes"); // 과거의 잔영
        if (n && this.tick("ch_l_echoes", 10 - n, dt)) {
          const c = this.cluster(30); if (!c) this.retry("ch_l_echoes");
          else {
            const s = this.ls(n), y = this.gy(c.x, c.z), R = 11, rot = rnd(0, TAU);
            v.circle(c.x, y, c.z, R, P.c, { hot: GOLD, life: 1.2, spin: -3, int: 2 }); this.h.sfx(440, 0.5, "triangle", 0.04);
            for (let k = 0; k < 4; k++) {
              const a = rot + (k / 4) * TAU, sx = c.x + Math.cos(a) * R, sz = c.z + Math.sin(a) * R, sy = this.gy(sx, sz);
              v.pillar(sx, sy, sz, 0.9, 5, P.c, { hot: GOLD, life: 0.6, int: 2.4 }); v.smoke(sx, sy + 1, sz, 4, 1.6, 0x2a1a5a, 1.5, 0.8);
              for (let j = 0; j < 14; j++) v.emit(sx + rnd(-0.4, 0.4), sy + rnd(0.2, 2.6), sz + rnd(-0.4, 0.4), 0, 0.3, 0, { life: 0.6, size: 0.35, size1: 0.1, color: GOLD, color1: P.c, hdr: 2.2 });
              this.after(0.4 + k * 0.08, () => {
                const ex = c.x - Math.cos(a) * R, ez = c.z - Math.sin(a) * R, ey = this.gy(ex, ez);
                v.ribbon([V3(sx, sy + 1.4, sz), V3(ex, ey + 1.4, ez)], 1.6, GOLD, { hot: 0xffffff, life: 0.35, int: 3 });
                v.slash(c.x, y + 1.4, c.z, Math.atan2(-Math.cos(a), -Math.sin(a)), { radius: 6, color: P.c, hot: GOLD, arc: 1.6, width: 0.3, life: 0.3, int: 2.6 });
                this.line(sx, sz, -Math.cos(a), -Math.sin(a), R * 2, 3, this.dm(280 * s), 10); this.h.sfx(900 - k * 90, 0.08, "square", 0.04);
              });
            }
            this.after(0.95, () => { this.boom(c.x, c.z, 7, this.dm(360 * s), [P.c, GOLD, P.deep], { smoke: false, shake: 0.5 }); v.shockwave(c.x, y, c.z, 12, GOLD, { hot: 0xffffff, life: 0.6, int: 2.6 }); });
          }
        }
        n = this.L("ch_l_clock"); // 천체 시계
        if (n && this.tick("ch_l_clock", 12 - n, dt)) {
          if (!this.near(16)) this.retry("ch_l_clock");
          else {
            const s = this.ls(n), R = 14, cx = px, cz = pz, cy = gy, T = 2;
            v.circle(cx, cy, cz, R, GOLD, { hot: 0xffffff, life: T + 0.2, spin: 0.4, int: 2 }); v.circle(cx, cy, cz, R * 0.8, P.c, { hot: GOLD, life: T + 0.2, spin: -0.6, int: 1.6 });
            for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU, x = cx + Math.sin(a) * R, z = cz + Math.cos(a) * R; v.pillar(x, this.gy(x, z), z, k % 3 ? 0.35 : 0.7, k % 3 ? 3 : 6, GOLD, { hot: 0xffffff, life: T + 0.2, int: 2.4 }); }
            this.h.anim("skill"); this.h.sfx(220, 0.2, "triangle", 0.04);
            this.zone(cx, cz, R, T, 0.12, {
              data: { a: 0 },
              upd: (zn, ddt) => {
                const D = zn.data!; D.a += ddt * TAU / T;
                for (const [ang, len, w, c2] of [[D.a, R, 1.1, GOLD], [D.a * 0.25 + 0.5, R * 0.6, 1.6, P.c]] as [number, number, number, number][]) {
                  const ex = cx + Math.sin(ang) * len, ez = cz + Math.cos(ang) * len;
                  v.ribbon([V3(cx, cy + 0.6, cz), V3(ex, this.gy(ex, ez) + 0.6, ez)], w, c2, { hot: 0xffffff, life: 0.06, int: 3 });
                  v.emit(ex, this.gy(ex, ez) + 0.6, ez, 0, 1, 0, { life: 0.4, size: 0.5, size1: 0.1, color: 0xffffff, color1: c2, hdr: 2.4 });
                }
                if (Math.random() < ddt * 6) this.h.sfx(1600, 0.03, "square", 0.02); // 째깍
              },
              tick: (zn) => { const D = zn.data!; this.line(cx, cz, Math.sin(D.a), Math.cos(D.a), R, 2.4, this.dm(70 * s), 6); this.line(cx, cz, Math.sin(D.a * 0.25 + 0.5), Math.cos(D.a * 0.25 + 0.5), R * 0.6, 3, this.dm(70 * s), 6); },
              end: () => {
                this.boom(cx, cz, R * 0.75, this.dm(720 * s), [GOLD, 0xffffff, P.deep], { shake: 0.9, knock: 20, fn: (e) => { e.slow = Math.max(e.slow, 2.5); } });
                for (let k = 0; k < 3; k++) this.after(k * 0.12, () => v.shockwave(cx, cy, cz, R * (0.9 + k * 0.5), k === 1 ? P.c : GOLD, { hot: 0xffffff, life: 0.8, int: 2.8 }));
                v.pillar(cx, cy, cz, 3.5, 40, GOLD, { hot: 0xffffff, life: 0.9, int: 3 }); this.h.sfx(1046, 0.6, "sine", 0.05); this.h.sfx(523, 0.8, "triangle", 0.05);
              },
            });
          }
        }
        n = this.L("ch_l_haste"); // 가속된 시간(상시) — 4초마다 시간 파동
        if (n && this.tick("ch_haste_t", 4, dt)) {
          const s = this.ls(n), R = 10 + n;
          v.shockwave(px, gy, pz, R, GOLD, { hot: 0xffffff, life: 0.6, int: 2.2 }); v.circle(px, gy, pz, R * 0.6, P.c, { hot: GOLD, life: 0.6, spin: 8, int: 1.8 });
          for (let j = 0; j < 20; j++) { const a = (j / 20) * TAU; v.emit(px, py + 1, pz, Math.cos(a) * 18, 0, Math.sin(a) * 18, { life: 0.5, size: 0.3, size1: 0.05, color: 0xffffff, color1: GOLD, hdr: 2.4, stretch: 0.6 }); }
          this.area(px, pz, R, this.dm(90 * s), 6, (e) => { e.slow = Math.max(e.slow, 2); }); this.h.sfx(880, 0.15, "triangle", 0.03);
        }
        break;
      }
      // ───────────── 일격의 지배자(onepunch) ─────────────
      case "onepunch": {
        n = this.L("op_l_meteor"); // 유성 낙하 정권
        if (n && this.tick("op_l_meteor", 11 - n, dt)) {
          const c = this.cluster(32); if (!c) this.retry("op_l_meteor");
          else {
            const s = this.ls(n), y = this.gy(c.x, c.z);
            this.h.anim("attack"); this.h.invuln(1); v.pillar(px, gy, pz, 1.4, 40, P.c, { hot: 0xffffff, life: 0.5, int: 2.4 }); v.smoke(px, gy + 0.3, pz, 8, 2.6, 0x6a5a48, 2, 2);
            v.circle(c.x, y, c.z, 11, P.c, { hot: 0xffffff, life: 0.85, spin: 4, int: 2.2 });
            this.fall(c.x, c.z, 0.7, [rnd(-6, 6), 50, rnd(-6, 6)], 2, [P.c, 0xffffff, P.deep], () => {
              this.boom(c.x, c.z, 11, this.dm(860 * s), [P.c, 0xffffff, P.deep], { shake: 1.2, knock: 32 });
              v.decal(c.x, y, c.z, 10, 0x1a0a02, P.c, 4);
              for (let k = 0; k < 18; k++) { const a = (k / 18) * TAU, d = rnd(6, 10); v.spike(c.x + Math.cos(a) * d, y, c.z + Math.sin(a) * d, rnd(2.5, 4.5), rnd(0.8, 1.3), 0x6e573c, P.c, { life: 1.6, tiltX: Math.sin(a) * 0.6, tiltZ: -Math.cos(a) * 0.6 }); }
              for (let k = 0; k < 3; k++) this.after(k * 0.1, () => v.shockwave(c.x, y, c.z, 12 + k * 8, k === 1 ? 0xffffff : P.c, { hot: 0xffffff, life: 0.8, int: 2.6 }));
              v.flash(c.x, y + 3, c.z, P.c, 150, 40, 0.6);
            });
          }
        }
        n = this.L("op_l_vacuum"); // 진공 정권
        if (n && this.tick("op_l_vacuum", 8 - n, dt)) {
          const t = this.aim(40); if (!t.e) this.retry("op_l_vacuum");
          else {
            const s = this.ls(n); this.h.anim("attack"); this.h.shake(0.5); this.h.sfx(70, 0.4, "sawtooth", 0.08);
            v.shockwave(px + t.dx * 2, gy, pz + t.dz * 2, 6, 0xffffff, { hot: 0xffffff, life: 0.4, int: 2.4 }); v.flash(px + t.dx * 2, py + 1.5, pz + t.dz * 2, P.c, 80, 24, 0.35);
            for (let k = -2; k <= 2; k++) {
              const a = Math.atan2(t.dx, t.dz) + k * 0.2, dx = Math.sin(a), dz = Math.cos(a);
              this.after(Math.abs(k) * 0.04, () => this.shoot("wave", px, pz, dx, dz, { speed: 36, life: 1.1, r: 3.4, dmg: this.dm(260 * s), pierce: 999, knock: 18, color: k ? P.c : 0xffffff, hot: 0xffffff,
                onHit: (e) => v.hit(e.obj.position.x, e.obj.position.y + 1, e.obj.position.z, P.c, 1.2, 0xffffff) }));
            }
          }
        }
        n = this.L("op_l_clap"); // 쌍장 파천
        if (n && this.tick("op_l_clap", 10 - n, dt)) {
          if (!this.near(24)) this.retry("op_l_clap");
          else {
            const s = this.ls(n), t = this.aim(30), vx = t.dz, vz = -t.dx;
            this.h.anim("skill"); this.h.shake(1); this.h.sfx(40, 0.7, "sawtooth", 0.1); this.h.sfx(900, 0.08, "square", 0.06);
            v.flash(px, py + 1.6, pz, 0xffffff, 140, 30, 0.4);
            this.boom(px, pz, 12, this.dm(260 * s), [P.c, 0xffffff, P.deep], { knock: 34, smoke: false, shake: 0.8 });
            for (const sg of [1, -1]) {
              const dx = vx * sg, dz = vz * sg;
              v.ribbon([V3(px, gy + 0.4, pz), V3(px + dx * 42, this.gy(px + dx * 42, pz + dz * 42) + 0.4, pz + dz * 42)], 6, P.c, { hot: 0xffffff, life: 0.6, int: 2.6, body: 0.4 });
              for (let k = 1; k <= 12; k++) this.after(k * 0.03, () => { const x = px + dx * k * 3.4, z = pz + dz * k * 3.4, y = this.gy(x, z); v.spike(x, y, z, rnd(2, 4), 1.2, 0x6e573c, P.c, { life: 1.2, tiltX: rnd(-0.4, 0.4) }); if (k % 3 === 0) v.shockwave(x, y, z, 4, P.c, { hot: 0xffffff, life: 0.4 }); });
              this.line(px, pz, dx, dz, 42, 6, this.dm(460 * s), 30);
            }
          }
        }
        break;
      }
      // ───────────── 혈마법사 ─────────────
      case "bloodmage": {
        n = this.L("bl_l_eclipse"); // 핏빛 일식
        if (n && this.tick("bl_l_eclipse", 13 - n, dt)) {
          if (!this.near(20)) this.retry("bl_l_eclipse");
          else {
            const s = this.ls(n), R = 20, T = 3;
            const moon = v.fresMesh(v.geo.sphere, 0x2a0208, P.c, 1, 2.6);
            v.add(moon.mesh, T, (k) => { const q = this.h.player.position; moon.mesh.position.set(q.x, q.y + 17, q.z); moon.mesh.scale.setScalar(4.2 * Math.min(1, k * 5) * (k > 0.9 ? (1 - k) / 0.1 : 1)); v.glow(q.x, q.y + 17, q.z, 18, P.c, 1.4); }, [moon.entry]);
            v.circle(px, gy, pz, R, P.c, { hot: P.hot, life: T, spin: -1, int: 1.8 }); this.h.anim("skill"); this.h.sfx(55, 2, "sawtooth", 0.05);
            this.zone(px, pz, R, T, 0.3, {
              upd: (zn) => { const q = this.h.player.position; zn.x = q.x; zn.z = q.z; },
              tick: (zn) => {
                let hits = 0;
                this.area(zn.x, zn.z, R, this.dm(48 * s), 0, (e) => { hits++; if (Math.random() < 0.3) { const q = e.obj.position; v.emit(q.x, q.y + 1.2, q.z, 0, 8, 0, { life: 0.6, size: 0.3, size1: 0.1, color: P.hot, color1: P.c, hdr: 2.2, stretch: 0.5 }); } }, true);
                if (hits) this.h.heal(Math.min(18, hits * 0.9 * s));
              },
              end: (zn) => { this.boom(zn.x, zn.z, 9, this.dm(420 * s), col, { smoke: false, shake: 0.6 }); this.bloodBurst(zn.x, this.gy(zn.x, zn.z) + 2, zn.z, 30, 14); },
            });
          }
        }
        n = this.L("bl_l_thorns"); // 혈가시 숲
        if (n && this.tick("bl_l_thorns", 9 - n, dt)) {
          if (!this.near(18)) this.retry("bl_l_thorns");
          else {
            const s = this.ls(n); this.h.anim("skill");
            for (let w = 0; w < 3; w++) this.after(w * 0.3, () => {
              const q = this.h.player.position, r = 5 + w * 5, cnt = 12 + w * 7;
              for (let k = 0; k < cnt; k++) { const a = (k / cnt) * TAU + w * 0.2, x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r; v.spike(x, this.gy(x, z), z, rnd(3.5, 5.5) + w, rnd(0.6, 0.9), P.deep, P.c, { life: 1.3, tiltX: Math.sin(a) * 0.35, tiltZ: -Math.cos(a) * 0.35, delay: k * 0.004 }); }
              v.shockwave(q.x, this.gy(q.x, q.z), q.z, r + 1, P.c, { hot: P.hot, life: 0.5, int: 2.2 });
              this.ringHit(q.x, q.z, r, 2.6, this.dm(240 * s), 10); this.h.shake(0.25); this.h.sfx(120 - w * 20, 0.2, "sawtooth", 0.05);
            });
          }
        }
        n = this.L("bl_l_wraith"); // 혈귀 소환
        if (n && this.tick("bl_l_wraith", 10 - n, dt)) {
          const ts = this.randoms(32, 8); if (!ts.length) this.retry("bl_l_wraith");
          else {
            const s = this.ls(n); let prev = V3(px, py + 1.4, pz);
            v.smoke(px, gy + 1, pz, 6, 2, 0x2a0208, 1.6, 1); this.h.sfx(200, 0.6, "sawtooth", 0.04);
            ts.forEach((t, i) => this.after(i * 0.11, () => {
              if (!this.alive(t)) return; const q = t.obj.position, to = V3(q.x, q.y + 1.2, q.z);
              v.ribbon([prev.clone(), to], 1.3, P.c, { hot: P.hot, life: 0.3, int: 3 }); v.ribbon([prev.clone(), to], 3, P.deep, { hot: P.c, life: 0.25, int: 1.2 });
              v.slash(q.x, q.y + 1.2, q.z, rnd(0, TAU), { radius: 3.2, color: P.c, hot: P.hot, arc: 2.4, width: 0.35, tilt: rnd(-0.6, 0.6), life: 0.28, int: 2.6 });
              this.h.hit(t, this.dm(200 * s), 0, 0); this.area(q.x, q.z, 2.6, this.dm(60 * s), 4); this.h.heal(2.5 * s); this.bloodBurst(to.x, to.y, to.z, 8, 7);
              prev = to; this.h.sfx(500 + i * 40, 0.06, "sawtooth", 0.03);
            }));
            this.after(ts.length * 0.11 + 0.1, () => { const q = this.h.player.position; v.ribbon([prev, V3(q.x, q.y + 1.4, q.z)], 1, P.c, { hot: P.hot, life: 0.3, int: 2.4 }); v.shockwave(q.x, this.gy(q.x, q.z), q.z, 6, P.c, { hot: P.hot, life: 0.4 }); });
          }
        }
        break;
      }
      // ───────────── 차원파쇄자 ─────────────
      case "rift": {
        n = this.L("ri_l_mirror"); // 차원 거울
        if (n && this.tick("ri_l_mirror", 10 - n, dt)) {
          if (!this.near(18)) this.retry("ri_l_mirror");
          else {
            const s = this.ls(n), R = 12, cx = px, cz = pz, rot = rnd(0, TAU);
            this.h.anim("skill"); this.h.sfx(300, 0.6, "sine", 0.04);
            for (let k = 0; k < 6; k++) {
              const a = rot + (k / 6) * TAU, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R, y = this.gy(x, z) + 2.4;
              const m = v.fresMesh(v.geo.sphere, 0x0a0218, P.c, 1, 2.6); m.mesh.position.set(x, y, z); m.mesh.rotation.y = Math.atan2(cx - x, cz - z); m.mesh.scale.set(2.2, 2.6, 0.25);
              v.add(m.mesh, 1.3, (kk) => { m.mesh.scale.set(2.2 * Math.min(1, kk * 6), 2.6 * Math.min(1, kk * 6), 0.25); }, [m.entry]);
              v.emit(x, y, z, 0, 0, 0, { tex: TEX_RING, life: 1.2, size: 5, size1: 4.6, color: P.hot, color1: P.c, hdr: 2.4 });
              if (k < 3) this.after(0.6, () => {
                const ex = cx - Math.cos(a) * R, ez = cz - Math.sin(a) * R, ey = this.gy(ex, ez) + 2.4;
                v.ribbon([V3(x, y, z), V3(ex, ey, ez)], 2.4, P.c, { hot: 0xffffff, life: 0.45, int: 3.2 }); v.ribbon([V3(x, y, z), V3(ex, ey, ez)], 0.7, 0xffffff, { life: 0.35, int: 4 });
                this.line(x, z, -Math.cos(a), -Math.sin(a), R * 2, 3, this.dm(320 * s), 12);
                for (const u of [0.3, 0.7]) this.h.addRift(x + (ex - x) * u, z + (ez - z) * u);
              });
            }
            this.after(0.6, () => { this.boom(cx, cz, 5, this.dm(260 * s), [P.c, 0xffffff, P.deep], { smoke: false, shake: 0.6 }); this.h.sfx(80, 0.5, "sawtooth", 0.08); });
          }
        }
        n = this.L("ri_l_star"); // 공허의 별
        if (n && this.tick("ri_l_star", 12 - n, dt)) {
          const c = this.cluster(36); if (!c) this.retry("ri_l_star");
          else {
            const s = this.ls(n), y = this.gy(c.x, c.z), T = 1.1;
            v.circle(c.x, y, c.z, 12, P.c, { hot: P.hot, life: T + 0.1, spin: 3, int: 2.2 });
            const star = v.fresMesh(v.geo.crystal, 0x06010e, P.c, 1, 2.8);
            v.add(star.mesh, T, (k) => { star.mesh.position.set(c.x, y + 44 - 42 * k * k, c.z); star.mesh.scale.setScalar(2.6); star.mesh.rotation.y += 0.15; v.glow(c.x, y + 44 - 42 * k * k, c.z, 9, P.c, 1.6); v.emit(c.x + rnd(-1, 1), y + 44 - 42 * k * k + 2, c.z + rnd(-1, 1), 0, 6, 0, { life: 0.5, size: 0.6, size1: 0.1, color: P.hot, color1: P.c, hdr: 2.4 }); }, [star.entry]);
            this.h.sfx(60, 1.1, "sawtooth", 0.05);
            this.after(T, () => {
              this.boom(c.x, c.z, 12, this.dm(980 * s), [P.c, 0xffffff, P.deep], { shake: 1.1, knock: 24 });
              v.flash(c.x, y + 4, c.z, P.c, 160, 44, 0.7); v.pillar(c.x, y, c.z, 4, 50, P.c, { hot: 0xffffff, life: 0.9, int: 3 });
              this.singularity(c.x, c.z, 11, 1.4, 9, this.dm(36 * s), 9, this.dm(340 * s), 1.2);
              for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; this.h.addRift(c.x + Math.cos(a) * 6, c.z + Math.sin(a) * 6); }
            });
          }
        }
        n = this.L("ri_l_storm"); // 차원검 난무
        if (n && this.tick("ri_l_storm", 9 - n, dt)) {
          const ts = this.randoms(28, 12); if (!ts.length) this.retry("ri_l_storm");
          else {
            const s = this.ls(n); this.h.anim("attack");
            for (let i = 0; i < 12; i++) this.after(i * 0.07, () => {
              const t = ts[i % ts.length]; if (!this.alive(t)) return; const q = t.obj.position, a = rnd(0, TAU), dx = Math.sin(a), dz = Math.cos(a), y = this.gy(q.x, q.z) + 1.2;
              v.ribbon([V3(q.x - dx * 9, y, q.z - dz * 9), V3(q.x + dx * 9, y, q.z + dz * 9)], 1.4, P.c, { hot: 0xffffff, life: 0.3, int: 3.2 }); v.ribbon([V3(q.x - dx * 9, y, q.z - dz * 9), V3(q.x + dx * 9, y, q.z + dz * 9)], 0.4, 0xffffff, { life: 0.22, int: 4 });
              v.slash(q.x, y, q.z, a + Math.PI / 2, { radius: 5, color: P.c, hot: 0xffffff, arc: 1.2, width: 0.25, tilt: rnd(-1, 1), life: 0.25, int: 2.8 });
              this.line(q.x - dx * 9, q.z - dz * 9, dx, dz, 18, 2.4, this.dm(170 * s), 8);
              if (i % 2 === 0) this.h.addRift(q.x, q.z);
              this.h.sfx(1200 - i * 40, 0.05, "square", 0.03);
            });
          }
        }
        break;
      }
    }
  }

  onKill(e: SkEnemy) {
    if (this.chain > 5) return;
    const q = e.obj.position;
    if (this.ability === "frost" && (e.slow > 0 || e.stun > 0)) {
      this.chain++; const S = this.L("fr_shatter"); const r = 4.5 + 0.4 * S, y = this.gy(q.x, q.z);
      this.h.vfx.shockwave(q.x, y, q.z, r, this.P.c, { hot: this.P.hot, life: 0.45 }); this.iceBurst(q.x, q.y + 0.8, q.z, 10, 8);
      this.h.vfx.spike(q.x, y, q.z, 2.2, 0.6, this.P.c, this.P.hot, { life: 0.8 });
      this.area(q.x, q.z, r, this.dm(18 * (1 + 0.25 * S)), 8);
    }
    const n = this.L("bl_nova");
    if (n && !e.isBoss && Math.random() < 0.12 * n) {
      this.chain++; const y = this.gy(q.x, q.z);
      this.h.vfx.fireball(q.x, y + 1, q.z, 2.6, 0xff2a4a, 0xffc0c8, 0.36, 0.5); this.h.vfx.shockwave(q.x, y, q.z, 4, 0xff2a4a, { life: 0.4 });
      this.bloodBurst(q.x, y + 1, q.z, 14, 9); this.h.vfx.decal(q.x, y, q.z, 2.4, 0x7a0a1e, 0xff2a4a, 2.4);
      this.area(q.x, q.z, 3.5, this.dm(24 + 10 * n), 8);
    }
    const hl = this.L("py_l_hell"); // 지옥불 화신: 처치한 적이 연쇄 폭발
    if (hl && this.chain <= 5) {
      this.chain++; const y = this.gy(q.x, q.z);
      this.h.vfx.explosion(q.x, y, q.z, 4.6, this.P.c, this.P.hot, { deep: this.P.deep, smoke: false });
      this.area(q.x, q.z, 4.6, this.dm(92 * this.ls(hl)), 8, (o) => { o.burn = 3; o.burnDps = Math.max(o.burnDps ?? 0, this.dm(20)); });
    }
  }
  /** 플레이어 피격 — 최종 피해 반환 */
  onHurt(dmg: number): number {
    const n = this.L("kn_bulwark");
    if (n && (this.cd["kn_bul_cd"] ?? 0) <= this.h.vfx.time) {
      this.cd["kn_bul_cd"] = this.h.vfx.time + 1; const p = this.h.player.position, y = this.gy(p.x, p.z);
      this.h.vfx.shockwave(p.x, y, p.z, 5.5, 0xffd98a, { life: 0.4, int: 2.4 }); this.h.vfx.burst(p.x, p.y + 1, p.z, 0xffd98a, 12, 8);
      this.h.vfx.emit(p.x, p.y + 1.2, p.z, 0, 0, 0, { tex: TEX_RING, life: 0.3, size: 2, size1: 6, color: 0xffe9b0, hdr: 2.4 });
      this.area(p.x, p.z, 5, this.dm(20 + 10 * n), 16);
    }
    return dmg * this.mods.dmgTaken;
  }
  /** 치명상 시 되감기 — 회복 비율(0이면 발동 안 함) */
  tryRewind(): number {
    const bl = this.L("bl_l_lord"); // 불사의 진조: 완전 부활 + 피의 대폭발
    if (bl && (this.cd["bl_lord_cd"] ?? 0) <= this.h.vfx.time) {
      this.cd["bl_lord_cd"] = this.h.vfx.time + [60, 45, 30][bl - 1]; this.reviveLabel = "불사의 진조";
      const p = this.h.player.position, y = this.gy(p.x, p.z), v = this.h.vfx;
      v.pillar(p.x, y, p.z, 4, 40, 0xff2a4a, { hot: 0xffc0c8, life: 1.2, int: 3 }); v.circle(p.x, y, p.z, 12, 0xff2a4a, { hot: 0xffc0c8, life: 1.6, spin: -5, int: 2.6 });
      v.shockwave(p.x, y, p.z, 30, 0xff2a4a, { hot: 0xffffff, life: 0.9, int: 2.6 }); this.bloodBurst(p.x, p.y + 1, p.z, 60, 20); v.flash(p.x, p.y + 2, p.z, 0xff2a4a, 160, 40, 0.8);
      this.boom(p.x, p.z, 16, this.dm(900 * this.ls(bl)), [0xff2a4a, 0xffc0c8, 0x8a0a22], { shake: 1, knock: 26, smoke: false, fn: (e) => { if (!e.isBoss) e.stun = Math.max(e.stun, 2); } });
      this.h.sfx(70, 1, "sawtooth", 0.09); this.h.sfx(880, 0.5, "sine", 0.05);
      return 1;
    }
    this.reviveLabel = "되감기";
    const n = this.L("ch_rewind"); if (!n) return 0;
    if ((this.cd["ch_rw_cd"] ?? 0) > this.h.vfx.time) return 0;
    this.cd["ch_rw_cd"] = this.h.vfx.time + [90, 75, 60][n - 1];
    const p = this.h.player.position, y = this.gy(p.x, p.z), v = this.h.vfx;
    v.circle(p.x, y, p.z, 8, this.P.c, { hot: 0xffffff, life: 1.4, spin: -6, int: 2.6 }); v.shockwave(p.x, y, p.z, 18, 0xffffff, { life: 0.8, int: 2.4 });
    v.motes(p.x, y, p.z, 4, 40, this.P.hot, 7, 0.24); v.flash(p.x, p.y + 2, p.z, this.P.c, 90, 26, 0.7);
    for (const e of this.h.enemies()) if (!e.isBoss) e.stun = Math.max(e.stun, 2);
    this.h.sfx(1000, 0.5, "sine", 0.06);
    return [0.4, 0.6, 0.8][n - 1];
  }
  /** 챕터 전환 등: 진행 중인 스킬 오브젝트 정리(레벨은 유지) */
  reset() {
    this.tasks = []; this.zones = []; this.falls = []; this.shots = []; this.mines = []; this.touch.clear();
    this.drones = []; this.hands = []; this.ship = null; this.blades = []; this.swarm = null;
  }
  /** vfx.clear() 이후 지속형 오브젝트(드론/시계바늘/건쉽) 재생성 */
  rebuild() {
    if (this.L("me_drone") || this.L("me_l_legion")) this.buildDrones();
    if (this.L("ch_hands")) this.buildHands();
    if (this.L("so_l_gunship")) this.buildShip();
    this.blades = []; // 성검 호위진은 다음 프레임에 지연 재생성
  }
}

export { TEX_SMOKE };
