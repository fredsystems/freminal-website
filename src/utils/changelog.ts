/**
 * Presentation of freminal's changelog (`changelog.json`): entries grouped by
 * kind, their links, and the Atom feed.
 */

import { type MarkdownOptions, renderInline, renderMarkdown } from "./markdown";
import type { ChangelogEntry, ReleasedVersion } from "./site-data/schemas";

/** Kinds in the order a release lists them; any other kind follows, alphabetically. */
const KINDS: ReadonlyArray<[kind: string, label: string]> = [
  ["security", "Security"],
  ["added", "Added"],
  ["changed", "Changed"],
  ["performance", "Performance"],
  ["deprecated", "Deprecated"],
  ["removed", "Removed"],
  ["fixed", "Fixed"],
];

export interface KindGroup {
  kind: string;
  label: string;
  entries: ChangelogEntry[];
}

/** Groups entries by kind, keeping their order within each kind. */
export function groupByKind(entries: readonly ChangelogEntry[]): KindGroup[] {
  const groups = new Map<string, ChangelogEntry[]>();
  for (const entry of entries) {
    groups.set(entry.kind, [...(groups.get(entry.kind) ?? []), entry]);
  }

  const rank = (kind: string): number => {
    const index = KINDS.findIndex(([known]) => known === kind);
    return index === -1 ? KINDS.length : index;
  };

  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([kind, members]) => ({
      kind,
      label:
        KINDS.find(([known]) => known === kind)?.[1] ??
        kind.charAt(0).toUpperCase() + kind.slice(1),
      entries: members,
    }));
}

const REPOSITORY = "https://github.com/fredsystems/freminal";

export interface EntryLink {
  label: string;
  href: string;
}

/** The pull requests, issues and advisories an entry links to, in that order. */
export function entryLinks(entry: ChangelogEntry): EntryLink[] {
  return [
    ...entry.prs.map((n) => ({ label: `PR #${n}`, href: `${REPOSITORY}/pull/${n}` })),
    ...entry.issues.map((n) => ({ label: `issue #${n}`, href: `${REPOSITORY}/issues/${n}` })),
    ...entry.advisories.map((id) => ({
      label: id,
      href: `${REPOSITORY}/security/advisories/${encodeURIComponent(id)}`,
    })),
  ];
}

/**
 * Display names for freminal's changelog areas (`area` in its changelog
 * schema). An area this list does not know is shown with its hyphens as
 * spaces, so a new area still reads sensibly before it is added here.
 */
const AREAS: Record<string, string> = {
  cli: "CLI",
  ui: "UI",
  "tabs-and-panes": "Tabs and panes",
  "shell-integration": "Shell integration",
};

/** `Tabs and panes` for `tabs-and-panes`: the label of an area. */
export function areaLabel(area: string): string {
  // Own entries only: an inherited name such as `constructor` is not a label.
  const known = Object.hasOwn(AREAS, area) ? AREAS[area] : undefined;
  if (known !== undefined) {
    return known;
  }
  const words = area.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Display names for the platforms an entry can be limited to. */
const PLATFORMS: Record<string, string> = { linux: "Linux", macos: "macOS", windows: "Windows" };

/** `Linux and macOS only`, or `null` for an entry that applies everywhere. */
export function platformNote(platforms: readonly string[]): string | null {
  if (platforms.length === 0) {
    return null;
  }
  const names = platforms.map((platform) => PLATFORMS[platform] ?? platform);
  const list =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${list} only`;
}

/** Escapes text for XML content and attribute values. */
export function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export interface FeedOptions {
  /** The site's origin, such as `https://freminal.com`. */
  site: string;
  /** Released versions, newest first. */
  releases: readonly ReleasedVersion[];
  /** The rendered HTML of each release's notes, by version. */
  content: ReadonlyMap<string, string>;
}

/** A release date as an Atom timestamp (midnight UTC; the data has no time). */
function atomDate(date: string): string {
  return `${date}T00:00:00Z`;
}

/**
 * The changelog as an Atom feed (RFC 4287): one entry per release, its notes
 * as escaped HTML. Relative links in the notes resolve against the site
 * through `xml:base`. Deterministic: the feed's `updated` is the newest
 * release's date, not the build time.
 */
export function atomFeed({ site, releases, content }: FeedOptions): string {
  const base = site.replace(/\/$/, "");
  const updated = releases[0]?.date ?? "1970-01-01";

  const entries = releases.map((release) => {
    const url = `${base}/changelog/${encodeURIComponent(release.version)}`;
    return [
      "  <entry>",
      `    <id>${escapeXml(url)}</id>`,
      `    <title>freminal ${escapeXml(release.version)}</title>`,
      `    <updated>${atomDate(release.date)}</updated>`,
      `    <link rel="alternate" type="text/html" href="${escapeXml(url)}"/>`,
      `    <content type="html">${escapeXml(content.get(release.version) ?? "")}</content>`,
      "  </entry>",
    ].join("\n");
  });

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom" xml:base="${escapeXml(`${base}/`)}">`,
    `  <id>${escapeXml(`${base}/changelog`)}</id>`,
    "  <title>freminal changelog</title>",
    "  <subtitle>Every freminal release, newest first.</subtitle>",
    `  <updated>${atomDate(updated)}</updated>`,
    `  <link rel="self" type="application/atom+xml" href="${escapeXml(`${base}/changelog.xml`)}"/>`,
    `  <link rel="alternate" type="text/html" href="${escapeXml(`${base}/changelog`)}"/>`,
    "  <author><name>freminal</name></author>",
    ...entries,
    "</feed>",
    "",
  ].join("\n");
}

