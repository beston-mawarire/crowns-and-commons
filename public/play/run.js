// A run: choose a weapon, then five cards, then fight a boss. Beat it and you get gold and
// six more choices before the next boss, and so on until a boss beats you.
//
// Plain functions over a plain object, so every rule can be tested and the whole run can be
// saved in the browser between visits.

import { CARDS, WEAPONS, MAX_LEVEL, cardById } from "./cards.js";
import { simulate } from "./sim.js";

export const RUN = {
  /** Choices before each boss. In the first stage the first of them is the weapon. */
  rounds: 6,
  offer: 3,
  startGold: 0,
  skipGold: 3,
  /** What a reroll costs: this, plus one more for each reroll already bought before this boss. */
  reroll: 2,
  /** What it costs to raise a card by one level: this times its level now. */
  level: 4,
  winGold: { base: 6, stage: 3 },
  /** How likely each rarity is to be offered, and how that shifts with each boss beaten. */
  weights: [
    { base: 100, stage: 0 },
    { base: 50, stage: 6 },
    { base: 10, stage: 4 },
    { base: 4, stage: 2 },
  ],
  /** A card that shares a tag with your deck is this much more likely, for each shared tag (up to three). */
  kinship: 0.6,
  /** Cards for a skill or a path you hold are this much more likely. */
  own: 10,
  /** From this boss on, the first choice after every win has a keystone in it. */
  keystoneFrom: 3,
  /** Stage-1 health and damage, how fast both grow with each boss, and how much harder each lap of endless play is. */
  boss: { hp: 175, dmg: 0.64, hpGrow: 1.42, dmgGrow: 1.17, lapHp: 2.5, lapDmg: 1.5 },
  /** Beat this many bosses and the run is won. After that it can go on, endlessly. */
  crown: 12,
};

/** Every boss, before it is scaled to the stage. `dmg` and spell damage are for stage 1. */
export const BOSSES = [
  { id: "mordrake", name: "Gravelord Mordrake", hint: "Hits steadily and throws bone spears.", hp: 1, dmg: 8, interval: 1.6, armor: 15, resist: 0, spells: [{ name: "Bone Spear", every: 6, dmg: 13 }] },
  { id: "ashveil", name: "Sister Ashveil", hint: "Almost all spells, and she sets you on fire.", hp: 0.85, dmg: 4, interval: 2.2, armor: 0, resist: 35, spells: [{ name: "Cinder Hymn", every: 3.2, dmg: 9, dot: { dps: 2, dur: 3 } }] },
  { id: "warden", name: "The Iron Warden", hint: "Thick armour, slow crushing blows, and a shield.", hp: 1.05, dmg: 17, interval: 2.7, armor: 70, resist: 0, spells: [{ name: "Shield Wall", every: 9, shield: 9 }] },
  { id: "vesper", name: "Queen Vesper", hint: "Bites very fast, and her venom lingers.", hp: 0.9, dmg: 4, interval: 0.8, armor: 0, resist: 10, spells: [{ name: "Venom Bite", every: 7, dmg: 4, dot: { dps: 3, dur: 5 } }] },
  { id: "titan", name: "The Hollow Titan", hint: "An enormous amount of health.", hp: 1.5, dmg: 10, interval: 2.2, armor: 25, resist: 25, spells: [{ name: "Stomp", every: 8, dmg: 16 }] },
  { id: "shaman", name: "Mire Shaman", hint: "Keeps healing itself. Kill it quickly.", hp: 0.95, dmg: 6, interval: 1.8, armor: 0, resist: 40, spells: [{ name: "Bog Bolt", every: 4, dmg: 8 }, { name: "Mend", every: 8, heal: 7 }] },
  { id: "kane", name: "Bloodreaver Kane", hint: "Gets angrier and angrier. Do not let it drag on.", hp: 1, dmg: 7, interval: 1.3, armor: 20, resist: 0, spells: [{ name: "Bloodlust", every: 5, rage: 14 }] },
  { id: "lich", name: "The Whispering Lich", hint: "Shrugs off magic, and drinks your life to heal.", hp: 0.9, dmg: 3, interval: 2.4, armor: 0, resist: 90, spells: [{ name: "Death Bolt", every: 3.6, dmg: 12 }, { name: "Soul Drain", every: 9, dmg: 10, drain: true }] },
  { id: "emberwing", name: "Emberwing", hint: "Its fire breath is terrible. Its claws are not gentle either.", hp: 1.1, dmg: 9, interval: 1.9, armor: 30, resist: 30, spells: [{ name: "Fire Breath", every: 7, dmg: 22, dot: { dps: 2, dur: 3 } }] },
  { id: "matron", name: "The Frost Matron", hint: "Her cold slows your arm.", hp: 1, dmg: 8, interval: 1.7, armor: 35, resist: 20, spells: [{ name: "Deep Freeze", every: 8, dmg: 6, slow: { pct: 35, dur: 4 } }] },
  { id: "jackals", name: "The Twin Jackals", hint: "Two sets of teeth, very fast. Armour and Thorns earn their keep.", hp: 0.9, dmg: 3.4, interval: 0.55, armor: 0, resist: 0, spells: [{ name: "Pack Howl", every: 7, rage: 10 }] },
  { id: "maw", name: "The Abyssal Maw", hint: "Nothing but huge spells.", hp: 0.95, dmg: 2, interval: 3, armor: 10, resist: 50, spells: [{ name: "Void Lance", every: 4.5, dmg: 21 }] },
];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The run's own dice: the same seed and the same choices always give the same run. */
const roll = (run) => mulberry((run.seed ^ Math.imul(++run.rolls, 0x9e3779b1)) >>> 0)();

