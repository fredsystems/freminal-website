# freminal.com website: agent guide

## Read this before making any changes

This repository is the source of [freminal.com](https://freminal.com), the
website for the [freminal](https://github.com/fredsystems/freminal) terminal
emulator. It is a static Astro site, served by an unprivileged nginx container.

The site's defining rule: **freminal owns the facts; this repository owns the
presentation.** Nothing that describes freminal's behaviour (configuration
options, keybindings, themes, command line, escape sequences, the changelog,
the user documentation) is written by hand here. It arrives as data in
`freminal-data/`, synced from freminal's releases and nightly builds, and the
site renders it. The landing page's marketing copy is the only hand-written
content. See `agent-docs/ARCHITECTURE.md`.

## Documentation map

| Document                     | Covers                                                    |
| ---------------------------- | --------------------------------------------------------- |
| `AGENTS.md` (this file)      | Standards, workflow, quality gates                        |
| `agent-docs/ARCHITECTURE.md` | The data split, how data arrives, build, routing, image   |
| `agent-docs/CONTENT.md`      | What may be written here, and where every other fact goes |
| `agent-docs/THEMING.md`      | Catppuccin themes, tokens, the toggle, the CSP hash       |
| `agent-docs/TESTING.md`      | Test strategy and what must be tested                     |
| `freminal-data/README.md`    | The synced data directory (never edited by hand)          |
| `freminal-data-sync` skill   | Re-running, rolling back and debugging the data sync      |

## Non-negotiable constraints

### Never edit `freminal-data/` by hand

Its contents are written only by the data sync workflow and must match the
bundle hash recorded in its lock files. To re-sync or roll back a channel, run
the workflow; the `freminal-data-sync` skill has the procedure. A wrong fact on the site is fixed in
the freminal repository, in the same pull request as the code it describes.

The build reads `freminal-data/` unless `FREMINAL_DATA_DIR` points elsewhere;
the tests point it at the fixture in `test/fixtures/site-data/`. The site must
build with either channel, or both, missing; see "Missing data" in
`agent-docs/ARCHITECTURE.md`.

### Two scripts, and no more

The site ships exactly two scripts:

1. The inline theme script in `src/theme/theme-script.js`, inlined by
   `BaseLayout.astro` and allowed by `nginx.conf`'s Content-Security-Policy
   through its SHA-256 hash. Editing that file means updating the hash in
   `nginx.conf` in the same commit; the unit and end-to-end tests fail until
   you do. The procedure is in `agent-docs/THEMING.md`.
2. Search: `public/search.js` and the Pagefind files it loads from
   `/pagefind/`, allowed by `script-src 'self' 'wasm-unsafe-eval'`. It is
   progressive enhancement; the search box is hidden without JavaScript.

No other JavaScript: no framework integration, no Astro `client:` directive,
no analytics, no third-party script. Every page must work with scripts
blocked. `'self'` in `script-src` is there for search alone; it is not a
licence to add scripts.

### Accessibility is a gate, not a goal

The site targets WCAG 2.1 AA and is audited by axe on every route in both
themes. Contrast failures fail the suite. Never introduce a colour by hex
outside `src/styles/`, and use the semantic tokens; see
`agent-docs/THEMING.md`.

### No summary documents

Do not create `PHASE_2_SUMMARY.md`, `IMPLEMENTATION_NOTES.md` or similar.
Documentation exists only if it is durable reference material. Explain _why_
in comments next to the code.

## Commands

Run everything inside the nix dev shell (`direnv allow`, or `nix develop`).

| Command                      | Purpose                                       |
| ---------------------------- | --------------------------------------------- |
| `npm run dev`                | Dev server with hot reload                    |
| `npm run build`              | `astro check` then `astro build` into `dist/` |
| `npm run check`              | Type gate (`astro check`)                     |
| `npm run lint`               | Biome, the same binary the hook runs          |
| `npm run format:check`       | Prettier over `.astro` files                  |
| `npm test`                   | Vitest unit tests, including the CSP hash     |
| `npm run test:coverage`      | Unit tests with coverage thresholds           |
| `npm run test:e2e`           | Playwright and axe; needs `nix develop .#e2e` |
| `pre-commit run --all-files` | Every lint hook                               |

The end-to-end suite needs the second dev shell, because the Playwright
browsers are a large closure kept out of the default one:

```bash
nix develop .#e2e --command npm run test:e2e
```

To check the container the way it runs in production:

```bash
docker build -t freminal-website .
docker run -d --name freminal-website-local --read-only --tmpfs /tmp --cap-drop ALL \
  -p 8080:8080 freminal-website
curl -i http://localhost:8080/healthz
docker rm -f freminal-website-local
```

The container runs detached so the `curl` checks can run in the same shell;
remove it when done.

## Code standards

### TypeScript

- Strict mode via `astro/tsconfigs/strictest`. No `any`; use `unknown` plus a
  type guard.
- Explicit return types on exported functions.
- `exactOptionalPropertyTypes` is on: an optional prop fed from optional data
  is declared `note?: string | undefined`.
- Pure logic lives in `src/utils/` with unit tests; components stay thin.
- `z` is imported from `astro/zod`, never from `astro:content`.

### Styling

- SCSS only. No Tailwind, no CSS-in-JS, no inline `style` attributes.
- Component styles live in the component's own `<style lang="scss">` block.
- Use the semantic tokens (`var(--color-surface)`), never a palette colour or
  a raw hex.
- Mobile first: base styles target 320px; add `min-width` breakpoints.
- Interactive targets are at least 44x44 CSS pixels (enforced by a test).
- Wrap any transition in `@media (prefers-reduced-motion: no-preference)`.

## Layout

```text
freminal-website/
├── freminal-data/       Synced from freminal releases; never edited by hand
├── src/
│   ├── components/      Astro components, one concept each
│   ├── layouts/         BaseLayout, the html shell and the inline script
│   ├── pages/           Routes
│   ├── styles/          Palette, theme tokens, reset, typography
│   ├── data/            site-data.ts: loads freminal-data/ once per build
│   ├── theme/           theme-script.js, the inline theme script
│   └── utils/           Pure, unit-tested logic (CSP, navigation, site data)
├── e2e/                 Playwright specs and the test server
├── test/fixtures/       A real site-data bundle the tests render
├── public/              Favicon, OpenGraph image, search.js (site search)
├── scripts/             generate-og-image.sh (regenerates public/og-image.png);
│                        sync/, the data sync's tested logic
├── .opencode/skills/    freminal-data-sync (the sync's procedures)
├── agent-docs/          Reference documentation
├── Dockerfile           node:26-alpine build, nginx-unprivileged serve
├── nginx.conf           Routing, caching, security headers, the CSP
└── flake.nix            Dev shells and pre-commit wiring
```

## CI

`ci.yaml` runs pre-commit, the type, lint and unit checks, the end-to-end
suite (in the `e2e` dev shell) and an image build on every pull request. Its
`CI Success` job is the single required check; a new job must be added to its
`needs`. `deploy.yaml` publishes the image from `main`; `sync-data.yaml`
syncs `freminal-data/` from freminal's releases and pushes it to `main` (see
the `freminal-data-sync` skill); `update-flakes.yaml` is dispatched by the
fleet scheduler. See `agent-docs/ARCHITECTURE.md`.

## Git

Use `--no-pager` for programmatic reads:

```bash
git --no-pager diff
git --no-pager log --oneline -10
```

The default branch is `main`. Work on a feature branch and merge by pull
request: the `no-commit-to-branch` pre-commit hook refuses local commits to
`main`. The data sync workflow pushes to `main` as the sync GitHub App, which
is the ruleset's only bypass actor.

Commits follow Conventional Commits. Never use `--no-verify`.

## Before you finish

1. `npm run check` reports 0 errors, 0 warnings, 0 hints.
2. `npm test` passes, and new logic has new tests.
3. `npm run lint` and `npm run format:check` are clean.
4. `pre-commit run --all-files` exits 0.
5. `nix develop .#e2e --command npm run test:e2e` passes, including axe in
   both themes.
6. If you touched `src/theme/theme-script.js`, `nginx.conf`'s hash matches.
7. No raw hex colour outside `src/styles/`.
8. If you fixed a bug, a regression test exists that fails without the fix.
9. `git --no-pager diff` reviewed.
