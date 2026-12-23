#!/usr/bin/env node
// The brand pictures from our own cinema stills (mate, 2026-12-20: "cinematic", the review 2026-12-20_cinema, style B):
// `node tools/brand.mjs`, then commit site/img/. The still: tools/brand-src/hall-tall.jpg, made by
// `tools/art.py --style cinema` (no real film, no real character). The logo: site/img/icon.svg (tools/logo.mjs).
//
// Writes: site/img/splash/<w>x<h>.jpg (the iPhone start screens of the installed app, one per screen size; Android draws
// its own from the manifest's icon and colour). Drawn in Chromium (the tests' browser), the font served by the site.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const b64 = (p, type) => `data:${type};base64,${readFileSync(join(ROOT, p)).toString("base64")}`;
const TALL = b64("tools/brand-src/hall-tall.jpg", "image/jpeg");
const ICON = b64("site/img/icon.svg", "image/svg+xml"), FONT = b64("site/fonts/archivo-latin.woff2", "font/woff2");
// The iPhone screens in use (portrait, device pixels; CSS width x height @ scale): Safari picks the start screen by an
// exact media query, so each needs its own picture.
export const SPLASH = [[430, 932, 3], [393, 852, 3], [428, 926, 3], [390, 844, 3], [375, 812, 3], [414, 896, 2], [375, 667, 2]];

const css = `@font-face{font-family:A;src:url(${FONT}) format("woff2");font-weight:400 800}
html,body{margin:0}.f{position:relative;overflow:hidden;background:#0b0b0c center/cover no-repeat;font-family:A,sans-serif;color:#fff}
.f:after{content:"";position:absolute;inset:0}
.b{position:absolute;z-index:1;display:flex;align-items:center}.b img{display:block}
.w{font-weight:800;letter-spacing:-.01em}.w i{font-style:normal;color:#ff4d00}`;
const browser = await chromium.launch();
// The start screens: the tall hall, a shade at the bottom, the tile and the name low in the middle.
mkdirSync(join(ROOT, "site", "img", "splash"), { recursive: true });
const ctx = [];
for (const [w, h, s] of SPLASH) {
  const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: s });
  await p.setContent(`<style>${css}.f:after{background:linear-gradient(rgba(11,11,12,.15) 40%,rgba(11,11,12,.9) 78%)}</style>
    <div class="f" style="width:${w}px;height:${h}px;background-image:url(${TALL})">
    <div class="b" style="left:0;right:0;bottom:${Math.round(h * .13)}px;flex-direction:column;gap:14px">
      <img src="${ICON}" width="${Math.round(w * .22)}" height="${Math.round(w * .22)}"><span class="w" style="font-size:${Math.round(w * .072)}px">track it yourself<i>.</i></span></div></div>`);
  await p.evaluate(() => document.fonts.ready);
  writeFileSync(join(ROOT, "site", "img", "splash", `${w * s}x${h * s}.jpg`), await p.screenshot({ type: "jpeg", quality: 80 }));
  ctx.push(`${w * s}x${h * s}`);
  await p.close();
}
await browser.close();
console.log(`brand: site/img/splash/{${ctx.join(",")}}.jpg`);
