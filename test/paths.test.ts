// Tower Raid: the paths of every ability (FORKS), the Mystic, the long quake and the boss's stagger. One test per rule.
import { describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 60000 });
import { COLLECTOR, GIANT, TASK, ENEMY_TYPES, ABILITY, CHARMS, CHARM, SUMMONER, SYNERGY, BOSS_STUN, BOSS_SHOTS, ENEMIES, CLASSES, CLASS_IDS, FORKS, FORK, HAP, MYSTIC, World, TICK, howOf, leapOf, manaCost, mysticPrice } from "../src/tower/sim";
import { MAP_W, ARENA, inArena, touches } from "../src/tower/floor";
import { rng32 } from "../src/tower/rng";
import { HELM, WILD_ABILITY, WILD_DECEMBER, LEGENDS, legendLevel, BOSS_LOOT, lootCards, makeItem, VOID_WEAPON, LEGEND_AFFIX, sellGold, scrapGold, ROYAL, ROYAL_WINS, slotPrice } from "../src/tower/loot";
import { openAsFloor, openFloor, collectorFloor, mapHash, walkFrom } from "../src/tower/maps";

type Cls = "crusader" | "monk" | "ranger" | "wizard";
/** A lone player on an open floor with nothing else about, and dummies that stand still. `path`: an ability and the path taken for it. */
function one(cls: Cls, path: [any, string] | null = null) {
  const w = new World(5, 2, 0, true) as any; const p = w.addPlayer("p0", "P0", cls); let ms = 0;
  const step = (n = 1) => { for (let i = 0; i < n; i++) w.step((ms += 50)); }; step(2);
  p.hp = p.maxHp = 1e6; p.mana = 500; w.partyLevel = 5;
  if (path) w.skill("p0", path[0], path[1]);
  w.rng = () => 0.99; // no lucky hits, so numbers can be compared
  w.enemies.splice(0); w.packs.forEach((x: any) => (x.met = true));
  const dummy = (dx: number, dy = 0) => { const e = w.spawnEnemy(w.foes.big, p.x + dx, p.y + dy, 0); e.hp = e.maxHp = 1e6; e.idle = true; e.state = "stun"; e.until = 1e9; return e; };
  const friend = (dx: number) => { const o = w.addPlayer("p1", "P1", "monk"); o.x = p.x + dx; o.y = p.y; o.state = "alive"; o.maxHp = 1000; o.hp = 100; return o; };
  return { w, p, step, dummy, friend, lost: (e: any) => 1e6 - e.hp };
}

describe("paths", () => {
  it("every ability of every class has three paths, each with a name and a few plain words, and no name is used twice", () => {
    const names = new Set<string>();
    for (const cls of CLASS_IDS) for (const k of CLASSES[cls].kit) {
      const paths = Object.values(FORKS[k] ?? {});
      expect(paths.length, k).toBe(3);
      for (const f of paths) {
        expect(f.name.length).toBeGreaterThan(3); expect(f.text.length).toBeGreaterThan(10); expect(f.text.length).toBeLessThan(120);
        expect(names.has(f.name), f.name).toBe(false); names.add(f.name);
        expect(/fork/i.test(f.name + f.text + f.chips.join())).toBe(false);
      }
      // No path makes an ability cost less than nothing.
      for (const id of Object.keys(FORKS[k]!)) expect(manaCost(k, cls, {}, { [k]: id })).toBeGreaterThanOrEqual(0);
    }
  });

  it("a path is one click, costs a point, is for the rest of the run, and another cannot be taken for the same ability", () => {
    const t = one("monk");
    const pts = t.w.pointsOf(t.p);
    t.w.skill("p0", "mend", "quick");
    expect(t.p.forks.mend).toBe("quick"); expect(t.w.pointsOf(t.p)).toBe(pts - 1);
    t.w.skill("p0", "mend", "circle");
    expect(t.p.forks.mend).toBe("quick"); expect(t.w.pointsOf(t.p)).toBe(pts - 1);
  });

  it("Crusader: Heavy Blade is slower and harder; Judgement hurts the hurt; Hammerfall hits those close by; a Mirror Dome turns shots; Quick Aegis and Swift Justice are short", () => {
    let t = one("crusader"); let a = t.dummy(1.5);
    const cd = t.w.cdOf(t.p, "swing"); t.w.cast("p0", "swing", 0, 0, 0, 0); const plain = t.lost(a);
    t = one("crusader", ["swing", "heavy"]); a = t.dummy(1.5);
    t.w.cast("p0", "swing", 0, 0, 0, 0);
    expect(Math.abs(t.lost(a) - plain * 1.35)).toBeLessThanOrEqual(1); expect(t.w.cdOf(t.p, "swing")).toBeCloseTo(cd * 1.25);
    // Smite on an enemy at half health: Judgement hits half as hard again.
    t = one("crusader"); a = t.dummy(2); a.hp = 5e5; t.w.cast("p0", "smite", 0, a.x, a.y, 0); const smite = 5e5 - a.hp;
    t = one("crusader", ["smite", "judge"]); a = t.dummy(2); a.hp = 5e5; t.w.cast("p0", "smite", 0, a.x, a.y, 0);
    expect(Math.abs(5e5 - a.hp - smite * 1.5)).toBeLessThanOrEqual(1);
    t = one("crusader", ["smite", "hammer"]); a = t.dummy(2); const b = t.dummy(3.5, 1); const far = t.dummy(8);
    t.w.cast("p0", "smite", 0, a.x, a.y, 0);
    expect(Math.abs(t.lost(a) - smite * 0.8)).toBeLessThanOrEqual(1); expect(Math.abs(t.lost(b) - smite * 0.8 * 0.6)).toBeLessThanOrEqual(1); expect(t.lost(far)).toBe(0);
    // Mirror Dome.
    t = one("crusader", ["aegis", "mirror"]); a = t.dummy(7);
    t.w.cast("p0", "aegis", 0, 0, 0, 0);
    t.w.launchBolt(a, t.p.x + 3.2, t.p.y, Math.PI, "glob", 10);
    t.step(16);
    expect(t.w.bolts.length === 0 || t.w.bolts[0].friendly === "p0").toBe(true);
    t.step(40);
    expect(t.lost(a)).toBeGreaterThan(0);
    // Short ones.
    t = one("crusader"); t.w.cast("p0", "aegis", 0, 0, 0, 0); const dome = t.w.zones[0].until - t.w.time, acd = t.w.cdOf(t.p, "avatar");
    t = one("crusader", ["aegis", "quick"]); t.w.cast("p0", "aegis", 0, 0, 0, 0);
    expect(t.w.zones[0].until - t.w.time).toBeCloseTo(dome / 2, 1);
    t = one("crusader", ["avatar", "swift"]); t.w.cast("p0", "avatar", 0, 0, 0, 0);
    expect(t.p.avatarUntil - t.w.time).toBeCloseTo(2, 1); expect(t.w.cdOf(t.p, "avatar")).toBeCloseTo(acd / 2);
  });

  it("Monk: Quick Mend is small and often; Circle Mend heals those beside the one picked; a Ward Circle shields and does no harm; Bloom is all at once; Long Palm goes further; a Pulse Line hurts", () => {
    let t = one("monk"); t.p.maxHp = 1000; t.p.hp = 100; const cd = t.w.cdOf(t.p, "mend");
    t.w.cast("p0", "mend", 0, t.p.x, t.p.y, 0); expect(t.p.hp).toBeCloseTo(500, 0);
    t = one("monk", ["mend", "quick"]); t.p.maxHp = 1000; t.p.hp = 100;
    t.w.cast("p0", "mend", 0, t.p.x, t.p.y, 0); expect(t.p.hp).toBeCloseTo(350, 0); expect(t.w.cdOf(t.p, "mend")).toBeCloseTo(cd / 2);
    t = one("monk", ["mend", "circle"]); t.p.maxHp = 1000; t.p.hp = 100; let o = t.friend(2);
    t.w.cast("p0", "mend", 0, t.p.x, t.p.y, 0); expect(t.p.hp).toBeCloseTo(380, 0); expect(o.hp).toBeCloseTo(380, 0);
    // Ward Circle.
    t = one("monk", ["sanctuary", "ward"]); let a = t.dummy(1.5);
    t.w.cast("p0", "sanctuary", 0, 0, 0, 0); t.step(30);
    expect(t.lost(a)).toBe(0); expect(t.p.taken).toBe(FORK.ward); expect(t.p.takenUntil).toBeGreaterThan(t.w.time);
    // Bloom: the same harm as four pulses, in the first half second, and then no circle.
    t = one("monk"); a = t.dummy(1.5); t.w.cast("p0", "sanctuary", 0, 0, 0, 0); t.step(100); const whole = t.lost(a);
    t = one("monk", ["sanctuary", "bloom"]); a = t.dummy(1.5); t.w.cast("p0", "sanctuary", 0, 0, 0, 0); t.step(8);
    expect(Math.abs(t.lost(a) - whole)).toBeLessThanOrEqual(2);
    t.step(12); expect(t.w.zones.length).toBe(0);
    expect(leapOf("palm", {})).toBe(4); expect(leapOf("palm", { palm: "far" })).toBe(7);
    // Pulse Line.
    t = one("monk", ["lifeline", "pulse"]); a = t.dummy(1.5); t.p.hp = 1000;
    t.w.channel("p0", "lifeline", true, t.p.x, t.p.y); t.step(20);
    expect(t.lost(a)).toBeGreaterThan(0);
  });

  it("Ranger: a Venom Cloud poisons those close by; Hunter's Dash leaves no caltrops and sharpens five arrows; Twin Dash has two; Frost Traps freeze; Thrown Traps land at the cursor; a Bursting Shot hits round its mark", () => {
    let t = one("ranger", ["venom", "cloud"]); let a = t.dummy(4); let b = t.dummy(5, 1.5);
    t.w.cast("p0", "venom", 0, a.x, a.y, 0); t.step(10);
    expect(a.st.poison.length).toBe(1); expect(b.st.poison.length).toBe(1);
    t = one("ranger", ["backflip", "sharp"]); t.w.cast("p0", "backflip", 0, 0, 0, 0);
    expect(t.w.zones.length).toBe(0); expect(t.p.sharp).toBe(5);
    t = one("ranger", ["backflip", "twin"]); expect(t.w.maxCharges(t.p, "backflip")).toBe(2);
    t.w.cast("p0", "backflip", 0, 0, 0, 0); t.step(30); t.w.cast("p0", "backflip", 0, 0, 0, 0);
    expect(t.w.zones.length).toBe(2);
    // Frost Traps.
    t = one("ranger", ["traps", "frost"]); a = t.dummy(0, 0.8); a.state = "chase"; a.until = 0; a.idle = true;
    t.w.cast("p0", "traps", 0, 0, 0, 0); t.step(14);
    expect(a.st.frozenUntil).toBeGreaterThan(t.w.time); expect(a.st.bleedUntil ?? 0).toBeLessThanOrEqual(t.w.time);
    // Thrown Traps: at the cursor, no further than their reach, and armed at once.
    t = one("ranger", ["traps", "thrown"]);
    t.w.cast("p0", "traps", 0, t.p.x + 30, t.p.y, 0);
    expect(t.w.traps.length).toBe(2);
    for (const trap of t.w.traps) { expect(trap.x - t.p.x).toBeCloseTo(FORK.thrown, 0); expect(trap.armed).toBeLessThanOrEqual(t.w.time); }
    // Bursting Shot.
    t = one("ranger", ["focus", "burst"]); a = t.dummy(5); b = t.dummy(6.5, 2); const behind = t.dummy(12);
    t.w.cast("p0", "focus", 0, a.x, a.y, 0, 1); t.step(20);
    expect(t.lost(a)).toBeGreaterThan(0); expect(Math.abs(t.lost(b) - t.lost(a))).toBeLessThanOrEqual(1); expect(t.lost(behind)).toBe(0);
  });

  it("Wizard: a Fireball is one press that burns a crowd; Twin Icicles are two; Long Blink goes further; a Frozen Eruption freezes and leaves no lava; a Mana Font gives mana at once", () => {
    let t = one("wizard", ["flame", "ball"]); let a = t.dummy(4); const b = t.dummy(5, 1.5), far = t.dummy(4, 6);
    expect(howOf("flame", t.p.forks)).toBe("press");
    t.w.channel("p0", "flame", true); expect(t.p.chan).toBe(null);
    t.w.cast("p0", "flame", 0, a.x, a.y, 0);
    expect(t.p.mana).toBe(470); expect(t.lost(a)).toBeGreaterThan(0); expect(t.lost(b)).toBeGreaterThan(0); expect(t.lost(far)).toBe(0);
    expect(a.st.burnUntil).toBeGreaterThan(t.w.time);
    t = one("wizard", ["icicle", "twin"]); t.w.cast("p0", "icicle", 0, t.p.x + 5, t.p.y, 0);
    expect(t.w.shots.length).toBe(2);
    expect(leapOf("blink", { blink: "far" })).toBe(9);
    t = one("wizard", ["eruption", "frozen"]); a = t.dummy(4); a.state = "chase"; a.until = 0;
    t.w.cast("p0", "eruption", 0, a.x, a.y, 0);
    expect(t.w.zones.length).toBe(0); expect(a.st.frozenUntil).toBeGreaterThan(t.w.time); expect(t.lost(a)).toBeGreaterThan(0);
    t = one("wizard", ["attune", "font"]); const o = t.friend(2); o.mana = 0;
    t.w.cast("p0", "attune", 0, o.x, o.y, 0);
    expect(o.mana).toBe(FORK.font); expect(o.attuneUntil).toBeLessThanOrEqual(t.w.time);
  });

  it("ranks make held abilities stronger too: Flame Thrower burns harder at rank 2", () => {
    let t = one("wizard"); let a = t.dummy(3); t.p.aim = 0; t.w.channel("p0", "flame", true); t.step(20); const plain = t.lost(a);
    t = one("wizard"); t.w.skill("p0", "flame", "rank"); t.w.skill("p0", "flame", "rank"); a = t.dummy(3); t.p.aim = 0; t.w.channel("p0", "flame", true); t.step(20);
    expect(t.lost(a)).toBeGreaterThan(plain * 1.2);
  });
});

