// Tower Raid, shared rules: open maps. The tower is being rebuilt as three levels of three floors, each floor one
// large map with more than one way through it: caves on Level 1, a labyrinth on Level 2, palace halls on Level 3.
// This file makes those maps from a seed. Like floor.ts it runs the same on the server and in every browser, so it
// uses whole numbers and plain arithmetic only: no sines, no powers, nothing that could differ between machines.
// The game does not play on these maps yet; see docs/OPEN_MAPS.md for the plan.

import { int, mix, rng32, type Rng } from "./rng";
import { MAP_H, MAP_W, type Floor } from "./floor";

/** The three kinds of map, one for each level of the tower. */
/** "island" is the second level as the party finds it after transmigrating: land in open water, in place of the labyrinth. */
export type Theme = "cave" | "maze" | "palace" | "island";
export const THEMES: Theme[] = ["cave", "maze", "palace", "island"];
/** The tower after the rebuild: three floors to a level, nine in all. */
export const FLOORS_PER_LEVEL = 3;
export const OPEN_FLOORS = 9;
/** Every open map is this many tiles wide and tall, about twice the area of the old floors. */
export const OPEN_W = MAP_W;
export const OPEN_H = MAP_H;
/** Nothing is carved this close to the edge of the map. */
const EDGE = 3;

/** A named place on a map: a cave chamber, a room in the labyrinth, a hall of the palace. */
export interface Area { id: number; x: number; y: number; r: number; kind: "start" | "exit" | "hub" | "room"; links: number[] }
/** What the checks measured on a map. */
export interface MapStats {
  /** Steps from the start to the way out by the shortest route, and that as a multiple of the straight line (times 100). */
  pathTiles: number; detour: number;
  /** Floor as a share of the whole map, in percent. */
  open: number;
  /** Ways round: for caves and the labyrinth, how many more links there are than a tree would need. */
  loops: number;
  /** Labyrinth only: corridors that end in a wall. */
  deadEnds: number;
  /** At how many of three points along the shortest route (a quarter, half and three quarters of the way) the route can be blocked and the way out still reached. */
  ways: number;
}
/** One open map. `solid` has a 1 for every wall tile; `path` is the shortest route, as tile numbers from start to exit. */
export interface OpenMap {
  theme: Theme; w: number; h: number; solid: Uint8Array; areas: Area[];
  start: { x: number; y: number }; exit: { x: number; y: number };
  path: number[]; stats: MapStats;
  /** How many tries it took, and anything still wrong with it (nothing, for a map the game may use). */
  attempt: number; problems: string[];
}

const W = OPEN_W, H = OPEN_H;
const at = (x: number, y: number) => x + y * W;
const inside = (x: number, y: number) => x >= EDGE && y >= EDGE && x < W - EDGE && y < H - EDGE;

function carveDisc(g: Uint8Array, cx: number, cy: number, r: number) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r && inside(cx + dx, cy + dy)) g[at(cx + dx, cy + dy)] = 0;
}
/** Open a rectangle, corners included. */
function carveRect(g: Uint8Array, x0: number, y0: number, x1: number, y1: number) {
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) if (inside(x, y)) g[at(x, y)] = 0;
}
function fillRect(g: Uint8Array, x0: number, y0: number, x1: number, y1: number) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x >= 0 && y >= 0 && x < W && y < H) g[at(x, y)] = 1;
}

/** Steps to every floor tile from one tile, moving up, right, down and left (always tried in that order); -1 where it cannot be reached. */
export function walkFrom(g: Uint8Array, sx: number, sy: number): Int32Array {
  const dist = new Int32Array(W * H).fill(-1), queue = new Int32Array(W * H);
  let head = 0, tail = 0;
  if (g[at(sx, sy)]) return dist;
  dist[at(sx, sy)] = 0; queue[tail++] = at(sx, sy);
  while (head < tail) {
    const i = queue[head++], x = i % W, d = dist[i] + 1;
    if (i >= W && !g[i - W] && dist[i - W] < 0) { dist[i - W] = d; queue[tail++] = i - W; }
    if (x < W - 1 && !g[i + 1] && dist[i + 1] < 0) { dist[i + 1] = d; queue[tail++] = i + 1; }
    if (i < W * (H - 1) && !g[i + W] && dist[i + W] < 0) { dist[i + W] = d; queue[tail++] = i + W; }
    if (x > 0 && !g[i - 1] && dist[i - 1] < 0) { dist[i - 1] = d; queue[tail++] = i - 1; }
  }
  return dist;
}

/** Shuffle a list in place with the map's own dice. */
function shuffle<T>(r: Rng, list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) { const j = int(r, 0, i); const t = list[i]; list[i] = list[j]; list[j] = t; }
  return list;
}

// ---------------------------------------------------------------- caves

/** Numbers that shape a cave: chambers on a loose grid, joined by wide winding tunnels, with a few ways round. */
export const CAVE = {
  cols: 5, rows: 4, jitter: 8, keep: [15, 17],
  /** Each chamber is a few overlapping round hollows of this size. */
  blobs: [3, 5], blobR: [6, 10], blobOff: 6,
  /** Tunnels are five tiles wide; the digger heads for its goal this often and wanders the rest of the time. */
  tunnelR: 2, straight: 0.65,
  /** Ways round to add to the tree of tunnels. */
  loops: 6,
  /** How ragged the walls are made before they are smoothed, and how many smoothing passes follow. */
  rough: 0.35, smooth: 3,
};

