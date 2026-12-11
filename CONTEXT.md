# macup

macup is a unified CLI that installs bundles of packages for your workflows, and keeps every package on your Mac up to date from one place. It covers Homebrew, npm, pnpm, pip, Go and Cargo globals, the Mac App Store, Xcode, and system updates, behind one plugin contract and one declarative config. It is a host that orchestrates, and each source's semantics live in a plugin.

## Language

### Plugins

**Plugin**:
The macup-side module that drives one external program, such as `brew`, `npm`, `mas` or `softwareupdate`, behind macup's single plugin contract. What that program reports, refuses or lacks, the plugin reports, refuses or lacks. Not every plugin drives a package manager: `xcode` and `system` do not. macup is a host, not a package manager; plugins own the per-source semantics.
_Avoid_: backend (outside code identifiers), adapter, driver, provider

**Backend (in code)**:
A code-only word for a plugin. A field named `backend`, as in `pkg.backend` and `Row.backend`, holds a plugin's id, and `report.backends` holds one entry per plugin. Identifiers and the term Backend batch keep the word. Prose, docs and user-facing copy say plugin.

**Manifest**:
A plugin's self-declaration: id, display name, category, subtypes, supported OS, required binaries, applist config keys, and capabilities. The rest of macup reads the manifest rather than hard-coding per-plugin behaviour.
_Avoid_: spec, plugin config

**Capability**:
A user-facing verb a plugin declares it supports in its manifest: `list`, `install`, `update`, `track`, `untrack`, `outdated`, and `info` where the plugin has a command that describes one package (ADR 0094). The set exists to be rendered: help, completions, and the actions the dashboard offers all read it. An operation with no verb on the command line is signalled by method presence instead of a flag: `search`, `uninstall`, `healthCheck`, `leaves`, `rollback`, `autoremove` and `cleanCache` (ADR 0039, ADR 0051, ADR 0078, ADR 0103, ADR 0104). The `prune` verb has no flag either: the host offers it wherever a plugin declares `track` and has `uninstall` (ADR 0102).
_Avoid_: feature, permission

**Elevation**:
(Planned, ADR 0040.) An operation a plugin declares needs root, named per operation in its manifest. macup itself never runs as root; it raises privilege for the single declared command and no further (ADR 0040).
_Avoid_: sudo, privilege escalation, admin rights

**Composite**:
The `all` surface: the single "do it across every plugin" view for list/install/update. Each plugin's failure is isolated as unavailable, so one unavailable plugin never aborts the run. `all` is a host surface, not a plugin: the registry holds real plugins only, and the host builds `all`'s list/install/update fan-out directly over them (ADR 0033, ADR 0053).
_Avoid_: aggregate, meta-plugin, the `all` plugin

**Unavailable**:
A plugin that cannot run on this machine: a required binary is not on PATH, so `check()` throws `ErrPluginUnavailable`. A runtime fact about the machine, never a user choice. That distinction is why it is not called a skip. The Composite and `bundle install` isolate an unavailable target and carry on; `doctor` and `plugins` report it. In an install or update report it is the outcome of every package whose plugin never ran, and on an ordinary `all` run it never forces a non-zero exit on its own (ADR 0052). Only `bundle install` counts a package stranded under an unavailable target as a shortfall (ADR 0038).
_Avoid_: skipped, excluded (that is `skip.all`), missing, disabled (that is a user choice)

**Disabled**:
A plugin a person has turned off (ADR 0099). A user choice that the applist records, never a fact about the machine: that is Unavailable. macup treats a disabled plugin as off on every surface: the Dashboard shows no tab for it, the Composite and a bundle leave its packages alone, and an invocation that names it is refused with a non-zero exit. Its tracked packages stay in the applist. In an install or update report, `disabled` is the outcome of every package whose plugin is disabled, and it never forces a non-zero exit, because it is the person's own choice. Stronger than `skip.all`, which keeps a plugin out of the Composite while it stays runnable by name. The opposite is enabled, and every plugin is enabled until a person disables it.
_Avoid_: off, hidden, removed, uninstalled (a plugin is part of macup and cannot be removed), unavailable, skipped

### Packages

**Package**:
Anything macup tracks or updates, whichever plugin it comes through: a formula, cask, npm or pnpm global, App Store app, Xcode, or system update. The single unified object behind macup's one interface. User-facing copy (the tagline, the README lead) may say "apps and tools" for readers. Everywhere else, say package.
_Avoid_: resource, app, tool, item

