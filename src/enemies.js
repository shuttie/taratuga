import * as THREE from 'three';
import { MOBS, BOSSES, STONES, TUNE } from './config.js';
import { buildCreature, crystalGeo } from './models.js';
import { glowSprite } from './world.js';
import { wrap } from './player.js';
import { sfx } from './audio.js';

const V = () => new THREE.Vector3();

// ---------- attack building blocks ----------
// Each attack has a readable wind-up, an active part and a recovery the player can punish.
// k runs 0..1 inside each part. `range` is measured from the creature's edge.

const lunge = (o = {}) => ({
  range: [0, 3.6], wind: 0.6, act: 0.3, rec: 0.75, speed: 11, ...o,
  windup(e, k) { e.squash = 1 - 0.32 * k; e.c.body.rotation.x = -0.3 * k; },
  active(e, k, dt) { e.squash = 1.12; e.c.body.rotation.x = 0.35; e.advance(this.speed * (1 - k * 0.5), dt); e.touch(1, 0.25); },
});

const swipe = (o = {}) => ({
  range: [0, 1.7], wind: 0.5, act: 0.22, rec: 0.6, reach: 1.7, ...o,
  windup(e, k) { e.squash = 1 + 0.1 * k; e.claws(-1.5 * k); e.c.body.rotation.x = -0.15 * k; },
  active(e, k, dt) { e.claws(-1.5 + 2.4 * k); e.c.body.rotation.x = 0.25; e.advance(5, dt); e.front(this.reach, 1); },
});

const spin = (o = {}) => ({
  range: [1, 8], wind: 0.8, act: 1.2, rec: 1.0, speed: 8.5, bounces: 0, ...o,
  windup(e, k) { e.squash = 1 - 0.25 * k; e.c.body.rotation.y += k * k * 0.5; e.tuck = k; },
  begin(e) { e.bounced = 0; sfx.heavy(); },
  active(e, k, dt, g) {
    e.c.body.rotation.y += dt * 24;
    e.tuck = 1;
    if (e.advance(this.speed, dt)) {
      g.fx.chipsAt(e.pos.clone().setY(0.8), 0xb08a5e, 6, 4);
      if (e.boss) { g.fx.kick(0.35); sfx.slam(); }
      e.hitDone = false;
      if (e.bounced++ < this.bounces) e.facePlayer(); else e.yaw += Math.PI;
    }
    if (Math.random() < 0.4) g.fx.sparksAt(e.pos, 0xffc080, 1, 2, 0.4);
    e.touch(1, 0.15);
  },
  end(e) { e.c.body.rotation.y = 0; },
});

const leap = (o = {}) => ({
  range: [1.5, 8], wind: 0.7, act: 0.65, rec: 0.9, height: 2.4, radius: 2, dmg: 1.1, ...o,
  windup(e, k) { e.squash = 1 - 0.38 * k; },
  begin(e, g) {
    e.from = e.pos.clone();
    const d = g.player.pos.clone().sub(e.pos).setY(0), l = d.length();
    e.to = e.pos.clone().addScaledVector(d.normalize(), Math.min(l, 9));
    g.world.collide(e.to, e.radius);
    e.airborne = true;
    g.fx.ring(e.to, 0xffb050, 0, this.radius, this.act, { warn: true });
    sfx.roll();
  },
  active(e, k) { e.pos.lerpVectors(e.from, e.to, k); e.hop = Math.sin(k * Math.PI) * this.height; e.squash = 1.15; },
  end(e, g) {
    e.airborne = false;
    e.hop = 0;
    e.squash = 0.6;
    e.blast(this.radius, this.dmg);
    if (this.shock) g.hazards.addShock(e.pos, e.def.dmg * 0.7, 9, 7);
  },
});

const shoot = (o = {}) => ({
  range: [3, 11], wind: 0.7, act: 0.12, rec: 0.9, count: 3, spread: 0.24, speed: 9.5, waves: 1, kind: 'amethyst', dmg: 0.85, ...o,
  windup(e, k) { e.squash = 1 + 0.18 * k; e.glow = k; e.c.body.rotation.x = 0.2 * k; },
  begin(e) { e.wave = 0; },
  active(e, k, dt, g) {
    if (e.wave >= this.waves || k * this.waves < e.wave) return;
    if (this.waves > 1) e.facePlayer();
    const full = this.spread >= 6, turn = full ? (e.wave % 2) * Math.PI / this.count : 0;
    for (let i = 0; i < this.count; i++) {
      const a = e.yaw + turn + (full ? (i / this.count) * Math.PI * 2 : (i - (this.count - 1) / 2) * this.spread);
      g.hazards.addShot(e, a, this.speed, e.def.dmg * this.dmg, this.kind);
    }
    e.wave++;
    e.squash = 0.85;
    sfx.shoot();
  },
});

