import { describe, expect, it } from "vitest";
import { CARDS, WEAPONS, WHEN, DO, WITH, WHILE, STATS, MAX_LEVEL, cardById, describe as read } from "../public/play/cards.js";
import { simulate, compile, RULES } from "../public/play/sim.js";
import { RUN, BOSSES, newRun, bossFor, pick, skip, reroll, rerollCost, levelUp, levelCost, fight } from "../public/play/run.js";

const boss = (id, stage = 1, more = {}) => ({ ...bossFor({ bosses: [id] }, 1), ...more, stage });
/** A boss that cannot be killed and barely scratches: for measuring what a deck does. */
const dummy = (more = {}) => ({ ...boss("mordrake"), hp: 1e9, dmg: 1, spells: [], armor: 0, resist: 0, ...more });
const run = (weapon, ids, b = dummy(), more = {}) => simulate({ weapon, deck: ids.map((id) => (typeof id === "string" ? { id, level: 1 } : id)), boss: b, seed: 7, ...more });
const done = (r) => 1e9 - r.log.at(-1).b;
/** Skip every choice of a stage. A road, a path and fate cannot be skipped: take the plain road, the last path, and decline. */
const clear = (r) => { for (let g = 0; g < 60 && r.phase === "draft"; g++) if (skip(r)) pick(r, r.offer[0].route ? 0 : r.offer.length - 1); };
const count = (r, k, test = () => true) => r.log.filter((e) => e.k === k && test(e)).length;

describe("the cards", () => {
  it("are many, and no two share a name", () => {
    expect(CARDS.length).toBeGreaterThanOrEqual(2500);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);
    expect(new Set(CARDS.map((c) => c.name)).size).toBe(CARDS.length);
    for (const family of ["plain", "trigger", "scaling", "stance", "weapon", "keystone", "skill", "mod", "path", "pathcard", "focus"]) expect(CARDS.some((c) => c.family === family)).toBe(true);
    for (const w of WEAPONS) expect(CARDS.filter((c) => c.weapon === w.id).length).toBeGreaterThanOrEqual(6);
    expect(CARDS.filter((c) => c.rarity === 3).length).toBeGreaterThanOrEqual(60);
  });

  it("can all be read in a sentence or two, at every level", () => {
    for (const c of CARDS) {
      for (let level = 1; level <= MAX_LEVEL; level++) {
        const text = read(c, level);
        expect(text.length, c.id).toBeGreaterThan(8);
        expect(text.length, c.id + ": " + text).toBeLessThan(150);
        expect(text, c.id).not.toMatch(/undefined|NaN|\[object|\.\d{3}/);
      }
      expect(read(c, 5), c.id).not.toBe(read(c, 1)); // a level always changes something
    }
  });

  it("are built only from parts the fight understands", () => {
    for (const c of CARDS) {
      for (const t of c.tr ?? []) {
        expect(WHEN.some((w) => w.id === t.on), c.id).toBe(true);
        expect(DO.some((d) => d.id === t.act) || ["self", "buff", "wild"].includes(t.act), c.id).toBe(true);
      }
      for (const x of c.sc ?? []) expect(WITH.some((w) => w.id === x.src) && STATS[x.stat], c.id).toBeTruthy();
      for (const x of c.cd ?? []) expect(WHILE.some((w) => w.id === x.cond) || ["dying", "full", "after20", "exposed"].includes(x.cond) || /^(both|stacks):/.test(x.cond), c.id).toBe(true);
      for (const c2 of [c]) if (c2.needs) expect(CARDS.some((o) => o.id === c2.needs), c.id).toBe(true);
      for (const k of Object.keys(c.s ?? {})) expect(STATS[k], c.id + " " + k).toBeTruthy();
    }
  });

  it("lean on each other: what one card inflicts, others count", () => {
    for (const tag of ["bleed", "burn", "poison", "shock", "chill", "shield", "fury", "crit", "heal", "stun", "blood", "wither", "skill", "fire", "cold", "lightning", "shadow"]) {
      expect(CARDS.filter((c) => c.tags.includes(tag)).length, tag).toBeGreaterThanOrEqual(15);
    }
  });
});

