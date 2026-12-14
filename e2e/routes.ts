/**
 * Every page the site builds. The end-to-end and accessibility suites iterate
 * this list, so a new route is covered by adding it here.
 */
export const ROUTES = ["/", "/docs", "/docs/vt", "/download", "/changelog"] as const;

/** A path that matches nothing, served the styled 404 page. */
export const MISSING_ROUTE = "/this-route-does-not-exist";
