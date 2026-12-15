/**
 * Choosing the freminal release a channel syncs from.
 *
 * Stable is a published, non-prerelease release tagged `v…`; nightly is a
 * published prerelease tagged `nightly-…`. Releases older than the site-data
 * bundle carry no `site-data.tar.gz` and are skipped, so "newest" means the
 * newest release that has one.
 */

import { SyncError } from "./errors.ts";
import { type Channel, NIGHTLY_TAG, STABLE_TAG } from "./inputs.ts";

export const BUNDLE_ASSET = "site-data.tar.gz";
export const SUMS_ASSET = "SHA256SUMS";

export interface ReleaseAsset {
  name: string;
  url: string;
}

/** The fields of a GitHub release the sync uses. */
export interface Release {
  tag: string;
  prerelease: boolean;
  draft: boolean;
  assets: ReleaseAsset[];
}

/** The release a sync downloads from. */
export interface SelectedRelease {
  tag: string;
  bundleUrl: string;
  sumsUrl: string;
}

function releaseChannel(release: Release): Channel | null {
  if (release.draft) {
    return null;
  }
  if (!release.prerelease && STABLE_TAG.test(release.tag)) {
    return "stable";
  }
  if (release.prerelease && NIGHTLY_TAG.test(release.tag)) {
    return "nightly";
  }
  return null;
}

function assetUrl(release: Release, name: string): string | undefined {
  return release.assets.find((asset) => asset.name === name)?.url;
}

function compareNumbers(a: number, b: number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Semver pre-release precedence: numeric identifiers numerically, others as text. */
function comparePrerelease(a: string, b: string): number {
  const left = a.split(".");
  const right = b.split(".");
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const x = left[i] ?? "";
    const y = right[i] ?? "";
    const xNumeric = /^[0-9]+$/.test(x);
    const yNumeric = /^[0-9]+$/.test(y);
    let order: number;
    if (xNumeric && yNumeric) {
      order = compareNumbers(Number(x), Number(y));
    } else if (xNumeric !== yNumeric) {
      order = xNumeric ? -1 : 1;
    } else {
      order = x < y ? -1 : x > y ? 1 : 0;
    }
    if (order !== 0) {
      return order;
    }
  }
  return compareNumbers(left.length, right.length);
}

/** Orders two tags of `channel` (which both must match its pattern), oldest first. */
export function compareTags(channel: Channel, a: string, b: string): number {
  if (channel === "nightly") {
    const [aDate = "", aRun = "0"] = a.slice("nightly-".length).split(".");
    const [bDate = "", bRun = "0"] = b.slice("nightly-".length).split(".");
    return (
      compareNumbers(Number(aDate), Number(bDate)) || compareNumbers(Number(aRun), Number(bRun))
    );
  }
  const [aCore = "", aPre] = splitOnce(a.slice(1), "-");
  const [bCore = "", bPre] = splitOnce(b.slice(1), "-");
  const aParts = aCore.split(".").map(Number);
  const bParts = bCore.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const order = compareNumbers(aParts[i] ?? 0, bParts[i] ?? 0);
    if (order !== 0) {
      return order;
    }
  }
  if (aPre === undefined || bPre === undefined) {
    // A release sorts after its own pre-releases.
    return aPre === bPre ? 0 : aPre === undefined ? 1 : -1;
  }
  return comparePrerelease(aPre, bPre);
}

function splitOnce(value: string, separator: string): [string, string | undefined] {
  const at = value.indexOf(separator);
  return at < 0 ? [value, undefined] : [value.slice(0, at), value.slice(at + 1)];
}

function selected(release: Release): SelectedRelease {
  const bundleUrl = assetUrl(release, BUNDLE_ASSET);
  if (bundleUrl === undefined) {
    throw new SyncError(`release ${release.tag} has no ${BUNDLE_ASSET}`);
  }
  const sumsUrl = assetUrl(release, SUMS_ASSET);
  if (sumsUrl === undefined) {
    throw new SyncError(
      `release ${release.tag} has a ${BUNDLE_ASSET} but no ${SUMS_ASSET} to verify it against`,
    );
  }
  return { tag: release.tag, bundleUrl, sumsUrl };
}

/**
 * The release `channel` syncs from: the one tagged `tag`, or, when `tag` is
 * `null`, the newest with a bundle. Returns `null` only for the latter when
 * no release of the channel has a bundle yet; a requested tag that cannot be
 * synced is an error.
 */
export function selectRelease(
  releases: Release[],
  channel: Channel,
  tag: string | null,
): SelectedRelease | null {
  if (tag !== null) {
    const release = releases.find((r) => r.tag === tag);
    if (release === undefined) {
      throw new SyncError(`freminal has no release tagged ${tag}`);
    }
    if (releaseChannel(release) !== channel) {
      throw new SyncError(`release ${tag} is not a ${channel} release`);
    }
    return selected(release);
  }
  const candidates = releases
    .filter((r) => releaseChannel(r) === channel && assetUrl(r, BUNDLE_ASSET) !== undefined)
    .sort((a, b) => compareTags(channel, b.tag, a.tag));
  const newest = candidates[0];
  return newest === undefined ? null : selected(newest);
}

function parseAsset(value: unknown): ReleaseAsset {
  if (
    typeof value !== "object" ||
    value === null ||
    !("name" in value) ||
    !("browser_download_url" in value) ||
    typeof value.name !== "string" ||
    typeof value.browser_download_url !== "string"
  ) {
    throw new SyncError("the GitHub API returned a release asset without a name and download URL");
  }
  return { name: value.name, url: value.browser_download_url };
}

function parseRelease(value: unknown): Release {
  if (
    typeof value !== "object" ||
    value === null ||
    !("tag_name" in value) ||
    !("prerelease" in value) ||
    !("draft" in value) ||
    !("assets" in value) ||
    typeof value.tag_name !== "string" ||
    typeof value.prerelease !== "boolean" ||
    typeof value.draft !== "boolean" ||
    !Array.isArray(value.assets)
  ) {
    throw new SyncError("the GitHub API returned a release without a tag, flags and assets");
  }
  return {
    tag: value.tag_name,
    prerelease: value.prerelease,
    draft: value.draft,
    assets: value.assets.map(parseAsset),
  };
}

/** Reads one page of `GET /repos/{owner}/{repo}/releases`. */
export function parseReleaseList(json: unknown): Release[] {
  if (!Array.isArray(json)) {
    throw new SyncError("the GitHub API's release list is not a list");
  }
  return json.map(parseRelease);
}
