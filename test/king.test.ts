import { describe, expect, it } from "vitest";
import { createRoom, handle, heal, join, nextAlarm, onAlarm, setConnected, view, type Player, type Store } from "../src/game/game";
import { KING, goalMet, land, ledger, neighbours, pacted, type KingState, type Province } from "../src/game/king";
import { CARDS, CRISES, FACTIONS, FLAGS, GOALS, LEANS, TRAITS } from "../src/game/king-cards";

let n = 0;
const newId = () => `k${++n}`;
const BARS = ["t", "a", "p", "n"] as const;

/** A started game with no clock, every bar at 50, full stores and no traits, so each test is about one rule. */
function court(players = 3, opts: { seed?: number; timer?: number; rounds?: number; plain?: boolean } = {}) {
  const store: Store = { room: createRoom("KINGS", opts.seed ?? 42, 1000) };
  const ps: Player[] = [];
  for (let i = 0; i < players; i++) ps.push(join(store.room, newId, `Ruler ${"ABCDEF"[i]}`) as Player);
  handle(store, ps[0].id, { type: "settings", kingTimer: opts.timer ?? 0, kingRounds: opts.rounds ?? 15 }, 1500, newId);
  expect(handle(store, ps[0].id, { type: "start" }, 2000, newId)).toBeNull();
  const t = store.room.king!;
  if (opts.plain !== false) {
    for (const r of Object.values(t.rulers)) Object.assign(r, { traits: [], m: { t: 50, a: 50, p: 50, n: 50 }, g: 30, w: 30 });
    for (const f of t.factions) f.fav = {};
  }
  return { store, ps, t, a: ps[0], b: ps[1], c: ps[2] };
}
const act = (store: Store, p: Player, msg: object, now = 3000) => handle(store, p.id, msg, now, newId);
const see = (store: Store, p: Player) => view(store.room, p.id, 3001).king!;
const news = (store: Store, p: Player) => see(store, p).news.map((x) => x.text);
const touching = (a: Province, b: Province) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2 === 1;
/** An empty province next to this ruler's land. */
const emptyBeside = (t: KingState, p: Player) => t.map.find((x) => !x.owner && !x.seat && land(t, p.id).some((mine) => touching(mine, x)))!;

/** Answer whatever other rulers sent, then the season's event, always with the first choice (or the one given). */
function answer(store: Store, p: Player, choice = 0) {
  for (let i = 0; i < 10; i++) {
    const me = see(store, p).me!;
    if (me.turn !== "urgent" && me.turn !== "card") return;
    const open = me.hand.find((h) => h.picked === null && h.urgent === (me.turn === "urgent"))!;
    expect(act(store, p, { type: "k.pick", uid: open.uid, choice: Math.min(choice, open.choices!.length - 1) })).toBeNull();
  }
}
/** Everyone deals with their cards and ends their turn (with an action, if one is given), which ends the season. */
function season(store: Store, ps: Player[], actions: Record<string, object> = {}) {
  const t = store.room.king!;
  const round = t.round;
  for (const p of ps) if (t.rulers[p.id].alive) answer(store, p);
  for (const p of ps) {
    if (store.room.phase !== "reign" || t.round !== round) break;
    if (!t.rulers[p.id].alive) act(store, p, { type: "k.whisper", skip: true });
    else {
      if (actions[p.id]) expect(act(store, p, { type: "k.decree", ...actions[p.id] })).toBeNull();
      expect(act(store, p, { type: "k.decree", kind: "none" })).toBeNull();
    }
  }
}
/** These rulers' events have already been dealt with and changed nothing, so a test can be about something else. */
function rest(t: KingState, ...ps: Player[]) {
  for (const p of ps) if (t.rulers[p.id].alive) t.rulers[p.id].hand = [...t.rulers[p.id].hand.filter((h) => h.env), { uid: 5000 + t.nextId++, card: "road", picked: 2 }];
}
/** Nothing happens by itself: no factions, no crisis, and stores that will not run out. */
function quiet(t: KingState) {
  t.factions.forEach((f) => (f.broken = true));
  t.crisis.done = true;
  for (const r of Object.values(t.rulers)) Object.assign(r, { g: 40, w: 40 });
}
/** Keep everyone safely in the middle, so a test about one thing is not ended by another. */
const steady = (t: KingState) => Object.values(t.rulers).forEach((r) => r.alive && (r.m = { t: 50, a: 50, p: 50, n: 50 }));
/** Give one ruler this event. */
const give = (t: KingState, p: Player, card: string, uid = 900) => (t.rulers[p.id].hand = [{ uid, card, picked: null }]);

describe("Kingbreaker: setting up", () => {
  it("can be played alone, and by up to six", () => {
    const store: Store = { room: createRoom("SOLO1", 1, 1000) };
    const first = join(store.room, newId) as Player;
    expect(first.name).toMatch(/Crown$/);
    for (let i = 0; i < 5; i++) join(store.room, newId);
    expect(join(store.room, newId)).toMatch(/full/);
    expect(handle(store, first.id, { type: "start" }, 2000, newId)).toBeNull();
    expect(store.room.phase).toBe("reign");
    expect(view(store.room, first.id, 2001)).toMatchObject({ mode: "king", trade: null });
    expect(court(1, { plain: false }).store.room.phase).toBe("reign");
  });

  it("deals every ruler two traits, a secret goal, stores, three provinces and one event", () => {
    const { store, ps, t } = court(4, { plain: false });
    expect(t.factions).toHaveLength(KING.factions);
    expect(CRISES.some((c) => c.id === t.crisis.id)).toBe(true);
    for (const p of ps) {
      const me = see(store, p).me!;
      expect(me.traits).toHaveLength(2);
      expect(me.goal.text).not.toContain("{F}");
      expect(me).toMatchObject({ turn: "card", g: KING.stock.g, w: KING.stock.w });
      expect(me.hand).toHaveLength(1); // one event, chosen for you
      expect(land(t, p.id)).toHaveLength(3);
      for (const k of BARS) expect(me.m[k]).toBeGreaterThan(30);
    }
    expect(new Set(ps.map((p) => t.rulers[p.id].goal)).size).toBe(4); // nobody shares a goal
    expect(see(store, ps[0]).timerSec).toBe(0); // by default the game moves when everyone has ended their turn
  });

  it("draws a map with a capital for everyone, land between them, and a province for each faction", () => {
    for (const [players, cells] of [[1, 19], [2, 19], [3, 37], [6, 37]]) {
      for (let seed = 1; seed <= 12; seed++) {
        const { t, ps } = court(players, { seed, plain: false });
        expect(t.map).toHaveLength(cells);
        expect(new Set(t.map.map((p) => p.name)).size).toBe(cells);
        for (const p of ps) {
          const mine = land(t, p.id);
          expect(mine.filter((x) => x.capital)).toHaveLength(1);
          expect(mine.find((x) => x.capital)!.terrain).toBe("farm"); // nobody starts with no way to eat
          for (const x of mine) expect(x.capital || touching(x, mine.find((y) => y.capital)!)).toBe(true);
          expect(emptyBeside(t, p)).toBeTruthy(); // there is somewhere to grow
        }
        expect(t.map.filter((p) => p.seat)).toHaveLength(4);
        expect(t.map.filter((p) => p.seat && p.owner)).toHaveLength(0);
        expect(t.map[t.crisis.origin].owner).toBeNull();
      }
    }
  });

  it("gives a ruler playing alone only goals that can be met alone", () => {
    const needOthers = new Set(GOALS.filter((g) => g.multi).map((g) => g.id));
    for (let seed = 1; seed <= 40; seed++) {
      const { t, a } = court(1, { seed, plain: false });
      expect(needOthers.has(t.rulers[a.id].goal)).toBe(false);
    }
  });

  it("makes every game different, and the same seed the same", () => {
    const lands = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const { t } = court(2, { seed, plain: false });
      lands.add(t.crisis.id + ":" + t.factions.map((f) => f.id).sort().join(",") + t.map.map((p) => p.terrain[1]).join(""));
    }
    expect(lands.size).toBe(30);
    const one = court(3, { seed: 7, plain: false }).t;
    const two = court(3, { seed: 7, plain: false }).t;
    // The two tables differ only in the players' ids; the land and what each seat was dealt must match.
    expect(two.map.map((p) => [p.name, p.terrain, p.seat])).toEqual(one.map.map((p) => [p.name, p.terrain, p.seat]));
    expect(two.order.map((id) => two.rulers[id].traits)).toEqual(one.order.map((id) => one.rulers[id].traits));
  });

  it("lets the host add rivals played by the computer, in Kingbreaker only", () => {
    const store: Store = { room: createRoom("BOTS1", 3, 1000) };
    const host = join(store.room, newId) as Player;
    const guest = join(store.room, newId) as Player;
    expect(handle(store, guest.id, { type: "addBot" }, 1100, newId)).toMatch(/host/);
    expect(handle(store, host.id, { type: "addBot" }, 1100, newId)).toBeNull();
    expect(view(store.room, host.id, 1200).players.find((p) => p.bot)!.name).toMatch(/King|Queen|Duke|Lady/);
    expect(handle(store, host.id, { type: "remove", id: store.room.players.find((p) => p.bot)!.id }, 1300, newId)).toBeNull();
    expect(store.room.players.some((p) => p.bot)).toBe(false);
    const trade: Store = { room: createRoom("TRADE", 3, 1000, "trade") };
    const th = join(trade.room, newId) as Player;
    expect(handle(trade, th.id, { type: "addBot" }, 1100, newId)).toMatch(/Kingbreaker/);
  });
});

