// How single-plugin `update` renders what the operations return (#162, #144,
// ADR 0052, ADR 0054): one case per distinct output shape. The behaviour
// behind each shape (the selection, continue past a failed ref, the bounded
// failure message, the abort, the health check, the unavailable backend) is
// proven at the operations in test/integration/plugins/operations-mutate.test.ts,
// and the report's classification in test/unit/commands/mutation-report.test.ts;
// what these cases own is that the verb puts those results on the right
// stream in the right shape. The stateful fake plugin lives in
// test/fixtures/fake-plugin.ts and the applist is a real one on disk.

import { runCommand } from 'citty';
import { type Mock, describe, expect, it } from 'vitest';
import { bootstrap } from '../../../src/cli/bootstrap';
import type { PackageRef, PluginContext } from '../../../src/plugins/types';
import { tempApplist } from '../../fixtures/applist';
import {
  attemptedNames,
  captureConsole,
  commandFor,
  fakePlugin,
  mutateFailure,
} from '../../fixtures/fake-plugin';

describe('update renders the report (#162)', () => {
  const applist = tempApplist();
  const io = captureConsole();

  it('text: every ref with its outcome, the backend message under a failure, the totals, and exit 1', async () => {
    const plugin = fakePlugin({
      verb: 'update',
      outdated: ['alpha', 'beta', 'gamma'],
      failWith: { beta: mutateFailure('beta: no bottle available') },
    });
    await runCommand(commandFor(plugin, applist), { rawArgs: ['--all'] });

    expect(attemptedNames(plugin)).toEqual(['alpha', 'beta', 'gamma']);
    const out = io.stdout();
    expect(out).toMatch(/alpha\s+updated/);
    expect(out).toMatch(/beta\s+failed/);
    expect(out).toContain('beta: no bottle available');
    expect(out).toMatch(/gamma\s+updated/);
    expect(out).toContain('2 updated, 1 failed');
    expect(out).not.toContain('Updated 3 packages');
    expect(process.exitCode).toBe(1);
  });

  it('text: the withheld buckets and the unmatched names are said before the run', async () => {
    // alpha's pin holds it at its current version, gamma is skipped, and
    // delta names nothing outdated, so nothing runs and each is said. The
    // policy is keyed by plugin id, the tracked list by applist key.
    const plugin = fakePlugin({ verb: 'update', outdated: ['alpha', 'beta', 'gamma'] });
    const cmd = commandFor(plugin, applist, {
      applist: 'npm:\n  - alpha\npins:\n  fake:\n    alpha: 1.0.0\nskip:\n  fake:\n    - gamma\n',
    });
    await runCommand(cmd, { rawArgs: ['delta'] });

    expect(plugin.update).not.toHaveBeenCalled();
    const out = io.stdout();
    expect(out).toContain('Pinned (skipping): alpha@1.0.0');
    expect(out).toContain('Skipped: gamma');
    expect(out).toContain('No matching outdated packages for: delta.');
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  it('--json: exactly one report document on stdout and the human lines on stderr', async () => {
    const plugin = fakePlugin({
      verb: 'update',
      outdated: ['alpha', 'beta'],
      failWith: { beta: mutateFailure('npm ERR! code EACCES') },
    });
    await runCommand(commandFor(plugin, applist), { rawArgs: ['--all', '--json'] });

    expect(io.log).toHaveBeenCalledTimes(1);
    const report = JSON.parse(io.log.mock.calls[0]?.[0] as string);
    expect(report.mode).toBe('update');
    expect(report.summary).toEqual({
      updated: 1,
      failed: 1,
      unavailable: 0,
      planned: 0,
      deferred: 0,
    });
    expect(report.packages).toEqual([
      { pluginId: 'fake', ref: { kind: 'fake', name: 'alpha' }, outcome: 'updated' },
      {
        pluginId: 'fake',
        ref: { kind: 'fake', name: 'beta' },
        outcome: 'failed',
        detail: 'npm ERR! code EACCES',
      },
    ]);
    // The header pill renders uppercase when colour is off (piped stdout).
    expect(io.stderr()).toContain('UPDATING FAKE (2)');
    expect(process.exitCode).toBe(1);
  });

  it('--json with nothing outdated: the empty report, so stdout is still a document', async () => {
    const plugin = fakePlugin({ verb: 'update', outdated: [] });
    await runCommand(commandFor(plugin, applist), { rawArgs: ['--all', '--json'] });

    expect(plugin.update).not.toHaveBeenCalled();
    expect(io.log).toHaveBeenCalledTimes(1);
    const report = JSON.parse(io.log.mock.calls[0]?.[0] as string);
    expect(report).toEqual({
      mode: 'update',
      dryRun: false,
      plugins: [{ pluginId: 'fake', status: 'ran' }],
      packages: [],
      summary: { updated: 0, failed: 0, unavailable: 0, planned: 0, deferred: 0 },
    });
    expect(io.stderr()).toContain('up-to-date');
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  it('text with nothing outdated: the up-to-date line, and no report', async () => {
    const plugin = fakePlugin({ verb: 'update', outdated: [] });
    await runCommand(commandFor(plugin, applist), { rawArgs: ['--all'] });

    expect(io.stdout()).toContain('All Fake packages are up-to-date!');
    expect(io.stdout()).not.toContain('Nothing to update');
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  it('--json --dry-run: one document with every ref planned, and no after snapshot (ADR 0056)', async () => {
    const plugin = fakePlugin({ verb: 'update', outdated: ['alpha', 'beta'] });
    // A dry run mutates nothing: the fake keeps reporting both outdated, which
    // an after snapshot would read as two failures.
    (plugin.update as Mock).mockImplementation(async () => {});
    await runCommand(commandFor(plugin, applist), { rawArgs: ['--all', '--json', '--dry-run'] });

    expect(attemptedNames(plugin)).toEqual(['alpha', 'beta']);
    for (const call of (plugin.update as Mock).mock.calls)
      expect(call[2]).toEqual({ dryRun: true });
    expect(plugin.list).toHaveBeenCalledTimes(1);
    expect(io.log).toHaveBeenCalledTimes(1);
    const report = JSON.parse(io.log.mock.calls[0]?.[0] as string);
    expect(report.mode).toBe('update');
    expect(report.dryRun).toBe(true);
    expect(report.packages.map((p: { outcome: string }) => p.outcome)).toEqual([
      'planned',
      'planned',
    ]);
    expect(report.summary).toEqual({
      updated: 0,
      failed: 0,
      unavailable: 0,
      planned: 2,
      deferred: 0,
    });
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  it('--json --dry-run with nothing outdated: the empty report still says it was a dry run', async () => {
    const plugin = fakePlugin({ verb: 'update', outdated: [] });
    await runCommand(commandFor(plugin, applist), { rawArgs: ['--all', '--json', '--dry-run'] });

    expect(io.log).toHaveBeenCalledTimes(1);
    const report = JSON.parse(io.log.mock.calls[0]?.[0] as string);
    expect(report.dryRun).toBe(true);
    expect(report.summary).toEqual({
      updated: 0,
      failed: 0,
      unavailable: 0,
      planned: 0,
      deferred: 0,
    });
  });

  it('--dry-run: a ref whose update() throws is reported failed, the rest still attempted, and exit 1', async () => {
    // The tail used to rethrow under a dry run, since no report followed to
    // carry the failure (#188). Now one does (ADR 0056 rule 7).
    const plugin = fakePlugin({
      verb: 'update',
      outdated: ['alpha', 'beta'],
      failWith: { alpha: () => new Error('plugin bug') },
    });
    await runCommand(commandFor(plugin, applist), { rawArgs: ['--all', '--json', '--dry-run'] });

    expect(attemptedNames(plugin)).toEqual(['alpha', 'beta']);
    const report = JSON.parse(io.log.mock.calls[0]?.[0] as string);
    expect(report.packages).toEqual([
      {
        pluginId: 'fake',
        ref: { kind: 'fake', name: 'alpha' },
        outcome: 'failed',
        detail: 'plugin bug',
      },
      { pluginId: 'fake', ref: { kind: 'fake', name: 'beta' }, outcome: 'planned' },
    ]);
    expect(process.exitCode).toBe(1);
  });

  it('text --dry-run: the [dry-run] lines, then the table of planned refs named as a dry run', async () => {
    const plugin = fakePlugin({ verb: 'update', outdated: ['alpha', 'beta'] });
    (plugin.update as Mock).mockImplementation(async (ctx: PluginContext, refs: PackageRef[]) =>
      ctx.log.info(`[dry-run] fake upgrade ${refs[0]?.name}`),
    );
    const { log } = bootstrap({ debug: false, verbose: false, home: '/home/test', env: {} });
    await runCommand(commandFor(plugin, applist, { log }), { rawArgs: ['--all', '--dry-run'] });

    const out = io.stdout();
    expect(out.indexOf('[dry-run] fake upgrade beta')).toBeGreaterThan(-1);
    expect(out.indexOf('[dry-run] fake upgrade beta')).toBeLessThan(out.search(/alpha\s+planned/));
    expect(out).toMatch(/beta\s+planned/);
    expect(out).toContain('Dry run: 2 planned');
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  // #430: the #122 symptom ADR 0052 was written to end. The listing after the
  // batch failing used to escape as a stack trace after packages changed.
  it.each([
    ['text', ['--all']],
    ['--json', ['--all', '--json']],
  ])(
    '%s: the listing after the batch fails, and the report still prints with the backend failed, and exit 1',
    async (mode, rawArgs) => {
      const plugin = fakePlugin({ verb: 'update', outdated: ['alpha', 'beta'] });
      const list = plugin.list as Mock;
      const plan = list.getMockImplementation();
      list.mockImplementationOnce(plan as never);
      list.mockRejectedValueOnce(new Error('database locked'));
      await runCommand(commandFor(plugin, applist), { rawArgs });

      expect(attemptedNames(plugin)).toEqual(['alpha', 'beta']);
      const reason = 'verifying after the batch: database locked';
      if (mode === 'text') {
        expect(io.stdout()).toMatch(/alpha\s+failed/);
        expect(io.stdout()).toContain(`fake  failed: ${reason}`);
        expect(io.stdout()).toContain('2 failed, 1 backend failed');
      } else {
        expect(io.log).toHaveBeenCalledTimes(1);
        const report = JSON.parse(io.log.mock.calls[0]?.[0] as string);
        expect(report.plugins).toEqual([{ pluginId: 'fake', status: 'failed', reason }]);
        expect(report.summary.failed).toBe(2);
      }
      expect(process.exitCode).toBe(1);
    },
  );

  it("--json: a plugin's info line goes to stderr, so stdout holds only the document (ADR 0056 rule 6)", async () => {
    const plugin = fakePlugin({ verb: 'update', outdated: ['alpha'] });
    const update = plugin.update as Mock;
    const drain = update.getMockImplementation();
    update.mockImplementation(async (ctx: PluginContext, refs: PackageRef[]) => {
      ctx.log.info('hello');
      await drain?.(ctx, refs);
    });
    const { log } = bootstrap({
      debug: false,
      verbose: false,
      json: true,
      home: '/home/test',
      env: {},
    });
    await runCommand(commandFor(plugin, applist, { log }), { rawArgs: ['--all', '--json'] });

    expect(io.log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(io.log.mock.calls[0]?.[0] as string).summary.updated).toBe(1);
    expect(io.stderr()).toContain('hello');
  });
});
