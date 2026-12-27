// The PoC's promises: Browse, Home and the Calendar list both kinds, the filters work, a star survives a reload and is counted,
// every page credits its sources and carries the Prompt It Yourself promotion, and nothing overflows a phone.
const { test, expect } = require("@playwright/test");

const noOverflow = async (page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

// The filter panel: over the page on every screen (Ionic's sheet); "Show" closes it.
const openPanel = async (page) => { await page.click(".tools .filterbtn"); await expect(page.locator("ion-modal #panel [data-done]")).toBeVisible(); };
const closePanel = async (page) => { await page.click("#panel [data-done]"); await expect(page.locator("#panel")).toBeHidden(); await expect(page.locator("ion-modal")).toHaveCount(0); };

test("overview: rows of posters with a trend rating, promotion, credits", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('.bar a[aria-current="page"]')).toHaveText("Home");
  const rails = page.locator("section.rail");
  expect(await rails.count()).toBeGreaterThanOrEqual(4);
  await expect(rails.first().locator("h2")).toContainText("Trending now");
  const scores = await rails.first().locator("li.row").evaluateAll((ls) => ls.map((l) => +l.dataset.score));
  expect(scores.length).toBeGreaterThanOrEqual(5);
  expect([...scores].sort((a, b) => b - a)).toEqual(scores);   // the highest rating first
  await expect(rails.first().locator(".tr").first()).toHaveText(/^Trend \d{1,3}$/);
  await expect(page.locator("li.promo a[data-piy-promo]")).toHaveCount(1);
  await expect(page.locator(".piy-strip a[data-piy-promo]")).toHaveAttribute("href", /utm_source=trackityourself/);
  for (const w of ["TVmaze", "TMDB", "JustWatch"]) await expect(page.locator("footer")).toContainText(w);
  await expect(page.locator(".cd").first()).not.toBeEmpty();   // the countdown is drawn
  await noOverflow(page);
});

test("discover: the opening page, Top; multi-select filters in the address, Trend inside the groups, no stale filter", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("sic-filter", '"mine"'));   // an old visitor's stored filter is ignored
  await page.goto("/browse");
  await expect(page.locator("h1")).toHaveText("Upcoming series and film release dates");
  await expect(page.locator('.bar a[aria-current="page"]')).toHaveText("Browse");
  const first = await page.locator("#by-trend li.row").evaluateAll((ls) => ls.slice(0, 20).map((l) => +l.dataset.score));
  expect([...first].sort((a, b) => b - a)).toEqual(first);   // trend first, without a click
  const tv = page.locator('li.row[data-kind="tv"]'), film = page.locator('li.row[data-kind="movie"]');
  const shown = (l) => l.filter({ visible: true }).count();
  expect(await shown(tv)).toBeGreaterThan(30);
  expect(await shown(film)).toBeGreaterThan(30);
  await expect(page.locator("#panel")).toBeHidden();   // the filters stay closed until a click
  await expect(page.locator(".filterbtn [data-active]")).toBeEmpty();
  await openPanel(page);
  await page.click('#panel [data-m="kind"][data-v="movie"]');
  await page.click('#panel [data-m="rel"][data-v="cinema"]');
  await page.click('#panel [data-m="rel"][data-v="digital"]');   // several at once: cinema OR digital
  await expect(page).toHaveURL(/kind=movie&rel=cinema,digital/);
  await expect(page.locator(".filterbtn [data-active]")).toHaveText("3");
  await expect.poll(() => shown(tv)).toBe(0);
  const evs = new Set(await page.locator("li.row:visible").evaluateAll((ls) => ls.map((l) => l.dataset.ev)));
  expect([...evs].sort()).toEqual(["cinema", "digital"]);
  await expect(page.locator("[data-chips]")).toBeHidden();   // all three are quick filters: pressed there, no chip twice
  await page.click('#panel [data-m="rel"][data-v="digital"]');   // off again
  await page.click('details[data-fold="svc"] summary');
  await page.click('#panel [data-m="svc"][data-v="netflix"]');
  await closePanel(page);
  await expect(page.locator("[data-chips] button")).toHaveText(["Netflix ×"]);   // a filter from the panel: a chip
  await page.locator('[data-chips] [data-unset="svc"]').click();
  await expect(page.locator("[data-chips]")).toBeHidden();
  await openPanel(page);
  // Trend: the date groups stay, the best trending first inside each
  await page.click('#panel [data-f="sort"][data-v="trend"]');
  await expect(page.locator("#by-trend")).toBeHidden();
  await expect(page).toHaveURL(/sort=trend/);
  for (const sec of await page.locator(".cal section:not(.ranked):visible").all()) {
    const sc = await sec.locator("li.row:visible").evaluateAll((ls) => ls.map((l) => +l.dataset.score));
    expect([...sc].sort((a, b) => b - a)).toEqual(sc);
  }
  const dates = await page.locator(".cal section:not(.ranked):visible h2").allTextContents();
  expect(dates.length).toBeGreaterThan(2);
  await page.click('#panel [data-f="sort"][data-v="date"]');
  await expect(page).toHaveURL(/sort=date/);
  await page.click('#panel [data-f="sort"][data-v="top"]');
  const scores = await page.locator("#by-trend li.row:visible").evaluateAll((ls) => ls.map((l) => +l.dataset.score));
  expect(scores.length).toBeGreaterThan(10);
  expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  await closePanel(page);
  await page.reload();   // the address keeps it all
  await expect(page.locator("#by-trend")).toBeVisible();
  await expect.poll(() => shown(tv)).toBe(0);
  await page.locator('.quick [data-m="kind"][data-v="movie"]').click();
  await expect.poll(() => shown(tv)).toBe(0);   // still "In theaters": films only
  await page.locator('.quick [data-m="rel"][data-v="cinema"]').click();
  await expect.poll(() => shown(tv)).toBeGreaterThan(30);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto('/browse?kind=%22%5D%3Cimg%20src%3Dx%3E,movie2&svc=nope&gen=x&sort=x');   // unknown values: ignored, no error
  await expect(page.locator("[data-chips]")).toBeHidden();
  await expect.poll(() => shown(tv)).toBeGreaterThan(30);
  expect(errors).toEqual([]);
  await page.goto("/browse?sort=date");   // a new visit starts with everything
  await expect.poll(() => shown(film)).toBeGreaterThan(30);
  // "Just out": the first five, then all of them after "Show all"
  const past = page.locator("section.past li.row");
  expect(await shown(past)).toBe(5);
  await page.click("[data-showall]");
  expect(await shown(past)).toBe(await past.count());
  await noOverflow(page);
});

