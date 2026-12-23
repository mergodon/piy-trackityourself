// A title that has only a poster (number 18): the whole poster, never cut, on its own colours.
import { brand, css, esc } from "./base.mjs";
export default ({ title, tag, date, credit }, c) => `<style>${css(c)}</style><div class="bg" style="background-image:url(${c.pic});filter:blur(38px) brightness(.36);inset:-60px"></div><p class="credit">${esc(credit)}</p>
<div class="in" style="display:grid;grid-template-columns:350px 1fr;gap:52px;align-items:center;padding:52px 60px"><img src="${c.pic}" style="display:block;width:350px;height:526px;object-fit:contain">
<div style="display:flex;flex-direction:column;height:526px;justify-content:space-between;min-width:0"><span></span><div><span class="tag">${esc(tag)}</span><h1 data-max="98" data-high="250" style="margin:22px 0 14px">${esc(title)}</h1><p style="font-size:54px;font-weight:800;color:#ff4d00">${esc(date)}</p></div>${brand(c, 34)}</div></div>`;
