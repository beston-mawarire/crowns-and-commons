// Kingbreaker, browser side. The page skeleton is built once when the game starts; after
// that only the parts that change are redrawn, so a tap is never lost to a redraw.
//
// The server decides everything. This file only chooses what to put in front of the ruler
// next: last season's news, the result of the card just answered, the next card, the decree.

let api = null; // helpers lent by app.js
let built = false;
let wired = false;
let acked = new Set(); // cards whose result the ruler has already read
let seenRound = 0; // the last season whose report has been read
let decree = { kind: "", target: "" }; // the decree being put together
let whisper = { target: "", meter: "p", up: false };
let stageKey = ""; // what is on the stage, to notice when it changes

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
const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "±") + Math.abs(n);
const STANDING = { steady: "steady", shaky: "shaky", brink: "on the brink", fallen: "fallen" };

/** Only touch the page when something has changed. */
const drawn = {};
function setHTML(id, html) {
  const node = el(id);
  if (!node || (drawn[id] === html && node.dataset.drawn)) return;
  drawn[id] = html;
  node.dataset.drawn = "1";
  node.innerHTML = html;
}

export function leaveKing() {
  built = false;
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
  decree = { kind: "", target: "" };
  whisper = { target: "", meter: "p", up: false };
  for (const k of Object.keys(drawn)) delete drawn[k];
  const g = api.info().kingRules.glory;

  el("left").innerHTML = `<h3>The crowns</h3><div id="k-rulers"></div>
    <h3>The land</h3><div id="k-crisis"></div><div id="k-factions"></div>`;

  el("kingboard").innerHTML = `
    <div id="k-bars"></div>
    <div id="k-stage"></div>
    <div id="k-season"></div>
    <div id="k-result"></div>`;

  el("right").innerHTML = `
    <section class="t-card k-secret"><h3>Your secret</h3><div id="k-secret"></div></section>
    <div id="k-intel"></div>
    <section class="t-card c-news"><h3>Chronicle <span class="muted">(newest first)</span></h3><ol id="k-news" class="t-scroll tall"></ol></section>
    <div id="k-host"></div>
    <section class="t-card"><h3>How it works</h3>
      <ul class="t-how">
        <li>Each season you answer a few <b>cards</b>. Every answer moves your four bars. The arrows show which way, never how far.</li>
        <li>If a bar is <b>empty or full</b> when a season ends, you lose your throne. Keep them away from both ends.</li>
        <li>Taxes and recruits come in every season by themselves, so Treasury and Army creep up.</li>
        <li>Then one <b>decree</b>. What you send another ruler lands in their hand next season as a card.</li>
        <li>The <b>factions</b> and the <b>crisis</b> move whether you watch them or not.</li>
        <li><b>Glory</b> wins: ${g.season} for each season on the throne, ${g.throne} for still being there at the end, ${g.goal} for your secret goal, ${g.broke} for each ruler you help bring down, ${g.hero} for doing the most against the crisis.</li>
      </ul></section>`;

  if (wired) return;
  wired = true;
  // One listener for everything that is redrawn.
  el("game").addEventListener("click", (e) => {
    const b = e.target.closest("[data-k]");
    if (!b || b.disabled || !built || !api?.st().king) return;
    const t = K();
    switch (b.dataset.k) {
      case "pick":
        return api.send({ type: "k.pick", uid: Number(b.dataset.uid), choice: Number(b.dataset.i) });
      case "next":
        acked.add(Number(b.dataset.uid));
        return update();
      case "report":
        seenRound = t.round;
        return update();
      case "kind":
        decree = { kind: b.dataset.id, target: "" };
        return update();
      case "issue":
        if (!decree.kind) return;
        if (!decree.target) return api.toast("Choose who it is for.");
        return api.send({ type: "k.decree", kind: decree.kind, target: decree.target });
      case "nodecree":
        return api.send({ type: "k.decree", kind: "none" });
      case "whisper":
        if (!whisper.target) return api.toast("Choose a ruler.");
        return api.send({ type: "k.whisper", ...whisper });
      case "silent":
        return api.send({ type: "k.whisper", skip: true });
      case "force":
        return confirm("End this season now for everyone? Cards nobody has answered will be decided by their councils.") && api.send({ type: "k.force" });
      case "lobby":
        return api.send({ type: "newGame" });
    }
  });
  el("game").addEventListener("change", (e) => {
    if (!built) return;
    const id = e.target.id;
    if (id === "k-target") decree.target = e.target.value;
    else if (id === "k-w-target") whisper.target = e.target.value;
    else if (id === "k-w-meter") whisper.meter = e.target.value;
    else if (id === "k-w-dir") whisper.up = e.target.value === "up";
    else return;
    update();
  });
}

