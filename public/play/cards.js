// Every card in the game. A card is a passive ability: once it is in your deck it works by
// itself in every fight. Nobody could write five hundred of them one by one and keep them
// fair, so most are built here from parts:
//
//   plain cards      one stat, a little better                       "Might"
//   trigger cards    WHEN something happens, DO something            "Deadly Embers"
//   scaling cards    a stat that grows WITH something                "Bloodscent Might"
//   stance cards     a stat that is on WHILE something is true       "Cornered Fury"
//   weapon cards     only offered to one weapon
//   keystones        rare cards that bend the rules, written by hand
//
// The parts are chosen so that cards lean on each other: a card that applies Bleed makes
// every card that counts Bleed better.
//
// A card has levels 1 to 5. Every number on it grows by half its first value per level.

export const RARITY = ["Common", "Uncommon", "Rare", "Keystone"];
export const MAX_LEVEL = 5;
export const scale = (v, level) => v * (1 + 0.5 * (level - 1));

export const WEAPONS = [
  { id: "sword", name: "Sword", dmg: 10, interval: 1.0, kind: "phys", crit: 10, text: "Quick and sharp. Every hit opens a wound.", perk: "Each hit applies 1 Bleed." },
  { id: "wand", name: "Wand", dmg: 15, interval: 1.4, kind: "magic", crit: 5, text: "Its bolts are spells: armour does nothing against them.", perk: "Deals magic damage. Each hit applies 1 Burn." },
  { id: "hammer", name: "Hammer", dmg: 24, interval: 2.0, kind: "phys", crit: 5, text: "Slow, heavy, and it rings the boss's skull.", perk: "Every 3rd hit stuns the boss for 0.7 seconds." },
];

/** What the words on a card mean. Shown when a word is tapped. */
export const WORDS = {
  Bleed: "The boss loses health every second for each stack. Stacks slowly close.",
  Burn: "Magic damage every second for each stack. Burns out fast.",
  Poison: "A little damage every second for each stack. Never wears off.",
  Shock: "The boss takes 2% more damage for each stack (up to 30).",
  Chill: "The boss attacks and casts 2.5% slower for each stack (up to 20).",
  Stun: "The boss can do nothing at all.",
  Fury: "You deal 2% more damage for each stack, until the fight ends.",
  Haste: "You attack 2% faster for each stack, until the fight ends.",
  Focus: "1.5% more chance to crit for each stack, until the fight ends.",
  Shield: "Soaks up damage before your health does.",
  Armour: "Cuts physical damage you take.",
  Resistance: "Cuts magic damage you take.",
  Thorns: "Damage the boss takes each time it hits you.",
};

// ---------------------------------------------------------------- the stats a card can touch