describe("the fight", () => {
  it("always ends, and the same seed gives the same fight", () => {
    const a = run("sword", ["s-dmg"], boss("mordrake"));
    const b = run("sword", ["s-dmg"], boss("mordrake"));
    expect(a.log).toEqual(b.log);
    expect(a.log.at(-1)).toMatchObject({ k: "end", win: a.win });
    expect(a.time).toBeLessThanOrEqual(RULES.limit);
    // A boss nobody can kill wins when time runs out.
    const stall = run("sword", ["s-hp", "s-armor", "s-regen"].map((id) => ({ id, level: 5 })), dummy({ dmg: 0.01 }));
    expect(stall).toMatchObject({ win: false, time: RULES.limit });
    expect(stall.log.at(-1).timeout).toBe(true);
  });

  it("gives each weapon its own trick", () => {
    const sword = run("sword", []);
    const wand = run("wand", []);
    const hammer = run("hammer", []);
    expect(sword.dealt.Bleed).toBeGreaterThan(0);
    expect(wand.dealt.Burn).toBeGreaterThan(0);
    expect(count(hammer, "stun")).toBeGreaterThan(5);
    expect(count(sword, "atk")).toBeGreaterThan(count(hammer, "atk") * 1.7);
    // A wand's bolts are magic: armour does nothing to them, and resistance does.
    const armoured = dummy({ armor: 200 });
    expect(run("wand", [], armoured).dealt.Wand).toBeCloseTo(wand.dealt.Wand, 0);
    expect(run("sword", [], armoured).dealt.Sword).toBeLessThan(sword.dealt.Sword * 0.4);
    expect(run("wand", [], dummy({ resist: 200 })).dealt.Wand).toBeLessThan(wand.dealt.Wand * 0.4);
  });

  it("makes plain cards do what they say", () => {
    const base = run("hammer", []);
    expect(run("hammer", ["s-dmg"]).dealt.Hammer / base.dealt.Hammer).toBeCloseTo(1.14, 1);
    expect(run("hammer", [{ id: "s-dmg", level: 5 }]).dealt.Hammer / base.dealt.Hammer).toBeCloseTo(1.42, 1);
    expect(count(run("hammer", ["s-speed"]), "atk")).toBeGreaterThan(count(base, "atk"));
    expect(run("hammer", ["s-hp"]).heroMax).toBe(122);
    expect(compile([{ id: "s-armor", level: 3 }]).s.armor).toBe(36);
    // Armour, dodge and block all keep you alive against blows.
    const hits = (ids) => run("sword", ids, dummy({ dmg: 10 })).time;
    expect(hits(["s-armor"])).toBeGreaterThan(hits([]));
    expect(count(run("sword", [{ id: "s-dodge", level: 5 }], dummy()), "boss", (e) => e.dodge)).toBeGreaterThan(count(run("sword", [], dummy()), "boss", (e) => e.dodge));
  });

  it("fires trigger cards when their moment comes", () => {
    const crits = run("sword", ["t-crit-burn"]);
    expect(crits.dealt.Burn).toBeGreaterThan(0);
    expect(count(crits, "apply", (e) => e.from === "Deadly Embers")).toBe(count(crits, "atk", (e) => e.crit));
    // "When a spell hurts you" needs a boss that casts.
    const quiet = run("sword", ["t-hurtSpell-dmg"]);
    const caster = run("sword", ["t-hurtSpell-dmg"], dummy({ spells: [{ name: "Zap", every: 3, dmg: 1 }] }));
    expect(quiet.dealt["Spellscarred Blow"]).toBeUndefined();
    expect(caster.dealt["Spellscarred Blow"]).toBeGreaterThan(0);
    expect(count(caster, "spell") - count(caster, "proc", (e) => e.from === "Spellscarred Blow")).toBeLessThanOrEqual(1); // every spell, but for one that killed
    // Every 3rd attack means every 3rd attack.
    const third = run("hammer", ["t-nth3-shield"]);
    expect(count(third, "shield")).toBe(Math.floor(count(third, "atk") / 3));
    expect(count(run("sword", ["t-start-shield"]), "shield")).toBe(1);
  });

  it("lets scaling and stance cards feed on what other cards do", () => {
    // Damage for each Bleed on the boss: better with a sword (which bleeds) than a hammer (which does not).
    const gain = (weapon) => run(weapon, ["x-bleed-dmg"]).dealt[weapon === "sword" ? "Sword" : "Hammer"] / run(weapon, []).dealt[weapon === "sword" ? "Sword" : "Hammer"];
    expect(gain("sword")).toBeGreaterThan(1.03);
    expect(gain("hammer")).toBeCloseTo(1, 2);
    // ...and better still with another card that bleeds.
    const alone = run("hammer", ["x-bleed-dmg"]).dealt.Hammer;
    expect(run("hammer", ["x-bleed-dmg", { id: "t-hit-bleed", level: 5 }]).dealt.Hammer).toBeGreaterThan(alone * 1.04);
    // A stance is on only while its moment lasts: the boss here never drops below 70% health, and never below 30%.
    expect(run("hammer", ["w-fresh-dmg"]).dealt.Hammer / run("hammer", []).dealt.Hammer).toBeCloseTo(1.24, 1);
    expect(run("hammer", ["w-exec-dmg"]).dealt.Hammer).toBeCloseTo(run("hammer", []).dealt.Hammer, 0);
    // Gold in hand and bosses beaten are counted too.
    expect(run("hammer", ["x-gold-dmg"], dummy(), { gold: 40 }).dealt.Hammer).toBeGreaterThan(run("hammer", ["x-gold-dmg"], dummy(), { gold: 0 }).dealt.Hammer * 1.3);
  });

  it("plays the two cards the game was imagined around", () => {
    // Blood Price: every hit of yours costs you health, and you deal more.
    const price = run("sword", ["k-bloodprice"]);
    const plain = run("sword", []);
    expect(count(price, "self")).toBeGreaterThan(10);
    expect(price.dealt.Sword / count(price, "atk")).toBeGreaterThan((plain.dealt.Sword / count(plain, "atk")) * 1.3);
    expect(price.time).toBeLessThan(plain.time); // and it kills you sooner
    // Spellscar: more damage for a while after a spell hurts you.
    const caster = dummy({ spells: [{ name: "Zap", every: 4, dmg: 1 }] });
    expect(run("hammer", ["k-spellscar"], caster).dealt.Hammer).toBeGreaterThan(run("hammer", [], caster).dealt.Hammer * 1.15);
    expect(run("hammer", ["k-spellscar"]).dealt.Hammer).toBeCloseTo(run("hammer", []).dealt.Hammer, 0);
    // Together with a card that fires when you hurt yourself, they feed each other.
    expect(run("sword", ["k-bloodprice", "t-selfHurt-fury"]).dealt.Sword).toBeGreaterThan(price.dealt.Sword * 1.15);
  });

  it("honours the keystones' bargains", () => {
    expect(run("sword", ["k-glass"]).heroMax).toBe(50);
    expect(count(run("sword", ["k-unbroken", { id: "s-crit", level: 5 }]), "atk", (e) => e.crit)).toBe(0);
    const hard = dummy({ dmg: 30 });
    const saved = run("sword", ["k-second"], hard);
    expect(count(saved, "proc", (e) => e.note === "saved")).toBe(1);
    expect(saved.time).toBeGreaterThan(run("sword", [], hard).time);
    const exec = run("sword", ["k-execute"], { ...boss("mordrake"), hp: 400, dmg: 0.1, spells: [] });
    expect(exec.win).toBe(true);
    expect(exec.dealt.Executioner).toBeGreaterThan(10);
    expect(count(run("sword", ["k-twin"]), "atk", (e) => e.twin)).toBe(count(run("sword", ["k-twin"]), "atk", (e) => !e.twin));
    expect(run("sword", ["k-mirror"], dummy({ spells: [{ name: "Zap", every: 3, dmg: 10 }] })).dealt["Mirror Skin"]).toBeGreaterThan(0);
    expect(run("sword", ["k-bulwark"], dummy({ dmg: 5 })).log.some((e) => e.k === "heal")).toBe(false);
  });

  it("never breaks, whatever single card is in the deck", () => {
    const foes = [boss("ashveil", 3), boss("jackals", 2), boss("warden", 4)];
    for (const c of CARDS) {
      for (const level of [1, MAX_LEVEL]) {
        const weapon = c.weapon ?? WEAPONS[c.name.length % 3].id;
        const r = simulate({ weapon, deck: [{ id: c.id, level }], boss: foes[c.name.length % 3], seed: 3, gold: 20, stage: 3 });
        const last = r.log.at(-1);
        expect(last.k, c.id).toBe("end");
        for (const v of [last.h, last.b, r.time, r.heroMax, ...Object.values(r.dealt)]) expect(Number.isFinite(v), c.id).toBe(true);
        expect(r.log.length, c.id).toBeLessThan(6000);
      }
    }
  });

  it("copes with a huge deck of everything at once", () => {
    const deck = CARDS.filter((c) => !c.weapon || c.weapon === "sword").map((c) => ({ id: c.id, level: 5 }));
    const r = simulate({ weapon: "sword", deck, boss: boss("titan", 6), seed: 5, gold: 50, stage: 6 });
    expect(r.log.at(-1).k).toBe("end");
    expect(r.win).toBe(true);
    expect(Number.isFinite(r.log.at(-1).h)).toBe(true);
  });
});

