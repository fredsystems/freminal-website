# Testing

Every change carries tests for what it changes, and a bug fix carries a
regression test that fails without the fix. Break-check a new test: undo the
change it covers, watch it fail, restore it.

## Type checking

`npm run check` (`astro check`) type-checks TypeScript and `.astro` files
under `astro/tsconfigs/strictest`. It must report 0 errors, 0 warnings and
0 hints. It also runs as the first half of `npm run build`, so the image build
fails on a type error.

## Unit tests

Vitest, in `src/**/__tests__/*.test.ts` and `scripts/**/__tests__/*.test.ts`
(the `include` in `vitest.config.ts` keeps the Playwright specs out). Run
`npm test`, or `npm run test:coverage` for the thresholds CI enforces on
`src/utils/` and `scripts/sync/` (except `main.ts`, which is only I/O).

| Test                                         | Guards                                                          |
| -------------------------------------------- | --------------------------------------------------------------- |
| `utils/__tests__/csp.test.ts`                | The CSP hash matches `theme-script.js`; the policy stays strict |
| `utils/__tests__/nav.test.ts`                | Nav items, external links, the current-section rule             |
| `styles/__tests__/theme.test.ts`             | The compiled `[data-theme]` and `prefers-color-scheme` contract |
| `utils/site-data/__tests__/load.test.ts`     | The schemas accept the fixture and refuse every kind of damage  |
| `utils/site-data/__tests__/channels.test.ts` | The missing-channel rule and the channel URL prefixes           |
| `scripts/sync/__tests__/*.test.ts`           | The data sync's selection, hash, archive and manifest checks    |

Pure logic belongs in `src/utils/` so it can be tested here; components stay
thin and are covered end to end.

## The fixture bundle

`test/fixtures/site-data/` holds a `stable/` and a `nightly/` channel generated
by `cargo xtask site-data` from freminal, so the tests render real data rather
than hand-written samples. The stable channel's `assets.json` lists dummy
files with their real hashes, under each channel's own tag. The unit tests read it directly, and the
end-to-end suite builds the site from it (`FREMINAL_DATA_DIR` in
`playwright.config.ts`).

Each channel's `docs/` holds freminal's real user documentation, which the
docs tests use for highlighting, tables, links between pages and sections,
and the download page's link to the install guide's Nix section. The one
exception is `stable/docs/raw-html-fixture.md`, a hand-written page with raw
HTML: freminal refuses raw HTML in published text, so its real pages can never
show that the site renders raw HTML as text and never runs it. Keep that page
when regenerating the fixture; the page explains itself in its body. A nightly
page with no stable counterpart (the real channels publish the same pages) is
covered by the unit tests, not a fixture page.

Otherwise treat it like `freminal-data/`: regenerate it from freminal rather
than editing it, so it stays a true sample of the bundle. The pre-commit fixers
exclude it, and every `test/fixtures/site-data-*/` fixture, for the same
reason. When the bundle's shape changes, regenerate it in the same pull
request as the schema change.

The fixture above is `schema_version` 1. `test/fixtures/site-data-v2/` holds a
real `schema_version` 2 bundle from freminal as its `nightly/` channel (a
local build, so its manifest has no tag and it has no `assets.json`), and
links its `stable/` to the version 1 fixture's: one site with both formats,
as between the first version 2 nightly and the first version 2 release. While
the site reads both versions, keep both fixtures; when it stops reading
version 1, regenerate the main fixture and delete the other.

## End-to-end and accessibility

Playwright, in `e2e/`, on desktop Chrome and a Pixel 5 viewport. Run it in the
e2e shell, which supplies nixpkgs' browsers:

```bash
nix develop .#e2e --command npm run test:e2e
```

`@playwright/test` must be the same version as nixpkgs' `playwright-driver`,
or Playwright reports "Executable doesn't exist". The `playwright-core`
override in `package.json` moves with it. Renovate leaves both for review.

