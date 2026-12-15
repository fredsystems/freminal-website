/**
 * One page of every kind the site builds (the suite renders the fixture
 * bundle in test/fixtures/site-data). The end-to-end and accessibility suites iterate
 * this list, so a new route is covered by adding it here.
 */
export const ROUTES = [
  "/",
  "/docs",
  "/docs/getting-started",
  "/nightly/docs",
  "/nightly/docs/getting-started",
  "/docs/config",
  "/nightly/docs/config",
  "/docs/keybindings",
  "/docs/themes",
  "/docs/cli",
  "/docs/vt",
  "/download",
  "/changelog",
] as const;

/** A path that matches nothing, served the styled 404 page. */
export const MISSING_ROUTE = "/this-route-does-not-exist";
