// Track It Yourself tests on three devices. `npm test` = the dev server (deploy/trackityourself-web.service, port 11013);
// SIC_URL=<origin> npm test = any other copy, e.g. the live site.
const { defineConfig, devices } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests",
  timeout: 60_000,
  workers: 4,
  reporter: [["list"]],
  use: { baseURL: process.env.SIC_URL || "http://192.168.172.11:11013", headless: true, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "iphone", use: { ...devices["iPhone 13"] } },   // WebKit: what every iPhone browser runs
    { name: "android", use: { ...devices["Pixel 7"] } },
  ],
});
