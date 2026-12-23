# Tower Raid: the Level 1 build

A co-op action game for one to four players, keyboard and mouse. This build is step 3 of the
plan in the design document: all four classes, the five floors of the Goblin Keep, a shop at the
entrance, a peddler on floor 3, and a generated boss on floor 5. It also has the first part of
step 4: every fight room pays a reward, with gear, Lesser Blessings and thirteen plain Legendaries.

## How a run goes

1. Open a room, send friends the link, and each pick a class. Anyone in the room can start.
2. Everyone starts with 60 gold. The gatekeeper's stall in the first room sells potions.
3. Each floor is six or seven rooms joined by corridors. Rooms you have not seen are dark.
4. Step into a fight room and its doors shut. Friends still outside are pulled in to the door.
5. Enemies arrive through portals, in two waves. The doors open when the last one falls, the
   open doorways glow, and every player is paid what the door promised.
6. Find the lift. It leaves when everyone still standing is on it.
7. Floor 3 has a peddler. Floor 5 has the boss; the reward room and the last lift are behind it.
8. The run is won when the lift leaves floor 5, and lost when everyone is down at once.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim |
| Left mouse (hold) | Basic attack |
| Right mouse, Q, E | Abilities |
| R | Ultimate |
| Space | Dodge roll: 3 s |
| 1, 2 | Health potion, mana potion |
| F | Open a chest, trade with a shopkeeper |
| C | Choose a waiting reward |
| I | Your gear and Lesser Blessings |
| Tab | Map |
| M | Sound on or off |
| Esc | Menu: sound, leave to the main menu, end the run for everyone |

## Classes

| Class | Left mouse | Right mouse | Q | E | R |
| --- | --- | --- | --- | --- | --- |
| Crusader | Sword | Shield Bash | Aegis | Smite | Justice Avatar |
| Monk | Quarterstaff | Sanctuary | Mend | Cleansing Palm | Resurrection |
| Ranger | Bow | Venom Arrow | Swift Dash | Spike Traps | Focus Shot (hold, then release) |
| Wizard | Icicle | Flame Thrower (hold) | Zip Zap (hold) | Blink | Eruption |

What each ability does is shown when you hover over it in the game, and is written next to its
numbers at the top of `src/tower/sim.ts`.

## Rewards and gear

- **Every fight room pays.** A badge on the doorway and on the map shows what: a sword for gear,
  a blue diamond for a Lesser Blessing, a coin for gold and a potion, a question mark for a mystery.
- **Each player has their own reward.** Gear and Lesser Blessings are a choice of three cards, or gold
  instead. Press C to choose, any time you are not in a fight. Nothing pauses and nothing is timed.
- **Gear** has three slots: weapon, offhand, armour. Common gear has its slot's base bonus, Magic
  adds one or two rolled bonuses, Rare three. A piece you replace is sold for a little gold.
- **Lesser Blessings** last the run and need no slot. You hold six at most.
- **Legendaries.** Level 1 has thirteen plain ones: a big number or one simple rule. Everyone is
  offered one on their first gear reward of floor 2.
- **No floor goes without gear**, the first fight of a run always pays gear, a lesser chest holds
  a gear choice of Magic or better, and a boss pays a choice of Rare or better.
- **Cooldown recovery** from all sources stops at 40%.

The items, Lesser Blessings and chances live in `src/tower/loot.ts`.

## Rules

- **Warnings.** Goblins, orcs, shamans and bosses show a red shape on the floor that fills up and
  then lands. Be outside it when it is full. Nothing can hit you during a roll.
- **Touch.** Slimes and sluglings show no warning: they hurt by running into you, then back off
  for a moment. A slime's touch also poisons for 4 seconds. The Monk's palm cures poison.
- **Mana** comes back at 1.2 a second, plus 4 for each basic attack that lands. Held spells drain
  it every second and stop when it runs out.
- **Ailments on enemies.** Poison stacks and slows. Bleed is tripled while the enemy moves or
  attacks. Burn lasts 3 seconds. The fifth chill freezes for 2 seconds. Shock makes an enemy
  take 15% more damage from everyone.
- **Gold** is your own. Every kill pays every player; chests and the boss pay more.
- **Shops.** The entrance stall sells health potions (25) and mana potions (20). The peddler sells
  health potions (30), mana potions (25) and a Phoenix Feather (120), which gets you up once.
  You carry at most three potions of each kind.
- **Bosses** are built from a body (a slow brute, a fast warlord or a teleporting hexer) and three
  of that body's attacks. One attack from the start, a second under two-thirds health, a third
  and more speed under one-third. A boss roars, untouchable, at each change. It cannot be
  stunned, pushed or frozen (ten chills stagger it for a second).
- **Going down.** With friends, a player at no health is downed for up to 15 seconds; a friend
  standing next to them for 2.5 seconds revives them. Otherwise they return at the next floor.
  Second chances are used in this order: a Phoenix Feather, the Monk's own once-per-run revive,
  the free revive for playing alone.
- **More players** means more enemies with a little more health each, and a boss with much more.
  Enemy damage never grows with the party.
- **Each floor** gives enemies 12% more health and 7% more damage, and bigger waves.
- **Dropping out.** A player whose connection drops stands frozen and untouchable for two minutes
  and can come back with the same link.
- **Leaving.** The Esc menu does not pause the fight. Leaving to the main menu gives up your
  place; friends fight on with fewer enemies in the next wave. Anyone can end the run for everyone.

The numbers live at the top of `src/tower/sim.ts`.

## Chests, shops and tougher rooms (22 December 2026)

- **Reward chests are scarce.** A cleared fight room only sometimes leaves a chest. Each floor has one gear chest
  (from floor 2 a champion guards it), a Lesser Blessing chest on about 6 floors in 10, and a mystery chest on about 1 in 4.
  Other fight rooms pay gold from kills only. `planFloor` in `src/tower/loot.ts` decides this from the floor's seed.
- **Chests replace the C key.** The chest appears in the middle of the room when the fight ends. Each player opens it
  with F and gets their own pick of three. F at the chest opens an unfinished pick again.
- **Chest colours** (`CHEST_COLOUR`): brown = small gold chest, blue = gear, purple = Lesser Blessing, green = mystery,
  red = champion, gold = boss. The boss chest is bigger and glows until you open it.
