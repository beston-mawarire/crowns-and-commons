// The screens: the title, the draft, the fight (played back from the list of events the
// simulation wrote), what happened, and the codex of every card seen so far. Everything is
// kept in this browser; there is no server in this game.

import { CARDS, WEAPONS, RARITY, WORDS, MAX_LEVEL, cardById, describe } from "./cards.js";
import { RUN, newRun, bossFor, pick, skip, reroll, rerollCost, levelUp, levelCost, fight } from "./run.js";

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
const SUIT_NAME = { plain: "Boon", trigger: "Trigger", scaling: "Growth", stance: "Stance", skill: "Skill", mod: "Skill card", path: "Path", pathcard: "Path card", chain: "Chain", echo: "Resonance", adept: "Adept", convert: "Conversion", keystone: "Keystone", weapon: "Weapon card" };
const suitOf = (card) => (card.family === "weapon" ? card.weapon : card.family);
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
const icon = (id, cls = "") => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[id]}"/></svg>`;
const STATUS = { bleed: "Bleed", burn: "Burn", poison: "Poison", shock: "Shock", chill: "Chill", wither: "Wither", sunder: "Sunder", fury: "Fury", haste: "Haste", focus: "Focus" };

function save() {
  store.set("pa:run", S.run);
  store.set("pa:seen", [...S.seen]);
  store.set("pa:best", S.best);
  store.set("pa:crowns", S.crowns);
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

function bossLine(run) {
  const b = bossFor(run);
  return `<div class="nextboss"><span class="quiet">Boss ${run.stage}${run.stage === RUN.crown ? ", the last" : ""}</span><b>${esc(b.name)}</b><span>${esc(b.hint)}</span><span class="quiet">${b.hp} health</span></div>`;
}

// ---------------------------------------------------------------- screens

function title() {
  const run = S.run && S.run.phase !== "dead" ? S.run : null;
  return `<main class="title"><div class="fan" aria-hidden="true"><i>${icon("skill")}</i><i>${icon("keystone")}</i><i>${icon("sword")}</i></div>
    <h1>Passive Aggressive</h1>
    <p class="lede">Build a deck of passive abilities. Then stand back and watch it fight.</p>
    <div class="menu">
      ${run ? `<button class="btn" data-do="continue">Continue your run<small>Boss ${run.stage}, ${run.deck.length} cards</small></button>` : ""}
      <button class="btn ${run ? "ghost" : ""}" data-do="new">New run</button>
      <button class="btn ghost" data-do="codex">Codex<small>${S.seen.size} of ${CARDS.length} cards seen</small></button>
    </div>
    <p class="quiet">${S.best ? `Furthest so far: boss ${S.best}.` : ""}${S.crowns ? ` Runs won: ${S.crowns}.` : ""}</p>
    <ol class="how">
      <li>Pick a weapon, then one card out of three, five times. After the first boss you choose a path.</li>
      <li>Your deck fights the boss by itself. Win, and you get gold and six more choices.</li>
      <li>Gold rerolls a choice or levels up a card. Beat ${RUN.crown} bosses to win the run.</li>
    </ol>
    <p class="quiet"><a href="/">Trade and Treachery</a>, the other game on this site.</p>
  </main>`;
}

function draft() {
  const run = S.run;
  const picking = run.phase === "draft";
  const first = run.offer[0]?.weapon;
  const fork = run.offer[0]?.path;
  const cost = rerollCost(run);
  const head = `<header class="bar"><button class="link" data-do="title">Menu</button>
    <span class="steps" aria-label="Choice ${Math.min(run.round, RUN.rounds)} of ${RUN.rounds}">${Array.from({ length: RUN.rounds }, (_, i) => `<i class="${i + 1 < run.round ? "done" : i + 1 === run.round && picking ? "now" : ""}"></i>`).join("")}</span>
    <span class="gold">${icon("gold")}<b>${run.gold}</b></span></header>`;
  let body;
  if (picking) {
    body = `<h2>${first ? "Choose your weapon" : fork ? "Choose your path" : `Choose a card`}</h2>
      <div class="offer">${run.offer
        .map((o, i) => {
          if (o.weapon) return weaponFace(weaponOf(o.weapon), i);
          const mine = run.deck.find((c) => c.id === o.card);
          return cardFace(cardById(o.card), 1, { act: "pick", i, owned: mine?.level ?? 0, cls: S.seen.has(o.card) ? "" : "" });
        })
        .join("")}</div>
      ${first ? `<p class="quiet centre">You keep it for the whole run.</p>` : fork ? `<p class="quiet centre">You choose a path once. It opens cards nobody else is offered.</p>` : `<div class="row"><button class="btn ghost" data-do="reroll" ${run.gold >= cost ? "" : "disabled"}>Reroll<small>${cost} gold</small></button><button class="btn ghost" data-do="skip">Skip<small>+${RUN.skipGold} gold</small></button></div>`}`;
  } else {
    body = `<h2>Your deck is ready</h2>${bossLine(run)}<div class="row"><button class="btn big" data-do="fight">Fight</button></div>
      <p class="quiet centre">Tap a card below to read it, or to spend gold on levelling it up.</p>`;
  }
  return `<main class="draft">${head}${picking && !first ? bossLine(run) : ""}${body}${deckStrip(run, { empty: true })}</main>`;
}

function codex() {
  const families = [["all", "All"], ["plain", "Plain"], ["trigger", "Triggers"], ["scaling", "Scaling"], ["stance", "Stances"], ["skill", "Skills"], ["mod", "Skill cards"], ["path", "Paths"], ["pathcard", "Path cards"], ["chain", "Chains"], ["echo", "Resonances"], ["adept", "Adepts"], ["convert", "Conversions"], ["weapon", "Weapon"], ["keystone", "Keystones"]];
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
    buy = mine.level >= MAX_LEVEL ? `<p class="quiet">This card is at its highest level.</p>` : `<p class="next">Level ${mine.level + 1}: ${esc(describe(card, mine.level + 1))}</p><button class="btn" data-do="level" data-id="${card.id}" ${run.gold >= levelCost(mine.level) ? "" : "disabled"}>Level up<small>${levelCost(mine.level)} gold (you have ${run.gold})</small></button>`;
  }
  return `<div class="veil" data-do="close"><aside class="sheet r${card.rarity}" role="dialog" aria-label="${esc(card.name)}">
    <span class="card-top"><span class="card-suit">${icon(suitOf(card))}</span><span class="card-kind">${SUIT_NAME[card.family]} · ${RARITY[card.rarity]}</span><span class="card-lv">${ROMAN[level] ?? level}</span></span><h3>${esc(card.name)}</h3><p class="card-text">${esc(text)}</p>
    ${words.map((w) => `<p class="word"><b>${w}.</b> ${WORDS[w]}</p>`).join("")}${buy}
    <button class="link" data-do="close">Close</button></aside></div>`;
}

