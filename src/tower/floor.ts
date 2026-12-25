// Tower Raid: floor generation and wall collision.
// A floor is a handful of rooms on a 5 x 5 grid of cells, joined by corridors three tiles wide.
// One tile is one metre. This file has no browser or server code in it: the server and
// every browser run it with the same seed and get the same floor.

import { int, mix, pick, rng32, type Rng } from "./rng";
import { QUEST } from "./quests";

/** Size of one grid cell in tiles. A room sits in the middle of its cell. */
export const CELL_W = 34;
export const CELL_H = 28;
/** Cells along each side of the floor. */
export const GRID = 5;
/**
 * The size of every floor's grid of tiles. The room-by-room floors fill the top left 170 by 140 of it (five cells each
 * way); the open maps of the rebuilt tower (maps.ts) use all of it.
 */
export const MAP_W = 200;
export const MAP_H = 160;

export type RoomKind = "entrance" | "combat" | "chest" | "elevator" | "boss" | "reward" | "peddler" | "shrine" | "slots" | "hidden" | "quest";

export interface Room {
  id: number;
  gx: number;
  gy: number;
  /** Inside of the room, in tiles. */
  x: number;
  y: number;
  w: number;
  h: number;
  kind: RoomKind;
  /**
   * The room's middle for play: where its chest, crystal or circle goes. The true middle, except in a
   * doughnut room (`hole`), where a block stands there and this is in the lane below it.
   */
  focus: { x: number; y: number };
  hole?: boolean;
  /** Rooms joined to this one by a corridor. */
  links: number[];
  /** Rooms between this one and the entrance. */
  depth: number;
  /** A spot just inside each doorway, where players pulled into a fight arrive. */
  doors: { x: number; y: number; to: number }[];
}

