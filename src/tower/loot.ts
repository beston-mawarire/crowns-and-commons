// Tower Raid: gear, Lesser Blessings and the rewards a cleared room pays. Shared by the server (which rolls
// them) and the browser (which describes them). No browser or server code in here.
//
// Pacing across the whole tower (design document, "What each level adds"): Level 1 shows gear up to
// Rare, Lesser Blessings, and a handful of plain Legendaries. Ability-changing Legendaries, Mythics, elites'
// loot and tag bonuses are held back for Levels 2 and 3, so later floors always have something new.

import { int, pick, type Rng } from "./rng";
import type { ClassId } from "./sim";
import type { Room } from "./floor";

/** "helm" is headwear: it only ever comes as a Legendary or a Mythic (see HELM). */
export type Slot = "weapon" | "offhand" | "armour" | "helm";
/** The three slots ordinary gear is made for. Headwear is not among them: it turns up in place of another Legendary. */
export const SLOTS: Slot[] = ["weapon", "offhand", "armour"];
/** Every slot a player can wear something in. */
export const WORN: Slot[] = ["helm", "weapon", "offhand", "armour"];
/**
 * Headwear. Its Legendaries are ones that used to be weapons, offhands and armour: only those whose power stands on its
 * own (more of a number, or something that happens on a kill, a potion, gold and so on), never one that changes an
 * ability or the basic attack, so nothing worn in the other three slots can clash with it.
 * `share`: how often a Legendary made for another slot comes as headwear instead. `shape`: the picture each one has.
 */
export const HELM = {
  share: 0.22,
  shape: { pride: "crest", opener: "hood", stillwater: "circlet", vampiric: "hood", momentum: "crown", lens: "circlet", hourglass: "cap", manathief: "mask", hoard: "crown", headhunter: "mask", secondbreath: "helm", heraldmark: "circlet", icebreaker: "horned", orbit: "halo", oak: "helm", troll: "cap", stand: "visor", midas: "crown", brewer: "cap", avenger: "visor", band: "horned", gambler: "hat" } as Record<string, string>,
};
/** 0 Common, 1 Magic, 2 Rare, 3 Legendary. */
export type Rarity = 0 | 1 | 2 | 3;
export const RARITY = ["Common", "Magic", "Rare", "Legendary"];

/**
 * Everything gear and Lesser Blessings can change about a player. All are percentages except `mana` and `armour`
 * (flat) and `regen` (% of full health a second). The last seven raise one kind of damage: physical (staffs,
 * arrows, fists, a shield), blade (a sword's edge), bleed, poison, cold, fire and lightning.
 */
export type StatId = "basic" | "ability" | "speed" | "hp" | "mana" | "regen" | "flow" | "haste" | "ease" | "fortune" | "reach"
  | "armour" | "phys" | "blade" | "bleed" | "poison" | "cold" | "fire" | "shock";
export type Stats = Record<StatId, number>;
export const noStats = (): Stats => ({ basic: 0, ability: 0, speed: 0, hp: 0, mana: 0, regen: 0, flow: 0, haste: 0, ease: 0, fortune: 0, reach: 0, armour: 0, phys: 0, blade: 0, bleed: 0, poison: 0, cold: 0, fire: 0, shock: 0 });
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
    case "armour": return `${signed} armour`;
    case "phys": return `${signed}% physical damage`;
    case "blade": return `${signed}% blade damage`;
    case "bleed": return `${signed}% bleed damage`;
    case "poison": return `${signed}% poison damage`;
    case "cold": return `${signed}% cold damage`;
    case "fire": return `${signed}% fire damage`;
    case "shock": return `${signed}% lightning damage`;
  }
}


/** Rolled bonuses: the words they add to an item's name, their value at tiers 1 to 3, and the slots they can appear on. */
const AFFIX: Record<Exclude<StatId, "reach">, { prefix?: string; suffix?: string; tiers: [number, number, number]; slots: Slot[]; cls?: ClassId[] }> = {
  // Armour: worth more on a Crusader's plate than on a Wizard's robe (see ARMOUR_SHARE).
  armour: { prefix: "Sturdy", tiers: [10, 18, 26], slots: ["armour", "offhand", "helm"] },
  // One kind of damage each, and only for the classes that deal it.
  phys: { prefix: "Brutal", tiers: [10, 16, 24], slots: ["weapon", "offhand"], cls: ["crusader", "monk", "ranger"] },
  blade: { prefix: "Keen", tiers: [10, 16, 24], slots: ["weapon", "offhand"], cls: ["crusader"] },
  bleed: { prefix: "Serrated", tiers: [12, 20, 30], slots: ["weapon", "offhand"], cls: ["ranger"] },
  poison: { prefix: "Venomous", tiers: [12, 20, 30], slots: ["weapon", "offhand"], cls: ["ranger"] },
  cold: { prefix: "Frozen", tiers: [10, 16, 24], slots: ["weapon", "offhand"], cls: ["wizard"] },
  fire: { prefix: "Burning", tiers: [10, 16, 24], slots: ["weapon", "offhand"], cls: ["wizard"] },
  shock: { prefix: "Charged", tiers: [10, 16, 24], slots: ["weapon", "offhand"], cls: ["wizard"] },
  basic: { prefix: "Sharp", tiers: [8, 14, 20], slots: ["weapon"] },
  ability: { prefix: "Arcane", tiers: [8, 14, 20], slots: ["weapon", "offhand"] },
  speed: { prefix: "Swift", tiers: [5, 9, 13], slots: ["weapon"] },
  hp: { suffix: "of Vigor", tiers: [10, 18, 26], slots: ["armour", "offhand", "helm"] },
  mana: { suffix: "of the Mind", tiers: [15, 25, 35], slots: ["offhand", "armour", "helm"] },
  regen: { suffix: "of Renewal", tiers: [0.3, 0.6, 1.0], slots: ["armour", "helm"] },
  flow: { suffix: "of Flow", tiers: [15, 25, 35], slots: ["offhand"] },
  haste: { suffix: "of Haste", tiers: [4, 7, 10], slots: ["armour", "helm"] },
  ease: { suffix: "of Ease", tiers: [5, 8, 12], slots: ["offhand", "weapon", "helm"] },
  fortune: { suffix: "of Fortune", tiers: [10, 18, 26], slots: ["weapon", "offhand", "armour", "helm"] },
};

/**
 * How much armour each class gets from gear, as a share of the Crusader's: mail and plate first, a ranger's
 * leather jerkin half of that, a monk's robes a quarter, and a wizard's mantle next to nothing.
 */
export const ARMOUR_SHARE: Record<ClassId, number> = { crusader: 1, monk: 0.25, ranger: 0.5, wizard: 0.12 };
/** The armour every piece of body armour gives a Crusader, at tiers 1 to 3 (other classes get their share), and a Crusader's shield. */
export const ARMOUR_BASE = { armour: [18, 30, 42], shield: [10, 17, 24] };

/** What every item of a slot gives before anything is rolled, at tiers 1 to 3. */
const BASE_STAT: Record<Slot, [StatId, [number, number, number]]> = {
  weapon: ["basic", [4, 7, 10]],
  offhand: ["mana", [8, 14, 20]],
  armour: ["hp", [5, 9, 13]],
  helm: ["hp", [4, 7, 10]],
};

