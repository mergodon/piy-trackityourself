// The PoC's promises: Discover, the overview and the Radar list both kinds, the filters work, a star survives a reload and is counted,
// every page credits its sources and carries the Prompt It Yourself promotion, and nothing overflows a phone.
const { test, expect } = require("@playwright/test");

const noOverflow = async (page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("overview: rows of posters with a trend rating, promotion, credits", async ({ page }) => {
  await page.goto("/overview");
  await expect(page.locator('.bar a[aria-current="page"]')).toHaveText("Overview");
  const rails = page.locator("section.rail");
  expect(await rails.count()).toBeGreaterThanOrEqual(4);
  await expect(rails.first().locator("h2")).toContainText("Trending now");
  const scores = await rails.first().locator("li.row").evaluateAll((ls) => ls.map((l) => +l.dataset.score));
  expect(scores.length).toBeGreaterThanOrEqual(5);
  expect([...scores].sort((a, b) => b - a)).toEqual(scores);   // the highest rating first
  await expect(rails.first().locator(".tr").first()).toHaveText(/^\d{1,3}$/);
  await expect(page.locator("li.promo a[data-piy-promo]")).toHaveCount(1);
  await expect(page.locator(".piy-strip a[data-piy-promo]")).toHaveAttribute("href", /utm_source=trackityourself/);
  for (const w of ["TVmaze", "TMDB", "JustWatch"]) await expect(page.locator("footer")).toContainText(w);
  await expect(page.locator(".cd").first()).not.toBeEmpty();   // the countdown is drawn
  await noOverflow(page);
});

test("discover: the opening page, Top; multi-select filters in the address, Trend inside the groups, no stale filter", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("sic-filter", '"mine"'));   // an old visitor's stored filter is ignored
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("Upcoming series and film release dates");
  await expect(page.locator('.bar a[aria-current="page"]')).toHaveText("Discover");
  const first = await page.locator("#by-trend li.row").evaluateAll((ls) => ls.slice(0, 20).map((l) => +l.dataset.score));
  expect([...first].sort((a, b) => b - a)).toEqual(first);   // trend first, without a click
  const tv = page.locator('li.row[data-kind="tv"]'), film = page.locator('li.row[data-kind="movie"]');
  const shown = (l) => l.filter({ visible: true }).count();
  expect(await shown(tv)).toBeGreaterThan(30);
  expect(await shown(film)).toBeGreaterThan(30);
  await expect(page.locator("#panel")).toBeHidden();   // the filters stay closed until a click
  await expect(page.locator(".filterbtn [data-active]")).toBeEmpty();
  await page.click(".filterbtn");
  await page.click('[data-m="kind"][data-v="movie"]');
  await page.click('[data-m="rel"][data-v="cinema"]');
  await page.click('[data-m="rel"][data-v="digital"]');   // several at once: cinema OR digital
  await expect(page).toHaveURL(/kind=movie&rel=cinema,digital/);
  await expect(page.locator(".filterbtn [data-active]")).toHaveText("3");
  await expect.poll(() => shown(tv)).toBe(0);
  const evs = new Set(await page.locator("li.row:visible").evaluateAll((ls) => ls.map((l) => l.dataset.ev)));
  expect([...evs].sort()).toEqual(["cinema", "digital"]);
  await expect(page.locator("[data-chips]")).toBeHidden();   // all three are quick filters: pressed there, no chip twice
  await page.click('[data-m="rel"][data-v="digital"]');   // off again
  await page.click('details[data-fold="svc"] summary');
  await page.click('#panel [data-m="svc"][data-v="netflix"]');
  await expect(page.locator("[data-chips] button")).toHaveText(["Netflix ×"]);   // a filter from the panel: a chip
  await page.locator('[data-chips] [data-unset="svc"]').click();
  await expect(page.locator("[data-chips]")).toBeHidden();
  // Trend: the date groups stay, the best trending first inside each
  await page.click('[data-f="sort"][data-v="trend"]');
  await expect(page.locator("#by-trend")).toBeHidden();
  await expect(page).toHaveURL(/sort=trend/);
  for (const sec of await page.locator(".cal section:not(.ranked):visible").all()) {
    const sc = await sec.locator("li.row:visible").evaluateAll((ls) => ls.map((l) => +l.dataset.score));
    expect([...sc].sort((a, b) => b - a)).toEqual(sc);
  }
  const dates = await page.locator(".cal section:not(.ranked):visible h2").allTextContents();
  expect(dates.length).toBeGreaterThan(2);
  await page.click('[data-f="sort"][data-v="date"]');
  await expect(page).toHaveURL(/sort=date/);
  await page.click('[data-f="sort"][data-v="top"]');
  const scores = await page.locator("#by-trend li.row:visible").evaluateAll((ls) => ls.map((l) => +l.dataset.score));
  expect(scores.length).toBeGreaterThan(10);
  expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  await page.click("[data-done]");
  await expect(page.locator("#panel")).toBeHidden();
  await page.reload();   // the address keeps it all
  await expect(page.locator("#by-trend")).toBeVisible();
  await expect.poll(() => shown(tv)).toBe(0);
  await page.locator('.quick [data-m="kind"][data-v="movie"]').click();
  await expect.poll(() => shown(tv)).toBe(0);   // still "In theaters": films only
  await page.locator('.quick [data-m="rel"][data-v="cinema"]').click();
  await expect.poll(() => shown(tv)).toBeGreaterThan(30);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto('/?kind=%22%5D%3Cimg%20src%3Dx%3E,movie2&svc=nope&gen=x&sort=x');   // unknown values: ignored, no error
  await expect(page.locator("[data-chips]")).toBeHidden();
  await expect.poll(() => shown(tv)).toBeGreaterThan(30);
  expect(errors).toEqual([]);
  await page.goto("/?sort=date");   // a new visit starts with everything
  await expect.poll(() => shown(film)).toBeGreaterThan(30);
  // "Just out": the first five, then all of them after "Show all"
  const past = page.locator("section.past li.row");
  expect(await shown(past)).toBe(5);
  await page.click("[data-showall]");
  expect(await shown(past)).toBe(await past.count());
  await noOverflow(page);
});

