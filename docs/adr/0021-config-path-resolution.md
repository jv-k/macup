# ADR 0021: Config path resolution with XDG and legacy migration

> Status: accepted · Date: 2026-06-19 · Deciders: John Valai

## Context

The `applist.yaml` config has to be findable across setups: power users and CI that override the location, the XDG convention, a sensible default in the home directory, and users migrating from the predecessor tool `macos-updatetool`.

## Decision

`resolveConfigPaths` (`apps/cli/src/config/paths.ts`) resolves in a fixed order: `$MACUP_CONFIG`, then `$MACOS_UPDATETOOL_CONFIG` (deprecated, with a warning), then `$XDG_CONFIG_HOME/macup/applist.yaml` or `~/.config/macup/applist.yaml`. If neither of those exists but the legacy `~/.config/macos-updatetool/applist.yaml` does, it resolves there and offers migration to the new path. (Amended below: macup uses the legacy file in place and does not move it.) Backups live in `<configDir>/backups`. The function is pure (it takes `env`, `home`, and an `exists` probe), so it is unit-testable without touching the real filesystem.

## Alternatives

- A single fixed path. No override for CI or containers, and it ignores the XDG convention.
- XDG only, no legacy handling. Strands users coming from `macos-updatetool`.
- Read the legacy path with no migration offer. Leaves users split across two locations indefinitely.

## Consequences

- Overrides, XDG, and the home default all work, and legacy users get a deprecation warning plus a migration path rather than silent breakage.
- Purity keeps the resolver hermetically testable, in line with ADR 0012.
- The precedence is fixed in code, so adding a new source means inserting it deliberately into the chain.

## Amendment: the legacy file is used in place, not migrated (2026-12-03)

The Decision said macup "offers migration to the new path". No code ever moved the file. `resolveConfigPaths` reported a `legacyMigration` marker, and `macup config` and `doctor` printed "will be migrated ... on first mutation", but the store reads and writes whatever path the resolver chose, so the legacy file stayed where it was.

The promise is dropped rather than built. macup keeps reading and writing `~/.config/macos-updatetool/applist.yaml` in place while no file exists at the current location. The marker is renamed `legacyLocation`. `macup config` and `doctor` now name the legacy location and the current one, and leave the move to the user. The resolution order is unchanged.

Alternatives considered: move the file on the first applist write, with a backup. Rejected for now. It changes where a long-standing user's config lives without a prompt, and a predecessor-tool user is rare. If it is wanted later, it needs its own decision.

The flat pre-1.x key rename (`brew_formulas` to `brew.formulas` and the like) is a separate on-load rewrite in `apps/cli/src/config/store.ts`, with a backup first, and is not affected.
