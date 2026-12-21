// The screens: the title, the draft, the fight (played back from the list of events the
// simulation wrote), what happened, and the codex of every card seen so far. Everything is
// kept in this browser; there is no server in this game.

import { CARDS, WEAPONS, RARITY, WORDS, MAX_LEVEL, cardById, describe } from "./cards.js";
import { RUN, newRun, bossFor, pick, skip, reroll, rerollCost, levelUp, levelCost, fight, buy, mend, priceOf, heartCost, taunt, sell, sellValue, ROUTES, roundsOf } from "./run.js";
import { compile, RULES } from "./sim.js";
import { FEATS, newMeta, afterFight, afterRun, brag } from "./meta.js";
import { play, isMuted, setMuted } from "./sound.js";

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const store = {
  get: (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: play on without saving */ } },
};

const S = {
  screen: "title", // title, draft, fight, after, codex
  run: store.get("pa:run", null),
  seen: new Set(store.get("pa:seen", [])),
  best: store.get("pa:best", 0),
  crowns: store.get("pa:crowns", 0),
  sheet: null, // a card being looked at: { id, level, owned }
  result: null, // the fight just worked out
  fresh: 0, // cards seen for the first time in this run
  codex: "all",
};
if (S.run && S.run.v !== 1) S.run = null;
// What outlasts a run. Older saves only knew the furthest boss and the number of wins.
S.meta = { ...newMeta(), ...store.get("pa:meta", {}) };
S.meta.best = { ...newMeta().best, ...S.meta.best, stage: Math.max(S.meta.best?.stage ?? 0, S.best) };
if (S.crowns && !S.meta.tier) S.meta.tier = 1;
S.tier = Math.min(S.meta.tier, S.meta.pick ?? 0); // the crown the next run will be played at
S.earned = []; // feats earned in the fight just fought
// Runs saved before hearts and the pedlar existed carry on with a full set.
if (S.run && S.run.lives === undefined) Object.assign(S.run, { lives: RUN.lives, losses: 0, shop: [], tier: 0, daily: null, best: { hit: 0, by: "" }, spent: 0 });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const seedOf = (text) => { let h = 2166136261; for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; };
const maxLives = (run) => RUN.lives - (run.tier >= 8 ? 1 : 0);
const hearts = (run) => `<span class="hearts" aria-label="${run.lives} of ${maxLives(run)} hearts">${Array.from({ length: maxLives(run) }, (_, i) => icon("heart", i < run.lives ? "full" : "gone")).join("")}</span>`;
const tierText = (t) => (t ? `Bosses have ${Math.round(RUN.tier.hp * t * 100)}% more health and hit ${Math.round(RUN.tier.dmg * t * 100)}% harder${t >= 8 ? "; one heart fewer" : ""}${t >= 3 ? "; twists come sooner" : ""}.` : "The game as it is meant to be learned.");

const PATHS = {
  sword: "M5 21l4-4M7 15l4 4M9 17L20 6l1.5-3L18.5 4.5 7.5 15.5",
  wand: "M5 20L16 9M14 4l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM19 13l.6 1.8 1.8.6-1.8.600L19 18.400l-.6-1.8-1.8-.6 1.8-.600z",
  hammer: "M4 21l9-9M11 6l7 7 3-3-7-7zM9 8l7 7",
  gold: "M12 5a7 3 0 1 0 0 6 7 3 0 0 0 0-6zM5 8v4c0 1.7 3 3 7 3s7-1.3 7-3V8M5 12v4c0 1.7 3 3 7 3s7-1.3 7-3v-4",
  skull: "M12 3a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14zM9 12a1.5 1.5 0 1 0 0 .1M15 12a1.5 1.5 0 1 0 0 .1M11 20v-2M13 20v-2",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h8M8 11h6",
};
// Every kind of card has a suit, drawn in the corner and in the middle of the card.
Object.assign(PATHS, {
  focus: "M12 3l9 9-9 9-9-9zM12 8l4 4-4 4-4-4z",
  heart: "M12 20s-7-5-7-10a4 4 0 017-3 4 4 0 017 3c0 5-7 10-7 10z",
  plain: "M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2M12 8a4 4 0 100 8 4 4 0 000-8z",
  trigger: "M6 17h12l-2-3v-4a4 4 0 00-8 0v4zM10 20a2 2 0 004 0M12 3v3",
  scaling: "M12 21V10M12 14c-4 0-6-2-6-6 4 0 6 2 6 6zM12 10c0-4 2-6 6-6 0 4-2 6-6 6z",
  stance: "M7 21V9H5V4h3v2h2V4h4v2h2V4h3v5h-2v12zM10 21v-5a2 2 0 014 0v5",
  skill: "M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14",
  mod: "M20 4c-7 1-11 5-13 12l-3 4M7 16c4 0 8-2 10-6M9 12c3 0 6-1 8-3",
  path: "M12 3a9 9 0 100 18 9 9 0 000-18zM15 9l-2 4-4 2 2-4z",
  pathcard: "M6 3v18M6 4h12l-3 4 3 4H6",
  chain: "M9 8H7a4 4 0 000 8h2M15 8h2a4 4 0 010 8h-2M9 12h6",
  echo: "M12 10a2 2 0 100 4 2 2 0 000-4zM12 6a6 6 0 100 12 6 6 0 000-12zM12 2a10 10 0 100 20 10 10 0 000-20z",
  adept: "M2 12c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z",
  convert: "M12 4v16M8 20h8M5 7h14M5 7l-3 6a3 3 0 006 0zM19 7l-3 6a3 3 0 006 0z",
  keystone: "M4 19h16M4 16L3 7l5 4 4-7 4 7 5-4-1 9z",
  skull: "M12 3a8 8 0 00-5 14v3h10v-3a8 8 0 00-5-14zM9 11a1 1 0 100 2 1 1 0 000-2zM15 11a1 1 0 100 2 1 1 0 000-2zM10 20v-2M14 20v-2M12 14v2",
});
const SUIT_NAME = { plain: "Boon", trigger: "Trigger", scaling: "Growth", stance: "Stance", skill: "Skill", mod: "Skill card", path: "Path", pathcard: "Path card", chain: "Chain", echo: "Resonance", adept: "Adept", convert: "Conversion", focus: "Devotion", keystone: "Keystone", weapon: "Weapon card" };
const suitOf = (card) => (card.family === "weapon" ? card.weapon : card.family);
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const icon = (id, cls = "") => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[id]}"/></svg>`;
const STATUS = { bleed: "Bleed", burn: "Burn", poison: "Poison", shock: "Shock", chill: "Chill", wither: "Wither", sunder: "Sunder", fury: "Fury", haste: "Haste", focus: "Focus" };

