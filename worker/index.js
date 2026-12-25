// Track It Yourself API. Everything else is a static file (wrangler.jsonc assets, built by tools/build.py).
//   POST /api/watch {"id","voter","on"} -> {"id","count"}: a browser stars (on) or unstars a title; one row per browser and title
//   GET  /api/watch?ids=a,b            -> {"counts": {id: n}}: how many browsers star each title (at most 50 ids)
//   POST /api/hit {"path","returning"}   -> 204: one page view, counted per day and path (hit.back: views from a browser
//        first seen on an earlier day); nothing that names a person
//   POST /api/cal {"voter"}            -> {"key"}: the browser's calendar key, sha-256 of its voter id (a link that can read
//        the list, never change it); kept in cal so the feed finds the voter
//   GET  /api/cal/<key>.ics              -> the browser's list as a calendar feed (iCalendar): every date of every starred title,
//        an all-day event; a calendar app asks again every few hours, so a star or a new date shows up by itself
//   /api/mark, /api/signin, /api/me*, /api/signout, /api/news*, /api/admin/send: the statuses, the accounts and the newsletter
//        (worker/account.js, its head)
//   /api/find, /api/shows, /api/tv/<id>.json, /show/<number>: the series people know (TVmaze) (worker/catalogue.js, its head)
// The PoC numbers (README "Burn") come from these two tables: tools/stats.sh reads them.
// Our own visits are not counted: OWN_IP, below. No IP and no user agent is stored. FORM_LIMIT is a burst brake per IP and endpoint, held only by Cloudflare.
import { SCHEMA as MORE, LISTED, THEIRS, route, wants } from "./account.js";
import { catalogue, withShows } from "./catalogue.js";

