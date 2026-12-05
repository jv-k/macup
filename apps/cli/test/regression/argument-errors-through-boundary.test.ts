// #442: the argument errors of `logo`, `completions`, `install-completions`
// and `init` used to print themselves with a raw console.error and set the exit
// code by hand. They now throw ErrUsage and the error boundary prints them, so
// this pins that each still reaches the user as its one `error: <message>` line
// with exit code 1, the text and code it had before.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runMain } from '../fixtures/run-main';

const ENV = {
  NO_COLOR: '1',
  MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-argerr-')), 'applist.yaml'),
};

describe('regression: argument errors print through the error boundary (#442)', () => {
  it.each([
    {
      args: ['logo', '2'],
      env: {},
      line: 'error: invalid logo scale "2" (expected a number in (0, 1]).',
    },
    {
      args: ['completions', 'tcsh'],
      env: {},
      line: 'error: unknown shell "tcsh". Supported: zsh, bash, fish.',
    },
    {
      args: ['install-completions'],
      env: { SHELL: '/bin/sh' },
      line: 'error: could not detect shell from $SHELL. Pass one of: zsh, bash, fish.',
    },
    {
      args: ['init', 'tcsh'],
      env: {},
      line: 'error: unknown shell "tcsh" (expected zsh, bash, fish)',
    },
  ])('macup $args prints its error line and exits 1', async ({ args, env, line }) => {
    const { code, stdout, stderr } = await runMain(args, { env: { ...ENV, ...env } });

    // The run may also note an unavailable backend on stderr, so the error is
    // found as its own line, once, with no stack trace after it.
    expect(code).toBe(1);
    expect(stderr.split('\n').filter((l) => l.startsWith('error'))).toEqual([line]);
    expect(stderr).not.toMatch(/^\s+at /m);
    expect(stdout).toBe('');
  });
});
