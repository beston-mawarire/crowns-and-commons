// Tower Raid: the rules of floors and fights, one test per rule.
import { describe, expect, it, vi } from "vitest";
// Some tests wear every Legendary through a whole fight: slow on the build machine.
vi.setConfig({ testTimeout: 60000 });
import { blocked, doorsInto, makeFloor, MAP_W, roomAt } from "../src/tower/floor";
import { REFORGES, REFORGE_IDS, ARTS, ART_IDS, armsCards, ELITE_TRAITS, ARMOUR_BASE, SLOT_WINS, lootCards, vaultCards, legendLevel, CAPS, LEGENDS, POWER, tagBonuses, TAGS, CARRY, CHAOS, HERALD, BLESS_FIGHTS, BLESSINGS, LEVEL_MAX, shrineOffers, slotPrice, UP_STEP, xpNeed, XP, forgeItem, HOLD_ZONE, itemLines, makeItem, MOD_FROM, planFloor, RING, SLOTS, spikePlates, WARD_SECS, WEAPON_LOOKS, type Item, type RoomMod } from "../src/tower/loot";
import { rng32 } from "../src/tower/rng";
import { QUEST } from "../src/tower/quests";
import { RANK, manaCost, ABILITY, CLASSES, ENEMIES, HP_PER_FLOOR, LAST_FLOOR, PAR, parFor, BARREL, BAG_SLOTS, SLOWED, QUICK, DMG_ALL, SWING_PUSH, AIL, CRIPPLE, POTION_LOOT, REVIVE, ROLL, SHOP, START_GOLD, LEVEL_FOES, ENEMY_TYPES, TICK, REACT, World, type ClassId, type EnemyType } from "../src/tower/sim";

/** Walk every floor tile reachable from the start. */
function reachable(f: ReturnType<typeof makeFloor>) {
  const seen = new Set<number>();
  const start = Math.floor(f.spawn.x) + Math.floor(f.spawn.y) * MAP_W;
  const queue = [start];
  seen.add(start);
  while (queue.length) {
    const i = queue.pop()!;
    for (const n of [i + 1, i - 1, i + MAP_W, i - MAP_W]) if (!seen.has(n) && !f.solid[n]) { seen.add(n); queue.push(n); }
  }
  return seen;
}

/** A world with players standing in the first fight room, doors shut, first wave out of its portals. */
function inFight(players = 1, seed = 7, classes: ClassId[] = [], floorNo = 1) {
  const w = new World(seed, floorNo, 0);
  for (let i = 0; i < players; i++) w.addPlayer("p" + i, "P" + i, classes[i] ?? "crusader");
  let ms = 0;
  const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); };
  const room = w.floor.rooms.find((r) => r.kind === "combat")!;
  const p = w.players.get("p0")!;
  // Put the first player in the middle of the room, as if they had walked there.
  const cx = room.x + room.w / 2 + 0.5, cy = room.y + room.h / 2 + 3.5;
  p.x = cx; p.y = cy;
  step(1);
  step(Math.ceil(1 / TICK) + 2);
  const say = (id: string, x: number, y: number, a = 0) => w.input(id, { x, y, a, e: w.players.get(id)!.epoch });
  return { w, step, room, p, say, now: () => ms };
}

/** Empty the room of enemies and stop more from coming, leaving the doors shut. */
function alone(w: World) {
  w.enemies.length = 0;
  w.telegraphs.length = 0;
  (w as any).waves.clear();
  (w as any).history = [];
}

// Barrels are left out of every room here, so that fights can be counted; the barrel tests put them back.
const BARREL_CHANCE = BARREL.chance;
BARREL.chance = 0;

/** One enemy that stands still, a given distance to the player's right. */
function dummy(w: World, p: { x: number; y: number }, room: number, dist = 1.2, type: EnemyType = "orc", hp = 1000) {
  const e = (w as any).spawnEnemy(type, p.x + dist, p.y, room);
  e.hp = e.maxHp = hp; e.state = "stun"; e.until = 1e9;
  (w as any).history = [];
  return e;
}

describe("floors", () => {
  it("fight rooms come in shapes: plain, a grid or ring of pillars, round, or with choke points; the middle and the doorways stay clear and every open tile can be reached", () => {
    const counts = new Map<number, number>();
    let holes = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const f = makeFloor(seed, 1 + (seed % 5));
      const seen = reachable(f);
      for (const r of f.rooms) {
        if (r.kind !== "combat") continue;
        const mine = f.pillars.filter((p) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
        counts.set(mine.length, (counts.get(mine.length) ?? 0) + 1);
        expect(blocked(f, new Set(), r.focus.x, r.focus.y)).toBe(false);
        // A doughnut has a block where its middle would be; every other room's middle is open.
        expect(blocked(f, new Set(), r.x + r.w / 2, r.y + r.h / 2)).toBe(!!r.hole);
        if (r.hole) holes++;
        for (const d of r.doors) expect(blocked(f, new Set(), d.x, d.y), `seed ${seed} door`).toBe(false);
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (!f.solid[x + y * MAP_W]) expect(seen.has(x + y * MAP_W), `seed ${seed} tile ${x},${y}`).toBe(true);
      }
    }
    // Rooms with more than four pillars are the new shapes, and there are plenty of them.
    const total = [...counts.values()].reduce((a, b) => a + b, 0), shaped = [...counts].filter(([n]) => n > 4).reduce((a, [, c]) => a + c, 0);
    expect(shaped / total).toBeGreaterThan(0.3); expect(shaped / total).toBeLessThan(0.7);
    expect(counts.size).toBeGreaterThan(5);
    expect(holes).toBeGreaterThan(20);
  });

  it("every room can be walked to from the entrance, on 200 seeds", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const f = makeFloor(seed, 1 + (seed % 5));
      const seen = reachable(f);
      for (const r of f.rooms) expect(seen.has(Math.floor(r.focus.x) + Math.floor(r.focus.y) * MAP_W), `seed ${seed} room ${r.id}`).toBe(true);
    }
  });

  it("the same seed gives the same floor", () => {
    expect(makeFloor(42, 2).rooms).toEqual(makeFloor(42, 2).rooms);
    expect(makeFloor(42, 2).rooms).not.toEqual(makeFloor(43, 2).rooms);
  });

  it("a floor has one entrance and one elevator, the elevator far from the entrance, and at least three fights", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const f = makeFloor(seed, 1);
      expect(f.rooms.filter((r) => r.kind === "entrance").length).toBe(1);
      expect(f.rooms.filter((r) => r.kind === "elevator").length).toBe(1);
      expect(f.rooms.filter((r) => r.kind === "combat").length).toBeGreaterThanOrEqual(3);
      expect(f.rooms[f.elevator.room].depth + 1).toBeGreaterThanOrEqual(Math.ceil(0.6 * f.rooms.length));
    }
  });

  it("fight rooms are big enough for four players and no room has more than three corridors", () => {
    const f = makeFloor(5, 1);
    for (const r of f.rooms) {
      if (r.kind === "combat") { expect(r.w).toBeGreaterThanOrEqual(18); expect(r.h).toBeGreaterThanOrEqual(14); }
      expect(r.links.length).toBeLessThanOrEqual(3);
    }
  });
});

describe("fight rooms", () => {
  it("walking into a fight room shuts its doors and pulls the other players in", () => {
    const { w, room } = inFight(3);
    expect(w.locked.has(room.id)).toBe(true);
    for (const p of w.players.values()) expect(roomAt(w.floor, p.x, p.y)).toBe(room.id);
    // A doorway of a shut room cannot be walked through.
    const door = w.floor.door.findIndex((d) => d === room.id);
    expect(blocked(w.floor, w.locked, (door % MAP_W) + 0.5, Math.floor(door / MAP_W) + 0.5)).toBe(true);
  });

  it("enemies arrive through portals a second after the doors shut, never at once", () => {
    const w = new World(7, 1, 0);
    const p = w.addPlayer("a", "A", "crusader");
    const room = w.floor.rooms.find((r) => r.kind === "combat")!;
    p.x = room.x + room.w / 2 + 0.5; p.y = room.y + room.h / 2 + 3.5;
    w.step(50);
    expect(w.enemies.length).toBe(0);
    expect(w.telegraphs.every((t) => t.shape === "portal")).toBe(true);
    for (let i = 2; i < 24; i++) w.step(i * 50);
    expect(w.enemies.length).toBeGreaterThanOrEqual(2);
  });

  it("every wave has an enemy that hangs back", () => {
    const { w } = inFight(1);
    expect(w.enemies.some((e) => e.type === "shaman")).toBe(true);
  });

  it("more players means more enemies, with a little more health each", () => {
    const one = inFight(1).w, four = inFight(4).w;
    expect(four.enemies.length).toBeGreaterThan(one.enemies.length * 1.4);
    expect((four as any).scaleHp("goblin")).toBe(Math.round(ENEMIES.goblin.hp * 1.45));
    expect((one as any).scaleHp("goblin")).toBe(ENEMIES.goblin.hp);
  });

  it("the doors open when the last wave is dead", () => {
    const { w, step, room, p } = inFight(1);
    for (let guard = 0; guard < 4000 && w.locked.size; guard++) {
      for (const e of [...w.enemies]) { p.ready.swing = 0; p.x = e.x - 0.5; p.y = e.y; w.cast("p0", "swing", 0, e.x, e.y, 0); }
      p.hp = p.maxHp;
      step(1);
    }
    expect(w.locked.size).toBe(0);
    expect(w.roomState[room.id]).toBe(2);
  });
});

describe("enemy attacks", () => {
  it("every enemy attack that is not a touch shows a warning for at least 0.8 seconds on Level 1", () => {
    const first = new Set<string>([...Object.values(LEVEL_FOES[0]).flat(), "imp", "rift"]);
    for (const [name, def] of Object.entries(ENEMIES)) if (first.has(name) && !def.touch && (def.dmg > 0 || def.boss)) expect(def.warn).toBeGreaterThanOrEqual(0.8);
  });

  it("a player standing in a warning when it ends is hurt; one who stepped out is not", () => {
    const run = (leave: boolean) => {
      const t = inFight(1);
      alone(t.w);
      (t.w as any).spawnEnemy("goblin", t.p.x + 1, t.p.y, t.room.id);
      for (let guard = 0; guard < 80 && !t.w.telegraphs.length; guard++) t.step(1);
      expect(t.w.telegraphs.length).toBe(1);
      for (let i = 0; i < 20; i++) { if (leave && i < 12) t.say("p0", t.p.x - 0.2, t.p.y); t.step(1); }
      return t.p.hp;
    };
    expect(run(false)).toBeLessThan(150);
    expect(run(true)).toBe(150);
  });

  it("a roll avoids a hit that lands during it, and for a moment after, to cover lag", () => {
    const { w, p } = inFight(1);
    w.roll("p0");
    (w as any).hurt(p, 50, p.x + 1, p.y);
    expect(p.hp).toBe(p.maxHp);
    for (let i = 0; i < Math.ceil((ROLL.dur + 0.2) / TICK); i++) (w as any).time += TICK;
    (w as any).hurt(p, 50, p.x + 1, p.y);
    expect(p.hp).toBeLessThan(p.maxHp);
  });

  it("the roll has a three second cooldown", () => {
    const { w, p, step } = inFight(1);
    w.roll("p0");
    const until = p.rollUntil;
    step(20);
    w.roll("p0");
    expect(p.rollUntil).toBe(until);
    step(45);
    w.roll("p0");
    expect(p.rollUntil).toBeGreaterThan(until);
  });

  it("a stunned enemy's warning is cancelled", () => {
    const { w, step, p } = inFight(1);
    for (let guard = 0; guard < 600; guard++) {
      const g = w.enemies.find((e) => e.state === "wind" && !e.boss);
      if (g) {
        p.x = g.x - 0.6; p.y = g.y;
        w.cast("p0", "bash", 0, g.x, g.y, 0);
        if (w.enemies.includes(g)) { expect(g.state).toBe("stun"); expect(w.telegraphs.some((t) => t.src === g.id)).toBe(false); }
        return;
      }
      p.hp = p.maxHp;
      step(1);
    }
    throw new Error("no enemy ever wound up");
  });
});

describe("the Crusader", () => {
  it("a sword swing hits enemies in front and not behind, and gives mana when it lands", () => {
    const { w, p } = inFight(1);
    const [a, b] = w.enemies;
    a.x = p.x + 1.2; a.y = p.y; b.x = p.x - 1.5; b.y = p.y;
    for (const e of w.enemies.slice(2)) { e.x = p.x; e.y = p.y - 6; }
    p.mana = 10;
    (w as any).history = []; // judge against where the enemies are now
    w.cast("p0", "swing", 0, a.x, a.y, 0);
    expect(a.hp).toBeLessThan(a.maxHp);
    expect(b.hp).toBe(b.maxHp);
    expect(p.mana).toBe(14);
  });

  it("a swing is judged against where the enemy was on the player's screen", () => {
    const { w, p, now } = inFight(1);
    const e = w.enemies[0];
    for (const o of w.enemies.slice(1)) { o.x = p.x; o.y = p.y - 6; }
    e.x = p.x + 1.2; e.y = p.y; e.state = "stun"; e.until = 1e9;
    w.step(now() + 50);
    const seenAt = now() + 50;
    e.x = p.x + 6; // it has since moved out of reach on the server
    w.step(now() + 100);
    w.step(now() + 150);
    w.cast("p0", "swing", 0, 0, 0, seenAt);
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it("the server will not rewind further than 300 ms", () => {
    const { w, p, step } = inFight(1);
    const e = w.enemies[0];
    for (const o of w.enemies.slice(1)) { o.x = p.x; o.y = p.y - 6; }
    e.x = p.x + 1.2; e.y = p.y; e.state = "stun"; e.until = 1e9;
    step(1);
    e.x = p.x + 6;
    step(10);
    w.cast("p0", "swing", 0, 0, 0, 1);
    expect(e.hp).toBe(e.maxHp);
  });

  it("Shield Bash deals 80% weapon damage plus half his armour, pushes back and stuns", () => {
    const { w, p } = inFight(2);
    const e = w.enemies.find((o) => o.type === "orc") ?? w.enemies[0];
    for (const o of w.enemies) if (o !== e) { o.x = p.x; o.y = p.y - 6; }
    e.x = p.x + 1.2; e.y = p.y; e.hp = e.maxHp = 500;
    (w as any).rng = () => 0.99; // no critical hit
    (w as any).history = [];
    w.cast("p0", "bash", 0, e.x, e.y, 0);
    expect(500 - e.hp).toBe(Math.round(14 * 0.8 + CLASSES.crusader.armour * 0.5));
    expect(e.state).toBe("stun");
    const x0 = e.x;
    w.step(1e6); w.step(1e6 + 50); w.step(1e6 + 100);
    expect(e.x - x0).toBeGreaterThan(1.5);
  });

  it("abilities cost mana and cannot be used again before their cooldown", () => {
    const { w, p } = inFight(1);
    w.cast("p0", "aegis", 0, 0, 0, 0);
    expect(p.mana).toBe(CLASSES.crusader.mana - ABILITY.aegis.mana);
    expect(w.zones.length).toBe(1);
    w.cast("p0", "aegis", 0, 0, 0, 0);
    expect(w.zones.length).toBe(1);
    p.mana = 5;
    w.cast("p0", "bash", 0, 0, 0, 0);
    expect(p.ready.bash).toBeUndefined();
  });

  it("players inside Aegis take no damage, and enemies are pushed out of it", () => {
    const { w, p, step } = inFight(1);
    const e = w.enemies[0];
    w.cast("p0", "aegis", 0, 0, 0, 0);
    e.x = p.x + 1; e.y = p.y; e.state = "stun"; e.until = 1e9;
    (w as any).hurt(p, 80, p.x + 1, p.y);
    expect(p.hp).toBe(p.maxHp);
    step(12);
    expect(Math.hypot(e.x - p.x, e.y - p.y)).toBeGreaterThan(2.3);
  });

  it("Justice Avatar cuts the damage he takes by 90% for four seconds, costs mana, and everything near attacks him", () => {
    const { w, step } = inFight(2);
    const p = w.players.get("p0")!;
    const mana = p.mana;
    w.cast("p0", "avatar", 0, 0, 0, 0);
    expect(mana - p.mana).toBeGreaterThanOrEqual(40);
    (w as any).hurt(p, 80, p.x + 1, p.y);
    expect(p.maxHp - p.hp).toBeGreaterThan(0);
    expect(p.maxHp - p.hp).toBeLessThanOrEqual(8);
    expect(w.enemies.filter((e) => Math.hypot(e.x - p.x, e.y - p.y) <= 10).every((e) => e.taunt === "p0")).toBe(true);
    step(Math.ceil(4 / TICK) + 1);
    (w as any).hurt(p, 80, p.x + 1, p.y);
    expect(p.hp).toBeLessThan(p.maxHp);
  });

  it("Smite does nothing and costs nothing with no enemy under the cursor", () => {
    const { w, p } = inFight(1);
    w.cast("p0", "smite", 0, p.x + 40, p.y, 0);
    expect(p.mana).toBe(80);
    expect(p.ready.smite).toBeUndefined();
  });
});

describe("going down", () => {
  it("with friends, a player at no health is downed, and a friend standing close revives them", () => {
    const { w, step } = inFight(2);
    const a = w.players.get("p0")!, b = w.players.get("p1")!;
    w.enemies.length = 0;
    (w as any).hurt(a, 9999, a.x + 1, a.y);
    expect(a.state).toBe("downed");
    b.x = a.x + 1; b.y = a.y;
    step(Math.ceil(2.5 / TICK) + 1);
    expect(a.state).toBe("alive");
    expect(a.hp).toBe(Math.round(a.maxHp * 0.3));
  });

  it("a downed player nobody reaches becomes a ghost, and returns at the next floor", () => {
    const { w, step } = inFight(2);
    const a = w.players.get("p0")!, b = w.players.get("p1")!;
    w.enemies.length = 0; (w as any).waves.clear(); w.locked.clear();
    b.x = a.x + 8;
    (w as any).hurt(a, 9999, a.x + 1, a.y);
    step(Math.ceil(15 / TICK) + 2);
    expect(a.state).toBe("ghost");
    b.x = w.floor.elevator.x; b.y = w.floor.elevator.y;
    step(Math.ceil(1 / TICK) + 3);
    expect(w.floorNo).toBe(2);
    expect(a.state).toBe("alive");
    expect(a.hp).toBe(a.maxHp / 2);
  });

  it("the run ends when everyone is down at once", () => {
    const { w, step } = inFight(2);
    for (const p of w.players.values()) (w as any).hurt(p, 9999, p.x + 1, p.y);
    step(1);
    expect(w.over).toBe("dead");
  });

  it("alone, the first death is a free revive and the second ends the run", () => {
    const { w, step, p } = inFight(1);
    (w as any).hurt(p, 9999, p.x + 1, p.y);
    expect(p.state).toBe("alive");
    expect(p.hp).toBe(60);
    (w as any).time += 3;
    (w as any).hurt(p, 9999, p.x + 1, p.y);
    step(1);
    expect(w.over).toBe("dead");
  });

  it("a player who leaves is gone from the run, and the others fight on", () => {
    const { w, step } = inFight(2);
    w.enemies[0].target = "p1";
    w.removePlayer("p1");
    step(5);
    expect([...w.players.keys()]).toEqual(["p0"]);
    expect(w.over).toBe(null);
    expect(w.enemies.every((e) => e.target !== "p1")).toBe(true);
  });

  it("a disconnected player cannot be hurt", () => {
    const { w } = inFight(2);
    const a = w.players.get("p0")!;
    w.setConnected("p0", false);
    (w as any).hurt(a, 50, a.x + 1, a.y);
    expect(a.hp).toBe(a.maxHp);
  });
});

describe("the server checks where players say they are", () => {
  it("a normal step is accepted; a jump across the room or into a wall is refused", () => {
    const { w, p, say, step } = inFight(1);
    step(1);
    const x = p.x, y = p.y;
    say("p0", x + 0.2, y);
    expect(p.x).toBeCloseTo(x + 0.2);
    const epoch = p.epoch;
    say("p0", x + 9, y);
    expect(p.x).toBeCloseTo(x + 0.2);
    expect(p.epoch).toBe(epoch + 1);
  });

  it("after the server moves a player, older position reports are ignored", () => {
    const { w, p } = inFight(1);
    const old = p.epoch;
    (w as any).teleport(p, p.x + 1, p.y);
    w.input("p0", { x: p.x + 0.1, y: p.y, a: 0, e: old });
    expect(p.epoch).toBe(old + 1);
    expect(w.players.get("p0")!.x).toBe(p.x);
  });
});

describe("the climb", () => {
  it("the elevator leaves only when the fight is over and everyone standing is on it", () => {
    const { w, step } = inFight(2);
    const a = w.players.get("p0")!, b = w.players.get("p1")!;
    a.x = b.x = w.floor.elevator.x; a.y = b.y = w.floor.elevator.y;
    step(30);
    expect(w.floorNo).toBe(1); // doors are still shut somewhere
    w.enemies.length = 0; (w as any).waves.clear(); w.locked.clear();
    b.x += 10;
    step(30);
    expect(w.floorNo).toBe(1);
    b.x -= 10;
    step(25);
    expect(w.floorNo).toBe(2);
  });

  it("enemies have more health on each floor", () => {
    const w = new World(3, 3, 0);
    expect((w as any).scaleHp("goblin")).toBe(Math.round(30 * HP_PER_FLOOR ** 2));
  });

  it("the run is won when the lift leaves the last floor", () => {
    const w = new World(3, LAST_FLOOR, 0);
    const p = w.addPlayer("a", "A", "crusader");
    p.x = w.floor.elevator.x; p.y = w.floor.elevator.y;
    for (let i = 1; i < 30; i++) w.step(i * 50);
    expect(w.over).toBe("won");
  });

  it("a saved run comes back on the same floor with its cleared rooms", () => {
    const { w } = inFight(2);
    w.roomState[3] = 2;
    const again = World.load(JSON.parse(JSON.stringify(w.save())));
    expect(again.floorNo).toBe(w.floorNo);
    expect(again.roomState[3]).toBe(2);
    expect([...again.players.keys()]).toEqual(["p0", "p1"]);
  });
});

describe("speed", () => {
  it("a step with four players and sixty enemies takes well under 2 ms", () => {
    const { w, step } = inFight(4);
    const room = w.floor.rooms.find((r) => w.locked.has(r.id))!;
    while (w.enemies.length < 60) (w as any).spawnEnemy(["goblin", "orc", "shaman"][w.enemies.length % 3], room.x + 2 + (w.enemies.length % 12), room.y + 2 + (w.enemies.length % 9), room.id);
    for (const p of w.players.values()) p.invulnUntil = 1e9;
    step(40);
    const t0 = performance.now();
    step(400);
    const per = (performance.now() - t0) / 400;
    console.log(`sim step: ${per.toFixed(3)} ms with ${w.enemies.length} enemies`);
    expect(per).toBeLessThan(2);
  });
});

describe("the tower's rooms", () => {
  it("the fifth floor has a boss room with a reward room behind it, and the lift is in the reward room", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const f = makeFloor(seed, 5);
      const boss = f.rooms[f.boss!.room], reward = f.rooms[f.bossChest!.room];
      expect(boss.kind).toBe("boss");
      expect(reward.kind).toBe("reward");
      expect(reward.links).toEqual([boss.id]);
      expect(f.elevator.room).toBe(reward.id);
      expect(boss.w).toBeGreaterThanOrEqual(32);
      expect(reachable(f).has(reward.x + 1 + (reward.y + 1) * MAP_W)).toBe(true);
    }
  });

  it("the third floor has a peddler in a dead end, and the first floor a shop in the entrance", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const f = makeFloor(seed, 3);
      expect(f.shop!.kind).toBe("peddler");
      expect(f.rooms[f.shop!.room].links.length).toBe(1);
      expect(makeFloor(seed, 1).shop).toMatchObject({ kind: "entrance", room: 0 });
      expect(makeFloor(seed, 2).shop).toBe(null);
    }
  });

  it("the reward room is shut until the boss is dead", () => {
    const w = new World(11, 5, 0);
    const p = w.addPlayer("a", "A", "crusader");
    const reward = w.floor.bossChest!.room, bossRoom = w.floor.rooms[w.floor.boss!.room];
    expect(w.roomState[reward]).toBe(3);
    expect(w.shut.has(reward)).toBe(true);
    p.x = bossRoom.x + bossRoom.w / 2; p.y = bossRoom.y + bossRoom.h / 2 + 6;
    for (let i = 1; i < 40; i++) w.step(i * 50);
    const boss = w.enemies.find((e) => e.boss)!;
    expect(boss.boss!.parts.length).toBe(3);
    expect(new Set(boss.boss!.parts).size).toBe(3);
    const gold = p.gold;
    (w as any).killEnemy(boss, p);
    w.step(5000);
    expect(w.shut.has(reward)).toBe(false);
    expect(w.locked.size).toBe(0);
    expect(p.gold).toBe(gold + 100);
    p.x = w.floor.bossChest!.x; p.y = w.floor.bossChest!.y + 1;
    w.act("a");
    expect(p.gotBossChest).toBe(true);
  });
});

describe("enemies that hurt by touch", () => {
  it("a slugling shows no warning and hurts a player it reaches", () => {
    const { w, p, step, room } = inFight(1);
    alone(w);
    (w as any).spawnEnemy("slugling", p.x + 2, p.y, room.id);
    step(40);
    expect(w.telegraphs.length).toBe(0);
    expect(p.hp).toBeLessThan(p.maxHp);
  });

  it("a roll avoids a touch", () => {
    const { w, p, step, room } = inFight(1);
    alone(w);
    const e = (w as any).spawnEnemy("slugling", p.x + 0.3, p.y, room.id);
    e.state = "chase";
    w.roll("p0");
    step(2);
    expect(p.hp).toBe(p.maxHp);
  });

  it("a slime's touch poisons, poison never takes the last point of health, and the Monk's palm cures it", () => {
    const { w, step, room } = inFight(2, 7, ["crusader", "monk"]);
    const a = w.players.get("p0")!, monk = w.players.get("p1")!;
    alone(w);
    const e = (w as any).spawnEnemy("slime", a.x + 0.3, a.y, room.id);
    e.state = "chase"; e.target = "p0"; e.retarget = 1e9;
    step(3);
    expect(a.poisonUntil).toBeGreaterThan(w.time);
    alone(w);
    const hp = a.hp;
    step(25);
    expect(a.hp).toBeLessThan(hp);
    a.hp = 2; a.poisonUntil = w.time + 10;
    step(60);
    expect(a.hp).toBe(1);
    monk.x = a.x + 0.5; monk.y = a.y;
    w.cast("p1", "palm", 0, 0, 0, 0);
    step(8);
    expect(a.poisonUntil).toBe(0);
  });
});