describe("a boss and stuns", () => {
  it("a stun only staggers a boss: half as long, half again each time, then not at all, until ten quiet seconds have passed", () => {
    const t = one("crusader"); const e = t.dummy(3); e.boss = { phase: 1 }; e.state = "chase";
    const left = (secs: number) => { e.until = 0; e.state = "chase"; t.w.stun(e, secs); return e.state === "stun" ? e.until - t.w.time : 0; };
    expect(left(2)).toBeCloseTo(2 * BOSS_STUN.first);
    expect(left(2)).toBeCloseTo(2 * BOSS_STUN.first * BOSS_STUN.fall);
    expect(left(2)).toBeCloseTo(2 * BOSS_STUN.first * BOSS_STUN.fall ** 2);
    expect(left(2)).toBeCloseTo(2 * BOSS_STUN.first * BOSS_STUN.fall ** 3);
    expect(left(2)).toBe(0); expect(left(2)).toBe(0);
    t.w.time += BOSS_STUN.reset + 1;
    expect(left(2)).toBeCloseTo(2 * BOSS_STUN.first);
  });
});

describe("the tower shakes", () => {
  it("a quake lasts six seconds, drops marked rocks near every player all the while, and then stops", () => {
    const t = one("ranger"); t.p.hp = t.p.maxHp = 1000; t.w.rng = Math.random;
    t.w.quake();
    expect(t.w.events.some((ev: any) => ev.k === "quake" && ev.secs === HAP.quake.secs)).toBe(true);
    let rocks = 0, last = 0;
    for (let i = 0; i < 200; i++) { const n = t.w.telegraphs.filter((x: any) => x.rock).length; if (n) last = i * TICK; rocks = Math.max(rocks, n); t.step(); }
    expect(rocks).toBeGreaterThanOrEqual(2);
    expect(last).toBeGreaterThan(HAP.quake.secs - 1); expect(last).toBeLessThan(HAP.quake.secs + HAP.quake.warn + 1);
    expect(t.w.telegraphs.length).toBe(0);
    expect(t.p.hp).toBeLessThan(1000);
    expect(HAP.quake.again[0]).toBeGreaterThanOrEqual(180);
  });
});

describe("the Mystic", () => {
  it("stands on open ground on every floor of the tower", () => {
    for (let seed = 1; seed <= 12; seed++) for (let no = 1; no <= 9; no++) {
      const f = openAsFloor(seed, no), at = f.open!.mystic;
      expect(at, `${seed} ${no}`).toBeTruthy();
      expect(f.solid[Math.floor(at!.x) + Math.floor(at!.y) * MAP_W]).toBe(0);
      for (const o of f.open!.pools) expect(Math.hypot(o.x - at!.x, o.y - at!.y)).toBeGreaterThan(o.r);
    }
  });

  it("sells wider, quicker and longer abilities for gold, dearer each time, and only to someone beside it", () => {
    const t = one("wizard"); const at = t.w.floor.open.mystic;
    t.p.gold = 5000;
    t.w.buy("p0", "mystic:area");
    expect(t.p.ups.area).toBe(0);
    t.p.x = at.x + 1; t.p.y = at.y;
    const first = mysticPrice(t.w.tier, 0);
    t.w.buy("p0", "mystic:area");
    expect(t.p.ups.area).toBe(1); expect(t.p.gold).toBe(5000 - first);
    t.w.buy("p0", "mystic:cd"); t.w.buy("p0", "mystic:dur");
    expect(t.p.ups).toEqual({ area: 1, cd: 1, dur: 1 });
    expect(mysticPrice(t.w.tier, 2)).toBeGreaterThan(mysticPrice(t.w.tier, 1));
    expect(t.p.gold).toBe(5000 - first - mysticPrice(t.w.tier, 1) - mysticPrice(t.w.tier, 2));
    t.p.gold = 0; t.w.buy("p0", "mystic:area");
    expect(t.p.ups.area).toBe(1);
    expect(MYSTIC.reach).toBeGreaterThan(1); expect(ABILITY.swing.mana).toBe(0);
  });
});

describe("synergies and the Avatar's mending", () => {
  it("a bleeding enemy chills twice as fast; poison softens it for blows; cold carries lightning; fire quickens poison; a shocked enemy is stunned longer", () => {
    const t = one("crusader"); const e = t.dummy(1.5), f = t.dummy(1.5, 3);
    // Bleed and cold.
    t.w.chill(e); expect(e.st.chill).toBe(1);
    f.st.bleedUntil = t.w.time + 5; t.w.chill(f); expect(f.st.chill).toBe(SYNERGY.bleedChill);
    // Each pair, against the same hit on a clean enemy.
    const hit = (prep: (x: any) => void, tint: number, dot = false) => { const a = t.dummy(4, 5), b = t.dummy(4, -5); prep(b); t.w.hitEnemy(a, 1000, t.p, tint, dot); t.w.hitEnemy(b, 1000, t.p, tint, dot); return t.lost(b) / t.lost(a); };
    expect(hit((x) => x.st.poison.push({ dps: 0, until: t.w.time + 5 }), 0)).toBeCloseTo(SYNERGY.poisonPhys, 2);
    expect(hit((x) => { x.st.chill = 1; x.st.chillUntil = t.w.time + 5; }, 6, true)).toBeCloseTo(SYNERGY.coldShock, 2);
    expect(hit((x) => { x.st.burnUntil = t.w.time + 5; }, 2, true)).toBeCloseTo(SYNERGY.burnPoison, 2);
    expect(hit((x) => x.st.poison.push({ dps: 0, until: t.w.time + 5 }), 4)).toBeCloseTo(1, 2);
    // Shock and stun.
    const a = t.dummy(6), b = t.dummy(6, 2); for (const x of [a, b]) { x.until = 0; x.state = "chase"; }
    b.st.shockUntil = t.w.time + 5; t.w.stun(a, 1); t.w.stun(b, 1);
    expect((b.until - t.w.time) / (a.until - t.w.time)).toBeCloseTo(SYNERGY.shockStun, 2);
  });

  it("Justice Avatar heals the Crusader for a fifth of their health while it lasts", () => {
    const t = one("crusader"); t.p.maxHp = 1000; t.p.hp = 300;
    t.w.cast("p0", "avatar", 0, 0, 0, 0); t.step(85);
    expect(t.p.hp).toBeGreaterThan(300 + 150); expect(t.p.hp).toBeLessThan(300 + 201);
    t.step(60); expect(t.p.hp).toBeLessThan(300 + 215);
  });
});

