import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadSiteData } from "../load";
import { pageSlugs, stableCounterpart } from "../pages";

const FIXTURE = fileURLToPath(new URL("../../../../test/fixtures/site-data", import.meta.url));
const site = loadSiteData(FIXTURE);

describe("pageSlugs", () => {
  it("lists a channel's docs and concept pages", () => {
    const slugs = site.nightly === null ? null : pageSlugs(site.nightly);
    expect(slugs?.docs.has("nightly-only")).toBe(true);
    expect(slugs?.concepts.has("osc-99")).toBe(true);
  });
});

describe("stableCounterpart", () => {
  it("is the same page when stable has it", () => {
    expect(stableCounterpart(site, "/getting-started", () => true)).toBe("/docs/getting-started");
  });

  it("is the stable docs index when stable lacks it", () => {
    expect(stableCounterpart(site, "/nightly-only", () => false)).toBe("/docs");
  });

  it("is null without stable data", () => {
    expect(stableCounterpart({ ...site, stable: null }, "/x", () => true)).toBeNull();
  });
});
