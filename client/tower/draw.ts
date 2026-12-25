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
/**
 * A second sheet: the "Free 24x24 Pixel RPG Tileset" by Pixel_Poem. Its tiles are 24 pixels square. The island tiles are
 * at the top (9 columns, 8 rows); the props (bookshelf, barrels, pillar, banners, torch, tree and so on) start `PP_DECOR` pixels down.
 */
export const pp = new Image();
pp.src = "/tower/pp.png";
const PP = 24, PP_DECOR = 192;
/** Ready when both sheets have loaded (or the second has failed: the game still runs without its decorations). */
export const atlasReady = Promise.all([new Promise<void>((done) => (atlas.onload = () => done())), new Promise<void>((done) => { pp.onload = () => done(); pp.onerror = () => done(); })]).then(() => {});
/** Draw props from the second sheet, `w` by `h` cells from cell (col, row), with their bottom middle at (x, y) on the screen. */
export function ppProp(ctx: CanvasRenderingContext2D, col: number, row: number, w: number, h: number, x: number, y: number, scale: number) {
  if (!pp.naturalWidth) return;
  ctx.drawImage(pp, col * PP, PP_DECOR + row * PP, w * PP, h * PP, Math.round(x - (w * PP * scale) / 2), Math.round(y - h * PP * scale), w * PP * scale, h * PP * scale);
}
/**
 * The animated effects from CodeManu's "Free VFX Asset Pack": one strip of frames for each, `[frame width, frame height, frames]`.
 * A strip is fetched the first time its effect is wanted.
 */
export const VFX: Record<string, [number, number, number]> = { wheel: [128, 128, 15], shield: [128, 128, 15], anima: [128, 128, 15], stars: [122, 128, 15], burst: [128, 87, 15], speed: [128, 128, 15], magma: [128, 62, 15], boom: [128, 128, 15], vortex: [127, 128, 15], fire: [115, 128, 15], charged: [111, 128, 20], ring: [127, 128, 15], flames: [128, 95, 15], bighit: [128, 127, 15], worm: [128, 114, 15] };
const vfxSheets = new Map<string, HTMLImageElement>();
/** The strip for an effect, or null until it has loaded. */
export function vfxSheet(name: string): HTMLImageElement | null {
  let im = vfxSheets.get(name);
  if (!im) { im = new Image(); im.src = `/tower/vfx/${name}.png`; vfxSheets.set(name, im); }
  return im.naturalWidth ? im : null;
}
/** Where an island floor's trees stand (their trunks' feet, in tiles), worked out when the floor is painted. */
export let islandTrees: { x: number; y: number }[] = [];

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

const made = new Map<string, HTMLCanvasElement>();
/** A sprite as a flat shape of one colour, made once and kept: laid over the sprite, it flashes or tints it. */
function shapeOf(name: string, colour: string): HTMLCanvasElement | null {
  const s = A[name];
  if (!s) return null;
  const key = `shape:${name}:${colour}`;
  let c = made.get(key);
  if (c) return c;
  c = document.createElement("canvas"); c.width = s[2]; c.height = s[3];
  const g = c.getContext("2d")!;
  g.drawImage(atlas, s[0], s[1], s[2], s[3], 0, 0, s[2], s[3]);
  g.globalCompositeOperation = "source-atop"; g.fillStyle = colour; g.fillRect(0, 0, s[2], s[3]);
  made.set(key, c);
  return c;
}

/** Lay a colour over a sprite drawn by `sprite` with the same numbers: `alpha` 1 is a solid flash, less is a tint. */
export function spriteTint(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, scale: number, flip: boolean, squash: number, colour: string, alpha: number) {
  const c = shapeOf(name, colour);
  if (!c) return;
  const w = c.width * scale, h = c.height * scale * squash;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (flip) ctx.scale(-1, 1);
  ctx.globalAlpha *= alpha;
  ctx.drawImage(c, -w / 2, -h, w, h);
  ctx.restore();
}

