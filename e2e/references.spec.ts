import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { siteUrl } from "./server.ts";

const fixture = (path: string): unknown =>
  JSON.parse(readFileSync(`test/fixtures/site-data/${path}`, "utf8"));

test.describe("keybindings", () => {
  const bindings = fixture("stable/keybindings.json") as Array<{
    action: string;
    label: string;
    defaults: unknown[];
  }>;

  test("lists every action, in both platform forms", async ({ page }) => {
    await page.goto("/docs/keybindings");

    await expect(page.locator("tbody tr")).toHaveCount(bindings.length);
    const newTab = page.locator("tr#new_tab");
    await expect(newTab.getByRole("rowheader")).toContainText("New Tab");
    await expect(newTab.locator("td").nth(0)).toHaveText("Ctrl+Shift+T");
    await expect(newTab.locator("td").nth(1).locator('[aria-hidden="true"]')).toHaveText("⌘⇧T");
    await expect(newTab.locator("td").nth(1)).toContainText("Command Shift T");
  });

  test("marks an action with no default as unbound", async ({ page }) => {
    const unbound = bindings.find((binding) => binding.defaults.length === 0);
    await page.goto("/docs/keybindings");

    await expect(page.locator(`tr#${unbound?.action ?? "missing"} td`).first()).toHaveText(
      "Unbound",
    );
  });
});

test.describe("configuration reference", () => {
  const config = fixture("stable/config.json") as {
    sections: Array<{
      key: string;
      options: Array<{
        key: string;
        default: string | null;
        deprecated: boolean;
        values: unknown[];
      }>;
    }>;
  };

  test("has a section for every table, in file order", async ({ page }) => {
    await page.goto("/docs/config");

    await expect(page.locator("main section > h2")).toHaveText(
      config.sections.map((section) => `[${section.key}]`),
    );
    await expect(page.locator("article.option")).toHaveCount(
      config.sections.reduce((n, section) => n + section.options.length, 0),
    );
  });

  test("shows an option's default, values and deprecation", async ({ page }) => {
    await page.goto("/docs/config");

    const shape = page.locator("#cursor-shape").locator("xpath=..");
    await expect(shape).toContainText('Default: shape = "block"');
    await expect(shape.locator("dt")).toHaveText(["block", "underline", "bar"]);

    await expect(page.locator("#font-family").locator("xpath=..")).toContainText("Default: unset");

    const deprecated = config.sections
      .flatMap((section) => section.options.map((option) => ({ section: section.key, option })))
      .find(({ option }) => option.deprecated);
    await expect(
      page.locator(`#${deprecated?.section}-${deprecated?.option.key}`).locator("xpath=.."),
    ).toContainText("Deprecated");
  });

  test("links to the keybindings reference in the same channel", async ({ page }) => {
    await page.goto("/docs/config");
    await expect(
      page.locator("#keybindings").locator("xpath=..").getByRole("link"),
    ).toHaveAttribute("href", "/docs/keybindings/");

    await page.goto("/nightly/docs/config");
    await expect(
      page.locator("#keybindings").locator("xpath=..").getByRole("link"),
    ).toHaveAttribute("href", "/nightly/docs/keybindings/");
  });
});

test.describe("themes", () => {
  const themes = fixture("stable/themes.json") as Array<{
    slug: string;
    name: string;
    default: boolean;
    background: string;
    ansi: string[];
  }>;

  test("draws every theme from its palette, with no inline styles", async ({ page }) => {
    await page.goto("/docs/themes");

    await expect(page.locator("main h2")).toHaveCount(themes.length);
    for (const theme of themes) {
      const preview = page.locator(`#${theme.slug} svg`);
      await expect(preview).toHaveAccessibleName(`A terminal in the ${theme.name} theme`);
      await expect(preview.locator("rect").first()).toHaveAttribute("fill", theme.background);
      for (const colour of theme.ansi) {
        await expect(preview.locator(`rect[fill="${colour}"]`).first()).toBeAttached();
      }
    }
    await expect(page.locator("main [style]")).toHaveCount(0);
  });

  test("marks the default theme", async ({ page }) => {
    const theme = themes.find((t) => t.default);
    await page.goto("/docs/themes");

    await expect(page.locator(`#${theme?.slug} h2`)).toContainText("Default");
  });
});

