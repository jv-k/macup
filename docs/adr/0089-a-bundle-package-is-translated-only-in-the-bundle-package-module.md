# ADR 0089: A bundle package is translated only in the bundle package module

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

One bundle package has four spellings. The bundle file has its flat package and its flat pin
(`FlatPackage`, `FlatPin`). `state.yaml` has a package record and a pin record (ADR 0080). A plugin
acts on a `PackageRef`, and a backend lists a `PackageStatus`. ADR 0041 left `bundle create` and
`bundle install` to each own a small translation between them. By #431 nine callers did so by
hand:

- `bundles/adopted.ts`, `bundles/machine.ts` and `bundles/resolve.ts` each read a plugin's
  `configKeys` and `subtypes` table to turn a key into a record, a record into a key or a ref,
  and a ref into a record.
- Three exported types described one resolved package: a `BundlePackage` in `bundles/resolve.ts`,
  a `BundleRef` in `bundles/install.ts`, and another `BundlePackage` in `dashboard/bundles.ts`.
- `bundles/install.ts` and the BUNDLES tab each picked a bundle pin with their own rule, and the
  tab disagreed with the CLI on a Dangling bundle's flat brew pin and on a cask with two pins.
  #449 fixed the tab, but the two copies of the rule remained.
- Two constructors built the Package identity rule (ADR 0074): `identityRuleFor` in
  `bundles/resolve.ts` and `identityRule` in `plugins/operations.ts`.

ADR 0049 made `plugins/subtype-table.ts` the one reader of the subtype table, but it had no lookup
from an applist key to its manifest or from a kind to its subtype, so no file under `bundles/`
used it.

## Decision

**A bundle package is translated only in `bundles/package.ts`.** New bundle code calls the module
and does not read `configKeys` or `subtypes`, or build a ref or a record, by hand.

The module exports one row type, `BundlePackage`: the target, the ref the plugin acts on, the
`state.yaml` record, the bundle pin that applies, and the bundle that first listed it. One builder,
`bundlePackages`, makes the rows from a `FlatBundle` or from a Last-known set, through one path, so
a fresh bundle and a Dangling one cannot differ. `bundleRecords` gives a flattened bundle as a
Last-known set stores it.

Callers then ask four questions:

- `listedRow`: the listed row for a package. It matches by the backend id where both sides have
  one, else by kind and Package identity.
- `refFor`: the ref for a record.
- `recordFor`: the record for a listed ref.
- `keyFor`: the applist key for a record.

Two small helpers serve the applist's literal lists and the tracked view, which spell a package by
key and name: `recordForKey` and `targetForKey`.

The module owns the pin rule, the identity rule, the subtype-table reads, and the App Store label
and id:

- **Pin rule.** A pin matches by Package identity, a flat pin covers every subtype, and a pin on
  the package's own subtype beats a flat one (ADR 0035). The applist beats a bundle in the tracked
  view, and the resolver takes a nearer bundle's pin over its parents' (ADR 0046).
- **Identity rule.** `identityRuleFor(plugins)` is a per-target wrapper over
  `identityRule(manifest)`, so the rule has one body.
- **Subtype table.** The module reads the table only through `plugins/subtype-table.ts`, which
  gains two reverse lookups: `manifestForConfigKey` (applist key to manifest) and `subtypeForKind`
  (kind to subtype entry).
- **App Store.** A row's ref carries the app's id and its label as the name.

`samePackage` stays in `bundles/state.ts` as the rule for two records. The module serves
`bundle install`, `update`, `diff` and `uninstall`, the bundle parts of the tracked view, and
`bundle create`. The BUNDLES tab and `doctor` move onto it next (#431). The host paths that match
by spelling outside bundles are out of scope (#429).

## Alternatives

- Keep the per-verb translations and add a conformance test that compares them. It catches a
  difference after it is written, and each new verb still writes its own copy.
- Put the module under `plugins/`. `PackageRecord` and the Last-known set belong to `state.yaml`,
  and `plugins/` imports nothing from `bundles/`, so the module would have to move them too.
- Give the row a method per question. A row built from a Last-known set has no listing, and the
  ref-for-record and record-for-ref questions start from a record or a ref, not a row, so free
  functions fit the callers better.

## Consequences

- A rule about a bundle package changes in one file, and one table test at the module's seam,
  `test/unit/bundles/package.test.ts`, covers every spelling for brew, the App Store, npm and a
  synthetic subtyped plugin. The synthetic plugin proves the module holds no brew literal.
- A new subtyped backend is a bundle target with no edit to bundle code: its table reaches the
  module through the two reverse lookups.
- A new bundle verb gets the pin rule and the identity rule for free, and a reviewer can reject a
  hand-built ref or record by pointing at this ADR.
- Until the BUNDLES tab moves, `bundles/adopted.ts` and `bundles/resolve.ts` keep the names it
  imports (`keyForRecord`, `manifestForKey`, `subtypeForRecord`, `identityRuleFor`) as aliases
  over the module.

## Amendment: a kind-less record takes its target's first subtype (2026-12-05, #473)

`refFor` gave a record with no `kind` the kind `record.target`, so a kind-less brew record got the kind `brew`. Brew lists only `formula` and `cask`, so `listedRow` never matched it, and `keyFor` in the same module filed the same record under brew's first key. Only an old or hand-edited `state.yaml` holds such a record, because `bundleRecords` always writes a kind for brew.

**A kind-less record of a subtyped target takes its first subtype's kind and subtype id.** The first declared subtype is a subtyped target's default (ADR 0049), so the ref and the key now agree: a kind-less brew record is kind `formula`, subtype `formulas`. A record of a target with no subtypes keeps the target id as its kind, as before. The change reaches `bundle diff`, the back-out and the BUNDLES tab together, since all three take the ref from `refFor`.

A kind-less pin is a different thing: it is a flat pin, and a flat pin covers every subtype (the pin rule above). The module answers a pin record's subtype with `pinSubtype`, which keeps a kind-less pin flat, and the pin slots and the tracked view's bundle pins both ask it rather than `refFor`.

Alternatives considered for the amendment:

- Leave `refFor` as it was. The BUNDLES tab, `bundle diff` and the back-out then never match a kind-less brew record against brew's listing, while `keyFor` files it as a formula.
- Drop a kind-less record of a subtyped target as unknown. It would vanish from every bundle surface over a spelling `state.yaml` used to accept.