function makeCave(r: Rng): { g: Uint8Array; areas: Area[]; loops: number } {
  const g = new Uint8Array(W * H).fill(1), safe = new Uint8Array(W * H);
  const C = CAVE, cw = Math.floor((W - 24) / C.cols), ch = Math.floor((H - 24) / C.rows);
  let nodes: { x: number; y: number }[] = [];
  for (let cy = 0; cy < C.rows; cy++) for (let cx = 0; cx < C.cols; cx++) nodes.push({ x: 12 + cx * cw + (cw >> 1) + int(r, -C.jitter, C.jitter), y: 12 + cy * ch + (ch >> 1) + int(r, -C.jitter, C.jitter) });
  const keep = int(r, C.keep[0], C.keep[1]);
  while (nodes.length > keep) nodes.splice(int(r, 0, nodes.length - 1), 1);
  // The way in is the chamber furthest west.
  nodes.sort((a, b) => a.x - b.x || a.y - b.y);
  const n = nodes.length, d2 = (a: number, b: number) => (nodes[a].x - nodes[b].x) * (nodes[a].x - nodes[b].x) + (nodes[a].y - nodes[b].y) * (nodes[a].y - nodes[b].y);
  // A tree that joins every chamber to its nearest neighbours...
  const edges: [number, number][] = [], inTree = [0], deg = new Array(n).fill(0);
  while (inTree.length < n) {
    let best = -1, from = -1, bd = 1e9;
    for (const a of inTree) for (let b = 0; b < n; b++) if (!inTree.includes(b) && d2(a, b) < bd) { bd = d2(a, b); best = b; from = a; }
    edges.push([from, best]); inTree.push(best); deg[from]++; deg[best]++;
  }
  // ...then the shortest tunnels that are not in it, for ways round.
  const spare: [number, number][] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (!edges.some(([p, q]) => (p === a && q === b) || (p === b && q === a))) spare.push([a, b]);
  spare.sort((p, q) => d2(p[0], p[1]) - d2(q[0], q[1]) || p[0] - q[0] || p[1] - q[1]);
  let loops = 0;
  for (const [a, b] of spare) { if (loops >= C.loops) break; if (deg[a] >= 4 || deg[b] >= 4 || r() > 0.6) continue; edges.push([a, b]); deg[a]++; deg[b]++; loops++; }

  for (const p of nodes) {
    for (let i = int(r, C.blobs[0], C.blobs[1]); i > 0; i--) {
      const bx = p.x + int(r, -C.blobOff, C.blobOff), by = p.y + int(r, -C.blobOff, C.blobOff), br = int(r, C.blobR[0], C.blobR[1]);
      carveDisc(g, bx, by, br);
      for (let dy = -br + 2; dy <= br - 2; dy++) for (let dx = -br + 2; dx <= br - 2; dx++) if (dx * dx + dy * dy <= (br - 2) * (br - 2) && inside(bx + dx, by + dy)) safe[at(bx + dx, by + dy)] = 1;
    }
    carveDisc(g, p.x, p.y, 4);
  }
  for (const [a, b] of edges) {
    let x = nodes[a].x, y = nodes[a].y;
    const tx = nodes[b].x, ty = nodes[b].y;
    for (let step = 0; step < 3000 && (Math.abs(tx - x) > 1 || Math.abs(ty - y) > 1); step++) {
      const dx = tx - x, dy = ty - y;
      if (r() < C.straight) { if (r() * (Math.abs(dx) + Math.abs(dy)) < Math.abs(dx)) x += dx > 0 ? 1 : -1; else y += dy > 0 ? 1 : -1; }
      else { const way = int(r, 0, 3); if (way === 0) y--; else if (way === 1) x++; else if (way === 2) y++; else x--; }
      x = Math.max(EDGE + 4, Math.min(W - EDGE - 5, x)); y = Math.max(EDGE + 4, Math.min(H - EDGE - 5, y));
      carveDisc(g, x, y, C.tunnelR);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) safe[at(x + ox, y + oy)] = 1;
    }
  }
  // Ragged edges: some of the rock within two tiles of open floor falls away.
  const before = g.slice();
  for (let y = EDGE; y < H - EDGE; y++) for (let x = EDGE; x < W - EDGE; x++) {
    if (!before[at(x, y)]) continue;
    let near = false;
    for (let oy = -2; oy <= 2 && !near; oy++) for (let ox = -2; ox <= 2; ox++) if (!before[at(x + ox, y + oy)]) { near = true; break; }
    if (near && r() < C.rough) g[at(x, y)] = 0;
  }
  // Smoothed: a tile is rock if five or more of the nine tiles around and under it are rock. What was dug on purpose stays open.
  let cur = g, next = new Uint8Array(W * H);
  for (let pass = 0; pass < C.smooth; pass++) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!inside(x, y)) { next[at(x, y)] = 1; continue; }
      if (safe[at(x, y)]) { next[at(x, y)] = 0; continue; }
      let walls = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) walls += cur[at(x + ox, y + oy)];
      next[at(x, y)] = walls >= 5 ? 1 : 0;
    }
    const swap = cur; cur = next; next = swap;
  }
  const links: number[][] = nodes.map(() => []);
  for (const [a, b] of edges) { links[a].push(b); links[b].push(a); }
  return { g: cur, areas: nodes.map((p, i) => ({ id: i, x: p.x, y: p.y, r: 7, kind: i === 0 ? "start" : "room", links: links[i] })), loops };
}

// ---------------------------------------------------------------- labyrinth

/**
 * Numbers that shape a labyrinth. It is a maze of big squares: each square is a stretch of corridor five tiles wide
 * with three tiles of wall between it and the next. Rooms are set into it first, most dead ends are joined up, and a
 * few walls are knocked through where the walk round would be long.
 */
export const MAZE = {
  cols: 24, rows: 19, pitch: 8, corridor: 5,
  /** Rooms besides the way in, the hub in the middle and the way out. */
  rooms: [5, 7],
  /** How often the maze carries on from where it last dug (long corridors) and not from somewhere else (short branches). */
  newest: 0.5,
  /** The share of dead ends that are joined to a neighbour, making a way round. */
  braid: 0.75,
  /** A wall is knocked through, half the time, where the walk between its two sides is longer than this many squares; no more than `most` of them. */
  shortcut: { far: 14, chance: 0.5, most: 8 },
};
const N = 1, E = 2, S = 4, Wst = 8;
const DIRS: [number, number, number, number][] = [[0, -1, N, S], [1, 0, E, Wst], [0, 1, S, N], [-1, 0, Wst, E]];

