# Kingbreaker, and Trade and Treachery

Two small multiplayer games for the browser, for friends with a link. No accounts, no game
engine.

- **Kingbreaker**: one to six rulers on a shared map of provinces. A turn has three steps:
  an event, chosen for you; a map action (claim land, build a fort, march on a neighbour's
  province or defend your own, raise soldiers, deal with a faction); and a move on another
  ruler (a deal for grain, timber, gold or soldiers, a pact, raiders, rumours, a spy).
  Keep Treasury, Army, People and Nobles away from both empty and full, on a land with its
  own factions and its own crisis. Everyone has a secret goal. It can be played alone, or
  against rivals run by the computer, and has a look of its own (vellum, gold and
  blackletter). Rules: [docs/KINGBREAKER.md](docs/KINGBREAKER.md).
- **Trade and Treachery**: three to five countries and one live market, about unequal starts,
  shares and broken promises. Rules: [docs/TRADE.md](docs/TRADE.md).

Each room plays the game it was opened for, chosen with the tabs on the front page.

(The repository is still called `crowns-and-commons`, after the election game it began with.
That game, and Silent Fleet, the hidden-ships battle that Kingbreaker replaced, are in the
git history.)

## Play it locally

```
npm install
npm run dev          # http://127.0.0.1:8787
```

Open the page, pick a game, press **Open a new room**, and open the link in more browser
windows (private windows count as different players).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the games locally with Wrangler (Worker, Durable Object and static files). |
| `npm test` | Unit tests for the rules of both games. |
| `npm run typecheck` | TypeScript check. |
| `npx tsx scripts/sim-king.ts` | Plays hundreds of Kingbreaker games with computer rulers and prints how they went. Run it after changing cards or numbers. |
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
public/            the page: plain HTML, CSS and JavaScript modules, no build step
  js/app.js        the front page, the connection and the lobby
  js/king.js       the Kingbreaker screen
  fonts/           the typefaces Kingbreaker uses, served from here
  js/trade.js      the Trade and Treachery screen
src/worker.ts      routes /api/rooms and /ws/CODE; everything else is a static file
src/room.ts        the Durable Object: WebSockets, storage, one alarm as the room's clock
src/game/
  game.ts          the room: players, lobby, and which game is running
  king.ts          the rules of Kingbreaker
  king-cards.ts    its cards, factions, crises, traits and secret goals
  trade.ts         the rules of Trade and Treachery
  util.ts          seeded random numbers and the players' colours
```

The rules are plain functions over plain objects, with no networking, so they are tested
without a server. **Hidden information never leaves the server**: each browser is sent only
what its player is allowed to see (in Kingbreaker, its own bars, stores, traits, goal and
event; never the numbers behind a choice, never what its earlier choices have set in motion,
and never another ruler's bars or stores unless there is a pact or a spy).

## Tuning the balance

Every number that matters is at the top of the rules file for its game: `KING` in
`src/game/king.ts` (how hard an event hits, what land gives, what things cost, the crisis, glory) and `TRADE` in `src/game/trade.ts`.

Kingbreaker's cards are plain data in `src/game/king-cards.ts`. A card is a sentence and two
or three choices, and each choice's effect is a short code such as `"T-8 P+6 fav:temple+1"`.
To add a card, copy one and change the title and the words; the tests check that it is well formed, and
`scripts/sim-king.ts` shows whether the game still balances. The same file holds the two
tables nobody playing ever sees: `FLAGS` (choices that come back later as events of their
own) and `LEANS` (events that come looking for a ruler whose bars or stores are low or high).
