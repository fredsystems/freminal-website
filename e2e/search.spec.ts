import { expect, test } from "@playwright/test";

// Pagefind search over the built site. The suite's build runs Pagefind, and
// the test server sends the production CSP, so a policy that blocked the
// search module, its worker or its WebAssembly fails here.

test.describe("search", () => {
  test("finds a page and links to it, within the CSP", async ({ page }) => {
    const violations: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) {
        violations.push(message.text());
      }
    });
    await page.goto("/");

    const search = page.getByRole("search", { name: "Site" });
    await expect(search).toBeVisible();
    await search
      .getByRole("searchbox", { name: "Search the documentation" })
      .fill("Cursor Position");

    const result = search.getByRole("link", { name: "CUP: Cursor Position" });
    await expect(result).toBeVisible();
    await expect(result).toHaveAttribute("href", /^\/docs\/vt\/csi-cup\/?$/);
    await expect(search.getByRole("status")).toHaveText(/results?/);

    await result.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("CUP: Cursor Position");
    expect(violations).toEqual([]);
  });

  test("leaves the nightly copies out while stable exists", async ({ page }) => {
    await page.goto("/");
    const search = page.getByRole("search", { name: "Site" });
    await search.getByRole("searchbox").fill("Getting started");

    await expect(search.getByRole("link").first()).toBeVisible();
    const hrefs = await search
      .getByRole("link")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    expect(hrefs.filter((href) => href.startsWith("/nightly/"))).toEqual([]);
  });

  test("says when nothing matches, and Escape clears it", async ({ page }) => {
    await page.goto("/");
    const box = page.getByRole("searchbox", { name: "Search the documentation" });
    await box.fill("ψψψψψψ");

    const search = page.getByRole("search", { name: "Site" });
    await expect(search.getByRole("listitem")).toHaveText("No results for “ψψψψψψ”.");

    await box.press("Escape");
    await expect(box).toHaveValue("");
    await expect(search.getByRole("list")).toBeHidden();
  });

  test("shows match excerpts as text, with no inline styles", async ({ page }) => {
    await page.goto("/");
    const search = page.getByRole("search", { name: "Site" });
    await search.getByRole("searchbox").fill("raw HTML");

    await expect(search.locator(".search__excerpt").first()).toBeVisible();
    await expect(search.locator("script, [style], [onclick]")).toHaveCount(0);
  });
});
