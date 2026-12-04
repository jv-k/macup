// #404 and #405, which #395 left: an `all` verb never read its own command
// line, and citty hands a plugin's verb only the tokens after it, so
// `macup all install --token SEKRET` and `macup brew --token SEKRET install rg`
// both dropped the flag and exited 0. Each is a usage error now, before any
// backend runs.
//
// Drives the whole entry point in-process (#150), as the #395 regression does.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FixtureExecRunner } from '../../src/exec/fixtures';
import type { ExecRunner } from '../../src/plugins/types';
import { recording, runMain } from '../fixtures/run-main';

const APPLIST = 'version: 1\nbrew:\n  formulas: [rg]\n  casks: []\n';

async function run(args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'macup-unknown-flag-'));
  const applist = join(dir, 'applist.yaml');
  writeFileSync(applist, APPLIST, 'utf8');
  const calls: string[] = [];
  const fixture = new FixtureExecRunner({ fixtures: recording('brew'), onPath: ['brew'] });
  const exec: ExecRunner = {
    run: (cmd, args) => {
      calls.push([cmd, ...args].join(' '));
      return fixture.run(cmd, args);
    },
    onPath: (bin) => fixture.onPath(bin),
  };
  const result = await runMain(args, { env: { MACUP_CONFIG: applist }, exec });
  return { ...result, calls, applist: readFileSync(applist, 'utf8') };
}

describe('an `all` verb rejects a flag it does not declare (#404)', () => {
  it.each([
    ['list', ['all', 'list', '--token', 'SEKRET']],
    ['install', ['all', 'install', '--token', 'SEKRET']],
    ['update', ['all', 'update', '--token=SEKRET']],
  ])('%s: a usage error, and no backend runs', async (verb, args) => {
    const { code, stderr, calls, applist } = await run(args);
    expect(code).toBe(1);
    expect(stderr).toContain(`unknown option --token for \`macup all ${verb}\``);
    expect(calls).toEqual([]);
    expect(applist).toBe(APPLIST);
  });
});

describe('a flag between the command and its verb is a usage error (#405)', () => {
  it.each([
    ['a plugin', ['brew', '--token', 'SEKRET', 'install', 'rg'], 'macup brew'],
    ['all', ['all', '--yes', 'update'], 'macup all'],
  ])('%s: rejected, and the verb never runs', async (_why, args, command) => {
    const { code, stderr, calls, applist } = await run(args);
    expect(code).toBe(1);
    expect(stderr).toContain(`${args[1]} goes after the verb: \`${command}\``);
    expect(calls).toEqual([]);
    expect(applist).toBe(APPLIST);
  });
});