const stomp = (o = {}) => ({
  range: [0, 7], wind: 0.95, act: 0.12, rec: 0.95, rings: 1, ...o,
  get actTime() { return 0.12 + (this.rings - 1) * 0.55; },
  windup(e, k) { e.hop = Math.sin(k * Math.PI * 0.5) * 0.35; e.c.body.rotation.x = -0.22 * k; e.squash = 1 + 0.12 * k; e.claws(-2.4 * k); },
  begin(e) { e.wave = 0; },
  active(e, k, dt, g) {
    e.hop = 0;
    e.claws(0.3);
    if (e.wave >= this.rings || k * this.rings < e.wave) return;
    e.wave++;
    e.squash = 0.7;
    e.blast(e.radius + 1.1, 1);
    g.hazards.addShock(e.pos, e.def.dmg * 0.75, 8.5, 10);
  },
});

const summon = (kind, n) => ({
  range: [0, 20], wind: 1.0, act: 0.1, rec: 0.7, cool: 16,
  usable: (e, g) => g.enemies.filter((q) => q.alive && !q.boss && q.summoned).length < 2,
  windup(e, k) { e.squash = 1 + 0.15 * Math.sin(k * 30) * k; e.glow = k; },
  begin(e, g) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, p = e.pos.clone().add(new THREE.Vector3(Math.sin(a) * 3.5, 0, Math.cos(a) * 3.5));
      g.world.collide(p, 1);
      const m = g.addEnemy(kind, p);
      m.summoned = true;
      m.aggro = true;
      g.fx.sparksAt(p.clone().setY(0.6), STONES.geode.color, 18, 4);
    }
    sfx.poof();
  },
  active() {},
});

const MOB_ATTACKS = {
  pebbling: [lunge()],
  dunelet: [spin(), lunge({ range: [0, 2], rec: 0.6 })],
  shardhog: [shoot(), lunge({ range: [0, 1.6], wind: 0.5 })],
  nugget: [swipe({ range: [0, 1.8] }), lunge({ range: [1.6, 4.5], wind: 0.8, speed: 13, act: 0.36, rec: 1 })],
  geodling: [leap({ height: 1.7, radius: 1.8 }), lunge({ range: [0, 1.8], wind: 0.55 })],
};

// `p2` attacks unlock at half health.
const BOSS_ATTACKS = {
  sandstone: [
    spin({ range: [1, 20], act: 2.4, bounces: 2, speed: 10, rec: 1.5, cool: 5 }), stomp({ cool: 3 }),
    lunge({ range: [0, 3.5], wind: 0.65, speed: 12, rec: 0.9 }),
    { ...stomp({ rings: 3, cool: 9 }), p2: true },
  ],
  amethyst: [
    leap({ range: [0, 14], wind: 0.5, act: 0.6, height: 3.4, radius: 2.6, rec: 0.65 }),
    shoot({ range: [0, 20], count: 5, spread: 0.2, rec: 0.8, cool: 3 }), lunge({ range: [0, 3], wind: 0.5, speed: 13 }),
    { ...shoot({ range: [0, 20], count: 14, spread: 7, waves: 2, act: 0.6, speed: 7, cool: 7 }), p2: true },
    { ...leap({ range: [0, 14], wind: 0.3, act: 0.5, height: 2.6, radius: 2.3, rec: 0.2 }), p2: true },
  ],
  gold: [
    swipe({ range: [0, 2.2], reach: 2.5, wind: 0.6, rec: 0.55 }), leap({ range: [0, 14], height: 3, radius: 3.1, wind: 0.85, rec: 1.1, cool: 4 }),
    shoot({ range: [0, 20], count: 3, spread: 0.16, waves: 4, act: 1.0, kind: 'gold', speed: 11, dmg: 0.6, cool: 5 }),
    { ...lunge({ range: [1, 9], wind: 0.7, act: 0.6, speed: 16, rec: 1.1, cool: 4 }), p2: true },
    { ...stomp({ rings: 2, cool: 7 }), p2: true },
  ],
  geode: [
    shoot({ range: [0, 20], count: 12, spread: 7, waves: 3, act: 1.1, kind: 'geode', speed: 7.5, cool: 5 }),
    swipe({ range: [0, 2.2], reach: 2.5, wind: 0.6 }), leap({ range: [0, 14], radius: 3, height: 3, wind: 0.8, shock: true, cool: 4 }),
    lunge({ range: [1.5, 6], wind: 0.6, act: 0.4, speed: 13 }),
    { ...stomp({ rings: 3, cool: 8 }), p2: true }, { ...summon('geodling', 1), p2: true },
  ],
};