const SCHEMA = [
  "create table if not exists watch (voter text not null, id text not null, at text not null default (datetime('now')), primary key (voter, id))",
  "create table if not exists hit (day text not null, path text not null, views integer not null default 0, back integer not null default 0, primary key (day, path))",
  "create table if not exists cal (key text primary key, voter text not null, at text not null default (datetime('now')))",
  "create table if not exists own (voter text primary key)",   // our own browsers and tests: not in the counts
  ...MORE,
];
const VOTER = /^[a-f0-9]{32}$/, ID = /^(tv|movie)-\d{1,9}$/, PATH = /^\/[a-z0-9\-\/]{0,120}$/;
let ready = null;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const KEY = /^\/api\/cal\/([a-f0-9]{64})\.ics$/;
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");
// iCalendar text: escape , ; \ and new lines; fold lines over 75 octets (RFC 5545 3.1)
const ics = (s) => String(s ?? "").replace(/[\\;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
const fold = (line) => {
  const out = [], enc = new TextEncoder();
  let cur = "";
  for (const ch of line) {
    if (enc.encode(cur + ch).length > 75) { out.push(cur); cur = " " + ch; } else cur += ch;
  }
  return [...out, cur].join("\r\n");
};

async function feed(env, req, voter) {
  const { results } = await env.DB.prepare(LISTED).bind(voter).all(), want = wants(results);
  const origin = new URL(req.url).origin;
  const list = await (await env.ASSETS.fetch(new Request(origin + "/data/list.json"))).json();
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Track It Yourself//trackityourself.com//EN", "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH", "X-WR-CALNAME:My list (Track It Yourself)", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H"];
  for (const t of await withShows(env, list.items, results.map((r) => r.id))) {
    for (const ev of t.events) {
      if (!want(t, ev)) continue;
      const d = ev.date.replace(/-/g, ""), next = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) + 1)).toISOString().slice(0, 10).replace(/-/g, "");
      lines.push("BEGIN:VEVENT", `UID:${t.id}-${ev.kind}${ev.season ? "-s" + ev.season : ""}@trackityourself.com`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`, "TRANSP:TRANSPARENT",
        `SUMMARY:${ics(`${t.title}: ${ev.label}`)}`, `URL:${origin}${t.path}`,
        `DESCRIPTION:${ics([t.where, `${origin}${t.path}`].filter(Boolean).join("\n"))}`, "END:VEVENT");
    }
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.map(fold).join("\r\n") + "\r\n", { headers: {
    "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=900", "x-robots-tag": "noindex" } });
}

async function count(env, id) {
  const r = await env.DB.prepare(`select count(*) n from watch where id = ? and ${THEIRS}`).bind(id).first();
  return r ? r.n : 0;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const found = await catalogue(req, env, url);
    if (found) return found;
    if (!url.pathname.startsWith("/api/")) {
      // /about.html and /about/ go to /about. The assets answer 307 (temporary); a page's address that moved for good is a
      // 301, so search engines keep only the clean one. Only these paths reach the Worker (wrangler.jsonc run_worker_first).
      const r = await env.ASSETS.fetch(req);
      if (r.status !== 307 || !r.headers.get("location")) return r;
      return new Response(null, { status: 301, headers: { location: r.headers.get("location"), "cache-control": "public, max-age=86400" } });
    }
    ready ||= env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => { ready = null; throw e; });
    await ready;

    const k = req.method === "GET" && url.pathname.match(KEY);
    if (k) {
      const r = await env.DB.prepare("select voter from cal where key = ?").bind(k[1]).first();
      return r ? feed(env, req, r.voter) : new Response("Not found", { status: 404 });
    }
    if (url.pathname === "/api/watch" && req.method === "GET") {
      const ids = (url.searchParams.get("ids") || "").split(",").filter((x) => ID.test(x)).slice(0, 50);
      if (!ids.length) return json({ counts: {} });
      const { results } = await env.DB.prepare(`select id, count(*) n from watch where id in (${ids.map(() => "?").join(",")}) and ${THEIRS} group by id`)
        .bind(...ids).all();
      return json({ counts: Object.fromEntries(results.map((r) => [r.id, r.n])) });
    }
    if (req.method === "POST" && env.FORM_LIMIT) {
      // one budget per IP and endpoint: page views (/api/hit) never use up the budget of a star or a calendar link
      // (the dev server: one budget per visitor, as all the parallel tests come from one address)
      const from = env.TEST_MAIL ? (await req.clone().json().catch(() => null))?.voter : req.headers.get("cf-connecting-ip");
      const { success } = await env.FORM_LIMIT.limit({ key: `${from || "local"} ${url.pathname}` });
      if (!success) return json({ error: "too many requests" }, 429);
    }
    // Our own address (the secret OWN_IP, never in git; tools/own_ip.sh keeps it right): no page view, and its stars do not count.
    if (req.method === "POST" && env.OWN_IP && req.headers.get("cf-connecting-ip") === env.OWN_IP) {
      if (url.pathname === "/api/hit") return json({ own: true });
      const v = ["/api/mark", "/api/watch"].includes(url.pathname) && (await req.clone().json().catch(() => null))?.voter;
      if (VOTER.test(v || "")) await env.DB.prepare("insert or ignore into own (voter) values (?)").bind(v).run();
    }
    const body = () => req.json().catch(() => null);
    const out = await route(req, env, url, body);
    if (out) return out;
    if (req.method !== "POST" || !["/api/watch", "/api/hit", "/api/cal"].includes(url.pathname)) return json({ error: "not found" }, 404);
    const b = await body();
    if (!b || typeof b !== "object") return json({ error: "bad request" }, 400);

    if (url.pathname === "/api/hit") {
      if (typeof b.path !== "string" || !PATH.test(b.path)) return json({ error: "bad path" }, 400);
      const day = new Date().toISOString().slice(0, 10);
      await env.DB.prepare("insert into hit (day, path, views, back) values (?, ?, 1, ?) on conflict (day, path) do update set views = views + 1, back = back + excluded.back")
        .bind(day, b.path, b.returning === true ? 1 : 0).run();
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/api/cal") {
      if (!VOTER.test(b.voter || "")) return json({ error: "bad request" }, 400);
      const key = await sha(b.voter);
      await env.DB.prepare("insert or ignore into cal (key, voter) values (?, ?)").bind(key, b.voter).run();
      return json({ key });
    }
    if (!VOTER.test(b.voter || "") || !ID.test(b.id || "")) return json({ error: "bad request" }, 400);
    await env.DB.prepare(b.on === false ? "delete from watch where voter = ? and id = ?" : "insert or ignore into watch (voter, id) values (?, ?)")
      .bind(b.voter, b.id).run();
    return json({ id: b.id, count: await count(env, b.id) });
  },
};
