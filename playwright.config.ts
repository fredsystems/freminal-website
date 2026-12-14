import { defineConfig, devices } from "@playwright/test";
import { BASE_URL } from "./e2e/server";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,

  // A committed `test.only` would silently reduce CI to a single test.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "html",

  // Spread rather than `workers: isCI ? 1 : undefined`, because
  // `exactOptionalPropertyTypes` rejects an explicitly-passed `undefined`.
  // Omitting the key entirely is also the correct behaviour: Playwright then
  // derives a worker count from the available CPUs.
  ...(process.env.CI ? { workers: 1 } : {}),

  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },

  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // Docs are read on phones too, so the mobile viewport is a first-class
    // target rather than an afterthought.
    { name: "mobile", use: { ...devices["Pixel 5"] } },
  ],

  webServer: {
    // A purpose-built foreground server rather than `astro preview`, which
    // daemonises on a developer machine but not on a CI runner. That
    // inconsistency produced a silent stale-build problem locally and a
    // fourteen-minute hang on CI. See e2e/static-server.ts for the detail.
    //
    // Because it stays in the foreground, Playwright owns its lifecycle and
    // tears it down when the run ends — nothing is left listening.
    command: "npm run build && node e2e/static-server.ts",
    url: BASE_URL,

    // Never reuse. A server already on the port would mean the build above is
    // skipped and the suite silently runs against stale output.
    reuseExistingServer: false,

    stdout: "ignore",
    stderr: "pipe",
    timeout: 180_000,
  },
});
