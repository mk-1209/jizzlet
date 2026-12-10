// ===== Vocab Study: all the app logic =====
const $ = id => document.getElementById(id);
const PILES = ["Any day of the week", "I know it, but sometimes I confuse it with another term or misspell it.",
               "You just reminded me this term existed", "Wtf is ts ..."];
const SHORT = ["Any day", "Mix-ups", "Reminded", "Wtf"];
const HARD_MINUTES = 15, STRIKES = 3;

// ---------- Parser: Quizlet PDF text -> [{ term, def }] ----------
function parse(raw) {
  raw = raw.replace(/^\d+ \/ \d+$/gm, "").replace(/^.*\n\s*Study online at.*$/gm, "");
  const w = raw.split(/\s+/).filter(Boolean), out = [];
  const caps = s => /[A-Z]/.test(s) && s === s.toUpperCase();
  let c = null, inTerm = false;
  w.forEach((t, i) => {
    const next = w[i + 1] || "";
    if (/^\d+\.$/.test(t) && caps(next)) { c = null; return; } // "14." starts a new card
    if (!c) { c = { term: [], def: [] }; out.push(c); inTerm = true; }
    if (inTerm && caps(t) && !(t === "A" && !caps(next))) c.term.push(t); // "A sovereign..." starts the definition
    else { inTerm = false; c.def.push(t); }
  });
  return out.filter(c => c.term.length && c.def.length)
            .map(c => ({ term: c.term.join(" "), def: c.def.join(" ") }));
}

const DECKS = SETS.map(s => ({ name: s.name, cards: parse(s.raw) }));
let deck = DECKS[0], mode = "cards", again = () => {}, timer;
let queue = [], pos = 0, total = 0, cur = null, missed = new Map(), waiting = false;
let chosen = [true, true, true, true], streak = 0, strikes = 0;

// ---------- Saved progress (each browser, each set) ----------
const key = () => "vocab:" + deck.name;
const blank = () => ({ pile: 3, tries: 0, misses: 0 });
function load() { try { return JSON.parse(localStorage.getItem(key())) || {}; } catch { return {}; } }
function stat(term) { return load()[term] || blank(); }
function update(term, fn) {
  const p = load(); p[term] = p[term] || blank(); fn(p[term]);
  try { localStorage.setItem(key(), JSON.stringify(p)); } catch {}
}
function best(n) { // reads the best drill streak, and saves n if it beats it
  let b = 0;
  try { b = Math.max(n || 0, +localStorage.getItem("vocab-best:" + deck.name) || 0); localStorage.setItem("vocab-best:" + deck.name, b); } catch {}
  return b;
}