test("strip closes for a day", async ({ page }) => {
  await page.goto("/browse");
  await page.click(".piy-strip button");
  await expect(page.locator(".piy-strip")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".piy-strip")).toHaveCount(0);
});

test("star a title: on the list after a reload, counted on its page", async ({ page }) => {
  await page.goto("/browse");
  const row = page.locator('li.row[data-kind="movie"]').first();
  const id = await row.getAttribute("data-id");
  await row.locator("button.star").click();
  await expect(row.locator("button.star")).toHaveAttribute("aria-pressed", "true");
  await page.click('.quick [data-m="mine"]');
  await expect(page.locator(`li.row[data-id="${id}"]`).first()).toBeVisible();
  await expect(page.locator('li.row[data-kind="movie"]:visible')).toHaveCount(await page.locator(`li.row[data-id="${id}"]:visible`).count());
  await page.goto("/my");
  await page.click('[data-myview="list"]');
  await expect(page.locator(`#mine li[data-id="${id}"]`)).toBeVisible();
  await page.click(`#mine li[data-id="${id}"] a`);
  await expect(page.locator(".watchbtn")).toHaveAttribute("aria-pressed", "true");
  // the live site does not count our own address
  if (!process.env.SIC_URL) await expect(page.locator(`[data-count="${id}"]`)).toHaveText(/1 person waits for this|\d+ people wait for this/);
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

test("seo: a new season's page says the season; only a page with a reason is for Google", async ({ page, request }) => {
  const list = await (await request.get("/data/list.json")).json();
  const today = new Date().toISOString().slice(0, 10);
  const s = list.items.find((x) => x.kind === "tv" && x.events.some((e) => e.kind === "season" && e.season && e.date >= today));
  const ev = s.events.find((e) => e.kind === "season" && e.date >= today);
  await page.goto(s.path);
  await expect(page.locator("h1")).toHaveText(`${s.title} Season ${ev.season}`);
  await expect(page).toHaveTitle(new RegExp(`Season ${ev.season} release date`));
  // Only the pages with a reason are for Google (tools/google_pages.py): the sitemap has exactly these, the rest say noindex.
  const map = [...(await (await request.get("/sitemap.xml")).text()).matchAll(/<loc>https:\/\/trackityourself\.com(.*?)<\/loc>/g)].map((m) => m[1]);
  expect(map.slice(0, 2)).toEqual(["/", "/radar"]);
  expect(map.length).toBeGreaterThan(20);
  const hidden = async (p) => (await (await request.get(p)).text()).includes('<meta name="robots" content="noindex">');
  for (const p of map.slice(0, 40)) expect(await hidden(p), p).toBe(false);
  for (const p of ["/browse", "/uk", "/genre/drama", ...list.items.map((t) => t.path)].filter((p) => !map.includes(p)).slice(0, 40)) expect(await hidden(p), p).toBe(true);
});

test("title page: the first line answers when it is out", async ({ page, request }) => {
  const { items } = await (await request.get("/data/list.json")).json();
  const today = new Date().toISOString().slice(0, 10);
  const long = (d) => new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  for (const kind of ["season", "series", "cinema", "digital"]) {
    const t = items.find((x) => x.events.length === 1 && x.events[0].kind === kind && x.events[0].date > today);
    await page.goto(t.path);
    await expect(page.locator(".answer")).toContainText(t.title);
    await expect(page.locator(".answer")).toContainText(long(t.events[0].date));
  }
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
  await page.goto("/browse");
  const row = page.locator("li.row:visible").first();
  const id = await row.getAttribute("data-id");
  await row.locator("button.star").click();
  await page.goto("/my");
  await page.click('[data-myview="list"]');   // kept: the list shows again after the load
  await page.click('a.find[href="/account"]');
  await expect(page).toHaveURL(/\/account$/);
  await page.waitForLoadState("load");   // the script listens only once it runs
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-export]")]);
  const file = info.outputPath("list.json");
  await dl.saveAs(file);
  const saved = JSON.parse(require("fs").readFileSync(file, "utf8"));
  expect(saved.app).toBe("trackityourself");
  expect(saved.ids).toContain(id);
  await page.evaluate(() => localStorage.removeItem("sic-watch"));
  await page.goto("/my", { waitUntil: "domcontentloaded" });   // not "load": that waits for every poster from TMDB and TVmaze
  await expect(page.locator(".empty")).toBeVisible();
  await page.click("[data-signinlink]");   // the empty list leads to the account page
  await expect(page).toHaveURL(/\/account$/);
  await page.waitForLoadState("load");   // the script listens only once it runs
  await page.setInputFiles("[data-import]", file);
  await expect(page.locator("[data-msg]")).toHaveText("Added 1 title to your list.");
  await page.waitForEvent("load");   // it loads itself again after an import
  await page.goto("/my", { waitUntil: "domcontentloaded" });
  await expect(page.locator(`#mine li[data-id="${id}"]`)).toBeVisible();
  await page.goto("/account", { waitUntil: "load" });
  await page.setInputFiles("[data-import]", { name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"a":1}') });
  await expect(page.locator("[data-msg]")).toHaveText("This file is not a Track It Yourself list.");
});

test("my list: My link carries the list and the choices to another browser, after a yes", async ({ browser }) => {
  const a = await browser.newContext(), pa = await a.newPage();
  await pa.addInitScript(() => {   // the copy path (a phone would open its share sheet), on every engine
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.copied = t; } } });
  });
  await pa.goto("/browse");
  const ids = await pa.locator("li.row:visible").evaluateAll((ls) => ls.slice(0, 2).map((l) => l.dataset.id));
  for (const id of ids) await pa.locator(`li.row[data-id="${id}"] button.star`).first().click();
  await pa.click('.quick [data-m="kind"][data-v="movie"]');
  await pa.evaluate(() => localStorage.setItem("sic-country", '"IE"'));
  await pa.goto("/account");
  await pa.click("[data-mylink]");
  await expect(pa.locator("[data-msg]")).toHaveText("Link copied. Open it on your other phone or computer.");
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
  expect(await pb.evaluate(() => [localStorage.getItem("sic-country"), localStorage.getItem("sic-filters")])).toEqual(['"IE"', '{"/browse":"kind=movie"}']);
  expect(sent).toEqual([]);   // the list never went to a server
  await pb.goto("/my#take=broken!");
  await expect(pb.locator("[data-take]")).toBeHidden();   // not a link of ours: nothing
  await pb.goto("/my#take=abc");
  await expect(pb.locator("[data-taketext]")).toHaveText("This link is broken. Make a new one on your other device.");
  await expect(pb.locator("[data-takeyes]")).toBeHidden();
  await b.close();
});

