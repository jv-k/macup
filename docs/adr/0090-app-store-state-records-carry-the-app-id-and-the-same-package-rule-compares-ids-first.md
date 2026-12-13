# ADR 0090: App Store state records carry the app id, and the same-package rule compares ids first

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

ADR 0080 stores a name in each `state.yaml` record as the backend reports it, and compares two
records by target, kind and Package identity (ADR 0074). For an App Store app the name is not the
identity. A bundle file lists an app by its id with a label the author chose
(`appstore: { "409183694": Slides }`), and `mas list` reports the same app as `Keynote`.

So one App Store app had two spellings in `state.yaml` that the rule could not join:

- Provenance is written under the name the backend lists after the install (`Keynote`).
- A Last-known record is built offline from the bundle file, so it holds the label (`Slides`).
  It cannot hold the listed name: a fresh record is built the same way on every run, and a
  Last-known record that differed from it would make the bundle look Moved on every run, and would
  count as Surplus, so `bundle update --prune` would remove an app the bundle still lists.

A back-out compared the two, found no Provenance for `Slides`, and kept an app that macup had
installed. The record held no id, so the back-out's ref had none either, and the match against
`mas list` fell back to the name.

## Decision

**An App Store record carries the app's id, and two records with ids are one package when their
ids match.**

- `PackageRecordSchema` takes an optional `id`. Provenance, residue, Last-known packages and pins
  all extend it. `bundles/package.ts` (ADR 0089) writes the id on every App Store record it builds,
  and puts a record's id on the ref it gives, so the listed row matches by id. (Amended below: a row
  from the receipt fallback has no id, so it matches by name.)
- `samePackage` in `bundles/state.ts`: when both records have an id, the same target and id make
  one package, whatever each is named. When either has none, the rule of ADR 0080 applies: target,
  kind and Package identity.
- `STATE_VERSION` stays 1. ADR 0080 allows a record to take a new field without a migration, and
  an older macup reading a newer file drops the unknown key, because the zod `z.object` strips it.

A record that an older macup wrote has no id. It still matches its fresh record by name, because
both were built from the same bundle label, so an old `state.yaml` does not make a bundle look
Moved. A relabelled app is still matched by name wherever one side of the comparison has no id.
The next `bundle install` or `bundle update` rewrites the Last-known set with ids, but an old
Provenance record keeps its first form, because `addProvenance` never replaces a record, and
Provenance is written only when macup installs the app. Until the app is installed again, a
back-out may keep a relabelled app that macup installed, which removes too little: the safe
direction.

## Alternatives

- Store the listed name in the Last-known set. The offline fresh record would differ from it on
  every run, with the Moved and Surplus effects above.
- Bump `STATE_VERSION` and migrate every App Store record to carry an id. The reader would need the
  backend's listing to find each id, and a reader must not run a backend. An old record without an
  id errs safe, so a migration buys nothing.
- Make the id the record's name for App Store apps. Every message that names a package would print
  a number, and every older record would stop matching.

## Consequences

- A back-out removes a relabelled App Store app that macup installed, and a relabel inside a bundle
  is not a move.
- The same-package rule has two branches, and a test table at `samePackage` covers both with the
  mixed case.
- An older macup reading a file this version wrote loses the ids, and falls back to the name until
  this version writes the file again.
- ADR 0080's rule "Names are stored as the backend reports them, and compared by identity" is
  amended for App Store records.

## Amendment: a ref from the receipt fallback has no id (2026-12-05, #475)

When `mas list` returns nothing, the appstore plugin lists each app from its `_MASReceipt` and
`Info.plist`. That source gives the bundle identifier (`com.okatbest.boop`), not the App Store id,
and the plugin used to put it in `PackageRef.id`. Every reader that takes the id as an App Store id
then read the wrong value: `listedRow` and `samePackage` compared it with a real id and never
matched, `recordFor` copied it into `state.yaml`, `bundle create` wrote it into a bundle file, and
`mas uninstall` was given it and failed.

A row from the receipt fallback now carries no `id`. The bundle identifier stays on the plugin's
`MasEntry`, where the Xcode filter reads it, and never reaches a `PackageRef`. `PackageRef.id` holds
only an id the backend assigned. With no id on one side, the rule of ADR 0080 applies to a fallback
row: target, kind and Package identity. So a bundle package or a residue record that carries the App
Store id matches a fallback row of the same name, as it did before this ADR.

Alternatives considered, and rejected:

- Read the App Store id from the receipt's signed payload, or from Spotlight. Spotlight is the
  source that failed.
- Mark on `PackageRef` which kind of id it carries. That changes the plugin contract for one
  fallback.

A fallback-listed app that the user relabelled in a bundle matches by name, so it is missed, as it
was before this ADR. `bundle create` leaves such an app out, as it does any app with no App Store
id on the machine. Uninstalling a ref with no id fails without running `mas`.


## Amendment: an App Store entry holds its ID next to its name (2026-12-13, #730)

`appBundles` above finds an App Store app by the name `mas list` prints, and the applist held
App Store apps by that name alone. But `mas install` in mas 7 takes only an App Store ID. On a
new Mac no listed app has an ID yet, so `mas install "Things 3"` failed for every App Store app,
and an applist could not reproduce a machine's App Store apps.

**The applist stores the ID next to the name, as a Brewfile does** (`mas "Xcode", id: 497799835`).
An `appstore` entry is a name, as before, or `{ name: Things 3, id: 904280696 }`. The store writes
the object form as a one-line flow map with the ID bare, and reads the ID as a string. A
name-only applist stays valid, so `SCHEMA_VERSION` stays 1 and no migration runs.

- **Only a person's command writes an ID.** `macup appstore track <name>` takes the ID from
  `mas list` when the app is installed here, else from the one `mas search` result with that
  exact title, case aside. Several apps with the title, or none, write nothing for that name:
  `track` lists the candidates with their IDs and exits 1. `macup appstore track <id>` writes
  the name `mas` reports. Tracking a name-only entry again adds its ID in place, its comments
  kept. `--dry-run` resolves and prints the IDs and writes nothing. `macup init` writes the ID
  `mas list` gives each app it adds. A read never writes the applist (#708).
- **`Plugin.identify?(ctx, inputs)` finds the IDs.** An optional operation, signalled by presence
  (ADR 0039): one answer per input, the name and ID it found or the candidates. `appstore`
  implements it. The host's `trackPackages` asks it, so `track` and the Dashboard's fix write
  through one path, and the host learns no backend's lookup.
- **Install and update use the ID.** The install plan puts an entry's ID on its ref, as the
  tracked view already did for a bundle's label (ADR 0090), and the applist's own ID comes
  before a bundle's. A name-only entry is still tried by name, and its failure names
  `macup appstore track <name>`.
- **Doctor warns.** The Applist group warns when an entry of a plugin with `identify` has no ID,
  names the entries, says a new Mac cannot install them, and hints the `track` that fixes them.
  The finding carries the names as its `fix`, and the Dashboard's Doctor window shows a Fix IDs
  button, on `f`, that runs the same track, says what it wrote and the candidates of each app it
  could not match, then runs the checks again.

`appBundles` is unchanged: the bundle path still comes from the name.

Alternatives: macup fills the IDs in on a read, from `mas list`. A read must never write the
applist (#708), and an app that is not installed has no ID there. A separate `appstore-ids` map
beside the names. Two lists that must agree drift apart, and a Brewfile reader expects the ID on
the entry.