describe("Kingbreaker: the season's event", () => {
  it("has well-formed cards: two or three choices each, and nothing that ends a reign in one tap", () => {
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);
    const flags = new Set(Object.values(FLAGS));
    for (const c of CARDS) {
      expect(c.title.length, c.id).toBeLessThan(28);
      expect(c.choices.length, c.id).toBeGreaterThanOrEqual(2);
      expect(c.choices.length, c.id).toBeLessThanOrEqual(3);
      for (const ch of c.choices) {
        expect(!!ch.lose, c.id).toBe(ch.odds !== undefined);
        for (const out of [ch.win, ch.lose]) {
          if (!out) continue;
          expect(out.say.length, c.id).toBeGreaterThan(5);
          for (const v of [...Object.values(out.e.m), ...Object.values(out.e.s), ...Object.values(out.e.nbr), ...Object.values(out.e.all)]) expect(Math.abs(v!), c.id).toBeLessThanOrEqual(14);
          for (const f of [...Object.keys(out.e.fav), ...Object.keys(out.e.pow)]) expect(FACTIONS.some((x) => x.id === f), c.id + " " + f).toBe(true);
        }
      }
      if (c.faction) expect(FACTIONS.some((f) => f.id === c.faction)).toBe(true);
      if (c.trait) expect(TRAITS.some((x) => x.id === c.trait)).toBe(true);
      if (c.needs) expect(flags.has(c.needs), c.id).toBe(true); // something must be able to set it up
    }
    for (const key of Object.keys(FLAGS)) expect(CARDS.some((c) => c.id === key.split(":")[0]), key).toBe(true);
    for (const flag of flags) expect(CARDS.some((c) => c.needs === flag), flag).toBe(true);
    for (const id of Object.keys(LEANS)) expect(CARDS.some((c) => c.id === id), id).toBe(true);
    for (const f of FACTIONS) expect(CARDS.filter((c) => c.faction === f.id).length).toBeGreaterThanOrEqual(3);
    for (const c of CRISES) expect(CARDS.filter((x) => x.crisis === c.id).length).toBeGreaterThanOrEqual(2);
    for (const tr of TRAITS) expect(CARDS.filter((c) => c.trait === tr.id)).toHaveLength(1);
    expect(CARDS.filter((c) => !c.crisis && !c.faction && !c.trait && !c.needs).length).toBeGreaterThanOrEqual(40);
  });

  it("is chosen for the ruler, and shown with arrows but never the numbers", () => {
    const { store, a } = court(2);
    const me = see(store, a).me!;
    expect(me.hand).toHaveLength(1);
    const card = me.hand[0];
    expect(card.choices!.length).toBeGreaterThanOrEqual(2);
    for (const ch of card.choices!) for (const h of ch.arrows) expect(["up", "down", "?"]).toContain(h.dir);
    expect(JSON.stringify(card.choices)).not.toMatch(/-?\d+/); // no amounts, no odds
  });

  it("moves the bars when it is answered, and everyone hears what was chosen", () => {
    const { store, a, b, t } = court(2);
    const before = { ...t.rulers[a.id].m };
    const card = see(store, a).me!.hand[0];
    expect(act(store, a, { type: "k.decree", kind: "none" })).toMatch(/event first/);
    expect(act(store, a, { type: "k.pick", uid: card.uid, choice: 9 })).toMatch(/not one of the choices/);
    expect(act(store, a, { type: "k.pick", uid: card.uid, choice: 0 })).toBeNull();
    const me = see(store, a).me!;
    expect(me.hand[0]).toMatchObject({ picked: 0, choices: null });
    expect(me.hand[0].say).toBeTruthy();
    expect(me.turn).toBe("act");
    for (const k of BARS) expect(me.hand[0].d![k] ?? 0).toBe(t.rulers[a.id].m[k] - before[k]);
    expect(news(store, b).some((x) => x === `Ruler A faced ${card.title.replace(/^The /, "the ")}: “${card.choices![0].label}”.`)).toBe(true);
    // A second tap changes nothing.
    const after = { ...t.rulers[a.id].m };
    act(store, a, { type: "k.pick", uid: card.uid, choice: 1 });
    expect(t.rulers[a.id].m).toEqual(after);
  });

  it("bends what happens to a ruler by their traits", () => {
    const { store, a, b, t } = court(2);
    t.rulers[a.id].traits = ["beloved"];
    give(t, a, "tax-collector", 900); // "Tax the common folk": People -8
    give(t, b, "tax-collector", 901);
    act(store, a, { type: "k.pick", uid: 900, choice: 1 });
    act(store, b, { type: "k.pick", uid: 901, choice: 1 });
    // 8, half as much again because it is the season's one event, ± 2 from the dice; A loses three quarters of that.
    expect(50 - t.rulers[b.id].m.p).toBeGreaterThanOrEqual(10);
    expect(50 - t.rulers[b.id].m.p).toBeLessThanOrEqual(14);
    expect(50 - t.rulers[a.id].m.p).toBeGreaterThanOrEqual(7);
    expect(50 - t.rulers[a.id].m.p).toBeLessThanOrEqual(11);
  });

  it("can fill or empty the stores", () => {
    const { store, a, t } = court(2);
    give(t, a, "bumper");
    expect(see(store, a).me!.hand[0].choices![0].arrows).toEqual([{ k: "g", dir: "up" }]);
    act(store, a, { type: "k.pick", uid: 900, choice: 0 }); // "Store it": grain +10
    expect(t.rulers[a.id].g).toBe(40);
    expect(see(store, a).me!.hand[0].d).toEqual({ g: 10 });
  });

  it("can reach the rulers next door, or every ruler", () => {
    const { store, a, b, c, t } = court(3);
    // Make B a neighbour of A, and leave C far away.
    emptyBeside(t, a).owner = b.id;
    expect(neighbours(t, a.id)).toContain(b.id);
    const far = !neighbours(t, a.id).includes(c.id);
    give(t, a, "dam");
    expect(see(store, a).me!.hand[0].choices![0].notes).toContain("your neighbours will feel it");
    act(store, a, { type: "k.pick", uid: 900, choice: 0 }); // "Build it": your grain +8, your neighbours' grain -4
    expect(t.rulers[a.id].g).toBe(38);
    expect(t.rulers[b.id].g).toBe(26);
    if (far) expect(t.rulers[c.id].g).toBe(30);
    expect(news(store, b).at(-1)).toBe("What Ruler A did reaches your realm: Grain -4.");

    give(t, a, "fair", 901);
    act(store, a, { type: "k.pick", uid: 901, choice: 1 }); // "Host it, and tax every stall": every other ruler's Treasury -3
    expect(t.rulers[b.id].m.t).toBe(47);
    expect(t.rulers[c.id].m.t).toBe(47);
  });

  it("remembers some choices, and brings them back as events of their own", () => {
    const { store, ps, a, t } = court(2);
    quiet(t);
    give(t, a, "loan");
    act(store, a, { type: "k.pick", uid: 900, choice: 0 }); // "Take it"
    expect(t.rulers[a.id].flags).toEqual(["debt"]);
    expect(JSON.stringify(see(store, a))).not.toContain("debt"); // nobody is shown what is coming
    // Lord Vance comes to collect within a few seasons, and only once.
    const dealt: string[] = [];
    for (let i = 0; i < 8 && store.room.phase === "reign"; i++) {
      steady(t);
      rest(t, ...ps);
      season(store, ps);
      dealt.push(t.rulers[a.id].hand.find((h) => h.card)!.card!);
    }
    expect(dealt.filter((x) => x === "vance")).toHaveLength(1);
    expect(dealt.indexOf("vance")).toBeLessThan(6);
    expect(t.rulers[a.id].flags).toEqual([]);
    // A ruler who never took the loan is never asked to repay it.
    expect(CARDS.find((c) => c.id === "vance")!.needs).toBe("debt");
  });

  it("leans towards the trouble a ruler is already in, without saying so", () => {
    const count = (bar: "p", value: number) => {
      let hits = 0;
      for (let seed = 1; seed <= 150; seed++) {
        const { store, ps, a, t } = court(1, { seed });
        quiet(t);
        t.rulers[a.id].m[bar] = value;
        rest(t, ...ps);
        season(store, ps);
        const id = t.rulers[a.id].hand.find((h) => h.card)?.card ?? "";
        if (LEANS[id]?.[0] === bar && LEANS[id][1] === "low") hits++;
      }
      return hits;
    };
    expect(count("p", 30)).toBeGreaterThan(count("p", 50) * 1.6); // hungry, angry people bring their own events
  });
});