// ---------------------------------------------------------------- the fight, played back

const F = { events: [], at: 0, clock: 0, speed: 1, last: 0, raf: 0, done: false };

function fightScreen() {
  const run = S.run;
  const r = S.result;
  const w = weaponOf(run.weapon);
  return `<main class="fight"><header class="bar"><span>Boss ${r.boss.stage}</span><span class="speeds">${[1, 2, 4].map((x) => `<button data-do="speed" data-v="${x}" aria-pressed="${F.speed === x}">${x}×</button>`).join("")}<button data-do="skipfight">Skip</button></span></header>
    <section class="arena">
      <div class="side hero" id="hero"><div class="face">${icon(w.id, "big")}</div><b>You</b>
        <div class="hp"><u id="h-hp"></u><s id="h-sh"></s><span id="h-n"></span></div><div class="marks" id="h-st"></div><div class="floats"></div></div>
      <div class="side boss" id="boss"><div class="face">${icon("skull", "big")}</div><b>${esc(r.boss.name)}</b>
        <div class="hp"><u id="b-hp"></u><s id="b-sh"></s><span id="b-n"></span></div><div class="marks" id="b-st"></div><div class="floats"></div></div>
    </section>
    <p class="cast" id="cast">&nbsp;</p>
    ${F.started ? "" : `<p class="centre" id="startrow"><button class="btn big" data-do="go">Start the fight</button></p>`}
    ${deckStrip(run)}
    <ol class="log" id="log"></ol></main>`;
}