/** The boss waiting at the end of a stage, scaled to it. */
export function bossFor(run, stage = run.stage) {
  const order = run.bosses;
  const def = BOSSES.find((b) => b.id === order[(stage - 1) % order.length]);
  const lap = Math.floor((stage - 1) / order.length); // after every boss has been met once, they come round again, harder
  const scale = RUN.boss.dmg * RUN.boss.dmgGrow ** (stage - 1) * RUN.boss.lapDmg ** lap;
  return { ...def, stage, scale, hp: Math.round(RUN.boss.hp * def.hp * RUN.boss.hpGrow ** (stage - 1) * RUN.boss.lapHp ** lap), dmg: def.dmg * scale };
}

export function newRun(seed = (Math.random() * 2 ** 31) >>> 0) {
  const run = { v: 1, seed, rolls: 0, stage: 1, round: 1, weapon: null, deck: [], gold: RUN.startGold, rerolls: 0, offer: [], bosses: [], phase: "draft", last: null, kills: 0, picked: 0 };
  // The bosses come in a different order every run.
  const pool = BOSSES.map((b) => b.id);
  while (pool.length) run.bosses.push(pool.splice(Math.floor(roll(run) * pool.length), 1)[0]);
  deal(run);
  return run;
}

const tagsOf = (run) => {
  const tags = new Set();
  for (const c of run.deck) for (const tag of cardById(c.id).tags) tags.add(tag);
  return tags;
};

/**
 * New cards after every boss: each card first turns up at one boss, and can be offered from
 * then on. Common cards come early; the rarest are spread all the way to the last boss.
 */
