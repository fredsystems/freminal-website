import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type ChannelData, loadSiteData } from "../load";
import { compareVersions, parseVersion, withoutStaleNightly } from "../stale-nightly";

const FIXTURE = fileURLToPath(new URL("../../../../test/fixtures/site-data", import.meta.url));
const fixture = loadSiteData(FIXTURE);

if (fixture.stable === null || fixture.nightly === null) {
  throw new Error("the fixture has both channels");
}
const stable = fixture.stable;
const nightly = fixture.nightly;

/** `data` with its manifest's version replaced. */
function at(data: ChannelData, version: string): ChannelData {
  return { ...data, manifest: { ...data.manifest, version } };
}

describe("compareVersions", () => {
  it("orders by major, minor and patch", () => {
    expect(compareVersions("0.13.3", "0.13.4")).toBe(-1);
    expect(compareVersions("0.14.0", "0.13.9")).toBe(1);
    expect(compareVersions("1.0.0", "0.99.99")).toBe(1);
    expect(compareVersions("0.13.3", "0.13.3")).toBe(0);
  });

  it("puts a pre-release before the release it leads to", () => {
    // The v0.13.3 release: the nightly still on the last beta is older.
    expect(compareVersions("0.13.3-beta.1", "0.13.3")).toBe(-1);
    expect(compareVersions("0.13.3", "0.13.3-beta.1")).toBe(1);
    // The next morning: the bumped beta is newer than the release.
    expect(compareVersions("0.13.4-beta.1", "0.13.3")).toBe(1);
  });

  it("orders pre-release identifiers numerically, and numbers before words", () => {
    expect(compareVersions("0.13.3-beta.2", "0.13.3-beta.10")).toBe(-1);
    expect(compareVersions("0.13.3-alpha", "0.13.3-beta")).toBe(-1);
    expect(compareVersions("0.13.3-1", "0.13.3-alpha")).toBe(-1);
    expect(compareVersions("0.13.3-beta", "0.13.3-beta.1")).toBe(-1);
  });

  it("ignores build metadata", () => {
    expect(compareVersions("0.13.3+abc", "0.13.3+def")).toBe(0);
  });

  it("compares numbers past 2^53 exactly", () => {
    expect(compareVersions("0.13.3-beta.9007199254740992", "0.13.3-beta.9007199254740993")).toBe(
      -1,
    );
    expect(compareVersions("9007199254740993.0.0", "9007199254740992.0.0")).toBe(1);
  });

  it("returns null for a version that is not semver", () => {
    // Empty identifiers, leading zeroes and empty build metadata are not
    // semver, so they are not compared (and a nightly is never hidden on
    // their account).
    expect(compareVersions("0.13.3-beta..1", "0.13.3")).toBeNull();
    expect(compareVersions("0.13.03", "0.13.3")).toBeNull();
    expect(compareVersions("0.13.3-beta.01", "0.13.3")).toBeNull();
    expect(compareVersions("0.13.3+", "0.13.3")).toBeNull();
    expect(compareVersions("nightly", "0.13.3")).toBeNull();
    expect(parseVersion("0.13")).toBeNull();
  });
});

describe("withoutStaleNightly", () => {
  it("drops a nightly built before the stable release", () => {
    const site = { stable: at(stable, "0.13.3"), nightly: at(nightly, "0.13.3-beta.1") };
    expect(withoutStaleNightly(site).nightly).toBeNull();
    expect(withoutStaleNightly(site).stable).toBe(site.stable);
  });

  it("keeps a nightly newer than the stable release", () => {
    const site = { stable: at(stable, "0.13.3"), nightly: at(nightly, "0.13.4-beta.1") };
    expect(withoutStaleNightly(site)).toBe(site);
  });

  it("keeps a nightly with the stable release's own version", () => {
    const site = { stable: at(stable, "0.13.3"), nightly: at(nightly, "0.13.3") };
    expect(withoutStaleNightly(site)).toBe(site);
  });

  it("keeps the nightly when either channel is missing", () => {
    const nightlyOnly = { stable: null, nightly };
    expect(withoutStaleNightly(nightlyOnly)).toBe(nightlyOnly);
    const stableOnly = { stable, nightly: null };
    expect(withoutStaleNightly(stableOnly)).toBe(stableOnly);
  });

  it("keeps a malformed nightly rather than comparing it", () => {
    const site = { stable: at(stable, "0.13.3"), nightly: at(nightly, "0.13.3-beta..1") };
    expect(withoutStaleNightly(site)).toBe(site);
  });

  it("keeps the nightly when a version cannot be compared", () => {
    const site = { stable: at(stable, "0.13.3"), nightly: at(nightly, "not-a-version") };
    expect(withoutStaleNightly(site)).toBe(site);
  });
});
