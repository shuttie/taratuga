import * as THREE from 'three';
import { STONES, PICK_TIERS } from './config.js';
import { grain, planks } from './textures.js';

// Everything is assembled from textured boxes. One texture pixel is about 5 cm on every model.
const boxes = new Map();
function boxGeo(w, h, d) {
  const key = [w, h, d].map((v) => v.toFixed(3)).join();
  if (!boxes.has(key)) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, k = 1 / 0.8;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) { const [a, b] = dims[i >> 2]; uv.setXY(i, uv.getX(i) * a * k, uv.getY(i) * b * k); }
    boxes.set(key, g);
  }
  return boxes.get(key);
}

const crystalShape = new THREE.LatheGeometry([[0, 0], [0.8, 0], [1, 0.62], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y)), 4);
export const crystalGeo = crystalShape;

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, map: grain, roughness: 0.95, ...o });
const metal = (color, o = {}) => mat(color, { metalness: 0.45, roughness: 0.55, ...o });
const crystalMat = (kind, glow = 0.45) => {
  const s = STONES[kind];
  return new THREE.MeshStandardMaterial({ color: s.color, emissive: s.glow, emissiveIntensity: glow, flatShading: true, roughness: 0.35, metalness: kind === 'gold' ? 0.5 : 0 });
};

function add(parent, geo, material, [x, y, z] = [0, 0, 0], s = null, r = null) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (s) m.scale.set(...s);
  if (r) m.rotation.set(...r);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
const box = (parent, [w, h, d], material, pos, r) => add(parent, boxGeo(w, h, d), material, pos, null, r);

