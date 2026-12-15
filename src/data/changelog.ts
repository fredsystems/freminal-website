/**
 * The changelog as the site shows it, rendered once per build and shared by
 * the changelog pages and the Atom feed.
 *
 * Released versions come from the stable data, or from the nightly data
 * before the first stable bundle; "Unreleased" comes from the nightly data.
 */

import { type RenderedGroup, renderEntries } from "../utils/changelog";
import { siteLinkResolver } from "../utils/links";
import { renderMarkdown } from "../utils/markdown";
import { docsBase, preferredChannel } from "../utils/site-data/channels";
import type { ChannelData } from "../utils/site-data/load";
import { pageSlugs } from "../utils/site-data/pages";
import type { ReleasedVersion } from "../utils/site-data/schemas";
import { siteData } from "./site-data";

export interface RenderedRelease {
  release: ReleasedVersion;
  highlights: string;
  groups: RenderedGroup[];
}

export interface RenderedChangelog {
  /** Newest first; empty without data. */
  released: RenderedRelease[];
  /** The nightly's unreleased changes, or `null` with no nightly data. */
  unreleased: RenderedGroup[] | null;
}

function markdownFor(data: ChannelData) {
  return { resolveLink: siteLinkResolver(docsBase(data.channel), "docs", pageSlugs(data)) };
}

async function render(): Promise<RenderedChangelog> {
  const source = preferredChannel(siteData);
  const released =
    source === null
      ? []
      : await Promise.all(
          source.changelog.released.map(async (release) => ({
            release,
            highlights: await renderMarkdown(release.highlights, {
              ...markdownFor(source),
              topHeadingLevel: 3,
              idPrefix: `v${release.version}-`,
            }),
            groups: await renderEntries(
              release.entries,
              markdownFor(source),
              `v${release.version}-`,
            ),
          })),
        );

  const { nightly } = siteData;
  const unreleased =
    nightly === null
      ? null
      : await renderEntries(nightly.changelog.unreleased, markdownFor(nightly), "unreleased-");

  return { released, unreleased };
}

export const changelog: RenderedChangelog = await render();
