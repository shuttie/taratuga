import * as THREE from 'three';
import { ZONES, BIOMES, STONES, MOBS, BOSSES, UPGRADES, STONES_TO_WAKE, upgradeCost, PICK_TIERS } from './config.js';
import { buildCreature, buildGem } from './models.js';
import { wrap } from './player.js';

const $ = (s) => document.querySelector(s);
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

const KEYS = [
  ['W A S D', 'Move'], ['Mouse', 'Look'], ['Left click', 'Swing: fights creatures and breaks stone'], ['Right click', 'Heavy swing'],
  ['Space', 'Roll through attacks'], ['Shift', 'Sprint'], ['Q', 'Lock on to a creature'], ['R', 'Drink a flask'],
  ['E', 'Rest at the hearth'], ['B', 'Bestiary'], ['M', 'Mute'], ['Esc', 'Pause'],
];

export class UI {
  constructor(g) {
    this.g = g;
    this.floats = [];
    this.bars = new Map();
    this.hpLag = 1;
    this.money = 0;
    this.v = new THREE.Vector3();
    document.querySelectorAll('.keys').forEach((d) => { d.innerHTML = KEYS.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join(''); });

    this.marks = {};
    const mark = (id, text, color) => { const s = el('span', color ? 'mark' : '', text); if (color) s.style.color = color; $('#ticks').append(s); this.marks[id] = s; };
    // North is -z. Bearings follow atan2(x, z).
    this.points = { N: Math.PI, E: Math.PI / 2, S: 0, W: -Math.PI / 2 };
    for (const p in this.points) mark(p, p);
    mark('hearth', '♨', '#ffb066');
    mark('lost', '✦', '#ffe39a');
    for (const z of BIOMES) mark(z, '◆', hex(STONES[z].color));
  }

  show(id, on = true) { $(id).hidden = !on; }

