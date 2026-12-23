// Tower Raid: the open maps the tower is being rebuilt on. One test per rule a map must keep.
import { describe, expect, it } from "vitest";
// The map maker's own text, read by the test runner, for the last rule below.
// @ts-ignore: a "?raw" import is the test runner's, not TypeScript's.
import mapsSource from "../src/tower/maps.ts?raw";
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