**PackageKind**:
The classification of a package by what it is: `formula`, `cask`, `npm`, `pnpm`, `pip`, `go`, `cargo`, `appstore`, `xcode-app`, `xcode-clt`, `system`. Distinguishes an App Store app from a formula within the one Package model.
_Avoid_: type

**Subtype**:
A plugin-declared partition of its packages; brew's `formulas` and `casks` are the only ones. A subtype is the plugin-level partition, and maps to a PackageKind (`casks` → `cask`), an applist key (`brew.casks`), and, when the plugin declares one, a CLI flag (`--cask`).
_Avoid_: variant

**Subtype default**:
The subtype a verb acts on when the command line names none. It is every subtype for `list`, the first declared subtype for `install`, `update`, `track` and `untrack`, and the flat entry for `pin`, `unpin`, `skip` and `unskip`. The default belongs to the verb and is the same for every plugin (ADR 0035, ADR 0049).
_Avoid_: verb scope, default subtype (for the per-verb rule)

### The applist

**Applist**:
The user's declarative config document (`applist.yaml`): which packages each machine tracks, portable via dotfiles. The single source of truth for what macup manages.
_Avoid_: manifest, config file

### Package state

**Tracked**:
A package or bundle is tracked when its name is in the applist. macup scopes to tracked packages by default (`list`, `install`, `update`); untracked packages are reached only by naming them explicitly or with `--all`. Tracking records declared intent and nothing else, so a tracked bundle's packages need not all be installed (ADR 0038).
_Avoid_: managed, declared, listed

**Installed**:
A package is installed when it is present on the machine, as its plugin reports. Orthogonal to tracked: a package can be tracked but not installed, or installed but not tracked.
_Avoid_: present

**Leaf**:
An installed package a person chose, as against one pulled in as a dependency of another. Only a plugin with a dependency closure can tell the two apart (Homebrew formulas). Where there is no closure, every installed package is a leaf. Bare `init` tracks leaves, because a dependency is a consequence of intent rather than the intent itself (ADR 0051).
_Avoid_: top-level, explicit install, on-request, root package

**Unneeded dependency**:
An installed package that was pulled in only as a dependency, and that no installed package needs now. It appears after a removal. Only a plugin with a dependency closure can find one. macup offers to remove unneeded dependencies after each removal that it makes.
_Avoid_: orphan (Surplus is the bundle term), stray, leftover

**App remnant**:
A file in `~/Library` that matches the bundle id of an app that is no longer installed. It is a guess, not a fact, because a helper or a command-line tool can share the id. An app remnant is a file, not a package: no plugin tracks it and no applist lists it.
_Avoid_: leftovers (Residue avoids it), orphan, junk, residue

**Drift**:
The difference between the applist and the machine, in two directions: a package installed but not tracked, and a package tracked but not installed. "Tracked" counts an adopted bundle's packages as well as the applist's own lists. "Installed" on the first side is what bare `init` would track (leaves, for a plugin that has them), and the second side tests against everything the plugin lists, so a tracked dependency is not drift. Names compare by the package they denote. `macup diff` reports it and changes nothing, and `init` reads the same comparison to decide what to add and, under `--prune`, what to untrack. Drift is not always a fault: a tracked package that is not installed may be intent for another machine.
_Avoid_: mismatch, out of sync, stale (for drift as a whole)

**Outdated**:
One of three update-status values (`updateStatus`, alongside `current` and `unknown`): the plugin reports a newer version than the one installed. A fact about versions, independent of pin or skip policy. (Whether an outdated package will actually be upgraded is a separate question: see Pinned and Skipped.)
_Avoid_: stale

**Uncheckable**:
The `unknown` update status: macup could not determine whether the package is current, because its plugin couldn't report a version, e.g. an App Store app not visible to `mas` on the filesystem-fallback path. Distinct from up-to-date: an uncheckable package is surfaced as such and is never auto-upgraded (ADR 0036).
_Avoid_: unknown (bare), unverified

**Pinned**:
A package held at a maximum allowed version. macup may upgrade it up to the pin but not past it. A pin is a version ceiling, not an exact lock. When two pins cover one package, the applist beats a bundle, the first adopted bundle beats a later one, and a subtype pin beats a flat pin.
_Avoid_: locked, frozen

