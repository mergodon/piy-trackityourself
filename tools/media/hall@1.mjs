// The share picture until 2026-12: the logo and the name on the lit screen of our own cinema hall.
export const size = [1200, 630];
export const html = ({ name }, { art, icon, font }) => `<style>@font-face{font-family:A;src:url(${font}) format("woff2");font-weight:400 800}
body{margin:0}.f{position:relative;width:1200px;height:630px;background:#0b0b0c url(${art[0]}) -399px -150px/1980px auto no-repeat;font-family:A,sans-serif}
.b{position:absolute;left:0;right:0;top:306px;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center;gap:14px;color:#0b0b0c}
img{display:block}span{font:800 62px/1 A;letter-spacing:-.01em}i{font-style:normal;color:#ff4d00}</style>
<div class="f"><div class="b"><img src="${icon}" width="132" height="132"><span>${name}<i>.</i></span></div></div>`;
