# ADR 0097: Bundles are stand-alone, and `extends` leaves the product

> Status: accepted · Date: 2026-12-08 · Deciders: John Valai

## Context

ADR 0041 gave a bundle body an `extends:` list, and ADR 0046 settled how the resolver flattens it:
depth first, left to right, a diamond expanded once, a cycle refused with its path, package lists
merged as a union, and pins and App Store labels taken nearest first with a warning on a pin
collision. Later decisions built on that. ADR 0057 gave every bundle report row a `from <bundle>`
provenance column and `bundle show --resolved` a flattened standalone document. ADR 0061 made
`bundle create` write a name-adopted bundle as an `extends:` row. ADR 0062 kept an `extends` bare
name off the cache, and ADR 0095 let it reach a starter bundle. The Dashboard's BUNDLES tab grew an
Extends column, a Supplied by column on each package, a supplier line, and an `f` key that filtered
an open bundle's packages by the bundle that supplied them.

No starter bundle uses `extends`, and nobody has asked for it since it shipped. It costs a merge
rule, a cycle check, the path rules for a parent entry, a provenance column in every report, a
filter in the Dashboard, and a flag on `bundle show`. Each of those is a place a reader has to
learn, and a test has to hold, for a feature with no user.

The owner decided on 2026-12-08 (#693) to take `extends` out everywhere.

## Decision

**A bundle is stand-alone.** Its body holds its own envelope, packages and pins, and nothing that
names another bundle. Resolve reads the one definition the ladder reaches (ADR 0062) into a flat
list of packages, each once by Package identity, and its pins.

**`extends:` gets no special handling.** The body schema is strict (ADR 0041), so a file that still
carries the key fails as any other unknown top-level key does. There is no dedicated message and no
migration.

**What composition carried goes with it.** The flatten, the cycle and parent-path rules, the
pin-collision warning, the `from <bundle>` column of a bundle report, the `chain` a resolve
returned, and the Dashboard's Extends column, Supplied by column and line, and `f` key all leave
the product.

**`bundle show --resolved` is removed.** With no parents to flatten, what it printed is the
definition, less its description and with a package written twice under two spellings kept once.
`bundle show` and `bundle export` already print the definition, and nothing asks for that
normalised copy, so the flag keeps nothing worth a second spelling.

**`bundle create` captures every adopted bundle as its packages**, whatever the reference that
adopted it, each row marked `from <ref>` in the picker. The new file is stand-alone too.

The resolution ladder stays as ADR 0062 and ADR 0095 set it, for `bundles:` and
`macup bundle install <name>`.

## Alternatives

- Keep `extends` and leave it undocumented. The code, the tests and the Dashboard surface would
  still carry it, which is the cost this ADR removes.
- Keep `extends` but drop the Dashboard's supplier view. Most of the cost is in the resolver and the
  report columns, not the view.
- A dedicated error for `extends:` that names this ADR, or a migration that inlines the parents.
  Nobody is known to have a file that needs either, and the unknown-key error already names the key.
- Keep `bundle show --resolved` as a normalising printer. `bundle export` prints the file, and a
  second spelling of the same output is a flag to maintain for no question it answers.

## Consequences

- A bundle's file is the whole of what it installs. Two bundles that share packages each list them,
  and a package two adopted bundles both name installs once.
- Pins have one rule left: the applist beats a bundle, and the first adopted bundle that pins a
  package beats a later one.
- A file written for an older macup with `extends:` now fails to load, naming the key. Its author
  copies the parent's packages in.
- ADR 0046 is superseded. ADR 0041, 0057, 0061, 0062 and 0095 carry a dated note where their
  decision leaned on `extends`.