test.describe("command line", () => {
  const cli = fixture("stable/cli.json") as { args: unknown[] };

  test("lists every argument with its signature", async ({ page }) => {
    await page.goto("/docs/cli");

    await expect(page.locator("main pre")).toHaveText("freminal [OPTIONS] [COMMAND]...");
    await expect(page.locator(".arg")).toHaveCount(cli.args.length);
    await expect(page.locator("#arg-shell")).toHaveText("--shell <SHELL>");
    await expect(page.locator("#arg-e")).toHaveText("-e <COMMAND>");
    await expect(page.locator("#arg-write-logs-to-file").locator("xpath=..")).toContainText(
      "Accepts: true, false",
    );
  });
});

test.describe("configuration reference provenance", () => {
  test("is not shown for schema_version 1 data, which does not carry it", async ({ page }) => {
    for (const route of ["/docs/config", "/nightly/docs/config"]) {
      await page.goto(route);
      await expect(page.locator("article.option").first()).toBeVisible();
      await expect(page.locator(".option__provenance, .section__home-manager"), route).toHaveCount(
        0,
      );
      await expect(page.locator("main"), route).not.toContainText("Config file only");
    }
  });

  test.describe("with a schema_version 2 nightly", () => {
    test.use({ baseURL: siteUrl("schema-v2") });

    const config = JSON.parse(
      readFileSync("test/fixtures/site-data-v2/nightly/config.json", "utf8"),
    ) as { sections: Array<{ key: string; home_manager: string | null; options: unknown[] }> };

    const option = (page: Page, anchor: string): Locator =>
      page.locator("article.option", { has: page.locator(`#${anchor}`) });

    test("shows every option's release, Settings places and Home Manager path", async ({
      page,
    }) => {
      await page.goto("/nightly/docs/config");

      await expect(page.locator(".option__provenance")).toHaveCount(
        config.sections.reduce((n, section) => n + section.options.length, 0),
      );
      await expect(page.locator(".section__home-manager code")).toHaveText(
        config.sections.flatMap((section) =>
          section.home_manager === null ? [] : [section.home_manager],
        ),
      );

      // Two places in the Settings window, one without a group.
      // The text includes each step's visually hidden comma (see below).
      const bell = option(page, "bell-on_command_finished");
      await expect(bell.locator(".option__provenance li")).toHaveText([
        "Since 0.9.0",
        "Settings, › Bell",
        "Settings, › Notifications, › Bell",
        "Home Manager: programs.freminal.settings.bell.on_command_finished",
      ]);
      // The separators are drawn, not read out; a screen reader hears a
      // comma between the steps instead, and the comma is not drawn.
      await expect(bell.locator('.option__provenance [aria-hidden="true"]')).toHaveText([
        "›",
        "›",
        "›",
      ]);
      const commas = bell.locator(".option__provenance .visually-hidden");
      await expect(commas).toHaveText([",", ",", ","]);
      await expect(commas.first()).toHaveCSS("position", "absolute");

      // No Settings control and no Home Manager path.
      await expect(
        option(page, "logging-write_to_file").locator(".option__provenance li"),
      ).toHaveText(["Since 0.1.0", "Config file only"]);

      // Every since in this bundle has been released.
      await expect(page.locator("main")).not.toContainText("unreleased");
    });

    test("leaves the version 1 stable page beside it unchanged", async ({ page }) => {
      await page.goto("/docs/config");
      await expect(page.locator("article.option").first()).toBeVisible();
      await expect(page.locator(".option__provenance, .section__home-manager")).toHaveCount(0);
    });

    test("shows the same with JavaScript off", async ({ browser }) => {
      const context = await browser.newContext({
        baseURL: siteUrl("schema-v2"),
        javaScriptEnabled: false,
      });
      const page = await context.newPage();
      await page.goto("/nightly/docs/config");
      await expect(option(page, "font-family").locator(".option__provenance li")).toHaveText([
        "Since 0.1.0",
        "Settings, › Font",
        "Home Manager: programs.freminal.settings.font.family",
      ]);
      await context.close();
    });

    test("does not scroll horizontally at 320px", async ({ page }) => {
      // The Home Manager paths are long unbroken words.
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto("/nightly/docs/config");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });

    for (const theme of ["dark", "light"] as const) {
      test(`passes axe in the ${theme} theme`, async ({ page }) => {
        await page.addInitScript((choice) => localStorage.setItem("freminal-theme", choice), theme);
        for (const route of ["/nightly/docs/config", "/docs/config"]) {
          await page.goto(route);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          const results = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
            .analyze();
          expect(results.violations.map((v) => `${route} ${v.id}: ${v.help}`)).toEqual([]);
        }
      });
    }
  });
});
