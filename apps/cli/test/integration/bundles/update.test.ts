// #346 part 3: `bundle update` reconciles up, and `--prune` backs the surplus
// out. Real plugins run over a fixture runner with a machine behind it, and
// every file lives in a mkdtemp sandbox.
import { describe, expect, it } from 'vitest';
import type { State } from '../../../src/bundles/state';
import {
  applyBundleUpdate,
  bundleUpdateExitCode,
  planBundleUpdate,
} from '../../../src/bundles/update';
import { bundleSandbox, formula, provenance } from '../../fixtures/bundle-sandbox';
import { MachineRunner, failed } from '../../fixtures/machine-runner';

const box = bundleSandbox();

const outcomes = (report: { packages: readonly { ref: { name: string }; outcome: string }[] }) =>
  Object.fromEntries(report.packages.map((p) => [p.ref.name, p.outcome]));

// dev was installed with jq and fd, and macup put both there.
const installed: Partial<State> = {
  provenance: [provenance('jq'), provenance('fd')],
  bundles: {
    dev: {
      source: { kind: 'file', origin: 'dev' },
      resolvedAt: '2026-12-01T10:00:00Z',
      packages: [formula('jq'), formula('fd')],
      pins: [],
    },
  },
};

async function update(machine: MachineRunner, opts: { dryRun?: boolean; prune?: boolean } = {}) {
  await box.state(installed);
  const deps = box.deps(await box.applist({ bundles: ['dev'] }), machine);
  return applyBundleUpdate(await planBundleUpdate('dev', deps, opts), deps);
}

describe('bundle update (#346)', () => {
  it('installs a package added to the bundle with provenance, and upgrades an outdated one', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'fd', 'wget'] } });
    const machine = new MachineRunner({ formulas: ['jq', 'fd'], outdated: { jq: '1.7.0' } });

    const result = await update(machine);

    expect(outcomes(result.place)).toEqual({
      jq: 'already-present',
      fd: 'already-present',
      wget: 'installed',
    });
    expect(outcomes(result.upgrade)).toEqual({ jq: 'updated' });
    const state = await box.stateOnDisk();
    expect(state?.provenance.map((p) => p.name)).toEqual(['jq', 'fd', 'wget']);
    expect(state?.bundles.dev?.packages.map((p) => p.name)).toEqual(['jq', 'fd', 'wget']);
  });

  it('names the surplus, makes no uninstall call without prune, and exits zero', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq'] } });
    const machine = new MachineRunner({ formulas: ['jq', 'fd'] });

    const result = await update(machine);

    expect(result.surplus).toEqual([{ record: formula('fd'), reason: 'no longer in dev' }]);
    expect(result.prune).toBeUndefined();
    expect(machine.ran('brew uninstall')).toBe(false);
    expect(bundleUpdateExitCode(result)).toBe(0);
  });

  it.each([
    ['removes the surplus and clears its provenance', {}, 'removed', ['jq'], 0],
    [
      'leaves residue and exits non-zero when the removal fails',
      { 'brew uninstall --formula fd': failed('Error: permission denied') },
      'failed',
      ['jq', 'fd'],
      1,
    ],
  ])('prune %s', async (_case, fail, outcome, kept, code) => {
    await box.bundle('dev', { brew: { formulas: ['jq'] } });
    const machine = new MachineRunner({ formulas: ['jq', 'fd'], fail });

    const result = await update(machine, { prune: true });

    expect(result.prune && outcomes(result.prune)).toEqual({ fd: outcome });
    expect((await box.stateOnDisk())?.provenance.map((p) => p.name)).toEqual(kept);
    expect(bundleUpdateExitCode(result)).toBe(code);
  });

  it('holds an upgrade back for a bundle pin', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'fd'] }, pins: { brew: { jq: '1.0.0' } } });
    const machine = new MachineRunner({ formulas: ['jq', 'fd'], outdated: { jq: '1.7.0' } });

    const result = await update(machine);

    expect(result.upgrade.packages).toEqual([]);
    expect(machine.ran('brew upgrade')).toBe(false);
  });

  it('plans a dry run and leaves state.yaml unchanged', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'fd', 'wget'] } });
    const machine = new MachineRunner({ formulas: ['jq', 'fd'], outdated: { jq: '1.7.0' } });

    const result = await update(machine, { dryRun: true });

    expect(outcomes(result.place)).toMatchObject({ wget: 'planned' });
    expect(outcomes(result.upgrade)).toEqual({ jq: 'planned' });
    expect(machine.ran('brew install')).toBe(false);
    expect(machine.ran('brew upgrade')).toBe(false);
    expect(await box.stateOnDisk()).toEqual({ version: 1, residue: [], ...installed });
  });
});
