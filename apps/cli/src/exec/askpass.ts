/**
 * The GUI password prompt (ADR 0107): a sudo askpass helper that asks for the
 * password in a macOS dialog, so the Dashboard's one `sudo -A -v` needs no
 * terminal prompt and the renderer stays on the screen.
 *
 * sudo runs the helper with the prompt as its one argument and reads the
 * password from the helper's stdout. The helper is a short shell script that
 * hands the prompt to `osascript`. It is written to a fresh private folder
 * for each prompt and removed after, so the shipped binary needs no file of
 * its own. A dialog the person cancels exits non-zero, and sudo then refuses.
 *
 * @module
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A helper written to disk, ready for `SUDO_ASKPASS`. */
export interface Askpass {
  /** The helper's absolute path. */
  readonly path: string;
  /** Removes the helper and its folder. Safe to call twice. */
  dispose(): Promise<void>;
}

/**
 * The AppleScript the helper runs. The prompt arrives as `item 1 of argv`,
 * never inside the script text, so no prompt can change the script.
 */
const DIALOG = [
  'on run argv',
  '  set reply to display dialog (item 1 of argv) default answer "" with hidden answer ¬',
  '    with title "macup" with icon caution buttons {"Cancel", "OK"} default button "OK"',
  '  return text returned of reply',
  'end run',
].join('\n');

/** The helper script: the prompt goes to osascript as an argument, the script on stdin. */
export const ASKPASS_SCRIPT = `#!/bin/sh
exec /usr/bin/osascript - "$1" <<'APPLESCRIPT'
${DIALOG}
APPLESCRIPT
`;

/**
 * Whether the Dashboard should ask in a dialog. Not over SSH, where no one
 * sits at the Mac's screen, and not when `MACUP_PASSWORD_PROMPT=terminal`
 * keeps sudo's own prompt.
 */
export function wantsGuiPrompt(env: Readonly<Record<string, string | undefined>>): boolean {
  if (env.MACUP_PASSWORD_PROMPT === 'terminal') return false;
  return env.SSH_CONNECTION === undefined && env.SSH_TTY === undefined;
}

/** Writes the helper to a new folder only this user can read, mode 0700. */
export async function writeAskpass(dir: string = tmpdir()): Promise<Askpass> {
  const folder = await mkdtemp(join(dir, 'macup-askpass-'));
  const path = join(folder, 'askpass');
  await writeFile(path, ASKPASS_SCRIPT, { mode: 0o700 });
  return {
    path,
    dispose: () => rm(folder, { recursive: true, force: true }),
  };
}

/**
 * The text for sudo's `-p`, with each `%` doubled: sudo reads `%p`, `%u`,
 * `%h` and `%H` in a prompt as escapes.
 */
export function sudoPrompt(text: string): string {
  return text.replaceAll('%', '%%');
}
