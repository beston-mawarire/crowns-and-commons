// The fight. Nobody plays it: the deck does. Given a weapon, a deck and a boss, this works
// out everything that happens, twenty times a second, and writes it down as a list of events
// for the screen to play back. The same seed always gives the same fight.

import { WEAPONS, AIL_OF, cardById, scale, amount, modAt, mentions, adeptLevels } from "./cards.js";

export const RULES = {
  hp: 100,
  critMult: 150,
  /** Everyone can dodge and block a little, so cards that wait for a dodge or a block always do something. */
  dodge: 5,
  block: 5,
  step: 0.05,
  /** After this many seconds the boss grows angrier every second, and after `limit` it simply wins. */
  enrageAt: 50,
  enrage: 6,
  limit: 110,
  cap: { dodge: 60, block: 60, shock: 30, chill: 20, wither: 20, sunder: 30, stack: 25 },
  /** Damage a second for each stack, and how much of the stack fades each second. */
  /** Ailments also work on each other's builds: see `stunned`, `melt`, `brittle` and `rot`. */
  bleed: { dmg: 0.5, fade: 0.15, stunned: 1.5 },
  burn: { dmg: 0.9, fade: 0.3, melt: 1 },
  poison: { dmg: 0.18, fade: 0, weak: 0.75, weakCap: 30 },
  sunder: { armor: 2, crit: 2, fade: 0.05 },
  shock: { amp: 2, fade: 0.08 },
  chill: { slow: 2.5, fade: 0.08, brittle: 2 },
  wither: { less: 1.5, fade: 0.08, rot: 2 },
  /** A skill that is also cast by something happening waits this long between such casts. */
  skillWait: { crit: 3, hurt: 3, guard: 0.5, stun: 0.5 },
  stack: { fury: 2, haste: 2, focus: 1.5 },
  hammerStun: 0.7,
  /** After a stun the boss cannot be stunned again for this long, and a stunned boss cannot be stunned longer. */
  stunRest: 1.5,
  /** However much says "faster cooldowns", a skill never recharges in less than this share of its time. */
  cdFloor: 0.35,
};

/** These flags are a fact about the card, not a number that grows with its level. */
const FIXED = new Set(["hpMul", "noCrit", "slow", "hasteCap", "lessDmg", "bleedFast", "burnStays", "selfBurn", "gamble", "dotCrit", "convert", "weaponLess", "noSkills", "allEl", "poisonFast", "skillCost", "echoAll", "cdSlow", "skillLess", "lucky", "takeMore", "bleedHold", "dodgeCrit", "wandEl", "pyro", "ailPlus", "barrage", "headStart", "timeSlow", "spellstrike", "bladeCast"]);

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

/** Read a deck once, before the fight: what is always on, and what waits for something to happen. */
export function compile(deck) {
  const out = { s: {}, more: [], sc: [], cd: [], on: {}, fl: {}, levels: 0, size: deck.length, skills: [], chain: {}, echo: {}, cv: [], focus: [] };
  const skills = new Map();
  const mods = [];
  // Some cards lift others: work out the level every card really plays at before reading any of them.
  const held = deck.map(({ id, level }) => ({ c: cardById(id), real: level, level })).filter((x) => x.c);
  for (const a of held) {
    if (!a.c.adept) continue;
    for (const x of held) if (x !== a && !x.c.adept && mentions(x.c, a.c.adept.word)) x.level += adeptLevels(a.real);
  }
  const fav = held.find((x) => x.c.fl?.favourite);
  if (fav) {
    const best = held.filter((x) => x !== fav && !x.c.adept).sort((a, b) => b.real - a.real)[0];
    if (best) best.level += 1 + adeptLevels(fav.real);
  }
  for (const { c, level, real } of held) {
    if (c.chain) (out.chain[c.chain.from] ??= []).push({ to: c.chain.to, chance: scale(c.chain.chance, level), name: c.name });
    if (c.focus) out.focus.push({ el: c.focus.el, src: c.focus.src, up: scale(c.focus.up, level), down: c.focus.down });
    if (c.echo) out.echo[c.echo.on] = Math.min(100, scale(c.echo.chance, level));
    for (const x of c.cv ?? []) out.cv.push({ from: x.from, to: x.to, pct: scale(x.pct, level) });
    out.levels -= level - real; // only levels you paid for count as levels
    if (c.skill) skills.set(c.skill.id, { card: c, def: c.skill, level, m: { dmg: 0, cd: 0, twice: 0, crit: 0, critMult: 0, ail: 0, gain: {}, shield: 0, heal: 0, empower: 0, slow: 0, ready: false, trig: [], el: null } });
    if (c.mod) mods.push({ skill: c.mod.skill, m: modAt(c.mod.m, level) });
    out.levels += level - 1;
    for (const [k, v] of Object.entries(c.s ?? {})) out.s[k] = (out.s[k] ?? 0) + scale(v, level);
    if (c.more) out.more.push(scale(c.more, level));
    for (const x of c.sc ?? []) out.sc.push({ stat: x.stat, per: scale(x.per, level), src: x.src });
    for (const x of c.cd ?? []) out.cd.push({ cond: x.cond, stat: x.stat, v: scale(x.v, level) });
    for (const t of c.tr ?? []) (out.on[t.on] ??= []).push({ card: c, t, level });
    for (const [k, v] of Object.entries(c.fl ?? {})) out.fl[k] = FIXED.has(k) ? (k === "hpMul" ? (out.fl[k] ?? 1) * v : Math.max(out.fl[k] ?? 0, v)) : (out.fl[k] ?? 0) + (k === "swordBleed" || k === "wandBurn" ? level : scale(v, level));
  }
  // Skill cards change the one skill they name, and do nothing without it.
  for (const { skill, m } of mods) {
    const sk = skills.get(skill);
    if (!sk) continue;
    for (const [k, v] of Object.entries(m)) {
      if (k === "gain") for (const [g, n] of Object.entries(v)) sk.m.gain[g] = (sk.m.gain[g] ?? 0) + n;
      else if (k === "trig") sk.m.trig.push(v);
      else if (k === "el") sk.m.el = v;
      else if (k === "ready") sk.m.ready = true;
      else sk.m[k] += v;
    }
  }
  out.skills = [...skills.values()];
  return out;
}

