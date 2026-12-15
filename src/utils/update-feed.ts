/**
 * The update feed, `/v1/latest.json`, that freminal's in-app update check
 * reads (the "Service API Contract" of freminal's PLAN_18_UPDATE_MECHANISM.md).
 *
 * It is built from the stable channel only: the manifest gives the version
 * and tag, `assets.json` the files. A build with no stable data emits no
 * feed, so the update check finds nothing rather than offering a nightly.
 */

import { z } from "astro/zod";
import { releasePageUrl, sha256SumsUrl } from "./downloads";
import type { ChannelData } from "./site-data/load";

/** The response format, field for field, as freminal's update check parses it. */
export const latestReleaseSchema = z.strictObject({
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, "expected a semver version"),
  tag: z.string().min(1),
  published_at: z.iso.datetime(),
  download_url: z.url({ protocol: /^https$/ }),
  release_notes_url: z.url({ protocol: /^https$/ }),
  assets: z.array(
    z.strictObject({
      name: z.string().min(1),
      url: z.url({ protocol: /^https$/ }),
      size: z.int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  ),
  sha256sums_url: z.url({ protocol: /^https$/ }),
});
export type LatestRelease = z.infer<typeof latestReleaseSchema>;

/** A stable bundle that cannot produce the feed. */
export class UpdateFeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpdateFeedError";
  }
}

/**
 * The feed for a stable bundle. `site` is the site's origin; the release
 * notes link to the site's changelog page for the version when the changelog
 * has one, otherwise to the GitHub release page.
 *
 * Plan 18's example points `release_notes_url` at the GitHub release; the
 * site's changelog page is preferred when it exists because it is the
 * curated notes, and the update check only opens the URL.
 *
 * `published_at` is the release commit's date in UTC: the bundle carries no
 * publication time, and the commit date is the one date it guarantees.
 *
 * Throws for a stable bundle without a tag or without `assets.json`: both are
 * always present in a bundle built by freminal's release job, and a feed that
 * offered an update with nothing to download would be worse than none.
 */
export function latestRelease(stable: ChannelData, site: string): LatestRelease {
  const { manifest } = stable;
  if (stable.channel !== "stable") {
    throw new UpdateFeedError(`the update feed is built from stable data, not ${stable.channel}`);
  }
  if (manifest.tag === null) {
    throw new UpdateFeedError("the stable bundle has no tag");
  }
  if (stable.assets === null) {
    throw new UpdateFeedError("the stable bundle has no assets.json");
  }

  const released = stable.changelog.released.some(
    (release) => release.version === manifest.version,
  );
  const notes = released
    ? new URL(`/changelog/${encodeURIComponent(manifest.version)}`, site).href
    : releasePageUrl(manifest.tag);

  return {
    version: manifest.version,
    tag: manifest.tag,
    published_at: new Date(manifest.commit_date).toISOString().replace(/\.\d{3}Z$/, "Z"),
    download_url: releasePageUrl(manifest.tag),
    release_notes_url: notes,
    assets: stable.assets.map((asset) => ({
      name: asset.name,
      url: asset.url,
      size: asset.size,
      sha256: asset.sha256,
    })),
    sha256sums_url: sha256SumsUrl(manifest.tag),
  };
}
