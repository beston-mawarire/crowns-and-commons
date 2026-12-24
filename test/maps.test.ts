// Tower Raid: the open maps the tower is being rebuilt on. One test per rule a map must keep.
import { describe, expect, it, vi } from "vitest";
// These tests make hundreds of whole maps: slow on a busy build machine, so they get more time than the usual five seconds.
vi.setConfig({ testTimeout: 60000 });
// The map maker's own text, read by the test runner, for the last rule below.
// @ts-ignore: a "?raw" import is the test runner's, not TypeScript's.
import mapsSource from "../src/tower/maps.ts?raw";
import { AID, HAP, KNACK, LEAP, OPEN, World, TICK, MERCHANT, howOf, drainOf, rerollPrice, servicePrice } from "../src/tower/sim";
import { MAP_W } from "../src/tower/floor";
import { makeOpenMap, mapHash, openFloor, themeOfFloor, walkFrom, MAP_RULES, OPEN_FLOORS, THEMES } from "../src/tower/maps";

describe("open maps", () => {
  it("every map of every kind passes its checks at the first seeds, without running out of tries", () => {
    for (const theme of THEMES) for (let seed = 1; seed <= 80; seed++) {
      const m = makeOpenMap(seed, theme);
      expect(m.problems, `${theme} ${seed}`).toEqual([]);
      expect(m.stats.pathTiles).toBeGreaterThanOrEqual(MAP_RULES.path[theme][0]);
      expect(m.stats.ways).toBeGreaterThanOrEqual(1);
    }
  });

  it("the same seed builds the same map, and different seeds build different ones", () => {
    for (const theme of THEMES) {
      expect(mapHash(makeOpenMap(7, theme))).toBe(mapHash(makeOpenMap(7, theme)));
      expect(mapHash(makeOpenMap(7, theme))).not.toBe(mapHash(makeOpenMap(8, theme)));
    }
  });

  it("all of a map's floor can be walked to from the way in, and its edge is solid rock", () => {
    for (const theme of THEMES) for (let seed = 1; seed <= 20; seed++) {
      const m = makeOpenMap(seed, theme), dist = walkFrom(m.solid, m.start.x, m.start.y);
      for (let i = 0; i < m.solid.length; i++) if (!m.solid[i]) expect(dist[i]).toBeGreaterThanOrEqual(0);
      for (let x = 0; x < m.w; x++) { expect(m.solid[x]).toBe(1); expect(m.solid[x + (m.h - 1) * m.w]).toBe(1); }
      for (let y = 0; y < m.h; y++) { expect(m.solid[y * m.w]).toBe(1); expect(m.solid[m.w - 1 + y * m.w]).toBe(1); }
    }
  });

  it("no passage is narrower than three tiles: every floor tile lies in some three-by-three square of floor", () => {
    for (const theme of THEMES) for (let seed = 1; seed <= 20; seed++) {
      const m = makeOpenMap(seed, theme), ok = new Uint8Array(m.solid.length);
      for (let y = 0; y < m.h - 2; y++) for (let x = 0; x < m.w - 2; x++) {
        let clear = true;
        for (let oy = 0; oy < 3 && clear; oy++) for (let ox = 0; ox < 3; ox++) if (m.solid[x + ox + (y + oy) * m.w]) { clear = false; break; }
        if (clear) for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) ok[x + ox + (y + oy) * m.w] = 1;
      }
      let tight = 0;
      for (let i = 0; i < m.solid.length; i++) if (!m.solid[i] && !ok[i]) tight++;
      expect(tight, `${theme} ${seed}`).toBe(0);
    }
  });

  it("the route found runs from the way in to the way out one step at a time, over floor", () => {
    for (const theme of THEMES) {
      const m = makeOpenMap(3, theme);
      expect(m.path[0]).toBe(m.start.x + m.start.y * m.w);
      expect(m.path.at(-1)).toBe(m.exit.x + m.exit.y * m.w);
      for (let i = 1; i < m.path.length; i++) { expect(m.solid[m.path[i]]).toBe(0); expect([1, m.w]).toContain(Math.abs(m.path[i] - m.path[i - 1])); }
    }
  });

  it("the rebuilt tower has nine floors: caves on 1 to 3, the labyrinth on 4 to 6, the palace on 7 to 9", () => {
    expect(OPEN_FLOORS).toBe(9);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(themeOfFloor)).toEqual(["cave", "cave", "cave", "maze", "maze", "maze", "palace", "palace", "palace"]);
    expect(openFloor(11, 5).theme).toBe("maze");
    expect(mapHash(openFloor(11, 1))).not.toBe(mapHash(openFloor(11, 2)));
  });

  it("the map maker uses nothing that could differ between a server and a browser", () => {
    const code = (mapsSource as string).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const banned of ["Math.sin", "Math.cos", "Math.tan", "Math.atan", "Math.exp", "Math.log", "Math.pow", "Math.random", "Math.hypot", "Date.", "**"]) expect(code.includes(banned), banned).toBe(false);
  });
});

