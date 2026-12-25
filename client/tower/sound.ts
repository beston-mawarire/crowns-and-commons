// Tower Raid, browser side: sound effects (Kenney's RPG Audio and Impact Sounds, public domain)
// and music carried over from Deck Dungeon. Nothing plays until the player has clicked something,
// because browsers do not allow it sooner.

const NAMES = ["swing", "hit", "bash", "smite", "hurt", "lock", "open", "roll", "loot", "die", "aegis", "warn", "coins", "door", "bell", "page", "click", "crack", "ice"] as const;
export type Sfx = (typeof NAMES)[number];

let ctx: AudioContext | null = null;
const buffers = new Map<Sfx, AudioBuffer>();
let muted = false;
try { muted = localStorage.getItem("tower:mute") === "1"; } catch { /* private mode */ }
let music: HTMLAudioElement | null = null;
let track = "";

/** Call from a click or key press: starts the audio system and loads the effects. */
export function unlockSound() {
  if (ctx) return;
  try { ctx = new AudioContext(); } catch { return; }
  for (const n of NAMES) {
    fetch(`/tower/sfx/${n}.ogg`).then((r) => r.arrayBuffer()).then((b) => ctx!.decodeAudioData(b)).then((buf) => buffers.set(n, buf)).catch(() => {});
  }
  if (track) playMusic(track);
}

/** Play an effect. `volume` is 0 to 1; `rate` above 1 is higher and shorter. */
export function sfx(name: Sfx, volume = 0.6, rate = 1) {
  const buf = buffers.get(name);
  if (!ctx || !buf || muted) return;
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = buf;
  src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  gain.gain.value = volume * loud.sound;
  src.connect(gain).connect(ctx.destination);
  src.start();
}

/** How loud effects and music are, each from 0 to 1. Kept on this computer between visits. */
const loud = { sound: 1, music: 1 };
try { const saved = JSON.parse(localStorage.getItem("tower:volume") ?? "{}"); if (saved.sound >= 0 && saved.sound <= 1) loud.sound = saved.sound; if (saved.music >= 0 && saved.music <= 1) loud.music = saved.music; } catch { /* no saved volume */ }
/** Music at full on the slider is quiet enough to sit under the effects. */
const MUSIC_FULL = 0.22;
export const volumeOf = (what: "sound" | "music") => loud[what];
/** Set how loud effects or music are (0 to 1) and remember it. */
export function setVolume(what: "sound" | "music", v: number) {
  loud[what] = Math.max(0, Math.min(1, v));
  if (music) music.volume = MUSIC_FULL * loud.music;
  try { localStorage.setItem("tower:volume", JSON.stringify(loud)); } catch { /* cannot save */ }
}

