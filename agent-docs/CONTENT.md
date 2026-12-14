# Content

## What is written here

Only the presentation: layout, navigation, styling, page templates, and the
landing page's marketing copy. That copy is the one piece of prose written in
this repository, adapted from freminal's README.

Everything that describes freminal itself is published by freminal and
rendered here:

| Fact                               | Written in freminal                 |
| ---------------------------------- | ----------------------------------- |
| User documentation                 | `docs/*.md`                         |
| Configuration options and defaults | doc comments on the config types    |
| Default keybindings                | the binding map                     |
| Themes                             | the theme registry                  |
| Command line                       | the argument parser                 |
| Escape sequences and concept pages | `docs/vt/`                          |
| Changelog                          | `changelog/` and `changelog.d/`     |
| Downloads                          | the release assets and `SHA256SUMS` |

If the site says something wrong about freminal, fix it in the freminal
repository. The next data sync brings the fix here. Do not patch the rendered
text, and never edit `freminal-data/`.

## Writing the landing copy

- Describe what freminal is and why someone would use it. Claims about
  features must be true of the current stable release; link to the generated
  pages for detail rather than restating it.
- No task numbers, plan references or issue numbers.
- Keep it short and scannable: the docs carry the detail.

## Placeholder pages

Until their generated pages exist, Docs, VT reference, Download and Changelog
are "coming soon" pages built from `src/components/ComingSoon.astro`. Each is
replaced by its real route; nothing links to anything deeper in the meantime.

## Links

- Internal links are root-relative (`/download`).
- External links open in a new tab with `rel="noopener noreferrer"` and a
  visually hidden "(opens in a new tab)". The nav does this through
  `isExternal` in `src/utils/nav.ts`, and an end-to-end test checks every
  `https://` link on the page.
- The navigation is data in `src/utils/nav.ts`: GitHub
  (`https://github.com/fredsystems/freminal`) and Discord
  (`https://discord.freminal.com`) are its external entries.

## Images

- `public/favicon.svg` is freminal's icon mark (from freminal's
  `assets/source/freminal-icon-mark.svg`), used as the favicon and the header
  logo. It carries its own dark badge, so it reads on both themes.
- `public/og-image.png` is freminal's `assets/logo.png`, the social preview.
  It has an opaque white background, which is why it is not the header logo.

Copy a changed logo from freminal rather than editing it here.