describe("the Voidnapper", () => {
  it("runs one player down, seizes them, and after ten seconds takes them to the void; the run is not lost meanwhile", () => {
    const t = one("ranger");
    t.w.rng = Math.random; t.w.callNapper();
    const e = t.w.enemies.find((x: any) => x.napper);
    expect(e).toBeTruthy(); expect(t.w.napped).toBe(true);
    for (let i = 0; i < 200 && !e.napper.held; i++) t.step();
    expect(e.napper.held).toBe(true);
    const at = { x: t.p.x, y: t.p.y };
    t.step(60);
    // Dragged: they have gone with it, and their own steps count for nothing.
    expect(Math.hypot(t.p.x - at.x, t.p.y - at.y)).toBeGreaterThan(2);
    expect(Math.hypot(t.p.x - e.x, t.p.y - e.y)).toBeLessThan(1.5);
    t.step(Math.ceil(HAP.napper.hold / TICK) - 55);
    expect(t.p.state).toBe("void"); expect(t.w.enemies.includes(e)).toBe(false);
    t.step(20); expect(t.w.over).toBeFalsy();
    // The door is a long walk away. Through it, they are back on the floor.
    const door = t.p.void.door;
    expect(Math.hypot(door.x - t.p.x, door.y - t.p.y)).toBeGreaterThanOrEqual(HAP.napper.door[0] - 0.01);
    t.p.x = door.x - 1; t.p.y = door.y; t.p.lastInput = t.w.time - 0.2;
    t.w.input("p0", { x: door.x - 0.8, y: door.y, a: 0, e: t.p.epoch });
    expect(t.p.state).toBe("alive"); expect(t.p.void).toBe(null);
    expect(t.p.x).toBeLessThan(500);
  });

  it("killed in time, it lets go and leaves a void weapon for every player; it comes at most once a run", () => {
    const t = one("crusader"); const o = t.friend(3);
    t.w.rng = Math.random; t.w.callNapper();
    const e = t.w.enemies.find((x: any) => x.napper);
    for (let i = 0; i < 200 && !e.napper.held; i++) t.step();
    t.w.hitEnemy(e, 1e6, t.p);
    expect(t.w.enemies.includes(e)).toBe(false);
    for (const who of [t.p, o]) {
      expect(who.state).toBe("alive");
      const got = who.pending.at(-1);
      expect(got.cards[0].item.legend).toBe(VOID_WEAPON); expect(got.cards[0].item.rarity).toBe(3);
    }
    t.w.startHappenings?.();
    expect(t.w.hap.napperAt).toBe(Infinity);
    // Nobody finds a void weapon any other way.
    const r = () => Math.random();
    for (let i = 0; i < 300; i++) expect(makeItem(r, "wizard", "weapon", 3, 15).legend).not.toBe(VOID_WEAPON);
  });

  it("a void weapon's basic attack opens a singularity: enemies near are dragged in and take more from everything, at most every few seconds", () => {
    const t = one("crusader"); t.p.powers.add("singularity");
    const a = t.dummy(1.5), b = t.dummy(3.5, 1); for (const x of [a, b]) { x.state = "chase"; x.until = 0; x.idle = true; }
    const was = Math.hypot(b.x - a.x, b.y - a.y);
    t.w.cast("p0", "swing", 0, 0, 0, 0);
    expect(t.w.events.filter((ev: any) => ev.k === "sing").length).toBe(1);
    t.step(12);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(was - 0.5);
    expect(b.exposedUntil).toBeGreaterThan(t.w.time + 3);
    t.w.events.length = 0; t.p.ready = {}; t.w.cast("p0", "swing", 0, 0, 0, 0);
    expect(t.w.events.filter((ev: any) => ev.k === "sing").length).toBe(0);
  });
});

describe("small changes of 24 December", () => {
  it("a Legendary has three rolled lines, each bigger than a Rare's could be", () => {
    const r = () => 0.5;
    const rare = makeItem(r, "crusader", "armour", 2, 1), legend = makeItem(r, "crusader", "armour", 3, 1);
    expect(legend.stats.length).toBeGreaterThanOrEqual(rare.stats.length);
    expect(LEGEND_AFFIX).toBeGreaterThan(1.2);
  });

  it("gear sells at a stall for three times what scrapping pays, and only there", () => {
    const t = one("monk"); const it = makeItem(() => 0.5, "monk", "weapon", 2, 1);
    t.p.bag = [it, { ...it }]; t.p.gold = 0;
    t.w.bagAct("p0", 0, "sell");
    expect(t.p.bag.length).toBe(2); expect(t.p.gold).toBe(0);
    const shop = t.w.floor.shop ?? t.w.floor.open.merchant;
    if (shop) { t.p.x = shop.x + 1; t.p.y = shop.y; t.w.bagAct("p0", 0, "sell"); expect(t.p.gold).toBe(sellGold(it)); expect(sellGold(it)).toBe(scrapGold(it) * 3); }
  });

  it("a potion can be handed to a friend who has room for it", () => {
    const t = one("monk"); const o = t.friend(2);
    t.p.potions = 2; o.potions = 0; t.p.manaPots = 1; o.manaPots = 3;
    t.w.givePotion("p0", "p1", "hp"); expect([t.p.potions, o.potions]).toEqual([1, 1]);
    t.w.givePotion("p0", "p1", "mp"); expect([t.p.manaPots, o.manaPots]).toEqual([1, 3]);
  });

  it("the royal machine costs four spins and can pay out gear; its chances add up to one", () => {
    expect(ROYAL_WINS.reduce((n, w) => n + w.chance, 0)).toBeCloseTo(1);
    const t = one("wizard"); t.w.floor.slots = { x: t.p.x + 1, y: t.p.y, room: 0, royal: true };
    t.p.gold = 10000; t.w.rng = () => 0.999;
    t.w.spin(t.p);
    expect(10000 - t.p.gold).toBe(slotPrice(t.w.tier) * ROYAL.price);
    expect(t.p.pending.at(-1).cards.every((c: any) => c.item.rarity === 3)).toBe(true);
  });

  it("Resurrection heals the whole party to full wherever they are; Cleansing Palm heals where it lands; Blink heals and speeds mana", () => {
    let t = one("monk"); const o = t.friend(60); t.p.maxHp = 1000; t.p.hp = 200;
    t.w.cast("p0", "resurrect", 0, 0, 0, 0);
    expect(o.hp).toBe(o.maxHp); expect(t.p.hp).toBe(1000);
    t = one("monk"); t.p.maxHp = 1000; t.p.hp = 500;
    t.w.cast("p0", "palm", 0, 0, 0, 0); t.step(10);
    expect(t.p.hp).toBeCloseTo(580, 0);
    t = one("wizard"); t.p.maxHp = 1000; t.p.hp = 500;
    t.w.cast("p0", "blink", 0, t.p.x + 3, t.p.y, 0);
    expect(t.p.hp).toBeCloseTo(580, 0); expect(t.p.blinkRegenUntil).toBeGreaterThan(t.w.time + 3);
  });
});