export interface Corridor {
  id: number;
  a: number;
  b: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Floor {
  seed: number;
  no: number;
  /** 1 = wall or nothing, 0 = floor. */
  solid: Uint8Array;
  /** For doorway tiles: the room whose door this is. -1 elsewhere. */
  door: Int16Array;
  /** Which room (0..rooms-1) or corridor (rooms + corridor id) a floor tile is part of. -1 elsewhere. */
  region: Int16Array;
  rooms: Room[];
  corridors: Corridor[];
  /** Top-left tiles of the 2 x 2 pillars. */
  pillars: { x: number; y: number }[];
  spawn: { x: number; y: number };
  elevator: { x: number; y: number; room: number };
  chest: { x: number; y: number; room: number } | null;
  /** A shopkeeper: the stall in the first floor's entrance, or the peddler on the third floor of a level. */
  shop: { x: number; y: number; room: number; kind: "entrance" | "peddler" } | null;
  /** On the fifth floor of a level: the boss room, and the reward room behind it with each player's boss chest. */
  boss: { x: number; y: number; room: number } | null;
  bossChest: { x: number; y: number; room: number } | null;
  /** A shrine where players trade gold or health for a boon. On some second and fourth floors of a level. */
  shrine: { x: number; y: number; room: number } | null;
  /** A slot machine in its own dead end, on some floors. */
  /** The slot machine. `royal`: the dearer machine that can pay out gear (ROYAL in loot.ts). */
  slots: { x: number; y: number; room: number; royal?: boolean } | null;
  /** Two dead-end fight rooms off the same room: walking into one seals the other. */
  fork: [number, number] | null;
  /** A quest giver's room, in its own dead end. On some floors from the second up. */
  quest: { x: number; y: number; room: number } | null;
  /** A hidden room behind a cracked wall, with a chest in the middle. On some floors from the second up. */
  hidden: { x: number; y: number; room: number } | null;
  /**
   * Set on an open map of the rebuilt tower (see maps.ts): its kind, its named places and the shortest route through
   * it. Such a floor has one "room", the whole map, and no doors.
   */
  open?: {
    theme: "cave" | "maze" | "palace" | "island"; areas: { id: number; x: number; y: number; r: number; kind: string }[]; path: number[];
    /** The three places of the floor's goal (none on a boss floor, where the boss is the goal). */
    goals: { x: number; y: number }[];
    /** Where a player who teleports to the way out arrives: the lift, or the door of the boss's hall. */
    gate: { x: number; y: number };
    /** A champion's vault: a champion and its pack guard a champion's chest. On some floors without a boss. */
    vault: { x: number; y: number } | null;
    /** Rare pools: one of health, one of mana. Each player may drink once from each: it fills them up and gives a potion. */
    wells: { x: number; y: number; kind: "hp" | "mp" }[];
    /** Jump points, one near each corner of the map (0 top left, 1 top right, 2 bottom left, 3 bottom right). Each takes you to the one in the opposite corner; null where a corner has no ground. */
    jumps: ({ x: number; y: number } | null)[];
    /** A travelling merchant, on some floors from the second up: sells Legendary gear, dear, and will hold a piece for you. */
    merchant: { x: number; y: number } | null;
    /** Where the Summoner waits, on the one floor of a run that has him (floor 1 or 3). The fight decides whether he is still there. */
    conjurer?: { x: number; y: number } | null;
    /** The Wandering Collector, on one floor of the first level in some runs, in a small room of his own cut into the rock: where he stands, and the room (in tiles). */
    collector?: { x: number; y: number; room: { x: number; y: number; w: number; h: number } } | null;
    /** A royal slot machine: its own machine, on some floors, whether or not the floor has an ordinary one. */
    royal?: { x: number; y: number } | null;
    /** The Task Master, on some floors: for gold he sets the party a test in the colosseum (TASK in sim.ts). */
    tasker?: { x: number; y: number } | null;
    /** The Giant's Shrine, on the second floor of each level of the tower: a tribute there takes the party to the colosseum. */
    giant?: { x: number; y: number } | null;
    /** The Mystic, on every floor: sells wider, quicker and longer abilities for gold. Absent on floors saved before there was one. */
    mystic?: { x: number; y: number } | null;
    /** Pools of acid (caves, labyrinth) or lava (palace) lying about on some floors: standing in one hurts. */
    pools: { x: number; y: number; r: number }[];
    /** Veins of ore, on some floors: mined with a pickaxe bought from a peddler. */
    veins: { x: number; y: number }[];
    /** An event on the map, started with the use key: a challenge stone (three waves) or a circle to hold. On some floors without a boss. */
    event: { x: number; y: number; kind: "challenge" | "hold" | "crystal" | "ring" | "cursed" | "horde" } | null;
  };
}

/** How often a floor that can have a shrine has one, and how often a floor from the second up has a fork. */
const SHRINE_CHANCE = 0.6;
const FORK_CHANCE = 0.5;
const SLOTS_CHANCE = 0.4;
/** How often a floor from the second up hides a room behind a cracked wall. */
export const HIDDEN_CHANCE = 0.35;

const idx = (x: number, y: number) => x + y * MAP_W;

/** Rooms on a floor: six or seven, so three or four of them are fights and each one counts. */
function roomCount(r: Rng, _no: number): number {
  return 6 + int(r, 0, 1);
}

/** Build floor number `no` of the run with this seed. Always succeeds. */
export function makeFloor(seed: number, no: number): Floor {
  for (let attempt = 0; ; attempt++) {
    const f = tryFloor(seed, no, attempt, attempt >= 30);
    if (f) return f;
  }
}

function tryFloor(seed: number, no: number, attempt: number, acceptAny: boolean): Floor | null {
  const r = rng32(mix(seed, no, attempt));
  const n = roomCount(r, no);
  const cells = new Map<number, number>();
  const rooms: Room[] = [];
  const add = (gx: number, gy: number) => {
    const room: Room = { id: rooms.length, gx, gy, x: 0, y: 0, w: 0, h: 0, kind: "combat", links: [], depth: 0, doors: [], focus: { x: 0, y: 0 } };
    rooms.push(room);
    cells.set(gx + gy * GRID, room.id);
    return room;
  };

  // The entrance is on an edge of the grid; rooms grow outward from it.
  const edge = int(r, 0, GRID - 1);
  const side = int(r, 0, 3);
  add(side === 0 ? 0 : side === 1 ? GRID - 1 : edge, side === 2 ? 0 : side === 3 ? GRID - 1 : edge);
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let guard = 0; rooms.length < n && guard < 600; guard++) {
    const from = pick(r, rooms);
    if (from.links.length >= 3) continue;
    const [dx, dy] = pick(r, DIRS);
    const gx = from.gx + dx, gy = from.gy + dy;
    if (gx < 0 || gy < 0 || gx >= GRID || gy >= GRID || cells.has(gx + gy * GRID)) continue;
    const room = add(gx, gy);
    from.links.push(room.id);
    room.links.push(from.id);
  }
  if (rooms.length < n) return null;

