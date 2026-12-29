import * as THREE from 'three';

// Original 16x16 pixel-art textures, painted in code.
const N = 16;

export function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function texture(paint, seed = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d'), rnd = mulberry(seed * 977);
  const put = (px, py, color) => { x.fillStyle = color; x.fillRect(((px % N) + N) % N, ((py % N) + N) % N, 1, 1); };
  paint(put, rnd, x);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
const fill = (put, f) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) put(x, y, f(x, y)); };

// Speckled rock: a flat base with short horizontal streaks of the other tones.
const rock = (tones, streaks = 34, len = 4) => (put, rnd) => {
  fill(put, () => (rnd() < 0.12 ? tones[1] : tones[0]));
  for (let i = 0; i < streaks; i++) {
    const c = pick(rnd, tones), x = Math.floor(rnd() * N), y = Math.floor(rnd() * N), l = 1 + Math.floor(rnd() * len);
    for (let k = 0; k < l; k++) put(x + k, y, c);
  }
};

// Rounded stones separated by dark gaps.
const cobbles = (tones, gap, count) => (put, rnd) => {
  const pts = Array.from({ length: count }, () => [rnd() * N, rnd() * N, pick(rnd, tones)]);
  const d = (x, y, p) => { const a = Math.abs(x - p[0]), b = Math.abs(y - p[1]); return Math.hypot(Math.min(a, N - a), Math.min(b, N - b)); };
  fill(put, (x, y) => {
    const s = pts.map((p) => [d(x, y, p), p[2]]).sort((a, b) => a[0] - b[0]);
    return s[1][0] - s[0][0] < 0.9 ? gap : rnd() < 0.15 ? pick(rnd, tones) : s[0][1];
  });
};

const STONE = ['#7d7d7d', '#747474', '#868686', '#6b6b6b'];
const paints = {
  stone: rock(STONE),
  cobble: cobbles(['#7c7c7c', '#747474', '#848484', '#6e6e6e'], '#606060', 11),
  deepslate: rock(['#4c4c52', '#434349', '#57575e', '#3a3a40'], 40, 7),
  tuff: rock(['#6a6d66', '#5e625c', '#767a71', '#535750'], 44, 3),
  granite: rock(['#847067', '#78655c', '#907c72', '#6d5b53'], 44, 2),
  dirt: rock(['#6f5c4b', '#645242', '#7a6654', '#594839'], 60, 1),
  gravel: cobbles(['#7b7876', '#85817e', '#706c6a', '#767069'], '#666260', 26),
  moss: rock(['#5d6a48', '#536040', '#677452', '#4a563a'], 60, 2),
  bedrock: cobbles(['#4c4c4c', '#404040', '#585858', '#383838'], '#303030', 15),
  sandstone(put, rnd) {
    const rows = ['#bdb08a', '#b8aa83', '#b2a37b', '#bdb08a', '#a99a72', '#bbae88', '#b8aa83', '#a3936b'];
    fill(put, (x, y) => (rnd() < 0.14 ? pick(rnd, rows) : rows[y >> 1]));
  },
  bricks(put, rnd) {
    fill(put, (x, y) => {
      const row = y >> 3, off = row ? 8 : 0, bx = (x + off) % 16;
      if (y % 8 === 7 || bx === 15) return '#4b4b4b';
      if (y % 8 === 0 || bx === 0) return '#8f8f8f';
      return rnd() < 0.3 ? pick(rnd, STONE) : '#787878';
    });
  },
  planks(put, rnd) {
    fill(put, (x, y) => (y % 4 === 3 ? '#5d4b36' : rnd() < 0.25 ? '#826a4c' : pick(rnd, ['#947b5b', '#8c7455'])));
  },
  // Neutral grey grain that multiplies a material's own colour.
  grain(put, rnd) { fill(put, () => pick(rnd, ['#ffffff', '#f0f0f0', '#e2e2e2', '#d0d0d0', '#c2c2c2'])); },
};