test("my list: the same calendar as the Calendar page: a week strip, a section per day, empty months named; months on a laptop; the list", async ({ page, request }, info) => {
  const list = await (await request.get("/data/list.json")).json();
  const today = new Date().toISOString().slice(0, 10), month = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
  // The title whose next date is the furthest away: the months before it are empty.
  const t = list.items.filter((x) => x.pic && x.events.length === 1 && x.events[0].date > today).sort((a, b) => b.events[0].date.localeCompare(a.events[0].date))[0];
  const e = t.events[0];
  await page.addInitScript((id) => localStorage.setItem("sic-watch", JSON.stringify([id])), t.id);
  await page.goto("/my", { waitUntil: "domcontentloaded" });
  const day = page.locator(`#mycal [data-day="${e.date}"]`);
  await expect(day.locator(`a[href="${t.path}"]`)).toBeVisible();
  await expect(page.locator("#mycal .mo:not(.none)")).toHaveText([month(e.date)]);
  if (e.date.slice(0, 7) !== today.slice(0, 7)) await expect(page.locator("#mycal .mo.none").first()).toHaveText(`No titles in ${month(today)}`);
  await expect(page.locator(".week .wd button")).toHaveCount(7);
  if (e.date.slice(0, 7) !== today.slice(0, 7)) {   // the arrow goes to the next week that has a title
    await page.click('.week [data-wk="1"]');
    await expect(page.locator(".week [aria-current] b")).toHaveText(String(+e.date.slice(8)));
  }
  await expect(page.locator("#mine")).toBeHidden();
  if (info.project.name === "laptop") {
    await page.click('[data-myview="month"]');
    const ev = page.locator(`#mymonth .ev[href="${t.path}"]`);
    await expect(ev).toBeVisible();
    await expect(ev.locator("xpath=..").locator(".n")).toHaveText(String(+e.date.slice(8, 10)));
    await expect(page.locator("#mymonth .d.today")).toHaveCount(1);
  } else await expect(page.locator('[data-myview="month"]')).toBeHidden();
  await page.click('[data-myview="list"]');
  await expect(page.locator(`#mine li[data-id="${t.id}"]`)).toBeVisible();
  await expect(page.locator("#mycal")).toBeHidden();
  await expect(page.locator(".week")).toBeHidden();
  await noOverflow(page);
});

test("discover: a poster says its date; the main filters are in view without the panel", async ({ page }) => {
  await page.goto("/browse");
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
  await page.goto("/browse", { waitUntil: "domcontentloaded" });
  await page.locator(`li.row[data-id="${t.id}"] button.star`).first().click();
  await expect(page.locator(`li.row[data-id="${t.id}"] button.star`).first()).toHaveAttribute("aria-pressed", "true");
  await page.goto("/account", { waitUntil: "domcontentloaded" });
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
  await page.goto("/account");
  await page.locator("footer [data-request]").click();
  const form = page.locator("dialog.piy-rep[open]");
  await expect(form).toBeVisible();
  await expect(form.locator("textarea")).toHaveValue(/Why do you need it\?[\s\S]*supporter/);
});

test("trending: the top title has its Wikipedia facts and link", async ({ page }) => {
  await page.goto("/");
  await page.locator("section.rail").first().locator("li.row a").first().click();
  await expect(page.locator(".facts")).toContainText("Wikipedia views");
  await expect(page.locator('.links a[href^="https://en.wikipedia.org/wiki/"]')).toHaveCount(1);
  await noOverflow(page);
});

test("views: posters or a list, remembered; group chips; schema.org on a title", async ({ page, request }) => {
  await page.goto("/browse?sort=date");
  await expect(page.locator(".cal")).toHaveClass(/grid/);
  await openPanel(page);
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
  await page.goto("/search?q=Avengers");   // the old search view: Browse, with the popup open
  await expect(page).toHaveURL(/\/\?q=Avengers$/);
  await expect(dlg.locator(".hits li b").first()).toContainText(/avengers/i);
  await noOverflow(page);
});

test("calendar: a section per day, opens at Today, the week strip follows and leads, the Today button", async ({ page }) => {
  await page.goto("/radar");
  await expect(page.locator('.bar a[aria-current="page"]')).toHaveText("Calendar");
  const now = page.locator(".radar section.now"), sel = page.locator(".week [aria-current]");
  await expect(now).toHaveCount(1);
  const gap = () => page.evaluate(() => Math.round(document.querySelector(".radar .now").getBoundingClientRect().top - document.querySelector(".tools").getBoundingClientRect().bottom));
  await expect.poll(async () => Math.abs(await gap())).toBeLessThan(6);   // opened at Today, right under the strip and the filters
  const today = await now.getAttribute("data-day");
  await expect(sel).toHaveAttribute("data-to", today);
  await expect(page.locator(".piy-strip")).toBeInViewport();
  const [strip, week, tools] = await Promise.all([".piy-strip", ".week", "main .tools"].map((x) => page.locator(x).evaluate((el) => el.getBoundingClientRect())));
  expect(week.top).toBeGreaterThanOrEqual(strip.bottom - 1);
  expect(Math.abs(tools.top - week.bottom)).toBeLessThanOrEqual(1);
  // one timeline: the days in order, every row on its own day
  const days = await page.locator(".radar section").evaluateAll((ss) => ss.map((x) => [x.dataset.day, [...x.querySelectorAll("li.row time")].map((t) => t.getAttribute("datetime"))]));
  expect(days.map((d) => d[0])).toEqual([...days.map((d) => d[0])].sort());
  for (const [d, ts] of days) for (const t of ts) expect(t).toBe(d);
  expect(await page.locator(".radar section.was").count()).toBeGreaterThan(10);
  // the arrow: the next week; a day: its section on top; a scroll: the strip follows
  await page.click('.week [data-wk="1"]');
  const next = await sel.getAttribute("data-to");
  expect(next > today).toBe(true);
  await page.click(".week .wd button:not([disabled]):not([aria-current])");
  const d = await sel.getAttribute("data-to");
  await expect.poll(() => page.evaluate((x) => Math.abs(Math.round(document.querySelector(`[data-day="${x}"]`).getBoundingClientRect().top - document.querySelector(".tools").getBoundingClientRect().bottom)), d)).toBeLessThan(6);
  await page.waitForTimeout(500);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(sel).toHaveAttribute("data-to", days[0][0]);
  await expect(page.locator(".totoday")).toHaveClass(/show/);
  await page.click(".totoday");
  await expect.poll(async () => Math.abs(await gap())).toBeLessThan(6);
  await page.click('.quick [data-m="kind"][data-v="movie"]');
  await expect(page).toHaveURL(/\/radar\?kind=movie$/);
  expect(await page.locator('.radar li.row[data-kind="tv"]:visible').count()).toBe(0);
  await noOverflow(page);
});