/** name, how it is written, and how much of it one ordinary card is worth. */
export const STATS = {
  dmg: { name: "damage", unit: "%", worth: 14, noun: "Might" },
  speed: { name: "attack speed", unit: "%", worth: 10, noun: "Swiftness" },
  crit: { name: "crit chance", unit: "%", worth: 7, noun: "Precision" },
  critMult: { name: "crit damage", unit: "%", worth: 30, noun: "Brutality" },
  hp: { name: "max health", unit: "", worth: 22, noun: "Vitality" },
  armor: { name: "Armour", unit: "", worth: 18, noun: "Iron" },
  resist: { name: "Resistance", unit: "", worth: 18, noun: "Warding" },
  dodge: { name: "dodge chance", unit: "%", worth: 6, noun: "Evasion" },
  block: { name: "block chance", unit: "%", worth: 8, noun: "Bulwark" },
  steal: { name: "life steal", unit: "%", worth: 4, noun: "Thirst" },
  regen: { name: "health a second", unit: "", worth: 1.2, noun: "Renewal" },
  thorns: { name: "Thorns", unit: "", worth: 3, noun: "Barbs" },
  bleedP: { name: "Bleed damage", unit: "%", worth: 30, noun: "Serration" },
  burnP: { name: "Burn damage", unit: "%", worth: 30, noun: "Kindling" },
  poisonP: { name: "Poison damage", unit: "%", worth: 30, noun: "Toxins" },
  magicP: { name: "magic damage", unit: "%", worth: 18, noun: "Sorcery" },
  physP: { name: "physical damage", unit: "%", worth: 18, noun: "Savagery" },
  gold: { name: "gold from bosses", unit: "%", worth: 25, noun: "Avarice" },
  shield0: { name: "Shield at the start of a fight", unit: "", worth: 18, noun: "Aegis" },
  healP: { name: "healing", unit: "%", worth: 25, noun: "Benediction" },
  flat: { name: "damage on every hit", unit: "", worth: 2, noun: "Weight" },
  fury0: { name: "Fury at the start of a fight", unit: "", worth: 5, noun: "Bloodlust" },
  haste0: { name: "Haste at the start of a fight", unit: "", worth: 4, noun: "Momentum" },
  focus0: { name: "Focus at the start of a fight", unit: "", worth: 4, noun: "Keen Eye" },
  spellRes: { name: "less damage from spells", unit: "%", worth: 14, noun: "Spellguard" },
  physRes: { name: "less damage from blows", unit: "%", worth: 9, noun: "Toughness" },
  linger: { name: "slower fading of what you inflict", unit: "%", worth: 25, noun: "Lingering" },
};

const TAGS_OF_STAT = { crit: ["crit"], critMult: ["crit"], armor: ["armour"], resist: ["spell"], dodge: ["dodge"], block: ["block"], steal: ["heal"], regen: ["heal"], healP: ["heal"], thorns: ["thorns"], bleedP: ["bleed"], burnP: ["burn"], poisonP: ["poison"], magicP: ["magic"], physP: ["phys"], gold: ["gold"], shield0: ["shield"], fury0: ["fury"], haste0: ["haste"], focus0: ["focus", "crit"], spellRes: ["spell"], speed: ["speed"], hp: ["health"] };

const cards = [];
const add = (c) => cards.push({ rarity: 0, tags: [], ...c });
const fmt = (v) => (Math.abs(v) >= 10 || Number.isInteger(v) ? String(Math.round(v)) : String(Math.round(v * 10) / 10));

// ---------------------------------------------------------------- plain cards

for (const [stat, def] of Object.entries(STATS)) {
  add({ id: "s-" + stat, name: def.noun, family: "plain", tags: TAGS_OF_STAT[stat] ?? [], s: { [stat]: def.worth } });
}

// ---------------------------------------------------------------- trigger cards: WHEN x, DO y

/** `every` is roughly how many seconds pass between one firing and the next: rarer triggers do more. */
const WHEN = [
  { id: "hit", adj: "Striking", text: "On hit", every: 1.2, tags: [] },
  { id: "crit", adj: "Deadly", text: "On crit", every: 4, tags: ["crit"] },
  { id: "nth3", adj: "Rhythmic", text: "Every 3rd attack", every: 3.6, n: 3, tags: [] },
  { id: "nth5", adj: "Patient", text: "Every 5th attack", every: 6, n: 5, tags: [] },
  { id: "hurt", adj: "Vengeful", text: "When the boss hits you", every: 2, tags: ["hurt"] },
  { id: "hurtSpell", adj: "Spellscarred", text: "When a spell hurts you", every: 6, tags: ["spell", "hurt"] },
  { id: "bossCast", adj: "Counterspell", text: "When the boss casts a spell", every: 6, tags: ["spell"] },
  { id: "dodge", adj: "Elusive", text: "When you dodge", every: 9, tags: ["dodge"], rarity: 1 },
  { id: "block", adj: "Stalwart", text: "When you block", every: 8, tags: ["block"], rarity: 1 },
  { id: "sec3", adj: "Steady", text: "Every 3 seconds", every: 3, n: 3, tags: [] },
  { id: "sec7", adj: "Tidal", text: "Every 7 seconds", every: 7, n: 7, tags: [] },
  { id: "start", adj: "Opening", text: "When the fight starts", every: 14, tags: [] },
  { id: "low", adj: "Desperate", text: "The first time you fall below half health", every: 16, tags: ["lowhp"], rarity: 1 },
  { id: "healed", adj: "Grateful", text: "When you are healed (once a second)", every: 2.5, tags: ["heal"], rarity: 1 },
  { id: "shieldBreak", adj: "Shattering", text: "When your Shield breaks", every: 10, tags: ["shield"], rarity: 1 },
  { id: "stun", adj: "Opportunist", text: "When the boss is stunned", every: 8, tags: ["stun"], rarity: 1 },
  { id: "selfHurt", adj: "Masochist", text: "When you hurt yourself", every: 3, tags: ["blood"], rarity: 1 },
];

