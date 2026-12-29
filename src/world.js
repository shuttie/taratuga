import * as THREE from 'three';
import { CELL, GRID, LOGIC, WALL_H, ZONES, BIOMES, STONES, ORES_PER_ZONE } from './config.js';
import { buildHearth } from './models.js';
import { mulberry, tileMaterials, tileId, cracks, planks } from './textures.js';

export const OPEN = 0, WALL = 1, BEDROCK = 2;
const LIGHTS = 8;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const SIZE = GRID * CELL;

// The playable grid is made of cells; what you see is made of cubes, 2x2 per cell and 3 per wall.
const CUBE = CELL / 2, VX = GRID * 2, VY = 10, WALL_CUBES = 3, CHUNK = 20;
const AIR = 255;

const ROOMS = {
  hub: [5, 5, 7, 7],
  amethyst: [0, 0, 2, 2],
  gold: [LOGIC - 3, 0, LOGIC - 1, 2],
  sandstone: [0, LOGIC - 3, 2, LOGIC - 1],
  geode: [LOGIC - 3, LOGIC - 3, LOGIC - 1, LOGIC - 1],
};

// Main rock, patches and floor cover of each quarter.
const ROCK = {
  hub: { base: 'stone', patch: ['cobble', 'dirt'], floor: ['stone', 'cobble', 'gravel'] },
  sandstone: { base: 'sandstone', patch: ['stone', 'dirt'], floor: ['sandstone', 'dirt', 'gravel'] },
  amethyst: { base: 'deepslate', patch: ['tuff', 'stone'], floor: ['deepslate', 'tuff', 'gravel'] },
  gold: { base: 'stone', patch: ['granite', 'dirt'], floor: ['stone', 'granite', 'dirt'] },
  geode: { base: 'tuff', patch: ['moss', 'stone'], floor: ['moss', 'tuff', 'gravel'] },
};

export const glowTexture = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

export function glowSprite(color, size, opacity = 0.6) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  s.scale.setScalar(size);
  return s;
}

function noise3(seed) {
  const h = (x, y, z) => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ seed;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const f = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
  return (x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = f(x - i), v = f(y - j), w = f(z - k);
    const p = (a, b, c) => h(i + a, j + b, k + c);
    return mix(mix(mix(p(0, 0, 0), p(1, 0, 0), u), mix(p(0, 1, 0), p(1, 1, 0), u), v), mix(mix(p(0, 0, 1), p(1, 0, 1), u), mix(p(0, 1, 1), p(1, 1, 1), u), v), w);
  };
}

// Cube faces: normal, then four corners in counter-clockwise order with their uv.
const FACES = [
  { n: [1, 0, 0], c: [[1, 0, 1, 0, 0], [1, 0, 0, 1, 0], [1, 1, 0, 1, 1], [1, 1, 1, 0, 1]] },
  { n: [-1, 0, 0], c: [[0, 0, 0, 0, 0], [0, 0, 1, 1, 0], [0, 1, 1, 1, 1], [0, 1, 0, 0, 1]] },
  { n: [0, 1, 0], c: [[0, 1, 1, 0, 0], [1, 1, 1, 1, 0], [1, 1, 0, 1, 1], [0, 1, 0, 0, 1]] },
  { n: [0, -1, 0], c: [[0, 0, 0, 0, 0], [1, 0, 0, 1, 0], [1, 0, 1, 1, 1], [0, 0, 1, 0, 1]] },
  { n: [0, 0, 1], c: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [1, 1, 1, 1, 1], [0, 1, 1, 0, 1]] },
  { n: [0, 0, -1], c: [[1, 0, 0, 0, 0], [0, 0, 0, 1, 0], [0, 1, 0, 1, 1], [1, 1, 0, 0, 1]] },
];
const AO = [0.42, 0.62, 0.8, 1];