/** A sprite with every colour turned `deg` degrees round the colour wheel, made once and kept. */
function hued(name: string, deg: number): HTMLCanvasElement | null {
  const s = A[name];
  if (!s) return null;
  const key = `hue:${name}:${deg}`;
  let c = made.get(key);
  if (c) return c;
  c = document.createElement("canvas"); c.width = s[2]; c.height = s[3];
  const g = c.getContext("2d")!;
  g.drawImage(atlas, s[0], s[1], s[2], s[3], 0, 0, s[2], s[3]);
  if (deg) {
    const img = g.getImageData(0, 0, s[2], s[3]), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255, gr = d[i + 1] / 255, b = d[i + 2] / 255, max = Math.max(r, gr, b), min = Math.min(r, gr, b), l = (max + min) / 2, span = max - min;
      // Greys (steel, outlines) have no colour to turn.
      if (span < 0.08) continue;
      const sat = span / (1 - Math.abs(2 * l - 1));
      let h = max === r ? ((gr - b) / span) % 6 : max === gr ? (b - r) / span + 2 : (r - gr) / span + 4;
      h = (((h * 60 + deg) % 360) + 360) % 360;
      const ch = (1 - Math.abs(2 * l - 1)) * sat, x = ch * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - ch / 2;
      const [r2, g2, b2] = h < 60 ? [ch, x, 0] : h < 120 ? [x, ch, 0] : h < 180 ? [0, ch, x] : h < 240 ? [0, x, ch] : h < 300 ? [x, 0, ch] : [ch, 0, x];
      d[i] = Math.round((r2 + m) * 255); d[i + 1] = Math.round((g2 + m) * 255); d[i + 2] = Math.round((b2 + m) * 255);
    }
    g.putImageData(img, 0, 0);
  }
  made.set(key, c);
  return c;
}

/** The turns of the colour wheel a weapon's style can pick from. */
const HUES = [0, 35, 80, 140, 190, 250, 300];
/**
 * What a weapon's look string ("picture|rarity|style") means: its picture, how far its colours are turned,
 * the colour of its glow (Rare and Legendary only), and which of four crystals tops a staff.
 * Common weapons keep the plain picture.
 */
export function weaponStyle(look: string): { name: string; rarity: number; hue: number; glow: string; gem: number } {
  const [name, r = "0", st = "0"] = look.split("|");
  const rarity = +r, style = +st;
  const hue = rarity >= 1 ? HUES[style % HUES.length] : 0;
  return { name, rarity, hue, glow: rarity >= 2 ? `hsl(${(40 + hue) % 360} 95% 66%)` : "", gem: rarity >= 1 ? Math.floor(style / 7) % 4 : 0 };
}

/**
 * Draw a held weapon like `spriteTurned`, in its own style: colours turned, a glow at the business end for Rare
 * and Legendary ones (a Legendary's pulses and throws sparks), and for a staff (`staff`) one of four crystals at its tip.
 */