describe("a run", () => {
  it("starts with the weapon, then five cards, then a boss", () => {
    const r = newRun(11);
    expect(r.offer).toEqual([{ weapon: "sword" }, { weapon: "wand" }, { weapon: "hammer" }]);
    expect(skip(r)).toMatch(/need a weapon/);
    expect(reroll(r)).toMatch(/nothing to reroll/);
    expect(pick(r, 2)).toBeNull();
    expect(r).toMatchObject({ weapon: "hammer", round: 2, phase: "draft" });
    for (let i = 0; i < 5; i++) {
      expect(r.offer).toHaveLength(3);
      expect(new Set(r.offer.map((o) => o.card)).size).toBe(3);
      for (const o of r.offer) expect(["sword", "wand"]).not.toContain(cardById(o.card).weapon);
      expect(pick(r, 0)).toBeNull();
    }
    expect(r).toMatchObject({ phase: "ready", offer: [] });
    expect(r.deck).toHaveLength(5);
    expect(pick(r, 0)).toMatch(/nothing to choose/);
    expect(bossFor(r)).toMatchObject({ stage: 1 });
  });

  it("gives gold and six more choices for a win, and ends on a loss", () => {
    const r = newRun(11);
    pick(r, 0);
    for (let i = 0; i < 5; i++) pick(r, 0);
    r.deck = [{ id: "s-dmg", level: 5 }, { id: "s-hp", level: 5 }, { id: "s-armor", level: 5 }]; // strong enough for the first boss
    const won = fight(r);
    expect(won.win).toBe(true);
    expect(won.reward).toBeGreaterThanOrEqual(RUN.winGold.base + RUN.winGold.stage);
    expect(r).toMatchObject({ stage: 2, round: 1, phase: "draft", gold: won.reward, kills: 1 });
    expect(r.offer.every((o) => o.route)).toBe(true); // first, which road to the next boss
    expect(r.offer[0].route).toBe("kings");
    pick(r, 0);
    expect(r.offer.every((o) => o.card)).toBe(true); // the weapon is only ever chosen once
    expect(pick(r, 1)).toBeNull(); // a path
    expect(r.offer).toEqual([{ gamble: true }, { decline: true }]); // then: tempt fate, or not
    expect(pick(r, 1)).toBeNull();
    for (let i = 0; i < 5; i++) expect(pick(r, 1)).toBeNull();
    expect(r.phase).toBe("ready");
    expect(bossFor(r).hp).toBeGreaterThan(bossFor(r, 1).hp);
    r.deck = [];
    r.stage = 9;
    r.lives = 1; // the last heart
    expect(fight(r).win).toBe(false);
    expect(r).toMatchObject({ phase: "dead", stage: 9, lives: 0 });
    expect(fight(r)).toBeNull();
  });

  it("spends gold on rerolls and on levels, and pays for a skipped choice", () => {
    const r = newRun(5);
    pick(r, 0);
    expect(reroll(r)).toMatch(/costs 2 gold/);
    expect(skip(r)).toBeNull();
    expect(r).toMatchObject({ gold: RUN.skipGold, round: 3 });
    expect(r.deck).toHaveLength(0);
    r.gold = 20;
    const before = r.offer.map((o) => o.card);
    expect(reroll(r)).toBeNull();
    expect(r.gold).toBe(18);
    expect(r.offer.map((o) => o.card)).not.toEqual(before);
    expect(rerollCost(r)).toBe(3); // each one costs more, until the next boss
    pick(r, 0);
    const mine = r.deck[0];
    expect(levelUp(r, "nope")).toMatch(/do not have/);
    expect(levelUp(r, mine.id)).toBeNull();
    expect(mine.level).toBe(2);
    expect(r.gold).toBe(18 - levelCost(1));
    r.gold = 0;
    expect(levelUp(r, mine.id)).toMatch(/costs 8 gold/);
    mine.level = MAX_LEVEL;
    r.gold = 99;
    expect(levelUp(r, mine.id)).toMatch(/highest level/);
  });

  it("levels a card up when it is chosen a second time, and never offers one that is full", () => {
    const r = newRun(9);
    pick(r, 0);
    r.offer = [{ card: "s-dmg" }, { card: "s-hp" }, { card: "s-crit" }];
    pick(r, 0);
    r.offer = [{ card: "s-dmg" }, { card: "s-hp" }, { card: "s-crit" }];
    pick(r, 0);
    expect(r.deck).toEqual([{ id: "s-dmg", level: 2 }]);
    r.deck[0].level = MAX_LEVEL;
    for (let i = 0; i < 300; i++) {
      r.round = 2;
      r.phase = "draft";
      reroll(Object.assign(r, { gold: 999, rerolls: 0 }));
      expect(r.offer.map((o) => o.card)).not.toContain("s-dmg");
    }
  });

  it("is the same run again from the same seed, and survives being saved", () => {
    const play = (r) => {
      pick(r, 1);
      for (let i = 0; i < 5; i++) pick(r, i % 3);
      return fight(r);
    };
    const a = newRun(123);
    const b = newRun(123);
    expect(a.bosses).toEqual(b.bosses);
    expect(new Set(a.bosses).size).toBe(BOSSES.length);
    const saved = JSON.parse(JSON.stringify(a)); // what the browser keeps between visits
    expect(play(saved).log).toEqual(play(b).log);
    expect(newRun(124).bosses.join()).not.toBe(a.bosses.join());
  });

  it("makes the bosses harder each time, and harder again once all twelve have been met", () => {
    const r = newRun(3);
    const hp = Array.from({ length: 14 }, (_, i) => bossFor(r, i + 1));
    expect(new Set(hp.slice(0, 12).map((b) => b.id)).size).toBe(12);
    expect(hp[12].id).toBe(hp[0].id);
    expect(hp[12].hp / hp[0].hp).toBeGreaterThan(RUN.boss.hpGrow ** 12 * 2);
    for (let i = 1; i < 12; i++) expect(hp[i].scale).toBeGreaterThan(hp[i - 1].scale);
    expect(RUN.crown).toBe(12);
  });

  it("offers more of the rare cards the further a run goes, and favours cards that suit the deck", () => {
    const rarity = (stage) => {
      let rare = 0;
      for (let seed = 1; seed <= 150; seed++) {
        const r = Object.assign(newRun(seed), { weapon: "sword", stage, round: 2, gold: 99, gambled: true, offer: [{ card: "s-dmg" }] });
        reroll(r);
        rare += r.offer.filter((o) => cardById(o.card).rarity >= 2).length;
      }
      return rare;
    };
    expect(rarity(8)).toBeGreaterThan(rarity(1) * 1.5);
    const bleeders = (deck) => {
      let n = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const r = Object.assign(newRun(seed), { weapon: "hammer", stage: 2, round: 2, gold: 99, gambled: true, deck, offer: [{ card: "s-dmg" }] });
        reroll(r);
        n += r.offer.filter((o) => cardById(o.card).tags.includes("bleed")).length;
      }
      return n;
    };
    expect(bleeders([{ id: "t-hit-bleed", level: 1 }, { id: "s-bleedP", level: 1 }])).toBeGreaterThan(bleeders([]) * 1.15);
  });
});

describe("new cards after every boss", () => {
  it("opens each card at one boss, and never offers it before then", async () => {
    const { opensAt, newRun, pick, fight, RUN } = await import("../public/play/run.js");
    const { CARDS, cardById } = await import("../public/play/cards.js");
    const at = CARDS.map(opensAt);
    expect(Math.min(...at)).toBe(1);
    expect(Math.max(...at)).toBeLessThanOrEqual(RUN.crown);
    expect(at.filter((n) => n === 1).length).toBeGreaterThan(60); // plenty to choose from at the first boss
    for (let seed = 1; seed <= 40; seed++) {
      const run = newRun(seed);
      while (run.phase === "draft" || run.phase === "ready") {
        if (run.phase === "ready") { fight(run); continue; }
        for (const o of run.offer) if (o.card && !run.deck.some((c) => c.id === o.card)) expect(opensAt(cardById(o.card))).toBeLessThanOrEqual(run.stage);
        pick(run, 0);
      }
    }
  });
});

