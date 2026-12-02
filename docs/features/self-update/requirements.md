# Self-update

`macup self-update` upgrades macup itself (issue #34, ADR 0069). It runs the upgrade command of the package manager that installed it. It replaces its own file in one case only: a downloaded release binary that no package manager owns.

## Requirements

### Install channel

1. macup reads the install channel from the path it runs from: the entry script resolved through symlinks, then the entry script as it was given, then the executable resolved through symlinks. The unresolved script path is what names pnpm 11 and later, which link a global package into the shared store.
2. The channels are Homebrew (`Cellar/macup`), npm (`lib/node_modules`), and the global directories of pnpm, bun and yarn. A Homebrew-installed `node` that runs an npm-installed macup resolves to npm.
3. A copy with no channel is a release binary when macup is the compiled binary, which it knows from its entry script sitting in bun's embedded filesystem. Requirements 9 to 14 apply to it.
4. Any other copy with no channel (a project-local install, a source checkout) is refused: `self-update` exits 1 with a message that names the path and lists what is supported. No subprocess starts.
5. When the channel's binary is not on PATH, `self-update` exits 1 and says which binary is missing.

### Upgrade through a channel

6. The latest version comes from the channel's source: `brew update` then `brew info --json=v2 macup` for Homebrew, and `curl <registry>/macup/latest` for the Node channels, where the registry is `npm_config_registry` or `https://registry.npmjs.org`.
7. When the latest version is not newer than the running one, `self-update` prints that macup is the latest version and starts no upgrade.
8. Otherwise it runs the channel's own command: `brew upgrade macup`, `npm install -g macup@latest`, `pnpm add -g macup@latest`, `bun add -g macup@latest`, or `yarn global add macup@latest`. The command's output streams like any other user action. A failed lookup or a failed upgrade exits 1 with an `ErrSelfUpdate` whose message carries the command and the manager's bounded error text.

### Release binary, replaced in place

9. The latest release is read with `curl` from `MACUP_RELEASES_URL`, or from the GitHub "latest release" API for `jv-k/macup`. Its `tag_name` gives the version, and its assets give the download URLs.
10. The binary downloaded is `macup-darwin-<arch>` for the running CPU. A release with no such asset, or with no `checksums.txt`, is refused.
11. The download is written beside the running binary as `<binary>.download`. Before any swap, its SHA-256 must match the entry for it in `checksums.txt`, and `<binary>.download --version` must exit 0 and report the release's version.
12. The swap renames the old binary to `<binary>.previous`, renames the download into place, and runs it again from the final path. When that run fails, the old binary is renamed back.
13. After any failure the old binary is at its path with its old content, and neither `<binary>.download` nor `<binary>.previous` remains. After success only the new binary remains.
14. macup does not raise privilege. When the binary's directory is not writable, `self-update` exits 1 and says so, before any download.

### Flags

15. `--check` reports whether a newer version exists and installs nothing. It exits 1 when one exists and 0 when macup is current.
16. `--dry-run` prints one `[dry-run]` line for each step a real run would start, and starts none, the version lookup included.
17. `--check` with `--dry-run` is a usage error.

## Source of truth

- apps/cli/src/commands/self-update.ts (channel rules, lookup, upgrade, rendering)
- apps/cli/src/commands/self-update-binary.ts (the release lookup, the checks and the swap)
- apps/cli/src/cli/surface.ts (`SELF_UPDATE_ARGS` and the `self-update` row)
- apps/cli/src/errors.ts (`ErrSelfUpdate`)
- apps/cli/test/integration/commands/self-update.test.ts, apps/cli/test/integration/commands/self-update-binary.test.ts
- docs/qa/self-update/ (proofs on real installs: `e2e-npm.sh` for npm, bun, pnpm and yarn against a local registry, `e2e-binary.sh` for the release binary, `e2e-brew.sh` for Homebrew)

## Out of scope

- A signature check on the release binary. The releases are not signed, and ADR 0069 records the gap.
- A notice at startup that a newer version exists. Nothing checks unless the user runs the command.
