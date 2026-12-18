// The fight. Nobody plays it: the deck does. Given a weapon, a deck and a boss, this works
// out everything that happens, twenty times a second, and writes it down as a list of events
// for the screen to play back. The same seed always gives the same fight.

import { WEAPONS, cardById, scale, amount } from "./cards.js";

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
  cap: { dodge: 60, block: 60, shock: 30, chill: 20, stack: 25 },
  /** Damage a second for each stack, and how much of the stack fades each second. */
  bleed: { dmg: 0.5, fade: 0.15 },
  burn: { dmg: 0.9, fade: 0.3 },
  poison: { dmg: 0.18, fade: 0 },
  shock: { amp: 2, fade: 0.08 },
  chill: { slow: 2.5, fade: 0.08 },
  stack: { fury: 2, haste: 2, focus: 1.5 },
  hammerStun: 0.7,
};

/** These flags are a fact about the card, not a number that grows with its level. */
const FIXED = new Set(["hpMul", "noCrit", "slow", "hasteCap", "lessDmg", "bleedFast", "burnStays", "selfBurn", "gamble", "dotCrit", "convert"]);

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
  const out = { s: {}, more: [], sc: [], cd: [], on: {}, fl: {}, levels: 0, size: deck.length };
  for (const { id, level } of deck) {
    const c = cardById(id);
    if (!c) continue;
    out.levels += level - 1;
    for (const [k, v] of Object.entries(c.s ?? {})) out.s[k] = (out.s[k] ?? 0) + scale(v, level);
    if (c.more) out.more.push(scale(c.more, level));
    for (const x of c.sc ?? []) out.sc.push({ stat: x.stat, per: scale(x.per, level), src: x.src });
    for (const x of c.cd ?? []) out.cd.push({ cond: x.cond, stat: x.stat, v: scale(x.v, level) });
    for (const t of c.tr ?? []) (out.on[t.on] ??= []).push({ card: c, t, level });
    for (const [k, v] of Object.entries(c.fl ?? {})) out.fl[k] = FIXED.has(k) ? (k === "hpMul" ? (out.fl[k] ?? 1) * v : Math.max(out.fl[k] ?? 0, v)) : (out.fl[k] ?? 0) + (k === "swordBleed" || k === "wandBurn" ? level : scale(v, level));
  }
  return out;
}