/** A second of hiss, made once: the raw stuff of the fire and lightning sounds. */
let hiss: AudioBuffer | null = null;
function noise(): AudioBuffer {
  if (hiss) return hiss;
  hiss = ctx!.createBuffer(1, ctx!.sampleRate, ctx!.sampleRate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return hiss;
}

/** A sound that plays for as long as a held ability is held. */
let held: { kind: string; stop: () => void } | null = null;
/**
 * The sound of a held ability: "flame" is a low roar, "zap" a crackling buzz. Call it every frame with what is
 * being held (or null); it starts and stops the sound only when that changes.
 */
export function holdSound(kind: "flame" | "zap" | null) {
  if ((held?.kind ?? null) === kind) return;
  held?.stop();
  held = null;
  if (!kind || !ctx || muted) return;
  const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  src.buffer = noise(); src.loop = true;
  filter.type = "bandpass";
  filter.frequency.value = kind === "flame" ? 420 : 2600; filter.Q.value = kind === "flame" ? 0.6 : 3;
  gain.gain.setValueAtTime(0, ctx.currentTime);
  gain.gain.linearRampToValueAtTime((kind === "flame" ? 0.34 : 0.16) * loud.sound, ctx.currentTime + 0.08);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start();
  const extra: OscillatorNode[] = [];
  if (kind === "zap") {
    // A buzz under the crackle, wobbling quickly.
    const buzz = ctx.createOscillator(), wobble = ctx.createOscillator(), depth = ctx.createGain(), vol = ctx.createGain();
    buzz.type = "sawtooth"; buzz.frequency.value = 110; wobble.frequency.value = 31; depth.gain.value = 45; vol.gain.value = 0.07 * loud.sound;
    wobble.connect(depth).connect(buzz.frequency); buzz.connect(vol).connect(ctx.destination);
    buzz.start(); wobble.start(); extra.push(buzz, wobble);
  }
  const c = ctx;
  held = { kind, stop: () => { gain.gain.cancelScheduledValues(c.currentTime); gain.gain.setTargetAtTime(0, c.currentTime, 0.05); src.stop(c.currentTime + 0.25); for (const o of extra) o.stop(); } };
}

let wind: { stop: () => void } | null = null;
/**
 * An ability being wound up: a taut hum that climbs and tightens for `secs` seconds and then holds at the top.
 * `windUp(0)` stops it (the shot is loosed, or the wind-up is broken off).
 */
export function windUp(secs: number, volume = 0.22) {
  wind?.stop(); wind = null;
  if (!ctx || muted || secs <= 0) return;
  const c = ctx, t = c.currentTime, v = volume * loud.sound;
  const low = c.createOscillator(), high = c.createOscillator(), shake = c.createOscillator(), depth = c.createGain(), filter = c.createBiquadFilter(), gain = c.createGain();
  low.type = "sawtooth"; high.type = "triangle";
  low.frequency.setValueAtTime(110, t); low.frequency.exponentialRampToValueAtTime(440, t + secs);
  high.frequency.setValueAtTime(165, t); high.frequency.exponentialRampToValueAtTime(660, t + secs);
  filter.type = "lowpass"; filter.frequency.setValueAtTime(380, t); filter.frequency.exponentialRampToValueAtTime(2400, t + secs);
  gain.gain.setValueAtTime(v * 0.15, t); gain.gain.linearRampToValueAtTime(v, t + secs);
  // A quiver that quickens as it nears the top, like a string pulled tighter.
  shake.frequency.setValueAtTime(6, t); shake.frequency.linearRampToValueAtTime(24, t + secs); depth.gain.value = v * 0.3;
  shake.connect(depth).connect(gain.gain);
  low.connect(filter); high.connect(filter); filter.connect(gain).connect(c.destination);
  for (const o of [low, high, shake]) o.start(t);
  wind = { stop: () => { gain.gain.cancelScheduledValues(c.currentTime); gain.gain.setTargetAtTime(0, c.currentTime, 0.03); for (const o of [low, high, shake]) o.stop(c.currentTime + 0.2); } };
}
/** The wind-up has reached the top: two bright pings, the second higher. */
export function windFull(volume = 0.3) {
  if (!ctx || muted) return;
  const t = ctx.currentTime, v = volume * loud.sound;
  [1320, 1980].forEach((hz, i) => {
    const osc = ctx!.createOscillator(), gain = ctx!.createGain();
    osc.type = "sine"; osc.frequency.value = hz;
    gain.gain.setValueAtTime(v, t + i * 0.07); gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.25);
    osc.connect(gain).connect(ctx!.destination); osc.start(t + i * 0.07); osc.stop(t + i * 0.07 + 0.3);
  });
}

/** Short made-up sounds with no file: "blink" is a quick falling whoosh, "boom" a deep thump, "frost" a bright shatter. */
export function synth(kind: "blink" | "boom" | "frost", volume = 0.5) {
  if (!ctx || muted) return;
  volume *= loud.sound;
  const t = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
  const [from, to, len, type]: [number, number, number, OscillatorType] = kind === "blink" ? [1400, 260, 0.22, "sine"] : kind === "boom" ? [150, 38, 0.5, "triangle"] : [2400, 900, 0.3, "triangle"];
  osc.type = type;
  osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(to, t + len);
  gain.gain.setValueAtTime(volume, t); gain.gain.exponentialRampToValueAtTime(0.001, t + len);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t); osc.stop(t + len + 0.05);
  // A burst of hiss on top: air for the blink, the blast for the boom, ice for the frost.
  const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), ng = ctx.createGain();
  src.buffer = noise();
  filter.type = kind === "boom" ? "lowpass" : "highpass"; filter.frequency.value = kind === "boom" ? 700 : kind === "frost" ? 3500 : 1800;
  ng.gain.setValueAtTime(volume * (kind === "boom" ? 0.9 : 0.35), t); ng.gain.exponentialRampToValueAtTime(0.001, t + len * (kind === "boom" ? 1.2 : 0.8));
  src.connect(filter).connect(ng).connect(ctx.destination);
  src.start(t); src.stop(t + len * 1.3);
}

