# ADR 0101: mas 7 elevates install and update, and the Dashboard runs commands with no terminal

> Status: accepted · Date: 2026-12-11 · Deciders: John Valai

## Context

ADR 0040 gave the App Store plugin `elevates: ['uninstall']`, because mas 6 needed root only for
`mas uninstall`. mas 7 needs root for `mas install` and `mas update` too: its help says "Requires
root privileges to update apps".

So in the Dashboard, an Update on App Store packages asked for no password before the run, and the
renderer stayed on the screen. Each `mas upgrade <id>` then ran sudo by itself (#718). sudo wrote
`Password:` to `/dev/tty`, over the Dashboard, and read the keyboard from `/dev/tty`. The Dashboard
reads the same keyboard in raw mode, so the keys were split between the two. Each package failed
three password attempts, and Esc and Ctrl-C did nothing while sudo read the terminal.

The App Store is one case of a wider hazard. Any command that runs sudo by itself, such as a
Homebrew cask with a `.pkg` installer, does the same inside the Dashboard. The command line is
safe, because there the terminal belongs to the command while it runs.

## Decision

**The App Store plugin elevates install, update and uninstall.** The host asks for the password
once, before the run, and runs each `mas` command as `sudo -n` (ADR 0040, ADR 0075).

**The Dashboard runs every command but sudo with no controlling terminal.** `ExecRunOptions` gains
`noTerminal`, and the real runner starts such a child in a session of its own (`setsid`, execa's
`detached`). The Dashboard wraps its runner in `NoTerminalExecRunner`, which sets `noTerminal` on
every command but `sudo`. A sudo that a command runs by itself then fails at once ("a terminal is
required" or "a password is required"), the package fails with that reason, and the Dashboard keeps
the keyboard.

sudo keeps the terminal because macOS keys sudo's cached credentials to it
(`timestamp_type=tty`): `sudo -n <cmd>` finds the password that the one `sudo -v` took only from the
same terminal. The host starts sudo only as that `sudo -v`, on the normal screen, or as `sudo -n`,
which never asks.

## Alternatives

- **Elevate the App Store verbs only.** Fixes #718, but the next command that runs sudo by itself
  locks the Dashboard the same way.
- **Run every command with stdin closed or `SUDO_ASKPASS` set to a failing helper.** sudo reads the
  password from `/dev/tty`, not stdin, and uses an askpass helper only under `-A`, which a command
  that runs sudo by itself does not pass.
- **Suspend the renderer whenever a command writes `Password:`.** Detects the prompt after it is on
  the screen, and depends on sudo's wording and locale.
- **Take the terminal away on the command line too.** A cask that needs sudo can ask for the
  password there today, and the command line has no screen to protect.

## Consequences

- An App Store install or update asks for the password once, on the normal screen in the Dashboard
  and at the confirmation step on the command line. With mas 6, the same commands now run as root.
  Nobody has checked mas 6 under root on real hardware (#290).
- In the Dashboard, a cask or other command that needs sudo by itself fails with sudo's reason. The
  person runs it on the command line, where sudo can ask.
- A child with no controlling terminal gets no SIGHUP when the terminal closes. Quitting the
  Dashboard still stops the running command through its abort signal, but a crash of macup leaves
  that command running until it ends.

## Amendment: the Xcode plugin elevates install and update (2026-12-14, #732)

The Xcode plugin installs and updates Xcode.app with the same `mas install` and `mas upgrade` as the
App Store plugin, so mas 7 needs root for them too. It declared no `elevates`, so each of those
commands ran sudo by itself, which is the hazard this ADR removes.

**The Xcode plugin declares `elevates: ['install', 'update']`.** The host asks for the password
once, before the run, and runs each command of the verb as `sudo -n`.

Elevation is per operation (ADR 0075), so `xcode-select --install`, the install of the Command Line
Tools, runs as `sudo -n` too. An install of the Command Line Tools alone now asks for the password,
and Apple's installer starts from a root process. An update of the Command Line Tools runs no
command, because the `system` plugin owns it.

Alternative: elevate only the mas commands. ADR 0075 names an operation, not a command, so this
needs a new contract for one plugin.
