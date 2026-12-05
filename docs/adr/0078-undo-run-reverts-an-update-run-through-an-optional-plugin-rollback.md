# ADR 0078: `undo --run` reverts an update run through an optional plugin rollback, from a run record kept apart from the applist

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

`macup undo` reverts the applist file and nothing else. When an update breaks a tool, macup
cannot put the package back, because it never wrote down which version was there before (#252).
The triage brief asks for a record of the versions before each update run, and an undo that
reinstalls them. Three choices follow, and the maintainer confirmed the brief's answer to each
on 2026-12-02: which backends can roll back, where the record lives and how long, and whether
the applist history and the run history share one `undo`.

## Decision

**npm, pnpm and pip roll back. No other backend does.** Each of the three accepts an explicit
version on install: `npm install -g <name>@<version>`, `pnpm add -g <name>@<version>`, and
`pip3 install <name>==<version>`. Homebrew formulas and casks, the App Store, Xcode and system
updates cannot install an earlier version reliably. cargo and go are left out too, because the
maintainer confirmed the three and nothing more. A package from any other backend is reported
`not-reverted`, with the version it had before the run.

**The rollback is an optional `Plugin.rollback?(ctx, ref, version, opts)`, signalled by
presence (ADR 0039).** It has no user-facing verb of its own, so it is not a manifest capability.
It runs through `mutateRefs`, so it goes through `ExecRunner`, honours `--dry-run`, and throws
`ErrMutateFailed` on a non-zero exit.

**The run record is one YAML file per update run, under `$XDG_STATE_HOME/macup/runs/`.** Without
`XDG_STATE_HOME`, the directory is `~/.local/state/macup/runs/`. The file name is the time the
run started (`2026-12-03T10-00-00-000Z.yaml`). The file holds `startedAt` and, for each package
the run will change, its plugin, kind, name, id where it has one, and its version before the run.
A ref whose listing reported no version is left out, because there is nothing to go back to.
macup keeps the last 10 records and deletes older ones when it writes a new one. The record is
state, not config: it is a fact about one machine, so it lives apart from the applist, its
backups, and `state.yaml` (#234). This issue does not wait for #234.

**The record is written before the batch, on a wet run only.** Both `macup <plugin> update` and
`macup all update` write it after planning and confirmation and before the first `update()`
call, so a run cut short still leaves a record. A dry run changes nothing, so it records
nothing. When the state directory cannot be written, macup warns and runs the update anyway,
because the record is a safety net and not a reason to block an update.

**`--run` is the selector, and the two histories stay apart.** `macup undo` keeps its meaning and
its tests: it reverts the applist. `macup undo --run` reverts the most recent update run. It
shows a preview of every package, with the version it goes back to or the reason it cannot, and
asks once. With no terminal, or under `--yes`, it asks nothing. `--dry-run` prints each command
and runs none. Plain `undo` refuses `--dry-run` and `--yes` with a usage error, because ignoring
`--dry-run` there would revert the applist for real.

**The result is a mutation report (ADR 0052) in its own mode, `undo`.** Its outcomes are
`reverted`, `not-reverted`, `failed`, `unavailable` (the plugin is not usable on this machine)
and `planned` (a dry run). The verdict is the backend's listing after the rollback: a package
listed at the recorded version is `reverted`, and anything else is `failed`. The exit code is
non-zero when any package is not reverted, failed or unavailable, which is stricter than the
update rule in ADR 0052 rule 4. An undo is asked to put every package back, so any package left
where the run put it is a shortfall.

**An undo uses up its record when nothing in it is left to retry.** When every package is
`reverted` or `not-reverted`, macup deletes the record, so the next `undo --run` reaches the run
before it. A `failed` or `unavailable` package keeps the record, so the next `undo --run` tries
again.

## Alternatives

- **Homebrew rollback through versioned formulae or `brew extract`.** It works for some formulas
  and for no casks, and the brief puts it out of scope.
- **A capability flag in the manifest.** No user-facing verb renders it, and ADR 0039 signals
  such an operation by method presence.
- **Keep the record in `state.yaml` (#234).** That would make this issue wait for #234, and the
  two hold different facts: provenance is what macup installed, and a run record is what one
  update changed.
- **Keep the record beside the applist backups.** The backups are config history, and they
  follow the applist that `--applist` names. A package version is a fact about the machine,
  whichever applist the run read.
- **One history for config changes and update runs, with `undo` taking the newest of either.**
  A person who ran `track` after an update would revert the `track` and not the update they
  wanted to revert. A selector says which one.
- **Record every outdated package, not only the ones the run will change.** The record would then
  name packages the run never touched, and the undo would reinstall them for nothing.
- **Keep the record after an undo.** A second `undo --run` would then repeat the first one and
  could never reach the run before it.

## Consequences

After an update breaks an npm, pnpm or pip global, `macup undo --run` puts it back in one step.
A Homebrew, App Store, Xcode or system package that an update changed stays changed. The report
names it with its old version and the run exits `1`, so a script sees that the undo was partial.
A new backend that can install a named version implements one method and gets rollback with no
host change. Every wet update writes one small file to the state directory, and macup keeps at
most 10 of them. `undo --run` reverts only the most recent run. To reach an older run, run it
again, one run at a time. The undo report renders as text only for now: unlike an update's,
it has no `--json` mode, which ADR 0052 rule 7 expects of a mutation report. Adding one means
moving the preview to stderr, and is tracked as follow-up work.

## Amendment: the record follows the run's one authorization (2026-12-04, #435)

The decision above has both command-line updates write the record after planning and
confirmation and before the first `update()` call. The Update run (ADR 0087) now owns that order
for every surface that starts it: plan, the caller's prompts, the run's one authorization (ADR
0040), then the record, then the first Backend batch. The record holds only the refs that will
run: a package held back for an open app (ADR 0077) is not in it, and neither is a package whose
backend needed root that the authorization did not grant. Before #435, `macup <plugin> update`
wrote the record before it authorized. No package was ever recorded wrongly, because only `system`
elevates an update and its listing carries no installed version, so `recordUpdateRun` dropped its
refs anyway. The order is now a rule rather than an accident of that.

## Amendment: the Dashboard writes a Run record too (2026-12-04, #435)

The decision above names the two command-line updates as the Run record's writers. The
Dashboard's updates now start the same Update run (ADR 0087), and `src/dashboard/open.tsx` hands
the session the command line's Run record sink, so a Dashboard update writes its record in the
same order: after the run's one authorization and before its first Backend batch. `undo --run`
then reverts a Dashboard update as it reverts a command-line one.
