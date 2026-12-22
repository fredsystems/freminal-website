import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const stable = JSON.parse(
  readFileSync("test/fixtures/site-data/stable/changelog.json", "utf8"),
) as {
  released: Array<{ version: string; date: string; entries: unknown[] }>;
};
const nightly = JSON.parse(
  readFileSync("test/fixtures/site-data/nightly/changelog.json", "utf8"),
) as {
  unreleased: unknown[];
};

test.describe("changelog", () => {
  test("opens on the current release, with tabs to the nightly and older releases", async ({
    page,
  }) => {
    const [latest, ...older] = stable.released;
    await page.goto("/changelog");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`freminal ${latest?.version}`);
    const tabs = page.getByRole("navigation", { name: "Changelog versions" });
    await expect(tabs.getByRole("link", { name: /^Nightly/ })).toHaveAttribute(
      "href",
      "/changelog/nightly",
    );
    await expect(
      tabs.getByRole("link", { name: new RegExp(`^${latest?.version} `) }),
    ).toHaveAttribute("aria-current", "page");
    // Every older release is in the menu, newest first.
    expect(
      await tabs
        .locator("#older-releases a")
        .evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
    ).toEqual(older.map((release) => `/changelog/${release.version}`));
    await expect(page.locator(".change")).toHaveCount(latest?.entries.length ?? -1);
  });

  test("opens an older release from the menu, which closes on a click outside", async ({
    page,
  }) => {
    const older = stable.released[1];
    await page.goto("/changelog");

    const menu = page.locator("#older-releases");
    await page.getByRole("button", { name: "Older releases" }).click();
    await expect(menu).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(menu).toBeHidden();

    await page.getByRole("button", { name: "Older releases" }).click();
    await menu.getByRole("link", { name: new RegExp(`^${older?.version} `) }).click();
    await expect(page).toHaveURL(new RegExp(`/changelog/${older?.version}/?$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`freminal ${older?.version}`);
    await expect(page.locator(".change")).toHaveCount(older?.entries.length ?? -1);
  });

  test("shows the nightly's unreleased changes on their own page", async ({ page }) => {
    await page.goto("/changelog/nightly");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Unreleased");
    await expect(page.locator(".change")).toHaveCount(nightly.unreleased.length);
  });

  test("links entries to their pull requests", async ({ page }) => {
    await page.goto("/changelog/0.13.1");
    await expect(page.getByRole("link", { name: /^PR #604/ }).first()).toHaveAttribute(
      "href",
      "https://github.com/fredsystems/freminal/pull/604",
    );
  });

  test("is advertised and served as an Atom feed", async ({ page }) => {
    await page.goto("/changelog");
    await expect(
      page.locator('link[rel="alternate"][type="application/atom+xml"]'),
    ).toHaveAttribute("href", "/changelog.xml");

    const response = await page.request.get("/changelog.xml");
    expect(response.status()).toBe(200);
    const xml = await response.text();

    const parsed = await page.evaluate((source) => {
      const doc = new DOMParser().parseFromString(source, "application/xml");
      const ns = "http://www.w3.org/2005/Atom";
      return {
        error: doc.getElementsByTagName("parsererror").length,
        root: doc.documentElement.namespaceURI,
        titles: [...doc.getElementsByTagNameNS(ns, "entry")].map(
          (entry) => entry.getElementsByTagNameNS(ns, "title")[0]?.textContent,
        ),
        updated: doc.documentElement.getElementsByTagNameNS(ns, "updated")[0]?.textContent,
      };
    }, xml);

    expect(parsed.error).toBe(0);
    expect(parsed.root).toBe("http://www.w3.org/2005/Atom");
    expect(parsed.titles).toEqual(stable.released.map((release) => `freminal ${release.version}`));
    expect(parsed.updated).toBe(`${stable.released[0]?.date}T00:00:00Z`);
  });
});
