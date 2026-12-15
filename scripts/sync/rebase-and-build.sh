#!/usr/bin/env bash
# One attempt of the data sync's "bring the sync commits up to main" step,
# run by sync-data.yaml before each push: fetch main, and if it moved since
# the sync commits were made, rebase onto it and build again, so what is
# pushed is what was built.
#
# It must run with no push token in its environment: `npm ci` and the build
# run third-party code. The workflow mints the token in a later step and
# passes it only to the push.
set -euo pipefail

git fetch origin main
if git merge-base --is-ancestor origin/main HEAD; then
	echo "main has not moved; nothing to rebase"
	exit 0
fi

if ! git rebase origin/main; then
	git rebase --abort
	echo "::error::The sync commits do not rebase onto main cleanly. Something else changed freminal-data/; re-run the sync."
	exit 1
fi

nix develop --command bash -c '
  set -euo pipefail
  npm ci
  npm run build
'