/**
 * The party levels up: a short trumpet call. Three quick rising notes and a long high one held with a little shake,
 * each note two bright reeds a hair apart through a filter that opens as it sounds, with a third below for body.
 */
export function levelUp(volume = 0.32) {
  if (!ctx || muted) return;
  const c = ctx, t0 = c.currentTime + 0.03, v = volume * loud.sound;
  // G4, C5, E5, then G5 held: semitones above G4, when each starts, and how long it sounds.
  const call: [number, number, number][] = [[0, 0, 0.13], [5, 0.13, 0.13], [9, 0.26, 0.13], [12, 0.39, 0.75]];
  for (const [semi, at, len] of call) {
    const start = t0 + at, hz = 392 * Math.pow(2, semi / 12), last = len > 0.3;
    const filter = c.createBiquadFilter(), gain = c.createGain();
    filter.type = "lowpass"; filter.Q.value = 2.5;
    filter.frequency.setValueAtTime(700, start); filter.frequency.linearRampToValueAtTime(3600, start + 0.05); filter.frequency.linearRampToValueAtTime(last ? 2200 : 2600, start + len);
    gain.gain.setValueAtTime(0.0001, start); gain.gain.linearRampToValueAtTime(v, start + 0.025);
    gain.gain.setValueAtTime(v, start + len * (last ? 0.6 : 0.8)); gain.gain.exponentialRampToValueAtTime(0.001, start + len + 0.06);
    for (const [mult, detune, share] of [[1, -5, 1], [1, 6, 0.8], [0.5, 0, 0.35], [last ? 1.26 : 1, 0, last ? 0.5 : 0]] as const) {
      if (!share) continue;
      const osc = c.createOscillator(), part = c.createGain();
      osc.type = "sawtooth"; osc.frequency.value = hz * mult; osc.detune.value = detune; part.gain.value = share;
      if (last) { const shake = c.createOscillator(), depth = c.createGain(); shake.frequency.value = 5.5; depth.gain.setValueAtTime(0, start); depth.gain.linearRampToValueAtTime(hz * 0.008, start + 0.3); shake.connect(depth).connect(osc.frequency); shake.start(start); shake.stop(start + len + 0.1); }
      osc.connect(part).connect(filter); osc.start(start); osc.stop(start + len + 0.1);
    }
    filter.connect(gain).connect(c.destination);
  }
}
/**
 * The fanfare for finding a Legendary: a bell and a rising run of notes ending on a held chord.
 * A Mythic's is lower, longer and has one more step.
 */
export function fanfare(mythic = false) {
  if (!ctx || muted) return;
  sfx("bell", 0.9, mythic ? 0.75 : 1);
  const base = mythic ? 392 : 523.25;
  const steps = mythic ? [0, 4, 7, 12, 16, 19] : [0, 4, 7, 12, 16];
  const t0 = ctx.currentTime + 0.05, gap = 0.11;
  const note = (semi: number, at: number, len: number, vol: number, type: OscillatorType) => {
    const osc = ctx!.createOscillator(), gain = ctx!.createGain();
    osc.type = type;
    osc.frequency.value = base * Math.pow(2, semi / 12);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(vol * loud.sound, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, at + len);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(at); osc.stop(at + len + 0.05);
  };
  steps.forEach((s, i) => note(s, t0 + i * gap, 0.35, 0.16, "triangle"));
  const end = t0 + steps.length * gap;
  for (const s of [0, 4, 7, 12]) { note(s + 12, end, 1.4, 0.09, "triangle"); note(s, end, 1.4, 0.05, "square"); }
}

/** How long the track before fades out when the music changes, in milliseconds. */
const MUSIC_FADE = 450;
/**
 * Loop a music track: "moonlight" in the lobby; "gameplay", "silent_reach" and "hollow_vale" for the tower's three levels;
 * "bossfloor_1..3" on each level's boss floor and "boss_1..3" in the fight; "guardian", "sorcerer" and "died".
 * The track before fades out quickly under the new one.
 */
export function playMusic(name: string) {
  if (track === name && music) return;
  track = name;
  if (!ctx) return;
  const old = music;
  if (old) {
    const from = old.volume, t0 = performance.now();
    const fade = () => { const k = (performance.now() - t0) / MUSIC_FADE; if (k >= 1) old.pause(); else { old.volume = from * (1 - k); setTimeout(fade, 40); } };
    fade();
  }
  music = new Audio(`/tower/music/${name}.mp3`);
  music.loop = true;
  music.volume = MUSIC_FULL * loud.music;
  music.muted = muted;
  music.play().catch(() => {});
}