test("calendar: a month with nothing left says so; the month grid on a laptop, one tap from a day", async ({ page }, info) => {
  await page.goto("/radar?mine=1");   // an empty list: every month is empty
  await expect(page.locator(".mo").first()).toHaveText(/^No titles in /);
  await page.goto("/radar?kind=tv,movie");
  await expect(page.locator(".mo.none")).toHaveCount(0);
  if (info.project.name !== "laptop") { await expect(page.locator(".calview")).toBeHidden(); return; }
  await page.click('[data-calview="month"]');
  await expect(page.locator(".monthview .d.today")).toHaveCount(1);
  await expect(page.locator(".radar")).toBeHidden();
  const name = await page.locator(".monthview h2").textContent();
  await page.click('.monthview button[aria-label="The next month"]');
  await expect(page.locator(".monthview h2")).not.toHaveText(name);
  await page.reload();
  await expect(page.locator(".monthview .d.today")).toHaveCount(1);   // the choice is kept
  const b = page.locator(".moreday").first();
  test.skip(!(await b.count()), "no day with more than 4 titles this month");
  const d = await b.getAttribute("data-to");
  await b.click();
  await expect(page.locator(".week [aria-current]")).toHaveAttribute("data-to", d);
});

test("title page: named scores with their scales, the action bar in view, More, the date as a calendar file, the tab stays lit", async ({ page }, info) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("section.rail").first().locator("li.row a").nth(1).click();
  await expect(page.locator(".bar a[aria-current]")).toHaveText("Home");   // opened from Home
  await expect(page.locator(".sc.trend b")).toHaveText(/^\d+\/100$/);
  await expect(page.locator(".sc.trend span")).toHaveText(/^Trend, number \d+ of \d+$/);
  await expect(page.locator(".sc.rate span")).toHaveText(/^(TMDB|TVmaze) score/);
  const act = page.locator(".actbar");
  await expect(act).toBeInViewport({ ratio: 1 });
  if (info.project.name !== "laptop") {   // it stays above the tabs while the page scrolls
    await page.evaluate(() => scrollTo(0, 1500));
    const [a, n] = await Promise.all([act, page.locator(".bar nav")].map((l) => l.evaluate((el) => el.getBoundingClientRect())));
    expect(Math.abs(a.bottom - n.top)).toBeLessThanOrEqual(1);
  }
  await page.evaluate(() => scrollTo(0, 600));   // the panel covers the screen, not the top of the page (Ionic's own place)
  await page.locator("[data-openmore]").evaluate((b) => b.click());
  const more = page.locator("ion-modal .morebox");
  await expect(more).toBeInViewport({ ratio: 0.9 });
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(600);
  const [dl] = await Promise.all([page.waitForEvent("download"), more.locator("[data-ics]").click()]);
  const ics = require("fs").readFileSync(await dl.path(), "utf8");
  expect(ics).toMatch(/BEGIN:VEVENT\r\nUID:(tv|movie)-\d+-[a-z]+(-s\d+)?@trackityourself\.com/);
  const first = (await page.locator(".events time").first().getAttribute("datetime")).replace(/-/g, "");
  expect(ics).toContain(`DTSTART;VALUE=DATE:${first}`);
  await more.locator('[data-st="dropped"]').click();
  await expect(page.locator("ion-modal")).toHaveCount(0);   // a choice closes it
  await page.click("[data-openmore]");
  await expect(more.locator('[data-st="dropped"]')).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("ion-modal")).toHaveCount(0);
  await noOverflow(page);
});

test("panels: without Ionic (offline) the More panel still opens, as a plain dialog", async ({ page }) => {
  await page.route("**/ionic.js", (r) => r.abort());
  await page.goto("/movie/avengers-doomsday", { waitUntil: "domcontentloaded" });
  await page.click("[data-openmore]");
  await page.locator('dialog.appdlg[open] [data-st="seen"]').click();
  await expect(page.locator("dialog.appdlg[open]")).toHaveCount(0);
  await expect(page.locator('.actbar [data-st="seen"]')).toHaveAttribute("aria-pressed", "true");
});

test("about: no script error (the account box's code stays off other pages)", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => { if (!/Load failed|cdn-cgi\/rum/.test(e.message)) errors.push(e.message); });   // WebKit: a fetch (ours, or Cloudflare's counter on the live site) cut off by the next goto
  for (const u of ["/about", "/newsletter", "/account", "/my", "/tv/no-such-show"]) { await page.goto(u, { waitUntil: "load" }); }
  expect(errors).toEqual([]);
});