test("strip closes for a day", async ({ page }) => {
  await page.goto("/");
  await page.click(".piy-strip button");
  await expect(page.locator(".piy-strip")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".piy-strip")).toHaveCount(0);
});

test("star a title: on the list after a reload, counted on its page", async ({ page }) => {
  await page.goto("/");
  const row = page.locator('li.row[data-kind="movie"]').first();
  const id = await row.getAttribute("data-id");
  await row.locator("button.star").click();
  await expect(row.locator("button.star")).toHaveAttribute("aria-pressed", "true");
  await page.click(".filterbtn");
  await page.click('[data-m="mine"][data-v="1"]');
  await expect(page.locator(`li.row[data-id="${id}"]`).first()).toBeVisible();
  await expect(page.locator('li.row[data-kind="movie"]:visible')).toHaveCount(await page.locator(`li.row[data-id="${id}"]:visible`).count());
  await page.goto("/my");
  await page.click('[data-myview="list"]');
  await expect(page.locator(`#mine li[data-id="${id}"]`)).toBeVisible();
  await page.click(`#mine li[data-id="${id}"] a`);
  await expect(page.locator(".watchbtn")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`[data-count="${id}"]`)).toHaveText(/1 person waits for this|\d+ people wait for this/);
  await page.click(".watchbtn");
  await expect(page.locator(".watchbtn")).toHaveAttribute("aria-pressed", "false");
  await page.goto("/my", { waitUntil: "domcontentloaded" });   // not "load": every remote poster
  await expect(page.locator(".empty")).toBeVisible();
});

test("title pages: a series and a film, with dates and credits", async ({ page, request }) => {
  const list = await (await request.get("/data/list.json")).json();
  for (const kind of ["tv", "movie"]) {
    const t = list.items.find((x) => x.kind === kind);
    await page.goto(t.path);
    await expect(page.locator("h1")).toContainText(t.title);   // a new season: "Show Season 2"
    await expect(page).toHaveTitle(/release date/);
    await expect(page.locator(".events li").first()).toContainText(t.events[0].label);
    await expect(page.locator('.links a[href*="tvmaze.com"], .links a[href*="themoviedb.org"]')).toHaveCount(1);   // the source credit
    await noOverflow(page);
  }
});

test("seo: a new season's page says the season; a thin page is out of the index and the sitemap", async ({ page, request }) => {
  const list = await (await request.get("/data/list.json")).json();
  const today = new Date().toISOString().slice(0, 10);
  const s = list.items.find((x) => x.kind === "tv" && x.events.some((e) => e.kind === "season" && e.season && e.date >= today));
  const ev = s.events.find((e) => e.kind === "season" && e.date >= today);
  await page.goto(s.path);
  await expect(page.locator("h1")).toHaveText(`${s.title} Season ${ev.season}`);
  await expect(page).toHaveTitle(new RegExp(`Season ${ev.season} release date`));
  const map = await (await request.get("/sitemap.xml")).text();
  const noindex = [];
  for (const t of list.items.slice(0, 80)) {
    const html = await (await request.get(t.path)).text();
    const hidden = html.includes('<meta name="robots" content="noindex">');
    if (hidden) noindex.push(t.path);
    expect(map.includes(`<loc>${new URL(t.path, "https://trackityourself.com").href}</loc>`), t.path).toBe(!hidden);
  }
  expect(noindex.length).toBeGreaterThan(0);
});

test("about: TMDB logo and notice, privacy", async ({ page }) => {
  await page.goto("/about");
  await expect(page.locator("img.tmdb")).toBeVisible();
  await expect(page.locator("#sources ~ p").first()).toContainText("not endorsed, certified, or otherwise approved by TMDB");
  await expect(page.locator("#privacy")).toBeVisible();
  await expect(page.locator("#sources ~ p", { hasText: "Track It Yourself uses Trakt but is not endorsed or certified by Trakt." })).toHaveCount(1);
});

test("unknown page: 404 with a way back", async ({ page }) => {
  const r = await page.goto("/tv/no-such-show");
  expect(r.status()).toBe(404);
  await expect(page.locator('main a[href="/"]')).toBeVisible();
});

test("my list: save to a file, load it back", async ({ page }, info) => {
  await page.goto("/");
  const row = page.locator("li.row:visible").first();
  const id = await row.getAttribute("data-id");
  await row.locator("button.star").click();
  await page.goto("/my");
  await page.click('[data-myview="list"]');   // kept: the reload after a load shows the list again
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-export]")]);
  const file = info.outputPath("list.json");
  await dl.saveAs(file);
  const saved = JSON.parse(require("fs").readFileSync(file, "utf8"));
  expect(saved.app).toBe("trackityourself");
  expect(saved.ids).toContain(id);
  await page.evaluate(() => localStorage.removeItem("sic-watch"));
  await page.reload({ waitUntil: "domcontentloaded" });   // not "load": that waits for every poster from TMDB and TVmaze
  await expect(page.locator(".empty")).toBeVisible();
  await page.setInputFiles("[data-import]", file);
  await expect(page.locator("[data-msg]")).toHaveText("Added 1 title to your list.");
  await expect(page.locator(`#mine li[data-id="${id}"]`)).toBeVisible();
  await page.setInputFiles("[data-import]", { name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"a":1}') });
  await expect(page.locator("[data-msg]")).toHaveText("This file is not a Track It Yourself list.");
});