  // How far each room is from the entrance.
  const seen = new Set([0]);
  const queue = [0];
  while (queue.length) {
    const at = rooms[queue.shift()!];
    for (const l of at.links) if (!seen.has(l)) { seen.add(l); rooms[l].depth = at.depth + 1; queue.push(l); }
  }
  let far = rooms[1];
  for (const room of rooms) if (room.id && (room.depth > far.depth || (room.depth === far.depth && room.links.length < far.links.length))) far = room;
  // The way to the elevator must pass through most of the floor.
  if (!acceptAny && far.depth + 1 < Math.ceil(0.6 * n)) return null;

  // A new dead-end room in a free cell next to `from` (or next to any room).
  const attach = (kind: RoomKind, from?: Room): Room | null => {
    const spots: [Room, number, number][] = [];
    for (const a of from ? [from] : rooms) for (const [dx, dy] of DIRS) {
      const gx = a.gx + dx, gy = a.gy + dy;
      if (gx >= 0 && gy >= 0 && gx < GRID && gy < GRID && !cells.has(gx + gy * GRID) && a.links.length < 4) spots.push([a, gx, gy]);
    }
    if (!spots.length) return null;
    const [a, gx, gy] = pick(r, spots);
    const room = add(gx, gy);
    room.kind = kind; room.depth = a.depth + 1;
    a.links.push(room.id); room.links.push(a.id);
    return room;
  };

  const inLevel = ((no - 1) % 5) + 1;
  rooms[0].kind = "entrance";
  let liftRoom = far;
  if (inLevel === 5) {
    // The level's last floor ends in a boss, with the reward room and the lift behind it.
    far.kind = "boss";
    const reward = attach("reward", far);
    if (!reward) return null;
    liftRoom = reward;
  } else far.kind = "elevator";
  const leaves = rooms.filter((room) => room.kind === "combat" && room.links.length === 1);
  if (inLevel === 3) {
    // The peddler sets up in a dead end on the third floor.
    const at = leaves.length ? leaves.splice(int(r, 0, leaves.length - 1), 1)[0] : attach("peddler");
    if (!at) return null;
    at.kind = "peddler";
  }
  // A chest room only where it leaves at least three fights on the floor.
  if (leaves.length && rooms.filter((room) => room.kind === "combat").length > 3) pick(r, leaves).kind = "chest";

  // A shrine in its own dead end, on some second and fourth floors of a level.
  /** A new dead end off the entrance or a fight room, so special rooms never hang off each other or off the boss. */
  const sideRoom = (kind: RoomKind): Room | null => {
    const hosts = rooms.filter((a) => a.kind === "entrance" || a.kind === "combat");
    while (hosts.length) { const made = attach(kind, hosts.splice(Math.floor(r() * hosts.length), 1)[0]); if (made) return made; }
    return null;
  };
  const shrineMade = (inLevel === 2 || inLevel === 4) && r() < SHRINE_CHANCE ? sideRoom("shrine") : null;
  // A slot machine on some floors from the second up that have no shrine.
  if (no >= 2 && !shrineMade && r() < SLOTS_CHANCE) sideRoom("slots");
  // A fork: two new dead-end fights off the same room. The party can only take one.
  let fork: [number, number] | null = null;
  if (no >= 2 && inLevel !== 5 && r() < FORK_CHANCE) {
    const freeNextTo = (a: Room) => DIRS.filter(([dx, dy]) => a.gx + dx >= 0 && a.gy + dy >= 0 && a.gx + dx < GRID && a.gy + dy < GRID && !cells.has(a.gx + dx + (a.gy + dy) * GRID)).length;
    const parents = rooms.filter((a) => a.kind === "combat" && a.links.length <= 2 && freeNextTo(a) >= 2);
    if (parents.length) {
      const parent = pick(r, parents);
      const a = attach("combat", parent), b = attach("combat", parent);
      if (a && b) fork = [a.id, b.id];
    }
  }