  // ---------- transient feedback ----------
  float(pos, text, cls = '', y = 1.5) {
    if (this.floats.length > 24) this.floats.shift().e.remove();
    const e = el('span', cls, text);
    $('#floats').append(e);
    this.floats.push({ e, p: new THREE.Vector3(pos.x + (Math.random() - 0.5) * 0.5, y, pos.z), t: 0 });
  }
  hurt() { $('#hurt').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 550 }); }
  toast(html) {
    const e = el('div', '', html);
    $('#toasts').append(e);
    e.addEventListener('animationend', () => e.remove());
    if ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
  }
  area(zone) {
    const z = ZONES[zone];
    $('#area h2').textContent = z.name;
    $('#area p').textContent = z.sub;
    this.areaAnim?.cancel();
    this.areaAnim = $('#area').animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 3800 });
  }
  banner(title, sub, color = '#e9c878', ms = 4200) {
    const b = $('#banner');
    this.areaAnim?.cancel();
    b.style.setProperty('--c', color);
    b.querySelector('h1').textContent = title;
    b.querySelector('p').innerHTML = sub;
    this.bannerAnim?.cancel();
    this.bannerAnim = b.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 1, offset: 0.78 }, { opacity: 0 }], { duration: ms });
  }
  earn(n) {
    const e = $('#purse em');
    this.pending = (e.classList.contains('on') ? this.pending : 0) + n;
    e.textContent = '+' + this.pending;
    e.classList.add('on');
    clearTimeout(this.earnT);
    this.earnT = setTimeout(() => e.classList.remove('on'), 1400);
  }
  prompt(text) {
    if (text) $('#prompt').textContent = text;
    $('#prompt').classList.toggle('on', !!text);
  }

  // ---------- persistent panels ----------
  refresh() {
    const { save, player: p } = this.g;
    $('#stones').innerHTML = BIOMES.map((z) => {
      const n = save.stones[z], c = hex(STONES[z].color);
      if (save.relics[z]) return `<div class="done" style="--c:${c}">${BOSSES[z].relic} claimed</div>`;
      if (n >= STONES_TO_WAKE) return `<div class="call" style="--c:${c}">Guardian awake, ${ZONES[z].dir}</div>`;
      return `<div style="--c:${c}">${STONES[z].name}<span class="pips">${Array.from({ length: STONES_TO_WAKE }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span></div>`;
    }).join('');
    $('#flask b').textContent = p.flasks;
    $('#flask').classList.toggle('none', p.flasks <= 0);
    $('#pickname').textContent = PICK_TIERS[p.tier].name + (save.up.haft ? ` +${save.up.haft}` : '');
    $('.hp').style.width = p.maxHp * 1.7 + 'px';
    $('.st').style.width = p.maxSt * 2 + 'px';
  }

  rest() {
    const g = this.g, { save } = g;
    $('#rest .purse b').textContent = save.glimmer.toLocaleString('en');
    $('#upgrades').replaceChildren(...Object.entries(UPGRADES).map(([id, u]) => {
      const l = save.up[id], cost = upgradeCost(l), full = l >= u.max;
      const d = el('div', 'up', `<h3>${u.name}</h3><div class="lvl">${Array.from({ length: u.max }, (_, i) => `<i class="${i < l ? 'on' : ''}"></i>`).join('')}</div>
        <p>${u.desc}</p><p class="now">${l ? u.effect(l) : 'Not yet worked'}${full ? '' : `<br>Next: ${u.effect(l + 1)}`}</p>`);
      const b = el('button', '', full ? 'Finished' : `Forge for ${cost}`);
      b.dataset.up = id;
      b.disabled = full || save.glimmer < cost;
      b.onclick = () => g.upgrade(id);
      d.append(b);
      return d;
    }));
    $('#quests').innerHTML = BIOMES.map((z) => {
      const s = STONES[z], n = save.stones[z];
      const text = save.relics[z] ? `${BOSSES[z].relic}: ${BOSSES[z].relicNote}` : n >= STONES_TO_WAKE ? `Awake. Follow the coloured mark on the compass, ${ZONES[z].dir}.` : `${n} of ${STONES_TO_WAKE} found. Search the ${ZONES[z].dir}.`;
      return `<div style="--c:${hex(s.color)}"><b>${s.name}</b>  ${text}</div>`;
    }).join('');
  }

  codex() {
    this.portraits ??= this.renderPortraits();
    const { seen, relics, found } = this.g.save;
    const entry = (id, d, known, where, note, extra) => `<div class="entry ${known ? '' : 'unknown'}"><img src="${this.portraits[id]}" alt="">
      <div><b>${known ? d.name : 'Not yet met'}</b><small>${where}</small><p>${known ? note : 'Go and look for it.'}</p>${known && extra ? `<small>${extra}</small>` : ''}</div></div>`;
    $('#pages').innerHTML = '<h3>Stones</h3>'
      + BIOMES.map((z) => entry('stone_' + z, STONES[z], found[z], ZONES[z].name, STONES[z].note, `Worth ${STONES[z].value} glimmer`)).join('')
      + '<h3>Creatures</h3>'
      + Object.entries(MOBS).map(([k, m]) => entry(k, m, seen[k], ZONES[m.zone]?.name ?? m.zone, m.note, `Drops ${m.money} glimmer`)).join('')
      + '<h3>Guardians</h3>'
      + BIOMES.map((z) => entry('boss_' + z, BOSSES[z], seen['boss_' + z], ZONES[z].name, BOSSES[z].note, relics[z] ? `${BOSSES[z].relic}: ${BOSSES[z].relicNote}` : '')).join('');
  }

  renderPortraits() {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(200, 200);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50), key = new THREE.DirectionalLight(0xfff0d8, 3.2);
    key.position.set(2, 4, 5);
    s.add(key, new THREE.HemisphereLight(0xb8c0ff, 0x503c30, 2));
    const out = {}, box = new THREE.Box3(), c = new THREE.Vector3(), size = new THREE.Vector3();
    const snap = (id, o) => {
      o.rotation.y = 0.45;
      s.add(o);
      box.setFromObject(o);
      box.getCenter(c);
      box.getSize(size);
      const d = Math.max(size.x, size.y) * 2.15;
      cam.position.set(c.x, c.y + d * 0.14, c.z + d + size.z * 0.4);
      cam.lookAt(c);
      r.render(s, cam);
      out[id] = r.domElement.toDataURL();
      s.remove(o);
    };
    for (const z of BIOMES) { snap('stone_' + z, buildGem(z)); snap('boss_' + z, buildCreature('boss_' + z).group); }
    for (const k in MOBS) snap(k, buildCreature(k).group);
    r.dispose();
    r.forceContextLoss();
    return out;
  }

  // ---------- per frame ----------
  project(p, y) {
    const v = this.v.set(p.x, y, p.z).project(this.g.camera);
    return v.z < 1 ? [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight] : null;
  }

  update(dt) {
    const g = this.g, p = g.player, sx = (s, v) => { s.style.transform = `scaleX(${Math.max(0, Math.min(1, v))})`; };
    const hp = p.hp / p.maxHp;
    this.hpLag = Math.max(hp, this.hpLag - dt * 0.45);
    sx($('.hp .fill'), hp);
    sx($('.hp .lag'), this.hpLag);
    sx($('.st .fill'), p.st / p.maxSt);
    this.money += (g.save.glimmer - this.money) * Math.min(1, dt * 9);
    $('#purse b').textContent = Math.round(this.money).toLocaleString('en');

    this.floats = this.floats.filter((f) => {
      f.t += dt;
      const s = f.t < 0.9 && this.project(f.p, f.p.y + f.t * 0.9);
      if (f.t >= 0.9) { f.e.remove(); return false; }
      f.e.style.opacity = s ? Math.min(1, (0.9 - f.t) * 3) : 0;
      if (s) f.e.style.transform = `translate(${s[0]}px,${s[1]}px) translate(-50%,-50%) scale(${1 + Math.max(0, 0.15 - f.t) * 4})`;
      return true;
    });

    for (const e of g.enemies) {
      const want = !e.boss && e.alive && e.barT > 0;
      let b = this.bars.get(e);
      if (!want) { if (b) { b.remove(); this.bars.delete(e); } continue; }
      if (!b) { b = el('div', 'mbar', '<i></i><i></i>'); $('#floats').append(b); this.bars.set(e, b); }
      const s = this.project(e.pos, e.height + 0.45);
      b.style.display = s ? '' : 'none';
      if (s) b.style.transform = `translate(${s[0] - 32}px,${s[1]}px)`;
      sx(b.children[0], e.lag / e.maxHp);
      sx(b.children[1], e.hp / e.maxHp);
    }

    const boss = g.boss;
    $('#boss').classList.toggle('on', !!boss && boss.state !== 'rise');
    if (boss) {
      $('#boss h3').textContent = boss.def.name;
      sx($('#boss .fill'), boss.hp / boss.maxHp);
      sx($('#boss .lag'), boss.lag / boss.maxHp);
    }

    const l = g.lock, s = l && this.project(l.pos, l.height * 0.6 + l.hop), dot = $('#lock').style;
    dot.display = s ? 'block' : 'none';
    if (s) dot.transform = `translate(${s[0]}px,${s[1]}px)`;

    const w = $('#compass').clientWidth / 2;
    const put = (id, bearing, on = true) => {
      const a = -wrap(bearing - g.camYaw), m = this.marks[id];
      m.style.display = on && Math.abs(a) < 1.6 ? '' : 'none';
      m.style.transform = `translateX(calc(${(a / 1.5) * w}px - 50%))`;
    };
    const to = (q) => Math.atan2(q.x - p.pos.x, q.z - p.pos.z);
    for (const k in this.points) put(k, this.points[k]);
    put('hearth', to(g.world.hearthPos));
    put('lost', g.save.lost ? to(g.save.lost) : 0, !!g.save.lost);
    for (const z of BIOMES) put(z, to(g.world.arenaCentre(z)), g.ready[z]);
  }

  clearBars() { for (const b of this.bars.values()) b.remove(); this.bars.clear(); }
}
