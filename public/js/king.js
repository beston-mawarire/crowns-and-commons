// Kingbreaker, browser side. It has the screen to itself: four bars, the other crowns, and
// the cards in your hand. Everything else (your secret, the land, the chronicle, the rules)
// is one tap away and off the table until asked for.
//
// The server decides everything. This file only chooses what to put on the table next.

let api = null; // helpers lent by app.js
let built = false;
let wired = false;
let acked = new Set(); // cards whose result the ruler has already read
let seenRound = 0; // the last season whose report has been read
let openUid = null; // the card picked up from the hand
let decreeing = false; // the decree chooser is on the table
let decree = { kind: "", target: "" };
let whisper = { target: "", meter: "p", up: false };
let sheet = null; // which pull-out is open: "secret", "land", "chronicle", "rules", "menu", or "ruler:<id>"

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
const barName = (id) => BARS.find((b) => b.id === id)?.name ?? id;
const signed = (n) => (n > 0 ? "+" : "−") + Math.abs(n);
const STANDING = { steady: "Steady", shaky: "Shaky", brink: "On the brink", fallen: "Fallen" };

// Small line drawings: one for each bar, each kind of card, and each faction.
const PATHS = {
  t: "M12 5a7 3 0 1 0 0 6 7 3 0 0 0 0-6zM5 8v4c0 1.7 3 3 7 3s7-1.3 7-3V8M5 12v4c0 1.7 3 3 7 3s7-1.3 7-3v-4",
  a: "M4 20l4-4M6 14l4 4M8 16L19 5l1.5-2.5L18 4 7 15",
  p: "M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 20c0-4 2.5-6 6-6s6 2 6 6M16 6a2.5 2.5 0 1 0 0 5M17 14c2.5.3 4 2.3 4 5.5",
  n: "M6 21V9L5 8V4h3v2h2V4h4v2h2V4h3v4l-1 1v12zM10 21v-5a2 2 0 0 1 4 0v5",
  court: "M4 17h16M4 17L3 8l5 4 4-7 4 7 5-4-1 9M5 20.5h14",
  trait: "M12 3l3 6 6 3-6 3-3 6-3-6-6-3 6-3z",
  crisis: "M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9",
  merchants: "M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a2.5 2.5 0 0 0 5 0zM19 8l-2.5 6a2.5 2.5 0 0 0 5 0z",
  temple: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2",
  bandits: "M5 4l14 16M19 4L5 20M4 8l4-4M20 8l-4-4",
  cult: "M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
  mages: "M12 3l2.5 6.5L21 10l-5 4.5L17.5 21 12 17.5 6.5 21 8 14.5 3 10l6.5-.5z",
  cities: "M3 21h18M5 21V10l4-3v14M9 21V5l6-2v18M15 21V9l4 2v10",
  gift: "M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-2-4-6-3-4 0M12 7c2-4 6-3 4 0",
  pact: "M9 8a5 5 0 1 0 0 10A5 5 0 0 0 9 8zM15 6a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  raid: "M5 4l14 16M19 4L5 20M4 8l4-4M20 8l-4-4",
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
  openUid = null;
  decreeing = false;
  sheet = null;
  decree = { kind: "", target: "" };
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
      <div id="kb-sheet"></div>
    </div>`;

  if (wired) return;
  wired = true;
  // One listener for everything that is redrawn.
  el("kingboard").addEventListener("click", (e) => {
    const b = e.target.closest("[data-k]");
    if (!b || b.disabled || !built || !api?.st().king) return;
    const t = K();
    switch (b.dataset.k) {
      case "take":
        openUid = Number(b.dataset.uid);
        return update();
      case "back":
        openUid = null;
        decreeing = false;
        return update();
      case "pick":
        return api.send({ type: "k.pick", uid: Number(b.dataset.uid), choice: Number(b.dataset.i) });
      case "next":
        acked.add(Number(b.dataset.uid));
        openUid = null;
        return update();
      case "todecree":
        acked.add(Number(b.dataset.uid));
        decreeing = true;
        return update();
      case "endseason":
        if (b.dataset.uid) acked.add(Number(b.dataset.uid));
        return api.send({ type: "k.decree", kind: "none" });
      case "report":
        seenRound = t.round;
        return update();
      case "kind":
        decree = { kind: b.dataset.id, target: "" };
        return update();
      case "issue":
        if (!decree.kind || !decree.target) return;
        return api.send({ type: "k.decree", kind: decree.kind, target: decree.target });
      case "whisper":
        if (!whisper.target) return;
        return api.send({ type: "k.whisper", ...whisper });
      case "silent":
        return api.send({ type: "k.whisper", skip: true });
      case "sheet":
        sheet = b.dataset.id;
        return update();
      case "close":
        if (e.target.closest(".kb-sheet") && !e.target.closest(".kb-x")) return; // a tap on the sheet itself is not a tap outside it
        sheet = null;
        return update();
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
    if (id === "k-target") decree.target = e.target.value;
    else if (id === "k-w-target") whisper.target = e.target.value;
    else if (id === "k-w-meter") whisper.meter = e.target.value;
    else if (id === "k-w-dir") whisper.up = e.target.value === "up";
    else return;
    update();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !built) return;
    if (sheet) sheet = null;
    else if (openUid !== null) openUid = null;
    else return;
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

const arrow = (h) => `<span class="kb-arrow kb-${h.k}">${icon(h.k)}${barName(h.k)} ${h.dir === "up" ? "▲" : h.dir === "down" ? "▼" : "?"}</span>`;
const deltas = (d) =>
  Object.entries(d ?? {})
    .filter(([, v]) => v)
    .map(([k, v]) => `<span class="kb-arrow big kb-${k}">${icon(k)}${barName(k)} ${signed(v)}</span>`)
    .join("") || `<span class="kb-quiet">Nothing changes.</span>`;

/** A card lying in the hand: a drawing, a few words, and where it comes from. */
function face(h, i, n) {
  return `<button class="kb-face kb-k-${h.kind}" data-k="take" data-uid="${h.uid}" style="--i:${i - (n - 1) / 2}">
    <span class="kb-face-from">${api.esc(h.from)}</span>${icon(h.kind, "kb-sigil")}<span class="kb-face-title">${api.esc(h.title)}</span></button>`;
}

/** A card picked up: the whole problem, and its answers. */
function page(h, canGoBack) {
  return `<article class="kb-page kb-k-${h.kind} ${h.urgent ? "urgent" : ""}">
    <p class="kb-from">${icon(h.kind)}${api.esc(h.urgent ? h.title : h.from)}</p>
    ${h.urgent ? "" : `<h2>${api.esc(h.title)}</h2>`}
    <p class="kb-text">${api.esc(h.text)}</p>
    <div class="kb-choices">${h.choices
      .map(
        (c, i) => `<button class="kb-choice" data-k="pick" data-uid="${h.uid}" data-i="${i}"><b>${api.esc(c.label)}</b>
        <span class="kb-hints">${c.risky ? `<span class="kb-arrow dice">a gamble</span>` : ""}${c.arrows.map(arrow).join("")}</span>
        ${c.notes.length ? `<span class="kb-notes">${c.notes.map(api.esc).join(". ")}.</span>` : ""}</button>`,
      )
      .join("")}</div>
    ${canGoBack ? `<button class="kb-link" data-k="back">Back to your hand</button>` : ""}</article>`;
}

function result(h, isPlay) {
  const luck = h.luck === "win" ? `<p class="kb-luck good">The dice were kind.</p>` : h.luck === "lose" ? `<p class="kb-luck bad">The dice were cruel.</p>` : "";
  return `<article class="kb-page kb-k-${h.kind} answered">
    <p class="kb-from">${icon(h.kind)}${api.esc(h.title)}</p>
    <p class="kb-chose">${api.esc(h.pickedLabel)}</p>${luck}
    <p class="kb-text">${api.esc(h.say)}</p>
    <div class="kb-hints">${deltas(h.d)}</div>
    ${
      isPlay
        ? `<div class="kb-two"><button class="kb-btn" data-k="endseason" data-uid="${h.uid}">End my season</button><button class="kb-btn ghost" data-k="todecree" data-uid="${h.uid}">Make a decree first</button></div>`
        : `<button class="kb-btn" data-k="next" data-uid="${h.uid}">Carry on</button>`
    }</article>`;
}

const newsLine = (n) => `<li class="n-${n.kind} ${n.mine ? "mine" : ""}">${n.who ? `<i class="kb-crest" style="background:${color(n.who)}"></i>` : ""}${api.esc(n.text)}</li>`;

/** Between seasons: what the other rulers did, and what the land did. */
function report(t) {
  const meId = api.st().you.id;
  const items = t.news.filter((n) => n.round === t.round - 1 && n.kind !== "season" && n.who !== meId && !(n.mine && n.kind !== "bad" && n.kind !== "good")).slice(-9);
  return `<article class="kb-page kb-report">
    <p class="kb-from">${icon("rumours")}Word reaches your court</p>
    <ul class="kb-news">${items.map(newsLine).join("") || `<li class="kb-quiet">A quiet season. Nothing reached your ears.</li>`}</ul>
    <button class="kb-btn" data-k="report">${t.me?.alive ? `Begin season ${t.round}` : "Carry on"}</button></article>`;
}

const DECREE_ICON = { gift: "gift", pact: "pact", raid: "raid", rumours: "rumours", spy: "trait", court: "temple", strike: "a" };

function decreePage(t) {
  const st = api.st();
  const rules = api.info().kingRules;
  const others = t.rulers.filter((r) => r.alive && r.id !== st.you.id);
  const def = rules.decrees.find((d) => d.id === decree.kind);
  const cost = (code) => (code ? code.replace(/^T/, "Treasury ").replace(/^A/, "Army ").replace("-", "−") : "free");
  const usable = (d) => d.needs === "faction" || others.length > 0;
  let form = `<p class="kb-quiet">One decree a season. Choose one, or end your season without.</p>`;
  if (def) {
    const options =
      def.needs === "faction"
        ? t.factions.map((f) => `<option value="${f.id}" ${decree.target === f.id ? "selected" : ""}>${api.esc(f.name)}</option>`)
        : others.filter((r) => !(def.id === "pact" && r.pact)).map((r) => `<option value="${r.id}" ${decree.target === r.id ? "selected" : ""}>${nameOf(r.id)}</option>`);
    form = `<p class="kb-decree-text">${api.esc(def.text)}</p>
      <select id="k-target" aria-label="For whom"><option value="">${def.needs === "faction" ? "Which faction?" : "Which ruler?"}</option>${options.join("")}</select>
      <button class="kb-btn" data-k="issue" ${decree.target ? "" : "disabled"}>${api.esc(def.name)}, ${cost(def.cost)}</button>`;
  }
  return `<article class="kb-page kb-decree">
    <p class="kb-from">${icon("court")}Your decree</p>
    <div class="kb-kinds">${rules.decrees
      .map((d) => `<button class="kb-kind" data-k="kind" data-id="${d.id}" aria-pressed="${decree.kind === d.id}" ${usable(d) ? "" : "disabled"}>${icon(DECREE_ICON[d.id])}<b>${api.esc(d.name)}</b><small>${cost(d.cost)}</small></button>`)
      .join("")}</div>
    ${form}
    <button class="kb-link" data-k="endseason">End my season without a decree</button></article>`;
}

function waiting(t) {
  const st = api.st();
  const slow = t.rulers.filter((r) => !r.done && !player(r.id)?.bot && player(r.id)?.connected && r.id !== st.you.id);
  return `<article class="kb-page kb-wait"><p class="kb-text">${slow.length ? `Waiting for ${slow.map((r) => nameOf(r.id)).join(" and ")}.` : "The season is ending."}</p></article>`;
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
  const parts = (x) => [x.seasons ? `${x.seasons} for seasons on the throne` : "", x.alive ? `${g.throne} for keeping it` : "", x.goalMet ? `${g.goal} for the secret goal` : "", x.broke ? `${x.broke * g.broke} for kings broken` : "", x.hero ? `${g.hero} for leading against the crisis` : "", x.averted ? `${g.averted} for the crisis held back` : ""].filter(Boolean).join(", ");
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
    ${st.you.mayHost ? `<button class="kb-btn" data-k="lobby">Back to the lobby</button>` : `<p class="kb-quiet">Waiting for the host to go back to the lobby.</p>`}</article>`;
}

