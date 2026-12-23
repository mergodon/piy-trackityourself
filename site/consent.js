// Google Analytics (G-TJNFBRSH6T), only after the visitor says yes. The same way as coachityourself.com (its analytics.js).
// Only on trackityourself.com, never on the dev server. The choice is kept in localStorage "tiy-analytics" (yes|no);
// the footer's "Cookie choice" button asks again. The tests set localStorage "tiy-analytics-test" = "1" to see the
// question on the dev server (they block the tag).
(() => {
  const ID = "G-TJNFBRSH6T", KEY = "tiy-analytics";
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private mode: ask again next visit */ } };
  const on = /(^|\.)trackityourself\.com$/.test(location.hostname) || get("tiy-analytics-test") === "1";
  let loaded = false;
  const load = () => {
    if (loaded || get("tiy-own")) return; loaded = true;   // tiy-own: our own browser (app.js), not a visitor
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    // Consent mode: statistics yes (the visitor said so), everything for ads no (the site has no ads).
    window.gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    window.gtag("js", new Date()); window.gtag("config", ID);
    const s = document.createElement("script"); s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`;
    document.head.appendChild(s);
  };
  const ask = () => {
    document.querySelector(".consent")?.remove();
    document.body.insertAdjacentHTML("beforeend", `<div class="consent" role="dialog" aria-label="Cookie choice">
      <p>May we count your visit? Google Analytics shows us which pages people use. No ads, nothing sold. <a href="/about#privacy">Privacy</a></p>
      <div><button type="button" data-no>No thanks</button><button type="button" data-yes>Allow</button></div></div>`);
    const el = document.querySelector(".consent");
    el.addEventListener("click", (ev) => {
      const yes = ev.target.closest("[data-yes]"), no = ev.target.closest("[data-no]");
      if (!yes && !no) return;
      set(yes ? "yes" : "no"); el.remove();
      if (yes) load();
    });
  };
  window.tiyConsent = { ask: on ? ask : () => {}, state: on ? get(KEY) || "unasked" : "off" };
  document.querySelectorAll("[data-consent]").forEach((b) => { b.hidden = !on; b.addEventListener("click", ask); });
  if (!on || get(KEY) === "no") return;
  if (get(KEY) === "yes") load(); else ask();
})();