test("my list: My link carries the list and the choices to another browser, after a yes", async ({ browser }) => {
  const a = await browser.newContext(), pa = await a.newPage();
  await pa.addInitScript(() => {   // the copy path (a phone would open its share sheet), on every engine
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.copied = t; } } });
  });
  await pa.goto("/");
  const ids = await pa.locator("li.row:visible").evaluateAll((ls) => ls.slice(0, 2).map((l) => l.dataset.id));
  for (const id of ids) await pa.locator(`li.row[data-id="${id}"] button.star`).first().click();
  await pa.click(".filterbtn"); await pa.click('[data-m="kind"][data-v="movie"]'); await pa.click("[data-done]");
  await pa.evaluate(() => localStorage.setItem("sic-country", '"IE"'));
  await pa.goto("/my");
  await pa.click("[data-mylink]");
  await expect(pa.locator("section.keep:not(.take) [data-msg]")).toHaveText("Link copied. Open it on your other phone or computer.");
  const url = await pa.evaluate(() => window.copied);
  expect(url).toMatch(/\/my#take=[\w-]+$/);
  await a.close();
  const b = await browser.newContext(), pb = await b.newPage();
  const sent = [];
  pb.on("request", (r) => { if (r.url().includes("take=")) sent.push(r.url()); });
  await pb.goto(url);
  await expect(pb.locator("[data-take]")).toBeVisible();
  await expect(pb.locator("[data-taketext]")).toContainText("This link holds 2 titles");
  await pb.click("[data-takeyes]");
  await expect(pb.locator(`#mine li[data-id="${ids[0]}"]`)).toHaveCount(1);
  await expect(pb).toHaveURL(/\/my$/);
  await expect(pb.locator("[data-take]")).toBeHidden();
  expect(await pb.evaluate(() => [localStorage.getItem("sic-country"), localStorage.getItem("sic-filters")])).toEqual(['"IE"', '{"/":"kind=movie"}']);
  expect(sent).toEqual([]);   // the list never went to a server
  await pb.goto("/my#take=broken!");
  await expect(pb.locator("[data-take]")).toBeHidden();   // not a link of ours: nothing
  await pb.goto("/my#take=abc");
  await expect(pb.locator("[data-taketext]")).toHaveText("This link is broken. Make a new one on your other device.");
  await expect(pb.locator("[data-takeyes]")).toBeHidden();
  await b.close();
});

test("my list: a calendar of the list's dates, the list one tap away", async ({ page, request }) => {
  const list = await (await request.get("/data/list.json")).json();
  const today = new Date().toISOString().slice(0, 10);
  const t = list.items.find((x) => x.events.some((e) => e.date > today) && x.pic);
  const e = t.events.find((x) => x.date > today);
  await page.addInitScript((id) => localStorage.setItem("sic-watch", JSON.stringify([id])), t.id);
  await page.goto("/my", { waitUntil: "domcontentloaded" });
  const month = new Date(e.date + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
  await expect(page.locator(".month h2", { hasText: month })).toBeVisible();
  const ev = page.locator(`.month .ev[href="${t.path}"]`).first();
  await expect(ev).toBeVisible();
  await expect(ev.locator("xpath=..").locator(".n")).toHaveText(String(+e.date.slice(8, 10)));
  await expect(page.locator(".month .d.today")).toHaveCount(1);
  await expect(page.locator("#mine")).toBeHidden();
  await page.click('[data-myview="list"]');
  await expect(page.locator(`#mine li[data-id="${t.id}"]`)).toBeVisible();
  await expect(page.locator("#mycal")).toBeHidden();
  await noOverflow(page);
});

test("discover: a poster says its date; the main filters are in view without the panel", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".grid .pic .dt").first()).toBeVisible();
  const quick = page.locator('.quick [data-m="kind"][data-v="movie"]');
  await expect(quick).toBeVisible();
  await quick.click();
  await expect(quick).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/kind=movie/);
  await expect(page.locator('li.row[data-kind="tv"]:visible')).toHaveCount(0);
});

test("my list: a calendar link that follows the list, read-only", async ({ page, request }) => {
  const list = await (await request.get("/data/list.json")).json();
  const today = new Date().toISOString().slice(0, 10);
  const t = list.items.find((x) => x.events.some((e) => e.date > today));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator(`li.row[data-id="${t.id}"] button.star`).first().click();
  await expect(page.locator(`li.row[data-id="${t.id}"] button.star`).first()).toHaveAttribute("aria-pressed", "true");
  await page.goto("/my", { waitUntil: "domcontentloaded" });
  await page.click("[data-calget]");
  const webcal = page.locator("[data-calwebcal]");
  await expect(webcal).toBeVisible();
  const href = await webcal.getAttribute("href");
  expect(href).toMatch(/^webcal:\/\/.+\/api\/cal\/[a-f0-9]{64}\.ics$/);
  await expect(page.locator("[data-calgoogle]")).toHaveAttribute("href", /^https:\/\/calendar\.google\.com\/calendar\/r\?cid=webcal/);
  const feed = await (await request.get(href.replace(/^webcal:\/\/[^/]+/, ""))).text();
  expect(feed).toContain("BEGIN:VCALENDAR");
  expect(feed).toContain(`UID:${t.id}-`);
  const voter = await page.evaluate(() => JSON.parse(localStorage.getItem("sic-voter")));
  expect(href).not.toContain(voter);   // the link never holds the id that can change the list
});

