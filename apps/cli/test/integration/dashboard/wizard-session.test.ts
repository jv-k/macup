// The first-run wizard's work through the Dashboard's session (#673, ADR
// 0096): each plugin's availability and scan, then the setup verb that writes
// the accepted lists through the store and installs the ticked starter
// bundles. Real plugins run over a fixture runner with a machine behind it,
// and every file lives in a mkdtemp sandbox, so no test starts a subprocess.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type TrackedRound, createRoundOpener } from '../../../src/bundles/tracked-store';
import { ConfigStore } from '../../../src/config/store';
import { checkBackend } from '../../../src/dashboard/checks';
import { DashboardSession } from '../../../src/dashboard/session';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { writeApplistStore } from '../../fixtures/applist-store';
import { type BundleSandbox, bundleSandbox } from '../../fixtures/bundle-sandbox';
import { MachineRunner } from '../../fixtures/machine-runner';

const box = bundleSandbox();

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

/** What brew's leaves and its casks say on the machine every test scans. */
const LEAVES = [
  { cmd: 'brew', args: ['leaves'], result: ok('git\nwget\n') },
  { cmd: 'brew', args: ['list', '--cask'], result: ok('iterm2\n') },
];

/** A session over `store`, wired as `openDashboard` wires it, its rounds from the round opener. */
async function wizardSession(sandbox: BundleSandbox, machine: MachineRunner, store: ConfigStore) {
  const { ctx: _ctx, ...bundles } = sandbox.deps(store, machine);
  const openRound = createRoundOpener({
    env: bundles.env,
    home: bundles.home,
    cwd: bundles.cwd,
    exec: machine,
    applistPath: () => bundles.applistPath,
    warn: () => {},
    fail: () => {},
  });
  const rounds: TrackedRound[] = [await openRound(store)];
  const signal = new AbortController().signal;
  const session = new DashboardSession({
    plugins: BUILTIN_PLUGINS,
    exec: machine,
    signal,
    store,
    check: (plugin) =>
      checkBackend(plugin, { exec: machine, signal }, rounds.at(-1)?.view ?? store),
    authorize: async () => undefined,
    bundles,
    rounds: {
      first: rounds[0] as TrackedRound,
      next: async () => {
        const round = await openRound(store);
        rounds.push(round);
        return round;
      },
    },
  });
  const said: string[] = [];
  session.listen((line) => said.push(line.text));
  return { session, said };
}

/** The store over the sandbox's applist path, with no file there: a first run. */
async function firstRunStore(sandbox: BundleSandbox): Promise<ConfigStore> {
  const store = new ConfigStore({
    applistPath: join(sandbox.home, 'applist.yaml'),
    backupDir: join(sandbox.home, 'backups'),
  });
  await store.load();
  return store;
}

describe('the wizard through the DashboardSession (#673)', () => {
  // #674: `macup setup` runs this over an applist on disk, so htop, tracked
  // but not installed, catches a finish that prunes what the scan missed.
  it('scans the ticked plugins, then merges the accepted lists beside the comments, prunes nothing, and installs a starter bundle', async () => {
    // pnpm is on PATH, but nothing answers its listing, so its scan fails.
    const machine = new MachineRunner({
      formulas: ['git', 'wget'],
      casks: ['iterm2'],
      onPath: ['brew', 'pnpm'],
      fixtures: LEAVES,
    });
    const store = await writeApplistStore(
      box.home,
      '# my machine\nbrew:\n  formulas: [wget, htop]\n',
    );
    const { session, said } = await wizardSession(box, machine, store);

    expect(await session.availability('appstore')).toEqual({
      kind: 'unavailable',
      reason: '`mas` was not found on PATH (install with `brew install mas`)',
    });
    const brew = await session.scan('brew');
    const pnpm = await session.scan('pnpm');
    expect(pnpm.kind).toBe('failed');
    if (brew.kind !== 'found') throw new Error('the brew scan failed');
    expect(brew.groups.map((g) => [g.key, g.names])).toEqual([
      ['brew.formulas', ['git', 'wget']],
      ['brew.casks', ['iterm2']],
    ]);

    const result = await session.run(
      { verb: 'setup', groups: brew.groups, bundles: ['cli-essentials'] },
      new Map(),
      () => {},
    );

    const text = await readFile(join(box.home, 'applist.yaml'), 'utf8');
    expect(text).toContain('# my machine');
    expect(await box.applistOnDisk()).toMatchObject({
      brew: { formulas: ['wget', 'htop', 'git'], casks: ['iterm2'] },
      bundles: ['cli-essentials'],
    });
    expect(machine.calls).toContain('brew install jq');
    expect(said).toContain('Tracked: git in brew.formulas');
    expect(said).toContain('Installed: jq');
    expect(result.applist?.tracked.some((t) => t.name === 'jq')).toBe(true);
  });

  // Catches a skip, or a finish with nothing accepted, that writes no file,
  // so the wizard opens again at the next run.
  it('writes an empty applist on a first run with nothing accepted and no bundle', async () => {
    const machine = new MachineRunner();
    const { session } = await wizardSession(box, machine, await firstRunStore(box));

    await session.run({ verb: 'setup', groups: [], bundles: [] }, new Map(), () => {});

    expect(await box.applistOnDisk()).toEqual({ version: 1 });
    expect(machine.calls).toEqual([]);
  });
});
