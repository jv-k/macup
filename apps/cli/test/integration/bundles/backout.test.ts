// #346 part 2: the back-out behind `bundle uninstall`, as an operation. Real
// plugins run over a fixture runner with a machine behind it, and every file
// lives in a mkdtemp sandbox.
import { describe, expect, it } from 'vitest';
import { applyBackout, planBackout } from '../../../src/bundles/backout';
import { ErrUsage } from '../../../src/errors';
import { exitCodeFor } from '../../../src/plugins/mutation-report';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import type { Plugin } from '../../../src/plugins/types';
import { bundleSandbox, formula, outcomes, provenance } from '../../fixtures/bundle-sandbox';
import { MachineRunner, failed } from '../../fixtures/machine-runner';

const box = bundleSandbox();

const details = (report: { packages: readonly { ref: { name: string }; detail?: string }[] }) =>
  Object.fromEntries(report.packages.map((p) => [p.ref.name, p.detail]));

const KEYNOTE = '409183694';

describe('bundle back-out (#346)', () => {
  it('keeps a package another adopted bundle claims, with no uninstall call, and drops only the backed-out name', async () => {
    await box.bundle('a', { brew: { formulas: ['jq', 'wget'] } });
    await box.bundle('b', { brew: { formulas: ['jq'] } });
    await box.state({ provenance: [provenance('jq'), provenance('wget')] });
    const machine = new MachineRunner({ formulas: ['jq', 'wget'] });
    const deps = box.deps(await box.applist({ bundles: ['a', 'b'] }), machine);

    const report = await applyBackout(await planBackout('a', deps), deps);

    expect(outcomes(report)).toEqual({ wget: 'removed', jq: 'kept' });
    expect(details(report).jq).toBe('claimed by b');
    expect(machine.ran('brew uninstall --formula jq')).toBe(false);
    expect((await box.stateOnDisk())?.provenance.map((p) => p.name)).toEqual(['jq']);
    expect((await box.applistOnDisk()).bundles).toEqual(['b']);
    expect(exitCodeFor(report)).toBe(0);
  });

  it('records a refused removal as residue, keeps its provenance, drops the name and exits non-zero', async () => {
    await box.bundle('a', { brew: { formulas: ['wget'] } });
    await box.state({ provenance: [provenance('wget')] });
    const refusal = failed(
      'Error: Refusing to uninstall /opt/homebrew/Cellar/wget because it is required by curl',
    );
    const machine = new MachineRunner({
      formulas: ['wget'],
      fail: { 'brew uninstall --formula wget': refusal },
    });
    const deps = box.deps(await box.applist({ bundles: ['a'] }), machine);

    const report = await applyBackout(await planBackout('a', deps), deps);

    const state = await box.stateOnDisk();
    expect(state?.residue).toEqual([
      expect.objectContaining({ ...formula('wget'), bundle: 'a', reason: 'refused' }),
    ]);
    expect(state?.provenance.map((p) => p.name)).toEqual(['wget']);
    expect((await box.applistOnDisk()).bundles).toEqual([]);
    expect(exitCodeFor(report)).toBe(1);
  });

  it('leaves App Store residue on a declined elevation and still removes the brew packages', async () => {
    await box.bundle('a', { brew: { formulas: ['wget'] }, appstore: { [KEYNOTE]: 'Keynote' } });
    await box.state({
      provenance: [provenance('wget'), { target: 'appstore', name: 'Keynote', at: 'x' }],
    });
    const machine = new MachineRunner({ formulas: ['wget'], apps: { [KEYNOTE]: 'Keynote' } });
    const deps = box.deps(await box.applist({ bundles: ['a'] }), machine);
    const plan = await planBackout('a', deps);

    const report = await applyBackout(plan, deps, {
      elevation: { granted: false, reason: 'a password is required' },
    });

    expect(plan.elevating.map((p) => p.manifest.id)).toEqual(['appstore']);
    expect(outcomes(report)).toEqual({ wget: 'removed', Keynote: 'failed' });
    expect(machine.ran('mas uninstall')).toBe(false);
    expect((await box.stateOnDisk())?.residue).toEqual([
      expect.objectContaining({
        target: 'appstore',
        name: 'Keynote',
        reason: 'declined-elevation',
      }),
    ]);
  });

  it('removes an App Store app macup installed when the bundle labels it apart from its listed name', async () => {
    // #431: provenance names the app as `mas list` does, with its id, and the
    // bundle's label is the user's own, so only the id joins the two.
    await box.bundle('a', { appstore: { [KEYNOTE]: 'Slides' } });
    await box.state({
      provenance: [{ target: 'appstore', name: 'Keynote', id: KEYNOTE, at: 'x' }],
    });
    const machine = new MachineRunner({ apps: { [KEYNOTE]: 'Keynote' } });
    const deps = box.deps(await box.applist({ bundles: ['a'] }), machine);

    const report = await applyBackout(await planBackout('a', deps), deps, {
      elevation: { granted: true },
    });

    expect(outcomes(report)).toEqual({ Keynote: 'removed' });
    expect((await box.stateOnDisk())?.provenance).toEqual([]);
  });

  it('records the package of a plugin with no uninstall as residue unavailable', async () => {
    const pip = BUILTIN_PLUGINS.find((p) => p.manifest.id === 'pip') as Plugin;
    const { uninstall: _none, ...pipWithout } = pip;
    const plugins = BUILTIN_PLUGINS.map((p) => (p === pip ? pipWithout : p));
    await box.bundle('a', { pip: ['black'] });
    await box.state({ provenance: [{ target: 'pip', name: 'black', at: 'x' }] });
    const deps = box.deps(await box.applist({ bundles: ['a'] }), new MachineRunner(), { plugins });

    const report = await applyBackout(await planBackout('a', deps), deps);

    expect(outcomes(report)).toEqual({ black: 'unavailable' });
    expect((await box.stateOnDisk())?.residue).toEqual([
      expect.objectContaining({ name: 'black', reason: 'unavailable' }),
    ]);
  });

  it('leaves the package of a disabled plugin as residue disabled, asks it nothing, and exits non-zero (ADR 0099)', async () => {
    await box.bundle('a', { brew: { formulas: ['wget'] }, pip: ['black'] });
    await box.state({
      provenance: [provenance('wget'), { target: 'pip', name: 'black', at: 'x' }],
    });
    const machine = new MachineRunner({ formulas: ['wget'], onPath: ['brew', 'pip3'] });
    const deps = box.deps(await box.applist({ bundles: ['a'] }), machine, { disabled: ['pip'] });

    const report = await applyBackout(await planBackout('a', deps), deps);

    expect(outcomes(report)).toEqual({ wget: 'removed', black: 'disabled' });
    expect(machine.ran('pip3')).toBe(false);
    expect((await box.stateOnDisk())?.residue).toEqual([
      expect.objectContaining({ name: 'black', reason: 'disabled' }),
    ]);
    expect(exitCodeFor(report)).toBe(1);
  });

  it('backs out a bundle that is only in state.yaml from its last-known set, and deletes its entry', async () => {
    await box.state({
      provenance: [provenance('wget')],
      bundles: {
        gone: {
          source: { kind: 'file', origin: 'gone' },
          resolvedAt: '2026-12-01T10:00:00Z',
          packages: [formula('wget')],
          pins: [],
        },
      },
    });
    const machine = new MachineRunner({ formulas: ['wget'] });
    const deps = box.deps(await box.applist({}), machine);

    const report = await applyBackout(await planBackout('gone', deps), deps);

    expect(outcomes(report)).toEqual({ wget: 'removed' });
    expect(machine.ran('brew uninstall --formula wget')).toBe(true);
    expect((await box.stateOnDisk())?.bundles).toEqual({});
  });

  it('removes a cask with its support files under zap', async () => {
    await box.bundle('a', { brew: { casks: ['iterm2'] } });
    await box.state({ provenance: [{ target: 'brew', kind: 'cask', name: 'iterm2', at: 'x' }] });
    const machine = new MachineRunner({ casks: ['iterm2'] });
    const deps = box.deps(await box.applist({ bundles: ['a'] }), machine);
    const plan = await planBackout('a', deps, { zap: true });

    const report = await applyBackout(plan, deps);

    expect(plan.casks).toEqual([{ target: 'brew', kind: 'cask', name: 'iterm2' }]);
    expect(machine.ran('brew uninstall --cask --zap iterm2')).toBe(true);
    expect(outcomes(report)).toEqual({ iterm2: 'removed' });
  });

  it('refuses a bundle that is neither adopted nor in state.yaml', async () => {
    await box.bundle('a', { brew: { formulas: ['wget'] } });
    const deps = box.deps(await box.applist({}), new MachineRunner());

    const plan = planBackout('a', deps);

    await expect(plan).rejects.toBeInstanceOf(ErrUsage);
    await expect(plan).rejects.toMatchObject({ exitCode: 1 });
  });

  it('plans a dry run: the removal set, no command and no write', async () => {
    await box.bundle('a', { brew: { formulas: ['jq', 'wget'] } });
    await box.state({ provenance: [provenance('wget')] });
    const before = await box.stateOnDisk();
    const machine = new MachineRunner({ formulas: ['jq', 'wget'] });
    const deps = box.deps(await box.applist({ bundles: ['a'] }), machine);

    const plan = await planBackout('a', deps, { dryRun: true });
    const report = await applyBackout(plan, deps);

    expect(plan.removal).toEqual([formula('wget')]);
    expect(outcomes(report)).toEqual({ wget: 'planned', jq: 'kept' });
    expect(machine.ran('brew uninstall')).toBe(false);
    expect(await box.stateOnDisk()).toEqual(before);
    expect((await box.applistOnDisk()).bundles).toEqual(['a']);
  });
});
