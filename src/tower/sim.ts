// Tower Raid: the fight itself. One World is one party's run. The server steps it 20 times
// a second and is the only judge of what happened. No browser or server code in here,
// so the same file runs on the server and in the tests.
//
// Lag rules (see the design document, "Handling lag"):
//  - a player's own position comes from their browser and is only checked for speed and walls;
//  - a player's attack is judged against where the enemies were on that player's screen,
//    and their arrows and spells start as far along as their own screen already shows them;
//  - an enemy's attack is judged against the player's last reported position, and a roll
//    the player saw succeed, succeeds.

import { ARENA, inArena, doorsInto, blocked, clearLine, makeFloor, moveCircle, roomAt, touches, MAP_H, MAP_W, type Floor, type Room } from "./floor";
import { openAsFloor, walkFrom, FLOORS_PER_LEVEL, OPEN_FLOORS } from "./maps";
import { int, mix, pick, rng32, type Rng } from "./rng";
import { noQuestRun, QUEST, type QuestKind, type QuestRun, type QuestView, type TrialKind } from "./quests";
import { BOSS_LOOT, voidWeapon, ROYAL, ROYAL_WINS, sellGold, type Card, type StatId, type Forges, type ReforgeId, REFORGES, reforgeCards, ARTS, artOf, armsCards, looksOf, makeItem, EASE_CAP, ELITE_TRAITS, BLESS_FIGHTS, BLESSINGS, CAPS, POWER, tagBonuses, lootCards, lootCount, vaultCards, CARRY, CHAOS, chaosItem, HERALD, SECRET_CHANCE, type ChaosId, forgeCards, gearCards, LEVEL_MAX, REELS, shrineOffers, SLOT_WINS, slotPrice, UP_STEP, UPS, XP, xpNeed, type BlessId, type Offer, type UpId, HOLD_ZONE, ringRadius, RUSH_PER_WAVE, spikePlates, SPIKES, WARD_SECS, LEGENDS, noStats, planFloor, scrapGold, shopStock, SIGIL_MAX, SIGILS, sigilCards, type EliteTrait, type Item, type Pending, type PowerId, type Rarity, type RewardKind, type RoomMod, type Slot, type Stats } from "./loot";

/** Seconds per step of the simulation. */
export const TICK = 0.05;
/** This build is Level 1: five floors, the last one a boss. */
export const LAST_FLOOR = 15;
/** The three levels of the tower, five floors each. */
export const LEVEL_NAMES = ["The Goblin Keep", "The Restless Crypt", "The Ember Crown"];
/** Most players in a room. */
export const MAX_PLAYERS = 4;

// ---------------------------------------------------------------- classes and abilities

export type ClassId = "crusader" | "monk" | "ranger" | "wizard";
export const CLASS_IDS: ClassId[] = ["crusader", "monk", "ranger", "wizard"];
export type AbilityId =
  | "swing" | "bash" | "aegis" | "smite" | "avatar"
  | "staff" | "sanctuary" | "mend" | "palm" | "resurrect"
  | "shot" | "venom" | "backflip" | "traps" | "focus"
  | "guard" | "tonic" | "lifeline" | "attune"
  | "icicle" | "flame" | "zap" | "blink" | "eruption";

/**
 * Class numbers on floor 1. `power` is the damage of the basic weapon and the base that ability
 * percentages are taken from. `kit` is the abilities on left mouse, right mouse, Q, E and R.
 */
export const CLASSES: Record<ClassId, { name: string; role: string; hp: number; mana: number; armour: number; speed: number; power: number; threat: number; block: number; kit: AbilityId[] }> = {
  crusader: { name: "Crusader", role: "Tank and protector", hp: 150, mana: 80, armour: 20, speed: 4.4, power: 14, threat: 2, block: 0.1, kit: ["swing", "bash", "aegis", "smite", "avatar", "guard"] },
  monk: { name: "Monk", role: "Melee healer", hp: 95, mana: 100, armour: 20, speed: 4.6, power: 10, threat: 1, block: 0, kit: ["staff", "sanctuary", "mend", "palm", "resurrect", "lifeline"] },
  ranger: { name: "Ranger", role: "Ranged damage and control", hp: 90, mana: 100, armour: 10, speed: 5.0, power: 11, threat: 1, block: 0, kit: ["shot", "venom", "backflip", "traps", "focus", "tonic"] },
  wizard: { name: "Wizard", role: "Area damage and elements", hp: 80, mana: 130, armour: 5, speed: 4.6, power: 14, threat: 1, block: 0, kit: ["icicle", "flame", "zap", "blink", "eruption", "attune"] },
};

/**
 * Every ability: mana cost, cooldown in seconds, and how its key works.
 * "press" fires once; "hold" runs while the key is down and drains mana each second;
 * "charge" starts on key down and fires on release. `leap` is how far the browser may move the player.
 */
export const ABILITY: Record<AbilityId, { name: string; mana: number; cd: number; how: "press" | "hold" | "charge"; leap?: number; drain?: number; text: string }> = {
  swing: { name: "Sword", mana: 0, cd: 0.6, how: "press", text: "A wide swing. Each swing that lands gives 4 mana." },
  bash: { name: "Shield Bash", mana: 25, cd: 6, how: "press", text: "Hits for part of your armour, pushes enemies back, stuns them and makes them attack you." },
  aegis: { name: "Aegis", mana: 50, cd: 18, how: "press", text: "A dome for 3 seconds. Enemies are pushed out; players inside take no damage." },
  smite: { name: "Smite", mana: 40, cd: 14, how: "press", text: "A heavy blow on the enemy under your cursor." },
  avatar: { name: "Justice Avatar", mana: 45, cd: 90, how: "press", text: "For 4 seconds you take 90% less damage. Everything near must attack you. Heals you for 20% while it lasts." },
  staff: { name: "Quarterstaff", mana: 0, cd: 0.45, how: "press", text: "Three quick hits; the third knocks back. Each hit that lands gives 4 mana." },
  sanctuary: { name: "Sanctuary", mana: 40, cd: 10, how: "press", text: "A circle for 4 seconds that heals players inside for 20% and hurts enemies." },
  mend: { name: "Mend", mana: 45, cd: 12, how: "press", text: "Heals the player under your cursor, or you, for 40%." },
  palm: { name: "Cleansing Palm", mana: 20, cd: 6, how: "press", leap: 4, text: "A dash. Cures poison, bleeds, stuns, roots, slows and silences on you and friends you reach, heals a little where you land, and knocks enemies back." },
  resurrect: { name: "Resurrection", mana: 0, cd: 120, how: "press", text: "Heals the whole party to full, wherever they are. Revives a fallen friend, once per level. With nobody to revive: take half damage for 3 seconds." },
  shot: { name: "Bow", mana: 0, cd: 0.5, how: "press", text: "An arrow. Each arrow that lands gives 4 mana." },
  venom: { name: "Venom Arrow", mana: 35, cd: 5, how: "press", text: "Poisons and slows. Poison stacks." },
  backflip: { name: "Swift Dash", mana: 28, cd: 8, how: "press", leap: 5, text: "Flip backwards, leave caltrops that cripple, run faster for 2 seconds, and your next 3 arrows hit harder." },
  traps: { name: "Spike Traps", mana: 40, cd: 9, how: "press", text: "Two traps. Enemies that step on one bleed, three times as fast while they move. Each trap that springs heals you a little." },
  focus: { name: "Focus Shot", mana: 65, cd: 45, how: "charge", text: "Hold to charge, release to fire. Goes through everything in its line." },
  icicle: { name: "Icicle", mana: 0, cd: 0.5, how: "press", text: "Chills. The fifth hit freezes. Each hit gives 4 mana." },
  flame: { name: "Flame Thrower", mana: 0, cd: 4, how: "hold", drain: 10, text: "Hold for a cone of fire. Enemies keep burning." },
  zap: { name: "Zip Zap", mana: 0, cd: 3, how: "hold", drain: 8, text: "Hold for a lightning beam that grows stronger. Shocked enemies take more damage from everyone." },
  blink: { name: "Blink", mana: 25, cd: 7, how: "press", leap: 6, text: "Teleport toward your cursor. Heals you a little and speeds your mana for 4 seconds." },
  eruption: { name: "Eruption", mana: 65, cd: 40, how: "press", text: "A blast at your cursor, then lava for 4 seconds." },
  // The sixth ability of each class helps a friend: the player under your cursor, or yourself with nobody there.
  guard: { name: "Guardian's Blessing", mana: 45, cd: 16, how: "press", text: "The player under your cursor, or you, takes 40% less damage for 6 seconds." },
  tonic: { name: "Haste Tonic", mana: 30, cd: 18, how: "press", text: "Throw a tonic at the player under your cursor, or drink it: 50% faster on foot and a 35% chance to dodge any hit, for 5 seconds." },
  lifeline: { name: "Lifeline", mana: 0, cd: 6, how: "hold", drain: 14, text: "Hold on a player up to 12 metres away, or on yourself: heals 3% of their health four times a second and keeps clearing poison, bleeds, stuns, roots, slows and silences." },
  attune: { name: "Attunement", mana: 20, cd: 20, how: "press", text: "The player under your cursor, or you, gets mana back ten times as fast for 8 seconds." },
};
/**
 * Skill points. One for each party level after the first and one for each boss beaten before the last. A point buys a
 * rank of an ability (three at most) or one of its forks.
 * A rank: 20% more damage and healing from that ability (10% for the basic attack) and `mana` more to cast (`drain`
 * more a second if it is held; the basic attack costs nothing). Abilities that do neither come back `cd` sooner.
 */
export const RANK = { max: 3, power: 0.2, basic: 0.1, mana: 5, drain: 1, cd: 0.08 };
/** Abilities whose ranks shorten the cooldown, because they deal no damage and heal nobody. */
export const RANK_UTILITY: AbilityId[] = ["aegis", "backflip", "blink", "guard", "tonic", "attune", "resurrect", "avatar"];
/**
 * Forks: one per ability, chosen once, changing how the ability works. `how` changes how it is used (held or pressed).
 * `mana`, `drain` and `cd` replace or change the cost; `chips` are the trade-offs shown on its card.
 */
export interface Fork { name: string; text: string; chips: string[]; how?: "press" | "hold"; mana?: number; drainBy?: number; drainTimes?: number; cdTimes?: number; cd?: number; leap?: number }
export const FORKS: Partial<Record<AbilityId, Record<string, Fork>>> = {
  zap: {
    chain: { name: "Chain Zap", text: "The lightning also jumps to 2 more enemies nearby.", chips: ["+3 mana a second", "jumps hit for 60%"], drainBy: 3 },
    bolt: { name: "Thunderbolt", text: "Press once: one bolt that stuns. The target takes 25% more damage for 4 seconds.", chips: ["hold becomes press", "30 mana", "6 second cooldown"], how: "press", mana: 30, cd: 6 },
    thrifty: { name: "Thrifty Zap", text: "The same lightning, much cheaper to hold.", chips: ["40% less mana", "20% less damage"], drainTimes: 0.6 },
  },
  bash: {
    deflect: { name: "Deflector", text: "A quick bash that knocks enemy shots back where they came from.", chips: ["40% shorter cooldown", "40% less damage", "shorter stun"], cdTimes: 0.6 },
    charge: { name: "Shield Charge", text: "Lunge 5 metres toward your cursor, then bash.", chips: ["+10 mana"], mana: 10 },
    bulwark: { name: "Bulwark", text: "Hold for up to 2 seconds to block every hit from the front. Let go to bash.", chips: ["press becomes hold", "you walk slowly"], how: "hold" },
  },
  // Crusader
  swing: {
    cleave: { name: "Wide Cleave", text: "A much wider swing.", chips: ["50% wider", "15% less damage"] },
    heavy: { name: "Heavy Blade", text: "Slower, harder swings.", chips: ["35% more damage", "25% slower"], cdTimes: 1.25 },
    holy: { name: "Holy Edge", text: "Each swing that lands heals you a little.", chips: ["heals 1.5% of your health", "10% less damage"] },
  },
  aegis: {
    mirror: { name: "Mirror Dome", text: "Enemy shots that touch the dome fly back and hurt enemies.", chips: ["+10 mana"], mana: 10 },
    burst: { name: "Sanctum Blast", text: "When the dome ends it bursts and hurts every enemy near it.", chips: ["+10 mana"], mana: 10 },
    quick: { name: "Quick Aegis", text: "A short dome you can raise far more often.", chips: ["lasts half as long", "40% shorter cooldown", "20 less mana"], cdTimes: 0.6, mana: -20 },
  },
  smite: {
    judge: { name: "Judgement", text: "Hits harder the more hurt the enemy is: up to twice as hard.", chips: ["+5 mana"], mana: 5 },
    hammer: { name: "Hammerfall", text: "Also hits every enemy within 2.5 metres of the target.", chips: ["others take 60%", "20% less on the target"] },
    shield: { name: "Shielding Smite", text: "The blow gives you a shield worth 20% of your health.", chips: ["+10 mana"], mana: 10 },
  },
  avatar: {
    swift: { name: "Swift Justice", text: "Half as long, ready in half the time.", chips: ["2 seconds", "45 second cooldown"], cdTimes: 0.5 },
    verdict: { name: "Final Verdict", text: "When it ends, a blast hurts every enemy within 5 metres.", chips: ["600% damage"] },
    shared: { name: "Shared Justice", text: "Friends within 8 metres take half damage while it lasts.", chips: ["for friends, not for you"] },
  },
  guard: {
    both: { name: "Shared Blessing", text: "Blesses you as well as your friend.", chips: ["+10 mana"], mana: 10 },
    mend: { name: "Mending Blessing", text: "Also heals for 15% at once.", chips: ["+10 mana"], mana: 10 },
    pure: { name: "Pure Blessing", text: "Also clears poison, bleeds, stuns, roots, slows and silences.", chips: ["4 seconds longer cooldown"], cd: 20 },
  },
  // Monk
  staff: {
    long: { name: "Long Staff", text: "Reaches much further.", chips: ["30% more reach", "10% less damage"] },
    flurry: { name: "Flurry", text: "Faster hits. The third no longer knocks back.", chips: ["20% faster", "no knock back"], cdTimes: 0.8 },
    kind: { name: "Kind Strikes", text: "Each third hit that lands heals players within 4 metres for 3%.", chips: ["10% less damage"] },
  },
  sanctuary: {
    fire: { name: "Holy Fire", text: "Burns enemies far harder, but heals half as much.", chips: ["250% damage", "half the healing"] },
    ward: { name: "Ward Circle", text: "Players inside take 30% less damage. It no longer hurts enemies.", chips: ["no damage"] },
    bloom: { name: "Bloom", text: "All of it at once: one burst of healing and harm.", chips: ["nothing stays on the ground", "+5 mana"], mana: 5 },
  },
  mend: {
    quick: { name: "Quick Mend", text: "A smaller heal, ready twice as often.", chips: ["heals 25%", "half the cooldown", "15 less mana"], cdTimes: 0.5, mana: -15 },
    lasting: { name: "Lasting Mend", text: "Heals 20% at once, then 40% more over 6 seconds.", chips: ["+5 mana"], mana: 5 },
    circle: { name: "Circle Mend", text: "Heals everyone within 4 metres of the one you pick.", chips: ["heals 28% each", "+10 mana"], mana: 10 },
  },
  palm: {
    far: { name: "Long Palm", text: "The dash goes 7 metres.", chips: ["+5 mana"], mana: 5, leap: 7 },
    stun: { name: "Stunning Palm", text: "Enemies you hit are stunned for 1.2 seconds, not pushed.", chips: ["2 seconds longer cooldown"], cd: 8 },
    soothe: { name: "Soothing Palm", text: "You and the friends you reach are healed for 12%.", chips: ["+10 mana"], mana: 10 },
  },
  resurrect: {
    mass: { name: "Mass Rebirth", text: "Revives every fallen friend, not just one.", chips: ["they rise with 30% health"] },
    light: { name: "Blinding Light", text: "Enemies within 6 metres are stunned for 2 seconds.", chips: ["with or without a revive"] },
    swift: { name: "Swift Rebirth", text: "Ready much sooner.", chips: ["80 second cooldown", "friends rise with 30% health"], cd: 80 },
  },
  lifeline: {
    iron: { name: "Iron Link", text: "The one you heal also takes 25% less damage.", chips: ["+3 mana a second"], drainBy: 3 },
    shared: { name: "Shared Line", text: "You are healed for half as much as well.", chips: ["+4 mana a second"], drainBy: 4 },
    pulse: { name: "Pulse Line", text: "Each pulse also hurts enemies within 2.5 metres of the one you heal.", chips: ["+3 mana a second"], drainBy: 3 },
  },
  // Ranger
  shot: {
    quick: { name: "Quick Draw", text: "Faster arrows that hit a little softer.", chips: ["20% faster", "15% less damage"], cdTimes: 0.8 },
    long: { name: "Longbow", text: "Slower arrows that fly further and hit harder.", chips: ["40% more range", "25% more damage", "25% slower"], cdTimes: 1.25 },
    barbed: { name: "Barbed Arrows", text: "Every arrow makes its target bleed.", chips: ["10% less damage"] },
  },
  venom: {
    cloud: { name: "Venom Cloud", text: "Bursts where it hits and poisons every enemy within 2.5 metres.", chips: ["+10 mana"], mana: 10 },
    weak: { name: "Weakening Venom", text: "The target takes 25% more damage from everyone for 4 seconds.", chips: ["half the poison"] },
    deep: { name: "Deep Venom", text: "Much stronger poison, less often.", chips: ["60% more poison", "2 seconds longer cooldown", "+10 mana"], cd: 7, mana: 10 },
  },
  backflip: {
    wide: { name: "Field of Caltrops", text: "Far more caltrops, and they stay longer.", chips: ["twice as wide", "2 seconds longer", "no stronger arrows"] },
    sharp: { name: "Hunter's Dash", text: "No caltrops. Your next 5 arrows hit 60% harder.", chips: ["no caltrops"] },
    twin: { name: "Twin Dash", text: "Two dashes before it must rest.", chips: ["each comes back in 12 seconds"], cd: 12 },
  },
  traps: {
    frost: { name: "Frost Traps", text: "Traps freeze what steps on them.", chips: ["no bleed"] },
    thrown: { name: "Thrown Traps", text: "Traps land at your cursor, up to 8 metres away, ready at once.", chips: ["+5 mana"], mana: 5 },
    field: { name: "Trap Field", text: "Four traps at once in a ring around you.", chips: ["each hits for 60%", "+10 mana"], mana: 10 },
  },
  focus: {
    pin: { name: "Pinning Shot", text: "Everything it hits is stunned for 1.5 seconds.", chips: ["20% less damage"] },
    burst: { name: "Bursting Shot", text: "Stops at the first enemy and bursts, hitting everything within 3.5 metres.", chips: ["no longer goes through"] },
    hunter: { name: "Hunter's Focus", text: "Ready far more often.", chips: ["25 second cooldown", "30% less damage", "15 less mana"], cd: 25, mana: -15 },
  },
  tonic: {
    both: { name: "Shared Tonic", text: "You drink as well as your friend.", chips: ["+10 mana"], mana: 10 },
    sweet: { name: "Sweet Tonic", text: "A friend who gets it also gets 30 mana.", chips: ["for friends, not for you"] },
    long: { name: "Long Tonic", text: "Lasts 9 seconds, not 5.", chips: ["4 seconds longer cooldown"], cd: 22 },
  },
  // Wizard
  icicle: {
    twin: { name: "Twin Icicles", text: "Two icicles side by side.", chips: ["each hits for 60%"] },
    lance: { name: "Ice Lance", text: "Slower, heavier icicles.", chips: ["45% more damage", "30% slower"], cdTimes: 1.3 },
    deep: { name: "Deep Chill", text: "Each hit chills twice, so enemies freeze sooner.", chips: ["25% less damage"] },
  },
  flame: {
    ball: { name: "Fireball", text: "Press once: a ball of fire that bursts on the first enemy in its way and burns all within 2.5 metres.", chips: ["hold becomes press", "30 mana", "5 second cooldown"], how: "press", mana: 30, cd: 5 },
    wide: { name: "Wide Flame", text: "A cone twice as wide, but shorter.", chips: ["30% shorter reach"] },
    warm: { name: "Warming Flame", text: "Friends in the flame are healed while enemies burn.", chips: ["heals 6% a second", "+2 mana a second"], drainBy: 2 },
  },
  blink: {
    far: { name: "Long Blink", text: "Teleport 9 metres.", chips: ["2 seconds longer cooldown"], cd: 9, leap: 9 },
    blast: { name: "Blast Off", text: "A blast where you left hurts enemies within 2.5 metres.", chips: ["+10 mana"], mana: 10 },
    phase: { name: "Phase", text: "After you arrive you take 70% less damage for 2 seconds.", chips: ["+10 mana"], mana: 10 },
  },
  eruption: {
    frozen: { name: "Frozen Eruption", text: "A blast of ice: everything it hits is frozen.", chips: ["no lava"] },
    great: { name: "Great Eruption", text: "A far bigger blast and pool.", chips: ["40% wider", "10 seconds longer cooldown"], cd: 50 },
    hearth: { name: "Hearthfire", text: "Friends standing in the lava are healed.", chips: ["heals 5% a second", "20% less damage"] },
  },
  attune: {
    both: { name: "Shared Attunement", text: "You as well as your friend.", chips: ["+10 mana"], mana: 10 },
    font: { name: "Mana Font", text: "Gives 50 mana at once.", chips: ["no faster mana after"] },
    long: { name: "Long Attunement", text: "Lasts 12 seconds, not 8.", chips: ["5 seconds longer cooldown"], cd: 25 },
  },
};
/** Paths that only make the ability itself hit harder or softer: ability.path, and how many times its damage. */
export const FORK_DMG: Record<string, number> = {
  "swing.cleave": 0.85, "swing.heavy": 1.35, "swing.holy": 0.9, "smite.hammer": 0.8, "staff.long": 0.9, "staff.kind": 0.9, "sanctuary.fire": 2.5,
  "shot.quick": 0.85, "shot.long": 1.25, "shot.barbed": 0.9, "focus.pin": 0.8, "focus.hunter": 0.7, "icicle.twin": 0.6, "icicle.lance": 1.45, "icicle.deep": 0.75, "eruption.hearth": 0.8,
};
export type Ranks = Partial<Record<AbilityId, number>>;
export type Forked = Partial<Record<AbilityId, string>>;
/** The numbers behind the forks above. */
export const FORK = {
  chain: { n: 2, reach: 5, dmg: 0.6 },
  bolt: { secs: 6, share: 0.45, stun: 1, exposed: 4, taken: 1.25 },
  thrifty: { dmg: 0.8 },
  deflect: { dmg: 0.6, stun: 0.3, range: 3.6, half: 1.1, back: 4 },
  charge: { dist: 5 },
  bulwark: { secs: 2 },
  cleave: { arc: 1.5 }, holy: { heal: 0.015 },
  quickAegis: 0.5, sanctum: { r: 1.6, power: 2, armour: 3 },
  judge: 1, hammer: { r: 2.5, dmg: 0.6 }, smiteShield: 0.2,
  swiftAvatar: 0.5, verdict: { r: 5, dmg: 6 }, sharedJustice: { r: 8, taken: 0.5 },
  guardMend: 0.15,
  longStaff: 1.3, kind: { r: 4, heal: 0.03 },
  holyFireHeal: 0.5, ward: 0.7,
  quickMend: 0.25, lasting: { now: 0.2, later: 0.4, secs: 6 }, circleMend: { heal: 0.28, r: 4 },
  stunPalm: 1.2, soothe: 0.12,
  rebirthHp: 0.3, blinding: { r: 6, stun: 2 },
  ironLink: 0.75, sharedLine: 0.5, pulseLine: { r: 2.5, dmg: 0.5 },
  longbow: 1.4, barbed: 0.4,
  cloud: 2.5, weakVenom: { poison: 0.5, secs: 4 }, deepVenom: 1.6,
  caltropField: { r: 2, secs: 2 }, hunterDash: { arrows: 5, bonus: 1.6 },
  thrown: 8, trapField: { n: 4, ring: 1.3, dmg: 0.6 },
  pin: 1.5, bursting: 3.5,
  sweet: 30, longTonic: 9 / 5,
  twinIcicle: 0.07,
  fireball: { range: 11, r: 2.5, dmg: 3, width: 0.5 }, wideFlame: { half: 2, range: 0.7 }, warm: 0.06,
  blastOff: { r: 2.5, dmg: 2 }, phase: { taken: 0.3, secs: 2 },
  great: 1.4, hearth: 0.05,
  font: 50, longAttune: 1.5,
};
/**
 * A stun on a boss is a short stagger: `first` of its length. Each one within `reset` seconds of the last is `fall`
 * times as long as the one before, and one that would be shorter than `least` does nothing: a party cannot hold a boss still.
 */
export const BOSS_STUN = { first: 0.5, fall: 0.5, reset: 10, least: 0.12 };
const forkOf = (k: AbilityId, forks: Forked): Fork | undefined => (forks[k] ? FORKS[k]?.[forks[k]!] : undefined);
/** Is the ability held down or pressed, with this player's forks? */
export const howOf = (k: AbilityId, forks: Forked) => forkOf(k, forks)?.how ?? ABILITY[k].how;
/** How far the ability's dash carries you, in metres, with this player's paths. */
export const leapOf = (k: AbilityId, forks: Forked) => forkOf(k, forks)?.leap ?? ABILITY[k].leap ?? 0;
/** What a press of the ability costs, with this player's ranks and forks. `less`: mana taken off by a Spell Charm (charmLess). */
export function manaCost(k: AbilityId, cls: ClassId, ranks: Ranks, forks: Forked, less = 0): number {
  const f = forkOf(k, forks), basic = k === CLASSES[cls].kit[0];
  const base = f?.how === "press" ? f.mana ?? 0 : ABILITY[k].mana + (f?.how ? 0 : f?.mana ?? 0);
  // An ability that costs nothing (a basic attack, an ultimate) stays free at every rank.
  return Math.max(0, (basic || base === 0 ? base : base + RANK.mana * (ranks[k] ?? 0)) - less);
}
/**
 * The Spell Charm: a fourth thing to wear, won from the Mad Sorcerer. Wearing it betters your ultimate a little (`bonus`)
 * and lets you choose one of five ways to change it. Each adds to whatever path the ultimate already has. The choice is made once: the other four are closed for the rest of the run.
 */
export const CHARMS: Record<ClassId, { bonus: string; picks: Record<string, { name: string; text: string }> }> = {
  crusader: { bonus: "Justice Avatar lasts 2 seconds longer.", picks: {
    radiance: { name: "Radiance", text: "A wide ring of light shines out from you: enemies in it burn, friends in it mend." },
    gravity: { name: "Gravity", text: "Every second it drags enemies to you, from further off each time." },
    smiting: { name: "Smiting Blade", text: "While it lasts, each basic attack also smites the enemy in front of you." },
    warriors: { name: "Holy Company", text: "Three warriors of light come down and fight beside you." },
    bastion: { name: "Bastion", text: "Two charges, and each leaves an Aegis dome where you stood for 3 seconds." },
  } },
  monk: { bonus: "Resurrection comes back 20% sooner.", picks: {
    provision: { name: "Provision", text: "Every player gets a health potion." },
    pilgrim: { name: "Pilgrim's Path", text: "For 8 seconds your steps leave healing ground that lasts 5 seconds and slows enemies." },
    titan: { name: "Titan's Blessing", text: "Every player has double health for 10 seconds." },
    wrath: { name: "Wrathful Sanctuary", text: "A great sanctuary where you stand: it burns enemies hard and heals only a little." },
    orbs: { name: "Mending Staff", text: "For 5 seconds your basic attacks send out a wave that heals friends and hurts enemies." },
  } },
  ranger: { bonus: "Focus Shot hits 30% harder.", picks: {
    trident: { name: "Trident", text: "Two more shots fly out to either side. All three leave fire behind them for 2 seconds." },
    snap: { name: "Snap Shot", text: "Charges three times as fast and comes back in a third of the time, for half the damage." },
    impact: { name: "Hammer Shot", text: "Knocks enemies back, makes them bleed and stuns them for 2 seconds." },
    dance: { name: "Arrow Dance", text: "While you draw it, nothing can hit you and arrows fly from you all round." },
    viper: { name: "Viper Shot", text: "Poisons everything it hits and leaves a trail of poison for 4 seconds." },
  } },
  wizard: { bonus: "Eruption costs 25 less mana.", picks: {
    twin: { name: "Twin Eruption", text: "Two charges." },
    rings: { name: "Rings of Fire", text: "Every 1.5 seconds a ring of fire runs outward from it and burns what it passes." },
    storm: { name: "Storm Call", text: "Lightning comes down on the place again and again, and slows what it strikes." },
    vast: { name: "Vast Eruption", text: "Half as wide again, and it lasts twice as long." },
    spirit: { name: "Fire Spirit", text: "After it, for 8 seconds you are a spirit of fire. You run fast, leave fire behind you, and your basic attacks are fireballs." },
  } },
};
/** The Spell Charm's numbers, by class and choice. */
export const CHARM = {
  avatarSecs: 2, focusDmg: 1.3, ressCd: 0.8, eruptionMana: 25,
  radiance: { r: 5, every: 0.5, dmg: 0.8, heal: 0.02 }, gravity: { from: 4, more: 2, pull: 3 }, smiting: { reach: 3.5, dmg: 0.5 },
  warriors: { n: 3, secs: 10, speed: 6, reach: 1.3, every: 0.6, dmg: 1.2, seek: 12 }, bastion: { secs: 3 },
  trident: { angle: 0.35, step: 2, r: 0.8, secs: 2, dmg: 0.5 }, snap: { charge: 3, cd: 1 / 3, dmg: 0.5 }, impact: { push: 3, stun: 2, bleed: 1.5 },
  dance: { every: 0.18, turn: 0.9, dmg: 0.5, most: 4 }, viper: { step: 2, r: 0.9, secs: 4, dmg: 0.4 },
  pilgrim: { secs: 8, every: 0.35, r: 1.3, lasts: 5, heal: 0.015 }, titan: { secs: 10, times: 2 }, wrath: { size: 1.8, dmg: 4, heal: 0.25, pulses: 5 }, orbs: { secs: 5, reach: 8, width: 1, heal: 0.04, dmg: 1.2 },
  rings: { every: 1.5, r: 7, secs: 1, dmg: 1.2, wide: 0.9 }, vast: { r: 1.5, secs: 2 },
  // Storm Call: for `secs` seconds a bolt comes down every `every` seconds on an enemy in the circle (or on bare ground), hurting all within `r` of it and slowing them.
  storm: { secs: 6, every: 0.35, r: 1.3, dmg: 1.5, size: 1.25 },
  spirit: { secs: 8, haste: 1.4, every: 0.3, r: 0.9, lasts: 2, trail: 0.5, range: 11, burst: 2.2, dmg: 2.4 },
};
/** The Summoner: for `gold` from the party's purses for each player, he calls up the Mad Sorcerer. Once a run. */
/**
 * The Giant's Shrine, on the second floor of each level. `gold` from every player (shared out as with the Summoner) takes
 * the whole party to the colosseum, where the Giant waits. Beaten, it leaves a Giant's Heart for each player and a portal back.
 * `heart`: what each heart adds to max health and max mana, of their value without hearts. Having eaten one also makes
 * you `speed` faster on your feet (once, however many you eat). `prize`: gold to every player for the kill.
 * `harder`: the Giant's health and damage rise by this much with each level of the tower. `reach`: how near to use the
 * shrine or the portal; `take`: how near to pick up a heart.
 */
export const GIANT = { gold: 50, reach: 3, heart: 0.5, take: 1.1, portal: 2.2, harder: 0.5, prize: 100, speed: 0.5 };
/**
 * The Task Master, on some floors. `gold` from every player (shared out as with the Summoner) buys one of two tests in the colosseum.
 * Test of Might: waves without end. Wave n has `first + n * more` enemies (for one player; more with a bigger party), each
 * `tougher` hardier than the wave before, and every `newEvery` waves a kind not seen yet joins in. `rest` seconds between waves.
 * Whoever falls is out; when everyone is out the party goes back with `prize` gold each for every wave beaten and at least `backHp` of their health.
 * Test of Skill: every player for themselves. A hit does `pvp` of what it would do to an enemy; a stun lasts `stun` of its time.
 * `ready` seconds before the first blow. The last one standing wears a crown for the rest of the run.
 */
export const TASK = { gold: 60, reach: 3, first: 3, more: 1.5, tougher: 0.06, newEvery: 3, rest: 3.5, warn: 1.3, prize: 50, backHp: 0.5, pvp: 0.45, stun: 0.5, ready: 3, after: 3.5 };
export type TaskKind = "might" | "skill";
/**
 * The Wandering Collector sells a Transmigrate Scroll to each player for `gold`. When the first level's boss dies and
 * every player in the run holds one, each is asked whether to transmigrate; if all say yes the scrolls are spent and
 * the second level's floors are islands. One "no" and the party goes on as it would have.
 */
export const COLLECTOR = { gold: 80, reach: 3 };
/** Kills by the party, without its wearer being hit, for each step of the Crown of Momentum on an open floor. */
export const MOMENTUM_KILLS = 8;
export const SUMMONER = { gold: 100, reach: 3, hp: 6, nova: 3.5, bolts: 10, dmg: 12, hop: 6 };
/** What holding the ability costs a second. */
export function drainOf(k: AbilityId, ranks: Ranks, forks: Forked): number {
  const f = forkOf(k, forks);
  if (howOf(k, forks) !== "hold" || !ABILITY[k].drain) return 0;
  return (ABILITY[k].drain! + (f?.drainBy ?? 0) + RANK.drain * (ranks[k] ?? 0)) * (f?.drainTimes ?? 1);
}
/** The numbers of the four helping abilities above. `pick`: how near the cursor a friend must be. `reach`: how far from you. */
export const AID = {
  pick: 2.5, reach: 12,
  guard: { secs: 6, taken: 0.6 },
  tonic: { secs: 5, haste: 1.5, evade: 0.35 },
  lifeline: { every: 0.25, heal: 0.03 },
  attune: { secs: 8, regen: 12 },
};

/** The dodge roll: 4 m in 0.3 s, nothing can hit you meanwhile, 3 s between rolls. */
export const ROLL = { dist: 4, dur: 0.3, cd: 3 };
/** Extra time after a roll in which a hit still misses, to cover lag. */
const ROLL_GRACE = 0.15;
/** How far back, in milliseconds, the server will rewind enemies for a player's attack. */
const MAX_REWIND_MS = 300;
/** The picture in a browser runs this far behind the server (the browser's interpolation delay). */
const SCREEN_DELAY_MS = 100;
/** An arrow or spell may start at most this many milliseconds along its path. */
const MAX_LEAD_MS = 200;

/** Mana regained per second, and per basic attack that lands. */
const MANA_REGEN = 1.2;
const MANA_PER_HIT = 4;
/** Enemy hitboxes are this much larger against player attacks. */
const GENEROUS = 0.3;
/** Critical hits: chance and multiplier. */
const CRIT = { chance: 0.05, mult: 1.5 };

// Crusader
/** Reach and half-width (radians) of the sword swing; the Avatar widens it to a half circle. */
const SWING = { range: 1.9, half: (50 * Math.PI) / 180, avatarHalf: Math.PI / 2 };
/** Shield Bash: 80% weapon damage + 50% of armour, in an arc; pushes, stuns and taunts. */
const BASH = { range: 2.2, half: Math.PI / 4, weapon: 0.8, armour: 0.5, push: 2, stun: 0.6, taunt: 3 };
/** Aegis: a 2.4 m dome for 3 s; then +30% armour for 4 s. */
const AEGIS = { r: 2.4, dur: 3, armour: 1.3, buff: 4 };
/** Smite: 350% weapon damage to one enemy near the cursor. */
const SMITE = { reach: 2.8, pick: 1.6, mult: 3.5 };
/** `taken`: the share of each hit that still lands while the Avatar lasts. It is not invulnerable. */
const AVATAR = { dur: 4, taunt: 10, heal: 0.2, beats: 4, taken: 0.1 };

// Monk
/** Quarterstaff: a three-hit combo of 9, 9 and 14; the third knocks back. */
const STAFF = { range: 2.1, half: (55 * Math.PI) / 180, hits: [9, 9, 14], window: 1.2, push: 1.5 };
/** Sanctuary: four pulses a second apart, each healing 5% and dealing half weapon damage. */
const SANCTUARY = { r: 3.5, pulses: 4, heal: 0.05, dmg: 0.5 };
/** Mend: 40% of full health to a player within 8 m, picked within 2 m of the cursor. */
const MEND = { heal: 0.4, reach: 8, pick: 2 };
/** Cleansing Palm: the dash takes 0.2 s; at its end, friends within 1.5 m are cured and enemies within 1.8 m pushed 2 m. */
/** Cleansing Palm heals the Monk and everyone within `r` of where the dash ends for this share of their health. */
const PALM_HEAL = { share: 0.08, r: 2.5 };
/** Blink heals the Wizard for `heal` of their health and gives `regen` more mana a second for `secs` seconds. */
const BLINK_BOON = { heal: 0.08, regen: 6, secs: 4 };
const PALM = { time: 0.2, cure: 1.5, hit: 1.8, push: 2, dmg: 0.5 };
/** Resurrection: health given to a revived friend; Rebirth Light halves damage for 3 s. */
const RESURRECT = { hp: 0.5, selfHp: 0.5, light: 3, lightTaken: 0.5 };

// Ranger
/** Arrows: speed and reach in metres. */
const ARROW = { speed: 20, range: 10, r: 0.25 };
/** Venom Arrow: 120% damage over 4 s as poison, up to 10 stacks, and a 15% slow. */
const VENOM = { total: 1.2, time: 4, stacks: 10, slow: 0.85 };
/** Swift Dash: caltrops for 4 s where you stood; the next 3 arrows deal +30%. */
const BACKFLIP = { fastSecs: 2, r: 1.6, dur: 4, bleed: 1.0, arrows: 3, bonus: 1.3 };
/** Spike Traps: 2 per cast, 4 at most; armed after 0.5 s for 30 s; bleed 150% over 4 s. */
/** Crippled: an enemy caught by a Ranger's trap or caltrops moves at `slow` of its speed for `secs` seconds. Bosses are not crippled. */
export const CRIPPLE = { slow: 0.45, secs: 2 };
const TRAPS = { leech: 0.15, each: 2, max: 4, arm: 0.5, life: 12, r: 0.8, bleed: 1.5 };
/** Bleed lasts 4 s and is tripled while the victim moves or attacks. */
const BLEED = { time: 4, active: 3 };
/** Focus Shot: 400% uncharged to 900% fully charged (1.5 s), through everything. */
export const FOCUS = { min: 4, max: 9, speed: 40, range: 16, r: 0.5, charge: 1.5 };

// Wizard
/** Icicle: 8 damage; chills (35% slower) for 2 s; five stacks freeze for 2 s, then 4 s of immunity. */
const ICICLE = { dmg: 8, speed: 16, range: 11, r: 0.25, slow: 0.65, chill: 2, stacks: 5, freeze: 2, immune: 4, bossStacks: 10, bossStagger: 1 };
/** Flame Thrower: 25 damage a second in a 5 m, 60 degree cone; burn is 60% over 3 s. */
export const FLAME = { range: 5, half: Math.PI / 6, dps: 25, burn: 0.6, burnTime: 3 };
/** Zip Zap: 30 damage a second to the first enemy in 12 m, +15% a second held up to 3 s; shock is +15% damage taken for 4 s. */
const ZAP = { range: 12, width: 0.35, dps: 30, ramp: 0.15, rampMax: 3, shock: 1.15, shockTime: 4 };
/** Blink: 30% less damage for a second after arriving. */
const BLINK = { taken: 0.7, time: 1 };
/** Eruption: 300% in a 3 m blast up to 9 m away, then lava for 4 s at 60% a second. */
export const ERUPTION = { reach: 9, r: 3, burst: 3, lava: 0.6, dur: 4 };
/** Held abilities and damage over time apply this many times a second. */
const TICKS_PER_SEC = 4;

// ---------------------------------------------------------------- dying, potions, gold

/** Going down: seconds to bleed out, less each time on the same floor, never under the minimum. */
const DOWN = { bleed: 15, less: 3, min: 6, reach: 1.5, revive: 2.5, hp: 0.3, crawl: 0.3 };
/** Health a ghost returns with at the next floor. */
const GHOST_HP = 0.5;
/**
 * The lift brings a fallen player back for a price: this much gold, more on higher floors. It comes from the
 * fallen player's own purse first, and the living make up the rest between them. If the party cannot pay,
 * that player stays a ghost for the next floor. A Monk's Resurrection costs nothing.
 */
export const REVIVE = { gold: 60, goldPerFloor: 10 };
/** Playing alone: more damage, and one free revive. */
const SOLO = { dmg: 1.2, reviveHp: 0.4 };
/** Potions: a health potion heals 35%, a mana potion restores 50%; three of each at most. */
export const POTION = { heal: 0.5, mana: 0.5, max: 3 };
/** A Phoenix Feather gets you up once at this share of health. */
const FEATHER_HP = 0.4;
/** Gold each player starts a run with. */
export const START_GOLD = 60;
/**
 * Work a peddler does for gold, beyond what is on the stall. Each costs `base` plus `perTier` for each tier of the
 * floor, and half as much again every time that player has bought it before on this run (`rise`), so there is always
 * something to spend on and it never gets cheap.
 * Restock: three new pieces of gear on the stall. (Reforges, blessings, tempering and mystery boxes are not sold.)
 */
export const SERVICES = {
  restock: { name: "New stock", text: "Three other pieces of gear on the stall.", base: 25, perTier: 4 },
} as const;
export type ServiceId = keyof typeof SERVICES;
export const SERVICE_RISE = 0.5;
/**
 * The travelling merchant. On some floors from the second up. Sells `n` pieces of Legendary gear for your class at
 * `price` plus `perTier` a tier. For `hold` of the price, paid now and taken off the price later, the merchant keeps a
 * piece for you: it is still there the next time you meet. Everything not held is new at each meeting.
 */
export const MERCHANT = { n: 3, price: 380, perTier: 35, hold: 0.25, reach: 3, reroll: 60, rerollPerTier: 10, rerollRise: 0.5 };
/**
 * The Mystic. On every open floor. Sells the three upgrades that level-ups used to give (UPS: wider, quicker, longer),
 * 5% each, as often as you can pay. The price is `price` plus `perTier` a tier, and `rise` of that more for each one
 * you already have.
 */
export const MYSTIC = { price: 90, perTier: 12, rise: 0.35, reach: 3 };
/** What the Mystic asks of a player who has bought `have` upgrades so far. */
export const mysticPrice = (tier: number, have: number) => Math.round(((MYSTIC.price + MYSTIC.perTier * tier) * (1 + MYSTIC.rise * have)) / 5) * 5;
/** What it costs to have the merchant show other wares, for a player who has asked `times` before on this run. Held pieces stay. */
export const rerollPrice = (tier: number, times: number) => Math.round((MERCHANT.reroll + MERCHANT.rerollPerTier * tier) * (1 + MERCHANT.rerollRise * times));
/** What a service costs a player who has bought it `times` before, on a floor of this tier. */
export const servicePrice = (id: ServiceId, tier: number, times: number) => Math.round((SERVICES[id].base + SERVICES[id].perTier * tier) * (1 + SERVICE_RISE * times));
/**
 * Gold on the open floors. There are many more enemies than the old tower had, so each is worth less: `kill` times the
 * old amount. Enemies called up by an event, a seal or mining carry none (they could be farmed).
 */
export const OPEN_GOLD = { kill: 0.25 };
/** What each shop sells, and for how much. */
export const SHOP: Record<"entrance" | "peddler", Record<string, number>> = {
  entrance: { hp: 40, mp: 32, key: 80, orb: 80 },
  peddler: { hp: 48, mp: 40, key: 90, orb: 90, feather: 120, herald: 150 },
};
/**
 * Potions in chests: how often a small chest or a gold chest holds a potion at all, and how often that potion
 * is a health potion (otherwise mana). A boss's chest always has a mana potion and has a health potion this often.
 */
export const POTION_LOOT = { chance: 0.4, health: 0.35, bossHealth: 0.5 };
/** Gold: per point of an enemy's cost, in a lesser chest, in a boss's purse and in a boss chest. */
const GOLD = { perCost: [0.5, 1.1], chest: [15, 30], boss: 100, bossChest: 60 };
/** Poison from a slime: damage a second, for this long. It never takes the last point of health. */
const SLIMED = { dps: 3, time: 4 };
/** Seconds a disconnected player's place is held. */
const HOLD = 120;

// ---------------------------------------------------------------- enemies

/**
 * Growth per floor. The design's figures are 18% health and 12% damage, for a player with a full set of
 * gear, Legendaries and six Lesser Blessings. Level 1 hands out the plainer half of that, so enemies grow by less.
 */
export const HP_PER_FLOOR = 1.12;
export const DMG_PER_FLOOR = 1.07;
/** Every enemy's and boss's damage is multiplied by this: one dial for how hard the tower hits. */
export const DMG_ALL = 1.3;
/**
 * Quick enemies: on any floor, this share of the enemies that wind up an attack (lungers, chargers, casters)
 * are quick. Their warning is `warn` of the usual (never under `least` seconds) and they move `speed` times as fast.
 */
export const QUICK = { chance: 0.2, warn: 0.6, least: 0.4, speed: 1.15 };
/** What an enemy's attack can leave on a player, besides the damage. */
export type Ail = "stun" | "root" | "silence" | "bleed";
/**
 * How long each lasts from an ordinary enemy, an elite and a boss, in seconds. A stun stops everything; a root
 * stops walking and rolling; a silence stops every ability but the basic attack; a bleed takes `bleedDmg`
 * (growing with the floor) each second. After a stun you cannot be stunned again for `stunSafe` seconds.
 */
export const AIL = { stun: [0.7, 0.9, 1.2], root: [1.5, 1.8, 2.2], silence: [2, 2.5, 3], bleed: [3, 4, 5], bleedDmg: 2, stunSafe: 3 };
/**
 * Reactions: one effect already on an enemy is used up by the right kind of hit, for an instant payoff.
 * Shatter: a heavy blow (Smite, the third staff hit, a Focus Shot, a powder barrel) on a frozen enemy ends the freeze,
 * hits `mult` times as hard and chills everything within `r`.
 * Short-Circuit: cold or bleed damage on a shocked enemy ends its shock; lightning snaps to enemies within `r` for
 * `dmg` of the hit and leaves them shocked for `shock` seconds.
 * Cinderpop and Rupture: shoving a burning or bleeding enemy at least `push` metres ends that burn or bleed and
 * leaves embers or blood on the floor where it stood, `r` wide for `secs` seconds, for other enemies to walk into.
 */
/**
 * Synergies: one player's effect on an enemy makes another kind of attack work better on it. Nothing is used up.
 * A bleeding enemy takes `bleedChill` chills from each cold hit, so it freezes sooner. A poisoned enemy takes
 * `poisonPhys` times the damage from physical blows (swords, staves, arrows, shields). A chilled or frozen enemy takes
 * `coldShock` times the damage from lightning. A burning enemy takes `burnPoison` times the damage from poison.
 * A shocked enemy is stunned `shockStun` times as long.
 */
export const SYNERGY = { bleedChill: 2, poisonPhys: 1.15, coldShock: 1.2, burnPoison: 1.25, shockStun: 1.3 };
export const REACT = {
  shatter: { mult: 1.5, r: 2.5 },
  snap: { r: 3, dmg: 0.4, shock: 1.5, most: 6 },
  cinder: { r: 1.3, secs: 2.5, dmg: 0.25 },
  rupture: { r: 1.3, secs: 2.5, bleed: 0.8 },
  push: 1,
  /** Never more than this many reaction pools on the floor at once. */
  pools: 12,
};
/** A Crusader's sword shoves what it hits back this far, in metres. */
export const SWING_PUSH = 0.3;
/** Growth per player (index = players - 1). */
const COUNT_BY_PLAYERS = [1, 1.35, 1.7, 2.0];
const HP_BY_PLAYERS = [1, 1.15, 1.3, 1.45];
const BOSS_HP_BY_PLAYERS = [1, 1.7, 2.4, 3.1];

export type EnemyType =
  | "goblin" | "orc" | "shaman" | "slime" | "slugling" | "ogre" | "warlord" | "hexer" | "imp" | "rift"
  | "skelet" | "hollow" | "necromancer" | "frostzombie" | "tinyzombie" | "gravelord" | "lich"
  | "wogol" | "chort" | "cultist" | "magma" | "emberling" | "archdemon" | "pyrelord"
  | "barrel" | "frostbarrel"
  | "leaper" | "archer" | "seer" | "lancer" | "burster" | "stalker" | "spitter" | "haunt" | "napper" | "bomber" | "giant" | "rival";
/** The order matters: browsers are sent an enemy's kind as its place in this list. New kinds go at the end. */
export const ENEMY_TYPES: EnemyType[] = [
  "goblin", "orc", "shaman", "slime", "slugling", "ogre", "warlord", "hexer", "imp", "rift",
  "skelet", "hollow", "necromancer", "frostzombie", "tinyzombie", "gravelord", "lich",
  "wogol", "chort", "cultist", "magma", "emberling", "archdemon", "pyrelord",
  "barrel", "frostbarrel",
  "leaper", "archer", "seer", "lancer", "burster", "stalker", "spitter", "haunt", "napper", "bomber", "giant", "rival",
];
/**
 * Enemies that jump and shoot, met in packs on the open floors of every level (the seer from Level 2, the lancer on
 * Level 3). Each has a colour of its own.
 */
export const EXTRA_FOES: EnemyType[][] = [["leaper", "archer", "burster", "spitter", "bomber"], ["leaper", "archer", "burster", "spitter", "seer", "bomber"], ["leaper", "archer", "burster", "spitter", "seer", "lancer", "bomber"]];
/** The bomber: runs at a player, much faster than other enemies, and blows itself up. Within `start` metres it stops and swells for its `warn`; the blast reaches `r`. Killed first, it only pops. */
export const BOMBER = { start: 1.5, r: 2.3 };
/** How often an ordinary pack member is one of them. */
export const EXTRA_SHARE = 0.3;
/**
 * What enemies shoot. `bolt`: straight and quick. `orb`: slow, turns after the nearest player for `life` seconds,
 * then fades. `shard`: thrown four ways by a burster as it dies. Speeds in tiles a second; `turn` in radians a second.
 */
export const BOLT = {
  bolt: { speed: 9, r: 0.25, life: 1.6, turn: 0 },
  orb: { speed: 3.2, r: 0.4, life: 4.5, turn: 2.2 },
  shard: { speed: 6.5, r: 0.25, life: 1.3, turn: 0 },
  /** A spitter's glob: slow enough to walk round, and it comes with no warning on the floor. */
  glob: { speed: 4, r: 0.38, life: 3.2, turn: 0 },
} as const;
export type BoltKind = keyof typeof BOLT;
export const BOLT_KINDS: BoltKind[] = ["bolt", "orb", "shard", "glob"];
/** A leaper's jump: from how far, how wide it lands. A lancer's beam: how long and wide. An archer shoots from this far. */
/** `warn`: the least time between the crouch and the landing, elite or not: it crouches, then is in the air for the last `air` seconds. */
export const LEAP = { from: 8, r: 1.9, warn: 0.95, air: 0.4 };
export const LASER = { len: 13, width: 0.9 };
export const SHOOT = { from: 9, near: 4 };
/**
 * What each level sends at you, by the job it does in a wave: one that lunges, one that charges, one that casts
 * from afar, a big one and a small one that hurt by touch; and the bodies its boss can have.
 */
export const LEVEL_FOES: { lunge: EnemyType; charge: EnemyType; cast: EnemyType; big: EnemyType; small: EnemyType; bosses: EnemyType[] }[] = [
  { lunge: "goblin", charge: "orc", cast: "shaman", big: "slime", small: "slugling", bosses: ["ogre", "warlord", "hexer"] },
  { lunge: "skelet", charge: "hollow", cast: "necromancer", big: "frostzombie", small: "tinyzombie", bosses: ["gravelord", "lich"] },
  { lunge: "wogol", charge: "chort", cast: "cultist", big: "magma", small: "emberling", bosses: ["archdemon", "pyrelord"] },
];
/**
 * Enemy numbers on floor 1. `cost` is what it takes from a room's budget. `touch` enemies show no warning:
 * they hurt by running into you. `boss` enemies are built from attack parts (see BOSS).
 */
export const ENEMIES: Record<EnemyType, { hp: number; speed: number; r: number; cost: number; dmg: number; warn: number; rest: number; touch?: boolean; boss?: boolean; ai?: "bomb" | "lunge" | "charge" | "jump" | "shoot" | "orb" | "laser" | "spit"; burst?: boolean; blinks?: boolean; slow?: boolean; prop?: boolean; ail?: Ail }> = {
  /** Chaser: runs at you and lunges. */
  goblin: { hp: 30, speed: 3.5, r: 0.4, cost: 1, dmg: 8, warn: 0.8, rest: 1.2, ai: "lunge" },
  /** Charger: lines you up and dashes. */
  orc: { hp: 60, speed: 2.7, r: 0.45, cost: 3, dmg: 14, warn: 0.8, rest: 3.5, ai: "charge", ail: "stun" },
  /** Caster: keeps away and drops a blast where you stand. */
  shaman: { hp: 40, speed: 2.5, r: 0.4, cost: 3, dmg: 12, warn: 1.0, rest: 3.5, slow: true },
  /** Slow blob that hurts and poisons by touch. */
  slime: { hp: 34, speed: 2.6, r: 0.42, cost: 1, dmg: 5, warn: 0, rest: 1.4, touch: true },
  /** Small, quick, weak; comes in numbers and hurts by touch. */
  slugling: { hp: 14, speed: 3.8, r: 0.3, cost: 0.5, dmg: 3, warn: 0, rest: 1.4, touch: true },
  /** Boss body, Brute: slow, tough, hurts to touch. */
  ogre: { hp: 1100, speed: 2.6, r: 1.0, cost: 0, dmg: 9, warn: 0.8, rest: 1, touch: true, boss: true },
  /** Boss body, Skirmisher: fast and always on you. */
  warlord: { hp: 900, speed: 3.9, r: 0.8, cost: 0, dmg: 8, warn: 0.8, rest: 1, touch: true, boss: true },
  /** Boss body, Caster: keeps away and teleports. */
  hexer: { hp: 800, speed: 2.8, r: 0.8, cost: 0, dmg: 0, warn: 0.8, rest: 1, boss: true, blinks: true },
  // Level 2, the Restless Crypt. Health and damage still grow with the floor, so these start near Level 1's numbers.
  /** Skeleton: a quicker lunge with less warning. */
  skelet: { hp: 26, speed: 4.1, r: 0.4, cost: 1, dmg: 9, warn: 0.7, rest: 1.1, ai: "lunge", ail: "bleed" },
  /** Hollow: a pumpkin-headed charger. */
  hollow: { hp: 65, speed: 2.9, r: 0.45, cost: 3, dmg: 15, warn: 0.75, rest: 3.2, ai: "charge", ail: "stun" },
  /** Necromancer: a caster whose blast comes a little sooner. */
  necromancer: { hp: 40, speed: 2.5, r: 0.4, cost: 3, dmg: 13, warn: 0.95, rest: 3.2, ail: "silence" },
  /** Frost zombie: slow, very tough, hurts by touch. */
  frostzombie: { hp: 55, speed: 2.3, r: 0.42, cost: 1.5, dmg: 7, warn: 0, rest: 1.4, touch: true, slow: true },
  /** Tiny zombie: fast and frail, in numbers. */
  tinyzombie: { hp: 12, speed: 4.2, r: 0.3, cost: 0.5, dmg: 3, warn: 0, rest: 1.3, touch: true },
  /** Boss body, Brute of the crypt. */
  gravelord: { hp: 1200, speed: 2.5, r: 1.0, cost: 0, dmg: 10, warn: 0.8, rest: 1, touch: true, boss: true },
  /** Boss body, Caster of the crypt: keeps away and blinks. */
  lich: { hp: 850, speed: 2.8, r: 0.8, cost: 0, dmg: 0, warn: 0.8, rest: 1, boss: true, blinks: true },
  // Level 3, the Ember Crown.
  /** Wogol: the fastest lunge in the tower. */
  wogol: { hp: 32, speed: 4.2, r: 0.4, cost: 1, dmg: 9, warn: 0.65, rest: 1.0, ai: "lunge", ail: "bleed" },
  /** Chort: a heavy charger. */
  chort: { hp: 70, speed: 3.0, r: 0.45, cost: 3, dmg: 16, warn: 0.7, rest: 3.0, ai: "charge", ail: "stun" },
  /** Cultist: a caster with the shortest warning. */
  cultist: { hp: 42, speed: 2.6, r: 0.4, cost: 3, dmg: 13, warn: 0.85, rest: 3.0, ail: "root" },
  /** Magma blob: hurts by touch. */
  magma: { hp: 45, speed: 2.6, r: 0.42, cost: 1.5, dmg: 6, warn: 0, rest: 1.3, touch: true, slow: true },
  /** Emberling: tiny, quick, hurts by touch. */
  emberling: { hp: 14, speed: 4.3, r: 0.3, cost: 0.5, dmg: 3, warn: 0, rest: 1.3, touch: true },
  /** Boss body, Skirmisher of the crown. */
  archdemon: { hp: 1000, speed: 3.9, r: 1.0, cost: 0, dmg: 9, warn: 0.8, rest: 1, touch: true, boss: true },
  /** Boss body, Caster of the crown: keeps away and blinks. */
  pyrelord: { hp: 900, speed: 3.0, r: 0.8, cost: 0, dmg: 0, warn: 0.8, rest: 1, boss: true, blinks: true },
  /** Runner: never attacks, only runs from you until its time is up (Bounty, Treasure Thief). */
  imp: { hp: 40, speed: 5.0, r: 0.35, cost: 0, dmg: 0, warn: 0, rest: 0 },
  /** A rift in a Portal Siege: stands still and lets enemies through until it is broken. */
  rift: { hp: 110, speed: 0, r: 0.8, cost: 0, dmg: 0, warn: 0, rest: 0 },
  /** A powder barrel: any hit sets it off, and the blast hurts enemies and players alike. */
  barrel: { hp: 1, speed: 0, r: 0.45, cost: 0, dmg: 0, warn: 0, rest: 0, prop: true },
  /** A frost barrel: any hit bursts it, freezing enemies and all but freezing players in its radius. */
  /** Leaper: jumps onto where you stand. The circle shows where it lands. */
  leaper: { hp: 34, speed: 3.6, r: 0.4, cost: 2, dmg: 11, warn: 0.75, rest: 2.6, ai: "jump" },
  /** Archer: keeps away and shoots a quick bolt down a thin line. */
  archer: { hp: 28, speed: 2.8, r: 0.4, cost: 2, dmg: 9, warn: 0.65, rest: 2.4, ai: "shoot" },
  /** Seer: sends a slow orb that follows the nearest player for a while. */
  seer: { hp: 36, speed: 2.4, r: 0.4, cost: 3, dmg: 10, warn: 0.7, rest: 4, ai: "orb" },
  /** Lancer: draws a long line, then fires a beam down all of it at once. */
  lancer: { hp: 40, speed: 2.4, r: 0.4, cost: 3, dmg: 14, warn: 1.0, rest: 4, ai: "laser" },
  /** Burster: hurts by touch, and throws four shards up, down, left and right as it dies. */
  burster: { hp: 30, speed: 3.0, r: 0.42, cost: 1.5, dmg: 6, warn: 0, rest: 1.4, touch: true, burst: true },
  /** Spitter: keeps away and spits slow globs straight at you. No warning on the floor: the glob itself is the warning. */
  spitter: { hp: 30, speed: 2.7, r: 0.42, cost: 2, dmg: 9, warn: 0.65, rest: 2.2, ai: "spit" },
  /** The Haunt: comes out of the dark now and then. Very hard to kill, and it hits like a boss. */
  haunt: { hp: 1400, speed: 4.0, r: 0.9, cost: 0, dmg: 45, warn: 0, rest: 1.1, touch: true },
  // The bomber: a fast runner that blows itself up beside you (BOMBER).
  bomber: { hp: 22, speed: 5.4, r: 0.4, cost: 1.5, dmg: 16, warn: 0.7, rest: 1, ai: "bomb" },
  // The Giant of the colosseum (GIANT): met only by paying at its shrine.
  giant: { hp: 1500, speed: 3.3, r: 1.2, cost: 0, dmg: 12, warn: 0.8, rest: 1, touch: true, boss: true },
  // A player's stand-in during a Test of Skill: never seen, never moves. What hits it hits the player (TASK.pvp).
  rival: { hp: 1000, speed: 0, r: 0.4, cost: 0, dmg: 0, warn: 0, rest: 1 },
  // The Voidnapper. It never strikes: it seizes one player and carries them off (HAP.napper, stepNapper).
  napper: { hp: 260, speed: 5.4, r: 0.8, cost: 0, dmg: 0, warn: 0, rest: 1 },
  /** Boss body, Stalker: quick, leaps on players and throws fans of bolts and orbs. On any level. */
  stalker: { hp: 950, speed: 3.5, r: 0.85, cost: 0, dmg: 8, warn: 0.8, rest: 1, touch: true, boss: true },
  frostbarrel: { hp: 1, speed: 0, r: 0.45, cost: 0, dmg: 0, warn: 0, rest: 0, prop: true },
};
/**
 * Barrels. A fight room has them `chance` of the time, between `count` of them, `frost` of them frost barrels.
 * A powder barrel does `dmg` to enemies (growing with the floor like their health) and `hurt` to players within `r`;
 * a frost barrel freezes enemies for `freeze` seconds and slows players to `chill` of their speed for `chillSecs`.
 * A blast sets off other barrels in reach after `chain` seconds.
 */
export const BARREL = { chance: 0.6, count: [2, 4], frost: 0.35, r: 2.8, dmg: 40, hurt: 14, freeze: 3, chill: 0.2, chillSecs: 1.6, chain: 0.18 };
/** Enemies marked `slow` leave players at this share of their speed for this many seconds when they hurt them. */
export const SLOWED = { by: 0.6, secs: 2 };
const LUNGE = { start: 1.5, reach: 2.2, half: (35 * Math.PI) / 180, hop: 0.9 };
const CHARGE = { start: 8, len: 9, width: 1.2, time: 0.25 };
const BLAST = { r: 1.7, near: 3.5, far: 7.5 };
/**
 * Touch enemies: reach beyond their body, seconds they back off after a hit, and seconds a player
 * who was just touched cannot be touched again, so a swarm wears you down but cannot shred you.
 */
const TOUCH = { reach: 0.32, pause: 0.5, safe: 1.0 };
/** Seconds a portal shows before enemies step out of it. */
const PORTAL = 1;
/** The next wave comes when this share of the current one is dead, or after this many seconds. */
const NEXT_WAVE = { dead: 0.7, after: 12 };
/** Seconds everyone must stand on the elevator. */
const ELEVATOR = { r: 2.2, hold: 1 };

/** Elites: their attacks wind up in 70% of the time, three times the health (a champion six), and what each trait does. */
const ELITE = { warn: 0.55, hp: 3, championHp: 6, gold: 4, swift: 1.35, shielded: 0.6, molten: { r: 2.2, warn: 0.65, dmg: 10 }, split: 2 };
/** Room modifiers: Frenzy's speed and gold, Volatile's burst, Swarm Tide's size. */
const MODS = { frenzySpeed: 1.2, frenzyGold: 1.5, volatile: { r: 1.5, warn: 0.8, dmg: 6 }, swarm: 1.6 };
/** Bounty: seconds the imp stays, and the gold for catching it (plus so much a floor). Treasure Thief: seconds it stays. */
const BOUNTY = { secs: 20, gold: 25, perFloor: 8 };
const THIEF_SECS = 22;
/** Portal Siege: seconds between enemies from one rift, and how many enemies (for one player) stop the rifts for a while. */
const RIFT = { every: 4.5, cap: 5, first: 2 };
/** Ward the Crystal: its health for one player, how close a slime must be to gnaw it, and the damage and seconds between bites. */
const WARD = { hp: 140, reach: 1.4, bite: 2, every: 1.2 };
/** Cursed Bargain: damage taken is multiplied by this until the next floor. */
const CURSE = 1.25;
/** Closing Ring: damage for standing in the fire, and seconds between burns. */
const RING_BURN = { dmg: 5, every: 0.5 };
/** Spike Floor: damage of one stab. */
const SPIKE_DMG = 9;
/** Hold the Circle and Ward the Crystal: a new wave comes when this few enemies are left. */
const REFILL_AT = 2;
/** How close you must stand to a shrine or a slot machine to use it, and the seconds between spins. */
export const SHRINE = { reach: 2.5 };
export const SLOTS = { reach: 2.5, wait: 1.4 };
/** A returning arrow turns this far beyond the place it stopped. */
const RETURN_PAST = 1.6;
/** How close you must stand to gear on the floor to take it, and to the boss's door to use a herald key. */
const DROP_REACH = 1.5;
const HERALD_REACH = 6;
/** A reward chest: how close you must stand to open it. */
const CHEST_REACH = 1.8;

export type BossPart = "slam" | "sweep" | "charge" | "circles" | "summon" | "pools" | "leap" | "volley" | "orbs";
/**
 * Bosses. Each has three attacks from its body's list: one from the start, a second under two-thirds
 * health, a third (and more speed) under one-third. Damage numbers are for floor 1 and grow like any enemy's.
 */
const BOSS = {
  parts: {
    ogre: ["slam", "sweep", "charge", "summon", "pools"],
    warlord: ["sweep", "charge", "circles", "summon", "slam"],
    hexer: ["circles", "pools", "summon", "sweep", "slam"],
    gravelord: ["slam", "summon", "pools", "sweep", "charge"],
    lich: ["circles", "summon", "pools", "sweep", "slam"],
    archdemon: ["charge", "sweep", "slam", "circles", "pools"],
    pyrelord: ["pools", "circles", "slam", "charge", "sweep"],
    stalker: ["leap", "volley", "orbs", "sweep", "summon"],
    // Nothing that needs the floor's map: the colosseum is not on it.
    giant: ["slam", "leap", "charge", "sweep", "circles", "volley"],
  } as Record<string, BossPart[]>,
  names: {
    ogre: [["Grumblegut", "Mossback", "Old Thunderbelly", "Bonecruncher"], ["the Ogre King", "the Unwashed", "of the Keep"]],
    warlord: [["Captain Rustbucket", "Gnash", "Ironjaw", "Skullsplitter"], ["the Warlord", "the Bold", "of the Red Banner"]],
    hexer: [["Mother Mossmaw", "Wartnose", "Old Hex", "Granny Gristle"], ["the Bog Witch", "the Sly", "of the Crooked Staff"]],
    gravelord: [["Old Rotgut", "Sir Mouldric", "Gravejaw", "The Unburied Duke"], ["the Gravelord", "of the Deep Vault", "the Restless"]],
    lich: [["Archivist Null", "Mistress Hollowbone", "The Pale Abbot", "Candlewick"], ["the Lich", "of the Last Page", "the Unforgetting"]],
    archdemon: [["Cindermaw", "Lord Scorch", "Ashhorn", "The Furnace Prince"], ["the Archdemon", "of the Ember Crown", "the Unquenched"]],
    stalker: [["Quickfang", "The Grey Pounce", "Needle", "Longshadow"], ["the Stalker", "of the High Rafters", "the Unseen"]],
    giant: [["Gorm", "Old Hildebrand", "Urzak", "Big Maudlin"], ["the Giant", "the Mountain", "of the Sands"]],
    pyrelord: [["Mother Emberwick", "Kindlefinger", "The Coal Oracle", "Sootveil"], ["the Pyrelord", "of the Thousand Candles", "the Smiling"]],
  } as Record<string, string[][]>,
  /** Seconds between attacks in phases 1, 2 and 3. */
  gap: [1.9, 1.5, 1.1],
  /** Seconds the boss roars, untouchable, when a phase begins. */
  roar: 1.5,
  phaseSpeed: 1.15,
  slam: { r: 5, warn: 0.65, dmg: 18, open: 2.4 },
  /** Leap: onto a player; the circle shows where. Volley: a fan of bolts, wider each phase. Orbs: one slow orb after each player. */
  leap: { r: 3.4, warn: 1.0, dmg: 17, open: 0.8 },
  volley: { n: [5, 7, 9], spread: 0.22, warn: 0.6, dmg: 11 },
  orbs: { warn: 0.6, dmg: 12 },
  sweep: { r: 6, half: Math.PI / 2, warn: 0.5, dmg: 15 },
  charge: { len: 18, width: 3, warn: 0.45, dmg: 20, time: 0.4 },
  circles: { r: 3.2, warn: 0.65, dmg: 15 },
  summon: { base: 2, warn: 1.0 },
  pools: { base: 3, r: 2.8, warn: 0.55, dmg: 8, tick: 5, dur: 6 },
  /** Every this-many attacks, the boss uses a mechanic the party must answer together. */
  mechEvery: 3,
  /** Stunning Roar, Grasping Chains and Silencing Hex: light damage, and a stun, a root or a silence for those caught. */
  roarHit: { r: 6.5, warn: 0.7, dmg: 8 },
  chains: { r: 2.4, warn: 0.65, dmg: 8 },
  hex: { r: 9, half: Math.PI / 3, warn: 0.7, dmg: 8 },
  /** Crossfire: four lines out from the boss, then four more between them. Stand in a gap, then move. */
  cross: { len: 16, width: 2.6, warn: 0.7, gap: 0.6, dmg: 16 },
  /** Cataclysm (from phase 2): a huge blast around the boss. Run out of it or roll through the moment it lands. It hits very hard. */
  nova: { r: 10, warn: 1.5, dmg: 36, open: 2 },
  /** Shared Doom (two players or more): a circle follows one player. Its damage is `each` times the party, split between everyone inside: bundle up. */
  stack: { r: 3.6, warn: 2.0, each: 13 },
  /** Chain Spark (two players or more, from phase 2): a circle follows every player and hurts everyone in it if two or more are inside: spread out. */
  spread: { r: 3.4, warn: 1.8, dmg: 18 },
  /** The caster body keeps this far away and teleports this often. */
  hexer: { near: 4, far: 8, blink: 6 },
};

// ---------------------------------------------------------------- types

/** `void`: carried off by the Voidnapper to the void, a place apart, until they find the door back. Nothing on the floor can touch them. */
export type PlayerState = "alive" | "downed" | "ghost" | "void";

export interface Player {
  id: string;
  name: string;
  cls: ClassId;
  x: number;
  y: number;
  aim: number;
  hp: number;
  maxHp: number;
  mana: number;
  state: PlayerState;
  conn: boolean;
  goneAt: number;
  /** Time each ability is ready again. */
  ready: Partial<Record<AbilityId, number>>;
  rollReady: number;
  rollUntil: number;
  invulnUntil: number;
  avatarUntil: number;
  armourUntil: number;
  /** Damage taken is multiplied by `taken` until `takenUntil` (Rebirth Light, Blink). */
  taken: number;
  takenUntil: number;
  poisonUntil: number;
  poisonNext: number;
  /** No touch can hurt this player until then. */
  touchSafe: number;
  bleedLeft: number;
  revive: number;
  downs: number;
  soloRevive: boolean;
  /** The Monk's own once-per-run revive. */
  selfRevive: boolean;
  /** The level on which the Monk last revived a friend. */
  ressLevel: number;
  potions: number;
  manaPots: number;
  feather: boolean;
  gold: number;
  gotChest: boolean;
  gotBossChest: boolean;
  /** What the player wears, the Lesser Blessings they hold, and what those add up to. */
  gear: Partial<Record<Slot, Item>>;
  sigils: string[];
  st: Stats;
  powers: Set<PowerId>;
  /** Rewards earned and not yet chosen. */
  pending: Pending[];
  /** Gear this floor's shopkeeper offers this player. */
  stock: { item: Item; price: number; sold: boolean }[];
  /** Cursed Bargain: takes more damage until the next floor. */
  cursed: boolean;
  /** Has traded at this floor's shrine. */
  shrineUsed: boolean;
  /** Secret keys, chaos orbs and herald keys carried. */
  keys: number;
  orbs: number;
  heraldKeys: number;
  /** Has opened this floor's secret chest. */
  gotSecret: boolean;
  /** Slowed (a shaman's hex, a frost zombie, magma, a frost barrel): until when, and to what share of speed. */
  slowUntil: number; slowBy: number;
  /** The backpack: gear kept but not worn. */
  bag: Item[];
  /** Stunned, rooted, silenced or bleeding until these times; when the next bleed tick lands; and when a new stun can land. */
  stunUntil: number; rootUntil: number; silenceUntil: number; bleedUntil: number; bleedNext: number; stunSafe: number;
  /** A Monk who passed the test of faith: abilities hit harder for the rest of the run. */
  faith?: boolean;
  /** This ghost died (and so must be paid for at the lift), not merely joined late or dropped out. */
  fell?: boolean;
  /** Stats won from class trials, for the rest of the run. */
  boons: [StatId, number][];
  /** Has this player opened this floor's hidden chest? */
  gotHidden: boolean;
  /** Blessings in force, and the fights each has left. */
  bless: { id: BlessId; left: number }[];
  /** How many times each level-up upgrade has been picked. */
  ups: Record<UpId, number>;
  /** The slot machine will not take another coin before this time. */
  spinAt: number;
  /** Has a Legendary been offered to this player yet? */
  sawLegend: boolean;
  /** Last Stand has been used in this room. */
  standUsed: boolean;
  /** Abilities with more than one charge: how many are ready, and when the next one will be. */
  charges: Partial<Record<AbilityId, { n: number; at: number }>>;
  /** A shield soaks damage before health does. */
  shield: number;
  /** When the player last moved (Stillwater Blade), a roll's bonus waiting to be used, and timed boosts. */
  movedAt: number;
  rollBuff: number;
  rollBuffAt: number;
  fastUntil: number;
  /** What the travelling merchant has for this player: the piece, its price, what has been paid to hold it, and whether it is sold. */
  wares: { item: Item; price: number; paid: number; sold: boolean }[];
  /** How many times this player has paid the merchant for other wares on this run. */
  rerolls: number;
  /** Skill points spent, the rank of each ability (0 to 3) and the fork chosen for each (see FORKS). */
  spent: number; ranks: Ranks; forks: Forked;
  /** A Shield Bash held up as a Bulwark blocks until this time at the latest. */
  /** How many times each of a peddler's services has been bought on this run. */
  svc: Partial<Record<ServiceId, number>>;
  /** A pickaxe, and the ore mined with it and not yet sold. */
  pick: boolean; ore: number;
  /** Pools drunk from on this run, as "floor:pool". */
  wells: string[];
  /** Reforges taken at the forge, and how many times each; a count of swings for Thunderclap. */
  forges: Forges;
  forgeSwings: number;
  /** A Crusader's blessing, a Ranger's tonic and a Wizard's attunement on this player last until these times. */
  guardUntil: number; tonicUntil: number; attuneUntil: number;
  /** The wild Legendaries: counts of basic attacks, the Halo's and the Orrery's clocks, the ring of icicles, and when the Stormcoat next strikes. */
  starHits?: number; faultHits?: number; haloUntil?: number; haloNext?: number; haloDmg?: number; satNext?: number; satTold?: number; iceRing?: number; iceDmg?: number; iceNext?: number; stormNext?: number;
  /** Staff of Communion: abilities hit harder until this time. Trapper's Boots: metres walked since the last trap. Lightning Rod: when the next bolt falls. */
  empowerUntil?: number; walked?: number; rodNext?: number;
  /** The Bellows: when Flame Thrower last burned, and since when it has burned without a break. */
  flameTick?: number; flameSince?: number;
  /** Wears a Spell Charm, and which of its five ways is chosen. */
  charm?: boolean; charmPick?: string;
  /** Giant's Hearts eaten this run, and the floor the last one was eaten on (one a floor). */
  hearts?: number; heartFloor?: number; momKills?: number;
  /** Holds a Transmigrate Scroll. */
  scroll?: boolean;
  /** Out of the Task Master's test for now: cannot act or be hit. Wears the crown won in a Test of Skill. */
  taskOut?: boolean; crown?: boolean;
  /** The charm's clocks: a Fire Spirit, a Pilgrim's Path, a Mending Staff, a Titan's Blessing, drawing a Focus Shot. */
  spiritUntil?: number; trailNext?: number; pilgrimUntil?: number; orbsUntil?: number; titanUntil?: number; drawUntil?: number; danceNext?: number; danceA?: number;
  /** The void weapon may open its next singularity at this time. */
  voidAt?: number;
  /** In the void: where the door back is, and where on the floor they were taken from. */
  void?: { door: { x: number; y: number }; from: { x: number; y: number } } | null;
  /** Blink's faster mana lasts until this time. */
  blinkRegenUntil: number;
  /** The class's knack (see KNACK) lasts until this time; a Wizard's is spent by the next hit. */
  knackUntil: number;
  avengeUntil: number;
  resetAt: number;
  avatarBonus: number;
  chi: number; chiHits: number; orbitUntil: number; orbitNext: number; quickUntil: number;
  /** Counters and timers for the second wave of Legendaries. */
  momentum: number; hitInRoom: boolean; hitCount: number; swings: number; staffHits: number; icicles: number; double: number;
  wrath: number; aegisUntil: number; tauntAt: number; rollCharge: { n: number; at: number };
  /** Healing over time already received this second (it is capped). */
  healSec: number;
  healUsed: number;
  /** Monk combo: which hit comes next, and when the last one was. */
  combo: number;
  comboAt: number;
  /** Ranger: arrows left that hit harder. */
  sharp: number;
  /** A held ability in use. */
  chan: { k: AbilityId; since: number; next: number; to?: string; twin?: { k: AbilityId; since: number; next: number } } | null;
  beam: number;
  /** How far the browser may jump the player (roll, dash, blink) until `leapUntil`. */
  leap: number;
  leapUntil: number;
  /** Goes up whenever the server moves the player; older position reports are ignored. */
  epoch: number;
  lastInput: number;
  moving: boolean;
  stats: { dmg: number; taken: number; kills: number; downs: number; revives: number; healed: number };
}

interface Status {
  poison: { dps: number; until: number }[];
  bleedDps: number; bleedUntil: number;
  burnDps: number; burnUntil: number;
  chill: number; chillUntil: number; frozenUntil: number; freezeImmune: number; shattered?: boolean; burnStacks?: number; elem?: number[];
  /** Crippled by a trap or caltrops until this time. */
  crippleUntil?: number;
  shockUntil: number;
  next: number;
  by: string;
}

interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  room: number;
  state: "chase" | "wind" | "dash" | "rest" | "stun";
  until: number;
  face: number;
  target: string | null;
  retarget: number;
  taunt: string | null;
  tauntUntil: number;
  ready: number;
  touchAt: number;
  hitBy: Map<string, number>;
  vx: number;
  vy: number;
  pushUntil: number;
  moved: boolean;
  st: Status;
  /**
   * On an open floor: the pack it belongs to; whether it has yet to notice the party; whether it is too far from
   * every player to matter this tick; and the chest it leaves when it dies.
   */
  pack?: number;
  idle?: boolean;
  asleep?: boolean;
  loot?: RewardKind;
  /** An elite's traits; `champion` marks the one that guards a chest. */
  elite?: EliteTrait[];
  champion?: boolean;
  /** On an open floor: the goal place this captain or seal guard belongs to. */
  mark?: number;
  /** Struck by a Thunderbolt: takes more damage until this time. */
  exposedUntil?: number;
  /** A boss's stuns so far in this run of them, and when the count starts again (BOSS_STUN). */
  stunWorn?: number; stunReset?: number;
  /** On an open floor: called up by the floor's event. */
  ev?: boolean;
  /** Called up by mining; the floor's guardian; the Haunt, and when it last hurt someone or was hurt. */
  mob?: boolean; warden?: boolean; haunt?: boolean; stir?: number;
  /** The Mad Sorcerer, and when he next throws out his ring of shards. */
  sorc?: boolean; sorcNext?: number; sorcN?: number;
  /** The Voidnapper: who it is after, whether it has them, since when, and which way it drags them. */
  napper?: { target: string; held: boolean; t0: number; a: number };
  /** Experience the party gets when it dies. */
  xp?: number;
  /** Mark of Mercy: until when hitting this enemy heals the hitter. */
  markUntil?: number;
  /** A fleeing imp: what it is worth and when it gets away. */
  runner?: { kind: "bounty" | "thief"; until: number };
  goal?: { x: number; y: number; until: number };
  /** Carries no gold: it came from a rift or an endless wave, which must not be a way to farm gold. */
  poor?: boolean;
  /** Goes for the crystal instead of the players (Ward the Crystal). */
  sieger?: boolean;
  /** A quick one of its kind: a shorter warning and a faster walk. */
  quick?: boolean;
  /** A rift's next enemy. */
  nextSpawn?: number;
  /** How much harder it hits than its kind (the Giant, by level). In a Test of Skill: the player this stands in for. */
  hard?: number; rival?: string;
  boss?: { herald?: boolean; name: string; parts: BossPart[]; phase: number; next: number; last: string; roarUntil: number; blinkAt: number; count?: number; lastMech?: string;
    /** When it next lets fly its own ranged attack; the storm of shots (the last boss, last phase): until when, the next spiral shot and ring, and the spiral's angle; the next quake (the second boss). */
    shootAt?: number; hellUntil?: number; hellNext?: number; hellRing?: number; hellA?: number; hellDone?: boolean; quakeAt?: number };
}

interface Telegraph {
  /** A rock of a quake: drawn falling from above. */
  rock?: boolean;
  id: number;
  shape: "cone" | "line" | "circle" | "portal";
  x: number;
  y: number;
  a: number;
  r: number;
  l: number;
  w: number;
  half: number;
  ms0: number;
  dur: number;
  end: number;
  dmg: number;
  src: number;
  spawn?: EnemyType;
  elite?: EliteTrait[];
  champion?: boolean;
  /** On an open floor: the goal place this captain or seal guard belongs to. */
  mark?: number;
  /** Struck by a Thunderbolt: takes more damage until this time. */
  exposedUntil?: number;
  /** On an open floor: called up by the floor's event. */
  ev?: boolean;
  /** Called up by mining; the floor's guardian; the Haunt, and when it last hurt someone or was hurt. */
  mob?: boolean; warden?: boolean; haunt?: boolean; stir?: number;
  /** The Mad Sorcerer, and when he next throws out his ring of shards. */
  sorc?: boolean; sorcNext?: number; sorcN?: number;
  /** The Voidnapper: who it is after, whether it has them, since when, and which way it drags them. */
  napper?: { target: string; held: boolean; t0: number; a: number };
  runner?: "bounty" | "thief";
  /** The enemy that steps out carries no gold. */
  poor?: boolean;
  xp?: number;
  room: number;
  /** After it lands: the enemy hops forward (goblin), dashes along it (charges), stands open, or leaves a pool. */
  hop?: boolean;
  /** The enemy lands in the middle of the circle when it goes off. */
  leap?: boolean;
  /** Nobody is hurt by the shape itself: it only shows where a shot will fly. */
  aim?: boolean;
  /** Shots let fly along `a` when it goes off: how many, the angle between them, and their kind. */
  fire?: { n: number; spread: number; kind: BoltKind };
  dash?: number;
  open?: number;
  pool?: boolean;
  /** What a hit leaves on a player, and for how many seconds. */
  ail?: Ail; ailSecs?: number;
  /** Moves with this player until it lands. */
  follow?: string;
  /** Its damage is split between everyone inside: stand together. */
  share?: boolean;
  /** It only hurts when two or more players are inside: stand apart. */
  spread?: boolean;
}

/** A modified room's fight in progress: when it began, and how its clock, circle or crystal stands. */
interface ModState { m: RoomMod; t0: number; ms0: number; end?: number; hold?: number; ward?: number; wardMax?: number; done?: boolean; beat?: number; half?: number; tick?: number }

type ZoneKind = "aegis" | "sanctuary" | "caltrops" | "lava" | "pool" | "venom" | "balm";
interface Zone {
  id: number; kind: ZoneKind; x: number; y: number; r: number; until: number; ms0: number; dur: number; owner: string; next: number; left: number; dmg: number;
  /** Moves with this player; crawls toward the nearest enemy; holds enemies still each pulse; burns what it pushes out. */
  follow?: string; crawl?: boolean; root?: boolean; sun?: number; burned?: Set<number>; moved?: number;
  /** A reaction's pool: `blood` bleeds without crippling and is drawn red; `react` counts it against REACT.pools. */
  blood?: boolean; react?: boolean;
  /** From a path: enemy shots that touch it fly back; heals this many times as much; players inside take this share of damage; this many pulses at once; heals players this share of health a second. */
  mirror?: boolean; healTimes?: number; ward?: number; times?: number; warm?: number;
  /** Hallowed Ground: each pulse drags enemies to the middle. Viper's Pouch: caltrops that poison. */
  pullIn?: boolean; venom?: boolean; cold?: boolean;
}
interface Trap { id: number; x: number; y: number; armed: number; until: number; owner: string; r: number; turret?: boolean; next?: number; /** Freezes, no bleed. */ frost?: boolean; /** Hits this many times as hard. */ weak?: number }
interface Projectile {
  id: number; kind: "shot" | "venom" | "icicle" | "focus" | "wave" | "shield"; owner: string; x: number; y: number; vx: number; vy: number; left: number; r: number; dmg: number; hit: Set<number>;
  /** Bursting reforges on it (see REFORGES.burst). */
  burst?: number;
  /** A lesser venom arrow (Twin Fangs): its poison is this share of the usual. */
  weak?: number;
  /** How many more enemies it goes through, walls it bounces off and enemies it jumps to; whether it still splits or flies back. */
  pierce: number; bounce: number; chain: number; split: boolean; ret: boolean;
  /** The cast it came from, so one cast never has too many projectiles alive. */
  cast: number;
  /** Glacial Spike freezes at once; a Snowball grows as it flies; a Seeker arrow curves toward enemies. */
  freeze?: boolean; grow?: boolean; home?: boolean;
  /** One of several from a single basic attack: it gives no mana when it hits. */
  quiet?: boolean;
  /** How many times its usual size it is, when a weapon's style makes it bigger: sent so that browsers draw it so. */
  big?: number;
}

/** How many pieces of gear the backpack holds. */
export const BAG_SLOTS = 6;
/** A Challenge Room's waves. Each is led by an elite. */
export const CHALLENGE_WAVES = 3;
/** A hidden room: how near its cracked wall you must stand to break it, and the gold in its chest. */
export const HIDDEN = { reach: 4, gold: 20, goldPerFloor: 6 };
/** Par time for a floor in seconds: a base, more for each fight and for a boss. Beating it pays gold to everyone. */
export const PAR = { base: 45, fight: 40, boss: 80, gold: 15, goldPerFloor: 3 };
/** The par time for a floor: brisk play without dawdling beats it. */
export function parFor(f: Floor): number {
  // An open map: a minute, the walk through it at an easy pace, and four minutes of fighting.
  if (f.open) return Math.round(60 + f.open.path.length / 3 + 240);
  return PAR.base + PAR.fight * f.rooms.filter((r) => r.kind === "combat").length + (f.boss ? PAR.boss : 0);
}
/**
 * Open floors (the rebuilt tower: see maps.ts and docs/OPEN_MAPS.md). Packs of enemies wait about the map. A pack
 * is put down when a player first comes within `wake` tiles of its place; its enemies stand idle until one of them
 * sees a player within `aggro` (or is hurt), then the whole pack comes. An enemy more than `wake` from every player
 * is asleep: it does nothing and browsers are not told about it. An enemy with no player within `chase` gives up.
 * `packs` is how many places a floor of each kind has, each at least `apart` tiles from the next and `fromStart`
 * steps from the way in. A pack is `size` enemies for one player, more for a party, and is worth `xp` to the party.
 * `leaders` of them are led by an elite that leaves a chest: these kinds, in this order. `elite` is how often any
 * other pack has an elite at its head. `field` is how far, in steps, enemies can find their way round walls.
 */
export const OPEN = {
  wake: 30, aggro: 9, close: 4, chase: 22, field: 44,
  packs: { cave: 22, maze: 38, palace: 34, island: 30 }, apart: 13, apartBy: { cave: 13, maze: 10, palace: 10, island: 12 }, fromStart: 26, size: [5, 8], xp: 3,
  leaders: ["gear", "sigil", "gear", "forge", "gold"] as RewardKind[], elite: 0.12,
  /** Packs keep this far from the shop, shrine, slot machine and seals. */
  clearOf: 9,
  /** The way out counts as found when a player comes this near it; teleporting there needs no awake enemy within `chase`. */
  find: 12,
  /** The floor's goal: how near to stand to pull a lever or break a seal, the gold each player gets for finishing it (plus this much a floor), and how many enemies guard a seal (times the usual share for the party's size). */
  goal: { reach: 2.2, gold: 15, goldPerFloor: 4, ambush: 6 },
  /**
   * Events on the map. A challenge stone: `waves` waves of `wave` enemies (times the usual share for the party's size),
   * each led by an elite, for a rich chest. A circle to hold: stand inside its `r` for `hold` seconds in all while
   * `every` seconds bring `gang` more enemies, for a mystery chest.
   */
  event: {
    waves: 3, wave: 5, r: 3.5, hold: 20, every: 5, gang: 3,
    /** The burning ring: a challenge fought inside a ring this wide; outside it you burn. */
    ringR: 8,
    /** The crystal: keep it alive this many seconds. Its health, and what each bite takes. */
    guard: 25, crystalHp: 100, bite: 4, biteEvery: 1,
  },
  /** A dark floor: how often (from the second floor, never a boss floor). Browsers show only what is close. */
  dark: 0.18,
  /** How often a floor has a jackpot: one leader glows gold and its chest holds only Legendary gear. */
  jackpot: 0.07,
};
/**
 * What each class gets for playing its part well, for a few seconds.
 * Ranger: an attack dodged with a roll makes basic attacks come faster. Monk: healing anyone below half health makes
 * the Monk walk faster. Crusader: a blocked hit makes every hit after it lighter. Wizard: freezing an enemy makes the
 * Wizard's next hit stronger.
 */
export const KNACK = {
  ranger: { secs: 4, speed: 1.4 },
  monk: { secs: 4, haste: 1.3, below: 0.5 },
  crusader: { secs: 4, taken: 0.7 },
  wizard: { secs: 8, mult: 1.5 },
};
/**
 * Kinds of pack, from the old tower's twists. `chance` of an ordinary pack being of some kind, from `from` floor up.
 * Stampede: all chargers. Nest: casters and small ones. Swarm: half as many again, mostly small. Volatile: each one
 * bursts where it dies (the old Volatile's blast), and glows orange so you can tell.
 */
export const PACK_KIND = { chance: 0.3, from: 2, kinds: ["stampede", "nest", "swarm", "volatile"] as const, swarm: 1.5 };
export type PackKind = (typeof PACK_KIND.kinds)[number];
/**
 * Things that happen on an open floor without being asked for. Nothing in the game explains them.
 * Guardian: on some floors a guardian stands somewhere; after `secs` it is gone. Killed in time, it leaves a rich chest.
 * Pools: acid or lava on the ground (placed by the map maker); `dmg` every `every` seconds to a player standing in one.
 * Quake: the tower shakes and `rocks` rocks fall round each player, `warn` seconds after their shadows show.
 * Haunt: rarely, something comes out of the dark near the party. It leaves when it has neither hurt anyone nor been
 * hurt for `calm` seconds. Killed, it leaves a chest with a Legendary for each player.
 * Vein: mining takes `secs` with the miner standing by; `gang` enemies come every `every` seconds until it is done.
 */
/**
 * Every boss has a ranged attack of its own (`kind`), let fly every `every` seconds by phase, apart from its other attacks.
 * `hell`: the last boss of the tower, on reaching its last phase, stands and fills the room with shots for `secs` seconds:
 * `arms` spiral arms that turn by `turn` each `beat`, and a ring of `ring` slow shots every `ringEvery`. None of them seek: every one can be walked round.
 * `quake`: the second level's boss shakes the tower every `quake.every` seconds from its second phase on.
 */
export const BOSS_SHOTS = {
  every: [7, 5.5, 4.5], dmg: 8,
  kind: { ogre: "boulders", warlord: "fan", hexer: "spiral", gravelord: "cross", lich: "seekers", archdemon: "twinfan", pyrelord: "ring", stalker: "daggers", giant: "rocks" } as Partial<Record<EnemyType, string>>,
  hell: { secs: 10, arms: 5, beat: 0.25, turn: 0.29, ring: 12, ringEvery: 1.4, dmg: 7 },
  quake: { every: 30, first: 3 },
};
export const HAP = {
  guardian: { chance: 0.3, secs: 150, hp: 2 },
  pools: { dmg: 6, every: 0.5 },
  // A quake: on fewer floors and further apart than before; it goes on for `secs`, and every `every` seconds `rocks` rocks fall near each player.
  quake: { chance: 0.35, first: [90, 210], again: [200, 340], secs: 6, every: 0.75, rocks: 2, r: 1.5, warn: 1.25, dmg: 28, near: 1.6, spread: 6 },
  haunt: { chance: 0.08, after: [40, 110], calm: 30, from: [16, 22] },
  // The Voidnapper: at most once a run, `chance` on each floor until then. It comes `after` seconds in, from `from` metres off,
  // and makes for one player. Within `grab` metres it seizes them and drags them away at `drag` metres a second. If it is
  // not killed within `hold` seconds, that player is taken to the void and it is gone. It gives up after `tire` seconds
  // without a catch. In the void the door back is `door` metres from where you arrive, and you cannot stray more than `edge`.
  napper: { chance: 0.06, after: [50, 150], from: [14, 18], grab: 1.3, drag: 2.4, hold: 10, tire: 40, door: [45, 60], edge: 150, at: [1000, 1000], reach: 1.6 },
  vein: { secs: 14, every: 4, gang: 3, reach: 2.4, pick: 60, ore: 3, value: 30, valuePerTier: 6 },
  horde: { sizes: [4, 5, 6, 7, 8], secs: 120 },
};
/** What must be done on an open floor before its lift works: by the kind of map. */
export const GOAL_KIND = { cave: "hunt", maze: "levers", palace: "seals", island: "hunt" } as const;
export type GoalKind = (typeof GOAL_KIND)[keyof typeof GOAL_KIND];
/** Room states sent to browsers: 0 untouched, 1 fight under way, 2 cleared, 3 sealed until the boss is dead. */
export type RoomState = 0 | 1 | 2 | 3;

export interface Save {
  /** An open-map run, and the packs already met on its present floor. */
  open?: boolean;
  packsMet?: number[];
  /** Which of the floor's three goal places are done, and whether the way out has been found. */
  goalDone?: number[];
  liftFound?: boolean;
  eventDone?: boolean;
  /** The champion of this floor's vault is dead. */
  vaultDone?: boolean;
  seed: number;
  floor: number;
  ms0: number;
  level?: number;
  xp?: number;
  heraldOn?: boolean;
  heralds?: number;
  drops?: { id: number; x: number; y: number; item: Item }[];
  cleared: number[];
  pars?: number;
  /** The Voidnapper has already come in this run. */
  napped?: boolean;
  /** The Summoner has been paid in this run. */
  conjDone?: boolean; alt?: boolean; taskDone?: boolean; giantPaid?: boolean; giantDone?: boolean;
  quest?: QuestView | null; questChosen?: boolean; run?: QuestRun; escort?: World["escort"];
  players: { scroll?: boolean; crown?: boolean; hearts?: number; heartFloor?: number; charm?: boolean; charmPick?: string; rerolls?: number; spent?: number; ranks?: Ranks; forks?: Forked; wares?: { item: Item; price: number; paid: number; sold: boolean }[]; svc?: Partial<Record<ServiceId, number>>; pick?: boolean; ore?: number; wells?: string[]; forges?: Forges; faith?: boolean; fell?: boolean; bag?: Item[]; boons?: [StatId, number][]; keys?: number; orbs?: number; heraldKeys?: number; gotSecret?: boolean; gotHidden?: boolean; bless?: { id: BlessId; left: number }[]; ups?: Partial<Record<UpId, number>>; id: string; name: string; cls: ClassId; gear?: Partial<Record<Slot, Item>>; sigils?: string[]; pending?: Pending[]; sawLegend?: boolean; cursed?: boolean; shrineUsed?: boolean; hp: number; potions: number; manaPots: number; feather: boolean; gold: number; state: PlayerState; soloRevive: boolean; selfRevive: boolean; ressLevel: number; gotChest: boolean; gotBossChest: boolean; stats: Player["stats"] }[];
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const newStatus = (): Status => ({ poison: [], bleedDps: 0, bleedUntil: 0, burnDps: 0, burnUntil: 0, chill: 0, chillUntil: 0, frozenUntil: 0, freezeImmune: 0, shockUntil: 0, next: 0, by: "" });

/** Damage number colours sent to browsers: 0 plain, 1 critical, 2 poison, 3 bleed, 4 burn, 5 cold, 6 lightning, 7 a blade (drawn as plain). */
type Tint = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export class World {
  floor: Floor;
  floorNo: number;
  time = 0;
  players = new Map<string, Player>();
  enemies: Enemy[] = [];
  telegraphs: Telegraph[] = [];
  zones: Zone[] = [];
  traps: Trap[] = [];
  shots: Projectile[] = [];
  roomState: RoomState[] = [];
  /** Rooms with a fight under way. */
  locked = new Set<number>();
  /** Every room whose doors are shut: fights, and the reward room until its boss is dead. */
  shut = new Set<number>();
  /** Things everyone should hear about since the last snapshot. */
  events: any[] = [];
  /** Things only one player should hear about. */
  priv = new Map<string, any[]>();
  over: null | "dead" | "won" = null;
  /** True when something worth saving happened (a room cleared, a new floor). */
  dirty = false;
  /** True when browsers need the whole floor sent again. */
  newFloor = false;
  private rng: Rng;
  private nextId = 1;
  private waves = new Map<number, { left: number; size: number; started: number; pending: number; poor?: boolean; total?: number }>();
  private fields = new Map<string, Int16Array>();
  private history: { ms: number; pos: Map<number, [number, number]> }[] = [];
  private timers: { at: number; run: () => void }[] = [];
  private elevatorHeld = 0;
  private nowMs = 0;
  private sealed = -1;
  private booming = false;
  /** What each room pays when cleared ("" for rooms that pay nothing). */
  rewards: (RewardKind | "")[] = [];
  /** Each room's modifier ("" for none). */
  mods: (RoomMod | "")[] = [];
  /** Chests that appeared when a room was cleared, and who has opened each. */
  chests: { id: number; room: number; x: number; y: number; kind: RewardKind; opened: string[]; best?: Rarity; rich?: boolean }[] = [];
  /** This floor's quest (null: none), whether it has been chosen yet, and what the party carries between floors for quests. */
  quest: QuestView | null = null;
  private questChosen = false;
  run: QuestRun = noQuestRun();
  /** The character the party is escorting: where they are, their health, and the room they are sitting out a fight in (-1: following). */
  escort: { x: number; y: number; hp: number; maxHp: number; room: number } | null = null;
  /** The hidden room on this floor while its wall still stands, or -1. */
  private hiddenShut = -1;
  /** Seconds on the clock when this floor began, and how many floors the party has finished under par. */
  private floorT0 = 0;
  private floorMs0 = 0;
  pars = 0;
  private lastPar: { secs: number; par: number; won: number; gold: number } | null = null;
  /** The fight under way in a room with a modifier. */
  private modState = new Map<number, ModState>();
  /** Fork rooms the party gave up by walking into the other one. */
  private forkShut = new Set<number>();
  /** The party's shared level and the experience toward the next one. */
  partyLevel = 1;
  xp = 0;
  /** A locked chest that takes a secret key, on some floors. */
  secret: { x: number; y: number; room: number } | null = null;
  /** A herald key has been used on this floor's boss; and how many heralds the party has beaten. */
  heraldOn = false;
  heralds = 0;
  /** Gear a player has put down for a friend. */
  drops: { id: number; x: number; y: number; item: Item }[] = [];
  /** What this floor's shrine offers. */
  offers: Offer[] = [];

  /** On an open floor: where the packs wait, and which have been met. */
  /** Shots enemies have let fly. */
  bolts: { id: number; x: number; y: number; vx: number; vy: number; kind: BoltKind; dmg: number; until: number; src: number; friendly?: string }[] = [];
  packs: { id: number; x: number; y: number; met: boolean; loot?: RewardKind; mark?: number; vault?: boolean; kind?: PackKind; jackpot?: boolean }[] = [];
  /** An open floor's goal: three places, each 0 (to do), 1 (a seal's guards are up) or 2 (done). Null on a boss floor. */
  goal: { kind: GoalKind; spots: { x: number; y: number; state: 0 | 1 | 2 }[] } | null = null;
  /** This open floor's event: 0 waiting, 1 under way, 2 done. `wave` counts a challenge's waves; `held` the seconds a circle has been held. */
  event: { kind: "challenge" | "hold" | "crystal" | "ring" | "cursed" | "horde"; x: number; y: number; state: 0 | 1 | 2; wave: number; held: number; next: number; hp: number; lost?: boolean; burnAt: number } | null = null;
  /** Is this open floor a dark one? */
  get dark() { return this.open && this.floor.open?.theme !== "island" && !this.floor.boss && this.floorNo >= 2 && rng32(mix(this.seed, 9393, this.floorNo))() < OPEN.dark; }
  /** Has anyone found the way out of this open floor? */
  liftFound = false;
  /** The champion of this floor's vault is dead (so a reload does not bring it back). */
  vaultDone = false;

  /** `open` makes this a climb of the rebuilt tower: nine floors of open maps (caves, a labyrinth, palace halls). */
  constructor(public seed: number, floorNo = 1, public ms0 = 0, public open = false, /** The party has transmigrated: the second level is islands. */ public alt = false) {
    this.floorNo = floorNo;
    this.floor = open ? openAsFloor(seed, floorNo, alt) : makeFloor(seed, floorNo);
    this.rng = rng32(mix(seed, 977, floorNo));
    this.loadFloor([]);
    this.newFloor = false;
  }

  // ---------------------------------------------------------------- players

  addPlayer(id: string, name: string, cls: ClassId, asGhost = false): Player {
    const c = CLASSES[cls];
    const p: Player = {
      id, name, cls, x: 0, y: 0, aim: 0, hp: c.hp, maxHp: c.hp, mana: c.mana, state: asGhost ? "ghost" : "alive", conn: true, goneAt: 0,
      ready: {}, rollReady: 0, rollUntil: 0, invulnUntil: 0, avatarUntil: 0, armourUntil: 0, taken: 1, takenUntil: 0, poisonUntil: 0, poisonNext: 0, touchSafe: 0,
      bleedLeft: 0, revive: 0, downs: 0, soloRevive: true, selfRevive: cls === "monk", ressLevel: 0, potions: 1, manaPots: 0, feather: false, gold: START_GOLD,
      knackUntil: 0, rerolls: 0, spent: 0, ranks: {}, forks: {}, wares: [], svc: {}, pick: false, ore: 0, guardUntil: 0, tonicUntil: 0, attuneUntil: 0, blinkRegenUntil: 0, wells: [], forges: {}, forgeSwings: 0, gotChest: false, gotBossChest: false, gear: {}, sigils: [], st: noStats(), powers: new Set(), pending: [], stock: [], cursed: false, shrineUsed: false, charges: {}, shield: 0, movedAt: 0, rollBuff: 0, rollBuffAt: 0, fastUntil: 0, avengeUntil: 0, resetAt: 0, avatarBonus: 0, healSec: 0, healUsed: 0,
      chi: 0, chiHits: 0, orbitUntil: 0, orbitNext: 0, quickUntil: 0, momentum: 0, hitInRoom: false, gotHidden: false, slowUntil: 0, slowBy: 1, bag: [], boons: [], stunUntil: 0, rootUntil: 0, silenceUntil: 0, bleedUntil: 0, bleedNext: 0, stunSafe: 0, hitCount: 0, swings: 0, staffHits: 0, icicles: 0, double: 0, wrath: 0, aegisUntil: 0, tauntAt: 0, rollCharge: { n: 2, at: 0 }, keys: 0, orbs: 0, heraldKeys: 0, gotSecret: false, bless: [], ups: { area: 0, cd: 0, dur: 0 }, spinAt: 0, sawLegend: false, standUsed: false, combo: 0, comboAt: -9, sharp: 0, chan: null, beam: 0, leap: 0, leapUntil: 0, epoch: 1, lastInput: 0, moving: false,
      stats: { dmg: 0, taken: 0, kills: 0, downs: 0, revives: 0, healed: 0 },
    };
    this.players.set(id, p);
    this.place(p, this.players.size - 1);
    this.restock(p);
    // Someone who joins a run under way gets the levels the party has already earned.
    for (let i = 1; i < this.partyLevel; i++) this.levelCards(p);
    return p;
  }

  /** Put a player at the floor's start, a little apart from the others. */
  private place(p: Player, slot: number) {
    const a = (slot * Math.PI) / 2;
    this.teleport(p, this.floor.spawn.x + Math.cos(a) * 1.2, this.floor.spawn.y + Math.sin(a) * 1.2);
  }

  /** The server moves a player. Their browser is told, and older position reports are ignored. */
  private teleport(p: Player, x: number, y: number) {
    p.x = x; p.y = y; p.epoch++;
    this.tell(p.id, { k: "tp", x: round2(x), y: round2(y), e: p.epoch });
  }

  /** Put every player just inside the boss room's door. Used only by the developer's test start. */
  toBossDoor() {
    const boss = this.floor.boss;
    if (!boss) return;
    // Just outside the boss's door, in the room before it, so the boss is still asleep.
    const inner = this.floor.rooms[boss.room].doors[0];
    const at = this.floor.rooms[inner.to].doors.find((d) => d.to === boss.room) ?? inner;
    for (const p of this.players.values()) this.teleport(p, at.x, at.y);
  }

  private tell(id: string, ev: any) {
    let list = this.priv.get(id);
    if (!list) this.priv.set(id, (list = []));
    list.push(ev);
  }

  /** A player leaves the run for good. The fight carries on for the others, scaled to the smaller party. */
  removePlayer(id: string) {
    if (!this.players.delete(id)) return;
    this.priv.delete(id);
    for (const e of this.enemies) { if (e.target === id) e.target = null; if (e.taunt === id) e.taunt = null; }
    this.events.push({ k: "left", id });
  }

  setConnected(id: string, conn: boolean) {
    const p = this.players.get(id);
    if (!p) return;
    p.conn = conn;
    p.goneAt = this.time;
    p.lastInput = this.time;
    p.chan = null;
  }

  private get solo() { return this.players.size === 1; }
  private get level() { return Math.floor((this.floorNo - 1) / (this.open ? FLOORS_PER_LEVEL : 5)) + 1; }
  /** How many of the old tower's floors up this floor is, for how strong its enemies are: an open tower's nine floors span the same fifteen. */
  private get depth() { return this.open ? ((this.floorNo - 1) * (LAST_FLOOR - 1)) / (OPEN_FLOORS - 1) : this.floorNo - 1; }
  /** The floor the climb ends on. */
  /**
   * What this floor is worth: the floor of the old fifteen-floor tower it stands for (1, 3, 5, 6, 8, 10, 12, 13, 15 on
   * the nine open floors). Prices, gold, armour's worth and the level of gear all go by this, so a climb of nine floors
   * ends as rich and as hard as a climb of fifteen did.
   */
  get tier() { return Math.round(1 + this.depth); }
  get lastFloor() { return this.open ? OPEN_FLOORS : LAST_FLOOR; }
  /** The enemies of the level this floor is on. */
  private get foes() { return LEVEL_FOES[Math.min(LEVEL_FOES.length, this.level) - 1]; }
  private knack(p: Player, cls: ClassId) { return p.cls === cls && this.time < p.knackUntil; }
  /** Start (or renew) a class's knack. */
  private giveKnack(p: Player) {
    const fresh = this.time >= p.knackUntil;
    p.knackUntil = this.time + KNACK[p.cls].secs;
    if (fresh) this.events.push({ k: "knack", id: p.id });
  }
  private fastOf(p: Player) { return (p.hearts ? 1 + GIANT.speed : 1) * (this.time < (p.spiritUntil ?? 0) ? CHARM.spirit.haste : 1) * (this.knack(p, "monk") ? KNACK.monk.haste : 1) * (this.time < p.tonicUntil ? AID.tonic.haste : 1) * (1 + p.st.haste / 100) * (this.time < p.fastUntil ? POWER.potion.fast : 1) * (this.time < p.avengeUntil ? POWER.avenge.mult : 1) * (this.time < p.slowUntil ? p.slowBy : 1) * (this.time < p.stunUntil || this.time < p.rootUntil ? 0 : 1); }
  private speedOf(p: Player) { return CLASSES[p.cls].speed * this.fastOf(p) * (p.state === "downed" ? DOWN.crawl : 1); }
  private manaOf(p: Player) { return Math.round((CLASSES[p.cls].mana + p.st.mana) * (1 + GIANT.heart * (p.hearts ?? 0))); }
  /** Multipliers from gear and Lesser Blessings on basic attacks, on abilities, and on reach. */
  private B(p: Player) { return 1 + p.st.basic / 100; }
  private A(p: Player) { return (1 + p.st.ability / 100) * (this.time < (p.empowerUntil ?? 0) ? POWER.attunedStaff : 1); }
  private R(p: Player) { return 1 + p.st.reach / 100; }
  /** Multipliers from level-ups on how much ground an ability covers and how long it lasts. */
  private W(p: Player) { return 1 + (UP_STEP * p.ups.area) / 100; }
  private D(p: Player) { return 1 + (UP_STEP * p.ups.dur) / 100; }
  /** An ability's cooldown for this player: attack speed shortens the basic attack, cooldown recovery the rest. */
  private cdOf(p: Player, k: AbilityId) {
    const basic = k === CLASSES[p.cls].kit[0];
    const echo = k === CLASSES[p.cls].kit[4] && p.powers.has("echoStone") ? POWER.echoStone.cd : 1;
    const art = basic ? artOf(p.cls, p.gear.weapon) : undefined;
    const fk = p.forks[k] ? FORKS[k]?.[p.forks[k]!] : undefined;
    const ult = k === CLASSES[p.cls].kit[4] && !!p.charm;
    const ranked = (RANK_UTILITY.includes(k) ? 1 - RANK.cd * (p.ranks[k] ?? 0) : 1) * (ult && p.cls === "monk" ? CHARM.ressCd : 1) * (ult && p.charmPick === "snap" ? CHARM.snap.cd : 1);
    return ((fk?.cd ?? ABILITY[k].cd) * (fk?.cdTimes ?? 1) * ranked * echo * (art ? ARTS[art].cd : 1)) / (1 + (basic ? p.st.speed : p.st.ease) / 100) / (basic ? (this.time < p.quickUntil ? POWER.zapAllies.speed : 1) * (this.knack(p, "ranger") ? KNACK.ranger.speed : 1) : 1 + (UP_STEP * p.ups.cd) / 100);
  }

  /** Add up gear and Lesser Blessings. Called whenever either changes; the player's browser is told. */
  private recalc(p: Player) {
    const st = noStats();
    p.powers = new Set();
    for (const it of Object.values(p.gear)) {
      if (!it) continue;
      for (const [k, v] of it.stats) st[k] += v;
      for (const lid of [it.legend, it.legend2]) { const power = lid ? LEGENDS.find((l) => l.id === lid)?.power : undefined; if (power) p.powers.add(power); }
    }
    for (const id of p.sigils) { const sg = SIGILS.find((x) => x.id === id); if (sg) st[sg.stat] += sg.v; }
    for (const b of p.bless) for (const [k, v] of BLESSINGS[b.id].stats ?? []) st[k] += v;
    for (const t of tagBonuses(p.gear)) st[t.stat] += t.v;
    // A Monk who passed the test of faith.
    if (p.faith) st.ability += QUEST.faith.bonus;
    // What a class trial won.
    for (const [k, v] of p.boons) st[k] += v;
    // A second charge goes with the gear that gave it.
    for (const k of Object.keys(p.charges) as AbilityId[]) if (this.maxCharges(p, k) < 2) delete p.charges[k];
    st.ease = Math.min(EASE_CAP, st.ease);
    p.st = st;
    const max = Math.round(CLASSES[p.cls].hp * (1 + st.hp / 100) * (1 + GIANT.heart * (p.hearts ?? 0)) * (this.time < (p.titanUntil ?? 0) ? CHARM.titan.times : 1));
    if (max > p.maxHp && p.state === "alive") p.hp += max - p.maxHp;
    p.maxHp = max;
    p.hp = Math.min(p.hp, max);
    p.mana = Math.min(p.mana, this.manaOf(p));
    this.tell(p.id, { k: "gear", gear: p.gear, sigils: p.sigils, st, bag: p.bag, forges: p.forges, wells: p.wells });
    this.events.push({ k: "look", id: p.id, w: looksOf(p.gear), jet: p.powers.has("dragonBreath") ? 1 : 0 });
  }

  /** What the shopkeeper on this floor has for this player. */
  private restock(p: Player) {
    const shop = this.floor.shop;
    // The very first shop of the run sells no gear: potions, keys and orbs only.
    p.stock = shop && this.floorNo > 1 ? shopStock(this.rng, p.cls, this.tier, shop.kind === "peddler") : [];
    this.tell(p.id, { k: "stock", list: p.stock });
    // A merchant on this floor: what was held is still there, the rest is new.
    if (this.floor.open?.merchant) this.newWares(p, false);
    this.tell(p.id, { k: "wares", list: p.wares });
  }

  /** The merchant's wares for a player: what is held stays, the rest is new. `all`: sold pieces are replaced too. */
  private newWares(p: Player, all: boolean) {
    const kept = p.wares.filter((w) => w.paid > 0 && !w.sold);
    const slots = ["weapon", "offhand", "armour"] as const;
    void all;
    while (kept.length < MERCHANT.n) kept.push({ item: makeItem(this.rng, p.cls, slots[kept.length % 3], 3, this.tier), price: MERCHANT.price + MERCHANT.perTier * this.tier, paid: 0, sold: false });
    p.wares = kept;
  }

  /** Tell a player's browser everything about their gear and waiting rewards (after joining or coming back). */
  sync(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.tell(id, { k: "gear", gear: p.gear, sigils: p.sigils, st: p.st, bag: p.bag });
    this.tell(id, { k: "pending", list: p.pending });
    this.tell(id, { k: "stock", list: p.stock });
    this.tell(id, { k: "opened", ids: this.chests.filter((c) => c.opened.includes(id)).map((c) => c.id) });
    this.tell(id, { k: "bless", list: p.bless });
    this.tell(id, { k: "ups", ups: p.ups });
  }

  /** Give a player an enchantment (a shrine's or a slot machine's buff), or top one up. */
  private bless(p: Player, id: BlessId) {
    const have = p.bless.find((b) => b.id === id);
    if (have) have.left = BLESS_FIGHTS; else p.bless.push({ id, left: BLESS_FIGHTS });
    this.recalc(p);
    this.tell(p.id, { k: "bless", list: p.bless, got: id });
  }

  /** A fight is over: every blessing is one fight nearer its end. */
  private wearBlessings() {
    for (const p of this.players.values()) {
      if (!p.bless.length) continue;
      for (const b of p.bless) b.left--;
      const gone = p.bless.filter((b) => b.left <= 0);
      p.bless = p.bless.filter((b) => b.left > 0);
      if (gone.length) this.recalc(p);
      this.tell(p.id, { k: "bless", list: p.bless, lost: gone.map((b) => b.id) });
    }
  }

  /** Three cards for a new level. Each player picks their own. */
  /** Skill points a player has to spend: one for each party level after the first, one for each boss beaten before the last, less those spent. */
  pointsOf(p: Player) { return this.partyLevel - 1 + Math.floor((this.floorNo - 1) / (this.open ? FLOORS_PER_LEVEL : 5)) - p.spent; }

  /** Spend a skill point: a rank of an ability (what = "rank"), or one of its forks (what = the fork's name in FORKS). */
  skill(id: string, k: AbilityId, what: string) {
    const p = this.players.get(id);
    if (!p || !CLASSES[p.cls].kit.includes(k) || this.pointsOf(p) < 1) return;
    if (what === "rank") { if ((p.ranks[k] ?? 0) >= RANK.max) return; p.ranks[k] = (p.ranks[k] ?? 0) + 1; }
    else { if (p.forks[k] || !FORKS[k]?.[what]) return; if (p.chan?.k === k) this.stopChannel(p); p.forks[k] = what; }
    p.spent++;
    this.dirty = true;
    this.tell(id, { k: "skills", ranks: p.ranks, forks: p.forks, pts: this.pointsOf(p) });
  }

  private levelCards(p: Player) {
    p.pending.push({ id: this.nextId++, what: "level", cards: (Object.keys(UPS) as UpId[]).map((up) => ({ kind: "up" as const, up })), gold: 0 });
  }

  /** The whole party shares experience. Each new level, every player gets a pick of upgrades. */
  private gainXp(n: number) {
    if (this.partyLevel >= LEVEL_MAX) return;
    this.xp += n;
    while (this.partyLevel < LEVEL_MAX && this.xp >= xpNeed(this.partyLevel)) {
      this.xp -= xpNeed(this.partyLevel);
      this.partyLevel++;
      // A level is a skill point for every player.
      for (const p of this.players.values()) this.tell(p.id, { k: "skills", ranks: p.ranks, forks: p.forks, pts: this.pointsOf(p), level: 1 });
      this.events.push({ k: "level", lv: this.partyLevel });
    }
    if (this.partyLevel >= LEVEL_MAX) this.xp = 0;
    this.events.push(this.xpEvent());
  }
  private xpEvent() { return { k: "xp", xp: Math.round(this.xp * 10) / 10, need: xpNeed(this.level), lv: this.partyLevel, max: this.partyLevel >= LEVEL_MAX ? 1 : 0 }; }

  /** Pay a player a reward of some kind. Gear and Lesser Blessings wait for the player to choose; gold is paid at once. */
  private grant(p: Player, kind: RewardKind, atLeast: Rarity = 0, chest = 0, twist?: ChaosId, pieces = 0): void {
    const gold = (n: number) => Math.round(n * (1 + p.st.fortune / 100));
    if (kind === "mystery") {
      const roll = this.rng();
      if (roll < 0.5) return this.grant(p, "gear", 1, chest);
      if (roll < 0.8) return this.grant(p, "sigil", 0, chest);
      const n = gold(2 * (20 + 8 * this.tier));
      p.gold += n;
      return void this.tell(p.id, { k: "loot", text: `a heap of ${n} gold` });
    }
    if (kind === "sigil" && p.sigils.length + p.pending.filter((x) => x.what === "sigil").length >= SIGIL_MAX) kind = "gold";
    if (kind === "gold") {
      const n = gold(20 + 8 * this.tier);
      p.gold += n;
      const potion = this.rng() < POTION_LOOT.chance ? (this.rng() < POTION_LOOT.health ? "health" : "mana") : "";
      if (potion === "health") p.potions = Math.min(POTION.max, p.potions + 1); else if (potion) p.manaPots = Math.min(POTION.max, p.manaPots + 1);
      return void this.tell(p.id, { k: "loot", text: potion ? `${n} gold and a ${potion} potion` : `${n} gold` });
    }
    const alt = 15 + 5 * this.tier;
    if (kind === "forge") {
      // The forge needs something to work on.
      // The forge reworks your basic attack. With every reforge taken as often as it may be, it betters a piece you wear instead.
      let cards = reforgeCards(this.rng, p.cls, p.forges);
      if (!cards.length) cards = forgeCards(this.rng, p.cls, p.gear, this.tier);
      if (!cards.length) return this.grant(p, "gear", 1, chest);
      p.pending.push({ id: this.nextId++, what: "forge", cards, gold: alt, chest });
    } else if (kind === "sigil") p.pending.push({ id: this.nextId++, what: "sigil", cards: sigilCards(this.rng), gold: alt, chest });
    else if (kind === "arms") p.pending.push({ id: this.nextId++, what: "arms", cards: armsCards(this.rng, p.cls, this.tier), gold: alt, chest });
    else {
      // Everyone is offered one Legendary by the end of floor 2; a boss is generous too.
      const force = (this.floorNo >= 2 && !p.sawLegend) || (kind === "boss" && this.rng() < (this.heraldOn ? BOSS_LOOT.heraldLegend : BOSS_LOOT.legend));
      let floor = this.tier, least = (kind === "boss" || kind === "champion" ? Math.max(2, atLeast) : atLeast) as Rarity;
      // A chaos orb's better outcomes.
      if (twist === "ascend") least = Math.min(3, least + 1) as Rarity;
      if (twist === "jackpot") { least = 3; floor = this.floorNo - ((this.floorNo - 1) % 5) + 4; }
      // A chest holds one, two or (rarely) three pieces, and you may take them all. A chaos orb's Bounty adds one.
      const rich = kind === "boss" || kind === "champion" || chest === -5;
      // Two at the very most, unless a rule names a number of its own.
      const count = pieces ? Math.min(3, pieces + (twist === "bounty" ? 1 : 0)) : Math.min(2, lootCount(this.rng, rich) + (twist === "bounty" ? 1 : 0));
      let cards = lootCards(this.rng, p.cls, floor, least, force, count, kind === "boss" ? (this.heraldOn ? BOSS_LOOT.heraldMythic : BOSS_LOOT.mythic) : undefined);
      if (twist === "touched") cards = cards.map((c) => (c.kind === "gear" ? { kind: "gear" as const, item: chaosItem(this.rng, c.item) } : c));
      if (cards.some((c) => c.kind === "gear" && c.item.rarity === 3)) p.sawLegend = true;
      this.announce(p, cards);
      p.pending.push({ id: this.nextId++, what: "gear", cards, gold: 0, chest, all: true });
    }
    this.tell(p.id, { k: "pending", list: p.pending, fresh: 1 });
  }

  /** A player chooses from a waiting reward: card `i`, or the gold if `i` is -1. */
  pick(id: string, rewardId: number, i: number, sell = false, keep = false) {
    const p = this.players.get(id);
    const at = p ? p.pending.findIndex((x) => x.id === rewardId) : -1;
    if (!p || at < 0) return;
    const reward = p.pending[at];
    const card = reward.cards[i];
    if (i !== -1 && !card) return;
    if (reward.all) {
      // What a chest held is all yours: wear a piece (what you wore is scrapped), scrap it for gold, or scrap the lot.
      const scrap = (c: Card) => { if (c.kind === "gear") p.gold += scrapGold(c.item); };
      if (!card) { reward.cards.forEach(scrap); reward.cards = []; }
      else {
        if (sell) scrap(card);
        else if (card.kind !== "gear") return;
        else if (keep) { if (!this.stash(p, card.item)) return; }
        else this.wear(p, card.item);
        reward.cards.splice(i, 1);
      }
      if (!reward.cards.length) p.pending.splice(at, 1);
      this.recalc(p);
      return void this.tell(id, { k: "pending", list: p.pending });
    }
    // A level is not for sale: you must pick one of its cards.
    if (!card && reward.what === "level") return;
    p.pending.splice(at, 1);
    if (!card) p.gold += reward.gold;
    else if (card.kind === "up") { p.ups[card.up]++; this.tell(id, { k: "ups", ups: p.ups }); this.events.push({ k: "up", id, area: this.W(p) }); }
    else if (card.kind === "reforge") { p.forges[card.id] = Math.min(REFORGES[card.id].max, (p.forges[card.id] ?? 0) + 1); }
    else if (card.kind === "sigil") { if (p.sigils.length < SIGIL_MAX) p.sigils.push(card.id); else p.gold += reward.gold; }
    else {
      // The piece it replaces is sold for scrap.
      const old = p.gear[card.item.slot];
      // The forge remakes the piece you wear; anything else is put on, and what you wore goes to the backpack.
      if (reward.what === "forge") p.gear[card.item.slot] = card.item; else this.wear(p, card.item);
    }
    this.recalc(p);
    this.tell(id, { k: "pending", list: p.pending });
  }
  /** A player's armour: the class's own plus what their gear gives, and more for a while after Aegis. */
  private armourOf(p: Player) { return Math.max(0, CLASSES[p.cls].armour + p.st.armour) * (this.time < p.armourUntil ? AEGIS.armour : 1); }
  /** Can enemies see and hurt this player? */
  private inPlay(p: Player) { return p.state === "alive" && p.conn && !p.taskOut; }
  private isReady(p: Player, k: AbilityId) { return this.time >= (p.ready[k] ?? 0) - 0.08 && (this.maxCharges(p, k) < 2 || this.chargeOf(p, k).n > 0); }
  /** How many charges an ability holds for this player: two with the right Legendary, else one. */
  private maxCharges(p: Player, k: AbilityId) { return p.powers.has(`charge:${k}` as PowerId) || (k === "backflip" && p.forks.backflip === "twin") || (!!p.charm && ((k === "avatar" && p.charmPick === "bastion") || (k === "eruption" && p.charmPick === "twin"))) ? 2 : 1; }
  /** Mana a Spell Charm takes off an ability's cost. */
  private charmLess(p: Player, k: AbilityId) { return p.charm && k === "eruption" ? CHARM.eruptionMana : 0; }
  /** The charm's choice, if this is the wearer's ultimate. */
  private charmOf(p: Player, k: AbilityId): string | undefined { return p.charm && k === CLASSES[p.cls].kit[4] ? p.charmPick ?? "" : undefined; }
  /** Choose how the charm is worn. Once: after that the other four ways are closed for the rest of the run. */
  charmPick(id: string, pick: string) {
    const p = this.players.get(id);
    if (!p || !p.charm || p.charmPick || !(pick in CHARMS[p.cls].picks)) return;
    p.charmPick = pick; delete p.charges[CLASSES[p.cls].kit[4]];
    this.dirty = true;
  }
  private chargeOf(p: Player, k: AbilityId) { return (p.charges[k] ??= { n: this.maxCharges(p, k), at: 0 }); }
  /** Charges come back one at a time, each after the ability's cooldown. */
  private stepCharges(p: Player) {
    for (const k of Object.keys(p.charges) as AbilityId[]) {
      const c = p.charges[k]!, max = this.maxCharges(p, k);
      if (c.n < max && this.time >= c.at) { c.n++; c.at = this.time + this.cdOf(p, k); }
    }
  }
  /** Every ability ready again (Headhunter's Charm). The basic attack and held spells are left alone. */
  private resetCooldowns(p: Player) {
    for (const k of CLASSES[p.cls].kit.slice(1)) { p.ready[k] = 0; if (p.charges[k]) p.charges[k]!.n = this.maxCharges(p, k); }
    this.events.push({ k: "reset", id: p.id });
  }
  /** Healing over time (regeneration, gold that heals, a healing Aegis) is capped each second. */
  private trickle(p: Player, amount: number) {
    if (p.state !== "alive" || amount <= 0) return;
    const sec = Math.floor(this.time);
    if (sec !== p.healSec) { p.healSec = sec; p.healUsed = 0; }
    const room = Math.max(0, (p.maxHp * CAPS.healPerSec) / 100 - p.healUsed);
    const n = Math.min(amount, room, p.maxHp - p.hp);
    if (n > 0) { p.hp += n; p.healUsed += n; }
  }

  /** Hurt every enemy within `r` of a point, and show the burst. It counts as damage over time: no crits, no chain reactions. */
  private blast(by: Player, x: number, y: number, r: number, dmg: number, tint: Tint = 0) {
    for (const e of [...this.enemies]) if (Math.hypot(e.x - x, e.y - y) <= r + ENEMIES[e.type].r) this.hitEnemy(e, dmg, by, tint, true);
    this.events.push({ k: "burst", x: round2(x), y: round2(y), r: round2(r), c: tint });
  }
  /** A wave of light or force: it flies a short way through every enemy in its path. */
  // ---- reforges of a swung basic attack (see REFORGES)
  private forgeArc(p: Player) { return 1 + (p.forges.arc ?? 0) * REFORGES.arc.by; }
  private forgeReach(p: Player) { return 1 + (p.forges.reach ?? 0) * REFORGES.reach.by; }
  /** What a reforged blow does to each enemy it lands on: a shove, a bleed. */
  private forgeHit(p: Player, e: Enemy, blow: number) {
    if (!this.enemies.includes(e)) return;
    if (p.forges.knock && !this.fixed(e)) this.push(e, p.x, p.y, REFORGES.knock.push * p.forges.knock);
    if (p.forges.rend) this.bleed(e, (blow * REFORGES.rend.dmg * p.forges.rend) / BLEED.time, p);
  }
  /** What a reforged swing does besides its own blow: an echo a moment later, a wave thrown forward, a clap every third swing. */
  private forgeSwing(p: Player, aim: number, blow: number, inReach: (e: Enemy) => boolean) {
    const f = p.forges;
    if (f.echo) this.timers.push({ at: this.time + REFORGES.echo.gap, run: () => {
      if (p.state !== "alive") return;
      for (const e of [...this.enemies]) if (inReach(e)) this.hitEnemy(e, blow * REFORGES.echo.dmg * f.echo!, p, 7, false, false);
    } });
    if (f.wave) this.wave(p, aim, blow * REFORGES.wave.dmg * f.wave);
    if (f.clap && ++p.forgeSwings % REFORGES.clap.every === 0) {
      for (const e of [...this.enemies]) if (Math.hypot(e.x - p.x, e.y - p.y) <= REFORGES.clap.r + ENEMIES[e.type].r) this.hitEnemy(e, blow * REFORGES.clap.dmg * f.clap, p, 6, false, false);
      this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: REFORGES.clap.r, c: 6 });
    }
  }
  private wave(p: Player, aim: number, dmg: number) { this.fire(p, "wave", aim, POWER.wave.speed, POWER.wave.range, POWER.wave.r, dmg, true, 0, -1); }
  /** Drag an enemy toward a point, but not past it. */
  private pull(e: Enemy, toX: number, toY: number, dist: number) {
    if (this.fixed(e)) return;
    const d = Math.hypot(toX - e.x, toY - e.y), go = Math.min(dist, Math.max(0, d - 1));
    const a = Math.atan2(toY - e.y, toX - e.x);
    e.vx = (Math.cos(a) * go) / 0.15; e.vy = (Math.sin(a) * go) / 0.15; e.pushUntil = this.time + 0.15 + TICK / 2;
  }
  /** The enemies nearest a point, closest first, leaving some out. */
  private nearest(x: number, y: number, reach: number, n: number, not: (e: Enemy) => boolean = () => false): Enemy[] {
    return this.enemies.filter((e) => !not(e) && !this.isProp(e) && Math.hypot(e.x - x, e.y - y) <= reach).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)).slice(0, n);
  }
  /** Put a spike trap down for a player. */
  private layTrap(p: Player, x: number, y: number) {
    if (touches(this.floor, this.shut, x, y, 0.3)) return;
    const t: Trap = { id: this.nextId++, x, y, armed: this.time + (p.powers.has("barbed") ? 0 : TRAPS.arm), until: this.time + TRAPS.life, owner: p.id, r: TRAPS.r * this.W(p) };
    if (p.powers.has("turret")) { t.turret = true; t.until = t.armed + POWER.turret.secs; }
    const path = p.forks.traps;
    if (path === "frost") t.frost = true;
    if (path === "thrown") t.armed = this.time;
    if (path === "field") t.weak = FORK.trapField.dmg;
    this.traps.push(t);
    this.events.push({ k: "trap", id: t.id, x: round2(x), y: round2(y) });
    const mine = this.traps.filter((o) => o.owner === p.id);
    for (const old of mine.slice(0, Math.max(0, mine.length - (p.powers.has("barbed") ? POWER.barbed : TRAPS.max)))) this.removeTrap(old);
  }

  /** A browser reports where its player is. Checked for speed and walls only. */
  input(id: string, m: { x: number; y: number; a: number; e: number; mv?: boolean }) {
    const p = this.players.get(id);
    if (!p || p.state === "ghost" || m.e !== p.epoch) return;
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y) || !Number.isFinite(m.a)) return;
    const dt = Math.min(0.5, Math.max(TICK, this.time - p.lastInput));
    const allowed = this.speedOf(p) * 1.1 * dt + (this.time < p.leapUntil ? p.leap : 0) + 0.35;
    const moved = Math.hypot(m.x - p.x, m.y - p.y);
    if (p.state === "void" && p.void) {
      // The void has no walls: only an edge far out, and a door.
      const N = HAP.napper;
      if (moved > allowed || Math.hypot(m.x - N.at[0], m.y - N.at[1]) > N.edge) return void this.teleport(p, p.x, p.y);
      p.x = m.x; p.y = m.y; p.aim = m.a; p.moving = !!m.mv; p.lastInput = this.time;
      if (Math.hypot(p.x - p.void.door.x, p.y - p.void.door.y) <= N.reach) this.fromVoid(p);
      return;
    }
    // Held by the Voidnapper: they go where it goes.
    if (this.enemies.some((e) => e.napper?.held && e.napper.target === id)) { p.aim = m.a; p.lastInput = this.time; return; }
    if (moved > allowed || touches(this.floor, this.shut, m.x, m.y, 0.2)) {
      // Too fast or inside a wall: put them back where the server last had them.
      this.teleport(p, p.x, p.y);
      return;
    }
    if (moved > 0.02) p.movedAt = this.time;
    // Trapper's Boots: a trap for every few metres walked.
    if (p.powers.has("trapBoots") && p.state === "alive" && (p.walked = (p.walked ?? 0) + moved) >= POWER.trapBoots) { p.walked = 0; this.layTrap(p, m.x, m.y); }
    p.x = m.x; p.y = m.y; p.aim = m.a; p.moving = !!m.mv; p.lastInput = this.time;
  }

  /** Let the browser move the player up to `dist` metres in a jump over the next moment. */
  private allowLeap(p: Player, dist: number, secs: number) {
    p.leap = dist + 0.5;
    p.leapUntil = this.time + secs + 0.25;
  }

  /** Dodge roll. The browser moves the player; the server only starts the clock on it. */
  roll(id: string) {
    const p = this.players.get(id);
    if (!p || p.state !== "alive" || this.time < p.rollReady - 0.1 || this.time < p.stunUntil || this.time < p.rootUntil) return;
    // A giant cannot roll.
    if (p.powers.has("giant") && this.time < p.avatarUntil) return;
    if (p.powers.has("charge:roll")) {
      const c = p.rollCharge;
      if (c.n < 1) return;
      if (c.n === 2) c.at = this.time + ROLL.cd;
      c.n--;
      p.rollReady = this.time + ROLL.dur + 0.1;
    } else p.rollReady = this.time + ROLL.cd;
    const c0 = CLASSES[p.cls];
    if (p.powers.has("afterimage")) {
      // Afterimage: a copy stays where the roll began, and bursts.
      const at = { x: p.x, y: p.y }, A0 = POWER.afterimage;
      this.events.push({ k: "image", id, x: round2(at.x), y: round2(at.y), secs: A0.secs });
      this.timers.push({ at: this.time + A0.secs, run: () => this.blast(p, at.x, at.y, A0.r, c0.power * A0.dmg * this.A(p), 5) });
    }
    if (p.powers.has("fireRoll")) { const z = this.addZone("lava", p.x, p.y, POWER.fireRoll.r, POWER.fireRoll.secs, p); z.dmg = c0.power * POWER.fireRoll.dmg; }
    if (p.powers.has("shadowStep")) this.layTrap(p, p.x, p.y);
    if (p.powers.has("chillRoll")) {
      const chillNear = () => { for (const e of this.enemies) if (Math.hypot(e.x - p.x, e.y - p.y) <= POWER.rollChill.r + ENEMIES[e.type].r) for (let i = 0; i < POWER.rollChill.stacks; i++) this.chill(e); };
      chillNear();
      this.timers.push({ at: this.time + ROLL.dur, run: chillNear });
    }
    p.rollUntil = this.time + ROLL.dur + ROLL_GRACE;
    if (p.powers.has("rollHit")) p.rollBuff = 1;
    this.stopChannel(p);
    this.allowLeap(p, ROLL.dist, ROLL.dur);
    this.events.push({ k: "roll", id });
  }

  /** Drink a potion: "hp" or "mp". */
  potion(id: string, kind: "hp" | "mp" = "hp") {
    const p = this.players.get(id);
    if (!p || p.state !== "alive") return;
    if (kind === "mp") {
      const max = this.manaOf(p);
      if (p.manaPots < 1 || p.mana >= max) return;
      p.manaPots--;
      p.mana = Math.min(max, p.mana + max * POTION.mana);
    } else {
      if (p.potions < 1 || p.hp >= p.maxHp) return;
      p.potions--;
      if (this.run.faith && !this.run.faith.broken) { this.run.faith.broken = true; this.events.push({ k: "faith", broken: 1, by: p.name }); this.events.push(this.questEvent()); }
      const brewer = p.powers.has("potion");
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * POTION.heal * (brewer ? POWER.potion.heal : 1));
      if (brewer) p.fastUntil = this.time + POWER.potion.secs;
      if (p.powers.has("secondBreath")) {
        for (const k of CLASSES[p.cls].kit.slice(1)) if (p.ready[k]) p.ready[k]! -= POWER.secondBreath;
        for (const c of Object.values(p.charges)) c.at -= POWER.secondBreath;
        p.rollReady -= POWER.secondBreath;
      }
    }
    this.events.push({ k: "heal", id });
  }

  /** The interact key: open a chest if one is close. */
  act(id: string) {
    const p = this.players.get(id);
    const f = this.floor;
    if (!p || p.state !== "alive") return;
    const near = (o: { x: number; y: number } | null) => !!o && Math.hypot(p.x - o.x, p.y - o.y) <= 1.8;
    if (this.goalUse(p) || this.eventUse(p) || this.wellUse(p) || this.jumpUse(p) || this.veinUse(p)) return;
    // Gear a friend put down: take it, and leave what you wore in that slot in its place.
    const drop = this.drops.find((d) => Math.hypot(p.x - d.x, p.y - d.y) <= DROP_REACH);
    if (drop && !this.locked.size) {
      const old = p.gear[drop.item.slot];
      p.gear[drop.item.slot] = drop.item;
      this.recalc(p);
      this.events.push({ k: "dropx", id: drop.id });
      if (old) { drop.item = old; drop.id = this.nextId++; this.events.push(this.dropEvent(drop)); } else this.drops.splice(this.drops.indexOf(drop), 1);
      return;
    }
    // A reward chest left by a cleared room: each player opens it for their own reward.
    const chest = this.chests.find((c) => !c.opened.includes(id) && Math.hypot(p.x - c.x, p.y - c.y) <= CHEST_REACH);
    if (chest) {
      chest.opened.push(id);
      this.tell(id, { k: "opened", ids: this.chests.filter((c) => c.opened.includes(id)).map((c) => c.id) });
      return this.grant(p, chest.kind, chest.best ?? 0, chest.id, undefined, chest.rich ? lootCount(this.rng, true) : 0);
    }
    // A cracked wall: anyone can break it open, and the room behind it has a chest for everyone.
    if (this.hiddenShut >= 0 && !this.locked.size && doorsInto(f, this.hiddenShut).some((d) => Math.hypot(p.x - d.x, p.y - d.y) <= HIDDEN.reach)) {
      const room = this.hiddenShut;
      this.hiddenShut = -1;
      this.setRoom(room, 2);
      this.refreshShut();
      this.events.push({ k: "hidden", by: p.name });
      return;
    }
    if (near(f.hidden) && !p.gotHidden && this.hiddenShut < 0) {
      p.gotHidden = true;
      const n = Math.round((HIDDEN.gold + HIDDEN.goldPerFloor * this.tier) * (1 + p.st.fortune / 100));
      p.gold += n;
      this.tell(id, { k: "loot", text: `${n} gold in the hidden chest` });
      return this.grant(p, "gear", 2, -6, undefined, 2);
    }
    if (near(this.secret) && !p.gotSecret && this.roomState[this.secret!.room] !== 3) {
      if (p.keys < 1) return void this.tell(id, { k: "shop", ok: 0, text: "Locked. It takes a secret key; shops sell them." });
      p.keys--;
      p.gotSecret = true;
      const n = Math.round((30 + 10 * this.tier) * (1 + p.st.fortune / 100));
      p.gold += n;
      this.tell(id, { k: "loot", text: `${n} gold in the secret chest` });
      return this.grant(p, "gear", 2, -5);
    }
    if (near(f.chest) && !p.gotChest) {
      p.gotChest = true;
      const gold = Math.round(int(this.rng, GOLD.chest[0], GOLD.chest[1]) * (1 + p.st.fortune / 100));
      p.gold += gold;
      // Most small chests hold only gold; a potion is a find, and a health potion a rarer one.
      const potion = this.rng() < POTION_LOOT.chance ? (this.rng() < POTION_LOOT.health ? "health" : "mana") : "";
      if (potion === "health") p.potions = Math.min(POTION.max, p.potions + 1); else if (potion) p.manaPots = Math.min(POTION.max, p.manaPots + 1);
      this.tell(id, { k: "loot", text: potion ? `${gold} gold and a ${potion} potion` : `${gold} gold` });
    } else if (near(f.bossChest) && !p.gotBossChest && this.roomState[f.bossChest!.room] !== 3 && (!f.open || this.roomState[f.boss!.room] === 2)) {
      p.gotBossChest = true;
      p.gold += GOLD.bossChest;
      const health = this.rng() < POTION_LOOT.bossHealth;
      if (health) p.potions = Math.min(POTION.max, p.potions + 1);
      p.manaPots = Math.min(POTION.max, p.manaPots + 1);
      this.tell(id, { k: "loot", text: health ? `${GOLD.bossChest} gold and a potion of each kind` : `${GOLD.bossChest} gold and a mana potion` });
      // A herald's reward room: two picks each, and each has an even chance of being all Legendary.
      // One pick from a boss, a herald's too: a herald's has an even chance of being all Legendary.
      this.grant(p, "boss", this.heraldOn && this.rng() < HERALD.legendary ? 3 : 2, -2);
      if (this.heraldOn && p.powers.has("heraldMark")) this.grant(p, "boss", 3, -2, undefined, 1);
      // A herald beaten at the top of the tower opens the vault: one Mythic of three.
      if (this.heraldOn && this.level >= 3) { const vault = vaultCards(this.rng, p.cls, this.tier); this.announce(p, vault); p.pending.push({ id: this.nextId++, what: "gear", cards: vault, gold: 0, chest: -2, title: "The Herald's Vault" }); this.tell(id, { k: "pending", list: p.pending, fresh: 1 }); }
    }
  }

  private dropEvent(d: { id: number; x: number; y: number; item: Item }) { return { k: "drop", id: d.id, x: round2(d.x), y: round2(d.y), item: d.item }; }

  /** Put a piece of gear you wear on the floor, for a friend to pick up. Not in the middle of a fight. */
  drop(id: string, slot: Slot) {
    const p = this.players.get(id);
    const item = p?.gear[slot];
    if (!p || p.state !== "alive" || !item || this.locked.size) return;
    delete p.gear[slot];
    this.recalc(p);
    const d = { id: this.nextId++, x: p.x, y: p.y, item };
    this.drops.push(d);
    this.events.push(this.dropEvent(d));
  }

  /**
   * Use a chaos orb on a chest of gear before opening it: a blue gear chest, a champion's chest or your boss chest.
   * A quarter of the time the chest turns to dust; the rest of the time it is better than it was.
   */
  orb(id: string) {
    const p = this.players.get(id);
    const f = this.floor;
    if (!p || p.state !== "alive" || p.orbs < 1) return;
    const chest = this.chests.find((c) => !c.opened.includes(id) && (c.kind === "gear" || c.kind === "champion") && Math.hypot(p.x - c.x, p.y - c.y) <= CHEST_REACH);
    const boss = !chest && !!f.bossChest && Math.hypot(p.x - f.bossChest.x, p.y - f.bossChest.y) <= 1.8 && !p.gotBossChest && this.roomState[f.bossChest.room] !== 3;
    if (!chest && !boss) return void this.tell(id, { k: "shop", ok: 0, text: "Stand at an unopened gear chest or boss chest to use a chaos orb." });
    p.orbs--;
    let roll = this.rng(), twist = CHAOS[0];
    for (const c of CHAOS) { if (roll < c.chance) { twist = c; break; } roll -= c.chance; }
    // Gambler's Heart: half the dust becomes something better.
    if (twist.id === "dust" && p.powers.has("gambler") && this.rng() < 0.5) twist = CHAOS.find((c) => c.id === "ascend")!;
    this.tell(id, { k: "chaos", id: twist.id, name: twist.name, text: twist.text });
    const gold = Math.round((boss ? GOLD.bossChest : 20 + 8 * this.tier) * (1 + p.st.fortune / 100));
    if (chest) { chest.opened.push(id); this.tell(id, { k: "opened", ids: this.chests.filter((c) => c.opened.includes(id)).map((c) => c.id) }); } else p.gotBossChest = true;
    if (twist.id === "dust") return;
    if (boss) { p.gold += gold; if (this.rng() < POTION_LOOT.bossHealth) p.potions = Math.min(POTION.max, p.potions + 1); p.manaPots = Math.min(POTION.max, p.manaPots + 1); }
    const kind = chest ? chest.kind : "boss", at = chest ? chest.id : -2, least = chest?.best ?? 0;
    this.grant(p, kind, least, at, twist.id);
    if (boss && this.heraldOn) this.grant(p, "boss", this.rng() < HERALD.legendary ? 3 : 2, at);
    if (twist.id === "bounty") { p.gold += gold; this.tell(id, { k: "loot", text: `${gold} more gold` }); }
  }

  /**
   * Use a herald key at the boss's door, before the fight: the boss comes as a herald, for the whole party.
   * It has more health, a fourth attack and less rest; its reward room has two picks each and a secret chest.
   */
  herald(id: string) {
    const p = this.players.get(id);
    const f = this.floor;
    if (!p || p.state !== "alive" || p.heraldKeys < 1 || !f.boss || this.heraldOn || this.roomState[f.boss.room] !== 0) return;
    if (!doorsInto(f, f.boss.room).some((d) => Math.hypot(p.x - d.x, p.y - d.y) <= HERALD_REACH)) return void this.tell(id, { k: "shop", ok: 0, text: "Use a herald key at the boss's door." });
    p.heraldKeys--;
    this.heraldOn = true;
    if (!this.secret && f.bossChest) this.secret = this.secretSpot();
    this.events.push({ k: "herald", by: p.name, secret: this.secret });
  }

  /** Where this floor's secret chest would stand: beside the boss chest, or beside the small chest. */
  private secretSpot() {
    const f = this.floor;
    // In a boss's hall: on the other side of the lift from the boss chests.
    if (f.open && f.bossChest) return { x: 2 * f.elevator.x - f.bossChest.x, y: 2 * f.elevator.y - f.bossChest.y, room: f.bossChest.room };
    if (f.bossChest) return { x: f.elevator.x + 4, y: f.elevator.y, room: f.bossChest.room };
    return f.chest ? { x: f.chest.x + 3, y: f.chest.y, room: f.chest.room } : null;
  }

  /** Buy from the shopkeeper on this floor. */
  buy(id: string, item: string) {
    const p = this.players.get(id);
    const shop = this.floor.shop;
    if (p && item.startsWith("shrine:")) return this.shrine(p, item.slice(7));
    if (p && item === "spin") return this.spin(p);
    if (p && item === "conjure") return this.conjure(id);
    if (p && item === "giant") return this.tribute(id);
    if (p && item === "scroll") return this.buyScroll(p);
    if (p && (item === "task:might" || item === "task:skill")) return this.taskStart(id, item === "task:might" ? "might" : "skill");
    if (p && item.startsWith("mystic:")) {
      // The Mystic: wider, quicker or longer abilities, dearer each time.
      const at = this.floor.open?.mystic, up = item.slice(7) as UpId;
      if (p.state !== "alive" || !at || Math.hypot(p.x - at.x, p.y - at.y) > MYSTIC.reach || !(up in UPS)) return;
      const price = mysticPrice(this.tier, p.ups.area + p.ups.cd + p.ups.dur);
      if (p.gold < price) return void this.tell(id, { k: "shop", ok: 0, text: "Not enough gold." });
      p.gold -= price; p.ups[up]++;
      this.dirty = true;
      this.tell(id, { k: "ups", ups: p.ups });
      this.events.push({ k: "up", id, area: this.W(p) });
      return void this.tell(id, { k: "shop", ok: 1 });
    }
    if (p && item === "wares:new") {
      // Other wares from the merchant, for a price. What is held stays.
      const at = this.floor.open?.merchant;
      if (p.state !== "alive" || !at || Math.hypot(p.x - at.x, p.y - at.y) > MERCHANT.reach) return;
      const price = rerollPrice(this.tier, p.rerolls);
      if (p.gold < price) return void this.tell(id, { k: "shop", ok: 0, text: "Not enough gold." });
      p.gold -= price; p.rerolls++;
      this.newWares(p, true);
      this.tell(id, { k: "wares", list: p.wares });
      return void this.tell(id, { k: "shop", ok: 1 });
    }
    if (p && (item.startsWith("ware:") || item.startsWith("hold:"))) {
      // The travelling merchant: buy a piece, or pay to have it kept for the next meeting.
      const at = this.floor.open?.merchant, w = p.wares[+item.slice(5)];
      if (p.state !== "alive" || !at || Math.hypot(p.x - at.x, p.y - at.y) > MERCHANT.reach || !w || w.sold) return;
      const no = (text: string) => void this.tell(id, { k: "shop", ok: 0, text });
      if (item.startsWith("hold:")) {
        const fee = Math.round(w.price * MERCHANT.hold);
        if (w.paid) return;
        if (p.gold < fee) return no("Not enough gold.");
        p.gold -= fee; w.paid = fee;
      } else {
        if (p.gold < w.price - w.paid) return no("Not enough gold.");
        p.gold -= w.price - w.paid; w.sold = true;
        this.wear(p, w.item);
        this.recalc(p);
      }
      this.dirty = true;
      this.tell(id, { k: "wares", list: p.wares });
      return void this.tell(id, { k: "shop", ok: 1 });
    }
    if (!p || p.state !== "alive" || !shop || Math.hypot(p.x - shop.x, p.y - shop.y) > 3) return;
    if (item.startsWith("gear:")) {
      const offer = p.stock[+item.slice(5)];
      if (!offer || offer.sold) return;
      if (p.gold < offer.price) return void this.tell(id, { k: "shop", ok: 0, text: "Not enough gold." });
      p.gold -= offer.price; offer.sold = true;
      this.wear(p, offer.item);
      this.recalc(p);
      this.tell(id, { k: "stock", list: p.stock });
      return void this.tell(id, { k: "shop", ok: 1 });
    }
    if (item.startsWith("svc:")) {
      // Work the peddler does. The price is settled before anything is given, and nothing is taken for work that cannot be done.
      const sid = item.slice(4) as ServiceId;
      if (shop.kind !== "peddler" || !(sid in SERVICES)) return;
      const price = servicePrice(sid, this.tier, p.svc[sid] ?? 0), no = (text: string) => void this.tell(id, { k: "shop", ok: 0, text });
      if (p.gold < price) return no("Not enough gold.");
      p.gold -= price; p.svc[sid] = (p.svc[sid] ?? 0) + 1;
      p.stock = shopStock(this.rng, p.cls, this.tier, true); this.tell(id, { k: "stock", list: p.stock });
      this.tell(id, { k: "svc", svc: p.svc });
      return void this.tell(id, { k: "shop", ok: 1 });
    }
    if (item === "pick") {
      if (shop.kind !== "peddler" || p.pick) return;
      if (p.gold < HAP.vein.pick) return void this.tell(id, { k: "shop", ok: 0, text: "Not enough gold." });
      p.gold -= HAP.vein.pick; p.pick = true;
      return void this.tell(id, { k: "shop", ok: 1 });
    }
    if (item === "ore") {
      if (shop.kind !== "peddler" || p.ore < 1) return;
      p.gold += p.ore * this.oreValue; p.ore = 0;
      return void this.tell(id, { k: "shop", ok: 1 });
    }
    const price = SHOP[shop.kind][item];
    if (price === undefined) return;
    const full = item === "hp" ? p.potions >= POTION.max : item === "mp" ? p.manaPots >= POTION.max : item === "key" ? p.keys >= CARRY.key : item === "orb" ? p.orbs >= CARRY.orb : item === "herald" ? p.heraldKeys >= CARRY.herald : p.feather;
    if (full) return void this.tell(id, { k: "shop", ok: 0, text: "You cannot carry more of those." });
    if (p.gold < price) return void this.tell(id, { k: "shop", ok: 0, text: "Not enough gold." });
    p.gold -= price;
    if (item === "hp") p.potions++; else if (item === "mp") p.manaPots++; else if (item === "key") p.keys++; else if (item === "orb") p.orbs++; else if (item === "herald") p.heraldKeys++; else p.feather = true;
    this.tell(id, { k: "shop", ok: 1 });
  }

  /** Make one of the shrine's offerings: a pick of Lesser Blessings, or a blessing. One each, per shrine. A shrine never gives gear. */
  private shrine(p: Player, which: string) {
    const at = this.floor.shrine, offer = this.offers[+which];
    if (p.state !== "alive" || !at || !offer || p.shrineUsed || Math.hypot(p.x - at.x, p.y - at.y) > SHRINE.reach) return;
    if (offer.what === "sigil" && p.sigils.length + p.pending.filter((x) => x.what === "sigil").length >= SIGIL_MAX) return void this.tell(p.id, { k: "shop", ok: 0, text: "You already carry six Lesser Blessings." });
    if (offer.pay === "gold") {
      if (p.gold < offer.price) return void this.tell(p.id, { k: "shop", ok: 0, text: "Not enough gold." });
      p.gold -= offer.price;
    } else {
      const cost = Math.round((p.maxHp * offer.price) / 100);
      if (p.hp <= cost) return void this.tell(p.id, { k: "shop", ok: 0, text: "You are too hurt for that." });
      p.hp -= cost;
    }
    p.shrineUsed = true;
    if (offer.what === "sigil") this.grant(p, "sigil", 0, -3); else this.bless(p, offer.what);
    this.tell(p.id, { k: "shop", ok: 1 });
  }

  /** One pull of the slot machine. It pays gold, potions, a blessing, now and then a Lesser Blessing, and often nothing. Never gear. */
  private spin(p: Player) {
    // Whichever machine they stand at: the floor's ordinary one or its royal one.
    const plain = this.floor.slots, crowned = this.floor.open?.royal;
    const at = [plain ? { x: plain.x, y: plain.y, royal: !!plain.royal } : null, crowned ? { x: crowned.x, y: crowned.y, royal: true } : null].find((o) => !!o && Math.hypot(p.x - o.x, p.y - o.y) <= SLOTS.reach) ?? null;
    const royal = !!at?.royal, price = slotPrice(this.tier) * (royal ? ROYAL.price : 1);
    if (p.state !== "alive" || !at || this.time < p.spinAt) return;
    if (p.gold < price) return void this.tell(p.id, { k: "shop", ok: 0, text: "Not enough gold." });
    p.gold -= price;
    p.spinAt = this.time + SLOTS.wait;
    const table: { id: string; chance: number; gold?: number; reel?: number }[] = royal ? ROYAL_WINS : SLOT_WINS;
    let roll = this.rng(), win = table[0];
    for (const w of table) { if (roll < w.chance) { win = w; break; } roll -= w.chance; }
    // A prize you cannot hold becomes a double payout.
    if ((win.id === "health" && p.potions >= POTION.max) || (win.id === "mana" && p.manaPots >= POTION.max) || (win.id === "sigil" && p.sigils.length + p.pending.filter((x) => x.what === "sigil").length >= SIGIL_MAX)) win = SLOT_WINS.find((w) => w.id === "double")!;
    const any = () => Math.floor(this.rng() * REELS.length);
    let reels: number[], text = "Nothing this time.";
    if (win.reel !== undefined) reels = [win.reel, win.reel, win.reel];
    else if (win.id === "some") { const other = 1 + Math.floor(this.rng() * (REELS.length - 1)); reels = [0, 0, other]; }
    else do reels = [any(), any(), any()]; while ((reels[0] === reels[1] && reels[1] === reels[2]) || reels.filter((x) => x === 0).length >= 2);
    if (win.gold) { const n = Math.round(price * win.gold); p.gold += n; text = win.id === "jackpot" ? `Jackpot! ${n} gold!` : `${n} gold.`; }
    else if (win.id === "health") { p.potions++; text = "A health potion."; }
    else if (win.id === "mana") { p.manaPots++; text = "A mana potion."; }
    else if (win.id === "blessing") { const ids = Object.keys(BLESSINGS) as BlessId[]; const id = pick(this.rng, ids); this.bless(p, id); text = `An enchantment: ${BLESSINGS[id].name}.`; }
    else if (win.id === "sigil") { this.grant(p, "sigil", 0, -4); text = "Three Lesser Blessings! Choose one."; }
    else if (win.id === "rare") { this.grant(p, "gear", 2, -4, undefined, 1); text = "Fine gear! Choose a piece."; }
    else if (win.id === "legend") { this.grant(p, "gear", 3, -4, undefined, 1); text = "Three skulls! Legendary gear!"; }
    this.tell(p.id, { k: "spin", reels, win: win.id, text });
    this.events.push({ k: "slot", id: p.id, reels });
  }

  private heal(p: Player, amount: number, by: Player) {
    if (p.state !== "alive") return;
    const before = p.hp;
    if (by.cls === "monk" && before < p.maxHp * KNACK.monk.below && amount > 0) this.giveKnack(by);
    p.hp = Math.min(p.maxHp, p.hp + amount);
    by.stats.healed += Math.round(p.hp - before);
    if (p.hp > before) this.events.push({ k: "mend", id: p.id, n: Math.round(p.hp - before) });
    if (p.hp > before && by.powers.has("healHurts")) for (const e of this.nearest(p.x, p.y, POWER.healHurts.reach, 1)) this.hitEnemy(e, (p.hp - before) * POWER.healHurts.dmg, by, 0, true);
  }

  // ---------------------------------------------------------------- player attacks

  /** Where the enemies were at a moment in the past (no further back than the rewind limit). */
  private enemiesAt(rtMs: number): Map<number, [number, number]> | null {
    const want = Math.max(this.nowMs - MAX_REWIND_MS, Math.min(this.nowMs, rtMs || this.nowMs));
    let best: { ms: number; pos: Map<number, [number, number]> } | null = null;
    for (const h of this.history) if (!best || Math.abs(h.ms - want) < Math.abs(best.ms - want)) best = h;
    return best ? best.pos : null;
  }

  /**
   * A player uses an ability. `aim` is the angle to the cursor, (tx, ty) the cursor's place in the world,
   * `rtMs` the server time the player's screen was showing when they pressed the key, and `charge`
   * (0 to 1) how long a charged ability was held.
   */
  cast(id: string, k: AbilityId, aim: number, tx: number, ty: number, rtMs: number, charge = 0) {
    const p = this.players.get(id);
    const def = ABILITY[k];
    if (!p || p.state !== "alive" || p.taskOut || !def || !CLASSES[p.cls].kit.includes(k) || (howOf(k, p.forks) === "hold" && !this.releasing)) return;
    // Stunned: nothing. Silenced: only the basic attack.
    if (this.time < p.stunUntil || (this.time < p.silenceUntil && k !== CLASSES[p.cls].kit[0])) return;
    if (!Number.isFinite(aim) || !Number.isFinite(tx) || !Number.isFinite(ty)) return;
    // Martyr's Vow pays for Mend in health, so it needs no mana.
    if (!this.isReady(p, k) || (p.mana < manaCost(k, p.cls, p.ranks, p.forks, this.charmLess(p, k)) && !(k === "mend" && p.powers.has("martyr")))) return;
    const c = CLASSES[p.cls];
    const past = this.enemiesAt(rtMs);
    const posOf = (e: Enemy): [number, number] => past?.get(e.id) ?? [e.x, e.y];
    const inArc = (e: Enemy, range: number, half: number) => {
      const [ex, ey] = posOf(e);
      const d = Math.hypot(ex - p.x, ey - p.y);
      if (d > range + ENEMIES[e.type].r + GENEROUS) return false;
      return d < 0.8 + ENEMIES[e.type].r || angDiff(Math.atan2(ey - p.y, ex - p.x), aim) <= half + 0.15;
    };
    const say = (extra: object = {}) => this.events.push({ k: "cast", id, a: k, ang: round2(aim), x: round2(p.x), y: round2(p.y), ...extra });
    // Ranks of this ability make it stronger; some paths make it hit harder or softer.
    const rank = p.ranks[k] ?? 0, fork = p.forks[k], byPath = FORK_DMG[`${k}.${fork}`] ?? 1;
    const basicLanded = () => { p.mana = Math.min(this.manaOf(p), p.mana + MANA_PER_HIT); if (k === "swing" && fork === "holy") this.trickle(p, p.maxHp * FORK.holy.heal); };
    const isBasic = k === c.kit[0];
    // Spendthrift: a coin on every basic attack.
    const paid = isBasic && p.powers.has("spendthrift") && p.gold > 0 ? (p.gold--, POWER.spendthrift) : 1;
    const B = this.B(p) * (1 + RANK.basic * rank) * byPath * paid, A = this.A(p) * (1 + RANK.power * rank) * byPath, R = this.R(p);
    const charm = this.charmOf(p, k);
    if (charm !== undefined) this.events.push({ k: "flare", id, cls: p.cls, pick: charm, x: round2(p.x), y: round2(p.y) });
    if (isBasic && this.time >= p.stunUntil) {
      // Smiting Blade: in the Avatar, every swing smites whoever is in front.
      if (p.charm && p.charmPick === "smiting" && this.time < p.avatarUntil) {
        const e = this.nearest(p.x, p.y, CHARM.smiting.reach, 12).find((o) => angDiff(Math.atan2(o.y - p.y, o.x - p.x), aim) < 1.2);
        if (e) { this.events.push({ k: "smitefx", x: round2(e.x), y: round2(e.y) }); this.hitEnemy(e, c.power * SMITE.mult * CHARM.smiting.dmg * this.A(p), p, 7, false, false, true); }
      }
      // Mending Staff: a wave down the aim that heals friends and hurts enemies.
      if (p.charm && this.time < (p.orbsUntil ?? 0)) {
        const O = CHARM.orbs;
        for (const o of this.players.values()) { const dx = o.x - p.x, dy = o.y - p.y, along = dx * Math.cos(aim) + dy * Math.sin(aim); if (o !== p && o.state === "alive" && along > 0 && along <= O.reach && Math.abs(-dx * Math.sin(aim) + dy * Math.cos(aim)) <= O.width + 0.4) this.heal(o, o.maxHp * O.heal, p); }
        this.lineStrike(p, aim, O.reach, O.width, c.power * O.dmg * this.A(p), 1, "150, 240, 170");
      }
    }
    if (k === "icicle" && this.time < (p.spiritUntil ?? 0)) {
      // A Fire Spirit's basic attack: a fireball that bursts on the first enemy or wall in its way.
      const F = CHARM.spirit;
      this.spend(p, k);
      const { len } = this.firstInLine(p, aim, F.range, 0.5, posOf);
      const x = p.x + Math.cos(aim) * len, y = p.y + Math.sin(aim) * len;
      this.events.push({ k: "fball", x: round2(p.x), y: round2(p.y), ang: round2(aim), len: round2(len), id });
      for (const e of [...this.enemies]) if (Math.hypot(e.x - x, e.y - y) <= F.burst + ENEMIES[e.type].r) { this.burn(e, p); this.hitEnemy(e, c.power * F.dmg * B, p, 4, false, true); }
      this.events.push({ k: "burst", x: round2(x), y: round2(y), r: F.burst, c: 4 });
      return;
    }
    if (isBasic && this.time >= p.stunUntil) {
      // Star-Forged: every fourth basic attack. Faultline: every third swing.
      if (p.powers.has("star") && (p.starHits = (p.starHits ?? 0) + 1) % POWER.star.every === 0) this.starStrike(p, c.power * B * POWER.star.dmg);
      if (k === "swing" && p.powers.has("faultline") && (p.faultHits = (p.faultHits ?? 0) + 1) % POWER.faultline.every === 0) this.lineStrike(p, aim, POWER.faultline.reach, POWER.faultline.width, c.power * B * POWER.faultline.dmg, 7, "255, 226, 120");
    }
    p.aim = aim;
    // The weapon's style, if it has one: it changes how the basic attack is made.
    const artId = k === c.kit[0] ? artOf(p.cls, p.gear.weapon) : undefined, art = artId ? ARTS[artId] : null;
    const styled = artId ? { v: artId } : {};
    /** The arc test against where enemies are now, for a blow that lands a moment after the key was pressed. */
    const inArcNow = (e: Enemy, range: number, half: number) => {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      return d <= range + ENEMIES[e.type].r + GENEROUS && (d < 0.8 + ENEMIES[e.type].r || angDiff(Math.atan2(e.y - p.y, e.x - p.x), aim) <= half + 0.15);
    };

    // Legendaries that add to an ability whatever else it does.
    if (k === "bash" && (p.powers.has("breakBash") || p.powers.has("echoBash"))) {
      const again = (c.power * BASH.weapon + this.armourOf(p) * BASH.armour) * A * POWER.echoBash.dmg;
      if (p.powers.has("breakBash")) for (const e of this.nearest(p.x, p.y, POWER.breakBash.r, 99)) if (angDiff(Math.atan2(e.y - p.y, e.x - p.x), aim) <= POWER.breakBash.half) e.exposedUntil = Math.max(e.exposedUntil ?? 0, this.time + POWER.breakBash.secs);
      if (p.powers.has("echoBash")) this.timers.push({ at: this.time + POWER.echoBash.wait, run: () => {
        if (p.state !== "alive") return;
        for (const e of this.nearest(p.x, p.y, POWER.echoBash.r, 99)) { this.stun(e, POWER.echoBash.stun); this.hitEnemy(e, again, p, 7); }
        this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: POWER.echoBash.r, c: 1 });
      } });
    }
    if (k === "bash" && p.powers.has("thunderShield")) this.lineStrike(p, aim, POWER.thunderShield.reach, POWER.thunderShield.width, c.power * POWER.thunderShield.dmg * A, 6, "190, 160, 255");
    if (k === "aegis" && p.powers.has("tauntAegis")) for (const e of this.nearest(p.x, p.y, POWER.tauntAegis.reach, 99)) { e.taunt = p.id; e.tauntUntil = this.time + POWER.tauntAegis.secs; }
    if (k === "palm" && p.powers.has("palmLine")) this.lineStrike(p, aim, leapOf(k, p.forks), 1, c.power * PALM.dmg * A * POWER.palmLine, 0, "123, 224, 138");
    if (k === "blink" && p.powers.has("rimewalker")) {
      // Rimewalker: frost where the Wizard leaves, and a moment later where they land.
      const frost = () => { for (const e of this.nearest(p.x, p.y, POWER.rimewalker, 99)) this.freezeNow(e); this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: POWER.rimewalker, c: 5 }); };
      frost(); this.timers.push({ at: this.time + 0.25, run: () => { if (p.state === "alive") frost(); } });
    }
    switch (k) {
      case "smite": {
        if (p.powers.has("haloSmite")) {
          // Halo of Judgement: no target. Three hammers circle the Crusader and strike what they touch.
          const H = POWER.halo, secs = H.secs * this.D(p);
          this.spend(p, k); say();
          p.haloUntil = this.time + secs; p.haloNext = this.time; p.haloDmg = c.power * SMITE.mult * A * H.dmg;
          this.events.push({ k: "ring", id, key: "halo", n: 3, secs, c: "#ffd65a", r: H.r });
          return;
        }
        // Nothing under the cursor: the key does nothing and costs nothing.
        let best: Enemy | null = null, bd = Infinity;
        for (const e of this.enemies) {
          const [ex, ey] = posOf(e);
          const d = Math.hypot(ex - tx, ey - ty) - ENEMIES[e.type].r;
          if (d <= SMITE.pick && d < bd && Math.hypot(ex - p.x, ey - p.y) <= SMITE.reach + ENEMIES[e.type].r + GENEROUS) { best = e; bd = d; }
        }
        if (!best) return;
        this.spend(p, k);
        say({ x: round2(best.x), y: round2(best.y) });
        // Judgement: harder the more hurt the enemy is.
        const at = { x: best.x, y: best.y }, smite = c.power * SMITE.mult * A * (fork === "judge" ? 1 + FORK.judge * (1 - best.hp / best.maxHp) : 1);
        if (fork === "shield") p.shield = Math.min((p.maxHp * CAPS.shield) / 100, p.shield + p.maxHp * FORK.smiteShield);
        if (p.powers.has("twinSmite")) { const again = best; this.timers.push({ at: this.time + POWER.twinSmite.wait, run: () => { if (this.enemies.includes(again)) { this.events.push({ k: "smitefx", x: round2(again.x), y: round2(again.y) }); this.hitEnemy(again, smite * POWER.twinSmite.dmg, p, 7, false, false, true); } } }); }
        if (fork === "hammer") {
          // Hammerfall: the blow lands on everything round the target too.
          for (const o of this.nearest(at.x, at.y, FORK.hammer.r, 99, (x) => x === best)) this.hitEnemy(o, smite * FORK.hammer.dmg, p, 7);
          this.events.push({ k: "burst", x: round2(at.x), y: round2(at.y), r: FORK.hammer.r, c: 1 });
        }
        if (p.powers.has("smiteMark")) best.markUntil = this.time + POWER.smiteMark.secs;
        // Execution Vow: the weak die at a word, and Smite is ready again.
        if (p.powers.has("execution") && !best.boss && best.hp < best.maxHp * POWER.execution) { this.killEnemy(best, p); p.ready.smite = 0; }
        else this.hitEnemy(best, smite, p, 7, false, false, true);
        if (p.powers.has("smiteChain")) {
          const more = this.nearest(at.x, at.y, POWER.smiteChain.reach, POWER.smiteChain.n, (x) => x === best);
          if (more.length) this.events.push({ k: "arc", pts: [[round2(at.x), round2(at.y)], ...more.map((o) => [round2(o.x), round2(o.y)])] });
          for (const o of more) this.hitEnemy(o, smite * POWER.smiteChain.dmg, p, 7);
        }
        if (p.powers.has("smiteGround")) { const z = this.addZone("lava", at.x, at.y, POWER.smiteGround.r, POWER.smiteGround.secs, p); z.dmg = c.power * POWER.smiteGround.dmg * A; }
        if (p.powers.has("hammerDawn")) for (let i = 0; i < POWER.hammerDawn.n; i++) {
          const an = (i / POWER.hammerDawn.n) * 2 * Math.PI + this.rng();
          this.timers.push({ at: this.time + 0.25 * (i + 1), run: () => this.blast(p, at.x + Math.cos(an) * 1.6, at.y + Math.sin(an) * 1.6, POWER.hammerDawn.r, smite * POWER.hammerDawn.dmg, 1) });
        }
        return;
      }
      case "swing": {
        this.spend(p, k); say(styled);
        const wide = p.powers.has("wideSwing"), avatar = this.time < p.avatarUntil;
        const cut = c.power * B * (art?.dmg ?? 1);
        if (art?.lunge && !avatar) {
          // A Rapier: a moment's pause, then a dash along the line of the cursor, striking and shoving all it meets.
          this.allowLeap(p, art.lunge, art.delay! + 0.3);
          this.timers.push({ at: this.time + art.delay!, run: () => {
            if (p.state !== "alive") return;
            const ca = Math.cos(aim), sa = Math.sin(aim);
            let struck = false;
            for (const e of [...this.enemies]) {
              const dx = e.x - p.x, dy = e.y - p.y, body = ENEMIES[e.type].r;
              const along = dx * ca + dy * sa, across = Math.abs(dy * ca - dx * sa);
              if (along < -body - 0.3 || along > art.lunge! + 0.6 + body || across > art.width! + body) continue;
              this.push(e, p.x - ca, p.y - sa, art.push!);
              this.hitEnemy(e, cut, p, 7, false, true); struck = true;
              this.forgeHit(p, e, cut);
            }
            if (struck) basicLanded();
          } });
          return;
        }
        const half = avatar ? SWING.avatarHalf : Math.min(Math.PI, (art?.half ?? SWING.half * (wide ? POWER.wideSwing.arc : 1)) * this.forgeArc(p) * (fork === "cleave" ? FORK.cleave.arc : 1));
        let landed = false;
        this.forgeSwing(p, aim, cut, (e) => inArcNow(e, SWING.range * R * this.forgeReach(p), half));
        // Twin Blades: the same slash again a moment later, against wherever the enemies are by then.
        if (art?.gap) this.timers.push({ at: this.time + art.gap, run: () => {
          if (p.state !== "alive") return;
          let again = false;
          for (const e of [...this.enemies]) if (inArcNow(e, SWING.range * R, half)) { this.hitEnemy(e, cut, p, 7, false, true); again = true; }
          if (again && !landed) basicLanded();
        } });
        // A Windblade throws every slash.
        if (art?.wave) this.wave(p, aim, cut * art.wave);
        // Waves of light: every third swing with the Dawnblade, every swing of the Sunblade in Avatar.
        if ((p.powers.has("holyWave") && ++p.swings % POWER.holyWave === 0) || (avatar && p.powers.has("avatarWaves"))) this.wave(p, aim, c.power * B * POWER.wave.dmg);
        for (const e of [...this.enemies]) if (inArc(e, SWING.range * R * (art?.reach ?? 1) * this.forgeReach(p) * (wide ? POWER.wideSwing.reach : 1) * (avatar && p.powers.has("giant") ? POWER.giant : 1), half)) {
          this.hitEnemy(e, cut, p, 7, false, true); landed = true;
          this.forgeHit(p, e, cut);
          // A very slight shove: enough to feel the blow, not enough to move the fight.
          if (this.enemies.includes(e) && !this.fixed(e)) { const d = Math.hypot(e.x - p.x, e.y - p.y) || 1; moveCircle(this.floor, this.shut, e, ((e.x - p.x) / d) * SWING_PUSH, ((e.y - p.y) / d) * SWING_PUSH, this.bodyOf(e)); }
        }
        if (landed) basicLanded();
        return;
      }
      case "bash": {
        if (fork === "charge") {
          // Shield Charge: a lunge toward the cursor first.
          const step = 0.25;
          for (let d = 0; d < FORK.charge.dist; d += step) { const x = p.x, y = p.y; moveCircle(this.floor, this.shut, p, Math.cos(aim) * step, Math.sin(aim) * step, 0.35); if (Math.hypot(p.x - x, p.y - y) < step * 0.3) break; }
          this.teleport(p, p.x, p.y);
        }
        this.spend(p, k); say();
        const dmg = (c.power * BASH.weapon + this.armourOf(p) * BASH.armour) * A * (fork === "deflect" ? FORK.deflect.dmg : 1);
        if (fork === "deflect") {
          // Deflector: enemy shots in front of the shield fly back the way they came, and now hurt enemies.
          for (const b of this.bolts) {
            const d = Math.hypot(b.x - p.x, b.y - p.y);
            if (b.friendly || d > FORK.deflect.range || angDiff(Math.atan2(b.y - p.y, b.x - p.x), aim) > FORK.deflect.half) continue;
            b.vx = -b.vx; b.vy = -b.vy; b.friendly = p.id; b.until = this.time + 2.5; b.dmg *= FORK.deflect.back;
            this.events.push({ k: "boltx", x: round2(b.x), y: round2(b.y), c: BOLT_KINDS.indexOf(b.kind) });
          }
        }
        if (p.powers.has("shieldThrow")) {
          // The shield flies instead: through enemies, off three walls.
          const cast = this.fire(p, "shield", aim, POWER.shield.speed, POWER.shield.range, POWER.shield.r, dmg, true, 0, -1);
          const thrown = this.shots.find((x) => x.cast === cast);
          if (thrown) thrown.bounce = POWER.shield.bounces;
          return;
        }
        const far = p.powers.has("bashFar");
        for (const e of [...this.enemies]) {
          if (!inArc(e, BASH.range * R * this.W(p), BASH.half)) continue;
          if (p.powers.has("bashPull")) this.pull(e, p.x, p.y, POWER.bashPull); else this.push(e, p.x, p.y, far ? POWER.bashFar.push : BASH.push);
          this.stun(e, (fork === "deflect" ? FORK.deflect.stun : BASH.stun) * this.D(p) * (far ? POWER.bashFar.stun : 1));
          e.taunt = p.id; e.tauntUntil = this.time + BASH.taunt * this.D(p);
          this.hitEnemy(e, dmg, p);
        }
        return;
      }
      case "aegis": {
        this.spend(p, k); say();
        const plus = p.powers.has("aegisPlus");
        const secs = (AEGIS.dur * (fork === "quick" ? FORK.quickAegis : 1) + (plus ? POWER.aegisPlus.secs : 0)) * this.D(p);
        const walking = p.powers.has("walkingAegis");
        const dome = this.addZone("aegis", p.x, p.y, AEGIS.r * this.W(p) * (walking ? POWER.walkingAegis : 1), secs, p, walking ? { follow: p.id } : {});
        if (p.powers.has("sunDome")) { dome.sun = this.armourOf(p); dome.burned = new Set(); }
        if (fork === "mirror") dome.mirror = true;
        // Sanctum Blast: the dome goes out with a bang.
        if (fork === "burst") { const bang = (c.power * FORK.sanctum.power + this.armourOf(p) * FORK.sanctum.armour) * A; this.timers.push({ at: this.time + secs, run: () => this.blast(p, dome.x, dome.y, dome.r * FORK.sanctum.r, bang, 1) }); }
        p.armourUntil = this.time + secs + AEGIS.buff * this.D(p);
        p.aegisUntil = this.time + secs;
        if (p.powers.has("aegisGuard")) for (const e of this.enemies) if (Math.hypot(e.x - p.x, e.y - p.y) <= POWER.aegisGuard.reach) { e.taunt = p.id; e.tauntUntil = this.time + secs; }
        // Sheltering Aegis: players inside are healed each second while it stands.
        if (plus) for (let i = 1; i <= Math.floor(secs); i++) this.timers.push({ at: this.time + i, run: () => { for (const o of this.players.values()) if (Math.hypot(o.x - dome.x, o.y - dome.y) <= dome.r) this.trickle(o, (o.maxHp * POWER.aegisPlus.heal) / 100); } });
        return;
      }
      case "avatar": {
        this.spend(p, k); say();
        const long = AVATAR.dur * this.D(p) * (p.powers.has("avatarPlus") ? POWER.avatarPlus.mult : 1) * (fork === "swift" ? FORK.swiftAvatar : 1) + (p.charm ? CHARM.avatarSecs : 0);
        if (charm === "radiance") {
          // A ring of light that goes where the Crusader goes.
          const Ra = CHARM.radiance;
          this.events.push({ k: "aura", id, r: Ra.r, secs: long, c: "#ffe58a" });
          for (let i = 1; i * Ra.every <= long; i++) this.timers.push({ at: this.time + i * Ra.every, run: () => {
            if (p.state !== "alive") return;
            for (const e of this.nearest(p.x, p.y, Ra.r, 99)) this.hitEnemy(e, c.power * Ra.dmg * A * Ra.every, p, 7, true);
            for (const o of this.players.values()) if (o.state === "alive" && Math.hypot(o.x - p.x, o.y - p.y) <= Ra.r) this.heal(o, o.maxHp * Ra.heal * Ra.every * 2, p);
          } });
        }
        if (charm === "gravity") for (let i = 0; i < Math.floor(long); i++) this.timers.push({ at: this.time + i + 0.05, run: () => {
          if (p.state !== "alive") return;
          const far = CHARM.gravity.from + CHARM.gravity.more * i;
          for (const e of this.nearest(p.x, p.y, far, 99)) this.pull(e, p.x, p.y, CHARM.gravity.pull);
          this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: far, c: 1 });
        } });
        if (charm === "warriors") for (let i = 0; i < CHARM.warriors.n; i++) this.spirits.push({ x: p.x + Math.cos(i * 2.094) * 1.5, y: p.y + Math.sin(i * 2.094) * 1.5, owner: id, until: this.time + CHARM.warriors.secs, next: this.time + 0.6, dmg: c.power * CHARM.warriors.dmg * A });
        if (charm === "bastion") this.addZone("aegis", p.x, p.y, AEGIS.r * this.W(p), CHARM.bastion.secs, p);
        // Wrath Made Flesh: a storm about the Crusader for as long as it lasts.
        if (p.powers.has("avatarStorm")) for (let i = 1; i <= Math.floor(long); i++) this.timers.push({ at: this.time + i - 0.1, run: () => {
          if (p.state !== "alive") return;
          const struck = this.nearest(p.x, p.y, POWER.avatarStorm.reach, 12);
          if (struck.length) this.events.push({ k: "arc", pts: [[round2(p.x), round2(p.y)], ...struck.map((o) => [round2(o.x), round2(o.y)])] });
          for (const o of struck) this.hitEnemy(o, c.power * POWER.avatarStorm.dmg * A, p, 6);
        } });
        if (fork === "verdict") this.timers.push({ at: this.time + long, run: () => { if (p.state === "alive") this.blast(p, p.x, p.y, FORK.verdict.r, c.power * FORK.verdict.dmg * A, 1); } });
        if (fork === "shared") for (const o of this.players.values()) if (o !== p && o.state === "alive" && Math.hypot(o.x - p.x, o.y - p.y) <= FORK.sharedJustice.r) { o.taken = FORK.sharedJustice.taken; o.takenUntil = this.time + long; this.events.push({ k: "aid", t: "guard", id: p.id, to: o.id, x: round2(o.x), y: round2(o.y) }); }
        p.avatarUntil = this.time + long;
        // It mends the Crusader while it lasts: a fifth of their health, in four beats.
        for (let i = 1; i <= AVATAR.beats; i++) this.timers.push({ at: this.time + (long * i) / AVATAR.beats - 0.05, run: () => { if (p.state === "alive") this.heal(p, (p.maxHp * AVATAR.heal) / AVATAR.beats, p); } });
        p.avatarBonus = 0;
        p.wrath = 0;
        if (p.powers.has("storedWrath")) {
          // Checked each half second, so a longer Avatar (from kills) still ends in the blast.
          const release = () => {
            if (this.time < p.avatarUntil) return void this.timers.push({ at: this.time + 0.5, run: release });
            if (p.wrath > 0) this.blast(p, p.x, p.y, POWER.storedWrath.r, p.wrath * POWER.storedWrath.mult, 1);
            p.wrath = 0;
          };
          this.timers.push({ at: this.time + long, run: release });
        }
        for (const e of this.enemies) if (Math.hypot(e.x - p.x, e.y - p.y) <= AVATAR.taunt) { e.taunt = p.id; e.tauntUntil = this.time + long; }
        return;
      }
      case "staff": {
        this.spend(p, k);
        if (this.time - p.comboAt > STAFF.window) p.combo = 0;
        const step = p.combo;
        p.combo = (p.combo + 1) % 3; p.comboAt = this.time;
        say({ n: step, ...styled });
        let landed = false;
        const blow = STAFF.hits[step] * B * (art?.dmg ?? 1);
        if (art?.slam && step === 2) {
          // A Maul's third hit comes down on everything around the Monk.
          for (const e of [...this.enemies]) {
            if (Math.hypot(e.x - p.x, e.y - p.y) > art.slam.r * this.W(p) + ENEMIES[e.type].r) continue;
            this.push(e, p.x, p.y, art.slam.push);
            this.hitEnemy(e, blow * art.slam.dmg, p, 0, false, true, true);
            landed = true;
          }
          this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: round2(art.slam.r * this.W(p)), c: 0 });
          if (landed) basicLanded();
          return;
        }
        if (p.powers.has("thousandPalms") && ++p.staffHits % POWER.thousandPalms === 0) this.wave(p, aim, STAFF.hits[2] * B);
        // Pogo Staff: the third hit carries you forward.
        if (step === 2 && p.powers.has("pogo")) { this.allowLeap(p, POWER.pogo, 0.2); this.tell(id, { k: "vault", d: POWER.pogo }); }
        for (const e of [...this.enemies]) {
          if (!inArc(e, STAFF.range * R * (art?.reach ?? 1) * (fork === "long" ? FORK.longStaff : 1) * this.forgeReach(p), Math.min(Math.PI, (art?.half ?? STAFF.half) * this.forgeArc(p)))) continue;
          // A Spear shoves with every thrust.
          if (art?.push && step !== 2) this.push(e, p.x, p.y, art.push);
          if (step === 2) {
            const thunder = p.powers.has("stunCombo");
            if (fork !== "flurry" || thunder) this.push(e, p.x, p.y, thunder ? POWER.stunCombo.push : STAFF.push);
            if (thunder) this.stun(e, POWER.stunCombo.stun);
          }
          this.hitEnemy(e, blow, p, 0, false, true, step === 2);
          this.forgeHit(p, e, blow);
          landed = true;
        }
        this.forgeSwing(p, aim, blow, (e) => Math.hypot(e.x - p.x, e.y - p.y) <= STAFF.range * R * (art?.reach ?? 1) * (fork === "long" ? FORK.longStaff : 1) * this.forgeReach(p) + ENEMIES[e.type].r && angDiff(Math.atan2(e.y - p.y, e.x - p.x), p.aim) <= Math.min(Math.PI, (art?.half ?? STAFF.half) * this.forgeArc(p)));
        // Bell Ringer: the third hit, when it lands, rings out over everything near.
        if (landed && step === 2 && p.powers.has("bell")) {
          for (const e of this.nearest(p.x, p.y, POWER.bell.r, 99)) { this.hitEnemy(e, c.power * B * POWER.bell.dmg, p, 0, true); this.stun(e, POWER.bell.stun); }
          this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: POWER.bell.r, c: 1 });
        }
        // Kind Strikes: the third hit, when it lands, heals those close by.
        if (landed && step === 2 && fork === "kind") for (const o of this.players.values()) if (o.state === "alive" && Math.hypot(o.x - p.x, o.y - p.y) <= FORK.kind.r) this.heal(o, o.maxHp * FORK.kind.heal, p);
        if (landed) basicLanded();
        return;
      }
      case "sanctuary": {
        this.spend(p, k); say();
        // A longer Sanctuary pulses more often, so it heals and hurts more in all.
        const pulses = Math.round(SANCTUARY.pulses * this.D(p)) + (p.powers.has("staffEchoes") ? POWER.staffEchoes : 0);
        const wander = p.powers.has("wanderSanct");
        // Three Chi: this Sanctuary is free and twice the size.
        const full = p.powers.has("chi") && p.chi >= POWER.chi.most;
        if (full) { p.chi = 0; p.mana = Math.min(this.manaOf(p), p.mana + def.mana); }
        const z = this.addZone("sanctuary", p.x, p.y, SANCTUARY.r * this.W(p) * (wander ? POWER.wanderSanct : 1) * (full ? POWER.chi.size : 1), fork === "bloom" ? 0.7 : pulses + 0.2, p, wander ? { follow: p.id } : {});
        z.root = p.powers.has("thorns");
        z.next = this.time + 1; z.left = pulses; z.dmg = (p.powers.has("scorch") ? POWER.scorch : c.power * SANCTUARY.dmg) * A;
        if (p.powers.has("sanctPull")) z.pullIn = true;
        if (p.powers.has("lastLight")) this.timers.push({ at: z.until - 0.05, run: () => {
          // Staff of Last Light: it goes out with a burst.
          this.blast(p, z.x, z.y, z.r, c.power * POWER.lastLight.dmg * A, 1);
          for (const o of this.players.values()) if (o.state === "alive" && Math.hypot(o.x - z.x, o.y - z.y) <= z.r) this.heal(o, o.maxHp * POWER.lastLight.heal, p);
        } });
        if (p.powers.has("twinSanct")) {
          // Twin Circles: a smaller one at the cursor, in every way like the first.
          const T = POWER.twinSanct, far = Math.hypot(tx - p.x, ty - p.y), cut = far > T.reach ? T.reach / far : 1;
          const z2 = this.addZone("sanctuary", p.x + (tx - p.x) * cut, p.y + (ty - p.y) * cut, z.r * T.size, z.until - this.time, p);
          z2.next = z.next; z2.left = z.left; z2.dmg = z.dmg; z2.root = z.root; z2.pullIn = z.pullIn;
          this.timers.push({ at: this.time, run: () => { z2.healTimes = z.healTimes; z2.ward = z.ward; z2.times = z.times; z2.left = z.left; z2.next = z.next; if (z.dmg === 0) z2.dmg = 0; } });
        }
        if (fork === "fire") z.healTimes = FORK.holyFireHeal;
        if (fork === "ward") { z.dmg = 0; z.ward = FORK.ward; }
        // Bloom: every pulse at once, and nothing left on the ground.
        if (fork === "bloom") { z.times = pulses; z.left = 1; z.next = this.time + 0.15; }
        return;
      }
      case "zap": {
        // Thunderbolt (a fork of Zip Zap): one bolt down the line of aim to the first enemy or wall.
        this.spend(p, k);
        let len = 0;
        while (len < ZAP.range && !blocked(this.floor, this.shut, p.x + Math.cos(aim) * (len + 0.25), p.y + Math.sin(aim) * (len + 0.25))) len += 0.25;
        let first: Enemy | null = null;
        for (const e of this.enemies) {
          const [ex, ey] = posOf(e), dx = ex - p.x, dy = ey - p.y;
          const along = dx * Math.cos(aim) + dy * Math.sin(aim), across = Math.abs(-dx * Math.sin(aim) + dy * Math.cos(aim));
          if (along > 0 && along < len && across <= ZAP.width * 2 + ENEMIES[e.type].r) { len = along; first = e; }
        }
        say({ len: round2(len) });
        this.events.push({ k: "arc", pts: [[round2(p.x), round2(p.y)], [round2(p.x + Math.cos(aim) * len), round2(p.y + Math.sin(aim) * len)]] });
        if (first) {
          first.st.shockUntil = this.time + ZAP.shockTime * this.D(p);
          first.exposedUntil = this.time + FORK.bolt.exposed;
          this.stun(first, FORK.bolt.stun);
          this.hitEnemy(first, ZAP.dps * FORK.bolt.secs * FORK.bolt.share * A, p, 6);
        }
        return;
      }
      case "flame": {
        // Fireball (a path of Flame Thrower): it flies to the first enemy or wall and bursts there.
        this.spend(p, k);
        const { len } = this.firstInLine(p, aim, FORK.fireball.range, FORK.fireball.width, posOf);
        const x = p.x + Math.cos(aim) * len, y = p.y + Math.sin(aim) * len;
        say({ len: round2(len) });
        for (const e of [...this.enemies]) if (Math.hypot(e.x - x, e.y - y) <= FORK.fireball.r + ENEMIES[e.type].r) { this.burn(e, p); this.hitEnemy(e, c.power * FORK.fireball.dmg * A, p, 4); }
        this.events.push({ k: "burst", x: round2(x), y: round2(y), r: FORK.fireball.r, c: 4 });
        return;
      }
      case "guard": case "tonic": case "attune": {
        const who = this.friendAt(p, tx, ty);
        this.spend(p, k); say({ to: who.id });
        // The shared paths bless the caster as well as the friend.
        for (const o of fork === "both" && who !== p ? [who, p] : [who]) {
          if (k === "guard") {
            o.guardUntil = this.time + AID.guard.secs * this.D(p);
            if (fork === "mend") this.heal(o, o.maxHp * FORK.guardMend, p);
            if (p.powers.has("oathShield")) o.shield = Math.min((o.maxHp * CAPS.shield) / 100, o.shield + o.maxHp * POWER.oathShield);
            if (fork === "pure" && this.cleanse(o)) this.events.push({ k: "cure", id: o.id });
          } else if (k === "tonic") {
            o.tonicUntil = this.time + AID.tonic.secs * (fork === "long" ? FORK.longTonic : 1) * this.D(p);
            if (fork === "sweet" && o !== p) o.mana = Math.min(this.manaOf(o), o.mana + FORK.sweet);
            if (p.powers.has("herbalist")) { if (this.cleanse(o)) this.events.push({ k: "cure", id: o.id }); for (let i = 1; i <= POWER.herbalist.beats; i++) this.timers.push({ at: this.time + i, run: () => this.trickle(o, (o.maxHp * POWER.herbalist.heal) / POWER.herbalist.beats) }); }
          } else if (fork === "font") o.mana = Math.min(this.manaOf(o), o.mana + FORK.font);
          else o.attuneUntil = this.time + AID.attune.secs * (fork === "long" ? FORK.longAttune : 1) * this.D(p);
          if (k === "attune" && p.powers.has("attunedStaff")) o.empowerUntil = this.time + AID.attune.secs * (fork === "long" ? FORK.longAttune : 1) * this.D(p);
          this.events.push({ k: "aid", t: k, id: p.id, to: o.id, x: round2(o.x), y: round2(o.y) });
        }
        return;
      }
      case "mend": {
        // The player under the cursor, or yourself.
        let who = p, bd = MEND.pick;
        for (const o of this.players.values()) {
          const d = Math.hypot(o.x - tx, o.y - ty);
          if (o !== p && o.state === "alive" && d <= bd && Math.hypot(o.x - p.x, o.y - p.y) <= MEND.reach) { who = o; bd = d; }
        }
        if (who.hp >= who.maxHp) return;
        const martyr = p.powers.has("martyr");
        if (martyr && p.hp <= (p.maxHp * POWER.martyr.cost) / 100) return;
        this.spend(p, k); say({ to: who.id });
        if (martyr) { p.mana += def.mana; p.hp -= (p.maxHp * POWER.martyr.cost) / 100; if (who !== p) this.heal(p, p.maxHp * POWER.martyr.self, p); }
        if (p.powers.has("ironVigil")) { who.taken = POWER.ironVigil.taken; who.takenUntil = this.time + POWER.ironVigil.secs; }
        if (p.powers.has("mendJump")) {
          const second = [...this.players.values()].filter((o) => o !== who && o.state === "alive" && o.hp < o.maxHp && Math.hypot(o.x - who.x, o.y - who.y) <= POWER.mendJump.reach).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
          if (second) this.heal(second, second.maxHp * POWER.mendJump.heal, p);
        }
        // Overflowing Grace: what would be wasted becomes a shield.
        const share = fork === "quick" ? FORK.quickMend : fork === "lasting" ? FORK.lasting.now : fork === "circle" ? FORK.circleMend.heal : MEND.heal;
        const spare = who.hp + who.maxHp * share - who.maxHp;
        if (spare > 0 && p.powers.has("overheal")) who.shield = Math.min((who.maxHp * POWER.overheal) / 100, (who.maxHp * CAPS.shield) / 100, who.shield + spare);
        this.heal(who, who.maxHp * share, p);
        if (p.powers.has("echoMend")) this.timers.push({ at: this.time + POWER.echoMend.wait, run: () => this.heal(who, who.maxHp * share * POWER.echoMend.share, p) });
        if (p.powers.has("mendBurst")) this.blast(p, who.x, who.y, POWER.mendBurst.r, c.power * POWER.mendBurst.dmg * A, 1);
        // Lasting Mend: the rest comes a second at a time.
        if (fork === "lasting") for (let i = 1; i <= FORK.lasting.secs; i++) this.timers.push({ at: this.time + i, run: () => this.trickle(who, (who.maxHp * FORK.lasting.later) / FORK.lasting.secs) });
        if (fork === "circle") for (const o of this.players.values()) if (o !== who && o.state === "alive" && Math.hypot(o.x - who.x, o.y - who.y) <= FORK.circleMend.r) this.heal(o, o.maxHp * share, p);
        return;
      }
      case "palm": {
        this.spend(p, k); say();
        this.allowLeap(p, leapOf(k, p.forks), PALM.time);
        // Comet Sandals: holy fire along the dash.
        if (p.powers.has("cometPalm")) for (const part of [0.2, 0.55, 0.9]) { const z = this.addZone("lava", p.x + Math.cos(aim) * leapOf(k, p.forks) * part, p.y + Math.sin(aim) * leapOf(k, p.forks) * part, POWER.cometPalm.r, POWER.cometPalm.secs, p); z.dmg = (c.power * POWER.cometPalm.dmg * A) / 2; }
        // Afterimage Wraps: the palm lands a second time where the dash began.
        if (p.powers.has("palmEcho")) { const from = { x: p.x, y: p.y }; this.timers.push({ at: this.time + 0.7, run: () => this.blast(p, from.x, from.y, PALM.hit * this.W(p), c.power * PALM.dmg * A, 0) }); }
        // What the palm does happens where the dash ends.
        this.timers.push({ at: this.time + PALM.time + 0.1, run: () => {
          if (p.state !== "alive") return;
          const twin = p.powers.has("twinPurge");
          // Where the dash ends, the Monk and everyone close by is healed a little.
          for (const o of this.players.values()) if (o.state === "alive" && Math.hypot(o.x - p.x, o.y - p.y) <= PALM_HEAL.r) this.heal(o, o.maxHp * PALM_HEAL.share, p);
          for (const o of this.players.values()) if (Math.hypot(o.x - p.x, o.y - p.y) <= PALM.cure * this.W(p) * (twin ? POWER.twinPurge.reach : 1) && o.state === "alive") {
            if (fork === "soothe") this.heal(o, o.maxHp * FORK.soothe, p);
            // Everything goes: poison, bleed, stun, root, slow and silence.
            const poisoned = o.poisonUntil > this.time;
            if (!poisoned && Math.max(o.bleedUntil, o.stunUntil, o.rootUntil, o.slowUntil, o.silenceUntil) <= this.time) continue;
            o.poisonUntil = 0; o.bleedUntil = 0; o.stunUntil = 0; o.rootUntil = 0; o.slowUntil = 0; o.silenceUntil = 0; this.events.push({ k: "cure", id: o.id });
            if (twin) { o.taken = POWER.twinPurge.taken; o.takenUntil = this.time + POWER.twinPurge.secs; }
            // Purge Blast: poison that is cured goes to the nearest enemy, three times as strong.
            if (poisoned && p.powers.has("purgeBlast")) for (const e of this.nearest(p.x, p.y, POWER.purgeBlast.reach, 1)) { for (let i = 0; i < POWER.purgeBlast.stacks; i++) e.st.poison.push({ dps: SLIMED.dps * POWER.purgeBlast.mult, until: this.time + SLIMED.time }); e.st.by = p.id; }
          }
          for (const e of [...this.enemies]) {
            if (Math.hypot(e.x - p.x, e.y - p.y) > PALM.hit * this.W(p) + ENEMIES[e.type].r) continue;
            if (fork === "stun") this.stun(e, FORK.stunPalm); else this.push(e, p.x, p.y, PALM.push);
            this.hitEnemy(e, c.power * PALM.dmg * A, p);
          }
          this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: round2(PALM.hit * this.W(p)), c: 0 });
        } });
        return;
      }
      case "resurrect": {
        // A downed friend first, then a ghost; once per level. Otherwise the light is for the Monk.
        const fallen = [...this.players.values()].filter((o) => o !== p && o.conn && o.state !== "alive" && o.state !== "void");
        const who = fallen.find((o) => o.state === "downed") ?? fallen[0];
        this.spend(p, k);
        if (charm === "provision") for (const o of this.players.values()) if (o.state !== "ghost" && o.potions < POTION.max) o.potions++;
        if (charm === "pilgrim") p.pilgrimUntil = this.time + CHARM.pilgrim.secs;
        if (charm === "orbs") p.orbsUntil = this.time + CHARM.orbs.secs;
        if (charm === "titan") {
          // Double health for everyone, and back again when it ends.
          const all = [...this.players.values()];
          for (const o of all) { o.titanUntil = this.time + CHARM.titan.secs; this.recalc(o); }
          this.timers.push({ at: this.time + CHARM.titan.secs + 0.05, run: () => { for (const o of all) this.recalc(o); } });
          this.events.push({ k: "aura", id, r: 1.2, secs: CHARM.titan.secs, c: "#ffd65a", all: 1 });
        }
        if (charm === "wrath") {
          const Wr = CHARM.wrath, z = this.addZone("sanctuary", p.x, p.y, SANCTUARY.r * Wr.size * this.W(p), Wr.pulses + 0.2, p);
          z.next = this.time + 0.5; z.left = Wr.pulses; z.dmg = c.power * SANCTUARY.dmg * Wr.dmg * A; z.healTimes = Wr.heal;
        }
        // The whole party is healed to full, wherever they are on the floor.
        for (const o of this.players.values()) if (o.state === "alive") { this.heal(o, o.maxHp, p); if (o !== p) this.events.push({ k: "aid", t: "resurrect", id: p.id, to: o.id, x: round2(o.x), y: round2(o.y) }); }
        if (who && p.ressLevel !== this.level) {
          p.ressLevel = this.level;
          // Mass Rebirth raises everyone who has fallen.
          for (const o of fork === "mass" ? fallen : [who]) {
            if (o.state === "ghost") this.teleport(o, p.x + 0.8, p.y);
            o.state = "alive"; o.fell = false; o.hp = Math.round(o.maxHp * (fork === "mass" || fork === "swift" ? FORK.rebirthHp : RESURRECT.hp)); o.invulnUntil = this.time + 1.5;
            p.stats.revives++;
            this.events.push({ k: "up", id: o.id });
          }
          say({ to: who.id });
        } else {
          say({ to: p.id });
          this.heal(p, p.maxHp, p);
          p.taken = RESURRECT.lightTaken; p.takenUntil = this.time + RESURRECT.light * this.D(p);
        }
        if (fork === "light") {
          for (const e of [...this.enemies]) if (Math.hypot(e.x - p.x, e.y - p.y) <= FORK.blinding.r + ENEMIES[e.type].r) this.stun(e, FORK.blinding.stun);
          this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: FORK.blinding.r, c: 1 });
        }
        return;
      }
      case "shot": case "venom": {
        this.spend(p, k); say(styled);
        const sharp = p.sharp > 0;
        if (sharp) p.sharp--;
        const dmg = c.power * (sharp ? (p.forks.backflip === "sharp" ? FORK.hunterDash.bonus : BACKFLIP.bonus) : 1) * (k === "shot" ? B : A) * (art?.dmg ?? 1);
        if (k === "venom" && p.powers.has("arrowRain")) {
          // Quiver of Storms: the arrows come down at the cursor a moment later.
          const N = POWER.arrowRain, far = Math.hypot(tx - p.x, ty - p.y), cut = far > N.reach ? N.reach / far : 1, x = p.x + (tx - p.x) * cut, y = p.y + (ty - p.y) * cut;
          this.events.push({ k: "rain", x: round2(x), y: round2(y), r: N.r, secs: N.wait });
          this.timers.push({ at: this.time + N.wait, run: () => {
            for (const e of [...this.enemies]) if (!this.isProp(e) && Math.hypot(e.x - x, e.y - y) <= N.r + ENEMIES[e.type].r) { this.envenom(e, p); this.hitEnemy(e, dmg, p, 2); }
            this.events.push({ k: "burst", x: round2(x), y: round2(y), r: N.r, c: 2 });
          } });
          return;
        }
        if (k === "venom" && p.powers.has("twinFangs")) for (const side of [-1, 1]) {
          // Twin Fangs: two lesser arrows that seek.
          const T = POWER.twinFangs, id2 = this.fire(p, k, aim + side * T.angle, ARROW.speed * T.speed, ARROW.range * T.range, ARROW.r, dmg * T.share, false, 0);
          const fang = this.shots.find((x) => x.cast === id2); if (fang) { fang.home = true; fang.weak = T.share; }
        }
        if (k === "shot" && p.powers.has("ballista") && !art) {
          // The Ballista: one great slow bolt that stops for nothing.
          const cast = this.fire(p, k, aim, ARROW.speed * POWER.ballista.speed, ARROW.range * R, ARROW.r * POWER.ballista.size, dmg * POWER.ballista.dmg, true, rtMs);
          const bolt = this.shots.find((x) => x.cast === cast); if (bolt) bolt.big = POWER.ballista.size;
          return;
        }
        const cast = this.styledShot(p, k, aim, ARROW.speed, ARROW.range * R * (fork === "long" ? FORK.longbow : 1), ARROW.r, dmg, rtMs, art);
        if (k === "venom" && p.powers.has("hydra")) for (const side of [-1, 1]) this.fire(p, k, aim + side * POWER.hydra, ARROW.speed, ARROW.range * R, ARROW.r, dmg, false, rtMs, cast);
        // Wind Runner: the arrow is followed by its twin.
        if (k === "shot" && p.double > 0) { p.double--; this.timers.push({ at: this.time + 0.12, run: () => { if (p.state === "alive") this.fire(p, "shot", p.aim, ARROW.speed, ARROW.range * R, ARROW.r, dmg, false, 0, -1); } }); }
        // Fan of Arrows: two more to either side, at half damage.
        if (k === "shot" && p.powers.has("spread")) for (const side of [-1, 1]) this.fire(p, k, aim + side * POWER.spread.angle, ARROW.speed, ARROW.range * R, ARROW.r, dmg * POWER.spread.dmg, false, rtMs, cast);
        return;
      }
      case "backflip": {
        this.spend(p, k); say();
        this.allowLeap(p, leapOf(k, p.forks), 0.25);
        // A burst of speed after the dash.
        p.fastUntil = Math.max(p.fastUntil, this.time + BACKFLIP.fastSecs);
        // Parting Gift: a fan of arrows as you go.
        if (p.powers.has("partingGift")) for (let i = 0; i < POWER.partingGift.n; i++) this.fire(p, "shot", aim + (i - (POWER.partingGift.n - 1) / 2) * POWER.partingGift.fan, ARROW.speed, ARROW.range, ARROW.r, c.power * A * POWER.partingGift.dmg, false, 0);
        if (fork !== "sharp") {
          const wide = fork === "wide";
          const z = this.addZone("caltrops", p.x, p.y, BACKFLIP.r * this.W(p) * (wide ? FORK.caltropField.r : 1), (BACKFLIP.dur + (wide ? FORK.caltropField.secs : 0)) * this.D(p), p);
          z.dmg = (c.power * BACKFLIP.bleed * A) / BLEED.time;
          if (p.powers.has("venomCaltrops")) z.venom = true;
        }
        p.sharp = fork === "wide" ? 0 : fork === "sharp" ? FORK.hunterDash.arrows : BACKFLIP.arrows;
        if (p.powers.has("windRunner")) p.double = POWER.windRunner;
        return;
      }
      case "traps": {
        this.spend(p, k); say();
        if (fork === "thrown") {
          // Thrown Traps: at the cursor, no further than their reach.
          const d = Math.hypot(tx - p.x, ty - p.y), cut = d > FORK.thrown ? FORK.thrown / d : 1, x = p.x + (tx - p.x) * cut, y = p.y + (ty - p.y) * cut;
          for (const side of [1, -1]) this.layTrap(p, x - Math.sin(aim) * 0.8 * side, y + Math.cos(aim) * 0.8 * side);
        } else if (fork === "field") for (let i = 0; i < FORK.trapField.n; i++) this.layTrap(p, p.x + Math.cos(aim + (i + 0.5) * (Math.PI / 2)) * FORK.trapField.ring, p.y + Math.sin(aim + (i + 0.5) * (Math.PI / 2)) * FORK.trapField.ring);
        else if (p.powers.has("trapLine")) for (const d of POWER.trapLine) this.layTrap(p, p.x + Math.cos(aim) * d, p.y + Math.sin(aim) * d);
        else for (let i = 0; i < TRAPS.each; i++) { const side = i === 0 ? 1 : -1; this.layTrap(p, p.x - Math.sin(aim) * 0.8 * side, p.y + Math.cos(aim) * 0.8 * side); }
        return;
      }
      case "focus": {
        this.spend(p, k);
        const ch = Math.min(1, Math.max(0, +charge || 0));
        say({ n: round2(ch) });
        const focus = c.power * (FOCUS.min + (FOCUS.max - FOCUS.min) * ch) * A * (p.charm ? CHARM.focusDmg : 1) * (charm === "snap" ? CHARM.snap.dmg : 1);
        p.drawUntil = 0;
        // What the shot leaves on the ground behind it: fire (Trident) or poison (Viper Shot).
        const trail = (a: number, kind: "lava" | "venom", T: { step: number; r: number; secs: number; dmg: number }) => {
          for (let d = T.step; d <= FOCUS.range; d += T.step) {
            const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
            if (blocked(this.floor, this.shut, x, y)) break;
            this.addZone(kind, x, y, T.r, T.secs, p).dmg = (c.power * T.dmg * A) / 2;
          }
        };
        if (charm === "trident") for (const side of [-1, 0, 1]) { if (side) this.fire(p, k, p.aim + side * CHARM.trident.angle, FOCUS.speed, FOCUS.range, FOCUS.r * this.W(p), focus, fork !== "burst", 0); trail(p.aim + side * CHARM.trident.angle, "lava", CHARM.trident); }
        if (charm === "viper") trail(p.aim, "venom", CHARM.viper);
        const loose = (dmg: number, lagMs: number) => {
          if (!p.powers.has("volley")) return void this.fire(p, k, p.aim, FOCUS.speed, FOCUS.range, FOCUS.r * this.W(p), dmg, fork !== "burst", lagMs);
          // Focused Volley: five thinner shots in a fan.
          let cast = 0;
          for (let i = 0; i < POWER.volley.n; i++) cast = this.fire(p, k, p.aim + (i - (POWER.volley.n - 1) / 2) * POWER.volley.angle, FOCUS.speed, FOCUS.range, FOCUS.r * this.W(p), dmg * POWER.volley.dmg, true, i === 2 ? lagMs : 0, i === 2 ? 0 : cast || -1);
        };
        loose(focus, rtMs);
        if (ch >= 0.99 && p.powers.has("focusEcho")) this.timers.push({ at: this.time + POWER.focusEcho.secs, run: () => { if (p.state === "alive") { this.events.push({ k: "cast", id, a: k, ang: round2(p.aim), x: round2(p.x), y: round2(p.y), n: 1 }); loose(focus * POWER.focusEcho.dmg, 0); } } });
        return;
      }
      case "icicle": {
        this.spend(p, k); say(styled);
        // Spellthirst: a little mana for a much harder icicle.
        const thirst = p.powers.has("spellthirst") && p.mana >= POWER.spellthirst.mana ? ((p.mana -= POWER.spellthirst.mana), POWER.spellthirst.dmg) : 1;
        if (p.powers.has("frozenOrbit")) {
          // Frozen Orbit: the icicle joins the ring about the Wizard instead of flying.
          p.iceRing = Math.min(POWER.frozenOrbit.most, (p.iceRing ?? 0) + 1); p.iceDmg = ICICLE.dmg * B * thirst * POWER.frozenOrbit.dmg;
          this.events.push({ k: "ring", id, key: "ice", n: p.iceRing, secs: 600, c: "#a9e4ff", r: POWER.frozenOrbit.r });
          return;
        }
        const cast = this.styledShot(p, k, aim - (fork === "twin" ? FORK.twinIcicle : 0), ICICLE.speed, ICICLE.range * R, ICICLE.r, ICICLE.dmg * B * thirst * (art?.dmg ?? 1), rtMs, art);
        // Twin Icicles: a second beside the first.
        if (fork === "twin") this.fire(p, k, aim + FORK.twinIcicle, ICICLE.speed, ICICLE.range * R, ICICLE.r, ICICLE.dmg * B * (art?.dmg ?? 1), false, rtMs, cast);
        const ice = this.shots.find((x) => x.cast === cast);
        if (ice && p.powers.has("glacialSpike") && ++p.icicles % POWER.glacialSpike === 0) ice.freeze = true;
        if (ice && p.powers.has("snowball")) ice.grow = true;
        return;
      }
      case "blink": {
        this.spend(p, k); say();
        this.allowLeap(p, leapOf(k, p.forks), 0.1);
        this.heal(p, p.maxHp * BLINK_BOON.heal, p); p.blinkRegenUntil = this.time + BLINK_BOON.secs;
        // Stormstep: lightning along the way.
        if (p.powers.has("stormstep")) this.lineStrike(p, Math.atan2(ty - p.y, tx - p.x), Math.min(leapOf(k, p.forks), Math.hypot(tx - p.x, ty - p.y)), POWER.stormstep.width, c.power * POWER.stormstep.dmg * A, 6, "190, 160, 255");
        if (fork === "blast") this.blast(p, p.x, p.y, FORK.blastOff.r, c.power * FORK.blastOff.dmg * A, 5);
        if (p.powers.has("blinkSwap")) {
          // Trickster's Cloak: the enemy under the cursor is put where you were.
          const other = this.nearest(tx, ty, POWER.blinkSwap.pick, 1, (e) => this.fixed(e) || Math.hypot(e.x - p.x, e.y - p.y) > POWER.blinkSwap.reach)[0];
          if (other) { other.x = p.x; other.y = p.y; this.stun(other, 0.4); }
        }
        if (p.powers.has("frostNova")) {
          for (const e of this.enemies) if (Math.hypot(e.x - p.x, e.y - p.y) <= POWER.frostNova.r + ENEMIES[e.type].r) for (let i = 0; i < POWER.frostNova.stacks; i++) this.chill(e);
          this.events.push({ k: "burst", x: round2(p.x), y: round2(p.y), r: POWER.frostNova.r, c: 5 });
        }
        p.taken = fork === "phase" ? FORK.phase.taken : BLINK.taken; p.takenUntil = this.time + (fork === "phase" ? FORK.phase.secs : BLINK.time) * this.D(p);
        return;
      }
      case "eruption": {
        // No further than its reach from the caster.
        const d = Math.hypot(tx - p.x, ty - p.y), cut = d > ERUPTION.reach ? ERUPTION.reach / d : 1;
        const x = p.x + (tx - p.x) * cut, y = p.y + (ty - p.y) * cut;
        this.spend(p, k);
        if (charm === "spirit") {
          // Fire Spirit: the eruption goes off as ever, and the Wizard burns as well.
          p.spiritUntil = this.time + CHARM.spirit.secs * this.D(p);
          this.events.push({ k: "aura", id, r: 1.1, secs: CHARM.spirit.secs * this.D(p), c: "#ff8a2e", fire: 1 });
        }
        say({ x: round2(x), y: round2(y) });
        const er = ERUPTION.r * this.W(p) * (fork === "great" ? FORK.great : 1) * (charm === "vast" ? CHARM.vast.r : 1), burst = c.power * ERUPTION.burst * A, ice = fork === "frozen";
        const lasts = ERUPTION.dur * this.D(p) * (charm === "vast" ? CHARM.vast.secs : 1);
        if (charm === "storm") {
          // Storm Call: on top of the eruption, lightning comes down on the place for as long as the storm lasts.
          const St = CHARM.storm, sr = er * St.size, secs = St.secs * this.D(p);
          this.events.push({ k: "storm", x: round2(x), y: round2(y), r: round2(sr), secs });
          for (let n = 0; n * St.every < secs; n++) this.timers.push({ at: this.time + 0.25 + n * St.every, run: () => {
            const inside = this.enemies.filter((e) => !this.isProp(e) && Math.hypot(e.x - x, e.y - y) <= sr + ENEMIES[e.type].r);
            const aim2 = this.rng() * 6.283, far = Math.sqrt(this.rng()) * sr, on = inside.length ? inside[Math.floor(this.rng() * inside.length)] : null;
            const bx = on ? on.x : x + Math.cos(aim2) * far, by2 = on ? on.y : y + Math.sin(aim2) * far;
            this.events.push({ k: "skybolt", x: round2(bx), y: round2(by2) });
            for (const e of inside) if (Math.hypot(e.x - bx, e.y - by2) <= St.r + ENEMIES[e.type].r) { this.cripple(e); e.st.chillUntil = Math.max(e.st.chillUntil, this.time + 1.5); this.hitEnemy(e, c.power * St.dmg * A, p, 6); }
          } });
        }
        if (charm === "rings") for (let n = 1; n * CHARM.rings.every <= lasts + 0.01; n++) {
          // A ring of fire runs out from the middle, and burns each enemy it passes once.
          const Ri = CHARM.rings, seen = new Set<number>();
          this.timers.push({ at: this.time + n * Ri.every, run: () => this.events.push({ k: "firering", x: round2(x), y: round2(y), r: Ri.r, secs: Ri.secs }) });
          for (let s2 = 1; s2 <= 6; s2++) this.timers.push({ at: this.time + n * Ri.every + (Ri.secs * s2) / 6, run: () => {
            const at = (Ri.r * s2) / 6;
            for (const e of this.enemies) { const d = Math.hypot(e.x - x, e.y - y); if (!seen.has(e.id) && !this.isProp(e) && Math.abs(d - at) <= Ri.wide + ENEMIES[e.type].r) { seen.add(e.id); this.burn(e, p); this.hitEnemy(e, c.power * Ri.dmg * A, p, 4); } }
          } });
        }
        if (p.powers.has("dragIn")) for (const e of this.enemies) if (Math.hypot(e.x - x, e.y - y) <= er + POWER.dragIn + ENEMIES[e.type].r) this.pull(e, x, y, POWER.dragIn + 1);
        for (const e of [...this.enemies]) if (Math.hypot(e.x - x, e.y - y) <= er + ENEMIES[e.type].r) { if (ice) this.freezeNow(e); else this.burn(e, p); this.hitEnemy(e, burst, p, ice ? 5 : 4); }
        if (p.powers.has("aftershocks")) for (let i = 1; i <= POWER.aftershocks.n; i++) this.timers.push({ at: this.time + i, run: () => this.blast(p, x, y, er, burst * POWER.aftershocks.dmg, 4) });
        if (p.powers.has("twinCraters")) for (const side of [-1, 1]) {
          const cx = x - Math.sin(aim) * POWER.twinCraters.off * side, cy = y + Math.cos(aim) * POWER.twinCraters.off * side;
          this.timers.push({ at: this.time + 0.4, run: () => this.blast(p, cx, cy, er * POWER.twinCraters.r, burst * POWER.twinCraters.dmg, 4) });
        }
        if (!ice) {
          const z = this.addZone("lava", x, y, er, lasts, p, p.powers.has("livingEruption") ? { crawl: true } : {});
          z.dmg = (c.power * ERUPTION.lava * A) / 2;
          if (fork === "hearth") z.warm = FORK.hearth;
        }
        this.events.push({ k: "burst", x: round2(x), y: round2(y), r: round2(er), c: ice ? 5 : 4 });
        return;
      }
    }
  }

  /** Star-Forged: five blades of light strike out from the player, evenly spread, the first along their aim. */
  private starStrike(p: Player, dmg: number) {
    const S = POWER.star;
    for (const e of [...this.enemies]) {
      if (this.isProp(e)) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y), an = Math.atan2(e.y - p.y, e.x - p.x);
      if (d > S.reach + ENEMIES[e.type].r) continue;
      let on = d < 1;
      for (let i = 0; i < S.rays && !on; i++) on = angDiff(an, p.aim + (i * 2 * Math.PI) / S.rays) <= S.half + ENEMIES[e.type].r / Math.max(1, d);
      if (on) this.hitEnemy(e, dmg, p, 7);
    }
    this.events.push({ k: "star", x: round2(p.x), y: round2(p.y), a: round2(p.aim), r: S.reach, n: S.rays });
  }
  /** Everything along a straight line from the player is struck: Faultline's crack in the floor, Stormstep's lightning. */
  private lineStrike(p: Player, aim: number, reach: number, width: number, dmg: number, tint: Tint, colour: string) {
    for (const e of [...this.enemies]) {
      if (this.isProp(e)) continue;
      const dx = e.x - p.x, dy = e.y - p.y, along = dx * Math.cos(aim) + dy * Math.sin(aim), across = Math.abs(-dx * Math.sin(aim) + dy * Math.cos(aim));
      if (along > -0.3 && along <= reach + ENEMIES[e.type].r && across <= width + ENEMIES[e.type].r) this.hitEnemy(e, dmg, p, tint);
    }
    this.events.push({ k: "line", x: round2(p.x), y: round2(p.y), a: round2(aim), r: round2(reach), c: colour });
  }
  /** Poison an enemy as a Venom Arrow does (with its paths and ranks). */
  private envenom(e: Enemy, by: Player) {
    const c = CLASSES[by.cls], path = by.forks.venom, most = by.powers.has("venomStacks") ? POWER.venomStacks : VENOM.stacks;
    const dps = (c.power * VENOM.total * this.A(by) * (1 + RANK.power * (by.ranks.venom ?? 0)) * (path === "weak" ? FORK.weakVenom.poison : path === "deep" ? FORK.deepVenom : 1)) / VENOM.time;
    e.st.poison.push({ dps, until: this.time + VENOM.time * this.D(by) }); if (e.st.poison.length > most) e.st.poison.shift(); e.st.by = by.id;
  }
  /** The void weapon's singularity: for a moment it drags every enemy near it to its middle, and leaves each one easier to hurt. */
  private singularity(by: Player, x: number, y: number) {
    const S = POWER.singularity;
    by.voidAt = this.time + S.cd;
    this.events.push({ k: "sing", x: round2(x), y: round2(y), r: S.r, secs: S.secs });
    for (let i = 0; i * S.every < S.secs; i++) this.timers.push({ at: this.time + i * S.every, run: () => {
      for (const o of this.nearest(x, y, S.r, 99)) { if (!o.boss) this.pull(o, x, y, S.pull); o.exposedUntil = Math.max(o.exposedUntil ?? 0, this.time + S.weak); }
    } });
  }
  /** Clear poison, bleeds, stuns, roots, slows and silences from a player. True if there was anything to clear. */
  private cleanse(o: Player): boolean {
    if (o.poisonUntil <= this.time && Math.max(o.bleedUntil, o.stunUntil, o.rootUntil, o.slowUntil, o.silenceUntil) <= this.time) return false;
    o.poisonUntil = 0; o.bleedUntil = 0; o.stunUntil = 0; o.rootUntil = 0; o.slowUntil = 0; o.silenceUntil = 0;
    return true;
  }
  /** Freeze an enemy now (a boss is staggered), unless it was frozen a moment ago. */
  private freezeNow(e: Enemy) {
    if (this.time >= e.st.freezeImmune) { e.st.chill = (e.boss ? ICICLE.bossStacks : ICICLE.stacks) - 1; e.st.chillUntil = this.time + 1; }
    this.chill(e);
  }
  /** How far a straight shot from the player goes before a wall or the first enemy, and that enemy. */
  private firstInLine(p: Player, aim: number, range: number, width: number, posOf: (e: Enemy) => [number, number]): { len: number; first: Enemy | null } {
    let len = 0;
    while (len < range && !blocked(this.floor, this.shut, p.x + Math.cos(aim) * (len + 0.25), p.y + Math.sin(aim) * (len + 0.25))) len += 0.25;
    let first: Enemy | null = null;
    for (const e of this.enemies) {
      if (this.isProp(e)) continue;
      const [ex, ey] = posOf(e), dx = ex - p.x, dy = ey - p.y;
      const along = dx * Math.cos(aim) + dy * Math.sin(aim), across = Math.abs(-dx * Math.sin(aim) + dy * Math.cos(aim));
      if (along > 0 && along < len && across <= width + ENEMIES[e.type].r) { len = along; first = e; }
    }
    return { len, first };
  }
  /** Start or stop a held ability (Flame Thrower, Zip Zap). */
  /** The living player nearest the cursor, if one is close to it and within reach; otherwise the caster. */
  private friendAt(p: Player, tx: number, ty: number): Player {
    let who = p, bd = AID.pick;
    for (const o of this.players.values()) {
      const d = Math.hypot(o.x - tx, o.y - ty);
      if (o !== p && o.state === "alive" && d <= bd && Math.hypot(o.x - p.x, o.y - p.y) <= AID.reach) { who = o; bd = d; }
    }
    return who;
  }

  channel(id: string, k: AbilityId, on: boolean, tx = NaN, ty = NaN) {
    const p = this.players.get(id);
    if (!p) return;
    // A Bulwark let go: the bash it was holding back.
    if (!on && p.chan?.k === "bash") return this.bulwarkEnd(p);
    if (!on) return this.stopChannel(p);
    const def = ABILITY[k];
    if (this.time < p.stunUntil || this.time < p.silenceUntil) return;
    if (p.state !== "alive" || !def || howOf(k, p.forks) !== "hold" || !CLASSES[p.cls].kit.includes(k) || !this.isReady(p, k) || p.mana < (k === "bash" ? manaCost(k, p.cls, p.ranks, p.forks) : 3)) return;
    this.stopChannel(p);
    p.chan = { k, since: this.time, next: this.time };
    if (k === "lifeline") {
      const who = Number.isFinite(tx) && Number.isFinite(ty) ? this.friendAt(p, tx, ty) : p;
      p.chan.to = who.id;
      this.events.push({ k: "aid", t: k, id: p.id, to: who.id, x: round2(who.x), y: round2(who.y) });
    }
  }

  /** True while a held Shield Bash is being let go, so that the bash itself may be cast. */
  private releasing = false;
  /** A Bulwark ends: the shield comes down and the bash goes out the way the player faces. */
  private bulwarkEnd(p: Player) {
    if (p.chan?.k !== "bash") return;
    p.chan = null;
    this.releasing = true;
    this.cast(p.id, "bash", p.aim, p.x + Math.cos(p.aim) * 2, p.y + Math.sin(p.aim) * 2, 0);
    this.releasing = false;
  }
  private stopChannel(p: Player) {
    if (!p.chan) return;
    // A Bulwark that is broken off (a stun, another ability) has no bash, but its cooldown starts.
    p.ready[p.chan.k] = this.time + this.cdOf(p, p.chan.k);
    p.chan = null; p.beam = 0;
  }

  private spend(p: Player, k: AbilityId) {
    this.stopChannel(p);
    p.mana -= manaCost(k, p.cls, p.ranks, p.forks, this.charmLess(p, k));
    // Hourglass of Echoes: the ultimate makes everything else ready.
    if (k === CLASSES[p.cls].kit[4] && p.powers.has("timeLoop")) for (const o of CLASSES[p.cls].kit) if (o !== k) { p.ready[o] = 0; if (p.charges[o]) p.charges[o]!.n = this.maxCharges(p, o); }
    // The Echo Stone takes its price in blood.
    if (k === CLASSES[p.cls].kit[4] && p.powers.has("echoStone")) p.hp = Math.max(1, p.hp - (p.maxHp * POWER.echoStone.cost) / 100);
    if (this.maxCharges(p, k) > 1) {
      // A charged ability: use one, start the next recharging, and wait a moment before the second.
      const c = this.chargeOf(p, k);
      if (c.n === this.maxCharges(p, k)) c.at = this.time + this.cdOf(p, k);
      c.n--;
      p.ready[k] = this.time + CAPS.chargeGap;
    } else p.ready[k] = this.time + this.cdOf(p, k);
  }

  /**
   * Launch an arrow or spell. It starts as far along as the player's own screen already shows it.
   * What it does after a hit comes from the owner's gear. Returns the id of its cast.
   */
  private fire(p: Player, kind: Projectile["kind"], aim: number, speed: number, range: number, r: number, dmg: number, through: boolean, rtMs: number, cast = 0): number {
    const lead = rtMs ? Math.min(MAX_LEAD_MS, Math.max(0, this.nowMs - rtMs - SCREEN_DELAY_MS)) / 1000 : 0;
    const basic = kind === "shot" || kind === "icicle";
    const has = (x: PowerId) => basic && p.powers.has(x);
    const s: Projectile = {
      id: this.nextId++, kind, owner: p.id, x: p.x + Math.cos(aim) * 0.4, y: p.y + Math.sin(aim) * 0.4, vx: Math.cos(aim) * speed, vy: Math.sin(aim) * speed, left: range, r, dmg, hit: new Set(),
      pierce: through || (kind === "icicle" && p.powers.has("icePierce")) ? 99 : (has("pierce1") ? 1 : 0) + (kind === "shot" && p.powers.has("pierce2") ? 2 : 0),
      bounce: has("bounce2") ? 2 : has("bounce1") ? 1 : 0, chain: has("chain") ? 1 : 0, split: has("split"), ret: has("return"), cast: 0,
    };
    // Reforges add to what the weapon and Legendaries give: the counts add up, and a thing either is or is not.
    if (basic) {
      const F = (id: ReforgeId) => p.forges[id] ?? 0;
      if (s.pierce < 99) s.pierce += F("pierce") * REFORGES.pierce.n;
      s.bounce += F("bounce") * REFORGES.bounce.n; s.chain += F("chain") * REFORGES.chain.n;
      if (F("split")) s.split = true;
      if (F("ret")) s.ret = true;
      if (F("burst")) s.burst = F("burst");
    }
    s.cast = cast > 0 ? cast : s.id;
    if ((kind === "shot" || kind === "venom") && p.powers.has("homing")) s.home = true;
    this.dressing?.(s);
    this.launch(s, lead, cast ? 1 : 0);
    return s.cast;
  }

  /** While a styled basic attack is being loosed: what its style does to each projectile before it flies. */
  private dressing: ((s: Projectile) => void) | null = null;
  /**
   * A basic arrow or icicle, as the weapon's style makes it: faster or slower, bigger, through more enemies, perhaps
   * freezing, and perhaps several at once in a fan or side by side. Only the first of several gives mana when it hits.
   */
  private styledShot(p: Player, kind: "shot" | "venom" | "icicle", aim: number, speed: number, range: number, r: number, dmg: number, rtMs: number, art: (typeof ARTS)[keyof typeof ARTS] | null): number {
    const a = kind === "venom" ? null : art;
    const F = (id: ReforgeId) => (kind === "venom" ? 0 : p.forges[id] ?? 0);
    const more = F("multi") * REFORGES.multi.extra, heavy = 1 + F("heavy") * REFORGES.heavy.size, swift = 1 + F("swift") * REFORGES.swift.by;
    dmg *= REFORGES.multi.dmg ** F("multi") * (1 + F("heavy") * REFORGES.heavy.dmg);
    speed *= swift; range *= swift; r *= heavy;
    // Each is dressed before it flies, so even one loosed point-blank goes through and freezes as it should.
    this.dressing = (s) => {
      if (a?.pierce) s.pierce = a.pierce >= 99 ? 99 : s.pierce + a.pierce;
      if (a?.freeze && this.rng() < a.freeze) s.freeze = true;
      if (s.cast !== s.id) s.quiet = true;
      if (a?.r || heavy > 1) s.big = (a?.r ?? 1) * heavy;
    };
    const n = (a?.n ?? 1) + more;
    // The middle one (or, of an even number, the one just left of the middle) is the one the player's own screen drew.
    const lead = Math.floor((n - 1) / 2);
    const offset = (i: number) => (i - (n - 1) / 2);
    const one = (i: number, cast: number) => {
      // Extra shots fan out as the weapon's own do; a weapon that looses them side by side keeps them side by side.
      const turn = a?.angle ? offset(i) * a.angle : !a?.side && more ? offset(i) * REFORGES.multi.angle : 0, slide = a?.side ? offset(i) * a.side : 0;
      const was = { x: p.x, y: p.y };
      // Side by side: each starts a little to one side of the bow.
      p.x -= Math.sin(aim) * slide; p.y += Math.cos(aim) * slide;
      const id = this.fire(p, kind, aim + turn, speed * (a?.speed ?? 1), range * (a?.range ?? 1), r * (a?.r ?? 1), dmg, false, rtMs, cast);
      p.x = was.x; p.y = was.y;
      return id;
    };
    const cast = one(lead, 0);
    for (let i = 0; i < n; i++) if (i !== lead) one(i, cast);
    this.dressing = null;
    return cast;
  }

  /** Put a projectile in the air and tell the browsers. `child` marks one the owner's browser did not draw for itself. */
  private launch(s: Projectile, lead = 0, child = 1) {
    this.events.push({ k: "pj", id: s.id, o: s.owner, kd: s.kind, x: round2(s.x), y: round2(s.y), vx: round2(s.vx), vy: round2(s.vy), ms0: Math.round(this.nowMs - lead * 1000), range: round2(s.left), c: child, sz: s.big });
    this.shots.push(s);
    if (lead > 0) this.flyShot(s, lead);
  }

  /** A new projectile that carries on from another: after a bounce, a jump, a split or a turn for home. */
  private follow(s: Projectile, angle: number, range: number, over: Partial<Projectile> = {}) {
    if (this.shots.filter((o) => o.cast === s.cast).length >= CAPS.projectiles) return;
    const speed = Math.hypot(s.vx, s.vy);
    this.launch({ ...s, id: this.nextId++, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, left: range, hit: new Set(s.hit), ...over });
  }

  /** Move a shot for `dt` seconds in short steps, hitting what it meets. Returns false when it is spent. */
  private flyShot(s: Projectile, dt: number): boolean {
    const by = this.players.get(s.owner);
    if (!by) return this.endShot(s);
    const speed = Math.hypot(s.vx, s.vy);
    if (s.home) {
      // A Seeker arrow turns a little toward the nearest enemy ahead of it, and the browsers are told its new line.
      const a = Math.atan2(s.vy, s.vx);
      const prey = this.nearest(s.x, s.y, POWER.homing.reach, 1, (e) => s.hit.has(e.id) || angDiff(Math.atan2(e.y - s.y, e.x - s.x), a) > POWER.homing.cone)[0];
      if (prey) {
        let turn = Math.atan2(prey.y - s.y, prey.x - s.x) - a;
        while (turn > Math.PI) turn -= 2 * Math.PI;
        while (turn < -Math.PI) turn += 2 * Math.PI;
        const by2 = Math.max(-POWER.homing.turn * dt, Math.min(POWER.homing.turn * dt, turn));
        if (Math.abs(by2) > 0.01) {
          s.vx = Math.cos(a + by2) * speed; s.vy = Math.sin(a + by2) * speed;
          this.events.push({ k: "pjv", id: s.id, x: round2(s.x), y: round2(s.y), vx: round2(s.vx), vy: round2(s.vy), ms0: Math.round(this.nowMs), range: round2(s.left) });
        }
      }
    }
    let dist = Math.min(s.left, speed * dt);
    s.left -= dist;
    while (dist > 0) {
      const step = Math.min(0.3, dist);
      dist -= step;
      const ox = s.x, oy = s.y;
      s.x += (s.vx / speed) * step; s.y += (s.vy / speed) * step;
      if (s.grow) { s.r += POWER.snowball.r * step; s.dmg += ICICLE.dmg * POWER.snowball.dmg * step; }
      if (blocked(this.floor, this.shut, s.x, s.y)) {
        if (s.bounce > 0 && s.left + dist > 0.5) {
          // Off the wall: turn around on whichever axis ran into it.
          const hitX = blocked(this.floor, this.shut, s.x, oy), hitY = blocked(this.floor, this.shut, ox, s.y);
          let vx = s.vx, vy = s.vy;
          if (hitX) vx = -vx;
          if (hitY) vy = -vy;
          if (!hitX && !hitY) { vx = -vx; vy = -vy; }
          s.x = ox; s.y = oy;
          this.follow(s, Math.atan2(vy, vx), s.left + dist, { bounce: s.bounce - 1 });
          return this.endShot(s, true);
        }
        s.x = ox; s.y = oy;
        return this.endShot(s);
      }
      for (const e of [...this.enemies]) {
        if (e.rival === s.owner || s.hit.has(e.id) || Math.hypot(e.x - s.x, e.y - s.y) > s.r + ENEMIES[e.type].r + GENEROUS * 0.5) continue;
        s.hit.add(e.id);
        this.shotHits(s, e, by);
        // Bursting: every other enemy close by takes a share.
        if (s.burst && by) {
          for (const o of this.nearest(e.x, e.y, REFORGES.burst.r, 8, (x) => x === e)) this.hitEnemy(o, s.dmg * REFORGES.burst.dmg * s.burst, by, 0, true);
          this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: REFORGES.burst.r, c: 0 });
        }
        // One thing per hit, in this order: split, go through, jump to another enemy.
        if (s.split) {
          const a = Math.atan2(s.vy, s.vx);
          for (let i = 0; i < POWER.split.n; i++) this.follow(s, a + (i - (POWER.split.n - 1) / 2) * POWER.split.angle, POWER.split.range, { split: false, ret: false, chain: 0, pierce: 0, dmg: s.dmg * POWER.split.dmg });
          return this.endShot(s, true);
        }
        if (s.pierce > 0) { s.pierce--; continue; }
        if (s.chain > 0) {
          let next: Enemy | null = null, nd = POWER.chain;
          for (const o of this.enemies) { const d = Math.hypot(o.x - s.x, o.y - s.y); if (o.rival !== s.owner && !s.hit.has(o.id) && d <= nd) { next = o; nd = d; } }
          if (next) { this.follow(s, Math.atan2(next.y - s.y, next.x - s.x), nd + 1, { chain: s.chain - 1 }); return this.endShot(s, true); }
        }
        return this.endShot(s);
      }
    }
    return s.left > 0 ? true : this.endShot(s);
  }

  /** A shot is spent. Unless something carries on from it (`handed`), a returning one turns for home. */
  private endShot(s: Projectile, handed = false): false {
    const i = this.shots.indexOf(s);
    if (i >= 0) this.shots.splice(i, 1);
    this.events.push({ k: "pjx", id: s.id, x: round2(s.x), y: round2(s.y) });
    const by = this.players.get(s.owner);
    if (!handed && s.ret && by) {
      // It turns a little way past where it stopped, so it comes back through whatever it hit.
      const speed = Math.hypot(s.vx, s.vy), fx = s.x + (s.vx / speed) * RETURN_PAST, fy = s.y + (s.vy / speed) * RETURN_PAST;
      if (!blocked(this.floor, this.shut, fx, fy)) { s.x = fx; s.y = fy; }
      const d = Math.hypot(by.x - s.x, by.y - s.y);
      if (d > 1) this.follow(s, Math.atan2(by.y - s.y, by.x - s.x), d, { ret: false, split: false, chain: 0, bounce: 0, pierce: 99, dmg: s.dmg * POWER.return, hit: new Set() });
    }
    return false;
  }

  private shotHits(s: Projectile, e: Enemy, by: Player) {
    const c = CLASSES[by.cls];
    if (s.kind === "venom") {
      const path = by.forks.venom, most = by.powers.has("venomStacks") ? POWER.venomStacks : VENOM.stacks;
      const dps = (c.power * VENOM.total * this.A(by) * (1 + RANK.power * (by.ranks.venom ?? 0)) * (path === "weak" ? FORK.weakVenom.poison : path === "deep" ? FORK.deepVenom : 1) * (s.weak ?? 1)) / VENOM.time;
      // Festering Bow: an enemy already poisoned bursts with all the poison left in it.
      if (by.powers.has("fester") && !s.weak) {
        const left = e.st.poison.reduce((n, q) => n + q.dps * Math.max(0, q.until - this.time), 0);
        if (left > 0) { e.st.poison = []; for (const o of [e, ...this.nearest(e.x, e.y, POWER.fester.r, 99, (x) => x === e)]) this.hitEnemy(o, left, by, 2, true); this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: POWER.fester.r, c: 2 }); }
      }
      // Venom Cloud: the same poison on everything close to where it lands.
      const all = path === "cloud" ? [e, ...this.nearest(e.x, e.y, FORK.cloud, 99, (x) => x === e)] : [e];
      for (const o of all) { o.st.poison.push({ dps, until: this.time + VENOM.time * this.D(by) }); if (o.st.poison.length > most) o.st.poison.shift(); o.st.by = by.id; }
      if (path === "cloud") this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: FORK.cloud, c: 2 });
      if (path === "weak") e.exposedUntil = this.time + FORK.weakVenom.secs;
    } else if (s.kind === "icicle") {
      // Glacial Spike: frozen at a touch.
      if (s.freeze && this.time >= e.st.freezeImmune) { e.st.chill = (e.boss ? ICICLE.bossStacks : ICICLE.stacks) - 1; e.st.chillUntil = this.time + 1; }
      this.chill(e);
      if (by.forks.icicle === "deep") this.chill(e);
    } else if (s.kind === "shield") { this.stun(e, BASH.stun * this.D(by)); e.taunt = by.id; e.tauntUntil = this.time + BASH.taunt * this.D(by); }
    else if (s.kind === "focus") {
      if (by.powers.has("deadeye")) s.dmg *= 1 + POWER.deadeye * Math.min(1, s.hit.size - 1);
      if (by.powers.has("focusPin")) this.push(e, by.x, by.y, POWER.focusPin);
      if (by.forks.focus === "pin") this.stun(e, FORK.pin);
      if (by.charm && by.charmPick === "impact") { this.push(e, by.x, by.y, CHARM.impact.push); this.stun(e, CHARM.impact.stun); this.bleed(e, (CLASSES[by.cls].power * CHARM.impact.bleed * this.A(by)) / BLEED.time, by); }
      if (by.charm && by.charmPick === "viper") this.envenom(e, by);
      if (by.forks.focus === "burst") {
        // Bursting Shot: it goes off on the first enemy, and everything round it is hit as hard.
        for (const o of this.nearest(e.x, e.y, FORK.bursting, 99, (x) => x === e)) this.hitEnemy(o, s.dmg, by, 0, false, false, true);
        this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: FORK.bursting, c: 0 });
      }
    }
    // Barbed Arrows: every arrow opens a wound.
    if (s.kind === "shot" && by.forks.shot === "barbed") this.bleed(e, (s.dmg * FORK.barbed) / BLEED.time, by);
    if ((s.kind === "shot" || s.kind === "icicle") && !s.quiet) by.mana = Math.min(this.manaOf(by), by.mana + MANA_PER_HIT);
    this.hitEnemy(e, s.dmg, by, s.kind === "icicle" ? 5 : s.kind === "venom" ? 2 : 0, false, s.kind === "shot" || s.kind === "icicle", s.kind === "focus");
  }

  // ---------------------------------------------------------------- what attacks do to enemies

  /** Stun. A boss is only staggered, and less each time (BOSS_STUN). */
  private stun(e: Enemy, secs: number) {
    // A shocked enemy stays stunned longer (SYNERGY).
    if (this.time < e.st.shockUntil) secs *= SYNERGY.shockStun;
    if (e.rival) { const foe = this.players.get(e.rival); if (foe && this.task?.state === 1 && this.time >= foe.invulnUntil) foe.stunUntil = Math.max(foe.stunUntil, this.time + secs * TASK.stun); return; }
    if (e.boss) {
      if (this.time > (e.stunReset ?? 0)) e.stunWorn = 0;
      secs *= BOSS_STUN.first * Math.pow(BOSS_STUN.fall, e.stunWorn ?? 0);
      e.stunWorn = (e.stunWorn ?? 0) + 1; e.stunReset = this.time + BOSS_STUN.reset;
      if (secs < BOSS_STUN.least) return;
    }
    if (e.champion) secs *= 0.5;
    this.cancelTelegraphs(e);
    e.state = "stun";
    e.until = Math.max(e.until, this.time + secs);
  }

  /** Bosses and rifts cannot be shoved. */
  private fixed(e: Enemy) { return !!e.boss || e.type === "rift" || this.isProp(e); }
  /** A barrel: it is in the list of enemies so that every attack can hit it, but it is not one. */
  private isProp(e: Enemy) { return !!ENEMIES[e.type].prop; }

  /** Push an enemy away from a point. Bosses do not budge. */
  private push(e: Enemy, fromX: number, fromY: number, dist: number) {
    if (this.fixed(e)) return;
    if (dist >= REACT.push) this.spill(e);
    const a = Math.atan2(e.y - fromY, e.x - fromX);
    e.vx = (Math.cos(a) * dist) / 0.15; e.vy = (Math.sin(a) * dist) / 0.15; e.pushUntil = this.time + 0.15 + TICK / 2;
  }

  /** Cinderpop and Rupture: a burning or bleeding enemy that is shoved leaves its fire or its blood on the floor. */
  private spill(e: Enemy) {
    const st = e.st, burning = this.time < st.burnUntil, bleeding = this.time < st.bleedUntil;
    if (!burning && !bleeding) return;
    const owner = this.players.get(st.by ?? "");
    if (!owner || this.zones.filter((z) => z.react).length >= REACT.pools) return;
    const power = CLASSES[owner.cls].power * this.A(owner);
    if (burning) {
      st.burnUntil = 0;
      this.addZone("lava", e.x, e.y, REACT.cinder.r, REACT.cinder.secs, owner, { react: true }).dmg = power * REACT.cinder.dmg;
      this.events.push({ k: "react", n: "cinder", x: round2(e.x), y: round2(e.y), r: REACT.cinder.r });
    } else {
      st.bleedUntil = 0;
      this.addZone("caltrops", e.x, e.y, REACT.rupture.r, REACT.rupture.secs, owner, { react: true, blood: true }).dmg = (power * REACT.rupture.bleed) / BLEED.time;
      this.events.push({ k: "react", n: "rupture", x: round2(e.x), y: round2(e.y), r: REACT.rupture.r });
    }
  }

  /** Shatter: a heavy blow on a frozen enemy ends the freeze and chills everything near. Returns how much harder the blow hits. */
  private shatter(e: Enemy): number {
    if (this.time >= e.st.frozenUntil) return 1;
    e.st.frozenUntil = 0;
    if (e.state === "stun") e.until = Math.min(e.until, this.time + 0.2);
    for (const o of this.nearest(e.x, e.y, REACT.shatter.r, 12, (x) => x === e)) this.chill(o);
    this.events.push({ k: "react", n: "shatter", x: round2(e.x), y: round2(e.y), r: REACT.shatter.r });
    return REACT.shatter.mult;
  }

  /** One more stack of chill. The fifth freezes (a boss is only staggered, after ten). */
  private chill(e: Enemy) {
    const st = e.st;
    if (this.time < st.freezeImmune) return;
    if (this.time > st.chillUntil) st.chill = 0;
    // A bleeding enemy chills twice as fast (SYNERGY).
    st.chill += this.time < st.bleedUntil ? SYNERGY.bleedChill : 1; st.chillUntil = this.time + ICICLE.chill;
    if (st.chill < (e.boss ? ICICLE.bossStacks : ICICLE.stacks)) return;
    const secs = e.boss ? ICICLE.bossStagger : ICICLE.freeze;
    st.shattered = false;
    st.chill = 0; st.frozenUntil = this.time + secs; st.freezeImmune = this.time + secs + ICICLE.immune;
    // A Wizard who has hit it (or, failing that, any Wizard close by) has their next hit made stronger.
    const wizards = [...this.players.values()].filter((p) => p.cls === "wizard" && p.state === "alive");
    const mine = wizards.filter((p) => e.hitBy.has(p.id));
    for (const p of mine.length ? mine : wizards.filter((p) => Math.hypot(p.x - e.x, p.y - e.y) <= 14)) this.giveKnack(p);
    this.cancelTelegraphs(e);
    e.state = "stun"; e.until = Math.max(e.until, this.time + secs);
  }

  private burn(e: Enemy, by: Player) {
    const one = (CLASSES[by.cls].power * FLAME.burn * this.A(by)) / FLAME.burnTime;
    // Kindling: each new burn on a burning enemy adds a stack, up to three.
    e.st.burnStacks = by.powers.has("burnStack") ? Math.min(POWER.burnStack, (this.time > e.st.burnUntil ? 0 : e.st.burnStacks ?? 1) + 1) : 1;
    const dps = one * e.st.burnStacks;
    if (this.time > e.st.burnUntil || dps >= e.st.burnDps) e.st.burnDps = dps;
    e.st.burnUntil = this.time + FLAME.burnTime * this.D(by); e.st.by = by.id;
  }

  private bleed(e: Enemy, dps: number, by: Player) {
    if (this.time > e.st.bleedUntil || dps >= e.st.bleedDps) e.st.bleedDps = dps;
    e.st.bleedUntil = this.time + BLEED.time; e.st.by = by.id;
  }

  private cancelTelegraphs(e: Enemy) {
    for (const t of [...this.telegraphs]) {
      if (t.src !== e.id || t.shape === "portal") continue;
      this.telegraphs.splice(this.telegraphs.indexOf(t), 1);
      this.events.push({ k: "tgx", id: t.id });
    }
  }

  /** Damage an enemy. `tint` picks the colour of the number; damage over time does not crit. */
  private hitEnemy(e: Enemy, base: number, by: Player, tint: Tint = 0, dot = false, basic = false, heavy = false) {
    if (!this.enemies.includes(e)) return;
    if (e.rival) {
      // A Test of Skill: the blow lands on the player this stands for. Nobody hits themselves.
      const foe = this.players.get(e.rival);
      if (foe && by && by.id !== e.rival && !by.taskOut && this.task?.state === 1) this.hurt(foe, base * TASK.pvp, by.x, by.y, null);
      return;
    }
    if (this.isProp(e)) return void this.popBarrel(e, by);
    if (e.boss && this.time < e.boss.roarUntil) return;
    if (e.haunt) e.stir = this.time;
    if (e.elite?.includes("shielded")) base *= ELITE.shielded;
    const crit = !dot && this.rng() < CRIT.chance;
    let power = (by.powers.has("highHp") && by.hp >= by.maxHp * 0.9 ? 1.2 : 1) * (by.powers.has("opener") && e.hp >= e.maxHp ? 2 : 1);
    // A Wizard's knack: the first hit after a freeze, not a burn or a poison ticking.
    if (!dot && this.knack(by, "wizard")) { power *= KNACK.wizard.mult; by.knackUntil = 0; }
    if (by.powers.has("hoard")) power *= 1 + Math.min(POWER.hoard.cap, Math.floor(by.gold / POWER.hoard.per)) / 100;
    if (by.powers.has("still") && this.time - by.movedAt >= POWER.still.secs) power *= POWER.still.mult;
    if (by.powers.has("cursedBlade")) power *= POWER.cursedBlade.mult;
    if (by.powers.has("momentum")) power *= 1 + (POWER.momentum.per * by.momentum) / 100;
    if (by.powers.has("harmony")) {
      // Frost, fire and lightning, each remembered for a few seconds.
      const which = tint === 5 ? 0 : tint === 4 ? 1 : tint === 6 ? 2 : -1;
      const seen = (e.st.elem ??= [-99, -99, -99]);
      if (which >= 0) seen[which] = this.time;
      if (seen.every((at) => this.time - at <= POWER.harmony.secs)) power *= POWER.harmony.mult;
    }
    if (this.time < by.avengeUntil) power *= POWER.avenge.mult;
    // Gear that raises one kind of damage: plain hits are physical, the coloured ones are bleed, poison, fire, cold and lightning.
    const kind = ([["phys"], [], ["poison"], ["bleed"], ["fire"], ["cold"], ["shock"], ["blade"]] as StatId[][])[tint][0];
    if (kind) power *= 1 + by.st[kind] / 100;
    if (!dot && by.rollBuff) {
      // The first attack after a roll: everything it hits in the same instant gets the bonus.
      if (by.rollBuff === 1) { by.rollBuff = 2; by.rollBuffAt = this.time; }
      if (by.rollBuffAt === this.time) power *= POWER.rollHit; else by.rollBuff = 0;
    }
    if (!dot && by.powers.has("shatter") && this.time < e.st.frozenUntil && !e.st.shattered) { power *= POWER.shatter; e.st.shattered = true; }
    if (heavy) power *= this.shatter(e);
    // Short-Circuit: cold or bleed on a shocked enemy. The shock is still counted for this hit, then it is gone.
    const snap = (tint === 5 || tint === 3) && this.time < e.st.shockUntil;
    // Synergies (SYNERGY): poison softens an enemy for blows, cold carries lightning, fire quickens poison.
    // Loaded Dice: anything from half to nearly three times.
    if (!dot && by.powers.has("dice")) power *= POWER.dice[0] + this.rng() * (POWER.dice[1] - POWER.dice[0]);
    if ((tint === 0 || tint === 7) && !dot && e.st.poison.some((q) => q.until > this.time)) power *= SYNERGY.poisonPhys;
    if (tint === 6 && (this.time < e.st.frozenUntil || (e.st.chill > 0 && this.time < e.st.chillUntil))) power *= SYNERGY.coldShock;
    if (tint === 2 && this.time < e.st.burnUntil) power *= SYNERGY.burnPoison;
    const dmg = Math.max(1, Math.round(base * power * (this.solo ? SOLO.dmg : 1) * (crit ? CRIT.mult : 1) * (this.time < e.st.shockUntil ? ZAP.shock : 1) * (this.time < (e.exposedUntil ?? 0) ? FORK.bolt.taken : 1)));
    e.hp -= dmg;
    e.hitBy.set(by.id, this.time);
    by.stats.dmg += dmg;
    // `w`: what struck, for the sound of it (not for burns, poisons and bleeds ticking): the class, or its weapon style.
    this.events.push({ k: "dmg", e: e.id, n: dmg, c: crit ? 1 : tint, x: round2(e.x), y: round2(e.y), w: dot ? undefined : CLASS_IDS.indexOf(by.cls), big: heavy ? 1 : undefined });
    if (basic && by.powers.has("knock")) this.push(e, by.x, by.y, POWER.knock);
    if (basic && by.powers.has("singularity") && this.time >= (by.voidAt ?? 0)) this.singularity(by, e.x, e.y);
    if (snap) {
      e.st.shockUntil = 0;
      const near = this.nearest(e.x, e.y, REACT.snap.r, REACT.snap.most, (x) => x === e || this.isProp(x));
      this.events.push({ k: "react", n: "snap", x: round2(e.x), y: round2(e.y), r: REACT.snap.r, pts: [[round2(e.x), round2(e.y)], ...near.map((o) => [round2(o.x), round2(o.y)])] });
      for (const o of near) { o.st.shockUntil = Math.max(o.st.shockUntil, this.time + REACT.snap.shock); this.hitEnemy(o, base * REACT.snap.dmg, by, 6, true); }
    }
    if (!dot) {
      if (this.time < (e.markUntil ?? 0)) this.trickle(by, (by.maxHp * POWER.smiteMark.heal) / 100);
      if (basic && by.powers.has("chi") && ++by.chiHits % POWER.chi.hits === 0) by.chi = Math.min(POWER.chi.most, by.chi + 1);
      if (by.powers.has("leech")) this.trickle(by, (dmg * POWER.leech) / 100);
      if (by.powers.has("explode")) for (const o of this.nearest(e.x, e.y, POWER.explode.r, 8, (x) => x === e)) this.hitEnemy(o, base * POWER.explode.dmg, by, 4, true);
      if (by.powers.has("lightning5") && ++by.hitCount % POWER.lightning5.every === 0) {
        const struck = this.nearest(e.x, e.y, POWER.lightning5.reach, POWER.lightning5.targets, (x) => x === e);
        if (struck.length) this.events.push({ k: "arc", pts: [[round2(e.x), round2(e.y)], ...struck.map((o) => [round2(o.x), round2(o.y)])] });
        for (const o of struck) this.hitEnemy(o, base * POWER.lightning5.dmg, by, 6, true);
      }
    }
    if (e.hp <= 0) this.killEnemy(e, by);
  }

  private killEnemy(e: Enemy, by: Player | null) {
    const i = this.enemies.indexOf(e);
    if (i < 0) return;
    this.cancelTelegraphs(e);
    this.enemies.splice(i, 1);
    if (by) by.stats.kills++;
    // On an open floor, a pack's leader leaves a chest where it falls.
    if (e.mark !== undefined) this.goalKill(e);
    if (e.sorc) {
      // The Mad Sorcerer falls: a Spell Charm for every player.
      for (const o of this.players.values()) if (o.state !== "ghost") o.charm = true;
      this.events.push({ k: "hap", t: "sorcDead" });
      this.dirty = true;
    }
    if (e.napper) {
      // The Voidnapper falls: whoever it held is free, and it leaves a void weapon for every player.
      const held = this.players.get(e.napper.target);
      if (e.napper.held && held) this.events.push({ k: "hap", t: "freed", id: held.id });
      for (const o of this.players.values()) {
        if (o.state === "ghost") continue;
        const cards: Card[] = [{ kind: "gear", item: voidWeapon(this.rng, o.cls, this.tier) }];
        this.announce(o, cards);
        o.pending.push({ id: this.nextId++, what: "gear", cards, gold: 0, chest: -5, title: "From the Void" });
      }
      this.events.push({ k: "hap", t: "napperDead" });
      this.dirty = true;
    }
    if (e.warden || e.haunt) {
      // A guardian leaves a rich chest; the Haunt, a chest with a Legendary in it for each player.
      const chest = { id: this.nextId++, room: 0, x: e.x, y: e.y, kind: "gear" as RewardKind, opened: [] as string[], best: (e.haunt ? 3 : 2) as Rarity, rich: !!e.warden };
      this.chests.push(chest);
      this.events.push({ k: "chest", id: chest.id, x: round2(chest.x), y: round2(chest.y), kd: chest.kind });
      this.events.push({ k: "hap", t: e.haunt ? "hauntDead" : "wardenDead" });
      if (e.haunt) this.hap.hauntAt = Infinity; else this.hap.wardenGone = true;
      this.dirty = true;
    }
    if (ENEMIES[e.type].burst) for (let i = 0; i < 4; i++) this.launchBolt(null, e.x, e.y, (i * Math.PI) / 2, "shard", this.scaleDmg(ENEMIES[e.type].dmg));
    if (e.ev) this.eventKill(e);
    // On an open floor a pack wiped out counts as a fight won, for enchantments that last a number of fights.
    if (this.open && e.pack !== undefined && !this.enemies.some((o) => o !== e && o.pack === e.pack)) {
      this.wearBlessings();
      // The one you are escorting catches their breath.
      if (this.escort) this.escort.hp = Math.min(this.escort.maxHp, this.escort.hp + QUEST.escort.mend);
    }
    if (e.champion && e.pack !== undefined && this.packs[e.pack]?.vault) { this.vaultDone = true; this.dirty = true; this.events.push({ k: "vault" }); }
    if (e.loot) { const chest = { id: this.nextId++, room: e.room, x: e.x, y: e.y, kind: e.loot, opened: [] as string[], best: (e.pack !== undefined && this.packs[e.pack]?.jackpot ? 3 : undefined) as Rarity | undefined }; this.chests.push(chest); this.events.push({ k: "chest", id: chest.id, x: round2(chest.x), y: round2(chest.y), kd: e.loot }); }
    // The hunter's tusks come from elites and champions.
    if (by && (e.elite || e.champion) && this.run.hunter === 1 && this.run.tusks < QUEST.hunter.tusks) { this.run.tusks++; this.events.push({ k: "tusk", n: this.run.tusks, need: QUEST.hunter.tusks }); this.events.push(this.questEvent()); }
    this.events.push({ k: "die", e: e.id, x: round2(e.x), y: round2(e.y), ty: ENEMY_TYPES.indexOf(e.type) });
    // Everyone still in the run gets their own gold for it.
    const share = 1 / COUNT_BY_PLAYERS[this.partySize - 1];
    for (const p of this.players.values()) {
      if (p.state === "ghost") continue;
      const bonus = (e.elite ? ELITE.gold : 1) * (this.mods[e.room] === "frenzy" ? MODS.frenzyGold : 1);
      const thin = this.open ? OPEN_GOLD.kill : 1;
      const gold = e.boss ? GOLD.boss : e.poor || (this.open && (e.ev || e.mob || (e.mark !== undefined && !e.champion))) ? 0 : Math.floor(ENEMIES[e.type].cost * bonus * (GOLD.perCost[0] + this.rng() * (GOLD.perCost[1] - GOLD.perCost[0])) * share * thin + this.rng());
      const got = Math.round(gold * (1 + p.st.fortune / 100));
      if (got > 0) p.gold += got;
      if (got > 0 && p.powers.has("goldHeal")) this.trickle(p, got * POWER.goldHeal);
      if (e.boss) this.tell(p.id, { k: "loot", text: `${got} gold from the boss's purse` });
    }
    if (by) {
      if (by.powers.has("frostShatter") && this.time < e.st.frozenUntil) {
        for (const o of this.nearest(e.x, e.y, POWER.frostShatter, 12, (x) => x === e)) { this.chill(o); this.chill(o); }
        this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: POWER.frostShatter, c: 5 });
      }
      if (by.powers.has("plague") && e.st.poison.length) for (const o of this.nearest(e.x, e.y, POWER.plague.reach, POWER.plague.n, (x) => x === e)) { o.st.poison.push(...e.st.poison.map((s) => ({ ...s, until: this.time + VENOM.time }))); o.st.by = by.id; }
      if (by.powers.has("wildfire") && this.time < e.st.burnUntil) for (const o of this.nearest(e.x, e.y, POWER.wildfire, 12, (x) => x === e)) this.burn(o, by);
      if (by.powers.has("deathbloom")) { const at = { x: e.x, y: e.y }; this.timers.push({ at: this.time + 0.12, run: () => this.blast(by, at.x, at.y, POWER.deathbloom.r, CLASSES[by.cls].power * POWER.deathbloom.dmg * this.A(by), 2) }); }
      if (by.powers.has("orbit")) { by.orbitUntil = this.time + POWER.orbit.secs; this.events.push({ k: "orbit", id: by.id, secs: POWER.orbit.secs }); }
      if (by.powers.has("manaKill") && this.rng() < POWER.manaKill.chance) by.mana = Math.min(this.manaOf(by), by.mana + POWER.manaKill.mana);
      if (by.powers.has("cursedBlade") && by.state === "alive") by.hp = Math.min(by.maxHp, by.hp + (by.maxHp * POWER.cursedBlade.heal) / 100);
      if (by.powers.has("eliteReset") && e.elite && this.time >= by.resetAt) { by.resetAt = this.time + POWER.eliteReset; this.resetCooldowns(by); }
      if (by.powers.has("avatarPlus") && this.time < by.avatarUntil && by.avatarBonus < POWER.avatarPlus.cap) {
        by.avatarBonus += POWER.avatarPlus.perKill; by.avatarUntil += POWER.avatarPlus.perKill;
      }
    }
    // Crown of Momentum on the open floors, where there are no rooms to clear: a step for every eight kills by anyone.
    if (this.open && !this.isProp(e) && !e.rival) for (const q of this.players.values()) if (q.powers.has("momentum") && q.state === "alive") { q.momKills = (q.momKills ?? 0) + 1; if (q.momKills >= MOMENTUM_KILLS) { q.momKills = 0; q.momentum = Math.min(POWER.momentum.most, q.momentum + 1); } }
    if (e.boss?.herald) this.heralds++;
    if (e.boss) this.gainXp(e.boss.herald ? HERALD.xp : XP.boss); else if (e.xp) this.gainXp(e.xp);
    if (e.runner && by) {
      if (e.runner.kind === "bounty") {
        for (const p of this.players.values()) {
          if (p.state === "ghost") continue;
          const n = Math.round((BOUNTY.gold + BOUNTY.perFloor * this.tier) * (1 + p.st.fortune / 100));
          p.gold += n;
          this.tell(p.id, { k: "loot", text: `${n} gold for the bounty` });
        }
      } else {
        // The thief drops what it was carrying.
        const chest = { id: this.nextId++, room: e.room, x: e.x, y: e.y, kind: "mystery" as RewardKind, opened: [] as string[] };
        this.chests.push(chest);
        this.events.push({ k: "chest", id: chest.id, x: round2(chest.x), y: round2(chest.y), kd: chest.kind });
      }
    }
    if (!e.boss && (this.locked.has(e.room) || this.open)) {
      // What some enemies leave behind: a molten elite's blast, a splitting elite's brood, a volatile room's burst.
      if (e.elite?.includes("molten")) this.telegraphs.push(this.newTelegraph({ shape: "circle", x: e.x, y: e.y, r: ELITE.molten.r, dur: ELITE.molten.warn, dmg: this.scaleDmg(ELITE.molten.dmg), room: e.room }));
      else if (this.mods[e.room] === "volatile" || (e.pack !== undefined && this.packs[e.pack]?.kind === "volatile")) this.telegraphs.push(this.newTelegraph({ shape: "circle", x: e.x, y: e.y, r: MODS.volatile.r, dur: MODS.volatile.warn, dmg: this.scaleDmg(MODS.volatile.dmg), room: e.room }));
      if (e.elite?.includes("splitting")) for (let i = 0; i < ELITE.split; i++) { const brood = this.spawnEnemy(this.foes.small, e.x + (i ? 0.4 : -0.4), e.y, e.room); brood.xp = 0; }
    }
    if (by?.powers.has("boom") && !e.boss && !this.booming) {
      // Powderkeg Plate. One blast never sets off another.
      this.booming = true;
      for (const o of [...this.enemies]) if (Math.hypot(o.x - e.x, o.y - e.y) <= 2.5 + ENEMIES[o.type].r) this.hitEnemy(o, e.maxHp * 0.2, by, 4, true);
      this.booming = false;
      this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: 2.5, c: 4 });
    }
    if (e.type === "giant") this.giantFell(e);

    if (e.boss) {
      // The boss's helpers fall with it.
      for (const o of [...this.enemies]) if (o.room === e.room) this.killEnemy(o, null);
      for (const t of [...this.telegraphs]) if (t.room === e.room) { this.telegraphs.splice(this.telegraphs.indexOf(t), 1); this.events.push({ k: "tgx", id: t.id }); }
      const w = this.waves.get(e.room);
      if (w) w.pending = 0;
      this.zones = this.zones.filter((z) => z.kind !== "pool");
      this.events.push({ k: "bossdead" });
    }
  }

  // ---------------------------------------------------------------- damage to players

  /** An enemy's hit lands on a player. Returns true if it did damage. */
  private hurt(p: Player, base: number, fromX: number, fromY: number, src: Enemy | null = null): boolean {
    if (!this.inPlay(p)) return false;
    if (src?.hard) base *= src.hard;
    if (this.time < p.rollUntil) {
      // Rebound: a dodge gives Swift Dash back.
      if (p.powers.has("rebound")) { p.ready.backflip = 0; if (p.charges.backflip) p.charges.backflip.n = this.maxCharges(p, "backflip"); }
      this.events.push({ k: "dodge", id: p.id });
      if (p.cls === "ranger") this.giveKnack(p);
      return false;
    }
    // Arrow Dance: nothing lands while the bow is drawn.
    if (p.charm && p.charmPick === "dance" && this.time < (p.drawUntil ?? 0)) { this.events.push({ k: "dodge", id: p.id }); return false; }
    // A Haste Tonic: some hits simply miss.
    if (this.time < p.tonicUntil && this.rng() < AID.tonic.evade) { this.events.push({ k: "dodge", id: p.id }); return false; }
    if (this.time < p.avatarUntil && p.powers.has("storedWrath")) p.wrath += base;
    if (this.time < p.invulnUntil || this.zones.some((z) => z.kind === "aegis" && Math.hypot(p.x - z.x, p.y - z.y) <= z.r)) {
      // Mirror Dome: what lands on the dome goes back to whoever sent it.
      const dome = this.zones.find((z) => z.kind === "aegis" && Math.hypot(p.x - z.x, p.y - z.y) <= z.r);
      const keeper = dome ? this.players.get(dome.owner) : undefined;
      if (src && keeper?.powers.has("aegisReflect")) this.timers.push({ at: this.time, run: () => this.hitEnemy(src, base, keeper, 1, true) });
      this.events.push({ k: "safe", id: p.id });
      return false;
    }
    const c = CLASSES[p.cls];
    const armour = this.armourOf(p);
    let dmg = base * (this.time < p.avatarUntil ? AVATAR.taken : 1) * (1 - armour / (armour + 100 + 15 * this.tier)) * (this.time < p.takenUntil ? p.taken : 1) * (p.cursed ? CURSE : 1) * p.bless.reduce((m, b) => m * (BLESSINGS[b.id].taken ?? 1), 1) * (p.powers.has("bulwark") ? POWER.bulwark : 1);
    if (src && this.time < src.tauntUntil && src.taunt && this.players.get(src.taunt)?.powers.has("tauntingOath")) dmg *= POWER.tauntingOath;
    if (p.powers.has("band")) dmg *= 1 - (POWER.band.per / 100) * Math.min(POWER.band.most, [...this.players.values()].filter((o) => o !== p && o.state === "alive" && Math.hypot(o.x - p.x, o.y - p.y) <= POWER.band.reach).length);
    if (p.powers.has("aegisGuard") && this.time < p.aegisUntil) dmg *= POWER.aegisGuard.taken;
    for (const o of this.players.values()) if (o !== p && o.powers.has("sharedGlory") && this.time < o.avatarUntil && Math.hypot(o.x - p.x, o.y - p.y) <= POWER.sharedGlory.reach) { dmg *= POWER.sharedGlory.taken; break; }
    // The Crusader blocks a quarter of hits from the front, taking a quarter of the damage.
    const front = angDiff(Math.atan2(fromY - p.y, fromX - p.x), p.aim) < Math.PI / 2;
    // A Bulwark held up stops everything from the front.
    if (p.chan?.k === "bash" && front) { this.events.push({ k: "hurt", id: p.id, n: 0, b: 1 }); this.giveKnack(p); return false; }
    const blockedHit = c.block > 0 && front && this.rng() < c.block;
    if (src?.haunt) src.stir = this.time;
    if (this.knack(p, "crusader")) dmg *= KNACK.crusader.taken;
    if (this.time < p.guardUntil) dmg *= AID.guard.taken;
    if (blockedHit) { dmg *= 0.25; this.giveKnack(p); }
    if (blockedHit && p.powers.has("reprisal")) { p.ready.bash = 0; if (p.charges.bash) p.charges.bash.n = this.maxCharges(p, "bash"); }
    p.hitInRoom = true; p.momentum = 0; p.momKills = 0;
    // Mind over Matter: half of it comes out of mana, while there is any.
    if (p.powers.has("mindOverMatter") && p.mana > 0) { const paid = Math.min(p.mana, dmg * POWER.mindOverMatter); p.mana -= paid; dmg -= paid; }
    // Spitecoat: whoever struck is struck back.
    if (src && p.powers.has("spite")) { const foe = src; this.timers.push({ at: this.time, run: () => this.hitEnemy(foe, CLASSES[p.cls].power * POWER.spite * this.B(p), p, 1, true) }); }
    dmg = Math.max(1, Math.round(dmg));
    if (p.shield > 0) {
      // A shield takes the blow first.
      const soaked = Math.min(p.shield, dmg);
      p.shield -= soaked; dmg -= soaked;
      if (dmg <= 0) { this.events.push({ k: "safe", id: p.id }); return true; }
    }
    p.hp -= dmg;
    p.stats.taken += dmg;
    this.events.push({ k: "hurt", id: p.id, n: dmg, b: blockedHit ? 1 : 0 });
    if (p.hp > 0) return true;
    // In the Task Master's tests nobody dies: whoever falls is out of it.
    if (this.task && inArena(p.x)) { this.taskFall(p); return true; }
    if (p.powers.has("lastStand") && !p.standUsed) {
      p.standUsed = true; p.hp = 1; p.invulnUntil = this.time + 2;
      this.events.push({ k: "up", id: p.id, why: "stand" });
      return true;
    }
    p.hp = 0;
    this.stopChannel(p);
    p.stats.downs++;
    if (this.run.trial?.kind === "oath" && !this.run.trial.broken) { this.run.trial.broken = true; this.events.push({ k: "trial", t: "oath", lost: 1, by: p.name }); this.events.push(this.questEvent()); }
    for (const o of this.players.values()) if (o !== p && o.state === "alive" && o.powers.has("avenge")) { o.avengeUntil = this.time + POWER.avenge.secs; this.events.push({ k: "rage", id: o.id }); }
    // Second chances, in order: a Phoenix Feather, the Monk's own revive, the free revive for playing alone.
    const getUp = (share: number, why: string) => { p.hp = Math.round(p.maxHp * share); p.invulnUntil = this.time + 2; p.poisonUntil = 0; p.bleedUntil = 0; p.stunUntil = 0; p.rootUntil = 0; p.silenceUntil = 0; this.events.push({ k: "up", id: p.id, why }); };
    if (p.feather) { p.feather = false; getUp(FEATHER_HP, "feather"); return true; }
    if (p.selfRevive) {
      p.selfRevive = false; getUp(RESURRECT.selfHp, "monk");
      if (p.powers.has("phoenixRite")) {
        this.blast(p, p.x, p.y, POWER.phoenixRite.r, c.power * POWER.phoenixRite.dmg * this.A(p), 4);
        for (const o of this.players.values()) if (o !== p) this.heal(o, o.maxHp * POWER.phoenixRite.heal, p);
      }
      return true;
    }
    if (this.solo) {
      if (p.soloRevive) { p.soloRevive = false; getUp(SOLO.reviveHp, "solo"); }
      else p.state = "ghost";
      return true;
    }
    p.state = "downed";
    p.bleedLeft = Math.max(DOWN.min, DOWN.bleed - DOWN.less * p.downs);
    p.downs++;
    p.revive = 0;
    this.events.push({ k: "down", id: p.id });
    return true;
  }

  // ---------------------------------------------------------------- the step

  step(nowMs: number) {
    if (this.over) return;
    this.nowMs = nowMs;
    if (!this.floorMs0) { this.floorMs0 = nowMs; this.events.push({ k: "fl0", ms: nowMs }); }
    this.chooseQuest();
    this.stepEscort();
    this.stepFetch();
    this.time += TICK;
    if (Math.round(this.time / TICK) % 5 === 0) this.fields.clear();
    for (const t of [...this.timers]) if (this.time >= t.at) { this.timers.splice(this.timers.indexOf(t), 1); t.run(); }
    if (this.open && Math.round(this.time / TICK) % 5 === 0) { this.meetPacks(); this.findLift(); }
    if (this.event?.state === 1) this.stepEvent();
    if (this.open) this.stepHappenings();
    this.stepPlayers();
    this.stepRooms();
    this.stepEnemies();
    this.stepTelegraphs();
    this.stepBolts();
    this.stepZones();
    for (const s of [...this.shots]) this.flyShot(s, TICK);
    this.history.push({ ms: nowMs, pos: new Map(this.enemies.filter((e) => !e.asleep).map((e) => [e.id, [e.x, e.y]])) });
    if (this.history.length > 10) this.history.shift();
    const all = [...this.players.values()];
    // Someone in the void is not lost: the run goes on while they look for the door.
    if (all.length && all.every((p) => p.state !== "alive" && p.state !== "void")) this.over = "dead";
  }

  private stepPlayers() {
    const all = [...this.players.values()];
    for (const p of all) {
      if (!p.conn) {
        // A dropped player stands frozen and untouchable until their place runs out.
        if (p.state !== "ghost" && this.time - p.goneAt > HOLD) p.state = "ghost";
        continue;
      }
      if (p.state === "alive") {
        p.mana = Math.min(this.manaOf(p), p.mana + (MANA_REGEN * (1 + p.st.flow / 100) + (this.time < p.attuneUntil ? AID.attune.regen : 0) + (this.time < p.blinkRegenUntil ? BLINK_BOON.regen : 0)) * TICK);
        if (p.st.regen > 0) this.trickle(p, ((p.maxHp * p.st.regen) / 100) * TICK);
        this.stepCharges(p);
        if (p.powers.has("charge:roll") && p.rollCharge.n < 2 && this.time >= p.rollCharge.at) { p.rollCharge.n++; p.rollCharge.at = this.time + ROLL.cd; }
        // A Pilgrim's Path and a Fire Spirit leave ground behind them as they walk.
        if (this.time >= (p.trailNext ?? 0) && this.time - p.movedAt < 0.2) {
          if (this.time < (p.pilgrimUntil ?? 0)) { p.trailNext = this.time + CHARM.pilgrim.every; this.addZone("balm", p.x, p.y, CHARM.pilgrim.r, CHARM.pilgrim.lasts, p); }
          else if (this.time < (p.spiritUntil ?? 0)) { p.trailNext = this.time + CHARM.spirit.every; this.addZone("lava", p.x, p.y, CHARM.spirit.r, CHARM.spirit.lasts, p).dmg = (CLASSES[p.cls].power * CHARM.spirit.trail * this.A(p)) / 2; }
        }
        // Arrow Dance: while the Focus Shot is drawn, arrows fly out all round.
        if (p.charm && p.charmPick === "dance" && this.time < (p.drawUntil ?? 0) && this.time >= (p.danceNext ?? 0)) {
          p.danceNext = this.time + CHARM.dance.every; p.danceA = (p.danceA ?? 0) + CHARM.dance.turn;
          this.fire(p, "shot", p.danceA, ARROW.speed, ARROW.range, ARROW.r, CLASSES[p.cls].power * CHARM.dance.dmg * this.A(p), false, 0);
        }
        // The Orrery: three orbs, always.
        if (p.powers.has("satellites") && this.time >= (p.satNext ?? 0)) {
          p.satNext = this.time + POWER.satellites.every;
          for (const e of this.nearest(p.x, p.y, POWER.satellites.r + 0.5, 8)) this.hitEnemy(e, CLASSES[p.cls].power * POWER.satellites.dmg * this.A(p), p, 1, true);
          if (this.time >= (p.satTold ?? 0)) { p.satTold = this.time + 2; this.events.push({ k: "ring", id: p.id, key: "sat", n: 3, secs: 2.6, c: "#c9a8ff", r: POWER.satellites.r }); }
        }
        // Halo of Judgement: the hammers strike what they pass.
        if (this.time < (p.haloUntil ?? 0) && this.time >= (p.haloNext ?? 0)) {
          p.haloNext = this.time + POWER.halo.every;
          for (const e of this.nearest(p.x, p.y, POWER.halo.r + 0.6, 12)) this.hitEnemy(e, p.haloDmg ?? 0, p, 7, true);
        }
        // Frozen Orbit: the first enemy to touch the ring takes an icicle.
        if ((p.iceRing ?? 0) > 0 && this.time >= (p.iceNext ?? 0)) {
          const e = this.nearest(p.x, p.y, POWER.frozenOrbit.r + 0.4, 1)[0];
          if (e) { p.iceNext = this.time + 0.15; p.iceRing!--; this.hitEnemy(e, p.iceDmg ?? 0, p, 5, false, true); this.chill(e); this.events.push({ k: "ring", id: p.id, key: "ice", n: p.iceRing, secs: 600, c: "#a9e4ff", r: POWER.frozenOrbit.r }); }
        }
        // Stormcoat: stand still and the sky does the work.
        if (p.powers.has("stormcoat") && this.time - p.movedAt >= POWER.stormcoat.still && this.time >= (p.stormNext ?? 0)) {
          const near = this.nearest(p.x, p.y, POWER.stormcoat.reach, 12), e = near[Math.floor(this.rng() * near.length)];
          if (e) { p.stormNext = this.time + POWER.stormcoat.every; this.events.push({ k: "arc", pts: [[round2(p.x), round2(p.y)], [round2(e.x), round2(e.y)]] }); this.hitEnemy(e, CLASSES[p.cls].power * POWER.stormcoat.dmg * this.A(p), p, 6, true); }
        }
        if (this.time < p.orbitUntil && this.time >= p.orbitNext) {
          p.orbitNext = this.time + 0.5;
          for (const e of this.nearest(p.x, p.y, POWER.orbit.r + 0.5, 8)) this.hitEnemy(e, CLASSES[p.cls].power * POWER.orbit.dmg, p, 1, true);
        }
        // Challenger's Helm: now and then, everything near comes for you.
        if (p.powers.has("tauntPulse") && this.time >= p.tauntAt) {
          p.tauntAt = this.time + POWER.tauntPulse.every;
          for (const e of this.enemies) if (Math.hypot(e.x - p.x, e.y - p.y) <= POWER.tauntPulse.reach) { e.taunt = p.id; e.tauntUntil = this.time + POWER.tauntPulse.secs; }
        }
        // The Cursed Blade drinks its owner's health while a fight is on, but never the last of it.
        if (p.powers.has("cursedBlade") && this.locked.size && p.hp > 1) p.hp = Math.max(1, p.hp - ((p.maxHp * POWER.cursedBlade.drain) / 100) * TICK);
        if (this.time < p.poisonUntil && this.time >= p.poisonNext) {
          p.poisonNext = this.time + 1;
          const n = Math.floor(Math.min(SLIMED.dps, p.hp - 1));
          if (n > 0) { p.hp -= n; p.stats.taken += n; this.events.push({ k: "hurt", id: p.id, n, p: 1 }); }
        }
        if (this.time < p.bleedUntil && this.time >= p.bleedNext) {
          p.bleedNext = this.time + 1;
          const n = Math.floor(Math.min(this.scaleDmg(AIL.bleedDmg), p.hp - 1));
          if (n > 0) { p.hp -= n; p.stats.taken += n; this.events.push({ k: "hurt", id: p.id, n, p: 1 }); }
        }
        // A stun or a silence cuts a held spell short.
        if (p.chan && (this.time < p.stunUntil || this.time < p.silenceUntil)) this.stopChannel(p);
        if (p.chan) this.stepChannel(p);
      } else p.chan = null;
      if (p.state === "downed") {
        const helper = all.find((o) => o !== p && this.inPlay(o) && Math.hypot(o.x - p.x, o.y - p.y) <= DOWN.reach);
        if (helper) {
          p.revive += TICK;
          if (p.revive >= DOWN.revive) {
            p.state = "alive"; p.hp = Math.round(p.maxHp * DOWN.hp); p.invulnUntil = this.time + 1.5;
            helper.stats.revives++;
            this.events.push({ k: "up", id: p.id });
          }
        } else {
          p.bleedLeft -= TICK;
          if (p.bleedLeft <= 0) { p.state = "ghost"; p.fell = true; this.events.push({ k: "ghost", id: p.id }); }
        }
      }
    }
  }

  /** A held ability drains mana every step and applies its effect a few times a second. */
  private stepChannel(p: Player) {
    const ch = p.chan!;
    const dual = p.powers.has("dualCast") && (ch.k === "flame" || ch.k === "zap");
    if (ch.k === "bash") {
      // A Bulwark: nothing to pay while it is up. It comes down by itself after its time.
      if (this.time - ch.since >= FORK.bulwark.secs) this.bulwarkEnd(p);
      return;
    }
    p.mana -= drainOf(ch.k, p.ranks, p.forks) * TICK;
    if (dual) {
      // Twin Focus: the other held spell runs beside this one, both weaker, both draining.
      ch.twin ??= { k: ch.k === "flame" ? "zap" : "flame", since: ch.since, next: ch.next };
      p.mana -= drainOf(ch.twin.k, p.ranks, p.forks) * TICK;
    }
    if (p.mana <= 0) { p.mana = 0; return this.stopChannel(p); }
    this.channelTick(p, ch, dual ? POWER.dualCast : 1);
    if (dual && p.chan === ch) this.channelTick(p, ch.twin!, POWER.dualCast);
  }

  /** One held spell's work for this step. `strength` weakens it when two are held at once. */
  private channelTick(p: Player, ch: { k: AbilityId; since: number; next: number; to?: string }, strength: number) {
    if (ch.k === "lifeline") {
      // Heals and cleanses the one it is held on, for as long as they are alive and in reach.
      const who = this.players.get(ch.to ?? p.id);
      if (!who || who.state !== "alive" || Math.hypot(who.x - p.x, who.y - p.y) > AID.reach + 1) return this.stopChannel(p);
      if (this.time < ch.next) return;
      ch.next = this.time + AID.lifeline.every;
      const line = p.forks.lifeline, strong = this.A(p) * (1 + RANK.power * (p.ranks.lifeline ?? 0));
      this.heal(who, who.maxHp * AID.lifeline.heal * strong, p);
      if (p.powers.has("spiritLink")) for (const o of this.players.values()) if (o !== who && o !== p && o.state === "alive") this.heal(o, o.maxHp * AID.lifeline.heal * POWER.spiritLink * strong, p);
      if (line === "iron") { who.taken = FORK.ironLink; who.takenUntil = this.time + AID.lifeline.every + 0.3; }
      if (line === "shared" && who !== p) this.heal(p, p.maxHp * AID.lifeline.heal * FORK.sharedLine * strong, p);
      if (line === "pulse") for (const e of this.nearest(who.x, who.y, FORK.pulseLine.r, 99)) this.hitEnemy(e, CLASSES[p.cls].power * FORK.pulseLine.dmg * strong, p, 1, true);
      if (who.poisonUntil > this.time || Math.max(who.bleedUntil, who.stunUntil, who.rootUntil, who.slowUntil, who.silenceUntil) > this.time) {
        who.poisonUntil = 0; who.bleedUntil = 0; who.stunUntil = 0; who.rootUntil = 0; who.slowUntil = 0; who.silenceUntil = 0;
        this.events.push({ k: "cure", id: who.id });
      }
      return;
    }
    if (ch.k === "zap") {
      // The beam stops at the first wall or the first enemy.
      let len = 0;
      // Lightning Rod: every second a bolt from the sky on the first enemy in the beam.
      if (p.powers.has("lightningRod") && this.time >= (p.rodNext ?? 0)) {
        const { first } = this.firstInLine(p, p.aim, ZAP.range, 0.6, (e) => [e.x, e.y]);
        if (first) { p.rodNext = this.time + POWER.lightningRod.every; this.events.push({ k: "skybolt", x: round2(first.x), y: round2(first.y) }); this.stun(first, POWER.lightningRod.stun); this.hitEnemy(first, CLASSES[p.cls].power * POWER.lightningRod.dmg * this.A(p), p, 6); }
      }
      while (len < ZAP.range && !blocked(this.floor, this.shut, p.x + Math.cos(p.aim) * (len + 0.25), p.y + Math.sin(p.aim) * (len + 0.25))) len += 0.25;
      let first: Enemy | null = null;
      for (const e of this.enemies) {
        const dx = e.x - p.x, dy = e.y - p.y;
        const along = dx * Math.cos(p.aim) + dy * Math.sin(p.aim), across = Math.abs(-dx * Math.sin(p.aim) + dy * Math.cos(p.aim));
        const wide = p.powers.has("overcharge") && this.time - ch.since >= POWER.overcharge.secs ? POWER.overcharge.width : 1;
        if (along > 0 && along < len && across <= ZAP.width * wide + ENEMIES[e.type].r) { len = along; first = e; }
      }
      p.beam = len;
      // Galvanize: friends the beam passes through attack faster for a moment.
      if (p.powers.has("zapAllies")) for (const o of this.players.values()) {
        const dx = o.x - p.x, dy = o.y - p.y, along = dx * Math.cos(p.aim) + dy * Math.sin(p.aim);
        if (o !== p && o.state === "alive" && along > 0 && along < len && Math.abs(-dx * Math.sin(p.aim) + dy * Math.cos(p.aim)) <= 0.8) o.quickUntil = this.time + POWER.zapAllies.secs;
      }
      if (this.time < ch.next) return;
      ch.next += 1 / TICKS_PER_SEC;
      if (!first) return;
      const held = Math.min(ZAP.rampMax, this.time - ch.since);
      first.st.shockUntil = this.time + ZAP.shockTime * this.D(p);
      const zapFork = p.forks.zap;
      const zap = (ZAP.dps / TICKS_PER_SEC) * (1 + ZAP.ramp * held) * this.A(p) * (1 + RANK.power * (p.ranks.zap ?? 0)) * (zapFork === "thrifty" ? FORK.thrifty.dmg : 1) * strength;
      if (zapFork === "chain") {
        // Chain Zap: on to two more close by.
        const more = this.nearest(first.x, first.y, FORK.chain.reach, FORK.chain.n, (x) => x === first);
        if (more.length) this.events.push({ k: "arc", pts: [[round2(first.x), round2(first.y)], ...more.map((o) => [round2(o.x), round2(o.y)])] });
        for (const o of more) { o.st.shockUntil = this.time + ZAP.shockTime * this.D(p); this.hitEnemy(o, zap * FORK.chain.dmg, p, 6, true); }
      }
      if (p.powers.has("arcChain")) {
        const more = this.nearest(first.x, first.y, POWER.arcChain.reach, POWER.arcChain.n, (x) => x === first);
        if (more.length) this.events.push({ k: "arc", pts: [[round2(first.x), round2(first.y)], ...more.map((o) => [round2(o.x), round2(o.y)])] });
        for (const o of more) { o.st.shockUntil = this.time + ZAP.shockTime * this.D(p); this.hitEnemy(o, zap * POWER.arcChain.dmg, p, 6, true); }
      }
      this.hitEnemy(first, zap, p, 6, true);
    } else if (ch.k === "flame") {
      if (this.time < ch.next) return;
      ch.next += 1 / TICKS_PER_SEC;
      // The Bellows: hotter the longer it is held without a break.
      if (this.time - (p.flameTick ?? -9) > 0.3) p.flameSince = this.time;
      p.flameTick = this.time;
      const hotter = p.powers.has("bellows") ? 1 + Math.min(POWER.bellows.most, POWER.bellows.per * (this.time - (p.flameSince ?? this.time))) : 1;
      const jet = p.powers.has("dragonBreath"), wide = p.forks.flame === "wide";
      const reach = FLAME.range * this.W(p) * (jet ? POWER.dragonBreath.range : 1) * (wide ? FORK.wideFlame.range : 1), half = FLAME.half * (jet ? POWER.dragonBreath.half : 1) * (wide ? FORK.wideFlame.half : 1);
      // Warming Flame: friends in the cone are healed.
      if (p.forks.flame === "warm") for (const o of this.players.values()) if (o !== p && o.state === "alive" && Math.hypot(o.x - p.x, o.y - p.y) <= reach && angDiff(Math.atan2(o.y - p.y, o.x - p.x), p.aim) <= half + 0.1) this.heal(o, (o.maxHp * FORK.warm) / TICKS_PER_SEC, p);
      for (const e of [...this.enemies]) {
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d > reach + ENEMIES[e.type].r || (d > 0.8 && angDiff(Math.atan2(e.y - p.y, e.x - p.x), p.aim) > half + 0.1)) continue;
        if (!clearLine(this.floor, this.shut, p.x, p.y, e.x, e.y)) continue;
        this.burn(e, p);
        const frozen = this.time < e.st.frozenUntil;
        // Frostfire chills on every other lick of flame.
        if (p.powers.has("frostfire") && Math.round((this.time - ch.since) * TICKS_PER_SEC) % 2 === 0) this.chill(e);
        const heat = (FLAME.dps / TICKS_PER_SEC) * this.A(p) * (1 + RANK.power * (p.ranks.flame ?? 0)) * strength * (frozen && p.powers.has("meltdown") ? POWER.meltdown : 1) * hotter;
        this.hitEnemy(e, heat, p, 4, true);
        if (p.powers.has("emberheart")) this.trickle(p, heat * POWER.emberheart);
      }
    }
  }

  private stepRooms() {
    const f = this.floor;
    const all = [...this.players.values()];
    // Stepping well inside an untouched fight room shuts its doors and pulls the others in.
    for (const p of all) {
      if (!this.inPlay(p) || this.locked.size) continue;
      const id = roomAt(f, p.x, p.y);
      if (id < 0 || this.roomState[id] !== 0) continue;
      const room = f.rooms[id];
      if (room.kind !== "combat" && room.kind !== "boss") { this.setRoom(id, 2); continue; }
      const m = 1.5;
      if (p.x < room.x + m || p.y < room.y + m || p.x > room.x + room.w - m || p.y > room.y + room.h - m) continue;
      this.lockRoom(room, p);
    }

    this.stepMods();
    for (const [id, w] of this.waves) {
      const alive = this.enemies.filter((e) => e.room === id && !e.runner && !this.isProp(e)).length;
      const ms = this.modState.get(id);
      // While a circle is being held or a crystal guarded, the waves do not stop.
      if (ms && !ms.done && (ms.m === "hold" || (ms.m === "ward" && ms.ward! > 0)) && w.pending === 0 && w.left === 0 && alive <= REFILL_AT) { w.left = 1; w.poor = true; }
      if (w.pending === 0 && w.left > 0 && (alive <= w.size * (1 - NEXT_WAVE.dead) || this.time - w.started > NEXT_WAVE.after)) this.spawnWave(f.rooms[id], w);
      if (w.pending === 0 && w.left === 0 && alive === 0) {
        this.waves.delete(id);
        this.locked.delete(id);
        this.setRoom(id, 2);
        this.wearBlessings();
        // Barrels nobody set off are cleared away with the fight.
        for (const o of [...this.enemies]) if (o.room === id && this.isProp(o)) { this.enemies.splice(this.enemies.indexOf(o), 1); this.events.push({ k: "die", e: o.id, x: round2(o.x), y: round2(o.y), ty: ENEMY_TYPES.indexOf(o.type), prop: 1 }); }
        if (this.escort?.room === id) { this.escort.room = -1; this.escort.hp = Math.min(this.escort.maxHp, this.escort.hp + QUEST.escort.mend); }
        for (const q of this.players.values()) { if (!q.hitInRoom && q.state === "alive") q.momentum = Math.min(POWER.momentum.most, q.momentum + 1); q.hitInRoom = false; }
        // If the door promised a chest, it appears in the middle of the room. (A boss's chest is in the reward room.)
        let pay = this.rewards[id];
        let best: Rarity = 0;
        if (ms) {
          // A beaten clock or a living crystal earns a chest; a curse buys a better one.
          const won = ms.m === "rush" ? this.time <= ms.end! : ms.m === "ward" ? ms.ward! > 0 : true;
          if (ms.m === "rush" || ms.m === "ward") pay = won ? "mystery" : "";
          if (ms.m === "cursed" || ms.m === "challenge") best = 2;
          this.modState.delete(id);
          this.events.push({ k: "modx", room: id, m: ms.m, won: won ? 1 : 0 });
        }
        if (pay && pay !== "boss") {
          const room = f.rooms[id];
          const chest = { id: this.nextId++, room: id, x: room.focus.x, y: room.focus.y, kind: pay, opened: [] as string[], best, rich: ms?.m === "challenge" };
          this.chests.push(chest);
          this.events.push({ k: "chest", id: chest.id, x: chest.x, y: chest.y, kd: pay });
        }
        // A dead boss opens the reward room behind it.
        if (f.rooms[id].kind === "boss" && this.sealed >= 0) { this.setRoom(this.sealed, 0); this.sealed = -1; }
        this.refreshShut();
        this.dirty = true;
      }
    }

    // The elevator leaves when everyone still standing is on it.
    const here = all.filter((p) => p.state !== "ghost" && p.conn);
    const e = f.elevator;
    const ready = !this.locked.size && this.goalMet && (!f.open || !f.boss || this.roomState[f.boss.room] === 2) && here.length > 0 && here.every((p) => p.state === "alive" && Math.hypot(p.x - e.x, p.y - e.y) <= ELEVATOR.r);
    // On the first level's last floor, with a scroll in every hand, the lift waits while the party is asked whether to
    // transmigrate. Stepping off withdraws the question; it is asked again when they all stand on the lift once more.
    if (!ready && this.rite) { this.rite = null; this.events.push(this.riteEvent()); }
    if (ready && this.open && !this.alt && !this.riteDone && this.level === 1 && !!f.boss) { if (!this.rite) this.riteAsk(); if (this.rite) { this.elevatorHeld = 0; return; } }
    this.elevatorHeld = ready ? this.elevatorHeld + TICK : 0;
    if (this.elevatorHeld >= ELEVATOR.hold) this.nextFloor();
  }

  private refreshShut() {
    this.shut = new Set([...this.locked, ...this.forkShut]);
    if (this.hiddenShut >= 0) this.shut.add(this.hiddenShut);
    if (this.sealed >= 0) this.shut.add(this.sealed);
  }

  private modEvent(room: number, st: ModState) {
    return { k: "mod", room, m: st.m, ms0: st.ms0, secs: st.end ? Math.round(st.end - st.t0) : 0, hold: round2((st.hold ?? 0) / HOLD_ZONE.secs), ward: st.wardMax ? round2(st.ward! / st.wardMax) : 1 };
  }

  /** An objective is met: whatever is left in the room falls, and no more comes. */
  private finishObjective(id: number, st: ModState) {
    st.done = true;
    for (const t of [...this.telegraphs]) if (t.room === id && t.shape === "portal") { this.telegraphs.splice(this.telegraphs.indexOf(t), 1); this.events.push({ k: "tgx", id: t.id }); }
    for (const o of [...this.enemies]) if (o.room === id && !o.runner) this.killEnemy(o, null);
    const w = this.waves.get(id);
    if (w) { w.pending = 0; w.left = 0; }
  }

  /** The rules of rooms with a modifier that need watching every moment: the ring, the spikes, the circle, the crystal. */
  private stepMods() {
    for (const [id, st] of this.modState) {
      if (st.done) continue;
      const room = this.floor.rooms[id];
      const cx = room.focus.x, cy = room.focus.y;
      const due = this.time >= (st.tick ?? 0);
      if (st.m === "ring" && due) {
        st.tick = this.time + RING_BURN.every;
        const safe = ringRadius(room, this.time - st.t0);
        for (const p of this.players.values()) if (this.inPlay(p) && roomAt(this.floor, p.x, p.y) === id && Math.hypot(p.x - cx, p.y - cy) > safe) this.hurt(p, this.scaleDmg(RING_BURN.dmg), p.x, p.y);
      } else if (st.m === "spikes" && this.time >= st.beat!) {
        st.beat = this.time + SPIKES.beat / 2;
        st.half = st.half ? 0 : 1;
        for (const plate of spikePlates(room)) {
          if (plate.half !== st.half || blocked(this.floor, this.shut, plate.x, plate.y)) continue;
          this.telegraphs.push(this.newTelegraph({ shape: "circle", x: plate.x, y: plate.y, r: SPIKES.r, dur: SPIKES.warn, dmg: this.scaleDmg(SPIKE_DMG), room: id }));
        }
      } else if (st.m === "hold") {
        if ([...this.players.values()].some((p) => this.inPlay(p) && Math.hypot(p.x - cx, p.y - cy) <= HOLD_ZONE.r)) st.hold = st.hold! + TICK;
        if (st.hold! >= HOLD_ZONE.secs) { this.events.push({ k: "hold", room: id, p: 1 }); this.finishObjective(id, st); }
        else if (due) { st.tick = this.time + 0.5; this.events.push({ k: "hold", room: id, p: round2(st.hold! / HOLD_ZONE.secs) }); }
      } else if (st.m === "ward" && st.ward! > 0) {
        if (this.time >= st.end!) this.finishObjective(id, st);
        else if (due) { st.tick = this.time + 0.5; this.events.push({ k: "ward", room: id, p: round2(st.ward! / st.wardMax!) }); }
      }
    }
  }

  private setRoom(id: number, s: RoomState) {
    this.roomState[id] = s;
    this.events.push({ k: "room", id, s });
  }

  private lockRoom(room: Room, first: Player) {
    // Walking into one room of a fork seals the other for good.
    const fork = this.floor.fork;
    if (fork?.includes(room.id)) {
      const other = fork[0] === room.id ? fork[1] : fork[0];
      if (this.roomState[other] === 0) { this.forkShut.add(other); this.rewards[other] = ""; this.mods[other] = ""; this.setRoom(other, 3); }
    }
    this.locked.add(room.id);
    this.refreshShut();
    this.setRoom(room.id, 1);
    for (const p of this.players.values()) p.standUsed = false;
    // Everyone else arrives at the door nearest to the player who walked in.
    let at = room.doors[0];
    for (const d of room.doors) if (Math.hypot(d.x - first.x, d.y - first.y) < Math.hypot(at.x - first.x, at.y - first.y)) at = d;
    // Barrels, in most rooms: away from the players, the middle and each other.
    const br = rng32(mix(this.seed, 3131, this.floorNo, room.id));
    if (room.kind === "combat" && br() < BARREL.chance) {
      const placed: { x: number; y: number }[] = [];
      const crowd = [...this.players.values()].filter((p) => p.state !== "ghost");
      for (let left = int(br, BARREL.count[0], BARREL.count[1]), tries = 0; left > 0 && tries < 40; tries++) {
        const at = { x: room.x + 1.5 + br() * (room.w - 3), y: room.y + 1.5 + br() * (room.h - 3) };
        if (touches(this.floor, this.shut, at.x, at.y, 0.6) || Math.hypot(at.x - room.focus.x, at.y - room.focus.y) < 2.5) continue;
        if (placed.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < 2) || crowd.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 4) || room.doors.some((d) => Math.hypot(d.x - at.x, d.y - at.y) < 3)) continue;
        placed.push(at); left--;
        // Made with the barrels' own dice, so a room's fight goes the same with or without them.
        const dice = this.rng;
        this.rng = br;
        const b = this.spawnEnemy(br() < BARREL.frost ? "frostbarrel" : "barrel", at.x, at.y, room.id);
        this.rng = dice;
        b.hp = b.maxHp = 1; b.state = "stun"; b.until = 1e9;
      }
    }
    // The character you are escorting comes in with you and makes for the middle of the room.
    if (this.escort) { this.escort.room = room.id; if (roomAt(this.floor, this.escort.x, this.escort.y) !== room.id) { this.escort.x = first.x; this.escort.y = first.y; } }
    let slot = 0;
    for (const p of this.players.values()) {
      if (p === first || p.state === "ghost" || roomAt(this.floor, p.x, p.y) === room.id) continue;
      slot++;
      // Side by side across the doorway: doors in the top and bottom walls sit on a whole-number row.
      const across = slot % 2 ? 0.6 : -0.6, topOrBottom = Number.isInteger(at.y);
      this.teleport(p, at.x + (topOrBottom ? across : 0), at.y + (topOrBottom ? 0 : across));
    }
    if (room.kind === "boss") {
      // One portal, one boss.
      // On the open floors a Stalker may be the boss of any level.
      const type = pick(this.rng, this.open ? [...this.foes.bosses, "stalker" as EnemyType] : this.foes.bosses);
      this.waves.set(room.id, { left: 0, size: 1, started: this.time, pending: 1 });
      this.telegraphs.push(this.newTelegraph({ shape: "portal", x: room.focus.x, y: room.focus.y, r: 1.6, dur: PORTAL * 1.5, spawn: type, room: room.id }));
      return;
    }
    const w: { left: number; size: number; started: number; pending: number; poor?: boolean; total?: number } = { left: this.wavesFor() + (this.mods[room.id] === "third" ? 1 : 0), size: 0, started: this.time, pending: 0 };
    if (this.rewards[room.id] === "champion") w.left = 1;
    const mod = this.mods[room.id];
    if (mod === "portals") w.left = 1;
    if (mod === "challenge") w.left = CHALLENGE_WAVES;
    w.total = w.left;
    if (mod) {
      const st: ModState = { m: mod, t0: this.time, ms0: this.nowMs };
      if (mod === "rush") st.end = this.time + RUSH_PER_WAVE * w.left;
      if (mod === "ward") { st.end = this.time + WARD_SECS; st.ward = st.wardMax = Math.round(WARD.hp * HP_BY_PLAYERS[this.partySize - 1]); }
      if (mod === "hold") st.hold = 0;
      if (mod === "spikes") { st.beat = this.time + 1.5; st.half = 0; }
      if (mod === "cursed") for (const p of this.players.values()) if (p.state !== "ghost") p.cursed = true;
      this.modState.set(room.id, st);
      this.events.push(this.modEvent(room.id, st));
    }
    this.waves.set(room.id, w);
    this.spawnWave(room, w);
  }

  /** What this enemy's attacks leave on a player: its kind's own effect, or an elite's or champion's trait, which lasts longer. */
  private ailOf(e: Enemy): { ail?: Ail; ailSecs?: number } {
    const trait = e.elite?.includes("stunning") ? "stun" : e.elite?.includes("snaring") ? "root" : e.elite?.includes("hexing") ? "silence" : e.elite?.includes("rending") ? "bleed" : undefined;
    const ail = trait ?? ENEMIES[e.type].ail;
    return ail ? { ail, ailSecs: AIL[ail][trait ? 1 : 0] } : {};
  }

  /** Leave a stun, root, silence or bleed on a player. A stun cannot follow a stun for a few seconds. */
  private ail(p: Player, kind: Ail, secs: number) {
    if (p.state !== "alive") return;
    if (kind === "stun") { if (this.time < p.stunSafe) return; p.stunUntil = this.time + secs; p.stunSafe = this.time + secs + AIL.stunSafe; }
    else if (kind === "root") p.rootUntil = Math.max(p.rootUntil, this.time + secs);
    else if (kind === "silence") p.silenceUntil = Math.max(p.silenceUntil, this.time + secs);
    else { p.bleedUntil = Math.max(p.bleedUntil, this.time + secs + 0.3); if (this.time >= p.bleedNext) p.bleedNext = this.time + 1; }
    this.events.push({ k: "ail", id: p.id, a: kind, s: secs });
  }

  /** What the lift charges to bring one fallen player back from the floor the party is on. */
  get reviveCost() { return REVIVE.gold + REVIVE.goldPerFloor * this.tier; }

  /** Pay the lift's price for a fallen player: their own gold first, then the living share the rest. False if the party cannot. */
  private payRevive(p: Player): boolean {
    // The price was set on the floor below: the floor number has already moved on.
    const cost = REVIVE.gold + REVIVE.goldPerFloor * (this.tier - 1);
    const living = [...this.players.values()].filter((o) => o !== p && o.state !== "ghost");
    if (p.gold + living.reduce((n, o) => n + o.gold, 0) < cost) { this.events.push({ k: "revive", id: p.id, name: p.name, cost, ok: 0 }); return false; }
    let owed = cost - Math.min(p.gold, cost);
    p.gold -= Math.min(p.gold, cost);
    // The rest in even shares, the poorest first, so that what a short purse cannot pay passes on to the others.
    const payers = living.sort((a, b) => a.gold - b.gold);
    payers.forEach((o, i) => { const share = Math.min(o.gold, Math.ceil(owed / (payers.length - i))); o.gold -= share; owed -= share; });
    this.events.push({ k: "revive", id: p.id, name: p.name, cost, ok: 1 });
    return true;
  }

  /** Slow a player. A stronger slow replaces a weaker one; the same slow is refreshed. */
  private slow(p: Player, by: number, secs: number) {
    if (this.time < p.slowUntil && p.slowBy < by) return;
    p.slowBy = by; p.slowUntil = this.time + secs;
  }

  /**
   * A barrel goes off. A powder barrel hurts every enemy and every player in its radius; a frost barrel
   * freezes the enemies and all but freezes the players. Other barrels in reach follow a moment later.
   */
  private popBarrel(e: Enemy, by: Player | null) {
    const i = this.enemies.indexOf(e);
    if (i < 0) return;
    this.enemies.splice(i, 1);
    const frost = e.type === "frostbarrel", B = BARREL;
    const trial = this.run.trial;
    if (trial?.kind === "alchemy") { trial.n++; if (trial.n >= QUEST.alchemy.barrels) this.endTrial(true); else this.events.push(this.questEvent()); }
    this.events.push({ k: "die", e: e.id, x: round2(e.x), y: round2(e.y), ty: ENEMY_TYPES.indexOf(e.type), prop: 1 });
    this.events.push({ k: "barrel", x: round2(e.x), y: round2(e.y), r: B.r, f: frost ? 1 : 0 });
    // The blast is somebody's: whoever hit the barrel, or failing that anyone still fighting.
    const owner = by ?? [...this.players.values()].find((p) => this.inPlay(p)) ?? null;
    for (const o of [...this.enemies]) {
      if (o.room !== e.room || Math.hypot(o.x - e.x, o.y - e.y) > B.r + ENEMIES[o.type].r) continue;
      if (this.isProp(o)) { this.timers.push({ at: this.time + B.chain, run: () => this.popBarrel(o, by) }); continue; }
      if (frost) { if (!o.boss) { o.st.chill = 0; o.st.frozenUntil = this.time + B.freeze; } }
      else if (owner) this.hitEnemy(o, B.dmg * HP_PER_FLOOR ** this.depth * this.shatter(o), owner, 1, true);
    }
    for (const p of this.players.values()) {
      if (!this.inPlay(p) || Math.hypot(p.x - e.x, p.y - e.y) > B.r) continue;
      if (frost) { if (this.time >= p.rollUntil) this.slow(p, B.chill, B.chillSecs); }
      else this.hurt(p, this.scaleDmg(B.hurt), e.x, e.y, null);
    }
  }

  // ---------------------------------------------------------------- the backpack

  /** Put a piece in the backpack. False if it is full. */
  private stash(p: Player, it: Item): boolean {
    if (p.bag.length >= BAG_SLOTS) return false;
    p.bag.push(it);
    return true;
  }
  /** Wear a piece. What was worn in that slot goes to the backpack, or is scrapped for gold if the backpack is full. */
  private wear(p: Player, it: Item) {
    const old = p.gear[it.slot];
    p.gear[it.slot] = it;
    if (old && !this.stash(p, old)) p.gold += scrapGold(old);
  }
  /** Whether the player stands at a peddler's stall or beside the travelling merchant, where gear can be sold. */
  atStall(p: Player): boolean {
    const shop = this.floor.shop, trader = this.floor.open?.merchant;
    return p.state === "alive" && ((!!shop && Math.hypot(p.x - shop.x, p.y - shop.y) <= 3) || (!!trader && Math.hypot(p.x - trader.x, p.y - trader.y) <= MERCHANT.reach));
  }
  /** Something done with a piece in the backpack: wear it (swapping with what is worn), scrap it, or put it down for a friend. */
  bagAct(id: string, i: number, what: string) {
    const p = this.players.get(id), it = p?.bag[i];
    if (!p || !it || p.state !== "alive") return;
    if (what === "wear") { const old = p.gear[it.slot]; p.gear[it.slot] = it; if (old) p.bag[i] = old; else p.bag.splice(i, 1); }
    else if (what === "scrap") { p.bag.splice(i, 1); p.gold += scrapGold(it); }
    else if (what === "sell" && this.atStall(p)) { p.bag.splice(i, 1); p.gold += sellGold(it); }
    else if (what === "drop" && !this.locked.size) { p.bag.splice(i, 1); const d = { id: this.nextId++, x: p.x, y: p.y, item: it }; this.drops.push(d); this.events.push(this.dropEvent(d)); }
    else return;
    this.recalc(p);
    this.dirty = true;
  }

  // ---------------------------------------------------------------- quests

  /** What browsers are told about this floor's quest and what the party carries for quests. */
  private questEvent() { return { k: "quest", q: this.quest, run: this.run }; }

  /**
   * Choose this floor's quest, once, when the party is known. A hunter you are working for comes first,
   * then the adventurer you helped (on a higher level); otherwise a new quest that fits the party.
   */
  private chooseQuest() {
    const f = this.floor;
    if (this.questChosen || !this.players.size) return;
    this.questChosen = true;
    if (!f.quest) return;
    const r = rng32(mix(this.seed, 7474, this.floorNo));
    const perLevel = this.open ? FLOORS_PER_LEVEL : 5;
    const inLevel = ((this.floorNo - 1) % perLevel) + 1;
    let kind: QuestKind;
    if (this.run.hunter === 1) kind = "hunterBack";
    else if (this.run.adv && !this.run.advDone && this.level > Math.floor((this.run.adv - 1) / perLevel) + 1) kind = "advBack";
    else {
      const options: QuestKind[] = ["potions"];
      // An escort has to reach a lift, so not on a boss's floor.
      if (inLevel < perLevel) options.push("escort");
      if (this.level < 3 && !this.run.adv) options.push("adventurer");
      if (this.run.hunter === 0 && this.floorNo <= this.lastFloor - 2) options.push("hunter");
      if (!this.run.faith && !this.run.faithDone && this.floorNo <= this.lastFloor - QUEST.faith.floors && [...this.players.values()].some((p) => p.cls === "monk")) options.push("faith");
      // A lost strongbox needs a fight room to be lost in; the class trials need their class and one trial at a time.
      const fights = f.rooms.filter((x) => x.kind === "combat");
      if (fights.length >= 2 || this.fetchPack()) options.push("fetch");
      const has = (cls: ClassId) => [...this.players.values()].some((p) => p.cls === cls);
      const open = (k: TrialKind) => !this.run.trial && !this.run.trials.includes(k) && this.floorNo <= this.lastFloor - 2;
      if (has("crusader") && open("oath")) options.push("oath");
      if (has("ranger") && open("wager") && inLevel < perLevel - 1) options.push("wager");
      if (has("wizard") && open("alchemy")) options.push("alchemy");
      const fresh = options.filter((k) => k !== this.run.last);
      kind = pick(r, fresh.length ? fresh : options);
      this.run.last = kind;
    }
    this.quest = {
      kind, x: f.quest.x, y: f.quest.y - 1, room: f.quest.room, story: int(r, 0, 2), accepted: false, done: false, failed: false, given: 0,
      need: kind === "potions" ? QUEST.potions.base + QUEST.potions.perPlayer * this.partySize : kind === "adventurer" ? 3 : 0,
      cost: QUEST.adventurer.cost + QUEST.adventurer.costPerFloor * this.tier,
      alive: r() < QUEST.adventurer.luck,
    };
    const far = this.fetchPack();
    // On an open floor the strongbox lies with a pack far from the way in.
    if (kind === "fetch" && far) Object.assign(this.quest, { fx: far.x + 1.5, fy: far.y, fpack: far.id });
    else if (kind === "fetch") {
      // The strongbox lies in the deepest fight room.
      const deep = f.rooms.filter((x) => x.kind === "combat").sort((a, b) => b.depth - a.depth || b.id - a.id)[0];
      Object.assign(this.quest, { fx: deep.focus.x + 1.5, fy: deep.focus.y, froom: deep.id });
    }
    this.events.push(this.questEvent());
  }

  /** On an open floor: the pack the lost strongbox lies with. An ordinary pack, the farthest from the way in. */
  private fetchPack() {
    if (!this.floor.open) return null;
    const s = this.floor.spawn;
    return [...this.packs].filter((p) => p.mark === undefined && !p.vault).sort((a, b) => Math.hypot(b.x - s.x, b.y - s.y) - Math.hypot(a.x - s.x, a.y - s.y) || a.id - b.id)[0] ?? null;
  }

  /** A player does the one thing the quest giver is asking for: gives a potion, pays, accepts, or collects. */
  questAct(id: string) {
    const p = this.players.get(id), q = this.quest;
    if (!p || !q || p.state !== "alive" || this.locked.size || q.done || q.failed) return;
    if (Math.hypot(p.x - q.x, p.y - q.y) > QUEST.reach) return;
    const everyone = [...this.players.values()].filter((o) => o.state !== "ghost");
    /** One piece of gear for each player, as a reward that waits for them. */
    const gear = (least: Rarity) => { for (const o of everyone) this.grant(o, "gear", least, -7, undefined, 1); };
    if (q.kind === "potions") {
      if (p.potions < 1) return;
      p.potions--; q.given++;
      if (q.given >= q.need) { q.done = true; gear(2); }
    } else if (q.kind === "escort") {
      if (q.accepted) return;
      q.accepted = true;
      const hp = Math.round(QUEST.escort.hp * HP_BY_PLAYERS[this.partySize - 1]);
      this.escort = { x: q.x, y: q.y, hp, maxHp: hp, room: -1 };
    } else if (q.kind === "adventurer") {
      if (p.gold < q.cost) return;
      p.gold -= q.cost; q.given++;
      if (q.given >= q.need) { q.done = true; this.run.adv = this.floorNo; }
    } else if (q.kind === "advBack") {
      q.done = true; this.run.advDone = true;
      if (q.alive) gear(3);
    } else if (q.kind === "hunter") {
      if (q.accepted) return;
      q.accepted = true; this.run.hunter = 1; this.run.tusks = 0;
    } else if (q.kind === "hunterBack") {
      if (this.run.tusks < QUEST.hunter.tusks) return;
      q.done = true; this.run.hunter = 2;
      // A Ranger is paid in a Legendary bow; everyone else in gold.
      for (const o of everyone) {
        if (o.cls === "ranger") { const bow = makeItem(this.rng, "ranger", "weapon", 3, this.tier, true); this.announce(o, [{ kind: "gear", item: bow }]); o.pending.push({ id: this.nextId++, what: "gear", cards: [{ kind: "gear", item: bow }], gold: 0, chest: -7, all: true }); this.tell(o.id, { k: "pending", list: o.pending, fresh: 1 }); }
        else o.gold += QUEST.hunter.gold + QUEST.hunter.goldPerFloor * this.tier;
      }
    } else if (q.kind === "fetch") {
      if (!q.accepted) q.accepted = true;
      else if (q.given) { q.done = true; for (const o of everyone) o.gold += QUEST.fetch.gold + QUEST.fetch.goldPerFloor * this.tier; gear(2); }
      else return;
    } else if (q.kind === "oath" || q.kind === "wager" || q.kind === "alchemy") {
      const cls = ({ oath: "crusader", wager: "ranger", alchemy: "wizard" } as const)[q.kind];
      if (this.run.trial || this.run.trials.includes(q.kind) || !everyone.some((o) => o.cls === cls)) return;
      q.accepted = true;
      this.run.trial = { kind: q.kind, until: this.floorNo + 2, broken: false, n: 0 };
    } else if (q.kind === "faith") {
      if (this.run.faith || this.run.faithDone || !everyone.some((o) => o.cls === "monk")) return;
      q.accepted = true;
      this.run.faith = { until: this.floorNo + QUEST.faith.floors, broken: false };
    }
    this.events.push(this.questEvent());
    this.dirty = true;
  }

  /** A class trial ends: won, its class gains a stat for the rest of the run and everyone else gold; lost, nothing. */
  private endTrial(won: boolean) {
    const trial = this.run.trial;
    if (!trial) return;
    this.run.trial = null; this.run.trials.push(trial.kind);
    const [cls, boons, gold] = ({
      oath: ["crusader", [["armour", QUEST.oath.armour]], QUEST.oath.gold],
      wager: ["ranger", [["phys", QUEST.wager.phys]], QUEST.wager.gold],
      alchemy: ["wizard", [["cold", QUEST.alchemy.bonus], ["fire", QUEST.alchemy.bonus], ["shock", QUEST.alchemy.bonus]], QUEST.alchemy.gold],
    } as Record<TrialKind, [ClassId, [StatId, number][], number]>)[trial.kind];
    if (won) for (const p of this.players.values()) { if (p.cls === cls) { p.boons.push(...boons); this.recalc(p); } else p.gold += gold; }
    this.events.push({ k: "trial", t: trial.kind, won: won ? 1 : 0, end: 1 });
    this.events.push(this.questEvent());
    this.dirty = true;
  }

  /** The lost strongbox is picked up by walking over it, once its room has been cleared. */
  private stepFetch() {
    const q = this.quest;
    if (!q || q.kind !== "fetch" || !q.accepted || q.given || q.done) return;
    // In a room: once the room is cleared. With a pack: once the pack has been met and none of it is left.
    if (q.fpack !== undefined) { if (!this.packs[q.fpack]?.met || this.enemies.some((e) => e.pack === q.fpack)) return; }
    else if (q.froom === undefined || this.roomState[q.froom] !== 2) return;
    for (const p of this.players.values()) if (p.state === "alive" && Math.hypot(p.x - q.fx!, p.y - q.fy!) <= QUEST.fetch.reach) { q.given = 1; this.events.push({ k: "fetched", by: p.name }); this.events.push(this.questEvent()); this.dirty = true; return; }
  }

  /** Fight rooms on this floor not yet cleared, leaving out any a fork has sealed. */
  escortRoomsLeft(): number {
    return this.floor.rooms.filter((r) => r.kind === "combat" && this.roomState[r.id] !== 2 && this.roomState[r.id] !== 3).length;
  }
  /** When the escort may next remind the party, at the lift, that rooms are still unsearched. */
  private escortNag = 0;

  /**
   * The character you are escorting follows the nearest player, and in a fight walks to the middle of the room
   * and sits. Once every fight room has been searched, bringing them to the lift alive pays everyone gold and a
   * piece of Rare gear or better.
   */
  private stepEscort() {
    const esc = this.escort, q = this.quest;
    if (!esc || !q || q.done) return;
    const E = QUEST.escort;
    let tx = esc.x, ty = esc.y, keep = 0.2;
    if (esc.room >= 0) { const room = this.floor.rooms[esc.room]; tx = room.focus.x; ty = room.focus.y; }
    else {
      const lead = [...this.players.values()].filter((p) => p.state === "alive").sort((a, b) => Math.hypot(a.x - esc.x, a.y - esc.y) - Math.hypot(b.x - esc.x, b.y - esc.y))[0];
      if (!lead) return;
      tx = lead.x; ty = lead.y; keep = E.follow;
      // Left far behind (a lift ride, a teleport): they catch up at once.
      if (Math.hypot(tx - esc.x, ty - esc.y) > 16) { esc.x = tx; esc.y = ty; }
    }
    const d = Math.hypot(tx - esc.x, ty - esc.y);
    if (d > keep) moveCircle(this.floor, this.shut, esc, ((tx - esc.x) / d) * Math.min(d - keep, E.speed * TICK), ((ty - esc.y) / d) * Math.min(d - keep, E.speed * TICK), 0.3);
    const lift = this.floor.elevator;
    // They are looking for someone: every fight room on the floor has to be searched (cleared) before the lift counts.
    // A room sealed off by a fork cannot be searched and is left out.
    const unsearched = this.escortRoomsLeft();
    if (!this.locked.size && Math.hypot(esc.x - lift.x, esc.y - lift.y) <= E.lift && unsearched > 0 && this.time >= this.escortNag) {
      this.escortNag = this.time + 8;
      this.events.push({ k: "escwait", left: unsearched });
    }
    if (!this.locked.size && Math.hypot(esc.x - lift.x, esc.y - lift.y) <= E.lift && unsearched === 0) {
      q.done = true;
      for (const o of this.players.values()) { if (o.state === "ghost") continue; o.gold += E.gold + E.goldPerFloor * this.tier; this.grant(o, "gear", 2, -7, undefined, 1); }
      this.events.push({ k: "escsafe", gold: E.gold + E.goldPerFloor * this.tier });
      this.events.push(this.questEvent());
      this.dirty = true;
    }
  }

  /** Tell the whole party when someone's chest holds a Legendary or a Mythic. */
  private announce(p: Player, cards: Card[]) {
    for (const c of cards) if (c.kind === "gear" && c.item.rarity === 3) this.events.push({ k: "legend", id: p.id, by: p.name, name: c.item.name, my: c.item.legend2 ? 1 : 0 });
  }
  /** The floor's par time in seconds, for browsers. */
  get par() { return parFor(this.floor); }
  private wavesFor() { return this.level >= 3 ? 3 : 2; }
  private get partySize() { return Math.max(1, Math.min(MAX_PLAYERS, [...this.players.values()].filter((p) => p.state !== "ghost").length)); }

  /** Spend a share of the room's threat budget on a mixed wave and open portals for it. */
  private spawnWave(room: Room, w: { left: number; size: number; started: number; pending: number; poor?: boolean; total?: number }) {
    const inLevel = ((this.floorNo - 1) % 5) + 1;
    const budget = ((10 + 3 * inLevel + 12 * (this.level - 1)) * COUNT_BY_PLAYERS[this.partySize - 1]) / this.wavesFor();
    const mod = this.mods[room.id];
    const champion = this.rewards[room.id] === "champion";
    const second = w.left < this.wavesFor() + (mod === "third" ? 1 : 0);
    const types: EnemyType[] = [];
    const F = this.foes;
    let spent = 0;
    const fill = (limit: number, choose: () => EnemyType) => { while (spent < limit - 0.25) { const t = choose(); types.push(t); spent += ENEMIES[t].cost; } };
    if (mod === "stampede") fill(Math.max(6, budget), () => F.charge);
    else if (mod === "nest") fill(budget, () => (this.rng() < 0.65 ? F.cast : F.small));
    else if (mod === "portals") fill(budget * 0.5, () => (this.rng() < 0.4 ? F.lunge : this.rng() < 0.6 ? F.big : F.small));
    else if (mod === "swarm" && second) fill(budget * MODS.swarm, () => (this.rng() < 0.4 ? F.big : F.small));
    else {
      // Every wave has something that hangs back, so there is a choice of what to kill first.
      if (budget >= 5) { types.push(F.cast); spent += ENEMIES[F.cast].cost; }
      // Mostly things that simply run at you; fewer that wind up an attack.
      fill(champion ? budget * 0.8 : budget, () => { const roll = this.rng(); return budget - spent >= 3 && roll < 0.2 ? pick(this.rng, [F.charge, F.cast]) : roll < 0.4 ? F.lunge : roll < 0.7 ? F.big : F.small; });
    }
    w.left--; w.size = types.length; w.started = this.time; w.pending = types.length;
    // An ambush opens its portals right around one of the players, and faster.
    const ambush = mod === "ambush" && second;
    const prey = ambush ? [...this.players.values()].filter((p) => this.inPlay(p)) : [];
    for (const t of types) {
      const victim = prey.length ? pick(this.rng, prey) : null;
      const at = victim ? this.spawnPoint(room, victim.x, victim.y, 2) : this.spawnPoint(room);
      this.telegraphs.push(this.newTelegraph({ shape: "portal", x: at.x, y: at.y, r: 0.6, dur: ambush ? PORTAL * 0.8 : PORTAL, spawn: t, room: room.id, poor: w.poor, xp: w.poor ? 0 : (this.rewards[room.id] === "champion" ? XP.champion : XP.room) / ((w.total ?? 1) * types.length) }));
    }
    // A bounty runs from the start; a thief turns up with the second wave. Neither has to die for the room to be cleared.
    if ((mod === "bounty" && !second) || (mod === "thief" && second)) {
      const at = this.spawnPoint(room);
      this.telegraphs.push(this.newTelegraph({ shape: "portal", x: at.x, y: at.y, r: 0.6, dur: PORTAL, spawn: "imp", runner: mod, room: room.id }));
    }
    if (mod === "portals") for (let i = 0; i < (this.partySize >= 3 ? 3 : 2); i++) {
      const at = this.spawnPoint(room);
      w.pending++; w.size++;
      this.telegraphs.push(this.newTelegraph({ shape: "portal", x: at.x, y: at.y, r: 1.1, dur: PORTAL, spawn: "rift", room: room.id }));
    }
    // A champion guards its chest; an Elite Vanguard leads the second wave.
    if (champion || (mod === "vanguard" && second) || mod === "challenge") {
      const traits = [...ELITE_TRAITS];
      const elite = [0, 1].slice(0, champion ? 2 : 1).map(() => traits.splice(int(this.rng, 0, traits.length - 1), 1)[0]);
      const at = this.spawnPoint(room);
      w.pending++; w.size++;
      this.telegraphs.push(this.newTelegraph({ shape: "portal", x: at.x, y: at.y, r: champion ? 1.1 : 0.8, dur: PORTAL, spawn: pick(this.rng, [F.charge, F.lunge, F.cast]), elite, champion, room: room.id }));
    }
  }

  /** A free spot in the room, not next to a player; near a point, if one is given. */
  private spawnPoint(room: Room, nearX?: number, nearY?: number, within = 99) {
    const players = [...this.players.values()].filter((p) => p.state !== "ghost");
    let best = { x: room.focus.x, y: room.focus.y }, bestD = -1;
    for (let tries = 0; tries < 14; tries++) {
      let x = room.x + 1.5 + this.rng() * (room.w - 3), y = room.y + 1.5 + this.rng() * (room.h - 3);
      if (nearX !== undefined && nearY !== undefined) {
        const a = this.rng() * 2 * Math.PI, d = 1.5 + this.rng() * within;
        x = Math.min(room.x + room.w - 1.5, Math.max(room.x + 1.5, nearX + Math.cos(a) * d));
        y = Math.min(room.y + room.h - 1.5, Math.max(room.y + 1.5, nearY + Math.sin(a) * d));
      }
      if (touches(this.floor, this.shut, x, y, 0.5)) continue;
      const d = Math.min(...players.map((p) => Math.hypot(p.x - x, p.y - y)), 99);
      if (d >= 4) return { x, y };
      if (d > bestD) { best = { x, y }; bestD = d; }
    }
    return best;
  }

  private newTelegraph(t: Partial<Telegraph> & { shape: Telegraph["shape"]; x: number; y: number; dur: number; room: number }): Telegraph {
    const full: Telegraph = { id: this.nextId++, a: 0, r: 0, l: 0, w: 0, half: 0, dmg: 0, src: 0, ms0: this.nowMs, end: this.time + t.dur, ...t };
    this.events.push(this.telegraphEvent(full));
    return full;
  }

  private telegraphEvent(t: Telegraph) {
    return { k: "tg", id: t.id, s: t.shape, x: round2(t.x), y: round2(t.y), a: round2(t.a), r: t.r, l: round2(t.l), w: t.w, h: round2(t.half), ms0: t.ms0, dur: t.dur, f: t.follow, c: t.rock ? 3 : t.share ? 1 : t.spread ? 2 : undefined,
      // A boss's own attack: drawn in its level's colour.
      b: t.src !== undefined && this.enemies.find((e) => e.id === t.src)?.boss ? 1 : undefined };
  }

  private scaleHp(type: EnemyType) {
    const def = ENEMIES[type];
    return Math.round(def.hp * HP_PER_FLOOR ** this.depth * (def.boss ? BOSS_HP_BY_PLAYERS : HP_BY_PLAYERS)[this.partySize - 1]);
  }
  private scaleDmg(base: number) { return base * DMG_ALL * DMG_PER_FLOOR ** this.depth; }
  /** How long an enemy's warning shows: shorter for elites and champions, shorter still for quick enemies. */
  private warnOf(e: Enemy) {
    const base = ENEMIES[e.type].warn * (e.elite || e.champion ? ELITE.warn : 1);
    return e.quick ? Math.max(QUICK.least, base * QUICK.warn) : base;
  }

  private spawnEnemy(type: EnemyType, x: number, y: number, room: number, elite?: EliteTrait[], champion = false): Enemy {
    const hp = this.scaleHp(type) * (champion ? ELITE.championHp : elite ? ELITE.hp : 1);
    const e: Enemy = {
      id: this.nextId++, type, x, y, hp, maxHp: hp, room, state: "rest", until: this.time + 0.4, face: 0, target: null, retarget: 0,
      taunt: null, tauntUntil: 0, ready: this.time + 0.6 + this.rng(), touchAt: 0, hitBy: new Map(), vx: 0, vy: 0, pushUntil: 0, moved: false, st: newStatus(), elite, champion: champion || undefined,
    };
    // Some of those that wind up an attack are quick. Their own dice, so the rest of the fight is unchanged.
    const d = ENEMIES[type];
    if (!d.boss && !d.touch && !d.prop && d.warn > 0 && !elite && !champion && rng32(mix(this.seed, 5757, this.floorNo, e.id))() < QUICK.chance) e.quick = true;
    if (ENEMIES[type].boss) {
      const [first, second] = BOSS.names[type];
      const parts = [...BOSS.parts[type]];
      const chosen: BossPart[] = [];
      const herald = this.heraldOn;
      while (chosen.length < (herald ? 4 : 3)) chosen.push(parts.splice(int(this.rng, 0, parts.length - 1), 1)[0]);
      if (herald) e.hp = e.maxHp = hp * HERALD.hp;
      e.boss = { herald: herald || undefined, name: `${herald ? "Herald " : ""}${pick(this.rng, first)} ${pick(this.rng, second)}`, parts: chosen, phase: 1, next: this.time + 2, last: "", roarUntil: 0, blinkAt: this.time + BOSS.hexer.blink };
      this.events.push({ k: "boss", id: e.id, name: e.boss.name });
    }
    if (type === "rift") e.nextSpawn = this.time + RIFT.first;
    if (ENEMIES[type].touch && this.mods[room] === "ward" && (this.modState.get(room)?.ward ?? 0) > 0) e.sieger = true;
    // Some of the enemies that hurt by touch go for the character you are escorting.
    else if (ENEMIES[type].touch && !ENEMIES[type].boss && this.escort?.room === room && this.rng() < QUEST.escort.share) e.sieger = true;
    this.enemies.push(e);
    return e;
  }

  // ---------------------------------------------------------------- enemies

  /** Enemies choose by threat: close players, players who just hit them and Crusaders are likelier. */
  private chooseTarget(e: Enemy): Player | null {
    if (e.taunt && this.time < e.tauntUntil) {
      const t = this.players.get(e.taunt);
      if (t && this.inPlay(t) && inArena(t.x) === inArena(e.x)) return t;
    }
    const cur = e.target ? this.players.get(e.target) : null;
    if (cur && this.inPlay(cur) && inArena(cur.x) === inArena(e.x) && this.time < e.retarget) return cur;
    const options = [...this.players.values()].filter((p) => this.inPlay(p) && inArena(p.x) === inArena(e.x) && (!this.open || e.boss || e.haunt || Math.hypot(p.x - e.x, p.y - e.y) <= OPEN.chase));
    if (!options.length) return null;
    const weights = options.map((p) => {
      const near = Math.hypot(p.x - e.x, p.y - e.y) < 4 ? 2 : 1;
      const recent = this.time - (e.hitBy.get(p.id) ?? -99) < 3 ? 1.5 : 1;
      return near * recent * CLASSES[p.cls].threat;
    });
    let roll = this.rng() * weights.reduce((a, b) => a + b, 0);
    let chosen = options[0];
    for (let i = 0; i < options.length; i++) { roll -= weights[i]; if (roll <= 0) { chosen = options[i]; break; } }
    e.target = chosen.id;
    e.retarget = this.time + 3 + this.rng() * 2;
    return chosen;
  }

  /** Distance from every tile of a room to a goal tile, walking around pillars. */
  private field(room: Room, gx: number, gy: number): Int16Array {
    const key = room.id + ":" + gx + ":" + gy;
    let d = this.fields.get(key);
    if (d) return d;
    d = new Int16Array(room.w * room.h).fill(-1);
    const sx = Math.min(room.w - 1, Math.max(0, gx - room.x)), sy = Math.min(room.h - 1, Math.max(0, gy - room.y));
    const queue = [sx + sy * room.w];
    d[queue[0]] = 0;
    // On an open floor the "room" is the whole map, so the search stops a fixed number of steps out.
    const reach = this.open ? OPEN.field : 32767;
    for (let q = 0; q < queue.length; q++) {
      if (d[queue[q]] >= reach) continue;
      const cx = queue[q] % room.w, cy = Math.floor(queue[q] / room.w);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= room.w || ny >= room.h || d[nx + ny * room.w] >= 0) continue;
        if (blocked(this.floor, this.shut, room.x + nx + 0.5, room.y + ny + 0.5)) continue;
        d[nx + ny * room.w] = d[queue[q]] + 1;
        queue.push(nx + ny * room.w);
      }
    }
    this.fields.set(key, d);
    return d;
  }

  /** Direction for an enemy to walk to reach a point: straight if the way is clear, else around the pillars. */
  private steer(e: Enemy, gx: number, gy: number): [number, number] {
    let tx = gx, ty = gy;
    if (!clearLine(this.floor, this.shut, e.x, e.y, gx, gy)) {
      const room = this.floor.rooms[e.room];
      const d = this.field(room, Math.floor(gx), Math.floor(gy));
      const cx = Math.floor(e.x) - room.x, cy = Math.floor(e.y) - room.y;
      let best = 32767;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= room.w || ny >= room.h) continue;
        const v = d[nx + ny * room.w];
        if (v >= 0 && v < best) { best = v; tx = room.x + nx + 0.5; ty = room.y + ny + 0.5; }
      }
    }
    const len = Math.hypot(tx - e.x, ty - e.y) || 1;
    return [(tx - e.x) / len, (ty - e.y) / len];
  }

  /** How fast an enemy moves right now: slower when chilled or poisoned, faster in a boss's last phase. */
  private paceOf(e: Enemy) {
    return ENEMIES[e.type].speed * (e.quick ? QUICK.speed : 1) * (this.time < e.st.chillUntil ? ICICLE.slow : 1) * (e.st.poison.length ? VENOM.slow : 1) * (this.time < (e.st.crippleUntil ?? 0) ? CRIPPLE.slow : 1) * (e.boss && e.boss.phase === 3 ? BOSS.phaseSpeed : 1) * (e.elite?.includes("swift") ? ELITE.swift : 1) * (this.mods[e.room] === "frenzy" ? MODS.frenzySpeed : 1);
  }

  /** The radius an enemy uses against walls: big bodies are narrowed so they fit between pillars. */
  private bodyOf(e: Enemy) { return Math.min(0.45, ENEMIES[e.type].r); }

  private walk(e: Enemy, ux: number, uy: number) {
    const v = this.paceOf(e) * TICK;
    moveCircle(this.floor, this.shut, e, ux * v, uy * v, this.bodyOf(e));
    e.moved = true;
  }

  /** Poison, bleed and burn, a few times a second. */
  private stepStatus(e: Enemy) {
    const st = e.st;
    if (this.time < st.next) return;
    st.next = this.time + 1 / TICKS_PER_SEC;
    st.poison = st.poison.filter((s) => s.until > this.time);
    const by = this.players.get(st.by);
    if (!by) return;
    const active = e.moved || e.state === "wind" || e.state === "dash";
    const poison = st.poison.reduce((sum, s) => sum + s.dps, 0);
    const bleed = this.time < st.bleedUntil ? st.bleedDps * (active ? BLEED.active : 1) : 0;
    const burn = this.time < st.burnUntil ? st.burnDps : 0;
    const total = (poison + bleed + burn) / TICKS_PER_SEC;
    if (total > 0) this.hitEnemy(e, total, by, bleed >= poison && bleed >= burn ? 3 : burn >= poison ? 4 : 2, true);
  }

  private stepEnemies() {
    for (const e of [...this.enemies]) {
      if (this.isProp(e)) continue;
      // A stand-in does nothing of its own: only its poison, bleed and burn tick, on the player it stands for.
      if (e.rival) { this.stepStatus(e); continue; }
      if (this.open) {
        // Too far from everyone: asleep. Not yet noticed anyone: idle, until a player is seen close by or it is hurt.
        let near = 1e9, seen = false;
        for (const p of this.players.values()) { if (!this.inPlay(p)) continue; const d = Math.hypot(p.x - e.x, p.y - e.y); if (d < near) near = d; if (e.idle && d <= OPEN.aggro && (d <= OPEN.close || clearLine(this.floor, this.shut, e.x, e.y, p.x, p.y))) seen = true; }
        // Those called up by an event stay awake while it runs, wherever the party goes.
        e.asleep = near > OPEN.wake && !this.stirred(e);
        if (e.asleep) { if (!e.boss) { e.idle = true; e.hp = e.maxHp; } continue; }
        if (e.idle && (seen || e.hp < e.maxHp)) this.rouse(e.pack);
      }
      this.stepStatus(e);
      if (!this.enemies.includes(e)) continue;
      if (e.idle) continue;
      const def = ENEMIES[e.type];
      e.moved = false;
      if (e.type === "rift") { this.stepRift(e); continue; }
      if (e.napper) { this.stepNapper(e); continue; }
      if (e.runner && this.time >= e.runner.until) {
        // Too slow: it is gone, and so is what it carried.
        this.enemies.splice(this.enemies.indexOf(e), 1);
        this.events.push({ k: "die", e: e.id, x: round2(e.x), y: round2(e.y), ty: ENEMY_TYPES.indexOf(e.type), fled: 1 });
        continue;
      }
      if (this.time < e.pushUntil) moveCircle(this.floor, this.shut, e, e.vx * TICK, e.vy * TICK, this.bodyOf(e));
      if (e.state === "dash") {
        moveCircle(this.floor, this.shut, e, e.vx * TICK, e.vy * TICK, this.bodyOf(e));
        e.moved = true;
        if (this.time >= e.until) { e.state = "rest"; e.until = this.time + 0.6; }
        continue;
      }
      if (e.state !== "chase") {
        if (e.state !== "wind" && this.time >= e.until) e.state = "chase";
        continue;
      }
      if (e.runner) { this.flee(e); continue; }
      if (e.sieger && this.gnaw(e)) continue;
      const t = this.chooseTarget(e);
      // On an open floor, an enemy with nobody left in reach gives up and waits to be found again.
      if (!t) { if (this.open && !e.boss && !this.stirred(e)) { e.idle = true; e.hp = e.maxHp; } continue; }
      const dx = t.x - e.x, dy = t.y - e.y, dist = Math.hypot(dx, dy);
      e.face = Math.atan2(dy, dx);
      if (e.boss) { this.stepBoss(e, t, dist); continue; }
      const canAttack = this.time >= e.ready;
      const room = e.room;

      if (def.touch) {
        // No warning: it hurts by running into you.
        if (dist > 0.25) this.walk(e, ...this.steer(e, t.x, t.y));
        this.touch(e);
      } else if (def.ai === "bomb") {
        // Run in, stop, swell, and go off. The blast is its own death.
        if (dist <= BOMBER.start) {
          const bang = this.newTelegraph({ shape: "circle", x: e.x, y: e.y, r: BOMBER.r, dur: this.warnOf(e), dmg: this.scaleDmg(def.dmg), src: e.id, room });
          this.wind(e, bang);
          this.timers.push({ at: this.time + this.warnOf(e) + 0.02, run: () => { if (this.enemies.includes(e)) { this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: BOMBER.r, c: 5 }); e.xp = 0; this.killEnemy(e, null); } } });
        } else this.walk(e, ...this.steer(e, t.x, t.y));
      } else if (def.ai === "lunge") {
        if (dist <= LUNGE.start && canAttack) {
          this.wind(e, this.newTelegraph({ shape: "cone", x: e.x, y: e.y, a: e.face, r: LUNGE.reach, half: LUNGE.half, ...this.ailOf(e), dur: this.warnOf(e), dmg: this.scaleDmg(def.dmg), src: e.id, room, hop: true }));
        } else if (dist > 1.0) this.walk(e, ...this.steer(e, t.x, t.y));
      } else if (def.ai === "charge") {
        if (dist <= CHARGE.start && canAttack && clearLine(this.floor, this.shut, e.x, e.y, t.x, t.y)) {
          this.wind(e, this.newTelegraph({ shape: "line", x: e.x, y: e.y, a: e.face, l: this.lineLength(e, CHARGE.len), w: CHARGE.width, ...this.ailOf(e), dur: this.warnOf(e), dmg: this.scaleDmg(def.dmg), src: e.id, room, dash: CHARGE.time }));
        } else if (dist > 2.5) this.walk(e, ...this.steer(e, t.x, t.y));
      } else if (def.ai === "jump") {
        // Jumps onto where its target stands.
        if (dist <= LEAP.from && dist > 1.5 && canAttack && clearLine(this.floor, this.shut, e.x, e.y, t.x, t.y)) {
          this.wind(e, this.newTelegraph({ shape: "circle", x: t.x, y: t.y, r: LEAP.r * (e.champion ? 1.4 : e.elite ? 1.2 : 1), ...this.ailOf(e), dur: Math.max(LEAP.warn, this.warnOf(e)), dmg: this.scaleDmg(def.dmg), src: e.id, room, leap: true }));
          this.events.push({ k: "jump", e: e.id, x: round2(t.x), y: round2(t.y), d: Math.max(LEAP.warn, this.warnOf(e)) });
        } else if (dist > 1.0) this.walk(e, ...this.steer(e, t.x, t.y));
      } else if (def.ai === "spit") {
        // No warning shape: it stops for a moment and spits. An elite spits three.
        if (canAttack && dist <= SHOOT.from + 1 && clearLine(this.floor, this.shut, e.x, e.y, t.x, t.y)) {
          const n = e.champion || e.elite ? 3 : 1;
          for (let i = 0; i < n; i++) this.launchBolt(e, e.x, e.y, e.face + (i - (n - 1) / 2) * 0.3, "glob", this.scaleDmg(def.dmg));
          e.ready = this.time + def.rest; e.state = "rest"; e.until = this.time + 0.5;
        } else if (dist < SHOOT.near) this.walk(e, -dx / (dist || 1), -dy / (dist || 1));
        else if (dist > SHOOT.from || !clearLine(this.floor, this.shut, e.x, e.y, t.x, t.y)) this.walk(e, ...this.steer(e, t.x, t.y));
      } else if (def.ai === "shoot" || def.ai === "orb" || def.ai === "laser") {
        // Keeps its distance and shoots when it has a clear line.
        if (canAttack && dist <= SHOOT.from + 2 && clearLine(this.floor, this.shut, e.x, e.y, t.x, t.y)) {
          if (def.ai === "laser") this.wind(e, this.newTelegraph({ shape: "line", x: e.x, y: e.y, a: e.face, l: this.lineLength(e, LASER.len), w: LASER.width, ...this.ailOf(e), dur: this.warnOf(e), dmg: this.scaleDmg(def.dmg), src: e.id, room }));
          else this.wind(e, this.newTelegraph({ shape: "line", x: e.x, y: e.y, a: e.face, l: def.ai === "orb" ? 2 : this.lineLength(e, SHOOT.from + 3), w: 0.3, dur: this.warnOf(e), dmg: this.scaleDmg(def.dmg), src: e.id, room, aim: true, fire: { n: e.champion ? 3 : 1, spread: 0.3, kind: def.ai === "orb" ? "orb" : "bolt" } }));
        } else if (dist < SHOOT.near) this.walk(e, -dx / (dist || 1), -dy / (dist || 1));
        else if (dist > SHOOT.from || !clearLine(this.floor, this.shut, e.x, e.y, t.x, t.y)) this.walk(e, ...this.steer(e, t.x, t.y));
      } else {
        if (canAttack && dist <= BLAST.far + 3) {
          this.wind(e, this.newTelegraph({ shape: "circle", x: t.x, y: t.y, r: BLAST.r, ...this.ailOf(e), dur: this.warnOf(e), dmg: this.scaleDmg(def.dmg), src: e.id, room }));
        } else if (dist < BLAST.near) this.walk(e, -dx / (dist || 1), -dy / (dist || 1));
        else if (dist > BLAST.far) this.walk(e, ...this.steer(e, t.x, t.y));
      }
    }
    // Enemies do not stack on top of each other.
    for (let i = 0; i < this.enemies.length; i++) for (let j = i + 1; j < this.enemies.length; j++) {
      const a = this.enemies[i], b = this.enemies[j];
      if (a.asleep || b.asleep) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = ENEMIES[a.type].r + ENEMIES[b.type].r;
      if (d >= min || a.state === "dash" || b.state === "dash") continue;
      const ux = d > 0.01 ? dx / d : 1, uy = d > 0.01 ? dy / d : 0, push = (min - d) / 2;
      if (!this.fixed(a)) moveCircle(this.floor, this.shut, a, -ux * push, -uy * push, this.bodyOf(a));
      if (!this.fixed(b)) moveCircle(this.floor, this.shut, b, ux * push, uy * push, this.bodyOf(b));
    }
  }

  /** A rift lets one more enemy through every few seconds, unless the room is already full. */
  private stepRift(e: Enemy) {
    if (this.time < (e.nextSpawn ?? 0)) return;
    e.nextSpawn = this.time + RIFT.every;
    const w = this.waves.get(e.room);
    const others = this.enemies.filter((o) => o.room === e.room && o.type !== "rift" && !o.runner && !this.isProp(o)).length + (w?.pending ?? 0);
    if (!w || others >= RIFT.cap * COUNT_BY_PLAYERS[this.partySize - 1]) return;
    const at = this.spawnPoint(this.floor.rooms[e.room], e.x, e.y, 1);
    w.pending++;
    this.telegraphs.push(this.newTelegraph({ shape: "portal", x: at.x, y: at.y, r: 0.6, dur: PORTAL, spawn: pick(this.rng, [this.foes.small, this.foes.lunge, this.foes.big]), room: e.room, poor: true }));
  }

  /** A fleeing imp heads for whichever corner of the room is furthest from the players. */
  private flee(e: Enemy) {
    const room = this.floor.rooms[e.room];
    const hunters = [...this.players.values()].filter((p) => this.inPlay(p));
    if (!e.goal || this.time >= e.goal.until || Math.hypot(e.goal.x - e.x, e.goal.y - e.y) < 1) {
      let best = { x: e.x, y: e.y }, bestScore = -99;
      for (let i = 0; i < 8; i++) {
        const x = room.x + 1.5 + this.rng() * (room.w - 3), y = room.y + 1.5 + this.rng() * (room.h - 3);
        if (touches(this.floor, this.shut, x, y, 0.5)) continue;
        const score = Math.min(...hunters.map((p) => Math.hypot(p.x - x, p.y - y)), 30) - 0.3 * Math.hypot(e.x - x, e.y - y);
        if (score > bestScore) { best = { x, y }; bestScore = score; }
      }
      e.goal = { ...best, until: this.time + 1.5 };
    }
    e.face = Math.atan2(e.goal.y - e.y, e.goal.x - e.x);
    this.walk(e, ...this.steer(e, e.goal.x, e.goal.y));
  }

  /** A slime in a ward room goes for the crystal and gnaws it. False once the crystal is gone: then it hunts players. */
  private gnaw(e: Enemy): boolean {
    const v = this.event;
    if (e.ev && v?.kind === "crystal") {
      if (v.state !== 1) { e.sieger = false; return false; }
      // Walks to the crystal and bites it. A broken crystal ends the event with nothing.
      e.face = Math.atan2(v.y - e.y, v.x - e.x);
      if (Math.hypot(v.x - e.x, v.y - e.y) > 1.5) this.walk(e, ...this.steer(e, v.x, v.y));
      else if (this.time >= e.touchAt) {
        e.touchAt = this.time + OPEN.event.biteEvery;
        v.hp -= OPEN.event.bite;
        if (v.hp <= 0) { v.state = 2; v.lost = true; this.dirty = true; }
        this.events.push(this.eventEvent());
      }
      return true;
    }
    const esc = this.escort;
    if (esc && esc.hp > 0 && this.mods[e.room] !== "ward" && (esc.room === e.room || (this.open && esc.room < 0 && Math.hypot(esc.x - e.x, esc.y - e.y) <= OPEN.chase))) {
      e.face = Math.atan2(esc.y - e.y, esc.x - e.x);
      if (Math.hypot(esc.x - e.x, esc.y - e.y) > QUEST.escort.reach) this.walk(e, ...this.steer(e, esc.x, esc.y));
      else if (this.time >= e.touchAt) {
        e.touchAt = this.time + QUEST.escort.every;
        esc.hp = Math.max(0, esc.hp - QUEST.escort.bite);
        this.events.push({ k: "eschit", x: round2(esc.x), y: round2(esc.y) });
        if (esc.hp <= 0) { this.escort = null; if (this.quest) this.quest.failed = true; this.events.push({ k: "escdead" }); this.events.push(this.questEvent()); }
      }
      return true;
    }
    const st = this.modState.get(e.room);
    if (!st || st.done || !(st.ward! > 0)) { e.sieger = false; return false; }
    const room = this.floor.rooms[e.room];
    const cx = room.x + room.w / 2, cy = room.y + room.h / 2;
    e.face = Math.atan2(cy - e.y, cx - e.x);
    if (Math.hypot(cx - e.x, cy - e.y) > WARD.reach) this.walk(e, ...this.steer(e, cx, cy));
    else if (this.time >= e.touchAt) {
      e.touchAt = this.time + WARD.every;
      st.ward = Math.max(0, st.ward! - WARD.bite);
      this.events.push({ k: "ward", room: e.room, p: round2(st.ward / st.wardMax!), hit: 1 });
    }
    return true;
  }

  /** A touch enemy hurts every player it is against, then backs off for a moment. */
  private touch(e: Enemy) {
    if (this.time < e.touchAt) return;
    const def = ENEMIES[e.type];
    let any = false;
    for (const p of this.players.values()) {
      if (!this.inPlay(p) || this.time < p.touchSafe || Math.hypot(p.x - e.x, p.y - e.y) > def.r + TOUCH.reach) continue;
      any = true;
      p.touchSafe = this.time + TOUCH.safe;
      if (this.hurt(p, this.scaleDmg(def.dmg), e.x, e.y, e) && p.state === "alive") {
        if (e.type === "slime") { p.poisonUntil = this.time + SLIMED.time; p.poisonNext = this.time + 1; }
        if (def.slow) this.slow(p, SLOWED.by, SLOWED.secs);
      }
    }
    if (!any) return;
    e.touchAt = this.time + def.rest;
    if (!e.boss) { e.state = "rest"; e.until = this.time + TOUCH.pause; }
  }

  /** How far a line from an enemy runs before it meets a wall. */
  /** How far a line from a point runs before it meets a wall, up to `max`. */
  private rayLength(x: number, y: number, a: number, max: number) {
    let len = 0;
    while (len < max && !touches(this.floor, this.shut, x + Math.cos(a) * (len + 0.5), y + Math.sin(a) * (len + 0.5), 0.3)) len += 0.5;
    return Math.max(1.5, len);
  }

  private lineLength(e: Enemy, max: number) {
    let len = 0;
    while (len < max && !touches(this.floor, this.shut, e.x + Math.cos(e.face) * (len + 0.5), e.y + Math.sin(e.face) * (len + 0.5), this.bodyOf(e))) len += 0.5;
    return Math.max(1.5, len);
  }

  private wind(e: Enemy, t: Telegraph) {
    this.telegraphs.push(t);
    e.state = "wind";
    e.until = t.end;
    e.ready = this.time + ENEMIES[e.type].rest;
  }

  /** A boss: new phases at two-thirds and one-third health, movement by body, one attack at a time. */
  private stepBoss(e: Enemy, t: Player, dist: number) {
    const b = e.boss!;
    const def = ENEMIES[e.type];
    const frac = e.hp / e.maxHp;
    const phase = frac <= 1 / 3 ? 3 : frac <= 2 / 3 ? 2 : 1;
    if (phase > b.phase) {
      b.phase = phase;
      b.roarUntil = this.time + BOSS.roar;
      b.next = this.time + BOSS.roar + 0.8;
      e.state = "rest"; e.until = b.roarUntil;
      this.events.push({ k: "phase", n: phase, x: round2(e.x), y: round2(e.y) });
      return;
    }
    if (this.bossShots(e, t)) return;
    const dx = t.x - e.x, dy = t.y - e.y;
    if (ENEMIES[e.type].blinks) {
      if (this.time >= b.blinkAt) {
        b.blinkAt = this.time + BOSS.hexer.blink;
        const at = this.spawnPoint(this.floor.rooms[e.room]);
        this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: 1.2, c: 2 });
        e.x = at.x; e.y = at.y;
      } else if (dist < BOSS.hexer.near) this.walk(e, -dx / (dist || 1), -dy / (dist || 1));
      else if (dist > BOSS.hexer.far) this.walk(e, ...this.steer(e, t.x, t.y));
    } else if (dist > def.r + 0.3) this.walk(e, ...this.steer(e, t.x, t.y));
    if (def.touch) this.touch(e);
    if (this.time < b.next) return;

    const crowd = [...this.players.values()].filter((p) => this.inPlay(p));
    b.count = (b.count ?? 0) + 1;
    if (b.count % BOSS.mechEvery === 0) {
      // A mechanic: something the party has to answer by moving, bundling up or spreading out.
      const mechs = ["cross", "roar", "chains"];
      if (ENEMIES[e.type].blinks) mechs.push("hex");
      if (b.phase >= 2) mechs.push("nova");
      if (crowd.length >= 2) { mechs.push("stack"); if (b.phase >= 2) mechs.push("spread"); }
      const fresh = mechs.filter((m) => m !== b.lastMech);
      const mech = pick(this.rng, fresh.length ? fresh : mechs);
      b.lastMech = mech;
      const room = e.room, src = e.id;
      let busy = 1;
      this.events.push({ k: "mech", m: mech });
      if (mech === "cross") {
        const s = BOSS.cross; busy = s.gap + s.warn;
        const a0 = this.rng() * Math.PI / 2;
        const lines = (turn: number, last: boolean) => { for (let i = 0; i < 4; i++) { const t = this.newTelegraph({ shape: "line", x: e.x, y: e.y, a: a0 + turn + (i * Math.PI) / 2, l: this.rayLength(e.x, e.y, a0 + turn + (i * Math.PI) / 2, s.len), w: s.width, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room }); if (last || i) this.telegraphs.push(t); else this.wind(e, t); } };
        lines(0, false);
        const ex = e.x, ey = e.y;
        this.timers.push({ at: this.time + s.gap, run: () => { if (!this.enemies.includes(e)) return; if (Math.hypot(e.x - ex, e.y - ey) < 0.5 && e.state === "wind") lines(Math.PI / 4, true); else if (e.state === "wind") { e.state = "rest"; e.until = this.time + 0.4; } } });
        e.state = "wind"; e.until = this.time + busy;
      } else if (mech === "roar") {
        // Stunning Roar: a quick ring around the boss. Be out of it or be stunned.
        const s = BOSS.roarHit; busy = s.warn;
        this.wind(e, this.newTelegraph({ shape: "circle", x: e.x, y: e.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, ail: "stun", ailSecs: AIL.stun[2] }));
      } else if (mech === "chains") {
        // Grasping Chains: a small circle under every player. Step out or be rooted where you stand.
        const s = BOSS.chains; busy = s.warn;
        for (const p of crowd) this.wind(e, this.newTelegraph({ shape: "circle", x: p.x, y: p.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, ail: "root", ailSecs: AIL.root[2] }));
      } else if (mech === "hex") {
        // Silencing Hex (caster bosses): a wide cone. Caught in it, only your basic attack works for a while.
        const s = BOSS.hex; busy = s.warn;
        this.wind(e, this.newTelegraph({ shape: "cone", x: e.x, y: e.y, a: e.face, r: s.r, half: s.half, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, ail: "silence", ailSecs: AIL.silence[2] }));
      } else if (mech === "nova") {
        const s = BOSS.nova; busy = s.warn + s.open;
        this.wind(e, this.newTelegraph({ shape: "circle", x: e.x, y: e.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, open: s.open }));
      } else if (mech === "stack") {
        const s = BOSS.stack; busy = s.warn;
        const prey = pick(this.rng, crowd);
        this.telegraphs.push(this.newTelegraph({ shape: "circle", x: prey.x, y: prey.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.each) * crowd.length, src, room, follow: prey.id, share: true }));
      } else {
        const s = BOSS.spread; busy = s.warn;
        for (const p of crowd) this.telegraphs.push(this.newTelegraph({ shape: "circle", x: p.x, y: p.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, follow: p.id, spread: true }));
      }
      b.next = this.time + busy + BOSS.gap[b.phase - 1] * (b.herald ? HERALD.gap : 1) * (mech === "stack" || mech === "spread" ? 0.4 : 1);
      return;
    }
    const known = b.parts.slice(0, b.phase + (b.herald ? 1 : 0));
    const options = known.length > 1 ? known.filter((p) => p !== b.last) : known;
    const part = pick(this.rng, options);
    b.last = part;
    const room = e.room, src = e.id;
    const inPlay = [...this.players.values()].filter((p) => this.inPlay(p));
    let busy = 1;
    if (part === "slam") {
      const s = BOSS.slam; busy = s.warn + s.open;
      this.wind(e, this.newTelegraph({ shape: "circle", x: e.x, y: e.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, open: s.open }));
    } else if (part === "sweep") {
      const s = BOSS.sweep; busy = s.warn;
      this.wind(e, this.newTelegraph({ shape: "cone", x: e.x, y: e.y, a: e.face, r: s.r, half: s.half, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, ail: "bleed", ailSecs: AIL.bleed[2] }));
    } else if (part === "charge") {
      const s = BOSS.charge; busy = s.warn + s.time;
      this.wind(e, this.newTelegraph({ shape: "line", x: e.x, y: e.y, a: e.face, l: this.lineLength(e, s.len), w: s.width, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, dash: s.time }));
    } else if (part === "circles") {
      const s = BOSS.circles; busy = s.warn;
      for (const p of inPlay) this.wind(e, this.newTelegraph({ shape: "circle", x: p.x, y: p.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room }));
    } else if (part === "leap") {
      const s = BOSS.leap; busy = s.warn + s.open;
      const prey = pick(this.rng, inPlay);
      this.wind(e, this.newTelegraph({ shape: "circle", x: prey.x, y: prey.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, leap: true, open: s.open }));
      this.events.push({ k: "jump", e: e.id, x: round2(prey.x), y: round2(prey.y), d: s.warn });
    } else if (part === "volley") {
      const s = BOSS.volley; busy = s.warn;
      this.wind(e, this.newTelegraph({ shape: "cone", x: e.x, y: e.y, a: e.face, r: 4, half: (s.n[b.phase - 1] * s.spread) / 2, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, aim: true, fire: { n: s.n[b.phase - 1], spread: s.spread, kind: "bolt" } }));
    } else if (part === "orbs") {
      const s = BOSS.orbs; busy = s.warn;
      e.state = "rest"; e.until = this.time + s.warn;
      for (const p of inPlay) this.launchBolt(e, e.x, e.y, Math.atan2(p.y - e.y, p.x - e.x), "orb", this.scaleDmg(s.dmg));
    } else if (part === "pools") {
      const s = BOSS.pools; busy = s.warn;
      for (let i = 0; i < s.base + inPlay.length - 1; i++) {
        const near = pick(this.rng, inPlay);
        const at = i < inPlay.length ? { x: inPlay[i].x, y: inPlay[i].y } : this.spawnPoint(this.floor.rooms[room], near.x, near.y, 4);
        this.wind(e, this.newTelegraph({ shape: "circle", x: at.x, y: at.y, r: s.r, dur: s.warn, dmg: this.scaleDmg(s.dmg), src, room, pool: true }));
      }
    } else {
      const s = BOSS.summon; busy = s.warn;
      const w = this.waves.get(room);
      for (let i = 0; i < s.base + this.partySize; i++) {
        const at = this.spawnPoint(this.floor.rooms[room], e.x, e.y, 4);
        if (w) w.pending++;
        this.telegraphs.push(this.newTelegraph({ shape: "portal", x: at.x, y: at.y, r: 0.6, dur: s.warn, spawn: i % 2 ? this.foes.big : this.foes.small, room }));
      }
      e.state = "rest"; e.until = this.time + s.warn;
    }
    b.next = this.time + busy + BOSS.gap[b.phase - 1] * (b.herald ? HERALD.gap : 1);
  }

  /**
   * What every boss does besides its other attacks (BOSS_SHOTS): its own ranged attack on a clock, the second boss's
   * quakes, and the last boss's storm of shots. True while the storm lasts: the boss does nothing else then.
   */
  private bossShots(e: Enemy, t: Player): boolean {
    const b = e.boss!, S = BOSS_SHOTS, dmg = this.scaleDmg(S.dmg);
    const here = [...this.players.values()].filter((p) => this.inPlay(p));
    // The second level's boss: from its second phase, the tower quakes.
    if (this.level === 2 && e.type !== "giant" && b.phase >= 2 && this.time >= (b.quakeAt ?? (b.quakeAt = this.time + S.quake.first))) { b.quakeAt = this.time + S.quake.every; this.quake(); }
    // The last boss: on reaching its last phase, ten seconds of shots from every side.
    if (this.floorNo === this.lastFloor && b.phase >= 3 && !b.hellDone) { b.hellDone = true; b.hellUntil = this.time + S.hell.secs; b.hellNext = this.time + 0.6; b.hellRing = this.time + 1; b.hellA = this.rng() * 6.283; this.events.push({ k: "mech", m: "storm" }); }
    if (this.time < (b.hellUntil ?? 0)) {
      const H = S.hell, hd = this.scaleDmg(H.dmg);
      e.state = "rest"; e.until = this.time + 0.2; b.next = Math.max(b.next, b.hellUntil! + 1);
      if (this.time >= b.hellNext!) { b.hellNext = this.time + H.beat; b.hellA = b.hellA! + H.turn; for (let i = 0; i < H.arms; i++) this.launchBolt(e, e.x, e.y, b.hellA + (i * 2 * Math.PI) / H.arms, "shard", hd); }
      if (this.time >= b.hellRing!) { b.hellRing = this.time + H.ringEvery; const off = this.rng() * 6.283; for (let i = 0; i < H.ring; i++) this.launchBolt(e, e.x, e.y, off + (i * 2 * Math.PI) / H.ring, "glob", hd); }
      return true;
    }
    if (this.time < (b.shootAt ?? (b.shootAt = this.time + 4)) || this.time < b.roarUntil || !here.length) return false;
    b.shootAt = this.time + S.every[b.phase - 1] * (b.herald ? HERALD.gap : 1);
    const at = (p: Player) => Math.atan2(p.y - e.y, p.x - e.x), aim = at(t), kind = S.kind[e.type] ?? "fan";
    const fan = (a: number, n: number, spread: number, k: BoltKind) => { for (let i = 0; i < n; i++) this.launchBolt(e, e.x, e.y, a + (i - (n - 1) / 2) * spread, k, dmg); };
    const ring = (n: number, k: BoltKind, off = 0) => { for (let i = 0; i < n; i++) this.launchBolt(e, e.x, e.y, off + (i * 2 * Math.PI) / n, k, dmg); };
    const later = (secs: number, run: () => void) => this.timers.push({ at: this.time + secs, run: () => { if (this.enemies.includes(e)) run(); } });
    if (kind === "boulders") for (const p of here) fan(at(p), 3, 0.3, "glob");
    else if (kind === "fan") fan(aim, 5 + b.phase, 0.17, "shard");
    else if (kind === "spiral") for (let w = 0; w < 3; w++) later(w * 0.35, () => ring(8, "bolt", w * 0.26));
    else if (kind === "cross") { ring(4, "shard", aim); later(0.5, () => ring(4, "shard", aim + Math.PI / 4)); later(1, () => ring(4, "shard", aim)); }
    else if (kind === "seekers") for (const p of here) fan(at(p), 3, 0.5, "orb");
    else if (kind === "twinfan") { fan(aim, 7, 0.2, "bolt"); later(0.6, () => fan(aim, 6, 0.2, "bolt")); }
    else if (kind === "rocks") { ring(10, "glob", this.rng() * 6.283); later(0.6, () => fan(aim, 3, 0.28, "glob")); }
    else if (kind === "ring") { ring(14, "bolt", this.rng() * 6.283); later(0.7, () => ring(14, "bolt", this.rng() * 6.283)); }
    else for (const p of here) for (let i = 0; i < 3; i++) later(i * 0.18, () => this.launchBolt(e, e.x, e.y, at(p), "shard", dmg));
    this.events.push({ k: "mech", m: "shots" });
    return false;
  }
  /** An enemy's shot takes flight. */
  private launchBolt(src: Enemy | null, x: number, y: number, a: number, kind: BoltKind, dmg: number) {
    const def = BOLT[kind];
    this.bolts.push({ id: this.nextId++, x, y, vx: Math.cos(a) * def.speed, vy: Math.sin(a) * def.speed, kind, dmg, until: this.time + def.life, src: src?.id ?? -1 });
  }

  /** Enemy shots fly, turn if they are the following kind, and hurt the first player they touch. A dodge roll goes through them. */
  private stepBolts() {
    for (const b of [...this.bolts]) {
      const def = BOLT[b.kind];
      if (def.turn > 0 && !b.friendly) {
        let prey: Player | null = null, best = 1e9;
        for (const p of this.players.values()) { if (!this.inPlay(p)) continue; const d = Math.hypot(p.x - b.x, p.y - b.y); if (d < best) { best = d; prey = p; } }
        if (prey) {
          const want = Math.atan2(prey.y - b.y, prey.x - b.x), now = Math.atan2(b.vy, b.vx);
          let turn = want - now;
          while (turn > Math.PI) turn -= 2 * Math.PI;
          while (turn < -Math.PI) turn += 2 * Math.PI;
          const a = now + Math.max(-def.turn * TICK, Math.min(def.turn * TICK, turn));
          b.vx = Math.cos(a) * def.speed; b.vy = Math.sin(a) * def.speed;
        }
      }
      b.x += b.vx * TICK; b.y += b.vy * TICK;
      // A Mirror Dome sends an enemy's shot back the way it came, and it now hurts enemies.
      const dome = b.friendly ? undefined : this.zones.find((z) => z.mirror && Math.hypot(b.x - z.x, b.y - z.y) <= z.r);
      if (dome) { b.vx = -b.vx; b.vy = -b.vy; b.friendly = dome.owner; b.until = this.time + 2.5; b.dmg *= FORK.deflect.back; this.events.push({ k: "boltx", x: round2(b.x), y: round2(b.y), c: BOLT_KINDS.indexOf(b.kind) }); }
      let gone = this.time >= b.until || blocked(this.floor, this.shut, b.x, b.y);
      if (!gone && b.friendly) {
        // Knocked back by a player: it hurts the first enemy it meets.
        const by = this.players.get(b.friendly);
        for (const e of this.enemies) {
          if (this.isProp(e) || Math.hypot(e.x - b.x, e.y - b.y) > def.r + ENEMIES[e.type].r) continue;
          if (by) this.hitEnemy(e, b.dmg, by);
          gone = true;
          break;
        }
      } else if (!gone) for (const p of this.players.values()) {
        if (!this.inPlay(p) || Math.hypot(p.x - b.x, p.y - b.y) > def.r + 0.35) continue;
        // Rolled through: it flies on.
        if (this.time < p.rollUntil) { this.hurt(p, b.dmg, b.x - b.vx, b.y - b.vy, null); continue; }
        this.hurt(p, b.dmg, b.x - b.vx, b.y - b.vy, this.enemies.find((o) => o.id === b.src) ?? null);
        gone = true;
        break;
      }
      if (gone) { this.bolts.splice(this.bolts.indexOf(b), 1); this.events.push({ k: "boltx", x: round2(b.x), y: round2(b.y), c: BOLT_KINDS.indexOf(b.kind) }); }
    }
  }

  private stepTelegraphs() {
    for (const t of [...this.telegraphs]) {
      if (this.time < t.end || !this.telegraphs.includes(t)) continue;
      this.telegraphs.splice(this.telegraphs.indexOf(t), 1);
      if (t.shape === "portal") {
        const w = this.waves.get(t.room);
        if (w && !t.runner) w.pending = Math.max(0, w.pending - 1);
        const made = this.spawnEnemy(t.spawn!, t.x, t.y, t.room, t.elite, t.champion);
        if (t.poor) made.poor = true;
        if (t.room === ARENA.room && this.task?.kind === "might") { made.xp = 0; made.idle = false; made.hp = made.maxHp = Math.round(made.maxHp * (1 + TASK.tougher * (this.task.wave - 1))); }
        if (t.xp) made.xp = t.xp;
        if (t.runner) made.runner = { kind: t.runner, until: this.time + (t.runner === "bounty" ? BOUNTY.secs : THIEF_SECS) };
        continue;
      }
      const e = this.enemies.find((o) => o.id === t.src);
      // A circle that follows a player lands where they are; one that is shared or must be spread is judged by who is inside.
      const holder = t.follow ? this.players.get(t.follow) : undefined;
      if (holder) { t.x = holder.x; t.y = holder.y; }
      if (t.share || t.spread) {
        const inside = [...this.players.values()].filter((p) => this.inPlay(p) && Math.hypot(p.x - t.x, p.y - t.y) <= t.r);
        if (t.share) for (const p of inside) this.hurt(p, t.dmg / inside.length, t.x, t.y, e ?? null);
        else if (inside.length >= 2) for (const p of inside) this.hurt(p, t.dmg, t.x, t.y, e ?? null);
        this.events.push({ k: "boom", id: t.id });
        continue;
      }
      if (e && !t.follow && (t.open !== undefined || t.hop || t.dash || t.leap || t.fire || e.until <= t.end + 0.01)) {
        if (t.hop) moveCircle(this.floor, this.shut, e, Math.cos(t.a) * LUNGE.hop, Math.sin(t.a) * LUNGE.hop, this.bodyOf(e));
        // A leap lands in the middle of its circle (if nothing solid is there).
        if (t.leap && !touches(this.floor, this.shut, t.x, t.y, 0.3)) { e.x = t.x; e.y = t.y; this.events.push({ k: "leap", e: e.id, x: round2(t.x), y: round2(t.y) }); }
        if (t.dash) {
          e.state = "dash"; e.until = this.time + t.dash;
          e.vx = (Math.cos(t.a) * t.l) / t.dash; e.vy = (Math.sin(t.a) * t.l) / t.dash;
        } else { e.state = "rest"; e.until = this.time + (t.open ?? (t.hop ? 0.5 : 0.4)); }
      }
      if (e && t.fire) for (let i = 0; i < t.fire.n; i++) this.launchBolt(e, e.x, e.y, t.a + (i - (t.fire.n - 1) / 2) * t.fire.spread, t.fire.kind, t.dmg);
      if (t.aim) { this.events.push({ k: "boom", id: t.id }); continue; }
      // Judged against where each player last said they were: their own screen is what counts.
      for (const p of this.players.values()) {
        const dx = p.x - t.x, dy = p.y - t.y, d = Math.hypot(dx, dy);
        let hit = false;
        if (t.shape === "circle") hit = d <= t.r;
        else if (t.shape === "cone") hit = d <= t.r && (d < 0.3 || angDiff(Math.atan2(dy, dx), t.a) <= t.half);
        else {
          const along = dx * Math.cos(t.a) + dy * Math.sin(t.a), across = Math.abs(-dx * Math.sin(t.a) + dy * Math.cos(t.a));
          hit = along >= -0.2 && along <= t.l && across <= t.w / 2;
        }
        const landed = hit && this.hurt(p, t.dmg, t.shape === "circle" ? t.x : e?.x ?? t.x, t.shape === "circle" ? t.y : e?.y ?? t.y, e ?? null);
        if (landed && e && !e.boss && ENEMIES[e.type].slow) this.slow(p, SLOWED.by, SLOWED.secs);
        if (landed && t.ail) this.ail(p, t.ail, t.ailSecs ?? 1);
      }
      // An enemy's blast sets off barrels too.
      if (t.shape === "circle") for (const o of [...this.enemies]) if (this.isProp(o) && o.room === t.room && Math.hypot(o.x - t.x, o.y - t.y) <= t.r) this.popBarrel(o, null);
      if (t.pool) {
        const z = this.addZone("pool", t.x, t.y, t.r, BOSS.pools.dur, null);
        z.dmg = this.scaleDmg(BOSS.pools.tick);
      }
      this.events.push({ k: "boom", id: t.id });
    }
  }

  // ---------------------------------------------------------------- zones and traps

  private addZone(kind: ZoneKind, x: number, y: number, r: number, dur: number, owner: Player | null, extra: Partial<Zone> = {}): Zone {
    const z: Zone = { id: this.nextId++, kind, x, y, r, until: this.time + dur, ms0: this.nowMs, dur, owner: owner?.id ?? "", next: this.time + 0.5, left: 0, dmg: 0, ...extra };
    this.zones.push(z);
    this.events.push(this.zoneEvent(z));
    return z;
  }

  private zoneEvent(z: Zone) {
    return { k: "zone", id: z.id, kd: z.kind, x: round2(z.x), y: round2(z.y), r: z.r, ms0: z.ms0, dur: z.dur, f: z.follow, v: z.blood ? 1 : z.react ? 2 : undefined };
  }

  /** A trap or caltrops cripples what it catches: much slower for two seconds. Bosses shrug it off. */
  private cripple(e: Enemy) { if (!e.boss && !this.isProp(e)) e.st.crippleUntil = this.time + CRIPPLE.secs; }

  private removeTrap(t: Trap) {
    const i = this.traps.indexOf(t);
    if (i >= 0) this.traps.splice(i, 1);
    this.events.push({ k: "trapx", id: t.id });
  }

  private stepZones() {
    this.zones = this.zones.filter((z) => this.time < z.until);
    for (const z of this.zones) {
      const owner = this.players.get(z.owner);
      const inside = (o: { x: number; y: number }, extra = 0) => Math.hypot(o.x - z.x, o.y - z.y) <= z.r + extra;
      // Some zones move: with their owner, or crawling toward the nearest enemy.
      if (z.follow && owner) { z.x = owner.x; z.y = owner.y; }
      if (z.crawl) {
        const prey = this.nearest(z.x, z.y, 12, 1)[0];
        if (prey) { const d = Math.hypot(prey.x - z.x, prey.y - z.y), go = Math.min(d, POWER.livingEruption * TICK); if (d > 0.05) { z.x += ((prey.x - z.x) / d) * go; z.y += ((prey.y - z.y) / d) * go; } }
        if (this.time >= (z.moved ?? 0)) { z.moved = this.time + 0.2; this.events.push({ k: "zmove", id: z.id, x: round2(z.x), y: round2(z.y) }); }
      }
      if (z.kind === "aegis") {
        // Aegis pushes enemies out of its dome. A boss is too heavy.
        for (const e of this.enemies) {
          const dx = e.x - z.x, dy = e.y - z.y, d = Math.hypot(dx, dy);
          if (d >= z.r || this.fixed(e)) continue;
          const push = Math.min(z.r - d, 8 * TICK);
          // Sun Dome: each enemy the dome shoves is burned once.
          if (z.sun && owner && !z.burned!.has(e.id)) { z.burned!.add(e.id); this.timers.push({ at: this.time, run: () => this.hitEnemy(e, z.sun!, owner, 1, true) }); }
          moveCircle(this.floor, this.shut, e, (d > 0.01 ? dx / d : 1) * push, (d > 0.01 ? dy / d : 0) * push, this.bodyOf(e));
        }
        continue;
      }
      if (this.time < z.next) continue;
      if (z.kind === "sanctuary") {
        if (z.left <= 0 || !owner) continue;
        z.next += 1; z.left--;
        const times = z.times ?? 1;
        for (const p of this.players.values()) if (inside(p)) { this.heal(p, p.maxHp * SANCTUARY.heal * (z.healTimes ?? 1) * times, owner); if (z.ward && p.state === "alive") { p.taken = z.ward; p.takenUntil = this.time + 1.1; } }
        for (const e of [...this.enemies]) if (inside(e, ENEMIES[e.type].r)) { if (z.root) this.stun(e, POWER.thorns); if (z.pullIn) this.pull(e, z.x, z.y, POWER.sanctPull); if (z.dmg > 0) this.hitEnemy(e, z.dmg * times, owner); }
        this.events.push({ k: "pulse", id: z.id });
      } else if (z.kind === "caltrops") {
        z.next += 0.5;
        if (owner) for (const e of this.enemies) if (inside(e, ENEMIES[e.type].r)) { this.bleed(e, z.dmg, owner); if (!z.blood) this.cripple(e); if (z.venom && !e.st.poison.some((q) => q.until > this.time + 3)) this.envenom(e, owner); }
      } else if (z.kind === "venom" || z.kind === "balm") {
        // Poison on the ground (Viper Shot), or healing ground that slows enemies (Pilgrim's Path): twice a second.
        if (this.time < z.next) continue;
        z.next = this.time + 0.5;
        if (!owner) continue;
        if (z.kind === "venom") { for (const e of [...this.enemies]) if (inside(e, ENEMIES[e.type].r)) this.hitEnemy(e, z.dmg, owner, 2, true); }
        else { for (const o of this.players.values()) if (o.state === "alive" && inside(o)) this.heal(o, o.maxHp * CHARM.pilgrim.heal, owner); for (const e of this.enemies) if (inside(e, ENEMIES[e.type].r)) this.cripple(e); }
      } else if (z.kind === "lava") {
        z.next += 0.5;
        if (owner) for (const e of [...this.enemies]) if (inside(e, ENEMIES[e.type].r)) { this.burn(e, owner); if (z.cold) { this.chill(e); this.cripple(e); } this.hitEnemy(e, z.dmg, owner, 4, true); }
        // Hearthfire: the same lava warms friends who stand in it.
        if (z.warm) for (const p of this.players.values()) if (inside(p)) this.trickle(p, p.maxHp * z.warm * 0.5);
      } else if (z.kind === "pool") {
        z.next += 0.5;
        for (const p of this.players.values()) if (inside(p)) this.hurt(p, z.dmg, z.x, z.y);
      }
    }
    for (const t of [...this.traps]) {
      if (this.time >= t.until) { this.removeTrap(t); continue; }
      if (this.time < t.armed) continue;
      const owner = this.players.get(t.owner);
      if (t.turret) {
        // A clockwork trap does not snap shut: it shoots.
        if (!owner || this.time < (t.next ?? 0)) continue;
        t.next = this.time + POWER.turret.every;
        const mark = this.nearest(t.x, t.y, POWER.turret.reach, 1, (o) => !clearLine(this.floor, this.shut, t.x, t.y, o.x, o.y))[0];
        if (!mark) continue;
        const a = Math.atan2(mark.y - t.y, mark.x - t.x), sid = this.nextId++;
        this.launch({ id: sid, kind: "shot", owner: owner.id, x: t.x, y: t.y, vx: Math.cos(a) * ARROW.speed, vy: Math.sin(a) * ARROW.speed, left: POWER.turret.reach + 1, r: ARROW.r, dmg: CLASSES[owner.cls].power * POWER.turret.dmg * this.B(owner), hit: new Set(), pierce: 0, bounce: 0, chain: 0, split: false, ret: false, cast: sid });
        continue;
      }
      const e = this.enemies.find((o) => o.rival !== t.owner && Math.hypot(o.x - t.x, o.y - t.y) <= t.r + ENEMIES[o.type].r);
      if (!e || !owner) continue;
      if (owner.powers.has("snare")) this.stun(e, POWER.snare);
      const hard = this.A(owner) * (1 + RANK.power * (owner.ranks.traps ?? 0)) * (t.weak ?? 1);
      if (t.frost) this.freezeNow(e);
      else { this.bleed(e, (CLASSES[owner.cls].power * TRAPS.bleed * hard) / BLEED.time, owner); this.cripple(e); }
      // A trap gives its Ranger back a share of the hurt it does when it springs.
      const was = e.hp;
      this.hitEnemy(e, CLASSES[owner.cls].power * 0.5 * hard, owner, t.frost ? 5 : 3);
      // The hit it lands, and the bleed it starts (a Frost Trap has no bleed).
      this.heal(owner, (Math.max(0, was - Math.max(0, e.hp)) + (t.frost ? 0 : CLASSES[owner.cls].power * TRAPS.bleed * hard)) * TRAPS.leech, owner);
      if (owner.powers.has("mineTraps")) {
        // Powder Kegs: the trap goes up.
        for (const o of this.nearest(t.x, t.y, POWER.mineTraps.r, 99)) { this.burn(o, owner); this.hitEnemy(o, CLASSES[owner.cls].power * POWER.mineTraps.dmg * hard, owner, 4); }
        this.events.push({ k: "burst", x: round2(t.x), y: round2(t.y), r: POWER.mineTraps.r, c: 4 });
      }
      this.removeTrap(t);
    }
  }

  // ---------------------------------------------------------------- floors

  private nextFloor() {
    this.elevatorHeld = 0;
    // A floor finished under par pays everyone a little gold.
    const secs = Math.round(this.time - this.floorT0), par = parFor(this.floor), won = secs <= par;
    const bonus = won ? PAR.gold + PAR.goldPerFloor * this.tier : 0;
    if (won) { this.pars++; for (const p of this.players.values()) p.gold += bonus; }
    this.lastPar = { secs, par, won: won ? 1 : 0, gold: bonus };
    if (this.floorNo >= this.lastFloor) { this.over = "won"; return; }
    this.floorNo++;
    // Anyone still in the void comes up with the party.
    for (const p of this.players.values()) if (p.state === "void") { p.state = "alive"; p.void = null; }
    this.quest = null; this.questChosen = false; this.escort = null;
    // The oath and the wager are judged on reaching the floor they named.
    const trial = this.run.trial;
    if (trial && trial.kind !== "alchemy" && this.floorNo >= trial.until) this.endTrial(trial.kind === "oath" ? !trial.broken : !!this.lastPar?.won);
    // The test of faith ends on the floor it named: passed if nobody drank a health potion.
    const faith = this.run.faith;
    if (faith && this.floorNo >= faith.until) {
      this.run.faith = null;
      if (!faith.broken) {
        this.run.faithDone = true;
        for (const p of this.players.values()) { if (p.cls === "monk") { p.faith = true; this.recalc(p); } else p.gold += QUEST.faith.gold; }
        this.events.push({ k: "faith", won: 1 });
      }
    }
    this.floor = this.open ? openAsFloor(this.seed, this.floorNo, this.alt) : makeFloor(this.seed, this.floorNo);
    this.loadFloor([]);
    let slot = 0;
    for (const p of this.players.values()) {
      // Ghosts come back at the next floor: free for someone who only joined late or lost their connection,
      // at a price for someone who fell.
      if (p.state === "ghost" && p.conn && (!p.fell || this.payRevive(p))) { p.state = "alive"; p.fell = false; p.hp = Math.round(p.maxHp * GHOST_HP); }
      p.downs = 0; p.gotChest = false; p.gotBossChest = false; p.chan = null; p.cursed = false; p.shrineUsed = false; p.gotSecret = false; p.gotHidden = false; p.shield = 0;
      if (p.powers.has("selfRes")) p.selfRevive = true;
      this.place(p, slot++);
      this.restock(p);
    }
    this.dirty = true;
  }

  /** Reset everything that belongs to a floor. `cleared` rooms stay cleared (a run picked up from a save). */
  private loadFloor(cleared: number[]) {
    const f = this.floor;
    this.roomState = f.rooms.map((r) => (cleared.includes(r.id) ? 2 : 0));
    // The reward room stays shut until the boss in front of it is dead.
    this.sealed = !f.open && f.boss && f.bossChest && !cleared.includes(f.boss.room) ? f.bossChest.room : -1;
    // A locked secret chest: often behind a boss, now and then beside a floor's small chest.
    const lucky = rng32(mix(this.seed, 6161, this.floorNo))();
    this.secret = lucky < (f.bossChest ? SECRET_CHANCE.boss[this.level - 1] ?? 0.7 : f.chest ? SECRET_CHANCE.room : 0) ? this.secretSpot() : null;
    this.heraldOn = false;
    // A new floor: what works once a floor works again.
    for (const p of this.players.values()) p.standUsed = false;
    this.giantState = 0; this.giantPaid = false; this.giantHearts = [];
    this.task = null; this.taskDone = false; for (const p of this.players.values()) p.taskOut = false;
    this.rite = null; this.riteDone = false;
    this.drops = [];
    this.offers = f.shrine ? shrineOffers(rng32(mix(this.seed, 5151, this.floorNo)), this.floorNo) : [];
    if (this.sealed >= 0) this.roomState[this.sealed] = 3;
    // A doughnut room has a block in its middle: twists that need an open middle are left out of it.
    for (const room of f.rooms) if (room.hole && ["ring", "hold", "ward", "portals", "spikes"].includes(this.mods[room.id])) this.mods[room.id] = "";
    this.hiddenShut = f.hidden && !cleared.includes(f.hidden.room) ? f.hidden.room : -1;
    if (this.hiddenShut >= 0) this.roomState[this.hiddenShut] = 3;
    // The floor's clock starts on the server's next tick (0 until then, so a run picked up from a save starts it afresh).
    this.floorT0 = this.time; this.floorMs0 = 0;
    this.rng = rng32(mix(this.seed, 977, this.floorNo, cleared.length));
    // Fights nearest the entrance come first, so the first room of the run always has the gear chest.
    const fights = f.rooms.filter((r) => r.kind === "combat").sort((a, b) => a.depth - b.depth || a.id - b.id);
    const forkAt = f.fork ? (f.fork.map((id) => fights.findIndex((r) => r.id === id)) as [number, number]) : null;
    const plan = planFloor(rng32(mix(this.seed, 4242, this.floorNo)), fights.length, this.floorNo, { optional: fights.map((r) => r.links.length === 1), fork: forkAt }, rng32(mix(this.seed, 4343, this.floorNo)));
    this.rewards = f.rooms.map((r) => (r.kind === "boss" ? "boss" : ""));
    this.mods = f.rooms.map(() => "");
    fights.forEach((r, i) => { this.rewards[r.id] = plan[i].reward; this.mods[r.id] = plan[i].mod; });
    this.chests = [];
    this.modState.clear();
    this.forkShut.clear();
    // A fork taken before a save stays taken.
    if (f.fork) for (const [a, b] of [f.fork, [f.fork[1], f.fork[0]]]) if (cleared.includes(a) && !cleared.includes(b)) { this.forkShut.add(b); this.roomState[b] = 3; this.rewards[b] = ""; this.mods[b] = ""; }
    this.bolts = [];
    this.enemies = []; this.telegraphs = []; this.zones = []; this.traps = []; this.shots = []; this.timers = [];
    this.locked.clear(); this.waves.clear(); this.fields.clear(); this.history = [];
    this.refreshShut();
    this.placePacks();
    this.newFloor = true;
  }

  // ---------------------------------------------------------------- open floors

  /** Choose where this open floor's packs wait: one in each named place, the rest scattered, none near the way in. */
  private placePacks() {
    this.packs = [];
    const f = this.floor;
    if (!f.open) return;
    const r = rng32(mix(this.seed, 8282, this.floorNo));
    const steps = walkFrom(f.solid, Math.floor(f.spawn.x), Math.floor(f.spawn.y));
    // The floor's goal: captains to hunt in the caves, levers in the labyrinth, seals in the palace. On a boss floor the boss is the goal.
    const kind = GOAL_KIND[f.open.theme];
    this.goal = f.open.goals.length ? { kind, spots: f.open.goals.map((g) => ({ x: g.x, y: g.y, state: 0 })) } : null;
    this.liftFound = false; this.vaultDone = false;
    this.startHappenings();
    this.event = f.open.event ? { ...f.open.event, state: 0, wave: 0, held: 0, next: 0, hp: OPEN.event.crystalHp, burnAt: 0 } : null;
    const quiet = [f.shop, f.shrine, f.slots, f.quest, f.open.merchant ? { ...f.open.merchant, room: 0 } : null, f.open.mystic ? { ...f.open.mystic, room: 0 } : null, f.open.conjurer ? { ...f.open.conjurer, room: 0 } : null, f.open.giant ? { ...f.open.giant, room: 0 } : null, f.open.collector ? { x: f.open.collector.x, y: f.open.collector.y + 3, room: 0 } : null, f.open.royal ? { ...f.open.royal, room: 0 } : null, f.open.tasker ? { ...f.open.tasker, room: 0 } : null, ...f.open.wells.map((w) => ({ ...w, room: 0 })), ...f.open.jumps.filter((j): j is { x: number; y: number } => !!j).map((j) => ({ ...j, room: 0 })), f.open.event ? { ...f.open.event, room: 0 } : null, ...(kind === "seals" ? f.open.goals : [])].filter((o): o is { x: number; y: number; room: number } => !!o);
    const fits = (x: number, y: number) => steps[x + y * MAP_W] >= OPEN.fromStart && f.region[x + y * MAP_W] === 0 && Math.hypot(x + 0.5 - f.open!.gate.x, y + 0.5 - f.open!.gate.y) >= 10
      && quiet.every((q) => Math.hypot(q.x - x - 0.5, q.y - y - 0.5) >= OPEN.clearOf) && this.packs.every((p) => Math.hypot(p.x - x - 0.5, p.y - y - 0.5) >= OPEN.apartBy[f.open!.theme]);
    const add = (x: number, y: number) => this.packs.push({ id: this.packs.length, x: x + 0.5, y: y + 0.5, met: false });
    // A champion's vault: a champion and its pack, and a champion's chest when it falls.
    if (f.open.vault) this.packs.push({ id: this.packs.length, x: f.open.vault.x, y: f.open.vault.y, met: false, loot: "champion", vault: true });
    // A captain's pack stands on its goal place; a lever has a pack of its own guarding it.
    if (kind !== "seals") f.open.goals.forEach((g, i) => { this.packs.push({ id: this.packs.length, x: g.x, y: g.y, met: false, mark: kind === "hunt" ? i : undefined }); });
    for (const a of f.open.areas) if (a.kind !== "start" && fits(a.x, a.y)) add(a.x, a.y);
    for (let tries = 0; tries < 6000 && this.packs.length < OPEN.packs[f.open.theme]; tries++) {
      const x = int(r, 4, MAP_W - 5), y = int(r, 4, MAP_H - 5);
      // Room to stand: open floor all round.
      let clear = true;
      for (let oy = -1; oy <= 1 && clear; oy++) for (let ox = -1; ox <= 1; ox++) if (f.solid[x + ox + (y + oy) * MAP_W]) { clear = false; break; }
      if (clear && fits(x, y)) add(x, y);
    }
    // Some packs are led by an elite that leaves a chest: the ones deepest in, so they are worth the walk.
    const deep = [...this.packs].sort((a, b) => steps[Math.floor(b.x) + Math.floor(b.y) * MAP_W] - steps[Math.floor(a.x) + Math.floor(a.y) * MAP_W] || a.id - b.id);
    const plain = deep.filter((p) => !p.vault);
    // Now and then, a jackpot: one leader's gear chest holds only Legendary gear.
    if (r() < OPEN.jackpot) { const lucky = this.packs.find((pk) => pk.loot === "gear" && !pk.vault); if (lucky) lucky.jackpot = true; }
    // Some ordinary packs are of a kind.
    if (this.floorNo >= PACK_KIND.from) for (const pk of this.packs) if (!pk.vault && pk.mark === undefined && r() < PACK_KIND.chance) pk.kind = PACK_KIND.kinds[int(r, 0, PACK_KIND.kinds.length - 1)];
    OPEN.leaders.forEach((kind, i) => { const at = plain[Math.min(plain.length - 1, i * 3 + int(r, 0, 2))]; if (at && !at.loot) at.loot = kind; });
  }

  /** Put down the packs a player has come near. Their enemies stand idle until they notice someone. */
  private meetPacks() {
    const here = [...this.players.values()].filter((p) => this.inPlay(p));
    if (!here.length) return;
    for (const pack of this.packs) {
      if (pack.met || !here.some((p) => Math.hypot(p.x - pack.x, p.y - pack.y) <= OPEN.wake)) continue;
      pack.met = true;
      const F = this.foes, count = Math.max(2, Math.round(int(this.rng, OPEN.size[0], OPEN.size[1]) * COUNT_BY_PLAYERS[Math.max(1, this.partySize) - 1] * (pack.kind === "swarm" ? PACK_KIND.swarm : 1)));
      const made: Enemy[] = [], f = this.floor;
      const put = (type: EnemyType, elite?: EliteTrait[]) => {
        // Somewhere to stand near the pack's place: a few tries, then the place itself.
        let x = pack.x, y = pack.y;
        for (let i = 0; i < 8; i++) { const tx = pack.x + (this.rng() - 0.5) * 6, ty = pack.y + (this.rng() - 0.5) * 6; if (!touches(f, this.shut, tx, ty, 0.5) && clearLine(f, this.shut, pack.x, pack.y, tx, ty)) { x = tx; y = ty; break; } }
        const e = this.spawnEnemy(type, x, y, 0, elite);
        e.pack = pack.id; e.idle = true; e.state = "chase";
        // Some of those that hurt by touch go for the one you are escorting.
        if (this.escort && ENEMIES[type].touch && this.rng() < QUEST.escort.share) e.sieger = true;
        made.push(e);
        return e;
      };
      const leads = !!pack.loot || this.rng() < OPEN.elite;
      if (pack.mark !== undefined || pack.vault) {
        // A captain: one of the three this floor's lift waits for.
        const type = this.rng() < 0.5 ? F.charge : F.lunge, tx = pack.x, ty = pack.y;
        const head = this.spawnEnemy(type, tx, ty, 0, [ELITE_TRAITS[int(this.rng, 0, ELITE_TRAITS.length - 1)]], true);
        head.pack = pack.id; head.idle = true; head.state = "chase"; head.mark = pack.mark; head.loot = pack.loot;
        made.push(head);
      } else if (leads) { const lr = this.rng(); const head = put(lr < 0.34 ? F.charge : lr < 0.67 ? F.lunge : "leaper", [ELITE_TRAITS[int(this.rng, 0, ELITE_TRAITS.length - 1)]]); head.loot = pack.loot; }
      for (let i = leads || pack.mark !== undefined || pack.vault ? 1 : 0; i < count; i++) {
        const roll = this.rng();
        if (pack.kind === "stampede") put(F.charge);
        else if (pack.kind === "nest") put(roll < 0.65 ? F.cast : F.small);
        else if (pack.kind === "swarm") put(roll < 0.25 ? F.big : F.small);
        else if (this.rng() < EXTRA_SHARE) put(pick(this.rng, EXTRA_FOES[Math.min(3, this.level) - 1]));
        else if (roll < 0.36) put(F.lunge); else if (roll < 0.52) put(F.charge); else if (roll < 0.68) put(F.cast); else if (roll < 0.84) put(F.big); else { put(F.small); put(F.small); }
      }
      for (const e of made) e.xp = OPEN.xp / made.length;
    }
  }

  /** Has the developer console been used on this run? */
  devUsed = false;
  /**
   * The developer console: jump to a floor, put down a chest, and the like. For testing. Anyone in the room may use it;
   * the run is marked so.
   */
  dev(id: string, cmd: string, arg: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.devUsed = true;
    const say = (text: string) => void this.tell(id, { k: "shop", ok: 1, text });
    if (cmd === "floor") {
      const n = Math.floor(+arg);
      if (!(n >= 1 && n <= this.lastFloor)) return;
      this.floorNo = n; this.elevatorHeld = 0;
      this.quest = null; this.questChosen = false; this.escort = null;
      this.floor = this.open ? openAsFloor(this.seed, n, this.alt) : makeFloor(this.seed, n);
      this.loadFloor([]);
      let slot = 0;
      for (const o of this.players.values()) { if (o.state !== "alive") { o.state = "alive"; o.fell = false; } o.hp = o.maxHp; o.downs = 0; o.gotChest = false; o.gotBossChest = false; o.chan = null; o.cursed = false; o.shrineUsed = false; o.gotSecret = false; o.gotHidden = false; this.place(o, slot++); this.restock(o); }
      this.dirty = true;
    } else if (cmd === "chest") {
      const kinds: RewardKind[] = ["gear", "sigil", "gold", "mystery", "champion", "forge", "arms"];
      if (!kinds.includes(arg as RewardKind)) return;
      const chest = { id: this.nextId++, room: Math.max(0, roomAt(this.floor, p.x, p.y)), x: p.x + 1.2, y: p.y, kind: arg as RewardKind, opened: [] as string[] };
      this.chests.push(chest);
      this.events.push({ k: "chest", id: chest.id, x: round2(chest.x), y: round2(chest.y), kd: chest.kind });
    } else if (cmd === "gold") { p.gold += 500; }
    else if (cmd === "level") { this.gainXp(Math.max(1, xpNeed(this.partyLevel) - this.xp)); }
    else if (cmd === "heal") { for (const o of this.players.values()) if (o.state === "alive") { o.hp = o.maxHp; o.mana = this.manaOf(o); } }
    else if (cmd === "kill") { for (const e of [...this.enemies]) if (!e.asleep && !this.isProp(e) && Math.hypot(e.x - p.x, e.y - p.y) <= 14) this.killEnemy(e, p); }
    else if (cmd === "gate") { const g = this.floor.open?.gate ?? this.floor.elevator; this.liftFound = true; this.events.push({ k: "lift" }); this.teleport(p, g.x, g.y); }
    else if (cmd === "goal") { if (this.goal) this.goal.spots.forEach((_, i) => this.goalDone(i)); }
    else if (cmd === "at") { this.devGo(arg); }
    else if (cmd === "quake") { this.quake(); }
    else if (cmd === "haunt") { this.callHaunt(); }
    else if (cmd === "napper") { this.callNapper(); }
    else if (cmd === "charm" && p) { p.charm = true; }
    else if (cmd === "sorcerer" && p) { for (const o of this.players.values()) o.gold += SUMMONER.gold; const f0 = this.floor.open; if (f0) { f0.conjurer = { x: p.x + 2, y: p.y }; this.conjDone = false; this.conjure(id); } }
    else if (cmd === "void" && p) { this.toVoid(p); }
    else if (cmd === "scrolls") { for (const o of this.players.values()) o.scroll = true; this.dirty = true; }
    else if (cmd === "rite") { for (const o of this.players.values()) o.scroll = true; this.riteDone = false; this.riteAsk(); }
    else if (cmd === "task" && p) { const f0 = this.floor.open; if (f0) { f0.tasker ??= { x: p.x + 2, y: p.y }; this.taskDone = false; for (const o of this.players.values()) o.gold += TASK.gold; this.teleport(p, f0.tasker.x, f0.tasker.y + 1); this.taskStart(id, arg === "skill" ? "skill" : "might"); } }
    else if (cmd === "giant" && p) { const f0 = this.floor.open; if (f0) { f0.giant ??= { x: p.x + 2, y: p.y }; this.giantPaid = true; this.teleport(p, f0.giant.x, f0.giant.y + 1); this.tribute(id); } }
    else if (cmd === "pick") { p.pick = true; p.ore += 3; }
    else if (cmd === "warden") { const w = this.hap.warden; if (w) this.teleport(p, w.x + 6, w.y); else say("No guardian on this floor."); }
    else if (cmd === "spawn") {
      if (!(arg in ENEMIES) || ENEMIES[arg as EnemyType].prop) return;
      const e = this.spawnEnemy(arg as EnemyType, p.x + 4, p.y, Math.max(0, roomAt(this.floor, p.x, p.y)));
      e.pack = -200;
    } else if (cmd === "bosshp") {
      // Set the boss's health to a share of its full health, to see its later phases.
      for (const e of this.enemies) if (e.boss) e.hp = e.maxHp * Math.min(1, Math.max(0.01, Number(arg) || 0.3));
    } else return say("Unknown command.");
  }

  /** Put every player beside a place on an open floor. Used only by the developer's test start. */
  devGo(where: string) {
    const f = this.floor, o = where === "gate" ? f.open?.gate : where === "goal" ? f.open?.goals[0] : where === "shop" ? f.shop : where === "shrine" ? f.shrine : where === "slots" ? f.slots : where === "vault" ? f.open?.vault : where === "event" ? f.open?.event : where === "pool" ? f.open?.wells[0] : where === "vein" ? f.open?.veins[0] : where === "merchant" ? f.open?.merchant : where === "mystic" ? f.open?.mystic : where === "summoner" ? f.open?.conjurer : where === "giant" ? f.open?.giant : where === "collector" ? f.open?.collector : where === "royal" ? f.open?.royal : where === "tasker" ? f.open?.tasker : where === "acid" ? f.open?.pools[0] : where === "jump" ? f.open?.jumps.find((j) => !!j) : where === "quest" ? f.quest : null;
    if (!o) return;
    for (const [dx, dy] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [3, 0], [-3, 0]]) if (!touches(f, this.shut, o.x + dx, o.y + dy, 0.6)) { for (const p of this.players.values()) this.teleport(p, o.x + dx, o.y + dy); return; }
  }

  // ---- the floor's event

  private eventEvent() { const v = this.event; return v ? { k: "event", kind: v.kind, st: v.state, wave: v.wave, held: Math.floor(v.held), hp: Math.max(0, Math.round(v.hp)), lost: v.lost ? 1 : 0 } : { k: "event", kind: "", st: 0, wave: 0, held: 0, hp: 0, lost: 0 }; }

  /** Enemies for the event step out around its place, already hunting. */
  private eventGang(n: number, elite: boolean) {
    const v = this.event!, F = this.foes;
    for (let k = 0; k < n; k++) {
      let x = v.x, y = v.y;
      for (let t = 0; t < 10; t++) { const a = this.rng() * 6.283, d = 4 + this.rng() * 3, tx = v.x + Math.cos(a) * d, ty = v.y + Math.sin(a) * d; if (!touches(this.floor, this.shut, tx, ty, 0.6) && clearLine(this.floor, this.shut, v.x, v.y, tx, ty)) { x = tx; y = ty; break; } }
      const roll = this.rng(), lead = elite && k === 0;
      const e = this.spawnEnemy(lead ? (roll < 0.5 ? F.charge : F.lunge) : roll < 0.4 ? F.lunge : roll < 0.6 ? F.charge : roll < 0.8 ? F.cast : F.big, x, y, 0, lead ? [ELITE_TRAITS[int(this.rng, 0, ELITE_TRAITS.length - 1)]] : undefined);
      e.ev = true; e.pack = -100; e.xp = OPEN.xp / n; e.state = "rest"; e.until = this.time + 0.9;
      // Most of those sent against a crystal go for the crystal.
      if (v.kind === "crystal" && this.rng() < 0.65) e.sieger = true;
    }
  }

  /** Start the floor's event with the use key. True if there was one to start. */
  private eventUse(p: Player): boolean {
    const v = this.event;
    if (!v || v.state !== 0 || Math.hypot(v.x - p.x, v.y - p.y) > OPEN.goal.reach + (v.kind === "hold" ? OPEN.event.r : 0)) return false;
    v.state = 1; v.wave = 1; v.held = 0; v.next = this.time + OPEN.event.every;
    if (v.kind === "cursed") {
      // The cursed chest: rich gear now, and everyone takes more damage until the next floor.
      for (const o of this.players.values()) if (o.state !== "ghost") o.cursed = true;
      this.eventWon();
      return true;
    }
    const share = COUNT_BY_PLAYERS[Math.max(1, this.partySize) - 1], waves = v.kind === "challenge" || v.kind === "ring";
    if (v.kind === "horde") this.eventGang(Math.max(3, Math.round(HAP.horde.sizes[0] * share)), false);
    else this.eventGang(Math.max(3, Math.round((waves ? OPEN.event.wave : OPEN.event.gang) * share)), waves);
    this.events.push(this.eventEvent());
    return true;
  }

  private eventWon() {
    const v = this.event!;
    v.state = 2;
    const rich = v.kind === "challenge" || v.kind === "ring" || v.kind === "cursed" || v.kind === "horde";
    const chest = { id: this.nextId++, room: 0, x: v.x, y: v.y + 1.2, kind: (rich ? "gear" : "mystery") as RewardKind, opened: [] as string[], best: rich ? (2 as Rarity) : undefined, rich };
    this.chests.push(chest);
    this.events.push({ k: "chest", id: chest.id, x: round2(chest.x), y: round2(chest.y), kd: chest.kind });
    this.events.push(this.eventEvent());
    this.dirty = true;
  }

  /** One of a challenge's enemies has died: the next wave when the last of a wave falls, the chest after the last wave. */
  private eventKill(e: Enemy) {
    const v = this.event;
    if (!v || v.state !== 1 || (v.kind !== "challenge" && v.kind !== "ring" && v.kind !== "horde") || this.enemies.some((o) => o !== e && o.ev)) return;
    if (v.kind === "horde") {
      // Wave after wave, each bigger, against the clock.
      if (v.wave >= HAP.horde.sizes.length) return this.eventWon();
      v.wave++;
      this.eventGang(Math.max(3, Math.round(HAP.horde.sizes[v.wave - 1] * COUNT_BY_PLAYERS[Math.max(1, this.partySize) - 1])), v.wave === HAP.horde.sizes.length);
      return void this.events.push(this.eventEvent());
    }
    if (v.wave >= OPEN.event.waves) return this.eventWon();
    v.wave++;
    this.eventGang(Math.max(3, Math.round(OPEN.event.wave * COUNT_BY_PLAYERS[Math.max(1, this.partySize) - 1])), true);
    this.events.push(this.eventEvent());
  }

  /** A circle being held: the clock runs while a living player stands in it, and more enemies keep coming. */
  private stepEvent() {
    const v = this.event!;
    if (v.kind === "ring") {
      // Outside the ring of fire you burn.
      if (this.time >= v.burnAt) {
        v.burnAt = this.time + RING_BURN.every;
        for (const p of this.players.values()) { const d = Math.hypot(p.x - v.x, p.y - v.y); if (this.inPlay(p) && d > OPEN.event.ringR && d < OPEN.wake) this.hurt(p, this.scaleDmg(RING_BURN.dmg), p.x, p.y); }
      }
      return;
    }
    if (v.kind === "horde") {
      const was = Math.floor(v.held);
      v.held += TICK;
      if (v.held >= HAP.horde.secs) { v.state = 2; v.lost = true; this.dirty = true; return void this.events.push(this.eventEvent()); }
      if (Math.floor(v.held) !== was) this.events.push(this.eventEvent());
      return;
    }
    if (v.kind !== "hold" && v.kind !== "crystal") return;
    const before = Math.floor(v.held);
    if (v.kind === "crystal" || [...this.players.values()].some((p) => p.state === "alive" && Math.hypot(p.x - v.x, p.y - v.y) <= OPEN.event.r)) v.held += TICK;
    if (v.held >= (v.kind === "crystal" ? OPEN.event.guard : OPEN.event.hold)) return this.eventWon();
    if (Math.floor(v.held) !== before) this.events.push(this.eventEvent());
    if (this.time >= v.next && this.enemies.filter((o) => o.ev).length < 14) {
      v.next = this.time + OPEN.event.every;
      this.eventGang(Math.max(2, Math.round(OPEN.event.gang * COUNT_BY_PLAYERS[Math.max(1, this.partySize) - 1])), false);
    }
  }

  /** Drink from a pool: full health or mana and one potion of its kind. Once for each player at each pool. */
  private wellUse(p: Player): boolean {
    const wells = this.floor.open?.wells ?? [];
    const i = wells.findIndex((w) => Math.hypot(w.x - p.x, w.y - p.y) <= OPEN.goal.reach);
    if (i < 0) return false;
    const key = `${this.floorNo}:${i}`;
    if (p.wells.includes(key)) return void this.tell(p.id, { k: "shop", ok: 0, text: "You have already drunk here." }), true;
    p.wells.push(key);
    if (wells[i].kind === "hp") { p.hp = p.maxHp; p.potions = Math.min(POTION.max, p.potions + 1); }
    else { p.mana = this.manaOf(p); p.manaPots = Math.min(POTION.max, p.manaPots + 1); }
    this.events.push({ k: "well", id: p.id, i, x: round2(wells[i].x), y: round2(wells[i].y), kd: wells[i].kind });
    this.tell(p.id, { k: "wells", list: p.wells });
    return true;
  }

  /** Step on a jump point (the use key): to the one in the opposite corner. Not with enemies after you. */
  private jumpUse(p: Player): boolean {
    const jumps = this.floor.open?.jumps ?? [];
    const i = jumps.findIndex((j) => !!j && Math.hypot(j.x - p.x, j.y - p.y) <= OPEN.goal.reach);
    const to = i >= 0 ? jumps[3 - i] : null;
    if (!to) return false;
    if (this.locked.size || this.enemies.some((e) => !e.idle && !e.asleep && !this.isProp(e) && Math.hypot(e.x - p.x, e.y - p.y) <= OPEN.chase)) return void this.tell(p.id, { k: "shop", ok: 0, text: "Not while enemies are after you." }), true;
    this.events.push({ k: "recall", id: p.id, x: round2(p.x), y: round2(p.y), tx: round2(to.x), ty: round2(to.y) });
    this.teleport(p, to.x + 1.2, to.y);
    if (touches(this.floor, this.shut, p.x, p.y, 0.4)) this.teleport(p, to.x, to.y);
    return true;
  }

  /** One player hands gold to another. */
  giveGold(id: string, to: string, n: number) {
    const p = this.players.get(id), o = this.players.get(to);
    n = Math.floor(n);
    if (!p || !o || p === o || p.state === "ghost" || !(n > 0) || n > p.gold) return;
    p.gold -= n; o.gold += n;
    this.tell(id, { k: "shop", ok: 1, text: `You gave ${o.name} ${n} gold.` });
    this.tell(to, { k: "shop", ok: 1, text: `${p.name} gave you ${n} gold.` });
    this.dirty = true;
  }

  /** Hand one of your potions ("hp" or "mp") to another player, if they have room for it. */
  givePotion(id: string, to: string, kind: string) {
    const p = this.players.get(id), o = this.players.get(to);
    if (!p || !o || p === o || p.state === "ghost") return;
    const mana = kind === "mp", word = mana ? "mana" : "health";
    if ((mana ? p.manaPots : p.potions) < 1) return;
    if ((mana ? o.manaPots : o.potions) >= POTION.max) return void this.tell(id, { k: "shop", ok: 0, text: `${o.name} cannot carry another ${word} potion.` });
    if (mana) { p.manaPots--; o.manaPots++; } else { p.potions--; o.potions++; }
    this.tell(id, { k: "shop", ok: 1, text: `You gave ${o.name} a ${word} potion.` });
    this.tell(to, { k: "shop", ok: 1, text: `${p.name} gave you a ${word} potion.` });
    this.dirty = true;
  }

  // ---- things that happen by themselves (see HAP)

  /** What is under way on this floor: the guardian's place and whether it is gone; when the tower next shakes; when the Haunt comes; mining. */
  hap = { warden: null as { x: number; y: number } | null, wardenMet: false, wardenGone: false, quakeAt: Infinity, quakeEnd: 0, quakeNext: 0, hauntAt: Infinity, napperAt: Infinity, poolAt: 0 };
  /** Whether the Voidnapper has come in this run. It comes at most once. */
  napped = false;
  mining: { i: number; by: string; left: number; next: number } | null = null;
  veinsDone: number[] = [];
  get oreValue() { return HAP.vein.value + HAP.vein.valuePerTier * this.tier; }
  /** Enemies that do not sleep or give up, however far the party goes: an event's, a miner's, the Haunt. */
  private stirred(e: Enemy) { return e.room === ARENA.room || !!e.sorc || (!!e.ev && this.event?.state === 1) || (!!e.mob && !!this.mining) || !!e.haunt || !!e.napper; }

  private startHappenings() {
    const f = this.floor, r = rng32(mix(this.seed, 9494, this.floorNo));
    this.mining = null; this.veinsDone = [];
    this.hap = { warden: null, wardenMet: false, wardenGone: false, quakeAt: Infinity, quakeEnd: 0, quakeNext: 0, hauntAt: Infinity, napperAt: Infinity, poolAt: 0 };
    if (!f.open) return;
    const span = (a: number[]) => a[0] + r() * (a[1] - a[0]);
    if (!f.boss && r() < HAP.guardian.chance) {
      // Somewhere well away from the way in.
      const steps = walkFrom(f.solid, Math.floor(f.spawn.x), Math.floor(f.spawn.y));
      for (let tries = 0; tries < 300 && !this.hap.warden; tries++) {
        const x = int(r, 6, MAP_W - 7), y = int(r, 6, MAP_H - 7);
        if (steps[x + y * MAP_W] >= 50 && f.region[x + y * MAP_W] === 0 && !touches(f, this.shut, x + 0.5, y + 0.5, 1)) this.hap.warden = { x: x + 0.5, y: y + 0.5 };
      }
    }
    if (r() < HAP.quake.chance) this.hap.quakeAt = this.time + span(HAP.quake.first);
    if (!f.boss && this.floorNo >= 2 && r() < HAP.haunt.chance) this.hap.hauntAt = this.time + span(HAP.haunt.after);
    if (!f.boss && !this.napped && r() < HAP.napper.chance) this.hap.napperAt = this.time + span(HAP.napper.after);
  }

  /** Rocks fall round every player. */
  private quake() {
    // The shaking starts for everyone; the rocks come in waves for as long as it lasts (see stepHappenings).
    this.events.push({ k: "quake", secs: HAP.quake.secs });
    this.hap.quakeEnd = this.time + HAP.quake.secs; this.hap.quakeNext = this.time + 0.4;
  }
  /** One wave of a quake's rocks: one close to each player, the rest scattered round them. */
  private quakeRocks() {
    const Q = HAP.quake;
    for (const p of this.players.values()) {
      if (!this.inPlay(p)) continue;
      for (let i = 0; i < Q.rocks; i++) {
        const a = this.rng() * 6.283, d = i === 0 ? this.rng() * Q.near : 2 + this.rng() * Q.spread;
        const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
        if (blocked(this.floor, this.shut, x, y)) continue;
        this.telegraphs.push(this.newTelegraph({ shape: "circle", x, y, r: Q.r, dur: Q.warn + i * 0.25, dmg: this.scaleDmg(Q.dmg), src: -1, rock: true, room: Math.max(0, roomAt(this.floor, x, y)) }));
      }
    }
  }

  /** The Haunt steps out of the dark, some way from one of the party. */
  /** Warriors of light called down by a Holy Company: each seeks the nearest enemy and strikes it. */
  spirits: { x: number; y: number; owner: string; until: number; next: number; dmg: number }[] = [];
  private stepSpirits() {
    this.spirits = this.spirits.filter((s) => this.time < s.until);
    const W = CHARM.warriors;
    for (const s of this.spirits) {
      const by = this.players.get(s.owner), e = this.nearest(s.x, s.y, W.seek, 1)[0];
      if (!by) continue;
      // With nothing to fight, it walks back to whoever called it.
      const to = e ?? by, d = Math.hypot(to.x - s.x, to.y - s.y), keep = e ? W.reach : 1.6;
      if (d > keep) { const go = Math.min(d - keep + 0.1, W.speed * TICK); s.x += ((to.x - s.x) / d) * go; s.y += ((to.y - s.y) / d) * go; }
      else if (e && this.time >= s.next) { s.next = this.time + W.every; this.hitEnemy(e, s.dmg, by, 7); }
    }
  }
  /** A Ranger starts or stops drawing a Focus Shot (the browser says so): Arrow Dance needs to know. */
  drawing(id: string, on: boolean) {
    const p = this.players.get(id);
    if (p && p.state === "alive") p.drawUntil = on ? this.time + CHARM.dance.most : 0;
  }
  /** Whether the Summoner has been paid in this run. He comes once. */
  /** The question put to the party when the first level's boss dies with a scroll in every hand: who has said yes so far. Null when it is not being asked. */
  rite: { yes: string[] } | null = null;
  private riteEvent() { return { k: "hap", t: "rite", on: this.rite ? 1 : 0, yes: this.rite?.yes ?? [], n: [...this.players.values()].filter((p) => p.conn && p.state !== "ghost").length }; }
  /** Buy a Transmigrate Scroll from the Collector: one each. */
  private buyScroll(p: Player) {
    const at = this.floor.open?.collector;
    if (!at || p.state !== "alive" || Math.hypot(p.x - at.x, p.y - at.y) > COLLECTOR.reach) return;
    const no = (text: string) => void this.tell(p.id, { k: "shop", ok: 0, text });
    if (p.scroll) return no("You already hold a scroll.");
    if (p.gold < COLLECTOR.gold) return no("Not enough gold.");
    p.gold -= COLLECTOR.gold; p.scroll = true;
    this.tell(p.id, { k: "loot", text: "a Transmigrate Scroll" });
    const all = [...this.players.values()].filter((o) => o.conn);
    this.events.push({ k: "hap", t: "scroll", id: p.id, have: all.filter((o) => o.scroll).length, of: all.length });
    this.dirty = true;
  }
  /** The question has been answered on this floor: it is not asked twice. */
  riteDone = false;
  /** Everyone is on the lift on the first level's last floor: if every player in the run holds a scroll, ask them all. */
  private riteAsk() {
    const all = [...this.players.values()].filter((p) => p.conn && p.state !== "ghost");
    if (this.alt || this.riteDone || this.rite || !all.length || all.some((p) => !p.scroll)) return;
    this.rite = { yes: [] };
    this.events.push(this.riteEvent());
  }
  /** A player's answer. Every yes: the scrolls burn and the second level will be islands. Any no: nothing changes. */
  riteVote(id: string, yes: boolean) {
    const p = this.players.get(id);
    if (!this.rite || !p || !p.scroll) return;
    if (!yes) { this.rite = null; this.riteDone = true; this.events.push({ k: "hap", t: "riteNo", id }, this.riteEvent()); return; }
    if (!this.rite.yes.includes(id)) this.rite.yes.push(id);
    const all = [...this.players.values()].filter((o) => o.conn && o.state !== "ghost");
    if (all.every((o) => this.rite!.yes.includes(o.id))) {
      this.rite = null; this.alt = true; this.riteDone = true;
      for (const o of this.players.values()) o.scroll = false;
      this.events.push({ k: "hap", t: "riteYes" });
      this.dirty = true;
    }
    this.events.push(this.riteEvent());
  }
  /**
   * The Task Master's test, while one runs. `state`: 0 getting ready, 1 on, 2 over and about to send everyone back.
   * Might: `wave` is the wave now on the sand (0 before the first), `cleared` how many are beaten, `next` when the next comes.
   * Skill: `fighters` are those who went in.
   */
  task: { kind: TaskKind; state: 0 | 1 | 2; wave: number; cleared: number; next: number; fighters: string[]; seen: EnemyType[]; winner?: string } | null = null;
  /** The Task Master has set his test on this floor already. */
  taskDone = false;
  private get tasker() { return !this.taskDone && this.floor.open?.tasker ? this.floor.open.tasker : null; }
  private taskEvent() { const k = this.task; return { k: "hap", t: "task", done: this.taskDone ? 1 : 0, kind: k?.kind ?? "", s: k?.state ?? -1, wave: k?.wave ?? 0, cleared: k?.cleared ?? 0, out: [...this.players.values()].filter((p) => p.taskOut).map((p) => p.id) }; }
  /** The kinds of enemy a Test of Might draws on, in the order they join in: this level's own, then the tower's odd ones. */
  private get mightKinds(): EnemyType[] { const F = this.foes; return [F.small, F.lunge, "bomber", F.big, "archer", F.charge, "leaper", "spitter", F.cast, "burster", "seer", "lancer"]; }
  /** Pay the Task Master and take his test. Might: the whole party. Skill: every player still standing, each for themselves. */
  taskStart(id: string, kind: TaskKind) {
    const p = this.players.get(id), at = this.tasker;
    if (!p || p.state !== "alive" || !at || this.task || this.giantState === 1 || this.locked.size || Math.hypot(p.x - at.x, p.y - at.y) > TASK.reach) return;
    const no = (text: string) => void this.tell(id, { k: "shop", ok: 0, text });
    if ([...this.players.values()].some((o) => inArena(o.x))) return no("The colosseum is in use.");
    const party = [...this.players.values()].filter((o) => o.conn), price = TASK.gold * party.length;
    const fighters = party.filter((o) => o.state === "alive");
    if (kind === "skill" && fighters.length < 2) return no("A Test of Skill needs two or more players.");
    if (party.reduce((sum, o) => sum + o.gold, 0) < price) return no(`The party needs ${price} gold between you.`);
    let owed = price;
    [...party].sort((a, b) => a.gold - b.gold).forEach((o, i) => { const share = Math.min(o.gold, Math.ceil(owed / (party.length - i))); o.gold -= share; owed -= share; });
    this.taskDone = true;
    this.task = { kind, state: 0, wave: 0, cleared: 0, next: this.time + TASK.ready, fighters: fighters.map((o) => o.id), seen: [] };
    fighters.forEach((o, i) => {
      this.stopChannel(o); o.taskOut = false;
      if (kind === "skill") {
        // A ring of fighters, each as far from the next as the sand allows, whole and unhurt, and nobody struck before the word.
        const a = (i / fighters.length) * 2 * Math.PI - Math.PI / 2;
        this.teleport(o, ARENA.x + Math.cos(a) * (ARENA.r - 3), ARENA.y + Math.sin(a) * (ARENA.r - 3));
        o.hp = o.maxHp; o.mana = this.manaOf(o); o.invulnUntil = this.time + TASK.ready;
        const e = this.spawnEnemy("rival", o.x, o.y, ARENA.room); e.rival = o.id; e.idle = false; e.xp = 0; e.poor = true;
      } else this.teleport(o, ARENA.x + (i - (fighters.length - 1) / 2) * 1.6, ARENA.y + 2);
    });
    this.events.push(this.taskEvent(), { k: "hap", t: "taskGo", kind, gold: price });
    this.dirty = true;
  }
  /** Fallen in a test: out of it, unhurt by anything more, and unable to act until it ends. */
  private taskFall(p: Player) {
    p.hp = 1; p.taskOut = true;
    this.stopChannel(p);
    p.poisonUntil = 0; p.bleedUntil = 0; p.stunUntil = 0; p.rootUntil = 0; p.silenceUntil = 0;
    const e = this.enemies.find((o) => o.rival === p.id);
    if (e) this.enemies.splice(this.enemies.indexOf(e), 1);
    this.events.push({ k: "hap", t: "out", id: p.id, kind: this.task?.kind }, this.taskEvent());
  }
  /** The next wave of a Test of Might comes out of the sand all round the party. */
  private taskWave() {
    const k = this.task!, kinds = this.mightKinds;
    k.wave++; k.state = 1;
    const known = kinds.slice(0, Math.min(kinds.length, 1 + Math.floor(k.wave / TASK.newEvery)));
    const fresh = known.filter((t) => !k.seen.includes(t));
    k.seen = known;
    const count = Math.max(2, Math.round((TASK.first + k.wave * TASK.more) * COUNT_BY_PLAYERS[Math.max(1, this.partySize) - 1]));
    const turn = this.rng() * 6.283;
    for (let i = 0; i < count; i++) {
      const a = turn + (i / count) * 2 * Math.PI, d = ARENA.r - 2 - (i % 2) * 2.5;
      // A kind new this wave is sure to show itself; the rest are drawn from all that have come so far.
      const type = i < fresh.length && k.wave > 1 ? fresh[i] : pick(this.rng, known);
      this.telegraphs.push(this.newTelegraph({ shape: "portal", x: ARENA.x + Math.cos(a) * d, y: ARENA.y + Math.sin(a) * d, r: 0.6, dur: TASK.warn, spawn: type, room: ARENA.room, poor: true }));
    }
    this.events.push({ k: "hap", t: "wave", n: k.wave, fresh: fresh.length && k.wave > 1 ? 1 : 0 }, this.taskEvent());
  }
  /** The test, each tick: stand-ins follow their players, waves come and are counted, and the end is called. */
  private stepTask() {
    const k = this.task;
    if (!k) return;
    const inside = [...this.players.values()].filter((p) => k.fighters.includes(p.id));
    // Whoever leaves the game is out of the test.
    for (const p of inside) if (!p.conn && !p.taskOut) this.taskFall(p);
    const left = inside.filter((p) => !p.taskOut);
    if (k.state === 2) { if (this.time >= k.next) this.taskEnd(); return; }
    if (k.kind === "skill") {
      for (const e of this.enemies) if (e.rival) { const p = this.players.get(e.rival); if (p) { e.x = p.x; e.y = p.y; e.hp = e.maxHp; e.state = "rest"; e.until = this.time + 1; } }
      if (k.state === 0 && this.time >= k.next) { k.state = 1; this.events.push({ k: "hap", t: "fight" }, this.taskEvent()); }
      if (left.length <= 1) {
        k.state = 2; k.next = this.time + TASK.after; k.winner = left[0]?.id;
        if (left[0]) { for (const p of this.players.values()) p.crown = false; left[0].crown = true; left[0].invulnUntil = this.time + TASK.after + 1; }
        this.events.push({ k: "hap", t: "champion", id: k.winner ?? "" }, this.taskEvent());
      }
      return;
    }
    if (!left.length) { k.state = 2; k.next = this.time + 1.5; this.events.push(this.taskEvent()); return; }
    const busy = this.enemies.some((e) => e.room === ARENA.room) || this.telegraphs.some((t) => t.room === ARENA.room && t.shape === "portal");
    if (k.state === 1 && !busy) { k.cleared = k.wave; k.state = 0; k.next = this.time + TASK.rest; this.events.push({ k: "hap", t: "waveDone", n: k.cleared, gold: k.cleared * TASK.prize }, this.taskEvent()); }
    else if (k.state === 0 && this.time >= k.next) this.taskWave();
  }
  /** The test is over: everyone who went in is whole enough to go on, back beside the Task Master, and paid. */
  private taskEnd() {
    const k = this.task!, at = this.floor.open?.tasker ?? this.floor.spawn;
    for (const e of [...this.enemies]) if (e.room === ARENA.room) { this.cancelTelegraphs(e); this.enemies.splice(this.enemies.indexOf(e), 1); if (!e.rival) this.events.push({ k: "die", e: e.id, x: round2(e.x), y: round2(e.y), ty: ENEMY_TYPES.indexOf(e.type), fled: 1 }); }
    for (const t of [...this.telegraphs]) if (t.room === ARENA.room) { this.telegraphs.splice(this.telegraphs.indexOf(t), 1); this.events.push({ k: "tgx", id: t.id }); }
    const gold = k.kind === "might" ? k.cleared * TASK.prize : 0;
    [...this.players.values()].forEach((p, i) => {
      if (!k.fighters.includes(p.id)) return;
      p.taskOut = false;
      p.hp = k.kind === "skill" ? p.maxHp : Math.max(p.hp, Math.round(p.maxHp * TASK.backHp));
      p.gold += gold;
      const a = (i * Math.PI) / 2;
      let x = at.x + Math.cos(a) * 1.3, y = at.y + 0.6 + Math.sin(a) * 1.3;
      if (touches(this.floor, this.shut, x, y, 0.4)) { x = at.x; y = at.y + 1; }
      if (touches(this.floor, this.shut, x, y, 0.3)) { x = at.x; y = at.y; }
      this.stopChannel(p);
      this.teleport(p, x, y); p.invulnUntil = this.time + 2.5;
    });
    this.task = null;
    this.events.push({ k: "hap", t: "taskEnd", kind: k.kind, waves: k.cleared, gold, id: k.winner ?? "" }, this.taskEvent());
    this.dirty = true;
  }
  /** The Giant's Shrine on this floor: 0 waiting for its tribute, 1 the fight is on, 2 the Giant is dead and the portal is open. */
  giantState: 0 | 1 | 2 = 0;
  /** Paid for on this floor already (a run picked up again after the fight had started goes in free). */
  giantPaid = false;
  /** Hearts lying in the colosseum. */
  giantHearts: { id: number; x: number; y: number }[] = [];
  /** Where the Giant's Shrine stands on this floor, if it has one. */
  private get giantShrine() { return this.floor.open?.giant ?? null; }
  /** What browsers need to draw the shrine, the hearts and the portal. */
  private giantEvent() { return { k: "hap", t: "giant", s: this.giantState, paid: this.giantPaid ? 1 : 0, hearts: this.giantHearts.map((h) => [h.id, round2(h.x), round2(h.y)]) }; }
  /**
   * F at the Giant's Shrine or at the portal. At the shrine: pay the tribute (GIANT.gold from every player, shared as
   * evenly as the purses allow) and the whole party is taken to the colosseum; once the fight is on, it takes a
   * latecomer in, and after it only someone whose heart still lies on the sand. At the portal, once the Giant is dead: back to the shrine.
   */
  tribute(id: string) {
    const p = this.players.get(id), at = this.giantShrine;
    if (!p || p.state !== "alive" || !at || this.task) return;
    const n = [...this.players.keys()].indexOf(id);
    if (inArena(p.x)) {
      if (this.giantState !== 2 || Math.hypot(p.x - ARENA.x, p.y - ARENA.y) > GIANT.portal) return;
      const a = (n * Math.PI) / 2;
      let x = at.x + Math.cos(a) * 1.3, y = at.y + 0.6 + Math.sin(a) * 1.3;
      if (touches(this.floor, this.shut, x, y, 0.4)) { x = at.x; y = at.y + 1; }
      if (touches(this.floor, this.shut, x, y, 0.3)) { x = at.x; y = at.y; }
      this.stopChannel(p);
      this.teleport(p, x, y); p.invulnUntil = this.time + 2.5;
      this.events.push({ k: "hap", t: "back", id: p.id, x: round2(x), y: round2(y) });
      return;
    }
    if (Math.hypot(p.x - at.x, p.y - at.y) > GIANT.reach) return;
    const into = (o: Player, i: number) => { this.stopChannel(o); this.teleport(o, ARENA.x + (i - (this.players.size - 1) / 2) * 1.6, ARENA.y + ARENA.r - 3); };
    // The fight is on, or won: whoever was left behind may follow.
    if (this.giantState === 1 || (this.giantState === 2 && this.giantHearts.length && p.heartFloor !== this.floorNo)) return void into(p, n);
    if ([...this.players.values()].some((o) => inArena(o.x))) return;
    if (this.giantState !== 0) return;
    if (this.locked.size) return;
    const party = [...this.players.values()].filter((o) => o.conn), price = GIANT.gold * party.length;
    if (!this.giantPaid) {
      if (party.reduce((sum, o) => sum + o.gold, 0) < price) return void this.tell(id, { k: "shop", ok: 0, text: `The party needs ${price} gold between you.` });
      let owed = price;
      [...party].sort((a, b) => a.gold - b.gold).forEach((o, i) => { const share = Math.min(o.gold, Math.ceil(owed / (party.length - i))); o.gold -= share; owed -= share; });
    }
    this.giantPaid = true; this.giantState = 1; this.giantHearts = [];
    // Everyone goes, the fallen too: nobody is left where no one can reach them.
    [...this.players.values()].forEach((o, i) => { if (o.state !== "void" && o.conn) into(o, i); });
    const e = this.spawnEnemy("giant", ARENA.x, ARENA.y - 4, ARENA.room);
    e.idle = false; e.boss!.next = this.time + 3;
    // Harder on each level of the tower.
    e.hard = 1 + GIANT.harder * (this.level - 1); e.hp = e.maxHp = Math.round(e.maxHp * e.hard);
    this.events.push(this.giantEvent());
    this.dirty = true;
  }
  /** The Giant is dead: a heart for every player in the run, and the way back opens in the middle of the sand. */
  private giantFell(e: Enemy) {
    this.giantState = 2;
    for (const p of this.players.values()) if (p.state !== "ghost") { p.gold += GIANT.prize; this.tell(p.id, { k: "loot", text: `${GIANT.prize} gold for the Giant` }); }
    const n = [...this.players.values()].filter((p) => p.state !== "ghost").length || 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI + 0.6;
      let x = e.x + Math.cos(a) * 1.8, y = e.y + Math.sin(a) * 1.8;
      // Never in the wall, never on the portal.
      const d = Math.hypot(x - ARENA.x, y - ARENA.y), most = ARENA.r - 1.5, least = GIANT.portal + 1.2;
      if (d > most) { x = ARENA.x + ((x - ARENA.x) * most) / d; y = ARENA.y + ((y - ARENA.y) * most) / d; }
      else if (d < least) { const b = d < 0.01 ? a : Math.atan2(y - ARENA.y, x - ARENA.x); x = ARENA.x + Math.cos(b) * least; y = ARENA.y + Math.sin(b) * least; }
      this.giantHearts.push({ id: this.nextId++, x, y });
    }
    this.events.push(this.giantEvent());
    this.dirty = true;
  }
  /** Walk over a Giant's Heart to eat it: one for each player on a floor. */
  private stepGiant() {
    if (this.giantState !== 2 || !this.giantHearts.length) return;
    for (const p of this.players.values()) {
      if (!this.inPlay(p) || !inArena(p.x) || p.heartFloor === this.floorNo) continue;
      const h = this.giantHearts.find((o) => Math.hypot(o.x - p.x, o.y - p.y) <= GIANT.take);
      if (!h) continue;
      this.giantHearts.splice(this.giantHearts.indexOf(h), 1);
      const mana = this.manaOf(p);
      p.hearts = (p.hearts ?? 0) + 1; p.heartFloor = this.floorNo;
      this.recalc(p);
      // The new mana comes full, as the new health does.
      p.mana = Math.min(this.manaOf(p), p.mana + this.manaOf(p) - mana);
      this.events.push({ k: "hap", t: "heart", id: p.id, n: p.hearts, x: round2(p.x), y: round2(p.y) }, this.giantEvent());
      this.tell(p.id, { k: "loot", text: "Giant's Heart: +50% max health and mana" });
      this.dirty = true;
    }
  }
  conjDone = false;
  /** Whether the Summoner stands on this floor, still waiting to be paid. */
  private get summoner() { return !this.conjDone && this.floor.open?.conjurer ? this.floor.open.conjurer : null; }
  /** Pay the Summoner: gold from every purse, shared as evenly as the purses allow, and the Mad Sorcerer comes. */
  conjure(id: string) {
    const p = this.players.get(id), at = this.summoner;
    if (!p || p.state !== "alive" || !at || Math.hypot(p.x - at.x, p.y - at.y) > SUMMONER.reach) return;
    const party = [...this.players.values()].filter((o) => o.conn), price = SUMMONER.gold * party.length;
    if (party.reduce((n, o) => n + o.gold, 0) < price) return void this.tell(id, { k: "shop", ok: 0, text: `The party needs ${price} gold between you.` });
    // Even shares first; whoever cannot pay theirs, the others cover.
    let owed = price;
    [...party].sort((a, b) => a.gold - b.gold).forEach((o, i) => { const share = Math.min(o.gold, Math.ceil(owed / (party.length - i))); o.gold -= share; owed -= share; });
    this.conjDone = true;
    const e = this.spawnEnemy("seer", at.x, at.y, 0, undefined, true);
    e.sorc = true; e.hp = e.maxHp = e.maxHp * SUMMONER.hp; e.idle = false; e.state = "chase"; e.sorcNext = this.time + 2; e.xp = OPEN.xp * 3;
    this.events.push({ k: "hap", t: "sorcerer", x: round2(at.x), y: round2(at.y), gold: price });
    this.dirty = true;
  }
  /** The Mad Sorcerer: every few seconds a ring of shards, and every other time he is somewhere else first. */
  private stepSorcerer() {
    const e = this.enemies.find((o) => o.sorc);
    if (!e || this.time < (e.sorcNext ?? 0)) return;
    e.sorcNext = this.time + SUMMONER.nova; e.sorcN = (e.sorcN ?? 0) + 1;
    const here = [...this.players.values()].filter((p) => this.inPlay(p));
    if (e.sorcN % 2 === 0 && here.length) {
      const near = here[int(this.rng, 0, here.length - 1)];
      for (let tries = 0; tries < 30; tries++) {
        const a = this.rng() * 6.283, x = near.x + Math.cos(a) * SUMMONER.hop, y = near.y + Math.sin(a) * SUMMONER.hop;
        if (touches(this.floor, this.shut, x, y, 0.6) || roomAt(this.floor, x, y) !== 0) continue;
        this.events.push({ k: "burst", x: round2(e.x), y: round2(e.y), r: 1.5, c: 6 });
        e.x = x; e.y = y;
        this.events.push({ k: "burst", x: round2(x), y: round2(y), r: 1.5, c: 6 });
        break;
      }
    }
    const turn = this.rng() * 6.283;
    for (let i = 0; i < SUMMONER.bolts; i++) this.launchBolt(e, e.x, e.y, turn + (i * 2 * Math.PI) / SUMMONER.bolts, "shard", this.scaleDmg(SUMMONER.dmg));
  }
  /** The Voidnapper comes for one player, from out of sight. False if there was nowhere for it to stand. */
  private callNapper() {
    const here = [...this.players.values()].filter((p) => this.inPlay(p));
    if (!here.length || this.locked.size || this.enemies.some((e) => e.napper)) return false;
    const prey = here[int(this.rng, 0, here.length - 1)], N = HAP.napper;
    for (let tries = 0; tries < 80; tries++) {
      const a = this.rng() * 6.283, d = N.from[0] + this.rng() * (N.from[1] - N.from[0]);
      const x = prey.x + Math.cos(a) * d, y = prey.y + Math.sin(a) * d;
      if (touches(this.floor, this.shut, x, y, 1) || roomAt(this.floor, x, y) !== 0) continue;
      const e = this.spawnEnemy("napper", x, y, 0);
      e.napper = { target: prey.id, held: false, t0: this.time, a: 0 }; e.state = "chase"; e.idle = false; e.xp = OPEN.xp * 3;
      this.napped = true;
      this.events.push({ k: "hap", t: "napper" });
      return true;
    }
    return false;
  }
  /** The Voidnapper leaves without a fight: it melts away. */
  private napperGone(e: Enemy) {
    const i = this.enemies.indexOf(e);
    if (i >= 0) this.enemies.splice(i, 1);
    this.events.push({ k: "die", e: e.id, x: round2(e.x), y: round2(e.y), ty: ENEMY_TYPES.indexOf(e.type), fled: 1 });
  }
  /** One step of the Voidnapper: run its prey down, seize them, drag them off, and at the end of the count take them to the void. */
  private stepNapper(e: Enemy) {
    const n = e.napper!, N = HAP.napper;
    let prey = this.players.get(n.target);
    if (!n.held) {
      if (this.time - n.t0 >= N.tire) { this.events.push({ k: "hap", t: "napperGone" }); return this.napperGone(e); }
      if (!prey || !this.inPlay(prey)) {
        // Its prey is down or gone: the nearest player will do.
        prey = [...this.players.values()].filter((p) => this.inPlay(p)).sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0];
        if (!prey) return;
        n.target = prey.id;
      }
      if (e.state === "stun" && this.time < e.until) return;
      e.state = "chase";
      if (Math.hypot(prey.x - e.x, prey.y - e.y) > N.grab) { const [ux, uy] = this.steer(e, prey.x, prey.y); e.face = Math.atan2(uy, ux); return this.walk(e, ux, uy); }
      // Seized. It drags them away from the rest of the party, or any way at all if they are alone.
      const rest = [...this.players.values()].filter((p) => p !== prey && this.inPlay(p));
      n.held = true; n.t0 = this.time;
      n.a = rest.length ? Math.atan2(e.y - rest[0].y, e.x - rest[0].x) : this.rng() * 6.283;
      this.stopChannel(prey);
      this.events.push({ k: "hap", t: "grab", id: prey.id, secs: N.hold });
      return;
    }
    // It has someone. If they fall, or leave, it lets go and is gone.
    if (!prey || !this.inPlay(prey)) return this.napperGone(e);
    if (this.time - n.t0 >= N.hold) { this.toVoid(prey); this.events.push({ k: "hap", t: "taken", id: prey.id }); return this.napperGone(e); }
    if (!(e.state === "stun" && this.time < e.until)) {
      // Drag: straight on until a wall turns it.
      const v = N.drag * TICK, before = { x: e.x, y: e.y };
      moveCircle(this.floor, this.shut, e, Math.cos(n.a) * v, Math.sin(n.a) * v, this.bodyOf(e));
      if (Math.hypot(e.x - before.x, e.y - before.y) < v * 0.5) n.a += 1.2 + this.rng() * 1.5;
      e.face = n.a; e.moved = true;
    }
    // Whoever it holds goes where it goes.
    const hx = e.x - Math.cos(n.a) * 0.7, hy = e.y - Math.sin(n.a) * 0.7, ok = !touches(this.floor, this.shut, hx, hy, 0.2);
    this.teleport(prey, ok ? hx : e.x, ok ? hy : e.y);
  }
  /** Carry a player off to the void: a dark place with no walls, and somewhere out in it a door back. */
  private toVoid(p: Player) {
    const N = HAP.napper, a = this.rng() * 6.283, d = N.door[0] + this.rng() * (N.door[1] - N.door[0]);
    this.stopChannel(p);
    p.void = { door: { x: N.at[0] + Math.cos(a) * d, y: N.at[1] + Math.sin(a) * d }, from: { x: p.x, y: p.y } };
    p.state = "void";
    this.teleport(p, N.at[0], N.at[1]);
    this.dirty = true;
  }
  /** Through the door: back beside the nearest living friend, or where they were taken from. */
  private fromVoid(p: Player) {
    const friend = [...this.players.values()].find((o) => o !== p && this.inPlay(o)), to = friend ?? p.void!.from;
    let x = to.x, y = to.y;
    if (friend) for (const [dx, dy] of [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) if (!touches(this.floor, this.shut, to.x + dx, to.y + dy, 0.3)) { x = to.x + dx; y = to.y + dy; break; }
    p.state = "alive"; p.void = null; p.invulnUntil = this.time + 2;
    this.teleport(p, x, y);
    this.events.push({ k: "hap", t: "back", id: p.id, x: round2(x), y: round2(y) });
    this.dirty = true;
  }
  private callHaunt() {
    const here = [...this.players.values()].filter((p) => this.inPlay(p));
    if (!here.length || this.locked.size) return false;
    const near = here[int(this.rng, 0, here.length - 1)];
    for (let tries = 0; tries < 80; tries++) {
      const a = this.rng() * 6.283, d = HAP.haunt.from[0] + this.rng() * (HAP.haunt.from[1] - HAP.haunt.from[0]);
      const x = near.x + Math.cos(a) * d, y = near.y + Math.sin(a) * d;
      if (touches(this.floor, this.shut, x, y, 1) || roomAt(this.floor, x, y) !== 0) continue;
      const e = this.spawnEnemy("haunt", x, y, 0);
      e.haunt = true; e.stir = this.time; e.state = "chase"; e.xp = OPEN.xp * 3;
      this.events.push({ k: "hap", t: "haunt" });
      return true;
    }
    return false;
  }

  private stepHappenings() {
    const f = this.floor, H = this.hap;
    if (!f.open) return;
    this.stepSpirits(); this.stepSorcerer(); this.stepGiant(); this.stepTask();
    // While anyone is in the colosseum, the floor holds its breath: no quake, Haunt or Voidnapper.
    if ([...this.players.values()].some((p) => p.conn && inArena(p.x))) return;
    // The guardian: put down when the party comes near its place, gone when its time is up.
    if (H.warden && !H.wardenGone) {
      if (this.time - this.floorT0 >= HAP.guardian.secs) {
        H.wardenGone = true;
        const e = this.enemies.find((o) => o.warden);
        if (e) { this.enemies.splice(this.enemies.indexOf(e), 1); this.events.push({ k: "die", e: e.id, x: round2(e.x), y: round2(e.y), ty: ENEMY_TYPES.indexOf(e.type), fled: 1 }); }
        this.events.push({ k: "hap", t: "wardenGone" });
      } else if (!H.wardenMet && [...this.players.values()].some((p) => this.inPlay(p) && Math.hypot(p.x - H.warden!.x, p.y - H.warden!.y) <= OPEN.wake)) {
        H.wardenMet = true;
        const e = this.spawnEnemy(this.foes.charge, H.warden.x, H.warden.y, 0, [ELITE_TRAITS[int(this.rng, 0, ELITE_TRAITS.length - 1)]], true);
        e.warden = true; e.hp = e.maxHp = e.maxHp * HAP.guardian.hp; e.idle = true; e.state = "chase"; e.pack = -300; e.xp = OPEN.xp * 2;
      }
    }
    // Pools on the ground.
    if (f.open.pools.length && this.time >= H.poolAt) {
      H.poolAt = this.time + HAP.pools.every;
      for (const p of this.players.values()) if (this.inPlay(p) && this.time >= p.rollUntil && f.open.pools.some((o) => Math.hypot(o.x - p.x, o.y - p.y) <= o.r)) this.hurt(p, this.scaleDmg(HAP.pools.dmg), p.x, p.y);
    }
    if (this.time >= H.quakeAt) { H.quakeAt = this.time + HAP.quake.again[0] + this.rng() * (HAP.quake.again[1] - HAP.quake.again[0]); this.quake(); }
    if (this.time < H.quakeEnd && this.time >= H.quakeNext) { H.quakeNext = this.time + HAP.quake.every; this.quakeRocks(); }
    if (this.time >= H.hauntAt) { H.hauntAt = this.callHaunt() ? Infinity : this.time + 5; }
    if (this.time >= H.napperAt) { H.napperAt = this.callNapper() ? Infinity : this.time + 5; }
    // The Haunt goes back to the dark when nothing has happened between it and the party for a while.
    const haunt = this.enemies.find((o) => o.haunt);
    if (haunt && this.time - (haunt.stir ?? 0) >= HAP.haunt.calm) {
      this.enemies.splice(this.enemies.indexOf(haunt), 1);
      this.events.push({ k: "die", e: haunt.id, x: round2(haunt.x), y: round2(haunt.y), ty: ENEMY_TYPES.indexOf(haunt.type), fled: 1 });
      this.events.push({ k: "hap", t: "hauntGone" });
    }
    // Mining: the clock runs while the miner stands by the vein, and enemies keep coming for them.
    const m = this.mining;
    if (m) {
      const who = this.players.get(m.by), vein = f.open.veins[m.i];
      if (!who || who.state === "ghost" || !vein) { this.mining = null; this.events.push({ k: "mine", i: m.i, left: -1 }); return; }
      const before = Math.ceil(m.left);
      if (who.state === "alive" && Math.hypot(who.x - vein.x, who.y - vein.y) <= HAP.vein.reach + 1) m.left -= TICK;
      if (m.left <= 0) {
        this.mining = null; this.veinsDone.push(m.i); who.ore += HAP.vein.ore;
        this.events.push({ k: "mine", i: m.i, left: 0, by: m.by, done: this.veinsDone });
        this.dirty = true;
        return;
      }
      if (Math.ceil(m.left) !== before) this.events.push({ k: "mine", i: m.i, left: Math.ceil(m.left), by: m.by });
      if (this.time >= m.next && this.enemies.filter((o) => o.mob).length < 12) {
        m.next = this.time + HAP.vein.every;
        const F = this.foes, n = Math.max(2, Math.round(HAP.vein.gang * COUNT_BY_PLAYERS[Math.max(1, this.partySize) - 1]));
        for (let k = 0; k < n; k++) {
          let x = vein.x, y = vein.y;
          for (let t = 0; t < 10; t++) { const a = this.rng() * 6.283, d = 5 + this.rng() * 3, tx = vein.x + Math.cos(a) * d, ty = vein.y + Math.sin(a) * d; if (!touches(f, this.shut, tx, ty, 0.6)) { x = tx; y = ty; break; } }
          const roll = this.rng();
          const e = this.spawnEnemy(roll < 0.4 ? F.lunge : roll < 0.6 ? F.charge : roll < 0.8 ? F.small : F.big, x, y, 0);
          // They come for the miner first.
          e.mob = true; e.pack = -400; e.xp = OPEN.xp / n / 2; e.state = "rest"; e.until = this.time + 0.8; e.taunt = who.id; e.tauntUntil = this.time + 6;
        }
      }
    }
  }

  /** Start mining a vein. It needs a pickaxe. */
  private veinUse(p: Player): boolean {
    const veins = this.floor.open?.veins ?? [];
    const i = veins.findIndex((v, n) => !this.veinsDone.includes(n) && Math.hypot(v.x - p.x, v.y - p.y) <= HAP.vein.reach);
    if (i < 0 || this.mining) return false;
    if (!p.pick) return void this.tell(p.id, { k: "shop", ok: 0, text: "You need a pickaxe." }), true;
    this.mining = { i, by: p.id, left: HAP.vein.secs, next: this.time + 1.5 };
    this.events.push({ k: "mine", i, left: HAP.vein.secs, by: p.id });
    return true;
  }

  /** Is the floor's goal done (always, where there is none)? */
  get goalMet() { return !this.goal || this.goal.spots.every((g) => g.state === 2); }

  private goalEvent() { return this.goal ? { k: "goal", kind: this.goal.kind, st: this.goal.spots.map((g) => g.state) } : { k: "goal", kind: "", st: [] }; }

  /** One of the goal's three places is done. The last one opens the lift and pays everyone. */
  private goalDone(i: number) {
    const g = this.goal?.spots[i];
    if (!g || g.state === 2) return;
    g.state = 2;
    if (this.goalMet) for (const p of this.players.values()) p.gold += OPEN.goal.gold + OPEN.goal.goldPerFloor * this.tier;
    this.events.push(this.goalEvent());
    this.dirty = true;
  }

  /** A captain or a seal's guard has died. */
  private goalKill(e: Enemy) {
    if (!this.goal || e.mark === undefined) return;
    if (this.goal.kind === "hunt") this.goalDone(e.mark);
    else if (!this.enemies.some((o) => o !== e && o.mark === e.mark)) this.goalDone(e.mark);
  }

  /** A player uses what is at their feet: pull a lever, or break a seal and face its guards. True if there was one. */
  private goalUse(p: Player): boolean {
    const goal = this.goal;
    if (!goal || goal.kind === "hunt") return false;
    const i = goal.spots.findIndex((g) => g.state === 0 && Math.hypot(g.x - p.x, g.y - p.y) <= OPEN.goal.reach);
    if (i < 0) return false;
    const g = goal.spots[i];
    if (goal.kind === "levers") { this.goalDone(i); return true; }
    // A seal: its guards step out of portals around it. The seal breaks when the last of them is dead.
    g.state = 1;
    const F = this.foes, n = Math.max(3, Math.round(OPEN.goal.ambush * COUNT_BY_PLAYERS[Math.max(1, this.partySize) - 1]));
    for (let k = 0; k < n; k++) {
      let x = g.x, y = g.y;
      for (let t = 0; t < 10; t++) { const a = this.rng() * 6.283, d = 2.5 + this.rng() * 3, tx = g.x + Math.cos(a) * d, ty = g.y + Math.sin(a) * d; if (!touches(this.floor, this.shut, tx, ty, 0.6) && clearLine(this.floor, this.shut, g.x, g.y, tx, ty)) { x = tx; y = ty; break; } }
      const roll = this.rng();
      const e = this.spawnEnemy(k === 0 ? F.charge : roll < 0.4 ? F.lunge : roll < 0.6 ? F.charge : roll < 0.8 ? F.cast : F.big, x, y, 0, k === 0 ? [ELITE_TRAITS[int(this.rng, 0, ELITE_TRAITS.length - 1)]] : undefined);
      e.mark = i; e.pack = -1 - i; e.xp = OPEN.xp / n; e.state = "rest"; e.until = this.time + 0.9;
    }
    this.events.push(this.goalEvent());
    return true;
  }

  /** The way out is found when a player comes near it. */
  private findLift() {
    if (this.liftFound || !this.floor.open) return;
    const g = this.floor.open.gate;
    for (const p of this.players.values()) if (this.inPlay(p) && Math.hypot(p.x - g.x, p.y - g.y) <= OPEN.find) { this.liftFound = true; this.events.push({ k: "lift" }); this.dirty = true; return; }
  }

  /** Teleport to the way out, once someone has found it. Not in a fight, and not with enemies after you. */
  recall(id: string) {
    const p = this.players.get(id), open = this.floor.open;
    if (!p || p.state !== "alive" || !open) return;
    const no = (text: string) => void this.tell(id, { k: "shop", ok: 0, text });
    if (!this.liftFound) return no("Find the way out first.");
    if (this.locked.size) return no("Not during a boss fight.");
    if (inArena(p.x)) return no("Not from here.");
    if (this.enemies.some((e) => !e.idle && !e.asleep && !this.isProp(e) && Math.hypot(e.x - p.x, e.y - p.y) <= OPEN.chase)) return no("Not while enemies are after you.");
    const n = [...this.players.keys()].indexOf(id), a = (n * Math.PI) / 2;
    let x = open.gate.x + Math.cos(a) * 1.2, y = open.gate.y + Math.sin(a) * 1.2;
    if (touches(this.floor, this.shut, x, y, 0.5)) { x = open.gate.x; y = open.gate.y; }
    this.events.push({ k: "recall", id, x: round2(p.x), y: round2(p.y), tx: round2(x), ty: round2(y) });
    this.teleport(p, x, y);
  }

  /** A pack has noticed the party: every enemy in it comes. */
  private rouse(pack: number | undefined) {
    for (const e of this.enemies) if (e.pack === pack && e.idle) { e.idle = false; e.ready = this.time + 0.4 + this.rng() * 0.6; }
  }

  // ---------------------------------------------------------------- what browsers are sent

  /** Everything a browser needs to draw the floor from nothing. */
  full() {
    const boss = this.enemies.find((e) => e.boss);
    return {
      t: "floor", alt: this.alt ? 1 : 0, rite: this.riteEvent(), giant: this.giantEvent(), task: this.taskEvent(), conj: this.summoner ? 1 : 0, revive: this.reviveCost, quest: (this.chooseQuest(), this.quest), run: this.run, par: parFor(this.floor), fl0: this.floorMs0, lastPar: this.lastPar, seed: this.seed, no: this.floorNo, last: this.lastFloor, warden: this.hap.warden && !this.hap.wardenGone ? [round2(this.hap.warden.x), round2(this.hap.warden.y), HAP.guardian.secs] : undefined, veins: this.veinsDone, dev: this.devUsed ? 1 : undefined, dark: this.dark ? 1 : undefined, tier: this.tier, vd: this.vaultDone ? 1 : 0, event: this.eventEvent(), goal: this.goalEvent(), lf: this.liftFound ? 1 : 0, open: this.open ? 1 : undefined, lvl: this.level, ms0: this.ms0, rooms: this.roomState, rewards: this.rewards, mods: this.mods,
      chests: this.chests.map((c) => ({ id: c.id, x: c.x, y: c.y, kd: c.kind })),
      fights: [...this.modState].map(([room, st]) => this.modEvent(room, st)),
      offers: this.offers, xp: this.xpEvent(), secret: this.secret, herald: this.heraldOn ? 1 : 0, drops: this.drops.map((d) => this.dropEvent(d)),
      areas: Object.fromEntries([...this.players.values()].map((p) => [p.id, this.W(p)])),
      looks: Object.fromEntries([...this.players.values()].map((p) => [p.id, looksOf(p.gear)])),
      jets: [...this.players.values()].filter((p) => p.powers.has("dragonBreath")).map((p) => p.id),
      tg: this.telegraphs.map((t) => this.telegraphEvent(t)),
      zones: this.zones.map((z) => this.zoneEvent(z)),
      traps: this.traps.map((t) => ({ id: t.id, x: round2(t.x), y: round2(t.y) })),
      boss: boss ? { id: boss.id, name: boss.boss!.name } : null,
    };
  }

  /** The part of a snapshot that is the same for everyone. Empties the list of events. */
  common(nowMs: number) {
    const ST = { alive: 0, downed: 1, ghost: 2, void: 3 };
    const ES = { chase: 0, wind: 1, dash: 2, rest: 3, stun: 4 };
    const t = this.time;
    const out = {
      sp: this.spirits.length ? this.spirits.map((x) => [round2(x.x), round2(x.y)]) : undefined,
      ms: nowMs,
      q: this.escort ? [round2(this.escort.x), round2(this.escort.y), round2(this.escort.hp / this.escort.maxHp), this.escort.room >= 0 ? 1 : 0] : undefined,
      p: [...this.players.values()].map((p) => [
        p.id, round2(p.x), round2(p.y), round2(p.aim), Math.ceil(p.hp), p.maxHp, ST[p.state],
        (t < p.rollUntil - ROLL_GRACE ? 1 : 0) | (t < p.avatarUntil ? 2 : 0) | (t < p.armourUntil ? 4 : 0) | (p.conn ? 8 : 0) | (p.moving ? 16 : 0) | (t < p.poisonUntil ? 32 : 0) | (t < p.takenUntil ? 64 : 0) | (t < p.slowUntil ? 128 : 0) | (t < p.stunUntil ? 256 : 0) | (t < p.rootUntil ? 512 : 0) | (t < p.silenceUntil ? 1024 : 0) | (t < p.bleedUntil ? 2048 : 0) | (p.crown ? 4096 : 0) | (p.taskOut ? 8192 : 0),
        p.state === "downed" ? round2(p.revive / DOWN.revive) : 0, p.state === "downed" ? Math.ceil(p.bleedLeft) : 0,
        p.chan ? (p.chan.k === "bash" ? 8 : p.chan.k === "lifeline" ? 4 : p.chan.twin ? 3 : p.chan.k === "flame" ? 1 : 2) : 0, round2(p.beam),
      ]),
      e: this.enemies.filter((e) => !e.asleep && !e.rival).map((e) => [
        e.id, ENEMY_TYPES.indexOf(e.type), round2(e.x), round2(e.y), round2(e.hp / e.maxHp), ES[e.state], round2(e.face),
        (e.st.poison.length ? 1 : 0) | (t < e.st.bleedUntil ? 2 : 0) | (t < e.st.burnUntil ? 4 : 0) | (t < e.st.chillUntil ? 8 : 0) | (t < e.st.frozenUntil ? 16 : 0) | (t < e.st.shockUntil ? 32 : 0) | (e.boss && t < e.boss.roarUntil ? 64 : 0) | (e.champion ? 256 : e.elite ? 128 : 0) | (e.runner ? 512 : 0) | (e.quick ? 1024 : 0) | (t < (e.st.crippleUntil ?? 0) ? 2048 : 0) | ((e.elite ?? []).reduce((bits, tr) => bits | (1 << ELITE_TRAITS.indexOf(tr)), 0) << 12),
        // What it is on an open floor: 1 a captain (one of the floor's goal), 2 a vault's champion, 4 one of a volatile pack.
        (e.mark !== undefined && e.champion ? 1 : 0) | (e.champion && e.pack !== undefined && this.packs[e.pack]?.vault ? 2 : 0) | (e.pack !== undefined && this.packs[e.pack]?.kind === "volatile" ? 4 : 0) | (e.loot && e.pack !== undefined && this.packs[e.pack]?.jackpot ? 8 : 0) | (e.warden ? 16 : 0) | (e.haunt ? 32 : 0) | (e.sorc ? 64 : 0),
      ]),
      b: this.bolts.length ? this.bolts.map((b) => [b.id, round2(b.x), round2(b.y), round2(b.vx), round2(b.vy), BOLT_KINDS.indexOf(b.kind)]) : undefined,
      ev: this.events,
      el: round2(this.elevatorHeld / ELEVATOR.hold),
    };
    this.events = [];
    return out;
  }

  /** The part of a snapshot only one player gets. */
  you(id: string) {
    const p = this.players.get(id);
    if (!p) return null;
    const ev = this.priv.get(id) ?? [];
    this.priv.delete(id);
    return {
      e: p.epoch, mana: Math.floor(p.mana), pot: p.potions, mpot: p.manaPots, feather: p.feather ? 1 : 0, gold: p.gold,
      knack: Math.max(0, Math.round((p.knackUntil - this.time) * 10) / 10), pick: p.pick ? 1 : 0, ore: p.ore, svc: p.svc, rr: p.rerolls, pts: this.pointsOf(p), ranks: p.ranks, forks: p.forks,
      charm: p.charm ? p.charmPick ?? "" : undefined, spirit: this.time < (p.spiritUntil ?? 0) ? 1 : undefined,
      void: p.state === "void" && p.void ? [round2(p.void.door.x), round2(p.void.door.y)] : undefined,
      aid: [p.guardUntil, p.tonicUntil, p.attuneUntil].map((u) => Math.max(0, Math.round((u - this.time) * 10) / 10)),
      ails: [p.stunUntil, p.rootUntil, p.silenceUntil, p.bleedUntil, p.slowUntil].map((u) => Math.max(0, Math.round((u - this.time) * 10) / 10)),
      arm: Math.round(this.armourOf(p)), cut: Math.round((100 * this.armourOf(p)) / (this.armourOf(p) + 100 + 15 * this.tier)),
      hid: p.gotHidden ? 1 : 0, chest: p.gotChest ? 1 : 0, bchest: p.gotBossChest ? 1 : 0, solo: this.solo && p.soloRevive ? 1 : 0, sharp: p.sharp, curse: p.cursed ? 1 : 0, shr: p.shrineUsed ? 1 : 0, keys: p.keys, orbs: p.orbs, hkeys: p.heraldKeys, sec: p.gotSecret ? 1 : 0,
      scroll: p.scroll ? 1 : 0, mm: this.manaOf(p), spd: round2(this.fastOf(p)), sh: Math.round(p.shield), chi: p.powers.has("chi") ? p.chi : -1, ch: CLASSES[p.cls].kit.map((k) => (this.maxCharges(p, k) > 1 ? this.chargeOf(p, k).n : -1)), bcd: round2(this.cdOf(p, CLASSES[p.cls].kit[0])), pn: p.pending.length,
      cd: CLASSES[p.cls].kit.map((k) => round2(Math.max(0, (this.maxCharges(p, k) > 1 && this.chargeOf(p, k).n < 1 ? this.chargeOf(p, k).at : p.ready[k] ?? 0) - this.time))), roll: round2(Math.max(0, (p.powers.has("charge:roll") && p.rollCharge.n < 1 ? p.rollCharge.at : p.rollReady) - this.time)), ev,
    };
  }

  results() {
    return [...this.players.values()].map((p) => ({ id: p.id, name: p.name, cls: p.cls, gold: p.gold, heralds: this.heralds, pars: this.pars, ...p.stats }));
  }

  // ---------------------------------------------------------------- saving

  save(): Save {
    return {
      open: this.open || undefined, packsMet: this.open ? this.packs.filter((p) => p.met).map((p) => p.id) : undefined,
      goalDone: this.goal ? this.goal.spots.flatMap((g, i) => (g.state === 2 ? [i] : [])) : undefined, liftFound: this.liftFound || undefined, vaultDone: this.vaultDone || undefined, eventDone: this.event?.state === 2 || undefined,
      seed: this.seed, floor: this.floorNo, ms0: this.ms0, pars: this.pars, napped: this.napped, conjDone: this.conjDone, alt: this.alt || undefined, taskDone: this.taskDone || undefined, giantPaid: this.giantPaid || undefined, giantDone: this.giantState === 2 || undefined, quest: this.quest, questChosen: this.questChosen, run: this.run, escort: this.escort, level: this.partyLevel, xp: this.xp, heraldOn: this.heraldOn, heralds: this.heralds, drops: this.drops,
      cleared: this.roomState.flatMap((s, i) => (s === 2 ? [i] : [])),
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, cls: p.cls, gear: p.gear, sigils: p.sigils, pending: p.pending, sawLegend: p.sawLegend, hp: p.hp, potions: p.potions, manaPots: p.manaPots, feather: p.feather, gold: p.gold, state: p.state,
        charm: p.charm, charmPick: p.charmPick, hearts: p.hearts, heartFloor: p.heartFloor, crown: p.crown || undefined, scroll: p.scroll || undefined, soloRevive: p.soloRevive, selfRevive: p.selfRevive, ressLevel: p.ressLevel, gotChest: p.gotChest, gotBossChest: p.gotBossChest, gotHidden: p.gotHidden, faith: p.faith, fell: p.fell, bag: p.bag, boons: p.boons, cursed: p.cursed, shrineUsed: p.shrineUsed, bless: p.bless, ups: p.ups, forges: p.forges, wells: p.wells, pick: p.pick, ore: p.ore, svc: p.svc, wares: p.wares, rerolls: p.rerolls, spent: p.spent, ranks: p.ranks, forks: p.forks, keys: p.keys, orbs: p.orbs, heraldKeys: p.heraldKeys, gotSecret: p.gotSecret, stats: p.stats,
      })),
    };
  }

  /** Pick a run up again after the server lost its memory: same floor, cleared rooms stay cleared, everyone at the start. */
  static load(s: Save): World {
    const w = new World(s.seed, s.floor, s.ms0, !!s.open, !!s.alt);
    w.loadFloor(s.cleared);
    // Packs already met are not met again: what was left of them is gone.
    for (const i of s.goalDone ?? []) if (w.goal?.spots[i]) w.goal.spots[i].state = 2;
    w.liftFound = !!s.liftFound;
    // A captain not yet killed is waiting again.
    for (const p of w.packs) if (s.packsMet?.includes(p.id) && (p.mark === undefined || w.goal?.spots[p.mark]?.state === 2) && !p.vault) p.met = true;
    w.vaultDone = !!s.vaultDone;
    if (w.event && s.eventDone) w.event.state = 2;
    for (const p of w.packs) if (p.vault && w.vaultDone) p.met = true;
    w.partyLevel = s.level ?? 1; w.xp = s.xp ?? 0;
    w.heralds = s.heralds ?? 0; w.drops = s.drops ?? []; w.pars = s.pars ?? 0; w.napped = !!s.napped; w.conjDone = !!s.conjDone; w.taskDone = !!s.taskDone; w.giantPaid = !!s.giantPaid; if (s.giantDone) w.giantState = 2;
    w.run = { ...noQuestRun(), ...(s.run ?? {}) }; w.quest = s.quest ?? null; w.questChosen = !!s.questChosen; w.escort = s.escort ? { ...s.escort, room: -1 } : null;
    for (const d of w.drops) w.nextId = Math.max(w.nextId, d.id + 1);
    if (s.heraldOn) { w.heraldOn = true; w.secret ??= w.secretSpot(); }
    for (const sp of s.players) {
      const p = w.addPlayer(sp.id, sp.name, sp.cls, sp.state === "ghost");
      p.gear = sp.gear ?? {}; p.sigils = sp.sigils ?? []; p.pending = sp.pending ?? []; p.sawLegend = !!sp.sawLegend;
      p.hearts = sp.hearts ?? 0; p.heartFloor = sp.heartFloor; p.crown = !!sp.crown; p.scroll = !!sp.scroll;
      p.charm = !!sp.charm; p.charmPick = sp.charmPick && sp.charmPick in CHARMS[p.cls].picks ? sp.charmPick : undefined; p.bless = sp.bless ?? []; p.ups = { area: 0, cd: 0, dur: 0, ...sp.ups }; p.forges = { ...(sp.forges ?? {}) }; p.wells = sp.wells ?? []; p.pick = !!sp.pick; p.ore = sp.ore ?? 0; p.svc = { ...(sp.svc ?? {}) }; p.wares = sp.wares ?? []; p.rerolls = sp.rerolls ?? 0; p.spent = sp.spent ?? 0; p.ranks = { ...(sp.ranks ?? {}) }; p.forks = { ...(sp.forks ?? {}) };
      p.keys = sp.keys ?? 0; p.orbs = sp.orbs ?? 0; p.heraldKeys = sp.heraldKeys ?? 0; p.gotSecret = !!sp.gotSecret; p.gotHidden = !!sp.gotHidden; p.faith = !!sp.faith; p.fell = !!sp.fell; p.bag = sp.bag ?? []; p.boons = sp.boons ?? [];
      w.recalc(p);
      p.hp = sp.state === "downed" ? Math.round(p.maxHp * DOWN.hp) : sp.hp;
      p.potions = sp.potions; p.manaPots = sp.manaPots ?? 0; p.feather = !!sp.feather; p.gold = sp.gold ?? START_GOLD;
      p.soloRevive = sp.soloRevive; p.selfRevive = !!sp.selfRevive; p.ressLevel = sp.ressLevel ?? 0;
      p.gotChest = sp.gotChest; p.gotBossChest = !!sp.gotBossChest; p.cursed = !!sp.cursed; p.shrineUsed = !!sp.shrineUsed; p.stats = { ...p.stats, ...sp.stats };
      p.conn = false; p.goneAt = 0;
    }
    return w;
  }
}