describe("playing on an open floor", () => {
  /** An open climb with one player, and a way to run the clock. */
  const climb = (seed = 7, floorNo = 1, cls: "crusader" | "wizard" = "crusader") => {
    const w = new World(seed, floorNo, 0, true);
    const p = w.addPlayer("p0", "P0", cls);
    let ms = 0;
    const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); };
    step(2);
    return { w, p, step, any: w as any };
  };

  it("an open climb is nine floors in three levels, and its last floor is as hard as the old tower's fifteenth", () => {
    for (const [floorNo, level, kind] of [[1, 1, "cave"], [3, 1, "cave"], [4, 2, "maze"], [7, 3, "palace"], [9, 3, "palace"]] as const) {
      const t = climb(3, floorNo), full = t.w.full() as any;
      expect(full.lvl).toBe(level); expect(full.last).toBe(9); expect(full.open).toBe(1);
      expect(t.w.floor.open!.theme).toBe(kind);
    }
    expect(climb(3, 9).any.depth).toBe(14);
    expect(climb(3, 1).any.depth).toBe(0);
    // The old tower is as it was.
    const old = new World(3, 15, 0);
    expect((old as any).depth).toBe(14); expect((old.full() as any).last).toBe(15); expect(old.packs.length).toBe(0);
  });

  it("packs wait all over the map, none near the way in, and five of them are led by an elite with a chest", () => {
    for (const floorNo of [1, 4, 7]) {
      const t = climb(11, floorNo), f = t.w.floor;
      expect(t.w.packs.length).toBeGreaterThanOrEqual(16);
      for (const a of t.w.packs) {
        expect(Math.hypot(a.x - f.spawn.x, a.y - f.spawn.y)).toBeGreaterThan(8);
        expect(f.solid[Math.floor(a.x) + Math.floor(a.y) * MAP_W]).toBe(0);
        for (const b of t.w.packs) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(OPEN.apartBy[f.open!.theme]);
      }
      expect(t.w.packs.filter((a) => a.loot).map((a) => a.loot).sort()).toEqual([...OPEN.leaders].sort());
    }
  });

  it("nothing stands on the map until the party comes near; a pack then stands idle until it sees someone, and all of it comes at once", () => {
    const t = climb();
    t.step(20);
    // Whatever is already near enough to stand there is standing idle.
    expect(t.w.enemies.every((e: any) => e.idle)).toBe(true);
    const pack = [...t.w.packs].filter((a) => !a.met).sort((a, b) => Math.hypot(b.x - t.p.x, b.y - t.p.y) - Math.hypot(a.x - t.p.x, a.y - t.p.y))[0];
    // Within waking distance but far out of sight.
    t.p.x = pack.x - 20; t.p.y = pack.y;
    const safe = t.w.floor.solid[Math.floor(t.p.x) + Math.floor(t.p.y) * MAP_W] === 0;
    t.step(6);
    const mine = t.w.enemies.filter((e: any) => e.pack === pack.id);
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(mine.every((e: any) => e.idle)).toBe(true);
    const where = mine.map((e: any) => [e.x, e.y]);
    t.step(20);
    if (safe) expect(mine.map((e: any) => [e.x, e.y])).toEqual(where);
    // Standing among them.
    t.p.x = pack.x; t.p.y = pack.y; t.p.hp = t.p.maxHp = 1e6;
    t.step(3);
    expect(mine.every((e: any) => !e.idle)).toBe(true);
  });

  it("an enemy far from every player is asleep: it does not act and browsers are not told about it; left behind, it gives up and mends", () => {
    const t = climb();
    const pack = t.w.packs[0];
    t.p.x = pack.x; t.p.y = pack.y; t.p.hp = t.p.maxHp = 1e6;
    t.step(8);
    const mine = t.w.enemies.filter((e: any) => e.pack === pack.id);
    expect((t.w.common(0) as any).e.length).toBe(t.w.enemies.filter((e: any) => !e.asleep).length);
    mine[0].hp = 1;
    // The player is gone, back to the way in.
    t.p.x = t.w.floor.spawn.x; t.p.y = t.w.floor.spawn.y;
    t.step(4);
    expect(mine.every((e: any) => e.asleep || e.idle)).toBe(true);
    expect(mine[0].hp).toBe(mine[0].maxHp);
    const far = t.w.enemies.filter((e: any) => e.asleep).length;
    expect(far).toBeGreaterThan(0);
    expect((t.w.common(0) as any).e.length).toBe(t.w.enemies.length - far);
  });

  it("a pack's leader leaves its chest where it falls, and the pack is worth experience to the party", () => {
    const t = climb();
    const pack = t.w.packs.find((a) => a.loot)!;
    t.p.x = pack.x; t.p.y = pack.y; t.p.hp = t.p.maxHp = 1e6;
    t.step(8);
    const mine = t.w.enemies.filter((e: any) => e.pack === pack.id), head = mine.find((e: any) => e.loot)!;
    expect(head.elite!.length).toBe(1);
    const xp = t.w.xp;
    for (const e of mine) t.any.killEnemy(e, t.p);
    expect(t.any.chests.map((c: any) => c.kind)).toEqual([pack.loot]);
    expect(t.w.xp + (t.w.partyLevel - 1) * 40).toBeGreaterThanOrEqual(xp + OPEN.xp - 0.01);
  });

  it("the lift waits for the floor's goal; the ninth floor's boss ends the climb; a saved climb comes back open with its met packs, goal and found lift", () => {
    const t = climb(5, 8);
    t.p.hp = t.p.maxHp = 1e6;
    t.p.x = t.w.floor.spawn.x; t.p.y = t.w.floor.spawn.y;
    const pack = t.w.packs.find((a) => a.mark === undefined)!;
    pack.met = true;
    const lift = () => { t.p.x = t.w.floor.elevator.x; t.p.y = t.w.floor.elevator.y; t.step(Math.ceil(1 / TICK) + 3); };
    lift();
    expect(t.w.floorNo).toBe(8);
    // A palace floor: three seals. Breaking one calls its guards; it is done when they are dead.
    expect(t.w.goal!.kind).toBe("seals");
    t.w.goal!.spots.forEach((g, i) => {
      t.p.x = g.x; t.p.y = g.y;
      t.w.act("p0");
      expect(g.state).toBe(1);
      const guards = t.w.enemies.filter((e: any) => e.mark === i);
      expect(guards.length).toBeGreaterThanOrEqual(3);
      for (const e of guards.slice(1)) t.any.killEnemy(e, t.p);
      expect(g.state).toBe(1);
      t.any.killEnemy(guards[0], t.p);
      expect(g.state).toBe(2);
      if (i === 0) {
        const back = World.load(JSON.parse(JSON.stringify(t.w.save())));
        expect(back.open).toBe(true);
        expect(back.packs.filter((a) => a.met).map((a) => a.id)).toContain(pack.id);
        expect(back.goal!.spots.map((x) => x.state)).toEqual([2, 0, 0]);
      }
    });
    expect(t.w.goalMet).toBe(true);
    for (const e of [...t.w.enemies]) t.any.killEnemy(e, t.p);
    lift();
    expect(t.w.floorNo).toBe(9);
    // The last floor of a level: no goal, a boss in a hall behind a door, the lift inside.
    const f = t.w.floor;
    expect(t.w.goal).toBe(null);
    expect(f.boss!.room).toBe(1); expect(f.elevator.room).toBe(1); expect(f.rooms[1].kind).toBe("boss");
    lift();
    expect(t.w.over).toBeFalsy();
    const boss = () => t.w.enemies.find((e: any) => e.boss);
    for (let i = 0; i < 200 && !boss(); i++) t.step(1);
    expect(boss()).toBeTruthy();
    expect(t.any.locked.has(1)).toBe(true);
    t.any.killEnemy(boss(), t.p);
    for (let i = 0; i < 100 && t.any.locked.size; i++) { for (const e of [...t.w.enemies]) t.any.killEnemy(e, t.p); t.step(1); }
    expect(t.any.locked.size).toBe(0);
    lift();
    expect(t.w.over).toBe("won");
  });

  it("every floor has its goal: captains in the caves, levers in the labyrinth, seals in the palace, a boss at the top of each level", () => {
    for (let seed = 1; seed <= 12; seed++) for (let floorNo = 1; floorNo <= 9; floorNo++) {
      const t = climb(seed, floorNo), f = t.w.floor, open = f.open!;
      const walk = walkFrom(f.solid, Math.floor(f.spawn.x), Math.floor(f.spawn.y));
      const reach = (o: { x: number; y: number }) => walk[Math.floor(o.x) + Math.floor(o.y) * MAP_W];
      expect(reach(f.elevator), `lift ${seed}/${floorNo}`).toBeGreaterThan(0);
      for (const o of [f.shop, f.shrine, f.slots, ...open.goals]) if (o) expect(reach(o), `place ${seed}/${floorNo}`).toBeGreaterThanOrEqual(0);
      expect(f.shop).toBeTruthy();
      if (floorNo % 3 === 0) {
        expect(f.boss).toBeTruthy(); expect(t.w.goal).toBe(null);
        // The hall is closed but for its door.
        const r = f.rooms[1];
        for (let x = r.x - 1; x <= r.x + r.w; x++) for (const y of [r.y - 1, r.y + r.h]) if (f.door[x + y * MAP_W] < 0) expect(f.solid[x + y * MAP_W]).toBe(1);
        for (let y = r.y - 1; y <= r.y + r.h; y++) for (const x of [r.x - 1, r.x + r.w]) if (f.door[x + y * MAP_W] < 0) expect(f.solid[x + y * MAP_W]).toBe(1);
        expect(f.door.filter((d) => d === 1).length).toBe(3);
      } else {
        expect(open.goals.length).toBe(3);
        expect(t.w.goal!.kind).toBe(floorNo < 3 ? "hunt" : floorNo < 6 ? "levers" : "seals");
        if (floorNo < 3) expect(t.w.packs.filter((a) => a.mark !== undefined).length).toBe(3);
      }
    }
  });

  it("a captain is a champion; killing all three opens the lift and pays the party", () => {
    const t = climb(9, 1);
    t.p.hp = t.p.maxHp = 1e6;
    const gold = t.p.gold;
    for (const pack of t.w.packs.filter((a) => a.mark !== undefined)) {
      t.p.x = pack.x - 3; t.p.y = pack.y;
      t.step(8);
      const cap = t.w.enemies.find((e: any) => e.mark === pack.mark)!;
      expect(cap.champion).toBe(true);
      expect(t.w.goalMet).toBe(false);
      t.any.killEnemy(cap, t.p);
    }
    expect(t.w.goalMet).toBe(true);
    expect(t.p.gold).toBeGreaterThanOrEqual(gold + OPEN.goal.gold);
  });

  it("a lever is pulled with the use key", () => {
    const t = climb(9, 4);
    const g = t.w.goal!.spots[0];
    t.p.x = g.x + 1; t.p.y = g.y;
    t.w.act("p0");
    expect(g.state).toBe(2);
    expect(t.w.goalMet).toBe(false);
  });

  it("once the way out is found a player can teleport to it, but not with enemies after them", () => {
    const t = climb(9, 2);
    t.p.hp = t.p.maxHp = 1e6;
    const gate = t.w.floor.open!.gate, home = { ...t.w.floor.spawn };
    t.w.recall("p0");
    expect(Math.hypot(t.p.x - home.x, t.p.y - home.y)).toBeLessThan(2);
    t.p.x = gate.x; t.p.y = gate.y; t.step(6);
    expect(t.w.liftFound).toBe(true);
    for (const e of [...t.w.enemies]) t.any.killEnemy(e, t.p);
    // Chased: no.
    const pack = t.w.packs.find((a) => !a.met)!;
    t.p.x = pack.x; t.p.y = pack.y; t.step(10);
    expect(t.w.enemies.some((e: any) => !e.idle)).toBe(true);
    t.w.recall("p0");
    expect(Math.hypot(t.p.x - gate.x, t.p.y - gate.y)).toBeGreaterThan(5);
    for (const e of [...t.w.enemies]) t.any.killEnemy(e, t.p);
    t.w.recall("p0");
    expect(Math.hypot(t.p.x - gate.x, t.p.y - gate.y)).toBeLessThan(2);
  });

  it("a splitting elite splits when it dies on an open floor", () => {
    const t = climb(9, 2);
    const e = t.any.spawnEnemy(t.any.foes.lunge, t.p.x + 2, t.p.y, 0, ["splitting"]);
    const n = t.w.enemies.length;
    t.any.killEnemy(e, t.p);
    expect(t.w.enemies.length).toBe(n - 1 + 2);
  });

  it("the nine floors are worth what the old fifteen were: prices and gold go by the floor each stands for", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => climb(3, n).w.tier)).toEqual([1, 3, 5, 6, 8, 10, 12, 13, 15]);
    expect(new World(3, 7, 0).tier).toBe(7);
    expect(climb(3, 9).w.reviveCost).toBe(new World(3, 15, 0).reviveCost);
  });

  it("a champion's vault holds a champion that leaves a champion's chest, once", () => {
    let seen = 0;
    for (let seed = 1; seed <= 12 && seen < 3; seed++) {
      const t = climb(seed, 2), v = t.w.floor.open!.vault;
      if (!v) continue;
      seen++;
      t.p.hp = t.p.maxHp = 1e6;
      const pack = t.w.packs.find((a) => a.vault)!;
      expect(pack.loot).toBe("champion");
      expect(t.w.packs.filter((a) => a.loot).length).toBe(OPEN.leaders.length + 1);
      t.p.x = v.x - 2; t.p.y = v.y; t.step(8);
      const champ = t.w.enemies.find((e: any) => e.pack === pack.id && e.champion)!;
      t.any.killEnemy(champ, t.p);
      expect(t.any.chests.map((c: any) => c.kind)).toEqual(["champion"]);
      const back = World.load(JSON.parse(JSON.stringify(t.w.save())));
      expect(back.packs.find((a) => a.vault)!.met).toBe(true);
    }
    expect(seen).toBe(3);
    // Never on a boss floor.
    for (let seed = 1; seed <= 6; seed++) expect(climb(seed, 3).w.floor.open!.vault).toBe(null);
  });

  it("events: a challenge stone and a burning ring call three waves for a rich chest; a circle held or a crystal guarded pays a mystery chest; a cursed chest pays at once and curses", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 80 && seen.size < 5; seed++) {
      const t = climb(seed, 2), v = t.w.event;
      if (!v || v.kind === "horde" || seen.has(v.kind)) continue;
      seen.add(v.kind);
      t.p.hp = t.p.maxHp = 1e6;
      t.p.x = v.x + 1; t.p.y = v.y;
      t.w.act("p0");
      const gang = () => t.w.enemies.filter((e: any) => e.ev);
      if (v.kind === "cursed") {
        expect(v.state).toBe(2);
        expect(t.p.cursed).toBe(true);
        expect(t.any.chests.at(-1)).toMatchObject({ kind: "gear", rich: true });
        continue;
      }
      expect(v.state).toBe(1);
      if (v.kind === "challenge" || v.kind === "ring") {
        if (v.kind === "ring") {
          // Outside the ring you burn; inside you do not.
          t.p.hp = t.p.maxHp = 1000; t.step(30);
          const inside = t.p.hp;
          t.p.x = v.x + OPEN.event.ringR + 4; t.step(30);
          for (const e of t.w.enemies.filter((e: any) => !e.ev)) t.any.killEnemy(e, t.p);
          expect(t.p.hp).toBeLessThan(inside);
          t.p.x = v.x + 1; t.p.hp = t.p.maxHp = 1e6;
        }
        for (let wave = 1; wave <= OPEN.event.waves; wave++) {
          expect(v.wave).toBe(wave);
          expect(gang().filter((e: any) => e.elite).length).toBe(1);
          for (const e of gang()) t.any.killEnemy(e, t.p);
        }
        expect(v.state).toBe(2);
        expect(t.any.chests.at(-1)).toMatchObject({ kind: "gear", rich: true, best: 2 });
      } else if (v.kind === "hold") {
        t.p.x = v.x; t.p.y = v.y;
        t.step(Math.ceil(OPEN.event.hold / TICK / 2));
        expect(v.state).toBe(1);
        expect(gang().length).toBeGreaterThan(3);
        const held = v.held;
        t.p.x = v.x + OPEN.event.r + 3; t.step(40);
        expect(v.held).toBe(held);
        t.p.x = v.x;
        t.step(Math.ceil(OPEN.event.hold / TICK / 2) + 5);
        expect(v.state).toBe(2);
        expect(t.any.chests.at(-1).kind).toBe("mystery");
      } else {
        // The crystal: left alone it is bitten to pieces and there is no chest; guarded, it pays.
        const chests = t.any.chests.length;
        t.p.x = v.x + 40;
        for (let i = 0; i < 1200 && v.state === 1; i++) t.step(1);
        expect(v.lost).toBe(true);
        expect(t.any.chests.length).toBe(chests);
        const again = climb(seed, 2), w = again.w.event!;
        again.p.hp = again.p.maxHp = 1e6; again.p.x = w.x + 1; again.p.y = w.y;
        again.w.act("p0");
        for (let i = 0; i < Math.ceil(OPEN.event.guard / TICK) + 5 && w.state === 1; i++) { for (const e of again.w.enemies.filter((e: any) => e.ev)) again.any.killEnemy(e, again.p); again.step(1); }
        expect(w.lost).toBeFalsy();
        expect(again.any.chests.at(-1).kind).toBe("mystery");
      }
      expect(World.load(JSON.parse(JSON.stringify(t.w.save()))).event!.state).toBe(2);
    }
    expect([...seen].sort()).toEqual(["challenge", "crystal", "cursed", "hold", "ring"]);
  });

  it("enemies that jump and shoot: a leaper lands where its circle was, an archer's bolt hurts unless rolled through, an orb follows, a burster throws four shards", () => {
    const t = climb(4, 2);
    t.p.hp = t.p.maxHp = 1e6;
    const far = (o: any) => Math.hypot(o.x - t.p.x, o.y - t.p.y);
    const one = (type: string, d: number) => { for (const e of [...t.w.enemies]) t.any.enemies.splice(0); t.any.telegraphs.length = 0; t.any.bolts.length = 0; const e = t.any.spawnEnemy(type, t.p.x + d, t.p.y, 0); e.ready = 0; e.state = "chase"; return e; };
    // Leaper.
    let e = one("leaper", 5);
    t.step(3);
    const ring = t.any.telegraphs.find((x: any) => x.leap);
    expect(ring).toBeTruthy();
    t.step(Math.ceil(1 / TICK));
    expect(Math.hypot(e.x - ring.x, e.y - ring.y)).toBeLessThan(1.5);
    // Archer: a bolt, which a roll goes through.
    e = one("archer", 6);
    t.step(Math.ceil(0.9 / TICK));
    expect(t.w.bolts.length).toBe(1);
    expect((t.w.common(0) as any).b.length).toBe(1);
    let hp = t.p.hp;
    t.p.rollUntil = t.any.time + 3;
    t.step(Math.ceil(1.2 / TICK));
    expect(t.p.hp).toBe(hp);
    t.p.rollUntil = 0;
    for (let i = 0; i < 200 && t.p.hp === hp; i++) t.step(1);
    expect(t.p.hp).toBeLessThan(hp);
    // Seer: the orb turns after the player.
    e = one("seer", 6);
    for (let i = 0; i < 40 && !t.w.bolts.length; i++) t.step(1);
    const orb = t.w.bolts[0];
    expect(orb.kind).toBe("orb");
    t.any.enemies.splice(0);
    t.p.y += 6; const before = far(orb);
    t.step(20);
    expect(far(orb)).toBeLessThan(before);
    expect(orb.vy).toBeGreaterThan(0);
    // Burster.
    e = one("burster", 12);
    t.any.killEnemy(e, t.p);
    expect(t.w.bolts.filter((b: any) => b.kind === "shard").length).toBe(4);
    // Spitter: a slow glob, and nothing drawn on the floor to warn of it.
    e = one("spitter", 6);
    t.step(3);
    expect(t.w.bolts.filter((b: any) => b.kind === "glob").length).toBe(1);
    expect(t.any.telegraphs.length).toBe(0);
    expect(Math.hypot(t.w.bolts[0].vx, t.w.bolts[0].vy)).toBeLessThan(5);
    // Lancer: a long line that does hurt.
    e = one("lancer", 7);
    t.step(3);
    expect(t.any.telegraphs.some((x: any) => x.shape === "line" && !x.aim && x.l > 5)).toBe(true);
  });

  it("a Stalker leaps, throws a fan of bolts and sends orbs", () => {
    const t = climb(4, 3);
    t.p.hp = t.p.maxHp = 1e6;
    const f = t.w.floor, hall = f.rooms[1];
    t.p.x = hall.focus.x + 6; t.p.y = hall.focus.y;
    const boss = t.any.spawnEnemy("stalker", hall.focus.x, hall.focus.y, 1);
    expect(boss.boss.name).toBeTruthy();
    boss.boss.parts = ["leap", "volley", "orbs"]; boss.boss.phase = 3; boss.state = "chase"; boss.hp = boss.maxHp * 0.2;
    let leaps = 0, bolts = 0, orbs = 0;
    for (let i = 0; i < 1500; i++) {
      t.step(1);
      if (t.any.telegraphs.some((x: any) => x.leap)) leaps++;
      orbs = t.w.bolts.filter((b: any) => b.kind === "orb").length + t.any.events.filter((ev: any) => ev.k === "boltx" && ev.c === 1).length;
      // A bolt let fly point-blank lands the same moment, so count the ones that have landed.
      bolts = t.any.events.filter((ev: any) => ev.k === "boltx" && ev.c === 0).length;
      t.p.x = hall.focus.x + 6; t.p.y = hall.focus.y;
    }
    expect(leaps, "leaps").toBeGreaterThan(0); expect(bolts, "bolts").toBeGreaterThan(0); expect(orbs, "orbs").toBeGreaterThan(0);
  });

  it("quests are given on open floors: never on a boss floor, and a strongbox lies with a far pack until that pack is dead", () => {
    let givers = 0, fetched = false;
    for (let seed = 1; seed <= 40; seed++) {
      expect(climb(seed, 3).w.floor.quest).toBe(null);
      const t = climb(seed, 2);
      if (!t.w.floor.quest) continue;
      givers++;
      const q = t.w.quest!;
      expect(q).toBeTruthy();
      expect(t.w.floor.solid[Math.floor(q.x) + Math.floor(q.y) * MAP_W]).toBe(0);
      if (q.kind !== "fetch" || fetched) continue;
      fetched = true;
      t.p.hp = t.p.maxHp = 1e6;
      t.p.x = q.x; t.p.y = q.y; t.w.questAct("p0");
      expect(q.accepted).toBe(true);
      const pack = t.w.packs[q.fpack!];
      t.p.x = q.fx!; t.p.y = q.fy!; t.step(8);
      expect(q.given).toBe(0);
      for (const e of t.w.enemies.filter((e: any) => e.pack === pack.id)) t.any.killEnemy(e, t.p);
      t.step(3);
      expect(q.given).toBe(1);
    }
    expect(givers).toBeGreaterThan(10);
    expect(fetched).toBe(true);
  });

  it("someone you escort on an open floor is paid for at the lift", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const t = climb(seed, 2), q = t.w.quest;
      if (!q || q.kind !== "escort") continue;
      t.p.hp = t.p.maxHp = 1e6;
      t.p.x = q.x; t.p.y = q.y; t.w.questAct("p0");
      expect(t.w.escort).toBeTruthy();
      const lift = t.w.floor.elevator;
      t.p.x = lift.x + 3; t.p.y = lift.y; t.step(40);
      for (const e of [...t.w.enemies]) t.any.killEnemy(e, t.p);
      t.p.x = lift.x + 3; t.step(60);
      expect(q.done).toBe(true);
      return;
    }
    throw new Error("no escort quest in 200 seeds");
  });

  it("each class has a knack: a dodge quickens the Ranger, a heal below half speeds the Monk, a block braces the Crusader, a freeze primes the Wizard", () => {
    const one = (cls: "crusader" | "monk" | "ranger" | "wizard") => { const w = new World(5, 2, 0, true); const p = w.addPlayer("p0", "P0", cls); let ms = 0; const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); }; step(2); p.hp = p.maxHp; return { w, p, any: w as any, step }; };
    // Ranger: a hit taken during a roll.
    let t = one("ranger");
    t.p.rollUntil = t.any.time + 1;
    expect(t.any.hurt(t.p, 10, t.p.x + 1, t.p.y)).toBe(false);
    expect(t.any.knack(t.p, "ranger")).toBe(true);
    t.step(Math.ceil(KNACK.ranger.secs / TICK) + 2);
    expect(t.any.knack(t.p, "ranger")).toBe(false);
    // Monk: walking speed, only for a heal on someone below half.
    t = one("monk");
    const walk = t.any.speedOf(t.p);
    t.any.heal(t.p, 5, t.p);
    expect(t.any.speedOf(t.p)).toBe(walk);
    t.p.hp = t.p.maxHp * 0.3;
    t.any.heal(t.p, 5, t.p);
    expect(t.any.speedOf(t.p)).toBeCloseTo(walk * KNACK.monk.haste);
    // Movement speed from gear works the same way: the server lets the player move that much faster.
    t.p.knackUntil = 0; t.p.st.haste = 20;
    expect(t.any.speedOf(t.p)).toBeCloseTo(walk * 1.2);
    // Crusader: after a block, hits are lighter.
    t = one("crusader");
    t.p.hp = t.p.maxHp = 1e6;
    const plain = () => { const before = t.p.hp; t.any.rng = () => 0.99; t.any.hurt(t.p, 100, t.p.x + Math.cos(t.p.aim + Math.PI), t.p.y + Math.sin(t.p.aim + Math.PI)); return before - t.p.hp; };
    const usual = plain();
    t.any.rng = () => 0; t.any.hurt(t.p, 100, t.p.x + Math.cos(t.p.aim), t.p.y + Math.sin(t.p.aim));
    expect(t.any.knack(t.p, "crusader")).toBe(true);
    expect(plain()).toBeCloseTo(usual * KNACK.crusader.taken, 0);
    // Wizard: the hit after a freeze, once.
    t = one("wizard");
    const e = t.any.spawnEnemy(t.any.foes.big, t.p.x + 2, t.p.y, 0);
    e.hp = e.maxHp = 1e6;
    const hit = () => { const before = e.hp; t.any.rng = () => 0.99; t.any.hitEnemy(e, 100, t.p); return before - e.hp; };
    const base = hit();
    for (let i = 0; i < 12; i++) t.any.chill(e);
    expect(t.any.knack(t.p, "wizard")).toBe(true);
    expect(hit()).toBeCloseTo(base * KNACK.wizard.mult, 0);
    expect(hit()).toBeCloseTo(base, 0);
  });

  it("some packs are of a kind: a stampede is all chargers, and one of a volatile pack bursts where it dies", () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      const t = climb(seed, 4);
      t.p.hp = t.p.maxHp = 1e6;
      expect(climb(seed, 1).w.packs.some((a) => a.kind)).toBe(false);
      for (const pack of t.w.packs.filter((a) => a.kind === "stampede" || a.kind === "volatile").slice(0, 3)) {
        kinds.add(pack.kind!);
        t.p.x = pack.x - 25; t.p.y = pack.y; t.step(6);
        const mine = t.w.enemies.filter((e: any) => e.pack === pack.id);
        if (pack.kind === "stampede") expect(mine.filter((e: any) => !e.elite).every((e: any) => e.type === t.any.foes.charge)).toBe(true);
        else { const n = t.any.telegraphs.length; t.any.killEnemy(mine.find((e: any) => !e.elite), t.p); expect(t.any.telegraphs.length).toBe(n + 1); }
      }
    }
    expect([...kinds].sort()).toEqual(["stampede", "volatile"]);
  });

  it("a jump is never quicker than its least warning, elite or not; the developer console jumps floors, puts down chests and marks the run", () => {
    const t = climb(4, 2);
    t.p.hp = t.p.maxHp = 1e6;
    t.any.enemies.splice(0);
    const e = t.any.spawnEnemy("leaper", t.p.x + 5, t.p.y, 0, ["swift"]);
    e.ready = 0; e.state = "chase";
    t.step(3);
    const ring = t.any.telegraphs.find((x: any) => x.leap);
    expect(ring.dur).toBeGreaterThanOrEqual(LEAP.warn);
    expect(t.any.events.some((ev: any) => ev.k === "jump" && ev.e === e.id)).toBe(true);
    expect(t.w.devUsed).toBe(false);
    t.w.dev("p0", "floor", "7");
    expect(t.w.floorNo).toBe(7); expect(t.w.floor.open!.theme).toBe("palace"); expect(t.w.devUsed).toBe(true);
    expect(Math.hypot(t.p.x - t.w.floor.spawn.x, t.p.y - t.w.floor.spawn.y)).toBeLessThan(2);
    t.w.dev("p0", "chest", "arms");
    expect(t.any.chests.at(-1).kind).toBe("arms");
    const gold = t.p.gold, lv = t.w.partyLevel;
    t.w.dev("p0", "gold", ""); t.w.dev("p0", "level", "");
    expect(t.p.gold).toBe(gold + 500); expect(t.w.partyLevel).toBe(lv + 1);
    t.w.dev("p0", "goal", "");
    expect(t.w.goalMet).toBe(true);
    t.w.dev("p0", "floor", "99");
    expect(t.w.floorNo).toBe(7);
  });

  it("pools, jump points and gold: a pool fills you and gives a potion once; a jump point takes you to the opposite corner; gold can be handed over", () => {
    let wells = 0, pads = 0;
    for (let seed = 1; seed <= 30; seed++) for (const floorNo of [2, 5, 8]) {
      const t = climb(seed, floorNo), open = t.w.floor.open!;
      const walk = walkFrom(t.w.floor.solid, Math.floor(t.w.floor.spawn.x), Math.floor(t.w.floor.spawn.y));
      for (let c = 0; c < 4; c++) {
        const j = open.jumps[c];
        expect(!!j).toBe(!!open.jumps[3 - c]);
        if (!j) continue;
        pads++;
        expect(walk[Math.floor(j.x) + Math.floor(j.y) * MAP_W]).toBeGreaterThanOrEqual(0);
        // In its own quarter of the map.
        expect(j.x < MAP_W / 2).toBe(c % 2 === 0); expect(j.y < 80).toBe(c < 2);
      }
      if (open.wells.length && wells < 4) {
        wells++;
        const w = open.wells[0];
        t.p.hp = 1; t.p.mana = 0; t.p.potions = 0; t.p.manaPots = 0;
        t.p.x = w.x + 1; t.p.y = w.y;
        t.w.act("p0");
        if (w.kind === "hp") { expect(t.p.hp).toBe(t.p.maxHp); expect(t.p.potions).toBe(1); } else { expect(t.p.mana).toBeGreaterThan(50); expect(t.p.manaPots).toBe(1); }
        t.p.hp = 1; t.p.mana = 0;
        t.w.act("p0");
        expect(t.p.potions + t.p.manaPots).toBe(1);
        expect(w.kind === "hp" ? t.p.hp : t.p.mana).toBeLessThan(5);
      }
      if (seed === 1) {
        const from = open.jumps.findIndex((j) => !!j);
        if (from >= 0) {
          const a = open.jumps[from]!, b = open.jumps[3 - from]!;
          t.p.x = a.x; t.p.y = a.y; t.step(2);
          for (const e of [...t.w.enemies]) t.any.killEnemy(e, t.p);
          t.w.act("p0");
          expect(Math.hypot(t.p.x - b.x, t.p.y - b.y)).toBeLessThan(2);
        }
      }
    }
    expect(wells).toBeGreaterThan(0); expect(pads).toBeGreaterThan(200);
    const t = climb(3, 2), q = t.w.addPlayer("p1", "P1", "monk");
    t.p.gold = 100; q.gold = 5;
    t.w.giveGold("p0", "p1", 60);
    expect([t.p.gold, q.gold]).toEqual([40, 65]);
    t.w.giveGold("p0", "p1", 999); t.w.giveGold("p0", "p0", 10); t.w.giveGold("p0", "p1", -5);
    expect([t.p.gold, q.gold]).toEqual([40, 65]);
  });

  it("each class's sixth ability helps the player under the cursor, or the caster: a blessing, a tonic, a lifeline, an attunement", () => {
    const pair = (cls: "crusader" | "ranger" | "monk" | "wizard") => {
      const w = new World(5, 2, 0, true) as any; const p = w.addPlayer("p0", "P0", cls), o = w.addPlayer("p1", "P1", "crusader"); let ms = 0;
      const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); }; step(2);
      p.mana = 999; o.x = p.x + 4; o.y = p.y; p.hp = p.maxHp; o.hp = o.maxHp;
      return { w, p, o, step };
    };
    // Crusader: the friend under the cursor takes less; with nobody there, the Crusader does.
    let t = pair("crusader");
    t.w.cast("p0", "guard", 0, t.o.x, t.o.y, 0);
    expect(t.o.guardUntil).toBeGreaterThan(t.w.time); expect(t.p.guardUntil).toBe(0);
    const hit = (who: any) => { const before = who.hp; t.w.rng = () => 0.99; t.w.hurt(who, 20, who.x, who.y - 1); return before - who.hp; };
    const guarded = hit(t.o); t.o.guardUntil = 0; t.o.hp = t.o.maxHp;
    expect(guarded).toBeCloseTo(hit(t.o) * AID.guard.taken, 0);
    t.p.ready = {};
    t.w.cast("p0", "guard", 0, t.p.x + 30, t.p.y, 0);
    expect(t.p.guardUntil).toBeGreaterThan(t.w.time);
    // Ranger: faster, and some hits miss.
    t = pair("ranger");
    const walk = t.w.speedOf(t.o);
    t.w.cast("p0", "tonic", 0, t.o.x, t.o.y, 0);
    expect(t.w.speedOf(t.o)).toBeCloseTo(walk * AID.tonic.haste);
    t.w.rng = () => 0.1; t.o.hp = t.o.maxHp;
    expect(t.w.hurt(t.o, 20, t.o.x, t.o.y - 1)).toBe(false);
    expect(t.o.hp).toBe(t.o.maxHp);
    // Monk: held, it heals and cleanses again and again, costs mana, and stops when let go or out of reach.
    t = pair("monk");
    t.o.hp = 10; t.o.stunUntil = t.w.time + 9; t.o.bleedUntil = t.w.time + 9;
    t.w.channel("p0", "lifeline", true, t.o.x, t.o.y);
    expect(t.p.chan.to).toBe("p1");
    const mana = t.p.mana;
    t.step(20);
    expect(t.o.hp).toBeGreaterThan(10 + t.o.maxHp * AID.lifeline.heal * 2);
    expect(t.o.stunUntil).toBe(0); expect(t.o.bleedUntil).toBe(0);
    expect(t.p.mana).toBeLessThan(mana);
    expect((t.w.common(0) as any).p.find((r: any) => r[0] === "p0")[10]).toBe(4);
    t.o.x = t.p.x + AID.reach + 5; t.step(2);
    expect(t.p.chan).toBe(null);
    // Wizard: mana comes back fast.
    t = pair("wizard");
    t.w.cast("p0", "attune", 0, t.o.x, t.o.y, 0);
    t.o.mana = 0; t.step(20);
    expect(t.o.mana).toBeGreaterThan(AID.attune.regen * 0.9);
  });

  it("things that happen by themselves: a guardian that leaves in time, pools that hurt, quakes, the Haunt, a horde against the clock, and mining under attack", () => {
    // Guardian: there on some floors, a champion with a rich chest, gone when its time is up.
    let wardens = 0;
    for (let seed = 1; seed <= 30 && wardens < 2; seed++) {
      const t = climb(seed, 2), w = t.any.hap.warden;
      if (!w) continue;
      wardens++;
      t.p.hp = t.p.maxHp = 1e6;
      if (wardens === 1) {
        t.p.x = w.x + 3; t.p.y = w.y; t.step(3);
        const e = t.w.enemies.find((o: any) => o.warden)!;
        expect(e.champion).toBe(true);
        expect((t.w.common(0) as any).e.find((r: any) => r[0] === e.id)[8] & 16).toBe(16);
        t.any.killEnemy(e, t.p);
        expect(t.any.chests.at(-1)).toMatchObject({ kind: "gear", best: 2, rich: true });
      } else {
        t.p.x = w.x + 3; t.p.y = w.y; t.step(3);
        expect(t.w.enemies.some((o: any) => o.warden)).toBe(true);
        t.any.time = t.any.floorT0 + HAP.guardian.secs + 1; t.step(1);
        expect(t.w.enemies.some((o: any) => o.warden)).toBe(false);
        expect(t.any.hap.wardenGone).toBe(true);
      }
    }
    expect(wardens).toBe(2);
    // Pools: on some floors, never on the way in, and standing in one hurts.
    let pooled = false;
    for (let seed = 1; seed <= 40 && !pooled; seed++) {
      const t = climb(seed, 4), pools = t.w.floor.open!.pools;
      if (!pools.length) continue;
      pooled = true;
      for (const o of pools) expect(Math.hypot(o.x - t.w.floor.spawn.x, o.y - t.w.floor.spawn.y)).toBeGreaterThan(6);
      t.p.hp = t.p.maxHp = 1000;
      t.p.x = pools[0].x; t.p.y = pools[0].y; t.step(30);
      for (const e of [...t.w.enemies]) t.any.enemies.splice(0);
      const hp = t.p.hp;
      t.step(20);
      expect(t.p.hp).toBeLessThan(hp);
    }
    expect(pooled).toBe(true);
    // A quake drops rocks round the player; standing still under the first one hurts a lot.
    let t = climb(3, 2);
    t.p.hp = t.p.maxHp = 1000;
    t.any.quake();
    expect(t.any.telegraphs.length).toBeGreaterThanOrEqual(1);
    expect(t.any.events.some((ev: any) => ev.k === "quake")).toBe(true);
    t.step(Math.ceil(HAP.quake.warn / TICK) + 2);
    expect(t.p.hp).toBeLessThan(1000 - 10);
    // The Haunt: comes near, never sleeps, leaves after thirty quiet seconds; killed, its chest is Legendary.
    t = climb(3, 2);
    t.p.hp = t.p.maxHp = 1e7;
    expect(t.any.callHaunt()).toBe(true);
    let haunt = t.w.enemies.find((o: any) => o.haunt)!;
    const d = Math.hypot(haunt.x - t.p.x, haunt.y - t.p.y);
    expect(d).toBeGreaterThan(12); expect(d).toBeLessThan(24);
    expect((t.w.common(0) as any).e.find((r: any) => r[0] === haunt.id)[8] & 32).toBe(32);
    t.step(60);
    expect(Math.hypot(haunt.x - t.p.x, haunt.y - t.p.y)).toBeLessThan(d);
    t.any.hitEnemy(haunt, 5, t.p);
    const stirred = haunt.stir;
    expect(stirred).toBeGreaterThan(0);
    t.any.killEnemy(haunt, t.p);
    expect(t.any.chests.at(-1)).toMatchObject({ kind: "gear", best: 3 });
    t.any.callHaunt();
    haunt = t.w.enemies.find((o: any) => o.haunt)!;
    const gone = () => !t.w.enemies.some((o: any) => o.haunt);
    for (let i = 0; i < HAP.haunt.calm / TICK + 5 && !gone(); i++) { haunt.x = t.p.x + 60; haunt.y = t.p.y; t.step(1); }
    expect(gone()).toBe(true);
    // The horde: five waves, each bigger; out of time, nothing.
    let hordes = 0;
    for (let seed = 1; seed <= 120 && hordes < 1; seed++) {
      const h = climb(seed, 2), v = h.w.event;
      if (!v || v.kind !== "horde") continue;
      hordes++;
      h.p.hp = h.p.maxHp = 1e6; h.p.x = v.x + 1; h.p.y = v.y;
      h.w.act("p0");
      let last = 0;
      for (let wave = 1; wave <= HAP.horde.sizes.length; wave++) {
        const gang = h.w.enemies.filter((e: any) => e.ev);
        expect(v.wave).toBe(wave); expect(gang.length).toBeGreaterThan(last); last = gang.length;
        for (const e of gang) h.any.killEnemy(e, h.p);
      }
      expect(v.state).toBe(2); expect(v.lost).toBeFalsy();
      const again = climb(seed, 2), w = again.w.event!;
      again.p.hp = again.p.maxHp = 1e6; again.p.x = w.x + 1; again.p.y = w.y;
      again.w.act("p0");
      w.held = HAP.horde.secs - 0.2; again.step(8);
      expect(w.lost).toBe(true);
    }
    expect(hordes).toBe(1);
    // Mining: needs a pickaxe from a peddler; enemies come until it is done; the ore sells.
    let mined = false;
    for (let seed = 1; seed <= 40 && !mined; seed++) {
      const m = climb(seed, 2), veins = m.w.floor.open!.veins, shop = m.w.floor.shop!;
      if (!veins.length) continue;
      mined = true;
      m.p.hp = m.p.maxHp = 1e6;
      m.p.x = veins[0].x + 1; m.p.y = veins[0].y;
      m.w.act("p0");
      expect(m.w.mining).toBe(null);
      m.p.x = shop.x; m.p.y = shop.y; m.p.gold = 100;
      m.w.buy("p0", "pick");
      expect(m.p.pick).toBe(true); expect(m.p.gold).toBe(100 - HAP.vein.pick);
      m.p.x = veins[0].x + 1; m.p.y = veins[0].y;
      m.w.act("p0");
      expect(m.w.mining).toBeTruthy();
      m.step(Math.ceil(6 / TICK));
      expect(m.w.enemies.filter((e: any) => e.mob).length).toBeGreaterThan(2);
      // Walking away stops the clock.
      const left = m.w.mining!.left;
      m.p.x += 12; m.step(20);
      expect(m.w.mining!.left).toBe(left);
      m.p.x -= 12;
      m.step(Math.ceil(HAP.vein.secs / TICK));
      expect(m.w.mining).toBe(null); expect(m.p.ore).toBe(HAP.vein.ore); expect(m.w.veinsDone).toEqual([0]);
      m.p.x = shop.x; m.p.y = shop.y;
      const gold = m.p.gold;
      m.w.buy("p0", "ore");
      expect(m.p.gold).toBe(gold + HAP.vein.ore * m.w.oreValue); expect(m.p.ore).toBe(0);
    }
    expect(mined).toBe(true);
  });

  it("gold: enemies on open floors carry a quarter of the old amount and called-up ones none; a peddler's work costs more each time", () => {
    const t = climb(6, 2);
    t.p.hp = t.p.maxHp = 1e6;
    // Many kills, so the average shows.
    let gold = t.p.gold;
    for (let i = 0; i < 200; i++) t.any.killEnemy(t.any.spawnEnemy(t.any.foes.big, t.p.x + 3, t.p.y, 0), t.p);
    const open = t.p.gold - gold;
    const old = new World(6, 2, 0) as any, q = old.addPlayer("p0", "P0", "crusader"); old.step(50); old.step(100);
    gold = q.gold;
    for (let i = 0; i < 200; i++) old.killEnemy(old.spawnEnemy(old.foes.big, q.x + 3, q.y, 0), q);
    expect(open).toBeLessThan((q.gold - gold) * 0.45);
    expect(open).toBeGreaterThan(0);
    gold = t.p.gold;
    for (let i = 0; i < 50; i++) { const e = t.any.spawnEnemy(t.any.foes.big, t.p.x + 3, t.p.y, 0); e.ev = true; t.any.killEnemy(e, t.p); }
    expect(t.p.gold).toBe(gold);
    // The peddler's work: no reforges or blessings there.
    const shop = t.w.floor.shop!;
    t.p.x = shop.x; t.p.y = shop.y; t.p.gold = 5000;
    t.w.buy("p0", "svc:reforge"); t.w.buy("p0", "svc:bless");
    expect(t.p.gold).toBe(5000);
    t.w.buy("p0", "svc:mystery"); t.w.buy("p0", "svc:temper");
    expect(t.p.gold).toBe(5000);
    const first = servicePrice("restock", t.w.tier, 0);
    expect(servicePrice("restock", t.w.tier, 1)).toBe(Math.round(first * 1.5));
    const stock = JSON.stringify(t.p.stock);
    t.w.buy("p0", "svc:restock");
    expect(JSON.stringify(t.p.stock)).not.toBe(stock);
    // Too little gold: nothing.
    t.p.gold = 3; t.w.buy("p0", "svc:restock");
    expect(t.p.gold).toBe(3);
    // Not at the gatekeeper's stall on floor 1.
    const one = climb(6, 1);
    one.p.x = one.w.floor.shop!.x; one.p.y = one.w.floor.shop!.y; one.p.gold = 5000;
    one.w.buy("p0", "svc:restock");
    expect(one.p.gold).toBe(5000);
  });

  it("the travelling merchant sells Legendary gear dear, and a piece paid to be held is there at the next meeting", () => {
    expect(climb(1, 1).w.floor.open!.merchant).toBe(null);
    let met = 0;
    for (let seed = 1; seed <= 40 && met < 1; seed++) {
      const t = climb(seed, 2), at = t.w.floor.open!.merchant;
      if (!at) continue;
      // The next floor with a merchant, for the second meeting.
      let next = 0;
      for (let n = 3; n <= 9 && !next; n++) if (climb(seed, n).w.floor.open!.merchant) next = n;
      if (!next) continue;
      met++;
      expect(t.p.wares.length).toBe(MERCHANT.n);
      for (const w of t.p.wares) { expect(w.item.rarity).toBe(3); expect(w.price).toBe(MERCHANT.price + MERCHANT.perTier * t.w.tier); }
      // Too far away: nothing.
      t.p.gold = 5000;
      t.w.buy("p0", "ware:0");
      expect(t.p.gold).toBe(5000);
      t.p.x = at.x + 1; t.p.y = at.y;
      const held = t.p.wares[1], fee = Math.round(held.price * MERCHANT.hold);
      t.w.buy("p0", "hold:1");
      expect(t.p.gold).toBe(5000 - fee); expect(held.paid).toBe(fee);
      t.w.buy("p0", "hold:1");
      expect(t.p.gold).toBe(5000 - fee);
      // Buying one outright: worn at once.
      const bought = t.p.wares[0];
      t.w.buy("p0", "ware:0");
      expect(t.p.gold).toBe(5000 - fee - bought.price);
      expect(Object.values(t.p.gear).some((g: any) => g?.name === bought.item.name)).toBe(true);
      // Through a save, and on to the next meeting: the held piece is there, the others are new, and the fee comes off.
      const back = World.load(JSON.parse(JSON.stringify(t.w.save()))) as any;
      back.dev("p0", "floor", String(next));
      const q = back.players.get("p0"), again = back.floor.open.merchant;
      expect(q.wares.length).toBe(MERCHANT.n);
      expect(q.wares[0].item.name).toBe(held.item.name); expect(q.wares[0].paid).toBe(fee);
      expect(q.wares.slice(1).every((w: any) => w.paid === 0 && !w.sold)).toBe(true);
      q.x = again.x + 1; q.y = again.y; q.gold = 5000;
      back.buy("p0", "ware:0");
      expect(q.gold).toBe(5000 - (held.price - fee));
      // Other wares, for gold: the price rises, and nothing held is lost.
      const names = q.wares.map((w: any) => w.item.name).join();
      q.gold = 5000; q.wares[1].paid = 10;
      const keep = q.wares[1].item.name;
      back.buy("p0", "wares:new");
      expect(q.gold).toBe(5000 - rerollPrice(back.tier, 0)); expect(q.rerolls).toBe(1);
      expect(q.wares.map((w: any) => w.item.name).join()).not.toBe(names);
      expect(q.wares.some((w: any) => w.item.name === keep && w.paid === 10)).toBe(true);
      expect(rerollPrice(back.tier, 1)).toBe(Math.round(rerollPrice(back.tier, 0) * 1.5));
    }
    expect(met).toBe(1);
  });

  it("forks: Chain Zap jumps, Thunderbolt is one press that stuns and exposes, Thrifty Zap is cheap; a Deflector sends shots back, a Shield Charge lunges, a Bulwark blocks until let go", () => {
    const one = (cls: "crusader" | "wizard", fork: [any, string] | null) => {
      const w = new World(5, 2, 0, true) as any; const p = w.addPlayer("p0", "P0", cls); let ms = 0; const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); }; step(2);
      p.hp = p.maxHp = 1e6; p.mana = 500; w.partyLevel = 5;
      if (fork) w.skill("p0", fork[0], fork[1]);
      w.rng = () => 0.99; // no lucky hits, so the numbers can be compared
      w.enemies.splice(0); w.packs.forEach((x: any) => (x.met = true)); // nobody else about
      const dummy = (dx: number, dy = 0) => { const e = w.spawnEnemy(w.foes.big, p.x + dx, p.y + dy, 0); e.hp = e.maxHp = 1e6; e.idle = true; e.state = "stun"; e.until = 1e9; return e; };
      return { w, p, step, dummy, lost: (e: any) => 1e6 - e.hp };
    };
    // Zip Zap, plain: held, one target.
    let t = one("wizard", null);
    let a = t.dummy(4), b = t.dummy(6, 2);
    t.p.aim = 0; t.w.channel("p0", "zap", true); t.step(20);
    const plain = t.lost(a), plainDrain = drainOf("zap", t.p.ranks, t.p.forks);
    expect(plain).toBeGreaterThan(0); expect(t.lost(b)).toBe(0);
    // Chain: the second is hit too, for less, and it costs more to hold.
    t = one("wizard", ["zap", "chain"]);
    a = t.dummy(4); b = t.dummy(6, 2);
    t.p.aim = 0; t.w.channel("p0", "zap", true); t.step(20);
    expect(t.lost(b)).toBeGreaterThan(0); expect(t.lost(b)).toBeLessThan(t.lost(a));
    expect(drainOf("zap", t.p.ranks, t.p.forks)).toBe(plainDrain + 3);
    // Thrifty: less mana, less damage.
    t = one("wizard", ["zap", "thrifty"]);
    a = t.dummy(4);
    t.p.aim = 0; t.w.channel("p0", "zap", true); t.step(20);
    expect(drainOf("zap", t.p.ranks, t.p.forks)).toBeCloseTo(plainDrain * 0.6); expect(t.lost(a)).toBeCloseTo(plain * 0.8, 0);
    // Thunderbolt: cannot be held; one press, a stun, more damage taken after, and a cooldown.
    t = one("wizard", ["zap", "bolt"]);
    a = t.dummy(4); a.state = "chase"; a.until = 0;
    expect(howOf("zap", t.p.forks)).toBe("press");
    t.w.channel("p0", "zap", true);
    expect(t.p.chan).toBe(null);
    t.p.mana = 80;
    t.w.cast("p0", "zap", 0, t.p.x + 4, t.p.y, 0);
    expect(t.p.mana).toBe(50);
    expect(t.lost(a)).toBeGreaterThan(plain * 0.5);
    expect(a.st.stunUntil ?? a.until).toBeGreaterThan(t.w.time);
    expect(a.exposedUntil).toBeGreaterThan(t.w.time);
    const before = t.lost(a);
    t.w.cast("p0", "zap", 0, t.p.x + 4, t.p.y, 0);
    expect(t.lost(a)).toBe(before);
    expect(t.w.cdOf(t.p, "zap")).toBeCloseTo(6, 0);
    // Deflector: an enemy shot in front flies back and hurts an enemy; the bash itself is weaker and comes back sooner.
    t = one("crusader", null);
    const cd = t.w.cdOf(t.p, "bash");
    t = one("crusader", ["bash", "deflect"]);
    expect(t.w.cdOf(t.p, "bash")).toBeCloseTo(cd * 0.6);
    a = t.dummy(6);
    t.w.launchBolt(a, t.p.x + 2.5, t.p.y, Math.PI, "glob", 10);
    t.w.cast("p0", "bash", 0, t.p.x + 3, t.p.y, 0);
    const shot = t.w.bolts[0];
    expect(shot.friendly).toBe("p0"); expect(shot.vx).toBeGreaterThan(0);
    t.step(30);
    expect(t.lost(a)).toBeGreaterThan(0); expect(t.w.bolts.length).toBe(0);
    // Shield Charge: you end up some metres on.
    t = one("crusader", ["bash", "charge"]);
    const x0 = t.p.x;
    t.w.cast("p0", "bash", 0, t.p.x + 6, t.p.y, 0);
    expect(t.p.x - x0).toBeGreaterThan(1);
    // Bulwark: held, it stops hits from the front and not from behind; let go, the bash goes out; it comes down by itself.
    t = one("crusader", ["bash", "bulwark"]);
    a = t.dummy(1.6);
    t.p.aim = 0;
    t.w.cast("p0", "bash", 0, t.p.x + 2, t.p.y, 0);
    expect(t.lost(a)).toBe(0);
    t.w.channel("p0", "bash", true);
    expect(t.p.chan.k).toBe("bash");
    expect((t.w.common(0) as any).p[0][10]).toBe(8);
    t.p.hp = 1000;
    expect(t.w.hurt(t.p, 50, t.p.x + 2, t.p.y)).toBe(false);
    expect(t.p.hp).toBe(1000);
    t.w.rng = () => 0.99; t.w.hurt(t.p, 50, t.p.x - 2, t.p.y);
    expect(t.p.hp).toBeLessThan(1000);
    t.w.channel("p0", "bash", false);
    expect(t.p.chan).toBe(null); expect(t.lost(a)).toBeGreaterThan(0);
    t.p.ready = {};
    t.w.channel("p0", "bash", true); t.step(Math.ceil(2 / 0.05) + 3);
    expect(t.p.chan).toBe(null);
  });
});
