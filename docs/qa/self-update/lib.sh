#!/usr/bin/env bash
# Shared by the proof scripts in this folder. Source it, do not run it.
#
# build_binaries <dir> compiles two real macup binaries for this CPU with
# `bun build --compile`: <dir>/v1.0.0/macup from this checkout as it is, and
# <dir>/v1.0.1/macup from a copy of the source with the version stamped. The
# tracked package.json is never edited.

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
ARCH="$(node -p process.arch)"
ASSET="macup-darwin-$ARCH"

step() { printf '\n== %s\n' "$*"; }

build_binaries() {
  local out="$1" copy="$1/source-1.0.1"
  mkdir -p "$out/v1.0.0" "$out/v1.0.1" "$copy"

  step "compile macup 1.0.0 from this checkout"
  (cd "$ROOT/apps/cli" &&
    bun build --compile --minify "--target=bun-darwin-$ARCH" "--outfile=$out/v1.0.0/macup" src/cli.ts >/dev/null)

  step "compile macup 1.0.1 (the same source, version stamped)"
  cp -R "$ROOT/apps/cli/src" "$ROOT/apps/cli/plugins" "$ROOT/apps/cli/package.json" "$copy/"
  ln -s "$ROOT/apps/cli/node_modules" "$copy/node_modules"
  echo '{}' >"$copy/tsconfig.json"
  sed -i '' 's/"version": "1.0.0"/"version": "1.0.1"/' "$copy/package.json"
  (cd "$copy" &&
    bun build --compile --minify "--target=bun-darwin-$ARCH" "--outfile=$out/v1.0.1/macup" src/cli.ts >/dev/null)

  "$out/v1.0.0/macup" version | grep -o '1\.0\.[0-9]*' | head -1
  "$out/v1.0.1/macup" version | grep -o '1\.0\.[0-9]*' | head -1
}

# installed_version <macup> prints the version a binary reports.
installed_version() { "$1" version | grep -o '1\.0\.[0-9]*' | head -1; }

# expect_version <macup> <version> fails the script when they differ.
expect_version() {
  local found
  found="$(installed_version "$1")"
  echo "installed version: $found"
  if [ "$found" != "$2" ]; then
    echo "expected $2"
    exit 1
  fi
}