export class World {
  constructor(scene, seed) {
    this.scene = scene;
    this.rnd = mulberry(seed);
    this.noise = noise3(seed | 0);
    this.type = new Uint8Array(GRID * GRID).fill(WALL);
    this.hp = new Float32Array(GRID * GRID).fill(60);
    this.gateCell = new Array(GRID * GRID).fill(null); // zone name for arena doorway cells
    this.vox = new Uint8Array(VX * VX * VY).fill(AIR); // y = 0 is the floor layer
    this.chunks = new Map();
    this.cracked = new Map(); // cell index -> overlay mesh
    this.ores = new Map(); // cell index -> ore
    this.torches = [];
    this.lights = [];
    this.gates = [];
    this.sealed = null;
    this.flow = new Int16Array(GRID * GRID).fill(-1);
    this.flowCell = -1;

    this.carve();
    this.fillCubes();
    this.buildRooms();
    this.placeTorches();
    this.placeBeams();
    for (const z of BIOMES) this.growOres(z, ORES_PER_ZONE);
    for (let z = 0; z < VX; z += CHUNK) for (let x = 0; x < VX; x += CHUNK) this.buildChunk(x / CHUNK, z / CHUNK);
    this.built = true;

    this.pool = Array.from({ length: LIGHTS }, () => {
      const l = new THREE.PointLight(0xffffff, 0, 17, 1.5);
      scene.add(l);
      return l;
    });
  }

  // ---------- grid helpers ----------
  idx(x, z) { return z * GRID + x; }
  cellOf(v) { return Math.floor(v / CELL); }
  centre(c) { return (c + 0.5) * CELL; }
  inside(x, z) { return x >= 0 && z >= 0 && x < GRID && z < GRID; }

  zoneOfCell(x, z) {
    const [a, b, c, d] = ROOMS.hub;
    if (x >= a * 3 && x <= c * 3 + 3 && z >= b * 3 && z <= d * 3 + 3) return 'hub';
    const west = x < GRID / 2, north = z < GRID / 2;
    return north ? (west ? 'amethyst' : 'gold') : (west ? 'sandstone' : 'geode');
  }
  zoneAt(p) { return this.zoneOfCell(this.cellOf(p.x), this.cellOf(p.z)); }

  arenaCentre(zone) {
    const [a, b, c, d] = ROOMS[zone];
    return new THREE.Vector3((a * 3 + 1 + c * 3 + 3) / 2 * CELL, 0, (b * 3 + 1 + d * 3 + 3) / 2 * CELL);
  }

  // Zone name if p is at least `inset` metres inside an arena.
  arenaAt(p, inset = 0) {
    for (const z of BIOMES) {
      const c = this.arenaCentre(z), h = 4 * CELL - inset;
      if (Math.abs(p.x - c.x) < h && Math.abs(p.z - c.z) < h) return z;
    }
    return null;
  }

  solid(x, z) {
    if (!this.inside(x, z)) return true;
    const i = this.idx(x, z);
    return this.type[i] !== OPEN || (this.sealed !== null && this.gateCell[i] === this.sealed);
  }
  solidAt(x, z) { return this.solid(this.cellOf(x), this.cellOf(z)); }