export function weaponTurned(ctx: CanvasRenderingContext2D, look: string, x: number, y: number, scale: number, angle: number, pivot: number, now: number, staff: boolean) {
  const st = weaponStyle(look), s = A[st.name], c = hued(st.name, st.hue);
  if (!s || !c) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const top = (-s[3] + pivot) * scale, tip = top + 3 * scale;
  if (st.glow) {
    const pulse = st.rarity >= 3 ? 1 + 0.25 * Math.sin(now / 160) : 1, r = scale * (st.rarity >= 3 ? 12 : 8) * pulse;
    const g = ctx.createRadialGradient(0, tip, 0, 0, tip, r);
    g.addColorStop(0, st.glow); g.addColorStop(1, "transparent");
    ctx.globalAlpha *= st.rarity >= 3 ? 0.95 : 0.7;
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, tip, r, 0, 7); ctx.fill();
    ctx.globalAlpha /= st.rarity >= 3 ? 0.95 : 0.7;
  }
  ctx.drawImage(c, (-s[2] / 2) * scale, top, s[2] * scale, s[3] * scale);
  if (staff && st.gem) {
    // A crystal of its own on the staff's head: a diamond, an orb in a ring, or a four-pointed star.
    const u = scale * 1.3, col = st.glow || `hsl(${(40 + st.hue) % 360} 80% 62%)`;
    ctx.fillStyle = col; ctx.strokeStyle = "#2b1d3a"; ctx.lineWidth = Math.max(1, u * 0.6);
    ctx.beginPath();
    if (st.gem === 1) { ctx.moveTo(0, tip - 4.5 * u); ctx.lineTo(2.6 * u, tip); ctx.lineTo(0, tip + 3 * u); ctx.lineTo(-2.6 * u, tip); ctx.closePath(); }
    else if (st.gem === 2) ctx.arc(0, tip - u, 2.6 * u, 0, 7);
    else for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 - Math.PI / 2, d = (i % 2 ? 1.3 : 4.2) * u; ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * d, tip - u + Math.sin(a) * d); }
    if (st.gem === 3) ctx.closePath();
    ctx.fill(); ctx.stroke();
    if (st.gem === 2) { ctx.beginPath(); ctx.ellipse(0, tip - u, 4 * u, 1.3 * u, now / 500, 0, 7); ctx.strokeStyle = "#fff6d6"; ctx.stroke(); }
    ctx.fillStyle = "#ffffff"; ctx.fillRect(-0.6 * u, tip - 2 * u, 1.2 * u, 1.2 * u);
  }
  if (st.rarity >= 3) {
    // A Legendary throws a spark or two up its length.
    ctx.fillStyle = "#fff6d6";
    for (let i = 0; i < 2; i++) { const k = (now / 700 + i * 0.5) % 1; ctx.globalAlpha *= 1 - k; ctx.fillRect(Math.sin(now / 130 + i * 3) * 2.5 * scale, tip - k * 7 * scale, scale * 1.2, scale * 1.2); ctx.globalAlpha /= 1 - k || 1; }
  }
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
/** Everything set down on an open floor that a decoration must keep clear of. */
function keySpots(f: Floor): { x: number; y: number }[] {
  const o = f.open;
  const list: ({ x: number; y: number } | null | undefined)[] = [f.spawn, f.elevator, f.shop, f.shrine, f.slots, f.quest, f.chest, f.bossChest];
  if (o) list.push(o.gate, o.vault, o.merchant, o.mystic, o.conjurer, o.giant, o.royal, o.tasker, o.collector, o.event, ...o.goals, ...o.wells, ...o.jumps, ...o.pools, ...o.veins);
  return list.filter((p): p is { x: number; y: number } => !!p);
}
/**
 * An island floor: grass with a shore of rocks, a cliff along its lower edge, and water all round. The tiles are 24
 * pixels square, half as big again as the game's own, so the land is read off the map at the middle of each one; the
 * rocks along the shore cover the small difference between what is drawn and where you can walk.
 */
