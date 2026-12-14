// Kingbreaker: rule a kingdom one card at a time, on a shared land that does not wait for you.
//
// Every ruler has four bars: Treasury, Army, People and Nobles. You hold a hand of four
// cards, each a short problem with two or three answers, and every season you play one of
// them; every answer pushes the bars up or down. A bar that is empty OR full when the season
// ends costs you the throne. Then, if you like, one decree: a gift, a pact, a raid, rumours,
// a spy, or a move on one of the factions. What you send to another ruler arrives next
// season as a card they must answer before anything else.
//
// The land lives without you. Factions grow, help their friends and hurt their enemies. A
// crisis creeps closer every season unless the rulers pay to hold it back. Dice are rolled
// where nobody can see them. Every ruler also has two traits and a secret goal, and each
// game draws its own factions and crisis, so no two games are alike.
//
// Like the trading game, this file is plain functions over a plain object, so every rule
// can be tested without a server. The writing lives in king-cards.ts.

import { CARDS, CRISES, FACTIONS, GOALS, METERS, TRAITS, cardById, fx, type Choice, type Effects, type Meter } from "./king-cards";
import { mulberry32, shuffle } from "./util";

export const KING = {
  minPlayers: 1,
  maxPlayers: 6,
  /** How many seasons a game may last. */
  lengths: [10, 15, 20],
  defaultLength: 15,
  /** Seconds for each season. 0 means no clock: the season ends when everyone is done. */
  timers: [0, 45, 60, 90],
  defaultTimer: 60,
  /** Every bar starts here, before traits. */
  start: 50,
  /** Cards in a hand. One is played each season and another is drawn. Cards sent by other rulers come on top of these. */
  hand: 4,
  /** Only one card is played a season, so each one counts for more than the number written on it. */
  cardScale: 1.5,
  factions: 4,
  /** The chance that the card a ruler draws is about the crisis, while they hold none. */
  crisisCard: 0.4,
  /** How far one "help" pushes the crisis back, shared between the living rulers. */
  helpPush: 12,
  /** A bar this close to either end is a warning to everyone else. */
  shaky: 25,
  brink: 12,
  /** What comes in by itself every season: taxes and recruits. Leave them alone and they pile up. */
  income: "T+3 A+2",
  /** How hard the crisis hits, the first, second and third time. */
  blows: [1, 1.5, 2],
  /** How much an exile's whisper moves a bar. */
  whisper: 4,
  glory: { season: 1, throne: 10, goal: 15, hero: 5, broke: 3, averted: 3 },
  decrees: [
    { id: "gift", name: "Send gold", needs: "ruler", cost: "T-8", text: "They get a card: take it (Treasury +10 for them) or send it back. A kindness, unless their vault is already too full." },
    { id: "pact", name: "Offer a pact", needs: "ruler", cost: "", text: "If they agree, you both gain Nobles and People, and each of you can see the other's bars. Raiding a pact partner is a betrayal everyone hears about." },
    { id: "raid", name: "Send raiders", needs: "ruler", cost: "A-3", text: "They get a card: fight (hidden dice, your Army against theirs), pay you off, or let their villages burn." },
    { id: "rumours", name: "Spread rumours", needs: "ruler", cost: "T-4", text: "They get a card that hurts whatever they choose. Your name is not on it, unless they hunt for you and get lucky." },
    { id: "spy", name: "Send a spy", needs: "ruler", cost: "T-4", text: "You see their exact bars, and their secret goal narrowed down to two." },
    { id: "court", name: "Court a faction", needs: "faction", cost: "T-6", text: "It likes you more (and helps those it likes). It also grows a little stronger." },
    { id: "strike", name: "Strike a faction", needs: "faction", cost: "A-6", text: "It grows weaker, and it will not forget who did it." },
  ],
};

const M: Meter[] = ["t", "a", "p", "n"];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface Envoy {
  type: "gift" | "pact" | "raid" | "rumours";
  from: string;
  /** A raid on a pact partner. */
  betray?: boolean;
}

export interface HandCard {
  uid: number;
  card?: string;
  env?: Envoy;
  picked: number | null;
  /** Nobody chose in time, so the council chose. */
  auto?: boolean;
  say?: string;
  d?: Partial<Record<Meter, number>>;
  luck?: "win" | "lose";
}

