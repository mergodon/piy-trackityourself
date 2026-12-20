#!/usr/bin/env node
// The Track It Yourself logo: T|Y with the smile below, the Prompt It Yourself face with our letters as the eyes (mate, 2026-12-20, from the picker). `node tools/logo.mjs`, then commit site/img/ and
// site/*.png|ico. `node tools/logo.mjs --preview <dir>` writes the other colour sets as SVG too, for a review.
//
// From PIY's own mark (mergodon/promptityourself-web src/data/logo-mark.ts, the one source of the mark): round corners
// (17%), the face scaled .9, the eyes T and Y in PIY's font (Atkinson Hyperlegible Next ExtraBold, wght 800, outlined),
// PIY's scale (0.050898 a font unit), baseline (y 53) and eye points (26.5 and 75), PIY's pen (9, round ends). Ours
// ("face", mate's pick in tools/look.py, 2026-12-20): PIY's bar between the eyes and PIY's smile under them, the smile
// orange. The other shapes stay for a preview: "smile" (T)Y, the smile on its side in the middle), "arrow", "bottom". The colours are ours ("Dot", site/style.css): black, white, the orange smile.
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
const NAME = "Track It Yourself";
const RADIUS = 17, K = 0.050898, BASE = 53, EYES = [["T", 26.5], ["Y", 75]], PEN = 9;
const NOSES = { smile: ["M46.6 14Q61 35.5 46.6 57", false], arrow: ["M47.6 14L55.6 35.5L47.6 57", false], bottom: ["M47.6 14L55.6 35.5L47.6 57", true],
  face: ["M50.3 14V57", true] };
// face: the site's (PIY's own bar and smile, the first S|C idea); smile: ")" the logo until 2026-12-20; arrow: ">" alone; bottom: ">" and the smile under it. [path, the smile under it]
// The colour sets: the first is the site's. tile, eyes and nose, smile.
const SETS = { dot: ["#0b0b0c", "#ffffff", "#ff4d00"], orange: ["#ff4d00", "#0b0b0c", "#ffffff"], white: ["#ffffff", "#0b0b0c", "#ff4d00"] };

if (!existsSync(FONT)) {
  mkdirSync(dirname(FONT), { recursive: true });
  const r = await fetch(FONT_URL);
  if (!r.ok) throw new Error(`font: HTTP ${r.status}`);
  writeFileSync(FONT, Buffer.from(await r.arrayBuffer()));
}
const font = fontkit.openSync(FONT).getVariation({ wght: 800 });
const n = (v) => Math.round(v * 1000) / 1000;
const glyphs = EYES.map(([ch, cx]) => {
  const g = font.glyphForCodePoint(ch.codePointAt(0)), b = g.bbox;
  return [n(cx - ((b.minX + b.maxX) / 2) * K), g.path.toSVG()];
});
const tile = ({ square = false, set = "dot", nose = "face" } = {}) => {
  const [bg, ink, smile] = SETS[set], [d, under] = NOSES[nose];
  const dy = under ? 5 : 18;   // without the smile under it, the row of three goes to the middle of the tile
  const edge = bg === "#ffffff" ? ` stroke="#e5e5e5" stroke-width="1"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="${NAME}"><title>${NAME}</title>` +
    `<rect width="100" height="100" rx="${square ? 0 : RADIUS}" fill="${bg}"${edge}/><g transform="translate(5 ${dy}) scale(.9)">` +
    glyphs.map(([tx, d]) => `<path fill="${ink}" transform="translate(${tx} ${BASE}) scale(${K} -${K})" d="${d}"/>`).join("") +
    `<path fill="none" stroke="${under ? ink : smile}" stroke-width="${PEN}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>` +
    (under ? `<path fill="${smile}" stroke="${smile}" stroke-width="${PEN}" stroke-linejoin="round" d="M25 67Q50 90 75 67Q50 90 25 67Z"/>` : "") +
    `</g></svg>\n`;
};

const pv = process.argv.indexOf("--preview");
if (pv > 0) {
  const dir = process.argv[pv + 1];
  mkdirSync(dir, { recursive: true });
  for (const nose of Object.keys(NOSES)) for (const set of Object.keys(SETS)) writeFileSync(join(dir, `logo-${nose}-${set}.svg`), tile({ set, nose }));
  console.log(`logo: ${Object.keys(NOSES).length} shapes x ${Object.keys(SETS).length} colour sets in ${dir}`);
  process.exit(0);
}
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
