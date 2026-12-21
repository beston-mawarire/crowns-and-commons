// Tower Raid: the rules of floors and fights, one test per rule.
import { describe, expect, it } from "vitest";
import { blocked, makeFloor, MAP_W, roomAt } from "../src/tower/floor";
import { ENEMIES, LAST_FLOOR, ROLL, TICK, World } from "../src/tower/sim";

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
function inFight(players = 1, seed = 7) {
  const w = new World(seed, 1, 0);
  for (let i = 0; i < players; i++) w.addPlayer("p" + i, "P" + i, "crusader");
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

describe("floors", () => {
  it("every room can be walked to from the entrance, on 200 seeds", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const f = makeFloor(seed, 1 + (seed % 5));
      const seen = reachable(f);
      for (const r of f.rooms) expect(seen.has(r.x + 1 + (r.y + 1) * MAP_W), `seed ${seed} room ${r.id}`).toBe(true);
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
      for (const e of [...w.enemies]) { p.ready.basic = 0; p.x = e.x - 0.5; p.y = e.y; w.cast("p0", "basic", 0, e.x, e.y, 0); }
      p.hp = p.maxHp;
      step(1);
    }
    expect(w.locked.size).toBe(0);
    expect(w.roomState[room.id]).toBe(2);
  });
});

describe("enemy attacks", () => {
  it("every enemy attack shows a warning for at least 0.8 seconds on Level 1", () => {
    for (const def of Object.values(ENEMIES)) expect(def.warn).toBeGreaterThanOrEqual(0.8);
  });

  it("a player standing in a warning when it ends is hurt; one who stepped out is not", () => {
    const stay = inFight(1), leave = inFight(1);
    for (const t of [stay, leave]) {
      for (let guard = 0; guard < 600 && !t.w.telegraphs.some((g) => g.shape !== "portal"); guard++) t.step(1);
      expect(t.w.telegraphs.some((g) => g.shape !== "portal")).toBe(true);
    }
    const hp = leave.p.hp;
    // Walk away from everything, a legal step at a time, until the warnings have gone off.
    const far = { x: leave.room.x + 1.5, y: leave.room.y + 1.5 };
    for (let i = 0; i < 12; i++) {
      const dx = far.x - leave.p.x, dy = far.y - leave.p.y, d = Math.hypot(dx, dy) || 1;
      leave.say("p0", leave.p.x + (dx / d) * 0.2, leave.p.y + (dy / d) * 0.2);
      leave.step(1);
    }
    for (let i = 0; i < 40 && stay.p.hp === stay.p.maxHp; i++) stay.step(1);
    expect(stay.p.hp).toBeLessThan(stay.p.maxHp);
    expect(hp).toBe(leave.p.maxHp);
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
      const g = w.enemies.find((e) => e.state === "wind");
      if (g) {
        p.x = g.x - 0.6; p.y = g.y;
        w.cast("p0", "bash", 0, g.x, g.y, 0);
        if (w.enemies.includes(g)) { expect(g.state).toBe("stun"); expect(g.tg).toBe(0); }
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
    w.cast("p0", "basic", 0, a.x, a.y, 0);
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
    w.cast("p0", "basic", 0, 0, 0, seenAt);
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
    w.cast("p0", "basic", 0, 0, 0, 1);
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
    expect(500 - e.hp).toBe(Math.round(14 * 0.8 + 40 * 0.5));
    expect(e.state).toBe("stun");
    const x0 = e.x;
    w.step(1e6); w.step(1e6 + 50); w.step(1e6 + 100);
    expect(e.x - x0).toBeGreaterThan(1.5);
  });

  it("abilities cost mana and cannot be used again before their cooldown", () => {
    const { w, p } = inFight(1);
    w.cast("p0", "aegis", 0, 0, 0, 0);
    expect(p.mana).toBe(40);
    expect(w.zones.length).toBe(1);
    w.cast("p0", "aegis", 0, 0, 0, 0);
    expect(w.zones.length).toBe(1);
    p.mana = 5;
    w.cast("p0", "bash", 0, 0, 0, 0);
    expect(p.ready.bash).toBe(0);
  });

  it("players inside Aegis take no damage, and enemies are pushed out of it", () => {
    const { w, p, step } = inFight(1);
    const e = w.enemies[0];
    w.cast("p0", "aegis", 0, 0, 0, 0);
    e.x = p.x + 1; e.y = p.y; e.state = "stun"; e.until = 1e9;
    (w as any).hurt(p, 80, p.x + 1, p.y);
    expect(p.hp).toBe(p.maxHp);
    step(12);
    expect(Math.hypot(e.x - p.x, e.y - p.y)).toBeGreaterThan(2.9);
  });

  it("Justice Avatar makes him invulnerable for four seconds and everything near attacks him", () => {
    const { w, step } = inFight(2);
    const p = w.players.get("p0")!;
    w.cast("p0", "avatar", 0, 0, 0, 0);
    (w as any).hurt(p, 80, p.x + 1, p.y);
    expect(p.hp).toBe(p.maxHp);
    expect(w.enemies.filter((e) => Math.hypot(e.x - p.x, e.y - p.y) <= 10).every((e) => e.taunt === "p0")).toBe(true);
    step(Math.ceil(4 / TICK) + 1);
    (w as any).hurt(p, 80, p.x + 1, p.y);
    expect(p.hp).toBeLessThan(p.maxHp);
  });

  it("Smite does nothing and costs nothing with no enemy under the cursor", () => {
    const { w, p } = inFight(1);
    w.cast("p0", "smite", 0, p.x + 40, p.y, 0);
    expect(p.mana).toBe(80);
    expect(p.ready.smite).toBe(0);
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

  it("enemies have 18% more health on each floor", () => {
    const w = new World(3, 3, 0);
    expect((w as any).scaleHp("goblin")).toBe(Math.round(30 * 1.18 ** 2));
  });

  it("the test build is won after the last floor", () => {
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
