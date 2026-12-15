import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type ChannelData, loadSiteData } from "../load";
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
  // The predicate looks the page up in the channel it is given, as the docs
  // page does, so passing the nightly data instead of the stable data would
  // send "nightly-only" to a stable page that does not exist.
  const hasDoc =
    (slug: string) =>
    (stable: ChannelData): boolean =>
      stable.docs.some((doc) => doc.slug === slug);

  it("is the same page when stable has it", () => {
    expect(stableCounterpart(site, "/getting-started", hasDoc("getting-started"))).toBe(
      "/docs/getting-started",
    );
  });

  it("is the stable docs index when only the nightly has it", () => {
    expect(site.nightly?.docs.some((doc) => doc.slug === "nightly-only")).toBe(true);
    expect(stableCounterpart(site, "/nightly-only", hasDoc("nightly-only"))).toBe("/docs");
  });

  it("is null without stable data", () => {
    expect(stableCounterpart({ ...site, stable: null }, "/x", () => true)).toBeNull();
  });
});
