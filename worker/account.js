// Accounts, statuses and the newsletter (worker/index.js routes here). Lean on purpose: an account is an email address
// attached to one voter id. The list was always kept per voter (the watch table, for the counts and the calendar feed),
// so a signed-in browser simply takes the account's voter id: every device then reads and writes the same rows.
//
//   POST /api/mark {"voter","id","status","liked","track"} -> {"id","count"}: a title's status (want, watching, seen, dropped, no =
//        "Not for me", skip = did not see it, both from the game, or "" for none) and the heart. want and watching are on the
//        list (the watch table: the calendar, the feed, the count); the others are not. One mark row per voter and title, only
//        while it holds something. track: the stars and the episodes (trackOk below), null for none, left out: it stays as it is.
//        {"voter","many":[{"id","status","liked","track"}]}: up to 500 at once (the game, a loaded file, a My link) -> {"ok"}
//   POST /api/signin {"email","voter","news"} -> {"ok"}: emails a sign-in link (30 minutes, usable more than once in that
//        time) and sets tiy_n, a nonce cookie of this browser. The same answer for every address; 502 when the email
//        service refused it (then no link is kept).
//   GET  /api/signin?t=   -> in the browser that asked (tiy_n matches): 303 /my?in=1 with the session cookie (tiy, HttpOnly,
//        a year). In any other browser (another device, a mail scanner, a link someone sent you): 303 /account?confirm=<t>, where
//        the page names the account and asks first (POST /api/signin/confirm {"t"}; GET /api/signin/who?t= -> {"email"}).
//        So nobody signs you into their account by sending you their link. A new account gets a voter id made here, never
//        the browser's (an id someone chose could read the list); the browser's own list then joins by /api/me/merge.
//        news: 1 turns the newsletter on (the link proves the address). A dead link: /account?in=0.
// Every POST that acts on a session wants content-type application/json: a page of another site cannot send that without
// a CORS preflight, which this Worker never answers.
//   GET  /api/me          -> {"email","voter","news","ids","marks","likes","tracks","prefs"} or 401; prefs: the choices (PREFS below) that
//        the account holds, null for the demo account (many people share it)
//   POST /api/me/prefs {"voter", "set": {name: value}} -> {"ok","kept"}: one row per choice (the filters: one per page, "filters /browse"), the last
//        write wins. kept: the names stored; a value that is not valid is not. 409 when voter is not this account's (the browser
//        still holds another account's choices)
//   POST /api/me/merge {"from"} -> the same: the rows of the browser's own voter id move to the account's
//   POST /api/me/news {"on"}    -> {"news"}
//   POST /api/me/delete         -> {"ok"}: the account, its sessions, its newsletter row, its list, statuses, choices and calendar key
//   POST /api/signout           -> {"ok"}: this session only
//   POST /api/news {"email"}    -> {"ok"}: a confirm email; on only after its link (GET /api/news/confirm?t= -> 303 /newsletter?news=on)
//   POST /api/news/off?t=       -> 200: unsubscribed (the email's one-click List-Unsubscribe; the page's button posts the same)
//   GET  /api/news/off?t=       -> 303 /newsletter?off=<t>: the page asks first (a mail scanner opens every link)
//   POST /api/admin/send (x-admin-key) {"issue","subject","html","text"} -> {"sent","left"}: one batch of the monthly issue
//        (tools/newsletter.py); each subscriber once per issue (the sent table). {{mine}} / {{mine_text}}: the reader's own
//        dates in the month (signed in), {{unsub}}: their unsubscribe link.
//   GET  /api/demo?k=<DEMO_KEY> -> 303 /my?in=2, signed in as the demo account (demo@trackityourself.com) with a fresh list
//        made from tonight's data: for the how-to video and for a quick look. Every visit resets it; it never gets a newsletter.
// Kept, and for how long (/about#privacy): an account until it is deleted; a session a year; a sign-in link 30 minutes; a
// newsletter address until it unsubscribes (then it is deleted), an unconfirmed one 7 days.
// TEST_MAIL (.dev.vars only, never in wrangler.jsonc): an email goes to the outbox table instead, and GET /api/test/outbox?to=
// reads the last one: the tests sign in without a mailbox. No address is ever logged.
export const SCHEMA = [
  "create table if not exists mark (voter text not null, id text not null, status text, liked integer not null default 0, at text not null default (datetime('now')), primary key (voter, id))",
  "create table if not exists account (email text primary key, voter text not null unique, at text not null default (datetime('now')))",
  "create table if not exists signin (hash text primary key, email text not null, nonce text not null, news integer not null default 0, until text not null)",
  "create table if not exists session (hash text primary key, email text not null, until text not null)",
  "create table if not exists news (email text primary key, state text not null, token text not null unique, at text not null default (datetime('now')), on_at text, off_at text)",
  "create table if not exists prefs (email text not null, name text not null, value text not null, at text not null default (datetime('now')), primary key (email, name))",
  "create table if not exists sent (issue text not null, email text not null, at text not null default (datetime('now')), primary key (issue, email))",
  "create table if not exists track (voter text not null, id text not null, data text not null, at text not null default (datetime('now')), primary key (voter, id))",
  "drop table if exists login",   // the first version's links (no nonce): replaced by signin
  "create table if not exists outbox (n integer primary key autoincrement, mail text not null, subject text not null, body text not null)",
];