describe("the Monk", () => {
  it("the quarterstaff hits 9, 9, 14 and the third hit knocks back", () => {
    const { w, p, room, step } = inFight(1, 7, ["monk"]);
    alone(w);
    (w as any).rng = () => 0.99;
    const e = dummy(w, p, room.id, 1.2, "goblin");
    const hits: number[] = [];
    for (let i = 0; i < 3; i++) { const hp = e.hp; p.ready.staff = 0; w.cast("p0", "staff", 0, 0, 0, 0); hits.push(hp - e.hp); }
    expect(hits).toEqual([11, 11, 17]); // alone: +20%
    const x = e.x;
    step(4);
    expect(e.x).toBeGreaterThan(x + 1);
  });

  it("Sanctuary heals players inside for 20% over four pulses and hurts enemies inside", () => {
    const { w, step, room } = inFight(2, 7, ["monk", "crusader"]);
    const monk = w.players.get("p0")!, friend = w.players.get("p1")!;
    alone(w);
    friend.x = monk.x + 1; friend.y = monk.y; friend.hp = 50;
    const e = dummy(w, monk, room.id, 2, "orc");
    w.cast("p0", "sanctuary", 0, 0, 0, 0);
    step(90);
    expect(friend.hp).toBe(50 + 4 * 7.5);
    expect(e.hp).toBeLessThan(1000);
  });

  it("Mend heals the player under the cursor for 40%, or the Monk", () => {
    const { w } = inFight(2, 7, ["monk", "crusader"]);
    const monk = w.players.get("p0")!, friend = w.players.get("p1")!;
    alone(w);
    friend.hp = 30; monk.hp = 30;
    w.cast("p0", "mend", 0, friend.x, friend.y, 0);
    expect(friend.hp).toBe(90);
    monk.ready.mend = 0;
    w.cast("p0", "mend", 0, monk.x + 30, monk.y, 0);
    expect(monk.hp).toBe(30 + Math.round(CLASSES.monk.hp * 0.4));
  });

  it("Resurrection brings back a ghost once per level; after that it heals the Monk", () => {
    const { w } = inFight(2, 7, ["monk", "crusader"]);
    const monk = w.players.get("p0")!, friend = w.players.get("p1")!;
    alone(w);
    friend.state = "ghost";
    w.cast("p0", "resurrect", 0, 0, 0, 0);
    expect(friend.state).toBe("alive");
    expect(friend.hp).toBe(75);
    friend.state = "ghost"; monk.ready.resurrect = 0; monk.hp = 10;
    w.cast("p0", "resurrect", 0, 0, 0, 0);
    expect(friend.state).toBe("ghost");
    expect(monk.hp).toBe(monk.maxHp);
  });

  it("the Monk gets up by himself once per run", () => {
    const { w } = inFight(2, 7, ["monk", "crusader"]);
    const monk = w.players.get("p0")!;
    (w as any).hurt(monk, 9999, monk.x + 1, monk.y);
    expect(monk.state).toBe("alive");
    expect(monk.hp).toBe(Math.round(CLASSES.monk.hp * 0.5));
    (w as any).time += 3;
    (w as any).hurt(monk, 9999, monk.x + 1, monk.y);
    expect(monk.state).toBe("downed");
  });
});

describe("the Ranger", () => {
  it("an arrow flies to the first enemy in its path and gives mana", () => {
    const { w, p, room, step } = inFight(1, 7, ["ranger"]);
    alone(w);
    (w as any).rng = () => 0.99;
    const near = dummy(w, p, room.id, 4, "goblin"), far = dummy(w, p, room.id, 6, "goblin");
    p.mana = 10;
    w.cast("p0", "shot", 0, 0, 0, 0);
    step(8);
    expect(1000 - near.hp).toBe(13);
    expect(far.hp).toBe(1000);
    expect(Math.floor(p.mana)).toBeGreaterThanOrEqual(14);
    expect(w.shots.length).toBe(0);
  });

  it("an arrow starts as far along as the shooter's own screen showed it", () => {
    const { w, p, room, now } = inFight(1, 7, ["ranger"]);
    alone(w);
    const e = dummy(w, p, room.id, 3, "goblin");
    // The key was pressed 250 ms ago by the server's clock: 100 ms of screen delay and 150 ms of travel.
    w.cast("p0", "shot", 0, 0, 0, now() - 250);
    expect(e.hp).toBeLessThan(1000); // 20 m/s for 0.15 s = 3 m: already there
  });

  it("Venom Arrow poisons, and poison stacks", () => {
    const { w, p, room, step } = inFight(1, 7, ["ranger"]);
    alone(w);
    const e = dummy(w, p, room.id, 3, "goblin");
    for (let i = 0; i < 3; i++) { p.ready.venom = 0; p.mana = 100; w.cast("p0", "venom", 0, 0, 0, 0); step(5); }
    expect(e.st.poison.length).toBe(3);
    const hp = e.hp;
    step(20);
    expect(hp - e.hp).toBeGreaterThan(8);
  });

  it("a trap makes the enemy that steps on it bleed, three times as fast while it moves", () => {
    const bleedOver = (moving: boolean) => {
      const { w, p, room, step } = inFight(1, 7, ["ranger"]);
      alone(w);
      (w as any).rng = () => 0.99;
      w.cast("p0", "traps", 0, 0, 0, 0);
      expect(w.traps.length).toBe(2);
      step(12);
      const e = dummy(w, w.traps[0], room.id, 0, "goblin");
      step(1);
      expect(w.traps.length).toBe(1);
      const hp = e.hp;
      for (let i = 0; i < 40; i++) { step(1); e.moved = moving; }
      return hp - e.hp;
    };
    expect(bleedOver(true)).toBeGreaterThan(bleedOver(false) * 2.5);
  });

  it("Swift Dash lets the browser jump the Ranger 5 m and sharpens the next three arrows", () => {
    const { w, p, say } = inFight(1, 7, ["ranger"]);
    alone(w);
    const x = p.x;
    w.cast("p0", "backflip", 0, 0, 0, 0);
    say("p0", x - 5, p.y);
    expect(p.x).toBeCloseTo(x - 5);
    expect(p.sharp).toBe(3);
    expect(w.zones.some((z) => z.kind === "caltrops")).toBe(true);
  });

  it("a fully charged Focus Shot deals 900% and goes through every enemy in its line", () => {
    const { w, p, room, step } = inFight(1, 7, ["ranger"]);
    alone(w);
    (w as any).rng = () => 0.99;
    const a = dummy(w, p, room.id, 3, "goblin"), b = dummy(w, p, room.id, 5, "goblin");
    w.cast("p0", "focus", 0, 0, 0, 0, 1);
    step(6);
    expect(1000 - a.hp).toBe(Math.round(11 * 9 * 1.2));
    expect(1000 - b.hp).toBe(Math.round(11 * 9 * 1.2));
  });
});

describe("the Wizard", () => {
  it("the fifth Icicle freezes an enemy for 2 seconds, then it cannot be frozen for a while", () => {
    const { w, p, room, step } = inFight(1, 7, ["wizard"]);
    alone(w);
    const e = dummy(w, p, room.id, 2, "goblin");
    e.state = "chase"; e.until = 0;
    for (let i = 0; i < 5; i++) { p.ready.icicle = 0; w.cast("p0", "icicle", 0, 0, 0, 0); step(4); p.hp = p.maxHp; }
    expect(e.st.frozenUntil).toBeGreaterThan(w.time);
    expect(e.state).toBe("stun");
    for (let i = 0; i < 5; i++) { p.ready.icicle = 0; w.cast("p0", "icicle", 0, 0, 0, 0); step(4); }
    expect(e.st.chill).toBe(0);
  });

  it("Flame Thrower drains mana while held, burns what is in its cone, and goes on cooldown when released", () => {
    const { w, p, room, step } = inFight(1, 7, ["wizard"]);
    alone(w);
    const inCone = dummy(w, p, room.id, 3, "goblin");
    const behind = dummy(w, p, room.id, -3, "goblin");
    w.channel("p0", "flame", true);
    step(20);
    expect(p.mana).toBeLessThan(130 - 5);
    expect(inCone.hp).toBeLessThan(1000 - 20);
    expect(inCone.st.burnUntil).toBeGreaterThan(w.time);
    expect(behind.hp).toBe(1000);
    w.channel("p0", "flame", false);
    expect(p.chan).toBe(null);
    expect(p.ready.flame).toBeGreaterThan(w.time + 3);
  });

  it("Zip Zap hits the first enemy in its line, shocks it, and stops when the mana runs out", () => {
    const { w, p, room, step } = inFight(1, 7, ["wizard"]);
    alone(w);
    const first = dummy(w, p, room.id, 4, "goblin"), second = dummy(w, p, room.id, 7, "goblin");
    p.mana = 12;
    w.channel("p0", "zap", true);
    step(10);
    expect(first.hp).toBeLessThan(1000);
    expect(second.hp).toBe(1000);
    expect(first.st.shockUntil).toBeGreaterThan(w.time);
    expect(p.beam).toBeCloseTo(4, 0);
    step(60);
    expect(p.chan).toBe(null);
  });

  it("a shocked enemy takes 15% more damage from everyone", () => {
    const { w, room } = inFight(2, 7, ["wizard", "crusader"]);
    const knight = w.players.get("p1")!;
    alone(w);
    (w as any).rng = () => 0.99;
    const e = dummy(w, knight, room.id, 1.2, "goblin");
    w.cast("p1", "swing", 0, 0, 0, 0);
    expect(1000 - e.hp).toBe(14);
    e.st.shockUntil = w.time + 4; e.hp = 1000; knight.ready.swing = 0;
    w.cast("p1", "swing", 0, 0, 0, 0);
    expect(1000 - e.hp).toBe(Math.round(14 * 1.15));
  });

  it("Eruption blasts at the cursor, no further than 9 m away, and leaves lava", () => {
    const { w, p, room, step } = inFight(1, 7, ["wizard"]);
    alone(w);
    (w as any).rng = () => 0.99;
    const e = dummy(w, p, room.id, 5, "goblin");
    w.cast("p0", "eruption", 0, p.x + 5, p.y, 0);
    expect(1000 - e.hp).toBe(Math.round(14 * 3 * 1.2));
    const hp = e.hp;
    step(40);
    expect(e.hp).toBeLessThan(hp - 10);
    p.ready.eruption = 0; p.mana = 130;
    w.cast("p0", "eruption", 0, p.x + 50, p.y, 0);
    expect(w.zones.at(-1)!.x).toBeCloseTo(p.x + 9);
  });

  it("Blink lets the browser move the Wizard 6 m at once", () => {
    const { w, p, say } = inFight(1, 7, ["wizard"]);
    alone(w);
    const x = p.x;
    say("p0", x - 6, p.y);
    expect(p.x).toBeCloseTo(x);
    w.cast("p0", "blink", Math.PI, 0, 0, 0);
    say("p0", x - 6, p.y);
    expect(p.x).toBeCloseTo(x - 6);
  });
});

describe("abilities belong to classes", () => {
  it("a class cannot use another class's ability", () => {
    const { w, p } = inFight(1, 7, ["monk"]);
    w.cast("p0", "eruption", 0, p.x, p.y, 0);
    expect(w.zones.length).toBe(0);
    w.channel("p0", "flame", true);
    expect(p.chan).toBe(null);
  });

  it("every class has six abilities, the sixth one that helps a friend, and every ability has a name and a line of help", () => {
    for (const c of Object.values(CLASSES)) {
      expect(c.kit.length).toBe(6);
      for (const k of c.kit) { expect(ABILITY[k].name.length).toBeGreaterThan(2); expect(ABILITY[k].text.length).toBeGreaterThan(10); }
    }
  });
});

describe("bosses", () => {
  function bossFight(players = 1, seed = 11) {
    const w = new World(seed, 5, 0);
    for (let i = 0; i < players; i++) w.addPlayer("p" + i, "P" + i, "crusader");
    const room = w.floor.rooms[w.floor.boss!.room];
    const p = w.players.get("p0")!;
    p.x = room.x + room.w / 2; p.y = room.y + room.h / 2 + 6;
    let ms = 0;
    const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); };
    step(40);
    return { w, p, step, room, boss: w.enemies.find((e) => e.boss)! };
  }

  it("a boss starts with one attack and gains the others under two-thirds and one-third health, roaring untouchable each time", () => {
    const { w, p, step, boss } = bossFight();
    p.invulnUntil = 1e9;
    expect(boss.boss!.phase).toBe(1);
    boss.hp = boss.maxHp * 0.6;
    step(2);
    expect(boss.boss!.phase).toBe(2);
    const hp = boss.hp;
    (w as any).hitEnemy(boss, 50, p);
    expect(boss.hp).toBe(hp);
    step(40);
    (w as any).hitEnemy(boss, 50, p);
    expect(boss.hp).toBeLessThan(hp);
    boss.hp = boss.maxHp * 0.2;
    step(3);
    expect(boss.boss!.phase).toBe(3);
  });

  it("a boss is only staggered by a stun, for half as long, cannot be pushed, and has more health with more players", () => {
    const one = bossFight(1), four = bossFight(4);
    expect(four.boss.maxHp).toBeGreaterThan(one.boss.maxHp * 3);
    const { w, p, boss } = one;
    p.x = boss.x - 1.5; p.y = boss.y; (w as any).history = [];
    w.cast("p0", "bash", 0, 0, 0, 0);
    expect(boss.state).toBe("stun");
    expect(boss.until - (w as any).time).toBeCloseTo(0.3, 1);
    expect(boss.pushUntil).toBe(0);
  });

  it("every third boss attack is a mechanic: crossfire alone; cataclysm from phase 2; shared doom and chain spark with two players or more", () => {
    const solo = bossFight(1, 3);
    solo.p.invulnUntil = 1e9;
    solo.boss.boss!.phase = 3;
    const kinds = new Set<string>();
    for (let i = 0; i < 2400; i++) { solo.step(1); for (const t of solo.w.telegraphs) { if (t.shape === "line" && t.w === 2.6) kinds.add("cross"); if (t.shape === "circle" && t.r === 10) kinds.add("nova"); if (t.share) kinds.add("stack"); if (t.spread) kinds.add("spread"); } }
    expect([...kinds].sort()).toEqual(["cross", "nova"]);
    expect(solo.boss.state).not.toBe("wind");
    const duo = bossFight(2, 3);
    const [a, b] = [...duo.w.players.values()];
    const cast = (mech: string) => { (duo.w as any).rng = () => 0; duo.boss.boss!.count = 2; duo.boss.boss!.lastMech = ""; duo.boss.boss!.next = 0; duo.boss.state = "chase"; duo.boss.boss!.roarUntil = 0; void mech; };
    // Shared Doom: the whole hit lands on one player alone, and is halved when a friend stands inside too.
    const doom = (together: boolean) => {
      duo.w.telegraphs.length = 0; a.hp = a.maxHp = 1000; b.hp = b.maxHp = 1000; a.invulnUntil = 0; b.invulnUntil = 0;
      const t = (duo.w as any).newTelegraph({ shape: "circle", x: a.x, y: a.y, r: 3.6, dur: 0.1, dmg: 80, src: duo.boss.id, room: duo.boss.room, follow: a.id, share: true });
      duo.w.telegraphs.push(t);
      b.x = a.x + (together ? 1 : 9); b.y = a.y;
      duo.boss.state = "rest"; duo.boss.until = 1e9;
      duo.step(4);
      return [1000 - a.hp, 1000 - b.hp];
    };
    void cast;
    const [aloneHit, farHit] = doom(false);
    const [sharedA, sharedB] = doom(true);
    expect(farHit).toBe(0); expect(aloneHit).toBeGreaterThan(0);
    expect(sharedA).toBeLessThan(aloneHit * 0.7); expect(sharedB).toBeGreaterThan(0);
    // Chain Spark: a circle on each player hurts nobody apart, and both when they stand together. It follows its player.
    const spark = (together: boolean) => {
      duo.w.telegraphs.length = 0; a.hp = 1000; b.hp = 1000;
      b.x = a.x + (together ? 1 : 9);
      for (const q of [a, b]) duo.w.telegraphs.push((duo.w as any).newTelegraph({ shape: "circle", x: 0, y: 0, r: 3.4, dur: 0.1, dmg: 20, src: duo.boss.id, room: duo.boss.room, follow: q.id, spread: true }));
      duo.step(4);
      return [1000 - a.hp, 1000 - b.hp];
    };
    expect(spark(false)).toEqual([0, 0]);
    const close = spark(true);
    expect(close[0]).toBeGreaterThan(0); expect(close[1]).toBeGreaterThan(0);
  });

  it("every boss attack shows a warning for at least 0.45 seconds", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { w, p, step, boss } = bossFight(1, seed);
      p.invulnUntil = 1e9;
      boss.boss!.phase = 3;
      const seen = new Set<number>();
      for (let i = 0; i < 600; i++) {
        step(1);
        for (const t of w.telegraphs) if (t.shape !== "portal" && !seen.has(t.id)) { seen.add(t.id); expect(t.dur).toBeGreaterThanOrEqual(0.45); }
      }
      expect(seen.size).toBeGreaterThanOrEqual(4);
    }
  });

  it("when the boss dies its helpers die with it and the room opens", () => {
    const { w, p, step, boss, room } = bossFight();
    (w as any).spawnEnemy("slime", boss.x + 2, boss.y, room.id);
    (w as any).killEnemy(boss, p);
    step(2);
    expect(w.enemies.length).toBe(0);
    expect(w.roomState[room.id]).toBe(2);
  });
});

describe("gold and shops", () => {
  it("everyone starts with 60 gold, and kills pay each player", () => {
    const { w, room } = inFight(2);
    const a = w.players.get("p0")!, b = w.players.get("p1")!;
    expect(a.gold).toBe(START_GOLD);
    alone(w);
    for (let i = 0; i < 30; i++) (w as any).killEnemy((w as any).spawnEnemy("orc", a.x + 2, a.y, room.id), a);
    expect(a.gold).toBeGreaterThan(START_GOLD + 20);
    expect(b.gold).toBeGreaterThan(START_GOLD + 20);
  });

  it("the entrance shop sells potions for gold, three of a kind at most, and only from close by", () => {
    const w = new World(7, 1, 0);
    const p = w.addPlayer("a", "A", "wizard");
    const shop = w.floor.shop!;
    w.buy("a", "hp");
    expect(p.gold).toBe(START_GOLD); // too far away
    p.x = shop.x + 1; p.y = shop.y + 1;
    w.buy("a", "hp");
    expect(p.gold).toBe(START_GOLD - SHOP.entrance.hp);
    expect(p.potions).toBe(2);
    p.gold = SHOP.entrance.mp + 5;
    w.buy("a", "mp");
    expect(p.manaPots).toBe(1);
    w.buy("a", "mp");
    expect(p.manaPots).toBe(1); // 5 gold left: not enough
    w.buy("a", "feather");
    expect(p.feather).toBe(false); // not sold here
    p.gold = 500; p.potions = 3;
    w.buy("a", "hp");
    expect(p.gold).toBe(500);
  });

  it("a mana potion restores half your mana", () => {
    const w = new World(7, 1, 0);
    const p = w.addPlayer("a", "A", "wizard");
    p.manaPots = 1; p.mana = 10;
    w.potion("a", "mp");
    expect(p.mana).toBe(75);
    expect(p.manaPots).toBe(0);
  });

  it("the peddler sells a Phoenix Feather, which gets you up once", () => {
    const w = new World(7, 3, 0);
    const a = w.addPlayer("a", "A", "wizard");
    w.addPlayer("b", "B", "crusader");
    a.gold = 200; a.x = w.floor.shop!.x; a.y = w.floor.shop!.y + 1;
    w.buy("a", "feather");
    expect(a.feather).toBe(true);
    (w as any).hurt(a, 9999, a.x + 1, a.y);
    expect(a.state).toBe("alive");
    expect(a.hp).toBe(32);
    expect(a.feather).toBe(false);
  });

  it("a lesser chest gives each player gold and sometimes a potion, once", () => {
    for (let seed = 1; seed < 40; seed++) {
      const w = new World(seed, 1, 0);
      if (!w.floor.chest) continue;
      const p = w.addPlayer("a", "A", "ranger");
      p.x = w.floor.chest.x; p.y = w.floor.chest.y + 1;
      w.act("a");
      const gold = p.gold;
      expect(gold).toBeGreaterThanOrEqual(START_GOLD + 15);
      const potions = p.potions + p.manaPots;
      expect(potions === 1 || potions === 2).toBe(true); // the one you start with, and perhaps one from the chest
      w.act("a");
      expect(p.gold).toBe(gold);
      expect(p.potions + p.manaPots).toBe(potions);
      return;
    }
  });
});

