# Tower Raid, and Trade and Treachery

Two games for the browser. No accounts, no game engine.

- **Tower Raid**: a co-op action game for one to four players, keyboard and mouse. Pick one of
  four classes, climb a tower floor by floor, read the red warnings on the floor and roll out of
  them. Fight rooms lock until they are cleared; the lift leaves when everyone still standing is
  on it. This build is Level 1: five floors, shops, and a generated boss. It lives at `/tower/`.
  Rules of the build: [docs/TOWER.md](docs/TOWER.md).
- **Trade and Treachery**: three to five countries and one live market, about unequal starts,
  shares and broken promises, for friends with a link. Rules: [docs/TRADE.md](docs/TRADE.md).

(The repository is still called `crowns-and-commons`, after the election game it began with.
That game, Silent Fleet and Kingbreaker are in the git history.)

## Play it locally

```
npm install
npm run dev          # http://127.0.0.1:8787
```

Open the page and pick a game. For either one, open a room and open its link in more
browser windows (private windows count as different players).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the games locally with Wrangler (Worker, Durable Object and static files). |
| `npm run build` | Bundles Tower Raid's browser code from `client/tower` into `public/tower/app.js`. `npm run dev` and deploys do this by themselves. |
| `npm test` | Unit tests for the rules of both games. |
| `npm run typecheck` | TypeScript check. |
| `npm run deploy` | Deploys to Cloudflare by hand (needs `wrangler login`). |

## Deploying

The game runs on Cloudflare Workers with one Durable Object per room, which fits the free plan.
`.github/workflows/deploy.yml` tests every push and deploys `main` once two repository secrets exist:

- `CLOUDFLARE_API_TOKEN`: an API token made from the "Edit Cloudflare Workers" template
- `CLOUDFLARE_ACCOUNT_ID`: your account id

Until those are set the deploy step is skipped and only the tests run. The first deploy creates
the `GameRoom` and `TowerRoom` Durable Objects from the migrations in `wrangler.jsonc`.

Open pages keep themselves up to date. When a new version is deployed, every open page
notices (on reconnecting, when it comes back to the front, and every two minutes) and reloads
itself; games carry on, because the state lives in the room and each seat is remembered.
Pages also reconnect on their own after a phone sleeps or the network drops.

## How it is put together

```
public/            the pages: plain HTML, CSS and JavaScript modules
  js/app.js        the front page, the connection and the Trade and Treachery lobby
  js/trade.js      the Trade and Treachery screen
  tower/           Tower Raid's page, styles, tile sheet, fonts, sounds and music
                   (app.js is built from client/tower and is not kept in git)
client/tower/      Tower Raid's browser code, bundled by esbuild
  main.ts          lobby, connection, keys and mouse, the game loop and all drawing
  draw.ts          sprites, and the painting of a floor
  sound.ts         sound effects and music
src/worker.ts      routes /api/* and /ws/*; everything else is a static file
src/room.ts        Trade and Treachery's Durable Object: WebSockets, storage, one alarm as its clock
src/tower-room.ts  Tower Raid's Durable Object: steps the fight 20 times a second during a run
src/tower/         Tower Raid's rules, shared by the server, the browser and the tests
  floor.ts         floor generation and wall collision
  loot.ts          gear, Lesser Blessings, Legendaries and what a cleared room pays
  sim.ts           the fight: classes, abilities, enemies, bosses, warnings, doors, shops, the lift
  rng.ts           seeded random numbers
src/game/
  game.ts          the room: players and the lobby
  trade.ts         the rules of Trade and Treachery
  util.ts          seeded random numbers and the players' colours
```

The rules are plain functions over plain objects, with no networking, so they are tested
without a server. In Trade and Treachery, **hidden information never leaves the server**:
each browser is sent only what its player is allowed to see. In Tower Raid the server is the
only judge of a fight, with three allowances for lag: your own character moves in your browser
first, your hits are judged against where the enemies were on your screen, and enemy hits are
judged against the position you last reported.

## Tuning the balance

Trade and Treachery: every number that matters is in `TRADE` at the top of `src/game/trade.ts`.

Tower Raid: every number is a named constant at the top of `src/tower/sim.ts` (classes,
abilities, enemies, waves, growth per floor and per player) or `src/tower/floor.ts` (room sizes).
The design is in the "Tower Raid: game design" document.

## Credits

- Tower Raid's art: "16x16 DungeonTileset II" by 0x72 (CC0).
- Tower Raid's sound effects: "RPG Audio" and "Impact Sounds" by Kenney (CC0).
- Tower Raid's island tiles and furniture: "Free 24x24 Pixel RPG Tileset" by Pixel_Poem (https://pixel-poem.itch.io/free-rpg-tileset), offered free and royalty free.
- Tower Raid's animated ability effects: "Free VFX Asset Pack" by CodeManu (https://codemanu.itch.io/vfx-free-pack), CC BY 4.0. The frames were scaled down and thinned to every second one.
- Tower Raid's music: from Deck Dungeon, "Moonlight" by alkakrab and the Deck Dungeon gameplay theme.
- Typefaces: Grenze Gotisch and Baloo 2 (SIL Open Font License).