test("interest: score, rank, the 14-day line and its parts on a top title", async ({ page }) => {
  await page.goto("/");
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
  await page.goto("/browse", { waitUntil: "domcontentloaded" });   // not "load": every remote poster
  await page.locator('.browse a[href^="/genre/"]').first().click();
  await expect(page.locator("h1")).toHaveText(/^Upcoming .+ series and movies$/);
  expect(await page.locator(".cal li.row").count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".browse a[aria-current]")).toHaveCount(1);
  await expect(page.locator(".bar a[aria-current]")).toHaveText("Browse");   // a topic page is part of Browse
  const ld = await page.locator('script[type="application/ld+json"]').evaluateAll((s) => s.map((x) => JSON.parse(x.textContent)["@type"]));
  expect(ld).toContain("ItemList");
  await openPanel(page);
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
  await page.goto("/browse");   // the dev server: no question, no tag (the live site: this test's visitor said no before)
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

test("home header: the real still of tonight's #1 trend, linked to its page", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const hero = page.locator("a.tophero").first();
  await expect(hero).toBeVisible();
  const href = await hero.getAttribute("href");
  expect(href).toMatch(/^\/(movie|tv)\//);
  expect(await hero.locator("img").getAttribute("src")).toMatch(/^https:\/\/(image\.tmdb\.org|static\.tvmaze\.com)\//);
  await expect(hero.locator("strong")).not.toBeEmpty();
  await noOverflow(page);
  await hero.click();
  await expect(page).toHaveURL(new RegExp(href.replace(/[/]/g, "\\/") + "$"));
});

const CARD = /^https:\/\/media\.trackityourself\.com\/og\/[a-f0-9]{20}\.jpg$/;   // tools/media.mjs
test("brand: the site's own share card on a page without one of its own; the app's manifest and start screens", async ({ page, request }) => {
  await page.goto("/radar", { waitUntil: "domcontentloaded" });
  const og = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(og).toMatch(CARD);
  await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
  const home = await (await request.get("/")).text();
  expect(home).toContain(`og:image" content="${og}"`);   // the same one on every such page
  expect((await request.get("/img/og.jpg")).status()).toBe(200);   // the same picture, for a build without the cards
  const m = await (await request.get(await page.locator('link[rel="manifest"]').getAttribute("href"))).json();
  expect(m.display).toBe("standalone");
  for (const i of m.icons) expect((await request.get(i.src)).status()).toBe(200);
  const starts = await page.locator('link[rel="apple-touch-startup-image"]').evaluateAll((l) => l.map((x) => x.getAttribute("href")));
  expect(starts.length).toBe(7);
  for (const s of starts) expect((await request.get(s)).status()).toBe(200);
  // a title page has its own card
  await page.goto("/movie/avengers-doomsday", { waitUntil: "domcontentloaded" });
  expect(await page.locator('meta[property="og:image"]').getAttribute("content")).toMatch(CARD);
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

test("calendar: a filter tap keeps Today still; Show goes back to Today", async ({ page }) => {
  await page.goto("/radar");
  await page.waitForTimeout(500);
  const gap = () => page.evaluate(() => Math.round(document.querySelector(".radar .now").getBoundingClientRect().top - document.querySelector(".tools").getBoundingClientRect().bottom));
  const at = await gap();
  const abs = () => page.locator(".radar .now").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await openPanel(page);
  const start = await abs();
  for (const v of ["tv", "movie"]) {
    await page.locator(`#panel button[data-m="kind"][data-v="${v}"]`).click();
    expect(Math.abs((await abs()) - start)).toBeLessThanOrEqual(2);
  }
  await page.click('details[data-fold="svc"] summary');
  await page.locator('#panel [data-m="svc"][data-v="netflix"]').click();
  await expect.poll(() => page.locator("[data-done]").evaluate((b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("[data-done]") === b; })).toBe(true);
  await closePanel(page);
  await expect.poll(async () => Math.abs((await gap()) - at)).toBeLessThanOrEqual(2);
  await expect(page.locator("[data-chips]")).toBeInViewport();
  const still = await abs();
  await page.locator("[data-chips] button").first().click();
  expect(Math.abs((await abs()) - still)).toBeLessThanOrEqual(2);
});

test("discover: a quick filter tap far down the list keeps the row in view where it was", async ({ page }) => {
  await page.goto("/browse");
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
  await page.goto("/uk/streaming/netflix");
  await expect(page.locator("h1")).toHaveText("New on Netflix UK");
  await expect(page.locator(".crumbs a").nth(1)).toHaveAttribute("href", "/uk");
});

test("title page: where to watch in each country; the visitor's own country opens; only a yes is ever said", async ({ browser }) => {
  const ctx = await browser.newContext({ locale: "en-GB" });
  const page = await ctx.newPage();
  await page.goto("/browse");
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
  await page.goto("/browse");
  await expect(page.locator(".keepnote")).toHaveText("This browser keeps your filters for next time. Clear all removes them.");
  await openPanel(page);
  await page.click('#panel [data-m="kind"][data-v="movie"]');
  await closePanel(page);
  await page.goto("/radar");
  await expect(page).toHaveURL(/\/radar$/);   // another page: its own filters, none
  await page.goto("/browse");
  await expect(page).toHaveURL(/\?kind=movie$/);   // the next visit: the same filter
  await expect(page.locator('li.row[data-kind="tv"]').filter({ visible: true })).toHaveCount(0);
  await expect(page.locator('.quick [data-m="kind"][data-v="movie"]')).toHaveAttribute("aria-pressed", "true");
  await page.goto("/browse?kind=tv");   // a shared link: its filter, not the kept one
  await expect(page.locator('li.row[data-kind="movie"]').filter({ visible: true })).toHaveCount(0);
  await page.goto("/browse");
  await expect(page).toHaveURL(/\?kind=tv$/);   // the last one used is kept
  await openPanel(page);
  await page.click("#panel [data-reset]");
  await page.goto("/browse");
  await expect(page).toHaveURL(/\/browse$/);
  expect(await page.evaluate(() => localStorage.getItem("sic-filters"))).toBe("{}");
});

test("where to watch: the country opened last opens first on the next title page", async ({ page }) => {
  await page.goto("/browse");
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

test("design (mate's picks): the t and the dot as the logo, 2 posters a row on a phone, the date alone on the poster, the links at the bottom", async ({ page }, info) => {
  await page.goto("/browse");
  await expect(page.locator(".brand img")).toHaveAttribute("src", "/img/icon.svg");
  expect(await (await page.request.get("/img/icon.svg")).text()).toMatch(/<circle [^>]*fill="#ff4d00"/);   // the orange dot beside the t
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
  await page.goto("/browse", { waitUntil: "domcontentloaded" });
  await openPanel(page);
  const bg = (sel) => page.locator(sel).first().evaluate((b) => getComputedStyle(b).backgroundColor);
  expect(await bg('.seg button[aria-pressed="true"]')).toBe("rgb(242, 242, 243)");
  expect(await bg('.seg button[aria-pressed="false"]')).not.toBe("rgb(242, 242, 243)");
  const t = await page.locator(".cal a[href^='/tv/'], .cal a[href^='/movie/']").first().getAttribute("href");
  await page.goto(t, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".bar a[aria-current]")).toHaveText("Browse");
  const open = page.locator("#where details.cty[open] > summary").first();
  if (await open.count()) expect(await open.evaluate((s) => getComputedStyle(s).color)).toBe("rgb(255, 77, 0)");
});

test("a title with no poster: its wide picture, else a card with its name", async ({ page, request }) => {
  const list = await (await request.get("/data/list.json")).json();
  await page.goto("/browse", { waitUntil: "domcontentloaded" });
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

test("speed: Browse loads only the posters near the screen, not the whole list", async ({ page }) => {
  let n = 0;
  page.on("request", (r) => { if (r.resourceType() === "image" && !r.url().includes("/img/")) n++; });
  await page.goto("/browse", { waitUntil: "load" });
  await page.waitForTimeout(1500);
  expect(await page.locator("#by-trend li.row").count()).toBeGreaterThan(150);   // a long list...
  expect(n).toBeLessThan(120);   // ...but only what is near the screen (6 a row on a laptop: 88; it was every poster: 241, 6.6 MB)
});

test("addresses: Home opens the domain; the old /overview and an old filter link on / still lead there", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator('.bar a[aria-current="page"]')).toHaveText("Home");
  await expect(page.locator(".tophero").first()).toBeVisible();
  const r = await request.get("/overview", { maxRedirects: 0 });
  expect(r.status()).toBe(301);
  expect(r.headers().location).toBe("/");
  await page.goto("/?utm_source=x");   // a campaign link stays on Home
  await expect(page).toHaveURL(/\/\?utm_source=x$/);
  await page.goto("/?kind=movie&sort=date");
  await expect(page).toHaveURL(/\/browse\?sort=date&kind=movie$/);
  await expect(page.locator('.bar a[aria-current="page"]')).toHaveText("Browse");
  await page.evaluate(() => localStorage.setItem("sic-filters", JSON.stringify({ "/": "kind=tv" })));   // filters kept before the move
  await page.goto("/browse");
  await expect(page).toHaveURL(/\/browse\?kind=tv$/);
});

test("home: the 10 best trending titles change by themselves; Pause stops them; a dot shows its title", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const s = page.locator(".slides .tophero"), dot = page.locator("[data-dots] button"), now = () => page.locator("[data-dots] button").evaluateAll((d) => d.findIndex((x) => x.hasAttribute("aria-current")));
  await expect(s).toHaveCount(10);
  const nums = (await s.locator("small").allTextContents()).map((t) => +/^#(\d+) trending tonight$/.exec(t)[1]);
  expect([...nums].sort((a, b) => a - b)).toEqual(nums);
  await expect(dot).toHaveCount(10);
  await expect.poll(now, { timeout: 15000 }).toBe(1);   // it moved by itself
  await page.click("[data-pause]");
  await expect(page.locator("[data-pause]")).toHaveAttribute("aria-label", "Play");
  const at = await now();
  await page.waitForTimeout(7000);
  expect(await now()).toBe(at);
  await dot.nth(4).click();
  await expect.poll(now).toBe(4);
  await expect(s.nth(4)).toBeInViewport({ ratio: 0.9 });
  await noOverflow(page);
});

test("home: a visitor who asked for less motion sees no picture move by itself", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("[data-pause]")).toHaveAttribute("aria-label", "Play");
  await page.waitForTimeout(7000);
  await expect(page.locator("[data-dots] button").first()).toHaveAttribute("aria-current", "true");
});

test("genres: Home shows only the chosen ones, filled up from the whole calendar; a banned one is gone everywhere but on My list; Clear all", async ({ page, request }) => {
  const list = (await (await request.get("/data/list.json")).json()).items, horror = list.filter((t) => t.genres.includes("Horror"));
  const next = horror.find((t) => t.events.some((e) => e.date > new Date().toISOString().slice(0, 10)) && t.title.length > 6);
  await page.addInitScript((id) => localStorage.setItem("sic-watch", JSON.stringify([id])), next.id);
  const gens = (sel) => page.locator(sel).evaluateAll((els) => els.filter((x) => x.offsetParent).map((x) => x.dataset.gen.split(" ")));
  await page.goto("/", { waitUntil: "load" });
  await page.click("[data-opengenres]");
  const box = page.locator("[data-genres]");
  await box.locator('[data-g="like"][data-v="comedy"]').click();
  await expect.poll(async () => { const g = await gens(".overview li.row"); return g.length > 0 && g.every((x) => x.includes("comedy")); }).toBe(true);
  await expect(page.locator('[data-rail="/browse"] li.row')).toHaveCount(14);   // not only the comedies that were on the page
  expect((await gens(".tophero")).every((x) => x.includes("comedy"))).toBe(true);
  await expect(page.locator(".tophero")).toHaveCount(10);
  await box.locator('[data-g="ban"][data-v="horror"]').click();
  const look = await box.locator('[data-g="ban"][data-v="horror"]').evaluate((b) => [getComputedStyle(b).color, getComputedStyle(b).backgroundColor]);
  expect(look).toEqual(["rgb(255, 255, 255)", "rgb(179, 38, 30)"]);   // readable: white on red
  await box.locator('[data-g="ban"][data-v="comedy"]').click();   // one group at a time: it leaves the first
  await expect(box.locator('[data-g="like"][data-v="comedy"]')).toHaveAttribute("aria-pressed", "false");
  await box.locator('[data-g="ban"][data-v="comedy"]').click();
  await page.click("[data-gdone]");
  await expect(box).toBeHidden();
  await expect(page.locator("[data-gn]")).toHaveText("1");
  await expect.poll(async () => (await gens(".overview li.row, .tophero")).some((x) => x.includes("horror"))).toBe(false);
  for (const u of ["/browse", "/radar", "/this-week"]) {
    await page.goto(u, { waitUntil: "domcontentloaded" });
    await expect.poll(async () => (await gens("li.row[data-gen]")).length).toBeGreaterThan(0);
    expect((await gens("li.row[data-gen]")).some((x) => x.includes("horror"))).toBe(false);
  }
  await page.goto("/browse", { waitUntil: "load" });
  await page.click("[data-find]");
  await page.fill(".finder input", next.title);
  await page.waitForTimeout(1200);
  await expect(page.locator(`.hits a[href="${next.path}"]`)).toHaveCount(0);
  await page.goto("/genre/horror", { waitUntil: "domcontentloaded" });   // opened on purpose: its own page shows it
  await expect.poll(async () => (await gens("li.row[data-gen]")).length).toBeGreaterThan(0);
  await page.goto("/my", { waitUntil: "domcontentloaded" });
  await expect(page.locator(`#mycal a[href="${next.path}"]`).first()).toBeVisible();
  await page.goto("/", { waitUntil: "load" });
  await expect(page.locator("[data-gn]")).toHaveText("1");   // kept
  await page.click("[data-opengenres]");
  await page.click("[data-gclear]");
  await page.click("[data-gdone]");
  await expect(page.locator("[data-gn]")).toHaveText("");
  await expect.poll(async () => (await gens('[data-rail="/browse"] li.row')).length).toBe(14);
  await noOverflow(page);
});

test("genres: a broken or hostile value in the browser changes nothing", async ({ page }) => {
  const errors = []; page.on("pageerror", (e) => { if (!/Load failed|cdn-cgi\/rum/.test(e.message)) errors.push(e.message); });
  for (const v of ["{", "null", '"x"', '{"like":"x","ban":["\\"]{}body{display:none}"]}']) {
    await page.goto("/about", { waitUntil: "domcontentloaded" });
    await page.evaluate((x) => localStorage.setItem("sic-genres", x), v);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".tophero").first()).toBeVisible();
    expect(await page.locator(".overview li.row").count()).toBeGreaterThan(30);
  }
  expect(errors).toEqual([]);
});

test("filters: always one row, however many are on; the last chips scroll sideways", async ({ page }) => {
  await page.goto("/radar", { waitUntil: "load" });
  const h = () => page.locator("main .tools").evaluate((x) => x.getBoundingClientRect().height);
  const one = await h();
  await page.goto("/radar?kind=tv,movie&rel=cinema,digital,series,season&svc=netflix,hulu,peacock&gen=drama,comedy,crime,horror", { waitUntil: "load" });
  await expect(page.locator("[data-chips] button")).toHaveCount(9);
  expect(Math.abs((await h()) - one)).toBeLessThanOrEqual(1);
  const last = page.locator('.quick [data-m="mine"]');
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await noOverflow(page);
});

test("calendar: nothing of the list shows between the week strip and the filters, on a zoomed screen too", async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== "laptop", "sets its own screen");
  const c = await browser.newContext({ baseURL, viewport: { width: 1440, height: 800 }, deviceScaleFactor: 1.25, storageState: info.project.use.storageState }), page = await c.newPage(), q = await c.newPage();
  await page.goto("/radar", { waitUntil: "load" });
  await expect(page.locator(".week .wd button")).toHaveCount(7);
  const y = await page.locator("main .tools").evaluate((x) => x.getBoundingClientRect().top);
  for (let i = 0; i < 8; i++) {
    await page.evaluate((n) => scrollBy(0, n % 2 ? 37.3 : 61.7), i);
    const png = (await page.screenshot({ clip: { x: 190, y: Math.floor(y) - 3, width: 200, height: 6 } })).toString("base64");
    const max = await q.evaluate(async (u) => { const im = new Image(); im.src = "data:image/png;base64," + u; await im.decode();
      const cv = document.createElement("canvas"); cv.width = im.width; cv.height = im.height; const x = cv.getContext("2d"); x.drawImage(im, 0, 0);
      return Math.max(...x.getImageData(0, 0, im.width, im.height).data.filter((_, k) => k % 4 !== 3)); }, png);
    expect(max).toBeLessThanOrEqual(14);   // the page's own black (11, 11, 12)
  }
  await c.close();
});

