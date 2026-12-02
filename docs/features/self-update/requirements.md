# Self-update

`macup self-update` upgrades macup itself through the package manager that installed it (issue #34, ADR 0067). macup never replaces its own files.

## Requirements

### Install channel

1. macup reads the install channel from the path it runs from: the entry script first, then the executable, each resolved through symlinks.
2. The channels are Homebrew (`Cellar/macup`), npm (`lib/node_modules`), and the global directories of pnpm, bun and yarn. A Homebrew-installed `node` that runs an npm-installed macup resolves to npm.
3. A copy under a project's `node_modules`, a hand-downloaded binary, and a source checkout have no install channel. `self-update` exits 1 with a message that names the path, lists the supported channels, and links the releases page. No subprocess starts.
4. When the channel's binary is not on PATH, `self-update` exits 1 and says which binary is missing.

### Upgrade

5. The latest version comes from the channel's source: `brew update` then `brew info --json=v2 macup` for Homebrew, and `curl <registry>/macup/latest` for the Node channels, where the registry is `npm_config_registry` or `https://registry.npmjs.org`.
6. When the latest version is not newer than the running one, `self-update` prints that macup is the latest version and starts no upgrade.
7. Otherwise it runs the channel's own command: `brew upgrade macup`, `npm install -g macup@latest`, `pnpm add -g macup@latest`, `bun add -g macup@latest`, or `yarn global add macup@latest`. The command's output streams like any other user action.
8. A failed lookup or a failed upgrade exits 1 with an `ErrSelfUpdate` whose message carries the command and the manager's bounded error text.

### Flags

9. `--check` reports whether a newer version exists and installs nothing. It exits 1 when one exists and 0 when macup is current.
10. `--dry-run` prints one `[dry-run] <command>` line for each command a real run would start, and starts none, the version lookup included.
11. `--check` with `--dry-run` is a usage error.

## Source of truth

- apps/cli/src/commands/self-update.ts (channel rules, lookup, upgrade, rendering)
- apps/cli/src/cli/surface.ts (`SELF_UPDATE_ARGS` and the `self-update` row)
- apps/cli/src/errors.ts (`ErrSelfUpdate`)
- apps/cli/test/integration/commands/self-update.test.ts
- docs/qa/self-update/e2e-npm.sh (a real npm install upgrading itself against a local registry)

## Out of scope

- In-place replacement of a hand-downloaded binary. ADR 0067 records why.
- A notice at startup that a newer version exists. Nothing checks unless the user runs the command.
