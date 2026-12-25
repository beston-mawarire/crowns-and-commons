// Tower Raid, browser side: the front door, the lobby, and the game screen.
// Keyboard and mouse only. The server decides what happens; this file moves your own
// character at once, shows everyone else a tenth of a second in the past, and draws.

import { ARENA, inArena, blocked, doorsInto, makeFloor, MAP_H, MAP_W, moveCircle, roomAt, touches, type Floor } from "../../src/tower/floor";
import { HELM, ROYAL, sellGold, REFORGES, type ReforgeId, type Forges, ARTS, artOf, type ArtId, ELITE_TRAITS, styleOf, lookOf, LEGENDS, scrapGold, tagLine, POWER, CARRY, BLESSINGS, LEVEL_MAX, REELS, slotPrice, UP_STEP, UPS, type BlessId, type Offer, type UpId, CHEST_COLOUR, DARK_SIGHT, HOLD_ZONE, MOD_NAME, ringRadius, spikePlates, itemLines, RARITY, REWARD_NAME, SIGIL_MAX, SIGILS, statLine, type Item, type Pending, type RewardKind, type RoomMod, type Slot, type Stats } from "../../src/tower/loot";
import { COLLECTOR, GIANT, TASK, CHARMS, CHARM, SUMMONER, AID, OPEN, HAP, MERCHANT, MYSTIC, mysticPrice, leapOf, FORKS, RANK, RANK_UTILITY, howOf, manaCost, drainOf, rerollPrice, type Ranks, type Forked, SERVICES, servicePrice, type ServiceId, LEAP, ENEMY_TYPES, BAG_SLOTS, HIDDEN, ABILITY, CLASSES, CLASS_IDS, ERUPTION, FLAME, FOCUS, LEVEL_NAMES, POTION, ROLL, SHOP, SHRINE, SLOTS, type AbilityId, type ClassId } from "../../src/tower/sim";
import { openAsFloor, isBossFloor } from "../../src/tower/maps";
import { ESCORTS, noQuestRun, QUEST, questSay, questWho, type QuestRun, type QuestView } from "../../src/tower/quests";
import { ppProp, vfxSheet, VFX, islandTrees, glowSprite, spriteTint, weaponStyle, weaponTurned, spriteHtml, atlasReady, frame, frameOne, paintFloor, sprite, spriteTurned, T, VOID, rockSprite } from "./draw";
import { punch, strike, footstep, foe, setVolume, volumeOf, holdSound, synth, fanfare, isMuted, playMusic, sfx, toggleMute, unlockSound, windUp, windFull, levelUp } from "./sound";

const $ = <E extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as E;
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: play on without it */ } },
};

/** Everyone but you is drawn this many milliseconds in the past, so movement is smooth. */
const INTERP_MS = 100;
/** Position reports to the server each second. */
const INPUT_HZ = 15;
/** Seat colours: banner red, royal blue, leaf green, gold. */
const COLOURS = ["#d94b3d", "#3a6fd8", "#4faa55", "#f2b33d"];

/** How each class looks: its sprite, the corner of that sprite in the tile sheet, and its weapon. */
const CLASS_ART: Record<ClassId, { sprite: string; x: number; y: number; weapon: string; weaponScale: number }> = {
  crusader: { sprite: "knight_m", x: 128, y: 100, weapon: "weapon_knight_sword", weaponScale: 0.75 },
  monk: { sprite: "dwarf_m", x: 128, y: 292, weapon: "weapon_spear", weaponScale: 0.8 },
  ranger: { sprite: "elf_m", x: 128, y: 36, weapon: "weapon_bow", weaponScale: 0.7 },
  wizard: { sprite: "wizzard_m", x: 128, y: 164, weapon: "weapon_red_magic_staff", weaponScale: 0.75 },
};
/** How each enemy looks, in the order of ENEMY_TYPES: sprite, body radius in tiles, zoom, and whether it has separate idle and run frames. */
const ENEMY_ART: { sprite: string; r: number; zoom: number; two: boolean; tint?: string }[] = [
  { sprite: "goblin", r: 0.4, zoom: 1, two: true },
  { sprite: "masked_orc", r: 0.45, zoom: 1, two: true },
  { sprite: "orc_shaman", r: 0.4, zoom: 1, two: true },
  { sprite: "swampy", r: 0.42, zoom: 1, two: false },
  { sprite: "tiny_slug", r: 0.3, zoom: 1, two: false },
  { sprite: "ogre", r: 1.0, zoom: 1.3, two: true },
  { sprite: "orc_warrior", r: 0.8, zoom: 2.1, two: true },
  { sprite: "orc_shaman", r: 0.8, zoom: 2.3, two: true },
  { sprite: "imp", r: 0.35, zoom: 1, two: true },
  // A rift is drawn by hand (see drawRift); this entry only gives its size.
  { sprite: "imp", r: 0.8, zoom: 1.2, two: true },
  // Level 2, the Restless Crypt: skeleton, hollow, necromancer, frost zombie, tiny zombie, and its two bosses.
  { sprite: "skelet", r: 0.4, zoom: 1, two: true },
  { sprite: "pumpkin_dude", r: 0.45, zoom: 1.1, two: true },
  { sprite: "necromancer", r: 0.4, zoom: 1, two: false },
  { sprite: "ice_zombie", r: 0.42, zoom: 1.15, two: false },
  { sprite: "tiny_zombie", r: 0.3, zoom: 1, two: true },
  { sprite: "big_zombie", r: 1.0, zoom: 1.3, two: true },
  { sprite: "necromancer", r: 0.8, zoom: 2.3, two: false },
  // Level 3, the Ember Crown: wogol, chort, cultist, magma blob, emberling, and its two bosses.
  { sprite: "wogol", r: 0.4, zoom: 1, two: true },
  { sprite: "chort", r: 0.45, zoom: 1.15, two: true },
  { sprite: "doc", r: 0.4, zoom: 1, two: true },
  { sprite: "muddy", r: 0.42, zoom: 1.15, two: false },
  { sprite: "imp", r: 0.3, zoom: 0.8, two: true },
  { sprite: "big_demon", r: 1.0, zoom: 1.3, two: true },
  { sprite: "chort", r: 0.8, zoom: 2.3, two: true },
  // Barrels are drawn by drawBarrel; these two lines only keep the list in step with the server's.
  { sprite: "", r: 0.45, zoom: 1, two: false },
  { sprite: "", r: 0.45, zoom: 1, two: false },
  // The ones that jump and shoot, each washed in a colour of its own: leaper (violet), archer (teal), seer (pink),
  // lancer (ice blue), burster (yellow), and the Stalker boss (steel blue).
  { sprite: "wogol", r: 0.4, zoom: 1.05, two: true, tint: "#a45cff" },
  { sprite: "skelet", r: 0.4, zoom: 1, two: true, tint: "#27c4b0" },
  { sprite: "orc_shaman", r: 0.4, zoom: 1.05, two: true, tint: "#ff6fb5" },
  { sprite: "necromancer", r: 0.4, zoom: 1.1, two: false, tint: "#6fd0ff" },
  { sprite: "swampy", r: 0.42, zoom: 1.05, two: false, tint: "#ffd23a" },
  { sprite: "masked_orc", r: 0.85, zoom: 2.2, two: true, tint: "#5d8fd6" },
  // The spitter (lime): spits slow globs with no warning line.
  { sprite: "muddy", r: 0.42, zoom: 1.05, two: false, tint: "#8fe84a" },
  // The Haunt: drawn as a great black shape.
  { sprite: "big_demon", r: 0.9, zoom: 1.5, two: true },
  // The Voidnapper: tall, thin and violet-black, trailing dark.
  { sprite: "necromancer", r: 0.8, zoom: 1.9, two: false, tint: "#1a0b33" },
  // The bomber: small, red-hot and quick. It runs at you and blows itself up.
  { sprite: "goblin", r: 0.4, zoom: 1.0, two: true, tint: "#ff3a1a" },
  // The Giant of the colosseum: an ogre twice the size of the Ogre King, the colour of old bronze.
  { sprite: "ogre", r: 1.2, zoom: 2.1, two: true, tint: "#c98a3a" },
  // A player's stand-in in a Test of Skill is never sent to a browser; this line only keeps the list in step with the server's.
  { sprite: "", r: 0.4, zoom: 1, two: false },
];
const NAPPER_TYPE = ENEMY_TYPES.indexOf("napper");
const BOMBER_TYPE = ENEMY_TYPES.indexOf("bomber");
/** The Task Master's test as the server last told it: whether he has set one on this floor, which kind runs, its state, the wave on the sand, waves beaten, and who is out. */
let taskNow: { done: number; kind: string; s: number; wave: number; cleared: number; out: string[] } = { done: 0, kind: "", s: -1, wave: 0, cleared: 0, out: [] };
function nearTasker() {
  const at = taskNow.done ? null : S.floor?.open?.tasker;
  return !!at && !inArena(S.x) && Math.hypot(S.x - at.x, S.y - at.y) < TASK.reach && myRow()?.[6] === 0;
}
/** The question after the first boss, as the server last told it: whether it is being asked, who has said yes, and how many must. */
let riteNow: { on: number; yes: string[]; n: number } = { on: 0, yes: [], n: 0 };
let riteHtml = "";
/** Show or hide the question, with what has been answered so far. */
function renderRite() {
  const el = $("#rite");
  el.hidden = !riteNow.on;
  if (!riteNow.on) { riteHtml = ""; return; }
  const said = riteNow.yes.includes(S.me);
  const html = `<h2>Transmigrate?</h2><p class="note">Your scrolls stir. Burn them, and the next level of the tower will be somewhere else: islands under an open sky.</p>` +
    (said ? `<p class="said">You said yes. Waiting for the others: ${riteNow.yes.length} of ${riteNow.n}.</p>` : `<p class="note">Everyone must agree. ${riteNow.yes.length} of ${riteNow.n} have said yes.</p>`) +
    `<div class="row">${said ? "" : `<button class="btn" data-v="1">Transmigrate</button>`}<button class="btn" data-v="0">${said ? "Change my mind: stay" : "Stay the course"}</button></div>`;
  if (html === riteHtml) return;
  el.innerHTML = riteHtml = html;
  for (const b of el.querySelectorAll<HTMLElement>("button")) b.onclick = () => { send({ t: "rite", yes: b.dataset.v === "1" }); sfx("page", 0.7); };
}
function nearCollector() {
  const at = S.floor?.open?.collector;
  return !!at && Math.hypot(S.x - at.x, S.y - at.y) < COLLECTOR.reach && myRow()?.[6] === 0;
}
/**
 * Play one of the pack's animated effects at a place in the world. `size`: how many tiles wide. `ms`: how long it runs
 * (its frames are spread over that; `loops` runs through them more than once). `turn`: an angle to turn it by.
 * `lift`: tiles above the ground. Its strip is fetched on first use, so the very first time it may show a moment late.
 */
function vfx(name: string, x: number, y: number, size: number, ms: number, o: { turn?: number; lift?: number; loops?: number; delay?: number; soft?: boolean } = {}) {
  if (!VFX[name]) return;
  vfxSheet(name);
  S.fx.push({ kind: "vfx", text: name, x, y: y - (o.lift ?? 0), t0: performance.now() + (o.delay ?? 0), life: ms, r: size, a: o.turn ?? 0, n: o.loops ?? 1, half: o.soft ? 1 : 0 });
}
/** The slot machine you stand at, if any: the floor's ordinary one or its royal one. */
function slotsHere(): { x: number; y: number; royal: boolean } | null {
  const f = S.floor;
  if (!f || myRow()?.[6] !== 0) return null;
  return [f.slots ? { x: f.slots.x, y: f.slots.y, royal: !!f.slots.royal } : null, f.open?.royal ? { x: f.open.royal.x, y: f.open.royal.y, royal: true } : null].find((o) => !!o && Math.hypot(S.x - o.x, S.y - o.y) < SLOTS.reach) ?? null;
}
/** The Giant's Shrine as the server last told it: 0 waiting, 1 the fight is on, 2 won; whether it is paid for; hearts on the sand as [id, x, y]. */
let giantNow: { s: number; paid: number; hearts: number[][] } = { s: 0, paid: 0, hearts: [] };
/** Standing at the Giant's Shrine on the floor. */
function nearGiantShrine() {
  const at = S.floor?.open?.giant;
  return !!at && !inArena(S.x) && (giantNow.s !== 2 || giantNow.hearts.length > 0) && Math.hypot(S.x - at.x, S.y - at.y) < GIANT.reach && myRow()?.[6] === 0;
}
/** Standing at the portal in the colosseum, once the Giant is dead. */
function nearGiantPortal() { return giantNow.s === 2 && taskNow.s < 0 && inArena(S.x) && Math.hypot(S.x - ARENA.x, S.y - ARENA.y) < GIANT.portal && myRow()?.[6] === 0; }
/** Mana the Spell Charm takes off an ability's cost for you. */
const charmLess = (k: AbilityId) => (S.you?.charm !== undefined && k === "eruption" ? CHARM.eruptionMana : 0);
/** Whether the Summoner still waits on this floor. Warriors of light, as the last snapshot had them. Rings of light that go about with a player. */
let summonerHere = false;
let spiritsNow: number[][] = [];
const auras = new Map<string, { id: string; r: number; until: number; c: string; fire?: boolean; all?: boolean }>();
function nearSummoner() {
  const at = summonerHere ? S.floor?.open?.conjurer : null;
  return !!at && Math.hypot(S.x - at.x, S.y - at.y) < SUMMONER.reach && myRow()?.[6] === 0;
}
/** What each way of wearing the charm adds to the look of the ultimate: a colour, and which shapes of light. */
const FLARE: Record<string, [string, ...string[]]> = {
  radiance: ["255, 240, 190", "rays", "ring"], gravity: ["170, 130, 255", "spiral", "ring"], smiting: ["255, 226, 120", "pillar", "rays"], warriors: ["235, 240, 255", "wings", "pillar"], bastion: ["150, 205, 255", "ring", "ring2"],
  trident: ["255, 150, 60", "rays"], snap: ["255, 255, 255", "ring"], impact: ["230, 200, 140", "cracks"], dance: ["143, 224, 122", "spiral", "ring"], viper: ["120, 220, 90", "ring", "spiral"],
  provision: ["255, 120, 130", "plus"], pilgrim: ["150, 240, 170", "ring", "plus"], titan: ["255, 214, 90", "wings", "pillar"], wrath: ["255, 150, 60", "cracks", "ring"], orbs: ["150, 240, 170", "rays"],
  twin: ["255, 170, 60", "ring", "ring2"], rings: ["255, 90, 50", "rays", "ring"], storm: ["190, 170, 255", "rays", "ring"], vast: ["255, 190, 90", "ring", "ring2", "rays"], spirit: ["255, 140, 46", "pillar", "wings"],
};
function charmFlare(x: number, y: number, pick: string) {
  const look = FLARE[pick]; if (!look) return;
  const [c, ...shapes] = look, t = performance.now(), hex = `rgb(${c})`;
  for (const sh of shapes) {
    if (sh === "rays") for (let i = 0; i < 12; i++) S.fx.push({ kind: "streak", x, y: y - 0.5, t0: t + i * 8, life: 420, a: (i * Math.PI) / 6 + 0.15, r: 5, n: 0.2, colour: c });
    else if (sh === "ring") S.fx.push({ kind: "ring", x, y, t0: t, life: 600, r: 5, colour: hex });
    else if (sh === "ring2") S.fx.push({ kind: "ring", x, y, t0: t + 180, life: 700, r: 7.5, colour: hex });
    else if (sh === "spiral") S.fx.push({ kind: "spiral", x, y, t0: t, life: 1000, r: 2.6, n: 16, colour: c });
    else if (sh === "plus") S.fx.push({ kind: "spiral", x, y, t0: t, life: 1100, r: 2.2, n: 10, colour: c, text: "+" });
    else if (sh === "pillar") S.fx.push({ kind: "pillar", x, y, t0: t, life: 800, r: 1.1, colour: c });
    else if (sh === "wings") S.fx.push({ kind: "wings", x, y, t0: t, life: 1300, r: 2.4, colour: c });
    else if (sh === "cracks") S.fx.push({ kind: "cracks", x, y, t0: t, life: 1400, r: 3.6, colour: c });
  }
  S.fx.push({ kind: "glow", x, y, t0: t, life: 700, r: 5, colour: hex, n: 1 });
  emit(SPARK, x, y, 22, hex, { ring: 0.8, speed: 5, up: 4, z: 0.4, life: 0.8 });
}
/** A fireball's flight: a line of fire from the hand to where it bursts. */
function fireballFx(x: number, y: number, ang: number, len: number, mine: boolean) {
  const c = Math.cos(ang), s2 = Math.sin(ang), now = performance.now();
  vfx("fire", x + c * len, y + s2 * len, 4.2, 520, { lift: 0.4 });
  for (let d = 0.6; d < len; d += 0.45) emit(EMBER, x + c * d, y + s2 * d, 2, d % 0.9 < 0.45 ? "#ffc04a" : "#ff7a2e", { speed: 1.2, up: 1.5, life: 0.45, z: 0.5 });
  S.fx.push({ kind: "glow", x: x + c * len, y: y + s2 * len, t0: now, life: 380, r: 3.4, colour: "#ff8a2e", n: 1 });
  emit(SPARK, x + c * len, y + s2 * len, 16, "#ffe9a8", { speed: 8, z: 0.3 });
  synth("boom", 0.4); jolt(mine ? 4 : 2);
}
/** The floor's guardian, while it is still about: where it waits, and how many seconds into the floor it leaves. */
let warden: { x: number; y: number; secs: number } | null = null;
/** Held by the Voidnapper until this time on this screen's clock (0: not held). */
let grabbedUntil = 0;
/** Colours of the helping abilities, and who each Monk's Lifeline is tied to. */
/** For each player, when the Guardian's Blessing, Haste Tonic and Attunement on them end (this screen's clock), so each can be drawn on them. */
const aidOn = new Map<string, number[]>();
const AID_COLOUR = { guard: "#f2d27a", tonic: "#7fe0a0", lifeline: "#ff9db8", attune: "#7fb8ff" };
const lifelines = new Map<string, string>();
const boltsHeard = new Set<number>();
let lastStep = 0, stepFoot = 0;
/** Jumps under way: where the jumper took off, where it will land, and when it leaves the ground and lands (browser time). */
const jumps = new Map<number, { x0: number; y0: number; x1: number; y1: number; up: number; land: number }>();
/** Colours of what enemies shoot: bolt, orb, shard. */
const BOLT_COLOUR = ["#ffb04a", "#c58bff", "#ffe14a", "#8fe84a"];
/** The place of a rift in the list of enemy kinds. */
const RIFT_TYPE = 9;
/** Powder and frost barrels, by their places in the server's list of enemy kinds. */
const BARREL_TYPE = 24, FROST_BARREL_TYPE = 25;
/** Colours of damage numbers: plain, critical, poison, bleed, burn, cold, lightning. */
const TINTS = ["#ffffff", "#ffe066", "#8fe07a", "#ff9aa8", "#ffb04a", "#a9e4ff", "#d9c2ff", "#ffffff"];
/** Speed and reach of the shots this browser draws ahead of the server's word. */
const SHOT: Record<string, { speed: number; range: number }> = { shot: { speed: 20, range: 10 }, venom: { speed: 20, range: 10 }, icicle: { speed: 16, range: 11 }, focus: { speed: FOCUS.speed, range: FOCUS.range } };
/** A picture for each ability, drawn in a 24 x 24 box. */
const ICON: Record<AbilityId, string> = {
  swing: "M19 3l2 2-10 10-3 1 1-3z M7 13l4 4-2 2-1-1-3 3-2-2 3-3-1-1z",
  bash: "M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z M12 6v12 M7 11h10",
  aegis: "M3 19a9 9 0 0118 0z M12 3v4 M5 6l2 3 M19 6l-2 3",
  smite: "M13 2L5 13h5l-2 9 9-12h-5z",
  avatar: "M3 18l-1-10 5 4 5-8 5 8 5-4-1 10z M3 21h18",
  staff: "M5 21L19 3 M8 14l3 3 M14 6l3 3",
  sanctuary: "M12 3a9 9 0 100 18 9 9 0 000-18z M12 8v8 M8 12h8",
  mend: "M12 21C5 15 3 12 3 8.5 3 6 5 4 7.5 4 9.5 4 11 5 12 6.5 13 5 14.5 4 16.5 4 19 4 21 6 21 8.5 21 12 19 15 12 21z",
  palm: "M7 21v-8L5 9l2-1 2 3V4h2v6h1V3h2v7h1V5h2v9c0 4-2 7-6 7z",
  resurrect: "M12 3a4 4 0 014 4c0 2-2 3-3 3h5v3h-5v9h-2v-9H6v-3h5c-1 0-3-1-3-3a4 4 0 014-4z",
  shot: "M4 20L18 6 M13 5h6v6 M4 20l1-5 M4 20l5-1",
  venom: "M12 3c4 5 6 8 6 11a6 6 0 01-12 0c0-3 2-6 6-11z",
  backflip: "M20 12a8 8 0 11-12-6.9 M8 10V5H3",
  traps: "M2 20l4-10 3 10 3-12 3 12 3-10 4 10z",
  focus: "M12 3a9 9 0 100 18 9 9 0 000-18z M12 9a3 3 0 100 6 3 3 0 000-6z M12 1v5 M12 18v5 M1 12h5 M18 12h5",
  icicle: "M12 2l5 8-5 12-5-12z M7 10h10",
  flame: "M12 2c1 4 6 6 6 12a6 6 0 01-12 0c0-3 2-4 3-7 1 2 2 2 3 2-1-3 0-5 0-7z",
  zap: "M3 12l4-5 4 8 4-8 3 5h3",
  blink: "M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z",
  eruption: "M3 21l6-10h6l6 10z M12 2v5 M7 4l2 4 M17 4l-2 4",
  guard: "M12 9l4 1.4v3.2c0 2.6-1.7 4.6-4 5.6-2.3-1-4-3-4-5.6v-3.2z M7.6 11.2C5.4 9 3.2 8.6 1.2 9.4c1.1.8 1.5 1.8 1.4 3 1.2-.3 2.2.1 2.8 1.2.6-.7 1.4-1 2.4-.8z M16.4 11.2c2.2-2.2 4.4-2.6 6.4-1.8-1.1.8-1.5 1.8-1.4 3-1.2-.3-2.2.1-2.8 1.2-.6-.7-1.4-1-2.4-.8z M8.6 4.6a3.4 1.4 0 106.8 0 3.4 1.4 0 10-6.8 0",
  tonic: "M9 2h6 M10 2v5l-4 9a4 4 0 004 6h4a4 4 0 004-6l-4-9V2 M7.5 14h9",
  lifeline: "M12 21C6 16 3 12.5 3 9a4.5 4.5 0 019-1 4.5 4.5 0 019 1c0 3.5-3 7-9 12z M8 11h2l1.5-3 2 6 1.5-3h2",
  attune: "M12 2c4 5 6 8 6 11a6 6 0 01-12 0c0-3 2-6 6-11z M12 10v6 M9.5 13.5l2.5 2.5 2.5-2.5",
};
const KEYS = ["LMB", "RMB", "Q", "E", "R", "C"];

interface Seat { id: string; name: string; cls: ClassId; here: boolean }
type PRow = [string, number, number, number, number, number, number, number, number, number, number, number];
type ERow = [number, number, number, number, number, number, number, number, number?];
interface Snap { ms: number; p: Map<string, PRow>; e: Map<number, ERow>; ev: any[]; el: number; done: boolean }
interface Tg { id: number; s: string; x: number; y: number; a: number; r: number; l: number; w: number; h: number; ms0: number; dur: number; f?: string; c?: number; b?: number }
interface Zone { kd: string; x: number; y: number; r: number; ms0: number; dur: number; pulse?: number; f?: string; /** 1: blood left by a Rupture. 2: embers left by a Cinderpop. */ v?: number }
interface ShotAt { s: Shot; x: number; y: number }
interface Shot { id: number; mine: boolean; kd: string; x: number; y: number; vx: number; vy: number; ms0: number; range: number; tint?: string; /** How many times the usual size (a bigger icicle, an orb). */ sz?: number }
/** The colour a player's Legendary weapon gives their shots and slashes ("" without one). It is the weapon's own glow. */
const legendTint = (id: string): string => { const st = weaponStyle((S.looks.get(id) ?? "").split("~")[0] ?? ""); return st.rarity >= 3 ? st.glow : ""; };
interface Fx { kind: "vfx" | "storm" | "skybolt" | "firering" | "sing" | "wings" | "cracks" | "halo" | "spiral" | "toss" | "bash" | "slash" | "num" | "puff" | "ring" | "bolt" | "cone" | "pillar" | "streak" | "sparks" | "arc" | "glow"; pts?: number[][]; x: number; y: number; t0: number; life: number; a?: number; half?: number; r?: number; text?: string; colour?: string; big?: boolean; n?: number }
interface Drawn { id: string; x: number; y: number; aim: number; row: PRow; mine: boolean }

const S = {
  /** An open floor's goal (its kind and the state of its three places), and whether the way out has been found. */
  goal: { kind: "", st: [] as number[] },
  liftFound: false,
  /** Choosing a level-up (opened with L) and not a chest's reward. */
  pickLevel: false,
  /** What the floor is worth (see World.tier): prices go by it. Whether this floor's vault champion is dead. */
  tier: 1,
  vaultDone: false,
  /** Enemy shots, as the last snapshot gave them, and when it came. A dark floor shows only what is close. */
  bolts: [] as number[][],
  boltsAt: 0,
  dark: false,
  devUsed: false,
  /** This floor's event: its kind, 0 waiting / 1 under way / 2 done, the challenge's wave, the seconds a circle has been held. */
  event: { kind: "", st: 0, wave: 0, held: 0, hp: 0, lost: 0 },
  code: "",
  ws: null as WebSocket | null,
  me: "",
  seats: [] as Seat[],
  phase: "lobby" as "lobby" | "run" | "over",
  result: null as any,
  version: "",
  retry: 0,
  // Clock: server time is Date.now() + offset. rtt is the round trip in milliseconds.
  offset: 0,
  rtt: 80,
  bestRtt: Infinity,
  // The floor
  floor: null as Floor | null,
  map: null as HTMLCanvasElement | null,
  floorNo: 1,
  lastFloor: 5,
  ms0: 0,
  rooms: [] as number[],
  /** Rooms whose doors are shut: fights, and a reward room behind a living boss. */
  locked: new Set<number>(),
  seen: new Set<number>(),
  doorTiles: new Map<number, [number, number][]>(),
  // The fight
  snaps: [] as Snap[],
  tgs: new Map<number, Tg>(),
  zones: new Map<number, Zone>(),
  traps: new Map<number, { x: number; y: number }>(),
  shots: [] as Shot[],
  fx: [] as Fx[],
  boss: null as null | { id: number; name: string },
  swings: new Map<string, number>(),
  /** What each room pays, your gear and Lesser Blessings, and rewards waiting for you to choose. */
  rewards: [] as (RewardKind | "")[],
  mods: [] as (RoomMod | "")[],
  /** This floor's locked secret chest, whether the boss is a herald, and gear friends have put down. */
  secret: null as null | { x: number; y: number; room: number },
  herald: false,
  drops: new Map<number, { x: number; y: number; item: Item }>(),
  /** What this floor's shrine offers, the blessings on me, and my level-up upgrades. */
  offers: [] as Offer[],
  bless: [] as { id: BlessId; left: number }[],
  ups: { area: 0, cd: 0, dur: 0 } as Record<UpId, number>,
  /** The party's shared level and experience. */
  xp: { xp: 0, need: 40, lv: 1, max: 0 },
  /** When each level's name was last shown, so a reconnect does not show it again. */
  levelShown: new Map<number, number>(),
  /** The run whose story has been shown, so it shows once. */
  loreFor: 0,
  /** This floor's quest, what the party carries for quests, whether the giver's window is open, and the character being escorted. */
  logHtml: "", ailHtml: "", reviveCost: 0,
  quest: null as QuestView | null, questRun: noQuestRun() as QuestRun, talking: false,
  escort: null as null | { x: number; y: number; hp: number; sit: boolean; sx: number; sy: number },
  /** The tower level (1 to 3), this floor's par in seconds and the server time it began, and the run's seed. */
  lvl: 1, par: 0, fl0: 0, seed: 0, parTold: -1,
  /** The reward whose cards have already been dealt in, so they do not deal again after each choice. */
  dealt: 0,
  /** The backpack: gear kept but not worn. */
  pack: [] as Item[],
  /** When each enemy was last hit, for the white flash. */
  hitAt: new Map<number, number>(),
  /** The beam of light where you found a Legendary. */
  beam: null as null | { x: number; y: number; t0: number; my: boolean },
  /** Coins circling a player after a kill (Orbiting Hoard): until when. */
  orbits: new Map<string, number>(),
  /** Players whose Flame Thrower is a long narrow jet (Dragon's Breath). */
  jets: new Set<string>(),
  /** How much wider than normal each player's abilities are. */
  areas: new Map<string, number>(),
  /** The slot machine's last spin: where the reels stop, when it began, and what to say when they do. */
  slot: null as null | { reels: number[]; t0: number; text?: string; win?: string; said?: boolean },
  /** The fight under way in a room with a modifier: its clock, circle or crystal. */
  fight: null as null | { room: number; m: RoomMod; ms0: number; secs: number; hold: number; ward: number },
  chests: new Map<number, { x: number; y: number; kd: RewardKind }>(),
  opened: new Set<number>(),
  looks: new Map<string, string>(),
  stock: [] as { item: Item; price: number; sold: boolean }[],
  /** What the travelling merchant has for me. */
  wares: [] as { item: Item; price: number; paid: number; sold: boolean }[],
  gear: {} as Partial<Record<Slot, Item>>,
  sigils: [] as string[],
  /** Reforges taken at the forge, and how many times each. */
  forges: {} as Forges,
  /** My ability ranks, the fork chosen for each ability, and skill points left to spend. */
  ranks: {} as Ranks,
  forks: {} as Forked,
  pts: 0,
  /** Pools I have drunk from on this run, as "floor:pool". */
  wells: [] as string[],
  /** Veins already mined on this floor, and the one being mined now (its number, the seconds left, who by). */
  veinsDone: [] as number[],
  mining: null as null | { i: number; left: number; by: string },
  st: null as Stats | null,
  pending: [] as Pending[],
  picking: false,
  bag: false,
  clearedAt: new Map<number, number>(),
  you: null as null | { void?: [number, number]; charm?: string; spirit?: number; mm: number; spd: number; bcd: number; pn: number; e: number; mana: number; pot: number; mpot: number; feather: number; gold: number; chest: number; bchest: number; solo: number; sharp: number; curse?: number; hid?: number; arm?: number; cut?: number; ails?: number[]; shr?: number; keys?: number; orbs?: number; hkeys?: number; sec?: number; sh?: number; chi?: number; ch?: number[]; cd: number[]; roll: number; at: number },
  // Your own character, moved here first and reported to the server
  cls: "crusader" as ClassId,
  x: 0, y: 0, aim: 0, epoch: 0, moving: false,
  rollUntil: 0, lastRoll: 0,
  /** A quick move the browser makes by itself: a roll, the Monk's palm, the Ranger's flip. */
  dash: { dx: 0, dy: 0, v: 0, until: 0 },
  lastBasic: 0, swingAt: 0, lastCast: {} as Record<string, number>,
  /** Slots (0 to 4) whose key or button is down. */
  held: new Set<number>(),
  chan: null as AbilityId | null,
  charge: null as null | { k: AbilityId; t0: number },
  hurtAt: 0,
  /** A brief wash of colour over the whole screen, for ultimates. */
  flash: { t0: 0, colour: "#ffffff" },
  keys: new Set<string>(),
  mouse: { x: 0, y: 0 },
  bigMap: false,
  /** The Esc menu is open. The fight does not stop for it. */
  menu: false,
  shop: false,
};

const serverNow = () => Date.now() + S.offset;
const seatIndex = (id: string) => Math.max(0, S.seats.findIndex((s) => s.id === id));
const classOf = (id: string): ClassId => S.seats.find((s) => s.id === id)?.cls ?? "crusader";
const myRow = () => S.snaps.at(-1)?.p.get(S.me);
const kit = () => CLASSES[S.cls].kit;
const fighting = () => S.rooms.some((s) => s === 1);

/** A boss's mechanics: the word across the screen and what to do about it. */
const MECHS = {
  storm: ["Storm of Fire!", "Ten seconds of shots from every side. Keep moving through the gaps."],
  cross: ["Crossfire!", "Stand between the lines, then move: the gaps are hit next."],
  nova: ["Cataclysm!", "Get far away from the boss, or roll as it lands."],
  stack: ["Shared Doom!", "Bundle up in the blue circle. Its damage is shared by everyone inside."],
  roar: ["Stunning Roar!", "Get out of the ring around the boss, or be stunned."],
  chains: ["Grasping Chains!", "Step out of the circle under you, or be rooted to the spot."],
  hex: ["Silencing Hex!", "Get out of the cone, or only your basic attack will work for a while."],
  spread: ["Chain Spark!", "Spread out. A purple circle only hurts when two of you are in it."],
};
/** The colour of a boss's attack warnings on each level, and how much heavier to lay it on so a dark colour still shows on the floor. */
const BOSS_TONE: [string, number][] = [["255, 90, 60", 1], ["255, 92, 178", 1.15], ["92, 28, 150", 1.6]];
/** The music for each of the tower's three levels. */
const LEVEL_MUSIC = ["gameplay", "silent_reach", "hollow_vale"];
/** Seconds as m:ss. */
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;
/** A seed typed in the lobby: a number is used as it is, words are turned into one, and nothing means a random tower. */
function seedOf(text: string): number {
  const t = text.trim();
  if (!t) return 0;
  if (/^\d{1,10}$/.test(t) && +t > 0 && +t <= 0xffffffff) return +t;
  let h = 2166136261;
  for (const ch of t.toLowerCase()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h || 1;
}

// ---------- screens ----------

/**
 * The music for where you are and what is going on, most pressing first: the Mad Sorcerer's fight, a boss fight
 * (the Giant's too), the Tower Guardian's fight, a level's boss floor before and after its fight, the level's own music.
 * Out of the game: the dirge after the party falls, otherwise the lobby's music.
 */
function musicFor(): string {
  if ($("#game").hidden) return S.phase === "over" && S.result?.how === "dead" ? "died" : "moonlight";
  const lvl = Math.min(3, Math.max(1, S.lvl));
  let sorcerer = false, guardian = false;
  for (const row of S.snaps.at(-1)?.e.values() ?? []) {
    const role = row[8] ?? 0;
    if (role & 64) sorcerer = true;
    // The guardian's music starts when it is hurt or close, not when it is only somewhere in sight.
    if (role & 16 && (row[4] < 1 || Math.hypot(row[2] - S.x, row[3] - S.y) < 11)) guardian = true;
  }
  if (sorcerer) return "sorcerer";
  // The islands have music of their own: one piece for each of their floors, and one for a boss fight there.
  const isle = S.floor?.open?.theme === "island";
  if (S.boss) return isle ? "island_boss" : `boss_${lvl}`;
  if (guardian) return "guardian";
  if (isle) return `island_${((S.floorNo - 1) % 3) + 1}`;
  if (S.floor && isBossFloor(S.floorNo)) return `bossfloor_${lvl}`;
  return LEVEL_MUSIC[lvl - 1] ?? "gameplay";
}
(window as any).towerMusic = musicFor;
let musicCheck = 0;
/** Keep the music in step with the game: looked at twice a second, and changed only when it should be something else. */
function syncMusic(now: number) { if (now < musicCheck) return; musicCheck = now + 500; playMusic(musicFor()); }
function show(which: "front" | "lobby" | "game") {
  for (const id of ["front", "lobby", "game"]) $("#" + id).hidden = id !== which;
  playMusic(musicFor());
}

function toast(text: string) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout((toast as any).timer);
  (toast as any).timer = setTimeout(() => (el.hidden = true), 2600);
}

const fmtTime = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const hero = (cls: ClassId, extra = "") => `<span class="hero ${extra}" style="--x:${CLASS_ART[cls].x};--y:${CLASS_ART[cls].y}"></span>`;

function renderLobby() {
  const over = S.phase === "over" && S.result;
  const mine = S.seats.find((s) => s.id === S.me);
  if (mine) S.cls = mine.cls;
  $("#roomcode").textContent = S.code;
  $("#seats").innerHTML = [0, 1, 2, 3].map((i) => {
    const s = S.seats[i];
    if (!s) return `<li class="seat empty">${hero("crusader", "ghosted")}<b>Open place</b><small>Send a friend the link</small></li>`;
    return `<li class="seat" style="--c:${COLOURS[i]}">${hero(s.cls, "bob")}<b>${esc(s.name)}${s.id === S.me ? " (you)" : ""}</b><small>${s.here ? CLASSES[s.cls].name : "Away"}</small></li>`;
  }).join("");
  $("#classes").innerHTML = CLASS_IDS.map((c) => {
    const def = CLASSES[c];
    return `<button class="classcard${c === S.cls ? " on" : ""}" data-cls="${c}" aria-pressed="${c === S.cls}">${hero(c)}<b>${def.name}</b><small>${def.role}</small>
      <span class="kitline">${def.kit.slice(1).map((k) => ABILITY[k].name).join(", ")}</span></button>`;
  }).join("");
  for (const b of document.querySelectorAll<HTMLElement>("#classes .classcard")) b.onclick = () => { store.set("tower:class", b.dataset.cls!); send({ t: "class", cls: b.dataset.cls }); };
  $("#keys").innerHTML = keyList();
  $("#start").textContent = over ? "Climb again" : S.seats.length > 1 ? `Start the climb with ${S.seats.length} players` : "Start the climb alone";
  const res = $("#result");
  res.hidden = !over;
  if (over) {
    const r = S.result;
    res.innerHTML = `<h2>${r.how === "won" ? "The tower is yours" : r.how === "left" ? "The climb was called off" : "The party fell"}</h2>
      <p>${r.how === "won" ? `All ${r.floor} floors climbed in <b>${fmtTime(r.ms)}</b>.` : `You reached floor ${r.floor} of ${S.lastFloor} in ${fmtTime(r.ms)}.`}${r.players[0]?.heralds ? ` <b class="crown">Herald slain${r.players[0].heralds > 1 ? ` ×${r.players[0].heralds}` : ""}.</b>` : ""}</p>
      <p class="note">Floors under par: <b>${r.players[0]?.pars ?? 0}</b>. Seed: <b>${r.seed ?? ""}</b>. Type the seed below to climb the same tower again.</p>
      <table><tr><th></th><th>Damage</th><th>Kills</th><th>Healed</th><th>Soaked</th><th>Downs</th><th>Revives</th><th>Gold</th></tr>
      ${r.players.map((p: any) => `<tr><td>${esc(p.name)}, ${CLASSES[p.cls as ClassId]?.name ?? ""}</td><td>${p.dmg}</td><td>${p.kills}</td><td>${p.healed ?? 0}</td><td>${p.taken}</td><td>${p.downs}</td><td>${p.revives}</td><td>${p.gold ?? 0}</td></tr>`).join("")}</table>`;
  }
}

/** The keys for your class, as a list. */
function keyList() {
  const k = kit();
  const rows = [["<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>", "Move"], ["<kbd>Mouse</kbd>", "Aim"],
    ["<kbd>Left click</kbd>", ABILITY[k[0]].name], ["<kbd>Right click</kbd>", ABILITY[k[1]].name], ["<kbd>Q</kbd>", ABILITY[k[2]].name], ["<kbd>E</kbd>", ABILITY[k[3]].name], ["<kbd>R</kbd>", ABILITY[k[4]].name],
    ["<kbd>Space</kbd>", "Dodge roll"], ["<kbd>1</kbd> <kbd>2</kbd>", "Health potion, mana potion"], ["<kbd>F</kbd>", "Open a chest, trade"], ["<kbd>G</kbd>", "Use a chaos orb or a herald key"], ["<kbd>C</kbd>", ABILITY[k[5]].name], ["<kbd>I</kbd>", "Your gear, your skills and your hero"], ["<kbd>M</kbd>", "Open or close the big map"], ["<kbd>T</kbd>", "Teleport to the way out, once found"], ["<kbd>N</kbd>", "Sound on or off"], ["<kbd>Esc</kbd>", "Menu"]];
  return rows.map(([key, what]) => `<li>${key} ${what}</li>`).join("");
}

// ---------- the connection ----------

function connect() {
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/tower/${S.code}`);
  S.ws = ws;
  ws.onopen = () => {
    S.retry = 0;
    $("#lost").hidden = true;
    send({ t: "hello", token: store.get("tower:token:" + S.code), name: store.get("tower:name") || "", cls: store.get("tower:class") || "crusader" });
    S.bestRtt = Infinity;
    for (let i = 0; i < 3; i++) setTimeout(ping, i * 250);
  };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    if (S.ws !== ws) return;
    $("#lost").hidden = false;
    setTimeout(connect, Math.min(5000, 500 * 2 ** S.retry++));
  };
}

const send = (m: unknown) => { if (S.ws?.readyState === 1) S.ws.send(JSON.stringify(m)); };
const ping = () => send({ t: "ping", c: performance.now() });

function onMessage(m: any) {
  if (m.t === "s") return onSnapshot(m);
  if (m.t === "pong") {
    const rtt = performance.now() - m.c;
    // The quickest round trip gives the best reading of the server's clock.
    if (rtt <= S.bestRtt * 1.2) { S.bestRtt = Math.min(S.bestRtt, rtt); S.offset = m.s + rtt / 2 - Date.now(); }
    S.rtt = S.rtt * 0.7 + rtt * 0.3;
    return;
  }
  if (m.t === "welcome") {
    S.me = m.id;
    store.set("tower:token:" + S.code, m.token);
    if (S.version && m.version !== S.version) location.reload();
    S.version = m.version;
  } else if (m.t === "lobby") {
    S.seats = m.players; S.phase = m.phase; S.result = m.result;
    const mine = S.seats.find((s) => s.id === S.me);
    // The server says which class you are. If the ability bar was already built for another one
    // (a rejoin or a reload in the middle of a run), build it again.
    if (mine && mine.cls !== S.cls) { S.cls = mine.cls; if (S.floor) buildBar(); }
    // A run that has just ended, by death or by reaching the top, gets a screen of its own before the lobby.
    if (S.phase === "over" && S.result && !$("#game").hidden && S.result.how !== "left") openOver();
    if (S.phase !== "run") { show("lobby"); renderLobby(); S.floor = null; openMenu(false); openShop(false); openPick(false); openBag(false); S.pending = []; S.gear = {}; S.sigils = []; S.looks.clear(); S.chests.clear(); }
  } else if (m.t === "floor") {
    loadFloor(m);
    // A run that has only just begun opens with the story.
    if (m.no === 1 && Date.now() - m.ms0 < 15000 && S.loreFor !== m.ms0) { S.loreFor = m.ms0; openStory("run"); }
  } else if (m.t === "error") {
    $("#lost").hidden = true;
    alert(m.message);
    location.href = "/tower/";
  }
}

function loadFloor(m: any) {
  // An open floor of the rebuilt tower is made here from the seed, as the room-by-room floors are.
  S.floor = m.open ? openAsFloor(m.seed, m.no, !!m.alt) : makeFloor(m.seed, m.no);
  riteNow = m.rite ? { on: m.rite.on, yes: m.rite.yes ?? [], n: m.rite.n } : { on: 0, yes: [], n: 0 }; renderRite();
  chart = S.floor.open ? newChart(S.floor) : null;
  S.goal = m.goal ?? { kind: "", st: [] }; S.liftFound = !!m.lf; S.tier = m.tier ?? m.no; S.vaultDone = !!m.vd; S.dark = !!m.dark; S.bolts = []; S.veinsDone = m.veins ?? []; S.mining = null;
  summonerHere = !!m.conj; auras.clear();
  if (m.task) taskNow = { done: m.task.done, kind: m.task.kind, s: m.task.s, wave: m.task.wave, cleared: m.task.cleared, out: m.task.out ?? [] }; else taskNow = { done: 0, kind: "", s: -1, wave: 0, cleared: 0, out: [] };
  giantNow = m.giant ? { s: m.giant.s, paid: m.giant.paid, hearts: m.giant.hearts ?? [] } : { s: 0, paid: 0, hearts: [] };
  warden = m.warden ? { x: m.warden[0], y: m.warden[1], secs: m.warden[2] } : null;
  if (m.warden) setTimeout(() => banner("Something old walks this floor", 5), 3200);
  if (S.dark) setTimeout(() => toast("A dark floor. You can only see what is close."), 2500); S.event = { hp: 0, lost: 0, ...(m.event ?? { kind: "", st: 0, wave: 0, held: 0 }) };
  fog = S.floor.open ? newFog() : null;
  S.map = paintFloor(S.floor, [null, "rgba(96, 130, 200, 0.28)", "rgba(230, 80, 40, 0.26)"][Math.min(3, m.lvl ?? 1) - 1]);
  // The first floor of each level says where you are.
  if ((m.no - 1) % 5 === 0 && Date.now() - (S.levelShown.get(m.no) ?? 0) > 60000) { S.levelShown.set(m.no, Date.now()); setTimeout(() => banner(`Level ${m.lvl ?? 1}: ${LEVEL_NAMES[(m.lvl ?? 1) - 1]}`), m.no === 1 ? 300 : 900); }
  S.floorNo = m.no; S.lastFloor = m.last; S.ms0 = m.ms0;
  S.quest = m.quest ?? null; S.questRun = m.run ?? noQuestRun(); S.escort = null; openQuest(false);
  S.reviveCost = m.revive ?? 0;
  S.lvl = m.lvl ?? 1; S.par = m.par ?? 0; S.fl0 = m.fl0 ?? 0; S.seed = m.seed;
  if (!$("#game").hidden) playMusic(musicFor());
  // How the floor below went against its par time.
  if (m.lastPar && m.no > 1 && S.parTold !== m.no) {
    S.parTold = m.no;
    const lp = m.lastPar;
    setTimeout(() => { toast(lp.won ? `Under par: ${clock(lp.secs)} of ${clock(lp.par)}. Everyone gets ${lp.gold} gold.` : `That floor took ${clock(lp.secs)}. Par was ${clock(lp.par)}.`); if (lp.won) sfx("coins", 0.8); }, 1200);
  }
  S.rooms = m.rooms; S.rewards = m.rewards ?? []; S.mods = m.mods ?? []; S.clearedAt.clear();
  S.chests = new Map((m.chests ?? []).map((c: any) => [c.id, c])); S.opened.clear();
  S.looks = new Map(Object.entries(m.looks ?? {}));
  S.fight = m.fights?.[0] ?? null;
  S.offers = m.offers ?? [];
  S.secret = m.secret ?? null;
  S.herald = !!m.herald;
  S.drops = new Map((m.drops ?? []).map((d: any) => [d.id, d]));
  if (m.xp) S.xp = m.xp;
  S.areas = new Map(Object.entries(m.areas ?? {}));
  S.jets = new Set(m.jets ?? []);
  S.slot = null;
  S.locked = new Set(S.rooms.flatMap((s, i) => (s === 1 || s === 3 ? [i] : [])));
  S.seen = new Set(S.rooms.flatMap((s, i) => (s === 1 || s === 2 ? [i] : [])));
  S.snaps = []; S.tgs.clear(); S.zones.clear(); S.traps.clear(); S.shots = []; S.fx = [];
  parts.length = 0; corpses.length = 0; stains.length = 0; recoil.clear();
  for (const t of m.tg) S.tgs.set(t.id, t);
  for (const z of m.zones) S.zones.set(z.id, z);
  for (const t of m.traps) S.traps.set(t.id, t);
  S.boss = m.boss;
  S.doorTiles.clear();
  S.floor.door.forEach((room, i) => {
    if (room < 0) return;
    if (!S.doorTiles.has(room)) S.doorTiles.set(room, []);
    S.doorTiles.get(room)!.push([i % MAP_W, Math.floor(i / MAP_W)]);
  });
  // Where we stand comes from the server in a moment; until then, send nothing.
  S.x = S.floor.spawn.x; S.y = S.floor.spawn.y; S.epoch = 0;
  S.held.clear(); S.chan = null; S.charge = null;
  buildBar();
  openShop(false);
  send({ t: "sync" });
  show("game");
  $("#floorname").textContent = `Floor ${m.no} of ${m.last}`;
  S.devUsed = !!m.dev;
  banner(S.floor.boss ? `Floor ${m.no}: the boss` : `Floor ${m.no}`);
  if (S.floor.open) toast(S.floor.boss ? "Find the boss's hall. Press M for the map." : `${GOAL_TEXT[S.goal.kind]?.[0] ?? "Find the way out"}. Press M for the map.`);
}

function banner(text: string, secs = 2.2) {
  const el = $("#banner");
  el.textContent = text;
  el.style.animationDuration = `${secs}s`;
  el.classList.remove("go");
  void el.offsetWidth;
  el.classList.add("go");
}

function onSnapshot(m: any) {
  const c = m.c;
  // The character being escorted: drawn easing toward where the server last put them.
  if (c.q) S.escort = { x: c.q[0], y: c.q[1], hp: c.q[2], sit: !!c.q[3], sx: S.escort?.sx ?? c.q[0], sy: S.escort?.sy ?? c.q[1] }; else S.escort = null;
  // A shot not seen before has just been let fly: it has a sound of its own.
  for (const bt of (c.b ?? []) as number[][]) if (!boltsHeard.has(bt[0])) { boltsHeard.add(bt[0]); if (boltsHeard.size > 600) boltsHeard.clear(); if (Math.hypot(bt[1] - S.x, bt[2] - S.y) < 14) foe(bt[5] === 1 ? "orb" : "bolt", 0.3); }
  S.bolts = c.b ?? []; S.boltsAt = performance.now(); spiritsNow = c.sp ?? [];
  const snap: Snap = { ms: c.ms, p: new Map(c.p.map((r: PRow) => [r[0], r])), e: new Map(c.e.map((r: ERow) => [r[0], r])), ev: [], el: c.el, done: false };
  for (const ev of c.ev) {
    // Warnings, doors and shots are shown at once. Hits wait until the picture catches up with them.
    if (ev.k === "tg") {
      S.tgs.set(ev.id, ev); if (ev.s !== "portal") sfx("warn", 0.12, 1.6);
      // The sound of the attack itself, when it lands: a swipe for a cone, a rush for a line, a blast for a circle.
      if (ev.s !== "portal" && Math.hypot(ev.x - S.x, ev.y - S.y) < 14) setTimeout(() => { if (S.floor) foe(ev.s === "cone" ? "swipe" : ev.s === "line" ? (ev.w < 0.5 ? "none" : ev.w < 1.2 ? "beam" : "rush") : "blast", 0.35); }, ev.dur * 1000);
    }
    else if (ev.k === "tgx") S.tgs.delete(ev.id);
    else if (ev.k === "zone") S.zones.set(ev.id, ev);
    else if (ev.k === "pulse") { const z = S.zones.get(ev.id); if (z) z.pulse = performance.now(); }
    else if (ev.k === "trap") {
      // A trap is set: dust, a glint of steel, and half a second later a red ring as its jaws lock open.
      S.traps.set(ev.id, ev); sfx("lock", 0.45, 1.5);
      emit(DUST, ev.x, ev.y + 0.2, 6, "#cdbfa8", { speed: 2, z: 0.05 }); emit(SPARK, ev.x, ev.y, 6, "#e6e6f2", { speed: 4, up: 2, z: 0.2, life: 0.35 });
      setTimeout(() => { if (S.traps.has(ev.id)) { S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: performance.now(), life: 300, r: 0.9, colour: "#ff7a84" }); sfx("lock", 0.3, 2); } }, 500);
    }
    else if (ev.k === "trapx") { const t = S.traps.get(ev.id); if (t) { vfx("flames", t.x, t.y, 2.6, 520, { lift: 0.5 }); S.fx.push({ kind: "puff", x: t.x, y: t.y, t0: performance.now(), life: 300 }); sfx("lock", 0.6, 0.8); sfx("hit", 0.4, 0.7); } S.traps.delete(ev.id); }
    else if (ev.k === "pj") {
      // Our own shot is already on screen; this only tells us which one it is.
      const own = ev.o === S.me && !ev.c ? S.shots.find((s) => s.mine && !s.id && s.kd === ev.kd) : null;
      if (own) own.id = ev.id; else S.shots.push({ id: ev.id, mine: false, kd: ev.kd, x: ev.x, y: ev.y, vx: ev.vx, vy: ev.vy, ms0: ev.ms0, range: ev.range, tint: ev.o ? legendTint(ev.o) : "", sz: ev.sz });
    } else if (ev.k === "pjx") {
      const i = S.shots.findIndex((s) => s.id === ev.id);
      if (i >= 0) {
        // A shot lands with a splash in its own colour: sparks thrown out, a ring and a puff.
        const kd = S.shots[i].kd, t0 = performance.now();
        const tone = kd === "venom" ? "143, 224, 122" : kd === "icicle" ? "169, 228, 255" : kd === "focus" ? "255, 246, 214" : "255, 226, 150";
        S.shots.splice(i, 1);
        S.fx.push({ kind: "puff", x: ev.x, y: ev.y, t0, life: 260 }, { kind: "sparks", x: ev.x, y: ev.y, t0, life: 320, r: kd === "focus" ? 2.2 : 1.3, n: kd === "focus" ? 16 : 10, colour: tone }, { kind: "ring", x: ev.x, y: ev.y, t0, life: 220, r: kd === "focus" ? 1.6 : 0.9, colour: `rgb(${tone})` });
      }
    } else if (ev.k === "room") {
      const was = S.rooms[ev.id];
      S.rooms[ev.id] = ev.s;
      if (ev.s === 1 || ev.s === 2) S.seen.add(ev.id);
      if (ev.s === 1) { S.locked.add(ev.id); sfx("lock", 0.8); const mod = S.mods[ev.id]; if (mod) banner(MOD_NAME[mod][0]); toast(mod ? MOD_NAME[mod][1] : S.rewards[ev.id] === "champion" ? "A champion guards this room!" : "The doors slam shut!"); }
      else if (ev.s === 3) { S.locked.add(ev.id); S.rewards[ev.id] = ""; S.mods[ev.id] = ""; toast("The other door seals shut for good"); }
      else if (S.locked.delete(ev.id)) {
        sfx("door", 0.8); S.clearedAt.set(ev.id, performance.now());
        if (ev.id !== S.floor?.hidden?.room) toast(was === 3 ? "The way on is open" : "Room cleared");
        // A level gained in the fight is chosen once the fight is over.
      }
    } else if (ev.k === "chest") { S.chests.set(ev.id, ev); S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: performance.now(), life: 600, r: 2, colour: CHEST_COLOUR[ev.kd] }); sfx("loot", 0.8, 0.8); toast(ev.kd === "arms" ? "An armoury chest appears!" : "A chest appears!"); if (ev.kd === "arms") { const t0 = performance.now(); S.fx.push({ kind: "glow", x: ev.x, y: ev.y, t0, life: 700, r: 4, colour: CHEST_COLOUR.arms, n: 0.8 }); emit(EMBER, ev.x, ev.y, 20, "#ffb3d6", { speed: 2.5, up: 3, life: 1.2 }); sfx("bell", 0.5, 1.5); } }
    else if (ev.k === "look") { S.looks.set(ev.id, ev.w); if (ev.jet) S.jets.add(ev.id); else S.jets.delete(ev.id); }
    else if (ev.k === "flare") charmFlare(ev.x, ev.y, ev.pick);
    else if (ev.k === "aura") auras.set(`${ev.id}:${ev.c}`, { id: ev.id, r: ev.r, until: performance.now() + ev.secs * 1000, c: ev.c, fire: !!ev.fire, all: !!ev.all });
    else if (ev.k === "smitefx") { const t = performance.now(); S.fx.push({ kind: "bolt", x: ev.x, y: ev.y, t0: t, life: 300 }, { kind: "pillar", x: ev.x, y: ev.y, t0: t, life: 380, r: 0.8, colour: "255, 226, 120" }, { kind: "ring", x: ev.x, y: ev.y, t0: t, life: 320, r: 1.6, colour: "#fff6d6" }); sfx("smite", 0.5, 1.2); }
    else if (ev.k === "storm") {
      // Storm Call: the ground under the storm darkens and crackles for as long as it lasts.
      S.fx.push({ kind: "storm", x: ev.x, y: ev.y, t0: performance.now(), life: ev.secs * 1000 + 400, r: ev.r });
      synth("boom", 0.5);
    }
    else if (ev.k === "skybolt") {
      // A bolt from the top of the screen down to its mark.
      const t = performance.now(), near = Math.hypot(ev.x - S.x, ev.y - S.y) < 14;
      S.fx.push({ kind: "skybolt", x: ev.x, y: ev.y, t0: t, life: 220, n: Math.random() * 100 }, { kind: "glow", x: ev.x, y: ev.y, t0: t, life: 260, r: 2.6, colour: "#c9b8ff", n: 1 }, { kind: "ring", x: ev.x, y: ev.y, t0: t, life: 240, r: 1.3, colour: "#f2ecff" });
      emit(SPARK, ev.x, ev.y, 8, "#e6dcff", { speed: 7, z: 0.2, life: 0.3 });
      if (near) { synth("blink", 0.25); jolt(2); }
    }
    else if (ev.k === "fball") fireballFx(ev.x, ev.y, ev.ang, ev.len, ev.id === S.me);
    else if (ev.k === "firering") { const t = performance.now(); S.fx.push({ kind: "firering", x: ev.x, y: ev.y, t0: t, life: ev.secs * 1000, r: ev.r }); synth("boom", 0.2); }
    else if (ev.k === "ring") orbiters.set(`${ev.id}:${ev.key}`, { id: ev.id, key: ev.key, until: performance.now() + ev.secs * 1000, n: ev.n, c: ev.c, r: ev.r });
    else if (ev.k === "star") {
      // Star-Forged: blades of light out from the player, evenly round.
      const t = performance.now();
      for (let i = 0; i < ev.n; i++) S.fx.push({ kind: "streak", x: ev.x, y: ev.y - 0.4, t0: t, life: 320, a: ev.a + (i * 2 * Math.PI) / ev.n, r: ev.r, n: 0.3, colour: "255, 232, 150" });
      S.fx.push({ kind: "glow", x: ev.x, y: ev.y, t0: t, life: 320, r: 3.5, colour: "#ffe58a", n: 1 }, { kind: "ring", x: ev.x, y: ev.y, t0: t, life: 300, r: 1.6, colour: "#fff6d6" });
      emit(SPARK, ev.x, ev.y, 16, "#fff6d6", { speed: 8, z: 0.4, life: 0.4 }); sfx("smite", 0.4, 1.5); jolt(3);
    }
    else if (ev.k === "line") {
      // A strike along a line: Faultline's crack, Stormstep's lightning.
      const t = performance.now(), c = Math.cos(ev.a), s2 = Math.sin(ev.a);
      S.fx.push({ kind: "streak", x: ev.x, y: ev.y - 0.2, t0: t, life: 380, a: ev.a, r: ev.r, n: 0.5, colour: ev.c });
      for (let d = 0.8; d < ev.r; d += 0.8) { emit(DUST, ev.x + c * d, ev.y + s2 * d + 0.2, 2, "#cdbfa8", { speed: 2.5, z: 0.1 }); emit(SPARK, ev.x + c * d, ev.y + s2 * d, 2, `rgb(${ev.c})`, { speed: 4, up: 3, z: 0.2, life: 0.4 }); }
      sfx("bash", 0.5, 0.8); jolt(3);
    }
    else if (ev.k === "rain") {
      // A Quiver of Storms: a green ring where the arrows will fall, and then they do.
      const t = performance.now();
      S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: t, life: ev.secs * 1000, r: ev.r, colour: "#8fe07a" });
      for (let i = 0; i < 14; i++) { const an = i * 2.399, d = ev.r * Math.sqrt((i + 0.5) / 14); S.fx.push({ kind: "streak", x: ev.x + Math.cos(an) * d + 0.5, y: ev.y + Math.sin(an) * d - 2.6, t0: t + ev.secs * 1000 - 160 + i * 9, life: 160, a: 1.76, r: 2.6, n: 0.12, colour: "143, 224, 122" }); }
      sfx("swing", 0.5, 0.7);
    }
    else if (ev.k === "image") {
      // An Afterimage: a pale shape left behind, that shrinks to a point before it bursts.
      const t = performance.now();
      S.fx.push({ kind: "pillar", x: ev.x, y: ev.y, t0: t, life: ev.secs * 1000, r: 0.45, colour: "170, 200, 255" }, { kind: "ring", x: ev.x, y: ev.y, t0: t + ev.secs * 500, life: ev.secs * 500, r: 0.9, colour: "#a9c8ff" });
    }
    else if (ev.k === "arc") { S.fx.push({ kind: "arc", x: ev.pts[0][0], y: ev.pts[0][1], pts: ev.pts, t0: performance.now(), life: 180 }); }
    else if (ev.k === "pjv") { const sh = S.shots.find((x) => x.id === ev.id); if (sh) Object.assign(sh, { x: ev.x, y: ev.y, vx: ev.vx, vy: ev.vy, ms0: ev.ms0, range: ev.range }); }
    else if (ev.k === "orbit") S.orbits.set(ev.id, performance.now() + ev.secs * 1000);
    else if (ev.k === "zmove") { const z = S.zones.get(ev.id); if (z) { z.x = ev.x; z.y = ev.y; } }
    else if (ev.k === "mod") S.fight = ev;
    else if (ev.k === "xp") S.xp = ev;
    else if (ev.k === "fl0") S.fl0 = ev.ms;
    else if (ev.k === "quest") { const was = S.quest; S.quest = ev.q; S.questRun = ev.run; if (S.talking) renderQuest();
      if (ev.q?.accepted && !was?.accepted) toast(ev.q.kind === "escort" ? (S.floor?.open ? "They follow you now. Bring them to the lift alive." : "They follow you now. Search every room, then the lift.") : ev.q.kind === "hunter" ? "The hunt is on: tusks from elites and champions." : ev.q.kind === "faith" ? "The test of faith begins: no health potions." : ev.q.kind === "fetch" ? "The strongbox is with a pack far from the way in." : "The trial is on."); if (ev.q?.done && !was?.done) { sfx("loot", 0.9, 0.8); if (ev.q.kind !== "escort") toast(ev.q.kind === "advBack" && !ev.q.alive ? "The adventurer did not make it. There is no reward." : "Quest done!"); } }
    else if (ev.k === "ail") {
      const word = { stun: "Stunned!", root: "Rooted!", silence: "Silenced!", bleed: "Bleeding!" }[ev.a as string] ?? "";
      const row = S.snaps.at(-1)?.p.get(ev.id), at = ev.id === S.me ? [S.x, S.y] : row ? [row[1], row[2]] : null;
      if (at) S.fx.push({ kind: "num", x: at[0], y: at[1] - 1.6, t0: performance.now(), life: 1100, text: word, colour: ev.a === "bleed" ? "#ff6b7d" : ev.a === "silence" ? "#d9c2ff" : "#ffe066", big: true });
      if (ev.id === S.me) {
        toast({ stun: "Stunned: you cannot move or act.", root: "Rooted: you cannot walk or roll. You can still attack.", silence: "Silenced: only your basic attack works.", bleed: "Bleeding: you lose health each second." }[ev.a as string] ?? "");
        sfx("hurt", 0.7, ev.a === "stun" ? 0.6 : 0.8);
        if (ev.a === "stun" || ev.a === "silence") { if (S.chan) { send({ t: "chan", k: S.chan, on: false }); S.chan = null; } S.charge = null; }
      }
    }
    else if (ev.k === "revive") { toast(ev.ok ? `${ev.name} is back. The lift took ${ev.cost} gold from the party.` : `The party could not pay ${ev.cost} gold. ${ev.name} is still a ghost.`); sfx(ev.ok ? "coins" : "die", 0.7, ev.ok ? 1 : 0.6); }
    else if (ev.k === "fetched") { toast(`${ev.by} found the strongbox. Take it back to the merchant.`); sfx("loot", 0.8, 1.1); }
    else if (ev.k === "trial") {
      const name = { oath: "The oath", wager: "The wager", alchemy: "The alchemist's errand" }[ev.t as string] ?? "The trial";
      if (ev.end && ev.won) { banner(`${name}: won!`); toast({ oath: `Every Crusader gains ${QUEST.oath.armour} armour. The others get gold.`, wager: `Every Ranger deals ${QUEST.wager.phys}% more physical damage. The others get gold.`, alchemy: `Every Wizard deals ${QUEST.alchemy.bonus}% more cold, fire and lightning damage. The others get gold.` }[ev.t as string] ?? ""); sfx("bell", 0.8); }
      else if (ev.end) toast(`${name} is lost.`);
      else if (ev.lost) { toast(`${ev.by} went down. The oath is broken.`); sfx("die", 0.5, 0.7); }
    }
    else if (ev.k === "goal") {
      const before = S.goal.st.filter((x) => x === 2).length;
      S.goal = { kind: ev.kind, st: ev.st };
      const done = ev.st.filter((x: number) => x === 2).length;
      if (done > before) { sfx("loot", 0.8, done === ev.st.length ? 1.4 : 1.1); if (done === ev.st.length) { banner("The lift is open"); toast(S.liftFound ? "The lift is open. Press T to teleport to it." : "The lift is open. Find the way out."); } else toast(goalLine()); }
      else if (ev.st.includes(1)) toast("The seal's guards are here!");
    } else if (ev.k === "knack") {
      const who = S.snaps.at(-1)?.p.get(ev.id);
      if (who) S.fx.push({ kind: "ring", x: who[1], y: who[2], t0: performance.now(), life: 450, r: 1.2, colour: "#7fe0a0" });
      if (ev.id === S.me) sfx("page", 0.5, 1.6);
    } else if (ev.k === "event") {
      const was = S.event;
      S.event = { kind: ev.kind, st: ev.st, wave: ev.wave, held: ev.held, hp: ev.hp ?? 0, lost: ev.lost ?? 0 };
      const waves = ev.kind === "challenge" || ev.kind === "ring" || ev.kind === "horde";
      if (ev.kind === "horde" && ev.st === 2 && was.st !== 2 && ev.lost) banner("Too slow");
      else if (ev.kind === "horde" && ev.st === 1) { if (ev.wave !== was.wave) { banner(`Wave ${ev.wave}`); sfx("door", 0.7); } }
      else if (ev.st === 1 && waves && ev.wave !== was.wave) { banner(ev.kind === "ring" && ev.wave === 1 ? "Stay inside the ring" : `Wave ${ev.wave} of ${OPEN.event.waves}`); sfx("door", 0.7); }
      else if (ev.st === 1 && was.st === 0) { banner(ev.kind === "crystal" ? "Guard the crystal" : "Hold the circle"); sfx("door", 0.7); }
      else if (ev.st === 2 && was.st !== 2) { banner(ev.lost ? "The crystal is broken" : ev.kind === "cursed" ? "Cursed: you take more damage on this floor" : waves ? "Challenge won" : ev.kind === "crystal" ? "The crystal held" : "The circle is held"); }
    } else if (ev.k === "quake") {
      // The tower shakes for everyone, for as long as the quake lasts. Grit and pebbles come down from above all the while.
      quakeUntil = performance.now() + (ev.secs ?? 1) * 1000; quakeBoom = 0;
      jolt(12, Math.random() * 6.28); foe("rush", 0.8);
    } else if (ev.k === "hap") {
      const who = (id: string) => S.seats.find((o) => o.id === id)?.name ?? "A friend";
      if (ev.t === "rite") { const was = riteNow.on; riteNow = { on: ev.on, yes: ev.yes ?? [], n: ev.n }; renderRite(); if (ev.on && !was) { sfx("page", 0.9, 0.7); synth("frost", 0.3); } }
      else if (ev.t === "riteNo") toast(ev.id === S.me ? "You stay the course." : `${who(ev.id)} would rather stay the course.`);
      else if (ev.t === "riteYes") { banner("The scrolls burn", 4.5); S.flash = { t0: performance.now(), colour: "#7fe3ff" }; fanfare?.(); toast("The next level will be the islands."); vfx("vortex", S.x, S.y, 6, 900, { lift: 0.4 }); }
      else if (ev.t === "scroll") { sfx("page", 0.8); toast(ev.id === S.me ? `A Transmigrate Scroll. ${ev.have} of ${ev.of} of you hold one.` : `${who(ev.id)} bought a scroll: ${ev.have} of ${ev.of}.`); }
      else if (ev.t === "task") taskNow = { done: ev.done, kind: ev.kind, s: ev.s, wave: ev.wave, cleared: ev.cleared, out: ev.out ?? [] };
      else if (ev.t === "taskGo") {
        S.flash = { t0: performance.now(), colour: "#e8c070" }; synth("boom", 0.8); sfx("door", 0.8, 0.6); openShop(false);
        banner(ev.kind === "might" ? "Test of Might" : "Test of Skill", 3.5); toast(ev.kind === "might" ? "Beat every wave. Fall and you are out." : "Every player for themselves. Wait for the word.");
      }
      else if (ev.t === "fight") { banner("Fight!", 1.8); synth("boom", 0.6); jolt(6); }
      else if (ev.t === "wave") { banner(`Wave ${ev.n}`, 2); sfx("warn", 0.8, 0.8); if (ev.fresh) toast("Something new comes with this wave."); }
      else if (ev.t === "waveDone") { sfx("loot", 0.8, 1.1); toast(`Wave ${ev.n} beaten: ${ev.gold} gold each so far.`); }
      else if (ev.t === "out") { if (ev.id === S.me) { banner("You are out", 3); S.flash = { t0: performance.now(), colour: "#3a0a0a" }; } else toast(`${who(ev.id)} is out.`); synth("boom", 0.4); }
      else if (ev.t === "champion") { if (ev.id) { banner(ev.id === S.me ? "You win the crown" : `${who(ev.id)} wins the crown`, 4); fanfare?.(); } }
      else if (ev.t === "taskEnd") {
        S.flash = { t0: performance.now(), colour: "#e6dcff" }; sfx("aegis", 0.7, 1.4);
        if (ev.kind === "might") { banner(ev.waves === 1 ? "1 wave beaten" : `${ev.waves} waves beaten`, 4); toast(ev.gold ? `The Task Master pays ${ev.gold} gold each.` : "The Task Master pays nothing for that."); }
      }
      else if (ev.t === "giant") {
        const was = giantNow.s; giantNow = { s: ev.s, paid: ev.paid, hearts: ev.hearts ?? [] };
        if (ev.s === 1 && was === 0) { S.flash = { t0: performance.now(), colour: "#e8c070" }; synth("boom", 0.8); sfx("door", 0.8, 0.6); banner("The Colosseum", 4); }
        else if (ev.s === 2 && was === 1) { fanfare?.(); toast("Walk over a heart to eat it. The portal in the middle leads back."); }
      } else if (ev.t === "heart") {
        const t = performance.now();
        S.fx.push({ kind: "pillar", x: ev.x, y: ev.y, t0: t, life: 900, r: 1.1, colour: "255, 90, 110" }, { kind: "ring", x: ev.x, y: ev.y, t0: t, life: 600, r: 2.6, colour: "#ff8fa0" });
        emit(SPARK, ev.x, ev.y, 18, "#ff6f86", { speed: 4, up: 3, life: 0.7, z: 0.8 });
        if (ev.id === S.me) { banner("Giant's Heart", 3.5); S.flash = { t0: t, colour: "#ff5a72" }; } else toast(`${who(ev.id)} ate a Giant's Heart.`);
        sfx("loot", 0.9, 0.8); synth("boom", 0.35);
      }
      else if (ev.t === "sorcerer") { summonerHere = false; banner("The Mad Sorcerer", 4.5); synth("boom", 0.7); S.flash = { t0: performance.now(), colour: "#3a0a4a" }; S.fx.push({ kind: "pillar", x: ev.x, y: ev.y, t0: performance.now(), life: 900, r: 1.4, colour: "200, 90, 255" }); toast(`The party paid ${ev.gold} gold.`); }
      else if (ev.t === "sorcDead") { banner("A Spell Charm!", 5); fanfare?.(); toast("Press I and open Spell Charm to choose how to wear it."); }
      else if (ev.t === "napper") { banner("Something reaches out of the dark", 5); synth("boom", 0.6); synth("frost", 0.3); S.flash = { t0: performance.now(), colour: "#12062a" }; }
      else if (ev.t === "grab") { banner(ev.id === S.me ? "It has you!" : `It has ${who(ev.id)}!`, 4); synth("boom", 0.5); jolt(6); if (ev.id === S.me) grabbedUntil = performance.now() + ev.secs * 1000; }
      else if (ev.t === "freed") { if (ev.id === S.me) grabbedUntil = 0; }
      else if (ev.t === "taken") { if (ev.id === S.me) { grabbedUntil = 0; S.flash = { t0: performance.now(), colour: "#000000" }; banner("The void", 5); } else banner(`${who(ev.id)} is gone`, 5); synth("boom", 0.7); }
      else if (ev.t === "back") {
        const t = performance.now();
        if (ev.id === S.me) S.flash = { t0: t, colour: "#b89cff" }; else banner(`${who(ev.id)} is back`, 4);
        S.fx.push({ kind: "pillar", x: ev.x, y: ev.y, t0: t, life: 800, r: 1, colour: "190, 160, 255" }, { kind: "ring", x: ev.x, y: ev.y, t0: t, life: 600, r: 3, colour: "#e6dcff" });
        sfx("aegis", 0.7, 1.4);
      }
      else if (ev.t === "napperDead") { grabbedUntil = 0; banner("The Voidnapper is dead", 4.5); fanfare?.(); }
      else if (ev.t === "napperGone") grabbedUntil = 0;
      else if (ev.t === "haunt") { banner("Something is coming", 5); synth("boom", 0.7); S.flash = { t0: performance.now(), colour: "#1a0626" }; }
      else if (ev.t === "hauntGone") banner("It has gone back to the dark", 4.5);
      else if (ev.t === "hauntDead") { banner("The Haunt is dead", 4.5); fanfare?.(); }
      else if (ev.t === "wardenGone") { warden = null; banner("The old thing has gone", 4.5); }
      else if (ev.t === "wardenDead") { warden = null; banner("The guardian falls", 4.5); }
    } else if (ev.k === "mine") {
      if (ev.left > 0) { if (!S.mining) { banner("Guard the miner"); sfx("door", 0.7); } S.mining = { i: ev.i, left: ev.left, by: ev.by }; }
      else { S.mining = null; if (ev.done) { S.veinsDone = ev.done; sfx("loot", 0.8, 1.2); if (ev.by === S.me) toast("Ore. A peddler will pay for it."); } }
    } else if (ev.k === "aid") {
      // A helping ability lands on someone: a ring in its colour, and for a Lifeline, who it is tied to.
      const colour = AID_COLOUR[ev.t as keyof typeof AID_COLOUR] ?? "#fff";
      const t = performance.now(), from = S.snaps.at(-1)?.p.get(ev.id), fx0 = ev.id === S.me ? S.x : from?.[1] ?? ev.x, fy0 = ev.id === S.me ? S.y : from?.[2] ?? ev.y;
      // Each lands in its own way. Guardian's Blessing: a shaft of gold and a shield closing round them. Haste Tonic: a flask
      // thrown in a high arc that breaks green. Attunement: blue motes winding in and up. And each leaves a mark on its player while it lasts.
      const land = () => { const t1 = performance.now(); S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: t1, life: 500, r: 1.5, colour }, { kind: "glow", x: ev.x, y: ev.y, t0: t1, life: 500, r: 2.4, colour, n: 0.9 }); emit(SPARK, ev.x, ev.y, 14, colour, { z: 0.6, up: 2.6, life: 0.7, speed: 1.6 }); };
      if (ev.t === "guard") { S.fx.push({ kind: "pillar", x: ev.x, y: ev.y, t0: t, life: 600, r: 0.8, colour: "255, 214, 90" }, { kind: "ring", x: ev.x, y: ev.y, t0: t, life: 450, r: 2.2, colour: "#fff6d6" }, { kind: "spiral", x: ev.x, y: ev.y, t0: t, life: 650, r: 1.3, n: 8, colour: "255, 226, 120" }); land(); sfx("aegis", 0.4, 1.5); }
      else if (ev.t === "tonic") {
        const far = Math.hypot(ev.x - fx0, ev.y - fy0) > 0.5, fly = far ? 320 : 0;
        if (far) S.fx.push({ kind: "toss", x: ev.x, y: ev.y, t0: t, life: fly, pts: [[fx0, fy0]], text: "flask_green" });
        setTimeout(() => { land(); emit(SPARK, ev.x, ev.y, 12, "#d4ffd9", { speed: 5, z: 0.4, life: 0.4 }); S.fx.push({ kind: "spiral", x: ev.x, y: ev.y, t0: performance.now(), life: 600, r: 1.1, n: 8, colour: "127, 224, 160" }); sfx("hit", 0.3, 1.9); synth("blink", 0.15); }, fly);
      } else if (ev.t === "attune") { S.fx.push({ kind: "spiral", x: ev.x, y: ev.y, t0: t, life: 800, r: 1.8, n: 14, colour: "127, 184, 255" }, { kind: "pillar", x: ev.x, y: ev.y, t0: t + 250, life: 500, r: 0.6, colour: "150, 200, 255" }); land(); synth("frost", 0.15); }
      else land();
      const slot = ev.t === "guard" ? 0 : ev.t === "tonic" ? 1 : ev.t === "attune" ? 2 : -1;
      if (slot >= 0) { const on = aidOn.get(ev.to) ?? [0, 0, 0]; on[slot] = t + [AID.guard.secs, AID.tonic.secs, AID.attune.secs][slot] * 1000; aidOn.set(ev.to, on); }
      if (ev.t === "lifeline") lifelines.set(ev.id, ev.to);
      if (ev.to === S.me && ev.id !== S.me) toast(`${S.seats.find((o) => o.id === ev.id)?.name ?? "A friend"}: ${ABILITY[ev.t as AbilityId].name}`);
      sfx("page", 0.5, ev.t === "guard" ? 0.8 : 1.3);
    } else if (ev.k === "well") {
      S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: performance.now(), life: 600, r: 2, colour: ev.kd === "hp" ? "#ff6b7d" : "#6fb4ff" });
      emit(SPARK, ev.x, ev.y, 14, ev.kd === "hp" ? "#ffb3bd" : "#bfe0ff", { z: 0.4, up: 2.5, life: 0.8, speed: 1.5 });
      if (ev.id === S.me) { sfx("loot", 0.7, 1.4); toast(ev.kd === "hp" ? "Your health is full, and you have a potion more." : "Your mana is full, and you have a mana potion more."); }
    } else if (ev.k === "jump") {
      const t = performance.now();
      jumps.set(ev.e, { x0: 0, y0: 0, x1: ev.x, y1: ev.y, up: t + (ev.d - LEAP.air) * 1000, land: t + ev.d * 1000 });
      synth("blink", 0.2);
    } else if (ev.k === "boltx") { emit(SPARK, ev.x, ev.y, 5, BOLT_COLOUR[ev.c] ?? "#fff", { z: 0.5, speed: 3 }); }
    else if (ev.k === "leap") { if (Math.hypot(ev.x - S.x, ev.y - S.y) < 14) foe("thud", 0.5); emit(DUST, ev.x, ev.y, 10, "#cdbfa8", { z: 0.1, speed: 3 }); if (Math.hypot(ev.x - S.x, ev.y - S.y) < 6) jolt(3, 0); }
    else if (ev.k === "vault") { S.vaultDone = true; toast("The vault's champion is dead. Its chest is yours."); }
    else if (ev.k === "lift") { S.liftFound = true; sfx("page", 0.8); toast("The way out is found. Press T to teleport to it when no enemy is after you."); }
    else if (ev.k === "recall") {
      const t0 = performance.now();
      for (const [x, y] of [[ev.x, ev.y], [ev.tx, ev.ty]]) { S.fx.push({ kind: "ring", x, y, t0, life: 500, r: 1.6, colour: "#7fd6ff" }); emit(SPARK, x, y, 14, "#bfeaff", { z: 0.6, up: 2.5, life: 0.6, speed: 2.5 }); }
      sfx("page", 0.7, 1.5);
    }
    else if (ev.k === "tusk") { toast(`A tusk for the hunter: ${ev.n} of ${ev.need}`); sfx("loot", 0.6, 1.3); }
    else if (ev.k === "faith") { if (ev.won) { banner("Faith rewarded!"); toast(`The test of faith is passed. Monks hit ${QUEST.faith.bonus}% harder with abilities; the others get ${QUEST.faith.gold} gold.`); sfx("bell", 0.8); } else { toast(`${ev.by} drank a health potion. The test of faith is broken.`); sfx("die", 0.5, 0.7); } }
    else if (ev.k === "eschit") { S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: performance.now(), life: 250, r: 0.9, colour: "#d94b3d" }); sfx("hurt", 0.3, 1.4); }
    else if (ev.k === "escdead") { banner("They fell…"); toast("The one you were escorting has died. The quest is lost."); sfx("die", 0.9, 0.6); }
    else if (ev.k === "escwait") toast(`"We have not looked everywhere yet." ${ev.left} room${ev.left > 1 ? "s" : ""} left to search. Leave now and the quest is lost.`);
    else if (ev.k === "escsafe") { banner("Safe at the lift!"); toast(`Thank you! ${ev.gold} gold each, and a gift.`); sfx("bell", 0.7, 1.1); }
    else if (ev.k === "mech") { const [word, tip] = MECHS[ev.m as keyof typeof MECHS] ?? ["", ""]; if (word) { banner(word); toast(tip); sfx("warn", 0.9, 0.6); } }
    else if (ev.k === "reset") { if (ev.id === S.me) { toast("Every ability is ready again!"); sfx("loot", 0.7, 1.5); } }
    else if (ev.k === "rage") { if (ev.id === S.me) { toast("A friend is down. You are faster and stronger for 6 seconds!"); S.flash = { t0: performance.now(), colour: "#d94b3d" }; } }
    else if (ev.k === "drop") { S.drops.set(ev.id, ev); sfx("loot", 0.4, 1.4); }
    else if (ev.k === "dropx") S.drops.delete(ev.id);
    else if (ev.k === "herald") { S.herald = true; S.secret = ev.secret ?? S.secret; banner("The Herald is coming!"); toast(`${ev.by} used a herald key. A harder boss, a better reward.`); sfx("warn", 1, 0.5); S.flash = { t0: performance.now(), colour: "#d94b3d" }; }
    else if (ev.k === "hidden") { banner("A hidden room!"); toast(`${ev.by} broke the cracked wall.`); sfx("crack", 1); sfx("bell", 0.5, 1.3); jolt(6); }
    else if (ev.k === "legend") { if (ev.id === S.me) celebrate(ev.name, !!ev.my); else { toast(`${ev.by} found ${ev.name}!`); sfx("bell", 0.4, 1.2); } }
    else if (ev.k === "level") { banner(`Party level ${ev.lv}!`); sfx("loot", 1, 0.7); S.flash = { t0: performance.now(), colour: "#f2b33d" }; }
    else if (ev.k === "up") S.areas.set(ev.id, ev.area);
    else if (ev.k === "slot") { if (!S.slot || S.slot.said || ev.id !== S.me) S.slot = { reels: ev.reels, t0: performance.now(), said: ev.id !== S.me }; sfx("lock", 0.4, 1.6); }
    else if (ev.k === "hold") { if (S.fight) S.fight.hold = ev.p; }
    else if (ev.k === "ward") { if (S.fight) { S.fight.ward = ev.p; if (ev.hit) jolt(2); if (ev.p <= 0) { toast("The crystal broke. No chest this time."); sfx("die", 0.8, 0.5); } } }
    else if (ev.k === "modx") {
      S.fight = null;
      if (ev.m === "rush") toast(ev.won ? "You beat the clock!" : "Too slow. No chest this time.");
      else if (ev.m === "ward" && ev.won) toast("The crystal held!");
    }
    else if (ev.k === "boss") { S.boss = { id: ev.id, name: ev.name }; banner(ev.name); sfx("smite", 0.7, 0.5); }
    else snap.ev.push(ev);
  }
  S.snaps.push(snap);
  while (S.snaps.length > 40) S.snaps.shift();
  if (m.y) {
    const charmWas = S.you?.charm;
    S.you = { ...m.y, at: performance.now() };
    // The charm arrived, or its way was chosen: show it on the Gear page at once.
    if (S.bag && S.you?.charm !== charmWas) renderBag();
    // Ranks, forks and points come with every update, so a reload or a late join has them at once.
    if (m.y.ranks && (JSON.stringify(m.y.ranks) !== JSON.stringify(S.ranks) || JSON.stringify(m.y.forks) !== JSON.stringify(S.forks))) { S.ranks = m.y.ranks; S.forks = m.y.forks; if ($("#bar").children.length) buildBar(); }
    if (typeof m.y.pts === "number" && m.y.pts !== S.pts) { S.pts = m.y.pts; if (S.bag) renderBag(); }
    for (const ev of m.y.ev) {
      if (ev.k === "tp") { S.x = ev.x; S.y = ev.y; S.epoch = ev.e; S.rollUntil = 0; S.dash.until = 0; }
      else if (ev.k === "loot") { sfx("loot"); toast(`You found ${ev.text}.`); }
      else if (ev.k === "shop") { if (ev.ok) { sfx("coins", 0.7); if (ev.text) toast(ev.text); } else toast(ev.text); }
      else if (ev.k === "opened") S.opened = new Set(ev.ids);
      else if (ev.k === "vault") startDash(Math.cos(S.aim), Math.sin(S.aim), ev.d, 0.2);
      else if (ev.k === "chaos") {
        banner(ev.name); toast(`Chaos orb: ${ev.text}`);
        S.flash = { t0: performance.now(), colour: ev.id === "dust" ? "#3b2a4a" : "#8e4fd0" }; jolt(5);
        sfx(ev.id === "dust" ? "die" : "smite", 0.9, ev.id === "dust" ? 0.5 : 1.2);
      }
      else if (ev.k === "bless") {
        S.bless = ev.list;
        if (ev.got) { toast(`Enchanted: ${BLESSINGS[ev.got as BlessId].name}. ${BLESSINGS[ev.got as BlessId].text} for ${ev.list.find((b: any) => b.id === ev.got)?.left} fights.`); sfx("aegis", 0.6); }
        for (const id of ev.lost ?? []) toast(`${BLESSINGS[id as BlessId].name} has worn off`);
        if (S.shop) renderShop();
      }
      else if (ev.k === "ups") { S.ups = ev.ups; if (S.bag) renderBag(); }
      else if (ev.k === "spin") S.slot = { reels: ev.reels, t0: performance.now(), text: ev.text, win: ev.win };
      else if (ev.k === "stock") { S.stock = ev.list; if (S.shop) renderShop(); }
      else if (ev.k === "wares") { S.wares = ev.list; if (S.shop) renderShop(); }
      else if (ev.k === "wells") S.wells = ev.list;
      else if (ev.k === "skills") {
        S.ranks = ev.ranks; S.forks = ev.forks; S.pts = ev.pts;
        if (ev.level) { levelUp(); toast("A skill point. Press I and open Skills to spend it."); }
        buildBar();
        if (S.bag) renderBag();
      }
      else if (ev.k === "gear") { S.forges = ev.forges ?? {}; S.wells = ev.wells ?? S.wells; S.gear = ev.gear; S.sigils = ev.sigils; S.st = ev.st; S.pack = ev.bag ?? []; if (S.bag) renderBag(); if (S.picking) renderPick(); }
      else if (ev.k === "pending") {
        S.pending = ev.list;
        // Opening a chest shows what is inside at once.
        // A level-up never opens by itself: the player presses L when they are ready.
        if (ev.level) { sfx("page", 0.8); toast("Level up! Press L to choose your upgrade."); }
        if (ev.fresh) { sfx("open", 0.8); if (!fighting()) openPick(true); }
        else if (S.picking) renderPick();
      }
    }
    if (!S.epoch) {
      // Coming back to a run under way: start from where the server has us.
      S.epoch = m.y.e;
      const row = snap.p.get(S.me);
      if (row) { S.x = row[1]; S.y = row[2]; }
    }
    if (S.shop) renderShop();
  }
}

/** Shield Bash: its whole reach lights up on the floor, the way an enemy's warning does, in the Crusader's blue. */
function bashFx(x: number, y: number, ang: number, now: number, wide = 1) {
  vfx("bighit", x + Math.cos(ang) * 1.5, y + Math.sin(ang) * 1.5, 3.4 * wide, 420, { lift: 0.3 });
  S.fx.push({ kind: "bash", x, y, t0: now, life: 420, a: ang, r: 2.2 * wide, colour: "111, 182, 255" });
  emit(DUST, x + Math.cos(ang) * 1.2, y + Math.sin(ang) * 1.2 + 0.3, 7, "#d9cdb8", { dir: ang, spread: 1.4, speed: 4, z: 0.1 });
  emit(SPARK, x + Math.cos(ang) * 1.2, y + Math.sin(ang) * 1.2, 6, "#bfe0ff", { dir: ang, spread: 1.2, speed: 7 });
  jolt(4, ang + Math.PI); if (Math.hypot(x - S.x, y - S.y) < 1) hitstop(40);
  sfx("bash", 0.6);
}

/** A pair of wings of light, spread from a point between the shoulders. `open` runs from 0 (folded) to 1; `rgb` is "r, g, b". */
function drawWings(cx: number, cy: number, size: number, open: number, alpha: number, rgb: string) {
  ctx.save(); ctx.lineCap = "round";
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    // Six feathers a side fan from the shoulder: the top ones long and high, the lower ones shorter and drooping.
    const an = (-0.95 + i * 0.34) * open - 0.1, len = size * (1 - i * 0.11) * (0.35 + 0.65 * open);
    const bx = cx + side * size * 0.12, by = cy + i * size * 0.035;
    ctx.beginPath(); ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + side * Math.cos(an - 0.4) * len * 0.55, by + Math.sin(an - 0.4) * len * 0.55, bx + side * Math.cos(an) * len, by + Math.sin(an) * len);
    ctx.lineWidth = size * 0.13 * (1 - i * 0.08); ctx.strokeStyle = `rgba(${rgb}, ${alpha * 0.8})`; ctx.stroke();
    ctx.lineWidth = size * 0.035; ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`; ctx.stroke();
  }
  ctx.restore();
}

/** A Venom Arrow leaves the bow: a spit of green from the string and a sickly glow. */
function venomFx(x: number, y: number, ang: number) {
  const hx = x + Math.cos(ang) * 0.6, hy = y + Math.sin(ang) * 0.6;
  emit(SPARK, hx, hy, 12, "#8fe07a", { dir: ang, spread: 0.7, speed: 6, z: 0.5, life: 0.4 });
  emit(SPARK, hx, hy, 5, "#d6ffb0", { dir: ang, spread: 0.4, speed: 9, z: 0.5, life: 0.3 });
  S.fx.push({ kind: "glow", x: hx, y: hy, t0: performance.now(), life: 300, r: 1.6, colour: "#6fd24a", n: 0.9 }, { kind: "cone", x, y, t0: performance.now(), life: 220, a: ang, half: 0.22, r: 1.8, colour: "143, 224, 122" });
}

/** Ultimates are loud: light, sparks, a shake and a wash of colour. `ch` is how far a Focus Shot was charged. */
function ultimateFx(a: string, x: number, y: number, now: number, ang = 0, ch = 1) {
  const flash = (colour: string) => { S.flash = { t0: now, colour }; };
  if (a === "avatar") {
    vfx("wheel", x, y, 7.5, 650, { lift: 0.4 }); vfx("ring", x, y, 4.2, 1600, { lift: 0.3, loops: 2, soft: true, delay: 150 });
    S.fx.push({ kind: "pillar", x, y, t0: now, life: 900, r: 1.3, colour: "255, 214, 90" });
    S.fx.push({ kind: "ring", x, y, t0: now, life: 650, r: 10, colour: "#f2b33d" }, { kind: "ring", x, y, t0: now + 120, life: 650, r: 6, colour: "#fff6d6" });
    S.fx.push({ kind: "sparks", x, y, t0: now, life: 800, r: 5, n: 28, colour: "255, 226, 120" });
    // Wings of gold open behind the Crusader, rays of light go out all round, and the floor is scored under them.
    S.fx.push({ kind: "wings", x, y, t0: now, life: 1300, r: 2.8, colour: "255, 214, 90" }, { kind: "halo", x, y, t0: now, life: 1300, colour: "255, 226, 120" }, { kind: "glow", x, y, t0: now, life: 900, r: 6, colour: "#ffd65a", n: 1 });
    for (let i = 0; i < 10; i++) S.fx.push({ kind: "streak", x, y: y - 0.5, t0: now + i * 12, life: 420, a: (i * Math.PI) / 5 + 0.3, r: 4.5, n: 0.22, colour: "255, 232, 150" });
    emit(SPARK, x, y, 34, "#fff6d6", { ring: 1.2, speed: 6, up: 4, z: 0.4, life: 0.9 }); emit(DUST, x, y + 0.2, 16, "#d9cdb8", { ring: 1.5, speed: 4, z: 0.1, size: 4 });
    jolt(9); flash("#ffd65a"); if (Math.hypot(x - S.x, y - S.y) < 6) hitstop(70);
    sfx("smite", 0.9, 0.55); sfx("bash", 0.6, 0.7); synth("boom", 0.5);
  } else if (a === "resurrect") {
    vfx("anima", x, y, 5, 1100, { lift: 1.1 }); vfx("stars", x, y, 5.5, 1300, { lift: 0.6, soft: true, delay: 200 });
    S.fx.push({ kind: "pillar", x, y, t0: now, life: 1200, r: 1.5, colour: "150, 240, 170" });
    S.fx.push({ kind: "ring", x, y, t0: now, life: 800, r: 4, colour: "#c8f7c0" }, { kind: "ring", x, y, t0: now + 200, life: 800, r: 2.5, colour: "#fff6d6" });
    S.fx.push({ kind: "sparks", x, y, t0: now, life: 1000, r: 3.5, n: 24, colour: "200, 255, 200" });
    // Pale wings open over the one raised, a halo comes down onto them, crosses of light wind up, and feathers of light drift off.
    S.fx.push({ kind: "wings", x, y, t0: now, life: 1700, r: 2.6, colour: "200, 255, 215" }, { kind: "halo", x, y, t0: now + 150, life: 1500, colour: "255, 240, 170" }, { kind: "spiral", x, y, t0: now, life: 1300, r: 2, n: 12, colour: "230, 255, 225", text: "+" }, { kind: "spiral", x, y, t0: now + 300, life: 1100, r: 1.2, n: 8, colour: "255, 240, 170" }, { kind: "ring", x, y, t0: now + 450, life: 900, r: 5.5, colour: "#eaffd6" }, { kind: "glow", x, y, t0: now, life: 1300, r: 5, colour: "#8ff0a0", n: 1 });
    for (let i = 0; i < 8; i++) S.fx.push({ kind: "streak", x, y: y - 0.5, t0: now + 80, life: 500, a: -Math.PI / 2 + (i - 3.5) * 0.3, r: 4, n: 0.2, colour: "220, 255, 225" });
    emit(SPARK, x, y, 26, "#ffffff", { ring: 1.4, speed: 0.8, up: 1.6, z: 1.2, life: 1.4, size: 3 }); emit(SPARK, x, y, 16, "#ffe58a", { ring: 0.6, speed: 2, up: 4, z: 0.2, life: 0.9 });
    jolt(5); flash("#b6f5c0");
    sfx("aegis", 0.9, 0.7); sfx("loot", 0.8, 0.8); synth("frost", 0.25);
  } else if (a === "focus") {
    // A burst of light at the bow, opening along the shot, and lines of speed after the arrow.
    vfx("burst", x + Math.cos(ang) * (1.2 + ch), y + Math.sin(ang) * (1.2 + ch), 2.6 + 2.2 * ch, 420, { turn: ang - Math.PI / 2, lift: 0.4 });
    vfx("speed", x + Math.cos(ang) * 3.5, y + Math.sin(ang) * 3.5, 5, 380, { turn: ang, lift: 0.4, soft: true });
    S.fx.push({ kind: "streak", x, y, t0: now, life: 420, a: ang, r: FOCUS.range, n: 0.25 + 0.75 * ch, colour: "255, 240, 190" });
    S.fx.push({ kind: "ring", x, y, t0: now, life: 300, r: 1.5 + ch, colour: "#fff6d6" });
    S.fx.push({ kind: "sparks", x, y, t0: now, life: 400, r: 2, n: 10, colour: "255, 240, 190" });
    jolt(3 + 5 * ch); if (ch > 0.6) flash("#fff6d6");
    sfx("swing", 0.9, 0.6); sfx("smite", 0.4 + 0.4 * ch, 1.3);
  } else if (a === "eruption") {
    vfx("boom", x, y, 8, 700, { lift: 0.6 }); vfx("magma", x, y, 7, 1500, { lift: 0.9, loops: 2, delay: 250 }); vfx("ring", x, y, 6.5, 1400, { loops: 2, soft: true, delay: 100 });
    S.fx.push({ kind: "pillar", x, y, t0: now, life: 700, r: 2.4, colour: "255, 150, 50" });
    S.fx.push({ kind: "ring", x, y, t0: now, life: 500, r: 3, colour: "#ffb04a" }, { kind: "ring", x, y, t0: now + 100, life: 600, r: 5, colour: "#ffe08a" });
    S.fx.push({ kind: "sparks", x, y, t0: now, life: 900, r: 5.5, n: 36, colour: "255, 170, 60" });
    // The floor breaks open: cracks with fire in them, molten rock thrown high, a second ring of heat, then smoke.
    S.fx.push({ kind: "cracks", x, y, t0: now, life: 2200, r: 4.8, colour: "255, 170, 60" }, { kind: "glow", x, y, t0: now, life: 900, r: 7, colour: "#ff8a2e", n: 1 }, { kind: "ring", x, y, t0: now + 260, life: 700, r: 6.5, colour: "#ff7a2e" }, { kind: "pillar", x, y, t0: now + 120, life: 600, r: 1.2, colour: "255, 230, 150" });
    for (let i = 0; i < 9; i++) S.fx.push({ kind: "streak", x, y: y - 0.3, t0: now + i * 10, life: 380, a: (i * 2 * Math.PI) / 9 + 0.2, r: 4.2, n: 0.3, colour: "255, 190, 90" });
    emit(EMBER, x, y, 40, "#ffc04a", { ring: 0.8, speed: 5, up: 8, z: 0.2, life: 1.1, size: 4 }); emit(EMBER, x, y, 18, "#ff5a2e", { ring: 1.5, speed: 7, up: 5, z: 0.2, life: 0.9, size: 5 });
    emit(DUST, x, y + 0.2, 18, "#4a3a36", { ring: 2.2, speed: 4.5, z: 0.1, size: 5, life: 0.9 });
    setTimeout(() => { emit(DUST, x, y, 18, "#5a4a46", { ring: 1.6, speed: 1.2, up: 2.6, z: 0.4, size: 6, life: 1.6 }); if (Math.hypot(x - S.x, y - S.y) < 14) { jolt(5); synth("boom", 0.35); } }, 380);
    jolt(10); flash("#ff9a3c"); if (Math.hypot(x - S.x, y - S.y) < 12) hitstop(80);
    sfx("bash", 1, 0.5); sfx("smite", 0.7, 0.4); synth("boom", 0.7);
  }
}

/** Things that happened, shown when the picture reaches the moment they happened. */
function playEvent(ev: any, now: number) {
  const where = (id: string): [number, number] => {
    const row = S.snaps.at(-1)?.p.get(id);
    return id === S.me ? [S.x, S.y] : row ? [row[1], row[2]] : [0, 0];
  };
  const name = (id: string) => S.seats.find((s) => s.id === id)?.name ?? "A friend";
  if (ev.k === "dmg") {
    S.hitAt.set(ev.e, now);
    if (S.hitAt.size > 400) { S.hitAt.clear(); recoil.clear(); }
    // The blow comes from whoever is nearest: the enemy rocks away from them and the sparks fly on past.
    const [fx0, fy0] = nearestPlayer(ev.x, ev.y), far = Math.hypot(ev.x - fx0, ev.y - fy0) || 1;
    const hx = (ev.x - fx0) / far, hy = (ev.y - fy0) / far, dir = Math.atan2(hy, hx);
    recoil.set(ev.e, { t0: now, dx: hx, dy: hy });
    if (ev.c === 1) punch(Math.hypot(ev.x - S.x, ev.y - S.y) < 8 ? 0.9 : 0.4);
    if (ev.c === 1) { emit(SPARK, ev.x, ev.y, 8, "#ffe066", { dir, spread: 1.8, z: 0.6, speed: 7 }); if (Math.hypot(ev.x - S.x, ev.y - S.y) < 5) { jolt(3, dir); hitstop(30); } }
    else if (ev.c === 4) emit(EMBER, ev.x, ev.y, 2, "#ffb04a", { z: 0.5 });
    else if (ev.c === 5) emit(SHARD, ev.x, ev.y, 2, "#cfefff", { dir, spread: 2.2, z: 0.6, speed: 3 });
    else if (ev.c === 6) emit(SPARK, ev.x, ev.y, 2, "#d9c8ff", { z: 0.6, speed: 6 });
    else if (ev.c === 2) emit(DUST, ev.x, ev.y, 1, "#8fe07a", { z: 0.5 });
    else if (ev.c === 3) emit(SPARK, ev.x, ev.y, 2, "#ff5a6e", { dir, spread: 1.2, z: 0.5, speed: 3 });
    else emit(SPARK, ev.x, ev.y, 3, "#fff1c4", { dir, spread: 1.6, z: 0.6 });
    S.fx.push({ kind: "num", x: ev.x + (Math.random() - 0.5) * 0.5, y: ev.y - 0.6, t0: now, life: 700, text: String(ev.n), colour: TINTS[ev.c] ?? "#fff", big: ev.c === 1 });
    if (ev.w !== undefined && ev.c !== 1) strike(ev.w, !!ev.big, Math.hypot(ev.x - S.x, ev.y - S.y) < 9 ? 0.5 : 0.22);
  } else if (ev.k === "barrel") {
    const colour = ev.f ? "#7cc4ff" : "#ff8a3c";
    for (let i = 0; i < 3; i++) S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now + i * 70, life: 380, r: ev.r * (0.5 + i * 0.25), colour });
    S.fx.push({ kind: "puff", x: ev.x, y: ev.y, t0: now, life: 400 }, { kind: "glow", x: ev.x, y: ev.y, t0: now, life: 420, r: ev.r * 1.6, colour: colour, n: 0.9 });
    // Powder: fire, sparks, smoke and a scorch mark. Frost: flying ice and a pale patch.
    if (ev.f) { emit(SHARD, ev.x, ev.y, 22, "#cfefff", { speed: 6, z: 0.5 }); emit(DUST, ev.x, ev.y, 8, "#dff3ff", { speed: 3 }); stain(ev.x, ev.y, ev.r * 0.7, "#cfe9ff", 9000); }
    else { emit(EMBER, ev.x, ev.y, 22, "#ffb04a", { speed: 3.5, up: 3 }); emit(SPARK, ev.x, ev.y, 16, "#ffe9a8", { speed: 9, z: 0.5 }); emit(DUST, ev.x, ev.y, 12, "#6b5d50", { speed: 4, size: 4, life: 0.8 }); stain(ev.x, ev.y, ev.r * 0.6, "#1c1226"); }
    const mine = Math.hypot(ev.x - S.x, ev.y - S.y);
    jolt((ev.f ? 4 : 8) * (mine < 12 ? 1 : 0.5), Math.atan2(S.y - ev.y, S.x - ev.x));
    if (mine < 8) hitstop(ev.f ? 35 : 60);
    if (ev.f) { synth("frost", 0.5); sfx("ice", 0.8, 0.7); } else { synth("boom", 0.7); sfx("bash", 0.7, 0.5); }
  } else if (ev.k === "die" && ev.prop) {
    // A barrel: its blast is drawn by its own event.
  } else if (ev.k === "die") {
    // Only the treasure imp is said to have got away: the guardian, the Haunt and the Voidnapper leave without a word.
    if (ev.fled) { if (ENEMY_ART[ev.ty]?.sprite === "imp") toast("The imp got away!"); S.fx.push({ kind: "puff", x: ev.x, y: ev.y, t0: now, life: 350 }); sfx("die", 0.4); return; }
    // It does not vanish: it folds up where it stood, slides a little the way it was last hit, and leaves a stain.
    const row = lastRow(ev.e), rc = recoil.get(ev.e), art = ENEMY_ART[ev.ty];
    const boss = !!art && art.r >= 0.8 && ev.ty !== RIFT_TYPE, tone = STAIN_OF[art?.sprite ?? ""] ?? "#4a1d2c";
    if (art?.sprite && ev.ty !== RIFT_TYPE) corpses.push({ ty: ev.ty, x: ev.x, y: ev.y, t0: now, life: boss ? 1100 : 420, flip: row ? Math.cos(row[6]) < 0 : false, zoom: row ? (row[7] & 256 ? 1.7 : row[7] & 128 ? 1.3 : 1) : 1, dx: rc?.dx ?? 0, dy: rc?.dy ?? 0 });
    else S.fx.push({ kind: "puff", x: ev.x, y: ev.y, t0: now, life: 350 });
    stain(ev.x, ev.y + 0.35, (art?.r ?? 0.4) * (boss ? 1.6 : 1.1), tone);
    emit(DUST, ev.x, ev.y + 0.3, boss ? 26 : 6, "#d9cdb8", { speed: boss ? 5 : 2, z: 0.1 });
    emit(SPARK, ev.x, ev.y, boss ? 30 : 4, tone === "#4a1d2c" ? "#ff8a9a" : tone, { speed: boss ? 9 : 4, z: 0.5 });
    if (boss) { jolt(10); hitstop(90); S.fx.push({ kind: "glow", x: ev.x, y: ev.y, t0: now, life: 700, r: 7, colour: "#fff1c4", n: 0.9 }); }
    sfx("die", 0.4);
  } else if (ev.k === "hurt") {
    const [x, y] = where(ev.id);
    S.fx.push({ kind: "num", x, y: y - 1.2, t0: now, life: 800, text: (ev.b ? "Blocked " : "") + ev.n, colour: ev.p ? "#8fe07a" : "#ff6b5a", big: ev.id === S.me && !ev.p });
    if (!ev.p) {
      // Rocked away from the nearest enemy; your own hurt kicks the camera the same way, harder for a big hit.
      const row = S.snaps.at(-1)?.p.get(ev.id);
      let best = 1e9, ex = x, ey = y - 1;
      for (const e of S.snaps.at(-1)?.e.values() ?? []) { const d = Math.hypot(e[2] - x, e[3] - y); if (d < best && e[1] !== BARREL_TYPE && e[1] !== FROST_BARREL_TYPE) { best = d; ex = e[2]; ey = e[3]; } }
      const d = Math.hypot(x - ex, y - ey) || 1, dx = (x - ex) / d, dy = (y - ey) / d;
      recoil.set(ev.id, { t0: now, dx, dy });
      emit(SPARK, x, y, 4, "#ff8a7a", { dir: Math.atan2(dy, dx), spread: 1.6, z: 0.7, speed: 4 });
      if (ev.id === S.me) {
        const big = !!row && ev.n >= row[5] * 0.2;
        S.hurtAt = now; jolt(big ? 8 : 5, Math.atan2(dy, dx)); if (big) hitstop(45); sfx("hurt", 0.7);
        const me = $("#me"); me.classList.remove("hit"); void me.offsetWidth; me.classList.add("hit");
      }
    }
  } else if (ev.k === "dodge" || ev.k === "safe") {
    const [x, y] = where(ev.id);
    S.fx.push({ kind: "num", x, y: y - 1.2, t0: now, life: 700, text: ev.k === "dodge" ? "Dodged" : "Safe", colour: "#9fe6ff" });
  } else if (ev.k === "mend") {
    const [x, y] = where(ev.id);
    S.fx.push({ kind: "num", x, y: y - 1.2, t0: now, life: 800, text: "+" + ev.n, colour: "#7be08a" });
  } else if (ev.k === "cure") {
    const [x, y] = where(ev.id);
    S.fx.push({ kind: "num", x, y: y - 1.4, t0: now, life: 800, text: "Cured", colour: "#7be08a" });
  } else if (ev.k === "burst") {
    S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now, life: 350, r: ev.r, colour: ev.c === 5 ? "#ff7a2a" : ev.c === 4 ? "#ffb04a" : ev.c === 2 ? "#c9a8ff" : "#fff6d6" });
    if (ev.c === 5) {
      // A bomber going off.
      S.fx.push({ kind: "glow", x: ev.x, y: ev.y, t0: now, life: 300, r: ev.r * 1.4, colour: "#ffb04a", n: 0.9 });
      emit(SPARK, ev.x, ev.y, 22, "#ffd23a", { speed: 7, z: 0.5, life: 0.5 }); emit(DUST, ev.x, ev.y, 8, "#5a3a2a", { speed: 3 });
      stain(ev.x, ev.y, 0.9, "#2a1a12", 8000); synth("boom", 0.5);
    }
  } else if (ev.k === "sing") {
    // A void weapon's singularity.
    S.fx.push({ kind: "sing", x: ev.x, y: ev.y, t0: now, life: ev.secs * 1000, r: ev.r });
    synth("blink", 0.3); synth("boom", 0.25);
  } else if (ev.k === "react") {
    // A reaction: one effect on an enemy used up for a burst. Named over the spot, so players learn the pairs.
    const say = (text: string, colour: string) => S.fx.push({ kind: "num", x: ev.x, y: ev.y - 1.3, t0: now, life: 950, text, colour, big: true });
    if (ev.n === "shatter") {
      say("Shatter!", "#bfeaff");
      emit(SHARD, ev.x, ev.y, 26, "#dff5ff", { speed: 7, z: 0.6 }); emit(DUST, ev.x, ev.y, 6, "#dff3ff", { speed: 3 });
      S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now, life: 380, r: ev.r, colour: "#a9e4ff" }, { kind: "glow", x: ev.x, y: ev.y, t0: now, life: 320, r: ev.r * 1.3, colour: "#a9e4ff", n: 0.8 });
      stain(ev.x, ev.y, 0.9, "#cfe9ff", 7000);
      sfx("ice", 0.9, 0.8); sfx("crack", 0.6, 1.4); jolt(5); hitstop(50);
    } else if (ev.n === "snap") {
      say("Short-Circuit!", "#d9c8ff");
      if (ev.pts?.length > 1) S.fx.push({ kind: "arc", x: ev.x, y: ev.y, pts: ev.pts, t0: now, life: 260 });
      emit(SPARK, ev.x, ev.y, 14, "#e6dcff", { speed: 9, z: 0.6 });
      S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now, life: 260, r: ev.r, colour: "#c9a8ff" }, { kind: "glow", x: ev.x, y: ev.y, t0: now, life: 260, r: ev.r, colour: "#b89cff", n: 0.9 });
      synth("blink", 0.35); sfx("hit", 0.5, 1.7); jolt(3);
    } else if (ev.n === "cinder") {
      say("Cinderpop!", "#ffb04a");
      emit(EMBER, ev.x, ev.y, 18, "#ffc04a", { speed: 3, up: 3 }); emit(SPARK, ev.x, ev.y, 8, "#ffe9a8", { speed: 6 });
      S.fx.push({ kind: "glow", x: ev.x, y: ev.y, t0: now, life: 300, r: ev.r * 2, colour: "#ff8a2e", n: 0.9 });
      synth("boom", 0.3); jolt(3);
    } else {
      say("Rupture!", "#ff6b7d");
      emit(SPARK, ev.x, ev.y, 14, "#d6283f", { speed: 5, z: 0.5, life: 0.5 }); emit(DUST, ev.x, ev.y, 5, "#a3283a", { speed: 2 });
      sfx("hit", 0.6, 0.6); jolt(2);
    }
  } else if (ev.k === "phase") {
    S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now, life: 700, r: 6, colour: "#ff5a3c" });
    jolt(8); sfx("smite", 0.8, 0.45);
    toast(ev.n === 3 ? "It is furious!" : "It grows angrier!");
  } else if (ev.k === "bossdead") { S.boss = null; banner("Victory!"); sfx("loot", 0.9, 0.7); }
  else if (ev.k === "cast") {
    const mine = ev.id === S.me;
    if (ev.a === "smite") {
      vfx("bighit", ev.x, ev.y, 4.2, 450, { lift: 0.4 }); vfx("ring", ev.x, ev.y, 2.6, 500, { soft: true });
      S.fx.push({ kind: "bolt", x: ev.x, y: ev.y, t0: now, life: 300 }, { kind: "glow", x: ev.x, y: ev.y, t0: now, life: 320, r: 2.6, colour: "#ffe58a", n: 1 });
      // A shaft of gold comes down with the blow, and the ground rings twice under it.
      S.fx.push({ kind: "pillar", x: ev.x, y: ev.y, t0: now, life: 420, r: 0.9, colour: "255, 226, 120" }, { kind: "ring", x: ev.x, y: ev.y, t0: now, life: 320, r: 1.6, colour: "#fff6d6" }, { kind: "ring", x: ev.x, y: ev.y, t0: now + 90, life: 420, r: 2.6, colour: "#f2b33d" }, { kind: "sparks", x: ev.x, y: ev.y, t0: now, life: 500, r: 2.6, n: 14, colour: "255, 226, 120" });
      emit(SPARK, ev.x, ev.y, 12, "#ffe58a", { speed: 8, z: 0.3 }); emit(DUST, ev.x, ev.y + 0.3, 6, "#d9cdb8", { speed: 3, z: 0.1 });
      jolt(mine ? 5 : 3); if (mine || Math.hypot(ev.x - S.x, ev.y - S.y) < 4) hitstop(mine ? 55 : 30);
      sfx("smite", 0.6);
    }
    else if (ev.a === "aegis") {
      // The dome goes up: a column of light, a ring racing out to its edge, and sparks thrown up all round it.
      const r = 2.4 * (S.areas.get(ev.id) ?? 1);
      vfx("shield", ev.x, ev.y, r * 2.5, 900, { lift: 0.2, loops: 2 });
      sfx("aegis", 0.7); synth("frost", 0.25);
      S.fx.push({ kind: "pillar", x: ev.x, y: ev.y, t0: now, life: 520, r: 1, colour: "170, 215, 255" }, { kind: "ring", x: ev.x, y: ev.y, t0: now, life: 380, r: r * 1.08, colour: "#f2faff" }, { kind: "glow", x: ev.x, y: ev.y, t0: now, life: 480, r: r * 1.6, colour: "#8ec8ff", n: 1 });
      emit(SPARK, ev.x, ev.y, 30, "#e6f4ff", { ring: r * 0.95, speed: 1.5, up: 4, z: 0.1, life: 0.7 });
      emit(DUST, ev.x, ev.y + 0.2, 12, "#cfd8e6", { ring: r * 0.9, speed: 2.5, z: 0.05 });
      jolt(mine ? 4 : 2);
    }
    else if (ev.a === "sanctuary") {
      // Holy ground is laid: a shaft of green light, a ring running out to the edge, and motes thrown up along it.
      const r = 3.5 * (S.areas.get(ev.id) ?? 1);
      vfx("stars", ev.x, ev.y, r * 1.9, 1200, { lift: 0.3 });
      sfx("aegis", 0.6, 1.25); sfx("loot", 0.3, 1.7);
      S.fx.push({ kind: "pillar", x: ev.x, y: ev.y, t0: now, life: 560, r: 1.1, colour: "150, 240, 170" }, { kind: "ring", x: ev.x, y: ev.y, t0: now, life: 420, r: r * 1.05, colour: "#eaffd6" }, { kind: "glow", x: ev.x, y: ev.y, t0: now, life: 520, r: r * 1.5, colour: "#5fd97a", n: 1 });
      emit(SPARK, ev.x, ev.y, 28, "#d4ffd9", { ring: r * 0.95, speed: 1.2, up: 3.5, z: 0.1, life: 0.8 });
      emit(SPARK, ev.x, ev.y, 10, "#ffe58a", { ring: r * 0.5, speed: 1, up: 4, z: 0.1, life: 0.7 });
    }
    else if (ev.a === "palm") {
      // A streak of jade light along the dash, and a burst of it where the palm lands.
      const c = Math.cos(ev.ang), s2 = Math.sin(ev.ang), L = 4;
      S.fx.push({ kind: "cone", x: ev.x, y: ev.y, t0: now, life: 340, a: ev.ang, half: 0.3, r: L + 0.5, colour: "123, 224, 138" });
      for (let i = 0; i <= 8; i++) emit(SPARK, ev.x + (c * L * i) / 8, ev.y + (s2 * L * i) / 8, 2, i % 2 ? "#7be08a" : "#eaffd6", { speed: 1.2, up: 2, life: 0.55, z: 0.4 });
      synth("blink", 0.2);
      setTimeout(() => {
        const [x, y] = ev.id === S.me ? [S.x, S.y] : where(ev.id), t = performance.now();
        vfx("bighit", x, y, 3.6, 420, { lift: 0.3 });
        S.fx.push({ kind: "ring", x, y, t0: t, life: 420, r: 1.9, colour: "#b9ffc4" }, { kind: "glow", x, y, t0: t, life: 480, r: 2.8, colour: "#5fd97a", n: 1 }, { kind: "pillar", x, y, t0: t, life: 380, r: 0.7, colour: "150, 240, 170" });
        emit(SPARK, x, y, 18, "#d4ffd9", { ring: 0.5, speed: 6, z: 0.3, life: 0.5 });
        sfx("loot", 0.35, 1.9);
      }, 280);
    }
    else if (ev.a === "backflip") {
      vfx("speed", ev.x, ev.y, 3.4, 360, { turn: ev.ang ?? 0, lift: 0.4, soft: true });
      // Caltrops thrown down: steel glints and a puff of dust where the Ranger stood.
      emit(SPARK, ev.x, ev.y, 16, "#e6e6f2", { speed: 5, up: 3, z: 0.4, life: 0.45, size: 3 });
      emit(DUST, ev.x, ev.y + 0.2, 8, "#cdbfa8", { speed: 2.5, z: 0.05 });
      sfx("coins", 0.3, 1.8);
    }
    else if (ev.a === "flame" && ev.len !== undefined) fireballFx(ev.x, ev.y, ev.ang, ev.len, mine);
    else if (ev.a === "avatar" || ev.a === "eruption") { if (!mine) ultimateFx(ev.a, ev.x, ev.y, now); }
    else if (ev.a === "focus") { if (!mine) ultimateFx("focus", ev.x, ev.y, now, ev.ang, ev.n); }
    else if (ev.a === "resurrect") { const [x, y] = where(ev.to); ultimateFx("resurrect", x, y, now); }
    else if (ev.a === "bash") { if (!mine) { bashFx(ev.x, ev.y, ev.ang, now, S.areas.get(ev.id) ?? 1); } }
    else if (ev.a === "mend") {
      // A shaft of green light on the one healed, small crosses winding up round them, and a soft glow.
      const [x, y] = where(ev.to);
      vfx("stars", x, y, 3, 800, { lift: 0.6, soft: true });
      S.fx.push({ kind: "pillar", x, y, t0: now, life: 600, r: 0.8, colour: "150, 240, 170" }, { kind: "ring", x, y, t0: now, life: 600, r: 1.5, colour: "#7be08a" }, { kind: "spiral", x, y, t0: now, life: 900, r: 1.2, n: 7, colour: "200, 255, 205", text: "+" }, { kind: "glow", x, y, t0: now, life: 600, r: 2.6, colour: "#5fd97a", n: 0.9 });
      emit(SPARK, x, y, 12, "#d4ffd9", { up: 3, speed: 1.2, life: 0.8, z: 0.3 });
      sfx("loot", 0.6, 1.5);
    }
    else if (ev.a === "blink") {
      vfx("vortex", ev.x, ev.y, 3, 420, { lift: 0.4 });
      setTimeout(() => { const [bx, by] = mine ? [S.x, S.y] : where(ev.id); vfx("vortex", bx, by, 3.6, 480, { lift: 0.4 }); }, 120);
      // Where they left: a thin shaft of violet and a ring closing. Where they land, a moment later: a burst of the same.
      S.fx.push({ kind: "puff", x: ev.x, y: ev.y, t0: now, life: 300 }, { kind: "pillar", x: ev.x, y: ev.y, t0: now, life: 380, r: 0.5, colour: "190, 160, 255" }, { kind: "ring", x: ev.x, y: ev.y, t0: now, life: 320, r: 1.2, colour: "#c9a8ff" });
      emit(SPARK, ev.x, ev.y, 10, "#d9c8ff", { up: 3, speed: 1.5, life: 0.5, z: 0.3 });
      if (!mine) setTimeout(() => { const [x, y] = where(ev.id), t = performance.now(); S.fx.push({ kind: "glow", x, y, t0: t, life: 380, r: 2.4, colour: "#b89cff", n: 1 }, { kind: "ring", x, y, t0: t, life: 320, r: 1.4, colour: "#e6dcff" }); emit(SPARK, x, y, 12, "#e6dcff", { speed: 5, z: 0.4, life: 0.45 }); }, 140);
      synth("blink", mine ? 0.45 : 0.25);
    }
    else if (!mine && (ev.a === "swing" || ev.a === "staff")) meleeFx(ev.id, ev.a, ev.x, ev.y, ev.ang, ev.v, now, !!((S.snaps.at(-1)?.p.get(ev.id)?.[7] ?? 0) & 2));
    else if (!mine && ev.a === "icicle") sfx("ice", 0.25, 1.5);
    else if (!mine && (ev.a === "shot" || ev.a === "venom")) { sfx("swing", 0.25, 1.5); if (ev.a === "venom") venomFx(ev.x, ev.y, ev.ang); }
  } else if (ev.k === "roll") { if (ev.id !== S.me) { sfx("roll", 0.3); const [x, y] = where(ev.id); emit(DUST, x, y + 0.3, 5, "#d9cdb8", { z: 0.05 }); } }
  else if (ev.k === "down") toast(ev.id === S.me ? "You are down! A friend must reach you." : `${name(ev.id)} is down! Stand next to them.`);
  else if (ev.k === "up") {
    sfx("loot", 0.5, 1.4);
    const [x, y] = where(ev.id);
    S.fx.push({ kind: "ring", x, y, t0: now, life: 600, r: 1.6, colour: "#f2b33d" });
    if (ev.id === S.me) toast(ev.why === "feather" ? "Your Phoenix Feather burns up. Back on your feet!" : ev.why === "solo" ? "Your one free revive. Careful now!" : "Back on your feet!");
  } else if (ev.k === "heal") sfx("loot", 0.4, 1.6);
}

// ---------- keys and mouse ----------

const canvas = $<HTMLCanvasElement>("#c");
const ctx = canvas.getContext("2d")!;
let scale = 3;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
}
addEventListener("resize", resize);

const tilePx = () => T * scale;
let camX = 0, camY = 0;
const toScreen = (x: number, y: number): [number, number] => [(x - camX) * tilePx() + canvas.width / 2, (y - camY) * tilePx() + canvas.height / 2];
const toWorld = (sx: number, sy: number): [number, number] => [(sx - canvas.width / 2) / tilePx() + camX, (sy - canvas.height / 2) / tilePx() + camY];
const KEY_SLOT: Record<string, number> = { q: 2, e: 3, r: 4, c: 5 };

addEventListener("keydown", (e) => {
  if ($("#game").hidden || e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === "escape" && !$("#help").hidden) { e.preventDefault(); return openHelp(null); }
  if (k === "escape") { e.preventDefault(); if (S.picking) return openPick(false); if (S.bag) return openBag(false); if (S.shop) return openShop(false); return openMenu(!S.menu); }
  if (S.menu) return;
  if (k === "m") { S.bigMap = !S.bigMap; return; }
  if (k === "escape" && S.bigMap) { S.bigMap = false; return; }
  if (k === " ") { e.preventDefault(); tryRoll(); return; }
  S.keys.add(k);
  if (k in KEY_SLOT) press(KEY_SLOT[k]);
  else if (k === "1") send({ t: "pot", k: "hp" });
  else if (k === "2") send({ t: "pot", k: "mp" });
  else if (k === "f") interact();
  else if (k === "g") special();
  else if (k === "`" || k === "~") openDev();
  else if (k === "i") openBag(!S.bag);
  else if (k === "t") { if (S.floor?.open) send({ t: "recall" }); }
  else if (k === "n") toast(toggleMute() ? "Sound off" : "Sound on");
});
addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  S.keys.delete(k);
  if (k in KEY_SLOT) release(KEY_SLOT[k]);
});
addEventListener("blur", () => { S.keys.clear(); S.bigMap = false; for (const i of [...S.held]) release(i); });
canvas.addEventListener("mousemove", (e) => {
  const dpr = window.devicePixelRatio || 1; S.mouse.x = e.clientX * dpr; S.mouse.y = e.clientY * dpr;
  // Which ability slot is under the mouse, for the pale piece on the mana bar.
  hoverSlot = -1;
  const bar = $("#bar").getBoundingClientRect();
  if (e.clientY >= bar.top - 16 && e.clientX >= bar.left && e.clientX <= bar.right) for (let i = 0; i < 6; i++) { const r = document.getElementById(`s-${i}`)?.getBoundingClientRect(); if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top - 16 && e.clientY <= r.bottom) hoverSlot = i; }
});
canvas.addEventListener("mousedown", (e) => {
  unlockSound();
  if (S.menu) return;
  const dpr = window.devicePixelRatio || 1;
  S.mouse.x = e.clientX * dpr; S.mouse.y = e.clientY * dpr;
  if (e.button === 0) press(0);
  else if (e.button === 2) press(1);
});
addEventListener("mouseup", (e) => { if (e.button === 0) release(0); else if (e.button === 2) release(1); });
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

/** Open or close the Esc menu. Keys and clicks stop reaching your character while it is open. */
// ---------- the story ----------

/** The story, a line at a time. Shown when a run begins; any key or click moves on, and Skip ends it. */
const LORE = [
  "Every ten years, the tower rises from the earth.",
  "Within are many riches, and divine blessings.",
  "Adventurers from around the world enter the tower, hoping to best it and claim the bounties held in its halls.",
  "Fifteen floors stand between the door and the top: the Goblin Keep, the Restless Crypt and the Ember Crown.",
  "This year, you are one of them.",
];
/** The end of a run: "You died" (or the win), how far the party got, and each player's numbers. */
function openOver() {
  const r = S.result, won = r.how === "won";
  const el = $("#over");
  el.className = won ? "won" : "";
  el.innerHTML = `<article class="overpage"><h1 class="title">${won ? "The tower is yours" : S.seats.length > 1 ? "The party fell" : "You died"}</h1>
    <p class="says">${won ? `All ${r.floor} floors climbed in <b>${fmtTime(r.ms)}</b>.` : `The tower keeps you on <b>floor ${r.floor} of ${S.lastFloor}</b>, in ${LEVEL_NAMES[Math.min(2, Math.floor((r.floor - 1) / 5))].replace(/^The /, "the ")}, after ${fmtTime(r.ms)}.`}</p>
    <table><tr><th></th><th>Damage</th><th>Kills</th><th>Healed</th><th>Downs</th><th>Gold</th></tr>
    ${r.players.map((p: any) => `<tr><td>${esc(p.name)}, ${CLASSES[p.cls as ClassId]?.name ?? ""}</td><td>${p.dmg}</td><td>${p.kills}</td><td>${p.healed ?? 0}</td><td>${p.downs}</td><td>${p.gold ?? 0}</td></tr>`).join("")}</table>
    <p class="note">Floors under par: ${r.players[0]?.pars ?? 0}. Seed: ${r.seed ?? ""}.</p>
    <div class="roomline"><button id="over-again" class="btn gold">${won ? "Back to the lobby" : "Try again"}</button><button id="over-quit" class="btn">Main menu</button></div></article>`;
  el.hidden = false;
  sfx(won ? "bell" : "die", 0.9, won ? 1 : 0.5);
  if (won) fanfare(false);
  $("#over-again").onclick = () => { el.hidden = true; };
  $("#over-quit").onclick = leaveRoom;
}

/** Is the story page showing? */
let storyOpen = false;
/** The story has a page of its own. It opens when a climb begins, and from the title screen and the menu. */
function openStory(from: "run" | "menu" | null) {
  storyOpen = from !== null;
  $("#lore").hidden = !storyOpen;
  if (!storyOpen) return;
  $("#lore-text").innerHTML = LORE.map((l, i) => `<p style="--i:${i}">${esc(l)}</p>`).join("");
  $("#lore-next").textContent = from === "run" ? "Enter the tower" : "Back";
  $("#lore").scrollTop = 0;
}

// ---------- how to play ----------

/** How each ability is used, in a few words (the tag) and a sentence. */
const HOW: Record<AbilityId, [string, string]> = {
  swing: ["Arc in front", "Click to swing. It hits every enemy in an arc toward your cursor. Each swing that lands gives 4 mana."],
  bash: ["Arc in front", "Hits every enemy in an arc toward your cursor for part of your armour, shoves them back, stuns them and makes them attack you."],
  aegis: ["Around you", "A dome appears where you stand for 3 seconds. Enemies are pushed out and players inside take no damage. It does not move."],
  smite: ["One target", "A heavy blow on the enemy under your cursor, within reach. With nothing under the cursor, nothing happens and nothing is spent."],
  avatar: ["Around you", "Your ultimate. For 4 seconds you take 90% less damage, everything near must attack you, and you heal for 20%. Use it when the party is in trouble."],
  staff: ["Arc in front", "Click, click, click: a combo of three. The third hit is the strongest and knocks back. Each hit that lands gives 4 mana. Wait too long and the combo starts again."],
  sanctuary: ["Around you", "A circle appears where you stand for 4 seconds. It heals players inside for 20% in all and hurts enemies. Friends must stand in it."],
  mend: ["One target", "Heals the friend under your cursor for 40%, within 8 metres. With no friend under the cursor, it heals you."],
  palm: ["Dash", "You dash toward your cursor. Where the dash ends, you and friends you reach are cured of poison, bleeds, stuns, roots, slows and silences, and enemies are knocked back."],
  resurrect: ["One target", "Your ultimate. Brings a fallen friend back, once on each level of the tower. With nobody down, it heals you to full and you take half damage for 3 seconds."],
  shot: ["Shot", "Click to loose an arrow toward your cursor. It stops at the first enemy or wall. Each arrow that lands gives 4 mana."],
  venom: ["Shot", "An arrow toward your cursor that poisons and slows. Each one adds a stack of poison, so keep them on one enemy."],
  backflip: ["Dash", "You flip away, backwards from your cursor, and leave caltrops where you stood. Enemies that cross them bleed and are crippled: much slower for 2 seconds, bosses excepted. Your next 3 arrows hit harder."],
  traps: ["Around you", "Two traps are set, one each side of you. They arm after half a second and last 12 seconds. Enemies that step on one bleed, three times as fast while they move, and are crippled: much slower for 2 seconds, bosses excepted."],
  focus: ["Charge", "Hold the key to charge for up to 1.5 seconds, then let go to fire. A full charge does more than double. It goes through everything in its line."],
  icicle: ["Shot", "Click to throw an icicle toward your cursor. Each hit slows the enemy by a third for 2 seconds, so the whole party can catch it or get away; five hits on one enemy freeze it. Each hit gives 4 mana."],
  flame: ["Hold", "Hold the key for a cone of fire toward your cursor. Enemies keep burning. It drains mana while held; let go to stop."],
  zap: ["Hold", "Hold the key for a beam toward your cursor. It hits only the first enemy in its line and grows stronger the longer you hold it. Shocked enemies take more damage from everyone."],
  blink: ["Dash", "You vanish and appear up to 6 metres toward your cursor. It passes over enemies and gaps, not walls."],
  eruption: ["At your cursor", "Your ultimate. The blast lands where your cursor is, up to 9 metres away, and leaves lava for 4 seconds."],
  guard: ["On a player", "Point at a friend within 12 metres and press C: they take 40% less damage for 6 seconds. With nobody under your cursor it is cast on you."],
  tonic: ["On a player", "Point at a friend within 12 metres and press C: they run 50% faster and have a 35% chance to dodge any hit, for 5 seconds. With nobody under your cursor you drink it."],
  lifeline: ["Hold on a player", "Point at a friend within 12 metres and hold C: they are healed four times a second and kept free of poison, bleeds, stuns, roots, slows and silences, for as long as you hold it and have mana. With nobody under your cursor it works on you. You walk at half speed while holding it."],
  attune: ["On a player", "Point at a friend within 12 metres and press C: their mana comes back ten times as fast for 8 seconds. With nobody under your cursor it is cast on you."],
};

/** The second help page: how a run goes, and what the things you find are for. Kept in step with the game as it is now. */
const GUIDE: [string, string][] = [
  ["The tower", "Three levels of three floors: the caves of the Goblin Keep, the labyrinth of the Restless Crypt and the halls of the Ember Crown. Each floor is one big map. Each level has its own enemies, and a boss in a hall on its third floor."],
  ["The goal and the lift", "The lift is shut until the floor's goal is done; orange ! marks on the map show where. In the caves: kill three captains. In the labyrinth: pull three levers with F. In the halls: break three seals with F and kill the guards that come. On a boss floor: find the boss's hall and kill the boss. Then everyone stands on the lift. Once anyone has seen the lift, press T to teleport to it, as long as no enemy is after you."],
  ["Keys", "Left mouse: basic attack. Right mouse, Q, E: abilities. R: ultimate. C: your support ability, used on the player under your cursor. Space: dodge roll. 1 and 2: health and mana potion. F: use, talk, open. G: chaos orb or herald key. I: gear, skills, Spell Charm and hero. M: the whole map. T: teleport to the lift."],
  ["Packs", "Enemies wait in packs all over the floor. A pack stands still until it sees you, then all of it comes. Run far enough and it gives up and heals. Some packs are led by an elite that drops a chest. A red ring of runes is a champion's vault: a champion guards a red chest there."],
  ["Enemies to watch", "Violet leapers jump onto you: leave the circle. Teal archers shoot down a thin line. Red bombers run at you fast and blow up: kill them first or get out of the circle. Pink seers send a slow orb that follows you. Ice-blue lancers fire a beam down a long line. Yellow bursters throw four shards as they die. Lime spitters spit slow globs with no warning. One enemy in five is a quick one: washed yellow, with a » over its head, faster and with a shorter warning. An enemy shining gold is a jackpot: its chest is all Legendary. A dodge roll goes through any shot."],
  ["Stuns, roots, silences, bleeds and slows", "Stunned (stars): you cannot move or act. Rooted (a chain at your feet): you cannot walk or roll, but you can attack. Silenced (a crossed mark): only your basic attack works. Bleeding (red drops): you lose health each second. Slowed (a blue ring): you walk slower. Dodge the hit and you dodge the effect. The Monk's Cleansing Palm removes them."],
  ["Bosses", "A boss has three phases and gets faster in each. Every third attack is a mechanic. Crossfire: stand between the lines, then move. Cataclysm: get far away. Stunning Roar: get out of the ring. Grasping Chains: step out of the circle under you. Shared Doom, a blue circle on one of you: bundle up to share the hit. Chain Spark, purple circles on all of you: spread out. Every boss also has a ranged attack of its own. A boss's own warnings are red on the first level, pink on the second and dark purple on the third. Stuns only stagger a boss, and less each time."],
  ["Falling", "A friend can help you up by standing next to you. Left too long, you become a ghost. A Monk's Resurrection raises a ghost. Otherwise the lift brings you back at the next floor for gold: from your own purse first, then shared by the living. If everyone is down, the run is over."],
  ["Chests", "Pack leaders, champions and bosses leave chests. Brown: gold and a potion. Blue: gear. Purple: a Lesser Blessing. Green: a mystery. Red: a champion's gear. Orange: the forge. Pink, and shining: the armoury, a choice of three weapons that each change your basic attack. Gold: the boss. Everyone opens a chest with F and gets their own loot."],
  ["Gear", "You wear headwear, armour, an offhand and a weapon. Gear comes only from chests and shops. Grey is Common, blue Magic, gold Rare, orange Legendary. A Legendary has a power: many change how an attack or an ability works. A Mythic has two powers on one piece. Headwear is always Legendary or Mythic; its powers stand on their own, so they go with anything else you wear. Bosses drop Legendaries and Mythics more often than chests do, and more again when a herald key has made them harder."],
  ["Backpack", "Press I. The backpack holds six pieces you are not wearing. From a chest you can wear a piece, keep it or scrap it for gold. When you put on something new, the old piece goes to the backpack. At a peddler's stall or beside the travelling merchant, a piece sells for three times what scrapping pays. With friends, you can put a piece down for one of them to pick up with F."],
  ["Weapon styles and the forge", "Some Rare weapons make your basic attack in a different way: a Rapier lunges, a Greatsword sweeps wide, a Fan Bow looses four arrows. The card says what it does. A pink armoury chest lets you choose one of three. An orange forge chest gives a reforge: a change to your basic attack that lasts the whole run, stays when you change weapon and adds to the others you have."],
  ["Armour and kinds of damage", "Armour makes every enemy hit do a little less; the gear page shows how much. Most of it comes from body armour and a Crusader's shield. Some gear raises one kind of damage: blade, physical, bleed, poison, cold, fire or lightning. Items only carry kinds their class deals."],
  ["Skills", "Every party level, and every boss beaten, gives each player a skill point. Press I and open Skills. Each ability can be ranked up three times (stronger, but it costs more mana) and can take one of three paths that change how it works. You may spend a point on a rank or on a path, in any order. A path is for the rest of the run. The number on each ability button is its mana cost."],
  ["The Spell Charm", "On floor 1 or floor 3 a Summoner waits in a ring of candles. Pay him 100 gold a player and he calls up the Mad Sorcerer. Kill the Sorcerer and everyone gets a Spell Charm. On the Spell Charm page (press I) you choose one of five things it adds to your ultimate, on top of the ultimate's own path. You choose once for the run."],
  ["Working together", "What one player does to an enemy helps the others. A bleeding enemy freezes twice as fast. A poisoned enemy takes 15% more from swords, staves, arrows and shields. A chilled or frozen enemy takes 20% more from lightning. A burning enemy takes 25% more from poison. A shocked enemy stays stunned longer. A heavy blow on a frozen enemy shatters the ice and chills everything near."],
  ["Shops", "The gatekeeper by the way in on floor 1 sells potions, secret keys and chaos orbs. Every floor after has a peddler, who also sells gear, a Phoenix Feather and a herald key, and will put out new stock for gold. On some floors a travelling merchant in purple sells Legendary gear at a high price; for a quarter of it he will hold a piece until you meet him again. On every floor a Mystic in blue sells a little more reach, speed or lasting for all your abilities; each one costs more than the last."],
  ["Shrines, pools and slot machines", "A shrine makes three offerings for gold or for some of your health; you may take one. Its enchantments are strong but wear off after 5 fights. A red pool fills your health and gives a health potion, a blue one does the same for mana; each player may drink once from each. A slot machine costs gold each spin and can pay gold, potions, an enchantment or, rarely, a Lesser Blessing. A violet royal machine costs four times as much and can pay Legendary gear."],
  ["Lesser Blessings", "Small bonuses that last the whole run. You can hold six. They come from purple chests and some shrines."],
  ["Secret keys, chaos orbs and herald keys", "A secret key opens a teal secret chest: gold and Rare gear or better. A chaos orb: stand at an unopened blue, red or boss chest and press G. One time in four the chest turns to dust; otherwise it gets better. A herald key: press G at the boss's door, before the fight. The boss comes back harder for everyone, its chest pays twice and a secret chest is certain. On Level 3 it also opens the Herald's Vault: choose one of three Mythics."],
  ["Events", "A gold star on the map is an event; start it with F. A challenge stone calls three waves, each led by an elite, for a rich chest. A ring of fire is the same, but outside the ring you burn. A circle to hold: stand in it for 20 seconds in all while enemies keep coming. A crystal: keep it whole for 25 seconds. A cursed chest: rich gear at once, but you take a quarter more damage until the next floor."],
  ["Quests", "A green ? on the map is someone who needs help. Talk with F. A healer wants health potions. Someone lost wants to be led to the lift alive; enemies go for them. A strongbox lies with a pack far from the way in: kill the pack and bring it back. A solo adventurer wants gold and may repay you on a higher level. A hunter wants tusks from elites and champions. Each class has a trial of its own."],
  ["The Giant's Shrine", "On the second floor of each level, a shrine with a red heart, marked ♥ on the map. Pay 50 gold a player and the whole party is taken to a colosseum to fight the Giant. It is harder on each level. Beat it and every player gets 100 gold and a Giant's Heart: walk over yours for half as much health and mana again, for the rest of the run, and faster feet. A portal in the middle takes you back. The fight is optional."],
  ["The Task Master", "On some floors, marked ⚔ on the map. Pay 60 gold a player and choose a test in the colosseum. Test of Might: fight wave after wave together, with a new kind of enemy every third wave; each wave beaten is 50 gold for every player, and it ends when you have all fallen. Test of Skill, for two or more: every player for themselves, and the last one standing wears a crown for the rest of the run. Nobody dies in a test."],
  ["The Wandering Collector", "In some runs he has a small room of his own on floor 1 or 2, marked ✉ on the map. He sells Transmigrate Scrolls for 80 gold; every player needs one of their own. If you all hold one when you stand on the lift after the first boss, you are asked whether to transmigrate. If everyone says yes, the second level is islands under an open sky in place of the labyrinth."],
  ["Jump points and the map", "Near each corner of a floor is a ring of teal runes: press F on it to jump to the opposite corner, as long as no enemy is after you. Ground nobody has been near is dark on the map. Some floors are dark all over: you can only see what is close to you."],
  ["Par time and seeds", "Each floor has a par time, shown under the floor number. Finish under it and everyone gets gold. Every tower has a seed, shown in the menu. Type a seed in the lobby to climb the same tower again."],
  ["Giving to friends", "Press I and open Hero to give a friend gold or a potion."],
];

let helpTab = "";
/** The how-to-play window: a page for each class, and a page for everything you find. */
function openHelp(tab: string | null) {
  $("#help").hidden = tab === null;
  if (tab === null) return;
  helpTab = tab;
  const tabs = [...CLASS_IDS.map((c) => [c, CLASSES[c].name]), ["guide", "The tower and what you find"]];
  let body: string;
  if (tab === "guide") body = `<dl class="guide">${GUIDE.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>`;
  else {
    const cls = tab as ClassId, def = CLASSES[cls];
    body = `<p class="note"><b>${def.name}: ${def.role}.</b> Aim with the mouse; every ability goes toward your cursor. Basic attacks cost nothing and give back 4 mana when they land.</p>` +
      `<ul class="kitlist">${def.kit.map((k, i) => {
        const a = ABILITY[k];
        const cost = [a.how === "hold" ? `${a.drain} mana a second` : a.mana ? `${a.mana} mana` : "No mana", i === 0 ? "" : `${a.cd} s cooldown`].filter(Boolean).join(", ");
        return `<li><span class="slot static${i === 4 ? " ult" : ""}"><svg viewBox="0 0 24 24"><path d="${ICON[k]}"/></svg><kbd>${KEYS[i]}</kbd></span><div><b>${a.name}</b> <em class="tag">${HOW[k][0]}</em> <small>${cost}</small><p class="howto">${HOW[k][1]}</p></div></li>`;
      }).join("")}</ul>` +
      `<p class="note">Space is a dodge roll: nothing can hit you during it. Coloured shapes on the floor are attacks about to land. Press I and open Skills to rank an ability up or choose a path for it.</p>`;
  }
  $("#help-body").innerHTML = `<div class="tabs">${tabs.map(([id, name]) => `<button class="btn${id === tab ? " gold" : ""}" data-tab="${id}">${name}</button>`).join("")}</div>${body}`;
  for (const b of document.querySelectorAll<HTMLElement>("#help [data-tab]")) b.onclick = () => openHelp(b.dataset.tab!);
}

function openMenu(open: boolean) {
  S.menu = open;
  S.keys.clear(); S.bigMap = false;
  for (const i of [...S.held]) release(i);
  $("#menu").hidden = !open;
  $("#menu-end").textContent = "End the run for everyone";
  $("#menu-sound").textContent = isMuted() ? "Sound: off" : "Sound: on";
  $("#menu-seed").textContent = S.seed ? `This tower's seed is ${S.seed}. Type it in the lobby to climb the same tower again.` : "";
  $("#menu-alone").hidden = S.seats.length > 1;
  $("#menu-party").hidden = S.seats.length <= 1;
  $("#menu-end").hidden = S.seats.length <= 1;
  $("#menu-keys").innerHTML = `<ul class="keys">${keyList()}</ul>`;
  if (open) $("#menu-resume").focus();
}

/** Give up your place in the room and go back to the main menu. */
function leaveRoom() {
  send({ t: "leave" });
  store.set("tower:token:" + S.code, "");
  S.ws = null;
  setTimeout(() => (location.href = "/tower/"), 120);
}

// ---------- shops ----------

const SHOP_ITEMS: Record<string, { name: string; text: string; icon: string }> = {
  hp: { name: "Health potion", text: "Heals 50%. Key 1.", icon: "flask red" },
  mp: { name: "Mana potion", text: "Restores half your mana. Key 2.", icon: "flask blue" },
  feather: { name: "Phoenix Feather", text: "Gets you back up once, by itself.", icon: "flask yellow" },
  key: { name: "Secret Key", text: "Opens a locked secret chest: gold and a pick of Rare gear or better.", icon: "pix:key" },
  orb: { name: "Chaos Orb", text: "Press G at an unopened gear or boss chest. It may turn to dust, or come out far better.", icon: "pix:orb" },
  herald: { name: "Herald Key", text: "Press G at the boss's door. A harder boss for everyone, and a much better reward.", icon: "pix:herald" },
};

/** Small pictures drawn here, a pixel at a time: the secret key, the herald key and the chaos orb's gem. One letter is one colour. */
const PIX: Record<string, { rows: string[]; ink: Record<string, string> }> = {
  key: { ink: { o: "#3a2a12", Y: "#f2b33d", L: "#ffe58a", D: "#b9791c" }, rows: [
    "................", ".....oooooo.....", "....oLLYYYYo....", "...oLYooooYDo...", "...oYo....oDo...", "...oYo....oDo...", "...oYYooooYDo...", "....oYYYYDDo....",
    ".....ooYDoo.....", "......oYDo......", "......oYDo......", "......oYDooo....", "......oYDYDo....", "......oYDooo....", "......oYDYDo....", ".......ooooo....",
  ] },
  herald: { ink: { o: "#3a1220", Y: "#e0455c", L: "#ff9db0", D: "#9c1f3a", G: "#f2b33d" }, rows: [
    "...o...oo...o...", "..oGo.oGGo.oGo..", "..oGGoGGGGoGGo..", "..oGGGGGGGGGGo..", "...oLYYYYYYDo...", "...oYo....oDo...", "...oYYooooYDo...", "....oYYYYDDo....",
    ".....ooYDoo.....", "......oYDo......", "......oYDo......", "....oooYDo......", "....oDYYDo......", "....oooYDo......", "....oDYYDo......", "....ooooo.......",
  ] },
  orb: { ink: { o: "#2a1440", M: "#a45cff", L: "#d9b8ff", W: "#ffffff", D: "#6a2fc0" }, rows: [
    "................", "....oooooooo....", "...oLLLMMMDDo...", "..oLWLLMMMMDDo..", ".oLWLLMMMMMMDDo.", ".oooooooooooooo.", ".oLLLMMMMMMDDDo.", ".oLLMMMMMMMDDDo.",
    "..oLLMMMMMMDDo..", "...oLMMMMMDDo...", "....oLMMMMDo....", ".....oMMMDo.....", "......oMDo......", ".......oo.......", "................", "................",
  ] },
};
// The pickaxe, a crate of new stock, and a lump of ore.
PIX.pick = { ink: { o: "#2b1d3a", S: "#9fa3bb", L: "#e6e6f2", H: "#a8642a" }, rows: [
    "................", "....ooooooo.....", "...oLLLSSSSo....", "..oLSSoooSSSo...", "..oSo...oHSSo...", "...o...oHHoSSo..", "......oHHo.oSo..", ".....oHHo..oSo..",
    "....oHHo....o...", "...oHHo.........", "..oHHo..........", ".oHHo...........", ".oHo............", "..o.............", "................", "................",
  ] };
PIX.crate = { ink: { o: "#3a2412", B: "#c98a45", L: "#e8b878", D: "#8a5524" }, rows: [
    "................", ".oooooooooooooo.", ".oLLLLLLLLLLLLo.", ".oBooooooooooBo.", ".oBoDBBBBBBDoBo.", ".oBoBDBBBBDBoBo.", ".oBoBBDBBDBBoBo.", ".oBoBBBDDBBBoBo.",
    ".oBoBBBDDBBBoBo.", ".oBoBBDBBDBBoBo.", ".oBoBDBBBBDBoBo.", ".oBoDBBBBBBDoBo.", ".oBooooooooooBo.", ".oBBBBBBBBBBBBo.", ".oooooooooooooo.", "................",
  ] };
PIX.ore = { ink: { o: "#2b1d3a", G: "#8d8577", D: "#5f584e", C: "#3aa0e6", c: "#3aa0e6", W: "#d6f0ff" }, rows: [
    "................", "................", "......oooo......", "....ooGGGGoo....", "...oGGCGGGGGo...", "..oGGCWGGGcGGo..", "..oGGCGGGcWGGo..", ".oGGGGGGGGcGGGo.",
    ".oGDGGCGGGGGGDo.", ".oGDGCWGGGGGDDo.", ".oDDGGCGGGDDDDo.", "..oDDDDDDDDDDo..", "...oooooooooo...", "................", "................", "................",
  ] };
const pixUrl = new Map<string, string>();
/** The picture as a small square of page, `size` pixels wide. */
function pixHtml(id: string, size: number): string {
  let url = pixUrl.get(id);
  if (!url) {
    const c = document.createElement("canvas"); c.width = c.height = 16;
    const g = c.getContext("2d")!, art = PIX[id];
    art.rows.forEach((row, y) => [...row].forEach((ch, x) => { if (art.ink[ch]) { g.fillStyle = art.ink[ch]; g.fillRect(x, y, 1, 1); } }));
    pixUrl.set(id, (url = c.toDataURL()));
  }
  return `<span class="pix" style="width:${size}px;height:${size}px;background-image:url(${url})"></span>`;
}
/** A shop row's picture: a potion from the sprite sheet, or one of the drawn pictures. */
const iconHtml = (icon: string) => (icon.startsWith("pix:") ? pixHtml(icon.slice(4), 48) : `<span class="${icon}"></span>`);

function nearMystic() {
  const at = S.floor?.open?.mystic;
  return !!at && Math.hypot(S.x - at.x, S.y - at.y) < 2.6 && myRow()?.[6] === 0;
}

function nearMerchant() {
  const at = S.floor?.open?.merchant;
  return !!at && Math.hypot(S.x - at.x, S.y - at.y) < 2.6 && myRow()?.[6] === 0;
}
function nearShop() {
  const shop = S.floor?.shop;
  return !!shop && Math.hypot(S.x - shop.x, S.y - shop.y) < 2.6 && myRow()?.[6] === 0;
}

function nearShrine() {
  const at = S.floor?.shrine;
  return !!at && Math.hypot(S.x - at.x, S.y - at.y) < SHRINE.reach && myRow()?.[6] === 0;
}

let blessHtml = "", carryHtml = "";

function nearSlots() { return !!slotsHere(); }

function openShop(open: boolean) {
  S.shop = open && (nearShop() || nearShrine() || nearMerchant() || nearMystic() || nearTasker());
  $("#shop").hidden = !S.shop;
  if (S.shop) renderShop();
}

let shopHtml = "";
function renderShop() {
  const shop = S.floor?.shop, you = S.you;
  if (you && !nearShop() && !nearMerchant() && !nearMystic() && nearTasker()) {
    // The Task Master: one fee for the party, and a choice of two tests.
    const price = TASK.gold * S.seats.length, purse = S.seats.length > 1 ? "from the party's purses" : "";
    const swords = "M5 4l12 12 M17 4L5 16 M4 19l3-3 M18 19l-3-3", fist = "M7 11V7a2 2 0 014 0v3 M11 10V6a2 2 0 014 0v5 M15 11V8a2 2 0 014 0v6a6 6 0 01-6 6h-1a6 6 0 01-5-3l-3-5a2 2 0 013-2l2 2";
    const html = `<h2>The Task Master</h2><p class="note">Pay ${price} gold ${purse} and choose a test. You go to the colosseum at once. You have <b>${you.gold} gold</b>.</p>` +
      `<button class="btn buy" data-item="task:might"><span class="rune"><svg viewBox="0 0 24 24"><path d="${fist}"/></svg></span><span><b>Test of Might</b><small>Fight wave after wave together. Every wave beaten is ${TASK.prize} more gold each. It ends when you all fall.</small></span><em>${price}</em></button>` +
      `<button class="btn buy" data-item="task:skill" ${S.seats.length < 2 ? "disabled" : ""}><span class="rune"><svg viewBox="0 0 24 24"><path d="${swords}"/></svg></span><span><b>Test of Skill</b><small>${S.seats.length < 2 ? "Needs two or more players." : "Every player for themselves. The last one standing wears a crown for the rest of the run."}</small></span><em>${price}</em></button>` +
      `<p class="note">Nobody dies in a test. Walk away or press F to close.</p>`;
    if (html === shopHtml) return;
    $("#shop").innerHTML = shopHtml = html;
    for (const b of document.querySelectorAll<HTMLElement>("#shop .buy")) b.onclick = () => { send({ t: "buy", item: b.dataset.item }); sfx("page", 0.7); openShop(false); };
    return;
  }
  if (you && !nearShop() && !nearMerchant() && nearMystic()) {
    // The Mystic: wider, quicker or longer abilities, as often as you can pay. Each one costs more than the last.
    const have = S.ups.area + S.ups.cd + S.ups.dur, price = mysticPrice(S.tier, have);
    const glyph: Record<UpId, string> = { area: "M12 12m-9 0a9 9 0 1018 0 9 9 0 10-18 0 M12 12m-4 0a4 4 0 108 0 4 4 0 10-8 0", cd: "M12 3a9 9 0 109 9 M12 7v5l3.5 2 M17 3h4v4", dur: "M7 3h10 M7 21h10 M8 3c0 5 8 5 8 9s-8 4-8 9 M16 3c0 5-8 5-8 9s8 4 8 9" };
    const html = `<h2>The Mystic</h2><p class="note">A little more from every ability you have. You have <b>${you.gold} gold</b>.</p>` +
      (Object.keys(UPS) as UpId[]).map((up) => `<button class="btn buy" data-item="mystic:${up}" ${you.gold < price ? "disabled" : ""}><span class="rune"><svg viewBox="0 0 24 24"><path d="${glyph[up]}"/></svg></span><span><b>${UPS[up].name.replace(" Spells", "")}</b><small>${UPS[up].text} You have +${S.ups[up] * UP_STEP}%.</small></span><em>${price}</em></button>`).join("") +
      `<p class="note">Each one costs more than the last. Walk away or press F to close.</p>`;
    if (html === shopHtml) return;
    $("#shop").innerHTML = shopHtml = html;
    for (const b of document.querySelectorAll<HTMLElement>("#shop .buy")) b.onclick = () => { send({ t: "buy", item: b.dataset.item }); sfx("page", 0.7); };
    return;
  }
  if (you && !nearShop() && nearMerchant()) {
    // The travelling merchant: Legendary gear, dear. A piece can be held for the next meeting.
    const html = `<h2>The merchant</h2><p class="note">Rare things, for those who can pay. You have <b>${you.gold} gold</b>.</p>` +
      S.wares.map((w, i) => {
        const fee = Math.round(w.price * MERCHANT.hold), owe = w.price - w.paid;
        return `<div class="ware"><button class="btn buy gearbuy" data-item="ware:${i}" ${w.sold || you.gold < owe ? "disabled" : ""}><span class="lootcard r${w.item.rarity}">${itemCard(w.item, true)}</span><em>${w.sold ? "Sold" : owe}</em></button>` +
          (w.sold ? "" : w.paid ? `<small class="held">Held for you. ${w.paid} gold paid, ${owe} to go.</small>` : `<button class="btn buy hold" data-item="hold:${i}" ${you.gold < fee ? "disabled" : ""}>Hold it for me: ${fee} gold now, off the price later</button>`) + `</div>`;
      }).join("") + (() => { const price = rerollPrice(S.tier, (you as any).rr ?? 0); return `<button class="btn buy" data-item="wares:new" ${you.gold < price ? "disabled" : ""}>${pixHtml("crate", 48)}<span><b>Show me other wares</b><small>Three new pieces. What is held for you stays.</small></span><em>${price}</em></button>`; })() +
      `<p class="note">What is not held will be gone when you next meet. Walk away or press F to close.</p>`;
    if (html === shopHtml) return;
    $("#shop").innerHTML = shopHtml = html;
    for (const b of document.querySelectorAll<HTMLElement>("#shop .buy")) b.onclick = () => send({ t: "buy", item: b.dataset.item });
    return;
  }
  if (you && !nearShop() && nearShrine()) {
    // The shrine: three offerings, and each player may make one.
    const me = myRow();
    const html = `<h2>The shrine</h2><p class="note">${you.shr ? "The shrine has taken your offering. It is quiet now." : `Make one offering. You have <b>${you.gold} gold</b>.`}</p>` +
      S.offers.map((o, i) => {
        const blood = me ? Math.round((me[5] * o.price) / 100) : 0;
        const cant = you.shr || (o.pay === "gold" ? you.gold < o.price : !me || me[4] <= blood) || (o.what === "sigil" && S.sigils.length >= SIGIL_MAX);
        const [name, text] = o.what === "sigil" ? ["A Lesser Blessing", "Choose one of three. It lasts the whole run."] : [BLESSINGS[o.what].name, `${BLESSINGS[o.what].text} for your next 5 fights.`];
        return `<button class="btn buy" data-item="shrine:${i}" ${cant ? "disabled" : ""}><span class="flask ${o.pay === "gold" ? "yellow" : "red"}"></span><span><b>${name}</b><small>${text}</small></span><em>${o.pay === "gold" ? o.price : `${blood} health`}</em></button>`;
      }).join("") + `<p class="note">Walk away or press F to close.</p>`;
    if (html === shopHtml) return;
    $("#shop").innerHTML = shopHtml = html;
    for (const b of document.querySelectorAll<HTMLElement>("#shop .buy")) b.onclick = () => send({ t: "buy", item: b.dataset.item });
    return;
  }
  if (!shop || !you) return;
  const have: Record<string, string> = { hp: `${you.pot}/${POTION.max}`, mp: `${you.mpot}/${POTION.max}`, feather: you.feather ? "1/1" : "0/1", key: `${you.keys ?? 0}/${CARRY.key}`, orb: `${you.orbs ?? 0}/${CARRY.orb}`, herald: `${you.hkeys ?? 0}/${CARRY.herald}` };
  const html = `<h2>${shop.kind === "peddler" ? "The peddler" : "The gatekeeper's stall"}</h2><p class="note">You have <b>${you.gold} gold</b>.</p>` +
    Object.entries(SHOP[shop.kind]).map(([item, price]) => {
      const it = SHOP_ITEMS[item];
      return `<button class="btn buy" data-item="${item}" ${you.gold < price ? "disabled" : ""}>${iconHtml(it.icon)}<span><b>${it.name}</b><small>${it.text} You carry ${have[item]}.</small></span><em>${price}</em></button>`;
    }).join("") +
    (shop.kind === "peddler" ? "" + (Object.keys(SERVICES) as ServiceId[]).map((id) => {
      const price = servicePrice(id, S.tier, (you as any).svc?.[id] ?? 0);
      return `<button class="btn buy" data-item="svc:${id}" ${you.gold < price ? "disabled" : ""}>${pixHtml("crate", 48)}<span><b>${SERVICES[id].name}</b><small>${SERVICES[id].text}</small></span><em>${price}</em></button>`;
    }).join("") : "") +
    (shop.kind === "peddler" ? `<button class="btn buy" data-item="pick" ${(you as any).pick || you.gold < HAP.vein.pick ? "disabled" : ""}>${pixHtml("pick", 48)}<span><b>Pickaxe</b><small>${(you as any).pick ? "You have one." : "For veins of ore."}</small></span><em>${(you as any).pick ? "Owned" : HAP.vein.pick}</em></button>` : "") +
    (shop.kind === "peddler" && (you as any).ore > 0 ? `<button class="btn buy" data-item="ore">${pixHtml("ore", 48)}<span><b>Sell your ore</b><small>You carry ${(you as any).ore}.</small></span><em>+${(you as any).ore * (HAP.vein.value + HAP.vein.valuePerTier * S.tier)}</em></button>` : "") +
    S.stock.map((o, i) => `<button class="btn buy gearbuy" data-item="gear:${i}" ${o.sold || you.gold < o.price ? "disabled" : ""}><span class="lootcard r${o.item.rarity}">${itemCard(o.item, true)}</span><em>${o.sold ? "Sold" : o.price}</em></button>`).join("") +
    `<p class="note">Walk away or press F to close.</p>`;
  if (html === shopHtml) return;
  $("#shop").innerHTML = shopHtml = html;
  for (const b of document.querySelectorAll<HTMLElement>("#shop .buy")) b.onclick = () => send({ t: "buy", item: b.dataset.item });
}

/** The F key: trade if a shopkeeper is close, otherwise open a chest. */
/** Does my worn gear carry this Legendary? */
const wearing = (id: string) => Object.values(S.gear).some((it) => it?.legend === id || it?.legend2 === id);
/** Things that circle a player for a while (the Orrery's orbs, the Halo's hammers, a ring of icicles): keyed by player and kind. */
const orbiters = new Map<string, { id: string; until: number; n: number; c: string; r: number; key: string }>();
/** Seconds to charge a full Focus Shot: Quickdraw makes it faster. */
const focusSecs = () => FOCUS.charge / (wearing("quickdraw") ? POWER.focusFast : 1) / (S.you?.charm === "snap" ? CHARM.snap.charge : 1);

/** An unopened chest a chaos orb would work on, if I am standing at one. */
function orbTarget(): boolean {
  const c = nearChest();
  if (c && !S.opened.has(c.id) && (c.kd === "gear" || c.kd === "champion")) return true;
  const b = S.floor?.bossChest;
  return !!b && near2(b) && !S.you?.bchest && S.rooms[b.room] !== 3 && (!S.floor?.open || S.rooms[S.floor.boss!.room] === 2);
}
/** Am I at the boss's door, with the boss still asleep and no herald called yet? */
function heraldSpot(): boolean {
  const f = S.floor;
  if (!f?.boss || S.herald || S.rooms[f.boss.room] !== 0) return false;
  return doorsInto(f, f.boss.room).some((d) => Math.hypot(S.x - d.x, S.y - d.y) <= 6);
}
/** The drop I am standing on, if any. */
function nearDrop() {
  for (const [id, d] of S.drops) if (near2(d, 1.5)) return { id, ...d };
  return null;
}

/** G: use a chaos orb on the chest in front of you, or a herald key at the boss's door. */
function special() {
  const you = S.you;
  if (!you || myRow()?.[6] !== 0) return;
  if ((you.orbs ?? 0) > 0 && orbTarget()) return void send({ t: "orb" });
  if ((you.hkeys ?? 0) > 0 && heraldSpot()) return void send({ t: "herald" });
  if ((you.orbs ?? 0) > 0) toast("Stand at an unopened gear chest or boss chest to use a chaos orb");
  else if ((you.hkeys ?? 0) > 0) toast("Use the herald key at the boss's door");
}

function interact() {
  if (S.shop) return openShop(false);
  if (S.talking) return openQuest(false);
  if (nearQuest() && !fighting()) return openQuest(true);
  // Gear a friend put down comes first, even beside a shop.
  if (nearDrop() && !fighting()) return void send({ t: "act" });
  if (nearShop() || nearShrine() || nearMerchant() || nearMystic() || nearTasker()) return openShop(true);
  if (nearSlots()) return void send({ t: "buy", item: "spin" });
  if (nearSummoner()) return void send({ t: "buy", item: "conjure" });
  if (nearGiantShrine() || nearGiantPortal()) return void send({ t: "buy", item: "giant" });
  if (nearCollector()) return void send({ t: "buy", item: "scroll" });
  // A chest you have opened but not chosen from opens again.
  if (S.pending.some((x) => x.what !== "level") && !fighting() && (nearChest() || near2(S.floor?.bossChest) || near2(S.floor?.chest) || near2(S.floor?.hidden))) return openPick(true);
  send({ t: "act" });
}

// ---------- rewards and gear ----------

const near2 = (o: { x: number; y: number } | null | undefined, d = 1.8) => !!o && Math.hypot(S.x - o.x, S.y - o.y) < d;
/** The reward chest you are standing at, if any. */
function nearChest() {
  for (const [id, c] of S.chests) if (near2(c)) return { id, ...c };
  return null;
}

const RARITY_COLOUR = ["#6b5d50", "#2f5fc4", "#a8770a", "#d9541f"];

/** A small picture for each gear slot: a sword, a shield, a tunic. */
const SLOT_ICON: Record<Slot, string> = {
  weapon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 3l2 2-9 10-3-3zM8 13l3 3-2 2-1-1-3 3-2-2 3-3-1-1z"/></svg>',
  offhand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V5z"/></svg>',
  armour: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3l4 2 4-2 5 4-3 4-2-1v11H8V10l-2 1-3-4z"/></svg>',
  helm: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 20V11a6 6 0 0112 0v9h-4v-6h-4v6zM11 2h2v3h-2z"/></svg>',
};
/** Headwear, as small pictures: one for each shape a piece can have (HELM.shape). The item's colour fills the shape; holes are cut where two outlines cross. */
const HELM_ICON: Record<string, string> = {
  helm: "M6 20V11a6 6 0 0112 0v9h-4v-6h-4v6zM11 2h2v3h-2z",
  visor: "M5 12a7 7 0 0114 0v3l-4 6H9l-4-6zM7 11h10v2H7zM11 15h2v4h-2z",
  horned: "M7 20v-8a5 5 0 0110 0v8h-3v-5h-4v5zM2 3c0 5 2 8 5 9l1-2C6 9 4 7 4 3zM22 3c0 5-2 8-5 9l-1-2c2-1 4-3 4-7z",
  crown: "M3 7l4 5 5-8 5 8 4-5-2 13H5zM7 16h10v2H7z",
  circlet: "M3 11c3-3 6-4 9-4s6 1 9 4l-2 6c-2-2-4-3-7-3s-5 1-7 3zM12 2l2 3-2 3-2-3z",
  crest: "M6 21v-8a6 6 0 0112 0v8h-4v-5h-4v5zM11 7c0-4 3-6 8-6-1 2-2 3-2 6 0 2 1 3 2 5-3 0-4-2-5-4z",
  hood: "M12 2c5 0 8 4 8 10v9h-4c1-5-1-9-4-9s-5 4-4 9H4v-9C4 6 7 2 12 2z",
  cap: "M5 13a7 7 0 0114 0v2H5zM2 16h20v3H2zM11 3h2v3h-2z",
  mask: "M4 6c5-2 11-2 16 0v6c0 5-4 8-8 10-4-2-8-5-8-10zM7 10h4v3H7zM13 10h4v3h-4zM11 16h2v3h-2z",
  halo: "M12 2c5 0 9 1.3 9 3.5S17 9 12 9 3 7.700 3 5.500 7 2 12 2zM12 4c-3 0-5 .7-5 1.500S9 7 12 7s5-.7 5-1.500S15 4 12 4zM8 14a4 4 0 018 0v7H8z",
  hat: "M8 14l2-11h4l2 11zM1 15h22v3H1zM9 10h6v2H9z",
};
/** Each class's own offhand and armour, as small pictures: the item's colour fills the shape. */
const GEAR_ICON: Record<string, string> = {
  "crusader:offhand": "M12 2l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V5z",
  "monk:offhand": "M12 3a2 2 0 110 4 2 2 0 010-4zM6 8a2 2 0 110 4 2 2 0 010-4zm12 0a2 2 0 110 4 2 2 0 010-4zM7 14a2 2 0 110 4 2 2 0 010-4zm10 0a2 2 0 110 4 2 2 0 010-4zm-5 3a2 2 0 110 4 2 2 0 010-4z",
  "ranger:offhand": "M8 8h8l-1 13H9zM9 2l1 5H8zM12 1l1 6h-2zM15 2l1 5h-2z",
  "wizard:offhand": "M4 4h7v16H4zM13 4h7v16h-7zM6 7h3v1H6zM15 7h3v1h-3zM6 10h3v1H6zM15 10h3v1h-3z",
  "crusader:armour": "M8 3l4 2 4-2 5 4-3 4-2-1v11H8V10l-2 1-3-4zM10 12h4v2h-4zM10 16h4v2h-4z",
  "monk:armour": "M9 3h6l4 6-3 2v10H8V11L5 9zM11 12h2v9h-2z",
  "ranger:armour": "M8 3l4 3 4-3 4 5-3 3v10H7V11L4 8zM9 14h6v1H9z",
  "wizard:armour": "M9 2h6l1 5 4 14H4L8 7zM11 9h2v2h-2zM11 13h2v2h-2z",
};
/** The picture for an offhand or a piece of armour: the wearer's class decides the shape. */
function gearIcon(it: Item): string {
  if (it.slot === "helm") return `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fillart" fill-rule="evenodd" d="${HELM_ICON[HELM.shape[it.legend ?? ""] ?? "helm"] ?? HELM_ICON.helm}"/></svg>`;
  const d = GEAR_ICON[`${S.cls}:${it.slot}`];
  return d ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fillart" d="${d}"/></svg>` : SLOT_ICON[it.slot];
}
const num = (n: number) => String(Math.round(n * 10) / 10);

/**
 * One piece of gear as a card: a ribbon in its rarity's colour, its numbers, and what its powers do.
 * With `compare`, each number shows how it differs from what you wear in that slot: better in green, worse in red.
 */
function itemCard(it: Item, compare: boolean) {
  const old = compare ? S.gear[it.slot] : undefined;
  const was = new Map<string, number>(old?.stats ?? []);
  const rows = it.stats.map(([k, v]) => {
    const d = Math.round((v - (was.get(k) ?? 0)) * 10) / 10;
    was.delete(k);
    const mark = !old ? "" : d > 0 ? `<i class="up">▲ ${num(d)}</i>` : d < 0 ? `<i class="down">▼ ${num(-d)}</i>` : `<i class="same">same</i>`;
    return `<li><span>${esc(statLine(k, v))}</span>${mark}</li>`;
  });
  for (const [k, v] of was) rows.push(`<li class="lost"><span>${esc(statLine(k as keyof Stats, v))}</span><i class="down">lost</i></li>`);
  const legends = [it.legend, it.legend2].map((id) => LEGENDS.find((l) => l.id === id)).filter((l) => !!l);
  const powers = legends.filter((l) => l!.text).map((l, i) => `<p class="power${i ? " second" : ""}">${esc(l!.text!)}</p>`).join("");
  // A weapon's style: what it does to your basic attack.
  const style = it.art ? `<p class="power style"><b>${esc(ARTS[it.art].name)}.</b> ${esc(ARTS[it.art].text)}</p>` : "";
  const oldPower = old ? [old.art ? `${ARTS[old.art].name} style.` : "", ...[old.legend, old.legend2].map((id) => LEGENDS.find((l) => l.id === id)?.text)].filter(Boolean).join(" ") : "";
  // A weapon shows its own picture; an offhand or armour shows its slot's.
  const hueOf = it.rarity >= 1 ? [0, 35, 80, 140, 190, 250, 300][styleOf(it) % 7] : 0;
  const art = it.look ? spriteHtml(it.look, 30).replace('style="', `style="filter:hue-rotate(${weaponStyle(lookOf(it)).hue}deg);`) : "";
  return `<header><span class="sloticon${art ? " art" : ""}"${art ? "" : ` style="--tint:hsl(${(210 + hueOf) % 360} 55% ${it.rarity >= 1 ? 52 : 60}%)"`}>${art || gearIcon(it)}</span><span>${it.legend2 ? "Mythic" : RARITY[it.rarity]} ${it.slot}</span></header>
    <b class="name">${esc(it.name)}</b>
    <ul class="stats">${rows.join("")}</ul>${style}${powers}
    ${legends[0] ? `<ul class="stats"><li>${esc(tagLine(legends[0].tag))}</li></ul>` : ""}
    ${compare ? `<small class="old">${old ? `Replaces <b style="color:${RARITY_COLOUR[old.rarity]}">${esc(old.name)}</b>${oldPower ? `. You lose: ${esc(oldPower)}` : ""}` : "Nothing worn in this slot yet"}</small>` : ""}`;
}

/** Finding a Legendary: a fanfare, a flash, a beam of light where you stand, and its name across the screen. */
function celebrate(name: string, mythic: boolean) {
  fanfare(mythic);
  const now = performance.now();
  S.flash = { t0: now, colour: mythic ? "#b06cff" : "#f2b33d" };
  jolt(mythic ? 9 : 6);
  S.beam = { x: S.x, y: S.y, t0: now, my: mythic };
  S.fx.push({ kind: "glow", x: S.x, y: S.y, t0: now, life: 1400, r: 6, colour: mythic ? "#b06cff" : "#f2b33d", n: 1 });
  emit(EMBER, S.x, S.y, 44, mythic ? "#d9b8ff" : "#ffd65a", { speed: 4, up: 4, life: 1.4, ring: 0.4 });
  emit(SPARK, S.x, S.y, 20, "#fff6d6", { speed: 9, z: 0.5 });
  for (let i = 0; i < 3; i++) S.fx.push({ kind: "ring", x: S.x, y: S.y, t0: now + i * 180, life: 900, r: 2.5 + i * 1.5, colour: mythic ? "#b06cff" : "#f2b33d" });
  const el = $("#fanfare");
  const sparks = Array.from({ length: 28 }, (_, i) => `<i style="--a:${Math.round((i / 28) * 360 + Math.random() * 10)}deg;--d:${Math.round(180 + Math.random() * 260)}px;--t:${Math.round(Math.random() * 250)}ms"></i>`).join("");
  el.className = mythic ? "mythic" : "";
  el.innerHTML = `<div class="burst">${sparks}</div><b>${mythic ? "Mythic!" : "Legendary!"}</b><small>${esc(name)}</small>`;
  el.hidden = false;
  void el.offsetWidth;
  el.classList.add("go");
  clearTimeout(celebrate.timer);
  celebrate.timer = window.setTimeout(() => { el.hidden = true; }, 2200);
}
celebrate.timer = 0;

/** Are you standing by this floor's quest giver? (An escort who has left with you is no longer there.) */
const nearQuest = () => !!S.quest && !(S.quest.kind === "escort" && S.quest.accepted) && Math.hypot(S.x - S.quest.x, S.y - S.quest.y) <= QUEST.reach;

/** The quest giver's window: what they say, how far along you are, and the one thing you can do. */
function openQuest(open: boolean) {
  S.talking = open && !!S.quest;
  $("#quest").hidden = !S.talking;
  if (S.talking) { openPick(false); openBag(false); sfx("page", 0.6); renderQuest(); }
}

function renderQuest() {
  const q = S.quest;
  if (!q) return openQuest(false);
  const who = questWho(q);
  const say = questSay(q, S.questRun, S.floorNo, { gold: S.you?.gold ?? 0, potions: S.you?.pot ?? 0, monk: S.seats.some((s) => s.cls === "monk"), classes: S.seats.map((s) => s.cls) });
  const why = !say.button || say.ok ? "" : q.kind === "potions" ? "You have no health potion." : q.kind === "adventurer" ? "You do not have the gold." : q.kind === "faith" ? "" : "Not yet.";
  $("#quest").innerHTML = `<header class="pickhead" style="--chest:var(--green)"><canvas class="face" width="60" height="66"></canvas><h2>${esc(who.name)}</h2></header>
    ${say.lines.filter(Boolean).map((l, i) => `<p class="${i ? "note" : "says"}">${esc(l)}</p>`).join("")}
    ${q.kind === "faith" && !say.button && !S.questRun.faith && !S.questRun.faithDone ? '<p class="note">This test is for a party with a Monk.</p>' : ""}
    <div class="roomline">${say.button ? `<button class="btn gold" id="quest-go"${say.ok ? "" : " disabled"}>${esc(say.button)}</button>` : "<span></span>"}<small class="note">${why}</small><button class="btn" id="quest-bye">Leave</button></div>`;
  // Their face, drawn from the sprite sheet.
  const face = document.querySelector<HTMLCanvasElement>("#quest .face")!.getContext("2d")!;
  face.imageSmoothingEnabled = false;
  sprite(face, frame(who.sprite, "idle", 0), 30, 64, 3);
  const go = document.querySelector<HTMLElement>("#quest-go");
  if (go) go.onclick = () => { send({ t: "quest" }); sfx("click", 0.6); };
  $("#quest-bye").onclick = () => openQuest(false);
}

/** Where a reward came from: the name over the window and the colour of its chest. */
function sourceOf(r: Pending): [string, string] {
  if (r.title) return [r.title, "#8e4fd0"];
  if (r.what === "level") return ["Level up!", "#8e4fd0"];
  if (r.what === "forge") return ["The forge", CHEST_COLOUR.forge];
  if (r.what === "arms") return ["The armoury", CHEST_COLOUR.arms];
  if (r.what === "sigil") return ["A Lesser Blessing", CHEST_COLOUR.sigil];
  if (r.chest === -7) return ["Quest reward", "#4faa55"];
  const kd = r.chest === -2 ? "boss" : r.chest === -5 || r.chest === -6 ? "secret" : S.chests.get(r.chest ?? 0)?.kd ?? "gear";
  const name = r.chest === -6 ? "Hidden chest" : ({ boss: "Boss chest", secret: "Secret chest", champion: "Champion's chest", mystery: "Mystery chest" } as Record<string, string>)[kd] ?? "Gear chest";
  return [name, CHEST_COLOUR[kd] ?? CHEST_COLOUR.gear];
}

/** The reward panel: three cards, or the gold. The fight does not wait for it, so it only opens between fights. */
function openPick(open: boolean, level = false) {
  if (open && !level && fighting()) return void toast("Finish the fight first");
  if (open && !shownReward(level)) return void toast(level ? "No level-up is waiting" : "No reward is waiting");
  if (open) S.pickLevel = level;
  S.picking = open;
  $("#pick").hidden = !open;
  if (open) { openBag(false); openShop(false); renderPick(); }
}

/** The reward the panel shows: the first level-up when it was opened with L, otherwise the first from a chest. */
function shownReward(level = S.pickLevel): Pending | undefined {
  return S.pending.find((x) => (x.what === "level") === level);
}

function renderPick() {
  let r = shownReward();
  // The last level-up chosen: go on to nothing. The last chest reward chosen: the same.
  if (!r) return openPick(false);
  const [title, colour] = sourceOf(r);
  const note = r.all ? (r.cards.length > 1 ? "All of it is yours. Wear a piece, keep it in your backpack, or scrap it for gold." : "It is yours. Wear it, keep it in your backpack, or scrap it for gold.")
    : { arms: "Choose one weapon. Each makes your basic attack in a different way. The weapon you hold goes to your backpack.", gear: "Choose one. It replaces what you wear in that slot.", forge: r.cards.some((c) => c.kind === "reforge") ? "Choose one. The forge reworks your basic attack for the rest of the run. Reforges add to each other and to your weapon." : "Choose one piece you wear. The forge makes it better.", sigil: `Choose one. It lasts the whole run. You hold ${S.sigils.length} of ${SIGIL_MAX}.`, level: "Choose one. Each is small, and they add up for the whole run." }[r.what];
  // Cards deal in once for each reward, not again after every choice.
  const deal = S.dealt !== r.id ? " deal" : "";
  S.dealt = r.id;
  const cards = r.cards.map((c, i) => {
    const at = `style="--i:${i}"`;
    if (c.kind === "gear") {
      const it = c.item, old = S.gear[it.slot];
      const cls = `lootcard${deal} r${it.rarity}${it.legend2 ? " mythic" : ""}${it.rarity === 3 ? " shine" : ""}`;
      if (!r.all) return `<button class="${cls}" data-i="${i}" ${at}>${itemCard(it, true)}<span class="choose">Choose</span></button>`;
      return `<div class="${cls}" ${at}>${itemCard(it, true)}<div class="acts"><button class="btn gold" data-i="${i}">${old ? "Swap" : "Wear"}</button><div class="two"><button class="btn" data-i="${i}" data-keep="1"${S.pack.length >= BAG_SLOTS ? " disabled" : ""}>${S.pack.length >= BAG_SLOTS ? "Backpack full" : "Keep"}</button><button class="btn" data-i="${i}" data-sell="1">Scrap, ${scrapGold(it)} gold</button></div></div></div>`;
    }
    if (c.kind === "reforge") {
      const def = REFORGES[c.id], have = S.forges[c.id] ?? 0;
      return `<button class="lootcard boon${deal} r2" data-i="${i}" ${at}><header><span class="sloticon glyph">⚒</span><span>Reforge</span></header><b class="name">${def.name}</b><p class="power">${def.text}</p>
        ${def.max > 1 ? `<span class="pips" aria-label="${have} of ${def.max} taken">${Array.from({ length: def.max }, (_, n) => `<i${n < have ? ' class="on"' : ""}></i>`).join("")}</span><small class="old">${have ? `You have this ${have === 1 ? "once" : have + " times"}. It adds up.` : "Can be taken " + def.max + " times."}</small>` : `<small class="old">Can be taken once.</small>`}<span class="choose">Choose</span></button>`;
    }
    if (c.kind === "up") {
      const have = S.ups[c.up];
      return `<button class="lootcard boon${deal} r2" data-i="${i}" ${at}><header><span class="sloticon glyph">✦</span><span>Ability upgrade</span></header><b class="name">${UPS[c.up].name}</b><p class="power">${UPS[c.up].text}</p>
        <span class="pips" aria-label="${have} of ${LEVEL_MAX - 1} taken">${Array.from({ length: LEVEL_MAX - 1 }, (_, n) => `<i${n < have ? ' class="on"' : ""}></i>`).join("")}</span><small class="old">You have +${have * UP_STEP}% so far</small><span class="choose">Choose</span></button>`;
    }
    const sg = SIGILS.find((x) => x.id === c.id)!;
    return `<button class="lootcard boon${deal} r1" data-i="${i}" ${at}><header><span class="sloticon glyph">◆</span><span>Lesser Blessing</span></header><b class="name">${sg.name.replace("Lesser Blessing of ", "")}</b><ul class="stats"><li><span>${statLine(sg.stat, sg.v)}</span></li></ul><small class="old">Lasts the whole run</small><span class="choose">Choose</span></button>`;
  }).join("");
  const all = r.cards.reduce((n, c) => n + (c.kind === "gear" ? scrapGold(c.item) : 0), 0);
  const other = r.all ? (r.cards.length > 1 ? `<button class="btn" data-i="-1" data-sell="1">Scrap everything for ${all} gold</button>` : "<span></span>")
    : r.what !== "level" && r.gold > 0 ? `<button class="btn" data-i="-1" data-sell="1">Take ${r.gold} gold instead</button>` : "<span></span>";
  $("#pick").innerHTML = `<header class="pickhead" style="--chest:${colour}"><span class="lid"></span><h2>${esc(title)}</h2>${S.pending.filter((x) => (x.what === "level") === S.pickLevel).length > 1 ? `<span class="more">${S.pending.filter((x) => (x.what === "level") === S.pickLevel).length - 1} more after this</span>` : ""}</header>
    <p class="note">${note}</p>
    <div class="cards n${r.cards.length}">${cards}</div>
    <div class="roomline">${other}<button class="btn" id="pick-later">Decide later</button></div>`;
  for (const b of document.querySelectorAll<HTMLElement>("#pick [data-i]")) b.onclick = () => {
    send({ t: "pick", id: r.id, i: +b.dataset.i!, sell: b.dataset.sell ? 1 : 0, keep: b.dataset.keep ? 1 : 0 });
    if (b.dataset.sell) sfx("coins", 0.8); else sfx("loot", 0.7, 1.2);
  };
  $("#pick-later").onclick = () => { sfx("click", 0.5); openPick(false); };
}

/** What you wear and hold. */
function openBag(open: boolean, tab?: typeof bagTab) {
  S.bag = open;
  if (tab) bagTab = tab;
  $("#bag").hidden = !open;
  if (open) { openPick(false); renderBag(); }
}

/** Which page of the character screen is open, and the path the player has clicked on but not yet taken. */
let bagTab: "gear" | "skills" | "charm" | "hero" = "gear";
let pathPick: { k: AbilityId; f: string } | null = null;

/** What the next rank of an ability gives, in a few words. */
function rankGain(k: AbilityId, i: number): string {
  const rank = S.ranks[k] ?? 0, held = howOf(k, S.forks) === "hold";
  const cost = (r: number) => (held ? `${Math.round(drainOf(k, { ...S.ranks, [k]: r }, S.forks) * 10) / 10} a second` : String(manaCost(k, S.cls, { ...S.ranks, [k]: r }, S.forks, charmLess(k))));
  const gain = RANK_UTILITY.includes(k) ? `${Math.round(RANK.cd * 100)}% shorter cooldown` : `${Math.round((i === 0 ? RANK.basic : RANK.power) * 100)}% stronger`;
  return `${gain}${cost(rank) !== cost(rank + 1) ? `. Mana ${cost(rank)} → ${cost(rank + 1)}` : ""}`;
}

/**
 * The skills page: one branch for each ability. The trunk runs through its three ranks and then splits three ways.
 * A click on the next rank learns it. A click on a path picks it out; a second click, or the button below, takes it.
 */
function skillsHtml(): string {
  const W = 110, H = 96, ys = [16, 48, 80];
  const rows = kit().map((k, i) => {
    const def = ABILITY[k], rank = S.ranks[k] ?? 0, paths = FORKS[k] ?? {}, mine = S.forks[k];
    // The three paths fan straight out of the ability: they do not wait on its ranks.
    const lines = `<svg class="lines" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      Object.keys(paths).map((id, n) => `<path class="twig${mine === id ? " on" : mine ? " shut" : ""}" d="M0 48C${W * 0.45} 48 ${W * 0.55} ${ys[n]} ${W} ${ys[n]}"/>`).join("") + `<circle class="knot${mine ? " on" : ""}" cx="6" cy="48" r="5"/></svg>`;
    const pips = [0, 1, 2].map((n) => {
      const state = n < rank ? "on" : n === rank ? "next" : "off";
      return `<button class="pip ${state}" data-k="${k}" data-rank="${n + 1}" ${state === "next" && S.pts > 0 ? "" : "disabled"} title="Rank ${n + 1}${state === "next" ? ": " + rankGain(k, i) : ""}">${n + 1}</button>`;
    }).join("");
    const leaves = Object.entries(paths).map(([id, f]) => {
      const state = mine === id ? "mine" : mine ? "shut" : pathPick?.k === k && pathPick.f === id ? "sel" : "";
      return `<button class="leaf ${state}" data-k="${k}" data-f="${id}"><b>${f.name}</b><span>${f.chips.map((c) => `<em>${c}</em>`).join("")}</span></button>`;
    }).join("");
    return `<div class="branch"><span class="slot"><svg viewBox="0 0 24 24"><path d="${ICON[k]}"/></svg><kbd>${KEYS[i]}</kbd></span>
      <div class="aname"><b>${def.name}</b><div class="ranks" title="${rank < RANK.max ? rankGain(k, i) : "Fully levelled"}"><small>Level up</small>${pips}</div></div>
      <div class="trunkbox">${lines}</div><div class="leaves">${leaves}</div></div>`;
  }).join("");
  const sel = pathPick ? FORKS[pathPick.k]?.[pathPick.f] : undefined, taken = pathPick ? !!S.forks[pathPick.k] : false;
  const detail = sel && pathPick
    ? `<div class="detail"><div><b>${sel.name}</b><span>${sel.text}</span><span class="chips">${sel.chips.map((c) => `<em>${c}</em>`).join("")}</span></div>${S.forks[pathPick.k] === pathPick.f ? `<small>You took this path.</small>` : taken ? `<small>You took another path for ${ABILITY[pathPick.k].name}.</small>` : `<button class="btn gold" id="takepath" ${S.pts < 1 ? "disabled" : ""}>${S.pts < 1 ? "No skill points" : "Take this path"}</button>`}</div>`
    : `<div class="detail"><div><span>Click a path to read what it does. A path changes how the ability works and is for the rest of the run.</span></div></div>`;
  return `<header class="treehead"><b class="pts${S.pts > 0 ? " have" : ""}">${S.pts} skill point${S.pts === 1 ? "" : "s"}</b><span>Spend a point either way, in any order: <b>level an ability up</b> (the numbers 1, 2, 3 make it stronger), or <b>take one of its three paths</b> (they change how it works). You do not need the levels first.</span></header>
    <div class="treecols"><span></span><span>Level up</span><span></span><span>Or take a path</span></div><div class="tree">${rows}</div>${detail}`;
}

/** The way of wearing the charm that has been clicked once and not yet taken. */
let charmMarked = "";
/** The Spell Charm's place on the Gear page: empty, or the five ways to wear it with the chosen one marked. */
function charmHtml(): string {
  const mine = S.you?.charm, set = CHARMS[S.cls], ult = ABILITY[kit()[4]].name, path = S.forks[kit()[4]];
  if (mine === undefined) return `<div class="charm empty"><span class="gem"></span><div><b>Spell Charm</b><small>You have none. Nothing in a chest fills this.</small></div></div>`;
  const chosen = mine ? set.picks[mine] : undefined;
  // Once a way is chosen, only that one is shown.
  if (chosen) return `<div class="charm"><span class="gem on"></span><div><b>Spell Charm: ${chosen.name}</b><small>${set.bonus}</small></div>
    <div class="ways one"><div class="way on"><b>${chosen.name}</b><span>${chosen.text}</span><span>It adds to ${ult}${path ? ` and to its path, ${FORKS[kit()[4]]?.[path]?.name ?? ""}` : ""}. Chosen for this run.</span></div></div></div>`;
  // One way is chosen, once: a first click marks it, a second takes it, and the rest are closed for the run.
  return `<div class="charm"><span class="gem on"></span><div><b>Spell Charm</b><small>${set.bonus} Choose one way to wear it. It adds to ${ult}, on top of whatever path ${ult} has. You choose once for this run.</small></div>
    <div class="ways">${Object.entries(set.picks).map(([id, w]) => `<button class="way${charmMarked === id ? " sel" : ""}" data-way="${id}"><b>${w.name}</b><span>${w.text}</span>${charmMarked === id ? "<em>Click again to choose it for this run</em>" : ""}</button>`).join("")}</div></div>`;
}

function renderBag() {
  const slots: Slot[] = ["helm", "offhand", "armour", "weapon"];
  const SLOT_NAME: Record<Slot, string> = { helm: "Headwear", offhand: "Offhand", armour: "Armour", weapon: "Weapon" };
  const st = S.st;
  // Armour first, with what it does: the class's own and the gear's together, and the share of each hit it stops on this floor.
  const guard = S.you?.arm !== undefined ? `<li><b>${S.you.arm} armour</b>: enemy hits do ${S.you.cut}% less on this floor</li>` : "";
  const totals = guard + (st ? (Object.keys(st) as (keyof Stats)[]).filter((k) => st[k] && k !== "armour").map((k) => `<li>${statLine(k, st[k])}</li>`).join("") : "");
  const tabs = `<nav class="tabs">${([["gear", "Gear"], ["skills", `Skills${S.pts > 0 ? ` <em>${S.pts}</em>` : ""}`], ["charm", `Spell Charm${S.you?.charm === "" ? " <em>!</em>" : ""}`], ["hero", "Hero"]] as const).map(([id, label]) => `<button class="tab${bagTab === id ? " on" : ""}" data-tab="${id}">${label}</button>`).join("")}<span class="note">Press I to close.</span></nav>`;
  const gear = `<div class="cards worn">${slots.map((sl) => {
    const it = S.gear[sl];
    return `<div class="lootcard at-${sl} r${it ? it.rarity : 0}${it?.legend2 ? " mythic" : ""}">${it ? itemCard(it, false) + (S.seats.length > 1 && !fighting() ? `<button class="btn give" data-slot="${sl}">Put down for a friend</button>` : "") : `<span class="ghosticon">${SLOT_ICON[sl]}</span><b>Empty</b><small class="kind">${SLOT_NAME[sl]}${sl === "helm" ? ": always Legendary" : ""}</small>`}</div>`;
  }).join("")}</div>
  <h3>Backpack, ${S.pack.length} of ${BAG_SLOTS}</h3>
  <div class="pack">${Array.from({ length: BAG_SLOTS }, (_, i) => {
    const it = S.pack[i];
    if (!it) return '<div class="lootcard r0 empty"><small class="kind">Empty</small></div>';
    return `<div class="lootcard r${it.rarity}${it.legend2 ? " mythic" : ""}">${itemCard(it, true)}<div class="acts"><button class="btn gold" data-pack="${i}" data-a="wear">${S.gear[it.slot] ? "Swap" : "Wear"}</button><div class="two">${nearShop() || nearMerchant() ? `<button class="btn" data-pack="${i}" data-a="sell">Sell, ${sellGold(it)}</button>` : `<button class="btn" data-pack="${i}" data-a="scrap">Scrap, ${scrapGold(it)}</button>`}${S.seats.length > 1 && !fighting() ? `<button class="btn" data-pack="${i}" data-a="drop">Put down</button>` : ""}</div></div></div>`;
  }).join("")}</div>`;
  const carried = [[S.you?.keys ?? 0, "key", "Secret keys"], [S.you?.orbs ?? 0, "orb", "Chaos orbs"], [S.you?.hkeys ?? 0, "herald", "Herald keys"]] as const;
  const hero = `${totals ? `<h3>All together</h3><ul class="totals">${totals}</ul>` : ""}
  <h3>Party level ${S.xp.lv}</h3><p class="note">From the Mystic: abilities cover ${S.ups.area * UP_STEP}% more ground, come back ${S.ups.cd * UP_STEP}% faster and last ${S.ups.dur * UP_STEP}% longer.</p>
  <h3>You carry</h3><p class="note carried">${carried.map(([n, id, name]) => `<span>${pixHtml(id, 28)} ${n} ${name.toLowerCase()}</span>`).join("")}</p>
  <h3>Lesser Blessings, ${S.sigils.length} of ${SIGIL_MAX}</h3><p class="note">${S.sigils.map((id) => SIGILS.find((x) => x.id === id)?.name.replace("Lesser Blessing of ", "")).join(", ") || "None yet. Purple chests and some shrines give them."}</p>
  ${Object.keys(S.forges).length ? `<h3>Reforges</h3><p class="note">${(Object.keys(S.forges) as ReforgeId[]).map((id) => `${REFORGES[id].name}${S.forges[id]! > 1 ? " ×" + S.forges[id] : ""}`).join(", ")}.</p>` : ""}
  ${S.bless.length ? `<h3>Enchantments</h3><p class="note">${S.bless.map((b) => `${BLESSINGS[b.id].name} (${BLESSINGS[b.id].text}, ${b.left} ${b.left === 1 ? "fight" : "fights"} left)`).join(". ")}.</p>` : ""}
  ${S.seats.length > 1 ? `<h3>Give gold</h3><p class="note givegold">${S.seats.filter((o) => o.id !== S.me).map((o) => `<span><b>${esc(o.name)}</b> ${[10, 50].map((n) => `<button class="btn" data-to="${o.id}" data-n="${n}"${(S.you?.gold ?? 0) < n ? " disabled" : ""}>${n}</button>`).join("")}<button class="btn" data-to="${o.id}" data-n="all"${(S.you?.gold ?? 0) < 1 ? " disabled" : ""}>All</button></span>`).join("")}</p>
  <h3>Give a potion</h3><p class="note givegold">${S.seats.filter((o) => o.id !== S.me).map((o) => `<span><b>${esc(o.name)}</b> <button class="btn" data-to="${o.id}" data-pot="hp"${(S.you?.pot ?? 0) < 1 ? " disabled" : ""}>Health</button><button class="btn" data-to="${o.id}" data-pot="mp"${(S.you?.mpot ?? 0) < 1 ? " disabled" : ""}>Mana</button></span>`).join("")}</p>` : ""}`;
  const keep = $("#bag").scrollTop;
  $("#bag").innerHTML = tabs + `<div class="page pg-${bagTab}">${bagTab === "gear" ? gear : bagTab === "skills" ? skillsHtml() : bagTab === "charm" ? charmHtml() : hero}</div>`;
  $("#bag").scrollTop = keep;
  for (const b of document.querySelectorAll<HTMLElement>("#bag .tab")) b.onclick = () => { bagTab = b.dataset.tab as typeof bagTab; sfx("page", 0.5); renderBag(); };
  for (const b of document.querySelectorAll<HTMLElement>("#bag [data-pack]")) b.onclick = () => { send({ t: "bag", i: +b.dataset.pack!, a: b.dataset.a }); sfx(b.dataset.a === "scrap" || b.dataset.a === "sell" ? "coins" : "loot", 0.6, 1.2); };
  for (const b of document.querySelectorAll<HTMLElement>("#bag [data-way]")) b.onclick = () => {
    const way = b.dataset.way!;
    if (charmMarked !== way) { charmMarked = way; sfx("click", 0.5); return renderBag(); }
    send({ t: "charm", pick: way }); charmMarked = ""; sfx("loot", 0.7, 1.3);
  };
  for (const b of document.querySelectorAll<HTMLElement>("#bag [data-pot]")) b.onclick = () => send({ t: "givepot", to: b.dataset.to, kind: b.dataset.pot });
  for (const b of document.querySelectorAll<HTMLElement>("#bag .pip")) b.onclick = () => { send({ t: "skill", k: b.dataset.k, what: "rank" }); sfx("page", 0.7); };
  const take = () => { if (!pathPick || S.forks[pathPick.k] || S.pts < 1) return; send({ t: "skill", k: pathPick.k, what: pathPick.f }); sfx("loot", 0.8, 1.2); };
  for (const b of document.querySelectorAll<HTMLElement>("#bag .leaf")) b.onclick = () => {
    const k = b.dataset.k as AbilityId, f = b.dataset.f!;
    // The second click on the same path takes it.
    if (pathPick?.k === k && pathPick.f === f && !S.forks[k]) return take();
    pathPick = { k, f }; sfx("click", 0.5); renderBag();
  };
  const go = document.querySelector<HTMLElement>("#takepath");
  if (go) go.onclick = take;
  for (const b of document.querySelectorAll<HTMLElement>("#bag .givegold button")) b.onclick = () => { send({ t: "give", to: b.dataset.to, n: b.dataset.n === "all" ? S.you?.gold ?? 0 : +b.dataset.n! }); sfx("coins", 0.7); setTimeout(() => { if (S.bag) renderBag(); }, 250); };
  for (const b of document.querySelectorAll<HTMLElement>("#bag .give")) b.onclick = () => { send({ t: "drop", slot: b.dataset.slot }); openBag(false); };
}

// ---------- your abilities ----------

/** Seconds until an ability is ready, by the server's last word minus the time since. */
function cdLeft(k: AbilityId): number {
  if (!S.you) return 99;
  return Math.max(0, (S.you.cd[kit().indexOf(k)] ?? 0) - (performance.now() - S.you.at) / 1000);
}
const rollLeft = () => (S.you ? Math.max(0, S.you.roll - (performance.now() - S.you.at) / 1000) : 99);
const alive = () => myRow()?.[6] === 0;

/** A slot's key or button goes down. */
function press(slot: number) {
  if (S.menu || !alive() || !S.you) return;
  S.held.add(slot);
  const k = kit()[slot], def = ABILITY[k];
  const now = performance.now();
  const how = howOf(k, S.forks);
  if (how === "press") return tryCast(k);
  if (cdLeft(k) > 0.03 || now - (S.lastCast[k] ?? 0) < 300) return;
  if ((myRow()?.[7] ?? 0) & 1280) return;
  if (how === "hold") {
    if (S.you.mana < 4) return void noMana();
    S.chan = k; S.charge = null;
    const [cx, cy] = toWorld(S.mouse.x, S.mouse.y);
    send({ t: "chan", k, on: true, x: cx, y: cy });
  } else {
    if (S.you.mana < manaCost(k, S.cls, S.ranks, S.forks, charmLess(k))) return void noMana();
    S.charge = { k, t0: now };
  }
}

/** Whether the wind-up sound is playing, and whether it has reached the top. */
let winding = false, woundUp = false;
/** Once a frame: the hum of an ability being wound up starts with the hold, pings at full, and stops when it is let go or broken off. */
function windSound(now: number) {
  if (S.charge && !winding) { winding = true; woundUp = false; windUp(focusSecs()); send({ t: "draw", on: 1 }); }
  else if (!S.charge && winding) { winding = false; windUp(0); send({ t: "draw", on: 0 }); }
  if (S.charge && !woundUp && now - S.charge.t0 >= focusSecs() * 1000) { woundUp = true; windFull(); }
}

/** A slot's key or button comes up: a held ability stops, a charged one fires. */
function release(slot: number) {
  if (!S.held.delete(slot)) return;
  const k = kit()[slot];
  const now = performance.now();
  if (S.chan === k) { S.chan = null; S.lastCast[k] = now; send({ t: "chan", k, on: false }); }
  if (S.charge?.k === k) {
    const ch = Math.min(1, (now - S.charge.t0) / (focusSecs() * 1000));
    S.charge = null;
    S.lastCast[k] = now;
    fire(k, ch);
    ultimateFx("focus", S.x, S.y, now, S.aim, ch);
  }
}

/** Tell the server about a cast, with the moment of the fight this screen is showing. */
/** The style of the weapon you hold, if it has one. */
const myArt = () => { const id = artOf(S.cls, S.gear.weapon); return id ? ARTS[id] : null; };

/**
 * What a sword or staff attack looks like, for you and for everyone watching: the plain slash, or the weapon's own
 * style. A Rapier's streak comes after its pause; the caller moves the lunging player.
 */
function meleeFx(id: string, k: string, x: number, y: number, ang: number, artId: ArtId | undefined, now: number, avatar = false) {
  const art = artId ? ARTS[artId] : null, colour = legendTint(id), reach = k === "swing" ? 1.9 : 2.2;
  S.swings.set(id, now);
  if (art?.lunge && !avatar) {
    const at = now + art.delay! * 1000;
    S.fx.push({ kind: "streak", x, y, t0: at, life: 260, a: ang, r: art.lunge + 0.8, n: 0.9, colour: "235, 245, 255" }, { kind: "glow", x: x + Math.cos(ang) * 2, y: y + Math.sin(ang) * 2, t0: at, life: 220, r: 2.2, colour: colour || "#dff3ff", n: 0.5 });
    setTimeout(() => { emit(DUST, x, y + 0.3, 6, "#d9cdb8", { dir: ang + Math.PI, spread: 1, speed: 3, z: 0.05 }); sfx("swing", 0.5, 1.7); }, art.delay! * 1000);
    return;
  }
  if (artId === "spear") { S.fx.push({ kind: "streak", x, y, t0: now, life: 170, a: ang, r: reach * art!.reach!, n: 0.45, colour: "255, 246, 214" }); sfx("swing", 0.35, 1.5); return; }
  const half = avatar ? 1.57 : art?.half ?? 0.9, r = reach * (art?.reach ?? 1);
  S.fx.push({ kind: "slash", x, y, t0: now, life: artId === "greatsword" ? 240 : 160, a: ang, half, r, colour });
  if (art?.gap) { S.fx.push({ kind: "slash", x, y, t0: now + art.gap * 1000, life: 160, a: ang + 0.25, half, r: r * 0.92, colour }); setTimeout(() => sfx("swing", 0.3, 1.25), art.gap * 1000); }
  if (artId === "greatsword") { emit(DUST, x + Math.cos(ang) * 1.4, y + Math.sin(ang) * 1.4 + 0.3, 5, "#d9cdb8", { dir: ang, spread: 2.5, speed: 3, z: 0.05 }); jolt(2); }
  sfx("swing", id === S.me ? 0.4 : 0.3, artId === "greatsword" ? 0.75 : artId === "sticks" || artId === "twinblades" ? 1.25 : 1);
}

function fire(k: AbilityId, ch = 0) {
  const [tx, ty] = toWorld(S.mouse.x, S.mouse.y);
  send({ t: "cast", k, a: S.aim, x: tx, y: ty, rt: serverNow() - INTERP_MS, ch });
  // Arrows and spells leave at once on this screen; the server's copy starts as far along.
  // Frozen Orbit keeps its icicles; a Quiver of Storms sends its arrows up, not out.
  if (k in SHOT && !(k === "icicle" && S.you?.spirit) && !(k === "icicle" && wearing("frozenorbit")) && !(k === "venom" && wearing("quiverofstorms"))) {
    // A styled bow or wand: the one drawn here is the middle one (the server sends the others), as fast, far and big as the style makes it.
    // Reforges count too, on the basic attack: more shots, faster, bigger.
    const basicShot = k === kit()[0], F = (id: ReforgeId) => (basicShot ? S.forges[id] ?? 0 : 0);
    const art = basicShot ? myArt() : null, more = F("multi") * REFORGES.multi.extra, n = (art?.n ?? 1) + more, off = Math.floor((n - 1) / 2) - (n - 1) / 2;
    const swift = 1 + F("swift") * REFORGES.swift.by, heavy = 1 + F("heavy") * REFORGES.heavy.size;
    const a = S.aim + (art?.angle ? off * art.angle : !art?.side && more ? off * REFORGES.multi.angle : 0), slide = art?.side ? off * art.side : 0, great = k === "shot" && !art && wearing("ballista"), speed = SHOT[k].speed * (art?.speed ?? 1) * swift * (great ? POWER.ballista.speed : 1);
    S.shots.push({ id: 0, mine: true, kd: k, x: S.x - Math.sin(S.aim) * slide + Math.cos(a) * 0.4, y: S.y + Math.cos(S.aim) * slide + Math.sin(a) * 0.4, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, ms0: serverNow(), range: SHOT[k].range * (art?.range ?? 1) * swift, tint: legendTint(S.me), sz: great ? POWER.ballista.size : art?.r || heavy > 1 ? (art?.r ?? 1) * heavy : undefined });
  }
}

function tryCast(k: AbilityId) {
  const now = performance.now();
  const def = ABILITY[k];
  if (!alive() || !S.you || S.menu || S.charge) return;
  const basic = k === kit()[0];
  // Stunned: nothing works. Silenced: only the basic attack.
  const ails = myRow()?.[7] ?? 0;
  if (ails & 256 || ails & 8192 || (ails & 1024 && !basic)) return;
  if (basic) {
    if (S.chan || now - S.lastBasic < (S.you.bcd || def.cd) * 1000 + 20) return;
    S.lastBasic = now;
  } else {
    if (cdLeft(k) > 0.03 || now - (S.lastCast[k] ?? 0) < 400) return;
    if (S.you.mana < manaCost(k, S.cls, S.ranks, S.forks, charmLess(k))) return void noMana();
    S.lastCast[k] = now;
    if (S.chan) { send({ t: "chan", k: S.chan, on: false }); S.chan = null; }
  }
  fire(k);
  if (k === "bash") { bashFx(S.x, S.y, S.aim, now, S.areas.get(S.me) ?? 1); }
  else if (k === "swing" || k === "staff") {
    const avatar = ((myRow()?.[7] ?? 0) & 2) !== 0, art = myArt(), aim = S.aim;
    S.swingAt = now + (art?.lunge && !avatar ? art.delay! * 1000 : 0);
    meleeFx(S.me, k, S.x, S.y, aim, artOf(S.cls, S.gear.weapon), now, avatar);
    // A Rapier: after its pause, you go with the blade.
    if (art?.lunge && !avatar) setTimeout(() => { if (alive()) startDash(Math.cos(aim), Math.sin(aim), art.lunge!, 0.16); }, art.delay! * 1000);
  } else if (k === "avatar") ultimateFx("avatar", S.x, S.y, now);
  else if (k === "eruption") {
    // Where the server will put it: at the cursor, no further than its reach.
    const [tx, ty] = toWorld(S.mouse.x, S.mouse.y);
    const d = Math.hypot(tx - S.x, ty - S.y), cut = d > ERUPTION.reach ? ERUPTION.reach / d : 1;
    ultimateFx("eruption", S.x + (tx - S.x) * cut, S.y + (ty - S.y) * cut, now);
  } else if (k === "icicle") sfx("ice", 0.4, 1.5);
  else if (k === "venom") { sfx("swing", 0.4, 1.1); synth("blink", 0.12); venomFx(S.x, S.y, S.aim); }
  else if (k in SHOT) sfx("swing", 0.35, 1.5);
  else if (k === "palm") startDash(Math.cos(S.aim), Math.sin(S.aim), leapOf(k, S.forks), 0.2);
  else if (k === "backflip") startDash(-Math.cos(S.aim), -Math.sin(S.aim), leapOf(k, S.forks), 0.25);
  else if (k === "blink") {
    // As far toward the cursor as there is floor to stand on.
    const [tx, ty] = toWorld(S.mouse.x, S.mouse.y);
    const want = Math.min(leapOf(k, S.forks), Math.hypot(tx - S.x, ty - S.y));
    for (let d = want; d > 0; d -= 0.25) {
      const x = S.x + Math.cos(S.aim) * d, y = S.y + Math.sin(S.aim) * d;
      if (touches(S.floor!, S.locked, x, y, 0.3)) continue;
      // A violet streak from where you were to where you are, and a burst on landing.
      S.fx.push({ kind: "streak", x: S.x, y: S.y - 0.5, t0: now, life: 260, a: S.aim, r: d, n: 0.35, colour: "190, 160, 255" }, { kind: "puff", x, y, t0: now, life: 300 }, { kind: "glow", x, y, t0: now, life: 380, r: 2.4, colour: "#b89cff", n: 1 }, { kind: "ring", x, y, t0: now, life: 320, r: 1.4, colour: "#e6dcff" });
      emit(SPARK, x, y, 12, "#e6dcff", { speed: 5, z: 0.4, life: 0.45 });
      S.x = x; S.y = y; break;
    }
    sfx("roll", 0.6, 1.6);
  }
}

function startDash(dx: number, dy: number, dist: number, secs: number) {
  S.dash = { dx, dy, v: dist / secs, until: performance.now() + secs * 1000 };
  sfx("roll", 0.5, 1.3);
}

function tryRoll() {
  const now = performance.now();
  if (S.menu || !alive() || rollLeft() > 0.03 || now - S.lastRoll < 500 || (myRow()?.[7] ?? 0) & 768) return;
  S.lastRoll = now;
  emit(DUST, S.x, S.y + 0.3, 6, "#d9cdb8", { z: 0.05 });
  for (const i of [...S.held]) if (i > 0) release(i);
  S.chan = null; S.charge = null;
  // Roll the way you are moving; standing still, roll toward the cursor.
  let [dx, dy] = moveKeys();
  if (!dx && !dy) { dx = Math.cos(S.aim); dy = Math.sin(S.aim); }
  S.rollUntil = now + ROLL.dur * 1000;
  send({ t: "roll" });
  startDash(dx, dy, ROLL.dist, ROLL.dur);
}

function moveKeys(): [number, number] {
  const k = S.keys;
  const dx = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0);
  const dy = (k.has("s") || k.has("arrowdown") ? 1 : 0) - (k.has("w") || k.has("arrowup") ? 1 : 0);
  const len = Math.hypot(dx, dy);
  return len ? [dx / len, dy / len] : [0, 0];
}

// ---------- the loop ----------

let last = performance.now();
let lastInput = 0;

function loop(now: number) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const f = S.floor;
  windSound(now);
  if (!f || $("#game").hidden) return;
  const me = myRow();
  const state = me?.[6] ?? 0;

  // Your own character moves here first; the server only checks the result.
  if (state !== 2) {
    const [wx, wy] = toWorld(S.mouse.x, S.mouse.y);
    S.aim = Math.atan2(wy - S.y, wx - S.x);
    const pos = { x: S.x, y: S.y };
    if (now < S.dash.until && state === 0) {
      moveCircle(f, S.locked, pos, S.dash.dx * S.dash.v * dt, S.dash.dy * S.dash.v * dt, 0.3);
      S.moving = true;
    } else {
      // Held by the Voidnapper: no steps of your own. In the void: nothing to walk into.
      const held = performance.now() < grabbedUntil;
      const [dx, dy] = S.menu || held ? [0, 0] : moveKeys();
      if (state === 3) { const v3 = CLASSES[S.cls].speed * (S.you?.spd ?? 1); pos.x += dx * v3 * dt; pos.y += dy * v3 * dt; }
      // Half speed while holding a spell or drawing a charged shot; a crawl when downed.
      const v = CLASSES[S.cls].speed * (S.you?.spd ?? 1) * (state === 1 ? 0.3 : S.chan || S.charge ? 0.5 : 1);
      moveCircle(f, S.locked, pos, dx * v * dt, dy * v * dt, 0.3);
      S.moving = !!(dx || dy);
      // Footsteps: left, right, a little apart in pitch.
      if (S.moving && state === 0 && performance.now() - lastStep > 520 / (S.you?.spd || 1)) { lastStep = performance.now(); footstep(stepFoot++ % 2 === 0); }
    }
    // If a door shut on top of us, the server will move us; do not fight it.
    if (state === 3 || !blocked(f, S.locked, pos.x, pos.y)) { S.x = pos.x; S.y = pos.y; }
    if (state !== 0) { S.chan = null; S.charge = null; S.held.clear(); }
    if (S.held.has(0) && howOf(kit()[0], S.forks) === "press") tryCast(kit()[0]);
    // The server ends a held spell when the mana is gone.
    if (S.chan && S.you && S.you.mana <= 0) { const slot = kit().indexOf(S.chan); S.held.add(slot); release(slot); }
    if (S.shop && !nearShop() && !nearShrine() && !nearMerchant() && !nearMystic() && !nearTasker()) openShop(false);
    if (S.picking && fighting()) openPick(false);
  }
  if (now - lastInput > 1000 / INPUT_HZ && S.epoch) {
    lastInput = now;
    send({ t: "in", x: Math.round(S.x * 100) / 100, y: Math.round(S.y * 100) / 100, a: Math.round(S.aim * 100) / 100, e: S.epoch, mv: S.moving });
  }
  draw(now, dt);
}

setInterval(ping, 2000);

// ---------- juice: shake, hitstop, particles, glow, the fallen and the stains they leave ----------
// Everything here is for the eye only. The server never hears of it and no rule depends on it.

/** Players who ask their system for less motion get no hitstop and a quarter of the shake. */
const CALM = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How hard the screen is shaking, 0 to 1. The shake is the square of it, so small knocks stay small and big ones land. */
let trauma = 0;
/** The camera's recoil from the last big knock, in tiles. It springs back at once. */
let kickX = 0, kickY = 0;
/** A quake: the screen shakes until this time, with a rumble every so often. */
let quakeUntil = 0, quakeBoom = 0;
/** Grit falling down the screen in a quake: where it is, how fast it falls, its size and its shade. Screen pixels. */
const grit: { x: number; y: number; v: number; s: number; c: string }[] = [];
/** The rocks of a quake that are in the air this frame: where each will land (world), and how far through its fall it is. */
let rocksNow: { x: number; y: number; p: number; r: number; id: number }[] = [];
let rockArt: HTMLCanvasElement | null = null, rockFor = -1;
/** Rocks and grit, drawn over the whole picture: a rock starts above the top of the screen and lands on its mark as the mark fills. */
function drawQuake(now: number, dt: number) {
  const f = S.floor;
  if (!f) return;
  const level = Math.min(2, Math.floor((f.no - 1) / (f.open ? 3 : 5)));
  if (!rockArt || rockFor !== level) { rockArt = rockSprite(level); rockFor = level; }
  const px = tilePx();
  if (now < quakeUntil) {
    trauma = Math.max(trauma, CALM ? 0.2 : 0.42 + 0.1 * Math.sin(now / 130));
    if (now >= quakeBoom) { quakeBoom = now + 700 + Math.random() * 500; synth("boom", 0.32); }
    for (let i = 0; i < 3; i++) if (Math.random() < 0.7) grit.push({ x: Math.random() * canvas.width, y: -8, v: (9 + Math.random() * 9) * px, s: (1 + Math.floor(Math.random() * 3)) * scale, c: ["#8d8577", "#6f685c", "#a89f8e", "#57514a"][Math.floor(Math.random() * 4)] });
  }
  for (let i = grit.length - 1; i >= 0; i--) {
    const g = grit[i];
    g.v += 30 * px * dt; g.y += g.v * dt;
    if (g.y > canvas.height + 10) { grit.splice(i, 1); continue; }
    ctx.fillStyle = g.c; ctx.fillRect(Math.round(g.x), Math.round(g.y), g.s, g.s);
  }
  for (const rk of rocksNow) {
    const [tx, ty] = toScreen(rk.x, rk.y);
    // It falls faster and faster, turning a little, and is on its mark when the mark is full.
    const fall = Math.min(1, Math.max(0, rk.p)), size = rk.r * px * 1.5, from = -size - ty * 0.15;
    const y = from + (ty - from) * fall * fall, x = tx + Math.sin(rk.id * 1.7) * px * 1.5 * (1 - fall);
    ctx.save(); ctx.globalAlpha = 0.3 + 0.35 * fall; ctx.translate(tx, ty); ctx.scale(1, 0.5);
    ctx.beginPath(); ctx.arc(0, 0, rk.r * px * (0.25 + 0.6 * fall), 0, 7); ctx.fillStyle = "#1a1220"; ctx.fill(); ctx.restore();
    ctx.save(); ctx.translate(x, y - size * 0.35); ctx.rotate(Math.sin(rk.id) * 0.6 + fall * (rk.id % 2 ? 1.4 : -1.4));
    ctx.imageSmoothingEnabled = false; ctx.drawImage(rockArt, -size / 2, -size / 2, size, size); ctx.restore();
  }
  rocksNow = [];
}

/** Shake the screen. `n` runs from 1 (a nudge) to 10 (a boss falls). `dir` also knocks the camera that way for a moment. */
function jolt(n: number, dir?: number) {
  trauma = Math.min(1, Math.max(trauma, n / 10) + 0.03);
  if (dir !== undefined && !CALM) { kickX += Math.cos(dir) * n * 0.02; kickY += Math.sin(dir) * n * 0.02; }
}

/** Hitstop: the picture holds still for `ms` on a heavy blow. Never twice in a quarter of a second, so a crowd cannot stutter it. */
let stopUntil = 0, stopRest = 0, heldNow = 0, heldServer = 0;
function hitstop(ms: number) {
  const t = performance.now();
  if (CALM || t < stopRest) return;
  stopUntil = t + ms; stopRest = t + ms + 250;
}

/** Which way each enemy (by number) or player (by id) was last knocked, for the recoil and for where a body slides. */
const recoil = new Map<number | string, { t0: number; dx: number; dy: number }>();

/** Where the nearest living player to a point is: the best guess at who struck the blow there. */
function nearestPlayer(x: number, y: number): [number, number] {
  let best = Math.hypot(S.x - x, S.y - y), at: [number, number] = [S.x, S.y];
  for (const r of S.snaps.at(-1)?.p.values() ?? []) { if (r[0] === S.me || r[6] !== 0) continue; const d = Math.hypot(r[1] - x, r[2] - y); if (d < best) { best = d; at = [r[1], r[2]]; } }
  return at;
}
/** The last thing the server said about an enemy that is now gone. */
function lastRow(id: number): ERow | undefined {
  for (let i = S.snaps.length - 1; i >= 0; i--) { const r = S.snaps[i].e.get(id); if (r) return r; }
  return undefined;
}

// Particles. Four kinds, all small squares: sparks and embers are light (drawn in the glow pass), dust and shards are not.
const SPARK = 0, EMBER = 1, DUST = 2, SHARD = 3;
interface Part { kind: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; colour: string }
const parts: Part[] = [];
/** Never more than this many at once; past six tenths of it every burst is halved, so four players cannot swamp it. */
const PART_CAP = 520;
/** Starting speed, lift, life in seconds and size for each kind. */
const PART_KIND = [[5, 4, 0.4, 1.5], [0.8, 1.6, 0.9, 1.5], [1.6, 0.3, 0.55, 3], [4, 5, 0.7, 2]];
/**
 * Throw `n` particles from a point on the floor. `dir` and `spread` aim them; `ring` starts them on a circle
 * that far out; `z` is the height they start at.
 */
function emit(kind: number, x: number, y: number, n: number, colour: string, o: { speed?: number; up?: number; life?: number; size?: number; z?: number; dir?: number; spread?: number; ring?: number } = {}) {
  if (parts.length > PART_CAP * 0.6) n = Math.ceil(n / 2);
  n = Math.min(n, PART_CAP - parts.length);
  const [speed0, up0, life0, size0] = PART_KIND[kind];
  const speed = o.speed ?? speed0, up = o.up ?? up0, life = o.life ?? life0, size = o.size ?? size0, ring = o.ring ?? 0;
  for (let i = 0; i < n; i++) {
    const a = o.dir !== undefined ? o.dir + (Math.random() - 0.5) * (o.spread ?? 1) : Math.random() * 6.283;
    const v = speed * (0.4 + Math.random() * 0.8);
    parts.push({ kind, x: x + Math.cos(a) * ring, y: y + Math.sin(a) * ring, z: o.z ?? 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8, vz: up * (0.5 + Math.random()), age: 0, life: life * (0.7 + Math.random() * 0.6), size: size * (0.7 + Math.random() * 0.6), colour });
  }
}
/** Move every particle on by `dt` seconds. Sparks and shards fall and bounce once; embers drift up; dust spreads and stops. */
function stepParts(dt: number) {
  let keep = 0;
  for (const p of parts) {
    p.age += dt;
    if (p.age >= p.life) continue;
    if (p.kind === SPARK || p.kind === SHARD) { p.vz -= 16 * dt; p.z += p.vz * dt; if (p.z < 0) { p.z = 0; p.vz *= -0.35; p.vx *= 0.5; p.vy *= 0.5; } }
    else if (p.kind === EMBER) { p.z += p.vz * dt; p.vx += (Math.random() - 0.5) * 5 * dt; }
    else { p.z += p.vz * dt; const drag = Math.exp(-dt * 4); p.vx *= drag; p.vy *= drag; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    parts[keep++] = p;
  }
  parts.length = keep;
}
/** Draw the particles that give light (in the glow pass) or the ones that do not. */
function drawParts(light: boolean) {
  const px = tilePx(), W = canvas.width, H = canvas.height;
  for (const p of parts) {
    if ((p.kind <= EMBER) !== light) continue;
    const k = p.age / p.life;
    const sx = (p.x - camX) * px + W / 2, sy = (p.y - p.z - camY) * px + H / 2;
    if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
    const s = scale * p.size * (p.kind === DUST ? 0.6 + 1.2 * k : 1 - 0.6 * k);
    ctx.globalAlpha = p.kind === DUST ? 0.5 * (1 - k) : 1 - k * k;
    ctx.fillStyle = p.colour;
    ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}

// Glow: soft light added on top of the picture for fire, lightning, lava, the Aegis and Legendary flashes.
// Anything may ask for a glow while it draws; they are all painted in one pass at the end of the frame.
interface Glow { x: number; y: number; r: number; c: string; a: number }
const glowBuf: Glow[] = [];
let glowN = 0;
const GLOW_CAP = 90;
/** Ask for a glow at a place in the world: `r` tiles wide, colour `c`, strength `a` from 0 to 1. */
function glow(x: number, y: number, r: number, c: string, a: number) {
  if (glowN >= GLOW_CAP || a <= 0.01) return;
  const g = (glowBuf[glowN] ??= { x: 0, y: 0, r: 0, c: "", a: 0 });
  g.x = x; g.y = y; g.r = r; g.c = c; g.a = a;
  glowN++;
}
/** Paint this frame's glows and the bright particles, adding their light to what is already drawn. */
function drawBloom() {
  const px = tilePx(), W = canvas.width, H = canvas.height;
  ctx.globalCompositeOperation = "lighter";
  ctx.imageSmoothingEnabled = true;
  for (let i = 0; i < glowN; i++) {
    const g = glowBuf[i], r = g.r * px;
    const sx = (g.x - camX) * px + W / 2, sy = (g.y - camY) * px + H / 2;
    if (sx < -r || sy < -r || sx > W + r || sy > H + r) continue;
    ctx.globalAlpha = Math.min(1, g.a);
    ctx.drawImage(glowSprite(g.c), sx - r, sy - r, r * 2, r * 2);
  }
  glowN = 0;
  ctx.imageSmoothingEnabled = false;
  drawParts(true);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

// The fallen. An enemy that dies folds up where it stood for a moment, and leaves a stain that fades.
interface Corpse { ty: number; x: number; y: number; t0: number; life: number; flip: boolean; zoom: number; dx: number; dy: number }
const corpses: Corpse[] = [];
function drawCorpse(c: Corpse, now: number) {
  const k = Math.max(0, (now - c.t0) / c.life), art = ENEMY_ART[c.ty];
  if (k >= 1 || !art?.sprite) return;
  const px = tilePx(), slide = 1 - (1 - k) * (1 - k);
  const [sx, sy] = toScreen(c.x + c.dx * 0.6 * slide, c.y + c.dy * 0.6 * slide);
  const feet = sy + Math.min(0.6, art.r) * px, zoom = art.zoom * c.zoom;
  const name = art.two ? frame(art.sprite, "idle", 0, 0) : frameOne(art.sprite, 0, 0);
  shadow(sx, feet, px * (0.3 + art.r * 0.5) * (1 + 0.4 * k));
  // It flattens and spreads, flashes white as the blow lands, and fades at the end.
  const squash = Math.max(0.12, 1 - k * k * 0.9);
  ctx.globalAlpha = k > 0.6 ? (1 - k) / 0.4 : 1;
  ctx.save(); ctx.translate(sx, feet); ctx.scale(1 + 0.35 * k, 1);
  sprite(ctx, name, 0, 0, scale * zoom, c.flip, squash);
  const white = 0.85 - k * 2.2;
  if (white > 0) spriteTint(ctx, name, 0, 0, scale * zoom, c.flip, squash, "#ffffff", white);
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** What each kind of enemy leaves on the floor: slime green, bone grey, ash and ember. Anything else is dark red. */
const STAIN_OF: Record<string, string> = { swampy: "#3f6a2e", tiny_slug: "#3f6a2e", skelet: "#6f6a80", pumpkin_dude: "#5a4a2c", necromancer: "#3d2f5c", ice_zombie: "#5f86a8", tiny_zombie: "#4a5a3a", big_zombie: "#4a5a3a", muddy: "#7a3a16", imp: "#7a2a16", wogol: "#5a2418", chort: "#5a2418", big_demon: "#5a2418", doc: "#3d2f5c" };
interface Stain { x: number; y: number; r: number; colour: string; t0: number; life: number }
const stains: Stain[] = [];
const STAIN_CAP = 70;
/** Leave a mark on the floor at a place, `r` tiles wide. The oldest goes when there are too many. */
function stain(x: number, y: number, r: number, colour: string, life = 16000) {
  if (stains.length >= STAIN_CAP) stains.shift();
  stains.push({ x, y, r, colour, t0: performance.now(), life });
}
/** The stains, under everything that stands on the floor. Each soaks in quickly and fades over its last four seconds. */
function drawStains(now: number) {
  const px = tilePx(), W = canvas.width, H = canvas.height;
  let keep = 0;
  for (const s of stains) {
    const age = now - s.t0;
    if (age >= s.life) continue;
    stains[keep++] = s;
    const [x, y] = toScreen(s.x, s.y), r = s.r * px;
    if (age < 0 || x < -r * 2 || y < -r * 2 || x > W + r * 2 || y > H + r * 2) continue;
    ctx.globalAlpha = 0.5 * Math.min(1, age / 250) * Math.min(1, (s.life - age) / 4000);
    ctx.fillStyle = s.colour;
    ctx.beginPath(); ctx.ellipse(x, y, r * Math.min(1, 0.5 + age / 500), r * 0.55 * Math.min(1, 0.5 + age / 500), 0, 0, 7); ctx.fill();
    for (let i = 0; i < 3; i++) { const an = s.t0 * 0.013 + i * 2.1; ctx.fillRect(Math.round(x + Math.cos(an) * r * 1.25) - scale, Math.round(y + Math.sin(an) * r * 0.75) - scale, scale * 2, scale * 2); }
  }
  stains.length = keep;
  ctx.globalAlpha = 1;
}

// ---------- drawing ----------

/** Rows for a moment in the past, blended between the two snapshots around it. */
function blend(rt: number, now: number) {
  const snaps = S.snaps;
  let a = snaps[0];
  for (const s of snaps) {
    if (s.ms <= rt) a = s;
    if (!s.done && s.ms <= rt) { s.done = true; for (const ev of s.ev) playEvent(ev, now); }
  }
  const b = snaps[Math.min(snaps.length - 1, snaps.indexOf(a) + 1)] ?? a;
  const k = b.ms > a.ms ? Math.min(1, Math.max(0, (rt - a.ms) / (b.ms - a.ms))) : 0;
  return { a, b, k };
}

function draw(now: number, dt: number) {
  syncMusic(now);
  const f = S.floor!;
  const W = canvas.width, H = canvas.height;
  ctx.imageSmoothingEnabled = false;
  if (!S.snaps.length) { ctx.fillStyle = VOID; ctx.fillRect(0, 0, W, H); return; }
  let sNow = serverNow();
  // Hitstop: for a few hundredths of a second after a heavy blow the picture holds still. You can still move.
  if (performance.now() < stopUntil) { now = heldNow; sNow = heldServer; dt = 0; } else { heldNow = now; heldServer = sNow; }
  const { a, b, k } = blend(sNow - INTERP_MS, now);
  const meRow = b.p.get(S.me);
  const ghost = meRow?.[6] === 2;

  // Other players, blended; you, where your own browser has you.
  const players: Drawn[] = [];
  for (const [id, rb] of b.p) {
    const ra = a.p.get(id) ?? rb;
    const mine = id === S.me;
    // A jump (a pull through a door, a blink, a new floor) is not blended.
    const jump = Math.hypot(rb[1] - ra[1], rb[2] - ra[2]) > 3;
    players.push({ id, mine, row: rb, x: mine ? S.x : jump ? rb[1] : ra[1] + (rb[1] - ra[1]) * k, y: mine ? S.y : jump ? rb[2] : ra[2] + (rb[2] - ra[2]) * k, aim: mine ? S.aim : rb[3] });
  }
  // The fog lifts from any room or corridor a player has stood in.
  for (const p of players) {
    if (p.row[6] === 2) continue;
    const reg = f.region[Math.floor(p.x) + Math.floor(p.y) * MAP_W];
    if (reg >= 0) S.seen.add(reg);
  }

  // About 17 tiles from top to bottom at a whole-number zoom; one step further out in a boss room.
  const watch = ghost ? players.find((p) => p.row[6] === 0) ?? players[0] : players.find((p) => p.mine);
  const inBoss = !!f.boss && !!watch && roomAt(f, watch.x, watch.y) === f.boss.room;
  scale = Math.max(2, Math.round(H / (T * 17)) - (inBoss ? 1 : 0));
  const px = tilePx();

  // The camera follows you, leaning toward the cursor. A ghost watches a friend.
  const lean = ghost ? [0, 0] : [((S.mouse.x - W / 2) / px) * 0.12, ((S.mouse.y - H / 2) / px) * 0.12];
  const tx = (watch?.x ?? S.x) + lean[0], ty = (watch?.y ?? S.y) + lean[1];
  const ease = 1 - Math.exp(-dt * 12);
  if (Math.hypot(tx - camX, ty - camY) > 12) { camX = tx; camY = ty; } else { camX += (tx - camX) * ease; camY += (ty - camY) * ease; }
  // Shake: smooth and quick, as strong as the square of the trauma, plus the camera's recoil springing back.
  trauma = Math.max(0, trauma - dt * 1.8);
  const amp = trauma * trauma * 5 * scale * (CALM ? 0.25 : 1);
  const spring = Math.exp(-dt * 16); kickX *= spring; kickY *= spring;
  const shx = amp * (Math.sin(now * 0.083) + Math.sin(now * 0.127 + 1.7)) * 0.5 + kickX * px;
  const shy = amp * (Math.sin(now * 0.097 + 0.6) + Math.sin(now * 0.143 + 2.9)) * 0.5 + kickY * px;

  ctx.fillStyle = VOID;
  ctx.fillRect(0, 0, W, H);
  // Carried off to the void: nothing of the floor is drawn, only the dark, the stars and the door.
  if (meRow?.[6] === 3) { const mine = players.find((p) => p.mine); drawVoid(now, mine); updateHud(now, meRow, players, b); return; }
  ctx.save();
  ctx.translate(Math.round(shx), Math.round(shy));

  // The floor, copied from the painting made when it loaded.
  ctx.drawImage(S.map!, camX * T - W / 2 / scale, camY * T - H / 2 / scale, W / scale, H / scale, 0, 0, W, H);

  // In the Giant's colosseum there is no floor of the tower to copy: the sand and its wall are drawn by hand.
  if (inArena(camX)) drawArena(now);

  // What fights leave on the floor: stains and scorch marks, fading.
  drawStains(now);

  // Fog over rooms and corridors nobody has seen.
  ctx.fillStyle = VOID;
  const cover = (x: number, y: number, w: number, h: number) => { const [ax, ay] = toScreen(x, y); ctx.fillRect(Math.floor(ax), Math.floor(ay), Math.ceil(w * px) + 1, Math.ceil(h * px) + 1); };
  for (const r of f.rooms) if (!S.seen.has(r.id)) cover(r.x - 1, r.y - 2, r.w + 2, r.h + 3);
  for (const c of f.corridors) if (!S.seen.has(f.rooms.length + c.id)) { if (c.h === 3) cover(c.x, c.y - 2, c.w, c.h + 3); else cover(c.x - 1, c.y, c.w + 2, c.h); }

  // Shut doors.
  for (const room of S.locked) for (const [dx, dy] of S.doorTiles.get(room) ?? []) {
    const [ax, ay] = toScreen(dx, dy);
    if (room === f.hidden?.room) {
      // A cracked wall: stone like the rest, with a dark split and a glint that gives it away.
      ctx.fillStyle = "#5d566e"; ctx.fillRect(ax, ay, px, px);
      ctx.fillStyle = "#746c86"; ctx.fillRect(ax, ay, px, 3 * scale);
      ctx.strokeStyle = "#2b1d3a"; ctx.lineWidth = Math.max(1, scale * 1.2); ctx.beginPath();
      ctx.moveTo(ax + px * 0.5, ay); ctx.lineTo(ax + px * 0.35, ay + px * 0.35); ctx.lineTo(ax + px * 0.62, ay + px * 0.55); ctx.lineTo(ax + px * 0.42, ay + px);
      ctx.moveTo(ax + px * 0.62, ay + px * 0.55); ctx.lineTo(ax + px * 0.9, ay + px * 0.7); ctx.stroke();
      if (Math.sin(now / 260 + dx + dy) > 0.6) { ctx.fillStyle = "#fff6d6"; ctx.fillRect(ax + px * 0.34, ay + px * 0.33, scale * 1.5, scale * 1.5); }
      continue;
    }
    ctx.fillStyle = "#6b3f24"; ctx.fillRect(ax, ay, px, px);
    ctx.fillStyle = "#8a5632"; ctx.fillRect(ax + scale, ay + scale, px - 2 * scale, px - 2 * scale);
    ctx.fillStyle = "#3b2a4a"; ctx.fillRect(ax + px / 2 - scale / 2, ay, scale, px);
    ctx.fillStyle = "#f2b33d"; ctx.fillRect(ax + 3 * scale, ay + 3 * scale, 2 * scale, 2 * scale); ctx.fillRect(ax + px - 5 * scale, ay + px - 5 * scale, 2 * scale, 2 * scale);
  }

  drawExits(f, now);
  drawElevator(f, b.el, now);
  drawGoals(f, now);
  drawProps(f, now);
  drawFight(f, sNow, now);
  drawZones(sNow, now);
  for (const t of S.traps.values()) {
    // A set trap: its spikes, inside a thin red ring that turns slowly, with a glint now and then.
    const [x, y] = toScreen(t.x, t.y + 0.4), [cx, cy] = toScreen(t.x, t.y);
    ctx.beginPath(); ctx.arc(cx, cy, tilePx() * 0.8, 0, 7); ctx.lineWidth = scale; ctx.setLineDash([scale * 2, scale * 3]); ctx.lineDashOffset = now / 90; ctx.strokeStyle = "rgba(255, 122, 132, 0.7)"; ctx.stroke(); ctx.setLineDash([]);
    sprite(ctx, "floor_spikes_anim_f3", x, y, scale * 0.8);
    if (Math.sin(now / 300 + t.x * 3) > 0.96) { ctx.fillStyle = "#fff"; ctx.fillRect(cx - scale, cy - tilePx() * 0.3, scale * 2, scale * 2); }
  }
  drawTelegraphs(sNow, now);

  // Everyone and everything, from the back of the room to the front.
  const things: { y: number; draw: () => void }[] = [];
  for (const [id, rb] of b.e) {
    const ra = a.e.get(id);
    if (!ra && k < 1) continue;
    const jump = !!ra && Math.hypot(rb[2] - ra[2], rb[3] - ra[3]) > 3;
    let x = ra && !jump ? ra[2] + (rb[2] - ra[2]) * k : rb[2], y = ra && !jump ? ra[3] + (rb[3] - ra[3]) * k : rb[3];
    // A jumper in the air: for the last moments before it lands it flies in an arc from where it crouched to its circle.
    const jp = jumps.get(id);
    let lift = 0;
    if (jp) {
      // Stunned, frozen or otherwise stopped before it left the ground: no jump.
      if (now > jp.land + 150 || (rb[5] !== 1 && now < jp.land - 60)) jumps.delete(id);
      else if (now >= jp.up) {
        const part = Math.min(1, (now - jp.up) / (jp.land - jp.up)), ease = part * part * (3 - 2 * part);
        x = jp.x0 + (jp.x1 - jp.x0) * ease; y = jp.y0 + (jp.y1 - jp.y0) * ease; lift = Math.sin(Math.PI * part) * 1.8;
      } else { jp.x0 = x; jp.y0 = y; }
    }
    const air = lift;
    things.push({ y, draw: () => { if (air > 0.05) shadow(...toScreen(x, y + 0.4), tilePx() * 0.35); drawEnemy(rb, ra, x, y - air, now); } });
  }
  // Warriors of light from a Holy Company: pale gold knights.
  for (const tr of islandTrees) {
    const [tx2, ty2] = toScreen(tr.x, tr.y);
    if (tx2 < -px * 4 || ty2 < -px * 2 || tx2 > W + px * 4 || ty2 > H + px * 8) continue;
    things.push({ y: tr.y - 0.3, draw: () => {
      // Whoever stands behind the crown of a tree can still be seen through it.
      const hid = players.some((p) => p.row[6] !== 2 && Math.abs(p.x - tr.x) < 2.2 && p.y < tr.y - 0.2 && p.y > tr.y - 4.6);
      shadow(tx2, ty2, px * 1.1);
      ctx.globalAlpha = hid ? 0.45 : 1; ppProp(ctx, 3, 3, 3, 3, tx2, ty2 + scale * 2, scale); ctx.globalAlpha = 1;
    } });
  }
  const keeper = f.open?.collector;
  if (keeper) things.push({ y: keeper.y, draw: () => {
    // The Wandering Collector: a masked doctor on a blue rug, his scrolls and boxes about him, a lamp at each side.
    const [mx, my] = toScreen(keeper.x, keeper.y + 0.4);
    if (mx < -px * 6 || my < -px * 6 || mx > W + px * 6 || my > H + px * 6) return;
    ctx.fillStyle = "#274a7a"; ctx.fillRect(mx - px * 1.6, my - px * 0.55, px * 3.2, px * 1.2);
    ctx.strokeStyle = "#7fe3ff"; ctx.lineWidth = scale; ctx.strokeRect(mx - px * 1.6 + scale * 2, my - px * 0.55 + scale * 2, px * 3.2 - scale * 4, px * 1.2 - scale * 4);
    ppProp(ctx, 0, 0, 1, 1, mx - px * 2.4, my - px * 0.5, scale); ppProp(ctx, 0, 1, 1, 1, mx + px * 2.4, my + px * 0.1, scale); ppProp(ctx, 3, 0, 1, 1, mx + px * 2.3, my - px * 0.7, scale);
    for (const side of [-1, 1]) { ppProp(ctx, 1, 3, 1, 1, mx + side * px * 1.5, my - px * 0.7, scale); glow(keeper.x + side * 1.5, keeper.y - 0.9, 1.3, "#ffb04a", 0.22 + 0.06 * Math.sin(now / 130 + side)); }
    shadow(mx, my, px * 0.36);
    sprite(ctx, frame("doc", "idle", now), mx, my, scale * 1.15);
    // A scroll turning slowly in the air over his hand.
    const sy2 = my - px * 1.9 + Math.sin(now / 420) * px * 0.08;
    ctx.save(); ctx.translate(mx + px * 0.65, sy2); ctx.rotate(Math.sin(now / 800) * 0.25);
    ctx.fillStyle = "#f4e9d0"; ctx.fillRect(-px * 0.2, -px * 0.14, px * 0.4, px * 0.28); ctx.fillStyle = "#b08a4a"; ctx.fillRect(-px * 0.24, -px * 0.16, scale * 1.5, px * 0.32); ctx.fillRect(px * 0.2, -px * 0.16, scale * 1.5, px * 0.32);
    ctx.fillStyle = "#1f6f8a"; ctx.fillRect(-px * 0.1, -px * 0.03, px * 0.2, scale);
    ctx.restore();
    glow(keeper.x + 0.65, keeper.y - 1.5, 1.2, "#7fe3ff", 0.25 + 0.1 * Math.sin(now / 300));
    label("Wandering Collector", mx, my - px * 2.5, "#9fe9ff", 0.8);
  } });
  for (const sp of spiritsNow) things.push({ y: sp[1], draw: () => {
    const [wx2, wy2] = toScreen(sp[0], sp[1] + 0.4);
    glow(sp[0], sp[1] - 0.4, 1.6, "#ffe58a", 0.4);
    ctx.globalAlpha = 0.8; sprite(ctx, frame("knight_m", "run", now), wx2, wy2, scale); ctx.globalAlpha = 1;
    spriteTint(ctx, frame("knight_m", "run", now), wx2, wy2, scale, false, 1, "#ffe9a8", 0.6);
  } });
  for (const p of players) if (p.row[6] !== 3) things.push({ y: p.y, draw: () => (p.row[6] === 2 ? drawGhost(p, now) : drawPlayer(p, now)) });
  // The fallen, collapsing where they died, and everything in flight, each in its place from back to front.
  for (let i = corpses.length - 1; i >= 0; i--) if (now - corpses[i].t0 >= corpses[i].life) corpses.splice(i, 1);
  for (const c of corpses) things.push({ y: c.y - 0.05, draw: () => drawCorpse(c, now) });
  for (const at of flyShots(f, sNow)) things.push({ y: at.y + 0.3, draw: () => drawShot(at, sNow) });
  things.sort((m, n) => m.y - n.y);
  for (const t of things) t.draw();

  for (const p of players) if (p.row[6] === 0) drawHeld(p, now);
  stepParts(dt);
  drawParts(false);
  // A Monk's Lifeline: a soft pink thread from the Monk to the one it heals.
  for (const p of players) {
    const held = p.id === S.me ? S.chan === "lifeline" : p.row[10] === 4;
    const to = held ? players.find((o) => o.id === lifelines.get(p.id)) : undefined;
    if (!held || !to) continue;
    const [ax, ay] = toScreen(p.x, p.y - 0.6), [bx, by] = toScreen(to.x, to.y - 0.6);
    ctx.lineCap = "round";
    for (const [w, alpha, colour] of [[6, 0.25, "#ff9db8"], [2.5, 0.9, "#fff0f4"]] as const) {
      ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = scale * w;
      ctx.beginPath(); ctx.moveTo(ax, ay);
      const mx = (ax + bx) / 2 + Math.sin(now / 180) * px * 0.3, my = (ay + by) / 2 - px * 0.6;
      ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke();
    }
    ctx.globalAlpha = 1; ctx.lineCap = "butt";
    glow(to.x, to.y - 0.5, 1.4, "#ff9db8", 0.35 + 0.1 * Math.sin(now / 120));
    if (Math.random() < 0.2) emit(SPARK, to.x + (Math.random() - 0.5) * 0.6, to.y, 1, "#ffc2d3", { z: 0.4, up: 1.8, life: 0.6, speed: 0.3 });
  }
  drawFx(now);
  drawQuake(now, dt);
  // What enemies have let fly: a bright head and a short tail, moved on from where the last snapshot had it.
  const since = Math.min(0.2, (performance.now() - S.boltsAt) / 1000);
  for (const bt of S.bolts) {
    const bx = bt[1] + bt[3] * since, by = bt[2] + bt[4] * since, colour = BOLT_COLOUR[bt[5]] ?? "#fff", big = bt[5] === 1 || bt[5] === 3;
    const [hx, hy] = toScreen(bx, by - 0.5), sp = Math.hypot(bt[3], bt[4]) || 1, tail = big ? 0.5 : 0.9;
    const [tx, ty] = toScreen(bx - (bt[3] / sp) * tail, by - 0.5 - (bt[4] / sp) * tail);
    shadow(...toScreen(bx, by), px * (big ? 0.3 : 0.18));
    ctx.strokeStyle = colour; ctx.lineCap = "round"; ctx.lineWidth = px * (big ? 0.5 : 0.2); ctx.globalAlpha = 0.6;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke(); ctx.globalAlpha = 1; ctx.lineCap = "butt";
    ctx.beginPath(); ctx.arc(hx, hy, px * (big ? 0.38 + 0.05 * Math.sin(now / 80) : 0.17), 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = scale * 1.5; ctx.strokeStyle = colour; ctx.stroke();
    glow(bx, by - 0.5, big ? 1.5 : 1, colour, 0.55);
  }
  // The tower is dim, so that fire, lightning and anything else that glows lights the ground around it. Each player carries a little light.
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = "rgba(10, 6, 22, 0.2)"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
  for (const p of players) if (p.row[6] !== 2) glow(p.x, p.y - 0.4, 2.6, "#ffd9a0", 0.12);
  drawBloom();
  ctx.restore();
  // Darkness: only what is close to you can be seen.
  if (S.fight?.m === "dark" && watch && roomAt(f, watch.x, watch.y) === S.fight.room) {
    const [dx, dy] = toScreen(watch.x, watch.y);
    const sight = DARK_SIGHT * px;
    const g = ctx.createRadialGradient(dx, dy, sight * 0.55, dx, dy, sight);
    g.addColorStop(0, "rgba(20, 12, 30, 0)"); g.addColorStop(1, "rgba(20, 12, 30, 0.96)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  drawFog(players);
  if (S.dark && watch) {
    // A dark floor: only what is close can be seen, even on ground already walked.
    const [dx, dy] = toScreen(watch.x, watch.y), sight = DARK_FLOOR.sight * px;
    const g = ctx.createRadialGradient(dx, dy, sight * 0.5, dx, dy, sight);
    g.addColorStop(0, "rgba(12, 8, 22, 0)"); g.addColorStop(1, "rgba(12, 8, 22, 0.9)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const wash = 1 - (now - S.flash.t0) / 280;
  if (wash > 0) { ctx.globalAlpha = 0.3 * wash; ctx.fillStyle = S.flash.colour; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }

  drawMinimap(f, players);
  updateHud(now, meRow, players, b);
}

/** Open doorways of a cleared room glow, brightest where nobody has been yet; and each door shows what the room behind it pays. */
function drawExits(f: Floor, now: number) {
  const px = tilePx();
  for (const room of f.rooms) {
    if (S.rooms[room.id] !== 2 || !S.seen.has(room.id)) continue;
    const fresh = now - (S.clearedAt.get(room.id) ?? -1e9) < 4000;
    for (const [dx, dy] of S.doorTiles.get(room.id) ?? []) {
      const unseen = !S.seen.has(f.region[dx + dy * MAP_W]);
      if (!unseen && !fresh) continue;
      if (S.locked.has(f.door[dx + dy * MAP_W])) continue;
      const [ax, ay] = toScreen(dx, dy);
      const pulse = 0.5 + 0.5 * Math.sin(now / 260);
      const g = ctx.createRadialGradient(ax + px / 2, ay + px / 2, 0, ax + px / 2, ay + px / 2, px * 1.6);
      g.addColorStop(0, `rgba(255, 224, 120, ${0.55 + 0.3 * pulse})`); g.addColorStop(1, "rgba(255, 224, 120, 0)");
      ctx.fillStyle = g; ctx.fillRect(ax - px * 1.2, ay - px * 1.2, px * 3.4, px * 3.4);
    }
    for (const d of room.doors) {
      const kind = S.rewards[d.to], mod = S.mods[d.to];
      if ((!kind && !mod) || S.rooms[d.to] !== 0) continue;
      // The door itself is two tiles out from this spot, away from the room's middle.
      const side = Number.isInteger(d.y);
      const wx = d.x + (side ? 0 : d.x > room.x + room.w / 2 ? 1.2 : -1.2), wy = d.y + (side ? (d.y > room.y + room.h / 2 ? 1.2 : -1.2) : 0);
      const [bx, by] = toScreen(wx, wy - 0.2 + 0.08 * Math.sin(now / 300));
      rewardIcon(kind, bx, by, px * 0.62, !!mod);
    }
  }
}

/**
 * A round badge for what a room holds, ringed in its chest's colour: a sword for gear, a diamond for a Lesser Blessing,
 * a question mark for a mystery, a skull for a champion or the boss. A red spark means the fight has a modifier;
 * a room with a modifier and no chest shows only the spark.
 */
function rewardIcon(kind: RewardKind | "", x: number, y: number, r: number, mod = false) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = "#f4e9d0"; ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.2); ctx.strokeStyle = kind ? CHEST_COLOUR[kind] ?? "#3b2a4a" : "#3b2a4a"; ctx.stroke();
  const z = r / 9;
  const spark = (sx: number, sy: number, size: number) => { ctx.beginPath(); ctx.moveTo(sx, sy - size); ctx.lineTo(sx + size * 0.6, sy); ctx.lineTo(sx, sy + size); ctx.lineTo(sx - size * 0.6, sy); ctx.closePath(); ctx.fillStyle = "#d94b3d"; ctx.fill(); ctx.lineWidth = Math.max(1, r * 0.08); ctx.strokeStyle = "#3b2a4a"; ctx.stroke(); };
  if (kind === "gear") spriteTurned(ctx, "weapon_regular_sword", x - r * 0.35, y + r * 0.35, z * 0.75, Math.PI / 4, 0);
  else if (kind === "arms") { spriteTurned(ctx, "weapon_duel_sword", x - r * 0.35, y + r * 0.35, z * 0.7, Math.PI / 4, 0); spriteTurned(ctx, "weapon_duel_sword", x + r * 0.35, y + r * 0.35, z * 0.7, -Math.PI / 4, 0); }
  else if (kind === "forge") spriteTurned(ctx, "weapon_hammer", x - r * 0.3, y + r * 0.4, z * 0.7, Math.PI / 5, 0);
  else if (kind === "boss" || kind === "champion") sprite(ctx, "skull", x, y + r * 0.7, z * 0.85);
  else if (kind === "sigil") {
    ctx.beginPath(); ctx.moveTo(x, y - r * 0.6); ctx.lineTo(x + r * 0.45, y); ctx.lineTo(x, y + r * 0.6); ctx.lineTo(x - r * 0.45, y); ctx.closePath();
    ctx.fillStyle = CHEST_COLOUR.sigil; ctx.fill();
  } else if (kind === "mystery") {
    ctx.font = `700 ${Math.round(r * 1.3)}px "Baloo 2", sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = CHEST_COLOUR.mystery; ctx.fillText("?", x, y + r * 0.08);
  } else spark(x, y, r * 0.6);
  if (mod && kind) spark(x + r * 0.75, y - r * 0.75, r * 0.42);
}

/**
 * The developer console (the ` key): jump to a floor, put down a chest, call up an enemy, and so on. For testing.
 * A run it was used on says "(dev)" beside its floor number.
 */
function openDev() {
  let el = document.querySelector<HTMLElement>("#dev");
  if (el) { el.hidden = !el.hidden; return; }
  el = document.createElement("div");
  el.id = "dev";
  const opt = (list: string[]) => list.map((x) => `<option>${x}</option>`).join("");
  el.innerHTML = `<h3>Developer console <button data-x>×</button></h3>
    <label>Floor <select data-a="floor">${opt(Array.from({ length: S.lastFloor }, (_, i) => String(i + 1)))}</select><button data-c="floor">Go</button></label>
    <label>Level <select data-a="lvl">${opt(["1", "2", "3"])}</select><button data-c="lvl">Go to its first floor</button></label>
    <label>Chest <select data-a="chest">${opt(["gear", "sigil", "gold", "mystery", "champion", "forge", "arms"])}</select><button data-c="chest">Put down</button></label>
    <label>Enemy <select data-a="spawn">${opt(ENEMY_TYPES.filter((t) => t !== "barrel" && t !== "frostbarrel" && t !== "rift"))}</select><button data-c="spawn">Call up</button></label>
    <label>Go to <select data-a="at">${opt(["gate", "goal", "shop", "shrine", "slots", "vault", "event", "quest", "pool", "jump", "vein", "acid", "merchant", "mystic", "summoner"])}</select><button data-c="at">Go</button></label>
    <p><button data-c="gold">+500 gold</button><button data-c="level">Level up</button><button data-c="heal">Heal all</button><button data-c="kill">Kill near</button><button data-c="goal">Finish goal</button><button data-c="gate">To the lift</button><button data-c="quake">Quake</button><button data-c="haunt">Call the Haunt</button><button data-c="napper">Call the Voidnapper</button><button data-c="sorcerer">Call the Mad Sorcerer</button><button data-c="charm">Give me a Spell Charm</button><button data-c="void">To the void</button><button data-c="warden">To the guardian</button><button data-c="pick">Pickaxe and ore</button></p>
    <small>Press \` to close. Anyone in the room can use this.</small>`;
  $("#game").append(el);
  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    if (b.dataset.x !== undefined) { el!.hidden = true; return; }
    const cmd = b.dataset.c!, pickEl = el!.querySelector<HTMLSelectElement>(`select[data-a="${cmd}"]`);
    if (cmd === "lvl") send({ t: "devcmd", cmd: "floor", arg: String((+pickEl!.value - 1) * (S.lastFloor === 9 ? 3 : 5) + 1) });
    else send({ t: "devcmd", cmd, arg: pickEl?.value ?? "" });
    S.devUsed = true;
    b.blur();
  });
}

/** What each class's knack is called on its chip (see KNACK in the rules). */
const KNACK_NAME: Record<ClassId, string> = { ranger: "Quick shots", monk: "Fleet", crusader: "Braced", wizard: "Next hit +50%" };
/** What each kind of floor goal is called: the order given at the start, and one of its three things. */
const GOAL_TEXT: Record<string, [string, string, string]> = {
  hunt: ["Kill the three captains to open the lift", "captain", "captains"],
  levers: ["Pull the three levers to open the lift", "lever", "levers"],
  seals: ["Break the three seals to open the lift", "seal", "seals"],
};
let objHtml = "";
/** The list under the map: what the lift is waiting for, one line each, ticked off as they are done. */
function objectivesHtml(): string {
  const f = S.floor;
  if (!f?.open) return "";
  const line = (text: string, done: boolean, now = false) => `<li class="${done ? "done" : now ? "now" : ""}">${text}</li>`;
  const rows: string[] = [];
  if (f.boss) {
    const dead = S.rooms[f.boss.room] === 2;
    rows.push(line("Find the boss's hall", S.liftFound || dead), line("Kill the boss", dead));
  } else {
    const verb = ({ hunt: "Kill captain", levers: "Pull lever", seals: "Break seal" } as Record<string, string>)[S.goal.kind] ?? "";
    S.goal.st.forEach((st, i) => rows.push(line(`${verb} ${i + 1}`, st === 2, st === 1)));
  }
  rows.push(line("Take the lift", false));
  // A guardian is on this floor: how long until it leaves. Its place is the gold crown on the map.
  if (warden) { const left = Math.max(0, Math.ceil(warden.secs - (serverNow() - S.fl0) / 1000)); rows.push(`<li class="guardian">Guardian leaves in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}</li>`); }
  return `<h3>Map objectives:</h3><ul>${rows.join("")}</ul>`;
}
/** "2 of 3 captains" and so on; nothing where the floor has no goal. */
function goalLine(): string {
  const words = GOAL_TEXT[S.goal.kind];
  if (!words) return "";
  const done = S.goal.st.filter((x) => x === 2).length;
  return done >= S.goal.st.length ? "The lift is open" : `${words[2][0].toUpperCase()}${words[2].slice(1)}: ${done} of ${S.goal.st.length}`;
}
/** Will the lift take the party up now? */
function liftOpen(): boolean {
  const f = S.floor;
  if (!f?.open) return true;
  return f.boss ? S.rooms[f.boss.room] === 2 : S.goal.st.every((x) => x === 2);
}
/** The lever or seal within reach that still needs doing, or -1. */
function nearGoal(): number {
  const f = S.floor;
  if (!f?.open || S.goal.kind === "hunt" || !S.goal.kind) return -1;
  return f.open.goals.findIndex((g, i) => S.goal.st[i] === 0 && Math.hypot(g.x - S.x, g.y - S.y) <= 2.2);
}

/** A stone bowl on a stand with a fire in it. */
function brazier(wx: number, wy: number, colour: string, now: number) {
  const px = tilePx(), [x, y] = toScreen(wx, wy);
  ctx.beginPath(); ctx.ellipse(x, y + px * 0.25, px * 0.5, px * 0.18, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
  ctx.fillStyle = "#6b5d50"; ctx.strokeStyle = "#2b1d3a"; ctx.lineWidth = scale;
  ctx.fillRect(x - px * 0.12, y - px * 0.7, px * 0.24, px * 0.95); ctx.strokeRect(x - px * 0.12, y - px * 0.7, px * 0.24, px * 0.95);
  ctx.beginPath(); ctx.moveTo(x - px * 0.5, y - px * 1.05); ctx.lineTo(x + px * 0.5, y - px * 1.05); ctx.lineTo(x + px * 0.3, y - px * 0.65); ctx.lineTo(x - px * 0.3, y - px * 0.65); ctx.closePath(); ctx.fillStyle = "#8f7566"; ctx.fill(); ctx.stroke();
  const f = 0.8 + 0.2 * Math.sin(now / 90 + wx * 3);
  ctx.beginPath(); ctx.moveTo(x - px * 0.3, y - px * 1.05); ctx.quadraticCurveTo(x - px * 0.1, y - px * (1.5 + 0.4 * f), x, y - px * (1.75 + 0.3 * f)); ctx.quadraticCurveTo(x + px * 0.1, y - px * (1.5 + 0.4 * f), x + px * 0.3, y - px * 1.05); ctx.closePath(); ctx.fillStyle = colour; ctx.fill();
  ctx.beginPath(); ctx.ellipse(x, y - px * 1.2, px * 0.12, px * 0.2 * f, 0, 0, 7); ctx.fillStyle = "#ffe9a8"; ctx.fill();
  glow(wx, wy - 1.3, 1.5, colour, 0.35 * f);
  if (Math.random() < 0.08) emit(EMBER, wx, wy, 1, colour, { z: 1.4, up: 1.6, life: 0.8, speed: 0.3 });
}
/** The six small stones round a challenge stone: the ones behind it (`back`) or the ones in front. */
function ringStones(site: { x: number; y: number }, back: boolean) {
  for (let k = 0; k < 6; k++) {
    const an = (k * Math.PI) / 3 + 0.5, behind = Math.sin(an) < 0;
    if (behind === back) post(site.x + Math.cos(an) * 3, site.y + Math.sin(an) * 1.8, S.event.st === 1 && k < S.event.wave * 2 ? "#ff5a4a" : "#6b5d50");
  }
}
/** A short stone post with a coloured cap. */
function post(wx: number, wy: number, cap: string) {
  const px = tilePx(), [x, y] = toScreen(wx, wy);
  ctx.beginPath(); ctx.ellipse(x, y + px * 0.2, px * 0.34, px * 0.13, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
  ctx.fillStyle = "#8f7566"; ctx.strokeStyle = "#2b1d3a"; ctx.lineWidth = scale;
  ctx.fillRect(x - px * 0.2, y - px * 0.75, px * 0.4, px * 0.95); ctx.strokeRect(x - px * 0.2, y - px * 0.75, px * 0.4, px * 0.95);
  ctx.fillStyle = cap; ctx.fillRect(x - px * 0.26, y - px * 0.95, px * 0.52, px * 0.24); ctx.strokeRect(x - px * 0.26, y - px * 0.95, px * 0.52, px * 0.24);
}

/** The levers and seals of an open floor's goal. */
function drawGoals(f: Floor, now: number) {
  if (!f.open) return;
  const px = tilePx();
  const v = f.open.vault;
  if (v) {
    // A champion's vault: a ring of red runes where the champion waits.
    const [x, y] = toScreen(v.x, v.y);
    if (x > -px * 4 && y > -px * 4 && x < canvas.width + px * 4 && y < canvas.height + px * 4) {
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.55);
      ctx.lineWidth = scale * 2; ctx.strokeStyle = "rgba(217, 75, 61, 0.8)"; ctx.setLineDash([scale * 6, scale * 5]); ctx.lineDashOffset = now / 90;
      ctx.beginPath(); ctx.arc(0, 0, px * 2.6, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
      // Four braziers burning red stand round the ring.
      // They stay when the champion is dead, burning low and pale.
      for (const [ox, oy] of [[-3, -1.6], [3, -1.6], [-3, 1.6], [3, 1.6]]) brazier(v.x + ox, v.y + oy, S.vaultDone ? "#9a8f80" : "#ff5a3c", now);
    }
  }
  // Pools of acid or lava lying on the ground.
  const lava = f.open.theme === "palace";
  for (const o of f.open.pools) {
    const [x, y] = toScreen(o.x, o.y);
    if (x < -px * 5 || y < -px * 5 || x > canvas.width + px * 5 || y > canvas.height + px * 5) continue;
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.62);
    ctx.beginPath();
    for (let k = 0; k <= 16; k++) { const an = (k / 16) * 6.283, rr = o.r * px * (0.9 + 0.1 * Math.sin(k * 2.3 + o.x) + 0.03 * Math.sin(now / 500 + k)); if (k) ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); else ctx.moveTo(Math.cos(an) * rr, Math.sin(an) * rr); }
    ctx.closePath();
    ctx.fillStyle = lava ? "#e8541e" : "#6fbf2a"; ctx.fill(); ctx.lineWidth = scale * 2; ctx.strokeStyle = lava ? "#7a1d0a" : "#2f5a12"; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(-o.r * px * 0.2, -o.r * px * 0.15, o.r * px * 0.45, o.r * px * 0.3, 0, 0, 7); ctx.fillStyle = lava ? "#ffb04a" : "#b6f06a"; ctx.globalAlpha = 0.6; ctx.fill(); ctx.globalAlpha = 1;
    ctx.restore();
    glow(o.x, o.y, o.r * 1.5, lava ? "#ff7a2e" : "#8fe84a", 0.3);
    if (Math.random() < 0.05) emit(lava ? EMBER : DUST, o.x + (Math.random() - 0.5) * o.r, o.y + (Math.random() - 0.5) * o.r * 0.6, 1, lava ? "#ffc04a" : "#c9f58a", { z: 0.1, up: 1.4, life: 0.8, speed: 0.2 });
  }
  f.open.veins.forEach((v, i) => {
    // A vein of ore: a lump of rock with blue crystal in it; plain rock once it is mined out.
    const [x, y] = toScreen(v.x, v.y);
    if (x < -px * 4 || y < -px * 4 || x > canvas.width + px * 4 || y > canvas.height + px * 4) return;
    const done = S.veinsDone.includes(i), mine = S.mining?.i === i ? S.mining : null;
    ctx.beginPath(); ctx.ellipse(x, y + px * 0.3, px * 1.1, px * 0.35, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
    ctx.fillStyle = "#6b5d50"; ctx.strokeStyle = "#2b1d3a"; ctx.lineWidth = scale;
    ctx.beginPath(); ctx.moveTo(x - px, y + px * 0.3); ctx.lineTo(x - px * 0.7, y - px * 0.7); ctx.lineTo(x - px * 0.1, y - px * 1.2); ctx.lineTo(x + px * 0.6, y - px * 0.8); ctx.lineTo(x + px, y + px * 0.3); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (!done) {
      ctx.fillStyle = "#58c9ff";
      for (const [ox, oy, sz] of [[-0.45, -0.3, 0.22], [0.1, -0.75, 0.26], [0.45, -0.2, 0.2]]) { ctx.beginPath(); ctx.moveTo(x + px * ox, y + px * (oy - sz)); ctx.lineTo(x + px * (ox + sz * 0.7), y + px * oy); ctx.lineTo(x + px * ox, y + px * (oy + sz)); ctx.lineTo(x + px * (ox - sz * 0.7), y + px * oy); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      glow(v.x, v.y - 0.5, 1.4, "#58c9ff", 0.25 + 0.1 * Math.sin(now / 350 + i));
    }
    if (mine) { bar(x, y - px * 1.6, px * 2.2, 1 - mine.left / HAP.vein.secs, "#58c9ff"); if (Math.random() < 0.3) emit(SPARK, v.x + (Math.random() - 0.5), v.y - 0.5, 1, "#bfeaff", { z: 0.5, speed: 3 }); }
  });
  f.open.wells.forEach((w, i) => {
    // A pool: a stone basin of red or blue water. Pale once you have drunk from it.
    const [x, y] = toScreen(w.x, w.y);
    if (x < -px * 4 || y < -px * 4 || x > canvas.width + px * 4 || y > canvas.height + px * 4) return;
    const used = S.wells.includes(`${S.floorNo}:${i}`), water = used ? "#8a8296" : w.kind === "hp" ? "#e2455a" : "#3f8cff";
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.6);
    ctx.beginPath(); ctx.arc(0, 0, px * 1.5, 0, 7); ctx.fillStyle = "#8f7566"; ctx.fill(); ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#2b1d3a"; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, px * 1.15, 0, 7); ctx.fillStyle = water; ctx.fill(); ctx.stroke();
    if (!used) { ctx.beginPath(); ctx.arc(px * 0.3 * Math.sin(now / 900), -px * 0.2, px * (0.35 + 0.25 * ((now / 1200) % 1)), 0, 7); ctx.strokeStyle = "rgba(255, 255, 255, 0.5)"; ctx.lineWidth = scale; ctx.stroke(); }
    ctx.restore();
    if (!used) { glow(w.x, w.y, 2.2, water, 0.4); if (Math.random() < 0.08) emit(SPARK, w.x + (Math.random() - 0.5) * 1.6, w.y, 1, w.kind === "hp" ? "#ffb3bd" : "#bfe0ff", { z: 0.2, up: 1.4, life: 0.9, speed: 0.2 }); }
  });
  f.open.jumps.forEach((j) => {
    // A jump point: a ring of teal runes between two short posts.
    if (!j) return;
    const [x, y] = toScreen(j.x, j.y);
    if (x < -px * 4 || y < -px * 4 || x > canvas.width + px * 4 || y > canvas.height + px * 4) return;
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.6);
    ctx.lineWidth = scale * 2; ctx.strokeStyle = "#3fe0c5";
    ctx.beginPath(); ctx.arc(0, 0, px * 1.3, 0, 7); ctx.stroke();
    ctx.setLineDash([scale * 5, scale * 5]); ctx.lineDashOffset = now / 60; ctx.beginPath(); ctx.arc(0, 0, px * 0.85, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    for (let k = 0; k < 4; k++) { const an = now / 1500 + (k * Math.PI) / 2; ctx.beginPath(); ctx.moveTo(Math.cos(an) * px * 0.3, Math.sin(an) * px * 0.3); ctx.lineTo(Math.cos(an) * px * 0.85, Math.sin(an) * px * 0.85); ctx.stroke(); }
    ctx.restore();
    post(j.x - 1.5, j.y, "#3fe0c5"); post(j.x + 1.5, j.y, "#3fe0c5");
    glow(j.x, j.y, 2, "#3fe0c5", 0.3 + 0.08 * Math.sin(now / 300));
  });
  const site = f.open.event;
  // An event's stones, posts and plinth stay where they are once it is over.
  if (site) {
    const [x, y] = toScreen(site.x, site.y);
    if (x > -px * 6 && y > -px * 6 && x < canvas.width + px * 6 && y < canvas.height + px * 6) {
      if (site.kind === "horde") {
        // A war banner on a pole: red, and it shows the time left once the horde is called.
        ctx.beginPath(); ctx.ellipse(x, y + px * 0.3, px * 0.6, px * 0.2, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
        ctx.fillStyle = "#5c4a33"; ctx.fillRect(x - scale * 1.5, y - px * 3, scale * 3, px * 3.2);
        const wavey = Math.sin(now / 300) * px * 0.12;
        ctx.beginPath(); ctx.moveTo(x + scale * 1.5, y - px * 2.9); ctx.lineTo(x + px * 1.4, y - px * 2.6 + wavey); ctx.lineTo(x + px * 1.1, y - px * 2.1); ctx.lineTo(x + px * 1.4, y - px * 1.6 - wavey); ctx.lineTo(x + scale * 1.5, y - px * 1.5); ctx.closePath();
        ctx.fillStyle = S.event.st === 2 ? "#6b5d50" : "#c0392b"; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = "#2b1d3a"; ctx.stroke();
        if (S.event.st === 1) label(String(Math.max(0, HAP.horde.secs - S.event.held)), x, y - px * 3.6, "#fff6d6", 1.3);
        else if (S.event.st === 0) glow(site.x, site.y - 2, 1.4, "#ff5a4a", 0.25);
      } else
      if (site.kind === "ring") {
        // A ring of fire around the stone: bright while the challenge runs.
        const lit = S.event.st === 1;
        ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.6);
        ctx.beginPath(); ctx.arc(0, 0, OPEN.event.ringR * px, 0, 7); ctx.lineWidth = scale * (lit ? 4 : 2); ctx.strokeStyle = lit ? "#ff7a2e" : "rgba(255, 122, 46, 0.45)"; ctx.setLineDash(lit ? [] : [scale * 8, scale * 8]); ctx.stroke(); ctx.setLineDash([]);
        ctx.restore();
        for (let k = 0; k < 14; k++) { const an = (k * Math.PI) / 7 + now / 4000; const fx = site.x + Math.cos(an) * OPEN.event.ringR, fy = site.y + Math.sin(an) * OPEN.event.ringR * 0.6; glow(fx, fy, lit ? 1.3 : 0.7, "#ff7a2e", lit ? 0.4 : 0.18); if (lit && Math.random() < 0.12) emit(EMBER, fx, fy, 1, "#ffb04a", { z: 0.2, up: 2, life: 0.7, speed: 0.3 }); }
      }
      if (site.kind === "crystal") {
        // A blue crystal on a plinth, with its health under it while it is guarded.
        const bob = Math.sin(now / 400) * px * 0.1;
        ctx.beginPath(); ctx.ellipse(x, y + px * 0.3, px * 0.9, px * 0.3, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
        ctx.fillStyle = "#8f7566"; ctx.strokeStyle = "#2b1d3a"; ctx.lineWidth = scale; ctx.fillRect(x - px * 0.6, y - px * 0.2, px * 1.2, px * 0.5); ctx.strokeRect(x - px * 0.6, y - px * 0.2, px * 1.2, px * 0.5);
        ctx.beginPath(); ctx.moveTo(x, y - px * 2.3 + bob); ctx.lineTo(x + px * 0.5, y - px * 1.3 + bob); ctx.lineTo(x, y - px * 0.4 + bob); ctx.lineTo(x - px * 0.5, y - px * 1.3 + bob); ctx.closePath(); ctx.fillStyle = "#6fd0ff"; ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x, y - px * 2.3 + bob); ctx.lineTo(x + px * 0.18, y - px * 1.3 + bob); ctx.lineTo(x, y - px * 0.4 + bob); ctx.closePath(); ctx.fillStyle = "#d6f3ff"; ctx.fill();
        glow(site.x, site.y - 1.3, 2.4, "#6fd0ff", 0.4 + 0.12 * Math.sin(now / 300));
        if (S.event.st === 1) { bar(x, y + px * 0.7, px * 2.4, S.event.hp / OPEN.event.crystalHp, "#6fd0ff"); label(String(Math.max(0, OPEN.event.guard - S.event.held)), x, y - px * 2.9, "#fff6d6", 1.3); }
      } else if (site.kind === "cursed") {
        // A black chest that smokes purple.
        ctx.beginPath(); ctx.ellipse(x, y + px * 0.3, px * 0.9, px * 0.3, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.35)"; ctx.fill();
        ctx.fillStyle = "#2a2233"; ctx.strokeStyle = "#8e4fd0"; ctx.lineWidth = scale * 1.5;
        ctx.fillRect(x - px * 0.75, y - px * 0.6, px * 1.5, px * 0.9); ctx.strokeRect(x - px * 0.75, y - px * 0.6, px * 1.5, px * 0.9);
        ctx.beginPath(); ctx.moveTo(x - px * 0.75, y - px * 0.6); ctx.quadraticCurveTo(x, y - px * 1.4, x + px * 0.75, y - px * 0.6); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#c58bff"; ctx.fillRect(x - px * 0.12, y - px * 0.55, px * 0.24, px * 0.3);
        glow(site.x, site.y - 0.5, 2, "#8e4fd0", 0.35 + 0.15 * Math.sin(now / 350));
        if (Math.random() < 0.15) emit(DUST, site.x + (Math.random() - 0.5), site.y - 0.4, 1, "#7a4fb0", { z: 0.6, up: 1.4, life: 1.1, speed: 0.2 });
      } else if (site.kind === "hold") {
        // A circle on the floor; it fills as it is held.
        const part = S.event.st === 1 ? S.event.held / OPEN.event.hold : 0;
        ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.6);
        ctx.beginPath(); ctx.arc(0, 0, OPEN.event.r * px, 0, 7); ctx.fillStyle = "rgba(242, 179, 61, 0.12)"; ctx.fill();
        ctx.lineWidth = scale * 2; ctx.strokeStyle = "#f2b33d"; ctx.setLineDash([scale * 6, scale * 4]); ctx.lineDashOffset = -now / 70; ctx.stroke(); ctx.setLineDash([]);
        if (part > 0) { ctx.beginPath(); ctx.arc(0, 0, OPEN.event.r * px, -Math.PI / 2, -Math.PI / 2 + part * 2 * Math.PI); ctx.lineWidth = scale * 4; ctx.strokeStyle = "#fff6d6"; ctx.stroke(); }
        ctx.restore();
        // Four gold-capped posts mark the circle; while it is being held, the seconds left are written inside it.
        for (let k = 0; k < 4; k++) { const an = Math.PI / 4 + (k * Math.PI) / 2; post(site.x + Math.cos(an) * OPEN.event.r, site.y + Math.sin(an) * OPEN.event.r * 0.6, "#f2b33d"); }
        if (S.event.st === 1) label(String(Math.max(0, OPEN.event.hold - S.event.held)), x, y, "#fff6d6", 1.6);
      } else {
        // A ring of small standing stones around it; one lights for each wave reached. Those behind the big stone go down first, so it stands in front of them.
        ringStones(site, true);
        // A standing stone with a red gem.
        ctx.beginPath(); ctx.ellipse(x, y + px * 0.3, px * 0.9, px * 0.3, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
        ctx.fillStyle = "#8f7566"; ctx.strokeStyle = "#2b1d3a"; ctx.lineWidth = scale;
        ctx.beginPath(); ctx.moveTo(x - px * 0.6, y + px * 0.3); ctx.lineTo(x - px * 0.4, y - px * 1.9); ctx.lineTo(x, y - px * 2.4); ctx.lineTo(x + px * 0.4, y - px * 1.9); ctx.lineTo(x + px * 0.6, y + px * 0.3); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(x, y - px * 1.4, px * 0.24, 0, 7); ctx.fillStyle = "#d94b3d"; ctx.fill(); ctx.stroke();
        glow(site.x, site.y - 1.4, 1.6, "#ff5a4a", 0.35 + 0.15 * Math.sin(now / 280));
        // (The small stones in front of it, drawn after it; the ones behind were drawn first.)
        ringStones(site, false);
      }
    }
  }
  if (S.goal.kind === "hunt") return;
  f.open.goals.forEach((g, i) => {
    const [x, y] = toScreen(g.x, g.y), st = S.goal.st[i] ?? 0;
    if (x < -px * 4 || y < -px * 4 || x > canvas.width + px * 4 || y > canvas.height + px * 4) return;
    ctx.beginPath(); ctx.ellipse(x, y + px * 0.3, px * 0.9, px * 0.3, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
    ctx.lineWidth = scale; ctx.strokeStyle = "#2b1d3a";
    if (S.goal.kind === "levers") {
      // A stone block with a lever: up and glowing until it is pulled.
      ctx.fillStyle = "#8f7566"; ctx.fillRect(x - px * 0.6, y - px * 0.5, px * 1.2, px * 0.8); ctx.strokeRect(x - px * 0.6, y - px * 0.5, px * 1.2, px * 0.8);
      const a = st === 2 ? 0.9 : -0.9;
      ctx.save(); ctx.translate(x, y - px * 0.4); ctx.rotate(a);
      ctx.fillStyle = "#3b2a4a"; ctx.fillRect(-scale * 1.5, -px * 1.1, scale * 3, px * 1.1);
      ctx.beginPath(); ctx.arc(0, -px * 1.1, px * 0.24, 0, 7); ctx.fillStyle = st === 2 ? "#6b5d50" : "#f2b33d"; ctx.fill(); ctx.stroke();
      ctx.restore();
      if (st !== 2) glow(g.x, g.y - 0.6, 1.6, "#f2b33d", 0.35 + 0.15 * Math.sin(now / 300));
    } else {
      // A seal: a ring of runes on the floor, red while its guards live, dark when broken.
      const colour = st === 2 ? "rgba(60, 50, 70, 0.6)" : st === 1 ? "#ff5a4a" : "#c58bff";
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.55);
      ctx.lineWidth = scale * 2; ctx.strokeStyle = colour;
      ctx.beginPath(); ctx.arc(0, 0, px * 1.5, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, px * 1.05, 0, 7); ctx.setLineDash([scale * 4, scale * 4]); ctx.lineDashOffset = st === 2 ? 0 : now / 80; ctx.stroke(); ctx.setLineDash([]);
      if (st !== 2) for (let k = 0; k < 3; k++) { const an = now / 900 + (k * Math.PI * 2) / 3; ctx.beginPath(); ctx.moveTo(Math.cos(an) * px * 1.05, Math.sin(an) * px * 1.05); ctx.lineTo(Math.cos(an + 2.094) * px * 1.05, Math.sin(an + 2.094) * px * 1.05); ctx.stroke(); }
      else { ctx.beginPath(); ctx.moveTo(-px * 1.2, -px * 0.6); ctx.lineTo(px * 0.2, px * 0.1); ctx.lineTo(-px * 0.3, px * 0.3); ctx.lineTo(px * 1.1, px * 0.9); ctx.stroke(); }
      ctx.restore();
      if (st !== 2) glow(g.x, g.y, 2.2, st === 1 ? "#ff5a4a" : "#c58bff", 0.3 + 0.12 * Math.sin(now / 260));
    }
  });
}

/** The gate over the lift on an open floor: two stone posts, an arch, and a swirl of light between them (grey while the lift is shut). */
function drawGate(ex: number, ey: number, now: number, open: boolean) {
  const px = tilePx(), w = px * 2.1, top = ey - px * 4.2, base = ey - px * 0.2;
  const light = open ? "#7fd6ff" : "#8a8296";
  // The swirl.
  ctx.save();
  ctx.beginPath(); ctx.moveTo(ex - w + px * 0.5, base); ctx.lineTo(ex - w + px * 0.5, top + w); ctx.arc(ex, top + w, w - px * 0.5, Math.PI, 0); ctx.lineTo(ex + w - px * 0.5, base); ctx.closePath(); ctx.clip();
  const g = ctx.createLinearGradient(ex, top, ex, base);
  g.addColorStop(0, open ? "rgba(190, 235, 255, 0.95)" : "rgba(120, 112, 135, 0.7)"); g.addColorStop(1, open ? "rgba(70, 120, 220, 0.75)" : "rgba(60, 54, 74, 0.7)");
  ctx.fillStyle = g; ctx.fillRect(ex - w, top, w * 2, base - top);
  if (open) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.7)"; ctx.lineWidth = scale * 1.5;
    for (let k = 0; k < 4; k++) { const t = now / 500 + k * 1.57, r = px * (0.35 + 0.32 * k); ctx.beginPath(); ctx.ellipse(ex, (top + base) / 2 + px * 0.3, r, r * 1.5, 0, t, t + 2.2); ctx.stroke(); }
  }
  ctx.restore();
  // The stonework.
  ctx.fillStyle = "#8f7566"; ctx.strokeStyle = "#2b1d3a"; ctx.lineWidth = scale;
  for (const side of [-1, 1]) {
    const x = ex + side * (w - px * 0.25) - px * 0.35;
    ctx.fillRect(x, top + w, px * 0.7, base - top - w + px * 0.3); ctx.strokeRect(x, top + w, px * 0.7, base - top - w + px * 0.3);
    ctx.fillStyle = "#aa8d7a"; ctx.fillRect(x - px * 0.12, base + px * 0.05, px * 0.94, px * 0.3); ctx.strokeRect(x - px * 0.12, base + px * 0.05, px * 0.94, px * 0.3); ctx.fillStyle = "#8f7566";
  }
  ctx.beginPath(); ctx.arc(ex, top + w, w + px * 0.1, Math.PI, 0); ctx.arc(ex, top + w, w - px * 0.6, 0, Math.PI, true); ctx.closePath(); ctx.fill(); ctx.stroke();
  // A keystone that shines when the way is open.
  ctx.beginPath(); ctx.moveTo(ex - px * 0.3, top - px * 0.2); ctx.lineTo(ex + px * 0.3, top - px * 0.2); ctx.lineTo(ex + px * 0.2, top + px * 0.7); ctx.lineTo(ex - px * 0.2, top + px * 0.7); ctx.closePath();
  ctx.fillStyle = open ? "#f2b33d" : "#6b5d50"; ctx.fill(); ctx.stroke();
  if (open && Math.random() < 0.3) emit(SPARK, S.floor!.elevator.x + (Math.random() - 0.5) * 2.4, S.floor!.elevator.y - 0.3, 1, light, { z: 0.4 + Math.random() * 2.5, up: 1.6, life: 0.9, speed: 0.4 });
}

function drawElevator(f: Floor, held: number, now: number) {
  if (!S.seen.has(f.elevator.room)) return;
  // In a boss's hall the lift is not there until the boss is dead.
  if (f.open && f.boss && S.rooms[f.boss.room] !== 2) return;
  const px = tilePx();
  const [ex, ey] = toScreen(f.elevator.x, f.elevator.y);
  if (f.open) {
    if (ex < -px * 6 || ey < -px * 6 || ex > canvas.width + px * 6 || ey > canvas.height + px * 8) return;
    drawGate(ex, ey - px * 1.6, now, liftOpen());
    if (liftOpen()) glow(f.elevator.x, f.elevator.y - 3, 4, "#7fd6ff", 0.3 + 0.1 * Math.sin(now / 400));
    if (!liftOpen()) return;
  }
  ctx.beginPath(); ctx.arc(ex, ey, 2.2 * px, 0, 7);
  ctx.fillStyle = "rgba(242, 179, 61, 0.16)"; ctx.fill();
  ctx.lineWidth = scale * 2; ctx.strokeStyle = "#f2b33d"; ctx.setLineDash([scale * 6, scale * 4]); ctx.lineDashOffset = -now / 60; ctx.stroke(); ctx.setLineDash([]);
  if (held > 0) { ctx.beginPath(); ctx.arc(ex, ey, 2.2 * px, -Math.PI / 2, -Math.PI / 2 + held * 2 * Math.PI); ctx.strokeStyle = "#fff6d6"; ctx.lineWidth = scale * 3; ctx.stroke(); }
  // An arrow pointing up: the way on.
  const bob = Math.sin(now / 300) * scale * 2;
  ctx.fillStyle = "#f2b33d"; ctx.strokeStyle = "#3b2a4a"; ctx.lineWidth = scale;
  ctx.beginPath();
  ctx.moveTo(ex, ey - px * 0.9 + bob); ctx.lineTo(ex + px * 0.7, ey - px * 0.1 + bob); ctx.lineTo(ex + px * 0.25, ey - px * 0.1 + bob);
  ctx.lineTo(ex + px * 0.25, ey + px * 0.7 + bob); ctx.lineTo(ex - px * 0.25, ey + px * 0.7 + bob); ctx.lineTo(ex - px * 0.25, ey - px * 0.1 + bob); ctx.lineTo(ex - px * 0.7, ey - px * 0.1 + bob);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}

const tints = new Map<string, HTMLCanvasElement>();
/** A sprite washed with a colour, so each kind of chest can be told apart at a glance. Made once and kept. */
function tinted(name: string, colour: string): HTMLCanvasElement {
  const key = name + colour;
  let c = tints.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = c.height = 16;
  const g = c.getContext("2d")!;
  sprite(g, name, 8, 16, 1);
  g.globalCompositeOperation = "source-atop";
  g.globalAlpha = 0.55; g.fillStyle = colour; g.fillRect(0, 0, 16, 16);
  tints.set(key, c);
  return c;
}

/** Chests and shopkeepers. */
/** What a room with a modifier puts on the floor: the closing ring, the spike plates, the circle to hold, the crystal to guard. */
function drawFight(f: Floor, sNow: number, now: number) {
  const fight = S.fight;
  if (!fight) return;
  const room = f.rooms[fight.room], px = tilePx();
  const [cx, cy] = toScreen(room.focus.x, room.focus.y);
  if (fight.m === "ring") {
    const safe = ringRadius(room, (sNow - fight.ms0) / 1000) * px;
    const [x0, y0] = toScreen(room.x, room.y);
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, room.w * px, room.h * px); ctx.arc(cx, cy, safe, 0, 2 * Math.PI, true);
    ctx.fillStyle = `rgba(255, 96, 40, ${0.34 + 0.08 * Math.sin(now / 130)})`; ctx.fill("evenodd");
    ctx.beginPath(); ctx.arc(cx, cy, safe, 0, 7); ctx.lineWidth = scale * 2; ctx.strokeStyle = "#ffb04a"; ctx.stroke();
    ctx.restore();
  } else if (fight.m === "spikes") {
    for (const plate of spikePlates(room)) {
      if (blocked(f, S.locked, plate.x, plate.y)) continue;
      const [x, y] = toScreen(plate.x, plate.y + 0.5);
      sprite(ctx, "floor_spikes_anim_f0", x, y, scale * 1.4);
    }
  } else if (fight.m === "hold") {
    const r = HOLD_ZONE.r * px;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fillStyle = "rgba(242, 179, 61, 0.14)"; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * fight.hold); ctx.closePath(); ctx.fillStyle = "rgba(242, 179, 61, 0.4)"; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.lineWidth = scale * 2; ctx.strokeStyle = "#f2b33d"; ctx.setLineDash([scale * 5, scale * 3]); ctx.lineDashOffset = -now / 60; ctx.stroke(); ctx.setLineDash([]);
  } else if (fight.m === "ward") {
    const alive = fight.ward > 0, bob = alive ? Math.sin(now / 400) * px * 0.08 : px * 0.35;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, px * 2.2);
    glow.addColorStop(0, alive ? "rgba(120, 220, 255, 0.45)" : "rgba(120, 120, 130, 0.2)"); glow.addColorStop(1, "rgba(120, 220, 255, 0)");
    ctx.fillStyle = glow; ctx.fillRect(cx - px * 2.2, cy - px * 2.2, px * 4.4, px * 4.4);
    ctx.beginPath(); ctx.ellipse(cx, cy + px * 0.45, px * 0.5, px * 0.18, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx, cy - px * 1.1 + bob); ctx.lineTo(cx + px * 0.45, cy - px * 0.3 + bob); ctx.lineTo(cx, cy + px * 0.4 + bob); ctx.lineTo(cx - px * 0.45, cy - px * 0.3 + bob); ctx.closePath();
    ctx.fillStyle = alive ? "#7fdcff" : "#77707f"; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = "#3b2a4a"; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - px * 1.1 + bob); ctx.lineTo(cx + px * 0.15, cy - px * 0.3 + bob); ctx.lineTo(cx, cy + px * 0.4 + bob); ctx.fillStyle = alive ? "#d6f5ff" : "#99939f"; ctx.fill();
    if (alive) bar(cx, cy - px * 1.5, px * 1.6, fight.ward, "#7fdcff");
  }
}

/** A rift: a tear in the air that enemies climb out of. */
/** A barrel: red-banded powder or blue frost. Hit it and it goes off. */
function drawBarrel(sx: number, sy: number, frost: boolean, now: number) {
  const px = tilePx(), w = px * 0.8, h = px * 1.0, u = scale;
  shadow(sx, sy, px * 0.45);
  const wood = frost ? "#5b8fd6" : "#8a5632", dark = frost ? "#2f5fa8" : "#5c3620", band = frost ? "#e8f4ff" : "#d94b3d";
  ctx.fillStyle = "#2b1d3a"; ctx.fillRect(sx - w / 2 - u, sy - h - u, w + 2 * u, h + 2 * u);
  ctx.fillStyle = wood; ctx.fillRect(sx - w / 2, sy - h, w, h);
  ctx.fillStyle = dark; ctx.fillRect(sx - w / 2, sy - h, w * 0.18, h); ctx.fillRect(sx + w / 2 - w * 0.18, sy - h, w * 0.18, h);
  ctx.fillStyle = band; ctx.fillRect(sx - w / 2, sy - h * 0.8, w, u * 2); ctx.fillRect(sx - w / 2, sy - h * 0.3, w, u * 2);
  ctx.fillStyle = frost ? "#bfe3ff" : "#a86a3c"; ctx.fillRect(sx - w / 2 + u, sy - h, w - 2 * u, u * 2);
  // What is inside: a spark on powder, a snowflake on frost.
  const cy = sy - h * 0.52;
  if (frost) { ctx.fillStyle = "#ffffff"; ctx.fillRect(sx - u * 3, cy - u / 2, u * 6, u); ctx.fillRect(sx - u / 2, cy - u * 3, u, u * 6); ctx.fillRect(sx - u * 2, cy - u * 2, u, u); ctx.fillRect(sx + u, cy - u * 2, u, u); ctx.fillRect(sx - u * 2, cy + u, u, u); ctx.fillRect(sx + u, cy + u, u, u); }
  else { ctx.fillStyle = Math.sin(now / 120 + sx) > 0 ? "#f2b33d" : "#fff6d6"; ctx.fillRect(sx - u * 1.5, cy - u * 1.5, u * 3, u * 3); ctx.fillStyle = "#2b1d3a"; ctx.fillRect(sx - u / 2, cy - u / 2, u, u); }
}

function drawRift(sx: number, sy: number, hp: number, now: number) {
  const px = tilePx();
  for (let i = 3; i >= 0; i--) {
    ctx.beginPath(); ctx.ellipse(sx, sy - px * 0.5, px * (0.3 + i * 0.16) * (1 + 0.06 * Math.sin(now / 200 + i)), px * (0.55 + i * 0.2), Math.sin(now / 900 + i) * 0.25, 0, 7);
    ctx.fillStyle = ["#1a0b2e", "#5b2a9e", "#8e4fd0", "rgba(142, 79, 208, 0.3)"][i]; ctx.fill();
  }
  for (let i = 0; i < 5; i++) { const an = now / 300 + i * 1.257; ctx.fillStyle = "#e9d6ff"; ctx.fillRect(sx + Math.cos(an) * px * 0.7 - scale, sy - px * 0.5 + Math.sin(an) * px * 1.0 - scale, scale * 2, scale * 2); }
  bar(sx, sy - px * 1.8, px * 1.4, hp, "#8e4fd0");
}

/** One picture on a slot machine's reel, drawn `size` pixels wide around (x, y). */
function reelIcon(i: number, x: number, y: number, size: number) {
  const z = size / 16, what = REELS[i];
  if (what === "coin") sprite(ctx, "coin_anim_f0", x, y + size * 0.4, z * 1.4);
  else if (what === "health") sprite(ctx, "flask_big_red", x, y + size * 0.5, z * 0.9);
  else if (what === "mana") sprite(ctx, "flask_big_blue", x, y + size * 0.5, z * 0.9);
  else if (what === "skull") sprite(ctx, "skull", x, y + size * 0.5, z * 0.9);
  else if (what === "blessing") { ctx.fillStyle = "#8e4fd0"; ctx.fillRect(x - size * 0.1, y - size * 0.4, size * 0.2, size * 0.8); ctx.fillRect(x - size * 0.32, y - size * 0.2, size * 0.64, size * 0.2); }
  else if (what === "sigil") { ctx.beginPath(); ctx.moveTo(x, y - size * 0.42); ctx.lineTo(x + size * 0.3, y); ctx.lineTo(x, y + size * 0.42); ctx.lineTo(x - size * 0.3, y); ctx.closePath(); ctx.fillStyle = "#3a6fd8"; ctx.fill(); }
  else { ctx.beginPath(); ctx.moveTo(x - size * 0.4, y + size * 0.3); ctx.lineTo(x - size * 0.4, y - size * 0.25); ctx.lineTo(x - size * 0.18, y); ctx.lineTo(x, y - size * 0.38); ctx.lineTo(x + size * 0.18, y); ctx.lineTo(x + size * 0.4, y - size * 0.25); ctx.lineTo(x + size * 0.4, y + size * 0.3); ctx.closePath(); ctx.fillStyle = "#f2b33d"; ctx.fill(); ctx.lineWidth = Math.max(1, size * 0.06); ctx.strokeStyle = "#3b2a4a"; ctx.stroke(); }
}

/** When each of the three reels stops, in milliseconds after the pull. */
const REEL_STOP = [500, 850, 1200];

/** The slot machine: a red cabinet with three reels and a lever. The reels stop one after another. */
function drawSlots(x: number, y: number, now: number, royal = false) {
  const px = tilePx(), w = px * 2.6, h = px * 2.4, left = x - w / 2, top = y - h + px * 0.5;
  ctx.beginPath(); ctx.ellipse(x, y + px * 0.5, w * 0.55, px * 0.3, 0, 0, 7); ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fill();
  ctx.lineWidth = scale; ctx.strokeStyle = "#3b2a4a";
  // The royal machine is deep violet with a crown on top, and glows.
  if (royal) {
    const g = ctx.createRadialGradient(x, y - h / 2, 0, x, y - h / 2, px * 3.2); g.addColorStop(0, `rgba(184, 120, 255, ${0.32 + 0.1 * Math.sin(now / 300)})`); g.addColorStop(1, "rgba(184, 120, 255, 0)");
    ctx.fillStyle = g; ctx.fillRect(x - px * 3.2, y - h / 2 - px * 3.2, px * 6.4, px * 6.4);
    const cy = top - px * 0.05, cw = px * 0.9;
    ctx.beginPath(); ctx.moveTo(x - cw / 2, cy); ctx.lineTo(x - cw / 2, cy - px * 0.4); ctx.lineTo(x - cw / 4, cy - px * 0.18); ctx.lineTo(x, cy - px * 0.5); ctx.lineTo(x + cw / 4, cy - px * 0.18); ctx.lineTo(x + cw / 2, cy - px * 0.4); ctx.lineTo(x + cw / 2, cy); ctx.closePath();
    ctx.fillStyle = "#f2b33d"; ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = royal ? "#4a2a80" : "#d94b3d"; ctx.beginPath(); ctx.roundRect(left, top, w, h, px * 0.25); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#f2b33d"; ctx.beginPath(); ctx.roundRect(left + px * 0.2, top + px * 0.15, w - px * 0.4, px * 0.4, px * 0.1); ctx.fill(); ctx.stroke();
  for (let i = 0; i < 7; i++) { ctx.fillStyle = Math.floor(now / 300 + i) % 2 ? "#fff6d6" : "#b8741a"; ctx.fillRect(left + px * 0.35 + i * ((w - px * 0.8) / 6) - scale, top + px * 0.3, scale * 2, scale * 2); }
  const spin = S.slot, since = spin ? now - spin.t0 : 1e9;
  for (let i = 0; i < 3; i++) {
    const rx = left + px * 0.25 + i * (px * 0.72), ry = top + px * 0.75, rw = px * 0.66, rh = px * 0.9;
    ctx.fillStyle = "#f4e9d0"; ctx.fillRect(rx, ry, rw, rh); ctx.strokeRect(rx, ry, rw, rh);
    const turning = spin && since < REEL_STOP[i];
    reelIcon(turning ? Math.floor(now / 70 + i * 3) % REELS.length : spin ? spin.reels[i] : [6, 0, 6][i], rx + rw / 2, ry + rh / 2, rw * 0.8);
  }
  // The lever, down for a moment after a pull.
  const pulled = since < 300, lx = left + w + px * 0.18, ly = top + px * 0.9;
  ctx.beginPath(); ctx.moveTo(left + w, ly + px * 0.5); ctx.lineTo(lx, ly + px * 0.5); ctx.lineTo(lx, ly + (pulled ? px * 0.35 : -px * 0.3)); ctx.lineWidth = scale * 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(lx, ly + (pulled ? px * 0.35 : -px * 0.3), px * 0.16, 0, 7); ctx.fillStyle = "#f2b33d"; ctx.fill(); ctx.lineWidth = scale; ctx.stroke();
  ctx.fillStyle = "#3b2a4a"; ctx.fillRect(left + px * 0.5, top + h - px * 0.5, w - px, px * 0.22);
  // My own spin: say what came up once the last reel has stopped.
  if (spin && !spin.said && since >= REEL_STOP[2]) {
    spin.said = true;
    if (spin.text) toast(spin.text);
    if (spin.win === "none") sfx("die", 0.4, 0.6); else { sfx("loot", spin.win === "jackpot" ? 1 : 0.7, spin.win === "jackpot" ? 0.6 : 1.1); if (spin.win === "jackpot") { S.flash = { t0: now, colour: "#f2b33d" }; jolt(6); } }
  }
}

function drawProps(f: Floor, now: number) {
  const px = tilePx();
  if (f.slots && S.seen.has(f.slots.room)) { const [x, y] = toScreen(f.slots.x, f.slots.y); drawSlots(x, y, now, !!f.slots.royal); }
  if (f.open?.royal) { const [x, y] = toScreen(f.open.royal.x, f.open.royal.y); if (x > -200 && y > -200 && x < canvas.width + 200 && y < canvas.height + 200) drawSlots(x, y, now, true); }
  if (f.shrine && S.seen.has(f.shrine.room)) {
    // The shrine: a winged statue on a column, glowing until you have made your offering.
    const [x, y] = toScreen(f.shrine.x, f.shrine.y);
    if (!S.you?.shr) {
      const g = ctx.createRadialGradient(x, y - px, 0, x, y - px, px * 2.4);
      g.addColorStop(0, `rgba(190, 140, 255, ${0.4 + 0.12 * Math.sin(now / 300)})`); g.addColorStop(1, "rgba(190, 140, 255, 0)");
      ctx.fillStyle = g; ctx.fillRect(x - px * 2.4, y - px * 3.4, px * 4.8, px * 4.8);
    }
    sprite(ctx, "column", x, y + px * 0.5, scale);
    sprite(ctx, frame("angel", "idle", now, 0), x, y - px * 1.2 + Math.sin(now / 500) * scale * 2, scale);
  }
  const chest = (x: number, y: number, kind: string, open: boolean, zoom: number) => {
    const [cx, cy] = toScreen(x, y + 0.4);
    if (!open) { ctx.beginPath(); ctx.ellipse(cx, cy - px * 0.1, px * 0.7 * zoom, px * 0.28 * zoom, 0, 0, 7); ctx.fillStyle = CHEST_COLOUR[kind] + "55"; ctx.fill(); }
    const img = tinted(open ? "chest_full_open_anim_f2" : "chest_full_open_anim_f0", CHEST_COLOUR[kind]);
    ctx.drawImage(img, Math.round(cx - 8 * scale * zoom), Math.round(cy - 16 * scale * zoom), 16 * scale * zoom, 16 * scale * zoom);
  };
  if (f.chest && S.seen.has(f.chest.room)) chest(f.chest.x, f.chest.y, "lesser", !!S.you?.chest, 1.15);
  if (f.hidden && S.rooms[f.hidden.room] === 2) chest(f.hidden.x, f.hidden.y, "secret", !!S.you?.hid, 1.3);
  // The beam of light where you found a Legendary.
  if (S.beam && now - S.beam.t0 < 2600) {
    const k = (now - S.beam.t0) / 2600, [bx, by] = toScreen(S.beam.x, S.beam.y);
    const wide = px * (0.5 + 0.9 * Math.sin(Math.min(1, k * 4) * Math.PI / 2)) * (1 - k * 0.5);
    const g = ctx.createLinearGradient(bx - wide, 0, bx + wide, 0);
    const tone = S.beam.my ? "176, 108, 255" : "242, 179, 61";
    g.addColorStop(0, `rgba(${tone}, 0)`); g.addColorStop(0.5, `rgba(255, 246, 214, ${0.75 * (1 - k)})`); g.addColorStop(1, `rgba(${tone}, 0)`);
    ctx.fillStyle = g; ctx.fillRect(bx - wide, 0, wide * 2, by);
    ctx.beginPath(); ctx.ellipse(bx, by, wide * 1.2, wide * 0.4, 0, 0, 7); ctx.fillStyle = `rgba(${tone}, ${0.5 * (1 - k)})`; ctx.fill();
  }
  if (S.secret && S.seen.has(S.secret.room)) {
    // The secret chest: teal, with a keyhole until you have opened it.
    chest(S.secret.x, S.secret.y, "secret", !!S.you?.sec, 1.3);
    if (!S.you?.sec) { const [kx, ky] = toScreen(S.secret.x, S.secret.y + 0.4); ctx.fillStyle = "#f2b33d"; ctx.beginPath(); ctx.arc(kx, ky - px * 0.55, scale * 2.2, 0, 7); ctx.fill(); ctx.fillRect(kx - scale, ky - px * 0.55, scale * 2, scale * 4); }
  }
  for (const d of S.drops.values()) {
    // Gear on the floor: its rarity's colour in a ring, and a bobbing sword, shield or helmet.
    const [dx, dy] = toScreen(d.x, d.y), colour = ["#8a7a66", "#3a6fd8", "#f2b33d", "#e8742c"][d.item.rarity];
    ctx.beginPath(); ctx.ellipse(dx, dy + px * 0.2, px * 0.5, px * 0.2, 0, 0, 7); ctx.fillStyle = colour + "66"; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = colour; ctx.stroke();
    const bob = Math.sin(now / 300) * scale * 2;
    if (d.item.slot === "weapon") spriteTurned(ctx, d.item.look || "weapon_regular_sword", dx, dy + bob, scale, Math.PI / 5, 8);
    else sprite(ctx, d.item.slot === "offhand" ? "flask_big_blue" : "crate", dx, dy + px * 0.2 + bob, scale * (d.item.slot === "offhand" ? 0.9 : 0.8));
  }
  for (const [id, c] of S.chests) {
    const open = S.opened.has(id) && !S.pending.some((x) => x.chest === id);
    chest(c.x, c.y, c.kd, open, c.kd === "champion" || c.kd === "arms" ? 1.5 : 1.3);
    // An armoury chest shines and sheds sparks until it is opened.
    if (c.kd === "arms" && !open) {
      glow(c.x, c.y - 0.2, 2.2, CHEST_COLOUR.arms, 0.4 + 0.12 * Math.sin(now / 260));
      glow(c.x, c.y - 0.4, 0.9, "#ffffff", 0.3 + 0.1 * Math.sin(now / 130));
      if (Math.random() < 0.14) emit(EMBER, c.x + (Math.random() - 0.5) * 1.1, c.y + 0.2, 1, Math.random() < 0.5 ? "#ffb3d6" : "#fff1c4", { z: 0.2, up: 2.2, life: 1.1, speed: 0.3 });
    }
  }
  if (f.bossChest && S.seen.has(f.bossChest.room) && (!f.open || S.rooms[f.boss!.room] === 2)) {
    // The boss's chest: big, gold, and glowing until you have opened it.
    const [gx, gy] = toScreen(f.bossChest.x, f.bossChest.y);
    if (!S.you?.bchest) {
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, px * 3);
      g.addColorStop(0, `rgba(255, 222, 110, ${0.75 + 0.2 * Math.sin(now / 250)})`); g.addColorStop(1, "rgba(255, 214, 90, 0)");
      ctx.fillStyle = g; ctx.fillRect(gx - px * 3, gy - px * 3, px * 6, px * 6);
      for (let i = 0; i < 6; i++) { const an = now / 700 + i * 1.047; ctx.fillStyle = "#fff6d6"; ctx.fillRect(gx + Math.cos(an) * px * 1.5 - scale, gy + Math.sin(an) * px * 0.7 - scale - px * 0.3, scale * 2, scale * 2); }
    }
    chest(f.bossChest.x, f.bossChest.y + 0.3, "boss", !!S.you?.bchest, 2.4);
  }
  // This floor's quest giver, with a mark over their head while they still want something.
  const q = S.quest;
  if (q && S.seen.has(q.room) && !(q.kind === "escort" && (q.accepted || q.failed))) {
    const who = questWho(q), [qx, qy] = toScreen(q.x, q.y + 0.4);
    shadow(qx, qy, px * 0.4);
    const lying = q.kind === "advBack" && !q.alive;
    if (lying) spriteTurned(ctx, frame(who.sprite, "idle", 0), qx, qy - px * 0.3, scale, Math.PI / 2); else sprite(ctx, frame(who.sprite, "idle", now), qx, qy, scale);
    label(who.name, qx, qy - px * 2, "#7be08a", 0.8);
    if (!q.done && !(q.kind === "hunter" && q.accepted) && !(q.kind === "faith" && (S.questRun.faith || S.questRun.faithDone)) && !((q.kind === "oath" || q.kind === "wager" || q.kind === "alchemy" || q.kind === "fetch") && q.accepted && !q.given)) label("!", qx, qy - px * 2.7 + Math.sin(now / 250) * scale * 2, "#f2b33d", 1.6);
  }
  // A lost strongbox, once its room is cleared and until someone picks it up.
  if (q?.kind === "fetch" && q.accepted && !q.given && !q.done && (q.fpack !== undefined || (q.froom !== undefined && S.rooms[q.froom] === 2))) {
    const [bx, by] = toScreen(q.fx!, q.fy!), bob = Math.sin(now / 300) * scale * 1.5;
    shadow(bx, by + px * 0.3, px * 0.35);
    ctx.fillStyle = "#2b1d3a"; ctx.fillRect(bx - 5 * scale, by - 4 * scale + bob, 10 * scale, 8 * scale);
    ctx.fillStyle = "#b5762f"; ctx.fillRect(bx - 4 * scale, by - 3 * scale + bob, 8 * scale, 6 * scale);
    ctx.fillStyle = "#f2b33d"; ctx.fillRect(bx - 4 * scale, by - scale + bob, 8 * scale, scale); ctx.fillRect(bx - scale, by - 2 * scale + bob, 2 * scale, 3 * scale);
    label("Strongbox", bx, by - px * 0.9 + bob, "#f2b33d", 0.8);
  }
  // The character you are escorting, with their health over their head.
  const esc = S.escort;
  if (esc && q) {
    esc.sx += (esc.x - esc.sx) * 0.3; esc.sy += (esc.y - esc.sy) * 0.3;
    const who = ESCORTS[q.story % ESCORTS.length], [ex, ey] = toScreen(esc.sx, esc.sy + 0.4);
    shadow(ex, ey, px * 0.4);
    sprite(ctx, frame(who.sprite, esc.sit ? "idle" : "run", now), ex, ey, scale);
    const bw = px * 1.4;
    ctx.fillStyle = "#3b2a4a"; ctx.fillRect(ex - bw / 2 - scale, ey - px * 1.75 - scale, bw + 2 * scale, scale * 5);
    ctx.fillStyle = esc.hp > 0.4 ? "#4faa55" : "#d94b3d"; ctx.fillRect(ex - bw / 2, ey - px * 1.75, bw * esc.hp, scale * 3);
    label(who.name, ex, ey - px * 2.2, "#7be08a", 0.8);
  }
  const caller = summonerHere ? f.open?.conjurer : null;
  if (caller) {
    // The Summoner: a hooded figure in a ring of five candles, with a dark book that turns in the air before him.
    const [mx, my] = toScreen(caller.x, caller.y + 0.4);
    if (mx > -px * 5 && my > -px * 5 && mx < canvas.width + px * 5 && my < canvas.height + px * 5) {
      ctx.save(); ctx.translate(mx, my - px * 0.1); ctx.scale(1, 0.5);
      ctx.beginPath(); ctx.arc(0, 0, px * 1.7, 0, 7); ctx.fillStyle = "rgba(40, 10, 60, 0.75)"; ctx.fill(); ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#c85aff"; ctx.stroke();
      ctx.beginPath(); for (let i = 0; i <= 5; i++) { const an = -Math.PI / 2 + (i * 4 * Math.PI) / 5 + now / 4000; if (i) ctx.lineTo(Math.cos(an) * px * 1.55, Math.sin(an) * px * 1.55); else ctx.moveTo(Math.cos(an) * px * 1.55, Math.sin(an) * px * 1.55); } ctx.strokeStyle = "rgba(200, 90, 255, 0.7)"; ctx.stroke();
      ctx.restore();
      for (let i = 0; i < 5; i++) { const an = -Math.PI / 2 + (i * 2 * Math.PI) / 5, cx = mx + Math.cos(an) * px * 1.7, cy = my - px * 0.1 + Math.sin(an) * px * 0.85; ctx.fillStyle = "#f4e9d0"; ctx.fillRect(cx - scale, cy - scale * 5, scale * 2, scale * 5); ctx.fillStyle = Math.floor(now / 120 + i) % 2 ? "#ffd23a" : "#ff8a2e"; ctx.fillRect(cx - scale, cy - scale * 8, scale * 2, scale * 3); }
      shadow(mx, my, px * 0.36);
      sprite(ctx, frameOne("necromancer", now, 0), mx, my, scale * 1.15);
      const by = my - px * 1.9 + Math.sin(now / 450) * px * 0.08;
      ctx.save(); ctx.translate(mx + px * 0.7, by); ctx.rotate(Math.sin(now / 900) * 0.3); ctx.fillStyle = "#2b1d3a"; ctx.fillRect(-px * 0.22, -px * 0.16, px * 0.44, px * 0.32); ctx.fillStyle = "#c85aff"; ctx.fillRect(-scale, -px * 0.16, scale * 2, px * 0.32); ctx.restore();
      glow(caller.x, caller.y - 0.3, 2.2, "#c85aff", 0.26 + 0.08 * Math.sin(now / 300));
    }
  }
  const master = taskNow.done ? null : f.open?.tasker;
  if (master) {
    // The Task Master: a big masked fighter on a red mat, arms folded, a rack of weapons behind him and his banner beside it.
    const [mx, my] = toScreen(master.x, master.y + 0.4);
    if (mx > -px * 5 && my > -px * 5 && mx < canvas.width + px * 5 && my < canvas.height + px * 5) {
      ctx.save(); ctx.translate(mx, my - px * 0.05); ctx.scale(1, 0.5);
      ctx.beginPath(); ctx.arc(0, 0, px * 1.6, 0, 7); ctx.fillStyle = "#8a2a2a"; ctx.fill(); ctx.lineWidth = scale * 2; ctx.strokeStyle = "#f2b33d"; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, px * 1.15, 0, 7); ctx.lineWidth = scale; ctx.strokeStyle = "rgba(242, 179, 61, 0.6)"; ctx.stroke();
      ctx.restore();
      // The rack: a bar on two posts, with a sword, an axe and a mace hung on it.
      const rx = mx - px * 1.15, ry = my - px * 1.5;
      ctx.fillStyle = "#5a3a24"; ctx.fillRect(rx, ry, scale * 2, px * 1.3); ctx.fillRect(rx + px * 0.9, ry, scale * 2, px * 1.3); ctx.fillRect(rx - scale, ry + scale * 2, px * 0.9 + scale * 4, scale * 2);
      ctx.fillStyle = "#cfd6e0"; ctx.fillRect(rx + px * 0.2, ry + scale * 4, scale * 2, px * 0.7); ctx.fillRect(rx + px * 0.45, ry + scale * 4, scale * 1.5, px * 0.6); ctx.fillRect(rx + px * 0.7, ry + scale * 4, scale * 1.5, px * 0.55);
      ctx.fillStyle = "#8a93a3"; ctx.fillRect(rx + px * 0.38, ry + scale * 4, scale * 5, scale * 4); ctx.fillRect(rx + px * 0.64, ry + px * 0.55, scale * 4.5, scale * 4.5);
      // His banner: crossed blades on red.
      const bx = mx + px * 1.2, by = my - px * 2.1;
      ctx.fillStyle = "#5a3a24"; ctx.fillRect(bx, by, scale * 2, px * 2);
      ctx.fillStyle = "#c0392b"; ctx.fillRect(bx + scale * 2, by + scale, px * 0.7, px * 0.9 + Math.sin(now / 350) * scale);
      ctx.strokeStyle = "#f2e6c8"; ctx.lineWidth = Math.max(1, scale * 1.2); ctx.beginPath(); ctx.moveTo(bx + scale * 4, by + scale * 4); ctx.lineTo(bx + px * 0.62, by + px * 0.75); ctx.moveTo(bx + px * 0.62, by + scale * 4); ctx.lineTo(bx + scale * 4, by + px * 0.75); ctx.stroke();
      shadow(mx, my, px * 0.5);
      sprite(ctx, frame("masked_orc", "idle", now), mx, my, scale * 1.55);
      label("Task Master", mx, my - px * 2.55, "#ffcf7a", 0.8);
    }
  }
  const altar = f.open?.giant;
  if (altar) {
    // The Giant's Shrine: a block of stone with a great red heart of glass over it, between two fires.
    const [mx, my] = toScreen(altar.x, altar.y + 0.4);
    if (mx > -px * 5 && my > -px * 5 && mx < canvas.width + px * 5 && my < canvas.height + px * 5) {
      const beat = 1 + 0.09 * Math.max(0, Math.sin(now / 180)) + 0.05 * Math.max(0, Math.sin(now / 180 - 0.9));
      shadow(mx, my, px * 0.9);
      ctx.fillStyle = "#4a4458"; ctx.fillRect(mx - px * 0.9, my - px * 0.45, px * 1.8, px * 0.5);
      ctx.fillStyle = "#6b647c"; ctx.fillRect(mx - px * 0.75, my - px * 0.95, px * 1.5, px * 0.55);
      ctx.fillStyle = "#8a829c"; ctx.fillRect(mx - px * 0.75, my - px * 0.95, px * 1.5, scale * 2);
      ctx.fillStyle = "#3a3446"; ctx.fillRect(mx - px * 0.3, my - px * 0.75, px * 0.6, scale * 2);
      for (const side of [-1, 1]) {
        const bx = mx + side * px * 1.25;
        ctx.fillStyle = "#3a3446"; ctx.fillRect(bx - scale * 2, my - px * 0.8, scale * 4, px * 0.8); ctx.fillRect(bx - scale * 4, my - px * 0.9, scale * 8, scale * 3);
        ctx.fillStyle = Math.floor(now / 110 + side) % 2 ? "#ffd23a" : "#ff8a2e"; ctx.fillRect(bx - scale * 2, my - px * 0.9 - scale * 5, scale * 4, scale * 5);
        ctx.fillStyle = "#fff2a8"; ctx.fillRect(bx - scale, my - px * 0.9 - scale * 3, scale * 2, scale * 3);
        glow(altar.x + side * 1.25, altar.y - 0.7, 1.2, "#ffa23a", 0.25);
      }
      heartShape(mx, my - px * 1.75 + Math.sin(now / 500) * px * 0.06, px * 0.5 * beat, giantNow.s === 2 ? "#7a6a70" : "#e8334f", giantNow.s === 2 ? "#a89aa0" : "#ff8fa0");
      if (giantNow.s !== 2) glow(altar.x, altar.y - 1.3, 2.2, "#ff3a5a", 0.22 + 0.1 * Math.sin(now / 180));
      label("Giant's Shrine", mx, my - px * 2.7, "#ff9aa8", 0.8);
    }
  }
  if (inArena(camX)) {
    // Hearts on the sand, and the portal back once the Giant is dead.
    for (const h of giantNow.hearts) {
      const [hx, hy] = toScreen(h[1], h[2]);
      const beat = 1 + 0.12 * Math.max(0, Math.sin(now / 170 + h[0]));
      shadow(hx, hy + px * 0.3, px * 0.3);
      glow(h[1], h[2] - 0.2, 1.3, "#ff3a5a", 0.35 + 0.15 * Math.sin(now / 170 + h[0]));
      heartShape(hx, hy - px * 0.25 + Math.sin(now / 400 + h[0]) * px * 0.08, px * 0.36 * beat, "#e8334f", "#ff8fa0");
    }
    if (giantNow.s === 2 && taskNow.s < 0) {
      const [gx, gy] = toScreen(ARENA.x, ARENA.y);
      ctx.save(); ctx.translate(gx, gy); ctx.scale(1, 0.5);
      for (let i = 0; i < 4; i++) { const rr = px * (1.5 - i * 0.33) * (1 + 0.05 * Math.sin(now / 240 + i)); ctx.beginPath(); ctx.arc(0, 0, rr, 0, 7); ctx.fillStyle = ["rgba(60, 20, 110, 0.85)", "rgba(110, 60, 200, 0.85)", "rgba(170, 130, 255, 0.9)", "rgba(240, 230, 255, 0.95)"][i]; ctx.fill(); }
      ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#e6dcff"; ctx.setLineDash([scale * 4, scale * 4]); ctx.lineDashOffset = -now / 40; ctx.beginPath(); ctx.arc(0, 0, px * 1.7, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
      glow(ARENA.x, ARENA.y, 3, "#a07aff", 0.3 + 0.1 * Math.sin(now / 300));
      if (Math.random() < 0.5) emit(SPARK, ARENA.x + (Math.random() - 0.5) * 2, ARENA.y + (Math.random() - 0.5), 1, "#d8c8ff", { up: 3, speed: 0.4, life: 0.8, z: 0.2 });
    }
  }
  const seer = f.open?.mystic;
  if (seer) {
    // The Mystic: a robed figure on a round blue rug, with a glass ball that floats and turns beside her.
    const [mx, my] = toScreen(seer.x, seer.y + 0.4);
    if (mx > -px * 5 && my > -px * 5 && mx < canvas.width + px * 5 && my < canvas.height + px * 5) {
      ctx.save(); ctx.translate(mx, my - px * 0.1); ctx.scale(1, 0.5);
      ctx.beginPath(); ctx.arc(0, 0, px * 1.7, 0, 7); ctx.fillStyle = "#1f4f7a"; ctx.fill();
      ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#7fe3ff"; ctx.stroke();
      ctx.setLineDash([scale * 3, scale * 4]); ctx.lineDashOffset = -now / 60; ctx.beginPath(); ctx.arc(0, 0, px * 1.25, 0, 7); ctx.strokeStyle = "#e0b24a"; ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
      shadow(mx - px * 0.35, my, px * 0.36);
      sprite(ctx, frame("wizzard_f", "idle", now), mx - px * 0.35, my, scale);
      spriteTint(ctx, frame("wizzard_f", "idle", now), mx - px * 0.35, my, scale, false, 1, "#1b6ea8", 0.5);
      const bob = Math.sin(now / 500) * px * 0.08, bx = mx + px * 0.75, by = my - px * 0.95 + bob;
      shadow(mx + px * 0.75, my, px * 0.2);
      ctx.beginPath(); ctx.arc(bx, by, px * 0.3, 0, 7); ctx.fillStyle = "#bff2ff"; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = "#1f4f7a"; ctx.stroke();
      ctx.beginPath(); ctx.arc(bx + Math.cos(now / 700) * px * 0.1, by + Math.sin(now / 700) * px * 0.1, px * 0.12, 0, 7); ctx.fillStyle = "#7f6bff"; ctx.fill();
      ctx.fillStyle = "#ffffff"; ctx.fillRect(bx - px * 0.16, by - px * 0.18, scale * 2, scale * 2);
      glow(seer.x + 0.75, seer.y - 0.6, 1.8, "#7fe3ff", 0.3 + 0.08 * Math.sin(now / 350));
      if (Math.random() < 0.06) emit(SPARK, seer.x + 0.75 + (Math.random() - 0.5) * 0.5, seer.y - 0.4, 1, "#bff2ff", { up: 1.6, speed: 0.3, life: 0.8, z: 0.5 });
    }
  }
  const trader = f.open?.merchant;
  if (trader) {
    // The travelling merchant: a robed figure beside a chest, on a purple rug.
    const [mx, my] = toScreen(trader.x, trader.y + 0.4);
    if (mx > -px * 5 && my > -px * 5 && mx < canvas.width + px * 5 && my < canvas.height + px * 5) {
      ctx.fillStyle = "#5a2d82"; ctx.fillRect(mx - px * 1.8, my - px * 0.7, px * 3.6, px * 1.3);
      ctx.strokeStyle = "#e0b24a"; ctx.lineWidth = scale; ctx.strokeRect(mx - px * 1.8 + scale * 2, my - px * 0.7 + scale * 2, px * 3.6 - scale * 4, px * 1.3 - scale * 4);
      sprite(ctx, "chest_full_open_anim_f2", mx + px * 1.1, my, scale);
      shadow(mx - px * 0.3, my, px * 0.36);
      sprite(ctx, frame("wizzard_m", "idle", now), mx - px * 0.3, my, scale);
      spriteTint(ctx, frame("wizzard_m", "idle", now), mx - px * 0.3, my, scale, false, 1, "#3a1d55", 0.45);
      glow(trader.x, trader.y - 0.3, 2.2, "#c58bff", 0.25 + 0.06 * Math.sin(now / 400));
    }
  }
  if (f.shop && S.seen.has(f.shop.room)) {
    const [sx, sy] = toScreen(f.shop.x, f.shop.y + 0.4);
    sprite(ctx, "crate", sx - px * 1.1, sy, scale);
    sprite(ctx, "crate", sx + px * 1.1, sy + scale * 2, scale);
    sprite(ctx, "flask_big_red", sx - px * 1.1, sy - px * 0.9, scale * 0.8);
    sprite(ctx, "flask_big_blue", sx + px * 1.1, sy - px * 0.8, scale * 0.8);
    shadow(sx, sy, px * 0.36);
    sprite(ctx, frame(f.shop.kind === "peddler" ? "pumpkin_dude" : "lizard_m", "idle", now), sx, sy, scale);
    label(f.shop.kind === "peddler" ? "Peddler" : "Gatekeeper", sx, sy - px * 2, "#f2b33d", 0.8);
  }
}

/** Circles on the floor: the Crusader's dome, the Monk's circle, caltrops, lava, and a boss's pools. */
function drawZones(sNow: number, now: number) {
  const px = tilePx();
  for (const [id, z] of S.zones) {
    const left = 1 - (sNow - z.ms0) / (z.dur * 1000);
    if (left <= 0) { S.zones.delete(id); continue; }
    // A zone that follows its owner is drawn where that player is on this screen.
    const who = z.f ? (z.f === S.me ? { x: S.x, y: S.y } : (() => { const row = S.snaps.at(-1)?.p.get(z.f); return row ? { x: row[1], y: row[2] } : null; })()) : null;
    const wx = who ? who.x : z.x, wy = who ? who.y : z.y;
    const [zx, zy] = toScreen(wx, wy);
    const circle = (r: number) => { ctx.beginPath(); ctx.arc(zx, zy, r * px, 0, 7); };
    if (z.kd === "aegis") {
      // A dome of light: brightest at its rim, ribs arching over it, marks turning round the edge, motes rising inside.
      const R = z.r * px, beat = 0.5 + 0.5 * Math.sin(now / 170), fade = Math.min(1, left * z.dur * 3);
      const wash = ctx.createRadialGradient(zx, zy, R * 0.15, zx, zy, R);
      wash.addColorStop(0, "rgba(150, 205, 255, 0.04)"); wash.addColorStop(0.75, "rgba(150, 205, 255, 0.20)"); wash.addColorStop(1, "rgba(225, 242, 255, 0.5)");
      ctx.globalAlpha = fade;
      circle(z.r); ctx.fillStyle = wash; ctx.fill();
      ctx.lineWidth = scale * 2; ctx.strokeStyle = `rgba(240, 250, 255, ${0.65 + 0.3 * beat})`; ctx.stroke();
      ctx.lineWidth = scale * 1.2;
      for (const [w, a] of [[1, 0.5], [0.62, 0.3], [0.25, 0.22]]) { ctx.beginPath(); ctx.ellipse(zx, zy, R * w, R * 1.02, 0, Math.PI, 2 * Math.PI); ctx.strokeStyle = `rgba(205, 233, 255, ${a})`; ctx.stroke(); }
      ctx.beginPath(); ctx.ellipse(zx, zy - R * 0.52, R * 0.85, R * 0.16, 0, 0, 7); ctx.strokeStyle = "rgba(205, 233, 255, 0.22)"; ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = now / 1100 + (i * Math.PI) / 4, rx = zx + Math.cos(a) * R, ry = zy + Math.sin(a) * R, s = scale * (i % 2 ? 2 : 3.5);
        ctx.save(); ctx.translate(rx, ry); ctx.rotate(Math.PI / 4); ctx.fillStyle = i % 2 ? "rgba(255, 255, 255, 0.85)" : "rgba(255, 233, 150, 0.95)"; ctx.fillRect(-s / 2, -s / 2, s, s); ctx.restore();
      }
      ctx.globalAlpha = 1;
      glow(wx, wy, z.r * 1.45, "#8ec8ff", (0.34 + 0.1 * beat) * fade);
      if (Math.random() < 0.3) { const an = Math.random() * 6.283, d = Math.random() * z.r * 0.9; emit(SPARK, wx + Math.cos(an) * d, wy + Math.sin(an) * d, 1, "#e6f4ff", { up: 2.6, speed: 0.3, life: 0.7, z: 0.1 }); }
    } else if (z.kd === "sanctuary") {
      const pulse = z.pulse ? Math.min(1, Math.max(0, 1 - (now - z.pulse) / 400)) : 0;
      // Holy ground: a soft green field, brightest at its rim, with a turning flower of eight petals, a ring of gold marks,
      // motes that rise from it, and a wave that runs from the middle to the edge each time it pulses.
      const R = z.r * px, fade = Math.min(1, left * z.dur * 2.5), turn = now / 2600;
      glow(wx, wy, z.r * 1.3, "#8ff0a0", (0.16 + 0.4 * pulse) * fade);
      ctx.globalAlpha = fade;
      const field = ctx.createRadialGradient(zx, zy, R * 0.1, zx, zy, R);
      field.addColorStop(0, `rgba(190, 255, 200, ${0.22 + 0.2 * pulse})`); field.addColorStop(0.7, `rgba(123, 224, 138, ${0.12 + 0.15 * pulse})`); field.addColorStop(1, `rgba(123, 224, 138, ${0.3 + 0.2 * pulse})`);
      circle(z.r); ctx.fillStyle = field; ctx.fill();
      ctx.lineWidth = scale * 2; ctx.strokeStyle = `rgba(222, 255, 214, ${0.75 + 0.25 * pulse})`; ctx.stroke();
      circle(z.r * 0.86); ctx.lineWidth = scale; ctx.strokeStyle = "rgba(255, 229, 138, 0.55)"; ctx.setLineDash([scale * 2, scale * 5]); ctx.lineDashOffset = -now / 70; ctx.stroke(); ctx.setLineDash([]);
      // The flower: eight petals, each two arcs that meet at a point.
      ctx.lineWidth = scale * 1.3; ctx.strokeStyle = `rgba(214, 255, 217, ${0.5 + 0.4 * pulse})`; ctx.fillStyle = `rgba(160, 240, 175, ${0.1 + 0.12 * pulse})`;
      for (let i = 0; i < 8; i++) {
        const an = turn + (i * Math.PI) / 4, tipX = zx + Math.cos(an) * R * 0.7, tipY = zy + Math.sin(an) * R * 0.7, side = R * 0.2;
        const mx = zx + Math.cos(an) * R * 0.38, my = zy + Math.sin(an) * R * 0.38;
        ctx.beginPath(); ctx.moveTo(zx, zy);
        ctx.quadraticCurveTo(mx - Math.sin(an) * side, my + Math.cos(an) * side, tipX, tipY);
        ctx.quadraticCurveTo(mx + Math.sin(an) * side, my - Math.cos(an) * side, zx, zy);
        ctx.fill(); ctx.stroke();
      }
      // Gold marks round the rim, turning the other way.
      for (let i = 0; i < 12; i++) { const an = -turn * 1.6 + (i * Math.PI) / 6, s = scale * (i % 3 ? 2 : 3.5); ctx.save(); ctx.translate(zx + Math.cos(an) * R * 0.93, zy + Math.sin(an) * R * 0.93); ctx.rotate(Math.PI / 4); ctx.fillStyle = i % 3 ? "rgba(234, 255, 214, 0.85)" : "rgba(255, 229, 138, 0.95)"; ctx.fillRect(-s / 2, -s / 2, s, s); ctx.restore(); }
      // The pulse: a bright wave from the middle to the edge.
      if (pulse > 0) { circle(z.r * (1 - pulse)); ctx.lineWidth = scale * 4 * pulse; ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * pulse})`; ctx.stroke(); }
      ctx.globalAlpha = 1;
      if (Math.random() < 0.35) { const an = Math.random() * 6.283, d = Math.random() * z.r * 0.9; emit(SPARK, wx + Math.cos(an) * d, wy + Math.sin(an) * d, 1, Math.random() < 0.25 ? "#ffe58a" : "#c9ffd0", { up: 2.2, speed: 0.3, life: 0.9, z: 0.1 }); }
    } else if (z.kd === "caltrops" && z.v === 1) {
      // Rupture: blood on the floor, spreading from where the enemy stood.
      const grow = Math.min(1, 0.3 + (1 - left) * 6);
      ctx.save(); ctx.translate(zx, zy); ctx.scale(1, 0.62);
      ctx.beginPath(); ctx.arc(0, 0, z.r * px * grow, 0, 7); ctx.fillStyle = `rgba(150, 20, 40, ${0.6 * Math.min(1, left * 4)})`; ctx.fill();
      ctx.lineWidth = scale; ctx.strokeStyle = `rgba(255, 96, 116, ${0.7 * Math.min(1, left * 4)})`; ctx.stroke();
      ctx.beginPath(); ctx.arc(-z.r * px * 0.25, -z.r * px * 0.2, z.r * px * 0.3 * grow, 0, 7); ctx.fillStyle = "rgba(210, 50, 70, 0.4)"; ctx.fill();
      ctx.restore();
    } else if (z.kd === "caltrops") {
      // Caltrops: four-pointed spikes of steel flung out from the middle, lying in a ring of scuffed ground, glinting now and then.
      const age = (sNow - z.ms0) / 1000, out = Math.min(1, age / 0.22), gone = Math.min(1, left * z.dur * 2.5);
      ctx.globalAlpha = gone;
      circle(z.r); ctx.fillStyle = "rgba(60, 40, 50, 0.22)"; ctx.fill();
      ctx.lineWidth = scale; ctx.setLineDash([scale * 2, scale * 3]); ctx.strokeStyle = "rgba(255, 120, 130, 0.6)"; ctx.stroke(); ctx.setLineDash([]);
      const count = Math.round(12 * z.r * z.r / 2.56);
      for (let i = 0; i < count; i++) {
        const an = i * 2.399 + z.x, d = z.r * 0.92 * Math.sqrt((i + 0.5) / count) * out;
        const cx = zx + Math.cos(an) * d * px, cy = zy + Math.sin(an) * d * px - (1 - out) * px * 0.5, s = scale * (i % 3 === 0 ? 3 : 2.4);
        const glint = Math.sin(now / 240 + i * 1.9) > 0.93;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(i * 0.9 + (1 - out) * 6);
        ctx.fillStyle = "#2b1d3a"; ctx.fillRect(-s - scale * 0.5, -scale, 2 * s + scale, scale * 2); ctx.fillRect(-scale, -s - scale * 0.5, scale * 2, 2 * s + scale);
        ctx.fillStyle = glint ? "#ffffff" : i % 2 ? "#c9cbdc" : "#9fa3bb"; ctx.fillRect(-s, -scale * 0.5, 2 * s, scale); ctx.fillRect(-scale * 0.5, -s, scale, 2 * s);
        ctx.restore();
        if (glint && Math.random() < 0.1) emit(SPARK, wx + Math.cos(an) * d, wy + Math.sin(an) * d, 1, "#ffffff", { speed: 0.4, up: 1, life: 0.3, z: 0.1 });
      }
      ctx.globalAlpha = 1;
    } else if (z.kd === "venom") {
      // Poison on the ground: a sick green pool that bubbles.
      circle(z.r); ctx.fillStyle = `rgba(70, 150, 50, ${0.4 * Math.min(1, left * z.dur * 2)})`; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = "rgba(160, 240, 110, 0.8)"; ctx.stroke();
      for (let i = 0; i < 4; i++) { const u = (now / 700 + i / 4 + z.x) % 1, an = i * 2.4 + z.y; ctx.beginPath(); ctx.arc(zx + Math.cos(an) * z.r * px * 0.5, zy + Math.sin(an) * z.r * px * 0.5 - u * px * 0.3, scale * (1 + 2 * u), 0, 7); ctx.strokeStyle = `rgba(190, 255, 140, ${1 - u})`; ctx.stroke(); }
    } else if (z.kd === "balm") {
      // Healing ground left by a Pilgrim's Path: soft green, with a small cross of light.
      circle(z.r); ctx.fillStyle = `rgba(150, 240, 170, ${0.28 * Math.min(1, left * z.dur * 2)})`; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = "rgba(234, 255, 214, 0.7)"; ctx.stroke();
      ctx.fillStyle = `rgba(255, 255, 255, ${0.6 * Math.min(1, left * z.dur * 2)})`; ctx.fillRect(zx - scale * 3, zy - scale, scale * 6, scale * 2); ctx.fillRect(zx - scale, zy - scale * 3, scale * 2, scale * 6);
    } else if (z.kd === "lava") {
      circle(z.r); ctx.fillStyle = `rgba(255, 150, 40, ${0.38 + 0.08 * Math.sin(now / 120)})`; ctx.fill();
      circle(z.r * 0.6); ctx.fillStyle = "rgba(255, 224, 110, 0.45)"; ctx.fill();
      ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#ffcf6a"; circle(z.r); ctx.stroke();
      glow(wx, wy, z.r * 1.5, "#ff8a2e", 0.42 + 0.08 * Math.sin(now / 120));
      if (Math.random() < 0.12 * z.r) { const an = Math.random() * 6.283, d = Math.random() * z.r * 0.9; emit(EMBER, wx + Math.cos(an) * d, wy + Math.sin(an) * d, 1, "#ffc04a", { z: 0.1 }); }
      for (let i = 0; i < 10; i++) {
        const u = (now / 700 + i * 0.37) % 1, an = i * 2.399, d = z.r * (0.15 + 0.75 * ((i * 53) % 10) / 10) * px;
        const size = scale * (1.5 + 2.5 * Math.sin(u * Math.PI));
        ctx.fillStyle = `rgba(255, 240, 170, ${Math.sin(u * Math.PI)})`;
        ctx.fillRect(zx + Math.cos(an) * d - size / 2, zy + Math.sin(an) * d - size / 2 - u * px * 0.4, size, size);
      }
    } else {
      // A boss's pool: an enemy thing, so it is red.
      circle(z.r); ctx.fillStyle = `rgba(190, 40, 70, ${0.4 + 0.1 * Math.sin(now / 150)})`; ctx.fill();
      ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#ff5a3c"; ctx.stroke();
    }
    if (z.kd !== "pool" && z.kd !== "caltrops") {
      ctx.beginPath(); ctx.arc(zx, zy, z.r * px - scale * 3, -Math.PI / 2, -Math.PI / 2 + left * 2 * Math.PI);
      ctx.strokeStyle = "#f2b33d"; ctx.lineWidth = scale; ctx.stroke();
    }
  }
}

/** Enemy warnings: a red shape on the floor that fills up; it lands when it is full. */
function drawTelegraphs(sNow: number, now: number) {
  const px = tilePx();
  for (const [id, t] of S.tgs) {
    // Shown a little ahead, by the time your position takes to reach the server: be out when it is full.
    const prog = (sNow + S.rtt / 2 - t.ms0) / (t.dur * 1000);
    if (t.c === 3 && prog < 1) rocksNow.push({ x: t.x, y: t.y, p: prog, r: t.r, id });
    if (prog >= 1 && t.c === 3) {
      // A rock of a quake lands: it breaks, and the floor jumps.
      const d = Math.hypot(t.x - S.x, t.y - S.y);
      emit(DUST, t.x, t.y + 0.2, 14, "#b9b0a0", { ring: t.r * 0.5, speed: 3.5, z: 0.1, size: 4, life: 0.8 });
      emit(SPARK, t.x, t.y, 9, "#8d8577", { speed: 6, up: 4, z: 0.3, size: 3, life: 0.6 });
      S.fx.push({ kind: "ring", x: t.x, y: t.y, t0: now, life: 260, r: t.r, colour: "#d9cdb8" });
      if (d < 16) { foe("thud", Math.max(0.15, 0.7 - d * 0.04)); jolt(d < 5 ? 7 : 4, Math.random() * 6.28); }
      S.tgs.delete(id);
      continue;
    }
    if (prog >= 1) {
      if (t.s !== "portal") S.fx.push({ kind: "ring", x: t.s === "line" ? t.x + (Math.cos(t.a) * t.l) / 2 : t.x, y: t.s === "line" ? t.y + (Math.sin(t.a) * t.l) / 2 : t.y, t0: now, life: 220, r: t.s === "circle" ? t.r : 1.2, colour: t.b && !t.c ? `rgb(${BOSS_TONE[Math.min(3, Math.max(1, S.lvl)) - 1][0]})` : "#ff5a3c" });
      // A big one lands with dust thrown up round its edge; a boss's slam holds the picture for a beat.
      const big = t.s === "circle" && t.r >= 4.5, near = Math.hypot(t.x - S.x, t.y - S.y) < (t.r || 3) + 6;
      if (t.s === "circle" && t.r >= 2.5) emit(DUST, t.x, t.y + 0.2, big ? 22 : 10, "#d9cdb8", { ring: t.r * 0.85, speed: 2.5, z: 0.1, size: 4, life: 0.7 });
      if (t.r > 3 || t.w > 1.5) jolt(big ? 8 : 4);
      if (big && near) { hitstop(55); S.fx.push({ kind: "glow", x: t.x, y: t.y, t0: now, life: 260, r: t.r, colour: "#ff6a4a", n: 0.5 }); }
      S.tgs.delete(id);
      continue;
    }
    // A circle that follows a player is drawn where that player is.
    if (t.f) { const row = S.snaps.at(-1)?.p.get(t.f); if (t.f === S.me) { t.x = S.x; t.y = S.y; } else if (row) { t.x = row[1]; t.y = row[2]; } }
    const [x, y] = toScreen(t.x, t.y);
    const p = Math.max(0, prog);
    if (t.s === "portal") {
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.55);
      ctx.beginPath(); ctx.arc(0, 0, t.r * px * (0.4 + p * 0.9), 0, 7); ctx.fillStyle = "rgba(90, 60, 160, 0.55)"; ctx.fill();
      ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#c9a8ff"; ctx.setLineDash([scale * 3, scale * 3]); ctx.lineDashOffset = now / 30; ctx.stroke();
      ctx.restore();
      continue;
    }
    // Red: get out. Blue: stand in it together. Purple: keep it to yourself.
    // A boss's own attacks wear its level's colour: red on the first level, pink on the second, dark purple on the third.
    const bossTone = t.b ? BOSS_TONE[Math.min(3, Math.max(1, S.lvl)) - 1] : null;
    const tone = t.c === 1 ? "58, 143, 255" : t.c === 2 ? "176, 108, 255" : bossTone?.[0] ?? "255, 90, 60";
    ctx.lineWidth = t.c && t.c !== 3 ? scale * 2 : scale; ctx.strokeStyle = `rgb(${tone})`;
    const shape = (grow: number) => {
      ctx.beginPath();
      if (t.s === "circle") ctx.arc(x, y, t.r * px * grow, 0, 7);
      else if (t.s === "cone") { ctx.moveTo(x, y); ctx.arc(x, y, t.r * px * grow, t.a - t.h, t.a + t.h); ctx.closePath(); }
      else {
        const c = Math.cos(t.a), s = Math.sin(t.a), hw = (t.w / 2) * px, len = t.l * px * grow;
        ctx.moveTo(x - s * hw, y + c * hw); ctx.lineTo(x + c * len - s * hw, y + s * len + c * hw);
        ctx.lineTo(x + c * len + s * hw, y + s * len - c * hw); ctx.lineTo(x + s * hw, y - c * hw); ctx.closePath();
      }
    };
    const deep = !t.c && bossTone ? bossTone[1] : 1;
    if (deep > 1) ctx.lineWidth = scale * 2;
    shape(1); ctx.fillStyle = `rgba(${tone}, ${0.16 * deep})`; ctx.fill(); ctx.stroke();
    shape(p); ctx.fillStyle = `rgba(${tone}, ${Math.min(0.8, 0.5 * deep)})`; ctx.fill();
    if (t.c === 1 || t.c === 2) label(t.c === 1 ? "Bundle up" : "Spread out", x, y - t.r * px * 0.55, `rgb(${tone})`, 0.9);
  }
}

function shadow(x: number, y: number, r: number) {
  ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.4, 0, 0, 7); ctx.fillStyle = "rgba(20, 10, 30, 0.35)"; ctx.fill();
}

function bar(x: number, y: number, w: number, frac: number, colour: string) {
  const h = scale * 2;
  ctx.fillStyle = "#3b2a4a"; ctx.fillRect(x - w / 2 - scale, y - scale, w + 2 * scale, h + 2 * scale);
  ctx.fillStyle = "#1c1226"; ctx.fillRect(x - w / 2, y, w, h);
  ctx.fillStyle = colour; ctx.fillRect(x - w / 2, y, Math.max(0, w * frac), h);
}

/**
 * The void: black, with a night sky that slides past as you walk (far stars slowly, near ones faster), a faint ring
 * under your feet, and the door, a tall arch of light, only once it is near enough to be on the screen. Nothing points to it.
 */
/** A heart of flat colour, `r` from its middle to its side, with a light on its left lobe. */
function heartShape(x: number, y: number, r: number, colour: string, light: string) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x, y + r);
  ctx.bezierCurveTo(x - r * 1.5, y - r * 0.1, x - r * 0.75, y - r * 1.15, x, y - r * 0.4);
  ctx.bezierCurveTo(x + r * 0.75, y - r * 1.15, x + r * 1.5, y - r * 0.1, x, y + r);
  ctx.fill();
  ctx.lineWidth = Math.max(1, scale); ctx.strokeStyle = "#3b0a1a"; ctx.stroke();
  ctx.fillStyle = light; ctx.fillRect(Math.round(x - r * 0.55), Math.round(y - r * 0.5), Math.max(1, Math.round(r * 0.25)), Math.max(1, Math.round(r * 0.25)));
}
/**
 * The Giant's colosseum: a round floor of raked sand under a hot sky, a stone wall all round it, and above the wall
 * rows of seats full of a crowd that never sits still. Drawn in the world's own space, so everything else lands on it.
 */
function drawArena(now: number) {
  const W = canvas.width, H = canvas.height, px = tilePx();
  const [cx, cy] = toScreen(ARENA.x, ARENA.y);
  ctx.fillStyle = "#1c1210"; ctx.fillRect(0, 0, W, H);
  const ring = (r: number, colour: string) => { ctx.beginPath(); ctx.arc(cx, cy, r * px, 0, 7); ctx.fillStyle = colour; ctx.fill(); };
  // The stands, from the back row down to the wall.
  const rows = ["#2a1c1a", "#3a2622", "#4a302a", "#5a3a30"];
  rows.forEach((c, i) => ring(ARENA.r + 6.4 - i * 1.3, c));
  // The crowd: dots of colour on every row, each bobbing to its own time.
  const cloth = ["#e8c070", "#d9534f", "#5fa8d3", "#8fd16a", "#f2f0e6", "#c58bff", "#ff9a4a"];
  for (let row = 0; row < 4; row++) {
    const r = ARENA.r + 5.75 - row * 1.3, n = Math.floor(r * 5.2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832 + row * 0.37, hop = Math.max(0, Math.sin(now / 160 + i * 1.7 + row * 2.1)) * 0.16;
      const x = cx + Math.cos(a) * r * px, y = cy + Math.sin(a) * r * px - hop * px;
      if (x < -px || y < -px || x > W + px || y > H + px) continue;
      ctx.fillStyle = cloth[(i * 7 + row * 3) % cloth.length]; ctx.fillRect(Math.round(x - px * 0.16), Math.round(y - px * 0.1), Math.round(px * 0.32), Math.round(px * 0.36));
      ctx.fillStyle = "#e9c9a4"; ctx.fillRect(Math.round(x - px * 0.1), Math.round(y - px * 0.3), Math.round(px * 0.2), Math.round(px * 0.2));
    }
  }
  // The wall, and the sand inside it.
  ring(ARENA.r + 1.15, "#3b2a4a"); ring(ARENA.r + 0.95, "#8a7a6a"); ring(ARENA.r + 0.45, "#6d5f52"); ring(ARENA.r + 0.2, "#4a3f38");
  ring(ARENA.r + 0.1, "#d9b36a"); ring(ARENA.r - 0.5, "#e3bf78");
  // Blocks in the wall, and banners hung on it.
  for (let i = 0; i < 44; i++) { const a = (i / 44) * 6.2832; ctx.fillStyle = "#3b2a4a"; ctx.fillRect(Math.round(cx + Math.cos(a) * (ARENA.r + 0.7) * px), Math.round(cy + Math.sin(a) * (ARENA.r + 0.7) * px), Math.max(1, scale), Math.round(px * 0.3)); }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 6.2832 + 0.39, bx = cx + Math.cos(a) * (ARENA.r + 0.7) * px, by = cy + Math.sin(a) * (ARENA.r + 0.7) * px;
    ctx.fillStyle = i % 2 ? "#c0392b" : "#e8c070"; ctx.fillRect(Math.round(bx - px * 0.25), Math.round(by - px * 0.35), Math.round(px * 0.5), Math.round(px * 0.8 + Math.sin(now / 300 + i) * scale));
    ctx.fillStyle = "#3b0a1a"; ctx.fillRect(Math.round(bx - px * 0.08), Math.round(by - px * 0.05), Math.round(px * 0.16), Math.round(px * 0.16));
  }
  // Raked sand: rings, and darker flecks that stay where they are.
  ctx.lineWidth = Math.max(1, scale); ctx.strokeStyle = "rgba(160, 120, 60, 0.28)";
  for (const r of [3, 6, 9]) { ctx.beginPath(); ctx.arc(cx, cy, r * px, 0, 7); ctx.stroke(); }
  for (let i = 0; i < 160; i++) {
    const a = (Math.abs(Math.sin(i * 127.1) * 43758.5453) % 1) * 6.2832, d = Math.sqrt(Math.abs(Math.sin(i * 269.5) * 43758.5453) % 1) * (ARENA.r - 0.4);
    ctx.fillStyle = i % 3 ? "rgba(150, 110, 55, 0.5)" : "rgba(245, 222, 160, 0.7)";
    ctx.fillRect(Math.round(cx + Math.cos(a) * d * px), Math.round(cy + Math.sin(a) * d * px), Math.max(1, scale * (1 + (i % 2))), Math.max(1, scale));
  }
  // The wall's shadow on the sand, along its upper side.
  const sh = ctx.createRadialGradient(cx, cy + px * 1.2, (ARENA.r - 1.6) * px, cx, cy + px * 1.2, (ARENA.r + 1.2) * px);
  sh.addColorStop(0, "rgba(60, 30, 20, 0)"); sh.addColorStop(1, "rgba(60, 30, 20, 0.45)");
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, (ARENA.r + 0.1) * px, 0, 7); ctx.clip(); ctx.fillStyle = sh; ctx.fillRect(cx - (ARENA.r + 2) * px, cy - (ARENA.r + 2) * px, (ARENA.r + 2) * 2 * px, (ARENA.r + 2) * 2 * px); ctx.restore();
}
function drawVoid(now: number, me: Drawn | undefined) {
  const W = canvas.width, H = canvas.height, px = tilePx();
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#05030d"); sky.addColorStop(0.6, "#0a0618"); sky.addColorStop(1, "#040208");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // Two soft clouds of colour, very far away.
  for (const [cx, cy, col] of [[0.3, 0.35, "70, 40, 140"], [0.75, 0.7, "30, 60, 130"]] as const) {
    const ox = (((cx * W - S.x * px * 0.03) % W) + W) % W, oy = (((cy * H - S.y * px * 0.03) % H) + H) % H;
    const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, H * 0.55); g.addColorStop(0, `rgba(${col}, 0.16)`); g.addColorStop(1, `rgba(${col}, 0)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  // Stars in three layers. Each star's place comes from its number, so the sky is the same every frame.
  for (let layer = 0; layer < 3; layer++) {
    const par = [0.05, 0.14, 0.32][layer], n = [150, 90, 45][layer], size = (layer + 1) * 0.5 * scale;
    for (let i = 0; i < n; i++) {
      const hx = Math.abs(Math.sin(i * 127.1 + layer * 311.7) * 43758.5453) % 1, hy = Math.abs(Math.sin(i * 269.5 + layer * 183.3) * 43758.5453) % 1;
      const x = (((hx * W - S.x * px * par) % W) + W) % W, y = (((hy * H - S.y * px * par) % H) + H) % H;
      const tw = 0.55 + 0.45 * Math.sin(now / (500 + (i % 7) * 130) + i);
      ctx.fillStyle = i % 11 === 0 ? `rgba(190, 160, 255, ${tw})` : i % 7 === 0 ? `rgba(160, 210, 255, ${tw})` : `rgba(255, 255, 255, ${tw * (0.5 + layer * 0.25)})`;
      ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(size)), Math.max(1, Math.round(size)));
    }
  }
  const door = S.you?.void as [number, number] | undefined;
  if (door) {
    const [dx, dy] = toScreen(door[0], door[1]);
    // No sign of the door until it is on the screen: the search is blind.
    if (!(dx < -px * 3 || dy < -px * 3 || dx > W + px * 3 || dy > H + px * 3)) {
      // The door: an arch of light standing on nothing, with light pouring down from it.
      const w = px * 1.3, h = px * 2.6, beat = 0.8 + 0.2 * Math.sin(now / 300);
      const g = ctx.createRadialGradient(dx, dy - h / 2, 0, dx, dy - h / 2, px * 6); g.addColorStop(0, `rgba(200, 180, 255, ${0.5 * beat})`); g.addColorStop(1, "rgba(200, 180, 255, 0)");
      ctx.fillStyle = g; ctx.fillRect(dx - px * 6, dy - h / 2 - px * 6, px * 12, px * 12);
      ctx.beginPath(); ctx.moveTo(dx - w / 2, dy); ctx.lineTo(dx - w / 2, dy - h + w / 2); ctx.arc(dx, dy - h + w / 2, w / 2, Math.PI, 0); ctx.lineTo(dx + w / 2, dy); ctx.closePath();
      const fill = ctx.createLinearGradient(0, dy - h, 0, dy); fill.addColorStop(0, "#ffffff"); fill.addColorStop(1, "#b89cff");
      ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = scale * 2; ctx.strokeStyle = "#e6dcff"; ctx.stroke();
      ctx.save(); ctx.translate(dx, dy); ctx.scale(1, 0.35); ctx.beginPath(); ctx.arc(0, 0, w * (1.1 + 0.15 * beat), 0, 7); ctx.fillStyle = `rgba(200, 180, 255, ${0.35 * beat})`; ctx.fill(); ctx.restore();
      for (let i = 0; i < 6; i++) { const u = (now / 900 + i / 6) % 1; ctx.fillStyle = `rgba(255, 255, 255, ${1 - u})`; ctx.fillRect(dx + Math.sin(i * 2.1) * w * 0.4, dy - h * u, scale * 2, scale * 2); }
    }
  }
  if (me) {
    const [mx, my] = toScreen(S.x, S.y + 0.4);
    ctx.save(); ctx.translate(mx, my); ctx.scale(1, 0.4); ctx.beginPath(); ctx.arc(0, 0, px * (0.9 + 0.1 * Math.sin(now / 400)), 0, 7); ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "rgba(184, 156, 255, 0.5)"; ctx.stroke(); ctx.restore();
    drawPlayer(me, now);
  }
}

function drawEnemy(rb: ERow, ra: ERow | undefined, x: number, y: number, now: number) {
  const px = tilePx();
  // Struck: knocked a little way along the blow, and straight back.
  const rc = recoil.get(rb[0]), rk = rc ? Math.max(0, 1 - (now - rc.t0) / 130) : 0;
  const [sx, sy] = toScreen(x + (rc ? rc.dx * 0.24 * rk * rk : 0), y + (rc ? rc.dy * 0.24 * rk * rk : 0));
  if (rb[1] === RIFT_TYPE) return drawRift(sx, sy + 0.4 * px, rb[4], now);
  if (rb[1] === BARREL_TYPE || rb[1] === FROST_BARREL_TYPE) return drawBarrel(sx, sy + 0.4 * px, rb[1] === FROST_BARREL_TYPE, now);
  const base = ENEMY_ART[rb[1]], state = rb[5], st = rb[7];
  // Elites are bigger and wear a gold ring; a champion is bigger still.
  const role = rb[8] ?? 0;
  // A vault's champion is the biggest of all.
  const art = st & 384 ? { ...base, zoom: base.zoom * (role & 2 ? 2.1 : st & 256 ? 1.7 : 1.3), r: base.r * (role & 2 ? 1.4 : 1.2) } : base;
  const feet = sy + Math.min(0.6, art.r) * px;
  const tall = px * 1.3 * art.zoom;
  shadow(sx, feet, px * (0.3 + art.r * 0.5));
  if (st & 384) { ctx.beginPath(); ctx.ellipse(sx, feet, px * (0.55 + art.r * 0.5), px * (0.22 + art.r * 0.2), 0, 0, 7); ctx.lineWidth = scale * 2; ctx.strokeStyle = st & 256 ? "#ff5a3c" : "#f2b33d"; ctx.setLineDash([scale * 3, scale * 2]); ctx.lineDashOffset = now / 50; ctx.stroke(); ctx.setLineDash([]); }
  const moving = !!ra && Math.hypot(rb[2] - ra[2], rb[3] - ra[3]) > 0.02 && !(st & 16);
  // Winding up: the enemy crouches, so you can read it from the body as well as the floor.
  const squash = state === 1 ? 0.8 + 0.06 * Math.sin(now / 40) : 1;
  const t = st & 16 ? 0 : now;
  const name = art.two ? frame(art.sprite, moving ? "run" : "idle", t, rb[0]) : frameOne(art.sprite, t, rb[0]);
  const flip = Math.cos(rb[6]) < 0;
  if (role & 16) {
    // The Tower Guardian's wings, behind it: pale and half there, like a ghost's, beating slowly and trailing wisps.
    const beat = 0.72 + 0.28 * Math.sin(now / 520), fade = 0.3 + 0.12 * Math.sin(now / 340 + 1);
    drawWings(sx, feet - tall * 0.62, tall * 1.35, beat, fade * 0.55, "200, 225, 255");
    drawWings(sx, feet - tall * 0.62, tall * 1.1, beat, fade, "240, 248, 255");
    if (Math.random() < 0.35) emit(SPARK, x + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.9), y - 0.9 - Math.random() * 0.6, 1, "#eef6ff", { up: -0.5, speed: 0.3, life: 0.9, z: 1 });
  }
  sprite(ctx, name, sx, feet, scale * art.zoom, flip, squash);
  // The kinds that jump and shoot wear their own colour.
  if (base.tint) spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, base.tint, 0.5);
  // A jackpot's leader shines gold.
  if (role & 8) { spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#ffd23a", 0.35 + 0.2 * Math.sin(now / 150)); glow(x, y - 0.5, 1.8, "#ffd23a", 0.4); if (Math.random() < 0.25) emit(SPARK, x + (Math.random() - 0.5), y, 1, "#fff1a8", { z: 1.2, up: 1.5, life: 0.6, speed: 0.4 }); }
  // A vault's champion is dark red, with horns of flame; one of a volatile pack glows orange.
  if (role & 2) { spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#7a0f1f", 0.45); glow(x, y - 0.6, 1.6, "#ff3b2e", 0.3 + 0.1 * Math.sin(now / 200)); if (Math.random() < 0.2) emit(EMBER, x + (Math.random() - 0.5) * 0.8, y, 1, "#ff5a3c", { z: 1.6, up: 1.8, life: 0.7, speed: 0.3 }); }
  if (role & 4) { spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#ff8a1e", 0.3 + 0.2 * Math.sin(now / 120 + rb[0])); glow(x, y - 0.2, 0.8, "#ff8a1e", 0.25); }
  // What ails it shows on its body as a light wash of colour: poison green, bleed red, burn orange, chill blue.
  // With more than one, the colours take turns.
  const washes = [[1, "#7be05a"], [2, "#ff3b52"], [4, "#ff9a2e"], [8, "#7fd0ff"], [2048, "#9a8f80"]].filter(([bit]) => st & (bit as number));
  if (washes.length) spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, washes[Math.floor(now / 320) % washes.length][1] as string, 0.3 + 0.1 * Math.sin(now / 110));
  // Burning and shocked enemies light the floor around them.
  if (st & 4) { glow(x, y - 0.2, 0.95, "#ff9a2e", 0.3); if (Math.random() < 0.06) emit(EMBER, x, y, 1, "#ffc04a", { z: 0.5 }); }
  if (st & 32) glow(x, y - 0.3, 0.85, "#b89cff", 0.22 + 0.14 * Math.sin(now / 40 + rb[0]));
  // Crippled: a snare round its feet.
  if (st & 2048) { ctx.beginPath(); ctx.ellipse(sx, feet, px * 0.45, px * 0.18, 0, 0, 7); ctx.strokeStyle = "#5c4a33"; ctx.lineWidth = scale * 2.5; ctx.setLineDash([scale * 2, scale * 2]); ctx.stroke(); ctx.setLineDash([]); }
  // A quick one of its kind is washed yellow and trails a streak.
  if (st & 1024) { spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#ffe14a", 0.28); label("»", sx, feet - tall - scale * 4, "#ffe14a", 1.1); }
  // Struck: a white flash for a moment.
  const struck = now - (S.hitAt.get(rb[0]) ?? -1e9);
  if (struck < 110) spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#ffffff", 0.9 * (1 - struck / 110) + 0.1);
  if (st & 16) {
    // Frozen solid.
    ctx.fillStyle = "rgba(170, 228, 255, 0.55)"; ctx.strokeStyle = "#e8f8ff"; ctx.lineWidth = scale;
    ctx.beginPath(); ctx.roundRect(sx - px * 0.55 * art.zoom, feet - tall, px * 1.1 * art.zoom, tall + scale * 2, scale * 2); ctx.fill(); ctx.stroke();
  }
  // A runner carries a coin over its head, so you can pick it out of the crowd.
  if (st & 512) sprite(ctx, `coin_anim_f${Math.floor(now / 120) % 4}`, sx, feet - tall - scale * 2 + Math.sin(now / 150) * scale, scale * 1.5);
  if (st & 64) { ctx.beginPath(); ctx.arc(sx, feet - tall / 2, px * (1 + art.r) * (1 + 0.1 * Math.sin(now / 60)), 0, 7); ctx.strokeStyle = "#ff5a3c"; ctx.lineWidth = scale * 2; ctx.stroke(); }
  if (state === 4 && !(st & 16)) for (let i = 0; i < 3; i++) {
    const an = now / 150 + (i * 2 * Math.PI) / 3;
    ctx.fillStyle = "#ffe066"; ctx.fillRect(sx + Math.cos(an) * px * 0.4 - scale, feet - tall + Math.sin(an) * px * 0.12, scale * 2, scale * 2);
  }
  // What ails it, as small coloured pips: poison, bleed, burn, chill, shock.
  const pips = [[1, "#8fe07a"], [2, "#ff6b7d"], [4, "#ffb04a"], [8, "#a9e4ff"], [32, "#d9c2ff"]].filter(([bit]) => st & (bit as number));
  pips.forEach(([, colour], i) => { ctx.fillStyle = "#2b1d3a"; ctx.fillRect(sx + (i - pips.length / 2) * scale * 4 - scale / 2, feet - tall - scale * 6.5, scale * 4, scale * 4); ctx.fillStyle = colour as string; ctx.fillRect(sx + (i - pips.length / 2) * scale * 4 + scale / 2, feet - tall - scale * 5.5, scale * 2, scale * 2); });
  // The floor's guardian shines gold. The Haunt is a black shape with a skull over its name.
  // The Tower Guardian: washed white, in a cold pale light.
  if (role & 16) { spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#ffffff", 0.66); glow(x, y - 0.6, 2.4, "#dfeaff", 0.2 + 0.08 * Math.sin(now / 250)); }
  if (role & 64) {
    // The Mad Sorcerer: awash in violet, sparks flying off him, his name over his head.
    spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#c85aff", 0.45);
    glow(x, y - 0.6, 2.4, "#c85aff", 0.4 + 0.15 * Math.sin(now / 120));
    if (Math.random() < 0.4) emit(SPARK, x + (Math.random() - 0.5) * 1.2, y - 0.5, 1, Math.random() < 0.5 ? "#f2c8ff" : "#c85aff", { up: 2.5, speed: 1, life: 0.6, z: 0.8 });
    label("The Mad Sorcerer", sx, feet - tall - scale * 9, "#e6a8ff", 0.9);
  }
  if (rb[1] === BOMBER_TYPE) {
    // The bomber: a hot glow that beats faster than a heart, and sparks off its fuse.
    glow(x, y - 0.4, 1.1, "#ff5a1a", 0.35 + 0.3 * Math.abs(Math.sin(now / 70)));
    if (Math.random() < 0.5) emit(SPARK, x, y - 0.2, 1, Math.random() < 0.5 ? "#ffd23a" : "#ff7a2a", { up: 2.5, speed: 1.2, life: 0.35, z: 1 });
  }
  if (rb[1] === NAPPER_TYPE) {
    // The Voidnapper: almost black, with a thin violet glow, dark motes falling from it, and its name.
    spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#05020c", 0.8);
    glow(x, y - 0.8, 2.2, "#5a28c8", 0.22 + 0.1 * Math.sin(now / 140));
    if (Math.random() < 0.5) emit(DUST, x + (Math.random() - 0.5) * 1.1, y - 0.6, 1, Math.random() < 0.75 ? "#0a0414" : "#4a22a8", { z: 1.4, up: -0.6, life: 0.8, speed: 0.4 });
    label("The Voidnapper", sx, feet - tall - scale * 9, "#b89cff", 0.9);
  }
  if (role & 32) {
    spriteTint(ctx, name, sx, feet, scale * art.zoom, flip, squash, "#0c0612", 0.85);
    glow(x, y - 0.8, 2.6, "#8e4fd0", 0.4 + 0.15 * Math.sin(now / 180));
    if (Math.random() < 0.4) emit(DUST, x + (Math.random() - 0.5) * 1.2, y, 1, "#3a1d55", { z: 1.2, up: 1.2, life: 0.9, speed: 0.3 });
    label("☠", sx, feet - tall - scale * 22, "#f4e9d0", 1.6);
    label("The Haunt", sx, feet - tall - scale * 9, "#c58bff", 0.9);
  }
  // A captain wears a gold crown and its rank over its head: one of the three the lift waits for.
  if (role & 1) {
    const cy = feet - tall - scale * 14, w = px * 0.5;
    ctx.beginPath(); ctx.moveTo(sx - w, cy); ctx.lineTo(sx - w, cy - px * 0.4); ctx.lineTo(sx - w / 2, cy - px * 0.15); ctx.lineTo(sx, cy - px * 0.5); ctx.lineTo(sx + w / 2, cy - px * 0.15); ctx.lineTo(sx + w, cy - px * 0.4); ctx.lineTo(sx + w, cy); ctx.closePath();
    ctx.fillStyle = "#f2b33d"; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = "#2b1d3a"; ctx.stroke();
    label("Captain", sx, cy - px * 0.8, "#f2b33d", 0.85);
  }
  // An elite's traits, named over its head, so you know what it will do to you.
  const traits = ELITE_TRAITS.filter((_, i) => (st >> 12) & (1 << i));
  if (traits.length) label(traits.map((tr) => tr[0].toUpperCase() + tr.slice(1)).join(", "), sx, feet - tall - scale * 9, st & 256 ? "#ff8a6c" : "#f2b33d", 0.75);
  if ((rb[4] < 1 || st & 384) && rb[0] !== S.boss?.id) bar(sx, feet - tall - scale * 2, px * (st & 256 ? 1.6 : 0.9), rb[4], st & 384 ? "#f2b33d" : "#d94b3d");
}

/**
 * What a class carries in its other hand: a Crusader's shield, a Monk's beads, a Ranger's quiver, a Wizard's tome.
 * Its colour comes from the item's style, and a Rare or Legendary one glows.
 */
function drawOffhand(cls: ClassId, st: ReturnType<typeof weaponStyle>, x: number, y: number, now: number) {
  const u = scale, main = st.rarity >= 1 ? `hsl(${(210 + st.hue) % 360} 55% 52%)` : "#8d8fa3", edge = "#2b1d3a", trim = st.glow || "#f4e9d0";
  if (st.glow) { const g = ctx.createRadialGradient(x, y, 0, x, y, u * 7); g.addColorStop(0, st.glow); g.addColorStop(1, "transparent"); ctx.globalAlpha *= 0.55 + (st.rarity >= 3 ? 0.2 * Math.sin(now / 170) : 0); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, u * 7, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
  ctx.fillStyle = edge;
  if (cls === "crusader") {
    ctx.beginPath(); ctx.moveTo(x - 3.5 * u, y - 4 * u); ctx.lineTo(x + 3.5 * u, y - 4 * u); ctx.lineTo(x + 3.5 * u, y + u); ctx.lineTo(x, y + 4.5 * u); ctx.lineTo(x - 3.5 * u, y + u); ctx.closePath(); ctx.fill();
    ctx.fillStyle = main; ctx.beginPath(); ctx.moveTo(x - 2.5 * u, y - 3 * u); ctx.lineTo(x + 2.5 * u, y - 3 * u); ctx.lineTo(x + 2.5 * u, y + 0.6 * u); ctx.lineTo(x, y + 3.2 * u); ctx.lineTo(x - 2.5 * u, y + 0.6 * u); ctx.closePath(); ctx.fill();
    ctx.fillStyle = trim; ctx.fillRect(x - 0.5 * u, y - 3 * u, u, 5.5 * u); ctx.fillRect(x - 2.5 * u, y - 1.5 * u, 5 * u, u);
  } else if (cls === "wizard") {
    ctx.fillRect(x - 3.5 * u, y - 3 * u, 7 * u, 6 * u);
    ctx.fillStyle = main; ctx.fillRect(x - 2.5 * u, y - 2 * u, 5 * u, 4 * u);
    ctx.fillStyle = trim; ctx.fillRect(x - 0.5 * u, y - 2 * u, u, 4 * u); ctx.fillRect(x + u, y - u, u, u);
  } else if (cls === "ranger") {
    ctx.fillRect(x - 2.5 * u, y - 3 * u, 5 * u, 7 * u);
    ctx.fillStyle = main; ctx.fillRect(x - 1.5 * u, y - 2 * u, 3 * u, 5 * u);
    ctx.fillStyle = trim; for (let i = -1; i <= 1; i++) ctx.fillRect(x + i * u - 0.4 * u, y - 5 * u, 0.8 * u, 3 * u);
  } else {
    for (let i = 0; i < 6; i++) { const an = (i * Math.PI) / 3 + now / 1200; ctx.fillStyle = edge; ctx.fillRect(x + Math.cos(an) * 2.6 * u - u, y + Math.sin(an) * 2.6 * u - u, 2 * u, 2 * u); ctx.fillStyle = i % 2 ? main : trim; ctx.fillRect(x + Math.cos(an) * 2.6 * u - 0.5 * u, y + Math.sin(an) * 2.6 * u - 0.5 * u, u, u); }
  }
}

/** A player who has died: a grey, see-through ghost hovering where they fell, until the next floor brings them back. */
function drawGhost(p: Drawn, now: number) {
  const px = tilePx();
  // Your own ghost stays where you fell, not where the server last heard from you.
  const row = p.row, [sx, sy] = toScreen(row[1], row[2]);
  const feet = sy + 0.4 * px - px * (0.25 + 0.08 * Math.sin(now / 420));
  const art = CLASS_ART[classOf(p.id)];
  ctx.save();
  ctx.globalAlpha = 0.45;
  // Black and white where the browser can do it; see-through everywhere.
  if ("filter" in ctx) ctx.filter = "grayscale(1) brightness(1.25)";
  sprite(ctx, frame(art.sprite, "idle", now), sx, feet, scale, Math.cos(row[3]) < 0);
  ctx.restore();
  ctx.globalAlpha = 0.6;
  label(p.mine ? "Your ghost" : `${S.seats[seatIndex(p.id)]?.name ?? ""} (ghost)`, sx, feet - px * 1.75, "#d8d2e0", 0.75);
  ctx.globalAlpha = 1;
}

function drawPlayer(p: Drawn, now: number) {
  const px = tilePx();
  // Hurt: rocked back from the blow for a moment.
  const hk = recoil.get(p.id), hr = hk ? Math.max(0, 1 - (now - hk.t0) / 150) : 0;
  const [sx, sy] = toScreen(p.x + (hk ? hk.dx * 0.2 * hr * hr : 0), p.y + (hk ? hk.dy * 0.2 * hr * hr : 0));
  // Orbiting Hoard: three coins circling.
  // Rings of light that go about with a player: Radiance, a Titan's Blessing, a Fire Spirit.
  for (const [key, au] of auras) {
    if (au.until <= now) { auras.delete(key); continue; }
    if ((au.id !== p.id && !au.all) || p.row[6] !== 0) continue;
    const R = au.r * px, beat = 0.75 + 0.25 * Math.sin(now / 160), fy = sy + px * 0.4;
    const wash = ctx.createRadialGradient(sx, fy, R * 0.2, sx, fy, R); wash.addColorStop(0, au.c + "00"); wash.addColorStop(0.8, au.c + "30"); wash.addColorStop(1, au.c + "70");
    ctx.save(); ctx.translate(sx, fy); ctx.scale(1, au.r > 2 ? 1 : 0.5); ctx.translate(-sx, -fy);
    ctx.beginPath(); ctx.arc(sx, fy, R, 0, 7); ctx.fillStyle = wash; ctx.fill(); ctx.lineWidth = scale * 2; ctx.strokeStyle = au.c; ctx.globalAlpha = beat; ctx.stroke(); ctx.globalAlpha = 1;
    if (au.r > 2) for (let i = 0; i < 12; i++) { const an = now / 700 + (i * Math.PI) / 6; ctx.fillStyle = "#ffffff"; ctx.fillRect(sx + Math.cos(an) * R - scale, fy + Math.sin(an) * R - scale, scale * 2, scale * 2); }
    ctx.restore();
    if (au.fire) {
      // Ablaze: fire climbing off the body.
      for (let i = 0; i < 2; i++) emit(EMBER, (p.mine ? S.x : p.x) + (Math.random() - 0.5) * 0.7, (p.mine ? S.y : p.y) - Math.random() * 0.8, 1, Math.random() < 0.5 ? "#ffc04a" : "#ff5a2e", { up: 3, speed: 0.5, life: 0.5, z: 0.3 });
      const g = ctx.createRadialGradient(sx, sy - px * 0.3, 0, sx, sy - px * 0.3, px * 1.5); g.addColorStop(0, "rgba(255, 150, 50, 0.5)"); g.addColorStop(1, "rgba(255, 150, 50, 0)"); ctx.fillStyle = g; ctx.fillRect(sx - px * 1.5, sy - px * 1.8, px * 3, px * 3);
    }
  }
  // What circles this player: orbs, hammers of light, icicles.
  for (const [key, o] of orbiters) {
    if (o.until <= now) { orbiters.delete(key); continue; }
    if (o.id !== p.id || p.row[6] === 1) continue;
    for (let i = 0; i < o.n; i++) {
      const an = now / (o.key === "ice" ? 420 : 230) + (i * 2 * Math.PI) / o.n, ox = sx + Math.cos(an) * o.r * px, oy = sy - px * 0.2 + Math.sin(an) * o.r * px * 0.6;
      const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, px * 0.55); g.addColorStop(0, o.c + "aa"); g.addColorStop(1, o.c + "00");
      ctx.fillStyle = g; ctx.fillRect(ox - px * 0.55, oy - px * 0.55, px * 1.1, px * 1.1);
      ctx.save(); ctx.translate(ox, oy);
      if (o.key === "halo") {
        // A hammer of light: a head and a haft, turning as it goes.
        ctx.rotate(an + 1.2); ctx.fillStyle = "#fff6d6"; ctx.fillRect(-scale, -px * 0.3, scale * 2, px * 0.6); ctx.fillStyle = o.c; ctx.fillRect(-px * 0.2, -px * 0.36, px * 0.4, px * 0.2); ctx.strokeStyle = "#3b2a4a"; ctx.lineWidth = scale * 0.75; ctx.strokeRect(-px * 0.2, -px * 0.36, px * 0.4, px * 0.2);
      } else if (o.key === "ice") {
        // An icicle, point outward.
        ctx.rotate(an); ctx.beginPath(); ctx.moveTo(px * 0.3, 0); ctx.lineTo(-px * 0.14, -px * 0.1); ctx.lineTo(-px * 0.14, px * 0.1); ctx.closePath(); ctx.fillStyle = "#eaf8ff"; ctx.fill(); ctx.lineWidth = scale * 0.75; ctx.strokeStyle = "#3a78b8"; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(0, 0, px * 0.16, 0, 7); ctx.fillStyle = o.c; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = "#3b2a4a"; ctx.stroke(); ctx.fillStyle = "#fff"; ctx.fillRect(-px * 0.07, -px * 0.08, scale * 1.5, scale * 1.5);
      }
      ctx.restore();
    }
  }
  if ((S.orbits.get(p.id) ?? 0) > now) for (let i = 0; i < 3; i++) { const an = now / 160 + i * 2.094; sprite(ctx, `coin_anim_f${Math.floor(now / 100 + i) % 4}`, sx + Math.cos(an) * px * 1.5, sy + Math.sin(an) * px * 0.8, scale * 1.2); }
  const feet = sy + 0.4 * px;
  const colour = COLOURS[seatIndex(p.id)];
  const cls = classOf(p.id), art = CLASS_ART[cls];
  const flags = p.row[7], downed = p.row[6] === 1, away = !(flags & 8);
  const rolling = p.mine ? now < S.rollUntil : !!(flags & 1);
  const moving = p.mine ? S.moving : !!(flags & 16);

  // A ring in the seat's colour, so you can find yourself and your friends in a crowd.
  ctx.beginPath(); ctx.ellipse(sx, feet, px * 0.48, px * 0.2, 0, 0, 7);
  ctx.lineWidth = scale * 1.5; ctx.strokeStyle = colour; ctx.stroke();
  shadow(sx, feet, px * 0.36);
  if (flags & (2 | 64)) {
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, px * 1.6);
    glow.addColorStop(0, flags & 2 ? "rgba(255, 220, 110, 0.55)" : "rgba(190, 240, 255, 0.45)"); glow.addColorStop(1, "rgba(255, 220, 110, 0)");
    ctx.fillStyle = glow; ctx.fillRect(sx - px * 2, sy - px * 2, px * 4, px * 4);
  }
  const on = aidOn.get(p.id);
  if (on && !downed) {
    if (now < on[0]) {
      // Blessed: two gold arcs turning round the body, like the rim of a shield.
      ctx.lineWidth = scale * 2; ctx.strokeStyle = "rgba(255, 220, 110, 0.9)";
      for (const off of [0, Math.PI]) { ctx.beginPath(); ctx.ellipse(sx, feet - px * 0.45, px * 0.62, px * 0.75, 0, now / 300 + off, now / 300 + off + 1.5); ctx.stroke(); }
    }
    if (now < on[1]) {
      // Hasted: green streaks rushing up from the feet.
      ctx.beginPath(); ctx.ellipse(sx, feet, px * 0.6, px * 0.24, 0, 0, 7); ctx.lineWidth = scale * 2; ctx.strokeStyle = "rgba(127, 224, 160, 0.85)"; ctx.stroke();
      for (let i = 0; i < 5; i++) { const u = (now / 300 + i / 5) % 1; ctx.fillStyle = `rgba(170, 255, 195, ${1 - u})`; ctx.fillRect(sx + (i - 2) * px * 0.27 - scale, feet - px * 1.3 * u - px * 0.45, scale * 2.5, px * 0.45); }
    }
    if (now < on[2]) {
      // Attuned: blue motes circling the head.
      for (let i = 0; i < 5; i++) { const an = now / 220 + (i * 6.283) / 5, behind = Math.sin(an) < 0; ctx.fillStyle = behind ? "rgba(127, 184, 255, 0.5)" : "#bfe0ff"; ctx.fillRect(sx + Math.cos(an) * px * 0.6 - scale, feet - px * 1.25 + Math.sin(an) * px * 0.2 - scale, scale * 2, scale * 2); }
    }
  }
  if (flags & 2) {
    // Justice Avatar: wings of gold that beat slowly, a turning seal on the floor, a halo, and golden lights circling.
    drawWings(sx, feet - px * 0.95, px * (1.45 + 0.08 * Math.sin(now / 240)), 0.88 + 0.12 * Math.sin(now / 240), 0.6, "255, 214, 90");
    ctx.beginPath(); ctx.ellipse(sx, feet, px * 1.35, px * 0.6, 0, 0, 7); ctx.lineWidth = scale * 1.5; ctx.setLineDash([scale * 5, scale * 4]); ctx.lineDashOffset = -now / 50; ctx.strokeStyle = "rgba(255, 232, 150, 0.8)"; ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.ellipse(sx, feet - px * 1.45, px * 0.3, px * 0.1, 0, 0, 7); ctx.lineWidth = scale * 2; ctx.strokeStyle = "#fff6d6"; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(sx, feet, px * (0.9 + 0.08 * Math.sin(now / 80)), px * 0.4, 0, 0, 7);
    ctx.lineWidth = scale * 2; ctx.strokeStyle = "#ffd65a"; ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const an = now / 260 + (i * Math.PI) / 4, lift = px * (0.3 + 1.1 * ((now / 900 + i / 8) % 1));
      ctx.fillStyle = i % 2 ? "#fff6d6" : "#f2b33d";
      ctx.fillRect(sx + Math.cos(an) * px * 0.8 - scale, feet - lift + Math.sin(an) * px * 0.25, scale * 2, scale * 2);
    }
  }
  ctx.globalAlpha = away ? 0.4 : 1;
  const flip = Math.cos(p.aim) < 0;
  if (downed) {
    spriteTurned(ctx, `${art.sprite}_idle_anim_f0`, sx, feet - px * 0.2, scale, Math.PI / 2, 12);
  } else if (rolling) {
    const spin = ((now % 300) / 300) * Math.PI * 2 * (flip ? -1 : 1);
    spriteTurned(ctx, `${art.sprite}_run_anim_f1`, sx, feet - px * 0.55, scale, spin, 12);
  } else {
    sprite(ctx, frame(art.sprite, moving ? "run" : "idle", now), sx, feet, scale, flip);
    // The weapon points where you aim; swords and staves sweep across when you swing.
    const since = now - (p.mine ? S.swingAt : S.swings.get(p.id) ?? 0);
    const sweep = since < 160 ? (since / 160 - 0.5) * 1.8 : 0;
    const hx = sx + Math.cos(p.aim) * px * 0.35, hy = feet - px * 0.5 + Math.sin(p.aim) * px * 0.35;
    const [wLook, oLook, aLook] = (S.looks.get(p.id) ?? "").split("~");
    const weapon = wLook && wLook.split("|")[0] ? wLook : art.weapon;
    // Armour that is Magic or better dyes the outfit a little; an offhand shows on the other arm.
    const dye = weaponStyle(aLook ?? "");
    if (aLook && dye.rarity >= 1) spriteTint(ctx, frame(art.sprite, moving ? "run" : "idle", now), sx, feet, scale, flip, 1, `hsl(${(40 + dye.hue) % 360} 70% 55%)`, 0.16 + 0.04 * dye.rarity);
    if (oLook) drawOffhand(cls, weaponStyle(oLook), sx + (flip ? 1 : -1) * px * 0.36, feet - px * 0.42, now);
    if (cls === "ranger") weaponTurned(ctx, weapon, hx, hy, scale * art.weaponScale, p.aim, 13, now, false);
    else weaponTurned(ctx, weapon, hx, hy, scale * art.weaponScale, p.aim + Math.PI / 2 + sweep, cls === "monk" ? 12 : 4, now, cls === "wizard");
  }
  ctx.globalAlpha = 1;
  if (flags & 128) { ctx.beginPath(); ctx.ellipse(sx, feet, px * 0.55, px * 0.22, 0, 0, 7); ctx.strokeStyle = "#7cc4ff"; ctx.lineWidth = scale * 2; ctx.setLineDash([scale * 3, scale * 2]); ctx.lineDashOffset = now / 60; ctx.stroke(); ctx.setLineDash([]); }
  // Stunned: stars turn over the head. Rooted: a chain round the feet. Silenced: a crossed-out mark. Bleeding: red drops.
  if (flags & 256) for (let i = 0; i < 3; i++) { const an = now / 150 + (i * 2 * Math.PI) / 3; ctx.fillStyle = "#ffe066"; ctx.fillRect(sx + Math.cos(an) * px * 0.45 - scale, feet - px * 1.55 + Math.sin(an) * px * 0.14, scale * 2.5, scale * 2.5); }
  if (flags & 512) { ctx.beginPath(); ctx.ellipse(sx, feet, px * 0.5, px * 0.2, 0, 0, 7); ctx.strokeStyle = "#8a7a5c"; ctx.lineWidth = scale * 3; ctx.setLineDash([scale * 2, scale * 2]); ctx.stroke(); ctx.setLineDash([]); ctx.strokeStyle = "#3b2a4a"; ctx.lineWidth = scale; ctx.stroke(); }
  if (flags & 1024) { const mx = sx + px * 0.5, my = feet - px * 1.5; ctx.fillStyle = "#3b2a4a"; ctx.beginPath(); ctx.arc(mx, my, scale * 4.5, 0, 7); ctx.fill(); ctx.strokeStyle = "#d9c2ff"; ctx.lineWidth = scale * 1.5; ctx.beginPath(); ctx.moveTo(mx - scale * 2.2, my - scale * 2.2); ctx.lineTo(mx + scale * 2.2, my + scale * 2.2); ctx.moveTo(mx + scale * 2.2, my - scale * 2.2); ctx.lineTo(mx - scale * 2.2, my + scale * 2.2); ctx.stroke(); }
  if (flags & 2048) { ctx.fillStyle = "#ff3b52"; for (let i = 0; i < 3; i++) ctx.fillRect(sx + (i - 1) * px * 0.25, feet - px * (1.0 - ((now / 500 + i / 3) % 1) * 0.9), scale * 2, scale * 3); }
  if (flags & 32) { ctx.fillStyle = "#8fe07a"; for (let i = 0; i < 3; i++) ctx.fillRect(sx + Math.sin(now / 200 + i * 2) * px * 0.3, feet - px * (0.6 + ((now / 600 + i / 3) % 1)), scale * 2, scale * 2); }

  if (downed) {
    // Revive progress, and the seconds left to reach them.
    ctx.beginPath(); ctx.arc(sx, sy, px * 0.9, -Math.PI / 2, -Math.PI / 2 + p.row[8] * 2 * Math.PI);
    ctx.strokeStyle = "#5dbb63"; ctx.lineWidth = scale * 2; ctx.stroke();
    label(String(p.row[9]), sx, feet - px * 1.5, "#ff6b5a", 1.3);
  }
  if (flags & 4096 && !downed) {
    // The crown won in a Test of Skill: gold, three points, a red stone, bobbing a little over the head.
    const cw = px * 0.72, cy = feet - px * (p.mine ? 1.8 : 2.6) + Math.sin(now / 420) * scale, cx = sx - cw / 2, u = Math.max(1, Math.round(cw / 10));
    ctx.fillStyle = "#3b2a4a"; ctx.fillRect(Math.round(cx - u), Math.round(cy - u * 4), Math.round(cw + 2 * u), u * 7);
    ctx.fillStyle = "#f2b33d"; ctx.fillRect(Math.round(cx), Math.round(cy), Math.round(cw), u * 2);
    for (let i = 0; i < 3; i++) ctx.fillRect(Math.round(cx + (i * (cw - u * 2)) / 2), Math.round(cy - u * 3), u * 2, u * 3);
    ctx.fillStyle = "#ffe58a"; ctx.fillRect(Math.round(cx), Math.round(cy), Math.round(cw), u);
    ctx.fillStyle = "#e8334f"; ctx.fillRect(Math.round(sx - u), Math.round(cy - u), u * 2, u * 2);
  }
  if (flags & 8192) label("Out", sx, feet - px * 1.5, "#d8d2e0", 0.8);
  if (!p.mine) {
    label(S.seats[seatIndex(p.id)]?.name ?? "", sx, feet - px * 2.05, colour, 0.8);
    bar(sx, feet - px * 1.85, px * 0.9, p.row[4] / p.row[5], "#5dbb63");
  }
}

/** Held spells and charged shots: the Wizard's fire and lightning, the Ranger's drawn bow. */
function drawHeld(p: Drawn, now: number) {
  const px = tilePx();
  const [sx, sy] = toScreen(p.x, p.y - 0.1);
  // 1 is Flame Thrower, 2 is Zip Zap, 3 is both at once (Twin Focus).
  const chan = p.mine ? (S.chan === "flame" || S.chan === "zap" ? (wearing("twinfocus") ? 3 : S.chan === "flame" ? 1 : 2) : 0) : p.row[10];
  if (chan & 1) {
    for (let i = 0; i < 26; i++) {
      const jet = S.jets.has(p.id);
      const u = ((now / 420 + i / 26) % 1), an = p.aim + (((i * 7919) % 100) / 100 - 0.5) * 2 * FLAME.half * (jet ? POWER.dragonBreath.half : 1) * u;
      const d = u * FLAME.range * (S.areas.get(p.id) ?? 1) * (jet ? POWER.dragonBreath.range : 1) * px, size = scale * (2 + 5 * u);
      ctx.fillStyle = `rgba(255, ${Math.round(220 - 130 * u)}, 60, ${0.85 * (1 - u * 0.7)})`;
      ctx.fillRect(sx + Math.cos(an) * d - size / 2, sy + Math.sin(an) * d - size / 2, size, size);
    }
    // The fire lights the floor along its length and throws embers.
    const reach = FLAME.range * (S.areas.get(p.id) ?? 1) * (S.jets.has(p.id) ? POWER.dragonBreath.range : 1), ca = Math.cos(p.aim), sa = Math.sin(p.aim);
    for (let i = 1; i <= 3; i++) glow(p.x + ca * reach * (i / 3.4), p.y - 0.1 + sa * reach * (i / 3.4), 0.7 + 0.5 * i, "#ff8a2e", 0.3);
    if (Math.random() < 0.5) { const u = 0.3 + Math.random() * 0.7; emit(EMBER, p.x + ca * reach * u, p.y + sa * reach * u, 1, "#ffc04a", { dir: p.aim, spread: 0.8, speed: 2, z: 0.4 }); }
  }
  if (chan & 2) {
    // For yourself the beam follows your aim at once; its length is the server's.
    const len = (p.row[11] || 12) * px;
    // Lightning: sharp corners that jump to a new path many times a second, with short forks off the main bolt.
    ctx.lineJoin = "miter"; ctx.lineCap = "butt";
    const tickNo = Math.floor(now / 55);
    /** The same "random" number for the same corner during one flicker of the bolt. */
    const jit = (i: number, salt: number) => { const v = Math.sin(i * 127.1 + tickNo * 311.7 + salt * 74.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
    const steps = Math.max(3, Math.floor(len / (px * 0.45)));
    const pts: [number, number][] = [[sx, sy]];
    for (let i = 1; i <= steps; i++) {
      const d = (len * i) / steps + (i === steps ? 0 : jit(i, 2) * px * 0.15);
      // Corners swing from side to side, so the bolt zigzags instead of wobbling.
      const off = i === steps ? 0 : (i % 2 ? 1 : -1) * (0.18 + 0.32 * Math.abs(jit(i, 1))) * px;
      pts.push([sx + Math.cos(p.aim) * d - Math.sin(p.aim) * off, sy + Math.sin(p.aim) * d + Math.cos(p.aim) * off]);
    }
    const forks: [number, number][][] = [];
    for (let i = 2; i < steps; i += 3) {
      if (jit(i, 5) < 0) continue;
      const a = p.aim + (jit(i, 6) > 0 ? 1 : -1) * (0.5 + 0.5 * Math.abs(jit(i, 7))), l = px * (0.5 + 0.6 * Math.abs(jit(i, 8)));
      const [fx, fy] = pts[i], mx = fx + Math.cos(a) * l * 0.5 + jit(i, 9) * px * 0.15, my = fy + Math.sin(a) * l * 0.5 + jit(i, 10) * px * 0.15;
      forks.push([[fx, fy], [mx, my], [fx + Math.cos(a) * l, fy + Math.sin(a) * l]]);
    }
    for (const [width, colour] of [[scale * 5, "rgba(150, 110, 255, 0.35)"], [scale * 2.4, "rgba(200, 170, 255, 0.9)"], [scale * 1, "#ffffff"]] as const) {
      ctx.lineWidth = width; ctx.strokeStyle = colour;
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
      ctx.lineWidth = width * 0.6;
      for (const f of forks) { ctx.beginPath(); f.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); }
    }
    // Where it lands, a small burst.
    const [ex, ey] = pts[steps];
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(ex, ey, scale * (2 + Math.abs(jit(1, 3)) * 2), 0, 7); ctx.fill();
    // The bolt glows along its length, brightest where it lands, and spits sparks there.
    const tiles = len / px, ca = Math.cos(p.aim), sa = Math.sin(p.aim), flick = 0.2 + 0.08 * Math.abs(jit(2, 4));
    for (let d = 1; d < tiles; d += 1.7) glow(p.x + ca * d, p.y - 0.1 + sa * d, 0.75, "#a98cff", flick);
    glow(p.x + ca * tiles, p.y - 0.1 + sa * tiles, 1.1, "#d9c8ff", 0.4);
    if (Math.random() < 0.4) emit(SPARK, p.x + ca * tiles, p.y - 0.1 + sa * tiles, 1, "#e6dcff", { speed: 5, z: 0.3 });
  }
  if (p.mine && S.charge) {
    const ch = Math.min(1, (now - S.charge.t0) / (focusSecs() * 1000));
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(p.aim) * FOCUS.range * px, sy + Math.sin(p.aim) * FOCUS.range * px);
    ctx.lineWidth = scale * (1 + 3 * ch); ctx.strokeStyle = `rgba(255, 246, 214, ${0.15 + 0.35 * ch})`; ctx.stroke();
    // Light gathers on the bow as it is drawn: motes winding in, faster and brighter the fuller the draw.
    for (let i = 0; i < 8; i++) {
      const u = (now / (520 - 260 * ch) + i / 8) % 1, an = i * 0.785 + u * 3, rr = px * 1.5 * (1 - u), s = scale * (1.5 + 1.5 * ch);
      ctx.fillStyle = `rgba(255, 240, 190, ${(0.3 + 0.7 * ch) * u})`; ctx.fillRect(sx + Math.cos(an) * rr - s / 2, sy + Math.sin(an) * rr * 0.7 - s / 2, s, s);
    }
    if (ch >= 1) { const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, px * 1.1); g.addColorStop(0, `rgba(255, 246, 214, ${0.45 + 0.2 * Math.sin(now / 60)})`); g.addColorStop(1, "rgba(255, 246, 214, 0)"); ctx.fillStyle = g; ctx.fillRect(sx - px * 1.1, sy - px * 1.1, px * 2.2, px * 2.2); }
    ctx.beginPath(); ctx.arc(sx, sy, px * 0.8, -Math.PI / 2, -Math.PI / 2 + ch * 2 * Math.PI);
    ctx.lineWidth = scale * 2; ctx.strokeStyle = ch >= 1 ? "#fff6d6" : "#f2b33d"; ctx.stroke();
  }
}

/** Arrows and icicles in flight. */
function flyShots(f: Floor, sNow: number): ShotAt[] {
  const out: ShotAt[] = [];
  S.shots = S.shots.filter((s) => {
    const t = (sNow - s.ms0) / 1000;
    const speed = Math.hypot(s.vx, s.vy);
    const x = s.x + s.vx * t, y = s.y + s.vy * t;
    // Gone at the end of its reach or at a wall; our own, also if the server never claimed it.
    if (speed * t > s.range || blocked(f, S.locked, x, y) || (s.mine && !s.id && t > 1.5)) return false;
    if (t >= 0) out.push({ s, x, y });
    return true;
  });
  return out;
}

/** One arrow, icicle, wave or thrown shield, with its shadow on the floor under it. */
function drawShot(at: ShotAt, sNow: number) {
  const px = tilePx(), s = at.s;
  {
    const [sx, sy] = toScreen(at.x, at.y);
    const an = Math.atan2(s.vy, s.vx);
    // It flies at about waist height: its shadow lies on the floor below it.
    if (s.kd !== "focus") shadow(sx, sy + px * 0.5, px * (s.kd === "wave" || s.kd === "shield" ? 0.42 : 0.2));
    if (s.kd === "icicle" && !((s.sz ?? 1) > 1.2 && Math.hypot(s.vx, s.vy) < 10)) glow(at.x, at.y, 0.55 * (s.sz ?? 1), s.tint || "#a9e4ff", 0.35);
    else if (s.kd === "wave" || s.kd === "focus") glow(at.x, at.y, 1.1, s.tint || "#fff0aa", 0.45);
    // A shot from a Legendary weapon trails the weapon's colour and glows.
    if (s.tint && s.kd !== "shield") {
      glow(at.x, at.y, 0.9, s.tint, 0.7);
      ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - Math.cos(an) * px * 1.6, sy - Math.sin(an) * px * 1.6);
      ctx.lineWidth = scale * 2.5; ctx.strokeStyle = s.tint; ctx.lineCap = "round"; ctx.stroke(); ctx.lineCap = "butt"; ctx.globalAlpha = 1;
    }
    if (s.kd === "wave") {
      // A wave of light: a bright crescent, open side behind.
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(an);
      ctx.beginPath(); ctx.arc(-px * 0.5, 0, px * 1.0, -1.0, 1.0); ctx.lineWidth = scale * 3; ctx.strokeStyle = "rgba(255, 240, 170, 0.95)"; ctx.lineCap = "round"; ctx.stroke();
      ctx.beginPath(); ctx.arc(-px * 0.8, 0, px * 1.0, -0.8, 0.8); ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "rgba(255, 255, 255, 0.6)"; ctx.stroke(); ctx.lineCap = "butt";
      ctx.restore();
    } else if (s.kd === "shield") {
      // The thrown shield, spinning.
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(sNow / 60);
      ctx.beginPath(); ctx.arc(0, 0, px * 0.45, 0, 7); ctx.fillStyle = "#6fb6ff"; ctx.fill(); ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#f4e9d0"; ctx.stroke();
      ctx.fillStyle = "#f2b33d"; ctx.fillRect(-scale, -px * 0.3, scale * 2, px * 0.6); ctx.fillRect(-px * 0.3, -scale, px * 0.6, scale * 2);
      ctx.restore();
    } else if (s.kd === "icicle" && (s.sz ?? 1) > 1.2 && Math.hypot(s.vx, s.vy) < 10) {
      // An Orb Staff's orb: a ball of frost rolling along, with a bright heart.
      const r = px * 0.3 * s.sz!;
      glow(at.x, at.y, 0.8 * s.sz!, s.tint || "#7fc8ff", 0.28);
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fillStyle = s.tint || "#a9e4ff"; ctx.fill(); ctx.lineWidth = scale; ctx.strokeStyle = "#ffffff"; ctx.stroke();
      ctx.beginPath(); ctx.arc(sx + Math.cos(sNow / 90) * r * 0.35, sy + Math.sin(sNow / 90) * r * 0.35, r * 0.4, 0, 7); ctx.fillStyle = "#ffffff"; ctx.fill();
      if (Math.random() < 0.3) emit(SHARD, at.x, at.y, 1, "#dff5ff", { speed: 1.5, z: 0.4, life: 0.4 });
    } else if (s.kd === "icicle") {
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(an); ctx.scale(s.sz ?? 1, s.sz ?? 1);
      ctx.fillStyle = s.tint || "#a9e4ff"; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = scale * 0.6;
      ctx.beginPath(); ctx.moveTo(px * 0.45, 0); ctx.lineTo(0, px * 0.16); ctx.lineTo(-px * 0.3, 0); ctx.lineTo(0, -px * 0.16); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    } else if (s.kd === "focus") {
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - Math.cos(an) * px * 3, sy - Math.sin(an) * px * 3);
      ctx.lineWidth = scale * 3; ctx.strokeStyle = s.tint || "rgba(255, 246, 214, 0.9)"; ctx.lineCap = "round"; ctx.stroke(); ctx.lineCap = "butt";
      if (s.tint) { ctx.lineWidth = scale; ctx.strokeStyle = "#ffffff"; ctx.stroke(); }
    } else {
      if (s.kd === "venom") { ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - Math.cos(an) * px * 0.9, sy - Math.sin(an) * px * 0.9); ctx.lineWidth = scale * 2; ctx.strokeStyle = "rgba(143, 224, 122, 0.8)"; ctx.stroke(); }
      spriteTurned(ctx, "weapon_arrow", sx, sy, scale * 0.8, an + Math.PI / 2, 10);
    }
  }
}

function label(text: string, x: number, y: number, colour: string, size = 1) {
  ctx.font = `700 ${Math.round(7 * scale * size)}px "Baloo 2", sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = scale * 1.6; ctx.strokeStyle = "#2b1d3a"; ctx.lineJoin = "round";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = colour; ctx.fillText(text, x, y);
}

function drawFx(now: number) {
  const px = tilePx();
  S.fx = S.fx.filter((e) => now - e.t0 < e.life);
  for (const e of S.fx) {
    const k = (now - e.t0) / e.life;
    // Not yet: some effects are set down a moment ahead of time (a second slash, a lunge after its pause).
    if (k < 0) continue;
    const [x, y] = toScreen(e.x, e.y);
    if (e.kind === "vfx") {
      // A strip of frames from the effects pack, drawn as light added to what is under it; faded out over its last fifth.
      const m = VFX[e.text!], im = vfxSheet(e.text!);
      if (!m || !im) continue;
      const fr = Math.min(m[2] - 1, Math.floor(((k * (e.n ?? 1)) % 1) * m[2])), w = e.r! * px, h = (w * m[1]) / m[0];
      ctx.save(); ctx.translate(x, y); if (e.a) ctx.rotate(e.a);
      ctx.globalAlpha = (e.half ? 0.7 : 1) * (k > 0.8 ? (1 - k) / 0.2 : 1); ctx.globalCompositeOperation = "lighter"; ctx.imageSmoothingEnabled = false;
      ctx.drawImage(im, fr * m[0], 0, m[0], m[1], -w / 2, -h / 2, w, h);
      ctx.restore();
      continue;
    }
    if (e.kind === "slash") {
      ctx.beginPath(); ctx.arc(x, y, e.r! * px * (0.75 + 0.25 * k), e.a! - e.half!, e.a! + e.half!);
      ctx.lineCap = "round";
      // A Legendary weapon's slash is in the weapon's colour, wider, with a white edge inside it.
      if (e.colour) { ctx.globalAlpha = 0.9 * (1 - k); ctx.lineWidth = px * 0.5 * (1 - k); ctx.strokeStyle = e.colour; ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = px * 0.14 * (1 - k); ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * (1 - k)})`; ctx.stroke(); }
      else { ctx.lineWidth = px * 0.35 * (1 - k); ctx.strokeStyle = `rgba(255, 246, 214, ${0.9 * (1 - k)})`; ctx.stroke(); }
      ctx.lineCap = "butt";
    } else if (e.kind === "num") {
      label(e.text!, x, y - k * px * 0.9, e.colour!, (e.big ? 1.5 : 1.05) * (k < 0.15 ? 0.6 + k * 4 : 1));
    } else if (e.kind === "puff") {
      for (let i = 0; i < 6; i++) { const an = (i / 6) * 2 * Math.PI; ctx.fillStyle = `rgba(255, 246, 214, ${1 - k})`; const s = scale * 3 * (1 - k); ctx.fillRect(x + Math.cos(an) * px * 0.7 * k - s / 2, y + Math.sin(an) * px * 0.5 * k - s / 2, s, s); }
    } else if (e.kind === "ring") {
      if (k < 0) continue;
      ctx.beginPath(); ctx.arc(x, y, e.r! * px * (0.6 + 0.4 * k), 0, 7); ctx.lineWidth = scale * 3 * (1 - k); ctx.strokeStyle = e.colour!; ctx.globalAlpha = 1 - k; ctx.stroke(); ctx.globalAlpha = 1;
    } else if (e.kind === "bash") {
      if (k < 0) continue;
      // A shield driven forward: its face rushes out along the aim, stops hard, and the shock of it spreads ahead in blunt bars.
      const a = e.a!, out = Math.min(1, k * 2.6), d = e.r! * px * (0.2 + 0.6 * out), fade = 1 - k;
      const cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d, s = px * (0.75 + 0.35 * out);
      // Lines of speed behind it.
      ctx.lineCap = "round"; ctx.lineWidth = scale * 2; ctx.strokeStyle = `rgba(190, 224, 255, ${0.7 * fade})`;
      for (const side of [-0.45, 0, 0.45]) {
        const ox = -Math.sin(a) * side * s, oy = Math.cos(a) * side * s;
        ctx.beginPath(); ctx.moveTo(cx + ox - Math.cos(a) * s * 0.7, cy + oy - Math.sin(a) * s * 0.7); ctx.lineTo(cx + ox - Math.cos(a) * s * (1.3 + 0.5 * out), cy + oy - Math.sin(a) * s * (1.3 + 0.5 * out)); ctx.stroke();
      }
      // The shield itself, upright so it reads as a shield: a heater's shape, a pale rim, a gold boss and bar.
      ctx.save(); ctx.translate(cx, cy - px * 0.35); ctx.globalAlpha = Math.min(1, fade * 1.6);
      ctx.beginPath(); ctx.moveTo(-s * 0.5, -s * 0.55); ctx.lineTo(s * 0.5, -s * 0.55); ctx.lineTo(s * 0.5, s * 0.05); ctx.quadraticCurveTo(s * 0.45, s * 0.5, 0, s * 0.7); ctx.quadraticCurveTo(-s * 0.45, s * 0.5, -s * 0.5, s * 0.05); ctx.closePath();
      ctx.fillStyle = `rgba(${e.colour}, 0.8)`; ctx.fill(); ctx.lineWidth = scale * 2; ctx.strokeStyle = "#f2faff"; ctx.stroke();
      ctx.fillStyle = "#f2b33d"; ctx.fillRect(-scale, -s * 0.4, scale * 2, s * 0.85); ctx.fillRect(-s * 0.32, -s * 0.12, s * 0.64, scale * 2);
      ctx.restore();
      // The shock ahead: three short thick bars, one behind the other, pushed out as it lands.
      if (k > 0.25) {
        const j = (k - 0.25) / 0.75;
        ctx.lineCap = "butt";
        for (let i = 0; i < 3; i++) {
          const rr = s * (0.8 + i * 0.45 + j * 1.1), half = 0.55 - i * 0.12;
          ctx.beginPath(); ctx.arc(cx - Math.cos(a) * s * 0.3, cy - Math.sin(a) * s * 0.3, rr, a - half, a + half);
          ctx.lineWidth = scale * (5 - i * 1.3) * (1 - j); ctx.strokeStyle = `rgba(255, 255, 255, ${(0.9 - i * 0.2) * (1 - j)})`; ctx.stroke();
        }
      }
      ctx.lineCap = "butt";
    } else if (e.kind === "cone") {
      if (k < 0) continue;
      // The whole reach, filled, with a bright front edge sweeping out.
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, e.r! * px, e.a! - e.half!, e.a! + e.half!); ctx.closePath();
      ctx.fillStyle = `rgba(${e.colour}, ${0.55 * (1 - k)})`; ctx.fill();
      ctx.lineWidth = scale * 1.5; ctx.strokeStyle = `rgba(235, 247, 255, ${1 - k})`; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, e.r! * px * Math.min(1, 0.3 + k * 1.6), e.a! - e.half!, e.a! + e.half!);
      ctx.lineWidth = px * 0.4 * (1 - k); ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * (1 - k)})`; ctx.stroke();
    } else if (e.kind === "pillar") {
      glow(e.x, e.y - 1, e.r! * 2.6, `rgb(${e.colour})`, 0.6 * (1 - k));
      // A column of light rising from the floor.
      const w = e.r! * px * (1 - 0.5 * k), h = px * 9;
      const g = ctx.createLinearGradient(0, y, 0, y - h);
      g.addColorStop(0, `rgba(${e.colour}, ${0.85 * (1 - k)})`); g.addColorStop(1, `rgba(${e.colour}, 0)`);
      ctx.fillStyle = g; ctx.fillRect(x - w / 2, y - h, w, h);
      ctx.fillStyle = `rgba(255, 255, 255, ${0.7 * (1 - k)})`; ctx.fillRect(x - w / 6, y - h * 0.8, w / 3, h * 0.8);
      ctx.beginPath(); ctx.ellipse(x, y, w * 0.8, w * 0.3, 0, 0, 7); ctx.fillStyle = `rgba(${e.colour}, ${0.6 * (1 - k)})`; ctx.fill();
    } else if (e.kind === "storm") {
      if (k < 0) continue;
      // The storm's ground: a dark, turning circle with a pale broken rim and specks of light skipping across it.
      const R = e.r! * px, a = Math.min(1, k * 8) * Math.min(1, (1 - k) * 6);
      const dark = ctx.createRadialGradient(x, y, R * 0.1, x, y, R); dark.addColorStop(0, `rgba(30, 20, 70, ${0.5 * a})`); dark.addColorStop(1, `rgba(60, 40, 130, ${0.2 * a})`);
      ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fillStyle = dark; ctx.fill();
      ctx.lineWidth = scale * 2; ctx.setLineDash([scale * 6, scale * 5]); ctx.lineDashOffset = now / 30; ctx.strokeStyle = `rgba(200, 185, 255, ${0.85 * a})`; ctx.stroke(); ctx.setLineDash([]);
      for (let i = 0; i < 10; i++) { const an = i * 2.399 + Math.floor(now / 90 + i) * 1.3, d = R * Math.sqrt(((i * 37 + Math.floor(now / 90)) % 10) / 10); ctx.fillStyle = `rgba(240, 235, 255, ${a})`; ctx.fillRect(x + Math.cos(an) * d, y + Math.sin(an) * d, scale * 1.5, scale * 1.5); }
    } else if (e.kind === "skybolt") {
      if (k < 0) continue;
      // Lightning from the top of the screen: a jagged line, thick and violet under a thin white one, the same shape for its whole short life.
      const top = -10, steps = 9, seed = e.n ?? 0;
      ctx.beginPath(); ctx.moveTo(x + Math.sin(seed) * px * 2.5, top);
      for (let i = 1; i <= steps; i++) { const u = i / steps, jag = i === steps ? 0 : Math.sin(seed * (i + 1) * 12.9898) * px * 0.9 * (1 - u * 0.5); ctx.lineTo(x + Math.sin(seed) * px * 2.5 * (1 - u) + jag, top + (y - top) * u); }
      ctx.lineJoin = "round"; ctx.lineWidth = scale * 5; ctx.strokeStyle = `rgba(160, 130, 255, ${0.6 * (1 - k)})`; ctx.stroke();
      ctx.lineWidth = scale * 1.8; ctx.strokeStyle = `rgba(255, 255, 255, ${1 - k})`; ctx.stroke(); ctx.lineJoin = "miter";
    } else if (e.kind === "firering") {
      if (k < 0) continue;
      // A ring of fire running outward: a bright band with tongues of flame on it.
      const R = e.r! * px * k, a = 1 - k * k;
      ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.lineWidth = scale * 7; ctx.strokeStyle = `rgba(255, 110, 40, ${0.5 * a})`; ctx.stroke();
      ctx.lineWidth = scale * 2.5; ctx.strokeStyle = `rgba(255, 220, 130, ${a})`; ctx.stroke();
      for (let i = 0; i < 18; i++) { const an = i * 0.349 + k * 2, h = px * (0.25 + 0.2 * Math.sin(now / 60 + i * 2)); ctx.fillStyle = `rgba(255, ${150 + (i % 3) * 30}, 50, ${a})`; ctx.fillRect(x + Math.cos(an) * R - scale, y + Math.sin(an) * R - h, scale * 2.5, h); }
    } else if (e.kind === "sing") {
      if (k < 0) continue;
      // A singularity: a black heart with a violet rim, arms of light winding into it, and specks falling in from all round.
      const R = e.r! * px, grow = Math.min(1, k * 6) * (1 - Math.max(0, (k - 0.8) / 0.2)), core = R * 0.22 * grow;
      const haze = ctx.createRadialGradient(x, y, core, x, y, R * grow + 1);
      haze.addColorStop(0, "rgba(20, 6, 40, 0.75)"); haze.addColorStop(0.5, "rgba(90, 40, 190, 0.28)"); haze.addColorStop(1, "rgba(90, 40, 190, 0)");
      ctx.fillStyle = haze; ctx.beginPath(); ctx.arc(x, y, R * grow + 1, 0, 7); ctx.fill();
      ctx.lineCap = "round";
      for (let arm = 0; arm < 4; arm++) {
        ctx.beginPath();
        for (let s2 = 0; s2 <= 14; s2++) { const u = s2 / 14, an = arm * 1.571 + now / 140 + u * 3.2, rr = core + (R * grow - core) * u; if (s2) ctx.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.85); else ctx.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.85); }
        ctx.lineWidth = scale * 1.6; ctx.strokeStyle = `rgba(190, 160, 255, ${0.75 * grow})`; ctx.stroke();
      }
      ctx.lineCap = "butt";
      for (let i = 0; i < 16; i++) { const u = 1 - ((now / 420 + i / 16) % 1), an = i * 2.399 + u * 2.5, rr = core + (R * grow - core) * u; ctx.fillStyle = `rgba(230, 220, 255, ${1 - u})`; ctx.fillRect(x + Math.cos(an) * rr - scale, y + Math.sin(an) * rr * 0.85 - scale, scale * 2, scale * 2); }
      ctx.beginPath(); ctx.arc(x, y, core, 0, 7); ctx.fillStyle = "#07020f"; ctx.fill(); ctx.lineWidth = scale * 2; ctx.strokeStyle = `rgba(184, 156, 255, ${grow})`; ctx.stroke();
    } else if (e.kind === "wings") {
      if (k < 0) continue;
      // Wings of light that open fast and fade slowly.
      drawWings(x, y - px * 0.9, px * (e.r ?? 2), Math.min(1, k * 3.5), 1 - k * k, e.colour!);
    } else if (e.kind === "halo") {
      if (k < 0) continue;
      // A ring of light that comes down from above and settles over the head.
      const hy = y - px * (2.7 - 1.25 * Math.min(1, k * 2.2)), a = 1 - Math.max(0, (k - 0.7) / 0.3);
      ctx.beginPath(); ctx.ellipse(x, hy, px * 0.48, px * 0.17, 0, 0, 7);
      ctx.lineWidth = scale * 4; ctx.strokeStyle = `rgba(${e.colour}, ${0.35 * a})`; ctx.stroke();
      ctx.lineWidth = scale * 2; ctx.strokeStyle = `rgba(255, 255, 255, ${a})`; ctx.stroke();
    } else if (e.kind === "cracks") {
      if (k < 0) continue;
      // The floor splits outward from the middle: dark breaks with fire in them, which cool and close.
      const grow = Math.min(1, k * 6), fade = 1 - Math.max(0, (k - 0.45) / 0.55);
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      for (let i = 0; i < 13; i++) {
        // Thin, jagged, of uneven length, and every other one throws off a short branch.
        const an = i * 0.4833 + Math.sin(i * 7.3) * 0.2, reach = e.r! * px * grow * (0.45 + 0.55 * Math.abs(Math.sin(i * 3.1 + 1)));
        const at = (seg: number, turn = 0): [number, number] => { const d = (reach * seg) / 6, bend = Math.sin(i * 13 + seg * 5) * 0.22 + turn; return [x + Math.cos(an + bend) * d, y + Math.sin(an + bend) * d * 0.8]; };
        ctx.beginPath(); ctx.moveTo(x, y);
        for (let seg = 1; seg <= 6; seg++) ctx.lineTo(...at(seg));
        if (i % 2) { ctx.moveTo(...at(3)); ctx.lineTo(...at(4.4, 0.5)); }
        ctx.lineWidth = scale * 2.4; ctx.strokeStyle = `rgba(40, 14, 8, ${0.8 * fade})`; ctx.stroke();
        ctx.lineWidth = scale * 0.9; ctx.strokeStyle = `rgba(${e.colour}, ${fade})`; ctx.stroke();
      }
      ctx.lineCap = "butt"; ctx.lineJoin = "miter";
    } else if (e.kind === "spiral") {
      if (k < 0) continue;
      // Motes that wind in round a body and climb as they go. With `text`, each is a small plus sign.
      const n = e.n ?? 10;
      for (let i = 0; i < n; i++) {
        const u = Math.min(1, k * 1.15 + i * 0.02), an = i * (6.283 / n) + k * 7, rr = e.r! * px * (1 - 0.75 * u), s = scale * 2.4 * (1 - k * 0.4);
        const mx = x + Math.cos(an) * rr, my = y - px * (0.15 + 1.35 * u) + Math.sin(an) * rr * 0.4;
        ctx.fillStyle = `rgba(${e.colour}, ${1 - k * k})`;
        if (e.text) { ctx.fillRect(mx - s * 1.5, my - s / 2, s * 3, s); ctx.fillRect(mx - s / 2, my - s * 1.5, s, s * 3); } else ctx.fillRect(mx - s / 2, my - s / 2, s, s);
      }
    } else if (e.kind === "toss") {
      if (k < 0) continue;
      // Something thrown from one player to another: it turns over in the air along a high arc.
      const [x0, y0] = toScreen(e.pts![0][0], e.pts![0][1]);
      const bx = x0 + (x - x0) * k, by = y0 + (y - y0) * k - Math.sin(k * Math.PI) * px * 1.5 - px * 0.6;
      spriteTurned(ctx, e.text!, bx, by + px * 0.3, scale, k * 10, 8);
    } else if (e.kind === "streak") {
      // The path of a Focus Shot, burned into the air for a moment.
      const len = e.r! * px, c = Math.cos(e.a!), s2 = Math.sin(e.a!);
      for (const [width, alpha] of [[px * 0.9 * e.n!, 0.25], [px * 0.4 * e.n!, 0.6], [scale * 1.5, 1]]) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + c * len, y + s2 * len);
        ctx.lineWidth = width * (1 - k * 0.6); ctx.strokeStyle = `rgba(${e.colour}, ${alpha * (1 - k)})`; ctx.lineCap = "round"; ctx.stroke(); ctx.lineCap = "butt";
      }
    } else if (e.kind === "sparks") {
      if (k < 0) continue;
      for (let i = 0; i < e.n!; i++) {
        const an = i * 2.399 + e.t0 % 7, far = e.r! * px * (0.35 + 0.65 * ((i * 37) % 10) / 10) * (1 - (1 - k) * (1 - k));
        const size = scale * (2 + (i % 3)) * (1 - k);
        ctx.fillStyle = `rgba(${e.colour}, ${1 - k * k})`;
        ctx.fillRect(x + Math.cos(an) * far - size / 2, y + Math.sin(an) * far * 0.8 - size / 2 - Math.sin(k * Math.PI) * px * 0.6, size, size);
      }
    } else if (e.kind === "arc" && e.pts) {
      // Lightning jumping from the first point to each of the others, jagged and quick to fade.
      ctx.lineWidth = scale * 1.5; ctx.strokeStyle = `rgba(190, 225, 255, ${1 - k})`;
      for (const [tx, ty] of e.pts.slice(1)) {
        const [ex, ey] = toScreen(tx, ty);
        ctx.beginPath(); ctx.moveTo(x, y);
        for (let i = 1; i < 4; i++) ctx.lineTo(x + ((ex - x) * i) / 4 + Math.sin(i * 7 + e.t0) * px * 0.25, y + ((ey - y) * i) / 4 + Math.cos(i * 5 + e.t0) * px * 0.25);
        ctx.lineTo(ex, ey); ctx.stroke();
      }
    } else if (e.kind === "glow") {
      if (k >= 0) glow(e.x, e.y, e.r! * (0.75 + 0.25 * k), e.colour!, (e.n ?? 0.8) * (1 - k));
    } else if (e.kind === "bolt") {
      glow(e.x, e.y - 1.5, 2.2, "#ffe58a", 0.7 * (1 - k));
      ctx.fillStyle = `rgba(255, 236, 150, ${1 - k})`; ctx.fillRect(x - scale * 2, y - px * 6, scale * 4, px * 6);
      ctx.beginPath(); ctx.arc(x, y, px * (0.4 + k), 0, 7); ctx.fillStyle = `rgba(255, 255, 255, ${0.8 * (1 - k)})`; ctx.fill();
    }
  }
}

/** The map: rooms you have seen, a question mark for the next ones, a dot for each player. */
// Fog on an open floor: ground nobody has been near is dark. The fog is a small picture, one dot for every two tiles,
// with holes rubbed in it around each living player; drawn stretched over the floor, its edges come out soft.
const FOG_CELL = 2, FOG_SEE = 13;
/** On a dark floor: how far you can see, and how far the fog is rubbed away. */
const DARK_FLOOR = { fog: 9, sight: 7.5 };
let fog: HTMLCanvasElement | null = null;
function newFog(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = MAP_W / FOG_CELL; c.height = MAP_H / FOG_CELL;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1a1024"; g.fillRect(0, 0, c.width, c.height);
  return c;
}
function drawFog(players: Drawn[]) {
  if (!fog) return;
  const g = fog.getContext("2d")!;
  g.globalCompositeOperation = "destination-out";
  for (const p of players) {
    if (p.row[6] === 2) continue;
    const x = p.x / FOG_CELL, y = p.y / FOG_CELL, r = (S.dark ? DARK_FLOOR.fog : FOG_SEE) / FOG_CELL;
    const hole = g.createRadialGradient(x, y, r * 0.6, x, y, r);
    hole.addColorStop(0, "rgba(0, 0, 0, 1)"); hole.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = hole; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.globalCompositeOperation = "source-over";
  const [x0, y0] = toScreen(0, 0), [x1, y1] = toScreen(MAP_W, MAP_H);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(fog, x0, y0, x1 - x0, y1 - y0);
  ctx.imageSmoothingEnabled = false;
}

// The map of an open floor: drawn in as the party walks it. The floor is cut into squares of eight tiles; a square is
// on the map once any player has been within reach of it.
const CHART_CELL = 8, CHART_SEE = 17;
/** How many tiles the corner map shows across and down. */
const MINI_W = 84, MINI_H = 60;
interface Chart { all: HTMLCanvasElement; seen: HTMLCanvasElement; got: Uint8Array; cols: number; rows: number }
let chart: Chart | null = null;
function newChart(f: Floor): Chart {
  const all = document.createElement("canvas"), seen = document.createElement("canvas");
  all.width = seen.width = MAP_W; all.height = seen.height = MAP_H;
  const g = all.getContext("2d")!, img = g.createImageData(MAP_W, MAP_H);
  for (let i = 0; i < MAP_W * MAP_H; i++) if (!f.solid[i]) { img.data[i * 4] = 140; img.data[i * 4 + 1] = 123; img.data[i * 4 + 2] = 98; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  const cols = Math.ceil(MAP_W / CHART_CELL), rows = Math.ceil(MAP_H / CHART_CELL);
  return { all, seen, got: new Uint8Array(cols * rows), cols, rows };
}
/** Add to the map every square near a living player. */
function chartAround(players: Drawn[]) {
  if (!chart) return;
  const g = chart.seen.getContext("2d")!, reach = Math.ceil(CHART_SEE / CHART_CELL);
  for (const p of players) {
    if (p.row[6] === 2) continue;
    const cx = Math.floor(p.x / CHART_CELL), cy = Math.floor(p.y / CHART_CELL);
    for (let y = Math.max(0, cy - reach); y <= Math.min(chart.rows - 1, cy + reach); y++) for (let x = Math.max(0, cx - reach); x <= Math.min(chart.cols - 1, cx + reach); x++) {
      if (chart.got[x + y * chart.cols] || Math.hypot((x + 0.5) * CHART_CELL - p.x, (y + 0.5) * CHART_CELL - p.y) > CHART_SEE) continue;
      chart.got[x + y * chart.cols] = 1;
      g.drawImage(chart.all, x * CHART_CELL, y * CHART_CELL, CHART_CELL, CHART_CELL, x * CHART_CELL, y * CHART_CELL, CHART_CELL, CHART_CELL);
    }
  }
}
function drawOpenMinimap(f: Floor, players: Drawn[]) {
  if (!chart) return;
  chartAround(players);
  const dpr = window.devicePixelRatio || 1, big = S.bigMap, pad = 8 * dpr;
  // The corner map shows the ground around you; M opens the whole floor.
  const sw = big ? MAP_W : MINI_W, sh = big ? MAP_H : MINI_H;
  const sx = big ? 0 : Math.max(0, Math.min(MAP_W - sw, Math.round(S.x - sw / 2))), sy = big ? 0 : Math.max(0, Math.min(MAP_H - sh, Math.round(S.y - sh / 2)));
  const boxW = (big ? Math.min(1000, innerWidth - 160, (innerHeight - 120) * MAP_W / MAP_H) : 240) * dpr, u = boxW / sw, w = sw * u, h = sh * u;
  const left = big ? (canvas.width - w) / 2 : canvas.width - w - pad - 8 * dpr, top = big ? (canvas.height - h) / 2 : pad + 8 * dpr;
  const ox = left - sx * u, oy = top - sy * u;
  const inView = (x: number, y: number) => x >= sx && y >= sy && x <= sx + sw && y <= sy + sh;
  ctx.fillStyle = "rgba(43, 29, 58, 0.9)"; ctx.strokeStyle = "#f4e9d0"; ctx.lineWidth = 2 * dpr;
  ctx.beginPath(); ctx.roundRect(left - pad, top - pad, w + 2 * pad, h + 2 * pad, 10 * dpr); ctx.fill(); ctx.stroke();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(chart.seen, sx, sy, sw, sh, left, top, w, h);
  const known = (x: number, y: number) => chart!.got[Math.floor(x / CHART_CELL) + Math.floor(y / CHART_CELL) * chart!.cols] === 1;
  const mark = (x: number, y: number, text: string, colour: string) => {
    if (!inView(x, y)) return;
    const r = Math.max(5 * dpr, Math.min(9 * dpr, 2.2 * u));
    ctx.beginPath(); ctx.arc(ox + x * u, oy + y * u, r, 0, 7); ctx.fillStyle = colour; ctx.fill(); ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = "#2b1d3a"; ctx.stroke();
    ctx.font = `700 ${Math.round(r * 1.5)}px "Baloo 2", sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#2b1d3a"; ctx.fillText(text, ox + x * u, oy + y * u + r * 0.1);
  };
  // The way out, once someone has seen it; chests waiting to be opened.
  // The way out once found; the floor's goal from the start, so the party knows where to head; shops and the like once seen.
  if (S.liftFound) mark(f.open!.gate.x, f.open!.gate.y, "▲", liftOpen() ? "#7fd6ff" : "#f2b33d");
  f.open!.goals.forEach((g, i) => { if (S.goal.st[i] !== 2) mark(g.x, g.y, "!", S.goal.st[i] === 1 ? "#ff5a4a" : "#ff9d3c"); });
  if (f.open!.vault && !S.vaultDone && known(f.open!.vault.x, f.open!.vault.y)) mark(f.open!.vault.x, f.open!.vault.y, "☠", "#d94b3d");
  if (f.open!.event && S.event.st !== 2 && known(f.open!.event.x, f.open!.event.y)) mark(f.open!.event.x, f.open!.event.y, "★", "#f2b33d");
  if (f.quest && S.quest && !S.quest.done && !S.quest.failed && known(f.quest.x, f.quest.y)) mark(f.quest.x, f.quest.y, "?", "#4faa55");
  f.open!.wells.forEach((w, i) => { if (known(w.x, w.y) && !S.wells.includes(`${S.floorNo}:${i}`)) mark(w.x, w.y, "●", w.kind === "hp" ? "#e2455a" : "#3f8cff"); });
  for (const j of f.open!.jumps) if (j && known(j.x, j.y)) mark(j.x, j.y, "⇄", "#3fe0c5");
  if (f.shop && known(f.shop.x, f.shop.y)) mark(f.shop.x, f.shop.y, "$", "#4faa55");
  if (f.open!.merchant && known(f.open!.merchant.x, f.open!.merchant.y)) mark(f.open!.merchant.x, f.open!.merchant.y, "$", "#c58bff");
  if (summonerHere && f.open!.conjurer && known(f.open!.conjurer.x, f.open!.conjurer.y)) mark(f.open!.conjurer.x, f.open!.conjurer.y, "✪", "#c85aff");
  if (f.open!.giant && known(f.open!.giant.x, f.open!.giant.y)) mark(f.open!.giant.x, f.open!.giant.y, "♥", "#ff5a72");
  if (f.open!.mystic && known(f.open!.mystic.x, f.open!.mystic.y)) mark(f.open!.mystic.x, f.open!.mystic.y, "✦", "#7fe3ff");
  if (f.shrine && known(f.shrine.x, f.shrine.y)) mark(f.shrine.x, f.shrine.y, "+", "#c58bff");
  if (f.slots && known(f.slots.x, f.slots.y)) mark(f.slots.x, f.slots.y, "7", "#e24a8d");
  if (f.open!.collector && known(f.open!.collector.x, f.open!.collector.y + 3)) mark(f.open!.collector.x, f.open!.collector.y, "✉", "#7fe3ff");
  if (f.open!.royal && known(f.open!.royal.x, f.open!.royal.y)) mark(f.open!.royal.x, f.open!.royal.y, "7", "#b98cff");
  if (!taskNow.done && f.open!.tasker && known(f.open!.tasker.x, f.open!.tasker.y)) mark(f.open!.tasker.x, f.open!.tasker.y, "⚔", "#ffb04a");
  for (const [id, c] of S.chests) if (!S.opened.has(id)) mark(c.x, c.y, "◆", CHEST_COLOUR[c.kd] ?? "#3a6fd8");
  // The Haunt, wherever it is.
  for (const r of S.snaps.at(-1)?.e.values() ?? []) if ((r[8] ?? 0) & 32) mark(r[2], r[3], "☠", "#c58bff");
  // The guardian: a gold crown where it is, or where it waits if nobody has woken it yet.
  if (warden) { const awake = [...(S.snaps.at(-1)?.e.values() ?? [])].find((r) => (r[8] ?? 0) & 16); mark(awake ? awake[2] : warden.x, awake ? awake[3] : warden.y, "♛", "#f2f6ff"); }
  for (const p of players) {
    if (p.row[6] === 2 || !inView(p.x, p.y)) continue;
    ctx.beginPath(); ctx.arc(ox + p.x * u, oy + p.y * u, Math.max(4 * dpr, Math.min(6 * dpr, 1.8 * u)), 0, 7);
    ctx.fillStyle = COLOURS[seatIndex(p.id)]; ctx.fill(); ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = "#fff6d6"; ctx.stroke();
  }
}

function drawMinimap(f: Floor, players: Drawn[]) {
  if (f.open) return drawOpenMinimap(f, players);
  const dpr = window.devicePixelRatio || 1;
  const big = S.bigMap;
  // Fit the part of the grid this floor uses into the panel.
  let x0 = MAP_W, y0 = MAP_H, x1 = 0, y1 = 0;
  for (const r of f.rooms) { x0 = Math.min(x0, r.x - 2); y0 = Math.min(y0, r.y - 2); x1 = Math.max(x1, r.x + r.w + 2); y1 = Math.max(y1, r.y + r.h + 2); }
  const boxW = (big ? Math.min(900, innerWidth - 160) : 230) * dpr, boxH = (big ? Math.min(620, innerHeight - 200) : 170) * dpr;
  const u = Math.min(boxW / (x1 - x0), boxH / (y1 - y0)); // screen pixels per tile
  const w = (x1 - x0) * u, h = (y1 - y0) * u, pad = 10 * dpr;
  const ox = (big ? (canvas.width - w) / 2 : canvas.width - w - pad - 8 * dpr) - x0 * u, oy = (big ? (canvas.height - h) / 2 : pad + 8 * dpr) - y0 * u;
  ctx.fillStyle = "rgba(244, 233, 208, 0.94)"; ctx.strokeStyle = "#3b2a4a"; ctx.lineWidth = 3 * dpr;
  ctx.beginPath(); ctx.roundRect(ox + x0 * u - pad, oy + y0 * u - pad, w + 2 * pad, h + 2 * pad, 10 * dpr); ctx.fill(); ctx.stroke();
  const known = new Set<number>();
  for (const r of f.rooms) if (S.seen.has(r.id)) for (const l of r.links) known.add(l);
  for (const c of f.corridors) {
    if (!S.seen.has(f.rooms.length + c.id)) continue;
    ctx.fillStyle = "#b9a888"; ctx.fillRect(ox + c.x * u, oy + c.y * u, c.w * u, c.h * u);
  }
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = `700 ${Math.round(8 * u)}px "Baloo 2", sans-serif`;
  const MARK: Record<string, [string, string]> = { elevator: ["▲", "#f2b33d"], reward: ["▲", "#f2b33d"], chest: ["◆", "#3a6fd8"], peddler: ["$", "#4faa55"], boss: ["!", "#7a2f6a"], shrine: ["+", "#8e4fd0"], slots: ["7", "#d94b3d"], quest: ["!", "#4faa55"], hidden: ["◆", "#2fa6a0"] };
  for (const r of f.rooms) {
    const seen = S.seen.has(r.id);
    if (!seen && !known.has(r.id)) continue;
    // A hidden room is not on the map until its wall is broken.
    if (r.kind === "hidden" && S.rooms[r.id] === 3) continue;
    const mark = MARK[r.kind];
    // A boss room and a peddler are worth knowing about before you walk in.
    const show = seen || r.kind === "boss" || r.kind === "peddler" || r.kind === "shrine" || r.kind === "slots" || r.kind === "quest";
    const sealed = !!f.fork?.includes(r.id) && S.rooms[r.id] === 3;
    ctx.fillStyle = S.rooms[r.id] === 1 ? "#d94b3d" : show && mark ? mark[1] : seen ? "#8c7b62" : "rgba(59, 42, 74, 0.15)";
    ctx.fillRect(ox + r.x * u, oy + r.y * u, r.w * u, r.h * u);
    ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = "#3b2a4a"; ctx.strokeRect(ox + r.x * u, oy + r.y * u, r.w * u, r.h * u);
    const pays = S.rewards[r.id];
    if (sealed) {
      ctx.fillStyle = "rgba(43, 29, 58, 0.55)"; ctx.fillRect(ox + r.x * u, oy + r.y * u, r.w * u, r.h * u);
      ctx.fillStyle = "#f4e9d0"; ctx.fillText("×", ox + (r.x + r.w / 2) * u, oy + (r.y + r.h / 2) * u + u * 0.6);
    } else if (((pays && pays !== "boss") || S.mods[r.id]) && S.rooms[r.id] === 0) rewardIcon(pays, ox + (r.x + r.w / 2) * u, oy + (r.y + r.h / 2) * u, Math.max(7 * dpr, Math.min(r.w, r.h) * u * 0.42), !!S.mods[r.id]);
    else {
      ctx.fillStyle = show ? "#fff6d6" : "#3b2a4a";
      ctx.fillText(show ? mark?.[0] ?? "" : "?", ox + (r.x + r.w / 2) * u, oy + (r.y + r.h / 2) * u + u * 0.6);
    }
  }
  for (const p of players) {
    if (p.row[6] === 2) continue;
    ctx.beginPath(); ctx.arc(ox + p.x * u, oy + p.y * u, Math.max(4 * dpr, 1.6 * u), 0, 7);
    ctx.fillStyle = COLOURS[seatIndex(p.id)]; ctx.fill(); ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = "#fff6d6"; ctx.stroke();
  }
}

// ---------- the bars and buttons around the picture ----------

/** The ability slot the mouse is over, or -1. The bar lets clicks through to the game, so this is worked out from the mouse's place. */
let hoverSlot = -1;
let manaWas = -1;
/**
 * Two pale pieces on the mana bar. One shows what the ability under the mouse would take (red if you cannot pay).
 * The other shows what a cast has just taken, and fades.
 */
function manaGhost(mana: number, max: number) {
  const ghost = $("#managhost"), spent = $("#manaspent");
  const k = hoverSlot >= 0 ? kit()[hoverSlot] : undefined;
  const n = !k ? 0 : howOf(k, S.forks) === "hold" ? drainOf(k, S.ranks, S.forks) : manaCost(k, S.cls, S.ranks, S.forks, charmLess(k));
  ghost.hidden = n <= 0;
  if (n > 0) {
    const can = mana >= n;
    ghost.classList.toggle("short", !can);
    ghost.style.left = `${(Math.max(0, mana - n) / max) * 100}%`;
    ghost.style.width = `${(Math.min(n, mana) / max) * 100}%`;
  }
  if (manaWas >= 0 && manaWas - mana >= 3) {
    spent.style.left = `${(mana / max) * 100}%`; spent.style.width = `${((manaWas - mana) / max) * 100}%`;
    spent.classList.remove("go"); void spent.offsetWidth; spent.classList.add("go");
  }
  manaWas = mana;
}
/** The mana bar jumps and goes red: you tried something you cannot pay for. */
function noMana() {
  toast("Not enough mana");
  const bar = $("#managhost").parentElement!;
  bar.classList.remove("nomana"); void bar.offsetWidth; bar.classList.add("nomana");
}

/** Build the row of ability slots for your class. */
function buildBar() {
  const slots = kit().map((k, i) => {
    const def = ABILITY[k];
    // What it costs is written on the button: mana for a press, mana a second for a hold. Ranks and forks change it.
    const held = howOf(k, S.forks) === "hold", fk = S.forks[k] ? FORKS[k]?.[S.forks[k]!] : undefined;
    const n = held ? Math.round(drainOf(k, S.ranks, S.forks) * 10) / 10 : manaCost(k, S.cls, S.ranks, S.forks, charmLess(k));
    const cost = held ? (n ? `${n} mana a second` : "") : n ? `${n} mana` : "";
    return `<div class="slot${i === 4 ? " ult" : ""}${fk ? " forked" : ""}" id="s-${i}" title="${fk ? fk.name : def.name}${cost ? ": " + cost : ""}. ${fk ? fk.text : def.text}"><svg viewBox="0 0 24 24"><path d="${ICON[k]}"/></svg><kbd>${KEYS[i]}</kbd><i></i><em></em>${n ? `<b class="cost">${n}${held ? "/s" : ""}</b>` : ""}</div>`;
  });
  $("#bar").innerHTML = slots.join("") +
    `<div class="slot gap" id="s-roll" title="Dodge roll: nothing can hit you during it"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1112 6.9 M16 14v5h5"/></svg><kbd>Space</kbd><i></i></div>
     <div class="slot" id="s-pot" title="Health potion"><span class="flask red"></span><kbd>1</kbd><em></em></div>
     <div class="slot" id="s-mpot" title="Mana potion"><span class="flask blue"></span><kbd>2</kbd><em></em></div>
     <div class="slot gap short" id="s-tp" title="Teleport to the way out, once someone has found it. Not while enemies are after you."><svg viewBox="0 0 24 24"><path d="M5 21V10a7 7 0 0114 0v11 M9 21V11a3 3 0 016 0v10 M3 21h18"/></svg><kbd>T</kbd></div>`;
  $("#s-tp").style.pointerEvents = "auto"; $("#s-tp").style.cursor = "pointer";
  $("#s-tp").onclick = () => { if (S.floor?.open) send({ t: "recall" }); };
  $("#me .hero").style.cssText = `--x:${CLASS_ART[S.cls].x};--y:${CLASS_ART[S.cls].y};--z:3`;
}

let alliesHtml = "";

function updateHud(now: number, me: PRow | undefined, players: Drawn[], snap: Snap) {
  if (!me || !S.you) return;
  const c = CLASSES[S.cls], you = S.you;
  $("#hp").style.width = `${(me[4] / me[5]) * 100}%`;
  $("#hptext").textContent = `${me[4]} / ${me[5]}${you.sh ? ` +${you.sh} shield` : ""}`;
  $("#mana").style.width = `${(you.mana / (you.mm || c.mana)) * 100}%`;
  manaGhost(you.mana, you.mm || c.mana);
  $("#manatext").textContent = `${you.mana} / ${you.mm || c.mana}`;
  const badge = $("#reward");
  const levels = S.pending.filter((x) => x.what === "level").length, loot = S.pending.length - levels;
  // Rewards waiting to be chosen come first; otherwise, skill points waiting to be spent.
  badge.hidden = S.picking || S.bag || (!S.pending.length && S.pts < 1);
  badge.textContent = S.pending.length ? (S.pending.length > 1 ? `${S.pending.length} rewards unclaimed: click to choose` : "A reward unclaimed: click to choose") : S.pts > 1 ? `${S.pts} skill points: click, or press I` : "A skill point: click, or press I";
  $("#gold").textContent = String(you.gold);
  $("#feather").hidden = !you.feather;
  $("#timer").textContent = fmtTime(Math.max(0, serverNow() - S.ms0));
  const spent = Math.max(0, (serverNow() - S.fl0) / 1000);
  $("#floorname").textContent = `Floor ${S.floorNo} of ${S.lastFloor}${you.curse ? " (cursed)" : ""}${S.devUsed ? " (dev)" : ""}`;
  $("#par").textContent = S.par && S.fl0 ? `${clock(spent)} of ${clock(S.par)} par` : "";
  $("#par").classList.toggle("late", spent > S.par);
  if (S.talking && !nearQuest()) openQuest(false);
  // What is on you now, and for how much longer.
  const ailLeft = S.you?.ails ?? [];
  const ailChips = [["Stunned", "#ffe066"], ["Rooted", "#c9b38a"], ["Silenced", "#d9c2ff"], ["Bleeding", "#ff6b7d"], ["Slowed", "#7cc4ff"]].map(([word, colour], i) => (ailLeft[i] > 0 ? `<li style="--c:${colour}"><b>${word}</b> ${ailLeft[i].toFixed(1)}s</li>` : "")).join("");
  const aidLeft: number[] = (S.you as any)?.aid ?? [];
  const aidChips = [["Blessed", AID_COLOUR.guard], ["Hasted", AID_COLOUR.tonic], ["Attuned", AID_COLOUR.attune]].map(([word, colour], i) => (aidLeft[i] > 0 ? `<li style="--c:${colour}"><b>${word}</b> ${aidLeft[i].toFixed(1)}s</li>` : "")).join("");
  const knackLeft = (S.you as any)?.knack ?? 0;
  const knackChip = knackLeft > 0 ? `<li style="--c:#7fe0a0"><b>${KNACK_NAME[S.cls]}</b> ${knackLeft.toFixed(1)}s</li>` : "";
  if (ailChips + knackChip + aidChips !== S.ailHtml) { S.ailHtml = ailChips + knackChip + aidChips; $("#ails").innerHTML = ailChips + knackChip + aidChips; }
  $("#bar").classList.toggle("silenced", !!((myRow()?.[7] ?? 0) & 1024));
  $("#bar").classList.toggle("stunned", !!((myRow()?.[7] ?? 0) & 256));
  // The roar of the Flame Thrower and the buzz of Zip Zap, for as long as you hold them.
  holdSound(S.chan === "flame" || S.chan === "zap" ? S.chan : null);
  // What the party is in the middle of.
  const R = S.questRun, log: string[] = [];
  if (S.escort && S.floor) {
    // Fight rooms still to search with the one you are escorting (a room a fork sealed does not count).
    const left = S.floor.rooms.filter((r) => r.kind === "combat" && S.rooms[r.id] !== 2 && S.rooms[r.id] !== 3).length;
    log.push(`<li${S.escort.hp < 0.4 ? ' class="bad"' : ""}>Escort, ${Math.ceil(S.escort.hp * 100)}% health: ${left ? `search ${left} more room${left > 1 ? "s" : ""}` : "now take them to the lift"}</li>`);
  }
  if (S.quest?.kind === "potions" && S.quest.given > 0 && !S.quest.done) log.push(`<li>Potions for the healer: ${S.quest.given} of ${S.quest.need}</li>`);
  if (R.hunter === 1) log.push(`<li>Tusks for the hunter: ${R.tusks} of ${QUEST.hunter.tusks}</li>`);
  if (R.faith) log.push(R.faith.broken ? '<li class="bad">Test of faith: broken</li>' : `<li>Test of faith: no health potions until floor ${R.faith.until}</li>`);
  if (S.quest?.kind === "fetch" && S.quest.accepted && !S.quest.done) log.push(`<li>${S.quest.given ? "Take the strongbox back to the merchant" : "Find the pack that has the strongbox"}</li>`);
  if (R.trial) log.push(R.trial.kind === "alchemy" ? `<li>Barrels for the alchemist: ${R.trial.n} of ${QUEST.alchemy.barrels}</li>` : R.trial.broken ? '<li class="bad">The oath is broken</li>' : R.trial.kind === "oath" ? `<li>Oath: nobody goes down before floor ${R.trial.until}</li>` : `<li>Wager: beat par on floor ${R.trial.until - 1}</li>`);
  if (R.adv && !R.advDone) log.push("<li>The adventurer you helped is somewhere above</li>");
  const html = log.join("");
  if (html !== S.logHtml) { S.logHtml = html; $("#questlog").innerHTML = html; }
  // What a room with a modifier is asking of you, in one line.
  const fight = S.fight;
  const left = fight ? Math.max(0, Math.ceil(fight.secs - (serverNow() - fight.ms0) / 1000)) : 0;
  const rifts = [...snap.e.values()].filter((e) => e[1] === RIFT_TYPE).length;
  const runner = [...snap.e.values()].some((e) => e[7] & 512);
  const goal = !fight ? ""
    : fight.m === "challenge" ? "Challenge: beat three waves and their elites"
    : fight.m === "rush" ? (left > 0 ? `Clear the room: ${left}s` : "Too slow for the chest")
    : fight.m === "ward" ? (fight.ward > 0 ? `Guard the crystal: ${left}s` : "The crystal broke")
    : fight.m === "hold" ? `Stand in the circle: ${Math.round(fight.hold * 100)}%`
    : fight.m === "portals" ? (rifts ? `Break the rifts: ${rifts} left` : "")
    : (fight.m === "bounty" || fight.m === "thief") && runner ? "Catch the imp with the coin!"
    : fight.m === "ring" ? "Stay inside the ring" : "";
  // The party's level, and my blessings with the fights each has left.
  $("#xpfill").style.width = `${S.xp.max ? 100 : Math.min(100, (S.xp.xp / S.xp.need) * 100)}%`;
  const lv = S.xp.max ? `Party level ${S.xp.lv} (top)` : `Party level ${S.xp.lv}`;
  if ($("#xptext").textContent !== lv) $("#xptext").textContent = lv;
  const chips = S.bless.map((b) => `<li title="${BLESSINGS[b.id].text}"><b>${BLESSINGS[b.id].name}</b> ${b.left}</li>`).join("");
  if (chips !== blessHtml) $("#bless").innerHTML = blessHtml = chips;
  // Secret keys, chaos orbs and herald keys: a small picture of each kind you carry, with how many.
  const carry = ([[you.keys, "key", "Secret key"], [you.orbs, "orb", "Chaos orb"], [you.hkeys, "herald", "Herald key"]] as const).filter(([n]) => n).map(([n, id, name]) => `<span title="${name}">${pixHtml(id, 22)}${n}</span>`).join("");
  if (carry !== carryHtml) $("#carry").innerHTML = carryHtml = carry;
  const goalEl = $("#goal");
  // Outside a fight with its own task, an open floor shows what the lift is waiting for.
  const aim = goal;
  const obj = objectivesHtml();
  if (obj !== objHtml) { objHtml = obj; $("#objectives").innerHTML = obj; $("#objectives").hidden = !obj; }
  if ($("#plevel").textContent !== String(S.xp.lv)) $("#plevel").textContent = String(S.xp.lv);
  if (goalEl.textContent !== aim) goalEl.textContent = aim;
  goalEl.hidden = !aim;
  kit().forEach((k, i) => {
    const el = $("#s-" + i), def = ABILITY[k];
    const left = i === 0 ? 0 : cdLeft(k);
    const active = S.chan === k || S.charge?.k === k;
    el.style.setProperty("--cd", String(Math.min(1, left / def.cd)));
    // The moment an ability comes back, its button pops.
    const was = el.dataset.busy === "1", busy = left > 0.05;
    if (was && !busy) { el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }
    if (was !== busy) el.dataset.busy = busy ? "1" : "0";
    el.classList.toggle("short", you.mana < (howOf(k, S.forks) === "hold" ? (k === "bash" ? manaCost(k, S.cls, S.ranks, S.forks, charmLess(k)) : 4) : manaCost(k, S.cls, S.ranks, S.forks, charmLess(k))));
    el.classList.toggle("active", active);
    el.querySelector("i")!.textContent = left > 0.05 ? (left >= 10 ? String(Math.ceil(left)) : left.toFixed(1)) : "";
    if (i === 0) el.querySelector("em")!.textContent = you.sharp ? `+${you.sharp}` : (you.chi ?? -1) >= 0 ? `Chi ${you.chi}` : "";
    // An ability with a second charge shows how many are ready.
    else { const n = you.ch?.[i] ?? -1; const text = n >= 0 ? `×${n}` : ""; const em = el.querySelector("em")!; if (em.textContent !== text) em.textContent = text; }
  });
  const roll = rollLeft(), rollEl = $("#s-roll");
  rollEl.style.setProperty("--cd", String(Math.min(1, roll / ROLL.cd)));
  rollEl.querySelector("i")!.textContent = roll > 0.05 ? roll.toFixed(1) : "";
  $("#s-tp").classList.toggle("short", !S.liftFound);
  $("#s-tp").hidden = !S.floor?.open;
  $("#s-pot").classList.toggle("short", you.pot === 0);
  $("#s-pot em").textContent = `${you.pot}/${POTION.max}`;
  $("#s-mpot").classList.toggle("short", you.mpot === 0);
  $("#s-mpot em").textContent = `${you.mpot}/${POTION.max}`;
  $("#flash").style.opacity = String(Math.max(0, 0.5 - (now - S.hurtAt) / 500));

  const bossRow = S.boss ? snap.e.get(S.boss.id) : undefined;
  $("#bossbar").hidden = !bossRow;
  if (bossRow) { $("#bossname").textContent = S.boss!.name; $("#bosshp").style.width = `${bossRow[4] * 100}%`; }

  const allies = players.filter((p) => p.id !== S.me).map((p) => {
    const i = seatIndex(p.id), st = p.row[6];
    return `<li style="--c:${COLOURS[i]}"><b>${esc(S.seats[i]?.name ?? "")}</b><span class="mini"><span style="width:${(p.row[4] / p.row[5]) * 100}%"></span></span><small>${st === 1 ? "Down!" : st === 2 ? "Waiting for the next floor" : p.row[7] & 8 ? "" : "Away"}</small></li>`;
  }).join("");
  if (allies !== alliesHtml) $("#allies").innerHTML = alliesHtml = allies;

  const state = me[6];
  const f = S.floor!;
  const near = (o: { x: number; y: number } | null, d = 1.8) => !!o && Math.hypot(S.x - o.x, S.y - o.y) < d;
  let text = "";
  if (state === 3) text = "Find the door";
  else if (performance.now() < grabbedUntil) text = `It will take you in ${Math.ceil((grabbedUntil - performance.now()) / 1000)}. Fight it!`;
  else if (state === 1) text = `You are down. A friend can revive you by standing next to you. ${me[9]}`;
  else if (state === 2) text = S.seats.length > 1 ? `You have fallen. The lift brings you back for ${S.reviveCost} gold from the party, or a Monk can raise you.` : "You have fallen.";
  else if (S.shop || S.picking) text = "";
  else if (nearDrop() && !fighting()) text = `Press F to take ${nearDrop()!.item.name}`;
  else if (S.talking) text = "";
  else if (nearQuest() && !fighting()) text = `Press F to talk to the ${questWho(S.quest!).name}`;
  else if (nearShop()) text = "Press F to trade";
  else if (near(S.secret) && !you.sec && S.rooms[S.secret!.room] !== 3) text = (you.keys ?? 0) > 0 ? "Press F to unlock the secret chest" : "A secret chest. It takes a secret key from a shop.";
  else if (f.hidden && S.rooms[f.hidden.room] === 3 && !fighting() && doorsInto(f, f.hidden.room).some((d) => Math.hypot(S.x - d.x, S.y - d.y) <= HIDDEN.reach)) text = "This wall is cracked. Press F to break it.";
  else if (near(f.hidden) && !you.hid && S.rooms[f.hidden!.room] === 2) text = "Press F to open the hidden chest";
  else if ((you.orbs ?? 0) > 0 && orbTarget()) text = "Press F to open the chest, or G to use a chaos orb on it first";
  else if ((you.hkeys ?? 0) > 0 && heraldSpot()) text = "Press G to use your herald key: a harder boss, a better reward";
  else if (nearShrine()) text = you.shr ? "The shrine is quiet now" : "Press F to make an offering";
  else if (nearSlots()) text = slotsHere()?.royal ? `Press F to spin the royal machine for ${slotPrice(S.tier) * ROYAL.price} gold. Three skulls pay Legendary gear.` : `Press F to spin for ${slotPrice(S.tier)} gold`;
  else if (f.fork && f.fork.every((id) => S.rooms[id] === 0) && roomAt(f, S.x, S.y) === f.rooms[f.fork[0]].links[0]) text = "Two doors, two chests. Walk into one and the other seals.";
  else if ((() => { const c = nearChest(); return !!c && (!S.opened.has(c.id) || S.pending.some((x) => x.chest === c.id)); })()) text = "Press F to open the chest";
  else if (near(f.chest) && !you.chest) text = "Press F to open the chest";
  else if (near(f.bossChest) && !you.bchest && S.rooms[f.bossChest!.room] !== 3) text = "Press F to open your boss chest";
  else if (S.pending.length && !fighting() && (near(f.bossChest) || near(f.chest) || near(f.hidden))) text = "Press F to see your reward";
  else if (near(f.elevator, 2.2) && !fighting()) text = S.floorNo === S.lastFloor ? "The top of the keep. Stand here to finish the run." : players.some((q) => q.row[6] === 2) ? `The lift brings back the fallen for ${S.reviveCost} gold each, from the party's purses` : players.length > 1 ? "The lift leaves when everyone is on it" : "Going up…";
  const site = f.open?.event;
  if (site && S.event.st === 0 && Math.hypot(site.x - S.x, site.y - S.y) <= 2.2 + (site.kind === "hold" ? OPEN.event.r : 0) && !text) text = site.kind === "challenge" ? "Press F to start the challenge: three waves for a rich chest"
    : site.kind === "ring" ? "Press F to start: three waves inside the ring of fire, for a rich chest"
    : site.kind === "crystal" ? `Press F to begin. Keep the crystal whole for ${OPEN.event.guard} seconds for a chest.`
    : site.kind === "cursed" ? "Press F to open the cursed chest: rich gear, but you take more damage for the rest of the floor"
    : site.kind === "horde" ? "Press F to raise the banner"
    : `Press F to begin. Hold the circle for ${OPEN.event.hold} seconds for a chest.`;
  if (nearGiantPortal()) text = "Press F to take the portal back";
  if (f.open && (!text || text.startsWith("Press F to see"))) {
    const wi = f.open.wells.findIndex((w) => Math.hypot(w.x - S.x, w.y - S.y) <= 2.2);
    if (wi >= 0 && !S.wells.includes(`${S.floorNo}:${wi}`)) text = f.open.wells[wi].kind === "hp" ? "Press F to drink: full health and a health potion" : "Press F to drink: full mana and a mana potion";
    else if (f.open.jumps.some((j) => !!j && Math.hypot(j.x - S.x, j.y - S.y) <= 2.2)) text = "Press F to jump to the far corner of the map";
    else if (nearMerchant()) text = "Press F to see the merchant's wares";
    else if (nearMystic()) text = "Press F to see what the Mystic offers";
    else if (nearTasker()) text = "Press F to see what the Task Master sets";
    else if (nearCollector()) text = (S.you as any)?.scroll ? "You hold a Transmigrate Scroll. Every player needs one of their own." : `Press F to buy a Transmigrate Scroll for ${COLLECTOR.gold} gold. Every player needs one of their own.`;
    else if (nearGiantShrine()) text = giantNow.s === 1 ? "Press F to follow your party into the colosseum" : giantNow.s === 2 ? "Press F to go back for your heart" : giantNow.paid ? "Press F to enter the colosseum" : `Press F to pay the Giant's tribute: ${GIANT.gold * S.seats.length} gold from the party's purses. You will be taken to its colosseum.`;
    else if (nearSummoner()) text = `Press F to pay the Summoner ${SUMMONER.gold * S.seats.length} gold from the party's purses. He will call something up.`;
    else if (!S.mining && f.open.veins.some((v, n) => !S.veinsDone.includes(n) && Math.hypot(v.x - S.x, v.y - S.y) <= 2.4)) text = (S.you as any)?.pick ? "Press F to mine" : "A vein of ore. You have nothing to mine it with.";
  }
  const spot = nearGoal();
  if (spot >= 0 && (!text || text.startsWith("Press F to see"))) text = S.goal.kind === "levers" ? "Press F to pull the lever" : "Press F to break the seal. Its guards will come.";
  if (f.open && near(f.elevator, 2.4) && !liftOpen()) text = f.boss ? "The lift wakes when the boss is dead." : `The lift is shut. ${goalLine()}`;
  const hint = $("#hint");
  hint.textContent = text;
  hint.hidden = !text;
}

// ---------- start ----------

async function openRoom() {
  const res = await fetch("/api/tower/rooms", { method: "POST" });
  const data = await res.json();
  if (!res.ok) return alert(data.error || "Could not open a room.");
  location.href = `/tower/?room=${data.code}`;
}

function start() {
  const nameInput = $<HTMLInputElement>("#name");
  nameInput.value = store.get("tower:name") || "";
  const saveName = () => { store.set("tower:name", nameInput.value.trim()); };
  nameInput.onchange = saveName;
  $("#open").onclick = () => { unlockSound(); saveName(); if (!nameInput.value.trim()) return void nameInput.focus(); void openRoom(); };
  $<HTMLFormElement>("#join").onsubmit = (e) => {
    e.preventDefault(); saveName();
    const code = $<HTMLInputElement>("#code").value.trim().toUpperCase();
    if (!nameInput.value.trim()) return void nameInput.focus();
    if (/^[A-Z0-9]{5}$/.test(code)) location.href = `/tower/?room=${code}`;
  };
  $("#start").onclick = () => { unlockSound(); send({ t: "start", seed: seedOf($<HTMLInputElement>("#seed").value) }); };

  $("#copy").onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); toast("Link copied. Send it to your friends."); } catch { toast(location.href); }
  };
  $("#leave").onclick = leaveRoom;
  $("#reward").onclick = () => (S.pending.length ? openPick(true) : openBag(true, "skills"));
  $("#menu-resume").onclick = () => openMenu(false);
  $("#menu-help").onclick = () => { openMenu(false); openHelp(S.cls); };
  $("#lobby-help").onclick = () => openHelp(S.cls);
  $("#help-close").onclick = () => openHelp(null);
  $("#lore-next").onclick = () => openStory(null);
  $("#front-story").onclick = () => openStory("menu");
  $("#menu-story").onclick = () => { openMenu(false); openStory("menu"); };
  // While the story page is up, Enter, Space or Escape leaves it and no other key does anything.
  addEventListener("keydown", (e) => { if (!storyOpen) return; e.stopImmediatePropagation(); e.preventDefault(); if (!e.repeat && (e.key === "Enter" || e.key === " " || e.key === "Escape")) openStory(null); }, true);
  // Esc closes the help window from the lobby too, where the game's own keys are not listening.
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#help").hidden && S.phase !== "run") openHelp(null); });
  $("#menu-sound").onclick = () => { toggleMute(); $("#menu-sound").textContent = isMuted() ? "Sound: off" : "Sound: on"; };
  for (const what of ["sound", "music"] as const) {
    const el = $<HTMLInputElement>(`#vol-${what}`);
    el.value = String(Math.round(volumeOf(what) * 100));
    el.oninput = () => { setVolume(what, +el.value / 100); };
    // A sample of the new loudness when the slider is let go.
    el.onchange = () => { if (what === "sound") sfx("hit", 0.7); };
  }
  $("#menu-leave").onclick = leaveRoom;
  // Ending the run for everyone takes a second click, so it cannot happen by accident.
  $("#menu-end").onclick = () => {
    const b = $("#menu-end");
    if (b.textContent!.startsWith("Click again")) { send({ t: "end" }); openMenu(false); }
    else b.textContent = "Click again to end the run for everyone";
  };
  const lobbyName = $<HTMLInputElement>("#lobbyname");
  lobbyName.onchange = () => { store.set("tower:name", lobbyName.value.trim()); send({ t: "name", name: lobbyName.value }); };
  document.addEventListener("pointerdown", unlockSound, { once: true });

  // Small screens and touch-only devices get a note, not a broken game.
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches || innerWidth < 900) $("#small").hidden = false;

  const code = new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "";
  if (/^[A-Z0-9]{5}$/.test(code)) {
    S.code = code;
    lobbyName.value = store.get("tower:name") || "";
    show("lobby");
    void atlasReady.then(() => { resize(); connect(); requestAnimationFrame(loop); });
  } else show("front");
}

// For the automated checks in scripts and for poking at a live game from the console.
(window as any).tower = S;
(window as any).towerJuice = { parts, corpses, stains, state: () => ({ trauma, stopUntil, glows: glowN }) };
(window as any).towerView = () => ({ scale, camX, camY });

start();
