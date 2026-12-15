# ADR 0087: An install or update is one run, planned then applied in the plugin layer

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

The order of an install or update is an interface every surface has to know. Before #435,
`macup <plugin>` (`runInstall` and `runUpdate` in `src/commands/from-manifest.ts`) and `macup all`
(`runCompositeMutation` over `src/commands/composite-mutate.ts`) each wrote that order out, and
each enforced a different set of rules. `macup <plugin> update` wrote its Run record before it
authorized. `all update` kept only `selectUpdate(...).refs`, so it printed no withheld bucket and
said nothing about a pin it could not enforce (ADR 0034). A single-backend install took its
listing before after the password prompt. A failed planning listing on a single-backend run
escaped as a thrown error, though #430 already reported the same failure after the batch. The
Dashboard and the upgrade phase of `bundle update` type the order a third and fourth time.

ADR 0054 made the verbs operations that return data, and left install and update as command
bodies. #430 put one backend's share of a run in `runBatch`. Nothing owned the run as a whole.

## Decision

An install or update is one run, the Install run / Update run (`CONTEXT.md`), in
`src/plugins/run.ts`, on top of `runBatch`. Every surface passes its backends, a scope and a
policy, and renders what comes back.

1. **Two phases.** `planInstallRun` and `planUpdateRun` return one `RunPlan`: per backend, the
   refs, the listing before, the withheld buckets and the unmatched names. It also carries the
   `skip.all` exclusions, the open apps and the packages deferred for them, the count, and the
   Run record batches, empty for an install. `applyRun(plan, { ctx, authorize, recordRun, progress })` runs
   it and returns one `PluginRun` per backend, the deferred and withheld data, and the backends
   that would run as root on a dry run. The per-verb facts stay in `MUTATE_VERBS`.
2. **One order for every run.** Plan, with the open-app hold-back (ADR 0077). Then the caller's
   prompts: the withheld lines, the confirmation, and the quit offer, which stay in the command
   layer (ADR 0054), since each has one production adapter. Then one authorization for the acting
   backends that need root (ADR 0040). Then the Run record, over only the refs whose backend
   needs no root or got it (ADR 0078). Then a Backend batch per backend, each listed again right
   after its own batch (ADR 0052).
3. **The scope.** Names, refs per backend, a subtype, show all, a listing per backend, and
   whether the run is the Composite's, which is when `skip.all` drops whole backends (ADR 0037).
   Refs match by kind and name, so a formula and a cask with one name stay apart (ADR 0035). A
   listing a surface already holds stands in for that backend's planning probe.
4. **The policy.** `dryRun`, `defer` and `healthCheck`. Dry run is one flag the run owns (ADR
   0056): plan still probes and finds open apps, and apply skips the authorization, the record
   and the listing after each batch. The adapters never see the flag.
5. **Planning never throws for a backend.** A backend whose planning probe does not answer is a
   plan entry, `unavailable` or `failed`, carrying the probe's error. A single-backend run
   rethrows an unavailable backend's `ErrPluginUnavailable` (ADR 0052 rule 5). It reports a
   failed listing as a failed backend, text or `--json`, with exit 1 (rules 4 and 7).
6. **The run types live in the plugin layer.** `RunPlan`, `BackendPlan`, `RunResult` and the
   `PluginRun` kinds are data the command layer imports. `composite-mutate.ts` is gone, with
   `ConstituentPlan` and `ConstituentOutcome`. The flag interfaces in `from-manifest.ts` are
   `InstallFlags` and `UpdateFlags`, so `InstallRun` and `UpdateRun` do not clash with the term.

`macup <plugin>` and `all` drive the run from this ADR on. The Dashboard and the upgrade phase of
`bundle update` follow in the next two steps of #435.

This amends ADR 0054, which left install and update as command bodies.

## Alternatives

- **One call that plans and applies, with a confirm callback.** The quit offer and the
  confirmation each have one production adapter, and the Dashboard renders its own confirmation
  from the plan. A callback would move prompts into the plugin layer for one caller each.
- **Keep the order in the command layer and share helpers.** That was the state before: each
  surface still typed the order, and the rules drifted between them.
- **A run that always probes.** The Dashboard already holds a listing per backend. A probe on
  every run would add one listing per backend to each Dashboard update.
