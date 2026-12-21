// Tower Raid: the fight itself. One World is one party's run. The server steps it 20 times
// a second and is the only judge of what happened. No browser or server code in here,
// so the same file runs on the server and in the tests.
//
// Lag rules (see the design document, "Handling lag"):
//  - a player's own position comes from their browser and is only checked for speed and walls;
//  - a player's attack is judged against where the enemies were on that player's screen;
//  - an enemy's attack is judged against the player's last reported position, and a roll
//    the player saw succeed, succeeds.

import { blocked, clearLine, makeFloor, moveCircle, roomAt, touches, type Floor, type Room } from "./floor";
import { mix, pick, rng32, type Rng } from "./rng";

/** Seconds per step of the simulation. */
export const TICK = 0.05;
/** The test build ends after this many floors. */
export const LAST_FLOOR = 4;
/** Most players in a room. */
export const MAX_PLAYERS = 4;

export type ClassId = "crusader";
export type AbilityId = "basic" | "bash" | "aegis" | "smite" | "avatar";
export const ABILITIES: AbilityId[] = ["basic", "bash", "aegis", "smite", "avatar"];

/** Class numbers on floor 1 with starting gear. */
export const CLASSES = {
  crusader: { hp: 150, mana: 80, armour: 40, speed: 4.8, weapon: 14, threat: 2, block: 0.25 },
} as const;

/** Mana cost and cooldown (seconds) of each ability. */
export const ABILITY = {
  basic: { mana: 0, cd: 0.6 },
  bash: { mana: 20, cd: 6 },
  aegis: { mana: 40, cd: 18 },
  smite: { mana: 30, cd: 14 },
  avatar: { mana: 0, cd: 90 },
} as const;

/** The dodge roll: 4 m in 0.3 s, nothing can hit you meanwhile, 3 s between rolls. */
export const ROLL = { dist: 4, dur: 0.3, cd: 3 };
/** Extra time after a roll in which a hit still misses, to cover lag. */
const ROLL_GRACE = 0.15;
/** How far back, in milliseconds, the server will rewind enemies for a player's attack. */
const MAX_REWIND_MS = 300;

/** Mana regained per second, and per basic attack that lands. */
const MANA_REGEN = 2;
const MANA_PER_HIT = 4;
/** Reach and half-width (radians) of the sword swing; the Avatar widens it to a half circle. */
const SWING = { range: 1.9, half: (50 * Math.PI) / 180, avatarHalf: Math.PI / 2 };
/** Shield Bash: 80% weapon damage + 50% of armour, in an arc; pushes, stuns and taunts. */
const BASH = { range: 2.2, half: Math.PI / 4, weapon: 0.8, armour: 0.5, push: 2, stun: 0.6, taunt: 3 };
/** Aegis: a 3 m dome for 3 s; then +30% armour for 4 s. */
const AEGIS = { r: 3, dur: 3, armour: 1.3, buff: 4 };
/** Smite: 350% weapon damage to one enemy near the cursor. */
const SMITE = { reach: 2.8, pick: 1.6, mult: 3.5 };
/** Justice Avatar: 4 s invulnerable, taunts everything within 10 m. */
const AVATAR = { dur: 4, taunt: 10 };
/** Enemy hitboxes are this much larger against player attacks. */
const GENEROUS = 0.3;
/** Critical hits: chance and multiplier. */
const CRIT = { chance: 0.05, mult: 1.5 };

/** Going down: seconds to bleed out, less each time on the same floor, never under the minimum. */
const DOWN = { bleed: 15, less: 3, min: 6, reach: 1.5, revive: 2.5, hp: 0.3, crawl: 0.3 };
/** Health a ghost returns with at the next floor. */
const GHOST_HP = 0.5;
/** Playing alone: more damage, and one free revive. */
const SOLO = { dmg: 1.2, reviveHp: 0.4 };
/** A health potion heals this share of full health; a player carries at most 3. */
export const POTION = { heal: 0.35, max: 3 };
/** Seconds a disconnected player's place is held. */
const HOLD = 120;

/** Growth per floor, and per player (index = players - 1). */
const HP_PER_FLOOR = 1.18;
const DMG_PER_FLOOR = 1.12;
const COUNT_BY_PLAYERS = [1, 1.35, 1.7, 2.0];
const HP_BY_PLAYERS = [1, 1.15, 1.3, 1.45];

export type EnemyType = "goblin" | "orc" | "shaman";
export const ENEMY_TYPES: EnemyType[] = ["goblin", "orc", "shaman"];
/** Enemy numbers on floor 1. `cost` is what it takes from a room's budget. */
export const ENEMIES = {
  /** Chaser: runs at you and lunges. */
  goblin: { hp: 30, speed: 3.5, r: 0.4, cost: 1, dmg: 8, warn: 0.8, rest: 1.2 },
  /** Charger: lines you up and dashes. */
  orc: { hp: 60, speed: 2.7, r: 0.45, cost: 3, dmg: 14, warn: 0.8, rest: 3.5 },
  /** Caster: keeps away and drops a blast where you stand. */
  shaman: { hp: 40, speed: 2.5, r: 0.4, cost: 3, dmg: 12, warn: 1.0, rest: 3.5 },
} as const;
const LUNGE = { start: 1.5, reach: 2.2, half: (35 * Math.PI) / 180, hop: 0.9 };
const CHARGE = { start: 8, len: 9, width: 1.2, time: 0.25 };
const BLAST = { r: 1.7, near: 3.5, far: 7.5 };
/** Seconds a portal shows before enemies step out of it. */
const PORTAL = 1;
/** The next wave comes when this share of the current one is dead, or after this many seconds. */
const NEXT_WAVE = { dead: 0.7, after: 12 };
/** Seconds everyone must stand on the elevator. */
const ELEVATOR = { r: 2.2, hold: 1 };

