// Tower Raid: gear, Sigils and the rewards a cleared room pays. Shared by the server (which rolls
// them) and the browser (which describes them). No browser or server code in here.
//
// Pacing across the whole tower (design document, "What each level adds"): Level 1 shows gear up to
// Rare, Sigils, and a handful of plain Legendaries. Ability-changing Legendaries, Mythics, elites'
// loot and tag bonuses are held back for Levels 2 and 3, so later floors always have something new.

import { int, pick, type Rng } from "./rng";
import type { ClassId } from "./sim";

export type Slot = "weapon" | "offhand" | "armour";
export const SLOTS: Slot[] = ["weapon", "offhand", "armour"];
/** 0 Common, 1 Magic, 2 Rare, 3 Legendary. */
export type Rarity = 0 | 1 | 2 | 3;
export const RARITY = ["Common", "Magic", "Rare", "Legendary"];

/** Everything gear and Sigils can change about a player. All are percentages except `mana` (flat) and `regen` (% of full health a second). */
export type StatId = "basic" | "ability" | "speed" | "hp" | "mana" | "regen" | "flow" | "haste" | "ease" | "fortune" | "reach";
export type Stats = Record<StatId, number>;
export const noStats = (): Stats => ({ basic: 0, ability: 0, speed: 0, hp: 0, mana: 0, regen: 0, flow: 0, haste: 0, ease: 0, fortune: 0, reach: 0 });
/** Cooldown recovery from all sources stops here. */
export const EASE_CAP = 40;

/** How each stat reads on a card. */
export function statLine(stat: StatId, v: number): string {
  const n = Math.round(v * 10) / 10;
  switch (stat) {
    case "basic": return `+${n}% basic attack damage`;
    case "ability": return `+${n}% ability damage`;
    case "speed": return `+${n}% attack speed`;
    case "hp": return `+${n}% health`;
    case "mana": return `+${n} mana`;
    case "regen": return `Heal ${n}% of your health each second`;
    case "flow": return `+${n}% mana regeneration`;
    case "haste": return `+${n}% movement speed`;
    case "ease": return `Cooldowns recover ${n}% faster`;
    case "fortune": return `+${n}% gold found`;
    case "reach": return `+${n}% melee reach and shot range`;
  }
}

/** Rolled bonuses: the words they add to an item's name, their value at tiers 1 to 3, and the slots they can appear on. */
const AFFIX: Record<Exclude<StatId, "reach">, { prefix?: string; suffix?: string; tiers: [number, number, number]; slots: Slot[] }> = {
  basic: { prefix: "Sharp", tiers: [8, 14, 20], slots: ["weapon"] },
  ability: { prefix: "Arcane", tiers: [8, 14, 20], slots: ["weapon", "offhand"] },
  speed: { prefix: "Swift", tiers: [5, 9, 13], slots: ["weapon"] },
  hp: { suffix: "of Vigor", tiers: [10, 18, 26], slots: ["armour", "offhand"] },
  mana: { suffix: "of the Mind", tiers: [15, 25, 35], slots: ["offhand", "armour"] },
  regen: { suffix: "of Renewal", tiers: [0.3, 0.6, 1.0], slots: ["armour"] },
  flow: { suffix: "of Flow", tiers: [15, 25, 35], slots: ["offhand"] },
  haste: { suffix: "of Haste", tiers: [4, 7, 10], slots: ["armour"] },
  ease: { suffix: "of Ease", tiers: [5, 8, 12], slots: ["offhand", "weapon"] },
  fortune: { suffix: "of Fortune", tiers: [10, 18, 26], slots: ["weapon", "offhand", "armour"] },
};

/** What every item of a slot gives before anything is rolled, at tiers 1 to 3. */
const BASE_STAT: Record<Slot, [StatId, [number, number, number]]> = {
  weapon: ["basic", [4, 7, 10]],
  offhand: ["mana", [8, 14, 20]],
  armour: ["hp", [5, 9, 13]],
};

const BASE_NAME: Record<ClassId, Record<Slot, string>> = {
  crusader: { weapon: "Arming Sword", offhand: "Kite Shield", armour: "Chainmail" },
  monk: { weapon: "Quarterstaff", offhand: "Prayer Beads", armour: "Robes" },
  ranger: { weapon: "Longbow", offhand: "Quiver", armour: "Jerkin" },
  wizard: { weapon: "Wand", offhand: "Tome", armour: "Mantle" },
};
const RARE_WORDS = [["Moss", "Grim", "Bright", "Old", "Storm", "Ember", "Thorn", "Iron", "Dawn", "Hollow", "Merry", "Wild"], ["grin", "whisper", "song", "bite", "oath", "spark", "root", "watch", "howl", "jest", "ward", "fang"]];

