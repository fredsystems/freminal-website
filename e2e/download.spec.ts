import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const fixture = (path: string): unknown =>
  JSON.parse(readFileSync(`test/fixtures/site-data/${path}`, "utf8"));
const stable = fixture("stable/manifest.json") as { version: string; tag: string };
const nightly = fixture("nightly/manifest.json") as { tag: string };
const nightlyAssets = fixture("nightly/assets.json") as Array<{
  name: string;
  sha256: string;
  url: string;
}>;
const assets = fixture("stable/assets.json") as Array<{
  name: string;
  sha256: string;
  url: string;
}>;

test.describe("download page", () => {
  test("lists stable, then nightly", async ({ page }) => {
    await page.goto("/download");

    await expect(page.getByRole("heading", { level: 2 })).toHaveText([
      "Stable release",
      "Nightly build",
      "Installing",
      "Verifying a download",
    ]);
  });

  test("lists every platform of the stable release in a fixed order", async ({ page }) => {
    await page.goto("/download");

    await expect(page.locator("#stable h3")).toHaveText([
      "Linux (x86-64)",
      "Linux (ARM64)",
      "macOS (Apple silicon)",
      "Windows (x86-64)",
      "Other files",
    ]);
  });

  test("shows each file with its link and SHA-256", async ({ page }) => {
    await page.goto("/download");

    const stableSection = page.locator("#stable");
    for (const asset of assets) {
      const link = stableSection.getByRole("link", { name: new RegExp(`^${asset.name} `) });
      await expect(link).toHaveAttribute("href", asset.url);
      await expect(stableSection.getByText(asset.sha256, { exact: true })).toBeVisible();
    }

    await expect(stableSection.getByRole("link", { name: /^SHA256SUMS/ })).toHaveAttribute(
      "href",
      `https://github.com/fredsystems/freminal/releases/download/${stable.tag}/SHA256SUMS`,
    );
    await expect(stableSection.getByText(stable.version, { exact: true })).toBeVisible();
  });

  test("lists the nightly build's files and its SHA256SUMS", async ({ page }) => {
    await page.goto("/download");

    const section = page.locator("#nightly");
    await expect(section.locator("h3")).toHaveText([
      "Linux (x86-64)",
      "Linux (ARM64)",
      "macOS (Apple silicon)",
      "Windows (x86-64)",
      "Other files",
    ]);
    for (const asset of nightlyAssets) {
      await expect(
        section.getByRole("link", { name: new RegExp(`^${asset.name} `) }),
      ).toHaveAttribute("href", asset.url);
      await expect(section.getByText(asset.sha256, { exact: true })).toBeVisible();
    }
    await expect(section.getByRole("link", { name: /^SHA256SUMS/ })).toHaveAttribute(
      "href",
      `https://github.com/fredsystems/freminal/releases/download/${nightly.tag}/SHA256SUMS`,
    );
  });

  test("sends readers to the install guide for commands", async ({ page }) => {
    await page.goto("/download");

    await expect(page.getByRole("link", { name: "installation guide" })).toHaveAttribute(
      "href",
      "/docs/install/#install-with-nix",
    );
    // The one command written here is about the downloaded files. Exact text:
    // whitespace inside <pre> is shown and copied.
    const blocks = page.locator("main pre");
    await expect(blocks).toHaveCount(1);
    expect(await blocks.first().textContent()).toBe(
      "sha256sum --check --ignore-missing SHA256SUMS",
    );

    await page.getByRole("link", { name: "installation guide" }).click();
    await expect(page.locator("#install-with-nix")).toBeVisible();
  });
});