/** `per` is how much it does for each second of `every`. `whole` effects come in whole numbers, so cheap triggers get a chance instead. */
const DO = [
  { id: "dmg", noun: "Blow", per: 9, tags: ["phys"], text: (v) => `deal ${fmt(v)}% of your weapon's damage` },
  { id: "bolt", noun: "Spark", per: 9, tags: ["magic"], text: (v) => `deal ${fmt(v)}% of your weapon's damage as magic` },
  { id: "bleed", noun: "Wounds", per: 0.45, whole: true, tags: ["bleed"], text: (v) => `apply ${v} Bleed` },
  { id: "burn", noun: "Embers", per: 0.5, whole: true, tags: ["burn"], text: (v) => `apply ${v} Burn` },
  { id: "poison", noun: "Venom", per: 0.5, whole: true, tags: ["poison"], text: (v) => `apply ${v} Poison` },
  { id: "shock", noun: "Storm", per: 0.3, whole: true, tags: ["shock"], text: (v) => `apply ${v} Shock` },
  { id: "chill", noun: "Frost", per: 0.3, whole: true, tags: ["chill"], text: (v) => `apply ${v} Chill` },
  { id: "heal", noun: "Mending", per: 0.9, tags: ["heal"], text: (v) => `heal ${fmt(v)}` },
  { id: "shield", noun: "Ward", per: 1.1, tags: ["shield"], text: (v) => `gain ${fmt(v)} Shield` },
  { id: "fury", noun: "Fury", per: 0.22, whole: true, tags: ["fury"], text: (v) => `gain ${v} Fury` },
  { id: "haste", noun: "Haste", per: 0.18, whole: true, tags: ["haste", "speed"], text: (v) => `gain ${v} Haste` },
  { id: "focus", noun: "Focus", per: 0.2, whole: true, tags: ["focus", "crit"], text: (v) => `gain ${v} Focus` },
  { id: "stun", noun: "Daze", per: 0.045, tags: ["stun"], rarity: 1, min: 3, text: (v) => `stun the boss for ${fmt(v)}s` },
  { id: "extra", noun: "Echo", per: 5, chanceOnly: true, tags: ["speed"], rarity: 1, text: () => `attack again at once` },
  { id: "gold", noun: "Greed", per: 0.07, whole: true, tags: ["gold"], rarity: 1, text: (v) => `find ${v} gold` },
  { id: "blood", noun: "Bloodletting", per: 16, tags: ["blood", "phys"], rarity: 1, text: (v) => `lose 2% of your health and deal ${fmt(v)}% of your weapon's damage` },
];

const SKIP = new Set(["healed:heal", "stun:stun", "selfHurt:blood", "shieldBreak:shield", "start:extra", "low:extra", "start:gold", "low:gold", "hit:extra"]);

