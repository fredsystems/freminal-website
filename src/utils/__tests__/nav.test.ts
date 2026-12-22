import { describe, expect, it } from "vitest";
import { currentNavHref, isExternal, NAV_ITEMS } from "../nav";

describe("NAV_ITEMS", () => {
  it("lists the six destinations in order", () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual([
      "Docs",
      "VT Reference",
      "Download",
      "Changelog",
      "GitHub",
      "Discord",
    ]);
  });

  it("points GitHub and Discord at their canonical addresses", () => {
    const hrefs = new Map(NAV_ITEMS.map((item) => [item.label, item.href]));
    expect(hrefs.get("GitHub")).toBe("https://github.com/fredsystems/freminal");
    expect(hrefs.get("Discord")).toBe("https://discord.freminal.com");
  });
});

describe("isExternal", () => {
  it("is true for http and https URLs only", () => {
    expect(isExternal("https://github.com/fredsystems/freminal")).toBe(true);
    expect(isExternal("HTTP://example.com")).toBe(true);
    expect(isExternal("/docs")).toBe(false);
    expect(isExternal("#main")).toBe(false);
    expect(isExternal("mailto:someone@example.com")).toBe(false);
  });
});

describe("currentNavHref", () => {
  it("matches an item's own page, with or without a trailing slash", () => {
    expect(currentNavHref("/download")).toBe("/download");
    expect(currentNavHref("/download/")).toBe("/download");
  });

  it("matches pages below an item", () => {
    expect(currentNavHref("/docs/install")).toBe("/docs");
    expect(currentNavHref("/changelog/0.13.2")).toBe("/changelog");
  });

  it("prefers the longest match, so the VT reference is not also Docs", () => {
    expect(currentNavHref("/docs/vt")).toBe("/docs/vt");
    expect(currentNavHref("/docs/vt/cup/")).toBe("/docs/vt");
  });

  it("only matches on a path-segment boundary", () => {
    expect(currentNavHref("/docsearch")).toBeUndefined();
    expect(currentNavHref("/downloads")).toBeUndefined();
  });

  it("maps nightly pages to their stable item", () => {
    expect(currentNavHref("/nightly/docs/install")).toBe("/docs");
    expect(currentNavHref("/nightly/docs/vt/sgr")).toBe("/docs/vt");
    expect(currentNavHref("/nightlyish")).toBeUndefined();
  });

  it("matches nothing on the home page or the 404", () => {
    expect(currentNavHref("/")).toBeUndefined();
    expect(currentNavHref("/404")).toBeUndefined();
  });

  it("never marks an external item", () => {
    const items = [{ label: "Out", href: "https://example.com" }];
    expect(currentNavHref("/", items)).toBeUndefined();
  });
});
