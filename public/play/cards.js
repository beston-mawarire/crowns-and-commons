// Every card in the game. A card is a passive ability: once it is in your deck it works by
// itself in every fight. Nobody could write two thousand of them one by one and keep them
// fair, so most are built here from parts:
//
//   plain cards      one stat, a little better                       "Might"
//   trigger cards    WHEN something happens, DO something            "Deadly Embers"
//   scaling cards    a stat that grows WITH something                "Bloodscent Might"
//   stance cards     a stat that is on WHILE something is true       "Cornered Fury"
//   weapon cards     only offered to one weapon
//   keystones        rare cards that bend the rules, written by hand
//   skills           abilities that cast by themselves, each with a kind of damage  "Fireball"
//   skill cards      change one skill you hold: SKILLS x MODS                   "Frozen Fireball"
//   paths            one of three per weapon, chosen after the first boss       "Stormcaller"
//   path cards       only offered on that path
//
// And the cards that make other cards better, which is where the broken builds come from:
//
//   chains           applying one ailment also applies another          "Searing Rot"
//   resonances       every card with one trigger may fire twice         "Deadly Resonance"
//   adepts           every card that mentions a word counts as higher   "Burn Adept"
//   conversions      one stat is also added as another                  "Deadly Grace"
//   wraths           "more damage" while something is true; they multiply each other
//
// The parts are chosen so that cards lean on each other: a card that applies Bleed makes
// every card that counts Bleed better.
//
// A card has levels 1 to 5. Every number on it grows by half its first value per level.

export const RARITY = ["Common", "Uncommon", "Rare", "Keystone"];
export const MAX_LEVEL = 5;
export const scale = (v, level) => v * (1 + 0.5 * (level - 1));

export const WEAPONS = [
  { id: "sword", name: "Sword", dmg: 11, interval: 1.0, kind: "phys", el: "phys", crit: 12, text: "Quick and sharp. Every hit opens a wound.", perk: "Each hit applies 1 Bleed." },
  { id: "wand", name: "Wand", dmg: 15, interval: 1.4, kind: "magic", el: "fire", crit: 5, text: "Its bolts are fire: armour does nothing against them.", perk: "Deals fire damage. Each hit applies 1 Burn." },
  { id: "hammer", name: "Hammer", dmg: 21, interval: 2.0, kind: "phys", el: "phys", crit: 5, text: "Slow, heavy, and it rings the boss's skull.", perk: "Every 3rd hit stuns the boss for 0.7 seconds." },
];

/** What the words on a card mean. Shown when a word is tapped. */
export const WORDS = {
  Bleed: "Physical damage every second for each stack. Stacks slowly close. It hurts half again as much while the boss is stunned.",
  Burn: "Fire damage every second for each stack. Burns out fast. Each stack melts 1 of the boss's Armour and Resistance.",
  Poison: "A little damage every second for each stack. Never wears off. A poisoned boss is weak: it deals 0.75% less damage for each stack (up to 30%).",
  timed: "A timed card counts seconds: \"Every … seconds\", \"… seconds into the fight\", \"After … seconds\". Faster timed effects make all of them count faster.",
  Sunder: "The boss loses 2 Armour for each stack (up to 30). Below zero Armour, physical damage hurts it more. Physical crits deal 2% more for each stack.",
  Shock: "The boss takes 2% more damage for each stack (up to 30).",
  Chill: "The boss attacks and casts 2.5% slower for each stack (up to 20). Crits against it deal 2% more for each stack.",
  Stun: "The boss can do nothing at all. After a stun it cannot be stunned again for 1.5 seconds.",
  Fury: "You deal 2% more damage for each stack, until the fight ends.",
  Haste: "You attack 2% faster for each stack, until the fight ends.",
  Focus: "1.5% more chance to crit for each stack, until the fight ends.",
  Shield: "Soaks up damage before your health does. You can hold as much Shield as you have max health.",
  Armour: "Cuts physical damage you take.",
  Resistance: "Cuts magic damage you take.",
  Thorns: "Damage the boss takes each time it hits you.",
  Wither: "The boss deals 1.5% less damage for each stack (up to 20). Bleed, Burn and Poison on it deal 2% more for each stack.",
  Skill: "An ability that casts by itself, over and over. A skill is not an attack, and has its own kind of damage.",
  Path: "Your speciality, chosen once after the first boss. It opens cards nobody else is offered.",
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
  timerP: { name: "faster timed effects", unit: "%", worth: 12, noun: "Clockwork" },
  durP: { name: "longer temporary bonuses", unit: "%", worth: 20, noun: "Persistence" },
  double: { name: "chance to strike twice", unit: "%", worth: 8, noun: "Doublestrike" },
  echoP: { name: "chance for your cards' effects to happen twice", unit: "%", worth: 8, noun: "Reverberation" },
  multicast: { name: "chance to cast skills twice", unit: "%", worth: 10, noun: "Duplication" },
  fireP: { name: "fire damage", unit: "%", worth: 20, noun: "Flame" },
  coldP: { name: "cold damage", unit: "%", worth: 20, noun: "Rime" },
  lightP: { name: "lightning damage", unit: "%", worth: 20, noun: "Voltage" },
  shadowP: { name: "shadow damage", unit: "%", worth: 20, noun: "Gloom" },
  skillP: { name: "skill damage", unit: "%", worth: 18, noun: "Mastery" },
  cdr: { name: "faster skill cooldowns", unit: "%", worth: 12, noun: "Alacrity" },
  critSkill: { name: "crit chance for skills", unit: "%", worth: 10, noun: "Insight" },
  stunP: { name: "longer stuns", unit: "%", worth: 25, noun: "Concussion" },
  shieldP: { name: "more Shield from everything", unit: "%", worth: 25, noun: "Fortification" },
  ailP: { name: "Bleed, Burn and Poison damage", unit: "%", worth: 14, noun: "Affliction" },
};
/** "More damage" multiplies with everything else; it is not a stat a plain card can have. */
const MORE = { name: "more damage", unit: "%" };
const statOf = (k) => STATS[k] ?? MORE;

const TAGS_OF_STAT = { crit: ["crit"], critMult: ["crit"], armor: ["armour"], resist: ["spell"], dodge: ["dodge"], block: ["block"], steal: ["heal"], regen: ["heal"], healP: ["heal"], thorns: ["thorns"], bleedP: ["bleed"], burnP: ["burn"], poisonP: ["poison"], magicP: ["magic"], physP: ["phys"], gold: ["gold"], shield0: ["shield"], fury0: ["fury"], haste0: ["haste"], focus0: ["focus", "crit"], spellRes: ["spell"], speed: ["speed"], hp: ["health"] };

