import * as THREE from 'three';
import { buildPlayer, buildPickaxe } from './models.js';
import { PICK_TIERS, STONES, TUNE } from './config.js';
import { Trail } from './fx.js';
import { sfx } from './audio.js';

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k) => k * k * (3 - 2 * k);

// Keyframe lookup: list of [time, value], eased between neighbours.
function kf(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [b, vb] = keys[i], [a, va] = keys[i - 1];
    if (t <= b) return va + (vb - va) * ease((t - a) / (b - a));
  }
  return keys.at(-1)[1];
}

// Times are fractions of `dur`. chain = when the next swing or roll may begin.
const SWINGS = {
  light0: { dur: 0.58, hit: [0.3, 0.52], chain: 0.62, st: 13, dmg: 18, step: 2.6, style: 'chop' },
  light1: { dur: 0.58, hit: [0.28, 0.54], chain: 0.62, st: 13, dmg: 18, step: 2.6, style: 'sweep' },
  light2: { dur: 0.74, hit: [0.36, 0.52], chain: 0.76, st: 16, dmg: 26, step: 4, style: 'chop' },
  heavy: { dur: 1.05, hit: [0.5, 0.62], chain: 0.84, st: 27, dmg: 44, step: 4.5, style: 'slam' },
};
const ROLL = 0.56, BACKSTEP = 0.36, IFRAMES = TUNE.iframes, DRINK = 0.9;