function save() {
  store.set("pa:run", S.run);
  store.set("pa:seen", [...S.seen]);
  store.set("pa:best", S.best);
  store.set("pa:crowns", S.crowns);
  store.set("pa:meta", { ...S.meta, pick: S.tier });
}

/** Every card put in front of the player is written into the codex. */
function notice() {
  for (const o of S.run?.offer ?? []) {
    if (o.card && !S.seen.has(o.card)) {
      S.seen.add(o.card);
      S.fresh++;
    }
  }
}

// ---------------------------------------------------------------- pieces

const weaponOf = (id) => WEAPONS.find((w) => w.id === id);

function cardFace(card, level, opts = {}) {
  const owned = opts.owned ?? 0;
  const shown = owned ? owned + 1 : level;
  return `<button class="card r${card.rarity} ${opts.cls ?? ""}" style="--i:${opts.i ?? 0}" data-do="${opts.act ?? "look"}" data-i="${opts.i ?? ""}" data-id="${card.id}" data-level="${shown}">
    <span class="card-top"><span class="card-suit">${icon(suitOf(card))}</span><span class="card-kind">${SUIT_NAME[card.family]}</span><span class="card-lv">${ROMAN[shown] ?? shown}</span></span>
    <span class="card-art">${icon(suitOf(card), "big")}</span>
    <span class="card-name">${esc(card.name)}</span>
    <span class="card-text">${esc(describe(card, shown))}</span>
    <span class="card-foot">${RARITY[card.rarity]}${owned ? ` · level ${owned} to ${owned + 1}` : ""}</span>
    </button>`;
}

/** A road to the next boss: what it gives, and what it takes. */
function routeFace(id, i) {
  const r = ROUTES.find((x) => x.id === id);
  return `<button class="card road-card ${id === "kings" ? "r0" : "r1"}" style="--i:${i}" data-do="pick" data-i="${i}">
    <span class="card-top"><span class="card-suit">${icon("path")}</span><span class="card-kind">Road</span><span class="card-lv"></span></span>
    <span class="card-art">${icon("path", "big")}</span>
    <span class="card-name">${r.name}</span>
    <span class="card-text"><span class="boon">${r.boon}</span><b>${r.cost}</b></span>
    <span class="card-foot">${id === "kings" ? "The safe way" : "A bargain"}</span></button>`;
}

/** Tempt fate, or go on as usual. */
function fateFace(o, i) {
  const pct = Math.round(RUN.gamble.keystone * 100);
  return o.gamble
    ? `<button class="card fate r3" style="--i:${i}" data-do="pick" data-i="${i}">
    <span class="card-top"><span class="card-suit">${icon("keystone")}</span><span class="card-kind">Fate</span><span class="card-lv"></span></span>
    <span class="card-art">${icon("keystone", "big")}</span>
    <span class="card-name">Tempt fate</span>
    <span class="card-text">Take one card you do not choose. ${pct} in 100 it is a keystone.<b>Otherwise it is a common. Either way it may not suit your deck, and it takes the place of your next choice.</b></span>
    <span class="card-foot">A gamble</span></button>`
    : `<button class="card fate r0" style="--i:${i}" data-do="pick" data-i="${i}">
    <span class="card-top"><span class="card-suit">${icon("path")}</span><span class="card-kind">Fate</span><span class="card-lv"></span></span>
    <span class="card-art">${icon("path", "big")}</span>
    <span class="card-name">Decline</span>
    <span class="card-text">Go on as usual: every choice of this stage is yours to make.</span>
    <span class="card-foot">The sure way</span></button>`;
}

function weaponFace(w, i) {
  return `<button class="card weapon r2" style="--i:${i}" data-do="pick" data-i="${i}">
    <span class="card-top"><span class="card-suit">${icon(w.id)}</span><span class="card-kind">Weapon</span><span class="card-lv"></span></span>
    <span class="card-art">${icon(w.id, "big")}</span>
    <span class="card-name">${w.name}</span>
    <span class="card-text">${w.text} <b>${w.perk}</b></span>
    <span class="card-foot">${w.dmg} damage · every ${w.interval}s · ${w.crit}% crit</span></button>`;
}

function deckStrip(run, opts = {}) {
  if (!run.weapon) return "";
  const w = weaponOf(run.weapon);
  return `<div class="deck"><span class="chip weapon" title="${esc(w.perk)}">${icon(w.id)}${w.name}</span>${run.deck
    .map((c) => {
      const card = cardById(c.id);
      return `<button class="chip r${card.rarity}" data-do="look" data-id="${c.id}" data-level="${c.level}" data-owned="1" data-name="${esc(card.name)}">${icon(suitOf(card))}${esc(card.name)}${c.level > 1 ? `<b>${ROMAN[c.level] ?? c.level}</b>` : ""}</button>`;
    })
    .join("")}${opts.empty && !run.deck.length ? `<span class="quiet">Your cards will gather here.</span>` : ""}</div>`;
}

/** The deck, folded away until asked for, so a screen is one thing at a time. */
function deckDrawer(run, open = false) {
  if (!run.weapon) return "";
  return `<details class="drawer" ${open ? "open" : ""}><summary>Your deck <b>${run.deck.length}</b><small>tap a card to read it or level it up</small></summary>${deckStrip(run, { empty: true })}</details>`;
}

/** The road: twelve bosses, how far along you are, and what you have left to lose. */
function road(run) {
  return `<div class="road" aria-label="Boss ${run.stage} of ${RUN.crown}">${Array.from({ length: RUN.crown }, (_, i) => `<i class="${i + 1 < run.stage ? "done" : i + 1 === run.stage ? "now" : ""}">${i + 1 === run.stage ? icon("skull") : ""}</i>`).join("")}</div>`;
}

function bossLine(run) {
  const b = bossFor(run);
  return `<div class="nextboss"><span class="quiet">Boss ${run.stage}${run.stage === RUN.crown ? ", the last" : ""}</span><b>${esc(b.name)}</b><span>${esc(b.hint)}</span><span class="quiet">${b.hp} health</span>${b.affixes.map((a) => `<span class="twist"><b>${a.name}.</b> ${a.text}</span>`).join("")}</div>`;
}

// ---------------------------------------------------------------- screens

