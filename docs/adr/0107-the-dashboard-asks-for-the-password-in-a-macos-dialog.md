# ADR 0107: The Dashboard asks for the password in a macOS dialog

> Status: proposed · Date: 2026-12-15 · Deciders: John Valai

## Context

ADR 0040 and ADR 0101 have the Dashboard take the one password for an elevated verb with `sudo -v`
on the normal screen. The renderer suspends, a line says why, sudo asks in the terminal, and the
renderer comes back. The Dashboard leaves the screen for every password, and a person who does not
look at the terminal can miss the prompt.

macOS can ask for a password in a dialog. `osascript -e 'do shell script "<cmd>" with administrator
privileges'` runs one command as root after a system dialog. It is the wrong tool for each elevated
command: a new `osascript` process asks again, the output comes back only when the command ends, so
the gutter shows no live output (ADR 0043), stopping `osascript` can leave the root child running,
and the command runs under `/bin/sh` with a short PATH.

sudo can take the password from a helper instead of the terminal: `sudo -A` runs the program that
`SUDO_ASKPASS` names and reads the password from its stdout. ADR 0101 rejected askpass for commands
that run sudo by themselves, since they do not pass `-A`. The host's own `sudo -v` is a different
case: the host chooses its flags.

## Decision

**In the Dashboard, the one password check asks in a macOS dialog.** After the never-prompting
`sudo -n -v` fails, the host writes an askpass helper and runs
`sudo -A -v -p "<why>"` with `SUDO_ASKPASS` set to it. The renderer stays on the screen. sudo caches
the credential against the Dashboard's terminal (`timestamp_type=tty`), so each elevated command
still runs as `sudo -n <command>` and finds it (ADR 0075, ADR 0101). Nothing else about elevation
changes.

**The helper is a short shell script that macOS's `osascript` runs.** It shows `display dialog` with
a hidden answer and prints the answer. The prompt reaches the AppleScript as an argument, never in
the script text. macup writes the helper to a new folder with mode 0700 for each prompt and removes
it after, so the single binary (ADR 0065) needs no file of its own. A cancelled dialog exits
non-zero, sudo refuses, and the verb's refs fail with sudo's reason, as any refusal does.

**The terminal prompt stays where no one sits at the Mac.** Over SSH (`SSH_CONNECTION` or `SSH_TTY`
set) and with `MACUP_PASSWORD_PROMPT=terminal`, the Dashboard suspends and asks on the normal screen
as before. The command line keeps sudo's terminal prompt: it has no screen to protect.

## Alternatives

- **Run each elevated command through `osascript ... with administrator privileges`.** One
  dialog per command, no live output, weaker cancel, a different PATH, and a command string that
  must be quoted into AppleScript.
- **Keep the normal-screen prompt only.** Works today, but leaves the screen for each password.
- **Ship the helper as a file next to the binary.** One more file to install, sign and find. Writing
  it at the prompt costs one small write and needs no install step.
- **Make the macup binary its own askpass helper**, through an environment variable it reads at
  start. No file, but a development run starts under Node, where the binary is `node` plus a script
  path, which `SUDO_ASKPASS` cannot hold.
- **Fall back to the terminal prompt when the dialog fails.** To sudo, a cancel and a dialog that
  cannot open are the same: the helper exits and gives no password. A fallback would ask again after
  a cancel.

## Consequences

- The Dashboard no longer leaves the screen for the password in a local session.
- The password passes through `osascript` and the helper's stdout to sudo, in this user's processes.
  macOS does not mark a `display dialog` as a system prompt, so the dialog carries less trust than
  sudo's own prompt or the system's authorization dialog. The dialog's title and text name macup and
  the verb.
- sudo reads `SUDO_ASKPASS` before a `Path askpass` line in `sudo.conf`, so a machine's own askpass
  setting does not change the Dashboard's dialog.
- Nobody has checked these on real hardware yet: that `sudo -A -v` caches the credential so that
  the later `sudo -n` commands find it, whether the dialog opens behind the terminal window, how it
  acts with Touch ID for sudo (`pam_tid`), and whether quitting the Dashboard, which aborts sudo,
  also closes an open dialog.
- A session that has a GUI but no one at it, such as Screen Sharing that has closed, opens a dialog
  that waits.