// ---------------------------------------------------------------- the pull-outs

function sheetHTML(t) {
  if (!sheet) return "";
  const st = api.st();
  const me = t.me;
  const esc = api.esc;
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
        <p class="kb-quiet">${c.done || c.averted ? "It is over." : "It strikes every ruler each time it reaches a mark. Cards that help push it back."}</p></section>
      ${t.factions
        .map(
          (f) => `<section class="kb-land"><p>${icon(f.id)}<b>${esc(f.name)}</b> <span class="kb-quiet">${f.fav >= 3 ? "your friend" : f.fav > 0 ? "likes you" : f.fav <= -3 ? "your enemy" : f.fav < 0 ? "dislikes you" : ""}</span></p>
          <div class="kb-pips" title="Power ${f.power} of 10">${Array.from({ length: 10 }, (_, i) => `<i class="${i < f.power ? "on" : ""} ${i >= 7 ? "hot" : ""}"></i>`).join("")}</div>
          <p class="kb-quiet">${esc(f.blurb)}</p></section>`,
        )
        .join("")}`;
  } else if (sheet === "chronicle") {
    title = "Chronicle";
    body = `<ul class="kb-news">${t.news.slice().reverse().map(newsLine).join("")}</ul>`;
  } else if (sheet === "rules") {
    const g = api.info().kingRules.glory;
    title = "How to play";
    body = `<ol class="kb-rules">
      <li>You hold four cards. Each season, <b>play one</b>: pick it up and choose an answer.</li>
      <li>Answers move your four bars. The arrows show which way, never how far.</li>
      <li>A bar that is <b>empty or full</b> when a season ends costs you the throne.</li>
      <li>Treasury and Army creep up every season by themselves.</li>
      <li>After your card you may make one <b>decree</b>. What you send another ruler lands on top of their hand next season, and they must answer it.</li>
      <li>The factions and the crisis move whether you watch them or not.</li>
      <li>Most <b>glory</b> wins: ${g.season} a season on the throne, ${g.throne} for keeping it, ${g.goal} for your secret goal, ${g.broke} for each ruler you help bring down.</li></ol>`;
  } else if (sheet === "menu") {
    title = `Room ${esc(st.code)}`;
    body = `<div class="kb-menu-list">
      <button class="kb-btn ghost" data-k="sheet" data-id="rules">How to play</button>
      <button class="kb-btn ghost" data-k="invite">Copy the invitation link</button>
      ${st.you.mayHost && !t.over && st.players.filter((p) => !p.bot).length > 1 ? `<button class="kb-btn ghost" data-k="force">End this season for everyone</button>` : ""}
      ${st.you.mayHost ? `<button class="kb-btn ghost" data-k="lobby">Back to the lobby</button>` : ""}
      <button class="kb-btn ghost" data-k="leave">Leave the game</button></div>`;
  } else if (sheet.startsWith("ruler:")) {
    const id = sheet.slice(6);
    const r = t.rulers.find((x) => x.id === id);
    const intel = me.intel.find((x) => x.id === id);
    if (!r) return "";
    title = nameOf(id);
    body = `<p>${!r.alive ? `Fell in season ${r.fellRound}.` : `${STANDING[r.standing]}.`} ${r.pact ? "You have a pact." : ""} ${player(id)?.bot ? "Played by the computer." : ""}</p>
      ${r.m && r.alive ? `<div class="kb-mini">${BARS.map((b) => bar(b, r.m[b.id], true)).join("")}</div>` : intel && r.alive ? `<p class="kb-quiet">Your spy's report from season ${intel.round}:</p><div class="kb-mini">${BARS.map((b) => bar(b, intel.m[b.id], true)).join("")}</div>` : r.alive && id !== st.you.id ? `<p class="kb-quiet">You cannot see their bars. A pact or a spy would show them.</p>` : ""}
      ${intel ? `<p>Their secret goal is <em>${esc(intel.goals[0])}</em> or <em>${esc(intel.goals[1])}</em>.</p>` : ""}`;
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
  // Choices that no longer make sense are dropped.
  if (decree.target && !t.rulers.some((r) => r.alive && r.id === decree.target) && !t.factions.some((f) => f.id === decree.target)) decree.target = "";
  if (whisper.target && !t.rulers.some((r) => r.alive && r.id === whisper.target)) whisper.target = "";
  if (me.turn !== "decree") {
    decreeing = false;
    decree = { kind: "", target: "" };
  }
  if (openUid !== null && !me.hand.some((h) => h.uid === openUid && h.picked === null)) openUid = null;

  setHTML("kb-season", t.over ? "The age is over" : `Season ${t.round} of ${t.rounds}`);
  setHTML("kb-bars", me.alive || t.over ? `<div class="kb-bars">${BARS.map((b) => bar(b, me.m[b.id])).join("")}</div>` : "");

  // ---- the other crowns, as small shields
  setHTML(
    "kb-rivals",
    t.rulers.length > 1
      ? `<div class="kb-rivals">${t.rulers
          .map((r) => {
            const p = player(r.id);
            const state = !r.alive ? "fallen" : r.standing;
            const mark = !r.alive ? "✝" : t.over ? "" : r.done ? "✓" : "";
            return `<button class="kb-rival ${state} ${r.id === meId ? "me" : ""}" data-k="sheet" data-id="ruler:${r.id}" title="${STANDING[state]}"><i class="kb-crest" style="background:${color(r.id)}"></i><span>${r.id === meId ? "You" : api.esc(p?.name ?? "")}</span>${r.pact ? `<em>pact</em>` : ""}<b>${mark}</b></button>`;
          })
          .join("")}</div>`
      : "",
  );

  // ---- the table: one thing at a time
  const unread = me.hand.find((h) => h.picked !== null && !acked.has(h.uid) && !h.auto);
  const urgent = me.hand.find((h) => h.urgent && h.picked === null);
  const opened = me.hand.find((h) => h.uid === openUid);
  const inHand = me.hand.filter((h) => !h.urgent && h.picked === null);
  let key;
  let table;
  if (t.over) (key = "over"), (table = t.result ? ending(t) : "");
  else if (t.round > seenRound && t.round > 1) (key = "report"), (table = report(t));
  else if (!me.alive) (key = "exile" + !!me.whisper), (table = exile(t));
  else if (unread) (key = "r" + unread.uid), (table = result(unread, !unread.urgent));
  else if (urgent) (key = "u" + urgent.uid), (table = page(urgent, false));
  else if (me.turn === "card" && opened) (key = "c" + opened.uid), (table = page(opened, true));
  else if (me.turn === "card") (key = "hand"), (table = `<p class="kb-prompt">Play one card</p><div class="kb-hand">${inHand.map((h, i) => face(h, i, inHand.length)).join("")}</div>`);
  else if (me.turn === "decree") (key = "decree"), (table = decreePage(t));
  else (key = "wait"), (table = waiting(t));
  const changed = setHTML("kb-table", table);
  if (changed && key !== el("kb-table").dataset.key) {
    el("kb-table").dataset.key = key;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // The land seal glows when a blow from the crisis is close or a faction is near full power.
  el("kb-land-seal")?.classList.toggle("hot", !t.over && ((!t.crisis.done && t.crisis.threat % 33.4 > 25) || t.factions.some((f) => f.power >= 8)));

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