export type PlayerState = "alive" | "downed" | "ghost";

export interface Player {
  id: string;
  name: string;
  cls: ClassId;
  x: number;
  y: number;
  aim: number;
  hp: number;
  maxHp: number;
  mana: number;
  state: PlayerState;
  conn: boolean;
  goneAt: number;
  /** Time each ability is ready again. */
  ready: Record<AbilityId, number>;
  rollReady: number;
  rollUntil: number;
  invulnUntil: number;
  avatarUntil: number;
  armourUntil: number;
  bleedLeft: number;
  revive: number;
  downs: number;
  soloRevive: boolean;
  potions: number;
  gotChest: boolean;
  /** Goes up whenever the server moves the player; older position reports are ignored. */
  epoch: number;
  lastInput: number;
  moving: boolean;
  stats: { dmg: number; taken: number; kills: number; downs: number; revives: number };
}

interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  room: number;
  state: "chase" | "wind" | "dash" | "rest" | "stun";
  until: number;
  face: number;
  target: string | null;
  retarget: number;
  taunt: string | null;
  tauntUntil: number;
  ready: number;
  tg: number;
  hitBy: Map<string, number>;
  vx: number;
  vy: number;
  pushUntil: number;
}

interface Telegraph {
  id: number;
  shape: "cone" | "line" | "circle" | "portal";
  x: number;
  y: number;
  a: number;
  r: number;
  l: number;
  w: number;
  half: number;
  ms0: number;
  dur: number;
  end: number;
  dmg: number;
  src: number;
  spawn?: EnemyType;
  room: number;
}

interface Zone { id: number; x: number; y: number; r: number; until: number; ms0: number }

/** Room states sent to browsers: 0 untouched, 1 fight under way, 2 cleared. */
export type RoomState = 0 | 1 | 2;

