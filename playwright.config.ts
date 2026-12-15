import { defineConfig, devices } from "@playwright/test";
import { BASE_URL } from "./e2e/server";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,

  // A committed `test.only` would silently reduce CI to a single test.
  forbidOnly: !!process.env.CI,
  // No retries, anywhere. A test that passes on a second attempt is a flaky
  // test, and a flaky test is a broken one: a retry would hide it.
  retries: 0,

  // On CI, annotations in the run plus the HTML report that the workflow
  // uploads as an artifact (with the traces of any failure).
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "html",

  // Spread rather than `workers: isCI ? 1 : undefined`, because
  // `exactOptionalPropertyTypes` rejects an explicitly-passed `undefined`.
  // Omitting the key entirely is also the correct behaviour: Playwright then
  // derives a worker count from the available CPUs.
  ...(process.env.CI ? { workers: 1 } : {}),

  use: {
    baseURL: BASE_URL,
    // Without retries, "on-first-retry" would never record anything; keep the
    // trace of every failed test instead.
    trace: "retain-on-failure",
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
    command: "npm run build && node e2e/build-variants.ts && node e2e/static-server.ts",
    url: BASE_URL,

    // The suite renders the fixture bundle, not `freminal-data/`, which is
    // empty until the first data sync and later changes with every release.
    // The fixture is real `cargo xtask site-data` output; see
    // agent-docs/TESTING.md. Playwright adds this to the inherited
    // environment rather than replacing it.
    env: { FREMINAL_DATA_DIR: "test/fixtures/site-data" },

    // Never reuse. A server already on the port would mean the build above is
    // skipped and the suite silently runs against stale output.
    reuseExistingServer: false,

    stdout: "ignore",
    stderr: "pipe",
    timeout: 180_000,
  },
});
