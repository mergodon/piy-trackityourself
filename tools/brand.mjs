#!/usr/bin/env node
// The brand pictures from our own cinema stills (mate, 2026-12-20: "cinematic", the review 2026-12-20_cinema, style B):
// `node tools/brand.mjs`, then commit site/img/. The stills: tools/brand-src/hall-wide.jpg and hall-tall.jpg, made by
// `tools/art.py --style cinema` (no real film, no real character). The logo: site/img/icon.svg (tools/logo.mjs).
//
// Writes: site/img/og.jpg (1200 x 630, the share picture of every page without a poster of its own) and
// site/img/splash/<w>x<h>.jpg (the iPhone start screens of the installed app, one per screen size; Android draws
// its own from the manifest's icon and colour). Drawn in Chromium (the tests' browser), the font served by the site.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const b64 = (p, type) => `data:${type};base64,${readFileSync(join(ROOT, p)).toString("base64")}`;
const WIDE = b64("tools/brand-src/hall-wide.jpg", "image/jpeg"), TALL = b64("tools/brand-src/hall-tall.jpg", "image/jpeg");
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
const page = await browser.newPage();
const shot = async (w, h, scale, html) => {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<style>${css}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ type: "jpeg", quality: 84, scale: scale > 1 ? "device" : "css" });
};

// The share picture: the lit screen of the hall in the middle, the tile and the name on it. An app that cuts a square out of
// the middle (WhatsApp, a small card) still has all of it.
writeFileSync(join(ROOT, "site", "img", "og.jpg"), await shot(1200, 630, 1, `<div class="f" style="width:1200px;height:630px;background-image:url(${WIDE});background-size:1980px auto;background-position:-399px -150px">
  <div class="b" style="left:0;right:0;top:306px;transform:translateY(-50%);flex-direction:column;gap:14px;color:#0b0b0c"><img src="${ICON}" width="132" height="132">
    <span class="w" style="font-size:62px;line-height:1">track it yourself<i>.</i></span></div></div>`));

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
console.log(`brand: site/img/og.jpg, site/img/splash/{${ctx.join(",")}}.jpg`);