export interface Save {
  seed: number;
  floor: number;
  ms0: number;
  cleared: number[];
  players: { id: string; name: string; cls: ClassId; hp: number; potions: number; state: PlayerState; soloRevive: boolean; gotChest: boolean; stats: Player["stats"] }[];
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export class World {
  floor: Floor;
  floorNo: number;
  time = 0;
  players = new Map<string, Player>();
  enemies: Enemy[] = [];
  telegraphs: Telegraph[] = [];
  zones: Zone[] = [];
  roomState: RoomState[] = [];
  locked = new Set<number>();
  /** Things everyone should hear about since the last snapshot. */
  events: any[] = [];
  /** Things only one player should hear about. */
  priv = new Map<string, any[]>();
  over: null | "dead" | "won" = null;
  /** True when something worth saving happened (a room cleared, a new floor). */
  dirty = false;
  /** True when browsers need the whole floor sent again. */
  newFloor = false;
  private rng: Rng;
  private nextId = 1;
  private waves = new Map<number, { left: number; size: number; started: number; pending: number }>();
  private fields = new Map<string, Int16Array>();
  private history: { ms: number; pos: Map<number, [number, number]> }[] = [];
  private elevatorHeld = 0;
  private nowMs = 0;

  constructor(public seed: number, floorNo = 1, public ms0 = 0) {
    this.floorNo = floorNo;
    this.floor = makeFloor(seed, floorNo);
    this.roomState = this.floor.rooms.map(() => 0);
    this.rng = rng32(mix(seed, 977, floorNo));
  }

  // ---------- players ----------

  addPlayer(id: string, name: string, cls: ClassId, asGhost = false): Player {
    const c = CLASSES[cls];
    const p: Player = {
      id, name, cls, x: 0, y: 0, aim: 0, hp: c.hp, maxHp: c.hp, mana: c.mana, state: asGhost ? "ghost" : "alive", conn: true, goneAt: 0,
      ready: { basic: 0, bash: 0, aegis: 0, smite: 0, avatar: 0 }, rollReady: 0, rollUntil: 0, invulnUntil: 0, avatarUntil: 0, armourUntil: 0,
      bleedLeft: 0, revive: 0, downs: 0, soloRevive: true, potions: 1, gotChest: false, epoch: 1, lastInput: 0, moving: false,
      stats: { dmg: 0, taken: 0, kills: 0, downs: 0, revives: 0 },
    };
    this.players.set(id, p);
    this.place(p, this.players.size - 1);
    return p;
  }

  /** Put a player at the floor's start, a little apart from the others. */
  private place(p: Player, slot: number) {
    const a = (slot * Math.PI) / 2;
    this.teleport(p, this.floor.spawn.x + Math.cos(a) * 1.2, this.floor.spawn.y + Math.sin(a) * 1.2);
  }

  /** The server moves a player. Their browser is told, and older position reports are ignored. */
  private teleport(p: Player, x: number, y: number) {
    p.x = x; p.y = y; p.epoch++;
    this.tell(p.id, { k: "tp", x: round2(x), y: round2(y), e: p.epoch });
  }

  private tell(id: string, ev: any) {
    let list = this.priv.get(id);
    if (!list) this.priv.set(id, (list = []));
    list.push(ev);
  }

  /** A player leaves the run for good. The fight carries on for the others, scaled to the smaller party. */
  removePlayer(id: string) {
    if (!this.players.delete(id)) return;
    this.priv.delete(id);
    for (const e of this.enemies) { if (e.target === id) e.target = null; if (e.taunt === id) e.taunt = null; }
    this.events.push({ k: "left", id });
  }

  setConnected(id: string, conn: boolean) {
    const p = this.players.get(id);
    if (!p) return;
    p.conn = conn;
    p.goneAt = this.time;
    p.lastInput = this.time;
  }

  private get solo() { return this.players.size === 1; }
  private speedOf(p: Player) { return CLASSES[p.cls].speed * (p.state === "downed" ? DOWN.crawl : 1); }
  private armourOf(p: Player) { return CLASSES[p.cls].armour * (this.time < p.armourUntil ? AEGIS.armour : 1); }
  /** Can enemies see and hurt this player? */
  private inPlay(p: Player) { return p.state === "alive" && p.conn; }

  /** A browser reports where its player is. Checked for speed and walls only. */
  input(id: string, m: { x: number; y: number; a: number; e: number; mv?: boolean }) {
    const p = this.players.get(id);
    if (!p || p.state === "ghost" || m.e !== p.epoch) return;
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y) || !Number.isFinite(m.a)) return;
    const dt = Math.min(0.5, Math.max(TICK, this.time - p.lastInput));
    const rolling = this.time < p.rollUntil;
    const allowed = this.speedOf(p) * 1.1 * dt + (rolling ? ROLL.dist : 0) + 0.35;
    const moved = Math.hypot(m.x - p.x, m.y - p.y);
    if (moved > allowed || touches(this.floor, this.locked, m.x, m.y, 0.2)) {
      // Too fast or inside a wall: put them back where the server last had them.
      this.teleport(p, p.x, p.y);
      return;
    }
    p.x = m.x; p.y = m.y; p.aim = m.a; p.moving = !!m.mv; p.lastInput = this.time;
  }

  /** Dodge roll. The browser moves the player; the server only starts the clock on it. */
  roll(id: string) {
    const p = this.players.get(id);
    if (!p || p.state !== "alive" || this.time < p.rollReady - 0.1) return;
    p.rollReady = this.time + ROLL.cd;
    p.rollUntil = this.time + ROLL.dur + ROLL_GRACE;
    this.events.push({ k: "roll", id });
  }

  potion(id: string) {
    const p = this.players.get(id);
    if (!p || p.state !== "alive" || p.potions < 1 || p.hp >= p.maxHp) return;
    p.potions--;
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * POTION.heal);
    this.events.push({ k: "heal", id });
  }

  /** The interact key: open the chest if it is close. */
  act(id: string) {
    const p = this.players.get(id);
    const chest = this.floor.chest;
    if (!p || p.state !== "alive" || !chest || p.gotChest) return;
    if (Math.hypot(p.x - chest.x, p.y - chest.y) > 1.8) return;
    p.gotChest = true;
    p.potions = Math.min(POTION.max, p.potions + 1);
    this.tell(id, { k: "loot", what: "potion" });
  }

  // ---------- player attacks ----------

  /** Where the enemies were at a moment in the past (no further back than the rewind limit). */
  private enemiesAt(rtMs: number): Map<number, [number, number]> | null {
    const want = Math.max(this.nowMs - MAX_REWIND_MS, Math.min(this.nowMs, rtMs || this.nowMs));
    let best: { ms: number; pos: Map<number, [number, number]> } | null = null;
    for (const h of this.history) if (!best || Math.abs(h.ms - want) < Math.abs(best.ms - want)) best = h;
    return best ? best.pos : null;
  }

  /**
   * A player uses an ability. `aim` is the angle to the cursor, (tx, ty) the cursor's place in the world,
   * and `rtMs` the server time the player's screen was showing when they pressed the key.
   */
  cast(id: string, k: AbilityId, aim: number, tx: number, ty: number, rtMs: number) {
    const p = this.players.get(id);
    if (!p || p.state !== "alive" || !ABILITY[k] || !Number.isFinite(aim)) return;
    if (this.time < p.ready[k] - 0.08 || p.mana < ABILITY[k].mana) return;
    const c = CLASSES[p.cls];
    const past = this.enemiesAt(rtMs);
    const posOf = (e: Enemy): [number, number] => past?.get(e.id) ?? [e.x, e.y];
    const inArc = (e: Enemy, range: number, half: number) => {
      const [ex, ey] = posOf(e);
      const d = Math.hypot(ex - p.x, ey - p.y);
      if (d > range + ENEMIES[e.type].r + GENEROUS) return false;
      return d < 0.8 || angDiff(Math.atan2(ey - p.y, ex - p.x), aim) <= half + 0.15;
    };
    p.aim = aim;

    if (k === "smite") {
      // Nothing under the cursor: the key does nothing and costs nothing.
      let best: Enemy | null = null, bd = SMITE.pick;
      for (const e of this.enemies) {
        const [ex, ey] = posOf(e);
        const d = Math.hypot(ex - tx, ey - ty);
        if (d <= bd && Math.hypot(ex - p.x, ey - p.y) <= SMITE.reach + ENEMIES[e.type].r + GENEROUS) { best = e; bd = d; }
      }
      if (!best) return;
      this.spend(p, k);
      this.events.push({ k: "cast", id, a: "smite", x: round2(best.x), y: round2(best.y) });
      this.hitEnemy(best, c.weapon * SMITE.mult, p);
      return;
    }

    this.spend(p, k);
    this.events.push({ k: "cast", id, a: k, ang: round2(aim), x: round2(p.x), y: round2(p.y) });

    if (k === "basic") {
      const half = this.time < p.avatarUntil ? SWING.avatarHalf : SWING.half;
      let landed = false;
      for (const e of [...this.enemies]) if (inArc(e, SWING.range, half)) { this.hitEnemy(e, c.weapon, p); landed = true; }
      if (landed) p.mana = Math.min(c.mana, p.mana + MANA_PER_HIT);
    } else if (k === "bash") {
      const dmg = c.weapon * BASH.weapon + this.armourOf(p) * BASH.armour;
      for (const e of [...this.enemies]) {
        if (!inArc(e, BASH.range, BASH.half)) continue;
        const a = Math.atan2(e.y - p.y, e.x - p.x);
        e.vx = (Math.cos(a) * BASH.push) / 0.15; e.vy = (Math.sin(a) * BASH.push) / 0.15; e.pushUntil = this.time + 0.15 + TICK / 2;
        this.stun(e, BASH.stun);
        e.taunt = p.id; e.tauntUntil = this.time + BASH.taunt;
        this.hitEnemy(e, dmg, p);
      }
    } else if (k === "aegis") {
      const z: Zone = { id: this.nextId++, x: p.x, y: p.y, r: AEGIS.r, until: this.time + AEGIS.dur, ms0: this.nowMs };
      this.zones.push(z);
      p.armourUntil = this.time + AEGIS.dur + AEGIS.buff;
      this.events.push({ k: "zone", id: z.id, x: round2(z.x), y: round2(z.y), r: z.r, ms0: z.ms0, dur: AEGIS.dur });
    } else if (k === "avatar") {
      p.invulnUntil = p.avatarUntil = this.time + AVATAR.dur;
      for (const e of this.enemies) if (Math.hypot(e.x - p.x, e.y - p.y) <= AVATAR.taunt) { e.taunt = p.id; e.tauntUntil = this.time + AVATAR.dur; }
    }
  }

  private spend(p: Player, k: AbilityId) {
    p.mana -= ABILITY[k].mana;
    p.ready[k] = this.time + ABILITY[k].cd;
  }

  private stun(e: Enemy, secs: number) {
    this.cancelTelegraph(e);
    e.state = "stun";
    e.until = this.time + secs;
  }

  private cancelTelegraph(e: Enemy) {
    if (!e.tg) return;
    const i = this.telegraphs.findIndex((t) => t.id === e.tg);
    if (i >= 0) { this.telegraphs.splice(i, 1); this.events.push({ k: "tgx", id: e.tg }); }
    e.tg = 0;
  }

  private hitEnemy(e: Enemy, base: number, by: Player) {
    const crit = this.rng() < CRIT.chance;
    const dmg = Math.round(base * (this.solo ? SOLO.dmg : 1) * (crit ? CRIT.mult : 1));
    e.hp -= dmg;
    e.hitBy.set(by.id, this.time);
    by.stats.dmg += dmg;
    this.events.push({ k: "dmg", e: e.id, n: dmg, c: crit ? 1 : 0, x: round2(e.x), y: round2(e.y) });
    if (e.hp <= 0) {
      this.cancelTelegraph(e);
      this.enemies.splice(this.enemies.indexOf(e), 1);
      by.stats.kills++;
      this.events.push({ k: "die", e: e.id, x: round2(e.x), y: round2(e.y), ty: ENEMY_TYPES.indexOf(e.type) });
    }
  }

  // ---------- damage to players ----------

  private hurt(p: Player, base: number, fromX: number, fromY: number) {
    if (!this.inPlay(p)) return;
    if (this.time < p.rollUntil) return void this.events.push({ k: "dodge", id: p.id });
    if (this.time < p.invulnUntil || this.zones.some((z) => Math.hypot(p.x - z.x, p.y - z.y) <= z.r)) return void this.events.push({ k: "safe", id: p.id });
    const c = CLASSES[p.cls];
    const armour = this.armourOf(p);
    let dmg = base * (1 - armour / (armour + 100 + 15 * this.floorNo));
    // The Crusader blocks a quarter of hits from the front, taking a quarter of the damage.
    const front = angDiff(Math.atan2(fromY - p.y, fromX - p.x), p.aim) < Math.PI / 2;
    const blockedHit = front && this.rng() < c.block;
    if (blockedHit) dmg *= 0.25;
    dmg = Math.max(1, Math.round(dmg));
    p.hp -= dmg;
    p.stats.taken += dmg;
    this.events.push({ k: "hurt", id: p.id, n: dmg, b: blockedHit ? 1 : 0 });
    if (p.hp > 0) return;
    p.hp = 0;
    p.stats.downs++;
    if (this.solo) {
      // Alone there is nobody to revive you: one free revive, then the run is over.
      if (p.soloRevive) { p.soloRevive = false; p.hp = Math.round(p.maxHp * SOLO.reviveHp); p.invulnUntil = this.time + 2; this.events.push({ k: "up", id: p.id }); }
      else p.state = "ghost";
      return;
    }
    p.state = "downed";
    p.bleedLeft = Math.max(DOWN.min, DOWN.bleed - DOWN.less * p.downs);
    p.downs++;
    p.revive = 0;
    this.events.push({ k: "down", id: p.id });
  }

  // ---------- the step ----------

  step(nowMs: number) {
    if (this.over) return;
    this.nowMs = nowMs;
    this.time += TICK;
    if (Math.round(this.time / TICK) % 5 === 0) this.fields.clear();
    this.stepPlayers();
    this.stepRooms();
    this.stepEnemies();
    this.stepTelegraphs();
    this.stepZones();
    this.history.push({ ms: nowMs, pos: new Map(this.enemies.map((e) => [e.id, [e.x, e.y]])) });
    if (this.history.length > 10) this.history.shift();
    const all = [...this.players.values()];
    if (all.length && all.every((p) => p.state !== "alive")) this.over = "dead";
  }

  private stepPlayers() {
    const all = [...this.players.values()];
    for (const p of all) {
      if (!p.conn) {
        // A dropped player stands frozen and untouchable until their place runs out.
        if (p.state !== "ghost" && this.time - p.goneAt > HOLD) p.state = "ghost";
        continue;
      }
      if (p.state === "alive") p.mana = Math.min(CLASSES[p.cls].mana, p.mana + MANA_REGEN * TICK);
      if (p.state === "downed") {
        const helper = all.find((o) => o !== p && this.inPlay(o) && Math.hypot(o.x - p.x, o.y - p.y) <= DOWN.reach);
        if (helper) {
          p.revive += TICK;
          if (p.revive >= DOWN.revive) {
            p.state = "alive"; p.hp = Math.round(p.maxHp * DOWN.hp); p.invulnUntil = this.time + 1.5;
            helper.stats.revives++;
            this.events.push({ k: "up", id: p.id });
          }
        } else {
          p.bleedLeft -= TICK;
          if (p.bleedLeft <= 0) { p.state = "ghost"; this.events.push({ k: "ghost", id: p.id }); }
        }
      }
    }
  }

  private stepRooms() {
    const f = this.floor;
    const all = [...this.players.values()];
    // Stepping well inside an untouched fight room shuts its doors and pulls the others in.
    for (const p of all) {
      if (!this.inPlay(p) || this.locked.size) continue;
      const id = roomAt(f, p.x, p.y);
      if (id < 0 || this.roomState[id] !== 0) continue;
      const room = f.rooms[id];
      if (room.kind !== "combat") { this.setRoom(id, 2); continue; }
      const m = 1.5;
      if (p.x < room.x + m || p.y < room.y + m || p.x > room.x + room.w - m || p.y > room.y + room.h - m) continue;
      this.lockRoom(room, p);
    }

    for (const [id, w] of this.waves) {
      const alive = this.enemies.filter((e) => e.room === id).length;
      if (w.pending === 0 && w.left > 0 && (alive <= w.size * (1 - NEXT_WAVE.dead) || this.time - w.started > NEXT_WAVE.after)) this.spawnWave(f.rooms[id], w);
      if (w.pending === 0 && w.left === 0 && alive === 0) {
        this.waves.delete(id);
        this.locked.delete(id);
        this.setRoom(id, 2);
        this.dirty = true;
      }
    }

    // The elevator leaves when everyone still standing is on it.
    const here = all.filter((p) => p.state !== "ghost" && p.conn);
    const e = f.elevator;
    const ready = !this.locked.size && here.length > 0 && here.every((p) => p.state === "alive" && Math.hypot(p.x - e.x, p.y - e.y) <= ELEVATOR.r);
    this.elevatorHeld = ready ? this.elevatorHeld + TICK : 0;
    if (this.elevatorHeld >= ELEVATOR.hold) this.nextFloor();
  }

  private setRoom(id: number, s: RoomState) {
    this.roomState[id] = s;
    this.events.push({ k: "room", id, s });
  }

  private lockRoom(room: Room, first: Player) {
    this.locked.add(room.id);
    this.setRoom(room.id, 1);
    // Everyone else arrives at the door nearest to the player who walked in.
    let at = room.doors[0];
    for (const d of room.doors) if (Math.hypot(d.x - first.x, d.y - first.y) < Math.hypot(at.x - first.x, at.y - first.y)) at = d;
    let slot = 0;
    for (const p of this.players.values()) {
      if (p === first || p.state === "ghost" || roomAt(this.floor, p.x, p.y) === room.id) continue;
      slot++;
      // Side by side across the doorway: doors in the top and bottom walls sit on a whole-number row.
      const across = slot % 2 ? 0.6 : -0.6, topOrBottom = Number.isInteger(at.y);
      this.teleport(p, at.x + (topOrBottom ? across : 0), at.y + (topOrBottom ? 0 : across));
    }
    const w = { left: this.wavesFor(), size: 0, started: this.time, pending: 0 };
    this.waves.set(room.id, w);
    this.spawnWave(room, w);
  }

  private get level() { return Math.floor((this.floorNo - 1) / 5) + 1; }
  private wavesFor() { return this.level >= 3 ? 3 : 2; }
  private get partySize() { return Math.max(1, Math.min(MAX_PLAYERS, [...this.players.values()].filter((p) => p.state !== "ghost").length)); }

  /** Spend a share of the room's threat budget on a mixed wave and open portals for it. */
  private spawnWave(room: Room, w: { left: number; size: number; started: number; pending: number }) {
    const inLevel = ((this.floorNo - 1) % 5) + 1;
    const budget = ((10 + 3 * inLevel + 12 * (this.level - 1)) * COUNT_BY_PLAYERS[this.partySize - 1]) / this.wavesFor();
    const types: EnemyType[] = [];
    let spent = 0;
    // Every wave has something that hangs back, so there is a choice of what to kill first.
    if (budget >= 5) { types.push("shaman"); spent += ENEMIES.shaman.cost; }
    while (spent < budget - 0.5) {
      const t: EnemyType = budget - spent >= 3 && this.rng() < 0.3 ? pick(this.rng, ["orc", "shaman"] as const) : "goblin";
      types.push(t);
      spent += ENEMIES[t].cost;
    }
    w.left--; w.size = types.length; w.started = this.time; w.pending = types.length;
    for (const t of types) {
      const at = this.spawnPoint(room);
      this.telegraphs.push(this.newTelegraph({ shape: "portal", x: at.x, y: at.y, r: 0.6, dur: PORTAL, spawn: t, room: room.id }));
    }
  }

  /** A free spot in the room, not next to a player. */
  private spawnPoint(room: Room) {
    const players = [...this.players.values()].filter((p) => p.state !== "ghost");
    let best = { x: room.x + room.w / 2, y: room.y + room.h / 2 }, bestD = -1;
    for (let tries = 0; tries < 12; tries++) {
      const x = room.x + 1.5 + this.rng() * (room.w - 3), y = room.y + 1.5 + this.rng() * (room.h - 3);
      if (touches(this.floor, this.locked, x, y, 0.5)) continue;
      const d = Math.min(...players.map((p) => Math.hypot(p.x - x, p.y - y)), 99);
      if (d >= 4) return { x, y };
      if (d > bestD) { best = { x, y }; bestD = d; }
    }
    return best;
  }

  private newTelegraph(t: Partial<Telegraph> & { shape: Telegraph["shape"]; x: number; y: number; dur: number; room: number }): Telegraph {
    const full: Telegraph = { id: this.nextId++, a: 0, r: 0, l: 0, w: 0, half: 0, dmg: 0, src: 0, ms0: this.nowMs, end: this.time + t.dur, ...t };
    this.events.push(this.telegraphEvent(full));
    return full;
  }

  private telegraphEvent(t: Telegraph) {
    return { k: "tg", id: t.id, s: t.shape, x: round2(t.x), y: round2(t.y), a: round2(t.a), r: t.r, l: round2(t.l), w: t.w, h: round2(t.half), ms0: t.ms0, dur: t.dur };
  }

  private scaleHp(type: EnemyType) { return Math.round(ENEMIES[type].hp * HP_PER_FLOOR ** (this.floorNo - 1) * HP_BY_PLAYERS[this.partySize - 1]); }
  private scaleDmg(type: EnemyType) { return ENEMIES[type].dmg * DMG_PER_FLOOR ** (this.floorNo - 1); }

  private spawnEnemy(type: EnemyType, x: number, y: number, room: number) {
    const hp = this.scaleHp(type);
    this.enemies.push({
      id: this.nextId++, type, x, y, hp, maxHp: hp, room, state: "rest", until: this.time + 0.4, face: 0, target: null, retarget: 0,
      taunt: null, tauntUntil: 0, ready: this.time + 0.6 + this.rng(), tg: 0, hitBy: new Map(), vx: 0, vy: 0, pushUntil: 0,
    });
  }

  // ---------- enemies ----------

  /** Enemies choose by threat: close players, players who just hit them and Crusaders are likelier. */
  private chooseTarget(e: Enemy): Player | null {
    if (e.taunt && this.time < e.tauntUntil) {
      const t = this.players.get(e.taunt);
      if (t && this.inPlay(t)) return t;
    }
    const cur = e.target ? this.players.get(e.target) : null;
    if (cur && this.inPlay(cur) && this.time < e.retarget) return cur;
    const options = [...this.players.values()].filter((p) => this.inPlay(p));
    if (!options.length) return null;
    const weights = options.map((p) => {
      const near = Math.hypot(p.x - e.x, p.y - e.y) < 4 ? 2 : 1;
      const recent = this.time - (e.hitBy.get(p.id) ?? -99) < 3 ? 1.5 : 1;
      return near * recent * CLASSES[p.cls].threat;
    });
    let roll = this.rng() * weights.reduce((a, b) => a + b, 0);
    let chosen = options[0];
    for (let i = 0; i < options.length; i++) { roll -= weights[i]; if (roll <= 0) { chosen = options[i]; break; } }
    e.target = chosen.id;
    e.retarget = this.time + 3 + this.rng() * 2;
    return chosen;
  }

  /** Distance from every tile of a room to a goal tile, walking around pillars. */
  private field(room: Room, gx: number, gy: number): Int16Array {
    const key = room.id + ":" + gx + ":" + gy;
    let d = this.fields.get(key);
    if (d) return d;
    d = new Int16Array(room.w * room.h).fill(-1);
    const sx = Math.min(room.w - 1, Math.max(0, gx - room.x)), sy = Math.min(room.h - 1, Math.max(0, gy - room.y));
    const queue = [sx + sy * room.w];
    d[queue[0]] = 0;
    for (let q = 0; q < queue.length; q++) {
      const cx = queue[q] % room.w, cy = Math.floor(queue[q] / room.w);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= room.w || ny >= room.h || d[nx + ny * room.w] >= 0) continue;
        if (blocked(this.floor, this.locked, room.x + nx + 0.5, room.y + ny + 0.5)) continue;
        d[nx + ny * room.w] = d[queue[q]] + 1;
        queue.push(nx + ny * room.w);
      }
    }
    this.fields.set(key, d);
    return d;
  }

  /** Direction for an enemy to walk to reach a point: straight if the way is clear, else around the pillars. */
  private steer(e: Enemy, gx: number, gy: number): [number, number] {
    let tx = gx, ty = gy;
    if (!clearLine(this.floor, this.locked, e.x, e.y, gx, gy)) {
      const room = this.floor.rooms[e.room];
      const d = this.field(room, Math.floor(gx), Math.floor(gy));
      const cx = Math.floor(e.x) - room.x, cy = Math.floor(e.y) - room.y;
      let best = 32767;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= room.w || ny >= room.h) continue;
        const v = d[nx + ny * room.w];
        if (v >= 0 && v < best) { best = v; tx = room.x + nx + 0.5; ty = room.y + ny + 0.5; }
      }
    }
    const len = Math.hypot(tx - e.x, ty - e.y) || 1;
    return [(tx - e.x) / len, (ty - e.y) / len];
  }

  private walk(e: Enemy, ux: number, uy: number, speed: number) {
    moveCircle(this.floor, this.locked, e, ux * speed * TICK, uy * speed * TICK, ENEMIES[e.type].r);
  }

  private stepEnemies() {
    for (const e of this.enemies) {
      const def = ENEMIES[e.type];
      if (this.time < e.pushUntil) moveCircle(this.floor, this.locked, e, e.vx * TICK, e.vy * TICK, def.r);
      if (e.state === "dash") {
        moveCircle(this.floor, this.locked, e, e.vx * TICK, e.vy * TICK, def.r);
        if (this.time >= e.until) { e.state = "rest"; e.until = this.time + 0.6; }
        continue;
      }
      if (e.state !== "chase") {
        if (e.state !== "wind" && this.time >= e.until) e.state = "chase";
        continue;
      }
      const t = this.chooseTarget(e);
      if (!t) continue;
      const dx = t.x - e.x, dy = t.y - e.y, dist = Math.hypot(dx, dy);
      e.face = Math.atan2(dy, dx);
      const canAttack = this.time >= e.ready;
      const room = e.room;

      if (e.type === "goblin") {
        if (dist <= LUNGE.start && canAttack) {
          this.wind(e, this.newTelegraph({ shape: "cone", x: e.x, y: e.y, a: e.face, r: LUNGE.reach, half: LUNGE.half, dur: def.warn, dmg: this.scaleDmg("goblin"), src: e.id, room }));
        } else if (dist > 1.0) this.walk(e, ...this.steer(e, t.x, t.y), def.speed);
      } else if (e.type === "orc") {
        if (dist <= CHARGE.start && canAttack && clearLine(this.floor, this.locked, e.x, e.y, t.x, t.y)) {
          // The line stops at the first wall.
          let len = 0;
          while (len < CHARGE.len && !touches(this.floor, this.locked, e.x + Math.cos(e.face) * (len + 0.5), e.y + Math.sin(e.face) * (len + 0.5), def.r)) len += 0.5;
          this.wind(e, this.newTelegraph({ shape: "line", x: e.x, y: e.y, a: e.face, l: Math.max(1.5, len), w: CHARGE.width, dur: def.warn, dmg: this.scaleDmg("orc"), src: e.id, room }));
        } else if (dist > 2.5) this.walk(e, ...this.steer(e, t.x, t.y), def.speed);
      } else {
        if (canAttack && dist <= BLAST.far + 3) {
          this.wind(e, this.newTelegraph({ shape: "circle", x: t.x, y: t.y, r: BLAST.r, dur: def.warn, dmg: this.scaleDmg("shaman"), src: e.id, room }));
        } else if (dist < BLAST.near) this.walk(e, -dx / (dist || 1), -dy / (dist || 1), def.speed);
        else if (dist > BLAST.far) this.walk(e, ...this.steer(e, t.x, t.y), def.speed);
      }
    }
    // Enemies do not stack on top of each other.
    for (let i = 0; i < this.enemies.length; i++) for (let j = i + 1; j < this.enemies.length; j++) {
      const a = this.enemies[i], b = this.enemies[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = ENEMIES[a.type].r + ENEMIES[b.type].r;
      if (d >= min || a.state === "dash" || b.state === "dash") continue;
      const ux = d > 0.01 ? dx / d : 1, uy = d > 0.01 ? dy / d : 0, push = (min - d) / 2;
      moveCircle(this.floor, this.locked, a, -ux * push, -uy * push, ENEMIES[a.type].r);
      moveCircle(this.floor, this.locked, b, ux * push, uy * push, ENEMIES[b.type].r);
    }
  }

  private wind(e: Enemy, t: Telegraph) {
    this.telegraphs.push(t);
    e.tg = t.id;
    e.state = "wind";
    e.until = t.end;
    e.ready = this.time + ENEMIES[e.type].rest;
  }

  private stepTelegraphs() {
    for (const t of [...this.telegraphs]) {
      if (this.time < t.end) continue;
      this.telegraphs.splice(this.telegraphs.indexOf(t), 1);
      if (t.shape === "portal") {
        const w = this.waves.get(t.room);
        if (w) w.pending--;
        this.spawnEnemy(t.spawn!, t.x, t.y, t.room);
        continue;
      }
      const e = this.enemies.find((o) => o.id === t.src);
      if (e) {
        e.tg = 0;
        if (t.shape === "cone") {
          moveCircle(this.floor, this.locked, e, Math.cos(t.a) * LUNGE.hop, Math.sin(t.a) * LUNGE.hop, ENEMIES[e.type].r);
          e.state = "rest"; e.until = this.time + 0.5;
        } else if (t.shape === "line") {
          e.state = "dash"; e.until = this.time + CHARGE.time;
          e.vx = (Math.cos(t.a) * t.l) / CHARGE.time; e.vy = (Math.sin(t.a) * t.l) / CHARGE.time;
        } else { e.state = "rest"; e.until = this.time + 0.4; }
      }
      // Judged against where each player last said they were: their own screen is what counts.
      for (const p of this.players.values()) {
        const dx = p.x - t.x, dy = p.y - t.y, d = Math.hypot(dx, dy);
        let hit = false;
        if (t.shape === "circle") hit = d <= t.r;
        else if (t.shape === "cone") hit = d <= t.r && (d < 0.3 || angDiff(Math.atan2(dy, dx), t.a) <= t.half);
        else {
          const along = dx * Math.cos(t.a) + dy * Math.sin(t.a), across = Math.abs(-dx * Math.sin(t.a) + dy * Math.cos(t.a));
          hit = along >= -0.2 && along <= t.l && across <= t.w / 2;
        }
        if (hit) this.hurt(p, t.dmg, t.shape === "circle" ? t.x : e?.x ?? t.x, t.shape === "circle" ? t.y : e?.y ?? t.y);
      }
      this.events.push({ k: "boom", id: t.id });
    }
  }

  /** Aegis pushes enemies out of its dome. */
  private stepZones() {
    this.zones = this.zones.filter((z) => this.time < z.until);
    for (const z of this.zones) for (const e of this.enemies) {
      const dx = e.x - z.x, dy = e.y - z.y, d = Math.hypot(dx, dy);
      if (d >= z.r) continue;
      const push = Math.min(z.r - d, 8 * TICK);
      moveCircle(this.floor, this.locked, e, ((d > 0.01 ? dx / d : 1) * push), ((d > 0.01 ? dy / d : 0) * push), ENEMIES[e.type].r);
    }
  }

  private nextFloor() {
    this.elevatorHeld = 0;
    if (this.floorNo >= LAST_FLOOR) { this.over = "won"; return; }
    this.floorNo++;
    this.loadFloor([]);
    let slot = 0;
    for (const p of this.players.values()) {
      // Ghosts come back at the next floor.
      if (p.state === "ghost" && p.conn) { p.state = "alive"; p.hp = Math.round(p.maxHp * GHOST_HP); }
      p.downs = 0; p.gotChest = false;
      this.place(p, slot++);
    }
    this.dirty = true;
  }

  private loadFloor(cleared: number[]) {
    this.floor = makeFloor(this.seed, this.floorNo);
    this.roomState = this.floor.rooms.map((r) => (cleared.includes(r.id) ? 2 : 0));
    this.rng = rng32(mix(this.seed, 977, this.floorNo, cleared.length));
    this.enemies = []; this.telegraphs = []; this.zones = []; this.locked.clear(); this.waves.clear(); this.fields.clear(); this.history = [];
    this.newFloor = true;
  }

  // ---------- what browsers are sent ----------

  /** Everything a browser needs to draw the floor from nothing. */
  full() {
    return {
      t: "floor", seed: this.seed, no: this.floorNo, last: LAST_FLOOR, ms0: this.ms0, rooms: this.roomState,
      tg: this.telegraphs.map((t) => this.telegraphEvent(t)),
      zones: this.zones.map((z) => ({ k: "zone", id: z.id, x: z.x, y: z.y, r: z.r, ms0: z.ms0, dur: AEGIS.dur })),
    };
  }

  /** The part of a snapshot that is the same for everyone. Empties the list of events. */
  common(nowMs: number) {
    const ST = { alive: 0, downed: 1, ghost: 2 };
    const ES = { chase: 0, wind: 1, dash: 2, rest: 3, stun: 4 };
    const out = {
      ms: nowMs,
      p: [...this.players.values()].map((p) => [
        p.id, round2(p.x), round2(p.y), round2(p.aim), Math.ceil(p.hp), p.maxHp, ST[p.state],
        (this.time < p.rollUntil - ROLL_GRACE ? 1 : 0) | (this.time < p.avatarUntil ? 2 : 0) | (this.time < p.armourUntil ? 4 : 0) | (p.conn ? 8 : 0) | (p.moving ? 16 : 0),
        p.state === "downed" ? round2(p.revive / DOWN.revive) : 0, p.state === "downed" ? Math.ceil(p.bleedLeft) : 0,
      ]),
      e: this.enemies.map((e) => [e.id, ENEMY_TYPES.indexOf(e.type), round2(e.x), round2(e.y), round2(e.hp / e.maxHp), ES[e.state], round2(e.face)]),
      ev: this.events,
      el: round2(this.elevatorHeld / ELEVATOR.hold),
    };
    this.events = [];
    return out;
  }

  /** The part of a snapshot only one player gets. */
  you(id: string) {
    const p = this.players.get(id);
    if (!p) return null;
    const ev = this.priv.get(id) ?? [];
    this.priv.delete(id);
    return {
      e: p.epoch, mana: Math.floor(p.mana), pot: p.potions, chest: p.gotChest ? 1 : 0, solo: this.solo && p.soloRevive ? 1 : 0,
      cd: ABILITIES.map((k) => round2(Math.max(0, p.ready[k] - this.time))), roll: round2(Math.max(0, p.rollReady - this.time)), ev,
    };
  }

  results() {
    return [...this.players.values()].map((p) => ({ id: p.id, name: p.name, ...p.stats }));
  }

  // ---------- saving ----------

  save(): Save {
    return {
      seed: this.seed, floor: this.floorNo, ms0: this.ms0,
      cleared: this.roomState.flatMap((s, i) => (s === 2 ? [i] : [])),
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, cls: p.cls, hp: p.hp, potions: p.potions, state: p.state, soloRevive: p.soloRevive, gotChest: p.gotChest, stats: p.stats })),
    };
  }

  /** Pick a run up again after the server lost its memory: same floor, cleared rooms stay cleared, everyone at the start. */
  static load(s: Save): World {
    const w = new World(s.seed, s.floor, s.ms0);
    w.loadFloor(s.cleared);
    for (const sp of s.players) {
      const p = w.addPlayer(sp.id, sp.name, sp.cls, sp.state === "ghost");
      p.hp = sp.state === "downed" ? Math.round(p.maxHp * DOWN.hp) : sp.hp;
      p.potions = sp.potions; p.soloRevive = sp.soloRevive; p.gotChest = sp.gotChest; p.stats = sp.stats;
      p.conn = false; p.goneAt = 0;
    }
    return w;
  }
}