describe("Kingbreaker: the map", () => {
  it("lets a ruler claim empty land beside their own, for timber and gold", () => {
    const { store, a, b, t } = court(2);
    const spot = emptyBeside(t, a);
    const far = t.map.find((p) => !p.owner && !p.seat && !land(t, a.id).some((m) => touching(m, p)))!;
    const seat = t.map.find((p) => p.seat)!;
    answer(store, a);
    steady(t);
    Object.assign(t.rulers[a.id], { w: 30 });
    expect(act(store, a, { type: "k.decree", kind: "claim", target: far.id })).toMatch(/next to your own/);
    expect(act(store, a, { type: "k.decree", kind: "claim", target: seat.id })).toMatch(/already held/);
    expect(act(store, a, { type: "k.decree", kind: "claim", target: 999 })).toMatch(/on the map/);
    t.rulers[a.id].w = 3;
    expect(act(store, a, { type: "k.decree", kind: "claim", target: spot.id })).toMatch(/6 timber/);
    t.rulers[a.id].w = 30;
    expect(act(store, a, { type: "k.decree", kind: "claim", target: spot.id })).toBeNull();
    expect(spot.owner).toBe(a.id);
    expect(t.rulers[a.id]).toMatchObject({ w: 24, m: { t: 45, n: 52 } });
    expect(news(store, b).at(-1)).toBe(`Ruler A has claimed ${spot.name}.`);
    expect(see(store, b).map.find((p) => p.id === spot.id)!.owner).toBe(a.id);
    expect(act(store, a, { type: "k.decree", kind: "fortify", target: spot.id })).toMatch(/already used your map action/); // one map action a turn
    expect(see(store, a).me).toMatchObject({ turn: "act", used: { map: true, rival: false } });
  });

  it("feeds the stores from the land each season, and punishes an empty granary", () => {
    const { store, ps, a, b, t } = court(2);
    quiet(t);
    for (const p of land(t, a.id)) p.terrain = p.capital ? "farm" : "forest";
    expect(ledger(t, a.id)).toEqual({ grain: 4 - 2 - 3, timber: 6 - 2, gold: 0 });
    expect(see(store, a).me!.ledger).toEqual({ grain: -1, timber: 4, gold: 0 });
    Object.assign(t.rulers[a.id], { g: 20, w: 20 });
    for (const p of land(t, b.id)) p.terrain = "hills";
    Object.assign(t.rulers[b.id], { g: 2, w: 20 });
    rest(t, ...ps);
    season(store, ps);
    expect(t.rulers[a.id]).toMatchObject({ g: 19, w: 24 });
    expect(t.rulers[a.id].m.t).toBe(50);
    // B has gold hills and no farms: rich, and hungry.
    expect(t.rulers[b.id].g).toBe(0);
    expect(t.rulers[b.id].m.t).toBe(56);
    expect(t.rulers[b.id].m.p).toBe(46);
    expect(news(store, b).some((x) => /granaries are empty/.test(x))).toBe(true);
    expect(news(store, a).some((x) => /granaries are empty/.test(x))).toBe(false);
  });

  it("warns the owner when an army marches on their province, and gives them until the end of next season to defend it", () => {
    const setup = () => {
      const g = court(3);
      quiet(g.t);
      const prize = emptyBeside(g.t, g.a);
      prize.owner = g.b.id;
      for (const p of g.ps) answer(g.store, p);
      steady(g.t);
      expect(act(g.store, g.a, { type: "k.decree", kind: "attack", target: prize.id })).toBeNull();
      return { ...g, prize };
    };
    const first = setup();
    // It costs soldiers and gold, everyone hears of it, and the owner is told what to do.
    expect(first.t.rulers[first.a.id].m).toMatchObject({ a: 46, t: 46 });
    expect(news(first.store, first.c).at(-1)).toBe(`Ruler A is marching on Ruler B's ${first.prize.name}.`);
    expect(news(first.store, first.b).at(-1)).toMatch(/Defend it as your map action/);
    expect(see(first.store, first.c).marches).toEqual([{ province: first.prize.id, from: first.a.id, due: 2, defended: null }]);
    expect(see(first.store, first.b).marches[0].defended).toBe(false); // only the owner knows whether anyone is coming
    expect(act(first.store, first.a, { type: "k.decree", kind: "attack", target: first.prize.id })).toMatch(/already used your map action/);
    // Nothing is decided this season.
    season(first.store, first.ps);
    expect(first.prize.owner).toBe(first.b.id);
    // Nobody comes to defend it: at the end of the next season it falls without a fight.
    rest(first.t, ...first.ps);
    season(first.store, first.ps);
    expect(first.prize.owner).toBe(first.a.id);
    expect(news(first.store, first.c).some((x) => x === `Ruler A has taken ${first.prize.name} from Ruler B. Nobody came to defend it.`)).toBe(true);
    expect(first.t.marches).toEqual([]);

    // Defended at once, with the stronger army and a fort: it holds.
    const held = setup();
    held.prize.fort = true;
    expect(act(held.store, held.c, { type: "k.decree", kind: "defend", target: held.prize.id })).toMatch(/Nobody is marching/);
    expect(act(held.store, held.b, { type: "k.decree", kind: "defend", target: held.prize.id })).toBeNull();
    expect(see(held.store, held.b).me!.used.map).toBe(true); // defending is the map action
    expect(see(held.store, held.a).marches[0].defended).toBeNull();
    season(held.store, held.ps);
    rest(held.t, ...held.ps);
    steady(held.t);
    held.t.rulers[held.a.id].m.a = 40;
    held.t.rulers[held.b.id].m.a = 60; // 60 + 10 for coming + 15 for the fort can never lose to 40 + at most 30
    season(held.store, held.ps);
    expect(held.prize).toMatchObject({ owner: held.b.id, fort: true });
    expect(held.t.rulers[held.a.id].m.a).toBeLessThanOrEqual(31);
    expect(news(held.store, held.c).some((x) => x === `Ruler B held ${held.prize.name} against Ruler A's army.`)).toBe(true);

    // Defended next season, but by the weaker army: it is taken in battle.
    const lost = setup();
    season(lost.store, lost.ps);
    rest(lost.t, ...lost.ps);
    steady(lost.t);
    lost.t.rulers[lost.a.id].m.a = 95;
    lost.t.rulers[lost.b.id].m.a = 20;
    season(lost.store, lost.ps, { [lost.b.id]: { kind: "defend", target: lost.prize.id } });
    expect(lost.prize.owner).toBe(lost.a.id);
    expect(news(lost.store, lost.c).some((x) => /in battle/.test(x))).toBe(true);
  });

  it("makes marching on a pact partner a betrayal that everyone hears about at once", () => {
    const { store, a, b, c, t } = court(3);
    t.pacts.push({ a: a.id, b: b.id });
    const prize = emptyBeside(t, a);
    prize.owner = b.id;
    answer(store, a);
    steady(t);
    expect(act(store, a, { type: "k.decree", kind: "attack", target: prize.id })).toBeNull();
    expect(pacted(t, a.id, b.id)).toBe(false);
    expect(t.rulers[a.id]).toMatchObject({ oathbreaker: true, m: { n: 42, p: 46 } });
    expect(news(store, c).at(-1)).toMatch(/has broken the pact with Ruler B and is marching/);
  });

  it("protects capitals, and land that does not touch yours", () => {
    const { store, a, b, t } = court(2);
    answer(store, a);
    const capital = land(t, b.id).find((p) => p.capital)!;
    emptyBeside(t, a).owner = b.id;
    expect(act(store, a, { type: "k.decree", kind: "attack", target: capital.id })).toMatch(/capital cannot be taken/);
    const far = land(t, b.id).find((p) => !p.capital && !land(t, a.id).some((m) => touching(m, p)));
    if (far) expect(act(store, a, { type: "k.decree", kind: "attack", target: far.id })).toMatch(/next to your own/);
    expect(act(store, a, { type: "k.decree", kind: "attack", target: land(t, a.id)[0].id })).toMatch(/another ruler/);
  });

  it("only lets raiders cross a shared border", () => {
    const { store, a, b, t } = court(2);
    answer(store, a);
    expect(neighbours(t, a.id)).toEqual([]);
    expect(act(store, a, { type: "k.decree", kind: "raid", target: b.id })).toMatch(/whose land touches yours/);
    emptyBeside(t, a).owner = b.id;
    expect(see(store, a).me!.neighbours).toEqual([b.id]);
    expect(act(store, a, { type: "k.decree", kind: "raid", target: b.id })).toBeNull();
  });

  it("lets a ruler raise soldiers and build forts", () => {
    const { store, a, b, t } = court(2);
    quiet(t);
    answer(store, a);
    answer(store, b);
    steady(t);
    Object.assign(t.rulers[a.id], { g: 20, w: 20 });
    Object.assign(t.rulers[b.id], { g: 20, w: 20 });
    expect(act(store, a, { type: "k.decree", kind: "muster" })).toBeNull();
    expect(t.rulers[a.id]).toMatchObject({ g: 14, m: { t: 45, a: 58 } });
    const home = land(t, b.id)[0];
    expect(act(store, b, { type: "k.decree", kind: "fortify", target: land(t, a.id)[0].id })).toMatch(/your own land/);
    expect(act(store, b, { type: "k.decree", kind: "fortify", target: home.id })).toBeNull();
    expect(home.fort).toBe(true);
    expect(t.rulers[b.id].w).toBe(12);
    // Next turn A retires some of them again: fewer soldiers, a little grain, happier people.
    act(store, a, { type: "k.decree", kind: "none" });
    act(store, b, { type: "k.decree", kind: "none" });
    answer(store, a);
    steady(t);
    t.rulers[a.id].g = 20;
    expect(act(store, a, { type: "k.decree", kind: "retire" })).toBeNull();
    expect(t.rulers[a.id]).toMatchObject({ g: 24, m: { a: 42, p: 53 } });
    t.rulers[b.id].m.a = 8;
    answer(store, b);
    t.rulers[b.id].m.a = 8;
    expect(act(store, b, { type: "k.decree", kind: "retire" })).toMatch(/too few soldiers/);
  });

  it("breaks a faction that is struck down to nothing, and frees its land", () => {
    const { store, a, b, t } = court(2);
    const f = t.factions[0];
    const seat = t.map.find((p) => p.seat === f.id)!;
    f.power = 2;
    answer(store, a);
    steady(t);
    expect(act(store, a, { type: "k.decree", kind: "strike", target: f.id })).toBeNull();
    expect(f).toMatchObject({ power: 0, broken: true });
    expect(seat.seat).toBeNull();
    expect(t.rulers[a.id].m.a).toBe(44);
    expect(news(store, b).at(-1)).toMatch(/has broken/);
    expect(see(store, b).factions[0]).toMatchObject({ broken: true });
    answer(store, b);
    expect(act(store, b, { type: "k.decree", kind: "court", target: f.id })).toMatch(/still standing/);
  });
});