describe("rewards for clearing rooms", () => {
  /** Kill everything until the room opens. */
  function clear(t: ReturnType<typeof inFight>) {
    for (let guard = 0; guard < 4000 && t.w.locked.size; guard++) {
      for (const e of [...t.w.enemies]) (t.w as any).killEnemy(e, t.p);
      for (const p of t.w.players.values()) p.hp = p.maxHp;
      t.step(1);
    }
  }

  it("chests are scarce: every floor has exactly one gear chest, guarded by a champion on floors 2 to 4, and most rooms have none", () => {
    let withChest = 0, fights = 0;
    for (let seed = 1; seed <= 40; seed++) for (let floor = 1; floor <= 5; floor++) {
      const w = new World(seed, floor, 0);
      const rooms = w.floor.rooms.filter((r) => r.kind === "combat");
      // A fork's rooms, a Cursed Bargain and a Challenge Room may promise gear too: those are extra, and cost something.
      const gear = rooms.filter((r) => (w.rewards[r.id] === "gear" || w.rewards[r.id] === "champion") && !w.floor.fork?.includes(r.id) && w.mods[r.id] !== "cursed" && w.mods[r.id] !== "challenge");
      expect(gear.length).toBe(1);
      expect(w.rewards[gear[0].id]).toBe(floor >= 2 && floor <= 4 ? "champion" : "gear");
      fights += rooms.length; withChest += rooms.filter((r) => w.rewards[r.id]).length;
      if (floor === 1) {
        const first = rooms.sort((x, y) => x.depth - y.depth || x.id - y.id)[0];
        expect(w.rewards[first.id]).toBe("gear");
        // The first fight of a run is always a plain one; later rooms on floor 1 may have a twist that is allowed there.
        expect(w.mods[first.id]).toBe("");
        for (const m of w.mods) if (m) expect(MOD_FROM[m as RoomMod]).toBe(1);
      }
    }
    expect(withChest / fights).toBeLessThan(0.65);
  });

  it("a cleared room with a reward leaves a chest; each player opens it for their own one to three pieces, all for different slots", () => {
    const t = inFight(2, 7, ["ranger", "wizard"]);
    t.w.rewards[t.room.id] = "gear";
    clear(t);
    expect(t.w.chests.length).toBe(1);
    const chest = t.w.chests[0];
    for (const p of t.w.players.values()) {
      expect(p.pending.length).toBe(0);
      t.w.act(p.id); // too far away
      expect(p.pending.length).toBe(0);
      p.x = chest.x + 1; p.y = chest.y;
      t.w.act(p.id);
      expect(p.pending.length).toBe(1);
      expect(p.pending[0].chest).toBe(chest.id);
      const slots = p.pending[0].cards.map((c) => (c.kind === "gear" ? c.item.slot : ""));
      expect(slots.length).toBeGreaterThanOrEqual(1); expect(slots.length).toBeLessThanOrEqual(3);
      expect(new Set(slots).size).toBe(slots.length);
      expect(p.pending[0].all).toBe(true);
      t.w.act(p.id); // once each
      expect(p.pending.length).toBe(1);
    }
    const [a, b] = [...t.w.players.values()];
    expect(JSON.stringify(a.pending[0].cards)).not.toBe(JSON.stringify(b.pending[0].cards));
  });

  it("what a chest holds is all yours: wear a piece, scrap a piece, or scrap the lot; an ordinary chest usually holds one", () => {
    const t = inFight(1);
    const sizes = [0, 0, 0, 0];
    for (let i = 0; i < 400; i++) { (t.w as any).grant(t.p, "gear", 0, 1); sizes[t.p.pending.at(-1)!.cards.length]++; }
    // One piece, sometimes two, never three.
    expect(sizes[1]).toBeGreaterThan(sizes[2]); expect(sizes[2]).toBeGreaterThan(0); expect(sizes[3]).toBe(0);
    t.p.pending.length = 0;
    (t.w as any).grant(t.p, "boss", 2, -2, undefined, 3);
    const loot = t.p.pending[0];
    expect(loot.cards.length).toBe(3);
    const [first, second, third] = loot.cards.map((c) => (c.kind === "gear" ? c.item : null)!);
    const gold = t.p.gold;
    t.w.pick("p0", loot.id, 0);
    expect(t.p.gear[first.slot]).toBe(first);
    expect(t.p.gold).toBe(gold);
    expect(t.p.pending[0].cards.length).toBe(2);
    t.w.pick("p0", loot.id, 0, true);
    expect(t.p.gear[second.slot]).toBeUndefined();
    expect(t.p.gold).toBeGreaterThan(gold);
    const after = t.p.gold;
    t.w.pick("p0", loot.id, -1);
    expect(t.p.gear[third.slot]).toBeUndefined();
    expect(t.p.gold).toBeGreaterThan(after);
    expect(t.p.pending.length).toBe(0);
  });

  it("a Challenge Room is only ever off the main path: three waves, each led by an elite, and a rich Rare-or-better chest", () => {
    for (let seed = 1; seed < 200; seed++) for (const no of [3, 4, 7]) {
      const plan = planFloor(rng32(seed), 4, no, { optional: [false, true, false, false] });
      plan.forEach((x, i) => { if (x.mod === "challenge") { expect(i).toBe(1); expect(x.reward).toBe("gear"); } });
    }
    const t = modRoom("challenge");
    t.w.rewards[t.room.id] = "gear"; // as the floor plan promises for this modifier
    expect((t.w as any).waves.get(t.room.id).total).toBe(3);
    let elites = 0;
    for (let i = 0; i < 4000 && t.w.locked.size; i++) {
      t.step(1);
      for (const e of [...t.w.enemies]) { if ((e as any).elite?.length) elites++; (t.w as any).killEnemy(e, t.p); }
      t.p.hp = t.p.maxHp;
    }
    expect(elites).toBe(3);
    const chest = t.w.chests.at(-1)!;
    expect(chest.rich).toBe(true); expect(chest.best).toBe(2);
    t.p.x = chest.x + 1; t.p.y = chest.y;
    t.w.act("p0");
    const loot = t.p.pending.at(-1)!;
    expect(loot.cards.length).toBeGreaterThanOrEqual(1); expect(loot.cards.length).toBeLessThanOrEqual(2);
    for (const c of loot.cards) if (c.kind === "gear") expect(c.item.rarity).toBeGreaterThanOrEqual(2);
  });

  it("a hidden room is sealed behind a cracked wall until someone breaks it with F; its chest pays everyone gold and two Rare-or-better pieces", () => {
    let seed = 1, floorNo = 2;
    while (!makeFloor(seed, floorNo).hidden) seed++;
    expect(makeFloor(seed, 1).hidden).toBeNull();
    const w = new World(seed, floorNo, 0);
    const p = w.addPlayer("p0", "A", "ranger");
    const f = w.floor, h = f.hidden!;
    expect(f.rooms[h.room].links.length).toBe(1);
    expect(w.roomState[h.room]).toBe(3);
    p.x = h.x; p.y = h.y; w.act("p0");
    expect(p.pending.length).toBe(0);
    const door = doorsInto(f, h.room).find((d) => roomAt(f, d.x, d.y) !== h.room) ?? doorsInto(f, h.room)[0];
    p.x = door.x; p.y = door.y; w.act("p0");
    expect(w.roomState[h.room]).toBe(2);
    p.x = h.x + 1; p.y = h.y;
    const gold = p.gold;
    w.act("p0");
    expect(p.gold).toBeGreaterThan(gold);
    expect(p.pending[0].cards.length).toBe(2);
    for (const c of p.pending[0].cards) if (c.kind === "gear") expect(c.item.rarity).toBeGreaterThanOrEqual(2);
    w.act("p0");
    expect(p.pending.length).toBe(1);
    const again = World.load(JSON.parse(JSON.stringify(w.save())));
    expect(again.roomState[h.room]).toBe(2);
    const found = Array.from({ length: 400 }, (_, i) => makeFloor(i + 1, 3)).filter((x) => x.hidden).length / 400;
    expect(found).toBeGreaterThan(0.2); expect(found).toBeLessThan(0.45);
  });

  it("par time: a floor finished under par pays everyone gold; a slow floor pays nothing; the same seed builds the same tower", () => {
    const quick = inFight(1, 5);
    expect(parFor(quick.w.floor)).toBe(PAR.base + PAR.fight * quick.w.floor.rooms.filter((r) => r.kind === "combat").length);
    const gold = quick.p.gold;
    (quick.w as any).time = 30; (quick.w as any).nextFloor();
    expect(quick.p.gold).toBe(gold + PAR.gold + PAR.goldPerFloor);
    expect(quick.w.pars).toBe(1);
    expect(quick.w.full().lastPar).toMatchObject({ won: 1, secs: 30 });
    const before = quick.p.gold;
    (quick.w as any).time += 10000; (quick.w as any).nextFloor();
    expect(quick.p.gold).toBe(before);
    expect(quick.w.pars).toBe(1);
    expect(quick.w.results()[0].pars).toBe(1);
    const a = new World(99, 1, 0), b = new World(99, 1, 0);
    expect(JSON.stringify(a.floor.rooms)).toBe(JSON.stringify(b.floor.rooms));
    expect(a.rewards).toEqual(b.rewards);
  });

  it("quests: a giver's room on some floors; potions, the adventurer, the hunter and the test of faith each pay as promised", () => {
    const rooms = Array.from({ length: 300 }, (_, i) => makeFloor(i + 1, 3)).filter((f) => f.quest).length / 300;
    expect(rooms).toBeGreaterThan(0.35); expect(rooms).toBeLessThan(0.65);
    expect(makeFloor(5, 1).quest).toBeNull();
    const make = (kind: string, classes: ClassId[] = ["crusader"], floorNo = 2) => {
      let seed = 1;
      while (!makeFloor(seed, floorNo).quest) seed++;
      const w = new World(seed, floorNo, 0);
      classes.forEach((c, i) => w.addPlayer("p" + i, "P" + i, c));
      w.step(50);
      const q = w.quest!;
      Object.assign(q, { kind, need: kind === "potions" ? 3 : kind === "adventurer" ? 3 : 0, accepted: false, done: false, given: 0 });
      const p = w.players.get("p0")!;
      p.x = q.x + 1; p.y = q.y;
      return { w, q, p };
    };
    // The wounded healer: three potions for a solo player, then a piece of Rare gear or better.
    const heal = make("potions");
    heal.p.potions = 2;
    heal.w.questAct("p0"); heal.w.questAct("p0"); heal.w.questAct("p0");
    expect(heal.q.given).toBe(2); expect(heal.p.pending.length).toBe(0);
    heal.p.potions = 1; heal.w.questAct("p0");
    expect(heal.q.done).toBe(true);
    expect(heal.p.pending[0].cards.length).toBe(1);
    expect((heal.p.pending[0].cards[0] as any).item.rarity).toBeGreaterThanOrEqual(2);
    heal.p.x += 20; heal.w.questAct("p0"); // too far away, and done anyway
    expect(heal.p.pending.length).toBe(1);
    // The solo adventurer: three payments; found again only on a higher level, and then it is a Legendary or nothing.
    const adv = make("adventurer");
    adv.p.gold = adv.q.cost * 2;
    adv.w.questAct("p0"); adv.w.questAct("p0"); adv.w.questAct("p0");
    expect(adv.q.given).toBe(2); expect(adv.p.gold).toBe(0); expect(adv.w.run.adv).toBe(0);
    adv.p.gold = adv.q.cost; adv.w.questAct("p0");
    expect(adv.q.done).toBe(true); expect(adv.w.run.adv).toBe(2);
    let lived = 0, died = 0;
    for (let seed = 1; seed < 80; seed++) {
      if (!makeFloor(seed, 7).quest) continue;
      const w = new World(seed, 7, 0);
      const p = w.addPlayer("p0", "A", "wizard");
      w.run.adv = 2;
      w.step(50);
      expect(w.quest!.kind).toBe("advBack");
      p.x = w.quest!.x; p.y = w.quest!.y + 1;
      w.questAct("p0");
      expect(w.run.advDone).toBe(true);
      if (w.quest!.alive) { lived++; expect((p.pending[0].cards[0] as any).item.rarity).toBe(3); } else { died++; expect(p.pending.length).toBe(0); }
    }
    expect(lived).toBeGreaterThan(5); expect(died).toBeGreaterThan(5);
    // The hunter: tusks only from elites and champions, three of them; a Ranger is paid a Legendary bow and the rest gold.
    const hunt = make("hunter", ["ranger", "monk"]);
    hunt.w.questAct("p0");
    expect(hunt.w.run.hunter).toBe(1);
    const room = hunt.w.floor.rooms.find((r) => r.kind === "combat")!;
    const kill = (elite: boolean) => { const e = (hunt.w as any).spawnEnemy("goblin", room.x + 3, room.y + 3, room.id, elite ? ["swift"] : undefined); (hunt.w as any).killEnemy(e, hunt.p); };
    kill(false); expect(hunt.w.run.tusks).toBe(0);
    kill(true); kill(true); kill(true); kill(true);
    expect(hunt.w.run.tusks).toBe(3);
    Object.assign(hunt.q, { kind: "hunterBack", accepted: false });
    const monk = hunt.w.players.get("p1")!, gold = monk.gold;
    hunt.w.questAct("p0");
    expect(hunt.w.run.hunter).toBe(2);
    expect((hunt.p.pending.at(-1)!.cards[0] as any).item).toMatchObject({ slot: "weapon", rarity: 3 });
    expect(monk.gold).toBeGreaterThan(gold);
    // The test of faith: only with a Monk in the party; a health potion breaks it; two floors without one buffs the Monk.
    const none = make("faith", ["crusader"]);
    none.w.questAct("p0"); expect(none.w.run.faith).toBeNull();
    const pass = (drink: boolean) => {
      const t = make("faith", ["monk", "crusader"]);
      t.w.questAct("p0");
      expect(t.w.run.faith).toEqual({ until: 4, broken: false });
      const before = t.p.st.ability, friend = t.w.players.get("p1")!, purse = friend.gold;
      if (drink) { friend.hp = 5; friend.potions = 1; t.w.potion("p1"); }
      (t.w as any).nextFloor(); expect(t.w.run.faith === null).toBe(false);
      (t.w as any).nextFloor();
      return { gain: t.p.st.ability - before, paid: friend.gold - purse >= QUEST.faith.gold, done: t.w.run.faithDone };
    };
    expect(pass(false)).toMatchObject({ gain: QUEST.faith.bonus, paid: true, done: true });
    expect(pass(true)).toMatchObject({ gain: 0, done: false });
  });

  it("an escort follows you, sits in the middle of a fight where enemies go for them, and pays at the lift once every fight room is searched; if they die the quest fails", () => {
    const make = () => {
      let seed = 1;
      while (!makeFloor(seed, 2).quest) seed++;
      const w = new World(seed, 2, 0);
      const p = w.addPlayer("p0", "A", "crusader");
      let ms = 0;
      const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); };
      step(1);
      Object.assign(w.quest!, { kind: "escort", accepted: false });
      p.x = w.quest!.x + 1; p.y = w.quest!.y;
      w.questAct("p0");
      return { w, p, step };
    };
    const t = make();
    expect(t.w.escort).not.toBeNull();
    // Following: walk away inside the quest room and they close the gap.
    const room = t.w.floor.rooms[t.w.quest!.room];
    t.p.x = room.x + 2; t.p.y = room.y + room.h - 2;
    t.step(60);
    expect(Math.hypot(t.w.escort!.x - t.p.x, t.w.escort!.y - t.p.y)).toBeLessThan(2.2);
    // In a fight they make for the middle, and enemies that reach them bite.
    const fight = t.w.floor.rooms.find((r) => r.kind === "combat")!;
    t.p.x = fight.x + fight.w / 2 + 4; t.p.y = fight.y + fight.h / 2 + 3; t.p.invulnUntil = 1e9;
    t.step(3);
    expect(t.w.escort!.room).toBe(fight.id);
    t.w.escort!.hp = 1e6;
    t.step(80);
    expect(Math.hypot(t.w.escort!.x - (fight.x + fight.w / 2), t.w.escort!.y - (fight.y + fight.h / 2))).toBeLessThan(1.5);
    const full = t.w.escort!.maxHp;
    t.w.escort!.hp = full;
    const slime = (t.w as any).spawnEnemy(LEVEL_FOES[0].small, t.w.escort!.x + 0.5, t.w.escort!.y, fight.id);
    slime.sieger = true;
    t.step(60);
    expect(t.w.escort!.hp).toBeLessThan(full);
    // At the lift with rooms still unsearched, nothing is paid: they are looking for someone, and every fight room must be cleared.
    t.w.locked.clear(); t.w.enemies.length = 0; (t.w as any).waves.clear(); t.w.escort!.room = -1;
    const lift = t.w.floor.elevator, gold = t.p.gold;
    t.w.escort!.x = lift.x + 1; t.w.escort!.y = lift.y; t.p.x = lift.x + 1.5; t.p.y = lift.y + 6;
    expect(t.w.escortRoomsLeft()).toBeGreaterThan(0);
    t.step(2);
    expect(t.w.quest!.done).toBe(false);
    expect(t.p.gold).toBe(gold);
    // With every fight room cleared (a room sealed by a fork does not count), the lift pays everyone.
    const fights = t.w.floor.rooms.filter((r) => r.kind === "combat");
    fights.forEach((r, i) => { (t.w as any).roomState[r.id] = i === 0 && fights.length > 1 ? 3 : 2; });
    expect(t.w.escortRoomsLeft()).toBe(0);
    t.w.escort!.x = lift.x + 1; t.w.escort!.y = lift.y;
    t.step(2);
    expect(t.w.quest!.done).toBe(true);
    expect(t.p.gold).toBeGreaterThan(gold);
    expect(t.p.pending.length).toBe(1);
    // Killed, the quest fails and pays nothing.
    const sad = make();
    sad.w.escort!.hp = 1; sad.w.escort!.room = fight.id;
    const sf = sad.w.floor.rooms.find((r) => r.kind === "combat")!;
    sad.w.escort!.room = sf.id; sad.w.escort!.x = sf.x + 4; sad.w.escort!.y = sf.y + 4;
    const biter = (sad.w as any).spawnEnemy(LEVEL_FOES[0].small, sf.x + 4.5, sf.y + 4, sf.id);
    biter.sieger = true;
    sad.p.x = sf.x + 8; sad.p.y = sf.y + 8; sad.p.invulnUntil = 1e9;
    sad.step(80);
    expect(sad.w.escort).toBeNull();
    expect(sad.w.quest!.failed).toBe(true);
  });

  it("Mythics: only on Level 3, a Legendary with a second power; the vault after a herald there offers three to choose from", () => {
    const low = Array.from({ length: 300 }, (_, i) => lootCards(rng32(i + 1), "ranger", 8, 3, false, 3)).flat();
    expect(low.some((c) => c.kind === "gear" && c.item.legend2)).toBe(false);
    const high = Array.from({ length: 300 }, (_, i) => lootCards(rng32(i + 1), "ranger", 13, 3, false, 3)).flat().flatMap((c) => (c.kind === "gear" ? [c.item] : []));
    const mythics = high.filter((it) => it.legend2);
    expect(mythics.length / high.length).toBeGreaterThan(0.08); expect(mythics.length / high.length).toBeLessThan(0.25);
    for (const it of mythics) { expect(it.name.startsWith("Mythic ")).toBe(true); expect(it.legend2).not.toBe(it.legend); expect(LEGENDS.find((l) => l.id === it.legend2)!.slot).toBe(it.slot); }
    const t = inFight(1, 7, ["ranger"], 13);
    t.p.gear.weapon = mythics.find((it) => it.slot === "weapon" && LEGENDS.find((l) => l.id === it.legend)!.power && LEGENDS.find((l) => l.id === it.legend2)!.power)!;
    (t.w as any).recalc(t.p);
    expect(t.p.powers.size).toBe(2);
    const vault = vaultCards(rng32(4), "monk", 15);
    expect(vault.length).toBe(3);
    expect(vault.every((c) => c.kind === "gear" && !!c.item.legend2)).toBe(true);
  });

  it("armour: body armour always carries it, worth most on a Crusader; it adds to the class's own and cuts damage a little more", () => {
    const of = (cls: ClassId) => makeItem(rng32(3), cls, "armour", 0, 1).stats.find((x) => x[0] === "armour")![1];
    expect(of("crusader")).toBe(ARMOUR_BASE.armour[0]);
    // Mail first, then a leather jerkin, a monk's robes, and a wizard's mantle with next to none.
    expect(of("crusader")).toBeGreaterThan(of("ranger")); expect(of("ranger")).toBeGreaterThan(of("monk")); expect(of("monk")).toBeGreaterThan(of("wizard")); expect(of("wizard")).toBeLessThanOrEqual(2);
    expect(makeItem(rng32(3), "crusader", "offhand", 0, 1).stats.some((x) => x[0] === "armour")).toBe(true);
    expect(makeItem(rng32(3), "wizard", "offhand", 0, 1).stats.some((x) => x[0] === "armour")).toBe(false);
    const hit = (armour: number) => {
      const t = inFight(1, 7, ["monk"]);
      alone(t.w);
      (t.w as any).rng = () => 0.99;
      if (armour) { t.p.gear.armour = { slot: "armour", rarity: 0, name: "x", stats: [["armour", armour]] }; (t.w as any).recalc(t.p); }
      const before = t.p.hp;
      (t.w as any).hurt(t.p, 40, t.p.x + 1, t.p.y, null);
      return before - t.p.hp;
    };
    const bare = hit(0), clad = hit(30);
    expect(clad).toBeLessThan(bare);
    expect(clad).toBeGreaterThan(bare * 0.75); // a little, not a lot
  });

  it("kinds of damage: gear raises physical, bleed, poison, cold, fire or lightning damage, and each class is only offered its own kinds", () => {
    const kinds = (cls: ClassId) => { const seen = new Set<string>(); for (let i = 1; i < 400; i++) for (const [k] of makeItem(rng32(i), cls, "weapon", 2, 4).stats) seen.add(k); return seen; };
    const wiz = kinds("wizard"), cru = kinds("crusader"), ran = kinds("ranger");
    for (const k of ["cold", "fire", "shock"]) { expect(wiz.has(k)).toBe(true); expect(cru.has(k)).toBe(false); }
    expect(wiz.has("phys")).toBe(false); expect(cru.has("phys")).toBe(true);
    expect(ran.has("poison")).toBe(true); expect(ran.has("bleed")).toBe(true);
    const t = inFight(1, 7, ["wizard"]);
    alone(t.w);
    (t.w as any).rng = () => 0.99;
    const deal = (tint: number) => { const e = dummy(t.w, t.p, t.room.id, 3); (t.w as any).hitEnemy(e, 100, t.p, tint, true); return 1000 - e.hp; };
    const plain = deal(5);
    t.p.gear.weapon = { slot: "weapon", rarity: 1, name: "x", stats: [["cold", 20]] }; (t.w as any).recalc(t.p);
    expect(deal(5)).toBe(Math.round(plain * 1.2));
    expect(deal(4)).toBe(plain); // fire is not cold
  });

  it("blade damage is its own kind: it raises a Crusader's sword and Smite, not the shield bash", () => {
    const t = inFight(1, 7, ["crusader"]);
    alone(t.w);
    (t.w as any).rng = () => 0.99;
    const blow = (k: string) => { const e = dummy(t.w, t.p, t.room.id, 1.2); t.p.ready = {}; t.p.mana = 100; t.w.cast("p0", k as any, 0, e.x, e.y, e.id); return 1000 - e.hp; };
    const swing = blow("swing"), bash = blow("bash"), smite = blow("smite");
    t.p.gear.weapon = { slot: "weapon", rarity: 1, name: "x", stats: [["blade", 50]] }; (t.w as any).recalc(t.p);
    expect(blow("swing")).toBeGreaterThan(swing * 1.4);
    expect(blow("smite")).toBeGreaterThan(smite * 1.4);
    expect(blow("bash")).toBe(bash);
    expect(makeItem(rng32(1), "wizard", "weapon", 2, 4).stats.some((x) => x[0] === "blade")).toBe(false);
  });

  it("the tower hits as hard as its numbers say: a heavy enough blow kills from full, and a stun lasts as long alone as in a party", () => {
    const t = inFight(1, 7, ["wizard"], 15);
    alone(t.w);
    const w = t.w as any;
    w.ail(t.p, "stun", 1);
    expect(t.p.stunUntil - w.time).toBeCloseTo(1, 5);
    t.p.stunUntil = 0; t.p.hp = t.p.maxHp;
    const downs = t.p.stats.downs;
    t.w.telegraphs.push(w.newTelegraph({ shape: "circle", x: t.p.x, y: t.p.y, r: 3, dur: 0.05, dmg: 5000, src: 0, room: t.room.id }));
    t.step(3);
    expect(t.p.stats.downs).toBe(downs + 1);
  });

  it("an elite's traits are sent to browsers so they can be named", () => {
    const t = inFight(1);
    alone(t.w);
    const e = (t.w as any).spawnEnemy("goblin", t.room.x + 4, t.room.y + 4, t.room.id, ["swift", "hexing"]);
    const row = (t.w.common(0) as any).e.find((r: number[]) => r[0] === e.id);
    const bits = row[7] >> 12;
    expect(ELITE_TRAITS.filter((_, i) => bits & (1 << i))).toEqual(["swift", "hexing"]);
  });

  it("class trials and the fetch quest: the oath is lost by a down, the wager is won on par, the alchemist counts barrels, and the strongbox must be found and brought back", () => {
    const make = (kind: string, classes: ClassId[]) => {
      let seed = 1;
      while (!makeFloor(seed, 2).quest) seed++;
      const w = new World(seed, 2, 0);
      classes.forEach((c, i) => w.addPlayer("p" + i, "P" + i, c));
      w.step(50);
      Object.assign(w.quest!, { kind, accepted: false, done: false, given: 0 });
      const p = w.players.get("p0")!;
      p.x = w.quest!.x + 1; p.y = w.quest!.y;
      return { w, p, friend: w.players.get("p1")! };
    };
    // Oath: needs a Crusader; kept, Crusaders gain armour and the others gold; a down loses it.
    const no = make("oath", ["wizard", "monk"]);
    no.w.questAct("p0"); expect(no.w.run.trial).toBeNull();
    const oath = (down: boolean) => {
      const t = make("oath", ["crusader", "monk"]);
      t.w.questAct("p0");
      expect(t.w.run.trial).toMatchObject({ kind: "oath", until: 4, broken: false });
      const armour = t.p.st.armour, gold = t.friend.gold;
      if (down) { t.friend.hp = 1; (t.w as any).hurt(t.friend, 500, t.friend.x + 1, t.friend.y, null); }
      (t.w as any).nextFloor(); (t.w as any).nextFloor();
      return { gain: t.p.st.armour - armour, paid: t.friend.gold - gold >= QUEST.oath.gold, over: t.w.run.trial === null && t.w.run.trials.includes("oath") };
    };
    expect(oath(false)).toEqual({ gain: QUEST.oath.armour, paid: true, over: true });
    expect(oath(true)).toMatchObject({ gain: 0, over: true });
    // Wager: the floor after the one it is taken on must be finished under par.
    const wager = (quick: boolean) => {
      const t = make("wager", ["ranger"]);
      t.w.questAct("p0");
      const phys = t.p.st.phys;
      (t.w as any).nextFloor();
      (t.w as any).time += quick ? 5 : 5000;
      (t.w as any).nextFloor();
      return t.p.st.phys - phys;
    };
    expect(wager(true)).toBe(QUEST.wager.phys);
    expect(wager(false)).toBe(0);
    // Alchemy: five barrels, wherever they are, and the Wizard's elements grow at once.
    const al = make("alchemy", ["wizard"]);
    al.w.questAct("p0");
    const room = al.w.floor.rooms.find((r) => r.kind === "combat")!;
    for (let i = 0; i < QUEST.alchemy.barrels; i++) {
      expect(al.p.st.fire).toBe(0);
      const b = (al.w as any).spawnEnemy("barrel", room.focus.x + 3, room.focus.y, room.id);
      al.p.x = room.focus.x - 8; al.p.y = room.focus.y;
      (al.w as any).hitEnemy(b, 1, al.p);
    }
    expect([al.p.st.cold, al.p.st.fire, al.p.st.shock]).toEqual([QUEST.alchemy.bonus, QUEST.alchemy.bonus, QUEST.alchemy.bonus]);
    const kept = World.load(JSON.parse(JSON.stringify(al.w.save())));
    expect(kept.players.get("p0")!.st.fire).toBe(QUEST.alchemy.bonus);
    // Fetch: nothing to pick up until the deepest room is cleared; then walk over it and bring it back.
    const fe = make("fetch", ["monk"]);
    const q = fe.w.quest!;
    Object.assign(q, { fx: 0, fy: 0, froom: 0 });
    const deep = fe.w.floor.rooms.filter((r) => r.kind === "combat").sort((a, b) => b.depth - a.depth || b.id - a.id)[0];
    Object.assign(q, { fx: deep.focus.x + 1.5, fy: deep.focus.y, froom: deep.id });
    fe.w.questAct("p0"); expect(q.accepted).toBe(true);
    const home = { x: fe.p.x, y: fe.p.y };
    fe.p.x = q.fx!; fe.p.y = q.fy!;
    (fe.w as any).stepFetch(); expect(q.given).toBe(0);
    (fe.w as any).roomState[deep.id] = 2;
    (fe.w as any).stepFetch(); expect(q.given).toBe(1);
    fe.p.x = home.x; fe.p.y = home.y;
    const gold = fe.p.gold;
    fe.w.questAct("p0");
    expect(q.done).toBe(true); expect(fe.p.gold).toBeGreaterThan(gold); expect(fe.p.pending.length).toBe(1);
  });

  it("a Ranger's traps and caltrops cripple: an enemy caught moves at under half speed for 2 seconds, and a boss is not slowed", () => {
    const t = inFight(1, 7, ["ranger"]);
    alone(t.w);
    const w = t.w as any;
    // Caltrops, left by Swift Dash where the Ranger stood.
    const e = w.spawnEnemy("goblin", t.p.x + 0.3, t.p.y, t.room.id);
    e.state = "stun"; e.until = 1e9; e.hp = e.maxHp = 1000;
    const pace = w.paceOf(e);
    t.p.mana = 100;
    t.w.cast("p0", "backflip", 0, t.p.x + 3, t.p.y, 0);
    t.step(14);
    expect(w.paceOf(e) / pace).toBeCloseTo(CRIPPLE.slow, 5);
    expect(CRIPPLE.slow).toBeLessThan(0.5);
    // It wears off 2 seconds after the last touch.
    w.zones.length = 0;
    t.step(Math.ceil(CRIPPLE.secs / TICK) + 2);
    expect(w.paceOf(e)).toBeCloseTo(pace, 5);
    // A trap does the same when it is sprung.
    alone(t.w);
    t.p.ready = {}; t.p.mana = 100;
    t.w.cast("p0", "traps", 0, t.p.x + 3, t.p.y, 0);
    t.step(14);
    const trap = w.traps[0];
    const victim = w.spawnEnemy("goblin", trap.x, trap.y, t.room.id);
    victim.state = "stun"; victim.until = 1e9; victim.hp = victim.maxHp = 1000;
    const before = w.paceOf(victim);
    t.step(3);
    expect(w.paceOf(victim) / before).toBeCloseTo(CRIPPLE.slow, 5);
    // A boss is not crippled.
    const boss = w.spawnEnemy("ogre", t.p.x + 6, t.p.y, t.room.id);
    w.cripple(boss);
    expect(boss.st.crippleUntil).toBeUndefined();
  });

  it("the icicle slows what it chills by about a third", () => {
    const t = inFight(1, 7, ["wizard"]);
    alone(t.w);
    const e = dummy(t.w, t.p, t.room.id, 3);
    const pace = (t.w as any).paceOf(e);
    e.st.chillUntil = 1e9;
    expect((t.w as any).paceOf(e) / pace).toBeCloseTo(0.65, 5);
  });

  it("potions are a find, not a given: a small chest holds one four times in ten, and a health potion about one time in seven", () => {
    let health = 0, mana = 0;
    const n = 400;
    for (let seed = 1; seed <= n; seed++) {
      const w = new World(seed, 1, 0), p = w.addPlayer("p0", "A", "crusader");
      if (!w.floor.chest) continue;
      p.potions = 0; p.manaPots = 0;
      p.x = w.floor.chest.x + 1; p.y = w.floor.chest.y;
      (w as any).roomState[w.floor.chest.room] = 2;
      w.act("p0");
      health += p.potions; mana += p.manaPots;
    }
    expect((health + mana) / n).toBeGreaterThan(0.3); expect((health + mana) / n).toBeLessThan(0.5);
    expect(health / n).toBeGreaterThan(0.08); expect(health / n).toBeLessThan(0.2);
    expect(POTION_LOOT.health).toBeLessThan(0.5);
  });

  it("a Ranger's trap that nothing steps on is gone after 12 seconds", () => {
    const t = inFight(1, 7, ["ranger"]);
    alone(t.w);
    t.p.mana = 100;
    t.w.cast("p0", "traps", 0, t.p.x + 3, t.p.y, 0);
    t.step(20);
    expect((t.w as any).traps.length).toBe(2);
    t.step(Math.ceil(11 / TICK));
    expect((t.w as any).traps.length).toBe(0);
  });

  it("the lift charges gold to bring back the fallen: their own purse first, the living share the rest; too poor and they stay a ghost; a late joiner comes in free; a Monk's Resurrection is free", () => {
    const party = () => {
      const w = new World(7, 3, 0);
      const a = w.addPlayer("a", "A", "crusader"), b = w.addPlayer("b", "B", "ranger"), c = w.addPlayer("c", "C", "monk");
      w.step(50);
      (w as any).time += 1e5; // a slow floor: no gold for beating par to muddy the sums
      return { w, a, b, c };
    };
    const cost = REVIVE.gold + REVIVE.goldPerFloor * 3;
    // Enough between them: the fallen pays what they have, the other two split the rest.
    const t = party();
    expect(t.w.reviveCost).toBe(cost);
    t.a.state = "ghost"; t.a.fell = true; t.a.gold = 20; t.b.gold = 100; t.c.gold = 10;
    (t.w as any).nextFloor();
    expect(t.a.state).toBe("alive"); expect(t.a.gold).toBe(0);
    expect(t.c.gold).toBe(0);                       // all the poorer friend had
    expect(t.b.gold).toBe(100 - (cost - 20 - 10));  // the richer one covers the rest
    // Not enough: nobody pays and the ghost stays a ghost on the next floor.
    const poor = party();
    poor.a.state = "ghost"; poor.a.fell = true; poor.a.gold = 5; poor.b.gold = 5; poor.c.gold = 5;
    (poor.w as any).nextFloor();
    expect(poor.a.state).toBe("ghost"); expect([poor.a.gold, poor.b.gold, poor.c.gold]).toEqual([5, 5, 5]);
    // Someone who joined in the middle of a floor watches as a ghost and walks in free.
    const late = party();
    const d = late.w.addPlayer("d", "D", "wizard", true);
    d.gold = 0; for (const o of [late.a, late.b, late.c]) o.gold = 0;
    (late.w as any).nextFloor();
    expect(d.state).toBe("alive");
    // A Monk's Resurrection costs nothing, and the one brought back owes nothing at the lift.
    const res = party();
    res.a.state = "ghost"; res.a.fell = true; res.a.x = res.c.x + 1; res.a.y = res.c.y;
    const gold = [res.a.gold, res.b.gold, res.c.gold];
    res.w.cast("c", "resurrect", 0, res.a.x, res.a.y, 0);
    expect(res.a.state).toBe("alive"); expect(res.a.fell).toBe(false);
    (res.w as any).nextFloor();
    expect([res.a.gold, res.b.gold, res.c.gold].map((g, i) => g - gold[i]).every((d2) => d2 >= 0)).toBe(true);
  });

  it("a Crusader is made tough by what he wears: bare, he stops little; in mail with a shield, a great deal more", () => {
    const stop = (dress: boolean) => {
      const t = inFight(1, 7, ["crusader"]);
      if (dress) { t.p.gear.armour = makeItem(rng32(1), "crusader", "armour", 2, 5); t.p.gear.offhand = makeItem(rng32(2), "crusader", "offhand", 2, 5); (t.w as any).recalc(t.p); }
      const a = (t.w as any).armourOf(t.p);
      return a / (a + 115);
    };
    expect(stop(false)).toBeLessThan(0.16);
    expect(stop(true)).toBeGreaterThan(0.3);
  });

  it("room twists start on floor 1: about a third of its fights after the first have one, such as Spike Floor or Darkness", () => {
    let twisted = 0, rooms = 0;
    const seen = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) {
      const plan = planFloor(rng32(seed), 4, 1);
      expect(plan[0].mod).toBe("");
      for (const x of plan.slice(1)) { rooms++; if (x.mod) { twisted++; seen.add(x.mod); } }
    }
    expect(twisted / rooms).toBeGreaterThan(0.25); expect(twisted / rooms).toBeLessThan(0.45);
    expect(seen.has("spikes")).toBe(true); expect(seen.has("dark")).toBe(true);
    expect(seen.has("ward")).toBe(false); expect(seen.has("vanguard")).toBe(false);
  });

  it("a room with no reward leaves no chest", () => {
    const t = inFight(1);
    t.w.rewards[t.room.id] = "";
    clear(t);
    expect(t.w.chests.length).toBe(0);
  });

  it("a champion room is one wave led by an elite with two traits and far more health, and its chest holds Rare or better", () => {
    const t = inFight(1, 7, [], 2);
    const w = t.w;
    // inFight walked into the first fight room; find out what a champion room does by making this one.
    const w2 = new World(7, 2, 0);
    const p = w2.addPlayer("a", "A", "crusader");
    const room = w2.floor.rooms.find((r) => w2.rewards[r.id] === "champion")!;
    p.x = room.x + room.w / 2 + 2.2; p.y = room.y + room.h / 2 + 0.5;
    for (let i = 1; i < 30; i++) w2.step(i * 50);
    const champ = w2.enemies.find((e) => e.champion)!;
    expect(champ.elite!.length).toBe(2);
    expect(champ.maxHp).toBeGreaterThan(ENEMIES[champ.type].hp * 5);
    for (const e of [...w2.enemies]) (w2 as any).killEnemy(e, p);
    for (let i = 30; i < 80; i++) { for (const e of [...w2.enemies]) (w2 as any).killEnemy(e, p); p.hp = p.maxHp; w2.step(i * 50); }
    expect(w2.chests[0].kind).toBe("champion");
    p.x = w2.chests[0].x; p.y = w2.chests[0].y + 1;
    w2.act("a");
    expect(p.pending[0].cards.every((c) => c.kind === "gear" && c.item.rarity >= 2)).toBe(true);
    void w;
  });

  it("elites: shielded ones take less, swift ones are faster, splitting ones leave sluglings", () => {
    const { w, p, room } = inFight(1);
    alone(w);
    (w as any).rng = () => 0.99;
    w.locked.add(room.id);
    const shielded = (w as any).spawnEnemy("orc", p.x + 1.2, p.y, room.id, ["shielded", "splitting"]);
    expect(shielded.maxHp).toBe(180);
    shielded.state = "stun"; shielded.until = 1e9; (w as any).history = [];
    w.cast("p0", "swing", 0, 0, 0, 0);
    expect(180 - shielded.hp).toBe(Math.round(14 * 0.6 * 1.2));
    const swift = (w as any).spawnEnemy("goblin", p.x + 5, p.y, room.id, ["swift"]);
    expect((w as any).paceOf(swift)).toBeCloseTo(3.5 * 1.35);
    (w as any).killEnemy(shielded, p);
    expect(w.enemies.filter((e) => e.type === "slugling").length).toBe(2);
  });

  it("room modifiers: Stampede is all chargers, Third Wave adds a wave and a chest, Volatile enemies burst", () => {
    const stampede = new World(7, 1, 0);
    const p = stampede.addPlayer("a", "A", "crusader");
    const room = stampede.floor.rooms.find((r) => r.kind === "combat")!;
    stampede.mods[room.id] = "stampede";
    p.x = room.x + room.w / 2 + 2.2; p.y = room.y + room.h / 2 + 0.5;
    for (let i = 1; i < 30; i++) stampede.step(i * 50);
    expect(stampede.enemies.length).toBeGreaterThan(1);
    expect(stampede.enemies.every((e) => e.type === "orc")).toBe(true);

    const t = inFight(1);
    alone(t.w);
    t.w.mods[t.room.id] = "volatile";
    const e = (t.w as any).spawnEnemy("goblin", t.p.x + 1, t.p.y, t.room.id);
    (t.w as any).killEnemy(e, t.p);
    expect(t.w.telegraphs.length).toBe(1);
    expect(t.w.telegraphs[0].dur).toBeGreaterThanOrEqual(0.8);

    for (let seed = 1; seed <= 60; seed++) for (let floor = 2; floor <= 4; floor++) {
      const w = new World(seed, floor, 0);
      w.mods.forEach((m, i) => { if (m === "third") expect(w.rewards[i]).toBeTruthy(); });
    }
  });

  it("the shops sell gear for gold: buying wears it and takes it off the shelf", () => {
    // The very first shop of the run has no gear at all.
    expect(new World(7, 1, 0).addPlayer("a", "A", "ranger").stock.length).toBe(0);
    const w = new World(7, 3, 0);
    const p = w.addPlayer("a", "A", "ranger");
    expect(p.stock.length).toBe(3);
    p.x = w.floor.shop!.x + 1; p.y = w.floor.shop!.y + 1;
    p.gold = 10;
    w.buy("a", "gear:0");
    expect(p.stock[0].sold).toBe(false);
    p.gold = 500;
    w.buy("a", "gear:0");
    expect(p.stock[0].sold).toBe(true);
    expect(p.gold).toBe(500 - p.stock[0].price);
    expect(p.gear[p.stock[0].item.slot]).toBe(p.stock[0].item);
    w.buy("a", "gear:0");
    expect(p.gold).toBe(500 - p.stock[0].price);
    expect(new World(7, 3, 0).addPlayer("b", "B", "monk").stock.length).toBe(3);
  });

  it("a new weapon has a look of its own, by class and rarity", () => {
    for (const cls of ["crusader", "monk", "ranger", "wizard"] as ClassId[]) for (const rarity of [0, 1, 2, 3] as const) {
      expect(WEAPON_LOOKS[cls][rarity]).toContain(makeItem(() => 0.5, cls, "weapon", rarity, 1).look);
    }
    expect(makeItem(() => 0.5, "monk", "armour", 1, 1).look).toBeUndefined();
  });

  it("choosing a piece of gear wears it, and its bonuses apply", () => {
    const { w, p, room } = inFight(1);
    alone(w);
    (w as any).rng = () => 0.99;
    p.pending.push({ id: 900, what: "gear", gold: 20, cards: [{ kind: "gear", item: { slot: "weapon", rarity: 1, name: "Sharp Arming Sword", stats: [["basic", 50]] } }] });
    w.pick("p0", 900, 0);
    expect(p.gear.weapon!.name).toBe("Sharp Arming Sword");
    expect(p.pending.length).toBe(0);
    const e = dummy(w, p, room.id, 1.2, "goblin");
    w.cast("p0", "swing", 0, 0, 0, 0);
    expect(1000 - e.hp).toBe(Math.round(14 * 1.5 * 1.2));
  });

  it("taking the gold instead pays the gold, and a replaced piece goes to the backpack", () => {
    const { w, p } = inFight(1);
    const item = (name: string): Item => ({ slot: "armour", rarity: 2, name, stats: [["hp", 20]] });
    p.pending.push({ id: 1, what: "gear", gold: 20, cards: [{ kind: "gear", item: item("A") }] }, { id: 2, what: "gear", gold: 20, cards: [{ kind: "gear", item: item("B") }] }, { id: 3, what: "gear", gold: 20, cards: [{ kind: "gear", item: item("C") }] });
    const gold = p.gold;
    w.pick("p0", 1, -1);
    expect(p.gold).toBe(gold + 20);
    w.pick("p0", 2, 0);
    expect(p.maxHp).toBe(180);
    expect(p.hp).toBe(180);
    w.pick("p0", 3, 0);
    expect(p.gear.armour!.name).toBe("C");
    expect(p.gold).toBe(gold + 20);
    expect(p.bag.map((it) => it.name)).toEqual(["B"]);
  });

  it("the backpack holds six pieces: keep loot in it, swap a piece with what you wear, scrap it or put it down; when it is full a replaced piece is scrapped", () => {
    const { w, p } = inFight(1);
    w.locked.clear();
    const item = (name: string, slot: "armour" | "weapon" = "armour"): Item => ({ slot, rarity: 1, name, stats: [["hp", 10]] });
    p.pending.push({ id: 1, what: "gear", gold: 0, all: true, cards: ["A", "B", "C", "D", "E", "F", "G", "H"].map((n) => ({ kind: "gear" as const, item: item(n) })) });
    for (let i = 0; i < 7; i++) w.pick("p0", 1, 0, false, true);
    expect(p.bag.length).toBe(BAG_SLOTS);
    expect(p.pending[0].cards.length).toBe(2); // the seventh did not fit, and stays in the chest
    w.bagAct("p0", 0, "wear");
    expect(p.gear.armour!.name).toBe("A"); expect(p.bag.length).toBe(5);
    w.bagAct("p0", 0, "wear");
    expect(p.gear.armour!.name).toBe("B"); expect(p.bag[0].name).toBe("A"); expect(p.bag.length).toBe(5);
    const gold = p.gold;
    w.bagAct("p0", 0, "scrap");
    expect(p.gold).toBeGreaterThan(gold); expect(p.bag.length).toBe(4);
    w.bagAct("p0", 0, "drop");
    expect(p.bag.length).toBe(3); expect(w.drops.length).toBe(1);
    // Wearing loot sends the old piece to the backpack while there is room, and scraps it when there is not.
    w.pick("p0", 1, 0); expect(p.bag.length).toBe(4);
    while (p.bag.length < BAG_SLOTS) p.bag.push(item("x"));
    const before = p.gold;
    w.pick("p0", 1, 0);
    expect(p.bag.length).toBe(BAG_SLOTS); expect(p.gold).toBeGreaterThan(before);
    const again = World.load(JSON.parse(JSON.stringify(w.save())));
    expect(again.players.get("p0")!.bag.length).toBe(BAG_SLOTS);
  });

  it("barrels: any hit sets one off; powder hurts enemies and players in reach, frost freezes enemies and slows players, and one barrel sets off the next", () => {
    BARREL.chance = 1;
    try {
      const t = inFight(1, 7, ["ranger"]);
      const barrels = t.w.enemies.filter((e) => e.type === "barrel" || e.type === "frostbarrel");
      expect(barrels.length).toBeGreaterThanOrEqual(BARREL.count[0]); expect(barrels.length).toBeLessThanOrEqual(BARREL.count[1]);
      for (const b of barrels) expect(blocked(t.w.floor, new Set(), b.x, b.y)).toBe(false);
      // They are not part of the fight: with every real enemy dead the room opens, and the barrels go with it.
      for (let i = 0; i < 4000 && t.w.locked.size; i++) { for (const e of [...t.w.enemies]) if (e.type !== "barrel" && e.type !== "frostbarrel") (t.w as any).killEnemy(e, t.p); t.step(1); }
      expect(t.w.locked.size).toBe(0);
      expect(t.w.enemies.length).toBe(0);
    } finally { BARREL.chance = 0; }
    const t = inFight(1, 7, ["ranger"]);
    alone(t.w);
    const at = { x: t.room.x + t.room.w / 2, y: t.room.y + t.room.h / 2 };
    const spawn = (type: EnemyType, dx: number) => { const e = (t.w as any).spawnEnemy(type, at.x + dx, at.y, t.room.id); e.state = "stun"; e.until = 1e9; return e; };
    // Powder: the orc beside it and the player beside it are both hurt; the far orc is not; the second barrel follows.
    const powder = spawn("barrel", 0), near = spawn("orc", 1.5), far = spawn("orc", 8), next = spawn("frostbarrel", -2.2), chilled = spawn("orc", -3.5);
    near.hp = near.maxHp = far.hp = far.maxHp = chilled.hp = chilled.maxHp = 1000;
    t.p.x = at.x; t.p.y = at.y + 1.5; t.p.hp = t.p.maxHp;
    (t.w as any).hitEnemy(powder, 1, t.p);
    expect(t.w.enemies.includes(powder)).toBe(false);
    expect(near.hp).toBeLessThan(1000); expect(far.hp).toBe(1000);
    expect(t.p.hp).toBeLessThan(t.p.maxHp);
    expect(t.w.enemies.includes(next)).toBe(true);
    t.step(6);
    expect(t.w.enemies.includes(next)).toBe(false);
    // Frost: the orc in reach is frozen and the player is slowed almost to a stop.
    expect(chilled.st.frozenUntil).toBeGreaterThan((t.w as any).time);
    expect(t.p.slowBy).toBe(BARREL.chill);
    expect(t.w.full().areas).toBeDefined();
  });

  it("quick enemies turn up on every floor: about one in five of those that wind up, with a shorter warning (never under 0.4 s) and a faster walk; never slimes, elites or bosses", () => {
    let quick = 0, all = 0;
    for (const floor of [1, 6, 11]) {
      const t = inFight(1, 7, ["crusader"], floor);
      alone(t.w);
      for (let i = 0; i < 300; i++) {
        const type = LEVEL_FOES[Math.floor((floor - 1) / 5)][(["lunge", "charge", "cast"] as const)[i % 3]];
        const e = (t.w as any).spawnEnemy(type, t.room.x + 3, t.room.y + 3, t.room.id);
        all++;
        if (e.quick) { quick++; expect((t.w as any).warnOf(e)).toBeCloseTo(Math.max(QUICK.least, ENEMIES[type].warn * QUICK.warn), 5); }
        else expect((t.w as any).warnOf(e)).toBe(ENEMIES[type].warn);
      }
      const slime = (t.w as any).spawnEnemy(LEVEL_FOES[Math.floor((floor - 1) / 5)].big, t.room.x + 3, t.room.y + 3, t.room.id);
      expect(slime.quick).toBeUndefined();
      const elite = (t.w as any).spawnEnemy(LEVEL_FOES[0].lunge, t.room.x + 3, t.room.y + 3, t.room.id, ["swift"]);
      expect(elite.quick).toBeUndefined();
    }
    expect(quick / all).toBeGreaterThan(0.13); expect(quick / all).toBeLessThan(0.27);
    expect(QUICK.least).toBeGreaterThanOrEqual(0.4);
  });

  it("enemy damage has one dial: every hit is the enemy's number times DMG_ALL, growing with the floor", () => {
    const t = inFight(1, 7, ["crusader"], 1);
    expect((t.w as any).scaleDmg(10)).toBeCloseTo(10 * DMG_ALL, 5);
    expect(DMG_ALL).toBeGreaterThan(1);
  });

  it("a Crusader's sword shoves what it hits back a very little", () => {
    const t = inFight(1);
    alone(t.w);
    const e = dummy(t.w, t.p, t.room.id, 1.2);
    const x = e.x;
    t.w.cast("p0", "swing", 0, e.x, e.y, 0);
    expect(e.x - x).toBeCloseTo(SWING_PUSH, 2);
    expect(e.hp).toBeLessThan(1000);
  });

  it("stuns, roots, silences and bleeds: each does what it says, a stun cannot follow a stun, and the palm cleans them off", () => {
    const t = inFight(1, 7, ["wizard"], 6);
    alone(t.w);
    const w = t.w as any, p = t.p;
    p.hp = p.maxHp = 500; p.mana = 100;
    // Root: no walking, no rolling; abilities still work.
    w.ail(p, "root", 2);
    expect(w.speedOf(p)).toBe(0);
    t.w.roll("p0"); expect(p.rollUntil).toBe(0);
    t.w.cast("p0", "blink", 0, p.x + 3, p.y, 0); expect(p.mana).toBeLessThan(100);
    p.rootUntil = 0;
    // Silence: the basic attack works, nothing else does, and a held spell is cut short.
    p.mana = 100; p.ready = {};
    w.ail(p, "silence", 2);
    t.w.cast("p0", "eruption", 0, p.x + 3, p.y, 0); expect(p.mana).toBe(100);
    t.w.channel("p0", "flame", true); expect(p.chan).toBeNull();
    const e = dummy(t.w, p, t.room.id, 3);
    t.w.cast("p0", "icicle", 0, e.x, e.y, 0);
    t.step(8); expect(e.hp).toBeLessThan(1000);
    p.silenceUntil = 0;
    // Stun: nothing at all, and no second stun straight after.
    w.ail(p, "stun", 1);
    const until = p.stunUntil;
    expect(w.speedOf(p)).toBe(0);
    p.ready = {}; const hp = e.hp;
    t.w.cast("p0", "icicle", 0, e.x, e.y, 0); t.step(8); expect(e.hp).toBe(hp);
    t.step(20);
    w.ail(p, "stun", 1); expect(p.stunUntil).toBe(until);
    // Bleed: damage each second for its length.
    const before = p.hp;
    w.ail(p, "bleed", 3);
    t.step(Math.ceil(3.6 / TICK));
    expect(before - p.hp).toBeGreaterThanOrEqual(3 * Math.floor(w.scaleDmg(AIL.bleedDmg)));
    expect(before - p.hp).toBeLessThanOrEqual(4 * Math.ceil(w.scaleDmg(AIL.bleedDmg)));
  });

  it("who does what: chargers stun, crypt and crown lungers bleed, necromancers silence, cultists root; elite traits do the same for longer; bosses roar, chain and hex", () => {
    for (const [type, ail] of [["orc", "stun"], ["hollow", "stun"], ["chort", "stun"], ["skelet", "bleed"], ["wogol", "bleed"], ["necromancer", "silence"], ["cultist", "root"]] as const) expect(ENEMIES[type].ail).toBe(ail);
    expect(ENEMIES.goblin.ail).toBeUndefined();
    const t = inFight(1, 7, ["crusader"], 1);
    alone(t.w);
    const w = t.w as any;
    const orc = w.spawnEnemy("orc", t.room.x + 4, t.room.y + 4, t.room.id);
    expect(w.ailOf(orc)).toEqual({ ail: "stun", ailSecs: AIL.stun[0] });
    const elite = w.spawnEnemy("goblin", t.room.x + 4, t.room.y + 4, t.room.id, ["hexing"]);
    expect(w.ailOf(elite)).toEqual({ ail: "silence", ailSecs: AIL.silence[1] });
    // A blast that lands leaves its mark; one that is dodged does not.
    alone(t.w);
    const land = (roll: boolean) => {
      t.p.hp = t.p.maxHp; t.p.rootUntil = 0; t.p.rollUntil = roll ? 1e9 : 0;
      t.w.telegraphs.push(w.newTelegraph({ shape: "circle", x: t.p.x, y: t.p.y, r: 2, dur: 0.05, dmg: 5, src: 0, room: t.room.id, ail: "root", ailSecs: 2 }));
      t.step(3);
      return t.p.rootUntil > w.time;
    };
    expect(land(true)).toBe(false);
    expect(land(false)).toBe(true);
    // Bosses: every boss can roar and chain; only the casters hex.
    const seen = new Set<string>();
    for (const seed of [3, 11]) {
      const bw = new World(seed, 5, 0), bp = bw.addPlayer("p0", "A", "crusader"), br = bw.floor.rooms[bw.floor.boss!.room];
      bp.x = br.x + br.w / 2; bp.y = br.y + br.h / 2 + 6;
      let ms = 0;
      const b = { w: bw, p: bp, step: (n = 1) => { for (let i = 0; i < n; i++) bw.step((ms += 50)); }, boss: null as any };
      b.step(40); b.boss = bw.enemies.find((e) => e.boss)!;
      b.p.invulnUntil = 1e9; b.boss.boss!.phase = 3;
      // It never sticks in a wind-up: no wind-up lasts five seconds.
      let wound = 0, longest = 0;
      for (let i = 0; i < 3000; i++) { b.step(1); wound = b.boss.state === "wind" ? wound + 1 : 0; longest = Math.max(longest, wound); for (const tg of b.w.telegraphs) if ((tg as any).ail) seen.add((tg as any).ail); }
      expect(longest).toBeLessThan(100);
    }
    expect(seen.has("stun")).toBe(true); expect(seen.has("root")).toBe(true); expect(seen.has("bleed")).toBe(true);
  });

  it("the slot machine: three of a kind comes up on fewer than three spins in ten, and the chances add up to one", () => {
    expect(SLOT_WINS.reduce((a, x) => a + x.chance, 0)).toBeCloseTo(1, 6);
    expect(SLOT_WINS.filter((x) => x.reel !== undefined).reduce((a, x) => a + x.chance, 0)).toBeLessThan(0.3);
    expect(SLOT_WINS[0].chance).toBeGreaterThanOrEqual(0.5);
  });

  it("some enemies slow you: a shaman's blast, a frost zombie's touch and a magma blob's touch", () => {
    for (const type of ["shaman", "frostzombie", "magma"] as EnemyType[]) expect(ENEMIES[type].slow).toBe(true);
    const t = inFight(1, 7, ["crusader"], 6);
    alone(t.w);
    const fast = (t.w as any).speedOf(t.p);
    const z = (t.w as any).spawnEnemy("frostzombie", t.p.x + 0.5, t.p.y, t.room.id);
    z.state = "chase"; z.until = 0;
    t.step(10);
    expect(t.p.hp).toBeLessThan(t.p.maxHp);
    expect((t.w as any).speedOf(t.p)).toBeCloseTo(fast * SLOWED.by, 5);
    alone(t.w);
    t.step(Math.ceil(SLOWED.secs / TICK) + 2);
    expect((t.w as any).speedOf(t.p)).toBeCloseTo(fast, 5);
  });

  it("gear changes health, mana, speed and cooldowns", () => {
    const { w, p, say } = inFight(1, 7, ["wizard"]);
    alone(w);
    p.gear = { armour: { slot: "armour", rarity: 2, name: "x", stats: [["haste", 50], ["mana", 40]] }, weapon: { slot: "weapon", rarity: 2, name: "y", stats: [["speed", 100], ["ease", 100]] } };
    (w as any).recalc(p);
    expect((w as any).manaOf(p)).toBe(170);
    expect(p.st.ease).toBe(40); // capped
    w.cast("p0", "icicle", 0, 0, 0, 0);
    expect(p.ready.icicle! - w.time).toBeCloseTo(0.25);
    w.cast("p0", "blink", 0, 0, 0, 0);
    expect(p.ready.blink! - w.time).toBeCloseTo(7 / 1.4);
    expect((w as any).speedOf(p)).toBeCloseTo(4.6 * 1.5);
    void say;
  });

  it("a Lesser Blessing lasts the run, and nobody holds more than six", () => {
    const { w, p } = inFight(1);
    for (let i = 0; i < 8; i++) { p.pending.push({ id: 50 + i, what: "sigil", gold: 20, cards: [{ kind: "sigil", id: "vigor" }] }); w.pick("p0", 50 + i, 0); }
    expect(p.sigils.length).toBe(6);
    expect(p.maxHp).toBe(Math.round(150 * 1.72));
    (w as any).grant(p, "sigil");
    expect(p.pending.length).toBe(0); // paid in gold instead
  });

  it("every player is offered a Legendary by their first gear reward on floor 2, and not on floor 1", () => {
    const one = inFight(1);
    for (let i = 0; i < 20; i++) (one.w as any).grant(one.p, "gear");
    expect(one.p.pending.some((x) => x.cards.some((c) => c.kind === "gear" && c.item.rarity === 3))).toBe(false);
    const two = inFight(1, 7, [], 2);
    (two.w as any).grant(two.p, "gear");
    expect(two.p.pending[0].cards.filter((c) => c.kind === "gear" && c.item.rarity === 3).length).toBe(1);
  });

  it("Last Stand saves you once per room", () => {
    const { w, p } = inFight(2);
    p.gear = { armour: { slot: "armour", rarity: 3, name: "Last Stand", stats: [], legend: "stand" } };
    (w as any).recalc(p);
    (w as any).hurt(p, 9999, p.x + 1, p.y);
    expect(p.hp).toBe(1);
    expect(p.state).toBe("alive");
    (w as any).time += 3;
    (w as any).hurt(p, 9999, p.x + 1, p.y);
    expect(p.state).toBe("downed");
  });

  it("Powderkeg Plate: an enemy you kill hurts the ones next to it, and blasts do not set each other off", () => {
    const { w, p, room } = inFight(1);
    alone(w);
    p.gear = { armour: { slot: "armour", rarity: 3, name: "Powderkeg Plate", stats: [], legend: "boom" } };
    (w as any).recalc(p);
    const a = dummy(w, p, room.id, 1.2, "goblin", 5), b = dummy(w, p, room.id, 2.2, "goblin", 6), c = dummy(w, p, room.id, 3.5, "goblin", 1000);
    a.maxHp = 100; b.maxHp = 100;
    w.cast("p0", "swing", 0, 0, 0, 0);
    expect(w.enemies.includes(a)).toBe(false);
    expect(w.enemies.includes(b)).toBe(false); // killed by the blast
    expect(c.hp).toBe(1000 - 24); // one blast only: b's death did not blast again
  });

  it("a saved run keeps gear, Lesser Blessings and waiting rewards", () => {
    const { w, p } = inFight(1);
    p.gear = { weapon: { slot: "weapon", rarity: 1, name: "Sharp Arming Sword", stats: [["basic", 10]] } };
    p.sigils = ["haste"];
    (w as any).grant(p, "gear");
    const again = World.load(JSON.parse(JSON.stringify(w.save()))).players.get("p0")!;
    expect(again.gear.weapon!.name).toBe("Sharp Arming Sword");
    expect(again.st.haste).toBe(6);
    expect(again.pending.length).toBe(1);
  });

  it("items read in plain words", () => {
    expect(itemLines({ slot: "weapon", rarity: 3, name: "First Word", stats: [["basic", 4]], legend: "opener" })).toEqual(["+4% basic attack damage", "Your first hit on an unhurt enemy deals double damage", "+6% movement speed"]);
  });
});

