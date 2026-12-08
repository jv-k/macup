# ADR 0099: A person disables a plugin in the applist, and the Settings window edits it

> Status: accepted · Date: 2026-12-08 · Deciders: John Valai

## Context

A person cannot turn a plugin off. The registry drops a plugin only when a required binary is not
on PATH, which is Unavailable, a fact about the machine (ADR 0011). `skip.all` keeps a plugin out
of the Composite and leaves it runnable by name (ADR 0037). Someone who has `pip` on PATH and does
not want macup to touch it still gets its tab, its checks and its part in every scan. ADR 0096
noted that the applist has no key that turns a plugin on or off.

The owner asked for a Settings feature in the Dashboard that disables or uninstalls plugins. The
nine plugins are compiled into the binary as the closed `BUILTIN_PLUGINS` set, so a plugin cannot
be removed from macup. The applist also holds `ui.theme`, `ui.pills` and `notify`, which a person
edits by hand.

## Decision

**Disabled is a user choice in the applist.** A new `plugins.disabled` key lists plugin ids. The
applist stores only the exceptions, so a plugin that a later release adds is enabled by default.
Nothing uninstalls a plugin.

**A disabled plugin is off on every surface.** The Dashboard shows no tab for it and runs no check
for it. The Composite, a bundle, `init`, the First-run wizard, `diff` and `outdated` leave it out
and print one notice line that names it. Its tracked packages stay in the applist. `--help` and
the shell completions still list it, marked disabled, so a person can find it. `macup plugins` and
`doctor` report it as Disabled. A plugin that is both Disabled and Unavailable reports as Disabled,
and `doctor` does not warn about its missing binary.

**The exit code follows who asked.** An invocation that names a disabled plugin, read verb or
write verb, is refused: it says the plugin is disabled, names the command that enables it, and
exits non-zero. In a run across several plugins, each package of a disabled plugin takes the new
outcome `disabled`, with one human line per plugin, and that outcome never forces a non-zero exit.
A Back-out or an `undo --run` that cannot act because the plugin is disabled leaves the package in
place, records Residue with the reason `disabled` for a Back-out, and exits non-zero.

**Two surfaces make the same edit.** `macup plugins disable <id>` and `macup plugins enable <id>`
edit `plugins.disabled`. The Settings window, a floating Dashboard window that `,` opens, does the
same and also edits `skip.all`, `ui.theme`, `ui.pills` and `notify`. A change in Settings writes
the applist at once and the Dashboard redraws. Disabling is blocked while a run is in progress.
The tab bar shows `+ n disabled` on its right while n is above zero. A person may disable every
plugin, and the Dashboard then shows an empty state that points to Settings.

`skip.all` stays, so a plugin has three settings: enabled, enabled and out of `all`, and disabled.

## Alternatives

- **Uninstall a plugin.** Lost because a plugin is part of the binary. Removing the program it
  drives, or the packages it installed, is a different and destructive act, and ADR 0039 keeps
  uninstall as Back-out plumbing.
- **Disabled only in the Dashboard.** Lost because the two surfaces run the same verbs, and a
  plugin that `macup all update` still runs is not off.
- **Reuse `skip.all`.** Lost because it means "not in the fan-out" and keeps the tab, the checks
  and the named verbs. Replacing it would remove the "usable by name only" setting.
- **Reuse Unavailable.** Lost because Unavailable is never a user choice, and `bundle install`
  counts it as a shortfall.
- **A per-machine file.** Lost because disabling is intent, and the applist is the one place for
  intent. It would also need a new file and a new writer.
- **`plugins.enabled`.** Lost because a plugin from a later release would stay off until the
  person found it.
- **Run a disabled plugin when it is named.** Lost because "off everywhere" with one exception is
  a rule a person has to remember.

## Consequences

- Every reader of the plugin set must take the disabled list into account. The registry is the
  chokepoint for that, but a read command needs the disabled plugins too, to name them.
- The install and update reports gain an outcome, and Residue gains a reason. Consumers of
  `--json` see a new value.
- A shared applist disables the same plugins on every machine that uses it.
- A package of a disabled plugin drifts in silence: `diff` and `outdated` do not look at it.
- The Settings window is the first Dashboard surface that writes `ui` and `notify`, so those keys
  need the comment-preserving writer (ADR 0022).