export function simulate({ weapon: weaponId, deck, boss: bossDef, seed = 1, gold = 0, stage = 1, lost = 0 }) {
  const twists = bossDef.affixes?.length ?? 0;
  const R = RULES;
  const rnd = mulberry(seed);
  const weapon = WEAPONS.find((w) => w.id === weaponId);
  const D = compile(deck);
  const F = D.fl;
  const log = [];
  const dealt = {}; // damage done, by what did it
  let t = 0;
  let depth = 0;
  let found = 0;
  let over = null;

  const maxHp = Math.max(10, Math.round((R.hp + (D.s.hp ?? 0)) * (F.hpMul ?? 1)));
  const hero = { hp: maxHp, max: maxHp, shield: Math.min(maxHp, D.s.shield0 ?? 0), fury: 0, haste: 0, focus: 0, buffs: [], next: 0, swings: 0, hits: 0, first: true, cheated: false, lowFired: false, healedAt: -9, lost: 0, dots: [], casts: 0, mains: 0, blade: 0, clock: 0, ticks: 0, lastCast: -9, lastHurt: -9, combo: 0, nextCrit: false, evade: 0, empower: 0, lastEl: {} };
  const boss = { hp: bossDef.hp, max: bossDef.hp, shield: 0, next: bossDef.interval, spells: bossDef.spells.map((s) => ({ ...s, next: s.every * 0.6 })), stun: 0, bleed: 0, burn: 0, poison: 0, shock: 0, chill: 0, wither: 0, sunder: 0, rage: 0, halved: false, stunFree: 0 };
  const skills = F.noSkills ? [] : D.skills.map((sk) => ({ ...sk, next: 0, last: -9, trigAt: -9, reset: false }));
  const AILMENTS = ["bleed", "burn", "poison", "shock", "chill", "wither", "sunder"];
  /** What is left of the boss's Armour. Burn melts it to nothing; Sunder and a few keystones take it below. */
  const armourNow = () => Math.max(0, bossDef.armor - boss.burn * R.burn.melt) - boss.sunder * R.sunder.armor - boss.poison * (F.poisonSunder ?? 0) - (F.pierce ?? 0);
  const ailing = () => AILMENTS.filter((k) => boss[k] >= 1).length;

  const ev = (k, more = {}) => log.push({ t: Math.round(t * 100) / 100, k, h: Math.max(0, Math.round(hero.hp)), sh: Math.round(hero.shield), b: Math.max(0, Math.round(boss.hp)), bs: Math.round(boss.shield), ...more });
  const snap = () => ev("snap", { st: { bleed: Math.floor(boss.bleed), burn: Math.floor(boss.burn), poison: Math.floor(boss.poison), shock: Math.floor(boss.shock), chill: Math.floor(boss.chill), wither: Math.floor(boss.wither), sunder: Math.floor(boss.sunder), stun: boss.stun > t, fury: hero.fury, haste: hero.haste, focus: hero.focus, rage: boss.rage } });

  // ---- what is true right now
  const source = (id) => {
    switch (id) {
      case "missing": return (1 - hero.hp / hero.max) * 100;
      case "bleed": case "burn": case "poison": case "shock": case "chill": case "wither": case "sunder": return Math.floor(boss[id]);
      case "skills": return skills.length;
      case "casts": return hero.casts;
      case "hp": return hero.max / 10;
      case "ailments": return ailing();
      case "shield": return hero.shield;
      case "fury": case "haste": case "focus": return hero[id];
      case "cards": return D.size;
      case "gold": return gold;
      case "lost": return lost;
      case "twists": return twists;
      case "stage": return stage - 1;
      case "armor": return D.s.armor ?? 0;
      case "time": return t;
      case "levels": return D.levels;
      default: return 0;
    }
  };
  const holds = (cond) => {
    switch (cond) {
      case "high": return hero.hp >= hero.max * 0.8;
      case "low": return hero.hp <= hero.max * 0.5;
      case "dying": return hero.hp < hero.max * 0.3;
      case "full": return hero.hp >= hero.max;
      case "exec": return boss.hp <= boss.max * 0.3;
      case "fresh": return boss.hp >= boss.max * 0.7;
      case "stunned": return boss.stun > t;
      case "shielded": return hero.shield > 0;
      case "early": return t < 6;
      case "late": return hero.clock > 15;
      case "bleeding": return boss.bleed >= 10;
      case "burning": return boss.burn >= 8;
      case "poisoned": return boss.poison >= 12;
      case "shocked": return boss.shock >= 8;
      case "chilled": return boss.chill >= 6;
      case "withered": return boss.wither >= 6;
      case "sundered": return boss.sunder >= 8;
      default: {
        // Pacts: two things at once.
        const [kind, a, b] = cond.split(":");
        if (kind === "both") return boss[a] >= 1 && boss[b] >= 1;
        if (kind === "stacks") return hero[a] >= 5 && hero[b] >= 5;
        return false;
      }
      case "exposed": return armourNow() < 0;
      case "casting": return t - hero.lastCast <= 2 * lasting();
      case "enraged": return t > enrageAt() || boss.rage > 0;
      case "ailing3": return ailing() >= 3;
      case "unhurt": return t - hero.lastHurt >= 3;
      case "after20": return hero.clock >= 20;
    }
  };
  // Timed cards count on a clock of their own, which "faster timed effects" speeds up.
  const timerRate = () => Math.max(0.2, (1 + stat("timerP") / 100) * (1 - (F.timeSlow ?? 0) / 100));
  const lasting = () => 1 + stat("durP") / 100;
  const enrageAt = () => Math.max(10, R.enrageAt + (F.enrageLate ?? 0) - (bossDef.enrageEarly ?? 0));
  const stat = (k, converted = true) => {
    let v = D.s[k] ?? 0;
    // One stat added as another. What is added is never converted again, so there are no loops.
    if (converted) for (const x of D.cv) if (x.to === k) v += (Math.max(0, stat(x.from, false)) * x.pct) / 100;
    for (const x of D.sc) if (x.stat === k) v += x.per * source(x.src);
    for (const x of D.cd) if (x.stat === k && holds(x.cond)) v += x.v;
    for (const b of hero.buffs) if (b.stat === k && b.until > t) v += b.v;
    if (k === "dmg") v += hero.fury * R.stack.fury;
    if (k === "speed") v += hero.haste * R.stack.haste;
    if (k === "crit") v += hero.focus * R.stack.focus;
    if (k === "thorns" && F.armorThorns && converted) v += (Math.max(0, stat("armor", false)) * F.armorThorns) / 100;
    return v;
  };
  /** Everything that says "more damage" multiplies together. */
  const more = () => {
    const amp = 1 + (F.amp ?? 0) / 100;
    let m = 1;
    const by = (v) => (m *= 1 + (v * amp) / 100);
    for (const v of D.more) by(v);
    for (const x of D.cd) if (x.stat === "more" && holds(x.cond)) by(x.v);
    for (const b of hero.buffs) if (b.stat === "more" && b.until > t) by(b.v);
    if (F.lessDmg) m *= 1 - F.lessDmg / 100;
    if (F.prism) by(F.prism * Object.values(hero.lastEl).filter((at) => t - at <= 5).length);
    if (F.alch) by(F.alch * ailing());
    if (F.combo) by(F.combo * Math.min(15, hero.combo));
    if (F.minimal) by(F.minimal * Math.max(0, 20 - D.size));
    if (F.heartMore) by(F.heartMore * lost);
    if (F.twistMore) by(F.twistMore * twists);
    return m;
  };
  /** What the weapon hits with. A wand can be taught another element; some keystones change everything. */
  const kindOf = () => (F.allEl ? "fire" : F.convert ? "magic" : weapon.id === "wand" && F.wandEl ? (F.wandEl === 2 ? "light" : "cold") : weapon.el);
  const EL_STAT = { fire: "fireP", cold: "coldP", light: "lightP", shadow: "shadowP", poison: "poisonP" };
  const weaponDmg = () => weapon.dmg + stat("flat") + (F.hpDmg ? (hero.max * F.hpDmg) / 100 : 0);
  /** Each kind of bonus is a multiplier of its own: damage, physical or magic, the element, and skill damage all multiply. */
  const increased = (el, skill = false) => (1 + stat("dmg") / 100) * (1 + stat(el === "phys" ? "physP" : "magicP") / 100) * (1 + (EL_STAT[el] ? stat(EL_STAT[el]) : 0) / 100) * (skill ? 1 + stat("skillP") / 100 : 1);
  const critChance = () => (F.noCrit ? 0 : weapon.crit + stat("crit"));
  const rollCrit = (chance) => !F.noCrit && (rnd() * 100 < chance || (!!F.lucky && rnd() * 100 < chance));
  /** A chilled boss is brittle: crits against it hit harder. */
  const critTimes = (extra = 0, el = "") => (R.critMult + stat("critMult") + extra + boss.chill * R.chill.brittle + (el === "phys" ? boss.sunder * R.sunder.crit : 0)) / 100;

  // ---- hurting the boss
  function hurtBoss(amount, kind, from, extra = {}) {
    if (over || amount <= 0) return 0;
    let d = amount * (1 + (boss.shock * R.shock.amp) / 100);
    // Devotions: much more of what they name (a kind of damage, where it comes from, or both), less of all else.
    for (const f of D.focus) d *= (!f.el || f.el.includes(kind)) && (!f.src || f.src === (extra.k ?? "proc")) ? 1 + f.up / 100 : 1 - f.down / 100;
    if (F.brittle) d *= 1 + (boss.chill * F.brittle) / 100;
    if (F.doom) d *= 1 + (boss.wither * F.doom) / 100;
    if (F.stunVuln && boss.stun > 0 && t < boss.stun + 2) d *= 1 + F.stunVuln / 100;
    if (F.thermal && boss.burn >= 1 && boss.chill >= 1) d *= 1 + F.thermal / 100;
    const guard = kind === "phys" ? armourNow() : Math.max(0, bossDef.resist - boss.burn * R.burn.melt); // Burn melts its guard
    d *= guard >= 0 ? 1 - guard / (guard + 100) : 1 + Math.min(100, -guard) / 100; // below zero, it hurts more
    if (F.venomHit && extra.k !== "dot") d *= 1 + (Math.min(40, boss.poison) * F.venomHit) / 100;
    if (boss.shield > 0) {
      const soaked = Math.min(boss.shield, d);
      boss.shield -= soaked;
      d -= soaked;
    }
    boss.hp -= d;
    dealt[from] = (dealt[from] ?? 0) + d;
    if (!extra.quiet) ev(extra.k ?? "proc", { v: Math.round(d), from, ...extra.ev });
    if (F.execute && boss.hp > 0 && boss.hp <= (boss.max * F.execute) / 100) {
      dealt["Executioner"] = (dealt["Executioner"] ?? 0) + boss.hp;
      boss.hp = 0;
      ev("proc", { v: 0, from: "Executioner", note: "executed" });
    }
    if (boss.hp <= 0) end(true);
    else if (!boss.halved && boss.hp <= boss.max / 2) {
      boss.halved = true;
      fire("bossHalf");
    }
    return d;
  }

  /** A hit from the weapon or a skill. Cards that wait for a kind of damage hear about it. */
  function strike(amount, el, from, extra = {}) {
    if (over) return 0;
    if (F.allEl) el = "fire";
    if (el === "cold" && F.shatter && boss.stun > t) amount *= 1 + F.shatter / 100;
    hero.lastEl[el] = t;
    const did = hurtBoss(amount, el, from, extra);
    if (!over && (el === "fire" || el === "cold" || el === "light" || el === "shadow")) fire(el);
    return did;
  }

  function addShield(v, from, quiet = false) {
    if (over || v <= 0) return;
    v *= 1 + stat("shieldP") / 100;
    hero.shield = Math.min(hero.max, hero.shield + v); // you can hold as much Shield as you have health
    if (!quiet && v >= 1) ev("shield", { v: Math.round(v), from });
  }

  function inflict(kind, n, from, chained = false) {
    if (over || n <= 0) return;
    if (!chained) {
      n += F.ailPlus ?? 0;
      // One ailment bringing another. What a chain applies never starts a chain of its own.
      for (const ch of D.chain[kind] ?? []) {
        const extra = Math.floor(ch.chance / 100) + (rnd() * 100 < ch.chance % 100 ? 1 : 0);
        if (extra) inflict(ch.to, extra, ch.name, true);
      }
    }
    const applied = !chained;
    const cap = R.cap[kind] ? R.cap[kind] + (kind === "shock" ? (F.shockCap ?? 0) : 0) : 0;
    boss[kind] = cap ? Math.min(cap, boss[kind] + n) : boss[kind] + n;
    // Some keystones go off when enough has built up.
    if (kind === "shock" && F.overload && boss.shock >= 20) {
      boss.shock = 0;
      hurtBoss(((weapon.dmg + stat("flat")) * F.overload) / 100 * increased("light") * more(), "light", "Overload");
    }
    if (kind === "burn" && F.detonate && boss.burn >= 25) {
      const stacks = boss.burn;
      boss.burn = 0;
      hurtBoss(stacks * F.detonate * (1 + stat("burnP") / 100) * more(), "fire", "Detonate");
    }
    if (kind === "chill" && F.freeze && boss.chill >= 20) {
      boss.chill = 0;
      stun(F.freeze, "Frozen Solid");
    }
    if (applied && !over) fire("ap" + kind);
  }

  function stun(secs, from) {
    if (over || secs <= 0) return;
    if (boss.stun > t || t < boss.stunFree) return;
    secs *= (1 + stat("stunP") / 100) * (bossDef.stunResist ?? 1);
    boss.stun = t + secs;
    boss.stunFree = boss.stun + R.stunRest;
    ev("stun", { from, v: secs });
    fire("stun");
    alsoCast("stun");
  }

  // ---- healing and hurting the hero
  function heal(amount, from) {
    if (over || amount <= 0 || F.shieldRegen) return;
    const v = amount * (1 + stat("healP") / 100);
    const room = hero.max - hero.hp;
    hero.hp += Math.min(room, v);
    if (v > room && F.overheal) addShield(((v - room) * F.overheal) / 100, "Overflowing", true);
    if (v >= 1) ev("heal", { v: Math.round(v), from });
    if (t - hero.healedAt >= 1) {
      hero.healedAt = t;
      fire("healed");
    }
  }

  function lose(d) {
    const before = hero.hp;
    hero.hp -= d;
    if (hero.hp <= 0 && F.cheat && !hero.cheated) {
      hero.cheated = true;
      hero.hp = (hero.max * Math.min(100, F.cheat)) / 100;
      ev("proc", { from: "Second Wind", note: "saved" });
    }
    if (F.martyr) {
      hero.lost += ((before - Math.max(0, hero.hp)) / hero.max) * 100;
      while (hero.lost >= 5) {
        hero.lost -= 5;
        gain("fury", F.martyr);
      }
    }
    if (!hero.lowFired && hero.hp > 0 && hero.hp <= hero.max * 0.5) {
      hero.lowFired = true;
      fire("low");
    }
    if (hero.hp <= 0) end(false);
  }

  /** The boss hurts the hero: Shield first, then health. */
  function hurtHero(d, k, more = {}) {
    if (over) return;
    if (F.takeMore) d *= 1 + F.takeMore / 100;
    hero.lastHurt = t;
    if (hero.shield > 0) {
      const soaked = Math.min(hero.shield, d);
      hero.shield -= soaked;
      d -= soaked;
      if (hero.shield <= 0) fire("shieldBreak");
    }
    ev(k, { v: Math.round(d), ...more });
    if (d > 0) lose(d);
  }

  /** The hero pays in blood. It never kills. */
  function selfHurt(pct, from) {
    if (over) return;
    const d = Math.min(hero.hp - 1, (hero.max * pct) / 100);
    if (d <= 0) return;
    ev("self", { v: Math.round(d), from });
    lose(d);
    fire("selfHurt");
  }

  function gain(kind, n) {
    hero[kind] = Math.min(R.cap.stack + (F.stackCap ?? 0) + (kind === "haste" ? (F.hasteCap ?? 0) : 0), hero[kind] + n);
    if (n > 0) fire("got" + kind);
  }

  // ---- cards that wait for something to happen
  function fire(on, n) {
    if (over || depth > 3) return;
    const list = D.on[on];
    if (!list) return;
    depth++;
    for (const { card, t: tr, level } of list) {
      if (over) break;
      if (n !== undefined && tr.n && n % tr.n !== 0) continue;
      const { v, chance } = amount(tr, level);
      if (chance < 100 && rnd() * 100 >= chance) continue;
      const from = card.name;
      const base = weapon.dmg + stat("flat");
      const proc = (el) => {
        let d = (base * v) / 100 * increased(el) * more();
        if (rollCrit(critChance() + (F.procCrit ?? 0))) d *= critTimes(0, el);
        return d;
      };
      const twice = rnd() * 100 < (D.echo[on] ?? 0) + stat("echoP");
      for (let go = 0; go < (twice ? 2 : 1) && !over; go++)
      switch (tr.act) {
        case "dmg": hurtBoss(proc("phys"), "phys", from); break;
        case "bolt": hurtBoss(proc("magic"), "magic", from); break;
        case "bleed": case "burn": case "poison": case "shock": case "chill": inflict(tr.act, v, from); ev("apply", { from, s: tr.act, v }); break;
        case "heal": heal(v, from); break;
        case "shield": addShield(v, from); break;
        case "fireHit": hurtBoss(proc("fire"), "fire", from); break;
        case "coldHit": hurtBoss(proc("cold"), "cold", from); break;
        case "lightHit": hurtBoss(proc("light"), "light", from); break;
        case "shadowHit": hurtBoss(proc("shadow"), "shadow", from); break;
        case "wither": case "sunder": inflict(tr.act, v, from); ev("apply", { from, s: tr.act, v }); break;
        case "crush": hurtBoss(proc("phys") * (boss.sunder >= 5 ? 2 : 1), "phys", from); break;
        case "fang": hurtBoss(proc("poison") * (boss.poison >= 5 ? 2 : 1), "poison", from); break;
        case "wild": { const kind = AILMENTS[Math.floor(rnd() * AILMENTS.length)]; inflict(kind, v, from); ev("apply", { from, s: kind, v }); break; }
        case "cool": cool(v); break;
        case "wind": hero.clock += v; break;
        case "fury": case "haste": case "focus": gain(tr.act, v); ev("gain", { from, s: tr.act, v }); break;
        case "stun": stun(v, from); break;
        case "extra": extras++; break;
        case "gold": found += v; ev("gold", { from, v }); break;
        case "blood": selfHurt(2, from); hurtBoss(proc("phys"), "phys", from); break;
        case "self": selfHurt(v, from); break;
        case "buff": hero.buffs.push({ stat: tr.stat, v: scale(tr.v, level), until: t + tr.dur * lasting() }); ev("gain", { from, s: "buff", v: Math.round(scale(tr.v, level)) }); break;
      }
    }
    depth--;
  }

  const TIMED = ["sec3", "sec5", "sec7", "sec12"];
  function timedTick() {
    hero.ticks++;
    for (const on of TIMED) {
      if (!D.on[on] || over) continue;
      fire(on, hero.ticks);
      if (D.on[on].some((x) => !x.t.n || hero.ticks % x.t.n === 0)) fire("tick");
    }
    if (hero.ticks === 10) fire("at10");
    if (hero.ticks === 25) fire("at25");
  }

  // ---- skills: they cast themselves
  const cooldown = (sk) => {
    const fire = (sk.m.el ?? sk.def.el) === "fire";
    const faster = (1 - Math.min(60, sk.m.cd) / 100) / (1 + (stat("cdr") + (fire ? (F.pyro ?? 0) : 0)) / 100);
    return sk.def.cd * Math.max(R.cdFloor, faster * (F.oneTrick && skills.length === 1 ? 0.7 : 1)) * (1 + sk.m.slow / 100) * (1 + (F.cdSlow ?? 0) / 100) / (1 - (F.timeSlow ?? 0) / 100);
  };
  /** Bring every skill closer to ready. None can be cast faster than a third of its cooldown. */
  function cool(secs) {
    for (const sk of skills) sk.next = Math.max(sk.next - secs, sk.last + Math.max(1, sk.def.cd * 0.3));
  }
  function alsoCast(when) {
    for (const sk of skills) {
      if (over) return;
      if (!sk.m.trig.includes(when) || t - sk.trigAt < R.skillWait[when] / (1 + Math.max(0, stat("cdr")) / 100)) continue;
      sk.trigAt = t;
      castSkill(sk);
    }
  }
  function castSkill(sk, again = false) {
    if (over) return;
    const { def, m, level } = sk;
    const el = m.el ?? def.el;
    const eff = 1 + m.dmg / 100;
    hero.casts++;
    hero.lastCast = t;
    ev("skill", { from: def.name, id: sk.card.id });
    if (def.self) selfHurt(def.self, def.name);
    if (F.skillCost) selfHurt(F.skillCost, "Overcharge");
    let mult = eff * (1 + (F.skillMore ?? 0) / 100) * (1 - (F.skillLess ?? 0) / 100);
    if (F.oneTrick && skills.length === 1) mult *= 1 + F.oneTrick / 100;
    if (F.third && hero.casts % 3 === 0) mult *= 1 + F.third / 100;
    let anyCrit = false;
    for (let i = 0; i < (def.hits ?? 1) && !over; i++) {
      if (def.dmg || def.per) {
        let d = (def.dmg ? scale(def.dmg, level) : 0) + (def.per ? scale(def.per.dmg, level) * Math.floor(boss[def.per.src]) : 0);
        d *= mult * increased(F.allEl ? "fire" : el, true) * more();
        if (def.bonus && holds(def.bonus)) d *= 2;
        const crit = rollCrit(critChance() + stat("critSkill") + m.crit);
        if (crit) {
          d *= critTimes(m.critMult, F.allEl ? "fire" : el);
          anyCrit = true;
        }
        const did = strike(d, el, def.name, { k: "skillhit", ev: { crit, el: F.allEl ? "fire" : el } });
        if (def.leech) heal((did * def.leech) / 100, def.name);
        if (F.skillLeech) heal((did * F.skillLeech) / 100, "Soul Siphon");
        if (F.skillShield) addShield((did * F.skillShield) / 100, "Spellshield", true);
        if ((def.asHit || F.spellstrike) && !over) fire("hit");
      }
      for (const [k, n] of Object.entries(def.ail ?? {})) {
        // A skill taught another element leaves that element's mark instead of its own.
        const kind = m.el && k === AIL_OF[def.el] ? AIL_OF[m.el] : k;
        inflict(kind, Math.max(1, Math.round(scale(n, level) * eff)) + m.ail, def.name);
      }
    }
    if (over) return;
    if (def.stun) stun(scale(def.stun, level) * eff, def.name);
    if (def.heal) heal(scale(def.heal, level) * eff, def.name);
    if (def.shield) addShield(scale(def.shield, level) * eff, def.name);
    for (const [k, n] of Object.entries(def.gain ?? {})) gain(k, Math.max(1, Math.round(scale(n, level) * eff)));
    if (def.evade) hero.evade = 1;
    for (const [k, n] of Object.entries(m.gain)) gain(k, n);
    if (m.shield) addShield(m.shield, def.name);
    if (m.heal) heal(m.heal, def.name);
    if (m.empower) hero.empower = Math.max(hero.empower, m.empower);
    if (anyCrit) {
      fire("skillCrit");
      if (F.resetCrit && rnd() * 100 < F.resetCrit) sk.reset = true;
    }
    fire("cast");
    if (!again && (F.echoAll || rnd() * 100 < m.twice + stat("multicast"))) castSkill(sk, true);
  }

  // ---- the hero's attack
  let extras = 0;
  function swing(isExtra = false) {
    if (over) return;
    hero.swings++;
    const kind = kindOf();
    let d = weaponDmg() * increased(kind) * more() * (1 + (F.weaponMore ?? 0) / 100) * (1 - (F.weaponLess ?? 0) / 100);
    if (hero.empower) {
      d *= 1 + hero.empower / 100;
      hero.empower = 0;
    }
    let crit = rollCrit(critChance());
    if (hero.nextCrit) {
      hero.nextCrit = false;
      crit = !F.noCrit;
    }
    hero.combo++;
    if (hero.first && F.firstHit) {
      d *= 1 + F.firstHit / 100;
      crit = !F.noCrit;
    }
    hero.first = false;
    if (crit) d *= critTimes(0, kind);
    if (F.gamble) d *= 0.5 + rnd() * 1.5;
    const did = strike(d, kind, weapon.name, { k: "atk", ev: { crit } });
    const steal = stat("steal");
    if (steal > 0) heal((did * steal) / 100, "life steal");
    if (F.twin && !over) {
      const second = hurtBoss((d * F.twin) / 100, kind, "Twin Strike", { k: "atk", ev: { crit: false, twin: true } });
      if (steal > 0) heal((second * steal) / 100, "life steal");
    }
    hero.hits++;
    // What the weapon itself does.
    if (weapon.id === "sword") inflict("bleed", 1 + (F.swordBleed ?? 0), weapon.name);
    if (weapon.id === "wand") inflict(F.wandEl === 2 ? "shock" : F.wandEl === 3 ? "chill" : "burn", 1 + (F.wandBurn ?? 0), weapon.name);
    if (weapon.id === "hammer" && hero.hits % 3 === 0) stun(R.hammerStun + (F.hammerStun ?? 0), weapon.name);
    if (crit && F.rupture && boss.bleed >= 2 && !over) {
      const torn = boss.bleed / 2;
      boss.bleed -= torn;
      hurtBoss(torn * F.rupture * (1 + stat("bleedP") / 100) * more(), "phys", "Rupture");
    }
    const before = extras;
    fire("hit");
    if (crit) {
      fire("crit");
      alsoCast("crit");
    }
    // Striking more than once: by chance, or every 4th attack for those who hold Barrage.
    if (!isExtra && rnd() * 100 < stat("double")) extras++;
    if (!isExtra && F.barrage && ++hero.mains % 4 === 0) extras += 2;
    if (!isExtra && F.bladeCast && skills.length && ++hero.blade % 5 === 0) castSkill(skills[Math.floor(rnd() * skills.length)]);
    fire("nth3", hero.swings);
    fire("nth5", hero.swings);
    if (isExtra) extras = before; // an extra attack never earns another
  }

  // ---- the boss's turn
  const bossPace = () => (1 + (Math.min(R.cap.chill, boss.chill) * R.chill.slow) / 100) * (1 + (F.bossSlow ?? 0) / 100) * (1 + (Math.min(30, boss.poison) * (F.poisonSlow ?? 0)) / 100);
  const bossPower = () => (1 + boss.rage / 100) * (t > enrageAt() ? 1 + ((t - enrageAt()) * R.enrage) / 100 : 1) * (1 - (boss.wither * R.wither.less) / 100) * (1 - Math.min(R.poison.weakCap, boss.poison * R.poison.weak) / 100);

  function bossHit() {
    if (hero.evade > 0 || rnd() * 100 < Math.min(R.cap.dodge, R.dodge + stat("dodge"))) {
      hero.evade = 0;
      ev("boss", { v: 0, dodge: true });
      if (F.dodgeCrit) hero.nextCrit = true;
      fire("dodge");
      alsoCast("guard");
      return;
    }
    hero.combo = Math.floor(Math.min(15, hero.combo) / 2);
    let d = bossDef.dmg * bossPower();
    const armor = Math.max(0, stat("armor"));
    d *= (1 - armor / (armor + 100)) * (1 - Math.min(80, stat("physRes")) / 100);
    const blocked = rnd() * 100 < Math.min(R.cap.block, R.block + stat("block"));
    if (blocked) d *= 0.5;
    hurtHero(d, "boss", { block: blocked });
    if (blocked) {
      fire("block");
      alsoCast("guard");
    }
    const thorns = stat("thorns");
    if (thorns > 0) hurtBoss(thorns * more(), "phys", "Thorns", { quiet: true });
    if (F.thornsBleed) inflict("bleed", F.thornsBleed, "Iron Maiden");
    fire("hurt");
    alsoCast("hurt");
  }

  function bossCast(sp) {
    ev("cast", { name: sp.name });
    fire("bossCast");
    if (over) return;
    if (sp.dmg) {
      const raw = sp.dmg * bossDef.scale * bossPower();
      const resist = Math.max(0, stat("resist"));
      const d = raw * (1 - resist / (resist + 100)) * (1 - Math.min(80, stat("spellRes")) / 100);
      const hpBefore = hero.hp + hero.shield;
      hurtHero(d, "spell", { name: sp.name });
      if (F.reflect) hurtBoss((raw * F.reflect) / 100, "magic", "Mirror Skin");
      if (sp.drain && !over) boss.hp = Math.min(boss.max, boss.hp + d);
      if (hpBefore > hero.hp + hero.shield) {
        fire("hurt");
        fire("hurtSpell");
      }
    }
    if (over) return;
    if (sp.dot) hero.dots.push({ dps: sp.dot.dps * bossDef.scale, until: t + sp.dot.dur, name: sp.name });
    if (sp.heal) boss.hp = Math.min(boss.max, boss.hp + (boss.max * sp.heal) / 100);
    if (sp.shield) boss.shield += (boss.max * sp.shield) / 100;
    if (sp.rage) boss.rage += sp.rage;
    if (sp.purge) for (const k of AILMENTS) boss[k] *= 1 - sp.purge;
    if (sp.slow) hero.buffs.push({ stat: "speed", v: -sp.slow.pct, until: t + sp.slow.dur });
  }

  // ---- once a second
  function second(whole) {
    const dot = (kind, pstat, label) => {
      if (boss[kind] < 0.5) return void (boss[kind] = 0);
      // Its own bonus, the bonus to all three, and the element behind it each multiply. Wither rots the boss.
      let d = boss[kind] * R[kind].dmg * (1 + stat(pstat) / 100) * (1 + stat("ailP") / 100) * (1 + (kind === "bleed" ? stat("physP") : kind === "burn" ? stat("fireP") : 0) / 100) * (1 + (boss.wither * R.wither.rot) / 100) * more();
      if (kind === "bleed" && boss.stun > t) d *= R.bleed.stunned;
      if (F.dotCrit && rnd() * 100 < critChance()) d *= critTimes();
      const did = hurtBoss(d, kind === "bleed" ? "phys" : kind === "burn" ? "fire" : "poison", label, { k: "dot", ev: { s: kind } });
      if (F.dotSteal) heal((did * F.dotSteal) / 100, "Blood Drinker");
      if (kind === "bleed" && F.bleedSteal) heal((did * F.bleedSteal) / 100, "Bloodletter");
      if (kind === "poison" && F.septic && rnd() * 100 < F.septic) inflict("shock", 1, "Septic");
    };
    const fade = (kind) => (boss[kind] *= 1 - R[kind].fade * (kind === "bleed" && F.bleedHold ? 0.5 : 1) * (1 - Math.min(90, stat("linger")) / 100));
    dot("bleed", "bleedP", "Bleed");
    if (F.bleedFast && !over) dot("bleed", "bleedP", "Bleed");
    if (!over) dot("burn", "burnP", "Burn");
    if (!over) dot("poison", "poisonP", "Poison");
    if (F.poisonFast && !over) dot("poison", "poisonP", "Poison");
    if (over) return;
    fade("bleed");
    if (!F.burnStays) fade("burn");
    fade("shock");
    fade("chill");
    fade("wither");
    fade("sunder");
    for (const k of ["shock", "chill", "wither", "sunder"]) if (boss[k] < 0.5) boss[k] = 0;
    const regen = stat("regen");
    if (regen > 0) heal(regen, "regeneration");
    if (F.shieldRegen) addShield(F.shieldRegen, "Living Fortress", true);
    if (F.selfBurn) selfHurt(1, "Everburning");
    for (const d of hero.dots) if (d.until >= t && !over) hurtHero(d.dps, "burned", { name: d.name });
    hero.dots = hero.dots.filter((d) => d.until > t);
    hero.buffs = hero.buffs.filter((b) => b.until > t);
    if (over) return;

    snap();
  }

  function end(win) {
    if (over) return;
    over = { win };
  }

  // ---- go
  gain("fury", Math.round(D.s.fury0 ?? 0));
  gain("haste", Math.round(D.s.haste0 ?? 0));
  gain("focus", Math.round(D.s.focus0 ?? 0));
  snap();
  for (const sk of skills) sk.next = sk.m.ready ? 0.2 : cooldown(sk) * 0.5;
  fire("start");
  if (F.headStart) for (const on of TIMED) fire(on);
  hero.next = 0.4;
  let nextSecond = 1;
  while (!over) {
    t += R.step;
    if (t >= R.limit) {
      end(false);
      break;
    }
    if (t >= hero.next) {
      extras = 0;
      swing();
      for (let i = 0; i < 3 && extras > 0 && !over; i++) {
        extras--;
        swing(true);
      }
      const pace = (1 + (F.slow ?? 0) / 100) / Math.max(0.3, 1 + stat("speed") / 100);
      hero.next = t + weapon.interval * pace;
    }
    // The timed cards' clock. Winding it forward can make several seconds pass at once.
    hero.clock += R.step * timerRate();
    for (let guard = 0; guard < 6 && hero.ticks < Math.floor(hero.clock + 1e-9) && !over; guard++) timedTick();
    for (const sk of skills) {
      if (over || t < sk.next) continue;
      sk.last = t;
      castSkill(sk);
      sk.next = sk.reset ? t + 0.5 : t + cooldown(sk);
      sk.reset = false;
    }
    if (over) break;
    // A stunned boss does nothing, and its clocks stand still.
    if (boss.stun > t) {
      boss.next += R.step;
      for (const sp of boss.spells) sp.next += R.step;
    } else {
      if (t >= boss.next) {
        bossHit();
        boss.next = t + bossDef.interval * bossPace();
      }
      for (const sp of boss.spells) {
        if (over || t < sp.next) continue;
        bossCast(sp);
        sp.next = t + sp.every * bossPace();
      }
    }
    if (over) break;
    if (t >= nextSecond) {
      second(nextSecond);
      nextSecond++;
    }
  }
  t = Math.min(t, R.limit);
  ev("end", { win: over.win, timeout: t >= R.limit });
  return { win: over.win, time: Math.round(t * 10) / 10, log, dealt, found, heroMax: hero.max, heroHp: Math.max(0, Math.round(hero.hp)), bossMax: boss.max };
}
