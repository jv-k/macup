// A plugin the applist disables is off on every command-line surface (ADR
// 0099, #695). The registry is split before any command runs, so only the
// entry point can show it: a named verb is refused, the Composite reports the
// plugin's packages as `disabled`, and the read commands name it once.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCommand } from 'citty';
import { describe, expect, it } from 'vitest';
import { disabledCommand } from '../../../src/cli/main';
import { ErrPluginDisabled } from '../../../src/errors';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import type { Plugin } from '../../../src/plugins/types';
import { RecordingRunner } from '../../fixtures/recording-runner';
import { runMain } from '../../fixtures/run-main';

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

// brew answers every listing with one formula, current.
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

const APPLIST = [
  'version: 1',
  'brew:',
  '  formulas:',
  '    - wget',
  'pip:',
  '  - ruff',
  '  - black',
  'plugins:',
  '  disabled:',
  '    - pip',
  '',
].join('\n');

// A sandbox whose runner records every call. pip3 is on PATH, so only the
// applist keeps pip out.
function sandbox(onPath: readonly string[] = ['brew', 'pip3']) {
  const applist = join(mkdtempSync(join(tmpdir(), 'macup-disabled-')), 'applist.yaml');
  writeFileSync(applist, APPLIST, 'utf8');
  const exec = new RecordingRunner(new FixtureExecRunner({ fixtures: BREW, onPath }));
  return { env: { MACUP_CONFIG: applist }, exec, onPath };
}

describe('a disabled plugin named on the command line (ADR 0099)', () => {
  it.each([['list'], ['update']])(
    '`macup pip %s` is refused, runs nothing and exits non-zero',
    async (verb) => {
      const box = sandbox();
      const run = await runMain(['pip', verb], box);

      expect(run.code).toBe(1);
      expect(run.stderr).toContain(
        'pip is disabled: skipping its packages. Enable it with `macup plugins enable pip`',
      );
      expect(box.exec.calls).toEqual([]);
    },
  );

  it('throws ErrPluginDisabled, exit code 1, from whatever verb follows the name', async () => {
    const pip = BUILTIN_PLUGINS.find((p) => p.manifest.id === 'pip') as Plugin;
    const refusal = runCommand(disabledCommand(pip), { rawArgs: ['info', 'ruff'] });
    await expect(refusal).rejects.toBeInstanceOf(ErrPluginDisabled);
    await expect(refusal).rejects.toMatchObject({ kind: 'plugin-disabled', exitCode: 1 });
  });
});

describe('the Composite with a disabled plugin (ADR 0099)', () => {
  it('`macup all update` runs the rest, reports its packages as disabled and exits 0', async () => {
    const box = sandbox();
    const run = await runMain(['all', 'update', '--yes', '--json'], box);

    expect(run.code).toBe(0);
    const report = JSON.parse(run.stdout) as {
      plugins: { pluginId: string; status: string }[];
      packages: { pluginId: string; ref: { name: string }; outcome: string }[];
    };
    expect(report.plugins.map((p) => [p.pluginId, p.status])).toEqual([
      ['brew', 'ran'],
      ['pip', 'disabled'],
    ]);
    expect(report.packages.map((p) => [p.ref.name, p.outcome])).toEqual([
      ['ruff', 'disabled'],
      ['black', 'disabled'],
    ]);
    expect(box.exec.calls.filter((c) => c.startsWith('pip3'))).toEqual([]);
  });
});

describe('the read commands with a disabled plugin (ADR 0099)', () => {
  it.each([
    [['diff', '--json'], 'stderr', 'stdout'],
    [['outdated', '--json'], 'stderr', 'stdout'],
    [['init', '--dry-run'], 'stdout', 'stderr'],
  ] as const)(
    '`macup %s` leaves pip out and names it in one notice line',
    async (args, stream, other) => {
      const box = sandbox();
      const run = await runMain(args, box);

      const notices = run[stream].split('\n').filter((l) => l.includes('Left out'));
      expect(notices).toEqual([expect.stringContaining('Left out pip: the plugin is disabled')]);
      expect(run[other]).not.toContain('Left out');
      expect(box.exec.calls.filter((c) => c.startsWith('pip3'))).toEqual([]);
    },
  );
});
