// #395 (was #322): a plugin verb dropped a flag it did not know and kept the
// flag's value as a package name, so `macup brew install --token SEKRET` ran
// `brew install SEKRET`. An unknown verb flag is now a usage error, and a flag
// the verb does declare still takes its own value rather than lending it to
// the names.
//
// Drives the whole entry point in-process (#150) against a sandbox applist,
// with the committed brew recording behind a runner that keeps every call.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { FixtureExecRunner } from '../../src/exec/fixtures';
import type { ExecRunner } from '../../src/plugins/types';
import { recording, runMain } from '../fixtures/run-main';

const APPLIST = 'version: 1\nbrew:\n  formulae: []\n  casks: []\n';

function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), 'macup-verb-flag-'));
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
  return {
    applist,
    calls,
    run: (args: string[]) => runMain(args, { env: { MACUP_CONFIG: applist }, exec }),
  };
}

describe('a plugin verb rejects a flag it does not declare (#395)', () => {
  it.each([
    ['install', ['brew', 'install', '--token', 'SEKRET'], 'unknown option --token'],
    ['update', ['brew', 'update', '--token', 'SEKRET'], 'unknown option --token'],
    ['track', ['brew', 'track', '--token', 'SEKRET', 'rg'], 'unknown option --token'],
    ['the = spelling', ['brew', 'install', '--token=SEKRET'], 'unknown option --token'],
    // `--` ends the flags, but a dash-led name would still reach brew's argv as a flag.
    ['after --', ['brew', 'install', '--', '--token', 'SEKRET'], '--token is not a package name'],
  ])(
    '%s: a usage error, and the value reaches neither a subprocess nor the applist',
    async (_why, args, message) => {
      const { applist, calls, run } = sandbox();
      const { code, stderr } = await run(args);
      expect(code).toBe(1);
      expect(stderr).toContain(message);
      expect(calls.filter((c) => c.includes('SEKRET'))).toEqual([]);
      expect(readFileSync(applist, 'utf8')).toBe(APPLIST);
    },
  );
});

// The old filter dropped every dash token and kept the rest, so a declared
// flag's value became a name too: `--subtype casks` tracked a cask named `casks`.
describe('a declared flag keeps its own value (#395)', () => {
  it('reads `--subtype casks` as the subtype, not as a package to track', async () => {
    const { applist, run } = sandbox();
    const { code } = await run(['brew', 'track', '--subtype', 'casks', 'rg']);
    expect(code).toBe(0);
    expect(parse(readFileSync(applist, 'utf8')).brew).toEqual({ formulae: [], casks: ['rg'] });
  });
});