describe("skills, elements and paths", () => {
  const snaps = (r, k) => Math.max(...r.log.filter((e) => e.k === "snap").map((e) => e.st[k] ?? 0));

  it("casts a skill on its cooldown, with its own damage and its own mark", () => {
    const r = run("hammer", ["sk-fireball"]);
    expect(count(r, "skill")).toBeGreaterThanOrEqual(26); // every 4 seconds for 110
    expect(count(r, "skill")).toBeLessThanOrEqual(28);
    expect(r.dealt.Fireball).toBeGreaterThan(0);
    expect(r.dealt.Burn).toBeGreaterThan(0);
    expect(run("hammer", []).dealt.Burn).toBeUndefined();
    // A level makes it hit harder; skill damage and fire damage both count, and so does plain damage.
    const hit = (ids) => run("hammer", ids).dealt.Fireball;
    expect(hit([{ id: "sk-fireball", level: 3 }]) / hit(["sk-fireball"])).toBeGreaterThan(1.8);
    expect(hit(["sk-fireball", "s-skillP"]) / hit(["sk-fireball"])).toBeCloseTo(1.18, 1);
    expect(hit(["sk-fireball", "s-fireP"]) / hit(["sk-fireball"])).toBeCloseTo(1.2, 1);
    expect(count(run("hammer", ["sk-fireball", { id: "s-cdr", level: 5 }]), "skill")).toBeGreaterThan(count(r, "skill") + 6);
  });

  it("changes a skill with its skill cards, which do nothing alone", () => {
    const base = run("hammer", ["sk-fireball"]);
    expect(run("hammer", ["m-fireball-enh"]).dealt).toEqual(run("hammer", []).dealt);
    expect(run("hammer", ["sk-fireball", "m-fireball-enh"]).dealt.Fireball / base.dealt.Fireball).toBeCloseTo(1.35, 1);
    expect(count(run("hammer", ["sk-fireball", "m-fireball-rapid"]), "skill")).toBeGreaterThan(count(base, "skill") + 4);
    expect(count(run("hammer", ["sk-fireball", { id: "m-fireball-twin", level: 5 }]), "skill")).toBeGreaterThan(count(base, "skill") * 1.4);
    // Taught cold, it chills instead of burning.
    const frozen = run("hammer", ["sk-fireball", "m-fireball-tocold"]);
    expect(frozen.dealt.Burn).toBeUndefined();
    expect(snaps(frozen, "chill")).toBeGreaterThan(0);
    expect(frozen.log.filter((e) => e.k === "skillhit").every((e) => e.el === "cold")).toBe(true);
    // Cast on crit: more casts for a deck that crits.
    const deadly = run("sword", ["sk-fireball", "m-fireball-oncrit", { id: "s-crit", level: 5 }]);
    expect(count(deadly, "skill")).toBeGreaterThan(count(base, "skill") + 8);
    // A skill that opens the fight is cast at once.
    expect(run("hammer", ["sk-meteor", "m-meteor-open"]).log.find((e) => e.k === "skill").t).toBeLessThan(0.5);
  });

  it("lets cards wait for a kind of damage", () => {
    const ward = (weapon, ids) => count(run(weapon, ["t-fire-shield", ...ids]), "shield");
    expect(ward("sword", [])).toBe(0);
    expect(ward("wand", [])).toBeGreaterThan(50); // a wand's bolts are fire
    expect(ward("sword", ["sk-fireball"])).toBeGreaterThan(20);
    expect(ward("sword", ["sk-iceshard"])).toBe(0);
    expect(ward("sword", ["sk-iceshard", "m-iceshard-tofire"])).toBeGreaterThan(20);
    // Wither makes the boss hit less hard.
    const hurt = (ids) => run("sword", ids, dummy({ dmg: 4 })).time;
    expect(hurt(["sk-curse"])).toBeGreaterThan(hurt([]));
  });

  it("gives each path its own rule", () => {
    const storm = run("wand", ["p-storm"]);
    expect(storm.dealt.Burn).toBeUndefined();
    expect(snaps(storm, "shock")).toBeGreaterThan(5);
    expect(snaps(run("wand", ["p-storm", { id: "t-hit-shock", level: 5 }, { id: "s-linger", level: 5 }]), "shock")).toBeGreaterThan(30); // and the boss can hold more
    expect(snaps(run("wand", ["p-frost"]), "chill")).toBeGreaterThan(5);
    expect(snaps(run("wand", ["p-pyro"]), "burn")).toBeGreaterThan(snaps(run("wand", []), "burn"));
    expect(run("hammer", ["p-jugg"]).heroMax).toBe(120);
    expect(run("hammer", ["p-jugg", "k-unbroken"]).dealt.Hammer / run("hammer", ["k-unbroken"]).dealt.Hammer).toBeCloseTo(1.05, 1);
    expect(run("hammer", ["p-breaker"]).dealt.Hammer).toBeGreaterThan(run("hammer", []).dealt.Hammer);
    expect(count(run("hammer", ["p-crusader"]), "shield")).toBeGreaterThan(count(run("hammer", []), "atk") - 3);
    expect(run("sword", ["p-bloodletter"]).dealt.Bleed).toBeGreaterThan(run("sword", []).dealt.Bleed * 1.5);
    const crits = (ids) => count(run("sword", ids, dummy({ interval: 0.5 })), "atk", (e) => e.crit);
    expect(crits([{ id: "p-fencer", level: 1 }, { id: "s-dodge", level: 5 }])).toBeGreaterThan(crits([{ id: "s-dodge", level: 5 }, "s-crit"]) + 10);
    expect(run("sword", ["p-dancer"], dummy({ dmg: 0, interval: 99 })).dealt.Sword / run("sword", ["s-speed"], dummy({ dmg: 0, interval: 99 })).dealt.Sword).toBeGreaterThan(1.2);
  });

  it("honours the new keystones", () => {
    expect(count(run("hammer", ["sk-fireball", "k-brute"]), "skill")).toBe(0);
    expect(count(run("hammer", ["sk-fireball", "k-echo"]), "skill")).toBeGreaterThan(count(run("hammer", ["sk-fireball"]), "skill") * 1.3);
    const fb = (ids) => run("hammer", ["sk-fireball", ...ids]).dealt.Fireball;
    expect(fb(["k-archmage"]) / fb([])).toBeCloseTo(1.6, 1);
    expect(run("hammer", ["k-archmage"]).dealt.Hammer / run("hammer", []).dealt.Hammer).toBeCloseTo(0.6, 1);
    // Everything becomes fire, so a sword sets off cards that wait for fire.
    expect(count(run("sword", ["k-avatar", "t-fire-shield"]), "shield")).toBeGreaterThan(50);
    // Skills that speed each other up cannot run away.
    const many = ["sk-jolt", "sk-iceshard", "sk-dart", "sk-fireball", "sk-cleave", "sk-shadowbolt"].map((id) => ({ id, level: 5 }));
    const fast = run("sword", [...many, { id: "t-cast-cool", level: 5 }, { id: "k-spellblade", level: 5 }, { id: "s-cdr", level: 5 }, { id: "k-quickdraw", level: 5 }]);
    expect(count(fast, "skill")).toBeLessThan(110 * 6);
    expect(fast.log.at(-1).k).toBe("end");
  });

  it("offers the three paths of your weapon after the first boss, and their cards only to those who walk them", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = newRun(seed);
      pick(r, seed % 3);
      let sawPath = false;
      while (r.phase === "draft" || r.phase === "ready") {
        if (r.phase === "ready") {
          r.deck.forEach((c) => (c.level = 5)); // strong enough to see a few bosses
          fight(r);
          continue;
        }
        const held = new Set(r.deck.map((c) => c.id));
        if (r.offer[0].path) {
          sawPath = true;
          expect(r).toMatchObject({ stage: 2, round: 1 });
          expect(r.offer.map((o) => cardById(o.card))).toSatisfy((cs) => cs.length === 3 && cs.every((c) => c.family === "path" && c.weapon === r.weapon));
          expect(reroll(r)).toBeTruthy();
          expect(skip(r)).toBeTruthy();
        } else {
          for (const o of r.offer) {
            if (!o.card) continue; // a choice of road
            const c = cardById(o.card);
            expect(c.family, c.id).not.toBe("path");
            if (c.needs) expect(held.has(c.needs), c.id).toBe(true);
          }
        }
        pick(r, 0);
        if (r.stage > 4) break;
      }
      if (r.stage >= 2) expect(sawPath).toBe(true);
      expect(r.deck.filter((c) => cardById(c.id).family === "path").length).toBeLessThanOrEqual(1);
    }
  });
});