/** Is the sound off? */
export const isMuted = () => muted;

/** Turn all sound off or back on. Remembered for next time. */
export function toggleMute(): boolean {
  muted = !muted;
  if (muted) holdSound(null);
  if (music) music.muted = muted;
  try { localStorage.setItem("tower:mute", muted ? "1" : "0"); } catch { /* private mode */ }
  return muted;
}

let lastPunch = 0;
/**
 * A critical hit: a deep thump, a crack on top of it and a short burst of noise. Made here and not from a recording, so it
 * can hit as hard as it needs to. Not more than one every 70 milliseconds, or a big spell would be a roar.
 */
export function punch(volume = 0.9) {
  if (!ctx || muted) return;
  const now = ctx.currentTime;
  if (now - lastPunch < 0.07) return;
  lastPunch = now;
  const out = ctx.createGain();
  out.gain.value = volume * loud.sound;
  out.connect(ctx.destination);
  // The thump: a sine that drops from 190 Hz to 42 Hz.
  const low = ctx.createOscillator(), lowGain = ctx.createGain();
  low.type = "sine"; low.frequency.setValueAtTime(190, now); low.frequency.exponentialRampToValueAtTime(42, now + 0.16);
  lowGain.gain.setValueAtTime(1.0, now); lowGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  low.connect(lowGain).connect(out); low.start(now); low.stop(now + 0.26);
  // The crack: a square that falls fast.
  const mid = ctx.createOscillator(), midGain = ctx.createGain();
  mid.type = "square"; mid.frequency.setValueAtTime(720, now); mid.frequency.exponentialRampToValueAtTime(140, now + 0.06);
  midGain.gain.setValueAtTime(0.28, now); midGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
  mid.connect(midGain).connect(out); mid.start(now); mid.stop(now + 0.1);
  // The burst: 50 milliseconds of noise through a band-pass.
  const len = Math.floor(ctx.sampleRate * 0.05), buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const noise = ctx.createBufferSource(), band = ctx.createBiquadFilter(), noiseGain = ctx.createGain();
  noise.buffer = buf; band.type = "bandpass"; band.frequency.value = 2400; band.Q.value = 0.8; noiseGain.gain.value = 0.5;
  noise.connect(band).connect(noiseGain).connect(out); noise.start(now);
}

const lastStrike = [0, 0, 0, 0];
/**
 * A hit landing, by what struck: 0 a Crusader's blade (a ring of steel), 1 a Monk's staff (a wooden knock), 2 a
 * Ranger's arrow (a snap and a thud), 3 a Wizard's spell (a glassy chime). `big` blows (a Smite, a Focus Shot) sit lower
 * and last longer. Each kind sounds at most once every 45 milliseconds.
 */
export function strike(kind: number, big = false, volume = 0.5) {
  if (!ctx || muted || kind < 0 || kind > 3) return;
  const now = ctx.currentTime;
  if (now - lastStrike[kind] < 0.045) return;
  lastStrike[kind] = now;
  const out = ctx.createGain();
  out.gain.value = volume * loud.sound;
  out.connect(ctx.destination);
  const low = big ? 0.7 : 1, long = big ? 1.5 : 1, wob = 0.94 + Math.random() * 0.12;
  const tone = (type: OscillatorType, f0: number, f1: number, secs: number, level: number) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain();
    o.type = type; o.frequency.setValueAtTime(f0 * low * wob, now); o.frequency.exponentialRampToValueAtTime(f1 * low * wob, now + secs * long);
    g.gain.setValueAtTime(level, now); g.gain.exponentialRampToValueAtTime(0.001, now + secs * long);
    o.connect(g).connect(out); o.start(now); o.stop(now + secs * long + 0.02);
  };
  const hiss = (type: BiquadFilterType, freq: number, secs: number, level: number) => {
    const len = Math.floor(ctx!.sampleRate * secs), buf = ctx!.createBuffer(1, len, ctx!.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
    const n = ctx!.createBufferSource(), f = ctx!.createBiquadFilter(), g = ctx!.createGain();
    n.buffer = buf; f.type = type; f.frequency.value = freq * low; g.gain.value = level;
    n.connect(f).connect(g).connect(out); n.start(now);
  };
  if (kind === 0) { hiss("highpass", 3200, 0.07, 0.5); tone("triangle", 2100, 1500, 0.16, 0.22); tone("sine", 240, 90, 0.08, 0.5); }
  else if (kind === 1) { tone("sine", 330, 140, 0.09, 0.8); tone("square", 520, 260, 0.03, 0.12); hiss("lowpass", 900, 0.05, 0.4); }
  else if (kind === 2) { hiss("bandpass", 1500, 0.04, 0.7); tone("sine", 260, 110, 0.1, 0.6); }
  else { tone("sine", 1320, 990, 0.14, 0.3); tone("sine", 1980, 1760, 0.1, 0.18); hiss("highpass", 5000, 0.05, 0.25); }
}

