// Kingbreaker: rule a kingdom on a shared map, one event at a time.
//
// Every ruler has four bars (Treasury, Army, People, Nobles), two stores (grain and timber)
// and a few provinces on a map everyone shares. Each season:
//
//   1. THE CHOICE. You answer whatever other rulers have sent you (raiders, a pact,
//      rumours), then you are dealt ONE event, chosen for you, and decide what to do.
//   2. A MAP ACTION, if you want one: claim land, build a fort, march on a neighbour's
//      province, defend one of your own, raise soldiers, or deal with a faction.
//   3. A MOVE ON ANOTHER RULER, if you want one: a pact, raiders, rumours, a spy, or the
//      offer of a deal (grain, timber, gold or soldiers, sold or lent).
//   Then you end your turn. When every ruler has, the season ends.
//
// A bar that is empty OR full when the season ends costs you the throne.
//
// The land lives without you. Provinces feed your stores, factions hold land and act on
// their neighbours, and a crisis spreads across the map. Which event you are dealt depends
// on things nobody is shown: the state of your bars and stores, the land you hold, how the
// factions feel about you, and choices you made seasons ago. Dice are rolled where nobody
// can see them.
//
// Like the trading game, this file is plain functions over a plain object, so every rule
// can be tested without a server. The writing lives in king-cards.ts.

import { CARDS, CRISES, FACTIONS, FLAGS, GOALS, LEANS, METERS, PROVINCE_NAMES, TRAITS, cardById, fx, type Amounts, type Choice, type Effects, type Meter, type Stock } from "./king-cards";
import { mulberry32, shuffle } from "./util";

export const KING = {
  minPlayers: 1,
  maxPlayers: 6,
  /** How many seasons a game may last. */
  lengths: [10, 15, 20],
  defaultLength: 15,
  /** Seconds for each season. 0 means no clock: the season ends when everyone has ended their turn. */
  timers: [0, 60, 90, 120],
  defaultTimer: 0,
  /** Every bar starts here, before traits. */
  start: 50,
  /** There is one event a season, so each one counts for more than the number written on it. */
  cardScale: 1.5,
  factions: 4,
  /** The chance that a season's event is about the crisis. */
  crisisCard: 0.3,
  /** How far one "help" pushes the crisis back, shared between the living rulers. */
  helpPush: 12,
  /** A bar this close to either end is a warning to everyone else. */
  shaky: 25,
  brink: 12,
  /** How much an exile's whisper moves a bar. */
  whisper: 4,
  /** How hard the crisis hits, the first, second and third time. */
  blows: [1, 1.25, 1.5],
  /** The stores every ruler starts with, and the most a store can hold. */
  stock: { g: 16, w: 10 },
  stockMax: 99,
  /** What a province gives each season: farmland grain, forest timber, gold hills Treasury. */
  yields: { farm: 4, forest: 3, hills: 2 },
  /** What a kingdom uses each season: grain for the court plus some for every province, and timber for repairs. */
  eat: { base: 2, province: 1 },
  wood: 2,
  /** Soldiers who join by themselves each season. */
  recruits: 1,
  /** What an empty granary or an empty timber yard costs, every season it stays empty. */
  hunger: "P-4 A-2",
  rot: "N-4",
  cost: { claim: { w: 6, t: 5 }, fortify: { w: 8 }, attack: { a: 4, t: 4 }, muster: { g: 6, t: 5, a: 8 }, retire: { a: 8, g: 4, p: 3 } },
  /** What a fort, and an army that has come to defend, each add to the defender's dice. */
  fort: 15,
  stand: 10,
  /** How long soldiers are lent for, and the most of anything in one deal. */
  loanSeasons: 3,
  dealMax: 40,
  glory: { season: 1, throne: 10, goal: 15, hero: 5, broke: 3, averted: 3, province: 1 },
  /**
   * Everything a ruler can do after facing their event. A turn has room for one "map" action
   * and one "rival" action. `on` says what it is aimed at.
   */
  actions: [
    { id: "claim", slot: "map", name: "Claim this land", on: "empty", cost: "6 timber, 5 gold", text: "Settle an empty province next to your own. It starts feeding your stores next season." },
    { id: "fortify", slot: "map", name: "Build a fort", on: "own", cost: "8 timber", text: "A fort makes this province much harder to take." },
    { id: "defend", slot: "map", name: "Defend it", on: "own", cost: "", text: "Send your army to meet theirs. Without it, the province falls with no fight at all." },
    { id: "attack", slot: "map", name: "March on it", on: "rival", cost: "Army 4, 4 gold", text: "They are warned at once. At the end of next season your army arrives: if they have come to defend it, hidden dice decide (your Army against theirs); if not, it is yours." },
    { id: "muster", slot: "map", name: "Raise soldiers", on: "self", cost: "6 grain, 5 gold", text: "Army +8." },
    { id: "retire", slot: "map", name: "Retire soldiers", on: "self", cost: "Army 8", text: "Soldiers go back to their farms: 4 grain for your stores, and the People are pleased. Useful when your Army is getting too big." },
    { id: "court", slot: "map", name: "Court them", on: "faction", cost: "6 gold", text: "They like you more (and help those they like). They also grow a little stronger." },
    { id: "strike", slot: "map", name: "Strike them", on: "faction", cost: "Army 6", text: "They grow weaker, and will not forget who did it. A faction with no power left is broken, and its land is free to claim." },
    { id: "pact", slot: "rival", name: "Offer a pact", on: "ruler", cost: "", text: "If they agree, you both gain Nobles and People, and each of you can see the other's bars and stores. Attacking a pact partner is a betrayal everyone hears about." },
    { id: "raid", slot: "rival", name: "Send raiders", on: "neighbour", cost: "Army 3", text: "Only against a ruler whose land touches yours. Next season they fight (hidden dice), pay you off, or let their villages burn." },
    { id: "rumours", slot: "rival", name: "Spread rumours", on: "ruler", cost: "4 gold", text: "Next season it hurts whatever they choose. Your name is not on it, unless they hunt for you and get lucky." },
    { id: "spy", slot: "rival", name: "Send a spy", on: "ruler", cost: "4 gold", text: "You see their exact bars and stores, and their secret goal narrowed down to two." },
  ],
};

const M: Meter[] = ["t", "a", "p", "n"];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const NAMES: Record<string, string> = { t: "Treasury", a: "Army", p: "People", n: "Nobles", g: "grain", w: "timber" };

export type Terrain = "farm" | "forest" | "hills";

export interface Province {
  id: number;
  q: number;
  r: number;
  name: string;
  terrain: Terrain;
  owner: string | null;
  capital: boolean;
  /** The faction that holds this province, if one does. */
  seat: string | null;
  fort: boolean;
  /** The crisis has reached it: it gives nothing. */
  blight: boolean;
}

/** What goes into one side of a deal. */
export interface Pack {
  g: number;
  w: number;
  t: number;
  a: number;
}

export interface Offer {
  id: number;
  from: string;
  to: string;
  give: Pack;
  want: Pack;
  /** Any soldiers in the deal are lent, not sold. */
  loan: boolean;
}

/** An army on its way to take a province. */
export interface March {
  from: string;
  province: number;
  /** The season at whose end it arrives. */
  due: number;
  /** The owner has sent their army to meet it. Only the owner knows. */
  defended: boolean;
  /** It broke a pact. */
  betray?: boolean;
}

export interface Envoy {
  type: "pact" | "raid" | "rumours" | "due";
  from: string;
  /** A raid or an attack on a pact partner. */
  betray?: boolean;
  province?: number;
  amount?: number;
}

export interface HandCard {
  uid: number;
  card?: string;
  env?: Envoy;
  picked: number | null;
  /** Nobody chose in time, so the council chose. */
  auto?: boolean;
  say?: string;
  d?: Amounts;
  luck?: "win" | "lose";
}

export interface Ruler {
  m: Record<Meter, number>;
  g: number;
  w: number;
  traits: string[];
  goal: string;
  goalFaction?: string;
  alive: boolean;
  fellRound: number | null;
  fell: { meter: Meter; high: boolean } | null;
  /** Things this ruler's choices have set up, waiting to come back as events. Never shown to anyone. */
  flags: string[];
  /** Events already dealt, so they do not come round again too soon. */
  seen: string[];
  crisisSeen: number;
  /** This season: what other rulers sent, then the one event. */
  hand: HandCard[];
  /** What other rulers have sent: it becomes cards next season. */
  inbox: Envoy[];
  /** null until the ruler ends their turn. */
  decree: { kind: string } | null;
  /** What this turn's map action and move on a rival were spent on, if they have been. */
  used: { map?: string; rival?: string };
  /** An exile's move this season. null means not yet decided. */
  whisper: { target: string; meter: Meter; up: boolean } | "none" | null;
  /** Who reached this ruler this season, for the Kingbreaker goal. */
  hitBy: string[];
  helps: number;
  broke: number;
  oathbreaker: boolean;
  intel: Record<string, { round: number; m: Record<Meter, number>; g: number; w: number; goals: string[] }>;
}

