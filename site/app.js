// Track It Yourself: the one script of every page. No third party (consent.js loads Google Analytics, only after a yes). One
// cookie, only after a sign-in: tiy, the session (HttpOnly: this script never sees it).
// localStorage: sic-watch (the ids on the list: status want or watching), sic-marks ({id: watching|seen|dropped}), sic-likes
// (the hearts), sic-account (the signed-in email: then the server's list is the truth, read at each page view), sic-voter (a random id, so one browser counts
// once per title), sic-first (the day of the first visit, to count returning visitors), sic-view (grid or list), sic-myview (My list: calendar or list), sic-filters (the filters, per page), sic-country (Where to watch), piy-strip-closed. My link copies them into an address (/my#take=). The search popup reads /data/list.json: nothing is sent.
// The Worker API (worker/index.js, worker/account.js): POST /api/mark, GET /api/watch?ids=, POST /api/hit, /api/me, /api/signin, /api/news.
(() => {
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: nothing kept */ } },
  };
  const today = new Date().toISOString().slice(0, 10);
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
  const status = (id) => marks[id] || (watch.has(id) ? "want" : "");
  const save = () => { ls.set("sic-watch", [...watch]); ls.set("sic-marks", marks); ls.set("sic-likes", [...likes]); };
  const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);

  // Signed in (sic-account): the server's list is the truth; read it at each page view, so a change on another device shows.
  // Back from the emailed link (/my?in=1): this browser's own list joins the account's first (/api/me/merge).
  let acct = ls.get("sic-account", "");
  const signedIn = location.pathname === "/my" ? new URLSearchParams(location.search).get("in") : null;
  const adopt = (m) => {
    voter = m.voter; acct = m.email;
    ls.set("sic-voter", voter); ls.set("sic-account", acct);
    watch.clear(); m.ids.forEach((x) => watch.add(x));
    marks = m.marks; likes.clear(); m.likes.forEach((x) => likes.add(x));
    save();
  };
  const forget = () => {   // signed out here: a new random id, an empty list (the list stays in the account)
    voter = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    acct = ""; marks = {}; watch.clear(); likes.clear();
    ls.set("sic-voter", voter); ls.set("sic-account", ""); save();
  };
  const synced = (acct || signedIn === "1" || signedIn === "2")   // 2: the demo link (no merge: the demo list stays as made)
    ? fetch("/api/me", { cache: "no-store" }).then(async (r) => {
      if (r.status === 401) { if (acct) { acct = ""; ls.set("sic-account", ""); } return; }
      if (!r.ok) return;
      let m = await r.json();
      if (signedIn === "1" && m.voter !== voter) m = await post("/api/me/merge", { from: voter }) || m;
      adopt(m);
    }).catch(() => {})
    : Promise.resolve();

  // One count per page view: the path, and whether this browser came on an earlier day. Nothing that names a person.
  post("/api/hit", { path: location.pathname, returning: first < today });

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
  const countdown = (root) => {
    root.querySelectorAll(".cd[data-date]").forEach((el) => {
      const n = Math.round((day(el.dataset.date) - day(today)) / 864e5);
      el.textContent = n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? `in ${n} days` : `${-n} days ago`;
      el.classList.toggle("soon", n >= 0 && n <= 7);
    });
    root.querySelectorAll(".dt[data-date]").forEach((el) => el.classList.toggle("out", day(el.dataset.date) < day(today)));
  };

  // Stars and the Watch button.
  const paint = () => {
    const my = document.querySelector("[data-my]");
    if (my) my.textContent = watch.size ? `My list (${watch.size})` : "My list";
    document.querySelectorAll("[data-watch]").forEach((b) => {
    const on = watch.has(b.dataset.watch);
    b.setAttribute("aria-pressed", String(on));
    if (b.classList.contains("star")) b.innerHTML = on ? "&#9733;" : "&#9734;";
    else { b.querySelector(".s").innerHTML = on ? "&#9733;" : "&#9734;"; b.querySelector(".l").textContent = on ? "On my list" : "Add to my list"; }
    });
    document.querySelectorAll("[data-marks]").forEach((g) => {
      const id = g.dataset.marks;
      g.querySelectorAll("[data-st]").forEach((b) => b.setAttribute("aria-pressed", String(status(id) === b.dataset.st)));
      g.querySelector("[data-like]")?.setAttribute("aria-pressed", String(likes.has(id)));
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
  const setMark = async (id, s, liked = likes.has(id)) => {
    s === "want" || s === "watching" ? watch.add(id) : watch.delete(id);
    if (["watching", "seen", "dropped"].includes(s)) marks[id] = s; else delete marks[id];
    liked ? likes.add(id) : likes.delete(id);
    save(); paint();
    if (filtering && st.mine.size) filter();
    const r = await post("/api/mark", { id, voter, status: s, liked });
    if (r) showCount(id, r.count);
  };
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-marks] button"); if (!b) return;
    const id = b.closest("[data-marks]").dataset.marks;
    if (b.hasAttribute("data-like")) setMark(id, status(id), !likes.has(id));
    else setMark(id, status(id) === b.dataset.st ? "" : b.dataset.st);
  });

  // The bar: the page we are on. A page with a breadcrumb (a topic, a country, a title) is part of Discover: Discover stays lit.
  const here = location.pathname.replace(/\/$/, "") || "/";
  const navs = [...document.querySelectorAll("[data-nav]")];
  const lit = navs.find((a) => a.dataset.nav === here) || (document.querySelector(".crumbs") && navs.find((a) => a.dataset.nav === "/"));
  if (lit) lit.setAttribute("aria-current", lit.dataset.nav === here ? "page" : "true");

  // Where to watch (title pages): the country the visitor last opened (sic-country), else the browser's language (en-GB: the UK), else the US.
  const CCS = ["US", "GB", "CA", "AU", "IE"];
  const saved = ls.get("sic-country", "");
  const cc = CCS.includes(saved) ? saved : (navigator.languages || [navigator.language]).map((l) => (String(l).split("-")[1] || "").toUpperCase()).find((c) => CCS.includes(c) && c !== "US");
  if (cc) document.querySelectorAll("#where details.cty").forEach((d) => { d.open = d.dataset.cc === cc; });
  // A tap that opens a country keeps it: the next title page opens there too.
  document.querySelectorAll("#where details.cty > summary").forEach((sm) => sm.addEventListener("click", () => {
    const d = sm.parentElement; setTimeout(() => { if (d.open) ls.set("sic-country", d.dataset.cc); });
  }));

  // The Filter button opens the filters; "Show", a jump or Escape closes them.
  const fb = document.querySelector(".filterbtn"), panel = document.getElementById("panel");
  // home: where "Show" and a filter that empties the view go. Discover: the top. The Radar sets its own below: Today.
  let home = () => scrollTo(0, 0);
  // The open panel fits between the sticky tools and the bottom of the screen (a phone: above the bar of links there),
  // so its foot with "Show" is always in view; the rest of the panel scrolls inside it.
  const fitPanel = () => {
    if (!panel || panel.hidden) return;
    const nav = document.querySelector(".bar nav"), fixed = nav && getComputedStyle(nav).position === "fixed";
    const floor = fixed ? nav.getBoundingClientRect().top : innerHeight;
    const tools = panel.closest(".tools");   // sticky: where its top stops, not where it is now (a scroll can be under way)
    const top = parseFloat(getComputedStyle(tools).top) || 0;
    panel.style.maxHeight = `${Math.max(160, floor - top - panel.offsetTop - 8)}px`;
  };
  const open = (o) => {
    if (!fb || !panel) return;
    panel.hidden = !o; fb.setAttribute("aria-expanded", String(o));
    dispatchEvent(new Event("resize"));   // the tools changed height: the Radar's month strip moves under them
  };
  addEventListener("resize", fitPanel);
  if (fb && panel) {
    fb.addEventListener("click", () => open(panel.hidden));
    panel.querySelectorAll("a[href^='#']").forEach((a) => a.addEventListener("click", () => open(false)));
    panel.querySelector("[data-done]")?.addEventListener("click", () => { open(false); home(); });
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !panel.hidden) { open(false); fb.focus(); } });
  }

  // Grid (posters) or list (rows): the same markup, one class on .cal. A choice kept in this browser.
  const cal = document.querySelector(".cal");
  const view = (v) => {
    cal.classList.toggle("grid", v === "grid");
    document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
    ls.set("sic-view", v);
  };
  if (cal) {
    document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view)));
    view(ls.get("sic-view", "grid") === "list" ? "list" : "grid");
  }
  document.querySelectorAll("[data-showall]").forEach((b) => b.addEventListener("click", () => b.closest("section").classList.add("open", "opened")));

  // Discover (/), the Radar (/radar) and the topic pages: the filters and the sort. They live in the address (a reload or a
  // shared link shows the same list) and, per page, in this browser (sic-filters: {path: query}): a new visit to a page
  // with no filters in its address gets the ones it had last time. "Clear all" empties them.
  try { localStorage.removeItem("sic-filter"); } catch { /* an old key */ }
  const kept = ls.get("sic-filters", {});
  const keepFilters = (query) => {
    const all = ls.get("sic-filters", {});
    delete all[location.pathname];
    if (query) all[location.pathname] = query;
    ls.set("sic-filters", Object.fromEntries(Object.entries(all).slice(-40)));   // the 40 pages used last
  };
  const norm = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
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
  let order = null;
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
        const show = (!st.mine.size || watch.has(d.id)) && has("kind", d.kind) && has("rel", d.ev) && has("svc", d.svc) && has("gen", d.gen);
        li.hidden = !show; n += show;
        if (show) ids.add(d.id);
      });
      s.hidden = !n && !s.classList.contains("now"); total += n;   // the Radar's Today stays, empty or not
      if (s.classList.contains("past")) s.classList.toggle("open", filtered || s.classList.contains("opened"));
      const c = s.querySelector("h2 small");
      if (c) { c.dataset.all ??= c.textContent; c.textContent = filtered || isRanked ? n : c.dataset.all; }
    });
    // The panel and the button say what is on.
    document.querySelectorAll("button[data-f]").forEach((b) => b.setAttribute("aria-pressed", String(by === b.dataset.v)));
    document.querySelectorAll("button[data-m]").forEach((b) => b.setAttribute("aria-pressed", String(st[b.dataset.m].has(b.dataset.v))));
    document.querySelectorAll("[data-count]").forEach((el) => { el.textContent = st[el.dataset.count]?.size || ""; });
    document.querySelectorAll(".jump a, .rdjump a").forEach((a) => { a.hidden = !!document.getElementById(a.hash.slice(1))?.hidden; });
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
    dispatchEvent(new Event("resize"));   // the chips row changed the tools' height: the Radar's month strip follows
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
    const line = (document.querySelector(".tools")?.getBoundingClientRect().bottom || 0) + (document.querySelector(".rdjump")?.offsetHeight || 0);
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
  const filter = () => apply(false);
  const filtering = !!(cal && document.querySelector("[data-done]"));
  if (filtering) {
    // No filter in the address: the ones this page had last time, in this browser.
    const given = new URLSearchParams(location.search);
    if (kept[location.pathname] && !["sort", ...MULTI].some((k) => given.has(k))) {
      new URLSearchParams(kept[location.pathname]).forEach((v, k) => given.set(k, v));
      history.replaceState(null, "", location.pathname + "?" + given.toString().replace(/%2C/g, ",") + location.hash);
    }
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
  }

  // The Radar opens at Today (unless the address names a group); the Today button comes back when Today is out of view.
  const now = document.querySelector(".radar .now"), toToday = document.querySelector(".totoday");
  if (now) {
    const strip = document.querySelector(".rdjump");
    // The sticky stack: the PIY strip, the bar (not on a phone: its links are at the bottom there), the tools, the group strip.
    const h = (sel) => document.querySelector(sel)?.offsetHeight || 0;
    const above = () => h(".piy-strip") + (getComputedStyle(document.querySelector(".bar")).position === "sticky" ? h(".bar") : 0) + h(".tools");
    const top = () => above() + (strip?.offsetHeight || 0);
    const go = (smooth) => scrollTo({ top: Math.max(0, now.getBoundingClientRect().top + scrollY - top()), behavior: smooth ? "smooth" : "auto" });
    const place = () => { if (strip) strip.style.top = `${above()}px`; };   // right under the tools, whatever their height
    place(); addEventListener("resize", place);
    home = () => go(false);
    if (!location.hash) requestAnimationFrame(() => go(false));
    toToday?.addEventListener("click", (ev) => { ev.preventDefault(); go(true); });
    const mark = () => {
      const line = top() + 8;
      let cur = null;
      cal.querySelectorAll("section.rdsec:not([hidden])").forEach((sec) => { if (sec.getBoundingClientRect().top <= line) cur = sec.id; });
      strip?.querySelectorAll("a").forEach((a) => {
        const on = a.hash.slice(1) === cur;
        if (on && !a.hasAttribute("aria-current")) strip.scrollTo({ left: a.offsetLeft - (strip.clientWidth - a.offsetWidth) / 2 });   // the strip only: scrollIntoView stops the page's own smooth scroll in Safari
        a.toggleAttribute("aria-current", on);
      });
      const r = now.getBoundingClientRect();
      toToday?.classList.toggle("show", r.bottom < 0 || r.top > innerHeight);
    };
    addEventListener("scroll", mark, { passive: true });
    setTimeout(mark, 50);
  }

  // The search popup: every title (the Radar's too), found as you type, a typo or two forgiven.
  // Each word of the query must fit a word of the title: its start, inside it, or within 1 edit (2 for long words).
  const dlg = document.querySelector("dialog.finder");
  let titles = null;
  const load = () => titles ||= fetch("/data/list.json").then((r) => r.json()).then((d) => d.items.map((t) => {
    const n = norm(t.title);
    return { ...t, n, words: n.split(" "), flat: n.replace(/ /g, "") };
  }));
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
      let sc = 0;
      for (const w of qs) { const f = Math.max(0, ...t.words.map((x) => fit(w, x))); if (!f) { sc = -1; break; } sc += f; }
      if (sc < 0 && flat.length >= 5 && (t.flat.includes(flat) || edits(flat, t.flat.slice(0, flat.length), 2) <= 2)) sc = 1;   // "spiderman" for "Spider-Man"
      if (sc > 0) out.push([sc + (t.n.startsWith(qs.join(" ")) ? 3 : 0), t]);
    }
    return out.sort((a, b) => b[0] - a[0] || b[1].rank - a[1].rank).slice(0, 8).map((x) => x[1]);
  };
  if (dlg) {
    const input = dlg.querySelector("input"), hits = dlg.querySelector(".hits"), hint = dlg.querySelector("[data-hint]");
    let sel = -1;
    const fmtd = (s) => new Date(day(s)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: s.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric" });
    const show = async () => {
      const q = input.value.trim(), list = await load();
      const rs = find(q, list);
      sel = rs.length ? 0 : -1;
      hits.replaceChildren(...rs.map((t, i) => {
        const e = t.events.find((x) => x.date >= today) || t.events[t.events.length - 1];
        const li = document.createElement("li"), a = document.createElement("a"), img = document.createElement("img"), tx = document.createElement("span");
        li.setAttribute("role", "option"); li.id = `hit${i}`; li.setAttribute("aria-selected", String(i === sel));
        a.href = t.path;
        img.alt = ""; img.width = 34; img.height = 51; img.loading = "lazy"; if (t.pic) img.src = t.pic;
        const b1 = document.createElement("b"); b1.textContent = t.title;
        const s1 = document.createElement("small"); s1.textContent = `${e.label} · ${fmtd(e.date)}${t.where ? " · " + t.where : ""}`;
        tx.append(b1, s1); a.append(img, tx); li.append(a);
        return li;
      }));
      input.setAttribute("aria-expanded", String(rs.length > 0));
      input.setAttribute("aria-activedescendant", sel >= 0 ? "hit0" : "");
      hint.textContent = !q ? "Type a title. A typo is fine." : rs.length ? "" : `No title matches "${q}".`;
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
    Promise.all([fetch("/data/list.json").then((r) => r.json()), synced]).then(([d]) => {
      const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      const next = (t) => t.events.find((e) => e.date >= today) || t.events[t.events.length - 1];
      const rows = d.items.filter((t) => watch.has(t.id)).sort((a, b) => next(a).date.localeCompare(next(b).date));
      const fmt = (s) => { const o = { timeZone: "UTC" }, x = new Date(day(s));   // "Sun Dec 20", as the build writes it
        return `${x.toLocaleDateString("en-US", { ...o, weekday: "short" })} ${x.toLocaleDateString("en-US", { ...o, month: "short" })} ${x.getUTCDate()}`; };
      mine.innerHTML = rows.map((t) => { const e = next(t); return `<li class="row" data-id="${esc(t.id)}"><a href="${esc(t.path)}">`
        + '<span class="pic">' + (t.pic ? `<img src="${esc(t.pic)}" alt="" loading="lazy" width="46" height="69">` : '<span class="noimg"></span>') + '</span>'
        + `<span class="txt"><span class="t">${esc(t.title)}</span><span class="sub"><b class="tag tag-${esc(e.kind)}">${esc(e.label)}</b>${marks[t.id] === "watching" ? ' <b class="tag st">Watching</b>' : ""} ${esc(t.where)}</span></span>`
        + `<span class="when"><time datetime="${esc(e.date)}">${fmt(e.date)}</time><span class="cd" data-date="${esc(e.date)}"></span></span></a>`
        + `<button type="button" class="star" data-watch="${esc(t.id)}" aria-pressed="true">&#9733;</button></li>`; }).join("");
      document.querySelector(".empty").hidden = rows.length > 0;
      countdown(mine); paint();
      // The calendar: one month grid (Sunday first, US) for this month and each later month with a date of the list.
      // Every date of a title is on it (a film's cinema and digital dates both).
      const cal = document.getElementById("mycal");
      const evs = rows.flatMap((t) => t.events.map((e) => ({ t, e }))).filter((x) => x.e.date >= today.slice(0, 8) + "01");
      const byDay = new Map();
      evs.forEach((x) => (byDay.get(x.e.date) || byDay.set(x.e.date, []).get(x.e.date)).push(x));
      const months = [...new Set([today.slice(0, 7), ...evs.map((x) => x.e.date.slice(0, 7))])].sort();
      const wd = [...Array(7)].map((_, i) => new Date(Date.UTC(2023, 0, 1 + i)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" }));
      cal.innerHTML = rows.length ? months.map((m) => {
        const y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1, first = new Date(Date.UTC(y, mo, 1)), n = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
        // This month starts at the week of today: the weeks before it are past.
        const start = m === today.slice(0, 7) ? +today.slice(8, 10) - new Date(day(today)).getUTCDay() : 1;
        const cells = [...Array(start < 1 ? 1 - start : start === 1 ? first.getUTCDay() : 0)].map(() => '<div class="d off"></div>');
        for (let d = Math.max(1, start); d <= n; d++) {
          const iso = `${m}-${String(d).padStart(2, "0")}`, xs = byDay.get(iso) || [];
          cells.push(`<div class="d${iso === today ? " today" : ""}${iso < today ? " past" : ""}${xs.length ? " has" : ""}"><span class="n">${d}</span>`
            + xs.map(({ t, e }) => `<a class="ev tag-${esc(e.kind)}" href="${esc(t.path)}" title="${esc(t.title)} · ${esc(e.label)}">`
              + (t.pic ? `<img src="${esc(t.pic)}" alt="" loading="lazy" width="46" height="69">` : "")
              + `<span>${esc(t.title)}</span><small>${esc(e.label)}</small></a>`).join("") + "</div>");
        }
        return `<section class="month"><h2>${first.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" })}</h2>`
          + `<div class="wk">${wd.map((w) => `<span>${w}</span>`).join("")}</div><div class="days">${cells.join("")}</div></section>`;
      }).join("") : "";
    });
    // Calendar or list: a choice kept in this browser.
    const myview = (v) => {
      document.getElementById("mycal").hidden = v !== "cal"; mine.hidden = v === "cal";
      document.querySelectorAll("[data-myview]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.myview === v)));
      ls.set("sic-myview", v);
    };
    document.querySelectorAll("[data-myview]").forEach((b) => b.addEventListener("click", () => myview(b.dataset.myview)));
    myview(ls.get("sic-myview", "cal") === "list" ? "list" : "cal");

    // The tabs: On my list (the calendar or the list above), Seen, Dropped, Liked (data/all.json: archived titles too).
    const marked = document.getElementById("marked"), none = document.querySelector(".markedempty");
    let all = null, tab = "list";
    const idsOf = (k) => (k === "liked" ? [...likes] : Object.keys(marks).filter((id) => marks[id] === k));
    const counts = () => document.querySelectorAll("[data-tabn]").forEach((el) => {
      const n = el.dataset.tabn === "list" ? watch.size : idsOf(el.dataset.tabn).length; el.textContent = n ? String(n) : ""; });
    const drawMarked = async () => {
      counts();
      if (tab === "list") return;
      const names = await (all ||= fetch("/data/all.json").then((r) => r.json()));
      const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      const ids = idsOf(tab).filter((id) => names[id]).reverse();
      marked.innerHTML = ids.map((id) => { const [title, path, pic] = names[id];
        return `<li class="row" data-id="${esc(id)}"><a href="${esc(path)}"><span class="pic">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy" width="46" height="69">` : '<span class="noimg"></span>'}</span>`
          + `<span class="txt"><span class="t">${esc(title)}</span><span class="sub">${id.startsWith("tv-") ? "Series" : "Film"}</span></span></a>`
          + `<button type="button" class="unmark" data-unmark="${esc(id)}" aria-label="${esc(marked.dataset.remove)}: ${esc(title)}" title="${esc(marked.dataset.remove)}">&times;</button></li>`; }).join("");
      none.hidden = ids.length > 0;
    };
    const showTab = (k) => {
      tab = k;
      document.querySelectorAll("[data-mytab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mytab === k)));
      document.querySelector("[data-listpart]").hidden = k !== "list";
      marked.hidden = k === "list"; none.hidden = true;
      drawMarked();
    };
    document.querySelectorAll("[data-mytab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.mytab)));
    marked.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-unmark]"); if (!b) return;
      const id = b.dataset.unmark;
      tab === "liked" ? setMark(id, status(id), false) : setMark(id, "");
      drawMarked();
    });
    synced.then(counts);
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
    const blob = new Blob([JSON.stringify({ app: "trackityourself", version: 1, saved: new Date().toISOString(), ids: [...watch], marks, likes: [...likes] }, null, 1)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `track-it-yourself-list-${today}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    msg(`Saved ${watch.size} ${watch.size === 1 ? "title" : "titles"}.`);
  });
  document.querySelector("[data-import]")?.addEventListener("change", async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!["trackityourself", "seeitcoming"].includes(d.app) || !Array.isArray(d.ids)) throw new Error("not a list");
      const okId = (x) => /^(tv|movie)-\d{1,9}$/.test(x);
      const ids = d.ids.filter((x) => okId(x) && !watch.has(x));
      ids.forEach((x) => watch.add(x));
      const more = Object.entries(d.marks || {}).filter(([x, v]) => okId(x) && !marks[x] && !watch.has(x) && ["seen", "dropped"].includes(v));
      more.forEach(([x, v]) => { marks[x] = v; });
      Object.entries(d.marks || {}).forEach(([x, v]) => { if (v === "watching" && ids.includes(x)) marks[x] = v; });
      const hearts = (Array.isArray(d.likes) ? d.likes : []).filter((x) => okId(x) && !likes.has(x));
      hearts.forEach((x) => likes.add(x));
      save();
      msg(`Added ${ids.length} ${ids.length === 1 ? "title" : "titles"} to your list.`);
      new Set([...ids, ...more.map(([x]) => x), ...hearts]).forEach((id) => post("/api/mark", { id, voter, status: status(id), liked: likes.has(id) }));
      setTimeout(() => location.reload(), 900);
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
    const data = { v: 1, ids: [...watch].join("."), m: marks, l: [...likes].join("."), f: ls.get("sic-filters", {}), c: ls.get("sic-country", ""), view: ls.get("sic-view", ""), my: ls.get("sic-myview", "") };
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
        m: Object.fromEntries(Object.entries(raw.m || {}).filter(([k, v]) => okId(k) && ["watching", "seen", "dropped"].includes(v))),
        l: String(raw.l || "").split(".").filter(okId),
        f: Object.fromEntries(Object.entries(raw.f || {}).filter(([k, v]) => /^\/[\w\/-]*$/.test(k) && typeof v === "string" && v.length < 400).slice(-40)),
        c: ok(raw.c, ["US", "GB", "CA", "AU", "IE"]), view: ok(raw.view, ["grid", "list"]), my: ok(raw.my, ["cal", "list"]) };
    } catch { d = null; }
    takeBox.hidden = false;
    const p = takeBox.querySelector("[data-taketext]"), n = (t, k) => t.replace("{n} titles", k === 1 ? "1 title" : `${k} titles`);
    if (!d) { p.textContent = ml.dataset.bad; takeBox.querySelector("[data-takeyes]").hidden = true; }
    else p.textContent = n(p.dataset.taketext, d.ids.length);
    const done = () => history.replaceState(null, "", location.pathname);
    takeBox.querySelector("[data-takeno]").addEventListener("click", () => { takeBox.hidden = true; done(); });
    takeBox.querySelector("[data-takeyes]").addEventListener("click", () => {
      const add = d.ids.filter((x) => !watch.has(x));
      const touched = new Set([...add, ...Object.keys(d.m).filter((x) => !marks[x]), ...d.l.filter((x) => !likes.has(x))]);
      add.forEach((x) => watch.add(x));
      Object.entries(d.m).forEach(([x, v]) => {   // a status this browser has already wins
        if (marks[x] || (watch.has(x) && !add.includes(x))) return;
        marks[x] = v; v === "watching" ? watch.add(x) : watch.delete(x);
      });
      d.l.forEach((x) => likes.add(x));
      save();
      ls.set("sic-filters", d.f);
      if (d.c) ls.set("sic-country", d.c);
      if (d.view) ls.set("sic-view", d.view);
      if (d.my) ls.set("sic-myview", d.my);
      touched.forEach((id) => post("/api/mark", { id, voter, status: status(id), liked: likes.has(id) }));
      takeBox.querySelector("[data-takemsg]").textContent = n(ml.dataset.taken, add.length);
      done();
      setTimeout(() => location.reload(), 900);
    });
  }

  // "Request a feature": the shared Prompt It Yourself form, with the three questions we want answered.
  const ASK = "What should Track It Yourself do for you?\n\n\nWhy do you need it?\n\n\nWould this make you a supporter of the site? What else would?\n";
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest("[data-request]")) return;
    if (window.piyReport) window.piyReport.open("request", ASK);
    else location.href = `mailto:contact@promptityourself.com?subject=${encodeURIComponent("Track It Yourself: feature request")}&body=${encodeURIComponent(ASK)}`;
  });

  // The account box (My list) and the newsletter page.
  const box = document.getElementById("account");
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
          location.replace(r?.ok ? "/my?in=1" : "/my?in=0");
        });
      }
      if (signedIn) {
        const ok = (signedIn === "1" || signedIn === "2") && acct;
        amsg.textContent = ok ? amsg.dataset.welcome : amsg.dataset.old;
        history.replaceState(null, "", location.pathname + location.hash);
        if (signedIn === "1" && acct) box.scrollIntoView({ block: "center" });
      }
    });
    box.querySelector("[data-signin]").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = ev.target, m = box.querySelector("[data-signmsg]");
      const r = await post("/api/signin", { email: f.email.value, voter, news: f.news.checked });
      m.textContent = r?.ok ? m.dataset.sent : "This email address does not work. Check it and try again.";
    });
    box.querySelector("[data-newsme]").addEventListener("change", (ev) => post("/api/me/news", { on: ev.target.checked }));
    box.querySelector("[data-mydata]").addEventListener("click", async () => {
      const r = await fetch("/api/me", { cache: "no-store" }); if (!r.ok) return;
      const blob = new Blob([JSON.stringify(await r.json(), null, 1)], { type: "application/json" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `track-it-yourself-my-data-${today}.json` });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    box.querySelector("[data-signout]").addEventListener("click", async () => { await post("/api/signout", {}); forget(); location.reload(); });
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
      const r = await post("/api/news", { email: ev.target.email.value });
      m.textContent = r?.ok ? m.dataset.sent : "This email address does not work. Check it and try again.";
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
  synced.then(() => { paint(); if (filtering && st.mine.size) filter(); });
})();