// ---------- creatures ----------
export class Enemy {
  constructor(g, kind, pos, boss = false) {
    this.g = g;
    this.kind = kind;
    this.boss = boss;
    const def = boss ? BOSSES[kind] : MOBS[kind];
    this.def = { ...def, dmg: def.dmg * (boss ? TUNE.bossDamage : TUNE.mobDamage) };
    this.attacks = boss ? BOSS_ATTACKS[kind] : MOB_ATTACKS[kind];
    this.c = buildCreature(boss ? 'boss_' + kind : kind);
    this.pos = this.c.group.position.copy(pos);
    this.radius = this.def.radius;
    this.hp = this.maxHp = Math.round(this.def.hp * (boss ? TUNE.bossHp : TUNE.mobHp));
    this.poise = this.def.poise;
    this.yaw = Math.random() * 6.28;
    this.state = boss ? 'rise' : 'idle';
    this.t = 0;
    this.alive = true;
    this.cool = 0.5 + Math.random();
    this.cools = new Map();
    this.squash = 1;
    this.hop = 0;
    this.glow = 0;
    this.tuck = 0;
    this.flash = 0;
    this.lag = this.hp; // delayed health bar
    this.barT = 0;
    this.phase = Math.random() * 6.28;
    this.home = pos.clone();
    this.knock = V();
    this.blink = Math.random() * 4;
    if (boss) { this.c.group.position.y = -5; this.poise = this.def.poise; }
    g.scene.add(this.c.group);
  }

  get height() { return this.boss ? this.radius * 2.1 : this.radius * 1.5; }
  dist() { return Math.hypot(this.g.player.pos.x - this.pos.x, this.g.player.pos.z - this.pos.z); }
  facePlayer() { this.yaw = Math.atan2(this.g.player.pos.x - this.pos.x, this.g.player.pos.z - this.pos.z); }
  turn(yaw, rate, dt) { this.yaw += wrap(yaw - this.yaw) * Math.min(1, rate * dt); }
  claws(x) { this.c.claws?.forEach((p) => { p.rotation.x = x; }); }

  // Move along the facing; true when a wall was hit.
  advance(speed, dt) {
    this.pos.x += Math.sin(this.yaw) * speed * dt;
    this.pos.z += Math.cos(this.yaw) * speed * dt;
    return this.g.world.collide(this.pos, this.radius);
  }
  strikePlayer(mult) {
    if (!this.hitDone && this.g.player.hurt(this.def.dmg * mult, this.pos)) this.hitDone = true;
  }
  touch(mult, pad) { if (this.dist() < this.radius + this.g.player.radius + pad) this.strikePlayer(mult); }
  front(reach, mult) {
    const p = this.g.player.pos;
    if (this.dist() - this.radius < reach && Math.abs(wrap(Math.atan2(p.x - this.pos.x, p.z - this.pos.z) - this.yaw)) < 1.1) this.strikePlayer(mult);
  }
  blast(r, mult) {
    const g = this.g;
    g.fx.ring(this.pos, 0xffd090, 0.3, r * 1.15, 0.35, { width: 0.8 });
    g.fx.chipsAt(this.pos.clone().setY(0.2), 0x9a8f80, this.boss ? 18 : 7, this.boss ? 6 : 3.5);
    g.fx.kick(this.boss ? 0.6 : 0.15);
    sfx.slam();
    if (this.dist() < r + 0.2) this.strikePlayer(mult);
  }

