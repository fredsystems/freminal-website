# Architecture

## Who owns what

freminal.com is generated from freminal, not written alongside it. The split
is strict:

| Lives in the freminal repository            | Lives here                         |
| ------------------------------------------- | ---------------------------------- |
| Configuration options, defaults, docs       | Layout, navigation, styling        |
| Default keybindings                         | Page templates and data transforms |
| Themes (the real palettes)                  | The landing page's marketing copy  |
| Command line reference                      | nginx, the container, CI           |
| Escape-sequence reference and concept pages | Tests of all of the above          |
| Changelog                                   |                                    |
| User documentation (`docs/*.md`)            |                                    |
| Release assets and their SHA-256 sums       |                                    |

Everything in the left column changes in the same freminal pull request as the
code it describes, so the site cannot drift from the program. If a page here
is wrong about freminal, the fix is in freminal; the next sync brings it here.

## How the data arrives

1. freminal's CI runs `cargo xtask site-data`, which writes a versioned
   `site-data` bundle (JSON and markdown). Release and nightly builds attach
   it to the GitHub release as `site-data.tar.gz`, alongside `SHA256SUMS`.
2. freminal then sends a `repository_dispatch` to this repository.
3. The data sync workflow (`sync-data.yaml`) runs `scripts/sync/main.ts`,
   which picks the release (the dispatched one, or the channel's newest with
   a bundle), checks the bundle's SHA-256 against the release's `SHA256SUMS`
   and the dispatch payload, refuses any archive entry that is not a file or
   directory under `site-data/` with plain ASCII names, checks the manifest's schema version,
   channel and tag, and replaces `freminal-data/stable/` or
   `freminal-data/nightly/`. It writes `freminal-data/<channel>.lock.json`
   (`{commit, sha256, tag}`); a run whose release and hash match the lock
   does nothing. Each channel is synced independently: one that fails is
   reported and fails the run, but does not stop the other.
4. The workflow builds the site with the new data (a failure commits
   nothing), commits each channel as the sync GitHub App
   (`data: sync <channel> <tag>`), and makes up to three attempts to rebase
   onto `main` (building again if it moved) and push with the App's token. A daily run of the same workflow catches a missed dispatch,
   and a manual run re-syncs a channel or rolls it back to an older tag. A
   repository variable (`FREMINAL_STABLE_PIN`, `FREMINAL_NIGHTLY_PIN`) pins a
   channel to one release until it is cleared.
5. That push triggers `deploy.yaml`, which builds and publishes a new image.

The sync's logic is in `scripts/sync/` with unit tests; the procedures
(re-running, rolling back, reading a failure) are in the `freminal-data-sync`
skill (`.opencode/skills/`). Before the first release with a bundle,
`freminal-data/` holds only its README. Nothing under it is ever edited by
hand, and the pre-commit fixers exclude the synced files so their bytes match
the recorded hash.

There are two channels and no per-version archive: stable at `/docs/…`,
nightly at `/nightly/docs/…`.

## Reading the data

`src/data/site-data.ts` loads both channels once per build and exports
`siteData`; every data page imports it. The logic is in
`src/utils/site-data/`, unit-tested:

| File          | Does                                                                    |
| ------------- | ----------------------------------------------------------------------- |
| `schemas.ts`  | Zod schemas mirroring freminal's output types, `schema_version` 1 and 2 |
| `load.ts`     | Reads and validates a channel; the `FREMINAL_DATA_DIR` override         |
| `channels.ts` | Which channels get pages, and their URL prefixes                        |

The schemas mirror `xtask/src/site_data/output.rs` in freminal field for
field. Every object is strict, so a field the site does not know fails the
build, and nullable fields are `null`, never absent. Version 2 differs from 1
only in `config.json`, which adds each option's first release (`since`), its
places in the Settings window and its Home Manager path; the manifest's
`schema_version` picks which `config.json` schema applies. Both are read,
because a channel keeps the version it was synced with until the next sync.
The configuration reference shows the version 2 fields when the data has
them, and nothing in their place for version 1 data. Beyond the schemas, the
loader checks what freminal's own checks guarantee (unique ids, every VT
reference names a known source, every linked concept has a page, the docs
front matter), so a damaged bundle fails here rather than rendering badly.
When freminal changes the bundle, the schemas change in step; see freminal's
`freminal-site-data` skill.

### Where the data is read from

