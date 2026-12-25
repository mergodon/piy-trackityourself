// Track It Yourself: the one script of every page. No third party (consent.js loads Google Analytics, only after a yes). One
// cookie, only after a sign-in: tiy, the session (HttpOnly: this script never sees it).
// localStorage: sic-watch (the ids on the list: status want or watching), sic-marks ({id: watching|seen|dropped|no|skip}; no and skip are the game's:
// "Not for me", did not see it), sic-likes (the hearts), sic-track (the stars and the episodes seen, {id: {r,s,a,e,h}}: worker/account.js TRACK), sic-account (the signed-in email: then the server's list is the truth, read at each page view), sic-voter (a random id, so one browser counts
// once per title), sic-first (the day of the first visit, to count returning visitors), sic-view (grid or list), sic-myview (My list: calendar, month or list), sic-mytab (My list: the open tab), sic-calview (the Calendar: week or month), sic-filters (the filters, per page), sic-genres (the genres Home shows, and the ones shown nowhere), sic-country (Where to watch), piy-strip-closed. My link copies them into an address (/my#take=). The search popup reads /data/list.json and sends its words to /api/find, which stores nothing.
// Signed in, the account keeps the choices too (genres, country, views, filters: CHOICES). sic-dirty and sic-unsent: the choices and the titles not sent yet; sic-nosignin: "No thanks" to the note.
// sessionStorage: tiy-tab (the tab a title page was opened from: it stays lit there).
// The Worker API (worker/index.js, worker/account.js): POST /api/mark, GET /api/watch?ids=, POST /api/hit, /api/me, /api/signin, /api/news.
(() => {
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: nothing kept */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
  };
  const clock = new Date(), today = new Date(clock - clock.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);   // the visitor's own day, not UTC's: in the US the evening is still today
  let voter = ls.get("sic-voter", "");
  if (!/^[a-f0-9]{32}$/.test(voter)) {
    voter = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    ls.set("sic-voter", voter);
  }
  const first = ls.get("sic-first", today);
  ls.set("sic-first", first);
  const watch = new Set(ls.get("sic-watch", []));
  let marks = ls.get("sic-marks", {});
  const likes = new Set(ls.get("sic-likes", []));
  let track = ls.get("sic-track", {});
  const MARKED = ["watching", "seen", "dropped", "no", "skip"], OFF = ["seen", "dropped", "no", "skip"];   // OFF: not on the list
  const status = (id) => marks[id] || (watch.has(id) ? "want" : "");
  const save = () => { ls.set("sic-watch", [...watch]); ls.set("sic-marks", marks); ls.set("sic-likes", [...likes]); ls.set("sic-track", track); };
  const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);

  // Signed in (sic-account): the server's list is the truth; read it at each page view, so a change on another device shows.
  // Back from the emailed link (/my?in=1): this browser's own list joins the account's first (/api/me/merge).
  let acct = ls.get("sic-account", "");
  // Browse was at / until 2026-12-22: a shared filter link of that time still opens its list.
  if (location.pathname === "/" && ["sort", "kind", "mine", "rel", "svc", "gen"].some((k) => new URLSearchParams(location.search).has(k))) {
    location.replace("/browse" + location.search + location.hash); return;
  }
  const signedIn = ["/my", "/account"].includes(location.pathname) ? new URLSearchParams(location.search).get("in") : null;
  // The page can go before the answer comes: sic-pending keeps the step for the next page view.
  if (signedIn === "1" || signedIn === "2") ls.set("sic-pending", signedIn);
  const pending = ls.get("sic-pending", "");
  // What this browser changed and the account does not have yet: sic-dirty (choices) and sic-unsent (titles). A page that closes too
  // early, a slow answer or no network then loses nothing: the next page view sends them, and they win over what the account says.
  // A choice has a name: "sic-view"; the filters have one per page: "sic-filters /browse" ("" = cleared).
  const DEMO = "demo@trackityourself.com";   // many people share it: it keeps no choices
  const CHOICES = ["sic-genres", "sic-country", "sic-view", "sic-calview", "sic-myview"], FILTERS = "sic-filters ";
  const val = (n) => (n.startsWith(FILTERS) ? ls.get("sic-filters", {})[n.slice(FILTERS.length)] || "" : ls.get(n, null));
  const raw = (n) => JSON.stringify(val(n));
  const touched = new Set(), tapped = new Set(), moved = new Set();   // on this page view: choices and titles the visitor changed; choices the account changed
  let sendSoon = 0;
  const sendChoices = async () => {   // true: the account has them all
    clearTimeout(sendSoon);
    const names = ls.get("sic-dirty", []); if (!acct || !names.length) return true;
    const sent = Object.fromEntries(names.map((n) => [n, raw(n)])), set = {};
    names.forEach((n) => { if (n.startsWith(FILTERS)) (set.filters ||= {})[n.slice(FILTERS.length)] = val(n); else set[n.slice(4)] = val(n); });
    const r = await post("/api/me/prefs", { voter, set });
    if (r) ls.set("sic-dirty", ls.get("sic-dirty", []).filter((n) => !r.kept.includes(n.slice(4)) || raw(n) !== sent[n]));   // changed again meanwhile: still to send
    return !!r;
  };
  const changed = (n) => {
    touched.add(n);
    if (!acct || acct === DEMO) return;
    ls.set("sic-dirty", [...new Set([...ls.get("sic-dirty", []), n])]);
    clearTimeout(sendSoon); sendSoon = setTimeout(sendChoices, 500);
  };
  const choose = (k, v) => { const same = raw(k) === JSON.stringify(v); ls.set(k, v); if (!same) changed(k); };
  addEventListener("pagehide", sendChoices);
  // Titles to the server, 200 at a time (a request that outlives its page may hold 64 kB). One title: the answer has its count.
  const state = (id) => ({ id, status: status(id), liked: likes.has(id), track: track[id] || null });
  // Signed out, the stars, the episodes and the game's no and skip stay in this browser; a sign-in takes them along (adopt).
  const wire = (id) => { const x = state(id); if (acct) return x; delete x.track; if (["no", "skip"].includes(x.status)) x.status = ""; return x; };
  const sendMarks = async (ids) => {
    if (acct || pending) ls.set("sic-unsent", [...new Set([...ls.get("sic-unsent", []), ...ids])]);
    let r = null;
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200).map(wire);
      r = await post("/api/mark", part.length === 1 ? { voter, ...part[0] } : { voter, many: part });
      if (!r) continue;
      const same = new Set(part.filter((x) => JSON.stringify(x) === JSON.stringify(wire(x.id))).map((x) => x.id));
      ls.set("sic-unsent", ls.get("sic-unsent", []).filter((id) => !same.has(id)));
    }
    return r;
  };
  const put = (id, s, liked, tr = track[id]) => {
    s === "want" || s === "watching" ? watch.add(id) : watch.delete(id);
    if (MARKED.includes(s)) marks[id] = s; else delete marks[id];
    if (tr && Object.keys(tr).length) track[id] = tr; else delete track[id];
    liked ? likes.add(id) : likes.delete(id);
  };
  // The account's choice wins; one it does not have yet comes from this browser.
  const adoptChoices = (prefs) => {
    if (!prefs) return;   // the demo account
    const dirty = new Set([...ls.get("sic-dirty", []), ...touched]);
    CHOICES.forEach((k) => {
      const v = prefs[k.slice(4)];
      if (dirty.has(k)) return;
      if (v === undefined) { if (val(k) !== null) dirty.add(k); }
      else if (raw(k) !== JSON.stringify(v)) { ls.set(k, v); moved.add(k); }
    });
    const theirs = prefs.filters || {}, here = Object.entries(ls.get("sic-filters", {})), isDirty = ([p]) => dirty.has(FILTERS + p);
    Object.entries(theirs).forEach(([p, q]) => { if (!isDirty([p]) && val(FILTERS + p) !== q) moved.add(FILTERS + p); });
    const all = Object.fromEntries([...here.filter((x) => !isDirty(x)), ...Object.entries(theirs).filter((x) => !isDirty(x)), ...here.filter(isDirty)]
      .reduce((m, [p, q]) => { m.delete(p); return m.set(p, q); }, new Map()));
    const kept40 = Object.entries(all).filter(([, q]) => q).slice(-40);
    ls.set("sic-filters", Object.fromEntries(kept40));
    kept40.forEach(([p]) => { if (!(p in theirs)) dirty.add(FILTERS + p); });
    ls.set("sic-dirty", [...dirty]); sendChoices();
  };
  const clearChoices = () => { [...CHOICES, "sic-filters", "sic-dirty"].forEach(ls.del); touched.clear(); };
  const adopt = (m) => {
    if (acct && m.email !== acct) {   // another account than this browser had: nothing of the first goes into the second
      if (acct !== DEMO) { clearChoices(); CHOICES.forEach((k) => moved.add(k)); }
      ls.del("sic-unsent"); tapped.clear();
    }
    const own = [...new Set([...ls.get("sic-unsent", []), ...tapped])].map(state), joins = !acct && pending === "1";
    const more = joins ? Object.keys({ ...track, ...marks }).filter((id) => (track[id] && !m.tracks?.[id]) || (["no", "skip"].includes(marks[id]) && !m.marks[id] && !m.ids.includes(id))).map(state) : [];
    voter = m.voter; acct = m.email;
    ls.set("sic-voter", voter); ls.set("sic-account", acct);
    watch.clear(); m.ids.forEach((x) => watch.add(x));
    marks = m.marks; track = m.tracks || {}; likes.clear(); m.likes.forEach((x) => likes.add(x));
    own.forEach((x) => put(x.id, x.status, x.liked, x.track || {}));
    more.forEach((x) => put(x.id, status(x.id) || x.status, likes.has(x.id), x.track || {}));
    save(); if (own.length + more.length) sendMarks([...new Set([...own, ...more].map((x) => x.id))]);
    adoptChoices(m.prefs);
  };
  const forget = () => {   // signed out here: a new random id, an empty list, no choices (all of it stays in the account)
    if (acct !== DEMO) clearChoices();   // the demo account keeps no choices: these are the visitor's own
    ls.del("sic-unsent"); tapped.clear();
    voter = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    acct = ""; marks = {}; track = {}; watch.clear(); likes.clear();
    ls.set("sic-voter", voter); ls.set("sic-account", ""); save();
  };
  // Back to a page the browser kept in memory: if the list, the account or a choice changed since, load it again.
  const stamp = () => ["sic-voter", "sic-account", "sic-watch", "sic-marks", "sic-likes", "sic-track", "sic-filters", ...CHOICES].map((k) => localStorage.getItem(k)).join();
  let left = "";
  addEventListener("pagehide", () => { try { left = stamp(); } catch { /* private mode */ } });
  addEventListener("pageshow", (ev) => { try { if (ev.persisted && left !== stamp()) location.reload(); } catch { /* private mode */ } });
  const synced = (acct || pending)   // pending 2: the demo link (no merge: the demo list stays as made)
    ? sendChoices().then(() => fetch("/api/me", { cache: "no-store" })).then(async (r) => {
      if (r.status === 401) { ls.set("sic-pending", ""); ls.del("sic-dirty"); ls.del("sic-unsent"); if (acct) { acct = ""; ls.set("sic-account", ""); } return; }
      if (!r.ok) return;
      let m = await r.json();
      if (pending === "1" && m.voter !== voter) m = await post("/api/me/merge", { from: voter }) || m;
      adopt(m); ls.set("sic-pending", "");
    }).catch(() => {})
    : Promise.resolve();

  // One count per page view: the path, and whether this browser came on an earlier day. Nothing that names a person.
  // tiy-own: this browser came from our own address once; it is never counted again, wherever it is (consent.js: nor by Google).
  if (!ls.get("tiy-own", 0)) post("/api/hit", { path: location.pathname, returning: first < today }).then((r) => { if (r?.own) ls.set("tiy-own", 1); });

  // Prompt It Yourself strip above the bar; it stays at the top while the page scrolls (style.css --sb). One tap closes it for a day.
  const closed = Number(ls.get("piy-strip-closed", 0)) || 0;
  const bar = document.querySelector("header.bar");
  if (bar && Date.now() - closed > 864e5) {
    bar.insertAdjacentHTML("beforebegin", '<div class="piy-strip" role="complementary" aria-label="How this site was made">'
      + '<a href="https://promptityourself.com/?utm_source=trackityourself&amp;utm_medium=referral&amp;utm_campaign=project&amp;utm_content=home-tile" target="_blank" rel="noopener" data-piy-promo>'
      + '<img src="/img/piy-tile.svg" alt="" width="22" height="22"><span>This site was prompted. Want to learn it for free? <b>Learn it &rarr;</b></span></a>'
      + '<button type="button" aria-label="Close" title="Close">&times;</button></div>');
    const strip = bar.previousElementSibling, sb = (h) => { document.documentElement.style.setProperty("--sb", `${h}px`); dispatchEvent(new Event("resize")); };
    sb(strip.offsetHeight);
    strip.querySelector("button").addEventListener("click", () => { ls.set("piy-strip-closed", Date.now()); strip.remove(); sb(0); });
  }

  // "in 3 days" and a poster's "Out Dec 18", drawn here so a page built last night is still right today.
  const day = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  const addDays = (d, n) => new Date(day(d) + n * 864e5).toISOString().slice(0, 10);
  const monday = (d) => addDays(d, -((new Date(day(d)).getUTCDay() + 6) % 7));
  const say = (d, o) => new Date(day(d)).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
  const countdown = (root) => {
    root.querySelectorAll(".cd[data-date]").forEach((el) => {
      const n = Math.round((day(el.dataset.date) - day(today)) / 864e5);
      el.textContent = n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? `in ${n} days` : `${-n} days ago`;
      el.classList.toggle("soon", n >= 0 && n <= 7);
    });
    root.querySelectorAll(".dt[data-date]").forEach((el) => el.classList.toggle("out", day(el.dataset.date) < day(today)));
  };

  // Stars and the Watch button.
  // The visitor's genres (sic-genres; the rule is build.py GENRE_JS): like = what Home shows, ban = shown nowhere.
  let genres = window.tiyGenres?.() || { like: [], ban: [] };
  synced.then(() => { if (moved.has("sic-genres")) genres = window.tiyGenres(); });
  const banned = (gen) => gen.split(" ").some((x) => genres.ban.includes(x));
  const paint = () => {
    const my = document.querySelector("[data-my]");
    if (my) my.textContent = watch.size ? `My list (${watch.size})` : "My list";
    document.querySelectorAll("[data-watch]").forEach((b) => {
    const on = watch.has(b.dataset.watch);
    b.setAttribute("aria-pressed", String(on));
    if (b.classList.contains("star")) b.innerHTML = on ? "&#9733;" : "&#9734;";
    else { b.querySelector(".l").textContent = on ? "On my list" : "Add"; b.setAttribute("aria-label", on ? "On my list" : "Add to my list"); }
    });
    document.querySelectorAll("[data-marks]").forEach((g) => {
      const id = g.dataset.marks;
      g.querySelectorAll("[data-st]").forEach((b) => b.setAttribute("aria-pressed", String(status(id) === b.dataset.st)));
      g.querySelector("[data-like]")?.setAttribute("aria-pressed", String(likes.has(id)));
    });
    document.querySelectorAll("[data-stars]").forEach((g) => {
      const id = g.dataset.stars, wait = g.dataset.from > today, r = starsOf(id, g.dataset.season), sum = g.querySelector("[data-avg]");
      g.classList.toggle("wait", wait);
      g.querySelectorAll("[data-star]").forEach((b) => { const k = +b.dataset.star; b.classList.toggle("on", k <= r); b.setAttribute("aria-pressed", String(k === r)); });
      if (sum) { const s = Object.values(track[id]?.s || {}); sum.hidden = !!r || !s.length; sum.querySelector("b").textContent = s.length ? (s.reduce((a, b) => a + b) / s.length).toFixed(1) : ""; }
    });
  };
  const showCount = (id, n) => document.querySelectorAll(`[data-count="${id}"]`).forEach((el) => {
    el.textContent = n > 0 ? `${n} ${n === 1 ? "person waits" : "people wait"} for this` : "";
  });
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-watch]");
    if (!b) return;
    ev.preventDefault();
    setMark(b.dataset.watch, watch.has(b.dataset.watch) ? "" : "want");
  });
  // A title's status: want or watching put it on the list (the calendar, the feed, the count); seen and dropped take it off.
  // A tap on the status it has already clears it. The heart is apart from the status.
  // "Seen it" on a series: every episode that is out today (track a). tr: the stars and episodes, when they change too.
  // soon (the game): sent with the next ones, 2 seconds after the last tap, not one by one.
  const queue = new Set(); let queued = 0;
  const flush = () => { clearTimeout(queued); const ids = [...queue]; queue.clear(); return ids.length ? sendMarks(ids) : Promise.resolve(null); };
  addEventListener("pagehide", flush);
  const setMark = async (id, s, liked = likes.has(id), tr = track[id], soon = false) => {
    const was = status(id), t = { ...tr };
    if (id.startsWith("tv-") && s !== was && tr === track[id]) {
      if (s === "seen") { t.a = today; delete t.e; }
      else if (was === "seen" && !["watching", "dropped"].includes(s)) { delete t.a; delete t.e; }
    }
    put(id, s, liked, t); tapped.add(id);
    save(); paint(); dispatchEvent(new CustomEvent("tiy-mark", { detail: id }));
    if (filtering && st.mine.size) filter();
    if (soon) { if (acct || s !== "skip" || was) queue.add(id); clearTimeout(queued); queued = setTimeout(flush, 2000); return; }
    const r = await sendMarks([id]);
    if (r) showCount(id, r.count);
  };
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-marks] button"); if (!b || !(b.dataset.st || b.hasAttribute("data-like"))) return;
    const id = b.closest("[data-marks]").dataset.marks;
    if (b.hasAttribute("data-like")) setMark(id, status(id), !likes.has(id));
    else setMark(id, status(id) === b.dataset.st ? "" : b.dataset.st);
  });

  // The stars, 1 to 5: of a title or of one season. A tap on the star it has takes them away. Stars on a title with no status: seen.
  const starsOf = (id, season) => (season ? track[id]?.s?.[season] : track[id]?.r) || 0;
  const setStars = (id, n, season, soon) => {
    const t = { ...track[id] }, v = starsOf(id, season) === n ? 0 : n;
    if (season) { t.s = { ...t.s, [season]: v }; if (!v) delete t.s[season]; if (!Object.keys(t.s).length) delete t.s; } else if (v) t.r = v; else delete t.r;
    const now = status(id), s = v && !["watching", "dropped"].includes(now) ? (season ? now : "seen") : now;
    if (s === "seen" && now !== "seen" && id.startsWith("tv-")) { t.a = today; delete t.e; }
    return setMark(id, s, undefined, t, soon);
  };
  const st5 = (words) => [1, 2, 3, 4, 5].map((k) => `<button type="button" data-star="${k}" aria-pressed="false" aria-label="${words.replace("{n}", k)}">&#9733;</button>`).join("");
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-stars] [data-star]"); if (!b) return;
    const g = b.closest("[data-stars]"); setStars(g.dataset.stars, +b.dataset.star, g.dataset.season);
  });

  // The episodes of a series (/data/tv/<id>.json, from TVmaze: tools/library.py). One fact is kept: which episodes were seen; the
  // status, the count and "Next for you" come from it. All that are out: track a (a day); else track e, "1-3,5" for each season.
  // An old "Seen it" (before the episodes came, 2026-12-23) means: all that were out that day.
  const tvs = {}, getEps = (u) => fetch(u).then((r) => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject(r.status)));
  // a series that is not in our calendar: the server reads its episodes (worker/catalogue.js)
  const tvOf = (id) => tvs[id] ||= (location.pathname.startsWith("/show/") ? Promise.resolve(null) : getEps(`/data/tv/${id}.json`))
    .then((d) => d || getEps(`/api/tv/${id.slice(3)}.json`)).catch(() => { delete tvs[id]; return null; });
  // The titles of these ids from the catalogue, in the shape of list.json; none when the server does not answer.
  const showsOf = async (ids) => {
    const out = [];
    for (let i = 0; i < ids.length; i += 200) out.push(...await fetch(`/api/shows?ids=${ids.slice(i, i + 200).join()}`).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => d.items).catch(() => []));
    return out;
  };
  const seenTo = (id) => track[id]?.a || (status(id) === "seen" && !track[id]?.e ? "2026-12-23" : "");
  const spread = (x) => x.split(",").flatMap((p) => { const [a, b = a] = p.split("-").map(Number); return Array.from({ length: Math.min(b - a + 1, 2000) }, (_, i) => a + i); });
  const pack = (l) => { const o = []; [...l].sort((a, b) => a - b).forEach((n) => { const z = o.at(-1); if (z && z[1] === n - 1) z[1] = n; else o.push([n, n]); }); return o.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(); };
  const outNow = (x) => !!x[2] && x[2] <= today;
  const seenOf = (id, d) => { const a = seenTo(id), e = track[id]?.e || {};   // season -> the numbers seen
    return Object.fromEntries(Object.entries(d.s).map(([s, l]) => { const own = new Set(e[s] ? spread(e[s]) : []); return [s, new Set(l.filter((x) => own.has(x[0]) || (a && x[2] && x[2] <= a)).map((x) => x[0]))]; })); };
  const setSeen = (id, d, now) => {
    const t = { ...track[id] }, all = Object.entries(d.s).flatMap(([s, l]) => l.filter(outNow).map((x) => now[s].has(x[0]))), n = all.filter(Boolean).length;
    delete t.a; delete t.e;
    if (n === all.length && n) t.a = today; else if (n) t.e = Object.fromEntries(Object.entries(now).filter(([, x]) => x.size).map(([s, x]) => [s, pack(x)]));
    const last = Object.entries(d.s).filter(([, l]) => l.some(outNow)).map(([s]) => +s).sort((a, b) => b - a)[0];
    const airs = (d.s[last] || []).some((x) => x[2] > today);   // its season is still coming out: it stays on the list
    setMark(id, !n ? (status(id) === "want" ? "want" : "") : n < all.length && status(id) === "dropped" ? "dropped" : n < all.length || airs ? "watching" : "seen", undefined, t);
  };
  const W = JSON.parse(document.querySelector("[data-trackwords]")?.dataset.trackwords || "{}"), say2 = (s, o) => Object.entries(o).reduce((a, [k, v]) => a.replaceAll(`{${k}}`, v), s || "");
  const html = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const openSeasons = {};
  const drawEps = async (host) => {
    const id = host.dataset.episodes, d = await tvOf(id), out = d && Object.values(d.s).flat().filter(outNow);
    host.hidden = !out?.length; if (host.hidden) return;
    const seen = seenOf(id, d), ss = Object.keys(d.s).map(Number).sort((a, b) => a - b), n = Object.entries(d.s).reduce((a, [s, l]) => a + l.filter((x) => outNow(x) && seen[s].has(x[0])).length, 0);
    const next = ss.flatMap((s) => d.s[s].filter((x) => outNow(x) && !seen[s].has(x[0])).map((x) => [s, x[0]]))[0], open = openSeasons[id] ||= new Set(next && n ? [next[0]] : ss.length === 1 ? ss : []);
    const hearts = new Set(track[id]?.h || []), focus = host.contains(document.activeElement) ? document.activeElement.dataset.k : "";
    host.innerHTML = `<h2>${html(W.h2)}</h2><p class="prog" role="status"><b>${html(say2(W.n, { n, total: out.length }))}</b> <span>${next ? (n ? html(say2(W.next, { s: next[0], n: next[1] })) : "") : html(W.done)}</span></p>`
      + `<div class="progbar"><i style="width:${Math.round(100 * n / out.length)}%"></i></div><p class="small">${html(W.hint)}</p>`
      + ss.map((s) => { const l = d.s[s], o = l.filter(outNow), k = o.filter((x) => seen[s].has(x[0])).length, on = open.has(s);
        return `<div class="season"><div class="shead"><button type="button" data-k="o${s}" data-open="${s}" aria-expanded="${on}">${html(say2(W.season, { n: s }))} <small>${o.length ? `${k} / ${o.length}` : ""}</small></button>`
          + `${o.length ? `<button type="button" class="all" data-k="a${s}" data-allof="${s}" aria-pressed="${k === o.length}">${html(W.all)}</button>` : ""}</div>`
          + (on ? `${o.length ? `<div class="mystars" data-stars="${id}" data-season="${s}" role="group" aria-label="${html(W.stars)}: ${html(say2(W.season, { n: s }))}"><span>${html(W.stars)}</span><span class="st5">${st5(W.of)}</span></div>` : ""}<ol class="eps">${l.map(([x, name, date, score]) => { const is = seen[s].has(x), can = date && date <= today;
            return `<li><button type="button" class="ep" data-k="e${s}.${x}" data-ep="${s}.${x}" aria-pressed="${is}" ${can ? "" : "disabled"}><b>${x}</b><span>${html(name || say2(W.ep, { n: x }))}</span><small>${can ? (score ? `<i aria-hidden="true">&#9733;</i> ${score.toFixed(1)}` : "") : date ? say(date, { month: "short", day: "numeric" }) : ""}</small></button>`
              + `<button type="button" class="eh" data-k="h${s}.${x}" data-eh="${s}.${x}" aria-pressed="${hearts.has(`${s}.${x}`)}" aria-label="${html(W.like)}: ${html(name || say2(W.ep, { n: x }))}" ${can ? "" : "hidden"}>&#9829;</button></li>`; }).join("")}</ol>` : "")
          + "</div>"; }).join("") + `<p class="small">${html(W.credit)} <a href="${html(d.u)}" rel="noopener">TVmaze</a> (<a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="noopener license">CC BY-SA</a>).</p>`;
    if (focus) host.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
    paint();
  };
  const drawAllEps = (id) => document.querySelectorAll("[data-episodes]").forEach((h) => { if (!id || h.dataset.episodes === id) drawEps(h); });
  addEventListener("tiy-mark", (ev) => drawAllEps(ev.detail));
  synced.then(() => drawAllEps());
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-episodes] button"), host = b?.closest("[data-episodes]"); if (!b) return;
    const id = host.dataset.episodes, x = b.dataset, d = await tvOf(id), now = seenOf(id, d);
    if (x.open) { const s = +x.open; openSeasons[id].has(s) ? openSeasons[id].delete(s) : openSeasons[id].add(s); drawEps(host); }
    if (x.allof) { const l = d.s[x.allof].filter(outNow).map((y) => y[0]), full = l.every((y) => now[x.allof].has(y)); l.forEach((y) => (full ? now[x.allof].delete(y) : now[x.allof].add(y))); setSeen(id, d, now); }
    if (x.ep) { const [s, n] = x.ep.split(".").map(Number);
      if (now[s].has(n)) now[s].delete(n); else Object.entries(d.s).forEach(([k, l]) => l.forEach((y) => { if (outNow(y) && (+k < s || (+k === s && y[0] <= n))) now[k].add(y[0]); }));
      setSeen(id, d, now); }
    if (x.eh) { const t = { ...track[id] }, h = new Set(t.h || []); h.has(x.eh) ? h.delete(x.eh) : h.add(x.eh); if (h.size) t.h = [...h]; else delete t.h; setMark(id, status(id), undefined, t); }
  });
  // How far, in one tap (the game): all of it, or dropped in a season (the seasons before it are seen; the panel then opens that one).
  const seasonsOf = async (id) => { const d = await tvOf(id); return d ? Object.keys(d.s).filter((s) => d.s[s].some(outNow)).map(Number).sort((a, b) => a - b) : []; };
  const allSeen = (id) => { const t = { ...track[id], a: today }; delete t.e; return setMark(id, "seen", undefined, t, true); };
  const dropAt = async (id, season) => { const d = await tvOf(id), t = { ...track[id] }; delete t.a; delete t.e;
    const e = Object.fromEntries(Object.entries(d.s).filter(([s, l]) => +s < season && l.some(outNow)).map(([s, l]) => [s, pack(l.filter(outNow).map((x) => x[0]))]));
    if (Object.keys(e).length) t.e = e; openSeasons[id] = new Set([season]); return setMark(id, "dropped", undefined, t, true); };
  // A title with no page of its own (an older one, from the game): its marks, stars and episodes in a panel.
  const openTitle = (id, title) => {
    const n = document.createElement("div"), tv = id.startsWith("tv-"), b = (s, w) => `<button type="button" data-st="${s}" aria-pressed="false"><span>${html(w)}</span></button>`;
    n.className = "titlebox"; n.hidden = true;
    n.innerHTML = `<h2>${html(title)}</h2><div class="mystars" data-stars="${id}" role="group" aria-label="${html(W.stars)}"><span>${html(W.stars)}</span><span class="st5">${st5(W.of)}</span></div>`
      + `<div class="marks pills" data-marks="${id}">${b("want", W.want)}${tv ? b("watching", W.watching) : ""}${b("seen", W.seen)}${b("dropped", W.dropped)}${b("no", W.no)}</div>${tv ? `<section data-episodes="${id}" hidden></section>` : ""}`;
    document.body.append(n); paint(); if (tv) drawEps(n.querySelector("[data-episodes]"));
    return sheet(n, title, () => n.remove());
  };

  // The tabs: the page we are on. A topic page is part of Browse; a title page keeps the tab it was opened from lit.
  const here = location.pathname.replace(/\/$/, "") || "/";
  const navs = [...document.querySelectorAll("[data-nav]")];
  const tab = { get: () => { try { return sessionStorage.getItem("tiy-tab"); } catch { return null; } }, set: (v) => { try { sessionStorage.setItem("tiy-tab", v); } catch { /* private mode */ } } };
  const isTitle = !!document.querySelector("article.title[data-id]");
  const at = navs.some((a) => a.dataset.nav === here) ? here : !document.querySelector(".crumbs") ? null : isTitle ? (navs.some((a) => a.dataset.nav === tab.get()) ? tab.get() : "/browse") : "/browse";
  if (at && !isTitle) tab.set(at);
  navs.find((a) => a.dataset.nav === at)?.setAttribute("aria-current", at === here ? "page" : "true");
  // The back arrow (a phone): the page you came from, where you left it; from outside the site: the page above this one.
  document.querySelector("[data-back]")?.addEventListener("click", (ev) => {
    if (history.length > 1 && document.referrer.startsWith(location.origin + "/")) { ev.preventDefault(); history.back(); }
  });

  // Where to watch (title pages): the country the visitor last opened (sic-country), else the browser's language (en-GB: the UK), else the US.
  const CCS = ["US", "GB", "CA", "AU", "IE"];
  let saved = "";
  const openCountry = () => {
    saved = ls.get("sic-country", "");
    const cc = CCS.includes(saved) ? saved : (navigator.languages || [navigator.language]).map((l) => (String(l).split("-")[1] || "").toUpperCase()).find((c) => CCS.includes(c) && c !== "US");
    if (cc) document.querySelectorAll("#where details.cty").forEach((d) => { d.open = d.dataset.cc === cc; });
  };
  openCountry(); synced.then(() => { if (moved.has("sic-country")) openCountry(); });
  // A tap that opens a country keeps it: the next title page opens there too.
  document.querySelectorAll("#where details.cty > summary").forEach((sm) => sm.addEventListener("click", () => {
    const d = sm.parentElement; setTimeout(() => { if (d.open) choose("sic-country", d.dataset.cc); });
  }));

  // The Filter button opens the filters; "Show", a jump or Escape closes them.
  const fb = document.querySelector(".tools .filterbtn"), panel = document.getElementById("panel");
  // home: where "Show" and a filter that empties the view go. Browse: the top. The Calendar sets its own below: Today.
  let home = () => scrollTo(0, 0);
  // A panel that slides up: Ionic's ion-modal (site/ionic.js, tools/ionic.mjs), loaded at the first tap. The node moves into
  // it and goes back to its place when it closes, so its buttons keep their state. No Ionic (offline): a plain dialog.
  let ionic = null;
  const loadIonic = () => ionic ||= new Promise((ok, no) => {
    const el = Object.assign(document.createElement("script"), { src: "/ionic.js", onload: ok, onerror: () => { ionic = null; el.remove(); no(); } });
    document.head.append(el);
  });
  let closeSheet = null;
  const sheet = async (node, label, after = () => {}) => {
    if (closeSheet) return;
    closeSheet = () => {};   // one at a time, also while it loads
    const mark = document.createComment("sheet"), wrap = document.createElement("div");
    wrap.className = "sheetin ion-content-scroll-host";
    const put = () => { node.replaceWith(mark); wrap.append(node); node.hidden = false; };
    const back = () => { closeSheet = null; node.hidden = true; mark.replaceWith(node); after(); };
    try {
      await loadIonic(); await customElements.whenDefined("ion-modal");
      const m = document.createElement("ion-modal");
      m.className = "sheet"; m.setAttribute("aria-label", label);
      if (innerWidth <= 700) Object.assign(m, { breakpoints: [0, 1], initialBreakpoint: 1, handle: true });
      put(); m.append(wrap); document.body.append(m);
      const esc = (ev) => { if (ev.key === "Escape") m.dismiss(); };   // Ionic's own Escape does nothing while the panel still moves in
      document.addEventListener("keydown", esc);
      m.addEventListener("didDismiss", () => { document.removeEventListener("keydown", esc); back(); setTimeout(() => m.remove(), 50); });   // Ionic puts it back first
      closeSheet = () => m.dismiss();
      await m.present();
    } catch {
      const d = document.createElement("dialog");
      d.className = "appdlg"; d.setAttribute("aria-label", label);
      if (!wrap.contains(node)) put();
      d.append(wrap); document.body.append(d);
      d.addEventListener("close", () => { back(); d.remove(); });
      d.addEventListener("click", (ev) => { if (ev.target === d) d.close(); });
      closeSheet = () => d.close(); d.showModal();
    }
  };

  // The filter panel: over the page on every screen (it was in the sticky row on a laptop: the list showed at its edges).
  if (fb && panel) {
    fb.addEventListener("click", () => { fb.setAttribute("aria-expanded", "true"); sheet(panel, "Filter", () => { fb.setAttribute("aria-expanded", "false"); fb.focus({ preventScroll: true }); }); });
    panel.querySelectorAll("a[href^='#']").forEach((a) => a.addEventListener("click", () => closeSheet?.()));
    panel.querySelector("[data-done]")?.addEventListener("click", () => { closeSheet?.(); home(); });
  }

  // A title's "More" panel: every status, the dates as a calendar file, Share.
  const more = document.querySelector("[data-more]");
  more?.querySelectorAll('[data-ics="[]"]').forEach((b) => { b.hidden = true; });   // no date to come: nothing for a calendar
  document.querySelector("[data-openmore]")?.addEventListener("click", () => sheet(more, more.querySelector("h2").textContent));
  more?.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.st) setTimeout(() => closeSheet?.(), 250);   // the choice shows, then the panel goes
    if (b.dataset.ics) {
      const name = more.querySelector("h2").textContent, id = document.querySelector("article.title").dataset.id, url = location.origin + location.pathname;
      const esc = (x) => String(x).replace(/[\\;,]/g, (c) => "\\" + c), d8 = (d) => d.replace(/-/g, "");
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
      const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Track It Yourself//trackityourself.com//EN",   // the same UIDs as the feed (worker/index.js)
        ...JSON.parse(b.dataset.ics).flatMap((x) => ["BEGIN:VEVENT", `UID:${id}-${x.k}${x.s ? "-s" + x.s : ""}@trackityourself.com`, `DTSTAMP:${stamp}`,
          `DTSTART;VALUE=DATE:${d8(x.d)}`, `DTEND;VALUE=DATE:${d8(addDays(x.d, 1))}`, "TRANSP:TRANSPARENT", `SUMMARY:${esc(`${name}: ${x.l}`)}`, `URL:${url}`, "END:VEVENT"]), "END:VCALENDAR"];
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar" })), download: `${location.pathname.split("/").pop()}.ics` });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    if (b.hasAttribute("data-share")) {
      const url = document.querySelector('link[rel="canonical"]').href, label = b.querySelector("span");
      if (navigator.share) navigator.share({ title: document.title, url }).catch(() => {});
      else navigator.clipboard.writeText(url).then(() => { label.textContent = "The link is copied."; }).catch(() => prompt("Copy the link:", url));
    }
  });

  // Grid (posters) or list (rows): the same markup, one class on .cal. A choice kept in this browser.
  const cal = document.querySelector(".cal");
  const view = (v) => {
    cal.classList.toggle("grid", v === "grid");
    document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
  };
  if (cal && !cal.classList.contains("radar")) {   // the Calendar is always rows
    document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => { view(b.dataset.view); choose("sic-view", b.dataset.view); }));
    const kept = () => view(ls.get("sic-view", "grid") === "list" ? "list" : "grid");
    kept(); synced.then(() => { if (moved.has("sic-view")) kept(); });
  }
  document.querySelectorAll("[data-showall]").forEach((b) => b.addEventListener("click", () => b.closest("section").classList.add("open", "opened")));

  // The week strip (the Calendar, My list): seven days, a dot under a day with titles, the day at the top of the list lit.
  // It reads the day sections of root ([data-day]); a tap on a day, the arrows or a swipe scroll the list there.
  const CHEV = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const weekStrip = (host, root) => {
    let cur = today, hold = 0, drawn = "";
    const secs = () => [...root.querySelectorAll("[data-day]:not([hidden])")];
    const tools = document.querySelector(".tools");
    const under = () => (tools && tools.offsetParent ? tools : host).offsetHeight + (tools && tools.offsetParent ? parseFloat(getComputedStyle(tools).top) || 0 : parseFloat(getComputedStyle(host).top) || 0);
    const draw = () => {
      const ds = secs().filter((x) => x.querySelector("li.row:not([hidden])")).map((x) => x.dataset.day), all = new Set(ds), mon = monday(cur);
      const key = mon + cur + ds.length + ds[0] + ds.at(-1);
      if (key === drawn) return; drawn = key;
      const end = addDays(mon, 6), prev = ds.some((d) => d < mon), next = ds.some((d) => d > end);
      host.innerHTML = `<div class="wh"><b>${say(cur, { month: "long", year: "numeric" })}</b><button type="button" data-wk="-1" aria-label="The week before"${prev ? "" : " disabled"}>${CHEV("M15 5l-7 7 7 7")}</button>`
        + `<button type="button" data-wk="1" aria-label="The next week"${next ? "" : " disabled"}>${CHEV("M9 5l7 7-7 7")}</button></div><div class="wd">`
        + [0, 1, 2, 3, 4, 5, 6].map((i) => { const d = addDays(mon, i), has = all.has(d);
          return `<button type="button" data-to="${d}" class="${has ? "dot" : ""}${d === today ? " today" : ""}"${d === cur ? ' aria-current="date"' : ""}${has || d === today ? "" : " disabled"} aria-label="${say(d, { weekday: "long", month: "long", day: "numeric" })}"><small>${say(d, { weekday: "short" })}</small><b>${+d.slice(8)}</b></button>`; }).join("") + "</div>";
    };
    const to = (d) => {
      const list = secs(), x = list.find((el) => el.dataset.day >= d) || list.at(-1); if (!x) return;
      cur = x.dataset.day; hold = Date.now() + 400; draw();   // the last days cannot reach the top: the tap decides, not the place
      scrollTo({ top: Math.max(0, x.getBoundingClientRect().top + scrollY - under()) });
    };
    const step = (n) => {   // the next (or the last) week that has titles
      const ds = secs().filter((x) => x.querySelector("li.row:not([hidden])")).map((x) => x.dataset.day), mon = monday(cur);
      const w = n > 0 ? ds.find((d) => d > addDays(mon, 6)) : ds.filter((d) => d < mon).at(-1);
      if (w) to(n > 0 ? w : ds.find((d) => d >= monday(w)));
    };
    host.addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      const again = b.dataset.wk ? `[data-wk="${b.dataset.wk}"]` : `[data-to="${b.dataset.to}"]`;
      b.dataset.wk ? step(+b.dataset.wk) : to(b.dataset.to);
      host.querySelector(again)?.focus({ preventScroll: true });   // redrawn: the keyboard stays on the same button
    });
    let x0 = null;
    host.addEventListener("touchstart", (ev) => { x0 = ev.touches[0].clientX; }, { passive: true });
    host.addEventListener("touchend", (ev) => { const dx = ev.changedTouches[0].clientX - (x0 ?? ev.changedTouches[0].clientX); x0 = null; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); }, { passive: true });
    let tick = 0;
    const follow = () => {
      tick = 0;
      if (Date.now() < hold || !host.offsetParent) return;
      const line = under() + 8; let c = null;
      for (const el of secs()) { if (el.getBoundingClientRect().top > line) break; c = el.dataset.day; }
      cur = c || secs()[0]?.dataset.day || today; draw();
    };
    addEventListener("scroll", () => { tick ||= requestAnimationFrame(follow); }, { passive: true });
    const size = () => document.documentElement.style.setProperty("--wk", `${Math.floor(host.getBoundingClientRect().height)}px`);
    new ResizeObserver(size).observe(host);
    draw(); size();
    return { to, draw: () => { drawn = ""; draw(); size(); } };
  };
  // One month as a grid, Monday first (a laptop). items: [{date, href, pic, title, label, kind}]; cap: titles in a day before "n more".
  const monthGrid = (m, items, cap = 99) => {
    const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const start = monday(m + "-01"), out = [];
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i);
      if (i % 7 === 0 && d.slice(0, 7) > m) break;
      if (d.slice(0, 7) !== m) { out.push('<div class="d off"></div>'); continue; }
      const xs = items.filter((x) => x.date === d);
      out.push(`<div class="d${d === today ? " today" : ""}${d < today ? " past" : ""}"><span class="n">${+d.slice(8)}</span>`
        + xs.slice(0, cap).map((x) => `<a class="ev tag-${esc(x.kind)}" href="${esc(x.href)}" title="${esc(x.title)}, ${esc(x.label)}">${x.pic ? `<img src="${esc(x.pic)}" alt="" loading="lazy" width="46" height="69">` : ""}<span>${esc(x.title)}</span><small>${esc(x.label)}</small></a>`).join("")
        + (xs.length > cap ? `<button type="button" class="moreday" data-to="${d}">${xs.length - cap} more</button>` : "") + "</div>");
    }
    return `<div class="wk">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<span>${say(addDays(start, i), { weekday: "short" })}</span>`).join("")}</div><div class="days">${out.join("")}</div>`;
  };
  const wideScreen = () => matchMedia("(min-width:900px)").matches;

  // Browse (/browse), the Calendar (/radar) and the topic pages: the filters and the sort. They live in the address (a reload or a
  // shared link shows the same list) and, per page, in this browser (sic-filters: {path: query}): a new visit to a page
  // with no filters in its address gets the ones it had last time. "Clear all" empties them.
  try { localStorage.removeItem("sic-filter"); } catch { /* an old key */ }
  const kept = ls.get("sic-filters", {});
  if (kept["/"]) { kept["/browse"] ??= kept["/"]; delete kept["/"]; ls.set("sic-filters", kept); }   // Browse was at / until 2026-12-22
  let lastKept = null;   // null: the page fills itself, that is not a choice of the visitor
  const keepFilters = (query) => {
    if (query === lastKept) return;   // a redraw, not a new choice
    const own = lastKept !== null;
    lastKept = query;
    const all = ls.get("sic-filters", {});
    if ((all[location.pathname] || "") === query) return;
    delete all[location.pathname];
    if (query) all[location.pathname] = query;
    ls.set("sic-filters", Object.fromEntries(Object.entries(all).slice(-40)));   // the 40 pages changed last
    if (own) changed(FILTERS + location.pathname);
  };
  const norm = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  // st.sort: one of the page's orders (data-sort on .cal is its default). The rest are sets: several values at once,
  // OR inside one filter (Series or Films), AND between filters (Films on Netflix). "Mine" narrows any of them.
  const MULTI = ["kind", "mine", "rel", "svc", "gen"];
  const st = { sort: "", ...Object.fromEntries(MULTI.map((k) => [k, new Set()])) };
  // The known values of each setting, and their names, from the page itself: a value from the address must be one of them.
  const known = {};
  document.querySelectorAll("button[data-f], button[data-m]").forEach((el) => {
    (known[el.dataset.f || el.dataset.m] ||= new Map()).set(el.dataset.v, el.textContent.replace("\u2605", "").trim());
  });
  const def = cal?.dataset.sort || "date";
  let ranked = null;   // Top: one list, made at the first use, one row per title, the highest rating first
  const byTrend = () => {
    if (ranked) return ranked;
    const seen = new Set(), rows = [];
    cal.querySelectorAll("section:not(.ranked) li.row").forEach((li) => { if (!seen.has(li.dataset.id)) { seen.add(li.dataset.id); rows.push(li); } });
    rows.sort((x, y) => (+y.dataset.score) - (+x.dataset.score));
    cal.insertAdjacentHTML("afterbegin", '<section class="ranked" id="by-trend"><h2>By trend rating <small></small></h2><ol class="list"></ol></section>');
    ranked = cal.firstElementChild;
    const ol = ranked.querySelector("ol");
    // From HTML text, not cloneNode: a cloned <img> starts its download before it is in the page, so loading="lazy" never
    // works and a phone loaded every poster of the list (6 MB). Parsed HTML is inert until it is in the page.
    ol.insertAdjacentHTML("beforeend", rows.map((li) => li.outerHTML).join(""));
    ol.querySelectorAll(".more").forEach((li) => li.classList.remove("more"));
    countdown(ranked); paint();
    return ranked;
  };
  // Trend or Date inside each group: the rows move, the groups stay in time order. data-i keeps the date order.
  cal?.querySelectorAll("section .list").forEach((ul) => ul.querySelectorAll(":scope > li.row").forEach((li, i) => { li.dataset.i = i; }));
  const reorder = (by) => cal.querySelectorAll("section:not(.ranked) .list").forEach((ul) => {
    const rows = [...ul.querySelectorAll(":scope > li.row")];
    rows.sort(by === "trend" ? (x, y) => (+y.dataset.score) - (+x.dataset.score) || x.dataset.i - y.dataset.i : (x, y) => x.dataset.i - y.dataset.i);
    rows.forEach((li, i) => { ul.append(li); if (ul.closest(".past")) li.classList.toggle("more", i >= 5); });   // "Just out": its first five
  });
  let order = null, redraw = () => {};   // redraw: the Calendar's week strip and month grid follow the filters
  const apply = (push) => {
    const by = st.sort || def;
    if (by === "top") byTrend();
    if (by !== "top" && by !== order) reorder(by);
    order = by;
    const has = (k, v) => !st[k].size || v.split(" ").some((x) => st[k].has(x));
    const filtered = MULTI.some((k) => st[k].size);
    let total = 0;
    const ids = new Set();
    cal.querySelectorAll("section").forEach((s) => {
      const isRanked = s.classList.contains("ranked");
      if (isRanked !== (by === "top")) { s.hidden = true; return; }
      let n = 0;
      s.querySelectorAll("li.row").forEach((li) => {
        const d = li.dataset;
        const show = !banned(d.gen) && (!st.mine.size || watch.has(d.id)) && has("kind", d.kind) && has("rel", d.ev) && has("svc", d.svc) && has("gen", d.gen);
        li.hidden = !show; n += show;
        if (show) ids.add(d.id);
      });
      s.hidden = !n && !s.classList.contains("now"); total += n;   // the Calendar's Today stays, empty or not
      if (s.classList.contains("past")) s.classList.toggle("open", filtered || s.classList.contains("opened"));
      const c = s.querySelector("h2 small");
      if (c) { c.dataset.all ??= c.textContent; c.textContent = filtered || isRanked || genres.ban.length ? n : c.dataset.all; }
    });
    // The panel and the button say what is on.
    document.querySelectorAll("button[data-f]").forEach((b) => b.setAttribute("aria-pressed", String(by === b.dataset.v)));
    document.querySelectorAll("button[data-m]").forEach((b) => b.setAttribute("aria-pressed", String(st[b.dataset.m].has(b.dataset.v))));
    document.querySelectorAll("[data-count]").forEach((el) => { el.textContent = st[el.dataset.count]?.size || ""; });
    document.querySelectorAll(".jump a").forEach((a) => { a.hidden = !!document.getElementById(a.hash.slice(1))?.hidden; });
    cal.querySelectorAll(".mo").forEach((p) => {   // a month with nothing (left) says so: it never just goes missing
      let has = false;
      for (let x = p.nextElementSibling; x && !x.classList.contains("mo"); x = x.nextElementSibling) if (x.querySelector("li.row:not([hidden])")) { has = true; break; }
      p.textContent = has ? p.dataset.name : p.dataset.none; p.classList.toggle("none", !has);
    });
    redraw();
    const jb = document.querySelector(".jumpbox"); if (jb) jb.hidden = by === "top";
    const on = MULTI.flatMap((k) => [...st[k]].map((v) => [k, v]));
    // A chip for each filter that is on, except the quick ones: their own button already shows it pressed.
    const chips = on.filter(([k, v]) => !document.querySelector(`.quick button[data-m="${k}"][data-v="${CSS.escape(v)}"]`));
    const tag = document.querySelector(".filterbtn [data-active]"); if (tag) tag.textContent = on.length ? String(on.length) : "";
    const nEl = document.querySelector("[data-n]"); if (nEl) nEl.textContent = `${ids.size} ${ids.size === 1 ? "title" : "titles"}`;
    const row = document.querySelector("[data-chips]");
    if (row) {
      row.hidden = !chips.length;
      row.replaceChildren(...chips.map(([k, v]) => {
        const label = known[k].get(v), b = document.createElement("button"), x = document.createElement("span");
        b.type = "button"; b.dataset.unset = k; b.dataset.v = v; b.setAttribute("aria-label", `Remove ${label}`); b.textContent = `${label} `;
        x.setAttribute("aria-hidden", "true"); x.textContent = "\u00d7"; b.append(x);
        return b;
      }));
    }
    const empty = document.querySelector(".empty"), nohit = document.querySelector(".nohit");
    const mineEmpty = st.mine.size > 0 && !watch.size;
    if (empty) empty.hidden = !mineEmpty;
    if (nohit) nohit.hidden = total > 0 || mineEmpty;
    // The address keeps the state: Back works, a link can be shared.
    const u = new URLSearchParams(), q = new URLSearchParams(location.search).get("q");
    if (q) u.set("q", q);   // a search link (/?q=) keeps its query: the popup shows it
    if (st.sort && st.sort !== def) u.set("sort", st.sort);
    MULTI.forEach((k) => { if (st[k].size) u.set(k, [...st[k]].join(",")); });
    dispatchEvent(new Event("resize"));   // the chips row changed the tools' height: what is measured from it follows
    const query = u.toString().replace(/%2C/g, ",");
    const own = new URLSearchParams(query); own.delete("q");   // a search is not a filter: not kept
    keepFilters(own.toString().replace(/%2C/g, ","));
    const url = location.pathname + (query ? "?" + query : "") + location.hash;
    if (url !== location.pathname + location.search + location.hash) history[push ? "pushState" : "replaceState"](null, "", url);
  };
  // A filter tap keeps the rows you look at where they are: the rows above them come and go, the page must not jump.
  // The first row or group heading in view that the filter keeps stays still. On a phone the open panel covers most of the
  // screen: the strip under it is too thin to look at, so the first one kept on the screen (under the panel) stays.
  // None kept on the screen: the first one below; none at all: home.
  // The browser's own scroll anchoring is off meanwhile, so it does not move it twice.
  const keep = (fn) => {
    const line = document.querySelector(".tools")?.getBoundingClientRect().bottom || 0;
    const near = [...cal.querySelectorAll("section > h2, li.row")].filter((li) => li.offsetParent)   // a heading counts: Today stays
      .map((li) => [li, li.getBoundingClientRect().top]).filter(([li, y]) => y + li.offsetHeight > 0);
    const seen = near.filter(([li, y]) => y + li.offsetHeight > line && y < innerHeight);
    const html = document.documentElement;
    html.style.overflowAnchor = "none";
    fn();
    const kept = ([li]) => li.offsetParent;
    const thin = innerHeight - line < innerHeight / 3;
    const [a, y] = (thin ? near.filter(([, y]) => y >= 0 && y < innerHeight) : seen).find(kept) || near.find(kept) || [];
    if (a) scrollBy(0, a.getBoundingClientRect().top - y); else home();
    requestAnimationFrame(() => { html.style.overflowAnchor = ""; });
  };
  // The Calendar opens at Today (unless the address names a day); the Today button comes back when Today is out of view.
  // The page is built once a night: after midnight its "Today" is yesterday. The browser names the days again.
  const built = document.querySelector(".radar .now");
  if (built && built.dataset.day !== today) {
    document.querySelectorAll(".radar [data-day]").forEach((x) => {
      const d = x.dataset.day, h = x.querySelector("h2");
      x.classList.toggle("was", d < today); x.classList.toggle("now", d === today);
      h.firstChild.textContent = `${{ [today]: "Today", [addDays(today, 1)]: "Tomorrow", [addDays(today, -1)]: "Yesterday" }[d] || say(d, { weekday: "long" })} `;
    });
    if (!document.querySelector(".radar .now")) ([...document.querySelectorAll(".radar [data-day]")].find((x) => x.dataset.day > today) || built).classList.add("now");   // nothing today: the next day with a title
    if (built.querySelector(".nothing")) built.remove();
  }
  const now = document.querySelector(".radar .now"), toToday = document.querySelector(".totoday");
  if (now) {
    const strip = weekStrip(document.querySelector("[data-week]"), cal), grid = document.querySelector("[data-monthview]");
    let month = today.slice(0, 7), calview = "week";
    const drawMonth = () => {
      const items = [...cal.querySelectorAll("li.row:not([hidden])")].map((li) => ({ date: li.closest("[data-day]").dataset.day, href: li.querySelector("a").getAttribute("href"),
        pic: li.querySelector("img")?.getAttribute("src"), title: li.querySelector(".t").textContent, label: li.querySelector(".tag").textContent, kind: li.dataset.ev }));
      const ms = [...cal.querySelectorAll(".mo")].map((p) => p.dataset.month), i = ms.indexOf(month);
      grid.innerHTML = `<section class="month"><div class="wh"><h2>${say(month + "-01", { month: "long", year: "numeric" })}</h2>`
        + `<button type="button" data-mon="${ms[i - 1] || ""}" aria-label="The month before"${i > 0 ? "" : " disabled"}>${CHEV("M15 5l-7 7 7 7")}</button>`
        + `<button type="button" data-mon="${ms[i + 1] || ""}" aria-label="The next month"${i < ms.length - 1 ? "" : " disabled"}>${CHEV("M9 5l7 7-7 7")}</button></div>${monthGrid(month, items, 4)}</section>`;
    };
    const setCal = (v, keepIt) => {
      calview = v === "month" && wideScreen() ? "month" : "week";
      document.body.classList.toggle("monthly", calview === "month");
      grid.hidden = calview !== "month";
      document.querySelectorAll("[data-calview]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.calview === calview)));
      if (keepIt) choose("sic-calview", calview);
      if (calview === "month") { drawMonth(); scrollTo(0, 0); } else strip.draw();
    };
    redraw = () => { strip.draw(); if (calview === "month") drawMonth(); };
    document.querySelectorAll("[data-calview]").forEach((b) => b.addEventListener("click", () => { setCal(b.dataset.calview, true); if (calview === "week") strip.to(today); }));
    grid.addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      if (b.dataset.mon) { month = b.dataset.mon; drawMonth(); }
      if (b.dataset.to) { setCal("week", true); strip.to(b.dataset.to); }
    });
    addEventListener("resize", () => { if (calview === "month" && !wideScreen()) { setCal("week"); strip.to(today); } });
    home = () => { if (calview === "week") strip.to(today); };
    setCal(ls.get("sic-calview", "week"));
    synced.then(() => { if (!moved.has("sic-calview")) return; setCal(ls.get("sic-calview", "week")); if (!document.getElementById(location.hash.slice(1))) home(); });
    if (!document.getElementById(location.hash.slice(1))) requestAnimationFrame(home);
    toToday?.addEventListener("click", (ev) => { ev.preventDefault(); if (calview === "month") { month = today.slice(0, 7); drawMonth(); } else strip.to(today); });
    const mark = () => { const b = now.getBoundingClientRect(); toToday?.classList.toggle("show", calview === "week" && (b.bottom < 0 || b.top > innerHeight)); };
    addEventListener("scroll", mark, { passive: true });
    setTimeout(mark, 50);
  }

  const filter = () => apply(false);
  const filtering = !!(cal && document.querySelector("[data-done]"));
  if (filtering) {
    // No filter in the address: the ones this page had last time, in this browser.
    const bare = !["sort", ...MULTI].some((k) => new URLSearchParams(location.search).has(k));
    const fill = () => {
      const u = new URLSearchParams(location.search); ["sort", ...MULTI].forEach((k) => u.delete(k));
      new URLSearchParams(val(FILTERS + location.pathname)).forEach((v, k) => u.set(k, v));
      const q = u.toString().replace(/%2C/g, ",");
      history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash);
    };
    if (bare && kept[location.pathname]) fill();
    const read = () => {
      const u = new URLSearchParams(location.search), sort = u.get("sort") || "";
      st.sort = known.sort?.has(sort) ? sort : "";
      MULTI.forEach((k) => { st[k] = new Set((u.get(k) || "").split(",").filter((v) => known[k]?.has(v))); });   // an unknown value: ignored
      document.querySelectorAll("details[data-fold]").forEach((d) => { if (st[d.dataset.fold].size) d.open = true; });
    };
    read();
    document.querySelectorAll("button[data-f]").forEach((b) => b.addEventListener("click", () => keep(() => { st.sort = b.dataset.v; apply(true); })));
    document.querySelectorAll("button[data-m]").forEach((b) => b.addEventListener("click", () => keep(() => {
      const set = st[b.dataset.m]; set.has(b.dataset.v) ? set.delete(b.dataset.v) : set.add(b.dataset.v); apply(true);
    })));
    document.querySelectorAll("[data-reset]").forEach((b) => b.addEventListener("click", () => keep(() => { MULTI.forEach((k) => st[k].clear()); apply(true); })));
    document.querySelector("[data-chips]")?.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-unset]"); if (b) keep(() => { st[b.dataset.unset].delete(b.dataset.v); apply(true); });
    });
    addEventListener("popstate", () => { read(); apply(false); });
    apply(false);
    synced.then(() => {   // the account has other filters for this page
      const n = FILTERS + location.pathname;
      if (bare && moved.has(n) && !touched.has(n)) keep(() => { fill(); read(); lastKept = null; apply(false); });
    });
  }

  // Home's changing picture: the 10 best trending titles, one at a time. It moves by itself every 6 seconds, until the visitor
  // takes over (a swipe, a dot, Pause); never for a visitor who asked the device for less motion.
  const tops = document.querySelector("[data-tops]");
  let startTops = () => {};
  if (tops) {
    const host = tops.querySelector(".slides"), nav = tops.querySelector(".topnav"), btn = nav.querySelector("[data-pause]"), dots = nav.querySelector("[data-dots]");
    const pauseWord = btn.getAttribute("aria-label");
    let list = [], at = 0, timer = 0, playing = !matchMedia("(prefers-reduced-motion: reduce)").matches, over = false;
    const show = (i) => {
      at = i;
      [...dots.children].forEach((d, n) => (n === i ? d.setAttribute("aria-current", "true") : d.removeAttribute("aria-current")));
      const next = list[(i + 1) % list.length]?.querySelector("img"); if (next) next.loading = "eager";   // there before it slides in
    };
    const go = (i) => host.scrollTo({ left: list[i].offsetLeft - list[0].offsetLeft, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    const play = (on) => { playing = on; btn.classList.toggle("stopped", !on); btn.setAttribute("aria-label", on ? pauseWord : btn.dataset.play); };
    startTops = () => {
      list = [...host.querySelectorAll(".tophero")].filter((x) => x.offsetParent);
      tops.hidden = !list.length; nav.hidden = list.length < 2;
      dots.replaceChildren(...list.map((x, i) => {
        const d = document.createElement("button"); d.type = "button"; d.setAttribute("aria-label", x.querySelector("strong").textContent);
        d.addEventListener("click", () => { play(false); go(i); }); return d;
      }));
      host.scrollTo({ left: 0, behavior: "instant" }); if (list.length) show(0);
      clearInterval(timer);
      timer = setInterval(() => { if (playing && !over && !document.hidden && list.length > 1 && host.getBoundingClientRect().bottom > 0) go((at + 1) % list.length); }, 6000);
    };
    host.addEventListener("scroll", () => { const i = Math.round(host.scrollLeft / (host.clientWidth || 1)); if (i !== at && list[i]) show(i); }, { passive: true });
    ["touchstart", "wheel", "keydown"].forEach((n) => host.addEventListener(n, (ev) => { if (n !== "wheel" || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) play(false); }, { passive: true }));
    tops.addEventListener("pointerenter", (ev) => { over = ev.pointerType === "mouse"; }); tops.addEventListener("pointerleave", () => { over = false; });
    tops.addEventListener("focusin", (ev) => { if (ev.target.matches(":focus-visible")) over = true; }); tops.addEventListener("focusout", () => { over = false; });
    btn.addEventListener("click", () => play(!playing));
    play(playing); startTops();
  }

  // "Your genres" on Home. With a choice, the rows and the pictures come from /data/home.json, which has all of them: the page
  // itself has the first posters only.
  const gbox = document.querySelector("[data-genres]");
  if (gbox) {
    let all = null;
    const draw = async () => {
      const n = genres.like.length + genres.ban.length;
      const gn = document.querySelector("[data-gn]"); if (gn) gn.textContent = n || "";
      document.querySelectorAll("[data-gval]").forEach((el) => {   // Settings: the choice in words
        el.textContent = genres[el.dataset.gval].map((v) => gbox.querySelector(`[data-g="like"][data-v="${v}"]`)?.textContent).filter(Boolean).join(", ") || el.dataset.zero; });
      gbox.querySelectorAll("[data-g]").forEach((b) => b.setAttribute("aria-pressed", String(genres[b.dataset.g].includes(b.dataset.v))));
      if (!tops || (!n && !all)) return;   // Settings has no rows to fill
      try { all ||= await fetch("/data/home.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }); } catch { all = null; }   // offline: the page's own posters, hidden by the same rule
      const gen = (h) => /data-gen="([^"]*)"/.exec(h)[1], ok = (h) => !banned(gen(h)), wanted = (h) => ok(h) && (!genres.like.length || gen(h).split(" ").some((x) => genres.like.includes(x)));
      if (all) {
        tops.querySelector(".slides").innerHTML = all.slides.filter(wanted).slice(0, 10).join("");
        document.querySelectorAll("[data-rail]").forEach((s) => {
          const rows = all.rails[s.dataset.rail] || [];
          s.querySelector(".list").innerHTML = rows.filter(wanted).slice(0, 14).join("");
          s.querySelector("h2 a").textContent = `All ${rows.filter(ok).length} \u203a`;
        });
      }
      let some = false;
      document.querySelectorAll("[data-rail]").forEach((s) => { s.hidden = false; s.hidden = ![...s.querySelectorAll("li.row")].some((li) => li.offsetParent); some ||= !s.hidden; });
      document.querySelector("[data-nogenre]").hidden = some;
      countdown(document.querySelector("main")); paint(); startTops();
    };
    const save = () => { choose("sic-genres", genres); genres = window.tiyGenres(); draw(); };
    document.querySelectorAll("[data-opengenres]").forEach((b) => b.addEventListener("click", async () => {
      await sheet(gbox, gbox.querySelector("h2").textContent, () => b.focus({ preventScroll: true }));
      if (b.dataset.opengenres === "ban") gbox.querySelector('[data-gh="ban"]').scrollIntoView({ block: "start" });
    }));
    gbox.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-g]");
      if (ev.target.closest("[data-gdone]")) { closeSheet?.(); return; }
      if (ev.target.closest("[data-gclear]")) { genres = { like: [], ban: [] }; save(); return; }
      if (!b) return;
      const k = b.dataset.g, other = k === "like" ? "ban" : "like", v = b.dataset.v, on = genres[k].includes(v);
      genres[k] = on ? genres[k].filter((x) => x !== v) : [...genres[k], v];
      genres[other] = genres[other].filter((x) => x !== v);   // one group at a time
      save();
    });
    draw(); synced.then(() => { if (moved.has("sic-genres")) draw(); });
  }

  // Settings (/account): how pages open. The same keys the pages themselves write when a visitor changes a view.
  const setBtns = document.querySelectorAll("[data-set]"), unset = { "sic-view": "grid", "sic-calview": "week", "sic-myview": "cal" };
  const drawSet = () => setBtns.forEach((b) => b.setAttribute("aria-pressed", String(ls.get(b.dataset.set, unset[b.dataset.set]) === b.dataset.v)));
  setBtns.forEach((b) => b.addEventListener("click", () => { choose(b.dataset.set, b.dataset.v); drawSet(); }));
  if (setBtns.length) { drawSet(); addEventListener("pageshow", drawSet); synced.then(drawSet); }
  const setCc = document.querySelector("[data-setcountry]");
  if (setCc) { setCc.value = CCS.includes(saved) ? saved : ""; setCc.addEventListener("change", () => choose("sic-country", setCc.value));
    synced.then(() => { if (moved.has("sic-country")) setCc.value = ls.get("sic-country", ""); }); }
  const cr = document.querySelector("[data-consent-row]"); if (cr) cr.hidden = window.tiyConsent?.state === "off";

  // The search popup: every title (the Calendar's too), found as you type, a typo or two forgiven; then the series people know (TVmaze) and
  // every film with 100 votes on TMDB (/api/find: the server names what may fit, the score and the order are made here, for both together).
  // Each word of the query must fit a word of the title: its start, inside it, or within 1 edit (2 for long words).
  const dlg = document.querySelector("dialog.finder");
  let titles = null;
  const wordy = (t) => { const n = norm(t.title); return { ...t, n, words: n.split(" "), flat: n.replace(/ /g, "") }; };
  const load = () => titles ||= fetch("/data/list.json").then((r) => r.json()).then((d) => d.items.map(wordy));
  const asked = {}, askFor = (q) => asked[q] ||= fetch(`/api/find?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((d) => d.items.map(wordy)).catch(() => { delete asked[q]; return []; });
  const edits = (a, b, max) => {   // Damerau-Levenshtein distance, stopped early above max
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = null, prev = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let low = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur.push(v); low = Math.min(low, v);
      }
      if (low > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[b.length];
  };
  const fit = (q, w) => {
    if (w.startsWith(q)) return 3;
    if (q.length >= 3 && w.includes(q)) return 2;
    const max = q.length >= 8 ? 2 : q.length >= 4 ? 1 : 0;
    if (!max) return 0;
    if (edits(q, w, max) <= max || (w.length > q.length && edits(q, w.slice(0, q.length), max) <= max)) return 1;
    return 0;
  };
  const find = (q, list) => {
    const qs = norm(q).split(" ").filter(Boolean);
    if (!qs.length) return [];
    const flat = qs.join("");
    const out = [];
    for (const t of list) {
      if (banned(t.genres.map((g) => norm(g).replace(/ /g, "-")).join(" "))) continue;
      let sc = 0;
      for (const w of qs) { const f = Math.max(0, ...t.words.map((x) => fit(w, x))); if (!f) { sc = -1; break; } sc += f; }
      if (sc < 0 && flat.length >= 5 && (t.flat.includes(flat) || edits(flat, t.flat.slice(0, flat.length), 2) <= 2)) sc = 1;   // "spiderman" for "Spider-Man"
      if (sc > 0) out.push([sc + (t.n.startsWith(qs.join(" ")) ? 3 : 0) + (t.n === qs.join(" ") ? 3 : 0), t]);
    }
    return out.sort((a, b) => b[0] - a[0] || b[1].rank - a[1].rank).slice(0, 8).map((x) => x[1]);
  };
  if (dlg) {
    const input = dlg.querySelector("input"), hits = dlg.querySelector(".hits"), hint = dlg.querySelector("[data-hint]");
    let sel = -1;
    const fmtd = (s) => new Date(day(s)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: s.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric" });
    let turn = 0;
    const show = async () => {
      const mine = ++turn, q = input.value.trim(), list = await load(), key = norm(q);
      if (mine !== turn) return;
      const far = key.replace(/ /g, "").length > 1;
      drawHits(q, find(q, list), far);
      if (!far) return;
      if (!asked[key]) { await new Promise((ok) => setTimeout(ok, 180)); if (mine !== turn) return; }   // not at every letter
      const more = await askFor(key), have = new Set(list.map((t) => t.id));
      if (mine !== turn) return;
      const on = sel > 0 ? hits.children[sel]?.dataset.id : "";   // a row chosen with the keys stays chosen
      drawHits(q, find(q, [...list, ...more.filter((t) => !have.has(t.id))]), false, on);
    };
    const drawHits = (q, rs, waiting, on = "") => {
      sel = rs.length ? Math.max(0, rs.findIndex((t) => t.id === on)) : -1;
      hits.replaceChildren(...rs.map((t, i) => {
        const e = t.events.find((x) => x.date >= today) || t.events[t.events.length - 1];
        const li = document.createElement("li"), a = document.createElement("a"), img = document.createElement("img"), tx = document.createElement("span");
        li.setAttribute("role", "option"); li.id = `hit${i}`; li.dataset.id = t.id; li.setAttribute("aria-selected", String(i === sel));
        a.href = t.path;
        img.alt = ""; img.width = 34; img.height = 51; img.loading = "lazy"; if (t.pic) img.src = t.pic;
        const b1 = document.createElement("b"); b1.textContent = t.title;
        const s1 = document.createElement("small"); s1.textContent = [e ? `${e.label} · ${fmtd(e.date)}` : [t.year, t.ended !== t.year && t.ended].filter(Boolean).join("-"), t.where].filter(Boolean).join(" · ");
        tx.append(b1, s1); a.append(img, tx); li.append(a);
        return li;
      }));
      input.setAttribute("aria-expanded", String(rs.length > 0));
      input.setAttribute("aria-activedescendant", sel >= 0 ? `hit${sel}` : "");
      hint.textContent = !q ? "Type a title. A typo is fine." : rs.length || waiting ? "" : `No title matches "${q}".`;
      hint.hidden = !hint.textContent;
    };
    const move = (d) => {
      const lis = hits.querySelectorAll("li"); if (!lis.length) return;
      sel = (sel + d + lis.length) % lis.length;
      lis.forEach((li, i) => li.setAttribute("aria-selected", String(i === sel)));
      input.setAttribute("aria-activedescendant", `hit${sel}`);
      lis[sel].scrollIntoView({ block: "nearest" });
    };
    const openFind = (q = "") => { input.value = q; dlg.showModal(); input.focus(); show(); };
    document.querySelectorAll("[data-find]").forEach((b) => b.addEventListener("click", () => openFind()));
    dlg.querySelector("[data-close]").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });   // a tap outside the box
    input.addEventListener("input", show);
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown") { ev.preventDefault(); move(1); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); move(-1); }
      else if (ev.key === "Escape") { ev.preventDefault(); dlg.close(); }   // a search field clears on the first Escape: close at once
    });
    dlg.querySelector("form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const a = hits.querySelectorAll("li a")[Math.max(sel, 0)];
      if (a) location.href = a.getAttribute("href");
    });
    document.addEventListener("keydown", (ev) => {   // "/" opens it, as on most sites
      if (ev.key === "/" && !dlg.open && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) { ev.preventDefault(); openFind(); }
    });
    const q0 = new URLSearchParams(location.search).get("q");   // a search engine's link: /?q=
    if (q0) openFind(q0);
  }

  // My list: drawn from /data/list.json.
  const mine = document.getElementById("mine");
  if (mine) {
    Promise.all([fetch("/data/list.json").then((r) => r.json()), synced]).then(async ([d]) => {
      const have = new Set(d.items.map((t) => t.id));   // a title that is not in the calendar: from the catalogue
      d.items.push(...await showsOf([...new Set([...watch, ...Object.keys(marks).filter((id) => marks[id] === "seen")])].filter((id) => !have.has(id))));
      const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      const next = (t) => t.events.find((e) => e.date >= today) || t.events[t.events.length - 1];
      // A series you saw is back when a new season comes after what you saw (the calendar feed does the same: worker LISTED).
      const back = (t) => !watch.has(t.id) && marks[t.id] === "seen" && t.kind === "tv" && t.events.some((e) => e.kind === "season" && e.date > seenTo(t.id));
      const rows = d.items.filter((t) => watch.has(t.id) || back(t)).sort((a, b) => (next(a)?.date || "9").localeCompare(next(b)?.date || "9") || a.title.localeCompare(b.title));
      const fmt = (s) => { const o = { timeZone: "UTC" }, x = new Date(day(s));   // "Sun Dec 20", as the build writes it
        return `${x.toLocaleDateString("en-US", { ...o, weekday: "short" })} ${x.toLocaleDateString("en-US", { ...o, month: "short" })} ${x.getUTCDate()}`; };
      const item = (t, e) => `<li class="row" data-id="${esc(t.id)}"><a href="${esc(t.path)}">`
        + '<span class="pic">' + (t.pic ? `<img src="${esc(t.pic)}" alt="" loading="lazy" width="46" height="69">` : '<span class="noimg"></span>') + '</span>'
        + `<span class="txt"><span class="t">${esc(t.title)}</span><span class="sub">${e ? `<b class="tag tag-${esc(e.kind)}">${esc(e.label)}</b>` : ""}${marks[t.id] === "watching" ? ' <b class="tag st">Watching</b>' : ""} ${esc(t.where)}</span></span>`
        + `<span class="when">${e ? `<time datetime="${esc(e.date)}">${fmt(e.date)}</time><span class="cd" data-date="${esc(e.date)}"></span>` : ""}</span></a>`
        + `<button type="button" class="star" data-watch="${esc(t.id)}" aria-label="On my list: ${esc(t.title)}" aria-pressed="true">&#9733;</button></li>`;
      mine.innerHTML = rows.map((t) => item(t, next(t))).join("");
      document.querySelector("[data-signinlink]").hidden = !!acct;
      document.querySelector(".empty").hidden = rows.length > 0;
      countdown(mine); paint();
      // The calendar: from this week on, a section per day, every date of a title (a film's cinema and digital dates both);
      // a month with nothing says so. On a laptop also as month grids.
      const agenda = document.getElementById("mycal"), monthly = document.getElementById("mymonth");
      const evs = rows.flatMap((t) => t.events.map((e) => ({ t, e }))).filter((x) => x.e.date >= monday(today)).sort((a, b) => a.e.date.localeCompare(b.e.date));
      const months = [];
      for (let m = today.slice(0, 7), end = evs.at(-1)?.e.date.slice(0, 7) || m; m <= end; m = addDays(m + "-28", 7).slice(0, 7)) months.push(m);
      const named = (d) => ({ [today]: "Today", [addDays(today, 1)]: "Tomorrow", [addDays(today, -1)]: "Yesterday" })[d] || say(d, { weekday: "long" });
      const mname = (m) => say(m + "-01", { month: "long", year: "numeric" }), none = (m) => esc(agenda.dataset.none.replace("{month}", mname(m)));
      agenda.innerHTML = rows.length ? months.map((m) => {
        const days = [...new Set(evs.map((x) => x.e.date))].filter((d) => d.startsWith(m));
        return days.length ? `<p class="mo">${mname(m)}</p>` + days.map((d) => `<section data-day="${d}"><h2>${named(d)} <span>${say(d, { month: "short", day: "numeric" })}</span></h2><ul class="list">`
          + evs.filter((x) => x.e.date === d).map((x) => item(x.t, x.e)).join("") + "</ul></section>").join("") : `<p class="mo none">${none(m)}</p>`;
      }).join("") : "";
      const bare = rows.filter((t) => !t.events.length);   // on the list, with no date: after the months
      if (bare.length) agenda.innerHTML += `<section class="nodate"><h2>${esc(agenda.dataset.nodate)}</h2><ul class="list">${bare.map((t) => item(t)).join("")}</ul></section>`;
      const gridItems = evs.map(({ t, e }) => ({ date: e.date, href: t.path, pic: t.pic, title: t.title, label: e.label, kind: e.kind }));
      monthly.innerHTML = rows.length ? months.map((m) => (gridItems.some((x) => x.date.startsWith(m)) || m === months[0] ? `<section class="month"><h2>${mname(m)}</h2>${monthGrid(m, gridItems)}</section>`
        : `<p class="mo none">${none(m)}</p>`)).join("") : "";
      paint();
      const host = document.querySelector("[data-week]");
      if (evs.length) { host.dataset.ready = "1"; myview(ls.get("sic-myview", "cal")); weekStrip(host, agenda); }
    });
    // Calendar (the week strip and the days), month (a laptop) or list: a choice kept in this browser.
    const myview = (v, keepIt) => {
      const now = v === "list" || (v === "month" && wideScreen()) ? v : "cal", host = document.querySelector("[data-week]");
      document.getElementById("mycal").hidden = now !== "cal"; host.hidden = now !== "cal" || !host.dataset.ready;
      document.getElementById("mymonth").hidden = now !== "month"; mine.hidden = now !== "list";
      document.querySelectorAll("[data-myview]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.myview === now)));
      if (keepIt) choose("sic-myview", now);
    };
    document.querySelectorAll("[data-myview]").forEach((b) => b.addEventListener("click", () => myview(b.dataset.myview, true)));
    myview(ls.get("sic-myview", "cal"));
    synced.then(() => { if (moved.has("sic-myview")) myview(ls.get("sic-myview", "cal")); });

    // The tabs: On my list (the calendar or the list above), Seen, Dropped, Liked (data/all.json: archived titles too).
    const marked = document.getElementById("marked"), none = document.querySelector(".markedempty");
    let all = null, game = null, tab = "list";
    const idsOf = (k) => (k === "liked" ? [...likes] : Object.keys(marks).filter((id) => marks[id] === k || (k === "dropped" && marks[id] === "no")));
    const counts = () => document.querySelectorAll("[data-tabn]").forEach((el) => {
      const n = el.dataset.tabn === "list" ? watch.size : idsOf(el.dataset.tabn).length; el.textContent = n ? String(n) : ""; });
    const drawMarked = async () => {
      counts();
      if (tab === "list") return;
      const names = await (all ||= fetch("/data/all.json").then((r) => r.json()));
      const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      if (idsOf(tab).some((id) => !names[id])) {   // older titles, marked in the game or found by the search
        const g = await (game ||= fetch("/data/library.json").then((r) => (r.ok ? r.json() : { t: [] })).catch(() => ({ t: [] })));
        (await showsOf(idsOf(tab).filter((id) => !names[id]))).forEach((t) => { names[t.id] = [t.title, t.path, t.pic]; });
        g.t.forEach(([id, title, , , pic]) => { names[id] ||= [title, "", `https://image.tmdb.org/t/p/w185${pic}`]; });
      }
      const ids = idsOf(tab).filter((id) => names[id]).reverse();
      marked.innerHTML = ids.map((id) => { const [title, path, pic] = names[id];
        return `<li class="row" data-id="${esc(id)}">${path ? `<a href="${esc(path)}">` : `<a role="button" tabindex="0" data-opentitle="${esc(id)}" data-title="${esc(title)}">`}<span class="pic">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy" width="46" height="69">` : '<span class="noimg"></span>'}</span>`
          + `<span class="txt"><span class="t">${esc(title)}</span><span class="sub">${id.startsWith("tv-") ? "Series" : "Film"}${marks[id] === "no" ? ` &middot; ${esc(W.no)}` : ""}${starsOf(id) ? ` <b class="stars5" role="img" aria-label="${esc(say2(W.of, { n: starsOf(id) }))}">${"&#9733;".repeat(starsOf(id))}</b>` : ""}</span></span></a>`
          + `<button type="button" class="unmark" data-unmark="${esc(id)}" aria-label="${esc(marked.dataset.remove)}: ${esc(title)}" title="${esc(marked.dataset.remove)}">&times;</button></li>`; }).join("");
      none.hidden = ids.length > 0;
    };
    const showTab = (k) => {
      tab = k; ls.set("sic-mytab", k);
      document.querySelectorAll("[data-mytab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mytab === k)));
      document.querySelector("[data-listpart]").hidden = k !== "list"; document.querySelector(".myview").hidden = k !== "list";
      marked.hidden = k === "list"; none.hidden = true;
      drawMarked();
    };
    document.querySelectorAll("[data-mytab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.mytab)));
    const openRow = (ev) => { const a = ev.target.closest("[data-opentitle]"); if (a) { ev.preventDefault(); openTitle(a.dataset.opentitle, a.dataset.title); } };
    marked.addEventListener("click", openRow);
    marked.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") openRow(ev); });
    addEventListener("tiy-mark", () => drawMarked());
    marked.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-unmark]"); if (!b) return;
      const id = b.dataset.unmark;
      tab === "liked" ? setMark(id, status(id), false) : setMark(id, "");
      drawMarked();
    });
    const lastTab = ls.get("sic-mytab", "list");
    if (["seen", "dropped", "liked"].includes(lastTab)) showTab(lastTab);   // the tab open last time
    synced.then(drawMarked);
    addEventListener("click", () => setTimeout(counts));   // a star in the list changes the count
  }

  // The calendar link: the Worker keeps a key for this browser (sha-256 of its voter id), the feed reads the list by it.
  // The link can read the list, never change it. Copy: clipboard, else select the text.
  const calget = document.querySelector("[data-calget]");
  calget?.addEventListener("click", async () => {
    const r = await post("/api/cal", { voter });
    if (!r?.key) { msg("The calendar link did not load. Try again in a minute."); return; }
    const https = `${location.origin}/api/cal/${r.key}.ics`, webcal = https.replace(/^https?:/, "webcal:");
    document.querySelector("[data-calgoogle]").href = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;
    document.querySelector("[data-calwebcal]").href = webcal;
    document.querySelector("[data-calcopy]").onclick = async () => {
      try { await navigator.clipboard.writeText(https); msg("The link is copied."); }
      catch { prompt("Copy the link:", https); }
    };
    document.querySelector("[data-callinks]").hidden = false;
    calget.hidden = true;
  });

  // A title page shows how many people watch it.
  const art = document.querySelector("article.title[data-id]");
  if (art) fetch(`/api/watch?ids=${encodeURIComponent(art.dataset.id)}`).then((r) => (r.ok ? r.json() : null))
    .then((d) => d && showCount(art.dataset.id, d.counts[art.dataset.id] || 0)).catch(() => {});

  // Save and load the list as a file. It stays a browser list: nothing goes to the server.
  const msg = (t) => document.querySelectorAll("[data-msg]").forEach((el) => { el.textContent = t; });
  document.querySelector("[data-export]")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ app: "trackityourself", version: 1, saved: new Date().toISOString(), ids: [...watch], marks, likes: [...likes], track }, null, 1)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `track-it-yourself-list-${today}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    msg(`Saved ${watch.size} ${watch.size === 1 ? "title" : "titles"}.`);
  });
  // Stars and episodes from a file or a link: what is here stays. The server checks each one again, and drops nothing in silence.
  const takeTrack = (o) => {
    const num = /^\d{1,4}$/, st = (n) => Number.isInteger(n) && n >= 1 && n <= 5, map = (m, ok) => m && typeof m === "object" && Object.entries(m).every(([k, v]) => num.test(k) && ok(v));
    const good = { a: (v) => /^\d{4}-\d\d-\d\d$/.test(v), r: st, s: (v) => map(v, st), e: (v) => map(v, (x) => /^[\d,-]{1,400}$/.test(x) && x.split(",").every((p) => /^\d{1,4}(-\d{1,4})?$/.test(p))), h: (v) => Array.isArray(v) && v.length <= 300 && v.every((x) => /^\d{1,4}\.\d{1,4}$/.test(x)) };
    const ids = Object.entries(o && typeof o === "object" ? o : {}).filter(([id, t]) => /^(tv|movie)-\d{1,9}$/.test(id) && !track[id] && t && typeof t === "object" && Object.keys(t).length && Object.entries(t).every(([k, v]) => Object.hasOwn(good, k) && good[k](v)));
    ids.forEach(([id, t]) => { track[id] = t; });
    return ids.map(([id]) => id);
  };
  document.querySelector("[data-import]")?.addEventListener("change", async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!["trackityourself", "seeitcoming"].includes(d.app) || !Array.isArray(d.ids)) throw new Error("not a list");
      const okId = (x) => /^(tv|movie)-\d{1,9}$/.test(x);
      await synced;   // the account's list first, then the file's titles on top
      const ids = d.ids.filter((x) => okId(x) && !watch.has(x) && !OFF.includes(marks[x]));   // a status here stays
      ids.forEach((x) => watch.add(x));
      const more = Object.entries(d.marks || {}).filter(([x, v]) => okId(x) && !marks[x] && !watch.has(x) && OFF.includes(v));
      more.forEach(([x, v]) => { marks[x] = v; });
      Object.entries(d.marks || {}).forEach(([x, v]) => { if (v === "watching" && ids.includes(x)) marks[x] = v; });
      const hearts = (Array.isArray(d.likes) ? d.likes : []).filter((x) => okId(x) && !likes.has(x));
      hearts.forEach((x) => likes.add(x));
      const tr = takeTrack(d.track);
      save();
      msg(`Added ${ids.length} ${ids.length === 1 ? "title" : "titles"} to your list.`);
      await Promise.all([sendMarks([...new Set([...ids, ...more.map(([x]) => x), ...hearts, ...tr])]), new Promise((f) => setTimeout(f, 900))]);
      location.reload();
    } catch { msg("This file is not a Track It Yourself list."); }
    ev.target.value = "";
  });

  // My link: the list and the choices kept here (sic-watch, sic-filters, sic-country, sic-view, sic-myview) in one address,
  // /my#take=<base64url JSON>. The part after # never reaches a server. Phones: the share sheet; else the clipboard.
  // Opened in another browser: a box asks first; yes adds the titles to the list there and replaces its choices.
  const ml = document.querySelector("[data-mylink]");
  const b64 = { enc: (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
    dec: (t) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))) };
  ml?.addEventListener("click", async () => {
    const data = { v: 1, ids: [...watch].join("."), m: Object.fromEntries(Object.entries(marks).filter(([, v]) => v !== "skip")), t: track, l: [...likes].join("."), f: ls.get("sic-filters", {}), c: ls.get("sic-country", ""), view: ls.get("sic-view", ""), my: ls.get("sic-myview", "") };
    const url = `${location.origin}/my#take=${b64.enc(data)}`;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: document.title, url }); msg(ml.dataset.shared); return; }
      catch (err) { if (err.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); msg(ml.dataset.copied); }
    catch { prompt("Copy the link:", url); }
  });
  const takeBox = document.querySelector("[data-take]"), takeHash = location.hash.match(/^#take=([\w-]+)$/);
  // A second link pasted into this tab changes only the part after #: the page does not load again by itself.
  if (takeBox) addEventListener("hashchange", () => { if (location.hash.startsWith("#take=")) location.reload(); });
  if (takeBox && takeHash) {
    let d = null;
    try {
      const raw = b64.dec(takeHash[1]);
      if (raw.v !== 1) throw new Error("version");
      const ok = (v, list) => (list.includes(v) ? v : "");
      const okId = (x) => /^(tv|movie)-\d{1,9}$/.test(x);
      d = { ids: String(raw.ids || "").split(".").filter(okId),
        m: Object.fromEntries(Object.entries(raw.m || {}).filter(([k, v]) => okId(k) && MARKED.includes(v))), t: raw.t,
        l: String(raw.l || "").split(".").filter(okId),
        f: Object.fromEntries(Object.entries(raw.f || {}).filter(([k, v]) => /^\/[\w\/-]*$/.test(k) && typeof v === "string" && v.length < 2000).slice(-40)),
        c: ok(raw.c, ["US", "GB", "CA", "AU", "IE"]), view: ok(raw.view, ["grid", "list"]), my: ok(raw.my, ["cal", "month", "list"]) };
    } catch { d = null; }
    takeBox.hidden = false;
    const p = takeBox.querySelector("[data-taketext]"), n = (t, k) => t.replace("{n} titles", k === 1 ? "1 title" : `${k} titles`);
    if (!d) { p.textContent = takeBox.dataset.bad; takeBox.querySelector("[data-takeyes]").hidden = true; }
    else p.textContent = n(p.dataset.taketext, d.ids.length);
    const done = () => history.replaceState(null, "", location.pathname);
    takeBox.querySelector("[data-takeno]").addEventListener("click", () => { takeBox.hidden = true; done(); });
    takeBox.querySelector("[data-takeyes]").addEventListener("click", async () => {
      await synced;
      const add = d.ids.filter((x) => !watch.has(x) && !OFF.includes(marks[x]));   // a status here stays
      const news = new Set([...add, ...Object.keys(d.m).filter((x) => !marks[x]), ...d.l.filter((x) => !likes.has(x))]);
      add.forEach((x) => watch.add(x));
      Object.entries(d.m).forEach(([x, v]) => {   // a status this browser has already wins
        if (marks[x] || (watch.has(x) && !add.includes(x))) return;
        marks[x] = v; v === "watching" ? watch.add(x) : watch.delete(x);
      });
      d.l.forEach((x) => likes.add(x));
      takeTrack(d.t).forEach((x) => news.add(x));
      save();
      const was = ls.get("sic-filters", {});
      ls.set("sic-filters", d.f);
      Object.keys({ ...was, ...d.f }).forEach((p) => { if ((was[p] || "") !== (d.f[p] || "")) changed(FILTERS + p); });
      if (d.c) choose("sic-country", d.c);
      if (d.view) choose("sic-view", d.view);
      if (d.my) choose("sic-myview", d.my);
      takeBox.querySelector("[data-takemsg]").textContent = n(takeBox.dataset.taken, add.length);
      done();
      await Promise.all([sendMarks([...news]), new Promise((f) => setTimeout(f, 900))]);
      location.reload();
    });
  }

  // "Request a feature": the shared Prompt It Yourself form, with the three questions we want answered.
  const ASK = "What should Track It Yourself do for you?\n\n\nWhy do you need it?\n\n\nWould this make you a supporter of the site? What else would?\n";
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest("[data-request]")) return;
    if (window.piyReport) window.piyReport.open("request", ASK);
    else location.href = `mailto:contact@promptityourself.com?subject=${encodeURIComponent("Track It Yourself: feature request")}&body=${encodeURIComponent(ASK)}`;
  });

  // The account box (Settings) and the newsletter page. A bad address (400) and an email that did not go out are not the same.
  const ask = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.status, () => 0);
  const mailSaid = (m, code) => { m.textContent = code === 200 ? m.dataset.sent : code === 400 ? "This email address does not work. Check it and try again." : m.dataset.fail; };
  const box = document.querySelector("section.acct"), said = document.querySelector("[data-acctmsg]");
  if (signedIn && said) synced.then(() => {   // back from the emailed link: /my?in=1, a dead link: /account?in=0
    said.textContent = signedIn !== "0" && acct ? said.dataset.welcome : said.dataset.old;
    history.replaceState(null, "", location.pathname + location.hash);
  });
  if (box) {
    const amsg = box.querySelector("[data-acctmsg]");
    const draw = () => {
      box.querySelector("[data-out]").hidden = !!acct; box.querySelector("[data-in]").hidden = !acct;
      box.querySelector("[data-email]").textContent = acct;
    };
    synced.then(async () => {
      draw();
      if (acct) { const r = await fetch("/api/me", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
        box.querySelector("[data-newsme]").checked = !!r?.news; }
      const ct = new URLSearchParams(location.search).get("confirm");
      if (ct && /^[a-f0-9]{64}$/.test(ct)) {   // a link opened in another browser than the one that asked: ask first
        history.replaceState(null, "", location.pathname);
        const w = await fetch(`/api/signin/who?t=${ct}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
        if (!w) { amsg.textContent = amsg.dataset.old; return; }
        const c = box.querySelector("[data-confirm]");
        c.querySelector("[data-cemail]").textContent = w.email; c.hidden = false;
        box.scrollIntoView({ block: "center" });
        c.querySelector("[data-confirmyes]").addEventListener("click", async () => {
          const r = await post("/api/signin/confirm", { t: ct });
          location.replace(r?.ok ? "/my?in=1" : "/account?in=0");
        });
      }
    });
    box.querySelector("[data-signin]").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = ev.target, m = box.querySelector("[data-signmsg]");
      mailSaid(m, await ask("/api/signin", { email: f.email.value, voter, news: f.news.checked }));
    });
    box.querySelector("[data-newsme]").addEventListener("change", (ev) => post("/api/me/news", { on: ev.target.checked }));
    box.querySelector("[data-mydata]").addEventListener("click", async () => {
      const r = await fetch("/api/me", { cache: "no-store" }); if (!r.ok) return;
      const blob = new Blob([JSON.stringify(await r.json(), null, 1)], { type: "application/json" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `track-it-yourself-my-data-${today}.json` });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    box.querySelector("[data-signout]").addEventListener("click", async () => {
      if (!(await sendChoices()) || !(await post("/api/signout", {}))?.ok) { amsg.textContent = amsg.dataset.outfail; return; }   // still signed in: keep everything
      forget(); location.reload();
    });
    box.querySelector("[data-delete]").addEventListener("click", async (ev) => {
      if (!confirm(ev.target.dataset.q)) return;
      const r = await post("/api/me/delete", {});
      if (r?.ok) { forget(); draw(); amsg.textContent = amsg.dataset.deleted; setTimeout(() => location.reload(), 1500); }
    });
  }
  const nl = document.querySelector("[data-news]");
  if (nl) {
    const m = document.querySelector("[data-nlmsg]"), q = new URLSearchParams(location.search);
    if (q.get("news")) m.textContent = q.get("news") === "on" ? m.dataset.on : m.dataset.bad;
    const off = q.get("off"), ob = document.querySelector("[data-offbox]");
    if (off && /^[a-f0-9]{64}$/.test(off)) {
      ob.hidden = false; nl.hidden = true;
      ob.querySelector("[data-offyes]").addEventListener("click", async () => {
        const r = await fetch(`/api/news/off?t=${off}`, { method: "POST" }).catch(() => null);
        if (r?.ok) { ob.hidden = true; m.textContent = m.dataset.off; }
      });
    }
    if (q.get("news") || off) history.replaceState(null, "", location.pathname);
    nl.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      mailSaid(m, await ask("/api/news", { email: ev.target.email.value }));
    });
  }

  // Add to home screen: the browser's own install box where it offers one (Chrome, Edge, Android), else the steps for
  // this device (iPhone and iPad have no such box: Share, then Add to Home Screen). Hidden when it already runs as the app.
  let bip = null;
  addEventListener("beforeinstallprompt", (ev) => { ev.preventDefault(); bip = ev; });
  const asApp = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const appDlg = document.querySelector("dialog.appdlg");
  const os = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "ios"
    : /Android/.test(navigator.userAgent) ? "android" : "desktop";
  document.querySelectorAll("[data-install]").forEach((el) => {
    el.hidden = asApp;
    el.querySelector("button").addEventListener("click", async () => {
      if (bip) { bip.prompt(); await bip.userChoice.catch(() => null); bip = null; return; }
      appDlg.querySelectorAll("[data-os]").forEach((p) => { p.hidden = p.dataset.os !== os; });
      appDlg.showModal();
    });
  });
  appDlg?.querySelector("[data-appclose]").addEventListener("click", () => appDlg.close());
  appDlg?.addEventListener("click", (ev) => { if (ev.target === appDlg) appDlg.close(); });

  countdown(document); paint();
  // The note that an account exists, and is optional: only with something to keep (a list, a status, a heart, genres), until "No thanks".
  const optin = document.querySelector("[data-optin]");
  if (optin) {
    const show = () => { optin.hidden = !!acct || ls.get("sic-nosignin", false) || !(watch.size || likes.size || Object.keys(marks).length || genres.like.length || genres.ban.length); };
    if (!pending) show();
    synced.then(show);
    optin.querySelector("[data-optno]").addEventListener("click", () => { ls.set("sic-nosignin", true); show(); });
  }
  synced.then(() => {
    paint(); if (filtering && (st.mine.size || moved.has("sic-genres"))) filter();
    if (acct && acct !== DEMO) document.querySelectorAll("[data-genkeep]").forEach((el) => { el.textContent = el.dataset.genkeep; });
  });
  // For the game (site/game.js).
  window.tiy = { ls, synced, status, starsOf, setMark, setStars, seasonsOf, allSeen, dropAt, openTitle, st5, words: W, say: say2, html, banned, today, seen: () => Object.keys(marks).filter((id) => marks[id] === "seen").length, paint, countdown };
})();
