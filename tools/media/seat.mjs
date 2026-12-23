// The site's own card: one orange seat in a dark cinema (our own picture, mate's pick 11, 2026-12-23).
import { brand, css, esc } from "./base.mjs";
export default ({ line }, c) => `<style>${css(c)}</style><div class="bg" style="background-image:url(${c.art[0]});background-size:1290px;background-position:50% 100%"></div>
<div class="bg" style="background:linear-gradient(#0b0b0cd9 0,#0b0b0c66 45%,transparent 60%)"></div>
<div class="in" style="padding-top:62px;display:flex;flex-direction:column;align-items:center;gap:24px">${brand(c, 70)}<p style="font-size:36px;font-weight:600">${esc(line)}</p></div>`;
