// What outlasts a run: feats, records, the crowns of difficulty you have opened, and a short
// chronicle of past runs. Plain functions over a plain object kept in the browser.

import { cardById } from "./cards.js";
import { RUN } from "./run.js";

export const newMeta = () => ({ v: 1, tier: 0, runs: 0, kills: 0, feats: {}, wins: {}, paths: [], best: { stage: 0, hit: 0, by: "", fast: 0 }, daily: {}, chronicle: [] });

const pathOf = (run) => run.deck.map((c) => cardById(c.id)).find((c) => c?.family === "path");
const keystones = (run) => run.deck.filter((c) => cardById(c.id)?.rarity === 3).length;

/** Things to have done. `when` says at which moments a feat can be earned: after a fight, or when a run ends. */
export const FEATS = [
  { id: "first", name: "First Blood", text: "Beat a boss.", fight: (x) => x.win },
  { id: "crown", name: "Crowned", text: `Beat all ${RUN.crown} bosses in one run.`, fight: (x) => x.win && x.stage === RUN.crown },
  { id: "sword", name: "By the Sword", text: "Win a run with the sword.", fight: (x) => x.win && x.stage === RUN.crown && x.run.weapon === "sword" },
  { id: "wand", name: "By the Wand", text: "Win a run with the wand.", fight: (x) => x.win && x.stage === RUN.crown && x.run.weapon === "wand" },
  { id: "hammer", name: "By the Hammer", text: "Win a run with the hammer.", fight: (x) => x.win && x.stage === RUN.crown && x.run.weapon === "hammer" },
  { id: "hearts", name: "Whole-Hearted", text: "Win a run without losing a heart.", fight: (x) => x.win && x.stage === RUN.crown && x.run.losses === 0 },
  { id: "paths", name: "Every Road", text: "Walk all nine paths, over as many runs as it takes.", fight: (x) => x.meta.paths.length >= 9 },
  { id: "untouched", name: "Untouched", text: "Win a fight at full health.", fight: (x) => x.win && x.result.heroHp >= x.result.heroMax },
  { id: "blink", name: "In a Blink", text: "Win a fight in under 4 seconds.", fight: (x) => x.win && x.result.time < 4 },
  { id: "siege", name: "Siege", text: "Win a fight that lasts over a minute.", fight: (x) => x.win && x.result.time > 60 },
  { id: "heavy", name: "Heavy Hitter", text: "Deal 1,000 damage in one blow.", fight: (x) => x.run.best.hit >= 1000 },
  { id: "titan", name: "Titan Slayer", text: "Deal 100,000 damage in one blow.", fight: (x) => x.run.best.hit >= 100000 },
  { id: "maxed", name: "Masterwork", text: "Raise a card to level 5.", fight: (x) => x.run.deck.some((c) => c.level >= 5) },
  { id: "lean", name: "Travelling Light", text: "Beat boss 6 with 15 cards or fewer.", fight: (x) => x.win && x.stage >= 6 && x.run.deck.length <= 15 },
  { id: "rich", name: "Dragon's Hoard", text: "Hold 100 gold.", fight: (x) => x.run.gold >= 100 },
  { id: "keys", name: "Keymaster", text: "Hold five keystones at once.", fight: (x) => keystones(x.run) >= 5 },
  { id: "endless", name: "No End in Sight", text: "Beat boss 20.", fight: (x) => x.win && x.stage >= 20 },
  { id: "tier3", name: "Three Crowns", text: "Win a run at crown 3 or higher.", fight: (x) => x.win && x.stage === RUN.crown && x.run.tier >= 3 },
  { id: "tier10", name: "Ten Crowns", text: "Win a run at crown 10.", fight: (x) => x.win && x.stage === RUN.crown && x.run.tier >= 10 },
  { id: "daily", name: "Daily Bread", text: "Finish a daily run.", end: (x) => !!x.run.daily },
  { id: "seen500", name: "Well Read", text: "See 500 different cards.", fight: (x) => x.seen >= 500 },
  { id: "seen1500", name: "Librarian", text: "See 1,500 different cards.", fight: (x) => x.seen >= 1500 },
  { id: "lastheart", name: "By a Thread", text: "Win a run on your last heart.", fight: (x) => x.win && x.stage === RUN.crown && x.run.lives === 1 },
  { id: "veteran", name: "Veteran", text: "Beat 100 bosses, over as many runs as it takes.", fight: (x) => x.meta.kills >= 100 },
];

function award(meta, x, when) {
  const earned = [];
  for (const f of FEATS) {
    if (meta.feats[f.id] || !f[when]) continue;
    let ok = false;
    try { ok = !!f[when](x); } catch { ok = false; }
    if (ok) {
      meta.feats[f.id] = x.today;
      earned.push(f);
    }
  }
  return earned;
}

/** After every fight. Returns the feats just earned. */
export function afterFight(meta, { run, result, stage, seen, today }) {
  const win = result.win;
  if (win) {
    meta.kills++;
    meta.best.stage = Math.max(meta.best.stage, stage);
    if (!meta.best.fast || result.time < meta.best.fast) meta.best.fast = result.time;
    if (stage === RUN.crown) {
      meta.wins[run.weapon] = (meta.wins[run.weapon] ?? 0) + 1;
      // Winning at your highest crown opens the next.
      if (run.tier >= meta.tier) meta.tier = Math.min(RUN.tier.max, run.tier + 1);
    }
  }
  if (run.best.hit > meta.best.hit) meta.best = { ...meta.best, hit: run.best.hit, by: run.best.by };
  const path = pathOf(run);
  if (path && !meta.paths.includes(path.id)) meta.paths.push(path.id);
  if (run.daily) meta.daily[run.daily] = Math.max(meta.daily[run.daily] ?? 0, win ? stage : stage - 1);
  return award(meta, { run, result, stage, win, meta, seen, today }, "fight");
}

/** When a run is over for good. Writes it into the chronicle. */
export function afterRun(meta, { run, seen, today }) {
  meta.runs++;
  const path = pathOf(run);
  meta.chronicle.unshift({ day: today, weapon: run.weapon, path: path?.name ?? "", reached: run.kills, tier: run.tier, daily: !!run.daily, hit: run.best.hit, cards: run.deck.length });
  meta.chronicle.length = Math.min(meta.chronicle.length, 12);
  return award(meta, { run, meta, seen, today }, "end");
}

/** A few words to paste to friends. */
export function brag(run) {
  const path = pathOf(run);
  const weapon = run.weapon ? run.weapon[0].toUpperCase() + run.weapon.slice(1) : "No weapon";
  const lines = [`Boss Rush${run.daily ? ` daily ${run.daily}` : ""}: beat ${run.kills} ${run.kills === 1 ? "boss" : "bosses"}${run.tier ? ` at crown ${run.tier}` : ""}.`, `${weapon}${path ? `, ${path.name}` : ""}, ${run.deck.length} cards.`];
  if (run.best.hit) lines.push(`Hardest blow: ${run.best.hit.toLocaleString("en")} (${run.best.by}).`);
  return lines.join(" ");
}
