import { describe, expect, it } from "vitest";
import { createRoom, handle, heal, join, nextAlarm, onAlarm, setConnected, view, type Player, type Store } from "../src/game/game";
import { KING, goalMet, pacted, type KingState } from "../src/game/king";
import { CARDS, CRISES, FACTIONS, GOALS, TRAITS } from "../src/game/king-cards";

let n = 0;
const newId = () => `k${++n}`;
const BARS = ["t", "a", "p", "n"] as const;

/** A started game with no clock, every bar at 50 and no traits, so each test is about one rule. */
function court(players = 3, opts: { seed?: number; timer?: number; rounds?: number; plain?: boolean } = {}) {
  const store: Store = { room: createRoom("KINGS", opts.seed ?? 42, 1000) };
  const ps: Player[] = [];
  for (let i = 0; i < players; i++) ps.push(join(store.room, newId, `Ruler ${"ABCDEF"[i]}`) as Player);
  handle(store, ps[0].id, { type: "settings", kingTimer: opts.timer ?? 0, kingRounds: opts.rounds ?? 15 }, 1500, newId);
  expect(handle(store, ps[0].id, { type: "start" }, 2000, newId)).toBeNull();
  const t = store.room.king!;
  if (opts.plain !== false) {
    for (const r of Object.values(t.rulers)) {
      r.traits = [];
      r.m = { t: 50, a: 50, p: 50, n: 50 };
    }
    for (const f of t.factions) f.fav = {};
  }
  return { store, ps, t, a: ps[0], b: ps[1], c: ps[2] };
}
const act = (store: Store, p: Player, msg: object, now = 3000) => handle(store, p.id, msg, now, newId);
const see = (store: Store, p: Player) => view(store.room, p.id, 3001).king!;
const news = (store: Store, p: Player) => see(store, p).news.map((x) => x.text);

/** Answer whatever other rulers sent, then play the first card in the hand, always with the first choice (or the one given). */
function answer(store: Store, p: Player, choice = 0) {
  for (let i = 0; i < 10; i++) {
    const me = see(store, p).me!;
    if (me.turn !== "urgent" && me.turn !== "card") return;
    const open = me.hand.find((h) => h.picked === null && h.urgent === (me.turn === "urgent"));
    if (!open) return;
    expect(act(store, p, { type: "k.pick", uid: open.uid, choice: Math.min(choice, open.choices!.length - 1) })).toBeNull();
  }
}
/** These rulers have already played a card that changed nothing, so a test can be about something else. */
function rest(t: KingState, ...ps: Player[]) {
  for (const p of ps) if (t.rulers[p.id].alive) t.rulers[p.id].hand = [...t.rulers[p.id].hand.filter((h) => h.env), { uid: 5000 + t.nextId++, card: "road", picked: 2 }];
}
/** Everyone answers their cards and passes, which ends the season. */
function season(store: Store, ps: Player[], decrees: Record<string, object> = {}) {
  const t = store.room.king!;
  const round = t.round;
  for (const p of ps) if (t.rulers[p.id].alive) answer(store, p);
  for (const p of ps) {
    if (store.room.phase !== "reign" || t.round !== round) break;
    if (t.rulers[p.id].alive) expect(act(store, p, { type: "k.decree", kind: "none", ...decrees[p.id] })).toBeNull();
    else act(store, p, { type: "k.whisper", skip: true });
  }
}
/** Keep everyone safely in the middle, so a test about one thing is not ended by another. */
const steady = (t: KingState) => Object.values(t.rulers).forEach((r) => r.alive && (r.m = { t: 50, a: 50, p: 50, n: 50 }));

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

    const solo = court(1, { plain: false });
    expect(solo.store.room.phase).toBe("reign");
    expect(see(solo.store, solo.a).me!.hand.length).toBeGreaterThan(0);
  });

  it("deals every ruler two traits, a secret goal and a hand, on a land with four factions and one crisis", () => {
    const { store, ps, t } = court(4, { plain: false });
    expect(t.factions).toHaveLength(KING.factions);
    expect(CRISES.some((c) => c.id === t.crisis.id)).toBe(true);
    for (const p of ps) {
      const me = see(store, p).me!;
      expect(me.traits).toHaveLength(2);
      expect(me.goal.name).toBeTruthy();
      expect(me.goal.text).not.toContain("{F}");
      expect(me.hand).toHaveLength(KING.hand);
      expect(me.turn).toBe("card");
      for (const k of BARS) expect(me.m[k]).toBeGreaterThan(30);
    }
    expect(new Set(ps.map((p) => t.rulers[p.id].goal)).size).toBe(4); // nobody shares a goal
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
      lands.add(t.crisis.id + ":" + t.factions.map((f) => f.id).sort().join(","));
    }
    expect(lands.size).toBeGreaterThan(12);
    const one = court(3, { seed: 7, plain: false }).t;
    const two = court(3, { seed: 7, plain: false }).t;
    // The two tables differ only in the players' ids; the land and what each seat was dealt must match.
    expect(two.factions.map((f) => [f.id, f.power])).toEqual(one.factions.map((f) => [f.id, f.power]));
    expect(two.order.map((id) => two.rulers[id].traits)).toEqual(one.order.map((id) => one.rulers[id].traits));
  });

  it("lets the host add rivals played by the computer, in Kingbreaker only", () => {
    const store: Store = { room: createRoom("BOTS1", 3, 1000) };
    const host = join(store.room, newId) as Player;
    const guest = join(store.room, newId) as Player;
    expect(handle(store, guest.id, { type: "addBot" }, 1100, newId)).toMatch(/host/);
    expect(handle(store, host.id, { type: "addBot" }, 1100, newId)).toBeNull();
    expect(store.room.players.filter((p) => p.bot)).toHaveLength(1);
    expect(view(store.room, host.id, 1200).players.find((p) => p.bot)!.name).toMatch(/King|Queen|Duke|Lady/);
    // Nobody can take a computer's seat by guessing.
    expect(handle(store, host.id, { type: "remove", id: store.room.players.find((p) => p.bot)!.id }, 1300, newId)).toBeNull();
    expect(store.room.players.some((p) => p.bot)).toBe(false);

    const trade: Store = { room: createRoom("TRADE", 3, 1000, "trade") };
    const th = join(trade.room, newId) as Player;
    expect(handle(trade, th.id, { type: "addBot" }, 1100, newId)).toMatch(/Kingbreaker/);
  });
});

