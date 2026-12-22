import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { cspFromNginxConf, parseCsp, sha256Source } from "../src/utils/csp.ts";
import { MISSING_ROUTE, ROUTES } from "./routes.ts";

const SCRIPT_SRC = parseCsp(
  cspFromNginxConf(readFileSync(resolve(process.cwd(), "nginx.conf"), "utf8")),
).get("script-src");

test.describe("scripts", () => {
  test("every page ships the theme script inline and the search script, nothing else", async ({
    page,
  }) => {
    // The site's script budget: the inline theme script, allowed by its
    // hash, and the search module, a file on this origin. No bundles, no
    // framework islands, no third-party tags. An Astro `client:` directive or
    // a stray `<script>` in a component would fail here, as would a build
    // step that altered the inlined text so that its hash no longer matched
    // nginx.conf.
    for (const route of [...ROUTES, MISSING_ROUTE]) {
      await page.goto(route);

      await expect(page.locator("script:not([src])"), `${route}: inline scripts`).toHaveCount(1);
      const external = await page
        .locator("script[src]")
        .evaluateAll((scripts) =>
          scripts.map((s) => [s.getAttribute("src"), s.getAttribute("type")]),
        );
      expect(external, `${route}: external scripts`).toEqual([["/search.js", "module"]]);

      const text = await page.locator("script:not([src])").textContent();
      expect(SCRIPT_SRC, `${route}: script hash vs nginx.conf`).toContain(sha256Source(text ?? ""));
    }
  });

  test("no page triggers a Content-Security-Policy violation", async ({ page }) => {
    // Styles are external files (`inlineStylesheets: "never"`) and style-src
    // is 'self' only; any inline <style> or style attribute that crept back
    // in would be refused, and reported here.
    const violations: string[] = [];
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) {
        violations.push(message.text());
      }
    });

    for (const route of [...ROUTES, MISSING_ROUTE]) {
      await page.goto(route);
      await expect(page.locator("style, [style]"), `${route}: inline styles`).toHaveCount(0);
    }
    expect(violations).toEqual([]);
  });

  test("the site is fully usable with JavaScript disabled", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: "Download" }).click();
    await expect(page).toHaveURL(/\/download\/?$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Download");

    // The toggle cannot work without the script, so it is not shown.
    await expect(page.locator("#theme-toggle")).toBeHidden();
    // Neither can search.
    await expect(page.locator("#site-search")).toBeHidden();

    await context.close();
  });
});

