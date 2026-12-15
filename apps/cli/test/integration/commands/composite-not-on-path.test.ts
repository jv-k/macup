// `all install` and `all update` report a plugin whose packages the applist
// tracks but whose command is not on PATH (#741). The registry drops it before
// any command runs, so only the entry point can say so: each tracked package
// is `unavailable`, counted, and the exit code stays 0 (ADR 0052).

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FixtureEntry } from '../../../src/exec/fixtures';
import { runMain } from '../../fixtures/run-main';

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

// brew has wget installed and current.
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

const STRINGER = 'golang.org/x/tools/cmd/stringer';

// go is tracked and off PATH. npm is off PATH and tracks nothing.
function applist(...extra: string[]): string {
  const lines = ['version: 1', 'brew:', '  formulas:', '    - wget', 'go:', `  - ${STRINGER}`];
  const path = join(mkdtempSync(join(tmpdir(), 'macup-all-not-on-path-')), 'applist.yaml');
  writeFileSync(path, [...lines, ...extra, ''].join('\n'), 'utf8');
  return path;
}

interface Report {
  plugins: { pluginId: string; status: string; reason?: string }[];
  packages: { pluginId: string; ref: { name: string }; outcome: string }[];
  summary: Record<string, number>;
}

const run = (args: readonly string[], path = applist()) =>
  runMain(args, { env: { MACUP_CONFIG: path }, fixtures: BREW, onPath: ['brew'] });

describe('the Composite with a tracked plugin off PATH (#741)', () => {
  it.each([
    [['all', 'install', '--yes', '--json']],
    [['all', 'install', '--dry-run', '--json']],
    [['all', 'update', '--yes', '--json']],
  ])('`macup %s` reports its packages as unavailable and exits 0', async (args) => {
    const result = await run(args);

    expect(result.code).toBe(0);
    const report = JSON.parse(result.stdout) as Report;
    const missing = report.plugins.filter((p) => p.status !== 'ran');
    expect(missing).toEqual([
      { pluginId: 'go', status: 'unavailable', reason: '`go` not on PATH' },
    ]);
    const unavailable = report.packages.filter((p) => p.outcome === 'unavailable');
    expect(unavailable.map((p) => [p.pluginId, p.ref.name])).toEqual([['go', STRINGER]]);
    expect(report.summary.unavailable).toBe(1);
  });

  it('says each package and the reason in the human report', async () => {
    const result = await run(['all', 'install', '--dry-run']);

    expect(result.code).toBe(0);
    const lines = result.stdout.split('\n').map((l) => l.trim());
    expect(lines).toContainEqual(
      expect.stringMatching(/^\? go\s+golang\.org\S+stringer\s+unavailable$/),
    );
    expect(lines).toContainEqual(expect.stringMatching(/^\? go\s+unavailable: `go` not on PATH$/));
    expect(lines).toContain('Dry run: 1 planned, 1 unavailable');
  });

  it('leaves out a plugin that `skip.all` names', async () => {
    const result = await run(
      ['all', 'install', '--dry-run', '--json'],
      applist('skip:', '  all:', '    - go'),
    );

    const report = JSON.parse(result.stdout) as Report;
    expect(report.plugins.map((p) => p.pluginId)).not.toContain('go');
    expect(report.summary.unavailable).toBe(0);
  });
});
