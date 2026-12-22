// Add to home screen: the footer button on every page opens the steps for this device (the browser's own install box
// cannot show in a test browser); the manifest makes the site installable.
const { test, expect } = require("@playwright/test");

test("add to home screen: a button in the footer, the steps for this device, a manifest that installs", async ({ page, request }, info) => {
  await page.goto("/radar", { waitUntil: "domcontentloaded" });
  const b = page.locator("footer [data-install] button");
  await expect(b).toBeVisible();
  await b.click();
  const dlg = page.locator("dialog.appdlg");
  await expect(dlg).toBeVisible();
  const os = info.project.name === "iphone" ? "ios" : info.project.name === "android" ? "android" : "desktop";
  await expect(dlg.locator(`[data-os="${os}"]`)).toBeVisible();
  await expect(dlg.locator("[data-os]:visible")).toHaveCount(1);
  await dlg.locator("[data-appclose]").click();
  await expect(dlg).toBeHidden();
  const m = await (await request.get("/manifest.webmanifest")).json();
  expect(m).toMatchObject({ id: "/", display: "standalone", scope: "/" });
  expect(m.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
});

test("add to home screen: hidden when the site already runs as the app", async ({ page }) => {
  await page.emulateMedia({});
  await page.addInitScript(() => { const mm = window.matchMedia; window.matchMedia = (q) => (q === "(display-mode: standalone)" ? { matches: true, addEventListener() {}, removeEventListener() {} } : mm.call(window, q)); });
  await page.goto("/about", { waitUntil: "domcontentloaded" });
  await expect(page.locator("footer [data-install]")).toBeHidden();
});
