# ADR 0105: `macup remnants` moves app remnants to the Trash

> Status: accepted · Date: 2026-12-11 · Deciders: John Valai

## Context

An app that is gone leaves files in `~/Library`: preferences, caches, containers, saved state and
launch agents. `brew uninstall --zap` deletes those for a cask, from a list the cask author wrote.
An App Store app, an app dragged to the Applications folder, and a cask removed without `--zap`
leave them all behind. Pearcleaner and AppCleaner find these files by matching folder and file
names against the bundle ids of installed apps.

That match is a guess. A helper or a command-line tool can share an id with an app that is gone.
These files belong to no package manager, so no plugin owns them, and no applist lists them.

macOS guards some of these folders. Reading another app's container asks for permission, and some
folders need Full Disk Access.

## Decision

**`macup remnants` scans for App remnants, and the Dashboard shows the same list.** It is a
top-level command, not a plugin, because an App remnant is a file and not a package.

**It scans the person's own `~/Library` only:** Application Support, Caches, Preferences,
Containers, Group Containers, Saved Application State, HTTPStorages, WebKit, Logs and
LaunchAgents. It never reads `/Library` and never asks for root. A name is a remnant when it
matches the bundle id of no installed app.

**Nothing is marked in advance.** The command prints the list with sizes and changes nothing. The
person marks files in the Dashboard view and confirms, with Cancel in focus.

**Files go to the Trash**, so the person can put any of them back. macup never lists or moves a
`com.apple.*` file.

**A launch agent gets three more rules.** macup never lists its own schedule agent (ADR 0079). An
agent that launchd has loaded is marked running. Before a running agent's plist goes to the Trash,
macup unloads it with `launchctl bootout`, so launchd keeps no job whose file is gone.

**A folder macup cannot read is skipped and named.** The report lists each skipped folder and says
how to grant access. macup does not open System Settings and does not ask for Full Disk Access.

## Alternatives

- **Offer the scan only after an app uninstall.** It would miss every remnant of an app removed
  before macup was installed, or removed by hand.
- **An `apps` plugin.** It would put files beside packages and give them verbs that do not fit,
  such as update and track.
- **Delete at once.** Faster, but a wrong guess cannot be undone, and the match is a guess.
- **Report only.** Safe, but the person then deletes in Finder, file by file.
- **Leave launch agents out.** Safer, but a remnant agent that still runs at login is the remnant
  that matters most.
- **Scan `/Library` with Elevation.** It finds more, but a wrong guess there can break the system
  for every user.
- **Ask for Full Disk Access.** The scan would be complete, but the terminal app would keep broad
  access long after the scan.

## Consequences

- macup moves files that no package manager put there. The Trash is the undo.
- The scan needs the bundle ids of installed apps, from the Applications folders and from Launch
  Services.
- A remnant of an app that is still installed under a different id can appear in the list. The
  person decides.
- CONTEXT.md gains the App remnant entry.
