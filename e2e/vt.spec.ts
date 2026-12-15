import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const sequences = JSON.parse(
  readFileSync("test/fixtures/site-data/stable/vt/sequences.json", "utf8"),
) as Array<{ id: string; status: string; gap: { planned: string | null } | null }>;

test.describe("VT overview", () => {
  test("totals every status and links into the table and the concepts", async ({ page }) => {
    await page.goto("/docs/vt");

    const done = sequences.filter((s) => s.status === "done").length;
    await expect(page.locator(".totals")).toContainText(`${done} supported`);
    await expect(page.getByRole("link", { name: "The full reference table" })).toHaveAttribute(
      "href",
      "/docs/vt/all",
    );
    await expect(
      page.getByRole("link", { name: "Desktop notifications (OSC 99)" }),
    ).toHaveAttribute("href", "/docs/vt/concepts/osc-99");
  });
});

test.describe("VT table", () => {
  test("lists every entry, linked to its page", async ({ page }) => {
    await page.goto("/docs/vt/all");

    await expect(page.locator("tbody tr")).toHaveCount(sequences.length);
    await expect(page.getByRole("link", { name: "CUP Cursor Position" })).toHaveAttribute(
      "href",
      "/docs/vt/csi-cup",
    );
  });

  test("shows the status and the importance of a gap", async ({ page }) => {
    await page.goto("/docs/vt/all");

    const row = page.getByRole("row", { name: /DECCARA/ });
    await expect(row).toContainText("Not supported");
    await expect(row).toContainText("Medium");
  });
});

test.describe("a sequence page", () => {
  test("shows the syntax, the status and links to its sources", async ({ page }) => {
    await page.goto("/docs/vt/csi-cup");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("CUP: Cursor Position");
    await expect(page.locator(".facts")).toContainText("CSI Pl ; Pc H");
    await expect(page.locator(".facts")).toContainText("Supported");

    const sources = page.locator("section", {
      has: page.getByRole("heading", { name: "Defined in" }),
    });
    await expect(sources.getByRole("link").first()).toHaveAttribute(
      "href",
      "https://ecma-international.org/publications-and-standards/standards/ecma-48/",
    );
    await expect(sources).toContainText("§8.3.21");
  });

  test("shows a planned gap", async ({ page }) => {
    await page.goto("/docs/vt/csi-deccara");
    const deccara = sequences.find((s) => s.id === "csi-deccara");
    await expect(page.locator(".facts")).toContainText(
      `Importance: Medium, planned for ${deccara?.gap?.planned}`,
    );
  });

  test("highlights its example and links its concepts", async ({ page }) => {
    await page.goto("/docs/vt/csi-cbt");
    await expect(page.locator('pre[data-language="sh"]')).toContainText('printf "\\e[2Z"');

    await page.goto("/docs/vt/apc-kitty-graphics");
    await expect(page.getByRole("link", { name: "DCS and APC string limits" })).toHaveAttribute(
      "href",
      "/docs/vt/concepts/dcs-apc-limits",
    );
  });
});

test.describe("a concept page", () => {
  test("renders its Markdown and lists the entries that link to it", async ({ page }) => {
    await page.goto("/docs/vt/concepts/osc-99");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Desktop notifications (OSC 99)",
    );
    await expect(page.locator("main")).toContainText("Entries that link here");
  });

  test("resolves its links to other concept pages, in its channel", async ({ page }) => {
    await page.goto("/nightly/docs/vt/concepts/osc-parsing");

    const internal = page.locator('main .prose a[href^="/"]');
    expect(await internal.count()).toBeGreaterThan(0);
    for (const link of await internal.all()) {
      await expect(link).toHaveAttribute("href", /^\/nightly\/docs\/vt\/concepts\//);
    }
  });
});