function makeMaze(r: Rng): { g: Uint8Array; areas: Area[]; loops: number; deadEnds: number } {
  const M = MAZE, cols = M.cols, rows = M.rows, cells = cols * rows;
  const ox = (W - cols * M.pitch) >> 1, oy = (H - rows * M.pitch) >> 1;
  const room = new Int16Array(cells).fill(-1), link = new Uint8Array(cells);
  const cell = (cx: number, cy: number) => cx + cy * cols;
  const rects: { x0: number; y0: number; x1: number; y1: number; kind: Area["kind"] }[] = [];
  const free = (x0: number, y0: number, x1: number, y1: number) => {
    if (x0 < 0 || y0 < 0 || x1 >= cols || y1 >= rows) return false;
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) if (x >= 0 && y >= 0 && x < cols && y < rows && room[cell(x, y)] >= 0) return false;
    return true;
  };
  const place = (x0: number, y0: number, x1: number, y1: number, kind: Area["kind"]) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) room[cell(x, y)] = rects.length;
    rects.push({ x0, y0, x1, y1, kind });
  };
  const sy = int(r, 5, rows - 7), ey = int(r, 2, rows - 5);
  place(0, sy, 1, sy + 1, "start");
  place((cols >> 1) - 1, (rows >> 1) - 1, (cols >> 1) + 1, (rows >> 1) + 1, "hub");
  place(cols - 3, ey, cols - 1, ey + 2, "exit");
  const want = 3 + int(r, M.rooms[0], M.rooms[1]);
  for (let tries = 0; tries < 200 && rects.length < want; tries++) {
    const w = int(r, 2, 3), h = int(r, 2, 3), x0 = int(r, 1, cols - w - 1), y0 = int(r, 1, rows - h - 1);
    if (free(x0, y0, x0 + w - 1, y0 + h - 1)) place(x0, y0, x0 + w - 1, y0 + h - 1, "room");
  }
  const join = (a: number, b: number, bit: number, back: number) => { link[a] |= bit; link[b] |= back; };
  // Inside a room every square is open to the next.
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const a = cell(cx, cy);
    if (room[a] < 0) continue;
    if (cx + 1 < cols && room[cell(cx + 1, cy)] === room[a]) join(a, cell(cx + 1, cy), E, Wst);
    if (cy + 1 < rows && room[cell(cx, cy + 1)] === room[a]) join(a, cell(cx, cy + 1), S, N);
  }
  // The maze, dug through every square that is not a room.
  const seen = new Uint8Array(cells);
  for (let first = 0; first < cells; first++) {
    if (seen[first] || room[first] >= 0) continue;
    const live = [first];
    seen[first] = 1;
    while (live.length) {
      const pick = r() < M.newest ? live.length - 1 : int(r, 0, live.length - 1), a = live[pick], cx = a % cols, cy = (a - cx) / cols;
      const ways = DIRS.filter(([dx, dy]) => { const nx = cx + dx, ny = cy + dy; return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[cell(nx, ny)] && room[cell(nx, ny)] < 0; });
      if (!ways.length) { live.splice(pick, 1); continue; }
      const [dx, dy, bit, back] = ways[int(r, 0, ways.length - 1)], b = cell(cx + dx, cy + dy);
      join(a, b, bit, back); seen[b] = 1; live.push(b);
    }
  }
  // Every wall between two squares that could be opened: used for doorways, for joining the pieces, and for shortcuts.
  const walls: [number, number, number, number][] = [];
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    if (cx + 1 < cols) walls.push([cell(cx, cy), cell(cx + 1, cy), E, Wst]);
    if (cy + 1 < rows) walls.push([cell(cx, cy), cell(cx, cy + 1), S, N]);
  }
  shuffle(r, walls);
  // Doorways: two or three into each room, four into the hub.
  rects.forEach((rc, id) => {
    const doors = walls.filter(([a, b]) => (room[a] === id) !== (room[b] === id));
    for (let i = 0, made = 0; i < doors.length && made < (rc.kind === "hub" ? 4 : rc.kind === "room" ? int(r, 2, 3) : 2); i++) { const [a, b, bit, back] = doors[i]; if (!(link[a] & bit)) { join(a, b, bit, back); made++; } }
  });
  // Whatever is still cut off is joined on.
  const group = new Int32Array(cells);
  const regroup = () => {
    group.fill(-1);
    let count = 0;
    for (let s0 = 0; s0 < cells; s0++) {
      if (group[s0] >= 0) continue;
      const stack = [s0];
      group[s0] = count;
      while (stack.length) { const a = stack.pop()!, cx = a % cols, cy = (a - cx) / cols; for (const [dx, dy, bit] of DIRS) if (link[a] & bit) { const b = cell(cx + dx, cy + dy); if (group[b] < 0) { group[b] = count; stack.push(b); } } }
      count++;
    }
    return count;
  };
  while (regroup() > 1) { const w = walls.find(([a, b]) => group[a] !== group[b])!; join(w[0], w[1], w[2], w[3]); }
  // Braiding: most dead ends are opened into a neighbour, a dead-end neighbour for choice.
  const degree = (a: number) => ((link[a] & N) ? 1 : 0) + ((link[a] & E) ? 1 : 0) + ((link[a] & S) ? 1 : 0) + ((link[a] & Wst) ? 1 : 0);
  for (let a = 0; a < cells; a++) {
    if (room[a] >= 0 || degree(a) !== 1 || r() >= M.braid) continue;
    const cx = a % cols, cy = (a - cx) / cols;
    const shut = DIRS.filter(([dx, dy, bit]) => { const nx = cx + dx, ny = cy + dy; return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !(link[a] & bit); });
    if (!shut.length) continue;
    const ends = shut.filter(([dx, dy]) => degree(cell(cx + dx, cy + dy)) === 1), from = ends.length ? ends : shut;
    const [dx, dy, bit, back] = from[int(r, 0, from.length - 1)];
    join(a, cell(cx + dx, cy + dy), bit, back);
  }
  // Shortcuts: a wall comes down where the two sides are a long walk apart.
  const steps = new Int32Array(cells);
  const walk = (from: number, to: number) => {
    steps.fill(-1); steps[from] = 0;
    const queue = [from];
    for (let head = 0; head < queue.length; head++) { const a = queue[head], cx = a % cols, cy = (a - cx) / cols; if (a === to) return steps[a]; for (const [dx, dy, bit] of DIRS) if (link[a] & bit) { const b = cell(cx + dx, cy + dy); if (steps[b] < 0) { steps[b] = steps[a] + 1; queue.push(b); } } }
    return 1e9;
  };
  let cut = 0;
  for (const [a, b, bit, back] of walls) {
    if (cut >= M.shortcut.most) break;
    if (link[a] & bit || room[a] >= 0 || room[b] >= 0) continue;
    if (walk(a, b) > M.shortcut.far && r() < M.shortcut.chance) { join(a, b, bit, back); cut++; }
  }
  // Counted with each room as one place: how many links more than a tree, and how many corridors end in a wall.
  let places = rects.length, joins = 0, deadEnds = 0;
  for (let a = 0; a < cells; a++) { if (room[a] < 0) { places++; if (degree(a) === 1) deadEnds++; } }
  for (const [a, b, bit] of walls) if (link[a] & bit && (room[a] < 0 || room[a] !== room[b])) joins++;

  // Drawn: each square a block of floor, each link a gap in the wall between two blocks, each room one open space.
  const g = new Uint8Array(W * H).fill(1);
  const fx = (cx: number) => ox + cx * M.pitch + 1, fy = (cy: number) => oy + cy * M.pitch + 1, far = M.corridor - 1;
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const a = cell(cx, cy);
    carveRect(g, fx(cx), fy(cy), fx(cx) + far, fy(cy) + far);
    if (link[a] & E) carveRect(g, fx(cx) + far, fy(cy), fx(cx + 1), fy(cy) + far);
    if (link[a] & S) carveRect(g, fx(cx), fy(cy) + far, fx(cx) + far, fy(cy + 1));
  }
  const areas: Area[] = rects.map((rc, id) => {
    carveRect(g, fx(rc.x0), fy(rc.y0), fx(rc.x1) + far, fy(rc.y1) + far);
    const x = (fx(rc.x0) + fx(rc.x1) + far) >> 1, y = (fy(rc.y0) + fy(rc.y1) + far) >> 1;
    // The hub is marked by four pillars, so it can be told from any other room at a glance.
    if (rc.kind === "hub") for (const [px, py] of [[-5, -5], [4, -5], [-5, 4], [4, 4]]) fillRect(g, x + px, y + py, x + px + 1, y + py + 1);
    return { id, x, y, r: Math.min(fx(rc.x1) + far - fx(rc.x0), fy(rc.y1) + far - fy(rc.y0)) >> 1, kind: rc.kind, links: [] };
  });
  return { g, areas, loops: joins - places + 1, deadEnds };
}

// ---------------------------------------------------------------- palace

/**
 * Numbers that shape a palace. A long pillared hall (the nave) runs from the gate in the west to the throne room in
 * the east. Cross-halls cut it, a walk runs all the way round the outside, and the blocks between are split into rooms.
 */
export const PALACE = {
  nave: { y0: 74, y1: 86, x0: 24, x1: 154 },
  gate: { x0: 6, y0: 70, x1: 24, y1: 90 },
  throne: { x0: 160, y0: 68, x1: 190, y1: 92 },
  /** Where the four cross-halls stand (each seven wide and moved a little by the dice), and the top and bottom of the walk round. */
  cross: [30, 70, 110, 146], crossJitter: 3, crossHalf: 3, north: 12, south: 148, walk: 5,
  /** Rooms are no smaller than this each way; walls between them are two thick; doorways are three to five wide. */
  roomMin: 11, wall: 2, door: [3, 5],
  /** How often the south wing is the mirror of the north. */
  mirror: 0.7,
  /** A doorway is cut in a wall that faces a hall or another room this often (and always in at least two). */
  doorChance: 0.75,
  pillarEvery: 6,
};
interface Rect { x0: number; y0: number; x1: number; y1: number }

