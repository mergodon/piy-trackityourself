// Track It Yourself tests on three devices. `npm test` = the dev server (deploy/trackityourself-web.service, port 11013);
// SIC_URL=<origin> npm test = any other copy, e.g. the live site. There the cookie question shows (consent.js: only on
// trackityourself.com) and would cover the buttons: each test starts as a visitor who already said no. The account tests
// skip there (no outbox).
const { defineConfig, devices } = require("@playwright/test");
const live = process.env.SIC_URL;
module.exports = defineConfig({
  expect: { timeout: 15_000 },   // the dev box is shared: other projects can fill its processors
  testDir: "tests",
  timeout: 60_000,
  workers: 4,
  reporter: [["list"]],
  use: { baseURL: process.env.SIC_URL || "http://192.168.172.11:11013", headless: true, trace: "retain-on-failure", screenshot: "only-on-failure",
    ...(live ? { storageState: { cookies: [], origins: [{ origin: live.replace(/\/$/, ""), localStorage: [{ name: "tiy-analytics", value: "no" }] }] } } : {}) },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "iphone", use: { ...devices["iPhone 13"] } },   // WebKit: what every iPhone browser runs
    { name: "android", use: { ...devices["Pixel 7"] } },
  ],
});
