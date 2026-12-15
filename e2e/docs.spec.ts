import { expect, type Page, test } from "@playwright/test";

// The docs pages render the fixture's hand-written docs/ pages, which carry a
// code block, a table, links between pages and raw HTML.

test.describe("docs index", () => {
  test("lists the guides in their order", async ({ page }) => {
    await page.goto("/docs");

    const guides = page.locator("section", { has: page.getByRole("heading", { name: "Guides" }) });
    await expect(guides.getByRole("link")).toHaveText([
      "Installing freminal",
      "Getting started",
      "Configuration guide",
    ]);
    await expect(guides.getByRole("link").nth(1)).toHaveAttribute("href", "/docs/getting-started");
  });

  test("the nightly index links to nightly pages, under a banner", async ({ page }) => {
    await page.goto("/nightly/docs");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nightly documentation");
    await expect(page.getByRole("complementary", { name: "Nightly documentation" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Nightly only" })).toHaveAttribute(
      "href",
      "/nightly/docs/nightly-only",
    );
  });
});

test.describe("a docs page", () => {
  test("renders its front matter and its Markdown", async ({ page }) => {
    await page.goto("/docs/getting-started");

    await expect(page).toHaveTitle("Getting started — freminal");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Getting started");
    await expect(page.getByRole("heading", { level: 2, name: "Configuration" })).toHaveAttribute(
      "id",
      "configuration",
    );
    await expect(page.getByRole("region", { name: "Table" })).toBeVisible();
  });

  test("shows raw HTML as text and never runs it", async ({ page }) => {
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    await page.goto("/docs/getting-started");

    await expect(
      page.getByText('<script>alert("fixture")</script>', { exact: false }),
    ).toBeVisible();
    await expect(page.locator("main b")).toHaveCount(0);
    await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });

  test("links to other pages of the same channel", async ({ page }) => {
    await page.goto("/docs/getting-started");
    await page.getByRole("link", { name: "configuration guide" }).click();
    await expect(page).toHaveURL(/\/docs\/configuration-guide#fonts$/);

    await page.goto("/nightly/docs/getting-started");
    await expect(
      page.locator("main").getByRole("link", { name: "configuration guide" }),
    ).toHaveAttribute("href", "/nightly/docs/configuration-guide#fonts");
  });
});

/** The computed colour of the first highlighted token of a given class. */
async function tokenColour(page: Page, theme: "dark" | "light"): Promise<string> {
  await page.evaluate(
    (choice) => document.documentElement.setAttribute("data-theme", choice),
    theme,
  );
  return page
    .locator('pre[data-language="toml"] [class*="hl-"]')
    .first()
    .evaluate((el) => getComputedStyle(el).color);
}

test.describe("highlighted code", () => {
  test("is coloured by the theme, with no inline styles", async ({ page }) => {
    await page.goto("/docs/getting-started");

    const block = page.locator('pre[data-language="toml"]');
    await expect(block).toBeVisible();
    await expect(block.locator("[style]")).toHaveCount(0);

    const dark = await tokenColour(page, "dark");
    const light = await tokenColour(page, "light");
    expect(dark).not.toBe(light);
  });
});

test.describe("nightly pages", () => {
  test("link back to the stable version of the same page", async ({ page }) => {
    await page.goto("/nightly/docs/getting-started");

    const banner = page.getByRole("complementary", { name: "Nightly documentation" });
    await expect(banner.getByRole("link")).toHaveAttribute("href", "/docs/getting-started");
    await expect(page).toHaveTitle("Getting started (nightly) — freminal");
  });

  test("without a stable version link to the stable docs index", async ({ page }) => {
    await page.goto("/nightly/docs/nightly-only");

    const banner = page.getByRole("complementary", { name: "Nightly documentation" });
    await expect(banner.getByRole("link")).toHaveAttribute("href", "/docs");
  });
});
