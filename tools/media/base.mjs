// What the card templates share: the font, the logo with the name. 1200 x 630, the size every app asks for.
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const css = (c) => `@font-face{font-family:A;src:url(${c.font}) format("woff2");font-weight:400 800;unicode-range:U+0-FF,U+131,U+152-153,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+2000-206F,U+20AC,U+2122}
@font-face{font-family:A;src:url(${c.fontExt}) format("woff2");font-weight:400 800;unicode-range:U+100-130,U+132-151,U+154-2BA,U+1E00-1EFF}
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;overflow:hidden;position:relative;background:#0b0b0c;color:#fff;font-family:A,"Noto Sans",sans-serif}
.bg{position:absolute;inset:0;background:center/cover no-repeat}.in{position:absolute;inset:0}h1{margin:0;font-weight:800;letter-spacing:-.02em;line-height:1.04;text-wrap:balance}p{margin:0}
.brand{display:inline-flex;align-items:center;gap:14px;flex:none}.brand img{display:block}.w{font-weight:800;letter-spacing:-.01em;line-height:1;white-space:nowrap}.w i{font-style:normal;color:#ff4d00}
.tag{display:inline-block;background:#ff4d00;color:#0b0b0c;font-weight:800;border-radius:8px;padding:8px 16px;font-size:28px;white-space:nowrap}
.credit{position:absolute;top:18px;right:22px;padding:3px 9px;border-radius:6px;background:#0b0b0ca6;font-size:16px;font-weight:600}`;
export const brand = (c, px) => `<span class="brand"><img src="${c.icon}" width="${Math.round(px * 1.5)}" height="${Math.round(px * 1.5)}"><span class="w" style="font-size:${px}px">track it yourself<i>.</i></span></span>`;