The suite builds the site four times (see `SITES` in `e2e/server.ts`): from
the full fixture into `dist/`, with channels missing into `dist-nightly-only/`
(from `test/fixtures/site-data-nightly-only/`, symlinks to the fixture's
nightly files except `assets.json`, so it also covers a bundle without a file
list) and `dist-empty/` (from a path that does not exist), and with both
bundle schema versions into `dist-schema-v2/` (from
`test/fixtures/site-data-v2/`). `e2e/build-variants.ts` makes the extra three.
It serves each build on its own port with `e2e/static-server.ts`, a foreground
server that mirrors nginx's routing and sends nginx.conf's real
Content-Security-Policy. Playwright owns its lifecycle; `astro preview` is not
used because it daemonises on some machines and not others.

| Spec                    | Covers                                                                                                                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `site.spec.ts`          | One inline script (its hash matches the CSP) and `/search.js`, nothing else; usable with JavaScript off; nav, every internal link resolves, every external link opens a new tab, 404, skip link, 320px layout, 44px targets |
| `landing.spec.ts`       | The landing page and the facts it takes from the data                                                                                                                                                                       |
| `download.spec.ts`      | Both channels, platforms in order, files, hashes, SHA256SUMS, Nix                                                                                                                                                           |
| `docs.spec.ts`          | Docs index and pages, raw HTML shown and never run, links, highlighting per theme, nightly banners                                                                                                                          |
| `references.spec.ts`    | Configuration (and its version 2 provenance), keybindings (both forms), themes, command line                                                                                                                                |
| `vt.spec.ts`            | VT overview, full table, sequence pages and their sources, concept pages                                                                                                                                                    |
| `changelog.spec.ts`     | Unreleased then releases, version pages, the Atom feed parsed by the browser                                                                                                                                                |
| `update-feed.spec.ts`   | `/v1/latest.json` validated against the update check's format                                                                                                                                                               |
| `search.spec.ts`        | Pagefind search under the real CSP, nightly copies left out, no inline styles                                                                                                                                               |
| `missing-data.spec.ts`  | The site built with nightly data only, and with none: section pages, omitted pages and feeds, links, axe in both themes                                                                                                     |
| `theme.spec.ts`         | Toggle states, persistence, pre-paint application, junk values, no-JavaScript fallback                                                                                                                                      |
| `accessibility.spec.ts` | axe (WCAG 2.1 A and AA) on every route in both themes                                                                                                                                                                       |

Routes live in `e2e/routes.ts`, one page of every kind; a new kind of page is
covered by adding one of it there, which puts it under axe in both themes and
under every site-wide check.

CI runs the suite the same way, in the `e2e` dev shell
(`nix develop .#e2e --command bash -c 'npm ci && npm run test:e2e'`), in the
`End-to-end and accessibility` job of `ci.yaml`.

## CI

Every job above is part of `ci.yaml`, and its aggregate job `CI Success` is
the only required check: it fails unless pre-commit, the unit tests, the
end-to-end suite and the image build all succeeded.

## Pre-commit

`pre-commit run --all-files` runs the shared hook set from the flake: Biome,
Prettier, markdownlint, codespell, hadolint, actionlint, nixfmt, statix,
deadnix and the whitespace fixers. Never bypass it.

## The container

CI's `Container image` job builds the image on every pull request, but does
not run it. After changing the `Dockerfile` or `nginx.conf`, build the image
and run it as production does:

```bash
docker build -t freminal-website .
docker run -d --name freminal-website-local --read-only --tmpfs /tmp --cap-drop ALL \
  -p 8080:8080 freminal-website
curl -i http://localhost:8080/healthz
curl -i http://localhost:8080/
curl -i http://localhost:8080/no-such-page
curl -i http://localhost:8080/.git/config
docker rm -f freminal-website-local
```

Expect 200, 200, 404 and 404 (the last two the styled page), each with the
Content-Security-Policy header. The container runs detached so the checks can
run in the same shell; `docker rm -f` removes it afterwards.

## Flaky tests

A flaky test is a broken test. Find the cause; do not add retries, longer
timeouts or `test.skip`. Playwright runs with `retries: 0` everywhere and keeps
the trace of every failed test (`trace: "retain-on-failure"`); CI uploads them
with the HTML report.
