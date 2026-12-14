// Kingbreaker, browser side. It has the screen to itself: your four bars and two stores, the
// other crowns, and the map everyone shares. The season's event is laid over the map when it
// is time to face it. Everything else (your secret, the land, the chronicle, the rules) is
// one tap away and off the table until asked for.
//
// The server decides everything. This file only chooses what to put on the table next.

let api = null; // helpers lent by app.js
let built = false;
let wired = false;
let acked = new Set(); // cards whose result the ruler has already read
let seenRound = 0; // the last season whose report has been read
let peek = false; // looking at the map while a card is waiting
let whisper = { target: "", meter: "p", up: false };
let sheet = null; // which pull-out is open: "secret", "land", "chronicle", "rules", "menu", "prov:<id>", "ruler:<id>" or "deal:<id>"
let deal = null; // the deal being put together: { give, want, loan }
let wasDone = {}; // who had ended their turn at the last look, to announce the next one who does

const K = () => api.st().king;
const el = (id) => document.getElementById(id);
const player = (id) => api.st().players.find((p) => p.id === id);
const color = (id) => api.hex(player(id)?.color);
const nameOf = (id) => api.esc(player(id)?.name ?? "A ruler");
const BARS = [
  { id: "t", name: "Treasury" },
  { id: "a", name: "Army" },
  { id: "p", name: "People" },
  { id: "n", name: "Nobles" },
];
const NAMES = { t: "Treasury", a: "Army", p: "People", n: "Nobles", g: "Grain", w: "Timber" };
const GOODS = [
  { id: "g", name: "grain" },
  { id: "w", name: "timber" },
  { id: "t", name: "gold" },
  { id: "a", name: "soldiers" },
];
const TERRAIN = { farm: { name: "Farmland", gives: "4 grain a season", ico: "g" }, forest: { name: "Forest", gives: "3 timber a season", ico: "forest" }, hills: { name: "Gold hills", gives: "2 gold a season", ico: "hills" } };
const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "±") + Math.abs(n);
const STANDING = { steady: "Steady", shaky: "Shaky", brink: "On the brink", fallen: "Fallen" };

// Small line drawings: one for each bar and store, each kind of card, each faction and each kind of land.
const PATHS = {
  t: "M12 5a7 3 0 1 0 0 6 7 3 0 0 0 0-6zM5 8v4c0 1.7 3 3 7 3s7-1.3 7-3V8M5 12v4c0 1.7 3 3 7 3s7-1.3 7-3v-4",
  a: "M4 20l4-4M6 14l4 4M8 16L19 5l1.5-2.5L18 4 7 15",
  p: "M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 20c0-4 2.5-6 6-6s6 2 6 6M16 6a2.5 2.5 0 1 0 0 5M17 14c2.5.3 4 2.3 4 5.5",
  n: "M6 21V9L5 8V4h3v2h2V4h4v2h2V4h3v4l-1 1v12zM10 21v-5a2 2 0 0 1 4 0v5",
  g: "M12 21V7M12 7c-2.5 0-3.5-2-3.500-4 2.500 0 3.500 2 3.500 4zM12 7c2.5 0 3.5-2 3.500-4-2.500 0-3.500 2-3.500 4zM12 12c-3 0-4-2-4-4M12 12c3 0 4-2 4-4M12 17c-3 0-4-2-4-4M12 17c3 0 4-2 4-4",
  w: "M3 9h14a3 3 0 0 1 0 6H3zM17 9a3 3 0 0 0 0 6M6.500 12h6",
  forest: "M12 3l5 7h-3l4 6H6l4-6H7zM12 16v5",
  hills: "M2 19l7-11 4 6 2-3 7 8z",
  court: "M4 17h16M4 17L3 8l5 4 4-7 4 7 5-4-1 9M5 20.5h14",
  trait: "M12 3l3 6 6 3-6 3-3 6-3-6-6-3 6-3z",
  crisis: "M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9",
  merchants: "M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a2.5 2.5 0 0 0 5 0zM19 8l-2.5 6a2.5 2.5 0 0 0 5 0z",
  temple: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2",
  bandits: "M5 4l14 16M19 4L5 20M4 8l4-4M20 8l-4-4",
  cult: "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
  mages: "M12 3l2.5 6.5L21 10l-5 4.5L17.5 21 12 17.5 6.5 21 8 14.5 3 10l6.5-.5z",
  cities: "M3 21h18M5 21V10l4-3v14M9 21V5l6-2v18M15 21V9l4 2v10",
  pact: "M9 8a5 5 0 1 0 0 10A5 5 0 0 0 9 8zM15 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  raid: "M5 4l14 16M19 4L5 20M4 8l4-4M20 8l-4-4",
  attack: "M5 21V4M5 4h13l-3 4 3 4H5",
  due: "M12 5a7 3 0 1 0 0 6 7 3 0 0 0 0-6zM5 8v8c0 1.7 3 3 7 3s7-1.3 7-3V8",
  rumours: "M4 5h16v10H11l-5 4v-4H4z",
  menu: "M4 7h16M4 12h16M4 17h16",
};
const icon = (id, cls = "") => `<svg class="kb-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[id] ?? PATHS.court}"/></svg>`;