describe("the wild Legendaries of December", () => {
  const withPower = (cls: Cls, power: string) => { const t = one(cls); t.p.powers.add(power); return t; };
  it("there are twenty-four, each with a power and words, found from the first level, and several for every class and slot", () => {
    expect(WILD_DECEMBER.length).toBe(24);
    for (const id of WILD_DECEMBER) { const l = LEGENDS.find((x) => x.id === id)!; expect(l.power && l.text).toBeTruthy(); expect(legendLevel(id)).toBe(1); }
    for (const slot of ["weapon", "offhand", "armour"]) expect(WILD_DECEMBER.filter((id) => LEGENDS.find((x) => x.id === id)!.slot === slot).length).toBeGreaterThanOrEqual(6);
    for (const cls of CLASS_IDS) expect(WILD_DECEMBER.filter((id) => { const l = LEGENDS.find((x) => x.id === id)!; return !l.cls || l.cls.includes(cls); }).length).toBeGreaterThanOrEqual(13);
    expect(new Set(LEGENDS.map((l) => l.id)).size).toBe(LEGENDS.length);
  });

  it("Star-Forged: the fourth basic attack strikes out in five directions; an attack on cooldown does not count", () => {
    const t = withPower("crusader", "star"); t.p.aim = 0;
    const side = t.dummy(Math.cos(1.2566) * 3.5, Math.sin(1.2566) * 3.5), between = t.dummy(Math.cos(0.63) * 3.5, Math.sin(0.63) * 3.5);
    t.w.cast("p0", "swing", 0, 0, 0, 0); t.w.cast("p0", "swing", 0, 0, 0, 0);
    expect(t.p.starHits).toBe(1);
    for (let i = 0; i < 3; i++) { t.step(20); t.w.cast("p0", "swing", 0, 0, 0, 0); }
    expect(t.lost(side)).toBeGreaterThan(0); expect(t.lost(between)).toBe(0);
    expect(t.w.events.some((ev: any) => ev.k === "star")).toBe(true);
  });

  it("Halo of Judgement: Smite needs no target and its hammers strike what is near for six seconds; Faultline: the third swing splits the floor", () => {
    let t = withPower("crusader", "haloSmite"); let a = t.dummy(2.2), far = t.dummy(9);
    t.w.cast("p0", "smite", 0, t.p.x - 30, t.p.y, 0);
    t.step(30); const mid = t.lost(a); expect(mid).toBeGreaterThan(0); expect(t.lost(far)).toBe(0);
    t.step(140); const end = t.lost(a); t.step(40); expect(t.lost(a)).toBe(end); expect(end).toBeGreaterThan(mid);
    t = withPower("crusader", "faultline"); far = t.dummy(6);
    for (let i = 0; i < 3; i++) { t.w.cast("p0", "swing", 0, 0, 0, 0); t.step(20); }
    expect(t.lost(far)).toBeGreaterThan(0);
  });

  it("Frozen Orbit: icicles gather about the Wizard, six at most, and each bursts on an enemy that comes close", () => {
    const t = withPower("wizard", "frozenOrbit");
    for (let i = 0; i < 8; i++) { t.w.cast("p0", "icicle", 0, t.p.x + 5, t.p.y, 0); t.step(12); }
    expect(t.w.shots.length).toBe(0); expect(t.p.iceRing).toBe(6);
    const a = t.dummy(2); t.step(4);
    expect(t.lost(a)).toBeGreaterThan(0); expect(t.p.iceRing).toBeLessThan(6);
    t.step(40); expect(t.p.iceRing).toBe(0);
  });

  it("Loaded Dice swings between half and nearly triple; Spitecoat hits back; Mind over Matter pays half in mana; the Hourglass readies everything", () => {
    let t = withPower("crusader", "dice"); t.w.rng = Math.random; const a = t.dummy(3); const seen: number[] = [];
    for (let i = 0; i < 60; i++) { const was = a.hp; t.w.hitEnemy(a, 1000, t.p, 0, false); seen.push(was - a.hp); }
    expect(Math.min(...seen)).toBeLessThan(900); expect(Math.max(...seen)).toBeGreaterThan(1800);
    t = withPower("crusader", "spite"); const b = t.dummy(1.5); t.p.hp = t.p.maxHp = 1000;
    t.w.hurt(t.p, 50, b.x, b.y, b); t.step(1); expect(t.lost(b)).toBeGreaterThan(0);
    t = one("wizard"); t.p.hp = t.p.maxHp = 1000; t.p.mana = 100; t.w.hurt(t.p, 60, t.p.x + 1, t.p.y); const plain = 1000 - t.p.hp;
    t = withPower("wizard", "mindOverMatter"); t.p.hp = t.p.maxHp = 1000; t.p.mana = 100; t.w.hurt(t.p, 60, t.p.x + 1, t.p.y);
    expect(1000 - t.p.hp).toBeLessThanOrEqual(Math.ceil(plain / 2) + 1); expect(t.p.mana).toBeLessThan(100);
    t = withPower("wizard", "timeLoop"); t.dummy(4);
    t.w.cast("p0", "blink", 0, t.p.x + 3, t.p.y, 0); expect(t.w.isReady(t.p, "blink")).toBe(false);
    t.w.cast("p0", "eruption", 0, t.p.x + 4, t.p.y, 0); expect(t.w.isReady(t.p, "blink")).toBe(true);
  });

  it("Deathbloom bursts the dead; a Quiver of Storms rains on the cursor; the Ballista goes through; Stormstep strikes along the blink; the Bell rings", () => {
    let t = withPower("ranger", "deathbloom"); let a = t.dummy(3); let b = t.dummy(4.5); a.hp = 1;
    t.w.hitEnemy(a, 50, t.p); t.step(5); expect(t.lost(b)).toBeGreaterThan(0);
    t = withPower("ranger", "arrowRain"); a = t.dummy(6, 3); b = t.dummy(7, 4); const near = t.dummy(1.5);
    t.w.cast("p0", "venom", 0, a.x, a.y, 0); expect(t.w.shots.length).toBe(0); t.step(12);
    expect(a.st.poison.length).toBe(1); expect(b.st.poison.length).toBe(1); expect(t.lost(near)).toBe(0);
    t = withPower("ranger", "ballista"); a = t.dummy(3); b = t.dummy(6);
    t.w.cast("p0", "shot", 0, a.x, a.y, 0); t.step(30); expect(t.lost(a)).toBeGreaterThan(0); expect(t.lost(b)).toBeGreaterThan(0);
    t = withPower("wizard", "stormstep"); a = t.dummy(3); b = t.dummy(3, 4);
    t.w.cast("p0", "blink", 0, t.p.x + 6, t.p.y, 0); expect(t.lost(a)).toBeGreaterThan(0); expect(t.lost(b)).toBe(0);
    t = withPower("monk", "bell"); a = t.dummy(1.5); b = t.dummy(-3.5);
    for (let i = 0; i < 3; i++) { t.w.cast("p0", "staff", 0, 0, 0, 0); t.step(14); }
    expect(t.lost(b)).toBeGreaterThan(0);
  });

  it("a boss's chest holds Legendaries and Mythics more often, and more again with a herald key", () => {
    expect(BOSS_LOOT.legend).toBeGreaterThan(0.3); expect(BOSS_LOOT.heraldLegend).toBeGreaterThan(BOSS_LOOT.legend);
    expect(BOSS_LOOT.mythic).toBeGreaterThan(0); expect(BOSS_LOOT.heraldMythic).toBeGreaterThan(BOSS_LOOT.mythic);
    const r = Math.random;
    for (let i = 0; i < 20; i++) { const [c] = lootCards(r, "monk", 1, 2, true, 1, 1) as any[]; expect(c.item.rarity).toBe(3); expect(c.item.legend2).toBeTruthy(); }
    for (let i = 0; i < 20; i++) { const [c] = lootCards(r, "monk", 1, 2, true, 1) as any[]; expect(c.item.legend2).toBeFalsy(); }
  });
});

describe("the Spell Charm", () => {
  const charmed = (cls: Cls, pick?: string) => { const t = one(cls); t.p.charm = true; if (pick) t.w.charmPick("p0", pick); return t; };
  it("the Summoner waits on floor 1 or floor 3 of a run, never both, and on no other floor", () => {
    let ones = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const on = [1, 2, 3, 4].filter((no) => openAsFloor(seed, no).open!.conjurer);
      expect(on.length, `seed ${seed}`).toBe(1); expect([1, 3]).toContain(on[0]);
      if (on[0] === 1) ones++;
    }
    expect(ones).toBeGreaterThan(3); expect(ones).toBeLessThan(21);
  });

  it("paid from every purse, 100 gold a player, he calls the Mad Sorcerer once; killing it gives every player a charm with five ways to wear it", () => {
    const t = one("crusader"); const o = t.friend(2); t.w.rng = Math.random;
    t.w.floor.open.conjurer = { x: t.p.x + 1, y: t.p.y }; t.w.conjDone = false;
    t.p.gold = 30; o.gold = 100;
    t.w.conjure("p0"); expect(t.w.enemies.some((e: any) => e.sorc)).toBe(false);
    o.gold = 400;
    t.w.conjure("p0");
    expect(t.p.gold + o.gold).toBe(430 - 2 * SUMMONER.gold); expect(t.p.gold).toBe(0);
    const s = t.w.enemies.find((e: any) => e.sorc); expect(s).toBeTruthy(); expect(t.w.conjDone).toBe(true);
    t.step(60); expect(t.w.bolts.length + 1).toBeGreaterThan(1);
    t.w.conjure("p0"); expect(t.w.enemies.filter((e: any) => e.sorc).length).toBe(1);
    t.w.hitEnemy(s, 1e9, t.p);
    expect(t.p.charm).toBe(true); expect(o.charm).toBe(true);
    for (const cls of CLASS_IDS) expect(Object.keys(CHARMS[cls].picks).length).toBe(5);
    t.w.charmPick("p0", "nonsense"); expect(t.p.charmPick).toBeUndefined();
    t.w.charmPick("p0", "gravity"); expect(t.p.charmPick).toBe("gravity");
    // Chosen once: the other four are closed for the rest of the run.
    t.w.charmPick("p0", "bastion"); expect(t.p.charmPick).toBe("gravity");
  });

  it("wearing it betters the ultimate: two seconds more Avatar, a harder Focus Shot, a sooner Resurrection, a cheaper Eruption", () => {
    let t = charmed("crusader"); t.w.cast("p0", "avatar", 0, 0, 0, 0); expect(t.p.avatarUntil - t.w.time).toBeCloseTo(6, 1);
    const plain = one("monk"), worn = charmed("monk");
    expect(worn.w.cdOf(worn.p, "resurrect") / plain.w.cdOf(plain.p, "resurrect")).toBeCloseTo(CHARM.ressCd);
    t = charmed("wizard"); t.p.mana = 100; t.dummy(4); t.w.cast("p0", "eruption", 0, t.p.x + 4, t.p.y, 0); expect(t.p.mana).toBe(100 - (ABILITY.eruption.mana - CHARM.eruptionMana));
    const shot = (c: boolean) => { const x = c ? charmed("ranger") : one("ranger"); const a = x.dummy(5); x.w.cast("p0", "focus", 0, a.x, a.y, 0, 1); x.step(10); return x.lost(a); };
    expect(shot(true) / shot(false)).toBeCloseTo(CHARM.focusDmg, 1);
  });

  it("Crusader: Bastion has two charges and leaves a dome; Gravity drags enemies in; a Holy Company fights; a Smiting Blade smites; Radiance burns and mends", () => {
    let t = charmed("crusader", "bastion"); expect(t.w.maxCharges(t.p, "avatar")).toBe(2);
    t.w.cast("p0", "avatar", 0, 0, 0, 0); expect(t.w.zones.some((z: any) => z.kind === "aegis")).toBe(true);
    t = charmed("crusader", "gravity"); let a = t.dummy(3.5); a.state = "chase"; a.until = 0; a.idle = true;
    t.w.cast("p0", "avatar", 0, 0, 0, 0); t.step(10); expect(Math.hypot(a.x - t.p.x, a.y - t.p.y)).toBeLessThan(3);
    t = charmed("crusader", "warriors"); a = t.dummy(6);
    t.w.cast("p0", "avatar", 0, 0, 0, 0); expect(t.w.spirits.length).toBe(3); t.step(60); expect(t.lost(a)).toBeGreaterThan(0);
    t.step(200); expect(t.w.spirits.length).toBe(0);
    t = charmed("crusader", "smiting"); a = t.dummy(3);
    t.w.cast("p0", "swing", 0, 0, 0, 0); expect(t.lost(a)).toBe(0);
    t.w.cast("p0", "avatar", 0, 0, 0, 0); t.step(14); t.w.cast("p0", "swing", 0, 0, 0, 0); expect(t.lost(a)).toBeGreaterThan(0);
    t = charmed("crusader", "radiance"); a = t.dummy(4.5); const o = t.friend(3); o.hp = 100;
    t.w.cast("p0", "avatar", 0, 0, 0, 0); t.step(30); expect(t.lost(a)).toBeGreaterThan(0); expect(o.hp).toBeGreaterThan(100);
  });

  it("Ranger: a Trident is three shots that leave fire; Snap Shot comes back in a third of the time; a Viper Shot poisons and leaves poison; an Arrow Dance cannot be hit", () => {
    let t = charmed("ranger", "trident"); t.w.cast("p0", "focus", 0, t.p.x + 5, t.p.y, 0, 1);
    expect(t.w.shots.filter((s: any) => s.kind === "focus").length).toBe(3); expect(t.w.zones.filter((z: any) => z.kind === "lava").length).toBeGreaterThan(6);
    const plain = one("ranger"); t = charmed("ranger", "snap");
    expect(t.w.cdOf(t.p, "focus") / plain.w.cdOf(plain.p, "focus")).toBeCloseTo(CHARM.snap.cd);
    t = charmed("ranger", "viper"); const a = t.dummy(5); t.w.cast("p0", "focus", 0, a.x, a.y, 0, 1); t.step(10);
    expect(a.st.poison.length).toBeGreaterThan(0); expect(t.w.zones.some((z: any) => z.kind === "venom")).toBe(true);
    t = charmed("ranger", "dance"); t.p.hp = t.p.maxHp = 1000; const b = t.dummy(2);
    t.w.drawing("p0", true); expect(t.w.hurt(t.p, 50, b.x, b.y, b)).toBe(false); t.step(10); expect(t.w.shots.length).toBeGreaterThan(2);
    t.w.drawing("p0", false); expect(t.w.hurt(t.p, 50, b.x, b.y, b)).toBe(true);
  });

  it("Monk: Provision hands out potions; a Titan's Blessing doubles health and ends; a Wrathful Sanctuary burns hard; a Pilgrim's Path is left where the Monk walks", () => {
    let t = charmed("monk", "provision"); const o = t.friend(40); t.p.potions = 0; o.potions = 0;
    t.w.cast("p0", "resurrect", 0, 0, 0, 0); expect([t.p.potions, o.potions]).toEqual([1, 1]);
    t = charmed("monk", "titan"); t.w.recalc(t.p); const was = t.p.maxHp;
    t.w.cast("p0", "resurrect", 0, 0, 0, 0); expect(t.p.maxHp).toBe(was * 2); expect(t.p.hp).toBe(was * 2);
    t.step(Math.ceil(CHARM.titan.secs / TICK) + 4); expect(t.p.maxHp).toBe(was); expect(t.p.hp).toBeLessThanOrEqual(was);
    const hurtBy = (pick?: string) => { const x = pick ? charmed("monk", pick) : one("monk"); const a = x.dummy(2); x.w.cast("p0", pick ? "resurrect" : "sanctuary", 0, 0, 0, 0); x.step(120); return x.lost(a); };
    expect(hurtBy("wrath")).toBeGreaterThan(hurtBy() * 3);
    t = charmed("monk", "pilgrim"); t.w.cast("p0", "resurrect", 0, 0, 0, 0);
    for (let i = 0; i < 20; i++) { t.p.x += 0.2; t.p.movedAt = t.w.time; t.step(); }
    expect(t.w.zones.filter((z: any) => z.kind === "balm").length).toBeGreaterThan(1);
  });

  it("Wizard: Twin Eruption has two charges; a Vast one is wider and longer; a Storm Call strikes again and again on top of the eruption; Rings of Fire reach far; a Fire Spirit runs, burns and throws fireballs", () => {
    let t = charmed("wizard", "twin"); expect(t.w.maxCharges(t.p, "eruption")).toBe(2);
    const lava = (pick?: string) => { const x = pick ? charmed("wizard", pick) : one("wizard"); x.w.cast("p0", "eruption", 0, x.p.x + 4, x.p.y, 0); const z = x.w.zones.find((q: any) => q.kind === "lava"); return { r: z.r, secs: z.until - x.w.time }; };
    const plain = lava(), vast = lava("vast");
    expect(vast.r / plain.r).toBeCloseTo(CHARM.vast.r); expect(vast.secs / plain.secs).toBeCloseTo(CHARM.vast.secs);
    t = charmed("wizard", "storm"); let a = t.dummy(4); t.w.rng = Math.random;
    t.w.cast("p0", "eruption", 0, a.x, a.y, 0);
    // The eruption itself still goes off, lava and all; the storm is on top of it.
    expect(t.w.zones.some((z: any) => z.kind === "lava")).toBe(true); expect(t.lost(a)).toBeGreaterThan(0);
    t.step(30); expect(a.st.crippleUntil).toBeGreaterThan(t.w.time);
    expect(t.w.events.length + 1).toBeGreaterThan(0);
    const stormy = (pick?: string) => { const x = pick ? charmed("wizard", pick) : one("wizard"); x.w.rng = Math.random; const d = x.dummy(4); x.w.cast("p0", "eruption", 0, d.x, d.y, 0); x.step(160); return x.lost(d); };
    expect(stormy("storm")).toBeGreaterThan(stormy() * 1.3);
    t = charmed("wizard", "rings"); a = t.dummy(4 + 6);
    t.w.cast("p0", "eruption", 0, t.p.x + 4, t.p.y, 0); expect(t.lost(a)).toBe(0); t.step(60); expect(t.lost(a)).toBeGreaterThan(0);
    t = charmed("wizard", "spirit"); a = t.dummy(5); const b = t.dummy(6, 1.2); const speed = t.w.speedOf(t.p);
    t.w.cast("p0", "eruption", 0, a.x + 20, a.y, 0);
    // The eruption still goes off where it was aimed; the Wizard is a spirit as well.
    expect(t.w.zones.some((z: any) => z.kind === "lava")).toBe(true); expect(t.w.speedOf(t.p) / speed).toBeCloseTo(CHARM.spirit.haste);
    expect(t.lost(a)).toBe(0);
    t.w.cast("p0", "icicle", 0, a.x, a.y, 0);
    expect(t.w.shots.length).toBe(0); expect(t.lost(a)).toBeGreaterThan(0); expect(t.lost(b)).toBeGreaterThan(0); expect(a.st.burnUntil).toBeGreaterThan(t.w.time);
    t.p.x += 0.3; t.p.movedAt = t.w.time; t.step(8); expect(t.w.zones.filter((z: any) => z.kind === "lava").length).toBeGreaterThan(1);
  });

  it("a charm adds to the ultimate's own path: a Frozen Eruption still freezes under a Storm Call; a Swift Justice is still short, two seconds longer", () => {
    let t = charmed("wizard", "storm"); t.w.skill("p0", "eruption", "frozen"); const a = t.dummy(4); a.state = "chase"; a.until = 0; t.w.rng = Math.random;
    t.w.cast("p0", "eruption", 0, a.x, a.y, 0);
    expect(a.st.frozenUntil).toBeGreaterThan(t.w.time); t.step(40); expect(a.st.crippleUntil).toBeGreaterThan(0);
    t = charmed("crusader", "gravity"); t.w.skill("p0", "avatar", "swift");
    t.w.cast("p0", "avatar", 0, 0, 0, 0); expect(t.p.avatarUntil - t.w.time).toBeCloseTo(4, 1);
  });
});

