# ADR 0098: The Dashboard checks for a newer macup as it opens, and offers it as a button

> Status: accepted · Date: 2026-12-08 · Deciders: John Valai

## Context

`macup self-update` upgrades macup through its install channel, or replaces a release binary that
no manager owns (ADR 0069). It runs only when someone types it. A person who lives in the
Dashboard never types it, so they stay on an old version and do not know a newer one is out.

The Dashboard already runs each plugin's check as it opens, and shows what is outdated. macup is
the one piece of software on the screen whose own version it does not check.

Two things make this more than a button. The version lookup is a network call, and on the
Homebrew channel it runs `brew update`, which refreshes the local taps. Nothing in macup made a
network call about macup itself without being asked. And a process cannot swap the code it is
running: after the upgrade, the open Dashboard is still the old version.

## Decision

The Dashboard asks once, as it opens, whether a newer macup is out. When one is, the top bar
shows an Update macup button in the theme's warning colour, which is orange in every colour
theme. The button runs the self-update after a confirm dialog.

- The check is the read-only one. It is `runSelfUpdate` with `check`, the code behind
  `macup self-update --check`, so the Dashboard and the command line cannot disagree about what
  is newest or which channel owns the copy.
- The check is silent. It runs beside the plugin checks and does not hold the loading card. A
  copy nothing can update (a source checkout, a project-local install), a machine with no
  network, and a lookup that fails all give no button and no message.
- The button shows only while there is something to do. It sits before Refresh, and its key is
  Alt with M. It is faint while a verb runs, as Refresh is. A narrow bar keeps its key cap after
  Doctor's.
- The press asks first. The dialog names both versions and how the update is installed, and
  says that the open Dashboard stays on the old version. Yes has the focus, as in Update all's
  dialog, because an update is the safe direction.
- The update is a session verb, `self-update`. It runs in the Update window through the
  session's runner, so the manager's output shows there, and its result prints in the exit
  report. Once it has updated, the button goes.
- The Dashboard does not restart itself. The result line and the dialog both tell the person to
  quit and open macup again.

The code is `apps/cli/src/dashboard/self-update.ts`, the `self-update` verb in `session.ts`, and
the `confirm-self-update` layer of the key map (ADR 0091).

## Alternatives

- Update without asking when a newer version is found. The least work for the person.
  `CONTEXT.md` rules it out by name: nothing runs unasked. An upgrade also changes software
  under a running process, which a person should choose.
- Check only when the person opens About, or presses a key. No network call at launch. It puts
  the news where someone who does not know to look will never see it, which is the problem.
- Skip `brew update` in the launch check and read the local tap. No tap refresh at launch. The
  local tap is only as fresh as the person's last `brew update`, so the button would often stay
  hidden when a newer macup is out, and the check would differ from `self-update --check`.
- Cache the answer on disk and ask once a day. Fewer lookups. It needs a cache file, an expiry
  rule and a way to clear it, for a lookup that already runs off the main path. Worth a second
  look if the launch check proves slow or noisy.
- Restart macup after the update. No stale Dashboard. The new binary's path can differ from the
  old one (a new Cellar keg), a restart drops the session's exit report, and a failed start
  would leave the person with no screen. A sentence is cheaper and cannot fail.
- A badge on the macup pill in place of a button. Less room in the bar. A pill is not pressed
  anywhere else in the Dashboard, so it would be the one pill that acts.

## Consequences

- A Dashboard user learns about a new macup the next time they open it, and updates in two
  presses.
- Opening the Dashboard now makes one network call about macup itself: `brew update` then
  `brew info` on the Homebrew channel, one `curl` to the npm registry on the Node channels, and
  one to the GitHub API for a release binary. Only bare `macup` and `macup setup` do this. No
  verb does.
- On the Homebrew channel the launch refreshes the local taps, as `self-update --check` does.
  The plugin checks run beside it and read what they find.
- The check adds no time to the first frame, and a slow lookup only delays the button.
- After an update the open Dashboard runs the old version until it is closed. The button is
  gone by then, so it cannot offer the same update twice.
- The top bar has one more button to fit. It shows only while an update is out, and a narrow bar
  shows its key cap alone, as it does for the others.
- A failed check is invisible. `macup self-update --check` is the way to see why.