// ---------- Helpers ----------
function show(id) {
  document.querySelectorAll("section").forEach(s => s.hidden = s.id !== id);
  $("filter").hidden = !(mode === "cards" || mode === "practice");
}
function stop() { clearInterval(timer); }
const shuffle = a => a.map(x => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
const worstFirst = cards => shuffle(cards).sort((a, b) => stat(b.term).pile - stat(a.term).pile);
const picked = () => deck.cards.filter(c => chosen[stat(c.term).pile]);
const hint = (term, n) => (HINTS[term] || [])[n] || "No hint for this word yet.";
const clean = s => s.toUpperCase().trim().replace(/\s+/g, " ");
const esc = s => s.replace(/[&<>"]/g, ch => "&#" + ch.charCodeAt(0) + ";");
const EMPTY = "None of your cards are in the piles you picked. Pick different piles above.";

// Shows the right answer with the letters you missed in red
function diff(ans, right) {
  const m = ans.length, n = right.length;
  const L = [...Array(m + 1)].map(() => Array(n + 1).fill(0));
  for (let a = m - 1; a >= 0; a--) for (let b = n - 1; b >= 0; b--)
    L[a][b] = ans[a] === right[b] ? L[a + 1][b + 1] + 1 : Math.max(L[a + 1][b], L[a][b + 1]);
  let a = 0, b = 0, out = "";
  while (b < n) {
    if (a < m && ans[a] === right[b]) { out += right[b]; a++; b++; }
    else if (a < m && L[a + 1][b] >= L[a][b + 1]) a++;
    else { out += "<mark>" + (right[b] === " " ? "&nbsp;" : right[b]) + "</mark>"; b++; }
  }
  return out;
}

function results(title, line, items) {
  $("resTitle").textContent = title;
  $("resLine").textContent = line;
  $("resList").innerHTML = items.join("");
  $("againBtn").hidden = mode === "problems" || line === EMPTY;
  show("results");
}
const missedList = () => [...missed].map(([t, a]) =>
  `<li><span class="term">${diff(a, t)}</span><br><span class="small">You wrote ${a ? esc(a) : "nothing"}</span></li>`);

// ---------- Pile picker (flashcards + practice) ----------
function drawFilter() {
  const all = chosen.every(Boolean);
  $("filter").innerHTML = `<span class="small">Study:</span><button class="${all ? "on" : ""}" onclick="choose(-1)">All cards</button>` +
    SHORT.map((s, n) => `<button class="${chosen[n] && !all ? "on" : ""}" onclick="choose(${n})">${n + 1}. ${s}</button>`).join("");
}
function choose(n) {
  if (n < 0) chosen = [true, true, true, true];
  else if (chosen.every(Boolean)) chosen = chosen.map((_, k) => k === n);
  else { chosen[n] = !chosen[n]; if (!chosen.some(Boolean)) chosen = [true, true, true, true]; }
  drawFilter(); again();
}

// ---------- Flashcards ----------
function startCards() {
  mode = "cards"; again = startCards; stop();
  queue = worstFirst(picked()); pos = 0;
  show("cards"); drawCard();
}
function drawCard() {
  drawPiles();
  if (pos >= queue.length)
    return results(queue.length ? "Flashcards done" : "No cards here", queue.length ? `You sorted all ${queue.length} cards.` : EMPTY, []);
  const c = queue[pos];
  $("cardDef").textContent = c.def;
  $("cardTerm").textContent = c.term;
  $("cardHint").textContent = hint(c.term, 0);
  $("cardTerm").hidden = $("cardHint").hidden = true;
  $("cardCount").textContent = `Card ${pos + 1} of ${queue.length}`;
}
function flip() { $("cardTerm").hidden = !$("cardTerm").hidden; }
function pick(n) {
  if (mode !== "cards" || pos >= queue.length) return;
  update(queue[pos].term, s => s.pile = n); pos++; drawCard();
}
// Each pile is a stack of cards that gets thicker as it fills up
function drawPiles() {
  const p = load(), count = [0, 0, 0, 0];
  deck.cards.forEach(c => count[(p[c.term] || blank()).pile]++);
  $("piles").innerHTML = PILES.map((label, n) => {
    const layers = Math.min(8, Math.ceil(count[n] / 3));
    const shadow = [...Array(layers)].map((_, k) => `0 ${(k + 1) * 4}px 0 -1px var(--card), 0 ${(k + 1) * 4}px 0 0 var(--rule)`).join(", ") || "none";
    return `<button class="pile" style="box-shadow:${shadow}; margin-bottom:${layers * 4}px" onclick="pick(${n})">
      <b>${n + 1}</b>${label}<small>${count[n]} card${count[n] === 1 ? "" : "s"}</small></button>`;
  }).join("");
}

// ---------- Practice, hard test and drilling ----------
function startTest(m) {
  mode = m; again = () => startTest(m); stop();
  missed = new Map(); pos = 0; streak = 0; strikes = 0; cur = null;
  queue = m === "hard" ? shuffle(deck.cards) : m === "practice" ? worstFirst(picked()) : [];
  total = queue.length;
  $("testBulb").hidden = m === "hard"; $("timer").hidden = m !== "hard";
  if (m === "hard") {
    const end = Date.now() + HARD_MINUTES * 60000;
    const tick = () => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      $("timer").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
      if (!s) finishTest();
    };
    tick(); timer = setInterval(tick, 1000);
  }
  show("test"); drawQ();
}
// Drilling odds: Wtf 4x, Reminded 3x, Mix-ups 2x, Any day 1x. Never the same word twice in a row.
function drillPick() {
  const pool = deck.cards.filter(c => c !== cur || deck.cards.length < 2);
  let r = Math.random() * pool.reduce((t, c) => t + stat(c.term).pile + 1, 0);
  return pool.find(c => (r -= stat(c.term).pile + 1) < 0) || pool[0];
}
function drawCount() {
  $("qCount").textContent = mode === "drill"
    ? `Streak ${streak}    Strikes ${"✗".repeat(strikes)}${"○".repeat(STRIKES - strikes)}    Best ${best()}`
    : `Word ${Math.min(pos + 1, queue.length)} of ${queue.length}` + (mode === "hard" ? "" : `, ${missed.size} missed`);
}
function drawQ() {
  waiting = false;
  if (mode === "drill") cur = drillPick();
  else { if (pos >= queue.length) return finishTest(); cur = queue[pos]; }
  $("qDef").textContent = cur.def;
  $("qHint").textContent = hint(cur.term, 1); $("qHint").hidden = true;
  $("answer").value = ""; $("answer").readOnly = false; $("answer").focus();
  $("feedback").innerHTML = "";
  drawCount();
}
function check() {
  if (waiting) { // Enter again = next word
    if (mode === "drill" && strikes >= STRIKES) return finishDrill();
    pos++; return drawQ();
  }
  const c = cur, ans = clean($("answer").value);
  if (!ans) return;
  const right = ans === c.term;
  update(c.term, s => { s.tries++; if (!right) { s.misses++; if (s.pile === 0) s.pile = 1; } });
  if (!right && !missed.has(c.term)) missed.set(c.term, ans);
  if (mode === "hard") { pos++; return drawQ(); }
  if (mode === "practice" && !right) queue.push(c); // missed words come back at the end
  if (mode === "drill") right ? streak++ : strikes++;
  waiting = true; $("answer").readOnly = true;
  const over = mode === "drill" && strikes >= STRIKES;
  $("feedback").innerHTML = (right ? `<p class="good">Correct.</p>`
    : `<p class="bad">Answer: <span class="term">${diff(ans, c.term)}</span></p><p class="small">Red letters are the ones you got wrong or left out.</p>`)
    + `<p class="small">Press Enter to ${over ? "see your score" : "keep going"}.</p>`;
  drawCount();
}
function finishTest() {
  stop();
  if (mode === "hard") queue.slice(pos).forEach(c => { if (!missed.has(c.term)) missed.set(c.term, ""); });
  if (!total) return results("No cards here", EMPTY, []);
  log(mode === "hard" ? "Hard test" : "Practice test", total - missed.size, total);
  results(mode === "hard" ? "Hard test done" : "Practice done",
    `${total - missed.size} of ${total} right` + (mode === "hard" ? "." : " on the first try."), missedList());
}
function finishDrill() {
  log("Drilling", streak, null);
  results("Three strikes", `Your streak: ${streak}. Your best: ${best(streak)}.`, missedList());
}

// ---------- Problem words ----------
function problems() {
  mode = "problems"; again = problems; stop();
  const p = load();
  const list = deck.cards.filter(c => p[c.term] && p[c.term].misses)
    .sort((a, b) => p[b.term].misses / p[b.term].tries - p[a.term].misses / p[a.term].tries);
  results("Problem words", list.length ? "Missed most often, worst first." : "No misses yet. Take a test first.",
    list.map(c => `<li><span class="term">${c.term}</span><br><span class="small">Missed ${p[c.term].misses} of ${p[c.term].tries} tries, in "${SHORT[p[c.term].pile]}"</span></li>`));
}

// ---------- Keyboard: Space flips, H shows the hint, 1-4 sorts ----------
document.addEventListener("keydown", e => {
  if (/INPUT|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (mode !== "cards" || $("cards").hidden) return;
  if (e.key === " ") { e.preventDefault(); document.activeElement.blur(); flip(); }
  else if (e.key === "h" || e.key === "H") $("cardHint").hidden = false;
  else if (["1", "2", "3", "4"].includes(e.key)) pick(+e.key - 1);
});

// ---------- Score history (the dashboard sidebar will read this) ----------
function log(kind, score, total) {
  try {
    const h = JSON.parse(localStorage.getItem("vocab-history")) || [];
    h.unshift({ deck: deck.name, kind, score, total, date: new Date().toISOString() });
    localStorage.setItem("vocab-history", JSON.stringify(h.slice(0, 200)));
  } catch {}
}

// ---------- Unit test (questions.js) and last-minute review (reviews.js) ----------
const LETTERS = "ABCDE";
const testFor = () => (typeof TESTS === "undefined" ? [] : TESTS).find(t => t.deck === deck.name);
const reviewFor = () => (typeof REVIEWS === "undefined" ? [] : REVIEWS).find(r => r.deck === deck.name);
let uq = [], ui = 0, uRight = 0, uWrong = [], uTimed = false, uDone = false;

function navExtras() { // only show the test and review buttons if this deck has them
  $("unitBtn").hidden = $("unitTimedBtn").hidden = !testFor();
  $("revBtn").hidden = !reviewFor();
}
function startUnit(timed) {
  const t = testFor(); if (!t) return startCards();
  mode = "unit"; again = () => startUnit(timed); stop();
  uTimed = timed; uq = shuffle(t.questions); ui = 0; uRight = 0; uWrong = [];
  $("uTimer").hidden = !timed;
  if (timed) { // 1 minute per question, like the AP exam
    const end = Date.now() + uq.length * 60000;
    const tick = () => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      $("uTimer").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
      if (!s) finishUnit();
    };
    tick(); timer = setInterval(tick, 1000);
  }
  show("unit"); drawUnit();
}
function drawUnit() {
  if (ui >= uq.length) return finishUnit();
  const q = uq[ui]; uDone = false;
  $("uCount").textContent = `Question ${ui + 1} of ${uq.length}` + (uTimed ? "" : `, ${uRight} right so far`);
  $("uSrc").textContent = q.src;
  $("uQ").textContent = q.q;
  $("uImg").innerHTML = (q.img || []).map(f => `<img src="${f}" alt="Picture for this question">`).join("");
  $("uChoices").innerHTML = q.c.map((c, n) => `<button class="choice" onclick="answer(${n})"><b>${LETTERS[n]}</b>${c}</button>`).join("");
  $("uWhy").innerHTML = "";
}
function answer(n) {
  if (uDone || mode !== "unit") return;
  const q = uq[ui], right = n === q.a; uDone = true;
  if (right) uRight++; else uWrong.push([q, n]);
  if (uTimed) { ui++; return drawUnit(); } // timed: explanations wait until the end
  const b = $("uChoices").children;
  b[q.a].classList.add("right"); if (!right) b[n].classList.add("wrong");
  $("uWhy").innerHTML = `<p class="${right ? "good" : "bad"}">${right ? "Correct." : "Not quite. The answer is " + LETTERS[q.a] + "."}</p>
    <p class="why">${q.why}</p><button class="main" onclick="nextQ()">Next question</button>`;
}
function nextQ() { ui++; drawUnit(); }
function finishUnit() {
  stop();
  if (mode !== "unit") return;
  uq.slice(ui).forEach(q => uWrong.push([q, -1])); // timed out: unanswered count as wrong
  mode = "unitDone";
  log(uTimed ? "Unit test (timed)" : "Unit test", uRight, uq.length);
  results(uTimed ? "Timed unit test done" : "Unit test done", `${uRight} of ${uq.length} right.`,
    uWrong.map(([q, n]) => `<li><b>${esc(q.q)}</b><br><span class="small">You picked ${n < 0 ? "nothing" : LETTERS[n]}. Answer: ${LETTERS[q.a]}, ${esc(q.c[q.a])}</span><p class="why">${q.why}</p></li>`));
}
function showReview() {
  const r = reviewFor(); if (!r) return startCards();
  mode = "review"; again = showReview; stop();
  $("revBody").innerHTML = r.html;
  const words = $("revBody").textContent.split(/\s+/).length;
  $("revTime").textContent = `About ${Math.max(1, Math.round(words / 200))} minute read`;
  show("review"); window.scrollTo(0, 0);
}
// Keyboard for the unit test: A-E (or 1-5) answers, Enter goes to the next question
document.addEventListener("keydown", e => {
  if (mode !== "unit" || $("unit").hidden || /INPUT|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Enter") { if (uDone && !uTimed) { e.preventDefault(); nextQ(); } return; }
  const k = e.key.toUpperCase(), n = LETTERS.includes(k) ? LETTERS.indexOf(k) : "12345".indexOf(k);
  if (k.length === 1 && n >= 0 && n < uq[ui].c.length) answer(n);
});

// ---------- Setup ----------
$("set").innerHTML = DECKS.map((d, n) => `<option value="${n}">${d.name} (${d.cards.length} words)</option>`).join("");
$("set").onchange = () => { deck = DECKS[$("set").value]; navExtras(); again(); };
$("answer").onkeydown = e => { if (e.key === "Enter") check(); };
$("reset").onclick = () => { if (confirm(`Clear your progress for ${deck.name}?`)) { localStorage.removeItem(key()); localStorage.removeItem("vocab-best:" + deck.name); again(); } };
drawFilter(); navExtras(); startCards();
