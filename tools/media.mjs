#!/usr/bin/env node
// Our share pictures (og:image), drawn again at any time. A card is a recipe: a template (tools/media/<name>.mjs), its words and
// its picture. The site's own card is in tools/media/cards.json; a title's and a topic's come from build.py --recipes, each night.
//   https://media.trackityourself.com/og/<hash>.jpg     the card; hash = the template, the words, the picture, the logo, the font
//   https://media.trackityourself.com/art/<hash>.jpg    our own pictures the cards are made from (never a studio's)
// The same recipe gives the same address; a new date, look or logo gives a new one, so no app shows an old picture.
// (The pattern of mergodon/piy-media-web, for one site.) R2 bucket: trackityourself-media.
//
//   node tools/media.mjs draw <folder> [<recipes.json>]     draw into a folder, nothing is uploaded. `draw site/img`: site/img/og.jpg
//   node tools/media.mjs sync <recipes.json> <urls.json>    upload what is missing, open each new address, write {page: address}
// A card that cannot be made (its picture is gone) is left out of urls.json: build.py then shares the plain picture. More
// than 5% left out, or no card for the site: exit 1. TMDB lets us keep a picture for 6 months: a card is made again after 150
// days, and one that no page uses is deleted after 30 (an app may still ask for it).
// Key: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (machine env, ~/.secrets), as for the deploy.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), BUCKET = "trackityourself-media", PUBLIC = "https://media.trackityourself.com";
const read = (p) => readFileSync(join(ROOT, p)), sha = (x) => createHash("sha256").update(x).digest("hex").slice(0, 20);
const data = (bytes, type) => `data:${type};base64,${bytes.toString("base64")}`;
const [cmd, a1, a2] = process.argv.slice(2);
if (!(cmd === "draw" && a1) && !(cmd === "sync" && a1 && a2)) { console.error("usage: node tools/media.mjs draw <folder> [<recipes.json>] | sync <recipes.json> <urls.json>"); process.exit(2); }
const extra = cmd === "sync" ? a1 : a2;
const cards = [...JSON.parse(read("tools/media/cards.json")), ...(extra ? JSON.parse(readFileSync(extra)) : [])];

const LOOK = ["site/img/icon.svg", "site/fonts/archivo-latin.woff2", "site/fonts/archivo-latin-ext.woff2"].map(read);
const [icon, font, fontExt] = LOOK.map((x, i) => data(x, i ? "font/woff2" : "image/svg+xml"));
const base = sha(read("tools/media/base.mjs")), look = LOOK.map(sha), src = {};
for (const c of cards) {
  src[c.template] ||= sha(read(`tools/media/${c.template}.mjs`));
  c.path = `og/${sha(JSON.stringify([base, src[c.template], look, c.fields, c.pic || "", (c.art || []).map((p) => sha(read(p)))]))}.jpg`;
}

const sleep = (ms) => new Promise((f) => setTimeout(f, ms));
const pool = async (list, n, f) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await f(q.shift()); })); };
const picture = async (url) => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) }), type = r.headers.get("content-type") || "";
      if (!r.ok || !type.startsWith("image/")) throw new Error(`HTTP ${r.status} ${type}`);
      return data(Buffer.from(await r.arrayBuffer()), type);
    } catch (e) { if (i === 2) throw new Error(`${url}: ${e.message}`); await sleep(1000 * (i + 1)); }
  }
};
const browser = await chromium.launch();
const draw = async (c) => {
  const html = (await import(`./media/${c.template}.mjs`)).default;
  const ctx = { icon, font, fontExt, art: (c.art || []).map((p) => data(read(p), "image/jpeg")), pic: c.pic ? await picture(c.pic) : "" };
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  try {
    await page.setContent(`<!doctype html>${html(c.fields, ctx)}`);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => i.decode()));
      for (const h of document.querySelectorAll("[data-max]")) {   // as large as fits: the height it may have, and no word cut
        for (let px = +h.dataset.max; px >= 30; px -= 2) { h.style.fontSize = `${px}px`; if (h.offsetHeight <= +h.dataset.high && h.scrollWidth <= h.clientWidth) break; }
      }
    });
    return await page.screenshot({ type: "jpeg", quality: 85 });
  } finally { await page.close(); }
};

if (cmd === "draw") {
  mkdirSync(a1, { recursive: true });
  await pool(cards, 6, async (c) => writeFileSync(join(a1, `${c.file || c.page.slice(1).replaceAll("/", "_")}.jpg`), await draw(c)));
  console.log(`media: ${cards.length} cards in ${a1}`);
  await browser.close(); process.exit(0);
}

const { CLOUDFLARE_API_TOKEN: key, CLOUDFLARE_ACCOUNT_ID: acc } = process.env;
if (!key || !acc) { console.error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are not set"); process.exit(2); }
// Cloudflare allows 1200 API calls in 5 minutes, for all our projects together: at most 3 a second here.
let turn = 0;
const api = async (path, o = {}) => {
  const at = Math.max(Date.now(), turn); turn = at + 330; await sleep(at - Date.now());
  return fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/r2/buckets/${BUCKET}/objects${path}`, { ...o, headers: { authorization: `Bearer ${key}`, ...o.headers } });
};
const there = new Map();   // key -> when it was stored
for (let cursor = ""; ;) {
  const r = await api(`?per_page=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`), j = await r.json();
  if (!j.success) { console.error(`the bucket's list: ${r.status} ${JSON.stringify(j.errors)}`); process.exit(1); }
  j.result.forEach((o) => there.set(o.key, Date.parse(o.last_modified)));
  if (!j.result_info?.is_truncated) break;
  cursor = j.result_info.cursor;
}
const old = (k, days) => Date.now() - there.get(k) > days * 864e5;
const want = new Map();   // key -> how to make it
for (const c of cards) { want.set(c.path, () => draw(c)); for (const p of c.art || []) want.set(`art/${sha(read(p))}.jpg`, async () => read(p)); }
const bad = new Set(); let made = 0;
await pool([...want].filter(([k]) => !there.has(k) || old(k, 150)), 6, async ([k, make]) => {
  try {
    const r = await api(`/${k}`, { method: "PUT", body: await make(), headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
    if (!r.ok) throw new Error(`upload ${r.status} ${(await r.text()).slice(0, 150)}`);
    const seen = await fetch(`${PUBLIC}/${k}`), n = (await seen.arrayBuffer()).byteLength;
    if (seen.status !== 200 || seen.headers.get("content-type") !== "image/jpeg" || !n) throw new Error(`public address: ${seen.status}`);
    made++;
  } catch (e) { if (!there.has(k)) bad.add(k); console.error(`${k}: ${e.message}`); }
});
await browser.close();
const unused = [...there.keys()].filter((k) => k.startsWith("og/") && !want.has(k) && old(k, 30));
for (const k of unused) { const r = await api(`/${k}`, { method: "DELETE" }); if (!r.ok) console.error(`${k}: delete ${r.status}`); }
const good = cards.filter((c) => !bad.has(c.path));
writeFileSync(`${a2}.tmp`, JSON.stringify(Object.fromEntries(good.map((c) => [c.page, `${PUBLIC}/${c.path}`])))); renameSync(`${a2}.tmp`, a2);
console.log(`media: ${cards.length} cards, ${made} new files, ${cards.length - good.length} left out, ${unused.length} old ones deleted`);
process.exit(good.some((c) => c.page === "*") && cards.length - good.length <= cards.length * 0.05 ? 0 : 1);
