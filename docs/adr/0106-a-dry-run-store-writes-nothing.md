# ADR 0106: A dry-run store writes nothing

> Status: accepted · Date: 2026-12-14 · Deciders: John Valai

## Context

`ConfigStore.load()` migrates an applist in the pre-1.x layout and writes the result, with a
migration backup first. Every applist verb loads the store through `getStore` before it checks
its own `--dry-run`, so a dry run on an old applist rewrote the file and took a backup (#708).
The coding standards say every filesystem call is gated by the dry-run check, with no
exceptions.

The flag is parsed by each command, after bootstrap has built `getStore`. Nothing in the
`ExecRunner` carries it, and the store took no part in a dry run. Only `track` and the
`plugins` toggles declare `--dry-run`. The other applist verbs do not. Typed after the verb,
the flag is rejected before the verb runs. Typed before the plugin name
(`macup --dry-run brew untrack git`), the verb runs and reaches `save()`, and the parser rejects
the flag only after that (#758).

ADR 0058 rejected a `load({ readOnly: true })` flag, because one method would then have two
contracts and a wrong value at a call site would rewrite the user's file.

## Decision

Bootstrap reads `--dry-run` from the raw argv, before any `--`, as it reads `--json` (ADR 0086),
and builds every store of the run with `{ dryRun }`. A dry-run store writes nothing. `load()`
migrates in memory and reports `wouldMigrate`, and bootstrap prints one `[dry-run]` line for it.
`save()` returns `{ changed: false }` without touching the disk.

## Alternatives

- **Pass the flag to `getStore()` at each call site.** Every verb would change, and a verb that
  forgot the argument would write again. The store is the one place every write passes.
- **A flag on `load()`.** The alternative ADR 0058 rejected, for the reason it gave.
- **Let `load()` never persist a migration, and leave it to the next `save()`.** A real run that
  reads and never saves would then migrate the file on every run without writing it, and the
  migration backup would carry a verb's label instead of `migration`.
- **Gate only `load()`.** A verb without its own `--dry-run` would then print that a real run
  would migrate the file, and write it in the same run.

## Consequences

- A store's write contract is fixed when it is built, for the whole run, so no call site can pass
  the wrong value.
- A verb that declares no `--dry-run` writes nothing when the flag is typed before the plugin
  name, but still prints its success line and then exits 1 with the usage error. #758 rejects
  the flag before the verb runs.
- `--dry-run` has two readers, the raw-argv read in bootstrap and each command's own parse. They
  agree because both see the same argv.
