# ADR 0074: `packageIdentity` is an optional manifest rule, and the applist keeps the user's spelling

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

`macup init` compares the names the applist tracks with the names a backend lists. Until now the
comparison was literal. Homebrew lists a tapped formula or cask by its bare name, so a tracked
`user/tap/foo` and a listed `foo` did not match: `init --prune` reported the tracked entry stale, and
the merge added `foo` beside it (#170). How a backend spells one package in more than one way is
per-backend knowledge, and `CLAUDE.md` keeps that inside the plugin. `init` must not learn brew's
tap syntax.

The manifest already has a precedent for a pure rule a plugin can override: `compareVersions`
replaces the default semver comparison for a backend whose versions are not semver.

## Decision

**`PluginManifest.packageIdentity?(name)` maps a name to the package it denotes.** The default is
the name itself, so a plugin that has one spelling per package declares nothing. brew declares it:
a name with three non-empty `/` segments is a tap-qualified name, and it denotes its last segment.

**The host compares names by identity and never rewrites them.** The scan records each key's rule
beside its listing. The merge adds a found name only when no tracked name has its identity, and the
prune untracks a tracked name only when no installed name has its identity. The applist keeps the
spelling the user wrote, and a prune removes that spelling.

## Alternatives

- **Strip the tap in the scaffolder.** That is the per-backend knowledge the plugin contract exists
  to contain, and a key-based rule in the host would apply to every backend that shares the key.
- **Have brew list tap-qualified names.** `brew list` prints bare names, and qualifying them would
  need a tap lookup per formula. It would also change every other consumer of `list()`.
- **An optional `Plugin` method that takes the context.** The rule is pure string work with no
  subprocess. A manifest function, like `compareVersions`, says that.
- **Rewrite the tracked name to the bare one.** The tap in the spelling is how another machine
  installs the package, so dropping it loses information the user wrote on purpose.

## Consequences

- `init`, and `macup diff` (#256) when it reuses this reconciliation, compare by package rather
  than by spelling.
- `macup <plugin> untrack` still matched the literal spelling when this ADR was accepted. #268
  brought the verb and the dashboard's untrack in line: the same spelling wins, then the one entry
  with the same identity, and the applist's spelling is what goes. A name that two entries answer
  to, such as `foo` for `a/tap/foo` and `b/tap/foo`, stops the call before it writes anything, and
  the user gives the full spelling instead. The dashboard's installed view marks a listed name
  tracked by the same match, so it no longer offers to track `foo` beside a tracked `user/tap/foo`.
- A plugin whose backend has aliases has one place to declare them.
