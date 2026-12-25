// Every series TVmaze knows (tools/catalogue.py fills env.CAT each night), for a title that is not in our calendar:
//   GET /api/find?q=         -> {"items"}: at most 40 series that may fit; the browser gives the score and the order (site/app.js find)
//   GET /api/shows?ids=a,b   -> {"items"}: these series, with their dates to come (at most 500 ids), in the shape of /data/list.json
//   GET /api/tv/<id>.json    -> {"u","s"}: the episodes, in the shape of /data/tv/<id>.json: read from TVmaze, kept 6 hours by Cloudflare
//   GET /show/<number>       -> its page: dist/show.html (tools/build.py show_shell) with the words of the series. A series with a page of
//                               its own goes there. Not for search engines: 92,000 short pages would only hurt the good ones.
// A search word is never stored.
const COLS = "s.id, s.title, s.year, s.ended, s.status, s.type, s.lang, s.net, s.country, s.genres, s.pic, s.weight, s.next";
const json = (body, status = 200, cache = "no-store") => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": cache } });
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const norm = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();   // as in site/app.js

// The dates of a series: the next episode, and each new season after it (one event a season, as in the calendar).
function events(next) {
  const today = new Date().toISOString().slice(0, 10), out = [];
  for (const [season, n, , date] of next ? JSON.parse(next) : []) {
    if (date < today) continue;
    if (n === 1 && !out.some((e) => e.season === season)) out.push({ date, kind: season === 1 ? "series" : "season", label: season === 1 ? "New series" : `Season ${season}`, season });
    else if (!out.length) out.push({ date, kind: "episode", label: `Season ${season}, episode ${n}`, season });
  }
  return out;
}
const item = (r) => ({ id: `tv-${r.id}`, kind: "tv", title: r.title, path: `/show/${r.id}`, genres: JSON.parse(r.genres), network: r.net || "", rank: r.weight,
  pic: r.pic, where: r.net || "", year: r.year, ended: r.ended, events: events(r.next) });

export async function shows(env, ids) {
  const n = [...new Set(ids)].filter((x) => /^tv-\d{1,9}$/.test(x)).slice(0, 500).map((x) => +x.slice(3));
  if (!n.length) return [];
  const { results } = await env.CAT.prepare(`select ${COLS} from show s where s.id in (select value from json_each(?))`).bind(JSON.stringify(n)).all();
  return results.map(item);
}
// The titles of a visitor's list that left the calendar, or were never in it: added to the items of list.json (the feed, the newsletter).
export async function withShows(env, items, ids) {
  const have = new Set(items.map((t) => t.id));
  return [...items, ...await shows(env, ids.filter((id) => !have.has(id))).catch(() => [])];
}

async function find(env, q) {
  const ws = norm(q).split(" ").filter(Boolean).slice(0, 8), flat = ws.join("").slice(0, 60);
  if (flat.length < 2) return [];
  const run = [], index = (match, order, n) => run.push(env.CAT.prepare(`select ${COLS} from find f join show s on s.id = f.rowid where find match ? order by ${order} limit ${n}`).bind(match));
  // the title that starts with these words: the best known first
  run.push(env.CAT.prepare(`select ${COLS} from show s where s.norm >= ?1 and s.norm < ?1 || '{' order by s.weight desc limit 12`).bind(ws.join(" ")));
  const long = ws.filter((w) => w.length > 2);
  if (long.length) index(long.map((w) => `norm:"${w}"`).join(" AND "), "s.weight desc", 16);   // every word somewhere in the title
  if (flat.length > 3) {   // a typo, or no space ("spiderman"): the titles that share the most groups of three letters
    const tri = [...new Set(Array.from({ length: flat.length - 2 }, (_, i) => `"${flat.slice(i, i + 3)}"`))];
    index(`flat:(${tri.join(" OR ")})`, "f.rank", 24);
  }
  const rows = (await env.CAT.batch(run)).flatMap((r) => r.results);
  return [...new Map(rows.map((r) => [r.id, r])).values()].slice(0, 40).map(item);
}

