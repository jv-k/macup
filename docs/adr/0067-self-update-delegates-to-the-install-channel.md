# ADR 0067: `self-update` delegates to the install channel, and never replaces macup's own files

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

ADR 0065 changes what the npm channel installs, from a JavaScript bundle to a launcher plus a
compiled binary in a nested package. The answer here has to hold on both sides of that change.

Issue #34 also asked for in-place replacement of a hand-downloaded binary, with rollback, and
flagged it as the risky part. No release carries a binary yet (#22), so that path has no artefact
to test against.

## Decision

`macup self-update` names the package manager that owns the running copy and runs that manager's
own upgrade command. macup never writes its own files.

- Detection reads the path macup runs from. The entry script and the executable are resolved
  through symlinks and matched against each manager's global layout: `Cellar/macup` for Homebrew,
  `lib/node_modules` for npm, and the global directories of bun, yarn and pnpm. The rules are a
  table in `apps/cli/src/commands/self-update.ts`. A path under `node_modules` that matches no
  global layout is a project-local install and gets no channel.
- The upgrade is the manager's command. `brew upgrade macup`, `npm install -g macup@latest`,
  `pnpm add -g macup@latest`, `bun add -g macup@latest`, `yarn global add macup@latest`.
- The latest version comes from the channel's source. Homebrew answers through `brew update`
  then `brew info --json=v2 macup`. The four Node channels share the npm registry, read with
  `curl` from `<registry>/macup/latest`, where the registry is `npm_config_registry` or the public
  one. macup compares it to its own version and runs no upgrade when nothing is newer.
- A copy no manager owns is refused with a message. It names the path, lists the supported
  channels, and links the releases page. In-place binary replacement is not built.
- `--check` reads, `--dry-run` starts nothing. `--check` reports a newer version and exits 1
  when one exists, the convention `macup check` set. `--dry-run` prints the commands a real run
  would start and runs none, the version lookup included, because the lookup is a network call and
  `brew update` rewrites the local taps.

## Alternatives

- Download the release binary and swap it in place, on every channel. One code path. It breaks
  each manager's record of the installed version, and it needs checksum checks, an atomic swap and
  a rollback for a file the user may not own.
- Ask each manager whether it owns macup (`npm ls -g`, `brew list`, and so on). Exact where the
  path rules are pattern matches. It starts up to five subprocesses before any work, and two
  managers can each hold a copy, so the answer still needs the running path to pick one.
- Record the channel at install time. No guessing. None of the channels gives macup a hook to
  write that record, and a postinstall script is the kind of thing package managers now block.
- Read the latest version with each manager's own `view` command. Honours every registry
  setting in `.npmrc`. `bun pm view` needs a project directory, and a machine with only bun has no
  `npm`. `curl` ships with macOS and gives one path for four channels.

## Consequences

- The package manager's record stays true, and macup needs no code to sign, verify or roll back a
  binary.
- A hand-downloaded binary cannot update itself. Its user gets the releases link. If that path is
  built later, it is a new channel in the same table and needs its own decision on verification.
- Detection depends on directory layouts that the managers can change. pnpm has moved its global
  directory once already. A layout the rules do not know gives the refusal message, never a wrong
  upgrade command, and the fix is one rule plus one test path.
- After ADR 0065 lands, the compiled binary sits under the launcher's `node_modules`, so the
  executable's path still matches the same rules. The test suite holds that layout.
- The registry lookup honours `npm_config_registry` and not a registry set only in `.npmrc`. With
  such a setup the check reads the public registry while the upgrade uses the private one.
- "Self-update" now means macup updating itself. `CONTEXT.md` had used "self-updaters" for the
  `xcode` and `system` plugins, and that entry is reworded.
