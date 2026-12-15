/**
 * Turns the relative links in freminal's Markdown into site URLs.
 *
 * In the freminal repository, a docs page links to another as
 * `install.md`, and a concept page to another as `osc-parsing.md`; a docs
 * page can also reach a concept page as `vt/concepts/osc-99.md`. The bundle
 * keeps that layout (`docs/*.md`, `vt/concepts/*.md`), so a link is resolved
 * against the file's place in it and mapped to the page the site builds for
 * that file. A link to anything else resolves to `null`, which fails the
 * build (see `markdown.ts`): a broken link is a bug to fix in freminal.
 *
 * freminal also writes site paths into published text, such as the
 * configuration reference's pointer to `/docs/keybindings/`. Those name the
 * stable pages; on a nightly page they are moved under `/nightly` so the
 * reader stays in the channel they are reading. Whether the page exists is
 * checked by the end-to-end suite, which follows every internal link.
 */

import type { LinkResolver } from "./markdown";

/** Where a Markdown file sits in the bundle. */
export type MarkdownHome = "docs" | "concepts" | "sequences";

/** The pages the site builds for one channel, by slug. */
export interface SitePages {
  docs: ReadonlySet<string>;
  concepts: ReadonlySet<string>;
}

// A placeholder origin: only the path matters, and `.invalid` can never be a
// real host.
const ORIGIN = "https://bundle.invalid";

const HOMES: Record<MarkdownHome, string> = {
  docs: "/docs/",
  concepts: "/docs/vt/concepts/",
  // The VT descriptions come from docs/vt/sequences/*.toml in freminal.
  sequences: "/docs/vt/sequences/",
};

/**
 * A resolver for Markdown that lives at `home`, mapping links into the pages
 * under `docsBase` (`/docs` or `/nightly/docs`).
 */
export function siteLinkResolver(
  docsBase: string,
  home: MarkdownHome,
  pages: SitePages,
): LinkResolver {
  return (href: string): string | null => {
    if (href.startsWith("/") && !href.startsWith("//")) {
      return href === "/docs" || href.startsWith("/docs/") || href.startsWith("/docs#")
        ? `${docsBase}${href.slice("/docs".length)}`
        : href;
    }

    let url: URL;
    try {
      url = new URL(href, `${ORIGIN}${HOMES[home]}`);
    } catch {
      return null;
    }
    if (url.origin !== ORIGIN) {
      return null;
    }

    const doc = /^\/docs\/([a-z0-9][a-z0-9-]*)\.md$/.exec(url.pathname)?.[1];
    if (doc !== undefined && pages.docs.has(doc)) {
      return `${docsBase}/${doc}${url.hash}`;
    }

    const concept = /^\/docs\/vt\/concepts\/([a-z0-9][a-z0-9-]*)\.md$/.exec(url.pathname)?.[1];
    if (concept !== undefined && pages.concepts.has(concept)) {
      return `${docsBase}/vt/concepts/${concept}${url.hash}`;
    }

    return null;
  };
}