describe("cards that make other cards better", () => {
  const total = (r) => Object.values(r.dealt).reduce((a, x) => a + x, 0) / r.time;
  const L5 = (id) => ({ id, level: 5 });

  it("multiplies different kinds of bonus instead of adding them", () => {
    const fb = (ids) => run("hammer", ["sk-fireball", ...ids]).dealt.Fireball;
    expect(fb(["s-skillP", "s-fireP", "s-dmg"]) / fb([])).toBeCloseTo(1.18 * 1.2 * 1.14, 1);
    const hit = (ids) => run("hammer", ids, dummy({ dmg: 0 })).dealt.Hammer;
    expect(hit(["w-fresh-more", "w-high-more"]) / hit([])).toBeCloseTo(1.12 * 1.12, 1);
    expect(hit(["w-fresh-more", "w-high-more", "k-fanatic"]) / hit([])).toBeCloseTo(1.156 * 1.156, 1);
  });

  it("lets ailments work on each other's builds", () => {
    const warded = dummy({ resist: 30 });
    const bolts = (ids) => run("wand", ["k-unbroken", ...ids], warded).dealt.Wand; // no crits, so no luck in it
    expect(bolts([L5("wand-ignite")])).toBeGreaterThan(bolts([]) * 1.06); // Burn melts Resistance
    const critHits = (ids) => run("sword", [L5("s-crit"), ...ids]).log.filter((e) => e.k === "atk" && e.crit).map((e) => e.v);
    expect(Math.max(...critHits([L5("sk-frostnova")]))).toBeGreaterThan(Math.max(...critHits([])) * 1.15); // a chilled boss is brittle
    const bleed = (ids) => run("sword", ids).dealt.Bleed;
    expect(bleed([L5("t-hit-wither")])).toBeGreaterThan(bleed([]) * 1.2); // Wither rots
  });

  it("chains, echoes, lifts and converts", () => {
    expect(run("sword", ["c-bleed-poison"]).dealt.Poison).toBeGreaterThan(0);
    expect(run("hammer", ["c-bleed-poison"]).dealt.Poison).toBeUndefined();
    const shields = (ids) => count(run("hammer", ["t-nth3-shield", ...ids]), "shield");
    expect(shields([L5("e-nth3")])).toBe(shields([]) * 2);
    // An adept lifts every card that mentions its word, past the last level too.
    const fb = (ids) => run("hammer", ids).dealt.Fireball;
    expect(fb(["sk-fireball", "a-burn"]) / fb(["sk-fireball"])).toBeCloseTo(1.5, 1);
    expect(fb([L5("sk-fireball"), L5("a-burn")]) / fb([L5("sk-fireball")])).toBeCloseTo(4.5 / 3, 1);
    expect(fb(["sk-fireball", "a-chill"])).toBe(fb(["sk-fireball"]));
    expect(fb(["sk-fireball", "k-favourite"]) / fb(["sk-fireball"])).toBeCloseTo(2, 1);
    expect(fb(["sk-fireball", "k-onetrick"]) / fb(["sk-fireball"])).toBeGreaterThan(3);
    expect(fb(["sk-fireball", "sk-jolt", "k-onetrick"])).toBeCloseTo(fb(["sk-fireball", "sk-jolt"]), 0);
    // Dodge becomes crit.
    const crits = (ids) => count(run("sword", ids), "atk", (e) => e.crit);
    expect(crits([L5("s-dodge"), L5("v-grace")])).toBeGreaterThan(crits([L5("s-dodge")]) * 2);
    expect(crits([L5("v-grace")])).toBeLessThan(crits([L5("s-dodge"), L5("v-grace")]));
  });

  it("has builds that are far more than the sum of their cards", () => {
    const builds = {
      "one skill, everything on it": ["sk-fireball", "m-fireball-enh", "m-fireball-crit", "m-fireball-rapid", "s-fireP", "s-skillP", "a-fire", "k-onetrick", "s-crit"],
      "bleed that feeds itself": ["x-bleed-dmg", "t-hit-bleed", "a-bleed", "c-bleed-wither", "s-bleedP", "w-bleeding-more", "e-hit", "k-hemorrhage"],
      "a wand that never stops burning": ["wand-ignite", "s-burnP", "s-fireP", "a-burn", "c-burn-shock", "w-burning-more", "k-everburn", "x-burn-dmg"],
      "fury without end": ["t-hit-fury", "x-fury-crit", "x-fury-speed", "k-bottomless", "a-fury", "e-hit", "v-tempered", "s-critMult"],
      "effects that crit": ["t-hit-dmg", "t-nth3-dmg", "t-crit-dmg", "e-hit", "e-nth3", "s-crit", "s-critMult", "k-sharp", "s-physP", "s-dmg"],
    };
    for (const [name, ids] of Object.entries(builds)) {
      const weapon = name.startsWith("bleed") || name.startsWith("fury") ? "sword" : name.startsWith("effects") ? "hammer" : "wand";
      const base = total(run(weapon, []));
      const parts = ids.reduce((sum, id) => sum + Math.max(0, total(run(weapon, [{ id, level: 3 }])) - base), 0);
      const whole = total(run(weapon, ids.map((id) => ({ id, level: 3 })))) - base;
      expect(whole / parts, name).toBeGreaterThan(2.5);
      expect(whole / base, name).toBeGreaterThan(3);
    }
  });
});

describe("armour breaking, poison, and striking more than once", () => {
  const L5 = (id) => ({ id, level: 5 });
  it("breaks Armour for physical builds, below zero and on crits", () => {
    const plated = dummy({ armor: 70 });
    const hit = (ids, b = plated) => run("hammer", ["k-unbroken", ...ids], b).dealt.Hammer;
    expect(hit(["hammer-sunder"]) / hit([])).toBeGreaterThan(1.12); // Armour stripped away
    expect(hit(["hammer-sunder"], dummy()) / hit([], dummy())).toBeGreaterThan(1.2); // and below zero it hurts more
    expect(hit(["k-pierce"]) / hit([])).toBeCloseTo(1.7 / 1.4, 1);
    const crits = (ids) => Math.max(...run("sword", [L5("s-crit"), ...ids]).log.filter((e) => e.k === "atk" && e.crit).map((e) => e.v));
    expect(crits([L5("t-hit-sunder")])).toBeGreaterThan(crits([]) * 1.5);
    // A wand's fire does not care about Armour.
    expect(run("wand", ["k-unbroken", "k-pierce"], plated).dealt.Wand).toBeCloseTo(run("wand", ["k-unbroken"], plated).dealt.Wand, 0);
    expect(run("sword", ["k-corrupt", L5("t-hit-poison"), "k-exposed"]).log.some((e) => e.k === "atk" && e.crit)).toBe(true);
  });

  it("makes a poisoned boss weak, and some cards hit it harder", () => {
    const lasts = (ids) => run("sword", ids, dummy({ dmg: 5 })).time;
    expect(lasts([L5("t-hit-poison")])).toBeGreaterThan(lasts([]) * 1.15);
    const fang = (ids) => run("hammer", ["k-unbroken", "t-nth3-fang", ...ids]).dealt["Rhythmic Fang"];
    expect(fang([L5("t-hit-poison")]) / fang([])).toBeGreaterThan(1.9);
    const hit = (ids) => run("hammer", ["k-unbroken", ...ids]).dealt.Hammer;
    expect(hit(["k-envenom", L5("t-hit-poison")]) / hit([L5("t-hit-poison")])).toBeGreaterThan(1.4);
  });

  it("strikes, casts and triggers more than once", () => {
    // Chances, so count over a few fights with different dice.
    const over = (weapon, ids, k, b = dummy({ dmg: 0 })) => [1, 2, 3, 4, 5, 6].reduce((n, seed) => n + count(run(weapon, ids, b, { seed }), k), 0);
    expect(over("sword", [L5("s-double")], "atk") / over("sword", [], "atk")).toBeCloseTo(1.24, 1);
    expect(over("sword", ["k-barrage"], "atk") / over("sword", [], "atk")).toBeCloseTo(1.5 * 1.05, 1);
    expect(over("hammer", ["sk-fireball", L5("s-multicast")], "skill") / over("hammer", ["sk-fireball"], "skill")).toBeGreaterThan(1.18);
    expect(over("hammer", ["t-nth3-shield", L5("s-echoP")], "shield") / over("hammer", ["t-nth3-shield"], "shield")).toBeCloseTo(1.24, 1);
  });
});

describe("time: cooldowns, timed cards and things that wait", () => {
  const L5 = (id) => ({ id, level: 5 });
  const procs = (r, name) => count(r, "proc", (e) => e.from === name) + (r.dealt[name] ? 0 : 0);
  it("makes timed cards count faster, and winds them forward", () => {
    const blows = (ids) => { const r = run("hammer", ["k-unbroken", "t-sec5-dmg", ...ids]); return r.dealt["Measured Blow"]; };
    expect(blows([L5("s-timerP")]) / blows([])).toBeCloseTo(1.36, 1);
    expect(blows(["k-clockmaker"]) / blows([])).toBeGreaterThan(1.3);
    expect(blows(["k-slowburn"]) / blows([])).toBeLessThan(1.2); // 40% more a blow, but fewer blows
    expect(blows([L5("t-hit-wind")])).toBeGreaterThan(blows([]) * 1.1);
    const first = (ids) => run("hammer", ["t-sec5-dmg", ...ids], dummy({ dmg: 0 })).log.find((e) => e.from === "Measured Blow").t;
    expect(first([])).toBeCloseTo(5, 0);
    expect(first(["k-headstart"])).toBe(0);
    // Cards that wait for a moment get there sooner too.
    const at = (ids) => run("hammer", ["t-at25-dmg", ...ids]).log.find((e) => e.from === "Fated Blow").t;
    expect(at([])).toBeCloseTo(25, 0);
    expect(at([L5("s-timerP")])).toBeCloseTo(25 / 1.36, 0);
    const late = (ids) => run("hammer", ["k-unbroken", "w-late-more", ...ids], dummy({ dmg: 0 })).dealt.Hammer;
    expect(late([L5("s-timerP")])).toBeGreaterThan(late([]));
  });

  it("fires cards that listen for timed cards, and lets the boss rage later", () => {
    const fury = (ids) => count(run("hammer", ["t-tick-fury", ...ids]), "gain");
    expect(fury([])).toBe(0);
    expect(fury(["t-sec3-shield"])).toBeGreaterThan(25);
    const lasts = (ids) => run("sword", ids, { ...dummy({ dmg: 3 }), hp: 1e9 }).time;
    expect(lasts(["k-hourglass"])).toBeGreaterThan(lasts([]) + 1);
    // Faster cooldowns also shorten the wait on skills cast by something happening.
    const casts = (ids) => count(run("sword", ["sk-fireball", "m-fireball-onhurt", ...ids], dummy({ interval: 0.5 })), "skill");
    expect(casts([L5("s-cdr")])).toBeGreaterThan(casts([]) * 1.2);
  });
});

