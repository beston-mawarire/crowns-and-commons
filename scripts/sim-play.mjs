// Plays many runs by itself and prints how far they got. Use it after changing cards, bosses
// or numbers:  node scripts/sim-play.mjs [runs] [random|themed|upgrade] [sword|wand|hammer]
import { newRun, pick, levelUp, levelCost, fight } from "../public/play/run.js";
import { cardById } from "../public/play/cards.js";

const runs = Number(process.argv[2] ?? 300);
const policy = process.argv[3] ?? "themed";
const forced = process.argv[4];
const reached = [];
const byWeapon = {};
const byPath = {};
let seconds = 0, fights = 0, timeouts = 0;
for (let i = 0; i < runs; i++) {
  const run = newRun(1000 + i * 7919);
  for (let guard = 0; guard < 2000 && run.phase !== "dead"; guard++) {
    if (run.phase === "ready") {
      const r = fight(run);
      seconds += r.time; fights++;
      if (r.log.at(-1).timeout) timeouts++;
      continue;
    }
    if (run.offer[0].gamble) { pick(run, policy === "random" ? 1 : Math.random() < 0.5 ? 0 : 1); continue; }
    if (run.offer[0].route) { pick(run, policy === "random" ? 0 : Math.floor(Math.random() * run.offer.length)); continue; }
    if (run.offer[0].weapon) { pick(run, forced ? run.offer.findIndex((o) => o.weapon === forced) : i % 3); continue; }
    if (policy !== "random") for (const c of [...run.deck].sort((a, b) => b.level - a.level)) while (c.level < 5 && run.gold >= levelCost(c.level) && policy === "upgrade") levelUp(run, c.id);
    let choice = Math.floor((run.rolls * 2654435761 % 1000) / 1000 * run.offer.length);
    if (policy !== "random") {
      // Take whatever shares the most tags with the deck so far; a card already owned counts double.
      const tags = {};
      for (const c of run.deck) for (const t of cardById(c.id).tags) tags[t] = (tags[t] ?? 0) + 1;
      const score = (o) => cardById(o.card).tags.reduce((s, t) => s + (tags[t] ?? 0), 0) + (run.deck.some((c) => c.id === o.card) ? 3 : 0) + cardById(o.card).rarity;
      choice = run.offer.map((o, j) => [score(o), j]).sort((a, b) => b[0] - a[0])[0][1];
    }
    pick(run, choice);
  }
  reached.push(run.stage);
  (byWeapon[run.weapon] ??= []).push(run.stage);
  const path = run.deck.map((c) => cardById(c.id)).find((c) => c.family === "path");
  if (path) (byPath[path.name] ??= []).push(run.stage);
}
const mean = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2);
const hist = {};
for (const s of reached) hist[s] = (hist[s] ?? 0) + 1;
console.log(`${runs} runs, ${policy}${forced ? ", " + forced : ""}: mean boss reached ${mean(reached)}, best ${Math.max(...reached)}`);
console.log("died at boss:", Object.entries(hist).map(([s, n]) => `${s}: ${Math.round((n / runs) * 100)}%`).join("  "));
console.log("by weapon:", Object.entries(byWeapon).map(([w, a]) => `${w} ${mean(a)}`).join("  "), `| mean fight ${(seconds / fights).toFixed(1)}s, timeouts ${Math.round((timeouts / fights) * 100)}%`);
console.log("by path:", Object.entries(byPath).map(([k, v]) => `${k} ${mean(v)}`).join("  "));