test("settings: the gear opens them; genres, views and the country are set there and hold on the pages", async ({ page }, info) => {
  await page.goto("/my", { waitUntil: "load" });
  await page.click(".bar .gear");
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.locator("h1")).toHaveText("Settings");
  await page.waitForLoadState("load");
  await expect(page.locator('[data-gval="like"]')).toHaveText("All genres");
  await expect(page.locator('[data-gval="ban"]')).toHaveText("None");
  await page.click('[data-opengenres="ban"]');
  await expect(page.locator('[data-gh="ban"]')).toBeInViewport();
  await page.locator('[data-g="ban"][data-v="horror"]').click();
  await page.locator('[data-g="ban"][data-v="crime"]').click();
  await page.click("[data-gdone]");
  await expect(page.locator('[data-gval="ban"]')).toHaveText("Horror, Crime");
  await page.click('[data-set="sic-view"][data-v="list"]');
  await page.click('[data-set="sic-myview"][data-v="list"]');
  await page.selectOption("[data-setcountry]", "AU");
  if (info.project.name === "laptop") await page.click('[data-set="sic-calview"][data-v="month"]'); else await expect(page.locator('[data-set="sic-calview"]').first()).toBeHidden();
  await noOverflow(page);
  await page.reload({ waitUntil: "load" });
  await expect(page.locator("[data-setcountry]")).toHaveValue("AU");
  await expect(page.locator('[data-set="sic-view"][data-v="list"]')).toHaveAttribute("aria-pressed", "true");
  await page.goto("/browse", { waitUntil: "load" });
  await expect(page.locator(".cal")).not.toHaveClass(/grid/);
  await page.goto("/my", { waitUntil: "load" });
  await expect(page.locator('[data-myview="list"]')).toHaveAttribute("aria-pressed", "true");
  if (info.project.name === "laptop") { await page.goto("/radar", { waitUntil: "load" }); await expect(page.locator(".monthview .d.today")).toHaveCount(1); }
  await page.goto("/movie/avengers-doomsday", { waitUntil: "load" });
  await expect(page.locator('#where details.cty[data-cc="AU"]')).toHaveAttribute("open", "");
});