const FROM = { email: "hello@trackityourself.com", name: "Track It Yourself" };
const REPLY = "contact@promptityourself.com";
const MARKED = ["watching", "seen", "dropped", "no", "skip"], STATUS = ["", "want", ...MARKED];
const EMAIL = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,190}\.[a-z]{2,24}$/i;
const VOTER = /^[a-f0-9]{32}$/, ID = /^(tv|movie)-\d{1,9}$/;

import { withShows } from "./catalogue.js";
const DEMO = "demo@trackityourself.com";
// The choices an account keeps (app.js: sic-<name> in the browser), each with what a valid value is.
const plain = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const slugs = (l) => Array.isArray(l) && l.length <= 60 && l.every((x) => typeof x === "string" && /^[a-z0-9-]{1,40}$/.test(x));
const PREFS = {
  genres: (v) => plain(v) && Object.keys(v).length === 2 && slugs(v.like) && slugs(v.ban),
  country: (v) => ["", "US", "GB", "CA", "AU", "IE"].includes(v),
  view: (v) => ["grid", "list"].includes(v),
  calview: (v) => ["week", "month"].includes(v),
  myview: (v) => ["cal", "month", "list"].includes(v),
};
// What a visitor gave a title: r its stars (1 to 5), s the stars of its seasons {"2": 4}, a "2026-12-23": every episode out on that
// day is seen, e the episodes seen when it is not all of them {"1": "1-10", "2": "1-3,5"}, h the episodes with a heart ["1.9"].
const by = (o, ok) => plain(o) && Object.keys(o).length <= 100 && Object.entries(o).every(([k, v]) => /^\d{1,4}$/.test(k) && ok(v));
const star = (n) => Number.isInteger(n) && n >= 1 && n <= 5;
const TRACK = {
  a: (v) => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v), r: star, s: (v) => by(v, star),
  e: (v) => by(v, (x) => typeof x === "string" && x.length <= 400 && /^\d{1,4}(-\d{1,4})?(,\d{1,4}(-\d{1,4})?)*$/.test(x)),
  h: (v) => Array.isArray(v) && v.length <= 300 && v.every((x) => typeof x === "string" && /^\d{1,4}\.\d{1,4}$/.test(x)),
};
const trackOk = (t) => t === undefined || t === null || (plain(t) && Object.entries(t).every(([k, v]) => Object.hasOwn(TRACK, k) && TRACK[k](v)) && JSON.stringify(t).length < 9000);
// The titles whose dates a visitor wants: the list, and a series they saw when a new season comes after what they saw (since).
export const LISTED = `select id, null since from watch where voter = ?1 union all
  select m.id, coalesce(t.data ->> 'a', date(m.at)) from mark m left join track t on t.voter = m.voter and t.id = m.id
  where m.voter = ?1 and m.status = 'seen' and m.id like 'tv-%' and m.id not in (select id from watch where voter = ?1)`;