/** Only touch the page when something has changed. */
const drawn = {};
function setHTML(id, html) {
  const node = el(id);
  if (!node || (drawn[id] === html && node.dataset.drawn)) return false;
  drawn[id] = html;
  node.dataset.drawn = "1";
  node.innerHTML = html;
  return true;
}

export function leaveKing() {
  built = false;
  sheet = null;
}

export function renderKing(helpers) {
  api = helpers;
  if (!built) build();
  update();
}

// ---------------------------------------------------------------- skeleton

function build() {
  built = true;
  const t = K();
  // Nothing already answered is played back when the page is opened in the middle of a season.
  acked = new Set((t.me?.hand ?? []).filter((h) => h.picked !== null).map((h) => h.uid));
  seenRound = t.round;
  peek = false;
  sheet = null;
  deal = null;
  wasDone = Object.fromEntries(t.rulers.map((r) => [r.id, r.done]));
  whisper = { target: "", meter: "p", up: false };
  for (const k of Object.keys(drawn)) delete drawn[k];

  el("kingboard").innerHTML = `
    <div class="kb">
      <header class="kb-head">
        <span class="kb-word">Kingbreaker</span>
        <span class="kb-when"><span id="kb-season"></span><b id="kb-clock"></b></span>
        <button class="kb-menu" data-k="sheet" data-id="menu" aria-label="Menu">${icon("menu")}</button>
      </header>
      <div id="kb-bars"></div>
      <div id="kb-rivals"></div>
      <main id="kb-table"></main>
      <nav class="kb-seals">
        <button data-k="sheet" data-id="secret">${icon("trait")}<span>Your secret</span></button>
        <button data-k="sheet" data-id="land" id="kb-land-seal">${icon("crisis")}<span>The land</span></button>
        <button data-k="sheet" data-id="chronicle">${icon("rumours")}<span>Chronicle</span></button>
      </nav>
      <div id="kb-offers"></div>
      <div id="kb-sheet"></div>
    </div>`;

  if (wired) return;
  wired = true;
  // One listener for everything that is redrawn.
  el("kingboard").addEventListener("click", (e) => {
    const b = e.target.closest("[data-k]");
    if (!b || b.disabled || !built || !api?.st().king) return;
    const t = K();
    const d = b.dataset;
    switch (d.k) {
      case "pick":
        return api.send({ type: "k.pick", uid: Number(d.uid), choice: Number(d.i) });
      case "next":
        acked.add(Number(d.uid));
        return update();
      case "report":
        seenRound = t.round;
        return update();
      case "peek":
        peek = !peek;
        return update();
      case "act":
        sheet = null;
        return api.send({ type: "k.decree", kind: d.id, target: d.target });
      case "end":
        return api.send({ type: "k.decree", kind: "none" });
      case "whisper":
        if (!whisper.target) return;
        return api.send({ type: "k.whisper", ...whisper });
      case "silent":
        return api.send({ type: "k.whisper", skip: true });
      case "sheet":
        sheet = d.id;
        if (sheet.startsWith("deal:")) deal = { give: { g: 0, w: 0, t: 0, a: 0 }, want: { g: 0, w: 0, t: 0, a: 0 }, loan: false };
        return update();
      case "close":
        if (e.target.closest(".kb-sheet") && !e.target.closest(".kb-x")) return; // a tap on the sheet itself is not a tap outside it
        sheet = null;
        return update();
      case "step": {
        const side = deal[d.side];
        side[d.good] = Math.max(0, Math.min(api.info().kingRules.dealMax, side[d.good] + Number(d.by)));
        return update();
      }
      case "loan":
        deal.loan = !deal.loan;
        return update();
      case "offer":
        api.send({ type: "k.offer", to: d.to, give: deal.give, want: deal.want, loan: deal.loan });
        sheet = null;
        return update();
      case "accept":
        return api.send({ type: "k.accept", id: Number(d.id) });
      case "decline":
        return api.send({ type: "k.decline", id: Number(d.id) });
      case "invite":
        sheet = null;
        el("invite").click();
        return update();
      case "force":
        sheet = null;
        update();
        return confirm("End this season now for everyone? Anyone who has not finished will have their council decide.") && api.send({ type: "k.force" });
      case "lobby":
        if (t.over) return api.send({ type: "newGame" });
        sheet = null;
        update();
        return el("tolobby").click();
      case "leave":
        return el("leave").click();
    }
  });
  el("kingboard").addEventListener("change", (e) => {
    if (!built) return;
    const id = e.target.id;
    if (id === "k-w-target") whisper.target = e.target.value;
    else if (id === "k-w-meter") whisper.meter = e.target.value;
    else if (id === "k-w-dir") whisper.up = e.target.value === "up";
    else return;
    update();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !built || !sheet) return;
    sheet = null;
    update();
  });
}