- **Shops sell gear.** The gatekeeper sells 2 pieces (Common or Magic); the peddler sells 3 (Magic, Rare, rarely
  Legendary). Prices rise 10% per floor. Each player has their own stock, made for their class.
- **Weapons change what you hold.** Each class has one weapon sprite per rarity (`WEAPON_LOOKS`).
- **Elites and champions.** Elites have a gold ring, more health, and one trait (swift, shielded, molten, splitting).
  A champion is a much bigger elite with two traits and an escort.
- **Room modifiers** (from floor 2, about half the plain fight rooms): Frenzy, Swarm, Stampede, Vanguard,
  Third Wave, Volatile. The door and map show a red spark; the name shows when the doors lock.

## Forks, shrines, the forge and twelve more room modifiers (22 December 2026)

- **Forks.** From floor 2, about half the floors that have room for it get a fork: two dead-end fight rooms off the same
  room, each promising a different chest. Walking into one seals the other for good (`Floor.fork`, `World.forkShut`).
- **Shrines.** About 6 in 10 of the second and fourth floors of a level have a shrine in its own dead end. Each player
  may make one offering: gold (70, rising 10% a floor) for a pick of three Lesser Blessings, or a quarter of their health for a
  pick of three pieces of gear, Magic or better. Sent as `{t:"buy", item:"shrine:gold"|"shrine:blood"}`.
- **The forge.** From floor 3 a floor's Lesser Blessing chest is sometimes an orange forge chest instead, and a fork may offer one.
  It shows one card per piece you wear: Common and Magic gear goes up a rarity and gains a bonus; Rare and Legendary
  gear is tempered once (every number up by a quarter). With nothing to improve, it holds gear instead.
- **Modifiers** (`MOD_NAME`, and `MOD_FROM` for the first floor each can appear on):
  floor 2 Caster Nest, Ambush; floor 3 Timed Rush, Spike Floor, Darkness, Bounty, Cursed Bargain; floor 4 Treasure
  Thief, Closing Ring, Hold the Circle, Portal Siege; floor 5 Ward the Crystal.
  Timed Rush and Ward the Crystal pay a mystery chest only if you succeed. A Cursed Bargain is only ever in a room off
  the main path. Enemies from rifts and from the endless waves of Hold the Circle and Ward the Crystal carry no gold.
- **Not built:** Divided Hall (needs walls that move) and Elemental Surge (damage has no elements yet).
- **Local testing only** (`DEV_TOOLS=1`): `{t:"start", floor, seed, mod, open, tough}`. `mod` gives every fight room
  that modifier; `open` clears every fight but a fork's.

## Shrine blessings, slot machines and levels (22 December 2026)

- **Gear comes only from chests and shops.** Shrines and slot machines never give gear.
- **Shrines make three offerings, different at every shrine** (`shrineOffers`): about half have a pick of Lesser Blessings
  (70 gold, rising 10% a floor); the rest are blessings, each for gold (30, rising the same way) or for 15% of your
  health. One offering per player per shrine. Sent as `{t:"buy", item:"shrine:N"}`.
- **Blessings** (`BLESSINGS`) last 5 fights: Swiftness +15% movement speed, Might +20% damage, Stoneskin 20% less
  damage taken, Vigor +25% health, Fury +25% attack speed, Clarity +60% mana regeneration, Luck +40% gold found,
  Quick Mind 15% faster cooldowns.
- **Slot machines** are in their own dead end on about 4 in 10 floors from floor 2 that have no shrine. A spin costs
  20 gold, rising 10% a floor (`{t:"buy", item:"spin"}`). `SLOT_WINS` has the chances: nothing 30%, three quarters
  of your coin back 25%, double 15%, a health potion 10%, a mana potion 8%, a blessing 7.5%, a jackpot of eight
  times the price 3%, a pick of Lesser Blessings 1.5%. On average it pays back about 70% in gold.
- **Levels.** The party shares one experience bar. A fight room is worth 10 (shared out over its enemies, whatever
  the party size), a champion's room 15, a boss 30. Level n needs 40 + 4(n-1). At each new level every player picks
  one of three cards: abilities cover 5% more ground, recharge 5% faster, or last 5% longer (basic attacks are not
  abilities). The top level is 13, so twelve picks of one kind is 60%. Expect about five levels in the first five floors.
- **Local testing only:** `{t:"start", xp, gold}` start with experience and gold.

## Keys and gambles: step 4c (22 December 2026)

- **Secret keys** (50 gold at the first shop, 55 at the peddler, carry 3). A teal **secret chest** stands in the reward
  room behind about half the bosses (always after a herald) and beside the small chest on about a quarter of other
  floors. A key opens it for gold and a pick of Rare gear or better.
- **Chaos orbs** (same prices, carry 3). Press G at an unopened blue gear chest, a champion's chest or your boss chest
  (`{t:"orb"}`). `CHAOS` has the odds: Dust 25% (the chest is empty), Ascend 35% (one rarity better), Bounty 20%
  (a second pick, Rare or better, and more gold), Chaos-touched 12% (a strong bonus and a drawback on every piece),
  Jackpot 8% (all Legendary, bonuses at their strongest).
- **Herald keys** (100 gold, peddler only, carry 1). Press G at either end of the corridor to the boss, before the
  fight (`{t:"herald"}`). The herald has 60% more health, a fourth attack and 15% less rest between attacks. Its boss
  chest gives two picks each, each with an even chance of being all Legendary; a secret chest is certain; the results
  screen says "Herald slain". It is worth 45 experience, not 30.
- **Gear for a friend.** With more than one player, the gear screen (I) has "Put down for a friend" under each piece
  (`{t:"drop", slot}`). Anyone takes it with F; what they wore in that slot is left in its place. Not during a fight.
  Dropped gear stays on its floor and is saved with the run.
- **Local testing only:** `{t:"start", kit:1}` starts with 3 keys, 3 orbs and a herald key; `boss:1` now starts
  outside the boss's door (use with `open:1`).

## Legendaries proper: step 4d, first part (22 December 2026)

- **49 Legendaries** in `LEGENDS` (`src/tower/loot.ts`): the 13 from before and 36 new. Some are for one class
  (`cls`) and only turn up for that class. Each has a rule (`power`) or big numbers (`stats`), and a tag.
- **Charges.** A Legendary with the power `charge:<ability>` gives that ability a second charge (Shield Bash, Blink).
  Charges come back one at a time, each after the ability's cooldown, with half a second between uses. The ability
  bar shows `×2`, `×1`, `×0`.