for (const w of WHEN) {
  for (const d of DO) {
    if (SKIP.has(`${w.id}:${d.id}`) || (d.min && w.every < d.min)) continue;
    let v = d.per * w.every;
    let chance = 100;
    if (d.chanceOnly) (chance = Math.min(100, Math.round(v))), (v = 1);
    else if (d.whole && v < 1) (chance = Math.max(10, Math.round((v * 100) / 5) * 5)), (v = 1);
    else if (d.whole) v = Math.round(v);
    else if (d.id === "stun") v = Math.min(1.2, Math.round(v * 10) / 10);
    else v = Math.round(v);
    add({ id: `t-${w.id}-${d.id}`, name: `${w.adj} ${d.noun}`, family: "trigger", rarity: (w.rarity ?? 0) + (d.rarity ?? 0), tags: [...new Set([...w.tags, ...d.tags])], tr: [{ on: w.id, n: w.n, chance, act: d.id, v, whole: !!d.whole }] });
  }
}

// ---------------------------------------------------------------- scaling cards: a stat that grows WITH something

/** `typical` is how much of the thing a deck built around it usually has. */
const WITH = [
  { id: "missing", adj: "Wounded", text: "1% of your health that is missing", typical: 40, tags: ["lowhp"] },
  { id: "bleed", adj: "Bloodscent", text: "Bleed on the boss", typical: 14, tags: ["bleed"] },
  { id: "burn", adj: "Pyre", text: "Burn on the boss", typical: 9, tags: ["burn"] },
  { id: "poison", adj: "Plague", text: "Poison on the boss", typical: 18, tags: ["poison"] },
  { id: "shock", adj: "Stormcharged", text: "Shock on the boss", typical: 10, tags: ["shock"] },
  { id: "chill", adj: "Winter's", text: "Chill on the boss", typical: 8, tags: ["chill"] },
  { id: "shield", adj: "Warded", text: "point of Shield you hold", typical: 14, tags: ["shield"] },
  { id: "fury", adj: "Raging", text: "Fury you have", typical: 10, tags: ["fury"] },
  { id: "haste", adj: "Racing", text: "Haste you have", typical: 9, tags: ["haste"] },
  { id: "focus", adj: "Intent", text: "Focus you have", typical: 9, tags: ["focus"] },
  { id: "cards", adj: "Collector's", text: "card in your deck", typical: 14, tags: [] },
  { id: "gold", adj: "Gilded", text: "gold you are carrying", typical: 14, tags: ["gold"] },
  { id: "stage", adj: "Veteran's", text: "boss you have beaten", typical: 3, tags: [] },
  { id: "armor", adj: "Ironclad", text: "Armour you have", typical: 30, tags: ["armour"] },
  { id: "time", adj: "Enduring", text: "second the fight has lasted", typical: 18, tags: [] },
  { id: "levels", adj: "Scholar's", text: "level on your cards above the first", typical: 5, tags: [] },
];
const GROWS = ["dmg", "speed", "crit", "critMult", "steal", "dodge", "armor", "thorns", "regen", "block"];
const NOT = new Set(["armor:armor", "haste:speed", "focus:crit", "fury:dmg", "missing:regen"]);

for (const src of WITH) {
  for (const stat of GROWS) {
    if (NOT.has(`${src.id}:${stat}`)) continue;
    const per = Math.round(((STATS[stat].worth * 1.25) / src.typical) * 100) / 100;
    add({ id: `x-${src.id}-${stat}`, name: `${src.adj} ${STATS[stat].noun}`, family: "scaling", rarity: ["cards", "gold", "stage", "levels", "time"].includes(src.id) ? 2 : 1, tags: [...new Set([...src.tags, ...(TAGS_OF_STAT[stat] ?? [])])], sc: [{ stat, per, src: src.id }] });
  }
}

// ---------------------------------------------------------------- stance cards: a stat that is on WHILE something is true