export interface Ruler {
  m: Record<Meter, number>;
  traits: string[];
  goal: string;
  goalFaction?: string;
  alive: boolean;
  fellRound: number | null;
  fell: { meter: Meter; high: boolean } | null;
  deck: string[];
  crisisSeen: number;
  hand: HandCard[];
  /** What other rulers have sent: it becomes cards next season. */
  inbox: Envoy[];
  /** This season's decree. null means not yet decided. */
  decree: { kind: string; target?: string } | null;
  /** An exile's move this season. null means not yet decided. */
  whisper: { target: string; meter: Meter; up: boolean } | "none" | null;
  /** Who reached this ruler this season, for the Kingbreaker goal. */
  hitBy: string[];
  helps: number;
  broke: number;
  oathbreaker: boolean;
  intel: Record<string, { round: number; m: Record<Meter, number>; goals: string[] }>;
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
  factions: { id: string; power: number; fav: Record<string, number> }[];
  crisis: { id: string; threat: number; strikes: number; done: boolean; averted: boolean };
  pacts: { a: string; b: string }[];
  news: { id: number; round: number; text: string; to: string | null; kind?: string; /** Whose deed it was. */ who?: string }[];
  nextId: number;
  result: null | {
    winners: string[];
    rows: { id: string; glory: number; seasons: number; alive: boolean; goalMet: boolean; hero: boolean; broke: number; averted: boolean }[];
  };
}

type Who = { id: string; name: string; bot?: boolean; connected?: boolean };

// ---------------------------------------------------------------- small helpers

/** Hidden dice. The same seed and the same moves always give the same rolls. */
function rnd(t: KingState): number {
  const r = mulberry32((t.seed ^ Math.imul(++t.rolls, 0x9e3779b1)) >>> 0);
  r();
  return r();
}
const pickOne = <T>(t: KingState, arr: T[]): T => arr[Math.floor(rnd(t) * arr.length)];

function say(t: KingState, text: string, to: string | null = null, kind?: string, who?: string) {
  t.news.push({ id: t.nextId++, round: t.round, text, to, kind, who });
  if (t.news.length > 400) t.news.splice(0, t.news.length - 400);
}

const label = (players: Who[]) => (id: string) => players.find((p) => p.id === id)?.name ?? "A ruler";
const living = (t: KingState) => t.order.filter((id) => t.rulers[id].alive);
const has = (r: Ruler, trait: string) => r.traits.includes(trait);
const faction = (t: KingState, id: string) => t.factions.find((f) => f.id === id);
const factionDef = (id: string) => FACTIONS.find((f) => f.id === id)!;
const crisisDef = (t: KingState) => CRISES.find((c) => c.id === t.crisis.id)!;
export const pacted = (t: KingState, a: string, b: string) => t.pacts.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));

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

