// The stars, the episodes (title pages, My list) and the game (/game). The email tests need the dev server's outbox (account.spec.js).
const { test, expect } = require("@playwright/test");
const live = !!process.env.SIC_URL;
const get = (p, k) => p.evaluate((x) => JSON.parse(localStorage.getItem(x)), k);
const json = async (request, u) => (await request.get(u)).json();
const today = () => new Date().toISOString().slice(0, 10);
const outOf = (d) => Object.values(d.s).flat().filter((x) => x[2] && x[2] < today());
// A series with a page, two or more whole seasons out and no episode dated today (the visitor's day and ours can differ)
const aSeries = async (request, ok = () => true) => {
  const { items } = await json(request, "/data/list.json");
  const tv = items.filter((x) => x.kind === "tv" && ok(x));
  for (let i = 0; i < tv.length; i += 12) {   // twelve at once: one by one is too slow over the internet
    const got = await Promise.all(tv.slice(i, i + 12).map(async (t) => { const r = await request.get(`/data/tv/${t.id}.json`); return r.ok() ? { t, d: await r.json() } : null; }));
    for (const { t, d } of got.filter(Boolean)) {
      const ss = Object.keys(d.s).filter((s) => d.s[s].length > 2 && d.s[s].every((x) => x[2] && x[2] < today()));
      if (ss.length > 1 && !Object.values(d.s).flat().some((x) => Math.abs(new Date(x[2]) - Date.now()) < 2 * 864e5)) return { t, d, ss: ss.map(Number).sort((a, b) => a - b) };
    }
  }
  throw new Error("no such series tonight");
};
const newVoter = () => [...Array(32)].map(() => Math.floor(Math.random() * 16).toString(16)).join("");

test("stars: a film gets 1 to 5, it is then seen; the same star again takes them away; none before it is out", async ({ page, request }) => {
  const { items } = await json(request, "/data/list.json");
  const film = items.find((t) => t.kind === "movie" && t.events[0].date < today()), later = items.find((t) => t.kind === "movie" && t.events[0].kind === "cinema" && t.events[0].date > "2027-01-10");
  await page.goto(film.path);
  const st = page.locator("article .mystars");
  await st.locator('[data-star="4"]').click();
  await expect(st.locator("button.on")).toHaveCount(4);
  await expect(page.locator('.actbar [data-st="seen"]')).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(st.locator("button.on")).toHaveCount(4);
  await page.goto("/my"); await page.click('[data-mytab="seen"]');
  await expect(page.locator(`#marked li[data-id="${film.id}"] .stars5`)).toHaveAttribute("aria-label", "4 of 5 stars");
  await page.goto(film.path);
  await st.locator('[data-star="4"]').click();
  await expect(st.locator("button.on")).toHaveCount(0);
  if (later) { await page.goto(later.path); await expect(st.locator(".later")).toBeVisible(); await expect(st.locator("button").first()).toBeHidden(); }
});