const WHILE = [
  { id: "high", adj: "Confident", text: "While you are above 80% health", tags: [] },
  { id: "low", adj: "Cornered", text: "While you are below half health", tags: ["lowhp"] },
  { id: "exec", adj: "Merciless", text: "While the boss is below 30% health", tags: [] },
  { id: "fresh", adj: "Ambusher's", text: "While the boss is above 70% health", tags: [] },
  { id: "stunned", adj: "Cruel", text: "While the boss is stunned", tags: ["stun"], mult: 2 },
  { id: "shielded", adj: "Guarded", text: "While you have Shield", tags: ["shield"] },
  { id: "early", adj: "Sudden", text: "For the first 6 seconds of a fight", tags: [], mult: 1.6 },
  { id: "late", adj: "Relentless", text: "After 15 seconds of a fight", tags: [] },
  { id: "bleeding", adj: "Bloodhound's", text: "While the boss has 10 or more Bleed", tags: ["bleed"] },
  { id: "burning", adj: "Scorcher's", text: "While the boss has 8 or more Burn", tags: ["burn"] },
  { id: "poisoned", adj: "Poisoner's", text: "While the boss has 12 or more Poison", tags: ["poison"] },
  { id: "shocked", adj: "Stormcaller's", text: "While the boss has 8 or more Shock", tags: ["shock"] },
  { id: "chilled", adj: "Frostbound", text: "While the boss has 6 or more Chill", tags: ["chill"] },
];
const STANCE = ["dmg", "speed", "crit", "critMult", "steal", "dodge", "armor", "regen"];

for (const c of WHILE) {
  for (const stat of STANCE) {
    add({ id: `w-${c.id}-${stat}`, name: `${c.adj} ${STATS[stat].noun}`, family: "stance", rarity: 1, tags: [...new Set([...c.tags, ...(TAGS_OF_STAT[stat] ?? [])])], cd: [{ cond: c.id, stat, v: Math.round(STATS[stat].worth * 1.7 * (c.mult ?? 1) * 10) / 10 }] });
  }
}

// ---------------------------------------------------------------- weapon cards

const weapon = (weaponId, id, name, tags, body, text) => add({ id: `${weaponId}-${id}`, name, family: "weapon", weapon: weaponId, rarity: 1, tags, text, ...body });
weapon("sword", "veins", "Open Veins", ["bleed"], { fl: { swordBleed: 1 } }, (l) => `Your sword applies ${1 + l} Bleed on each hit instead of 1.`);
weapon("sword", "flurry", "Flurry", ["speed"], { s: { speed: 18 } });
weapon("sword", "riposte", "Riposte", ["dodge", "block"], { tr: [{ on: "dodge", chance: 100, act: "extra", v: 1 }, { on: "block", chance: 100, act: "extra", v: 1 }], s: { dodge: 4 } }, (l) => `+${fmt(scale(4, l))}% dodge chance. When you dodge or block, attack again at once.`);
weapon("sword", "duelist", "Duelist", ["crit"], { s: { crit: 8, critMult: 20 } });
weapon("sword", "thousand", "Thousand Cuts", ["bleed"], { sc: [{ stat: "speed", per: 1.2, src: "bleed" }] });
weapon("sword", "edge", "Bleeding Edge", ["bleed", "crit"], { tr: [{ on: "crit", chance: 100, act: "bleed", v: 3, whole: true }] });
weapon("wand", "ignite", "Ignite", ["burn"], { fl: { wandBurn: 1 } }, (l) => `Your wand applies ${1 + l} Burn on each hit instead of 1.`);
weapon("wand", "surge", "Arcane Surge", ["magic"], { s: { magicP: 30 } });
weapon("wand", "chain", "Chain Lightning", ["shock"], { tr: [{ on: "hit", chance: 100, act: "shock", v: 1, whole: true }] });
weapon("wand", "barrier", "Mana Barrier", ["shield"], { tr: [{ on: "hit", chance: 100, act: "shield", v: 2 }] });
weapon("wand", "overchannel", "Overchannel", ["blood", "magic"], { tr: [{ on: "hit", chance: 100, act: "self", v: 2 }], s: { magicP: 45 } }, (l) => `+${fmt(scale(45, l))}% magic damage. Each bolt costs you 2% of your health.`);
weapon("wand", "frostbolt", "Frostbolt", ["chill"], { tr: [{ on: "nth3", n: 3, chance: 100, act: "chill", v: 3, whole: true }] });
weapon("hammer", "quake", "Earthshaker", ["stun"], { fl: { hammerStun: 0.3 } }, (l) => `Your hammer's stun lasts ${fmt(scale(0.3, l))}s longer.`);
weapon("hammer", "crush", "Crushing Weight", ["phys"], { s: { physP: 28 } });
weapon("hammer", "windup", "Wind-up", ["crit"], { s: { critMult: 60 } });
weapon("hammer", "anvil", "Anvil", ["armour"], { s: { armor: 25, hp: 15 } });
weapon("hammer", "sunder", "Sunder", ["phys"], { tr: [{ on: "hit", chance: 100, act: "shock", v: 2, whole: true }] });
weapon("hammer", "aftershock", "Aftershock", ["stun"], { tr: [{ on: "stun", chance: 100, act: "dmg", v: 60 }] });