async function episodes(id) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`https://api.tvmaze.com/shows/${id}?embed=episodes`, { headers: { "user-agent": "trackityourself.com (open source release calendar)" }, cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 21600, "404": 3600, "429": 0, "500-599": 0 } } });
    if (r.status === 404) return json({ error: "not found" }, 404);
    if (r.ok) {
      const d = await r.json(), s = {};
      for (const x of d._embedded?.episodes || []) {   // the same rules as tools/library.py episodes()
        if ((x.type ?? "regular") !== "regular" || !x.number) continue;
        const name = (x.name || "").trim();
        (s[x.season] ||= []).push([x.number, /^(episode\s*#?[\d.]+|tba|tbd|untitled.*)$/i.test(name) ? "" : name, x.airdate || "", x.rating?.average ?? null]);
      }
      return json({ u: d.url, s }, 200, "public, max-age=3600");
    }
    await new Promise((ok) => setTimeout(ok, 700 * (i + 1)));   // TVmaze's limit: 20 calls in 10 seconds
  }
  return json({ error: "try again" }, 503);
}

const missing = async (env, origin) => new Response((await env.ASSETS.fetch(new Request(origin + "/404"))).body, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });

async function page(env, origin, id) {
  const all = await (await env.ASSETS.fetch(new Request(origin + "/data/all.json"))).json();
  if (all[`tv-${id}`]) return new Response(null, { status: 302, headers: { location: all[`tv-${id}`][1], "cache-control": "no-store" } });
  const r = await env.CAT.prepare("select * from show where id = ?").bind(id).first();
  if (!r) return missing(env, origin);
  const t = item(r), long = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const years = r.year ? (r.ended ? (r.ended === r.year ? `${r.year}` : `${r.year}-${r.ended}`) : `${r.year}`) : "";
  const facts = [["On", r.net], ["Genre", t.genres.join(", ")], ["Years", years], ["Language", r.lang]].filter(([, v]) => v);
  const put = {
    id: String(id), title: esc(r.title), summary: esc(r.summary) || "No summary yet.",
    poster: r.pic ? `<img class="poster" src="${esc(r.pic.replace("/medium_portrait/", "/original_untouched/"))}" alt="Poster of ${esc(r.title)}" width="342" height="513">` : "",
    events: t.events.map((e) => `<li><b class="tag tag-${e.kind}">${esc(e.label)}</b> <time datetime="${e.date}">${long(e.date)}</time> <span class="cd" data-date="${e.date}"></span></li>`).join(""),
    score: r.score ? `${r.score.toFixed(1)}<small>/10</small>` : "", facts: facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join(""),
    url: esc(r.url), ics: esc(JSON.stringify(t.events.map((e) => ({ d: e.date, k: e.kind, l: e.label, s: e.season })))),
  };
  const shell = await (await env.ASSETS.fetch(new Request(origin + "/show"))).text();
  return new Response(shell.replaceAll('/show"', `/show/${id}"`).replace(/\{\{(\w+)\}\}/g, (m, k) => put[k] ?? ""), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=600", "x-robots-tag": "noindex" } });
}

export async function catalogue(req, env, url) {
  const p = url.pathname, show = p.match(/^\/show(?:\/([1-9]\d{0,8}))?\/?$/), eps = p.match(/^\/api\/tv\/([1-9]\d{0,8})\.json$/);
  if (p === "/show" || p.startsWith("/show/") || p === "/show.html") return show?.[1] ? page(env, url.origin, +show[1]) : missing(env, url.origin);
  if (req.method !== "GET") return null;
  if (p === "/api/find") return json({ items: await find(env, (url.searchParams.get("q") || "").slice(0, 100)) });
  if (p === "/api/shows") return json({ items: await shows(env, (url.searchParams.get("ids") || "").split(",")) });
  return eps ? episodes(+eps[1]) : null;
}
