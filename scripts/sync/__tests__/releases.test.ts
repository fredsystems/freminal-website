import { describe, expect, it } from "vitest";
import { compareTags, parseReleaseList, type Release, selectRelease } from "../releases.ts";

function release(
  tag: string,
  prerelease: boolean,
  assets: string[] = ["site-data.tar.gz", "SHA256SUMS"],
): Release {
  return {
    tag,
    prerelease,
    draft: false,
    assets: assets.map((name) => ({ name, url: `https://example.invalid/${tag}/${name}` })),
  };
}

describe("compareTags", () => {
  it("orders stable tags by version, a pre-release before its release", () => {
    const tags = ["v0.9.0", "v0.13.2", "v0.13.2-beta.2", "v0.13.10", "v0.13.2-beta.10", "v1.0.0"];
    expect(tags.sort((a, b) => compareTags("stable", a, b))).toEqual([
      "v0.9.0",
      "v0.13.2-beta.2",
      "v0.13.2-beta.10",
      "v0.13.2",
      "v0.13.10",
      "v1.0.0",
    ]);
  });

  it("follows semver pre-release precedence: numbers before words, shorter first", () => {
    const tags = ["v1.0.0-beta.1", "v1.0.0-alpha", "v1.0.0-1", "v1.0.0-beta", "v1.0.0-alpha.beta"];
    expect(tags.sort((a, b) => compareTags("stable", a, b))).toEqual([
      "v1.0.0-1",
      "v1.0.0-alpha",
      "v1.0.0-alpha.beta",
      "v1.0.0-beta",
      "v1.0.0-beta.1",
    ]);
    expect(compareTags("stable", "v1.0.0-rc.1", "v1.0.0-rc.1")).toBe(0);
    expect(compareTags("stable", "v1.0.0", "v1.0.0")).toBe(0);
  });

  it("orders nightly tags by date, then by same-day number", () => {
    const tags = [
      "nightly-20261215.2",
      "nightly-20261214",
      "nightly-20261215",
      "nightly-20261215.10",
    ];
    expect(tags.sort((a, b) => compareTags("nightly", a, b))).toEqual([
      "nightly-20261214",
      "nightly-20261215",
      "nightly-20261215.2",
      "nightly-20261215.10",
    ]);
  });
});

describe("selectRelease", () => {
  it("picks the newest release of the channel that has a bundle", () => {
    const releases = [
      release("nightly-20261214", true),
      release("v0.13.2", false),
      release("nightly-20261216", true),
      release("v0.13.1", false),
      release("nightly-20261215", true),
    ];
    expect(selectRelease(releases, "nightly", null)?.tag).toBe("nightly-20261216");
    expect(selectRelease(releases, "stable", null)?.tag).toBe("v0.13.2");
  });

  it("skips a newer release that has no bundle", () => {
    const releases = [
      release("nightly-20261216", true, ["freminal.deb", "SHA256SUMS"]),
      release("nightly-20261215", true),
      release("v0.13.3", false, ["freminal.deb"]),
      release("v0.13.2", false),
    ];
    const nightly = selectRelease(releases, "nightly", null);
    expect(nightly).toEqual({
      tag: "nightly-20261215",
      bundleUrl: "https://example.invalid/nightly-20261215/site-data.tar.gz",
      sumsUrl: "https://example.invalid/nightly-20261215/SHA256SUMS",
    });
    expect(selectRelease(releases, "stable", null)?.tag).toBe("v0.13.2");
  });

  it("returns null when no release of the channel has a bundle", () => {
    const releases = [
      release("v0.13.1", false, ["freminal.deb"]),
      release("nightly-20261214", true, []),
    ];
    expect(selectRelease(releases, "stable", null)).toBeNull();
    expect(selectRelease(releases, "nightly", null)).toBeNull();
    expect(selectRelease([], "nightly", null)).toBeNull();
  });

  it("keeps channels apart: prereleases are not stable, drafts and odd tags are neither", () => {
    const releases: Release[] = [
      release("v0.14.0-beta.1", true),
      { ...release("v0.15.0", false), draft: true },
      release("nightly-20261220", false),
      release("latest", false),
      release("v0.13.2", false),
      release("nightly-20261214", true),
    ];
    expect(selectRelease(releases, "stable", null)?.tag).toBe("v0.13.2");
    expect(selectRelease(releases, "nightly", null)?.tag).toBe("nightly-20261214");
  });

  it("picks a requested tag, even an older one", () => {
    const releases = [release("v0.13.2", false), release("v0.13.1", false)];
    expect(selectRelease(releases, "stable", "v0.13.1")?.tag).toBe("v0.13.1");
  });

  it("refuses a requested tag that is missing, in the other channel, or has no bundle", () => {
    const releases = [
      release("v0.13.2", false),
      release("v0.13.1", false, ["freminal.deb", "SHA256SUMS"]),
      release("v0.14.0-beta.1", true),
    ];
    expect(() => selectRelease(releases, "stable", "v0.12.0")).toThrow(/no release/);
    expect(() => selectRelease(releases, "stable", "v0.14.0-beta.1")).toThrow(
      /not a stable release/,
    );
    expect(() => selectRelease(releases, "stable", "v0.13.1")).toThrow(/no site-data\.tar\.gz/);
  });

  it("refuses a selected release that has a bundle but no SHA256SUMS", () => {
    const releases = [release("nightly-20261215", true, ["site-data.tar.gz"])];
    expect(() => selectRelease(releases, "nightly", null)).toThrow(/no SHA256SUMS/);
  });
});

describe("parseReleaseList", () => {
  it("reads the fields the sync uses from the GitHub API's shape", () => {
    const json: unknown = [
      {
        tag_name: "v0.13.2",
        prerelease: false,
        draft: false,
        name: "ignored",
        assets: [
          {
            name: "SHA256SUMS",
            browser_download_url: "https://example.invalid/SHA256SUMS",
            size: 10,
          },
        ],
      },
    ];
    expect(parseReleaseList(json)).toEqual([
      {
        tag: "v0.13.2",
        prerelease: false,
        draft: false,
        assets: [{ name: "SHA256SUMS", url: "https://example.invalid/SHA256SUMS" }],
      },
    ]);
  });

  it.each([
    ["not a list", { tag_name: "v1.0.0" }],
    ["a non-object release", [3]],
    ["a missing tag", [{ prerelease: false, draft: false, assets: [] }]],
    ["a non-boolean flag", [{ tag_name: "v1.0.0", prerelease: "no", draft: false, assets: [] }]],
    ["non-list assets", [{ tag_name: "v1.0.0", prerelease: false, draft: false, assets: {} }]],
    [
      "a bad asset",
      [{ tag_name: "v1.0.0", prerelease: false, draft: false, assets: [{ name: "x" }] }],
    ],
    [
      "a non-object asset",
      [{ tag_name: "v1.0.0", prerelease: false, draft: false, assets: [null] }],
    ],
  ])("refuses %s", (_label, json) => {
    expect(() => parseReleaseList(json)).toThrow(/GitHub API/);
  });
});