  hurt(dmg, from, poise) {
    if (!this.alive || this.state === 'rise') return;
    const crit = this.state === 'stagger';
    dmg = Math.round(dmg * (crit ? 1.4 : 1) * (0.93 + Math.random() * 0.14));
    this.hp -= dmg;
    this.flash = 1;
    this.barT = 5;
    this.aggro = true;
    const g = this.g, at = this.pos.clone().setY(this.height * 0.7).lerp(from.clone().setY(1.1), this.boss ? 0.45 : 0.25);
    g.ui.float(this.pos, dmg, crit ? 'crit' : '', this.height + 0.5);
    g.fx.flash(at, 0xffe0b0, crit ? 3 : 2);
    g.fx.sparksAt(at, 0xffd9a0, 10, 5, 0.4);
    g.fx.chipsAt(at, 0xb0a698, 5, 3.5, 0.11);
    sfx.hit();
    if (!this.boss) { this.knock.copy(this.pos).sub(from).setY(0).normalize().multiplyScalar(5); }
    if (this.hp <= 0) return this.die();
    if (!crit && !this.airborne && (this.poise -= poise) <= 0) {
      this.poise = this.def.poise;
      this.cancel();
      this.state = 'stagger';
      this.t = 0;
      if (this.boss) { g.ui.float(this.pos, 'Off balance!', 'crit', this.height + 1.2); sfx.crumble(); }
    }
  }

  cancel() {
    this.atk = null;
    this.airborne = false;
    this.hop = this.glow = this.tuck = 0;
    this.c.body.rotation.set(0, 0, 0);
    this.claws(0);
  }

  die() {
    this.alive = false;
    this.cancel();
    this.state = 'dead';
    this.t = 0;
    this.g.onKill(this);
  }

  pick() {
    // Touching bodies overlap slightly, so clamp or point-blank would count as out of range.
    const d = Math.max(0, this.dist() - this.radius - this.g.player.radius), late = this.hp < this.maxHp * 0.5, g = this.g;
    const ok = this.attacks.filter((a) => d >= a.range[0] && d <= a.range[1] && (!a.p2 || late) && !(this.cools.get(a) > g.time) && (!a.usable || a.usable(this, g)));
    // Avoid repeating a move, unless it is the only one that fits.
    const fresh = ok.filter((a) => a !== this.last), from = fresh.length ? fresh : ok;
    return from[Math.floor(Math.random() * from.length)];
  }