function startFight() {
  const run = S.run;
  const before = { stage: run.stage };
  S.result = fight(run);
  if (!S.result) return;
  S.result.stage = before.stage;
  S.best = Math.max(S.best, S.result.win ? before.stage : before.stage - 1);
  if (S.result.win && before.stage === RUN.crown) S.crowns++;
  notice();
  save();
  Object.assign(F, { events: S.result.log, at: 0, clock: 0, last: 0, done: false, started: false });
  S.screen = "fight";
  render();
  cancelAnimationFrame(F.raf);
  show(F.events[0]); // both sides at full health, waiting for the word
}

/** Nothing moves until the player says so. */
function go() {
  if (S.screen !== "fight" || F.started) return;
  F.started = true;
  F.last = 0;
  $("#startrow")?.remove();
  F.raf = requestAnimationFrame(frame);
}

function float(side, text, cls) {
  const box = $(`#${side} .floats`);
  if (!box || box.childElementCount > 14) return;
  const n = document.createElement("span");
  n.className = "float " + cls;
  n.textContent = text;
  n.style.left = 18 + Math.random() * 64 + "%";
  box.appendChild(n);
  setTimeout(() => n.remove(), 900);
}

function say(text, cls = "") {
  const log = $("#log");
  if (!log) return;
  const li = document.createElement("li");
  li.className = cls;
  li.textContent = text;
  log.prepend(li);
  while (log.childElementCount > 7) log.lastChild.remove();
}

/** Light up the card that just did something. */
function flash(name) {
  const chip = document.querySelector(`.fight .chip[data-name="${CSS.escape(name)}"]`);
  if (!chip) return;
  chip.classList.remove("lit");
  void chip.offsetWidth;
  chip.classList.add("lit");
}

function show(e) {
  const r = S.result;
  const pct = (v, max) => Math.max(0, Math.min(100, (v / max) * 100)) + "%";
  $("#h-hp").style.width = pct(e.h, r.heroMax);
  $("#h-sh").style.width = pct(e.sh, r.heroMax);
  $("#h-n").textContent = e.h + (e.sh ? ` +${e.sh}` : "");
  $("#b-hp").style.width = pct(e.b, r.bossMax);
  $("#b-sh").style.width = pct(e.bs, r.bossMax);
  $("#b-n").textContent = e.b;
  if (e.from) flash(e.from);
  switch (e.k) {
    case "atk": float("boss", e.v, e.crit ? "crit" : "hit"); if (e.crit) say(`Crit! ${e.v}`, "good"); break;
    case "proc": if (e.v) float("boss", e.v, "proc"); if (e.note === "executed") say("Executed.", "good"); else if (e.note === "saved") say("Second Wind saves you.", "good"); else if (e.v) say(`${e.from}: ${e.v}`); break;
    case "dot": float("boss", e.v, e.s); break;
    case "skill": say(`${e.from}`, "cast"); break;
    case "skillhit": float("boss", e.v, e.crit ? "crit" : "el-" + (e.el ?? "phys")); if (e.crit) say(`${e.from} crits! ${e.v}`, "good"); break;
    case "boss": if (e.dodge) { float("hero", "dodge", "info"); break; } float("hero", e.v, e.block ? "info" : "hurt"); break;
    case "cast": $("#cast").textContent = e.name; $("#cast").classList.remove("on"); void $("#cast").offsetWidth; $("#cast").classList.add("on"); break;
    case "spell": float("hero", e.v, "spell"); say(`${e.name} hits you for ${e.v}`, "bad"); break;
    case "burned": float("hero", e.v, "spell"); break;
    case "self": float("hero", e.v, "self"); break;
    case "heal": float("hero", "+" + e.v, "heal"); break;
    case "shield": float("hero", "+" + e.v, "info"); break;
    case "stun": float("boss", "stunned", "info"); break;
    case "apply": say(`${e.from}: ${e.v} ${STATUS[e.s]}`); break;
    case "gain": if (e.s !== "buff") say(`${e.from}: ${e.v} ${STATUS[e.s]}`); else say(`${e.from}!`, "good"); break;
    case "gold": say(`${e.from}: ${e.v} gold`, "good"); break;
    case "snap": {
      const mark = (k, v) => (v ? `<i class="m-${k}">${STATUS[k]} ${v}</i>` : "");
      $("#b-st").innerHTML = ["bleed", "burn", "poison", "shock", "chill", "wither", "sunder"].map((k) => mark(k, e.st[k])).join("") + (e.st.stun ? `<i class="m-stun">Stunned</i>` : "") + (e.st.rage ? `<i class="m-rage">Rage ${e.st.rage}%</i>` : "");
      $("#h-st").innerHTML = ["fury", "haste", "focus"].map((k) => mark(k, e.st[k])).join("");
      break;
    }
    case "end": F.done = true; break;
  }
}

