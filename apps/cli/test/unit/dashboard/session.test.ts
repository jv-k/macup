// The dashboard's session (ADR 0064, #263): the verbs run through the
// operations module, and on exit the session's mutation report (ADR 0056)
// prints to scrollback. A session that changed nothing prints nothing.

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

  it('prints what the verbs changed on exit', async () => {
    const { session, checks, rows } = await npmSession(applist);

    await session.run({ verb: 'update', rows }, checks, () => {});
    const untracked = await session.run({ verb: 'untrack', rows }, checks, () => {});
    // Tracked back, as the search and track overlay of slice 5 will.
    const tracked = await session.run(
      { verb: 'track', backend: 'npm', names: ['typescript'] },
      checks,
      () => {},
    );
    const print = vi.fn();
    session.printReport(false, print);

    expect(untracked.applist?.tracked).toEqual([]);
    expect(tracked.applist?.tracked.map((t) => t.name)).toEqual(['typescript']);
    expect(print.mock.calls[0]?.[0]).toMatchInlineSnapshot(`
      "  ✔ Untracked from npm: typescript
        ✔ Tracked in npm: typescript

      UPDATE
        ✔ npm  typescript  updated

        1 updated"
    `);
  });

  it.each([
    ['a backend that has no search', 'mas', 'mas has no search'],
    // The recording holds no search, so the runner throws a fixture miss.
    ['a search that throws', 'npm', 'Fixture miss: npm search --json prettier'],
  ])('says why it found nothing for %s, and never rejects', async (_case, backend, reason) => {
    const { session } = await npmSession(applist);

    const outcome = await session.search(backend, 'prettier');

    expect(outcome).toEqual({ kind: 'failed', reason: expect.stringContaining(reason) });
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
