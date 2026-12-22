/**
 * The addresses the Playwright suite talks to.
 *
 * Shared between `playwright.config.ts`, `e2e/static-server.ts` and
 * `e2e/build-variants.ts`, so the ports and build directories cannot drift
 * between the servers that are started and the tests pointed at them.
 */
export const PORT = 4321;

export const BASE_URL = `http://localhost:${PORT}`;

/**
 * The builds the suite serves. `dist` is the full fixture bundle; two others
 * are built from data with channels missing, to pin what the site shows
 * before the first stable bundle and before any data at all, and one from
 * data in both bundle schema versions. `dataDir` is
 * the `FREMINAL_DATA_DIR` each is built with (relative to the project root).
 */
export const SITES = [
  { name: "full", dir: "dist", dataDir: "test/fixtures/site-data", offset: 0 },
  {
    name: "nightly-only",
    dir: "dist-nightly-only",
    // The full fixture's nightly channel, file by file through symlinks,
    // without its assets.json: a bundle built without a file list.
    dataDir: "test/fixtures/site-data-nightly-only",
    offset: 1,
  },
  {
    name: "empty",
    dir: "dist-empty",
    // Deliberately absent: the state before the first data sync.
    dataDir: "test/fixtures/no-site-data",
    offset: 2,
  },
  {
    name: "schema-v2",
    dir: "dist-schema-v2",
    // A real schema_version 2 nightly beside the v1 stable fixture (a
    // symlink): both formats on one site, as between the first v2 nightly
    // and the first v2 release.
    dataDir: "test/fixtures/site-data-v2",
    offset: 3,
  },
] as const;

/** The base URL of one of the builds above. */
export function siteUrl(name: (typeof SITES)[number]["name"]): string {
  const site = SITES.find((candidate) => candidate.name === name);
  return `http://localhost:${PORT + (site?.offset ?? 0)}`;
}
