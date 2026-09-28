import {
  baseStats,
  ENEMY_DEFS,
  STAGES,
  WEAPON_META,
  weaponConfig,
  type StageDef,
} from "./content";
import { generateUpgrades } from "./upgrades";
import type {
  Bullet,
  DamageText,
  Enemy,
  GameResult,
  HudState,
  Orb,
  Particle,
  PlayerStats,
  UpgradeOption,
  UpgradeTarget,
  Vec,
  WeaponId,
  WeaponInstance,
} from "./types";

export interface EngineCallbacks {
  onHud: (hud: HudState) => void;
  onLevelUp: (options: UpgradeOption[]) => void;
  onStageClear: (stage: number) => void;
  onGameOver: (result: GameResult) => void;
  onVictory: (result: GameResult) => void;
}

type Mode = "playing" | "levelup" | "stageclear" | "gameover" | "victory";

const WORLD = 2600; // half-extent of the arena from center

export class GameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cb: EngineCallbacks;
  private dpr = 1;
  private viewW = 0;
  private viewH = 0;

  private raf = 0;
  private lastT = 0;
  private mode: Mode = "playing";
  private time = 0; // ms since start
  private nextId = 1;

  // player
  private player: Vec = { x: 0, y: 0 };
  private stats: PlayerStats = baseStats();
  private weapons: WeaponInstance[] = [];
  private level = 1;
  private xp = 0;
  private xpToNext = 8;
  private invuln = 0;

  // progression
  private stageIndex = 0;
  private stageElapsed = 0;
  private bossActive = false;
  private bossSpawned = false;
  private spawnTimer = 0;
  private score = 0;
  private kills = 0;

  // entities
  private enemies: Enemy[] = [];
  private bullets: Bullet[] = [];
  private orbs: Orb[] = [];
  private particles: Particle[] = [];
  private texts: DamageText[] = [];

  // input
  private keys = new Set<string>();
  private lastDir: Vec = { x: 0, y: 1 };
  private hudAccum = 0;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundResize: () => void;

  constructor(canvas: HTMLCanvasElement, cb: EngineCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D 캔버스를 사용할 수 없습니다.");
    this.ctx = ctx;
    this.cb = cb;

    this.boundKeyDown = (e) => this.onKey(e, true);
    this.boundKeyUp = (e) => this.onKey(e, false);
    this.boundResize = () => this.resize();

    this.weapons = [{ id: "pistol", level: 1, cooldown: 0, phase: 0 }];
  }

  // ----- lifecycle -----

  start() {
    this.resize();
    window.addEventListener("keydown", this.boundKeyDown);
    window.addEventListener("keyup", this.boundKeyUp);
    window.addEventListener("resize", this.boundResize);
    this.lastT = performance.now();
    this.mode = "playing";
    this.loop(this.lastT);
    this.pushHud();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.boundKeyDown);
    window.removeEventListener("keyup", this.boundKeyUp);
    window.removeEventListener("resize", this.boundResize);
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = rect.width;
    this.viewH = rect.height;
    this.canvas.width = Math.floor(rect.width * this.dpr);
    this.canvas.height = Math.floor(rect.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    const k = e.key.toLowerCase();
    const tracked = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];
    if (tracked.includes(k)) {
      e.preventDefault();
      if (down) this.keys.add(k);
      else this.keys.delete(k);
    }
  }

  // Called by the React layer after the player picks an upgrade.
  chooseUpgrade(option: UpgradeOption) {
    if (this.mode !== "levelup") return;
    const target: UpgradeTarget = {
      stats: this.stats,
      weapons: this.weapons,
      addWeapon: (id) => this.addWeapon(id),
      levelWeapon: (id) => this.levelWeapon(id),
    };
    option.apply(target);
    this.mode = "playing";
    this.lastT = performance.now();
    // Handle any level-ups that queued up while this choice was open.
    this.tryLevelUp();
    this.pushHud();
  }

  // Called by the React layer to advance past the stage-clear banner.
  continueAfterStage() {
    if (this.mode !== "stageclear") return;
    this.stageIndex++;
    this.stageElapsed = 0;
    this.bossActive = false;
    this.bossSpawned = false;
    this.spawnTimer = 0;
    this.enemies = [];
    this.bullets = [];
    this.mode = "playing";
    this.lastT = performance.now();
    this.pushHud();
  }

  private addWeapon(id: WeaponId) {
    if (this.weapons.find((w) => w.id === id)) {
      this.levelWeapon(id);
      return;
    }
    this.weapons.push({ id, level: 1, cooldown: 0, phase: 0 });
  }

  private levelWeapon(id: WeaponId) {
    const w = this.weapons.find((x) => x.id === id);
    if (w && w.level < WEAPON_META[id].maxLevel) w.level++;
  }

  // ----- main loop -----

  private loop = (t: number) => {
    this.raf = requestAnimationFrame(this.loop);
    let dt = t - this.lastT;
    this.lastT = t;
    if (dt > 50) dt = 50; // clamp after tab switches / hitches

    if (this.mode === "playing") {
      this.update(dt);
      this.hudAccum += dt;
      if (this.hudAccum >= 100) {
        this.hudAccum = 0;
        this.pushHud();
      }
    }
    this.render();
  };

  private stage(): StageDef {
    return STAGES[Math.min(this.stageIndex, STAGES.length - 1)];
  }

  private update(dt: number) {
    this.time += dt;
    this.stageElapsed += dt;
    if (this.invuln > 0) this.invuln -= dt;

    this.updatePlayer(dt);
    this.updateSpawns(dt);
    this.updateWeapons(dt);
    this.updateBullets(dt);
    this.updateEnemies(dt);
    this.updateOrbs(dt);
    this.updateParticles(dt);
    this.updateTexts(dt);

    // regen
    if (this.stats.regen > 0 && this.stats.hp < this.stats.maxHp) {
      this.stats.hp = Math.min(this.stats.maxHp, this.stats.hp + this.stats.regen * (dt / 1000));
    }

    // stage progression → spawn boss once survival time is reached
    const st = this.stage();
    if (!this.bossSpawned && this.stageElapsed >= st.clearTime * 1000) {
      this.spawnBoss(st);
    }

    if (this.stats.hp <= 0) this.endGame(false);
  }

  private updatePlayer(dt: number) {
    let dx = 0;
    let dy = 0;
    if (this.keys.has("w") || this.keys.has("arrowup")) dy -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) dy += 1;
    if (this.keys.has("a") || this.keys.has("arrowleft")) dx -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) dx += 1;
    if (dx || dy) {
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
      this.lastDir = { x: dx, y: dy };
      this.player.x += dx * this.stats.speed * dt;
      this.player.y += dy * this.stats.speed * dt;
      this.player.x = Math.max(-WORLD, Math.min(WORLD, this.player.x));
      this.player.y = Math.max(-WORLD, Math.min(WORLD, this.player.y));
    }
  }

  private updateSpawns(dt: number) {
    const st = this.stage();
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = st.spawnEvery;
    if (this.enemies.length >= st.maxEnemies) return;

    const totalWeight = st.pool.reduce((s, p) => s + p.weight, 0);
    // A gentle in-stage ramp so late-stage seconds feel busier.
    const rampBatch = st.batch + Math.floor(this.stageElapsed / 20000);
    for (let i = 0; i < rampBatch && this.enemies.length < st.maxEnemies; i++) {
      let r = Math.random() * totalWeight;
      let kind = st.pool[0].kind;
      for (const p of st.pool) {
        if (r < p.weight) { kind = p.kind; break; }
        r -= p.weight;
      }
      this.spawnEnemy(kind, st);
    }
  }

  private spawnAround(dist: number): Vec {
    const a = Math.random() * Math.PI * 2;
    const d = Math.max(this.viewW, this.viewH) * 0.5 + dist;
    return { x: this.player.x + Math.cos(a) * d, y: this.player.y + Math.sin(a) * d };
  }

  private spawnEnemy(kind: string, st: StageDef) {
    const def = ENEMY_DEFS[kind];
    const pos = this.spawnAround(60);
    this.enemies.push({
      id: this.nextId++,
      pos,
      vel: { x: 0, y: 0 },
      radius: def.radius,
      hp: def.hp * st.hpMult,
      maxHp: def.hp * st.hpMult,
      speed: def.speed * st.speedMult,
      damage: def.damage * st.dmgMult,
      score: def.score,
      xp: def.xp,
      color: def.color,
      kind: def.kind,
      boss: false,
      slowUntil: 0,
      hitFlash: 0,
      contactCd: 0,
      orbitCd: 0,
    });
  }

  private spawnBoss(st: StageDef) {
    this.bossSpawned = true;
    this.bossActive = true;
    const def = ENEMY_DEFS[st.boss];
    const pos = this.spawnAround(120);
    this.enemies.push({
      id: this.nextId++,
      pos,
      vel: { x: 0, y: 0 },
      radius: def.radius,
      hp: def.hp * (1 + this.stageIndex * 0.12),
      maxHp: def.hp * (1 + this.stageIndex * 0.12),
      speed: def.speed * st.speedMult,
      damage: def.damage * st.dmgMult,
      score: def.score,
      xp: def.xp,
      color: def.color,
      kind: def.kind,
      boss: true,
      slowUntil: 0,
      hitFlash: 0,
      contactCd: 0,
      orbitCd: 0,
    });
  }

  private nearestEnemy(from: Vec, maxDist = Infinity): Enemy | null {
    let best: Enemy | null = null;
    let bestD = maxDist * maxDist;
    for (const e of this.enemies) {
      const d = (e.pos.x - from.x) ** 2 + (e.pos.y - from.y) ** 2;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  private updateWeapons(dt: number) {
    for (const w of this.weapons) {
      const cfg = weaponConfig(w.id, w.level);
      if (cfg.pattern === "orbit") {
        w.phase += (cfg.projSpeed * dt) / 1000;
        this.applyOrbit(w, cfg.count, cfg.damage, cfg.radius);
        continue;
      }
      w.cooldown -= dt;
      if (w.cooldown > 0) continue;
      const target = this.nearestEnemy(this.player, 620);
      let aim: Vec;
      if (target) {
        const dx = target.pos.x - this.player.x;
        const dy = target.pos.y - this.player.y;
        const l = Math.hypot(dx, dy) || 1;
        aim = { x: dx / l, y: dy / l };
      } else if (w.id === "pistol" || w.id === "laser" || w.id === "missile") {
        continue; // aimed weapons wait for a target
      } else {
        aim = this.lastDir;
      }
      w.cooldown = cfg.cooldown / this.stats.fireRateMult;
      this.fire(w.id, cfg, aim);
    }
  }

  private fire(id: WeaponId, cfg: ReturnType<typeof weaponConfig>, aim: Vec) {
    const speed = cfg.projSpeed * this.stats.projectileSpeedMult;
    const baseAngle = Math.atan2(aim.y, aim.x);
    const n = cfg.count;
    for (let i = 0; i < n; i++) {
      const spread = n > 1 ? (i / (n - 1) - 0.5) * cfg.spread : (Math.random() - 0.5) * cfg.spread;
      const a = baseAngle + spread;
      this.bullets.push({
        id: this.nextId++,
        pos: { x: this.player.x, y: this.player.y },
        vel: { x: Math.cos(a) * speed, y: Math.sin(a) * speed },
        radius: cfg.radius,
        damage: cfg.damage * this.stats.damageMult,
        pierce: cfg.pierce,
        life: cfg.life,
        color: cfg.color,
        weapon: id,
        hitSet: new Set(),
        homing: cfg.homing,
        slow: cfg.slow,
        trail: id === "laser" || id === "missile",
      });
    }
  }

  private applyOrbit(w: WeaponInstance, count: number, damage: number, bladeR: number) {
    const orbitDist = 58 * this.stats.areaMult;
    for (let i = 0; i < count; i++) {
      const a = w.phase + (i / count) * Math.PI * 2;
      const bx = this.player.x + Math.cos(a) * orbitDist;
      const by = this.player.y + Math.sin(a) * orbitDist;
      for (const e of this.enemies) {
        if (e.orbitCd > 0) continue;
        const rr = (e.radius + bladeR) ** 2;
        if ((e.pos.x - bx) ** 2 + (e.pos.y - by) ** 2 <= rr) {
          this.damageEnemy(e, damage * this.stats.damageMult, bx, by);
          e.orbitCd = 220;
        }
      }
    }
  }

  private updateBullets(dt: number) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;
      if (b.homing > 0) {
        const target = this.nearestEnemy(b.pos, 400);
        if (target) {
          const desired = Math.atan2(target.pos.y - b.pos.y, target.pos.x - b.pos.x);
          const cur = Math.atan2(b.vel.y, b.vel.x);
          let diff = desired - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const turn = Math.max(-b.homing * dt, Math.min(b.homing * dt, diff));
          const na = cur + turn;
          const sp = Math.hypot(b.vel.x, b.vel.y);
          b.vel.x = Math.cos(na) * sp;
          b.vel.y = Math.sin(na) * sp;
        }
      }
      b.pos.x += b.vel.x * dt;
      b.pos.y += b.vel.y * dt;

      if (b.trail && Math.random() < 0.6) {
        this.particles.push({
          pos: { x: b.pos.x, y: b.pos.y },
          vel: { x: 0, y: 0 },
          life: 200,
          maxLife: 200,
          color: b.color,
          size: b.radius * 0.7,
        });
      }

      let dead = b.life <= 0;
      if (!dead) {
        for (const e of this.enemies) {
          if (b.hitSet.has(e.id)) continue;
          const rr = (e.radius + b.radius) ** 2;
          if ((e.pos.x - b.pos.x) ** 2 + (e.pos.y - b.pos.y) ** 2 <= rr) {
            b.hitSet.add(e.id);
            this.damageEnemy(e, b.damage, b.pos.x, b.pos.y);
            if (b.slow > 0) e.slowUntil = this.time + 1500;
            if (b.weapon === "missile") this.explode(b.pos, 46 * this.stats.areaMult, b.damage * 0.6, e.id);
            if (b.pierce <= 0) { dead = true; break; }
            b.pierce--;
          }
        }
      }
      if (dead) {
        if (b.weapon === "missile") this.spawnBurst(b.pos, b.color, 10);
        this.bullets.splice(i, 1);
      }
    }
  }

  private explode(pos: Vec, radius: number, damage: number, exceptId: number) {
    for (const e of this.enemies) {
      if (e.id === exceptId) continue;
      if ((e.pos.x - pos.x) ** 2 + (e.pos.y - pos.y) ** 2 <= radius * radius) {
        this.damageEnemy(e, damage, e.pos.x, e.pos.y);
      }
    }
    this.spawnBurst(pos, "#fbbf24", 14);
  }

  private damageEnemy(e: Enemy, rawDamage: number, hx: number, hy: number) {
    const crit = Math.random() < this.stats.critChance;
    const dmg = Math.round(rawDamage * (crit ? 2 : 1));
    e.hp -= dmg;
    e.hitFlash = 90;
    this.texts.push({ pos: { x: hx, y: hy - 6 }, value: dmg, life: 520, crit });
    if (e.hp <= 0) this.killEnemy(e);
  }

  private killEnemy(e: Enemy) {
    const idx = this.enemies.indexOf(e);
    if (idx < 0) return;
    this.enemies.splice(idx, 1);
    this.kills++;
    this.score += e.score;
    this.spawnBurst(e.pos, e.color, e.boss ? 40 : 8);

    // drops
    if (e.boss) {
      for (let i = 0; i < 12; i++) this.dropOrb(e.pos, "xp", Math.ceil(e.xp / 12));
      this.orbs.push({ id: this.nextId++, pos: { ...e.pos }, vel: { x: 0, y: 0 }, xp: 0, kind: "heal" });
      this.onBossKilled();
    } else {
      this.dropOrb(e.pos, "xp", e.xp);
      if (Math.random() < 0.02) {
        this.orbs.push({ id: this.nextId++, pos: { ...e.pos }, vel: { x: 0, y: 0 }, xp: 0, kind: "heal" });
      }
      if (Math.random() < 0.012) {
        this.orbs.push({ id: this.nextId++, pos: { ...e.pos }, vel: { x: 0, y: 0 }, xp: 0, kind: "magnet" });
      }
    }
  }

  private onBossKilled() {
    this.bossActive = false;
    const isFinal = this.stageIndex >= STAGES.length - 1;
    this.score += 300 + this.stageIndex * 100;
    if (isFinal) {
      this.endGame(true);
    } else {
      this.mode = "stageclear";
      this.cb.onStageClear(this.stageIndex + 1);
      this.pushHud();
    }
  }

  private dropOrb(pos: Vec, kind: "xp", xp: number) {
    this.orbs.push({
      id: this.nextId++,
      pos: { x: pos.x + (Math.random() - 0.5) * 12, y: pos.y + (Math.random() - 0.5) * 12 },
      vel: { x: 0, y: 0 },
      xp,
      kind,
    });
  }

  private updateEnemies(dt: number) {
    for (const e of this.enemies) {
      if (e.hitFlash > 0) e.hitFlash -= dt;
      if (e.contactCd > 0) e.contactCd -= dt;
      if (e.orbitCd > 0) e.orbitCd -= dt;
      const slowed = e.slowUntil > this.time;
      const spd = e.speed * (slowed ? 0.45 : 1);
      const dx = this.player.x - e.pos.x;
      const dy = this.player.y - e.pos.y;
      const l = Math.hypot(dx, dy) || 1;
      e.pos.x += (dx / l) * spd * dt;
      e.pos.y += (dy / l) * spd * dt;

      // contact damage
      const rr = (e.radius + 13) ** 2;
      if (l * l <= rr && e.contactCd <= 0 && this.invuln <= 0) {
        this.stats.hp -= e.damage;
        e.contactCd = 600;
        this.invuln = 240;
        this.spawnBurst(this.player, "#ef4444", 6);
      }
    }
  }

  private updateOrbs(dt: number) {
    const range = this.stats.pickupRange;
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      const dx = this.player.x - o.pos.x;
      const dy = this.player.y - o.pos.y;
      const dist = Math.hypot(dx, dy) || 1;
      const magnetize = o.kind === "magnet" ? false : dist < range;
      if (magnetize) {
        const pull = 0.5 + (1 - dist / range) * 0.6;
        o.pos.x += (dx / dist) * pull * dt;
        o.pos.y += (dy / dist) * pull * dt;
      }
      if (dist < 16) {
        this.collectOrb(o);
        this.orbs.splice(i, 1);
      }
    }
  }

  private collectOrb(o: Orb) {
    if (o.kind === "xp") {
      this.gainXp(o.xp);
      this.score += 1;
    } else if (o.kind === "heal") {
      this.stats.hp = Math.min(this.stats.maxHp, this.stats.hp + this.stats.maxHp * 0.25);
      this.spawnBurst(this.player, "#4ade80", 12);
    } else if (o.kind === "magnet") {
      for (const orb of this.orbs) {
        if (orb.kind === "xp") this.gainXp(orb.xp);
      }
      this.orbs = this.orbs.filter((x) => x.kind !== "xp");
      this.spawnBurst(this.player, "#38bdf8", 16);
    }
  }

  private gainXp(amount: number) {
    this.xp += amount;
    this.tryLevelUp();
  }

  // Consume one level at a time. Each level opens a choice screen; the next
  // queued level is processed after the player picks (see chooseUpgrade).
  private tryLevelUp() {
    if (this.mode !== "playing") return;
    if (this.xp < this.xpToNext) return;
    this.xp -= this.xpToNext;
    this.level++;
    this.xpToNext = Math.floor(8 + this.level * this.level * 1.1 + this.level * 4);
    this.mode = "levelup";
    this.stats.hp = Math.min(this.stats.maxHp, this.stats.hp + 6);
    this.cb.onLevelUp(generateUpgrades(this.weapons, 3));
    this.pushHud();
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.vel.x *= 0.92;
      p.vel.y *= 0.92;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  private updateTexts(dt: number) {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      t.pos.y -= dt * 0.03;
      if (t.life <= 0) this.texts.splice(i, 1);
    }
  }

  private spawnBurst(pos: Vec, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 0.08 + Math.random() * 0.22;
      this.particles.push({
        pos: { x: pos.x, y: pos.y },
        vel: { x: Math.cos(a) * s, y: Math.sin(a) * s },
        life: 320 + Math.random() * 200,
        maxLife: 520,
        color,
        size: 2 + Math.random() * 3,
      });
    }
  }

  private endGame(victory: boolean) {
    if (this.mode === "gameover" || this.mode === "victory") return;
    const result: GameResult = {
      score: this.score,
      stage: this.stageIndex + 1,
      kills: this.kills,
      duration: Math.floor(this.time / 1000),
      victory,
    };
    this.mode = victory ? "victory" : "gameover";
    this.pushHud();
    if (victory) this.cb.onVictory(result);
    else this.cb.onGameOver(result);
  }

  // ----- HUD -----

  private pushHud() {
    const st = this.stage();
    const status: HudState["status"] =
      this.mode === "playing" ? "playing"
      : this.mode === "levelup" ? "levelup"
      : this.mode === "stageclear" ? "stageclear"
      : this.mode === "victory" ? "victory"
      : "gameover";
    this.cb.onHud({
      hp: Math.max(0, Math.round(this.stats.hp)),
      maxHp: Math.round(this.stats.maxHp),
      level: this.level,
      xp: this.xp,
      xpToNext: this.xpToNext,
      stage: this.stageIndex + 1,
      stageName: st.name,
      stageProgress: this.bossSpawned ? 1 : Math.min(1, this.stageElapsed / (st.clearTime * 1000)),
      score: this.score,
      kills: this.kills,
      time: Math.floor(this.time / 1000),
      weapons: this.weapons.map((w) => ({
        id: w.id,
        level: w.level,
        name: WEAPON_META[w.id].name,
        icon: WEAPON_META[w.id].icon,
      })),
      status,
    });
  }

  // ----- render -----

  private render() {
    const ctx = this.ctx;
    const w = this.viewW;
    const h = this.viewH;
    const camX = this.player.x - w / 2;
    const camY = this.player.y - h / 2;

    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, w, h);
    this.drawGrid(camX, camY, w, h);

    // orbs
    for (const o of this.orbs) {
      const x = o.pos.x - camX;
      const y = o.pos.y - camY;
      if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
      if (o.kind === "xp") {
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (o.kind === "heal") {
        ctx.fillStyle = "#4ade80";
        ctx.fillRect(x - 5, y - 5, 10, 10);
      } else {
        ctx.fillStyle = "#a855f7";
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // particles
    for (const p of this.particles) {
      const x = p.pos.x - camX;
      const y = p.pos.y - camY;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // enemies
    for (const e of this.enemies) {
      const x = e.pos.x - camX;
      const y = e.pos.y - camY;
      if (x < -60 || x > w + 60 || y < -60 || y > h + 60) continue;
      ctx.fillStyle = e.hitFlash > 0 ? "#ffffff" : e.color;
      ctx.beginPath();
      ctx.arc(x, y, e.radius, 0, Math.PI * 2);
      ctx.fill();
      if (e.slowUntil > this.time) {
        ctx.strokeStyle = "#7dd3fc";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (e.boss || e.hp < e.maxHp) {
        const bw = e.radius * 2;
        ctx.fillStyle = "rgba(0,0,0,0.5)";
        ctx.fillRect(x - e.radius, y - e.radius - 8, bw, 4);
        ctx.fillStyle = e.boss ? "#f43f5e" : "#f87171";
        ctx.fillRect(x - e.radius, y - e.radius - 8, bw * Math.max(0, e.hp / e.maxHp), 4);
      }
    }

    // orbit blades
    for (const wp of this.weapons) {
      if (wp.id !== "orbit") continue;
      const cfg = weaponConfig(wp.id, wp.level);
      const orbitDist = 58 * this.stats.areaMult;
      for (let i = 0; i < cfg.count; i++) {
        const a = wp.phase + (i / cfg.count) * Math.PI * 2;
        const bx = this.player.x + Math.cos(a) * orbitDist - camX;
        const by = this.player.y + Math.sin(a) * orbitDist - camY;
        ctx.fillStyle = cfg.color;
        ctx.beginPath();
        ctx.arc(bx, by, cfg.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // bullets
    for (const b of this.bullets) {
      const x = b.pos.x - camX;
      const y = b.pos.y - camY;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(x, y, b.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // player
    const px = w / 2;
    const py = h / 2;
    if (!(this.invuln > 0 && Math.floor(this.time / 60) % 2 === 0)) {
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.arc(px, py, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0ea5e9";
      ctx.beginPath();
      ctx.arc(px, py, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // damage texts
    ctx.textAlign = "center";
    for (const t of this.texts) {
      const x = t.pos.x - camX;
      const y = t.pos.y - camY;
      ctx.globalAlpha = Math.max(0, Math.min(1, t.life / 300));
      ctx.fillStyle = t.crit ? "#fde047" : "#f8fafc";
      ctx.font = `${t.crit ? "bold " : ""}${t.crit ? 16 : 12}px sans-serif`;
      ctx.fillText(String(t.value), x, y);
    }
    ctx.globalAlpha = 1;
  }

  private drawGrid(camX: number, camY: number, w: number, h: number) {
    const ctx = this.ctx;
    const grid = 64;
    ctx.strokeStyle = "rgba(148,163,184,0.08)";
    ctx.lineWidth = 1;
    const startX = -((camX % grid) + grid) % grid;
    const startY = -((camY % grid) + grid) % grid;
    ctx.beginPath();
    for (let x = startX; x < w; x += grid) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = startY; y < h; y += grid) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    // world border
    const bx = -WORLD - camX;
    const by = -WORLD - camY;
    ctx.strokeStyle = "rgba(244,63,94,0.35)";
    ctx.lineWidth = 4;
    ctx.strokeRect(bx, by, WORLD * 2, WORLD * 2);
  }
}
