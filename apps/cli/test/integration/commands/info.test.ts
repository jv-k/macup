// `macup <plugin> info <name>` (#497), through the whole entry point: the
// backend's own info command, printed as it printed it, or under --json the
// document { name, command, lines }.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FixtureEntry } from '../../../src/exec/fixtures';
import { runMain } from '../../fixtures/run-main';

const BREW_INFO = '==> git: stable 2.43.0 (bottled)\nhttps://git-scm.com\nFrom: homebrew/core\n';

const FIXTURES: readonly FixtureEntry[] = [
  { cmd: 'brew', args: ['info', 'git'], result: { stdout: BREW_INFO, stderr: '', exitCode: 0 } },
  {
    cmd: 'brew',
    args: ['info', '--cask', 'iterm2'],
    result: { stdout: '==> iterm2: 3.5.0\n', stderr: '', exitCode: 0 },
  },
  {
    cmd: 'brew',
    args: ['info', 'nope'],
    result: {
      stdout: '',
      stderr: 'Error: No available formula with the name "nope".',
      exitCode: 1,
    },
  },
];

const sandbox = () => ({
  env: { MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-info-')), 'applist.yaml') },
  fixtures: FIXTURES,
  onPath: ['brew'],
});

describe('macup <plugin> info (#497)', () => {
  // Catches a verb the factory never registers, and output that is reframed
  // or cut rather than printed as brew printed it.
  it('prints what brew info printed', async () => {
    const run = await runMain(['brew', 'info', 'git'], sandbox());
    expect(run.code).toBe(0);
    expect(run.stdout).toBe(BREW_INFO);
  });

  // Catches a document missing a field, and a subtype flag that does not
  // reach the ref, so a cask is asked about as a formula.
  it('prints { name, command, lines } under --json, with --cask reaching brew', async () => {
    const run = await runMain(['brew', 'info', '--cask', 'iterm2', '--json'], sandbox());
    expect(run.code).toBe(0);
    expect(JSON.parse(run.stdout)).toEqual({
      name: 'iterm2',
      command: 'brew info --cask iterm2',
      lines: ['==> iterm2: 3.5.0'],
    });
  });

  // Catches a missing name that reaches brew, and a failed command that
  // escapes the error boundary as a stack trace or exits 0.
  it.each([
    { argv: ['brew', 'info'], says: 'Missing required positional argument: NAME' },
    {
      argv: ['brew', 'info', 'nope'],
      says: 'brew info nope exited 1: Error: No available formula with the name "nope".',
    },
  ])('$argv exits 1 and says why in one line', async ({ argv, says }) => {
    const run = await runMain(argv, sandbox());
    expect(run.code).toBe(1);
    expect(run.stderr).toContain(says);
    expect(run.stderr).not.toMatch(/^\s+at /m);
  });
});
