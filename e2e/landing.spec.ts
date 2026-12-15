import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// The suite builds from the fixture bundle (see playwright.config.ts), so the
// facts the landing page takes from the data are the fixture's.
const fixture = (path: string): unknown =>
  JSON.parse(readFileSync(`test/fixtures/site-data/${path}`, "utf8"));
const stable = fixture("stable/manifest.json") as { version: string };
const nightly = fixture("nightly/manifest.json") as { tag: string };
const themes = fixture("stable/themes.json") as unknown[];

test.describe("landing page", () => {
  test("introduces freminal and leads to the download and the docs", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("freminal");
    const main = page.locator("main");
    await expect(main.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/download");
    await expect(main.getByRole("link", { name: "Read the documentation" })).toHaveAttribute(
      "href",
      "/docs",
    );
  });

  test("takes its facts from the published data", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByText(`Latest release: ${stable.version}`)).toBeVisible();
    await expect(page.getByText(`Nightly: ${nightly.tag}`)).toBeVisible();
    await expect(page.getByText(`${themes.length} built-in themes`)).toBeVisible();
  });

  test("the action buttons meet the 44px minimum", async ({ page }) => {
    await page.goto("/");

    for (const button of await page.locator("main .button").all()) {
      expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});
