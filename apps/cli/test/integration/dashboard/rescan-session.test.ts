// The Dashboard's rescan through its session (#677): each plugin's scan cut
// to what the applist does not track yet, then the rescan verb that merges
// the accepted lists through the store as `init` does. Real plugins run over
// a fixture runner with a machine behind it, and every file lives in a
// mkdtemp sandbox, so no test starts a subprocess.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkBackend } from '../../../src/dashboard/checks';
import { DashboardSession } from '../../../src/dashboard/session';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { writeApplistStore } from '../../fixtures/applist-store';
import { bundleSandbox } from '../../fixtures/bundle-sandbox';
import { MachineRunner } from '../../fixtures/machine-runner';

const box = bundleSandbox();

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

describe('the rescan through the DashboardSession (#677)', () => {
  // htop is tracked but not installed, so a write that prunes what the scan
  // missed shows, and wget is tracked and installed, so a scan that offers
  // what is tracked already shows.
  it('offers only what is not tracked, says a plugin is unavailable or failed, and merges the accepted lists, pruning nothing', async () => {
    // pnpm is on PATH, but nothing answers its listing, so its scan fails.
    const machine = new MachineRunner({
      formulas: ['git', 'wget'],
      casks: ['iterm2'],
      onPath: ['brew', 'pnpm'],
      fixtures: [
        { cmd: 'brew', args: ['leaves'], result: ok('git\nwget\n') },
        { cmd: 'brew', args: ['list', '--cask'], result: ok('iterm2\n') },
      ],
    });
    const store = await writeApplistStore(
      box.home,
      '# my machine\nbrew:\n  formulas: [wget, htop]\n',
    );
    const { ctx: _ctx, ...bundles } = box.deps(store, machine);
    const signal = new AbortController().signal;
    const session = new DashboardSession({
      plugins: BUILTIN_PLUGINS,
      exec: machine,
      signal,
      store,
      check: (plugin) => checkBackend(plugin, { exec: machine, signal }, store),
      authorize: async () => undefined,
      bundles,
    });
    const said: string[] = [];
    session.listen((line) => said.push(line.text));

    expect(await session.rescan('appstore')).toEqual({ kind: 'unavailable' });
    expect((await session.rescan('pnpm')).kind).toBe('failed');
    const brew = await session.rescan('brew');
    if (brew.kind !== 'found') throw new Error('the brew rescan failed');
    expect(brew.groups.map((g) => [g.key, g.names])).toEqual([
      ['brew.formulas', ['git']],
      ['brew.casks', ['iterm2']],
    ]);

    const result = await session.run({ verb: 'rescan', groups: brew.groups }, new Map(), () => {});

    expect(await readFile(join(box.home, 'applist.yaml'), 'utf8')).toContain('# my machine');
    expect(await box.applistOnDisk()).toMatchObject({
      brew: { formulas: ['wget', 'htop', 'git'], casks: ['iterm2'] },
    });
    expect(said).toContain('Tracked: git in brew.formulas');
    expect(result.applist?.tracked.some((t) => t.name === 'iterm2')).toBe(true);
    expect(machine.calls.some((call) => call.includes('install'))).toBe(false);
  });
});