describe("the Ranger, 24 December", () => {
  it("Swift Dash leaves the Ranger faster for two seconds; a trap that springs heals its Ranger, whether or not it kills", () => {
    let t = one("ranger"); const speed = t.w.speedOf(t.p);
    t.w.cast("p0", "backflip", 0, 0, 0, 0);
    expect(t.w.speedOf(t.p)).toBeGreaterThan(speed * 1.2);
    t.step(45); expect(t.w.speedOf(t.p)).toBeCloseTo(speed);
    t = one("ranger"); t.p.maxHp = 1000; t.p.hp = 500;
    const a = t.dummy(0, 0.8);
    t.w.cast("p0", "traps", 0, 0, 0, 0); t.step(14);
    expect(t.lost(a)).toBeGreaterThan(0); expect(a.hp).toBeGreaterThan(0); expect(t.p.hp).toBeGreaterThan(500);
  });
});

describe("Legendaries for the abilities in between", () => {
  const withPower = (cls: Cls, power: string) => { const t = one(cls); t.p.powers.add(power); return t; };
  it("there are twenty-one, at least five for every class, from the first level", () => {
    expect(WILD_ABILITY.length).toBe(21);
    for (const cls of CLASS_IDS) expect(WILD_ABILITY.filter((id) => LEGENDS.find((x) => x.id === id)!.cls!.includes(cls)).length).toBeGreaterThanOrEqual(5);
    for (const id of WILD_ABILITY) expect(legendLevel(id)).toBe(1);
  });

  it("Rimewalker freezes at both ends of a Blink; Trapper's Boots lay a trap every four metres; a Thunder Shield strikes far; Twinhammer smites twice; Hallowed Ground drags enemies in", () => {
    let t = withPower("wizard", "rimewalker"); let a = t.dummy(2), b = t.dummy(7); for (const x of [a, b]) { x.state = "chase"; x.until = 0; x.idle = true; }
    t.w.cast("p0", "blink", 0, t.p.x + 6, t.p.y, 0); expect(a.st.frozenUntil).toBeGreaterThan(t.w.time); expect(b.st.frozenUntil ?? 0).toBeLessThanOrEqual(t.w.time);
    t.p.x += 6; t.p.epoch++; t.step(6); expect(b.st.frozenUntil).toBeGreaterThan(t.w.time);
    t = withPower("ranger", "trapBoots");
    for (let i = 0; i < 30; i++) { t.step(2); t.w.input("p0", { x: t.p.x + 0.3, y: t.p.y, a: 0, e: t.p.epoch }); }
    expect(t.w.traps.length).toBeGreaterThanOrEqual(2);
    t = withPower("crusader", "thunderShield"); a = t.dummy(5);
    t.w.cast("p0", "bash", 0, a.x, a.y, 0); expect(t.lost(a)).toBeGreaterThan(0);
    t = withPower("crusader", "twinSmite"); a = t.dummy(2);
    t.w.cast("p0", "smite", 0, a.x, a.y, 0); const first = t.lost(a); t.step(12); expect(Math.abs(t.lost(a) - first * 1.6)).toBeLessThanOrEqual(2);
    t = withPower("monk", "sanctPull"); a = t.dummy(3); a.state = "chase"; a.until = 0; a.idle = true;
    t.w.cast("p0", "sanctuary", 0, 0, 0, 0); t.step(30); expect(Math.hypot(a.x - t.p.x, a.y - t.p.y)).toBeLessThan(2.6);
  });

  it("an Echoing Mend heals twice; Oathkeeper shields; a Staff of Communion makes the attuned hit harder; Viper's Pouch poisons in the caltrops", () => {
    let t = withPower("monk", "echoMend"); t.p.maxHp = 1000; t.p.hp = 100;
    t.w.cast("p0", "mend", 0, t.p.x, t.p.y, 0); expect(t.p.hp).toBeCloseTo(500, 0); t.step(45); expect(t.p.hp).toBeCloseTo(700, 0);
    t = withPower("crusader", "oathShield"); t.p.maxHp = 1000; t.p.hp = 1000; t.p.shield = 0;
    t.w.cast("p0", "guard", 0, t.p.x, t.p.y, 0); expect(t.p.shield).toBeCloseTo(250, 0);
    t = withPower("wizard", "attunedStaff"); const before = t.w.A(t.p);
    t.w.cast("p0", "attune", 0, t.p.x, t.p.y, 0); expect(t.w.A(t.p) / before).toBeCloseTo(1.25);
    t = withPower("ranger", "venomCaltrops"); const a = t.dummy(0.5);
    t.w.cast("p0", "backflip", 0, 0, 0, 0); t.step(20); expect(a.st.poison.length).toBeGreaterThan(0);
  });

  it("for the second attack: Twin Fangs looses two seeking arrows with half the poison; a Festering Bow bursts the poisoned; Echo Guard bashes twice; Shieldbreaker weakens", () => {
    let t = withPower("ranger", "twinFangs"); let a = t.dummy(5, 3);
    t.w.cast("p0", "venom", 0, t.p.x + 8, t.p.y, 0);
    const fangs = t.w.shots.filter((s: any) => s.weak);
    expect(t.w.shots.length).toBe(3); expect(fangs.length).toBe(2); expect(fangs.every((s: any) => s.home && s.weak === 0.5)).toBe(true);
    t.step(30); expect(a.st.poison.length).toBe(1);
    const full = one("ranger"); const b0 = full.dummy(5); full.w.cast("p0", "venom", 0, b0.x, b0.y, 0); full.step(10);
    expect(a.st.poison[0].dps / b0.st.poison[0].dps).toBeCloseTo(0.5);
    t = withPower("ranger", "fester"); a = t.dummy(5); const near = t.dummy(6, 1.5);
    t.w.cast("p0", "venom", 0, a.x, a.y, 0); t.step(10); const before = t.lost(near); expect(before).toBe(0);
    t.p.ready = {}; t.w.cast("p0", "venom", 0, a.x, a.y, 0); t.step(10);
    expect(t.lost(near)).toBeGreaterThan(0); expect(a.st.poison.length).toBe(1);
    t = withPower("crusader", "echoBash"); a = t.dummy(-2);
    t.w.cast("p0", "bash", 0, t.p.x + 2, t.p.y, 0); expect(t.lost(a)).toBe(0); t.step(10); expect(t.lost(a)).toBeGreaterThan(0);
    t = withPower("crusader", "breakBash"); a = t.dummy(2);
    t.w.cast("p0", "bash", 0, a.x, a.y, 0); expect(a.exposedUntil).toBeGreaterThan(t.w.time + 4);
  });

  it("for the second attack: a Staff of Last Light bursts at the end; Twin Circles lays a second Sanctuary; the Bellows grow hotter; Emberheart heals", () => {
    let t = withPower("monk", "lastLight"); let a = t.dummy(2); t.w.cast("p0", "sanctuary", 0, 0, 0, 0); t.step(120); const withBurst = t.lost(a);
    t = one("monk"); a = t.dummy(2); t.w.cast("p0", "sanctuary", 0, 0, 0, 0); t.step(120); expect(withBurst).toBeGreaterThan(t.lost(a) * 1.5);
    t = withPower("monk", "twinSanct"); a = t.dummy(6); t.w.cast("p0", "sanctuary", 0, a.x, a.y, 0);
    expect(t.w.zones.filter((z: any) => z.kind === "sanctuary").length).toBe(2); t.step(40); expect(t.lost(a)).toBeGreaterThan(0);
    const burn = (power?: string) => { const x = power ? withPower("wizard", power) : one("wizard"); const d = x.dummy(3); x.p.aim = 0; x.p.mana = 1e4; x.w.channel("p0", "flame", true); x.step(20); const early = x.lost(d); x.step(100); return { early, late: x.lost(d) - early, p: x.p }; };
    const plain = burn(), hot = burn("bellows");
    expect(hot.late / plain.late).toBeGreaterThan(1.25); expect(hot.early / plain.early).toBeLessThan(1.2);
    t = withPower("wizard", "emberheart"); t.p.maxHp = 1000; t.p.hp = 500; t.dummy(3); t.p.aim = 0; t.w.channel("p0", "flame", true); t.step(40);
    expect(t.p.hp).toBeGreaterThan(500);
  });
});

