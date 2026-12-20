# Boss Rush, and Trade and Treachery

Two small games for the browser. No accounts, no game engine.

- **Boss Rush**: for one player. Pick a weapon (sword, wand or hammer), then build
  a deck of passive abilities, one card out of three at a time. After six choices the deck
  fights a boss by itself while you watch. Win, and gold lets you reroll a choice or level
  up a card before the next six choices and the next boss. There are 2,596 cards: plain
  stats, triggers, skills that cast themselves, cards that change one skill, nine paths
  (three for each weapon), cards that lift other cards, and 83 keystones that bend the rules. It runs entirely in the
  browser, at `/play/`. Rules: [docs/PLAY.md](docs/PLAY.md).
- **Trade and Treachery**: three to five countries and one live market, about unequal starts,
  shares and broken promises, for friends with a link. Rules: [docs/TRADE.md](docs/TRADE.md).

(The repository is still called `crowns-and-commons`, after the election game it began with.
That game, Silent Fleet and Kingbreaker are in the git history.)

## Play it locally

```
npm install
npm run dev          # http://127.0.0.1:8787
```

Open the page and pick a game. Boss Rush starts at once. For Trade and Treachery,
press **Open a new room** and open the link in more browser windows (private windows count
as different players).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the games locally with Wrangler (Worker, Durable Object and static files). |
| `npm test` | Unit tests for the rules of both games. |
| `node scripts/combo-audit.mjs` | Pairs every card with a set of probe cards and reports which do more together than apart. Run it after adding cards. |
| `node scripts/sim-play.mjs 400 random` | Plays hundreds of Boss Rush runs (`random`, `themed` or `upgrade` picking) and prints how far they got. Run it after changing cards or numbers. |
| `npm run typecheck` | TypeScript check. |
| `npm run deploy` | Deploys to Cloudflare by hand (needs `wrangler login`). |

## Deploying

The game runs on Cloudflare Workers with one Durable Object per room, which fits the free plan.
`.github/workflows/deploy.yml` tests every push and deploys `main` once two repository secrets exist:

- `CLOUDFLARE_API_TOKEN`: an API token made from the "Edit Cloudflare Workers" template
- `CLOUDFLARE_ACCOUNT_ID`: your account id

Until those are set the deploy step is skipped and only the tests run. The first deploy creates
the `GameRoom` Durable Object from the migration in `wrangler.jsonc`.

Open pages keep themselves up to date. When a new version is deployed, every open page
notices (on reconnecting, when it comes back to the front, and every two minutes) and reloads
itself; games carry on, because the state lives in the room and each seat is remembered.
Pages also reconnect on their own after a phone sleeps or the network drops.

## How it is put together

```
public/            the pages: plain HTML, CSS and JavaScript modules, no build step
  js/app.js        the front page, the connection and the Trade and Treachery lobby
  js/trade.js      the Trade and Treachery screen
  play/            Boss Rush, a page of its own with no server behind it
    cards.js       every card, built from a few tables, plus the hand-written ones
    sim.js         the fight: a seeded, step-by-step simulation that returns a log
    run.js         a run: the choices, gold, hearts, the pedlar, the bosses and their twists
    meta.js        what outlasts a run: feats, records, crowns of difficulty, the chronicle
    sound.js       sound effects, made by the browser's synthesiser (no files)
    ui.js          the screens; plays the fight log back
  fonts/           the typefaces Boss Rush uses, served from here
src/worker.ts      routes /api/rooms and /ws/CODE; everything else is a static file
src/room.ts        the Durable Object: WebSockets, storage, one alarm as the room's clock
src/game/
  game.ts          the room: players and the lobby
  trade.ts         the rules of Trade and Treachery
  util.ts          seeded random numbers and the players' colours
```

The rules are plain functions over plain objects, with no networking, so they are tested
without a server. In Trade and Treachery, **hidden information never leaves the server**:
each browser is sent only what its player is allowed to see. Boss Rush keeps a run,
the cards you have seen and your best result in the browser's own storage, so progress
belongs to one browser on one device.

## Tuning the balance

Trade and Treachery: every number that matters is in `TRADE` at the top of `src/game/trade.ts`.

Boss Rush: the fight's numbers are in `RULES` (`public/play/sim.js`) and a run's
numbers (gold, costs, how fast bosses grow, how rare each rarity is) are in `RUN`
(`public/play/run.js`). Most cards come from small tables in `public/play/cards.js`:

- `WHEN` × `DO`: when this happens, do that.
- `WITH`: a stat that grows with something. `WHILE`: a stat that holds under a condition.
- `SKILLS` × `MODS`: every skill, and every way a skill card can change one.
- `PATH_CARDS`: eight cards for each path.

Adding one row to a table adds a whole family of cards. Paths and keystones are written
one by one in the same file, and most need a line or two in the fight (`sim.js`) for their
rule. The tests check every card is well formed and that the fight never breaks;
`scripts/sim-play.mjs` shows whether runs still end where they should.
