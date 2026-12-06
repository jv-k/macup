// #348 part 2: `macup bundle uninstall` as a user runs it, over a fixture
// runner with a machine behind it and a mkdtemp sandbox. The confirmation
// defaults to no, a pipe aborts without --yes, --zap reaches casks alone, and
// the App Store's root is asked for once at the confirmation step (ADR 0039,
// ADR 0040).
import { EventEmitter } from 'node:events';
import { Readable, Writable } from 'node:stream';
import { runCommand } from 'citty';
import { describe, expect, it, vi } from 'vitest';
import { bootstrap } from '../../../src/cli/bootstrap';
import { buildBundleCommand } from '../../../src/commands/bundle';
import type { BundlePrompts } from '../../../src/commands/bundle-confirm';
import { confirm, multiselect } from '../../../src/ui/prompt';
import { bundleCli } from '../../fixtures/bundle-cli';
import { MachineRunner } from '../../fixtures/machine-runner';

const cli = bundleCli();

const KEYNOTE = '409183694';
const at = '2026-12-01T10:00:00Z';

// apps holds a formula, a cask and an App Store app, all put there by macup.
async function scene(): Promise<MachineRunner> {
  await cli.put(cli.applistPath, { bundles: ['apps'] });
  await cli.put(cli.bundleFile('apps'), {
    brew: { formulas: ['wget'], casks: ['iterm2'] },
    appstore: { [KEYNOTE]: 'Keynote' },
  });
  await cli.state({
    provenance: [
      { target: 'brew', kind: 'formula', name: 'wget', at },
      { target: 'brew', kind: 'cask', name: 'iterm2', at },
      { target: 'appstore', name: 'Keynote', at },
    ],
  });
  return new MachineRunner({
    formulas: ['wget'],
    casks: ['iterm2'],
    apps: { [KEYNOTE]: 'Keynote' },
  });
}

const uninstalls = (machine: MachineRunner) => machine.calls.filter((c) => c.includes('uninstall'));

describe('bundle uninstall (#348)', () => {
  it('with no terminal and no --yes, aborts with a non-zero exit before any uninstall command', async () => {
    const machine = await scene();

    const r = await cli.run(['bundle', 'uninstall', 'apps'], machine);

    expect(r.code).toBe(1);
    expect(r.stderr).toContain(
      'would remove 3 packages, and there is no terminal to confirm it. Pass --yes',
    );
    expect(uninstalls(machine)).toEqual([]);
    expect((await cli.yamlAt(cli.applistPath)).bundles).toEqual(['apps']);
  });

  it('with --yes and no terminal, removes the packages, drops the name and prints the report', async () => {
    const machine = await scene();

    const r = await cli.run(['bundle', 'uninstall', 'apps', '--yes'], machine);

    expect(r.code).toBe(0);
    expect(r.stdout).toContain('  ✔ brew      wget (formula)  removed');
    expect(r.stdout).toContain('  ✔ appstore  Keynote         removed');
    expect(r.stdout).toContain('3 removed');
    expect((await cli.yamlAt(cli.applistPath)).bundles).toEqual([]);
    expect((await cli.stateOnDisk())?.provenance).toEqual([]);
  });

  it('--zap states the deep removal before the run and passes --zap to the cask alone', async () => {
    const machine = await scene();

    const r = await cli.run(['bundle', 'uninstall', 'apps', '--zap', '--yes'], machine);

    expect(r.stdout).toMatch(
      /! --zap: .*deletes its settings and support files, files macup did not put there: iterm2/,
    );
    expect(uninstalls(machine).filter((c) => c.startsWith('brew'))).toEqual([
      'brew uninstall --formula wget',
      'brew uninstall --cask --zap iterm2',
    ]);
  });

  it('asks sudo once, without a prompt when there is no terminal, before the App Store removal', async () => {
    const machine = await scene();

    await cli.run(['bundle', 'uninstall', 'apps', '--yes'], machine);

    const sudo = machine.calls.filter((c) => c.startsWith('sudo') && c.endsWith('-v'));
    expect(sudo).toEqual(['sudo -n -v']);
    expect(machine.calls.indexOf('sudo -n -v')).toBeLessThan(
      machine.calls.indexOf('sudo -n env MAS_NO_AUTO_INDEX=1 mas uninstall 409183694'),
    );
  });

  it('a dry run lists the removal and the kept sets, asks no sudo and writes nothing', async () => {
    const machine = await scene();
    await cli.put(cli.applistPath, { bundles: ['apps'], brew: { formulas: ['wget'] } });
    const before = await cli.stateOnDisk();

    const r = await cli.run(['bundle', 'uninstall', 'apps', '--dry-run'], machine);

    expect(r.code).toBe(0);
    expect(r.stdout).toContain('  ℹ brew      iterm2 (cask)   planned');
    expect(r.stdout).toMatch(/• brew {6}wget \(formula\) {2}kept\n\s+→ tracked in the applist/);
    expect(r.stdout).toContain('appstore uninstall would run each command above as root');
    expect(machine.calls.filter((c) => c.startsWith('sudo'))).toEqual([]);
    expect(await cli.stateOnDisk()).toEqual(before);
    expect((await cli.yamlAt(cli.applistPath)).bundles).toEqual(['apps']);
  });

  it('a bare Enter at the confirmation removes nothing', async () => {
    const machine = await scene();
    const input = Object.assign(new Readable({ read() {} }), {
      isTTY: true,
      setRawMode: () => input,
    });
    const output = Object.assign(new Writable({ write: (_c, _e, cb) => cb() }), { isTTY: true });
    const prompts: BundlePrompts = {
      canPrompt: () => true,
      multiselect,
      confirm: (opts) => {
        setImmediate(() => input.emit('keypress', undefined, { name: 'return' }));
        return confirm({ ...opts, input, output, signals: new EventEmitter() });
      },
    };
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const deps = bootstrap({
      debug: false,
      verbose: false,
      env: cli.env,
      home: cli.home,
      cwd: cli.home,
      exec: machine,
      registry: [],
    });

    await runCommand(buildBundleCommand(deps, prompts), { rawArgs: ['uninstall', 'apps'] });

    expect(uninstalls(machine)).toEqual([]);
    expect(machine.calls.filter((c) => c.startsWith('sudo'))).toEqual([]);
    expect((await cli.yamlAt(cli.applistPath)).bundles).toEqual(['apps']);
  });
});