function title() {
  const run = S.run && S.run.phase !== "dead" ? S.run : null;
  const m = S.meta;
  const day = today();
  const done = Object.keys(m.feats).length;
  return `<main class="title"><div class="fan" aria-hidden="true"><i>${icon("skill")}</i><i>${icon("keystone")}</i><i>${icon("sword")}</i></div>
    <h1>Boss Rush</h1>
    <p class="lede">Build a deck of passive abilities. Then stand back and watch it fight.</p>
    <div class="menu">
      ${run ? `<button class="btn" data-do="continue">Continue your run<small>Boss ${run.stage}${run.tier ? `, crown ${run.tier}` : ""}${run.daily ? ", daily" : ""}, ${run.deck.length} cards</small></button>` : ""}
      <button class="btn ${run ? "ghost" : ""}" data-do="new">New run${m.tier ? `<small>Crown ${S.tier}</small>` : ""}</button>
      ${m.tier ? `<div class="tier"><button data-do="tier" data-v="-1" ${S.tier <= 0 ? "disabled" : ""} aria-label="Easier">‹</button><span><b>Crown ${S.tier}</b> of ${m.tier}<br><small>${tierText(S.tier)}</small></span><button data-do="tier" data-v="1" ${S.tier >= m.tier ? "disabled" : ""} aria-label="Harder">›</button></div>` : ""}
      <button class="btn ghost" data-do="daily">Daily run<small>${m.daily[day] !== undefined ? `Today's best: ${m.daily[day]} ${m.daily[day] === 1 ? "boss" : "bosses"} beaten` : "The same cards and bosses for everyone today"}</small></button>
      <button class="btn ghost" data-do="feats">Feats and records<small>${done} of ${FEATS.length} feats</small></button>
      <button class="btn ghost" data-do="codex">Codex<small>${S.seen.size} of ${CARDS.length} cards seen</small></button>
    </div>
    <ol class="how">
      <li>Pick a weapon, then one card out of three, five times. After the first boss you choose a path.</li>
      <li>Your deck fights the boss by itself. Win, and you get gold, a pedlar to spend it with, and six more choices.</li>
      <li>Lose and it costs a heart: you regroup and face that boss again. Beat ${RUN.crown} bosses to win, and a harder crown opens.</li>
    </ol>
    <p class="quiet"><button class="link" data-do="mute">Sound: ${isMuted() ? "off" : "on"}</button> · <a href="/">Trade and Treachery</a>, the other game on this site.</p>
  </main>`;
}

function feats() {
  const m = S.meta;
  const best = m.best;
  return `<main class="codex"><header class="bar"><button class="link" data-do="title">Menu</button><span>${Object.keys(m.feats).length} of ${FEATS.length}</span></header>
    <h2>Feats and records</h2>
    <section class="meter records"><h3>Records</h3>
      <div class="rec"><span>Furthest</span><b>${best.stage ? `boss ${best.stage}` : "—"}</b></div>
      <div class="rec"><span>Hardest blow</span><b>${best.hit ? `${best.hit.toLocaleString("en")} (${esc(best.by)})` : "—"}</b></div>
      <div class="rec"><span>Fastest kill</span><b>${best.fast ? `${best.fast}s` : "—"}</b></div>
      <div class="rec"><span>Bosses beaten</span><b>${m.kills}</b></div>
      <div class="rec"><span>Runs won</span><b>${["sword", "wand", "hammer"].map((w) => `${w} ${m.wins[w] ?? 0}`).join(", ")}</b></div>
      <div class="rec"><span>Highest crown open</span><b>${m.tier}</b></div>
    </section>
    <div class="featlist">${FEATS.map((f) => `<div class="feat ${m.feats[f.id] ? "done" : ""}">${icon(m.feats[f.id] ? "keystone" : "path")}<span><b>${f.name}</b><br>${f.text}</span></div>`).join("")}</div>
    ${m.chronicle.length ? `<section class="meter records"><h3>Chronicle</h3>${m.chronicle.map((c) => `<div class="rec"><span>${c.day}${c.daily ? " · daily" : ""}</span><b>${c.reached} beaten · ${c.weapon ?? ""}${c.path ? `, ${esc(c.path)}` : ""}${c.tier ? ` · crown ${c.tier}` : ""}</b></div>`).join("")}</section>` : ""}
  </main>`;
}

/** The numbers your deck starts a fight with, before anything in the fight changes them. */
function buildSheet(run) {
  const D = compile(run.deck);
  const w = weaponOf(run.weapon);
  const v = (k) => Math.round(D.s[k] ?? 0);
  const rows = [["Damage", `+${v("dmg")}%`], ["Attack speed", `+${v("speed")}%`], ["Crit chance", `${w.crit + v("crit")}%`], ["Crit damage", `${RULES.critMult + v("critMult")}%`], ["Health", RULES.hp + v("hp")], ["Armour", v("armor")], ["Dodge", `${RULES.dodge + v("dodge")}%`], ["Skills", D.skills.length]];
  return `<section class="build">${rows.map(([k, x]) => `<div><span>${k}</span><b>${x}</b></div>`).join("")}</section>`;
}

/** Cards for sale until the next boss falls, and a heart if one is missing. */
function pedlar(run) {
  if (!run.shop?.length) return "";
  const wares = run.shop.map((it, i) => {
    const c = cardById(it.card);
    const mine = run.deck.find((x) => x.id === it.card);
    const cost = priceOf(run, it.card);
    return `<div class="ware r${c.rarity} ${it.sold ? "sold" : ""}"><button class="chip r${c.rarity}" data-do="look" data-id="${c.id}" data-level="${mine ? Math.min(MAX_LEVEL, mine.level + 1) : 1}">${icon(suitOf(c))}${esc(c.name)}${mine ? `<b>${ROMAN[mine.level]}→${ROMAN[Math.min(MAX_LEVEL, mine.level + 1)]}</b>` : ""}</button><button class="buy" data-do="buy" data-i="${i}" ${it.sold || run.gold < cost || (mine && mine.level >= MAX_LEVEL) ? "disabled" : ""}>${it.sold ? "Sold" : `${icon("gold")}${cost}`}</button></div>`;
  });
  if (run.lives < maxLives(run)) wares.push(`<div class="ware"><span class="chip">${icon("heart", "full")}A heart</span><button class="buy" data-do="mend" ${run.gold < heartCost(run) ? "disabled" : ""}>${icon("gold")}${heartCost(run)}</button></div>`);
  const left = run.shop.filter((it) => !it.sold).length;
  return `<details class="pedlar" ${S.shopOpen ? "open" : ""}><summary data-do="shoptoggle">The pedlar <b>${left}</b><small>${left ? "cards for sale until the next boss falls" : "sold out"}</small></summary><div class="wares">${wares.join("")}</div></details>`;
}

function draft() {
  const run = S.run;
  const picking = run.phase === "draft";
  const first = run.offer[0]?.weapon;
  const fate = !!run.offer[0]?.gamble;
  const fork = run.offer[0]?.path || run.offer[0]?.route || fate;
  const dealt = run.fate && run.fate.stage === run.stage && run.round === 2 + (run.stage === 2 ? 1 : 0) ? cardById(run.fate.card) : null;
  const roads = !!run.offer[0]?.route;
  const taken = ROUTES.find((x) => x.id === run.route && x.id !== "kings");
  const cost = rerollCost(run);
  const head = `<header class="bar"><button class="link" data-do="title">Menu</button>
    <span class="steps" aria-label="Choice ${Math.min(run.round, roundsOf(run))} of ${roundsOf(run)}">${Array.from({ length: roundsOf(run) }, (_, i) => `<i class="${i + 1 < run.round ? "done" : i + 1 === run.round && picking ? "now" : ""}"></i>`).join("")}</span>
    <span class="purse">${run.tier ? `<span class="crownmark" title="Crown ${run.tier}">${icon("keystone")}${run.tier}</span>` : ""}${hearts(run)}<span class="gold">${icon("gold")}<b>${run.gold}</b></span></span></header>`;
  let body;
  if (picking) {
    body = `<h2>${first ? "Choose your weapon" : roads ? "Choose your road" : fate ? "Tempt fate?" : fork ? "Choose your path" : `Choose a card`}</h2>
      <div class="offer">${run.offer
        .map((o, i) => {
          if (o.weapon) return weaponFace(weaponOf(o.weapon), i);
          if (o.route) return routeFace(o.route, i);
          if (o.gamble || o.decline) return fateFace(o, i);
          const mine = run.deck.find((c) => c.id === o.card);
          return cardFace(cardById(o.card), 1, { act: "pick", i, owned: mine?.level ?? 0, cls: S.seen.has(o.card) ? "" : "" });
        })
        .join("")}</div>
      ${first ? `<p class="quiet centre">You keep it for the whole run.</p>` : fate ? `<p class="quiet centre">Once for every boss you beat.</p>` : roads ? `<p class="quiet centre">How you reach the next boss. It lasts until that boss falls.</p>` : fork ? `<p class="quiet centre">You choose a path once. It opens cards nobody else is offered.</p>` : `<div class="row"><button class="btn ghost" data-do="reroll" ${run.gold >= cost ? "" : "disabled"}>Reroll<small>${cost} gold</small></button><button class="btn ghost" data-do="skip">Skip<small>+${RUN.skipGold} gold</small></button></div>`}`;
  } else {
    body = `<h2>Your deck is ready</h2>${bossLine(run)}${buildSheet(run)}
      <div class="row"><button class="btn big" data-do="fight">Fight</button></div>
      <button class="dare ${run.taunt ? "on" : ""}" data-do="taunt" aria-pressed="${!!run.taunt}">${icon("skull")}<span><b>${run.taunt ? "Taunted" : "Taunt the boss"}</b><small>It has ${Math.round((RUN.taunt.hp - 1) * 100)}% more health and hits ${Math.round((RUN.taunt.dmg - 1) * 100)}% harder. Its bounty is paid twice.</small></span></button>`;
  }
  return `<main class="draft">${head}${road(run)}${picking && !first ? bossLine(run) : ""}${dealt && picking ? `<p class="taken fated ${run.fate.lucky ? "lucky" : ""}"><b>${run.fate.lucky ? "Fate smiled." : "Fate shrugged."}</b> You were dealt <button class="chip r${dealt.rarity}" data-do="look" data-id="${dealt.id}" data-level="${run.deck.find((c) => c.id === dealt.id)?.level ?? 1}" data-owned="1">${icon(suitOf(dealt))}${esc(dealt.name)}</button></p>` : ""}${taken && !roads ? `<p class="taken"><b>${taken.name}.</b> ${taken.boon} ${taken.cost}</p>` : ""}${body}${first ? "" : pedlar(run)}${deckDrawer(run, !picking)}</main>`;
}

function codex() {
  const families = [["all", "All"], ["plain", "Plain"], ["trigger", "Triggers"], ["scaling", "Scaling"], ["stance", "Stances"], ["skill", "Skills"], ["mod", "Skill cards"], ["path", "Paths"], ["pathcard", "Path cards"], ["chain", "Chains"], ["echo", "Resonances"], ["adept", "Adepts"], ["convert", "Conversions"], ["focus", "Devotions"], ["weapon", "Weapon"], ["keystone", "Keystones"]];
  const list = CARDS.filter((c) => S.codex === "all" || c.family === S.codex);
  const seen = list.filter((c) => S.seen.has(c.id)).length;
  return `<main class="codex"><header class="bar"><button class="link" data-do="title">Menu</button><span>${seen} of ${list.length} seen</span></header>
    <h2>Codex</h2>
    <div class="tabs">${families.map(([id, name]) => `<button data-do="family" data-id="${id}" aria-pressed="${S.codex === id}">${name}</button>`).join("")}</div>
    <div class="grid">${list.map((c) => (S.seen.has(c.id) ? `<button class="chip r${c.rarity}" data-do="look" data-id="${c.id}" data-level="1">${icon(suitOf(c))}${esc(c.name)}</button>` : `<span class="chip unseen"></span>`)).join("")}</div></main>`;
}

function sheet() {
  if (!S.sheet) return "";
  const card = cardById(S.sheet.id);
  const run = S.run;
  const mine = S.sheet.owned ? run?.deck.find((c) => c.id === card.id) : null;
  const level = mine?.level ?? S.sheet.level;
  const text = describe(card, level);
  const words = Object.keys(WORDS).filter((w) => text.includes(w));
  let buy = "";
  if (mine && (run.phase === "draft" || run.phase === "ready") && S.screen === "draft") {
    const sale = card.family === "path" ? "" : `<button class="link sell" data-do="sell" data-id="${card.id}">Sell it for ${sellValue(run, card.id)} gold</button>`;
    buy = sale + (mine.level >= MAX_LEVEL ? `<p class="quiet">This card is at its highest level.</p>` : `<p class="next">Level ${mine.level + 1}: ${esc(describe(card, mine.level + 1))}</p><button class="btn" data-do="level" data-id="${card.id}" ${run.gold >= levelCost(mine.level) ? "" : "disabled"}>Level up<small>${levelCost(mine.level)} gold (you have ${run.gold})</small></button>`);
  }
  return `<div class="veil" data-do="close"><aside class="sheet r${card.rarity}" role="dialog" aria-label="${esc(card.name)}">
    <span class="card-top"><span class="card-suit">${icon(suitOf(card))}</span><span class="card-kind">${SUIT_NAME[card.family]} · ${RARITY[card.rarity]}</span><span class="card-lv">${ROMAN[level] ?? level}</span></span><h3>${esc(card.name)}</h3><p class="card-text">${esc(text)}</p>
    ${words.map((w) => `<p class="word"><b>${w}.</b> ${WORDS[w]}</p>`).join("")}${buy}
    <button class="link" data-do="close">Close</button></aside></div>`;
}

// ---------------------------------------------------------------- the fight, played back

// The fight is worked out in an instant; what follows is its staging. The two fighters face
// each other across a line, every blow lands with a beat (a freeze, a flash, a number), and
// the tempo rises by itself as the fight goes on. There is nothing to press but Pause.
const F = { events: [], at: 0, clock: 0, speed: 1, last: 0, raf: 0, done: false };

/** The deck as small cards along the bottom: each lights up, and sends a spark, when it does something. */
function rail(run) {
  const w = weaponOf(run.weapon);
  return `<div class="rail"><span class="mini weapon" data-name="${esc(w.name)}" title="${esc(w.name)}">${icon(w.id)}</span>${run.deck
    .map((c) => {
      const card = cardById(c.id);
      return `<button class="mini r${card.rarity}" data-do="look" data-id="${c.id}" data-level="${c.level}" data-owned="1" data-name="${esc(card.name)}" title="${esc(card.name)}">${icon(suitOf(card))}</button>`;
    })
    .join("")}</div>`;
}

const hpBar = (id) => `<div class="hp"><i id="${id}-gh"></i><u id="${id}-hp"></u><s id="${id}-sh"></s><span id="${id}-n"></span></div>`;

function fightScreen() {
  const run = S.run;
  const r = S.result;
  const w = weaponOf(run.weapon);
  return `<main class="fight ${F.started ? "on" : ""}"><header class="bar"><span class="where">Boss ${r.boss.stage}${r.boss.taunted ? " · taunted" : ""}</span><span id="clock">0.0s</span>
      <span class="ctl"><button class="link" data-do="skipfight" id="skip" hidden>Skip to the end</button><button class="link" data-do="pause" id="pause">Pause</button></span></header>
    <section class="arena">
      <div class="fighter boss" id="boss"><p class="intent" id="tele">&nbsp;</p>
        <div class="sigil">${icon("skull", "big")}</div><b class="fname">${esc(r.boss.name)}</b>${r.boss.affixes.length ? `<p class="twists">${r.boss.affixes.map((a) => a.name).join(" · ")}</p>` : ""}
        ${hpBar("b")}<div class="marks" id="b-st"></div><div class="floats"></div></div>
      <div class="clash">${F.started ? "" : `<button class="btn big" id="startrow" data-do="go">Start the fight</button>`}<span class="tally"><b id="tally">0</b> damage dealt</span><p class="cast" id="cast">&nbsp;</p></div>
      <div class="fighter hero" id="hero"><div class="sigil">${icon(w.id, "big")}</div><b class="fname">You</b>
        ${hpBar("h")}<div class="marks" id="h-st"></div><div class="floats"></div></div>
    </section>
    ${rail(run)}
    <details class="chronicle"><summary>Chronicle</summary><ol class="log" id="log"></ol></details>
    <div class="motes" id="motes"></div></main>`;
}

function startFight() {
  const run = S.run;
  const before = { stage: run.stage };
  const boss = bossFor(run);
  const out = fight(run);
  if (!out) return;
  S.result = { ...out, stage: before.stage, boss };
  S.best = Math.max(S.best, run.kills);
  if (S.result.win && before.stage === RUN.crown) S.crowns++;
  S.earned = afterFight(S.meta, { run, result: S.result, stage: before.stage, seen: S.seen.size, today: today() });
  if (run.phase === "dead") S.earned.push(...afterRun(S.meta, { run, seen: S.seen.size, today: today() }));
  notice();
  save();
  const log = S.result.log;
  Object.assign(F, { events: log, at: 0, clock: 0, last: 0, done: false, started: false, paused: false, freeze: 0, tally: 0, shownTally: 0, ending: false,
    casts: log.filter((e) => e.k === "cast"), enrage: Math.max(10, RULES.enrageAt - (boss.enrageEarly ?? 0)), endAt: log.at(-1).t, big: S.result.bossMax * 0.06 });
  S.screen = "fight";
  render();
  cancelAnimationFrame(F.raf);
  show(F.events[0]); // both sides at full health, waiting for the word
}

/** Nothing moves until the player says so. Then the boss is announced, and the first blow falls. */
function go() {
  if (S.screen !== "fight" || F.started) return;
  F.started = true;
  $("#startrow")?.remove();
  document.querySelector(".fight")?.classList.add("on");
  const cast = $("#cast");
  cast.textContent = S.result.boss.name;
  cast.className = "cast announce";
  $("#boss").classList.add("arrive");
  play("stun", 0);
  setTimeout(() => {
    if (S.screen !== "fight") return;
    cast.className = "cast";
    F.last = 0;
    F.raf = requestAnimationFrame(frame);
  }, 900);
}

/** A number leaving a fighter. Bigger blows get bigger numbers. */
function float(side, text, cls, size = 0) {
  const box = $(`#${side} .floats`);
  if (!box || box.childElementCount > 12) return;
  const n = document.createElement("span");
  n.className = `float ${cls} s${size}`;
  n.textContent = text;
  n.style.left = 16 + Math.random() * 68 + "%";
  n.style.top = 22 + Math.random() * 22 + "%";
  box.appendChild(n);
  setTimeout(() => n.remove(), 950);
}