/** Make something happen to a ruler. Returns how far each bar really moved. */
function apply(t: KingState, id: string, e: Effects, o: { jitter?: boolean; scale?: number } = {}): Partial<Record<Meter, number>> {
  const r = t.rulers[id];
  const d: Partial<Record<Meter, number>> = {};
  if (!r || !r.alive) return d;
  for (const k of M) {
    const base = e.m[k];
    if (!base) continue;
    let v = base * (o.scale ?? 1);
    if (o.jitter && Math.abs(v) >= 4) v += Math.floor(rnd(t) * 5) - 2; // the dice add or take up to 2
    v = Math.round(bend(r, k, v));
    if (v === 0) v = base > 0 ? 1 : -1;
    const was = r.m[k];
    r.m[k] = clamp(was + v, 0, 100);
    d[k] = r.m[k] - was;
  }
  for (const [fid, n] of Object.entries(e.fav)) {
    const f = faction(t, fid);
    if (f) f.fav[id] = clamp((f.fav[id] ?? 0) + n, -5, 5);
  }
  for (const [fid, n] of Object.entries(e.pow)) {
    const f = faction(t, fid);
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
    factions: [],
    crisis: { id: "", threat: 0, strikes: 0, done: false, averted: false },
    pacts: [],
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
      traits,
      goal,
      goalFaction: goal === "servant" ? t.factions[Math.floor(rng() * t.factions.length)].id : undefined,
      alive: true,
      fellRound: null,
      fell: null,
      deck: [],
      crisisSeen: Math.floor(rng() * 2),
      hand: [],
      inbox: [],
      decree: null,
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
  const c = crisisDef(t);
  say(t, `A new age begins. ${t.factions.map((f) => factionDef(f.id).name).join(", ")} share the land with ${players.length === 1 ? "you" : "the crowns"}.`, null, "season");
  say(t, c.intro, null, "crisis");
  for (const id of t.order) deal(t, id);
  t.deadline = t.timerSec ? now + t.timerSec * 1000 : null;
  return t;
}

/** The court cards one ruler can be dealt in this game. */
function buildDeck(t: KingState, r: Ruler): string[] {
  const ok = CARDS.filter((c) => !c.crisis && (!c.faction || faction(t, c.faction)) && (!c.trait || has(r, c.trait)));
  const rng = mulberry32((t.seed ^ Math.imul(++t.rolls, 0x85ebca6b)) >>> 0);
  return shuffle(ok, rng).map((c) => c.id);
}

const isCourt = (h: HandCard) => !h.env;
const playedCard = (r: Ruler) => r.hand.find((h) => isCourt(h) && h.picked !== null);
const urgentLeft = (r: Ruler) => r.hand.some((h) => h.env && h.picked === null);

/** A new season: whatever the other rulers sent goes on top, and the hand is filled back up from the court. */
function deal(t: KingState, id: string) {
  const r = t.rulers[id];
  // Cards not played stay in the hand. A crisis that has passed takes its cards with it.
  const kept = r.alive ? r.hand.filter((h) => isCourt(h) && h.picked === null && !(t.crisis.done && cardById(h.card!)?.crisis)) : [];
  r.hand = [];
  r.hitBy = [];
  r.decree = null;
  r.whisper = null;
  const inbox = r.inbox;
  r.inbox = [];
  if (!r.alive) return;
  for (const env of inbox) {
    if (env.type === "raid" && pacted(t, id, env.from)) env.betray = true;
    r.hand.push({ uid: t.nextId++, env, picked: null });
  }
  r.hand.push(...kept);
  for (let need = KING.hand - kept.length; need > 0; need--) {
    const holdsCrisis = r.hand.some((h) => h.card && cardById(h.card)?.crisis);
    if (!t.crisis.done && !holdsCrisis && rnd(t) < KING.crisisCard) {
      const mine = CARDS.filter((c) => c.crisis === t.crisis.id);
      r.hand.push({ uid: t.nextId++, card: mine[r.crisisSeen++ % mine.length].id, picked: null });
      continue;
    }
    if (!r.deck.length) r.deck = buildDeck(t, r).filter((c) => !r.hand.some((h) => h.card === c));
    r.hand.push({ uid: t.nextId++, card: r.deck.pop()!, picked: null });
  }
}

/** A raid on a pact partner is found out the moment the raiders cross the border. */
function unmask(t: KingState, name: (id: string) => string) {
  for (const id of t.order) {
    for (const h of t.rulers[id].hand) {
      if (!h.env?.betray || !pacted(t, id, h.env.from)) continue;
      breakPact(t, h.env.from, id);
      apply(t, h.env.from, fx("N-8 P-4"));
      say(t, `${name(h.env.from)} has broken the pact with ${name(id)} and sent raiders across the border!`, null, "betray");
    }
  }
}

// ---------------------------------------------------------------- cards

/** A card sent by another ruler, written out. The effects here are what the bots and the arrows go by. */
function envoySpec(env: Envoy, from: string): { title: string; text: string; choices: { label: string; e: Effects; risky?: boolean }[] } {
  switch (env.type) {
    case "gift":
      return { title: `A gift from ${from}`, text: `A chest of gold arrives from ${from}. A gift, the envoy says, with no conditions.`, choices: [
        { label: "Accept the gold", e: fx("T+10") },
        { label: "Send it back", e: fx("N-3") },
      ] };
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
    default:
      return { title: "Ugly rumours", text: "Somebody is spreading lies about you. They are in every tavern and every castle.", choices: [
        { label: "Crack down on the gossips", e: fx("P-8 A+2") },
        { label: "Ignore it", e: fx("N-7") },
        { label: "Hunt for whoever is behind it", e: fx("T-5"), risky: true },
      ] };
  }
}

function resolveEnvoy(t: KingState, name: (id: string) => string, id: string, h: HandCard, choice: number) {
  const env = h.env!;
  const r = t.rulers[id];
  const from = t.rulers[env.from];
  const me = name(id);
  const them = name(env.from);
  const add = (a: Partial<Record<Meter, number>>, b: Partial<Record<Meter, number>>) => {
    for (const k of M) if (b[k]) a[k] = (a[k] ?? 0) + b[k]!;
    return a;
  };
  if (env.type === "gift") {
    if (choice === 0) {
      h.d = apply(t, id, fx("T+10"));
      h.say = "You take the gold.";
      hit(t, id, env.from);
      say(t, `${me} accepted your gift of gold.`, env.from);
    } else {
      h.d = apply(t, id, fx("N-3"));
      h.say = "You send the chest back unopened. Your court calls it rude.";
      say(t, `${me} sent your gold back.`, env.from);
    }
  } else if (env.type === "pact") {
    if (choice === 0 && from?.alive && !pacted(t, id, env.from)) {
      t.pacts.push({ a: env.from, b: id });
      h.d = apply(t, id, fx("N+5 P+3"));
      apply(t, env.from, fx("N+5 P+3"));
      h.say = "The pact is sealed. You can now see the state of each other's realms.";
      say(t, `${them} and ${me} have sealed a pact.`, null, "pact");
    } else if (choice === 0) {
      h.d = {};
      h.say = "The envoy has already gone home. There is nobody left to sign with.";
    } else {
      h.d = apply(t, id, fx("N-2"));
      apply(t, env.from, fx("N-4"));
      h.say = "You send the envoy away.";
      say(t, `${me} refused your pact. Your court is embarrassed.`, env.from, "bad");
    }
  } else if (env.type === "raid") {
    hit(t, id, env.from);
    if (!from?.alive) {
      h.d = apply(t, id, fx("P+2"));
      h.say = "The raiders hear that their own crown has fallen, and scatter.";
    } else if (choice === 0) {
      const attack = from.m.a + rnd(t) * 30 + (env.betray ? 15 : 0) + (has(from, "warlord") ? 10 : 0);
      const defence = r.m.a + rnd(t) * 30 + (has(r, "warlord") ? 5 : 0);
      if (defence >= attack) {
        h.d = apply(t, id, fx("A-3 P+4 N+2"));
        apply(t, env.from, fx("A-10 N-4"));
        h.luck = "win";
        h.say = "Your soldiers throw the raiders back across the border.";
        say(t, `${me} threw back ${them}'s raiders.`, null, "raid");
      } else {
        h.d = apply(t, id, fx("T-12 P-6 A-5"));
        apply(t, env.from, fx("T+12 A-2"));
        h.luck = "lose";
        h.say = "Your soldiers are beaten. The raiders take what they like.";
        say(t, `${them}'s raiders sacked ${me}'s border towns.`, null, "raid");
      }
    } else if (choice === 1) {
      h.d = apply(t, id, fx("T-10"));
      apply(t, env.from, fx("T+10"));
      h.say = "The raiders count the gold, and go home.";
      say(t, `${me} paid ${them}'s raiders to go home.`, null, "raid");
    } else {
      h.d = apply(t, id, fx("P-10 N-3"));
      apply(t, env.from, fx("T+5"));
      h.say = "You watch the smoke from the walls.";
      say(t, `${them}'s raiders burned ${me}'s border villages.`, null, "raid");
    }
  } else {
    hit(t, id, env.from);
    if (choice === 0) {
      h.d = apply(t, id, fx("P-8 A+2"));
      h.say = "The gossips go quiet. So does everybody else.";
    } else if (choice === 1) {
      h.d = apply(t, id, fx("N-7"));
      h.say = "The lords repeat every word of it.";
    } else {
      h.d = apply(t, id, fx("T-5"));
      if (has(r, "paranoid") || rnd(t) < 0.5) {
        h.luck = "win";
        h.say = `Your agents trace the lies back to ${them}. Now everyone knows.`;
        apply(t, env.from, fx("N-8"));
        say(t, `${them} was caught spreading lies about ${me}.`, null, "betray");
        if (pacted(t, id, env.from)) {
          breakPact(t, env.from, id);
          say(t, `The pact between ${them} and ${me} is over.`, null, "betray");
        }
      } else {
        h.luck = "lose";
        h.say = "Your agents find nothing, and the rumours do their work.";
        add(h.d, apply(t, id, fx("N-4")));
      }
    }
  }
}

function resolveCard(t: KingState, name: (id: string) => string, id: string, h: HandCard, choice: number, auto = false) {
  h.picked = choice;
  if (auto) h.auto = true;
  if (h.env) return resolveEnvoy(t, name, id, h, choice);
  const c = cardById(h.card!)!.choices[choice];
  let out = c.win;
  if (c.lose) {
    const won = rnd(t) * 100 < (c.odds ?? 50) + (has(t.rulers[id], "lucky") ? 12 : 0);
    h.luck = won ? "win" : "lose";
    if (!won) out = c.lose;
  }
  h.say = out.say;
  h.d = apply(t, id, out.e, { jitter: true, scale: KING.cardScale });
  // What a ruler did about their card is no secret: the whole land talks about it.
  const title = cardById(h.card!)!.title;
  say(t, `${name(id)} faced ${title.startsWith("The ") ? "t" + title.slice(1) : title}: \u201c${c.label}\u201d.`, null, "deed", id);
}

const choicesOf = (h: HandCard, name: (id: string) => string): { label: string; e: Effects; risky?: boolean; c?: Choice }[] =>
  h.env ? envoySpec(h.env, name(h.env.from)).choices : cardById(h.card!)!.choices.map((c) => ({ label: c.label, e: c.win.e, risky: !!c.lose, c }));

// ---------------------------------------------------------------- what players do

/** A ruler is finished for the season once they have answered what was sent to them, played one card, and decreed (or passed). */
const done = (r: Ruler) => (r.alive ? !urgentLeft(r) && !!playedCard(r) && r.decree !== null : r.whisper !== null);

export function kingHandle(t: KingState, players: Who[], me: string, msg: any, now: number): string | null {
  if (t.over) return null;
  const r = t.rulers[me];
  if (!r) return "You are not a ruler in this game.";
  const name = label(players);
  const error = act(t, name, me, r, msg);
  if (!error) advance(t, players, now);
  return error;
}

function act(t: KingState, name: (id: string) => string, me: string, r: Ruler, msg: any): string | null {
  switch (msg?.type) {
    case "k.pick": {
      if (!r.alive) return "You have lost your throne.";
      const next = r.hand.find((h) => h.uid === msg.uid);
      if (!next || next.picked !== null) return null; // a double tap, or a card already answered
      if (isCourt(next) && urgentLeft(r)) return "First answer what the other rulers have sent you.";
      if (isCourt(next) && playedCard(r)) return "You have already played a card this season.";
      const n = Number(msg.choice);
      if (!Number.isInteger(n) || n < 0 || n >= choicesOf(next, name).length) return "That is not one of the choices.";
      resolveCard(t, name, me, next, n);
      return null;
    }
    case "k.decree": {
      if (!r.alive) return "You have lost your throne.";
      if (urgentLeft(r) || !playedCard(r)) return "Play a card first.";
      if (r.decree) return "You have already made your decree this season.";
      return decree(t, name, me, String(msg.kind ?? "none"), typeof msg.target === "string" ? msg.target : "");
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
    default:
      return "Unknown message.";
  }
}

function decree(t: KingState, name: (id: string) => string, me: string, kind: string, target: string): string | null {
  const r = t.rulers[me];
  if (kind === "none") {
    r.decree = { kind };
    return null;
  }
  const def = KING.decrees.find((d) => d.id === kind);
  if (!def) return "There is no such decree.";
  if (def.needs === "faction") {
    const f = faction(t, target);
    if (!f) return "Choose one of the factions in this game.";
    apply(t, me, fx(kind === "court" ? `T-6 fav:${f.id}+2 pow:${f.id}+1` : `A-6 fav:${f.id}-3 pow:${f.id}-2`));
    if (kind === "strike") say(t, `${name(me)} sent soldiers against ${factionDef(f.id).name}.`, null, "faction");
    else say(t, `Your gifts please ${factionDef(f.id).name}.`, me, "good");
    r.decree = { kind, target };
    return null;
  }
  const other = t.rulers[target];
  if (!other || target === me || !other.alive) return "Choose another ruler who is still on a throne.";
  if (kind === "pact") {
    if (pacted(t, me, target)) return "You already have a pact with them.";
    if (other.inbox.some((e) => e.type === "pact" && e.from === me)) return "Your envoy is already on the way.";
  }
  if (def.cost) apply(t, me, fx(def.cost));
  if (kind === "spy") {
    if (has(other, "paranoid")) {
      say(t, `Your spy was caught at ${name(target)}'s court. You learn nothing.`, me, "bad");
      say(t, `You caught a spy from ${name(me)} in your court.`, target, "good");
    } else {
      const truth = GOALS.find((g) => g.id === other.goal)!.name;
      const decoy = pickOne(t, GOALS.filter((g) => g.id !== other.goal && (!g.multi || t.order.length > 1))).name;
      r.intel[target] = { round: t.round, m: { ...other.m }, goals: rnd(t) < 0.5 ? [truth, decoy] : [decoy, truth] };
      say(t, `Your spy reports from ${name(target)}'s court.`, me, "good");
    }
  } else {
    other.inbox.push({ type: kind as Envoy["type"], from: me });
    const sent: Record<string, string> = { gift: `Your gold is on its way to ${name(target)}.`, pact: `Your envoy rides to ${name(target)} with the offer of a pact.`, raid: `Your raiders ride for ${name(target)}'s border.`, rumours: `Your whisperers set to work on ${name(target)}'s good name.` };
    say(t, sent[kind], me);
  }
  r.decree = { kind, target };
  return null;
}

// ---------------------------------------------------------------- the bots

/** How dangerous a set of bars is: nothing in the middle, a lot near either end. */
const danger = (m: Record<Meter, number>) => M.reduce((sum, k) => sum + ((m[k] - 50) / 50) ** 2, 0);

function botTurn(t: KingState, name: (id: string) => string, id: string) {
  const r = t.rulers[id];
  const weigh = (h: HandCard) =>
    choicesOf(h, name).map((o, i) => {
      const after = { ...r.m };
      const p = o.c?.lose ? (o.c.odds ?? 50) / 100 : 1;
      const scale = h.env ? 1 : KING.cardScale;
      for (const k of M) after[k] += ((o.e.m[k] ?? 0) * p + (o.c?.lose?.e.m[k] ?? 0) * (1 - p)) * scale;
      return { h, i, score: danger(after) + rnd(t) * 0.08 };
    });
  const best = (list: ReturnType<typeof weigh>) => list.sort((a, b) => a.score - b.score)[0];
  for (const h of r.hand) if (h.env && h.picked === null) resolveCard(t, name, id, h, best(weigh(h)).i);
  if (!playedCard(r)) {
    const pick = best(r.hand.filter((h) => isCourt(h) && h.picked === null).flatMap(weigh));
    if (pick) resolveCard(t, name, id, pick.h, pick.i);
  }
  if (r.decree) return;
  const others = living(t).filter((o) => o !== id);
  const strangers = others.filter((o) => !pacted(t, id, o));
  const roll = rnd(t);
  let error: string | null = "none";
  if (roll < 0.3) error = "none";
  else if (others.length && r.m.t > 68) error = decree(t, name, id, "gift", pickOne(t, others));
  else if (strangers.length && r.m.a > 60) error = decree(t, name, id, "raid", pickOne(t, strangers));
  else if (strangers.length && roll < 0.5) error = decree(t, name, id, "pact", pickOne(t, strangers));
  else if (strangers.length && roll < 0.8 && r.m.t > 30) error = decree(t, name, id, "rumours", pickOne(t, strangers));
  else if (r.m.a > 62) error = decree(t, name, id, "strike", pickOne(t, t.factions).id);
  else if (r.m.t > 40) error = decree(t, name, id, "court", pickOne(t, t.factions).id);
  if (error) r.decree = { kind: "none" };
}

// ---------------------------------------------------------------- the end of a season

/** The season ends early once every player who is here has finished. */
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

  // Anyone who did not finish has it finished for them.
  for (const id of living(t)) {
    const r = t.rulers[id];
    if (bots.has(id)) botTurn(t, name, id);
    else {
      // Whatever was sent must be answered, and one card must be played: the council does it at random.
      const open = r.hand.filter((h) => h.picked === null);
      const court = open.filter(isCourt);
      const forced = open.filter((h) => h.env);
      if (!playedCard(r) && court.length) forced.push(pickOne(t, court));
      for (const h of forced) {
        const options = choicesOf(h, name);
        resolveCard(t, name, id, h, Math.floor(rnd(t) * options.length), true);
        say(t, `You did not answer in time, so your council chose for you: \u201c${options[h.picked!].label}\u201d. ${h.say}`, id, "bad");
      }
    }
    r.decree ??= { kind: "none" };
  }

  // Exiles whisper.
  for (const id of t.order) {
    const w = t.rulers[id].whisper;
    if (!w || w === "none" || !t.rulers[w.target]?.alive) continue;
    const d = apply(t, w.target, { m: { [w.meter]: w.up ? KING.whisper : -KING.whisper }, fav: {}, pow: {}, help: 0, threat: 0 });
    hit(t, w.target, id);
    const bar = METERS.find((x) => x.id === w.meter)!.name;
    const moved = d[w.meter] ?? 0;
    say(t, `${has(t.rulers[w.target], "paranoid") ? `${name(id)}, in exile, whispers` : "Somebody in exile whispers"} against you at court: ${bar} ${moved >= 0 ? "+" : ""}${moved}.`, w.target, "bad");
  }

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
    const meter = METERS.find((x) => x.id === k)!;
    say(t, `${name(id)} has fallen. ${high ? meter.highThem : meter.lowThem}`, null, "fall");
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
  // Taxes and recruits come in with the new season, too late to save a throne that has just fallen.
  for (const id of left) apply(t, id, fx(KING.income));
  for (const id of t.order) deal(t, id);
  unmask(t, name);
  t.deadline = t.timerSec ? now + t.timerSec * 1000 : null;
}

/** The factions grow or fade, and now and then do something to somebody. */
function theFactions(t: KingState, name: (id: string) => string) {
  for (const f of t.factions) {
    const def = factionDef(f.id);
    const before = f.power;
    const x = rnd(t);
    if (x < def.up) f.power = Math.min(10, f.power + 1);
    else if (x > 0.82) f.power = Math.max(0, f.power - 1);
    const alive = living(t);
    if (f.power >= 10) {
      say(t, def.apex.say, null, "faction");
      for (const id of alive) {
        if ((f.fav[id] ?? 0) >= 3) say(t, `${def.name} remembers its friends. You are spared.`, id, "good");
        else apply(t, id, def.apex.e, { jitter: true });
      }
      f.power = 5;
      continue;
    }
    if (before < 8 && f.power >= 8) say(t, `${def.name} is growing dangerously strong.`, null, "faction");
    if (!alive.length || rnd(t) >= 0.2 + f.power * 0.05) continue;
    const target = pickOne(t, alive);
    const harm = rnd(t) < clamp(def.lean - (f.fav[target] ?? 0) * 0.12, 0.05, 0.95);
    const move = harm ? def.harm : def.help;
    apply(t, target, move.e, { jitter: true, scale: 0.6 + f.power * 0.08 });
    say(t, move.say.replace("{R}", name(target)), null, harm ? "faction" : "boon");
  }
}

/** The crisis creeps closer, and strikes everyone three times unless it is held back. */
function theCrisis(t: KingState) {
  const c = t.crisis;
  if (c.done) return;
  const def = crisisDef(t);
  c.threat = Math.max(0, c.threat + (100 / t.rounds) * 1.15 + rnd(t) * 6 - 3);
  while (c.strikes < 3 && c.threat >= 33.4 * (c.strikes + 1) - 0.2) {
    c.strikes++;
    say(t, def.strikes[c.strikes - 1], null, "crisis");
    for (const id of living(t)) {
      const shielded = def.shield && t.rulers[id].m[def.shield] >= 60;
      apply(t, id, def.e, { jitter: true, scale: KING.blows[c.strikes - 1] * (shielded ? 0.5 : 1) });
      if (shielded) say(t, `Your ${METERS.find((x) => x.id === def.shield)!.name} softens the blow.`, id, "good");
    }
    if (c.strikes === 3) c.done = true;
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
    case "servant": return (faction(t, r.goalFaction ?? "")?.power ?? 0) >= 7;
    case "saviour": return r.helps >= 3;
    case "lastcrown": return r.alive && left.length === 1;
    case "kingbreaker": return r.broke >= 1;
    case "peacemaker": return r.alive && !r.oathbreaker && t.pacts.some((x) => x.a === id || x.b === id);
    default: return false;
  }
}

function finish(t: KingState, name: (id: string) => string) {
  t.over = true;
  t.deadline = null;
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
    return { id, seasons, alive: r.alive, goalMet: met, hero, broke: r.broke, averted, glory: seasons * g.season + (r.alive ? g.throne : 0) + (met ? g.goal : 0) + (hero ? g.hero : 0) + r.broke * g.broke + (averted ? g.averted : 0) };
  });
  rows.sort((a, b) => b.glory - a.glory || Number(b.alive) - Number(a.alive));
  const winners = rows.filter((x) => x.glory === rows[0].glory && x.alive === rows[0].alive).map((x) => x.id);
  t.result = { winners, rows };
  say(t, t.order.length === 1 ? `Your reign is over. You earned ${rows[0].glory} glory.` : `The age is over. ${winners.map(name).join(" and ")} ${winners.length === 1 ? "wins" : "share the win"} with ${rows[0].glory} glory.`, null, "season");
}

