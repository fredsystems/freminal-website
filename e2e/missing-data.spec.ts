import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { siteUrl } from "./server.ts";

// The site built with channels missing (see SITES in e2e/server.ts): only a
// nightly bundle, as before the first stable release, and no data at all, as
// before the first sync. Both must build, show a sensible state on every
// page the navigation links to, and pass axe.

const SECTION_PAGES = ["/", "/docs", "/docs/vt", "/download", "/changelog"] as const;
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

for (const variant of ["nightly-only", "empty"] as const) {
  test.describe(`built with ${variant} data`, () => {
    test.use({ baseURL: siteUrl(variant) });

    for (const theme of ["dark", "light"] as const) {
      test(`the section pages pass axe in the ${theme} theme`, async ({ page }) => {
        await page.addInitScript((choice) => localStorage.setItem("freminal-theme", choice), theme);
        for (const route of SECTION_PAGES) {
          const response = await page.goto(route);
          expect(response?.status(), route).toBe(200);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
          expect(results.violations.map((v) => `${route} ${v.id}: ${v.help}`)).toEqual([]);
        }
      });
    }

    test("omits the stable pages and the update feed", async ({ request }) => {
      for (const path of ["/docs/config", "/docs/vt/csi-cup", "/v1/latest.json"]) {
        expect((await request.get(path)).status(), path).toBe(404);
      }
    });

    test("every internal link on the section pages resolves", async ({ page, request }) => {
      for (const route of SECTION_PAGES) {
        await page.goto(route);
        const hrefs = await page
          .locator('a[href^="/"]')
          .evaluateAll((anchors) => anchors.map((a) => a.getAttribute("href") ?? ""));
        for (const href of hrefs) {
          expect(
            (await request.get(href.split("#")[0] ?? href)).status(),
            `${route} → ${href}`,
          ).toBe(200);
        }
      }
    });
  });
}

test.describe("built with nightly data only", () => {
  test.use({ baseURL: siteUrl("nightly-only") });

  test("points the stable section pages at the nightly ones", async ({ page }) => {
    await page.goto("/docs");
    await expect(page.locator("main")).toContainText(
      "No stable release has published its documentation yet.",
    );
    await expect(
      page.getByRole("link", { name: "Read the nightly documentation" }),
    ).toHaveAttribute("href", "/nightly/docs");

    await page.goto("/docs/vt");
    await expect(page.getByRole("link", { name: "Read the nightly VT Reference" })).toHaveAttribute(
      "href",
      "/nightly/docs/vt",
    );
  });

  test("lists only the nightly downloads", async ({ page }) => {
    await page.goto("/download");
    const tabs = page.getByRole("navigation", { name: "Release channels" });
    await expect(tabs.getByRole("link")).toHaveCount(1);
    await expect(tabs.getByRole("link", { name: /^Nightly/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.locator("#nightly h2")).toContainText("Nightly");
    // This build's nightly has no assets.json (see e2e/server.ts).
    await expect(page.locator("main")).toContainText("files are not listed here");
    await expect(page.getByRole("link", { name: "installation guide" })).toHaveAttribute(
      "href",
      "/nightly/docs/install/#install-with-nix",
    );
  });

  test("builds the nightly pages, indexed, with no stable page to link back to", async ({
    page,
  }) => {
    await page.goto("/nightly/docs/config");
    await expect(page.getByRole("complementary", { name: "Nightly documentation" })).toContainText(
      "No stable release has published its documentation yet.",
    );
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  });

  test("takes the released versions for the changelog and its feed from the nightly", async ({
    request,
  }) => {
    expect((await request.get("/changelog.xml")).status()).toBe(200);
  });
});

test.describe("built with no data", () => {
  test.use({ baseURL: siteUrl("empty") });

  test("says the documentation arrives with the first data sync", async ({ page }) => {
    for (const route of ["/docs", "/docs/vt", "/download", "/changelog"]) {
      await page.goto(route);
      await expect(page.getByRole("note"), route).toContainText(
        "The documentation arrives with the first data sync.",
      );
    }
  });

  test("builds no channel pages and no feeds", async ({ request }) => {
    for (const path of ["/nightly/docs", "/changelog.xml", "/v1/latest.json"]) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
  });

  test("still introduces freminal on the landing page", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("freminal");
    await expect(page.getByText("Built-in themes")).toBeVisible();
  });
});
