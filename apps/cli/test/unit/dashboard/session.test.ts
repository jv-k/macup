// The dashboard's session (ADR 0064, #263): the verbs run through the
// operations module, the table is told which package is changing, and on exit
// the session's mutation report (ADR 0056) prints to scrollback. A session
// that changed nothing prints nothing.

import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import npmPlugin from '../../../plugins/npm';
import { type BackendCheck, checkBackend } from '../../../src/dashboard/checks';
import { type Row, tableRows, trackedPackages } from '../../../src/dashboard/rows';
import { DashboardSession } from '../../../src/dashboard/session';
import { FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';
import { tempApplist } from '../../fixtures/applist';

const NPM_RECORDING = join(__dirname, '../../fixtures/recordings/npm.json');
const PLUGINS = [npmPlugin];

/** A session over an npm applist tracking `typescript`, checked once from the recording. */
async function npmSession(applist: ReturnType<typeof tempApplist>) {
  const store = await applist.store('npm: [typescript]\n');
  const exec = new FixtureExecRunner({ fixtures: await loadFixtures(NPM_RECORDING) });
  const signal = new AbortController().signal;
  const before = await checkBackend(npmPlugin, { exec, signal }, store);
  const checks = new Map<string, BackendCheck>([['npm', before]]);
  // The recording never changes, so the check after a verb says what the
  // backend would: typescript is current now.
  const after: BackendCheck =
    before.state === 'loaded'
      ? {
          state: 'loaded',
          statuses: before.statuses.map((s) => ({ ...s, updateStatus: 'current' as const })),
        }
      : before;
  const session = new DashboardSession({
    plugins: PLUGINS,
    exec,
    signal,
    store,
    check: async () => after,
  });
  const rows = tableRows(PLUGINS, trackedPackages(PLUGINS, store), checks, 'all');
  return { session, checks, rows };
}

describe('DashboardSession', () => {
  const applist = tempApplist();

  it('follows the package it changes, and prints what changed on exit', async () => {
    const { session, checks, rows } = await npmSession(applist);
    const changing = vi.fn();

    await session.run({ verb: 'update', rows }, checks, changing);
    const untracked = await session.run({ verb: 'untrack', rows }, checks, changing);
    const print = vi.fn();
    session.printReport(false, print);

    expect(changing.mock.calls).toEqual([['npm:npm:typescript']]);
    expect(untracked.applist?.tracked).toEqual([]);
    expect(print).toHaveBeenCalledTimes(1);
    expect(print.mock.calls[0]?.[0]).toMatchInlineSnapshot(`
      "  ✔ Untracked from npm: typescript

      UPDATE
        ✔ npm  typescript  updated

        1 updated"
    `);
  });

  it.each([
    ['no verb ran', []],
    // eslint is installed but not tracked, so untracking it writes nothing.
    ['a verb changed nothing', [{ key: 'npm:npm:eslint', backend: 'npm', name: 'eslint' }]],
  ])('prints nothing when %s', async (_case, untrack) => {
    const { session, checks } = await npmSession(applist);
    const rows = untrack.map((r): Row => ({ ...r, tracked: true, state: 'current' }));

    if (rows.length > 0) await session.run({ verb: 'untrack', rows }, checks, () => {});
    const print = vi.fn();
    session.printReport(false, print);

    expect(print).not.toHaveBeenCalled();
  });
});
