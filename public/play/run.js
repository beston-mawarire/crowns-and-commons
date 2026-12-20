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
  boss: { hp: 192, dmg: 0.68, hpGrow: 1.42, dmgGrow: 1.17, lapHp: 2.5, lapDmg: 1.5 },
  /** Beat this many bosses and the run is won. After that it can go on, endlessly. */
  crown: 12,
  /** Taunt a boss before the fight: it is this much tougher, and pays its gold twice. */
  taunt: { hp: 1.3, dmg: 1.2 },
  /** The purse after a win. Gold you kept earns interest; quick and clean kills pay a little more. */
  interest: { per: 5, max: 5 },
  swift: { under: 15, gold: 3 },
  clean: { above: 0.7, gold: 2 },
  /** Tempting fate after a boss: one card you do not choose, in place of a choice. This often it is a keystone; otherwise a common. */
  gamble: { keystone: 0.5 },
  /** Hearts. A lost fight costs one; with any left you regroup (a few more choices) and fight that boss again. */
  lives: 3,
  regroup: 3,
  /** The pedlar: this many cards for sale after every boss, priced by rarity plus a little for each boss beaten. */
  shop: { size: 4, price: [5, 8, 13, 21], perStage: 0.5, heart: { base: 14, stage: 2 } },
  /** Bosses gain a twist from this boss on, and a second from the later one. */
  affixFrom: 3,
  affixTwo: 8,
  /** Each crown of difficulty: this much more boss health and damage. The highest crown is the last. */
  tier: { hp: 0.1, dmg: 0.06, max: 10 },
};

/**
 * Roads. After every boss you choose how to reach the next one: the plain road, or one of two
 * others that each give something and take something. `now` happens as you set out; the rest
 * is read wherever it matters (choices, wares, the boss, the purse).
 */
export const ROUTES = [
  { id: "kings", name: "The King's Road", boon: "Nothing to gain.", cost: "Nothing to lose." },
  { id: "market", name: "The Black Market", boon: "The pedlar lays out 3 more cards, and everything is a quarter cheaper.", cost: "The boss has 20% more health.", hp: 1.2,
    now: (run) => run.shop.push(...draw(run, 3).map((card) => ({ card, sold: false }))) },
  { id: "shrine", name: "The Shrine", boon: "Your first choice is between three keystones.", cost: "Four choices instead of six.", rounds: -2 },
  { id: "forge", name: "The Forge", boon: "Your two lowest cards go up a level at once.", cost: "Four choices instead of six.", rounds: -2,
    now: (run) => run.deck.filter((c) => c.level < MAX_LEVEL).sort((a, b) => a.level - b.level).slice(0, 2).forEach((c) => c.level++) },
  { id: "gauntlet", name: "The Gauntlet", boon: "Win, and a lost heart returns (or 10 gold, if you have them all).", cost: "The boss has one more twist.", twists: 1 },
  { id: "hoard", name: "The Hoard", boon: "Gold, now: 10, and 2 more for every boss beaten.", cost: "The boss hits 20% harder.", dmg: 1.2, now: (run) => (run.gold += 10 + 2 * (run.stage - 1)) },
  { id: "library", name: "The Library", boon: "Eight choices instead of six.", cost: "Each is between two cards, not three.", rounds: 2, offer: 2 },
  { id: "bloodgate", name: "The Blood Gate", boon: "Your three highest cards go up a level at once.", cost: "You lose a heart.", needs: (run) => run.lives > 1,
    now: (run) => { run.lives--; run.deck.filter((c) => c.level < MAX_LEVEL).sort((a, b) => b.level - a.level).slice(0, 3).forEach((c) => c.level++); } },
];
const routeOf = (run) => ROUTES.find((r) => r.id === run.route) ?? ROUTES[0];
/** How many choices this stage has, by the road taken. */
export const roundsOf = (run) => RUN.rounds + (routeOf(run).rounds ?? 0);

