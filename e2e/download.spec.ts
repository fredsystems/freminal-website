import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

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

const PLATFORMS = [
  "Linux (x86-64)",
  "Linux (ARM64)",
  "macOS (Apple silicon)",
  "Windows (x86-64)",
  "Other files",
];

/** The platform picker's radio group. */
function platformGroup(page: Page) {
  return page.getByRole("group", { name: "Platform" });
}

/**
 * Chooses each platform in turn and checks that its files, and only its,
 * show, until every file in `expected` has been seen.
 */
async function checkEveryFile(
  page: Page,
  expected: Array<{ name: string; sha256: string; url: string }>,
): Promise<void> {
  const choices = platformGroup(page).locator("label");
  const seen = new Set<string>();
  for (let index = 0; index < (await choices.count()); index += 1) {
    await choices.nth(index).click();
    const shown = page.locator(".platform:visible");
    await expect(shown).toHaveCount(1);
    for (const asset of expected) {
      const link = shown.getByRole("link", { name: new RegExp(`^Download ${asset.name} `) });
      if ((await link.count()) === 0) {
        continue;
      }
      await expect(link).toHaveAttribute("href", asset.url);
      await expect(shown.getByText(asset.sha256, { exact: true })).toBeVisible();
      seen.add(asset.name);
    }
  }
  expect([...seen].sort()).toEqual(expected.map((asset) => asset.name).sort());
}

test.describe("download page", () => {
  test("opens on the stable release, with a tab to the nightly", async ({ page }) => {
    await page.goto("/download");

    const tabs = page.getByRole("navigation", { name: "Release channels" });
    await expect(tabs.getByRole("link", { name: /^Stable/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(tabs.getByRole("link", { name: /^Nightly/ })).toHaveAttribute(
      "href",
      "/download/nightly",
    );
    await expect(page.getByRole("heading", { level: 2 })).toHaveText([
      `freminal ${stable.version} Stable`,
      "Installing",
      "Verifying a download",
    ]);
  });

  test("lists every platform in a fixed order, the first one chosen", async ({ page }) => {
    await page.goto("/download");

    await expect(page.locator(".platform__title")).toHaveText(PLATFORMS);
    await expect(platformGroup(page).getByRole("radio").first()).toBeChecked();
    await expect(page.locator(".platform:visible .platform__title")).toHaveText([
      PLATFORMS[0] ?? "",
    ]);
  });

  test("shows each file with its link and SHA-256 under its platform", async ({ page }) => {
    await page.goto("/download");
    await checkEveryFile(page, assets);

    await expect(page.getByRole("link", { name: /^SHA256SUMS/ })).toHaveAttribute(
      "href",
      `https://github.com/fredsystems/freminal/releases/download/${stable.tag}/SHA256SUMS`,
    );
  });

  test("lists the nightly build's files and its SHA256SUMS on its own page", async ({ page }) => {
    await page.goto("/download/nightly");

    await expect(
      page.getByRole("navigation", { name: "Release channels" }).getByRole("link", {
        name: /^Nightly/,
      }),
    ).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".platform__title")).toHaveText(PLATFORMS);
    await checkEveryFile(page, nightlyAssets);
    await expect(page.getByRole("link", { name: /^SHA256SUMS/ })).toHaveAttribute(
      "href",
      `https://github.com/fredsystems/freminal/releases/download/${nightly.tag}/SHA256SUMS`,
    );
  });

  test("switches platforms with JavaScript off", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/download");
    // The picker needs no script: choosing still switches platforms.
    await platformGroup(page).locator("label").nth(2).click();
    await expect(platformGroup(page).getByRole("radio").nth(2)).toBeChecked();
    await expect(page.locator(".platform:visible .platform__title")).toHaveText([
      PLATFORMS[2] ?? "",
    ]);
    await context.close();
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
