import { expect, type Page, test } from "@playwright/test";

// The theme toggle and the inline script behind it. The test server sends the
// production Content-Security-Policy (see e2e/static-server.ts), so these
// tests also fail if the script's hash in nginx.conf is stale: the browser
// blocks the script and the toggle never appears.

const KEY = "freminal-theme";

/** The flavour the page's CSS actually resolved to, from `--flavor-name`. */
async function flavor(page: Page): Promise<string> {
  return page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--flavor-name").trim(),
  );
}

async function choose(page: Page, label: "Auto" | "Dark" | "Light"): Promise<void> {
  // A click, not `check()`: it lands on the transparent input that covers the
  // visible label, which is what a pointer user hits.
  await page
    .getByRole("group", { name: "Colour theme" })
    .getByRole("radio", { name: label })
    .click();
}

test.describe("with JavaScript", () => {
  test("the toggle appears, with Auto selected when nothing is stored", async ({ page }) => {
    await page.goto("/");

    const toggle = page.getByRole("group", { name: "Colour theme" });
    await expect(toggle).toBeVisible();
    await expect(toggle.getByRole("radio", { name: "Auto" })).toBeChecked();
    expect(await page.locator("html").getAttribute("data-theme")).toBeNull();
  });

  test("choosing a theme applies it and remembers it across a reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");

    await choose(page, "Light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await flavor(page)).toBe('"latte"');
    expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe("light");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
    expect(await flavor(page)).toBe('"latte"');

    await choose(page, "Dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await flavor(page)).toBe('"mocha"');
  });

  test("going back to Auto clears the choice and follows the system", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");

    await choose(page, "Dark");
    expect(await flavor(page)).toBe('"mocha"');

    await choose(page, "Auto");
    expect(await page.locator("html").getAttribute("data-theme")).toBeNull();
    expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBeNull();
    expect(await flavor(page)).toBe('"latte"');
  });

  test("a stored choice is applied before the body is parsed", async ({ page }) => {
    // Records the theme at the moment <body> enters the DOM, which is before
    // anything can paint. A script that waited for DOMContentLoaded would
    // record nothing here and flash the system theme first.
    await page.addInitScript((key) => {
      localStorage.setItem(key, "light");
      new MutationObserver((records, observer) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeName === "BODY") {
              (window as unknown as { themeAtBody: string | null }).themeAtBody =
                document.documentElement.getAttribute("data-theme");
              observer.disconnect();
            }
          }
        }
      }).observe(document, { childList: true, subtree: true });
    }, KEY);

    await page.goto("/");

    const themeAtBody = await page.evaluate(
      () => (window as unknown as { themeAtBody: string | null }).themeAtBody,
    );
    expect(themeAtBody).toBe("light");
  });

  test("a junk stored value is treated as Auto", async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, "purple"), KEY);
    await page.goto("/");

    await expect(page.getByRole("radio", { name: "Auto" })).toBeChecked();
    expect(await page.locator("html").getAttribute("data-theme")).toBeNull();
  });
});

test.describe("without JavaScript", () => {
  test("the toggle stays hidden and the system preference decides", async ({ browser }) => {
    for (const colorScheme of ["dark", "light"] as const) {
      const context = await browser.newContext({ javaScriptEnabled: false, colorScheme });
      const page = await context.newPage();

      await page.goto("/");
      await expect(page.locator("#theme-toggle")).toBeHidden();

      // The flavour is read in a JS-enabled evaluation context; Playwright's
      // evaluate works even when page scripts are disabled.
      expect(await flavor(page)).toBe(colorScheme === "dark" ? '"mocha"' : '"latte"');

      await context.close();
    }
  });
});
