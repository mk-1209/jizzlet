// ===== Vocab Study: all the app logic =====
const $ = id => document.getElementById(id);
const PILES = ["Know it", "50-50", "Oh yeah", "No idea"];
const HARD_MINUTES = 15;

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
let deck = DECKS[0], queue = [], pos = 0, missed = new Map(), hard = false, timer, waiting = false;

// ---------- Saved progress (each browser, each set) ----------
const key = () => "vocab:" + deck.name;
const blank = () => ({ pile: 3, tries: 0, misses: 0 });
function load() { try { return JSON.parse(localStorage.getItem(key())) || {}; } catch { return {}; } }
function stat(term) { return load()[term] || blank(); }
function update(term, fn) {
  const p = load(); p[term] = p[term] || blank(); fn(p[term]);
  try { localStorage.setItem(key(), JSON.stringify(p)); } catch {}
}

// ---------- Helpers ----------
function show(id) { document.querySelectorAll("section").forEach(s => s.hidden = s.id !== id); }
function home() { clearInterval(timer); show("home"); }
const shuffle = a => a.map(x => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
const worstFirst = cards => shuffle(cards).sort((a, b) => stat(b.term).pile - stat(a.term).pile);
const hint = (term, n) => (HINTS[term] || [])[n] || "No hint for this word yet.";
const clean = s => s.toUpperCase().trim().replace(/\s+/g, " ");
const esc = s => s.replace(/[&<>"]/g, ch => "&#" + ch.charCodeAt(0) + ";");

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
  show("results");
}

// ---------- Flashcards ----------
function startCards() { queue = worstFirst(deck.cards); pos = 0; show("cards"); drawCard(); }
function drawCard() {
  if (pos >= queue.length) return results("Flashcards done", `You sorted all ${queue.length} cards.`, []);
  const c = queue[pos];
  $("cardDef").textContent = c.def;
  $("cardTerm").textContent = c.term;
  $("cardHint").textContent = hint(c.term, 0);
  $("cardTerm").hidden = $("cardHint").hidden = $("piles").hidden = true;
  $("cardCount").textContent = `Card ${pos + 1} of ${queue.length}, currently in "${PILES[stat(c.term).pile]}"`;
}
function flip() { $("cardTerm").hidden = $("piles").hidden = false; }
function pick(n) { update(queue[pos].term, s => s.pile = n); pos++; drawCard(); }

// ---------- Tests ----------
function startTest(isHard) {
  hard = isHard; pos = 0; missed = new Map();
  queue = hard ? shuffle(deck.cards) : worstFirst(deck.cards);
  $("testBulb").hidden = hard; $("timer").hidden = !hard;
  clearInterval(timer);
  if (hard) {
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
function drawQ() {
  if (pos >= queue.length) return finishTest();
  const c = queue[pos];
  waiting = false;
  $("qDef").textContent = c.def;
  $("qHint").textContent = hint(c.term, 1);
  $("qHint").hidden = true;
  $("answer").value = ""; $("answer").readOnly = false; $("answer").focus();
  $("feedback").innerHTML = "";
  $("qCount").textContent = `Word ${pos + 1} of ${queue.length}` + (hard ? "" : `, ${missed.size} missed`);
}
function check() {
  if (waiting) { pos++; return drawQ(); } // Enter again = next word
  const c = queue[pos], ans = clean($("answer").value);
  if (!ans) return;
  const right = ans === c.term;
  update(c.term, s => { s.tries++; if (!right) { s.misses++; if (s.pile === 0) s.pile = 1; } });
  if (!right && !missed.has(c.term)) missed.set(c.term, ans);
  if (hard) { pos++; return drawQ(); }
  if (!right) queue.push(c); // missed words come back at the end
  waiting = true; $("answer").readOnly = true;
  $("feedback").innerHTML = right
    ? `<p class="good">Correct. Press Enter for the next word.</p>`
    : `<p class="bad">Answer: <span class="term">${diff(ans, c.term)}</span></p>
       <p class="small">Red letters are the ones you got wrong or left out. Press Enter to keep going.</p>`;
}
function finishTest() {
  clearInterval(timer);
  if (hard) queue.slice(pos).forEach(c => { if (!missed.has(c.term)) missed.set(c.term, ""); });
  const total = deck.cards.length;
  results(hard ? "Hard test done" : "Practice done",
    `${total - missed.size} of ${total} right` + (hard ? "." : " on the first try."),
    [...missed].map(([t, a]) => `<li><span class="term">${diff(a, t)}</span><br><span class="small">You wrote ${a ? esc(a) : "nothing"}</span></li>`));
}

// ---------- Problem words ----------
function problems() {
  const p = load();
  const list = deck.cards.filter(c => p[c.term] && p[c.term].misses)
    .sort((a, b) => p[b.term].misses / p[b.term].tries - p[a.term].misses / p[a.term].tries);
  results("Problem words", list.length ? "Missed most often, worst first." : "No misses yet. Take a test first.",
    list.map(c => `<li><span class="term">${c.term}</span><br><span class="small">Missed ${p[c.term].misses} of ${p[c.term].tries} tries, in "${PILES[p[c.term].pile]}"</span></li>`));
}

// ---------- Setup ----------
$("set").innerHTML = DECKS.map((d, n) => `<option value="${n}">${d.name} (${d.cards.length} words)</option>`).join("");
$("set").onchange = () => deck = DECKS[$("set").value];
$("piles").innerHTML = PILES.map((p, n) => `<button onclick="pick(${n})">${p}</button>`).join("");
$("answer").onkeydown = e => { if (e.key === "Enter") check(); };
$("reset").onclick = () => { if (confirm(`Clear your progress for ${deck.name}?`)) localStorage.removeItem(key()); };