const OPENS = [[1, 4], [1, 7], [2, 10], [2, 10]];
export function opensAt(card) {
  if (card.weapon || card.needs) return 1; // these have a gate of their own
  let h = 2166136261;
  for (const ch of card.id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const [lo, hi] = OPENS[card.rarity];
  return lo + (h % (hi - lo + 1));
}

/** Put three choices on the table. */
function deal(run) {
  if (run.stage === 1 && run.round === 1) return void (run.offer = WEAPONS.map((w) => ({ weapon: w.id })));
  const mine = tagsOf(run);
  const owned = new Map(run.deck.map((c) => [c.id, c.level]));
  // After the first boss comes one choice that is not a card like the others: a path.
  if (run.stage === 2 && run.round === 1 && !run.deck.some((c) => cardById(c.id)?.family === "path")) {
    return void (run.offer = CARDS.filter((c) => c.family === "path" && c.weapon === run.weapon).map((c) => ({ card: c.id, path: true })));
  }
  // Skill cards wait for their skill, and path cards for their path.
  const open = (c) => c.family !== "path" && (!c.weapon || c.weapon === run.weapon) && (!c.needs || owned.has(c.needs));
  const pool = CARDS.filter((c) => open(c) && (owned.has(c.id) || opensAt(c) <= run.stage) && (owned.get(c.id) ?? 0) < MAX_LEVEL).map((c) => {
    const w = RUN.weights[c.rarity];
    const shared = Math.min(3, c.tags.filter((x) => mine.has(x)).length);
    return { c, weight: (w.base + w.stage * (run.stage - 1)) * (1 + RUN.kinship * shared) * (c.needs ? RUN.own : c.weapon ? 3 : 1) * (owned.has(c.id) ? 2.5 : 1) };
  });
  run.offer = [];
  for (let i = 0; i < RUN.offer && pool.length; i++) {
    // The spoils of a boss: one of the first three is always a keystone.
    const from = i === 0 && run.round === 1 && run.stage >= RUN.keystoneFrom && pool.some((x) => x.c.rarity === 3) ? pool.filter((x) => x.c.rarity === 3) : pool;
    let at = roll(run) * from.reduce((sum, x) => sum + x.weight, 0);
    let index = pool.indexOf(from.find((x) => (at -= x.weight) < 0) ?? from.at(-1));
    if (index < 0) index = pool.length - 1;
    run.offer.push({ card: pool[index].c.id });
    pool.splice(index, 1);
  }
}

const advance = (run) => {
  run.round++;
  if (run.round > RUN.rounds) (run.phase = "ready"), (run.offer = []);
  else deal(run);
};

/** Take one of the three. A card you already hold goes up a level instead. */
export function pick(run, index) {
  if (run.phase !== "draft") return "There is nothing to choose right now.";
  const o = run.offer[index];
  if (!o) return "That is not one of the choices.";
  if (o.weapon) run.weapon = o.weapon;
  else {
    const mine = run.deck.find((c) => c.id === o.card);
    if (mine) mine.level = Math.min(MAX_LEVEL, mine.level + 1);
    else run.deck.push({ id: o.card, level: 1 });
    run.picked++;
  }
  advance(run);
  return null;
}

/** Take gold instead of a card. */
export function skip(run) {
  if (run.phase !== "draft") return "There is nothing to choose right now.";
  if (run.offer[0]?.weapon) return "You need a weapon.";
  if (run.offer[0]?.path) return "You need a path.";
  run.gold += RUN.skipGold;
  advance(run);
  return null;
}

export const rerollCost = (run) => RUN.reroll + run.rerolls;
export const levelCost = (level) => RUN.level * level;

/** Pay for three different choices. */
export function reroll(run) {
  if (run.phase !== "draft" || run.offer[0]?.weapon || run.offer[0]?.path) return "There is nothing to reroll.";
  const cost = rerollCost(run);
  if (run.gold < cost) return `A reroll costs ${cost} gold.`;
  run.gold -= cost;
  run.rerolls++;
  deal(run);
  return null;
}

/** Pay to raise one of your cards a level. */
export function levelUp(run, id) {
  if (run.phase !== "draft" && run.phase !== "ready") return "You can only do that between fights.";
  const mine = run.deck.find((c) => c.id === id);
  if (!mine) return "You do not have that card.";
  if (mine.level >= MAX_LEVEL) return "That card is already at its highest level.";
  const cost = levelCost(mine.level);
  if (run.gold < cost) return `That costs ${cost} gold.`;
  run.gold -= cost;
  mine.level++;
  return null;
}

/** Fight the boss. The whole fight is worked out here; the screen only plays it back. */
export function fight(run) {
  if (run.phase !== "ready") return null;
  const boss = bossFor(run);
  const result = simulate({ weapon: run.weapon, deck: run.deck, boss, seed: (run.seed ^ (run.stage * 7919)) >>> 0, gold: run.gold, stage: run.stage });
  const goldPct = run.deck.reduce((sum, c) => sum + (cardById(c.id).s?.gold ?? 0) * (1 + 0.5 * (c.level - 1)), 0);
  const reward = result.win ? Math.round((RUN.winGold.base + RUN.winGold.stage * run.stage) * (1 + goldPct / 100)) + result.found : 0;
  run.last = { stage: run.stage, boss: boss.id, win: result.win, time: result.time, reward, dealt: result.dealt };
  if (result.win) {
    run.kills++;
    run.gold += reward;
    run.stage++;
    run.round = 1;
    run.rerolls = 0;
    run.phase = "draft";
    deal(run);
  } else run.phase = "dead";
  return { ...result, boss, reward };
}
