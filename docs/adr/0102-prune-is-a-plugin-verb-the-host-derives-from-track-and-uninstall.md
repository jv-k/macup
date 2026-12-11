# ADR 0102: Prune is a plugin verb the host derives from track and uninstall

> Status: accepted · Date: 2026-12-11 · Deciders: John Valai

## Context

macup can say what is installed but not tracked: `macup diff` reports that side of Drift. It cannot
act on it. A package leaves the machine only through a bundle back-out, `bundle update --prune`, or
the Dashboard's Uninstall on one row at a time (ADR 0039 and its #534 amendment).

Other tools close this loop. `brew bundle cleanup` uninstalls every formula and cask that the
Brewfile does not list. nix-darwin's `homebrew.onActivation.cleanup` takes `none`, `check`,
`uninstall` or `zap`. Both are limited to Homebrew. macup holds the one declared list that covers
every backend, so a cleanup across Homebrew, npm, pnpm, pip, go, cargo and the App Store is a
removal only macup can perform. ADR 0039 rejected `macup <plugin> uninstall` because it would be a
passthrough with no unique value. This verb has that value.

Two names were taken. `macup cleanup` deletes backup files. `prune` already appears twice:
`init --prune` untracks a tracked package that is not installed, and `bundle update --prune`
uninstalls Surplus.

## Decision

**`macup <plugin> prune` and `macup all prune` uninstall the installed-but-not-tracked side of
Drift.** The set is exactly what `macup diff` reports on that side: leaves for a plugin that has
them, and only packages that neither the applist nor an adopted bundle claims. Prune therefore
never removes a dependency of something tracked. It does not read Provenance: a package the person
installed by hand is in the set, as it is for `brew bundle cleanup`.

**The host derives the verb.** A plugin offers `prune` when it declares `track` and has
`uninstall()`. Prune adds no plugin method and no `PluginCapabilities` flag. The host computes the
set from Drift and calls `uninstall()`. Help, the completions and the Dashboard show the verb
wherever both conditions hold.

**Prune asks the way a back-out asks.** The preview lists each package, and the confirmation
answers no by default. A non-TTY run that would remove anything aborts unless `--yes` is passed.
`--dry-run` prints the list and removes nothing. An unavailable or Disabled plugin is left out of
`all prune` with one notice line, as for every Composite verb. Elevation follows `elevates`, as
for the back-out (ADR 0040, ADR 0075).

**`--zap` follows the ADR 0039 amendment.** It is off by default, given per run, casks only, and
the confirmation says that it deletes files macup did not put there. No applist key turns it on.

**The Dashboard offers the same action** on a plugin's tab and on the ALL tab, with the same
listed confirmation and Cancel in focus.

**Prune keeps its name in all three places.** CONTEXT.md defines Prune as removing what a
reference does not list, on the other side of the comparison. The reference sets the direction:
the machine for `init --prune`, the applist for `<plugin> prune`, and the bundle definition for
`bundle update --prune`.

## Alternatives

- **A top-level `macup prune`.** One command for every plugin with a filter flag. It breaks the
  pattern that `macup all update` sets, where a plugin verb has a Composite form.
- **Use Provenance as the limit.** Safer, but only bundle adoption writes Provenance, so prune
  would find almost nothing on a real machine.
- **Include dependencies.** `brew uninstall` refuses most of them, and the preview would list
  hundreds of names nobody chose.
- **A `prune` capabilities flag.** It would let a plugin decline the verb while it can uninstall
  and track, and no plugin has a reason to do that. Derivation keeps the one-file plugin rule.
- **Rename `init --prune`.** It would make prune mean only "uninstall", at the cost of a deprecated
  alias. A definition by reference explains all three uses without a breaking change.
- **Another word, such as `tidy`.** It avoids the overlap with `init --prune`, but `bundle update
  --prune` already uses prune for this exact effect.

## Consequences

- macup gains a user-facing removal verb. ADR 0039's line that removal has no user-facing verb is
  amended to point here.
- Every plugin that tracks and uninstalls gets prune with no change to its file.
- A person who installs something by hand and does not track it loses it on the next prune they
  confirm. The listed preview is the guard.
- `--yes` now applies to prune as well as the back-out.
- The help text, the completions and the docs site gain the verb and the `--zap` flag.
- After a prune, macup offers to remove the unneeded dependencies that it freed (ADR 0103).