// Ore specks: [x, y, w, h, tone]. The same list paints the colour and the glow.
const ORES = {
  amethyst: { base: 'deepslate', tones: ['#6a35b0', '#a562ee', '#dcb0ff'], specks: (() => {
    const out = []; // slanted shards
    for (const [x, y, l] of [[2, 5, 4], [7, 3, 3], [11, 6, 4], [4, 12, 4], [10, 14, 5]]) for (let k = 0; k < l; k++) out.push([x + k, y - k, 1, 1, 1], [x + k + 1, y - k, 1, 1, k === l - 1 ? 2 : 0]);
    return out;
  })() },
  gold: { base: 'stone', tones: ['#b8801c', '#f3c332', '#fff3a0'], specks: [
    [2, 2, 3, 2, 1], [3, 4, 2, 1, 0], [2, 2, 1, 1, 2], [9, 1, 2, 2, 1], [11, 2, 2, 2, 0], [9, 1, 1, 1, 2], [5, 7, 4, 2, 1], [6, 9, 2, 1, 0], [6, 7, 1, 1, 2],
    [12, 7, 2, 3, 1], [12, 7, 1, 1, 2], [1, 11, 2, 2, 1], [2, 13, 2, 1, 0], [9, 12, 4, 2, 1], [10, 14, 2, 1, 0], [10, 12, 1, 1, 2]] },
  sandstone: { base: 'sandstone', tones: ['#b4501c', '#f0812e', '#ffc070'], specks: [ // square fossil spiral
    [3, 3, 10, 1, 1], [12, 4, 1, 9, 1], [4, 12, 8, 1, 1], [4, 6, 1, 6, 1], [5, 6, 5, 1, 1], [9, 7, 1, 3, 1], [7, 9, 2, 1, 2], [3, 4, 9, 1, 0], [5, 11, 7, 1, 0]] },
  geode: { base: 'tuff', tones: ['#0f4a50', '#2fb8b0', '#a8f2ea'], specks: [ // pale rind around a crystal hollow
    [5, 3, 6, 1, 3], [3, 5, 1, 6, 3], [12, 5, 1, 6, 3], [5, 12, 6, 1, 3], [4, 4, 1, 1, 3], [11, 4, 1, 1, 3], [4, 11, 1, 1, 3], [11, 11, 1, 1, 3],
    [5, 4, 6, 8, 0], [4, 5, 8, 6, 0], [6, 5, 2, 3, 1], [9, 6, 2, 2, 1], [5, 8, 2, 2, 1], [8, 9, 3, 2, 1], [6, 5, 1, 1, 2], [10, 6, 1, 1, 2], [9, 9, 1, 1, 2], [5, 9, 1, 1, 2]] },
};
function ore({ base, tones, specks }, glow) {
  return (put, rnd) => {
    if (glow) fill(put, () => '#000000'); else paints[base](put, rnd);
    for (const [x, y, w, h, t] of specks) {
      if (glow && t === 3) continue;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, t === 3 ? '#a9ada6' : tones[t]);
    }
  };
}

const crack = (stage) => (put, rnd) => {
  for (let i = 0; i < 3 + stage * 3; i++) {
    let x = 8, y = 8;
    const dx = rnd() - 0.5, dy = rnd() - 0.5;
    for (let k = 0; k < 3 + stage * 3; k++) {
      put(x, y, 'rgba(12,10,10,.8)');
      if (rnd() < Math.abs(dx) / (Math.abs(dx) + Math.abs(dy))) x += Math.sign(dx); else y += Math.sign(dy);
      if (rnd() < 0.2) x += rnd() < 0.5 ? 1 : -1;
    }
  }
};

export const TILES = ['stone', 'cobble', 'deepslate', 'tuff', 'granite', 'dirt', 'gravel', 'moss', 'sandstone', 'bricks', 'bedrock', 'ore_sandstone', 'ore_amethyst', 'ore_gold', 'ore_geode'];
export const tileId = Object.fromEntries(TILES.map((t, i) => [t, i]));
export const grain = texture(paints.grain, 3);
export const planks = texture(paints.planks, 5);
export const cracks = [0, 1, 2, 3].map((s) => texture(crack(s), 21));

export const tileMaterials = TILES.map((name, i) => {
  if (!name.startsWith('ore_')) return new THREE.MeshLambertMaterial({ map: texture(paints[name], i + 11), vertexColors: true });
  const o = ORES[name.slice(4)];
  return new THREE.MeshLambertMaterial({ map: texture(ore(o, false), i + 11), emissiveMap: texture(ore(o, true), i + 11), emissive: 0xffffff, emissiveIntensity: 0.6, vertexColors: true });
});