/** Twists a boss can have. Each changes the boss it lands on; `text` is what the player is told. */
export const AFFIXES = [
  { id: "armoured", name: "Armoured", text: "+40 Armour.", apply: (b) => (b.armor += 40) },
  { id: "warded", name: "Warded", text: "+40 Resistance.", apply: (b) => (b.resist += 40) },
  { id: "colossal", name: "Colossal", text: "30% more health.", apply: (b) => (b.hp = Math.round(b.hp * 1.3)) },
  { id: "frenzied", name: "Frenzied", text: "Attacks 25% faster.", apply: (b) => (b.interval *= 0.8) },
  { id: "brutal", name: "Brutal", text: "Its blows hit 25% harder.", apply: (b) => (b.dmg *= 1.25) },
  { id: "regenerating", name: "Regenerating", text: "Heals a little every 5 seconds.", apply: (b) => (b.spells = [...b.spells, { name: "Regrowth", every: 5, heal: 3 }]) },
  { id: "steadfast", name: "Steadfast", text: "Stuns on it last half as long.", apply: (b) => (b.stunResist = 0.5) },
  { id: "purging", name: "Purging", text: "Every 8 seconds it shakes off half of every ailment.", apply: (b) => (b.spells = [...b.spells, { name: "Purge", every: 8, purge: 0.5 }]) },
  { id: "impatient", name: "Impatient", text: "Grows enraged 20 seconds sooner.", apply: (b) => (b.enrageEarly = 20) },
];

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

/** The boss waiting at the end of a stage, scaled to it, with its twists. */
export function bossFor(run, stage = run.stage) {
  const order = run.bosses;
  const def = BOSSES.find((b) => b.id === order[(stage - 1) % order.length]);
  const lap = Math.floor((stage - 1) / order.length); // after every boss has been met once, they come round again, harder
  const tier = run.tier ?? 0;
  const scale = RUN.boss.dmg * RUN.boss.dmgGrow ** (stage - 1) * RUN.boss.lapDmg ** lap * (1 + RUN.tier.dmg * tier);
  const boss = { ...def, spells: [...def.spells], stage, scale, hp: Math.round(RUN.boss.hp * def.hp * RUN.boss.hpGrow ** (stage - 1) * RUN.boss.lapHp ** lap * (1 + RUN.tier.hp * tier)), dmg: def.dmg * scale, affixes: [] };
  // The road taken to this boss may have made it worse.
  const route = stage === run.stage ? routeOf(run) : ROUTES[0];
  if (route.hp) boss.hp = Math.round(boss.hp * route.hp);
  if (route.dmg) (boss.dmg *= route.dmg), (boss.scale *= route.dmg);
  // A taunted boss is tougher. Only the boss in front of you can be taunted.
  if (run.taunt && stage === run.stage) {
    boss.hp = Math.round(boss.hp * RUN.taunt.hp);
    boss.dmg *= RUN.taunt.dmg;
    boss.scale *= RUN.taunt.dmg;
    boss.taunted = true;
  }
  // Twists are the same every time you look at this boss: they depend on the run and the stage, not on dice already thrown.
  if (run.seed !== undefined) {
    const from = RUN.affixFrom - (tier >= 3 ? 1 : 0);
    const two = RUN.affixTwo - (tier >= 6 ? 3 : 0);
    const dice = mulberry((run.seed ^ Math.imul(stage, 0x85ebca6b)) >>> 0);
    const pool = [...AFFIXES];
    for (let n = (stage >= two ? 2 : stage >= from ? 1 : 0) + (route.twists ?? 0); n > 0; n--) {
      const affix = pool.splice(Math.floor(dice() * pool.length), 1)[0];
      affix.apply(boss);
      boss.affixes.push({ id: affix.id, name: affix.name, text: affix.text });
    }
  }
  return boss;
}

