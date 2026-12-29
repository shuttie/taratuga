// All tunable game data lives here.

export const CELL = 2.4; // metres per grid cell
export const LOGIC = 13; // maze is LOGIC x LOGIC rooms, each 2x2 cells with 1-cell walls
export const GRID = LOGIC * 3 + 1;
export const WALL_H = 3.6; // height of a tunnel you dig, three cubes

// Difficulty in one place. Raise the damage values or lower `windup` for a harder game.
export const TUNE = {
  mobDamage: 0.5, bossDamage: 0.8, // multiply everything creatures deal
  mobHp: 0.75, bossHp: 0.9,
  windup: 1.4, // how long creatures telegraph an attack
  mobPause: [1.6, 2.8], bossPause: [0.8, 1.4], // seconds between attacks
  attackers: 1, // small creatures allowed to attack at the same time
  sight: 7.5, leash: 14, // metres to notice you, and to give up
  mobsPerZone: 7,
  playerHp: 140, flasks: 6, heal: 65,
  iframes: 0.46, // seconds of safety in a roll
  grace: 1.3, // seconds of safety after being hit
  killHeal: 10, // health back for each creature beaten
  regenDelay: 6, regen: 6, // health per second once left alone for a while
};
export const STONES_TO_WAKE = 5; // stones of one kind needed before that quarter's boss spawns
export const ORES_PER_ZONE = 9;

export const ZONES = {
  hub: {
    name: 'The Hearth', sub: 'A quiet place to rest',
    wall: 0x7d7d7d, fog: 0x0e0d0d,
  },
  sandstone: {
    name: 'Sandstone Deep', sub: 'South-west quarter', dir: 'south-west',
    wall: 0xd0be8a, fog: 0x14100a,
  },
  amethyst: {
    name: 'Violet Hollows', sub: 'North-west quarter', dir: 'north-west',
    wall: 0x4c4c52, fog: 0x0d0b12,
  },
  gold: {
    name: 'Gilded Galleries', sub: 'North-east quarter', dir: 'north-east',
    wall: 0x7d7a76, fog: 0x110e08,
  },
  geode: {
    name: 'Hollow Heart', sub: 'South-east quarter', dir: 'south-east',
    wall: 0x6a6d66, fog: 0x090f11,
  },
};
export const BIOMES = ['sandstone', 'amethyst', 'gold', 'geode'];

export const STONES = {
  sandstone: {
    name: 'Sunset Sandstone', color: 0xff8a45, glow: 0xff7a30, value: 60,
    note: 'Banded slabs around a glowing fossil spiral. It is warm to the touch.',
  },
  amethyst: {
    name: 'Amethyst', color: 0xa552ff, glow: 0x9a3cff, value: 80,
    note: 'Violet spires that hum when the pick comes near.',
  },
  gold: {
    name: 'Gold', color: 0xffc832, glow: 0xffb000, value: 110,
    note: 'Heavy nuggets, packed tight in the seams.',
  },
  geode: {
    name: 'Geode Crystal', color: 0x4ff0e0, glow: 0x20e0d8, value: 95,
    note: 'A dull shell on the outside, with a whole sky of crystal inside.',
  },
};

export const MOBS = {
  pebbling: {
    name: 'Rubble Walker', zone: 'All quarters', hp: 34, speed: 2.8, radius: 0.5, dmg: 12, money: 18, poise: 14,
    note: 'Fallen stone that has learned to walk. It lowers its head before it charges.',
  },
  dunelet: {
    name: 'Sandback', zone: 'sandstone', hp: 66, speed: 2.2, radius: 0.65, dmg: 16, money: 32, poise: 30,
    note: 'A cave tortoise with a sandstone shell. When it pulls in its head, step aside.',
  },
  shardhog: {
    name: 'Shardback Boar', zone: 'amethyst', hp: 42, speed: 2.7, radius: 0.55, dmg: 13, money: 34, poise: 16,
    note: 'Sheds sharp crystal at a distance. Close in quickly.',
  },
  nugget: {
    name: 'Ore Crab', zone: 'gold', hp: 84, speed: 2.4, radius: 0.7, dmg: 18, money: 58, poise: 40,
    note: 'Feeds along gold seams and carries some of the ore in its plate. Slow, with a long reach.',
  },
  geodling: {
    name: 'Geode Golem', zone: 'geode', hp: 76, speed: 2.4, radius: 0.65, dmg: 17, money: 46, poise: 34,
    note: 'Leaps and lands heavily. The ring on the ground shows where.',
  },
};

export const BOSSES = {
  sandstone: {
    name: 'Old Taratuga', hp: 620, speed: 2.3, radius: 1.7, dmg: 26, money: 600, poise: 220,
    note: 'A tortoise older than the tunnels. The rock settled on its back while it slept.',
    relic: 'Sandstone Heart', relicNote: 'Maximum health +25',
  },
  amethyst: {
    name: 'The Amethyst Stag', hp: 560, speed: 3.4, radius: 1.35, dmg: 24, money: 700, poise: 180,
    note: 'Its antlers are crystal, grown over centuries in the dark. It leaps great distances.',
    relic: 'Violet Heart', relicNote: 'Heavy attacks release a violet shockwave',
  },
  gold: {
    name: 'The Gilded Colossus', hp: 720, speed: 2.7, radius: 1.5, dmg: 27, money: 1000, poise: 240,
    note: 'A quarry guardian held together by veins of gold. It hurls the loose pieces.',
    relic: 'Gilded Heart', relicNote: 'Earn 40% more glimmer',
  },
  geode: {
    name: 'Geodon, the Hollow Giant', hp: 800, speed: 2.5, radius: 1.6, dmg: 26, money: 900, poise: 250,
    note: 'Plain rock outside, crystal within. The ground rings when it walks.',
    relic: 'Geode Heart', relicNote: 'Two more flasks',
  },
};

// Pickaxe upgrades, bought at the hearth.
export const UPGRADES = {
  head: { name: 'Pick Head', desc: 'More damage to creatures and stone', max: 5, effect: (l) => `Damage +${l * 30}%` },
  haft: { name: 'Haft', desc: 'Faster swings that cost less stamina', max: 5, effect: (l) => `Speed +${l * 6}%, stamina cost -${l * 7}%` },
  charm: { name: 'Pommel Charm', desc: 'More health and stronger flasks', max: 5, effect: (l) => `Health +${l * 15}, flask +${l * 8}` },
};
export const upgradeCost = (level) => Math.round((150 * 1.6 ** level) / 10) * 10;

export const PICK_TIERS = [
  { name: 'Worn Pickaxe', color: 0x8d9299, glow: 0x000000 },
  { name: 'Tempered Pickaxe', color: 0xb9c4d0, glow: 0x000000 },
  { name: 'Sandforged Pickaxe', color: 0xe09a5c, glow: 0x401800 },
  { name: 'Violet Pickaxe', color: 0xa87be8, glow: 0x3a1080 },
  { name: 'Gilded Pickaxe', color: 0xffce55, glow: 0x5a3800 },
  { name: 'Skybreaker', color: 0x8ff5ec, glow: 0x108880 },
];