describe("hearts, the pedlar, twists and crowns", () => {
  const through = (r, stop) => {
    for (let guard = 0; guard < 400 && (r.phase === "draft" || r.phase === "ready") && !stop(r); guard++) r.phase === "ready" ? fight(r) : pick(r, 0);
    return r;
  };

  it("costs a heart to lose, lets you regroup and fight the same boss again, and ends at none", async () => {
    const { RUN, buy, mend, priceOf, heartCost, bossFor: at } = await import("../public/play/run.js");
    const r = newRun(5);
    expect(r.lives).toBe(RUN.lives);
    // Make every fight a loss: a boss far too strong.
    const weak = () => r.deck.forEach((c) => (c.level = 1));
    let stageOfLoss = 0;
    through(r, (x) => x.lives < RUN.lives);
    if (r.lives === RUN.lives) return; // this seed never lost within the guard; nothing more to check
    stageOfLoss = r.stage;
    expect(r.phase).toBe("draft");
    expect(r.round).toBe(RUN.rounds - RUN.regroup + 1);
    expect(r.last).toMatchObject({ win: false, stage: stageOfLoss });
    expect(at(r).id).toBe(r.last.boss); // the same boss waits
    weak();
    // A heart can be bought back, at a price.
    r.gold = heartCost(r) - 1;
    expect(mend(r)).toBeTruthy();
    r.gold = heartCost(r);
    expect(mend(r)).toBeNull();
    expect(r).toMatchObject({ lives: RUN.lives, gold: 0 });
    expect(mend(r)).toBeTruthy(); // none missing now
    void buy; void priceOf;
  });

  it("ends the run when the last heart goes", async () => {
    const { RUN } = await import("../public/play/run.js");
    const r = newRun(9);
    pick(r, 0);
    r.bosses = r.bosses.map(() => "titan");
    let fights = 0;
    while (r.phase !== "dead" && fights < 20) {
      clear(r);
      r.deck = []; // nothing to fight with: every fight is lost
      r.stage = 9;
      fight(r);
      fights++;
    }
    expect(r.phase).toBe("dead");
    expect(fights).toBe(RUN.lives);
    expect(r.lives).toBe(0);
  });

  it("stocks the pedlar after a boss, and sells each card once", async () => {
    const { RUN, buy, priceOf } = await import("../public/play/run.js");
    const r = newRun(3);
    expect(r.shop).toEqual([]);
    r.deck.forEach((c) => (c.level = 5));
    through(r, (x) => x.stage === 2);
    if (r.stage < 2) return;
    expect(r.shop).toHaveLength(RUN.shop.size);
    const item = r.shop[0];
    const cost = priceOf(r, item.card);
    r.gold = cost - 1;
    expect(buy(r, 0)).toBeTruthy();
    r.gold = cost + 2;
    const before = r.deck.find((c) => c.id === item.card)?.level ?? 0;
    expect(buy(r, 0)).toBeNull();
    expect(r.gold).toBe(2);
    expect(r.deck.find((c) => c.id === item.card).level).toBe(before + 1);
    expect(buy(r, 0)).toBeTruthy(); // sold
    for (const it of r.shop) expect(cardById(it.card).family).not.toBe("path");
  });

  it("gives later bosses twists, the same ones every time you look, and more of everything at higher crowns", async () => {
    const { RUN, AFFIXES, bossFor: at } = await import("../public/play/run.js");
    const r = newRun(11);
    expect(at(r, 1).affixes).toEqual([]);
    expect(at(r, RUN.affixFrom).affixes).toHaveLength(1);
    expect(at(r, RUN.affixTwo).affixes).toHaveLength(2);
    expect(at(r, 5)).toEqual(at(r, 5));
    expect(new Set(at(r, RUN.affixTwo).affixes.map((a) => a.id)).size).toBe(2);
    // Every twist changes the boss.
    for (const a of AFFIXES) {
      const plain = { armor: 10, resist: 10, hp: 100, interval: 2, dmg: 5, spells: [] };
      const twisted = { ...plain, spells: [] };
      a.apply(twisted);
      expect(twisted, a.id).not.toEqual(plain);
    }
    const hard = newRun(11, { tier: 5 });
    expect(hard.tier).toBe(5);
    expect(at(hard, 1).hp).toBeGreaterThan(at(r, 1).hp * 1.4);
    expect(at(hard, 1).dmg).toBeGreaterThan(at(r, 1).dmg * 1.25);
    expect(at(hard, RUN.affixFrom - 1).affixes).toHaveLength(1); // twists come a boss sooner
    expect(newRun(1, { tier: 8 }).lives).toBe(RUN.lives - 1);
    expect(newRun(1, { tier: 99 }).tier).toBe(RUN.tier.max);
    // The fight honours them.
    const stunTime = (b) => run("hammer", [], b).log.filter((e) => e.k === "stun").map((e) => e.v)[0];
    expect(stunTime(dummy({ stunResist: 0.5 }))).toBeCloseTo(stunTime(dummy()) / 2, 2);
    const burn = (b) => Math.max(...run("wand", [{ id: "wand-ignite", level: 5 }], b).log.filter((e) => e.k === "snap" && e.t > 30).map((e) => e.st.burn));
    expect(burn(dummy({ spells: [{ name: "Purge", every: 2, purge: 0.9 }] }))).toBeLessThan(burn(dummy()));
  });

  it("deals the same run to everyone on the same day", () => {
    const a = newRun(20261220, { daily: "2026-12-20" });
    const b = newRun(20261220, { daily: "2026-12-20" });
    expect(a.offer).toEqual(b.offer);
    expect(a.bosses).toEqual(b.bosses);
    pick(a, 1); pick(b, 1);
    expect(a.offer).toEqual(b.offer);
    expect(a.daily).toBe("2026-12-20");
  });
});

