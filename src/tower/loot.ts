// Tower Raid: gear, Sigils and the rewards a cleared room pays. Shared by the server (which rolls
// them) and the browser (which describes them). No browser or server code in here.
//
// Pacing across the whole tower (design document, "What each level adds"): Level 1 shows gear up to
// Rare, Sigils, and a handful of plain Legendaries. Ability-changing Legendaries, Mythics, elites'
// loot and tag bonuses are held back for Levels 2 and 3, so later floors always have something new.

import { int, pick, type Rng } from "./rng";
import type { ClassId } from "./sim";
import type { Room } from "./floor";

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
  // A drawback (from a chaos orb) is a minus.
  const signed = n < 0 ? `−${-n}` : `+${n}`;
  switch (stat) {
    case "basic": return `${signed}% basic attack damage`;
    case "ability": return `${signed}% ability damage`;
    case "speed": return `${signed}% attack speed`;
    case "hp": return `${signed}% health`;
    case "mana": return `${signed} mana`;
    case "regen": return `Heal ${n}% of your health each second`;
    case "flow": return `${signed}% mana regeneration`;
    case "haste": return `${signed}% movement speed`;
    case "ease": return `Cooldowns recover ${n}% faster`;
    case "fortune": return `${signed}% gold found`;
    case "reach": return `${signed}% melee reach and shot range`;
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

/** A rule a Legendary adds to the fight. "charge:x" gives ability x a second charge. */
export type PowerId =
  | "highHp" | "opener" | "lastStand" | "boom"
  | "knock" | "pierce1" | "manaKill" | "rollHit" | "potion" | "goldHeal" | "hoard" | "eliteReset" | "still" | "avenge" | "cursedBlade"
  | "wideSwing" | "charge:bash" | "aegisPlus" | "avatarPlus" | "bulwark"
  | "stunCombo" | "scorch" | "overheal"
  | "pierce2" | "spread" | "venomStacks" | "focusFast"
  | "icePierce" | "shatter" | "burnStack" | "charge:blink"
  | "bounce1" | "bounce2" | "chain" | "split" | "return";

/** Every Legendary belongs to one of seven themes. Wearing two of a theme gives a small bonus, three a large one. */
export type TagId = "Frost" | "Venom" | "Holy" | "Storm" | "Iron" | "Ember" | "Fortune";
export const TAGS: Record<TagId, { stat: StatId; two: number; three: number }> = {
  Frost: { stat: "ability", two: 8, three: 20 },
  Venom: { stat: "speed", two: 8, three: 20 },
  Holy: { stat: "regen", two: 0.5, three: 1.2 },
  Storm: { stat: "haste", two: 6, three: 15 },
  Iron: { stat: "hp", two: 10, three: 25 },
  Ember: { stat: "basic", two: 8, three: 20 },
  Fortune: { stat: "fortune", two: 15, three: 40 },
};
/** The numbers behind the powers, so the fight and the cards agree. */
export const POWER = {
  knock: 1.5, manaKill: { chance: 0.2, mana: 10 }, rollHit: 1.5, potion: { heal: 1.5, fast: 1.3, secs: 3 }, goldHeal: 0.5,
  hoard: { per: 50, cap: 30 }, eliteReset: 10, still: { secs: 1, mult: 1.3 }, avenge: { secs: 6, mult: 1.3 },
  cursedBlade: { mult: 1.4, drain: 1, heal: 5 }, wideSwing: { arc: 1.4, reach: 1.25 }, aegisPlus: { secs: 2, heal: 2 },
  avatarPlus: { mult: 1.5, perKill: 0.5, cap: 5 }, bulwark: 0.8, stunCombo: { push: 3, stun: 0.5 }, scorch: 20, overheal: 30,
  spread: { arrows: 2, dmg: 0.5, angle: 0.2 }, venomStacks: 20, focusFast: 1.4, shatter: 1.5, burnStack: 3,
  chain: 6, split: { n: 3, dmg: 0.4, angle: 0.45, range: 5 }, return: 0.6,
};
/** Rules that stop builds breaking the game: projectiles alive from one cast, healing over time, shields, seconds between uses of a charged ability. */
export const CAPS = { projectiles: 12, healPerSec: 8, shield: 50, chargeGap: 0.5 };

/**
 * The Legendaries. Each belongs to one slot, some to one class, and each carries a tag.
 * `stats` ones are big numbers; `power` ones add a rule the fight checks for.
 */
export const LEGENDS: { id: string; name: string; slot: Slot; tag: TagId; cls?: ClassId[]; stats?: [StatId, number][]; power?: PowerId; text?: string }[] = [
  { id: "giant", name: "Giant's Edge", slot: "weapon", tag: "Ember", stats: [["basic", 25]] },
  { id: "longarm", name: "The Long Arm", slot: "weapon", tag: "Iron", stats: [["reach", 30]] },
  { id: "pride", name: "Champion's Pride", slot: "weapon", tag: "Holy", power: "highHp", text: "Deal 20% more damage while above 90% health" },
  { id: "opener", name: "First Word", slot: "weapon", tag: "Storm", power: "opener", text: "Your first hit on an unhurt enemy deals double damage" },
  { id: "well", name: "The Deep Well", slot: "offhand", tag: "Frost", stats: [["mana", 40]] },
  { id: "spring", name: "Springheart", slot: "offhand", tag: "Holy", stats: [["flow", 50]] },
  { id: "lens", name: "Burning Lens", slot: "offhand", tag: "Ember", stats: [["ability", 20]] },
  { id: "hourglass", name: "Thief of Hours", slot: "offhand", tag: "Storm", stats: [["ease", 15]] },
  { id: "oak", name: "Heart of Oak", slot: "armour", tag: "Iron", stats: [["hp", 30]] },
  { id: "troll", name: "Trollhide", slot: "armour", tag: "Venom", stats: [["regen", 1]] },
  { id: "wind", name: "Windstride", slot: "armour", tag: "Storm", stats: [["haste", 15]] },
  { id: "stand", name: "Last Stand", slot: "armour", tag: "Holy", power: "lastStand", text: "Once per room, a killing blow leaves you on 1 health and untouchable for 2 seconds" },
  { id: "boom", name: "Powderkeg Plate", slot: "armour", tag: "Ember", power: "boom", text: "Enemies you kill explode, hurting others nearby for a fifth of their health" },
  // Any class
  { id: "ram", name: "Ram's Horn", slot: "weapon", tag: "Iron", power: "knock", text: "Your basic attacks knock enemies back" },
  { id: "needle", name: "The Needle", slot: "weapon", tag: "Storm", cls: ["ranger", "wizard"], power: "pierce1", text: "Your arrows and icicles go through one more enemy" },
  { id: "manathief", name: "Mana Thief", slot: "offhand", tag: "Frost", power: "manaKill", text: "Each kill has a 1 in 5 chance to give you 10 mana" },
  { id: "tumbler", name: "Tumbler's Coat", slot: "armour", tag: "Storm", power: "rollHit", text: "Your first attack after a roll deals 50% more damage" },
  { id: "glass", name: "Glass Cannon", slot: "armour", tag: "Ember", stats: [["basic", 60], ["ability", 60], ["hp", -40]] },
  { id: "brewer", name: "Brewer's Belt", slot: "armour", tag: "Venom", power: "potion", text: "Health potions heal half as much again, and you run 30% faster for 3 seconds" },
  { id: "midas", name: "Midas Hide", slot: "armour", tag: "Fortune", power: "goldHeal", text: "Gold you find heals you: 1 health for every 2 gold" },
  { id: "hoard", name: "Dragon's Hoard", slot: "offhand", tag: "Fortune", power: "hoard", text: "Deal 1% more damage for every 50 gold you carry, up to 30%" },
  { id: "headhunter", name: "Headhunter's Charm", slot: "offhand", tag: "Venom", power: "eliteReset", text: "Killing an elite makes every ability ready again (once every 10 seconds)" },
  { id: "stillwater", name: "Stillwater Blade", slot: "weapon", tag: "Frost", power: "still", text: "After standing still for a second, deal 30% more damage until you move" },
  { id: "avenger", name: "Avenger's Mantle", slot: "armour", tag: "Holy", power: "avenge", text: "When a friend goes down, you run and hit 30% harder for 6 seconds" },
  { id: "cursedblade", name: "The Cursed Blade", slot: "weapon", tag: "Ember", power: "cursedBlade", text: "Deal 40% more damage. In a fight you lose 1% of your health each second; each kill heals 5%" },
  // Crusader
  { id: "widejustice", name: "Wide Justice", slot: "weapon", tag: "Holy", cls: ["crusader"], power: "wideSwing", text: "Your sword sweeps 40% wider and reaches 25% further" },
  { id: "twinbulwark", name: "Twin Bulwark", slot: "offhand", tag: "Iron", cls: ["crusader"], power: "charge:bash", text: "Shield Bash has a second charge" },
  { id: "shelter", name: "Sheltering Aegis", slot: "offhand", tag: "Holy", cls: ["crusader"], power: "aegisPlus", text: "Aegis lasts 2 seconds longer and heals players inside for 2% a second" },
  { id: "crown", name: "Crown of Judgement", slot: "armour", tag: "Holy", cls: ["crusader"], power: "avatarPlus", text: "Justice Avatar lasts half as long again, and each kill adds half a second (up to 5)" },
  { id: "bulwark", name: "The Bulwark", slot: "armour", tag: "Iron", cls: ["crusader"], stats: [["haste", -10]], power: "bulwark", text: "Take 20% less damage" },
  // Monk
  { id: "hummingbird", name: "Hummingbird Staff", slot: "weapon", tag: "Storm", cls: ["monk"], stats: [["speed", 25]] },
  { id: "thunderstaff", name: "Thunder Staff", slot: "weapon", tag: "Storm", cls: ["monk"], power: "stunCombo", text: "The third staff hit knocks enemies far back and stuns them for half a second" },
  { id: "scorch", name: "Scorching Censer", slot: "offhand", tag: "Ember", cls: ["monk"], power: "scorch", text: "Sanctuary burns enemies inside for 20 a second" },
  { id: "grace", name: "Overflowing Grace", slot: "offhand", tag: "Holy", cls: ["monk"], power: "overheal", text: "Mend's healing past full health becomes a shield, up to 30% of health" },
  // Ranger
  { id: "skewer", name: "The Skewer", slot: "weapon", tag: "Iron", cls: ["ranger"], power: "pierce2", text: "Your arrows go through two more enemies" },
  { id: "fan", name: "Fan of Arrows", slot: "weapon", tag: "Storm", cls: ["ranger"], power: "spread", text: "The bow fires two more arrows in a spread, at half damage" },
  { id: "deepvenom", name: "Deep Venom", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "venomStacks", text: "Venom Arrow's poison stacks twice as high" },
  { id: "quickdraw", name: "Quickdraw", slot: "weapon", tag: "Venom", cls: ["ranger"], power: "focusFast", text: "Focus Shot charges 40% faster" },
  { id: "pinball", name: "Pinball Bow", slot: "weapon", tag: "Storm", cls: ["ranger"], power: "bounce2", text: "Your arrows bounce off walls twice" },
  { id: "chainshot", name: "Chain Shot", slot: "weapon", tag: "Storm", cls: ["ranger"], power: "chain", text: "An arrow that hits jumps on to another enemy nearby" },
  { id: "splinter", name: "Splinter Bow", slot: "weapon", tag: "Venom", cls: ["ranger"], power: "split", text: "An arrow splits into three on its first hit, each for 40% damage" },
  { id: "boomerang", name: "Boomerang Bow", slot: "weapon", tag: "Fortune", cls: ["ranger"], power: "return", text: "Your arrows fly back to you, hitting again for 60% damage" },
  // Wizard
  { id: "glacier", name: "Glacier Lance", slot: "weapon", tag: "Frost", cls: ["wizard"], power: "icePierce", text: "Icicle goes through every enemy in its path, chilling them all" },
  { id: "shatterpoint", name: "Shatterpoint", slot: "weapon", tag: "Frost", cls: ["wizard"], power: "shatter", text: "The next hit on a frozen enemy deals 50% more damage" },
  { id: "kindling", name: "Kindling", slot: "offhand", tag: "Ember", cls: ["wizard"], power: "burnStack", text: "Flame Thrower's burn stacks three times" },
  { id: "twinstep", name: "Twinstep Cloak", slot: "armour", tag: "Storm", cls: ["wizard"], power: "charge:blink", text: "Blink has a second charge" },
  { id: "shardstorm", name: "Shardstorm", slot: "weapon", tag: "Frost", cls: ["wizard"], power: "split", text: "Icicle shatters into three shards on its first hit, each for 40% damage" },
  { id: "hailstone", name: "Hailstone", slot: "weapon", tag: "Frost", cls: ["wizard"], power: "bounce2", text: "Icicle bounces off walls twice" },
  { id: "ricochet", name: "Ricochet", slot: "weapon", tag: "Fortune", cls: ["ranger", "wizard"], power: "bounce1", text: "Your arrows and icicles bounce off a wall once" },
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
  if (lg) lines.push(tagLine(lg.tag));
  return lines;
}

/** What a tag promises, as it reads on a card. */
export function tagLine(tag: TagId): string {
  const t = TAGS[tag];
  const brief = (v: number) => (t.stat === "regen" ? `${v}% healing a second` : statLine(t.stat, v));
  return `${tag}: wear two for ${brief(t.two)}, three for ${brief(t.three)}`;
}
/** The tag of a piece of gear, if it is a Legendary. */
export const tagOf = (it: Item | undefined): TagId | undefined => (it?.legend ? LEGENDS.find((l) => l.id === it.legend)?.tag : undefined);
/** The bonuses a set of worn gear earns from matching tags. */
export function tagBonuses(gear: Partial<Record<Slot, Item>>): { tag: TagId; n: number; stat: StatId; v: number }[] {
  const count = new Map<TagId, number>();
  for (const it of Object.values(gear)) { const t = tagOf(it); if (t) count.set(t, (count.get(t) ?? 0) + 1); }
  return [...count].filter(([, n]) => n >= 2).map(([tag, n]) => ({ tag, n, stat: TAGS[tag].stat, v: n >= 3 ? TAGS[tag].three : TAGS[tag].two }));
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
    const lg = pick(r, LEGENDS.filter((l) => l.slot === slot && (!l.cls || l.cls.includes(cls))));
    legend = lg.id; name = lg.name;
    for (const [k, v] of lg.stats ?? []) { const same = stats.find((x) => x[0] === k); if (same) same[1] = Math.round((same[1] + v) * 10) / 10; else stats.push([k, v]); }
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
export type RewardKind = "gear" | "sigil" | "gold" | "mystery" | "boss" | "champion" | "forge";
export const REWARD_NAME: Record<RewardKind, string> = { gear: "A gear chest", sigil: "A Sigil chest", gold: "Gold", mystery: "A mystery chest", boss: "The boss's hoard", champion: "A champion's chest", forge: "A forge chest" };
/** The colour of each kind of chest. */
export const CHEST_COLOUR: Record<string, string> = { lesser: "#8a5a2b", gear: "#3a6fd8", sigil: "#8e4fd0", mystery: "#3f9d5a", champion: "#c23b3b", boss: "#f2b33d", forge: "#e8742c", gold: "#8a5a2b", secret: "#159a9a" };

export type Card = { kind: "gear"; item: Item } | { kind: "sigil"; id: string } | { kind: "up"; up: UpId };
/** A reward waiting for its owner to choose: one of the cards, or the gold. `chest` is the chest it came from. */
export interface Pending { id: number; what: "gear" | "sigil" | "forge" | "level"; cards: Card[]; gold: number; chest?: number }

// ---------------------------------------------------------------- keys and orbs

/** What a chaos orb can do to a chest of gear. Chances add up to 1. */
export type ChaosId = "dust" | "ascend" | "bounty" | "touched" | "jackpot";
export const CHAOS: { id: ChaosId; chance: number; name: string; text: string }[] = [
  { id: "dust", chance: 0.25, name: "Dust", text: "The chest is empty." },
  { id: "ascend", chance: 0.35, name: "Ascend", text: "Everything inside is one rarity better." },
  { id: "bounty", chance: 0.2, name: "Bounty", text: "A second pick, Rare or better, and more gold." },
  { id: "touched", chance: 0.12, name: "Chaos-touched", text: "Every piece has a strong bonus and a drawback." },
  { id: "jackpot", chance: 0.08, name: "Jackpot", text: "All Legendary, with every bonus at its strongest." },
];
/** Chaos-touched gear: one of these bonuses, and one of these drawbacks. */
const CHAOS_BOON: [StatId, number][] = [["basic", 25], ["ability", 25], ["speed", 20], ["ease", 15]];
const CHAOS_BANE: [StatId, number][] = [["hp", -15], ["mana", -25], ["haste", -8]];
/** A chaos-touched copy of a piece of gear. */
export function chaosItem(r: Rng, it: Item): Item {
  const stats = it.stats.map((x) => [...x] as [StatId, number]);
  // The drawback is always something the piece does not already give, so it reads as a clear minus.
  const banes = CHAOS_BANE.filter(([k]) => !stats.some((x) => x[0] === k));
  for (const [k, v] of [pick(r, CHAOS_BOON), pick(r, banes.length ? banes : CHAOS_BANE)]) {
    const same = stats.find((x) => x[0] === k);
    if (same) same[1] = Math.round((same[1] + v) * 10) / 10; else stats.push([k, v]);
  }
  return { ...it, name: `Chaos ${it.name}`, stats };
}
/** How many of each a player can carry. */
export const CARRY = { key: 3, orb: 3, herald: 1 };
/** A herald: the boss made harder for a better reward room. */
export const HERALD = { hp: 1.6, gap: 0.85, legendary: 0.5, xp: 45 };
/** How often a locked secret chest is in the reward room behind a boss (by level), and in a floor's small chest room. */
export const SECRET_CHANCE = { boss: [0.5, 0.6, 0.7], room: 0.25 };

// ---------------------------------------------------------------- levels

/** The three ways a level makes your abilities better. Basic attacks are not abilities. */
export type UpId = "area" | "cd" | "dur";
export const UPS: Record<UpId, { name: string; text: string }> = {
  area: { name: "Wider Spells", text: "Your abilities cover 5% more ground." },
  cd: { name: "Quicker Spells", text: "Your abilities recharge 5% faster." },
  dur: { name: "Longer Spells", text: "Abilities that last, last 5% longer." },
};
/** What one pick of an upgrade adds, in percent. Twelve picks of the same one is 60%. */
export const UP_STEP = 5;
/** The party starts at level 1 and can reach this level: twelve level-ups in a full run of three levels. */
export const LEVEL_MAX = 13;
/** Experience the party needs to leave this level. A fight room is worth about 10, a boss 30. */
export const xpNeed = (level: number) => 40 + 4 * (level - 1);
/** Experience for clearing a fight room (shared out over its enemies), a champion's room, and a boss. */
export const XP = { room: 10, champion: 15, boss: 30 };

// ---------------------------------------------------------------- shrines and slot machines

/** Blessings: buffs that wear off after a few fights. */
export type BlessId = "swift" | "might" | "stone" | "vigor" | "fury" | "clarity" | "luck" | "quick";
export const BLESSINGS: Record<BlessId, { name: string; text: string; stats?: [StatId, number][]; taken?: number }> = {
  swift: { name: "Swiftness", text: "+15% movement speed", stats: [["haste", 15]] },
  might: { name: "Might", text: "+20% damage", stats: [["basic", 20], ["ability", 20]] },
  stone: { name: "Stoneskin", text: "Take 20% less damage", taken: 0.8 },
  vigor: { name: "Vigor", text: "+25% health", stats: [["hp", 25]] },
  fury: { name: "Fury", text: "+25% attack speed", stats: [["speed", 25]] },
  clarity: { name: "Clarity", text: "+60% mana regeneration", stats: [["flow", 60]] },
  luck: { name: "Luck", text: "+40% gold found", stats: [["fortune", 40]] },
  quick: { name: "Quick Mind", text: "Cooldowns recover 15% faster", stats: [["ease", 15]] },
};
/** A blessing lasts this many fights. */
export const BLESS_FIGHTS = 5;
/** One thing a shrine offers: a pick of Sigils or a blessing, paid in gold or in a share of your health. */
export interface Offer { what: "sigil" | BlessId; pay: "gold" | "blood"; price: number }
/** Shrine prices before the floor's 10% a floor: a Sigil, a blessing; and the share of health a blood price takes. */
export const SHRINE_PRICE = { sigil: 70, bless: 30, blood: 15 };
const dearer = (base: number, floorNo: number) => Math.round(base * (1 + 0.1 * (floorNo - 1)));
/**
 * What one shrine offers. Every shrine is different: three offerings, about half the time one of them
 * is a pick of Sigils, the rest are blessings, and each blessing asks for gold or for blood.
 * A shrine never gives gear: gear comes from chests and shops only.
 */
export function shrineOffers(r: Rng, floorNo: number): Offer[] {
  const out: Offer[] = [];
  if (r() < 0.5) out.push({ what: "sigil", pay: "gold", price: dearer(SHRINE_PRICE.sigil, floorNo) });
  const pool = Object.keys(BLESSINGS) as BlessId[];
  while (out.length < 3) {
    const what = pool.splice(int(r, 0, pool.length - 1), 1)[0];
    out.push(r() < 0.5 ? { what, pay: "gold", price: dearer(SHRINE_PRICE.bless, floorNo) } : { what, pay: "blood", price: SHRINE_PRICE.blood });
  }
  return out;
}

/** The pictures on a slot machine's reels, in the order the browser draws them. */
export const REELS = ["coin", "health", "mana", "blessing", "sigil", "skull", "crown"] as const;
/** What a spin costs on this floor. */
export const slotPrice = (floorNo: number) => dearer(20, floorNo);
/** What a spin can come to. Chances add up to 1; gold is in spins' worth. */
export const SLOT_WINS: { id: "none" | "some" | "double" | "health" | "mana" | "blessing" | "jackpot" | "sigil"; chance: number; gold?: number; reel?: number }[] = [
  { id: "none", chance: 0.3 },
  { id: "some", chance: 0.25, gold: 0.75 },
  { id: "double", chance: 0.15, gold: 2, reel: 0 },
  { id: "health", chance: 0.1, reel: 1 },
  { id: "mana", chance: 0.08, reel: 2 },
  { id: "blessing", chance: 0.075, reel: 3 },
  { id: "jackpot", chance: 0.03, gold: 8, reel: 6 },
  { id: "sigil", chance: 0.015, reel: 4 },
];

/** Ways a fight room can differ, shown on its door. */
export type RoomMod =
  | "frenzy" | "swarm" | "stampede" | "vanguard" | "third" | "volatile"
  | "nest" | "ambush" | "rush" | "spikes" | "dark" | "bounty" | "thief" | "ring" | "hold" | "portals" | "ward" | "cursed";
/** Each modifier's name and the one line shown when the doors lock. */
export const MOD_NAME: Record<RoomMod, [string, string]> = {
  frenzy: ["Frenzy", "Enemies are faster. Gold is up by half."],
  swarm: ["Swarm Tide", "The second wave is a flood of slimes and sluglings."],
  stampede: ["Stampede", "Chargers, and nothing but chargers."],
  vanguard: ["Elite Vanguard", "An elite leads the second wave."],
  third: ["Third Wave", "A third wave, and a chest for surviving it."],
  volatile: ["Volatile", "Enemies burst a moment after they die."],
  nest: ["Caster Nest", "A room full of casters. Keep moving."],
  ambush: ["Ambush", "The second wave lands right on top of you."],
  rush: ["Timed Rush", "Clear the room before the clock runs out to win a chest."],
  spikes: ["Spike Floor", "The floor plates stab on a beat. Watch them."],
  dark: ["Darkness", "You cannot see far in here."],
  bounty: ["Bounty", "Catch the marked imp before it gets away for bonus gold."],
  thief: ["Treasure Thief", "An imp is running off with a chest. Catch it!"],
  ring: ["Closing Ring", "Fire creeps in from the walls. Stay in the middle."],
  hold: ["Hold the Circle", "Stand in the circle until it fills. They keep coming until it does."],
  portals: ["Portal Siege", "Enemies pour out of the rifts until you break them."],
  ward: ["Ward the Crystal", "Slimes go for the crystal. Keep it alive to win a chest."],
  cursed: ["Cursed Bargain", "You take more damage until the next floor. The chest is better."],
};
/** The first floor each modifier can appear on, so new kinds of room keep turning up as the run goes on. */
export const MOD_FROM: Record<RoomMod, number> = {
  frenzy: 2, swarm: 2, stampede: 2, vanguard: 2, third: 2, volatile: 2, nest: 2, ambush: 2,
  rush: 3, spikes: 3, dark: 3, bounty: 3, cursed: 3, thief: 4, ring: 4, hold: 4, portals: 4, ward: 5,
};
/** Modifiers that bring their own chest, so they only go in rooms with no chest promised. */
const OWN_CHEST: RoomMod[] = ["rush", "ward", "cursed"];

/** Timed Rush: seconds on the clock for each wave the room has. */
export const RUSH_PER_WAVE = 30;
/** Closing Ring: seconds before it moves, seconds it takes to close, and the radius it stops at. */
export const RING = { wait: 4, close: 40, min: 5 };
/** How big the safe middle of a Closing Ring room is, `secs` after the doors shut. */
export function ringRadius(room: { w: number; h: number }, secs: number): number {
  const start = Math.hypot(room.w, room.h) / 2;
  const t = Math.min(1, Math.max(0, (secs - RING.wait) / RING.close));
  return start + (RING.min - start) * t;
}
/** Spike Floor: seconds between stabs, and the warning each plate gives. */
export const SPIKES = { beat: 3.2, warn: 1.1, r: 1.1, gap: 4 };
/** Where a Spike Floor room's plates are. `half` 0 and 1 are the two groups that take turns. */
export function spikePlates(room: Room): { x: number; y: number; half: number }[] {
  const out = [];
  for (let j = 0, y = room.y + 3; y <= room.y + room.h - 3; y += SPIKES.gap, j++)
    for (let i = 0, x = room.x + 3; x <= room.x + room.w - 3; x += SPIKES.gap, i++) out.push({ x, y, half: (i + j) % 2 });
  return out;
}
/** Darkness: how far you can see, in metres. */
export const DARK_SIGHT = 5.5;
/** Hold the Circle: the circle's radius and the seconds someone must stand in it. */
export const HOLD_ZONE = { r: 3.2, secs: 20 };
/** Ward the Crystal: seconds it must survive. */
export const WARD_SECS = 30;

/** What makes an elite different. */
export type EliteTrait = "swift" | "shielded" | "molten" | "splitting";
export const ELITE_TRAITS: EliteTrait[] = ["swift", "shielded", "molten", "splitting"];

export interface FightPlan { reward: RewardKind | ""; mod: RoomMod | ""; champion: boolean }

/** What planFloor needs to know about the floor's shape. Indexes are into the list of fights. */
export interface FloorShape { optional?: boolean[]; fork?: [number, number] | null }

/**
 * Decide what a floor's fight rooms hold. Chests are scarce on purpose, so gold and the shops matter:
 * one gear chest a floor (on floors 2 to 4 it is guarded by a champion), sometimes a Sigil chest
 * (from floor 3 it may be a forge chest instead), now and then a mystery. From floor 2 about half
 * the other fights have a modifier. The two rooms of a fork each promise a different chest.
 * `fights` is in order of distance from the entrance; on floor 1 the first fight has the gear chest.
 */
export function planFloor(r: Rng, fights: number, floorNo: number, shape: FloorShape = {}): FightPlan[] {
  const plan: FightPlan[] = Array.from({ length: fights }, () => ({ reward: "", mod: "", champion: false }));
  if (!fights) return plan;
  const inLevel = ((floorNo - 1) % 5) + 1;
  const fork = shape.fork ?? null;
  const free = plan.map((_, i) => i).filter((i) => !fork?.includes(i));
  const take = () => free.splice(int(r, 0, free.length - 1), 1)[0];
  if (free.length) {
    const gearAt = floorNo === 1 ? free.shift()! : take();
    if (inLevel >= 2 && inLevel <= 4) { plan[gearAt].champion = true; plan[gearAt].reward = "champion"; } else plan[gearAt].reward = "gear";
  }
  if (free.length && r() < 0.6) plan[take()].reward = floorNo >= 3 && r() < 0.35 ? "forge" : "sigil";
  if (free.length > 1 && r() < 0.25) plan[take()].reward = "mystery";
  if (fork) {
    // Two doors, two different chests; walking into one room seals the other.
    const pool: RewardKind[] = floorNo >= 3 ? ["gear", "sigil", "mystery", "forge"] : ["gear", "sigil", "mystery"];
    for (const i of fork) plan[i].reward = pool.splice(int(r, 0, pool.length - 1), 1)[0];
  }
  if (floorNo >= 2) {
    const mods = (Object.keys(MOD_NAME) as RoomMod[]).filter((m) => MOD_FROM[m] <= floorNo);
    for (let i = 0; i < fights; i++) {
      if (plan[i].champion || fork?.includes(i) || r() >= 0.5) continue;
      // A Cursed Bargain must be a choice, so it only goes in a room off the main path.
      const fits = mods.filter((m) => (!OWN_CHEST.includes(m) || !plan[i].reward) && (m !== "cursed" || shape.optional?.[i]));
      if (!fits.length) continue;
      const mod = fits[int(r, 0, fits.length - 1)];
      mods.splice(mods.indexOf(mod), 1);
      plan[i].mod = mod;
      // A third wave always earns a chest, and a curse buys a good one.
      if (mod === "third" && !plan[i].reward) plan[i].reward = "mystery";
      if (mod === "cursed") plan[i].reward = "gear";
    }
  }
  return plan;
}

/**
 * The forge improves a piece you wear. Common and Magic gear gains a bonus and goes up a rarity;
 * Rare and Legendary gear is tempered once: every number on it grows by a quarter.
 * Returns null for a piece that has already been tempered.
 */
export function forgeItem(r: Rng, cls: ClassId, it: Item, floorNo: number): Item | null {
  if (it.rarity >= 2) {
    if (it.name.startsWith("Tempered ")) return null;
    return { ...it, name: `Tempered ${it.name}`, stats: it.stats.map(([s, v]) => [s, Math.round(v * 1.25 * 10) / 10] as [StatId, number]) };
  }
  const options = (Object.keys(AFFIX) as (keyof typeof AFFIX)[]).filter((s) => AFFIX[s].slots.includes(it.slot) && !it.stats.some((x) => x[0] === s));
  const stats = it.stats.map((x) => [...x] as [StatId, number]);
  const add = options.length ? options[int(r, 0, options.length - 1)] : null;
  if (add) stats.push([add, AFFIX[add].tiers[tierOf(floorNo)]]); else stats[0][1] = Math.round(stats[0][1] * 1.5 * 10) / 10;
  const rarity = (it.rarity + 1) as Rarity;
  const base = BASE_NAME[cls][it.slot];
  const name = rarity === 2 ? `${pick(r, RARE_WORDS[0])}${pick(r, RARE_WORDS[1])}, ${base}` : add ? (AFFIX[add].prefix ? `${AFFIX[add].prefix} ${base}` : `${base} ${AFFIX[add].suffix}`) : `Fine ${base}`;
  return { ...it, rarity, name, stats, look: it.slot === "weapon" ? pick(r, WEAPON_LOOKS[cls][rarity]) : undefined };
}

/** One card for each piece the player wears that the forge can still improve. */
export function forgeCards(r: Rng, cls: ClassId, gear: Partial<Record<Slot, Item>>, floorNo: number): Card[] {
  return SLOTS.flatMap((slot) => { const made = gear[slot] ? forgeItem(r, cls, gear[slot]!, floorNo) : null; return made ? [{ kind: "gear" as const, item: made }] : []; });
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