// ---------------------------------------------------------------- pieces

/** One bar: hatched at both ends where it gets dangerous. */
function bar(b, value, small = false) {
  const r = api.info().kingRules;
  const edge = Math.min(value, 100 - value);
  const state = edge <= r.brink ? "brink" : edge <= r.shaky ? "shaky" : "";
  return `<div class="k-bar k-${b.id} ${state} ${small ? "small" : ""}"><div class="k-bar-top"><span>${b.name}</span><b class="num">${value}</b></div>
    <div class="k-track"><i class="lo"></i><i class="hi"></i><u style="width:${value}%"></u></div>
    ${small ? "" : `<div class="k-bar-note">${state === "brink" ? (value < 50 ? "almost gone!" : "almost too much!") : state === "shaky" ? (value < 50 ? "running low" : "getting too high") : "&nbsp;"}</div>`}</div>`;
}

const arrow = (h) => `<span class="k-arrow ${h.dir === "?" ? "q" : h.dir}">${barName(h.k)} ${h.dir === "up" ? "▲" : h.dir === "down" ? "▼" : "?"}</span>`;
const deltas = (d) =>
  Object.entries(d ?? {})
    .filter(([, v]) => v)
    .map(([k, v]) => `<span class="k-arrow ${v > 0 ? "up" : "down"}">${barName(k)} ${signed(v)}</span>`)
    .join("") || `<span class="muted small">Nothing changes.</span>`;

function openCard(h) {
  return `<article class="k-card k-kind-${h.kind}"><p class="k-from">${api.esc(h.title)}</p><p class="k-text">${api.esc(h.text)}</p>
    <div class="k-choices">${h.choices
      .map(
        (c, i) => `<button class="k-choice" data-k="pick" data-uid="${h.uid}" data-i="${i}"><b>${api.esc(c.label)}</b>
        <span class="k-hints">${c.risky ? `<span class="k-arrow dice">a gamble</span>` : ""}${c.arrows.map(arrow).join("")}</span>
        ${c.notes.length ? `<span class="k-notes">${c.notes.map(api.esc).join(" · ")}</span>` : ""}</button>`,
      )
      .join("")}</div></article>`;
}

function resultCard(h, last) {
  const luck = h.luck === "win" ? `<p class="k-luck good">The dice were kind.</p>` : h.luck === "lose" ? `<p class="k-luck bad">The dice were not kind.</p>` : "";
  return `<article class="k-card k-kind-${h.kind} answered"><p class="k-from">${api.esc(h.title)}</p><p class="k-chose">You chose: <b>${api.esc(h.pickedLabel)}</b></p>
    ${luck}<p class="k-text">${api.esc(h.say)}</p><div class="k-hints big">${deltas(h.d)}</div>
    <button class="btn big wide" data-k="next" data-uid="${h.uid}">${last ? "On to your decree" : "Next card"}</button></article>`;
}

function reportCard(t) {
  const items = t.news.filter((n) => n.round === t.round - 1 && n.kind !== "season");
  const tail = items.slice(-12);
  return `<article class="k-card k-report"><p class="k-from">Season ${t.round} of ${t.rounds}</p><p class="k-text">While you ruled, the land moved on.</p>
    <ul class="k-list">${tail.map((n) => `<li class="n-${n.kind} ${n.mine ? "private" : ""}">${api.esc(n.text)}</li>`).join("") || `<li class="muted">A quiet season. Nothing reached your ears.</li>`}</ul>
    <button class="btn big wide" data-k="report">${t.me?.alive ? "Hold court" : "Carry on"}</button></article>`;
}