  // Three floors in ten get one extra corridor that makes a loop.
  if (r() < 0.3) {
    const pairs: [Room, Room][] = [];
    for (const a of rooms) for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const other = cells.get(a.gx + dx + (a.gy + dy) * GRID);
      if (a.gx + dx >= GRID || other === undefined) continue;
      const b = rooms[other];
      if (!a.links.includes(b.id) && a.links.length < 3 && b.links.length < 3 && a.kind === "combat" && b.kind === "combat" && !fork?.includes(a.id) && !fork?.includes(b.id)) pairs.push([a, b]);
    }
    if (pairs.length) { const [a, b] = pick(r, pairs); a.links.push(b.id); b.links.push(a.id); }
  }

  // A quest giver's room off the entrance or a fight, with its own dice like the hidden room.
  const qr = rng32(mix(seed, 7373, no));
  if (no >= 2 && (inLevel === 2 || inLevel === 4 || qr() < QUEST.chance)) {
    const hosts = rooms.filter((a) => (a.kind === "entrance" || a.kind === "combat") && !fork?.includes(a.id) && a.links.length < 4);
    const spots = hosts.flatMap((a) => DIRS.map(([dx, dy]) => [a, a.gx + dx, a.gy + dy] as [Room, number, number])).filter(([, gx, gy]) => gx >= 0 && gy >= 0 && gx < GRID && gy < GRID && !cells.has(gx + gy * GRID));
    if (spots.length) {
      const [a, gx, gy] = pick(qr, spots);
      const room = add(gx, gy);
      room.kind = "quest"; room.depth = a.depth + 1;
      a.links.push(room.id); room.links.push(a.id);
    }
  }

  // A hidden room behind a cracked wall, off the entrance or a fight. It has its own dice, so it never changes the rest of the floor.
  const hr = rng32(mix(seed, 8181, no));
  if (no >= 2 && hr() < HIDDEN_CHANCE) {
    const hosts = rooms.filter((a) => (a.kind === "entrance" || a.kind === "combat") && !fork?.includes(a.id) && a.links.length < 4);
    const spots = hosts.flatMap((a) => DIRS.map(([dx, dy]) => [a, a.gx + dx, a.gy + dy] as [Room, number, number])).filter(([, gx, gy]) => gx >= 0 && gy >= 0 && gx < GRID && gy < GRID && !cells.has(gx + gy * GRID));
    if (spots.length) {
      const [a, gx, gy] = pick(hr, spots);
      const room = add(gx, gy);
      room.kind = "hidden"; room.depth = a.depth + 1;
      a.links.push(room.id); room.links.push(a.id);
    }
  }

  const solid = new Uint8Array(MAP_W * MAP_H).fill(1);
  const door = new Int16Array(MAP_W * MAP_H).fill(-1);
  const region = new Int16Array(MAP_W * MAP_H).fill(-1);

  // Rooms: fights get space for four players, quiet rooms are small.
  for (const room of rooms) {
    room.w = room.kind === "boss" ? 32 : room.kind === "reward" ? 16 : room.kind === "combat" ? 18 + 2 * int(r, 0, 4) : 12;
    room.h = room.kind === "boss" ? 26 : room.kind === "reward" ? 12 : room.kind === "combat" ? 14 + 2 * int(r, 0, 3) : 10;
    room.x = room.gx * CELL_W + (CELL_W - room.w) / 2;
    room.y = room.gy * CELL_H + (CELL_H - room.h) / 2;
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) { solid[idx(x, y)] = 0; region[idx(x, y)] = room.id; }
  }

  // Corridors run along the middle row or column of the cells, so they always meet a wall's centre.
  const corridors: Corridor[] = [];
  for (const a of rooms) for (const l of a.links) {
    if (l < a.id) continue;
    const b = rooms[l];
    const id = corridors.length;
    let c: Corridor;
    if (a.gy === b.gy) {
      const [L, R] = a.gx < b.gx ? [a, b] : [b, a];
      const cy = L.gy * CELL_H + CELL_H / 2;
      c = { id, a: a.id, b: b.id, x: L.x + L.w, y: cy - 1, w: R.x - (L.x + L.w), h: 3 };
      for (let k = 0; k < 3; k++) { door[idx(c.x, c.y + k)] = L.id; door[idx(c.x + c.w - 1, c.y + k)] = R.id; }
      L.doors.push({ x: L.x + L.w - 2, y: cy + 0.5, to: R.id });
      R.doors.push({ x: R.x + 2, y: cy + 0.5, to: L.id });
    } else {
      const [T, B] = a.gy < b.gy ? [a, b] : [b, a];
      const cx = T.gx * CELL_W + CELL_W / 2;
      c = { id, a: a.id, b: b.id, x: cx - 1, y: T.y + T.h, w: 3, h: B.y - (T.y + T.h) };
      for (let k = 0; k < 3; k++) { door[idx(c.x + k, c.y)] = T.id; door[idx(c.x + k, c.y + c.h - 1)] = B.id; }
      T.doors.push({ x: cx + 0.5, y: T.y + T.h - 2, to: B.id });
      B.doors.push({ x: cx + 0.5, y: B.y + 2, to: T.id });
    }
    corridors.push(c);
    for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) { solid[idx(x, y)] = 0; region[idx(x, y)] = rooms.length + id; }
  }

  // Pillars give fights something to dodge around. They stay well clear of the doorways.
  const pillars: { x: number; y: number }[] = [];
  for (const room of rooms) room.focus = { x: room.x + room.w / 2, y: room.y + room.h / 2 };
  for (const room of rooms) {
    if (room.kind !== "combat" && room.kind !== "boss") continue;
    const cx = room.x + room.w / 2, cy = room.y + room.h / 2;
    const qx = Math.floor(room.w / 4), qy = Math.floor(room.h / 4);
    // A boss room always has four pillars: something to put between you and a charge.
    const pattern = room.kind === "boss" ? 1 : int(r, 0, 3);
    const spots: [number, number][] =
      pattern === 1 ? [[cx - qx, cy - qy], [cx + qx, cy - qy], [cx - qx, cy + qy], [cx + qx, cy + qy]]
      : pattern === 2 ? [[cx - qx, cy], [cx + qx, cy]]
      : pattern === 3 ? [[cx, cy - qy], [cx, cy + qy]]
      : [];
    // Blocks are 2 x 2, named by their top-left tile.
    let blocks: [number, number][] = spots.map(([sx, sy]) => [Math.floor(sx) - 1, Math.floor(sy) - 1]);
    // Most fight rooms get a shape of their own instead: a grid or ring of pillars, cut corners (a round
    // room), or two walls that leave a choke point. Each room has its own dice, so the rest of the floor stays as it was.
    room.focus = { x: cx, y: cy };
    const lr = rng32(mix(seed, 9191, no, room.id));
    const shape = room.kind === "combat" ? lr() : 0;
    const x0 = room.x, y0 = room.y, x1 = room.x + room.w - 2, y1 = room.y + room.h - 2;
    const fx = Math.floor(cx) - 1, fy = Math.floor(cy) - 1;
    if (shape >= 0.85) {
      // A doughnut: one big block in the middle, and the fight goes round it. The room's "middle" for chests
      // and the like moves to the lane below the block.
      const hx = Math.floor(room.w / 2) - 5, hy = Math.floor(room.h / 2) - 4;
      blocks = [];
      for (let y = fy + 1 - hy; y < fy + 1 + hy; y += 2) for (let x = fx + 1 - hx; x < fx + 1 + hx; x += 2) blocks.push([x, y]);
      room.hole = true;
      room.focus = { x: cx, y: fy + 1 + hy + (room.y + room.h - (fy + 1 + hy)) / 2 };
    } else if (shape >= 0.35 && shape < 0.47) blocks = [-qx, 0, qx].flatMap((dx) => [-qy, qy].map((dy) => [fx + dx, fy + dy] as [number, number]));
    else if (shape >= 0.47 && shape < 0.59) blocks = [[fx - qx, fy - qy], [fx + qx, fy - qy], [fx - qx, fy + qy], [fx + qx, fy + qy], [fx - 4, fy], [fx + 4, fy], [fx, fy - 4], [fx, fy + 4]];
    else if (shape >= 0.59 && shape < 0.72) {
      // Round: a stair of blocks in each corner, three deep in a big room and two in a small one.
      const deep = Math.min(room.w, room.h) >= 18 ? 3 : 2;
      blocks = [];
      for (let i = 0; i < deep; i++) for (let j = 0; j < deep - i; j++) blocks.push([x0 + 2 * i, y0 + 2 * j], [x1 - 2 * i, y0 + 2 * j], [x0 + 2 * i, y1 - 2 * j], [x1 - 2 * i, y1 - 2 * j]);
    } else if (shape >= 0.72 && shape < 0.85) {
      // Choke points: two walls down from the top and up from the bottom, with a gap across the middle.
      blocks = [];
      for (const wx of [fx - qx, fx + qx]) for (let y = y0; y <= y1; y += 2) if (Math.abs(y + 1 - cy) >= 3) blocks.push([wx, y]);
    }
    // Nothing on the middle of the room (chests and crystals go there) or near a doorway.
    if (shape >= 0.35) blocks = blocks.filter(([bx, by]) => (room.hole || Math.hypot(bx + 1 - cx, by + 1 - cy) >= 2.5) && room.doors.every((d) => Math.hypot(bx + 1 - d.x, by + 1 - d.y) >= 3.5));
    const put = (v: number) => { for (const [bx, by] of blocks) for (let y = by; y < by + 2; y++) for (let x = bx; x < bx + 2; x++) solid[idx(x, y)] = v; };
    put(1);
    // Every open tile of the room must still be reachable from its middle; if not, the room goes without.
    if (shape >= 0.35) {
      const seen = new Set<number>([idx(Math.floor(room.focus.x), Math.floor(room.focus.y))]), queue = [...seen];
      while (queue.length) {
        const at = queue.pop()!, ax = at % MAP_W, ay = Math.floor(at / MAP_W);
        for (const [dx, dy] of DIRS) { const nx = ax + dx, ny = ay + dy, n = idx(nx, ny); if (nx >= room.x && ny >= room.y && nx < room.x + room.w && ny < room.y + room.h && !solid[n] && !seen.has(n)) { seen.add(n); queue.push(n); } }
      }
      let open = 0;
      for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (!solid[idx(x, y)]) open++;
      if (open !== seen.size) { put(0); blocks = []; room.hole = false; room.focus = { x: cx, y: cy }; }
    }
    for (const [bx, by] of blocks) pillars.push({ x: bx, y: by });
  }

  const mid = (room: Room) => ({ x: room.x + room.w / 2, y: room.y + room.h / 2 });
  const chestRoom = rooms.find((room) => room.kind === "chest");
  const peddler = rooms.find((room) => room.kind === "peddler");
  const bossRoom = rooms.find((room) => room.kind === "boss");
  const shrineRoom = rooms.find((room) => room.kind === "shrine");
  const slotsRoom = rooms.find((room) => room.kind === "slots");
  const hiddenRoom = rooms.find((room) => room.kind === "hidden");
  const questRoom = rooms.find((room) => room.kind === "quest");
  const lift = mid(liftRoom);
  return {
    seed, no, solid, door, region, rooms, corridors, pillars,
    spawn: mid(rooms[0]),
    elevator: { x: lift.x + (bossRoom ? 3.5 : 0), y: lift.y, room: liftRoom.id },
    chest: chestRoom ? { ...mid(chestRoom), room: chestRoom.id } : null,
    shop: peddler ? { x: mid(peddler).x, y: mid(peddler).y - 1.5, room: peddler.id, kind: "peddler" }
      : no === 1 ? { x: rooms[0].x + 2.5, y: rooms[0].y + 2.5, room: 0, kind: "entrance" } : null,
    boss: bossRoom ? { ...mid(bossRoom), room: bossRoom.id } : null,
    bossChest: bossRoom ? { x: lift.x - 4, y: lift.y, room: liftRoom.id } : null,
    shrine: shrineRoom ? { ...mid(shrineRoom), room: shrineRoom.id } : null,
    slots: slotsRoom ? { ...mid(slotsRoom), room: slotsRoom.id } : null,
    fork,
    quest: questRoom ? { ...mid(questRoom), room: questRoom.id } : null,
    hidden: hiddenRoom ? { ...mid(hiddenRoom), room: hiddenRoom.id } : null,
  };
}