const BASE_NAME: Record<ClassId, Record<Slot, string>> = {
  crusader: { weapon: "Arming Sword", offhand: "Kite Shield", armour: "Chainmail", helm: "Great Helm" },
  monk: { weapon: "Quarterstaff", offhand: "Prayer Beads", armour: "Robes", helm: "Headband" },
  ranger: { weapon: "Longbow", offhand: "Quiver", armour: "Jerkin", helm: "Hood" },
  wizard: { weapon: "Wand", offhand: "Tome", armour: "Mantle", helm: "Pointed Hat" },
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
  | "bounce1" | "bounce2" | "chain" | "split" | "return"
  | "leech" | "secondBreath" | "gambler" | "echoStone" | "band" | "heraldMark" | "momentum" | "charge:roll" | "lightning5" | "explode" | "fireRoll" | "chillRoll" | "frostShatter"
  | "walkingAegis" | "sunDome" | "shieldThrow" | "reprisal" | "hammerDawn" | "execution" | "storedWrath" | "sharedGlory" | "holyWave" | "bashFar" | "bashPull" | "smiteChain" | "smiteGround" | "avatarWaves" | "aegisGuard" | "tauntPulse" | "giant"
  | "thorns" | "wanderSanct" | "martyr" | "thousandPalms" | "phoenixRite" | "staffEchoes" | "ironVigil" | "mendJump" | "palmEcho" | "selfRes" | "healHurts" | "charge:sanctuary"
  | "hydra" | "plague" | "volley" | "deadeye" | "shadowStep" | "barbed" | "snare" | "windRunner" | "trapLine" | "focusEcho" | "focusPin" | "charge:backflip"
  | "star" | "satellites" | "afterimage" | "spite" | "deathbloom" | "dice" | "mindOverMatter" | "timeLoop" | "stormcoat" | "spendthrift" | "haloSmite" | "faultline" | "avatarStorm" | "mendBurst" | "cometPalm" | "bell" | "spiritLink" | "arrowRain" | "mineTraps" | "ballista" | "partingGift" | "frozenOrbit" | "stormstep" | "spellthirst"
  | "rimewalker" | "lightningRod" | "attunedStaff" | "trapBoots" | "venomCaltrops" | "herbalist" | "thunderShield" | "tauntAegis" | "twinSmite" | "oathShield" | "sanctPull" | "echoMend" | "palmLine"
  | "twinFangs" | "fester" | "echoBash" | "breakBash" | "lastLight" | "twinSanct" | "bellows" | "emberheart"
  | "singularity" | "glacialSpike" | "dragonBreath" | "wildfire" | "arcChain" | "overcharge" | "livingEruption" | "twinCraters" | "frostfire" | "meltdown" | "frostNova" | "aftershocks" | "dragIn" | "snowball"
  | "tauntingOath" | "twinPurge" | "purgeBlast" | "rebound" | "harmony" | "smiteMark" | "homing" | "turret" | "aegisReflect" | "blinkSwap" | "orbit" | "chi" | "pogo" | "dualCast" | "zapAllies";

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
  // Those for the second attack.
  twinFangs: { angle: 0.6, speed: 0.8, range: 1.3, share: 0.5 }, fester: { r: 2.5 }, echoBash: { wait: 0.35, r: 2.8, dmg: 0.7, stun: 0.3 }, breakBash: { r: 2.8, half: 1, secs: 5 },
  lastLight: { dmg: 2.5, heal: 0.1 }, twinSanct: { reach: 8, size: 0.6 }, bellows: { per: 0.15, most: 0.9 }, emberheart: 0.1,
  // Those that change the abilities in between.
  rimewalker: 3, lightningRod: { every: 1, dmg: 1.5, stun: 0.3 }, attunedStaff: 1.25, trapBoots: 4, herbalist: { heal: 0.2, beats: 5 },
  thunderShield: { reach: 6, width: 0.9, dmg: 1.2 }, tauntAegis: { reach: 8, secs: 3 }, twinSmite: { wait: 0.5, dmg: 0.6 }, oathShield: 0.25,
  sanctPull: 2, echoMend: { wait: 2, share: 0.5 }, palmLine: 1,
  // The wild ones of December.
  star: { every: 4, rays: 5, reach: 4.5, half: 0.2, dmg: 1.5 }, satellites: { r: 2.2, dmg: 0.4, every: 0.5 }, afterimage: { secs: 1, r: 2.5, dmg: 2.5 },
  spite: 2, deathbloom: { r: 2.5, dmg: 1.6 }, dice: [0.5, 2.8], mindOverMatter: 0.5, stormcoat: { still: 0.5, every: 1, reach: 7, dmg: 1.4 }, spendthrift: 1.4,
  halo: { secs: 6, r: 2.4, every: 0.4, dmg: 0.3 }, faultline: { every: 3, reach: 7, width: 0.8, dmg: 1.5 }, avatarStorm: { reach: 6, dmg: 2 },
  mendBurst: { r: 3, dmg: 3 }, cometPalm: { r: 1.1, secs: 3, dmg: 0.8 }, bell: { r: 4, dmg: 0.6, stun: 0.4 }, spiritLink: 0.6,
  arrowRain: { r: 3, reach: 10, wait: 0.45 }, mineTraps: { r: 2.5, dmg: 1.2 }, ballista: { speed: 0.6, size: 2.2, dmg: 1.4 }, partingGift: { n: 5, fan: 0.22, dmg: 0.7 },
  frozenOrbit: { most: 6, r: 2.4, dmg: 1.6 }, stormstep: { width: 1.2, dmg: 2.5 }, spellthirst: { mana: 4, dmg: 1.8 },
  // The void weapon: a basic attack that lands opens a singularity there, no more often than every `cd` seconds. For `secs`
  // seconds it drags enemies within `r` to its middle, and each is left taking more damage from everything for `weak` seconds.
  singularity: { cd: 5, r: 3.2, secs: 1.5, every: 0.25, pull: 1.4, weak: 6 },
  knock: 1.5, manaKill: { chance: 0.2, mana: 10 }, rollHit: 1.5, potion: { heal: 1.5, fast: 1.3, secs: 3 }, goldHeal: 0.5,
  hoard: { per: 50, cap: 30 }, eliteReset: 10, still: { secs: 1, mult: 1.3 }, avenge: { secs: 6, mult: 1.3 },
  cursedBlade: { mult: 1.4, drain: 1, heal: 5 }, wideSwing: { arc: 1.4, reach: 1.25 }, aegisPlus: { secs: 2, heal: 2 },
  avatarPlus: { mult: 1.5, perKill: 0.5, cap: 5 }, bulwark: 0.8, stunCombo: { push: 3, stun: 0.5 }, scorch: 20, overheal: 30,
  spread: { arrows: 2, dmg: 0.5, angle: 0.2 }, venomStacks: 20, focusFast: 1.4, shatter: 1.5, burnStack: 3,
  chain: 6, split: { n: 3, dmg: 0.4, angle: 0.45, range: 5 }, return: 0.6,
  leech: 3, secondBreath: 5, echoStone: { cd: 0.7, cost: 10 }, band: { per: 8, reach: 6, most: 3 }, momentum: { per: 5, most: 6 },
  lightning5: { every: 5, targets: 3, dmg: 0.6, reach: 6 }, explode: { r: 2, dmg: 0.25 }, fireRoll: { r: 1.3, secs: 2.5, dmg: 0.3 }, rollChill: { r: 1.6, stacks: 2 }, frostShatter: 3,
  walkingAegis: 0.75, hammerDawn: { n: 3, r: 1.6, dmg: 0.4 }, execution: 0.25, storedWrath: { r: 4, mult: 1.5 }, sharedGlory: { taken: 0.5, reach: 6 },
  wave: { speed: 14, range: 6, r: 0.9, dmg: 0.8 }, holyWave: 3, bashFar: { push: 3, stun: 2 }, bashPull: 3, smiteChain: { n: 2, reach: 4, dmg: 0.6 }, smiteGround: { r: 2, secs: 4, dmg: 0.3 },
  aegisGuard: { taken: 0.7, reach: 8 }, tauntPulse: { every: 4, reach: 6, secs: 2 }, giant: 2, shield: { speed: 16, range: 9, r: 0.6, bounces: 3 },
  thorns: 0.6, wanderSanct: 0.7, martyr: { cost: 10, self: 0.2 }, thousandPalms: 4, phoenixRite: { r: 5, dmg: 4, heal: 0.3 }, staffEchoes: 2, ironVigil: { taken: 0.7, secs: 3 }, mendJump: { reach: 8, heal: 0.2 }, healHurts: { reach: 8, dmg: 0.5 },
  hydra: 0.25, plague: { n: 3, reach: 5 }, volley: { n: 5, angle: 0.12, dmg: 0.45 }, deadeye: 0.1, barbed: 8, snare: 1.5, windRunner: 3, trapLine: [2, 3.5, 5], focusEcho: { secs: 1, dmg: 0.5 }, focusPin: 4,
  glacialSpike: 5, dragonBreath: { range: 1.8, half: 0.5 }, wildfire: 3, arcChain: { n: 3, reach: 5, dmg: 0.5 }, overcharge: { secs: 2, width: 2 }, livingEruption: 1.2, twinCraters: { off: 3, r: 0.6, dmg: 0.5 },
  meltdown: 3, frostNova: { r: 3, stacks: 3 }, aftershocks: { n: 3, dmg: 0.4 }, dragIn: 2, snowball: { r: 0.05, dmg: 0.08 },
  tauntingOath: 0.8, twinPurge: { reach: 2, taken: 0.7, secs: 2 }, purgeBlast: { stacks: 3, mult: 3, reach: 8 }, harmony: { secs: 4, mult: 1.3 }, smiteMark: { secs: 6, heal: 2 },
  homing: { turn: 4, reach: 5, cone: 1.0 }, turret: { secs: 5, every: 0.8, reach: 6, dmg: 0.4 }, blinkSwap: { pick: 1.3, reach: 7 }, orbit: { secs: 4, r: 1.6, dmg: 0.3 },
  chi: { hits: 10, most: 3, size: 2 }, pogo: 3, dualCast: 0.6, zapAllies: { speed: 1.3, secs: 2 },
};
/** Rules that stop builds breaking the game: projectiles alive from one cast, healing over time, shields, seconds between uses of a charged ability. */
export const CAPS = { projectiles: 12, healPerSec: 8, shield: 50, chargeGap: 0.5 };

/**
 * The Legendaries. Each belongs to one slot, some to one class, and each carries a tag: its kind, which adds one more line (tagLine).
 * `stats` ones are big numbers; `power` ones add a rule the fight checks for.
 */