export function newRun(seed = (Math.random() * 2 ** 31) >>> 0, opts = {}) {
  const tier = Math.max(0, Math.min(RUN.tier.max, opts.tier ?? 0));
  const run = { v: 1, seed, rolls: 0, stage: 1, round: 1, weapon: null, deck: [], gold: RUN.startGold, rerolls: 0, offer: [], bosses: [], phase: "draft", last: null, kills: 0, picked: 0,
    tier, daily: opts.daily ?? null, lives: RUN.lives - (tier >= 8 ? 1 : 0), losses: 0, shop: [], best: { hit: 0, by: "" }, spent: 0 };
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
  const owned = new Map(run.deck.map((c) => [c.id, c.level]));
  // After every boss, before anything else: which road to the next one. The plain road is always there.
  if (run.stage >= 2 && run.round === 1 && !run.routed) {
    const others = ROUTES.slice(1).filter((r) => !r.needs || r.needs(run));
    const two = [];
    while (two.length < 2 && others.length) two.push(others.splice(Math.floor(roll(run) * others.length), 1)[0]);
    return void (run.offer = [ROUTES[0], ...two].map((r) => ({ route: r.id })));
  }
  // After the first boss comes one choice that is not a card like the others: a path.
  if (run.stage === 2 && run.round === 1 && !run.deck.some((c) => cardById(c.id)?.family === "path")) {
    return void (run.offer = CARDS.filter((c) => c.family === "path" && c.weapon === run.weapon).map((c) => ({ card: c.id, path: true })));
  }
  // Then, once for each boss beaten: tempt fate, or go on as usual.
  if (run.stage >= 2 && !run.gambled) return void (run.offer = [{ gamble: true }, { decline: true }]);
  const shrine = run.route === "shrine" && run.round === 1;
  run.offer = draw(run, routeOf(run).offer ?? RUN.offer, shrine ? "all" : run.round === 1 && run.stage >= RUN.keystoneFrom).map((card) => ({ card }));
}

/** Draw cards the way the run offers them: weighted by rarity, by what the deck is about, and by what it already holds. */
function draw(run, count, keystoneFirst = false) {
  const mine = tagsOf(run);
  const owned = new Map(run.deck.map((c) => [c.id, c.level]));
  // Skill cards wait for their skill, and path cards for their path.
  const open = (c) => c.family !== "path" && (!c.weapon || c.weapon === run.weapon) && (!c.needs || owned.has(c.needs));
  const pool = CARDS.filter((c) => open(c) && (owned.has(c.id) || opensAt(c) <= run.stage) && (owned.get(c.id) ?? 0) < MAX_LEVEL).map((c) => {
    const w = RUN.weights[c.rarity];
    const shared = Math.min(3, c.tags.filter((x) => mine.has(x)).length);
    return { c, weight: (w.base + w.stage * (run.stage - 1)) * (1 + RUN.kinship * shared) * (c.needs ? RUN.own : c.weapon ? 3 : 1) * (owned.has(c.id) ? 2.5 : 1) };
  });
  const out = [];
  for (let i = 0; i < count && pool.length; i++) {
    // The spoils of a boss: one of the first three is always a keystone.
    const from = (i === 0 || keystoneFirst === "all") && keystoneFirst && pool.some((x) => x.c.rarity === 3) ? pool.filter((x) => x.c.rarity === 3) : pool;
    let at = roll(run) * from.reduce((sum, x) => sum + x.weight, 0);
    let index = pool.indexOf(from.find((x) => (at -= x.weight) < 0) ?? from.at(-1));
    if (index < 0) index = pool.length - 1;
    out.push(pool[index].c.id);
    pool.splice(index, 1);
  }
  return out;
}

// ---------------------------------------------------------------- the pedlar

export const priceOf = (run, id) => Math.max(1, Math.round((RUN.shop.price[cardById(id).rarity] + RUN.shop.perStage * (run.stage - 1)) * (run.route === "market" ? 0.75 : 1)));

