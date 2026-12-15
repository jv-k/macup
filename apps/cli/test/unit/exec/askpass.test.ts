// The GUI password prompt's helper (ADR 0107): when the Dashboard asks in a
// dialog, what the helper holds, and that it leaves nothing behind.

import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ASKPASS_SCRIPT,
  sudoPrompt,
  wantsGuiPrompt,
  writeAskpass,
} from '../../../src/exec/askpass';

describe('wantsGuiPrompt', () => {
  it.each([
    ['a local session', {}, true],
    ['an SSH session', { SSH_CONNECTION: '10.0.0.2 50000 10.0.0.1 22' }, false],
    ['an SSH terminal', { SSH_TTY: '/dev/ttys004' }, false],
    ['MACUP_PASSWORD_PROMPT=terminal', { MACUP_PASSWORD_PROMPT: 'terminal' }, false],
  ])('for %s is %s', (_case, env, wanted) => {
    expect(wantsGuiPrompt(env)).toBe(wanted);
  });
});

describe('sudoPrompt', () => {
  // Catches a prompt that names "%u" and has sudo put the user name there.
  it('doubles each percent sign, so sudo expands no escape', () => {
    expect(sudoPrompt('50% done, %u')).toBe('50%% done, %%u');
  });
});

describe('writeAskpass', () => {
  let root: string;
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('writes the helper only this user can run, and removes its folder', async () => {
    root = mkdtempSync(join(tmpdir(), 'askpass-test-'));

    const helper = await writeAskpass(root);

    expect(readFileSync(helper.path, 'utf8')).toBe(ASKPASS_SCRIPT);
    expect(statSync(helper.path).mode & 0o777).toBe(0o700);
    await helper.dispose();
    expect(existsSync(dirname(helper.path))).toBe(false);
  });

  // The prompt goes to osascript as an argument, so no prompt text can change
  // the AppleScript it runs.
  it('passes the prompt as an argument, not inside the script', () => {
    expect(ASKPASS_SCRIPT).toContain('/usr/bin/osascript - "$1"');
    expect(ASKPASS_SCRIPT).toContain('(item 1 of argv)');
  });
});
