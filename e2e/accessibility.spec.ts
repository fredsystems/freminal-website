import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { MISSING_ROUTE, ROUTES } from "./routes.ts";

// Every page, audited against WCAG 2.1 A and AA in both themes. The theme is
// chosen the way a reader chooses it, through the stored toggle value, so the
// audit sees exactly what the inline script and the CSS produce.

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

for (const theme of ["dark", "light"] as const) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem("freminal-theme", choice), theme);
    });

    for (const route of [...ROUTES, MISSING_ROUTE]) {
      test(`${route} has no accessibility violations`, async ({ page }) => {
        await page.goto(route);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

        const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

        // Rule ids rather than the raw node dump, which is unreadable in CI.
        expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      });
    }
  });
}