test("my list: the open tab is there again at the next visit; tabs and view stand in one row", async ({ page }) => {
  await page.goto("/my", { waitUntil: "load" });
  const [a, b] = await Promise.all([".mytabs", ".myview"].map((x) => page.locator(x).evaluate((el) => el.getBoundingClientRect())));
  expect(Math.abs(a.top - b.top)).toBeLessThan(8);
  await page.click('[data-mytab="seen"]');
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.goto("/my", { waitUntil: "load" });
  await expect(page.locator('[data-mytab="seen"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-listpart]")).toBeHidden();
  await page.click('[data-mytab="list"]');
  await expect(page.locator("[data-listpart]")).toBeVisible();
  await noOverflow(page);
});

test("share pictures: a title and a topic each have their own card, and it opens", async ({ request }) => {
  const og = async (u) => { const h = await (await request.get(u)).text(); return [/og:image" content="([^"]+)/.exec(h)[1], /twitter:card" content="([^"]+)/.exec(h)[1]]; };
  const { items } = await (await request.get("/data/list.json")).json();
  const seen = new Set();
  // one title in 20 may have no card (its picture is gone: media.mjs sync), then it shares the plain picture
  const titles = [];
  for (const t of items.filter((t) => t.pic).slice(0, 10)) if (CARD.test((await og(t.path))[0])) titles.push(t.path);
  expect(titles.length).toBeGreaterThan(7);
  for (const u of ["/", "/genre/horror", "/this-week", ...titles.slice(0, 3)]) {
    const [img, card] = await og(u);
    expect(img, u).toMatch(CARD); expect(card).toBe("summary_large_image"); seen.add(img);
    const r = await request.get(img);
    expect(r.status(), img).toBe(200); expect(r.headers()["content-type"]).toBe("image/jpeg");
  }
  expect(seen.size).toBe(6);
});

test("calendar: Today is the visitor's own day, not UTC's (an evening in New York)", async ({ browser, request }) => {
  const built = (await (await request.get("/data/list.json")).json()).generated.slice(0, 10);
  const c = await browser.newContext({ timezoneId: "America/New_York" }), page = await c.newPage();
  await page.clock.setFixedTime(new Date(`${new Date(Date.parse(built) + 864e5).toISOString().slice(0, 10)}T01:30:00Z`));   // 8:30 pm on the day of the build
  await page.goto("/radar");
  await expect(page.locator(".radar .now")).toHaveAttribute("data-day", built);
  await expect(page.locator(".radar .now h2")).toContainText("Today");
  await c.close();
});

test("calendar: the days keep their right names when the last build is a day old", async ({ page, request }) => {
  const built = (await (await request.get("/data/list.json")).json()).generated.slice(0, 10), next = new Date(Date.parse(built) + 864e5).toISOString().slice(0, 10);
  await page.clock.setFixedTime(new Date(next + "T10:00:00Z"));
  await page.goto("/radar", { waitUntil: "load" });
  const old = page.locator(`.radar [data-day="${built}"] h2`), now = page.locator(`.radar [data-day="${next}"] h2`);
  if (await old.count()) await expect(old).toHaveText(/^Yesterday /);
  if (await now.count()) { await expect(now).toHaveText(/^Today /); await expect(page.locator(".radar .now")).toHaveAttribute("data-day", next); }
  await expect(page.locator(".radar .now")).toHaveCount(1);
  await expect(page.locator(`.week [aria-current]`)).toHaveAttribute("data-to", await page.locator(".radar .now").getAttribute("data-day"));
});

test("our own browser: once the service says so, its page views are not sent again", async ({ page }) => {
  let hits = 0;
  await page.route("**/api/hit", (r) => { hits++; return r.fulfill({ json: { own: true } }); });
  await page.goto("/about");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("tiy-own"))).toBe("1");
  await page.goto("/browse"); await page.waitForLoadState("networkidle");
  expect(hits).toBe(1);
});

