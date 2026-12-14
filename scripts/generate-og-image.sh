#!/usr/bin/env bash
#
# Regenerates public/og-image.png, the 1200x630 OpenGraph image link previews
# show: freminal's icon mark (public/favicon.svg, copied from freminal's
# assets/source/freminal-icon-mark.svg), centred on Catppuccin Mocha's base
# colour (from src/styles/_flavors.scss), with no transparency.
#
# Run from the repository root in the dev shell, which provides imagemagick
# and oxipng:
#
#   nix develop --command ./scripts/generate-og-image.sh
#
# The output is committed. src/utils/__tests__/og-image.test.ts checks its
# size and opacity, and BaseLayout.astro declares the same dimensions.

set -euo pipefail

readonly SOURCE="public/favicon.svg"
readonly OUTPUT="public/og-image.png"
readonly WIDTH=1200
readonly HEIGHT=630
readonly MARK=440 # the mark's edge, in pixels
readonly PALETTE="src/styles/_flavors.scss"

# The background is Catppuccin Mocha's `base`, read from the site's palette so
# no colour is written outside src/styles/. The awk walks the "mocha" map up
# to its closing paren and prints the hex of its "base" entry.
BACKGROUND="$(awk '
  /"mocha": \(/ { in_mocha = 1; next }
  in_mocha && /^[[:space:]]*\)/ { exit }
  in_mocha && /"base":/ { if (match($0, /#[0-9a-fA-F]{6}/)) { print substr($0, RSTART, RLENGTH); exit } }
' "$PALETTE")"
readonly BACKGROUND

if [[ ! "$BACKGROUND" =~ ^#[0-9a-fA-F]{6}$ ]]; then
  echo "could not read Mocha's base colour from $PALETTE" >&2
  exit 1
fi

if [[ ! -f "$SOURCE" ]]; then
  echo "run from the repository root: $SOURCE not found" >&2
  exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# The mark is an app icon: its badge sits on a full-bleed square background.
# On a wide canvas that square shows as a slightly darker block, so the copy
# rendered here drops it and the badge sits directly on Mocha base. The check
# stops the script if the SVG's structure changes and the rect is not found.
grep -q '<rect width="1024" height="1024" fill="url(#bg)"/>' "$SOURCE" || {
  echo "the mark's background rect was not found in $SOURCE; update this script" >&2
  exit 1
}
sed 's|<rect width="1024" height="1024" fill="url(#bg)"/>||' "$SOURCE" >"$tmp/mark.svg"

# Render at a high density so the downscale is sharp, then centre it on an
# opaque canvas. `-alpha off` drops the alpha channel; 8-bit depth is plenty.
magick -background none -density 384 "$tmp/mark.svg" -resize "${MARK}x${MARK}" "$tmp/mark.png"
magick -size "${WIDTH}x${HEIGHT}" "xc:${BACKGROUND}" "$tmp/mark.png" \
  -gravity center -composite -alpha off -depth 8 -strip "$tmp/og.png"

# Lossless recompression; `--strip safe` keeps colour information.
oxipng --opt max --strip safe --quiet "$tmp/og.png"

mv "$tmp/og.png" "$OUTPUT"
echo "wrote $OUTPUT (${WIDTH}x${HEIGHT})"