export interface KingState {
  seed: number;
  rolls: number;
  startedAt: number;
  round: number;
  rounds: number;
  timerSec: number;
  deadline: number | null;
  over: boolean;
  order: string[];
  rulers: Record<string, Ruler>;
  /** The map: a hexagon of provinces, `size` rings around the middle one. */
  size: number;
  map: Province[];
  factions: { id: string; power: number; fav: Record<string, number>; broken?: boolean }[];
  crisis: { id: string; threat: number; strikes: number; done: boolean; averted: boolean; origin: number; clearAt: number | null };
  pacts: { a: string; b: string }[];
  offers: Offer[];
  marches: March[];
  loans: { from: string; to: string; a: number; due: number }[];
  news: { id: number; round: number; text: string; to: string | null; kind?: string; who?: string }[];
  nextId: number;
  result: null | {
    winners: string[];
    rows: { id: string; glory: number; seasons: number; alive: boolean; goalMet: boolean; hero: boolean; broke: number; averted: boolean; land: number }[];
  };
}

type Who = { id: string; name: string; bot?: boolean; connected?: boolean };
type Name = (id: string) => string;

// ---------------------------------------------------------------- small helpers

/** Hidden dice. The same seed and the same moves always give the same rolls. */
function rnd(t: KingState): number {
  const r = mulberry32((t.seed ^ Math.imul(++t.rolls, 0x9e3779b1)) >>> 0);
  r();
  return r();
}
const pickOne = <T>(t: KingState, arr: T[]): T => arr[Math.floor(rnd(t) * arr.length)];
function weighted<T>(t: KingState, items: T[], weight: (x: T) => number): T {
  const ws = items.map(weight);
  let roll = rnd(t) * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) if ((roll -= ws[i]) < 0) return items[i];
  return items[items.length - 1];
}

function say(t: KingState, text: string, to: string | null = null, kind?: string, who?: string) {
  t.news.push({ id: t.nextId++, round: t.round, text, to, kind, who });
  if (t.news.length > 500) t.news.splice(0, t.news.length - 500);
}

const label = (players: Who[]): Name => (id) => players.find((p) => p.id === id)?.name ?? "A ruler";
const living = (t: KingState) => t.order.filter((id) => t.rulers[id].alive);
const has = (r: Ruler, trait: string) => r.traits.includes(trait);
const faction = (t: KingState, id: string) => t.factions.find((f) => f.id === id);
const liveFaction = (t: KingState, id: string) => t.factions.find((f) => f.id === id && !f.broken);
const factionDef = (id: string) => FACTIONS.find((f) => f.id === id)!;
const crisisDef = (t: KingState) => CRISES.find((c) => c.id === t.crisis.id)!;
export const pacted = (t: KingState, a: string, b: string) => t.pacts.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
const signed = (n: number) => (n > 0 ? "+" : "") + n;
const listed = (d: Amounts) => (Object.entries(d) as [string, number][]).filter(([, v]) => v).map(([k, v]) => `${NAMES[k][0].toUpperCase()}${NAMES[k].slice(1)} ${signed(v)}`).join(", ");

// ---- the map

const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const dist = (a: { q: number; r: number }, b: { q: number; r: number }) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
const touching = (a: Province, b: Province) => dist(a, b) === 1;
export const land = (t: KingState, id: string) => t.map.filter((p) => p.owner === id);
const nextTo = (t: KingState, id: string, p: Province) => t.map.some((mine) => mine.owner === id && touching(mine, p));
/** The other rulers whose land touches this ruler's. */
export const neighbours = (t: KingState, id: string) => living(t).filter((o) => o !== id && land(t, o).some((p) => nextTo(t, id, p)));

/** A ruler's traits bend what happens to them. */
function bend(r: Ruler, k: Meter, v: number): number {
  if (k === "p" && v < 0 && has(r, "beloved")) v *= 0.75;
  if (k === "t" && v < 0 && has(r, "miser")) v *= 0.75;
  if (k === "n" && v < 0 && has(r, "silver")) v *= 0.75;
  if (k === "p" && v > 0 && has(r, "pious")) v *= 1.25;
  if (k === "a" && v > 0 && has(r, "ruthless")) v *= 1.25;
  if (k === "p" && v < 0 && has(r, "ruthless")) v *= 1.2;
  return v;
}

/** Move a ruler's bars and stores. Returns how far each really moved. */
function shift(t: KingState, id: string, amounts: Amounts, o: { jitter?: boolean; scale?: number; raw?: boolean } = {}): Amounts {
  const r = t.rulers[id];
  const d: Amounts = {};
  if (!r || !r.alive) return d;
  for (const k of M) {
    const base = amounts[k];
    if (!base) continue;
    let v = base * (o.scale ?? 1);
    if (o.jitter && Math.abs(v) >= 4) v += Math.floor(rnd(t) * 5) - 2; // the dice add or take up to 2
    v = Math.round(o.raw ? v : bend(r, k, v));
    if (v === 0) v = base > 0 ? 1 : -1;
    const was = r.m[k];
    r.m[k] = clamp(was + v, 0, 100);
    d[k] = r.m[k] - was;
  }
  for (const k of ["g", "w"] as Stock[]) {
    const v = amounts[k];
    if (!v) continue;
    const was = r[k];
    r[k] = clamp(was + v, 0, KING.stockMax);
    d[k] = r[k] - was;
  }
  return d;
}

/** Make something happen to a ruler, and through them to their neighbours, the factions and the crisis. */
function apply(t: KingState, id: string, e: Effects, o: { jitter?: boolean; scale?: number; name?: Name } = {}): Amounts {
  const r = t.rulers[id];
  if (!r || !r.alive) return {};
  const d = shift(t, id, { ...e.m, ...e.s }, o);
  const reach = (who: string[], amounts: Amounts) => {
    if (!Object.keys(amounts).length) return;
    for (const other of who) {
      const moved = shift(t, other, amounts);
      hit(t, other, id);
      if (o.name && Object.keys(moved).length) say(t, `What ${o.name(id)} did reaches your realm: ${listed(moved)}.`, other, Object.values(moved).some((v) => v! < 0) ? "bad" : "good");
    }
  };
  reach(neighbours(t, id), e.nbr);
  reach(living(t).filter((x) => x !== id), e.all);
  for (const [fid, n] of Object.entries(e.fav)) {
    const f = liveFaction(t, fid);
    if (f) f.fav[id] = clamp((f.fav[id] ?? 0) + n, -5, 5);
  }
  for (const [fid, n] of Object.entries(e.pow)) {
    const f = liveFaction(t, fid);
    if (f) f.power = clamp(f.power + n, 0, 10);
  }
  const sharing = Math.max(1, living(t).length);
  if (e.help) {
    r.helps += e.help;
    t.crisis.threat = Math.max(0, t.crisis.threat - (e.help * KING.helpPush) / sharing);
  }
  if (e.threat) t.crisis.threat += (e.threat * 2) / sharing;
  return d;
}

const hit = (t: KingState, target: string, by: string) => {
  const r = t.rulers[target];
  if (r && by !== target && !r.hitBy.includes(by)) r.hitBy.push(by);
};

function breakPact(t: KingState, breaker: string, other: string) {
  t.pacts = t.pacts.filter((x) => !((x.a === breaker && x.b === other) || (x.a === other && x.b === breaker)));
  t.rulers[breaker].oathbreaker = true;
}

// ---------------------------------------------------------------- start

/** Every cell of a hexagon `size` rings wide, and its outer ring in order. */
function hexagon(size: number) {
  const cells: { q: number; r: number }[] = [];
  for (let q = -size; q <= size; q++) for (let r = Math.max(-size, -q - size); r <= Math.min(size, -q + size); r++) cells.push({ q, r });
  const ring: { q: number; r: number }[] = [];
  let at = { q: DIRS[4][0] * size, r: DIRS[4][1] * size };
  for (let side = 0; side < 6; side++) {
    for (let step = 0; step < size; step++) {
      ring.push(at);
      at = { q: at.q + DIRS[side][0], r: at.r + DIRS[side][1] };
    }
  }
  return { cells, ring };
}

function drawMap(t: KingState, players: Who[], rng: () => number) {
  const size = players.length <= 2 ? 2 : 3;
  const { cells, ring } = hexagon(size);
  const names = shuffle(PROVINCE_NAMES, rng);
  const kinds: Terrain[] = ["farm", "farm", "forest", "forest", "hills"];
  t.size = size;
  t.map = cells.map((c, i) => ({ id: i, q: c.q, r: c.r, name: names[i % names.length], terrain: kinds[Math.floor(rng() * kinds.length)], owner: null, capital: false, seat: null, fort: false, blight: false }));
  const at = (c: { q: number; r: number }) => t.map.find((p) => p.q === c.q && p.r === c.r)!;
  const centre = at({ q: 0, r: 0 });

  // Capitals sit round the edge, as far apart as they can be. Each ruler starts with two more provinces beside it.
  const first = Math.floor(rng() * ring.length);
  const capitals = players.map((p, i) => {
    const cap = at(ring[(first + Math.floor((i * ring.length) / players.length)) % ring.length]);
    cap.owner = p.id;
    cap.capital = true;
    cap.terrain = "farm"; // nobody starts with no way to eat
    return cap;
  });
  players.forEach((p, i) => {
    const near = t.map.filter((x) => !x.owner && touching(x, capitals[i]) && !capitals.some((c) => c !== capitals[i] && touching(c, x)));
    near.sort((a, b) => dist(a, centre) - dist(b, centre) || a.id - b.id);
    for (const x of near.slice(0, 2)) x.owner = p.id;
  });

  // The factions each hold a province of their own, spread out and away from the capitals.
  const seats: Province[] = [];
  for (const f of t.factions) {
    const free = t.map.filter((x) => !x.owner && !x.seat);
    const roomy = free.filter((x) => capitals.every((c) => dist(c, x) >= 2));
    const best = (roomy.length ? roomy : free).map((x) => ({ x, score: Math.min(99, ...seats.map((s) => dist(s, x))) * 10 + Math.min(...capitals.map((c) => dist(c, x))) + rng() })).sort((a, b) => b.score - a.score)[0];
    best.x.seat = f.id;
    seats.push(best.x);
  }

  // The crisis comes in from somewhere on the edge.
  const edge = ring.map(at).filter((x) => !x.owner && !x.seat);
  t.crisis.origin = (edge.length ? edge : ring.map(at))[Math.floor(rng() * (edge.length || ring.length))].id;
}

