// Sound, made on the spot with the browser's own synthesiser: no files to load. Short, dry
// noises in keeping with cards on a table: a flick, a thud, a small bell.

let ctx = null;
let muted = false;
try { muted = localStorage.getItem("pa:mute") === "1"; } catch { /* private mode */ }
const last = {};

export const isMuted = () => muted;
export function setMuted(on) {
  muted = on;
  try { localStorage.setItem("pa:mute", on ? "1" : "0"); } catch { /* private mode */ }
}

function audio() {
  if (!ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

/** One note: a wave that starts at `from` Hz, slides to `to`, and dies away over `len` seconds. */
function tone(a, { type = "sine", from, to = from, len = 0.12, vol = 0.12, at = 0 }) {
  const o = a.createOscillator();
  const g = a.createGain();
  const t = a.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

/** A puff of noise: the flick of a card, the scrape of a blade. */
function hiss(a, { len = 0.06, vol = 0.1, freq = 3000, at = 0 }) {
  const n = Math.floor(a.sampleRate * len);
  const buf = a.createBuffer(1, n, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = a.createBufferSource();
  const f = a.createBiquadFilter();
  const g = a.createGain();
  src.buffer = buf;
  f.type = "bandpass";
  f.frequency.value = freq;
  g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination);
  src.start(a.currentTime + at);
}

const SOUNDS = {
  card: (a) => hiss(a, { len: 0.07, freq: 4200, vol: 0.12 }),
  click: (a) => tone(a, { type: "triangle", from: 520, to: 420, len: 0.05, vol: 0.06 }),
  coin: (a) => (tone(a, { type: "triangle", from: 1320, len: 0.09, vol: 0.07 }), tone(a, { type: "triangle", from: 1760, len: 0.16, vol: 0.07, at: 0.07 })),
  hit: (a) => (hiss(a, { len: 0.05, freq: 1800, vol: 0.09 }), tone(a, { type: "triangle", from: 180, to: 90, len: 0.08, vol: 0.1 })),
  crit: (a) => (hiss(a, { len: 0.08, freq: 2600, vol: 0.14 }), tone(a, { type: "square", from: 660, to: 990, len: 0.12, vol: 0.05 })),
  cast: (a) => tone(a, { type: "sine", from: 380, to: 880, len: 0.18, vol: 0.07 }),
  hurt: (a) => tone(a, { type: "sawtooth", from: 150, to: 60, len: 0.12, vol: 0.09 }),
  spell: (a) => tone(a, { type: "sawtooth", from: 520, to: 110, len: 0.24, vol: 0.07 }),
  heal: (a) => tone(a, { type: "sine", from: 520, to: 780, len: 0.16, vol: 0.05 }),
  stun: (a) => tone(a, { type: "square", from: 240, to: 120, len: 0.14, vol: 0.05 }),
  win: (a) => [523, 659, 784, 1047].forEach((f, i) => tone(a, { type: "triangle", from: f, len: 0.3, vol: 0.09, at: i * 0.11 })),
  lose: (a) => [392, 330, 262, 196].forEach((f, i) => tone(a, { type: "sine", from: f, len: 0.4, vol: 0.09, at: i * 0.16 })),
  feat: (a) => [784, 1047, 1319].forEach((f, i) => tone(a, { type: "sine", from: f, len: 0.35, vol: 0.07, at: i * 0.09 })),
};

/** Play a sound by name. Quietly does nothing if sound is off, unknown, or it was played a moment ago. */
export function play(name, gap = 45) {
  if (muted || !SOUNDS[name]) return;
  const now = performance.now();
  if (now - (last[name] ?? 0) < gap) return;
  last[name] = now;
  try {
    const a = audio();
    if (a) SOUNDS[name](a);
  } catch {
    // No sound is no reason to stop the game.
  }
}
