// `macup diff` and `macup outdated` list a backend that the applist names and
// the PATH filter dropped, as not on PATH (#401, was #285). The registry is
// filtered before any command runs, so only the entry point can show it.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FixtureEntry } from '../../../src/exec/fixtures';
import { runMain } from '../../fixtures/run-main';

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

const BREW: readonly FixtureEntry[] = [
  { cmd: 'brew', args: ['list', '--versions'], result: ok('wget 1.24.5\n') },
  { cmd: 'brew', args: ['leaves'], result: ok('wget\n') },
  { cmd: 'brew', args: ['list', '--cask', '--versions'], result: ok('') },
  { cmd: 'brew', args: ['list', '--cask'], result: ok('') },
  ...['--formula', '--cask'].map((kind) => ({
    cmd: 'brew',
    args: ['outdated', '--json=v2', kind],
    result: ok('{"formulae":[],"casks":[]}'),
  })),
];

// npm is named and off PATH; pnpm is off PATH and not named.
const APPLIST = 'version: 1\nbrew:\n  formulas:\n    - wget\nnpm:\n  - typescript\n';

interface Row {
  readonly pluginId: string;
  readonly reason?: string;
}

describe('a backend the applist names and PATH dropped (#401)', () => {
  it.each([
    ['diff', (doc: { backends: Row[] }) => doc.backends],
    ['outdated', (doc: { plugins: Row[] }) => doc.plugins],
  ] as const)('`macup %s --json` reports it as not on PATH', async (command, rows) => {
    const applist = join(mkdtempSync(join(tmpdir(), 'macup-not-on-path-')), 'applist.yaml');
    writeFileSync(applist, APPLIST, 'utf8');

    const run = await runMain([command, '--json'], {
      env: { MACUP_CONFIG: applist },
      fixtures: BREW,
      onPath: ['brew'],
    });

    const found = rows(JSON.parse(run.stdout)).map((r) => [r.pluginId, r.reason]);
    expect(found).toEqual([
      ['brew', undefined],
      ['npm', '`npm` not on PATH'],
    ]);
  });
});