// ---------------------------------------------------------------- pieces

/** One bar. Both ends are marked, because both ends are deadly. */
function bar(b, value, small = false) {
  const r = api.info().kingRules;
  const edge = Math.min(value, 100 - value);
  const state = edge <= r.brink ? "brink" : edge <= r.shaky ? "shaky" : "";
  const warn = state === "brink" ? (value < 50 ? "nearly gone" : "nearly too much") : state === "shaky" ? (value < 50 ? "low" : "high") : "";
  return `<div class="kb-bar kb-${b.id} ${state} ${small ? "small" : ""}" title="${b.name} ${value}">
    <div class="kb-bar-top">${icon(b.id)}<span class="kb-bar-name">${b.name}</span><b>${value}</b></div>
    <div class="kb-track"><u style="width:${value}%"></u></div>
    ${small ? "" : `<div class="kb-bar-warn">${warn || "&nbsp;"}</div>`}</div>`;
}

const arrow = (h) => `<span class="kb-arrow kb-${h.k}">${icon(h.k)}${NAMES[h.k]} ${h.dir === "up" ? "▲" : h.dir === "down" ? "▼" : "?"}</span>`;
const deltas = (d) =>
  Object.entries(d ?? {})
    .filter(([, v]) => v)
    .map(([k, v]) => `<span class="kb-arrow big kb-${k}">${icon(k)}${NAMES[k]} ${signed(v)}</span>`)
    .join("") || `<span class="kb-quiet">Nothing changes.</span>`;
const packText = (p, lent) => GOODS.filter((g) => p[g.id]).map((g) => `${p[g.id]} ${g.id === "a" && lent ? "soldiers on loan" : g.name}`).join(", ") || "nothing";

// ---- the map

const HEX = 30; // the distance from the middle of a province to a corner
const SQ3 = Math.sqrt(3);
const spot = (p) => ({ x: HEX * SQ3 * (p.q + p.r / 2), y: HEX * 1.5 * p.r });
const CORNERS = Array.from({ length: 6 }, (_, i) => [Math.cos((Math.PI / 180) * (60 * i - 30)) * HEX, Math.sin((Math.PI / 180) * (60 * i - 30)) * HEX]);
const hexPoints = (c, shrink = 0) => CORNERS.map(([x, y]) => `${(c.x + x * (1 - shrink / HEX)).toFixed(1)},${(c.y + y * (1 - shrink / HEX)).toFixed(1)}`).join(" ");
const glyph = (id, c, size, cls = "") => `<path class="kb-glyph ${cls}" transform="translate(${(c.x - size / 2).toFixed(1)} ${(c.y - size / 2).toFixed(1)}) scale(${size / 24})" d="${PATHS[id]}"/>`;
const touching = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2 === 1;
const beside = (t, id, p) => t.map.some((x) => x.owner === id && touching(x, p));

function mapSVG(t) {
  const meId = api.st().you.id;
  const selected = sheet?.startsWith("prov:") ? Number(sheet.slice(5)) : -1;
  const w = HEX * SQ3 * (2 * t.size + 1) + 8;
  const h = HEX * (3 * t.size + 2) + 8;
  const canAct = t.me?.alive && t.me.turn === "decree";
  const cells = t.map
    .map((p) => {
      const c = spot(p);
      const mine = p.owner === meId;
      const reach = canAct && !p.owner && !p.seat && beside(t, meId, p);
      return `<g class="kb-prov ${p.terrain} ${p.owner ? "held" : ""} ${mine ? "mine" : ""} ${reach ? "reach" : ""} ${p.id === selected ? "sel" : ""}" data-k="sheet" data-id="prov:${p.id}" role="button" tabindex="0" aria-label="${api.esc(p.name)}">
        <polygon class="kb-hex" points="${hexPoints(c)}"/>
        ${p.owner ? `<polygon class="kb-own" points="${hexPoints(c, 3.5)}" style="--o:${color(p.owner)}"/>` : ""}
        ${p.blight ? `<polygon class="kb-blight" points="${hexPoints(c)}"/>` : ""}
        ${p.seat ? `<circle class="kb-seat" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="13"/>${glyph(p.seat, c, 17, "seat")}` : p.capital ? `<circle class="kb-cap" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="13" style="--o:${color(p.owner)}"/>${glyph("court", c, 17, "cap")}` : glyph(TERRAIN[p.terrain].ico, { x: c.x, y: c.y - (p.fort ? 5 : 0) }, 17)}
        ${p.fort ? glyph("n", { x: c.x, y: c.y + 11 }, 12, "fort") : ""}</g>`;
    })
    .join("");
  return `<svg class="kb-map" viewBox="${(-w / 2).toFixed(0)} ${(-h / 2).toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}" role="group" aria-label="The map">
    <defs><pattern id="kb-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.200" height="6" fill="#9a2a1b" opacity="0.75"/></pattern></defs>${cells}</svg>`;
}

