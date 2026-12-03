# ADR 0079: A scheduled run is a launchd agent that runs `outdated`, logs, and notifies

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

macup assumed a person at the terminal. Issue #88 covers the run nobody watches: it fires on a
schedule, writes down what it did, and says when it is done. The `--log` half shipped first
(#16, ADR 0045). This decision covers the other two halves: the schedule, and the notification.

Three forces shape it. macOS schedules user jobs with launchd, and a LaunchAgent in
`~/Library/LaunchAgents/` runs as the user, with access to the user's notifications. A job that
mutates the machine at 3am with nobody there is a bigger step than one that only reports. And
`all update` asks for a confirmation on a terminal, which a scheduled job does not have.

## Decision

**`macup schedule install` writes one LaunchAgent and loads it.** The plist goes to
`~/Library/LaunchAgents/io.github.jv-k.macup.plist`, one agent per user, and
`launchctl bootstrap gui/<uid>` loads it. An install over an existing agent runs `launchctl
bootout` first, so a second install replaces the first. `macup schedule remove` runs `bootout`
and deletes the plist. When `bootout` fails and `launchctl print` shows launchd still holds the
job, remove stops with an error and keeps the plist, so the status still shows the job. Bare `macup schedule` reads the plist back through `plutil` and prints the
interval, the command and the log path. `--dry-run` on install or remove prints the plist and the
commands, and writes and runs nothing. Every `launchctl`, `plutil`, `osascript` and
`terminal-notifier` call goes through `ExecRunner` (ADR 0010).

**The job runs `macup outdated` by default.** `--update` at install time makes it run `macup all
update --yes` instead. Either way the job passes `--notify`, and `--log` with
`$XDG_STATE_HOME/macup/schedule.log` (else `~/.local/state/macup/schedule.log`). launchd writes
the job's own output beside it, to `schedule-output.log`, so the JSON-lines log stays
parseable. `--interval` is `daily` (the default, 09:00 local time) or `weekly` (Monday, 09:00).
launchd runs a calendar job it missed while the Mac slept when the Mac wakes.

**The job finds macup by name.** It starts `/usr/bin/env macup` with the PATH of the shell that
ran `schedule install`, and with `XDG_CONFIG_HOME`, `XDG_STATE_HOME`, `MACUP_APPLIST` and
`MACUP_CONFIG` when that shell set them. launchd gives an agent a bare PATH on which neither
macup nor a backend resolves, and the name on PATH outlives an upgrade that moves the binary.
Install refuses when macup is not on PATH.

**`--yes` on `all install` and `all update` skips the confirmation.** It is the flag ADR 0039
gave the back-out and ADR 0077 gave `update`. `install` gains it on the verb, so every plugin's
`install` accepts it, as ADR 0059 keeps a verb's flags the same for every plugin. A single-plugin
`install` asks nothing today, so there it changes nothing.

**One notification when an install, update or outdated run ends.** `--notify` on the verb, or
`notify: true` in the applist (a boolean the zod schema checks), turns it on. The words come from
the run's report: "Updated N packages across M backends. X failed.", "Installed …", or "N packages
outdated across M backends. X failed." `terminal-notifier` sends it when it is on PATH, and
`osascript -e 'display notification …'` when it is not or when it failed. When neither works the
run prints one hint and goes on. A notification never changes the exit code. A dry run sends
none. The applist's `notify: true` applies to runs that name no packages: a run that names its
packages notifies only under `--notify`, and does not open an applist it has no other reason to
read.

## Alternatives

- **cron.** Out of scope in the brief. launchd is the scheduler macOS maintains, runs a missed
  job on wake, and runs the job in the user's GUI session, where notifications reach the user.
- **A resident daemon that watches for updates.** Out of scope, and a process that never exits
  is more to keep alive than a job launchd starts.
- **Run `all update` by default.** A schedule that upgrades unasked can break a working machine
  at night with nobody there. The maintainer chose `outdated` as the default and `--update` as
  the opt-in.
- **Start the job through the absolute path of the running binary.** A Homebrew upgrade moves
  the binary to a new Cellar directory, and the old path would stop working. Under Node the path
  is a script that needs a runtime in front of it.
- **Detect the missing terminal instead of adding `--yes`.** `all update` already skips its
  confirmation when stdout is not a terminal. An explicit flag says what the job means, and
  keeps working if that detection changes.
- **Only `osascript`.** It needs no install, but macOS attributes its notifications to Script
  Editor, which a user may have muted. `terminal-notifier` is the better sender when present.

## Consequences

- `macup schedule` is one entry in the CLI surface (ADR 0059). The shells, the help screen and
  the reference list it, and its flags, with no edit of their own.
- `--notify` and `--yes` are on every plugin's `install`, and `--notify` on every `update` and on
  `outdated`. The docs reference lists them.
- One agent per user. A second schedule with a different command or applist needs a second
  label, which this decision does not offer.
- The job runs with the environment of the shell that installed it. A user who changes PATH or
  `MACUP_APPLIST` later runs `macup schedule install` again to carry the change.
- The plist holds the user's PATH in plain text. It holds nothing secret today. Anything added
  to the passed variables later must keep it that way.
