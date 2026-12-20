// Track It Yourself API. Everything else is a static file (wrangler.jsonc assets, built by tools/build.py).
//   POST /api/watch {"id","voter","on"} -> {"id","count"}: a browser stars (on) or unstars a title; one row per browser and title
//   GET  /api/watch?ids=a,b            -> {"counts": {id: n}}: how many browsers star each title (at most 50 ids)
//   POST /api/hit {"path","returning"}   -> 204: one page view, counted per day and path (hit.back: views from a browser
//        first seen on an earlier day); nothing that names a person
// The PoC numbers (README "Burn") come from these two tables: tools/stats.sh reads them.
// No IP and no user agent is stored. FORM_LIMIT is a burst brake per IP, held only by Cloudflare.
const SCHEMA = [
  "create table if not exists watch (voter text not null, id text not null, at text not null default (datetime('now')), primary key (voter, id))",
  "create table if not exists hit (day text not null, path text not null, views integer not null default 0, back integer not null default 0, primary key (day, path))",
];
const VOTER = /^[a-f0-9]{32}$/, ID = /^(tv|movie)-\d{1,9}$/, PATH = /^\/[a-z0-9\-\/]{0,120}$/;
let ready = null;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function count(env, id) {
  const r = await env.DB.prepare("select count(*) n from watch where id = ?").bind(id).first();
  return r ? r.n : 0;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    ready ||= env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => { ready = null; throw e; });
    await ready;

    if (url.pathname === "/api/watch" && req.method === "GET") {
      const ids = (url.searchParams.get("ids") || "").split(",").filter((x) => ID.test(x)).slice(0, 50);
      if (!ids.length) return json({ counts: {} });
      const { results } = await env.DB.prepare(`select id, count(*) n from watch where id in (${ids.map(() => "?").join(",")}) group by id`)
        .bind(...ids).all();
      return json({ counts: Object.fromEntries(results.map((r) => [r.id, r.n])) });
    }
    if (req.method !== "POST" || !["/api/watch", "/api/hit"].includes(url.pathname)) return json({ error: "not found" }, 404);
    if (env.FORM_LIMIT) {
      const { success } = await env.FORM_LIMIT.limit({ key: req.headers.get("cf-connecting-ip") || "local" });
      if (!success) return json({ error: "too many requests" }, 429);
    }
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== "object") return json({ error: "bad request" }, 400);

    if (url.pathname === "/api/hit") {
      if (typeof b.path !== "string" || !PATH.test(b.path)) return json({ error: "bad path" }, 400);
      const day = new Date().toISOString().slice(0, 10);
      await env.DB.prepare("insert into hit (day, path, views, back) values (?, ?, 1, ?) on conflict (day, path) do update set views = views + 1, back = back + excluded.back")
        .bind(day, b.path, b.returning === true ? 1 : 0).run();
      return new Response(null, { status: 204 });
    }
    if (!VOTER.test(b.voter || "") || !ID.test(b.id || "")) return json({ error: "bad request" }, 400);
    await env.DB.prepare(b.on === false ? "delete from watch where voter = ? and id = ?" : "insert or ignore into watch (voter, id) values (?, ?)")
      .bind(b.voter, b.id).run();
    return json({ id: b.id, count: await count(env, b.id) });
  },
};