describe("Kingbreaker: the cards", () => {
  it("has well-formed cards: two or three choices each, and nothing that ends a reign in one tap", () => {
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);
    for (const c of CARDS) {
      expect(c.choices.length, c.id).toBeGreaterThanOrEqual(2);
      expect(c.choices.length, c.id).toBeLessThanOrEqual(3);
      for (const ch of c.choices) {
        expect(!!ch.lose, c.id).toBe(ch.odds !== undefined);
        for (const out of [ch.win, ch.lose]) {
          if (!out) continue;
          expect(out.say.length, c.id).toBeGreaterThan(5);
          for (const v of Object.values(out.e.m)) expect(Math.abs(v!), c.id).toBeLessThanOrEqual(14);
          for (const f of [...Object.keys(out.e.fav), ...Object.keys(out.e.pow)]) expect(FACTIONS.some((x) => x.id === f), c.id + " " + f).toBe(true);
        }
      }
      if (c.faction) expect(FACTIONS.some((f) => f.id === c.faction)).toBe(true);
      if (c.trait) expect(TRAITS.some((x) => x.id === c.trait)).toBe(true);
    }
    for (const f of FACTIONS) expect(CARDS.filter((c) => c.faction === f.id).length).toBeGreaterThanOrEqual(3);
    for (const c of CRISES) expect(CARDS.filter((x) => x.crisis === c.id).length).toBeGreaterThanOrEqual(2);
    for (const tr of TRAITS) expect(CARDS.filter((c) => c.trait === tr.id)).toHaveLength(1);
    // Enough cards that a long game does not repeat itself much.
    expect(CARDS.filter((c) => !c.crisis && !c.faction && !c.trait).length).toBeGreaterThanOrEqual(30);
  });

  it("shows the whole hand face up, with arrows but never the numbers", () => {
    const { store, a } = court(2);
    const me = see(store, a).me!;
    expect(me.hand).toHaveLength(4);
    for (const card of me.hand) {
      expect(card.title.length).toBeLessThan(26); // a few words on the face of the card
      expect(card.choices!.length).toBeGreaterThanOrEqual(2);
      for (const ch of card.choices!) for (const h of ch.arrows) expect(["up", "down", "?"]).toContain(h.dir);
      expect(JSON.stringify(card.choices)).not.toMatch(/-?\d+/); // no amounts, no odds
    }
  });

  it("lets a ruler play one card a season, and keeps the rest of the hand for later", () => {
    const { store, ps, a, b, t } = court(2);
    const before = { ...t.rulers[a.id].m };
    const hand = see(store, a).me!.hand;
    const third = hand[2];
    expect(act(store, a, { type: "k.pick", uid: third.uid, choice: 9 })).toMatch(/not one of the choices/);
    expect(act(store, a, { type: "k.pick", uid: third.uid, choice: 0 })).toBeNull(); // any card in the hand, not just the first
    const me = see(store, a).me!;
    const played = me.hand.find((h) => h.uid === third.uid)!;
    expect(played).toMatchObject({ picked: 0, choices: null });
    expect(played.say).toBeTruthy();
    const moved = BARS.filter((k) => t.rulers[a.id].m[k] !== before[k]);
    expect(moved.length).toBeGreaterThan(0);
    for (const k of moved) expect(played.d![k]).toBe(t.rulers[a.id].m[k] - before[k]);
    expect(me.turn).toBe("decree");
    // What a ruler did about their card is public.
    expect(news(store, b).at(-1)).toBe(`Ruler A faced ${third.title.replace(/^The /, "the ")}: \u201c${third.choices![0].label}\u201d.`);
    // One card a season: a second is refused, and a second tap on the first changes nothing.
    const after = { ...t.rulers[a.id].m };
    expect(act(store, a, { type: "k.pick", uid: hand[0].uid, choice: 0 })).toMatch(/already played/);
    act(store, a, { type: "k.pick", uid: third.uid, choice: 1 });
    expect(t.rulers[a.id].m).toEqual(after);
    // Next season the three cards not played are still there, with one new one.
    season(store, ps);
    const next = see(store, a).me!.hand;
    expect(next).toHaveLength(4);
    expect(next.slice(0, 3).map((h) => h.uid)).toEqual([hand[0].uid, hand[1].uid, hand[3].uid]);
    expect(next[3].picked).toBeNull();
  });

  it("bends what happens to a ruler by their traits", () => {
    const { store, a, b, t } = court(2);
    t.rulers[a.id].traits = ["beloved"];
    const card = CARDS.find((c) => c.id === "tax-collector")!; // "Tax the common folk": People -8
    for (const p of [a, b]) t.rulers[p.id].hand = [{ uid: 900 + store.room.players.indexOf(p), card: card.id, picked: null }];
    act(store, a, { type: "k.pick", uid: 900, choice: 1 });
    act(store, b, { type: "k.pick", uid: 901, choice: 1 });
    const lostA = 50 - t.rulers[a.id].m.p;
    const lostB = 50 - t.rulers[b.id].m.p;
    // 8, half as much again because it is the season's one card, ± 2 from the dice; A loses three quarters of that.
    expect(lostB).toBeGreaterThanOrEqual(10);
    expect(lostB).toBeLessThanOrEqual(14);
    expect(lostA).toBeGreaterThanOrEqual(7);
    expect(lostA).toBeLessThanOrEqual(11);
  });
});

