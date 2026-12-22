// Tower Raid, browser side: sprites and the picture of a floor.
// The art is 0x72's "16x16 DungeonTileset II" (public domain, CC0), drawn at whole-number scales.

import atlasData from "./atlas.json";
import { MAP_H, MAP_W, type Floor } from "../../src/tower/floor";

/** Pixels per tile in the art. */
export const T = 16;
/** The colour of everything that is not floor or wall. */
export const VOID = "#2b1d3a";

const A = atlasData as unknown as Record<string, [number, number, number, number]>;
export const atlas = new Image();
atlas.src = "/tower/atlas.png";
export const atlasReady = new Promise<void>((done) => (atlas.onload = () => done()));

/**
 * A sprite as a page element (for cards and lists, outside the canvas): it fits a box `size` pixels square.
 * Empty if there is no such sprite or the sheet has not loaded yet.
 */
export function spriteHtml(name: string, size: number): string {
  const s = A[name];
  if (!s || !atlas.naturalWidth) return "";
  const z = size / Math.max(s[2], s[3]);
  return `<i class="spr" style="width:${s[2] * z}px;height:${s[3] * z}px;background:url(/tower/atlas.png) -${s[0] * z}px -${s[1] * z}px / ${atlas.naturalWidth * z}px auto"></i>`;
}

/** Draw a named sprite with its bottom centre at (x, y), `scale` screen pixels per art pixel. */
export function sprite(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, scale: number, flip = false, squash = 1) {
  const s = A[name];
  if (!s) return;
  const w = s[2] * scale, h = s[3] * scale * squash;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(atlas, s[0], s[1], s[2], s[3], -w / 2, -h, w, h);
  ctx.restore();
}

/** Draw a sprite turned by `angle` about a point `pivot` art pixels up from its bottom centre. */
export function spriteTurned(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, scale: number, angle: number, pivot = 0) {
  const s = A[name];
  if (!s) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.drawImage(atlas, s[0], s[1], s[2], s[3], (-s[2] / 2) * scale, (-s[3] + pivot) * scale, s[2] * scale, s[3] * scale);
  ctx.restore();
}

/** The frame of a four-frame animation to show at time `ms`. */
export const frame = (base: string, anim: "idle" | "run", ms: number, offset = 0) => `${base}_${anim}_anim_f${Math.floor(ms / 120 + offset) % 4}`;

/** The same, for creatures with a single animation. */
export const frameOne = (base: string, ms: number, offset = 0) => `${base}_anim_f${Math.floor(ms / 140 + offset) % 4}`;

const hash = (x: number, y: number, seed: number) => {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Warm light laid over each level's stone, so the same tiles read as a different place. */
const LEVEL_LIGHT = ["rgba(255, 224, 150, 0.30)", "rgba(150, 200, 255, 0.26)", "rgba(255, 150, 110, 0.28)"];

/**
 * Paint the whole floor once, at one art pixel per pixel. Each frame then copies the part in view.
 * Walls are drawn from the tiles themselves: a brick face above every floor edge, a cap on top of it,
 * and a light edge down the sides.
 */
export function paintFloor(f: Floor, wash: string | null = null): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = MAP_W * T;
  c.height = MAP_H * T;
  const g = c.getContext("2d")!;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? 1 : f.solid[x + y * MAP_W]);
  const isFloor = (x: number, y: number) => !at(x, y);
  /** A wall tile with floor right below it shows its brick face. */
  const isFace = (x: number, y: number) => !!at(x, y) && isFloor(x, y + 1);
  const pillarAt = (x: number, y: number) => f.pillars.some((p) => x >= p.x && x < p.x + 2 && y >= p.y && y < p.y + 2);
  const tile = (name: string, x: number, y: number) => { const s = A[name]; g.drawImage(atlas, s[0], s[1], s[2], s[3], x * T, y * T + T - s[3], s[2], s[3]); };

  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (!isFloor(x, y)) continue;
    const h = hash(x, y, f.seed + f.no);
    tile(h < 0.8 ? "floor_1" : `floor_${2 + Math.floor(((h - 0.8) / 0.2) * 7)}`, x, y);
  }
  // Light, tinted by level, on the floor only.
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = LEVEL_LIGHT[Math.min(2, Math.floor((f.no - 1) / 5))];
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "source-over";

  const BANNERS = ["wall_banner_red", "wall_banner_blue", "wall_banner_green", "wall_banner_yellow"];
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (isFace(x, y)) {
      const room = f.region[x + (y + 1) * MAP_W];
      // Banners hang along the top wall of every room.
      const banner = room >= 0 && room < f.rooms.length && (x - f.rooms[room].x) % 4 === 2 && !f.pillars.some((p) => (x === p.x || x === p.x + 1) && y === p.y + 1);
      tile(banner ? BANNERS[(room + Math.floor((x - f.rooms[room].x) / 4)) % 4] : hash(x, y, 3) < 0.06 ? "wall_hole_1" : "wall_mid", x, y);
      if (!pillarAt(x, y)) tile("wall_top_mid", x, y - 1);
    }
  }
  // Pillars are blocks of stone: give them a lit top, so they do not read as pits.
  for (const p of f.pillars) {
    g.fillStyle = "#8f7566"; g.fillRect(p.x * T, p.y * T - 4, 2 * T, T);
    g.fillStyle = "#aa8d7a"; g.fillRect(p.x * T + 2, p.y * T - 2, 2 * T - 4, T - 6);
    g.fillStyle = "#222222"; g.fillRect(p.x * T, p.y * T - 5, 2 * T, 1); g.fillRect(p.x * T - 1, p.y * T - 4, 1, T + 4); g.fillRect(p.x * T + 2 * T, p.y * T - 4, 1, T + 4);
  }
  const EDGE = ["#222222", "#aa8d7a", "#aa8d7a", "#d3bfa9"];
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (isFloor(x, y)) {
      // The wall below a floor shows only its cap.
      if (at(x, y + 1) && !pillarAt(x, y + 1)) tile("wall_top_mid", x, y);
      continue;
    }
    if (isFace(x, y) || pillarAt(x, y)) continue;
    const open = (ox: number) => isFloor(x + ox, y) || isFace(x + ox, y);
    const corner = (ox: number) => isFace(x + ox, y + 1);
    for (const side of [-1, 1]) {
      if (!open(side) && !corner(side)) continue;
      for (let k = 0; k < 4; k++) {
        g.fillStyle = EDGE[k];
        const px = side === 1 ? x * T + T - 4 + k : x * T + 3 - k;
        if (open(side)) g.fillRect(px, y * T, 1, T);
        else g.fillRect(px, y * T + T - 4, 1, 4);
      }
    }
  }
  // Later levels wash the same stone in their own colour: cold blue for the crypt, ember red for the crown.
  if (wash) { g.globalCompositeOperation = "source-atop"; g.fillStyle = wash; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = "source-over"; }
  return c;
}
