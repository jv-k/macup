# Feature requirements catalog

One directory per shipped feature, each holding a single `requirements.md` of testable, implementation-observable statements grounded in the code and docs/PRD.md. Where a doc and the code disagree, the code wins.

| Feature | Hook |
|---|---|
| [Unified outdated view](unified-outdated/requirements.md) | One parallel, failure-isolated pane answering "what's outdated across my whole machine?", with `--json`. |
| [Dashboard](dashboard/requirements.md) | Bare `macup` at a terminal: a full-screen view of every tracked or installed package by backend, with update, install, track, untrack, filter and search one key away. |
| [Applist config and backups](applist-config/requirements.md) | Hierarchical applist.yaml with XDG path resolution, comment-preserving round trips, flat-key auto-migration, atomic saves, timestamped backups, `macup restore` and `macup cleanup`. |
| [Selective updates](selective-updates/requirements.md) | Per-package pins and skip lists classified at update time, so one held-back package never blocks the rest. |
| [Plugin system](plugin-system/requirements.md) | Closed builtin registry, OS and PATH availability filtering, typed `ErrPluginUnavailable`, and the composite `all` with per-plugin error isolation. |
| [Per-plugin package commands](package-commands/requirements.md) | Manifest-generated list, install, update, track, and untrack with tracked-by-default scoping, `--all`, `--only-outdated`, and brew `--cask`/`--formula`. |
| [Scripting surface](scripting/requirements.md) | Clean `--json` on stdout, stable exit codes 0/1/130, non-TTY fallbacks, and env-var switches. |
| [Dry run](dry-run/requirements.md) | `--dry-run` prints every command that would run, per package, and executes none of them. |
| [Self-update](self-update/requirements.md) | `macup self-update` upgrades macup through the package manager that installed it, with `--check` and `--dry-run`. |
| [Shell completions](shell-completions/requirements.md) | zsh, bash, and fish completions generated from the plugin manifests, emitted to stdout or installed to the XDG path. |
| [Terminal UI](terminal-ui/requirements.md) | Splash, gutter-streamed activity feedback (ADR 0043), kind-based output routing, and `--verbose`/`--debug` escalation. |
