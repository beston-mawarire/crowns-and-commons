// Tower Raid, browser side: the front door, the lobby, and the game screen.
// Keyboard and mouse only. The server decides what happens; this file moves your own
// character at once, shows everyone else a tenth of a second in the past, and draws.

import { blocked, makeFloor, MAP_H, MAP_W, moveCircle, roomAt, type Floor } from "../../src/tower/floor";
import { ABILITIES, ABILITY, CLASSES, ENEMY_TYPES, POTION, ROLL, type AbilityId } from "../../src/tower/sim";
import { atlasReady, frame, paintFloor, sprite, spriteTurned, T, VOID } from "./draw";
import { isMuted, playMusic, sfx, toggleMute, unlockSound } from "./sound";

const $ = <E extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as E;
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: play on without it */ } },
};

/** Everyone but you is drawn this many milliseconds in the past, so movement is smooth. */
const INTERP_MS = 100;
/** Position reports to the server each second. */
const INPUT_HZ = 15;
/** Seat colours: banner red, royal blue, leaf green, gold. */
const COLOURS = ["#d94b3d", "#3a6fd8", "#4faa55", "#f2b33d"];
const ENEMY_SPRITE = ["goblin", "masked_orc", "orc_shaman"];
const ENEMY_RADIUS = [0.4, 0.45, 0.4];
/** Milliseconds between sword swings while the button is held: a touch over the server's 0.6 s. */
const SWING_MS = ABILITY.basic.cd * 1000 + 20;

interface Seat { id: string; name: string; cls: string; here: boolean }
type PRow = [string, number, number, number, number, number, number, number, number, number];
type ERow = [number, number, number, number, number, number, number];
interface Snap { ms: number; p: Map<string, PRow>; e: Map<number, ERow>; ev: any[]; el: number; done: boolean }
interface Tg { id: number; s: string; x: number; y: number; a: number; r: number; l: number; w: number; h: number; ms0: number; dur: number; gone?: number }
interface Fx { kind: "slash" | "num" | "puff" | "ring" | "bolt"; x: number; y: number; t0: number; life: number; a?: number; half?: number; r?: number; text?: string; colour?: string; big?: boolean }

const S = {
  code: "",
  ws: null as WebSocket | null,
  me: "",
  seats: [] as Seat[],
  phase: "lobby" as "lobby" | "run" | "over",
  result: null as any,
  version: "",
  retry: 0,
  // Clock: server time is Date.now() + offset. rtt is the round trip in milliseconds.
  offset: 0,
  rtt: 80,
  bestRtt: Infinity,
  // The floor
  floor: null as Floor | null,
  map: null as HTMLCanvasElement | null,
  floorNo: 1,
  lastFloor: 4,
  ms0: 0,
  rooms: [] as number[],
  locked: new Set<number>(),
  seen: new Set<number>(),
  doorTiles: new Map<number, [number, number][]>(),
  // The fight
  snaps: [] as Snap[],
  tgs: new Map<number, Tg>(),
  zones: new Map<number, { x: number; y: number; r: number; ms0: number; dur: number }>(),
  fx: [] as Fx[],
  you: null as null | { e: number; mana: number; pot: number; chest: number; solo: number; cd: number[]; roll: number; at: number },
  // Your own character, moved here first and reported to the server
  x: 0, y: 0, aim: 0, epoch: 0, moving: false,
  rollUntil: 0, rollDx: 0, rollDy: 0, lastRoll: 0,
  lastSwing: 0, swingAt: 0, lastCast: {} as Record<string, number>,
  hurtAt: 0, shake: 0,
  keys: new Set<string>(),
  mouse: { x: 0, y: 0, left: false },
  bigMap: false,
  /** The Esc menu is open. The fight does not stop for it. */
  menu: false,
};

const serverNow = () => Date.now() + S.offset;
const seatIndex = (id: string) => Math.max(0, S.seats.findIndex((s) => s.id === id));
const myRow = () => S.snaps.at(-1)?.p.get(S.me);

// ---------- screens ----------

function show(which: "front" | "lobby" | "game") {
  for (const id of ["front", "lobby", "game"]) $("#" + id).hidden = id !== which;
  playMusic(which === "game" ? "gameplay" : "moonlight");
}

