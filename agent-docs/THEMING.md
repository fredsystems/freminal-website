# Theming

The site has two themes, both Catppuccin: **Mocha** (dark) and **Latte**
(light). The reader picks one with the three-state toggle in the header, or
leaves it on **Auto**, which follows the operating system's
`prefers-color-scheme`.

## How a theme is chosen

The choice is made in CSS, from one attribute on `<html>`:

| `data-theme` on `<html>` | Theme                                   |
| ------------------------ | --------------------------------------- |
| `dark`                   | Mocha                                   |
| `light`                  | Latte                                   |
| absent                   | `prefers-color-scheme` decides ("Auto") |

`src/styles/main.scss` emits Mocha for `:root` and `[data-theme="dark"]`, Latte
for `[data-theme="light"]`, and Latte for `:root:not([data-theme])` inside
`@media (prefers-color-scheme: light)`. A browser that reports no preference
gets Mocha.

With JavaScript off, nothing ever sets the attribute, so the page follows the
system preference in plain CSS. That is the whole no-JavaScript behaviour.

## The toggle and the theme script

`src/components/ThemeToggle.astro` renders three radio inputs (Auto, Dark,
Light) in a `<fieldset hidden>`. Radios give a single tab stop, arrow-key
movement and "1 of 3" announcements with no ARIA.

`src/theme/theme-script.js` is the site's only inline script (the other,
search, is a file; see "The two scripts" in `ARCHITECTURE.md`). `BaseLayout.astro`
inlines its exact text into `<head>` (a `?raw` import), where it:

1. reads `localStorage["freminal-theme"]` (`"dark"`, `"light"`, or absent for
   Auto; anything else is treated as Auto);
2. sets or removes `data-theme` on `<html>` immediately, before the body is
   parsed, so a stored choice never flashes the other theme;
3. on `DOMContentLoaded`, checks the matching radio, wires the change
   handlers (Auto removes the stored value) and removes `hidden` from the
   toggle.

Without JavaScript the toggle stays hidden, because it could not work.

## The CSP hash, and how to update it

`nginx.conf`'s Content-Security-Policy allows scripts by one SHA-256 hash and
nothing else:

```text
script-src 'sha256-<base64 of SHA-256 of theme-script.js>'
```

Any change to `src/theme/theme-script.js`, including whitespace and comments,
changes that hash. To update it:

1. Edit `src/theme/theme-script.js`.
2. Run `npm test`. `src/utils/__tests__/csp.test.ts` fails and prints the
   expected `'sha256-…'` value.
3. Replace the hash in the `Content-Security-Policy` line of `nginx.conf` with
   that value.
4. Run `npm test` again, then `nix develop .#e2e --command npm run test:e2e`.
   The end-to-end suite hashes the script in the built HTML and serves pages
   with the real policy, so it also catches a build step that changed the
   inlined text.

Commit the script and `nginx.conf` together. Never widen `script-src`
(`'unsafe-inline'`, a host) to make a script work. Its `'self'` and
`'wasm-unsafe-eval'` are for search only.

## File layout

| File               | Contents                                                      |
| ------------------ | ------------------------------------------------------------- |
| `_flavors.scss`    | Mocha and Latte palettes, verbatim from Catppuccin; data only |
| `_theme.scss`      | `emit-flavor`: maps a palette to the semantic tokens          |
| `_tokens.scss`     | Spacing, radii, breakpoints, type stacks, motion (Sass vars)  |
| `main.scss`        | The `[data-theme]` and `prefers-color-scheme` selectors       |
| `_reset.scss`      | Baseline reset                                                |
| `_typography.scss` | Global type, links, code, `.visually-hidden`                  |

Never edit a value in `_flavors.scss`; change the mapping in `_theme.scss`.

## Semantic tokens

Components use only the semantic custom properties, never a palette colour or
a hex value, so both themes stay correct by construction. The single
exception is freminal's own theme palettes on the themes reference, which are
data drawn as pictures; see "Markdown" in `ARCHITECTURE.md`.

### Surfaces

| Token                   | Use                                   |
| ----------------------- | ------------------------------------- |
| `--color-band`          | Header and footer bands (crust)       |
| `--color-page`          | The page background (mantle)          |
| `--color-surface`       | Cards and code blocks (base)          |
| `--color-surface-hover` | Hover fill behind `--color-text` only |

Cards sit on `base`, not `surface0`: Catppuccin tunes its accents to clear
4.5:1 against `base`, and `surface0` misses AA in Latte.

### Text

| Token                | Use                                                  |
| -------------------- | ---------------------------------------------------- |
| `--color-text`       | Body text                                            |
| `--color-text-muted` | Secondary text; maps to `subtext1`, never `subtext0` |

`subtext0` fails AA for body-sized text in Latte.

### Roles

| Token                                                                  | Use                                          |
| ---------------------------------------------------------------------- | -------------------------------------------- |
| `--color-primary`                                                      | Links, focus ring, current-page marker       |
| `--color-primary-alt`                                                  | Link hover                                   |
| `--color-visited`                                                      | Visited links                                |
| `--color-on-primary`                                                   | Text on a filled primary control             |
| `--color-success`, `--color-warning`, `--color-danger`, `--color-info` | Status                                       |
| `--color-accent-*`                                                     | Decoration only (rules, borders), never text |

Latte's blue is darkened for links, because unmodified it fails AA against
`base`. Latte's peach (`--color-accent-warm`) reaches only 2.63:1, which is why
accents are never text.

## Verifying a change

- `npm test`: `src/styles/__tests__/theme.test.ts` compiles `main.scss` and
  checks the selector contract, and that both themes define the same tokens.
- `nix develop .#e2e --command npm run test:e2e`: axe audits every route in
  both themes, and `e2e/theme.spec.ts` covers the toggle, persistence,
  pre-paint application and the no-JavaScript fallback.