/** Sell a card back for half its price. A path, once chosen, is yours for good. */
export const sellValue = (run, id) => Math.max(1, Math.floor((RUN.shop.price[cardById(id).rarity] * (1 + 0.5 * ((run.deck.find((c) => c.id === id)?.level ?? 1) - 1))) / 2));
export function sell(run, id) {
  if (run.phase !== "draft" && run.phase !== "ready") return "The pedlar only trades between fights.";
  const at = run.deck.findIndex((c) => c.id === id);
  if (at < 0) return "You do not hold that card.";
  if (cardById(id).family === "path") return "Your path cannot be sold.";
  // Cards that need this one would be dead weight, but they stay: that is the seller's lookout.
  run.gold += sellValue(run, id);
  run.deck.splice(at, 1);
  return null;
}
export const heartCost = (run) => RUN.shop.heart.base + RUN.shop.heart.stage * (run.stage - 1);
const maxLives = (run) => RUN.lives - ((run.tier ?? 0) >= 8 ? 1 : 0);

/** New wares after every boss. They stay until the next boss falls. */
function stock(run) {
  run.shop = draw(run, RUN.shop.size).map((card) => ({ card, sold: false }));
}

/** Buy one of the pedlar's cards. One you already hold goes up a level. */
export function buy(run, index) {
  if (run.phase !== "draft" && run.phase !== "ready") return "The pedlar only trades between fights.";
  const item = run.shop?.[index];
  if (!item || item.sold) return "That is not for sale.";
  const cost = priceOf(run, item.card);
  if (run.gold < cost) return `That costs ${cost} gold.`;
  const mine = run.deck.find((c) => c.id === item.card);
  if (mine && mine.level >= MAX_LEVEL) return "That card is already at its highest level.";
  run.gold -= cost;
  run.spent += cost;
  if (mine) mine.level++;
  else run.deck.push({ id: item.card, level: 1 });
  item.sold = true;
  return null;
}

/** Dare the boss in front of you, or take it back. Decided before the fight. */
export function taunt(run) {
  if (run.phase !== "draft" && run.phase !== "ready") return "Too late for that.";
  run.taunt = !run.taunt;
  return null;
}

/** Buy back a lost heart. */
export function mend(run) {
  if (run.phase !== "draft" && run.phase !== "ready") return "The pedlar only trades between fights.";
  if (run.lives >= maxLives(run)) return "You have every heart you can hold.";
  const cost = heartCost(run);
  if (run.gold < cost) return `A heart costs ${cost} gold.`;
  run.gold -= cost;
  run.spent += cost;
  run.lives++;
  return null;
}

const advance = (run) => {
  run.round++;
  if (run.round > roundsOf(run)) (run.phase = "ready"), (run.offer = []);
  else deal(run);
};

/** Take one of the three. A card you already hold goes up a level instead. */
export function pick(run, index) {
  if (run.phase !== "draft") return "There is nothing to choose right now.";
  const o = run.offer[index];
  if (!o) return "That is not one of the choices.";
  if (o.route) {
    // Setting out: the road is chosen, what it gives is given, and the first cards are dealt.
    run.route = o.route;
    run.routed = true;
    routeOf(run).now?.(run);
    deal(run);
    if (run.round > roundsOf(run)) (run.phase = "ready"), (run.offer = []);
    return null;
  }
  if (o.decline) {
    run.gambled = true;
    deal(run);
    return null;
  }
  if (o.gamble) {
    // Fate does not look at your deck: any keystone, or any common, that could be offered to you at all.
    run.gambled = true;
    const lucky = roll(run) < RUN.gamble.keystone;
    const owned = new Map(run.deck.map((c) => [c.id, c.level]));
    const pool = CARDS.filter((c) => c.rarity === (lucky ? 3 : 0) && c.family !== "path" && (!c.weapon || c.weapon === run.weapon) && (!c.needs || owned.has(c.needs)) && (owned.get(c.id) ?? 0) < MAX_LEVEL);
    const card = pool[Math.floor(roll(run) * pool.length)];
    const mine = run.deck.find((c) => c.id === card.id);
    if (mine) mine.level++;
    else run.deck.push({ id: card.id, level: 1 });
    run.fate = { card: card.id, lucky, stage: run.stage };
    run.picked++;
    advance(run);
    return null;
  }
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
  if (run.offer[0]?.route) return "Choose a road first.";
  if (run.offer[0]?.gamble) return "Tempt fate, or decline.";
  run.gold += RUN.skipGold;
  advance(run);
  return null;
}

