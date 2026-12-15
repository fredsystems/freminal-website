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
  test("shows Unreleased from the nightly, then every release newest first", async ({ page }) => {
    await page.goto("/changelog");

    await expect(page.locator("main section.release > h2")).toHaveText([
      "Unreleased",
      ...stable.released.map((release) => release.version),
    ]);
    const unreleased = page.locator("section.release").first();
    await expect(unreleased.locator(".entry")).toHaveCount(nightly.unreleased.length);
  });

  test("links each release to its own page", async ({ page }) => {
    const [latest] = stable.released;
    await page.goto("/changelog");
    await page.getByRole("link", { name: latest?.version ?? "", exact: true }).click();

    await expect(page).toHaveURL(new RegExp(`/changelog/${latest?.version}/?$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`freminal ${latest?.version}`);
    await expect(page.locator(".entry")).toHaveCount(latest?.entries.length ?? -1);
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
