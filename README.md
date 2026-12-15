# macup

macup installs bundles of apps and tools for your workflows, and keeps every package and app on your Mac up to date from one place. One command shows everything that is outdated, and one command updates it. Homebrew, npm, pnpm, pip, Go, Cargo, the Mac App Store, Xcode, and macOS system updates sit behind a single interface, and your whole setup lives in one YAML file you can commit to dotfiles.

See [docs/README.md](docs/README.md) for the full documentation index.

## What macup does

- **One view of the whole machine.** `macup outdated` asks every plugin at once and shows the answer in one pane. A plugin that cannot answer is reported, so a broken probe never looks like a clean result.
- **Nine plugins, one vocabulary.** Every plugin takes the same `list`, `install`, and `update`, and `macup all update` runs them together. A failure in one plugin does not stop the others.
- **Your setup in one file.** `applist.yaml` records what you track. Commit it, and a new Mac is `macup all install` away. `macup init` writes the first version from what is already installed, and edits keep your comments.
- **Updates you control.** Pin a package to a maximum version, or skip it. A held package never blocks the rest of the run.
- **Nothing runs unseen.** `--dry-run` prints every command and runs none of them. A system-wide update asks before it starts.
- **Every config change can be undone.** macup writes a timestamped backup before each change. `macup undo` shows a diff and reverts the latest one, and `macup restore` picks any earlier one. An undo is itself undoable.
- **Built for scripts.** Commands emit `--json` on a clean stdout with stable exit codes. `macup check` exits 1 when anything is outdated, so it gates a cron job or a CI step. `--log` records every subprocess as JSON lines with credentials masked.
- **A shell that tells you.** `eval "$(macup init zsh)"` checks once per session in the background. It prints one line when something is outdated and nothing when the machine is current.
- **Self-diagnosis.** `macup doctor` checks the environment, the applist, the plugins, the backup data, the bundles, the bundle cache, and the shell integration, then reports what to fix.
- **Completions that stay correct.** zsh, bash, and fish completions are generated from the plugin manifests, so they always match the commands you have.
- **One file to add a plugin.** A new package manager is one plugin file and one registry line. Help, completions, and the `all` composite pick it up with no other edit.

<p align="center">
  <img src="img/screenshot.png" alt="macup --help" width="640">
  <br>
  <img src="img/dashboard.gif" alt="the macup dashboard: the Homebrew tab, two outdated formulas marked and updated, with the output in the activity drawer" width="640">
  <br>
  <img src="img/demo.gif" alt="macup demo: plugins, brew track, npm pin, config" width="640">
</p>

## Install

```bash
# via Homebrew: the compiled binary and its shell completions, no Node
brew install jv-k/tap/macup

# via npm/pnpm: installs the compiled binary for your Mac's CPU
pnpm add -g macup
# or
npx macup

# via bun
bun add -g macup
```

To update macup later, run `macup self-update`. It runs the upgrade command of the package manager that installed it. `macup self-update --check` reports whether a newer version exists and installs nothing.

## Quick start

```bash
# The dashboard: every tracked package, with the verbs one key away
macup

# List all outdated brew formulas
macup brew list --only-outdated

# Update everything (all plugins, with confirmation)
macup all update

# Preview without running anything (install + update)
macup brew update --dry-run
macup brew install --dry-run

# Track packages in your applist
macup brew track git curl jq
macup brew track --cask firefox visual-studio-code
macup npm track typescript nodemon

# Pin a package to a max version
macup npm pin typescript 5.3.3

# Skip a package from future updates
macup brew skip legacy-dep

# Show config status
macup config

# List built-in plugins and whether each is available on your machine
macup plugins

# Restore from a backup
macup restore
```

These are commands, not flags: `macup restore`, never `macup --restore`. A flag modifies a command (`--json`, `--dry-run`, `--verbose`), so it is never the command itself. The one exception is `macup version`, which is rewritten to `--version` at argv parse time, because `--version` is the spelling every CLI has.

## Verbosity

Three modes:

- **default**: install/upgrade flows stream their subprocess output (downloads, `Password:` prompts, success messages) as lines in the same gutter as the rest of the UI: one design language, no separate pane (ADR 0043). Queries (list, outdated, health) show an inline spinner while they run. List/outdated commands keep their formatted output; their internal `--json` chatter stays hidden, except `Error:` / `Warning:` lines, which surface as one-line notices.
- **`--verbose` / `-V`**: the same, retained as the seam for future extra detail.
- **`--debug` / `-D`**: full raw trace of every shell call (`$ cmd args  exit=N · Nms` + line-buffered live stdout/stderr), routed to stderr, so you see the same thing you would see if you ran each underlying command yourself, plus timing. Credential-shaped arguments are masked as they are in the log below, so a trace is safe to attach to an issue.

Activity feedback is a single append-only path, so it renders the same on every terminal. Under a pipe or in CI the live stream is off and only the result prints. There is no capability probe or escape hatch to tune.

### Logging a run to disk

`--log <path>` appends a record per subprocess to a file: the command, its exit code, how long it took, and its output. Each run opens with a record of its own, with the macup version, its arguments and the applist path, so a run that fails before its first subprocess still leaves a line. A `kind` field tells them apart: `"run"` or `"exec"`. It is a side channel, so nothing on the terminal changes and it composes with the modes above. `MACUP_LOG` is the env form for launchd and cron jobs; the flag wins when both are set.

```bash
macup --log ~/macup.log all update

# Every command that failed
jq -r 'select(.kind != "run" and .exitCode != 0) | "\(.cmd) \(.args | join(" ")) -> \(.exitCode)"' ~/macup.log
```

Each line is one JSON object (ADR 0045), so multi-line output stays on one line and concurrent runs can share a file. The log is appended to rather than truncated, and kept `0600`: it holds whole subprocess output, so an existing log with looser permissions is tightened before macup writes to it. macup masks credential-shaped arguments such as `--token` and passwords in URLs, but does not redact the output itself, so skim it before attaching it to a bug report.

## Plugins

macup ships with 9 built-in plugins, plus the composite `all` that runs across them:

| Plugin | What it manages | Key commands |
| --- | --- | --- |
| `brew` | Homebrew formulas + casks | `list`, `install`, `update`, `track`, `untrack` (use `--cask` for casks) |
| `npm` | Global npm packages | `list`, `install`, `update`, `track`, `untrack` |
| `pnpm` | Global pnpm packages | `list`, `install`, `update`, `track`, `untrack` |
| `pip` | Global pip packages | `list`, `install`, `update`, `track`, `untrack` |
| `go` | Global Go binaries | `list`, `install`, `update`, `track`, `untrack` |
| `cargo` | Global Cargo crates | `list`, `install`, `update`, `track`, `untrack` |
| `appstore` | Mac App Store apps (via `mas`) | `list`, `install`, `update`, `track`, `untrack` |
| `xcode` | Xcode.app + Command Line Tools | `list`, `install`, `update` |
| `system` | macOS system updates (`softwareupdate`) | `list`, `install`, `update` |
| `all` | Composite, fans across all plugins | `list`, `install`, `update` (partial-failure isolated) |

A top-level `macup outdated` shows outdated packages across every available plugin in one pane (add `--json` for machine-readable output).

`macup diff` shows the drift between your applist and the machine: for each plugin, what is installed but not tracked and what is tracked but not installed, with the command that resolves each. It writes nothing, and exits 1 when there is drift, so a script can gate on it (add `--json` for machine-readable output).

Every plugin that tracks packages (all except `xcode`, `system` and `all`) also supports `pin`, `unpin`, `skip`, `unskip` for packages tracked in your config.

`<plugin> update` upgrades only tracked, outdated packages by default, the same scope as `install` and `list`. Pass `--all` to upgrade every outdated package, tracked or not. The composite `all update` stays system-wide. Both `install` and `update` accept `--dry-run` to print the commands without running them.

### Which plugins are available here?

`macup plugins` prints a one-line status per plugin, flagging anything whose required binary isn't on your PATH:

```text
plugins: 8 / 10 available  (platform: darwin)

  ✔ brew      Homebrew                          list, install, update, track, untrack  [formulas|casks]
  ✔ npm       npm (global)                      list, install, update, track, untrack
  ...
  ✖ appstore  Mac App Store                     missing: mas (install with brew install mas)
  ✖ xcode     Xcode (app + Command Line Tools)  missing: mas (install with brew install mas)
  ...
```

`macup plugins disable pip` turns a plugin off on every surface, by listing it under `plugins.disabled` in your applist. `macup plugins enable pip` turns it back on. Both take several ids, `--dry-run` and `--json`.

### Adding a plugin

See [`apps/cli/plugins/README.md`](apps/cli/plugins/README.md) for the authoring contract. Adding a new plugin is one file in `apps/cli/plugins/` plus one registry line. A plugin that tracks packages also adds its applist key to `apps/cli/src/config/schema.ts`.

## Configuration

macup tracks your packages in a YAML file:

```yaml
# ~/.config/macup/applist.yaml
brew:
  formulas:
    - git
    - curl
    - jq
  casks:
    - firefox
    - visual-studio-code
npm:
  - typescript
  - nodemon
appstore:
  - Xcode

# Version pins — don't upgrade past this
pins:
  npm:
    typescript: "5.3.3"

# Skip list — never touch these
skip:
  brew:
    - legacy-dep
```

### Config resolution order

1. `--applist <path>` (this run only)
2. `$MACUP_APPLIST`
3. `$MACUP_CONFIG` (the spelling that predates `--applist`)
4. `$MACOS_UPDATETOOL_CONFIG` (legacy; emits deprecation warning)
5. `$XDG_CONFIG_HOME/macup/applist.yaml`
6. `~/.config/macup/applist.yaml`
7. `~/.config/macos-updatetool/applist.yaml` (legacy location, read and written in place when nothing newer exists)

### More than one applist

`--applist <path>` points a run at a different list: separate work and personal packages, or a list a repo checks in (ADR 0044).

```bash
macup --applist ~/lists/work.yaml brew track ripgrep
macup --applist ~/lists/work.yaml all update
```

`~` expands and a relative path resolves against the working directory. `MACUP_APPLIST` is the env form for launchd and cron jobs; the flag wins when both are set. An applist you name has to exist already. macup creates the default one on first write, but a named path that isn't there is almost always a typo, so it is reported as an error naming the absolute path.

### Backups

Automatic timestamped backups are created before every config mutation (`track`, `untrack`, `pin`, `skip`). If no changes occurred, no backup is written. Backups are named after the applist they came from (`work_track_<timestamp>.yaml`), so applists sharing a directory never share a backup set. Manage backups with:

```bash
macup cleanup      # Delete all backup files (with confirmation)
macup restore      # Interactively pick and restore a backup
```

## Shell completions

The easy path auto-detects the shell and writes to the standard XDG location:

```bash
macup install-completions
# wrote ~/.local/share/zsh/site-functions/_macup (2100 bytes)
#   Run 'exec zsh' or open a new tab to load completions.
```

For zsh, this also clears cached `.zcompdump` files so the new completions load on next shell start.

### Manual install (dotfiles / scripting)

`macup completions` emits to stdout, useful when you want full control over the path or are writing dotfiles:

```bash
macup completions zsh  > ~/.local/share/zsh/site-functions/_macup
macup completions bash > ~/.local/share/bash-completion/completions/macup
macup completions fish > ~/.config/fish/completions/macup.fish
```

Both forms accept an explicit shell (`zsh`/`bash`/`fish`) or auto-detect from `$SHELL` when the value is omitted.

The generated files are derived from plugin manifests, so adding a plugin auto-extends all three shells.

## Development

```bash
git clone https://github.com/jv-k/macup.git
cd macup
pnpm install
pnpm --filter macup dev -- brew list          # run cli from source under bun
pnpm test                                     # turbo → vitest (unit + integration + regression)
pnpm lint                                     # biome check (whole workspace)
pnpm typecheck                                # turbo → tsc --noEmit
pnpm build                                    # turbo → apps/cli/dist/cli.mjs
pnpm --filter macup build:binary darwin-arm64 # bun build --compile → single binary
```

## License

MIT
