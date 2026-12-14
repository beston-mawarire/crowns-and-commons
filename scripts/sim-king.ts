// Plays many games of Kingbreaker with computer rulers and prints how they went.
// Use it after changing cards or numbers:  npx tsx scripts/sim-king.ts [games] [players]
import { KING, kingForce, startKing, goalMet, land } from "../src/game/king";

const games = Number(process.argv[2] ?? 500);
const count = Number(process.argv[3] ?? 4);
const rounds = Number(process.argv[4] ?? KING.defaultLength);
const players = Array.from({ length: count }, (_, i) => ({ id: "p" + i, name: "Ruler " + i, bot: true, connected: true }));
// With "random" as the last word, seat 0 is a person who never answers, so their council chooses at random.
const table = process.argv[5] === "random" ? players.map((p, i) => ({ ...p, bot: i > 0 })) : players;

let seasons = 0, survivors = 0, goals = 0, falls: Record<string, number> = {}, fellAt: number[] = [], strikes = 0, averted = 0, glory = 0, randomAlive = 0, pacts = 0, broke = 0, lands = 0, grain = 0, hungry = 0, deals = 0;
for (let g = 0; g < games; g++) {
  const t = startKing(table, 1000 + g * 7919, 0, { rounds, timerSec: 0 });
  for (let i = 0; i < rounds + 2 && !t.over; i++) kingForce(t, table, i);
  seasons += t.round;
  for (const id of t.order) {
    const r = t.rulers[id];
    if (r.alive) survivors++;
    else {
      const k = r.fell!.meter + (r.fell!.high ? "+" : "-");
      falls[k] = (falls[k] ?? 0) + 1;
      fellAt.push(r.fellRound!);
    }
    if (goalMet(t, id)) goals++;
    lands += land(t, id).length;
    grain += r.g;
    broke += r.broke;
  }
  if (t.rulers.p0.alive) randomAlive++;
  hungry += t.news.filter((x) => /granaries are empty/.test(x.text)).length;
  deals += t.news.filter((x) => x.kind === "deal").length;
  strikes += t.crisis.strikes;
  if (t.crisis.averted) averted++;
  pacts += t.pacts.length;
  glory += t.result?.rows[0].glory ?? 0;
}
const n = games * count;
console.log(`${games} games, ${count} rulers, ${rounds} seasons`);
console.log(`seasons played ${(seasons / games).toFixed(1)}   on the throne at the end ${((survivors / n) * 100).toFixed(0)}%   goals met ${((goals / n) * 100).toFixed(0)}%`);
console.log(`seat 0 on the throne at the end ${((randomAlive / games) * 100).toFixed(0)}%`);
console.log(`falls by bar`, falls, `mean season of a fall ${(fellAt.reduce((a, b) => a + b, 0) / Math.max(1, fellAt.length)).toFixed(1)}`);
console.log(`provinces each ${(lands / n).toFixed(1)}   grain at the end ${(grain / n).toFixed(0)}   hungry seasons per ruler ${(hungry / n).toFixed(1)}   deals per game ${(deals / games).toFixed(1)}`);
console.log(`crisis blows per game ${(strikes / games).toFixed(2)}   averted ${((averted / games) * 100).toFixed(0)}%   pacts at the end ${(pacts / games).toFixed(2)}   kings broken ${(broke / games).toFixed(2)}   winner's glory ${(glory / games).toFixed(1)}`);