- **Projectile behaviours**, for arrows and icicles only: go through (`pierce`), bounce off walls, jump to another
  enemy within 6 m (`chain`), split into three at 40% each, and fly back for 60%. One thing per hit, in the order
  split, go through, jump. A bounce, jump, split or return makes a new projectile, sent to browsers as a `pj` event
  with `c: 1`.
- **Tags.** Frost, Venom, Holy, Storm, Iron, Ember, Fortune (`TAGS`). Two worn Legendaries of one tag give a small
  bonus, three a large one. Cards show the tag as their last line; the gear screen shows a set bonus that is active.
- **Caps** (`CAPS`): 12 projectiles alive per cast; healing over time 8% of health a second (potions and Mend are
  not capped); shields at half of health; cooldown recovery from gear 40% (as before).
- **Shields.** Overflowing Grace turns Mend's wasted healing into a shield (up to 30% of health). A shield soaks
  damage before health and is lost at the next floor.
- **Not built yet:** the ability-changing powers from the first list of 51, the wilder starred effects (homing,
  holy waves, afterimages, turrets and so on), a second charge for the roll, Sanctuary and Swift Dash.
- **Local testing only:** `{t:"start", legend:"fan,grace"}` starts wearing those Legendaries.

## Step 4d, second part, and the help window (22 December 2026)

- **117 Legendaries.** 68 more in `LEGENDS`, most of them powers that change how one ability works: 14 for any
  class, 17 Crusader, 12 Monk, 12 Ranger, 13 Wizard. The numbers are in `POWER`.
- **New building blocks in the fight:** `blast` (hurt everything in a circle), `wave` (a short projectile that goes
  through enemies; kind `wave`), a thrown shield (kind `shield`), `pull`, zones that follow their owner (`follow`,
  sent as `f` on the zone event) or crawl toward the nearest enemy (`crawl`, with `zmove` events), and lightning
  drawn from an `arc` event.