// ---------------------------------------------------------------- keystones: rare cards that bend the rules

const key = (id, name, tags, body, text) => add({ id: "k-" + id, name, family: "keystone", rarity: 3, tags, text, ...body });
const up = (v, l) => fmt(scale(v, l));
key("bloodprice", "Blood Price", ["blood"], { more: 40, tr: [{ on: "hit", chance: 100, act: "self", v: 3, fixed: true }] }, (l) => `Deal ${up(40, l)}% more damage. Every hit of yours costs you 3% of your health.`);
key("spellscar", "Spellscar", ["spell", "hurt"], { tr: [{ on: "hurtSpell", chance: 100, act: "buff", stat: "more", v: 35, dur: 4 }] }, (l) => `After a spell hurts you, deal ${up(35, l)}% more damage for 4 seconds.`);
key("glass", "Glass Cannon", ["lowhp"], { more: 60, fl: { hpMul: 0.5 } }, (l) => `Deal ${up(60, l)}% more damage. Your max health is halved.`);
key("unbroken", "Cold Blood", [], { more: 35, fl: { noCrit: 1 } }, (l) => `Deal ${up(35, l)}% more damage. You can never crit.`);
key("second", "Second Wind", ["lowhp", "heal"], { fl: { cheat: 30 } }, (l) => `The first blow that would kill you leaves you at ${up(30, l)}% health instead.`);
key("everburn", "Everburning", ["burn", "blood"], { fl: { burnStays: 1, selfBurn: 1 }, s: { burnP: 20 } }, (l) => `Your Burn never burns out, and deals ${up(20, l)}% more. You lose 1% of your health every second.`);
key("hemorrhage", "Hemorrhage", ["bleed"], { fl: { bleedFast: 1 }, s: { bleedP: 10 } }, (l) => `Bleed hurts the boss twice a second instead of once. +${up(10, l)}% Bleed damage.`);
key("thunder", "Thunderstruck", ["crit", "shock", "stun"], { tr: [{ on: "crit", chance: 100, act: "shock", v: 3, whole: true }, { on: "crit", chance: 100, act: "stun", v: 0.15 }] }, (l) => `Your crits apply ${Math.round(scale(3, l))} Shock and stun the boss for ${up(0.15, l)}s.`);
key("mirror", "Mirror Skin", ["spell"], { fl: { reflect: 50 } }, (l) => `${up(50, l)}% of the damage a spell would do to you is done to the boss as well.`);
key("vampire", "Blood Drinker", ["heal", "bleed", "burn", "poison"], { fl: { dotSteal: 12 } }, (l) => `You heal for ${up(12, l)}% of the damage your Bleed, Burn and Poison do.`);
key("overflow", "Overflowing", ["heal", "shield"], { fl: { overheal: 60 } }, (l) => `${up(60, l)}% of healing you get at full health becomes Shield.`);
key("twin", "Twin Strike", ["speed"], { fl: { twin: 45 } }, (l) => `Every attack hits a second time for ${up(45, l)}% damage.`);
key("slow", "Slow and Certain", [], { more: 70, fl: { slow: 40 } }, (l) => `Deal ${up(70, l)}% more damage. You attack 40% slower.`);
key("frenzy", "Frenzy", ["haste", "blood", "speed"], { tr: [{ on: "hit", chance: 100, act: "haste", v: 1, whole: true }, { on: "hit", chance: 100, act: "self", v: 1, fixed: true }], fl: { hasteCap: 15 } }, (l) => `Every hit gives ${Math.round(scale(1, l))} Haste and costs you 1% of your health. You can hold 15 more Haste.`);
key("execute", "Executioner", [], { fl: { execute: 7 } }, (l) => `The boss dies outright when it falls below ${up(7, l)}% health.`);
key("gambit", "Opening Gambit", [], { fl: { firstHit: 350 } }, (l) => `Your first hit of every fight deals ${up(350, l)}% more damage and always crits.`);
key("maiden", "Iron Maiden", ["thorns", "bleed", "hurt"], { s: { thorns: 5 }, fl: { thornsBleed: 2 } }, (l) => `+${up(5, l)} Thorns. When the boss hits you it takes ${Math.round(scale(2, l))} Bleed.`);
key("timethief", "Time Thief", ["speed", "spell"], { s: { speed: 12 }, fl: { bossSlow: 12 } }, (l) => `You attack ${up(12, l)}% faster, and the boss does everything ${up(12, l)}% slower.`);
key("gambler", "Loaded Dice", ["crit"], { fl: { gamble: 1 }, s: { critMult: 40 } }, (l) => `+${up(40, l)}% crit damage. Every hit of yours deals anything from half to double its damage.`);
key("martyr", "Martyr", ["fury", "hurt", "lowhp"], { fl: { martyr: 1 } }, (l) => `Gain ${Math.round(scale(1, l))} Fury for every 5% of your health you lose.`);
key("stone", "Stoneform", ["armour", "spell"], { s: { armor: 45, resist: 45 }, fl: { slow: 20 } }, (l) => `+${up(45, l)} Armour and Resistance. You attack 20% slower.`);
key("overload", "Overload", ["shock", "magic"], { fl: { overload: 180 } }, (l) => `When Shock on the boss reaches 20, it all discharges: ${up(180, l)}% of your weapon's damage as magic.`);
key("detonate", "Detonate", ["burn"], { fl: { detonate: 3 } }, (l) => `When Burn on the boss reaches 25, it all explodes for ${up(3, l)} magic damage a stack.`);
key("rupture", "Rupture", ["bleed", "crit"], { fl: { rupture: 2.5 } }, (l) => `Your crits tear half the boss's Bleed open at once, for ${up(2.5, l)} damage a stack.`);
key("frozen", "Frozen Solid", ["chill", "stun"], { fl: { freeze: 1.5 } }, (l) => `When Chill on the boss reaches 20, it freezes: stunned for ${up(1.5, l)}s, and the Chill is used up.`);
key("midas", "Midas Touch", ["gold"], { s: { gold: 80 }, fl: { lessDmg: 12 } }, (l) => `+${up(80, l)}% gold from bosses. You deal 12% less damage.`);
key("laststand", "Last Stand", ["lowhp", "heal"], { cd: [{ cond: "dying", stat: "more", v: 60 }, { cond: "dying", stat: "steal", v: 20 }] }, (l) => `While below 30% health: deal ${up(60, l)}% more damage and steal ${up(20, l)}% of it as life.`);
key("perfect", "Untouched", [], { cd: [{ cond: "full", stat: "more", v: 45 }] }, (l) => `While at full health, deal ${up(45, l)}% more damage.`);
key("venomlord", "Septic", ["poison", "shock"], { fl: { septic: 25 } }, (l) => `Each time your Poison hurts the boss there is a ${up(25, l)}% chance it applies 1 Shock.`);
key("critdot", "Festering Wounds", ["crit", "bleed", "burn", "poison"], { fl: { dotCrit: 1 }, s: { crit: 3 } }, (l) => `Your Bleed, Burn and Poison can crit. +${up(3, l)}% crit chance.`);
key("bulwark", "Living Fortress", ["shield", "armour"], { fl: { shieldRegen: 3 } }, (l) => `Gain ${up(3, l)} Shield every second. You no longer heal.`);
key("mage", "Battle Mage", ["magic", "phys"], { fl: { convert: 1 }, s: { magicP: 15 } }, (l) => `Your weapon's hits deal magic damage, which ignores Armour. +${up(15, l)}% magic damage.`);
key("pain", "Pain Engine", ["blood", "fury"], { tr: [{ on: "selfHurt", chance: 100, act: "fury", v: 1, whole: true }, { on: "selfHurt", chance: 100, act: "heal", v: 1 }] }, (l) => `When you hurt yourself, gain ${Math.round(scale(1, l))} Fury and heal ${up(1, l)}.`);
key("echoes", "Aftermath", ["speed"], { s: { dmg: 8 }, tr: [{ on: "nth3", n: 3, chance: 100, act: "extra", v: 1, fixed: true }] }, (l) => `Every 3rd attack, attack again at once. +${up(8, l)}% damage.`);
key("colossus", "Colossus", ["health"], { s: { hp: 80 }, fl: { hpDmg: 4 } }, (l) => `+${up(80, l)} max health. Your hits deal extra damage equal to ${up(4, l)}% of your max health.`);