**Package identity**:
What two spellings must share to name one package. For an App Store app it is the app's id. For any other package it is the name as its plugin's identity rule reads it, so a tapped `user/tap/foo` and the `foo` that brew lists are one package (ADR 0074).
_Avoid_: same name, canonical name

**Skipped**:
A package the user has taken out of update consideration entirely. Skip wins over everything: a skipped package is never upgraded, pinned or not, outdated or not. Precedence is skip over pin over outdated. Under the Composite the same mechanism operates at plugin granularity: `skip.all` lists constituent plugin ids to drop from the composite (not package names), keeping a plugin like `system` out of `all update` while it stays runnable on its own (ADR 0037).
_Avoid_: ignored, excluded

### Acting on packages

**Track / Untrack**:
To put a package into, or take it out of, the applist. Tracking never installs and untracking never uninstalls. Both only edit the applist. These are the canonical names for the operations the CLI exposes as `macup <plugin> track` / `untrack` (with `add` / `remove` kept as deprecated aliases, see ADR 0031).
_Avoid_: add, remove (they invite the install/uninstall mental model, which is exactly wrong)

**Install / Update**:
Plugin verbs that act on the machine: install puts a package on the machine through its plugin; update upgrades already-installed packages. Distinct from track/untrack, which never touch the machine.
_Avoid_: upgrade (for update)

**Uninstall / Reinstall**:
Dashboard verbs that act on one package, only where its plugin can uninstall. Uninstall takes the package off the machine and leaves the applist as it is, so a tracked package stays tracked. Reinstall removes a package and installs it again, and is offered only for a package that is current. Neither is a Back-out: neither reads nor writes Provenance (ADR 0039).
_Avoid_: remove (that is the deprecated alias of untrack), back-out (that removes a bundle)

**Uninstall and untrack**:
A Dashboard verb that takes a package off the machine and out of the applist in one action. It acts only on a package the applist lists itself, never on one that only a bundle claims. The applist edit happens even when the uninstall fails, because the applist records intent, and the failure is reported.
_Avoid_: remove, delete

**Prune**:
To remove what a reference does not list, on the other side of the comparison. The reference decides the direction. `init --prune` takes the machine as the reference, so it untracks a tracked package that is not installed. `<plugin> prune` takes the applist as the reference, so it uninstalls the installed-but-not-tracked side of Drift. `bundle update --prune` takes the bundle definition as the reference, so it uninstalls Surplus. Prune never removes a dependency and never touches a package that a bundle claims.
_Avoid_: cleanup (that deletes backup files), sync, reconcile

**Install run / Update run**:
One install or update across one or more plugins, taken as a whole: the plan, the hold-back of open apps, the one Elevation, the Run record, and a Backend batch for each plugin. `macup <plugin>`, `macup all`, the Dashboard, the install phase of `bundle install` and `bundle update`, and the upgrade phase of `bundle update` all start the same run, so a rule about installing or updating holds on every surface. A bundle back-out removes packages, so it runs its own Backend batch (ADR 0087).
_Avoid_: mutation run, job, constituent

**Backend batch**:
One plugin's share of an Install run or Update run: each of its packages attempted, then the plugin's packages listed once more, and each package judged from that listing. A failed listing fails the whole batch, and each package keeps its detail (ADR 0052).
_Avoid_: job, constituent plan

**Install outcome**:
The per-run classification of one package by an install: `installed` (macup put it on the machine this run), `already-present` (it was there before), `failed`, `unavailable` (its plugin never ran), `disabled` (its plugin is Disabled, so it was never asked), or `planned` (a Dry run would have attempted it). An outcome, not a state: an `already-present` package is Installed exactly as much as an `installed` one. What separates them is whether this run put it there, which is what Provenance records (ADR 0038). Classified host-side by reconciling `list()` snapshots taken before and after the batch, never by the plugin (ADR 0038, ADR 0052).
_Avoid_: install status, result, skipped (for already-present)

**Update outcome**:
The per-run classification of one package by an update: `updated`, `failed`, `unavailable`, `disabled`, `planned` (a Dry run would have attempted it), or `deferred`. The sibling of Install outcome with no `already-present` case, because an already-current package is filtered out before `update()` is ever called. Classified host-side from the `list()` snapshot after the batch (ADR 0052). The run's exit code follows ADR 0052 rule 4, which owns that rule.
_Avoid_: update status, result, skipped, up-to-date (for a package the run never touched)