export function startKing(players: Who[], seed: number, now: number, opts: { rounds?: number; timerSec?: number } = {}): KingState {
  const t: KingState = {
    seed,
    rolls: 0,
    startedAt: now,
    round: 1,
    rounds: opts.rounds && KING.lengths.includes(opts.rounds) ? opts.rounds : KING.defaultLength,
    timerSec: opts.timerSec !== undefined && KING.timers.includes(opts.timerSec) ? opts.timerSec : KING.defaultTimer,
    deadline: null,
    over: false,
    order: players.map((p) => p.id),
    rulers: {},
    size: 2,
    map: [],
    factions: [],
    crisis: { id: "", threat: 0, strikes: 0, done: false, averted: false, origin: 0, clearAt: null },
    pacts: [],
    offers: [],
    marches: [],
    loans: [],
    news: [],
    nextId: 1,
    result: null,
  };
  const rng = mulberry32(seed);
  // The land: four of the six factions, and one crisis.
  t.factions = shuffle(FACTIONS, rng)
    .slice(0, KING.factions)
    .map((f) => ({ id: f.id, power: 3 + Math.floor(rng() * 4), fav: {} }));
  t.crisis.id = shuffle(CRISES, rng)[0].id;

  // The rulers: two traits each, and a secret goal nobody else shares if that can be helped.
  const goals = shuffle(GOALS.filter((g) => !g.multi || players.length > 1), rng);
  players.forEach((p, i) => {
    const traits = shuffle(TRAITS, rng).slice(0, 2).map((x) => x.id);
    const goal = goals[i % goals.length].id;
    const r: Ruler = {
      m: { t: KING.start, a: KING.start, p: KING.start, n: KING.start },
      g: KING.stock.g,
      w: KING.stock.w,
      traits,
      goal,
      goalFaction: goal === "servant" ? t.factions[Math.floor(rng() * t.factions.length)].id : undefined,
      alive: true,
      fellRound: null,
      fell: null,
      flags: [],
      seen: [],
      crisisSeen: Math.floor(rng() * 2),
      hand: [],
      inbox: [],
      decree: null,
      used: {},
      whisper: null,
      hitBy: [],
      helps: 0,
      broke: 0,
      oathbreaker: false,
      intel: {},
    };
    t.rulers[p.id] = r;
    for (const tr of traits) {
      const e = fx(TRAITS.find((x) => x.id === tr)!.start);
      for (const k of M) r.m[k] += e.m[k] ?? 0;
      for (const [fid, n] of Object.entries(e.fav)) {
        const f = faction(t, fid);
        if (f) f.fav[p.id] = n;
      }
    }
  });
  drawMap(t, players, rng);
  const c = crisisDef(t);
  say(t, `A new age begins. ${t.factions.map((f) => factionDef(f.id).name).join(", ")} share the land with ${players.length === 1 ? "you" : "the crowns"}.`, null, "season");
  say(t, c.intro, null, "crisis");
  for (const id of t.order) deal(t, id);
  t.deadline = t.timerSec ? now + t.timerSec * 1000 : null;
  return t;
}

// ---------------------------------------------------------------- the season's event

const isEvent = (h: HandCard) => !h.env;
const eventOf = (r: Ruler) => r.hand.find(isEvent);
const urgentLeft = (r: Ruler) => r.hand.some((h) => h.env && h.picked === null);
const levelOf = (r: Ruler, k: Meter | Stock) => (k === "g" || k === "w" ? (r[k] <= 6 ? "low" : r[k] >= 25 ? "high" : "") : r.m[k] <= 35 ? "low" : r.m[k] >= 65 ? "high" : "");

/**
 * Choose this season's event for one ruler. Nobody sees how: the state of their bars and
 * stores, the land they hold, how the factions feel about them and what they chose in
 * earlier seasons all tilt the draw.
 */
function drawEvent(t: KingState, id: string): string {
  const r = t.rulers[id];
  if (!t.crisis.done && rnd(t) < KING.crisisCard) {
    const mine = CARDS.filter((c) => c.crisis === t.crisis.id);
    return mine[r.crisisSeen++ % mine.length].id;
  }
  const terrains = new Set(land(t, id).map((p) => p.terrain));
  // What a ruler set in motion comes back within a few seasons.
  const owed = CARDS.find((c) => c.needs && r.flags.includes(c.needs));
  if (owed && rnd(t) < 0.5) {
    r.flags = r.flags.filter((f) => f !== owed.needs);
    r.seen.push(owed.id);
    return owed.id;
  }
  const pool = CARDS.filter((c) => !c.crisis && (!c.faction || liveFaction(t, c.faction)) && (!c.trait || has(r, c.trait)) && (!c.needs || r.flags.includes(c.needs)) && (!c.terrain || terrains.has(c.terrain)));
  let fresh = pool.filter((c) => !r.seen.includes(c.id));
  if (!fresh.length) {
    r.seen = [];
    fresh = pool;
  }
  const card = weighted(t, fresh, (c) => {
    let w = 1;
    if (c.needs) w *= 4;
    if (c.trait) w *= 2;
    if (c.terrain) w *= 1.5;
    const lean = LEANS[c.id];
    if (lean && levelOf(r, lean[0]) === lean[1]) w *= 3;
    if (c.faction) {
      const f = faction(t, c.faction)!;
      const seat = t.map.find((p) => p.seat === f.id);
      w *= (1 + Math.abs(f.fav[id] ?? 0) * 0.3) * (seat && nextTo(t, id, seat) ? 2 : 1);
    }
    return w;
  });
  r.seen.push(card.id);
  if (card.needs) r.flags = r.flags.filter((f) => f !== card.needs);
  return card.id;
}

/** A new season: whatever the other rulers sent, then the one event. */
function deal(t: KingState, id: string) {
  const r = t.rulers[id];
  r.hand = [];
  r.hitBy = [];
  r.decree = null;
  r.used = {};
  r.whisper = null;
  const inbox = r.inbox;
  r.inbox = [];
  if (!r.alive) return;
  for (const env of inbox) {
    if (env.type === "raid" && pacted(t, id, env.from)) env.betray = true;
    r.hand.push({ uid: t.nextId++, env, picked: null });
  }
  r.hand.push({ uid: t.nextId++, card: drawEvent(t, id), picked: null });
}

/** An attack on a pact partner is found out the moment the soldiers cross the border. */
function unmask(t: KingState, name: Name) {
  for (const id of t.order) {
    for (const h of t.rulers[id].hand) {
      if (!h.env?.betray || !pacted(t, id, h.env.from)) continue;
      breakPact(t, h.env.from, id);
      shift(t, h.env.from, fx("N-8 P-4").m);
      say(t, `${name(h.env.from)} has broken the pact with ${name(id)} and sent soldiers across the border!`, null, "betray");
    }
  }
}

// ---------------------------------------------------------------- cards

/** A card sent by another ruler, written out. The effects here are what the bots and the arrows go by. */
function envoySpec(t: KingState, env: Envoy, from: string): { title: string; text: string; choices: { label: string; e: Effects; risky?: boolean }[] } {
  switch (env.type) {
    case "pact":
      return { title: `An offer from ${from}`, text: `${from} offers a pact: friendship between your crowns, and no secrets about the state of your realms.`, choices: [
        { label: "Agree to the pact", e: fx("N+5 P+3") },
        { label: "Refuse", e: fx("N-2") },
      ] };
    case "raid":
      return { title: `Raiders from ${from}`, text: env.betray ? `${from} has broken your pact. Their raiders are across your border.` : `Raiders flying ${from}'s banner have crossed your border.`, choices: [
        { label: "Fight them", e: fx("A-4 T-5 P-2"), risky: true },
        { label: "Pay them to leave", e: fx("T-10") },
        { label: "Let them burn the border villages", e: fx("P-10 N-3") },
      ] };
    case "due":
      return { title: `${from} wants the soldiers back`, text: `The ${env.amount} soldiers ${from} lent you are due home.`, choices: [
        { label: "Send them home", e: fx(`A-${env.amount}`) },
        { label: "Keep them", e: fx("N-6") },
      ] };
    default:
      return { title: "Ugly rumours", text: "Somebody is spreading lies about you. They are in every tavern and every castle.", choices: [
        { label: "Crack down on the gossips", e: fx("P-8 A+2") },
        { label: "Ignore it", e: fx("N-7") },
        { label: "Hunt for whoever is behind it", e: fx("T-5"), risky: true },
      ] };
  }
}