Object.assign(TAGS_OF_STAT, { timerP: ["time"], durP: ["time"], double: ["speed"], echoP: [], multicast: ["skill"], fireP: ["fire"], coldP: ["cold", "chill"], lightP: ["lightning", "shock"], shadowP: ["shadow", "wither"], skillP: ["skill"], cdr: ["skill"], critSkill: ["skill", "crit"], stunP: ["stun"], shieldP: ["shield"], ailP: ["bleed", "burn", "poison"] });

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
  { id: "sec3", adj: "Steady", text: "Every 3 seconds", every: 3, n: 3, tags: ["time"] },
  { id: "sec7", adj: "Tidal", text: "Every 7 seconds", every: 7, n: 7, tags: ["time"] },
  { id: "sec5", adj: "Measured", text: "Every 5 seconds", every: 5, n: 5, tags: ["time"] },
  { id: "sec12", adj: "Unhurried", text: "Every 12 seconds", every: 12, n: 12, tags: ["time"] },
  { id: "at10", adj: "Delayed", text: "10 seconds into the fight", every: 15, tags: ["time"] },
  { id: "at25", adj: "Fated", text: "25 seconds into the fight", every: 26, tags: ["time"], rarity: 1 },
  { id: "tick", adj: "Ticking", text: "When one of your timed cards fires", every: 4, tags: ["time"], rarity: 1 },
  // Moments that tie one kind of build to another: applying an ailment, gaining a stack.
  { id: "apbleed", adj: "Carving", text: "When you apply Bleed", every: 2.5, tags: ["bleed"], rarity: 1 },
  { id: "apburn", adj: "Kindling", text: "When you apply Burn", every: 2.5, tags: ["burn"], rarity: 1 },
  { id: "appoison", adj: "Envenoming", text: "When you apply Poison", every: 2.5, tags: ["poison"], rarity: 1 },
  { id: "apshock", adj: "Galvanic", text: "When you apply Shock", every: 2.5, tags: ["shock"], rarity: 1 },
  { id: "apchill", adj: "Rimebound", text: "When you apply Chill", every: 2.5, tags: ["chill"], rarity: 1 },
  { id: "apwither", adj: "Sapping", text: "When you apply Wither", every: 2.5, tags: ["wither"], rarity: 1 },
  { id: "apsunder", adj: "Splintering", text: "When you apply Sunder", every: 2.5, tags: ["sunder"], rarity: 1 },
  { id: "gotfury", adj: "Wrathful", text: "When you gain Fury", every: 3, tags: ["fury"], rarity: 1 },
  { id: "gothaste", adj: "Hurried", text: "When you gain Haste", every: 3, tags: ["haste"], rarity: 1 },
  { id: "gotfocus", adj: "Mindful", text: "When you gain Focus", every: 3, tags: ["focus"], rarity: 1 },
  { id: "start", adj: "Opening", text: "When the fight starts", every: 14, tags: [] },
  { id: "low", adj: "Desperate", text: "The first time you fall below half health", every: 16, tags: ["lowhp"], rarity: 1 },
  { id: "healed", adj: "Grateful", text: "When you are healed (once a second)", every: 2.5, tags: ["heal"], rarity: 1 },
  { id: "shieldBreak", adj: "Shattering", text: "When your Shield breaks", every: 10, tags: ["shield"], rarity: 1 },
  { id: "stun", adj: "Opportunist", text: "When the boss is stunned", every: 8, tags: ["stun"], rarity: 1 },
  { id: "selfHurt", adj: "Masochist", text: "When you hurt yourself", every: 3, tags: ["blood"], rarity: 1 },
  { id: "cast", adj: "Spellwoven", text: "When you cast a skill", every: 3.5, tags: ["skill"], rarity: 1 },
  { id: "fire", adj: "Fireborn", text: "When you hit with fire", every: 3, tags: ["fire"], rarity: 1 },
  { id: "cold", adj: "Frostborn", text: "When you hit with cold", every: 3.5, tags: ["cold"], rarity: 1 },
  { id: "light", adj: "Stormborn", text: "When you hit with lightning", every: 3.5, tags: ["lightning"], rarity: 1 },
  { id: "shadow", adj: "Duskborn", text: "When you hit with shadow", every: 3.5, tags: ["shadow"], rarity: 1 },
  { id: "skillCrit", adj: "Inspired", text: "When a skill crits", every: 9, tags: ["skill", "crit"], rarity: 1 },
  { id: "bossHalf", adj: "Finishing", text: "The first time the boss falls below half health", every: 16, tags: [], rarity: 1 },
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
  { id: "fireHit", noun: "Flare", per: 9, tags: ["fire", "magic"], text: (v) => `deal ${fmt(v)}% of your weapon's damage as fire` },
  { id: "coldHit", noun: "Icicle", per: 9, tags: ["cold", "magic"], text: (v) => `deal ${fmt(v)}% of your weapon's damage as cold` },
  { id: "lightHit", noun: "Bolt", per: 9, tags: ["lightning", "magic"], text: (v) => `deal ${fmt(v)}% of your weapon's damage as lightning` },
  { id: "shadowHit", noun: "Shade", per: 9, tags: ["shadow", "magic"], text: (v) => `deal ${fmt(v)}% of your weapon's damage as shadow` },
  { id: "wither", noun: "Blight", per: 0.3, whole: true, tags: ["wither", "shadow"], text: (v) => `apply ${v} Wither` },
  { id: "sunder", noun: "Ruin", per: 0.4, whole: true, tags: ["sunder", "phys"], text: (v) => `apply ${v} Sunder` },
  { id: "crush", noun: "Crush", per: 7, tags: ["sunder", "phys"], text: (v) => `deal ${fmt(v)}% of your weapon's damage, doubled against a boss with 5 or more Sunder` },
  { id: "fang", noun: "Fang", per: 7, tags: ["poison"], text: (v) => `deal ${fmt(v)}% of your weapon's damage as poison, doubled against a boss with 5 or more Poison` },
  { id: "wind", noun: "Winding", per: 0.11, fine: true, tags: ["time"], rarity: 1, text: (v) => `your timed cards jump ${fmt(v)}s ahead` },
  { id: "cool", noun: "Quickening", per: 0.11, fine: true, tags: ["skill"], rarity: 1, text: (v) => `your skills are ready ${fmt(v)}s sooner` },
];

const SKIP = new Set(["healed:heal", "stun:stun", "selfHurt:blood", "shieldBreak:shield", "start:extra", "low:extra", "start:gold", "low:gold", "hit:extra", "bossHalf:extra", "bossHalf:gold", "start:cool", "start:wind", "sec3:wind", "sec5:wind", "sec7:wind", "sec12:wind", "tick:wind", "tick:extra", "at10:extra", "at25:extra",
  "apbleed:bleed", "apburn:burn", "appoison:poison", "apshock:shock", "apchill:chill", "apwither:wither", "apsunder:sunder", "gotfury:fury", "gothaste:haste", "gotfocus:focus"]);

