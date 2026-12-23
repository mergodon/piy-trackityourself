// The game (/game): mark what you have seen, fast. Two ways: nine posters of one year at a time, or one by one with stars.
// Sideways = the next or the previous card, always. Every answer goes through app.js (window.tiy): the same marks as on My list.
// The guess starts from fame only (TMDB votes) and learns from this visitor's own marks: genre, years, film or series, the same film
// series. Two small logistic learners (seen it? likes it?), made again from the marks after each answer; nobody else's data is used.
document.addEventListener("DOMContentLoaded", async () => {
  const root = document.querySelector("[data-game]"), tiy = window.tiy; if (!root || !tiy) return;
  const { ls, html, say } = tiy, w = root.dataset, body = root.querySelector("[data-gbody]");
  let go = null, asked = "";   // a tap on a way to play while the titles still load is kept
  root.querySelectorAll("[data-gmode]").forEach((b) => b.addEventListener("click", () => { asked = b.dataset.gmode; go?.(asked); }));
  const [lib, list] = await Promise.all(["/data/library.json", "/data/list.json"].map((u) => fetch(u).then((r) => r.json()).catch(() => null)).concat(tiy.synced));
  if (!lib) return;
  const SLUG = { "sci-fi": "science-fiction" }, slug = (g) => { const s = g.toLowerCase().replace(/[^a-z0-9]+/g, "-"); return SLUG[s] || s; };
  const T = lib.t.map(([id, title, y, g, pic, votes, set]) => ({ id, title, y, g: g.map((i) => lib.g[i]), pic, votes, set, tv: id.startsWith("tv-") })).filter((t) => !tiy.banned(t.g.map(slug).join(" ")));
  const by = Object.fromEntries(T.map((t) => [t.id, t])), img = (t, n) => `https://image.tmdb.org/t/p/w${n}${t.pic}`;

  const THUMB = '<path d="M17 4v10M17 4H8.500a2 2 0 0 0-2 1.500l-1.900 6.500A2 2 0 0 0 6.500 14.500H11l-.7 3.700a1.900 1.900 0 0 0 3.500 1.200L17 14h3V4z"/>', PLUS = '<path d="M12 5v14M5 12h14"/>';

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
  let changed = () => {}; addEventListener("tiy-mark", (e) => { changed(e.detail); if (farT?.id === e.detail) far(farT); });   // also from the panel
  // A series was marked: how far? All of it, dropped (in which season), or the panel with every episode. In place of the hint.
  let farT = null, rest = "";
  const far = async (t = null, hint = rest) => { rest = hint; farT = t; const line = body.querySelector(".gline"), mid = body.querySelector(".gsay"); body.classList.toggle("far", !!t);
    if (!t) { line.textContent = ""; mid.innerHTML = rest; return; }
    const st = tiy.status(t.id), b = (a, x, on) => `<button type="button" data-far="${a}" aria-pressed="${on}">${html(x)}</button>`, ask = (q) => { line.innerHTML = `<b>${html(t.title)}</b> <span>${html(q)}</span>`; };
    ask(w.far); mid.innerHTML = `<span class="fars">${b("all", tiy.words.all, st === "seen")}${b("drop", tiy.words.dropped, st === "dropped")}${b("eps", w.eps, st === "watching")}</span>`;
    mid.onclick = async (e) => { const x = e.target.closest("[data-far]")?.dataset.far; if (!x) return;
      if (x === "all") tiy.allSeen(t.id); else if (x === "eps") tiy.openTitle(t.id, t.title);
      else if (x === "drop") { const l = await tiy.seasonsOf(t.id); if (farT !== t) return; if (l.length < 2) { tiy.dropAt(t.id, l[0] || 1); return; } ask(w.inSeason); mid.innerHTML = `<span class="fars many">${l.map((s) => b(s, s, false)).join("")}</span>`; }
      else tiy.dropAt(t.id, +x); }; };
  const starAsked = new Set(ls.get("sic-asked", []));   // seen, but no stars yet: "One by one" asks for them first, one time

  const nine = () => {
    const all = [...new Set(T.map((t) => t.y))].sort((a, b) => b - a), of = {}; all.forEach((y) => { of[y] = T.filter((t) => t.y === y); });
    const years = all.filter((y) => of[y].length > 3), P = [], seen = (t) => ["seen", "watching", "dropped"].includes(tiy.status(t.id));   // a page: {y, l}
    const top = (l, f) => l.map((t) => [t, f(t)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]), any = (l) => l[Math.floor(Math.random() * l.length)];
    const shuffle = (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
    // The next nine (mate, 2026-12-23), only titles with no answer yet, in a random order: three close to what was just marked, three
    // of a year that was just marked, three at random. Nothing marked yet: the best known, the newest year (then any year), random.
    const mix = () => { const used = new Set(P.flatMap((p) => p.l.map((t) => t.id))), free = T.filter((t) => !used.has(t.id) && !tiy.status(t.id)), out = [];
      const page = [...P].reverse().find((p) => p.l.some(seen)), picks = page ? page.l.filter(seen) : [], good = picks.filter((t) => { const r = tiy.starsOf(t.id); return !r || r > 2; });
      const take = (l, n) => { for (const t of l) { if (!n) break; if (!out.includes(t)) { out.push(t); n--; } } };
      take(top(free, (t) => pSeen(t) + (good.length ? .6 * Math.max(...good.map((p) => near(t, p))) : 0)), 3);
      const y = picks.length ? any(picks).y : P.length ? any(years) : years[0]; take(top(free, (t) => pSeen(t) - 2 * Math.abs(t.y - y)), 3);
      take(shuffle([...free]), 3); take(free, 9 - out.length);
      return out.length ? { y: 0, l: shuffle(out) } : null; };
    // A tap on a year: its nine best guesses, the marked ones first (so they can be changed); the same year again: its next nine.
    const ofYear = (y) => { const was = new Set(P.filter((p) => p.y === y).flatMap((p) => p.l.map((t) => t.id))), left = of[y].filter((t) => !was.has(t.id));
      return { y, l: top(left.length ? left : of[y], (t) => pSeen(t) + (tiy.status(t.id) === "skip" ? -1 : tiy.status(t.id) ? 1 : 0)).slice(0, 9) }; };
    body.innerHTML = `<div class="gstage"></div><div class="gyears">${[...years].reverse().map((y) => `<button type="button" data-y="${y}" aria-label="${y}"><i></i></button>`).join("")}</div>${foot}`;
    // Not seen: a tap on the poster = seen, 3 stars; under it Not for me and On my list. Seen: a star more, the stars, a star fewer.
    const arrow = (d) => `<path d="${d > 0 ? "M5 15l7-7 7 7" : "M5 9l7 7 7-7"}"/>`, tap = (a, ico, label, more = "") => `<button type="button" data-a="${a}" aria-label="${label}"${more}>${ico && `<svg viewBox="0 0 24 24" aria-hidden="true">${ico}</svg>`}</button>`;
    const face = (t) => { const r = tiy.starsOf(t.id), st = tiy.status(t.id), name = html(t.title), on = (s) => ` aria-pressed="${st === s}"`;
      return !seen(t) ? `${tap("up", "", name)}<div class="two">${tap("no", THUMB, `${name}: ${html(w.no)}`, on("no"))}${tap("want", PLUS, `${name}: ${html(tiy.words.want)}`, on("want"))}</div>`
        : `${tap("up", arrow(1), `${name}: ${html(w.up)}`, r === 5 ? ' aria-disabled="true"' : "")}<div class="rate">${[1, 2, 3, 4, 5].map((k) => `<button type="button" data-a="${k}" class="${k <= r ? "on" : ""}" aria-pressed="${k === r}" aria-label="${name}: ${html(say(tiy.words.of, { n: k }))}">&#9733;</button>`).join("")}</div>${tap("down", arrow(-1), `${name}: ${html(w.down)}`)}`; };
    const look = (t) => (seen(t) ? "on" : tiy.status(t.id) === "no" ? "no" : "");
    const cell = (t) => `<div class="cell ${look(t)}" data-t="${t.id}"><img src="${img(t, 342)}" alt="" draggable="false"><div class="face">${face(t)}</div><small>${t.y}</small></div>`;
    const bars = (i = d.at()) => { const ys = P[i].l.map((t) => t.y), n = Object.fromEntries(years.map((x) => [x, of[x].filter(seen).length])), most = Math.max(5, ...Object.values(n)); body.querySelectorAll("[data-y]").forEach((b) => { const k = +b.dataset.y; b.className = ys.includes(k) ? "now" : n[k] ? "has" : ""; b.firstChild.style.height = `${16 + 84 * n[k] / most}%`; }); };
    const answered = new Set(); let gone = 0, late = 0;
    const has = (n) => { if (n < 0) return false; if (n < P.length) return true; const p = n === P.length && mix(); if (p) P.push(p); return !!p; };
    const card = (n) => `<div class="nine">${P[n].l.map(cell).join("")}</div>`, stage = body.querySelector(".gstage");
    // The page after this one is made again from the new answers, a moment after the last tap (its posters load before the swipe).
    const renew = (i) => { clearTimeout(late); late = 0; if (i !== P.length - 2) return; P.pop(); if (has(i + 1)) stage.children[2].innerHTML = card(i + 1); };
    const d = deck(stage, { has, card, moved: (i) => { bars(i); far(null, `${P[i].y ? `<b data-gyear>${P[i].y}</b>` : ""}${html(w.nineHint)}`); count(); },
      // On from a page with an answer on it: the others on it were not seen (as a swipe in "One by one"); back can change it.
      pass: (i) => { if (late) renew(i); const l = P[i].l, left = l.filter((t) => !tiy.status(t.id)); if (l.some((t) => answered.has(t.id)) && left.length) { left.forEach((t) => tiy.setMark(t.id, "skip", undefined, undefined, true)); learn(); } } });
    const redraw = (t, fresh) => { const c = stage.querySelector(`${NOW} [data-t="${t.id}"]`); if (c) { c.className = `cell ${look(t)}${fresh ? " fresh" : ""}`; c.querySelector(".face").innerHTML = face(t); } return c; };
    changed = (id) => { if (by[id]) redraw(by[id]); };
    body.querySelector(".gstage").addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (!b) return; const c = b.closest("[data-t]"), t = by[c.dataset.t], a = b.dataset.a, was = seen(t);
      if (a === "no" || a === "want") { if (Date.now() - gone < 600) return;   // one tap too many on "a star fewer" is not an answer
        tiy.setMark(t.id, tiy.status(t.id) === a ? "" : a, undefined, undefined, true); }
      else if (a === "up" || a === "down") tiy.nudge(t.id, a === "up" ? 1 : -1);
      else if (tiy.starsOf(t.id) !== +a) tiy.setStars(t.id, +a, undefined, true);
      if (was && !seen(t)) gone = Date.now();
      answered.add(t.id); learn(); redraw(t, !was && seen(t)); clearTimeout(late); late = setTimeout(() => renew(d.at()), 700); if (t.tv && seen(t)) far(t); else far();
      (c.querySelector(`[data-a="${a}"]`) || c.querySelector("[data-a]")).focus({ preventScroll: true }); bars(); count(); });
    body.querySelectorAll("[data-y]").forEach((b) => { b.onclick = () => { P.splice(d.at() + 1); P.push(ofYear(+b.dataset.y)); d.jump(P.length - 1); }; });
  };

  const one = () => {
    const D = [], used = new Set(); let last = null;
    const pick = () => { const r = T.find((t) => !used.has(t.id) && !starAsked.has(t.id) && tiy.status(t.id) === "seen" && !tiy.starsOf(t.id)); if (r) return r; const l = D[D.length - 1], k = !l ? 0 : tiy.status(l.id) === "seen" ? .22 : -.22;
      let best = null, top = -9; for (const t of T) { if (used.has(t.id) || tiy.status(t.id)) continue; const v = pSeen(t) + (l ? k * near(t, l) : 0); if (v > top) { top = v; best = t; } } return best; };
    const has = (n) => { if (n < 0) return false; while (D.length <= n) { const t = pick(); if (!t) return false; D.push(t); used.add(t.id); } return true; };
    const again = (i) => { D.splice(i + 1).forEach((t) => used.delete(t.id)); has(i + 1); };
    if (!has(0)) { body.innerHTML = `<p class="gend">${html(w.end)}</p>`; step = () => {}; return; }
    const btn = (s, ico, t) => `<button type="button" data-a="${s}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true">${ico}</svg>${html(t)}</button>`;
    body.innerHTML = `<div class="gstage"></div><div class="gmeta"></div><div class="st5 big" data-gstars>${tiy.st5(tiy.words.of)}</div><div class="gacts">${btn("no", THUMB, w.no)}${btn("seen", '<path d="M5 12.500l4.500 4.500L19 7"/>', tiy.words.seen)}${btn("want", PLUS, tiy.words.want)}</div>${foot}`;
    changed = () => {};
    const card = (n) => `<div class="big1"><img src="${img(D[n], 500)}" alt="${html(D[n].title)}" draggable="false"></div>`;
    const moved = (i) => { const t = D[i], st = tiy.status(t.id), r = tiy.starsOf(t.id), rate = st === "seen" && !r;
      body.querySelector(".gmeta").innerHTML = `<b>${html(t.title)}</b><span>${t.y} &middot; ${t.tv ? "Series" : "Film"} &middot; ${html(t.g.slice(0, 2).join(", "))}</span><small>${html(rate ? w.rateHint : why(t))}</small>`;
      body.querySelectorAll("[data-gstars] button").forEach((b) => { const k = +b.dataset.star; b.classList.toggle("on", k <= r); b.setAttribute("aria-pressed", String(k === r)); });
      body.querySelectorAll("[data-a]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.a === st)));
      far(last?.tv && ["seen", "watching", "dropped"].includes(tiy.status(last.id)) ? last : null, html(w.oneHint)); count(); };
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
