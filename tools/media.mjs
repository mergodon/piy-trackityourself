#!/usr/bin/env node
// Our share pictures, drawn again at any time. A card is a recipe in tools/media/cards.json: a template
// (tools/media/<name>@<version>.mjs), its words and its art. The same recipe gives the same address, for ever:
//   https://media.trackityourself.com/og/<hash>.jpg     the card; hash = the template, the words, the art, the logo, the font
//   https://media.trackityourself.com/art/<hash>.jpg    the art it was made from (our own pictures only, never a studio's)
// A new word, art or logo is a new address, so no app shows an old picture. A released template never changes: a new look is
// the next version. (The pattern of mergodon/piy-media-web, for one site.) R2 bucket: trackityourself-media.
//
//   node tools/media.mjs draw <folder>   draw every card into a folder; nothing is uploaded
//   node tools/media.mjs sync            upload what is missing, open each public address; exit 1 on a fault
// Key: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (machine env, ~/.secrets), as for the deploy.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), BUCKET = "trackityourself-media", PUBLIC = "https://media.trackityourself.com";
const read = (p) => readFileSync(join(ROOT, p)), sha = (x) => createHash("sha256").update(x).digest("hex").slice(0, 20);
const data = (p, type) => `data:${type};base64,${read(p).toString("base64")}`;
const ICON = "site/img/icon.svg", FONT = "site/fonts/archivo-latin.woff2";
const [cmd, dir] = process.argv.slice(2);
if (!["draw", "sync"].includes(cmd) || (cmd === "draw" && !dir)) { console.error("usage: node tools/media.mjs draw <folder> | sync"); process.exit(2); }

const files = new Map();   // address -> its bytes, made only when they are needed
const cards = JSON.parse(read("tools/media/cards.json"));
let browser = null;
const draw = async (c) => {
  const t = await import(`./media/${c.template}.mjs`);
  browser ||= await chromium.launch();
  const page = await browser.newPage({ viewport: { width: t.size[0], height: t.size[1] } });
  await page.setContent(t.html(c.fields, { art: c.art.map((p) => data(p, "image/jpeg")), icon: data(ICON, "image/svg+xml"), font: data(FONT, "font/woff2") }));
  await page.evaluate(() => document.fonts.ready);
  const jpg = await page.screenshot({ type: "jpeg", quality: 85 });
  await page.close();
  return jpg;
};
for (const c of cards) {
  for (const p of c.art) files.set(`art/${sha(read(p))}.jpg`, async () => read(p));
  c.path = `og/${sha(JSON.stringify([c.template, sha(read(`tools/media/${c.template}.mjs`)), c.fields, c.art.map((p) => sha(read(p))), sha(read(ICON)), sha(read(FONT))]))}.jpg`;
  files.set(c.path, () => draw(c));
}

let faults = 0;
if (cmd === "draw") {
  mkdirSync(dir, { recursive: true });
  for (const c of cards) { writeFileSync(join(dir, `${c.id}.jpg`), await draw(c)); console.log(`${c.id}: ${join(dir, `${c.id}.jpg`)}`); }
} else {
  const { CLOUDFLARE_API_TOKEN: key, CLOUDFLARE_ACCOUNT_ID: acc } = process.env;
  if (!key || !acc) { console.error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are not set"); process.exit(2); }
  const api = (path, o = {}) => fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/r2/buckets/${BUCKET}/objects/${path}`, { ...o, headers: { authorization: `Bearer ${key}`, ...o.headers } });
  for (const [path, make] of files) {
    // Ask the bucket, not the public address: a 404 there can stay in the edge cache.
    const has = await api(path); await has.body?.cancel();
    if (has.status !== 200 && has.status !== 404) { console.error(`${path}: the bucket answers ${has.status}`); faults++; continue; }
    if (has.status === 404) {
      const r = await api(path, { method: "PUT", body: await make(), headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
      if (!r.ok) { console.error(`${path}: upload ${r.status} ${(await r.text()).slice(0, 200)}`); faults++; continue; }
    }
    const seen = await fetch(`${PUBLIC}/${path}`).catch((e) => ({ status: e.cause?.code || e.message, headers: new Headers() }));
    const ok = seen.status === 200 && seen.headers.get("content-type") === "image/jpeg";
    console.log(`${ok ? "ok" : "FAULT"} ${has.status === 404 ? "new " : "kept"} ${PUBLIC}/${path}${ok ? "" : ` (${seen.status})`}`);
    faults += !ok;
  }
}
await browser?.close();
process.exit(faults ? 1 : 0);