export class Player {
  constructor(game) {
    this.g = game;
    this.m = buildPlayer();
    this.pos = this.m.group.position;
    this.radius = 0.4;
    this.vel = new THREE.Vector3();
    this.knock = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, 1);
    this.yaw = 0;
    this.trail = new Trail(game.scene);
    this.lamp = new THREE.PointLight(0xffd9a0, 6, 10, 1.4);
    game.scene.add(this.m.group, this.lamp);
    this.walk = 0;
    this.applyUpgrades();
    this.reset();
  }

  applyUpgrades() {
    const { up, relics } = this.g.save;
    this.maxHp = TUNE.playerHp + up.charm * 15 + (relics.sandstone ? 25 : 0);
    this.maxSt = 100;
    this.maxFlasks = TUNE.flasks + (relics.geode ? 2 : 0);
    this.heal = TUNE.heal + up.charm * 8;
    this.dmgMul = 1 + up.head * 0.3;
    this.speedMul = 1 + up.haft * 0.06;
    this.costMul = 1 - up.haft * 0.07;
    this.tier = up.head;
    if (this.pick) this.m.hand.remove(this.pick.group);
    this.pick = buildPickaxe(this.tier);
    this.m.hand.add(this.pick.group);
    const t = PICK_TIERS[this.tier];
    this.trailColor = new THREE.Color(t.glow || t.color);
    if (t.glow) this.trailColor.multiplyScalar(4);
  }

  reset() {
    this.hp = this.maxHp;
    this.st = this.maxSt;
    this.flasks = this.maxFlasks;
    this.setState('free');
    this.stDelay = 0;
    this.safe = 0;
    this.calm = 0; // seconds since the last blow given or taken
    this.combo = 0;
    this.comboT = 0;
    this.buffer = null;
    this.knock.set(0, 0, 0);
    this.m.tumble.rotation.set(0, 0, 0);
  }

  setState(s) { this.state = s; this.t = 0; this.done = false; }
  get invulnerable() {
    return this.safe > 0 || this.state === 'dead' || (this.state === 'roll' && this.t < (this.back ? 0.22 : IFRAMES));
  }

  spend(n) {
    if (this.st <= 0) return false;
    this.st = Math.max(-10, this.st - n);
    this.stDelay = 0.55;
    return true;
  }

  // Direction asked for by the keys, relative to the camera.
  wish(out) {
    const i = this.g.input, f = (i.down('KeyW') ? 1 : 0) - (i.down('KeyS') ? 1 : 0), r = (i.down('KeyD') ? 1 : 0) - (i.down('KeyA') ? 1 : 0);
    const y = this.g.camYaw;
    out.set(Math.sin(y) * f - Math.cos(y) * r, 0, Math.cos(y) * f + Math.sin(y) * r);
    if (out.lengthSq() < 0.01) return false;
    out.normalize();
    return true;
  }

  hurt(dmg, from) {
    if (this.state === 'dead') return false;
    if (this.invulnerable) {
      if (this.state === 'roll' && !this.dodged) { this.dodged = true; this.g.ui.float(this.pos, 'Dodged', 'dodge', 2); this.st = Math.min(this.maxSt, this.st + 8); }
      return false;
    }
    dmg = Math.round(dmg * (0.92 + Math.random() * 0.16));
    this.hp -= dmg;
    this.safe = TUNE.grace;
    this.calm = 0;
    this.g.ui.hurt();
    this.g.fx.kick(0.55);
    this.g.fx.sparksAt(this.pos.clone().setY(1.1), 0xffb070, 12, 4);
    this.g.hitstop = 0.07;
    sfx.hurt();
    this.knock.copy(this.pos).sub(from).setY(0).normalize().multiplyScalar(7);
    this.m.flask.visible = false;
    if (this.hp <= 0) { this.hp = 0; this.setState('dead'); this.g.onDeath(); } else this.setState('stagger');
    return true;
  }

  start(action) {
    const g = this.g;
    if (action === 'roll') {
      if (!this.spend(18)) return sfx.empty();
      this.back = !this.wish(this.dir);
      if (this.back) this.dir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      else this.yaw = Math.atan2(this.dir.x, this.dir.z);
      this.dodged = false;
      this.combo = 0;
      sfx.roll();
      this.setState('roll');
    } else if (action === 'drink') {
      if (this.flasks <= 0) { sfx.empty(); g.ui.toast('Your flasks are empty'); return; }
      this.m.flask.visible = true;
      this.setState('drink');
    } else {
      const key = action === 'heavy' ? 'heavy' : 'light' + this.combo, s = SWINGS[key];
      if (!this.spend(s.st * this.costMul)) return sfx.empty();
      this.sw = s;
      this.isHeavy = action === 'heavy';
      this.combo = this.isHeavy ? 0 : (this.combo + 1) % 3;
      this.hitSet = new Set();
      this.mined = false;
      this.swung = false;
      this.aim();
      this.setState('swing');
    }
  }

  // Face the locked target, else a creature in front, else where the keys or camera point.
  aim() {
    const g = this.g, d = new THREE.Vector3();
    if (g.lock) this.yaw = Math.atan2(g.lock.pos.x - this.pos.x, g.lock.pos.z - this.pos.z);
    else {
      this.yaw = this.wish(d) ? Math.atan2(d.x, d.z) : g.camYaw;
      let best = 1.1;
      for (const e of g.enemies) {
        if (!e.alive) continue;
        const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
        if (Math.hypot(dx, dz) - e.radius > 2.6) continue;
        const a = wrap(Math.atan2(dx, dz) - this.yaw);
        if (Math.abs(a) < Math.abs(best)) best = a;
      }
      if (Math.abs(best) < 1.1) this.yaw += best;
    }
  }

  strike() {
    const g = this.g, reach = this.isHeavy ? 2.5 : 2.15, arc = this.sw.style === 'sweep' ? 1.35 : 0.95;
    for (const e of g.enemies) {
      if (!e.alive || this.hitSet.has(e)) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z, d = Math.hypot(dx, dz) - e.radius;
      if (d > reach || (d > 0.3 && Math.abs(wrap(Math.atan2(dx, dz) - this.yaw)) > arc)) continue;
      this.hitSet.add(e);
      this.calm = 0;
      e.hurt(this.sw.dmg * this.dmgMul, this.pos, this.isHeavy ? 45 : 18);
      g.hitstop = this.isHeavy ? 0.11 : 0.055;
      g.fx.kick(this.isHeavy ? 0.45 : 0.2);
    }
    if (this.mined || this.hitSet.size) return;
    for (const r of [0.6, 1.1, 1.6]) {
      const x = g.world.cellOf(this.pos.x + Math.sin(this.yaw) * r), z = g.world.cellOf(this.pos.z + Math.cos(this.yaw) * r);
      const res = g.world.damage(x, z, this.sw.dmg * this.dmgMul);
      if (!res) continue;
      this.mined = true;
      const at = this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw) * 1.1, 1.25, Math.cos(this.yaw) * 1.1));
      g.onMine(res, at, this.isHeavy);
      break;
    }
  }

  update(dt) {
    const g = this.g, i = g.input, wish = new THREE.Vector3(), moving = this.wish(wish);
    this.t += dt;
    this.safe -= dt;
    this.comboT -= dt;
    this.calm += dt;
    if (this.calm > TUNE.regenDelay && this.state !== 'dead') this.hp = Math.min(this.maxHp, this.hp + TUNE.regen * dt);
    if ((this.stDelay -= dt) <= 0) this.st = Math.min(this.maxSt, this.st + 55 * dt * (this.state === 'drink' ? 0.4 : 1));

    if (g.state === 'play') {
      if (i.hit('Space')) this.buffer = ['roll', 0.35];
      else if (i.hit('Mouse0', 'KeyJ')) this.buffer = ['light', 0.35];
      else if (i.hit('Mouse2', 'KeyK')) this.buffer = ['heavy', 0.35];
      else if (i.hit('KeyR')) this.buffer = ['drink', 0.2];
    }
    if (this.buffer && (this.buffer[1] -= dt) <= 0) this.buffer = null;

    const k = this.state === 'swing' ? this.t / (this.sw.dur / this.speedMul) : 0;
    const canAct = this.state === 'free' || (this.state === 'swing' && k > this.sw.chain) || (this.state === 'roll' && this.t > (this.back ? BACKSTEP : ROLL) * 0.85);
    if (canAct && this.buffer) {
      if (this.state === 'free' && this.comboT <= 0) this.combo = 0;
      const a = this.buffer[0];
      this.buffer = null;
      this.start(a);
    }

    let speed = 0;
    this.sprint = false;
    switch (this.state) {
      case 'free':
        if (moving) {
          this.sprint = i.down('ShiftLeft', 'ShiftRight') && this.st > 0;
          speed = this.sprint ? 7.1 : 4.6;
          if (this.sprint) { this.st -= 13 * dt; this.stDelay = 0.35; }
          this.dir.lerp(wish, Math.min(1, dt * 14)).normalize();
          const face = g.lock && !this.sprint ? Math.atan2(g.lock.pos.x - this.pos.x, g.lock.pos.z - this.pos.z) : Math.atan2(wish.x, wish.z);
          this.yaw += wrap(face - this.yaw) * Math.min(1, dt * 13);
        } else if (g.lock) this.yaw += wrap(Math.atan2(g.lock.pos.x - this.pos.x, g.lock.pos.z - this.pos.z) - this.yaw) * Math.min(1, dt * 10);
        break;
      case 'roll': {
        const d = this.back ? BACKSTEP : ROLL, q = this.t / d;
        speed = this.back ? 7 * (1 - q) : 9.6 * (1 - q * q * 0.75);
        if (q >= 1) this.setState('free');
        break;
      }
      case 'swing': {
        const s = this.sw, now = this.t / (s.dur / this.speedMul);
        if (now < s.hit[1]) {
          this.dir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
          speed = now > s.hit[0] * 0.5 ? s.step : 0.4;
        }
        if (now >= s.hit[0] && !this.swung) { this.swung = true; (this.isHeavy ? sfx.heavy : sfx.swing)(); }
        if (now >= s.hit[0] && now <= s.hit[1] + 0.05) this.strike();
        if (this.isHeavy && now >= s.hit[1] && !this.done) { this.done = true; this.heavyLand(); }
        if (now >= 1) { this.comboT = 0.35; this.setState('free'); }
        break;
      }
      case 'drink':
        if (moving) { speed = 1.7; this.dir.copy(wish); this.yaw += wrap(Math.atan2(wish.x, wish.z) - this.yaw) * Math.min(1, dt * 6); }
        if (this.t > DRINK * 0.6 && !this.done) {
          this.done = true;
          this.flasks--;
          this.hp = Math.min(this.maxHp, this.hp + this.heal);
          g.fx.sparksAt(this.pos.clone().setY(1.2), 0x60ffa0, 22, 2, 0.9, -2);
          sfx.drink();
        }
        if (this.t > DRINK) { this.m.flask.visible = false; this.setState('free'); }
        break;
      case 'stagger':
        if (this.t > 0.38) this.setState('free');
        break;
    }

    this.vel.copy(this.dir).multiplyScalar(speed);
    const steps = 2;
    for (let n = 0; n < steps; n++) {
      this.pos.addScaledVector(this.vel, dt / steps).addScaledVector(this.knock, dt / steps);
      for (const e of g.enemies) {
        if (!e.alive || e.airborne) continue;
        const dx = this.pos.x - e.pos.x, dz = this.pos.z - e.pos.z, d = Math.hypot(dx, dz) || 0.01, min = e.radius * 0.85 + this.radius;
        if (d < min) { this.pos.x += (dx / d) * (min - d); this.pos.z += (dz / d) * (min - d); }
      }
      g.world.collide(this.pos, this.radius);
    }
    this.knock.multiplyScalar(Math.max(0, 1 - dt * 9));
    this.animate(dt, speed);
  }

  heavyLand() {
    const g = this.g, p = this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw) * 1.6, 0, Math.cos(this.yaw) * 1.6));
    g.fx.kick(0.3);
    if (!g.save.relics.amethyst) { g.fx.ring(p, 0xffe0b0, 0.2, 1.3, 0.25); return; }
    g.fx.ring(p, STONES.amethyst.glow, 0.3, 3.4, 0.35, { width: 0.8 });
    g.fx.sparksAt(p, STONES.amethyst.color, 24, 6);
    for (const e of g.enemies) if (e.alive && !this.hitSet.has(e) && e.pos.distanceTo(p) - e.radius < 3.2) e.hurt(20 * this.dmgMul, p, 25);
  }

  animate(dt, speed) {
    const m = this.m, t = this.t, lerp = (o, a, v, r = 14) => { o[a] += (v - o[a]) * Math.min(1, dt * r); };
    m.group.rotation.y = this.yaw;
    this.walk += dt * (this.state === 'roll' ? 0 : speed) * 2.1;
    const amp = Math.min(1, speed / 5) * (this.state === 'free' || this.state === 'drink' ? 1 : 0.3), sw = Math.sin(this.walk) * amp;
    const idle = Math.sin(this.g.time * 2) * 0.03;
    lerp(m.legR.rotation, 'x', sw * 0.9, 20);
    lerp(m.legL.rotation, 'x', -sw * 0.9, 20);
    m.root.position.y = -0.75 + Math.abs(Math.cos(this.walk)) * 0.06 * amp;
    let armX = -0.35 - sw * 0.5, armZ = -0.12, armL = sw * 0.7, twist = sw * 0.12, lean = this.sprint ? 0.32 : 0.06 * amp, pickX = -0.5, pickZ = 0, rate = 14;

    if (this.state === 'swing') {
      const s = this.sw, k = t / (s.dur / this.speedMul), [a, b] = s.hit;
      rate = 60;
      if (s.style === 'sweep') {
        armX = kf(k, [[0, -0.6], [a, -1.45], [b, -1.45], [1, -0.4]]);
        twist = kf(k, [[0, 0], [a * 0.9, -1.35], [b, 1.25], [0.75, 1.0], [1, 0]]);
        pickX = kf(k, [[0, -0.5], [a, 1.4], [b, 1.4], [1, -0.5]]);
        pickZ = kf(k, [[0, 0], [a, -1.5], [b, -1.5], [1, 0]]);
        lean = 0.12;
      } else {
        const up = s.style === 'slam' ? -3.0 : -2.75, wait = s.style === 'slam' ? 0.24 : a * 0.8;
        armX = kf(k, [[0, -0.5], [wait, up], [a * 0.92, up - 0.12], [b, -0.65], [0.8, -0.6], [1, -0.4]]);
        lean = kf(k, [[0, 0], [a, -0.25], [b, s.style === 'slam' ? 0.75 : 0.45], [0.78, 0.4], [1, 0]]);
        twist = kf(k, [[0, 0], [a, -0.35], [b, 0.35], [1, 0]]);
        pickX = kf(k, [[0, -0.5], [a, -0.35], [b, 0.35], [1, -0.5]]);
        armZ = 0.18;
        if (s.style === 'slam') armL = armX * 0.92;
      }
    } else if (this.state === 'drink') {
      armL = kf(t / DRINK, [[0, 0], [0.3, -2.3], [0.8, -2.3], [1, 0]]);
      lean = -0.12;
      rate = 30;
    } else if (this.state === 'stagger') { lean = -0.4; armX = 0.5; armL = 0.5; rate = 25; }

    if (this.state === 'roll' && !this.back) {
      m.tumble.rotation.x = Math.min(1, t / (ROLL * 0.92)) * Math.PI * 2;
      const c = Math.sin(Math.min(1, t / ROLL) * Math.PI);
      m.tumble.scale.setScalar(1 - c * 0.22);
      m.tumble.position.y = 0.75 - c * 0.2;
      lean = 0.9; armX = -1.3; armL = -1.3;
    } else if (this.state === 'dead') {
      m.tumble.rotation.x = kf(t, [[0, 0], [0.35, -0.25], [0.9, 1.5]]);
      m.tumble.position.y = kf(t, [[0, 0.75], [0.4, 0.55], [0.9, 0.28]]);
      armX = -1.9; armL = -1.9;
    } else {
      m.tumble.rotation.x = 0;
      m.tumble.scale.setScalar(1);
      m.tumble.position.y = 0.75;
    }
    lerp(m.armR.rotation, 'x', armX, rate);
    lerp(m.armR.rotation, 'z', armZ, rate);
    lerp(m.armL.rotation, 'x', armL, rate);
    lerp(m.torso.rotation, 'x', lean + idle, rate);
    lerp(m.torso.rotation, 'y', twist, rate);
    lerp(m.head.rotation, 'y', -twist * 0.6, rate);
    lerp(this.pick.group.rotation, 'x', pickX, rate);
    lerp(this.pick.group.rotation, 'z', pickZ, rate);
    m.scarf.forEach((s, n) => lerp(s.rotation, 'x', (n ? 0 : 0.15) + Math.min(1.1, speed * 0.1) * (n ? 0.22 : 1) + Math.sin(this.g.time * 5 - n) * 0.08, 8));

    // blink while the post-hit grace period lasts
    m.group.visible = !this.hidden && (this.state === 'dead' || this.safe <= 0 || this.safe > TUNE.grace - 0.15 || Math.sin(this.g.time * 45) > -0.3);
    this.lamp.position.set(this.pos.x + Math.sin(this.yaw) * 0.4, 3.1, this.pos.z + Math.cos(this.yaw) * 0.4);
    m.group.updateWorldMatrix(true, true);
    const k = this.state === 'swing' ? t / (this.sw.dur / this.speedMul) : -1;
    this.trail.update(dt, k > 0 && k >= this.sw.hit[0] * 0.75 && k <= this.sw.hit[1] + 0.05, this.pick.tip, this.pick.inner, this.trailColor);
  }
}
