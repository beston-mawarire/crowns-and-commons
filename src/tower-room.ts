// Tower Raid: one Durable Object per party. In the lobby it sleeps between messages.
// During a run it steps the fight 20 times a second and sends every browser a snapshot.
// The run is saved whenever a room is cleared, so losing the server's memory costs
// seconds, not the run.

import { DurableObject } from "cloudflare:workers";
import { ABILITY, CLASS_IDS, LAST_FLOOR, MAX_PLAYERS, TICK, World, type ClassId, type Save } from "./tower/sim";
import { versionOf, type Env } from "./worker";
import { ARTS, LEGENDS, MOD_NAME, type ArtId, type RoomMod } from "./tower/loot";

interface Seat { id: string; token: string; name: string; cls: ClassId }
interface Stored { code: string; phase: "lobby" | "run" | "over"; seats: Seat[]; save?: Save; result?: unknown }
interface Attachment { pid?: string }

/** A run with nobody connected for this long is ended, so the room stops costing anything. */
const EMPTY_RUN_MS = 3 * 60 * 1000;
/** A room nobody has touched for this long is deleted. */
const ROOM_LIFE_MS = 24 * 60 * 60 * 1000;

const cleanName = (raw: unknown) => String(raw ?? "").replace(/[^\p{L}\p{N} _.'-]/gu, "").trim().slice(0, 14) || "Raider";

export class TowerRoom extends DurableObject<Env> {
  private data: Stored | null | undefined = undefined;
  private world: World | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private emptySince = 0;

  private async load(): Promise<Stored | null> {
    if (this.data === undefined) this.data = (await this.ctx.storage.get<Stored>("room")) ?? null;
    // After a restart in the middle of a run, pick the run up from the last save.
    if (this.data?.phase === "run" && !this.world && this.data.save) {
      this.world = World.load(this.data.save);
      for (const ws of this.ctx.getWebSockets()) {
        const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
        if (pid) this.world.setConnected(pid, true);
      }
      this.startClock();
    }
    return this.data;
  }

  private async persist() {
    if (!this.data) return;
    if (this.world && this.data.phase === "run") this.data.save = this.world.save();
    await this.ctx.storage.put("room", this.data);
    await this.ctx.storage.setAlarm(Date.now() + ROOM_LIFE_MS);
  }

  private sockets(): [WebSocket, string][] {
    const out: [WebSocket, string][] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
      if (pid) out.push([ws, pid]);
    }
    return out;
  }

  private send(ws: WebSocket, msg: unknown) {
    try { ws.send(typeof msg === "string" ? msg : JSON.stringify(msg)); } catch { /* closing; webSocketClose tidies up */ }
  }

  private lobbyMessage() {
    const d = this.data!;
    const here = new Set(this.sockets().map(([, pid]) => pid));
    return { t: "lobby", code: d.code, phase: d.phase, players: d.seats.map((s) => ({ id: s.id, name: s.name, cls: s.cls, here: here.has(s.id) })), result: d.result ?? null };
  }

  private broadcastLobby() {
    const msg = JSON.stringify(this.lobbyMessage());
    for (const [ws] of this.sockets()) this.send(ws, msg);
  }

  // ---------- the clock ----------

  private startClock() {
    if (this.timer) return;
    this.emptySince = 0;
    this.timer = setInterval(() => this.tick(), TICK * 1000);
  }

  private stopClock() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private tick() {
    const w = this.world, d = this.data;
    if (!w || !d || d.phase !== "run") return this.stopClock();
    const now = Date.now();
    const socks = this.sockets();
    if (socks.length === 0) {
      this.emptySince ||= now;
      if (now - this.emptySince > EMPTY_RUN_MS) return void this.finish("dead");
    } else this.emptySince = 0;

    w.step(now);
    if (w.newFloor) {
      w.newFloor = false;
      const floor = JSON.stringify(w.full());
      for (const [ws] of socks) this.send(ws, floor);
    }
    const common = JSON.stringify(w.common(now));
    for (const [ws, pid] of socks) this.send(ws, `{"t":"s","c":${common},"y":${JSON.stringify(w.you(pid))}}`);
    if (w.dirty) { w.dirty = false; void this.persist(); }
    if (w.over) void this.finish(w.over);
  }

  private async finish(how: "dead" | "won" | "left") {
    const w = this.world, d = this.data;
    this.stopClock();
    if (!w || !d) return;
    d.phase = "over";
    d.result = { how, seed: w.seed, floor: w.floorNo, ms: Date.now() - w.ms0, players: w.results() };
    d.save = undefined;
    this.world = null;
    await this.persist();
    this.broadcastLobby();
  }

  // ---------- requests ----------

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/create" && request.method === "POST") {
      if (await this.load()) return new Response("exists", { status: 409 });
      this.data = { code: url.searchParams.get("code") ?? "", phase: "lobby", seats: [] };
      await this.persist();
      return new Response("ok");
    }
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({} satisfies Attachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let m: any;
    try { m = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)); } catch { return; }
    if (!m || typeof m.t !== "string") return;
    const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
    const w = this.world;

    // The frequent messages first: they need nothing from storage once a run is going.
    if (pid && w) {
      if (m.t === "in") return w.input(pid, m);
      if (m.t === "ping") return this.send(ws, { t: "pong", c: m.c, s: Date.now() });
      if (m.t === "cast") return void (m.k in ABILITY && w.cast(pid, m.k, +m.a, +m.x, +m.y, +m.rt, +m.ch || 0));
      if (m.t === "chan") return void (m.k in ABILITY && w.channel(pid, m.k, !!m.on, +m.x, +m.y));
      if (m.t === "roll") return w.roll(pid);
      if (m.t === "act") return w.act(pid);
      if (m.t === "recall") return w.recall(pid);
      if (m.t === "skill") return w.skill(pid, m.k, String(m.what));
      if (m.t === "give") return w.giveGold(pid, String(m.to), +m.n);
      if (m.t === "givepot") return w.givePotion(pid, String(m.to), String(m.kind));
      if (m.t === "charm") return w.charmPick(pid, String(m.pick));
      if (m.t === "draw") return w.drawing(pid, !!m.on);
      if (m.t === "rite") return w.riteVote(pid, !!m.yes);
      if (m.t === "devcmd") return w.dev(pid, String(m.cmd), String(m.arg ?? ""));
      if (m.t === "orb") return w.orb(pid);
      if (m.t === "herald") return w.herald(pid);
      if (m.t === "drop") return m.slot === "weapon" || m.slot === "offhand" || m.slot === "armour" || m.slot === "helm" ? w.drop(pid, m.slot) : undefined;
      if (m.t === "pot") return w.potion(pid, m.k === "mp" ? "mp" : "hp");
      if (m.t === "buy") return w.buy(pid, String(m.item));
      if (m.t === "quest") return w.questAct(pid);
      if (m.t === "pick") return w.pick(pid, +m.id, Math.floor(+m.i), !!m.sell, !!m.keep);
      if (m.t === "bag") return w.bagAct(pid, Math.floor(+m.i), String(m.a));
      if (m.t === "sync") return w.sync(pid);
    }
    if (m.t === "ping") return this.send(ws, { t: "pong", c: m.c, s: Date.now() });

    const d = await this.load();
    const fail = (message: string) => this.send(ws, { t: "error", message });
    if (!d) return fail("There is no room with that code.");

    if (m.t === "hello") {
      let seat = d.seats.find((s) => s.token === m.token);
      if (!seat) {
        if (d.seats.length >= MAX_PLAYERS) return fail("This room is full: four players at most.");
        const cls: ClassId = CLASS_IDS.includes(m.cls) ? m.cls : "crusader";
        seat = { id: crypto.randomUUID().slice(0, 8), token: crypto.randomUUID(), name: cleanName(m.name), cls };
        d.seats.push(seat);
        // Someone arriving in the middle of a run watches until the next floor.
        if (d.phase === "run" && this.world) this.world.addPlayer(seat.id, seat.name, seat.cls, true);
      }
      ws.serializeAttachment({ pid: seat.id } satisfies Attachment);
      this.send(ws, { t: "welcome", id: seat.id, token: seat.token, version: versionOf(this.env) });
      // Who is who (and which class this player is) goes first, so the browser builds the right ability bar for the floor that follows.
      this.send(ws, this.lobbyMessage());
      if (this.world) {
        this.world.setConnected(seat.id, true);
        this.send(ws, this.world.full());
      }
      await this.persist();
      return this.broadcastLobby();
    }

    if (!pid) return fail("Say hello first.");
    const seat = d.seats.find((s) => s.id === pid);
    if (!seat) return;

    if (m.t === "name" && d.phase !== "run") {
      seat.name = cleanName(m.name);
    } else if (m.t === "class" && d.phase !== "run" && CLASS_IDS.includes(m.cls)) {
      seat.cls = m.cls;
    } else if (m.t === "start" && d.phase !== "run") {
      const here = new Set(this.sockets().map(([, id]) => id));
      d.seats = d.seats.filter((s) => here.has(s.id));
      d.phase = "run";
      d.result = undefined;
      // On a developer's machine only (DEV_TOOLS in .dev.vars), a run may start on a later floor.
      const dev = (this.env as { DEV_TOOLS?: string }).DEV_TOOLS === "1";
      const firstFloor = dev && m.floor >= 1 && m.floor <= (m.old ? LAST_FLOOR : 9) ? Math.floor(m.floor) : 1;
      // Anyone may name the tower's seed: the same seed builds the same floors, rooms and chests.
      this.world = new World(m.seed > 0 && m.seed <= 0xffffffff ? Math.floor(m.seed) : crypto.getRandomValues(new Uint32Array(1))[0] || 1, firstFloor, Date.now(), !(dev && m.old), !!(dev && m.alt));
      // Developer's machine only: every fight room gets one modifier, for looking at it.
      if (dev && typeof m.mod === "string" && m.mod in MOD_NAME) this.world.mods = this.world.floor.rooms.map((r, i) => (r.kind === "combat" && this.world!.rewards[i] !== "champion" ? (m.mod as RoomMod) : ""));
      // Developer's machine only: every fight but a fork's is already won, for walking straight to a shrine or a fork.
      if (dev && m.open) this.world.floor.rooms.forEach((r, i) => { if (r.kind === "combat" && !this.world!.floor.fork?.includes(i)) this.world!.roomState[i] = 2; });
      for (const s of d.seats) {
        const p = this.world.addPlayer(s.id, s.name, s.cls);
        // Developer's machine only: a tough test player, for looking at late floors.
        if (dev && m.tough) { p.taken = 0.25; p.takenUntil = 1e9; }
      }
      // Developer's machine only: this floor's quest giver offers the named quest, for looking at it.
      if (dev && typeof m.quest === "string" && this.world.floor.quest) {
        (this.world as unknown as { chooseQuest(): void }).chooseQuest();
        const q = this.world.quest;
        if (q) { q.kind = m.quest as typeof q.kind; q.need = m.quest === "potions" || m.quest === "adventurer" ? 3 : 0; }
      }
      if (firstFloor > 1 && m.boss) this.world.toBossDoor();
      // Developer's machine only: start beside a place on an open floor ("gate", "goal", "shop"), for looking at it.
      if (dev && typeof m.at === "string") this.world.devGo(m.at);
      // Developer's machine only: start with some experience and gold, for looking at level-ups, shrines and slot machines.
      if (dev && m.xp > 0) (this.world as unknown as { gainXp(n: number): void }).gainXp(+m.xp);
      if (dev && m.gold > 0) for (const p of this.world.players.values()) p.gold = +m.gold;
      // Developer's machine only: start wearing the named Legendaries ("fan,grace").
      if (dev && typeof m.legend === "string") for (const p of this.world.players.values()) {
        for (const id of m.legend.split(",")) { const lg = LEGENDS.find((l) => l.id === id); if (lg) p.gear[lg.slot] = { slot: lg.slot, rarity: 3, name: lg.name, stats: [...(lg.stats ?? [])], legend: lg.id }; }
        (this.world as unknown as { recalc(p: unknown): void }).recalc(p);
      }
      // Developer's machine only: start holding a weapon of the named style ("rapier").
      if (dev && typeof m.art === "string" && m.art in ARTS) for (const p of this.world.players.values()) {
        if (ARTS[m.art as ArtId].cls !== p.cls) continue;
        p.gear.weapon = { slot: "weapon", rarity: 2, name: `Test, ${ARTS[m.art as ArtId].name}`, stats: [["basic", 10]], art: m.art as ArtId, look: ARTS[m.art as ArtId].look };
        (this.world as unknown as { recalc(p: unknown): void }).recalc(p);
      }
      if (dev && m.kit) for (const p of this.world.players.values()) { p.keys = 3; p.orbs = 3; p.heraldKeys = 1; }
      this.world.newFloor = false;
      const floor = JSON.stringify(this.world.full());
      this.broadcastLobby();
      for (const [sock] of this.sockets()) this.send(sock, floor);
      this.startClock();
    } else if (m.t === "leave") {
      // Back to the main menu. In a run, the others fight on without this player.
      d.seats = d.seats.filter((s) => s.id !== pid);
      ws.serializeAttachment({} satisfies Attachment);
      if (d.phase === "run" && this.world) {
        this.world.removePlayer(pid);
        if (this.world.players.size === 0) return void (await this.finish("left"));
      }
    } else if (m.t === "end" && d.phase === "run") {
      // Anyone can call the climb off for the whole party: everyone goes back to the room.
      return void (await this.finish("left"));
    } else return;
    await this.persist();
    this.broadcastLobby();
  }

  async webSocketClose(ws: WebSocket) { await this.dropped(ws); }
  async webSocketError(ws: WebSocket) { await this.dropped(ws); }

  private async dropped(ws: WebSocket) {
    const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
    const d = await this.load();
    if (!d || !pid) return;
    const stillHere = this.ctx.getWebSockets().some((o) => o !== ws && (o.deserializeAttachment() as Attachment | null)?.pid === pid);
    if (stillHere) return;
    this.world?.setConnected(pid, false);
    this.broadcastLobby();
  }

  /** The room's only alarm: delete it a day after it was last used. */
  async alarm() {
    if (this.timer) return void (await this.ctx.storage.setAlarm(Date.now() + ROOM_LIFE_MS));
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, "This room has closed.");
    await this.ctx.storage.deleteAll();
    this.data = null;
  }
}