- **Second charges** for the roll (Cat's Grace), Sanctuary (Twin Shrine) and Swift Dash (Twin Feathers).
- **Left out, with the reason:** Taunting Oath, Twin Purge, Purge Blast, Rebound, Elemental Harmony and Smite's
  healing mark need things the fight does not track (which enemy hit you, ailments, elements). Homing arrows, trap
  turrets, Aegis reflecting shots, Blink swapping places, coins that orbit, Chi, Pogo Staff, holding two spells at
  once, and aiming Zip Zap at friends need new systems. Ward of Kings, Crusade, Stillwater, Ricochet and Shatter
  were already in under other names.
- **How to play.** A window opened from the lobby and from the Esc menu: a page for each class (every ability with
  how it is aimed, its cost and cooldown) and a page for chests, shops, keys, orbs, heralds and the rest. The text
  is `HOW` and `GUIDE` in `client/tower/main.ts`.
- **Sigils are now called Lesser Blessings** everywhere a player reads. In the code they are still `sigil`.
- **The first shop sells no gear.** Gear in shops starts at the peddler on floor 3.

## Enchantments, quicker elites, the last fifteen Legendaries and the story (22 December 2026)

- **Shrine buffs are called enchantments** where a player reads them. In the code they are still `bless`.
- **Elites wind up faster:** an elite's or champion's attack warning lasts 70% as long (`ELITE.warn`).
- **132 Legendaries.** The fifteen left out before are in. To build them, `hurt` now knows which enemy struck
  (Taunting Oath, Mirror Dome), enemies remember frost, fire and lightning hits (Elemental Harmony), arrows can
  turn in flight (`pjv` events), traps can shoot, and two held spells can run at once (channel code 3).
  Reinterpreted, since the fight has only one ailment (poison): Twin Purge cures twice as far and shields those
  cured; Rebound triggers on any attack dodged with a roll; Mirror Dome returns the damage of an attack that lands
  on the dome; Orbiting Hoard's coins come from kills.
- **The story.** A run that has just begun opens with four lines (`LORE` in `client/tower/main.ts`). Any key or
  click moves on; Skip or Esc ends it.

## Levels 2 and 3: step 5, first part (22 December 2026)

- **The tower is 15 floors** (`LAST_FLOOR`): the Goblin Keep (1 to 5), the Restless Crypt (6 to 10) and the Ember
  Crown (11 to 15), each with a boss on its fifth floor. A run is won at the top of floor 15.
- **Each level has its own enemies** (`LEVEL_FOES`), one for each job in a wave: a lunger, a charger, a caster, a
  big and a small one that hurt by touch. Crypt: skeleton, hollow, necromancer, frost zombie, tiny zombie. Crown:
  wogol, chort, cultist, magma blob, emberling. Later ones are a little quicker and warn for less time, never under
  0.65 seconds. Health and damage also grow 12% and 7% a floor, as before. Level 3 fights have three waves.
- **Each level has its own bosses:** Gravelord and Lich in the crypt, Archdemon and Pyrelord in the crown. They are
  built from the same attack parts as Level 1's, in a different order, with their own names.
- **How an enemy fights** is now set by `ai` ("lunge" or "charge"; none means caster) and `blinks` in `ENEMIES`,
  not by its name, so a new enemy is one line plus one line of art in `ENEMY_ART` (same order as `ENEMY_TYPES`).
- **Legendaries are held back by level** (`legendLevel`): 43 on Level 1, 74 more from Level 2, the last 15 on Level 3.
- **Look:** the same tiles with a blue wash in the crypt and a red one in the crown. The level's name shows on its
  first floor. The shared experience bar now reads "Party level" so it is not mistaken for the tower's level.
- **Still to do in step 5:** Mythics, challenge rooms, hidden rooms, par times, seeds you can share, level music
  and fuller sound. Nobody has played Levels 2 and 3 through; their numbers are untested.

## Chests that give all they hold, fanfare, and the rest of step 5 (22 December 2026)

**Chests.** A gear chest no longer offers one of three. It holds one piece (60%), two (33%) or three
(7%), each for a different slot and each rolled by itself, and all of it is the player's: wear a
piece (what was worn is scrapped for gold), scrap it, or scrap the lot (`lootCount`, `lootCards`,
`Pending.all`). A champion's, a boss's and a Challenge Room's chest hold two or three; a secret and a
hidden chest hold two. The message is `{t:"pick", id, i, sell}`. Choosing one of several is kept for
what is a real choice: Lesser Blessings, the forge, level-ups and the Herald's Vault. A chaos orb's
Bounty now adds one piece to the chest. Gear odds also start two steps better on each later level.

**The reward window.** Each card has a ribbon in its rarity's colour with the slot's picture, its
numbers with a green or red mark against what is worn (and a struck-out line for a number that would
be lost), each power in its own box, the set line, and what it replaces. The header names the chest
and wears its colour. Cards deal in once per reward.

**Fanfare.** A Legendary in a chest plays a bell and a rising run of notes (made in the browser, no
file), flashes and shakes the screen, lights a beam where the player stands, bursts sparks, shows
"Legendary!" with the item's name, and then its card lands last, glowing, with slow rays behind it.
Friends see a line saying who found what. A Mythic's is purple, lower and longer.

**Mythics.** On Level 3, a Legendary has a 15% chance (`MYTHIC_CHANCE`) of being a Mythic: it also
carries the power and numbers of a second Legendary for the same slot (`Item.legend2`). Beating a
herald on Level 3 opens the Herald's Vault: three Mythics, one for each slot, choose one.

**Challenge Room** (modifier, from floor 3, only in a room off the main path): three waves, each led
by an elite, for a chest of two or three pieces, Rare or better.

**Hidden rooms.** About a third of floors from the second up (`HIDDEN_CHANCE`) have a dead-end room
behind a cracked wall at the end of a passage. F at the wall breaks it for everyone; the chest inside
gives each player gold and two pieces of Rare gear or better. It has its own dice, so adding it
changed no existing floor. It is not on the map until the wall is broken.

**Par time.** Each floor has a par (`PAR`: 45 s, plus 40 s a fight and 80 s for a boss), shown beside
the floor number. Finishing under it pays everyone 15 gold plus 3 a floor. The results show how many
floors beat par.

**Seeds.** Anyone can type a seed in the lobby (a number, or words, which are turned into a number);
the same seed builds the same floors, rooms and chest plan. The seed is shown in the menu and on the
results.

**Sound.** Each level has its own music (two more Deck Dungeon tracks: `silent_reach` for the Crypt,
`hollow_vale` for the Ember Crown). New effects from the Kenney packs: coins, a door, a bell, a page,
a click and breaking stone.

Checked: 186 tests pass; in a browser, a cracked wall was broken, the hidden chest opened with a
Legendary inside (fanfare seen), one piece worn and one scrapped, and the level-up, pick-one and
Challenge Room screens looked at. Not checked: the music by ear, a Mythic found in real play, the
vault after a real herald fight, and every number above, which are first guesses.

## Quests and boss mechanics (22 December 2026)

**Quest rooms.** A floor from the second up may have a quest giver in a dead-end room (always tried
on the second and fourth floor of a level, otherwise half the time; `QUEST` in `src/tower/quests.ts`
holds every number and all the words). A green `!` marks it on the map. F opens the giver's window;
the message is `{t:"quest"}`, which does the one thing being asked. Which quest it is is chosen when
the party is known (`chooseQuest`), never the same new quest twice running.

- **Wounded Healer:** wants health potions, two plus one for each player, given one at a time by
  anyone. Pays each player one piece of Rare gear or better.
- **Escort** (Lost Squire, Lost Child or Lone Climber; not on a boss's floor): follows the nearest
  player. When a fight starts they come in with you, walk to the middle and sit; four in ten of the
  enemies that hurt by touch go for them and bite. 160 health (more with more players), mending 20
  after each fight. Brought within reach of the lift alive: gold and a piece of Rare gear or better
  each. If they die the quest fails.
- **Solo Adventurer** (Levels 1 and 2): asks for gold three times, for a weapon, an offhand and
  armour. On a higher level the next quest room holds them again: half the time alive, with a
  Legendary for each player; half the time dying, with nothing.
- **Tower Hunter:** wants three tusks. Elites and champions killed after taking the hunt drop one
  each. Every quest room after that holds the hunter until he is paid: a Ranger gets a Legendary bow,
  everyone else gold.
- **Old Monk's test of faith** (only with a Monk in the party): nobody drinks a health potion for two
  floors. Pass, and every Monk's abilities hit 25% harder for the rest of the run; the others get gold.

A list down the left of the screen shows what the party is in the middle of.

**Bosses.** Warnings are shorter (slam 1.1 to 0.8 s, sweep 0.9 to 0.65, charge 0.8 to 0.6, circles
1.1 to 0.8, pools 0.9 to 0.7) and the rests between attacks are shorter (2.4/1.9/1.5 s to
1.9/1.5/1.1). Every third attack is now a mechanic, named across the screen:

- **Crossfire:** four lines out from the boss, then four more through the gaps. Dodge twice.
- **Cataclysm** (from phase 2): a blast 10 m wide around the boss, twice a slam's damage. Get away.
- **Shared Doom** (two players or more): a blue circle follows one player; its damage is split between
  everyone inside. Bundle up.
- **Chain Spark** (two players or more, from phase 2): a purple circle follows every player and only
  hurts when two or more are inside. Spread out.

Checked: 189 tests pass; in a browser every quest giver was talked to and each quest begun, an escort
followed the player, and Crossfire was seen in a boss fight. Not checked on screen: Shared Doom and
Chain Spark (they need two players), a full escort to the lift, and the two return visits. Every
number is a first guess.

## Backpack, barrels, room shapes and fixes (22 December 2026)

**Backpack.** Six slots (`BAG_SLOTS`) for gear that is not worn. From a chest a piece can be worn,
kept or scrapped. Putting on something new (from a chest, a shop or the backpack) sends the old piece
to the backpack; if it is full the old piece is scrapped. In the gear window (I) a kept piece can be
worn (it swaps with what is worn), scrapped, or put down for a friend. Messages: `{t:"pick", …, keep}`
and `{t:"bag", i, a}`. The forge still remakes the worn piece in place.

**Room shapes.** Four in ten fight rooms are as before (no pillars, two or four). The rest are a
grid of six pillars, a ring of eight, a round room (a stair of blocks in each corner) or a room with
choke points (two walls with a gap across the middle). Shapes are built from the same 2 x 2 blocks
as pillars, never touch the middle or a doorway, and are dropped if any open tile would be cut off.
Each room has its own dice, so corridors and room sizes on existing seeds did not change.

**Barrels** (`BARREL`): six in ten fight rooms have two to four; about a third are frost barrels.
Any hit sets one off. Powder: 40 damage (growing with the floor) to enemies and 14 to players within
2.8 m. Frost: enemies frozen 3 s, players slowed to a fifth of their speed for 1.6 s (a roll avoids
it). A blast sets off barrels in reach, and so does an enemy's circle attack. Barrels sit in the
enemy list so every attack can hit them, but are not counted as enemies, are never targeted by
homing shots, and are cleared away when the room is won.

**Slowing enemies** (`SLOWED`): a shaman's blast, a frost zombie's touch and a magma blob's touch
leave a player at 60% speed for 2 s. A dashed blue ring at the feet shows it.

**Fixes.** The how-to-play screen explains each ability once. The pointer in the game is a large gold
ring with a dot. Cards show a weapon's own picture. Flame Thrower, Zip Zap and Blink had no sound and
now do (made in the browser); Icicle has a glass sound of its own.

Checked: 193 tests pass; in a browser a piece was kept in the backpack and swapped in, a round room
and frost barrels were seen, and a slow was seen on the player. Not checked: the new sounds by ear,
a barrel going off on screen, and the choke-point room on screen.

## Harder hits, quick enemies and a pass on feel (22 December 2026)

**Sound audit, every class.** Each ability was checked for a sound on the caster's own screen.
Missing: the Ranger's Spike Traps (now a click when set and a snap when sprung). Venom Arrow shared
the Bow's sound and now has its own. The Crusader's and the Monk's abilities all had sounds. (The
Wizard's were fixed in the pass before.)

**Quick enemies** (`QUICK`): on every floor, one in five of the enemies that wind up an attack
(lungers, chargers, casters; never elites, champions, bosses or touch enemies) is a quick one. Its
warning is 60% of the usual, never under 0.4 s, and it walks 15% faster. It is washed yellow with a
» over its head. They use their own dice, so fights on existing seeds are otherwise unchanged.

**Damage** (`DMG_ALL` 1.3): every enemy and boss hit is 30% harder. One number to turn.

**The story** has a page of its own: opaque, the whole text on one page, opened when a climb begins
and from the title screen ("Read the story") and the menu. The old overlay's background was not
being drawn, so the story sat on top of the game.

**Feel.**
- Zip Zap is drawn as a zigzag with sharp corners that jumps to a new path 18 times a second, with
  short forks and a burst where it lands.
- An enemy that is hit flashes white for a tenth of a second. Poisoned, bleeding, burning and chilled
  enemies carry a light wash of green, red, orange or blue over the body; with several, the colours
  take turns.
- The Crusader's sword shoves what it hits back 0.3 m (`SWING_PUSH`); bosses and rifts do not move.
- Arrows, icicles and Focus Shots land with sparks, a ring and a puff in the shot's colour.

**Weapon looks.** A weapon's look is now "picture|rarity|style", where style is a number made from
its name. Magic and better weapons have their colours turned to one of seven hues; Rare and Legendary
ones glow at the tip (a Legendary's glow pulses and throws sparks); a staff also gets one of three
crystals (diamond, ringed orb, star). The same item always looks the same, for everyone. Cards show
the turned colours too.

Checked: 196 tests pass; in a browser the story page, six staff styles side by side, a choke-point
room and barrels were seen. Not checked closely on screen: the white flash and status washes (the
shots were too crowded to tell), the lightning at full length, and any sound by ear.

## Stuns, roots, silences, bleeds; slot odds; set wording (22 December 2026)

**What a hit can leave behind** (`AIL`; lengths are for an ordinary enemy, an elite and a boss):
- **Stun** (0.7 / 0.9 / 1.2 s): no moving, rolling or abilities. No second stun for 3 s after one ends.
- **Root** (1.5 / 1.8 / 2.2 s): no walking or rolling; attacks still work.
- **Silence** (2 / 2.5 / 3 s): only the basic attack works; a held spell is cut short.
- **Bleed** (3 / 4 / 5 s): 2 damage a second, growing with the floor.

A hit that is dodged or blocked by invulnerability leaves nothing. The Monk's Cleansing Palm removes
root, silence, bleed and slow as well as poison.

**Who does it.** Chargers (orc, hollow, chort) stun. Skeletons and wogols make you bleed. Necromancers
silence. Cultists root. Four new elite traits (stunning, snaring, hexing, rending) put the same
effects on any elite or champion, for longer. Bosses: the sweep now bleeds, and three new mechanics
join the every-third-attack list: Stunning Roar (a ring round the boss), Grasping Chains (a circle
under each player) and, for the caster bosses, Silencing Hex (a wide cone).

On screen: stars over a stunned player, a chain at a rooted player's feet, a crossed mark for
silence, red drops for a bleed, the word over their head when it lands, and greyed ability slots.

**Slot machine.** Three of a kind now comes up on 28 spins in 100 (was 45): nothing 50%, two coins
22%, then double gold 10%, health potion 6%, mana potion 5%, enchantment 4.5%, jackpot 1.7%, Lesser
Blessing 0.8%.

**Sets.** "Storm: wear two for…" confused players. A Legendary's card now has a box: the set's name,
"A bonus for wearing Storm pieces together", what 2 pieces give, what 3 give, and "With this on you
would wear 2 of 3", with the step you would reach marked green.

Checked: 199 tests pass; the set box was looked at in a browser. Not checked on screen: the four
effects on a player and the three new boss mechanics.

## Twists from floor 1, the end screen and ghosts (22 December 2026)

**Room modifiers start on floor 1** (`MOD_FROM`, `MOD_CHANCE`). The first fight of a run is always
plain; after it, 35% of floor 1's fights have a twist (50% on later floors, as before). From floor 1:
Frenzy, Swarm Tide, Stampede, Third Wave, Volatile, Caster Nest, Ambush, Spike Floor, Darkness, Timed
Rush and Bounty. From floor 2: Elite Vanguard, Cursed Bargain, Treasure Thief, Ring, Hold. Portal
Siege and Challenge Room from 3, Ward from 4.

**The end of a run has a screen of its own**: "You died" (alone) or "The party fell", or "The tower
is yours" for a win, with the floor reached, the time, each player's numbers, and "Try again" (to
the lobby) or "Main menu". A run that was called off still goes straight to the lobby.

**Ghosts.** A player who has died is drawn where they fell as a grey, see-through, hovering ghost
with their name, until the next floor brings them back. They were not drawn at all before.

Checked: 200 tests pass; the "You died" screen was seen in a browser. Not checked on screen: a ghost
(it needs two players) and the win screen.

## Armour, kinds of damage, doughnut rooms, a stronger chill (22 December 2026)

**Icicle.** A chilled enemy now moves 35% slower (was 20%) for 2 s, so the Wizard slows things down
for the whole party.

**Armour** is now a gear stat (flat). Each class keeps its own (Crusader 40, Monk 20, Ranger 10,
Wizard 5) and gear adds to it: every piece of body armour carries armour (12/20/28 by tier for a
Crusader), a Crusader's shield carries 6/10/14, and the "Sturdy" affix adds 8/14/20 on body armour
or an offhand. Other classes get a share of those numbers (`ARMOUR_SHARE`: Monk 60%, Ranger 45%,
Wizard 30%). The formula is unchanged: a hit is cut by armour / (armour + 100 + 15 x floor), so a
Crusader on floor 1 stops about a quarter and gear moves that a few points. Shield Bash, which hits
for part of your armour, grows with it. The gear window shows your armour and the share it stops.

**Kinds of damage.** Six new gear stats, each raising one kind: physical (every plain hit: swords,
staffs, arrows, fists), bleed, poison, cold, fire and lightning. They roll on weapons and offhands
and only for classes that deal that kind: Wizard cold, fire, lightning; Ranger physical, poison,
bleed; Crusader and Monk physical. They work off the colour each hit already carried, so every
source of that kind counts, Legendary effects included.

**Doughnut rooms.** About one fight room in seven has one big block in its middle, so the fight goes
round it. Each room now has a `focus`, its middle for play (chest, crystal, escort's seat); in a
doughnut it is in the lane below the block. Twists that need an open middle (ring, circle, crystal,
portals, spikes) are left out of doughnut rooms. Touching blocks are now painted as one mass of
stone, which also tidies round rooms and choke walls. Shape odds: plain 35%, grid 12%, ring 12%,
round 13%, choke 13%, doughnut 15%.

Checked: 203 tests pass; a doughnut room was seen in a browser. Not checked on screen: an item with
the new stats on a card, and the armour line with gear on.

## Blade damage, robe armour, and the polish list (22 December 2026)

**Corrections.** Armour from gear now follows what the piece is made of (`ARMOUR_SHARE`): a
Crusader's mail in full, a Ranger's jerkin half, a Monk's robes a quarter, a Wizard's mantle about an
eighth (1 to 3 armour). **Blade** is its own kind of damage: the Crusader's sword swing and Smite.
Physical is now staffs, arrows, fists and the shield bash. Damage kinds are lines on items ("+16%
fire damage"), rolled only on gear for a class that deals that kind.

**The polish list.**
1. Elites and champions show their traits over their heads (Swift, Hexing…).
2. A two-player session was run in a browser: Shared Doom appeared and read correctly.
3. A first balance guard, not a full pass: no enemy blow takes more than 60% of a player's full
   health (`HIT_CAP`), so nothing kills from full in one hit (a late-floor Cataclysm did). Alone,
   stuns, roots, silences and bleeds last 30% less.
4. Offhands and armour have pictures on cards, one shape per class, coloured by the item. In the
   world a player's offhand shows on the other arm (shield, beads, quiver, tome) and Magic or better
   armour dyes the outfit slightly; Rare and Legendary offhands glow. Looks for all three slots are
   sent to everyone.
5. The menu has sliders for effects and music, remembered on that computer.
6. Stunned, Rooted, Silenced, Bleeding and Slowed show above the ability bar with the time left.
7. Quests: a **fetch quest** (a merchant's strongbox in the deepest fight room: clear it, pick it up,
   bring it back) and a **trial for each class** besides the Monk's test of faith. Knight-Captain's
   oath (Crusader): nobody goes down before the floor after next; +15 armour. Old Fletcher's wager
   (Ranger): beat par on the next floor; +15% physical damage. Alchemist's errand (Wizard): set off
   five barrels; +12% cold, fire and lightning. Other classes in the party get gold. One trial at a
   time, each offered once.

Checked: 207 tests pass; in a browser, Shared Doom with two players, a shield in a Crusader's hand,
the oath being taken, and the volume sliders. Not checked on screen: a ghost, Chain Spark, the fetch
quest, the Ranger's and Wizard's trials, the effect timers and the elite name tags.

## The two balance guards are removed (22 December 2026)

At Beston's call, to keep the game hard: the 60% cap on a single enemy blow is gone (a heavy hit can
kill from full again), and stuns, roots, silences and bleeds last as long alone as in a party.

## Crippling traps, dearer supplies (22 December 2026)

**Cripple** (`CRIPPLE`): an enemy that springs a Ranger's Spike Trap or stands in Swift Dash's
caltrops moves at 45% of its speed for 2 s (refreshed while it stays in the caltrops). Bosses are
not crippled. A crippled enemy shows a snare at its feet and a grey wash.

**Prices** (`SHOP`): health potion 25 to 40 gold (peddler 30 to 48), mana potion 20 to 32 (25 to
40), secret key and chaos orb 50 to 80 (55 to 90), herald key 100 to 150. The Phoenix Feather stays
at 120.

Checked: 208 tests pass. Not looked at in a browser.

## Spells cost more mana (22 December 2026)

Every ability that costs mana costs about a quarter more: Shield Bash 20 to 25, Aegis 40 to 50,
Smite 30 to 40, Sanctuary 30 to 40, Mend 35 to 45, Cleansing Palm 15 to 20, Venom Arrow 20 to 25,
Swift Dash 15 to 20, Spike Traps 25 to 30, Focus Shot 40 to 50, Blink 20 to 25, Eruption 50 to 65.
The held spells drain faster: Flame Thrower 8 to 10 a second, Zip Zap 6 to 8. Basic attacks stay
free, and Justice Avatar and Resurrection still cost no mana (they are held back by their long
cooldowns). Mana pools, the 1.2 a second regeneration and the 4 mana a basic hit gives are unchanged.

## Quicker elites and bosses, a lighter Crusader (22 December 2026)

**Warnings.** Elites and champions wind up in 55% of the usual time (was 70%). Boss warnings:
slam 0.8 to 0.65 s, sweep 0.65 to 0.5, charge 0.6 to 0.45, circles 0.8 to 0.65, pools 0.7 to 0.55,
Crossfire 0.85 to 0.7 (and 0.6 between its two sets), Cataclysm 1.8 to 1.5, Shared Doom 2.4 to 2.0,
Chain Spark 2.2 to 1.8, Stunning Roar 0.9 to 0.7, Grasping Chains 0.8 to 0.65, Silencing Hex 0.9
to 0.7. An elite that is also the molten kind bursts after 0.65 s (was 0.8).

**Crusader.** Armour 40 to 28 and block chance 25% to 15%; health stays 150. On floor 1 that is
about 19% off each hit instead of 26%, before gear. Shield Bash, which hits for half his armour,
does a little less.

## Fewer potions in chests; the wrong ability bar after a rejoin (22 December 2026)

**Potions** (`POTION_LOOT`). A small chest and a gold chest used to hold a potion every time. Now
they hold one 40% of the time, and it is a health potion 35% of those times (about one chest in
seven), otherwise mana. A boss's chest always has a mana potion and has a health potion half the time.

**Bug: Crusader abilities shown to a Wizard.** A player who reloaded the page, reconnected or joined
while a run was going was sent the floor before the list of players, so the ability bar was built
for the default class (Crusader) and never rebuilt. The abilities still worked as the real class;
only the bar's pictures, names and the portrait were wrong. The server now sends who is who first,
and the browser rebuilds the bar whenever the server names a different class.

Checked: 209 tests pass. In a browser, a Wizard who reloaded mid-run showed "Sword, Shield Bash,
Aegis, Smite, Justice Avatar" on the old code and "Icicle, Flame Thrower, Zip Zap, Blink, Eruption"
on the new.

## Toughness from gear, the lift's price, shorter traps (22 December 2026)

**Crusader.** His own armour is 20 (was 28, and 40 before that) and his block chance 10% (was 15%).
What he wears now does the work: body armour gives 18/30/42 by tier (was 12/20/28), a shield
10/17/24 (was 6/10/14), and the Sturdy affix 10/18/26 (was 8/14/20). Other classes get their share
of the body armour numbers as before. Bare, a Crusader stops about 15% of a hit on floor 1; in Rare
mail with a shield, well over 30%.

**Monk.** Health 110 to 95.

**Falling.** A player who died (not one who joined late or lost their connection) no longer comes
back free at the next floor. The lift charges 60 gold plus 10 a floor (`REVIVE`), from the fallen
player's purse first and then shared by the living, poorest first so that what one cannot pay passes
to the others. If the party cannot pay in full, nobody pays and that player stays a ghost for the
next floor. A Monk's Resurrection still raises a ghost for nothing. Helping a downed friend up
before they become a ghost is unchanged, as are the solo free revive and the Phoenix Feather.

**Traps.** A Spike Trap nobody steps on lasts 12 s (was 30).

Checked: 212 tests pass. Not looked at in a browser.

## An escort searches the whole floor (22 December 2026)

The one you are escorting is looking for someone (or something), so the lift only counts once every
fight room on the floor has been cleared with them alive. A room sealed by a fork is left out. Rooms
cleared before you met them count. At the lift with rooms still unsearched they say so, and how many
are left; riding up anyway loses the quest. The quest log shows rooms left, then "now take them to
the lift". The three stories were reworded to match.

Checked: 212 tests pass. Not looked at in a browser.

## Legendary weapons colour your shots and slashes (22 December 2026)

A player holding a Legendary weapon attacks in that weapon's colour (the colour of its glow, which
comes from the item's style): sword and staff slashes are drawn in it, wider, with a white edge;
arrows, icicles and Focus Shots trail it and glow, and the icicle itself takes the colour. Everyone
sees it, since weapon looks are already shared. Other rarities are unchanged.

Checked in a browser: a blue slash for a Crusader and a teal icicle and arrow trail.

## Reactions, a wider Cleansing Palm, and a game-feel pass (23 December 2026)

**Decided by Beston.** Gear stays flat from level to level: later levels grow through Legendaries, Mythics, level-ups and blessings, not bigger stat lines. Cleansing Palm cures every ailment on anyone it reaches.

**Rules (server).**

- Cleansing Palm cures poison, bleed, stun, root, slow and silence on the Monk and friends in reach, poisoned or not. Purge Blast still needs poison to throw.
- Reactions (`REACT` in `sim.ts`). Each uses up one effect already on an enemy. The check is a compare on the hit; nothing new runs in the background.
  - **Shatter:** a heavy blow (Smite, the third staff hit, a Focus Shot, a powder barrel) on a frozen enemy ends the freeze, hits 1.5 times as hard and adds one chill to enemies within 2.5 m.
  - **Short-Circuit:** cold or bleed damage on a shocked enemy ends its shock; up to 6 enemies within 3 m take 40% of the hit as lightning and are shocked for 1.5 s.
  - **Cinderpop / Rupture:** shoving a burning or bleeding enemy 1 m or more (Shield Bash, third staff hit, Cleansing Palm, knockback Legendaries) ends that burn or bleed and leaves a 1.3 m pool for 2.5 s where it stood: embers that burn, or blood that bleeds (and does not cripple). Burning wins if it has both. At most 12 such pools at once.
- New event `react` (`n`: shatter, snap, cinder, rupture). Zone events carry `v` (1 blood, 2 embers).

**Feel (browser only; no rule depends on any of it).**

- Shake is trauma-based (smooth, squared, decaying) with a directional camera kick. Hitstop of 30 to 90 ms on Smite, Shield Bash, crits near you, barrels, big boss slams, Shatter, a big hit on you and a boss's death; never twice within a quarter second. Players who ask their system for reduced motion get no hitstop and a quarter of the shake.
- Enemies rock back from a blow; players rock back when hurt, and your own frame in the corner jumps. An ability's button pops when it comes off cooldown.
- A dead enemy folds up and slides where it stood (420 ms; a boss 1.1 s) and leaves a stain that fades over 16 s (at most 70). Barrels leave scorch or frost.
- Particles: sparks, embers, dust and shards, at most 520 at once, halved past 60% of that.
- Glow: one additive pass a frame (at most 90 lights) for fire, lightning, lava, Aegis, Sanctuary pulses, burning and shocked enemies, Smite, barrels and Legendary shots and finds.
- Shots have shadows and are sorted from back to front with players, enemies, barrels and the fallen.

**Checked.** 188 Tower Raid tests pass (5 new). In a browser: fights as Crusader and Wizard, each reaction's effect, barrels, a boss's fall; 60 frames a second held with 30 hits, 3 deaths and a barrel every 50 ms. Not checked: a real four-player fight, and the reactions triggered by play (their effects were shown from injected events; the rules are covered by tests).

## Weapon styles and the armoury chest (23 December 2026)

Beston asked for Rare weapons that change the basic attack, more of them across every class, and a chest of their own.

**Weapon styles** (`ARTS` in `loot.ts`). A Rare weapon may be a kind of weapon that makes its wearer's basic attack in a different way. Four for each class, sixteen in all. `cd` multiplies the time between attacks and `dmg` each hit.

| Class | Style | What the basic attack becomes | Time between attacks | Damage |
|---|---|---|---|---|
| Crusader | Rapier | After 0.2 s, a 3 m lunge toward the cursor that hits and shoves (1.5 m) everything in its path | x1.5 | x1.3 |
| Crusader | Greatsword | A 200 degree sweep with a quarter more reach | x1.5 | x1.35 |
| Crusader | Twin Blades | Two slashes, 0.14 s apart | x1 | x0.62 each |
| Crusader | Windblade | A swing that also throws its slash 6 m, through enemies, for 70% of the swing | x1.15 | x0.8 |
| Monk | Spear | A narrow thrust with 45% more reach; every hit shoves 1.2 m | x1.2 | x1.15 |
| Monk | Whirling Staff | A full circle around the Monk, a little shorter | x1 | x0.8 |
| Monk | Twin Sticks | Faster, lighter blows | x0.7 | x0.75 |
| Monk | Maul | Every third blow is a slam 2.6 m around the Monk: 1.4 times that blow, shoves 1.5 m | x1.15 | x1 |
| Ranger | Fan Bow | Four arrows in a fan | x1.7 | x0.5 each |
| Ranger | Longbow | One heavy arrow: 40% faster and further, through one enemy | x1.9 | x2.1 |
| Ranger | Repeater | Faster, lighter shots | x0.6 | x0.62 |
| Ranger | Twin Bow | Two arrows side by side | x1.1 | x0.6 each |
| Wizard | Forked Wand | Three icicles in a fan | x1.3 | x0.5 each |
| Wizard | Glacier Staff | One icicle twice the size, a little slower in flight, 40% to freeze what it hits | x2.2 | x2.6 |
| Wizard | Needle Wand | Faster, lighter icicles | x0.6 | x0.6 |
| Wizard | Orb Staff | A slow orb that rolls through every enemy, chilling each | x1.5 | x0.85 |

- Only weapons carry styles, not offhands. Legendary weapons have their powers instead and no style, so a styled Rare against a Legendary is a real choice. A style does nothing in the hands of another class.
- Of several shots from one attack, only one gives mana when it hits.
- The shoves of the Rapier, Spear and Maul are big enough to set off Cinderpop and Rupture; the Maul's slam counts as a heavy blow for Shatter.
- Where they come from: the armoury chest (below), and one Rare weapon in four from any other chest or shop.

**The armoury chest.** Pink, larger, glowing and shedding sparks. Choose one of three Rare weapons of your class, each a different style, or take gold. The weapon you held goes to your backpack. The tower's second floor always has one; later floors have one 35% of the time. It takes the place of that floor's Lesser Blessing or forge chest when there is one, so chests stay scarce (the share of fight rooms with a chest is still under 65%).

**In the browser.** Each style has its own look: the Rapier's streak after its pause, the Greatsword's wide slow arc, a second slash, a thrown crescent, the Spear's line, the Whirling Staff's ring, a bigger icicle, a rolling orb. Your own first arrow or icicle is still drawn at once; the others of a fan come from the server a moment later. The card names the style in blue and says what it does. Help has a "Weapon styles" entry.

**Checked.** 198 Tower Raid tests pass (10 new). In a browser: every style's attack, the armoury chest and its window. Not checked: styles in a real fight with friends; the Ranger and Wizard test characters died before their fights could be watched, so their styles were looked at firing in an empty room. All numbers are first guesses.

## The rebuild on open maps begins (23 December 2026)

Beston has redirected the tower: three levels of three floors, each floor one large open map with more than one way
through (caves, a labyrinth, palace halls), in place of rooms joined by corridors. The plan, the decisions and the steps
are in `docs/OPEN_MAPS.md`.

Step 1 is in: `src/tower/maps.ts` makes the three kinds of map from a seed and checks each one; `test/maps.test.ts` holds
seven rules for them; `/tower/maps.html` shows them. **The game itself is unchanged and still plays its fifteen floors.**

## Open maps, step 2: playable as a test (23 December 2026)

Ticking "New maps (test)" in the lobby starts a nine-floor run on the open maps: roaming packs that sleep until the party
is near, elite leaders that drop chests, a map that draws itself in, and the lift at the far end. The ordinary game is
unchanged. Rules and numbers are in `docs/OPEN_MAPS.md` under "Step 2, as built".

## Open maps, step 3: goals, places, bosses (23 December 2026)

Open floors now have a goal that opens the lift (captains, levers or seals), a boss hall on floors 3, 6 and 9, a shop on
every floor, shrines and slot machines, a gate over the lift and a teleport to it (T). In both games a level-up no
longer opens by itself: press L. The line "Alone, you hit harder..." is gone. Details: `docs/OPEN_MAPS.md`, "Step 3, as built".

## The tower is nine open floors (23 December 2026)

Every new run is now the rebuilt tower: three levels of three floors on open maps, with fog and champions' vaults.
Prices, gold and gear levels follow `World.tier`. Twists, quests, forks, hidden rooms and challenge rooms are out of
play until step 5 of `docs/OPEN_MAPS.md`; their code is kept for that step. Everything in this file written before
23 December about rooms, doors and fifteen floors describes the old tower.

## Open maps, step 5: events, quests, looks (23 December 2026)

Challenge stones and circles to hold, quest givers on open floors, rock walls in the caves and a carpet in the palace.
Details and what is still missing: `docs/OPEN_MAPS.md`, "Step 5, as built".