export const LEGENDS: { id: string; name: string; slot: Slot; tag: TagId; cls?: ClassId[]; stats?: [StatId, number][]; power?: PowerId; text?: string }[] = [
  { id: "giant", name: "Giant's Edge", slot: "weapon", tag: "Ember", stats: [["basic", 25]] },
  { id: "longarm", name: "The Long Arm", slot: "weapon", tag: "Iron", stats: [["reach", 30]] },
  { id: "pride", name: "Champion's Crest", slot: "helm", tag: "Holy", power: "highHp", text: "Deal 20% more damage while above 90% health" },
  { id: "opener", name: "Ambusher's Hood", slot: "helm", tag: "Storm", power: "opener", text: "Your first hit on an unhurt enemy deals double damage" },
  { id: "well", name: "The Deep Well", slot: "offhand", tag: "Frost", stats: [["mana", 40]] },
  { id: "spring", name: "Springheart", slot: "offhand", tag: "Holy", stats: [["flow", 50]] },
  { id: "lens", name: "Seer's Monocle", slot: "helm", tag: "Ember", stats: [["ability", 20]] },
  { id: "hourglass", name: "Timekeeper's Cap", slot: "helm", tag: "Storm", stats: [["ease", 15]] },
  { id: "oak", name: "Oaken Helm", slot: "helm", tag: "Iron", stats: [["hp", 30]] },
  { id: "troll", name: "Troll-Hide Cap", slot: "helm", tag: "Venom", stats: [["regen", 1]] },
  { id: "wind", name: "Windstride", slot: "armour", tag: "Storm", stats: [["haste", 15]] },
  { id: "stand", name: "Last Stand Helm", slot: "helm", tag: "Holy", power: "lastStand", text: "Once on each floor, a killing blow leaves you on 1 health and untouchable for 2 seconds" },
  { id: "boom", name: "Powderkeg Plate", slot: "armour", tag: "Ember", power: "boom", text: "Enemies you kill explode, hurting others nearby for a fifth of their health" },
  // Any class
  { id: "ram", name: "Ram's Horn", slot: "weapon", tag: "Iron", power: "knock", text: "Your basic attacks knock enemies back" },
  { id: "needle", name: "The Needle", slot: "weapon", tag: "Storm", cls: ["ranger", "wizard"], power: "pierce1", text: "Your arrows and icicles go through one more enemy" },
  { id: "manathief", name: "Manathief Mask", slot: "helm", tag: "Frost", power: "manaKill", text: "Each kill has a 1 in 5 chance to give you 10 mana" },
  { id: "tumbler", name: "Tumbler's Coat", slot: "armour", tag: "Storm", power: "rollHit", text: "Your first attack after a roll deals 50% more damage" },
  { id: "glass", name: "Glass Cannon", slot: "armour", tag: "Ember", stats: [["basic", 60], ["ability", 60], ["hp", -40]] },
  { id: "brewer", name: "Brewer's Cap", slot: "helm", tag: "Venom", power: "potion", text: "Health potions heal half as much again, and you run 30% faster for 3 seconds" },
  { id: "midas", name: "Midas Crown", slot: "helm", tag: "Fortune", power: "goldHeal", text: "Gold you find heals you: 1 health for every 2 gold" },
  { id: "hoard", name: "Hoarder's Crown", slot: "helm", tag: "Fortune", power: "hoard", text: "Deal 1% more damage for every 50 gold you carry, up to 30%" },
  { id: "headhunter", name: "Headhunter's Mask", slot: "helm", tag: "Venom", power: "eliteReset", text: "Killing an elite makes every ability ready again (once every 10 seconds)" },
  { id: "stillwater", name: "Stillwater Circlet", slot: "helm", tag: "Frost", power: "still", text: "After standing still for a second, deal 30% more damage until you move" },
  { id: "avenger", name: "Avenger's Visor", slot: "helm", tag: "Holy", power: "avenge", text: "When a friend goes down, you run and hit 30% harder for 6 seconds" },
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
  // The second wave: powers that change how an ability works.
  { id: "midastouch", name: "Midas Touch", slot: "offhand", tag: "Fortune", stats: [["fortune", 100]] },
  { id: "vampiric", name: "Vampire's Cowl", slot: "helm", tag: "Venom", stats: [["hp", -20]], power: "leech", text: "Your hits heal you for 3% of the damage they do" },
  { id: "secondbreath", name: "Diver's Helm", slot: "helm", tag: "Venom", power: "secondBreath", text: "Drinking a potion takes 5 seconds off every cooldown" },
  { id: "gambler", name: "Gambler's Hat", slot: "helm", tag: "Fortune", power: "gambler", text: "Your chaos orbs turn a chest to dust half as often" },
  { id: "echostone", name: "Echo Stone", slot: "offhand", tag: "Storm", power: "echoStone", text: "Your last ability comes back 30% sooner, but costs 10% of your health to use" },
  { id: "band", name: "Warband Helm", slot: "helm", tag: "Iron", power: "band", text: "Take 8% less damage for each friend close by, up to three" },
  { id: "heraldmark", name: "Herald's Circlet", slot: "helm", tag: "Fortune", power: "heraldMark", text: "A herald's boss chest gives you one more pick, all Legendary" },
  { id: "momentum", name: "Crown of Momentum", slot: "helm", tag: "Storm", power: "momentum", text: "Deal 5% more damage for every 8 enemies the party kills without you being hit, up to six times. A hit resets it" },
  { id: "catsgrace", name: "Cat's Grace", slot: "armour", tag: "Storm", power: "charge:roll", text: "The dodge roll has a second charge" },
  { id: "stormcaller", name: "Stormcaller", slot: "weapon", tag: "Storm", power: "lightning5", text: "Every fifth hit throws lightning at three more enemies for 60%" },
  { id: "blastcap", name: "Blastcap", slot: "weapon", tag: "Ember", power: "explode", text: "Your hits burst, hurting other enemies within 2 metres for a quarter" },
  { id: "cinderboots", name: "Cinder Boots", slot: "armour", tag: "Ember", power: "fireRoll", text: "Your roll leaves fire where you stood" },
  { id: "frostcloak", name: "Rime Cloak", slot: "armour", tag: "Frost", power: "chillRoll", text: "Rolling chills the enemies you roll away from and past" },
  { id: "icebreaker", name: "Icebreaker Helm", slot: "helm", tag: "Frost", power: "frostShatter", text: "A frozen enemy you kill shatters, chilling those within 3 metres" },
  // Crusader
  { id: "walkingbulwark", name: "Walking Bulwark", slot: "offhand", tag: "Iron", cls: ["crusader"], power: "walkingAegis", text: "Aegis moves with you, a little smaller" },
  { id: "sundome", name: "Sun Dome", slot: "offhand", tag: "Holy", cls: ["crusader"], power: "sunDome", text: "Enemies Aegis pushes out take your armour as damage" },
  { id: "shieldthrow", name: "Shield Throw", slot: "offhand", tag: "Iron", cls: ["crusader"], power: "shieldThrow", text: "Shield Bash throws your shield instead: it goes through enemies and bounces off three walls" },
  { id: "reprisal", name: "Reprisal", slot: "armour", tag: "Iron", cls: ["crusader"], power: "reprisal", text: "Blocking a hit makes Shield Bash ready again" },
  { id: "hammerdawn", name: "Hammer of Dawn", slot: "weapon", tag: "Holy", cls: ["crusader"], power: "hammerDawn", text: "Smite calls three more strikes around its target" },
  { id: "execution", name: "Execution Vow", slot: "weapon", tag: "Ember", cls: ["crusader"], power: "execution", text: "Smite kills any enemy but a boss under a quarter health, and is ready again at once" },
  { id: "storedwrath", name: "Stored Wrath", slot: "armour", tag: "Ember", cls: ["crusader"], power: "storedWrath", text: "Damage you shrug off during Justice Avatar is let go as a blast when it ends" },
  { id: "sharedglory", name: "Shared Glory", slot: "armour", tag: "Holy", cls: ["crusader"], power: "sharedGlory", text: "Friends near you take half damage during Justice Avatar" },
  { id: "holywave", name: "Dawnblade", slot: "weapon", tag: "Holy", cls: ["crusader"], power: "holyWave", text: "Every third swing sends out a wave of light that goes through enemies" },
  { id: "bashfar", name: "Battering Ram", slot: "offhand", tag: "Iron", cls: ["crusader"], power: "bashFar", text: "Shield Bash knocks enemies much further and stuns them twice as long" },
  { id: "bashpull", name: "Chain Shield", slot: "offhand", tag: "Storm", cls: ["crusader"], power: "bashPull", text: "Shield Bash pulls enemies to you instead of pushing them away" },
  { id: "smitechain", name: "Forked Judgement", slot: "weapon", tag: "Storm", cls: ["crusader"], power: "smiteChain", text: "Smite also strikes two enemies near its target for 60%" },
  { id: "smiteground", name: "Scorched Verdict", slot: "weapon", tag: "Ember", cls: ["crusader"], power: "smiteGround", text: "Smite leaves burning ground for 4 seconds" },
  { id: "avatarwaves", name: "Sunblade", slot: "weapon", tag: "Holy", cls: ["crusader"], power: "avatarWaves", text: "During Justice Avatar every swing sends out a wave of light" },
  { id: "aegisguard", name: "Warden's Wall", slot: "offhand", tag: "Iron", cls: ["crusader"], power: "aegisGuard", text: "While Aegis stands you take 30% less damage and nearby enemies come for you" },
  { id: "tauntpulse", name: "Challenger's Helm", slot: "armour", tag: "Iron", cls: ["crusader"], power: "tauntPulse", text: "Every 4 seconds, enemies near you are made to attack you" },
  { id: "giant2", name: "Titan's Girdle", slot: "armour", tag: "Iron", cls: ["crusader"], power: "giant", text: "During Justice Avatar your sword reaches twice as far, but you cannot roll" },
  // Monk
  { id: "thorns", name: "Circle of Thorns", slot: "offhand", tag: "Venom", cls: ["monk"], power: "thorns", text: "Each Sanctuary pulse holds the enemies inside still for a moment" },
  { id: "wandersanct", name: "Wandering Sanctuary", slot: "offhand", tag: "Holy", cls: ["monk"], power: "wanderSanct", text: "Sanctuary follows you, a little smaller" },
  { id: "martyr", name: "Martyr's Vow", slot: "offhand", tag: "Holy", cls: ["monk"], power: "martyr", text: "Mend costs 10% of your health instead of mana, and heals you a little when you mend a friend" },
  { id: "thousandpalms", name: "Thousand Palms", slot: "weapon", tag: "Storm", cls: ["monk"], power: "thousandPalms", text: "Every fourth staff swing sends out a shockwave" },
  { id: "phoenixrite", name: "Phoenix Rite", slot: "armour", tag: "Ember", cls: ["monk"], power: "phoenixRite", text: "When you get yourself back up, you explode and heal your friends" },
  { id: "staffechoes", name: "Staff of Echoes", slot: "weapon", tag: "Holy", cls: ["monk"], power: "staffEchoes", text: "Sanctuary pulses two more times" },
  { id: "ironvigil", name: "Iron Vigil", slot: "offhand", tag: "Iron", cls: ["monk"], power: "ironVigil", text: "Whoever you Mend takes 30% less damage for 3 seconds" },
  { id: "mendjump", name: "Twin Mercy", slot: "offhand", tag: "Holy", cls: ["monk"], power: "mendJump", text: "Mend also heals a second friend nearby for half" },
  { id: "palmecho", name: "Afterimage Wraps", slot: "armour", tag: "Storm", cls: ["monk"], power: "palmEcho", text: "Cleansing Palm strikes again a moment later, where the dash began" },
  { id: "selfres", name: "Lotus Heart", slot: "armour", tag: "Holy", cls: ["monk"], power: "selfRes", text: "You can get yourself back up once on every floor" },
  { id: "healhurts", name: "Balance", slot: "offhand", tag: "Ember", cls: ["monk"], power: "healHurts", text: "When you heal someone, the nearest enemy is hurt for half as much" },
  { id: "twinsanct", name: "Twin Shrine", slot: "offhand", tag: "Holy", cls: ["monk"], power: "charge:sanctuary", text: "Sanctuary has a second charge" },
  // Ranger
  { id: "hydra", name: "Hydra Venom", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "hydra", text: "Venom Arrow fires three arrows in a fan" },
  { id: "plague", name: "Plague Arrow", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "plague", text: "A poisoned enemy that dies passes its poison to three others" },
  { id: "volley", name: "Focused Volley", slot: "weapon", tag: "Storm", cls: ["ranger"], power: "volley", text: "Focus Shot splits into five" },
  { id: "deadeye", name: "Deadeye", slot: "weapon", tag: "Iron", cls: ["ranger"], power: "deadeye", text: "Focus Shot hits 10% harder for each enemy it has already gone through" },
  { id: "shadowstep", name: "Shadow Step", slot: "armour", tag: "Venom", cls: ["ranger"], power: "shadowStep", text: "Rolling leaves a spike trap behind" },
  { id: "barbed", name: "Barbed Field", slot: "offhand", tag: "Iron", cls: ["ranger"], power: "barbed", text: "Spike Traps are armed at once, and you can have 8" },
  { id: "snare", name: "Hunter's Snare", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "snare", text: "A Spike Trap holds its victim still for 1.5 seconds" },
  { id: "windrunner", name: "Wind Runner", slot: "armour", tag: "Storm", cls: ["ranger"], power: "windRunner", text: "After Swift Dash, your next three arrows fire twice" },
  { id: "trapline", name: "Trapper's Line", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "trapLine", text: "Spike Traps are thrown in a line of three ahead of you" },
  { id: "focusecho", name: "Echo Bow", slot: "weapon", tag: "Storm", cls: ["ranger"], power: "focusEcho", text: "A fully charged Focus Shot fires again a second later, at half strength" },
  { id: "focuspin", name: "Pinning Shot", slot: "weapon", tag: "Iron", cls: ["ranger"], power: "focusPin", text: "Focus Shot throws what it hits 4 metres back" },
  { id: "twindash", name: "Twin Feathers", slot: "armour", tag: "Storm", cls: ["ranger"], power: "charge:backflip", text: "Swift Dash has a second charge" },
  // Wizard
  { id: "glacialspike", name: "Glacial Spike", slot: "weapon", tag: "Frost", cls: ["wizard"], power: "glacialSpike", text: "Every fifth Icicle freezes at once" },
  { id: "dragonbreath", name: "Dragon's Breath", slot: "offhand", tag: "Ember", cls: ["wizard"], power: "dragonBreath", text: "Flame Thrower is a long, narrow jet" },
  { id: "wildfire", name: "Wildfire", slot: "offhand", tag: "Ember", cls: ["wizard"], power: "wildfire", text: "A burning enemy that dies sets those near it alight" },
  { id: "arcchain", name: "Arc Chain", slot: "offhand", tag: "Storm", cls: ["wizard"], power: "arcChain", text: "Zip Zap jumps on to three more enemies at half strength" },
  { id: "overcharge", name: "Overcharge", slot: "offhand", tag: "Storm", cls: ["wizard"], power: "overcharge", text: "Zip Zap held for 2 seconds becomes twice as wide" },
  { id: "livingeruption", name: "Living Eruption", slot: "offhand", tag: "Ember", cls: ["wizard"], power: "livingEruption", text: "Eruption's lava crawls toward the nearest enemy" },
  { id: "twincraters", name: "Twin Craters", slot: "offhand", tag: "Ember", cls: ["wizard"], power: "twinCraters", text: "Eruption is followed by two smaller blasts beside it" },
  { id: "frostfire", name: "Frostfire", slot: "offhand", tag: "Frost", cls: ["wizard"], power: "frostfire", text: "Flame Thrower also chills" },
  { id: "meltdown", name: "Meltdown", slot: "offhand", tag: "Ember", cls: ["wizard"], power: "meltdown", text: "Flame Thrower does triple damage to frozen enemies" },
  { id: "frostnova", name: "Frost Nova", slot: "armour", tag: "Frost", cls: ["wizard"], power: "frostNova", text: "Blink leaves a burst of frost where you were" },
  { id: "aftershocks", name: "Aftershocks", slot: "offhand", tag: "Ember", cls: ["wizard"], power: "aftershocks", text: "Eruption blasts three more times, a second apart" },
  { id: "dragin", name: "Maw of the Mountain", slot: "offhand", tag: "Iron", cls: ["wizard"], power: "dragIn", text: "Eruption drags enemies toward its middle before it blows" },
  // The last fifteen.
  { id: "tauntingoath", name: "Taunting Oath", slot: "offhand", tag: "Iron", cls: ["crusader"], power: "tauntingOath", text: "Enemies you have made to attack you hit 20% softer" },
  { id: "mirrordome", name: "Mirror Dome", slot: "offhand", tag: "Holy", cls: ["crusader"], power: "aegisReflect", text: "An attack that lands on your Aegis hurts the enemy that made it instead" },
  { id: "markofmercy", name: "Mark of Mercy", slot: "weapon", tag: "Holy", cls: ["crusader"], power: "smiteMark", text: "Smite marks its target for 6 seconds: anyone who hits it is healed a little" },
  { id: "twinpurge", name: "Twin Purge", slot: "armour", tag: "Holy", cls: ["monk"], power: "twinPurge", text: "Cleansing Palm cures twice as far, and those it cures take 30% less damage for 2 seconds" },
  { id: "purgeblast", name: "Purge Blast", slot: "offhand", tag: "Venom", cls: ["monk"], power: "purgeBlast", text: "Poison that Cleansing Palm cures is thrown at the nearest enemy, three times as strong" },
  { id: "chistaff", name: "Chi Staff", slot: "weapon", tag: "Holy", cls: ["monk"], power: "chi", text: "Every ten staff hits builds Chi. With three Chi, your next Sanctuary is free and twice the size" },
  { id: "pogostaff", name: "Pogo Staff", slot: "weapon", tag: "Storm", cls: ["monk"], power: "pogo", text: "The third staff hit vaults you 3 metres forward" },
  { id: "rebound", name: "Rebound", slot: "armour", tag: "Storm", cls: ["ranger"], power: "rebound", text: "Dodging an attack with a roll makes Swift Dash ready again" },
  { id: "seekerbow", name: "Seeker Bow", slot: "weapon", tag: "Venom", cls: ["ranger"], power: "homing", text: "Your arrows curve gently toward enemies" },
  { id: "clockwork", name: "Clockwork Traps", slot: "offhand", tag: "Iron", cls: ["ranger"], power: "turret", text: "Spike Traps are tiny turrets instead: for 5 seconds each one shoots at enemies near it" },
  { id: "harmony", name: "Elemental Harmony", slot: "offhand", tag: "Storm", cls: ["wizard"], power: "harmony", text: "An enemy hit by frost, fire and lightning within 4 seconds takes 30% more damage from you" },
  { id: "trickster", name: "Trickster's Cloak", slot: "armour", tag: "Storm", cls: ["wizard"], power: "blinkSwap", text: "Blink at an enemy to swap places with it" },
  { id: "twinfocus", name: "Twin Focus", slot: "weapon", tag: "Storm", cls: ["wizard"], power: "dualCast", text: "Holding Flame Thrower or Zip Zap casts both at once, each at 60% strength" },
  { id: "galvanize", name: "Galvanize", slot: "offhand", tag: "Storm", cls: ["wizard"], power: "zapAllies", text: "Friends your Zip Zap beam passes through attack 30% faster for 2 seconds" },
  { id: "orbit", name: "Halo of Coins", slot: "helm", tag: "Fortune", power: "orbit", text: "After each kill, coins circle you for 4 seconds and hurt enemies they touch" },
  { id: "snowball", name: "Snowball", slot: "weapon", tag: "Frost", cls: ["wizard"], power: "snowball", text: "Icicle is a snowball that grows and hits harder the further it rolls" },
  { id: "voidweapon", name: "Weapon of the Void", slot: "weapon", tag: "Storm", power: "singularity", text: "Your basic attacks open a singularity that drags enemies in. They take 25% more damage from everything for 6 seconds" },
  // The wild ones of December: each changes how a basic attack or an ability works. Found from the first level on.
  { id: "starforged", name: "Star-Forged", slot: "weapon", tag: "Ember", power: "star", text: "Every fourth basic attack is a star: five blades of light strike out all round you" },
  { id: "orrery", name: "The Orrery", slot: "offhand", tag: "Storm", power: "satellites", text: "Three orbs circle you always and hurt the enemies they touch" },
  { id: "afterimage", name: "Afterimage", slot: "armour", tag: "Storm", power: "afterimage", text: "Your dodge roll leaves a copy of you that bursts a second later" },
  { id: "spitecoat", name: "Spitecoat", slot: "armour", tag: "Iron", power: "spite", text: "An enemy that hits you is hit back at once, twice as hard as your basic attack" },
  { id: "deathbloom", name: "Deathbloom", slot: "weapon", tag: "Venom", power: "deathbloom", text: "Enemies you kill burst and hurt everything near them" },
  { id: "loadeddice", name: "Loaded Dice", slot: "weapon", tag: "Fortune", power: "dice", text: "Every hit you land does anything from half to nearly three times its damage" },
  { id: "mindovermatter", name: "Mind over Matter", slot: "armour", tag: "Frost", power: "mindOverMatter", text: "Half of every hit you take is paid in mana instead, while you have any" },
  { id: "hourglass2", name: "Hourglass of Echoes", slot: "offhand", tag: "Storm", power: "timeLoop", text: "Using your ultimate makes all your other abilities ready at once" },
  { id: "stormcoat", name: "Stormcoat", slot: "armour", tag: "Storm", power: "stormcoat", text: "While you stand still, lightning strikes an enemy near you every second" },
  { id: "spendthrift", name: "Spendthrift", slot: "weapon", tag: "Fortune", power: "spendthrift", text: "Each basic attack spends 1 gold and hits 40% harder. No gold, no bonus" },
  { id: "halo", name: "Halo of Judgement", slot: "offhand", tag: "Holy", cls: ["crusader"], power: "haloSmite", text: "Smite needs no target: three hammers of light circle you for 6 seconds and strike what they touch" },
  { id: "faultline", name: "Faultline", slot: "weapon", tag: "Iron", cls: ["crusader"], power: "faultline", text: "Every third sword swing splits the floor in a line 7 metres long" },
  { id: "wrathmadeflesh", name: "Wrath Made Flesh", slot: "armour", tag: "Holy", cls: ["crusader"], power: "avatarStorm", text: "While Justice Avatar lasts, lightning strikes every enemy near you each second" },
  { id: "font", name: "Overflowing Font", slot: "offhand", tag: "Holy", cls: ["monk"], power: "mendBurst", text: "Mend also bursts: enemies near the one healed are hurt" },
  { id: "cometsandals", name: "Comet Sandals", slot: "armour", tag: "Ember", cls: ["monk"], power: "cometPalm", text: "Cleansing Palm leaves a trail of holy fire behind it" },
  { id: "bellringer", name: "Bell Ringer", slot: "weapon", tag: "Iron", cls: ["monk"], power: "bell", text: "The third staff hit rings like a bell: everything within 4 metres is struck and stunned for a moment" },
  { id: "spiritlink", name: "Spirit Link", slot: "offhand", tag: "Holy", cls: ["monk"], power: "spiritLink", text: "Lifeline heals every other friend too, wherever they are, at 60% strength" },
  { id: "quiverofstorms", name: "Quiver of Storms", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "arrowRain", text: "Venom Arrow is a rain of arrows at your cursor: everything within 3 metres is hit and poisoned" },
  { id: "powderkegs", name: "Powder Kegs", slot: "armour", tag: "Ember", cls: ["ranger"], power: "mineTraps", text: "Spike Traps explode when sprung: everything near takes the blast and burns" },
  { id: "ballista", name: "The Ballista", slot: "weapon", tag: "Iron", cls: ["ranger"], power: "ballista", text: "Your arrows are huge and slow, hit 40% harder and go through everything" },
  { id: "partinggift", name: "Parting Gift", slot: "armour", tag: "Storm", cls: ["ranger"], power: "partingGift", text: "Swift Dash looses a fan of five arrows the way you were facing" },
  { id: "frozenorbit", name: "Frozen Orbit", slot: "weapon", tag: "Frost", cls: ["wizard"], power: "frozenOrbit", text: "Icicles do not fly: up to six circle you, and each bursts on the first enemy it touches, 60% harder" },
  { id: "stormstep", name: "Stormstep", slot: "armour", tag: "Storm", cls: ["wizard"], power: "stormstep", text: "Blink strikes every enemy between where you left and where you land with lightning" },
  { id: "spellthirst", name: "Spellthirst", slot: "weapon", tag: "Frost", cls: ["wizard"], power: "spellthirst", text: "Icicle costs 4 mana and hits 80% harder" },
  // More of December: these change the abilities between the basic attack and the ultimate.
  { id: "rimewalker", name: "Rimewalker", slot: "armour", tag: "Frost", cls: ["wizard"], power: "rimewalker", text: "Blink freezes the enemies near where you left and near where you land" },
  { id: "lightningrod", name: "Lightning Rod", slot: "offhand", tag: "Storm", cls: ["wizard"], power: "lightningRod", text: "While you hold Zip Zap, a bolt from the sky strikes its first target every second and stuns it for a moment" },
  { id: "attunedstaff", name: "Staff of Communion", slot: "weapon", tag: "Storm", cls: ["wizard"], power: "attunedStaff", text: "Whoever your Attunement is on also hits 25% harder with abilities while it lasts" },
  { id: "trapperboots", name: "Trapper's Boots", slot: "armour", tag: "Iron", cls: ["ranger"], power: "trapBoots", text: "You drop a Spike Trap for every 4 metres you walk" },
  { id: "caltroppouch", name: "Viper's Pouch", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "venomCaltrops", text: "Swift Dash's caltrops also poison the enemies that stand in them" },
  { id: "herbalistflask", name: "Herbalist's Flask", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "herbalist", text: "Haste Tonic also cures what ails whoever drinks it and heals them 20% over its time" },
  { id: "thundershield", name: "Thunder Shield", slot: "offhand", tag: "Storm", cls: ["crusader"], power: "thunderShield", text: "Shield Bash sends lightning 6 metres straight on from the blow" },
  { id: "bulwarkbanner", name: "Bulwark Banner", slot: "armour", tag: "Iron", cls: ["crusader"], power: "tauntAegis", text: "Raising an Aegis makes every enemy within 8 metres attack you for 3 seconds" },
  { id: "twinhammer", name: "Twinhammer", slot: "weapon", tag: "Holy", cls: ["crusader"], power: "twinSmite", text: "Smite strikes twice: the second blow lands half a second later for 60%" },
  { id: "oathshield", name: "Oathkeeper", slot: "offhand", tag: "Holy", cls: ["crusader"], power: "oathShield", text: "Guardian's Blessing also gives a shield worth 25% of their health" },
  { id: "hallowedground", name: "Hallowed Ground", slot: "armour", tag: "Holy", cls: ["monk"], power: "sanctPull", text: "Each pulse of Sanctuary drags the enemies in it toward its middle" },
  { id: "echoingmend", name: "Echoing Mend", slot: "offhand", tag: "Holy", cls: ["monk"], power: "echoMend", text: "Mend heals again 2 seconds later, for half as much" },
  { id: "galepalm", name: "Palm of the Gale", slot: "weapon", tag: "Storm", cls: ["monk"], power: "palmLine", text: "Cleansing Palm strikes every enemy along the dash, not only where it lands" },
  // For the second attack of each class (the right mouse button).
  { id: "twinfangs", name: "Twin Fangs", slot: "offhand", tag: "Venom", cls: ["ranger"], power: "twinFangs", text: "A Venom Arrow lets fly two more that seek out enemies and poison for half as much" },
  { id: "festerbow", name: "Festering Bow", slot: "weapon", tag: "Venom", cls: ["ranger"], power: "fester", text: "A Venom Arrow that hits a poisoned enemy bursts it: all the poison left in it at once, on everything near" },
  { id: "echoguard", name: "Echo Guard", slot: "armour", tag: "Iron", cls: ["crusader"], power: "echoBash", text: "Shield Bash strikes again a moment later, all the way round you" },
  { id: "shieldbreaker", name: "Shieldbreaker", slot: "weapon", tag: "Iron", cls: ["crusader"], power: "breakBash", text: "Enemies struck by Shield Bash take 25% more damage from everything for 5 seconds" },
  { id: "bloomstaff", name: "Staff of Last Light", slot: "weapon", tag: "Holy", cls: ["monk"], power: "lastLight", text: "When a Sanctuary ends it bursts: enemies in it are struck hard and friends in it healed 10%" },
  { id: "twincircles", name: "Twin Circles", slot: "offhand", tag: "Holy", cls: ["monk"], power: "twinSanct", text: "A second, smaller Sanctuary is laid at your cursor" },
  { id: "bellows", name: "The Bellows", slot: "offhand", tag: "Ember", cls: ["wizard"], power: "bellows", text: "The longer you hold Flame Thrower, the hotter it burns: up to 90% more" },
  { id: "emberheart", name: "Emberheart", slot: "armour", tag: "Ember", cls: ["wizard"], power: "emberheart", text: "Flame Thrower heals you for a tenth of the damage it does" },
];

