import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  timeout: 45_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure"
  },
  webServer: {
    command: "node tests/browser/static-server.mjs",
    url: "http://127.0.0.1:4173/admin.html",
    reuseExistingServer: !process.env.CI,
    timeout: 15_000
  }
});