// ── Rendering ─────────────────────────────────────────────────────────────────

/** An entry with its Markdown rendered, ready for a page or the feed. */
export interface RenderedEntry {
  area: string;
  /** The area as shown: `Tabs and panes`. */
  areaLabel: string;
  /** Inline HTML. */
  summary: string;
  details: string | null;
  migration: string | null;
  platforms: string | null;
  links: EntryLink[];
}

export interface RenderedGroup {
  kind: string;
  label: string;
  entries: RenderedEntry[];
}

/**
 * Renders a release's entries, grouped by kind. `idPrefix` names the release
 * (`v0.13.1-`): the changelog page renders every release, so each entry's ids
 * are prefixed with it and the entry's place.
 */
export async function renderEntries(
  entries: readonly ChangelogEntry[],
  markdown: MarkdownOptions,
  idPrefix: string,
): Promise<RenderedGroup[]> {
  return Promise.all(
    groupByKind(entries).map(async (group) => ({
      kind: group.kind,
      label: group.label,
      entries: await Promise.all(
        group.entries.map(async (entry, index) => ({
          area: entry.area,
          areaLabel: areaLabel(entry.area),
          summary: await renderInline(entry.summary, markdown),
          details:
            entry.details === null
              ? null
              : await renderMarkdown(entry.details, {
                  ...markdown,
                  topHeadingLevel: 5,
                  idPrefix: `${idPrefix}${group.kind}-${index}-details-`,
                }),
          migration:
            entry.migration === null
              ? null
              : await renderMarkdown(entry.migration, {
                  ...markdown,
                  topHeadingLevel: 5,
                  idPrefix: `${idPrefix}${group.kind}-${index}-migration-`,
                }),
          platforms: platformNote(entry.platforms),
          links: entryLinks(entry),
        })),
      ),
    })),
  );
}

/**
 * A release's notes as one HTML string, for the Atom feed. Every piece is
 * either escaped here or already sanitised by the Markdown renderer.
 */
export function releaseHtml(highlights: string, groups: readonly RenderedGroup[]): string {
  const sections = groups.map((group) => {
    const items = group.entries.map((entry) => {
      const meta = [entry.area, ...(entry.platforms === null ? [] : [entry.platforms])]
        .map(escapeXml)
        .join(", ");
      const links = entry.links
        .map((link) => `<a href="${escapeXml(link.href)}">${escapeXml(link.label)}</a>`)
        .join(" ");
      return [
        `<li>${entry.summary} (${meta})${links === "" ? "" : ` ${links}`}`,
        entry.details ?? "",
        entry.migration === null ? "" : `<p><strong>Migration:</strong></p>${entry.migration}`,
        "</li>",
      ].join("");
    });
    return `<h3>${escapeXml(group.label)}</h3><ul>${items.join("")}</ul>`;
  });
  // The "(opens in a new tab)" hints are visually hidden on the site, but a
  // feed reader shows them as text, and it decides about tabs itself.
  return (highlights + sections.join("")).replaceAll(
    ' <span class="visually-hidden">(opens in a new tab)</span>',
    "",
  );
}
