// Track It Yourself: the one script of every page. No cookies, no third party.
// localStorage: sic-watch (the starred ids, the list lives only here), sic-voter (a random id, so one browser counts
// once per title), sic-first (the day of the first visit, to count returning visitors), sic-filter, sic-view (grid or list), piy-strip-closed. The search box filters in the page: nothing is sent.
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
      + '<a href="https://promptityourself.com/?utm_source=seeitcoming&amp;utm_medium=referral&amp;utm_campaign=project&amp;utm_content=strip" target="_blank" rel="noopener" data-piy-promo>'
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
    if (document.body.dataset.filter === "mine") filter("mine");
    const r = await post("/api/watch", { id, voter, on });
    if (r) showCount(id, r.count);
  });

  // The Filter button opens the filters; a jump closes them. The button names the filter that is on.
  const fb = document.querySelector(".filterbtn"), panel = document.getElementById("panel");
  if (fb && panel) {
    const open = (o) => { panel.hidden = !o; fb.setAttribute("aria-expanded", String(o)); };
    fb.addEventListener("click", () => open(panel.hidden));
    panel.querySelectorAll("a[href^='#']").forEach((a) => a.addEventListener("click", () => open(false)));
  }

  // Calendar filters, and the search: a title shows when it fits both.
  const norm = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const box = document.getElementById("search");
  let q = "";
  const filter = (f) => {
    document.body.dataset.filter = f;
    document.querySelectorAll(".cal section.past").forEach((s) => s.classList.toggle("open", f === "mine" || !!q || s.classList.contains("opened")));
    document.querySelectorAll("[data-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filter === f)));
    const on = document.querySelector(`[data-filter="${f}"]`), tag = document.querySelector(".filterbtn [data-active]");
    if (tag) tag.textContent = f === "all" || !on ? "" : on.textContent.replace("\u2605", "").trim();
    let any = false;
    document.querySelectorAll(".cal section").forEach((s) => {
      let n = 0;
      s.querySelectorAll("li.row").forEach((li) => {
        const show = (f === "all" || (f === "mine" ? watch.has(li.dataset.id) : li.dataset.kind === f))
          && (!q || (" " + norm(li.querySelector(".t").textContent)).includes(" " + q));
        li.hidden = !show; n += show;
      });
      s.hidden = !n; any ||= n > 0;
      const c = s.querySelector("h2 small");
      if (c) { c.dataset.all ??= c.textContent; c.textContent = f === "all" && !q ? c.dataset.all : n; }
    });
    const empty = document.querySelector(".empty"), nohit = document.querySelector(".nohit");
    if (empty && document.querySelector(".cal")) empty.hidden = any || !!q;
    if (nohit && box) { nohit.hidden = any || !q; nohit.querySelector("[data-q]").textContent = box.value; }
    document.querySelectorAll(".trend, .promo-wrap").forEach((el) => el.toggleAttribute("hidden", !!q));
    ls.set("sic-filter", f);
  };
  document.querySelectorAll("[data-showall]").forEach((b) => b.addEventListener("click", () => b.closest("section").classList.add("open", "opened")));
  // Grid (posters) or list (rows): the same markup, one class on .cal.
  const view = (v) => {
    document.querySelector(".cal").classList.toggle("grid", v === "grid");
    document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
    ls.set("sic-view", v);
  };
  if (document.querySelector(".cal")) {   // the calendar, and every topic page (no filters, no search there)
    document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => view(b.dataset.view)));
    view(ls.get("sic-view", "grid") === "list" ? "list" : "grid");
  }
  if (box) {
    document.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => filter(b.dataset.filter)));
    filter(ls.get("sic-filter", "all"));
    const run = () => { q = norm(box.value); filter(document.body.dataset.filter); };
    box.addEventListener("input", run);
    box.form.addEventListener("submit", (ev) => { ev.preventDefault(); box.blur(); run(); });
    const p = new URLSearchParams(location.search).get("q");
    if (p) { box.value = p; run(); }
    if (location.hash === "#search" || p) box.focus();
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
    const blob = new Blob([JSON.stringify({ app: "seeitcoming", version: 1, saved: new Date().toISOString(), ids: [...watch] }, null, 1)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `track-it-yourself-list-${today}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    msg(`Saved ${watch.size} ${watch.size === 1 ? "title" : "titles"}.`);
  });
  document.querySelector("[data-import]")?.addEventListener("change", async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== "seeitcoming" || !Array.isArray(d.ids)) throw new Error("not a list");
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