describe("Kingbreaker: deals between rulers", () => {
  const pack = (x: Partial<Record<"g" | "w" | "t" | "a", number>>) => ({ g: 0, w: 0, t: 0, a: 0, ...x });

  it("puts an offer in front of the other ruler at once, and swaps the goods when they accept", () => {
    const { store, a, b, c, t } = court(3);
    expect(act(store, a, { type: "k.offer", to: b.id, give: pack({ g: 5 }) })).toMatch(/event first/);
    answer(store, a);
    steady(t);
    Object.values(t.rulers).forEach((r) => Object.assign(r, { g: 30, w: 30 }));
    expect(act(store, a, { type: "k.offer", to: a.id, give: pack({ g: 5 }) })).toMatch(/another ruler/);
    expect(act(store, a, { type: "k.offer", to: b.id })).toMatch(/Put something/);
    expect(act(store, a, { type: "k.offer", to: b.id, give: pack({ g: 99 }) })).toMatch(/do not have that much/);
    expect(act(store, a, { type: "k.offer", to: b.id, give: pack({ g: 10 }), want: pack({ t: 8 }) })).toBeNull();
    expect(see(store, b).offers).toEqual([{ id: expect.any(Number), from: a.id, to: b.id, give: pack({ g: 10 }), want: pack({ t: 8 }), loan: false }]);
    expect(see(store, c).offers).toEqual([]); // nobody else sees it
    expect(t.rulers[a.id].g).toBe(30); // nothing moves until it is accepted
    expect(act(store, c, { type: "k.accept", id: see(store, b).offers[0].id })).toMatch(/no longer on the table/);
    expect(act(store, b, { type: "k.accept", id: see(store, b).offers[0].id })).toBeNull();
    expect(t.rulers[a.id]).toMatchObject({ g: 20, m: { t: 58, p: 48 } }); // the people notice grain leaving
    expect(t.rulers[b.id]).toMatchObject({ g: 40, m: { t: 42, p: 52 } });
    expect(see(store, b).offers).toEqual([]);
    expect(news(store, c).at(-1)).toBe("Ruler A and Ruler B struck a deal: 10 grain for 8 gold.");
    // Offering a deal is the turn's move on another ruler. Taking one is free: B has not even faced their event.
    expect(see(store, a).me).toMatchObject({ turn: "act", used: { map: false, rival: true } });
    expect(see(store, b).me).toMatchObject({ turn: "card", used: { map: false, rival: false } });
    expect(act(store, a, { type: "k.offer", to: c.id, give: pack({ w: 5 }) })).toMatch(/already made your move/);
    expect(act(store, a, { type: "k.decree", kind: "spy", target: c.id })).toMatch(/already made your move/);
  });

  it("lets an offer be turned down or taken back, and clears the table when the season ends", () => {
    const { store, ps, a, b, c, t } = court(3);
    quiet(t);
    for (const p of ps) answer(store, p);
    act(store, a, { type: "k.offer", to: b.id, give: pack({ w: 5 }) });
    expect(act(store, b, { type: "k.decline", id: see(store, b).offers[0].id })).toBeNull();
    expect(see(store, a).offers).toEqual([]);
    expect(news(store, a).at(-1)).toBe("Ruler B turned down your offer.");
    act(store, b, { type: "k.offer", to: a.id, give: pack({ w: 5 }) });
    act(store, b, { type: "k.decline", id: see(store, b).offers[0].id }); // taken back
    expect(see(store, a).offers).toEqual([]);
    act(store, c, { type: "k.offer", to: a.id, give: pack({ w: 7 }) });
    expect(see(store, a).offers.map((o) => o.give.w)).toEqual([7]);
    season(store, ps);
    expect(see(store, a).offers).toEqual([]);
  });

  it("will not let anyone trade away their last coin or soldier, or what they no longer have", () => {
    const { store, ps, a, b, t } = court(2);
    for (const p of ps) answer(store, p);
    steady(t);
    Object.values(t.rulers).forEach((r) => (r.g = 30));
    t.rulers[a.id].m.t = 30;
    expect(act(store, a, { type: "k.offer", to: b.id, give: pack({ t: 30 }) })).toMatch(/do not have that much/);
    expect(act(store, a, { type: "k.offer", to: b.id, give: pack({ t: 29 }), want: pack({ g: 35 }) })).toBeNull();
    expect(act(store, b, { type: "k.accept", id: see(store, b).offers[0].id })).toMatch(/do not have what they are asking/);
    act(store, b, { type: "k.offer", to: a.id, give: pack({ g: 20 }) });
    t.rulers[b.id].g = 5;
    expect(act(store, a, { type: "k.accept", id: see(store, a).offers[0].id })).toMatch(/no longer has what they offered/);
  });

  it("lends soldiers that fall due three seasons later, to be sent home or kept", () => {
    const lend = () => {
      const g = court(2);
      quiet(g.t);
      answer(g.store, g.a);
      steady(g.t);
      act(g.store, g.a, { type: "k.offer", to: g.b.id, give: pack({ a: 15 }), want: pack({ t: 10 }), loan: true });
      expect(act(g.store, g.b, { type: "k.accept", id: see(g.store, g.b).offers[0].id })).toBeNull();
      expect(g.t.rulers[g.a.id].m).toMatchObject({ a: 35, t: 60 });
      expect(g.t.rulers[g.b.id].m).toMatchObject({ a: 65, t: 40 });
      expect(news(g.store, g.a).at(-1)).toBe("Ruler A and Ruler B struck a deal: 15 soldiers on loan for 10 gold.");
      expect(see(g.store, g.b).me!.loans).toEqual([{ from: g.a.id, to: g.b.id, a: 15, due: 1 + KING.loanSeasons }]);
      season(g.store, g.ps);
      for (let i = 1; i < KING.loanSeasons; i++) {
        rest(g.t, ...g.ps);
        season(g.store, g.ps);
      }
      steady(g.t);
      return { ...g, card: see(g.store, g.b).me!.hand[0] };
    };
    const honest = lend();
    expect(honest.card).toMatchObject({ kind: "due", urgent: true, title: "Ruler A wants the soldiers back" });
    act(honest.store, honest.b, { type: "k.pick", uid: honest.card.uid, choice: 0 });
    expect(honest.t.rulers[honest.b.id].m.a).toBe(35);
    expect(honest.t.rulers[honest.a.id].m.a).toBe(65);
    expect(see(honest.store, honest.b).me!.loans).toEqual([]);

    const thief = lend();
    thief.t.pacts.push({ a: thief.a.id, b: thief.b.id });
    act(thief.store, thief.b, { type: "k.pick", uid: thief.card.uid, choice: 1 });
    expect(thief.t.rulers[thief.b.id].m).toMatchObject({ a: 50, n: 44 });
    expect(thief.t.rulers[thief.a.id].m.a).toBe(50);
    expect(thief.t.rulers[thief.b.id].oathbreaker).toBe(true);
    expect(pacted(thief.t, thief.a.id, thief.b.id)).toBe(false);
    expect(news(thief.store, thief.a).some((x) => /has kept the soldiers Ruler A lent/.test(x))).toBe(true);
  });

  it("has computer rulers take a fair deal on the spot and refuse a bad one", () => {
    const store: Store = { room: createRoom("BOTS3", 5, 1000) };
    const host = join(store.room, newId) as Player;
    handle(store, host.id, { type: "addBot" }, 1100, newId);
    handle(store, host.id, { type: "start" }, 2000, newId);
    const t = store.room.king!;
    const bot = store.room.players.find((p) => p.bot)!;
    const plain = () => Object.values(t.rulers).forEach((r) => Object.assign(r, { traits: [], m: { t: 50, a: 50, p: 50, n: 50 }, g: 30, w: 30 }));
    answer(store, host);
    plain();
    act(store, host, { type: "k.offer", to: bot.id, give: pack({ t: 10 }), want: pack({ g: 10 }) });
    expect(t.rulers[host.id].g).toBe(40);
    expect(t.rulers[bot.id].m.t).toBe(60);
    act(store, host, { type: "k.decree", kind: "none" });
    answer(store, host);
    plain();
    act(store, host, { type: "k.offer", to: bot.id, give: pack({ t: 1 }), want: pack({ g: 15 }) });
    expect(t.rulers[host.id].g).toBe(30);
    expect(news(store, host).at(-1)).toBe(`${bot.name} turned down your offer.`);
    expect(see(store, host).offers.filter((o) => o.from === host.id)).toEqual([]);
  });
});