  // Push a circle out of solid cells. Returns true on contact.
  collide(p, r) {
    let touched = false;
    for (let pass = 0; pass < 2; pass++) {
      const x0 = this.cellOf(p.x - r), x1 = this.cellOf(p.x + r), z0 = this.cellOf(p.z - r), z1 = this.cellOf(p.z + r);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        if (!this.solid(x, z)) continue;
        const nx = Math.max(x * CELL, Math.min(p.x, (x + 1) * CELL)), nz = Math.max(z * CELL, Math.min(p.z, (z + 1) * CELL));
        const dx = p.x - nx, dz = p.z - nz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        touched = true;
        if (d > 1e-5) { p.x = nx + (dx / d) * r; p.z = nz + (dz / d) * r; }
        else { // centre is inside the cell: leave through the nearest side
          const l = p.x - x * CELL, t = p.z - z * CELL, m = Math.min(l, CELL - l, t, CELL - t);
          if (m === l) p.x = x * CELL - r; else if (m === CELL - l) p.x = (x + 1) * CELL + r;
          else if (m === t) p.z = z * CELL - r; else p.z = (z + 1) * CELL + r;
        }
      }
    }
    return touched;
  }

  los(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 0.5);
    for (let i = 1; i < n; i++) if (this.solidAt(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n)) return false;
    return true;
  }

  // Centre of the nearest open cell, for things that must stay reachable.
  nearestOpen(p) {
    let best = null, bd = 1e9;
    for (let z = 0; z < GRID; z++) for (let x = 0; x < GRID; x++) {
      if (this.solid(x, z)) continue;
      const d = Math.hypot(this.centre(x) - p.x, this.centre(z) - p.z);
      if (d < bd) { bd = d; best = { x: this.centre(x), z: this.centre(z) }; }
    }
    return best;
  }

  // ---------- generation ----------
  carve() {
    const roomOf = new Map(), id = (x, z) => z * LOGIC + x;
    for (const [name, [a, b, c, d]] of Object.entries(ROOMS)) {
      for (let z = b; z <= d; z++) for (let x = a; x <= c; x++) roomOf.set(id(x, z), name);
      for (let z = b * 3 + 1; z <= d * 3 + 2; z++) for (let x = a * 3 + 1; x <= c * 3 + 2; x++) this.type[this.idx(x, z)] = OPEN;
    }
    for (let z = 0; z < LOGIC; z++) for (let x = 0; x < LOGIC; x++) {
      // Fill one corner of some junctions so tunnels wander. The other three cells keep every exit connected.
      const plug = !roomOf.has(id(x, z)) && this.rnd() < 0.4 ? Math.floor(this.rnd() * 4) : -1;
      for (let k = 0; k < 4; k++) if (k !== plug) this.type[this.idx(x * 3 + 1 + (k & 1), z * 3 + 1 + (k >> 1))] = OPEN;
    }

    const passage = (x, z, dx) => [0, 1].map((k) => (dx ? this.idx(x * 3 + 3, z * 3 + 1 + k) : this.idx(x * 3 + 1 + k, z * 3 + 3)));
    const open = (x, z, dx) => passage(x, z, dx).forEach((i) => { this.type[i] = OPEN; });

    // Kruskal maze over everything except the arenas; the hub counts as one node.
    const parent = Array.from({ length: LOGIC * LOGIC }, (_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const edges = [];
    for (let z = 0; z < LOGIC; z++) for (let x = 0; x < LOGIC; x++) for (const [dx, dz] of [[1, 0], [0, 1]]) {
      if (x + dx >= LOGIC || z + dz >= LOGIC) continue;
      const ra = roomOf.get(id(x, z)), rb = roomOf.get(id(x + dx, z + dz));
      if (ra && ra === rb) { parent[find(id(x, z))] = find(id(x + dx, z + dz)); continue; }
      if ((ra && ra !== 'hub') || (rb && rb !== 'hub')) continue;
      edges.push([x, z, dx, dz, this.rnd()]);
    }
    for (const [x, z] of [[4, 6], [7, 6]]) { open(x, z, 1); parent[find(id(x, z))] = find(id(x + 1, z)); }
    for (const [x, z] of [[6, 4], [6, 7]]) { open(x, z, 0); parent[find(id(x, z))] = find(id(x, z + 1)); }
    edges.sort((a, b) => a[4] - b[4]);
    for (const [x, z, dx, dz] of edges) {
      const a = find(id(x, z)), b = find(id(x + dx, z + dz));
      if (a !== b) { parent[a] = b; open(x, z, dx); } else if (this.rnd() < 0.14) open(x, z, dx);
    }

    // Natural pockets: noise eats into the walls so the maze reads as a cave.
    for (let z = 1; z < GRID - 1; z++) for (let x = 1; x < GRID - 1; x++) {
      const i = this.idx(x, z);
      if (this.type[i] === WALL && this.noise(x * 0.42 + 50, 9, z * 0.42) > 0.66 && DIRS.some(([dx, dz]) => this.type[this.idx(x + dx, z + dz)] === OPEN)) this.type[i] = OPEN;
    }

    // Arena shells and the outer rim can't be broken; each arena gets two doorways.
    for (let i = 0; i < GRID; i++) for (const c of [this.idx(i, 0), this.idx(i, GRID - 1), this.idx(0, i), this.idx(GRID - 1, i)]) this.type[c] = BEDROCK;
    for (const name of BIOMES) {
      const [a, b, c, d] = ROOMS[name];
      for (let z = b * 3; z <= d * 3 + 3; z++) for (let x = a * 3; x <= c * 3 + 3; x++) {
        if (x === a * 3 || z === b * 3 || x === c * 3 + 3 || z === d * 3 + 3) this.type[this.idx(x, z)] = BEDROCK;
      }
      const ex = a === 0 ? c : a - 1, ez = b === 0 ? d : b - 1;
      for (const [x, z, dx] of [[ex, b + 1, 1], [a + 1, ez, 0]]) {
        open(x, z, dx);
        const cells = passage(x, z, dx);
        cells.forEach((i) => { this.gateCell[i] = name; });
        const gx = dx ? x * 3 + 3.5 : x * 3 + 2, gz = dx ? z * 3 + 2 : z * 3 + 3.5;
        this.gates.push({ zone: name, x: gx * CELL, z: gz * CELL, turn: dx });
      }
    }
  }

  // ---------- cubes ----------
  vi(x, y, z) { return (y * VX + z) * VX + x; }
  cube(x, y, z) { return x < 0 || z < 0 || x >= VX || z >= VX || y < 0 || y >= VY ? 0 : this.vox[this.vi(x, y, z)]; }
  // Is there rock at this world position? Used by the camera.
  rockAt(x, y, z) { return this.cube(Math.floor(x / CUBE), Math.floor(y / CUBE) + 1, Math.floor(z / CUBE)) !== AIR; }

  fillCubes() {
    const T = tileId, n = this.noise;
    for (let z = 0; z < VX; z++) for (let x = 0; x < VX; x++) {
      const cx = x >> 1, cz = z >> 1, i = this.idx(cx, cz), type = this.type[i], zone = this.zoneOfCell(cx, cz);
      // Look up the rock type a little way off, so quarters blend raggedly instead of meeting in a line.
      const near = (v, o) => Math.max(0, Math.min(GRID - 1, Math.floor(v / 2 + (n(x * 0.3 + o, 40, z * 0.3) - 0.5) * 7)));
      const R = ROCK[this.zoneOfCell(near(x, 0), near(z, 77))];
      const arena = this.arenaAt({ x: (x + 0.5) * CUBE, z: (z + 0.5) * CUBE });
      let roof = 4 + Math.floor(n(x * 0.17, 3, z * 0.17) * 3.4); // cubes of air above the floor
      if (zone === 'hub') roof = 5 + Math.floor(n(x * 0.2, 3, z * 0.2) * 2);
      if (arena) roof = 7 + (n(x * 0.25, 5, z * 0.25) > 0.6 ? 1 : 0);
      if (this.gateCell[i]) roof = WALL_CUBES;
      else if (roof > 4 && this.rnd() < 0.07) roof--; // small hanging blocks
      for (let y = 0; y < VY; y++) {
        const h = y - 1;
        if (type === OPEN && h >= 0 && h < roof) continue;
        const q = n(x * 0.21, y * 0.3 + 20, z * 0.21), q2 = n(x * 0.33 + 9, y * 0.4, z * 0.33);
        let t;
        if (y === 0) t = q > 0.62 ? R.floor[1] : q2 > 0.68 ? R.floor[2] : R.floor[0];
        else if (type === BEDROCK && h < 5) t = cx === 0 || cz === 0 || cx === GRID - 1 || cz === GRID - 1 ? 'bedrock' : 'bricks';
        else t = q > 0.66 ? R.patch[0] : q2 > 0.7 ? R.patch[1] : R.base;
        this.vox[this.vi(x, y, z)] = T[t];
      }
    }
  }

  // Build one mesh from the visible cube faces, grouped by texture, with corner shading baked in.
  buildChunk(kx, kz) {
    const key = kx + ',' + kz, old = this.chunks.get(key);
    if (old) for (const m of old) { this.scene.remove(m); m.geometry.dispose(); }
    const made = [];
    const air = (x, y, z) => this.cube(x, y, z) === AIR;
    // Rock above head height is a separate mesh that casts no shadow, so the soft fill light reaches the floor.
    for (const upper of [false, true]) {
      const lists = tileMaterials.map(() => ({ p: [], n: [], uv: [], c: [], count: 0 }));
      for (let y = upper ? WALL_CUBES + 1 : 0; y < (upper ? VY : WALL_CUBES + 1); y++)
        for (let z = kz * CHUNK; z < (kz + 1) * CHUNK; z++) for (let x = kx * CHUNK; x < (kx + 1) * CHUNK; x++) {
          const t = this.cube(x, y, z);
          if (t === AIR) continue;
          const tone = 0.9 + (((x * 73) ^ (y * 151) ^ (z * 37)) & 7) * 0.018, L = lists[t];
          for (const { n, c } of FACES) {
            if (!air(x + n[0], y + n[1], z + n[2])) continue;
            const ao = c.map((v) => {
              // the two edge neighbours and the corner neighbour, in the layer the face looks into
              const s = [0, 1, 2].map((a) => (n[a] ? 0 : v[a] ? 1 : -1)), [a, b] = [0, 1, 2].filter((q) => !n[q]);
              const e1 = [...n], e2 = [...n];
              e1[a] += s[a];
              e2[b] += s[b];
              const s1 = !air(x + e1[0], y + e1[1], z + e1[2]), s2 = !air(x + e2[0], y + e2[1], z + e2[2]);
              const s3 = !air(x + n[0] + s[0], y + n[1] + s[1], z + n[2] + s[2]);
              return s1 && s2 ? 0 : 3 - s1 - s2 - s3;
            });
            // split the quad along its brighter diagonal
            const order = ao[0] + ao[2] > ao[1] + ao[3] ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0];
            for (const k of order) {
              const v = c[k], g = AO[ao[k]] * tone;
              L.p.push((x + v[0]) * CUBE, (y - 1 + v[1]) * CUBE, (z + v[2]) * CUBE);
              L.n.push(...n);
              L.uv.push(v[3], v[4]);
              L.c.push(g, g, g);
            }
            L.count += 6;
          }
        }
      const geo = new THREE.BufferGeometry(), all = { p: [], n: [], uv: [], c: [] };
      let start = 0;
      lists.forEach((L, t) => {
        if (!L.count) return;
        geo.addGroup(start, L.count, t);
        start += L.count;
        for (const a of ['p', 'n', 'uv', 'c']) all[a].push(L[a]);
      });
      if (!start) continue;
      const attr = (a, size) => new THREE.BufferAttribute(new Float32Array(all[a].flat()), size);
      geo.setAttribute('position', attr('p', 3));
      geo.setAttribute('normal', attr('n', 3));
      geo.setAttribute('uv', attr('uv', 2));
      geo.setAttribute('color', attr('c', 3));
      const mesh = new THREE.Mesh(geo, tileMaterials);
      mesh.castShadow = !upper;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      made.push(mesh);
    }
    this.chunks.set(key, made);
  }

  // Rebuild every chunk that can see this cell.
  refreshCell(x, z) {
    if (!this.built) return;
    const keys = new Set();
    for (const dx of [-1, 2]) for (const dz of [-1, 2]) {
      const kx = Math.floor((x * 2 + dx) / CHUNK), kz = Math.floor((z * 2 + dz) / CHUNK);
      if (kx >= 0 && kz >= 0 && kx * CHUNK < VX && kz * CHUNK < VX) keys.add(kx + ',' + kz);
    }
    for (const k of keys) this.buildChunk(...k.split(',').map(Number));
  }

  setCell(x, z, tile) {
    for (let y = 1; y <= WALL_CUBES; y++) for (let k = 0; k < 4; k++) this.vox[this.vi(x * 2 + (k & 1), y, z * 2 + (k >> 1))] = tile;
    this.refreshCell(x, z);
  }

  buildRooms() {
    this.hearthPos = new THREE.Vector3(SIZE / 2, 0, SIZE / 2);
    this.hearth = buildHearth();
    this.hearth.position.copy(this.hearthPos);
    this.scene.add(this.hearth);
    const glow = glowSprite(0xffa050, 3.6, 0.35);
    glow.position.copy(this.hearthPos).setY(0.8);
    this.scene.add(glow);
    this.lights.push({ pos: this.hearthPos.clone().setY(2.4), color: new THREE.Color(0xffa860), power: 55, flicker: 1 });

    this.beams = {};
    for (const z of BIOMES) {
      const c = this.arenaCentre(z), color = STONES[z].glow;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.4, 9, 4, 1, true), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { color: { value: new THREE.Color(color) } },
        vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'varying vec2 v; uniform vec3 color; void main(){ gl_FragColor=vec4(color, .4*pow(1.-v.y,1.4)); }',
      }));
      beam.position.set(c.x, 4.5, c.z);
      beam.visible = false;
      this.scene.add(beam);
      this.beams[z] = beam;
      this.lights.push({ pos: c.clone().setY(5.5), color: new THREE.Color(0xffd2a0).lerp(new THREE.Color(color), 0.35), power: 75, flicker: 0.1 });
    }

    for (const g of this.gates) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(CELL * 2, WALL_H), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { t: { value: 0 }, color: { value: new THREE.Color(STONES[g.zone].glow) }, a: { value: 0 } },
        vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        // sampled on a coarse grid so the fog is made of blocks too
        fragmentShader: `varying vec2 v; uniform float t,a; uniform vec3 color;
          float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
          float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
            return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
          void main(){ vec2 q=floor(v*vec2(48.,36.))/12., p=q;
            float f=n(p+vec2(t*.3,-t*.6))*.6+n(p*2.3+vec2(-t*.5,-t*.9))*.4;
            gl_FragColor=vec4(mix(color,vec3(1.,.95,.85),f*.35)*(.3+f*.6), a*(.45+f*.5)); }`,
      }));
      m.position.set(g.x, WALL_H / 2, g.z);
      if (g.turn) m.rotation.y = Math.PI / 2;
      this.scene.add(m);
      g.mesh = m;
    }
  }

  openCells() {
    const cells = [];
    for (let z = 1; z < GRID - 1; z++) for (let x = 1; x < GRID - 1; x++) if (this.type[this.idx(x, z)] === OPEN && !this.gateCell[this.idx(x, z)]) cells.push([x, z, this.rnd()]);
    return cells.sort((a, b) => a[2] - b[2]);
  }

  placeTorches() {
    const spots = [], box = new THREE.BoxGeometry(1, 1, 1);
    const stick = new THREE.MeshLambertMaterial({ map: planks, color: 0xb08a5a }), flame = {};
    for (const [x, z] of this.openCells()) {
      if (spots.some(([a, b]) => Math.hypot(a - x, b - z) < 4.2)) continue;
      const d = DIRS.find(([dx, dz]) => this.type[this.idx(x + dx, z + dz)] !== OPEN);
      if (!d) continue;
      spots.push([x, z]);
      // Blue-green torches in the geode quarter, ordinary ones everywhere else.
      const color = this.zoneOfCell(x, z) === 'geode' ? 0x6fe0e8 : 0xffa545, g = new THREE.Group();
      flame[color] ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.5) });
      const s = new THREE.Mesh(box, stick), f = new THREE.Mesh(box, flame[color]);
      s.scale.set(0.14, 0.66, 0.14);
      f.scale.set(0.17, 0.17, 0.17);
      f.position.y = 0.4;
      const tilt = new THREE.Group();
      tilt.add(s, f);
      tilt.rotation.set(-d[1] * 0.4, 0, d[0] * 0.4);
      const glow = glowSprite(color, 1.7, 0.35);
      glow.position.set(-d[0] * 0.15, 0.4, -d[1] * 0.15);
      g.add(tilt, glow);
      g.position.set(this.centre(x) + d[0] * (CELL / 2 - 0.2), 2.1, this.centre(z) + d[1] * (CELL / 2 - 0.2));
      this.scene.add(g);
      const light = { pos: g.position.clone().add(new THREE.Vector3(-d[0] * 0.7, 0.5, -d[1] * 0.7)), color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.3), power: 22, flicker: 0.8 };
      this.lights.push(light);
      this.torches.push({ cell: this.idx(x + d[0], z + d[1]), group: g, light });
    }
  }

  // Old mine supports across some of the tunnels.
  placeBeams() {
    const box = new THREE.BoxGeometry(1, 1, 1), wood = new THREE.MeshLambertMaterial({ map: planks, color: 0xc9b08c });
    const used = [];
    const part = (sx, sy, sz, x, y, z) => { const m = new THREE.Mesh(box, wood); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; this.scene.add(m); };
    const wall = (x, z) => this.type[this.idx(x, z)] !== OPEN, free = (x, z) => !wall(x, z) && !this.gateCell[this.idx(x, z)];
    for (const [x, z] of this.openCells()) {
      if (used.length >= 26) break;
      if (used.some(([a, b]) => Math.hypot(a - x, b - z) < 4)) continue;
      const w = CELL * 2, t = 0.3;
      if (free(x + 1, z) && wall(x - 1, z) && wall(x + 2, z)) {
        const l = x * CELL, c = this.centre(z);
        part(t, 3.3, t, l + t / 2, 1.65, c); part(t, 3.3, t, l + w - t / 2, 1.65, c); part(w, t, t, l + w / 2, 3.3, c);
      } else if (free(x, z + 1) && wall(x, z - 1) && wall(x, z + 2)) {
        const l = z * CELL, c = this.centre(x);
        part(t, 3.3, t, c, 1.65, l + t / 2); part(t, 3.3, t, c, 1.65, l + w - t / 2); part(t, t, w, c, 3.3, l + w / 2);
      } else continue;
      used.push([x, z]);
    }
  }

  growOres(zone, count, avoid = null) {
    const cand = [];
    for (let z = 1; z < GRID - 1; z++) for (let x = 1; x < GRID - 1; x++) {
      const i = this.idx(x, z);
      if (this.type[i] !== WALL || this.ores.has(i) || this.zoneOfCell(x, z) !== zone) continue;
      if (this.torches.some((t) => t.cell === i)) continue;
      const faces = DIRS.filter(([dx, dz]) => this.type[this.idx(x + dx, z + dz)] === OPEN);
      if (faces.length) cand.push([x, z, faces, this.rnd()]);
    }
    cand.sort((a, b) => a[3] - b[3]);
    for (const [x, z, faces] of cand) {
      if (count <= 0) break;
      const px = this.centre(x), pz = this.centre(z);
      if ([...this.ores.values()].some((o) => Math.hypot(o.pos.x - px, o.pos.z - pz) < 3.5 * CELL)) continue;
      if (avoid && Math.hypot(avoid.x - px, avoid.z - pz) < 6 * CELL) continue;
      this.addOre(zone, x, z, faces);
      count--;
    }
  }

  addOre(kind, x, z, faces) {
    const group = new THREE.Group(), sprites = [], pos = new THREE.Vector3(this.centre(x), 1.5, this.centre(z));
    for (const [dx, dz] of faces) {
      const s = glowSprite(STONES[kind].glow, 4, 0.2);
      s.position.set(dx * (CELL / 2 + 0.5), 0, dz * (CELL / 2 + 0.5));
      sprites.push(s);
      group.add(s);
    }
    group.position.copy(pos);
    this.scene.add(group);
    const [dx, dz] = faces[0], i = this.idx(x, z);
    const light = { pos: pos.clone().add(new THREE.Vector3(dx * (CELL / 2 + 1.5), 0, dz * (CELL / 2 + 1.5))), color: new THREE.Color(STONES[kind].glow), power: 4, flicker: 0.25 };
    this.lights.push(light);
    this.hp[i] = 75;
    this.clearCrack(i);
    this.ores.set(i, { kind, group, sprites, pos, light, phase: this.rnd() * 6 });
    this.setCell(x, z, tileId['ore_' + kind]);
  }

  // ---------- mining ----------
  // Returns null for open cells, else {result: 'bedrock'|'hit'|'break', kind, pos, color}
  damage(x, z, dmg) {
    if (!this.inside(x, z)) return null;
    const i = this.idx(x, z);
    if (this.type[i] === OPEN) return null;
    const pos = new THREE.Vector3(this.centre(x), 1.4, this.centre(z)), color = ZONES[this.zoneOfCell(x, z)].wall;
    if (this.type[i] === BEDROCK) return { result: 'bedrock', pos, color };
    const ore = this.ores.get(i);
    this.hp[i] -= dmg;
    if (this.hp[i] > 0) {
      this.showCrack(i, x, z, 1 - this.hp[i] / (ore ? 75 : 60));
      return { result: 'hit', kind: ore?.kind, pos, color };
    }
    this.openCell(i, x, z);
    return { result: 'break', kind: ore?.kind, pos, color };
  }

  showCrack(i, x, z, amount) {
    if (!this.cracked.has(i)) {
      const g = new THREE.BoxGeometry(CELL + 0.02, WALL_H, CELL + 0.02), uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 2, uv.getY(k) * 3);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
      m.position.set(this.centre(x), WALL_H / 2, this.centre(z));
      this.scene.add(m);
      this.cracked.set(i, m);
    }
    this.cracked.get(i).material.map = cracks[Math.min(3, Math.floor(amount * 4))];
    this.cracked.get(i).material.needsUpdate = true;
  }
  clearCrack(i) {
    const m = this.cracked.get(i);
    if (!m) return;
    this.scene.remove(m);
    m.geometry.dispose();
    m.material.dispose();
    this.cracked.delete(i);
  }

  openCell(i, x, z) {
    this.type[i] = OPEN;
    this.flowCell = -1;
    this.clearCrack(i);
    const dropLight = (l) => { this.lights = this.lights.filter((q) => q !== l); };
    const ore = this.ores.get(i);
    if (ore) { this.scene.remove(ore.group); dropLight(ore.light); this.ores.delete(i); }
    this.torches = this.torches.filter((t) => {
      if (t.cell !== i) return true;
      this.scene.remove(t.group);
      dropLight(t.light);
      return false;
    });
    this.setCell(x, z, AIR);
  }

  // ---------- navigation: a distance field spreading out from the player ----------
  updateFlow(p) {
    const c = this.idx(this.cellOf(p.x), this.cellOf(p.z));
    if (c === this.flowCell) return;
    this.flowCell = c;
    this.flow.fill(-1);
    this.flow[c] = 0;
    const q = [c];
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % GRID, z = (i / GRID) | 0;
      if (this.flow[i] > 24) continue;
      for (const [dx, dz] of DIRS) {
        if (this.solid(x + dx, z + dz)) continue;
        const j = this.idx(x + dx, z + dz);
        if (this.flow[j] < 0) { this.flow[j] = this.flow[i] + 1; q.push(j); }
      }
    }
  }
  flowAt(p) { return this.flow[this.idx(this.cellOf(p.x), this.cellOf(p.z))] ?? -1; }
  flowDir(p, out) {
    const x = this.cellOf(p.x), z = this.cellOf(p.z), here = this.flow[this.idx(x, z)];
    if (here < 1) return false;
    for (const [dx, dz] of DIRS) {
      const f = this.flow[this.idx(x + dx, z + dz)];
      if (f >= 0 && f < here) {
        out.set(this.centre(x + dx) - p.x, 0, this.centre(z + dz) - p.z).normalize();
        return true;
      }
    }
    return false;
  }

  // Open cells a fair distance from the hub and outside arenas, for spawning creatures.
  spawnCells(zone, count, rnd) {
    const out = [], cells = [];
    for (let z = 1; z < GRID - 1; z++) for (let x = 1; x < GRID - 1; x++) {
      if (this.type[this.idx(x, z)] !== OPEN || this.zoneOfCell(x, z) !== zone) continue;
      const p = new THREE.Vector3(this.centre(x), 0, this.centre(z));
      if (this.arenaAt(p, -CELL) || p.distanceTo(this.hearthPos) < 8 * CELL) continue;
      cells.push([p, rnd()]);
    }
    cells.sort((a, b) => a[1] - b[1]);
    for (const [p] of cells) {
      if (out.length >= count) break;
      if (out.every((q) => q.distanceTo(p) > 4 * CELL)) out.push(p);
    }
    return out;
  }

  // ---------- per frame ----------
  update(dt, t, focus, ready) {
    for (const o of this.ores.values()) {
      const k = 0.5 + 0.5 * Math.sin(t * 2.2 + o.phase);
      for (const s of o.sprites) s.material.opacity = 0.08 + k * 0.12;
    }
    for (const g of this.gates) {
      const u = g.mesh.material.uniforms, want = this.sealed === g.zone || ready[g.zone] ? 1 : 0;
      u.t.value = t;
      u.a.value += (want - u.a.value) * Math.min(1, dt * 3);
      g.mesh.visible = u.a.value > 0.02;
    }
    for (const z of BIOMES) this.beams[z].visible = !!ready[z] && this.sealed !== z;

    // Give the few real lights to the nearest sources, fading at the edge so swaps are not visible.
    const near = this.lights.map((l) => [l, Math.hypot(l.pos.x - focus.x, l.pos.z - focus.z)]).sort((a, b) => a[1] - b[1]);
    const edge = Math.min(26, near[LIGHTS]?.[1] ?? 26);
    this.pool.forEach((p, i) => {
      const n = near[i];
      if (!n) { p.intensity = 0; return; }
      const [l, d] = n;
      p.position.copy(l.pos);
      p.color.copy(l.color);
      const f = 1 + l.flicker * 0.07 * (Math.sin(t * 9 + l.pos.x * 3) + Math.sin(t * 13.7 + l.pos.z));
      p.intensity = l.power * f * THREE.MathUtils.clamp((edge - d) / 4, 0, 1);
    });
  }
}