test("title page: facts from Wikidata", async ({ page }) => {
  await page.goto("/movie/avengers-doomsday", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".facts dt", { hasText: "Directed by" })).toHaveCount(1);
  await page.goto("/about", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#sources ~ p", { hasText: "Wikidata" })).toHaveCount(1);
});

test("request a feature: the shared form opens with the three questions", async ({ page }) => {
  await page.goto("/my");
  await page.locator("section.keep [data-request]").click();
  const form = page.locator("dialog.piy-rep[open]");
  await expect(form).toBeVisible();
  await expect(form.locator("textarea")).toHaveValue(/Why do you need it\?[\s\S]*supporter/);
});

test("trending: the top title has its Wikipedia facts and link", async ({ page }) => {
  await page.goto("/overview");
  await page.locator("section.rail").first().locator("li.row a").first().click();
  await expect(page.locator(".facts")).toContainText("Wikipedia views");
  await expect(page.locator('.links a[href^="https://en.wikipedia.org/wiki/"]')).toHaveCount(1);
  await noOverflow(page);
});

test("views: posters or a list, remembered; group chips; schema.org on a title", async ({ page, request }) => {
  await page.goto("/?sort=date");
  await expect(page.locator(".cal")).toHaveClass(/grid/);
  await page.click(".filterbtn");
  await page.click('[data-view="list"]');
  await expect(page.locator(".cal")).not.toHaveClass(/grid/);
  await page.reload();
  await expect(page.locator('[data-view="list"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".cal")).not.toHaveClass(/grid/);
  const chips = page.locator(".jump a");
  expect(await chips.count()).toBeGreaterThanOrEqual(4);
  for (const href of await chips.evaluateAll((as) => as.map((a) => a.getAttribute("href"))))
    await expect(page.locator(href)).toHaveCount(1);   // every chip has its group
  await noOverflow(page);
  const t = (await (await request.get("/data/list.json")).json()).items.find((x) => x.kind === "movie");
  await page.goto(t.path);
  const ld = await page.locator('script[type="application/ld+json"]').evaluateAll((s) => s.map((x) => JSON.parse(x.textContent)));
  expect(ld.map((x) => x["@type"])).toEqual(["Movie", "BreadcrumbList"]);
  expect(ld[0].name).toBe(t.title);
  expect(ld[0].releasedEvent.map((x) => x.startDate)).toEqual(t.events.map((x) => x.date));
  // the breadcrumb: the topic pages that list the title (its service or kind, then its month), as in the JSON-LD
  const crumbs = await page.locator(".crumbs a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  expect(ld[1].itemListElement.slice(0, -1).map((x) => new URL(x.item).pathname)).toEqual(crumbs.map((h) => h.split("#")[0]));
  for (const h of crumbs.filter((h) => !h.startsWith("/radar"))) {
    await page.goto(h);
    await expect(page.locator(`a[href="${t.path}"]`).first()).toBeAttached();
  }
});

test("search popup: as you type, typos forgiven, keys, from ?q=, the old /search", async ({ page }) => {
  await page.goto("/radar");
  await page.click("[data-find]");
  const dlg = page.locator("dialog.finder"), input = dlg.locator("input");
  await expect(input).toBeFocused();
  const top = async (q) => { await input.fill(q); await expect(dlg.locator(".hits li").first()).toBeVisible(); return dlg.locator(".hits li b").first().textContent(); };
  expect(await top("avengers")).toMatch(/avengers/i);
  expect(await top("avngers")).toMatch(/avengers/i);   // a letter missing
  expect(await top("avengres")).toMatch(/avengers/i);   // two letters swapped
  await input.fill("zzqx no such title");
  await expect(dlg.locator("[data-hint]")).toContainText("No title matches");
  await input.fill("avengers");
  await expect(dlg.locator('.hits li[aria-selected="true"]')).toHaveCount(1);
  await input.press("Enter");
  await expect(page).toHaveURL(/\/movie\//);
  await page.waitForLoadState("load");   // the script listens for "/" only once it runs
  await page.keyboard.press("/");
  await expect(dlg).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dlg).toBeHidden();
  await page.goto("/search?q=Avengers");   // the old search view: Discover, with the popup open
  await expect(page).toHaveURL(/\/\?q=Avengers$/);
  await expect(dlg.locator(".hits li b").first()).toContainText(/avengers/i);
  await noOverflow(page);
});

test("radar: one timeline, opens at Today, the past above, the strip and the Today button", async ({ page }) => {
  await page.goto("/radar");
  await expect(page.locator('.bar a[aria-current="page"]')).toHaveText("Radar");
  const now = page.locator(".radar section.now");
  await expect(now).toHaveCount(1);
  await expect.poll(() => now.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(260);   // opened at Today
  await expect(page.locator(".rdjump a[aria-current]")).toHaveText("Today");
  await expect(page.locator(".piy-strip")).toBeInViewport();   // the strip stays at the top, also where the page opens scrolled down
  const [strip, jump] = await Promise.all([".piy-strip", ".rdjump"].map((s) => page.locator(s).evaluate((el) => el.getBoundingClientRect())));
  expect(jump.top).toBeGreaterThanOrEqual(strip.bottom - 1);   // the Radar's own sticky rows start under it
  const groups = await page.locator(".radar section").evaluateAll((ss) => ss.map((s) => [...s.querySelectorAll("li.row time")].map((t) => t.getAttribute("datetime")).sort()).filter((d) => d.length));
  for (let i = 1; i < groups.length; i++) expect(groups[i][0] >= groups[i - 1].at(-1)).toBe(true);   // one timeline, the oldest group at the top
  const sc = await page.locator(".radar section").nth(0).locator("li.row").evaluateAll((ls) => ls.map((l) => +l.dataset.score));
  expect([...sc].sort((a, b) => b - a)).toEqual(sc);   // Trend inside a group by default
  await page.goto("/radar?sort=date");
  const dates = await page.locator(".radar li.row time").evaluateAll((ts) => ts.map((t) => t.getAttribute("datetime")));
  expect([...dates].sort()).toEqual(dates);   // Date: every day in order
  await page.goto("/radar");
  expect(await page.locator(".radar section.was").count()).toBeGreaterThanOrEqual(1);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(page.locator(".totoday")).toHaveClass(/show/);
  await page.click(".totoday");
  await expect.poll(() => now.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(260);
  await page.click(".filterbtn");
  await page.click('[data-m="kind"][data-v="movie"]');
  await expect(page).toHaveURL(/\/radar\?sort=date&kind=movie$/);   // the Date order of the visit before is kept
  expect(await page.locator('.radar li.row[data-kind="tv"]:visible').count()).toBe(0);
  await noOverflow(page);
});

test("interest: score, rank, the 14-day line and its parts on a top title", async ({ page }) => {
  await page.goto("/overview");
  await page.locator("section.rail").first().locator("li.row a").first().click();
  const box = page.locator("section.interest");
  await expect(box.locator(".score b")).toHaveText(/^\d{1,3}$/);
  await expect(box.locator(".score")).toContainText(/#1 of \d+ titles/);
  await expect(box.locator(".chart path.line")).toHaveCount(1);   // one line of the 14 days (mate's pick: simpler)
  await expect(box.locator(".chart rect, .chart text, .key")).toHaveCount(0);
  await expect(box.locator(".chart figcaption")).toContainText(/Wikipedia views in the last [1-7] days/);   // under 7: a day Wikipedia has not published yet
  await box.locator("summary").click();
  await expect(box.locator(".parts li")).toHaveCount(6);   // views, growth, Trakt, TMDB, searches, TikTok
  await expect(box.locator(".parts")).toContainText("Trakt");
  await noOverflow(page);
});

test("topic pages: linked from the calendar, titles grouped, links to the others", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });   // not "load": every remote poster
  await page.locator('.browse a[href^="/genre/"]').first().click();
  await expect(page.locator("h1")).toHaveText(/^Upcoming .+ series and movies$/);
  expect(await page.locator(".cal li.row").count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".browse a[aria-current]")).toHaveCount(1);
  await expect(page.locator(".bar a[aria-current]")).toHaveText("Discover");   // a topic page is part of Discover
  const ld = await page.locator('script[type="application/ld+json"]').evaluateAll((s) => s.map((x) => JSON.parse(x.textContent)["@type"]));
  expect(ld).toContain("ItemList");
  await page.click(".filterbtn");
  await page.click('[data-view="list"]');
  await expect(page.locator(".cal")).not.toHaveClass(/grid/);
  await noOverflow(page);
  await page.goto("/most-anticipated", { waitUntil: "domcontentloaded" });
  await expect(page.locator("ol.list li.row")).not.toHaveCount(0);
  await page.locator("ol.list li.row a").first().click();
  await expect(page.locator(".more-pages a")).not.toHaveCount(0);   // a title links back to its topic pages
});

test("tracking: the search tags in the static head; Google Analytics only after a yes", async ({ page, request }) => {
  const html = await (await request.get("/")).text();
  const head = html.slice(0, html.indexOf("</head>"));
  expect(head).toContain('<meta name="google-site-verification" content="S4rhztnXjRVZHqqsqb4aLuKfijOmZF_mHcfB30zl30U">');
  expect(head).toContain('<meta name="msvalidate.01" content="035204A22CECAF320CD0049CCE7EBAA3">');
  expect(html).toContain("utm_source=trackityourself&amp;utm_medium=referral&amp;utm_campaign=project&amp;utm_content=footer\"");   // brand.json words.link
  const tags = [];
  await page.route(/googletagmanager\.com/, (r) => { tags.push(r.request().url()); r.abort(); });
  await page.goto("/");   // the dev server: no question, no tag (the live site: this test's visitor said no before)
  await expect(page.locator(".piy-strip a")).toHaveAttribute("href", /utm_content=home-tile/);
  await expect(page.locator(".consent")).toHaveCount(0);
  if (!process.env.SIC_URL) await expect(page.locator("[data-consent]")).toBeHidden();
  await page.evaluate(() => { localStorage.setItem("tiy-analytics-test", "1"); localStorage.removeItem("tiy-analytics"); });
  await page.reload();
  await page.click(".consent [data-no]");
  await expect(page.locator(".consent")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".consent")).toHaveCount(0);   // "no" is kept
  expect(tags).toEqual([]);
  await page.click("[data-consent]");   // "Cookie choice" asks again
  await page.click(".consent [data-yes]");
  await expect.poll(() => tags.length).toBe(1);
  expect(tags[0]).toContain("id=G-TJNFBRSH6T");
  await page.reload();
  await expect.poll(() => tags.length).toBe(2);   // "yes" is kept: the tag loads with no question
  await expect(page.locator(".consent")).toHaveCount(0);
});

test("discover header: the real still of tonight's #1 trend, linked to its page", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const hero = page.locator("a.tophero");
  await expect(hero).toBeVisible();
  const href = await hero.getAttribute("href");
  expect(href).toMatch(/^\/(movie|tv)\//);
  expect(await hero.locator("img").getAttribute("src")).toMatch(/^https:\/\/(image\.tmdb\.org|static\.tvmaze\.com)\//);
  await expect(hero.locator("strong")).not.toBeEmpty();
  await noOverflow(page);
  await hero.click();
  await expect(page).toHaveURL(new RegExp(href.replace(/[/]/g, "\\/") + "$"));
});

test("brand: our share picture where a page has no poster; the app's manifest and start screens", async ({ page, request }) => {
  await page.goto("/radar", { waitUntil: "domcontentloaded" });
  const og = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(og).toMatch(/\/img\/og\.jpg$/);
  expect((await request.get("/img/og.jpg")).status()).toBe(200);
  const m = await (await request.get(await page.locator('link[rel="manifest"]').getAttribute("href"))).json();
  expect(m.display).toBe("standalone");
  for (const i of m.icons) expect((await request.get(i.src)).status()).toBe(200);
  const starts = await page.locator('link[rel="apple-touch-startup-image"]').evaluateAll((l) => l.map((x) => x.getAttribute("href")));
  expect(starts.length).toBe(7);
  for (const s of starts) expect((await request.get(s)).status()).toBe(200);
  // a title page keeps its own poster
  await page.goto("/movie/avengers-doomsday", { waitUntil: "domcontentloaded" });
  expect(await page.locator('meta[property="og:image"]').getAttribute("content")).toMatch(/image\.tmdb\.org/);
});

test("series page: how the season comes out, from TVmaze's episode list", async ({ page, request }) => {
  const { items } = await (await request.get("/data/list.json")).json();
  const pick = (f) => items.find((t) => t.kind === "tv" && t.events.some(f));
  const all = pick((ev) => ev.drop === "all" && ev.episodes > 1);
  test.skip(!all, "no season with every episode on day one in tonight's data");
  const ev = all.events.find((ev) => ev.drop === "all" && ev.episodes > 1);
  await page.goto(all.path);
  await expect(page.locator(".events .eps").first()).toHaveText(`All ${ev.episodes} episodes on day one`);
  const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').first().textContent());
  expect(ld.containsSeason.find((s) => s.startDate === ev.date).numberOfEpisodes).toBe(ev.episodes);
  const none = pick((ev) => !ev.episodes);   // TVmaze does not know: no line, never a guess
  if (none) { await page.goto(none.path); await expect(page.locator(".events .eps")).toHaveCount(0); }
  await noOverflow(page);
});

test("series page: the episode guide and the recap of the season before, TVmaze credited", async ({ page, request }) => {
  const { items } = await (await request.get("/data/list.json")).json();
  const today = new Date().toISOString().slice(0, 10);
  const shown = (t) => t.events.filter((ev) => ev.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] || t.events.at(-1);
  const t = items.find((t) => t.kind === "tv" && shown(t).recap && shown(t).guide);
  test.skip(!t, "no series with a recap and a guide in tonight's data");
  const ev = shown(t);
  await page.goto(t.path);
  const guide = page.locator("#episodes");
  await expect(guide.locator("h2")).toHaveText(new RegExp(`season ${ev.season} episode guide$`));
  await expect(guide.locator(".eplist li")).toHaveCount(ev.guide);
  await expect(guide.locator('a[href*="tvmaze.com"]')).toHaveText("TVmaze");
  const recap = page.locator("#recap");
  await expect(recap.locator("h2")).toHaveText(new RegExp(`season ${ev.season - 1} recap before season ${ev.season}$`));
  await expect(recap.locator(".warn")).toBeVisible();   // the spoiler warning shows before the fold opens
  await expect(recap.locator(".recaplist")).toBeHidden();
  await recap.locator("summary").click();
  await expect(recap.locator(".recaplist li")).toHaveCount(ev.recap);
  const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').first().textContent());
  expect(ld.containsSeason.find((s) => s.startDate === ev.date).episode).toHaveLength(ev.guide);
  await noOverflow(page);
});

test("a title page: 'Also coming that week' is only that week, Monday to Sunday", async ({ page }) => {
  await page.goto("/tv/batwheels");
  test.skip(!(await page.locator(".near").count()), "no near titles");
  const own = await page.locator(".events time").first().getAttribute("datetime");
  const monday = (d) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  for (const d of await page.locator(".near .dt").evaluateAll((ls) => ls.map((l) => l.dataset.date))) expect(monday(d)).toBe(monday(own));
});

test("radar: a filter tap, Show and a chip keep the page still; the month strip stays under the open panel", async ({ page }) => {
  await page.goto("/radar");
  await page.waitForTimeout(500);
  // Today's place under the sticky stack (the strip, the tools with the chips of the filters that are on, the month strip)
  const today = () => page.evaluate(() => Math.round(document.querySelector(".radar .now").getBoundingClientRect().top - document.querySelector(".rdjump").getBoundingClientRect().bottom));
  const at = await today();
  const abs = () => page.locator(".radar .now").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await page.locator(".filterbtn").click();
  const open = await abs();   // the panel is open: Today stays where it is on the screen
  const below = await page.evaluate(() => Math.round(document.querySelector(".rdjump").getBoundingClientRect().top - document.querySelector(".tools").getBoundingClientRect().bottom));
  expect(Math.abs(below)).toBeLessThanOrEqual(1);
  for (const v of ["tv", "movie"]) {
    await page.locator(`#panel button[data-m="kind"][data-v="${v}"]`).click();
    expect(Math.abs((await abs()) - open)).toBeLessThanOrEqual(2);
  }
  await page.click('details[data-fold="svc"] summary');
  await page.locator('#panel [data-m="svc"][data-v="netflix"]').click();
  // (Films on Netflix alone: too few rows below Today to scroll it up to the strip; Series and Films on Netflix: enough)
  // "Show" is in view and on top (not under the phone's bar of links), the Service list open or not
  expect(await page.locator("[data-done]").evaluate((b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("[data-done]") === b; })).toBe(true);
  await page.locator("[data-done]").click({ timeout: 2000 });   // "Show": back to Today, never the top of the past
  expect(Math.abs((await today()) - at)).toBeLessThanOrEqual(2);
  await expect(page.locator("[data-chips]")).toBeInViewport();   // the filters that are on: in view at Today
  const still = await abs();   // the last chip goes, the tools get shorter: Today stays where it is on the screen
  await page.locator("[data-chips] button").first().click();
  expect(Math.abs((await abs()) - still)).toBeLessThanOrEqual(2);
});

test("discover: a quick filter tap far down the list keeps the row in view where it was", async ({ page }) => {
  await page.goto("/");
  await page.locator("#by-trend li.row").nth(30).scrollIntoViewIfNeeded();
  const kind = await page.locator("#by-trend li.row").nth(30).getAttribute("data-kind");
  // The first row of that kind in view under the tools: the one that must stay (in the poster grid the rows after it move up)
  const n = await page.locator("#by-trend li.row").evaluateAll((ls, k) => { const line = document.querySelector(".tools").getBoundingClientRect().bottom;
    return ls.findIndex((l) => l.dataset.kind === k && l.getBoundingClientRect().bottom > line); }, kind);
  const row = page.locator("#by-trend li.row").nth(n);
  const y = await row.evaluate((el) => el.getBoundingClientRect().top);
  await page.locator(`.quick button[data-m="kind"][data-v="${kind}"]`).click();
  expect(Math.abs((await row.evaluate((el) => el.getBoundingClientRect().top)) - y)).toBeLessThanOrEqual(2);
});

test("country pages: the UK, Canada, Australia, Ireland; only titles with a date there; their services", async ({ page, request }) => {
  for (const c of ["uk", "ca", "au", "ie"]) expect((await request.get(`/${c}`)).status()).toBe(200);
  await page.goto("/uk");
  await expect(page.locator("h1")).toHaveText("UK: upcoming movies and new series");
  await expect(page.locator(".subhubs a").first()).toHaveAttribute("href", /^\/uk\/streaming\//);
  const sm = await (await request.get("/sitemap.xml")).text();
  expect(sm).toContain("https://trackityourself.com/uk</loc>");
  await page.goto("/uk/streaming/netflix");
  await expect(page.locator("h1")).toHaveText("New on Netflix UK");
  await expect(page.locator(".crumbs a").nth(1)).toHaveAttribute("href", "/uk");
});

test("title page: where to watch in each country; the visitor's own country opens; only a yes is ever said", async ({ browser }) => {
  const ctx = await browser.newContext({ locale: "en-GB" });
  const page = await ctx.newPage();
  await page.goto("/");
  const { items } = await (await page.request.get("/data/list.json")).json();
  let found = null;
  for (const t of items.filter((x) => x.kind === "movie").slice(0, 40)) {
    await page.goto(t.path);
    if (await page.locator('#where details[data-cc="GB"] .q').count()) { found = t; break; }
  }
  test.skip(!found, "no film with a UK stream in the first 40");
  await expect(page.locator('#where details[data-cc="GB"]')).toHaveAttribute("open", "");
  await expect(page.locator('#where details[data-cc="US"]')).not.toHaveAttribute("open", "");
  await expect(page.locator('#where details[data-cc="GB"] .q b')).toHaveText(/^Is .+ on .+ in the UK\?$/);
  for (const q of await page.locator("#where .q").allTextContents()) expect(q).not.toMatch(/\bNo\b|not on/);
  await expect(page.locator('#where a[href="https://www.justwatch.com/"]')).toHaveCount(1);
  await ctx.close();
});

test("filters: kept per page in this browser; a link with its own filters wins; Clear all forgets them", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".keepnote")).toHaveText("This browser keeps your filters for next time. Clear all removes them.");
  await page.click(".filterbtn");
  await page.click('[data-m="kind"][data-v="movie"]');
  await page.click("[data-done]");
  await page.goto("/radar");
  await expect(page).toHaveURL(/\/radar$/);   // another page: its own filters, none
  await page.goto("/");
  await expect(page).toHaveURL(/\?kind=movie$/);   // the next visit: the same filter
  await expect(page.locator('li.row[data-kind="tv"]').filter({ visible: true })).toHaveCount(0);
  await expect(page.locator('.quick [data-m="kind"][data-v="movie"]')).toHaveAttribute("aria-pressed", "true");
  await page.goto("/?kind=tv");   // a shared link: its filter, not the kept one
  await expect(page.locator('li.row[data-kind="movie"]').filter({ visible: true })).toHaveCount(0);
  await page.goto("/");
  await expect(page).toHaveURL(/\?kind=tv$/);   // the last one used is kept
  await page.click(".filterbtn");
  await page.click("#panel [data-reset]");
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  expect(await page.evaluate(() => localStorage.getItem("sic-filters"))).toBe("{}");
});

