#!/usr/bin/env bash
# End-to-end proof of the Homebrew formula the release writes to jv-k/homebrew-tap
# (ADR 0071), before any release exists to download from.
#
# It writes to the real Homebrew, because `brew` has no throwaway Cellar. It
#   1. refuses to start when a `macup` formula is already installed,
#   2. compiles both release binaries and lays them out as the release does,
#      under a local `github.com/jv-k/macup/releases/download/v<version>/` tree,
#   3. renders the formula with apps/cli/scripts/homebrew-formula.ts, pointed at
#      that tree with `file://` URLs, into a local tap, `macup-qa/tap`,
#   4. runs `brew style`, `brew audit --strict`, `brew install`, `macup --version`
#      and `brew test`, and checks the three completions were installed,
#   5. runs `brew audit --strict --online`, which can fail only on the `file://`
#      URL, and prints what it says without failing the proof,
#   6. uninstalls the formula and removes the tap on exit, pass or fail.
#
#   bash docs/qa/homebrew-tap/e2e-formula.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
CLI="$ROOT/apps/cli"
TAP="macup-qa/tap"
WORK="$HERE/.work"
VERSION="$(node -p "require('$CLI/package.json').version")"
# The same path shape as the release's URL, because brew reads the version from
# the `github.com/.../releases/download/v<version>/` part of a URL.
DOWNLOAD="$WORK/github.com/jv-k/macup/releases/download"
export NO_COLOR=1
export HOMEBREW_NO_INSTALL_CLEANUP=1
export HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK=1
export HOMEBREW_NO_ENV_HINTS=1
export HOMEBREW_NO_AUTO_UPDATE=1

step() { printf '\n== %s\n' "$*"; }

if brew list --versions macup >/dev/null 2>&1; then
  echo "A macup formula is already installed. This proof would replace it, so it stops here."
  exit 1
fi
if brew tap | grep -qx "$TAP"; then
  echo "The tap $TAP already exists. Remove it with: brew untap $TAP && brew untrust --tap $TAP"
  exit 1
fi

rm -rf "$WORK"
mkdir -p "$DOWNLOAD/v$VERSION"

for arch in arm64 x64; do
  step "compile macup-darwin-$arch $VERSION"
  (cd "$CLI" &&
    bun build --compile --minify "--target=bun-darwin-$arch" \
      "--outfile=$DOWNLOAD/v$VERSION/macup-darwin-$arch" src/cli.ts >/dev/null)
done

cleanup() {
  status=$?
  step "clean up: uninstall the formula and remove the tap"
  brew uninstall --force macup >/dev/null 2>&1 || true
  brew untap "$TAP" >/dev/null 2>&1 || true
  # Homebrew keeps a tap's trust entry after `brew untap`.
  brew untrust --tap "$TAP" >/dev/null 2>&1 || true
  [ "$status" -eq 0 ] || echo "FAILED (exit $status)."
}
trap cleanup EXIT

step "make the local tap $TAP, trust it and render the formula into it"
brew tap-new --no-git "$TAP" >/dev/null
# Homebrew 7 refuses to load a formula from a tap nobody has trusted.
if brew trust --help >/dev/null 2>&1; then brew trust --tap "$TAP"; fi
FORMULA="$(brew --repository "$TAP")/Formula/macup.rb"
(cd "$CLI" &&
  VERSION="$VERSION" \
    SHA256_ARM64="$(shasum -a 256 "$DOWNLOAD/v$VERSION/macup-darwin-arm64" | awk '{print $1}')" \
    SHA256_X64="$(shasum -a 256 "$DOWNLOAD/v$VERSION/macup-darwin-x64" | awk '{print $1}')" \
    BASE_URL="file://$DOWNLOAD" \
    pnpm exec tsx scripts/homebrew-formula.ts 2>/dev/null) >"$FORMULA"
cat "$FORMULA"

step "brew style"
brew style "$TAP/macup"

step "brew audit --strict"
brew audit --strict --formula "$TAP/macup"

step "brew install $TAP/macup"
brew install "$TAP/macup"

step "macup --version (expect: $VERSION)"
MACUP="$(brew --prefix)/bin/macup"
"$MACUP" --version
"$MACUP" --version | grep -qF "$VERSION"

step "brew test"
brew test "$TAP/macup"

step "the zsh, bash and fish completions are installed"
PREFIX="$(brew --prefix macup)"
for file in share/zsh/site-functions/_macup etc/bash_completion.d/macup \
  share/fish/vendor_completions.d/macup.fish; do
  test -s "$PREFIX/$file"
  echo "ok: $file"
done
# brew is on PATH here, so the completions must offer the brew plugin. brew's
# build PATH lacks it, so this fails when the formula runs macup on that PATH.
grep -qF "'brew:Homebrew'" "$PREFIX/share/zsh/site-functions/_macup"
echo "ok: the zsh completions offer the brew plugin"

step "brew audit --strict --online (may fail only on the file:// URL)"
if brew audit --strict --online --formula "$TAP/macup"; then
  echo "online audit passed"
else
  echo "online audit failed: read the problems above. Only the file:// URL is expected."
fi

printf '\nPASS: brew style, brew audit --strict, brew install and brew test passed for macup %s.\n' "$VERSION"
