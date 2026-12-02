#!/usr/bin/env bash
# End-to-end proof of `macup self-update` on the npm and bun channels, with no
# fixture.
#
# It starts a private npm registry on localhost, publishes this checkout as
# macup 1.0.0 and a copy stamped 1.0.1, installs 1.0.0 with `npm install -g`
# into a throwaway prefix, and then lets the installed macup upgrade itself.
# Nothing outside `.work/` is written: the prefix, the npm cache and the
# registry storage all live there, and the real global prefix is never used.
#
# Run from anywhere, after `pnpm build`:
#   bash docs/qa/self-update/e2e-npm.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
WORK="$HERE/.work"
PORT=48731
REGISTRY="http://127.0.0.1:$PORT"

rm -rf "$WORK"
mkdir -p "$WORK/storage" "$WORK/prefix" "$WORK/cache" "$WORK/pkg"

cat >"$WORK/verdaccio.yaml" <<EOF
storage: $WORK/storage
auth:
  htpasswd:
    file: $WORK/htpasswd
uplinks:
  npmjs:
    url: https://registry.npmjs.org/
packages:
  'macup':
    access: \$all
    publish: \$authenticated
  '**':
    access: \$all
    proxy: npmjs
log: { type: stdout, format: pretty, level: warn }
EOF

# Every npm call below, and every npm call macup starts, reads these.
export npm_config_registry="$REGISTRY"
export npm_config_prefix="$WORK/prefix"
export npm_config_cache="$WORK/cache"
export npm_config_userconfig="$WORK/npmrc"
export npm_config_update_notifier=false
export NO_COLOR=1
: >"$WORK/npmrc"

# The registry itself is fetched from the public registry, so this one call
# must not see the overrides above, which point at a server not yet running.
env -u npm_config_registry -u npm_config_prefix -u npm_config_cache -u npm_config_userconfig \
  npx --yes verdaccio@6 --config "$WORK/verdaccio.yaml" --listen "127.0.0.1:$PORT" >"$WORK/verdaccio.log" 2>&1 &
REGISTRY_PID=$!
trap 'status=$?; kill "$REGISTRY_PID" 2>/dev/null || true; [ "$status" -eq 0 ] || echo "FAILED (exit $status). Registry log: $WORK/verdaccio.log"' EXIT

for _ in $(seq 1 360); do
  kill -0 "$REGISTRY_PID" 2>/dev/null || break
  curl -fsS "$REGISTRY/-/ping" >/dev/null 2>&1 && break
  sleep 0.5
done
curl -fsS "$REGISTRY/-/ping" >/dev/null

# A user that exists only in this throwaway registry, so npm has a real token
# to publish with.
TOKEN="$(curl -fsS -X PUT -H 'content-type: application/json' \
  -d '{"name":"qa","password":"local-only-qa"}' \
  "$REGISTRY/-/user/org.couchdb.user:qa" |
  node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).token')"
echo "//127.0.0.1:$PORT/:_authToken=$TOKEN" >"$WORK/npmrc"

step() { printf '\n== %s\n' "$*"; }

step "publish macup 1.0.0 from this checkout"
(cd "$ROOT/apps/cli" && pnpm pack --pack-destination "$WORK/pkg" >/dev/null)
tar -xzf "$WORK"/pkg/macup-1.0.0.tgz -C "$WORK/pkg"
npm publish "$WORK/pkg/macup-1.0.0.tgz" --provenance=false --loglevel=error
npm view macup version

step "install 1.0.0 globally into the throwaway prefix"
npm install -g macup@1.0.0 --loglevel=error
MACUP="$WORK/prefix/bin/macup"
"$MACUP" version | grep -o 'v\?1\.0\.[0-9]*' | head -1

step "self-update when 1.0.0 is the latest (expect: is the latest version)"
"$MACUP" self-update

step "publish macup 1.0.1 (the same build, version stamped)"
sed -i '' 's/"version": "1.0.0"/"version": "1.0.1"/' "$WORK/pkg/package/package.json"
sed -i '' 's/version: "1.0.0"/version: "1.0.1"/' "$WORK/pkg/package/dist/cli.mjs"
(cd "$WORK/pkg/package" && npm publish --provenance=false --ignore-scripts --loglevel=error)
npm view macup version

step "self-update --dry-run (expect: the npm command, nothing installed)"
"$MACUP" self-update --dry-run

step "self-update --check (expect: 1.0.1 is available, exit 1)"
set +e
"$MACUP" self-update --check
echo "exit code: $?"
set -e

step "self-update (expect: Updated macup 1.0.0 → 1.0.1)"
"$MACUP" self-update

step "the installed macup now reports"
"$MACUP" version | grep -o 'v\?1\.0\.[0-9]*' | head -1
INSTALLED="$(node -p "require('$WORK/prefix/lib/node_modules/macup/package.json').version")"
echo "package.json in the prefix: $INSTALLED"

step "self-update again (expect: is the latest version)"
"$MACUP" self-update

if [ "$INSTALLED" != "1.0.1" ]; then
  echo "npm: expected 1.0.1 in the prefix, found $INSTALLED"
  exit 1
fi
printf '\nPASS: macup upgraded itself from 1.0.0 to 1.0.1 through npm.\n'

# The bun channel, when bun is installed. BUN_INSTALL moves bun's whole global
# directory, so the real one is never touched. pnpm and yarn are left out:
# their global directories are harder to move with certainty, and a mistake
# would overwrite a real global install.
if command -v bun >/dev/null 2>&1; then
  export BUN_INSTALL="$WORK/.bun"
  export BUN_INSTALL_CACHE_DIR="$WORK/bun-cache"
  export BUN_CONFIG_REGISTRY="$REGISTRY"
  BUN_MACUP="$BUN_INSTALL/bin/macup"

  step "bun: install 1.0.0 globally into a throwaway BUN_INSTALL"
  bun add -g macup@1.0.0

  step "bun: self-update (expect: Updated macup 1.0.0 → 1.0.1 with bun)"
  "$BUN_MACUP" self-update

  BUN_INSTALLED="$(node -p "require('$BUN_INSTALL/install/global/node_modules/macup/package.json').version")"
  echo "package.json in the bun global directory: $BUN_INSTALLED"
  if [ "$BUN_INSTALLED" != "1.0.1" ]; then
    echo "bun: expected 1.0.1, found $BUN_INSTALLED"
    exit 1
  fi
  printf '\nPASS: macup upgraded itself from 1.0.0 to 1.0.1 through bun.\n'
fi