// The series people know (TVmaze) (tools/catalogue.py, worker/catalogue.js). Breaking Bad (169) ended long ago; it has no page of its own.
const OLD = "tv-169";
test("search: a series that is not in our calendar is found, with a typo too, and has a page", async ({ page, request }) => {
  const all = await (await request.get("/data/all.json")).json();
  expect(all[OLD]).toBeUndefined();   // else this test proves nothing
  await page.goto("/radar");
  await page.click("[data-find]");
  const dlg = page.locator("dialog.finder"), input = dlg.locator("input"), first = dlg.locator(".hits li b").first();
  for (const q of ["breaking bad", "braking bad", "breakingbad"]) { await input.fill(q); await expect(first).toHaveText("Breaking Bad"); }
  await input.fill("бригада"); await expect(first).toHaveText("Бригада");   // every alphabet
  await input.fill("breaking bad"); await expect(first).toHaveText("Breaking Bad");
  await expect(dlg.locator(".hits li small").first()).toHaveText("2008-2019 · AMC");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/show\/169$/);
  await expect(page.locator("h1").last()).toHaveText("Breaking Bad");
  await expect(page).toHaveTitle("Breaking Bad | Track It Yourself");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(page.locator('main a[href*="tvmaze.com/shows/169/"]').first()).toBeVisible();
  expect(await page.content()).not.toContain("{{");
  await expect(page.locator("[data-episodes] .season")).toHaveCount(5);
  await noOverflow(page);
});

test("a series that is not in our calendar: on My list, seen, and back after a reload", async ({ page }) => {
  await page.goto("/show/169");
  await page.locator(".actbar [data-watch]").click();
  await page.goto("/my");
  await expect(page.locator("#mycal .nodate .row")).toContainText("Breaking Bad");   // it ended: on the list with no date
  await page.goto("/show/169");
  await page.locator(".actbar [data-st=seen]").click();
  await expect(page.locator("[data-episodes] .prog")).toContainText("62 of 62");
  await page.goto("/my");
  await page.locator("[data-mytab=seen]").click();
  await expect(page.locator("#marked .row")).toContainText("Breaking Bad");
});

// Every film with 100 votes on TMDB. The Matrix (603) is far too old for the calendar.
test("search: an older film is found, has a page, and can be on My list and seen", async ({ page, request }) => {
  expect((await (await request.get("/data/all.json")).json())["movie-603"]).toBeUndefined();   // else this test proves nothing
  await page.goto("/radar");
  await page.click("[data-find]");
  const dlg = page.locator("dialog.finder"), input = dlg.locator("input"), first = dlg.locator(".hits li a").first();
  for (const q of ["the matrix", "the matrx"]) { await input.fill(q); await expect(first).toHaveAttribute("href", "/film/603"); }
  await expect(first.locator("small")).toHaveText("1999 · Film");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/film\/603$/);
  await expect(page.locator("h1").last()).toHaveText("The Matrix");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(page.locator("article .facts")).toContainText("English");
  await expect(page.locator('main a[href="https://www.themoviedb.org/movie/603"]')).toBeVisible();
  await expect(page.locator("[data-episodes], .actbar [data-st=watching]")).toHaveCount(0);
  expect(await page.content()).not.toContain("{{");
  await noOverflow(page);
  await page.locator(".actbar [data-watch]").click();
  await page.goto("/my");
  await expect(page.locator("#mycal .nodate .row")).toContainText("The Matrix");
  await page.goto("/film/603");
  await page.locator(".actbar [data-st=seen]").click();
  await page.goto("/my");
  await page.locator("[data-mytab=seen]").click();
  await expect(page.locator('#marked .row a[href="/film/603"]')).toContainText("The Matrix");
});

test("the catalogue: bad input, a series with its own page, and one that does not exist", async ({ request }) => {
  const get = (u) => request.get(u, { maxRedirects: 0 });
  expect((await get("/show/999999999")).status()).toBe(404);
  expect((await get("/show")).status()).toBe(404);   // the shell itself
  expect((await get("/show/169%27")).status()).toBe(404);
  const list = await (await get("/data/list.json")).json(), tv = list.items.find((t) => t.kind === "tv");
  const r = await get(`/show/${tv.id.slice(3)}`);
  expect([r.status(), r.headers().location]).toEqual([302, tv.path]);
  for (const q of ["", "a", "%22", "%25%27%20OR%201", "x".repeat(5000).slice(0, 900)]) expect((await get(`/api/find?q=${q}`)).status()).toBe(200);
  for (const u of ["/film", "/film/999999999", "/film/603x"]) expect((await get(u)).status()).toBe(404);
  const film = list.items.find((t) => t.kind === "movie"), f = await get(`/film/${film.id.slice(6)}`);
  expect([f.status(), f.headers().location]).toEqual([302, film.path]);
  const { items } = await (await get("/api/shows?ids=tv-169,movie-603,movie-999999999,x")).json();
  expect(items.map((t) => t.title).sort()).toEqual(["Breaking Bad", "The Matrix"]);
});
