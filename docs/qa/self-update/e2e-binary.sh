#!/usr/bin/env bash
# End-to-end proof of `macup self-update` for a downloaded release binary, with
# no fixture and no network.
#
# It compiles two real binaries, lays out a release (binary, checksums.txt and
# the release JSON) as local files, points MACUP_RELEASES_URL at it with a
# file:// URL, and lets the 1.0.0 binary replace itself. It also checks that a
# wrong checksum leaves the old binary in place.
#
# Nothing outside `.work/binary/` is written.
#
#   bash docs/qa/self-update/e2e-binary.sh
set -euo pipefail

# shellcheck source=docs/qa/self-update/lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

WORK="$HERE/.work/binary"
rm -rf "$WORK"
mkdir -p "$WORK/release" "$WORK/bin"
export NO_COLOR=1

build_binaries "$WORK/build"

# The copy the "user" downloaded, and the release it will find.
cp "$WORK/build/v1.0.0/macup" "$WORK/bin/macup"
cp "$WORK/build/v1.0.1/macup" "$WORK/release/$ASSET"
(cd "$WORK/release" && shasum -a 256 "$ASSET" >checksums.txt)

release_json() { # <file> <checksums file>
  cat >"$WORK/release/$1" <<EOF
{
  "tag_name": "v1.0.1",
  "assets": [
    { "name": "$ASSET", "browser_download_url": "file://$WORK/release/$ASSET" },
    { "name": "checksums.txt", "browser_download_url": "file://$WORK/release/$2" }
  ]
}
EOF
}
release_json latest.json checksums.txt
echo "0000000000000000000000000000000000000000000000000000000000000000  $ASSET" >"$WORK/release/checksums-wrong.txt"
release_json latest-wrong.json checksums-wrong.txt

MACUP="$WORK/bin/macup"
export MACUP_RELEASES_URL="file://$WORK/release/latest.json"

step "self-update --dry-run (expect: two lines, nothing downloaded)"
"$MACUP" self-update --dry-run

step "self-update --check (expect: 1.0.1 is available, exit 1)"
set +e
"$MACUP" self-update --check
echo "exit code: $?"
set -e

step "self-update against a wrong checksum (expect: refusal, exit 1, still 1.0.0)"
set +e
MACUP_RELEASES_URL="file://$WORK/release/latest-wrong.json" "$MACUP" self-update
echo "exit code: $?"
set -e
expect_version "$MACUP" 1.0.0
echo "files beside the binary: $(ls "$WORK/bin" | tr '\n' ' ')"

step "self-update (expect: Updated macup 1.0.0 → 1.0.1 in place)"
"$MACUP" self-update
expect_version "$MACUP" 1.0.1
echo "files beside the binary: $(ls "$WORK/bin" | tr '\n' ' ')"
if [ "$(ls "$WORK/bin")" != "macup" ]; then
  echo "expected only macup beside the binary"
  exit 1
fi

step "self-update again (expect: is the latest version)"
"$MACUP" self-update

printf '\nPASS: the release binary replaced itself, 1.0.0 to 1.0.1, and kept 1.0.0 on a wrong checksum.\n'
