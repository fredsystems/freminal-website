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
     `nightly-…` tags). The stable tag pattern also matches a pre-release
     tag such as `v0.13.2-beta.2`, on purpose: freminal's betas ship only as
     nightlies, so a `v*-beta` tag never reaches a stable release, and the
     non-prerelease rule keeps one out regardless;
   - reads the release's `SHA256SUMS`, and on a dispatch refuses a hash that
     differs from the payload's;
   - stops if `freminal-data/<channel>.lock.json` already records that tag
     and hash;
   - downloads the bundle (only from freminal's release download URLs, at
     most 64 MiB) and checks its hash against `SHA256SUMS` (and the payload);
   - parses the archive itself and refuses any entry that is not a regular
     file or directory under `site-data/` (absolute paths, `..`, links,
     devices), any path segment that is not a plain ASCII name
     (`[A-Za-z0-9_-][A-Za-z0-9._-]*`, so no hidden or `.git*` files), and two
     paths that differ only in case; only checked entries are written;
   - checks `manifest.json`: `schema_version` 1 or 2, the expected channel and tag;
   - replaces `freminal-data/<channel>/` and writes the lock.
     Channels are independent: one that fails is reported, by name, and the
     other is still applied, committed and pushed; the run then fails.
3. The workflow runs `npm ci && npm run build` against the new data. If the
   build fails, nothing is committed.
4. It commits each changed channel as `freminal-site-sync[bot]`
   (`data: sync <channel> <tag>`), then makes up to three attempts of
   "rebase onto `main` (building again if it moved), push". The push uses a
   token minted from the sync GitHub App (`SITE_SYNC_CLIENT_ID` variable,
   `SITE_SYNC_APP_PRIVATE_KEY` secret). The App is the `main` ruleset's
   bypass actor, and its push triggers `deploy.yaml`.

Triggers: the dispatch, a daily `schedule` (newest release of both channels,
or a channel's pin), and `workflow_dispatch` (one channel, optionally a tag).
A channel with no bundle yet logs a notice and succeeds.

Concurrency: one group per channel (`sync-data-stable`, `sync-data-nightly`)
and one for the schedule (`sync-data-schedule`). A run waits for the one in
progress, but GitHub keeps only one pending run per group, so an older
pending run is dropped when a newer one queues. That loses nothing for long:
the daily schedule syncs both channels within 24 hours. Runs in different
groups can push at once; the rebase-and-push retries absorb that.

## Where the App key is protected

The sync job runs in the `site-sync` GitHub environment, which only `main`
may deploy to, and `SITE_SYNC_APP_PRIVATE_KEY` is an environment secret.
That is the protection: a run on any other branch never receives the key.
The workflow's "Refuse to run off main" step is defence in depth on top.

The App token never shares a step with `npm ci` or the build, which run
third-party code: rebasing and building run in steps without it
(`scripts/sync/rebase-and-build.sh`), the token is minted afterwards, and
only the push steps receive it, as a one-shot `http.extraheader`. It is never
put in a remote URL or the git config.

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
  until the site's Zod schemas (`src/utils/site-data/schemas.ts`, with its
  `SCHEMA_VERSIONS`) and `SCHEMA_VERSIONS` in `scripts/sync/state.ts` are
  updated in a pull request (a unit test keeps the two lists equal).

## Re-running a sync

Actions, "Sync freminal data", "Run workflow" on `main`, or:

```bash
gh workflow run sync-data.yaml -f channel=nightly
gh workflow run sync-data.yaml -f channel=stable
```

With no tag it takes the channel's pin, or else its newest release that has a
bundle; if the lock already matches, it does nothing. Run it on `main`: the
`site-sync` environment withholds the App key from any other branch.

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

A refusal of the whole run (a bad event, channel, tag or hash) is an
`::error::data sync refused: …` annotation, and nothing was committed. A
channel's refusal is `::error::data sync refused <channel>: …`; the other
channel was still committed and pushed if it succeeded.

| Message contains                                                                         | Meaning and fix                                                                                                                          |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `is neither "stable" nor "nightly"`, `is not a … tag`                                    | A dispatch payload or manual input is malformed. Check freminal's dispatch step or the inputs.                                           |
| `repository variable FREMINAL_…_PIN is invalid`                                          | A pin is not a tag of its channel; correct or clear the variable.                                                                        |
| `is not a SHA-256`                                                                       | The dispatch carried no or a malformed hash; check freminal's dispatch step.                                                             |
| `has no release tagged`                                                                  | The tag does not exist (or is not yet published). Check the spelling.                                                                    |
| `is not a stable release` / `is not a nightly release`                                   | The tag is a draft, or in the other channel (a stable tag marked prerelease, or the reverse).                                            |
| `has no site-data.tar.gz`                                                                | The requested release predates the bundle; pick a newer tag.                                                                             |
| `but no SHA256SUMS`, `SHA256SUMS has no line`, `malformed`                               | The release's checksum file is missing or broken; fix the release in freminal.                                                           |
| `does not match the dispatch payload`                                                    | The release's files changed after the dispatch, or the payload is wrong. Investigate before re-running; do not override.                 |
| `does not match SHA256SUMS`                                                              | A corrupt download or a replaced asset. Re-run once; if it repeats, treat the release as suspect.                                        |
| `archive entry …` (link, device, `..`, outside, not a plain name)                        | The bundle holds something it must not. Fix `cargo xtask site-data` in freminal; never loosen the check.                                 |
| `differ only in case`                                                                    | The bundle has two paths that would collide on a case-insensitive file system; fix freminal's bundle.                                    |
| `refusing to download`, `larger than`                                                    | An asset URL is not one of freminal's release downloads, or an asset exceeds 64 MiB; investigate the release.                            |
| `schema_version`                                                                         | freminal changed the bundle format; update the site's schemas and `SCHEMA_VERSIONS` in step.                                             |
| `manifest is for channel` / `for tag`                                                    | The bundle was built with the wrong `--channel` or `--tag`; fix freminal's release job.                                                  |
| `the lock file … is not`                                                                 | Someone edited a lock by hand; restore it from git history.                                                                              |
| The build step fails                                                                     | The site cannot render the new data. Fix the site's schemas or pages in a pull request, or the data in freminal, then re-run.            |
| "Mint the sync App token" fails                                                          | The App's variable or the `site-sync` environment's secret is missing, or the App is not installed on this repository.                   |
| A push attempt is rejected                                                               | `main` moved between rebase and push (the next attempt rebases again), or, if all three fail, the App is not the ruleset's bypass actor. |
| "Refuse to run off main", or the job waits for or is refused the `site-sync` environment | A manual run was started on another branch; start it on `main`.                                                                          |

`no <channel> release has a site-data bundle yet` is a notice, not a failure:
that channel has nothing to sync yet.

## When to stop and ask

- A refusal you cannot explain from the table, especially a hash mismatch
  that repeats: the release may have been tampered with.
- A change that would loosen a check or let the workflow push without the
  build passing.