export type PowerId = "highHp" | "opener" | "lastStand" | "boom";
/**
 * Level 1's Legendaries: plain and strong. Each belongs to one slot. `stat` ones are a big number;
 * `power` ones add a rule the fight checks for.
 */
export const LEGENDS: { id: string; name: string; slot: Slot; stat?: [StatId, number]; power?: PowerId; text?: string }[] = [
  { id: "giant", name: "Giant's Edge", slot: "weapon", stat: ["basic", 25] },
  { id: "longarm", name: "The Long Arm", slot: "weapon", stat: ["reach", 30] },
  { id: "pride", name: "Champion's Pride", slot: "weapon", power: "highHp", text: "Deal 20% more damage while above 90% health" },
  { id: "opener", name: "First Word", slot: "weapon", power: "opener", text: "Your first hit on an unhurt enemy deals double damage" },
  { id: "well", name: "The Deep Well", slot: "offhand", stat: ["mana", 40] },
  { id: "spring", name: "Springheart", slot: "offhand", stat: ["flow", 50] },
  { id: "lens", name: "Burning Lens", slot: "offhand", stat: ["ability", 20] },
  { id: "hourglass", name: "Thief of Hours", slot: "offhand", stat: ["ease", 15] },
  { id: "oak", name: "Heart of Oak", slot: "armour", stat: ["hp", 30] },
  { id: "troll", name: "Trollhide", slot: "armour", stat: ["regen", 1] },
  { id: "wind", name: "Windstride", slot: "armour", stat: ["haste", 15] },
  { id: "stand", name: "Last Stand", slot: "armour", power: "lastStand", text: "Once per room, a killing blow leaves you on 1 health and untouchable for 2 seconds" },
  { id: "boom", name: "Powderkeg Plate", slot: "armour", power: "boom", text: "Enemies you kill explode, hurting others nearby for a fifth of their health" },
];

export interface Item {
  slot: Slot;
  rarity: Rarity;
  name: string;
  stats: [StatId, number][];
  /** A Legendary's id in LEGENDS. */
  legend?: string;
  /** For weapons: the sprite the player holds. */
  look?: string;
}

/** What a weapon of each class and rarity looks like in the hand (sprites from the tile sheet). */
export const WEAPON_LOOKS: Record<ClassId, string[][]> = {
  crusader: [["weapon_rusty_sword", "weapon_regular_sword"], ["weapon_knight_sword", "weapon_duel_sword", "weapon_machete"], ["weapon_red_gem_sword", "weapon_katana", "weapon_saw_sword", "weapon_anime_sword"], ["weapon_golden_sword", "weapon_lavish_sword"]],
  monk: [["weapon_spear"], ["weapon_baton_with_spikes"], ["weapon_mace", "weapon_hammer"], ["weapon_big_hammer"]],
  ranger: [["weapon_bow"], ["weapon_bow"], ["weapon_bow_2"], ["weapon_bow_2"]],
  wizard: [["weapon_red_magic_staff"], ["weapon_red_magic_staff"], ["weapon_green_magic_staff"], ["weapon_green_magic_staff"]],
};

/** The lines on an item's card. */
export function itemLines(it: Item): string[] {
  const lines = it.stats.map(([s, v]) => statLine(s, v));
  const lg = it.legend ? LEGENDS.find((l) => l.id === it.legend) : null;
  if (lg?.text) lines.push(lg.text);
  return lines;
}

/** Tier 1 on floors 1 and 2 of a level, tier 2 on floors 3 and 4, tier 3 on the boss floor. */
export const tierOf = (floorNo: number) => { const inLevel = ((floorNo - 1) % 5) + 1; return inLevel >= 5 ? 2 : inLevel >= 3 ? 1 : 0; };

/** Chances of Common, Magic, Rare and Legendary gear on floors 1 to 5 of Level 1. */
const RARITY_WEIGHTS = [[45, 38, 17, 0], [35, 38, 24, 3], [28, 36, 31, 5], [22, 34, 38, 6], [15, 32, 45, 8]];