/** Can nothing stand at this point? Walls, pillars, and the doorways of rooms whose doors are shut. */
export function blocked(f: Floor, locked: ReadonlySet<number>, x: number, y: number): boolean {
  if (inArena(x)) return Math.hypot(x - ARENA.x, y - ARENA.y) > ARENA.r;
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return true;
  const i = tx + ty * MAP_W;
  if (f.solid[i]) return true;
  const d = f.door[i];
  return d >= 0 && locked.has(d);
}

/**
 * The Giant's colosseum: a round floor of sand far off the map, walled all round. It is not part of any floor's map:
 * anything standing past `from` on the x axis is in it, and its wall is the circle of radius `r` about (x, y).
 * `room`: the room number its enemies carry, so nothing done to "the room" there touches the floor itself.
 */
export const ARENA = { x: 2000, y: 2000, r: 11, from: 1900, room: 9999 };
/** Is this x in the colosseum and not on the floor's map? */
export const inArena = (x: number) => x >= ARENA.from;

/** Does a circle of radius r at this point touch anything it cannot pass? */
export function touches(f: Floor, locked: ReadonlySet<number>, x: number, y: number, r: number): boolean {
  return blocked(f, locked, x - r, y - r) || blocked(f, locked, x + r, y - r) || blocked(f, locked, x - r, y + r) || blocked(f, locked, x + r, y + r);
}

