# freminal data

This directory holds the data freminal publishes with each release and
nightly build: the configuration, command line, themes, keybindings,
changelog, escape-sequence reference and user documentation the site renders.

It is written **only** by the data sync workflow
(`.github/workflows/sync-data.yaml`), which downloads freminal's `site-data`
bundle, verifies its SHA-256 against the release's `SHA256SUMS` (and, when
freminal announced the release, the hash it sent), checks every archive entry
and the manifest, and commits the extracted files to `stable/` or `nightly/`.
Beside each channel, `<channel>.lock.json` records what it holds:

```json
{
  "commit": "the freminal commit the bundle was built at",
  "sha256": "the bundle's SHA-256",
  "tag": "the release tag, such as v0.13.2 or nightly-20261215"
}
```

A channel with no directory has not been synced yet (no release of it carries
a bundle); the site builds without it.

Never edit these files by hand. A change to anything freminal publishes is
made in the [freminal repository](https://github.com/fredsystems/freminal),
in the same pull request as the code it describes, and arrives here with the
next sync. To re-run a sync or roll a channel back to an older release, run
the workflow by hand; the `freminal-data-sync` skill in `.opencode/skills/`
has the procedure and explains each failure.
