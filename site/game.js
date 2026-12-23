// The game (/game): mark what you have seen, fast. Two ways: nine posters at a time, or one by one with stars.
// Sideways = the next or the previous card, always. Every answer goes through app.js (window.tiy): the same marks as on My list.
// The guess starts from fame only (TMDB votes) and learns from this visitor's own marks: genre, years, film or series, the same film
// series. Two small logistic learners (seen it? likes it?), made again from the marks after each answer; nobody else's data is used.
document.addEventListener("DOMContentLoaded", async () => {
  const root = document.querySelector("[data-game]"), tiy = window.tiy; if (!root || !tiy) return;
  const { ls, html, say } = tiy, w = root.dataset, body = root.querySelector("[data-gbody]");
  let go = null, asked = "";   // a tap on a way to play while the titles still load is kept
  root.querySelectorAll("[data-gmode]").forEach((b) => b.addEventListener("click", () => { asked = b.dataset.gmode; go?.(asked); scrollTo(0, 0); }));
  const [lib, list] = await Promise.all(["/data/library.json", "/data/list.json"].map((u) => fetch(u).then((r) => r.json()).catch(() => null)).concat(tiy.synced));
  if (!lib) return;
  const SLUG = { "sci-fi": "science-fiction" }, slug = (g) => { const s = g.toLowerCase().replace(/[^a-z0-9]+/g, "-"); return SLUG[s] || s; };
  const T = lib.t.map(([id, title, y, g, pic, votes, set]) => ({ id, title, y, g: g.map((i) => lib.g[i]), pic, votes, set, tv: id.startsWith("tv-") })).filter((t) => !tiy.banned(t.g.map(slug).join(" ")));
  const by = Object.fromEntries(T.map((t) => [t.id, t])), img = (t, n) => `https://image.tmdb.org/t/p/w${n}${t.pic}`;

  const THUMB = '<path d="M17 4v10M17 4H8.500a2 2 0 0 0-2 1.500l-1.900 6.500A2 2 0 0 0 6.500 14.500H11l-.7 3.700a1.900 1.900 0 0 0 3.500 1.200L17 14h3V4z"/>', SAVED = '<path d="M7 4h10v16l-5-4-5 4z"/>', CROSS = '<path d="M6 6l12 12M18 6L6 18"/>', TICK = '<path d="M5 12.500l4.500 4.500L19 7"/>', GROW = '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>';
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`, seen = (t) => ["seen", "watching", "dropped"].includes(tiy.status(t.id));

  // ---- the guess
  const sig = (x) => 1 / (1 + Math.exp(-x)), logs = T.map((t) => Math.log(t.votes)), mid = logs.reduce((a, b) => a + b, 0) / T.length, sd = Math.sqrt(logs.reduce((a, b) => a + (b - mid) ** 2, 0) / T.length) || 1;
  const feats = (t) => t.f ||= (() => { const f = [[t.tv ? "tv" : "film", .5]]; t.g.forEach((g) => f.push([`g:${g}`, 1 / Math.sqrt(t.g.length)]));
    for (let c = 1980; c <= 2030; c += 5) { const k = Math.exp(-(((t.y - c) / 5) ** 2)); if (k > .05) f.push([`y:${c}`, k]); } if (t.set) f.push([`c:${t.set}`, 1.5]); return f; })();
  let S, L, s0, l0; const dot = (W, b, f) => f.reduce((a, [k, x]) => a + (W[k] || 0) * x, b), fame = (t) => (t.votes ? .9 * (Math.log(t.votes) - mid) / sd : 0);
  const pSeen = (t) => sig(dot(S, s0, feats(t)) + fame(t)), pLike = (t) => sig(dot(L, l0, feats(t)));
  const learn = () => { S = {}; L = {}; s0 = -.2; l0 = .3;
    for (const t of T) { const st = tiy.status(t.id), r = tiy.starsOf(t.id); if (!st) continue;
      const seen = ["seen", "watching", "dropped"].includes(st), like = r ? (r === 3 ? null : r > 3) : ["no", "dropped"].includes(st) ? false : st === "want" ? true : null, f = feats(t), rate = st === "skip" ? .4 : 1;
      const e = (seen ? 1 : 0) - pSeen(t); f.forEach(([k, x]) => { S[k] = (S[k] || 0) + .55 * rate * e * x; }); s0 += .12 * rate * e;
      if (like !== null) { const d = (like ? 1 : 0) - pLike(t); f.forEach(([k, x]) => { L[k] = (L[k] || 0) + .6 * d * x; }); l0 += .1 * d; } } };
  const why = (t) => { const [k, v] = feats(t).filter(([k]) => /^[gyc]:/.test(k)).map(([k, x]) => [k, (S[k] || 0) * x]).sort((a, b) => b[1] - a[1])[0] || ["", 0], x = k.slice(2);
    return v < .15 ? w.whyFame : k[0] === "c" ? w.whySet : k[0] === "g" ? say(w.whyGenre, { genre: x.toLowerCase() }) : say(w.whyYear, { year: x }); };
  const near = (a, b) => a.g.filter((x) => b.g.includes(x)).length / new Set([...a.g, ...b.g]).size + Math.exp(-(((a.y - b.y) / 4) ** 2)) + (a.set && a.set === b.set ? 1 : 0);

  // ---- a row of cards that moves sideways: the one before, this one, the next one
  let step = () => {}; const wide = 100;
  const deck = (stage, { has, card, moved, pass }) => {
    let i = 0, busy = false, x0 = null, dx = 0;
    const pane = (n) => `<div class="pane" style="transform:translateX(${(n - i) * wide}%)"${n === i ? "" : ' inert aria-hidden="true"'}>${has(n) ? card(n) : ""}</div>`;
    const draw = () => { stage.innerHTML = pane(i - 1) + pane(i) + pane(i + 1); moved(i); tiy.paint(); };
    const slide = (d) => [...stage.children].forEach((p, k) => { p.classList.add("go"); p.style.transform = `translateX(${(k - 1 + d) * wide}%)`; });
    const go = (d) => { if (busy) return; if (d > 0) pass(i); if (!has(i + d)) { slide(0); return; }
      if (d > 0) stage.children[2].innerHTML = card(i + 1);   // the answer can change what comes next
      busy = true; slide(-d); setTimeout(() => { i += d; busy = false; draw(); }, matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : 200); };
    stage.ondragstart = (e) => e.preventDefault();   // after a double click the browser would drag the picture, not swipe
    stage.onpointerdown = (e) => { if (!busy && e.isPrimary) { x0 = e.clientX; dx = 0; } };
    stage.onpointermove = (e) => { if (x0 === null) return; dx = e.clientX - x0; if (Math.abs(dx) < 9) return; stage.setPointerCapture(e.pointerId);
      [...stage.children].forEach((p, k) => { p.classList.remove("go"); p.style.transform = `translateX(calc(${(k - 1) * wide}% + ${dx}px))`; }); };
    stage.onpointerup = stage.onpointercancel = (e) => { if (x0 === null) return; x0 = null; if (e.type === "pointerup" && Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); else if (Math.abs(dx) > 8) slide(0); };
    stage.addEventListener("click", (e) => { if (Math.abs(dx) > 8) { e.stopPropagation(); e.preventDefault(); } dx = 0; }, true);
    step = go; root.querySelector("[data-prev]").onclick = () => go(-1); root.querySelector("[data-next]").onclick = () => go(1); draw();
    return { draw, at: () => i, jump: (n) => { i = n; draw(); } };
  };
  const arrows = (mid) => `<div class="gmove"><button type="button" data-prev aria-label="Previous">&lsaquo;</button><span class="gsay" role="status">${mid}</span><button type="button" data-next aria-label="Next">&rsaquo;</button></div>`;
  const NOW = ".pane:not([aria-hidden])", foot = `<p class="gline"></p>${arrows("")}`;
  // A series was marked: how far? All of it, dropped (in which season), or the panel with every episode. line: where the question goes;
  // box: where the answers go; done: after an answer. In the row (one by one) or in the large card (nine).
  const howFar = (t, line, box, done = () => {}) => {
    const b = (a, x, on) => `<button type="button" data-far="${a}" aria-pressed="${on}">${html(x)}</button>`;
    const draw = () => { const st = tiy.status(t.id); line(w.far); box.innerHTML = `<span class="fars">${b("all", tiy.words.all, st === "seen")}${b("drop", tiy.words.dropped, st === "dropped")}${b("eps", w.eps, st === "watching")}</span>`; };
    box.onclick = async (e) => { const x = e.target.closest("[data-far]")?.dataset.far, here = box.firstChild; if (!x) return;
      if (x === "eps") tiy.openTitle(t.id, t.title);
      else if (x === "all") { tiy.allSeen(t.id); done(); }
      else if (x === "drop") { const l = await tiy.seasonsOf(t.id); if (box.firstChild !== here) return; if (l.length < 2) { await tiy.dropAt(t.id, l[0] || 1); done(); return; } line(w.inSeason); box.innerHTML = `<span class="fars many">${l.map((s) => b(s, s, false)).join("")}</span>`; }
      else { await tiy.dropAt(t.id, +x); done(); } };
    draw(); };
  let changed = () => {}; addEventListener("tiy-mark", (e) => changed(e.detail));   // also from the panel
  const starAsked = new Set(ls.get("sic-asked", []));   // seen, but no stars yet: "One by one" asks for them first, one time

  const nine = () => {
    const all = [...new Set(T.map((t) => t.y))].sort((a, b) => b - a), years = all.filter((y) => T.filter((t) => t.y === y).length > 3), P = [];   // P: the pages, nine titles each
    const top = (l, f) => l.map((t) => [t, f(t)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]), any = (l) => l[Math.floor(Math.random() * l.length)];
    const shuffle = (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
    // The next nine (mate, 2026-12-23), only titles with no answer yet, in a random order: three close to what was just marked, three
    // of a year that was just marked, three at random. Nothing marked yet: the best known, the newest year (then any year), random.
    const mix = () => { const used = new Set(P.flat().map((t) => t.id)), free = T.filter((t) => !used.has(t.id) && !tiy.status(t.id)), out = [];
      const page = [...P].reverse().find((l) => l.some(seen)), picks = page ? page.filter(seen) : [], good = picks.filter((t) => { const r = tiy.starsOf(t.id); return !r || r > 2; });
      const take = (l, n) => { for (const t of l) { if (!n) break; if (!out.includes(t)) { out.push(t); n--; } } };
      take(top(free, (t) => pSeen(t) + (good.length ? .6 * Math.max(...good.map((p) => near(t, p))) : 0)), 3);
      const y = picks.length ? any(picks).y : P.length ? any(years) : years[0]; take(top(free, (t) => pSeen(t) - 2 * Math.abs(t.y - y)), 3);
      take(shuffle([...free]), 3); take(free, 9 - out.length);
      return out.length ? shuffle(out) : null; };
    // One tap on a poster (mate, 2026-12-23): with no answer yet in this visit, or with "open first" on, the poster opens large. Else it
    // gives the last answer again. A poster that has an answer always opens, to change it; what is chosen there is the new last answer.
    let last = null, quick = true, open = null, at = 0, tapped = {};
    const answer = (t) => { const st = tiy.status(t.id); return seen(t) ? tiy.starsOf(t.id) || "seen" : st === "no" || st === "want" ? st : null; };
    const sign = (v) => (v === "no" ? svg(THUMB) : v === "want" ? svg(SAVED) : v === "seen" ? svg(TICK) : `${v}<i>&#9733;</i>`), word = (v) => (v === "no" ? w.no : v === "want" ? tiy.words.want : v === "seen" ? tiy.words.seen : say(tiy.words.of, { n: v }));
    const farWord = (t) => { const st = tiy.status(t.id); return t.tv && seen(t) ? (st === "seen" ? tiy.words.all : tiy.words[st]) : ""; };
    const cell = (t) => { const v = answer(t); return `<button type="button" class="cell${v ? ` has${v === "no" || v === "want" ? ` ${v}` : ""}` : ""}" data-t="${t.id}" aria-label="${html([t.title, v && word(v), farWord(t)].filter(Boolean).join(", "))}"><img src="${img(t, 342)}" alt="" draggable="false">${v ? `<b>${sign(v)}</b>${farWord(t) ? `<small>${html(farWord(t))}</small>` : ""}` : ""}</button>`; };
    body.innerHTML = `<div class="gwrap"><div class="gstage"></div><div class="gbig" role="dialog" aria-modal="true" hidden></div></div>${arrows("")}`;
    const stage = body.querySelector(".gstage"), box = body.querySelector(".gbig"), mid = body.querySelector(".gsay"), forth = body.querySelector("[data-next]");
    mid.removeAttribute("role");
    const row = () => { forth.classList.toggle("hot", P[d.at()].some(answer));
      mid.innerHTML = !last ? html(w.nineHint) : `<span class="seg gtap"><button type="button" data-quick="1" aria-pressed="${quick}" aria-label="${html(`${w.tap} ${word(last)}`)}"><small>${html(w.tap)}</small><b>${sign(last)}</b></button><button type="button" data-quick="" aria-pressed="${!quick}">${svg(GROW)}<small>${html(w.open)}</small></button></span>`; };
    mid.onclick = (e) => { const b = e.target.closest("[data-quick]"); if (!b) return; quick = !!b.dataset.quick; row(); mid.querySelector(`[data-quick="${b.dataset.quick}"]`).focus({ preventScroll: true }); };
    const answered = new Set(); let late = 0;
    const has = (n) => { if (n < 0) return false; if (n < P.length) return true; const p = n === P.length && mix(); if (p) P.push(p); return !!p; };
    const card = (n) => `<div class="nine">${P[n].map(cell).join("")}</div>`;
    if (!has(0)) { body.innerHTML = `<p class="gend">${html(w.end)}</p>`; step = () => {}; changed = () => {}; return; }
    // The page after this one is made again from the new answers, a moment after the last tap (its posters load before the swipe).
    const renew = (i) => { clearTimeout(late); late = 0; if (i !== P.length - 2) return; P.pop(); if (has(i + 1)) stage.children[2].innerHTML = card(i + 1); };
    const redraw = (t) => { const c = stage.querySelector(`${NOW} [data-t="${t.id}"]`); if (!c) return; const n = document.createElement("div"); n.innerHTML = cell(t); c.className = n.firstChild.className; c.setAttribute("aria-label", n.firstChild.getAttribute("aria-label")); [...c.children].slice(1).forEach((x) => x.remove()); c.append(...[...n.firstChild.children].slice(1)); };
    const give = (t, v) => { if (v === "no" || v === "want") tiy.setMark(t.id, v, undefined, {}, true); else if (tiy.starsOf(t.id) !== v) tiy.setStars(t.id, v, undefined, true);
      last = v; note(t); };
    const note = (t) => { answered.add(t.id); learn(); redraw(t); clearTimeout(late); late = setTimeout(() => renew(d.at()), 700); row(); count(); };
    const shut = () => { if (!open) return; const id = open.id; open = null; at++; box.hidden = true; box.innerHTML = ""; stage.inert = false; stage.querySelector(`${NOW} [data-t="${id}"]`)?.focus({ preventScroll: true }); };
    const soon = () => { const n = at; setTimeout(() => { if (n === at) shut(); }, 260); };   // long enough to see what was chosen
    // The large card: the stars; under them Not for me and My list, or (a series that was seen) how far. Nothing moves when that changes.
    const big = () => { const t = open, v = answer(t), b = (a, ico, x) => `<button type="button" data-a="${a}" aria-pressed="${v === a}">${svg(ico)}${html(x)}</button>`;
      const f = document.activeElement?.closest?.(".gbig [data-star],.gbig [data-a]"), key = f && (f.dataset.star ? `[data-star="${f.dataset.star}"]` : `[data-a="${f.dataset.a}"]`);
      box.setAttribute("aria-label", t.title);
      box.innerHTML = `<div class="gpic"><img src="${img(t, 500)}" alt="" draggable="false"></div><button type="button" class="gclose" data-shut aria-label="${html(w.close)}">${svg(CROSS)}</button>${v ? `<button type="button" class="gclear" data-clear>${html(w.clear)}</button>` : ""}<h2>${html(t.title)}</h2><p>${t.y} &middot; ${html([t.tv ? "Series" : "Film", ...t.g.slice(0, 1)].join(", "))}</p><div class="st5 big">${tiy.st5(tiy.words.of)}</div><div class="gacts"></div>`;
      box.querySelectorAll("[data-star]").forEach((x) => { const k = +x.dataset.star; x.classList.toggle("on", k <= v); x.setAttribute("aria-pressed", String(k === v)); });
      const acts = box.querySelector(".gacts"); if (t.tv && seen(t)) howFar(t, (q) => { box.querySelector("p").innerHTML = `<b>${html(q)}</b>`; }, acts, soon); else acts.innerHTML = b("no", THUMB, w.no) + b("want", SAVED, tiy.words.want);
      box.hidden = false; stage.inert = true; if (!document.querySelector("ion-modal,dialog[open]")) (key && box.querySelector(key) || box.querySelector("[data-shut]")).focus({ preventScroll: true }); };
    // A double tap is one tap, also when the first one opened the large card: its second tap must not hit a star there.
    const again = (e, id) => { const b = tapped, now = Date.now(); if (id) tapped = { id, t: now, x: e.clientX, y: e.clientY }; return now - b.t < 350 && (id ? b.id === id : Math.hypot(e.clientX - b.x, e.clientY - b.y) < 24); };
    box.onclick = (e) => { const x = e.target.closest("button"), t = open; if (!x || !t || again(e)) return;
      if (x.hasAttribute("data-shut")) shut();
      else if (x.hasAttribute("data-clear")) { tiy.setMark(t.id, "", undefined, {}, true); note(t); answered.delete(t.id); shut(); }
      else if (x.dataset.star) { give(t, +x.dataset.star); big(); if (!t.tv) soon(); }
      else if (x.dataset.a) { if (answer(t) !== x.dataset.a) give(t, x.dataset.a); big(); soon(); } };
    box.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); shut(); } };
    const d = deck(stage, { has, card, moved: () => { shut(); setTimeout(row); count(); },
      // On from a page with an answer on it: the others on it were not seen (as a swipe in "One by one"); back can change it.
      pass: (i) => { if (late) renew(i); const left = P[i].filter((t) => !tiy.status(t.id)); if (P[i].some((t) => answered.has(t.id)) && left.length) { left.forEach((t) => tiy.setMark(t.id, "skip", undefined, undefined, true)); learn(); } } });
    changed = (id) => { if (by[id]) redraw(by[id]); if (open?.id === id && document.querySelector("ion-modal,dialog[open]")) big(); };   // changed in the panel with the episodes
    stage.addEventListener("click", (e) => { const c = e.target.closest("[data-t]"); if (!c) return; const t = by[c.dataset.t];
      if (again(e, t.id)) return;
      if (last && quick && !answer(t)) give(t, last); else { open = t; at++; big(); } });
  };

  const one = () => {
    const D = [], used = new Set(); let last = null;
    const pick = () => { const r = T.find((t) => !used.has(t.id) && !starAsked.has(t.id) && tiy.status(t.id) === "seen" && !tiy.starsOf(t.id)); if (r) return r; const l = D[D.length - 1], k = !l ? 0 : tiy.status(l.id) === "seen" ? .22 : -.22;
      let best = null, top = -9; for (const t of T) { if (used.has(t.id) || tiy.status(t.id)) continue; const v = pSeen(t) + (l ? k * near(t, l) : 0); if (v > top) { top = v; best = t; } } return best; };
    const has = (n) => { if (n < 0) return false; while (D.length <= n) { const t = pick(); if (!t) return false; D.push(t); used.add(t.id); } return true; };
    const again = (i) => { D.splice(i + 1).forEach((t) => used.delete(t.id)); has(i + 1); };
    if (!has(0)) { body.innerHTML = `<p class="gend">${html(w.end)}</p>`; step = () => {}; return; }
    const btn = (s, ico, t) => `<button type="button" data-a="${s}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true">${ico}</svg>${html(t)}</button>`;
    body.innerHTML = `<div class="gstage"></div><div class="gmeta"></div><div class="st5 big" data-gstars>${tiy.st5(tiy.words.of)}</div><div class="gacts">${btn("no", THUMB, w.no)}${btn("seen", TICK, tiy.words.seen)}${btn("want", SAVED, tiy.words.want)}</div>${foot}`;
    const far = (t) => { const line = body.querySelector(".gline"), mid = body.querySelector(".gsay"); body.classList.toggle("far", !!t); mid.onclick = null;
      if (!t) { line.textContent = ""; mid.textContent = w.oneHint; } else howFar(t, (q) => { line.innerHTML = `<b>${html(t.title)}</b> <span>${html(q)}</span>`; }, mid); };
    let asks = null; changed = (id) => { if (asks?.id === id) far(asks); };
    const card = (n) => `<div class="big1"><img src="${img(D[n], 500)}" alt="${html(D[n].title)}" draggable="false"></div>`;
    const moved = (i) => { const t = D[i], st = tiy.status(t.id), r = tiy.starsOf(t.id), rate = st === "seen" && !r;
      body.querySelector(".gmeta").innerHTML = `<b>${html(t.title)}</b><span>${t.y} &middot; ${t.tv ? "Series" : "Film"} &middot; ${html(t.g.slice(0, 2).join(", "))}</span><small>${html(rate ? w.rateHint : why(t))}</small>`;
      body.querySelectorAll("[data-gstars] button").forEach((b) => { const k = +b.dataset.star; b.classList.toggle("on", k <= r); b.setAttribute("aria-pressed", String(k === r)); });
      body.querySelectorAll("[data-a]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.a === st)));
      asks = last?.tv && seen(last) ? last : null; far(asks); count(); };
    // Swiped on with no answer: did not see it. It is not asked again; a wrong one can be changed by going back.
    const d = deck(body.querySelector(".gstage"), { has, card, moved, pass: (i) => { const t = D[i]; if (tiy.status(t.id) === "seen") { starAsked.add(t.id); ls.set("sic-asked", [...starAsked]); } if (!tiy.status(t.id)) { tiy.setMark(t.id, "skip", undefined, undefined, true); learn(); again(i); } } });
    const done = () => { const i = d.at(); last = D[i]; learn(); again(i); step(1); };
    body.querySelector("[data-gstars]").onclick = (e) => { const b = e.target.closest("[data-star]"); if (!b) return; const n = +b.dataset.star, t = D[d.at()]; if (tiy.starsOf(t.id) === n) { step(1); return; } tiy.setStars(t.id, n, undefined, true); moved(d.at()); setTimeout(done, 160); };
    body.querySelector(".gacts").onclick = (e) => { const b = e.target.closest("[data-a]"); if (!b) return; const t = D[d.at()]; tiy.setMark(t.id, b.dataset.a, undefined, b.dataset.a !== "seen" && tiy.starsOf(t.id) ? {} : undefined, true); moved(d.at()); setTimeout(done, 160); };
  };

  // How many are marked; and from ten on, six coming titles for this taste.
  const soonBox = document.querySelector("[data-gsoon]"); let drawn = -1;
  const count = () => { const n = tiy.seen(); root.querySelector("[data-gcount]").textContent = `${tiy.words.seen}: ${n}`; if (n < 10 || !list || Math.abs(n - drawn) < 3) return; drawn = n;
    const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }), fix = (g) => (g === "Science-Fiction" || g === "Science Fiction" ? "Sci-fi" : g === "Children" ? "Family" : g);
    const best = list.items.filter((t) => t.pic && !tiy.status(t.id) && !tiy.banned(t.genres.map(slug).join(" "))).map((t) => ({ t, ev: t.events.find((e) => e.date >= tiy.today) })).filter((x) => x.ev)
      .map((x) => ({ ...x, v: pLike({ g: x.t.genres.map(fix), y: +tiy.today.slice(0, 4), tv: x.t.kind === "tv" }) + x.t.rank / 250 })).sort((a, b) => b.v - a.v).slice(0, 6);
    soonBox.querySelector("ul").innerHTML = best.map(({ t, ev }) => `<li class="row"><a href="${html(t.path)}"><span class="pic"><img src="${html(t.pic)}" alt="" loading="lazy" width="342" height="513"></span><span class="txt"><span class="t">${html(t.title)}</span><span class="sub"><b class="tag tag-${html(ev.kind)}">${html(ev.label)}</b></span></span><span class="when"><time datetime="${ev.date}">${day(ev.date)}</time></span></a></li>`).join("");
    soonBox.hidden = !best.length; };

  const mode = (m) => { learn(); root.dataset.mode = m; root.querySelectorAll("[data-gmode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.gmode === m))); ls.set("sic-game", m); (m === "one" ? one : nine)(); };
  go = mode;
  addEventListener("keydown", (e) => { if (document.querySelector("ion-modal,dialog[open]") || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || "")) return; if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); });
  mode(asked || (ls.get("sic-game", "nine") === "one" ? "one" : "nine"));
});
