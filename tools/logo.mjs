#!/usr/bin/env node
// The Track It Yourself logo: the t of our name and the orange dot that ends it (mate's pick, 1 of 10, 2026-12-23; before it: T|Y
// with the smile). `node tools/logo.mjs`, then `node tools/brand.mjs` and `node tools/media.mjs draw site/img` (the start
// screens and the site's share card show the logo), and commit site/.
//
// The t: Archivo ExtraBold (wght 800), the site's own font (site/fonts), as an outline, 62 of the tile's 100 high. The colours
// are the site's ("Dot", site/style.css): the black tile, white, the orange dot.
//
// Writes: site/img/icon.svg (the tile), site/favicon.ico (16, 32, 48), site/apple-touch-icon.png (180, square: iOS
// rounds it), site/img/icon-192.png, site/img/icon-512.png.
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as fontkit from "fontkit";
import { chromium } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const NAME = "Track It Yourself", HIGH = 62, BESIDE = 22;   // BESIDE: the dot and its gap
const g = fontkit.openSync(join(ROOT, "site/fonts/archivo-latin.woff2")).getVariation({ wght: 800 }).glyphForCodePoint("t".codePointAt(0)), b = g.bbox;
const n = (v) => Math.round(v * 1e4) / 1e4, k = HIGH / (b.maxY - b.minY), half = ((b.maxX - b.minX) * k + BESIDE) / 2;
const tile = ({ square = false } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="${NAME}"><title>${NAME}</title>`
  + `<rect width="100" height="100" rx="${square ? 0 : 20}" fill="#0b0b0c"/><path fill="#fff" transform="translate(${n(50 - half - b.minX * k)} 80) scale(${n(k)} ${-n(k)})" d="${g.path.toSVG()}"/>`
  + `<circle cx="${n(50 + half - 9)}" cy="71" r="9.5" fill="#ff4d00"/></svg>\n`;
writeFileSync(join(ROOT, "site", "img", "icon.svg"), tile());

// PNGs through Chromium (the tests' browser): transparent round corners, or square for iOS.
const browser = await chromium.launch();
const page = await browser.newPage();
const png = async (size, square) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${tile({ square })}`);
  return page.screenshot({ omitBackground: true, type: "png" });
};
writeFileSync(join(ROOT, "site", "apple-touch-icon.png"), await png(180, true));
writeFileSync(join(ROOT, "site", "img", "icon-192.png"), await png(192, false));
writeFileSync(join(ROOT, "site", "img", "icon-512.png"), await png(512, false));
// favicon.ico: an ICO directory with PNG entries (every browser since IE Vista reads them).
const ico = [];
for (const s of [16, 32, 48]) ico.push([s, await png(s, false)]);
await browser.close();
const head = Buffer.alloc(6 + 16 * ico.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(ico.length, 4);
let at = head.length;
ico.forEach(([s, buf], i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(s, o); head.writeUInt8(s, o + 1); head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(buf.length, o + 8); head.writeUInt32LE(at, o + 12); at += buf.length;
});
writeFileSync(join(ROOT, "site", "favicon.ico"), Buffer.concat([head, ...ico.map(([, b]) => b)]));
console.log("logo: site/img/icon.svg, site/favicon.ico, site/apple-touch-icon.png, site/img/icon-192.png, icon-512.png");