function say(text, cls = "") {
  const log = $("#log");
  if (!log) return;
  const li = document.createElement("li");
  li.className = cls;
  li.textContent = text;
  log.prepend(li);
  while (log.childElementCount > 40) log.lastChild.remove();
}

/** Light up the card that just did something, and send a spark from it to whoever it touched. */
function flash(name, to) {
  const chip = document.querySelector(`.rail [data-name="${CSS.escape(name)}"]`);
  if (!chip) return;
  chip.classList.remove("lit");
  void chip.offsetWidth;
  chip.classList.add("lit");
  const box = $("#motes");
  const target = to && $(`#${to} .sigil`);
  if (!box || !target || box.childElementCount > 8 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const a = chip.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const m = document.createElement("i");
  m.className = "mote " + [...chip.classList].filter((c) => /^r\d$/.test(c)).join(" ");
  m.style.left = a.left + a.width / 2 + "px";
  m.style.top = a.top + "px";
  box.appendChild(m);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - a.top;
  m.animate([{ transform: "translate(0,0) scale(.6)", opacity: 0.2 }, { transform: `translate(${dx * 0.5}px, ${dy * 0.6 - 30}px) scale(1.2)`, opacity: 1, offset: 0.5 }, { transform: `translate(${dx}px, ${dy}px) scale(.5)`, opacity: 0.9 }], { duration: 300, easing: "cubic-bezier(.3,.1,.3,1)" }).onfinish = () => m.remove();
}

/** Restart a short animation on a fighter: a lunge, a shake, a reel. */
function bump(side, cls) {
  const el = $("#" + side);
  if (!el) return;
  el.classList.remove("lunge", "shake", "reel", "arrive");
  void el.offsetWidth;
  el.classList.add(cls);
}

/** A blow worth stopping for: the whole fight holds its breath. */
function hitStop(ms) {
  F.freeze = Math.max(F.freeze, performance.now() + ms);
}

function bars(e) {
  const r = S.result;
  const pct = (v, of) => Math.max(0, Math.min(100, (v / of) * 100)) + "%";
  for (const [id, v, max] of [["h", e.h, r.heroMax], ["b", e.b, r.bossMax]]) {
    $(`#${id}-hp`).style.width = pct(v, max);
    $(`#${id}-gh`).style.width = pct(v, max); // the pale bar behind follows late: that is the damage just done
  }
  $("#h-sh").style.width = pct(e.sh, r.heroMax);
  $("#h-n").textContent = e.h + (e.sh ? ` +${e.sh}` : "");
  $("#b-sh").style.width = pct(e.bs, r.bossMax);
  $("#b-n").textContent = e.b;
}

function struck(v) {
  F.tally += v;
  const size = v >= F.big * 2.5 ? 3 : v >= F.big ? 2 : v >= F.big * 0.3 ? 1 : 0;
  if (size >= 2) hitStop(size === 3 ? 90 : 55);
  return size;
}

function show(e) {
  if (!$("#h-hp")) return;
  bars(e);
  const quiet = !F.started;
  if (!quiet) {
    const snd = { atk: e.crit ? "crit" : "hit", skillhit: e.crit ? "crit" : "hit", skill: "cast", boss: e.dodge ? "" : "hurt", spell: "spell", stun: "stun", heal: "heal" }[e.k];
    if (snd) play(snd, e.k === "heal" ? 400 : 70);
  }
  const hitsBoss = e.k === "atk" || e.k === "proc" || e.k === "skillhit" || e.k === "dot";
  if (e.from) flash(e.from, hitsBoss && e.v ? "boss" : e.k === "heal" || e.k === "shield" || e.k === "gain" ? "hero" : null);
  switch (e.k) {
    case "atk": {
      const size = struck(e.v);
      bump("hero", "lunge");
      bump("boss", e.crit || size >= 2 ? "reel" : "shake");
      if (e.crit) hitStop(70);
      float("boss", e.v, e.crit ? "crit" : "hit", Math.max(size, e.crit ? 2 : 0));
      if (e.crit) say(`A crit for ${e.v}`, "good");
      break;
    }
    case "proc":
      if (e.v) (float("boss", e.v, "proc", struck(e.v)), say(`${e.from}: ${e.v}`));
      if (e.note === "executed") say("Executed.", "good");
      else if (e.note === "saved") say("Second Wind saves you.", "good");
      break;
    case "dot": struck(e.v); float("boss", e.v, e.s, 0); break;
    case "skill": say(`${e.from}`, "cast"); break;
    case "skillhit": {
      const size = struck(e.v);
      bump("boss", e.crit || size >= 2 ? "reel" : "shake");
      float("boss", e.v, e.crit ? "crit" : "el-" + (e.el ?? "phys"), Math.max(size, e.crit ? 2 : 1));
      if (e.crit) say(`${e.from} crits for ${e.v}`, "good");
      break;
    }
    case "boss":
      if (e.dodge) { float("hero", "dodged", "info", 1); bump("boss", "lunge"); break; }
      bump("boss", "lunge");
      bump("hero", "shake");
      float("hero", e.v, e.block ? "info" : "hurt", e.v >= S.result.heroMax * 0.15 ? 2 : 1);
      break;
    case "cast": { const c = $("#cast"); c.textContent = e.name; c.className = "cast"; void c.offsetWidth; c.className = "cast on"; break; }
    case "spell": bump("hero", "shake"); hitStop(60); float("hero", e.v, "spell", 2); say(`${e.name} hits you for ${e.v}`, "bad"); break;
    case "burned": float("hero", e.v, "spell", 0); break;
    case "self": float("hero", e.v, "self", 0); break;
    case "heal": float("hero", "+" + e.v, "heal", 0); break;
    case "shield": float("hero", "+" + e.v, "info", 0); break;
    case "stun": float("boss", "stunned", "info", 1); break;
    case "apply": say(`${e.from}: ${e.v} ${STATUS[e.s]}`); break;
    case "gain": say(e.s !== "buff" ? `${e.from}: ${e.v} ${STATUS[e.s]}` : `${e.from}!`, e.s === "buff" ? "good" : ""); break;
    case "gold": say(`${e.from}: ${e.v} gold`, "good"); play("coin"); break;
    case "snap": {
      // At most five marks a side: past that, nobody can read them.
      const marks = (pairs) => {
        const on = pairs.filter(([, v]) => v);
        return on.slice(0, 5).map(([k, v]) => `<i class="m-${k}">${STATUS[k] ?? k} ${v === true ? "" : v}</i>`).join("") + (on.length > 5 ? `<i>+${on.length - 5}</i>` : "");
      };
      $("#b-st").innerHTML = marks([["stun", e.st.stun ? true : 0], ...["bleed", "burn", "poison", "shock", "chill", "wither", "sunder"].map((k) => [k, e.st[k]]), ["rage", e.st.rage ? e.st.rage + "%" : 0]]);
      $("#h-st").innerHTML = marks(["fury", "haste", "focus"].map((k) => [k, e.st[k]]));
      break;
    }
    case "end": F.done = true; break;
  }
}

function frame(now) {
  if (S.screen !== "fight") return;
  const dt = F.last ? Math.min(0.1, (now - F.last) / 1000) : 0;
  F.last = now;
  if (F.paused || now < F.freeze) return void (F.raf = requestAnimationFrame(frame));
  // Tempo: it quickens by itself as the fight goes on, and the last moments play out slowly.
  const left = F.endAt - F.clock;
  const rate = left < 0.45 ? 0.4 : 1 + Math.min(1.2, F.clock / 40);
  F.clock += dt * rate;
  const clock = $("#clock");
  if (clock) {
    clock.textContent = `${F.clock.toFixed(1)}s`;
    clock.classList.toggle("rage", F.clock >= F.enrage);
    const next = F.casts.find((c) => c.t > F.clock);
    const rage = F.clock >= F.enrage ? "Enraged" : F.enrage - F.clock < 12 ? `Rage in ${Math.ceil(F.enrage - F.clock)}s` : "";
    const tele = $("#tele");
    tele.textContent = next ? `${next.name} in ${(next.t - F.clock).toFixed(1)}s` : rage || "\u00a0";
    tele.classList.toggle("soon", !!next && next.t - F.clock < 1);
    if (F.clock > 35) $("#skip").hidden = false;
    // The damage tally runs after the blows, like a counter catching up.
    if (F.shownTally !== F.tally) {
      F.shownTally += Math.ceil((F.tally - F.shownTally) * 0.25);
      const t = $("#tally");
      t.textContent = F.shownTally.toLocaleString("en");
      t.classList.toggle("hot", F.tally - F.shownTally > F.big);
    }
  }
  let shown = 0;
  while (F.at < F.events.length && F.events[F.at].t <= F.clock && performance.now() >= F.freeze) {
    if (shown++ < 30) show(F.events[F.at]);
    else if (F.events[F.at].k === "end") F.done = true;
    F.at++;
  }
  if (F.done || F.at >= F.events.length) return void finish();
  F.raf = requestAnimationFrame(frame);
}

/** The last blow has landed: let the loser fall before the curtain. */
function finish() {
  if (F.ending) return;
  F.ending = true;
  const last = F.events.at(-1);
  bars(last);
  $("#tally").textContent = F.tally.toLocaleString("en");
  $(S.result.win ? "#boss" : "#hero")?.classList.add("fallen");
  play(S.result.win ? "crit" : "hurt", 0);
  setTimeout(endFight, 1100);
}

function endFight() {
  if (S.screen !== "fight") return;
  cancelAnimationFrame(F.raf);
  play(S.earned.length ? "feat" : S.result.win ? "win" : "lose", 0);
  S.screen = "after";
  setTimeout(refreshWhenQuiet, 0);
  render();
  ceremony();
}

/** After the fight: the purse is counted out line by line, and the numbers run up to their totals. */
function ceremony() {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll(".after [data-count]").forEach((el) => {
    const to = Number(el.dataset.count);
    const wait = Number(el.dataset.wait ?? 0);
    if (still) return void (el.textContent = el.dataset.pre + to.toLocaleString("en"));
    el.textContent = el.dataset.pre + "0";
    setTimeout(() => {
      const start = performance.now();
      const dur = 500 + Math.min(500, to * 12);
      const step = (now) => {
        if (!el.isConnected) return;
        const k = Math.min(1, (now - start) / dur);
        el.textContent = el.dataset.pre + Math.round(to * (1 - (1 - k) ** 3)).toLocaleString("en");
        if (k < 1) requestAnimationFrame(step);
        else if (el.dataset.coin) play("coin", 0);
      };
      requestAnimationFrame(step);
    }, wait);
  });
}

function after() {
  const r = S.result;
  const run = S.run;
  const rows = Object.entries(r.dealt).sort((a, b) => b[1] - a[1]).slice(0, 7);
  const top = rows[0]?.[1] || 1;
  const total = Object.values(r.dealt).reduce((a, b) => a + b, 0) || 1;
  const won = r.win;
  const crowned = won && r.stage === RUN.crown;
  const dead = run.phase === "dead";
  const last = r.log.at(-1);
  const opened = crowned && run.tier + 1 === S.meta.tier && run.tier < RUN.tier.max;
  const items = run.last?.items ?? [];
  // The card that did most: shown as the hero of the fight.
  const w = weaponOf(run.weapon);
  const mvp = rows[0] && (run.deck.map((c) => cardById(c.id)).find((c) => c?.name === rows[0][0]) ?? (rows[0][0] === w.name ? { name: w.name, rarity: 2, family: "weapon", weapon: w.id } : null));
  const suitFor = (name) => { const c = run.deck.map((x) => cardById(x.id)).find((x) => x?.name === name); return icon(c ? suitOf(c) : name === weaponOf(run.weapon).name ? run.weapon : "plain"); };
  let wait = 500;
  const purse = items.map(([label, v]) => { const row = `<div class="rec"><span>${label}</span><b data-count="${v}" data-pre="+" data-wait="${wait}" data-coin="1">+${v}</b></div>`; wait += 380; return row; }).join("");
  return `<main class="after ${won ? "won" : "lost"}">
    <div class="banner"><h2>${crowned ? "The run is won" : won ? "Victory" : dead ? "The run is over" : "A heart lost"}</h2></div>
    <p class="lede">${won ? `${esc(r.boss.name)} fell in ${r.time} seconds.` : last.timeout ? `${esc(r.boss.name)} outlasted you. It had ${last.b} health left.` : `${esc(r.boss.name)} killed you in ${r.time} seconds, with ${last.b} of ${r.bossMax} health left.`}</p>
    ${won ? `<section class="meter purse-list"><h3>The purse</h3>${purse}<div class="rec total"><span>Gold</span><b class="gold">${icon("gold")}<span data-count="${r.reward}" data-pre="+" data-wait="${wait}" data-coin="1">+${r.reward}</span></b></div></section>${opened ? `<p class="lede">Crown ${S.meta.tier} is open: a harder run, when you want one.</p>` : ""}`
      : dead ? `<section class="meter records"><h3>How it went</h3>
          <div class="rec"><span>Bosses beaten</span><b>${run.kills}${run.tier ? ` at crown ${run.tier}` : ""}</b></div>
          <div class="rec"><span>Hardest blow</span><b>${run.best.hit ? `${run.best.hit.toLocaleString("en")} (${esc(run.best.by)})` : "—"}</b></div>
          <div class="rec"><span>Deck</span><b>${run.deck.length} cards${S.fresh ? `, ${S.fresh} new to your codex` : ""}</b></div></section>`
      : `<p class="lede">${hearts(run)}<br>Regroup: ${RUN.regroup} more choices, then the same boss again.</p>`}
    ${S.earned.length ? `<section class="earned"><h3>${S.earned.length === 1 ? "Feat earned" : "Feats earned"}</h3>${S.earned.map((f) => `<div class="feat done">${icon("keystone")}<span><b>${f.name}</b><br>${f.text}</span></div>`).join("")}</section>` : ""}
    ${mvp ? `<section class="mvp r${mvp.rarity}"><span class="card-art">${icon(suitOf(mvp), "big")}</span><span><small>${won ? "Hero of the fight" : "Your best"}</small><b>${esc(mvp.name)}</b><em>${Math.round((rows[0][1] / total) * 100)}% of the damage</em></span></section>` : ""}
    <section class="meter"><h3>What did the damage</h3>${rows.map(([name, v], i) => `<div class="mrow" style="--i:${i}"><span>${suitFor(name)}${esc(name)}</span><div><u style="width:${(v / top) * 100}%"></u></div><b>${Math.round((v / total) * 100)}%</b></div>`).join("")}
      <div class="rec total"><span>All told</span><b data-count="${Math.round(total)}" data-pre="" data-wait="300">${Math.round(total).toLocaleString("en")}</b></div></section>
    <div class="row">${!dead ? `<button class="btn big" data-do="onward">${crowned ? "Keep going, endlessly" : won ? "Onward" : "Regroup"}</button>` : `<button class="btn big" data-do="new">New run</button><button class="btn ghost" data-do="brag">Copy result</button>`}<button class="btn ghost" data-do="title">Menu</button></div>
    ${deckDrawer(run)}</main>`;
}

// ---------------------------------------------------------------- drawing and doing

// The light behind the table changes with the boss ahead, so each stage has a place of its own.
const KEYS = ["242,166,90", "120,170,225", "226,96,72", "140,200,160", "186,140,226", "240,200,110"];
function setScene() {
  const stage = S.screen === "title" || S.screen === "codex" || S.screen === "feats" || !S.run ? 0 : (S.screen === "fight" || S.screen === "after" ? S.result?.stage ?? S.run.stage : S.run.stage);
  document.body.style.setProperty("--key", KEYS[stage % KEYS.length]);
  if (!document.querySelector(".embers")) {
    const box = document.createElement("div");
    box.className = "embers";
    box.innerHTML = Array.from({ length: 14 }, () => `<i style="--x:${Math.round(Math.random() * 100)}%;--dx:${Math.round(Math.random() * 80 - 40)}px;--d:${(5 + Math.random() * 6).toFixed(1)}s;--w:-${(Math.random() * 9).toFixed(1)}s"></i>`).join("");
    document.body.prepend(box);
  }
}

function render() {
  setScene();
  const screens = { title, draft, fight: fightScreen, after, codex, feats };
  $("#app").innerHTML = screens[S.screen]() + sheet();
  document.body.dataset.screen = S.screen;
}

function begin(daily = null) {
  S.run = daily ? newRun(seedOf("boss-rush " + daily), { daily, tier: 0 }) : newRun(undefined, { tier: S.tier });
  S.fresh = 0;
  notice();
  save();
  S.screen = "draft";
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-do]");
  if (!b || b.disabled) return;
  const d = b.dataset;
  const run = S.run;
  switch (d.do) {
    case "new":
      if (run && run.phase !== "dead" && S.screen === "title" && !confirm("Start a new run? The one you have will be lost.")) return;
      begin();
      play("card");
      break;
    case "daily":
      if (run && run.phase !== "dead" && !confirm("Start today's daily run? The run you have will be lost.")) return;
      begin(today());
      play("card");
      break;
    case "tier": S.tier = Math.max(0, Math.min(S.meta.tier, S.tier + Number(d.v))); save(); break;
    case "feats": S.screen = "feats"; break;
    case "mute": setMuted(!isMuted()); play("click"); break;
    case "buy": if (!buy(run, Number(d.i))) play("coin"); save(); break;
    case "mend": if (!mend(run)) play("coin"); save(); break;
    case "brag": navigator.clipboard?.writeText(brag(run)).then(() => (b.textContent = "Copied"), () => (b.textContent = "Could not copy")); return;
    case "pause": F.paused = !F.paused; b.textContent = F.paused ? "Resume" : "Pause"; return;
    case "continue": S.screen = run.phase === "dead" ? "title" : "draft"; break;
    case "title": S.screen = "title"; S.sheet = null; break;
    case "codex": S.screen = "codex"; break;
    case "family": S.codex = d.id; break;
    case "pick": {
      // The chosen card steps forward and the others fall away, before the next three are dealt.
      const chosen = b.closest(".card");
      if (S.picking) return;
      const tempting = !!run.offer[Number(d.i)]?.gamble;
      S.picking = true;
      play("card");
      document.querySelectorAll(".offer .card").forEach((c) => c.classList.add(c === chosen ? "chosen" : "passed"));
      setTimeout(() => {
        S.picking = false;
        pick(run, Number(d.i));
        if (tempting) play(run.fate?.lucky ? "feat" : "lose", 0);
        notice();
        save();
        render();
      }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420);
      return;
    }
    case "taunt": taunt(run); play("stun"); save(); break;
    case "sell": if (!confirm("Sell this card? It leaves your deck.")) return; if (!sell(run, d.id)) play("coin"); S.sheet = null; save(); break;
    case "shoptoggle": S.shopOpen = !b.closest("details").open; return;
    case "skip": skip(run); notice(); save(); break;
    case "reroll": reroll(run); notice(); save(); break;
    case "level": if (!levelUp(run, d.id)) play("coin"); save(); break;
    case "look": S.sheet = { id: d.id, level: Number(d.level) || 1, owned: !!d.owned }; break;
    case "close": if (e.target.closest(".sheet") && !e.target.closest("[data-do=close].link")) return; S.sheet = null; break;
    case "fight": return startFight();
    case "skipfight": return endFight();
    case "go": return go();
    case "onward": S.screen = "draft"; break;
  }
  render();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && S.sheet) {
    S.sheet = null;
    render();
  }
});

