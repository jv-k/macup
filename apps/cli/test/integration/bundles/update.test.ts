// #346 part 3: `bundle update` reconciles up, and `--prune` backs the surplus
// out. Real plugins run over a fixture runner with a machine behind it, and
// every file lives in a mkdtemp sandbox.
import { describe, expect, it, vi } from 'vitest';
import { resolveBundle } from '../../../src/bundles/resolve';
import { type State, readState } from '../../../src/bundles/state';
import {
  type BundleUpdateApplyOptions,
  applyBundleUpdate,
  bundleUpdateExitCode,
  planBundleUpdate,
} from '../../../src/bundles/update';
import { bundleSandbox, formula, outcomes, provenance } from '../../fixtures/bundle-sandbox';
import { MachineRunner, type MachineSetup, failed } from '../../fixtures/machine-runner';
import { lsappinfo } from '../../fixtures/open-apps';

// The state read and the resolver, counted and passed through, so a test can
// see how often one run reads state.yaml and resolves each bundle (#434).
vi.mock('../../../src/bundles/state', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/bundles/state')>();
  return { ...actual, readState: vi.fn(actual.readState) };
});
vi.mock('../../../src/bundles/resolve', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/bundles/resolve')>();
  return { ...actual, resolveBundle: vi.fn(actual.resolveBundle) };
});

const box = bundleSandbox();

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

async function update(
  machine: MachineRunner,
  opts: { dryRun?: boolean; prune?: boolean } = {},
  apply: BundleUpdateApplyOptions = {},
) {
  await box.state(installed);
  const deps = box.deps(await box.applist({ bundles: ['dev'] }), machine);
  return applyBundleUpdate(await planBundleUpdate('dev', deps, opts), deps, apply);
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

  it('reads state.yaml once to plan and once under the lock, and resolves each other adopted bundle once', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq'] } });
    await box.bundle('tools', { brew: { formulas: ['wget'] } });
    await box.state(installed);
    const machine = new MachineRunner({ formulas: ['jq', 'fd', 'wget'] });
    const deps = box.deps(await box.applist({ bundles: ['dev', 'tools'] }), machine);
    vi.mocked(readState).mockClear();
    vi.mocked(resolveBundle).mockClear();

    const result = await applyBundleUpdate(
      await planBundleUpdate('dev', deps, { prune: true }),
      deps,
    );

    expect(result.prune && outcomes(result.prune)).toEqual({ fd: 'removed' });
    expect(vi.mocked(readState)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(resolveBundle).mock.calls.filter(([ref]) => ref === 'tools')).toHaveLength(1);
  });

  it('holds an upgrade back for a bundle pin', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'fd'] }, pins: { brew: { jq: '1.0.0' } } });
    const machine = new MachineRunner({ formulas: ['jq', 'fd'], outdated: { jq: '1.7.0' } });

    const result = await update(machine);

    expect(result.upgrade.packages).toEqual([]);
    expect(result.withheld.flatMap((w) => w.pinnedBlocked.map((s) => s.ref.name))).toEqual(['jq']);
    expect(machine.ran('brew upgrade')).toBe(false);
  });

  // #429: the upgrade phase matches the bundle's packages as `update` does,
  // by Package identity, and an App Store app by id.
  it.each<[string, object, MachineSetup, Record<string, string>, string[]]>([
    [
      'upgrades a tapped formula brew lists by its bare name',
      { brew: { formulas: ['user/tap/foo'] } },
      { formulas: ['foo'], outdated: { foo: '2.0.0' } },
      { foo: 'updated' },
      [],
    ],
    [
      'upgrades an App Store app the bundle labels apart from mas',
      { appstore: { '409183694': 'Slides' } },
      { apps: { '409183694': 'Keynote' }, outdated: { '409183694': '2.0' } },
      { Keynote: 'updated' },
      [],
    ],
    [
      'holds a tapped formula back for its bundle pin',
      { brew: { formulas: ['user/tap/foo'] }, pins: { brew: { 'user/tap/foo': '1.5.0' } } },
      { formulas: ['foo'], outdated: { foo: '2.0.0' } },
      {},
      ['foo'],
    ],
  ])('%s', async (_case, body, setup, upgraded, held) => {
    await box.bundle('dev', body);
    const machine = new MachineRunner(setup);

    // mas 7 updates an app as root (ADR 0101), so the run holds the
    // authorization `bundle update` asks for. brew ignores it.
    const result = await update(machine, {}, { elevation: { granted: true } });

    expect(outcomes(result.upgrade)).toEqual(upgraded);
    expect(result.withheld.flatMap((w) => w.pinnedBlocked.map((s) => s.ref.name))).toEqual(held);
  });

  it('runs the upgrade phase as an Update run: an open app is held back, and the Run record holds what runs (ADR 0077, ADR 0078)', async () => {
    await box.bundle('dev', { brew: { formulas: ['jq', 'fd'], casks: ['iterm2'] } });
    const info = { casks: [{ token: 'iterm2', artifacts: [{ app: ['iTerm.app'] }] }] };
    const machine = new MachineRunner({
      formulas: ['jq', 'fd'],
      casks: ['iterm2'],
      outdated: { jq: '1.7.0', iterm2: '3.5.0' },
      fixtures: [
        {
          cmd: 'brew',
          args: ['info', '--json=v2', '--cask', 'iterm2'],
          result: { stdout: JSON.stringify(info), stderr: '', exitCode: 0 },
        },
        { cmd: 'lsappinfo', args: ['list'], result: lsappinfo('/Applications/iTerm.app') },
      ],
    });
    const recordRun = vi.fn(async () => {});

    const result = await update(machine, {}, { recordRun });

    expect(outcomes(result.upgrade)).toEqual({ jq: 'updated', iterm2: 'deferred' });
    expect(machine.ran('brew upgrade --cask iterm2')).toBe(false);
    expect(recordRun).toHaveBeenCalledWith([
      { plugin: 'brew', kind: 'formula', name: 'jq', version: '1.0.0' },
    ]);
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
