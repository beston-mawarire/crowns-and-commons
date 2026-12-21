// Tower Raid, browser side: sound effects (Kenney's RPG Audio and Impact Sounds, public domain)
// and music carried over from Deck Dungeon. Nothing plays until the player has clicked something,
// because browsers do not allow it sooner.

const NAMES = ["swing", "hit", "bash", "smite", "hurt", "lock", "open", "roll", "loot", "die", "aegis", "warn"] as const;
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

/** Loop a music track ("moonlight" in the lobby, "gameplay" in a run). */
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
