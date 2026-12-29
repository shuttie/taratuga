import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import '@fontsource/cinzel/500.css';
import '@fontsource/cinzel/600.css';
import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/500.css';
import './style.css';
import { ZONES, BIOMES, STONES, BOSSES, STONES_TO_WAKE, TUNE, UPGRADES, ORES_PER_ZONE, upgradeCost } from './config.js';
import { World, glowSprite } from './world.js';
import { Player, wrap } from './player.js';
import { Enemy, Hazards } from './enemies.js';
import { buildGem } from './models.js';
import { Fx } from './fx.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { initAudio, setMusic, sfx, toggleMute } from './audio.js';

const SAVE_KEY = 'taratuga-save-1';
const $ = (s) => document.querySelector(s);
const per = (v) => Object.fromEntries(BIOMES.map((z) => [z, v]));
const freshSave = () => ({
  seed: (Math.random() * 1e9) | 0, glimmer: 0, up: { head: 0, haft: 0, charm: 0 },
  stones: per(0), found: per(false), relics: per(false), seen: {}, lost: null, won: false,
});

function loadSave() {
  try { return { ...freshSave(), ...JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') }; } catch { return freshSave(); }
}

class Game {
  constructor() {
    const canvas = $('#view');
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 160);
    this.input = new Input(canvas);
    this.input.onUnlock = () => { if (this.state === 'play') this.pause(); };

    this.hasSave = !!localStorage.getItem(SAVE_KEY);
    this.build(loadSave());
    this.setupPost();
    this.bind();
    this.setState('title');
    this.clock = new THREE.Timer();
    this.renderer.setAnimationLoop((t) => { this.clock.update(t); this.frame(Math.min(0.05, this.clock.getDelta())); });
  }

  // (Re)creates the whole level from a save.
  build(save) {
    this.save = save;
    this.ui?.clearBars();
    if (this.scene) this.scene.traverse((o) => { o.geometry?.dispose?.(); });
    const s = this.scene = new THREE.Scene();
    this.fogColor = new THREE.Color(ZONES.hub.fog);
    s.background = this.fogColor;
    s.fog = new THREE.FogExp2(this.fogColor, 0.034);
    s.fog.color = this.fogColor;
    // Soft fill so unlit rock stays readable; the torches do the rest.
    s.add(new THREE.HemisphereLight(0xb9bcc6, 0x77706a, 1.25));
    this.moon = new THREE.DirectionalLight(0xd9dce6, 0.9);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.04;
    Object.assign(this.moon.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 60 });
    s.add(this.moon, this.moon.target);

    this.time = 0;
    this.hitstop = 0;
    this.enemies = [];
    this.pickups = [];
    this.lock = null;
    this.boss = null;
    this.world = new World(s, save.seed);
    // Dug tunnels are not saved, so lost glimmer may now be inside rock.
    if (save.lost) Object.assign(save.lost, this.world.nearestOpen(save.lost));
    this.fx = new Fx(s);
    this.hazards = new Hazards(this);
    this.player = new Player(this);
    this.ui ??= new UI(this);
    this.camYaw = Math.PI;
    this.camPitch = 0.3;
    this.camDist = 5;
    this.zone = null;
    this.lostOrb = glowSprite(0xffe08a, 1.6, 1);
    this.lostOrb.visible = false;
    s.add(this.lostOrb);
    this.updateReady();
    this.toHearth();
    this.populate();
    this.ui.refresh();
    if (this.composer) this.composer.passes[0].scene = s;
  }

  setupPost() {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.4, 0.9));
    this.composer.addPass(new OutputPass());
    const size = () => {
      const r = Math.min(devicePixelRatio, 1.5);
      this.renderer.setPixelRatio(r);
      this.renderer.setSize(innerWidth, innerHeight, false);
      this.composer.setPixelRatio(r);
      this.composer.setSize(innerWidth, innerHeight);
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
    };
    size();
    addEventListener('resize', size);
  }

  bind() {
    const start = () => { initAudio(); this.setState('play'); this.zone = null; };
    $('#continue').hidden = !this.hasSave;
    $('#continue').onclick = start;
    addEventListener('pagehide', () => { if (this.state !== 'title') this.persist(); });
    $('#new').onclick = (e) => {
      // Ask once before replacing an existing save.
      if (this.hasSave && !this.sure) { this.sure = true; e.target.textContent = 'Erase the old save and begin?'; return; }
      if (this.hasSave) this.build(freshSave());
      this.persist();
      start();
      this.ui.toast('Mine the glowing ore. Five of a kind wakes the guardian of that quarter.');
    };
    $('#resume').onclick = () => this.setState('play');
    $('#leave').onclick = () => this.setState('play');
    $('#tocodex').onclick = () => { this.back = 'pause'; this.setState('codex'); };
    $('#closecodex').onclick = () => this.setState(this.back ?? 'play');
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'KeyM') this.ui.toast(toggleMute() ? 'Sound off' : 'Sound on');
      const codex = e.code === 'KeyB' || e.code === 'Tab', esc = e.code === 'Escape';
      if (this.state === 'play' && codex) { this.back = 'play'; this.setState('codex'); }
      else if (this.state === 'codex' && (codex || esc)) this.setState(this.back ?? 'play');
      else if (this.state === 'play' && esc) this.pause();
      else if (this.state === 'pause' && esc) this.setState('play');
      else if (this.state === 'rest' && (esc || e.code === 'KeyE')) this.setState('play');
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'play') this.pause(); });
  }

  pause() { this.persist(); this.setState('pause'); }

  setState(s) {
    this.state = s;
    for (const id of ['title', 'pause', 'rest', 'codex']) this.ui.show('#' + id, s === id);
    this.ui.show('#hud', s !== 'title');
    if (s === 'codex') this.ui.codex();
    if (s === 'rest') this.ui.rest();
    if (s === 'play') this.input.enable(); else if (s !== 'dead') this.input.disable();
    if (s !== 'title') setMusic(this.boss ? 'boss' : 'explore');
  }

  persist() {
    this.hasSave = true;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch { /* private mode: play on without saving */ }
  }

  // ---------- population ----------
  addEnemy(kind, pos, boss = false) {
    const e = new Enemy(this, kind, pos, boss);
    this.enemies.push(e);
    return e;
  }

  populate() {
    this.enemies.forEach((e) => e.remove());
    this.enemies = [];
    this.lock = null;
    this.hazards.clear();
    const native = { sandstone: 'dunelet', amethyst: 'shardhog', gold: 'nugget', geode: 'geodling' };
    for (const z of BIOMES) this.world.spawnCells(z, TUNE.mobsPerZone, Math.random).forEach((p, i) => this.addEnemy(i % 3 === 0 ? 'pebbling' : native[z], p));
  }

  updateReady() {
    this.ready = Object.fromEntries(BIOMES.map((z) => [z, this.save.stones[z] >= STONES_TO_WAKE && !this.save.relics[z]]));
  }

  toHearth() {
    this.player.pos.copy(this.world.hearthPos).add(new THREE.Vector3(0, 0, 2.6));
    this.player.yaw = Math.PI;
    this.camYaw = Math.PI;
    this.player.reset();
  }

  see(type, kind) {
    const k = type === 'boss' ? 'boss_' + kind : kind;
    if (!this.save.seen[k]) { this.save.seen[k] = true; if (type !== 'boss') this.ui.toast('New bestiary entry'); }
  }

  // ---------- rewards ----------
  earn(n, pos) {
    n = Math.round(n * (this.save.relics.gold ? 1.4 : 1));
    this.save.glimmer += n;
    this.ui.earn(n);
    if (pos) this.ui.float(pos, '+' + n, 'money', 1.9);
  }

  drop(pos, amount, color = 0xffd060) {
    const n = Math.min(12, 2 + Math.floor(amount / 14));
    for (let i = 0; i < n; i++) {
      const m = glowSprite(color, 0.42, 1), a = Math.random() * 6.28;
      m.position.set(pos.x, 0.8, pos.z);
      this.scene.add(m);
      this.pickups.push({ m, v: new THREE.Vector3(Math.cos(a) * 2.5, 3 + Math.random() * 2.5, Math.sin(a) * 2.5), t: 0, value: Math.floor(amount / n) + (i < amount % n ? 1 : 0) });
    }
  }

  dropGem(pos, kind) {
    const m = buildGem(kind), glow = glowSprite(STONES[kind].glow, 1.8, 0.7);
    m.add(glow);
    m.position.copy(pos).setY(1.2);
    this.scene.add(m);
    this.pickups.push({ m, v: new THREE.Vector3(0, 4.5, 0), t: -0.5, gem: kind });
  }

  collect(p) {
    this.scene.remove(p.m);
    if (!p.gem) { this.earn(p.value); sfx.coin(); return; }
    const k = p.gem, s = STONES[k], { save } = this;
    this.earn(s.value, this.player.pos);
    save.stones[k]++;
    save.found[k] = true;
    sfx.gem();
    this.fx.sparksAt(this.player.pos.clone().setY(1.2), s.color, 26, 4, 0.8, 0);
    this.ui.toast(`<b style="color:#${s.color.toString(16)}">${s.name}</b> collected`);
    const was = this.ready[k];
    this.updateReady();
    if (this.ready[k] && !was) {
      sfx.rumble();
      this.fx.kick(0.7);
      this.ui.banner('A guardian wakes', `${BOSSES[k].name}, ${ZONES[k].dir}. Follow the mark on the compass.`, '#' + s.color.toString(16));
      this.persist();
    }
    this.ui.refresh();
  }

  onMine(res, at, heavy) {
    const { fx } = this;
    fx.kick(heavy ? 0.3 : 0.14);
    if (res.result === 'bedrock') {
      sfx.clink();
      fx.sparksAt(at, 0xcfd8ff, 14, 5, 0.3);
      if (this.time > (this.bedrockHint ?? 0)) { this.ui.toast('This stone is too old to break'); this.bedrockHint = this.time + 12; }
      return;
    }
    const c = res.kind ? STONES[res.kind].color : res.color;
    this.hitstop = 0.03;
    sfx.clink();
    fx.sparksAt(at, res.kind ? c : 0xffd9a0, 9, 4, 0.35);
    fx.chipsAt(at, res.color, 7, 3);
    if (res.result !== 'break') return;
    sfx.crumble();
    fx.kick(0.4);
    for (const y of [0.6, 1.8, 3]) fx.chipsAt(res.pos.clone().setY(y), res.color, 15, 4, 0.36);
    if (res.kind) { fx.sparksAt(res.pos, c, 40, 7, 0.9); fx.flash(res.pos, c, 6, 0.35); this.dropGem(res.pos, res.kind); } else this.drop(res.pos, 3 + Math.floor(Math.random() * 4));
  }

  onKill(e) {
    if (this.lock === e) this.lock = e.boss ? null : this.nextTarget(e);
    this.see(e.boss ? 'boss' : 'mob', e.kind);
    this.fx.chipsAt(e.pos.clone().setY(0.7), e.boss ? STONES[e.kind].color : 0xa8a096, e.boss ? 60 : 16, e.boss ? 8 : 4, e.boss ? 0.36 : 0.18);
    this.fx.sparksAt(e.pos.clone().setY(0.8), 0xffeebb, e.boss ? 60 : 14, 5, 0.8, -1);
    sfx.poof();
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + TUNE.killHeal);
    if (!e.boss) { if (!e.summoned) this.drop(e.pos, e.def.money); return; }

    const z = e.kind, { save } = this;
    this.boss = null;
    this.world.sealed = null;
    this.world.flowCell = -1;
    this.hazards.clear();
    this.enemies.forEach((q) => { if (q.summoned && q.alive) q.die(); });
    save.relics[z] = true;
    this.drop(e.pos, e.def.money);
    this.hitstop = 0.35;
    this.fx.kick(1);
    this.updateReady();
    const missing = this.player.maxHp - this.player.hp;
    this.player.applyUpgrades();
    this.player.hp = this.player.maxHp - missing;
    if (z === 'geode') this.player.flasks += 2;
    this.persist();
    this.ui.refresh();
    setMusic('explore');
    sfx.victory();
    const all = BIOMES.every((b) => save.relics[b]);
    if (all && !save.won) {
      save.won = true;
      this.persist();
      this.ui.banner('The labyrinth is still', 'All four hearts are gathered. Stay as long as you like.', '#ffe6a8', 9000);
    } else this.ui.banner('Guardian felled', `<b>${e.def.relic}</b>: ${e.def.relicNote}`, '#' + STONES[z].color.toString(16), 5500);
  }

  // ---------- death and rest ----------
  onDeath() {
    this.setState('dead');
    this.lock = null;
    const { save } = this, had = save.glimmer;
    if (had > 0) save.lost = { x: this.player.pos.x, z: this.player.pos.z, amount: had };
    else save.lost = null;
    // Glimmer lost during a boss fight waits outside the fog gate, so it can always be reached.
    if (this.boss && save.lost) {
      const gate = this.world.gates.find((q) => q.zone === this.boss.kind), c = this.world.arenaCentre(gate.zone);
      save.lost.x = gate.x + Math.sign(gate.x - c.x) * (gate.turn ? 3 : 0);
      save.lost.z = gate.z + Math.sign(gate.z - c.z) * (gate.turn ? 0 : 3);
      Object.assign(save.lost, this.world.nearestOpen(save.lost));
    }
    save.glimmer = 0;
    this.persist();
    sfx.died();
    setMusic(null);
    setTimeout(() => this.ui.banner('You died', had ? 'Your glimmer waits where you fell' : 'The hearth is still warm', '#d9694a', 3600), 700);
    this.deadT = 4;
  }

  respawn() {
    this.boss = null;
    this.world.sealed = null;
    this.world.flowCell = -1;
    this.toHearth();
    this.populate();
    this.zone = null;
    this.ui.refresh();
    this.setState('play');
  }

  rest() {
    this.toHearth();
    this.populate();
    for (const z of BIOMES) {
      const have = [...this.world.ores.values()].filter((o) => o.kind === z).length;
      this.world.growOres(z, Math.min(2, ORES_PER_ZONE - have), this.player.pos);
    }
    sfx.rest();
    this.persist();
    this.ui.refresh();
    this.setState('rest');
  }

  upgrade(id) {
    const { save } = this, l = save.up[id], cost = upgradeCost(l);
    if (l >= UPGRADES[id].max || save.glimmer < cost) return;
    save.glimmer -= cost;
    save.up[id]++;
    this.player.applyUpgrades();
    this.player.reset();
    sfx.upgrade();
    this.persist();
    this.ui.refresh();
    this.ui.rest();
  }

  // ---------- targeting ----------
  nextTarget(skip) {
    let best = null, score = 1e9;
    for (const e of this.enemies) {
      if (!e.alive || e === skip || e.state === 'rise') continue;
      const dx = e.pos.x - this.player.pos.x, dz = e.pos.z - this.player.pos.z, d = Math.hypot(dx, dz);
      if (d > (e.boss ? 25 : 13) || !this.world.los(this.player.pos, e.pos)) continue;
      const s = d + Math.abs(wrap(Math.atan2(dx, dz) - this.camYaw)) * 5;
      if (s < score) { score = s; best = e; }
    }
    return best;
  }

  // ---------- frame ----------
  frame(real) {
    if (this.state === 'play' || this.state === 'dead') {
      this.hitstop -= real;
      this.step(this.hitstop > 0 ? real * 0.06 : real, real);
    } else {
      if (this.state === 'title') {
        this.camYaw += real * 0.06;
        this.time += real;
        this.world.update(real, this.time, this.player.pos, this.ready);
        this.fx.update(real, this.player.pos, this.time);
        this.player.animate(real, 0);
        this.orbitCamera(real);
      }
      this.input.endFrame();
    }
    this.composer.render(real);
  }

  step(dt, real) {
    const { player: p, world: w, input: i } = this;
    this.time += dt;
    w.updateFlow(p.pos);

    if (this.state === 'play') {
      if (i.hit('KeyQ', 'Mouse1')) {
        this.lock = this.lock ? null : this.nextTarget();
        if (!this.lock) this.camPitch = 0.3;
      }
      if (this.lock && (!this.lock.alive || this.lock.pos.distanceTo(p.pos) > (this.lock.boss ? 40 : 17))) this.lock = null;
    }

    p.update(dt);
    for (const e of [...this.enemies]) e.update(dt);
    this.enemies = this.enemies.filter((e) => !e.gone);
    this.hazards.update(dt);
    this.updatePickups(dt);
    this.updatePlaces();

    if (this.state === 'dead' && (this.deadT -= real) <= 0) this.respawn();

    w.update(dt, this.time, p.pos, this.ready);
    this.fx.update(dt, p.pos, this.time);
    this.updateCamera(real);
    this.ui.update(real);
    this.input.endFrame();
  }

  updatePickups(dt) {
    const p = this.player.pos;
    this.pickups = this.pickups.filter((k) => {
      k.t += dt;
      const q = k.m.position;
      if (k.gem) k.m.rotation.y += dt * 3;
      if (k.t < 0.55) {
        k.v.y -= 13 * dt;
        q.addScaledVector(k.v, dt);
        if (q.y < 0.3) { q.y = 0.3; k.v.set(k.v.x * 0.5, k.v.y * -0.4, k.v.z * 0.5); }
        return true;
      }
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d < 0.6 && this.state === 'play') { this.collect(k); return false; }
      const s = Math.min(1, (6 + (k.t - 0.5) * 14) * dt / Math.max(d, 0.1));
      q.x += (p.x - q.x) * s;
      q.z += (p.z - q.z) * s;
      q.y += (1 - q.y) * Math.min(1, dt * 6);
      return true;
    });
  }

  updatePlaces() {
    const { player: p, world: w, save } = this;
    if (this.state !== 'play') return;
    const zone = w.zoneAt(p.pos);
    if (zone !== this.zone) { this.zone = zone; this.ui.area(zone); }

    // boss fight begins once the player is properly inside
    if (!this.boss) {
      const a = w.arenaAt(p.pos, 1.6);
      if (a && this.ready[a]) {
        w.sealed = a;
        w.flowCell = -1;
        this.boss = this.addEnemy(a, w.arenaCentre(a), true);
        this.see('boss', a);
        sfx.rumble();
        setMusic('boss');
        this.lock = null;
      }
    }

    const nearHearth = p.pos.distanceTo(w.hearthPos) < 3.4;
    const lost = save.lost;
    this.lostOrb.visible = !!lost;
    if (lost) {
      this.lostOrb.position.set(lost.x, 1 + Math.sin(this.time * 2) * 0.15, lost.z);
      this.lostOrb.scale.setScalar(1.5 + Math.sin(this.time * 5) * 0.2);
      if (Math.hypot(lost.x - p.pos.x, lost.z - p.pos.z) < 1.1) {
        save.glimmer += lost.amount;
        this.ui.earn(lost.amount);
        this.ui.toast('Glimmer recovered');
        this.fx.sparksAt(p.pos.clone().setY(1), 0xffe08a, 30, 4, 0.8, 0);
        sfx.gem();
        save.lost = null;
        this.persist();
      }
    }
    this.ui.prompt(nearHearth ? 'E   Rest and forge' : '');
    if (nearHearth && this.input.hit('KeyE') && p.state === 'free') this.rest();
  }

  updateCamera(dt) {
    const i = this.input, p = this.player, k = 0.0023;
    const turn = (i.down('ArrowLeft') ? 1 : 0) - (i.down('ArrowRight') ? 1 : 0), tilt = (i.down('ArrowDown') ? 1 : 0) - (i.down('ArrowUp') ? 1 : 0);
    if (this.lock) {
      const dx = this.lock.pos.x - p.pos.x, dz = this.lock.pos.z - p.pos.z;
      if (Math.hypot(dx, dz) > 0.6) this.camYaw += wrap(Math.atan2(dx, dz) - this.camYaw) * Math.min(1, dt * 7);
      this.camPitch += ((this.lock.boss ? 0.52 : 0.42) - this.camPitch) * Math.min(1, dt * 4);
    } else {
      this.camYaw -= i.dx * k - turn * dt * 2.6;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + i.dy * k + tilt * dt * 1.6, -0.35, 1.15);
    }
    this.orbitCamera(dt);
  }

  orbitCamera(dt) {
    const p = this.player.pos, w = this.world, want = this.boss ? 8 : 5.2;
    const cp = Math.cos(this.camPitch), dir = new THREE.Vector3(-Math.sin(this.camYaw) * cp, Math.sin(this.camPitch), -Math.cos(this.camYaw) * cp);
    const eye = new THREE.Vector3(p.x, 1.65, p.z);
    // Walk backwards from the player until something solid is in the way.
    let d = 0.3;
    const blocked = (x, y, z) => y < 0.15 || [[0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]].some(([a, b]) => w.rockAt(x + a, y + 0.2, z + b) || w.rockAt(x + a, y - 0.1, z + b));
    while (d < want && !blocked(eye.x + dir.x * d, eye.y + dir.y * d, eye.z + dir.z * d)) d += 0.1;
    d = Math.min(want, Math.max(0.35, d - 0.1));
    // With your back to a wall, slide into the rock instead of into your head: its faces are
    // one-sided, so the view stays clear as long as the camera does not come out the far side.
    const inRock = (q) => w.rockAt(eye.x + dir.x * q, eye.y + dir.y * q, eye.z + dir.z * q);
    if (d < 3.4) {
      let q = d, entered = false;
      while (q < 3.4 && eye.y + dir.y * q > 0.15) {
        const rock = inRock(q + 0.25);
        if (entered && !rock) break;
        entered ||= rock;
        q += 0.1;
      }
      d = Math.max(d, q);
    }
    this.camDist = d < this.camDist ? d : this.camDist + (d - this.camDist) * Math.min(1, dt * 4);
    const s = this.fx.shake ** 2 * 0.28, r = () => (Math.random() - 0.5) * 2 * s;
    this.camera.position.copy(eye).addScaledVector(dir, this.camDist).add(new THREE.Vector3(r(), r(), r()));
    this.camera.lookAt(eye.x - dir.x * 3 + r(), eye.y - dir.y * 3 + r(), eye.z - dir.z * 3);
    this.player.hidden = this.camDist < 1.1;

    // Snap the shadow camera to whole steps so shadow edges stay still.
    const q = (v) => Math.round(v * 2) / 2;
    this.moon.target.position.set(q(p.x), 0, q(p.z));
    this.moon.position.set(q(p.x) + 9, 26, q(p.z) + 6);
    this.fogColor.lerp(new THREE.Color(ZONES[w.zoneAt(p)].fog), Math.min(1, dt * 1.2));
  }
}

const game = new Game();
if (import.meta.env.DEV) window.game = game;
