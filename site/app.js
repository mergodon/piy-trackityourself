// Track It Yourself: the one script of every page. No cookies, no third party.
// localStorage: sic-watch (the starred ids, the list lives only here), sic-voter (a random id, so one browser counts
// once per title), sic-first (the day of the first visit, to count returning visitors), sic-view (grid or list), piy-strip-closed. The search box filters in the page: nothing is sent.
// The Worker API (worker/index.js): POST /api/watch, GET /api/watch?ids=, POST /api/hit.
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
  const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);

  // One count per page view: the path, and whether this browser came on an earlier day. Nothing that names a person.
  post("/api/hit", { path: location.pathname, returning: first < today });

  // Prompt It Yourself strip above the bar. One tap closes it for a day.
  const closed = Number(ls.get("piy-strip-closed", 0)) || 0;
  const bar = document.querySelector("header.bar");
  if (bar && Date.now() - closed > 864e5) {
    bar.insertAdjacentHTML("beforebegin", '<div class="piy-strip" role="complementary" aria-label="How this site was made">'
      + '<a href="https://promptityourself.com/?utm_source=trackityourself&amp;utm_medium=referral&amp;utm_campaign=project&amp;utm_content=strip" target="_blank" rel="noopener" data-piy-promo>'
      + '<img src="/img/piy-tile.svg" alt="" width="22" height="22"><span>This site was prompted. Want to learn it for free?</span></a>'
      + '<button type="button" aria-label="Close" title="Close">&times;</button></div>');
    const strip = bar.previousElementSibling;
    strip.querySelector("button").addEventListener("click", () => { ls.set("piy-strip-closed", Date.now()); strip.remove(); });
  }

  // "in 3 days", drawn here so a page built last night is still right today.
  const day = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  const countdown = (root) => root.querySelectorAll(".cd[data-date]").forEach((el) => {
    const n = Math.round((day(el.dataset.date) - day(today)) / 864e5);
    el.textContent = n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 0 ? `in ${n} days` : `${-n} days ago`;
    el.classList.toggle("soon", n >= 0 && n <= 7);
  });

  // Stars and the Watch button.
  const paint = () => {
    const my = document.querySelector("[data-my]");
    if (my) my.textContent = watch.size ? `My list (${watch.size})` : "My list";
    document.querySelectorAll("[data-watch]").forEach((b) => {
    const on = watch.has(b.dataset.watch);
    b.setAttribute("aria-pressed", String(on));
    if (b.classList.contains("star")) b.innerHTML = on ? "&#9733;" : "&#9734;";
    else { b.querySelector(".s").innerHTML = on ? "&#9733;" : "&#9734;"; b.querySelector(".l").textContent = on ? "On my list" : "Watch"; }
    });
  };
  const showCount = (id, n) => document.querySelectorAll(`[data-count="${id}"]`).forEach((el) => {
    el.textContent = n > 0 ? `${n} ${n === 1 ? "person watches" : "people watch"} this` : "";
  });
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-watch]");
    if (!b) return;
    ev.preventDefault();
    const id = b.dataset.watch, on = !watch.has(id);
    on ? watch.add(id) : watch.delete(id);
    ls.set("sic-watch", [...watch]);
    paint();
    if (box && cal && st.kind === "mine") filter();
    const r = await post("/api/watch", { id, voter, on });
    if (r) showCount(id, r.count);
  });

  // The bar: the page we are on.
  const here = location.pathname.replace(/\/$/, "") || "/";
  document.querySelectorAll("[data-nav]").forEach((a) => { if (a.dataset.nav === here) a.setAttribute("aria-current", "page"); });

  // The Filter button opens the filters; "Show", a jump or Escape closes them.
  const fb = document.querySelector(".filterbtn"), panel = document.getElementById("panel");
  const open = (o) => { if (!fb || !panel) return; panel.hidden = !o; fb.setAttribute("aria-expanded", String(o)); };
  if (fb && panel) {
    fb.addEventListener("click", () => open(panel.hidden));
    panel.querySelectorAll("a[href^='#']").forEach((a) => a.addEventListener("click", () => open(false)));
    panel.querySelector("[data-done]")?.addEventListener("click", () => { open(false); scrollTo(0, 0); });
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

  // The search view (/search): the search box, the filters and the sort. They live in the address, never in the browser:
  // a reload or a shared link shows the same list, and a new visit starts with everything.
  try { localStorage.removeItem("sic-filter"); } catch { /* an old key: the filter is in the address now */ }
  const norm = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const box = document.getElementById("search");
  const KEYS = ["kind", "rel", "svc", "sort"];
  const st = { q: "", kind: "", rel: "", svc: "", sort: "" };
  // The known values of each filter, and their names, from the page itself: a value from the address must be one of them.
  const known = {};
  document.querySelectorAll("button[data-f], select[data-f] option").forEach((el) => {
    const k = el.dataset.f || el.parentElement.dataset.f, v = el.dataset.v ?? el.value;
    (known[k] ||= new Map()).set(v, el.textContent.replace("\u2605", "").trim());
  });
  let ranked = null;   // the "by trend" list: made at the first use, one row per title, the highest rating first
  const byTrend = () => {
    if (ranked) return ranked;
    const seen = new Set(), rows = [];
    cal.querySelectorAll("section:not(.ranked) li.row").forEach((li) => { if (!seen.has(li.dataset.id)) { seen.add(li.dataset.id); rows.push(li); } });
    rows.sort((x, y) => (+y.dataset.score) - (+x.dataset.score));
    cal.insertAdjacentHTML("afterbegin", '<section class="ranked" id="by-trend"><h2>By trend rating <small></small></h2><ol class="list"></ol></section>');
    ranked = cal.firstElementChild;
    const ol = ranked.querySelector("ol");
    rows.forEach((li) => { const c = li.cloneNode(true); c.classList.remove("more"); ol.append(c); });
    countdown(ranked); paint();
    return ranked;
  };
  const apply = (push) => {
    const trend = st.sort === "trend";
    if (trend) byTrend();
    let total = 0;
    const ids = new Set();
    cal.querySelectorAll("section").forEach((s) => {
      const isRanked = s.classList.contains("ranked");
      if (isRanked !== trend) { s.hidden = true; return; }
      let n = 0;
      s.querySelectorAll("li.row").forEach((li) => {
        const d = li.dataset;
        const show = (!st.kind || (st.kind === "mine" ? watch.has(d.id) : d.kind === st.kind))
          && (!st.rel || d.ev === st.rel) && (!st.svc || d.svc.split(" ").includes(st.svc))
          && (!st.q || (" " + norm(li.querySelector(".t").textContent)).includes(" " + st.q));
        li.hidden = !show; n += show;
        if (show) ids.add(d.id);
      });
      s.hidden = !n; total += n;
      const filtered = !!(st.q || st.kind || st.rel || st.svc);
      if (s.classList.contains("past")) s.classList.toggle("open", filtered || s.classList.contains("opened"));
      const c = s.querySelector("h2 small");
      if (c) { c.dataset.all ??= c.textContent; c.textContent = filtered || isRanked ? n : c.dataset.all; }
    });
    // The panel and the button say what is on.
    document.querySelectorAll("button[data-f]").forEach((b) => b.setAttribute("aria-pressed", String(st[b.dataset.f] === b.dataset.v)));
    const sel = document.querySelector('select[data-f="svc"]'); if (sel) sel.value = st.svc;
    document.querySelectorAll(".jump a").forEach((a) => { a.hidden = !!document.getElementById(a.hash.slice(1))?.hidden; });
    const jb = document.querySelector(".jumpbox"); if (jb) jb.hidden = trend;
    const on = KEYS.filter((k) => st[k]);
    const tag = document.querySelector(".filterbtn [data-active]"); if (tag) tag.textContent = on.length ? String(on.length) : "";
    const nEl = document.querySelector("[data-n]"); if (nEl) nEl.textContent = `${ids.size} ${ids.size === 1 ? "title" : "titles"}`;
    const chips = document.querySelector("[data-chips]");
    if (chips) {
      chips.hidden = !on.length;
      chips.replaceChildren(...on.map((k) => {
        const label = known[k].get(st[k]), b = document.createElement("button"), x = document.createElement("span");
        b.type = "button"; b.dataset.unset = k; b.setAttribute("aria-label", `Remove ${label}`); b.textContent = `${label} `;
        x.setAttribute("aria-hidden", "true"); x.textContent = "\u00d7"; b.append(x);
        return b;
      }));
    }
    const empty = document.querySelector(".empty"), nohit = document.querySelector(".nohit");
    if (empty) empty.hidden = !(st.kind === "mine" && !watch.size);
    if (nohit) nohit.hidden = total > 0 || (st.kind === "mine" && !watch.size);
    // The address keeps the state: Back works, a link can be shared.
    const u = new URLSearchParams();
    if (box?.value.trim()) u.set("q", box.value.trim());
    on.forEach((k) => u.set(k, st[k]));
    const url = location.pathname + (u.toString() ? "?" + u : "") + location.hash;
    if (url !== location.pathname + location.search + location.hash) history[push ? "pushState" : "replaceState"](null, "", url);
  };
  const filter = () => apply(false);
  if (box && cal) {
    const read = () => {
      const u = new URLSearchParams(location.search);
      KEYS.forEach((k) => { const v = u.get(k) || ""; st[k] = known[k]?.has(v) ? v : ""; });   // an unknown value: ignored
      box.value = u.get("q") || ""; st.q = norm(box.value);
    };
    read();
    document.querySelectorAll("button[data-f]").forEach((b) => b.addEventListener("click", () => { st[b.dataset.f] = b.dataset.v; apply(true); }));
    document.querySelector('select[data-f="svc"]')?.addEventListener("change", (ev) => { st.svc = ev.target.value; apply(true); });
    document.querySelector("[data-reset]")?.addEventListener("click", () => { KEYS.forEach((k) => { st[k] = ""; }); apply(true); });
    document.querySelector("[data-chips]")?.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-unset]"); if (b) { st[b.dataset.unset] = ""; apply(true); }
    });
    box.addEventListener("input", () => { st.q = norm(box.value); apply(false); });
    box.form.addEventListener("submit", (ev) => { ev.preventDefault(); box.blur(); st.q = norm(box.value); apply(false); });
    addEventListener("popstate", () => { read(); apply(false); });
    apply(false);
    if (box.value || location.hash === "#search") box.focus();
  }

  // My list: drawn from /data/list.json.
  const mine = document.getElementById("mine");
  if (mine) {
    fetch("/data/list.json").then((r) => r.json()).then((d) => {
      const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
      const next = (t) => t.events.find((e) => e.date >= today) || t.events[t.events.length - 1];
      const rows = d.items.filter((t) => watch.has(t.id)).sort((a, b) => next(a).date.localeCompare(next(b).date));
      const fmt = (s) => { const o = { timeZone: "UTC" }, x = new Date(day(s));   // "Sun Dec 20", as the build writes it
        return `${x.toLocaleDateString("en-US", { ...o, weekday: "short" })} ${x.toLocaleDateString("en-US", { ...o, month: "short" })} ${x.getUTCDate()}`; };
      mine.innerHTML = rows.map((t) => { const e = next(t); return `<li class="row" data-id="${esc(t.id)}"><a href="${esc(t.path)}">`
        + '<span class="pic">' + (t.poster ? `<img src="${esc(t.poster)}" alt="" loading="lazy" width="46" height="69">` : '<span class="noimg"></span>') + '</span>'
        + `<span class="txt"><span class="t">${esc(t.title)}</span><span class="sub"><b class="tag tag-${esc(e.kind)}">${esc(e.label)}</b> ${esc(t.where)}</span></span>`
        + `<span class="when"><time datetime="${esc(e.date)}">${fmt(e.date)}</time><span class="cd" data-date="${esc(e.date)}"></span></span></a>`
        + `<button type="button" class="star" data-watch="${esc(t.id)}" aria-pressed="true">&#9733;</button></li>`; }).join("");
      document.querySelector(".empty").hidden = rows.length > 0;
      countdown(mine); paint();
    });
  }

  // A title page shows how many people watch it.
  const art = document.querySelector("article.title[data-id]");
  if (art) fetch(`/api/watch?ids=${encodeURIComponent(art.dataset.id)}`).then((r) => (r.ok ? r.json() : null))
    .then((d) => d && showCount(art.dataset.id, d.counts[art.dataset.id] || 0)).catch(() => {});

  // Save and load the list as a file. It stays a browser list: nothing goes to the server.
  const msg = (t) => document.querySelectorAll("[data-msg]").forEach((el) => { el.textContent = t; });
  document.querySelector("[data-export]")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ app: "trackityourself", version: 1, saved: new Date().toISOString(), ids: [...watch] }, null, 1)], { type: "application/json" });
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
      const ids = d.ids.filter((x) => /^(tv|movie)-\d{1,9}$/.test(x) && !watch.has(x));
      ids.forEach((x) => watch.add(x));
      ls.set("sic-watch", [...watch]);
      msg(`Added ${ids.length} ${ids.length === 1 ? "title" : "titles"} to your list.`);
      ids.forEach((id) => post("/api/watch", { id, voter, on: true }));
      setTimeout(() => location.reload(), 900);
    } catch { msg("This file is not a Track It Yourself list."); }
    ev.target.value = "";
  });

  // "Request a feature": the shared Prompt It Yourself form, with the three questions we want answered.
  const ASK = "What should Track It Yourself do for you?\n\n\nWhy do you need it?\n\n\nWould this make you a supporter of the site? What else would?\n";
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest("[data-request]")) return;
    if (window.piyReport) window.piyReport.open("request", ASK);
    else location.href = `mailto:contact@promptityourself.com?subject=${encodeURIComponent("Track It Yourself: feature request")}&body=${encodeURIComponent(ASK)}`;
  });

  countdown(document); paint();
})();
