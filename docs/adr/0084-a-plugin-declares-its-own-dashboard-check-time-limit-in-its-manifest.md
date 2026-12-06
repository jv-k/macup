# ADR 0084: A plugin declares its own dashboard check time limit in its manifest

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

The decision for #303 put a time limit on the dashboard's backend checks: 30 seconds for each
backend, and 90 for brew, because `brew outdated` asks the network about every formula and cask
(ADR 0050, amendment of 2026-12-03). The build for #332 kept the longer limit in the dashboard as
`SLOW_CHECKS = { brew: 90_000 }` in `apps/cli/src/dashboard/checks.ts`.

That map names a plugin outside the registry. `docs/CODING_STANDARDS.md` (Data-flow) says plugin
manifests drive the host and a plugin list is never hard-coded outside the registry. A new backend
with a slow check, such as one that asks a remote index, would need an edit to the dashboard. The
one-file-plus-one-line rule for adding a package manager would then break. The review of #332
deferred the fix because it changes the plugin contract (#372, now part 8 of #399).

## Decision

**`PluginManifest` gains an optional `checkTimeoutMs`, in milliseconds.** It is how long the
dashboard's check of that backend may take when the default is too short. brew declares `90_000`.
Every other built-in declares nothing and keeps the dashboard's default, `CHECK_TIMEOUT_MS`
(30 seconds). The dashboard reads the limit from the manifest, and `SLOW_CHECKS` is gone.

The field holds a fact about the backend, not a user setting. The applist has no key for it. The
command line still passes no limit, as ADR 0050's amendment decided, so the field reaches the
dashboard's checks alone.

## Alternatives

- **Keep `SLOW_CHECKS` in the dashboard.** No contract change, but the dashboard keeps a list of
  plugin ids, and a new slow backend needs an edit outside its own file.
- **A `slowCheck: true` flag that picks one fixed longer limit.** Smaller to declare, but it bakes
  brew's 90 seconds into the host as the only other value, and the next backend that needs 60 or
  120 seconds reopens the contract.
- **A user setting in the applist.** A person could tune it for a slow network, but no one has asked
  for that, and the limit's reason is the backend's own work. A setting can come later and override
  the manifest value without changing this field.

## Consequences

- A plugin with a slow check declares the limit in its own file, and the dashboard needs no edit.
- The manifest is a TypeScript object, not validated input, so nothing checks the value at run
  time. A plugin that declared 0 would time out every check at once. The conformance suite does not
  check the field yet.
- The plugin authoring guide (`apps/cli/plugins/README.md`) lists the field with the others, so a
  plugin author finds it where the manifest is documented.

## Amendment: the conformance suite checks the value (2026-12-05)

The second Consequence left the field unchecked. The conformance suite (`apps/cli/test/unit/plugins/conformance.test.ts`) now fails for a builtin whose `checkTimeoutMs` is declared and is not a positive integer, so a `0`, a negative or a fraction is caught before the dashboard runs it (#426). The value is still not validated at run time, because the manifest is still a TypeScript object a builtin declares in source.
