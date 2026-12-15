/**
 * Renders freminal's published Markdown to HTML at build time.
 *
 * The docs pages, the concept pages, the VT descriptions, the changelog and
 * the configuration descriptions are all Markdown written in the freminal
 * repository. The pipeline is unified with remark and rehype, the same
 * libraries Astro's own Markdown support was built on:
 *
 *   remark-parse → remark-gfm → raw HTML turned into text → remark-rehype
 *   → rehype-sanitize → links, images, headings, tables → Shiki → HTML
 *
 * ## No raw HTML, ever
 *
 * freminal's `site-data` refuses HTML in published text, but the site does
 * not rely on that. Raw HTML in the Markdown is turned into plain text before
 * it becomes HTML, so `<script>` shows up as the characters `<script>`, and
 * the tree is then sanitised with GitHub's schema (which also drops
 * `javascript:` URLs and event attributes). Only after that does the site add
 * its own markup: link attributes, heading ids, and the highlighted code.
 *
 * ## Highlighting
 *
 * Shiki tokenises code with its Catppuccin Mocha and Latte themes. The
 * colours it picks are not copied into the page: the CSP refuses inline
 * styles, and Latte's accents fail WCAG AA on a light background. Each token
 * gets a class naming its Catppuccin colour (`hl-mauve`), which both themes
 * agree on, and `src/styles/_code.scss` colours the class from the theme's
 * own tokens, darkened where needed to reach AA (see `_theme.scss`).
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Element, ElementContent, Root as HastRoot, Properties } from "hast";
import type { Root as MdastRoot, RootContent } from "mdast";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import {
  type BundledLanguage,
  bundledLanguages,
  createHighlighter,
  type Highlighter,
  type ThemedTokenWithVariants,
} from "shiki";
import { unified } from "unified";

/** How a page resolves a relative link in its Markdown. */
export type LinkResolver = (href: string) => string | null;

export interface MarkdownOptions {
  /**
   * Maps a link that is not external or a fragment (a relative link such as
   * `osc-parsing.md#limits`, or a site path such as `/docs/keybindings/`) to
   * the site URL of the page it points at, or `null` when the site has no
   * such page. A link that resolves to nothing fails the build. Without a
   * resolver, site paths are kept and relative links fail.
   */
  resolveLink?: LinkResolver | undefined;
  /**
   * The level the page's top heading is rendered at. The page title is the
   * `h1`, so Markdown on its own page starts at `h2`; a description under a
   * section heading starts lower. Every heading shifts by the same amount, so
   * the hierarchy is kept. Default 2.
   */
  topHeadingLevel?: number | undefined;
  /**
   * Prepended to every id the fragment creates (headings, footnotes), so a
   * page that renders many fragments, such as the changelog, cannot end up
   * with two elements sharing an id. Default none.
   */
  idPrefix?: string | undefined;
}

/** A link or image that cannot be rendered safely. */
export class MarkdownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MarkdownError";
  }
}

// ── Palette ───────────────────────────────────────────────────────────────────

/**
 * `#rrggbb` → Catppuccin colour name, per flavour, read from the one copy of
 * the palette in `src/styles/_flavors.scss`.
 */