function resolveEnvoy(t: KingState, name: Name, id: string, h: HandCard, choice: number) {
  const env = h.env!;
  const r = t.rulers[id];
  const from = t.rulers[env.from];
  const me = name(id);
  const them = name(env.from);
  const add = (a: Amounts, b: Amounts) => {
    for (const k of Object.keys(b) as (Meter | Stock)[]) a[k] = (a[k] ?? 0) + b[k]!;
    return a;
  };
  const move = (who: string, code: string) => shift(t, who, fx(code).m);
  if (env.type === "pact") {
    if (choice === 0 && from?.alive && !pacted(t, id, env.from)) {
      t.pacts.push({ a: env.from, b: id });
      h.d = move(id, "N+5 P+3");
      move(env.from, "N+5 P+3");
      h.say = "The pact is sealed. You can now see the state of each other's realms.";
      say(t, `${them} and ${me} have sealed a pact.`, null, "pact");
    } else if (choice === 0) {
      h.d = {};
      h.say = "The envoy has already gone home. There is nobody left to sign with.";
    } else {
      h.d = move(id, "N-2");
      move(env.from, "N-4");
      h.say = "You send the envoy away.";
      say(t, `${me} refused your pact. Your court is embarrassed.`, env.from, "bad");
    }
  } else if (env.type === "raid") {
    hit(t, id, env.from);
    if (!from?.alive) {
      h.d = move(id, "P+2");
      h.say = "The raiders hear that their own crown has fallen, and scatter.";
    } else if (choice === 0) {
      const attack = from.m.a + rnd(t) * 30 + (env.betray ? 15 : 0) + (has(from, "warlord") ? 10 : 0);
      const defence = r.m.a + rnd(t) * 30 + (has(r, "warlord") ? 5 : 0);
      if (defence >= attack) {
        h.d = move(id, "A-3 P+4 N+2");
        move(env.from, "A-10 N-4");
        h.luck = "win";
        h.say = "Your soldiers throw the raiders back across the border.";
        say(t, `${me} threw back ${them}'s raiders.`, null, "raid");
      } else {
        h.d = move(id, "T-12 P-6 A-5");
        move(env.from, "T+12 A-2");
        h.luck = "lose";
        h.say = "Your soldiers are beaten. The raiders take what they like.";
        say(t, `${them}'s raiders sacked ${me}'s border towns.`, null, "raid");
      }
    } else if (choice === 1) {
      h.d = move(id, "T-10");
      move(env.from, "T+10");
      h.say = "The raiders count the gold, and go home.";
      say(t, `${me} paid ${them}'s raiders to go home.`, null, "raid");
    } else {
      h.d = move(id, "P-10 N-3");
      move(env.from, "T+5");
      h.say = "You watch the smoke from the walls.";
      say(t, `${them}'s raiders burned ${me}'s border villages.`, null, "raid");
    }
  } else if (env.type === "due") {
    const amount = env.amount ?? 0;
    if (choice === 0) {
      const sent = Math.min(amount, r.m.a);
      h.d = shift(t, id, { a: -sent }, { raw: true });
      shift(t, env.from, { a: sent }, { raw: true });
      h.say = "The soldiers march home.";
      say(t, `${me} sent ${them}'s soldiers home, as promised.`, null, "deal");
    } else {
      h.d = move(id, "N-6");
      r.oathbreaker = true;
      h.say = "The soldiers stay. So does the story of how you got them.";
      say(t, `${me} has kept the soldiers ${them} lent. They are not coming home.`, null, "betray");
      if (pacted(t, id, env.from)) {
        breakPact(t, id, env.from);
        say(t, `The pact between ${me} and ${them} is over.`, null, "betray");
      }
    }
  } else {
    hit(t, id, env.from);
    if (choice === 0) {
      h.d = move(id, "P-8 A+2");
      h.say = "The gossips go quiet. So does everybody else.";
    } else if (choice === 1) {
      h.d = move(id, "N-7");
      h.say = "The lords repeat every word of it.";
    } else {
      h.d = move(id, "T-5");
      if (has(r, "paranoid") || rnd(t) < 0.5) {
        h.luck = "win";
        h.say = `Your agents trace the lies back to ${them}. Now everyone knows.`;
        move(env.from, "N-8");
        say(t, `${them} was caught spreading lies about ${me}.`, null, "betray");
        if (pacted(t, id, env.from)) {
          breakPact(t, env.from, id);
          say(t, `The pact between ${them} and ${me} is over.`, null, "betray");
        }
      } else {
        h.luck = "lose";
        h.say = "Your agents find nothing, and the rumours do their work.";
        add(h.d, move(id, "N-4"));
      }
    }
  }
}

function resolveCard(t: KingState, name: Name, id: string, h: HandCard, choice: number, auto = false) {
  h.picked = choice;
  if (auto) h.auto = true;
  if (h.env) return resolveEnvoy(t, name, id, h, choice);
  const r = t.rulers[id];
  const def = cardById(h.card!)!;
  const c = def.choices[choice];
  let out = c.win;
  if (c.lose) {
    const won = rnd(t) * 100 < (c.odds ?? 50) + (has(r, "lucky") ? 12 : 0);
    h.luck = won ? "win" : "lose";
    if (!won) out = c.lose;
  }
  h.say = out.say;
  // What a ruler did about their event is no secret: the whole land talks about it.
  say(t, `${name(id)} faced ${def.title.startsWith("The ") ? "t" + def.title.slice(1) : def.title}: “${c.label}”.`, null, "deed", id);
  h.d = apply(t, id, out.e, { jitter: true, scale: KING.cardScale, name });
  // Some choices are remembered, and come back as events of their own.
  const flag = FLAGS[`${def.id}:${choice}${h.luck ? ":" + h.luck : ""}`] ?? FLAGS[`${def.id}:${choice}`];
  if (flag && !r.flags.includes(flag)) r.flags.push(flag);
}

const choicesOf = (t: KingState, h: HandCard, name: Name): { label: string; e: Effects; risky?: boolean; c?: Choice }[] =>
  h.env ? envoySpec(t, h.env, name(h.env.from)).choices : cardById(h.card!)!.choices.map((c) => ({ label: c.label, e: c.win.e, risky: !!c.lose, c }));

// ---------------------------------------------------------------- what players do

/** A ruler's turn is over once they have answered what was sent, faced their event, and acted (or chosen not to). */
const done = (r: Ruler) => (r.alive ? !urgentLeft(r) && eventOf(r)?.picked !== null && r.decree !== null : r.whisper !== null);

export function kingHandle(t: KingState, players: Who[], me: string, msg: any, now: number): string | null {
  if (t.over) return null;
  const r = t.rulers[me];
  if (!r) return "You are not a ruler in this game.";
  const name = label(players);
  const error = act(t, players, name, me, r, msg);
  if (!error) advance(t, players, now);
  return error;
}

function act(t: KingState, players: Who[], name: Name, me: string, r: Ruler, msg: any): string | null {
  switch (msg?.type) {
    case "k.pick": {
      if (!r.alive) return "You have lost your throne.";
      const next = r.hand.find((h) => h.uid === msg.uid);
      if (!next || next.picked !== null) return null; // a double tap, or a card already answered
      if (isEvent(next) && urgentLeft(r)) return "First answer what the other rulers have sent you.";
      const n = Number(msg.choice);
      if (!Number.isInteger(n) || n < 0 || n >= choicesOf(t, next, name).length) return "That is not one of the choices.";
      resolveCard(t, name, me, next, n);
      return null;
    }
    case "k.decree": {
      if (!r.alive) return "You have lost your throne.";
      if (urgentLeft(r) || eventOf(r)?.picked === null) return "Deal with your event first.";
      if (r.decree) return "You have already ended your turn.";
      return action(t, name, me, String(msg.kind ?? "none"), msg.target === undefined ? "" : String(msg.target));
    }
    case "k.whisper": {
      if (r.alive) return "Only a ruler who has lost their throne can whisper.";
      if (r.whisper) return "You have already whispered this season.";
      if (msg.skip) {
        r.whisper = "none";
        return null;
      }
      const target = t.rulers[String(msg.target)];
      if (!target?.alive || !M.includes(msg.meter)) return "Choose a ruler who is still on a throne, and one of their bars.";
      r.whisper = { target: String(msg.target), meter: msg.meter, up: !!msg.up };
      return null;
    }
    case "k.offer":
      return offer(t, players, name, me, msg);
    case "k.accept":
      return accept(t, name, me, Number(msg.id));
    case "k.decline": {
      const o = t.offers.find((x) => x.id === Number(msg.id) && (x.to === me || x.from === me));
      if (!o) return null;
      t.offers = t.offers.filter((x) => x !== o);
      if (o.to === me) say(t, `${name(me)} turned down your offer.`, o.from);
      return null;
    }
    default:
      return "Unknown message.";
  }
}

/** After the event: one action on the map and one move on another ruler, in either order, and then the end of the turn ("none"). */
function action(t: KingState, name: Name, me: string, kind: string, target: string): string | null {
  const r = t.rulers[me];
  if (kind === "none") {
    r.decree = { kind };
    return null;
  }
  const def = KING.actions.find((d) => d.id === kind);
  if (!def) return "There is no such action.";
  const slot = def.slot as "map" | "rival";
  if (r.used[slot]) return slot === "map" ? "You have already used your map action this turn." : "You have already made your move on another ruler this turn.";
  const error = perform(t, name, me, def, target);
  if (!error) r.used[slot] = kind;
  return error;
}

