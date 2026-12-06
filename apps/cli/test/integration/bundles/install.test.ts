// #346 part 1: `bundle install` as an operation. Real plugins run over a
// fixture runner with a machine behind it, and every file lives in a
// mkdtemp sandbox, so each test reads what the run did from the commands it
// issued, state.yaml and the applist on disk.
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyBundleInstall,
  bundleExitCode,
  planBundleInstall,
} from '../../../src/bundles/install';
import { statePath } from '../../../src/bundles/state';
import { ErrInvalidConfig, ErrStateLocked } from '../../../src/errors';
import { bundleSandbox, formula, outcomes } from '../../fixtures/bundle-sandbox';
import { MachineRunner, failed } from '../../fixtures/machine-runner';

const box = bundleSandbox();

async function install(
  ref: string,
  machine: MachineRunner,
  opts: { dryRun?: boolean; track?: boolean } = {},
) {
  const store = await box.applist({});
  const deps = box.deps(store, machine);
  const plan = await planBundleInstall(ref, deps, opts);
  return { plan, result: await applyBundleInstall(plan, deps) };
}

describe('bundle install (#346)', () => {
  it('installs only the absent packages, records provenance for them alone, adopts the name and writes the last-known set', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'wget'] } });
    const machine = new MachineRunner({ formulas: ['jq'] });

    const { result } = await install('dev', machine);

    expect(outcomes(result.report)).toEqual({ jq: 'already-present', wget: 'installed' });
    expect(machine.ran('brew install jq')).toBe(false);
    const state = await box.stateOnDisk();
    expect(state?.provenance).toEqual([{ ...formula('wget'), at: '2026-12-03T12:00:00.000Z' }]);
    expect(state?.bundles.dev?.packages).toEqual([formula('jq'), formula('wget')]);
    expect((await box.applistOnDisk()).bundles).toEqual(['dev']);
    expect(bundleExitCode(result.report)).toBe(0);
  });

  it('keeps the name but records no provenance for a failed package, and exits non-zero', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'wget'] } });
    const machine = new MachineRunner({ fail: { 'brew install wget': failed('no bottle') } });

    const { result } = await install('dev', machine);

    expect(outcomes(result.report)).toEqual({ jq: 'installed', wget: 'failed' });
    expect((await box.stateOnDisk())?.provenance.map((p) => p.name)).toEqual(['jq']);
    expect((await box.applistOnDisk()).bundles).toEqual(['dev']);
    expect(bundleExitCode(result.report)).toBe(1);
  });

  it('strands the packages of an unavailable target and exits non-zero', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq'] }, npm: ['tsx'] });
    const machine = new MachineRunner();

    const { result } = await install('dev', machine);

    expect(outcomes(result.report)).toEqual({ jq: 'installed', tsx: 'unavailable' });
    expect(result.report.plugins).toContainEqual(
      expect.objectContaining({ pluginId: 'npm', status: 'unavailable' }),
    );
    expect(bundleExitCode(result.report)).toBe(1);
  });

  it('plans a dry run with no install command and no write', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'wget'] } });
    const machine = new MachineRunner({ formulas: ['jq'] });

    const { result } = await install('dev', machine, { dryRun: true });

    expect(outcomes(result.report)).toEqual({ jq: 'already-present', wget: 'planned' });
    expect(machine.ran('brew install')).toBe(false);
    expect(await box.stateOnDisk()).toBeUndefined();
    expect(await box.applistOnDisk()).toEqual({});
  });

  // A path is machine-specific, so it installs untracked with a warning
  // (ADR 0041), the way --no-track installs anything.
  it.each([
    ['--no-track', (_path: string) => 'dev', { track: false }, false],
    ['a path reference', (path: string) => path, {}, true],
  ])(
    'installs %s and leaves state.yaml and the applist untouched',
    async (_case, ref, opts, warns) => {
      const path = await box.bundle('dev', { brew: { formulas: ['wget'] } });
      const machine = new MachineRunner();

      const { result } = await install(ref(path), machine, opts);

      expect(outcomes(result.report)).toEqual({ wget: 'installed' });
      expect(result.adopted).toBe(false);
      expect(result.warnings.some((w) => w.includes('untracked'))).toBe(warns);
      expect(await box.stateOnDisk()).toBeUndefined();
      expect(await box.applistOnDisk()).toEqual({});
    },
  );

  it.each([
    ['a live state lock', ErrStateLocked, 'state.yaml.lock', '4242'],
    ['a damaged state.yaml', ErrInvalidConfig, 'state.yaml', 'version: ['],
  ])('aborts on %s before any install call', async (_case, error, file, text) => {
    await box.bundle('dev', { brew: { formulas: ['wget'] } });
    const machine = new MachineRunner();
    const deps = box.deps(await box.applist({}), machine, { lock: { isAlive: () => true } });
    await box.state({});
    await writeFile(join(dirname(statePath(box.env, box.home)), file), text);

    const run = planBundleInstall('dev', deps).then((plan) => applyBundleInstall(plan, deps));

    await expect(run).rejects.toBeInstanceOf(error);
    await expect(run).rejects.toMatchObject({ exitCode: 1 });
    expect(machine.ran('brew install')).toBe(false);
  });

  // The install phase is an Install run over the plan's own snapshot (#471),
  // so nothing probes a target again between the preview and the install.
  it('installs over the snapshot the plan took, listing the target once before and once after its batch', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'wget'] } });
    const machine = new MachineRunner({ formulas: ['jq'] });

    await install('dev', machine);

    const listing = [
      'brew list --versions',
      'brew list --cask --versions',
      'brew outdated --json=v2 --formula',
      'brew outdated --json=v2 --cask',
    ];
    expect(machine.calls).toEqual([...listing, 'brew install wget', 'brew doctor', ...listing]);
  });

  it('carries the pin and the parent bundle on an inherited, pinned package', async () => {
    await box.bundle('base', { brew: { formulas: ['node'] }, pins: { brew: { node: '22' } } });
    await box.bundle('dev', { extends: ['base'], brew: { formulas: ['jq'] } });

    const { plan } = await install('dev', new MachineRunner(), { dryRun: true });

    expect(plan.preview.packages).toEqual([
      expect.objectContaining({
        ref: expect.objectContaining({ name: 'node' }),
        pin: '22',
        from: 'base',
      }),
      expect.not.objectContaining({ pin: expect.anything() }),
    ]);
    expect(plan.preview.packages[1]).not.toHaveProperty('from');
  });
});