for (const w of WHEN) {
  for (const d of DO) {
    if (SKIP.has(`${w.id}:${d.id}`) || (d.min && w.every < d.min)) continue;
    let v = d.per * w.every;
    let chance = 100;
    if (d.chanceOnly) (chance = Math.min(100, Math.round(v))), (v = 1);
    else if (d.whole && v < 1) (chance = Math.max(10, Math.round((v * 100) / 5) * 5)), (v = 1);
    else if (d.whole) v = Math.round(v);
    else if (d.id === "stun") v = Math.min(1.2, Math.round(v * 10) / 10);
    else if (d.fine) v = Math.round(v * 10) / 10;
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
  { id: "wither", adj: "Blighted", text: "Wither on the boss", typical: 8, tags: ["wither"] },
  { id: "sunder", adj: "Sundering", text: "Sunder on the boss", typical: 10, tags: ["sunder"] },
  { id: "lost", adj: "Scarred", text: "heart you have lost", typical: 1.2, tags: [] },
  { id: "twists", adj: "Giant-killer's", text: "twist the boss has", typical: 1.2, tags: [] },
  { id: "skills", adj: "Arcanist's", text: "skill in your deck", typical: 3, tags: ["skill"] },
  { id: "casts", adj: "Channeller's", text: "skill you have cast this fight", typical: 9, tags: ["skill"] },
  { id: "hp", adj: "Giant's", text: "10 max health you have", typical: 18, tags: ["health"] },
  { id: "ailments", adj: "Tormentor's", text: "kind of ailment on the boss", typical: 2.5, tags: [] },
];
const GROWS = ["dmg", "speed", "crit", "critMult", "steal", "dodge", "armor", "thorns", "regen", "block", "skillP", "cdr", "double", "echoP", "timerP"];
const NOT = new Set(["armor:armor", "haste:speed", "focus:crit", "fury:dmg", "missing:regen"]);

for (const src of WITH) {
  for (const stat of GROWS) {
    if (NOT.has(`${src.id}:${stat}`)) continue;
    const per = Math.round(((STATS[stat].worth * 1.25) / src.typical) * 100) / 100;
    add({ id: `x-${src.id}-${stat}`, name: `${src.adj} ${STATS[stat].noun}`, family: "scaling", rarity: ["cards", "gold", "stage", "levels", "time", "casts", "ailments", "lost", "twists"].includes(src.id) ? 2 : 1, tags: [...new Set([...src.tags, ...(TAGS_OF_STAT[stat] ?? [])])], sc: [{ stat, per, src: src.id }] });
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
  { id: "sundered", adj: "Ruinous", text: "While the boss has 8 or more Sunder", tags: ["sunder"] },
  { id: "withered", adj: "Reaper's", text: "While the boss has 6 or more Wither", tags: ["wither"] },
  { id: "casting", adj: "Spellflushed", text: "For 2 seconds after you cast a skill", tags: ["skill"], mult: 1.3 },
  { id: "enraged", adj: "Defiant", text: "While the boss is enraged", tags: [], mult: 1.6 },
  { id: "ailing3", adj: "Sadist's", text: "While the boss has 3 or more kinds of ailment", tags: [] },
  { id: "unhurt", adj: "Untouchable", text: "While the boss has not hurt you for 3 seconds", tags: ["dodge"] },
];
const STANCE = ["dmg", "speed", "crit", "critMult", "steal", "dodge", "armor", "regen", "skillP", "block", "double", "multicast", "timerP", "cdr"];

for (const c of WHILE) {
  add({ id: `w-${c.id}-more`, name: `${c.adj} Wrath`, family: "stance", rarity: 2, tags: c.tags, cd: [{ cond: c.id, stat: "more", v: Math.round(12 * (c.mult ?? 1)) }] });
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
weapon("hammer", "sunder", "Sundering Blows", ["phys", "sunder"], { tr: [{ on: "hit", chance: 100, act: "sunder", v: 2, whole: true }] });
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


// ---------------------------------------------------------------- more keystones

const KIND = { phys: "physical", fire: "fire", cold: "cold", light: "lightning", poison: "poison", shadow: "shadow" };
const KIND_TAG = { phys: "phys", fire: "fire", cold: "cold", light: "lightning", poison: "poison", shadow: "shadow" };
const AIL = { bleed: "Bleed", burn: "Burn", poison: "Poison", shock: "Shock", chill: "Chill", wither: "Wither", sunder: "Sunder" };
/** What each kind of damage leaves behind. */
export const AIL_OF = { phys: "bleed", fire: "burn", cold: "chill", light: "shock", poison: "poison", shadow: "wither" };
const whole = (n, l) => Math.max(1, Math.round(scale(n, l)));

key("prism", "Prism", ["fire", "cold", "lightning", "shadow"], { fl: { prism: 12 } }, (l) => `Each different kind of damage you hit with in the last 5 seconds gives ${up(12, l)}% more damage.`);
key("spellblade", "Spellblade", ["skill", "crit"], { tr: [{ on: "crit", chance: 100, act: "cool", v: 0.5 }] }, (l) => `When you crit, your skills are ready ${up(0.5, l)}s sooner.`);
key("archmage", "Archmage", ["skill"], { fl: { skillMore: 60, weaponLess: 40 } }, (l) => `Your skills deal ${up(60, l)}% more damage. Your weapon deals 40% less.`);
key("brute", "Brute Force", ["phys"], { fl: { weaponMore: 50, noSkills: 1 } }, (l) => `Your weapon deals ${up(50, l)}% more damage. Your skills never cast.`);
key("shatter", "Shatter", ["cold", "stun"], { fl: { shatter: 80 } }, (l) => `Cold hits on a stunned boss deal ${up(80, l)}% more damage.`);
key("avatar", "Avatar of Fire", ["fire", "burn"], { fl: { allEl: 1 }, s: { fireP: 25 } }, (l) => `Everything you hit with deals fire damage. +${up(25, l)}% fire damage.`);
key("thermal", "Thermal Shock", ["burn", "chill", "fire", "cold"], { fl: { thermal: 30 } }, (l) => `A boss that has both Burn and Chill takes ${up(30, l)}% more damage.`);
key("conductor", "Conductor", ["shock", "lightning"], { fl: { shockCap: 20 } }, (l) => `The boss can hold ${up(20, l)} more Shock.`);
key("virulence", "Virulence", ["poison"], { fl: { poisonFast: 1 }, s: { poisonP: 10 } }, (l) => `Poison hurts the boss twice a second instead of once. +${up(10, l)}% Poison damage.`);
key("doom", "Doom", ["wither", "shadow"], { fl: { doom: 1.5 } }, (l) => `The boss also takes ${up(1.5, l)}% more damage for each Wither on it.`);
key("overcharge", "Overcharge", ["skill", "blood"], { fl: { skillMore: 50, skillCost: 3 } }, (l) => `Your skills deal ${up(50, l)}% more damage. Every cast costs you 3% of your health.`);
key("echo", "Spell Echo", ["skill"], { fl: { echoAll: 1, cdSlow: 40 }, s: { skillP: 5 } }, (l) => `Every skill is cast twice. Skills recharge 40% slower. +${up(5, l)}% skill damage.`);
key("third", "Crescendo", ["skill"], { fl: { third: 150 } }, (l) => `Every 3rd skill you cast deals ${up(150, l)}% more damage.`);
key("siphon", "Soul Siphon", ["skill", "heal"], { fl: { skillLeech: 10 } }, (l) => `You heal for ${up(10, l)}% of the damage your skills do.`);
key("spellshield", "Spellshield", ["skill", "shield"], { fl: { skillShield: 12 } }, (l) => `You gain Shield equal to ${up(12, l)}% of the damage your skills do.`);
key("wild", "Wild Magic", ["crit", "burn", "chill", "shock", "wither"], { tr: [{ on: "crit", chance: 100, act: "wild", v: 2, whole: true }] }, (l) => `Your crits apply ${whole(2, l)} of a random ailment: Bleed, Burn, Poison, Shock, Chill or Wither.`);
key("quickdraw", "Quickdraw", ["skill"], { s: { cdr: 40 }, fl: { skillLess: 15 } }, (l) => `Your skills recharge ${up(40, l)}% faster and deal 15% less damage.`);
key("leviathan", "Leviathan", ["health"], { s: { hp: 20 }, sc: [{ stat: "dmg", per: 1.2, src: "hp" }] }, (l) => `+${up(20, l)} max health. +${up(1.2, l)}% damage for each 10 max health you have.`);
key("razorhide", "Razor Hide", ["thorns", "armour"], { fl: { armorThorns: 15 } }, (l) => `You have Thorns equal to ${up(15, l)}% of your Armour.`);
key("alchemist", "Alchemist", ["bleed", "burn", "poison", "shock", "chill", "wither"], { fl: { alch: 10 } }, (l) => `${up(10, l)}% more damage for each kind of ailment on the boss.`);
key("lucky", "Lucky", ["crit"], { fl: { lucky: 1 }, s: { crit: 2 } }, (l) => `Every crit is rolled twice, and the better roll counts. +${up(2, l)}% crit chance.`);
key("chainreact", "Chain Reaction", ["skill", "crit"], { fl: { resetCrit: 40 } }, (l) => `When a skill crits, there is a ${Math.min(100, Math.round(scale(40, l)))}% chance it is ready again at once.`);
key("spellstorm", "Spellstorm", ["skill", "haste"], { tr: [{ on: "cast", chance: 100, act: "haste", v: 1, whole: true }] }, (l) => `Every skill you cast gives ${whole(1, l)} Haste.`);
key("sealed", "Sealed Fate", [], { cd: [{ cond: "after20", stat: "more", v: 100 }] }, (l) => `After 20 seconds of a fight, deal ${up(100, l)}% more damage.`);
key("reaper", "Reaper", ["shadow", "wither", "heal"], { tr: [{ on: "shadow", chance: 100, act: "wither", v: 1, whole: true }, { on: "shadow", chance: 100, act: "heal", v: 3 }] }, (l) => `When you hit with shadow, apply ${whole(1, l)} Wither and heal ${up(3, l)}.`);
key("elementalist", "Elementalist", ["fire", "cold", "lightning"], { s: { fireP: 25, coldP: 25, lightP: 25 } }, (l) => `+${up(25, l)}% fire, cold and lightning damage.`);
key("berserk", "Berserker", ["lowhp", "speed"], { cd: [{ cond: "low", stat: "speed", v: 45 }], fl: { takeMore: 15 } }, (l) => `While below half health you attack ${up(45, l)}% faster. You take 15% more damage.`);

// ---------------------------------------------------------------- skills: abilities that cast by themselves

const list = (parts) => (parts.length < 2 ? parts.join("") : parts.slice(0, -1).join(", ") + " and " + parts.at(-1));

/**
 * `cd` seconds between casts. `dmg` is a number of its own, not a share of the weapon, so a
 * skill is worth the same to every weapon. `per` counts something on the boss instead.
 */
export const SKILLS = [
  { id: "fireball", name: "Fireball", el: "fire", cd: 4, dmg: 8, ail: { burn: 2 } },
  { id: "flamewave", name: "Flame Wave", el: "fire", cd: 7, dmg: 6, ail: { burn: 5 } },
  { id: "meteor", name: "Meteor", el: "fire", cd: 12, dmg: 36, stun: 0.4, rarity: 2 },
  { id: "immolate", name: "Immolate", el: "fire", cd: 9, per: { src: "burn", dmg: 1.2 } },
  { id: "iceshard", name: "Ice Shard", el: "cold", cd: 3, dmg: 7, ail: { chill: 2 } },
  { id: "frostnova", name: "Frost Nova", el: "cold", cd: 9, dmg: 10, ail: { chill: 7 } },
  { id: "blizzard", name: "Blizzard", el: "cold", cd: 12, hits: 6, dmg: 4, ail: { chill: 1 }, rarity: 2 },
  { id: "glacial", name: "Glacial Spike", el: "cold", cd: 8, dmg: 16, bonus: "chilled" },
  { id: "jolt", name: "Jolt", el: "light", cd: 2.5, dmg: 5, ail: { shock: 1 } },
  { id: "arc", name: "Arc Lightning", el: "light", cd: 6, hits: 3, dmg: 4, ail: { shock: 1 } },
  { id: "thunderbolt", name: "Thunderbolt", el: "light", cd: 10, dmg: 26, stun: 0.5, rarity: 2 },
  { id: "static", name: "Static Field", el: "light", cd: 9, per: { src: "shock", dmg: 1.6 } },
  { id: "crushing", name: "Crushing Blow", el: "phys", cd: 6, dmg: 8, ail: { sunder: 5 } },
  { id: "acid", name: "Acid Flask", el: "poison", cd: 8, dmg: 5, ail: { poison: 4, sunder: 4 } },
  { id: "cleave", name: "Cleave", el: "phys", cd: 4, dmg: 8, ail: { bleed: 2 } },
  { id: "whirlwind", name: "Whirlwind", el: "phys", cd: 8, hits: 5, dmg: 3, asHit: true, rarity: 2 },
  { id: "slam", name: "Ground Slam", el: "phys", cd: 9, dmg: 18, stun: 0.5 },
  { id: "rend", name: "Rend", el: "phys", cd: 7, dmg: 4, ail: { bleed: 6 } },
  { id: "dart", name: "Venom Dart", el: "poison", cd: 3, dmg: 3, ail: { poison: 2 } },
  { id: "cloud", name: "Toxic Cloud", el: "poison", cd: 10, ail: { poison: 9 } },
  { id: "plague", name: "Plague Burst", el: "poison", cd: 9, per: { src: "poison", dmg: 0.7 } },
  { id: "corrode", name: "Corrosion", el: "poison", cd: 11, dmg: 8, ail: { poison: 3, shock: 4 } },
  { id: "shadowbolt", name: "Shadow Bolt", el: "shadow", cd: 3.5, dmg: 8, ail: { wither: 2 } },
  { id: "drain", name: "Drain Life", el: "shadow", cd: 6, dmg: 12, leech: 60 },
  { id: "curse", name: "Curse", el: "shadow", cd: 11, ail: { wither: 8, shock: 3 } },
  { id: "soulrip", name: "Soul Rip", el: "shadow", cd: 10, dmg: 24, gain: { fury: 3 }, rarity: 2 },
  { id: "bloodrite", name: "Blood Rite", el: "shadow", cd: 7, dmg: 24, self: 4, tags: ["blood"] },
  { id: "warcry", name: "War Cry", cd: 10, gain: { fury: 3 }, tags: ["fury"] },
  { id: "ironskin", name: "Iron Skin", cd: 8, shield: 12, tags: ["shield"] },
  { id: "breath", name: "Second Breath", cd: 10, heal: 10, tags: ["heal"] },
  { id: "blink", name: "Blink", cd: 9, gain: { haste: 2 }, evade: 1, tags: ["haste", "dodge"] },
  { id: "trance", name: "Battle Trance", cd: 10, gain: { focus: 3 }, tags: ["focus", "crit"] },
];

function skillText(d, l) {
  const p = [];
  if (d.self) p.push(`lose ${d.self}% of your health`);
  if (d.dmg) p.push(`deal ${fmt(scale(d.dmg, l))} ${KIND[d.el]} damage`);
  if (d.per) p.push(`deal ${fmt(scale(d.per.dmg, l))} ${KIND[d.el]} damage for each ${AIL[d.per.src]} on the boss`);
  for (const [k, n] of Object.entries(d.ail ?? {})) p.push(`apply ${whole(n, l)} ${AIL[k]}`);
  if (d.stun) p.push(`stun the boss for ${fmt(scale(d.stun, l))}s`);
  if (d.heal) p.push(`heal ${fmt(scale(d.heal, l))}`);
  if (d.shield) p.push(`gain ${fmt(scale(d.shield, l))} Shield`);
  for (const [k, n] of Object.entries(d.gain ?? {})) p.push(`gain ${whole(n, l)} ${k[0].toUpperCase() + k.slice(1)}`);
  if (d.evade) p.push("dodge the boss's next blow");
  let out = `Skill. Every ${d.cd} seconds, ${d.hits > 1 ? d.hits + " times: " : ""}${list(p)}.`;
  if (d.leech) out += ` You heal for ${d.leech}% of the damage.`;
  if (d.bonus) out += " Double damage if the boss has 6 or more Chill.";
  if (d.asHit) out += " Each one counts as an attack.";
  return out;
}

const skillTags = (d) => [...new Set(["skill", ...(d.el ? [KIND_TAG[d.el]] : []), ...Object.keys(d.ail ?? {}), ...(d.per ? [d.per.src] : []), ...(d.stun ? ["stun"] : []), ...(d.tags ?? [])])];
for (const d of SKILLS) add({ id: "sk-" + d.id, name: d.name, family: "skill", rarity: d.rarity ?? 1, tags: skillTags(d), skill: d, text: (l) => skillText(d, l) });

// ---------------------------------------------------------------- skill cards: SKILLS x MODS

/**
 * A skill card changes one skill, and is only offered once you hold that skill. `fits` says
 * which skills it makes sense for. Numbers in `m` grow with the card's level unless they are
 * a fact (a kind of damage, a trigger, a drawback).
 */
const hurts = (d) => !!(d.dmg || d.per);
const MODS = [
  { id: "enh", pre: "Enhanced", m: { dmg: 35 }, text: (n, m) => `+${fmt(m.dmg)}% to everything ${n} does.` },
  { id: "rapid", pre: "Rapid", m: { cd: 18 }, text: (n, m) => `${n} recharges ${fmt(m.cd)}% faster.` },
  { id: "twin", pre: "Twin", rarity: 2, m: { twice: 25 }, text: (n, m) => `${fmt(Math.min(100, m.twice))}% chance to cast ${n} twice.` },
  { id: "crit", pre: "Critical", fits: hurts, tags: ["crit"], m: { crit: 20, critMult: 40 }, text: (n, m) => `${n} has +${fmt(m.crit)}% crit chance and +${fmt(m.critMult)}% crit damage.` },
  { id: "ail", pre: "Lingering", fits: (d) => !!d.ail, m: { ail: 2 }, text: (n, m, d) => `${n} applies ${m.ail} more ${Object.keys(d.ail).map((k) => AIL[k]).join(" and ")}.` },
  { id: "fury", pre: "Furious", fits: (d) => !d.gain?.fury, tags: ["fury"], m: { gain: { fury: 1 } }, text: (n, m) => `Casting ${n} gives ${m.gain.fury} Fury.` },
  { id: "haste", pre: "Quickening", fits: (d) => !d.gain?.haste, tags: ["haste"], m: { gain: { haste: 1 } }, text: (n, m) => `Casting ${n} gives ${m.gain.haste} Haste.` },
  { id: "focus", pre: "Focusing", fits: (d) => !d.gain?.focus, tags: ["focus"], m: { gain: { focus: 1 } }, text: (n, m) => `Casting ${n} gives ${m.gain.focus} Focus.` },
  { id: "ward", pre: "Warding", fits: (d) => !d.shield, tags: ["shield"], m: { shield: 5 }, text: (n, m) => `Casting ${n} gives ${fmt(m.shield)} Shield.` },
  { id: "mend", pre: "Mending", fits: (d) => !d.heal && !d.leech, tags: ["heal"], m: { heal: 4 }, text: (n, m) => `Casting ${n} heals ${fmt(m.heal)}.` },
  { id: "emp", pre: "Empowering", m: { empower: 60 }, text: (n, m) => `After ${n}, your next attack deals ${fmt(m.empower)}% more damage.` },
  { id: "open", pre: "Opening", m: { ready: 1, dmg: 10 }, text: (n, m) => `${n} is cast as the fight starts. +${fmt(m.dmg)}% to everything it does.` },
  { id: "great", pre: "Greater", rarity: 2, m: { dmg: 90, slow: 40 }, text: (n, m) => `+${fmt(m.dmg)}% to everything ${n} does. It recharges 40% slower.` },
  { id: "oncrit", pre: "Deadly", rarity: 2, tags: ["crit"], m: { trig: "crit", dmg: 8 }, text: (n, m) => `${n} is also cast when you crit (at most once every 3 seconds). +${fmt(m.dmg)}% to everything it does.` },
  { id: "onhurt", pre: "Vengeful", rarity: 2, tags: ["hurt"], m: { trig: "hurt", dmg: 8 }, text: (n, m) => `${n} is also cast when the boss hits you (at most once every 3 seconds). +${fmt(m.dmg)}% to everything it does.` },
  { id: "onguard", pre: "Reactive", rarity: 2, tags: ["dodge", "block"], m: { trig: "guard", dmg: 8 }, text: (n, m) => `${n} is also cast when you dodge or block. +${fmt(m.dmg)}% to everything it does.` },
  { id: "onstun", pre: "Opportunist", rarity: 2, tags: ["stun"], m: { trig: "stun", dmg: 8 }, text: (n, m) => `${n} is also cast when the boss is stunned. +${fmt(m.dmg)}% to everything it does.` },
  ...[["fire", "Burning"], ["cold", "Frozen"], ["light", "Charged"], ["shadow", "Umbral"]].map(([el, pre]) => ({
    id: "to" + el, pre, tags: [KIND_TAG[el], AIL_OF[el]], fits: (d) => hurts(d) && d.el !== el && !d.per && !d.bonus, m: { el, dmg: 10 },
    text: (n, m, d) => `${n} deals ${KIND[el]} damage${d.ail?.[AIL_OF[d.el]] ? ` and applies ${AIL[AIL_OF[el]]} instead of ${AIL[AIL_OF[d.el]]}` : ""}. +${fmt(m.dmg)}% damage.`,
  })),
];
/** These parts of a skill card are facts, not numbers that grow. */
const MOD_FIXED = new Set(["ready", "slow", "trig", "el"]);
/** What a skill card does at a level. */
export function modAt(m, level) {
  const out = {};
  for (const [k, v] of Object.entries(m)) {
    if (MOD_FIXED.has(k)) out[k] = v;
    else if (k === "gain") out[k] = Object.fromEntries(Object.entries(v).map(([g, n]) => [g, whole(n, level)]));
    else if (k === "ail") out[k] = whole(v, level);
    else out[k] = scale(v, level);
  }
  return out;
}
for (const d of SKILLS) {
  for (const mod of MODS) {
    if (mod.fits && !mod.fits(d)) continue;
    add({ id: `m-${d.id}-${mod.id}`, name: `${mod.pre} ${d.name}`, family: "mod", rarity: mod.rarity ?? 1, needs: "sk-" + d.id, tags: [...new Set(["skill", ...(d.el ? [KIND_TAG[d.el]] : []), ...(mod.tags ?? [])])], mod: { skill: d.id, m: mod.m }, text: (l) => mod.text(d.name, modAt(mod.m, l), d) });
  }
}

// ---------------------------------------------------------------- paths: a speciality for each weapon

const path = (weaponId, id, name, tags, body, text) => add({ id: "p-" + id, name, family: "path", weapon: weaponId, rarity: 2, tags, text, ...body });
path("sword", "fencer", "Fencer", ["dodge", "crit"], { s: { dodge: 10, crit: 8, critMult: 20 }, fl: { dodgeCrit: 1 } }, (l) => `Path. +${up(10, l)}% dodge chance, +${up(8, l)}% crit chance and +${up(20, l)}% crit damage. After you dodge, your next attack always crits.`);
path("sword", "bloodletter", "Bloodletter", ["bleed", "heal"], { s: { bleedP: 15 }, fl: { bleedHold: 1, bleedSteal: 4 } }, (l) => `Path. Bleed closes half as fast. +${up(15, l)}% Bleed damage. You heal for ${up(4, l)}% of the damage your Bleed does.`);
path("sword", "dancer", "Bladedancer", ["speed", "haste", "dodge"], { s: { speed: 10, dodge: 5 }, fl: { combo: 4 } }, (l) => `Path. +${up(10, l)}% attack speed and +${up(5, l)}% dodge chance. Each attack in a row gives ${up(4, l)}% more damage, up to 15 attacks. A blow from the boss halves the chain.`);
path("wand", "pyro", "Pyromancer", ["fire", "burn", "skill"], { s: { fireP: 20 }, fl: { wandBurn: 1, pyro: 25 } }, (l) => `Path. +${up(20, l)}% fire damage. Your wand applies ${l} more Burn. Fire skills recharge 25% faster.`);
path("wand", "storm", "Stormcaller", ["lightning", "shock", "skill"], { s: { lightP: 20 }, fl: { wandEl: 2, shockCap: 10 } }, (l) => `Path. Your wand deals lightning damage and applies Shock instead of Burn. +${up(20, l)}% lightning damage. The boss can hold ${up(10, l)} more Shock.`);
path("wand", "frost", "Frostbinder", ["cold", "chill", "skill"], { s: { coldP: 20 }, fl: { wandEl: 3, brittle: 1 } }, (l) => `Path. Your wand deals cold damage and applies Chill instead of Burn. +${up(20, l)}% cold damage. The boss takes ${up(1, l)}% more damage for each Chill on it.`);
path("hammer", "jugg", "Juggernaut", ["armour", "health", "thorns"], { s: { armor: 25, hp: 20 }, sc: [{ stat: "dmg", per: 0.2, src: "armor" }] }, (l) => `Path. +${up(25, l)} Armour and +${up(20, l)} max health. +${up(0.2, l)}% damage for each Armour you have.`);
path("hammer", "breaker", "Earthbreaker", ["stun"], { s: { stunP: 30 }, fl: { stunVuln: 25 } }, (l) => `Path. Stuns last ${up(30, l)}% longer. The boss takes ${up(25, l)}% more damage while stunned and for 2 seconds after.`);
path("hammer", "crusader", "Crusader", ["heal", "shield"], { tr: [{ on: "hit", chance: 100, act: "heal", v: 1.5 }, { on: "hit", chance: 100, act: "shield", v: 1.5 }], sc: [{ stat: "dmg", per: 0.25, src: "shield" }] }, (l) => `Path. Each hit heals ${up(1.5, l)} and gives ${up(1.5, l)} Shield. +${up(0.25, l)}% damage for each point of Shield you hold.`);

// ---------------------------------------------------------------- path cards: only offered on that path

const T = (on, act, v, more = {}) => ({ on, chance: 100, act, v, ...more });
const W1 = { whole: true };
const PATH_CARDS = {
  fencer: [
    ["Feint", ["dodge"], { s: { dodge: 10 } }],
    ["En Garde", ["dodge", "focus"], { tr: [T("dodge", "focus", 3, W1)] }],
    ["Lunge", ["crit"], { cd: [{ cond: "fresh", stat: "critMult", v: 60 }] }],
    ["Parry", ["block"], { s: { block: 10 }, tr: [T("block", "dmg", 120)] }],
    ["Flourish", ["crit", "haste"], { tr: [T("crit", "haste", 1, W1)] }],
    ["Touché", ["dodge"], { tr: [T("dodge", "dmg", 180)] }],
    ["Poise", ["crit"], { cd: [{ cond: "high", stat: "crit", v: 15 }] }],
    ["Coup de Grâce", [], { cd: [{ cond: "exec", stat: "more", v: 30 }] }],
  ],
  bloodletter: [
    ["Deep Cuts", ["bleed"], { s: { bleedP: 40 } }],
    ["Bloodbath", ["bleed", "heal"], { sc: [{ stat: "steal", per: 0.4, src: "bleed" }] }],
    ["Arterial", ["bleed"], { tr: [T("nth3", "bleed", 4, { n: 3, ...W1 })] }],
    ["Leech Blade", ["heal"], { s: { steal: 6 } }],
    ["Open Wound", ["bleed", "crit"], { cd: [{ cond: "bleeding", stat: "crit", v: 18 }] }],
    ["Red Mist", ["crit", "fury"], { tr: [T("crit", "fury", 1, W1)] }],
    ["Exsanguinate", ["bleed"], { sc: [{ stat: "dmg", per: 1.5, src: "bleed" }] }],
    ["Butcher", ["bleed"], { cd: [{ cond: "bleeding", stat: "more", v: 25 }] }],
  ],
  dancer: [
    ["Tempo", ["speed"], { s: { speed: 16 } }],
    ["Footwork", ["dodge", "speed"], { s: { dodge: 7, speed: 6 } }],
    ["Quickstep", ["haste", "crit"], { sc: [{ stat: "crit", per: 1, src: "haste" }] }],
    ["Pirouette", ["speed"], { tr: [{ on: "nth5", n: 5, chance: 60, act: "extra", v: 1 }] }],
    ["Blade Storm", ["haste"], { tr: [{ on: "hit", chance: 25, act: "haste", v: 1, whole: true }] }],
    ["Encore", ["phys"], { tr: [T("nth3", "dmg", 60, { n: 3 })] }],
    ["Rhythm", ["dodge", "speed"], { cd: [{ cond: "unhurt", stat: "speed", v: 25 }] }],
    ["Finale", [], { cd: [{ cond: "late", stat: "more", v: 25 }] }],
  ],
  pyro: [
    ["Tinder", ["burn"], { s: { burnP: 40 } }],
    ["Hearth", ["fire"], { s: { fireP: 30 } }],
    ["Wildfire", ["fire", "burn"], { tr: [T("fire", "burn", 1, W1)] }],
    ["Backdraft", ["burn"], { sc: [{ stat: "dmg", per: 1.6, src: "burn" }] }],
    ["Cinders", ["burn", "crit"], { cd: [{ cond: "burning", stat: "crit", v: 18 }] }],
    ["Fuel", ["skill", "burn"], { tr: [T("cast", "burn", 2, W1)] }],
    ["Heat Haze", ["burn", "dodge"], { cd: [{ cond: "burning", stat: "dodge", v: 14 }] }],
    ["Inferno", ["burn"], { cd: [{ cond: "burning", stat: "more", v: 25 }] }],
  ],
  storm: [
    ["Voltaic", ["lightning"], { s: { lightP: 30 } }],
    ["Conduction", ["lightning", "shock"], { tr: [{ on: "light", chance: 60, act: "shock", v: 1, whole: true }] }],
    ["Thunderhead", ["shock", "skill"], { sc: [{ stat: "skillP", per: 2.2, src: "shock" }] }],
    ["Live Wire", ["lightning", "skill"], { tr: [T("light", "cool", 0.3)] }],
    ["Power Surge", ["shock", "speed"], { cd: [{ cond: "shocked", stat: "speed", v: 25 }] }],
    ["Ball Lightning", ["lightning"], { tr: [T("nth5", "lightHit", 140, { n: 5 })] }],
    ["Grounded", ["shock", "armour"], { cd: [{ cond: "shocked", stat: "armor", v: 40 }] }],
    ["Tempest", ["shock"], { cd: [{ cond: "shocked", stat: "more", v: 25 }] }],
  ],
  frost: [
    ["Hoarfrost", ["cold"], { s: { coldP: 30 } }],
    ["Deep Freeze", ["cold", "chill"], { tr: [T("cold", "chill", 1, W1)] }],
    ["Hailstone", ["cold"], { tr: [T("nth3", "coldHit", 60, { n: 3 })] }],
    ["Permafrost", ["chill"], { s: { linger: 50 } }],
    ["Frostbite", ["chill"], { sc: [{ stat: "dmg", per: 2, src: "chill" }] }],
    ["Ice Armour", ["chill", "armour"], { sc: [{ stat: "armor", per: 4, src: "chill" }] }],
    ["Cold Snap", ["skill", "chill"], { tr: [T("cast", "chill", 2, W1)] }],
    ["Absolute Zero", ["chill"], { cd: [{ cond: "chilled", stat: "more", v: 25 }] }],
  ],
  jugg: [
    ["Plating", ["armour"], { s: { armor: 40 } }],
    ["Bulk", ["health"], { s: { hp: 50 } }],
    ["Spikes", ["thorns"], { s: { thorns: 6 } }],
    ["Unstoppable", ["armour", "spell"], { s: { physRes: 12, spellRes: 12 } }],
    ["Mass", ["health"], { sc: [{ stat: "dmg", per: 0.7, src: "hp" }] }],
    ["Retaliate", ["hurt"], { tr: [T("hurt", "dmg", 50)] }],
    ["Bastion", ["block", "shield"], { tr: [T("block", "shield", 12)] }],
    ["Immovable", [], { cd: [{ cond: "high", stat: "more", v: 25 }] }],
  ],
  breaker: [
    ["Concussive", ["stun"], { s: { stunP: 40 } }],
    ["Tremor", ["stun"], { tr: [T("stun", "dmg", 80)] }],
    ["Faultline", ["stun"], { tr: [T("nth5", "stun", 0.5, { n: 5 })] }],
    ["Rubble", ["stun", "shock"], { tr: [T("stun", "shock", 4, W1)] }],
    ["Seeing Stars", ["stun", "crit"], { cd: [{ cond: "stunned", stat: "crit", v: 40 }] }],
    ["Shockwave", ["stun", "skill"], { tr: [T("stun", "cool", 1)] }],
    ["Landslide", ["stun", "fury"], { tr: [T("stun", "fury", 2, W1)] }],
    ["Cataclysm", ["stun"], { cd: [{ cond: "stunned", stat: "more", v: 50 }] }],
  ],
  crusader: [
    ["Devotion", ["heal"], { s: { healP: 40 } }],
    ["Sanctuary", ["shield"], { s: { shield0: 30 } }],
    ["Holy Fire", ["heal", "fire"], { tr: [T("healed", "fireHit", 40)] }],
    ["Consecrate", ["heal"], { tr: [T("sec3", "heal", 4, { n: 3 })] }],
    ["Aegis of Faith", ["block", "heal"], { tr: [T("block", "heal", 8)] }],
    ["Righteous", ["shield"], { sc: [{ stat: "dmg", per: 0.6, src: "shield" }] }],
    ["Judgement", ["phys"], { tr: [T("nth5", "dmg", 120, { n: 5 })] }],
    ["Zeal", ["shield"], { cd: [{ cond: "shielded", stat: "more", v: 25 }] }],
  ],
};
for (const [pathId, rows] of Object.entries(PATH_CARDS)) {
  const owner = cards.find((c) => c.id === "p-" + pathId);
  rows.forEach(([name, tags, body], i) => add({ id: `pc-${pathId}-${i + 1}`, name, family: "pathcard", weapon: owner.weapon, needs: owner.id, rarity: body.cd?.[0]?.stat === "more" ? 2 : 1, tags, ...body }));
}


// ---------------------------------------------------------------- cards that make other cards better

// Chains: applying one ailment also applies another.
const AIL_ADJ = { bleed: "Bloody", burn: "Searing", poison: "Rotting", shock: "Crackling", chill: "Biting", wither: "Wasting", sunder: "Rending" };
const AIL_NOUN = { bleed: "Gash", burn: "Scorch", poison: "Rot", shock: "Static", chill: "Shiver", wither: "Decay", sunder: "Crack" };
for (const from of Object.keys(AIL)) {
  for (const to of Object.keys(AIL)) {
    if (from === to) continue;
    add({
      id: `c-${from}-${to}`, name: `${AIL_ADJ[from]} ${AIL_NOUN[to]}`, family: "chain", rarity: 1, tags: [from, to], chain: { from, to, chance: 30 },
      text: (l) => {
        const c = Math.round(scale(30, l));
        return c < 100 ? `Whenever you apply ${AIL[from]}, ${c}% chance to also apply 1 ${AIL[to]}.` : `Whenever you apply ${AIL[from]}, also apply ${Math.floor(c / 100)} ${AIL[to]}${c % 100 ? `, with a ${c % 100}% chance of 1 more` : ""}.`;
      },
    });
  }
}

// Pacts: "more damage" while two things are true at once. They reward a deck that does both.
{
  const kinds = Object.keys(AIL);
  for (let i = 0; i < kinds.length; i++) {
    for (let j = i + 1; j < kinds.length; j++) {
      const [a, b] = [kinds[i], kinds[j]];
      add({ id: `pact-${a}-${b}`, name: `Pact of ${AIL[a]} and ${AIL[b]}`, family: "stance", rarity: 2, tags: [a, b], cd: [{ cond: `both:${a}:${b}`, stat: "more", v: 22 }], text: (l) => `While the boss has both ${AIL[a]} and ${AIL[b]}: ${up(22, l)}% more damage.` });
    }
  }
  for (const [a, b] of [["fury", "haste"], ["fury", "focus"], ["haste", "focus"]]) {
    const cap = (k) => k[0].toUpperCase() + k.slice(1);
    add({ id: `pact-${a}-${b}`, name: `Pact of ${cap(a)} and ${cap(b)}`, family: "stance", rarity: 2, tags: [a, b], cd: [{ cond: `stacks:${a}:${b}`, stat: "more", v: 25 }], text: (l) => `While you hold 5 or more of both ${cap(a)} and ${cap(b)}: ${up(25, l)}% more damage.` });
  }
}

// Devotions: far more of one kind of damage, and much less of every other. A deck built on
// one thing gets everything; a deck that dabbles is punished for it.
{
  const KINDS = [["phys", "Steel", "physical", "phys"], ["fire", "Flame", "fire", "fire"], ["cold", "Frost", "cold", "cold"], ["light", "Storm", "lightning", "lightning"], ["poison", "Venom", "poison", "poison"], ["shadow", "Shadow", "shadow", "shadow"], ["magic", "Arcane", "magic", "magic"]];
  const SOURCES = [["atk", "Blade", "from your weapon's attacks", "phys"], ["skillhit", "Spell", "from your skills", "skill"], ["dot", "Plague", "from Bleed, Burn and Poison", "bleed"], ["proc", "Relic", "from your cards' effects", "crit"]];
  const TIERS = [[1, 35, 20, (n) => `${n} Devotion`], [2, 70, 40, (n) => `Oath of ${n}`], [3, 120, 70, (n) => `${n} Incarnate`]];
  const devote = (id, name, rarity, tags, focus, what) => add({ id: "d-" + id, name, family: "focus", rarity, tags, focus, text: (l) => `${fmt(scale(focus.up, l))}% more ${what}. ${focus.down}% less ${focus.src && !focus.el ? "from everything else" : focus.src ? "from everything else" : "damage of every other kind"}.` });
  for (const [rarity, up, down, title] of TIERS) {
    for (const [el, word, text, tag] of KINDS) devote(`${el}-${rarity}`, title(word), rarity, [tag], { el: [el], up, down }, `${text} damage`);
    for (const [src, word, text, tag] of SOURCES) devote(`${src}-${rarity}`, title(src === "atk" ? "the Blade" : src === "skillhit" ? "the Spell" : src === "dot" ? "the Plague" : "the Relic").replace(/^Oath of the the /, "Oath of the ").replace(/^the (\w+) (Devotion|Incarnate)$/, "$1 $2"), rarity, [tag], { src, up, down }, `damage ${text}`);
  }
  // Two kinds at once: less of a lift, and the rest is cut harder.
  for (let i = 0; i < KINDS.length; i++) for (let j = i + 1; j < KINDS.length; j++) devote(`${KINDS[i][0]}-${KINDS[j][0]}`, `Covenant of ${KINDS[i][1]} and ${KINDS[j][1]}`, 2, [KINDS[i][3], KINDS[j][3]], { el: [KINDS[i][0], KINDS[j][0]], up: 55, down: 45 }, `${KINDS[i][2]} and ${KINDS[j][2]} damage`);
  // One kind from one source: the narrowest, and the strongest for its rarity.
  for (const [el, word, text, tag] of KINDS) {
    devote(`${el}-atk`, `${word} Bladecraft`, 2, [tag], { el: [el], src: "atk", up: 100, down: 40 }, `${text} damage from your weapon's attacks`);
    devote(`${el}-skill`, `${word} Spellcraft`, 2, [tag, "skill"], { el: [el], src: "skillhit", up: 100, down: 40 }, `${text} damage from your skills`);
  }
}

// Resonances: every card that waits for the same moment may do its thing twice.
for (const w of WHEN) {
  add({ id: "e-" + w.id, name: `${w.adj} Resonance`, family: "echo", rarity: 2, tags: w.tags, echo: { on: w.id, chance: 35 }, text: (l) => `Everything of yours that says "${w.text}" has a ${Math.min(100, Math.round(scale(35, l)))}% chance to happen twice.` });
}

// Adepts: every other card that mentions a word counts as a higher level, even past the last.
const ADEPT = ["Bleed", "Burn", "Poison", "Shock", "Chill", "Wither", "Sunder", "Fury", "Haste", "Focus", "Shield", "Thorns", "Armour", ["Stun", "stun"], ["Crit", "crit"], ["Healing", "heal"], ["Dodge", "dodge"], ["Block", "block"], ["Fire", "fire"], ["Cold", "cold"], ["Lightning", "lightning"], ["Shadow", "shadow"], ["Skill", "skill"], ["Gold", "gold"], ["Health", "health"]];
export const adeptLevels = (level) => 1 + Math.floor((level - 1) / 2);
const mentionCache = new Map();
/** Does this card's text use the word? ("heal" also finds "heals" and "healing", but not "health".) */
export function mentions(card, word) {
  const key = card.id + "|" + word;
  if (!mentionCache.has(key)) mentionCache.set(key, new RegExp(`\\b${word}(s|ed|ned|ing)?\\b`, "i").test(describe(card, 1)));
  return mentionCache.get(key);
}
for (const row of ADEPT) {
  const [label, word] = Array.isArray(row) ? row : [row, row];
  add({ id: "a-" + word.toLowerCase(), name: `${label} Adept`, family: "adept", rarity: 2, tags: [({ armour: "armour", heal: "heal", lightning: "lightning" })[word.toLowerCase()] ?? word.toLowerCase()], adept: { word }, text: (l) => `Your other cards that mention ${word === "heal" ? "healing" : word === "stun" ? "stuns" : word === "crit" ? "crits" : word} count as ${adeptLevels(l)} level${adeptLevels(l) > 1 ? "s" : ""} higher.` });
}

// Conversions: one stat is also added as another.
const convert = (id, name, from, to, pct) => add({ id: "v-" + id, name, family: "convert", rarity: 2, tags: [...new Set([...(TAGS_OF_STAT[from] ?? []), ...(TAGS_OF_STAT[to] ?? [])])], cv: [{ from, to, pct }], text: (l) => `${fmt(scale(pct, l))}% of your ${STATS[from].name} is also added as ${STATS[to].name}.` });
convert("grace", "Deadly Grace", "dodge", "crit", 50);
convert("tempered", "Tempered Fury", "speed", "dmg", 40);
convert("quickmind", "Quick Mind", "speed", "cdr", 60);
convert("stoneskin", "Stone Skin", "armor", "resist", 50);
convert("livingwall", "Living Wall", "block", "dodge", 30);
convert("instinct", "Killer Instinct", "crit", "critMult", 100);
convert("scholar", "Battle Scholar", "skillP", "dmg", 50);
convert("spellsword", "Spellsword", "dmg", "skillP", 50);
convert("ironwill", "Iron Will", "armor", "dmg", 30);
convert("hotblood", "Hot Blood", "regen", "thorns", 150);
convert("bloodrush", "Blood Rush", "steal", "speed", 200);
convert("mirrormind", "Mirror Mind", "resist", "skillP", 60);

// Keystones that lift other cards.
key("favourite", "Favourite", [], { fl: { favourite: 1 } }, (l) => `Your highest-level card counts as ${1 + adeptLevels(l)} levels higher.`);
key("onetrick", "One Trick", ["skill"], { fl: { oneTrick: 150 } }, (l) => `If you hold exactly one skill, it deals ${up(150, l)}% more damage and recharges 30% faster.`);
key("sharp", "Sharpened Edges", ["crit"], { fl: { procCrit: 20 } }, (l) => `Damage dealt by your cards' effects has +${up(20, l)}% crit chance.`);
key("minimalist", "Minimalist", [], { fl: { minimal: 6 } }, (l) => `${up(6, l)}% more damage for each card fewer than 20 in your deck.`);
key("fanatic", "Fanatic", [], { fl: { amp: 30 } }, (l) => `Everything of yours that says "more damage" is ${up(30, l)}% stronger.`);
key("catalyst", "Catalyst", ["bleed", "burn", "poison", "shock", "chill", "wither"], { fl: { ailPlus: 1 }, s: { ailP: 10 } }, (l) => `Whenever you apply an ailment, apply 1 more. +${up(10, l)}% Bleed, Burn and Poison damage.`);
key("corrupt", "Corruption", ["poison", "sunder"], { fl: { poisonSunder: 0.5 } }, (l) => `Each Poison on the boss also eats ${up(0.5, l)} of its Armour.`);
key("exposed", "Shattered Plate", ["sunder", "crit", "phys"], { cd: [{ cond: "exposed", stat: "critMult", v: 60 }, { cond: "exposed", stat: "crit", v: 8 }] }, (l) => `While the boss's Armour is below zero: +${up(8, l)}% crit chance and +${up(60, l)}% crit damage.`);
key("pierce", "Impale", ["phys", "sunder"], { fl: { pierce: 30 } }, (l) => `Your physical damage counts the boss's Armour as ${up(30, l)} lower.`);
key("envenom", "Envenomed", ["poison"], { fl: { venomHit: 1.5 } }, (l) => `Everything of yours but Bleed, Burn and Poison deals ${up(1.5, l)}% more for each Poison on the boss (up to 40).`);
key("barrage", "Barrage", ["speed"], { fl: { barrage: 1 }, s: { speed: 5 } }, (l) => `Every 4th attack strikes three times. +${up(5, l)}% attack speed.`);
key("paralytic", "Paralytic Venom", ["poison", "chill"], { fl: { poisonSlow: 1 } }, (l) => `The boss attacks and casts ${up(1, l)}% slower for each Poison on it (up to 30).`);
key("clockmaker", "Clockmaker", ["time", "skill"], { s: { timerP: 40, cdr: 25 } }, (l) => `+${up(40, l)}% faster timed effects. +${up(25, l)}% faster skill cooldowns.`);
key("hourglass", "Hourglass", ["time"], { fl: { enrageLate: 15 } }, (l) => `The boss grows enraged ${up(15, l)} seconds later.`);
key("headstart", "Head Start", ["time"], { fl: { headStart: 1 }, s: { timerP: 8 } }, (l) => `As the fight starts, every "Every … seconds" card of yours fires once. +${up(8, l)}% faster timed effects.`);
key("slowburn", "Slow Burn", ["time", "skill"], { fl: { timeSlow: 30 }, more: 40 }, (l) => `Deal ${up(40, l)}% more damage. Your timed cards and skills are 30% slower.`);
key("spellstrike", "Spellstrike", ["skill"], { fl: { spellstrike: 1 }, s: { skillP: 8 } }, (l) => `Every hit of your skills counts as an attack. +${up(8, l)}% skill damage.`);
key("arcblade", "Arcane Blade", ["skill", "speed"], { fl: { bladeCast: 1 }, s: { speed: 5 } }, (l) => `Every 5th attack casts one of your skills at random. +${up(5, l)}% attack speed.`);
key("scars", "Scar Tissue", [], { fl: { heartMore: 25 } }, (l) => `${up(25, l)}% more damage for each heart you have lost.`);
key("giantslayer", "Giantslayer", [], { fl: { twistMore: 20 } }, (l) => `${up(20, l)}% more damage for each twist the boss has.`);
key("bottomless", "Bottomless", ["fury", "haste", "focus"], { fl: { stackCap: 15 } }, (l) => `You can hold ${up(15, l)} more Fury, Haste and Focus.`);

// ---------------------------------------------------------------- reading a card

const AFTER = { on: "When", sc: "for each", cd: "While" };

/** What a card says at a level, in one or two short sentences. */
export function describe(card, level = 1) {
  if (card.text) return card.text(level);
  const out = [];
  for (const [stat, v] of Object.entries(card.s ?? {})) out.push(`+${fmt(scale(v, level))}${statOf(stat).unit} ${statOf(stat).name}.`);
  for (const x of card.sc ?? []) out.push(`+${fmt(scale(x.per, level))}${statOf(x.stat).unit} ${statOf(x.stat).name} for each ${WITH.find((w) => w.id === x.src).text}.`);
  for (const c of card.cd ?? []) out.push(`${WHILE.find((w) => w.id === c.cond).text}: ${c.stat === "more" ? "" : "+"}${fmt(scale(c.v, level))}${statOf(c.stat).unit} ${statOf(c.stat).name}.`);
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
  else if (v < 10) v = Math.round(v * 100) / 100;
  return { v, chance };
}

export const CARDS = cards;
export const cardById = (id) => cards.find((c) => c.id === id);
export { WHEN, DO, WITH, WHILE, AFTER };
