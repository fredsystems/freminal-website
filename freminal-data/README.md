# freminal data

This directory holds the data freminal publishes with each release and
nightly build: the configuration, command line, themes, keybindings,
changelog, escape-sequence reference and user documentation the site renders.

It is written **only** by the data sync workflow, which downloads freminal's
`site-data` bundle, verifies its SHA-256 and commits the extracted files to
`stable/` or `nightly/`, with a `<channel>.lock.json` recording the release
tag, commit and hash.

Never edit these files by hand. A change to anything freminal publishes is
made in the [freminal repository](https://github.com/fredsystems/freminal),
in the same pull request as the code it describes, and arrives here with the
next sync.
