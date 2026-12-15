import { readdirSync, readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

// The docs pages render freminal's published docs/ pages from the fixture,
// plus one hand-written page with raw HTML, which freminal's own pages can
// never contain (see agent-docs/TESTING.md).

const DOCS = "test/fixtures/site-data/stable/docs";

/** The fixture's pages, as the docs index lists them: by `order`, then slug. */
const pages = readdirSync(DOCS)
  .map((name) => {
    const text = readFileSync(`${DOCS}/${name}`, "utf8");
    return {
      slug: name.replace(/\.md$/, ""),
      title: /^title: "?(.*?)"?$/m.exec(text)?.[1] ?? "",
      order: Number(/^order: (\d+)$/m.exec(text)?.[1]),
    };
  })
  .sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));

test.describe("docs index", () => {
  test("lists the guides in their order", async ({ page }) => {
    await page.goto("/docs");

    const guides = page.locator("section", { has: page.getByRole("heading", { name: "Guides" }) });
    await expect(guides.getByRole("link")).toHaveText(pages.map((p) => p.title));
    await expect(guides.getByRole("link").first()).toHaveAttribute("href", "/docs/install");
  });

  test("the nightly index links to nightly pages, under a banner", async ({ page }) => {
    await page.goto("/nightly/docs");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nightly documentation");
    await expect(page.getByRole("complementary", { name: "Nightly documentation" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Installing freminal" })).toHaveAttribute(
      "href",
      "/nightly/docs/install",
    );
  });
});

test.describe("a docs page", () => {
  test("renders its front matter and its Markdown", async ({ page }) => {
    await page.goto("/docs/configuration");

    await expect(page).toHaveTitle("Configuration — freminal");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Configuration");
    await expect(page.getByRole("region", { name: "Table" }).first()).toBeVisible();
    await expect(page.locator(".prose h2").first()).toHaveAttribute("id", /^[a-z0-9-]+$/);
  });

  test("shows raw HTML as text and never runs it", async ({ page }) => {
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    await page.goto("/docs/raw-html-fixture");

    await expect(
      page.getByText('<script>alert("fixture")</script>', { exact: false }),
    ).toBeVisible();
    await expect(page.locator("main b")).toHaveCount(0);
    await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });

  test("links to other pages of the same channel, at their sections", async ({ page }) => {
    await page.goto("/docs/install");
    const link = page.locator('main .prose a[href^="/docs/shell-integration#"]').first();
    await expect(link).toHaveAttribute("href", "/docs/shell-integration#keep-terminfo-under-sudo");
    await link.click();
    await expect(page.locator("#keep-terminfo-under-sudo")).toBeVisible();

    await page.goto("/nightly/docs/install");
    await expect(
      page.locator(
        'main .prose a[href="/nightly/docs/shell-integration#keep-terminfo-under-sudo"]',
      ),
    ).toHaveCount(1);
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
    await page.goto("/docs/configuration");

    const block = page.locator('pre[data-language="toml"]').first();
    await expect(block).toBeVisible();
    await expect(page.locator("pre [style]")).toHaveCount(0);

    const dark = await tokenColour(page, "dark");
    const light = await tokenColour(page, "light");
    expect(dark).not.toBe(light);
  });
});

test.describe("nightly pages", () => {
  test("link back to the stable version of the same page", async ({ page }) => {
    await page.goto("/nightly/docs/install");

    const banner = page.getByRole("complementary", { name: "Nightly documentation" });
    await expect(banner.getByRole("link")).toHaveAttribute("href", "/docs/install");
    await expect(page).toHaveTitle("Installing freminal (nightly) — freminal");
  });

  // A nightly page with no stable counterpart links to the stable docs index;
  // freminal's two channels publish the same pages today, so that case is
  // pinned by the unit tests of stableCounterpart (pages.test.ts).
});