function makePalace(r: Rng): { g: Uint8Array; areas: Area[] } {
  const P = PALACE, g = new Uint8Array(W * H).fill(1);
  const cross = P.cross.map((x, i) => (i === P.cross.length - 1 ? x : x + int(r, -P.crossJitter, P.crossJitter)));
  carveRect(g, P.gate.x0, P.gate.y0, P.gate.x1, P.gate.y1);
  carveRect(g, P.nave.x0, P.nave.y0, P.nave.x1, P.nave.y1);
  carveRect(g, P.throne.x0, P.throne.y0, P.throne.x1, P.throne.y1);
  carveRect(g, P.nave.x1, 78, P.throne.x0, 82);
  for (const x of cross) carveRect(g, x - P.crossHalf, P.north, x + P.crossHalf, P.south);
  carveRect(g, cross[0] - P.crossHalf, P.north, cross[3] + P.crossHalf, P.north + P.walk - 1);
  carveRect(g, cross[0] - P.crossHalf, P.south - P.walk + 1, cross[3] + P.crossHalf, P.south);

  // The blocks between the halls, split into rooms.
  const split = (rc: Rect, out: Rect[]) => {
    const w = rc.x1 - rc.x0 + 1, h = rc.y1 - rc.y0 + 1, need = 2 * P.roomMin + P.wall;
    const wide = w >= need, tall = h >= need;
    if ((!wide && !tall) || (w * h < 600 && r() < 0.3)) return void out.push(rc);
    if (wide && (!tall || w >= h)) { const cutAt = rc.x0 + int(r, P.roomMin, w - P.roomMin - P.wall); split({ ...rc, x1: cutAt - 1 }, out); split({ ...rc, x0: cutAt + P.wall }, out); }
    else { const cutAt = rc.y0 + int(r, P.roomMin, h - P.roomMin - P.wall); split({ ...rc, y1: cutAt - 1 }, out); split({ ...rc, y0: cutAt + P.wall }, out); }
  };
  const northTop = P.north + P.walk + P.wall, northFoot = P.nave.y0 - 1 - P.wall;
  const north: Rect[] = [];
  for (let i = 0; i + 1 < cross.length; i++) split({ x0: cross[i] + P.crossHalf + 1 + P.wall, y0: northTop, x1: cross[i + 1] - P.crossHalf - 1 - P.wall, y1: northFoot }, north);
  let south: Rect[] = [];
  const flip = (rc: Rect): Rect => ({ x0: rc.x0, x1: rc.x1, y0: H - rc.y1, y1: H - rc.y0 });
  if (r() < P.mirror) south = north.map(flip);
  else for (let i = 0; i + 1 < cross.length; i++) split(flip({ x0: cross[i] + P.crossHalf + 1 + P.wall, y0: northTop, x1: cross[i + 1] - P.crossHalf - 1 - P.wall, y1: northFoot }), south);
  const rooms = [...north, ...south];
  for (const rc of rooms) carveRect(g, rc.x0, rc.y0, rc.x1, rc.y1);

  // Doorways: wherever a wall of a room has a hall or another room on its far side.
  for (const rc of rooms) {
    const sides: { run: [number, number][]; cut: (c: number, half: number) => void }[] = [];
    const scan = (from: number, to: number, open: (c: number) => boolean, cut: (c: number, half: number) => void) => {
      const run: [number, number][] = [];
      let start = -1;
      for (let c = from; c <= to + 1; c++) { const ok = c <= to && open(c); if (ok && start < 0) start = c; if (!ok && start >= 0) { if (c - start >= P.door[1]) run.push([start, c - 1]); start = -1; } }
      if (run.length) sides.push({ run, cut });
    };
    const beyond = P.wall + 1;
    scan(rc.x0, rc.x1, (x) => !g[at(x, rc.y0 - beyond)], (x, half) => carveRect(g, x - half, rc.y0 - P.wall, x + half, rc.y0 - 1));
    scan(rc.x0, rc.x1, (x) => !g[at(x, rc.y1 + beyond)], (x, half) => carveRect(g, x - half, rc.y1 + 1, x + half, rc.y1 + P.wall));
    scan(rc.y0, rc.y1, (y) => !g[at(rc.x0 - beyond, y)], (y, half) => carveRect(g, rc.x0 - P.wall, y - half, rc.x0 - 1, y + half));
    scan(rc.y0, rc.y1, (y) => !g[at(rc.x1 + beyond, y)], (y, half) => carveRect(g, rc.x1 + 1, y - half, rc.x1 + P.wall, y + half));
    shuffle(r, sides);
    sides.forEach((side, i) => {
      if (i >= 2 && r() >= P.doorChance) return;
      const [a, b] = side.run[int(r, 0, side.run.length - 1)], half = int(r, 1, 2);
      side.cut(int(r, a + half, b - half), half);
    });
  }
  // Pillars: two rows down the nave (left clear where a cross-hall passes), four in each big room and eight before the throne.
  const pillar = (x: number, y: number) => fillRect(g, x, y, x + 1, y + 1);
  for (let x = P.nave.x0 + 6; x < P.nave.x1 - 2; x += P.pillarEvery) if (!cross.some((c) => Math.abs(x - c) <= P.crossHalf + 2)) { pillar(x, P.nave.y0 + 3); pillar(x, P.nave.y1 - 4); }
  for (const rc of rooms) if (rc.x1 - rc.x0 >= 14 && rc.y1 - rc.y0 >= 13) for (const [qx, qy] of [[1, 1], [3, 1], [1, 3], [3, 3]]) pillar(rc.x0 + (((rc.x1 - rc.x0) * qx) >> 2), rc.y0 + (((rc.y1 - rc.y0) * qy) >> 2));
  for (let x = P.throne.x0 + 5; x <= P.throne.x1 - 8; x += 6) { pillar(x, P.throne.y0 + 3); pillar(x, P.throne.y1 - 4); }

  const mid = (rc: Rect) => ({ x: (rc.x0 + rc.x1) >> 1, y: (rc.y0 + rc.y1) >> 1, r: Math.min(rc.x1 - rc.x0, rc.y1 - rc.y0) >> 1 });
  const areas: Area[] = [{ id: 0, ...mid(P.gate), kind: "start", links: [] }, { id: 1, ...mid(P.throne), kind: "exit", links: [] }];
  for (const x of cross.slice(1, 3)) areas.push({ id: areas.length, x, y: (P.nave.y0 + P.nave.y1) >> 1, r: 6, kind: "hub", links: [] });
  for (const rc of rooms) areas.push({ id: areas.length, ...mid(rc), kind: "room", links: [] });
  return { g, areas };
}

// ---------------------------------------------------------------- finishing and checking

/** The limits a map must be inside before the game may use it. */
export const MAP_RULES = { path: { cave: [190, 520], maze: [190, 520], palace: [150, 400], island: [190, 520] } as Record<Theme, number[]>, detour: 260, open: [16, 64], ways: 1, tries: 8 };