function pivot(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

// ---------- pickaxe ----------
// The handle runs along +z from the grip; the head's spikes run along y.
export function buildPickaxe(tier = 0) {
  const g = new THREE.Group(), t = PICK_TIERS[tier];
  const wood = new THREE.MeshStandardMaterial({ map: planks, color: 0xa07a50, roughness: 0.9 });
  const steel = metal(t.color, { emissive: t.glow, emissiveIntensity: 0.6 });
  box(g, [0.085, 0.085, 1.4], wood, [0, 0, 0.42]);
  box(g, [0.13, 0.5, 0.16], steel, [0, 0, 1.0]);
  for (const s of [-1, 1]) {
    box(g, [0.12, 0.22, 0.14], steel, [0, s * 0.34, 0.95]);
    box(g, [0.1, 0.18, 0.12], steel, [0, s * 0.5, 0.88]);
  }
  const tip = new THREE.Object3D(), inner = new THREE.Object3D();
  tip.position.set(0, -0.58, 0.88);
  inner.position.set(0, 0, 0.5);
  g.add(tip, inner);
  return { group: g, tip, inner };
}

// ---------- player ----------
export function buildPlayer() {
  const group = new THREE.Group();
  const cloth = mat(0x4a5560), dark = mat(0x3a3430), leather = mat(0x6b4f38), iron = metal(0x8a8e92), skin = mat(0xc49a78), scarfM = mat(0x7c2f28);
  const tumble = pivot(group, 0, 0.75, 0); // rolls around the body centre
  const root = pivot(tumble, 0, -0.75, 0);
  const torso = pivot(root, 0, 0.72, 0);
  box(torso, [0.54, 0.64, 0.3], cloth, [0, 0.32, 0]);
  box(torso, [0.58, 0.36, 0.34], iron, [0, 0.42, 0]);
  box(torso, [0.57, 0.1, 0.33], leather, [0, 0.05, 0]);
  box(torso, [0.38, 0.42, 0.18], leather, [0, 0.32, -0.26]);

  const head = pivot(torso, 0, 0.64, 0);
  box(head, [0.38, 0.38, 0.38], skin, [0, 0.2, 0]);
  box(head, [0.42, 0.18, 0.42], iron, [0, 0.33, 0]);
  box(head, [0.42, 0.2, 0.1], iron, [0, 0.18, -0.17]);
  box(head, [0.06, 0.05, 0.02], dark, [-0.09, 0.19, 0.19]);
  box(head, [0.06, 0.05, 0.02], dark, [0.09, 0.19, 0.19]);
  box(head, [0.1, 0.1, 0.08], new THREE.MeshBasicMaterial({ color: 0xffdf9a }), [0, 0.34, 0.23]);

  box(torso, [0.46, 0.13, 0.4], scarfM, [0, 0.66, 0]);
  const scarf = [];
  let sp = pivot(torso, 0.1, 0.66, -0.2);
  for (let i = 0; i < 4; i++) {
    box(sp, [0.17, 0.2, 0.04], scarfM, [0, -0.1, 0]);
    scarf.push(sp);
    sp = pivot(sp, 0, -0.2, 0);
  }

  const arm = (x) => {
    const s = pivot(torso, x, 0.56, 0);
    box(s, [0.2, 0.34, 0.22], cloth, [0, -0.12, 0]);
    box(s, [0.23, 0.14, 0.25], iron, [0, 0.02, 0]);
    box(s, [0.2, 0.26, 0.22], leather, [0, -0.41, 0]);
    return s;
  };
  const armR = arm(-0.38), armL = arm(0.38);
  const leg = (x) => {
    const l = pivot(root, x, 0.72, 0);
    box(l, [0.24, 0.44, 0.26], cloth, [0, -0.22, 0]);
    box(l, [0.25, 0.28, 0.28], dark, [0, -0.58, 0.01]);
    return l;
  };
  const legR = leg(-0.14), legL = leg(0.14);
  const hand = pivot(armR, 0, -0.46, 0.02), flask = pivot(armL, 0, -0.58, 0.1);
  box(flask, [0.16, 0.18, 0.16], new THREE.MeshStandardMaterial({ color: 0x58b87a, emissive: 0x1f7a40, emissiveIntensity: 0.8 }), [0, 0, 0]);
  box(flask, [0.07, 0.1, 0.07], leather, [0, 0.14, 0]);
  flask.visible = false;
  return { group, tumble, root, torso, head, armR, armL, legR, legL, hand, scarf, flask };
}

// ---------- creature helpers ----------
// Every creature: origin at the feet, facing +z. `body` is moved by the AI.
const base = (scale = 1) => {
  const group = new THREE.Group(), body = pivot(group, 0, 0, 0), rig = pivot(body, 0, 0, 0);
  rig.scale.setScalar(scale);
  return { group, body, rig, eyes: [], feet: [] };
};

// Plain slot eyes: small, no whites, no expression.
function eyes(c, parent, y, z, gap, [w, h], color, glow = 0) {
  const m = new THREE.MeshStandardMaterial({ color, emissive: glow ? color : 0, emissiveIntensity: glow, roughness: 0.4 });
  for (const s of [-1, 1]) { const p = pivot(parent, s * gap, y, z); box(p, [w, h, 0.03], m, [0, 0, 0]); c.eyes.push(p); }
}

// Legs hang from the hip so they swing properly.
function legs(c, parent, m, spots, [w, h, d], foot) {
  for (const [x, z] of spots) {
    const p = pivot(parent, x, h, z);
    box(p, [w, h, d], m, [0, -h / 2, 0]);
    if (foot) box(p, [w * 1.12, h * 0.25, d * 1.12], foot, [0, -h * 0.875, 0]);
    c.feet.push(p);
  }
}

function spikes(parent, kind, list, glow) {
  const m = crystalMat(kind, glow);
  for (const [x, y, z, w, h, rx = 0, rz = 0] of list) add(parent, crystalGeo, m, [x, y, z], [w, h, w], [rx, 0, rz]);
}

function tortoise(scale, boss) {
  const c = base(scale), r = c.rig, skin = mat(0x77705a), shellA = mat(0xb59a68), shellB = mat(0x9a7f52), shellC = mat(0x836843);
  legs(c, r, skin, [[-0.36, 0.34], [0.36, 0.34], [-0.36, -0.36], [0.36, -0.36]], [0.22, 0.3, 0.24], mat(0x5b5443));
  box(r, [0.92, 0.16, 1.12], shellC, [0, 0.34, 0]);
  box(r, [1.02, 0.2, 1.2], shellB, [0, 0.48, 0]);
  box(r, [0.86, 0.18, 1.0], shellA, [0, 0.66, -0.02]);
  box(r, [0.6, 0.14, 0.7], shellB, [0, 0.81, -0.04]);
  c.head = pivot(r, 0, 0.36, 0.58);
  box(c.head, [0.24, 0.2, 0.22], skin, [0, 0, 0.05]);
  box(c.head, [0.3, 0.26, 0.3], skin, [0, 0.05, 0.26]);
  box(c.head, [0.2, 0.1, 0.08], shellC, [0, -0.02, 0.43]);
  eyes(c, c.head, 0.1, 0.415, 0.1, [0.05, 0.05], 0x15120e);
  box(r, [0.12, 0.1, 0.2], skin, [0, 0.36, -0.64]);
  if (boss) { // a weathered outcrop has grown on the old shell
    const rock = mat(0xa58a5a);
    box(r, [0.34, 0.3, 0.32], rock, [-0.1, 0.98, -0.15]);
    box(r, [0.2, 0.18, 0.22], shellC, [0.2, 0.93, 0.1]);
    spikes(r, 'sandstone', [[0.12, 0.84, -0.22, 0.07, 0.42, -0.2, -0.3], [-0.22, 0.84, 0.16, 0.06, 0.3, 0.2, 0.35], [-0.08, 1.1, -0.15, 0.07, 0.3]], 0.5);
  }
  return c;
}

// Heavy upright stone body with long arms.
function golem(scale, { stone, dark, eye, chest, back }) {
  const c = base(scale), r = c.rig;
  legs(c, r, dark, [[-0.24, 0], [0.24, 0]], [0.28, 0.42, 0.32]);
  box(r, [0.72, 0.24, 0.42], dark, [0, 0.52, 0]);
  box(r, [1.0, 0.58, 0.62], stone, [0, 0.92, 0.02]);
  box(r, [0.34, 0.22, 0.5], dark, [-0.42, 1.24, 0]);
  box(r, [0.34, 0.22, 0.5], dark, [0.42, 1.24, 0]);
  c.head = pivot(r, 0, 1.2, 0.18);
  box(c.head, [0.4, 0.34, 0.36], stone, [0, 0.12, 0.06]);
  box(c.head, [0.44, 0.1, 0.12], dark, [0, 0.24, 0.22]);
  eyes(c, c.head, 0.13, 0.25, 0.1, [0.08, 0.05], eye, 1);
  c.claws = [-1, 1].map((s) => {
    const p = pivot(r, s * 0.64, 1.16, 0.04);
    box(p, [0.24, 0.5, 0.28], stone, [0, -0.22, 0]);
    box(p, [0.32, 0.42, 0.36], dark, [0, -0.66, 0.02]);
    return p;
  });
  chest?.(r);
  back?.(r);
  return c;
}

const hollowChest = (glow) => (r) => {
  box(r, [0.52, 0.4, 0.04], mat(0xc4cac6), [0, 0.92, 0.34]);
  box(r, [0.42, 0.3, 0.05], mat(0x17323a), [0, 0.92, 0.345]);
  spikes(r, 'geode', [[-0.12, 0.98, 0.34, 0.045, 0.16, 1.5], [0.02, 0.88, 0.34, 0.055, 0.2, 1.6], [0.13, 0.99, 0.34, 0.045, 0.15, 1.5], [-0.09, 0.85, 0.34, 0.04, 0.13, 1.7], [0.12, 0.86, 0.34, 0.035, 0.12, 1.6]], glow);
};

const BUILD = {
  // A low four-legged heap of broken stone.
  pebbling() {
    const c = base(0.9), r = c.rig, a = mat(0x85837f), b = mat(0x67655f);
    legs(c, r, b, [[-0.26, 0.24], [0.26, 0.24], [-0.26, -0.26], [0.26, -0.26]], [0.17, 0.26, 0.18]);
    box(r, [0.7, 0.32, 0.78], a, [0, 0.4, 0]);
    box(r, [0.44, 0.2, 0.42], b, [-0.06, 0.64, -0.1]);
    box(r, [0.22, 0.16, 0.24], a, [0.2, 0.62, 0.14]);
    c.head = pivot(r, 0, 0.4, 0.4);
    box(c.head, [0.4, 0.3, 0.26], b, [0, 0.02, 0.1]);
    box(c.head, [0.44, 0.08, 0.1], a, [0, 0.15, 0.2]);
    eyes(c, c.head, 0.06, 0.235, 0.1, [0.07, 0.045], 0xd9a052, 0.8);
    return c;
  },
  dunelet: () => tortoise(1, false),
  // A boar-like grazer with crystal along its spine.
  shardhog() {
    const c = base(0.95), r = c.rig, hide = mat(0x5a5360), low = mat(0x423d48);
    legs(c, r, low, [[-0.2, 0.3], [0.2, 0.3], [-0.2, -0.32], [0.2, -0.32]], [0.15, 0.36, 0.17]);
    box(r, [0.54, 0.44, 0.96], hide, [0, 0.56, 0]);
    box(r, [0.44, 0.14, 0.7], low, [0, 0.8, -0.04]);
    c.head = pivot(r, 0, 0.56, 0.48);
    box(c.head, [0.38, 0.34, 0.32], hide, [0, 0, 0.12]);
    box(c.head, [0.22, 0.18, 0.18], low, [0, -0.07, 0.34]);
    box(c.head, [0.08, 0.12, 0.05], low, [-0.17, 0.2, 0.05]);
    box(c.head, [0.08, 0.12, 0.05], low, [0.17, 0.2, 0.05]);
    eyes(c, c.head, 0.05, 0.285, 0.13, [0.045, 0.045], 0x120f16);
    const q = [];
    for (let i = 0; i < 5; i++) for (const s of [-1, 0, 1]) q.push([s * 0.15, 0.82, 0.26 - i * 0.16, 0.05, 0.36 - Math.abs(s) * 0.08, -0.45 - i * 0.12, -s * 0.5]);
    spikes(r, 'amethyst', q, 0.35);
    return c;
  },
  // Broad crab with ore seams in its plate.
  nugget() {
    const c = base(), r = c.rig, plate = mat(0x5f5a52), low = mat(0x45413b), gold = metal(0xd9a52e, { emissive: 0x4a3000 });
    legs(c, r, low, [[-0.5, 0.26], [0.5, 0.26], [-0.54, 0], [0.54, 0], [-0.5, -0.26], [0.5, -0.26]], [0.12, 0.34, 0.13]);
    box(r, [1.0, 0.26, 0.76], low, [0, 0.42, 0]);
    box(r, [1.12, 0.2, 0.84], plate, [0, 0.6, 0]);
    box(r, [0.8, 0.14, 0.58], plate, [0, 0.76, -0.04]);
    for (const [x, y, z, w, h, d] of [[0.3, 0.84, -0.1, 0.24, 0.1, 0.2], [-0.24, 0.84, 0.06, 0.3, 0.08, 0.16], [0.1, 0.71, 0.36, 0.26, 0.08, 0.12], [-0.46, 0.7, -0.2, 0.2, 0.1, 0.24]]) box(r, [w, h, d], gold, [x, y, z]);
    eyes(c, r, 0.5, 0.4, 0.16, [0.07, 0.06], 0x14110d);
    c.claws = [-1, 1].map((s) => {
      const p = pivot(r, s * 0.56, 0.5, 0.36);
      box(p, [0.18, 0.18, 0.3], low, [0, 0, 0.12]);
      box(p, [0.28, 0.26, 0.3], plate, [0, 0, 0.38]);
      box(p, [0.1, 0.1, 0.26], gold, [-s * 0.09, 0.06, 0.62]);
      box(p, [0.1, 0.1, 0.26], low, [s * 0.09, -0.04, 0.62]);
      return p;
    });
    return c;
  },
  geodling: () => golem(0.92, { stone: mat(0x6d716b), dark: mat(0x4f534e), eye: 0x5fd8d2, chest: hollowChest(0.5) }),

  boss_sandstone: () => tortoise(2.9, true),
  // A tall stag with crystal antlers.
  boss_amethyst() {
    const c = base(1.5), r = c.rig, hide = mat(0x625a6c), low = mat(0x47414f), pale = mat(0x8a8394);
    legs(c, r, low, [[-0.22, 0.46], [0.22, 0.46], [-0.22, -0.46], [0.22, -0.46]], [0.17, 0.85, 0.19], pale);
    box(r, [0.6, 0.56, 1.24], hide, [0, 1.08, 0]);
    box(r, [0.64, 0.3, 0.5], pale, [0, 1.2, 0.42]);
    box(r, [0.16, 0.24, 0.1], pale, [0, 1.2, -0.66]);
    box(r, [0.32, 0.66, 0.34], hide, [0, 1.56, 0.62], [0.35, 0, 0]);
    c.head = pivot(r, 0, 1.86, 0.78);
    box(c.head, [0.32, 0.32, 0.36], hide, [0, 0.02, 0.06]);
    box(c.head, [0.22, 0.2, 0.28], low, [0, -0.05, 0.34]);
    box(c.head, [0.16, 0.08, 0.06], low, [-0.22, 0.12, -0.02]);
    box(c.head, [0.16, 0.08, 0.06], low, [0.22, 0.12, -0.02]);
    eyes(c, c.head, 0.07, 0.25, 0.115, [0.05, 0.05], 0xc9a8ff, 0.8);
    const antler = [];
    for (const s of [-1, 1]) antler.push([s * 0.1, 0.16, 0, 0.055, 0.62, -0.2, -s * 0.6], [s * 0.34, 0.5, -0.06, 0.05, 0.55, -0.1, s * 0.12], [s * 0.26, 0.38, -0.03, 0.04, 0.4, 0.5, -s * 0.4], [s * 0.38, 0.68, -0.08, 0.035, 0.34, 0, -s * 0.9]);
    spikes(c.head, 'amethyst', antler, 0.5);
    spikes(r, 'amethyst', [[0, 1.34, 0.1, 0.07, 0.34, -0.4], [0, 1.34, -0.14, 0.08, 0.4, -0.5], [0, 1.34, -0.38, 0.06, 0.3, -0.6]], 0.4);
    return c;
  },
  boss_gold() {
    const seam = metal(0xd9a52e, { emissive: 0x4a3000 }), stone = mat(0x66615a);
    return golem(2.0, { stone, dark: mat(0x4a463f), eye: 0xffc65a,
      chest: (r) => {
        for (const [x, y, w, h] of [[-0.3, 1.08, 0.24, 0.1], [-0.16, 1.0, 0.12, 0.2], [0.02, 0.9, 0.28, 0.1], [0.22, 0.8, 0.14, 0.2], [0.36, 1.1, 0.14, 0.14], [-0.36, 0.76, 0.16, 0.12]]) box(r, [w, h, 0.06], seam, [x, y, 0.33]);
      },
      back: (r) => {
        box(r, [0.6, 0.4, 0.26], stone, [0, 1.06, -0.36]);
        for (const [x, y, z, w, h, d] of [[-0.42, 1.38, 0, 0.26, 0.12, 0.3], [0.46, 1.38, -0.06, 0.2, 0.16, 0.26], [0.14, 1.3, -0.4, 0.24, 0.14, 0.2]]) box(r, [w, h, d], seam, [x, y, z]);
      } });
  },
  boss_geode() {
    return golem(2.15, { stone: mat(0x5f6664), dark: mat(0x434947), eye: 0x6ff0ea, chest: hollowChest(0.7),
      back: (r) => spikes(r, 'geode', [[-0.4, 1.32, -0.06, 0.08, 0.42, -0.2, 0.35], [0.42, 1.32, -0.08, 0.09, 0.5, -0.2, -0.35], [-0.2, 1.18, -0.26, 0.08, 0.42, -0.6, 0.2], [0.18, 1.18, -0.26, 0.07, 0.36, -0.6, -0.2]], 0.55) });
  },
};

export function buildCreature(kind) {
  const c = BUILD[kind]();
  c.mats = [];
  c.group.traverse((o) => {
    if (o.isMesh && o.material.emissive && !c.mats.includes(o.material)) {
      o.material.userData.e = o.material.emissive.getHex();
      o.material.userData.i = o.material.emissiveIntensity;
      c.mats.push(o.material);
    }
  });
  return c;
}

// ---------- dropped stones ----------
export function buildGem(kind) {
  const g = new THREE.Group(), m = crystalMat(kind, 0.5);
  if (kind === 'gold') { box(g, [0.3, 0.2, 0.24], m, [0, 0, 0]); box(g, [0.16, 0.14, 0.16], m, [0.12, 0.14, 0]); }
  else if (kind === 'sandstone') { box(g, [0.36, 0.1, 0.32], m, [0, 0, 0]); box(g, [0.32, 0.1, 0.28], mat(0xd6c58f), [0, 0.1, 0]); box(g, [0.26, 0.1, 0.24], m, [0, 0.2, 0]); }
  else if (kind === 'amethyst') { for (const [x, h, r] of [[0, 0.5, 0], [0.09, 0.34, -0.5], [-0.09, 0.34, 0.5]]) add(g, crystalGeo, m, [x, -0.2, 0], [0.1, h, 0.1], [0, 0, r]); }
  else { box(g, [0.42, 0.42, 0.2], mat(0x6d716b), [0, 0, -0.06]); box(g, [0.3, 0.3, 0.04], mat(0xc4cac6), [0, 0, 0.05]); for (let i = 0; i < 5; i++) add(g, crystalGeo, m, [Math.cos(i * 1.26) * 0.08, Math.sin(i * 1.26) * 0.08, 0.05], [0.045, 0.16, 0.045], [Math.PI / 2, 0, 0]); }
  return g;
}

// ---------- hearth ----------
export function buildHearth() {
  const g = new THREE.Group(), stone = mat(0x77756f), log = new THREE.MeshStandardMaterial({ map: planks, color: 0x7a5a3a });
  for (const [x, z, w, d] of [[0, 0.75, 1.8, 0.3], [0, -0.75, 1.8, 0.3], [0.75, 0, 0.3, 1.2], [-0.75, 0, 0.3, 1.2]]) box(g, [w, 0.3, d], stone, [x, 0.15, z]);
  box(g, [1.0, 0.18, 0.2], log, [0, 0.12, 0.15], [0, 0.4, 0]);
  box(g, [1.0, 0.18, 0.2], log, [0, 0.12, -0.15], [0, -0.5, 0]);
  const hot = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a2a).multiplyScalar(1.4) }), mid = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc55a).multiplyScalar(1.4) });
  for (const [x, y, z, s, m] of [[0, 0.32, 0, 0.42, hot], [0.16, 0.42, 0.1, 0.22, hot], [-0.18, 0.4, -0.08, 0.24, hot], [0, 0.56, 0, 0.24, mid], [0.06, 0.76, 0.02, 0.12, mid]]) box(g, [s, s, s], m, [x, y, z], [0, x * 3, 0]).castShadow = false;
  // anvil on a stump
  const an = pivot(g, 2.4, 0, -0.6), iron = metal(0x4a4d52);
  box(an, [0.6, 0.5, 0.6], log, [0, 0.25, 0]);
  box(an, [0.36, 0.24, 0.3], iron, [0, 0.62, 0]);
  box(an, [1.0, 0.22, 0.4], iron, [0, 0.84, 0]);
  box(an, [0.24, 0.12, 0.2], iron, [0.6, 0.87, 0]);
  return g;
}
