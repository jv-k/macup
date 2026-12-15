// `macup diff` and `macup outdated` list a backend that the applist names and
// the PATH filter dropped, as not on PATH (#401, was #285). `all install` and
// `all update` report its tracked packages as `unavailable` and count them,
// and the exit code stays 0 (#741, ADR 0052). The registry is filtered before
// any command runs, so only the entry point can show it.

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
      ['npm', '`npm` not on PATH (install with `brew install node`)'],
    ]);
  });
});

const STRINGER = 'golang.org/x/tools/cmd/stringer';

// go is tracked and off PATH. npm is off PATH and tracks nothing.
function goApplist(...extra: string[]): string {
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

const runAll = (args: readonly string[], path = goApplist()) =>
  runMain(args, { env: { MACUP_CONFIG: path }, fixtures: BREW, onPath: ['brew'] });

describe('the Composite with a tracked plugin off PATH (#741)', () => {
  it.each([
    [['all', 'install', '--yes', '--json']],
    [['all', 'install', '--dry-run', '--json']],
    [['all', 'update', '--yes', '--json']],
  ])('`macup %s` reports its packages as unavailable and exits 0', async (args) => {
    const result = await runAll(args);

    expect(result.code).toBe(0);
    const report = JSON.parse(result.stdout) as Report;
    const missing = report.plugins.filter((p) => p.status !== 'ran');
    expect(missing).toEqual([
      {
        pluginId: 'go',
        status: 'unavailable',
        reason: '`go` not on PATH (install with `brew install go`)',
      },
    ]);
    // npm is off PATH too, but tracks nothing, so it adds no entry.
    const unrun = report.packages.filter((p) => p.pluginId !== 'brew');
    expect(unrun.map((p) => [p.pluginId, p.ref.name, p.outcome])).toEqual([
      ['go', STRINGER, 'unavailable'],
    ]);
    expect(report.summary.unavailable).toBe(1);
  });

  it('says each package and the reason in the human report', async () => {
    const result = await runAll(['all', 'install', '--dry-run']);

    expect(result.code).toBe(0);
    const lines = result.stdout.split('\n').map((l) => l.trim());
    expect(lines).toContainEqual(
      expect.stringMatching(/^\? go\s+golang\.org\S+stringer\s+unavailable$/),
    );
    expect(lines).toContainEqual(
      expect.stringMatching(
        /^\? go\s+unavailable: `go` not on PATH \(install with `brew install go`\)$/,
      ),
    );
    expect(lines).toContain('Dry run: 1 planned, 1 unavailable');
  });

  it('leaves out a plugin that `skip.all` names', async () => {
    const path = goApplist('skip:', '  all:', '    - go');
    const result = await runAll(['all', 'install', '--dry-run', '--json'], path);

    const report = JSON.parse(result.stdout) as Report;
    expect(report.plugins.map((p) => p.pluginId)).not.toContain('go');
    expect(report.summary.unavailable).toBe(0);
  });
});
