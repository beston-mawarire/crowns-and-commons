// Do the cards lean on each other? Pairs every card with a set of "probe" cards (one for each
// thing a deck can be built around) and measures whether the two together add more damage
// than the two added one at a time: 1.00 is the sum of the parts, 1.50 is half as much again.
//   node scripts/combo-audit.mjs            every card
//   node scripts/combo-audit.mjs 300        a sample of 300
import { simulate } from "../public/play/sim.js";
import { bossFor } from "../public/play/run.js";
import { CARDS, cardById } from "../public/play/cards.js";

const dummy = { ...bossFor({ bosses: ["mordrake"] }, 1), hp: 1e12, dmg: 1.5, interval: 1.5, spells: [{ name: "Zap", every: 6, dmg: 1 }], armor: 0, resist: 0 };
const cache = new Map();
function dps(weapon, deck) {
  const key = weapon + "|" + deck.map((c) => c.id + c.level).join(",");
  if (!cache.has(key)) {
    // Two fights with different dice, so one lucky crit does not look like a combo.
    let total = 0;
    for (const seed of [11, 12]) {
      const r = simulate({ weapon, deck, boss: dummy, seed, gold: 10, stage: 3 });
      total += Object.values(r.dealt).reduce((a, x) => a + x, 0) / r.time;
    }
    cache.set(key, total / 2);
  }
  return cache.get(key);
}
const PROBES = ["sk-fireball", "sk-jolt", "sk-iceshard", "sk-shadowbolt", "sk-dart", "sk-cleave", "sk-warcry", "sk-slam", "sk-ironskin", "sk-breath",
  "t-hit-bleed", "t-hit-burn", "t-hit-poison", "t-hit-shock", "t-hit-chill", "t-hit-wither", "t-hit-fury", "t-hit-haste", "t-hit-focus", "t-hit-shield", "t-hit-heal", "t-hit-blood",
  "t-crit-dmg", "t-hurt-dmg", "t-sec3-bolt", "t-nth3-fireHit", "t-dodge-dmg", "t-block-dmg", "t-hurtSpell-dmg", "t-nth5-stun",
  "s-crit", "s-speed", "s-armor", "s-dodge", "s-block", "s-hp", "s-regen", "s-thorns", "s-steal", "s-skillP", "s-resist", "s-shield0",
  "k-bloodprice", "k-twin", "w-fresh-more", "x-bleed-dmg"].map((id) => ({ id, level: 3 }));
for (const p of PROBES) if (!cardById(p.id)) throw new Error("no such probe: " + p.id);

const sample = Number(process.argv[2]) || CARDS.length;
const step = CARDS.length / sample;
const picked = Array.from({ length: sample }, (_, i) => CARDS[Math.floor(i * step)]);
const rows = [];
for (const c of picked) {
  const weapons = c.weapon ? [c.weapon] : ["sword", "wand"];
  let best = { s: 0 };
  let partners = 0;
  for (const weapon of weapons) {
    const need = c.needs ? [{ id: c.needs, level: 1 }] : [];
    const base = dps(weapon, need);
    const a = dps(weapon, [...need, { id: c.id, level: 1 }]) - base;
    for (const p of PROBES) {
      if (p.id === c.id || p.id === c.needs) continue;
      const b = dps(weapon, [...need, p]) - base;
      const both = dps(weapon, [...need, { id: c.id, level: 1 }, p]) - base;
      const parts = Math.max(0, a) + Math.max(0, b);
      if (both < base * 0.08) continue; // too small to tell from the luck of the dice
      const s = Math.min(9.99, both / Math.max(parts, base * 0.04));
      if (s > 1.15) partners++;
      if (s > best.s) best = { s, with: cardById(p.id).name, weapon, alone: a };
    }
  }
  rows.push({ c, ...best, partners });
}
const share = (test) => Math.round((rows.filter(test).length / rows.length) * 100);
console.log(`${rows.length} cards against ${PROBES.length} probes`);
console.log(`more than the sum of the parts with some probe (x1.15 or better): ${share((r) => r.s >= 1.15)}%   much more (x1.5): ${share((r) => r.s >= 1.5)}%   double or more: ${share((r) => r.s >= 2)}%`);
console.log(`combo with 3 or more different probes: ${share((r) => r.partners >= 3)}%`);
const byFamily = {};
for (const r of rows) ((byFamily[r.c.family] ??= { n: 0, combo: 0 }).n++, r.s >= 1.15 && byFamily[r.c.family].combo++);
console.log("by family:", Object.entries(byFamily).map(([k, v]) => `${k} ${v.combo}/${v.n}`).join("  "));
console.log("strongest pairs:");
for (const r of [...rows].sort((a, b) => b.s - a.s).slice(0, 25)) console.log(`  x${r.s.toFixed(2)}  ${r.c.name} + ${r.with} (${r.weapon})`);
const none = rows.filter((r) => r.s < 1.15);
console.log(`no damage combo found (${none.length}), for example: ${none.slice(0, 30).map((r) => r.c.name).join(", ")}`);
