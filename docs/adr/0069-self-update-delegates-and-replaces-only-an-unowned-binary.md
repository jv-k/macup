# ADR 0069: `self-update` delegates to the install channel, and replaces only a release binary no manager owns

> Status: accepted · Date: 2026-12-02 · Deciders: John Valai

## Context

macup keeps other software current and had no way to update itself (#34). A copy of macup reaches
a machine through one of several install channels: the Homebrew tap, or a global install by npm,
pnpm, bun or yarn. A user can also download the release binary by hand, install macup into one
project, or run a source checkout.

Each package manager keeps its own record of what it installed: the Cellar and its receipts, or a
global `node_modules` and its lockfile. A tool that overwrites its own files leaves that record
saying one version while the disk holds another. The next `brew upgrade` or `npm install -g` then
acts on wrong information.

A hand-downloaded binary has no such record. Nothing else will ever update it, and nothing is put
out of step when macup replaces it. The cost is on macup's side: it must prove the new file is the
published one and that it runs, and it must not leave the user with no working binary.

ADR 0065 changes what the npm channel installs, from a JavaScript bundle to a launcher plus a
compiled binary in a nested package. The answer here has to hold on both sides of that change.

## Decision

`macup self-update` names the package manager that owns the running copy and runs that manager's
own upgrade command. It replaces its own file in one case only: the compiled binary, when no
manager owns it.

- Detection reads the path macup runs from. The entry script and the executable are resolved
  through symlinks and matched against each manager's global layout: `Cellar/macup` for Homebrew,
  `lib/node_modules` for npm, and the global directories of bun, yarn and pnpm. The entry script
  is also matched as it was given, unresolved, because pnpm 11 and later link a global package
  into the shared store and the resolved path no longer says "global". The rules are a
  table in `apps/cli/src/commands/self-update.ts`. A path under `node_modules` that matches no
  global layout is a project-local install and gets no channel.
- The upgrade is the manager's command. `brew upgrade macup`, `npm install -g macup@latest`,
  `pnpm add -g macup@latest`, `bun add -g macup@latest`, `yarn global add macup@latest`.
- The latest version comes from the channel's source. Homebrew answers through `brew update`
  then `brew info --json=v2 macup`. The four Node channels share the npm registry, read with
  `curl` from `<registry>/macup/latest`, where the registry is `npm_config_registry` or the public
  one. macup compares it to its own version and runs no upgrade when nothing is newer.
- A compiled binary with no channel is replaced in place. macup knows it is the compiled binary
  because its entry script sits in the virtual filesystem that `bun build --compile` embeds. It
  reads the newest release from the GitHub API (or `MACUP_RELEASES_URL`), downloads the binary for
  this CPU beside the old one, and requires three things before the swap: the SHA-256 matches the
  release's `checksums.txt`, the file runs, and it reports the release's version. The old binary
  is renamed aside, the new one is renamed into place and run again, and the old one is renamed
  back when that run fails. The code is `apps/cli/src/commands/self-update-binary.ts`.
- A copy with no channel that is not the compiled binary is refused with a message. That is a
  project-local install or a source checkout, where the project decides the version.
- `--check` reads, `--dry-run` starts nothing. `--check` reports a newer version and exits 1
  when one exists, the convention `macup check` set. `--dry-run` prints what a real run would
  start and runs none of it, the version lookup included, because the lookup is a network call and
  `brew update` rewrites the local taps.

## Alternatives

- Download the release binary and swap it in place, on every channel. One code path. It breaks
  each manager's record of the installed version, which is the reason the swap is kept to the one
  copy that has no such record.
- Refuse the hand-downloaded binary and link the releases page. No swap code to get wrong. It
  leaves the one copy that nothing else updates as the only one `self-update` cannot help, and the
  first draft of this ADR chose it only because no release binary existed to test against. A
  release laid out as local files turned out to be enough to test the whole swap.
- Ask each manager whether it owns macup (`npm ls -g`, `brew list`, and so on). Exact where the
  path rules are pattern matches. It starts up to five subprocesses before any work, and two
  managers can each hold a copy, so the answer still needs the running path to pick one.
- Record the channel at install time. No guessing. None of the channels gives macup a hook to
  write that record, and a postinstall script is the kind of thing package managers now block.
- Read the latest version with each manager's own `view` command. Honours every registry
  setting in `.npmrc`. `bun pm view` needs a project directory, and a machine with only bun has no
  `npm`. `curl` ships with macOS and gives one path for four channels.
- Verify a signature on the binary, not only a checksum. Stronger: `checksums.txt` comes from the
  same release as the binary, so it guards against a corrupt download and not against a
  compromised release. macup's releases are not signed or notarised today, so there is no
  signature to check.

## Consequences

- A package manager's record stays true, because macup never writes inside a directory a manager
  owns.
- macup now owns swap code for one case. Its failure modes each have a test that asserts the old
  binary is still in place, and `docs/qa/self-update/e2e-binary.sh` runs the swap on real compiled
  binaries.
- The checksum proves the download is the file the release published. It does not prove the
  release is honest. Signing the release binaries would close that gap and needs its own decision.
- The binary must sit in a directory the user can write to. macup does not raise privilege for
  the swap, and says so when the directory is not writable.
- The release must carry `macup-darwin-<arch>` and `checksums.txt` under those names, which is
  what `.github/workflows/release.yml` uploads. Renaming either breaks self-update for every
  binary already downloaded.
- Detection depends on directory layouts that the managers can change. pnpm has moved its global
  directory once already. A layout the rules do not know gives the refusal message, never a wrong
  upgrade command, and the fix is one rule plus one test path.
- After ADR 0065 lands, the compiled binary sits under the launcher's `node_modules`, so the
  channel rules match first and the manager still does the upgrade. The test suite holds that
  layout.
- The registry lookup honours `npm_config_registry` and not a registry set only in `.npmrc`. With
  such a setup the check reads the public registry while the upgrade uses the private one.
- "Self-update" now means macup updating itself. `CONTEXT.md` had used "self-updaters" for the
  `xcode` and `system` plugins, and that entry is reworded.