- **Separate install and update modules.** The order, the authorization and the batches are the
  same for both. One module with two plans keeps them from drifting.

## Consequences

Each run rule has one implementation and one test case, in `test/integration/plugins/run.test.ts`.
The surfaces' tests keep their flags, prompts, rendering, exit codes and `--json`.

`all update` now prints every withheld bucket for each backend, one line per bucket under the
backend's id, which closes the ADR 0034 gap. `macup <plugin> update` authorizes before it records.
A single-backend install takes its listing before at plan time, ahead of the password prompt.
Every install plan runs `check()` before it reads the applist, so a missing backend fails first.

A failed planning listing on a single-backend run is now reported, not thrown: the report prints
the backend as failed and the run exits 1. A planning probe now runs `check()` once, where
`macup <plugin> install` ran it once of its own and once more in the probe.

`all` verifies each backend right after its own batch, which #430 introduced and which changed
the order of its output: each backend's "Verifying" spinner now follows its own batch, not the
last one. The open-app lookup belongs to the plan, so `macup <plugin> update` checks for open apps
before it prints the withheld lines.

## Amendment: the Dashboard starts the run (2026-12-04, #435)

The Dashboard now starts its installs and updates through this run. It plans with the refs of the
marked rows and its table's listing per backend, so it lists each backend once. Two adapters join
`applyRun` for it. `listAfter` lists a backend after its batch in place of the probe, so the
listing that judges the batch is the Dashboard's own check, the one its table shows next.
`progress.onRun` hears each backend's `PluginRun` as its batch ends, so the drawer says a
backend's outcomes while the run goes on, and a run cut short by the quit keeps the backends that
had ended. The ALL tab's `U` scopes as `all update` does, and a backend tab's `U` stays tracked.

## Amendment: the upgrade phase of `bundle update` starts the run (2026-12-04, #435)

The upgrade phase of `bundle update` now plans and applies through this run, after its place
phase. It plans over the bundle's resolved set as the tracked names, with the bundle pins laid
under the applist's, and its authorize adapter returns the elevation the bundle update already
holds (ADR 0040, ADR 0063 amendment). With it, the four surfaces this ADR names, `macup <plugin>`,
`all`, the Dashboard and the upgrade phase of `bundle update`, all start this run. The place phase
of `bundle install` and `bundle update` still runs its own install batch, because it installs with
provenance (ADR 0038). The bundle back-out runs its own uninstall batch (ADR 0039).

## Amendment: the install phase of a bundle starts the run, and the back-out keeps its batch (2026-12-06, #471)

The install phase of `bundle install`, which `bundle update` shares as its place phase, now
plans and applies through this run. It plans with each target's absent refs and the listing its
preview already took, so no target is probed twice, and its authorize adapter returns the
elevation the caller already holds (ADR 0040). It reads each backend's `PluginRun` and classifies
by package identity (ADR 0074), adding provenance for each package it installed (ADR 0038). A ref
is failed by the failure the run records under its own key, as the install report reads it. An
install has no Run record and holds nothing back for an open app, so the phase installs what it
did before.

The bundle back-out keeps its own `runBatch`. A back-out removes packages, and neither the
Install run nor the Update run plans a removal: a back-out through either one would need a third
kind of run, a removal run, for one caller. The back-out's order is its own (ADR 0039, ADR 0080):
the state lock, the residue for a declined authorization, and a batch per target. With this,
`runBatch` has two callers, this run and the back-out, and no surface outside
`src/plugins/run.ts` writes the install or update order itself.

## Amendment: the ALL tab's `U` stays tracked (2026-12-14, #748)

The owner decided on 2026-12-13 that Update all on the ALL tab updates only what its dialog
lists. This replaces the first amendment's rule that the ALL tab's `U` scopes as `all update`
does. That rule upgraded untracked packages that the dialog and the count never listed. The
ALL tab's `U` now plans with tracked scoping, as a backend tab's `U` does. It is still the
Composite's run, so a backend listed under `skip.all` sits it out (ADR 0037), and the run window
names it. The count, the dialog and the run window's queue read one set of rows, which leaves
out the same backends. `macup all update` on the command line still updates every outdated
package, tracked or not.
