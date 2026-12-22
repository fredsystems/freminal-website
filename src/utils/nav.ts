/**
 * The site's top navigation, and which entry the current page belongs to.
 *
 * Kept as data here rather than in Nav.astro so the "which item is current"
 * rule can be unit-tested: the docs and the VT reference nest
 * (`/docs/vt` sits under `/docs`), and a naive prefix match would mark both.
 */

export interface NavItem {
  label: string;
  href: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Docs", href: "/docs" },
  { label: "VT Reference", href: "/docs/vt" },
  { label: "Download", href: "/download" },
  { label: "Changelog", href: "/changelog" },
  { label: "GitHub", href: "https://github.com/fredsystems/freminal" },
  { label: "Discord", href: "https://discord.freminal.com" },
];

/** True for links that leave the site, which open in a new tab. */
export function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href.trim());
}

/** Drops a trailing slash (except on the root) so `/docs/` equals `/docs`. */
function trimSlash(path: string): string {
  return path.replace(/\/+$/, "") || "/";
}

/**
 * The href of the nav item the page at `pathname` belongs to, or `undefined`.
 *
 * An item matches its own path and anything below it on a segment boundary
 * (`/docs` matches `/docs/install`, not `/docsearch`). When several match,
 * the longest wins, so `/docs/vt/cup` belongs to "VT reference", not "Docs".
 * Nightly pages (`/nightly/docs/…`) belong to the same items as their stable
 * counterparts.
 */
export function currentNavHref(
  pathname: string,
  items: readonly NavItem[] = NAV_ITEMS,
): string | undefined {
  const path = trimSlash(pathname).replace(/^\/nightly(?=\/|$)/, "") || "/";

  let best: string | undefined;
  for (const item of items) {
    if (isExternal(item.href)) {
      continue;
    }

    const href = trimSlash(item.href);
    const matches = path === href || path.startsWith(`${href}/`);
    if (matches && (best === undefined || href.length > best.length)) {
      best = item.href;
    }
  }

  return best;
}