test("where to watch: the country opened last opens first on the next title page", async ({ page }) => {
  await page.goto("/");
  const { items } = await (await page.request.get("/data/list.json")).json();
  const pages = [];
  for (const t of items.filter((x) => x.kind === "movie").slice(0, 40)) {
    await page.goto(t.path);
    if (await page.locator('#where details[data-cc="CA"]').count()) pages.push(t.path);
    if (pages.length === 2) break;
  }
  test.skip(pages.length < 2, "fewer than 2 films with a Canada box in the first 40");
  await page.goto(pages[0]);
  await expect(page.locator('#where details[data-cc="US"]')).toHaveAttribute("open", "");   // en-US: the US first
  await expect(page.locator("#where").getByText("This browser keeps the country you open last, so it opens first next time.")).toBeVisible();
  await page.click('#where details[data-cc="CA"] > summary');
  await expect.poll(() => page.evaluate(() => localStorage.getItem("sic-country"))).toBe('"CA"');
  await page.goto(pages[1]);
  await expect(page.locator('#where details[data-cc="CA"]')).toHaveAttribute("open", "");
  await expect(page.locator('#where details[data-cc="US"]')).not.toHaveAttribute("open", "");
});

test("design (mate's picks): the face logo, 2 posters a row on a phone, the date alone on the poster, the links at the bottom", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.locator(".brand img")).toHaveAttribute("src", "/img/icon.svg");
  expect(await (await page.request.get("/img/icon.svg")).text()).toContain('d="M50.3 14V57"');   // PIY's bar between T and Y
  const pic = page.locator("#by-trend li.row .pic").first();
  await expect(pic.locator(".dt")).toBeVisible();
  await expect(pic.locator(".badge, .cd")).toHaveCount(0);
  await expect(page.locator("#by-trend li.row .sub .tag").first()).toBeVisible();   // the type under the title
  const nav = await page.locator(".bar nav").evaluate((el) => el.getBoundingClientRect());
  const vp = page.viewportSize();
  if (info.project.name === "laptop") { expect(nav.top).toBeLessThan(60); return; }
  expect(Math.round(nav.bottom)).toBe(vp.height);   // a phone: the links and search at the bottom of the screen
  const xs = await page.locator("#by-trend li.row").evaluateAll((ls) => new Set(ls.slice(0, 4).map((l) => Math.round(l.getBoundingClientRect().left))).size);
  expect(xs).toBe(2);
  await page.locator("#by-trend li.row").last().scrollIntoViewIfNeeded();
  await expect(page.locator(".piy-strip")).toBeInViewport();
  await noOverflow(page);
});

