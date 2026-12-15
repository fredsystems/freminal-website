import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type ChannelData, loadSiteData } from "../load";
import { pageSlugs, stableCounterpart } from "../pages";

const FIXTURE = fileURLToPath(new URL("../../../../test/fixtures/site-data", import.meta.url));
const loaded = loadSiteData(FIXTURE);
if (loaded.stable === null || loaded.nightly === null) {
  throw new Error("the fixture has both channels");
}
// freminal's two channels publish the same docs pages today, so a page only
// the nightly has (a guide written since the release) is added here.
const site = {
  ...loaded,
  nightly: {
    ...loaded.nightly,
    docs: [
      ...loaded.nightly.docs,
      { slug: "nightly-only", title: "New", description: "d", order: 100, body: "" },
    ],
  },
};

describe("pageSlugs", () => {
  it("lists a channel's docs and concept pages", () => {
    const slugs = pageSlugs(site.nightly);
    expect(slugs.docs.has("install")).toBe(true);
    expect(slugs.docs.has("nightly-only")).toBe(true);
    expect(slugs.concepts.has("osc-99")).toBe(true);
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
    expect(stableCounterpart(site, "/install", hasDoc("install"))).toBe("/docs/install");
  });

  it("is the stable docs index when only the nightly has it", () => {
    expect(stableCounterpart(site, "/nightly-only", hasDoc("nightly-only"))).toBe("/docs");
  });

  it("is null without stable data", () => {
    expect(stableCounterpart({ ...site, stable: null }, "/x", () => true)).toBeNull();
  });
});
