#!/bin/sh
# Proves the npm packages end to end (ADR 0065, ADR 0070): stage them from the
# compiled binaries, dry-run their publish, pack them, install the launcher and
# this machine's binary package globally into a throwaway prefix, and run the
# compiled-binary smoke suite through the installed `macup`.
#
# Needs both binaries: `pnpm --filter macup build:binary --all`, then
# `pnpm --filter macup smoke:npm`. CI's compile-smoke job runs it, and the
# release publishes the directories it stages.
set -eu
cd "$(dirname "$0")/.."

version=$(node -p "require('./package.json').version")
arch=$(node -p process.arch)
work=$(mktemp -d "${TMPDIR:-/tmp}/macup-npm-smoke.XXXXXX")
trap 'rm -rf "$work"' EXIT

pnpm exec tsx scripts/stage-npm.ts
# The stager writes the package names in publish order, one per line.
while IFS= read -r pkg; do
  npm publish --dry-run --access public "dist/npm/$pkg"
  npm pack --pack-destination "$work" "dist/npm/$pkg" >/dev/null
done <dist/npm/publish-order.txt

# Offline, with an empty cache, so the launcher's optional dependencies
# resolve to nothing from the registry and the binary it finds is the one
# packed here, never a published one.
npm install --global --prefix "$work/prefix" --cache "$work/cache" --offline \
  --no-audit --no-fund \
  "$work/macup-$version.tgz" "$work/macup-darwin-$arch-$version.tgz"

MACUP_E2E_BINARY="$work/prefix/bin/macup" pnpm exec vitest run test/e2e