test("episodes: one tap marks those before it too; the status and the count follow; All seen; a season's stars; a heart", async ({ page, request }) => {
  const { t, d, ss } = await aSeries(request), out = outOf(d).length, [a, b] = ss;
  await page.goto(t.path);
  const box = page.locator("#your-episodes"), prog = box.locator(".prog"), open = async (s) => { const o = box.locator(`[data-open="${s}"]`); if ((await o.getAttribute("aria-expanded")) === "false") await o.click(); };
  await expect(prog).toContainText(`0 of ${out} episodes seen`);
  await open(a);
  const first = Object.entries(d.s).filter(([s]) => +s < a).flatMap(([, l]) => l).length, x2 = d.s[a][1][0], x1 = d.s[a][0][0];
  await box.locator(`[data-ep="${a}.${x2}"]`).click();
  await expect(prog).toContainText(`${first + 2} of ${out} episodes seen`);
  await expect(box.locator(`[data-ep="${a}.${x1}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('.actbar [data-st="watching"]')).toHaveAttribute("aria-pressed", "true");
  await box.locator(`[data-ep="${a}.${x1}"]`).click();   // only that one goes away
  await expect(prog).toContainText(`${first + 1} of ${out} episodes seen`);
  await box.locator(`[data-allof="${a}"]`).click();
  await expect(box.locator(`[data-allof="${a}"]`)).toHaveAttribute("aria-pressed", "true");
  await box.locator(`[data-season="${a}"] [data-star="5"]`).click();
  await expect(page.locator("article [data-avg] b")).toHaveText("5.0");   // no stars for the series itself: the average of its seasons
  await box.locator(`[data-eh="${a}.${x1}"]`).click();
  await page.reload();
  await open(a);
  await expect(box.locator(`[data-eh="${a}.${x1}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect(box.locator(`[data-season="${a}"] button.on`)).toHaveCount(5);
  await page.locator('.actbar [data-st="seen"]').click();
  await expect(prog).toContainText(`${out} of ${out} episodes seen`);
  await expect(prog).toContainText("You are up to date.");
  await open(b);
  await box.locator(`[data-ep="${b}.${d.s[b][0][0]}"]`).click();   // one less than all: watching again
  await expect(page.locator('.actbar [data-st="watching"]')).toHaveAttribute("aria-pressed", "true");
  await expect(prog).toContainText(`${out - 1} of ${out} episodes seen`);
});

test("a series you saw is back on the list and in the calendar feed when a new season comes", async ({ page, request }) => {
  const soon = (t) => t.events.some((e) => e.kind === "season" && e.date > "2026-12-25" && e.date > today());
  const { t } = await aSeries(request, soon);
  await page.goto(t.path);
  await page.locator('.actbar [data-st="seen"]').click();
  await expect(page.locator('.actbar [data-st="seen"]')).toHaveAttribute("aria-pressed", "true");
  await page.goto("/my"); await page.click('[data-myview="list"]');
  await expect(page.locator(`#mine li[data-id="${t.id}"]`)).toBeVisible();
  const { key } = await (await page.request.post("/api/cal", { data: { voter: await get(page, "sic-voter") } })).json();
  await expect.poll(async () => (await page.request.get(`/api/cal/${key}.ics`)).text()).toContain(`UID:${t.id}-season`);
});

test("the service: stars and episodes are checked, a wrong one is refused; an old page that does not send them changes nothing", async ({ request }) => {
  const voter = newVoter(), post = (x) => request.post("/api/mark", { data: { voter, id: "tv-1", status: "seen", ...x } });
  expect((await post({ track: { r: 4, s: { 1: 5 }, e: { 1: "1-3,5" }, h: ["1.2"], a: "2026-12-23" } })).status()).toBe(200);
  for (const track of [{ r: 6 }, { r: "4" }, { s: { x: 2 } }, { e: { 1: "1-3;drop" } }, { h: ["a"] }, { z: 1 }, [], "x"]) expect((await post({ track })).status(), JSON.stringify(track)).toBe(400);
  expect((await post({})).status()).toBe(200);
  expect((await post({ status: "skip", track: null })).status()).toBe(200);
});

test("signed out, the stars and episodes stay in the browser; a sign-in takes them along, to every device", async ({ browser, page, request, baseURL }) => {
  test.skip(live, "needs the dev server's outbox");
  const { t, d, ss } = await aSeries(request), sent = [];
  page.on("request", (r) => { if (r.url().endsWith("/api/mark")) sent.push(r.postDataJSON()); });
  await page.goto(t.path);
  await page.locator('article [data-star="3"]').click();   // seen: every episode; the season is then taken off again
  const box = page.locator("#your-episodes"); await box.locator(`[data-allof="${ss[0]}"]`).click();
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  expect(sent.every((x) => x.track === undefined)).toBe(true);
  const link = async (p, to) => { await p.goto("/account"); await p.fill("[data-signin] input[type=email]", to); await p.click("[data-signin] button"); await expect(p.locator("[data-signmsg]")).toContainText("Check your email");
    const { body } = await json(request, `/api/test/outbox?to=${encodeURIComponent(to)}`); await p.goto(body.match(/https?:\/\/\S+/)[0].replace(/^https?:\/\/[^/]+/, baseURL)); await expect(p.locator("[data-acctmsg]")).toContainText("You are signed in"); };
  const to = `g${Date.now()}${Math.floor(Math.random() * 1e6)}@example.com`;
  await link(page, to);
  await expect.poll(async () => (await json(page.request, "/api/me")).tracks[t.id]?.r).toBe(3);
  const c2 = await browser.newContext({ baseURL }), p2 = await c2.newPage();
  await link(p2, to); await p2.goto(t.path);
  await expect(p2.locator("article .mystars button.on")).toHaveCount(3);
  await expect(p2.locator(`#your-episodes [data-allof="${ss[0]}"]`)).toHaveAttribute("aria-pressed", "false");
  await expect(p2.locator(`#your-episodes [data-allof="${ss[1]}"]`)).toHaveAttribute("aria-pressed", "true");
  await p2.locator('article [data-star="5"]').click();
  await expect.poll(async () => (await json(p2.request, "/api/me")).tracks[t.id]?.r).toBe(5);
  await page.goto(t.path); await expect(page.locator("article .mystars button.on")).toHaveCount(5);
  await page.goto("/account"); await page.click("[data-signout]"); await expect(page.locator("[data-out]")).toBeVisible();
  expect(await get(page, "sic-track")).toEqual({});
  await c2.close();
});

const swipe = async (page, d) => { await page.evaluate(() => scrollTo(0, 0));   // a click of the test tool can scroll the page
  const r = await page.locator(".gstage").boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  await page.mouse.move(x + d * 60, y); await page.mouse.down(); await page.mouse.move(x - d * 60, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(350); };
const now = ".pane:not([aria-hidden])";
const cellsOf = (page) => page.locator(`${now} [data-t]`), marked = (page) => page.locator("[data-gcount]"), big = (page) => page.locator(".gbig");
const idsOf = (page) => cellsOf(page).evaluateAll((l) => l.map((c) => c.dataset.t));
// on to the next page, and wait until the slide is over (a busy box can be slow): then its nine posters
const nextNine = async (page) => { const was = (await idsOf(page)).join(); await swipe(page, 1); await expect.poll(async () => (await idsOf(page)).join()).not.toBe(was); return idsOf(page); };
// the first answer: the poster opens large
const rate = async (page, c, n) => { await c.click(); await big(page).locator(`[data-star="${n}"]`).click(); };
// the game with only these titles in it
const only = (page, lib, rows) => page.route("**/data/library.json", (r) => r.fulfill({ json: { ...lib, t: rows } }));

test("the game, nine at a time: clean posters; the first tap opens one large; then one tap gives the last answer again; a tap on an answer opens it", async ({ page }) => {
  await page.goto("/game");
  const cells = cellsOf(page), box = big(page), badge = (i) => cells.nth(i).locator("b"), quick = page.locator('[data-quick="1"]'), openIt = page.locator('[data-quick=""]');
  await expect(cells).toHaveCount(9);
  const lib = await page.evaluate(async () => (await (await fetch("/data/library.json")).json()).t.map((t) => t[0])), ids = await idsOf(page), film = ids.map((x, i) => (x.startsWith("movie-") ? i : -1)).filter((i) => i >= 0);
  expect(lib).toContain(ids[0]); expect(film.length).toBeGreaterThan(3);
  const [a, b, c, e] = film;
  await expect(cells.nth(a).locator("b,small,svg,div")).toHaveCount(0);
  await expect(quick).toHaveCount(0);
  await cells.nth(a).dblclick();   // it opens, and the second tap chooses nothing
  await expect(box.locator("button.on,[data-clear]")).toHaveCount(0);
  await expect(box).toBeVisible(); await page.waitForTimeout(300);   // it has grown to its full size
  for (const s of ['[data-star="1"]', '[data-star="5"]', '[data-a="no"]', '[data-a="want"]', "[data-shut]"]) { const r = await box.locator(s).boundingBox(); expect(r.width, s).toBeGreaterThanOrEqual(43.9); expect(r.height, s).toBeGreaterThanOrEqual(43.9); }
  await box.locator('[data-star="4"]').click();
  await expect(box).toBeHidden();
  await expect(badge(a)).toHaveText("4★");
  await expect(quick).toHaveAttribute("aria-label", "One tap gives 4 of 5 stars");
  await cells.nth(b).dblclick();   // a double tap is one tap
  await expect(badge(b)).toHaveText("4★");
  await expect(box).toBeHidden();
  await page.waitForTimeout(400);
  await cells.nth(b).click();   // it has an answer: open, change it; that is the last answer now
  await expect(box.locator("button.on")).toHaveCount(4);
  await box.locator('[data-star="2"]').click();
  await expect(box).toBeHidden();
  await expect(badge(b)).toHaveText("2★");
  await cells.nth(c).click();
  await expect(badge(c)).toHaveText("2★");
  await openIt.click();   // every tap opens
  await cells.nth(e).click();
  await expect(box).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(cells.nth(e)).toBeFocused();
  await expect(badge(e)).toHaveCount(0);
  await cells.nth(c).click(); await box.locator("[data-clear]").click();
  await expect(badge(c)).toHaveCount(0);
  await expect(marked(page)).toHaveText("Seen it: 2");
  await swipe(page, 1);
  await expect(page.locator(`${now} [data-t="${ids[a]}"]`)).toHaveCount(0);
  await swipe(page, -1);
  await expect(page.locator(`${now} [data-t="${ids[a]}"] b`)).toHaveText("4★");
  const m = await get(page, "sic-marks"), t = await get(page, "sic-track");
  expect([m[ids[a]], m[ids[b]], m[ids[c]]]).toEqual(["seen", "seen", "skip"]);
  expect([t[ids[a]].r, t[ids[b]].r, t[ids[c]]]).toEqual([4, 2, undefined]);
});

test("the game, nine at a time: one screen, one row under the posters, nothing cut off, with the large poster too", async ({ page }) => {
  await page.goto("/game");
  await expect(cellsOf(page)).toHaveCount(9);
  const fits = () => page.evaluate(() => { const nav = [...document.querySelectorAll("[data-nav]")].map((a) => a.getBoundingClientRect()).find((r) => r.top > innerHeight / 2), end = Math.min(innerHeight, nav ? nav.top : innerHeight), row = document.querySelector(".gmove").getBoundingClientRect(), stage = document.querySelector(".gwrap").getBoundingClientRect();
    return { wide: document.documentElement.scrollWidth <= innerWidth, row: row.bottom <= end + 1, one: row.top - stage.bottom < 12 && row.height < 70, inside: [...document.querySelectorAll(".gbig button")].every((b) => { const r = b.getBoundingClientRect(); return r.top >= stage.top - 1 && r.bottom <= stage.bottom + 1 && r.left >= stage.left - 1 && r.right <= stage.right + 1; }) }; });
  const ok = { wide: true, row: true, one: true, inside: true };
  expect(await fits()).toEqual(ok);
  await cellsOf(page).first().click(); await page.waitForTimeout(300);
  expect(await fits()).toEqual(ok);
  await big(page).locator('[data-star="3"]').click(); await expect(page.locator("[data-quick]")).toHaveCount(2);
  expect(await fits()).toEqual(ok);
});

test("the game, nine at a time: Not for me and On my list repeat with one tap too; the rest of an answered page was not seen", async ({ page }) => {
  await page.goto("/game");
  const cells = cellsOf(page), box = big(page); await expect(cells).toHaveCount(9);
  const ids = await idsOf(page);
  await cells.nth(0).click(); await box.locator('[data-a="no"]').click(); await expect(box).toBeHidden();
  await cells.nth(1).click();
  await expect(cells.nth(1)).toHaveClass(/\bno\b/);
  await cells.nth(2).click(); await page.waitForTimeout(400); await cells.nth(2).click(); await box.locator('[data-a="want"]').click(); await expect(box).toBeHidden();
  await cells.nth(3).click();
  await expect(cells.nth(3)).toHaveClass(/\bwant\b/);
  await page.waitForTimeout(400); await cells.nth(3).click(); await box.locator('[data-star="5"]').click();   // seen after all: off the list
  if (await box.isVisible() && ids[3].startsWith("tv-")) await box.locator("[data-shut]").click();
  await expect(box).toBeHidden();
  expect(await get(page, "sic-marks")).toEqual({ [ids[0]]: "no", [ids[1]]: "no", [ids[3]]: "seen" });
  expect(await get(page, "sic-watch")).toEqual([ids[2]]);
  await nextNine(page);
  const m = await get(page, "sic-marks");
  expect(ids.map((id) => m[id])).toEqual(["no", "no", undefined, "seen", "skip", "skip", "skip", "skip", "skip"]);
  await nextNine(page);   // a page with no answer says nothing
  expect(await get(page, "sic-marks")).toEqual(m);
});

test("the game, one by one: what was seen without stars is asked first, one time", async ({ page, request }) => {
  const lib = await json(request, "/data/library.json"), film = lib.t.find((t) => t[2] === 1999 && t[0].startsWith("movie-"));
  await page.goto("/my");
  await page.evaluate((b) => localStorage.setItem("sic-marks", JSON.stringify({ [b]: "seen" })), film[0]);
  await page.goto("/game");
  await page.click('[data-gmode="one"]');
  await expect(page.locator(".gmeta b")).toHaveText(film[1]);
  await expect(page.locator(".gmeta small")).toHaveText("You saw this one. How good was it?");
  await swipe(page, 1);
  await expect(page.locator(".gmeta b")).not.toHaveText(film[1]);
  expect((await get(page, "sic-marks"))[film[0]]).toBe("seen");
  await page.reload();
  await expect(page.locator(".gmeta b")).not.toBeEmpty();
  await expect(page.locator(".gmeta b")).not.toHaveText(film[1]);
});

test("the game, the next nine: three of the year of what was marked; nothing answered or shown comes again", async ({ page, request }) => {
  const lib = await json(request, "/data/library.json"), row = Object.fromEntries(lib.t.map((t) => [t[0], t]));
  await page.goto("/game");
  const cells = cellsOf(page), all = [];
  await expect(cells).toHaveCount(9);
  const first = await idsOf(page), i = first.findIndex((x) => x.startsWith("movie-")), y = row[first[i]][2]; all.push(...first);
  await rate(page, cells.nth(i), 4); await expect(big(page)).toBeHidden();
  const n = await nextNine(page); expect(n.length).toBe(9);
  expect(n.filter((id) => row[id][2] === y).length).toBeGreaterThanOrEqual(3);   // the only marked one is of this year
  expect(n.some((id) => all.includes(id))).toBe(false); all.push(...n);
  for (let p = 0; p < 3; p++) { await cells.nth(0).click(); await expect(cells.nth(0).locator("b")).toHaveText("4★"); await page.waitForTimeout(p ? 0 : 900); const x = await nextNine(page); expect(x.length).toBe(9); expect(x.some((id) => all.includes(id))).toBe(false); all.push(...x); }
  expect(new Set(all).size).toBe(45);
});

test("the game, a series: how far did you get? All seen, dropped in a season, or the episodes", async ({ page, request }) => {
  const lib = await json(request, "/data/library.json"), s = lib.t.find((t) => t[1] === "Breaking Bad" && t[0].startsWith("tv-")), d = await json(request, `/data/tv/${s[0]}.json`);
  await only(page, lib, [s, ...lib.t.filter((t) => t[0].startsWith("movie-")).slice(0, 8)]);
  await page.goto("/game");
  const c = page.locator(`${now} [data-t="${s[0]}"]`), box = big(page), far = (x) => box.locator(`[data-far="${x}"]`), at = async () => (await box.locator('[data-star="4"]').boundingBox()).y;
  await c.click(); await page.waitForTimeout(250); const y = await at();
  await box.locator('[data-star="4"]').click();
  await expect(box.locator("p")).toHaveText("How far did you get?");
  await expect(far("all")).toHaveAttribute("aria-pressed", "true");
  expect(Math.abs(await at() - y)).toBeLessThan(1);   // nothing moves under the thumb
  await far("drop").click();
  await expect(box.locator("p")).toHaveText("In which season?");
  await far("3").click();
  await expect(box).toBeHidden();
  await expect(c.locator("small")).toHaveText("Dropped");
  expect((await get(page, "sic-track"))[s[0]]).toEqual({ r: 4, e: { 1: `1-${d.s[1].length}`, 2: `1-${d.s[2].length}` } });
  expect((await get(page, "sic-marks"))[s[0]]).toBe("dropped");
  await c.click();
  await far("eps").click();
  const panel = page.locator(".titlebox");
  await panel.locator('[data-ep="3.2"]').click();   // season 3 is open; more detail keeps it dropped
  await expect(panel.locator(".prog")).toContainText(`${d.s[1].length + d.s[2].length + 2} of`);
  await expect(panel.locator('[data-st="dropped"]')).toHaveAttribute("aria-pressed", "true");
  await page.goto("/my"); await page.evaluate(() => { localStorage.setItem("sic-marks", "{}"); localStorage.setItem("sic-track", "{}"); });
  // one tap on a series: the last answer, all seen; a tap on it asks how far
  await page.goto("/game");
  await rate(page, page.locator(`${now} [data-t^="movie-"]`).first(), 5); await expect(box).toBeHidden();
  await c.click();
  await expect(c.locator("b")).toHaveText("5★"); await expect(c.locator("small")).toHaveText("All seen");
  await page.waitForTimeout(400); await c.click();
  await expect(far("all")).toHaveAttribute("aria-pressed", "true");
  await far("all").click();
  await expect(box).toBeHidden();
  // the same question in "One by one", after its stars
  await page.evaluate((id) => { localStorage.setItem("sic-marks", JSON.stringify({ [id]: "seen" })); localStorage.setItem("sic-track", "{}"); }, s[0]);
  await page.reload();
  await page.click('[data-gmode="one"]');
  await expect(page.locator(".gmeta b")).toHaveText("Breaking Bad");
  await page.click('[data-gstars] [data-star="5"]');
  await expect(page.locator(".gline")).toHaveText("Breaking Bad How far did you get?");
  await expect(page.locator('.gsay [data-far="all"]')).toBeVisible();
  await page.locator('.gsay [data-far="drop"]').click(); await page.locator('.gsay [data-far="2"]').click();
  await expect(page.locator('.gsay [data-far="drop"]')).toHaveAttribute("aria-pressed", "true");
});

test("the game, one by one: stars mark it seen, a swipe means not seen, Not for me and Want it; back; it never asks twice", async ({ page }) => {
  await page.goto("/game");
  await page.click('[data-gmode="one"]');
  const name = page.locator(".gmeta b"), next = async (f) => { const was = await name.textContent(); await f(); await expect(name).not.toHaveText(was); await page.waitForTimeout(80); return was; };
  const star = await next(() => page.click('[data-gstars] [data-star="4"]'));
  await next(() => swipe(page, 1));
  await next(() => page.click('.gacts [data-a="no"]'));
  await next(() => page.click('.gacts [data-a="want"]'));
  const m = await get(page, "sic-marks"), ids = Object.keys(m);
  expect(Object.values(m).sort()).toEqual(["no", "seen", "skip"]);
  expect((await get(page, "sic-watch")).length).toBe(1);
  expect(Object.values(await get(page, "sic-track"))[0].r).toBe(4);
  for (let i = 0; i < 4; i++) await next(() => page.click("[data-prev]"));
  await expect(name).toHaveText(star);
  await expect(page.locator("[data-gstars] button.on")).toHaveCount(4);
  await page.reload();   // the way of playing is kept; what was answered does not come again
  const seen = new Set(await page.evaluate(async (ids) => { const l = await (await fetch("/data/library.json")).json(); return l.t.filter((t) => ids.includes(t[0])).map((t) => t[1]); }, ids));
  for (let i = 0; i < 5; i++) { await expect(name).not.toBeEmpty(); expect(seen.has(await name.textContent())).toBe(false); await page.waitForTimeout(280); await page.click("[data-next]"); await page.waitForTimeout(280); }
});

test("the game: an older series opens from My list on its own page, with its stars and episodes", async ({ page, request }) => {
  const lib = await json(request, "/data/library.json"), all = await json(request, "/data/all.json");
  const s = lib.t.find((t) => t[0].startsWith("tv-") && !all[t[0]] && t[1] === "Breaking Bad") || lib.t.find((t) => t[0].startsWith("tv-") && !all[t[0]]);
  await page.goto("/my");
  await page.evaluate((id) => { localStorage.setItem("sic-marks", JSON.stringify({ [id]: "seen" })); localStorage.setItem("sic-track", JSON.stringify({ [id]: { a: "2026-12-23", r: 5 } })); localStorage.setItem("sic-mytab", '"seen"'); }, s[0]);
  await page.reload();
  await page.locator(`#marked .row[data-id="${s[0]}"] a`).click();
  await expect(page).toHaveURL(new RegExp(`/show/${s[0].slice(3)}$`));
  const box = page.locator("main");
  await expect(box.locator("h1")).toHaveText(s[1]);
  await expect(box.locator(".prog")).toContainText("You are up to date.");
  await expect(box.locator('.st5').first().locator("button.on")).toHaveCount(5);
  await box.locator("[data-allof]").first().click();
  await expect(box.locator('.actbar [data-st="watching"]')).toHaveAttribute("aria-pressed", "true");
});

test("the game: a banned genre is not in it; after ten marks, what comes for this visitor; a way in from My list and Home", async ({ page, request }) => {
  const lib = await json(request, "/data/library.json"), horror = lib.g.indexOf("Horror"), bad = new Set(lib.t.filter((t) => t[3].includes(horror)).map((t) => t[0]));
  await page.goto("/my"); await expect(page.locator('.gcard[href="/game"]')).toBeVisible();
  await page.goto("/"); await expect(page.locator('.yours a[href="/game"]')).toBeVisible();
  await page.evaluate(() => localStorage.setItem("sic-genres", JSON.stringify({ like: [], ban: ["horror"] })));
  await page.goto("/game");
  await expect(page.locator("[data-gsoon]")).toBeHidden();
  for (let p = 0; p < 2; p++) {
    const c = cellsOf(page); await expect(c).toHaveCount(9);
    for (const id of await idsOf(page)) expect(bad.has(id)).toBe(false);
    for (let i = 0; i < 6; i++) { if (p || i) await c.nth(i).click(); else { await rate(page, c.first(), 4); if ((await c.first().getAttribute("data-t")).startsWith("tv-")) await big(page).locator("[data-shut]").click(); await expect(big(page)).toBeHidden(); } }
    if (!p) await nextNine(page);
  }
  await expect(page.locator("[data-gsoon] li")).toHaveCount(6);
});