/** The map, with what to do next written under it. */
function mapTable(t) {
  const st = api.st();
  const me = t.me;
  const rules = api.info().kingRules;
  let under = "";
  if (!me.alive || t.over) under = "";
  else if (peek) under = `<button class="kb-btn" data-k="peek">Back to your event</button>`;
  else if (me.turn === "decree") {
    const c = rules.cost;
    under = `<p class="kb-prompt">Tap the map or a ruler to take one action, or end your turn.</p>
      <div class="kb-acts">
        <button class="kb-btn ghost" data-k="act" data-id="muster" ${me.g >= c.muster.g ? "" : "disabled"}>Raise soldiers<small>${c.muster.g} grain, ${c.muster.t} gold</small></button>
        <button class="kb-btn ghost" data-k="act" data-id="disband" ${me.m.a > c.disband.a ? "" : "disabled"}>Send soldiers home<small>Army −${c.disband.a}, grain +${c.disband.g}</small></button>
        <button class="kb-btn" data-k="end">End my turn</button></div>`;
  } else {
    const slow = t.rulers.filter((r) => !r.done && !player(r.id)?.bot && player(r.id)?.connected && r.id !== st.you.id);
    under = `<p class="kb-prompt wait">${slow.length ? `Your turn is over. Waiting for ${slow.map((r) => nameOf(r.id)).join(" and ")}.` : "The season is ending."}</p>`;
  }
  return `<div class="kb-mapbox">${mapSVG(t)}</div>${under}`;
}

/** The event, or something another ruler has sent: the whole problem, and its answers. */
function page(h) {
  return `<article class="kb-page kb-k-${h.kind} ${h.urgent ? "urgent" : ""}">
    <p class="kb-from">${icon(h.kind)}${api.esc(h.urgent ? h.title : h.from)}</p>
    ${h.urgent ? "" : `<h2>${api.esc(h.title)}</h2>`}
    <p class="kb-text">${api.esc(h.text)}</p>
    <div class="kb-choices">${h.choices
      .map(
        (c, i) => `<button class="kb-choice" data-k="pick" data-uid="${h.uid}" data-i="${i}"><b>${api.esc(c.label)}</b>
        <span class="kb-hints">${c.risky ? `<span class="kb-arrow dice">a gamble</span>` : ""}${c.arrows.map(arrow).join("")}</span>
        ${c.notes.length ? `<span class="kb-notes">${c.notes.map((x) => api.esc(x[0].toUpperCase() + x.slice(1))).join(". ")}.</span>` : ""}</button>`,
      )
      .join("")}</div>
    <button class="kb-link" data-k="peek">Look at the map first</button></article>`;
}

function result(h) {
  const luck = h.luck === "win" ? `<p class="kb-luck good">The dice were kind.</p>` : h.luck === "lose" ? `<p class="kb-luck bad">The dice were cruel.</p>` : "";
  return `<article class="kb-page kb-k-${h.kind} answered">
    <p class="kb-from">${icon(h.kind)}${api.esc(h.title)}</p>
    <p class="kb-chose">${api.esc(h.pickedLabel)}</p>${luck}
    <p class="kb-text">${api.esc(h.say)}</p>
    <div class="kb-hints">${deltas(h.d)}</div>
    <button class="kb-btn" data-k="next" data-uid="${h.uid}">${h.urgent ? "Carry on" : "To the map"}</button></article>`;
}

const newsLine = (n) => `<li class="n-${n.kind} ${n.mine ? "mine" : ""}">${n.who ? `<i class="kb-crest" style="background:${color(n.who)}"></i>` : ""}${api.esc(n.text)}</li>`;

/** Between seasons: what the other rulers did, and what the land did. */
function report(t) {
  const meId = api.st().you.id;
  const items = t.news.filter((n) => n.round === t.round - 1 && n.kind !== "season" && n.who !== meId && !(n.mine && n.kind !== "bad" && n.kind !== "good")).slice(-9);
  const fresh = t.news.filter((n) => n.round === t.round && n.mine && n.kind === "bad");
  return `<article class="kb-page kb-report">
    <p class="kb-from">${icon("rumours")}Word reaches your court</p>
    <ul class="kb-news">${[...items, ...fresh].map(newsLine).join("") || `<li class="kb-quiet">A quiet season. Nothing reached your ears.</li>`}</ul>
    <button class="kb-btn" data-k="report">${t.me?.alive ? `Begin season ${t.round}` : "Carry on"}</button></article>`;
}