describe("Kingbreaker: moves against other rulers", () => {
  it("seals a pact that opens the two realms to each other", () => {
    const { store, ps, a, b, c, t } = court(3);
    season(store, ps, { [a.id]: { kind: "pact", target: b.id } });
    steady(t);
    expect(see(store, a).rulers.find((r) => r.id === b.id)!.m).toBeNull(); // not yet
    const card = see(store, b).me!.hand[0];
    expect(card).toMatchObject({ kind: "pact", urgent: true });
    expect(see(store, b).me!.turn).toBe("urgent");
    expect(act(store, b, { type: "k.pick", uid: see(store, b).me!.hand[1].uid, choice: 0 })).toMatch(/First answer/);
    act(store, b, { type: "k.pick", uid: card.uid, choice: 0 });
    expect(pacted(t, a.id, b.id)).toBe(true);
    expect(t.rulers[a.id].m).toMatchObject({ n: 55, p: 53 });
    expect(see(store, a).rulers.find((r) => r.id === b.id)).toMatchObject({ pact: true, m: t.rulers[b.id].m, g: t.rulers[b.id].g });
    expect(see(store, c).rulers.find((r) => r.id === b.id)!.m).toBeNull(); // still a secret from everyone else
    answer(store, a);
    expect(act(store, a, { type: "k.decree", kind: "pact", target: b.id })).toMatch(/already have a pact/);
  });

  it("settles a raid with hidden dice, the two armies deciding the odds", () => {
    const raid = () => {
      const g = court(2);
      emptyBeside(g.t, g.a).owner = g.b.id;
      season(g.store, g.ps, { [g.a.id]: { kind: "raid", target: g.b.id } });
      steady(g.t);
      return { ...g, card: see(g.store, g.b).me!.hand[0] };
    };
    const sacked = raid();
    sacked.t.rulers[sacked.a.id].m.a = 95;
    sacked.t.rulers[sacked.b.id].m.a = 10;
    expect(sacked.card.choices![0]).toMatchObject({ label: "Fight them", risky: true });
    act(sacked.store, sacked.b, { type: "k.pick", uid: sacked.card.uid, choice: 0 });
    expect(sacked.t.rulers[sacked.b.id].m).toMatchObject({ t: 38, p: 44, a: 5 });
    expect(sacked.t.rulers[sacked.a.id].m.t).toBe(62);

    const beaten = raid();
    beaten.t.rulers[beaten.a.id].m.a = 10;
    beaten.t.rulers[beaten.b.id].m.a = 95;
    act(beaten.store, beaten.b, { type: "k.pick", uid: beaten.card.uid, choice: 0 });
    expect(beaten.t.rulers[beaten.a.id].m.a).toBe(0); // thrown back, and it costs the attacker dearly
    expect(news(beaten.store, beaten.a).at(-1)).toMatch(/threw back/);
  });

  it("makes attacking a pact partner a betrayal that everyone hears about", () => {
    const { store, ps, a, b, c, t } = court(3);
    t.pacts.push({ a: a.id, b: b.id });
    emptyBeside(t, a).owner = b.id;
    season(store, ps, { [a.id]: { kind: "raid", target: b.id } });
    expect(pacted(t, a.id, b.id)).toBe(false);
    expect(t.rulers[a.id].oathbreaker).toBe(true);
    expect(news(store, c).some((x) => /broken the pact/.test(x))).toBe(true);
    expect(see(store, b).me!.hand[0].text).toMatch(/broken your pact/);
  });

  it("keeps the author of rumours secret, unless they are hunted down", () => {
    const { store, ps, a, b, t } = court(2);
    season(store, ps, { [a.id]: { kind: "rumours", target: b.id } });
    steady(t);
    const card = see(store, b).me!.hand[0];
    expect(card.kind).toBe("rumours");
    expect(card.title + card.text).not.toContain("Ruler A");
    t.rulers[b.id].traits = ["paranoid"]; // a paranoid ruler always finds the source
    act(store, b, { type: "k.pick", uid: card.uid, choice: 2 });
    expect(see(store, b).me!.hand[0].say).toContain("Ruler A");
    expect(t.rulers[a.id].m.n).toBe(42);
  });

  it("lets a spy read another court, but not a paranoid one", () => {
    const { store, a, b, c, t } = court(3);
    answer(store, a);
    expect(act(store, a, { type: "k.decree", kind: "spy", target: b.id })).toBeNull();
    const report = see(store, a).me!.intel[0];
    expect(report).toMatchObject({ id: b.id, m: t.rulers[b.id].m, g: t.rulers[b.id].g, w: t.rulers[b.id].w });
    expect(report.goals).toContain(GOALS.find((g) => g.id === t.rulers[b.id].goal)!.name);
    expect(see(store, b).news.some((x) => /spy/.test(x.text))).toBe(false); // the target never knows
    t.rulers[a.id].traits = ["paranoid"];
    answer(store, c);
    act(store, c, { type: "k.decree", kind: "spy", target: a.id });
    expect(see(store, c).me!.intel).toHaveLength(0);
    expect(news(store, a).at(-1)).toMatch(/caught a spy from Ruler C/);
  });
});

