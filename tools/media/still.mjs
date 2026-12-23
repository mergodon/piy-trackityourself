// A title or a topic with a wide picture (mate's pick 17, 2026-12-23): the picture, the name, the date (a title), our logo.
import { brand, css, esc } from "./base.mjs";
export default ({ title, tag, date, credit }, c) => `<style>${css(c)}</style><div class="bg" style="background-image:url(${c.pic});background-position:50% 20%"></div>
<div class="bg" style="background:linear-gradient(transparent 18%,#0b0b0cb3 58%,#0b0b0cf2 84%)"></div><p class="credit">${esc(credit)}</p>
<div class="in" style="display:flex;flex-direction:column;justify-content:flex-end;gap:20px;padding:0 64px 50px"><h1 data-max="104" data-high="230">${esc(title)}</h1>
<div style="display:flex;justify-content:space-between;align-items:center;min-height:54px"><span style="display:flex;gap:20px;align-items:center">${tag ? `<span class="tag">${esc(tag)}</span>` : ""}${date ? `<span style="font-size:42px;font-weight:800;white-space:nowrap">${esc(date)}</span>` : ""}</span>${brand(c, 32)}</div></div>`;
