/**
 * Which channels the site builds pages for, and where they live.
 *
 * Stable pages live at `/docs/…`, nightly pages at `/nightly/docs/…`. The
 * rule for missing data (decided for the launch, extending R19.27 of the
 * freminal website plan to "no channel at all"):
 *
 * | Data present  | Built                                                    |
 * | ------------- | -------------------------------------------------------- |
 * | both          | everything                                               |
 * | nightly only  | nightly pages; stable pages and `/v1/latest.json` omitted |
 * | stable only   | stable pages; nightly pages omitted                       |
 * | neither       | the section index pages, each in a "data arrives" state   |
 *
 * The section index pages (`/docs`, `/docs/vt`, `/download`, `/changelog`)
 * are linked from the navigation, so they always exist.
 */

import type { ChannelData, SiteData } from "./load";
import type { Channel } from "./schemas";

/** The URL prefix of a channel's pages: `""` for stable, `/nightly`. */
export function channelPrefix(channel: Channel): string {
  return channel === "stable" ? "" : "/nightly";
}

/** The documentation root of a channel: `/docs` or `/nightly/docs`. */
export function docsBase(channel: Channel): string {
  return `${channelPrefix(channel)}/docs`;
}

/**
 * The value of an Astro `[...channel]` rest parameter for a channel:
 * `undefined` puts the route at the site root (stable), `"nightly"` under
 * `/nightly`.
 */
export function channelParam(channel: Channel): string | undefined {
  return channel === "stable" ? undefined : "nightly";
}

/** The channels that have data, stable first. */
export function presentChannels(site: SiteData): ChannelData[] {
  return [site.stable, site.nightly].filter((data): data is ChannelData => data !== null);
}

/** The data to show for an unversioned page: stable if there is one, else nightly. */
export function preferredChannel(site: SiteData): ChannelData | null {
  return site.stable ?? site.nightly;
}

/** Static paths for a route under `src/pages/[...channel]/`, one per present channel. */
export function channelPaths(
  site: SiteData,
): Array<{ params: { channel: string | undefined }; props: { data: ChannelData } }> {
  return presentChannels(site).map((data) => ({
    params: { channel: channelParam(data.channel) },
    props: { data },
  }));
}