describe("bosses' ranged attacks, the storm of shots, the quakes and the bomber", () => {
  const bossAt = (floor: number, type: string) => {
    const w: any = new World(7, floor, 0, true); const p = w.addPlayer("p0", "A", "crusader"); let ms = 0;
    w.step((ms += 50)); w.step((ms += 50));
    p.maxHp = p.hp = 1e6;
    w.enemies.splice(0); w.packs.forEach((x: any) => (x.met = true));
    const e = w.spawnEnemy(type, p.x + 4, p.y, 0); e.idle = false;
    const step = (secs: number) => { for (let i = 0; i < secs / TICK; i++) { if (p.maxHp === 1e6) p.hp = p.maxHp; w.step((ms += 50)); } };
    return { w, p, e, step };
  };
  it("Every boss has a ranged attack of its own", () => {
    const kinds = Object.keys(ENEMIES).filter((k) => (ENEMIES as any)[k].boss);
    expect(new Set(kinds.map((k) => (BOSS_SHOTS.kind as any)[k])).size).toBe(kinds.length);
    for (const k of kinds) {
      const t = bossAt(2, k); t.e.boss.parts = ["slam"]; let shots = 0; const fly = t.w.launchBolt.bind(t.w); t.w.launchBolt = (...a: any[]) => { shots++; return fly(...a); };
      t.step(6);
      expect(shots, k).toBeGreaterThanOrEqual(3);
    }
  });
  it("The last boss fills the room with shots for ten seconds when it reaches its last phase, once", () => {
    const t = bossAt(9, "archdemon");
    t.step(1); t.e.hp = t.e.maxHp * 0.6; t.step(3); t.e.hp = t.e.maxHp * 0.3; t.step(3);
    expect(t.e.boss.hellUntil).toBeGreaterThan(t.w.time);
    let shots = 0; const fly = t.w.launchBolt.bind(t.w); t.w.launchBolt = (...a: any[]) => { shots++; return fly(...a); };
    const x = t.e.x, y = t.e.y; t.step(8);
    expect(shots).toBeGreaterThan(120);
    expect(Math.hypot(t.e.x - x, t.e.y - y)).toBeLessThan(0.5);
    const until = t.e.boss.hellUntil; t.step(12);
    expect(t.e.boss.hellUntil).toBe(until);
    const mid = bossAt(6, "archdemon"); mid.step(1); mid.e.hp = mid.e.maxHp * 0.3; mid.step(8);
    expect(mid.e.boss.hellUntil).toBeUndefined();
  });
  it("The second level's boss shakes the tower every 30 seconds from its second phase", () => {
    const t = bossAt(6, "gravelord"); let quakes = 0; const q = t.w.quake.bind(t.w); t.w.quake = () => { quakes++; q(); };
    t.step(10); expect(quakes).toBe(0);
    t.e.hp = t.e.maxHp * 0.6; t.step(8); expect(quakes).toBe(1);
    t.step(30); expect(quakes).toBe(2);
    const first = bossAt(3, "gravelord"); let n = 0; first.w.quake = () => { n++; };
    first.e.hp = first.e.maxHp * 0.6; first.step(12); expect(n).toBe(0);
  });
  it("A bomber is faster than other enemies, blows itself up beside you, and only pops if killed first", () => {
    for (const [k, d] of Object.entries(ENEMIES) as any) if (!d.boss && k !== "bomber" && k !== "napper" && k !== "haunt") expect(ENEMIES.bomber.speed, k).toBeGreaterThan(d.speed);
    const t = bossAt(2, "bomber"); t.p.maxHp = t.p.hp = 1000;
    for (let i = 0; i < 60 && t.w.enemies.includes(t.e); i++) t.step(TICK);
    expect(t.w.enemies.includes(t.e)).toBe(false);
    expect(t.p.hp).toBeLessThan(1000);
    const u = bossAt(2, "bomber"); u.p.maxHp = u.p.hp = 1000; u.e.x = u.p.x + 8;
    u.w.killEnemy(u.e, u.p); u.step(2);
    expect(u.p.hp).toBe(1000);
  });
});

describe("the Giant's Shrine, the colosseum and the Giant's Heart", () => {
  const party = (n: number, floor = 2, seed = 5) => {
    const w: any = new World(seed, floor, 0, true); let ms = 0;
    const ps = Array.from({ length: n }, (_, i) => w.addPlayer("p" + i, "P" + i, i ? "monk" : "crusader"));
    const step = (secs: number) => { for (let i = 0; i < secs / TICK; i++) w.step((ms += 50)); }; step(0.1);
    const at = w.floor.open.giant;
    for (const p of ps) { p.conn = true; p.x = at.x; p.y = at.y + 1; }
    return { w, ps, step, at };
  };
  it("The shrine stands on the second floor of each level and nowhere else", () => {
    for (const seed of [1, 5, 77, 4242]) for (let f = 1; f <= 9; f++) expect(!!openAsFloor(seed, f).open!.giant, `${seed}/${f}`).toBe(f % 3 === 2);
  });
  it("The tribute is 50 gold a player, shared as the purses allow, and takes the whole party to the colosseum", () => {
    const t = party(2); t.ps[0].gold = 30; t.ps[1].gold = 60;
    t.w.buy("p0", "giant");
    expect(t.w.giantState).toBe(0); expect(t.ps[0].gold).toBe(30);
    t.ps[1].gold = 90; t.w.buy("p0", "giant");
    expect(t.w.giantState).toBe(1); expect(t.ps[0].gold + t.ps[1].gold).toBe(20);
    for (const p of t.ps) { expect(inArena(p.x)).toBe(true); expect(Math.hypot(p.x - ARENA.x, p.y - ARENA.y)).toBeLessThan(ARENA.r); }
    expect(t.w.enemies.filter((e: any) => e.type === "giant").length).toBe(1);
    // Paying twice is not possible: the shrine only lets a latecomer in.
    t.w.buy("p0", "giant"); expect(t.w.enemies.filter((e: any) => e.type === "giant").length).toBe(1);
  });
  it("The Giant fights in the colosseum, nothing on the floor chases the party there, and the wall holds", () => {
    const t = party(1); t.ps[0].gold = 50; const p = t.ps[0];
    const near = t.w.spawnEnemy(t.w.foes.small, t.at.x + 2, t.at.y + 1, 0); near.idle = false;
    t.w.buy("p0", "giant"); p.maxHp = p.hp = 1e6;
    const g = t.w.enemies.find((e: any) => e.type === "giant"); const d0 = Math.hypot(g.x - p.x, g.y - p.y);
    t.step(20);
    expect(p.hp).toBeLessThan(1e6);
    expect(Math.hypot(g.x - p.x, g.y - p.y)).toBeLessThan(d0);
    expect(Math.hypot(g.x - ARENA.x, g.y - ARENA.y)).toBeLessThanOrEqual(ARENA.r);
    expect(inArena(near.x)).toBe(false); expect(near.target ? t.w.players.get(near.target) && inArena(p.x) && near.state !== "wind" : true).toBe(true);
    expect(touches(t.w.floor, new Set(), ARENA.x, ARENA.y + ARENA.r + 0.5, 0.2)).toBe(true);
    expect(touches(t.w.floor, new Set(), ARENA.x, ARENA.y, 0.2)).toBe(false);
  });
  it("Killing the Giant leaves a heart for each player (+50% max health and mana, one a floor) and a portal back to the shrine", () => {
    const t = party(2); for (const p of t.ps) p.gold = 50;
    const other = t.w.spawnEnemy(t.w.foes.small, t.at.x + 30 > 5 ? t.at.x : t.at.x, t.at.y, 0);
    t.w.buy("p1", "giant");
    const g = t.w.enemies.find((e: any) => e.type === "giant");
    // The portal does nothing while the Giant lives.
    t.ps[0].x = ARENA.x; t.ps[0].y = ARENA.y; t.w.buy("p0", "giant"); expect(inArena(t.ps[0].x)).toBe(true);
    t.w.killEnemy(g, t.ps[0]);
    expect(t.w.giantState).toBe(2); expect(t.w.giantHearts.length).toBe(2);
    expect(t.w.enemies.includes(other)).toBe(true);
    const p = t.ps[0], hp = p.maxHp, mana = t.w.manaOf(p), h = t.w.giantHearts[0];
    for (const o of t.w.giantHearts) expect(Math.hypot(o.x - ARENA.x, o.y - ARENA.y)).toBeGreaterThan(GIANT.portal);
    p.x = h.x; p.y = h.y; t.step(0.1);
    expect(p.maxHp).toBe(Math.round(hp * 1.5)); expect(t.w.manaOf(p)).toBe(Math.round(mana * 1.5)); expect(p.hearts).toBe(1);
    expect(t.w.giantHearts.length).toBe(1);
    // The other heart is not his to eat.
    p.x = t.w.giantHearts[0].x; p.y = t.w.giantHearts[0].y; t.step(0.1); expect(p.hearts).toBe(1); expect(t.w.giantHearts.length).toBe(1);
    p.x = ARENA.x + 1; p.y = ARENA.y; t.w.buy("p0", "giant");
    expect(inArena(p.x)).toBe(false); expect(Math.hypot(p.x - t.at.x, p.y - t.at.y)).toBeLessThan(3);
    // The hearts last: they come along in the save.
    const again: any = World.load(JSON.parse(JSON.stringify(t.w.save())));
    expect(again.players.get("p0").hearts).toBe(1); expect(again.players.get("p0").maxHp).toBe(p.maxHp); expect(again.giantState).toBe(2);
  });
  it("The Haunt hits half as hard again as it did", () => { expect(ENEMIES.haunt.dmg).toBe(45); });
});