function exile(t) {
  const st = api.st();
  const me = t.me;
  const thrones = t.rulers.filter((r) => r.alive && r.id !== st.you.id);
  const head = `<p class="kb-from">${icon("crisis")}In exile</p><p class="kb-text">${api.esc(me.fell?.text ?? "You have lost your throne.")}</p>`;
  if (me.whisper) return `<article class="kb-page kb-exile">${head}<p class="kb-quiet">${me.whisper.skip ? "You stay silent this season." : `Your whisper is on its way to ${nameOf(me.whisper.target)}'s court.`}</p></article>`;
  if (!thrones.length) return `<article class="kb-page kb-exile">${head}</article>`;
  return `<article class="kb-page kb-exile">${head}
    <p class="kb-decree-text">An exile still has friends at court. Push one bar of one ruler by ${api.info().kingRules.whisper}. They will not know it was you.</p>
    <div class="kb-whisper">
      <select id="k-w-target" aria-label="Which ruler"><option value="">Which ruler?</option>${thrones.map((r) => `<option value="${r.id}" ${whisper.target === r.id ? "selected" : ""}>${nameOf(r.id)}</option>`).join("")}</select>
      <select id="k-w-meter" aria-label="Which bar">${BARS.map((b) => `<option value="${b.id}" ${whisper.meter === b.id ? "selected" : ""}>${b.name}</option>`).join("")}</select>
      <select id="k-w-dir" aria-label="Which way"><option value="down" ${whisper.up ? "" : "selected"}>down</option><option value="up" ${whisper.up ? "selected" : ""}>up</option></select>
    </div>
    <button class="kb-btn" data-k="whisper" ${whisper.target ? "" : "disabled"}>Whisper</button>
    <button class="kb-link" data-k="silent">Stay silent this season</button></article>`;
}

function ending(t) {
  const st = api.st();
  const meId = st.you.id;
  const rows = t.result.rows;
  const solo = rows.length === 1;
  const won = t.result.winners.includes(meId);
  const mine = rows.find((x) => x.id === meId);
  const g = api.info().kingRules.glory;
  const parts = (x) => [x.seasons ? `${x.seasons} for seasons on the throne` : "", x.alive ? `${g.throne} for keeping it` : "", x.goalMet ? `${g.goal} for the secret goal` : "", x.land ? `${x.land * g.province} for land` : "", x.broke ? `${x.broke * g.broke} for kings broken` : "", x.hero ? `${g.hero} for leading against the crisis` : "", x.averted ? `${g.averted} for the crisis held back` : ""].filter(Boolean).join(", ");
  const title = solo ? (mine.alive ? "You kept your throne" : "Your reign is over") : won ? (t.result.winners.length > 1 ? "You share the crown" : "The crown is yours") : `${t.result.winners.map(nameOf).join(" and ")} ${t.result.winners.length > 1 ? "share the crown" : "takes the crown"}`;
  return `<article class="kb-page kb-end">
    <h2>${title}</h2>
    ${rows
      .map(
        (x) => `<section class="kb-final ${t.result.winners.includes(x.id) ? "top" : ""}">
        <p class="kb-final-head"><i class="kb-crest" style="background:${color(x.id)}"></i><b>${nameOf(x.id)}</b><span>${x.glory} glory</span></p>
        <p>${x.alive ? "Still on the throne." : `Fell in season ${x.fellRound}: ${api.esc(x.fell)}.`}</p>
        <p><em>${api.esc(x.goal.name)}</em>, ${x.goalMet ? "achieved" : "not achieved"}. ${api.esc(x.goal.text)}</p>
        <p class="kb-quiet">${parts(x) || "No glory"}.</p></section>`,
      )
      .join("")}
    ${st.you.mayHost ? `<button class="kb-btn" data-k="lobby">Back to the lobby</button>` : `<p class="kb-quiet">Waiting for the host to go back to the lobby.</p>`}
    <button class="kb-link" data-k="peek">${peek ? "Back to the result" : "Look at the map"}</button></article>`;
}

// ---------------------------------------------------------------- the pull-outs

/** The buttons for whatever one action can be aimed at this ruler, faction or province. */
function actionButtons(t, on, target, ok = () => true) {
  const me = t.me;
  const rules = api.info().kingRules;
  if (!me.alive || t.over) return "";
  const list = rules.actions.filter((a) => on.includes(a.on));
  if (me.turn !== "decree") return list.length ? `<p class="kb-quiet">${me.turn === "done" ? "You have ended your turn." : "You can act here once you have dealt with your event."}</p>` : "";
  return list.map((a) => `<button class="kb-btn ghost kb-act" data-k="act" data-id="${a.id}" data-target="${target}" ${ok(a) === true ? "" : "disabled"}><b>${api.esc(a.name)}</b><small>${a.cost ? api.esc(a.cost) + ". " : ""}${api.esc(ok(a) === true ? a.text : ok(a))}</small></button>`).join("");
}