/** A world with players in the first fight room, which has the given modifier and no chest promised. Doors shut, first wave out. */
function modRoom(mod: RoomMod, players = 1, floorNo = 2, classes: ClassId[] = [], seed = 7) {
  const w = new World(seed, floorNo, 0);
  for (let i = 0; i < players; i++) w.addPlayer("p" + i, "P" + i, classes[i] ?? "crusader");
  // A room with an open middle: a doughnut cannot hold a ring, a circle or a crystal.
  const room = w.floor.rooms.find((r) => r.kind === "combat" && !r.hole)!;
  w.mods = w.mods.map(() => "");
  w.rewards[room.id] = ""; w.mods[room.id] = mod;
  let ms = 0;
  const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); };
  const p = w.players.get("p0")!;
  const cx = room.x + room.w / 2, cy = room.y + room.h / 2;
  p.x = cx + 6; p.y = cy + 0.5;
  step(24);
  /** Kill everything that has to die, tick by tick, until the room opens or `ticks` run out. */
  const purge = (ticks = 4000, spare: (e: any) => boolean = (e) => !!e.runner) => {
    for (let i = 0; i < ticks && w.locked.size; i++) {
      for (const e of [...w.enemies]) if (!spare(e)) (w as any).killEnemy(e, p);
      for (const q of w.players.values()) q.hp = q.maxHp;
      step(1);
    }
  };
  return { w, step, room, p, cx, cy, purge, state: () => (w as any).modState.get(room.id) };
}