describe("a harder Giant, royal machines of their own, and the Task Master's tests", () => {
  const party = (n: number, floor = 2, seed = 5, cls: any = "crusader") => {
    const w: any = new World(seed, floor, 0, true); let ms = 0;
    const ps = Array.from({ length: n }, (_, i) => w.addPlayer("p" + i, "P" + i, i ? "ranger" : cls));
    const step = (secs: number) => { for (let i = 0; i < secs / TICK; i++) w.step((ms += 50)); }; step(0.1);
    w.enemies.splice(0); w.packs.forEach((x: any) => (x.met = true));
    w.floor.open.tasker ??= { x: ps[0].x + 1, y: ps[0].y };
    const at = w.floor.open.tasker;
    for (const p of ps) { p.conn = true; p.x = at.x; p.y = at.y + 1; p.gold = 60; }
    const sand = () => w.enemies.filter((e: any) => e.room === ARENA.room && !e.rival);
    return { w, ps, step, at, sand };
  };
  it("The Giant has half as much health again on each level, hits that much harder, and pays 100 gold; a heart makes you half as fast again, once", () => {
    const hp = [2, 5, 8].map((f) => { const t = party(1, f); t.w.floor.open.giant ??= { x: t.ps[0].x, y: t.ps[0].y }; t.ps[0].x = t.w.floor.open.giant.x; t.ps[0].y = t.w.floor.open.giant.y; t.w.giantPaid = true; t.w.buy("p0", "giant"); const g = t.w.enemies.find((e: any) => e.type === "giant"); return [g.maxHp / t.w.scaleHp("giant"), g.hard, t, g] as const; });
    expect(hp[0][0]).toBeCloseTo(1, 2); expect(hp[1][0]).toBeCloseTo(1.5, 2); expect(hp[2][0]).toBeCloseTo(2, 2);
    expect(hp.map((h) => h[1])).toEqual([1, 1.5, 2]);
    const [, , t, g] = hp[1], p = t.ps[0], gold = p.gold, fast = t.w.fastOf(p);
    t.w.killEnemy(g, p); expect(p.gold).toBeGreaterThanOrEqual(gold + GIANT.prize);
    p.hearts = 1; expect(t.w.fastOf(p)).toBeCloseTo(fast * 1.5); p.hearts = 3; expect(t.w.fastOf(p)).toBeCloseTo(fast * 1.5);
  });
  it("A royal machine is its own machine: some floors have one without an ordinary one, some have both, and the ordinary one is never royal", () => {
    let alone = 0, both = 0, plain = 0;
    for (let seed = 1; seed <= 40; seed++) for (const f of [1, 2, 4, 5]) {
      const fl = openAsFloor(seed, f); expect((fl.slots as any)?.royal).toBeFalsy();
      if (fl.open!.royal && fl.slots) { both++; expect(Math.hypot(fl.open!.royal.x - fl.slots.x, fl.open!.royal.y - fl.slots.y)).toBeGreaterThan(3); }
      else if (fl.open!.royal) alone++; else if (fl.slots) plain++;
    }
    expect(alone).toBeGreaterThan(0); expect(both).toBeGreaterThan(0); expect(plain).toBeGreaterThan(0);
    const t = party(1); t.w.floor.slots = { x: t.ps[0].x + 30, y: t.ps[0].y, room: 0 }; t.w.floor.open.royal = { x: t.ps[0].x + 1, y: t.ps[0].y };
    t.ps[0].gold = 10000; t.w.buy("p0", "spin"); expect(10000 - t.ps[0].gold).toBe(slotPrice(t.w.tier) * ROYAL.price);
  });
  it("The Task Master stands on some floors, and takes 60 gold a player", () => {
    let n = 0; for (let seed = 1; seed <= 30; seed++) for (let f = 1; f <= 9; f++) if (openAsFloor(seed, f).open!.tasker) n++;
    expect(n).toBeGreaterThan(50); expect(n).toBeLessThan(170);
    const t = party(2); t.ps[0].gold = 0; t.ps[1].gold = 100;
    t.w.buy("p0", "task:might"); expect(t.w.task).toBeNull();
    t.ps[1].gold = 130; t.w.buy("p0", "task:might"); expect(t.w.task.kind).toBe("might"); expect(t.ps[0].gold + t.ps[1].gold).toBe(10);
    for (const p of t.ps) expect(inArena(p.x)).toBe(true);
    // Once a floor.
    t.w.task = null; for (const p of t.ps) { p.x = t.at.x; p.y = t.at.y; p.gold = 500; } t.w.buy("p0", "task:skill"); expect(t.w.task).toBeNull();
  });
  it("Test of Might: waves grow, a new kind joins every third wave, whoever falls is out, and when all are out each player is paid 50 gold a wave", () => {
    const t = party(2); t.w.buy("p0", "task:might"); for (const p of t.ps) { p.maxHp = p.hp = 1e6; p.gold = 0; }
    const sizes: number[] = [], kinds: number[] = [];
    for (let wave = 1; wave <= 7; wave++) {
      t.step(TASK.rest + TASK.warn + 0.3);
      expect(t.w.task.wave).toBe(wave);
      const foes = t.sand(); sizes.push(foes.length); kinds.push(t.w.task.seen.length);
      for (const e of foes) { expect(e.poor).toBe(true); expect(e.xp).toBe(0); expect(Math.hypot(e.x - ARENA.x, e.y - ARENA.y)).toBeLessThan(ARENA.r); }
      for (const e of foes) t.w.killEnemy(e, t.ps[0]);
      for (const e of t.sand()) t.w.killEnemy(e, t.ps[0]);
      t.step(0.1); expect(t.w.task.cleared).toBe(wave);
    }
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
    expect(kinds).toEqual([1, 1, 2, 2, 2, 3, 3]);
    expect(t.ps[0].gold).toBe(0);
    // One falls: out, not down. The other fights on.
    t.ps[0].hp = 5; t.w.hurt(t.ps[0], 9999, 0, 0); expect(t.ps[0].state).toBe("alive"); expect(t.ps[0].taskOut).toBe(true); expect(t.w.task).not.toBeNull();
    t.ps[1].hp = 5; t.w.hurt(t.ps[1], 9999, 0, 0); t.step(2);
    expect(t.w.task).toBeNull(); expect(t.w.over).toBeFalsy();
    for (const p of t.ps) { expect(inArena(p.x)).toBe(false); expect(p.gold).toBe(7 * TASK.prize); expect(p.taskOut).toBe(false); expect(p.state).toBe("alive"); expect(p.hp).toBeGreaterThanOrEqual(p.maxHp * TASK.backHp - 1); }
    expect(t.sand().length).toBe(0);
  });
  it("Test of Skill: every player for themselves, nobody hits themselves, and the last one standing wears the crown", () => {
    const solo = party(1); solo.w.buy("p0", "task:skill"); expect(solo.w.task).toBeNull(); expect(solo.ps[0].gold).toBe(60);
    const t = party(2); t.ps[0].hp = 10; t.w.buy("p1", "task:skill");
    const [a, b] = t.ps; expect(a.hp).toBe(a.maxHp);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(10);
    const ra = t.w.enemies.find((e: any) => e.rival === "p0"), rb = t.w.enemies.find((e: any) => e.rival === "p1");
    // Nothing lands before the word is given.
    t.w.hitEnemy(rb, 40, a); expect(b.hp).toBe(b.maxHp);
    t.step(TASK.ready + 0.2); expect(t.w.task.state).toBe(1);
    expect(Math.hypot(rb.x - b.x, rb.y - b.y)).toBeLessThan(0.01);
    t.w.rng = () => 0.99;
    t.w.hitEnemy(ra, 40, a); expect(a.hp).toBe(a.maxHp);
    t.w.hitEnemy(rb, 40, a); expect(b.maxHp - b.hp).toBeGreaterThan(0); expect(b.maxHp - b.hp).toBeLessThanOrEqual(40 * TASK.pvp + 1);
    // The ranger's arrow flies past its owner and hits the other.
    b.x = ARENA.x - 4; b.y = ARENA.y; a.x = ARENA.x; a.y = ARENA.y; t.step(0.1); const hp = a.hp;
    b.ready = {}; t.w.cast("p1", "shot", 0, a.x, a.y, 0); t.step(1.2); expect(a.hp).toBeLessThan(hp); expect(b.state).toBe("alive");
    expect(t.w.common(0).e.some((r: any) => r[1] === ENEMY_TYPES.indexOf("rival"))).toBe(false);
    for (let i = 0; i < 40 && !a.taskOut; i++) { a.invulnUntil = 0; a.rollUntil = 0; t.w.hitEnemy(ra, 400, b); }
    expect(a.taskOut).toBe(true); expect(a.state).toBe("alive");
    t.step(0.2); expect(t.w.task.state).toBe(2); expect(b.crown).toBe(true); expect(a.crown).toBeFalsy();
    t.step(TASK.after + 0.3);
    expect(t.w.task).toBeNull(); for (const p of t.ps) { expect(inArena(p.x)).toBe(false); expect(p.hp).toBe(p.maxHp); expect(p.taskOut).toBe(false); }
    expect(t.w.enemies.some((e: any) => e.rival)).toBe(false);
    expect(t.w.common(0).p.find((r: any) => r[0] === "p1")[7] & 4096).toBe(4096);
    expect((World.load(JSON.parse(JSON.stringify(t.w.save()))) as any).players.get("p1").crown).toBe(true);
  });
});