test("the selected choice stands out: a lit tab, a filled order button, an orange open country", async ({ page }) => {
  await page.goto("/about", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".bar a[aria-current]")).toHaveCount(0);   // no breadcrumb, no section
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.click(".filterbtn");
  const bg = (sel) => page.locator(sel).first().evaluate((b) => getComputedStyle(b).backgroundColor);
  expect(await bg('.seg button[aria-pressed="true"]')).toBe("rgb(242, 242, 243)");
  expect(await bg('.seg button[aria-pressed="false"]')).not.toBe("rgb(242, 242, 243)");
  const t = await page.locator(".cal a[href^='/tv/'], .cal a[href^='/movie/']").first().getAttribute("href");
  await page.goto(t, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".bar a[aria-current]")).toHaveText("Discover");
  const open = page.locator("#where details.cty[open] > summary").first();
  if (await open.count()) expect(await open.evaluate((s) => getComputedStyle(s).color)).toBe("rgb(255, 77, 0)");
});

test("a title with no poster: its wide picture, else a card with its name", async ({ page, request }) => {
  const list = await (await request.get("/data/list.json")).json();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const ids = [...new Set(await page.locator(".cal li.row").evaluateAll((ls) => ls.map((l) => l.dataset.id)))];
  const none = [...new Set(await page.locator(".cal li.row .noimg").evaluateAll((ns) => ns.map((n) => n.closest("li").dataset.id)))];
  for (const id of none) expect(list.items.find((x) => x.id === id).pic).toBe("");   // a name card only where no picture exists
  expect(list.items.filter((x) => ids.includes(x.id) && x.pic).length).toBe(ids.length - none.length);
  const n = page.locator(".cal li.row .noimg").first();
  if (await n.count()) {
    await expect(n).toHaveAttribute("data-k", /^(Series|Film)$/);
    expect(await n.evaluate((x) => getComputedStyle(x).borderTopColor)).toBe("rgb(255, 77, 0)");
  }
});

test("speed: Discover loads only the posters near the screen, not the whole list", async ({ page }) => {
  let n = 0;
  page.on("request", (r) => { if (r.resourceType() === "image" && !r.url().includes("/img/")) n++; });
  await page.goto("/", { waitUntil: "load" });
  await page.waitForTimeout(1500);
  expect(await page.locator("#by-trend li.row").count()).toBeGreaterThan(150);   // a long list...
  expect(n).toBeLessThan(120);   // ...but only what is near the screen (6 a row on a laptop: 88; it was every poster: 241, 6.6 MB)
});
