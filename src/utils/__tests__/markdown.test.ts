import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type BundledLanguage, createHighlighter, type ThemedTokenWithVariants } from "shiki";
import { describe, expect, it } from "vitest";
import { siteLinkResolver } from "../links";
import {
  highlightCode,
  MarkdownError,
  markdownHeadings,
  paletteFromScss,
  plainText,
  renderInline,
  renderMarkdown,
  slugify,
  tokenColourName,
} from "../markdown";
import { loadSiteData } from "../site-data/load";
import { pageSlugs } from "../site-data/pages";

describe("raw HTML", () => {
  it("is shown as text, never interpreted", async () => {
    const html = await renderMarkdown(
      'Before <script>alert(1)</script> and <b onclick="x()">bold</b>.\n\n<div>block</div>',
    );

    expect(html).not.toMatch(/<script|<b[ >]|<div/);
    expect(html).toContain("&#x3C;script>alert(1)&#x3C;/script>");
    expect(html).toContain("&#x3C;div>block&#x3C;/div>");
  });

  it("drops javascript: links and keeps their text", async () => {
    const html = await renderMarkdown("[click](javascript:alert(1))");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("click");
  });
});

describe("links", () => {
  it("open external links in a new tab, as ExternalLink does", async () => {
    const html = await renderMarkdown("[kitty](https://sw.kovidgoyal.net/kitty/)");
    expect(html).toBe(
      '<p><a href="https://sw.kovidgoyal.net/kitty/" target="_blank" rel="noopener noreferrer">kitty <span class="visually-hidden">(opens in a new tab)</span></a></p>',
    );
  });

  it("resolve relative links through the page's resolver", async () => {
    const html = await renderMarkdown("[limits](dcs-apc-limits.md#size)", {
      resolveLink: (href) =>
        href.startsWith("dcs-apc-limits.md") ? "/docs/vt/concepts/dcs-apc-limits#size" : null,
    });
    expect(html).toContain('href="/docs/vt/concepts/dcs-apc-limits#size"');
  });

  it("fail the build for a relative link that resolves to nothing", async () => {
    await expect(renderMarkdown("[x](missing.md)", { resolveLink: () => null })).rejects.toThrow(
      MarkdownError,
    );
    await expect(renderMarkdown("[x](missing.md)")).rejects.toThrow(/does not point at a page/);
  });

  it("treat protocol-relative links as external", async () => {
    const html = await renderMarkdown("[x](//evil.example/x)");
    expect(html).toContain('href="//evil.example/x" target="_blank" rel="noopener noreferrer"');
  });

  it("pass site paths through the resolver", async () => {
    const html = await renderMarkdown("[keys](/docs/keybindings/)", {
      resolveLink: (href) => `/nightly${href}`,
    });
    expect(html).toContain('href="/nightly/docs/keybindings/"');
  });

  it("without a resolver, leave site-absolute links and fragments alone", async () => {
    const html = await renderMarkdown("[a](/download) [b](#top)");
    expect(html).toContain('href="/download"');
    expect(html).toContain('href="#top"');
  });
});

describe("images", () => {
  it("become links, because the CSP allows no remote images", async () => {
    const html = await renderMarkdown("![A screenshot](https://example.org/a.png)");
    expect(html).not.toContain("<img");
    expect(html).toContain('<a href="https://example.org/a.png" target="_blank"');
    expect(html).toContain("A screenshot ");
  });

  it("that are relative fail the build", async () => {
    await expect(renderMarkdown("![x](a.png)")).rejects.toThrow(/not part of the published data/);
  });
});