function perform(t: KingState, name: Name, me: string, def: (typeof KING.actions)[number], target: string): string | null {
  const r = t.rulers[me];
  const kind = def.id;
  const c = KING.cost;
  const pay = (code: string) => shift(t, me, { ...fx(code).m, ...fx(code).s }, { raw: true });

  if (def.on === "self") {
    if (kind === "muster") {
      if (r.g < c.muster.g) return `You need ${c.muster.g} grain to feed new soldiers.`;
      pay(`G-${c.muster.g} T-${c.muster.t} A+${c.muster.a}`);
      say(t, "New soldiers take the oath.", me, "good");
    } else {
      if (r.m.a <= c.retire.a) return "You have too few soldiers to retire any.";
      pay(`A-${c.retire.a} G+${c.retire.g}`);
      shift(t, me, { p: c.retire.p });
      say(t, "Your soldiers go home to their farms.", me, "good");
    }
  } else if (def.on === "faction") {
    const f = liveFaction(t, target);
    if (!f) return "Choose one of the factions still standing.";
    apply(t, me, fx(kind === "court" ? `T-6 fav:${f.id}+2 pow:${f.id}+1` : `A-6 fav:${f.id}-3 pow:${f.id}-2`));
    const fname = factionDef(f.id).name;
    if (kind === "court") say(t, `Your gifts please ${fname}.`, me, "good");
    else if (f.power > 0) say(t, `${name(me)} sent soldiers against ${fname}.`, null, "faction");
    else {
      // A faction with no power left is finished, and its land is anyone's.
      f.broken = true;
      const seat = t.map.find((p) => p.seat === f.id);
      if (seat) seat.seat = null;
      say(t, `${name(me)} has broken ${fname}. ${seat ? `${seat.name} lies empty.` : ""}`, null, "fall");
    }
  } else if (def.on === "empty" || def.on === "own" || def.on === "rival") {
    const p = t.map[Number(target)];
    if (!p || !Number.isInteger(Number(target))) return "Choose a province on the map.";
    if (kind === "claim") {
      if (p.owner || p.seat) return "That land is already held.";
      if (!nextTo(t, me, p)) return "You can only claim land next to your own.";
      if (r.w < c.claim.w) return `You need ${c.claim.w} timber to settle new land.`;
      if (r.m.t <= c.claim.t) return `You need more than ${c.claim.t} gold to settle new land.`;
      pay(`W-${c.claim.w} T-${c.claim.t}`);
      shift(t, me, { n: 2 });
      p.owner = me;
      say(t, `${name(me)} has claimed ${p.name}.`, null, "land", me);
    } else if (kind === "fortify") {
      if (p.owner !== me) return "You can only build on your own land.";
      if (p.fort) return "There is already a fort there.";
      if (r.w < c.fortify.w) return `You need ${c.fortify.w} timber to build a fort.`;
      pay(`W-${c.fortify.w}`);
      p.fort = true;
      say(t, `${name(me)} has built a fort at ${p.name}.`, null, "land", me);
    } else if (kind === "defend") {
      const coming = t.marches.filter((m) => m.province === p.id);
      if (p.owner !== me || !coming.length) return "Nobody is marching on that province.";
      if (coming.every((m) => m.defended)) return "Your army is already on its way there.";
      for (const m of coming) m.defended = true;
      say(t, `Your army goes to meet them at ${p.name}.`, me, "good");
    } else {
      const owner = p.owner ? t.rulers[p.owner] : null;
      if (!owner?.alive || p.owner === me) return "Choose a province held by another ruler.";
      if (p.capital) return "A capital cannot be taken by force. Only its own people can bring a crown down.";
      if (!nextTo(t, me, p)) return "You can only march on land next to your own.";
      if (r.m.a <= c.attack.a || r.m.t <= c.attack.t) return `A march costs ${c.attack.a} Army and ${c.attack.t} gold, and you cannot spare them.`;
      if (t.marches.some((m) => m.province === p.id && m.from === me)) return "Your army is already marching on it.";
      pay(`A-${c.attack.a} T-${c.attack.t}`);
      const betray = pacted(t, me, p.owner!);
      if (betray) {
        breakPact(t, me, p.owner!);
        shift(t, me, fx("N-8 P-4").m);
        say(t, `${name(me)} has broken the pact with ${name(p.owner!)} and is marching on ${p.name}!`, null, "betray");
      } else say(t, `${name(me)} is marching on ${name(p.owner!)}'s ${p.name}.`, null, "raid", me);
      // The owner is warned at once, and has until the end of next season to come and defend it.
      t.marches.push({ from: me, province: p.id, due: t.round + 1, defended: false, betray });
      say(t, `${name(me)}'s army is marching on ${p.name}. Defend it as your map action, this season or next, or it falls without a fight.`, p.owner, "bad");
    }
  } else {
    const other = t.rulers[target];
    if (!other || target === me || !other.alive) return "Choose another ruler who is still on a throne.";
    if (kind === "pact") {
      if (pacted(t, me, target)) return "You already have a pact with them.";
      if (other.inbox.some((e) => e.type === "pact" && e.from === me)) return "Your envoy is already on the way.";
    }
    if (kind === "raid" && !neighbours(t, me).includes(target)) return "You can only raid a ruler whose land touches yours.";
    if (kind === "raid") pay("A-3");
    if (kind === "rumours" || kind === "spy") pay("T-4");
    if (kind === "spy") {
      if (has(other, "paranoid")) {
        say(t, `Your spy was caught at ${name(target)}'s court. You learn nothing.`, me, "bad");
        say(t, `You caught a spy from ${name(me)} in your court.`, target, "good");
      } else {
        const truth = GOALS.find((g) => g.id === other.goal)!.name;
        const decoy = pickOne(t, GOALS.filter((g) => g.id !== other.goal && (!g.multi || t.order.length > 1))).name;
        r.intel[target] = { round: t.round, m: { ...other.m }, g: other.g, w: other.w, goals: rnd(t) < 0.5 ? [truth, decoy] : [decoy, truth] };
        say(t, `Your spy reports from ${name(target)}'s court.`, me, "good");
      }
    } else {
      other.inbox.push({ type: kind as Envoy["type"], from: me });
      const sent: Record<string, string> = { pact: `Your envoy rides to ${name(target)} with the offer of a pact.`, raid: `Your raiders ride for ${name(target)}'s border.`, rumours: `Your whisperers set to work on ${name(target)}'s good name.` };
      say(t, sent[kind], me);
    }
  }
  return null;
}

/** The armies that are due arrive. A province nobody came to defend changes hands without a fight. */
function theMarches(t: KingState, name: Name) {
  for (const m of t.marches.filter((x) => x.due <= t.round)) {
    const p = t.map[m.province];
    const from = t.rulers[m.from];
    const owner = p.owner ? t.rulers[p.owner] : null;
    if (!from.alive || !owner?.alive || p.owner === m.from) continue; // nothing left to fight over
    const them = name(m.from);
    const me = name(p.owner!);
    const move = (who: string, code: string) => shift(t, who, fx(code).m);
    hit(t, p.owner!, m.from);
    const attack = from.m.a + rnd(t) * 30 + (m.betray ? 15 : 0) + (has(from, "warlord") ? 10 : 0);
    const defence = owner.m.a + rnd(t) * 30 + KING.stand + (has(owner, "warlord") ? 5 : 0) + (p.fort ? KING.fort : 0);
    if (m.defended && defence >= attack) {
      move(p.owner!, "A-4 N+3");
      move(m.from, "A-10 N-4");
      say(t, `${me} held ${p.name} against ${them}'s army.`, null, "raid");
    } else {
      const lost = p.owner!;
      p.owner = m.from;
      p.fort = false;
      if (m.defended) (move(lost, "A-6 P-5 N-4"), move(m.from, "A-3 N+3"));
      else (move(lost, "P-3 N-4"), move(m.from, "N+3"));
      say(t, m.defended ? `${them} has taken ${p.name} from ${me} in battle.` : `${them} has taken ${p.name} from ${me}. Nobody came to defend it.`, null, "raid");
    }
  }
  t.marches = t.marches.filter((x) => x.due > t.round);
}

// ---------------------------------------------------------------- deals

const PACK: (keyof Pack)[] = ["g", "w", "t", "a"];
const packOf = (x: any): Pack => {
  const out: Pack = { g: 0, w: 0, t: 0, a: 0 };
  for (const k of PACK) out[k] = clamp(Math.floor(Number(x?.[k]) || 0), 0, KING.dealMax);
  return out;
};
const empty = (p: Pack) => PACK.every((k) => !p[k]);
const packText = (p: Pack, lent = false) => PACK.filter((k) => p[k]).map((k) => `${p[k]} ${k === "t" ? "gold" : k === "a" ? (lent ? "soldiers on loan" : "soldiers") : NAMES[k]}`).join(", ") || "nothing";
/** Nobody may hand over their last coin or their last soldier: that would be giving away the throne. */
const affords = (r: Ruler, p: Pack) => r.g >= p.g && r.w >= p.w && r.m.t > p.t && r.m.a > p.a;

