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
