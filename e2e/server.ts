/**
 * The address the Playwright suite talks to.
 *
 * Shared between `playwright.config.ts` and `e2e/static-server.ts`, so the
 * port cannot drift between the server that is started and the server the
 * tests are pointed at.
 */
export const PORT = 4321;

export const BASE_URL = `http://localhost:${PORT}`;