describe("forks and shrines", () => {
  it("a fork is two dead-end fights off the same room, never on floor 1; a shrine only on the second and fourth floor of a level", () => {
    let forks = 0, shrines = 0;
    for (let seed = 1; seed <= 120; seed++) for (let floor = 1; floor <= 5; floor++) {
      const f = makeFloor(seed, floor);
      if (f.fork) {
        forks++;
        expect(floor).toBeGreaterThan(1);
        const [a, b] = f.fork.map((id) => f.rooms[id]);
        expect(a.kind).toBe("combat"); expect(b.kind).toBe("combat");
        expect(a.links.length).toBe(1); expect(b.links.length).toBe(1);
        expect(a.links[0]).toBe(b.links[0]);
        expect(f.elevator.room !== a.id && f.elevator.room !== b.id).toBe(true);
      }
      if (f.shrine) { shrines++; expect(floor === 2 || floor === 4).toBe(true); expect(f.rooms[f.shrine.room].kind).toBe("shrine"); }
      const seen = reachable(f);
      for (const r of f.rooms) expect(seen.has(Math.floor(r.focus.x) + Math.floor(r.focus.y) * MAP_W)).toBe(true);
    }
    expect(forks).toBeGreaterThan(60);
    expect(shrines).toBeGreaterThan(60);
  });

  /** The first world with a fork. */
  function forked() {
    for (let seed = 1; ; seed++) { const w = new World(seed, 2, 0); if (w.floor.fork) return w; }
  }

  it("the two rooms of a fork promise different chests, and walking into one seals the other for good", () => {
    const w = forked();
    const [a, b] = w.floor.fork!;
    expect(w.rewards[a]).toBeTruthy(); expect(w.rewards[b]).toBeTruthy();
    expect(w.rewards[a]).not.toBe(w.rewards[b]);
    const p = w.addPlayer("p0", "P", "crusader");
    const room = w.floor.rooms[a];
    p.x = room.x + room.w / 2 + 2.2; p.y = room.y + room.h / 2 + 0.5;
    let ms = 0;
    w.step((ms += 50));
    expect(w.roomState[a]).toBe(1);
    expect(w.roomState[b]).toBe(3);
    expect(w.rewards[b]).toBe("");
    const other = w.floor.rooms[b], door = other.doors[0];
    // The sealed room's doorway cannot be walked through.
    const i = [...w.floor.door].findIndex((d) => d === b);
    expect(blocked(w.floor, w.shut, (i % MAP_W) + 0.5, Math.floor(i / MAP_W) + 0.5)).toBe(true);
    expect(door).toBeTruthy();
    for (let n = 0; n < 4000 && w.locked.size; n++) { for (const e of [...w.enemies]) (w as any).killEnemy(e, p); p.hp = p.maxHp; w.step((ms += 50)); }
    expect(w.roomState[b]).toBe(3);
    // A run picked up from a save keeps the fork taken.
    const again = World.load(JSON.parse(JSON.stringify(w.save())));
    expect(again.roomState[b]).toBe(3);
    expect(again.shut.has(b)).toBe(true);
  });

  /** A world whose floor has a shrine, with one player standing at it. */
  function atShrine(cls: ClassId = "crusader") {
    for (let seed = 1; ; seed++) {
      const w = new World(seed, 2, 0);
      if (!w.floor.shrine) continue;
      const p = w.addPlayer("p0", "P", cls);
      p.x = w.floor.shrine.x; p.y = w.floor.shrine.y + 1;
      return { w, p };
    }
  }

  it("every shrine makes three different offerings, of Lesser Blessings or blessings and never gear, and shrines differ from each other", () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const offers = shrineOffers(rng32(seed), 2);
      expect(offers.length).toBe(3);
      expect(new Set(offers.map((o) => o.what)).size).toBe(3);
      for (const o of offers) {
        expect(o.what === "sigil" || o.what in BLESSINGS).toBe(true);
        if (o.what === "sigil") expect(o.pay).toBe("gold");
        expect(o.price).toBeGreaterThan(0);
      }
      kinds.add(offers.map((o) => o.what + o.pay).join());
    }
    expect(kinds.size).toBeGreaterThan(50);
  });

  it("a blessing bought with gold changes your numbers for five fights and then wears off; one offering each per shrine", () => {
    const { w, p } = atShrine();
    w.offers = [{ what: "swift", pay: "gold", price: 33 }, { what: "sigil", pay: "gold", price: 77 }, { what: "vigor", pay: "blood", price: 15 }];
    p.gold = 10;
    w.buy("p0", "shrine:0");
    expect(p.bless.length).toBe(0);
    p.gold = 200;
    w.buy("p0", "shrine:0");
    expect(p.gold).toBe(167);
    expect(p.bless).toEqual([{ id: "swift", left: BLESS_FIGHTS }]);
    expect(p.st.haste).toBe(15);
    expect(p.pending.length).toBe(0); // no gear, ever
    w.buy("p0", "shrine:1");
    expect(p.pending.length).toBe(0);
    for (let i = 0; i < BLESS_FIGHTS - 1; i++) (w as any).wearBlessings();
    expect(p.st.haste).toBe(15);
    (w as any).wearBlessings();
    expect(p.bless.length).toBe(0);
    expect(p.st.haste).toBe(0);
    (w as any).nextFloor();
    expect(p.shrineUsed).toBe(false);
  });

  it("a blood price takes a share of your health but never your last; a Lesser Blessing offering gives a pick of Lesser Blessings", () => {
    const { w, p } = atShrine();
    w.offers = [{ what: "vigor", pay: "blood", price: 15 }, { what: "sigil", pay: "gold", price: 77 }, { what: "might", pay: "gold", price: 33 }];
    p.hp = Math.round(p.maxHp * 0.1);
    w.buy("p0", "shrine:0");
    expect(p.bless.length).toBe(0);
    p.hp = p.maxHp;
    const before = p.maxHp;
    w.buy("p0", "shrine:0");
    expect(p.maxHp).toBe(Math.round(before * 1.25));
    expect(p.hp).toBe(before - Math.round(before * 0.15) + (p.maxHp - before));
    const other = atShrine();
    other.w.offers = w.offers;
    other.p.gold = 100;
    other.w.buy("p0", "shrine:1");
    expect(other.p.pending[0].what).toBe("sigil");
  });

  it("Stoneskin cuts the damage you take by a fifth", () => {
    const { w, p } = atShrine("wizard");
    const hit = () => { p.hp = p.maxHp; (w as any).hurt(p, 40, p.x + 1, p.y); return p.maxHp - p.hp; };
    const plain = hit();
    (w as any).bless(p, "stone");
    expect(hit() / plain).toBeCloseTo(0.8, 1);
  });
});

describe("slot machines", () => {
  /** A world whose floor has a slot machine, with one rich player standing at it. */
  function atSlots() {
    for (let seed = 1; ; seed++) {
      const w = new World(seed, 3, 0);
      if (!w.floor.slots) continue;
      const p = w.addPlayer("p0", "P", "crusader");
      p.x = w.floor.slots.x; p.y = w.floor.slots.y + 1.2; p.gold = 100000;
      return { w, p };
    }
  }

  it("a slot machine is in its own dead end, only from floor 2 and never on a floor with a shrine", () => {
    let n = 0;
    for (let seed = 1; seed <= 150; seed++) for (let floor = 1; floor <= 5; floor++) {
      const f = makeFloor(seed, floor);
      if (!f.slots) continue;
      n++;
      expect(floor).toBeGreaterThan(1);
      expect(f.shrine).toBeNull();
      expect(f.rooms[f.slots.room].links.length).toBe(1);
    }
    expect(n).toBeGreaterThan(80);
  });

  it("a spin costs gold, must wait for the reels, and cannot be made without the price", () => {
    const { w, p } = atSlots();
    const price = slotPrice(3);
    const said: any[] = [];
    const spin = () => { w.buy("p0", "spin"); said.push(...(w.priv.get("p0") ?? []).filter((ev) => ev.k === "spin")); w.priv.delete("p0"); };
    spin();
    expect(said.length).toBe(1);
    expect(said[0].reels.length).toBe(3);
    spin();
    expect(said.length).toBe(1); // the reels are still turning
    (w as any).time += 2;
    p.gold = price - 1;
    spin();
    expect(said.length).toBe(1);
    expect(p.gold).toBe(price - 1);
  });

  it("over many spins the machine pays back less gold than it takes, shows three of a kind only for a win, and never gives gear", () => {
    const { w, p } = atSlots();
    const price = slotPrice(3), start = p.gold;
    const wins: Record<string, number> = {};
    for (let i = 0; i < 3000; i++) {
      (w as any).time += 2;
      w.buy("p0", "spin");
      const told = w.priv.get("p0") ?? [];
      w.priv.delete("p0");
      for (const ev of told) if (ev.k === "spin") {
        wins[ev.win] = (wins[ev.win] ?? 0) + 1;
        const same = ev.reels[0] === ev.reels[1] && ev.reels[1] === ev.reels[2];
        expect(same).toBe(ev.win !== "none" && ev.win !== "some");
      }
      p.potions = 0; p.manaPots = 0;
    }
    expect(start - p.gold).toBeGreaterThan(3000 * price * 0.1);
    expect(start - p.gold).toBeLessThan(3000 * price * 0.6);
    expect(wins.none).toBeGreaterThan(600);
    expect(wins.jackpot).toBeGreaterThan(20);
    expect(wins.blessing).toBeGreaterThan(100);
    expect(p.pending.every((x) => x.what === "sigil")).toBe(true);
    expect(Object.keys(p.gear).length).toBe(0);
  });
});

describe("experience and levels", () => {
  /** Kill everything until the room opens. */
  const win = (t: { w: World; step: (n?: number) => void; p: any }) => { for (let i = 0; i < 4000 && t.w.locked.size; i++) { for (const e of [...t.w.enemies]) (t.w as any).killEnemy(e, t.p); t.p.hp = t.p.maxHp; t.step(1); } };

  it("clearing a fight room is worth 10 experience however many enemies or players there are; a boss is worth 30", () => {
    for (const players of [1, 4]) {
      const t = inFight(players);
      win(t);
      expect(t.w.xp).toBeCloseTo(XP.room, 5);
    }
    const t = inFight(1);
    win(t);
    const before = t.w.xp;
    const boss = (t.w as any).spawnEnemy("ogre", t.p.x + 3, t.p.y, t.room.id);
    (t.w as any).killEnemy(boss, t.p);
    expect(t.w.xp + (t.w.partyLevel - 1) * xpNeed(1) - before).toBeCloseTo(XP.boss, 5);
  });

  it("experience is shared: a new level is a skill point for every player, spent on a rank or a fork", () => {
    const t = inFight(2);
    expect(t.w.pointsOf(t.p)).toBe(0);
    (t.w as any).gainXp(xpNeed(1) + 3);
    expect(t.w.partyLevel).toBe(2);
    expect(t.w.xp).toBeCloseTo(3);
    for (const p of t.w.players.values()) { expect(p.pending.length).toBe(0); expect(t.w.pointsOf(p)).toBe(1); }
    // A rank: stronger, and dearer.
    const cost = manaCost("smite", "crusader", t.p.ranks, t.p.forks);
    t.w.skill("p0", "smite", "rank");
    expect(t.p.ranks.smite).toBe(1); expect(t.w.pointsOf(t.p)).toBe(0);
    expect(manaCost("smite", "crusader", t.p.ranks, t.p.forks)).toBe(cost + RANK.mana);
    // No points left: nothing. Not your class's ability: nothing.
    t.w.skill("p0", "smite", "rank"); t.w.skill("p0", "zap", "rank");
    expect(t.p.ranks.smite).toBe(1);
    expect(t.w.players.get("p1")!.spent).toBe(0);
    // Three ranks at most; a fork is chosen once.
    (t.w as any).gainXp(100000);
    t.w.skill("p0", "smite", "rank"); t.w.skill("p0", "smite", "rank"); t.w.skill("p0", "smite", "rank");
    expect(t.p.ranks.smite).toBe(RANK.max);
    t.w.skill("p0", "bash", "deflect"); t.w.skill("p0", "bash", "charge"); t.w.skill("p0", "bash", "nonsense");
    expect(t.p.forks.bash).toBe("deflect");
    expect(t.p.spent).toBe(4);
    // Someone who joins late has the points already earned.
    const late = t.w.addPlayer("p9", "Late", "wizard");
    expect(t.w.pointsOf(late)).toBe(LEVEL_MAX - 1);
  });

  it("each upgrade from the Mystic is 10% more ground, 10% faster abilities or 10% longer, and they add up", () => {
    const t = inFight(1);
    alone(t.w);
    t.p.mana = 999;
    const dome = () => { t.p.ready = {}; t.w.cast("p0", "aegis", 0, t.p.x, t.p.y, 0); const z = (t.w as any).zones.at(-1); return { r: z.r, life: z.until - (t.w as any).time }; };
    const plain = dome();
    const cd = (t.w as any).cdOf(t.p, "aegis"), basic = (t.w as any).cdOf(t.p, "swing");
    t.p.ups = { area: 1, cd: 1, dur: 1 };
    const one = dome();
    expect(one.r / plain.r).toBeCloseTo(1 + UP_STEP / 100);
    expect(one.life / plain.life).toBeCloseTo(1 + UP_STEP / 100);
    expect(cd / (t.w as any).cdOf(t.p, "aegis")).toBeCloseTo(1 + UP_STEP / 100);
    expect((t.w as any).cdOf(t.p, "swing")).toBe(basic); // basic attacks are not abilities
    t.p.ups = { area: LEVEL_MAX - 1, cd: 0, dur: 0 };
    expect(dome().r / plain.r).toBeCloseTo(1 + ((LEVEL_MAX - 1) * UP_STEP) / 100);
  });

  it("the party stops at the top level, and enemies from rifts and endless waves give no experience", () => {
    const t = inFight(1);
    (t.w as any).gainXp(100000);
    expect(t.w.partyLevel).toBe(LEVEL_MAX);
    expect(t.w.pointsOf(t.p)).toBe(LEVEL_MAX - 1);
    const s = modRoom("hold");
    s.purge(600);
    const xp = s.w.xp + (s.w.partyLevel - 1) * 1000;
    s.purge(600);
    expect(s.w.xp + (s.w.partyLevel - 1) * 1000).toBe(xp);
    expect(xp).toBeLessThanOrEqual(XP.room + 0.001);
  });

  it("a saved run keeps its level, experience, upgrades and blessings", () => {
    const t = inFight(1);
    (t.w as any).gainXp(xpNeed(1) + 7);
    t.w.skill("p0", "bash", "bulwark");
    (t.w as any).bless(t.p, "might");
    const again = World.load(JSON.parse(JSON.stringify(t.w.save())));
    const p = again.players.get("p0")!;
    expect(again.partyLevel).toBe(2);
    expect(again.xp).toBeCloseTo(7);
    expect(p.forks.bash).toBe("bulwark"); expect(again.pointsOf(p)).toBe(0);
    expect(p.bless[0].id).toBe("might");
    expect(p.st.basic).toBe(20);
    expect(p.pending.length).toBe(0);
  });
});