  update(dt) {
    const g = this.g;
    this.t += dt;
    if (this.state === 'dead') {
      const k = Math.min(1, this.t / (this.boss ? 1.6 : 0.4));
      this.c.group.scale.set(1 + k * 0.3, Math.max(0.01, 1 - k), 1 + k * 0.3);
      if (this.boss && Math.random() < 0.6) g.fx.sparksAt(this.pos.clone().setY(1.5), STONES[this.kind].color, 5, 7, 0.9);
      if (k >= 1) { this.gone = true; g.scene.remove(this.c.group); }
      return;
    }
    const near = this.dist();
    this.c.group.visible = near < 34;
    if (near > 40 && !this.boss) return;

    const haste = this.boss && this.hp < this.maxHp * 0.5 ? 1.12 : 1, playerDead = g.player.state === 'dead';
    let moving = 0;
    if (this.state === 'rise') {
      const k = Math.min(1, this.t / 2);
      this.pos.y = -5 * (1 - k) ** 2;
      this.facePlayer();
      g.fx.kick(0.25);
      if (Math.random() < 0.5) g.fx.chipsAt(this.pos.clone().setY(0.2).add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3)), STONES[this.kind].color, 2, 5);
      if (k >= 1) { this.pos.y = 0; this.state = 'chase'; this.t = 0; this.aggro = true; this.blast(2.2, 0.4); }
    } else if (this.state === 'stagger') {
      this.c.body.rotation.z = Math.sin(this.t * 9) * 0.04;
      this.c.body.rotation.x += (0.14 - this.c.body.rotation.x) * Math.min(1, dt * 8);
      this.squash += (0.82 - this.squash) * Math.min(1, dt * 12);
      if (this.t > (this.boss ? 2.4 : 0.75)) { this.c.body.rotation.z = 0; this.state = 'chase'; this.cool = 0.3; }
    } else if (this.atk) this.runAttack(dt * haste);
    else {
      this.squash += (1 - this.squash) * Math.min(1, dt * 9);
      this.c.body.rotation.x *= Math.max(0, 1 - dt * 10);
      this.cool -= dt * haste;
      const flow = g.world.flowAt(this.pos);
      if (!this.aggro) {
        // potter about near home
        if ((this.wander = (this.wander ?? 1) - dt) < 0) { this.wander = 1.5 + Math.random() * 3; this.goal = Math.random() < 0.55 ? Math.random() * 6.28 : null; }
        if (this.goal != null) {
          if (this.pos.distanceTo(this.home) > 5) this.goal = Math.atan2(this.home.x - this.pos.x, this.home.z - this.pos.z);
          this.turn(this.goal, 5, dt);
          this.advance(this.def.speed * 0.35, dt);
          moving = 0.5;
        }
        if (!playerDead && near < TUNE.sight && g.world.los(this.pos, g.player.pos)) {
          this.aggro = true;
          this.cool = 0.9 + Math.random() * 0.6;
          this.flash = 0.6;
          this.barT = 3;
          g.see('mob', this.kind);
          sfx.grunt();
        }
      } else if (playerDead || (!this.boss && (near > TUNE.leash || flow > 9 || flow < 0))) { if (!this.boss) this.aggro = false; } else {
        const see = this.boss || g.world.los(this.pos, g.player.pos), dir = V();
        if (see) dir.copy(g.player.pos).sub(this.pos).setY(0).normalize(); else g.world.flowDir(this.pos, dir);
        this.turn(Math.atan2(dir.x, dir.z), this.boss ? 5 : 8, dt);
        const gap = near - this.radius - g.player.radius, want = this.kind === 'shardhog' && !this.boss ? 4.5 : 0.7;
        const a = see && this.cool <= 0 && (this.boss || g.enemies.filter((e) => e.atk && !e.boss).length < TUNE.attackers) && this.pick();
        if (a) this.begin(a);
        else if (gap > want) { this.advance(this.def.speed * haste, dt); moving = 1; } else if (gap < want - 1.5) { this.advance(-this.def.speed * 0.7, dt); moving = 0.7; }
      }
    }

    // keep creatures from stacking up
    for (const e of g.enemies) {
      if (e === this || !e.alive || this.airborne || this.boss) continue;
      const dx = this.pos.x - e.pos.x, dz = this.pos.z - e.pos.z, d = Math.hypot(dx, dz) || 0.01, min = (this.radius + e.radius) * 0.95;
      if (d < min) { this.pos.x += (dx / d) * (min - d) * 0.5; this.pos.z += (dz / d) * (min - d) * 0.5; }
    }
    this.pos.addScaledVector(this.knock, dt);
    this.knock.multiplyScalar(Math.max(0, 1 - dt * 8));
    if (!this.airborne) g.world.collide(this.pos, this.radius);
    this.animate(dt, moving);
  }

  begin(a) {
    this.atk = a;
    this.last = a;
    this.part = 'wind';
    this.k = 0;
    this.hitDone = false;
    if (a.cool) this.cools.set(a, this.g.time + a.cool);
  }

  runAttack(dt) {
    const a = this.atk, g = this.g;
    if (this.part === 'wind') {
      this.k += dt / (a.wind * TUNE.windup);
      a.windup(this, Math.min(1, this.k));
      // It commits to a direction early, so walking sideways is often enough.
      if (this.k < 0.6) this.turn(Math.atan2(g.player.pos.x - this.pos.x, g.player.pos.z - this.pos.z), 9, dt);
      if (this.k >= 1) {
        this.part = 'act';
        this.k = 0;
        this.glow = 0;
        a.begin?.(this, g);
      }
    } else if (this.part === 'act') {
      this.k += dt / (a.actTime ?? a.act);
      a.active(this, Math.min(1, this.k), dt, g);
      if (this.atk !== a) return; // staggered or defeated in the middle
      if (this.k >= 1) { a.end?.(this, g); this.part = 'rec'; this.k = 0; this.tuck = 0; }
    } else {
      this.k += dt / a.rec;
      this.squash += (0.93 - this.squash) * Math.min(1, dt * 10);
      this.c.body.rotation.x *= Math.max(0, 1 - dt * 8);
      if (this.k >= 1) { this.cancel(); const [lo, hi] = this.boss ? TUNE.bossPause : TUNE.mobPause; this.cool = lo + Math.random() * (hi - lo); }
    }
  }

  animate(dt, moving) {
    const c = this.c, t = this.g.time + this.phase;
    c.group.rotation.y = this.yaw;
    // Stone does not stretch: `squash` only makes the body crouch or rise a little.
    const pace = this.boss ? 4 : 7, stride = moving * Math.sin(t * pace);
    c.body.position.y = this.hop + Math.abs(stride) * 0.04;
    c.body.scale.y = (1 + (this.squash - 1) * 0.35) * (1 + Math.sin(t * 1.8) * 0.008);
    c.feet.forEach((f, i) => { f.rotation.x = stride * (i % 4 === 0 || i % 4 === 3 ? 0.55 : -0.55); f.scale.setScalar(1 - this.tuck * 0.8); });
    c.head?.scale.setScalar(1 - this.tuck * 0.7);
    if (!this.atk) c.claws?.forEach((p, i) => { p.rotation.x += ((i ? stride : -stride) * 0.35 - p.rotation.x) * Math.min(1, dt * 10); });

    if ((this.blink -= dt) < 0) this.blink = 1.5 + Math.random() * 4;
    const dizzy = this.state === 'stagger', lid = dizzy ? 0.25 : this.blink < 0.12 ? 0.08 : 1;
    c.eyes.forEach((e) => { e.scale.y += (lid - e.scale.y) * Math.min(1, dt * 30); });

    // brighten when hurt, and pulse during wind-ups so attacks are easy to read
    this.flash = Math.max(0, this.flash - dt * 7);
    const warn = this.atk && this.part === 'wind' ? 0.28 * Math.min(1, this.k * 1.4) + this.glow * 0.25 : 0, lit = this.flash + warn;
    for (const m of c.mats) {
      if (lit > 0.01) { m.emissive.setRGB(1, 0.82 - warn * 0.5, 0.6 - warn * 0.9); m.emissiveIntensity = lit * 0.9 + (m.userData.e ? m.userData.i * 0.4 : 0); } else { m.emissive.setHex(m.userData.e); m.emissiveIntensity = m.userData.i; }
    }
    this.barT -= dt;
    this.lag += (this.hp - this.lag) * Math.min(1, dt * 3);
  }

  remove() { this.g.scene.remove(this.c.group); }
}

