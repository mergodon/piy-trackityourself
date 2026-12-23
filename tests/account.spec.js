// Statuses (Watching, Seen it, Dropped, the heart), the account (sign-in by an emailed link) and the monthly newsletter.
// The dev server runs with TEST_MAIL (.dev.vars): an email goes to the outbox table, GET /api/test/outbox reads it. The live
// site has no outbox: the tests that read an email skip there; the rest run on both (SIC_URL=https://trackityourself.com).
// The demo test on the live site needs the key: DEMO_KEY=<TIY_DEMO_KEY from td-sops>, else it skips.
const { test, expect } = require("@playwright/test");

const mail = () => `t${Date.now()}${Math.floor(Math.random() * 1e6)}@example.com`;
// The link in the last email to this address; the dev server writes the live origin into it (wrangler dev): ours instead.
const linkFor = async (request, baseURL, to) => {
  let r;
  for (let i = 0; i < 20 && !(r = await request.get(`/api/test/outbox?to=${encodeURIComponent(to)}`)).ok(); i++) await new Promise((f) => setTimeout(f, 250));
  expect(r.ok(), "the email is in the outbox").toBeTruthy();
  const { body } = await r.json();
  return body.match(/https?:\/\/\S+/)[0].replace(/^https?:\/\/[^/]+/, baseURL);
};
const get = (p, k) => p.evaluate((x) => JSON.parse(localStorage.getItem(x)), k);
const me = async (p) => (await p.request.get("/api/me")).json();
const prefs = async (p) => (await me(p)).prefs;
const signIn = async (p, request, baseURL, to) => {
  await p.goto("/account");
  await p.fill("[data-signin] input[type=email]", to);
  await p.click("[data-signin] button");
  await expect(p.locator("[data-signmsg]")).toContainText("Check your email");
  await p.goto(await linkFor(request, baseURL, to));
  await expect(p.locator("[data-acctmsg]")).toContainText("You are signed in");
};
const ids = async (request) => (await (await request.get("/data/list.json")).json()).items;

const live = !!process.env.SIC_URL;
const outbox = () => test.skip(live, "needs the dev server's outbox");
const demoKey = live ? process.env.DEMO_KEY : "dev-demo-key";

