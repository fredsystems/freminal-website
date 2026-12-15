import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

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
