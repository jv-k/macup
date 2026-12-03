# Applist config and backups

`applist.yaml` is the declarative manifest at the center of macup (PRD goal G2): the single source of truth for which packages each machine tracks, portable via dotfiles (G7). Every mutation is guarded by timestamped backups, atomic writes, and interactive restore, per the PRD's safe-by-default goal G3.

## Requirements

### Path resolution

1. The config path resolves in this order: `--applist <path>`; `$MACUP_APPLIST`; `$MACUP_CONFIG`; `$MACOS_UPDATETOOL_CONFIG` (honored with a deprecation warning); `$XDG_CONFIG_HOME/macup/applist.yaml`, defaulting to `~/.config/macup/applist.yaml`; and, only when the new path does not exist, the legacy `~/.config/macos-updatetool/applist.yaml`, which is read and written in place and never moved; `macup config` and `doctor` name it and the current location to move it to.
2. `--applist` and `$MACUP_APPLIST` name the applist explicitly (ADR 0044): a leading `~` expands, a relative path resolves against the working directory, and a path that does not exist raises `ErrApplistNotFound` naming the absolute path rather than being created on first write. The diagnostic commands (`macup config`, `macup doctor`) still report a missing explicit applist instead of failing on it.
3. The backup directory is always `backups/` next to the resolved applist file, and a backup filename leads with the applist's basename stem, so applists sharing a directory never share a backup set.
4. `macup config` prints the resolved path and its source, whether the file exists, schema validity (with the zod issue list on failure), pin and skip counts, the backup dir, and any deprecation or legacy-migration notice.

### Schema and layout

5. The file validates against the zod `ApplistSchema`: an optional `version` (the schema version), list keys `appstore`, `npm`, `pnpm`, `pip`, `go`, `cargo`, `brew.formulas`, `brew.casks`, plus `pins` (plugin to name to version) and `skip` (plugin to name list). A file that fails validation raises `ErrInvalidConfig` and the command exits 1.
6. Loading a missing file yields an empty document rather than an error; the file is created on first save.
7. YAML round-trips through the CST so user comments and formatting on unchanged lines survive edits.
8. On load, pre-1.x flat keys (`appstore_apps`, `npm_apps`, `pnpm_apps`, `brew_formulas`, `brew_casks`) are auto-migrated in place to the hierarchical layout; the rewrite is preceded by an `applist_migration_<timestamp>.yaml` backup and announced with the backup path.

### Saves and backups

9. Saves are crash-safe: content is written to a sibling `.tmp` file and renamed over the live file (atomic on POSIX).
10. A save whose serialized text is unchanged writes nothing and creates no backup, so no-op mutations cannot spam the backup dir.
11. Every changing save of an existing file first copies it to `backups/<applist-stem>_<operation>_<YYYY-MM-DD_HH-MM-SS>.yaml` (`applist_…` for the default applist); same-second collisions get an incrementing `_N` suffix instead of overwriting an earlier backup.
12. Commands that trigger a backup echo the backup path (`Backup: ...`) after reporting the change.

### Restore and cleanup

13. `macup restore` lists backups newest first, asks for a target and a confirmation (default No), then copies the chosen backup over the live applist; with no backups it prints `No backups found` and exits 0.
14. `macup undo` reverts to the newest backup: it shows a diff, asks for confirmation (default No), snapshots the current file first as an `undo` backup, then restores.
15. `macup cleanup` lists the active applist's backups, requires confirmation (default No), deletes them all, reports the count, and removes the backup dir if it is left empty. Another applist's backups in the same directory are left alone.

### Scaffolding

16. Bare `macup init` scans every available plugin, collects what each reports as installed, and merges those names into the applist under the key that plugin's `track` verb writes to (ADR 0047). Where a plugin can tell a chosen install from a dependency it declares `leaves()`, and the scan files those rather than the whole closure (ADR 0051). Homebrew formulas are the case today, and a plugin without the operation is scanned as before. It never replaces the file: pins, skip lists, and comments survive, and a second run adds nothing. An empty applist is written without a prompt; a populated one prompts, and under a non-TTY refuses with a pointer at `--force` rather than rewriting a config unattended. `--dry-run` prints the plan and writes nothing. An unavailable backend is reported and skipped, not fatal.
17. `macup init --prune` untracks, under the keys the scan covered, the names the scan did not find (#127, ADR 0047 amendment). It prints what it would untrack by key and asks its own confirmation. Under a non-TTY it refuses and points at `--force`. Keys of an unavailable or failed backend are never consulted. Pins and skip entries for a pruned name stay. A tracked name is stale only when the key's full listing lacks it, so a tracked dependency stays, and names compare by package, so a tracked `user/tap/foo` matches a listed `foo` (#170, #178). `--dry-run --prune` names the entries it would untrack by key, through the store's read that never writes, and leaves the directory byte-identical (#171).

## Source of truth

- apps/cli/src/config/schema.ts, apps/cli/src/config/paths.ts, apps/cli/src/config/store.ts, apps/cli/src/config/backup.ts
- apps/cli/src/commands/config.ts, apps/cli/src/commands/restore.ts, apps/cli/src/commands/undo.ts, apps/cli/src/commands/cleanup.ts
- apps/cli/src/commands/init-scaffold.ts (detection and the merge), apps/cli/src/commands/init.ts (the dispatch)
- apps/cli/test/integration/config/store.test.ts, apps/cli/test/integration/config/backup.test.ts, apps/cli/test/unit/config/paths.test.ts, apps/cli/test/unit/config/schema.test.ts
- apps/docs/content/docs/guides/configuration.mdx, apps/docs/content/docs/reference/config-schema.mdx

## Out of scope

Backing up anything other than applist.yaml. Installed package state is owned by each package manager.
