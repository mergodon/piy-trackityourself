// The PoC's promises: the calendar lists both kinds, the filters work, a star survives a reload and is counted,
// every page credits its sources and carries the Prompt It Yourself promotion, and nothing overflows a phone.
const { test, expect } = require("@playwright/test");

const noOverflow = async (page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("calendar: both kinds, filters, promotion, credits", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("Upcoming series and film release dates");
  const tv = page.locator('li.row[data-kind="tv"]'), film = page.locator('li.row[data-kind="movie"]');
  expect(await tv.count()).toBeGreaterThan(30);
  expect(await film.count()).toBeGreaterThan(30);
  const shown = (l) => l.filter({ visible: true }).count();
  await expect(page.locator("#panel")).toBeHidden();   // the filters stay closed until a click
  await page.click(".filterbtn");
  await page.click('[data-filter="tv"]');
  await expect(page.locator(".filterbtn")).toContainText("Series");
  await expect.poll(() => shown(film)).toBe(0);
  expect(await shown(tv)).toBeGreaterThan(30);
  await page.click('[data-filter="all"]');
  expect(await shown(film)).toBeGreaterThan(30);
  // "Just out": the first five, then all of them after "Show all"
  const past = page.locator("section.past li.row");
  expect(await shown(past)).toBe(5);
  await page.click("[data-showall]");
  expect(await shown(past)).toBe(await past.count());
  await expect(page.locator(".piy-strip a[data-piy-promo]")).toHaveAttribute("href", /utm_source=seeitcoming/);
  await expect(page.locator("li.promo a[data-piy-promo]")).toHaveCount(1);
  await expect(page.locator("footer")).toContainText("TVmaze");
  await expect(page.locator("footer")).toContainText("TMDB");
  await expect(page.locator("footer")).toContainText("JustWatch");
  await expect(page.locator(".cd").first()).not.toBeEmpty();   // the countdown is drawn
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
  await page.click('[data-filter="mine"]');
  await expect(page.locator(`li.row[data-id="${id}"]`).first()).toBeVisible();
  await expect(page.locator('li.row[data-kind="movie"]:visible')).toHaveCount(await page.locator(`li.row[data-id="${id}"]`).count());
  await page.goto("/my");
  await expect(page.locator(`#mine li[data-id="${id}"]`)).toBeVisible();
  await page.click(`#mine li[data-id="${id}"] a`);
  await expect(page.locator(".watchbtn")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`[data-count="${id}"]`)).toHaveText(/1 person watches this|\d+ people watch this/);
  await page.click(".watchbtn");
  await expect(page.locator(".watchbtn")).toHaveAttribute("aria-pressed", "false");
  await page.goto("/my");
  await expect(page.locator(".empty")).toBeVisible();
});

test("title pages: a series and a film, with dates and credits", async ({ page, request }) => {
  const list = await (await request.get("/data/list.json")).json();
  for (const kind of ["tv", "movie"]) {
    const t = list.items.find((x) => x.kind === kind);
    await page.goto(t.path);
    await expect(page.locator("h1")).toHaveText(t.title);
    await expect(page.locator(".events li").first()).toContainText(t.events[0].label);
    await expect(page.locator('.links a[href*="tvmaze.com"], .links a[href*="themoviedb.org"]')).toHaveCount(1);   // the source credit
    await noOverflow(page);
  }
});

test("about: TMDB logo and notice, privacy", async ({ page }) => {
  await page.goto("/about");
  await expect(page.locator("img.tmdb")).toBeVisible();
  await expect(page.locator("#sources ~ p").first()).toContainText("not endorsed, certified, or otherwise approved by TMDB");
  await expect(page.locator("#privacy")).toBeVisible();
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
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-export]")]);
  const file = info.outputPath("list.json");
  await dl.saveAs(file);
  const saved = JSON.parse(require("fs").readFileSync(file, "utf8"));
  expect(saved.app).toBe("seeitcoming");
  expect(saved.ids).toContain(id);
  await page.evaluate(() => localStorage.removeItem("sic-watch"));
  await page.reload();
  await expect(page.locator(".empty")).toBeVisible();
  await page.setInputFiles("[data-import]", file);
  await expect(page.locator("[data-msg]")).toHaveText("Added 1 title to your list.");
  await expect(page.locator(`#mine li[data-id="${id}"]`)).toBeVisible();
  await page.setInputFiles("[data-import]", { name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"a":1}') });
  await expect(page.locator("[data-msg]")).toHaveText("This file is not a Track It Yourself list.");
});

