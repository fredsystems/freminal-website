import { describe, expect, it } from "vitest";
import { siteLinkResolver } from "../links";

const pages = {
  docs: new Set(["install", "configuration"]),
  concepts: new Set(["osc-99", "osc-parsing"]),
};

describe("siteLinkResolver", () => {
  it("maps a docs page's link to another docs page", () => {
    const resolve = siteLinkResolver("/docs", "docs", pages);
    expect(resolve("configuration.md")).toBe("/docs/configuration");
    expect(resolve("./install.md#nix")).toBe("/docs/install#nix");
  });

  it("maps a docs page's link into the concept pages", () => {
    const resolve = siteLinkResolver("/nightly/docs", "docs", pages);
    expect(resolve("vt/concepts/osc-99.md")).toBe("/nightly/docs/vt/concepts/osc-99");
  });

  it("maps a concept page's links to its siblings and back to the docs", () => {
    const resolve = siteLinkResolver("/docs", "concepts", pages);
    expect(resolve("osc-parsing.md")).toBe("/docs/vt/concepts/osc-parsing");
    expect(resolve("../../install.md")).toBe("/docs/install");
  });

  it("maps a VT description's links to the concept pages", () => {
    const resolve = siteLinkResolver("/docs", "sequences", pages);
    expect(resolve("../concepts/osc-99.md#limits")).toBe("/docs/vt/concepts/osc-99#limits");
  });

  it("refuses a link to a page the channel does not have", () => {
    const resolve = siteLinkResolver("/docs", "docs", pages);
    expect(resolve("layouts.md")).toBeNull();
    expect(resolve("vt/concepts/missing.md")).toBeNull();
  });

  it("keeps a channel's site paths in that channel", () => {
    expect(siteLinkResolver("/docs", "docs", pages)("/docs/keybindings/")).toBe(
      "/docs/keybindings/",
    );
    expect(siteLinkResolver("/nightly/docs", "docs", pages)("/docs/keybindings/")).toBe(
      "/nightly/docs/keybindings/",
    );
    expect(siteLinkResolver("/nightly/docs", "docs", pages)("/docs")).toBe("/nightly/docs");
    expect(siteLinkResolver("/nightly/docs", "docs", pages)("/download")).toBe("/download");
    expect(siteLinkResolver("/nightly/docs", "docs", pages)("/docsearch")).toBe("/docsearch");
  });

  it("refuses a link outside the bundle's pages", () => {
    const resolve = siteLinkResolver("/docs", "docs", pages);
    expect(resolve("../config_example.toml")).toBeNull();
    expect(resolve("../README.md")).toBeNull();
    expect(resolve("//example.org/x.md")).toBeNull();
    expect(resolve("http://[bad")).toBeNull();
  });
});