function frame(now) {
  if (S.screen !== "fight") return;
  const dt = F.last ? Math.min(0.1, (now - F.last) / 1000) : 0;
  F.last = now;
  F.clock += dt * F.speed;
  let shown = 0;
  while (F.at < F.events.length && F.events[F.at].t <= F.clock) {
    // At speed, there is no time to draw every number: the bars are what matter.
    if (shown++ < 40) show(F.events[F.at]);
    else if (F.events[F.at].k === "end") F.done = true;
    F.at++;
  }
  if (F.done || F.at >= F.events.length) return void setTimeout(endFight, 500);
  F.raf = requestAnimationFrame(frame);
}

function endFight() {
  if (S.screen !== "fight") return;
  cancelAnimationFrame(F.raf);
  S.screen = "after";
  setTimeout(refreshWhenQuiet, 0);
  render();
}

function after() {
  const r = S.result;
  const run = S.run;
  const rows = Object.entries(r.dealt).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const top = rows[0]?.[1] || 1;
  const total = Object.values(r.dealt).reduce((a, b) => a + b, 0) || 1;
  const won = r.win;
  const crowned = won && r.stage === RUN.crown;
  const last = r.log.at(-1);
  return `<main class="after ${won ? "won" : "lost"}">
    <h2>${crowned ? "The run is won" : won ? "Victory" : "You fell"}</h2>
    <p class="lede">${won ? `${esc(r.boss.name)} is dead after ${r.time} seconds.` : last.timeout ? `${esc(r.boss.name)} outlasted you. It had ${last.b} health left.` : `${esc(r.boss.name)} killed you in ${r.time} seconds, with ${last.b} of ${r.bossMax} health left.`}</p>
    ${won ? `<p class="gold big">${icon("gold")}<b>+${r.reward}</b></p>` : `<p class="quiet">You reached boss ${r.stage} with ${run.deck.length} cards.${S.fresh ? ` ${S.fresh} new ${S.fresh === 1 ? "card" : "cards"} in your codex.` : ""}</p>`}
    <section class="meter"><h3>What did the damage</h3>${rows.map(([name, v]) => `<div class="mrow"><span>${esc(name)}</span><div><u style="width:${(v / top) * 100}%"></u></div><b>${Math.round((v / total) * 100)}%</b></div>`).join("")}</section>
    <div class="row">${won ? `<button class="btn big" data-do="onward">${crowned ? "Keep going, endlessly" : "Onward"}</button>` : `<button class="btn big" data-do="new">New run</button>`}<button class="btn ghost" data-do="title">Menu</button></div>
    ${deckStrip(run)}</main>`;
}

// ---------------------------------------------------------------- drawing and doing

function render() {
  const screens = { title, draft, fight: fightScreen, after, codex };
  $("#app").innerHTML = screens[S.screen]() + sheet();
  document.body.dataset.screen = S.screen;
}

function begin() {
  S.run = newRun();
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
      break;
    case "continue": S.screen = run.phase === "dead" ? "title" : "draft"; break;
    case "title": S.screen = "title"; S.sheet = null; break;
    case "codex": S.screen = "codex"; break;
    case "family": S.codex = d.id; break;
    case "pick": pick(run, Number(d.i)); notice(); save(); break;
    case "skip": skip(run); notice(); save(); break;
    case "reroll": reroll(run); notice(); save(); break;
    case "level": levelUp(run, d.id); save(); break;
    case "look": S.sheet = { id: d.id, level: Number(d.level) || 1, owned: !!d.owned }; break;
    case "close": if (e.target.closest(".sheet") && !e.target.closest("[data-do=close].link")) return; S.sheet = null; break;
    case "fight": return startFight();
    case "speed": F.speed = Number(d.v); document.querySelectorAll(".speeds [data-v]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); return;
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