// ---------------------------------------------------------------- staying up to date

// A run saved by an older version may hold cards that no longer exist. Drop those cards; if a
// choice on the table is one of them, the run cannot go on as it was, so it is put away.
(function mend() {
  const run = S.run;
  if (!run) return;
  try {
    run.deck = (run.deck ?? []).filter((c) => cardById(c.id));
    const broken = (run.offer ?? []).some((o) => (o.card && !cardById(o.card)) || (o.weapon && !weaponOf(o.weapon)));
    if (broken || (run.weapon && !weaponOf(run.weapon))) S.run = null;
    store.set("pa:run", S.run);
  } catch {
    S.run = null;
  }
})();

// Notice a new version of the game and reload to get it, without anyone pressing reload. A run
// is saved after every choice, so nothing is lost; a fight being watched is left to finish first.
const UP = { version: null, waiting: false };
async function checkVersion() {
  try {
    const res = await fetch("/api/version", { cache: "no-store" });
    if (!res.ok) return;
    const { version } = await res.json();
    if (!version) return;
    if (!UP.version) UP.version = version;
    else if (version !== UP.version) {
      // Never reload twice for the same update: right after a deployment the answer can flicker.
      let already = null;
      try { already = sessionStorage.getItem("pa:reloaded"); } catch { /* private mode */ }
      if (already === version) return void (UP.version = version);
      UP.waiting = version;
      refreshWhenQuiet();
    }
  } catch {
    // Offline or mid-deploy: the next check will catch it.
  }
}
function refreshWhenQuiet() {
  if (!UP.waiting) return;
  if (S.screen === "fight" && !F.done) return; // asked again when the fight ends
  try { sessionStorage.setItem("pa:reloaded", UP.waiting); } catch { return void (UP.version = UP.waiting, (UP.waiting = false)); }
  UP.waiting = false;
  const note = document.createElement("p");
  note.className = "update";
  note.textContent = "The game has been updated. Reloading…";
  document.body.append(note);
  setTimeout(() => location.reload(), 1200);
}
checkVersion();
setInterval(checkVersion, 120000);
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && checkVersion());
window.addEventListener("pageshow", (e) => e.persisted && checkVersion());

render();
