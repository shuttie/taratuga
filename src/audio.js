// Everything is synthesised with WebAudio, so there are no asset files.
let ctx, master, noiseBuf, musicTimer, musicMode = null, step = 0;

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = 0.5;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

export function toggleMute() {
  if (!ctx) return false;
  master.gain.value = master.gain.value ? 0 : 0.5;
  return master.gain.value === 0;
}

function tone(freq, dur, { type = 'sine', vol = 0.2, to, delay = 0, attack = 0.005 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur, { freq = 1000, to, q = 1, vol = 0.2, type = 'bandpass', delay = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  s.loop = true;
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random());
  s.stop(t + dur);
}

const jitter = (f, a = 0.08) => f * (1 + (Math.random() * 2 - 1) * a);
const chime = (notes, gap, opt) => notes.forEach((n, i) => tone(n, 0.7, { ...opt, delay: i * gap }));

export const sfx = {
  swing: () => noise(0.18, { freq: 700, to: 2200, q: 1.5, vol: 0.16 }),
  heavy: () => noise(0.32, { freq: 300, to: 1500, q: 1.2, vol: 0.26 }),
  roll: () => noise(0.28, { freq: 500, to: 180, vol: 0.2 }),
  clink: () => { tone(jitter(1900), 0.12, { type: 'triangle', vol: 0.12 }); noise(0.1, { freq: 2400, vol: 0.22 }); tone(jitter(150), 0.1, { vol: 0.25 }); },
  crumble: () => { noise(0.5, { freq: 420, to: 90, vol: 0.5, q: 0.6 }); tone(90, 0.3, { to: 40, vol: 0.3 }); },
  hit: () => { noise(0.12, { freq: 900, to: 250, vol: 0.4 }); tone(jitter(190), 0.14, { type: 'triangle', to: 80, vol: 0.4 }); },
  grunt: () => { noise(0.22, { freq: jitter(260, 0.2), to: 120, q: 3, vol: 0.28 }); tone(jitter(105, 0.15), 0.2, { type: 'triangle', to: 70, vol: 0.16 }); },
  poof: () => { noise(0.55, { freq: 520, to: 80, vol: 0.45, q: 0.5 }); noise(0.2, { freq: 1300, vol: 0.12, delay: 0.12 }); },
  hurt: () => { tone(160, 0.25, { type: 'square', to: 60, vol: 0.18 }); noise(0.15, { freq: 400, vol: 0.4 }); },
  slam: () => { tone(80, 0.5, { to: 28, vol: 0.7 }); noise(0.4, { freq: 200, to: 60, vol: 0.5, q: 0.5 }); },
  shoot: () => tone(jitter(900), 0.2, { type: 'triangle', to: 380, vol: 0.12 }),
  coin: () => chime([jitter(1200, 0.03), 1800], 0.05, { type: 'triangle', vol: 0.05 }),
  gem: () => chime([523, 659, 784, 1047], 0.09, { type: 'triangle', vol: 0.13 }),
  drink: () => chime([330, 440, 554], 0.1, { vol: 0.16 }),
  empty: () => tone(180, 0.12, { type: 'square', vol: 0.05 }),
  upgrade: () => { tone(1500, 0.4, { type: 'triangle', vol: 0.2 }); tone(1500, 0.4, { type: 'triangle', vol: 0.2, delay: 0.3 }); chime([392, 523, 659, 784], 0.1, { vol: 0.12 }); },
  rest: () => chime([262, 330, 392, 523], 0.18, { vol: 0.12, attack: 0.08 }),
  rumble: () => { noise(1.8, { freq: 120, to: 50, vol: 0.8, q: 0.5 }); chime([110, 131, 165], 0.35, { type: 'sawtooth', vol: 0.08, attack: 0.2 }); },
  died: () => [196, 185, 147, 98].forEach((n, i) => tone(n, 1.8, { type: 'triangle', vol: 0.2, delay: i * 0.35, attack: 0.1 })),
  victory: () => [262, 330, 392, 523, 659, 784].forEach((n, i) => tone(n, 2, { type: 'triangle', vol: 0.14, delay: i * 0.16, attack: 0.05 })),
};

// A sparse plucked line while exploring, and a driving one for bosses.
const EXPLORE = [220, 0, 0, 262, 0, 0, 330, 0, 0, 0, 294, 0, 0, 0, 0, 0, 196, 0, 0, 247, 0, 0, 294, 0, 0, 0, 262, 0, 0, 0, 0, 0];
const BOSS_BASS = [110, 0, 110, 110, 0, 110, 131, 0, 98, 0, 98, 98, 0, 98, 123, 0];
const BOSS_LEAD = [440, 0, 0, 523, 0, 494, 0, 0, 392, 0, 0, 440, 0, 0, 330, 0];

export function setMusic(mode) {
  if (mode === musicMode) return;
  musicMode = mode;
  clearInterval(musicTimer);
  step = 0;
  if (!mode) return;
  const boss = mode === 'boss';
  musicTimer = setInterval(() => {
    if (!ctx || ctx.state !== 'running' || document.hidden) return;
    if (boss) {
      const i = step % 16;
      if (BOSS_BASS[i]) tone(BOSS_BASS[i], 0.22, { type: 'sawtooth', vol: 0.09 });
      if (BOSS_LEAD[i] && step % 64 >= 32) tone(BOSS_LEAD[i], 0.5, { type: 'triangle', vol: 0.07 });
      if (i % 8 === 0) tone(70, 0.25, { to: 35, vol: 0.4 });
      if (i % 8 === 4) noise(0.12, { freq: 1500, vol: 0.1 });
    } else {
      const n = EXPLORE[step % 32];
      if (n) tone(n, 2.2, { type: 'triangle', vol: 0.045, attack: 0.02 });
      if (step % 32 === 0) { tone(110, 7, { vol: 0.05, attack: 2 }); tone(165, 7, { vol: 0.03, attack: 2.5 }); }
    }
    step++;
  }, boss ? 165 : 300);
}