/** A footstep: a soft, muffled pad of low noise that swells in and dies away. Left and right feet sit a little apart in pitch. */
export function footstep(left: boolean) {
  if (!ctx || muted) return;
  const now = ctx.currentTime, len = Math.floor(ctx.sampleRate * 0.09), buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
  // No sharp start: the noise rises over the first fifth, then falls away.
  for (let i = 0; i < len; i++) { const u = i / len; data[i] = (Math.random() * 2 - 1) * (u < 0.2 ? u / 0.2 : (1 - u) / 0.8) ** 2; }
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  n.buffer = buf; f.type = "lowpass"; f.frequency.value = left ? 250 : 330; f.Q.value = 0.3; g.gain.value = 0.26 * loud.sound;
  n.connect(f).connect(g).connect(ctx.destination); n.start(now);
}

const lastFoe: Record<string, number> = {};
/**
 * The sound of an enemy's attack: a swipe (a lunge or a sweep landing), a rush (a charge), a blast (a circle going off),
 * a beam (a lancer's line), a bolt or an orb let fly, a thud (a jumper landing). Each at most once every 60 milliseconds.
 */
export function foe(kind: "swipe" | "rush" | "blast" | "beam" | "bolt" | "orb" | "thud" | "none", volume = 0.35) {
  if (!ctx || muted || kind === "none") return;
  const now = ctx.currentTime;
  if (now - (lastFoe[kind] ?? 0) < 0.06) return;
  lastFoe[kind] = now;
  const out = ctx.createGain();
  out.gain.value = volume * loud.sound;
  out.connect(ctx.destination);
  const tone = (type: OscillatorType, f0: number, f1: number, secs: number, level: number) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(f1, now + secs);
    g.gain.setValueAtTime(level, now); g.gain.exponentialRampToValueAtTime(0.001, now + secs);
    o.connect(g).connect(out); o.start(now); o.stop(now + secs + 0.02);
  };
  const hiss = (type: BiquadFilterType, f0: number, f1: number, secs: number, level: number) => {
    const len = Math.floor(ctx!.sampleRate * secs), buf = ctx!.createBuffer(1, len, ctx!.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / len);
    const n = ctx!.createBufferSource(), f = ctx!.createBiquadFilter(), g = ctx!.createGain();
    n.buffer = buf; f.type = type; f.frequency.setValueAtTime(f0, now); f.frequency.exponentialRampToValueAtTime(f1, now + secs); g.gain.value = level;
    n.connect(f).connect(g).connect(out); n.start(now);
  };
  if (kind === "swipe") hiss("bandpass", 900, 2600, 0.14, 0.8);
  else if (kind === "rush") { hiss("lowpass", 300, 900, 0.3, 0.8); tone("sawtooth", 70, 110, 0.3, 0.25); }
  else if (kind === "blast") { tone("sine", 120, 40, 0.3, 0.9); hiss("lowpass", 1400, 200, 0.22, 0.6); }
  else if (kind === "beam") { tone("sawtooth", 880, 220, 0.28, 0.3); tone("square", 1760, 440, 0.2, 0.12); hiss("highpass", 4000, 2000, 0.2, 0.25); }
  else if (kind === "bolt") { hiss("bandpass", 2400, 900, 0.09, 0.7); tone("triangle", 700, 300, 0.08, 0.3); }
  else if (kind === "orb") { tone("sine", 220, 330, 0.4, 0.35); tone("sine", 333, 495, 0.4, 0.18); }
  else { tone("sine", 100, 36, 0.22, 1.0); hiss("lowpass", 700, 150, 0.14, 0.6); }
}