describe("headings", () => {
  it("shift so the top heading lands at the requested level, keeping the hierarchy", async () => {
    const html = await renderMarkdown("# One\n\n## Two\n\n# Three", { topHeadingLevel: 3 });
    expect(html).toBe('<h3 id="one">One</h3>\n<h4 id="two">Two</h4>\n<h3 id="three">Three</h3>');
  });

  it("default to starting at h2, under the page's own h1", async () => {
    expect(await renderMarkdown("### Deep")).toBe('<h2 id="deep">Deep</h2>');
  });

  it("take the fragment's id prefix, footnotes included", async () => {
    const html = await renderMarkdown("## Usage\n\nText[^1].\n\n[^1]: Note.", { idPrefix: "v1-" });
    expect(html).toContain('id="v1-usage"');
    expect(html).toContain('<li id="v1-user-content-fn-1">');
    expect(html).toContain('href="#v1-user-content-fn-1"');
    expect(html).toContain('href="#v1-user-content-fnref-1"');
    expect(html).toContain('id="v1-user-content-fnref-1"');
    expect(html).toContain('<h2 class="visually-hidden" id="v1-user-content-footnote-label">');
    expect(html).not.toMatch(/="#?user-content-/);
  });

  it("take their id from the text, not the link hint the site adds", async () => {
    const html = await renderMarkdown("## [API](https://example.org)\n\n[Jump](#api)");
    expect(html).toContain('<h2 id="api">');
    expect(html).toContain('href="#api"');
  });

  it("never reuse an id, choosing a free suffix", async () => {
    const html = await renderMarkdown("## Usage\n\n## Usage\n\n## Usage-1");
    expect([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "usage",
      "usage-1",
      "usage-1-1",
    ]);
  });

  it("never take an id a footnote already has", async () => {
    const html = await renderMarkdown("## user-content-fn-1\n\nText[^1].\n\n[^1]: Note.");
    expect(html).toContain('<h2 id="user-content-fn-1-1">');
    expect(html).toContain('<li id="user-content-fn-1">');
  });

  it("point fragment links at the prefixed ids of the same fragment", async () => {
    const html = await renderMarkdown(
      "## Notes\n\n## Notes\n\n[a](#notes) [b](#notes-1) [top](#top) Text[^1].\n\n[^1]: Note.",
      { idPrefix: "p-" },
    );
    expect(html).toContain('<h2 id="p-notes">');
    expect(html).toContain('<h2 id="p-notes-1">');
    expect(html).toContain('href="#p-notes"');
    expect(html).toContain('href="#p-notes-1"');
    // A fragment that is not a heading here belongs to the page.
    expect(html).toContain('href="#top"');
    // Footnote links already carry the prefix.
    expect(html).toContain('href="#p-user-content-fn-1"');
  });

  it("follow a percent-encoded fragment link to its heading", async () => {
    // remark-rehype encodes link targets, so `#über` arrives as `#%C3%BCber`.
    const html = await renderMarkdown("## Über\n\n[x](#über) [y](#%E0%A4)", { idPrefix: "p-" });
    expect(html).toContain('<h2 id="p-über">');
    expect(html).toContain('href="#p-über"');
    // A malformed escape is left as written.
    expect(html).toContain('href="#%E0%A4"');
  });

  it("get unique ids", async () => {
    const html = await renderMarkdown("## Usage\n\n## Usage");
    expect(html).toContain('id="usage"');
    expect(html).toContain('id="usage-1"');
  });

  it("slugify like GitHub", () => {
    expect(slugify("OSC 133: freminal's marks")).toBe("osc-133-freminals-marks");
    expect(slugify("  Spaces  ")).toBe("spaces");
  });
});

describe("tables", () => {
  it("scroll inside a focusable, labelled frame", async () => {
    const html = await renderMarkdown("| a | b |\n| - | - |\n| 1 | 2 |");
    expect(html).toMatch(
      /^<div class="table-scroll" tabindex="0" role="region" aria-label="Table"><table>/,
    );
  });
});

describe("code", () => {
  it("is highlighted with palette classes and no inline styles", async () => {
    const html = await renderMarkdown("```toml\n[font]\nsize = 12.0 # points\n```");

    expect(html).toMatch(/^<pre class="code-block" tabindex="0" data-language="toml"><code>/);
    expect(html).not.toContain("style=");
    expect(html).toMatch(/class="hl-[a-z0-9]+[^"]*">12\.0<\/span>/);
    expect(html).toMatch(
      /class="hl-overlay2[^"]*"># points<\/span>|class="hl-overlay2[^"]*">#<\/span>/,
    );
  });

  it("in an unknown language, or none, is shown plain in the same frame", async () => {
    for (const fence of ["```not-a-language", "```"]) {
      const html = await renderMarkdown(`${fence}\n<b>x</b>\n\`\`\``);
      expect(html).toBe(
        '<pre class="code-block" tabindex="0"><code>&#x3C;b>x&#x3C;/b></code></pre>',
      );
    }
  });

  it("keeps every line of the source", async () => {
    const pre = await highlightCode("a = 1\nb = 2\n\nc = 3", "toml");
    const text = JSON.stringify(pre)
      .match(/"value":"([^"]*)"/g)
      ?.map((v) => v.slice(9, -1))
      .join("");
    expect(text).toBe("a = 1\\nb = 2\\n\\nc = 3");
  });
});