describe("the forge", () => {
  const sword: Item = { slot: "weapon", rarity: 0, name: "Arming Sword", stats: [["basic", 4]] };

  it("Common and Magic gear goes up a rarity and gains a bonus, keeping what it had", () => {
    const magic = forgeItem(rng32(1), "crusader", sword, 1)!;
    expect(magic.rarity).toBe(1);
    expect(magic.stats.length).toBe(2);
    expect(magic.stats[0]).toEqual(["basic", 4]);
    expect(WEAPON_LOOKS.crusader[1]).toContain(magic.look);
    const rare = forgeItem(rng32(2), "crusader", magic, 1)!;
    expect(rare.rarity).toBe(2);
    expect(rare.stats.length).toBe(3);
  });

  it("Rare and Legendary gear is tempered once: every number grows by a quarter", () => {
    const rare: Item = { slot: "armour", rarity: 2, name: "Mosswatch, Chainmail", stats: [["hp", 10], ["haste", 4]] };
    const better = forgeItem(rng32(1), "crusader", rare, 1)!;
    expect(better.name).toBe("Tempered Mosswatch, Chainmail");
    expect(better.stats).toEqual([["hp", 12.5], ["haste", 5]]);
    expect(better.rarity).toBe(2);
    expect(forgeItem(rng32(1), "crusader", better, 1)).toBeNull();
  });

  it("a forge chest offers three reforges of your basic attack; taken as often as each may be, it betters a piece you wear instead", () => {
    const { w, p } = inFight(1);
    (w as any).grant(p, "forge");
    expect(p.pending[0].what).toBe("forge");
    expect(p.pending[0].cards.length).toBe(3);
    // A Crusader swings: only reforges for a swung attack, and three different ones.
    const ids = p.pending[0].cards.map((c: any) => c.id);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect((REFORGES as any)[id].for).toBe("melee");
    w.pick("p0", p.pending[0].id, 0);
    expect((p as any).forges[ids[0]]).toBe(1);
    // Everything taken: the forge goes back to bettering gear.
    for (const id of REFORGE_IDS) (p as any).forges[id] = REFORGES[id].max;
    p.gear = { weapon: { ...sword }, armour: { slot: "armour", rarity: 1, name: "Chainmail of Haste", stats: [["hp", 5], ["haste", 4]] } };
    (w as any).grant(p, "forge");
    expect(p.pending[0].cards.length).toBe(2);
    const gold = p.gold;
    w.pick("p0", p.pending[0].id, 0);
    expect(p.gear.weapon!.rarity).toBe(1);
    expect(p.gold).toBe(gold); // the old piece was improved, not sold
  });

  it("reforges of a shot add to each other, to a weapon's style and to Legendaries, and never take anything away", () => {
    const shots = (cls: "ranger" | "wizard", set: (p: any) => void) => {
      const w = new World(3, 2, 0, true) as any; const p = w.addPlayer("p0", "P0", cls); let ms = 0; w.step((ms += 50)); w.step((ms += 50));
      set(p); w.recalc(p);
      w.cast("p0", cls === "ranger" ? "shot" : "icicle", 0, p.x + 5, p.y, 0);
      return w.shots as any[];
    };
    // Plain: one arrow, nothing special.
    let s = shots("ranger", () => {});
    expect(s.length).toBe(1); expect(s[0].pierce).toBe(0); expect(s[0].bounce).toBe(0);
    const speed = Math.hypot(s[0].vx, s[0].vy), dmg = s[0].dmg, r = s[0].r;
    // Everything at once.
    s = shots("ranger", (p) => { p.forges = { multi: 2, pierce: 2, bounce: 1, chain: 2, split: 1, ret: 1, heavy: 2, swift: 1, burst: 2 }; });
    expect(s.length).toBe(3);
    for (const x of s) {
      expect(x.pierce).toBe(2); expect(x.bounce).toBe(1); expect(x.chain).toBe(2); expect(x.split).toBe(true); expect(x.ret).toBe(true); expect(x.burst).toBe(2);
      expect(Math.hypot(x.vx, x.vy)).toBeCloseTo(speed * 1.2); expect(x.r).toBeCloseTo(r * 1.5);
      expect(x.dmg).toBeCloseTo(dmg * 0.8 * 0.8 * 1.2);
    }
    expect(new Set(s.map((x) => Math.atan2(x.vy, x.vx).toFixed(3))).size).toBe(3);
    // On a Fan Bow (four arrows): six. On a Twin Bow (side by side): three, still side by side.
    s = shots("ranger", (p) => { p.gear.weapon = { slot: "weapon", rarity: 2, name: "x", stats: [], art: "fanbow" }; p.forges = { multi: 2 }; });
    expect(s.length).toBe(6);
    s = shots("ranger", (p) => { p.gear.weapon = { slot: "weapon", rarity: 2, name: "x", stats: [], art: "twinbow" }; p.forges = { multi: 1 }; });
    expect(s.length).toBe(3);
    expect(new Set(s.map((x) => Math.atan2(x.vy, x.vx).toFixed(3))).size).toBe(1);
    // A Longbow goes through one; with two Piercing, three. An Orb Staff already goes through everything and still does.
    s = shots("ranger", (p) => { p.gear.weapon = { slot: "weapon", rarity: 2, name: "x", stats: [], art: "longbow" }; p.forges = { pierce: 2 }; });
    expect(s[0].pierce).toBe(3);
    s = shots("wizard", (p) => { p.gear.weapon = { slot: "weapon", rarity: 2, name: "x", stats: [], art: "orb" }; p.forges = { pierce: 2, heavy: 1 }; });
    expect(s[0].pierce).toBe(99); expect(s[0].big).toBeCloseTo(1.6 * 1.25);
    // With a Legendary that already bounces off two walls: three.
    const bouncer = LEGENDS.find((l) => l.power === "bounce2" && l.slot === "weapon");
    if (bouncer) {
      s = shots("ranger", (p) => { p.gear.weapon = { slot: "weapon", rarity: 3, name: bouncer.name, stats: [], legend: bouncer.id }; p.forges = { bounce: 1 }; });
      expect(s[0].bounce).toBe(3);
    }
    // A venom arrow is an ability, not the basic attack: untouched.
    const w = new World(3, 2, 0, true) as any; const p = w.addPlayer("p0", "P0", "ranger"); w.step(50); w.step(100);
    p.forges = { multi: 3, pierce: 3 }; p.mana = 999;
    w.cast("p0", "venom", 0, p.x + 5, p.y, 0);
    expect(w.shots.length).toBe(1); expect(w.shots[0].pierce).toBe(0);
  });

  it("reforges of a swing: wider, longer, an echo, a wave, a shove, a bleed and a clap every third swing, alone or all together", () => {
    for (const cls of ["crusader", "monk"] as const) {
      const w = new World(3, 2, 0, true) as any; const p = w.addPlayer("p0", "P0", cls); let ms = 0; const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); }; step(2);
      p.hp = p.maxHp = 1e6;
      const dummy = (d: number, a = 0) => { const e = w.spawnEnemy(w.foes.big, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 0); e.hp = e.maxHp = 1e6; e.state = "stun"; e.until = 1e9; e.idle = true; return e; };
      const swing = () => { p.ready = {}; p.aim = 0; w.cast("p0", cls === "crusader" ? "swing" : "staff", 0, p.x + 3, p.y, 0); };
      const lost = (e: any) => 1e6 - e.hp;
      // Out of reach plain; in reach with Long Reach.
      const far = dummy(cls === "crusader" ? 2.55 : 2.4);
      swing(); step(8);
      const plainFar = lost(far);
      p.forges = { reach: 3 };
      swing(); step(8);
      expect(lost(far)).toBeGreaterThan(plainFar);
      w.enemies.splice(0);
      // Everything together on one enemy close by: more damage than a plain blow, it bleeds, it is shoved, and a wave flies.
      p.forges = {};
      let e = dummy(1.2);
      swing(); step(10);
      const plain = lost(e);
      w.enemies.splice(0); w.shots.splice(0);
      p.forges = { arc: 3, reach: 3, echo: 3, wave: 3, knock: 2, rend: 3, clap: 3 }; p.combo = 0; p.comboAt = -99;
      e = dummy(1.2);
      const x0 = e.x;
      swing();
      expect(w.shots.some((s: any) => s.kind === "wave")).toBe(true);
      step(10);
      expect(lost(e)).toBeGreaterThan(plain * 1.5);
      expect(e.x).toBeGreaterThan(x0 + 0.5);
      expect(e.st.bleedUntil).toBeGreaterThan(0);
      // The third swing claps: an enemy behind the player is struck too.
      w.enemies.splice(0);
      const behind = dummy(1.6, Math.PI);
      p.forges = { clap: 1 }; p.forgeSwings = 0;
      swing(); step(4); swing(); step(4);
      expect(lost(behind)).toBe(0);
      swing(); step(4);
      expect(lost(behind)).toBeGreaterThan(0);
    }
  });

  it("from floor 3 a floor's Lesser Blessing chest is sometimes a forge chest instead, never earlier", () => {
    let forges = 0;
    for (let seed = 1; seed <= 200; seed++) for (let floor = 1; floor <= 5; floor++) {
      const plan = planFloor(rng32(seed * 31 + floor), 4, floor);
      const n = plan.filter((x) => x.reward === "forge").length;
      if (floor < 3) expect(n).toBe(0);
      forges += n;
    }
    expect(forges).toBeGreaterThan(20);
  });
});

/** Ticks that are sure to see a rift let something through. */
const RIFT_WAIT = 130;

describe("room modifiers", () => {
  it("each modifier waits for its floor, a room has at most one, and a floor never repeats one", () => {
    for (let seed = 1; seed <= 300; seed++) for (let floor = 1; floor <= 5; floor++) {
      const plan = planFloor(rng32(seed * 17 + floor), 4, floor, { optional: [false, true, false, true] });
      const mods = plan.map((x) => x.mod).filter(Boolean) as RoomMod[];
      expect(new Set(mods).size).toBe(mods.length);
      for (const m of mods) expect(MOD_FROM[m]).toBeLessThanOrEqual(floor);
      plan.forEach((x, i) => {
        if (x.mod === "cursed") { expect(i % 2).toBe(1); expect(x.reward).toBe("gear"); }
        if (x.mod === "rush" || x.mod === "ward") expect(x.reward).toBe("");
        if (x.champion) expect(x.mod).toBe("");
      });
    }
  });

  it("Caster Nest: the room is casters and sluglings", () => {
    const t = modRoom("nest");
    expect(t.w.enemies.length).toBeGreaterThan(1);
    expect(t.w.enemies.every((e) => e.type === "shaman" || e.type === "slugling")).toBe(true);
    expect(t.w.enemies.some((e) => e.type === "shaman")).toBe(true);
  });

  it("Ambush: the second wave's portals open right around a player", () => {
    const t = modRoom("ambush");
    for (let i = 0; i < 200 && !t.w.telegraphs.some((x) => x.shape === "portal"); i++) { for (const e of [...t.w.enemies]) (t.w as any).killEnemy(e, t.p); t.step(1); }
    const portals = t.w.telegraphs.filter((x) => x.shape === "portal");
    expect(portals.length).toBeGreaterThan(1);
    for (const x of portals) expect(Math.hypot(x.x - t.p.x, x.y - t.p.y)).toBeLessThanOrEqual(4);
  });

  it("Timed Rush: clearing the room before the clock runs out leaves a chest; too slow leaves none", () => {
    const quick = modRoom("rush");
    expect(quick.state().end - quick.state().t0).toBeCloseTo(60);
    quick.purge();
    expect(quick.w.chests.map((c) => c.kind)).toEqual(["mystery"]);
    const slow = modRoom("rush");
    (slow.w as any).time += 100;
    slow.purge();
    expect(slow.w.locked.size).toBe(0);
    expect(slow.w.chests.length).toBe(0);
  });

  it("Closing Ring: nothing burns at first; once it has closed, standing by the wall burns and the middle is safe", () => {
    const run = (corner: boolean) => {
      const t = modRoom("ring");
      alone(t.w);
      const stand = () => { t.p.x = corner ? t.room.x + 1.5 : t.cx + 1; t.p.y = corner ? t.room.y + 1.5 : t.cy; };
      stand(); t.step(Math.round((RING.wait - 2) / TICK));
      expect(t.p.hp).toBe(t.p.maxHp);
      for (let i = 0; i < (RING.close + 4) / TICK; i++) { stand(); t.p.hp = t.p.maxHp; t.step(1); }
      t.p.hp = t.p.maxHp; stand(); t.step(20);
      return t.p.maxHp - t.p.hp;
    };
    expect(run(true)).toBeGreaterThan(0);
    expect(run(false)).toBe(0);
  });

  it("Spike Floor: plates warn for at least 0.8 seconds, and the two halves take turns", () => {
    const t = modRoom("spikes");
    alone(t.w);
    t.step(10);
    const first = [...t.w.telegraphs];
    expect(first.length).toBeGreaterThan(2);
    const plates = spikePlates(t.room);
    for (const x of first) { expect(x.shape).toBe("circle"); expect(x.dur).toBeGreaterThanOrEqual(0.8); expect(plates.some((pl) => pl.x === x.x && pl.y === x.y)).toBe(true); }
    t.step(32);
    const second = t.w.telegraphs.filter((x) => !first.includes(x));
    expect(second.length).toBeGreaterThan(2);
    for (const x of second) expect(first.some((y) => y.x === x.x && y.y === x.y)).toBe(false);
  });

  it("Bounty: the imp runs instead of fighting, need not die for the room to open, pays gold if caught and is gone after 20 seconds", () => {
    const t = modRoom("bounty");
    const imp = t.w.enemies.find((e) => e.runner)!;
    expect(imp.type).toBe("imp");
    const far = Math.hypot(imp.x - t.p.x, imp.y - t.p.y);
    t.p.invulnUntil = 1e9;
    t.p.x = imp.x + 1; t.p.y = imp.y;
    t.step(30);
    expect(Math.hypot(imp.x - t.p.x, imp.y - t.p.y)).toBeGreaterThan(2);
    expect(far).toBeGreaterThan(0);
    const gold = t.p.gold;
    (t.w as any).killEnemy(imp, t.p);
    expect(t.p.gold).toBeGreaterThanOrEqual(gold + 25);

    const late = modRoom("bounty");
    late.purge();
    expect(late.w.locked.size).toBe(0);
    expect(late.w.enemies.some((e) => e.runner)).toBe(true);
    const lateGold = late.p.gold;
    late.step(21 / TICK);
    expect(late.w.enemies.length).toBe(0);
    expect(late.p.gold).toBe(lateGold);
  });

  it("Treasure Thief: the imp comes with the second wave and drops a chest where it is caught", () => {
    const t = modRoom("thief");
    expect(t.w.enemies.some((e) => e.runner)).toBe(false);
    for (let i = 0; i < 400 && !t.w.enemies.some((e) => e.runner); i++) { for (const e of [...t.w.enemies]) (t.w as any).killEnemy(e, t.p); t.step(1); }
    const imp = t.w.enemies.find((e) => e.runner)!;
    (t.w as any).killEnemy(imp, t.p);
    expect(t.w.chests.length).toBe(1);
    expect(t.w.chests[0].x).toBeCloseTo(imp.x);
  });

  it("Hold the Circle: killing is not enough; the room opens when someone has stood in the circle for 20 seconds", () => {
    const t = modRoom("hold");
    t.purge(600);
    expect(t.w.locked.size).toBe(1);
    expect(t.state().hold).toBe(0);
    t.p.x = t.cx + 1; t.p.y = t.cy;
    t.p.invulnUntil = 1e9;
    t.step(HOLD_ZONE.secs / TICK - 5);
    expect(t.w.locked.size).toBe(1);
    t.step(12);
    expect(t.w.locked.size).toBe(0);
    expect(t.w.enemies.length).toBe(0);
  });

  it("Portal Siege: rifts cannot be shoved and keep letting enemies through until they are broken", () => {
    const t = modRoom("portals");
    const rifts = t.w.enemies.filter((e) => e.type === "rift");
    expect(rifts.length).toBe(2);
    const at = rifts.map((e) => [e.x, e.y]);
    for (const e of rifts) (t.w as any).push(e, e.x + 1, e.y, 3);
    let came = 0;
    for (let i = 0; i < 400; i++) {
      for (const e of [...t.w.enemies]) if (e.type !== "rift") { (t.w as any).killEnemy(e, t.p); came++; }
      t.p.hp = t.p.maxHp; t.step(1);
    }
    expect(t.w.locked.size).toBe(1);
    expect(came).toBeGreaterThan(8);
    // What a rift lets through carries no gold, so a rift is not a gold mine.
    t.step(RIFT_WAIT);
    const gold = t.p.gold;
    for (const e of [...t.w.enemies]) if (e.type !== "rift") { expect(e.poor).toBe(true); (t.w as any).killEnemy(e, t.p); }
    expect(t.p.gold).toBe(gold);
    expect(rifts.map((e) => [e.x, e.y])).toEqual(at);
    t.purge();
    expect(t.w.locked.size).toBe(0);
  });

  it("Ward the Crystal: slimes gnaw the crystal instead of chasing players; a crystal that lasts 30 seconds earns a chest, a broken one does not", () => {
    const kept = modRoom("ward", 1, 5);
    const slime = (kept.w as any).spawnEnemy("slime", kept.cx + 3, kept.cy, kept.room.id);
    expect(slime.sieger).toBe(true);
    const full = kept.state().ward;
    kept.p.invulnUntil = 1e9;
    for (let i = 0; i < 60; i++) { for (const e of [...kept.w.enemies]) if (e !== slime) (kept.w as any).killEnemy(e, kept.p); kept.step(1); }
    expect(Math.hypot(slime.x - kept.cx, slime.y - kept.cy)).toBeLessThan(1.6);
    expect(kept.state().ward).toBeLessThan(full);
    for (let i = 0; i < WARD_SECS / TICK && kept.w.locked.size; i++) { for (const e of [...kept.w.enemies]) (kept.w as any).killEnemy(e, kept.p); kept.step(1); }
    expect(kept.w.locked.size).toBe(0);
    expect(kept.w.chests.map((c) => c.kind)).toEqual(["mystery"]);

    const lost = modRoom("ward", 1, 5);
    lost.state().ward = 2;
    lost.p.invulnUntil = 1e9;
    (lost.w as any).spawnEnemy("slime", lost.cx + 1, lost.cy, lost.room.id);
    lost.step(60);
    expect(lost.state().ward).toBe(0);
    lost.purge();
    expect(lost.w.locked.size).toBe(0);
    expect(lost.w.chests.length).toBe(0);
  });

  it("Cursed Bargain: you take a quarter more damage until the next floor, and the chest holds Rare or better", () => {
    const t = modRoom("cursed", 1, 3, ["wizard"]);
    t.w.rewards[t.room.id] = "gear";
    expect(t.p.cursed).toBe(true);
    alone(t.w);
    const hit = () => { t.p.hp = t.p.maxHp; (t.w as any).hurt(t.p, 40, t.p.x + 1, t.p.y); return t.p.maxHp - t.p.hp; };
    const cursed = hit();
    t.p.cursed = false;
    const plain = hit();
    expect(cursed / plain).toBeCloseTo(1.25, 1);
    t.p.cursed = true;
    const again = modRoom("cursed", 1, 3, ["wizard"]);
    again.w.rewards[again.room.id] = "gear";
    again.purge();
    const chest = again.w.chests[0];
    again.p.x = chest.x; again.p.y = chest.y + 1;
    again.w.act("p0");
    for (const c of again.p.pending[0].cards) if (c.kind === "gear") expect(c.item.rarity).toBeGreaterThanOrEqual(2);
    (again.w as any).nextFloor();
    expect(again.p.cursed).toBe(false);
  });
});

describe("keys, orbs and gear for friends", () => {
  /** A world on the given floor with one player standing at the entrance shop. */
  function shopper(floorNo = 1, seed = 3) {
    const w = new World(seed, floorNo, 0);
    const p = w.addPlayer("p0", "P", "crusader");
    if (w.floor.shop) { p.x = w.floor.shop.x; p.y = w.floor.shop.y + 1; }
    return { w, p };
  }
  /** A cleared fight room with an unopened chest of the given kind, and the player standing at it. */
  function atChest(kind: "gear" | "sigil" | "champion", floorNo = 3) {
    const t = modRoom("frenzy", 1, floorNo);
    t.w.rewards[t.room.id] = kind;
    t.purge();
    const chest = t.w.chests[0];
    t.p.x = chest.x; t.p.y = chest.y + 1;
    return { ...t, chest };
  }

  it("the first shop sells secret keys and chaos orbs, three of each at most; herald keys come from the peddler", () => {
    const { w, p } = shopper();
    p.gold = 1000;
    for (let i = 0; i < 5; i++) { w.buy("p0", "key"); w.buy("p0", "orb"); }
    expect(p.keys).toBe(CARRY.key);
    expect(p.orbs).toBe(CARRY.orb);
    expect(p.gold).toBe(1000 - 3 * SHOP.entrance.key - 3 * SHOP.entrance.orb);
    w.buy("p0", "herald");
    expect(p.heraldKeys).toBe(0);
    expect(SHOP.peddler.herald).toBeGreaterThan(0);
  });

  it("a secret chest stays locked without a key; with one it pays gold and a pick of Rare gear or better, once", () => {
    const { w, p } = shopper(2);
    w.secret = { x: p.x + 1, y: p.y, room: 0 };
    w.act("p0");
    expect(p.gotSecret).toBe(false);
    expect(p.pending.length).toBe(0);
    p.keys = 2;
    const gold = p.gold;
    w.act("p0");
    expect(p.keys).toBe(1);
    expect(p.gold).toBeGreaterThan(gold);
    expect(p.pending.length).toBe(1);
    for (const c of p.pending[0].cards) if (c.kind === "gear") expect(c.item.rarity).toBeGreaterThanOrEqual(2);
    w.act("p0");
    expect(p.keys).toBe(1);
  });

  it("about half the boss floors hide a secret chest in the reward room, and about a quarter of other floors beside the small chest", () => {
    let boss = 0, other = 0, withChest = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const top = new World(seed, 5, 0);
      if (top.secret) { boss++; expect(top.secret.room).toBe(top.floor.bossChest!.room); expect(blocked(top.floor, new Set(), top.secret.x, top.secret.y)).toBe(false); }
      const low = new World(seed, 2, 0);
      if (low.floor.chest) withChest++;
      if (low.secret) { other++; expect(low.secret.room).toBe(low.floor.chest!.room); expect(blocked(low.floor, new Set(), low.secret.x, low.secret.y)).toBe(false); }
    }
    expect(boss).toBeGreaterThan(70); expect(boss).toBeLessThan(130);
    expect(other / withChest).toBeGreaterThan(0.12); expect(other / withChest).toBeLessThan(0.4);
  });

  it("a chaos orb only works at an unopened chest of gear, and is not spent otherwise", () => {
    const t = atChest("sigil");
    t.p.orbs = 1;
    t.w.orb("p0");
    expect(t.p.orbs).toBe(1);
    expect(t.chest.opened.length).toBe(0);
  });

  it("a chaos orb turns a chest to dust a quarter of the time; otherwise the chest is better than it was", () => {
    const seen: Record<string, number> = {};
    for (let n = 0; n < 120; n++) {
      const t = atChest("gear", 3);
      (t.w as any).rng = rng32(n + 1);
      t.p.sawLegend = true;
      t.p.orbs = 1;
      const gold = t.p.gold;
      t.w.orb("p0");
      const said = (t.w.priv.get("p0") ?? []).find((ev) => ev.k === "chaos");
      seen[said.id] = (seen[said.id] ?? 0) + 1;
      expect(t.p.orbs).toBe(0);
      expect(t.chest.opened).toEqual(["p0"]);
      const items = t.p.pending.flatMap((x) => x.cards).flatMap((c) => (c.kind === "gear" ? [c.item] : []));
      if (said.id === "dust") { expect(t.p.pending.length).toBe(0); expect(t.p.gold).toBe(gold); }
      if (said.id === "ascend") for (const it of items) expect(it.rarity).toBeGreaterThanOrEqual(1);
      if (said.id === "bounty") { expect(t.p.pending.length).toBe(1); expect(t.p.pending[0].cards.length).toBeGreaterThanOrEqual(2); expect(t.p.gold).toBeGreaterThan(gold); }
      if (said.id === "touched") for (const it of items) { expect(it.name.startsWith("Chaos ")).toBe(true); expect(it.stats.some((x) => x[1] < 0)).toBe(true); }
      if (said.id === "jackpot") for (const it of items) expect(it.rarity).toBe(3);
      // The chest cannot be opened again the ordinary way.
      const before = t.p.pending.length;
      t.w.act("p0");
      expect(t.p.pending.length).toBe(before);
    }
    expect(CHAOS.reduce((sum, c) => sum + c.chance, 0)).toBeCloseTo(1);
    expect(seen.dust).toBeGreaterThan(15); expect(seen.dust).toBeLessThan(50);
    for (const c of CHAOS) expect(seen[c.id]).toBeGreaterThan(0);
  });

  /** A world at the boss's door on floor 5, the boss not yet woken. */
  function atBossDoor(players = 1, seed = 11) {
    const w = new World(seed, 5, 0);
    for (let i = 0; i < players; i++) w.addPlayer("p" + i, "P" + i, "crusader");
    w.toBossDoor();
    let ms = 0;
    const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); };
    const room = w.floor.rooms[w.floor.boss!.room];
    const wake = () => { const p = w.players.get("p0")!; p.x = room.x + room.w / 2; p.y = room.y + room.h / 2 + 6; step(40); return w.enemies.find((e) => e.boss)!; };
    return { w, p: w.players.get("p0")!, step, wake };
  }

  it("a herald key works only at the boss's door before the fight, and makes the boss a herald for everyone", () => {
    const far = shopper(5, 11);
    far.p.heraldKeys = 1;
    far.w.herald("p0");
    expect(far.w.heraldOn).toBe(false);
    expect(far.p.heraldKeys).toBe(1);

    const plain = atBossDoor().wake();
    const t = atBossDoor(2);
    t.p.heraldKeys = 1;
    t.w.herald("p0");
    expect(t.w.heraldOn).toBe(true);
    expect(t.p.heraldKeys).toBe(0);
    expect(t.w.secret).toBeTruthy();
    const boss = t.wake();
    expect(boss.boss!.name.startsWith("Herald ")).toBe(true);
    expect(boss.boss!.parts.length).toBe(4);
    expect(new Set(boss.boss!.parts).size).toBe(4);
    const two = atBossDoor(2).wake();
    expect(boss.maxHp / two.maxHp).toBeCloseTo(HERALD.hp);
    expect(plain.boss!.parts.length).toBe(3);
    // Too late once the boss is awake.
    const late = atBossDoor();
    late.wake();
    late.p.heraldKeys = 1;
    late.w.herald("p0");
    expect(late.w.heraldOn).toBe(false);
  });

  it("beating a herald gives each player a better pick from the boss chest, and the run remembers it", () => {
    const t = atBossDoor(2);
    t.p.heraldKeys = 1;
    t.w.herald("p0");
    const boss = t.wake();
    (t.w as any).killEnemy(boss, t.p);
    t.step(2);
    expect(t.w.heralds).toBe(1);
    expect(t.w.results()[0].heralds).toBe(1);
    const mate = t.w.players.get("p1")!;
    const chest = t.w.floor.bossChest!;
    mate.x = chest.x; mate.y = chest.y + 1;
    const before = mate.pending.length;
    t.w.act("p1");
    const got = mate.pending.slice(before);
    expect(got.length).toBe(1);
    for (const r of got) for (const c of r.cards) if (c.kind === "gear") expect(c.item.rarity).toBeGreaterThanOrEqual(2);
  });

  it("you can put a piece of gear down for a friend; taking it leaves what they wore in its place; not during a fight", () => {
    const t = inFight(2);
    const sword: Item = { slot: "weapon", rarity: 1, name: "Keen Arming Sword", stats: [["basic", 10]] };
    const club: Item = { slot: "weapon", rarity: 0, name: "Arming Sword", stats: [["basic", 4]] };
    const mate = t.w.players.get("p1")!;
    t.p.gear = { weapon: sword }; (t.w as any).recalc(t.p);
    mate.gear = { weapon: club }; (t.w as any).recalc(mate);
    t.w.drop("p0", "weapon");
    expect(t.p.gear.weapon).toBe(sword); // the doors are shut: no swapping gear mid-fight
    for (let i = 0; i < 4000 && t.w.locked.size; i++) { for (const e of [...t.w.enemies]) (t.w as any).killEnemy(e, t.p); t.p.hp = t.p.maxHp; t.step(1); }
    t.w.chests.length = 0;
    t.w.drop("p0", "weapon");
    expect(t.p.gear.weapon).toBeUndefined();
    expect(t.p.st.basic).toBe(0);
    expect(t.w.drops.length).toBe(1);
    // It survives a save.
    expect(World.load(JSON.parse(JSON.stringify(t.w.save()))).drops[0].item.name).toBe("Keen Arming Sword");
    mate.x = t.p.x + 0.5; mate.y = t.p.y;
    t.w.act("p1");
    expect(mate.gear.weapon!.name).toBe("Keen Arming Sword");
    expect(mate.st.basic).toBe(10);
    expect(t.w.drops.map((d) => d.item.name)).toEqual(["Arming Sword"]);
    t.w.act("p0");
    expect(t.p.gear.weapon!.name).toBe("Arming Sword");
    expect(t.w.drops.length).toBe(0);
  });
});