function offer(t: KingState, players: Who[], name: Name, me: string, msg: any): string | null {
  const r = t.rulers[me];
  const to = String(msg.to);
  const other = t.rulers[to];
  if (!r.alive) return "You have lost your throne.";
  if (urgentLeft(r) || eventOf(r)?.picked === null) return "Deal with your event first.";
  if (r.decree) return "You have already ended your turn.";
  if (r.used.rival) return "You have already made your move on another ruler this turn.";
  if (!other?.alive || to === me) return "Choose another ruler who is still on a throne.";
  const give = packOf(msg.give);
  const want = packOf(msg.want);
  if (empty(give) && empty(want)) return "Put something in the deal.";
  if (!affords(r, give)) return "You do not have that much to give.";
  r.used.rival = "deal";
  const o: Offer = { id: t.nextId++, from: me, to, give, want, loan: !!msg.loan && (give.a > 0 || want.a > 0) };
  t.offers = t.offers.filter((x) => !(x.from === me && x.to === to)); // a new offer replaces the last one to the same ruler
  t.offers.push(o);
  // The computer makes up its mind at once.
  if (players.find((p) => p.id === to)?.bot) {
    if (botLikes(t, to, o)) accept(t, name, to, o.id);
    else {
      t.offers = t.offers.filter((x) => x !== o);
      say(t, `${name(to)} turned down your offer.`, me);
    }
  }
  return null;
}

function accept(t: KingState, name: Name, me: string, id: number): string | null {
  const o = t.offers.find((x) => x.id === id && x.to === me);
  if (!o) return "That offer is no longer on the table.";
  const a = t.rulers[o.from];
  const b = t.rulers[me];
  t.offers = t.offers.filter((x) => x !== o);
  if (!a.alive || !b.alive) return "That offer is no longer on the table.";
  if (!affords(a, o.give)) return `${name(o.from)} no longer has what they offered.`;
  if (!affords(b, o.want)) return "You do not have what they are asking for.";
  const send = (from: string, to: string, p: Pack) => {
    shift(t, from, { g: -p.g, w: -p.w, t: -p.t, a: -p.a }, { raw: true });
    shift(t, to, { g: p.g, w: p.w, t: p.t, a: p.a }, { raw: true });
    // The people notice grain leaving, and the lords notice timber leaving.
    if (p.g >= 5) (shift(t, from, { p: -2 }), shift(t, to, { p: 2 }));
    if (p.w >= 5) (shift(t, from, { n: -2 }), shift(t, to, { n: 2 }));
    if (!empty(p)) hit(t, to, from);
  };
  send(o.from, me, o.give);
  send(me, o.from, o.want);
  if (o.loan) {
    if (o.give.a) t.loans.push({ from: o.from, to: me, a: o.give.a, due: t.round + KING.loanSeasons });
    if (o.want.a) t.loans.push({ from: me, to: o.from, a: o.want.a, due: t.round + KING.loanSeasons });
  }
  const A = name(o.from);
  const B = name(me);
  say(t, empty(o.want) ? `${A} sent ${B} ${packText(o.give, o.loan)}.` : empty(o.give) ? `${B} sent ${A} ${packText(o.want, o.loan)}.` : `${A} and ${B} struck a deal: ${packText(o.give, o.loan)} for ${packText(o.want, o.loan)}.`, null, "deal");
  return null;
}

/** Would a computer ruler take this deal? Only if it is fair and leaves them safe. */
function botLikes(t: KingState, id: string, o: Offer): boolean {
  const r = t.rulers[id];
  if (!affords(r, o.want)) return false;
  const worth = (p: Pack) => p.g + p.w + p.t * 1.2 + p.a * 1.5;
  const after = { ...r.m, t: r.m.t + o.give.t - o.want.t, a: r.m.a + o.give.a - o.want.a };
  if (M.some((k) => after[k] < 22 || after[k] > 78)) return false;
  if (r.g - o.want.g + o.give.g < 8) return false;
  return worth(o.give) >= worth(o.want);
}

// ---------------------------------------------------------------- the bots

/** How dangerous a set of bars is: nothing in the middle, a lot near either end. */
const danger = (m: Record<Meter, number>) => M.reduce((sum, k) => sum + ((m[k] - 50) / 50) ** 2, 0);

function botTurn(t: KingState, name: Name, id: string, bots: Set<string>) {
  const r = t.rulers[id];
  // Short of grain with gold to spare, a computer ruler looks for someone to buy from.
  if (r.g < 8 && r.m.t > 40) {
    const sellers = living(t).filter((o) => o !== id && !t.offers.some((x) => x.from === id));
    if (sellers.length) {
      const to = pickOne(t, sellers);
      const o: Offer = { id: t.nextId++, from: id, to, give: { g: 0, w: 0, t: 8, a: 0 }, want: { g: 8, w: 0, t: 0, a: 0 }, loan: false };
      t.offers.push(o);
      r.used.rival = "deal";
      if (bots.has(to)) botLikes(t, to, o) ? accept(t, name, to, o.id) : (t.offers = t.offers.filter((x) => x !== o));
    }
  }
  const weigh = (h: HandCard) =>
    choicesOf(t, h, name).map((o, i) => {
      const after = { ...r.m };
      const p = o.c?.lose ? (o.c.odds ?? 50) / 100 : 1;
      const scale = h.env ? 1 : KING.cardScale;
      for (const k of M) after[k] += ((o.e.m[k] ?? 0) * p + (o.c?.lose?.e.m[k] ?? 0) * (1 - p)) * scale;
      const hungry = r.g + (o.e.s.g ?? 0) < 6 ? 0.15 : 0;
      return { i, score: danger(after) + hungry + rnd(t) * 0.08 };
    });
  for (const h of r.hand) if (h.picked === null) resolveCard(t, name, id, h, weigh(h).sort((a, b) => a.score - b.score)[0].i);
  if (r.decree) return;

  const c = KING.cost;
  const others = living(t).filter((o) => o !== id);
  const strangers = others.filter((o) => !pacted(t, id, o));
  const near = neighbours(t, id).filter((o) => !pacted(t, id, o));
  const open = t.map.filter((p) => !p.owner && !p.seat && nextTo(t, id, p));
  const mine = land(t, id);
  const standing = t.factions.filter((f) => !f.broken);
  const go = (kind: string, target = "") => void action(t, name, id, kind, target);

  // The map action: defend what is threatened, then land, then soldiers, then the factions.
  let roll = rnd(t);
  const threatened = t.marches.find((m) => t.map[m.province].owner === id && !m.defended);
  const wanted = open.sort((a, b) => Number(b.terrain === (r.g < 12 ? "farm" : "forest")) - Number(a.terrain === (r.g < 12 ? "farm" : "forest")))[0];
  const prize = t.map.filter((p) => p.owner && near.includes(p.owner) && !p.capital && nextTo(t, id, p));
  if (threatened && r.m.a > 25) go("defend", String(threatened.province));
  else if (wanted && r.w >= c.claim.w && r.m.t > 40 && mine.length < 7 && roll < 0.7) go("claim", String(wanted.id));
  else if (r.m.a < 35 && r.g >= 12 && r.m.t > 35) go("muster");
  else if (r.m.a > 70) go("retire");
  else if (prize.length && r.m.a > 62 && r.m.t > 35 && roll < 0.5) go("attack", String(pickOne(t, prize).id));
  else if (r.m.a > 64 && standing.length) go("strike", pickOne(t, standing).id);
  else if (r.m.t > 55 && standing.length && roll > 0.6) go("court", pickOne(t, standing).id);

  // The move on another ruler.
  roll = rnd(t);
  if (r.used.rival || roll < 0.4) return void (r.decree = { kind: "none" });
  if (near.length && r.m.a > 60 && roll < 0.6) go("raid", pickOne(t, near));
  else if (strangers.length && roll < 0.8) go("pact", pickOne(t, strangers));
  else if (strangers.length && r.m.t > 30) go("rumours", pickOne(t, strangers));
  r.decree = { kind: "none" };
}

// ---------------------------------------------------------------- the end of a season

/** The season ends once every player who is here has ended their turn. */
function advance(t: KingState, players: Who[], now: number) {
  if (t.over) return;
  const here = players.filter((p) => !p.bot && p.connected !== false && t.rulers[p.id]);
  if (here.length && here.every((p) => done(t.rulers[p.id]))) endSeason(t, players, now);
}

/** A player has come or gone: someone may no longer be worth waiting for. */
export const kingCheck = advance;

/** The host may end the season for everyone. */
export function kingForce(t: KingState, players: Who[], now: number) {
  if (!t.over) endSeason(t, players, now);
}

export function kingTick(t: KingState, players: Who[], now: number) {
  if (!t.over && t.deadline !== null && now >= t.deadline) endSeason(t, players, now);
}

export const kingAlarm = (t: KingState): number | null => (t.over ? null : t.deadline);