function decreeCard(t) {
  const st = api.st();
  const rules = api.info().kingRules;
  const others = t.rulers.filter((r) => r.alive && r.id !== st.you.id);
  const def = rules.decrees.find((d) => d.id === decree.kind);
  const cost = (code) => code.replace(/^T/, "Treasury ").replace(/^A/, "Army ").replace("-", "−");
  const usable = (d) => d.needs === "faction" || others.length > 0;
  let form = "";
  if (def) {
    const options =
      def.needs === "faction"
        ? t.factions.map((f) => `<option value="${f.id}" ${decree.target === f.id ? "selected" : ""}>${api.esc(f.name)}</option>`)
        : others.filter((r) => !(def.id === "pact" && r.pact)).map((r) => `<option value="${r.id}" ${decree.target === r.id ? "selected" : ""}>${nameOf(r.id)}</option>`);
    form = `<div class="k-decree-form"><p>${api.esc(def.text)}</p>
      <div class="field"><select id="k-target" aria-label="For whom"><option value="">${def.needs === "faction" ? "Which faction?" : "Which ruler?"}</option>${options.join("")}</select></div>
      <button class="btn big wide" data-k="issue" ${decree.target ? "" : "disabled"}>${api.esc(def.name)}${def.cost ? ` <small>(${cost(def.cost)})</small>` : ""}</button></div>`;
  }
  return `<article class="k-card k-decree"><p class="k-from">Your decree</p><p class="k-text">Your cards are dealt with. You may make one decree this season, or none.</p>
    <div class="k-kinds">${rules.decrees
      .map((d) => `<button class="k-kind" data-k="kind" data-id="${d.id}" aria-pressed="${decree.kind === d.id}" ${usable(d) ? "" : "disabled"}><b>${api.esc(d.name)}</b><small>${d.cost ? cost(d.cost) : "free"}</small></button>`)
      .join("")}</div>
    ${form}
    <button class="btn ghost wide" data-k="nodecree">No decree this season</button></article>`;
}

function waitingCard(t) {
  const st = api.st();
  const slow = t.rulers.filter((r) => !r.done && !player(r.id)?.bot && player(r.id)?.connected && r.id !== st.you.id);
  return `<article class="k-card k-wait"><p class="k-from">Season ${t.round} of ${t.rounds}</p>
    <p class="k-text">${slow.length ? `Your work is done for this season. Waiting for ${slow.map((r) => nameOf(r.id)).join(", ")}.` : "The season is ending…"}</p>
    <div class="k-waitdots"><i></i><i></i><i></i></div></article>`;
}

function exileCard(t) {
  const st = api.st();
  const me = t.me;
  const thrones = t.rulers.filter((r) => r.alive && r.id !== st.you.id);
  const head = `<p class="k-from">In exile</p><p class="k-text">${api.esc(me.fell?.text ?? "You have lost your throne.")}</p>`;
  if (me.whisper) return `<article class="k-card k-exile">${head}<p>${me.whisper.skip ? "You stay silent this season." : `Your whisper is on its way to ${nameOf(me.whisper.target)}'s court.`}</p><div class="k-waitdots"><i></i><i></i><i></i></div></article>`;
  if (!thrones.length) return `<article class="k-card k-exile">${head}</article>`;
  return `<article class="k-card k-exile">${head}
    <p>But an exile still has friends at court. Each season you may whisper, and push one bar of one ruler by ${api.info().kingRules.whisper}. They will not know it was you.</p>
    <div class="k-whisper">
      <select id="k-w-target" aria-label="Which ruler"><option value="">Which ruler?</option>${thrones.map((r) => `<option value="${r.id}" ${whisper.target === r.id ? "selected" : ""}>${nameOf(r.id)}</option>`).join("")}</select>
      <select id="k-w-meter" aria-label="Which bar">${BARS.map((b) => `<option value="${b.id}" ${whisper.meter === b.id ? "selected" : ""}>${b.name}</option>`).join("")}</select>
      <select id="k-w-dir" aria-label="Which way"><option value="down" ${whisper.up ? "" : "selected"}>push it down</option><option value="up" ${whisper.up ? "selected" : ""}>push it up</option></select>
    </div>
    <button class="btn big wide" data-k="whisper" ${whisper.target ? "" : "disabled"}>Whisper</button>
    <button class="btn ghost wide" data-k="silent">Stay silent this season</button></article>`;
}

// ---------------------------------------------------------------- everything that changes