export const wants = (rows) => { const on = new Map(rows.map((r) => [r.id, r.since])); return (t, ev) => on.has(t.id) && (on.get(t.id) === null || (ev.kind === "season" && ev.date > on.get(t.id))); };
const filterOk = ([path, q]) => /^\/[\w\/-]{0,120}$/.test(path) && typeof q === "string" && q.length < 2000;   // "": cleared

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const go = (location, headers = {}) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", ...headers } });
const rnd = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// The words of the two emails a visitor asks for. Checked by the PIY writer (README "Words").
const MAIL = {
  signin: { subject: "Your sign-in link for Track It Yourself",
    lines: ["Here is your sign-in link for Track It Yourself.", "Tap it within 30 minutes and you are signed in. Your list is then the same on every device where you sign in."],
    button: "Sign in", foot: "You did not ask for this? Then ignore this email. No account is made." },
  news: { subject: "Confirm your Track It Yourself newsletter",
    lines: ["One email a month: the big series and films of the next month, with their dates.", "We never share or sell your address. Every email has a link to unsubscribe."],
    button: "Yes, send me the newsletter", foot: "You did not ask for this? Then ignore this email. You get nothing more from us." },
};

function letter(w, link) {
  const text = [...w.lines, "", `${w.button}: ${link}`, "", w.foot, "", "Track It Yourself, https://trackityourself.com"].join("\n");
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#0b0b0c;font-family:Arial,Helvetica,sans-serif;color:#f2f2f3">
<div style="max-width:520px;margin:0 auto;padding:28px 22px">
<p style="font-weight:800;font-size:18px;margin:0 0 22px">Track It Yourself</p>
${w.lines.map((l) => `<p style="font-size:16px;line-height:1.5;margin:0 0 14px">${esc(l)}</p>`).join("")}
<p style="margin:24px 0"><a href="${esc(link)}" style="background:#ff4d00;color:#0b0b0c;font-weight:800;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">${esc(w.button)}</a></p>
<p style="font-size:13px;line-height:1.5;color:#a9a9b0">${esc(w.foot)}</p>
</div></body></html>`;
  return { subject: w.subject, text, html };
}

async function send(env, to, m, headers) {
  if (env.TEST_MAIL) {
    if (to.startsWith("refused")) return false;   // the tests of an email that does not go out
    await env.DB.prepare("insert into outbox (mail, subject, body) values (?, ?, ?)").bind(to, m.subject, m.text).run();
    return true;
  }
  try {
    await env.EMAIL.send({ to, from: FROM, replyTo: REPLY, subject: m.subject, text: m.text, html: m.html, ...(headers ? { headers } : {}) });
    return true;
  } catch (e) {
    console.error(`email refused: ${e?.code || "unknown"}`);   // the code only: a message can quote the address
    return false;
  }
}

const cookieOf = (req) => (req.headers.get("cookie") || "").match(/(?:^|;\s*)tiy=([a-f0-9]{64})/)?.[1];
const setCookie = (url, token, age, name = "tiy", path = "/") => `${name}=${token}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${age}${url.protocol === "https:" ? "; Secure" : ""}`;
const nonceOf = (req) => (req.headers.get("cookie") || "").match(/(?:^|;\s*)tiy_n=([a-f0-9]{64})/)?.[1];
const jsonPost = (req) => req.method === "POST" && (req.headers.get("content-type") || "").startsWith("application/json");
const T = /^[a-f0-9]{64}$/;
const live = async (env, t) => T.test(t) && env.DB.prepare("select email, nonce, news from signin where hash = ? and until > datetime('now')").bind(await sha(t)).first();
// The session for a proven link: the account (a new one gets a voter id made here), the newsletter if asked, the cookie.
async function start(env, url, l) {
  await env.DB.prepare("insert or ignore into account (email, voter) values (?, ?)").bind(l.email, rnd().slice(0, 32)).run();
  if (l.news) await newsOn(env, l.email);
  const s = rnd();
  await env.DB.prepare("insert into session (hash, email, until) values (?, ?, datetime('now', '+365 days'))").bind(await sha(s), l.email).run();
  return setCookie(url, s, 31536000);
}

async function who(env, req) {
  const t = cookieOf(req);
  if (!t) return null;
  return env.DB.prepare("select a.email, a.voter from session s join account a on a.email = s.email where s.hash = ? and s.until > datetime('now')")
    .bind(await sha(t)).first();
}

const prefsOf = (rows) => {   // newest first: the filters of the 40 pages changed last
  const own = rows.map((r) => [r.name, JSON.parse(r.value)]), f = own.filter(([k]) => k.startsWith("filters ")).slice(0, 40).reverse();
  return { ...Object.fromEntries(own.filter(([k]) => !k.startsWith("filters "))), ...(f.length ? { filters: Object.fromEntries(f.map(([k, v]) => [k.slice(8), v])) } : {}) };
};
async function me(env, acc) {
  const [w, m, n, c, k] = await env.DB.batch([
    env.DB.prepare("select id from watch where voter = ?").bind(acc.voter),
    env.DB.prepare("select id, status, liked from mark where voter = ?").bind(acc.voter),
    env.DB.prepare("select state from news where email = ?").bind(acc.email),
    env.DB.prepare("select name, value from prefs where email = ? order by at desc").bind(acc.email),
    env.DB.prepare("select id, data from track where voter = ?").bind(acc.voter),
  ]);
  return { email: acc.email, voter: acc.voter, news: n.results[0]?.state === "on", ids: w.results.map((r) => r.id),
    marks: Object.fromEntries(m.results.filter((r) => r.status).map((r) => [r.id, r.status])),
    likes: m.results.filter((r) => r.liked).map((r) => r.id), tracks: Object.fromEntries(k.results.map((r) => [r.id, JSON.parse(r.data)])),
    prefs: acc.email === DEMO ? null : prefsOf(c.results) };
}

async function newsOn(env, email) {
  await env.DB.prepare("insert into news (email, state, token, on_at) values (?, 'on', ?, datetime('now')) on conflict (email) do update set state = 'on', on_at = datetime('now'), off_at = null")
    .bind(email, rnd()).run();
}

// The reader's own dates in the issue's month: from the account's list and the site's list.json.
async function mine(env, origin, voter, month) {
  if (!voter) return { html: "", text: "" };
  const { results } = await env.DB.prepare(LISTED).bind(voter).all(), want = wants(results);
  if (!results.length) return { html: "", text: "" };
  const list = await (await env.ASSETS.fetch(new Request(origin + "/data/list.json"))).json();
  const rows = (await withShows(env, list.items, results.map((r) => r.id))).flatMap((t) => t.events.filter((ev) => ev.date.startsWith(month) && want(t, ev)).map((ev) => ({ t, ev })))
    .sort((a, b) => a.ev.date.localeCompare(b.ev.date));
  if (!rows.length) return { html: "", text: "" };
  const day = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  return {
    html: `<h2 style="font-size:18px;margin:26px 0 10px">From your list</h2>` + rows.map(({ t, ev }) =>
      `<p style="margin:0 0 8px;font-size:15px"><b>${esc(day(ev.date))}</b> &nbsp;<a href="${esc(origin + t.path)}" style="color:#ff4d00">${esc(t.title)}</a> &middot; ${esc(ev.label)}</p>`).join(""),
    text: "From your list\n" + rows.map(({ t, ev }) => `${day(ev.date)}  ${t.title}: ${ev.label}  ${origin}${t.path}`).join("\n") + "\n",
  };
}

export const THEIRS = "voter not in (select voter from own)";   // the public count: without our own browsers and tests
export async function route(req, env, url, body) {
  const p = url.pathname, origin = url.origin;

  if (p === "/api/mark") {
    const b = await body(), many = b?.many === undefined ? [b] : b.many;
    if (!VOTER.test(b?.voter || "") || !Array.isArray(many) || !many.length || many.length > 500
      || !many.every((x) => ID.test(x?.id || "") && STATUS.includes(x.status ?? "") && trackOk(x.track))) return json({ error: "bad request" }, 400);
    const data = JSON.stringify(many.map((x) => ({ id: x.id, on: ["want", "watching"].includes(x.status) ? 1 : 0,
      s: MARKED.includes(x.status) ? x.status : null, l: x.liked ? 1 : 0,
      k: x.track === undefined ? 0 : 1, t: x.track && Object.keys(x.track).length ? JSON.stringify(x.track) : null })));
    const rows = "(select value ->> 'id' id, value ->> 'on' yes, value ->> 's' s, value ->> 'l' l, value ->> 'k' k, value ->> 't' t from json_each(?2))";
    await env.DB.batch([
      env.DB.prepare(`insert or ignore into watch (voter, id) select ?1, id from ${rows} where yes = 1`).bind(b.voter, data),
      env.DB.prepare(`delete from watch where voter = ?1 and id in (select id from ${rows} where yes = 0)`).bind(b.voter, data),
      env.DB.prepare(`insert into mark (voter, id, status, liked) select ?1, id, s, l from ${rows} where s is not null or l = 1
        on conflict (voter, id) do update set status = excluded.status, liked = excluded.liked, at = datetime('now')`).bind(b.voter, data),
      env.DB.prepare(`delete from mark where voter = ?1 and id in (select id from ${rows} where s is null and l = 0)`).bind(b.voter, data),
      env.DB.prepare(`insert into track (voter, id, data) select ?1, id, t from ${rows} where k = 1 and t is not null
        on conflict (voter, id) do update set data = excluded.data, at = datetime('now')`).bind(b.voter, data),
      env.DB.prepare(`delete from track where voter = ?1 and id in (select id from ${rows} where k = 1 and t is null)`).bind(b.voter, data),
    ]);
    if (b.many) return json({ ok: true });
    const r = await env.DB.prepare(`select count(*) n from watch where id = ? and ${THEIRS}`).bind(b.id).first();
    return json({ id: b.id, count: r?.n || 0 });
  }

  if (p === "/api/signin" && req.method === "POST") {
    if (!jsonPost(req)) return json({ error: "bad request" }, 400);
    const b = await body();
    const email = String(b?.email || "").trim().toLowerCase();
    if (!EMAIL.test(email) || !VOTER.test(b?.voter || "")) return json({ error: "bad email" }, 400);
    await env.DB.batch([env.DB.prepare("delete from signin where until < datetime('now')"), env.DB.prepare("delete from session where until < datetime('now')")]);
    const n = await env.DB.prepare("select count(*) n from signin where email = ?").bind(email).first();
    if (n.n >= 3) return json({ ok: true });   // three live links are enough: no more mail to this address for now
    const t = rnd(), nonce = nonceOf(req) || rnd();
    await env.DB.prepare("insert into signin (hash, email, nonce, news, until) values (?, ?, ?, ?, datetime('now', '+30 minutes'))")
      .bind(await sha(t), email, await sha(nonce), b.news ? 1 : 0).run();
    if (!(await send(env, email, letter(MAIL.signin, `${origin}/api/signin?t=${t}`)))) {   // no email, so no link: it must not count as one of the three
      await env.DB.prepare("delete from signin where hash = ?").bind(await sha(t)).run();
      return json({ error: "email not sent" }, 502);
    }
    return json({ ok: true }, 200, { "set-cookie": setCookie(url, nonce, 1800, "tiy_n", "/api/signin") });
  }
  if (p === "/api/signin" && req.method === "GET") {
    const t = url.searchParams.get("t") || "", l = await live(env, t);
    if (!l) return go("/account?in=0");
    const n = nonceOf(req);
    if (!n || (await sha(n)) !== l.nonce) return go(`/account?confirm=${t}`);   // not the browser that asked: the page asks first
    return go("/my?in=1", { "set-cookie": await start(env, url, l) });
  }
  if (p === "/api/signin/who" && req.method === "GET") {
    const l = await live(env, url.searchParams.get("t") || "");
    return l ? json({ email: l.email }) : json({ error: "dead link" }, 404);
  }
  if (p === "/api/signin/confirm") {
    if (!jsonPost(req)) return json({ error: "bad request" }, 400);
    const b = await body(), l = await live(env, String(b?.t || ""));
    if (!l) return json({ error: "dead link" }, 404);
    return json({ ok: true }, 200, { "set-cookie": await start(env, url, l) });
  }

  if (p === "/api/signout" && jsonPost(req)) {
    const t = cookieOf(req);
    if (t) await env.DB.prepare("delete from session where hash = ?").bind(await sha(t)).run();
    return json({ ok: true }, 200, { "set-cookie": setCookie(url, "", 0) });
  }

  if (p.startsWith("/api/me")) {
    const acc = await who(env, req);
    if (!acc) return json({ error: "signed out" }, 401);
    if (p === "/api/me" && req.method === "GET") return json(await me(env, acc));
    if (!jsonPost(req)) return json({ error: "not found" }, 404);
    const b = await body();
    if (p === "/api/me/merge") {
      if (!VOTER.test(b?.from || "")) return json({ error: "bad request" }, 400);
      if (b.from !== acc.voter && !(await env.DB.prepare("select 1 from account where voter = ?").bind(b.from).first())) {
        // The browser's own rows join the account's; on a clash the account's status stays, a heart of either stays; so do the
        // account's own stars and episodes of a title. Its calendar
        // key follows. The marks first: they look at the account's own list, before the browser's list joins it.
        await env.DB.batch([
          env.DB.prepare(`insert into mark (voter, id, status, liked, at)
            select ?1, m.id, case when exists (select 1 from watch w where w.voter = ?1 and w.id = m.id) then null else m.status end, m.liked, m.at from mark m where m.voter = ?2
            on conflict (voter, id) do update set status = coalesce(mark.status, excluded.status), liked = max(mark.liked, excluded.liked)`).bind(acc.voter, b.from),
          env.DB.prepare("delete from mark where voter = ? and status is null and liked = 0").bind(acc.voter),
          env.DB.prepare(`insert or ignore into watch (voter, id, at) select ?1, id, at from watch where voter = ?2
            and id not in (select id from mark where voter = ?1 and status is not null and status != 'watching')`).bind(acc.voter, b.from),
          env.DB.prepare("insert or ignore into track (voter, id, data, at) select ?1, id, data, at from track where voter = ?2").bind(acc.voter, b.from),
          env.DB.prepare("delete from track where voter = ?").bind(b.from),
          env.DB.prepare("delete from watch where voter = ?").bind(b.from),
          env.DB.prepare("delete from mark where voter = ?").bind(b.from),
          env.DB.prepare("update cal set voter = ? where voter = ?").bind(acc.voter, b.from),
        ]);
      }
      return json(await me(env, acc));
    }
    if (p === "/api/me/prefs") {
      if (b?.voter !== acc.voter) return json({ error: "another account" }, 409);
      const all = plain(b.set) ? b.set : {}, pages = plain(all.filters) ? Object.entries(all.filters).slice(0, 80).filter(filterOk) : [];
      const set = [...Object.entries(all).filter(([k, v]) => Object.hasOwn(PREFS, k) && PREFS[k](v)), ...pages.map(([k, q]) => [`filters ${k}`, q])];
      if (set.length && acc.email !== DEMO) await env.DB.batch(set.map(([k, v]) => env.DB.prepare(
        "insert into prefs (email, name, value) values (?, ?, ?) on conflict (email, name) do update set value = excluded.value, at = datetime('now')").bind(acc.email, k, JSON.stringify(v))));
      return json({ ok: true, kept: set.map(([k]) => k) });
    }
    if (p === "/api/me/news") {
      if (b?.on) await newsOn(env, acc.email);
      else await env.DB.batch([env.DB.prepare("delete from news where email = ?").bind(acc.email), env.DB.prepare("delete from sent where email = ?").bind(acc.email)]);
      return json({ news: !!b?.on });
    }
    if (p === "/api/me/delete") {
      await env.DB.batch([
        env.DB.prepare("delete from watch where voter = ?").bind(acc.voter),
        env.DB.prepare("delete from mark where voter = ?").bind(acc.voter),
        env.DB.prepare("delete from track where voter = ?").bind(acc.voter),
        env.DB.prepare("delete from cal where voter = ?").bind(acc.voter),
        env.DB.prepare("delete from news where email = ?").bind(acc.email),
        env.DB.prepare("delete from sent where email = ?").bind(acc.email),
        env.DB.prepare("delete from prefs where email = ?").bind(acc.email),
        env.DB.prepare("delete from session where email = ?").bind(acc.email),
        env.DB.prepare("delete from signin where email = ?").bind(acc.email),
        env.DB.prepare("delete from account where email = ?").bind(acc.email),
      ]);
      return json({ ok: true }, 200, { "set-cookie": setCookie(url, "", 0) });
    }
    return json({ error: "not found" }, 404);
  }

  if (p === "/api/news" && req.method === "POST") {
    const b = await body();
    const email = String(b?.email || "").trim().toLowerCase();
    if (!EMAIL.test(email)) return json({ error: "bad email" }, 400);
    await env.DB.prepare("delete from news where state = 'pending' and at < datetime('now', '-7 days')").run();
    const r = await env.DB.prepare("select state, token, at > datetime('now', '-10 minutes') recent from news where email = ?").bind(email).first();
    if (r?.state === "on" || (r?.state === "pending" && r.recent)) return json({ ok: true });   // on already, or a confirm email just went
    const token = r?.token || rnd();
    await env.DB.prepare("insert into news (email, state, token) values (?, 'pending', ?) on conflict (email) do update set state = 'pending', at = datetime('now')")
      .bind(email, token).run();
    if (!(await send(env, email, letter(MAIL.news, `${origin}/api/news/confirm?t=${token}`)))) {
      await env.DB.prepare("update news set at = datetime('now', '-1 hour') where email = ? and state = 'pending'").bind(email).run();   // the next try sends again
      return json({ error: "email not sent" }, 502);
    }
    return json({ ok: true });
  }
  if (p === "/api/news/confirm" && req.method === "GET") {
    const t = url.searchParams.get("t") || "";
    const r = /^[a-f0-9]{64}$/.test(t) && await env.DB.prepare("update news set state = 'on', on_at = datetime('now'), off_at = null where token = ? and state != 'on' returning email").bind(t).first();
    const on = r || (/^[a-f0-9]{64}$/.test(t) && await env.DB.prepare("select 1 from news where token = ? and state = 'on'").bind(t).first());
    return go(on ? "/newsletter?news=on" : "/newsletter?news=0");
  }
  if (p === "/api/news/off") {
    const t = url.searchParams.get("t") || "";
    if (!/^[a-f0-9]{64}$/.test(t)) return json({ error: "bad link" }, 400);
    if (req.method === "GET") return go(`/newsletter?off=${t}`);
    const r = await env.DB.prepare("delete from news where token = ? returning email").bind(t).first();
    if (r) await env.DB.prepare("delete from sent where email = ?").bind(r.email).run();
    return json({ ok: true });
  }

  if (p === "/api/admin/send" && req.method === "POST") {
    if (!env.ADMIN_KEY || req.headers.get("x-admin-key") !== env.ADMIN_KEY) return json({ error: "no" }, 403);
    const b = await body();
    if (!/^\d{4}-\d{2}$/.test(b?.issue || "") || !b.subject || !b.html || !b.text) return json({ error: "bad issue" }, 400);
    const only = b.test ? String(b.test).toLowerCase() : null;
    const { results } = only
      ? { results: [{ email: only, token: (await env.DB.prepare("select token from news where email = ?").bind(only).first())?.token || "0".repeat(64) }] }
      : await env.DB.prepare("select n.email, n.token from news n where n.state = 'on' and not exists (select 1 from sent s where s.issue = ? and s.email = n.email) limit 40").bind(b.issue).all();
    let sent = 0;
    for (const r of results) {
      const acc = await env.DB.prepare("select voter from account where email = ?").bind(r.email).first();
      const m = await mine(env, origin, acc?.voter, b.issue);
      const unsub = `${origin}/api/news/off?t=${r.token}`;
      const fill = (s) => s.replaceAll("{{mine}}", () => m.html).replaceAll("{{mine_text}}", () => m.text).replaceAll("{{unsub}}", unsub);
      const ok = await send(env, r.email, { subject: b.subject, html: fill(b.html), text: fill(b.text) },
        { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
      if (ok && !only) await env.DB.prepare("insert or ignore into sent (issue, email) values (?, ?)").bind(b.issue, r.email).run();
      sent += ok;
    }
    const left = only ? 0 : (await env.DB.prepare("select count(*) n from news n where n.state = 'on' and not exists (select 1 from sent s where s.issue = ? and s.email = n.email)").bind(b.issue).first()).n;
    return json({ sent, left, tried: results.length });
  }

  if (p === "/api/demo" && req.method === "GET") {
    if (!env.DEMO_KEY || url.searchParams.get("k") !== env.DEMO_KEY) return json({ error: "no" }, 403);
    const email = DEMO;
    await env.DB.prepare("insert or ignore into account (email, voter) values (?, ?)").bind(email, rnd().slice(0, 32)).run();
    const { voter } = await env.DB.prepare("select voter from account where email = ?").bind(email).first();
    const list = await (await env.ASSETS.fetch(new Request(origin + "/data/list.json"))).json();
    const today = new Date().toISOString().slice(0, 10);
    const top = (kind, soon) => list.items.filter((t) => t.kind === kind && t.pic && (soon ? t.events.some((ev) => ev.date >= today) : t.events.every((ev) => ev.date < today)))
      .sort((a, b) => b.rank - a.rank).map((t) => t.id);
    const tv = top("tv", true), films = top("movie", true), past = [...top("tv", false), ...top("movie", false)];
    const want = [...tv.slice(2, 6), ...films.slice(0, 4)], watching = tv.slice(0, 2), seen = past.slice(0, 3), dropped = past.slice(3, 4);
    const liked = new Set([watching[0], seen[0], films[0]].filter(Boolean));
    const st = [...want.map((id) => [id, "want"]), ...watching.map((id) => [id, "watching"]), ...seen.map((id) => [id, "seen"]), ...dropped.map((id) => [id, "dropped"])];
    await env.DB.batch([
      env.DB.prepare("delete from watch where voter = ?").bind(voter),
      env.DB.prepare("delete from mark where voter = ?").bind(voter),
      env.DB.prepare("delete from track where voter = ?").bind(voter),
      ...seen.map((id, i) => env.DB.prepare("insert into track (voter, id, data) values (?, ?, ?)").bind(voter, id, JSON.stringify({ r: 5 - i, ...(id.startsWith("tv-") ? { a: today } : {}) }))),
      env.DB.prepare("delete from news where email = ?").bind(email),
      ...st.filter(([, s]) => s === "want" || s === "watching").map(([id]) => env.DB.prepare("insert or ignore into watch (voter, id) values (?, ?)").bind(voter, id)),
      ...st.filter(([id, s]) => s !== "want" || liked.has(id)).map(([id, s]) => env.DB.prepare("insert or replace into mark (voter, id, status, liked) values (?, ?, ?, ?)")
        .bind(voter, id, s === "want" ? null : s, liked.has(id) ? 1 : 0)),
    ]);
    return go("/my?in=2", { "set-cookie": await start(env, url, { email, news: 0 }) });
  }

  if (p === "/api/test/outbox" && env.TEST_MAIL) {
    const r = await env.DB.prepare("select subject, body from outbox where mail = ? order by n desc limit 1").bind((url.searchParams.get("to") || "").toLowerCase()).first();
    return r ? json(r) : json({ error: "none" }, 404);
  }
  return null;
}