function paintIsland(f: Floor, c: HTMLCanvasElement, g: CanvasRenderingContext2D) {
  const AW = Math.ceil(c.width / PP), AH = Math.ceil(c.height / PP);
  const land = (ax: number, ay: number) => { const tx = Math.floor((ax * PP + PP / 2) / T), ty = Math.floor((ay * PP + PP / 2) / T); return tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H && !f.solid[tx + ty * MAP_W]; };
  const put = (col: number, row: number, ax: number, ay: number) => g.drawImage(pp, col * PP, row * PP, PP, PP, ax * PP, ay * PP, PP, PP);
  const prop = (col: number, row: number, ax: number, ay: number, w = 1, h = 1) => g.drawImage(pp, col * PP, PP_DECOR + row * PP, w * PP, h * PP, ax * PP, (ay + 1 - h) * PP, w * PP, h * PP);
  const seed = f.seed + f.no * 31;
  const keys = keySpots(f), clear = (ax: number, ay: number, by: number) => keys.every((k) => Math.hypot(k.x - ((ax + 0.5) * PP) / T, k.y - ((ay + 0.5) * PP) / T) >= by);
  islandTrees = [];
  g.fillStyle = "#3f8fc0"; g.fillRect(0, 0, c.width, c.height);
  if (!pp.naturalWidth) { g.fillStyle = "#2f6b2f"; for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (!f.solid[x + y * MAP_W]) g.fillRect(x * T, y * T, T, T); return; }
  /** Which column of the shore tiles a cell takes: its left end, its right end, or one of the two middles. */
  const col = (ax: number, ay: number) => (!land(ax - 1, ay) ? 0 : !land(ax + 1, ay) ? 3 : 1 + (ax & 1));
  // Water first, with the cliff under every lower shore and its shadow on the water under that.
  for (let ay = 0; ay < AH; ay++) for (let ax = 0; ax < AW; ax++) {
    if (land(ax, ay)) continue;
    const h = hash(ax, ay, seed);
    if (land(ax, ay - 1)) put(col(ax, ay - 1), 6, ax, ay);
    else if (land(ax, ay - 2)) put(col(ax, ay - 2), 7, ax, ay);
    else {
      put(4, 7, ax, ay);
      const shore = land(ax - 1, ay) || land(ax + 1, ay) || land(ax, ay + 1) || land(ax - 2, ay) || land(ax + 2, ay) || land(ax, ay - 3);
      if (shore && h < 0.1) put(h < 0.05 ? 5 : 6, 6, ax, ay);
      else if (h > 0.985) put(4, 5, ax, ay);
      else if (h > 0.972) put(5, 5, ax, ay);
      else if (shore && h > 0.955) put(4, 6, ax, ay);
    }
  }
  const inland = (ax: number, ay: number, r: number) => { for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) if (!land(ax + ox, ay + oy)) return false; return true; };
  for (let ay = 0; ay < AH; ay++) for (let ax = 0; ax < AW; ax++) {
    if (!land(ax, ay)) continue;
    const up = !land(ax, ay - 1), left = !land(ax - 1, ay), right = !land(ax + 1, ay), h = hash(ax, ay, seed + 5);
    if (up) put(left ? 0 : right ? 3 : 1 + (ax & 1), 3, ax, ay);
    else if (left) put(0, 4 + (ay & 1), ax, ay);
    else if (right) put(3, 4 + (ay & 1), ax, ay);
    else if (h < 0.5) put(1 + (ax & 1), 4 + (ay & 1), ax, ay);
    else {
      // Grass with tufts: the nine tiles at the sheet's top left, and the one beside them in the top row. (The others in that block have the corner of a path in them.)
      const v = Math.min(9, Math.floor(((h - 0.5) / 0.5) * 10));
      if (v === 9) put(3, 0, ax, ay); else put(v % 3, Math.floor(v / 3), ax, ay);
    }
  }
  // Flowers, a stump or a stone here and there, and one tree to a patch of ground, kept off the shore and off anything set down.
  for (let ay = 1; ay < AH - 1; ay++) for (let ax = 1; ax < AW - 1; ax++) {
    if (!inland(ax, ay, 1)) continue;
    const h = hash(ax, ay, seed + 9);
    if (h < 0.035) put(8, Math.floor(h / 0.035 * 3), ax, ay);
    else if (h > 0.994 && clear(ax, ay, 4)) prop(h > 0.9975 ? 1 : 5, h > 0.9975 ? 2 : 1, ax, ay);
  }
  const BLOCK = 5;
  for (let by = 0; by < AH / BLOCK; by++) for (let bx = 0; bx < AW / BLOCK; bx++) {
    const h = hash(bx, by, seed + 13);
    if (h > 0.4) continue;
    const ax = bx * BLOCK + Math.floor(hash(bx, by, seed + 14) * BLOCK), ay = by * BLOCK + Math.floor(hash(bx, by, seed + 15) * BLOCK);
    if (!inland(ax, ay, 1) || !clear(ax, ay, 5)) continue;
    islandTrees.push({ x: ((ax + 0.5) * PP) / T, y: ((ay + 0.85) * PP) / T });
  }
}
/**
 * Furniture for the tower's own floors, painted onto the floor once: things that stand against a wall (shelves, barrels,
 * crates, a stone bowl, pillars), banners and torches on the walls, and a stone on the open floor now and then. Which of
 * them depends on the level. None of it is in the way: it is painted, not built.
 */