function update() {
  const st = api.st();
  const t = K();
  const me = t.me;
  const meId = st.you.id;
  const esc = api.esc;
  if (!me) return;
  // Choices that no longer make sense are dropped.
  if (decree.target && !t.rulers.some((r) => r.alive && r.id === decree.target) && !t.factions.some((f) => f.id === decree.target)) decree.target = "";
  if (whisper.target && !t.rulers.some((r) => r.alive && r.id === whisper.target)) whisper.target = "";
  if (me.decree) decree = { kind: "", target: "" };

  // ---- my four bars
  setHTML("k-bars", me.alive || t.over ? `<div class="k-bars">${BARS.map((b) => bar(b, me.m[b.id])).join("")}</div>` : "");

  // ---- the stage: one thing at a time
  let stage;
  const unread = me.hand.find((h) => h.picked !== null && !acked.has(h.uid) && !h.auto);
  const open = me.hand.find((h) => h.picked === null);
  if (t.over) stage = "";
  else if (t.round > seenRound && t.round > 1) stage = reportCard(t);
  else if (!me.alive) stage = exileCard(t);
  else if (unread) stage = resultCard(unread, !open);
  else if (open) stage = `<p class="k-count">Card ${me.cardsTotal - me.cardsLeft + 1} of ${me.cardsTotal} this season</p>` + openCard(open);
  else if (!me.decree) stage = decreeCard(t);
  else stage = waitingCard(t);
  // On a phone a new card can land off the screen: bring it back into view.
  const key = t.over ? "over" : t.round > seenRound && t.round > 1 ? "report" : !me.alive ? "exile" + !!me.whisper : unread ? "r" + unread.uid : open ? "c" + open.uid : me.decree ? "wait" : "decree";
  setHTML("k-stage", stage);
  if (key !== stageKey) {
    stageKey = key;
    const top = el("kingboard").getBoundingClientRect().top;
    if (top < -40 || top > window.innerHeight * 0.5) window.scrollTo({ top: window.scrollY + top - 4, behavior: "smooth" });
  }

  // ---- what I have done this season
  const answered = me.hand.filter((h) => h.picked !== null && (acked.has(h.uid) || h.auto));
  setHTML(
    "k-season",
    !t.over && me.alive && answered.length
      ? `<section class="t-card"><h3>This season at your court</h3>${answered.map((h) => `<div class="k-done"><div><b>${esc(h.title)}:</b> ${esc(h.pickedLabel)}${h.auto ? ` <span class="tag">your council chose</span>` : ""}<br><span class="muted">${esc(h.say)}</span></div><div class="k-hints">${deltas(h.d)}</div></div>`).join("")}
        ${me.decree && me.decree.kind !== "none" ? `<div class="k-done"><div><b>Decree:</b> ${esc(api.info().kingRules.decrees.find((d) => d.id === me.decree.kind)?.name ?? "")}${me.decree.target ? ` · ${t.factions.find((f) => f.id === me.decree.target)?.name ? esc(t.factions.find((f) => f.id === me.decree.target).name) : nameOf(me.decree.target)}` : ""}</div></div>` : ""}</section>`
      : "",
  );

  // ---- the other crowns
  setHTML(
    "k-rulers",
    t.rulers
      .map((r) => {
        const p = player(r.id);
        const tags = (r.id === meId ? `<span class="tag solid">you</span>` : "") + (r.pact ? `<span class="tag k-pact">pact</span>` : "") + (p?.bot ? `<span class="tag">computer</span>` : "");
        const state = !r.alive ? `fell in season ${r.fellRound}` : `${STANDING[r.standing]}${t.over ? "" : r.done ? " · ready" : p?.connected === false ? " · away" : " · deciding"}`;
        const bars = r.m && r.id !== meId && r.alive ? `<div class="k-mini">${BARS.map((b) => bar(b, r.m[b.id], true)).join("")}</div>` : "";
        return `<div class="party ${r.alive ? "" : "out"}"><span class="swatch" style="background:${color(r.id)}"></span><span class="name"><span class="n">${nameOf(r.id)}</span>${tags}</span><span></span><span class="meta k-${r.standing}">${state}</span>${bars}</div>`;
      })
      .join(""),
  );

  // ---- the land
  const c = t.crisis;
  setHTML(
    "k-crisis",
    `<div class="k-crisis ${c.done || c.averted ? "over" : ""}"><div class="k-bar-top"><span><b>${esc(c.name)}</b></span><span class="small">${c.averted ? "held back" : c.done ? "has passed" : `blow ${Math.min(3, c.strikes + 1)} of 3 is coming`}</span></div>
      <div class="k-track crisis"><s style="left:33.4%"></s><s style="left:66.8%"></s><u style="width:${c.done ? 100 : c.threat}%"></u></div>
      <p class="small muted">${c.averted ? "The rulers held it off." : c.done ? "The worst is over." : "It strikes every ruler each time the bar reaches a mark. Helping pushes it back."}</p></div>`,
  );
  setHTML(
    "k-factions",
    t.factions
      .map(
        (f) => `<div class="k-faction"><div class="k-bar-top"><span><b>${esc(f.name)}</b></span><span class="small">${f.fav >= 3 ? "your friend" : f.fav > 0 ? "likes you" : f.fav <= -3 ? "your enemy" : f.fav < 0 ? "dislikes you" : "no feelings"}</span></div>
        <div class="k-pips" title="Power ${f.power} of 10">${Array.from({ length: 10 }, (_, i) => `<i class="${i < f.power ? "on" : ""} ${i >= 7 ? "hot" : ""}"></i>`).join("")}</div>
        <p class="small muted">${esc(f.blurb)}</p></div>`,
      )
      .join(""),
  );

  // ---- my secret, and what my spies say
  setHTML("k-secret", `<p class="k-goal"><b>${esc(me.goal.name)}.</b> ${esc(me.goal.text)}</p>${me.traits.map((x) => `<p class="small"><span class="tag">${esc(x.name)}</span> ${esc(x.text)}</p>`).join("")}<p class="small muted">Nobody else can see this.</p>`);
  setHTML(
    "k-intel",
    me.intel.length
      ? `<section class="t-card c-stocks"><h3>Spy reports</h3>${me.intel
          .map((x) => `<div class="k-intel"><p><i class="dot" style="background:${color(x.id)}"></i> <b>${nameOf(x.id)}</b> <span class="muted small">as of season ${x.round}</span></p><div class="k-mini">${BARS.map((b) => bar(b, x.m[b.id], true)).join("")}</div><p class="small">Their secret goal is <b>${esc(x.goals[0])}</b> or <b>${esc(x.goals[1])}</b>.</p></div>`)
          .join("")}</section>`
      : "",
  );

  // ---- chronicle
  setHTML(
    "k-news",
    t.news
      .slice()
      .reverse()
      .map((n) => `<li class="n-${n.kind} ${n.mine ? "private" : ""}">${esc(n.text)}</li>`)
      .join(""),
  );

  // ---- the end
  if (t.over && t.result) {
    const rows = t.result.rows;
    const solo = rows.length === 1;
    const won = t.result.winners.includes(meId);
    const mine = rows.find((x) => x.id === meId);
    const g = api.info().kingRules.glory;
    const parts = (x) => [`${x.seasons} for seasons on the throne`, x.alive ? `${g.throne} for keeping it` : "", x.goalMet ? `${g.goal} for the secret goal` : "", x.broke ? `${x.broke * g.broke} for kings broken` : "", x.hero ? `${g.hero} for leading against the crisis` : "", x.averted ? `${g.averted} for a crisis held back` : ""].filter(Boolean).join(", ");
    setHTML(
      "k-result",
      `<div class="t-banner"><h2>${solo ? (mine.alive ? "You kept your throne" : "Your reign is over") : won ? (t.result.winners.length > 1 ? "You share the win" : "You win") : `${t.result.winners.map(nameOf).join(" and ")} ${t.result.winners.length > 1 ? "share the win" : "wins"}`}</h2>
        <p>${solo ? `${mine.glory} glory. ${mine.goalMet ? "You met your secret goal." : "Your secret goal was not met."}` : "Every secret is now in the open."}</p></div>
      <section class="t-card c-country"><h3>How it ended</h3>
      ${rows
        .map(
          (x, i) => `<div class="k-final ${t.result.winners.includes(x.id) ? "top" : ""}">
          <div class="k-final-head"><span class="num k-place">${i + 1}</span><i class="key" style="background:${color(x.id)}"></i> <b>${nameOf(x.id)}</b>${x.id === meId ? ` <span class="tag solid">you</span>` : ""}<span class="k-glory num">${x.glory} glory</span></div>
          <p class="small">${x.alive ? "Still on the throne." : `Fell in season ${x.fellRound}: ${esc(x.fell)}.`} ${esc(x.traits.join(", "))}.</p>
          <p class="small"><span class="tag ${x.goalMet ? "solid" : ""}">${x.goalMet ? "goal met" : "goal missed"}</span> <b>${esc(x.goal.name)}.</b> ${esc(x.goal.text)}</p>
          <div class="k-mini">${BARS.map((b) => bar(b, x.m[b.id], true)).join("")}</div>
          <p class="small muted">${parts(x)}.</p></div>`,
        )
        .join("")}</section>`,
    );
  } else setHTML("k-result", "");

  setHTML(
    "k-host",
    !st.you.mayHost
      ? t.over
        ? `<p class="hint">Waiting for the host to go back to the lobby.</p>`
        : ""
      : t.over
        ? `<div class="stack"><button class="btn wide" data-k="lobby">Back to the lobby</button></div>`
        : st.players.filter((p) => !p.bot).length > 1
          ? `<div class="stack"><button class="btn ghost wide small" data-k="force">End this season now</button></div>`
          : "",
  );
}

/** Called several times a second. The countdown itself is drawn by app.js. */
export function tickKing() {}
