# ADR 0077: An update defers a package whose app is open, and quits an app only on a person's yes

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

An update of a Homebrew cask or an App Store app replaces the app bundle on disk. When the app is
open, the replacement happens under it: the running copy can crash, lose unsaved work, or keep
the old version until it quits (#254). A person who runs `macup all update` with their editor
open does not expect macup to pull the app out from under them. The triage brief asks macup to
skip such a package for this run, say so in the report, and update it on a later run. The
maintainer's update of the same day makes deferral the default and gives `--no-defer` a way to
quit the open apps first, with a yes from a person.

## Decision

**The host decides, before the batch.** After the plan selects the refs, the host asks which of
them have an app open, holds those back, and hands the rest to `update()`. No plugin's `update()`
changes, and `install` defers nothing.

**`Plugin.appBundles?(ctx, refs)` names the bundles.** It is an optional operation, signalled by
presence (ADR 0039), the same shape as `changes` (ADR 0076): one absolute bundle path or
`undefined` per ref, in order. `brew` reads the `app` artifact of `brew info --json=v2 --cask`,
one call for every cask in the update: the installed `target` brew reports, else the stanza's
renamed target, else the app's file name under `/Applications`. A cask with no `app` artifact
and a formula name nothing, so they are never deferred. `appstore` names
`/Applications/<name>.app` from the name `mas list` prints, and runs nothing. A throw holds back
nothing for that plugin. The rest of the host learns no backend's layout.

**One `lsappinfo list` call for the run, matched on the bundle path.** It runs through
`ExecRunner` as a `query`, and only when some ref named a bundle. `all update` plans every
constituent first, so one call serves every backend. When the call fails, nothing is deferred
and the run continues: a check that cannot see the machine must not block every update.

**`deferred` is an Update outcome.** Each held-back package is in the report with
`detail: "app is open"`, in the text and the JSON, after the packages that ran. Every update
report has `summary.deferred`, `0` when nothing was held back. `deferred` alone never forces a
non-zero exit, the rule ADR 0052 rule 4 keeps for `unavailable`. A dry run reports what it would
defer in the same way. `outdated` is unchanged, so the package stays outdated and the next run
picks it up.

**`--no-defer` updates the package anyway, and asks before it quits anything.** On a terminal,
macup lists the open apps and asks once whether to quit them. On yes it runs
`osascript -e 'quit app "<name>"'` through `ExecRunner` for each, then asks `lsappinfo` every half
second, up to ten seconds, until each app is gone. An app still open at the end is updated anyway
and named in a warning. On no, the update runs with the apps open. With no terminal, or under
`--yes`, it quits nothing and updates. On a terminal, a dry run prints each quit command and
runs none, and under `--yes` it prints none, as the real run quits nothing. macup never
relaunches an app.

**`--yes` joins `update`.** It means "ask nothing": `all update` skips its confirmation, and
`--no-defer` quits no app. A yes given in advance is not a person's yes to quit their app.

## Alternatives

- **The host maps a package to its app itself.** It would have to know brew's artifact JSON and
  the App Store's install path. That is backend knowledge, and the plugin contract exists to keep
  it in the plugin.
- **A capability flag in the manifest.** Presence already says it, as for `changes` and `leaves`,
  and a flag could disagree with the method.
- **Ask `pgrep` for the app's process.** A process name is not unique and can differ from the
  app's name. The bundle path is the identity both sides already have.
- **Fail the package instead of deferring it.** An open app is a fact about the moment, not an
  error, and a failure would turn every update run with an open editor into exit 1.
- **Quit the apps without asking under `--no-defer`, or under `--yes`.** The maintainer rules it
  out: an app quits only on a yes from a person who can see which apps they are.
- **Relaunch the apps after the update.** Out of scope in the brief.
- **Spell the flag `--force`, as `init` does (ADR 0047).** The maintainer's update names `--yes`.
  On `update`, `--force` would read as "quit the apps anyway", the opposite of what it does.

## Consequences

A run with an app open finishes with the rest updated and the open app's package listed as
deferred, and exits `0` when nothing else went wrong. A backend that installs apps implements one
method and gets deferral with no host edit. A cask installed to a custom `--appdir` with no
`target` in brew's JSON is looked for under `/Applications`, so it is not deferred. An App Store
app whose bundle name differs from its store name is not deferred either. `lsappinfo` is a macOS
tool, which the darwin-only scope (ADR 0008) already assumes. An update of a package with an app
now costs one more `brew info` call and one `lsappinfo` call before the batch.

## Amendment: the Dashboard defers open apps too (2026-12-04, #435)

The decision above holds back open apps on the two command-line updates. The Dashboard's updates,
`u` on the marked rows and `U` on a tab, now start the same Update run (ADR 0087), so they hold
back each package whose app is open from the run's one `lsappinfo` lookup. The drawer says each
deferred package with "app is open" before the batches run, and the exit report lists it as
`deferred`. The Dashboard has no `--no-defer`: it always defers, and it never offers to quit an
app.