export function rollRarity(r: Rng, floorNo: number, atLeast: Rarity = 0): Rarity {
  const w = RARITY_WEIGHTS[Math.min(4, (floorNo - 1) % 5)];
  let roll = r() * 100;
  let out: Rarity = 0;
  for (let i = 0; i < 4; i++) { roll -= w[i]; if (roll <= 0) { out = i as Rarity; break; } }
  return Math.max(out, atLeast) as Rarity;
}

/** Make one item for a class. Values vary a little around their tier. */
export function makeItem(r: Rng, cls: ClassId, slot: Slot, rarity: Rarity, floorNo: number): Item {
  const tier = tierOf(floorNo);
  const vary = (v: number) => Math.round(v * (0.88 + r() * 0.24) * 10) / 10;
  const [baseStat, baseTiers] = BASE_STAT[slot];
  const stats: [StatId, number][] = [[baseStat, baseTiers[tier]]];
  const options = (Object.keys(AFFIX) as (keyof typeof AFFIX)[]).filter((s) => AFFIX[s].slots.includes(slot));
  const count = rarity === 0 ? 0 : rarity === 1 ? int(r, 1, 2) : rarity === 2 ? 3 : 2;
  const chosen: (keyof typeof AFFIX)[] = [];
  while (chosen.length < count && options.length) chosen.push(options.splice(int(r, 0, options.length - 1), 1)[0]);
  for (const s of chosen) {
    const v = vary(AFFIX[s].tiers[tier]);
    const same = stats.find((x) => x[0] === s);
    if (same) same[1] = Math.round((same[1] + v) * 10) / 10; else stats.push([s, v]);
  }
  const base = BASE_NAME[cls][slot];
  let name = base, legend: string | undefined;
  if (rarity === 3) {
    const lg = pick(r, LEGENDS.filter((l) => l.slot === slot));
    legend = lg.id; name = lg.name;
    if (lg.stat) { const same = stats.find((x) => x[0] === lg.stat![0]); if (same) same[1] += lg.stat[1]; else stats.push([lg.stat[0], lg.stat[1]]); }
  } else if (rarity === 2) name = `${pick(r, RARE_WORDS[0])}${pick(r, RARE_WORDS[1])}, ${base}`;
  else if (rarity === 1) {
    const pre = chosen.map((s) => AFFIX[s].prefix).find(Boolean), suf = chosen.map((s) => AFFIX[s].suffix).find(Boolean);
    name = `${pre ? pre + " " : ""}${base}${suf ? " " + suf : ""}`;
  }
  return { slot, rarity, name, stats, legend, look: slot === "weapon" ? pick(r, WEAPON_LOOKS[cls][rarity]) : undefined };
}

/** Gold an item you replace turns into. */
export const scrapGold = (it: Item) => 5 + it.rarity * 6;

/** Sigils: boons that last the run and need no slot. A player holds at most six. */
export const SIGIL_MAX = 6;
export const SIGILS: { id: string; name: string; stat: StatId; v: number }[] = [
  { id: "edge", name: "Sigil of the Edge", stat: "basic", v: 10 },
  { id: "focus", name: "Sigil of Focus", stat: "ability", v: 10 },
  { id: "tempo", name: "Sigil of Tempo", stat: "speed", v: 7 },
  { id: "vigor", name: "Sigil of Vigor", stat: "hp", v: 12 },
  { id: "mind", name: "Sigil of the Mind", stat: "mana", v: 20 },
  { id: "renewal", name: "Sigil of Renewal", stat: "regen", v: 0.4 },
  { id: "flow", name: "Sigil of Flow", stat: "flow", v: 20 },
  { id: "haste", name: "Sigil of Haste", stat: "haste", v: 6 },
  { id: "ease", name: "Sigil of Ease", stat: "ease", v: 6 },
  { id: "fortune", name: "Sigil of Fortune", stat: "fortune", v: 20 },
];

/** What the chest in a cleared room holds, shown on the room's door before anyone walks in. Most rooms have no chest. */
export type RewardKind = "gear" | "sigil" | "gold" | "mystery" | "boss" | "champion";
export const REWARD_NAME: Record<RewardKind, string> = { gear: "A gear chest", sigil: "A Sigil chest", gold: "Gold", mystery: "A mystery chest", boss: "The boss's hoard", champion: "A champion's chest" };
/** The colour of each kind of chest. */
export const CHEST_COLOUR: Record<string, string> = { lesser: "#8a5a2b", gear: "#3a6fd8", sigil: "#8e4fd0", mystery: "#3f9d5a", champion: "#c23b3b", boss: "#f2b33d" };