function endSeason(t: KingState, players: Who[], now: number) {
  const name = label(players);
  const bots = new Set(players.filter((p) => p.bot).map((p) => p.id));
  t.offers = [];

  // Anyone who did not finish has it finished for them.
  for (const id of living(t)) {
    const r = t.rulers[id];
    if (bots.has(id)) botTurn(t, name, id, bots);
    else {
      for (const h of r.hand) {
        if (h.picked !== null) continue;
        const options = choicesOf(t, h, name);
        resolveCard(t, name, id, h, Math.floor(rnd(t) * options.length), true);
        say(t, `You did not answer in time, so your council chose for you: “${options[h.picked!].label}”. ${h.say}`, id, "bad");
      }
    }
    r.decree ??= { kind: "none" };
  }

  // Exiles whisper.
  for (const id of t.order) {
    const w = t.rulers[id].whisper;
    if (!w || w === "none" || !t.rulers[w.target]?.alive) continue;
    const d = shift(t, w.target, { [w.meter]: w.up ? KING.whisper : -KING.whisper });
    hit(t, w.target, id);
    say(t, `${has(t.rulers[w.target], "paranoid") ? `${name(id)}, in exile, whispers` : "Somebody in exile whispers"} against you at court: ${NAMES[w.meter]} ${signed(d[w.meter] ?? 0)}.`, w.target, "bad");
  }

  theMarches(t, name);
  theFactions(t, name);
  theCrisis(t);

  // Thrones fall.
  for (const id of living(t)) {
    const r = t.rulers[id];
    const k = M.find((x) => r.m[x] <= 0 || r.m[x] >= 100);
    if (!k) continue;
    const high = r.m[k] >= 100;
    r.alive = false;
    r.fellRound = t.round;
    r.fell = { meter: k, high };
    r.inbox = [];
    t.pacts = t.pacts.filter((x) => x.a !== id && x.b !== id);
    t.loans = t.loans.filter((x) => x.from !== id && x.to !== id);
    t.marches = t.marches.filter((x) => x.from !== id && t.map[x.province].owner !== id);
    for (const p of land(t, id)) Object.assign(p, { owner: null, capital: false, fort: false });
    const meter = METERS.find((x) => x.id === k)!;
    say(t, `${name(id)} has fallen. ${high ? meter.highThem : meter.lowThem} Their land lies empty.`, null, "fall");
    for (const by of r.hitBy) {
      t.rulers[by].broke++;
      say(t, `Your hand was in ${name(id)}'s fall.`, by, "good");
    }
  }

  // The end, or the next season.
  const left = living(t);
  // Once every person has fallen there is nobody left to play for (a table of only computers plays on: that is how the balance is tested).
  const peopleGone = t.order.some((id) => !bots.has(id)) && !left.some((id) => !bots.has(id));
  if (t.round >= t.rounds || peopleGone || (t.order.length > 1 && left.length <= 1)) return finish(t, name);
  t.round++;
  say(t, `Season ${t.round} of ${t.rounds} begins.`, null, "season");
  // The harvest and the recruits come in with the new season, too late to save a throne that has just fallen.
  theHarvest(t);
  for (const id of left) shift(t, id, { a: KING.recruits }, { raw: true });
  // Lent soldiers fall due.
  for (const loan of t.loans.filter((x) => x.due <= t.round)) t.rulers[loan.to].inbox.push({ type: "due", from: loan.from, amount: loan.a });
  t.loans = t.loans.filter((x) => x.due > t.round);
  for (const id of t.order) deal(t, id);
  unmask(t, name);
  t.deadline = t.timerSec ? now + t.timerSec * 1000 : null;
}

/** What a ruler's land gives and what their kingdom uses in one season. */
export function ledger(t: KingState, id: string) {
  const mine = land(t, id).filter((p) => !p.blight);
  const count = (k: Terrain) => mine.filter((p) => p.terrain === k).length;
  return {
    grain: count("farm") * KING.yields.farm - KING.eat.base - land(t, id).length * KING.eat.province,
    timber: count("forest") * KING.yields.forest - KING.wood,
    gold: count("hills") * KING.yields.hills,
  };
}

/** The land gives, the kingdom eats, and an empty store hurts. */
function theHarvest(t: KingState) {
  for (const id of living(t)) {
    const r = t.rulers[id];
    const l = ledger(t, id);
    const hungry = r.g + l.grain < 0;
    const bare = r.w + l.timber < 0;
    shift(t, id, { g: l.grain, w: l.timber, t: l.gold }, { raw: true });
    if (hungry) {
      shift(t, id, fx(KING.hunger).m);
      say(t, "Your granaries are empty. The people and the army go hungry.", id, "bad");
    }
    if (bare) {
      shift(t, id, fx(KING.rot).m);
      say(t, "You have no timber. Roofs leak and walls crumble, and the lords complain.", id, "bad");
    }
  }
}

/** The factions grow or fade, and now and then do something to somebody, most often a neighbour. */
function theFactions(t: KingState, name: Name) {
  for (const f of t.factions) {
    if (f.broken) continue;
    const def = factionDef(f.id);
    const before = f.power;
    const x = rnd(t);
    if (x < def.up) f.power = Math.min(10, f.power + 1);
    else if (x > 0.82) f.power = Math.max(1, f.power - 1);
    const alive = living(t);
    if (f.power >= 10) {
      say(t, def.apex.say, null, "faction");
      for (const id of alive) {
        if ((f.fav[id] ?? 0) >= 3) say(t, `${def.name} remembers its friends. You are spared.`, id, "good");
        else shift(t, id, def.apex.e.m, { jitter: true });
      }
      f.power = 5;
      continue;
    }
    if (before < 8 && f.power >= 8) say(t, `${def.name} is growing dangerously strong.`, null, "faction");
    if (!alive.length || rnd(t) >= 0.2 + f.power * 0.05) continue;
    const seat = t.map.find((p) => p.seat === f.id);
    const target = weighted(t, alive, (id) => (seat && nextTo(t, id, seat) ? 3 : 1));
    const harm = rnd(t) < clamp(def.lean - (f.fav[target] ?? 0) * 0.12, 0.05, 0.95);
    const move = harm ? def.harm : def.help;
    shift(t, target, move.e.m, { jitter: true, scale: 0.6 + f.power * 0.08 });
    say(t, move.say.replace("{R}", name(target)), null, harm ? "faction" : "boon");
  }
}

/** The crisis creeps closer, strikes everyone three times unless it is held back, and spreads across the map. */
function theCrisis(t: KingState) {
  const c = t.crisis;
  if (c.clearAt !== null && t.round >= c.clearAt) {
    for (const p of t.map) p.blight = false;
    c.clearAt = null;
  }
  if (c.done) return;
  const def = crisisDef(t);
  c.threat = Math.max(0, c.threat + (100 / t.rounds) * 1.15 + rnd(t) * 6 - 3);
  while (c.strikes < 3 && c.threat >= 33.4 * (c.strikes + 1) - 0.2) {
    c.strikes++;
    say(t, def.strikes[c.strikes - 1], null, "crisis");
    for (const id of living(t)) {
      const shielded = def.shield && t.rulers[id].m[def.shield] >= 60;
      shift(t, id, def.e.m, { jitter: true, scale: KING.blows[c.strikes - 1] * (shielded ? 0.5 : 1) });
      if (shielded) say(t, `Your ${NAMES[def.shield!]} softens the blow.`, id, "good");
    }
    // It spreads from where it came in. Land it has reached gives nothing until it has passed.
    for (const p of t.map) if (dist(p, t.map[c.origin]) <= c.strikes) p.blight = true;
    if (c.strikes === 3) {
      c.done = true;
      c.clearAt = t.round + 2;
    }
  }
}

export function goalMet(t: KingState, id: string): boolean {
  const r = t.rulers[id];
  const left = living(t);
  switch (r.goal) {
    case "hoarder": return r.alive && r.m.t >= 70;
    case "conqueror": return r.alive && r.m.a >= 70;
    case "peoples": return r.alive && r.m.p >= 70;
    case "courtier": return r.alive && r.m.n >= 70;
    case "balanced": return r.alive && M.every((k) => r.m[k] >= 35 && r.m[k] <= 65);
    case "servant": return (liveFaction(t, r.goalFaction ?? "")?.power ?? 0) >= 7;
    case "saviour": return r.helps >= 3;
    case "landlord": return r.alive && land(t, id).length >= 6;
    case "granary": return r.alive && r.g >= 40;
    case "lastcrown": return r.alive && left.length === 1;
    case "kingbreaker": return r.broke >= 1;
    case "peacemaker": return r.alive && !r.oathbreaker && t.pacts.some((x) => x.a === id || x.b === id);
    default: return false;
  }
}

function finish(t: KingState, name: Name) {
  t.over = true;
  t.deadline = null;
  t.offers = [];
  const c = t.crisis;
  // Only a crisis that was outlasted counts as held back, not one the game ended too early to meet.
  if (!c.done && t.round >= t.rounds) {
    c.averted = true;
    say(t, crisisDef(t).averted, null, "boon");
  }
  const most = Math.max(...t.order.map((id) => t.rulers[id].helps));
  const g = KING.glory;
  const rows = t.order.map((id) => {
    const r = t.rulers[id];
    const seasons = r.alive ? t.rounds : (r.fellRound ?? 1) - 1;
    const met = goalMet(t, id);
    const hero = most >= 2 && r.helps === most;
    const averted = c.averted && r.alive;
    const held = land(t, id).length;
    return { id, seasons, alive: r.alive, goalMet: met, hero, broke: r.broke, averted, land: held, glory: seasons * g.season + (r.alive ? g.throne : 0) + (met ? g.goal : 0) + (hero ? g.hero : 0) + r.broke * g.broke + (averted ? g.averted : 0) + held * g.province };
  });
  rows.sort((a, b) => b.glory - a.glory || Number(b.alive) - Number(a.alive));
  const winners = rows.filter((x) => x.glory === rows[0].glory && x.alive === rows[0].alive).map((x) => x.id);
  t.result = { winners, rows };
  say(t, t.order.length === 1 ? `Your reign is over. You earned ${rows[0].glory} glory.` : `The age is over. ${winners.map(name).join(" and ")} ${winners.length === 1 ? "wins" : "share the win"} with ${rows[0].glory} glory.`, null, "season");
}