describe("Kingbreaker: seasons", () => {
  it("gives every turn three steps: the choice, a map action and a move on another ruler", () => {
    const { store, a, b, t } = court(2);
    quiet(t);
    expect(see(store, a).me).toMatchObject({ turn: "card", used: { map: false, rival: false } });
    expect(act(store, a, { type: "k.decree", kind: "spy", target: b.id })).toMatch(/event first/);
    answer(store, a);
    steady(t);
    // The two actions can come in either order, and neither has to be used.
    expect(act(store, a, { type: "k.decree", kind: "spy", target: b.id })).toBeNull();
    expect(see(store, a).me).toMatchObject({ turn: "act", used: { map: false, rival: true }, done: false });
    expect(act(store, a, { type: "k.decree", kind: "rumours", target: b.id })).toMatch(/already made your move/);
    expect(act(store, a, { type: "k.decree", kind: "claim", target: emptyBeside(t, a).id })).toBeNull();
    expect(see(store, a).me).toMatchObject({ turn: "act", used: { map: true, rival: true }, done: false });
    expect(act(store, a, { type: "k.decree", kind: "muster" })).toMatch(/already used your map action/);
    expect(act(store, a, { type: "k.decree", kind: "none" })).toBeNull();
    expect(see(store, a).me).toMatchObject({ turn: "done", done: true });
    expect(act(store, a, { type: "k.decree", kind: "none" })).toMatch(/already ended/);
    // B does nothing but face their event and end the turn.
    answer(store, b);
    act(store, b, { type: "k.decree", kind: "none" });
    expect(t.round).toBe(2);
    expect(see(store, a).me!.used).toEqual({ map: false, rival: false });
  });

  it("shows what is coming: the blows of the crisis, and factions near full power", () => {
    const { store, a, t } = court(2);
    const blows = see(store, a).forecast.filter((f) => f.kind === "crisis");
    expect(blows).toHaveLength(3);
    expect(blows.map((f) => f.round)).toEqual([...blows.map((f) => f.round)].sort((x, y) => x - y));
    expect(blows[0].round).toBeGreaterThan(1);
    expect(blows[2].round).toBeLessThanOrEqual(15);
    t.crisis.threat = 30;
    expect(see(store, a).forecast[0]).toMatchObject({ kind: "crisis", round: 1 }); // about to strike
    t.factions[0].power = 9;
    expect(see(store, a).forecast.some((f) => f.kind === t.factions[0].id && f.round === 2)).toBe(true);
    t.crisis.done = true;
    expect(see(store, a).forecast.filter((f) => f.kind === "crisis")).toEqual([]);
  });

  it("moves on only when everyone who is here has ended their turn, and shows who has", () => {
    const { store, ps, a, b, c, t } = court(3);
    for (const p of [a, b]) {
      answer(store, p);
      expect(see(store, p).me!.done).toBe(false); // facing the event does not end the turn
      act(store, p, { type: "k.decree", kind: "none" });
    }
    expect(t.round).toBe(1);
    expect(see(store, c).rulers.map((r) => r.done)).toEqual([true, true, false]);
    // The third ruler closes the tab: nobody waits for them, and their council decides.
    setConnected(store.room, c.id, false, 4000);
    expect(t.round).toBe(2);
    expect(news(store, c).some((x) => /your council chose for you/.test(x))).toBe(true);
    expect(ps.every((p) => see(store, p).me!.turn === "card")).toBe(true);
  });

  it("runs on a clock only when the host sets one", () => {
    const free = court(2);
    expect(view(free.store.room, free.a.id, 2001).king!.deadline).toBeNull();
    const { store, a, t } = court(2, { timer: 60 });
    expect(nextAlarm(store.room)).toBe(2000 + 60_000);
    onAlarm(store, nextAlarm(store.room)!);
    expect(t.round).toBe(2);
    expect(news(store, a).some((x) => /did not answer in time/.test(x))).toBe(true);
  });

  it("lets the host end a season that somebody is holding up", () => {
    const { store, a, b, t } = court(2);
    expect(act(store, b, { type: "k.force" })).toMatch(/host/);
    expect(act(store, a, { type: "k.force" })).toBeNull();
    expect(t.round).toBe(2);
  });

  it("topples a ruler whose bar is empty or full when the season ends, and frees their land", () => {
    const { store, ps, a, b, c, t } = court(3);
    quiet(t);
    rest(t, ...ps);
    t.rulers[a.id].m.p = 0;
    t.rulers[b.id].m.n = 100;
    expect(see(store, a).me!.alive).toBe(true); // there is still the rest of the season to put it right
    expect(see(store, c).rulers.find((r) => r.id === a.id)!.standing).toBe("brink");
    season(store, ps);
    expect(see(store, a).me).toMatchObject({ alive: false, fell: { round: 1 } });
    expect(see(store, a).me!.fell!.text).toMatch(/mob/);
    expect(see(store, b).me!.fell!.text).toMatch(/puppet/);
    expect(land(t, a.id)).toHaveLength(0);
    expect(t.map.filter((p) => p.capital)).toHaveLength(1);
    // Three began, one is left: the game is over.
    expect(store.room.phase).toBe("final");
    expect(see(store, c).result!.winners).toEqual([c.id]);
  });

  it("keeps a fallen ruler in the game as an exile who whispers", () => {
    const { store, ps, a, b, c, t } = court(4);
    quiet(t);
    rest(t, ...ps);
    t.rulers[a.id].m.t = 0;
    season(store, ps);
    expect(t.round).toBe(2);
    steady(t);
    rest(t, ...ps);
    expect(see(store, a).me).toMatchObject({ alive: false, hand: [], turn: "whisper" });
    expect(act(store, b, { type: "k.whisper", target: c.id, meter: "p", up: false })).toMatch(/lost their throne/);
    expect(act(store, a, { type: "k.whisper", target: c.id, meter: "p", up: false })).toBeNull();
    season(store, ps.slice(1));
    expect(t.rulers[c.id].m.p).toBe(50 - KING.whisper);
    expect(news(store, c).some((x) => /Somebody in exile whispers/.test(x))).toBe(true);
  });

  it("credits whoever reached a ruler in the season they fell", () => {
    const { store, ps, a, b, t } = court(4);
    quiet(t);
    t.rulers[a.id].goal = "kingbreaker";
    season(store, ps, { [a.id]: { kind: "rumours", target: b.id } });
    steady(t);
    t.rulers[b.id].m.n = 5; // whatever they choose about the rumours, the season will finish them
    rest(t, ...ps);
    act(store, b, { type: "k.pick", uid: see(store, b).me!.hand[0].uid, choice: 1 }); // "Ignore it": Nobles -7
    season(store, ps);
    expect(t.rulers[b.id].alive).toBe(false);
    expect(t.rulers[a.id].broke).toBe(1);
    expect(goalMet(t, a.id)).toBe(true);
  });
});