export function simulate({ weapon: weaponId, deck, boss: bossDef, seed = 1, gold = 0, stage = 1 }) {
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
  const hero = { hp: maxHp, max: maxHp, shield: D.s.shield0 ?? 0, fury: 0, haste: 0, focus: 0, buffs: [], next: 0, swings: 0, hits: 0, first: true, cheated: false, lowFired: false, healedAt: -9, lost: 0, dots: [] };
  const boss = { hp: bossDef.hp, max: bossDef.hp, shield: 0, next: bossDef.interval, spells: bossDef.spells.map((s) => ({ ...s, next: s.every * 0.6 })), stun: 0, bleed: 0, burn: 0, poison: 0, shock: 0, chill: 0, rage: 0 };

  const ev = (k, more = {}) => log.push({ t: Math.round(t * 100) / 100, k, h: Math.max(0, Math.round(hero.hp)), sh: Math.round(hero.shield), b: Math.max(0, Math.round(boss.hp)), bs: Math.round(boss.shield), ...more });
  const snap = () => ev("snap", { st: { bleed: Math.floor(boss.bleed), burn: Math.floor(boss.burn), poison: Math.floor(boss.poison), shock: Math.floor(boss.shock), chill: Math.floor(boss.chill), stun: boss.stun > t, fury: hero.fury, haste: hero.haste, focus: hero.focus, rage: boss.rage } });

  // ---- what is true right now
  const source = (id) => {
    switch (id) {
      case "missing": return (1 - hero.hp / hero.max) * 100;
      case "bleed": case "burn": case "poison": case "shock": case "chill": return Math.floor(boss[id]);
      case "shield": return hero.shield;
      case "fury": case "haste": case "focus": return hero[id];
      case "cards": return D.size;
      case "gold": return gold;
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
      case "late": return t > 15;
      case "bleeding": return boss.bleed >= 10;
      case "burning": return boss.burn >= 8;
      case "poisoned": return boss.poison >= 12;
      case "shocked": return boss.shock >= 8;
      case "chilled": return boss.chill >= 6;
      default: return false;
    }
  };
  const stat = (k) => {
    let v = D.s[k] ?? 0;
    for (const x of D.sc) if (x.stat === k) v += x.per * source(x.src);
    for (const x of D.cd) if (x.stat === k && holds(x.cond)) v += x.v;
    for (const b of hero.buffs) if (b.stat === k && b.until > t) v += b.v;
    if (k === "dmg") v += hero.fury * R.stack.fury;
    if (k === "speed") v += hero.haste * R.stack.haste;
    if (k === "crit") v += hero.focus * R.stack.focus;
    return v;
  };
  /** Everything that says "more damage" multiplies together. */
  const more = () => {
    let m = 1;
    for (const v of D.more) m *= 1 + v / 100;
    for (const x of D.cd) if (x.stat === "more" && holds(x.cond)) m *= 1 + x.v / 100;
    for (const b of hero.buffs) if (b.stat === "more" && b.until > t) m *= 1 + b.v / 100;
    if (F.lessDmg) m *= 1 - F.lessDmg / 100;
    return m;
  };
  const kindOf = () => (F.convert ? "magic" : weapon.kind);
  const weaponDmg = () => weapon.dmg + stat("flat") + (F.hpDmg ? (hero.max * F.hpDmg) / 100 : 0);
  const increased = (kind) => 1 + (stat("dmg") + stat(kind === "magic" ? "magicP" : "physP")) / 100;
  const critChance = () => (F.noCrit ? 0 : weapon.crit + stat("crit"));
  const critTimes = () => (R.critMult + stat("critMult")) / 100;

  // ---- hurting the boss
  function hurtBoss(amount, kind, from, extra = {}) {
    if (over || amount <= 0) return 0;
    let d = amount * (1 + (Math.min(R.cap.shock, boss.shock) * R.shock.amp) / 100);
    const guard = kind === "magic" ? bossDef.resist : kind === "phys" ? bossDef.armor : 0;
    d *= 1 - guard / (guard + 100);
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
    return d;
  }

  function inflict(kind, n, from) {
    if (over || n <= 0) return;
    const cap = R.cap[kind];
    boss[kind] = cap ? Math.min(cap, boss[kind] + n) : boss[kind] + n;
    // Some keystones go off when enough has built up.
    if (kind === "shock" && F.overload && boss.shock >= 20) {
      boss.shock = 0;
      hurtBoss(((weapon.dmg + stat("flat")) * F.overload) / 100 * increased("magic") * more(), "magic", "Overload");
    }
    if (kind === "burn" && F.detonate && boss.burn >= 25) {
      const stacks = boss.burn;
      boss.burn = 0;
      hurtBoss(stacks * F.detonate * (1 + stat("burnP") / 100) * more(), "magic", "Detonate");
    }
    if (kind === "chill" && F.freeze && boss.chill >= 20) {
      boss.chill = 0;
      stun(F.freeze, "Frozen Solid");
    }
  }

  function stun(secs, from) {
    if (over || secs <= 0) return;
    const was = boss.stun > t;
    boss.stun = Math.max(boss.stun, t + secs);
    ev("stun", { from, v: secs });
    if (!was) fire("stun");
  }

  // ---- healing and hurting the hero
  function heal(amount, from) {
    if (over || amount <= 0 || F.shieldRegen) return;
    const v = amount * (1 + stat("healP") / 100);
    const room = hero.max - hero.hp;
    hero.hp += Math.min(room, v);
    if (v > room && F.overheal) hero.shield += ((v - room) * F.overheal) / 100;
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
    hero[kind] = Math.min(R.cap.stack + (kind === "haste" ? (F.hasteCap ?? 0) : 0), hero[kind] + n);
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
      switch (tr.act) {
        case "dmg": hurtBoss((base * v) / 100 * increased("phys") * more(), "phys", from); break;
        case "bolt": hurtBoss((base * v) / 100 * increased("magic") * more(), "magic", from); break;
        case "bleed": case "burn": case "poison": case "shock": case "chill": inflict(tr.act, v, from); ev("apply", { from, s: tr.act, v }); break;
        case "heal": heal(v, from); break;
        case "shield": hero.shield += v; ev("shield", { v: Math.round(v), from }); break;
        case "fury": case "haste": case "focus": gain(tr.act, v); ev("gain", { from, s: tr.act, v }); break;
        case "stun": stun(v, from); break;
        case "extra": extras++; break;
        case "gold": found += v; ev("gold", { from, v }); break;
        case "blood": selfHurt(2, from); hurtBoss((base * v) / 100 * increased("phys") * more(), "phys", from); break;
        case "self": selfHurt(v, from); break;
        case "buff": hero.buffs.push({ stat: tr.stat, v: scale(tr.v, level), until: t + tr.dur }); ev("gain", { from, s: "buff", v: Math.round(scale(tr.v, level)) }); break;
      }
    }
    depth--;
  }

  // ---- the hero's attack
  let extras = 0;
  function swing(isExtra = false) {
    if (over) return;
    hero.swings++;
    const kind = kindOf();
    let d = weaponDmg() * increased(kind) * more();
    let crit = rnd() * 100 < critChance();
    if (hero.first && F.firstHit) {
      d *= 1 + F.firstHit / 100;
      crit = !F.noCrit;
    }
    hero.first = false;
    if (crit) d *= critTimes();
    if (F.gamble) d *= 0.5 + rnd() * 1.5;
    const did = hurtBoss(d, kind, weapon.name, { k: "atk", ev: { crit } });
    const steal = stat("steal");
    if (steal > 0) heal((did * steal) / 100, "life steal");
    if (F.twin && !over) {
      const second = hurtBoss((d * F.twin) / 100, kind, "Twin Strike", { k: "atk", ev: { crit: false, twin: true } });
      if (steal > 0) heal((second * steal) / 100, "life steal");
    }
    hero.hits++;
    // What the weapon itself does.
    if (weapon.id === "sword") inflict("bleed", 1 + (F.swordBleed ?? 0), weapon.name);
    if (weapon.id === "wand") inflict("burn", 1 + (F.wandBurn ?? 0), weapon.name);
    if (weapon.id === "hammer" && hero.hits % 3 === 0) stun(R.hammerStun + (F.hammerStun ?? 0), weapon.name);
    if (crit && F.rupture && boss.bleed >= 2 && !over) {
      const torn = boss.bleed / 2;
      boss.bleed -= torn;
      hurtBoss(torn * F.rupture * (1 + stat("bleedP") / 100) * more(), "phys", "Rupture");
    }
    const before = extras;
    fire("hit");
    if (crit) fire("crit");
    fire("nth3", hero.swings);
    fire("nth5", hero.swings);
    if (isExtra) extras = before; // an extra attack never earns another
  }

  // ---- the boss's turn
  const bossPace = () => (1 + (Math.min(R.cap.chill, boss.chill) * R.chill.slow) / 100) * (1 + (F.bossSlow ?? 0) / 100);
  const bossPower = () => (1 + boss.rage / 100) * (t > R.enrageAt ? 1 + ((t - R.enrageAt) * R.enrage) / 100 : 1);

  function bossHit() {
    if (rnd() * 100 < Math.min(R.cap.dodge, R.dodge + stat("dodge"))) {
      ev("boss", { v: 0, dodge: true });
      fire("dodge");
      return;
    }
    let d = bossDef.dmg * bossPower();
    const armor = Math.max(0, stat("armor"));
    d *= (1 - armor / (armor + 100)) * (1 - Math.min(80, stat("physRes")) / 100);
    const blocked = rnd() * 100 < Math.min(R.cap.block, R.block + stat("block"));
    if (blocked) d *= 0.5;
    hurtHero(d, "boss", { block: blocked });
    if (blocked) fire("block");
    const thorns = stat("thorns");
    if (thorns > 0) hurtBoss(thorns * more(), "phys", "Thorns", { quiet: true });
    if (F.thornsBleed) inflict("bleed", F.thornsBleed, "Iron Maiden");
    fire("hurt");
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
    if (sp.slow) hero.buffs.push({ stat: "speed", v: -sp.slow.pct, until: t + sp.slow.dur });
  }

  // ---- once a second
  function second(whole) {
    const dot = (kind, pstat, label) => {
      if (boss[kind] < 0.5) return void (boss[kind] = 0);
      let d = boss[kind] * R[kind].dmg * (1 + stat(pstat) / 100) * more();
      if (F.dotCrit && rnd() * 100 < critChance()) d *= critTimes();
      const did = hurtBoss(d, kind === "bleed" ? "phys" : "magic", label, { k: "dot", ev: { s: kind } });
      if (F.dotSteal) heal((did * F.dotSteal) / 100, "Blood Drinker");
      if (kind === "poison" && F.septic && rnd() * 100 < F.septic) inflict("shock", 1, "Septic");
    };
    const fade = (kind) => (boss[kind] *= 1 - R[kind].fade * (1 - Math.min(90, stat("linger")) / 100));
    dot("bleed", "bleedP", "Bleed");
    if (F.bleedFast && !over) dot("bleed", "bleedP", "Bleed");
    if (!over) dot("burn", "burnP", "Burn");
    if (!over) dot("poison", "poisonP", "Poison");
    if (over) return;
    fade("bleed");
    if (!F.burnStays) fade("burn");
    fade("shock");
    fade("chill");
    for (const k of ["shock", "chill"]) if (boss[k] < 0.5) boss[k] = 0;
    const regen = stat("regen");
    if (regen > 0) heal(regen, "regeneration");
    if (F.shieldRegen) hero.shield += F.shieldRegen;
    if (F.selfBurn) selfHurt(1, "Everburning");
    for (const d of hero.dots) if (d.until >= t && !over) hurtHero(d.dps, "burned", { name: d.name });
    hero.dots = hero.dots.filter((d) => d.until > t);
    hero.buffs = hero.buffs.filter((b) => b.until > t);
    if (over) return;
    fire("sec3", whole);
    fire("sec7", whole);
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
  fire("start");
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
