# ADR 0076: `outdated --changes` links come from an optional plugin lookup, one link per package

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

Before a person takes an update, they want to know what changed, and a major step most of all
(#12). Each backend knows where its packages publish that in its own way: `brew info --json=v2`
has a homepage and a download URL, the npm registry has a repository URL, and pip has project
URLs. The App Store and Xcode have no programmatic source. The triage brief puts the feature on
the read path as a flag, rules out fetching or rendering release notes, and asks that a lookup
which fails never fails the command.

## Decision

**`Plugin.changes?(ctx, refs)` is an optional operation, signalled by presence (ADR 0039).** It
answers one `PackageChanges | undefined` per ref, in order. The host calls it only under
`macup outdated --changes`, with the plugin's outdated refs, so `outdated` without the flag runs no
extra subprocess. A throw costs that plugin's rows their links and is logged at debug level.

**One link per package.** `PackageChanges` holds one `url`, and `--json` adds it to each entry as
`changesUrl`. The releases page of a GitHub source wins over a homepage, because it is where a
version's changes are written. `changesFrom` in `src/plugins/changes.ts` holds that rule once for
every plugin. (Amended by ADR 0083, #401: `url` is optional, and a backend with no page to link
answers a `title` instead, which `--json` adds as `changesTitle`.)

**A major step is a rise in the leading version number**, read by the host from the versions the
listing already reports. It needs no lookup.

## Alternatives

- **A capability flag in the manifest.** Presence already says it, as for `search` and `leaves`,
  and a flag could disagree with the method.
- **The homepage and the releases page both.** Two links per row double the width of the text
  output, and the brief names one JSON field.
- **Fetch and render release notes.** The brief rules it out. It would need a parser per source
  and network access the backends do not otherwise need.
- **`npm diff` for npm packages.** Out of scope in the brief, and a diff of a minified package
  says little about what changed for its user.

## Consequences

A backend with a source of links implements one method and gets `--changes` and `changesUrl` with
no host edit. A backend with none, such as appstore and xcode, declares nothing. A version scheme
that bumps its leading number on every release, such as Firefox's, has every step marked major.
`system` updates are listed with `installed: false`, which keeps them out of `macup outdated`
before this lookup runs, so they get no description yet.