describe("Kingbreaker: the land", () => {
  it("lets the crisis strike three times and spread across the map, if nobody holds it back", () => {
    const { store, ps, t } = court(2, { rounds: 10 });
    t.factions.forEach((f) => (f.broken = true));
    let spread: number[] = [];
    for (let i = 0; i < 10 && store.room.phase === "reign"; i++) {
      rest(t, ...ps);
      steady(t);
      Object.values(t.rulers).forEach((r) => Object.assign(r, { g: 40, w: 40 }));
      season(store, ps);
      spread.push(t.map.filter((p) => p.blight).length);
    }
    expect(t.crisis).toMatchObject({ strikes: 3, done: true });
    expect(Math.max(...spread)).toBeGreaterThan(6);
    expect(spread.find((x) => x > 0)).toBeLessThan(Math.max(...spread)); // it starts at the edge and grows
    expect(t.map[t.crisis.origin].blight || spread.at(-1) === 0).toBe(true);
    expect(news(store, ps[0]).filter((x) => CRISES.some((c) => c.strikes.includes(x)))).toHaveLength(3);
  });

  it("takes the harvest from land the crisis has reached", () => {
    const { t, a } = court(2);
    for (const p of land(t, a.id)) p.terrain = "farm";
    expect(ledger(t, a.id).grain).toBe(12 - 5);
    land(t, a.id)[0].blight = true;
    expect(ledger(t, a.id).grain).toBe(8 - 5);
  });

  it("is pushed back by rulers who choose to help", () => {
    const { store, a, t } = court(2);
    t.crisis.threat = 30;
    const helping = CARDS.find((c) => c.crisis === t.crisis.id)!;
    give(t, a, helping.id, 990);
    expect(see(store, a).me!.hand[0]).toMatchObject({ kind: "crisis", title: helping.title });
    expect(see(store, a).me!.hand[0].choices![0].notes).toContain("holds back the crisis");
    act(store, a, { type: "k.pick", uid: 990, choice: 0 });
    expect(t.crisis.threat).toBe(30 - KING.helpPush / 2); // shared between the two rulers
    expect(see(store, a).crisis.threat).toBe(24);
  });

  it("has factions that act by themselves: kinder to their friends, and hardest on their neighbours", () => {
    let harmFriend = 0;
    let harmEnemy = 0;
    let near = 0;
    let far = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const { store, ps, a, b, t } = court(2, { seed });
      t.crisis.done = true;
      const harms = FACTIONS.map((f) => f.harm.say);
      const helps = FACTIONS.map((f) => f.help.say);
      for (const f of t.factions) {
        f.power = 9;
        f.fav = seed % 2 ? { [a.id]: 5, [b.id]: -5 } : {};
      }
      // On even seeds nobody is liked or disliked, and A lives next door to every faction.
      if (seed % 2 === 0) for (const seat of t.map.filter((p) => p.seat)) t.map.find((p) => !p.owner && !p.seat && touching(p, seat))!.owner = a.id;
      rest(t, ...ps);
      season(store, ps);
      for (const x of news(store, a)) {
        const about = (name: string) => [...harms, ...helps].some((h) => x === h.replace("{R}", name));
        if (seed % 2) {
          if (harms.some((h) => x === h.replace("{R}", "Ruler A"))) harmFriend++;
          if (harms.some((h) => x === h.replace("{R}", "Ruler B"))) harmEnemy++;
        } else {
          if (about("Ruler A")) near++;
          if (about("Ruler B")) far++;
        }
      }
    }
    expect(harmEnemy).toBeGreaterThan(harmFriend * 3);
    expect(near).toBeGreaterThan(far * 1.8);
  });

  it("unleashes a faction that reaches full power, sparing its friends", () => {
    const { store, ps, a, b, t } = court(2);
    t.crisis.done = true;
    const f = t.factions[0];
    f.power = 10;
    f.fav = { [a.id]: 4 };
    t.factions.slice(1).forEach((x) => (x.broken = true));
    rest(t, ...ps);
    season(store, ps);
    const def = FACTIONS.find((x) => x.id === f.id)!;
    expect(news(store, b)).toContain(def.apex.say);
    expect(news(store, a).some((x) => /You are spared/.test(x))).toBe(true);
    expect(f.power).toBeLessThanOrEqual(6);
    expect(BARS.filter((k) => def.apex.e.m[k]).some((k) => t.rulers[b.id].m[k] < 50)).toBe(true);
  });
});

