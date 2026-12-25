// Tower Raid: the map viewer. A page for looking at the open maps the tower is being rebuilt on, one seed at a
// time, before the game plays on them. It draws the same maps the server would make (see src/tower/maps.ts).

import { makeOpenMap, mapHash, MAP_RULES, THEMES, type OpenMap, type Theme } from "../../src/tower/maps";

const $ = <E extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as E;
/** Colours for each kind of map: floor, a second floor shade, the top of a wall, the face of a wall, and the road (the shortest route). */
const LOOK: Record<Theme, { name: string; level: string; floor: string; alt: string; top: string; face: string; road: string }> = {
  island: { name: "Islands", level: "Level 2, transmigrated", floor: "#2f6b2f", alt: "#357a35", top: "#3f8fc0", face: "#6b6470", road: "#a8743c" },
  cave: { name: "Caves", level: "Level 1, the Goblin Keep", floor: "#8a7658", alt: "#806c50", top: "#2e2622", face: "#54463a", road: "#c9b27a" },
  maze: { name: "Labyrinth", level: "Level 2, the Restless Crypt", floor: "#77849a", alt: "#6e7b91", top: "#232a3a", face: "#454f66", road: "#b9c6dc" },
  palace: { name: "Palace halls", level: "Level 3, the Ember Crown", floor: "#a27458", alt: "#986b50", top: "#35202c", face: "#6a3b44", road: "#d9a15c" },
};
/** Screen pixels for each map tile. */
const ZOOM = 5;
const state = { theme: "cave" as Theme, seed: 1, road: true, places: true };

function draw(m: OpenMap) {
  const canvas = $<HTMLCanvasElement>("#map"), ctx = canvas.getContext("2d")!, look = LOOK[m.theme];
  canvas.width = m.w * ZOOM; canvas.height = m.h * ZOOM;
  ctx.fillStyle = look.top; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const solid = (x: number, y: number) => x < 0 || y < 0 || x >= m.w || y >= m.h || m.solid[x + y * m.w] === 1;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    if (solid(x, y)) {
      // A wall with floor below it shows its face, which is what gives the map its depth.
      if (!solid(x, y + 1)) { ctx.fillStyle = look.face; ctx.fillRect(x * ZOOM, y * ZOOM, ZOOM, ZOOM); }
      continue;
    }
    ctx.fillStyle = (x * 7 + y * 13) % 5 === 0 ? look.alt : look.floor;
    ctx.fillRect(x * ZOOM, y * ZOOM, ZOOM, ZOOM);
    // A shadow under every wall.
    if (solid(x, y - 1)) { ctx.fillStyle = "rgba(0, 0, 0, 0.22)"; ctx.fillRect(x * ZOOM, y * ZOOM, ZOOM, 2); }
  }
  if (state.road) {
    ctx.strokeStyle = look.road; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.beginPath();
    m.path.forEach((i, n) => { const x = ((i % m.w) + 0.5) * ZOOM, y = (Math.floor(i / m.w) + 0.5) * ZOOM; if (n) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke(); ctx.setLineDash([]);
  }
  if (state.places) for (const a of m.areas) {
    const x = (a.x + 0.5) * ZOOM, y = (a.y + 0.5) * ZOOM;
    const colour = a.kind === "start" ? "#4faa55" : a.kind === "exit" ? "#d94b3d" : a.kind === "hub" ? "#f2b33d" : "rgba(244, 233, 208, 0.55)";
    ctx.beginPath(); ctx.arc(x, y, a.kind === "room" ? 5 : 9, 0, 7); ctx.fillStyle = colour; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#2b1d3a"; ctx.stroke();
    if (a.kind !== "room") { ctx.font = '700 15px "Baloo 2", sans-serif'; ctx.textAlign = "center"; ctx.lineWidth = 4; ctx.strokeText(a.kind === "start" ? "Way in" : a.kind === "exit" ? "Way out" : "Hub", x, y - 14); ctx.fillStyle = "#fff6d6"; ctx.fillText(a.kind === "start" ? "Way in" : a.kind === "exit" ? "Way out" : "Hub", x, y - 14); }
  }
}

function show() {
  const t0 = performance.now(), m = makeOpenMap(state.seed, state.theme), took = performance.now() - t0, look = LOOK[m.theme], s = m.stats;
  draw(m);
  $("#title").textContent = `${look.name}: ${look.level}`;
  for (const b of document.querySelectorAll<HTMLElement>("[data-theme]")) b.classList.toggle("gold", b.dataset.theme === state.theme);
  $<HTMLInputElement>("#seed").value = String(state.seed);
  const limits = MAP_RULES.path[m.theme];
  $("#facts").innerHTML = [
    ["Size", `${m.w} by ${m.h} tiles`],
    ["Shortest way through", `${s.pathTiles} steps (allowed: ${limits[0]} to ${limits[1]})`],
    ["How much it winds", `${(s.detour / 100).toFixed(2)} times the straight line`],
    ["Open floor", `${s.open}% of the map`],
    ["Other ways through", `${s.ways} of 3 blocked points still leave a route`],
    ...(m.theme === "palace" ? [] : [["Ways round", String(s.loops)]]),
    ...(m.theme === "maze" ? [["Dead ends", String(s.deadEnds)]] : []),
    ["Places", String(m.areas.length)],
    ["Built in", `${took.toFixed(0)} ms, try ${m.attempt + 1}`],
    ["Fingerprint", mapHash(m).toString(16)],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
  $("#verdict").textContent = m.problems.length ? `Not fit to play: ${m.problems.join("; ")}.` : "Passes every check.";
  $("#verdict").className = m.problems.length ? "bad" : "good";
  history.replaceState(null, "", `?kind=${state.theme}&seed=${state.seed}`);
}

addEventListener("DOMContentLoaded", () => {
  const q = new URLSearchParams(location.search);
  if (THEMES.includes(q.get("kind") as Theme)) state.theme = q.get("kind") as Theme;
  state.seed = Math.max(1, Math.floor(Number(q.get("seed")) || 1));
  for (const b of document.querySelectorAll<HTMLElement>("[data-theme]")) b.onclick = () => { state.theme = b.dataset.theme as Theme; show(); };
  $("#prev").onclick = () => { state.seed = Math.max(1, state.seed - 1); show(); };
  $("#next").onclick = () => { state.seed++; show(); };
  $("#any").onclick = () => { state.seed = 1 + Math.floor(Math.random() * 999999); show(); };
  $<HTMLInputElement>("#seed").onchange = (e) => { state.seed = Math.max(1, Math.floor(Number((e.target as HTMLInputElement).value) || 1)); show(); };
  $<HTMLInputElement>("#road").onchange = (e) => { state.road = (e.target as HTMLInputElement).checked; show(); };
  $<HTMLInputElement>("#places").onchange = (e) => { state.places = (e.target as HTMLInputElement).checked; show(); };
  addEventListener("keydown", (e) => { if (e.key === "ArrowRight") $("#next").click(); else if (e.key === "ArrowLeft") $("#prev").click(); });
  show();
});