test("request a feature: the shared form opens with the three questions", async ({ page }) => {
  await page.goto("/my");
  await page.locator("section.keep [data-request]").click();
  const form = page.locator("dialog.piy-rep[open]");
  await expect(form).toBeVisible();
  await expect(form.locator("textarea")).toHaveValue(/Why do you need it\?[\s\S]*supporter/);
});

test("trending: the row on the calendar, and news on a top title", async ({ page }) => {
  await page.goto("/");
  const cards = page.locator(".trend .cards li");
  expect(await cards.count()).toBeGreaterThanOrEqual(5);
  await cards.first().locator("a").click();
  await expect(page.locator(".facts")).toContainText("Wikipedia views");
  await expect(page.locator('.links a[href^="https://en.wikipedia.org/wiki/"]')).toHaveCount(1);
  await noOverflow(page);
});

test("views: posters or a list, remembered; group chips; schema.org on a title", async ({ page, request }) => {
  await page.goto("/");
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
  await expect(page.locator(".crumbs a").first()).toHaveAttribute("href", "/");
});

test("search: filters as you type, says when nothing matches, works from ?q=", async ({ page }) => {
  await page.goto("/");
  const shown = () => page.locator("li.row").filter({ visible: true }).count();
  const all = await shown();
  await page.fill("#search", "avengers");
  await expect.poll(shown).toBeGreaterThanOrEqual(1);
  expect(await shown()).toBeLessThan(all);
  for (const t of await page.locator("li.row:visible .t").allTextContents()) expect(t.toLowerCase()).toContain("avengers");
  await expect(page.locator("li.promo")).toBeHidden();   // no promotion inside search results
  await page.fill("#search", "zzqx no such title");
  await expect(page.locator(".nohit")).toBeVisible();
  await page.fill("#search", "");
  await expect.poll(shown).toBe(all);
  await page.goto("/?q=Avengers");
  await expect(page.locator("#search")).toHaveValue("Avengers");
  await expect(page.locator("li.row:visible").first()).toContainText(/avengers/i);
  await page.click(".bar a.find");
  await expect(page.locator("#search")).toBeFocused();
  await noOverflow(page);
});

test("interest: score, rank, the 14-day graph and its parts on a top title", async ({ page }) => {
  await page.goto("/");
  await page.locator(".trend .cards li a").first().click();
  const box = page.locator("section.interest");
  await expect(box.locator(".score b")).toHaveText(/^\d{1,3}$/);
  await expect(box.locator(".score")).toContainText(/#1 of \d+ titles/);
  await expect(box.locator(".chart rect")).toHaveCount(14);
  await expect(box.locator(".chart figcaption")).toContainText("Wikipedia views in the last 7 days");
  await box.locator("summary").click();
  await expect(box.locator(".parts li")).toHaveCount(5);
  await noOverflow(page);
});

test("topic pages: linked from the calendar, titles grouped, links to the others", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".quick a")).not.toHaveCount(0);
  await page.locator('.browse a[href^="/genre/"]').first().click();
  await expect(page.locator("h1")).toHaveText(/^Upcoming .+ series and movies$/);
  expect(await page.locator(".cal li.row").count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator(".browse a[aria-current]")).toHaveCount(1);
  const ld = await page.locator('script[type="application/ld+json"]').evaluateAll((s) => s.map((x) => JSON.parse(x.textContent)["@type"]));
  expect(ld).toContain("ItemList");
  await page.click(".filterbtn");
  await page.click('[data-view="list"]');
  await expect(page.locator(".cal")).not.toHaveClass(/grid/);
  await noOverflow(page);
  await page.goto("/most-anticipated");
  await expect(page.locator("ol.list li.row")).not.toHaveCount(0);
  await page.locator("ol.list li.row a").first().click();
  await expect(page.locator(".more-pages a")).not.toHaveCount(0);   // a title links back to its topic pages
});