export const rerollCost = (run) => RUN.reroll + run.rerolls;
export const levelCost = (level) => RUN.level * level;

/** Pay for three different choices. */
export function reroll(run) {
  if (run.phase !== "draft" || run.offer[0]?.weapon || run.offer[0]?.path || run.offer[0]?.route || run.offer[0]?.gamble) return "There is nothing to reroll.";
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
  const result = simulate({ weapon: run.weapon, deck: run.deck, boss, seed: (run.seed ^ (run.stage * 7919) ^ Math.imul(run.losses ?? 0, 104729)) >>> 0, gold: run.gold, stage: run.stage, lost: Math.max(0, maxLives(run) - (run.lives ?? maxLives(run))) });
  // For the records: the hardest single blow of the run.
  for (const e of result.log) if ((e.k === "atk" || e.k === "proc" || e.k === "skillhit") && e.v > (run.best?.hit ?? 0)) run.best = { hit: e.v, by: e.from ?? WEAPONS.find((w) => w.id === run.weapon).name };
  const goldPct = run.deck.reduce((sum, c) => sum + (cardById(c.id).s?.gold ?? 0) * (1 + 0.5 * (c.level - 1)), 0);
  // The purse, line by line: each line is shown and counted up after the fight.
  const items = [];
  if (result.win) {
    const bounty = Math.round((RUN.winGold.base + RUN.winGold.stage * run.stage) * (1 + goldPct / 100));
    items.push(["Bounty", bounty]);
    if (boss.taunted) items.push(["Taunted", bounty]);
    if (result.found) items.push(["Found in the fight", result.found]);
    if (result.time < RUN.swift.under) items.push(["Swift kill", RUN.swift.gold]);
    if (result.heroHp >= result.heroMax * RUN.clean.above) items.push(["Barely scratched", RUN.clean.gold]);
    if (run.route === "gauntlet") {
      if (run.lives < maxLives(run)) run.lives++;
      else items.push(["The Gauntlet", 10]);
    }
    const interest = Math.min(RUN.interest.max, Math.floor(run.gold / RUN.interest.per));
    if (interest) items.push(["Interest on your gold", interest]);
  }
  const reward = items.reduce((sum, [, v]) => sum + v, 0);
  run.last = { stage: run.stage, boss: boss.id, win: result.win, time: result.time, reward, items, dealt: result.dealt, lostHeart: !result.win, taunted: !!boss.taunted };
  run.taunt = false;
  if (result.win) {
    run.kills++;
    run.gold += reward;
    run.stage++;
    run.route = null;
    run.routed = false;
    run.gambled = false;
    run.round = 1;
    run.rerolls = 0;
    run.phase = "draft";
    stock(run);
    deal(run);
  } else {
    run.losses = (run.losses ?? 0) + 1;
    run.lives = (run.lives ?? 1) - 1;
    if (run.lives > 0) {
      // Regroup: a few more choices, then the same boss again.
      run.round = roundsOf(run) - RUN.regroup + 1;
      run.rerolls = 0;
      run.phase = "draft";
      deal(run);
    } else run.phase = "dead";
  }
  return { ...result, boss, reward };
}
