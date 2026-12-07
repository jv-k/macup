# macup: Product Requirements Document

---

## 1. Overview

**macup** is a unified CLI that installs bundles of packages for your workflows, and keeps every package on your Mac up to date from one place. It aggregates Homebrew, npm, pnpm, pip, Go and Cargo globals, the Mac App Store, Xcode, and system updates behind a single consistent interface, with a declarative YAML config that makes a developer's package setup portable and reproducible.

### 1.1 Elevator pitch

> "One command to see every outdated package across every package manager, and one command to update them, with pins, skip lists, timestamped backups, and a YAML manifest you can check into dotfiles."

### 1.2 Positioning

| | macup | Individual tools | Topgrade | mas-cli |
|---|---|---|---|---|
| Unified interface | ✅ | ❌ | ✅ | ❌ |
| Declarative manifest | ✅ | ❌ | ❌ | ❌ |
| Per-package pins/skips | ✅ | Partial | ❌ | ❌ |
| Timestamped backups | ✅ | ❌ | ❌ | ❌ |
| Plugin architecture | ✅ | ❌ | ❌ | ❌ |
| macOS-first UX | ✅ | Varies | ❌ | ✅ |

Topgrade is the closest competitor but is Linux-leaning, has no config-as-code, and no pin/skip semantics. macup treats package management as a stateful, auditable workflow, not only "run everything."

---

## 2. Problem statement

A typical macOS developer installs packages from 5-7 different sources (brew formulas, brew casks, npm globals, Mac App Store, Xcode CLT, system updates, pnpm/pip/cargo). Each has its own CLI, its own notion of "outdated," its own upgrade semantics, and no shared state. This creates four concrete problems:

1. **Visibility**: No single command answers "what's outdated across my whole machine?"
2. **Reproducibility**: Setting up a new Mac means remembering every package, manually. Dotfiles cover shell config but not installed software.
3. **Safety**: Package manager upgrades can break work. There's no lightweight undo, just reinstall the old version if you remember what it was.
4. **Selectivity**: You want to upgrade most things but pin one package to a known-good version. Each manager has different mechanisms (`brew pin`, `npm --no-save`, etc.), or none at all.

---

## 3. Target users

### 3.1 Primary persona: "The tool-forward developer"

Software engineers on macOS who:
- Use 3+ package managers daily (brew + npm at minimum)
- Keep dotfiles in a git repo
- Value reproducibility (devcontainers, CI parity, new-laptop setup)
- Are comfortable in the terminal; prefer CLI over GUI for dev tooling

### 3.2 Secondary persona: "The cautious upgrader"

Developers who avoid `brew upgrade` because it once broke their setup. They want:
- To preview what *would* change before committing (`--dry-run`)
- Per-package version pins
- An undo button (`macup restore`)
- A skip list for known-problematic packages

### 3.3 Non-users

- Non-developers (UX assumes terminal literacy)
- Linux/Windows users (macOS-first by design; cross-platform is a non-goal)
- Users wanting a GUI (explicit non-goal)

---

## 4. Goals & non-goals

### 4.1 Goals

- **G1** Unified view of all outdated packages across all supported managers
- **G2** Declarative YAML manifest (`applist.yaml`) as single source of truth
- **G3** Safe-by-default: confirmations, backups, `--dry-run`, `macup restore`
- **G4** Extensible: adding a new package manager is one file
- **G5** Scriptable: `--json` output and stable exit codes for automation
- **G6** Fast: a dashboard for exploratory use, explicit args for scripting
- **G7** Portable config: commit `applist.yaml` to dotfiles, re-apply on new machines

### 4.2 Non-goals