// ---------- projectiles and ground shocks ----------
export class Hazards {
  constructor(g) { this.g = g; this.shots = []; this.shocks = []; }

  addShot(e, a, speed, dmg, kind) {
    const s = STONES[kind], m = new THREE.Mesh(crystalGeo, new THREE.MeshStandardMaterial({ color: s.color, emissive: s.glow, emissiveIntensity: 1.6, flatShading: true }));
    m.scale.set(0.14, 0.62, 0.14);
    m.rotation.set(Math.PI / 2, a, 0, 'YXZ');
    const d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    m.position.copy(e.pos).addScaledVector(d, e.radius * 0.8).setY(1);
    const glow = glowSprite(s.glow, 1.1, 0.7);
    glow.scale.set(1.1 / 0.14, 1.1 / 0.62, 1);
    m.add(glow);
    this.g.scene.add(m);
    this.shots.push({ m, v: d.multiplyScalar(speed), dmg, life: 3, c: s.color, from: e.pos.clone() });
  }

  addShock(p, dmg, speed, max) {
    this.g.fx.ring(p, 0xffb060, 1, max, max / speed, { width: 0.7 });
    this.shocks.push({ p: p.clone(), r: 1, speed, max, dmg });
  }

  update(dt) {
    const g = this.g, pl = g.player;
    this.shots = this.shots.filter((s) => {
      s.m.position.addScaledVector(s.v, dt);
      s.life -= dt;
      const p = s.m.position, d = Math.hypot(p.x - pl.pos.x, p.z - pl.pos.z);
      const hit = d < 0.55 && pl.hurt(s.dmg, s.from), wall = g.world.solidAt(p.x, p.z);
      if (!hit && !wall && s.life > 0) return true;
      g.fx.sparksAt(p, s.c, 8, 3, 0.4);
      this.drop(s.m);
      return false;
    });
    this.shocks = this.shocks.filter((s) => {
      s.r += s.speed * dt;
      if (!s.hit && Math.abs(Math.hypot(pl.pos.x - s.p.x, pl.pos.z - s.p.z) - s.r) < 0.5) s.hit = pl.hurt(s.dmg, s.p);
      return s.r < s.max;
    });
  }

  drop(m) { this.g.scene.remove(m); m.material.dispose(); }
  clear() { this.shots.forEach((s) => this.drop(s.m)); this.shots = []; this.shocks = []; }
}
