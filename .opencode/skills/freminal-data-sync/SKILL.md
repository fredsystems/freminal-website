---
name: freminal-data-sync
description: Use ONLY when working in the freminal-website repository AND touching anything under `freminal-data/`, the data sync workflow (`.github/workflows/sync-data.yaml`) or its module (`scripts/sync/`), or when re-running a sync, pinning or rolling back a channel to another freminal release, or reading a failed "Sync freminal data" run. Codifies how `freminal-data/` arrives, that it is never edited by hand, the lock file, how to re-run or roll back a channel with `workflow_dispatch`, and what each refusal means.
---

# freminal-website: how `freminal-data/` arrives

`freminal-data/stable/` and `freminal-data/nightly/` hold freminal's published
facts (configuration, command line, themes, keybindings, changelog, the VT
reference, user docs). They are the extracted contents of the
`site-data.tar.gz` bundle freminal attaches to each release and nightly, and
only the "Sync freminal data" workflow writes them. freminal's side (what the
bundle holds, how it is built) is its `freminal-site-data` skill.

## The flow

1. freminal's `deploy.yaml` (stable tags) or `nightly.yml` attaches
   `site-data.tar.gz` and `SHA256SUMS` to the release, then sends a
   `repository_dispatch` (`freminal-site-data`, payload
   `{channel, tag, sha256}`) to this repository. A failed dispatch never fails
   freminal's release; the daily run catches up.
