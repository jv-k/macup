# ADR 0071: The release writes the Homebrew formula into the tap

> Status: proposed · Date: 2026-12-03 · Deciders: John Valai

## Context

ADR 0018 has the release send a `repository_dispatch` event to the tap repository, so the tap
regenerates its formula and this repository holds no tap credentials. Nothing in
`jv-k/homebrew-tap` receives that event. The tap holds the formulae of other projects by the same
owner, and their releases update them in a different way: each release checks out the tap with a
token, rewrites its own formula, and pushes. jv-k/deslopper does this with the
`HOMEBREW_TAP_TOKEN` secret.

A formula for macup cannot go into the tap before the first release. Its URLs would return 404,
and the tap's CI runs `brew audit --strict --online` on every push.

## Decision

- The formula's source of truth is `apps/cli/scripts/homebrew-formula.ts` in this repository. It
  renders `Formula/macup.rb` from a version and the SHA-256 of each release binary.
- The formula downloads the raw release asset for the Mac's CPU (`macup-darwin-arm64` or
  `macup-darwin-x64`), installs it as `bin/macup`, and generates the zsh, bash and fish
  completions with `macup completions <shell>`. It runs that command on the PATH the user ran
  `brew` with, because macup completes only the plugins whose tools are on PATH, and the build
  PATH that brew sets has none of them.
- The release job `update-homebrew-tap` checks that the uploaded binaries match the checksums,
  checks out the tap with `HOMEBREW_TAP_TOKEN`, writes the rendered formula, and pushes when it
  changed. The first release creates the file.
- This replaces the dispatch half of ADR 0018. Its npm and binary halves stand.
  `apps/cli/scripts/update-homebrew-tap.ts` is deleted.
- `docs/qa/homebrew-tap/e2e-formula.sh` proves the rendered formula with `brew style`,
  `brew audit --strict`, `brew install` and `brew test`, in a local tap with `file://` URLs to
  freshly compiled binaries.

## Alternatives

- **Keep the dispatch and add a receiving workflow to the tap.** The formula and its template
  would then live in the tap, away from the binaries and the release they describe. The tap
  would also need a second pattern beside the one its other formulae use.
- **Commit `Formula/macup.rb` to the tap now, and let the release update only the URLs and
  checksums with `sed`.** The tap's online audit would fail until the first release exists.
- **Ship tarballs instead of raw binaries.** A tarball keeps the executable bit. It adds a second
  set of release assets, and self-update (ADR 0069) downloads the raw binary.

## Consequences

- The release needs a `HOMEBREW_TAP_TOKEN` secret with write access to `jv-k/homebrew-tap`. This
  repository now holds a tap credential, which ADR 0018 had avoided.
- A change to the formula is a change to this repository. The next release writes it to the tap.
- The completions name the plugins whose tools were on PATH at install time. A user who adds a
  tool later runs `macup install-completions`, as an npm user does.
- brew reads the version from the GitHub release URL, so the formula has no `version` line. A
  change to the asset URL shape must keep `/releases/download/v<version>/`.
- The tap's README and its CI install step name only verbump. They need a line for macup.