/** Move a circle by (dx, dy), sliding along walls. Changes and returns `pos`. */
export function moveCircle(f: Floor, locked: ReadonlySet<number>, pos: { x: number; y: number }, dx: number, dy: number, r: number) {
  // Long moves are taken in short steps so nothing passes through a thin wall.
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.4));
  for (let s = 0; s < steps; s++) {
    if (!touches(f, locked, pos.x + dx / steps, pos.y, r)) pos.x += dx / steps;
    if (!touches(f, locked, pos.x, pos.y + dy / steps, r)) pos.y += dy / steps;
  }
  return pos;
}

/** The room a point is in, or -1 in a corridor or a wall. */
export function roomAt(f: Floor, x: number, y: number): number {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return -1;
  const reg = f.region[tx + ty * MAP_W];
  return reg >= 0 && reg < f.rooms.length ? reg : -1;
}

/** Is there a clear straight line between two points? */
export function clearLine(f: Floor, locked: ReadonlySet<number>, x0: number, y0: number, x1: number, y1: number): boolean {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.ceil(d / 0.4);
  for (let s = 1; s < steps; s++) if (blocked(f, locked, x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps)) return false;
  return true;
}

/** Both ends of every corridor into a room: its own doorways, and the matching ones in the rooms next to it. */
export function doorsInto(f: Floor, roomId: number): { x: number; y: number }[] {
  const own = f.rooms[roomId].doors;
  return [...own, ...own.flatMap((d) => f.rooms[d.to].doors.filter((o) => o.to === roomId))];
}
