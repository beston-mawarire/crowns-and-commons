# Tower Raid: the test build

A co-op action game for one to four players, keyboard and mouse. This build is the first
step of the plan in the design document: it exists to find out whether fighting feels right
over a real connection. It has one class (the Crusader), three enemies and four floors.
There is no loot, shop or boss yet.

## How a run goes

1. Open a room and send friends the link. Anyone in the room can start the climb.
2. Each floor is six to nine rooms joined by corridors. Rooms you have not seen are dark.
3. Step into a fight room and its doors shut. Friends still outside are pulled in to the door.
4. Enemies arrive through portals, in two waves. The doors open when the last one falls.
5. Find the lift. It leaves when everyone still standing is on it.
6. The run is won after floor 4 and lost when everyone is down at once.

## Controls

| Key | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim |
| Left mouse (hold) | Sword swing |
| Right mouse | Shield Bash: 20 mana, 6 s |
| Q | Aegis: 40 mana, 18 s |
| E | Smite the enemy under the cursor: 30 mana, 14 s |
| R | Justice Avatar: 90 s |
| Space | Dodge roll: 3 s |
| 1 | Health potion |
| F | Open a chest |
| Tab | Map |
| M | Sound on or off |
| Esc | Menu: sound, leave to the main menu, end the run for everyone |

## Rules

- **Warnings.** Every enemy attack shows a red shape on the floor that fills up and then lands.
  Be outside it when it is full. Nothing can hit you during a roll.
- **Mana** comes back at 2 a second, plus 4 for each sword swing that lands.
- **The Crusader** has 150 health, 80 mana and 40 armour. Enemies are twice as likely to pick
  him, and he blocks a quarter of hits from the front.
- **Enemies.** The goblin runs at you and lunges. The masked orc lines you up and charges.
  The shaman keeps away and drops a blast where you stand. A stun cancels a warning.
- **Going down.** With friends, a player at no health is downed for up to 15 seconds; a friend
  standing next to them for 2.5 seconds revives them. Otherwise they return at the next floor.
  Alone, the first death is a free revive.
- **More players** means more enemies with a little more health each. Enemy damage never grows
  with the party.
- **Each floor** gives enemies 18% more health and 12% more damage.
- **Dropping out.** A player whose connection drops stands frozen and untouchable for two minutes
  and can come back with the same link.
- **Leaving.** The Esc menu does not pause the fight. Leaving to the main menu gives up your
  place; friends fight on with fewer enemies in the next wave. Anyone can end the run for everyone.

The numbers live at the top of `src/tower/sim.ts`.