function paintDecor(f: Floor, g: CanvasRenderingContext2D, isFloor: (x: number, y: number) => boolean, isFace: (x: number, y: number) => boolean) {
  const theme = f.open?.theme;
  if (!theme || !pp.naturalWidth) return;
  const keys = keySpots(f), seed = f.seed * 3 + f.no;
  const clear = (x: number, y: number) => keys.every((k) => Math.hypot(k.x - x - 0.5, k.y - y - 0.5) >= 3);
  /** A prop with its bottom middle on the bottom middle of a tile. */
  const stand = (col: number, row: number, x: number, y: number, h = 1) => {
    g.fillStyle = "rgba(0, 0, 0, 0.22)"; g.beginPath(); g.ellipse(x * T + T / 2, y * T + T - 2, 8, 3, 0, 0, 7); g.fill();
    g.drawImage(pp, col * PP, PP_DECOR + row * PP, PP, h * PP, x * T + T / 2 - PP / 2, y * T + T - 1 - h * PP, PP, h * PP);
  };
  // What each level keeps along its walls: [column, row, height in cells] on the props sheet.
  const BY_WALL: Record<string, [number, number, number][]> = {
    cave: [[1, 1, 1], [2, 1, 1], [0, 1, 1], [5, 1, 1], [1, 1, 1], [3, 1, 1]],
    maze: [[0, 0, 1], [3, 0, 1], [5, 0, 1], [6, 0, 2], [2, 1, 1], [0, 0, 1]],
    palace: [[0, 0, 1], [6, 0, 2], [0, 1, 1], [1, 1, 1], [3, 0, 1], [6, 0, 2]],
  };
  const list = BY_WALL[theme];
  if (!list) return;
  for (let y = 2; y < MAP_H - 2; y++) for (let x = 2; x < MAP_W - 2; x++) {
    const h = hash(x, y, seed + 71);
    if (isFloor(x, y)) {
      // Against the wall above, with floor on both sides so nothing stands in a doorway or a corner's shadow.
      if (isFace(x, y - 1) && isFace(x - 1, y - 1) && isFace(x + 1, y - 1) && isFloor(x - 1, y) && isFloor(x + 1, y) && isFloor(x, y + 1)) {
        if (h < 0.11 && clear(x, y) && hash(x - 1, y, seed + 71) >= 0.11) { const p = list[Math.floor((h / 0.11) * list.length)]; stand(p[0], p[1], x, y, p[2]); }
      } else if (theme === "cave" && h > 0.9975 && clear(x, y) && isFloor(x, y - 1) && isFloor(x, y + 1) && isFloor(x - 1, y) && isFloor(x + 1, y)) stand(5, 1, x, y);
    } else if (isFace(x, y) && isFace(x - 1, y) && isFace(x + 1, y)) {
      // On the wall itself: a torch with its light in the caves and the crypt, a banner in the crypt. (The palace has its own.)
      const hw = hash(x, y, seed + 73);
      if (theme !== "palace" && hw < 0.035) {
        g.globalCompositeOperation = "lighter";
        const light = g.createRadialGradient(x * T + 8, y * T + 12, 2, x * T + 8, y * T + 12, T * 2.8);
        light.addColorStop(0, "rgba(255, 180, 100, 0.26)"); light.addColorStop(1, "rgba(255, 180, 100, 0)");
        g.fillStyle = light; g.fillRect(x * T + 8 - T * 2.8, y * T + 12 - T * 2.8, T * 5.6, T * 5.6);
        g.globalCompositeOperation = "source-over";
        g.drawImage(pp, 1 * PP, PP_DECOR + 3 * PP, PP, PP, x * T + T / 2 - PP / 2, y * T + T - PP + 2, PP, PP);
      } else if (theme === "maze" && hw > 0.965) g.drawImage(pp, 6 * PP, PP_DECOR + (hw > 0.983 ? 2 : 4) * PP, PP, PP, x * T + T / 2 - PP / 2, y * T + T - PP, PP, PP);
    }
  }
}
export function paintFloor(f: Floor, wash: string | null = null): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = MAP_W * T;
  c.height = MAP_H * T;
  const g = c.getContext("2d")!;
  islandTrees = [];
  if (f.open?.theme === "island") { paintIsland(f, c, g); return c; }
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
  g.fillStyle = LEVEL_LIGHT[Math.min(2, Math.floor((f.no - 1) / (f.open ? 3 : 5)))];
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "source-over";

  const theme = f.open?.theme;
  if (theme === "palace") {
    // A red carpet with a gold edge runs along the shortest way through the halls.
    const carpet = new Uint8Array(MAP_W * MAP_H);
    for (const i of f.open!.path) {
      const cx = i % MAP_W, cy = Math.floor(i / MAP_W);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (isFloor(cx + ox, cy + oy) && f.region[cx + ox + (cy + oy) * MAP_W] === 0) carpet[cx + ox + (cy + oy) * MAP_W] = 1;
    }
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && carpet[x + y * MAP_W] === 1;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (!on(x, y)) continue;
      g.fillStyle = hash(x, y, 9) < 0.5 ? "#8a2634" : "#93293a"; g.fillRect(x * T, y * T, T, T);
      g.fillStyle = "#e0b24a";
      if (!on(x, y - 1)) g.fillRect(x * T, y * T + 1, T, 2);
      if (!on(x, y + 1)) g.fillRect(x * T, y * T + T - 3, T, 2);
      if (!on(x - 1, y)) g.fillRect(x * T + 1, y * T, 2, T);
      if (!on(x + 1, y)) g.fillRect(x * T + T - 3, y * T, 2, T);
    }
  }
  /** A cave's wall: rough rock in place of brick, with a lit rim along its top. */
  const rock = (x: number, y: number) => {
    g.fillStyle = "#5a493d"; g.fillRect(x * T, y * T, T, T);
    for (let k = 0; k < 4; k++) {
      const h = hash(x * 7 + k, y * 13 + k, 21), h2 = hash(x * 3 + k, y * 5 + k, 22);
      g.fillStyle = k % 2 ? "#4a3b32" : "#6b574a";
      g.fillRect(x * T + Math.floor(h * 12), y * T + 3 + Math.floor(h2 * 10), 2 + Math.floor(h2 * 3), 2);
    }
    g.fillStyle = "#8d7462"; g.fillRect(x * T, y * T, T, 2);
    g.fillStyle = "#3a2d27"; g.fillRect(x * T, y * T + T - 2, T, 2);
  };
  const BANNERS = ["wall_banner_red", "wall_banner_blue", "wall_banner_green", "wall_banner_yellow"];
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (isFace(x, y)) {
      const room = f.region[x + (y + 1) * MAP_W];
      // Banners hang along the top wall of every room.
      if (theme === "cave") { rock(x, y); g.fillStyle = "#6b574a"; g.fillRect(x * T, y * T - 5, T, 5); g.fillStyle = "#2b211d"; g.fillRect(x * T, y * T - 6, T, 1); continue; }
      // Banners hang at even steps along a palace's walls.
      if (theme === "palace" && x % 6 === 2 && isFace(x - 1, y) && isFace(x + 1, y)) { tile(BANNERS[Math.floor(x / 6 + y) % 4], x, y); tile("wall_top_mid", x, y - 1); continue; }
      const banner = !f.open && room >= 0 && room < f.rooms.length && (x - f.rooms[room].x) % 4 === 2 && !f.pillars.some((p) => (x === p.x || x === p.x + 1) && y === p.y + 1);
      tile(banner ? BANNERS[(room + Math.floor((x - f.rooms[room].x) / 4)) % 4] : hash(x, y, 3) < 0.06 ? "wall_hole_1" : "wall_mid", x, y);
      if (!pillarAt(x, y)) tile("wall_top_mid", x, y - 1);
    }
  }
  // Pillars are blocks of stone: give them a lit top, so they do not read as pits.
  // Blocks that stand against each other (a wall, a round corner, a doughnut's middle) join into one mass of stone.
  for (const p of f.pillars) {
    const above = pillarAt(p.x, p.y - 1), below = pillarAt(p.x, p.y + 2), left = pillarAt(p.x - 1, p.y), right = pillarAt(p.x + 2, p.y);
    // With a block below, the top runs on down over this block's second row instead of showing a face.
    const tall = below ? 2 * T : T;
    g.fillStyle = "#8f7566"; g.fillRect(p.x * T, p.y * T - 4, 2 * T, tall);
    g.fillStyle = "#aa8d7a"; g.fillRect(p.x * T + (left ? 0 : 2), p.y * T - (above ? 4 : 2), 2 * T - (left ? 0 : 2) - (right ? 0 : 2), tall - (above ? 0 : 2) - (below ? 0 : 4));
    g.fillStyle = "#222222";
    if (!above) g.fillRect(p.x * T, p.y * T - 5, 2 * T, 1);
    if (!left) g.fillRect(p.x * T - 1, p.y * T - 4, 1, tall + 4);
    if (!right) g.fillRect(p.x * T + 2 * T, p.y * T - 4, 1, tall + 4);
  }
  const EDGE = ["#222222", "#aa8d7a", "#aa8d7a", "#d3bfa9"];
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (isFloor(x, y)) {
      // The wall below a floor shows only its cap.
      if (at(x, y + 1) && !pillarAt(x, y + 1)) { if (theme === "cave") { g.fillStyle = "#6b574a"; g.fillRect(x * T, y * T + T - 5, T, 5); g.fillStyle = "#2b211d"; g.fillRect(x * T, y * T + T - 6, T, 1); } else tile("wall_top_mid", x, y); }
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
  if (theme === "palace") {
    // A palace is furnished: a rug in the middle of each room, urns along the walls, and torches that give a mild, steady light.
    for (const a of f.open!.areas) {
      if (a.kind !== "room") continue;
      const x0 = a.x - 3, y0 = a.y - 2, w = 7, h = 5;
      let open = true;
      for (let y = y0; y < y0 + h && open; y++) for (let x = x0; x < x0 + w; x++) if (!isFloor(x, y)) { open = false; break; }
      if (!open) continue;
      g.fillStyle = "#274a7a"; g.fillRect(x0 * T, y0 * T, w * T, h * T);
      g.strokeStyle = "#e0b24a"; g.lineWidth = 2; g.strokeRect(x0 * T + 3, y0 * T + 3, w * T - 6, h * T - 6);
      g.strokeStyle = "#3d6aa6"; g.lineWidth = 1; g.strokeRect(x0 * T + 8, y0 * T + 8, w * T - 16, h * T - 16);
      g.fillStyle = "#e0b24a"; g.beginPath(); g.moveTo(a.x * T + 8, a.y * T - 8); g.lineTo(a.x * T + 20, a.y * T + 8); g.lineTo(a.x * T + 8, a.y * T + 24); g.lineTo(a.x * T - 4, a.y * T + 8); g.closePath(); g.fill();
    }
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (!isFace(x, y) || !isFace(x - 1, y) || !isFace(x + 1, y)) continue;
      if (x % 6 === 0 && isFloor(x, y + 1)) {
        // An urn standing against the wall.
        const ux = x * T + 8, uy = (y + 1) * T + 6;
        g.fillStyle = "rgba(0, 0, 0, 0.25)"; g.beginPath(); g.ellipse(ux, uy + 5, 6, 2, 0, 0, 7); g.fill();
        g.fillStyle = "#b5683c"; g.beginPath(); g.ellipse(ux, uy, 5, 6, 0, 0, 7); g.fill();
        g.fillStyle = "#8a4a28"; g.fillRect(ux - 3, uy - 8, 6, 3);
        g.fillStyle = "#e0b24a"; g.fillRect(ux - 5, uy - 1, 10, 1);
      }
      if (x % 6 === 5) {
        // A torch in a bracket, and the pool of light it throws on the floor below.
        const tx = x * T + 8, ty = y * T + 5;
        g.globalCompositeOperation = "lighter";
        const light = g.createRadialGradient(tx, ty + 14, 2, tx, ty + 14, T * 3.2);
        light.addColorStop(0, "rgba(255, 190, 110, 0.30)"); light.addColorStop(1, "rgba(255, 190, 110, 0)");
        g.fillStyle = light; g.fillRect(tx - T * 3.2, ty + 14 - T * 3.2, T * 6.4, T * 6.4);
        g.globalCompositeOperation = "source-over";
        g.fillStyle = "#3b2a2a"; g.fillRect(tx - 1, ty, 2, 8); g.fillRect(tx - 3, ty + 7, 6, 2);
        g.fillStyle = "#ff9a2e"; g.beginPath(); g.moveTo(tx - 3, ty); g.quadraticCurveTo(tx, ty - 9, tx + 3, ty); g.closePath(); g.fill();
        g.fillStyle = "#ffe9a8"; g.beginPath(); g.moveTo(tx - 1.5, ty); g.quadraticCurveTo(tx, ty - 5, tx + 1.5, ty); g.closePath(); g.fill();
      }
    }
  }
  paintDecor(f, g, isFloor, isFace);
  return c;
}