describe("Kingbreaker: decrees between rulers", () => {
  it("allows one decree a season, after the cards", () => {
    const { store, a, b, t } = court(3);
    expect(act(store, a, { type: "k.decree", kind: "gift", target: b.id })).toMatch(/Play a card first/);
    answer(store, a);
    expect(act(store, a, { type: "k.decree", kind: "gift", target: a.id })).toMatch(/another ruler/);
    expect(act(store, a, { type: "k.decree", kind: "dance", target: b.id })).toMatch(/no such decree/);
    expect(act(store, a, { type: "k.decree", kind: "court", target: "nobody" })).toMatch(/factions/);
    const gold = t.rulers[a.id].m.t;
    expect(act(store, a, { type: "k.decree", kind: "gift", target: b.id })).toBeNull();
    expect(t.rulers[a.id].m.t).toBe(gold - 8);
    expect(act(store, a, { type: "k.decree", kind: "none" })).toMatch(/already/);
    expect(see(store, a).me!.done).toBe(true);
    // Nobody else is told what was decreed.
    expect(JSON.stringify(see(store, b))).not.toMatch(/gold is on its way/);
  });

  it("turns a gift into a card in the other ruler's hand next season", () => {
    const { store, ps, a, b, t } = court(2);
    season(store, ps, { [a.id]: { kind: "gift", target: b.id } });
    expect(t.round).toBe(2);
    steady(t);
    const card = see(store, b).me!.hand[0];
    expect(card.kind).toBe("gift");
    expect(card.title).toContain("Ruler A");
    expect(see(store, b).me).toMatchObject({ turn: "urgent" });
    expect(see(store, b).me!.hand).toHaveLength(KING.hand + 1); // it comes on top of the hand, and must be answered first
    expect(act(store, b, { type: "k.pick", uid: see(store, b).me!.hand[1].uid, choice: 0 })).toMatch(/First answer/);
    act(store, b, { type: "k.pick", uid: card.uid, choice: 0 });
    expect(t.rulers[b.id].m.t).toBe(60);
    expect(news(store, a).at(-1)).toMatch(/accepted your gift/);
  });

  it("seals a pact that opens the two realms to each other", () => {
    const { store, ps, a, b, c, t } = court(3);
    season(store, ps, { [a.id]: { kind: "pact", target: b.id } });
    steady(t);
    expect(see(store, a).rulers.find((r) => r.id === b.id)!.m).toBeNull(); // not yet
    const card = see(store, b).me!.hand[0];
    expect(card.kind).toBe("pact");
    act(store, b, { type: "k.pick", uid: card.uid, choice: 0 });
    expect(pacted(t, a.id, b.id)).toBe(true);
    expect(t.rulers[a.id].m).toMatchObject({ n: 55, p: 53 });
    expect(see(store, a).rulers.find((r) => r.id === b.id)).toMatchObject({ pact: true, m: t.rulers[b.id].m });
    expect(see(store, c).rulers.find((r) => r.id === b.id)!.m).toBeNull(); // still a secret from everyone else
    expect(news(store, c).at(-1)).toMatch(/sealed a pact/);
    answer(store, a);
    expect(act(store, a, { type: "k.decree", kind: "pact", target: b.id })).toMatch(/already have a pact/);
  });

  it("settles a raid with hidden dice, the two armies deciding the odds", () => {
    const { store, ps, a, b, t } = court(2);
    season(store, ps, { [a.id]: { kind: "raid", target: b.id } });
    steady(t);
    t.rulers[a.id].m.a = 95;
    t.rulers[b.id].m.a = 10;
    const card = see(store, b).me!.hand[0];
    expect(card.kind).toBe("raid");
    expect(card.choices![0]).toMatchObject({ label: "Fight them", risky: true });
    act(store, b, { type: "k.pick", uid: card.uid, choice: 0 });
    expect(t.rulers[b.id].m).toMatchObject({ t: 38, p: 44, a: 5 }); // sacked
    expect(t.rulers[a.id].m.t).toBe(62);
    expect(news(store, a).at(-1)).toMatch(/sacked/);

    const again = court(2);
    season(again.store, again.ps, { [again.a.id]: { kind: "raid", target: again.b.id } });
    steady(again.t);
    again.t.rulers[again.a.id].m.a = 10;
    again.t.rulers[again.b.id].m.a = 95;
    const raid = see(again.store, again.b).me!.hand[0];
    act(again.store, again.b, { type: "k.pick", uid: raid.uid, choice: 0 });
    expect(again.t.rulers[again.a.id].m.a).toBe(0); // the raiders are thrown back, and it costs the attacker dearly
    expect(news(again.store, again.a).at(-1)).toMatch(/threw back/);

    const paid = court(2);
    season(paid.store, paid.ps, { [paid.a.id]: { kind: "raid", target: paid.b.id } });
    steady(paid.t);
    act(paid.store, paid.b, { type: "k.pick", uid: see(paid.store, paid.b).me!.hand[0].uid, choice: 1 });
    expect(paid.t.rulers[paid.b.id].m.t).toBe(40);
    expect(paid.t.rulers[paid.a.id].m.t).toBe(60);
  });

  it("makes raiding a pact partner a betrayal that everyone hears about", () => {
    const { store, ps, a, b, c, t } = court(3);
    t.pacts.push({ a: a.id, b: b.id });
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
    expect(news(store, a).at(-1)).toMatch(/caught spreading lies/);
  });

  it("lets a spy read another court, but not a paranoid one", () => {
    const { store, a, b, c, t } = court(3);
    answer(store, a);
    expect(act(store, a, { type: "k.decree", kind: "spy", target: b.id })).toBeNull();
    const report = see(store, a).me!.intel[0];
    expect(report).toMatchObject({ id: b.id, m: t.rulers[b.id].m });
    expect(report.goals).toHaveLength(2);
    expect(report.goals).toContain(GOALS.find((g) => g.id === t.rulers[b.id].goal)!.name);
    expect(see(store, b).news.some((x) => /spy/.test(x.text))).toBe(false); // the target never knows

    t.rulers[a.id].traits = ["paranoid"];
    answer(store, c);
    act(store, c, { type: "k.decree", kind: "spy", target: a.id });
    expect(see(store, c).me!.intel).toHaveLength(0);
    expect(news(store, c).at(-1)).toMatch(/spy was caught/);
    expect(news(store, a).at(-1)).toMatch(/caught a spy from Ruler C/);
  });

  it("lets a ruler court or strike a faction", () => {
    const { store, a, t } = court(2);
    const f = t.factions[0];
    f.power = 5;
    answer(store, a);
    steady(t);
    f.fav = {};
    f.power = 5;
    expect(act(store, a, { type: "k.decree", kind: "strike", target: f.id })).toBeNull();
    expect(f.power).toBe(3);
    expect(f.fav[a.id]).toBe(-3);
    expect(t.rulers[a.id].m.a).toBe(44);
    expect(see(store, a).factions[0]).toMatchObject({ power: 3, fav: -3 });
  });
});

