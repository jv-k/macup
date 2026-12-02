#!/usr/bin/env bash
# End-to-end proof of `macup self-update` on the Homebrew channel, with no
# fixture.
#
# Unlike the other proofs, this one writes to the real Homebrew: there is no
# way to give `brew` a throwaway Cellar. It
#   1. refuses to start when a `macup` formula is already installed,
#   2. makes a local tap, `macup-qa/selfupdate`, with a formula that installs a
#      compiled macup 1.0.0 from a local tarball,
#   3. installs it, moves the formula to 1.0.1, and lets the installed macup
#      upgrade itself (`brew update`, `brew info`, `brew upgrade macup`),
#   4. uninstalls the formula and removes the tap on exit, pass or fail.
# `brew update` in step 3 is the ordinary one, so it also refreshes your other
# taps.
#
#   bash docs/qa/self-update/e2e-brew.sh
set -euo pipefail

# shellcheck source=docs/qa/self-update/lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

TAP="macup-qa/selfupdate"
WORK="$HERE/.work/brew"
export NO_COLOR=1
export HOMEBREW_NO_INSTALL_CLEANUP=1
export HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK=1
export HOMEBREW_NO_ENV_HINTS=1

if brew list --versions macup >/dev/null 2>&1; then
  echo "A macup formula is already installed. This proof would replace it, so it stops here."
  exit 1
fi
if brew tap | grep -qx "$TAP"; then
  echo "The tap $TAP already exists. Remove it with: brew untap $TAP"
  exit 1
fi

rm -rf "$WORK"
mkdir -p "$WORK"
build_binaries "$WORK/build"

for version in 1.0.0 1.0.1; do
  tar -czf "$WORK/macup-$version.tar.gz" -C "$WORK/build/v$version" macup
done

cleanup() {
  status=$?
  step "clean up: uninstall the formula and remove the tap"
  brew uninstall --force macup >/dev/null 2>&1 || true
  brew untap "$TAP" >/dev/null 2>&1 || true
  [ "$status" -eq 0 ] || echo "FAILED (exit $status)."
}
trap cleanup EXIT

step "make the local tap $TAP"
brew tap-new --no-git "$TAP" >/dev/null
FORMULA="$(brew --repository "$TAP")/Formula/macup.rb"

write_formula() { # <version>
  cat >"$FORMULA" <<EOF
class Macup < Formula
  desc "QA build of macup for the self-update proof"
  homepage "https://github.com/jv-k/macup"
  url "file://$WORK/macup-$1.tar.gz"
  sha256 "$(shasum -a 256 "$WORK/macup-$1.tar.gz" | awk '{print $1}')"

  def install
    bin.install "macup"
  end
end
EOF
}

step "install macup 1.0.0 from the tap"
write_formula 1.0.0
brew install "$TAP/macup"
MACUP="$(brew --prefix)/bin/macup"
echo "runs from: $(realpath "$MACUP")"
expect_version "$MACUP" 1.0.0

step "self-update --dry-run (expect: brew update, brew upgrade macup)"
"$MACUP" self-update --dry-run

step "self-update when 1.0.0 is the latest (expect: is the latest version)"
"$MACUP" self-update

step "move the formula to 1.0.1"
write_formula 1.0.1

step "self-update --check (expect: 1.0.1 is available, exit 1)"
set +e
"$MACUP" self-update --check
echo "exit code: $?"
set -e

step "self-update (expect: Updated macup 1.0.0 → 1.0.1 with Homebrew)"
"$MACUP" self-update
echo "runs from: $(realpath "$MACUP")"
expect_version "$MACUP" 1.0.1

printf '\nPASS: macup upgraded itself from 1.0.0 to 1.0.1 through Homebrew.\n'