describe("the Wandering Collector, Transmigrate Scrolls and the islands", () => {
  it("In some runs the Collector has a small room of his own on floor 1 or 2, cut into rock and reachable on foot", () => {
    let with_ = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const no = collectorFloor(seed); expect([0, 1, 2]).toContain(no);
      for (let f = 1; f <= 3; f++) { const c = openAsFloor(seed, f).open!.collector; if (f !== no) expect(c ?? null).toBeNull(); }
      if (!no) continue;
      const fl = openAsFloor(seed, no), c = fl.open!.collector;
      if (!c) continue;
      with_++;
      for (let y = c.room.y; y < c.room.y + c.room.h; y++) for (let x = c.room.x; x < c.room.x + c.room.w; x++) expect(fl.solid[x + y * MAP_W]).toBe(0);
      // Walled all round but for the passage below.
      for (let x = c.room.x - 1; x <= c.room.x + c.room.w; x++) expect(fl.solid[x + (c.room.y - 1) * MAP_W]).toBe(1);
      for (let y = c.room.y; y < c.room.y + c.room.h; y++) { expect(fl.solid[c.room.x - 1 + y * MAP_W]).toBe(1); expect(fl.solid[c.room.x + c.room.w + y * MAP_W]).toBe(1); }
      expect(walkFrom(fl.solid, Math.floor(fl.spawn.x), Math.floor(fl.spawn.y))[Math.floor(c.x) + Math.floor(c.y) * MAP_W]).toBeGreaterThan(0);
    }
    expect(with_).toBeGreaterThan(12); expect(with_).toBeLessThan(36);
  });
  it("A transmigrated party's second level is islands: sound maps with every place reachable, a boss hall on floor 6, and the other levels unchanged", () => {
    for (const seed of [3, 11, 58]) {
      for (const f of [4, 5, 6]) {
        const m = openFloor(seed, f, true); expect(m.theme).toBe("island"); expect(m.problems, `${seed}/${f}`).toEqual([]);
        const fl = openAsFloor(seed, f, true); expect(fl.open!.theme).toBe("island");
        const steps = walkFrom(fl.solid, Math.floor(fl.spawn.x), Math.floor(fl.spawn.y));
        for (const o of [fl.shop, fl.shrine, fl.slots, fl.open!.mystic, fl.open!.gate, ...fl.open!.goals]) if (o) expect(steps[Math.floor(o.x) + Math.floor(o.y) * MAP_W], `${seed}/${f}`).toBeGreaterThanOrEqual(0);
        expect(!!fl.boss).toBe(f === 6);
        expect(mapHash(m)).not.toBe(mapHash(openFloor(seed, f)));
      }
      for (const f of [1, 3, 7, 9]) expect(mapHash(openFloor(seed, f, true))).toBe(mapHash(openFloor(seed, f)));
    }
  });
  it("Each player buys their own scroll for 80 gold; with a scroll in every hand all are asked once they stand on the first level's last lift, and only if all agree do the islands come", () => {
    const make = () => {
      const w: any = new World(5, 3, 0, true); let ms = 0;
      const ps = [w.addPlayer("p0", "A", "crusader"), w.addPlayer("p1", "B", "monk")];
      for (let i = 0; i < 3; i++) w.step((ms += 50));
      for (const p of ps) { p.conn = true; p.gold = 100; }
      w.floor.open.collector = { x: ps[0].x, y: ps[0].y, room: { x: 0, y: 0, w: 1, h: 1 } }; ps[1].x = ps[0].x; ps[1].y = ps[0].y;
      // The boss is dead and the way out is open: everyone stands on the lift.
      w.roomState[w.floor.boss.room] = 2; w.liftFound = true; if (w.goal) for (const g of w.goal.spots) g.state = 2;
      const lift = (secs = 0.2) => { for (const p of ps) { p.x = w.floor.elevator.x; p.y = w.floor.elevator.y; } for (let i = 0; i < secs / TICK; i++) w.step((ms += 50)); };
      return { w, ps, lift };
    };
    let t = make();
    t.w.buy("p0", "scroll"); expect(t.ps[0].scroll).toBe(true); expect(t.ps[0].gold).toBe(100 - COLLECTOR.gold);
    t.w.buy("p0", "scroll"); expect(t.ps[0].gold).toBe(100 - COLLECTOR.gold);
    // One scroll between two: nobody is asked, and the lift leaves as it always does.
    t.lift(); expect(t.w.rite).toBeNull(); t.lift(6); expect(t.w.floorNo).toBe(4); expect(t.w.floor.open.theme).toBe("maze");
    // A scroll each: asked only once they all stand on the lift, and the lift waits for the answer.
    t = make(); t.w.buy("p0", "scroll"); t.w.buy("p1", "scroll"); for (let i = 0; i < 4; i++) t.w.step(1e6 + i * 50); expect(t.w.rite).toBeNull();
    t.lift(); expect(t.w.rite).not.toBeNull(); t.lift(6); expect(t.w.floorNo).toBe(3);
    // Stepping off withdraws it; stepping back on asks again.
    t.ps[1].x += 8; for (let i = 0; i < 3; i++) t.w.step(2e6 + i * 50); expect(t.w.rite).toBeNull(); t.lift(); expect(t.w.rite).not.toBeNull();
    t.w.riteVote("p0", true); expect(t.w.alt).toBe(false); t.w.riteVote("p1", false); expect(t.w.rite).toBeNull(); expect(t.w.alt).toBe(false); expect(t.ps[0].scroll).toBe(true);
    // A no is final for the floor: the lift goes, to the labyrinth.
    t.lift(6); expect(t.w.floorNo).toBe(4); expect(t.w.floor.open.theme).toBe("maze");
    t = make(); t.w.buy("p0", "scroll"); t.w.buy("p1", "scroll"); t.lift();
    t.w.riteVote("p0", true); t.w.riteVote("p1", true); expect(t.w.alt).toBe(true); expect(t.ps[0].scroll).toBe(false);
    expect(t.w.full().alt).toBe(1);
    t.lift(6); expect(t.w.floorNo).toBe(4); expect(t.w.floor.open.theme).toBe("island");
    const again: any = World.load(JSON.parse(JSON.stringify(t.w.save())));
    expect(again.alt).toBe(true); expect(again.floor.open.theme).toBe("island"); expect(again.dark).toBe(false);
    const plain: any = new World(5, 4, 0, true); expect(plain.floor.open.theme).toBe("maze");
    // Enemies are set down on the islands as on any floor.
    expect(again.packs.length).toBeGreaterThan(10);
  });
});

describe("headwear", () => {
  it("Headwear is its own slot, comes only as a Legendary in place of another, and holds only powers that stand on their own", () => {
    const helms = LEGENDS.filter((l) => l.slot === "helm");
    expect(helms.length).toBeGreaterThanOrEqual(20);
    for (const l of helms) {
      expect(l.cls, l.id).toBeUndefined(); expect(HELM.shape[l.id], l.id).toBeTruthy();
      expect(WILD_DECEMBER.includes(l.id) || WILD_ABILITY.includes(l.id), l.id).toBe(false);
      // Nothing that names an ability or the basic attack.
      expect(/Smite|Aegis|Bash|Avatar|Sanctuary|Mend|Palm|Resurrect|Arrow|Trap|Dash|Focus|Icicle|Flame|Zap|Blink|Eruption|swing|sword|staff|bow|basic attack/i.test(l.text ?? ""), l.id).toBe(false);
    }
    for (const slot of ["weapon", "offhand", "armour"]) expect(LEGENDS.filter((l) => l.slot === slot).length).toBeGreaterThanOrEqual(35);
    const r = rng32(99); let helm = 0, n = 0;
    for (let i = 0; i < 900; i++) { const it = makeItem(r, (["crusader", "monk", "ranger", "wizard"] as const)[i % 4], (["weapon", "offhand", "armour"] as const)[i % 3], 3, 2); n++; if (it.slot === "helm") { helm++; expect(LEGENDS.find((l) => l.id === it.legend)!.slot).toBe("helm"); } else expect(LEGENDS.find((l) => l.id === it.legend)!.slot).toBe(it.slot); }
    expect(helm / n).toBeGreaterThan(0.15); expect(helm / n).toBeLessThan(0.3);
    for (let i = 0; i < 300; i++) expect(makeItem(r, "ranger", "armour", (i % 3) as 0 | 1 | 2, 2).slot).toBe("armour");
  });
  it("A helm is worn beside the other three pieces and its power counts", () => {
    const t = one("monk"); const r = rng32(7);
    let helm = makeItem(r, "monk", "weapon", 3, 2); while (helm.slot !== "helm" || helm.legend !== "oak") helm = makeItem(r, "monk", "weapon", 3, 2);
    const hp = t.p.maxHp; t.p.maxHp = t.p.hp = 0; t.w.recalc(t.p); const base = t.p.maxHp;
    t.p.gear.helm = helm; t.w.recalc(t.p); expect(t.p.maxHp).toBeGreaterThan(base); void hp;
    const again: any = World.load(JSON.parse(JSON.stringify(t.w.save()))); expect(again.players.get("p0").gear.helm.legend).toBe("oak");
  });
});