// ---------------------------------------------------------------- what one player may see

type Hint = { k: string; dir: "up" | "down" | "?" };

/** The arrows on a choice: which bars and stores it moves and which way, but never by how much. */
function hints(t: KingState, o: { e: Effects; risky?: boolean; c?: Choice }, env: boolean): { arrows: Hint[]; notes: string[] } {
  const arrows: Hint[] = [];
  const other = o.c?.lose?.e;
  const both = (pick: (e: Effects) => number | undefined, k: string) => {
    const a = pick(o.e) ?? 0;
    const b = other ? (pick(other) ?? 0) : a;
    if (!a && !b) return;
    arrows.push({ k, dir: env && o.risky ? "?" : a > 0 && b > 0 ? "up" : a < 0 && b < 0 ? "down" : "?" });
  };
  for (const k of M) both((e) => e.m[k], k);
  for (const k of ["g", "w"] as Stock[]) both((e) => e.s[k], k);
  const notes: string[] = [];
  const all = other ? [o.e, other] : [o.e];
  for (const f of t.factions) {
    if (f.broken) continue;
    const fav = all.map((e) => e.fav[f.id] ?? 0);
    const pow = all.map((e) => e.pow[f.id] ?? 0);
    const nm = factionDef(f.id).name;
    if (fav.every((v) => v > 0)) notes.push(`${nm} will like this`);
    else if (fav.every((v) => v < 0)) notes.push(`${nm} will not like this`);
    if (pow.every((v) => v > 0)) notes.push(`${nm} grows stronger`);
    else if (pow.every((v) => v < 0)) notes.push(`${nm} grows weaker`);
  }
  if (all.every((e) => e.help > 0)) notes.push("holds back the crisis");
  if (all.every((e) => e.threat > 0)) notes.push("makes the crisis worse");
  if (all.some((e) => Object.keys(e.nbr).length)) notes.push("your neighbours will feel it");
  if (all.some((e) => Object.keys(e.all).length)) notes.push("every other ruler will feel it");
  return { arrows, notes };
}

function standing(r: Ruler): "steady" | "shaky" | "brink" | "fallen" {
  if (!r.alive) return "fallen";
  const edge = Math.min(...M.map((k) => Math.min(r.m[k], 100 - r.m[k])));
  return edge <= KING.brink ? "brink" : edge <= KING.shaky ? "shaky" : "steady";
}

const goalView = (r: Ruler) => {
  const g = GOALS.find((x) => x.id === r.goal)!;
  return { name: g.name, text: g.text.replace("{F}", r.goalFaction ? factionDef(r.goalFaction).name : "a faction") };
};
const traitView = (r: Ruler) => r.traits.map((id) => TRAITS.find((x) => x.id === id)!).map((x) => ({ name: x.name, text: x.text }));

export function kingView(t: KingState, players: Who[], me: string, now: number) {
  const mine = t.rulers[me];
  const name = label(players);
  const turn = (r: Ruler) => (!r.alive ? (r.whisper === null ? "whisper" : "done") : urgentLeft(r) ? "urgent" : eventOf(r)?.picked === null ? "card" : r.decree === null ? "act" : "done");
  // What is coming, as far as anyone can tell: the blows of the crisis if nobody holds it back, and factions close to full power.
  const forecast: { round: number; kind: string; name: string }[] = [];
  if (!t.over) {
    const pace = (100 / t.rounds) * 1.15;
    for (let blow = t.crisis.strikes + 1; blow <= 3 && !t.crisis.done; blow++) {
      const round = t.round + Math.max(0, Math.ceil((33.4 * blow - t.crisis.threat) / pace) - 1);
      if (round <= t.rounds) forecast.push({ round, kind: "crisis", name: `${crisisDef(t).name}: blow ${blow} of 3, if nobody holds it back` });
    }
    for (const f of t.factions) if (!f.broken && f.power >= 8) forecast.push({ round: Math.min(t.rounds, t.round + (10 - f.power)), kind: f.id, name: `${factionDef(f.id).name} is close to full power` });
  }
  const cardKind = (id: string) => {
    const def = cardById(id)!;
    return def.crisis ? "crisis" : def.faction ? def.faction : def.trait ? "trait" : "court";
  };
  return {
    round: t.round,
    rounds: t.rounds,
    timerSec: t.timerSec,
    deadline: t.deadline,
    over: t.over,
    me: mine
      ? {
          alive: mine.alive,
          m: mine.m,
          g: mine.g,
          w: mine.w,
          /** What the land gives and the kingdom uses, each season. */
          ledger: ledger(t, me),
          neighbours: mine.alive ? neighbours(t, me) : [],
          traits: traitView(mine),
          goal: goalView(mine),
          /** What the ruler has to do next: answer what was sent, face the event, act (or end the turn), or nothing. */
          turn: turn(mine),
          /** Whether this turn's map action and move on a rival have been spent. */
          used: { map: !!mine.used.map, rival: !!mine.used.rival },
          hand: mine.hand.map((h) => {
            const spec = h.env ? envoySpec(t, h.env, name(h.env.from)) : null;
            const def = h.card ? cardById(h.card)! : null;
            const options = choicesOf(t, h, name);
            return {
              uid: h.uid,
              urgent: !!h.env,
              title: spec?.title ?? def!.title,
              kind: h.env ? h.env.type : cardKind(h.card!),
              from: h.env ? name(h.env.from) : def!.crisis ? crisisDef(t).name : def!.faction ? factionDef(def!.faction).name : "Your court",
              text: spec?.text ?? def!.text,
              picked: h.picked,
              pickedLabel: h.picked === null ? null : options[h.picked].label,
              auto: !!h.auto,
              say: h.say ?? null,
              d: h.d ?? null,
              luck: h.luck ?? null,
              choices: h.picked === null ? options.map((o) => ({ label: o.label, risky: !!o.risky, ...hints(t, o, !!h.env) })) : null,
            };
          }),
          decree: mine.decree,
          whisper: mine.whisper === null ? null : mine.whisper === "none" ? { skip: true } : mine.whisper,
          done: done(mine),
          fell: mine.fell ? { round: mine.fellRound, text: mine.fell.high ? METERS.find((x) => x.id === mine.fell!.meter)!.high : METERS.find((x) => x.id === mine.fell!.meter)!.low } : null,
          intel: Object.entries(mine.intel).map(([id, x]) => ({ id, ...x })),
          loans: t.loans.filter((x) => x.from === me || x.to === me),
        }
      : null,
    rulers: t.order.map((id) => {
      const r = t.rulers[id];
      const open = t.over || id === me || (!!mine && pacted(t, me, id));
      return { id, alive: r.alive, standing: standing(r), done: done(r), pact: !!mine && pacted(t, me, id), fellRound: r.fellRound, land: land(t, id).length, m: open ? r.m : null, g: open ? r.g : null, w: open ? r.w : null };
    }),
    size: t.size,
    map: t.map.map((p) => ({ id: p.id, q: p.q, r: p.r, name: p.name, terrain: p.terrain, owner: p.owner, capital: p.capital, seat: p.seat, fort: p.fort, blight: p.blight })),
    factions: t.factions.map((f) => ({ id: f.id, name: factionDef(f.id).name, blurb: factionDef(f.id).blurb, power: f.power, broken: !!f.broken, fav: f.fav[me] ?? 0 })),
    crisis: { name: crisisDef(t).name, threat: clamp(Math.round(t.crisis.threat), 0, 100), strikes: t.crisis.strikes, done: t.crisis.done, averted: t.crisis.averted, origin: t.crisis.origin },
    offers: t.offers.filter((o) => o.from === me || o.to === me),
    /** Armies on the march are no secret. Whether anyone has come to meet them is. */
    marches: t.marches.map((m) => ({ province: m.province, from: m.from, due: m.due, defended: t.map[m.province].owner === me ? m.defended : null })),
    forecast,
    news: t.news.filter((n) => n.to === null || n.to === me).map((n) => ({ id: n.id, round: n.round, text: n.text, kind: n.kind ?? "", mine: n.to !== null, who: n.who ?? null })),
    result: t.result
      ? {
          winners: t.result.winners,
          rows: t.result.rows.map((x) => {
            const r = t.rulers[x.id];
            return { ...x, goal: goalView(r), traits: traitView(r).map((tr) => tr.name), m: r.m, helps: r.helps, fellRound: r.fellRound, fell: r.fell ? `${METERS.find((k) => k.id === r.fell!.meter)!.name} ${r.fell.high ? "too high" : "ran out"}` : null };
          }),
        }
      : null,
  };
}
