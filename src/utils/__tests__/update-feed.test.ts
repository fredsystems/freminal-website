import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadSiteData } from "../site-data/load";
import { latestRelease, latestReleaseSchema, UpdateFeedError } from "../update-feed";

const FIXTURE = fileURLToPath(new URL("../../../test/fixtures/site-data", import.meta.url));
const site = loadSiteData(FIXTURE);
const stable = site.stable;
if (stable === null || site.nightly === null) {
  throw new Error("the fixture has both channels");
}

describe("latestRelease", () => {
  const feed = latestRelease(stable, "https://freminal.com");

  it("matches the update check's response format", () => {
    expect(latestReleaseSchema.parse(feed)).toEqual(feed);
  });

  it("describes the stable release, with its files and SHA256SUMS", () => {
    expect(feed.version).toBe(stable.manifest.version);
    expect(feed.tag).toBe(stable.manifest.tag);
    expect(feed.download_url).toBe(
      `https://github.com/fredsystems/freminal/releases/tag/${stable.manifest.tag}`,
    );
    expect(feed.sha256sums_url).toBe(
      `https://github.com/fredsystems/freminal/releases/download/${stable.manifest.tag}/SHA256SUMS`,
    );
    expect(feed.assets).toEqual(stable.assets);
    expect(Object.keys(feed.assets[0] ?? {})).toEqual(["name", "url", "size", "sha256"]);
  });

  it("dates the release by its commit, in UTC", () => {
    // The fixture's commit date is 2026-12-14T19:09:25-07:00.
    expect(feed.published_at).toBe("2026-12-15T02:09:25Z");
  });

  it("links the notes to the GitHub release when the changelog has no page for it", () => {
    // 0.13.2-beta.2 is a pre-release, not in the fixture's changelog.
    expect(feed.release_notes_url).toBe(feed.download_url);
  });

  it("links the notes to the site's changelog page when there is one", () => {
    const released = {
      ...stable,
      manifest: { ...stable.manifest, version: "0.13.1", tag: "v0.13.1" },
    };
    expect(latestRelease(released, "https://freminal.com").release_notes_url).toBe(
      "https://freminal.com/changelog/0.13.1",
    );
  });

  it("refuses data it cannot build a truthful feed from", () => {
    expect(() => latestRelease(site.nightly as typeof stable, "https://x")).toThrow(
      UpdateFeedError,
    );
    expect(() => latestRelease({ ...stable, assets: null }, "https://x")).toThrow(
      /no assets\.json/,
    );
    expect(() =>
      latestRelease({ ...stable, manifest: { ...stable.manifest, tag: null } }, "https://x"),
    ).toThrow(/no tag/);
  });

  it("refuses a malformed feed", () => {
    expect(latestReleaseSchema.safeParse({ ...feed, version: "v1" }).success).toBe(false);
    expect(latestReleaseSchema.safeParse({ ...feed, extra: 1 }).success).toBe(false);
  });
});