test.describe("navigation", () => {
  test("the nav carries every destination, in order", async ({ page }) => {
    await page.goto("/");

    const links = page.getByRole("navigation", { name: "Main" }).getByRole("link");
    await expect(links).toHaveText([
      "Docs",
      "VT Reference",
      "Download",
      "Changelog",
      "GitHub (opens in a new tab)",
      "Discord (opens in a new tab)",
    ]);
  });

  test("every internal nav link resolves to a page", async ({ page }) => {
    await page.goto("/");
    const hrefs = await page
      .getByRole("navigation", { name: "Main" })
      .locator('a[href^="/"]')
      .evaluateAll((anchors) => anchors.map((a) => a.getAttribute("href") ?? ""));

    expect(hrefs).toHaveLength(4);
    for (const href of hrefs) {
      const response = await page.goto(href);
      expect(response?.status(), href).toBe(200);
    }
  });

  test("no page repeats an id, and every fragment link has a target", async ({ page }) => {
    // Pages are assembled from many Markdown fragments; each gets its own id
    // prefix, and fragment links inside one follow its prefix.
    for (const route of [...ROUTES, MISSING_ROUTE]) {
      await page.goto(route);
      const { duplicates, dangling } = await page.evaluate(() => {
        const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
        const repeated = ids.filter((id, index) => ids.indexOf(id) !== index);
        const missing = [...document.querySelectorAll('a[href^="#"]')]
          .map((a) => decodeURIComponent(a.getAttribute("href")?.slice(1) ?? ""))
          .filter((id) => id !== "" && document.getElementById(id) === null);
        return { duplicates: repeated, dangling: missing };
      });
      expect(duplicates, `${route}: repeated ids`).toEqual([]);
      expect(dangling, `${route}: fragment links without a target`).toEqual([]);
    }
  });

  test("every internal link on every page resolves", async ({ page, request }) => {
    // Generated pages link to each other heavily (sequences to concepts, the
    // docs index to the references); a link to a page that a missing channel
    // left out, or to a misspelt slug, fails here.
    const targets = new Set<string>();
    for (const route of [...ROUTES, MISSING_ROUTE]) {
      await page.goto(route);
      const hrefs = await page
        .locator('a[href^="/"]')
        .evaluateAll((anchors) => anchors.map((a) => a.getAttribute("href") ?? ""));
      for (const href of hrefs) {
        targets.add(href.split("#")[0] ?? href);
      }
    }

    for (const target of targets) {
      expect((await request.get(target)).status(), target).toBe(200);
    }
  });

  test("external links open in a new tab with noopener", async ({ page }) => {
    // Every page: the nav and footer links, and every link the generated
    // pages add (sources, releases, pull requests, links in freminal's
    // Markdown). Read in one pass per page, because the changelog alone has
    // hundreds.
    for (const route of [...ROUTES, MISSING_ROUTE]) {
      await page.goto(route);

      const links = await page.locator('a[href^="http"]').evaluateAll((anchors) =>
        anchors.map((a) => ({
          href: a.getAttribute("href") ?? "",
          target: a.getAttribute("target"),
          rel: a.getAttribute("rel") ?? "",
          hint: a.querySelector(".visually-hidden")?.textContent?.trim() ?? "",
          last: a.lastElementChild?.classList.contains("visually-hidden") ?? false,
        })),
      );

      expect(links.length, route).toBeGreaterThanOrEqual(3);
      for (const link of links) {
        expect(link.target, `${route}: ${link.href}`).toBe("_blank");
        expect(link.rel, `${route}: ${link.href}`).toMatch(/noopener/);
        expect(link.rel, `${route}: ${link.href}`).toMatch(/noreferrer/);
        expect(link.hint, `${route}: ${link.href}`).toBe("(opens in a new tab)");
        expect(link.last, `${route}: ${link.href}`).toBe(true);
      }
    }

    await page.goto("/");

    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: /GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/fredsystems/freminal",
    );
    await expect(nav.getByRole("link", { name: /Discord/ })).toHaveAttribute(
      "href",
      "https://discord.freminal.com",
    );
  });

  test("the current section is marked, and only one", async ({ page }) => {
    await page.goto("/docs/vt");

    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(nav.getByRole("link", { name: "VT Reference" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("the brand links home and the favicon is the freminal mark", async ({ page }) => {
    await page.goto("/download");

    await page.locator(".nav__brand").click();
    await expect(page).toHaveURL(/\/$/);

    const icon = page.locator('link[rel="icon"]');
    await expect(icon).toHaveAttribute("href", "/favicon.svg");
    const response = await page.request.get("/favicon.svg");
    expect(response.status()).toBe(200);
  });

  test("the OpenGraph image is declared at its real size", async ({ page }) => {
    // 1200x630 is what scripts/generate-og-image.sh writes and what
    // src/utils/__tests__/og-image.test.ts checks in the PNG itself.
    await page.goto("/");

    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      "https://freminal.com/og-image.png",
    );
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute(
      "content",
      "1200",
    );
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute(
      "content",
      "630",
    );
    expect((await page.request.get("/og-image.png")).status()).toBe(200);
  });

  test("an unknown route renders the styled 404", async ({ page }) => {
    const response = await page.goto(MISSING_ROUTE);

    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  test("hidden files are a styled 404, not a 403", async ({ page }) => {
    // nginx denies dot-paths and maps the 403 to the site's 404 page, so a
    // probe for /.git/config learns nothing beyond "not found".
    const response = await page.goto("/.git/config");

    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
  });

  test("the 404 page is noindex and claims no canonical URL", async ({ page }) => {
    // The 404 is served at whatever path was requested; a canonical or og:url
    // would point search engines at /404 as if it were a real page.
    await page.goto(MISSING_ROUTE);

    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
  });

  test("nightly copies of stable pages are noindex and out of the sitemap", async ({
    page,
    request,
  }) => {
    for (const route of ROUTES.filter((r) => r.startsWith("/nightly/"))) {
      await page.goto(route);
      await expect(page.locator('meta[name="robots"]'), route).toHaveAttribute(
        "content",
        "noindex",
      );
      await expect(page.locator('link[rel="canonical"]'), route).toHaveCount(0);
    }
    const sitemap = await (await request.get("/sitemap-0.xml")).text();
    expect(sitemap).toContain("https://freminal.com/docs/");
    expect(sitemap).not.toContain("/nightly/");
  });

  test("real pages are indexable with a canonical URL", async ({ page }) => {
    for (const route of ROUTES.filter((r) => !r.startsWith("/nightly/"))) {
      await page.goto(route);

      await expect(page.locator('meta[name="robots"]'), route).toHaveCount(0);
      await expect(page.locator('link[rel="canonical"]'), route).toHaveAttribute(
        "href",
        /^https:\/\/freminal\.com\//,
      );
      await expect(page.locator('meta[property="og:url"]'), route).toHaveCount(1);
    }
  });

  test("a malformed percent-escape is a 400, not a crash", async ({ request }) => {
    // nginx answers an undecodable path with 400 Bad Request; the test server
    // must do the same rather than throw and take the suite down with it.
    const response = await request.get("/%E0%A4%A");
    expect(response.status()).toBe(400);

    // And the server is still up afterwards.
    expect((await request.get("/healthz")).status()).toBe(200);
  });

  test("the skip link is the first thing a keyboard user reaches", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");

    await expect(page.locator(":focus")).toHaveText(/Skip to main content/);
  });
});

test.describe("mobile layout", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test("no page scrolls horizontally at 320px", async ({ page }) => {
    for (const route of [...ROUTES, MISSING_ROUTE]) {
      await page.goto(route);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${route} overflows horizontally at 320px`).toBeLessThanOrEqual(0);
    }
  });

  test("nav, theme and footer targets meet the 44px minimum", async ({ page }) => {
    await page.goto("/");

    const targets = page.locator(".nav__link, .nav__brand, .theme-toggle__label, .footer__link");
    expect(await targets.count()).toBe(11);

    for (const target of await targets.all()) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});