const glows = new Map<string, HTMLCanvasElement>();
/**
 * A soft round light in one colour, bright in the middle and gone at the edge, painted once and kept.
 * The game adds these on top of the picture for fire, lightning, lava and the like (see drawBloom).
 */
/**
 * A lump of rock for a quake, cut from this level's own floor: the floor tile's stones in the level's light, in a rough
 * shape with a dark edge, lit from above. `level` is 0, 1 or 2.
 */
export function rockSprite(level: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 24;
  const g = c.getContext("2d")!;
  const shape = () => { g.beginPath(); [[7, 1], [15, 0], [21, 5], [23, 13], [19, 21], [10, 23], [3, 19], [0, 10], [2, 4]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  g.save(); shape(); g.clip();
  const s = A["floor_1"], s2 = A["floor_3"] ?? s;
  g.imageSmoothingEnabled = false;
  g.drawImage(atlas, s[0], s[1], s[2], s[3], 0, 0, 16, 16); g.drawImage(atlas, s2[0], s2[1], s2[2], s2[3], 16, 0, 16, 16);
  g.drawImage(atlas, s2[0], s2[1], s2[2], s2[3], 0, 16, 16, 16); g.drawImage(atlas, s[0], s[1], s[2], s[3], 16, 16, 16, 16);
  g.fillStyle = LEVEL_LIGHT[Math.min(2, Math.max(0, level))]; g.fillRect(0, 0, 24, 24);
  // Light on the top left, shadow underneath, and two cracks.
  g.fillStyle = "rgba(255, 255, 255, 0.2)"; g.fillRect(0, 0, 15, 6);
  g.fillStyle = "rgba(40, 26, 20, 0.2)"; g.fillRect(0, 17, 24, 7); g.fillRect(19, 7, 5, 17);
  g.fillStyle = "rgba(40, 26, 20, 0.5)"; g.fillRect(9, 6, 1, 6); g.fillRect(10, 11, 4, 1); g.fillRect(14, 12, 1, 5);
  g.restore();
  shape(); g.lineWidth = 1.5; g.strokeStyle = "#3a2c22"; g.stroke();
  return c;
}

export function glowSprite(colour: string): HTMLCanvasElement {
  let c = glows.get(colour);
  if (c) return c;
  const SIZE = 64;
  c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const g = c.getContext("2d")!;
  // Fill with the colour, then keep only a round patch of it that thins out toward the edge.
  g.fillStyle = colour; g.fillRect(0, 0, SIZE, SIZE);
  const fade = g.createRadialGradient(SIZE / 2, SIZE / 2, 0, SIZE / 2, SIZE / 2, SIZE / 2);
  fade.addColorStop(0, "rgba(255, 255, 255, 1)"); fade.addColorStop(0.35, "rgba(255, 255, 255, 0.55)"); fade.addColorStop(1, "rgba(255, 255, 255, 0)");
  g.globalCompositeOperation = "destination-in";
  g.fillStyle = fade; g.fillRect(0, 0, SIZE, SIZE);
  glows.set(colour, c);
  return c;
}