describe("Legendaries", () => {
  /** One player of a class in an empty, locked fight room, with luck switched off (no critical hits). */
  function duel(cls: ClassId = "crusader", floorNo = 1) {
    const t = inFight(1, 7, [cls], floorNo);
    alone(t.w);
    (t.w as any).rng = () => 0.5;
    t.p.mana = 999;
    const foe = (dx = 1.5, dy = 0, type = "goblin") => { const e = (t.w as any).spawnEnemy(type, t.p.x + dx, t.p.y + dy, t.room.id); e.hp = e.maxHp = 100000; e.state = "stun"; e.until = 1e9; return e; };
    const hit = (e: any, basic = false) => { const before = e.hp; (t.w as any).hitEnemy(e, 100, t.p, 0, false, basic); return before - e.hp; };
    const legend = (...ids: string[]) => {
      for (const id of ids) { const lg = LEGENDS.find((l) => l.id === id)!; t.p.gear[lg.slot] = { slot: lg.slot, rarity: 3, name: lg.name, stats: [...(lg.stats ?? [])], legend: id }; }
      (t.w as any).recalc(t.p);
    };
    const cast = (k: string, aim = 0) => t.w.cast("p0", k as any, aim, t.p.x + Math.cos(aim) * 2, t.p.y + Math.sin(aim) * 2, 0);
    return { ...t, foe, hit, legend, cast };
  }

  it("every Legendary has its own id, a tag, and a number or a rule; class ones only turn up for their class", () => {
    expect(new Set(LEGENDS.map((l) => l.id)).size).toBe(LEGENDS.length);
    expect(LEGENDS.length).toBeGreaterThanOrEqual(45);
    for (const l of LEGENDS) { expect(TAGS[l.tag]).toBeTruthy(); expect(!!l.stats || !!l.power).toBe(true); if (l.power) expect(l.text).toBeTruthy(); }
    const r = rng32(5);
    for (const cls of ["crusader", "monk", "ranger", "wizard"] as ClassId[]) for (let i = 0; i < 300; i++) {
      const it = makeItem(r, cls, SLOTS[i % 3], 3, 1);
      const lg = LEGENDS.find((l) => l.id === it.legend)!;
      expect(!lg.cls || lg.cls.includes(cls)).toBe(true);
      expect(itemLines(it).join(" ")).not.toContain("set");
    }
  });

  it("there are no sets: every worn Legendary adds its own kind's bonus, whatever else is worn", () => {
    const t = duel();
    t.legend("longarm");
    expect(tagBonuses(t.p.gear)).toEqual([{ tag: "Iron", n: 1, stat: "hp", v: TAGS.Iron.two }]);
    expect(t.p.st.hp).toBe(TAGS.Iron.two);
    t.legend("twinbulwark");
    expect(t.p.st.hp).toBe(2 * TAGS.Iron.two);
    t.legend("wind");
    expect(t.p.st.hp).toBe(2 * TAGS.Iron.two); expect(t.p.st.haste).toBe(15 + TAGS.Storm.two);
  });

  it("a second charge: two uses half a second apart, charges come back one at a time, and it leaves with the gear", () => {
    const t = duel();
    t.legend("twinbulwark");
    const casts = () => t.w.events.filter((e: any) => e.k === "cast" && e.a === "bash").length;
    t.cast("bash"); t.cast("bash");
    expect(casts()).toBe(1); // too soon for the second
    t.step(Math.ceil(CAPS.chargeGap / TICK));
    t.cast("bash");
    expect(casts()).toBe(2);
    t.step(20); t.cast("bash");
    expect(casts()).toBe(2); // both spent
    t.step(Math.ceil(6 / TICK) - 20);
    t.cast("bash");
    expect(casts()).toBe(3); // one back after one cooldown
    t.step(20); t.cast("bash");
    expect(casts()).toBe(3);
    delete t.p.gear.offhand; (t.w as any).recalc(t.p);
    expect(t.p.charges.bash).toBeUndefined();
  });

  it("damage rules: gold carried, standing still, the first attack after a roll, a frozen enemy, the Cursed Blade", () => {
    const t = duel();
    const e = t.foe();
    const plain = t.hit(e);
    t.p.powers.add("hoard"); t.p.gold = 500;
    expect(t.hit(e) / plain).toBeCloseTo(1.1, 1);
    t.p.gold = 99999;
    expect(t.hit(e) / plain).toBeCloseTo(1.3, 1);
    t.p.powers.delete("hoard");
    t.p.powers.add("still"); t.p.movedAt = (t.w as any).time;
    expect(t.hit(e)).toBe(plain);
    t.step(21);
    expect(t.hit(e) / plain).toBeCloseTo(POWER.still.mult, 1);
    t.p.powers.delete("still");
    t.p.powers.add("rollHit"); t.w.roll("p0");
    const other = t.foe(-1.5);
    expect(t.hit(e) / plain).toBeCloseTo(1.5, 1);
    expect(t.hit(other) / plain).toBeCloseTo(1.5, 1); // the same swing
    t.step(1);
    expect(t.hit(e)).toBe(plain);
    t.p.powers.delete("rollHit");
    t.p.powers.add("shatter"); e.st.frozenUntil = 1e9; e.st.shattered = false;
    expect(t.hit(e) / plain).toBeCloseTo(1.5, 1);
    expect(t.hit(e)).toBe(plain); // only the next hit
    t.p.powers.delete("shatter");
    t.p.powers.add("cursedBlade");
    expect(t.hit(e) / plain).toBeCloseTo(1.4, 1);
    const hp = t.p.hp;
    t.step(20);
    expect(hp - t.p.hp).toBeCloseTo(t.p.maxHp * 0.01, 0);
    t.p.hp = 2; t.step(100);
    expect(t.p.hp).toBeGreaterThanOrEqual(1);
    e.hp = 1; t.hit(e);
    expect(t.p.hp).toBeCloseTo(1 + t.p.maxHp * 0.05, 0);
  });

  it("kills: mana back one time in five, an elite resets your abilities once every ten seconds", () => {
    const t = duel();
    t.p.powers.add("manaKill"); t.p.mana = 0;
    (t.w as any).rng = () => 0.1;
    (t.w as any).killEnemy(t.foe(), t.p);
    expect(t.p.mana).toBe(POWER.manaKill.mana);
    (t.w as any).rng = () => 0.5;
    (t.w as any).killEnemy(t.foe(), t.p);
    expect(t.p.mana).toBe(POWER.manaKill.mana);
    t.p.powers.add("eliteReset"); t.p.mana = 999;
    t.cast("aegis");
    expect(t.p.ready.aegis).toBeGreaterThan((t.w as any).time + 5);
    const elite = t.foe(); elite.elite = ["swift"];
    (t.w as any).killEnemy(elite, t.p);
    expect(t.p.ready.aegis).toBe(0);
    t.cast("aegis");
    const again = t.foe(); again.elite = ["swift"];
    (t.w as any).killEnemy(again, t.p);
    expect(t.p.ready.aegis).toBeGreaterThan(0); // still waiting out its ten seconds
  });

  it("Ram's Horn knocks back on basic attacks only; Wide Justice reaches what a plain swing cannot", () => {
    const t = duel();
    const e = t.foe(1.2); e.state = "rest"; e.until = 1e9;
    const x = e.x;
    t.hit(e, true); t.step(4);
    expect(e.x).toBe(x);
    t.p.powers.add("knock");
    t.hit(e, false); t.step(4);
    expect(e.x).toBe(x);
    t.hit(e, true); t.step(4);
    expect(e.x - x).toBeGreaterThan(1);
    const far = t.foe(-2.7, 0, "slugling");
    const hp = far.hp;
    t.cast("swing", Math.PI); expect(far.hp).toBe(hp);
    t.p.powers.add("wideSwing"); t.step(20);
    t.cast("swing", Math.PI); expect(far.hp).toBeLessThan(hp);
  });

  it("a Brewer's potion heals more and quickens you; gold heals with Midas Hide, but never more than 8% of health a second", () => {
    const t = duel();
    t.p.hp = 1; t.p.potions = 2;
    t.w.potion("p0");
    const plain = t.p.hp - 1;
    t.p.powers.add("potion"); t.p.hp = 1;
    t.w.potion("p0");
    expect((t.p.hp - 1) / plain).toBeCloseTo(1.5, 1);
    expect((t.w as any).speedOf(t.p) / CLASSES.crusader.speed).toBeCloseTo(POWER.potion.fast);
    t.step(70);
    expect((t.w as any).speedOf(t.p)).toBe(CLASSES.crusader.speed);
    t.p.powers.add("goldHeal"); t.p.hp = 1;
    (t.w as any).trickle(t.p, 5);
    expect(t.p.hp).toBe(6);
    (t.w as any).trickle(t.p, 1000);
    expect(t.p.hp).toBeCloseTo(1 + (t.p.maxHp * CAPS.healPerSec) / 100);
  });

  it("the Bulwark takes a fifth off every blow; an avenger rages when a friend falls", () => {
    const t = inFight(2, 7, ["wizard", "wizard"]);
    alone(t.w);
    const mate = t.w.players.get("p1")!;
    const blow = () => { t.p.hp = t.p.maxHp; (t.w as any).hurt(t.p, 40, t.p.x + 1, t.p.y); return t.p.maxHp - t.p.hp; };
    const plain = blow();
    t.p.powers.add("bulwark");
    expect(blow() / plain).toBeCloseTo(0.8, 1);
    t.p.powers.add("avenge");
    const speed = (t.w as any).speedOf(t.p);
    mate.hp = 1; (t.w as any).hurt(mate, 999, mate.x + 1, mate.y);
    expect(mate.state).toBe("downed");
    expect((t.w as any).speedOf(t.p) / speed).toBeCloseTo(POWER.avenge.mult);
    t.step(POWER.avenge.secs / TICK + 2);
    expect((t.w as any).speedOf(t.p)).toBe(speed);
  });

  it("Crusader: a Sheltering Aegis lasts longer and heals; the Crown makes Avatar longer and kills extend it, up to five seconds", () => {
    const t = duel();
    const life = () => { t.p.ready = {}; t.cast("aegis"); const z = (t.w as any).zones.at(-1); return z.until - (t.w as any).time; };
    const plain = life();
    t.p.powers.add("aegisPlus");
    expect(life() - plain).toBeCloseTo(POWER.aegisPlus.secs);
    t.p.hp = 10; t.step(41);
    expect(t.p.hp).toBeGreaterThan(10 + t.p.maxHp * 0.03);
    t.p.powers.add("avatarPlus"); t.p.ready = {};
    t.cast("avatar");
    const until = t.p.avatarUntil;
    expect(until - (t.w as any).time).toBeCloseTo(4 * POWER.avatarPlus.mult);
    for (let i = 0; i < 20; i++) (t.w as any).killEnemy(t.foe(), t.p);
    expect(t.p.avatarUntil - until).toBeCloseTo(POWER.avatarPlus.cap);
  });

  it("Monk: the Thunder Staff's third hit stuns; the Censer burns for 20 a pulse; Grace turns wasted healing into a shield that soaks hits", () => {
    const t = duel("monk");
    const e = t.foe(1.2); e.state = "rest"; e.until = 0;
    t.p.powers.add("stunCombo");
    for (let i = 0; i < 3; i++) { t.cast("staff"); t.step(10); }
    expect(e.state).toBe("stun");
    t.p.powers.add("scorch"); t.p.ready = {};
    t.cast("sanctuary");
    expect((t.w as any).zones.at(-1).dmg).toBe(POWER.scorch);
    t.p.powers.add("overheal"); t.p.ready = {};
    t.p.hp = t.p.maxHp - 10;
    t.w.cast("p0", "mend", 0, t.p.x, t.p.y, 0);
    expect(t.p.hp).toBe(t.p.maxHp);
    expect(t.p.shield).toBeCloseTo(Math.round(t.p.maxHp * 0.4) - 10);
    const shield = t.p.shield;
    (t.w as any).hurt(t.p, 20, t.p.x + 1, t.p.y);
    expect(t.p.hp).toBe(t.p.maxHp);
    expect(t.p.shield).toBeLessThan(shield);
  });

  it("Ranger: a fan of three arrows, arrows that go through, and venom that stacks twice as high", () => {
    const t = duel("ranger");
    t.p.powers.add("spread");
    t.cast("shot");
    expect((t.w as any).shots.length).toBe(3);
    const dmgs = (t.w as any).shots.map((s: any) => s.dmg).sort((x: number, y: number) => x - y);
    expect(dmgs[0] * 2).toBeCloseTo(dmgs[2]);
    (t.w as any).shots.length = 0; t.p.powers.delete("spread");
    const line = [2, 3, 4, 5].map((d) => t.foe(d));
    t.p.powers.add("pierce2"); t.step(12);
    t.cast("shot"); t.step(12);
    expect(line.map((e) => e.hp < e.maxHp)).toEqual([true, true, true, false]);
    t.p.powers.add("venomStacks");
    for (let i = 0; i < 25; i++) { t.p.ready = {}; t.p.mana = 80; t.cast("venom"); t.step(2); }
    expect(line[0].st.poison.length).toBe(POWER.venomStacks);
  });

  it("Wizard: a Glacier Lance chills everything in its path; Kindling's burn stacks to three; Blink gets a second charge", () => {
    const t = duel("wizard");
    const line = [2, 3, 4, 5].map((d) => t.foe(d));
    t.p.powers.add("icePierce");
    t.cast("icicle"); t.step(12);
    expect(line.every((e) => e.st.chill === 1)).toBe(true);
    const e = line[0];
    (t.w as any).burn(e, t.p);
    const one = e.st.burnDps;
    t.p.powers.add("burnStack");
    for (let i = 0; i < 5; i++) (t.w as any).burn(e, t.p);
    expect(e.st.burnDps / one).toBeCloseTo(3);
    t.legend("twinstep");
    expect((t.w as any).maxCharges(t.p, "blink")).toBe(2);
  });

  it("projectiles: bounce off walls, jump to a second enemy, split into three, and fly back, one thing per hit", () => {
    const t = duel("ranger");
    const shots = () => (t.w as any).shots as any[];
    const fly = (n = 40) => { for (let i = 0; i < n && shots().length; i++) t.step(1); };
    // Bounce: an arrow shot at the east wall comes back west.
    t.p.powers.add("bounce2");
    t.p.x = t.room.x + t.room.w - 3; t.p.y = t.room.y + t.room.h / 2 + 3;
    const west = t.foe(-4);
    t.cast("shot", 0); fly();
    expect(west.hp).toBeLessThan(west.maxHp);
    t.p.powers.delete("bounce2");
    // Chain: one arrow, two enemies that are not in a line.
    t.p.x = t.room.x + t.room.w / 2 - 4; t.p.y = t.room.y + t.room.h / 2 + 3;
    const a = t.foe(3), b = t.foe(4, 3), c = t.foe(5, -3);
    t.p.powers.add("chain"); t.step(12);
    t.cast("shot", 0); fly();
    expect([a, b, c].filter((e) => e.hp < e.maxHp).length).toBe(2);
    t.p.powers.delete("chain");
    for (const e of [a, b, c, west]) (t.w as any).enemies.splice((t.w as any).enemies.indexOf(e), 1);
    // Split: the arrow ends at its first hit and three shards carry on at 40%.
    t.p.powers.add("split"); t.step(12);
    const first = t.foe(2);
    t.cast("shot", 0);
    const whole = shots()[0].dmg;
    for (let i = 0; i < 10 && shots().length < 3; i++) t.step(1);
    expect(shots().length).toBe(3);
    for (const s of shots()) { expect(s.dmg).toBeCloseTo(whole * POWER.split.dmg); expect(s.split).toBe(false); }
    fly();
    t.p.powers.delete("split");
    (t.w as any).enemies.splice((t.w as any).enemies.indexOf(first), 1);
    // Return: the arrow hits again on its way home, for 60%.
    t.p.powers.add("return"); t.step(12);
    const target = t.foe(3);
    t.cast("shot", 0);
    const dmg = shots()[0].dmg;
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) { t.step(1); for (const ev of t.w.events as any[]) if (ev.k === "dmg" && ev.e === target.id) seen.push(ev.n); t.w.events.length = 0; if (!shots().length) break; }
    expect(seen.length).toBe(2);
    expect(seen[1] / seen[0]).toBeCloseTo(POWER.return, 1);
    expect(dmg).toBeGreaterThan(0);
  });

  it("no cast ever has more than twelve projectiles alive", () => {
    const t = duel("ranger");
    for (const pw of ["spread", "split", "bounce2", "return", "chain"] as const) t.p.powers.add(pw);
    for (let i = 0; i < 12; i++) t.foe(2 + (i % 4) * 0.8, (i % 3) - 1);
    let most = 0;
    for (let n = 0; n < 6; n++) {
      t.p.ready = {}; t.cast("shot", 0);
      for (let i = 0; i < 30; i++) {
        t.step(1);
        const byCast = new Map<number, number>();
        for (const s of (t.w as any).shots) byCast.set(s.cast, (byCast.get(s.cast) ?? 0) + 1);
        most = Math.max(most, ...byCast.values(), 0);
      }
    }
    expect(most).toBeGreaterThan(3);
    expect(most).toBeLessThanOrEqual(CAPS.projectiles);
  });

  it("every Legendary can be worn through a whole fight with every ability used, and nothing breaks", () => {
    for (const lg of LEGENDS) for (const cls of (lg.cls ?? ["crusader", "monk", "ranger", "wizard"]) as ClassId[]) {
      const t = inFight(2, 3, [cls, "monk"], 2);
      t.p.gear[lg.slot] = { slot: lg.slot, rarity: 3, name: lg.name, stats: [...(lg.stats ?? [])], legend: lg.id };
      (t.w as any).recalc(t.p);
      const kit = CLASSES[cls].kit;
      for (let i = 0; i < 260; i++) {
        t.p.hp = Math.max(t.p.hp, 30); t.p.mana = 80;
        const e = t.w.enemies[0];
        const aim = e ? Math.atan2(e.y - t.p.y, e.x - t.p.x) : 0;
        const k = kit[i % 5];
        if (ABILITY[k].how === "hold") { t.w.channel("p0", k, i % 20 < 10); } else t.w.cast("p0", k, aim, e ? e.x : t.p.x, e ? e.y : t.p.y, 0, 1);
        if (i % 37 === 0) t.w.roll("p0");
        if (i % 53 === 0) { t.p.potions = 1; t.p.hp = 20; t.w.potion("p0"); }
        if (i % 90 === 45 && e) (t.w as any).killEnemy(e, t.p);
        t.step(1);
        for (const q of t.w.players.values()) expect(Number.isFinite(q.hp) && Number.isFinite(q.x)).toBe(true);
      }
      for (const e of t.w.enemies) expect(Number.isFinite(e.hp) && Number.isFinite(e.x) && Number.isFinite(e.y)).toBe(true);
    }
  });

  it("the roll, Sanctuary and Swift Dash can have a second charge", () => {
    const t = duel("ranger");
    const rolls = () => t.w.events.filter((e: any) => e.k === "roll").length;
    t.w.roll("p0"); t.step(10); t.w.roll("p0");
    expect(rolls()).toBe(1);
    t.step(60);
    t.legend("catsgrace");
    t.w.roll("p0"); t.step(10); t.w.roll("p0"); t.step(10); t.w.roll("p0");
    expect(rolls()).toBe(3);
    t.step(70); t.w.roll("p0");
    expect(rolls()).toBe(4);
    t.legend("twindash");
    expect((t.w as any).maxCharges(t.p, "backflip")).toBe(2);
    const m = duel("monk");
    m.legend("twinsanct");
    expect((m.w as any).maxCharges(m.p, "sanctuary")).toBe(2);
  });

  it("any class: lightning on every fifth hit, bursts on every hit, a leech, Momentum, and the Echo Stone's price", () => {
    const t = duel();
    const e = t.foe(), near = t.foe(2.5, 1), far = t.foe(9, 0);
    t.p.powers.add("lightning5");
    for (let i = 0; i < 4; i++) t.hit(e);
    expect(near.hp).toBe(near.maxHp);
    t.hit(e);
    expect(near.maxHp - near.hp).toBeGreaterThan(50);
    expect(far.hp).toBe(far.maxHp);
    t.p.powers.delete("lightning5"); t.p.powers.add("explode");
    const before = near.hp;
    t.hit(e);
    expect(before - near.hp).toBeGreaterThan(20);
    expect(far.hp).toBe(far.maxHp);
    t.p.powers.delete("explode"); t.p.powers.add("leech"); t.p.hp = 10;
    const dealt = t.hit(e);
    expect(t.p.hp - 10).toBeCloseTo(dealt * 0.03, 0);
    t.p.powers.delete("leech"); t.p.powers.add("momentum");
    const plain = t.hit(e);
    t.p.momentum = 6;
    expect(t.hit(e) / plain).toBeCloseTo(1.3, 1);
    (t.w as any).hurt(t.p, 5, t.p.x + 1, t.p.y);
    expect(t.p.momentum).toBe(0);
    t.p.powers.add("echoStone"); t.p.hp = t.p.maxHp;
    const cd = ABILITY.avatar.cd;
    expect((t.w as any).cdOf(t.p, "avatar")).toBeCloseTo(cd * 0.7);
    t.cast("avatar");
    expect(t.p.hp).toBeCloseTo(t.p.maxHp * 0.9);
  });

  it("Crusader: a thrown shield, an execution, a dome that walks, and wrath let go", () => {
    const t = duel();
    t.p.powers.add("shieldThrow");
    const line = [2, 4, 6].map((d) => t.foe(d));
    t.cast("bash"); t.step(20);
    expect(line.every((e) => e.hp < e.maxHp)).toBe(true);
    t.p.powers.add("execution"); t.p.ready = {};
    const weak = t.foe(1.5, 1.5); weak.hp = weak.maxHp * 0.2;
    t.w.cast("p0", "smite", 0, weak.x, weak.y, 0);
    expect(t.w.enemies.includes(weak)).toBe(false);
    expect(t.p.ready.smite).toBe(0);
    t.p.powers.add("walkingAegis"); t.p.ready = {}; t.p.mana = CLASSES.crusader.mana;
    t.cast("aegis");
    const dome = (t.w as any).zones.at(-1);
    t.p.x += 3; t.step(2);
    expect(dome.x).toBeCloseTo(t.p.x);
    t.p.powers.add("storedWrath"); t.p.ready = {}; t.p.mana = 200; t.p.maxHp = t.p.hp = 5000;
    for (const e of line) e.x = t.p.x + 1;
    t.cast("avatar");
    for (let i = 0; i < 5; i++) (t.w as any).hurt(t.p, 100, t.p.x + 1, t.p.y);
    expect(t.p.wrath).toBe(500);
    const hp = line[0].hp;
    t.step(4 / TICK + 15);
    expect(hp - line[0].hp).toBeGreaterThan(500);
  });

  it("Monk: Martyr's Vow spends health, Twin Mercy heals a second friend, Balance hurts as it heals, thorns hold", () => {
    const t = inFight(3, 7, ["monk", "wizard", "wizard"]);
    alone(t.w); (t.w as any).rng = () => 0.5;
    const [a, b] = [t.w.players.get("p1")!, t.w.players.get("p2")!];
    a.x = t.p.x + 2; a.y = t.p.y; b.x = t.p.x + 3; b.y = t.p.y;
    a.hp = 10; b.hp = 10; t.p.mana = 0; t.p.hp = 50;
    for (const pw of ["martyr", "mendJump", "healHurts"] as const) t.p.powers.add(pw);
    const e = (t.w as any).spawnEnemy("goblin", a.x + 1, a.y, t.room.id); e.hp = e.maxHp = 1000;
    t.w.cast("p0", "mend", 0, a.x, a.y, 0);
    expect(t.p.mana).toBeCloseTo(0, 0);
    expect(t.p.hp).toBeCloseTo(50 - t.p.maxHp * 0.1 + t.p.maxHp * 0.2, 0);
    expect(a.hp).toBeGreaterThan(10);
    expect(b.hp).toBeGreaterThan(10);
    expect(e.hp).toBeLessThan(1000);
    t.p.powers.add("thorns"); t.p.ready = {}; t.p.mana = 80;
    e.x = t.p.x + 1; e.y = t.p.y; e.state = "rest"; e.until = 0;
    t.w.cast("p0", "sanctuary", 0, t.p.x, t.p.y, 0);
    t.step(21);
    expect(e.state).toBe("stun");
  });

  it("Ranger: three venom arrows, a plague that spreads, traps in a line, a volley of five", () => {
    const t = duel("ranger");
    t.p.powers.add("hydra");
    t.cast("venom");
    expect((t.w as any).shots.length).toBe(3);
    (t.w as any).shots.length = 0;
    t.p.powers.add("plague");
    const sick = t.foe(2), others = [t.foe(3, 1), t.foe(3, -1), t.foe(4, 0), t.foe(4.5, 2)];
    sick.st.poison.push({ dps: 5, until: 1e9 }, { dps: 5, until: 1e9 });
    (t.w as any).killEnemy(sick, t.p);
    expect(others.filter((e) => e.st.poison.length === 2).length).toBe(3);
    t.p.powers.add("trapLine"); t.p.ready = {};
    t.cast("traps", Math.PI);
    expect((t.w as any).traps.length).toBe(3);
    t.p.powers.add("volley"); t.p.ready = {};
    t.w.cast("p0", "focus", Math.PI, t.p.x - 2, t.p.y, 0, 1);
    expect((t.w as any).shots.filter((x: any) => x.kind === "focus").length).toBe(5);
  });

  it("Wizard: the fifth icicle freezes, a snowball grows, lava crawls, craters and aftershocks follow an eruption", () => {
    const t = duel("wizard");
    t.p.powers.add("glacialSpike");
    const e = t.foe(3);
    for (let i = 0; i < 5; i++) { t.p.ready = {}; e.st.chill = 0; e.st.chillUntil = 0; t.cast("icicle"); t.step(8); }
    expect(e.st.frozenUntil).toBeGreaterThan((t.w as any).time);
    t.p.powers.delete("glacialSpike"); t.p.powers.add("snowball"); t.p.ready = {};
    (t.w as any).enemies.splice((t.w as any).enemies.indexOf(e), 1);
    t.cast("icicle");
    const ball = (t.w as any).shots[0], r0 = ball.r, d0 = ball.dmg;
    t.step(5);
    expect(ball.r).toBeGreaterThan(r0); expect(ball.dmg).toBeGreaterThan(d0);
    for (const pw of ["livingEruption", "twinCraters", "aftershocks"] as const) t.p.powers.add(pw);
    t.p.ready = {}; t.p.mana = 200;
    const side = t.foe(3, 3);
    t.w.cast("p0", "eruption", 0, t.p.x + 3, t.p.y, 0);
    const lava = (t.w as any).zones.at(-1), y0 = lava.y;
    t.step(12);
    expect(side.hp).toBeLessThan(side.maxHp); // a crater beside the blast
    t.step(30);
    expect(lava.y).toBeGreaterThan(y0 + 1); // crawling toward the enemy beside it
    const bursts = (t.w.events as any[]).filter((ev) => ev.k === "burst" && ev.c === 4).length;
    expect(bursts).toBeGreaterThanOrEqual(1 + 2 + 2);
  });

  it("an elite's attack winds up in 55% of the usual time", () => {
    const run = (elite: boolean) => {
      const t = duel();
      const e = (t.w as any).spawnEnemy("goblin", t.p.x + 1.2, t.p.y, t.room.id, elite ? ["shielded"] : undefined);
      t.p.invulnUntil = 1e9;
      for (let i = 0; i < 80; i++) { t.step(1); const tg = t.w.telegraphs.find((x) => x.src === e.id); if (tg) return tg.dur; }
      return 0;
    };
    const plain = run(false);
    expect(plain).toBeGreaterThan(0);
    expect(run(true) / plain).toBeCloseTo(0.55);
  });

  it("the last fifteen: oaths, mirrors, marks and a dodge that gives the dash back", () => {
    const t = duel();
    const e = t.foe(1.5);
    const blow = (src: any = null) => { t.p.hp = t.p.maxHp; (t.w as any).hurt(t.p, 40, e.x, e.y, src); return t.p.maxHp - t.p.hp; };
    (t.w as any).rng = () => 0.9; // no blocks
    const plain = blow(e);
    t.p.powers.add("tauntingOath"); e.taunt = "p0"; e.tauntUntil = 1e9;
    expect(blow(e) / plain).toBeCloseTo(0.8, 1);
    expect(blow(null)).toBe(plain);
    t.p.powers.add("aegisReflect"); t.cast("aegis");
    const hp = e.hp;
    expect(blow(e)).toBe(0);
    t.step(1);
    expect(hp - e.hp).toBeGreaterThanOrEqual(40);
    t.p.powers.add("smiteMark"); t.p.ready = {}; t.step(80);
    t.w.cast("p0", "smite", 0, e.x, e.y, 0);
    t.p.hp = 10;
    t.hit(e);
    expect(t.p.hp).toBeCloseTo(10 + t.p.maxHp * 0.02, 0);
    const r = duel("ranger");
    r.p.powers.add("rebound"); r.p.ready.backflip = 1e9;
    r.w.roll("p0");
    (r.w as any).hurt(r.p, 10, r.p.x + 1, r.p.y);
    expect(r.p.ready.backflip).toBe(0);
  });

  it("the last fifteen: arrows that seek, traps that shoot, and a Chi Sanctuary", () => {
    const t = duel("ranger");
    const off = t.foe(5, 1.6);
    t.cast("shot", 0); t.step(14);
    expect(off.hp).toBe(off.maxHp); // a straight arrow goes by
    t.p.powers.add("homing");
    t.cast("shot", 0); t.step(14);
    expect(off.hp).toBeLessThan(off.maxHp);
    expect((t.w.events as any[]).some((ev) => ev.k === "pjv")).toBe(true);
    t.p.powers.add("turret"); t.p.ready = {};
    const hp = off.hp;
    off.x = t.p.x + 3; off.y = t.p.y + 3;
    t.cast("traps");
    t.step(40);
    expect(off.hp).toBeLessThan(hp);
    t.step(100);
    expect((t.w as any).traps.length).toBe(0); // five seconds, then gone
    const m = duel("monk");
    m.p.powers.add("chi");
    const e = m.foe(1.2);
    for (let i = 0; i < 30; i++) m.hit(e, true);
    expect(m.p.chi).toBe(3);
    m.p.mana = 50;
    m.cast("sanctuary");
    expect(m.p.mana).toBeCloseTo(50, 0);
    expect((m.w as any).zones.at(-1).r).toBeCloseTo(3.5 * 2);
    expect(m.p.chi).toBe(0);
  });

  it("the last fifteen: three elements in harmony, a swap of places, and two spells held at once", () => {
    const t = duel("wizard");
    const e = t.foe(3);
    t.p.powers.add("harmony");
    const hit = (tint: number) => { const b = e.hp; (t.w as any).hitEnemy(e, 100, t.p, tint); return b - e.hp; };
    const plain = hit(5);
    hit(4);
    expect(hit(6) / plain).toBeCloseTo(1.3, 1);
    t.step(90);
    expect(hit(5)).toBe(plain); // the other two are stale
    t.p.powers.delete("harmony"); t.p.powers.add("blinkSwap");
    const from = { x: t.p.x, y: t.p.y };
    t.w.cast("p0", "blink", 0, e.x, e.y, 0);
    expect(e.x).toBe(from.x); expect(e.y).toBe(from.y);
    t.p.powers.add("dualCast");
    e.x = t.p.x + 2; e.y = t.p.y; t.p.aim = 0; t.p.mana = 80; t.p.blinkRegenUntil = 0; // not Blink's faster mana: only what the two spells cost
    t.w.events.length = 0;
    t.w.channel("p0", "flame", true);
    t.step(10);
    const tints = new Set((t.w.events as any[]).filter((ev) => ev.k === "dmg").map((ev) => ev.c));
    expect(tints.has(4) && tints.has(6)).toBe(true);
    expect(80 - t.p.mana).toBeGreaterThan((8 + 6) * 0.4);
  });
});

