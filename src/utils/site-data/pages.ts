/**
 * What each channel's pages need to know about the other pages it builds:
 * the slugs Markdown links resolve to, and the stable page a nightly page's
 * banner points back to.
 */

import type { ChannelData, SiteData } from "./load";

/** The page slugs of a channel, for `siteLinkResolver`. */
export function pageSlugs(data: ChannelData): {
  docs: ReadonlySet<string>;
  concepts: ReadonlySet<string>;
} {
  return {
    docs: new Set(data.docs.map((doc) => doc.slug)),
    concepts: new Set(data.concepts.map((concept) => concept.slug)),
  };
}

/**
 * The stable counterpart of a nightly page at `path` (relative to the docs
 * root, such as `/install` or `""` for the index): the same page when stable
 * builds it, otherwise the stable docs index, or `null` with no stable data.
 */
export function stableCounterpart(
  site: SiteData,
  path: string,
  existsInStable: (data: ChannelData) => boolean,
): string | null {
  if (site.stable === null) {
    return null;
  }
  return existsInStable(site.stable) ? `/docs${path}` : "/docs";
}