export function paletteFromScss(scss: string): Map<string, Map<string, string>> {
  const palettes = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;

  for (const line of scss.split("\n")) {
    const flavour = /^\s*"([a-z]+)": \($/.exec(line);
    if (flavour?.[1] !== undefined) {
      current = new Map();
      palettes.set(flavour[1], current);
      continue;
    }
    const colour = /^\s*"([a-z0-9]+)": (#[0-9a-f]{6}),?$/.exec(line);
    if (colour?.[1] !== undefined && colour[2] !== undefined && current !== undefined) {
      current.set(colour[2], colour[1]);
    }
  }

  return palettes;
}

// Read from the project root rather than imported: the build bundles this
// module, so a path relative to it would not survive, and Vitest serves
// stylesheets (even `?raw`) as empty strings.
const PALETTES = paletteFromScss(
  readFileSync(resolve(process.cwd(), "src/styles/_flavors.scss"), "utf8"),
);

/** The theme for each flavour, as Shiki names them. */
const THEMES = { mocha: "catppuccin-mocha", latte: "catppuccin-latte" } as const;

/**
 * The class for a token: the Catppuccin colour both themes give it, or
 * `null` for plain text (or a colour outside the palette, which then simply
 * takes the text colour rather than an invented one).
 */
export function tokenColourName(token: ThemedTokenWithVariants): string | null {
  const name = (flavour: keyof typeof THEMES): string | undefined => {
    const colour = token.variants[flavour]?.color?.toLowerCase().slice(0, 7);
    return colour === undefined ? undefined : PALETTES.get(flavour)?.get(colour);
  };

  const mocha = name("mocha");
  if (mocha === undefined || mocha === "text" || mocha !== name("latte")) {
    return null;
  }
  return mocha;
}

/** Shiki's font-style bit flags, as the classes `_code.scss` styles. */
const FONT_STYLES: ReadonlyArray<[number, string]> = [
  [1, "hl-italic"],
  [2, "hl-bold"],
  [4, "hl-underline"],
];

// ── Highlighting ──────────────────────────────────────────────────────────────

let highlighter: Promise<Highlighter> | undefined;

function getHighlighter(): Promise<Highlighter> {
  highlighter ??= createHighlighter({ themes: Object.values(THEMES), langs: [] });
  return highlighter;
}

function isBundledLanguage(lang: string): lang is BundledLanguage {
  return Object.hasOwn(bundledLanguages, lang);
}

/**
 * A highlighted code block as hast. Unknown languages, and blocks with no
 * language, are shown as plain text in the same frame.
 */
export async function highlightCode(code: string, lang: string | undefined): Promise<Element> {
  const shiki = await getHighlighter();
  const known = lang !== undefined && isBundledLanguage(lang);
  const children: ElementContent[] = [];

  if (known) {
    await shiki.loadLanguage(lang);
    const lines = shiki.codeToTokensWithThemes(code, { lang, themes: THEMES });
    lines.forEach((line, index) => {
      if (index > 0) {
        children.push({ type: "text", value: "\n" });
      }
      for (const token of line) {
        const colour = tokenColourName(token);
        const style = token.variants.mocha?.fontStyle ?? 0;
        const className = [
          ...(colour === null ? [] : [`hl-${colour}`]),
          ...FONT_STYLES.filter(([bit]) => (style & bit) !== 0).map(([, name]) => name),
        ];
        const text: ElementContent = { type: "text", value: token.content };
        children.push(
          className.length === 0
            ? text
            : { type: "element", tagName: "span", properties: { className }, children: [text] },
        );
      }
    });
  } else {
    children.push({ type: "text", value: code });
  }

  const properties: Properties = known
    ? { className: ["code-block"], tabIndex: 0, dataLanguage: lang }
    : { className: ["code-block"], tabIndex: 0 };
  return {
    type: "element",
    tagName: "pre",
    properties,
    children: [{ type: "element", tagName: "code", properties: {}, children }],
  };
}

// ── Tree helpers ──────────────────────────────────────────────────────────────

type HastParent = HastRoot | Element;

const CLASS_NAME = "className";

function textOf(node: ElementContent | HastRoot): string {
  if (node.type === "text") {
    return node.value;
  }
  if ("children" in node) {
    return node.children.map((child) => textOf(child as ElementContent)).join("");
  }
  return "";
}

/** Calls `visit` on every element, depth first, with its parent and index. */
function eachElement(
  parent: HastParent,
  visit: (node: Element, parent: HastParent, index: number) => void,
): void {
  parent.children.forEach((child, index) => {
    if (child.type === "element") {
      visit(child, parent, index);
      eachElement(child, visit);
    }
  });
}

// hast properties are an index signature. TypeScript (strictest) wants them
// read with brackets and Biome wants literal keys, so they go through these.

/** A property of an element, as a string; `""` when absent. */
function attribute(node: Element, name: string): string {
  const value = node.properties[name];
  return value === undefined || value === null ? "" : String(value);
}

function setAttribute(node: Element, name: string, value: Properties[string]): void {
  node.properties[name] = value;
}

function classes(node: Element): string[] {
  const value = node.properties[CLASS_NAME];
  return Array.isArray(value) ? value.map(String) : [];
}

/** A GitHub-style heading id: lower case, punctuation dropped, spaces to dashes. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

// ── Plugins ───────────────────────────────────────────────────────────────────

/** Raw HTML becomes literal text, so it is shown and never interpreted. */
function remarkRawHtmlAsText() {
  const visit = (nodes: RootContent[]): void => {
    nodes.forEach((node, index) => {
      if (node.type === "html") {
        nodes[index] = { type: "text", value: node.value };
      } else if ("children" in node) {
        visit(node.children as RootContent[]);
      }
    });
  };
  return (tree: MdastRoot): void => visit(tree.children);
}

const FOOTNOTE_LABEL = "footnote-label";

// Protocol-relative links (`//host/path`) leave the site too.
const EXTERNAL = /^(?:https?:)?\/\//i;

/** Links, images, headings and tables, after sanitising. */
function rehypeSiteMarkup(options: MarkdownOptions) {
  const top = options.topHeadingLevel ?? 2;

  return (tree: HastRoot): void => {
    // Each heading with its text as written: read when the heading is
    // reached, before its links get the "(opens in a new tab)" hint, so the
    // hint never ends up in the id.
    const headings: Array<{ heading: Element; text: string }> = [];
    // Links to a fragment (`#notes`), rewritten once the ids are known.
    const fragmentLinks: Element[] = [];
    // Every id in the fragment, so a heading never takes one already used.
    const reserved = new Set<string>();

    eachElement(tree, (node, parent, index) => {
      // GFM's footnote heading is hidden with GitHub's class; the site's is
      // `visually-hidden`.
      if (classes(node).includes("sr-only")) {
        setAttribute(node, CLASS_NAME, ["visually-hidden"]);
      }
      // remark-rehype gives the footnotes heading a fixed id, outside its
      // prefix; give it the fragment's, and point the references at it.
      for (const name of ["id", "ariaDescribedBy"]) {
        if (attribute(node, name) === FOOTNOTE_LABEL) {
          setAttribute(node, name, `${options.idPrefix ?? ""}user-content-${FOOTNOTE_LABEL}`);
        }
      }

      const id = attribute(node, "id");
      if (id !== "") {
        reserved.add(id);
      }

      if (node.tagName === "a") {
        const href = attribute(node, "href");
        if (href.startsWith("#")) {
          fragmentLinks.push(node);
        }
        if (EXTERNAL.test(href)) {
          // The convention of ExternalLink.astro: a new tab, no opener, no
          // referrer, and a hint for screen readers.
          setAttribute(node, "target", "_blank");
          setAttribute(node, "rel", ["noopener", "noreferrer"]);
          node.children.push({ type: "text", value: " " }, visuallyHidden("(opens in a new tab)"));
        } else if (href.startsWith("/") && options.resolveLink === undefined) {
          // A site path with nothing to map it is kept as written.
        } else if (href !== "" && !href.startsWith("#") && !href.startsWith("mailto:")) {
          const resolved = options.resolveLink?.(href) ?? null;
          if (resolved === null) {
            throw new MarkdownError(`the link "${href}" does not point at a page on the site`);
          }
          setAttribute(node, "href", resolved);
        }
      } else if (node.tagName === "img") {
        // The CSP allows images from this site only, and the bundle carries
        // none, so an image is shown as a link to it.
        const src = attribute(node, "src");
        if (!EXTERNAL.test(src)) {
          throw new MarkdownError(`the image "${src}" is not part of the published data`);
        }
        const alt = attribute(node, "alt") || src;
        parent.children[index] = {
          type: "element",
          tagName: "a",
          properties: { href: src, target: "_blank", rel: ["noopener", "noreferrer"] },
          children: [{ type: "text", value: `${alt} ` }, visuallyHidden("(opens in a new tab)")],
        };
      } else if (/^h[1-6]$/.test(node.tagName)) {
        headings.push({ heading: node, text: textOf(node) });
      } else if (node.tagName === "table") {
        // Wide tables scroll inside a focusable, labelled frame instead of
        // making the whole page scroll sideways on a phone.
        parent.children[index] = {
          type: "element",
          tagName: "div",
          properties: {
            className: ["table-scroll"],
            tabIndex: 0,
            role: "region",
            ariaLabel: "Table",
          },
          children: [node],
        };
      }
    });

    const prefix = options.idPrefix ?? "";
    const levelOf = (heading: Element): number => Number(heading.tagName.slice(1));
    const smallest = Math.min(...headings.map(({ heading }) => levelOf(heading)));
    // The id an author would link to (GitHub's: `usage`, then `usage-1`)
    // mapped to the id the heading actually gets, with the fragment's prefix.
    const authored = new Map<string, string>();
    for (const { heading, text } of headings) {
      heading.tagName = `h${Math.min(6, levelOf(heading) - smallest + top)}`;
      if (attribute(heading, "id") !== "") {
        continue;
      }

      const base = slugify(text) || "section";
      let candidate = base;
      for (let n = 1; reserved.has(`${prefix}${candidate}`); n++) {
        candidate = `${base}-${n}`;
      }
      const id = `${prefix}${candidate}`;
      reserved.add(id);
      authored.set(candidate, id);
      setAttribute(heading, "id", id);
    }

    // A link to a heading of this fragment follows it to its prefixed id. A
    // fragment that names no heading here (`#top`, a footnote link, which
    // already carries the prefix) is left for the page.
    for (const link of fragmentLinks) {
      const target = authored.get(decodeFragment(attribute(link, "href").slice(1)));
      if (target !== undefined) {
        setAttribute(link, "href", `#${target}`);
      }
    }
  };
}

/**
 * A link's fragment as the heading ids are written: remark-rehype
 * percent-encodes link targets (`#über` arrives as `#%C3%BCber`). A malformed
 * escape is kept as written, and then simply matches no heading.
 */
function decodeFragment(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

function visuallyHidden(text: string): Element {
  return {
    type: "element",
    tagName: "span",
    properties: { className: ["visually-hidden"] },
    children: [{ type: "text", value: text }],
  };
}

/** Replaces every `pre > code` block with its highlighted form. */
function rehypeHighlight() {
  return async (tree: HastRoot): Promise<void> => {
    const blocks: Array<{ parent: HastParent; index: number; code: string; lang?: string }> = [];

    eachElement(tree, (node, parent, index) => {
      const code = node.children[0];
      if (node.tagName !== "pre" || code?.type !== "element" || code.tagName !== "code") {
        return;
      }
      const lang = classes(code)
        .find((name) => name.startsWith("language-"))
        ?.slice("language-".length);
      blocks.push({
        parent,
        index,
        code: textOf(code).replace(/\n$/, ""),
        ...(lang === undefined ? {} : { lang }),
      });
    });

    for (const block of blocks) {
      block.parent.children[block.index] = await highlightCode(block.code, block.lang);
    }
  };
}

// ── Entry points ──────────────────────────────────────────────────────────────

/** Renders a Markdown document to HTML; see the module comment. */
export async function renderMarkdown(
  source: string,
  options: MarkdownOptions = {},
): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRawHtmlAsText)
    // remark-rehype prefixes the ids it creates (footnotes) and the links to
    // them consistently; sanitising must not prefix them a second time, or
    // the footnote links would point at nothing. With raw HTML turned into
    // text, Markdown cannot write an id of its own for the prefix to guard.
    .use(remarkRehype, { clobberPrefix: `${options.idPrefix ?? ""}user-content-` })
    .use(rehypeSanitize, { ...defaultSchema, clobberPrefix: "" })
    .use(rehypeSiteMarkup, options)
    .use(rehypeHighlight)
    .use(rehypeStringify)
    .process(source);
  return String(file);
}

/**
 * Renders a short Markdown fragment (a summary, a help line) for use inside
 * an element of its own: a single paragraph is unwrapped.
 */
export async function renderInline(source: string, options: MarkdownOptions = {}): Promise<string> {
  const html = (await renderMarkdown(source, options)).trim();
  const single = /^<p>([\s\S]*)<\/p>$/.exec(html);
  return single?.[1] !== undefined && !single[1].includes("<p>") ? single[1] : html;
}

/**
 * A one-line Markdown text (a summary) as plain text, for places that take no
 * markup: meta descriptions. Keeps link text, drops the link targets and the
 * emphasis and code markers.
 */
export function plainText(source: string): string {
  return source
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A heading of a Markdown document, with the id the renderer gives it. */
export interface MarkdownHeading {
  text: string;
  id: string;
}

/**
 * The headings of a Markdown document, in order, each with the id
 * `renderMarkdown` gives it (same slug, same free-suffix rule; no prefix).
 * Parsed, not scanned line by line, so a `#` comment in a code block is not
 * a heading. Footnote ids are not modelled: they are always prefixed with
 * `user-content-` and no heading slug of a real page takes that form.
 */
export function markdownHeadings(source: string): MarkdownHeading[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(source);
  const headings: MarkdownHeading[] = [];
  const used = new Set<string>();

  const textOfMdast = (node: RootContent): string => {
    // Raw HTML counts as text: the renderer shows it literally (see
    // remarkRawHtmlAsText), so it is part of the heading's slug there too.
    if (node.type === "text" || node.type === "inlineCode" || node.type === "html") {
      return node.value;
    }
    return "children" in node
      ? (node.children as RootContent[]).map((child) => textOfMdast(child)).join("")
      : "";
  };

  const visit = (nodes: RootContent[]): void => {
    for (const node of nodes) {
      if (node.type === "heading") {
        const text = textOfMdast(node);
        const base = slugify(text) || "section";
        let id = base;
        for (let n = 1; used.has(id); n++) {
          id = `${base}-${n}`;
        }
        used.add(id);
        headings.push({ text, id });
      } else if ("children" in node) {
        visit(node.children as RootContent[]);
      }
    }
  };
  visit(tree.children);
  return headings;
}
