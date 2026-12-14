import { fileURLToPath } from "node:url";
import { compile } from "sass";
import { describe, expect, it } from "vitest";

/**
 * The theme contract, checked on the compiled stylesheet rather than on the
 * Sass source, because what matters is the CSS the browser receives:
 *
 *   - `[data-theme="dark"]` (and bare `:root`) carry Mocha;
 *   - `[data-theme="light"]` carries Latte;
 *   - with no `data-theme`, `prefers-color-scheme: light` switches to Latte.
 *
 * The toggle and the inline theme script depend on exactly these selectors.
 */

const MAIN = fileURLToPath(new URL("../main.scss", import.meta.url));
const css = compile(MAIN, { style: "expanded" }).css;

/** Returns the body of the first `<prelude> { ... }` block, brace-matched. */
function blockAfter(source: string, prelude: string): string {
  const start = source.indexOf(`${prelude} {`);
  if (start === -1) {
    throw new Error(`no block for ${prelude}`);
  }

  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") {
      depth++;
    } else if (source[i] === "}") {
      depth--;
      if (depth === 0) {
        return source.slice(open + 1, i);
      }
    }
  }
  throw new Error(`unterminated block for ${prelude}`);
}

/** Parses `--name: value;` and `color-scheme: value;` declarations. */
function declarations(block: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of block.matchAll(/^\s*(--[\w-]+|color-scheme):\s*([^;]+);/gm)) {
    const [, name, value] = match;
    if (name !== undefined && value !== undefined) {
      result.set(name, value.trim());
    }
  }
  return result;
}

const dark = declarations(blockAfter(css, ":root,\n[data-theme=dark]"));
const light = declarations(blockAfter(css, "[data-theme=light]"));
const auto = declarations(
  blockAfter(blockAfter(css, "@media (prefers-color-scheme: light)"), ":root:not([data-theme])"),
);

describe("theme stylesheet", () => {
  it("emits Mocha for the dark theme and the bare :root default", () => {
    expect(dark.get("--flavor-name")).toBe('"mocha"');
    expect(dark.get("--color-base")).toBe("#1e1e2e");
    expect(dark.get("color-scheme")).toBe("dark");
  });

  it("emits Latte for the light theme", () => {
    expect(light.get("--flavor-name")).toBe('"latte"');
    expect(light.get("--color-base")).toBe("#eff1f5");
    expect(light.get("color-scheme")).toBe("light");
  });

  it("follows prefers-color-scheme only when no theme is chosen", () => {
    // Identical to the explicit light theme, so "auto" on a light system and
    // a stored "light" look the same.
    expect(auto).toEqual(light);
  });

  it("defines the same semantic tokens in both themes", () => {
    // A token missing from one theme silently inherits the other theme's
    // value, which is the classic way a light theme ends up with dark text on
    // a dark band.
    expect([...light.keys()].sort()).toEqual([...dark.keys()].sort());
    expect(dark.size).toBeGreaterThan(20);
  });

  it("carries no brand colours outside the palette", () => {
    expect(css).not.toMatch(/--brand-/);
  });
});