describe("reactions", () => {
  const hits = (w: World) => (w as any).events.filter((ev: any) => ev.k === "react").map((ev: any) => ev.n);

  it("Shatter: a Smite on a frozen enemy ends the freeze, hits half as hard again and chills enemies near; a sword swing does not", () => {
    const t = inFight(1, 7, ["crusader"]);
    alone(t.w);
    const w = t.w as any;
    const e = dummy(t.w, t.p, t.room.id, 1.2), near = dummy(t.w, t.p, t.room.id, 2.6, "goblin");
    const smite = () => { t.p.mana = 100; t.p.ready.smite = 0; const before = e.hp; t.w.cast("p0", "smite", 0, e.x, e.y, 0); return before - e.hp; };
    // Count crits out: keep the smaller of two blows.
    const plain = Math.min(smite(), smite());
    e.st.frozenUntil = w.time + 5;
    t.w.cast("p0", "swing", 0, e.x, e.y, 0);
    expect(e.st.frozenUntil).toBeGreaterThan(w.time);
    w.events.length = 0;
    const broke = smite();
    expect(hits(t.w)).toEqual(["shatter"]);
    expect(e.st.frozenUntil).toBeLessThanOrEqual(w.time);
    expect(broke).toBeGreaterThanOrEqual(Math.round(plain * REACT.shatter.mult) - 1);
    expect(near.st.chill).toBe(1);
    // Nothing frozen, nothing to shatter.
    w.events.length = 0;
    smite();
    expect(hits(t.w)).toEqual([]);
  });

  it("Short-Circuit: an icicle on a shocked enemy ends its shock, and enemies near take lightning and are shocked for a moment", () => {
    const t = inFight(1, 7, ["wizard"]);
    alone(t.w);
    const w = t.w as any;
    const e = dummy(t.w, t.p, t.room.id, 2), near = dummy(t.w, t.p, t.room.id, 4, "goblin"), far = dummy(t.w, t.p, t.room.id, 9, "goblin");
    e.st.shockUntil = w.time + 4;
    t.w.cast("p0", "icicle", 0, e.x, e.y, 0);
    t.step(6);
    expect(e.st.shockUntil).toBe(0);
    expect(near.st.shockUntil).toBeGreaterThan(w.time);
    expect(near.st.shockUntil).toBeLessThanOrEqual(w.time + REACT.snap.shock);
    expect(near.hp).toBeLessThan(near.maxHp);
    expect(far.st.shockUntil).toBe(0);
    expect(far.hp).toBe(far.maxHp);
    // A second icicle finds no shock to use.
    const hp = near.hp;
    t.w.cast("p0", "icicle", 0, e.x, e.y, 0);
    t.step(6);
    expect(near.hp).toBe(hp);
  });

  it("Cinderpop and Rupture: a Shield Bash on a burning or bleeding enemy ends that effect and leaves a short pool where it stood; a sword's nudge does not", () => {
    const t = inFight(1, 7, ["crusader"]);
    alone(t.w);
    const w = t.w as any;
    const e = dummy(t.w, t.p, t.room.id, 1.2);
    const bash = () => { t.p.mana = 100; t.p.ready.bash = 0; t.w.cast("p0", "bash", 0, e.x, e.y, 0); };
    e.st.burnUntil = w.time + 3; e.st.burnDps = 1; e.st.by = "p0";
    t.w.cast("p0", "swing", 0, e.x, e.y, 0);
    expect(w.zones.length).toBe(0);
    const at = { x: e.x, y: e.y };
    bash();
    expect(e.st.burnUntil).toBe(0);
    expect(w.zones.map((z: any) => [z.kind, z.x, z.y, z.r, !!z.blood])).toEqual([["lava", at.x, at.y, REACT.cinder.r, false]]);
    // The pool is gone after its few seconds.
    t.step(Math.ceil(REACT.cinder.secs / TICK) + 2);
    expect(w.zones.length).toBe(0);
    // Bleeding: blood, which bleeds whoever walks in it but does not cripple.
    e.x = t.p.x + 1.2; e.y = t.p.y; e.vx = e.vy = 0; e.pushUntil = 0; w.history = [];
    e.st.burnUntil = 0; e.st.bleedUntil = w.time + 3; e.st.bleedDps = 1; e.st.by = "p0";
    bash();
    expect(e.st.bleedUntil).toBe(0);
    expect(w.zones.map((z: any) => [z.kind, !!z.blood])).toEqual([["caltrops", true]]);
    const walker = dummy(t.w, { x: w.zones[0].x, y: w.zones[0].y }, t.room.id, 0, "goblin");
    const pace = w.paceOf(walker);
    t.step(12);
    expect(walker.st.bleedUntil).toBeGreaterThan(w.time);
    expect(w.paceOf(walker)).toBeCloseTo(pace, 5);
    // An enemy with neither leaves nothing.
    w.zones.length = 0;
    w.enemies.splice(w.enemies.indexOf(walker), 1);
    e.x = t.p.x + 1.2; e.y = t.p.y; e.st.burnUntil = e.st.bleedUntil = 0; w.history = [];
    bash();
    expect(w.zones.length).toBe(0);
  });

  it("a powder barrel shatters the frozen enemies it catches", () => {
    const t = inFight(1, 7, ["crusader"]);
    alone(t.w);
    const w = t.w as any;
    const e = dummy(t.w, t.p, t.room.id, 3);
    const barrel = w.spawnEnemy("barrel", t.p.x + 1.2, t.p.y, t.room.id);
    e.st.frozenUntil = w.time + 5;
    w.events.length = 0;
    t.w.cast("p0", "swing", 0, barrel.x, barrel.y, 0);
    expect(hits(t.w)).toEqual(["shatter"]);
    expect(e.st.frozenUntil).toBe(0);
  });

  it("Cleansing Palm cures a friend of every ailment, poisoned or not", () => {
    const t = inFight(2, 7, ["monk", "crusader"]);
    alone(t.w);
    const w = t.w as any;
    const friend = t.w.players.get("p1")!;
    friend.x = t.p.x + 4; friend.y = t.p.y;
    friend.rootUntil = friend.silenceUntil = friend.bleedUntil = friend.slowUntil = friend.stunUntil = w.time + 9;
    t.p.mana = 100;
    t.w.cast("p0", "palm", 0, friend.x, friend.y, 0);
    t.say("p0", t.p.x + 3.5, t.p.y);
    t.step(8);
    for (const k of ["rootUntil", "silenceUntil", "bleedUntil", "slowUntil", "stunUntil", "poisonUntil"] as const) expect(friend[k]).toBe(0);
  });
});

describe("weapon styles", () => {
  /** Put a weapon of a style in a player's hand. */
  const arm = (w: World, p: any, art: string) => { p.gear.weapon = { slot: "weapon", rarity: 2, name: "Test, " + art, stats: [], art }; (w as any).recalc(p); };

  it("every class has four styles, and an armoury chest offers three different Rare weapons of the opener's class", () => {
    for (const cls of ["crusader", "monk", "ranger", "wizard"] as ClassId[]) {
      expect(ART_IDS.filter((a) => ARTS[a].cls === cls).length).toBe(4);
      const cards = armsCards(rng32(5), cls, 3).map((c) => (c.kind === "gear" ? c.item : null)!);
      expect(cards.length).toBe(3);
      expect(new Set(cards.map((it) => it.art)).size).toBe(3);
      for (const it of cards) { expect(it.slot).toBe("weapon"); expect(it.rarity).toBe(2); expect(ARTS[it.art!].cls).toBe(cls); expect(it.name).toContain(ARTS[it.art!].name); }
    }
  });

  it("the tower's second floor always has an armoury chest; it takes the place of a Lesser Blessing chest, never the gear chest", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const w = new World(seed, 2, 0);
      expect(w.rewards.filter((r) => r === "arms").length).toBe(1);
      expect(w.rewards.filter((r) => r === "champion").length).toBe(1);
      expect(new World(seed, 1, 0).rewards.includes("arms")).toBe(false);
    }
  });

  it("opening an armoury chest: you choose one weapon, wear it, and what you held goes to your backpack", () => {
    const t = inFight(1, 7, ["ranger"]);
    alone(t.w);
    const w = t.w as any;
    arm(t.w, t.p, "repeater");
    w.grant(t.p, "arms", 0, 0);
    const reward = t.p.pending.at(-1)!;
    expect(reward.what).toBe("arms");
    const want = (reward.cards[1] as any).item;
    t.w.pick("p0", reward.id, 1);
    expect(t.p.gear.weapon).toEqual(want);
    expect(t.p.bag.map((it: any) => it.art)).toEqual(["repeater"]);
  });

  it("a style changes how often you attack: a Repeater is faster, a Longbow slower, and a style of another class does nothing", () => {
    const t = inFight(1, 7, ["ranger"]);
    const w = t.w as any;
    const plain = w.cdOf(t.p, "shot");
    arm(t.w, t.p, "repeater"); expect(w.cdOf(t.p, "shot")).toBeCloseTo(plain * ARTS.repeater.cd, 5);
    arm(t.w, t.p, "longbow"); expect(w.cdOf(t.p, "shot")).toBeCloseTo(plain * ARTS.longbow.cd, 5);
    expect(w.cdOf(t.p, "venom")).toBeCloseTo(ABILITY.venom.cd, 5);
    arm(t.w, t.p, "rapier"); expect(w.cdOf(t.p, "shot")).toBeCloseTo(plain, 5);
  });

  it("a Fan Bow looses four arrows and a Forked Wand three icicles, and only one of them gives mana", () => {
    for (const [cls, art, key, n] of [["ranger", "fanbow", "shot", 4], ["wizard", "triwand", "icicle", 3]] as const) {
      const t = inFight(1, 7, [cls]);
      alone(t.w);
      const w = t.w as any;
      arm(t.w, t.p, art);
      const e = dummy(t.w, t.p, t.room.id, 1.0, "ogre");
      t.p.mana = 0;
      t.w.cast("p0", key, 0, e.x, e.y, 0);
      expect(w.shots.length + e.hitBy.size > 0).toBe(true);
      expect(w.events.filter((ev: any) => ev.k === "pj").length).toBe(n);
      t.step(8);
      // All of them struck the ogre, point-blank; mana came from one.
      expect(w.events.filter((ev: any) => ev.k === "dmg").length).toBeGreaterThanOrEqual(n);
      expect(Math.floor(t.p.mana)).toBe(4);
    }
  });

  it("a Longbow's arrow goes through one enemy; an Orb Staff's orb goes through them all, slowly", () => {
    const t = inFight(1, 7, ["ranger"]);
    alone(t.w);
    const w = t.w as any;
    arm(t.w, t.p, "longbow");
    const a = dummy(t.w, t.p, t.room.id, 2, "goblin"), b = dummy(t.w, t.p, t.room.id, 4, "goblin"), c3 = dummy(t.w, t.p, t.room.id, 6, "goblin");
    t.w.cast("p0", "shot", 0, a.x, a.y, 0);
    t.step(10);
    expect([a, b, c3].map((e) => e.hp < e.maxHp)).toEqual([true, true, false]);
    const u = inFight(1, 7, ["wizard"]);
    alone(u.w);
    arm(u.w, u.p, "orb");
    const row = [2, 3.5, 5].map((d) => dummy(u.w, u.p, u.room.id, d, "goblin"));
    u.w.cast("p0", "icicle", 0, row[0].x, row[0].y, 0);
    const orb = (u.w as any).shots[0];
    expect(Math.hypot(orb.vx, orb.vy)).toBeLessThan(10);
    u.step(20);
    expect(row.every((e) => e.hp < e.maxHp && e.st.chill > 0)).toBe(true);
  });

  it("a Glacier Staff's icicle hits far harder and freezes about four times in ten", () => {
    const t = inFight(1, 7, ["wizard"]);
    alone(t.w);
    const w = t.w as any;
    arm(t.w, t.p, "glacier");
    let frozen = 0, most = 0;
    for (let i = 0; i < 60; i++) {
      const e = dummy(t.w, t.p, t.room.id, 1.5, "ogre");
      t.p.ready.icicle = 0;
      t.w.cast("p0", "icicle", 0, e.x, e.y, 0);
      t.step(4);
      if (e.st.frozenUntil > w.time) frozen++;
      most = Math.max(most, e.maxHp - e.hp);
      w.enemies.length = 0; w.shots.length = 0;
    }
    expect(frozen).toBeGreaterThan(12);
    expect(frozen).toBeLessThan(40);
    expect(most).toBeGreaterThan(8 * 2);
  });

  it("a Rapier lunges after a moment: it strikes and shoves what stands in the line of the cursor, far past a sword's reach", () => {
    const t = inFight(1, 7, ["crusader"]);
    alone(t.w);
    const w = t.w as any;
    arm(t.w, t.p, "rapier");
    const ahead = dummy(t.w, t.p, t.room.id, 3), aside = dummy(t.w, t.p, t.room.id, 0, "goblin");
    aside.x = t.p.x + 1.5; aside.y = t.p.y + 2.2; w.history = [];
    const x0 = ahead.x;
    t.w.cast("p0", "swing", 0, ahead.x, ahead.y, 0);
    expect(ahead.hp).toBe(ahead.maxHp);
    t.step(Math.ceil(ARTS.rapier.delay! / TICK) + 4);
    expect(ahead.hp).toBeLessThan(ahead.maxHp);
    expect(ahead.x).toBeGreaterThan(x0 + 1);
    expect(aside.hp).toBe(aside.maxHp);
    // The server lets the Crusader cover the lunge's distance in that moment.
    expect(t.p.leap).toBeGreaterThanOrEqual(ARTS.rapier.lunge!);
  });

  it("a Greatsword sweeps past the shoulder, Twin Blades strike twice, and a Windblade throws its slash", () => {
    const t = inFight(1, 7, ["crusader"]);
    alone(t.w);
    const w = t.w as any;
    const side = dummy(t.w, t.p, t.room.id, 0);
    // An enemy at 85 degrees from the aim: outside a sword's arc, inside a Greatsword's.
    side.x = t.p.x + Math.cos(1.48) * 1.6; side.y = t.p.y + Math.sin(1.48) * 1.6; w.history = [];
    const swing = () => { t.p.ready.swing = 0; const hp = side.hp; t.w.cast("p0", "swing", 0, t.p.x + 3, t.p.y, 0); t.step(5); return hp - side.hp; };
    expect(swing()).toBe(0);
    arm(t.w, t.p, "greatsword");
    expect(swing()).toBeGreaterThan(0);
    // Twin Blades: two numbers for one press.
    side.x = t.p.x + 1.4; side.y = t.p.y; w.history = [];
    arm(t.w, t.p, "twinblades");
    w.events.length = 0;
    swing();
    expect(w.events.filter((ev: any) => ev.k === "dmg" && ev.e === side.id).length).toBe(2);
    // Windblade: a wave flies on to an enemy far out of reach.
    arm(t.w, t.p, "windblade");
    const far = dummy(t.w, t.p, t.room.id, 5, "goblin");
    swing(); t.step(8);
    expect(far.hp).toBeLessThan(far.maxHp);
  });

  it("the Monk's styles: a Spear reaches further and shoves with every thrust, a Whirling Staff hits behind, a Maul's third blow strikes all around", () => {
    const t = inFight(1, 7, ["monk"]);
    alone(t.w);
    const w = t.w as any;
    const hit = () => { t.p.ready.staff = 0; t.w.cast("p0", "staff", 0, t.p.x + 3, t.p.y, 0); };
    const far = dummy(t.w, t.p, t.room.id, 2.9);
    hit(); expect(far.hp).toBe(far.maxHp);
    arm(t.w, t.p, "spear");
    t.p.combo = 0; w.events.length = 0;
    const x0 = far.x;
    hit(); t.step(5);
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(far.x).toBeGreaterThan(x0 + 0.8);
    // Behind the Monk.
    w.enemies.length = 0;
    const back = dummy(t.w, t.p, t.room.id, -1.4);
    arm(t.w, t.p, "sticks"); hit(); expect(back.hp).toBe(back.maxHp);
    arm(t.w, t.p, "whirl"); hit(); expect(back.hp).toBeLessThan(back.maxHp);
    // The Maul: first two blows miss what is behind, the third does not.
    arm(t.w, t.p, "maul");
    back.hp = back.maxHp; t.p.combo = 0; t.p.comboAt = w.time;
    hit(); hit(); expect(back.hp).toBe(back.maxHp);
    hit(); expect(back.hp).toBeLessThan(back.maxHp);
  });
});

describe("the three levels", () => {
  it("the tower is fifteen floors: a boss on floors 5, 10 and 15, and the run is won only at the top", () => {
    expect(LAST_FLOOR).toBe(15);
    for (const floor of [5, 10, 15]) expect(makeFloor(3, floor).boss).toBeTruthy();
    for (const floor of [4, 6, 9, 11, 14]) expect(makeFloor(3, floor).boss).toBeFalsy();
    const w = new World(3, 5, 0);
    w.addPlayer("p0", "P", "crusader");
    (w as any).nextFloor();
    expect(w.over).toBeFalsy();
    expect(w.floorNo).toBe(6);
    const top = new World(3, 15, 0);
    top.addPlayer("p0", "P", "crusader");
    (top as any).nextFloor();
    expect(top.over).toBe("won");
  });

  it("each level sends its own enemies and its own bosses, and later ones warn for less time but never under 0.65 seconds", () => {
    for (const [i, floor] of [[0, 2], [1, 7], [2, 12]] as const) {
      const t = inFight(1, 7, ["crusader"], floor);
      // Its own enemies, plus the imp and the rift that some room modifiers bring on any level.
      const allowed = new Set<string>([...Object.values(LEVEL_FOES[i]).flat(), "imp", "rift"]);
      const seen = new Set<string>();
      void BARREL_CHANCE;
      for (let n = 0; n < 4000 && t.w.locked.size; n++) { for (const e of [...t.w.enemies]) { seen.add(e.type); (t.w as any).killEnemy(e, t.p); } t.p.hp = t.p.maxHp; t.step(1); }
      expect(seen.size).toBeGreaterThan(0);
      for (const type of seen) expect(allowed.has(type), type).toBe(true);
    }
    for (const [i, floor] of [[0, 5], [1, 10], [2, 15]] as const) for (let seed = 1; seed <= 6; seed++) {
      const w = new World(seed, floor, 0);
      const p = w.addPlayer("p0", "P", "crusader");
      const room = w.floor.rooms[w.floor.boss!.room];
      p.x = room.x + room.w / 2; p.y = room.y + room.h / 2 + 6; p.invulnUntil = 1e9;
      let ms = 0;
      for (let n = 0; n < 40; n++) w.step((ms += 50));
      const boss = w.enemies.find((e) => e.boss)!;
      expect(LEVEL_FOES[i].bosses).toContain(boss.type);
      // The boss fights for a while without anything going wrong.
      for (let n = 0; n < 600; n++) { w.step((ms += 50)); boss.hp = Math.max(boss.hp, 50); }
      expect(Number.isFinite(boss.x) && Number.isFinite(boss.y)).toBe(true);
    }
    for (const [name, def] of Object.entries(ENEMIES)) if (!def.touch && def.dmg > 0) expect(def.warn, name).toBeGreaterThanOrEqual(0.65);
    expect(new Set(ENEMY_TYPES).size).toBe(Object.keys(ENEMIES).length);
  });

  it("enemies and players are stronger on later floors, and Legendaries are held back by level", () => {
    const hp = (floor: number) => { const w = new World(1, floor, 0); w.addPlayer("p0", "P", "crusader"); return (w as any).scaleHp("goblin"); };
    expect(hp(6)).toBeGreaterThan(hp(5));
    expect(hp(15) / hp(1)).toBeGreaterThan(3);
    const r = rng32(9);
    const levels = (floor: number) => new Set(Array.from({ length: 600 }, (_, i) => legendLevel(makeItem(r, (["crusader", "monk", "ranger", "wizard"] as ClassId[])[i % 4], SLOTS[i % 3], 3, floor).legend!)));
    expect([...levels(3)]).toEqual([1]);
    expect([...levels(8)].sort()).toEqual([1, 2]);
    expect([...levels(13)].sort()).toEqual([1, 2, 3]);
    expect(LEGENDS.filter((l) => legendLevel(l.id) === 3).length).toBe(15);
  });
});
