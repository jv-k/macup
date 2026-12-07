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

## Amendment: the host's tracked scoping, pins and skips match by identity (2026-12-05, #429)

#268 left four host paths that compared the literal text of a tracked name: tracked scoping in
`list`, tracked scoping in `update`, the pin and skip lookups in `SelectionPolicy`, and the
Dashboard's tracked rows. With a tracked `user/tap/foo` and a brew listing of `foo`, `list` left
`foo` out, `update` never upgraded it, a pin on `user/tap/foo` did not hold, and the tracked row
found no listed row. The upgrade phase of `bundle update` scopes through the same code, so it
skipped a bundle's tapped package, and it held a tapped bundle pin only in the `bundle install`
preview. An App Store app had a second form of the gap: a bundle lists it by id under a label, and
`mas list` may print another name. The owner chose to match every one of these paths by identity.

- **A listed package is tracked when a tracked entry is the same package.** `sameTracked` in
  `plugins/operations.ts` is the one rule: by id where both sides carry one, as `samePackage`
  compares state records (ADR 0090), and otherwise by Package identity. `list` and `update` scope
  through it, `list --all` marks its rows through it, and the Dashboard's tracked row finds its
  listed row through it. A tracked name gets its id from the store's optional `id(key, name)`: the
  tracked view gives the id an adopted bundle lists a label under, and the upgrade phase of
  `bundle update` gives its resolved set's ids. A literal applist entry carries no id, so it is
  matched by name.
- **A pin or skip binds every spelling of its package.** `resolveSelection` and `pinFor` take the
  plugin's identity rule. Within one scope, a pin on the same spelling wins, then the first pin on
  a spelling with the same identity. A subtype layer still beats the flat scope (ADR 0035). Pins
  and skips have no id, so an App Store pin or skip still matches by name.

The applist and the bundles still keep the spelling the user wrote. Nothing is rewritten.

Two tapped spellings of one package, such as `a/tap/foo` and `b/tap/foo`, both match the listed
`foo`. That is one package on this machine, so `list` and `update` treat it as one. `untrack foo`
still stops on the ambiguous name, as #268 decided.

## Amendment: an App Store pin or skip may name the app id (2026-12-05, #485)

This replaces "Pins and skips have no id, so an App Store pin or skip still matches by name" in the
#429 amendment. The applist tracks `appstore` as a list of names and a bundle lists it as an
id-to-label map, so both spellings were already in use. The owner chose to let a pin or skip key on
an App Store app be either its app id or its label.

- **A key may name the listed ref's id.** `policyLookups` in `plugins/selection.ts` matches a key
  in this order: the same spelling, then a key equal to the listed ref's `id`, then the same
  Package identity. `resolveSelection` and `pinFor` take the listed ref, so they pass its id. The
  Dashboard's tracked row passes the id the tracked view gives it. A ref with no id, such as a row
  from the receipt fallback (ADR 0090), matches by name as before.
- **A bundle pin on a label is keyed by the id the bundle lists under it.** `withBundlePins` in
  `bundles/tracked-store.ts` does this, so a bundle pin on `Slides` holds the app `mas list` prints
  as `Keynote`. An applist pin on the id still wins over it, and holds the app. An applist pin on
  the label also wins over it, but the applist keeps that key as written, so it holds only a listed
  app of that name.

Nothing is rewritten: the applist and the bundles keep the key the user wrote.

## Amendment: an applist pin on an App Store label no longer cancels a bundle's id pin (2026-12-07, #525)

This replaces "An applist pin on the label also wins over it" in the #485 amendment. `withBundlePins`
dropped a bundle pin when the applist pinned either the label or the id it was keyed by. The applist
keeps a label pin as written, so when `mas list` prints the app under another name that pin matched
nothing, and with the bundle pin gone `update` held nothing: an applist `Slides: 12.0.0` cancelled a
bundle pin `Slides: 13.0.0` on 409183694, which `mas list` prints as `Keynote`.

The owner chose to stop cancelling.

- **Only an applist pin on the key the bundle pin is keyed by cancels it.** For a re-keyed App Store
  pin that is the id, matched by Package identity as before. An applist pin on the label cancels
  nothing, so the bundle's id pin holds the app.
- **An applist label pin still holds a listed app of that name.** Both pins stay in the policy, and
  `policyLookups` tries the same spelling before the id, so when `mas list` prints the label the
  applist pin wins there.
- **Pins that are not re-keyed are unchanged.** Their key is their name, so an applist pin on the
  same name, or one with the same identity, still wins.

An applist label pin does not take over the bundle's id. That alternative was deferred in #525.
