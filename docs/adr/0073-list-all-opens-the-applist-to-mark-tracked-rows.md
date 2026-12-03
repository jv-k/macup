# ADR 0073: `list --all` opens the applist to mark the tracked rows

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

ADR 0054 gave `listPackages` the applist as a thunk and opened it only when tracked scoping needed it. Under `showAll` it never ran, because opening the applist migrates a pre-1.x layout and is not a read. A malformed applist therefore could not fail `list --all`.

Issue #5 asks `list --all` to mark the rows the applist tracks, in text and as `tracked: boolean` in `--json`. The tracked names come from `trackedNames` (ADR 0054). A listing that marks tracked rows has to read the applist, so the rule that `showAll` never opens it cannot stand.

## Decision

Under `showAll`, `listPackages` opens the applist after the probe, as it does for tracked scoping, and returns the names it tracks for the scope as `ListResult.tracked`. It does not filter on them. A plugin with no applist keys still never opens the applist, and its `tracked` is empty. A store error propagates, as it does for `list` without `--all` and for `update --all`.

## Alternatives

- **Read the tracked names in the command.** That keeps `listPackages` as ADR 0054 left it, but the command then repeats the operation's no-keys guard and its set build, and the read runs outside the `list` spinner. ADR 0054 keeps the verbs' applist reads in the operations module.
- **Catch a store error under `--all` and show no marks.** That keeps `list --all` as a way to see installed packages past a broken applist. But it hides a real error behind output that looks complete, which `runList` already refuses to do for `list`.

## Consequences

- `list --all` and `update --all` now behave alike: both open the applist, both migrate a pre-1.x layout, and both fail on a malformed file.
- A malformed applist no longer leaves `list --all` as a fallback view. The user fixes the file, or names another one with `--applist`.
- `ListResult.tracked` is present only under `showAll`, so a consumer that receives it knows the listing is unscoped.