/** Make one open map of a kind from a seed. The same seed and kind always give the same map, on any machine. */
export function makeOpenMap(seed: number, theme: Theme): OpenMap {
  let last: OpenMap | null = null;
  for (let attempt = 0; attempt < MAP_RULES.tries; attempt++) {
    const r = rng32(mix(seed, 20261223, THEMES.indexOf(theme), attempt));
    // Islands are shaped as caves are: round chambers and winding ways between them, with water where a cave has rock.
    const cavey = theme === "cave" || theme === "island";
    const made = cavey ? makeCave(r) : theme === "maze" ? makeMaze(r) : makePalace(r);
    const g = made.g, areas = made.areas;
    const startArea = areas.find((a) => a.kind === "start")!;
    // Nothing narrower than three tiles: every floor tile must lie in some three-by-three square of floor.
    const cover = new Uint8Array(W * H);
    for (let y = EDGE; y < H - EDGE - 2; y++) for (let x = EDGE; x < W - EDGE - 2; x++) {
      let clear = true;
      for (let oy = 0; oy < 3 && clear; oy++) for (let ox = 0; ox < 3; ox++) if (g[at(x + ox, y + oy)]) { clear = false; break; }
      if (clear) for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) cover[at(x + ox, y + oy)] = 1;
    }
    // (The tight spots are found first and opened afterwards, so that opening one cannot make another.)
    const tight: number[] = [];
    for (let y = EDGE; y < H - EDGE; y++) for (let x = EDGE; x < W - EDGE; x++) if (!g[at(x, y)] && !cover[at(x, y)]) tight.push(at(x, y));
    if (cavey) for (const i of tight) carveRect(g, (i % W) - 1, ((i - (i % W)) / W) - 1, (i % W) + 1, ((i - (i % W)) / W) + 1);
    const pinches = cavey ? 0 : tight.length;
    // What cannot be reached from the way in is filled with rock.
    let dist = walkFrom(g, startArea.x, startArea.y);
    let floor = 0;
    for (let i = 0; i < W * H; i++) { if (!g[i] && dist[i] < 0) g[i] = 1; if (!g[i]) floor++; }
    // Caves: the way out is the chamber furthest from the way in by foot.
    if (cavey) { let far = startArea; for (const a of areas) if (dist[at(a.x, a.y)] > dist[at(far.x, far.y)]) far = a; far.kind = "exit"; }
    const exitArea = areas.find((a) => a.kind === "exit") ?? startArea;
    const path: number[] = [];
    if (dist[at(exitArea.x, exitArea.y)] > 0) {
      let i = at(exitArea.x, exitArea.y);
      path.push(i);
      while (dist[i] > 0) { const d = dist[i] - 1; i = dist[i - W] === d ? i - W : dist[i + 1] === d ? i + 1 : dist[i + W] === d ? i + W : i - 1; path.push(i); }
      path.reverse();
    }
    // Is there another way? Block the shortest route at three points in turn and see whether the way out can still be reached.
    let ways = 0;
    for (const share of [1, 2, 3]) {
      if (path.length < 40) break;
      const mid = path[(path.length * share) >> 2], test = g.slice();
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const x = (mid % W) + dx, y = ((mid - (mid % W)) / W) + dy; if (x >= 0 && y >= 0 && x < W && y < H && dx * dx + dy * dy <= 40) test[at(x, y)] = 1; }
      if (walkFrom(test, startArea.x, startArea.y)[at(exitArea.x, exitArea.y)] > 0) ways++;
    }
    const dx = exitArea.x - startArea.x, dy = exitArea.y - startArea.y, straight = Math.max(1, Math.round(Math.sqrt(dx * dx + dy * dy)));
    const stats: MapStats = { pathTiles: Math.max(0, path.length - 1), detour: Math.round((100 * Math.max(0, path.length - 1)) / straight), open: Math.round((100 * floor) / (W * H)), loops: (made as { loops?: number }).loops ?? 0, deadEnds: (made as { deadEnds?: number }).deadEnds ?? 0, ways };
    const problems: string[] = [];
    if (!path.length) problems.push("the way out cannot be reached");
    if (stats.pathTiles < MAP_RULES.path[theme][0] || stats.pathTiles > MAP_RULES.path[theme][1]) problems.push(`the shortest route is ${stats.pathTiles} steps`);
    if (stats.detour > MAP_RULES.detour) problems.push(`the route winds ${stats.detour}% of the straight line`);
    if (stats.open < MAP_RULES.open[0] || stats.open > MAP_RULES.open[1]) problems.push(`${stats.open}% of the map is floor`);
    if (stats.ways < MAP_RULES.ways) problems.push("there is only one way through");
    if (pinches) problems.push(`${pinches} tiles of floor are in a gap narrower than three`);
    for (const a of areas) if (dist[at(a.x, a.y)] < 0 && a.kind !== "room") problems.push(`the ${a.kind} is cut off`);
    last = { theme, w: W, h: H, solid: g, areas: areas.filter((a) => dist[at(a.x, a.y)] >= 0), start: { x: startArea.x, y: startArea.y }, exit: { x: exitArea.x, y: exitArea.y }, path, stats, attempt, problems };
    if (!problems.length) return last;
  }
  return last!;
}

/** Which kind of map a floor of the rebuilt tower has: floors 1 to 3 are caves, 4 to 6 the labyrinth, 7 to 9 the palace. */
export const themeOfFloor = (floorNo: number): Theme => THEMES[Math.min(2, Math.floor((floorNo - 1) / FLOORS_PER_LEVEL))];
/** The open map for a floor of a tower. */
/** Has a transmigrated party this floor as islands? Only the second level changes. */
export const isIslandFloor = (floorNo: number, alt: boolean) => alt && themeOfFloor(floorNo) === "maze";
export const openFloor = (seed: number, floorNo: number, alt = false): OpenMap => makeOpenMap(mix(seed, 9000 + floorNo), isIslandFloor(floorNo, alt) ? "island" : themeOfFloor(floorNo));
/**
 * The Wandering Collector: in `chance` of runs he is on one of the first level's floors before its boss floor (the seed
 * says which). His room is `w` by `h` tiles inside, cut into solid rock with walls `wall` thick, and joined to the map by
 * a passage three tiles wide and at most `reach` long. He sells Transmigrate Scrolls (COLLECTOR in sim.ts).
 */
