# ADR 0092: A plugin verb declares its Subtype default, and one module reads its command line

> Status: accepted · Date: 2026-12-05 · Deciders: John Valai

## Context

The rule for which subtype a plugin verb acts on was written in three places (#437). `resolveSubtypeOrExit` in `commands/subtype.ts` returned the first declared subtype when no flag was given. The `list` run body then undid that default by reading `args.subtype`, `args.cask` and `args.formula` by literal name, and the `configSubtype` closure did the same for `pin`, `unpin`, `skip` and `unskip`. The `entryFor` comment in `plugins/subtype-table.ts` restated the rule a third time. The full three-way rule (every subtype for `list`, the first for `install`, `update`, `track` and `untrack`, the flat entry for the pin and skip verbs) is in ADR 0049's Consequences and ADR 0035.

Because two of the three places named brew's flags, a subtyped plugin whose shortcuts were not `cask` and `formula` got the wrong default: `list --beta` listed every subtype and `pin --beta foo 1.0` wrote the flat pin. Only brew declares a subtype table, so no shipped plugin hit this, but it broke ADR 0049's promise that a new subtyped plugin needs no edit to the command factory.

Each run body also read its names (`verbNames`, #407) and its subtype separately, with two error styles: a thrown `ErrUsage` for a bad flag, and a hand-written `error:` line with `process.exitCode = 1` for a bad subtype. The error boundary prints a thrown `ErrUsage` the same way, so the two styles were one style written twice.

## Decision

1. Each verb in the catalogue in `cli/surface.ts` declares its Subtype default: `every` for `list`, `first` for `install`, `update`, `track` and `untrack`, and `flat` for `pin`, `unpin`, `skip` and `unskip`. `pluginSurface` copies it onto each `Verb`. The default is a fact about the verb, the same for every plugin, so it belongs on the host's catalogue (ADR 0059), not on the manifest.
2. `readVerbArgs(plugin, verb, { args, rawArgs })` in `commands/verb-args.ts` is the one reader of a plugin verb's command line. It reads the names against the verb's declared flags first, then the subtype against the plugin's table, and with no subtype flag it applies the verb's Subtype default. A plugin with fewer than two subtypes gets no subtype. It throws `ErrUsage` on every argument error. Each run body makes one call. `readSubtypeArgs(plugin, args, subtypeDefault)` is its subtype half, for `bundle add` and `bundle remove`, which are not plugin verbs and pass `first`. `commands/subtype.ts` is gone, and its helpers are private to the new module.

## Alternatives

- **A table of defaults beside the reader, in `commands/`.** The help copy reads the default too (#437 PR 2), and it could not read a table in `commands/` without `surface.ts` importing from `commands/`, which ADR 0059 rules out.
- **A literal default at each call site.** That is the spread this replaces: the rule stays in several places, and each place can drift.
- **A reader for the subtype only.** It leaves each run body making two calls with two error styles, and the order rule (an unknown flag wins over a bad subtype) lives at every call site.
- **Names from citty's parse.** citty's camelCase lookup accepts `--dryRun` for `--dry-run`, and taking names from its `_` array would rework the #407 fix that keeps a declared flag's value out of the names.
- **An `every` default for `install` and `update`.** It would match the Dashboard's update-all and `macup all update`, but it changes what `macup brew update` does, amends ADR 0035 and ADR 0049, and is a separate product change.

## Consequences

- A new subtyped plugin again needs no edit to the command factory: its shortcut flags reach the right default on every verb.
- The help copy can follow each verb's default (#437 PR 2), from the same field.
- Every argument error on a plugin verb is a thrown `ErrUsage`, printed by the error boundary. The usage branches that citty's required positionals made unreachable are gone.
- The CLI's `install` and `update` still act on the first subtype when no flag is given, while the Dashboard's update-all and `macup all update` act on every subtype.