function toast(text: string) {
  const el = $("#toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout((toast as any).timer);
  (toast as any).timer = setTimeout(() => (el.hidden = true), 2600);
}

const fmtTime = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function renderLobby() {
  const over = S.phase === "over" && S.result;
  $("#roomcode").textContent = S.code;
  $("#seats").innerHTML = [0, 1, 2, 3].map((i) => {
    const s = S.seats[i];
    if (!s) return `<li class="seat empty"><span class="hero ghosted" style="--x:128;--y:100"></span><b>Open place</b><small>Send a friend the link</small></li>`;
    return `<li class="seat" style="--c:${COLOURS[i]}"><span class="hero bob" style="--x:128;--y:100"></span><b>${esc(s.name)}${s.id === S.me ? " (you)" : ""}</b><small>${s.here ? "Crusader" : "Away"}</small></li>`;
  }).join("");
  $("#start").textContent = over ? "Climb again" : S.seats.length > 1 ? `Start the climb with ${S.seats.length} players` : "Start the climb alone";
  const res = $("#result");
  res.hidden = !over;
  if (over) {
    const r = S.result;
    res.innerHTML = `<h2>${r.how === "won" ? "The tower is yours" : r.how === "left" ? "The climb was called off" : "The party fell"}</h2>
      <p>${r.how === "won" ? `All ${r.floor} floors climbed in <b>${fmtTime(r.ms)}</b>.` : `You reached floor ${r.floor} of ${S.lastFloor} in ${fmtTime(r.ms)}.`}</p>
      <table><tr><th></th><th>Damage</th><th>Kills</th><th>Soaked</th><th>Downs</th><th>Revives</th></tr>
      ${r.players.map((p: any) => `<tr><td>${esc(p.name)}</td><td>${p.dmg}</td><td>${p.kills}</td><td>${p.taken}</td><td>${p.downs}</td><td>${p.revives}</td></tr>`).join("")}</table>`;
  }
}

// ---------- the connection ----------

function connect() {
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/tower/${S.code}`);
  S.ws = ws;
  ws.onopen = () => {
    S.retry = 0;
    $("#lost").hidden = true;
    send({ t: "hello", token: store.get("tower:token:" + S.code), name: store.get("tower:name") || "" });
    S.bestRtt = Infinity;
    for (let i = 0; i < 3; i++) setTimeout(ping, i * 250);
  };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    if (S.ws !== ws) return;
    $("#lost").hidden = false;
    setTimeout(connect, Math.min(5000, 500 * 2 ** S.retry++));
  };
}

const send = (m: unknown) => { if (S.ws?.readyState === 1) S.ws.send(JSON.stringify(m)); };
const ping = () => send({ t: "ping", c: performance.now() });

function onMessage(m: any) {
  if (m.t === "s") return onSnapshot(m);
  if (m.t === "pong") {
    const rtt = performance.now() - m.c;
    // The quickest round trip gives the best reading of the server's clock.
    if (rtt <= S.bestRtt * 1.2) { S.bestRtt = Math.min(S.bestRtt, rtt); S.offset = m.s + rtt / 2 - Date.now(); }
    S.rtt = S.rtt * 0.7 + rtt * 0.3;
    return;
  }
  if (m.t === "welcome") {
    S.me = m.id;
    store.set("tower:token:" + S.code, m.token);
    if (S.version && m.version !== S.version) location.reload();
    S.version = m.version;
  } else if (m.t === "lobby") {
    S.seats = m.players; S.phase = m.phase; S.result = m.result;
    if (S.phase !== "run") { show("lobby"); renderLobby(); S.floor = null; openMenu(false); }
  } else if (m.t === "floor") {
    loadFloor(m);
  } else if (m.t === "error") {
    $("#lost").hidden = true;
    alert(m.message);
    location.href = "/tower/";
  }
}

function loadFloor(m: any) {
  S.floor = makeFloor(m.seed, m.no);
  S.map = paintFloor(S.floor);
  S.floorNo = m.no; S.lastFloor = m.last; S.ms0 = m.ms0;
  S.rooms = m.rooms;
  S.locked = new Set(S.rooms.flatMap((s, i) => (s === 1 ? [i] : [])));
  S.seen = new Set(S.rooms.flatMap((s, i) => (s ? [i] : [])));
  S.snaps = []; S.tgs.clear(); S.zones.clear(); S.fx = [];
  for (const t of m.tg) S.tgs.set(t.id, t);
  for (const z of m.zones) S.zones.set(z.id, z);
  S.doorTiles.clear();
  S.floor.door.forEach((room, i) => {
    if (room < 0) return;
    if (!S.doorTiles.has(room)) S.doorTiles.set(room, []);
    S.doorTiles.get(room)!.push([i % MAP_W, Math.floor(i / MAP_W)]);
  });
  // Where we stand comes from the server in a moment; until then, send nothing.
  S.x = S.floor.spawn.x; S.y = S.floor.spawn.y; S.epoch = 0;
  show("game");
  $("#floorname").textContent = `Floor ${m.no} of ${m.last}`;
  $("#banner").textContent = `Floor ${m.no}`;
  $("#banner").classList.remove("go");
  void $("#banner").offsetWidth;
  $("#banner").classList.add("go");
}

function onSnapshot(m: any) {
  const c = m.c;
  const snap: Snap = { ms: c.ms, p: new Map(c.p.map((r: PRow) => [r[0], r])), e: new Map(c.e.map((r: ERow) => [r[0], r])), ev: [], el: c.el, done: false };
  for (const ev of c.ev) {
    // Warnings and doors are shown at once. Hits wait until the picture catches up with them.
    if (ev.k === "tg") { S.tgs.set(ev.id, ev); if (ev.s !== "portal") sfx("warn", 0.12, 1.6); }
    else if (ev.k === "tgx") S.tgs.delete(ev.id);
    else if (ev.k === "zone") S.zones.set(ev.id, ev);
    else if (ev.k === "room") {
      S.rooms[ev.id] = ev.s;
      S.seen.add(ev.id);
      if (ev.s === 1) { S.locked.add(ev.id); sfx("lock", 0.8); toast("The doors slam shut!"); }
      else if (S.locked.delete(ev.id)) { sfx("open", 0.8); toast("Room cleared"); }
    } else snap.ev.push(ev);
  }
  S.snaps.push(snap);
  while (S.snaps.length > 40) S.snaps.shift();
  if (m.y) {
    S.you = { ...m.y, at: performance.now() };
    for (const ev of m.y.ev) {
      if (ev.k === "tp") { S.x = ev.x; S.y = ev.y; S.epoch = ev.e; S.rollUntil = 0; }
      else if (ev.k === "loot") { sfx("loot"); toast("A health potion! Press 1 to drink it."); }
    }
    if (!S.epoch) {
      // Coming back to a run under way: start from where the server has us.
      S.epoch = m.y.e;
      const row = snap.p.get(S.me);
      if (row) { S.x = row[1]; S.y = row[2]; }
    }
  }
}

/** Things that happened, shown when the picture reaches the moment they happened. */
function playEvent(ev: any, now: number) {
  if (ev.k === "dmg") {
    S.fx.push({ kind: "num", x: ev.x, y: ev.y - 0.6, t0: now, life: 700, text: String(ev.n), colour: ev.c ? "#ffe066" : "#ffffff", big: !!ev.c });
    sfx("hit", 0.35, ev.c ? 0.8 : 1.1);
  } else if (ev.k === "die") {
    S.fx.push({ kind: "puff", x: ev.x, y: ev.y, t0: now, life: 350 });
    sfx("die", 0.4);
  } else if (ev.k === "hurt") {
    const row = S.snaps.at(-1)?.p.get(ev.id);
    const [x, y] = ev.id === S.me ? [S.x, S.y] : row ? [row[1], row[2]] : [0, 0];
    S.fx.push({ kind: "num", x, y: y - 1.2, t0: now, life: 800, text: (ev.b ? "Blocked " : "") + ev.n, colour: "#ff6b5a", big: ev.id === S.me });
    if (ev.id === S.me) { S.hurtAt = now; S.shake = 6; sfx("hurt", 0.7); }
  } else if (ev.k === "dodge" || ev.k === "safe") {
    const row = S.snaps.at(-1)?.p.get(ev.id);
    const [x, y] = ev.id === S.me ? [S.x, S.y] : row ? [row[1], row[2]] : [0, 0];
    S.fx.push({ kind: "num", x, y: y - 1.2, t0: now, life: 700, text: ev.k === "dodge" ? "Dodged" : "Safe", colour: "#9fe6ff" });
  } else if (ev.k === "cast") {
    if (ev.a === "smite") { S.fx.push({ kind: "bolt", x: ev.x, y: ev.y, t0: now, life: 300 }); sfx("smite", 0.6); }
    else if (ev.a === "aegis") sfx("aegis", 0.6);
    else if (ev.a === "avatar") { S.fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now, life: 500, r: 10, colour: "#f2b33d" }); sfx("smite", 0.5, 0.6); }
    else if (ev.id !== S.me) { S.fx.push({ kind: "slash", x: ev.x, y: ev.y, t0: now, life: 160, a: ev.ang, half: ev.a === "bash" ? 0.79 : 0.87, r: ev.a === "bash" ? 2.2 : 1.9 }); sfx(ev.a === "bash" ? "bash" : "swing", 0.3); }
  } else if (ev.k === "roll") { if (ev.id !== S.me) sfx("roll", 0.3); }
  else if (ev.k === "down") toast(ev.id === S.me ? "You are down! A friend must reach you." : `${S.seats.find((s) => s.id === ev.id)?.name ?? "A friend"} is down! Stand next to them.`);
  else if (ev.k === "up") { sfx("loot", 0.5, 1.4); if (ev.id === S.me) toast("Back on your feet!"); }
  else if (ev.k === "heal") sfx("loot", 0.4, 1.6);
}

// ---------- keys and mouse ----------

const canvas = $<HTMLCanvasElement>("#c");
const ctx = canvas.getContext("2d")!;
let scale = 3;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  // About 17 tiles from top to bottom, at a whole-number zoom so the pixels stay crisp.
  scale = Math.max(2, Math.round(canvas.height / (T * 17)));
}
addEventListener("resize", resize);

const tilePx = () => T * scale;
let camX = 0, camY = 0;
const toScreen = (x: number, y: number): [number, number] => [(x - camX) * tilePx() + canvas.width / 2, (y - camY) * tilePx() + canvas.height / 2];
const toWorld = (sx: number, sy: number): [number, number] => [(sx - canvas.width / 2) / tilePx() + camX, (sy - canvas.height / 2) / tilePx() + camY];

addEventListener("keydown", (e) => {
  if ($("#game").hidden || e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === "escape") { e.preventDefault(); return openMenu(!S.menu); }
  if (S.menu) return;
  if (k === "tab") { e.preventDefault(); S.bigMap = true; return; }
  if (k === " ") { e.preventDefault(); tryRoll(); return; }
  S.keys.add(k);
  if (k === "q") tryCast("aegis");
  else if (k === "e") tryCast("smite");
  else if (k === "r") tryCast("avatar");
  else if (k === "1") send({ t: "pot" });
  else if (k === "f") send({ t: "act" });
  else if (k === "m") toast(toggleMute() ? "Sound off" : "Sound on");
});
addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (k === "tab") S.bigMap = false;
  S.keys.delete(k);
});
addEventListener("blur", () => { S.keys.clear(); S.mouse.left = false; S.bigMap = false; });
canvas.addEventListener("mousemove", (e) => { const dpr = window.devicePixelRatio || 1; S.mouse.x = e.clientX * dpr; S.mouse.y = e.clientY * dpr; });
canvas.addEventListener("mousedown", (e) => {
  unlockSound();
  if (S.menu) return;
  const dpr = window.devicePixelRatio || 1;
  S.mouse.x = e.clientX * dpr; S.mouse.y = e.clientY * dpr;
  if (e.button === 0) S.mouse.left = true;
  else if (e.button === 2) tryCast("bash");
});
addEventListener("mouseup", (e) => { if (e.button === 0) S.mouse.left = false; });
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

/** Open or close the Esc menu. Keys and clicks stop reaching your character while it is open. */
function openMenu(open: boolean) {
  S.menu = open;
  S.keys.clear(); S.mouse.left = false; S.bigMap = false;
  $("#menu").hidden = !open;
  $("#menu-end").textContent = "End the run for everyone";
  $("#menu-sound").textContent = isMuted() ? "Sound: off" : "Sound: on";
  $("#menu-alone").hidden = S.seats.length > 1;
  $("#menu-party").hidden = S.seats.length <= 1;
  $("#menu-end").hidden = S.seats.length <= 1;
  if (open) $("#menu-resume").focus();
}

/** Give up your place in the room and go back to the main menu. */
function leaveRoom() {
  send({ t: "leave" });
  store.set("tower:token:" + S.code, "");
  S.ws = null;
  setTimeout(() => (location.href = "/tower/"), 120);
}

/** Seconds until an ability is ready, by the server's last word minus the time since. */
function cdLeft(k: AbilityId): number {
  if (!S.you) return 99;
  return Math.max(0, S.you.cd[ABILITIES.indexOf(k)] - (performance.now() - S.you.at) / 1000);
}
const rollLeft = () => (S.you ? Math.max(0, S.you.roll - (performance.now() - S.you.at) / 1000) : 99);
const alive = () => myRow()?.[6] === 0;

function tryCast(k: AbilityId) {
  const now = performance.now();
  if (!alive() || !S.you || S.menu) return;
  if (k === "basic") {
    if (now - S.lastSwing < SWING_MS) return;
    S.lastSwing = now;
  } else {
    if (cdLeft(k) > 0.03 || now - (S.lastCast[k] ?? 0) < 400) return;
    if (S.you.mana < ABILITY[k].mana) return void toast("Not enough mana");
    S.lastCast[k] = now;
  }
  const [tx, ty] = toWorld(S.mouse.x, S.mouse.y);
  // rt: the moment of the fight this screen is showing, so the server can judge the hit as you saw it.
  send({ t: "cast", k, a: S.aim, x: tx, y: ty, rt: serverNow() - INTERP_MS });
  if (k === "basic" || k === "bash") {
    S.swingAt = now;
    const avatar = ((myRow()?.[7] ?? 0) & 2) !== 0;
    S.fx.push({ kind: "slash", x: S.x, y: S.y, t0: now, life: 160, a: S.aim, half: k === "bash" ? 0.79 : avatar ? 1.57 : 0.87, r: k === "bash" ? 2.2 : 1.9 });
    sfx(k === "bash" ? "bash" : "swing", k === "bash" ? 0.6 : 0.4);
  }
}

function tryRoll() {
  const now = performance.now();
  if (S.menu || !alive() || rollLeft() > 0.03 || now - S.lastRoll < 500) return;
  S.lastRoll = now;
  // Roll the way you are moving; standing still, roll toward the cursor.
  let [dx, dy] = moveKeys();
  if (!dx && !dy) { dx = Math.cos(S.aim); dy = Math.sin(S.aim); }
  S.rollDx = dx; S.rollDy = dy;
  S.rollUntil = now + ROLL.dur * 1000;
  send({ t: "roll" });
  sfx("roll", 0.6);
}

function moveKeys(): [number, number] {
  const k = S.keys;
  const dx = (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0);
  const dy = (k.has("s") || k.has("arrowdown") ? 1 : 0) - (k.has("w") || k.has("arrowup") ? 1 : 0);
  const len = Math.hypot(dx, dy);
  return len ? [dx / len, dy / len] : [0, 0];
}

// ---------- the loop ----------

let last = performance.now();
let lastInput = 0;

function loop(now: number) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const f = S.floor;
  if (!f || $("#game").hidden) return;
  const me = myRow();
  const state = me?.[6] ?? 0;

  // Your own character moves here first; the server only checks the result.
  if (state !== 2) {
    const [wx, wy] = toWorld(S.mouse.x, S.mouse.y);
    S.aim = Math.atan2(wy - S.y, wx - S.x);
    const pos = { x: S.x, y: S.y };
    if (now < S.rollUntil) {
      const v = ROLL.dist / ROLL.dur;
      moveCircle(f, S.locked, pos, S.rollDx * v * dt, S.rollDy * v * dt, 0.3);
      S.moving = true;
    } else {
      const [dx, dy] = moveKeys();
      const v = CLASSES.crusader.speed * (state === 1 ? 0.3 : 1);
      moveCircle(f, S.locked, pos, dx * v * dt, dy * v * dt, 0.3);
      S.moving = !!(dx || dy);
    }
    // If a door shut on top of us, the server will move us; do not fight it.
    if (!blocked(f, S.locked, pos.x, pos.y)) { S.x = pos.x; S.y = pos.y; }
    if (S.mouse.left) tryCast("basic");
  }
  if (now - lastInput > 1000 / INPUT_HZ && S.epoch) {
    lastInput = now;
    send({ t: "in", x: Math.round(S.x * 100) / 100, y: Math.round(S.y * 100) / 100, a: Math.round(S.aim * 100) / 100, e: S.epoch, mv: S.moving });
  }
  draw(now, dt);
}

setInterval(ping, 2000);

// ---------- drawing ----------

/** Rows for a moment in the past, blended between the two snapshots around it. */
function blend(rt: number, now: number) {
  const snaps = S.snaps;
  let a = snaps[0], b = snaps[0];
  for (const s of snaps) {
    if (s.ms <= rt) a = s;
    if (!s.done && s.ms <= rt) { s.done = true; for (const ev of s.ev) playEvent(ev, now); }
  }
  b = snaps[Math.min(snaps.length - 1, snaps.indexOf(a) + 1)] ?? a;
  const k = b.ms > a.ms ? Math.min(1, Math.max(0, (rt - a.ms) / (b.ms - a.ms))) : 0;
  return { a, b, k };
}

function draw(now: number, dt: number) {
  const f = S.floor!;
  const W = canvas.width, H = canvas.height, px = tilePx();
  ctx.imageSmoothingEnabled = false;
  if (!S.snaps.length) { ctx.fillStyle = VOID; ctx.fillRect(0, 0, W, H); return; }
  const sNow = serverNow();
  const { a, b, k } = blend(sNow - INTERP_MS, now);
  const meRow = b.p.get(S.me);
  const ghost = meRow?.[6] === 2;

  // Other players, blended; you, where your own browser has you.
  const players: { id: string; x: number; y: number; aim: number; row: PRow; mine: boolean }[] = [];
  for (const [id, rb] of b.p) {
    const ra = a.p.get(id) ?? rb;
    const mine = id === S.me;
    // A jump (a pull through a door, a new floor) is not blended.
    const jump = Math.hypot(rb[1] - ra[1], rb[2] - ra[2]) > 3;
    players.push({ id, mine, row: rb, x: mine ? S.x : jump ? rb[1] : ra[1] + (rb[1] - ra[1]) * k, y: mine ? S.y : jump ? rb[2] : ra[2] + (rb[2] - ra[2]) * k, aim: mine ? S.aim : rb[3] });
  }
  // The fog lifts from any room or corridor a player has stood in.
  for (const p of players) {
    if (p.row[6] === 2) continue;
    const reg = f.region[Math.floor(p.x) + Math.floor(p.y) * MAP_W];
    if (reg >= 0) S.seen.add(reg);
  }

  // The camera follows you, leaning toward the cursor. A ghost watches a friend.
  const watch = ghost ? players.find((p) => p.row[6] === 0) ?? players[0] : players.find((p) => p.mine);
  const lean = ghost ? [0, 0] : [(S.mouse.x - W / 2) / px * 0.12, (S.mouse.y - H / 2) / px * 0.12];
  const tx = (watch?.x ?? S.x) + lean[0], ty = (watch?.y ?? S.y) + lean[1];
  const ease = 1 - Math.exp(-dt * 12);
  if (Math.hypot(tx - camX, ty - camY) > 12) { camX = tx; camY = ty; } else { camX += (tx - camX) * ease; camY += (ty - camY) * ease; }
  S.shake *= Math.exp(-dt * 14);
  const shx = (Math.random() - 0.5) * S.shake * scale, shy = (Math.random() - 0.5) * S.shake * scale;

  ctx.fillStyle = VOID;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(Math.round(shx), Math.round(shy));

  // The floor, copied from the painting made when it loaded.
  const sx = camX * T - W / 2 / scale, sy = camY * T - H / 2 / scale;
  ctx.drawImage(S.map!, sx, sy, W / scale, H / scale, 0, 0, W, H);

  // Fog over rooms and corridors nobody has seen.
  ctx.fillStyle = VOID;
  const cover = (x: number, y: number, w: number, h: number) => { const [ax, ay] = toScreen(x, y); ctx.fillRect(Math.floor(ax), Math.floor(ay), Math.ceil(w * px) + 1, Math.ceil(h * px) + 1); };
  for (const r of f.rooms) if (!S.seen.has(r.id)) cover(r.x - 1, r.y - 2, r.w + 2, r.h + 3);
  for (const c of f.corridors) if (!S.seen.has(f.rooms.length + c.id)) { if (c.h === 3) cover(c.x, c.y - 2, c.w, c.h + 3); else cover(c.x - 1, c.y, c.w + 2, c.h); }

  // Shut doors.
  for (const room of S.locked) for (const [dx, dy] of S.doorTiles.get(room) ?? []) {
    const [ax, ay] = toScreen(dx, dy);
    ctx.fillStyle = "#6b3f24"; ctx.fillRect(ax, ay, px, px);
    ctx.fillStyle = "#8a5632"; ctx.fillRect(ax + scale, ay + scale, px - 2 * scale, px - 2 * scale);
    ctx.fillStyle = "#3b2a4a"; ctx.fillRect(ax + px / 2 - scale / 2, ay, scale, px);
    ctx.fillStyle = "#f2b33d"; ctx.fillRect(ax + 3 * scale, ay + 3 * scale, 2 * scale, 2 * scale); ctx.fillRect(ax + px - 5 * scale, ay + px - 5 * scale, 2 * scale, 2 * scale);
  }

  drawElevator(f, b.el, now);
  if (f.chest && S.seen.has(f.chest.room)) {
    const [cx, cy] = toScreen(f.chest.x, f.chest.y + 0.4);
    sprite(ctx, S.you?.chest ? "chest_full_open_anim_f2" : "chest_full_open_anim_f0", cx, cy, scale * 1.25);
  }

  // Aegis domes.
  for (const [id, z] of S.zones) {
    const left = 1 - (sNow - z.ms0) / (z.dur * 1000);
    if (left <= 0) { S.zones.delete(id); continue; }
    const [zx, zy] = toScreen(z.x, z.y);
    ctx.beginPath(); ctx.arc(zx, zy, z.r * px, 0, 7);
    ctx.fillStyle = "rgba(150, 205, 255, 0.20)"; ctx.fill();
    ctx.lineWidth = scale * 1.5; ctx.strokeStyle = `rgba(235, 247, 255, ${0.5 + 0.4 * Math.sin(now / 90)})`; ctx.stroke();
    ctx.beginPath(); ctx.arc(zx, zy, z.r * px - scale * 3, -Math.PI / 2, -Math.PI / 2 + left * 2 * Math.PI);
    ctx.strokeStyle = "#f2b33d"; ctx.lineWidth = scale; ctx.stroke();
  }

  drawTelegraphs(sNow, now);

  // Everyone and everything, from the back of the room to the front.
  const things: { y: number; draw: () => void }[] = [];
  for (const [id, rb] of b.e) {
    const ra = a.e.get(id);
    if (!ra && k < 1) continue;
    const x = ra ? ra[2] + (rb[2] - ra[2]) * k : rb[2], y = ra ? ra[3] + (rb[3] - ra[3]) * k : rb[3];
    things.push({ y, draw: () => drawEnemy(rb, ra, x, y, now) });
  }
  for (const p of players) if (p.row[6] !== 2) things.push({ y: p.y, draw: () => drawPlayer(p, now) });
  things.sort((m, n) => m.y - n.y);
  for (const t of things) t.draw();

  drawFx(now);
  ctx.restore();

  drawMinimap(f, players);
  updateHud(now, meRow, players);
}

function drawElevator(f: Floor, held: number, now: number) {
  if (!S.seen.has(f.elevator.room)) return;
  const px = tilePx();
  const [ex, ey] = toScreen(f.elevator.x, f.elevator.y);
  ctx.beginPath(); ctx.arc(ex, ey, 2.2 * px, 0, 7);
  ctx.fillStyle = "rgba(242, 179, 61, 0.16)"; ctx.fill();
  ctx.lineWidth = scale * 2; ctx.strokeStyle = "#f2b33d"; ctx.setLineDash([scale * 6, scale * 4]); ctx.lineDashOffset = -now / 60; ctx.stroke(); ctx.setLineDash([]);
  if (held > 0) { ctx.beginPath(); ctx.arc(ex, ey, 2.2 * px, -Math.PI / 2, -Math.PI / 2 + held * 2 * Math.PI); ctx.strokeStyle = "#fff6d6"; ctx.lineWidth = scale * 3; ctx.stroke(); }
  // An arrow pointing up: the way on.
  const bob = Math.sin(now / 300) * scale * 2;
  ctx.fillStyle = "#f2b33d"; ctx.strokeStyle = "#3b2a4a"; ctx.lineWidth = scale;
  ctx.beginPath();
  ctx.moveTo(ex, ey - px * 0.9 + bob); ctx.lineTo(ex + px * 0.7, ey - px * 0.1 + bob); ctx.lineTo(ex + px * 0.25, ey - px * 0.1 + bob);
  ctx.lineTo(ex + px * 0.25, ey + px * 0.7 + bob); ctx.lineTo(ex - px * 0.25, ey + px * 0.7 + bob); ctx.lineTo(ex - px * 0.25, ey - px * 0.1 + bob); ctx.lineTo(ex - px * 0.7, ey - px * 0.1 + bob);
  ctx.closePath(); ctx.fill(); ctx.stroke();
}

/** Enemy warnings: a red shape on the floor that fills up; it lands when it is full. */
function drawTelegraphs(sNow: number, now: number) {
  const px = tilePx();
  for (const [id, t] of S.tgs) {
    // Shown a little ahead, by the time your position takes to reach the server: be out when it is full.
    const prog = (sNow + S.rtt / 2 - t.ms0) / (t.dur * 1000);
    if (prog >= 1) {
      if (t.s !== "portal") S.fx.push({ kind: "ring", x: t.s === "line" ? t.x + Math.cos(t.a) * t.l / 2 : t.x, y: t.s === "line" ? t.y + Math.sin(t.a) * t.l / 2 : t.y, t0: now, life: 220, r: t.s === "circle" ? t.r : 1.2, colour: "#ff5a3c" });
      S.tgs.delete(id);
      continue;
    }
    const [x, y] = toScreen(t.x, t.y);
    const p = Math.max(0, prog);
    if (t.s === "portal") {
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.55);
      ctx.beginPath(); ctx.arc(0, 0, t.r * px * (0.4 + p * 0.9), 0, 7); ctx.fillStyle = "rgba(90, 60, 160, 0.55)"; ctx.fill();
      ctx.lineWidth = scale * 1.5; ctx.strokeStyle = "#c9a8ff"; ctx.setLineDash([scale * 3, scale * 3]); ctx.lineDashOffset = now / 30; ctx.stroke();
      ctx.restore();
      continue;
    }
    const base = "rgba(255, 90, 60, 0.16)", fill = "rgba(255, 90, 60, 0.50)";
    ctx.lineWidth = scale; ctx.strokeStyle = "#ff5a3c";
    const shape = (grow: number) => {
      ctx.beginPath();
      if (t.s === "circle") ctx.arc(x, y, t.r * px * grow, 0, 7);
      else if (t.s === "cone") { ctx.moveTo(x, y); ctx.arc(x, y, t.r * px * grow, t.a - t.h, t.a + t.h); ctx.closePath(); }
      else {
        const c = Math.cos(t.a), s = Math.sin(t.a), hw = (t.w / 2) * px, len = t.l * px * grow;
        ctx.moveTo(x - s * hw, y + c * hw); ctx.lineTo(x + c * len - s * hw, y + s * len + c * hw);
        ctx.lineTo(x + c * len + s * hw, y + s * len - c * hw); ctx.lineTo(x + s * hw, y - c * hw); ctx.closePath();
      }
    };
    shape(1); ctx.fillStyle = base; ctx.fill(); ctx.stroke();
    shape(p); ctx.fillStyle = fill; ctx.fill();
  }
}

function shadow(x: number, y: number, r: number) {
  ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.4, 0, 0, 7); ctx.fillStyle = "rgba(20, 10, 30, 0.35)"; ctx.fill();
}

function bar(x: number, y: number, w: number, frac: number, colour: string) {
  const h = scale * 2;
  ctx.fillStyle = "#3b2a4a"; ctx.fillRect(x - w / 2 - scale, y - scale, w + 2 * scale, h + 2 * scale);
  ctx.fillStyle = "#1c1226"; ctx.fillRect(x - w / 2, y, w, h);
  ctx.fillStyle = colour; ctx.fillRect(x - w / 2, y, Math.max(0, w * frac), h);
}

function drawEnemy(rb: ERow, ra: ERow | undefined, x: number, y: number, now: number) {
  const px = tilePx();
  const [sx, sy] = toScreen(x, y);
  const type = rb[1], state = rb[5];
  const feet = sy + ENEMY_RADIUS[type] * px;
  shadow(sx, feet, px * 0.38);
  const moving = !!ra && Math.hypot(rb[2] - ra[2], rb[3] - ra[3]) > 0.02;
  // Winding up: the enemy crouches, so you can read it from the body as well as the floor.
  const squash = state === 1 ? 0.8 + 0.06 * Math.sin(now / 40) : 1;
  sprite(ctx, frame(ENEMY_SPRITE[type], moving ? "run" : "idle", now, rb[0]), sx, feet, scale, Math.cos(rb[6]) < 0, squash);
  if (state === 4) for (let i = 0; i < 3; i++) {
    const an = now / 150 + (i * 2 * Math.PI) / 3;
    ctx.fillStyle = "#ffe066"; ctx.fillRect(sx + Math.cos(an) * px * 0.4 - scale, feet - px * 1.3 + Math.sin(an) * px * 0.12, scale * 2, scale * 2);
  }
  if (rb[4] < 1) bar(sx, feet - px * 1.6, px * 0.9, rb[4], "#d94b3d");
}

function drawPlayer(p: { id: string; x: number; y: number; aim: number; row: PRow; mine: boolean }, now: number) {
  const px = tilePx();
  const [sx, sy] = toScreen(p.x, p.y);
  const feet = sy + 0.4 * px;
  const colour = COLOURS[seatIndex(p.id)];
  const flags = p.row[7], downed = p.row[6] === 1, away = !(flags & 8);
  const rolling = p.mine ? now < S.rollUntil : !!(flags & 1);
  const moving = p.mine ? S.moving : !!(flags & 16);

  // A ring in the seat's colour, so you can find yourself and your friends in a crowd.
  ctx.beginPath(); ctx.ellipse(sx, feet, px * 0.48, px * 0.2, 0, 0, 7);
  ctx.lineWidth = scale * 1.5; ctx.strokeStyle = colour; ctx.stroke();
  shadow(sx, feet, px * 0.36);
  if (flags & 2) {
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, px * 1.6);
    glow.addColorStop(0, "rgba(255, 220, 110, 0.55)"); glow.addColorStop(1, "rgba(255, 220, 110, 0)");
    ctx.fillStyle = glow; ctx.fillRect(sx - px * 2, sy - px * 2, px * 4, px * 4);
  }
  ctx.globalAlpha = away ? 0.4 : 1;
  const flip = Math.cos(p.aim) < 0;
  if (downed) {
    spriteTurned(ctx, "knight_m_idle_anim_f0", sx, feet - px * 0.2, scale, Math.PI / 2, 12);
  } else if (rolling) {
    const spin = ((now % 300) / 300) * Math.PI * 2 * (flip ? -1 : 1);
    spriteTurned(ctx, "knight_m_run_anim_f1", sx, feet - px * 0.55, scale, spin, 12);
  } else {
    sprite(ctx, frame("knight_m", moving ? "run" : "idle", now), sx, feet, scale, flip);
    // The sword points where you aim, and sweeps across when you swing.
    const since = p.mine ? now - S.swingAt : 999;
    const sweep = since < 160 ? (since / 160 - 0.5) * 1.8 : 0;
    spriteTurned(ctx, "weapon_knight_sword", sx + Math.cos(p.aim) * px * 0.35, feet - px * 0.5 + Math.sin(p.aim) * px * 0.35, scale * 0.75, p.aim + Math.PI / 2 + sweep, 4);
  }
  ctx.globalAlpha = 1;

  if (downed) {
    // Revive progress, and the seconds left to reach them.
    ctx.beginPath(); ctx.arc(sx, sy, px * 0.9, -Math.PI / 2, -Math.PI / 2 + p.row[8] * 2 * Math.PI);
    ctx.strokeStyle = "#5dbb63"; ctx.lineWidth = scale * 2; ctx.stroke();
    label(String(p.row[9]), sx, feet - px * 1.5, "#ff6b5a", 1.3);
  }
  if (!p.mine) {
    label(S.seats[seatIndex(p.id)]?.name ?? "", sx, feet - px * 2.05, colour, 0.8);
    bar(sx, feet - px * 1.85, px * 0.9, p.row[4] / p.row[5], "#5dbb63");
  }
}

function label(text: string, x: number, y: number, colour: string, size = 1) {
  ctx.font = `700 ${Math.round(7 * scale * size)}px "Baloo 2", sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = scale * 1.6; ctx.strokeStyle = "#2b1d3a"; ctx.lineJoin = "round";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = colour; ctx.fillText(text, x, y);
}

function drawFx(now: number) {
  const px = tilePx();
  S.fx = S.fx.filter((e) => now - e.t0 < e.life);
  for (const e of S.fx) {
    const k = (now - e.t0) / e.life;
    const [x, y] = toScreen(e.x, e.y);
    if (e.kind === "slash") {
      ctx.beginPath(); ctx.arc(x, y, e.r! * px * (0.75 + 0.25 * k), e.a! - e.half!, e.a! + e.half!);
      ctx.lineWidth = px * 0.35 * (1 - k); ctx.strokeStyle = `rgba(255, 246, 214, ${0.9 * (1 - k)})`; ctx.lineCap = "round"; ctx.stroke(); ctx.lineCap = "butt";
    } else if (e.kind === "num") {
      label(e.text!, x, y - k * px * 0.9, e.colour!, (e.big ? 1.5 : 1.05) * (k < 0.15 ? 0.6 + k * 4 : 1));
    } else if (e.kind === "puff") {
      for (let i = 0; i < 6; i++) { const an = (i / 6) * 2 * Math.PI; ctx.fillStyle = `rgba(255, 246, 214, ${1 - k})`; const s = scale * 3 * (1 - k); ctx.fillRect(x + Math.cos(an) * px * 0.7 * k - s / 2, y + Math.sin(an) * px * 0.5 * k - s / 2, s, s); }
    } else if (e.kind === "ring") {
      ctx.beginPath(); ctx.arc(x, y, e.r! * px * (0.6 + 0.4 * k), 0, 7); ctx.lineWidth = scale * 3 * (1 - k); ctx.strokeStyle = e.colour!; ctx.globalAlpha = 1 - k; ctx.stroke(); ctx.globalAlpha = 1;
    } else if (e.kind === "bolt") {
      ctx.fillStyle = `rgba(255, 236, 150, ${1 - k})`; ctx.fillRect(x - scale * 2, y - px * 6, scale * 4, px * 6);
      ctx.beginPath(); ctx.arc(x, y, px * (0.4 + k), 0, 7); ctx.fillStyle = `rgba(255, 255, 255, ${0.8 * (1 - k)})`; ctx.fill();
    }
  }
}

/** The map: rooms you have seen, a question mark for the next ones, a dot for each player. */
function drawMinimap(f: Floor, players: { id: string; x: number; y: number; row: PRow }[]) {
  const dpr = window.devicePixelRatio || 1;
  const big = S.bigMap;
  // Fit the part of the grid this floor uses into the panel.
  let x0 = MAP_W, y0 = MAP_H, x1 = 0, y1 = 0;
  for (const r of f.rooms) { x0 = Math.min(x0, r.x - 2); y0 = Math.min(y0, r.y - 2); x1 = Math.max(x1, r.x + r.w + 2); y1 = Math.max(y1, r.y + r.h + 2); }
  const boxW = (big ? Math.min(900, innerWidth - 160) : 230) * dpr, boxH = (big ? Math.min(620, innerHeight - 200) : 170) * dpr;
  const u = Math.min(boxW / (x1 - x0), boxH / (y1 - y0)); // screen pixels per tile
  const w = (x1 - x0) * u, h = (y1 - y0) * u, pad = 10 * dpr;
  const ox = (big ? (canvas.width - w) / 2 : canvas.width - w - pad - 8 * dpr) - x0 * u, oy = (big ? (canvas.height - h) / 2 : pad + 8 * dpr) - y0 * u;
  ctx.fillStyle = "rgba(244, 233, 208, 0.94)"; ctx.strokeStyle = "#3b2a4a"; ctx.lineWidth = 3 * dpr;
  ctx.beginPath(); ctx.roundRect(ox + x0 * u - pad, oy + y0 * u - pad, w + 2 * pad, h + 2 * pad, 10 * dpr); ctx.fill(); ctx.stroke();
  const known = new Set<number>();
  for (const r of f.rooms) if (S.seen.has(r.id)) for (const l of r.links) known.add(l);
  for (const c of f.corridors) {
    if (!S.seen.has(f.rooms.length + c.id)) continue;
    ctx.fillStyle = "#b9a888"; ctx.fillRect(ox + c.x * u, oy + c.y * u, c.w * u, c.h * u);
  }
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = `700 ${Math.round(8 * u)}px "Baloo 2", sans-serif`;
  for (const r of f.rooms) {
    const seen = S.seen.has(r.id);
    if (!seen && !known.has(r.id)) continue;
    const st = S.rooms[r.id];
    ctx.fillStyle = !seen ? "rgba(59, 42, 74, 0.15)" : st === 1 ? "#d94b3d" : r.kind === "elevator" ? "#f2b33d" : r.kind === "chest" ? "#3a6fd8" : "#8c7b62";
    ctx.fillRect(ox + r.x * u, oy + r.y * u, r.w * u, r.h * u);
    ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = "#3b2a4a"; ctx.strokeRect(ox + r.x * u, oy + r.y * u, r.w * u, r.h * u);
    ctx.fillStyle = seen ? "#fff6d6" : "#3b2a4a";
    ctx.fillText(!seen ? "?" : r.kind === "elevator" ? "▲" : r.kind === "chest" ? "◆" : "", ox + (r.x + r.w / 2) * u, oy + (r.y + r.h / 2) * u + u * 0.6);
  }
  for (const p of players) {
    if (p.row[6] === 2) continue;
    ctx.beginPath(); ctx.arc(ox + p.x * u, oy + p.y * u, Math.max(4 * dpr, 1.6 * u), 0, 7);
    ctx.fillStyle = COLOURS[seatIndex(p.id)]; ctx.fill(); ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = "#fff6d6"; ctx.stroke();
  }
}

// ---------- the bars and buttons around the picture ----------

const SLOTS: [string, AbilityId | "roll" | "pot"][] = [["s-basic", "basic"], ["s-bash", "bash"], ["s-aegis", "aegis"], ["s-smite", "smite"], ["s-avatar", "avatar"], ["s-roll", "roll"], ["s-pot", "pot"]];

let alliesHtml = "";

function updateHud(now: number, me: PRow | undefined, players: { id: string; row: PRow }[]) {
  if (!me || !S.you) return;
  const c = CLASSES.crusader;
  $("#hp").style.width = `${(me[4] / me[5]) * 100}%`;
  $("#hptext").textContent = `${me[4]} / ${me[5]}`;
  $("#mana").style.width = `${(S.you.mana / c.mana) * 100}%`;
  $("#manatext").textContent = `${S.you.mana} / ${c.mana}`;
  $("#timer").textContent = fmtTime(Math.max(0, serverNow() - S.ms0));
  for (const [id, k] of SLOTS) {
    const el = $("#" + id);
    const total = k === "roll" ? ROLL.cd : k === "pot" ? 0 : ABILITY[k].cd;
    const left = k === "roll" ? rollLeft() : k === "pot" ? 0 : k === "basic" ? 0 : cdLeft(k);
    const short = k !== "roll" && k !== "pot" && S.you.mana < ABILITY[k].mana;
    el.style.setProperty("--cd", total ? String(Math.min(1, left / total)) : "0");
    el.classList.toggle("short", short || (k === "pot" && S.you.pot === 0));
    el.querySelector("i")!.textContent = left > 0.05 && k !== "basic" ? (left >= 10 ? String(Math.ceil(left)) : left.toFixed(1)) : "";
  }
  $("#potcount").textContent = `${S.you.pot}/${POTION.max}`;
  $("#flash").style.opacity = String(Math.max(0, 0.5 - (now - S.hurtAt) / 500));
  const allies = players.filter((p) => p.id !== S.me).map((p) => {
    const i = seatIndex(p.id), st = p.row[6];
    return `<li style="--c:${COLOURS[i]}"><b>${esc(S.seats[i]?.name ?? "")}</b><span class="mini"><span style="width:${(p.row[4] / p.row[5]) * 100}%"></span></span><small>${st === 1 ? "Down!" : st === 2 ? "Waiting for the next floor" : p.row[7] & 8 ? "" : "Away"}</small></li>`;
  }).join("");
  if (allies !== alliesHtml) $("#allies").innerHTML = alliesHtml = allies;
  const state = me[6];
  const f = S.floor!;
  const hint = $("#hint");
  let text = "";
  if (state === 1) text = `You are down. A friend can revive you by standing next to you. ${me[9]}`;
  else if (state === 2) text = "You will return at the next floor.";
  else if (f.chest && !S.you.chest && Math.hypot(S.x - f.chest.x, S.y - f.chest.y) < 1.8) text = "Press F to open the chest";
  else if (Math.hypot(S.x - f.elevator.x, S.y - f.elevator.y) < 2.2 && !S.locked.size) text = players.length > 1 ? "The lift leaves when everyone is on it" : "Going up…";
  else if (S.you.solo && roomAt(f, S.x, S.y) === 0 && S.floorNo === 1) text = "Alone, you hit harder and get one free revive.";
  hint.textContent = text;
  hint.hidden = !text;
}

// ---------- start ----------

async function openRoom() {
  const res = await fetch("/api/tower/rooms", { method: "POST" });
  const data = await res.json();
  if (!res.ok) return alert(data.error || "Could not open a room.");
  location.href = `/tower/?room=${data.code}`;
}

function start() {
  const nameInput = $<HTMLInputElement>("#name");
  nameInput.value = store.get("tower:name") || "";
  const saveName = () => { store.set("tower:name", nameInput.value.trim()); };
  nameInput.onchange = saveName;
  $("#open").onclick = () => { unlockSound(); saveName(); if (!nameInput.value.trim()) return void nameInput.focus(); void openRoom(); };
  $<HTMLFormElement>("#join").onsubmit = (e) => {
    e.preventDefault(); saveName();
    const code = $<HTMLInputElement>("#code").value.trim().toUpperCase();
    if (!nameInput.value.trim()) return void nameInput.focus();
    if (/^[A-Z0-9]{5}$/.test(code)) location.href = `/tower/?room=${code}`;
  };
  $("#start").onclick = () => { unlockSound(); send({ t: "start" }); };
  $("#copy").onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); toast("Link copied. Send it to your friends."); } catch { toast(location.href); }
  };
  $("#leave").onclick = leaveRoom;
  $("#menu-resume").onclick = () => openMenu(false);
  $("#menu-sound").onclick = () => { toggleMute(); $("#menu-sound").textContent = isMuted() ? "Sound: off" : "Sound: on"; };
  $("#menu-leave").onclick = leaveRoom;
  // Ending the run for everyone takes a second click, so it cannot happen by accident.
  $("#menu-end").onclick = () => {
    const b = $("#menu-end");
    if (b.textContent!.startsWith("Click again")) { send({ t: "end" }); openMenu(false); }
    else b.textContent = "Click again to end the run for everyone";
  };
  $("#menu-keys").append($(".keys").cloneNode(true));
  const lobbyName = $<HTMLInputElement>("#lobbyname");
  lobbyName.onchange = () => { store.set("tower:name", lobbyName.value.trim()); send({ t: "name", name: lobbyName.value }); };
  document.addEventListener("pointerdown", unlockSound, { once: true });

  // Small screens and touch-only devices get a note, not a broken game.
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches || innerWidth < 900) $("#small").hidden = false;

  const code = new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "";
  if (/^[A-Z0-9]{5}$/.test(code)) {
    S.code = code;
    lobbyName.value = store.get("tower:name") || "";
    show("lobby");
    void atlasReady.then(() => { resize(); connect(); requestAnimationFrame(loop); });
  } else show("front");
}

// For the automated checks in scripts and for poking at a live game from the console.
(window as any).tower = S;

start();