// ---------------------------------------------------------------- what one player may see

type Hint = { k: string; dir: "up" | "down" | "?" };

/** The arrows on a choice: which bars it moves and which way, but never by how much. */
function hints(t: KingState, o: { e: Effects; risky?: boolean; c?: Choice }, env: boolean): { arrows: Hint[]; notes: string[] } {
  const arrows: Hint[] = [];
  const other = o.c?.lose?.e;
  for (const k of M) {
    const a = o.e.m[k] ?? 0;
    const b = other ? (other.m[k] ?? 0) : a;
    if (!a && !b) continue;
    const dir = env && o.risky ? "?" : a > 0 && b > 0 ? "up" : a < 0 && b < 0 ? "down" : "?";
    arrows.push({ k, dir });
  }
  const notes: string[] = [];
  const all = other ? [o.e, other] : [o.e];
  for (const f of t.factions) {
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
  return { arrows, notes };
}

function standing(r: Ruler): "steady" | "shaky" | "brink" | "fallen" {
  if (!r.alive) return "fallen";
  const edge = Math.min(...M.map((k) => Math.min(r.m[k], 100 - r.m[k])));
  return edge <= KING.brink ? "brink" : edge <= KING.shaky ? "shaky" : "steady";
}

const goalView = (t: KingState, r: Ruler) => {
  const g = GOALS.find((x) => x.id === r.goal)!;
  return { name: g.name, text: g.text.replace("{F}", r.goalFaction ? factionDef(r.goalFaction).name : "a faction") };
};
const traitView = (r: Ruler) => r.traits.map((id) => TRAITS.find((x) => x.id === id)!).map((x) => ({ name: x.name, text: x.text }));

export function kingView(t: KingState, players: Who[], me: string, now: number) {
  const mine = t.rulers[me];
  const name = label(players);
  const turn = (r: Ruler) => (!r.alive ? (r.whisper === null ? "whisper" : "done") : urgentLeft(r) ? "urgent" : !playedCard(r) ? "card" : r.decree === null ? "decree" : "done");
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
          traits: traitView(mine),
          goal: goalView(t, mine),
          /** What the ruler has to do next: answer what was sent, play a card, decree, or nothing. */
          turn: turn(mine),
          hand: mine.hand.map((h) => {
            const spec = h.env ? envoySpec(h.env, name(h.env.from)) : null;
            const def = h.card ? cardById(h.card)! : null;
            const options = choicesOf(h, name);
            return {
              uid: h.uid,
              urgent: !!h.env,
              title: spec?.title ?? def!.title,
              kind: h.env ? h.env.type : def!.crisis ? "crisis" : def!.faction ? def!.faction : def!.trait ? "trait" : "court",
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
        }
      : null,
    rulers: t.order.map((id) => {
      const r = t.rulers[id];
      const open = t.over || id === me || (!!mine && pacted(t, me, id));
      return { id, alive: r.alive, standing: standing(r), done: done(r), pact: !!mine && pacted(t, me, id), fellRound: r.fellRound, m: open ? r.m : null };
    }),
    factions: t.factions.map((f) => ({ id: f.id, name: factionDef(f.id).name, blurb: factionDef(f.id).blurb, power: f.power, fav: f.fav[me] ?? 0 })),
    crisis: { name: crisisDef(t).name, threat: clamp(Math.round(t.crisis.threat), 0, 100), strikes: t.crisis.strikes, done: t.crisis.done, averted: t.crisis.averted },
    news: t.news.filter((n) => n.to === null || n.to === me).map((n) => ({ id: n.id, round: n.round, text: n.text, kind: n.kind ?? "", mine: n.to !== null, who: n.who ?? null })),
    result: t.result
      ? {
          winners: t.result.winners,
          rows: t.result.rows.map((x) => {
            const r = t.rulers[x.id];
            return { ...x, goal: goalView(t, r), traits: traitView(r).map((tr) => tr.name), m: r.m, helps: r.helps, fellRound: r.fellRound, fell: r.fell ? `${METERS.find((k) => k.id === r.fell!.meter)!.name} ${r.fell.high ? "too high" : "ran out"}` : null };
          }),
        }
      : null,
  };
}
