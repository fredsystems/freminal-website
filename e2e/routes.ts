/**
 * One page of every kind the site builds (the suite renders the fixture
 * bundle in test/fixtures/site-data). The end-to-end and accessibility suites iterate
 * this list, so a new route is covered by adding it here.
 */
export const ROUTES = [
  "/",
  "/docs",
  "/docs/install",
  "/docs/configuration",
  "/docs/raw-html-fixture",
  "/nightly/docs",
  "/nightly/docs/install",
  "/docs/config",
  "/nightly/docs/config",
  "/docs/keybindings",
  "/docs/themes",
  "/docs/cli",
  "/docs/vt",
  "/nightly/docs/vt",
  "/docs/vt/all",
  "/docs/vt/csi-cup",
  "/docs/vt/dec-mode-2004",
  "/docs/vt/concepts/osc-99",
  "/download",
  "/download/nightly",
  "/changelog/nightly",
  "/changelog",
  "/changelog/0.13.1",
] as const;

/** A path that matches nothing, served the styled 404 page. */
export const MISSING_ROUTE = "/this-route-does-not-exist";
