#!/usr/bin/env bash
# End-to-end proof of `macup self-update` on the npm, bun, pnpm and yarn
# channels, with no fixture.
#
# It starts a private npm registry on localhost, publishes this checkout as
# macup 1.0.0 and a copy stamped 1.0.1, installs 1.0.0 with `npm install -g`
# into a throwaway prefix, and then lets the installed macup upgrade itself.
# It then repeats the install and the upgrade with bun, pnpm and yarn, each in
# its own throwaway global directory in a temp folder outside the repo, which
# is removed on exit. Nothing else outside `.work/` is written, and a manager
# whose global directory cannot be moved is skipped.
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

# The other managers install into a folder outside this repo. A global
# directory inside a project is not safe: bun found the repo's package.json
# above its throwaway global directory and installed into the repo. A real
# ~/.bun has no project above it. The folder is removed on exit.
OUT="$(cd "$(mktemp -d "${TMPDIR:-/tmp}/macup-self-update-qa.XXXXXX")" && pwd -P)"
trap 'status=$?; kill "$REGISTRY_PID" 2>/dev/null || true; rm -rf "$OUT"; [ "$status" -eq 0 ] || echo "FAILED (exit $status). Registry log: $WORK/verdaccio.log"' EXIT
cd "$OUT"

# The bun channel, when bun is installed. BUN_INSTALL moves bun's whole global
# directory, so the real one is never touched.
if command -v bun >/dev/null 2>&1; then
  export BUN_INSTALL="$OUT/.bun"
  export BUN_INSTALL_CACHE_DIR="$OUT/bun-cache"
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

# pnpm and yarn keep their global directories outside any prefix, so each
# section below first asks the manager where it would install. It runs only
# when that answer is inside the throwaway folder. A real global install is
# never written to.
under_work() {
  case "$1" in "$OUT"/*) return 0 ;; *) return 1 ;; esac
}

if command -v pnpm >/dev/null 2>&1; then
  export PNPM_HOME="$OUT/pnpm-home"
  mkdir -p "$PNPM_HOME"
  # pnpm reads `npm_config_*` up to v10 and `pnpm_config_*` after it.
  for prefix in npm_config pnpm_config; do
    export "${prefix}_global_dir=$OUT/pnpm/global"
    export "${prefix}_global_bin_dir=$PNPM_HOME"
    export "${prefix}_store_dir=$OUT/pnpm/store"
    # pnpm caches registry answers by URL. Without this the next run reads the
    # last run's tarball checksum for the same localhost URL and fails.
    export "${prefix}_cache_dir=$OUT/pnpm/cache"
    # A version published a minute ago is exactly what this proof installs.
    export "${prefix}_minimum_release_age=0"
  done
  export pnpm_config_registry="$REGISTRY"
  export PATH="$PNPM_HOME:$PATH"
  PNPM_ROOT="$(cd "$OUT" && pnpm root -g 2>/dev/null || true)"

  if ! under_work "$PNPM_ROOT"; then
    step "pnpm: SKIPPED, its global directory is '$PNPM_ROOT', outside the throwaway folder"
  else
    step "pnpm: install 1.0.0 globally into $PNPM_ROOT"
    (cd "$OUT" && pnpm add -g macup@1.0.0)

    step "pnpm: self-update (expect: Updated macup 1.0.0 → 1.0.1 with pnpm)"
    (cd "$OUT" && "$PNPM_HOME/macup" self-update)

    PNPM_INSTALLED="$(cd "$OUT" && "$PNPM_HOME/macup" version | grep -o '1\.0\.[0-9]*' | head -1)"
    echo "the pnpm-installed macup now reports: $PNPM_INSTALLED"
    if [ "$PNPM_INSTALLED" != "1.0.1" ]; then
      echo "pnpm: expected 1.0.1, found $PNPM_INSTALLED"
      exit 1
    fi
    printf '\nPASS: macup upgraded itself from 1.0.0 to 1.0.1 through pnpm.\n'
  fi
fi

# yarn classic only: `yarn global` does not exist in yarn 2 and later.
if command -v yarn >/dev/null 2>&1 && [ "$(cd "$OUT" && yarn --version | cut -d. -f1)" = "1" ]; then
  export YARN_GLOBAL_FOLDER="$OUT/yarn/global"
  export YARN_PREFIX="$OUT/yarn-prefix"
  export YARN_CACHE_FOLDER="$OUT/yarn-cache"
  export YARN_REGISTRY="$REGISTRY"
  YARN_DIR="$(cd "$OUT" && yarn global dir 2>/dev/null || true)"
  YARN_BIN="$(cd "$OUT" && yarn global bin 2>/dev/null || true)"

  if ! under_work "$YARN_DIR" || ! under_work "$YARN_BIN"; then
    step "yarn: SKIPPED, its global directory is '$YARN_DIR' and its bin is '$YARN_BIN', outside the throwaway folder"
  else
    step "yarn: install 1.0.0 globally into $YARN_DIR"
    (cd "$OUT" && yarn global add macup@1.0.0 --silent)

    step "yarn: self-update (expect: Updated macup 1.0.0 → 1.0.1 with yarn)"
    (cd "$OUT" && "$YARN_BIN/macup" self-update)

    YARN_INSTALLED="$(cd "$OUT" && "$YARN_BIN/macup" version | grep -o '1\.0\.[0-9]*' | head -1)"
    echo "the yarn-installed macup now reports: $YARN_INSTALLED"
    if [ "$YARN_INSTALLED" != "1.0.1" ]; then
      echo "yarn: expected 1.0.1, found $YARN_INSTALLED"
      exit 1
    fi
    printf '\nPASS: macup upgraded itself from 1.0.0 to 1.0.1 through yarn.\n'
  fi
fi