2. `sync-data.yaml` runs `scripts/sync/main.ts`, which, per channel:
   - validates every outside value (channel exactly `stable` or `nightly`, a
     tag of that channel's form, a 64-hex SHA-256);
   - selects the release: the one named, or the newest of the channel that
     has a bundle (stable: non-prerelease `v…` tags; nightly: prerelease
     `nightly-…` tags);
   - reads the release's `SHA256SUMS`, and on a dispatch refuses a hash that
     differs from the payload's;
   - stops if `freminal-data/<channel>.lock.json` already records that tag
     and hash;
   - downloads the bundle and checks its hash against `SHA256SUMS` (and the
     payload);
   - parses the archive itself and refuses any entry that is not a regular
     file or directory under `site-data/` (absolute paths, `..`, links,
     devices); only checked entries are written;
   - checks `manifest.json`: `schema_version` 1, the expected channel and tag;
   - replaces `freminal-data/<channel>/` and writes the lock.
3. The workflow runs `npm ci && npm run build` against the new data. If the
   build fails, nothing is committed.
4. It commits each changed channel as `freminal-site-sync[bot]`
   (`data: sync <channel> <tag>`), rebases onto `main` (rebuilding if `main`
   moved), and pushes with a token minted from the sync GitHub App
   (`SITE_SYNC_CLIENT_ID` variable, `SITE_SYNC_APP_PRIVATE_KEY` secret). The
   App is the `main` ruleset's bypass actor, and its push triggers
   `deploy.yaml`.

Triggers: the dispatch, a daily `schedule` (newest release of both channels,
or a channel's pin), and `workflow_dispatch` (one channel, optionally a tag).
Runs share one
concurrency group and queue, so two pushes never race. A channel with no
bundle yet logs a notice and succeeds.

The lock file is `{"commit", "sha256", "tag"}`: the release tag, the freminal
commit the bundle was built at (from its manifest) and the bundle's SHA-256.

## The rules

- **Never edit `freminal-data/` by hand**, nor its lock files. The pre-commit
  fixers exclude them so the bytes stay the bundle's. A wrong fact on the site
  is fixed in freminal, in the pull request that changes the code it
  describes, and arrives with the next sync.
- **The sync's checks are not relaxed to get data through.** A refusal means
  the bundle, the release or the input is wrong; fix that.
- **Logic lives in `scripts/sync/`, with unit tests**; the workflow only calls
  `main.ts`. Tests are offline: they inject a `ReleaseSource` and build
  archives byte by byte (`scripts/sync/__tests__/tar-builder.ts`).
- **Outside values never reach a `run:` line.** Payload and inputs pass
  through `env:` and are validated in `inputs.ts` before use.
- **A bundle schema change moves in step.** A new `schema_version` is refused
  until the site's Zod schemas (`src/utils/site-data/schemas.ts`) and
  `SCHEMA_VERSION` in `scripts/sync/state.ts` are updated in a pull request.

## Re-running a sync

Actions, "Sync freminal data", "Run workflow" on `main`, or:

```bash
gh workflow run sync-data.yaml -f channel=nightly
gh workflow run sync-data.yaml -f channel=stable
```

With no tag it takes the channel's newest release that has a bundle; if the
lock already matches, it does nothing. The workflow refuses to run on any
branch but `main`.

## Pinning or rolling back a channel

A channel is pinned by a repository variable holding a release tag:
`FREMINAL_STABLE_PIN` (a `v…` tag) or `FREMINAL_NIGHTLY_PIN` (a `nightly-…`
tag). Unset or empty means the channel follows its newest release.

1. Set the variable (Settings, "Secrets and variables", "Actions",
   "Variables"), or:

   ```bash
   gh variable set FREMINAL_STABLE_PIN --body v0.13.1
   ```

2. Run the workflow for the channel, which syncs the pinned release:

   ```bash
   gh workflow run sync-data.yaml -f channel=stable
   ```

3. To resume following the newest release, clear the variable
   (`gh variable delete FREMINAL_STABLE_PIN`) and run the workflow again, or
   let the next daily run catch up.

While a channel is pinned:

- the daily run syncs the pinned tag, not the newest;
- a dispatch for that channel with another tag is ignored, with a notice
  (`<channel> is pinned to <tag>; ignoring the dispatch for …`);
- a manual run with an explicit tag still applies that tag, with a warning
  that the pin decides the next scheduled run, which puts the pin back;
- a manual run without a tag syncs the pin.

The pinned release must belong to the channel and carry a bundle. A pin that
is not a valid tag of its channel fails every run before anything changes.
Prefer fixing forward in freminal; a pin is for holding a channel on a known
good release meanwhile.

## What a failure means

Every refusal is an `::error::data sync refused: …` annotation, and nothing
was committed.

| Message contains                                           | Meaning and fix                                                                                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `is neither "stable" nor "nightly"`, `is not a … tag`      | A dispatch payload or manual input is malformed. Check freminal's dispatch step or the inputs.                                |
| `repository variable FREMINAL_…_PIN is invalid`            | A pin is not a tag of its channel; correct or clear the variable.                                                             |
| `is not a SHA-256`                                         | The dispatch carried no or a malformed hash; check freminal's dispatch step.                                                  |
| `has no release tagged`                                    | The tag does not exist (or is not yet published). Check the spelling.                                                         |
| `is not a stable release` / `is not a nightly release`     | The tag is a draft, or in the other channel (a stable tag marked prerelease, or the reverse).                                 |
| `has no site-data.tar.gz`                                  | The requested release predates the bundle; pick a newer tag.                                                                  |
| `but no SHA256SUMS`, `SHA256SUMS has no line`, `malformed` | The release's checksum file is missing or broken; fix the release in freminal.                                                |
| `does not match the dispatch payload`                      | The release's files changed after the dispatch, or the payload is wrong. Investigate before re-running; do not override.      |
| `does not match SHA256SUMS`                                | A corrupt download or a replaced asset. Re-run once; if it repeats, treat the release as suspect.                             |
| `archive entry …` (link, device, `..`, outside)            | The bundle holds something it must not. Fix `cargo xtask site-data` in freminal; never loosen the check.                      |
| `schema_version`                                           | freminal changed the bundle format; update the site's schemas and `SCHEMA_VERSION` in step.                                   |
| `manifest is for channel` / `for tag`                      | The bundle was built with the wrong `--channel` or `--tag`; fix freminal's release job.                                       |
| `the lock file … is not`                                   | Someone edited a lock by hand; restore it from git history.                                                                   |
| The build step fails                                       | The site cannot render the new data. Fix the site's schemas or pages in a pull request, or the data in freminal, then re-run. |
| "Mint the sync App token" fails                            | The App's variable or secret is missing, or the App is not installed on this repository.                                      |
| The push is rejected                                       | The App is not the ruleset's bypass actor, or `main` moved between rebase and push; re-run.                                   |
| "Refuse to run off main"                                   | A manual run was started on another branch; start it on `main`.                                                               |

`no <channel> release has a site-data bundle yet` is a notice, not a failure:
that channel has nothing to sync yet.

## When to stop and ask

- A refusal you cannot explain from the table, especially a hash mismatch
  that repeats: the release may have been tampered with.
- A change that would loosen a check or let the workflow push without the
  build passing.