export interface Item {
  slot: Slot;
  rarity: Rarity;
  name: string;
  stats: [StatId, number][];
  /** A Legendary's id in LEGENDS. */
  legend?: string;
  /** A Mythic is a Legendary with a second power: the id of that second Legendary. */
  legend2?: string;
  /** A weapon style: this weapon makes its wearer's basic attack in a different way (see ARTS). */
  art?: ArtId;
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

// ---------------------------------------------------------------- weapon styles

/**
 * Weapon styles. A Rare weapon may be a particular kind of weapon (a rapier, a longbow, a forked wand) that makes its
 * wearer's basic attack in a different way. Four for each class. Armoury chests offer a choice of three; one Rare
 * weapon in four found anywhere else has one. Legendary weapons have powers of their own and no style.
 */
export type ArtId = "rapier" | "greatsword" | "twinblades" | "windblade" | "spear" | "whirl" | "sticks" | "maul" | "fanbow" | "longbow" | "repeater" | "twinbow" | "triwand" | "glacier" | "needle" | "orb";
/**
 * What each style does. `cd` multiplies the time between basic attacks and `dmg` the damage of each hit or shot.
 * The rest is the style's own: `half` an arc's half-angle in radians, `reach` times the usual reach, `push` metres of
 * knockback, `delay` seconds before a lunge of `lunge` metres that is `width` wide to each side, `gap` seconds to a
 * second slash, `wave` the damage of a thrown slash as a share of the swing, `slam` the Maul's third hit, `n` shots
 * `angle` radians apart or `side` metres apart, `speed`, `range` and `r` times a shot's own, `pierce` more enemies it
 * goes through, `freeze` the chance it freezes what it hits.
 */
export const ARTS: Record<ArtId, {
  cls: ClassId; name: string; look?: string; cd: number; dmg: number; text: string;
  half?: number; reach?: number; push?: number; delay?: number; lunge?: number; width?: number; gap?: number; wave?: number;
  slam?: { r: number; dmg: number; push: number };
  n?: number; angle?: number; side?: number; speed?: number; range?: number; r?: number; pierce?: number; freeze?: number;
}> = {
  rapier: { cls: "crusader", name: "Rapier", look: "weapon_duel_sword", cd: 1.5, dmg: 1.3, delay: 0.2, lunge: 3, width: 0.9, push: 1.5, text: "Your basic attack is a lunge: after a moment you dash 3 metres toward your cursor, hitting and knocking back everything in your path." },
  greatsword: { cls: "crusader", name: "Greatsword", look: "weapon_anime_sword", cd: 1.5, dmg: 1.35, half: 1.75, reach: 1.25, text: "Your basic attack is a slow, heavy sweep: a much wider arc, more reach and more damage." },
  twinblades: { cls: "crusader", name: "Twin Blades", look: "weapon_katana", cd: 1, dmg: 0.62, gap: 0.14, text: "Your basic attack is two quick slashes, one after the other." },
  windblade: { cls: "crusader", name: "Windblade", look: "weapon_red_gem_sword", cd: 1.15, dmg: 0.8, wave: 0.7, text: "Each swing also throws its slash forward toward your cursor, through every enemy in its way." },
  spear: { cls: "monk", name: "Spear", look: "weapon_spear", cd: 1.2, dmg: 1.15, half: 0.3, reach: 1.45, push: 1.2, text: "Your basic attack is a long, narrow thrust that knocks back everything it hits." },
  whirl: { cls: "monk", name: "Whirling Staff", look: "weapon_baton_with_spikes", cd: 1, dmg: 0.8, half: Math.PI, reach: 0.9, text: "Your basic attack spins the staff all the way round you, hitting everything near." },
  sticks: { cls: "monk", name: "Twin Sticks", look: "weapon_mace", cd: 0.7, dmg: 0.75, text: "Your basic attacks come much faster and each hits a little softer." },
  maul: { cls: "monk", name: "Maul", look: "weapon_big_hammer", cd: 1.15, dmg: 1, slam: { r: 2.6, dmg: 1.4, push: 1.5 }, text: "Every third basic attack is a slam that strikes everything around you and throws it back." },
  fanbow: { cls: "ranger", name: "Fan Bow", cd: 1.7, dmg: 0.5, n: 4, angle: 0.18, text: "Your basic attack fires four arrows in a fan, more slowly." },
  longbow: { cls: "ranger", name: "Longbow", cd: 1.9, dmg: 2.1, speed: 1.4, range: 1.4, pierce: 1, text: "Your basic attack is a slow, heavy arrow: it flies further, hits about twice as hard and goes through one enemy." },
  repeater: { cls: "ranger", name: "Repeater", cd: 0.6, dmg: 0.62, text: "Your basic attacks come much faster and each hits softer." },
  twinbow: { cls: "ranger", name: "Twin Bow", cd: 1.1, dmg: 0.6, n: 2, side: 0.35, text: "Your basic attack fires two arrows side by side." },
  triwand: { cls: "wizard", name: "Forked Wand", cd: 1.3, dmg: 0.5, n: 3, angle: 0.2, text: "Your basic attack fires three icicles in a fan." },
  glacier: { cls: "wizard", name: "Glacier Staff", cd: 2.2, dmg: 2.6, speed: 0.8, r: 2, freeze: 0.4, text: "Your basic attack is a slow, much bigger icicle that hits far harder and has a 40% chance to freeze what it hits." },
  needle: { cls: "wizard", name: "Needle Wand", cd: 0.6, dmg: 0.6, text: "Your basic attacks come much faster and each hits softer." },
  orb: { cls: "wizard", name: "Orb Staff", cd: 1.5, dmg: 0.85, speed: 0.45, r: 1.6, pierce: 99, text: "Your basic attack is a slow orb of frost that rolls through every enemy in its path, chilling them all." },
};
export const ART_IDS = Object.keys(ARTS) as ArtId[];
/** The style a player's weapon gives them, if it has one and is a weapon of their own class. */
export const artOf = (cls: ClassId, weapon: Item | undefined): ArtId | undefined => (weapon?.art && ARTS[weapon.art].cls === cls ? weapon.art : undefined);
/** How often a Rare weapon found in an ordinary chest or shop has a style. */
export const ART_CHANCE = 0.25;
/** Make a weapon one of a style: it takes the style's name and picture. */
export function withArt(r: Rng, it: Item, art: ArtId): Item {
  return { ...it, art, name: `${pick(r, RARE_WORDS[0])}${pick(r, RARE_WORDS[1])}, ${ARTS[art].name}`, look: ARTS[art].look ?? it.look };
}
/** An armoury chest's offer: three Rare weapons for this class, each of a different style. You choose one. */
export function armsCards(r: Rng, cls: ClassId, floorNo: number): Card[] {
  const pool = ART_IDS.filter((a) => ARTS[a].cls === cls);
  return [0, 1, 2].map(() => ({ kind: "gear" as const, item: withArt(r, makeItem(r, cls, "weapon", 2, floorNo, true), pool.splice(int(r, 0, pool.length - 1), 1)[0]) }));
}

/** The lines on an item's card. */
export function itemLines(it: Item): string[] {
  const lines = it.stats.map(([s, v]) => statLine(s, v));
  if (it.art) lines.push(ARTS[it.art].text);
  const lg = it.legend ? LEGENDS.find((l) => l.id === it.legend) : null;
  if (lg?.text) lines.push(lg.text);
  const second = it.legend2 ? LEGENDS.find((l) => l.id === it.legend2) : null;
  if (second?.text) lines.push(second.text);
  if (lg) lines.push(tagLine(lg.tag));
  return lines;
}

/**
 * What a Legendary's kind adds, as a line on its card. There are no sets any more: every Legendary simply carries
 * what two pieces of its old set used to give (TAGS), whatever else is worn.
 */
export function tagLine(tag: TagId): string {
  const t = TAGS[tag];
  return t.stat === "regen" ? `Heals ${t.two}% of your health a second` : statLine(t.stat, t.two);
}
/**
 * The level of the tower a Legendary first turns up on, so later levels still have something new to show.
 * Level 1: big numbers and simple rules. Level 2: powers that change how an ability works, and arrows and
 * icicles that bounce, jump, split and return. Level 3: the fifteen strangest.
 */
export function legendLevel(id: string): number {
  if (WILD_DECEMBER.includes(id) || WILD_ABILITY.includes(id)) return 1;
  const i = LEGENDS.findIndex((l) => l.id === id);
  const wild = LEGENDS.findIndex((l) => l.id === "tauntingoath"), second = LEGENDS.findIndex((l) => l.id === "midastouch");
  if (i >= wild && i < wild + 15) return 3;
  if (i >= second || ["pinball", "chainshot", "splinter", "boomerang", "shardstorm", "hailstone", "ricochet"].includes(id)) return 2;
  return 1;
}
/** The Legendaries added in December 2026: each bends a basic attack or an ability, and all of them turn up from the first level. */
export const WILD_DECEMBER = ["starforged", "orrery", "afterimage", "spitecoat", "deathbloom", "loadeddice", "mindovermatter", "hourglass2", "stormcoat", "spendthrift", "halo", "faultline", "wrathmadeflesh", "font", "cometsandals", "bellringer", "spiritlink", "quiverofstorms", "powderkegs", "ballista", "partinggift", "frozenorbit", "stormstep", "spellthirst"];
/** More Legendaries of December 2026: each changes one of a class's abilities other than its basic attack and its ultimate. From the first level. */
export const WILD_ABILITY = ["rimewalker", "lightningrod", "attunedstaff", "trapperboots", "caltroppouch", "herbalistflask", "thundershield", "bulwarkbanner", "twinhammer", "oathshield", "hallowedground", "echoingmend", "galepalm", "twinfangs", "festerbow", "echoguard", "shieldbreaker", "bloomstaff", "twincircles", "bellows", "emberheart"];
/** The tag of a piece of gear, if it is a Legendary. */
export const tagOf = (it: Item | undefined): TagId | undefined => (it?.legend ? LEGENDS.find((l) => l.id === it.legend)?.tag : undefined);
/** What each worn Legendary adds by its kind: one line apiece. (Once these were set bonuses that needed matching pieces.) */
export function tagBonuses(gear: Partial<Record<Slot, Item>>): { tag: TagId; n: number; stat: StatId; v: number }[] {
  const out: { tag: TagId; n: number; stat: StatId; v: number }[] = [];
  for (const it of Object.values(gear)) { const t = tagOf(it); if (t) out.push({ tag: t, n: 1, stat: TAGS[t].stat, v: TAGS[t].two }); }
  return out;
}

/** Tier 1 on floors 1 and 2 of a level, tier 2 on floors 3 and 4, tier 3 on the boss floor. */
export const tierOf = (floorNo: number) => { const inLevel = ((floorNo - 1) % 5) + 1; return inLevel >= 5 ? 2 : inLevel >= 3 ? 1 : 0; };

/** Chances of Common, Magic, Rare and Legendary gear on floors 1 to 5 of Level 1. */
const RARITY_WEIGHTS = [[45, 38, 17, 0], [35, 38, 24.4, 2.6], [28, 36, 31.6, 4.4], [22, 34, 38.7, 5.3], [15, 32, 46, 7]];

export function rollRarity(r: Rng, floorNo: number, atLeast: Rarity = 0): Rarity {
  // Odds improve up each level's five floors, and each level starts two steps better than the one before.
  const w = RARITY_WEIGHTS[Math.min(4, ((floorNo - 1) % 5) + 2 * Math.floor((floorNo - 1) / 5))];
  let roll = r() * 100;
  let out: Rarity = 0;
  for (let i = 0; i < 4; i++) { roll -= w[i]; if (roll <= 0) { out = i as Rarity; break; } }
  return Math.max(out, atLeast) as Rarity;
}

/** Make one item for a class. Values vary a little around their tier. */
/** The weapon the Voidnapper leaves. It is never found any other way. */
export const VOID_WEAPON = "voidweapon";
const VOID_NAMES: Record<ClassId, string> = { crusader: "Edge of the Void", monk: "Staff of the Void", ranger: "Bow of the Void", wizard: "Wand of the Void" };
/** A void weapon for this class: a Legendary's numbers, and the singularity. */
export function voidWeapon(r: Rng, cls: ClassId, floorNo: number): Item {
  const it = makeItem(r, cls, "weapon", 3, floorNo, true);
  return { ...it, legend: VOID_WEAPON, name: VOID_NAMES[cls] };
}
/** A Legendary's rolled lines are this many times a Rare's. */
export const LEGEND_AFFIX = 1.35;
export function makeItem(r: Rng, cls: ClassId, slot: Slot, rarity: Rarity, floorNo: number, plain = false): Item {
  // A Legendary now and then comes as headwear in place of the slot it was made for.
  // (Not when the caller needs this very slot: `plain`.)
  if (rarity === 3 && slot !== "helm" && !plain && r() < HELM.share) slot = "helm";
  const tier = tierOf(floorNo);
  const vary = (v: number) => Math.round(v * (0.88 + r() * 0.24) * 10) / 10;
  const [baseStat, baseTiers] = BASE_STAT[slot];
  const stats: [StatId, number][] = [[baseStat, baseTiers[tier]]];
  // Body armour always carries armour; so does a Crusader's shield. How much depends on who wears it.
  const worth = (v: number) => Math.max(1, Math.round(v * ARMOUR_SHARE[cls]));
  if (slot === "armour") stats.push(["armour", worth(ARMOUR_BASE.armour[tier])]);
  else if (slot === "offhand" && cls === "crusader") stats.push(["armour", ARMOUR_BASE.shield[tier]]);
  const options = (Object.keys(AFFIX) as (keyof typeof AFFIX)[]).filter((s) => AFFIX[s].slots.includes(slot) && (!AFFIX[s].cls || AFFIX[s].cls!.includes(cls)));
  // A Legendary has as many extra lines as a Rare, each a good deal bigger (LEGEND_AFFIX), on top of its own power or numbers.
  const count = rarity === 0 ? 0 : rarity === 1 ? int(r, 1, 2) : 3, big = rarity === 3 ? LEGEND_AFFIX : 1;
  const chosen: (keyof typeof AFFIX)[] = [];
  while (chosen.length < count && options.length) chosen.push(options.splice(int(r, 0, options.length - 1), 1)[0]);
  for (const s of chosen) {
    const v = s === "armour" ? worth(vary(AFFIX[s].tiers[tier] * big)) : vary(AFFIX[s].tiers[tier] * big);
    const same = stats.find((x) => x[0] === s);
    if (same) same[1] = Math.round((same[1] + v) * 10) / 10; else stats.push([s, v]);
  }
  const base = BASE_NAME[cls][slot];
  let name = base, legend: string | undefined;
  if (rarity === 3) {
    // New kinds of Legendary keep turning up as the tower goes on: see legendLevel.
    const level = Math.floor((floorNo - 1) / 5) + 1;
    const lg = pick(r, LEGENDS.filter((l) => l.id !== VOID_WEAPON && l.slot === slot && (!l.cls || l.cls.includes(cls)) && legendLevel(l.id) <= level));
    legend = lg.id; name = lg.name;
    for (const [k, v] of lg.stats ?? []) { const same = stats.find((x) => x[0] === k); if (same) same[1] = Math.round((same[1] + v) * 10) / 10; else stats.push([k, v]); }
  } else if (rarity === 2) name = `${pick(r, RARE_WORDS[0])}${pick(r, RARE_WORDS[1])}, ${base}`;
  else if (rarity === 1) {
    const pre = chosen.map((s) => AFFIX[s].prefix).find(Boolean), suf = chosen.map((s) => AFFIX[s].suffix).find(Boolean);
    name = `${pre ? pre + " " : ""}${base}${suf ? " " + suf : ""}`;
  }
  const made: Item = { slot, rarity, name, stats, legend, look: slot === "weapon" ? pick(r, WEAPON_LOOKS[cls][rarity]) : undefined };
  // One Rare weapon in four is a weapon of some style. (`plain` is for callers that give it a style themselves.)
  if (!plain && slot === "weapon" && rarity === 2 && r() < ART_CHANCE) { const mine = ART_IDS.filter((a) => ARTS[a].cls === cls); return withArt(r, made, pick(r, mine)); }
  return made;
}

/** A number from 0 to 999 made from an item's name: the same weapon always gets the same colour, glow and crystal. */
export function styleOf(it: Item): number {
  let h = 2166136261;
  for (let i = 0; i < it.name.length; i++) h = Math.imul(h ^ it.name.charCodeAt(i), 16777619) >>> 0;
  return h % 1000;
}
/** How a weapon looks to everyone: its picture, its rarity and its style number, as "picture|rarity|style". Empty for no weapon. */
export const lookOf = (it: Item | undefined): string => (it ? `${it.look ?? ""}|${it.rarity}|${styleOf(it)}` : "");
/** How all three worn pieces look to everyone: weapon, offhand and armour, as "look~look~look". */
export const looksOf = (gear: Partial<Record<Slot, Item>>): string => `${lookOf(gear.weapon)}~${lookOf(gear.offhand)}~${lookOf(gear.armour)}`;

/** Gold an item you replace turns into. */
export const scrapGold = (it: Item) => 5 + it.rarity * 6;
/** What a peddler or the merchant pays for a piece: more than scrapping it yourself. */
export const sellGold = (it: Item) => scrapGold(it) * 3;

/** Lesser Blessings: boons that last the run and need no slot. A player holds at most six. */
export const SIGIL_MAX = 6;
export const SIGILS: { id: string; name: string; stat: StatId; v: number }[] = [
  { id: "edge", name: "Lesser Blessing of the Edge", stat: "basic", v: 10 },
  { id: "focus", name: "Lesser Blessing of Focus", stat: "ability", v: 10 },
  { id: "tempo", name: "Lesser Blessing of Tempo", stat: "speed", v: 7 },
  { id: "vigor", name: "Lesser Blessing of Vigor", stat: "hp", v: 12 },
  { id: "mind", name: "Lesser Blessing of the Mind", stat: "mana", v: 20 },
  { id: "renewal", name: "Lesser Blessing of Renewal", stat: "regen", v: 0.4 },
  { id: "flow", name: "Lesser Blessing of Flow", stat: "flow", v: 20 },
  { id: "haste", name: "Lesser Blessing of Haste", stat: "haste", v: 6 },
  { id: "ease", name: "Lesser Blessing of Ease", stat: "ease", v: 6 },
  { id: "fortune", name: "Lesser Blessing of Fortune", stat: "fortune", v: 20 },
];

/** What the chest in a cleared room holds, shown on the room's door before anyone walks in. Most rooms have no chest. */
export type RewardKind = "gear" | "sigil" | "gold" | "mystery" | "boss" | "champion" | "forge" | "arms";
export const REWARD_NAME: Record<RewardKind, string> = { gear: "A gear chest", sigil: "A Lesser Blessing chest", gold: "Gold", mystery: "A mystery chest", boss: "The boss's hoard", champion: "A champion's chest", forge: "A forge chest", arms: "An armoury chest" };
/** The colour of each kind of chest. */
export const CHEST_COLOUR: Record<string, string> = { lesser: "#8a5a2b", gear: "#3a6fd8", sigil: "#8e4fd0", mystery: "#3f9d5a", champion: "#c23b3b", boss: "#f2b33d", forge: "#e8742c", arms: "#ff5fa8", gold: "#8a5a2b", secret: "#159a9a" };

export type Card = { kind: "gear"; item: Item } | { kind: "sigil"; id: string } | { kind: "up"; up: UpId } | { kind: "reforge"; id: ReforgeId };

/**
 * Reforges: what the forge does to your basic attack, for the rest of the run. They are not weapons: they stay when
 * you change weapon, they add to whatever your weapon's style and your Legendaries already do, and most can be taken
 * more than once (`max` times). `for` says whose basic attack: one that is shot (Ranger, Wizard) or one that is swung
 * (Crusader, Monk). The numbers are for each time it is taken.
 */
export const REFORGES = {
  multi: { for: "shot", max: 3, name: "Extra Shot", text: "Your basic attack looses one more shot. All its shots hit 20% softer.", extra: 1, dmg: 0.8, angle: 0.16 },
  pierce: { for: "shot", max: 3, name: "Piercing", text: "Your basic shots go through one more enemy.", n: 1 },
  bounce: { for: "shot", max: 3, name: "Ricochet", text: "Your basic shots bounce off one more wall.", n: 1 },
  chain: { for: "shot", max: 2, name: "Chaining", text: "Your basic shots jump to one more enemy near the one they hit.", n: 1 },
  split: { for: "shot", max: 1, name: "Splitting", text: "Your basic shots split in two when they first hit." },
  ret: { for: "shot", max: 1, name: "Returning", text: "Your basic shots fly back to you, hitting again on the way." },
  heavy: { for: "shot", max: 3, name: "Heavy Shot", text: "Your basic shots are a quarter bigger and hit 10% harder.", size: 0.25, dmg: 0.1 },
  swift: { for: "shot", max: 3, name: "Swift Shot", text: "Your basic shots fly 20% faster and further.", by: 0.2 },
  burst: { for: "shot", max: 3, name: "Bursting", text: "Your basic shots burst where they hit: 30% of their damage to every other enemy close by.", r: 1.6, dmg: 0.3 },
  arc: { for: "melee", max: 3, name: "Wide Arc", text: "Your basic attack sweeps a fifth wider.", by: 0.2 },
  reach: { for: "melee", max: 3, name: "Long Reach", text: "Your basic attack reaches 15% further.", by: 0.15 },
  echo: { for: "melee", max: 3, name: "Echo Strike", text: "A moment after each basic attack, it strikes again at 35% strength.", dmg: 0.35, gap: 0.16 },
  wave: { for: "melee", max: 3, name: "Shockwave", text: "Each basic attack throws a wave forward at 30% strength, through every enemy in its way.", dmg: 0.3 },
  knock: { for: "melee", max: 2, name: "Driving Blow", text: "Your basic attacks knock enemies back.", push: 0.8 },
  rend: { for: "melee", max: 3, name: "Rending", text: "Your basic attacks make enemies bleed for a quarter of the blow.", dmg: 0.25 },
  clap: { for: "melee", max: 3, name: "Thunderclap", text: "Every third basic attack also strikes everything around you at 60% strength.", r: 2.4, dmg: 0.6, every: 3 },
} as const;
export type ReforgeId = keyof typeof REFORGES;
export const REFORGE_IDS = Object.keys(REFORGES) as ReforgeId[];
export type Forges = Partial<Record<ReforgeId, number>>;
/** Is this class's basic attack shot or swung? */
export const basicKind = (cls: ClassId): "shot" | "melee" => (cls === "ranger" || cls === "wizard" ? "shot" : "melee");
/** Three reforges to choose from at the forge: ones this class can use and has not taken as often as it may. Fewer when few are left. */
export function reforgeCards(r: Rng, cls: ClassId, have: Forges): Card[] {
  const open = REFORGE_IDS.filter((id) => REFORGES[id].for === basicKind(cls) && (have[id] ?? 0) < REFORGES[id].max);
  const out: Card[] = [];
  while (out.length < 3 && open.length) out.push({ kind: "reforge", id: open.splice(Math.floor(r() * open.length), 1)[0] });
  return out;
}
/** A reward waiting for its owner to choose: one of the cards, or the gold. `chest` is the chest it came from. */
export interface Pending { id: number; what: "gear" | "sigil" | "forge" | "level" | "arms"; cards: Card[]; gold: number; chest?: number; all?: boolean; title?: string }

// ---------------------------------------------------------------- keys and orbs

/** What a chaos orb can do to a chest of gear. Chances add up to 1. */
export type ChaosId = "dust" | "ascend" | "bounty" | "touched" | "jackpot";
export const CHAOS: { id: ChaosId; chance: number; name: string; text: string }[] = [
  { id: "dust", chance: 0.25, name: "Dust", text: "The chest is empty." },
  { id: "ascend", chance: 0.35, name: "Ascend", text: "Everything inside is one rarity better." },
  { id: "bounty", chance: 0.2, name: "Bounty", text: "One more piece of gear inside, and more gold." },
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
export const HERALD = { hp: 1.6, gap: 0.85, legendary: 0.8, xp: 45 };
/** How often a locked secret chest is in the reward room behind a boss (by level), and in a floor's small chest room. */
export const SECRET_CHANCE = { boss: [0.5, 0.6, 0.7], room: 0.25 };

// ---------------------------------------------------------------- levels

/** The three ways a level makes your abilities better. Basic attacks are not abilities. */
export type UpId = "area" | "cd" | "dur";
export const UPS: Record<UpId, { name: string; text: string }> = {
  area: { name: "Wider Spells", text: "Your abilities cover 10% more ground." },
  cd: { name: "Quicker Spells", text: "Your abilities recharge 10% faster." },
  dur: { name: "Longer Spells", text: "Abilities that last, last 10% longer." },
};
/** What one upgrade from the Mystic adds, in percent. */
export const UP_STEP = 10;
/** The party starts at level 1 and can reach this level: twelve level-ups in a full run of three levels. */
export const LEVEL_MAX = 13;
/** Experience the party needs to leave this level. A fight room is worth about 10, a boss 30. */
export const xpNeed = (level: number) => 40 + 4 * (level - 1);
/** Experience for clearing a fight room (shared out over its enemies), a champion's room, and a boss. */
export const XP = { room: 10, champion: 15, boss: 30 };

// ---------------------------------------------------------------- shrines and slot machines

/** Enchantments (called blessings in the code): buffs from shrines and slot machines that wear off after a few fights. */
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
/** One thing a shrine offers: a pick of Lesser Blessings or a blessing, paid in gold or in a share of your health. */
export interface Offer { what: "sigil" | BlessId; pay: "gold" | "blood"; price: number }
/** Shrine prices before the floor's 10% a floor: a Lesser Blessing, a blessing; and the share of health a blood price takes. */
export const SHRINE_PRICE = { sigil: 70, bless: 30, blood: 15 };
const dearer = (base: number, floorNo: number) => Math.round(base * (1 + 0.1 * (floorNo - 1)));
/**
 * What one shrine offers. Every shrine is different: three offerings, about half the time one of them
 * is a pick of Lesser Blessings, the rest are blessings, and each blessing asks for gold or for blood.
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
  // Three of a kind comes up a little over one spin in four.
  { id: "none", chance: 0.5 },
  { id: "some", chance: 0.22, gold: 0.75 },
  { id: "double", chance: 0.1, gold: 2, reel: 0 },
  { id: "health", chance: 0.06, reel: 1 },
  { id: "mana", chance: 0.05, reel: 2 },
  { id: "blessing", chance: 0.045, reel: 3 },
  { id: "jackpot", chance: 0.017, gold: 12, reel: 6 },
  { id: "sigil", chance: 0.008, reel: 4 },
];
/**
 * The royal machine: a dearer slot machine (ROYAL.price spins' worth a pull) that stands in place of the plain one on
 * some floors. It pays gold less often, but three sigils is a pick of Rare gear or better, and three skulls, much
 * rarer, is a pick of Legendary gear. Chances add up to 1.
 */
export const ROYAL = { price: 4, chance: 0.35 };
export const ROYAL_WINS: { id: "none" | "some" | "double" | "jackpot" | "rare" | "legend"; chance: number; gold?: number; reel?: number }[] = [
  { id: "none", chance: 0.6 },
  { id: "some", chance: 0.2, gold: 0.75 },
  { id: "double", chance: 0.1, gold: 2, reel: 0 },
  { id: "rare", chance: 0.045, reel: 4 },
  { id: "jackpot", chance: 0.04, gold: 12, reel: 6 },
  { id: "legend", chance: 0.015, reel: 5 },
];

/** Ways a fight room can differ, shown on its door. */
export type RoomMod =
  | "frenzy" | "swarm" | "stampede" | "vanguard" | "third" | "volatile"
  | "nest" | "ambush" | "rush" | "spikes" | "dark" | "bounty" | "thief" | "ring" | "hold" | "portals" | "ward" | "cursed" | "challenge";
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
  challenge: ["Challenge Room", "Three waves, each led by an elite. Win for a rich chest."],
};
/** The first floor each modifier can appear on, so new kinds of room keep turning up as the run goes on. */
export const MOD_FROM: Record<RoomMod, number> = {
  // From the first floor: twists that change the fight without asking much new of the players.
  frenzy: 1, swarm: 1, stampede: 1, third: 1, volatile: 1, nest: 1, ambush: 1, spikes: 1, dark: 1, rush: 1, bounty: 1,
  // From the second: elites, and the ones with a choice or an objective.
  vanguard: 2, cursed: 2, thief: 2, ring: 2, hold: 2,
  portals: 3, challenge: 3, ward: 4,
};
/** How often a fight room has a modifier: on the first floor, and on every floor after. */
export const MOD_CHANCE = [0.35, 0.5];
/** Modifiers that bring their own chest, so they only go in rooms with no chest promised. */
const OWN_CHEST: RoomMod[] = ["rush", "ward", "cursed", "challenge"];
/** Modifiers that must be a choice, so they only go in a room off the main path. */
const BY_CHOICE: RoomMod[] = ["cursed", "challenge"];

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
export type EliteTrait = "swift" | "shielded" | "molten" | "splitting" | "stunning" | "snaring" | "hexing" | "rending";
export const ELITE_TRAITS: EliteTrait[] = ["swift", "shielded", "molten", "splitting", "stunning", "snaring", "hexing", "rending"];

/** How often a floor past the second has an armoury chest. */
export const ARMS_CHANCE = 0.35;
export interface FightPlan { reward: RewardKind | ""; mod: RoomMod | ""; champion: boolean }

/** What planFloor needs to know about the floor's shape. Indexes are into the list of fights. */
export interface FloorShape { optional?: boolean[]; fork?: [number, number] | null }

/**
 * Decide what a floor's fight rooms hold. Chests are scarce on purpose, so gold and the shops matter:
 * one gear chest a floor (on floors 2 to 4 it is guarded by a champion), sometimes a Lesser Blessing chest
 * (from floor 3 it may be a forge chest instead), now and then a mystery. From floor 2 about half
 * the other fights have a modifier. The two rooms of a fork each promise a different chest.
 * `fights` is in order of distance from the entrance; on floor 1 the first fight has the gear chest.
 */
export function planFloor(r: Rng, fights: number, floorNo: number, shape: FloorShape = {}, arms?: Rng): FightPlan[] {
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
  // An armoury chest: always on the tower's second floor, then on some floors. It has dice of its own (`arms`).
  // Chests stay scarce: it takes the place of the floor's Lesser Blessing or forge chest if there is one.
  if (arms && floorNo >= 2 && (floorNo === 2 || arms() < ARMS_CHANCE)) {
    const swap = plan.findIndex((x, i) => (x.reward === "sigil" || x.reward === "forge") && !fork?.includes(i));
    if (swap >= 0) plan[swap].reward = "arms"; else if (free.length) plan[free.splice(int(arms, 0, free.length - 1), 1)[0]].reward = "arms";
  }
  if (fork) {
    // Two doors, two different chests; walking into one room seals the other.
    const pool: RewardKind[] = floorNo >= 3 ? ["gear", "sigil", "mystery", "forge"] : ["gear", "sigil", "mystery"];
    for (const i of fork) plan[i].reward = pool.splice(int(r, 0, pool.length - 1), 1)[0];
  }
  {
    const mods = (Object.keys(MOD_NAME) as RoomMod[]).filter((m) => MOD_FROM[m] <= floorNo);
    // The very first fight of a run is always a plain one.
    for (let i = floorNo === 1 ? 1 : 0; i < fights; i++) {
      if (plan[i].champion || fork?.includes(i) || r() >= MOD_CHANCE[floorNo === 1 ? 0 : 1]) continue;
      // A Cursed Bargain must be a choice, so it only goes in a room off the main path.
      const fits = mods.filter((m) => (!OWN_CHEST.includes(m) || !plan[i].reward) && (!BY_CHOICE.includes(m) || shape.optional?.[i]));
      if (!fits.length) continue;
      const mod = fits[int(r, 0, fits.length - 1)];
      mods.splice(mods.indexOf(mod), 1);
      plan[i].mod = mod;
      // A third wave always earns a chest, and a curse buys a good one.
      if (mod === "third" && !plan[i].reward) plan[i].reward = "mystery";
      if (mod === "cursed" || mod === "challenge") plan[i].reward = "gear";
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

/** How many pieces of gear a chest holds: an ordinary chest usually one, a champion's, a boss's or a secret chest two or three. */
export function lootCount(r: Rng, rich: boolean): number {
  const roll = r();
  // One piece, sometimes two: never three. A rich chest has two a little more often.
  return rich ? (roll < 0.55 ? 1 : 2) : roll < 0.8 ? 1 : 2;
}
/**
 * A boss's chest: the chance that it holds a Legendary for certain, and the chance that a Legendary in it is a Mythic,
 * on any level of the tower. Both are higher when a herald key made the boss harder.
 */
export const BOSS_LOOT = { legend: 0.5, mythic: 0.22, heraldLegend: 0.8, heraldMythic: 0.45 };
/** On Level 3, a Legendary has this chance of being a Mythic. */
export const MYTHIC_CHANCE = 0.13;
/** Turn a Legendary into a Mythic: it gains the power and numbers of a second Legendary for the same slot. */
export function makeMythic(r: Rng, cls: ClassId, it: Item): Item {
  const options = LEGENDS.filter((l) => l.slot === it.slot && l.id !== it.legend && (!l.cls || l.cls.includes(cls)) && l.power !== LEGENDS.find((x) => x.id === it.legend)?.power);
  if (!it.legend || !options.length) return it;
  const lg = pick(r, options);
  const stats = it.stats.map((x) => [...x] as [StatId, number]);
  for (const [k, v] of lg.stats ?? []) { const same = stats.find((x) => x[0] === k); if (same) same[1] = Math.round((same[1] + v) * 10) / 10; else stats.push([k, v]); }
  return { ...it, name: `Mythic ${it.name}`, stats, legend2: lg.id };
}
/**
 * The gear in a chest: `count` pieces for different slots, each rolled by itself. You may take all of it.
 * On Level 3 a Legendary may come out as a Mythic.
 */
export function lootCards(r: Rng, cls: ClassId, floorNo: number, atLeast: Rarity, forceLegendary: boolean, count: number, mythic?: number): Card[] {
  const slots = [...SLOTS];
  const chosen: Slot[] = [];
  while (chosen.length < Math.min(3, Math.max(1, count))) chosen.push(slots.splice(int(r, 0, slots.length - 1), 1)[0]);
  const lucky = forceLegendary ? int(r, 0, chosen.length - 1) : -1;
  return chosen.map((slot, i) => {
    let item = makeItem(r, cls, slot, i === lucky ? 3 : rollRarity(r, floorNo, atLeast), floorNo);
    // `mythic`: a boss's chest names its own chance, on any level.
    if (item.rarity === 3 && r() < (mythic ?? (floorNo > 10 ? MYTHIC_CHANCE : 0))) item = makeMythic(r, cls, item);
    return { kind: "gear" as const, item };
  });
}
/** A vault's offer: three Mythics, one for each slot. You choose one. */
export function vaultCards(r: Rng, cls: ClassId, floorNo: number): Card[] {
  return SLOTS.map((slot) => ({ kind: "gear" as const, item: makeMythic(r, cls, makeItem(r, cls, slot, 3, floorNo)) }));
}

/** Three different Lesser Blessings to choose from. */
export function sigilCards(r: Rng): Card[] {
  const pool = [...SIGILS];
  return [0, 1, 2].map(() => ({ kind: "sigil" as const, id: pool.splice(int(r, 0, pool.length - 1), 1)[0].id }));
}