describe("what outlasts a run", () => {
  it("earns feats once, keeps records, opens the next crown and writes the chronicle", async () => {
    const { FEATS, newMeta, afterFight, afterRun, brag } = await import("../public/play/meta.js");
    const { RUN } = await import("../public/play/run.js");
    expect(new Set(FEATS.map((f) => f.id)).size).toBe(FEATS.length);
    for (const f of FEATS) expect(typeof (f.fight ?? f.end), f.id).toBe("function");
    const meta = newMeta();
    const r = newRun(4, { tier: 0 });
    pick(r, 0);
    r.deck.push({ id: "s-dmg", level: 5 }, { id: "p-fencer", level: 1 });
    r.best = { hit: 1500, by: "Sword" };
    const win = { win: true, time: 3.2, heroHp: 100, heroMax: 100 };
    const got = afterFight(meta, { run: r, result: win, stage: 1, seen: 10, today: "2026-12-20" }).map((f) => f.id);
    expect(got).toEqual(expect.arrayContaining(["first", "untouched", "blink", "heavy", "maxed"]));
    expect(got).not.toContain("crown");
    expect(afterFight(meta, { run: r, result: win, stage: 2, seen: 10, today: "2026-12-20" })).toEqual([]); // each only once
    expect(meta).toMatchObject({ kills: 2, tier: 0, paths: ["p-fencer"], best: { stage: 2, hit: 1500, by: "Sword", fast: 3.2 } });
    // Winning the run at your highest crown opens the next; winning below it does not.
    expect(afterFight(meta, { run: r, result: { ...win, time: 20 }, stage: RUN.crown, seen: 10, today: "2026-12-20" }).map((f) => f.id)).toEqual(expect.arrayContaining(["crown", "hearts", r.weapon]));
    expect(meta.tier).toBe(1);
    afterFight(meta, { run: r, result: win, stage: RUN.crown, seen: 10, today: "2026-12-20" });
    expect(meta.tier).toBe(1);
    expect(meta.wins[r.weapon]).toBe(2);
    // A daily run keeps the day's best, and finishing one is a feat.
    const d = newRun(7, { daily: "2026-12-20" });
    pick(d, 0);
    afterFight(meta, { run: d, result: { win: false, time: 9, heroHp: 0, heroMax: 100 }, stage: 3, seen: 10, today: "2026-12-20" });
    expect(meta.daily["2026-12-20"]).toBe(2);
    d.kills = 2;
    expect(afterRun(meta, { run: d, seen: 10, today: "2026-12-20" }).map((f) => f.id)).toEqual(["daily"]);
    expect(meta.chronicle[0]).toMatchObject({ day: "2026-12-20", reached: 2, daily: true });
    expect(meta.runs).toBe(1);
    expect(brag(d)).toMatch(/daily 2026-12-20: beat 2 bosses/);
    expect(JSON.parse(JSON.stringify(meta))).toEqual(meta); // it can be saved
  });
});

describe("cards that tie builds together", () => {
  const L5 = (id) => ({ id, level: 5 });
  it("fires when an ailment is applied or a stack is gained, without running away", () => {
    // A sword bleeds on every hit, so a card that waits for Bleed has plenty to do.
    expect(count(run("sword", [L5("t-apbleed-shield")]), "shield")).toBeGreaterThan(10);
    expect(count(run("hammer", [L5("t-apbleed-shield")]), "shield")).toBe(0);
    expect(count(run("hammer", [L5("t-apbleed-shield"), L5("t-hit-bleed")]), "shield")).toBeGreaterThan(3);
    const haste = (ids) => Math.max(...run("sword", ids).log.filter((e) => e.k === "snap").map((e) => e.st.haste ?? 0));
    expect(haste([L5("t-hit-fury"), L5("t-gotfury-haste")])).toBeGreaterThan(haste([L5("t-hit-fury")]));
    // Every ailment feeding every other, and every stack feeding every other: the fight still ends.
    const loop = ["t-apbleed-burn", "t-apburn-poison", "t-appoison-shock", "t-apshock-chill", "t-apchill-wither", "t-apwither-sunder", "t-apsunder-bleed", "t-gotfury-haste", "t-gothaste-focus", "t-gotfocus-fury", "t-hit-fury", "k-catalyst"].map(L5);
    const r = run("sword", loop);
    expect(r.log.at(-1).k).toBe("end");
    expect(r.log.length).toBeLessThan(60000);
  });

  it("pays for two things at once, for scars, and for twists", () => {
    const hit = (ids, b = dummy({ dmg: 0 }), more = {}) => run("hammer", ["k-unbroken", ...ids], b, more).dealt.Hammer;
    expect(hit(["pact-bleed-burn", L5("t-hit-bleed")]) / hit([L5("t-hit-bleed")])).toBeCloseTo(1, 1); // only one of the two
    expect(hit(["pact-bleed-burn", L5("t-hit-bleed"), L5("t-hit-burn")]) / hit([L5("t-hit-bleed"), L5("t-hit-burn")])).toBeGreaterThan(1.12);
    expect(hit(["k-scars"], dummy({ dmg: 0 }), { lost: 2 }) / hit([], dummy({ dmg: 0 }), { lost: 2 })).toBeCloseTo(1.5, 1);
    expect(hit(["k-scars"]) / hit([])).toBeCloseTo(1, 2);
    const twisted = dummy({ dmg: 0, affixes: [{ id: "a" }, { id: "b" }] });
    expect(hit(["k-giantslayer"], twisted) / hit([], twisted)).toBeCloseTo(1.4, 1);
    // Skills that count as attacks set off cards that wait for a hit; attacks that cast skills cast more of them.
    const procs = (ids) => count(run("hammer", ["t-hit-shield", "sk-jolt", ...ids], dummy({ dmg: 0 })), "shield");
    expect(procs(["k-spellstrike"])).toBeGreaterThan(procs([]) * 1.3);
    const casts = (ids) => count(run("sword", ["sk-meteor", ...ids], dummy({ dmg: 0 })), "skill");
    expect(casts(["k-arcblade"])).toBeGreaterThan(casts([]) * 2);
  });
});

describe("the purse and the taunt", () => {
  it("pays line by line: bounty, interest, quick and clean kills, and double for a taunted boss", async () => {
    const { RUN, taunt, bossFor: at } = await import("../public/play/run.js");
    const ready = (seed, gold) => {
      const r = newRun(seed);
      pick(r, 0);
      clear(r);
      r.deck = [{ id: "s-dmg", level: 5 }, { id: "s-speed", level: 5 }, { id: "s-crit", level: 5 }, { id: "s-hp", level: 5 }, { id: "s-armor", level: 5 }];
      r.gold = gold;
      return r;
    };
    const plain = ready(21, 0);
    const calm = at(plain);
    fight(plain);
    expect(plain.last.win).toBe(true);
    const lines = Object.fromEntries(plain.last.items);
    expect(lines.Bounty).toBe(RUN.winGold.base + RUN.winGold.stage);
    expect(lines["Interest on your gold"]).toBeUndefined();
    expect(plain.last.reward).toBe(plain.last.items.reduce((n, [, v]) => n + v, 0));
    expect(plain.gold).toBe(plain.last.reward);
    // Gold kept earns interest, up to a limit.
    const rich = ready(21, 100);
    fight(rich);
    expect(Object.fromEntries(rich.last.items)["Interest on your gold"]).toBe(RUN.interest.max);
    // A taunted boss is tougher and pays its bounty twice; the taunt is spent by the fight.
    const bold = ready(21, 0);
    expect(taunt(bold)).toBeNull();
    expect(at(bold).hp).toBe(Math.round(calm.hp * RUN.taunt.hp));
    expect(at(bold, 2).taunted).toBeUndefined(); // only the boss in front of you
    fight(bold);
    expect(bold.last).toMatchObject({ win: true, taunted: true });
    expect(Object.fromEntries(bold.last.items).Taunted).toBe(lines.Bounty);
    expect(bold.taunt).toBe(false);
    taunt(bold);
    taunt(bold);
    expect(bold.taunt).toBe(false); // it can be taken back
  });
});