export const COLLECTOR_ROOM = { chance: 0.65, w: 7, h: 5, wall: 2, reach: 5, fromStart: 30 };
/** The floor of a run that has the Collector, or 0 for none. */
export function collectorFloor(seed: number): number {
  const d = rng32(mix(seed, 2772, 41));
  return d() < COLLECTOR_ROOM.chance ? 1 + int(d, 0, FLOORS_PER_LEVEL - 2) : 0;
}
/** Cut the Collector's room out of rock beside the map. Null when no rock fits (then the run has no Collector). */
function carveCollector(g: Uint8Array, seed: number, floorNo: number, start: { x: number; y: number }) {
  const C = COLLECTOR_ROOM, d = rng32(mix(seed, 2772, floorNo)), reach0 = walkFrom(g, start.x, start.y);
  const spots: { x: number; y: number; len: number }[] = [];
  for (let y = C.wall + 2; y + C.h + C.reach + 2 < H; y++) for (let x = C.wall + 2; x + C.w + C.wall + 2 < W; x++) {
    let rock = true;
    for (let oy = -C.wall; oy < C.h + 2 && rock; oy++) for (let ox = -C.wall; ox < C.w + C.wall; ox++) if (!g[at(x + ox, y + oy)]) { rock = false; break; }
    if (!rock) continue;
    // The passage runs down from the middle of the room's lower wall until it meets floor three tiles wide.
    const mx = x + (C.w >> 1);
    for (let len = 2; len <= C.reach; len++) {
      const yy = y + C.h + len;
      const open = !g[at(mx - 1, yy)] && !g[at(mx, yy)] && !g[at(mx + 1, yy)];
      if (!open) { if (!g[at(mx - 1, yy)] || !g[at(mx, yy)] || !g[at(mx + 1, yy)]) break; continue; }
      if (reach0[at(mx, yy)] >= C.fromStart) spots.push({ x, y, len });
      break;
    }
  }
  if (!spots.length) return null;
  const sp = spots[int(d, 0, spots.length - 1)], mx = sp.x + (C.w >> 1);
  for (let oy = 0; oy < C.h; oy++) for (let ox = 0; ox < C.w; ox++) g[at(sp.x + ox, sp.y + oy)] = 0;
  for (let n = 0; n < sp.len; n++) for (let k = -1; k <= 1; k++) g[at(mx + k, sp.y + C.h + n)] = 0;
  return { x: mx + 0.5, y: sp.y + 1.5, room: { x: sp.x, y: sp.y, w: C.w, h: C.h } };
}
/** A fingerprint of a map's walls, so that a server and a browser can check they built the same one. */
export function mapHash(m: OpenMap): number {
  let h = 2166136261;
  for (let i = 0; i < m.solid.length; i++) h = Math.imul(h ^ m.solid[i], 16777619);
  return h >>> 0;
}

/**
 * An open map dressed as a floor the game can play on: one room that is the whole map, no doors, the players'
 * starting place at the way in and the lift at the way out.
 */
/** The boss's hall on the last floor of each level: its size inside, the rock kept around it, and how far its door tunnel may run. */
/** Straight-line distance. The square root is exact to the last bit everywhere, which Math.hypot need not be. */
const far = (dx: number, dy: number) => Math.sqrt(dx * dx + dy * dy);

/** `near`: how far from the way out it may stand. `cut`: how many floor tiles building it may leave stranded (they are filled in). */
export const ARENA = { w: 28, h: 20, rock: 2, tunnel: 30, near: 70, fromStart: 45, cut: 400 };
/** How far the special places of a floor keep from the way in, the way out and each other. */
export const PLACES = { tasker: 0.4, royal: 0.3, fromStart: 22, fromExit: 14, apart: 16, shrine: 0.6, slots: 0.4, vault: 0.5, event: 0.65, quest: 0.6, well: 0.3, corner: 24, cornerReach: 55, vein: 0.5, pools: 0.3, merchant: 0.5 };
/** Is this the last floor of its level, where the boss waits? */
export const isBossFloor = (floorNo: number) => floorNo % FLOORS_PER_LEVEL === 0;

/**
 * Cut the boss's hall out of solid rock as near the way out as it fits, and join it to the map by a short tunnel with a
 * door. Returns null when no rock is free (the checks in the tests make sure that does not happen).
 */
function carveArena(g: Uint8Array, exit: { x: number; y: number }, start: { x: number; y: number }) {
  const { w, h, rock, tunnel } = ARENA;
  type Spot = { ax: number; ay: number; side: number; len: number; score: number; lost: number };
  const spots: Spot[] = [];
  for (let ay = rock + 1; ay + h + rock < H - 1; ay += 2) for (let ax = rock + 1; ax + w + rock < W - 1; ax += 2) {
    const cx = ax + w / 2, cy = ay + h / 2;
    if (Math.abs(cx - exit.x) + Math.abs(cy - exit.y) > ARENA.near || far(cx - start.x, cy - start.y) < ARENA.fromStart) continue;
    // Solid rock is best. Where there is none, the hall is built over part of the map: the less of it, the better.
    let lost = 0;
    for (let y = ay - rock; y < ay + h + rock; y++) for (let x = ax - rock; x < ax + w + rock; x++) if (!g[at(x, y)]) lost++;
    // A door in the middle of each side; the tunnel runs straight out until it meets open floor three tiles wide.
    for (let side = 0; side < 4; side++) {
      const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
      const mx = side === 1 ? ax + w : side === 3 ? ax - 1 : Math.floor(cx), my = side === 0 ? ay - 1 : side === 2 ? ay + h : Math.floor(cy);
      for (let len = rock; len <= tunnel; len++) {
        const x = mx + dx * len, y = my + dy * len;
        if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) break;
        let open = true;
        for (let k = -1; k <= 1; k++) if (g[at(x + (dx ? 0 : k), y + (dy ? 0 : k))]) open = false;
        if (!open) continue;
        spots.push({ ax, ay, side, len, lost, score: lost * 0.5 + Math.abs(x - exit.x) + Math.abs(y - exit.y) + len });
        break;
      }
    }
  }
  spots.sort((a, b) => a.score - b.score || a.ay - b.ay || a.ax - b.ax || a.side - b.side);
  let best: Spot | null = null;
  for (const sp of spots.slice(0, 60)) {
    if (!sp.lost) { best = sp; break; }
    // Built over the map: the rest of the map must still hang together, and the tunnel must still reach it.
    const trial = Uint8Array.from(g);
    for (let y = sp.ay - rock; y < sp.ay + h + rock; y++) for (let x = sp.ax - rock; x < sp.ax + w + rock; x++) trial[at(x, y)] = 1;
    const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][sp.side];
    const mx = sp.side === 1 ? sp.ax + w : sp.side === 3 ? sp.ax - 1 : Math.floor(sp.ax + w / 2), my = sp.side === 0 ? sp.ay - 1 : sp.side === 2 ? sp.ay + h : Math.floor(sp.ay + h / 2);
    const reach = walkFrom(trial, start.x, start.y);
    if (reach[at(mx + dx * sp.len, my + dy * sp.len)] < 0) continue;
    let cut = 0;
    for (let i = 0; i < W * H; i++) if (!trial[i] && reach[i] < 0) cut++;
    if (cut > ARENA.cut) continue;
    // Small pockets left with no way in are closed up.
    for (let i = 0; i < W * H; i++) g[i] = trial[i] || reach[i] < 0 ? 1 : 0;
    best = sp;
    break;
  }
  if (!best) return null;
  const { ax, ay, side, len } = best;
  const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
  const mx = side === 1 ? ax + w : side === 3 ? ax - 1 : Math.floor(ax + w / 2), my = side === 0 ? ay - 1 : side === 2 ? ay + h : Math.floor(ay + h / 2);
  for (let y = ay; y < ay + h; y++) for (let x = ax; x < ax + w; x++) g[at(x, y)] = 0;
  const doorTiles: number[] = [];
  for (let n = 0; n < len; n++) for (let k = -1; k <= 1; k++) {
    const i = at(mx + dx * n + (dx ? 0 : k), my + dy * n + (dy ? 0 : k));
    g[i] = 0;
    if (n === 0) doorTiles.push(i);
  }
  return {
    x: ax, y: ay, w, h, doorTiles,
    /** Just inside the door, and just outside the tunnel's far end. */
    inside: { x: mx - dx * 2 + 0.5, y: my - dy * 2 + 0.5 }, outside: { x: mx + dx * (len + 1) + 0.5, y: my + dy * (len + 1) + 0.5 },
    /** The far side of the hall from the door: where the lift and the boss chest stand once the boss is dead. */
    back: { x: ax + w / 2 - dx * (w / 2 - 4) * Math.abs(dx), y: ay + h / 2 - dy * (h / 2 - 4) * Math.abs(dy) },
  };
}