describe("the palette mapping", () => {
  const scss = readFileSync(
    fileURLToPath(new URL("../../styles/_flavors.scss", import.meta.url)),
    "utf8",
  );
  const palettes = paletteFromScss(scss);

  it("reads both flavours from _flavors.scss", () => {
    expect(palettes.get("mocha")?.get("#cba6f7")).toBe("mauve");
    expect(palettes.get("latte")?.get("#8839ef")).toBe("mauve");
    expect(palettes.get("mocha")?.size).toBe(26);
    expect(palettes.get("latte")?.size).toBe(26);
  });

  it("gives every token the same Catppuccin colour in Mocha and Latte", async () => {
    // The site colours tokens by name and lets the theme pick the value, which
    // is only faithful if Shiki's two Catppuccin themes agree on the name for
    // every token. Checked across the languages freminal's docs use.
    const samples = {
      toml: '[font]\n# comment\nfamily = "x"\nsize = 12.0\nligatures = true\n[[a.b]]\nx = 2026-01-01',
      bash: 'set -e\nfor i in $(seq 1 3); do echo "$i" | grep -v x > /dev/null; done\nexport A=b # c',
      rust: "/// doc\n#[derive(Debug)]\npub struct A<'a> { x: &'a str }\nfn main() { let v = vec![1u8]; }",
      json: '{"a": [1, true, null, "s"]}',
      nix: "{ pkgs, ... }: { programs.freminal = { enable = true; }; inherit (pkgs) lib; x = ./p; }",
      yaml: 'a: 1\nb: [x, "y"]\n# c',
      diff: "--- a\n+++ b\n@@ -1 +1 @@\n-x\n+y",
    } satisfies Partial<Record<BundledLanguage, string>>;
    const langs = Object.keys(samples) as Array<keyof typeof samples>;
    const shiki = await createHighlighter({
      themes: ["catppuccin-mocha", "catppuccin-latte"],
      langs,
    });
    const colourOf = (token: ThemedTokenWithVariants, flavour: string): string =>
      token.variants[flavour]?.color?.toLowerCase() ?? "";

    for (const lang of langs) {
      const code = samples[lang];
      const lines = shiki.codeToTokensWithThemes(code, {
        lang,
        themes: { mocha: "catppuccin-mocha", latte: "catppuccin-latte" },
      });
      for (const token of lines.flat()) {
        const mocha = palettes.get("mocha")?.get(colourOf(token, "mocha"));
        const latte = palettes.get("latte")?.get(colourOf(token, "latte"));
        expect(latte, `${lang}: ${JSON.stringify(token.content)}`).toBe(mocha);
        expect(mocha, `${lang}: ${JSON.stringify(token.content)}`).toBeDefined();
        if (mocha !== "text") {
          expect(tokenColourName(token)).toBe(mocha);
        }
      }
    }
  });
});

describe("renderInline", () => {
  it("unwraps a single paragraph", async () => {
    expect(await renderInline("Set `size` in **points**.")).toBe(
      "Set <code>size</code> in <strong>points</strong>.",
    );
  });

  it("keeps several paragraphs as they are", async () => {
    expect(await renderInline("One.\n\nTwo.")).toBe("<p>One.</p>\n<p>Two.</p>");
  });
});

describe("plainText", () => {
  it("drops Markdown markers and link targets", () => {
    expect(plainText("Sets `d=` and [the spec](https://x.org) **now**.")).toBe(
      "Sets d= and the spec now.",
    );
  });
});

describe("markdownHeadings", () => {
  it("gives headings with inline HTML or code the id the renderer gives them", async () => {
    // The renderer shows raw HTML as literal text, so it is part of the slug.
    const source =
      "## Install with Nix <em>flakes</em>\n\n## Using `nix run`\n\n## [Plain](https://x.org) heading\n";
    const html = await renderMarkdown(source);
    const rendered = [...html.matchAll(/<h[1-6] id="([^"]+)"/g)].map((m) => m[1]);
    expect(markdownHeadings(source).map((h) => h.id)).toEqual(rendered);
    expect(rendered[1]).toBe("using-nix-run");
    expect(rendered[2]).toBe("plain-heading");
  });

  it("gives every heading of a real page the id the renderer gives it", async () => {
    const site = loadSiteData(
      fileURLToPath(new URL("../../../test/fixtures/site-data", import.meta.url)),
    );
    const stable = site.stable;
    expect(stable).not.toBeNull();
    for (const doc of stable?.docs ?? []) {
      if (stable === null) {
        break;
      }
      const html = await renderMarkdown(doc.body, {
        resolveLink: siteLinkResolver("/docs", "docs", pageSlugs(stable)),
      });
      const rendered = [...html.matchAll(/<h[1-6] id="([^"]+)"/g)].map((m) => m[1]);
      expect(
        markdownHeadings(doc.body).map((h) => h.id),
        doc.slug,
      ).toEqual(rendered);
    }
  });
});