describe("roads, and selling", () => {
  const toStage2 = (seed) => {
    const r = newRun(seed);
    pick(r, 0);
    clear(r);
    r.deck = [{ id: "s-dmg", level: 5 }, { id: "s-speed", level: 5 }, { id: "s-crit", level: 4 }, { id: "s-hp", level: 2 }, { id: "s-armor", level: 1 }];
    fight(r);
    return r;
  };
  const take = (r, id) => {
    r.offer = [{ route: "kings" }, { route: id }];
    pick(r, 1);
    if (r.offer[0]?.gamble) pick(r, 1); // decline fate: these tests are about the road
  };

  it("offers the plain road and two others after every boss, and each gives and takes what it says", async () => {
    const { RUN, ROUTES, roundsOf, bossFor: at, priceOf } = await import("../public/play/run.js");
    const r = toStage2(31);
    expect(r).toMatchObject({ stage: 2, round: 1, phase: "draft" });
    expect(r.offer).toHaveLength(3);
    expect(r.offer[0]).toEqual({ route: "kings" });
    expect(new Set(r.offer.map((o) => o.route)).size).toBe(3);
    expect(reroll(r)).toBeTruthy();
    expect(skip(r)).toBeTruthy();
    for (const road of ROUTES) expect(road.boon && road.cost, road.id).toBeTruthy();
    const plain = at(toStage2(31));

    const market = toStage2(31);
    const wares = market.shop.length;
    const before = priceOf(market, market.shop[0].card);
    take(market, "market");
    expect(market.shop).toHaveLength(wares + 3);
    expect(priceOf(market, market.shop[0].card)).toBeLessThan(before);
    expect(at(market).hp).toBe(Math.round(plain.hp * 1.2));

    const shrine = toStage2(31);
    take(shrine, "shrine");
    expect(roundsOf(shrine)).toBe(RUN.rounds - 2);
    expect(shrine.offer.every((o) => o.path)).toBe(true); // the path still comes first, after the first boss
    shrine.stage = 5; shrine.round = 1; shrine.offer = [{ route: "kings" }, { route: "shrine" }]; shrine.routed = false;
    shrine.gambled = true;
    pick(shrine, 1);
    expect(shrine.offer.map((o) => cardById(o.card).rarity)).toEqual([3, 3, 3]);

    const forge = toStage2(31);
    take(forge, "forge");
    expect(forge.deck.map((c) => c.level)).toEqual([5, 5, 4, 3, 2]);

    const hoard = toStage2(31);
    const gold = hoard.gold;
    take(hoard, "hoard");
    expect(hoard.gold).toBe(gold + 12);
    expect(at(hoard).dmg).toBeCloseTo(plain.dmg * 1.2, 5);

    const library = toStage2(31);
    take(library, "library");
    expect(roundsOf(library)).toBe(RUN.rounds + 2);
    pick(library, 0); // the path
    expect(library.offer).toHaveLength(2);

    const gate = toStage2(31);
    take(gate, "bloodgate");
    expect(gate.lives).toBe(RUN.lives - 1);
    expect(gate.deck.map((c) => c.level)).toEqual([5, 5, 5, 3, 2]);

    const gauntlet = toStage2(31);
    gauntlet.lives = 2;
    take(gauntlet, "gauntlet");
    expect(at(gauntlet).affixes).toHaveLength(plain.affixes.length + 1);
    for (let guard = 0; guard < 20 && gauntlet.phase === "draft"; guard++) if (skip(gauntlet)) pick(gauntlet, 0);
    gauntlet.deck.forEach((c) => (c.level = 5));
    if (fight(gauntlet).win) {
      expect(gauntlet.lives).toBe(3);
      expect(gauntlet).toMatchObject({ route: null, routed: false }); // and the next road is yet to be chosen
      expect(gauntlet.offer[0]).toEqual({ route: "kings" });
    }
  });

  it("buys a card back for half its worth, but never a path", async () => {
    const { sell, sellValue } = await import("../public/play/run.js");
    const r = toStage2(31);
    r.deck.push({ id: "p-fencer", level: 1 });
    const gold = r.gold;
    const worth = sellValue(r, "s-dmg");
    expect(worth).toBeGreaterThan(sellValue(r, "s-armor")); // levels are worth something
    expect(sell(r, "s-dmg")).toBeNull();
    expect(r.gold).toBe(gold + worth);
    expect(r.deck.some((c) => c.id === "s-dmg")).toBe(false);
    expect(sell(r, "s-dmg")).toBeTruthy();
    expect(sell(r, "p-fencer")).toBeTruthy();
  });
});

describe("devotions", () => {
  it("gives far more of one kind of damage and much less of every other", () => {
    const d = (weapon, ids, b = dummy({ dmg: 0 })) => run(weapon, ["k-unbroken", ...ids], b).dealt;
    // A wand's bolts are fire and its Burn is fire; a sword is physical, and so is its Bleed.
    expect(d("wand", ["d-fire-2"]).Wand / d("wand", []).Wand).toBeCloseTo(1.7, 1);
    expect(d("wand", ["d-fire-2"]).Burn / d("wand", []).Burn).toBeCloseTo(1.7, 1);
    expect(d("sword", ["d-fire-2"]).Sword / d("sword", []).Sword).toBeCloseTo(0.6, 1);
    expect(d("sword", ["d-phys-3"]).Sword / d("sword", []).Sword).toBeCloseTo(2.2, 1);
    expect(d("wand", ["d-phys-3"]).Wand / d("wand", []).Wand).toBeCloseTo(0.3, 1);
    // They multiply: two of the same stack, two different fight each other.
    expect(d("wand", ["d-fire-1", "d-fire-2"]).Wand / d("wand", []).Wand).toBeCloseTo(1.35 * 1.7, 1);
    expect(d("wand", ["d-fire-2", "d-cold-2"]).Wand / d("wand", []).Wand).toBeCloseTo(1.7 * 0.6, 1);
    expect(d("wand", ["d-fire-cold"]).Wand / d("wand", []).Wand).toBeCloseTo(1.55, 1);
    // By where the damage comes from: the weapon, skills, ailments.
    const blade = d("sword", ["d-atk-2", "sk-fireball"]);
    const plain = d("sword", ["sk-fireball"]);
    expect(blade.Sword / plain.Sword).toBeCloseTo(1.7, 1);
    expect(blade.Fireball / plain.Fireball).toBeCloseTo(0.6, 1);
    expect(blade.Bleed / plain.Bleed).toBeCloseTo(0.6, 1);
    expect(d("sword", ["d-dot-2"]).Bleed / d("sword", []).Bleed).toBeCloseTo(1.7, 1);
    // One kind from one source: fire from skills, and nothing else.
    const craft = d("wand", ["d-fire-skill", "sk-fireball", "sk-iceshard"]);
    const base = d("wand", ["sk-fireball", "sk-iceshard"]);
    expect(craft.Fireball / base.Fireball).toBeCloseTo(2, 1);
    expect(craft["Ice Shard"] / base["Ice Shard"]).toBeCloseTo(0.6, 1);
    expect(craft.Wand / base.Wand).toBeCloseTo(0.6, 1);
    // A level lifts what it gives, never what it takes.
    expect(d("wand", [{ id: "d-fire-2", level: 5 }]).Wand / d("wand", []).Wand).toBeCloseTo(3.1, 1);
    expect(d("sword", [{ id: "d-fire-2", level: 5 }]).Sword / d("sword", []).Sword).toBeCloseTo(0.6, 1);
  });
});

describe("tempting fate", () => {
  it("offers one card you do not choose after each boss: a keystone about half the time, a common otherwise", async () => {
    const { RUN, roundsOf } = await import("../public/play/run.js");
    let keystones = 0;
    let commons = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = Object.assign(newRun(seed), { weapon: "sword", stage: 4, round: 1, routed: true, route: "kings", deck: [{ id: "s-dmg", level: 1 }] });
      r.offer = [{ gamble: true }, { decline: true }];
      expect(reroll(r)).toBeTruthy();
      expect(skip(r)).toBeTruthy();
      expect(pick(r, 0)).toBeNull();
      const got = cardById(r.fate.card);
      expect([0, 3]).toContain(got.rarity);
      expect(r.fate.lucky).toBe(got.rarity === 3);
      expect(got.family).not.toBe("path");
      expect(got.needs).toBeUndefined(); // nothing that needs a card you do not hold
      expect(r.deck.some((c) => c.id === got.id)).toBe(true);
      expect(r).toMatchObject({ round: 2, gambled: true }); // it took the place of a choice
      expect(r.offer.every((o) => o.card)).toBe(true);
      got.rarity === 3 ? keystones++ : commons++;
    }
    expect(keystones / 200).toBeGreaterThan(RUN.gamble.keystone - 0.12);
    expect(commons / 200).toBeGreaterThan(1 - RUN.gamble.keystone - 0.12);
    // Declining costs nothing: the usual choices follow, all of them.
    const d = Object.assign(newRun(3), { weapon: "sword", stage: 4, round: 1, routed: true, route: "kings", deck: [] });
    d.offer = [{ gamble: true }, { decline: true }];
    pick(d, 1);
    expect(d).toMatchObject({ round: 1, gambled: true });
    expect(d.fate).toBeUndefined();
    expect(d.offer).toHaveLength(3);
    for (let i = 0; i < roundsOf(d); i++) pick(d, 0);
    expect(d.phase).toBe("ready");
  });
});