The loader reads `freminal-data/` unless the environment variable
`FREMINAL_DATA_DIR` names another directory (relative to the project root, or
absolute). The image build sets nothing, so production always renders what
the sync committed. The unit tests and the end-to-end suite read the fixture
bundle in `test/fixtures/site-data/` (Playwright sets the variable in
`playwright.config.ts`). For local development against real data:

```bash
FREMINAL_DATA_DIR=test/fixtures/site-data npm run dev
```

### Missing data

A channel whose directory is absent or empty is simply not there; a channel
that is present must be a complete, valid bundle. What gets built:

| Data present | Built                                                                   |
| ------------ | ----------------------------------------------------------------------- |
| Both         | Everything                                                              |
| Nightly only | Nightly pages; stable pages and `/v1/latest.json` are omitted           |
| Neither      | The section pages, saying the documentation arrives with the first sync |

The section pages linked from the navigation (`/docs`, `/docs/vt`,
`/download`, `/changelog`) always exist. Without stable data they point at the
nightly pages; without any data they show the "arrives with the first data
sync" state. Neither case fails the build, so CI and the image stay green
before the first sync.

While a stable channel exists, the nightly pages are `noindex`, have no
canonical URL, are left out of the sitemap (`astro.config.mjs`) and out of
the search index, so neither search engines nor the site's search show every
page twice. Before the first stable bundle they are the only docs and are
indexed like any other page.

## Markdown

The docs pages, the concept pages, the VT descriptions, the changelog and the
configuration descriptions are Markdown written in freminal.
`src/utils/markdown.ts` renders them at build time with unified, remark and
rehype (remark-parse, remark-gfm, remark-rehype, rehype-sanitize,
rehype-stringify), plus Shiki for code. Why this pipeline:

- It is the ecosystem Astro's Markdown support was built on, and every piece
  is a small, widely used library; Astro 7's own default processor
  (Sätteri) is new, takes Markdown files rather than strings, and gives no
  control over raw HTML.
- It works on a syntax tree, so the site can refuse raw HTML structurally:
  HTML in the source becomes text before it becomes HTML, then the result is
  sanitised with GitHub's schema (which also drops `javascript:` URLs). A
  string-based renderer such as `marked` would need its output scrubbed
  afterwards instead. freminal's `site-data` already refuses HTML in published
  text; the site does not rely on it.
- Links, headings and code are rewritten on the tree: relative `.md` links
  resolve to the page the site builds (`src/utils/links.ts`), and a link that
  resolves to nothing fails the build; external links get the
  `ExternalLink.astro` treatment; headings shift under the page's `h1` and get
  ids; tables scroll in their own frame; images (the CSP allows none from
  elsewhere) become links.

Shiki tokenises code with its Catppuccin Mocha and Latte themes, and the two
agree on the Catppuccin colour name of every token (a unit test checks this
for the languages the docs use). Each token gets a class naming that colour
(`hl-mauve`); `src/styles/_code.scss` colours it from the theme's `--code-*`
tokens, so a theme switch recolours code with no script, and the CSP needs no
inline styles. The `--code-*` tokens are the palette moved just far enough
from the code surface to reach WCAG AA (`_contrast.scss`): Mocha's accents are
unchanged, Latte's yellow, peach and the like are darkened.

The theme previews (`ThemePreview.astro`) are the one place a colour that is
not the site's reaches the page: each is an inline SVG whose `fill`
attributes are the theme's palette from `themes.json`. Presentation
attributes are not inline styles, so the CSP stays `style-src 'self'`, and the
colours are freminal's data, never the site's tokens. They are pictures of a
terminal (`role="img"` with a title), not text the site sets.

`/v1/latest.json` is the update feed freminal's in-app update check reads, in
the response format of freminal's `PLAN_18_UPDATE_MECHANISM.md`
(`src/utils/update-feed.ts`, whose Zod schema the unit and end-to-end tests
validate it against). It comes from the stable manifest and `assets.json`;
`sha256sums_url` is built from the tag, `release_notes_url` is the site's
changelog page for the version (or the GitHub release when the changelog has
none, as for a pre-release), and `published_at` is the release commit's date
in UTC, the only date the bundle carries. A stable bundle without a tag or
`assets.json` fails the build rather than publishing a feed with nothing to
download.

The changelog is rendered once per build in `src/data/changelog.ts` and
shared by the changelog pages and the Atom feed (`src/pages/[feed].xml.ts`, a
dynamic route only so that it can be omitted when there is nothing to
syndicate). Released versions come from the stable data (the nightly's
before the first stable bundle); "Unreleased" comes from the nightly.