**Deferred**:
The Update outcome of a package whose app is open when the run starts: a cask or App Store app whose update would replace a running app bundle. macup holds it back before the batch, reports it with the reason "app is open", and the next run picks it up, because it stays outdated. A fact about this run, never a failure, so `deferred` alone never forces a non-zero exit. `--no-defer` updates it anyway (ADR 0077).
_Avoid_: skipped (that is a user choice in the applist), postponed, blocked, held

**Run record**:
What one Update run was about to change, written after the run's one Elevation and before its first Backend batch: each package that will run, with its plugin, kind, name and the version it had. One file per wet run in the state directory, the last 10 kept, apart from the applist and from Provenance. `undo --run` reads the newest one (ADR 0078).
_Avoid_: history, snapshot, lockfile, journal

**Rollback**:
A plugin putting one package back to the version a Run record holds, by installing that version explicitly. An optional operation, signalled by method presence: npm, pnpm and pip have it, and every other plugin does not. Per package and never atomic, like every other verb (ADR 0078).
_Avoid_: downgrade, revert (for the plugin operation), restore (that is the applist's backup restore)

**Undo outcome**:
The per-run classification of one package by `undo --run`: `reverted` (listed at the recorded version afterwards), `not-reverted` (its plugin has no Rollback or is Disabled, so it stays where the update put it), `failed`, `unavailable`, or `planned`. Any outcome other than `reverted` or `planned` forces a non-zero exit, a stricter rule than an update's (ADR 0078).
_Avoid_: rolled back, restored, skipped (for not-reverted)

**Back-out outcome**:
The per-run classification of one package by a Back-out: `removed` (gone from the machine afterwards), `kept` (the rule kept it, with the reason `claimed by <bundle>`, `tracked in the applist` or `not installed by macup`), `failed` (it stayed, as Residue `refused`, `declined-elevation` or `failed`), `unavailable` (its plugin is unavailable or has no `uninstall`, so it stays as Residue `unavailable`), `disabled` (its plugin is Disabled, so it stays as Residue `disabled`), or `planned` (a Dry run would remove it). The report's `detail` carries the reason. `failed`, `unavailable` and `disabled` force a non-zero exit. `kept` never does, because a keep is the rule working (ADR 0039, ADR 0082).
_Avoid_: uninstall status, skipped (for kept), refused (for the outcome: that is a Residue reason)

**Dry run**:
An install, update, or `undo --run` that plans and reports but mutates nothing: each plugin prints what it would have run instead of running it, and every package the run would have attempted classifies `planned`. Still a run, not a preview of one: it probes, it reports an Unavailable or failed plugin exactly as a wet run does, and it exits non-zero on the same terms (ADR 0056). On a bundle dry run, `planned` means "would install": the bundle path hands `install()` only the packages its probe found absent, so a package already on the machine classifies `already-present` and prints no `[dry-run]` line (ADR 0057).
_Avoid_: preview, simulation, no-op run, plan (the plan is what a dry run reports, not the run itself)

### Bundles

Bundles are designed in ADRs 0038 to 0041, 0057, 0061 to 0063, 0080, 0082 and 0097.

**Bundle**:
A named, shareable collection of packages spanning any combination of bundle targets. A bundle is stand-alone: it holds its own packages and nothing else, and never builds on another bundle (ADR 0097). A bundle usually holds what one workflow needs, such as a web or data-science setup, but a workflow is not a separate concept. A declarative, version-controllable artifact that replaces a setup shell script.
_Avoid_: group, profile, preset, workflow

**Adopt**:
To add a portable bundle reference to the applist, making the bundle and the packages it resolves part of declared tracked intent. `bundle install` adopts unless `--no-track`; whether a package is newly installed is a separate outcome.
_Avoid_: track (for the act), activate, enable

**Adopted set**:
Every bundle under the applist's `bundles:`, resolved offline and judged against `state.yaml` once per run, or once per round on the Dashboard. Every reader and every bundle plan asks it for Moved, Surplus, claims and keep reasons.
_Avoid_: bundle list, resolved bundles

**Claim**:
The applist or an adopted bundle that holds a package in the tracked set. A package can have several claims, and the applist comes first. A back-out keeps a package that another claim still holds.
_Avoid_: owner, source, reference count

**Bundle definition**:
The body behind a bundle identity: its envelope, package targets, and pins. An inline applist block, a local bundle file, a cached remote, or a starter bundle built into macup can supply the definition.
_Avoid_: bundle (when the distinction from its identity matters), bundle body

**Shadowed**:
A valid bundle definition that shares a bare name with a nearer source and therefore loses name resolution. An inline definition shadows a file, a file shadows a cached remote, and a cached remote shadows a starter bundle; an explicit path or spec can still reach the shadowed definition.
_Avoid_: duplicate, overridden

**Starter bundle**:
A bundle definition built into macup, which installs by its bare name with no file and no fetch: `cli-essentials`, `web-dev` and `design`. It sits on the lowest rung of the ladder, so any other definition of the same name shadows it (ADR 0095).
_Avoid_: default bundle, preset

**Bundle target**:
A plugin a bundle can list as a key. Defined by capability, not by an enumerated list: a plugin is a bundle target exactly when it declares the `track` capability. Today that is the package-manager plugins (`brew`, `npm`, `pnpm`, `pip`, `go`, `cargo`, `appstore`). The update-only plugins (`xcode`, `system`) and the Composite (`all`) are not bundle targets, because they install no arbitrary packages. A new track-capable plugin becomes a bundle target for free (#82).
_Avoid_: bundle plugin, bundle key (the key is a target's in-file form)

**Bundle package**:
One package that a bundle contributes on this machine, with the bundle pin that applies to it and the bundle that first listed it. It comes from the bundle's current definition, or from its Last-known set when the definition is not available.
_Avoid_: resolved package (a dangling bundle resolves nothing), member, entry

**Provenance**:
The per-machine record of what macup itself installed, kept in `state.yaml` rather than the applist. Observed fact, as against the applist's declared intent: never committed, different on every machine, and recording only packages an `installed` outcome produced, never already-present, never failed. Only bundle adoption writes it (ADR 0038, ADR 0039).
_Avoid_: history, lockfile, receipt, install log

**Last-known set**:
The package set and pins an adopted bundle resolved to the last time an acting verb accepted its definition, kept in `state.yaml` under the bundle's portable identity. It is the comparison baseline when current resolution moves or becomes unavailable. Only the packages decide whether the bundle has moved. The pins keep a dangling bundle maintained (ADR 0080).
_Avoid_: lock, snapshot, cached bundle

**Dangling**:
An adopted bundle whose definition does not resolve offline, such as a remote bundle with no cache entry. Every verb that reads it falls back to its Last-known set. With no Last-known set it contributes no packages, and `doctor` reports it as an error (ADR 0080, ADR 0082).
_Avoid_: broken, missing, unresolved bundle

**Moved**:
An adopted bundle is moved when the package set it currently resolves to differs from its Last-known set. Additions and removals both count as movement.
_Avoid_: changed, updated, drifted

**Surplus**:
A package macup installed for a bundle that the current definition no longer lists and no other tracked intent claims. It remains installed until an explicit back-out removes it.
_Avoid_: orphan, residue, leftover

**Back-out**:
Removing a bundle by dropping its name from the applist and uninstalling what macup installed for it, and only that: the leave-no-trace rule. Bounded by Provenance and by refcount, so a package the user already had, one that failed, or one another bundle still claims is left alone. Where the record is ambiguous macup under-removes. The CLI spells it `macup bundle uninstall` (ADR 0039).
_Avoid_: rollback, undo (both imply atomic reversal, which macup never performs), untrack, remove (both name applist-only operations)

**Leave no trace**:
The bound on what a back-out removes: macup undoes its own action and nothing further. It is not a scrubbing of the package's ever having existed, so files an app wrote at runtime survive unless the user explicitly asks otherwise.
_Avoid_: clean uninstall, purge

**Residue**:
What a back-out should have removed but could not: an unavailable plugin, a Disabled plugin, a declined Elevation, or the plugin's own refusal. Observed per-machine fact, recorded in `state.yaml` with its reason and surfaced by `doctor` rather than dropped in silence. It clears itself when the package is gone or something claims it again (ADR 0080).
_Avoid_: leftovers, orphans, failures

**State lock**:
The exclusive `state.yaml.lock` that `bundle install`, `bundle update` and `bundle uninstall` hold while they rewrite `state.yaml`. These three verbs are the only writers. Every other verb only reads the file. A lock whose process has ended is stale (ADR 0080).
_Avoid_: mutex, state file lock

**Fully realized**:
A bundle is fully realized when every package it resolves to is `installed` or `already-present`. The predicate behind the exit code: `bundle install` exits zero iff the bundle is fully realized, and non-zero on any shortfall: a failed package, or one stranded under an unavailable target.
_Avoid_: complete, successful

### Surfaces

**Dashboard**:
The full-screen interactive surface that bare `macup` opens at a terminal. It has a tab for every plugin's packages together, a tab for each plugin and a tab for bundles. A package tab shows the tracked packages, or everything the plugin has installed. It runs the command line's verbs and starts the same Install runs and Update runs. It also has Uninstall and Reinstall for a package, which the command line does not have (ADR 0039). It replaced the prompt wizard (ADR 0064, #250).
_Avoid_: wizard (the First-run wizard is one of its windows), TUI, app

**First-run wizard**:
The floating window that opens over the Dashboard when bare `macup` finds no applist at the default path. It scans the plugins a person ticks, as `init` scans, offers the starter bundles, then writes the applist and installs the bundles. Skipping it writes an empty applist, so it opens once (ADR 0096, #673). `macup setup` opens it again over an applist that exists, and its write merges and never prunes (#674).
_Avoid_: onboarding, setup flow

**Settings**:
(ADR 0099.) The floating window of the Dashboard where a person changes macup's preferences: which plugins are Disabled, which plugins `skip.all` keeps out of the Composite, the theme, the pill style and notifications. Every setting is a value in the applist, so a hand edit and the command line reach the same result.
_Avoid_: preferences, options, config (that is the applist), plugin manager

**Key map**:
The one table of the Dashboard's keys, per mode, that its key handling, its hint line and its help all read. A hint names only a key that acts in the current mode.
_Avoid_: keybindings, shortcuts, input model

**Check**:
The Dashboard asking one plugin what it has installed and what is outdated. Each plugin's check runs apart from the others and ends loaded, Unavailable, failed or timed out. A check that timed out is not a failure, because nothing went wrong that a person must fix, and the next check tries it again (ADR 0084). Not the plugin contract's `check()`, which only tests that the plugin can run.
_Avoid_: scan (that reads what a plugin has installed, to track it), probe, refresh (the button that starts a check or a Rescan)

**Round**:
One reading of the Adopted set on the Dashboard. A round lasts until a Dashboard verb writes the applist or `state.yaml`, and that write opens the next round (ADR 0093).
_Avoid_: session (that is one opening of the Dashboard), refresh, tick

**Rescan**:
The Dashboard scanning its plugins again, as the First-run wizard scans, to offer the installed packages that the applist does not track yet. A person accepts or rejects each plugin's list whole, and only an accepted list is tracked (#677).
_Avoid_: refresh, sync, re-init

**Command line**:
The surface where an invocation names its verb, such as `macup brew update`. It prints append-only text and never opens the dashboard, so it reads the same at a terminal, under a pipe, and in CI. Every verb of the command line runs on the Dashboard too.
_Avoid_: non-interactive mode, plain mode

**Command noun**:
A word in the place a plugin id goes that names a thing macup does, such as `restore`, `doctor` or `bundle` (ADR 0029). Some command nouns take verbs of their own, as `bundle install` does.
_Avoid_: action, flag action

**Human line**:
A line the command line writes for a person: a header, a preview, a notice, a status pill or a plugin's log line. Under `--json` every human line goes to stderr and none is dropped, so stdout holds only the JSON document (ADR 0056, ADR 0067).
_Avoid_: chrome, decoration, log output

**JSON document**:
The one document a `--json` run writes on stdout. It is the agent interface (ADR 0067), and nothing else reaches stdout during that run, even at a terminal.
_Avoid_: JSON output, payload, report (for the document as a whole)

### macup itself

**Install channel**:
The package manager that owns a copy of macup: Homebrew, or a global install by npm, pnpm, bun or yarn. Read from the path macup runs from, never recorded. A copy no manager owns (a downloaded release binary, a project-local install, a source checkout) has no install channel (ADR 0069).
_Avoid_: install method, distribution, source

**Self-update**:
macup upgrading itself, by running its install channel's own upgrade command. macup replaces its own file in one case only: a downloaded release binary, which has no install channel (ADR 0069). The word is not used for the `xcode` and `system` plugins, which update software that is not macup. The Dashboard checks for a newer macup as it opens and offers the self-update as a top bar button, which asks before it runs (ADR 0098).
_Avoid_: auto-update (nothing runs unasked), upgrade (the per-plugin verb is `update`)