function sheetHTML(t) {
  if (!sheet) return "";
  const st = api.st();
  const meId = st.you.id;
  const me = t.me;
  const esc = api.esc;
  const rules = api.info().kingRules;
  let title = "";
  let body = "";
  if (sheet === "secret") {
    title = "Your secret";
    body = `<p class="kb-goal"><em>${esc(me.goal.name)}.</em> ${esc(me.goal.text)}</p>
      ${me.traits.map((x) => `<p><b>${esc(x.name)}.</b> ${esc(x.text)}</p>`).join("")}
      <p class="kb-quiet">Nobody else can see this until the game ends.</p>`;
  } else if (sheet === "land") {
    const c = t.crisis;
    title = "The land";
    body = `<section class="kb-land"><p>${icon("crisis")}<b>${esc(c.name)}</b> <span class="kb-quiet">${c.averted ? "held back" : c.done ? "has passed" : `blow ${Math.min(3, c.strikes + 1)} of 3 is coming`}</span></p>
        <div class="kb-track crisis"><s style="left:33.4%"></s><s style="left:66.8%"></s><u style="width:${c.done ? 100 : c.threat}%"></u></div>
        <p class="kb-quiet">${c.done || c.averted ? "It is over." : "It strikes every ruler each time it reaches a mark, and spreads across the map. Land it reaches (hatched red) gives nothing. Events that help push it back."}</p></section>
      ${t.factions
        .map(
          (f) => `<section class="kb-land ${f.broken ? "broken" : ""}"><p>${icon(f.id)}<b>${esc(f.name)}</b> <span class="kb-quiet">${f.broken ? "broken" : f.fav >= 3 ? "your friend" : f.fav > 0 ? "likes you" : f.fav <= -3 ? "your enemy" : f.fav < 0 ? "dislikes you" : ""}</span></p>
          ${f.broken ? "" : `<div class="kb-pips" title="Power ${f.power} of 10">${Array.from({ length: 10 }, (_, i) => `<i class="${i < f.power ? "on" : ""} ${i >= 7 ? "hot" : ""}"></i>`).join("")}</div>`}
          <p class="kb-quiet">${esc(f.blurb)}</p></section>`,
        )
        .join("")}`;
  } else if (sheet === "chronicle") {
    title = "Chronicle";
    body = `<ul class="kb-news">${t.news.slice().reverse().map(newsLine).join("")}</ul>`;
  } else if (sheet === "rules") {
    const g = rules.glory;
    title = "How to play";
    body = `<ol class="kb-rules">
      <li>Each season you are dealt <b>one event</b>. Choose what to do about it. The arrows show which way your bars move, never how far.</li>
      <li>A bar that is <b>empty or full</b> when a season ends costs you the throne.</li>
      <li>Then you may take <b>one action</b>: tap the map to claim land, build a fort or march on a neighbour; tap a ruler or a faction to deal with them.</li>
      <li>Your land feeds your stores: farmland grain, forest timber, gold hills gold. An empty granary hurts.</li>
      <li>You can offer any ruler <b>a deal</b> at any time: grain, timber, gold or soldiers. It does not use your action.</li>
      <li><b>End your turn</b>. The season moves on when everyone has.</li>
      <li>Most <b>glory</b> wins: ${g.season} a season on the throne, ${g.throne} for keeping it, ${g.goal} for your secret goal, ${g.province} for each province, ${g.broke} for each ruler you help bring down.</li></ol>`;
  } else if (sheet === "menu") {
    title = `Room ${esc(st.code)}`;
    body = `<div class="kb-menu-list">
      <button class="kb-btn ghost" data-k="sheet" data-id="rules">How to play</button>
      <button class="kb-btn ghost" data-k="invite">Copy the invitation link</button>
      ${st.you.mayHost && !t.over && st.players.filter((p) => !p.bot).length > 1 ? `<button class="kb-btn ghost" data-k="force">End this season for everyone</button>` : ""}
      ${st.you.mayHost ? `<button class="kb-btn ghost" data-k="lobby">Back to the lobby</button>` : ""}
      <button class="kb-btn ghost" data-k="leave">Leave the game</button></div>`;
  } else if (sheet.startsWith("prov:")) {
    const p = t.map.find((x) => x.id === Number(sheet.slice(5)));
    if (!p) return "";
    const f = p.seat ? t.factions.find((x) => x.id === p.seat) : null;
    const c = rules.cost;
    title = esc(p.name);
    const whose = f ? `Held by ${esc(f.name)}.` : !p.owner ? "Nobody holds it." : p.owner === meId ? `Yours${p.capital ? ", and your capital" : ""}.` : `Held by ${nameOf(p.owner)}${p.capital ? ": their capital" : ""}.`;
    body = `<p>${icon(TERRAIN[p.terrain].ico)} ${TERRAIN[p.terrain].name}: ${TERRAIN[p.terrain].gives}. ${whose}${p.fort ? " It has a fort." : ""}${p.blight ? " The crisis has reached it: it gives nothing for now." : ""}</p>`;
    if (f) body += `<p class="kb-quiet">${esc(f.blurb)} Factions act most on the rulers next door.</p>` + actionButtons(t, ["faction"], f.id, (a) => (a.id === "strike" && me.m.a <= 6 ? "You have no army to send." : true));
    else if (!p.owner) body += actionButtons(t, ["empty"], p.id, () => (!beside(t, meId, p) ? "It does not touch your land." : me.w < c.claim.w ? `You need ${c.claim.w} timber.` : me.m.t <= c.claim.t ? "You need more gold." : true));
    else if (p.owner === meId) body += actionButtons(t, ["own"], p.id, () => (p.fort ? "It already has a fort." : me.w < c.fortify.w ? `You need ${c.fortify.w} timber.` : true));
    else body += actionButtons(t, ["rival"], p.id, () => (p.capital ? "A capital cannot be taken by force." : !beside(t, meId, p) ? "It does not touch your land." : true)) + `<button class="kb-link" data-k="sheet" data-id="ruler:${p.owner}">More about ${nameOf(p.owner)}</button>`;
  } else if (sheet.startsWith("ruler:")) {
    const id = sheet.slice(6);
    const r = t.rulers.find((x) => x.id === id);
    const intel = me.intel.find((x) => x.id === id);
    if (!r) return "";
    title = nameOf(id);
    const stores = (x) => `<p class="kb-quiet">${icon("g")} ${x.g} grain &nbsp; ${icon("w")} ${x.w} timber</p>`;
    body = `<p>${!r.alive ? `Fell in season ${r.fellRound}.` : `${STANDING[r.standing]}. ${r.land} ${r.land === 1 ? "province" : "provinces"}.`} ${r.pact ? "You have a pact." : ""} ${player(id)?.bot ? "Played by the computer." : ""}</p>
      ${r.m && r.alive ? `<div class="kb-mini">${BARS.map((b) => bar(b, r.m[b.id], true)).join("")}</div>${id === meId ? "" : stores(r)}` : intel && r.alive ? `<p class="kb-quiet">Your spy's report from season ${intel.round}:</p><div class="kb-mini">${BARS.map((b) => bar(b, intel.m[b.id], true)).join("")}</div>${stores(intel)}` : r.alive && id !== meId ? `<p class="kb-quiet">You cannot see their bars. A pact or a spy would show them.</p>` : ""}
      ${intel ? `<p>Their secret goal is <em>${esc(intel.goals[0])}</em> or <em>${esc(intel.goals[1])}</em>.</p>` : ""}`;
    if (r.alive && id !== meId && me.alive && !t.over) {
      const near = me.neighbours.includes(id);
      body += `<button class="kb-btn" data-k="sheet" data-id="deal:${id}">Offer a deal</button>` + actionButtons(t, ["ruler", "neighbour"], id, (a) => (a.id === "raid" && !near ? "Your land does not touch theirs." : a.id === "pact" && r.pact ? "You already have a pact." : true));
    }
  } else if (sheet.startsWith("deal:") && deal) {
    const id = sheet.slice(5);
    const have = { g: me.g, w: me.w, t: me.m.t - 1, a: me.m.a - 1 };
    title = `A deal with ${nameOf(id)}`;
    const side = (key, label) => `<p class="kb-deal-side">${label}</p>${GOODS.map((g) => `<div class="kb-step">${icon(g.id)}<span>${g.name}</span><button data-k="step" data-side="${key}" data-good="${g.id}" data-by="-5" ${deal[key][g.id] ? "" : "disabled"} aria-label="Less ${g.name}">−</button><b>${deal[key][g.id]}</b><button data-k="step" data-side="${key}" data-good="${g.id}" data-by="5" ${key === "give" && deal.give[g.id] + 5 > have[g.id] ? "disabled" : ""} aria-label="More ${g.name}">+</button></div>`).join("")}`;
    const nothing = GOODS.every((g) => !deal.give[g.id] && !deal.want[g.id]);
    body = `${side("give", `You give <span class="kb-quiet">(you have ${me.g} grain, ${me.w} timber, ${me.m.t} gold, ${me.m.a} soldiers)</span>`)}
      ${side("want", "You get")}
      ${deal.give.a || deal.want.a ? `<label class="kb-check"><input type="checkbox" data-k="loan" ${deal.loan ? "checked" : ""}/> The soldiers are a loan, due home in ${rules.loanSeasons} seasons. Whoever holds them can choose to keep them.</label>` : ""}
      <button class="kb-btn" data-k="offer" data-to="${id}" ${nothing ? "disabled" : ""}>Send the offer</button>
      <p class="kb-quiet">They can accept at once. A deal does not use your action.</p>`;
  }
  return `<div class="kb-veil" data-k="close"><aside class="kb-page kb-sheet" role="dialog" aria-label="${title}"><button class="kb-x" data-k="close" aria-label="Close">×</button><h2>${title}</h2>${body}</aside></div>`;
}

// ---------------------------------------------------------------- everything that changes

function update() {
  const st = api.st();
  const t = K();
  const me = t.me;
  const meId = st.you.id;
  if (!me) return;
  if (whisper.target && !t.rulers.some((r) => r.alive && r.id === whisper.target)) whisper.target = "";

  // Say so when another ruler ends their turn.
  for (const r of t.rulers) {
    if (r.done && wasDone[r.id] === false && r.id !== meId && r.alive && !t.over) api.toast(`${player(r.id)?.name ?? "A ruler"} has ended their turn.`, 2500);
    wasDone[r.id] = r.done;
  }

  setHTML("kb-season", t.over ? "The age is over" : `Season ${t.round} of ${t.rounds}`);
  const l = me.ledger;
  const store = (id, have, change, word) => `<span class="kb-store ${have <= 6 && change < 0 ? "low" : ""}" title="${word}">${icon(id)}<b>${have}</b> ${word} <small>${signed(change)} a season</small></span>`;
  setHTML(
    "kb-bars",
    me.alive || t.over
      ? `<div class="kb-bars">${BARS.map((b) => bar(b, me.m[b.id])).join("")}</div>
         <div class="kb-stores">${store("g", me.g, l.grain, "grain")}${store("w", me.w, l.timber, "timber")}<span class="kb-store">${icon("t")}<small>${signed(l.gold)} gold a season from your hills</small></span></div>`
      : "",
  );

  // ---- the other crowns, as small shields
  setHTML(
    "kb-rivals",
    t.rulers.length > 1
      ? `<div class="kb-rivals">${t.rulers
          .map((r) => {
            const p = player(r.id);
            const state = !r.alive ? "fallen" : r.standing;
            const mark = !r.alive ? "✝" : t.over ? "" : r.done ? "✓" : "";
            return `<button class="kb-rival ${state} ${r.id === meId ? "me" : ""} ${r.done && r.alive ? "done" : ""}" data-k="sheet" data-id="ruler:${r.id}" title="${STANDING[state]}${r.done ? ", turn ended" : ""}"><i class="kb-crest" style="background:${color(r.id)}"></i><span>${r.id === meId ? "You" : api.esc(p?.name ?? "")}</span>${r.pact ? `<em>pact</em>` : ""}<b>${mark}</b></button>`;
          })
          .join("")}</div>`
      : "",
  );

  // ---- the table: a card when one needs facing, otherwise the map
  const unread = me.hand.find((h) => h.picked !== null && !acked.has(h.uid) && !h.auto);
  const open = me.hand.find((h) => h.picked === null && h.urgent) ?? me.hand.find((h) => h.picked === null);
  let key;
  let table;
  if (t.over && !peek) (key = "over"), (table = t.result ? ending(t) : "");
  else if (t.round > seenRound && t.round > 1 && !t.over) (key = "report"), (table = report(t));
  else if (!me.alive && !t.over && !peek) (key = "exile" + !!me.whisper), (table = exile(t) + `<button class="kb-link light" data-k="peek">Look at the map</button>`);
  else if (unread && !peek && !t.over) (key = "r" + unread.uid), (table = result(unread));
  else if (open && me.alive && !peek && !t.over) (key = "c" + open.uid), (table = page(open));
  else {
    if (!(unread || open || !me.alive || t.over)) peek = false; // nothing is waiting, so there is nothing to go back to
    key = "map";
    table = mapTable(t) + (peek && (t.over || !me.alive) ? `<button class="kb-btn" data-k="peek">Back</button>` : "");
  }
  const changed = setHTML("kb-table", table);
  if (changed && key !== el("kb-table").dataset.key) {
    el("kb-table").dataset.key = key;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---- deals on the table: theirs to answer, and mine waiting
  setHTML(
    "kb-offers",
    t.offers
      .map((o) =>
        o.to === meId
          ? `<div class="kb-offer"><p><i class="kb-crest" style="background:${color(o.from)}"></i><b>${nameOf(o.from)}</b> offers you a deal</p>
             <p class="kb-offer-what">You get <b>${packText(o.give, o.loan)}</b>${GOODS.some((g) => o.want[g.id]) ? `<br>You give <b>${packText(o.want, o.loan)}</b>` : ""}</p>
             <div class="kb-two"><button class="kb-btn" data-k="accept" data-id="${o.id}">Accept</button><button class="kb-btn ghost" data-k="decline" data-id="${o.id}">Refuse</button></div></div>`
          : `<div class="kb-offer mine"><p>Your offer to <b>${nameOf(o.to)}</b> is waiting: ${packText(o.give, o.loan)} for ${packText(o.want, o.loan)}.</p><button class="kb-link" data-k="decline" data-id="${o.id}">Take it back</button></div>`,
      )
      .join(""),
  );

  // The land seal glows when a blow from the crisis is close or a faction is near full power.
  el("kb-land-seal")?.classList.toggle("hot", !t.over && ((!t.crisis.done && t.crisis.threat % 33.4 > 25) || t.factions.some((f) => !f.broken && f.power >= 8)));

  if (setHTML("kb-sheet", sheetHTML(t)) && sheet) el("kb-sheet").querySelector(".kb-x")?.focus();
  tickKing();
}

/** Called several times a second: the season's clock. */
export function tickKing() {
  if (!built || !api || !api.st().king) return;
  const t = K();
  const node = el("kb-clock");
  if (!node) return;
  let text = "";
  if (!t.over && t.deadline) {
    const left = Math.max(0, Math.ceil((t.deadline - api.now()) / 1000));
    text = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
    node.classList.toggle("low", left <= 10);
  }
  if (node.textContent !== text) node.textContent = text;
}