Every rendered fragment goes inside `Prose.astro` (the `prose` class in
`src/styles/_prose.scss`).

## Build pipeline

`npm run build` is `astro check && astro build`:

- `astro check` is the type gate. The shared `tsc` pre-commit hook is off
  because it cannot parse `.astro` files; see the comment in `flake.nix`.
- `astro build` emits fully static HTML into `dist/` (`output: "static"`,
  `build.format: "directory"`), plus the sitemap.

Data that breaks the site's schemas fails the build, and because the
Dockerfile runs the same build, it fails the image too. A broken bundle never
deploys.

## Routing

Each route is a file under `src/pages/`. Directory format means
`/download` is `dist/download/index.html`; nginx resolves it with
`try_files $uri $uri/index.html $uri/ =404`, so extensionless URLs work with no
redirect. Unknown paths get `src/pages/404.astro` with a real 404 status.

Channel-aware pages live under `src/pages/[...channel]/`: the rest parameter
is `undefined` for stable (so `/docs/…`) and `nightly` for `/nightly/docs/…`.
Each route's `getStaticPaths` builds one page per present channel; the
section index pages also build the stable path without stable data, to point
at the nightly pages or show the no-data state.

| Route                                   | Page                                                   |
| --------------------------------------- | ------------------------------------------------------ |
| `/`                                     | Landing page                                           |
| `/download`                             | Both channels' files, install guide link, verification |
| `/changelog`                            | Unreleased (nightly), then every release               |
| `/changelog/<version>`                  | One release                                            |
| `/changelog.xml`                        | Atom feed; built only when a release exists            |
| `/v1/latest.json`                       | Update feed; built only with stable data               |
| `/[...channel]/docs`                    | Guides and references for a channel                    |
| `/[...channel]/docs/<slug>`             | One page of `docs/*.md`                                |
| `/[...channel]/docs/config`             | Every configuration option                             |
| `/[...channel]/docs/keybindings`        | Default shortcuts, `Ctrl+` and `⌘` forms               |
| `/[...channel]/docs/themes`             | Every theme, drawn as a terminal                       |
| `/[...channel]/docs/cli`                | The command line                                       |
| `/[...channel]/docs/vt`                 | VT overview: totals, families, concepts                |
| `/[...channel]/docs/vt/all`             | Every entry, by family, status and importance          |
| `/[...channel]/docs/vt/<id>`            | One entry, with its sources resolved                   |
| `/[...channel]/docs/vt/concepts/<slug>` | One concept page                                       |

Generated references live directly under the docs root (`/docs/config`,
`/docs/keybindings`, `/docs/themes`, `/docs/cli`, `/docs/vt`); freminal's own
configuration reference links to `/docs/keybindings/`, which fixes that
scheme. The loader refuses a docs page with one of those slugs, so a guide
can never collide with a reference, and a sequence id of `all` or `concepts`. Site paths written in freminal's Markdown
(`/docs/…`) stay in the channel being read: on a nightly page they point
under `/nightly/docs/`.

`e2e/static-server.ts` mirrors nginx's routing for the end-to-end suite and
sends nginx.conf's Content-Security-Policy, so the browser enforces the real
policy during tests. If the `try_files` directive changes, change the test
server too.

## Navigation

`src/utils/nav.ts` holds the nav items and the rule for which one is current
(longest path-segment match, so `/docs/vt/…` marks "VT reference" and not
"Docs"; nightly pages mark their stable item). `Nav.astro` renders it. There
is no hamburger menu, because it would need JavaScript; the links wrap.

## The two scripts

`src/theme/theme-script.js` is inlined into `<head>` by `BaseLayout.astro`
with a `?raw` import, so the page carries the file's exact bytes. It applies a
stored theme before first paint and wires the theme toggle. The CSP allows it
by hash; see `THEMING.md`.

Search is the other. `npm run build` runs Pagefind over `dist/` after Astro,
writing the index, its module, its web worker and its WebAssembly engine to
`dist/pagefind/`. Pagefind indexes only the `<main>` of pages marked
`data-pagefind-body`: every real page except the 404 and, while a stable
channel exists, the nightly copies (which would duplicate every result).
`public/search.js`, loaded as a module on every page, un-hides the search box
in the header (`Search.astro`), loads Pagefind on first use and lists the best
matches under the box. It builds the results as DOM nodes (Pagefind's
excerpts are parsed in an inert document and copied as text and `<mark>`
only) and never sets an inline style. Without JavaScript the box stays
hidden.

