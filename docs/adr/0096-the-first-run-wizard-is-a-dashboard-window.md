# ADR 0096: The first-run wizard is a Dashboard window

> Status: accepted · Date: 2026-12-07 · Deciders: John Valai

## Context

ADR 0064 deleted the clack wizard, and bare `macup` now opens the Dashboard. On a first run that
Dashboard is empty. A person has to find `macup init` on the command line, or track packages one
at a time. The owner asked for a wizard that takes a new person through setup: choose the plugins,
then the bundles (#509).

The owner's decisions on #509 (2026-12-05 and 2026-12-07) settle its shape. It is a floating
window over the Dashboard, the window component from #446, and not a command-line prompt flow.
`macup init` does not change. "Choose plugins" means choosing which plugins the scan covers: the
applist has no key that turns a plugin on or off, and the wizard adds none. The scan is `init`'s
(ADR 0047), and the person accepts or rejects each plugin's list whole. The bundles it offers are
the starter bundles in the binary (ADR 0095). It opens only when the default applist is missing,
since a missing `--applist` is a typo (ADR 0044). `q` asks before it skips, and a skip writes an
empty applist so the wizard does not open again.

## Decision

**The wizard is a modal layer of the Dashboard.** `openDashboard` checks the applist path before
the store loads. When the path is not one the person named and nothing is on disk, the Dashboard
opens with the wizard on top, above the loading card and every other window. The key map gives it
one layer that takes every key but Ctrl-C, as the search overlay's layer does, and its hint line
follows its step. The steps are Welcome, Plugins, Scan, Bundles and Review, `enter` on and `esc`
back. Its lists filter nothing, so their keys are bare, and Alt with a key acts as the key does
(ADR 0091).

**The steps are data, and the work runs through the session.** `dashboard/wizard.ts` holds the
state, what each key does to it, and the lines each step draws, with no OpenTUI, so vitest tests
it. `dashboard/wizard-view.tsx` runs what a key asks through the `DashboardSession`:

- Each plugin's availability is its `check()`, the first step of the one probe (ADR 0050). The
  list is every built-in that tracks packages, unfiltered by PATH as the bundle verbs' set is, so
  a plugin whose command is missing shows greyed with its reason rather than not at all.
- The scan is `detectInstalled` (ADR 0047, ADR 0051) over one plugin at a time, so each lands on
  its own row and a failed plugin stops no other. A plugin with any subtype that fails is failed
  whole, since its list is then not whole.
- The detail line of the Bundles step is the install plan's report before the fact (ADR 0057).

**The finish is one verb in the Update window.** Review's `enter` sends a `setup` verb: the
accepted lists in one save through the store (ADR 0022, ADR 0068), merged as `init` merges, then
each ticked bundle planned against the round that write opened and installed as `bundle install`
installs it. Each package says its own line, so the Update window's summary counts packages. The
Dashboard then shows the ALL tab with the new tracked rows. The skip sends the same verb with
nothing in it, and with no window.

**A first write with nothing staged still creates the file.** `ConfigStore.save` takes a
`create` option that writes the applist with only its version when no file exists yet. Without
it, a skip or a finish with nothing accepted would write nothing, and the wizard would open at
every run.

## Alternatives

- A command-line prompt flow before the Dashboard opens, as the deleted wizard was. The owner
  chose the window, and ADR 0064 deleted the prompts for good reason: they cannot show state and
  act on it in one place.
- Read availability from the Dashboard's own checks. Those cover only the PATH-filtered registry,
  so a plugin with a missing command would not appear at all, where the person needs its reason.
- Scan every plugin in one `detectInstalled` call. It answers once, at the end, so no row could
  show its count while a slow plugin still runs.
- A key that adds an on/off switch per plugin to the applist. The owner ruled it out: every plugin
  on the PATH is active.
- Write nothing on a skip, so the wizard opens again next time. The owner chose to write an empty
  applist, so a person is not asked twice.

## Consequences

A first run now shows the wizard over the Dashboard, and a person reaches tracked rows and
installed bundles without the command line. `macup init` is unchanged.

The Dashboard carries one more modal layer, and the session one more verb. The wizard
reaches the built-ins unfiltered, so its plugin set differs from the Dashboard's tabs on a machine
with a missing command.

`macup setup`, which opens the wizard on a machine that already has an applist, and the docs and
PRD for both are #509's third slice. Its merge already never prunes, since the write only adds.

ADR 0064 is amended: the Dashboard has a first-run wizard again, as one of its windows.