describe("Kingbreaker: seasons", () => {
  it("ends the season as soon as everyone who is here has finished", () => {
    const { store, ps, a, b, c, t } = court(3);
    answer(store, a);
    act(store, a, { type: "k.decree", kind: "none" });
    answer(store, b);
    act(store, b, { type: "k.decree", kind: "none" });
    expect(t.round).toBe(1);
    expect(see(store, a).rulers.map((r) => r.done)).toEqual([true, true, false]);
    // The third ruler closes the tab: nobody waits for them, and their council decides.
    setConnected(store.room, c.id, false, 4000);
    expect(t.round).toBe(2);
    expect(news(store, c).some((x) => /your council chose for you/.test(x))).toBe(true);
    expect(ps.every((p) => see(store, p).me!.turn === "card")).toBe(true);
  });

  it("brings in taxes and recruits every season", () => {
    const { store, ps, a, t } = court(2);
    t.factions.forEach((f) => (f.power = 0)); // a quiet land
    rest(t, ...ps);
    season(store, ps);
    expect(t.rulers[a.id].m.t).toBeGreaterThanOrEqual(53);
    expect(t.rulers[a.id].m.a).toBeGreaterThanOrEqual(52);
  });

  it("runs on a clock when one is set, deciding for anyone who is too slow", () => {
    const { store, a, t } = court(2, { timer: 60 });
    expect(nextAlarm(store.room)).toBe(2000 + 60_000);
    expect(view(store.room, a.id, 2001).king!.deadline).toBe(62_000);
    onAlarm(store, nextAlarm(store.room)!);
    expect(t.round).toBe(2);
    expect(news(store, a).some((x) => /did not answer in time/.test(x))).toBe(true);
    expect(nextAlarm(store.room)).toBeGreaterThan(62_000);
  });

  it("lets the host end a season that somebody is holding up", () => {
    const { store, a, b, t } = court(2);
    expect(act(store, b, { type: "k.force" })).toMatch(/host/);
    expect(act(store, a, { type: "k.force" })).toBeNull();
    expect(t.round).toBe(2);
  });

  it("topples a ruler whose bar is empty or full when the season ends, but not before", () => {
    const { store, ps, a, b, c, t } = court(3);
    rest(t, ...ps);
    t.factions.forEach((f) => (f.power = 0));
    t.rulers[a.id].m.p = 0;
    t.rulers[b.id].m.n = 100;
    expect(see(store, a).me!.alive).toBe(true); // there is still the rest of the season to put it right
    expect(see(store, c).rulers.find((r) => r.id === a.id)!.standing).toBe("brink");
    season(store, ps);
    expect(see(store, a).me).toMatchObject({ alive: false, fell: { round: 1 } });
    expect(see(store, a).me!.fell!.text).toMatch(/mob/);
    expect(see(store, b).me!.fell!.text).toMatch(/puppet/);
    expect(news(store, c).filter((x) => /has fallen/.test(x))).toHaveLength(2);
    // Three began, one is left: the game is over.
    expect(store.room.phase).toBe("final");
    expect(see(store, c).result!.winners).toEqual([c.id]);
  });

  it("keeps a fallen ruler in the game as an exile who whispers", () => {
    const { store, ps, a, b, c, t } = court(4);
    rest(t, ...ps);
    t.factions.forEach((f) => (f.power = 0));
    t.rulers[a.id].m.t = 0;
    season(store, ps);
    expect(t.round).toBe(2);
    steady(t);
    t.crisis.done = true;
    rest(t, ...ps);
    expect(see(store, a).me).toMatchObject({ alive: false, hand: [], turn: "whisper" });
    expect(act(store, b, { type: "k.whisper", target: c.id, meter: "p", up: false })).toMatch(/lost their throne/);
    expect(act(store, a, { type: "k.whisper", target: a.id, meter: "p", up: false })).toMatch(/still on a throne/);
    expect(act(store, a, { type: "k.whisper", target: c.id, meter: "p", up: false })).toBeNull();
    expect(act(store, a, { type: "k.whisper", skip: true })).toMatch(/already/);
    season(store, ps.slice(1));
    expect(t.rulers[c.id].m.p).toBe(50 - KING.whisper);
    expect(news(store, c).some((x) => /Somebody in exile whispers/.test(x))).toBe(true);
  });

  it("credits whoever reached a ruler in the season they fell", () => {
    const { store, ps, a, b, t } = court(4);
    t.rulers[a.id].goal = "kingbreaker";
    season(store, ps, { [a.id]: { kind: "rumours", target: b.id } });
    steady(t);
    t.rulers[b.id].m.n = 5; // whatever they choose about the rumours, the season will finish them
    t.factions.forEach((f) => (f.power = 0));
    rest(t, ...ps);
    act(store, b, { type: "k.pick", uid: see(store, b).me!.hand[0].uid, choice: 1 }); // "Ignore it": Nobles -7
    season(store, ps);
    expect(t.rulers[b.id].alive).toBe(false);
    expect(t.rulers[a.id].broke).toBe(1);
    expect(goalMet(t, a.id)).toBe(true);
    expect(news(store, a).some((x) => /Your hand was in Ruler B's fall/.test(x))).toBe(true);
  });
});

describe("Kingbreaker: the land", () => {
  it("lets the crisis strike three times if nobody holds it back", () => {
    const { store, ps, t } = court(2, { rounds: 10 });
    const blows: number[] = [];
    for (let i = 0; i < 10 && store.room.phase === "reign"; i++) {
      rest(t, ...ps);
      t.factions.forEach((f) => (f.power = 0));
      steady(t);
      season(store, ps);
      blows.push(t.crisis.strikes);
    }
    expect(t.crisis.strikes).toBe(3);
    expect(t.crisis.done).toBe(true);
    expect(blows.indexOf(1)).toBeGreaterThanOrEqual(1); // it is not on top of you at once
    expect(news(store, ps[0]).filter((x) => CRISES.some((c) => c.strikes.includes(x)))).toHaveLength(3);
  });

  it("is pushed back by rulers who choose to help", () => {
    const { store, a, t } = court(2);
    t.crisis.threat = 30;
    const helping = CARDS.find((c) => c.crisis === t.crisis.id)!;
    t.rulers[a.id].hand = [{ uid: 990, card: helping.id, picked: null }];
    expect(see(store, a).me!.hand[0]).toMatchObject({ kind: "crisis", title: helping.title });
    expect(see(store, a).me!.hand[0].choices![0].notes).toContain("holds back the crisis");
    act(store, a, { type: "k.pick", uid: 990, choice: 0 });
    expect(t.crisis.threat).toBe(30 - KING.helpPush / 2); // shared between the two rulers
    expect(t.rulers[a.id].helps).toBe(1);
    expect(see(store, a).crisis.threat).toBe(24);
  });

  it("has factions that act by themselves, kinder to their friends", () => {
    let harmFriend = 0;
    let harmEnemy = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { store, ps, a, b, t } = court(2, { seed });
      t.crisis.done = true;
      for (const f of t.factions) {
        f.power = 9;
        f.fav = { [a.id]: 5, [b.id]: -5 };
      }
      rest(t, ...ps);
      season(store, ps);
      const harms = FACTIONS.map((f) => f.harm.say);
      for (const x of news(store, a)) {
        if (harms.some((h) => x === h.replace("{R}", "Ruler A"))) harmFriend++;
        if (harms.some((h) => x === h.replace("{R}", "Ruler B"))) harmEnemy++;
      }
    }
    expect(harmEnemy).toBeGreaterThan(harmFriend * 3);
  });

  it("unleashes a faction that reaches full power, sparing its friends", () => {
    const { store, ps, a, b, t } = court(2);
    t.crisis.done = true;
    const f = t.factions[0];
    f.power = 10;
    f.fav = { [a.id]: 4 };
    t.factions.slice(1).forEach((x) => (x.power = 0));
    rest(t, ...ps);
    season(store, ps);
    const def = FACTIONS.find((x) => x.id === f.id)!;
    expect(news(store, b)).toContain(def.apex.say);
    expect(news(store, a).some((x) => /You are spared/.test(x))).toBe(true);
    expect(f.power).toBeLessThanOrEqual(6);
    const hurt = (id: string) => BARS.filter((k) => def.apex.e.m[k]).some((k) => t.rulers[id].m[k] < 50);
    expect(hurt(b.id)).toBe(true);
  });
});

describe("Kingbreaker: the end", () => {
  it("counts glory, reveals every secret and names a winner", () => {
    const { store, ps, a, b, t } = court(2, { rounds: 10 });
    t.rulers[a.id].goal = "hoarder";
    t.rulers[b.id].goal = "conqueror";
    for (let i = 0; i < 10 && store.room.phase === "reign"; i++) {
      rest(t, ...ps);
      t.factions.forEach((f) => (f.power = 0));
      t.crisis.done = true;
      steady(t);
      t.rulers[a.id].m.t = 80;
      season(store, ps);
    }
    expect(store.room.phase).toBe("final");
    const result = see(store, b).result!;
    const g = KING.glory;
    expect(result.winners).toEqual([a.id]);
    expect(result.rows[0]).toMatchObject({ id: a.id, goalMet: true, alive: true, glory: 10 * g.season + g.throne + g.goal });
    expect(result.rows[1]).toMatchObject({ id: b.id, goalMet: false, glory: 10 * g.season + g.throne });
    expect(result.rows[0].goal.name).toBe("The Hoarder"); // secrets are out
    expect(see(store, b).rulers.every((r) => r.m)).toBe(true);
    expect(nextAlarm(store.room)).toBeGreaterThan(0);
    // Back to the lobby, and a new game is a different one.
    expect(act(store, a, { type: "newGame" })).toBeNull();
    expect(store.room.phase).toBe("lobby");
    expect(store.room.king).toBeNull();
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
      for (const r of Object.values(t.rulers)) for (const k of BARS) expect(r.m[k]).toBeGreaterThanOrEqual(0), expect(r.m[k]).toBeLessThanOrEqual(100);
    }
  });
});