Pagefind needs two additions to the CSP, and only these: `'self'` in
`script-src`, because the search module, the dynamically imported Pagefind
module and its worker are files on this origin (a hash cannot allow a
dynamically imported module), and `'wasm-unsafe-eval'`, which lets
WebAssembly compile and allows no JavaScript `eval`. The theme script stays
the only inline script, by hash; `csp.test.ts` pins every directive and
refuses `'unsafe-inline'`, `'unsafe-eval'`, wildcards and `data:` or `blob:`
in `script-src`.

## Container

Two stages:

1. `node:26-alpine` (digest-pinned) runs `npm ci` (no install scripts) and
   `npm run build`. It copies `freminal-data/` from the build context; the
   image build has no network access to freminal or GitHub.
2. `nginx/nginx-unprivileged` (digest-pinned) serves `dist/` as UID 101 on
   port 8080, with `nginx.conf` as its server config.

At runtime the container depends on nothing: no API calls, no database, no
writable paths. It runs as
`docker run --read-only --tmpfs /tmp --cap-drop ALL -p 8080:8080`, behind the
maintainer's front nginx, which terminates TLS. `/healthz` answers `ok` for
the health check.

`nginx.conf` keeps every `add_header` at server level (a location with its own
`add_header` would silently drop the security headers) and computes
`Cache-Control` through a `map`: HTML always revalidates, `/_astro/` assets
are immutable, root images get thirty days.

## CI

`ci.yaml` runs on every pull request and merge-queue entry. Its jobs:

| Job                            | Runs                                                       |
| ------------------------------ | ---------------------------------------------------------- |
| `Pre-commit hooks`             | `pre-commit run --all-files` in the `default` dev shell    |
| `Types, lint and unit tests`   | `npm ci`, `check`, `lint`, `format:check`, `test:coverage` |
| `End-to-end and accessibility` | `npm ci`, `npm run test:e2e` in the `e2e` dev shell        |
| `Container image`              | `docker/build-push-action` with `push: false`              |
| `CI Success`                   | Fails unless every job above succeeded                     |

**`CI Success` is the one required check.** A new CI step goes inside one of
these jobs, or a new job goes into `CI Success`'s `needs`; a job outside both
can fail while everything merges. The e2e job runs in the flake's `e2e` shell,
so CI uses the same Node and Playwright browsers as a local run. The image job
builds what `deploy.yaml` would push, so a broken Dockerfile fails the pull
request rather than the deploy.

`deploy.yaml` runs on every push to `main` (and by `workflow_dispatch`): it
pushes the image to GHCR as `latest` and the full commit SHA, with an SBOM,
provenance and a signed attestation.

`sync-data.yaml` is the data sync described in "How the data arrives". Its
`GITHUB_TOKEN` is read-only; it pushes with a token minted from the sync App
(`SITE_SYNC_CLIENT_ID`, `SITE_SYNC_APP_PRIVATE_KEY`), only when a channel
changed, so runs with nothing to sync need no App. Its secrets and its trust
rest on three things:

- The job runs in the `site-sync` environment, which only `main` may use, and
  the App's private key is a secret of that environment, so a run on any
  other branch never receives it. The workflow's off-`main` guard step is
  defence in depth, not the protection.
- The App token never shares a step with `npm ci` or the build (third-party
  code): rebasing and rebuilding run in steps without it
  (`scripts/sync/rebase-and-build.sh`), and only the push steps receive it,
  as a one-shot `http.extraheader`, never in a remote URL or the git config.
- Concurrency is one group per channel plus one for the schedule. GitHub
  keeps only one pending run per group, so a pending run can be dropped when
  a newer one queues; the daily schedule recovers it within 24 hours. Runs in
  different groups may push at once, and the rebase-and-push retries absorb
  that.

`update-flakes.yaml` updates the flake inputs, one pull request per root input
with automerge, through `fredsystems/flake-update-action`. It has only
`workflow_dispatch`: the fleet scheduler (github-ci-exporter in
fredsystems/nixos) dispatches it, so it has no `schedule:` of its own. It opens
its pull requests with the `PAT` secret, because a pull request opened by
`GITHUB_TOKEN` triggers no workflows and so would never get `CI Success`.

Every action is pinned to a commit SHA with its exact tag in a comment.