// ---------------------------------------------------------------- reading a card

const AFTER = { on: "When", sc: "for each", cd: "While" };

/** What a card says at a level, in one or two short sentences. */
export function describe(card, level = 1) {
  if (card.text) return card.text(level);
  const out = [];
  for (const [stat, v] of Object.entries(card.s ?? {})) out.push(`+${fmt(scale(v, level))}${STATS[stat].unit} ${STATS[stat].name}.`);
  for (const x of card.sc ?? []) out.push(`+${fmt(scale(x.per, level))}${STATS[x.stat].unit} ${STATS[x.stat].name} for each ${WITH.find((w) => w.id === x.src).text}.`);
  for (const c of card.cd ?? []) out.push(`${WHILE.find((w) => w.id === c.cond).text}: +${fmt(scale(c.v, level))}${STATS[c.stat].unit} ${STATS[c.stat].name}.`);
  for (const t of card.tr ?? []) {
    const when = WHEN.find((w) => w.id === t.on);
    const what = DO.find((d) => d.id === t.act);
    const { v, chance } = amount(t, level);
    out.push(`${when.text}${chance < 100 ? `, ${chance}% chance to` : ":"} ${what.text(v)}.`);
  }
  return out.join(" ");
}

/** How much a trigger does at a level: a chance grows first, and what is left over becomes a bigger number. */
export function amount(t, level) {
  if (t.fixed) return { v: t.v, chance: t.chance };
  let chance = t.chance;
  let v = scale(t.v, level);
  if (t.chance < 100) {
    const grown = scale(t.chance, level);
    chance = Math.min(100, Math.round(grown));
    v = t.v * Math.max(1, grown / 100);
  }
  if (t.whole) v = Math.max(1, Math.round(v));
  return { v, chance };
}

export const CARDS = cards;
export const cardById = (id) => cards.find((c) => c.id === id);
export { WHEN, DO, WITH, WHILE, AFTER };