/**
 * An open map as the game's floor: one "room" covering the whole map, with the shop, shrine, slot machine and the
 * floor's three goal places set down in it. On the last floor of a level the boss's hall is a second room behind a door,
 * with the lift and the boss chests inside.
 */
export function openAsFloor(seed: number, floorNo: number, alt = false): Floor {
  const m = openFloor(seed, floorNo, alt), tiles = m.w * m.h;
  const solid = Uint8Array.from(m.solid);
  // The boss's hall goes in first, so nothing else is set down where it will stand.
  const bossFloor = isBossFloor(floorNo);
  const hall = bossFloor ? carveArena(solid, m.exit, m.start) : null;
  // The Collector's room is cut next: a pocket in the rock, so the rest of the map is as it would be without him.
  const collector = collectorFloor(seed) === floorNo ? carveCollector(solid, seed, floorNo, m.start) : null;
  const r = rng32(mix(seed, 4545, floorNo));
  const spawn = { x: m.start.x + 0.5, y: m.start.y + 0.5 };
  const steps = walkFrom(solid, m.start.x, m.start.y);
  // Somewhere to put things: the map's named places, and open ground picked at random.
  const pool: { x: number; y: number }[] = m.areas.filter((a) => a.kind !== "start" && a.kind !== "exit").map((a) => ({ x: a.x, y: a.y }));
  for (let tries = 0; tries < 4000 && pool.length < 90; tries++) {
    const x = int(r, 5, m.w - 6), y = int(r, 5, m.h - 6);
    let clear = true;
    for (let oy = -2; oy <= 2 && clear; oy++) for (let ox = -2; ox <= 2; ox++) if (solid[x + ox + (y + oy) * m.w]) { clear = false; break; }
    if (clear) pool.push({ x, y });
  }
  const taken: { x: number; y: number }[] = [];
  const free = (s: { x: number; y: number }) => {
    if (collector && s.x >= collector.room.x - 4 && s.y >= collector.room.y - 4 && s.x < collector.room.x + collector.room.w + 4 && s.y < collector.room.y + collector.room.h + COLLECTOR_ROOM.reach + 3) return false;
    let clear = steps[s.x + s.y * m.w] >= PLACES.fromStart && far(s.x - m.exit.x, s.y - m.exit.y) >= PLACES.fromExit && taken.every((t) => far(t.x - s.x, t.y - s.y) >= PLACES.apart);
    for (let oy = -1; oy <= 1 && clear; oy++) for (let ox = -1; ox <= 1; ox++) if (solid[s.x + ox + (s.y + oy) * m.w]) clear = false;
    if (hall && s.x >= hall.x - 3 && s.y >= hall.y - 3 && s.x < hall.x + hall.w + 3 && s.y < hall.y + hall.h + 3) clear = false;
    return clear;
  };
  const take = (s: { x: number; y: number } | undefined) => { if (s) taken.push(s); return s ? { x: s.x + 0.5, y: s.y + 0.5, room: 0 } : null; };
  /** The free place that is farthest from everything already set down. */
  const farthest = () => {
    let best: { x: number; y: number } | undefined, bestD = -1;
    for (const s of pool) {
      if (!free(s)) continue;
      let d = Math.min(far(s.x - m.start.x, s.y - m.start.y), far(s.x - m.exit.x, s.y - m.exit.y));
      for (const t of taken) d = Math.min(d, far(t.x - s.x, t.y - s.y));
      if (d > bestD) { bestD = d; best = s; }
    }
    return best;
  };
  const any = () => { const ok = pool.filter(free); return ok.length ? ok[int(r, 0, ok.length - 1)] : undefined; };

  const goals: { x: number; y: number }[] = [];
  if (!bossFloor) for (let i = 0; i < 3; i++) { const g = take(farthest()); if (g) goals.push({ x: g.x, y: g.y }); }
  // The shop stands by the way in on the first floor, and halfway along the shortest route on the others.
  let shop: Floor["shop"] = null;
  if (floorNo === 1) shop = { x: spawn.x, y: spawn.y, room: 0, kind: "entrance" };
  else {
    const half = m.path[m.path.length >> 1], hx = half % m.w, hy = Math.floor(half / m.w);
    const near = pool.filter(free).sort((a, b) => far(a.x - hx, a.y - hy) - far(b.x - hx, b.y - hy))[0];
    const at = take(near);
    if (at) shop = { ...at, kind: "peddler" };
  }
  // A champion's vault, out of the way: the free place farthest from everything else.
  const vaultAt = !bossFloor && r() < PLACES.vault ? take(farthest()) : null;
  const eventAt = !bossFloor && r() < PLACES.event ? take(any()) : null;
  const eventKind = (["challenge", "hold", "crystal", "ring", "cursed", "horde"] as const)[int(r, 0, 5)];
  // Someone with a quest, on some floors from the second up. Not on a boss's floor.
  const quest = !bossFloor && floorNo > 1 && r() < PLACES.quest ? take(any()) : null;
  const wells: { x: number; y: number; kind: "hp" | "mp" }[] = [];
  for (const kind of ["hp", "mp"] as const) { const at = r() < PLACES.well ? take(any()) : null; if (at) wells.push({ x: at.x, y: at.y, kind }); }
  // A jump point in the general area of each corner: the open ground nearest a spot a little in from the corner.
  const jumps: ({ x: number; y: number } | null)[] = [];
  for (let c = 0; c < 4; c++) {
    const cx = c % 2 ? m.w - PLACES.corner : PLACES.corner, cy = c < 2 ? PLACES.corner : m.h - PLACES.corner;
    let best: { x: number; y: number } | null = null, bestD = PLACES.cornerReach;
    for (let y = 3; y < m.h - 3; y++) for (let x = 3; x < m.w - 3; x++) {
      const d = far(x - cx, y - cy);
      if (d >= bestD || steps[x + y * m.w] < 0 || (hall && x >= hall.x - 3 && y >= hall.y - 3 && x < hall.x + hall.w + 3 && y < hall.y + hall.h + 3)) continue;
      let clear = true;
      for (let oy = -1; oy <= 1 && clear; oy++) for (let ox = -1; ox <= 1; ox++) if (solid[x + ox + (y + oy) * m.w]) { clear = false; break; }
      if (clear && taken.every((t) => far(t.x - x, t.y - y) >= 6)) { best = { x, y }; bestD = d; }
    }
    if (best) taken.push(best);
    jumps.push(best ? { x: best.x + 0.5, y: best.y + 0.5 } : null);
  }
  // A jump point with nothing in the opposite corner leads nowhere: leave it out.
  for (let c = 0; c < 4; c++) if (!jumps[3 - c]) jumps[c] = null;
  const shrine = r() < PLACES.shrine ? take(any()) : null;
  const slots = r() < PLACES.slots ? take(any()) : null;
  if (shop?.kind === "entrance") {
    // Beside the way in, on open ground.
    for (const [ox, oy] of [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, 3], [3, -3], [-3, -3], [2, 0], [0, 2]]) {
      const x = m.start.x + ox, y = m.start.y + oy;
      if (x > 1 && y > 1 && x < m.w - 2 && y < m.h - 2 && !solid[x + y * m.w] && !solid[x + 1 + y * m.w] && !solid[x - 1 + y * m.w]) { shop.x = x + 0.5; shop.y = y + 0.5; break; }
    }
  }

  // Veins of ore, and on some floors pools of acid or lava. Chosen last, so nothing above moves because of them.
  const merchantAt = floorNo > 1 && r() < PLACES.merchant ? take(any()) : null;
  const veins: { x: number; y: number }[] = [];
  if (r() < PLACES.vein) for (let n = int(r, 1, 3); n > 0; n--) { const at = take(any()); if (at) veins.push({ x: at.x, y: at.y }); }
  const pools: { x: number; y: number; r: number }[] = [];
  if (!bossFloor && r() < PLACES.pools) for (let n = int(r, 10, 16), tries = 0; n > 0 && tries < 400; tries++) {
    const s = pool[int(r, 0, pool.length - 1)];
    if (!s || steps[s.x + s.y * m.w] < 14 || far(s.x - m.exit.x, s.y - m.exit.y) < 8 || taken.some((t) => far(t.x - s.x, t.y - s.y) < 7) || pools.some((o) => far(o.x - s.x - 0.5, o.y - s.y - 0.5) < 6)) continue;
    pools.push({ x: s.x + 0.5, y: s.y + 0.5, r: 1.5 + int(r, 0, 10) / 10 }); n--;
  }
  // The Mystic stands somewhere on every floor. Chosen after everything else, so nothing above moves because of it.
  const dry = (s: { x: number; y: number }) => pools.every((o) => far(o.x - s.x - 0.5, o.y - s.y - 0.5) > o.r + 2.5);
  const bare = (s: { x: number; y: number }) => { for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (solid[s.x + ox + (s.y + oy) * m.w]) return false; return true; };
  let spots = pool.filter((s) => free(s) && dry(s));
  // A crowded floor: nearer the other things, but never on top of one.
  if (!spots.length) spots = pool.filter((s) => bare(s) && dry(s) && steps[s.x + s.y * m.w] >= 8 && taken.every((t) => far(t.x - s.x, t.y - s.y) >= 6));
  const mysticAt = take(spots.length ? spots[int(r, 0, spots.length - 1)] : undefined);
  // The Summoner: on floor 1 or floor 3 of a run, which one the seed decides. Chosen after the Mystic, so nothing above moves.
  const conjFloor = (Math.imul(seed | 0, 0x9e3779b1) >>> 16) & 1 ? 1 : 3;
  let conjAt: { x: number; y: number } | null = null;
  if (floorNo === conjFloor) {
    let cs = pool.filter((s) => free(s) && dry(s));
    if (!cs.length) cs = pool.filter((s) => bare(s) && dry(s) && steps[s.x + s.y * m.w] >= 8 && taken.every((t) => far(t.x - s.x, t.y - s.y) >= 6));
    const got = take(cs.length ? cs[int(r, 0, cs.length - 1)] : undefined);
    conjAt = got ? { x: got.x, y: got.y } : null;
  }
  // Some slot machines are the royal kind. Decided last of all, so nothing above moves because of it.
  // A royal slot machine is a machine of its own: a floor can have one, an ordinary one, both or neither.
  const lastSpot = (salt: number, chance: number) => {
    const d = rng32(mix(seed, salt, floorNo));
    if (d() >= chance) return null;
    let ss = pool.filter((s) => free(s) && dry(s));
    if (!ss.length) ss = pool.filter((s) => bare(s) && dry(s) && steps[s.x + s.y * m.w] >= 8 && taken.every((t) => far(t.x - s.x, t.y - s.y) >= 6));
    const got = take(ss.length ? ss[int(d, 0, ss.length - 1)] : undefined);
    return got ? { x: got.x, y: got.y } : null;
  };
  // The Giant's Shrine: on the second floor of each level. Its own dice, and chosen last, so nothing above moves.
  let giantAt: { x: number; y: number } | null = null;
  if (floorNo % FLOORS_PER_LEVEL === 2) {
    const gr = rng32(mix(seed, 8118, floorNo));
    let gs = pool.filter((s) => free(s) && dry(s));
    if (!gs.length) gs = pool.filter((s) => bare(s) && dry(s) && steps[s.x + s.y * m.w] >= 8 && taken.every((t) => far(t.x - s.x, t.y - s.y) >= 6));
    const got = take(gs.length ? gs[int(gr, 0, gs.length - 1)] : undefined);
    giantAt = got ? { x: got.x, y: got.y } : null;
  }
  const royalAt = lastSpot(7227, PLACES.royal), taskerAt = lastSpot(6336, PLACES.tasker);
  const region = new Int16Array(tiles).fill(-1), door = new Int16Array(tiles).fill(-1);
  const rooms: Floor["rooms"] = [{ id: 0, gx: 0, gy: 0, x: 0, y: 0, w: m.w, h: m.h, kind: "entrance", focus: { ...spawn }, links: [], depth: 0, doors: [] }];
  let elevator = { x: m.exit.x + 0.5, y: m.exit.y + 0.5, room: 0 }, gate = { x: elevator.x, y: elevator.y };
  let boss: Floor["boss"] = null, bossChest: Floor["bossChest"] = null;
  for (let i = 0; i < tiles; i++) if (!solid[i]) region[i] = 0;
  if (hall) {
    for (let y = hall.y; y < hall.y + hall.h; y++) for (let x = hall.x; x < hall.x + hall.w; x++) region[x + y * m.w] = 1;
    for (const i of hall.doorTiles) door[i] = 1;
    const focus = { x: hall.x + hall.w / 2, y: hall.y + hall.h / 2 };
    rooms.push({ id: 1, gx: 0, gy: 0, x: hall.x, y: hall.y, w: hall.w, h: hall.h, kind: "boss", focus, links: [0], depth: 1, doors: [{ ...hall.inside, to: 0 }] });
    rooms[0].links.push(1); rooms[0].doors.push({ ...hall.outside, to: 1 });
    boss = { ...focus, room: 1 };
    elevator = { ...hall.back, room: 1 };
    // The boss chests stand beside the lift.
    const across = Math.abs(hall.back.x - focus.x) > 0.01;
    bossChest = { x: hall.back.x + (across ? 0 : 5), y: hall.back.y + (across ? 5 : 0), room: 1 };
    gate = hall.outside;
  }
  return {
    seed, no: floorNo, solid, door, region, rooms, corridors: [], pillars: [],
    spawn, elevator, chest: null, shop, boss, bossChest, shrine, slots, fork: null, quest, hidden: null,
    open: { theme: m.theme, areas: m.areas, path: m.path, goals, gate, vault: vaultAt ? { x: vaultAt.x, y: vaultAt.y } : null, wells, jumps, pools, veins, merchant: merchantAt ? { x: merchantAt.x, y: merchantAt.y } : null, mystic: mysticAt ? { x: mysticAt.x, y: mysticAt.y } : null, conjurer: conjAt, collector, giant: giantAt, royal: royalAt, tasker: taskerAt, event: eventAt ? { x: eventAt.x, y: eventAt.y, kind: eventKind } : null },
  };
}