test("statuses: Seen and Dropped leave the list, Watching stays on it, the heart is apart; My list tabs", async ({ page, request }) => {
  const items = await ids(request);
  const tv = items.find((t) => t.kind === "tv"), film = items.find((t) => t.kind === "movie");
  await page.goto(tv.path);
  const g = page.locator(".actbar");
  await g.locator('[data-st="watching"]').click();
  await expect(g.locator('[data-st="watching"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".watchbtn")).toHaveAttribute("aria-pressed", "true");   // Watching is on the list
  await g.locator("[data-like]").click();
  await expect(g.locator("[data-like]")).toHaveAttribute("aria-pressed", "true");
  await page.goto(film.path);
  await expect(page.locator('.actbar [data-st="watching"]')).toHaveCount(0);   // a film has no Watching
  await page.click(".watchbtn");
  await page.locator('.actbar [data-st="seen"]').click();
  await expect(page.locator(".watchbtn")).toHaveAttribute("aria-pressed", "false");   // Seen takes it off the list
  await page.reload();
  await expect(page.locator('.actbar [data-st="seen"]')).toHaveAttribute("aria-pressed", "true");

  await page.goto("/my");
  await page.click('[data-myview="list"]');
  await expect(page.locator(`#mine li[data-id="${tv.id}"] .tag.st`)).toHaveText("Watching");
  await expect(page.locator(`#mine li[data-id="${film.id}"]`)).toHaveCount(0);
  await expect(page.locator('[data-tabn="seen"]')).toHaveText("1");
  await page.click('[data-mytab="seen"]');
  await expect(page.locator(`#marked li[data-id="${film.id}"]`)).toBeVisible();
  await page.click(`#marked [data-unmark="${film.id}"]`);
  await expect(page.locator(`#marked li[data-id="${film.id}"]`)).toHaveCount(0);
  await expect(page.locator(".markedempty")).toBeVisible();
  await page.click('[data-mytab="liked"]');
  await expect(page.locator(`#marked li[data-id="${tv.id}"]`)).toBeVisible();
  await page.click('[data-mytab="list"]');
  await expect(page.locator("#mine")).toBeVisible();
});

test("sign in by email: the list joins the account, a second device gets it, sign out empties it there, delete", async ({ browser, request, baseURL }) => {
  outbox();
  const items = await ids(request), [a, b] = items.filter((t) => t.kind === "tv");
  const to = mail();
  // Device one: a list before the sign-in.
  const one = await (await browser.newContext()).newPage();
  await one.goto(a.path);
  await one.locator('.actbar [data-st="watching"]').click();
  await expect(one.locator(".watchbtn")).toHaveAttribute("aria-pressed", "true");
  await one.goto("/account");
  await expect(one.locator("[data-out]")).toBeVisible();
  const v0 = await one.evaluate(() => JSON.parse(localStorage.getItem("sic-voter")));
  await one.fill("[data-signin] input[type=email]", to);
  await one.click("[data-signin] button");
  await expect(one.locator("[data-signmsg]")).toContainText("Check your email");
  await one.goto(await linkFor(request, baseURL, to));
  await expect(one).toHaveURL(/\/my$/);
  await expect(one.locator("[data-acctmsg]")).toContainText("You are signed in");
  await one.goto("/account");
  await expect(one.locator("[data-in] [data-email]")).toHaveText(to);
  await expect(one.locator("[data-newsme]")).not.toBeChecked();   // the box was not ticked
  const me1 = await (await one.request.get("/api/me")).json();
  expect(me1.ids).toContain(a.id);   // the list of the browser that asked joined the account
  expect(me1.voter).not.toBe(v0);   // the account's id is made by the server, never the one the browser sent

  // Someone else's link (here: one asked for in another browser) never signs in by itself: the page asks first.
  const other = await (await browser.newContext()).newPage();
  await other.goto(await linkFor(request, baseURL, to));
  await expect(other.locator("[data-confirm]")).toBeVisible();
  await expect(other.locator("[data-confirm] [data-cemail]")).toHaveText(to);
  expect((await other.request.get("/api/me")).status()).toBe(401);
  // A page of another site cannot post to a session endpoint (no JSON content type without a CORS preflight).
  expect((await other.request.post("/api/signin/confirm", { headers: { "content-type": "text/plain" }, data: "{}" })).status()).toBe(400);

  // Device two: its own list joins the account at the sign-in.
  const two = await (await browser.newContext()).newPage();
  await two.goto(b.path);
  await two.click(".watchbtn");
  await expect(two.locator(".watchbtn")).toHaveAttribute("aria-pressed", "true");
  await two.goto("/account");
  await two.fill("[data-signin] input[type=email]", to);
  await two.click("[data-signin] button");
  await expect(two.locator("[data-signmsg]")).toContainText("Check your email");
  await two.goto(await linkFor(request, baseURL, to));
  await two.click('[data-myview="list"]');
  await expect(two.locator(`#mine li[data-id="${a.id}"]`)).toBeVisible();
  await expect(two.locator(`#mine li[data-id="${a.id}"] .tag.st`)).toHaveText("Watching");
  await expect(two.locator(`#mine li[data-id="${b.id}"]`)).toBeVisible();
  // ...and device one sees device two's title at its next page view.
  await one.goto("/my");
  await one.click('[data-myview="list"]');
  await expect(one.locator(`#mine li[data-id="${b.id}"]`)).toBeVisible();

  // Sign out on two: its list is empty there, the account keeps it.
  await two.goto("/account");
  await two.click("[data-signout]");
  await expect(two.locator("[data-out]")).toBeVisible();
  await two.goto("/my");
  await expect(two.locator(".empty")).toBeVisible();
  await one.reload();
  await expect(one.locator(`#mine li[data-id="${a.id}"]`)).toBeVisible();

  // Download my data, then delete.
  await one.goto("/account");
  const [dl] = await Promise.all([one.waitForEvent("download"), one.click("[data-mydata]")]);
  const data = JSON.parse(require("fs").readFileSync(await dl.path(), "utf8"));
  expect(data.email).toBe(to);
  expect(data.ids).toEqual(expect.arrayContaining([a.id, b.id]));
  one.once("dialog", (d) => d.accept());
  await one.click("[data-delete]");
  await expect(one.locator("[data-acctmsg]")).toContainText("deleted");
  expect((await one.request.get("/api/me")).status()).toBe(401);
});

test("signed in, the genres, country, views and filters follow to another device; signing out takes them off this one", async ({ browser, request, baseURL }) => {
  outbox();
  const to = mail();
  // One: choices made before there is an account go into the new account.
  const one = await (await browser.newContext()).newPage();
  await one.goto("/account");
  await one.click('[data-set="sic-view"][data-v="list"]');
  await one.selectOption("[data-setcountry]", "AU");
  await one.click('[data-opengenres="ban"]');
  await one.locator('[data-g="ban"][data-v="horror"]').click();
  await signIn(one, request, baseURL, to);
  await expect.poll(() => prefs(one)).toEqual({ view: "list", country: "AU", genres: { like: [], ban: ["horror"] } });
  // Two: the account's choice wins, and what the account does not have comes from this browser.
  const two = await (await browser.newContext()).newPage();
  await two.goto("/account");
  await two.click('[data-set="sic-view"][data-v="grid"]');
  await two.goto("/browse");
  await two.click('.quick [data-m="kind"][data-v="movie"]');
  await signIn(two, request, baseURL, to);
  await expect.poll(() => get(two, "sic-genres")).toEqual({ like: [], ban: ["horror"] });
  expect(await get(two, "sic-view")).toBe("list");
  expect(await get(two, "sic-country")).toBe("AU");
  await expect.poll(async () => (await prefs(two)).filters).toEqual({ "/browse": "kind=movie" });
  await two.goto("/browse");
  await expect(two.locator(".cal")).not.toHaveClass(/grid/);
  // A change on one that leaves the page at once still arrives; two has it at its next page view, in the page it opens.
  await one.goto("/account");
  await expect(one.locator("[data-genkeep]").first()).toHaveText("Your genres are saved in your account.");
  await one.click('[data-set="sic-view"][data-v="grid"]');
  await one.goto("/browse");
  await expect.poll(async () => (await prefs(one)).view).toBe("grid");
  await two.reload();
  await expect(two.locator(".cal")).toHaveClass(/grid/);
  // Not valid: left out. Signed out: this browser is empty, the account keeps all.
  await one.request.post("/api/me/prefs", { data: { voter: await get(one, "sic-voter"), set: { view: "<b>", country: "XX", other: 1, constructor: {}, genres: { like: ["a b"], ban: [] } } } });
  expect(await prefs(one)).toMatchObject({ view: "grid", country: "AU", genres: { like: [], ban: ["horror"] } });
  await two.goto("/account");
  await two.click("[data-signout]");
  await expect(two.locator("[data-out]")).toBeVisible();
  expect(await get(two, "sic-genres")).toBeNull();
  expect((await prefs(one)).country).toBe("AU");
});

test("filters are kept per page in the account: an old device or a shared link does not remove another device's; the open page takes them", async ({ browser, request, baseURL }) => {
  outbox();
  const to = mail(), one = await (await browser.newContext()).newPage(), two = await (await browser.newContext()).newPage();
  await signIn(one, request, baseURL, to); await signIn(two, request, baseURL, to);
  await two.goto("/browse");
  await two.click('.quick [data-m="kind"][data-v="movie"]');
  await expect.poll(async () => (await prefs(one)).filters).toEqual({ "/browse": "kind=movie" });
  await one.goto("/radar?kind=tv");   // a link: not a choice against the account's
  await expect.poll(async () => (await prefs(one)).filters).toEqual({ "/browse": "kind=movie", "/radar": "kind=tv" });
  await one.evaluate(() => localStorage.setItem("sic-filters", "{}"));   // as before the other device's choice
  await one.goto("/browse");
  await expect(one.locator('.quick [data-m="kind"][data-v="movie"]')).toHaveAttribute("aria-pressed", "true");
  await expect(one).toHaveURL(/kind=movie/);
  await one.click('.quick [data-m="kind"][data-v="movie"]');   // off again: off on the other one too
  await expect.poll(async () => (await prefs(one)).filters["/browse"]).toBe("");
  await two.goto("/browse");
  await expect(two.locator('.quick [data-m="kind"][data-v="movie"]')).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => get(two, "sic-filters")).toEqual({ "/radar": "kind=tv" });
});

test("a tap while the account still loads is not undone; an unsent star is sent at the next page", async ({ page, request, baseURL }) => {
  outbox();
  const [a, b] = (await ids(request)).filter((t) => t.kind === "tv");
  await signIn(page, request, baseURL, mail());
  await page.click('[data-myview="list"]');
  await expect.poll(async () => (await prefs(page)).myview).toBe("list");
  // The answer was read before the tap and comes after it.
  await page.route("**/api/me", async (r) => { const old = await r.fetch(); await new Promise((f) => setTimeout(f, 2500)); await r.fulfill({ response: old }); });
  const loaded = page.waitForResponse("**/api/me");
  await page.goto(a.path);
  await page.click(".watchbtn");
  await loaded; await page.waitForTimeout(300);
  await expect(page.locator(".watchbtn")).toHaveAttribute("aria-pressed", "true");
  const again = page.waitForResponse("**/api/me");
  await page.goto("/my");
  await page.click('[data-myview="cal"]');
  await page.waitForTimeout(900);   // sent, so no longer dirty, before the old answer comes
  await again; await page.waitForTimeout(300);
  expect(await get(page, "sic-myview")).toBe("cal");
  await page.unroute("**/api/me");
  await page.route("**/api/mark", (r) => r.abort());
  await page.goto(b.path);
  await page.click(".watchbtn");
  await page.unroute("**/api/mark");
  await page.goto("/my");
  await expect.poll(async () => (await me(page)).ids.sort()).toEqual([a.id, b.id].sort());
});

test("the Calendar opens at Today when the account changes its view from month to week", async ({ page, request, baseURL }, info) => {
  outbox();
  test.skip(info.project.name !== "laptop", "the month view is for a wide screen");
  await signIn(page, request, baseURL, mail());
  await page.request.post("/api/me/prefs", { data: { voter: await get(page, "sic-voter"), set: { calview: "week" } } });
  await page.evaluate(() => localStorage.setItem("sic-calview", '"month"'));
  await page.goto("/radar");
  await expect(page.locator('[data-calview="week"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".radar .now")).toBeInViewport();
});

test("sign-in on a browser with a list: the account's Seen stays, a heart of either stays", async ({ browser, request, baseURL }) => {
  outbox();
  const to = mail(), t = (await ids(request)).find((x) => x.kind === "tv");
  const one = await (await browser.newContext()).newPage(), two = await (await browser.newContext()).newPage();
  await one.goto(t.path);
  await one.locator('.actbar [data-st="seen"]').click();
  await signIn(one, request, baseURL, to);
  await two.goto(t.path);
  await two.click(".watchbtn");
  await two.locator(".actbar [data-like]").click();
  await signIn(two, request, baseURL, to);
  expect(await me(two)).toMatchObject({ ids: [], marks: { [t.id]: "seen" }, likes: [t.id] });
});

test("another account in the same browser takes nothing of the first; a sign-out that fails keeps everything", async ({ page, request, baseURL }) => {
  outbox();
  await signIn(page, request, baseURL, mail());
  await page.goto("/account");
  await page.selectOption("[data-setcountry]", "AU");
  await expect.poll(async () => (await prefs(page)).country).toBe("AU");
  await page.route("**/api/signout", (r) => r.abort());
  await page.click("[data-signout]");
  await expect(page.locator("[data-acctmsg]")).toContainText("You are still signed in");
  expect(await get(page, "sic-country")).toBe("AU");
  // The second account signs in over the first (its emailed link), with a choice of the first still unsent.
  await page.route("**/api/me/prefs", (r) => r.abort());
  await page.selectOption("[data-setcountry]", "IE");
  const to = mail();
  await page.request.post("/api/signin", { data: { email: to, voter: "a".repeat(32) } });
  await page.unroute("**/api/me/prefs");
  await page.goto(await linkFor(request, baseURL, to));
  await expect(page.locator("[data-acctmsg]")).toContainText("You are signed in");
  expect(await get(page, "sic-account")).toBe(to);
  await page.waitForTimeout(800);
  expect((await prefs(page)).country).toBeUndefined();
  expect(await get(page, "sic-country")).toBeNull();
});

test("a loaded file: more titles than the burst brake allows all reach the account; a title seen here stays seen", async ({ page, request, baseURL }) => {
  outbox();
  const all = (await ids(request)).slice(0, 130).map((t) => t.id);
  await signIn(page, request, baseURL, mail());
  await page.goto((await ids(request))[0].path);
  await page.locator('.actbar [data-st="seen"]').click();
  await page.goto("/account");
  await page.locator("[data-import]").setInputFiles({ name: "l.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ app: "trackityourself", ids: all })) });
  await expect(page.locator("[data-msg]")).toHaveText("Added 129 titles to your list.");
  await expect.poll(async () => { const m = await me(page); return [m.ids.length, m.marks[all[0]]]; }).toEqual([129, "seen"]);
});

test("an email that does not go out: the page says so, and it does not use up the three links", async ({ page, request }) => {
  outbox();
  const to = "refused" + mail();
  for (let i = 0; i < 4; i++) expect((await request.post("/api/signin", { data: { email: to, voter: "b".repeat(32) } })).status()).toBe(502);
  await page.goto("/account");
  await page.fill("[data-signin] input[type=email]", to);
  await page.click("[data-signin] button");
  await expect(page.locator("[data-signmsg]")).toHaveText("The email was not sent. Your address is fine: try again in a minute.");
  await page.goto("/newsletter");
  await page.fill("[data-news] input[type=email]", to);
  await page.click("[data-news] button");
  await expect(page.locator("[data-nlmsg]")).toContainText("The email was not sent");
});

test("an account is optional: the note shows only with something to keep, and 'No thanks' closes it for good", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("[data-optin]")).toBeHidden();   // nothing to keep yet
  const id = await page.locator("li.row[data-id]").first().getAttribute("data-id");
  await page.evaluate((x) => localStorage.setItem("sic-watch", JSON.stringify([x])), id);
  await page.reload();
  await expect(page.locator("[data-optin]")).toContainText("You do not have to");
  await page.goto("/my");
  await expect(page.locator('[data-optin] a[href="/account"]')).toBeVisible();
  await page.click("[data-optno]");
  await expect(page.locator("[data-optin]")).toBeHidden();
  await page.goto("/");
  await expect(page.locator("[data-optin]")).toBeHidden();
});

test("a dead sign-in link says so; the newsletter box at sign-in turns it on", async ({ page, request, baseURL }) => {
  outbox();
  await page.goto("/api/signin?t=" + "0".repeat(64));
  await expect(page.locator("[data-acctmsg]")).toContainText("expired");
  const to = mail();
  await page.fill("[data-signin] input[type=email]", to);
  await page.check("[data-signin] input[name=news]");
  await page.click("[data-signin] button");
  await expect(page.locator("[data-signmsg]")).toContainText("Check your email");
  await page.goto(await linkFor(request, baseURL, to));
  await page.goto("/account");
  await expect(page.locator("[data-newsme]")).toBeChecked();
  await page.uncheck("[data-newsme]");
  await expect.poll(async () => (await (await page.request.get("/api/me")).json()).news).toBe(false);
});

test("newsletter: subscribe, confirm by the emailed link, one-click unsubscribe; the admin send is locked", async ({ page, request, baseURL }) => {
  outbox();
  const to = mail();
  await page.goto("/newsletter");
  await expect(page.locator("h1")).toHaveText("The monthly newsletter");
  await expect(page.locator("main")).toContainText("We never share or sell your email address");
  await page.fill("[data-news] input[type=email]", to);
  await page.click("[data-news] button");
  await expect(page.locator("[data-nlmsg]")).toContainText("Check your email");
  const link = await linkFor(request, baseURL, to);
  await page.goto(link);
  await expect(page).toHaveURL(/\/newsletter$/);
  await expect(page.locator("[data-nlmsg]")).toContainText("Done");
  const t = link.split("t=")[1];
  // The email's List-Unsubscribe link: a GET asks first, a POST unsubscribes.
  await page.goto(`/api/news/off?t=${t}`);
  await expect(page.locator("[data-offbox]")).toBeVisible();
  await page.click("[data-offyes]");
  await expect(page.locator("[data-nlmsg]")).toContainText("You are unsubscribed");
  expect((await request.post("/api/admin/send", { headers: { "x-admin-key": "wrong" }, data: {} })).status()).toBe(403);
});

test("demo account: the secret link signs in with a fresh list (on the list, Watching, Seen, Dropped, Liked); a wrong key is refused", async ({ page }, info) => {
  test.skip(!demoKey, "DEMO_KEY not set");
  test.skip(info.project.name !== "laptop", "one demo account: two devices at the same time change each other's list");
  expect((await page.request.get("/api/demo?k=wrong", { maxRedirects: 0 })).status()).toBe(403);
  await page.goto("/account");
  await page.selectOption("[data-setcountry]", "AU");
  for (let i = 0; i < 2; i++) {   // every visit resets it: a star added during a take is gone at the next one
    await page.goto("/api/demo?k=" + demoKey);
    await expect(page).toHaveURL(/\/my$/);
    await expect(page.locator("[data-acctmsg]")).toContainText("You are signed in");
    await expect(page.locator('[data-tabn="list"]')).toHaveText("10");
    await expect(page.locator('[data-tabn="seen"]')).toHaveText("3");
    await expect(page.locator('[data-tabn="dropped"]')).toHaveText("1");
    await expect(page.locator('[data-tabn="liked"]')).toHaveText("3");
    await page.click('[data-myview="list"]');
    await expect(page.locator("#mine .tag.st")).toHaveCount(2);   // two series as Watching
    await page.goto("/account");
    await expect(page.locator("[data-in] [data-email]")).toHaveText("demo@trackityourself.com");
    await expect(page.locator("[data-newsme]")).not.toBeChecked();   // the demo never gets a newsletter
    if (!i) { const id = (await page.request.get("/data/list.json").then((r) => r.json())).items.at(-1).id;
      await page.request.post("/api/mark", { data: { id, voter: await page.evaluate(() => JSON.parse(localStorage.getItem("sic-voter"))), status: "want" } }); }
  }
  await page.goto("/account");   // the visitor's own choices: not in the demo account, so they stay here
  await expect(page.locator("[data-genkeep]").first()).toHaveText("Your genres are saved in this browser only.");
  await page.click("[data-signout]");
  await expect(page.locator("[data-out]")).toBeVisible();
  expect(await get(page, "sic-country")).toBe("AU");
});

test("sign-in form: the newsletter box comes before the button, unticked", async ({ page }) => {
  await page.goto("/account");
  const order = await page.locator("[data-signin] > *").evaluateAll((els) => els.map((x) => x.tagName + (x.querySelector?.("[name=news]") ? ":news" : "")));
  expect(order.indexOf("LABEL:news")).toBeGreaterThan(-1);
  expect(order.indexOf("LABEL:news")).toBeLessThan(order.indexOf("BUTTON"));
  await expect(page.locator("[data-signin] [name=news]")).not.toBeChecked();
});

test("unsubscribe deletes the address: subscribing again needs a new confirmation", async ({ request, baseURL }) => {
  outbox();
  const to = mail();
  await request.post("/api/news", { data: { email: to } });
  const link = await linkFor(request, baseURL, to);
  expect((await request.get(link, { maxRedirects: 0 })).headers().location).toMatch(/news=on/);
  const t = link.split("t=")[1];
  expect((await request.post(`/api/news/off?t=${t}`, { headers: { "content-type": "application/x-www-form-urlencoded" }, data: "List-Unsubscribe=One-Click" })).ok()).toBeTruthy();
  expect((await request.get(link, { maxRedirects: 0 })).headers().location).toMatch(/news=0/);   // the old link is dead: the row is gone
});

test("the guards: no session, no data; a form from another site is refused; the admin and the test outbox are locked", async ({ request }) => {
  expect((await request.get("/api/me")).status()).toBe(401);
  expect((await request.post("/api/me/delete", { data: {} })).status()).toBe(401);
  expect((await request.post("/api/signin", { headers: { "content-type": "text/plain" }, data: '{"email":"a@example.com"}' })).status()).toBe(400);
  expect((await request.post("/api/signin", { data: { email: "not-an-email" } })).ok()).toBeFalsy();
  expect((await request.post("/api/admin/send", { headers: { "x-admin-key": "wrong" }, data: {} })).status()).toBe(403);
  if (live) expect((await request.get("/api/test/outbox?to=a@example.com")).status()).toBe(404);
});

test("newsletter page: the promise, the form, in the footer of every page", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('footer a[href="/newsletter"]')).toBeVisible();
  await page.click('footer a[href="/newsletter"]');
  await expect(page.locator("h1")).toHaveText("The monthly newsletter");
  await expect(page.locator("main")).toContainText("We never share or sell your email address");
  await expect(page.locator("[data-news] input[type=email]")).toBeVisible();
});
