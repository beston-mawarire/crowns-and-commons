// Tower Raid: the paths of every ability (FORKS), the Mystic, the long quake and the boss's stagger. One test per rule.
import { describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 60000 });
import { ABILITY, SYNERGY, BOSS_STUN, CLASSES, CLASS_IDS, FORKS, FORK, HAP, MYSTIC, World, TICK, howOf, leapOf, manaCost, mysticPrice } from "../src/tower/sim";
import { MAP_W } from "../src/tower/floor";
import { openAsFloor } from "../src/tower/maps";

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
