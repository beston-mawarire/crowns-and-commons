// Tower Raid, browser side: sound effects (Kenney's RPG Audio and Impact Sounds, public domain)
// and music carried over from Deck Dungeon. Nothing plays until the player has clicked something,
// because browsers do not allow it sooner.

const NAMES = ["swing", "hit", "bash", "smite", "hurt", "lock", "open", "roll", "loot", "die", "aegis", "warn", "coins", "door", "bell", "page", "click", "crack"] as const;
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
  gain.gain.value = volume;
  src.connect(gain).connect(ctx.destination);
  src.start();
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
    gain.gain.linearRampToValueAtTime(vol, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, at + len);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(at); osc.stop(at + len + 0.05);
  };
  steps.forEach((s, i) => note(s, t0 + i * gap, 0.35, 0.16, "triangle"));
  const end = t0 + steps.length * gap;
  for (const s of [0, 4, 7, 12]) { note(s + 12, end, 1.4, 0.09, "triangle"); note(s, end, 1.4, 0.05, "square"); }
}

/** Loop a music track ("moonlight" in the lobby; "gameplay", "silent_reach" and "hollow_vale" for the tower's three levels). */
export function playMusic(name: string) {
  if (track === name && music) return;
  track = name;
  if (!ctx) return;
  music?.pause();
  music = new Audio(`/tower/music/${name}.mp3`);
  music.loop = true;
  music.volume = 0.22;
  music.muted = muted;
  music.play().catch(() => {});
}

/** Is the sound off? */
export const isMuted = () => muted;

/** Turn all sound off or back on. Remembered for next time. */
export function toggleMute(): boolean {
  muted = !muted;
  if (music) music.muted = muted;
  try { localStorage.setItem("tower:mute", muted ? "1" : "0"); } catch { /* private mode */ }
  return muted;
}