export type Card = { kind: "gear"; item: Item } | { kind: "sigil"; id: string };
/** A reward waiting for its owner to choose: one of the cards, or the gold. `chest` is the chest it came from. */
export interface Pending { id: number; what: "gear" | "sigil"; cards: Card[]; gold: number; chest?: number }

/** Ways a fight room can differ, shown on its door. */
export type RoomMod = "frenzy" | "swarm" | "stampede" | "vanguard" | "third" | "volatile";
export const MOD_NAME: Record<RoomMod, [string, string]> = {
  frenzy: ["Frenzy", "Enemies are faster. Gold is up by half."],
  swarm: ["Swarm Tide", "The second wave is a flood of slimes and sluglings."],
  stampede: ["Stampede", "Chargers, and nothing but chargers."],
  vanguard: ["Elite Vanguard", "An elite leads the second wave."],
  third: ["Third Wave", "A third wave, and a chest for surviving it."],
  volatile: ["Volatile", "Enemies burst a moment after they die."],
};
/** What makes an elite different. */
export type EliteTrait = "swift" | "shielded" | "molten" | "splitting";
export const ELITE_TRAITS: EliteTrait[] = ["swift", "shielded", "molten", "splitting"];

export interface FightPlan { reward: RewardKind | ""; mod: RoomMod | ""; champion: boolean }

/**
 * Decide what a floor's fight rooms hold. Chests are scarce on purpose, so gold and the shops matter:
 * one gear chest a floor (on floors 2 to 4 it is guarded by a champion), sometimes a Sigil chest,
 * now and then a mystery. From floor 2 about half the other fights have a modifier.
 * `fights` is in order of distance from the entrance; on floor 1 the first fight has the gear chest.
 */
export function planFloor(r: Rng, fights: number, floorNo: number): FightPlan[] {
  const plan: FightPlan[] = Array.from({ length: fights }, () => ({ reward: "", mod: "", champion: false }));
  if (!fights) return plan;
  const inLevel = ((floorNo - 1) % 5) + 1;
  const free = plan.map((_, i) => i);
  const take = () => free.splice(int(r, 0, free.length - 1), 1)[0];
  const gearAt = floorNo === 1 ? free.shift()! : take();
  if (inLevel >= 2 && inLevel <= 4) { plan[gearAt].champion = true; plan[gearAt].reward = "champion"; } else plan[gearAt].reward = "gear";
  if (free.length && r() < 0.6) plan[take()].reward = "sigil";
  if (free.length > 1 && r() < 0.25) plan[take()].reward = "mystery";
  if (floorNo >= 2) {
    const mods = (Object.keys(MOD_NAME) as RoomMod[]);
    for (let i = 0; i < fights; i++) {
      if (plan[i].champion || r() >= 0.5 || !mods.length) continue;
      plan[i].mod = mods.splice(int(r, 0, mods.length - 1), 1)[0];
      // A third wave always earns a chest.
      if (plan[i].mod === "third" && !plan[i].reward) plan[i].reward = "mystery";
    }
  }
  return plan;
}

/** Gear a shopkeeper offers one player: a couple of pieces at the entrance, more and better from the peddler. */
export function shopStock(r: Rng, cls: ClassId, floorNo: number, peddler: boolean): { item: Item; price: number; sold: boolean }[] {
  const out = [];
  for (let i = 0; i < (peddler ? 3 : 2); i++) {
    const rarity: Rarity = peddler ? (r() < 0.12 ? 3 : r() < 0.55 ? 2 : 1) : r() < 0.4 ? 1 : 0;
    const item = makeItem(r, cls, SLOTS[i % 3], rarity, floorNo);
    out.push({ item, price: Math.round([30, 55, 110, 260][rarity] * (1 + 0.1 * (floorNo - 1))), sold: false });
  }
  return out;
}

/** Three pieces of gear to choose from, each for a different slot. */
export function gearCards(r: Rng, cls: ClassId, floorNo: number, atLeast: Rarity, forceLegendary: boolean): Card[] {
  const lucky = forceLegendary ? int(r, 0, 2) : -1;
  return SLOTS.map((slot, i) => ({ kind: "gear" as const, item: makeItem(r, cls, slot, i === lucky ? 3 : rollRarity(r, floorNo, atLeast), floorNo) }));
}

/** Three different Sigils to choose from. */
export function sigilCards(r: Rng): Card[] {
  const pool = [...SIGILS];
  return [0, 1, 2].map(() => ({ kind: "sigil" as const, id: pool.splice(int(r, 0, pool.length - 1), 1)[0].id }));
}
