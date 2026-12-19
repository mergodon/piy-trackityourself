#!/usr/bin/env node
// The See It Coming logo: S|C on the Prompt It Yourself tile. `node tools/logo.mjs`, then commit site/img/ and site/*.png|ico.
//
// The tile is PIY's own (mergodon/promptityourself-web src/data/logo-mark.ts, the one source of the mark): the amber
// gradient, round corners (17%), the face inset 5 and scaled .9, the bar as the nose and the round-ended smile, one ink.
// Only the eyes change: PIY's P and Y become our S and C, in the same font (Atkinson Hyperlegible Next ExtraBold,
// wght 800, outlined), the same scale (0.050898 a font unit), the same baseline (y 53), each centred on PIY's eye
// points (26.5 and 75). Checked: this method gives PIY's own P and Y paths, coordinate for coordinate.
//
// Writes: site/img/icon.svg (the tile), site/favicon.ico (16, 32, 48), site/apple-touch-icon.png (180, square: iOS
// rounds it), site/img/icon-192.png, site/img/icon-512.png. The font (OFL) is fetched to var/fonts/, never into git.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as fontkit from "fontkit";
import { chromium } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FONT_URL = "https://raw.githubusercontent.com/google/fonts/main/ofl/atkinsonhyperlegiblenext/AtkinsonHyperlegibleNext%5Bwght%5D.ttf";
const FONT = join(ROOT, "var", "fonts", "AtkinsonHyperlegibleNext.ttf");
const NAME = "See It Coming";
const STOPS = [["0", "#ffbf45"], [".55", "#f5a524"], ["1", "#e8920f"]], INK = "#0f0f10", RADIUS = 17;   // PIY's TILE_COLOURS, TILE_RADIUS
const K = 0.050898, BASE = 53, EYES = [["S", 26.5], ["C", 75]], PEN = 9;

if (!existsSync(FONT)) {
  mkdirSync(dirname(FONT), { recursive: true });
  const r = await fetch(FONT_URL);
  if (!r.ok) throw new Error(`font: HTTP ${r.status}`);
  writeFileSync(FONT, Buffer.from(await r.arrayBuffer()));
}
const font = fontkit.openSync(FONT).getVariation({ wght: 800 });
const n = (v) => Math.round(v * 1000) / 1000;

const eyes = EYES.map(([ch, cx]) => {
  const g = font.glyphForCodePoint(ch.codePointAt(0)), b = g.bbox;
  const tx = cx - ((b.minX + b.maxX) / 2) * K;
  return `<path fill="${INK}" transform="translate(${n(tx)} ${BASE}) scale(${K} -${K})" d="${g.path.toSVG()}"/>`;
}).join("");
const face = eyes +
  `<path fill="none" stroke="${INK}" stroke-width="${PEN}" stroke-linecap="round" d="M50.3 14V57"/>` +
  `<path fill="${INK}" stroke="${INK}" stroke-width="${PEN}" stroke-linejoin="round" d="M25 67Q50 90 75 67Q50 90 25 67Z"/>`;
const tile = ({ square = false, id = "sic" } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="${NAME}"><title>${NAME}</title>` +
  `<defs><linearGradient id="${id}" x1="0" y1="0" x2=".45" y2="1">${STOPS.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient></defs>` +
  `<rect width="100" height="100" rx="${square ? 0 : RADIUS}" fill="url(#${id})"/><g transform="translate(5 5) scale(.9)">${face}</g></svg>\n`;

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