- **NG1** Cross-platform support (interface supports it; core doesn't ship linux/windows plugins)
- **NG2** GUI application (TUI/terminal only)
- **NG3** Package discovery/search as a primary workflow (delegated to native tools: `brew search`, `npm search`)
- **NG4** Dependency resolution across managers (each manager owns its dep graph)
- **NG5** Third-party plugin ecosystem for v1.0 (interface is future-compatible, but the extension surface is not a v1 deliverable)

---

## 5. Core features (v1.0, shipped)

### 5.1 Unified resource commands

```
macup <plugin> <command> [args]
```

| Plugin | Capabilities |
|---|---|
| `brew` | list, install, update, track, untrack (formulas + casks) |
| `npm`, `pnpm`, `pip`, `go`, `cargo`, `appstore` | list, install, update, track, untrack |
| `xcode` | list, install, update |
| `system` | list, install, update (softwareupdate wrapper) |
| `all` | Composite host surface: list, install, update across every backend |

`outdated` is a capability that feeds `macup outdated`, not a per-plugin verb.

`<plugin> update` upgrades only tracked, outdated packages by default (consistent with `install`/`list`); `--all` upgrades every outdated package; explicit names override. The composite `all update` stays system-wide.

A top-level `macup outdated` aggregates the per-plugin `outdated` results behind a spinner with progress, and supports `--json` for scripting. The other stand-alone commands are spelled as command words (`macup config`, `macup restore`, `macup plugins`), in the same position a plugin id goes. They name a thing macup does, so they are commands, not flags; a flag modifies a command (`--json`, `--dry-run`, `--verbose`). `macup version` is the one exception, rewritten to `--version` at argv parse time, because `--version` is the spelling every CLI has. See ADR 0029.

### 5.2 Declarative manifest (`applist.yaml`)

```yaml
brew:
  formulas: [git, ripgrep, jq]
  casks: [visual-studio-code, rectangle]
npm: [typescript, prettier]
pins:
  npm: { typescript: "5.3.3" }
  brew: { python: "3.11.7" }
skip:
  npm: [legacy-pkg]
```

- XDG-compliant path resolution (`$XDG_CONFIG_HOME/macup/applist.yaml`)
- Comment-preserving YAML round-trip (CST-based)
- Hierarchical layout (e.g. `brew.formulas` / `brew.casks`) with on-load auto-migration from older flat shapes
- Legacy `~/.config/macos-updatetool/applist.yaml` read and written in place when no current config exists (ADR 0021, amended)

### 5.3 Safety mechanisms

- **Timestamped backups**: automatic before every applist change (track, untrack, pin, unpin, skip, unskip, init, undo)
- **Smart backup optimization**: only keeps backups when changes occur
- **`macup restore`**: interactive restore from any backup
- **`macup cleanup`**: interactive backup deletion
- **`macup undo`**: shows a diff and reverts to the most recent backup
- **Confirmations**: required before bulk operations

### 5.4 Dashboard

Shipped (ADR 0064, #250). Running `macup` with no args at a terminal opens a full-screen dashboard on OpenTUI. It replaced the interactive wizard, which was deleted in the same release with its picker and the clack dependencies (ADR 0081).

1. **Tabs**: an `ALL` tab and one tab for each available backend. Doctor, System, Help and About open in floating windows over the tabs (#446).
2. **Table**: one full-width package table with name, installed, latest, pin and state, a detail strip for the row at the cursor, and an activity line. The dashboard drops columns, then the detail strip, then the tab badges as the terminal shrinks.
3. **Checks**: tracked packages show at once from the applist, every backend is checked in parallel, and each shows a checking state until it answers.
4. **Verbs**: mark rows, then update, install or untrack them, or update a whole tab. The verbs are the operations the command line runs (ADR 0054). An update's output streams into the Update window, and the cursor follows the package being changed.
5. **Search and track**: an overlay on a backend tab searches the registry and tracks the results.
6. **Root**: an elevating verb suspends the renderer while `sudo -v` asks on the normal screen (ADR 0040).
7. **Exit**: the session's mutation report prints to scrollback. A session that changed nothing prints nothing.
8. **First-run wizard**: when the default applist does not exist, the dashboard opens with a setup wizard in a floating window on top (ADR 0096, #673). Its steps are Welcome, Plugins, Scan, Bundles and Review. Plugins ticks each plugin that tracks packages and greys an unavailable one with its reason. Scan runs `init`'s detection over the ticked plugins, and the person takes or rejects each plugin's list whole. Bundles offers the starter bundles (section 5.8.4), with a preview of the one at the cursor. Review's `enter` writes the accepted lists into the applist, installs the ticked bundles in the Update window, and shows the `ALL` tab. `q` asks before it skips, and a skip writes an empty applist, so the wizard opens once. A `--applist` that names a missing file stays an error (ADR 0044).
9. **`macup setup`**: opens the same wizard over the dashboard on a machine that already has an applist (#674). The scan merges what it finds into the applist as `init` merges, keeps its comments, and never prunes. A skip leaves the applist as it is. No dashboard key opens the wizard.

The dashboard runs only under Bun: in the compiled binary (ADR 0065), or from source with `bun`. When stdin or stdout is not a TTY, bare `macup` prints a one-line hint and exits 0, and `macup setup` exits 1 with a usage error, since it asked for the wizard by name. Invocations that name a verb keep the append-only output of section 5.6, and the few prompts there (`init`, `restore`, `undo`, `cleanup`, `all install|update`) are macup's own (ADR 0081).

### 5.5 Selective updates

- **Pins**: `macup npm pin typescript 5.3.3` prevents upgrade past that version
- **Skip**: `macup npm skip legacy-pkg` excludes from updates
- **Version comparison**: semver by default. A pin that cannot be compared is reported as unenforceable and the upgrade proceeds (ADR 0023, ADR 0034). A plugin may override `compareVersions`; no built-in does.

### 5.6 Developer experience

- **Shell completions**: zsh, bash, fish (manifest-driven, auto-extend per plugin)
- **Context-aware help**: generated from plugin manifests, no dead arrays
- **`--json` output**: structured output for `list`, `outdated`, `install`, `update` and `doctor`
- **`--version`, `macup config`, `macup plugins`**: standard introspection (`macup plugins` shows per-plugin availability with reasons when a binary is missing or the OS is unsupported)
- **`--verbose` / `-V`**: curated user output; the seam kept for future extra detail beyond the default gutter stream.
- **`--debug` / `-D`**: raw full trace via `TracingExecRunner`. Every shell call (kind included) annotated with `$ cmd args`, line-buffered live stdout/stderr, and a `↳ exit=N · Nms` summary on completion. Output goes to stderr so JSON-piped flows stay clean. Suppresses the activity feedback.
- **Gutter-streamed activity feedback** (ADR 0043, supersedes the DECSTBM status bar): install/upgrade flows open with an activity header, stream their subprocess output as gutter lines, and close with one completion line; queries show an inline spinner. One append-only path (no reserved rows, no capability probe, no SIGWINCH handling), so it renders identically on every terminal, under a pipe, and in CI. On a non-TTY the stream is suppressed and only the result prints.

### 5.7 Distribution

- **npm package** (`macup`): `npx macup`, `pnpm add -g macup`
- **Single binary** (via `bun build --compile`): `darwin-arm64`, `darwin-x64`
- **Homebrew tap**: `brew install jv-k/tap/macup` installs the compiled binary and its completions. The release writes the formula into the tap (ADR 0071).

---

## 5.8 Bundles (planned, v1.1)

Bundles are designed and not yet built. Each statement below cites the ADR that decided it. Where this section and an ADR disagree, the ADR wins.

### 5.8.1 Concept

A **bundle** is a named, shareable collection of packages spanning any combination of bundle targets. Bundles turn "my laptop setup" from a tribal-knowledge shell script into a declarative, composable, version-controlled artifact.

Bundles sit above the plugin layer: they resolve to per-plugin package lists and call each plugin's `install()` (ADR 0038). The applist adopts a bundle by reference. `applist.yaml` records the bundle's name, not its packages, so the tracked set is computed from the names it holds (ADR 0039, ADR 0041). What macup itself installed for a bundle is per-machine fact, and it lives in `$XDG_STATE_HOME/macup/state.yaml`, never in the applist (ADR 0038, ADR 0080).

```yaml
# ~/.config/macup/bundles/frontend-dev.yaml   (the filename is the bundle's name)
description: "Frontend development environment"
version: 1                         # format version; optional, defaults to 1
extends: [base]                    # optional composition

brew:
  formulas: [node, git, ripgrep]
  casks: [visual-studio-code, figma]
npm:
  - typescript
  - prettier
  - eslint
pnpm:
  - vite
appstore:
  "497799835": Xcode               # App Store id, then its display name

pins:                              # version ceilings, read by `update` only
  brew: { formulas: { node: "20" } }
  npm:  { typescript: "5.3" }
```

The file has no `name:` and no `author:`. The filename is the identity, and a fetched bundle's origin says who wrote it (ADR 0041).

### 5.8.2 Motivating use cases

1. **New-machine bootstrap**: `macup bundle install personal` installs a full developer setup from a single command
2. **Role-based setups**: `frontend-dev`, `backend-dev`, `devops`, `designer` bundles, composed from a shared `base` through `extends` (ADR 0046)
3. **Project onboarding**: teams check a `team-baseline.yaml` into a repo, beside the `base.yaml` it extends. New hires run `macup bundle install ./team-baseline.yaml`. A bundle installed by path installs but is not adopted, because a path is machine-specific (ADR 0041).
4. **Ephemeral environments**: `macup bundle install ci-tools` before a pipeline run, with no terminal (ADR 0040)
5. **Sharing**: publish bundles to GitHub. `macup bundle fetch jv-k/bundles/frontend-dev` pulls one into the cache, and `bundle install` adopts it by its spec (ADR 0062)

### 5.8.3 Commands

| Command | Behaviour |
|---|---|
| `macup bundle list` | List every bundle with a source column (inline, file, or cached with its origin), and mark a shadowed one (ADR 0062). |
| `macup bundle show <name>` | Print the bundle as written, with a "resolves to N packages across M targets" line. It never probes the machine (ADR 0057). |
| `macup bundle show <name> --resolved` | Print the flattened bundle as standalone YAML with no `extends`, which can be saved and installed as-is (ADR 0046, ADR 0057) |
| `macup bundle install <name>` | Resolve, preview, and install every absent package, then adopt the bundle into `applist.yaml`'s `bundles:` (ADR 0038, ADR 0057). A re-run is idempotent: it places absent packages only, reports surplus, and never prunes (ADR 0063). |
| `macup bundle install <name> --no-track` | Install without adopting. Nothing is written to `bundles:` and no last-known set is recorded (ADR 0038, ADR 0063). |
| `macup bundle install <name> --refresh` | Bypass the remote cache and re-fetch (URL and GitHub sources only) (ADR 0063) |
| `macup bundle install <path-or-url>` | Install from a file path or URL. A local path is never adopted: the install proceeds untracked with a warning (ADR 0041). |
| `macup bundle uninstall <name>` | Back the bundle out: drop its name from `bundles:` and uninstall what macup installed for it, bounded by refcount and provenance (ADR 0039). It also backs out a bundle that is only in `state.yaml` (ADR 0080). |
| `macup bundle uninstall <name> --zap` | Remove each cask with `brew uninstall --zap`. Opt-in per run, casks only, and never a bundle property (ADR 0039 amendment). |
| `macup bundle create <name>` | Write `bundles/<name>.yaml` from the tracked set. `--all` widens the source to what `init` detects. It never writes the applist (ADR 0061). |
| `macup bundle add <name> <plugin> <pkg>` | Add a package to a bundle in the bundles directory. An inline or cached hit refuses (ADR 0062). |
| `macup bundle remove <name> <plugin> <pkg>` | Remove a package from a bundle in the bundles directory, under the same rule as `add` (ADR 0062) |
| `macup bundle fetch <gh-spec>` | Download a bundle from GitHub (for example `user/repo/bundle-name`) into the cache. Supports `--refresh`. A fetch onto a name already defined locally is reported as a shadow at the next resolve (ADR 0062). |
| `macup bundle export <name>` | Print bundle YAML to stdout, for piping and sharing |
| `macup bundle update <name>` | Reconcile up: install every absent resolved package, then run `update` over the resolved set under the ordinary pin and skip policy (ADR 0063) |
| `macup bundle update <name> --prune` | Also back out surplus packages, under the back-out's rule and confirmation (ADR 0063) |
| `macup bundle update <name> --refresh` | Re-fetch a remote bundle before reconciling. Without it, `bundle update` reads the cache (ADR 0063). |
| `macup bundle update <name> --dry-run` | A dry run that reports the plan: the mutation report before the fact (ADR 0057, ADR 0063) |
| `macup bundle diff <name>` | The status view: `macup list` scoped to the bundle's resolved set, each row installed, outdated, or missing, with `added` and `removed` markers and a `no longer listed` section. It probes and plans no mutation (ADR 0063). |

### 5.8.4 Storage & resolution

- **Local bundles**: `$XDG_CONFIG_HOME/macup/bundles/<name>.yaml`, one file per bundle, shareable by copy (ADR 0041).
- **Inline definitions**: `applist.yaml`'s `bundle-definitions:` map holds bundle definitions keyed by name, for users who prefer a single-file config. Defining a bundle there does not adopt it (ADR 0041).
- **Adopted bundles**: `applist.yaml`'s `bundles:` list holds reference strings. Each entry records the portable form of what resolved: the bare name for an inline, file or starter hit, and the origin spec for a name only the cache answered (ADR 0062). A local filesystem path is refused (ADR 0041). Both keys are additive, so `SCHEMA_VERSION` stays 1 (ADR 0041).
- **Remote bundles**: fetched by `macup bundle fetch` and cached under `$XDG_CACHE_HOME/macup/bundles/<origin>/<name>.yaml`
- **Per-machine state**: `$XDG_STATE_HOME/macup/state.yaml` (ADR 0080), described below
- **Resolution ladder**: one resolver serves `bundles:`, `extends`, and `macup bundle install <name>`, nearest first (ADR 0062):
  1. Literal path (if `<name>` ends in `.yaml` or `.yml`, or looks like a path)
  2. URL (if it starts with `http://` or `https://`)
  3. GitHub spec (if it matches `user/repo[/path]`)
  4. Inline definition in `bundle-definitions:`
  5. Local `$XDG_CONFIG_HOME/macup/bundles/<name>.yaml`
  6. Cached remote bundle
  7. Starter bundle built into macup (ADR 0095)
- An inline definition beats a file of the same name, because the applist must mean the same thing on every machine (ADR 0062).
- An `extends` bare name reaches inline, the file and the starter bundles, and never the cache (ADR 0062, ADR 0095).
- **Starter bundles**: three bundles ship in the binary, so they install by name with no file and no fetch, and `bundle list` shows them with a `built-in` source (ADR 0095). Any definition of the same name shadows one, and `bundles:` records one by its bare name.
  - `cli-essentials`: brew formulas git, gh, jq, ripgrep, fd, bat, fzf, eza, zoxide, tmux.
  - `web-dev`: brew formulas node and pnpm, npm typescript, and brew casks visual-studio-code, docker-desktop, firefox and google-chrome.
  - `design`: brew casks figma and imageoptim, and ColorSlurp from the App Store (id 1287239339).
  - The first-run wizard's Bundles step offers these three, and installs each one ticked as `bundle install` does, adopting it into `bundles:` (section 5.4, ADR 0096). `macup setup` offers them again later.
- When a bare name matches more than one source, the definitions it does not reach are shadowed. Resolve warns once per run, naming every source that matched and which won, and never aborts (ADR 0062).

`state.yaml` is one versioned document with three record lists (ADR 0080):

```yaml
version: 1
provenance:
  - {target: brew, kind: cask, name: iterm2, at: 2026-12-03T10:00:00Z}
  - {target: npm, name: typescript, at: 2026-12-03T10:00:00Z}
residue:
  - {target: appstore, name: Xcode, bundle: jv-k/bundles/base,
     reason: declined-elevation, at: 2026-12-03T11:00:00Z}
bundles:
  jv-k/bundles/base:
    source: {kind: cache, origin: jv-k/bundles/base}
    resolvedAt: 2026-12-03T10:00:00Z
    packages:
      - {target: brew, kind: formula, name: ripgrep}
    pins:
      - {target: brew, name: node, version: "22"}
```

- **Provenance** records each package macup installed for a bundle. It names no bundle, and only bundle adoption writes it (ADR 0039, ADR 0080).
- **Residue** records what a back-out could not remove, with the bundle, a reason (`refused`, `unavailable`, `declined-elevation`, or `failed`), and a time. It clears itself when the package is gone or something claims it again (ADR 0080).
- **Last-known sets** are keyed by the portable identity in `bundles:`. Each holds the packages, pins, source, and time of the last resolve an acting verb accepted. Only the packages decide whether a bundle has moved (ADR 0063, ADR 0080).
- The refcount is never stored. It is derived from `applist.yaml` and bundle resolution (ADR 0039).
- Names are stored as the backend's `list()` reports them and compared through the plugin's `packageIdentity` rule (ADR 0074, ADR 0080).
- Only `bundle install`, `bundle update`, and `bundle uninstall` write the file, each under an exclusive `state.yaml.lock`. Every other verb only reads (ADR 0080).
- A damaged file stops the three writers at resolve and never reads as empty. A read-only verb warns, skips the moved and dangling checks, and exits non-zero if an adopted bundle is dangling (ADR 0080).
- A file that declares a newer `version` is refused, as the applist is. A migration runs on read and reaches the disk at the next write (ADR 0080).

### 5.8.5 Composition

Bundles compose via `extends`:

```yaml
# bundles/frontend-dev.yaml
extends: [base]                    # inherit every package from `base`
brew:
  formulas: [node]                 # unioned with base's brew.formulas
```

- `extends` accepts local names and paths relative to the extending file, for file-sourced bundles only. An absolute path, a URL, or a relative parent of a cached or inline bundle aborts, so resolve stays offline (ADR 0041).
- Merging a target key is a union with dedupe. Two parents naming one package agree, so a package list has no conflict to resolve (ADR 0046).
- Traversal is depth-first, left to right, parents before the extending file, with a visited set on resolved identity. A diamond expands once, and the bundle's own additions land last (ADR 0046).
- A circular `extends` aborts at resolve, naming the path that closed it. There is no depth cap (ADR 0046).
- A pin collision resolves nearest-first: `applist.yaml`, then the installed bundle, then its parents nearest first. Differing pins between bundles warn at resolve, naming both bundles and both versions (ADR 0046).
- `appstore` dedupes by id. A differing display name resolves nearest-first without a warning (ADR 0046).
- A child cannot subtract from a parent in v1.1. Split the parent, or use the applist's `skip:` on one machine (ADR 0046).
- No envelope field inherits. Each file's format `version` is validated on its own as it loads (ADR 0046).
- Installing a bundle adopts only the bundle the user named, never its parents (ADR 0046).

### 5.8.6 Interaction with existing systems

- **Pins**: a bundle pin is a version ceiling read by `update`, never by `install` (ADR 0030). Bundle pins are not merged into `applist.yaml`. They take effect through the precedence in section 5.8.5, so a local pin wins (ADR 0046). `pins.appstore` parses and warns as inert (ADR 0041).
- **Skips**: a bundle cannot declare `skip:`, which is per-machine intent. The key aborts at resolve with an error that points at `applist.yaml` (ADR 0041).
- **Backups**: `applist.yaml` is backed up before every mutation, as for `track` and `untrack`.
- **Preview and `--dry-run`**: the preview, the dry run, and the end-of-run report are one mutation report at three moments. Rows read `planned`, `already-present`, or `unavailable` before the run, then `installed` or `failed`. Each row carries a dim `≤ <ceiling>` pin and a `from <bundle>` provenance column. An info line states the applist effect (ADR 0057).
- **Only new packages reach `install()`**: the bundle path takes each target's `list()` snapshot first and hands the plugin only the absent refs, so a bundle dry run prints a `[dry-run]` line only for a package it would install (ADR 0057).
- **Partial failures**: a bundle install runs in two phases (ADR 0038).
  - Resolve aborts. Loading the file, flattening `extends`, validating the schema, resolving `bundles:` references, and checking each target key all happen before any write. A failure aborts the command with a config error and touches neither the machine nor the applist nor the state.
  - Install continues and reports, and never rolls back. Each package is classified `installed`, `already-present`, or `failed`. A missing backend makes its target an isolated `unavailable`, not an abort.
  - The intent rule: the bundle name is written to `bundles:` whenever resolve succeeds, even on partial or total install failure, so a re-run or `bundle update` places the stragglers (ADR 0063).
  - Provenance records only packages macup installed this run, never `already-present`, never `failed`.
  - Classification is host-side, by reconciling `list()` after a batch that throws. The `Plugin` contract does not change for it.
  - The command exits zero only when the bundle is fully realized, meaning every resolved package is `installed` or `already-present`. A failed package, or one stranded under an unavailable target, exits non-zero.
- **Back-out** (`bundle uninstall`): leave no trace. macup removes only what provenance says it installed and the refcount no longer claims, and passes no flag that widens what a removal deletes (ADR 0039). A back-out proceeds and reports. The name leaves `bundles:` whatever the machine outcome, and what could not be removed is residue (ADR 0039). A back-out's dry run reports the resolved removal set, never the bundle's raw package list. The confirmation lists the packages and defaults to no, and a non-TTY run that would remove anything aborts unless `--yes` (ADR 0039).
- **Elevation**: macup never runs as root. The App Store plugin names `uninstall` in its manifest's `elevates` list. The host pre-authorizes once with `sudo -v` (or `sudo -n -v` with no terminal) and runs that verb's commands as `sudo -n` through `ExecRunner`. A declined elevation is a shortfall, not an abort, and a dry run never elevates (ADR 0040, ADR 0075).
- **Moved and dangling bundles**: when an adopted bundle's fresh resolution differs from its last-known set, `update`, `install`, and the dashboard warn once per run, naming the additions and the surplus and pointing at `bundle update <name>` (ADR 0063, ADR 0064). `macup list` and `bundle diff` mark the rows `added` and `removed` instead of warning (ADR 0063). Only `bundle install` and `bundle update` advance the last-known set, whenever resolve succeeds, so the warning persists until acted on (ADR 0063). A dangling reference is an adopted name that no longer resolves. It degrades to its last-known set, pins included (ADR 0063, ADR 0080).
- **Surplus**: a package is surplus when provenance ties it to the bundle, the current resolution no longer lists it, and nothing else claims it. It is reported as `no longer in <bundle>` and removed only with `--prune`. Surplus never forces a non-zero exit (ADR 0063, ADR 0080).
- **`doctor`**: a read-only Bundles section reports on adopted bundles, one `CheckResult` per finding, and repairs nothing. Two findings are errors: an unreadable `state.yaml`, and a dangling reference with no last-known set. Every other finding is a warning. The warnings cover a dangling reference that still has a last-known set, shadowed names, moved bundles, surplus, residue, and disagreement between the applist and the state. Each finding's hint names the command that acts on it (ADR 0080).
- **Inline definitions are read-only via the CLI** in v1.1, because a bundle definition is a nested document and a CST (concrete syntax tree) editor for it is work no v1.1 use case asks for. `bundle add` and `bundle remove` act only on a name that lands in the bundles directory. `bundle uninstall` never touches `bundle-definitions:`. To edit an inline definition, edit `applist.yaml` directly (ADR 0062).
- **`bundle create` on an inline name** gets the existing-file guard: a TTY prompts, a pipe refuses and names `--force` (ADR 0061, ADR 0062).
- **Dashboard**: bundles join the dashboard when the bundle core lands (ADR 0064). Its bundle picker lists every bundle with its source column (ADR 0062).
- **Plugin contract**: `uninstall` is the one addition. It is signalled by an optional `uninstall?()` method, not a capability flag, because `PluginCapabilities` is the user-facing verb surface and there is no `macup <plugin> uninstall` (ADR 0039). The App Store plugin implements it too, behind elevation (ADR 0039, ADR 0040).

### 5.8.7 Schema

A leaf module builds the per-plugin package block from a key list. `ApplistSchema` and `BundleSchema` each compose that block into their own envelope, and a conformance test asserts that the two key lists agree on membership (ADR 0041).

```ts
// src/bundles/schema.ts (sketch)
// The identity grammar: a bundle file's name, or an inline definition's key (ADR 0041, ADR 0061).
const BundleIdentity = z.string().regex(/^[a-z0-9][a-z0-9-_]*$/);

// Bundle target keys are derived at load: every BUILTIN_PLUGINS entry declaring
// `track`, ignoring OS and PATH (ADR 0041). `xcode`, `system`, and `all` are not targets.
const targetKeys = bundleTargetKeys(BUILTIN_PLUGINS);

// A pin entry takes a version string or a subtype map per key (ADR 0046).
const PinEntry = z.record(z.string(), z.union([z.string(), z.record(z.string(), z.string())]));

export const BundleSchema = z.object({
  name: BundleIdentity.optional(),                       // must equal the filename when present
  description: z.string().optional(),
  version: z.number().int().positive().default(1),       // format version; above this build's aborts
  extends: z.array(z.string()).default([]),
  ...packageBlock(targetKeys, { labeled: LABELED_TARGETS }), // brew.formulas, brew.casks, npm, ...;
                                                         // appstore is an id -> display-name map
  pins: z.record(z.string(), PinEntry).default({}),
}).strict();                                             // an unknown key aborts at resolve
```

- The filename is the identity. `name:` is optional and, when present, must agree or resolve aborts (ADR 0041).
- `version` is the format version, validated per file, and a version above what the build knows aborts (ADR 0041, ADR 0046).
- `appstore` is the one labelled target, flagged by a bundle-side `LABELED_TARGETS` set rather than a manifest field (ADR 0041). The applist holds App Store display names, and a bundle holds an id to name map. `bundle create` and `bundle install` translate between them (ADR 0061).
- `pins` reuses the applist's `PinEntry`, so bundle and applist pins cannot drift (ADR 0041, ADR 0046).
- `skip:` gets a named error rather than an unknown-key error, and a `zap` key is rejected (ADR 0039 amendment, ADR 0041).
- An inline definition is this schema minus `name` (ADR 0041).

### 5.8.8 Non-goals for v1.1

- **Versioning of bundles themselves**: bundles don't have semver; users rely on git for bundle repos. The `version` field is the file format, not the content (ADR 0041).
- **Signing / verification**: remote bundles are trust-on-first-use; signing is a v1.2+ consideration
- **Package manager lockfiles**: bundles specify *what* to install, not exact resolved trees. A pin is a ceiling for `update`, not an install-time lock (ADR 0030).
- **Dependency resolution across plugins**: e.g., "install node via brew before running npm". No target short-circuits another (ADR 0038). The existing plugin ordering in the `all` host fan-out (`src/commands/composite.ts`) handles this implicitly.
- **Subtraction in `extends`**: a child cannot remove a parent's package (ADR 0046)
- **A user-facing `uninstall` verb**: `uninstall` is back-out plumbing only (ADR 0039)

### 5.8.9 Open questions

- **Auto-discovery of community bundles**: Should `macup bundle search` query a central index (e.g., a GitHub topic `macup-bundle`)? Deferred.
- **Inline shell scripts**: Some bundles (e.g., Homebrew Bundle's `Brewfile`) allow pre/post shell hooks. We'd reject this for v1.1 (security risk, out of scope), but it's a future question.
- **Bundle templating**: e.g., `node_version: "{{env.NODE_VERSION}}"`. YAGNI for v1.1.

---

## 6. Architecture summary

### 6.1 Plugin model

The repo is a pnpm + Turborepo monorepo; the CLI lives in `apps/cli/` and still publishes as `macup`.

```
apps/cli/src/plugins/types.ts      — Plugin interface + manifest schema
apps/cli/src/plugins/registry.ts   — Enumerates built-ins, filters by OS + PATH
apps/cli/src/plugins/selection.ts  — Pin/skip resolver (pure function)
apps/cli/src/plugins/defaults.ts   — defaultCheck() helper for the common-shape PATH probe

apps/cli/plugins/brew.ts           — One file per backend
apps/cli/plugins/npm.ts
apps/cli/plugins/pnpm.ts
apps/cli/plugins/pip.ts
apps/cli/plugins/go.ts
apps/cli/plugins/cargo.ts
apps/cli/plugins/appstore.ts
apps/cli/plugins/mas.ts            — shared `mas` helper for appstore and xcode, not a plugin
apps/cli/plugins/xcode.ts
apps/cli/plugins/system.ts
apps/cli/src/commands/composite.ts — `all` host surface: fan-out with per-plugin
                                      error isolation over the real backends
                                      above, not a plugin of its own (ADR 0053)

apps/cli/src/exec/run.ts           — ExecaExecRunner (default subprocess runner)
apps/cli/src/exec/streaming.ts     — StreamingExecRunner decorator → UiSink (TTY default)
apps/cli/src/exec/tracing.ts       — TracingExecRunner decorator (--debug)
apps/cli/src/exec/build.ts         — Factory: picks the right runner from --debug / streaming
apps/cli/src/ui/stream-sink.ts     — UiSink adapter: user-action chunks → gutter lines; query/check → notices (ADR 0043)
apps/cli/src/runtime.ts            — Runtime predicates (single source of truth for color/TTY)

apps/cli/src/commands/from-manifest.ts — Per-plugin citty subcommand factory
apps/cli/src/commands/render-list.ts   — Pure renderer for `list` output blocks
apps/cli/src/commands/spinner.ts       — withSpinner / withUserActionSpinner over a SpinnerDeps

apps/cli/src/bundles/              — Bundle host (v1.1, planned, not in the tree)
├── schema.ts             — zod schema + parser
├── loader.ts             — file/URL/GitHub resolution + extends flattening
├── installer.ts          — dispatches bundle contents to plugins
└── cache.ts              — $XDG_CACHE_HOME/macup/bundles/
```

Adding a new package manager = **one new file** in `apps/cli/plugins/` + **one line** in `registry.ts`. No edits to dispatch, help, or completions. A plugin that tracks packages also adds its applist key to `ApplistKeySchema` and `ApplistSchema` in `apps/cli/src/config/schema.ts`.

Bundles are a **layer above plugins**: they resolve per-plugin package lists and dispatch to existing `plugin.install()` methods. The one addition to the plugin contract is an optional `uninstall?()` method, which the bundle back-out needs (ADR 0039).

### 6.2 Stack

- **Language:** TypeScript strict, ESM, `target: es2022`
- **Runtime:** Node ≥ 20 primary; Bun ≥ 1.1 for dev + `--compile`. ADR 0065 makes the Bun-compiled binary the only artefact, installed from npm through a launcher, and retires the Node floor.
- **CLI dispatch:** citty
- **Interactive surface:** the dashboard of ADR 0064 (`@opentui/core` + `@opentui/react`), shipped. The command line's few yes/no and pick-one prompts are macup's own (`ui/prompt.ts`, ADR 0081), with no prompt library
- **Live UI:** gutter-streamed activity feedback through the `ui/log.ts` print seam (ADR 0043) + macup's own inline spinner (`ui/spinner.ts`) + picocolors (no third-party screen library, no reserved-row chrome). This holds for the command line. The dashboard is the one surface that uses a screen library (ADR 0064)
- **Subprocess:** execa (funnelled through `src/exec/run.ts`, decorated by streaming/tracing runners). `node-pty` is a `devDependency` used only by the pty integration tests in `test/integration/`.
- **YAML:** `yaml` (CST for comment preservation)
- **Schema:** zod
- **Testing:** vitest (unit, integration, regression, conformance); dashboard render tests run under `bun test` (ADR 0066)
- **Lint/format:** biome

### 6.3 Testing strategy

- **Unit**: zod schemas, store mutation, selection classifier
- **Integration**: each plugin against fixture recordings (no live subprocess)
- **Regression**: one test per historical zsh bug
- **Conformance**: parameterised test asserting every plugin obeys the interface contract
- **YAML round-trip**: real tmp dirs, byte-equality on unchanged lines, fuzz on random mutation sequences

---

## 7. Success metrics

### 7.1 Adoption (post-Phase 8)

- **Primary:** weekly npm downloads
- **Primary:** GitHub stars (vanity metric, but useful discoverability signal)
- **Secondary:** homebrew tap installs (tracked via formula analytics)
- **Secondary:** issues filed (engagement signal, even when negative)

### 7.2 Quality

- **CI green rate** on main: >99%
- **Test coverage**: maintain current ~90%+ on core (`src/config`, `src/plugins`)
- **Mean time to triage** new issues: <72h

### 7.3 User-facing

- **Cold `macup outdated`**: <5s on a machine with ~200 packages
- **Dashboard time-to-first-action**: <3 keystrokes from `macup` to a backend's tab

---

## 8. Roadmap

The [v1.0.0 milestone](https://github.com/jv-k/macup/milestone/1) tracks the release
gate. Everything after it carries the `roadmap:post-1.0` label and lives on the
[macup project board](https://github.com/users/jv-k/projects/15); this section lists
the headline arcs, not the full backlog.

### 8.1 Built (v1.0.0 tagged; release gated)

- TypeScript rewrite, plugin architecture
- 9 built-in plugins (brew, npm, pnpm, pip, go, cargo, appstore, xcode, system) plus the composite `all`
- Pins + skip lists, backup/restore, XDG paths, wizard, completions
- `--dry-run` on `install`/`update` (#4); `--json` on `list`, `outdated`, `install`, `update` and `doctor` (#8)
- `macup doctor` self-diagnostic (#42, absorbs #11 `macup info`)
- Shell integration: `eval "$(macup init <shell>)"` with a prompt outdated-check (#24)
- `macup check` for shell prompts and cron (#9)
- `macup undo` (#6) and the config schema `version:` field (#7)
- pip (#10), cargo (#20) and go (#21) plugins
- Package search in the wizard's Track flow (#37)
- `macup self-update`, which upgrades through the install channel (#34, ADR 0069)
- Streaming progress: `StreamingExecRunner` routes user-action subprocess chunks through the gutter `StreamSink` so they stream as transcript lines on a TTY (ADR 0043); `--debug` swaps in `TracingExecRunner` for full annotated traces
- CI pipeline active; release pipeline scaffolded but gated off (nothing is published to npm or Homebrew yet)

### 8.2 Near-term: v1.0.0 release gate, then v1.0.x polish

The release gate is the [v1.0.0 milestone](https://github.com/jv-k/macup/milestone/1).
**#247** (which absorbed #22 and #23) then activates the release pipeline (create the tap, set secrets, publish):
the step that makes macup installable.

v1.0.x polish:

- **#5** Tracked marker in `list --all` + wizard multiselect (re-scoped; tracked-by-default listing already shipped)
- **#14** `macup init`: shipped; scaffolds an applist from what is installed, merging rather than replacing (ADR 0047)
- **#127** `macup init --prune`: shipped; the opt-in other half, untracking what the scan did not find under the keys it covered (ADR 0047 amendment)
- **#16** File logging (`--log`, `MACUP_LOG`): shipped; JSON-lines subprocess records, distinct from `--verbose` (ADR 0045)

### 8.3 Mid-term (v1.1, scriptability + bundles)

- **Bundles**: the headline v1.1 feature (see section 5.8), tracked as epic #32, split into #27 (core) and #29 (surface)
- **#12** Changelog / diff view before updates

### 8.4 Long-term (v1.2+, ecosystem)

- **#88** Unattended operation: `macup schedule` (launchd), with a log and a notification
- **No AI surface.** macup embeds no LLM and ships no MCP server. `--json`, `--dry-run` and the exit codes are the interface for agents (ADR 0067).

### 8.5 Speculative (post-1.2)

- **Third-party plugin ecosystem** (`macup-plugin-*` npm packages)

---

## 9. Known risks & open questions

| # | Risk | Mitigation |
|---|---|---|
| R1 | `bun build --compile` + execa edge cases | CI smoke-tests compiled binary; fallback `@yao-pkg/pkg` |
| R2 | YAML between-item comment drift on splice | Use the `Document` API (`parseDocument`); fuzz test gates changes |
| R3 | Non-semver versions (brew pseudo-versions, mas) | Plugins override `compareVersions`; best-effort with warning |
| R4 | mas maintenance status | Typed `ErrPluginUnavailable`; composite skips gracefully |
| R5 | Linux/Windows plugin contributions without CI | Builtins are darwin-only by design; the conformance suite asserts `supportedOS === ['darwin']`. Cross-platform stays a non-goal until a plugin is contributed with its own CI. |
| R6 | Third-party plugin surface stability | Deferred to post-1.2; interface designed forward-compatible |
| R7 | Remote bundle trust (arbitrary YAML from GitHub) | TOFU caching + `--dry-run` by default on first fetch; show resolved package list before any install. No shell hooks in v1.1. |
| R8 | Bundle `extends` graph complexity | Detect cycles at resolve and abort before any write. No depth cap: the visited set bounds the work to the number of distinct bundles (ADR 0046). Surface the flattened view via `bundle show --resolved` |

---

## 10. Appendix

### 10.1 Naming

- **macup** (chosen): short, memorable, macOS-specific
- Rejected: `mac-updater` (too generic), `macos-updatetool` (legacy; too long)
- Legacy `macos-updatetool` npm package deprecated with redirect message at 1.0

### 10.2 Design principles

1. **Plugins own their semantics**: macup is a host, not a package manager
2. **Declarative over imperative**: YAML manifest is source of truth
3. **Safe by default**: backups, confirmations, dry-run
4. **TTY-aware**: the dashboard when interactive, a one-line hint when piped
5. **No magic**: every subprocess is transparent (`--log` shows exactly what ran)

### 10.3 References

- CLI syntax reference: run `macup --help` (self-documenting)
- Plugin author contract: `apps/cli/plugins/README.md`