describe("Kingbreaker: what a browser may see", () => {
  it("never sends another ruler's bars, traits, goal or cards", () => {
    const { store, a, b, t } = court(3, { plain: false });
    const other = t.rulers[b.id];
    other.m = { t: 61, a: 37, p: 43, n: 59 };
    const sent = JSON.stringify(see(store, a));
    expect(sent).not.toContain(JSON.stringify(other.m));
    expect(see(store, a).rulers.find((r) => r.id === b.id)).toEqual({ id: b.id, alive: true, standing: "steady", done: false, pact: false, fellRound: null, m: null });
    expect(sent).not.toContain('"deck"');
    expect(sent).not.toContain('"inbox"');
    expect(sent).not.toContain('"odds"');
    // Its own secrets are there.
    expect(see(store, a).me!.goal.name).toBe(GOALS.find((g) => g.id === t.rulers[a.id].goal)!.name);
  });

  it("sends a room left over from Silent Fleet back to its lobby", () => {
    const store: Store = { room: createRoom("OLDIE", 9, 1000) };
    const p = join(store.room, newId) as Player;
    Object.assign(store.room, { phase: "battle", naval: { ships: {} }, settings: { mode: "naval" } });
    delete (p as { bot?: boolean }).bot;
    heal(store.room);
    expect(store.room).toMatchObject({ phase: "lobby", settings: { mode: "king" }, king: null });
    expect("naval" in store.room).toBe(false);
    expect(view(store.room, p.id, 2000)).toMatchObject({ phase: "lobby", mode: "king" });
    expect(handle(store, p.id, { type: "start" }, 3000, newId)).toBeNull();
  });
});
