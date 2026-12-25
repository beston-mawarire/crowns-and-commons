# Tower Raid: the rebuild on open maps

Started 23 December 2026 at Beston's direction: "do away with the soul knight style level design… 3 floors a level. The
floor maps will now be large and open ended, and intertwining": caves on Level 1 (like a Diablo 4 dungeon or a Path of
Exile cave map), a labyrinth on Level 2, palace halls on Level 3 (like Leoric's castle in Diablo 3).

The live game keeps its fifteen room-by-room floors until the new tower can be played from bottom to top. Nothing is
half-switched.

## Decided

| Question | Answer |
|---|---|
| Floors | Nine: 1 to 3 caves (the Goblin Keep), 4 to 6 labyrinth (the Restless Crypt), 7 to 9 palace (the Ember Crown). A boss ends floors 3, 6 and 9 |
| Map size | 200 by 160 tiles, about twice the area of an old floor |
| How maps are made | From the seed, by the same code on the server and in the browser (`src/tower/maps.ts`), with whole numbers only |
| Fights | Packs of enemies stand about the map and wake when the party comes near. Doors no longer lock, except for a boss, a champion's vault and some events |
| The way out | Each floor has one goal on the main route that opens it. Caves: kill three marked elites. Labyrinth: pull three levers. Palace: break three seals |
| Twists | The old room twists become events at marked spots, off the main route, for a chest |
| Shops, shrines, slot machine, quest giver | Places on the map, near the main route, never at the end of a long dead end |
| Keeping the party together | Rally: out of a fight, travel to a friend. Everyone is pulled in when a boss fight starts. The way out waits for the party |
| Finding the way | The map is revealed as you walk and shared by the party. After the goal is done, an arrow points to the way out |

These follow the research report of 23 December 2026 (Diablo 4 moved its dungeon goals onto the main route to cut
backtracking; Path of Exile players rate maze maps with long dead ends lowest; Minecraft Dungeons always shows an arrow).

## Steps

1. **Maps and a viewer.** Done 23 December 2026. Three makers, a checker, tests, and `/tower/maps.html` to look at them.
2. **The engine on an open map.** Done 23 December 2026 (see "Step 2, as built" below). Walking and walls, enemies that sleep until the party is near, path-finding around each
   player instead of per room, and sending each browser only what is near it. Caves playable as a test floor.
3. **Goals, places and bosses.** Done 23 December 2026 (see "Step 3, as built" below), but for champions' vaults and fog. The floor's goal and way out; shop, shrine, slot machine, chests and champions' vaults as
   places; the boss arena on the third floor of a level; fog and the map.
4. **The labyrinth and the palace in play; the tower becomes nine floors.** Switched 23 December 2026; the old floors' code is not deleted yet (see "Step 4, as built"). Every per-floor number is moved from fifteen
   floors to nine (enemy strength, gear strength, rarity, experience for twelve level-ups, shops, par). The old floors and
   everything that only they used are deleted.
5. **Events, quests and looks.** Done 23 December 2026 in part (see "Step 5, as built"). Twists as events, the escort and fetch quests on open maps, cave walls and palace carpets
   drawn properly, roads and landmarks.

## Step 2, as built

- **How to try it:** tick "New maps (test)" in the lobby. The start message carries `maps: 1`; an ordinary run is the
  fifteen-floor tower, unchanged. (The dev option `open` still means "every fight already won"; the two are separate.)
- **The grid is 200 by 160 tiles** for every floor (`MAP_W`, `MAP_H`). Old floors use the top-left 170 by 140.
- **An open floor is a `Floor` with one room** covering the whole map (`openAsFloor`), so walking, shots, zones, chests
  and the lift use the same rules as before. `Floor.open` holds the theme, the named places and the shortest route.
- **Nine floors, three to a level** (`World.lastFloor`, `World.level`). Enemy health and damage use `World.depth`, which
  spreads the old fifteen floors' growth over nine.
- **Packs** (`OPEN` in `sim.ts`): 22 on a cave floor, 26 on the others, 3 to 5 enemies each (more with more players), at
  least 13 tiles apart and 26 steps from the start. A pack is made when a player comes within 30 tiles, stands still
  until it sees a player within 9 tiles (or is hit, or a player is within 4), chases a player up to 22 tiles, and gives
  up and heals when nobody is in reach. Enemies more than 30 tiles from every player are asleep: not moved, not sent.
- **Leaders:** the five packs deepest in the floor have an elite leader that drops a chest (gear, sigil, gear, forge; it was the weapon
  style, gold). This is the only gear on an open floor until step 3 adds shops and vaults.
- **The way out** is the lift at the far end; it is open from the start (the floor goal comes in step 3). Floor 9 wins.
- **The map:** the corner map shows 84 by 60 tiles around you; Tab shows the whole floor. Ground is drawn in as any
  player comes within 17 tiles of it. It shows the lift once seen, unopened chests, and players.
- **Not in this step:** shop, shrine, slot machine, quests, bosses, twists, hidden rooms, fog, cave or palace art.
  After a reload, a pack already met does not come back (its survivors are lost).

Checked: 240 tests; an open floor walked in a browser at 60 frames a second with 29 enemies awake; an ordinary run
still starts floor 1 of 15. Not checked: four players at once, floors 4 to 9 on screen, how long a floor takes to play.

## Step 3, as built

- **Every floor has a goal, and the lift is shut until it is done.** Floors 1-2 (caves): kill three captains (champions,
  each at the head of a pack). Floors 4-5 (labyrinth): pull three levers (F), each guarded by a pack. Floors 7-8
  (palace): break three seals (F); six guards step out, and the seal breaks when they are dead. Finishing the goal pays
  each player 20 gold plus 8 a floor. The three places are picked to be far from the way in, the way out and each
  other (`openAsFloor`), and are marked on the map from the start.
- **Floors 3, 6 and 9: the boss is the goal.** Its hall (28 by 20) is cut out of rock near the way out, or built over a
  corner of the map where there is no rock, and joined by a tunnel with a door. It is a real second room, so the old
  boss fight runs unchanged: walking in shuts the door and pulls the party in. The lift and the boss chests appear in
  the hall when the boss is dead.
- **Places:** the gatekeeper's stall by the way in on floor 1; a peddler halfway along the shortest route on every other
  floor; a shrine on 60% of floors and a slot machine on 40%. Packs keep 9 tiles from them.
- **The gate and the teleport:** the lift stands under a stone gate, grey while shut and lit when open. The way out is
  "found" when a player comes within 12 tiles (on a boss floor: the hall's door). From then on T teleports a player
  there, unless a boss fight is on or an awake enemy is within 22 tiles.
- **Packs are 5 to 8** (were 3 to 5). A splitting or molten elite now does its thing on open floors too.
- **Level-ups do not pop up.** A notice says "press L"; L opens the choice at any time, even in a fight.
- **Not built:** champions' vaults, extra standing chests, fog, twists, quests. A captain's pack that was met before a
  reload comes back whole.

Checked: 245 tests (goal on every floor of 12 seeds, hall closed but for its door, everything reachable); in a browser:
the gate, a lever pulled, a seal broken and its guards, walking into a boss hall and the boss appearing. Not checked on
screen: a whole floor played to its lift, the hall after the boss dies, four players.

## Step 4, as built

- **Every new run is the nine-floor tower on open maps.** The lobby's test tick box is gone. (`tower-room.ts` starts
  `World` with `open = true`; on a developer's machine the start option `old: 1` starts the fifteen-floor tower.)
- **A run saved before the switch carries on as the old tower** until it ends: `Save.open` is not set on it.
- **Per-floor numbers go by `World.tier`**: the floor of the old tower each open floor stands for (1, 3, 5, 6, 8, 10,
  12, 13, 15). Shop stock and prices, slot machine price, chest gold, the level of gear, forge and armoury cards, the
  gold for a floor under par, the price of a revive and what armour is worth all use it. Enemy health and damage already
  used `depth`. The goal's gold uses `tier` too.
- **Champions' vaults** (added with this step): on half the floors without a boss, at the free place farthest from
  everything else. A champion and its pack; it leaves a champion's chest. Marked on the map once seen.
- **Fog** (added with this step): ground no player has been within 13 tiles of is dark, in the game view as on the map.
- **A wiped-out pack counts as a fight won** for shrine enchantments that last a number of fights.
- **Not done: deleting the old floors.** `makeFloor`, room fights, twists, forks, hidden rooms and quests are still in the
  code, with their tests. Step 5 turns twists and quests into things on open maps and reuses much of that code; what is
  left unused after step 5 is deleted then. Until then the old tower can only be reached by a saved run or the
  developer's option.
- **Gone from play until step 5:** twists, quests (so no hunter, escort, faith, oath or wager), the fork, hidden rooms,
  the small floor chest, challenge rooms. Secret keys now only open the secret chest behind a boss.

Checked: 247 tests; in a browser: a default run starts on "Floor 1 of 9" open maps, fog, a vault. Not checked: a whole
run played from floor 1 to the last boss; whether gold, gear and levels come at a good pace over nine floors.

## Step 5, as built

- **Events** (`OPEN.event`, `World.event`): on 65% of floors without a boss, one event at a place on the map, started
  with F and marked with a gold star once seen. A **challenge stone**: three waves of five (more with more players),
  each led by an elite; the last enemy of the last wave leaves a rich gear chest (two or three pieces, Rare or better).
  A **circle to hold**: stand in it for 20 seconds in all; three more enemies every 5 seconds; then a mystery chest.
- **Quests**: someone with a quest stands on 60% of floors from the second up, never on a boss floor. All the old
  quests are offered. Changed for open maps: the **escort** only has to reach the lift alive (some pack enemies go for
  them; a wiped-out pack mends them a little); the **strongbox** lies with the ordinary pack farthest from the way in
  and can be picked up once that pack is dead; trials and the hunter go by nine floors.
- **Looks**: cave walls are rough rock; a palace has a red carpet with a gold edge along its shortest route and banners
  along its walls. The labyrinth keeps the brick.
- **Not built:** the other old twists (darkness, the burning ring, the crystal to guard, volatile, stampede, nest,
  swarm, cursed, jackpot and the rest), forks, hidden rooms and the small floor chest have no form on open maps.
- **Not done: deleting the old tower's code.** `makeFloor`, room fights and twists are still there with about 200
  tests that run on them. It is its own job: those tests have to be rewritten for open floors or dropped one by one.

Checked: 250 tests; in a browser: a challenge stone started, a circle being held, a quest giver, cave walls, the palace
carpet. Not checked on screen: an event won to its chest, any quest played to its end, an escort under attack.

## After step 5 (23 December 2026, evening)

- **Pack kinds** (`PACK_KIND`): from floor 2, three ordinary packs in ten are of a kind taken from the old twists.
  Stampede (all chargers), nest (casters and small ones), swarm (half as many again, mostly small), volatile (each one
  bursts where it dies; they glow orange). Still without a form on open maps: darkness, the burning ring, the crystal
  to guard, cursed, jackpot, a third wave, forks, hidden rooms.
- **Class knacks** (`KNACK`): Ranger, a hit dodged with a roll: basic attacks 40% faster for 4 s. Monk, a heal on anyone
  below half health: walks 30% faster for 4 s. Crusader, a blocked hit: takes 30% less for 4 s. Wizard, freezing an
  enemy: the next hit does 50% more (within 8 s). A green chip above the ability bar shows it.
- **Movement speed** was checked: gear and potions do change it (the server allows it and the browser uses it; there is
  a test). Gear gives only 4 to 10%, which is hard to feel.
- **Screen:** M opens and closes the big map (sound is on N); the floor's goal is a list under the corner map; the
  experience bar runs along the bottom in blue and the level is on the player's card.
- **No name labels on places.** A vault has four red braziers, a challenge stone a ring of small stones that light with
  each wave, a circle four gold-capped posts. A vault's champion is bigger and dark red; a captain wears a crown and
  the word Captain.
- **Still not done: deleting the old tower's code** (see "Step 5, as built").

## Enemies that jump and shoot; the last twists (23 December 2026, night)

- **Five new enemies** in packs on every level (`EXTRA_FOES`, three ordinary pack members in ten): leaper (violet,
  jumps onto its circle), archer (teal, a quick bolt down a thin line), burster (yellow, four shards as it dies);
  from Level 2 the seer (pink, a slow orb that follows for 4.5 s); on Level 3 the lancer (ice blue, a beam down a long
  line). A third of elite pack leaders are leapers.
- **Enemy shots** (`BOLT`, `World.bolts`): sent with every snapshot; a dodge roll goes through them; walls stop them.
- **The Stalker**: a new boss body that can be the boss of any level on open floors. Its attacks: a leap onto a player,
  a fan of 5, 7 or 9 bolts by phase, an orb after each player, with the old sweep and summon.
- **More events:** the crystal (keep it whole for 25 s while most of its attackers go for it; broken, there is no
  chest), the burning ring (a challenge inside a ring 8 tiles wide; outside it you burn), the cursed chest (rich gear at
  once; everyone takes a quarter more damage until the next floor). Event enemies stay awake wherever the party goes.
- **Dark floors** (18% of floors from the second, never a boss floor): only what is close can be seen.
- **Jackpot** (7% of floors): one leader shines gold and its gear chest is all Legendary.
- **The tower is dimmer**, each player carries a light, and anything that glows lights the ground.
- **Critical hits** have a sound made in the browser: a thump, a crack and a burst of noise.
- **Still without a form on open maps:** forks and hidden rooms. **Still not done:** deleting the old tower's code.

## Developer console and polish (23 December 2026, late)

- **Developer console:** the ` key. Jump to a floor or the first floor of a level, put down any kind of chest, call up
  any enemy or boss body, go to a place on the floor (gate, goal, shop, shrine, slot machine, vault, event, quest), and
  buttons for +500 gold, a level, healing everyone, killing what is near, finishing the goal and going to the lift.
  Sent as `devcmd`, handled by `World.dev`. It works on the live game for anyone in a room; a run it was used on shows
  "(dev)" beside its floor number.
- **Jumps:** a jump's warning is never under 0.95 s (`LEAP.warn`), elite or not; the boss's is 1 s. The jumper crouches,
  then is drawn in the air for the last 0.4 s, flying to its circle.
- **Hit sounds** are made in the browser, one for each class's weapon (blade, staff, arrow, spell); heavy blows sit
  lower. The recorded hit sound is no longer used for hits.
- The objectives list is dark with white text; the tower is a little less dim and the players' light fainter; a vault's
  braziers and an event's stones stay after it is done.

## Reforges: the forge reworked (23 December 2026, late)

- **A forge chest now offers three reforges** (`REFORGES` in `loot.ts`): a change to the basic attack that lasts the
  run. They are kept on the player (`Player.forges`), not on a weapon, so they stay through weapon changes and saves.
- **Shot (Ranger, Wizard):** Extra Shot (x3), Piercing (x3), Ricochet (x3), Chaining (x2), Splitting, Returning, Heavy
  Shot (x3), Swift Shot (x3), Bursting (x3). **Swung (Crusader, Monk):** Wide Arc (x3), Long Reach (x3), Echo Strike
  (x3), Shockwave (x3), Driving Blow (x2), Rending (x3), Thunderclap (x3).
- **They add up, with each other and with what was there.** Counts (through, bounces, jumps, shots) are summed with a
  weapon style's and a Legendary's; splitting and returning are simply on. Extra shots fan out, or stay side by side on
  a Twin Bow. A shot that already goes through everything (Orb Staff, a thrown shield) still does. Abilities (a venom
  arrow) are untouched. Tests cover a Fan Bow, Twin Bow, Longbow, Orb Staff and a bouncing Legendary.
- **Where it comes from:** on open floors the fourth pack leader's chest is the forge (it was the armoury). Weapon
  styles still turn up on Rare weapons in ordinary chests and shops. With every reforge taken, the forge betters a
  piece you wear, as it used to.
- **Known:** the swing's picture on screen is not yet wider or longer for Wide Arc and Long Reach; the blow itself is.

## Pools, jump points, gold, sounds, a furnished palace (23 December 2026, late)

- **Pools** (`open.wells`): each floor has a 30% chance of a health pool and a 30% chance of a mana pool. F fills that
  bar and gives one potion of its kind; once for each player at each pool (`Player.wells`).
- **Jump points** (`open.jumps`): a ring of teal runes on open ground near each corner (about 24 tiles in). F takes you
  to the one in the opposite corner, unless a boss fight is on or an awake enemy is within 22 tiles. A corner with no
  ground within reach has none, and then neither has its opposite.
- **Giving gold:** on the gear screen (I), 10, 50 or all to any other player, from anywhere (`World.giveGold`).
- **More packs:** the labyrinth has 38 (was 26) and the palace 34 (was 26), and they may stand 10 tiles apart there (13
  in the caves).
- **Sounds made in the browser:** footsteps for your own character; a swipe, a rush, a blast or a beam when an enemy's
  attack lands; a bolt or an orb being let fly; a thud when a jumper lands.
- **The palace is furnished:** torches along the walls, each with a steady pool of light on the floor; urns against
  the walls; a blue rug in the middle of each room.

## A sixth ability for each class (23 December 2026, late)

- **Key C.** Each helps the player under the cursor (within 2.5 tiles of it and 12 of the caster), or the caster when
  nobody is there (`AID`, `World.friendAt`).
- **Crusader, Guardian's Blessing** (30 mana, 16 s): 40% less damage taken for 6 s.
- **Ranger, Haste Tonic** (30 mana, 18 s): 50% faster on foot and a 35% chance to dodge any hit, for 5 s.
- **Monk, Lifeline** (hold; 14 mana a second; 6 s after letting go): heals 3% of the target's health four times a
  second and clears every ailment each time. Ends when the target is dead or more than 13 tiles away.
- **Wizard, Attunement** (20 mana, 20 s): 12 mana a second more for 8 s (ten times the usual).
- **Ranger abilities cost more:** Venom Arrow 35 (was 25), Swift Dash 28 (20), Spike Traps 40 (30), Focus Shot 65 (50).

## Small things (23 December 2026, late)

- A **T button** on the bar beside the potions: click it or press T to teleport to the way out. Greyed until found.
- **Footsteps** are 430 ms apart at normal speed (were 290), softer (a muffled pad that swells in) and half as loud.
- The small stones of a challenge or ring that stand behind the big stone are drawn behind it.
- **Spitter** (lime, every level): keeps away and spits a slow glob (4 tiles a second) straight at its target with no
  warning shape on the floor. An elite spits three.

## Things that happen by themselves (23 December 2026, night)

Rules in `HAP` and `World.stepHappenings`. **None of these is explained in the game**: no help entry, no instructions.

- **Guardian** (30% of floors without a boss): stands somewhere at least 50 steps from the way in. A champion with
  twice a champion's health, shining gold. 150 seconds after the floor starts it is gone. Killed first, it leaves a
  rich gear chest. The floor opens with the line "Something old walks this floor".
- **Pools** (30% of floors without a boss): 10 to 16 pools of acid (lava in the palace). Standing in one costs 6 (at
  floor 1) every half second. A roll passes over.
- **Quakes** (half of all floors): first after 45 to 120 seconds, then every 70 to 150. Every screen shakes and four
  rocks fall round each player, the first on their head, 1.1 seconds after its circle shows. 34 damage at floor 1.
- **The Haunt** (8% of floors from the second, not boss floors): 40 to 110 seconds in, it appears 16 to 22 tiles from a
  player. 1,400 health and 30 a touch at floor 1, nearly as fast as a player, never sleeps, follows anywhere. When it
  has neither hurt anyone nor been hurt for 30 seconds it goes. Killed, it leaves a chest with a Legendary for each
  player. A skull marks it on the map and over its name.
- **Horde** (a sixth kind of event, a red banner): five waves of 4, 5, 6, 7 and 8, each starting when the last is dead.
  All dead within 120 seconds: a rich gear chest. Out of time: nothing.
- **Veins of ore** (half of all floors, one to three): mining needs a pickaxe (60 gold at a peddler, kept for the run).
  It takes 14 seconds with the miner standing by; three enemies come every 4 seconds and go for the miner first. A
  vein gives 3 ore; a peddler pays 30 gold plus 6 a tier for each.
- The developer console has buttons for a quake, the Haunt, the guardian's place, and a pickaxe with ore.

## Gold (24 December 2026)

- **Less of it.** Enemies on open floors carry a quarter of what the old tower's did (`OPEN_GOLD.kill`): with every pack
  on all nine floors killed, about 1,000 gold from kills and goals where it was about 3,600. Enemies called up by an
  event, a seal or mining carry none. A floor's goal pays 15 plus 4 a tier (was 20 plus 8).
- **More to spend it on** (`SERVICES`): a peddler does five kinds of work. Reforge (130 + 12 a tier), Lesser Blessing
  (110 + 10), Temper a worn piece (120 + 12), Mystery box (60 + 8), New stock (25 + 4). Each costs half as much again
  every time that player has bought it on this run. Nothing is charged for work that cannot be done.
- Unchanged: chest gold, boss purses, par gold, quests, scrap, shop prices, the slot machine, shrines, revives.
- Not measured: what a real run earns and spends. The numbers above are the first guess to tune from.

## The travelling merchant (24 December 2026)

- **The peddler no longer sells reforges or Lesser Blessings.** His work is: temper, mystery box, new stock.
- **A travelling merchant** (`MERCHANT`, `open.merchant`) stands on half the floors from the second up, boss floors
  included. He sells three pieces of Legendary gear for your class (a weapon, an offhand, armour) at 520 gold plus 50
  a tier: 670 on floor 2, 1,270 on floor 9. Bought, a piece is worn at once.
- **Holding:** for a quarter of the price, paid now, he keeps a piece for you (`Player.wares`, saved with the run). It is
  there at the next meeting and what was paid comes off the price. Everything not held is new at each meeting.
- Which floors he stands on was not said; half of them is a guess.

## Skills: points, ranks and forks (24 December 2026)

Design from the research report "Tower Raid: Skill Forks Design and Build Plan". Built so far: its steps 1 to 3.

- **Skill points** (`World.pointsOf`): one for each party level after the first and one for each boss beaten before the
  last, the same for every player. They replace the level-up pick of "wider, quicker or longer" (the old `ups` stay at
  nought). K opens the skills, at the top of the gear screen.
- **Ranks** (`RANK`): three for each ability, a point each. 20% more damage and healing from that ability (10% for the
  basic attack) and 5 more mana (1 more a second if held). Abilities that cost nothing stay free. Abilities that neither
  hurt nor heal come back 8% sooner a rank.
- **Forks** (`FORKS`, `FORK`): one for each ability, a point, for the rest of the run, two clicks to choose. So far:
  - Zip Zap: **Chain Zap** (jumps to 2 more for 60%; 3 more mana a second), **Thunderbolt** (a press: 30 mana, 6 s; one
    bolt worth 45% of six seconds of holding; stuns 1 s; the target takes 25% more for 4 s), **Thrifty Zap** (40% less
    mana, 20% less damage).
  - Shield Bash: **Deflector** (cooldown 40% shorter, damage 40% less, stun halved; enemy shots within 3.6 tiles in
    front fly back and hit enemies for four times their damage), **Shield Charge** (a 5-tile lunge first; 10 more
    mana), **Bulwark** (held up to 2 s: every hit from the front is stopped; let go, or time up, and the bash goes out).
- **Mana cost on each ability button**, red when you cannot pay. A forked ability has a gold corner.
- **Not built yet:** forks for the other 22 abilities; changing a fork between levels of the tower; stuns wearing off
  on bosses when stacked; the full character screen with tabs; the cost shown on the mana bar when hovering.

## Shops and chests (24 December 2026)

- The peddler's only work is new stock. The merchant shows other wares for 60 gold plus 10 a tier, half as much again
  each time; held pieces stay.
- A chest of gear holds one piece, sometimes two (one in five; a rich chest nearly half the time), never three. A boss
  chest and a herald's chest give one pick, not two.

## The makers, in short

- **Caves.** Fifteen to seventeen chambers on a loose grid. A tree of tunnels joins each to its nearest neighbours and six
  more tunnels make ways round. Chambers are a few overlapping round hollows; tunnels are dug five wide by a digger that
  heads for its goal two times in three. The walls are made ragged, then smoothed. Anything cut off is filled, and any gap
  narrower than three tiles is opened. The way in is the chamber furthest west; the way out is the one furthest from it on foot.
- **Labyrinth.** A maze of 24 by 19 squares, each a stretch of corridor five tiles wide with three tiles of wall between.
  Rooms go in first: the way in at the west edge, a pillared hub in the middle, the way out at the east edge, and five to
  seven more. The maze is dug round them. Three dead ends in four are joined to a neighbour, and up to eight walls are
  knocked through where the walk round is long.
- **Palace.** A pillared nave thirteen wide runs from the gate in the west to the throne room in the east. Four
  cross-halls cut it and a walk runs round the outside. The six blocks between are split into rooms of eleven tiles or more
  each way, with doorways three to five wide onto every hall or room beside them. Seven times in ten the south wing mirrors
  the north.

## The checks every map must pass

The way out can be reached. The shortest route is 190 to 520 steps (150 to 400 in the palace, where the nave runs
straight). It winds no more than 2.6 times the straight line. Floor is 16% to 64% of the map. Blocking the shortest route
at a quarter, half or three quarters of the way still leaves a way through at one of them or more. No gap is narrower than
three tiles. A map that fails is made again, up to eight times.

Measured on 300 seeds of each kind: none failed.

| Kind | Shortest route (least / middle / most) | Open floor | Routes that survive a block (0 / 1 / 2 / 3 of 3) | Time to make |
|---|---|---|---|---|
| Caves | 190 / 248 / 359 | 33% | 0 / 3 / 45 / 252 | 5 ms |
| Labyrinth | 196 / 272 / 356 | 62% | 0 / 0 / 2 / 298 | 2 ms |
| Palace | 160 / 160 / 160 | 49% | 0 / 0 / 0 / 300 | 1 ms |

## Not yet known

- Whether 200 by 160 is the right size. It is a guess until a floor can be played and timed.
- The palace's shortest route is always the straight nave. The seals are meant to send the party into the wings; if that is
  not enough the nave can be barred part way.
- The labyrinth is 62% floor, more corridor than wall. It may want thicker walls or bigger rooms once it is seen in play.
- How the walls will be drawn with the game's tile set. The viewer draws flat colours.

## Paths for every ability, the character screen, the Mystic, long quakes (as built, 24 December 2026)

**Words.** Players never see the word "fork". The code keeps `FORKS`; the screen calls them paths.

**Paths.** Every one of the 24 abilities has three (`FORKS` in `sim.ts`; numbers in `FORK` and `FORK_DMG`). One path
per ability, one skill point, for the rest of the run. `test/paths.test.ts` checks that each ability has three, that no
name is used twice, and a sample of the rules for each class. Held abilities now gain from ranks too (Flame Thrower,
Lifeline, Venom's poison and Spike Traps did not before).

**Character screen (I).** Three tabs: Gear, Skills, Hero. K no longer does anything. Skills draws one branch per
ability: a trunk through three numbered ranks, then a split into three paths. A click on the next rank learns it. A
click on a path shows it at the foot of the page; a second click, or "Take this path", takes it.

**Mana bar.** A striped pale piece shows what the ability under the mouse would cost (red if you cannot pay); a pale
piece that fades shows what a cast just took; the bar jumps when you press something you cannot pay for.

**Bosses and stuns** (`BOSS_STUN`). A stun on a boss is a stagger of half its length. Each one within ten seconds of
the last is half as long again; under 0.12 seconds it does nothing. Before this, bosses ignored stuns altogether.

**The Mystic** (`MYSTIC`, `mysticPrice`). On every open floor (`Floor.open.mystic`, placed last so no older map
changes). Sells Wider, Quicker and Longer (the old level-up picks, 5% each) for 90 gold plus 12 a tier, 35% of that more
for each one already bought. Marked ✦ on the map once seen.

**Quakes** (`HAP.quake`). On 35% of floors (was 50%), first after 90 to 210 seconds, again after 200 to 340. Each lasts
6 seconds: every 0.75 seconds two rocks fall near each player (one within 1.6 metres), 28 damage each before scaling.
The browser shakes for the whole time, drops grit down the screen, and draws each rock, cut from the floor's own tile,
falling from the top of the screen onto its mark.

**Looks.** Aegis is a dome with ribs, turning marks and rising motes, and goes up with a column of light. Cleansing
Palm leaves a jade streak and bursts jade where it lands. Caltrops are four-pointed steel spikes thrown out from the
middle, inside a dashed red ring. Guardian's Blessing has its own icon (a winged shield under a halo). Secret keys,
herald keys and the chaos orb have drawn pictures (`PIX` in `main.ts`) in shops, beside your gold and on the Hero tab.

**Not seen on screen:** most of the new paths (tests only), a quake with four players, the Mystic's fallback spot on a
crowded floor. All numbers are first guesses.

## The Voidnapper, the void, and a batch of smaller changes (as built, 24 December 2026, evening)

**The Voidnapper** (`HAP.napper`, `stepNapper`). At most once a run (`World.napped`, saved), 6% on each floor that
has no boss until then, 50 to 150 seconds in. It runs one player down, seizes them and drags them away from the rest.
Killed within 10 seconds, it lets go and every player gets a void weapon to take or leave. Otherwise that player is
taken to the void and it is gone. It gives up after 40 seconds without a catch. It never deals damage.

**The void.** A new player state, `void`: nothing on the floor can touch or target them, and they cannot act. They
stand at a place far off the map (`HAP.napper.at`) with no walls; the door back is 45 to 60 metres away in a random
direction, and stepping within 1.6 metres of it puts them beside the nearest living friend (or where they were taken
from). A run is not lost while someone is in the void. The browser draws a night sky in three sliding layers, a faint
glimmer toward the door when it is off screen, and the door as an arch of light. Taking the lift brings them along.

**Void weapons** (`voidWeapon`, power `singularity`). A Legendary weapon per class, found no other way. A basic attack
that lands opens a singularity (at most every 5 seconds) that drags enemies within 3.2 metres to its middle for 1.5
seconds; each takes 25% more damage from everything for 6 seconds. Bosses are weakened but not dragged.

**Smaller changes.** The slot machine's jackpot pays 12 spins' worth (was 8). The Mystic's upgrades are 10% each (was
5%). The merchant asks 380 gold plus 35 a tier (was 520 plus 50). Legendaries roll three extra lines (was two), each
35% bigger than a Rare's. Gear sells at a peddler's stall or the merchant for three times its scrap price. Potions can
be handed to a friend from the Hero tab. A royal slot machine replaces the plain one on about a third of the floors
that have one: four times the price, and three skulls (1.5%) pay a pick of Legendary gear, three sigils (4.5%) a pick
of Rare or better. Cleansing Palm heals 8% to the Monk and anyone within 2.5 metres of where it lands. Resurrection
heals the whole party to full wherever they are. Blink heals 8% and gives 6 more mana a second for 4 seconds.

**Skills page.** Levels (1, 2, 3) now sit under the ability's name and the three paths fan straight out of the
ability, with a line at the top saying a point can go either way in any order.

## Wild Legendaries and richer boss chests (as built, 24 December 2026, night)

**Twenty-four new Legendaries** (`WILD_DECEMBER` in `loot.ts`; numbers in `POWER`). Each bends a basic attack or an
ability rather than adding a number. Ten are for any class (Star-Forged, The Orrery, Afterimage, Spitecoat, Deathbloom,
Loaded Dice, Mind over Matter, Hourglass of Echoes, Stormcoat, Spendthrift); three for the Crusader (Halo of
Judgement, Faultline, Wrath Made Flesh), four for the Monk (Overflowing Font, Comet Sandals, Bell Ringer, Spirit
Link), four for the Ranger (Quiver of Storms, Powder Kegs, The Ballista, Parting Gift), three for the Wizard (Frozen
Orbit, Stormstep, Spellthirst). All turn up from the first level. A Mythic may carry any of them as either power.

**Boss chests** (`BOSS_LOOT`). A boss's chest holds a Legendary for certain 55% of the time (was 30%), 85% with a
herald key; a Legendary in it is a Mythic 25% of the time on any level (was 15%, Level 3 only), 50% with a herald
key. The herald's extra pick is all Legendary 85% of the time (was 50%).

**Sets are gone** (same day): every Legendary carries its old two-piece bonus as a line of its own.

## The Spell Charm, the Summoner and the Mad Sorcerer (as built, 24 December 2026, late)

**The Summoner** (`SUMMONER`, `Floor.open.conjurer`, `World.conjure`). He stands on floor 1 or floor 3 of a run (the
seed decides which; never both), in a ring of candles, marked ✪ on the map once seen. For 100 gold a player, taken
from every purse as evenly as the purses allow, he calls up the Mad Sorcerer and is gone for the rest of the run
(`World.conjDone`, saved).

**The Mad Sorcerer.** A champion seer with six times the health. Every 3.5 seconds he throws out a ring of ten shards,
and every other time he first moves to a new place near a player. When he dies every player has a Spell Charm.

**The Spell Charm** (`CHARMS`, `CHARM`). Not gear: a flag on the player (`charm`, `charmPick`, saved), shown as a
fourth place on the Gear page. Wearing it gives the class's small bonus (Avatar 2 seconds longer; Focus Shot 30%
harder; Resurrection 20% sooner; Eruption 25 less mana) and lets the player choose one of five ways it changes the
ultimate, changeable whenever the ultimate is ready. Each choice also adds its own burst of light to the cast
(`FLARE` in `main.ts`). The twenty choices are listed in `CHARMS`; `test/paths.test.ts` has a rule or two for each class.

New pieces it needed: zones of poison and of healing ground (`venom`, `balm`); warriors of light that seek enemies
(`World.spirits`, sent in snapshots as `sp`); a ring of light that follows a player (`aura` event); the browser tells
the server when a Focus Shot is being drawn (`draw`), for Arrow Dance.

## As built, 24 December 2026: boss shots, the storm, boss quakes, bombers, Crusader costs

- **Crusader.** Justice Avatar costs 45 mana (was free) and Guardian's Blessing 45 (was 30). The Avatar no longer makes
  him invulnerable: he takes 90% less damage while it lasts (`AVATAR.taken`), before armour.
- **Every boss has a ranged attack of its own** (`BOSS_SHOTS.kind`), on its own clock beside its other attacks, quicker
  each phase: ogre boulders at each player, warlord a fan of shards, hexer three turning rings, gravelord crosses,
  lich seeking orbs, archdemon two fans, pyrelord two rings, stalker a burst of daggers at each player.
- **The last boss (floor 9)**, on reaching its last phase, stands still for 10 seconds and fills the room: five spiral
  arms and a ring of slow shots every 1.4 s (`BOSS_SHOTS.hell`). Once per fight. No shot seeks.
- **The second level's boss (floor 6)** shakes the tower every 30 seconds from its second phase (`BOSS_SHOTS.quake`).
- **Bombers** (`BOMBER`, `ENEMIES.bomber`): red, faster than every other ordinary enemy, run in, swell for 0.7 s and
  blow up in a 2.3 m circle. Killed first, they only pop. They come with the other extra enemies on every level.
- Dev command `bosshp <share>` sets the boss's health.

## As built, 25 December 2026: the Giant's Shrine, the colosseum, Giant's Hearts

- **Where.** The second floor of each level (floors 2, 5, 8) has a Giant's Shrine (`Floor.open.giant`, placed last with
  its own dice so nothing else on the map moves). Marked with a heart on the map once seen.
- **Tribute.** F at the shrine: 50 gold for every player (`GIANT.gold`), shared out as with the Summoner. The whole
  party, the fallen too, is taken to the colosseum. Optional: the lift does not need it.
- **The colosseum** is not on the floor's map: a walled circle of sand far off it (`ARENA` in `floor.ts`; `blocked`
  knows its wall). Nothing on the floor chases anyone there, and no quake, Haunt or Voidnapper starts while anyone is in it.
  Teleport-to-lift does not work from it.
- **The Giant** (`ENEMIES.giant`) is a boss with its own name, three phases, mechanics and a ranged attack (a ring of
  rocks, then three at you). It never uses attacks that need the map (pools, summons).
- **Won.** A Giant's Heart for every player lies on the sand; walking over one eats it: +50% max health and mana for
  the rest of the run (`GIANT.heart`, adds up across floors, one a floor each). A portal opens in the middle: F takes
  you back to the shrine. Someone who left their heart behind can go back for it from the shrine.
- A run picked up again after a server restart mid-fight goes in again free (`giantPaid`).
- The Haunt's hit is 45 (was 30). The Voidnapper is drawn almost black.
- Dev: start option `at: "giant"`, command `giant` (skips the payment).

## As built, 25 December 2026 (2): harder Giant, royal machines of their own, the Task Master

- **The Giant** has +50% health and damage for each level of the tower after the first (`GIANT.harder`; `Enemy.hard`).
  Killing it also pays every player 100 gold (`GIANT.prize`), and anyone who has eaten a heart moves 50% faster for
  the rest of the run (`GIANT.speed`; once, it does not add up with more hearts).
- **Royal slot machine.** No longer a kind of the ordinary machine: its own machine at its own spot
  (`Floor.open.royal`, 30% of floors, own dice). A floor can have either, both or neither.
- **The Task Master** (`Floor.open.tasker`, 40% of floors, any floor; `TASK`). 60 gold a player, shared out as with
  the Summoner, once a floor. Two tests, both in the colosseum, and nobody dies in either: a player who falls is "out"
  (cannot act or be hit) until it ends.
  - **Test of Might:** waves without end. Wave n has 3 + 1.5n enemies for one player (more for a party), each 6%
    hardier than the wave before; a new kind joins every third wave (`mightKinds`). Its enemies give no gold or XP.
    When everyone is out, each player is paid 50 gold for every wave beaten and goes back with at least half health.
  - **Test of Skill** (two or more players): every player for themselves, at full health, after a 3 second wait. Each
    fighter has an unseen stand-in enemy (`Enemy.rival`) that follows them; whatever hits it hits the player for 45%
    (`TASK.pvp`), and nobody's own shots, traps or blows touch their own. Stuns last half as long. The last one standing
    wears a crown for the rest of the run (`Player.crown`); everyone goes back whole.
- The colosseum holds one thing at a time: no test while the Giant's fight is on or anyone is on the sand.
- Dev: start options `at: "royal"`, `at: "tasker"`; command `task might|skill`.

## As built, 25 December 2026 (3): more music, boss warnings in a colour for each level

- **Music** (`musicFor` in `client/tower/main.ts`, checked twice a second; tracks fade over 0.45 s). Most pressing
  first: `sorcerer` while the Mad Sorcerer lives; `boss_1..3` while a boss bar is up (the Giant too); `guardian` once
  the Tower Guardian is hurt or within 11 tiles; `bossfloor_1..3` on floors 3, 6, 9 outside the fight; otherwise the
  level's own track. `died` on the screen after the party falls. Beston supplied the nine tracks; re-encoded from
  320 kbps to VBR quality 6 (26 MB down to 8 MB).
- **Boss warnings.** A boss's own attacks (`b` on the telegraph event) are red on level 1, pink on level 2, dark
  purple on level 3 (`BOSS_TONE`). Shared, spread-out and rock warnings keep their own colours.

## As built, 25 December 2026 (4): the Collector, transmigration and the islands; furniture; ability effects

- **Wandering Collector.** In 65% of runs he is on floor 1 or 2 (`collectorFloor`), in a 7 by 5 room of his own cut
  into rock beside the map with a three-wide passage (`carveCollector`, `COLLECTOR_ROOM`). A Transmigrate Scroll costs
  80 gold and each player needs their own (`COLLECTOR`, `Player.scroll`).
- **The question.** When the first level's boss dies and every player in the run holds a scroll, all are asked
  (`World.rite`, message `rite`). All yes: scrolls are spent and `World.alt` is set (saved). One no: nothing changes.
- **Islands.** With `alt`, floors 4 to 6 use the map kind `island`: shaped by the cave maker, water where a cave has
  rock, never a dark floor, goal "hunt". `openAsFloor(seed, floor, alt)`; the floor message carries `alt`.
  Painted by `paintIsland` from Pixel_Poem's 24-pixel tiles at their own size: land is read at the middle of each
  24-pixel cell, so the drawn shore and the walkable edge can differ by up to three quarters of a tile, under the rocks.
  Trees are drawn among the players and fade when someone stands behind one. Water stops shots as walls do.
- **Furniture** (`paintDecor`): props from the same pack painted against the upper wall of the tower's own floors,
  torches on cave and crypt walls, banners in the crypt. Painted, not built: nothing blocks the way.
- **Ability effects** (`vfx`, strips in `public/tower/vfx/`, CodeManu's pack, CC BY 4.0): Crusader: Avatar, Smite,
  Aegis, Shield Bash. Monk: Resurrection, Sanctuary, Palm, Mend. Ranger: Focus Shot, Swift Dash, a trap springing.
  Wizard: Eruption, Fireball, Blink.
- Dev: start options `alt: 1`, `at: "collector"`; commands `scrolls`, `rite`.

## As built, 25 December 2026 (5): headwear, the question at the lift, island music, the guide rewritten

- **Headwear** (`Slot` "helm", `HELM` in loot.ts). Only ever Legendary or Mythic. 22 Legendaries moved to it from
  the other three slots, all with powers that stand on their own (none names an ability or the basic attack), so a
  helm cannot clash with what is worn elsewhere. A Legendary made for another slot comes as headwear 22% of the time
  (`HELM.share`), unless the caller needs that very slot (`plain`). Each has a picture (`HELM.shape`, `HELM_ICON`).
  The gear page lays what you wear out as headwear on top, armour under it, offhand and weapon at its sides.
- **Drop rates, a little lower.** Legendary odds from chests 3/5/6/8% to 2.6/4.4/5.3/7%; bosses 55% to 50%
  (herald 85% to 80%); boss Mythic 25% to 22% (herald 50% to 45%); `MYTHIC_CHANCE` 0.15 to 0.13.
- **The transmigrate question** is put when everyone stands on the lift of the first level's last floor, not when the
  boss dies. The lift waits for the answer. Stepping off withdraws it; a "no" is final for the floor (`riteDone`).
- **Island music:** `island_1..3` for floors 4 to 6 and `island_boss` for a boss fight there.
- **Words.** The how-to-play guide is rewritten for the game as it is. Quest lines, the herald key's lines and two
  Legendaries no longer speak of rooms. Last Stand Helm works once a floor; the Crown of Momentum gains a step for
  every 8 kills by the party without its wearer being hit (`MOMENTUM_KILLS`) on the open floors.