describe("Kingbreaker: the end", () => {
  it("counts glory, land included, reveals every secret and names a winner", () => {
    const { store, ps, a, b, t } = court(2, { rounds: 10 });
    quiet(t);
    t.rulers[a.id].goal = "landlord";
    t.rulers[b.id].goal = "conqueror";
    for (let i = 0; i < 3; i++) emptyBeside(t, a).owner = a.id;
    for (let i = 0; i < 10 && store.room.phase === "reign"; i++) {
      rest(t, ...ps);
      steady(t);
      season(store, ps);
    }
    expect(store.room.phase).toBe("final");
    const result = see(store, b).result!;
    const g = KING.glory;
    expect(result.winners).toEqual([a.id]);
    expect(result.rows[0]).toMatchObject({ id: a.id, goalMet: true, alive: true, land: 6, glory: 10 * g.season + g.throne + g.goal + 6 * g.province });
    expect(result.rows[1]).toMatchObject({ id: b.id, goalMet: false, land: 3, glory: 10 * g.season + g.throne + 3 * g.province });
    expect(result.rows[0].goal.name).toBe("The Landlord"); // secrets are out
    expect(see(store, b).rulers.every((r) => r.m)).toBe(true);
    expect(act(store, a, { type: "newGame" })).toBeNull();
    expect(store.room).toMatchObject({ phase: "lobby", king: null });
  });

  it("ends a game played alone when the ruler falls", () => {
    const { store, ps, a, t } = court(1);
    rest(t, a);
    t.rulers[a.id].m.a = 100;
    season(store, ps);
    expect(store.room.phase).toBe("final");
    expect(see(store, a).result!.rows[0]).toMatchObject({ alive: false, seasons: 0, glory: 0 });
  });

  it("plays whole games against the computer without getting stuck", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const store: Store = { room: createRoom("BOTS2", seed, 1000) };
      const host = join(store.room, newId) as Player;
      for (let i = 0; i < 3; i++) handle(store, host.id, { type: "addBot" }, 1100, newId);
      handle(store, host.id, { type: "settings", kingTimer: 60, kingRounds: 15 }, 1200, newId);
      expect(handle(store, host.id, { type: "start" }, 2000, newId)).toBeNull();
      // The person plays the first three seasons, then walks away; the clock does the rest.
      for (let i = 0; i < 3 && store.room.phase === "reign"; i++) season(store, [host]);
      for (let i = 0; i < 25 && store.room.phase === "reign"; i++) onAlarm(store, nextAlarm(store.room)!);
      expect(store.room.phase).toBe("final");
      const t = store.room.king!;
      expect(t.result!.rows).toHaveLength(4);
      for (const r of Object.values(t.rulers)) {
        for (const k of BARS) expect(r.m[k]).toBeGreaterThanOrEqual(0), expect(r.m[k]).toBeLessThanOrEqual(100);
        expect(r.g).toBeGreaterThanOrEqual(0);
        expect(r.w).toBeLessThanOrEqual(KING.stockMax);
      }
      // Every province belongs to a living ruler, a faction, or nobody.
      for (const p of t.map) if (p.owner) expect(t.rulers[p.owner].alive).toBe(true);
    }
  });
});

describe("Kingbreaker: what a browser may see", () => {
  it("never sends another ruler's bars, stores, traits, goal, cards or what their choices have set up", () => {
    const { store, a, b, t } = court(3, { plain: false });
    const other = t.rulers[b.id];
    other.m = { t: 61, a: 37, p: 43, n: 59 };
    other.flags = ["debt"];
    const sent = JSON.stringify(see(store, a));
    expect(sent).not.toContain(JSON.stringify(other.m));
    expect(see(store, a).rulers.find((r) => r.id === b.id)).toEqual({ id: b.id, alive: true, standing: "steady", done: false, pact: false, fellRound: null, land: 3, m: null, g: null, w: null });
    for (const secret of ['"flags"', '"seen"', '"inbox"', '"odds"', "debt"]) expect(sent).not.toContain(secret);
    expect(see(store, a).me!.goal.name).toBe(GOALS.find((g) => g.id === t.rulers[a.id].goal)!.name);
    // The map is public.
    expect(see(store, a).map).toHaveLength(37);
  });

  it("sends a room left over from an older version back to its lobby", () => {
    const store: Store = { room: createRoom("OLDIE", 9, 1000) };
    const p = join(store.room, newId) as Player;
    Object.assign(store.room, { phase: "battle", naval: { ships: {} }, settings: { mode: "naval" } });
    heal(store.room);
    expect(store.room).toMatchObject({ phase: "lobby", settings: { mode: "king" }, king: null });
    expect("naval" in store.room).toBe(false);
    // A game of Kingbreaker begun before it had a map cannot be carried on either.
    Object.assign(store.room, { phase: "reign", king: { round: 3, rulers: {} } });
    heal(store.room);
    expect(store.room).toMatchObject({ phase: "lobby", king: null });
    expect(handle(store, p.id, { type: "start" }, 3000, newId)).toBeNull();
  });
});
