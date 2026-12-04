// The dashboard's session (ADR 0064, #263): the verbs run through the
// operations module, and on exit the session's mutation report (ADR 0056)
// prints to scrollback. A session that changed nothing prints nothing.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import systemPlugin from '../../../plugins/system';
import type { ConfigStore } from '../../../src/config/store';
import { type BackendCheck, checkBackend } from '../../../src/dashboard/checks';
import { type Row, tableRows, trackedPackages } from '../../../src/dashboard/rows';
import { DashboardSession, type VerbRequest } from '../../../src/dashboard/session';
import { FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';
import type { ExecRunner, Plugin } from '../../../src/plugins/types';
import { tempApplist } from '../../fixtures/applist';

const NPM_RECORDING = join(__dirname, '../../fixtures/recordings/npm.json');
const SYSTEM_RECORDING = join(__dirname, '../../fixtures/recordings/system.json');
const PLUGINS = [npmPlugin];

/** The bundle deps of a session whose tests run no bundle verb. */
const noBundles = (store: ConfigStore) => ({
  store,
  applistPath: '',
  env: {},
  home: '',
  cwd: '',
});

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
    authorize: async () => undefined,
    bundles: noBundles(store),
  });
  const rows = tableRows(PLUGINS, trackedPackages(PLUGINS, store), checks, 'all');
  return { session, checks, rows };
}

/**
 * Run one update-all over npm and system from their recordings, and return
 * every command the session ran after the first checks, with each
 * authorization it asked for as `authorize <ids> <verb>`.
 */
async function updateAll(
  applist: ReturnType<typeof tempApplist>,
  text: string,
  request: VerbRequest,
): Promise<string[]> {
  const store = await applist.store(text);
  const recordings = [
    ...(await loadFixtures(NPM_RECORDING)),
    ...(await loadFixtures(SYSTEM_RECORDING)),
  ];
  const fixtures = new FixtureExecRunner({ fixtures: recordings });
  const commands: string[] = [];
  const exec: ExecRunner = {
    run: async (cmd, args) => {
      commands.push(`${cmd} ${args.join(' ')}`);
      // The recordings hold the bare command, so `sudo -n` answers as it would.
      return cmd === 'sudo'
        ? fixtures.run(args[1] as string, args.slice(2))
        : fixtures.run(cmd, args);
    },
    onPath: () => true,
  };
  const signal = new AbortController().signal;
  const plugins = [npmPlugin, systemPlugin];
  const check = (plugin: Plugin) => checkBackend(plugin, { exec, signal }, store);
  const checks = new Map<string, BackendCheck>();
  for (const plugin of plugins) checks.set(plugin.manifest.id, await check(plugin));
  const authorize = async (acting: readonly Plugin[], verb: string) => {
    commands.push(`authorize ${acting.map((p) => p.manifest.id).join(',')} ${verb}`);
    return { granted: true } as const;
  };
  const session = new DashboardSession({
    plugins,
    exec,
    signal,
    store,
    check,
    authorize,
    bundles: noBundles(store),
  });
  commands.length = 0;
  await session.run(request, checks, () => {});
  return commands;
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

  it('says each step in the drawer with an ellipsis, and each outcome in display words', async () => {
    const { session, checks, rows } = await npmSession(applist);
    const said: string[] = [];
    session.listen((line) => {
      if (line.tone !== 'stream') said.push(`${line.tone} ${line.text}`);
    });

    await session.run({ verb: 'update', rows }, checks, () => {});

    expect(said).toEqual(['step 1/1 Updating typescript…', 'good Updated: typescript']);
  });

  it("prints the backend's own message in the exit report, which prints after the dashboard closes", async () => {
    const { checks, rows } = await npmSession(applist);
    const store = await applist.store('npm: [typescript]\n');
    const exec = new FixtureExecRunner({ fixtures: await loadFixtures(NPM_RECORDING) });
    const session = new DashboardSession({
      plugins: PLUGINS,
      exec,
      signal: new AbortController().signal,
      store,
      check: async () => ({
        state: 'failed',
        reason: 'The npm check failed. Press r to check again. npm ERR! boom',
        detail: 'npm ERR! boom',
      }),
      authorize: async () => undefined,
      bundles: noBundles(store),
    });

    await session.run({ verb: 'update', rows }, checks, () => {});
    const print = vi.fn();
    session.printReport(false, print);

    // The backend's own message, uncapitalised, and no key to press.
    expect(print.mock.calls[0]?.[0]).toContain('failed: npm ERR! boom');
    expect(print.mock.calls[0]?.[0]).not.toContain('Press r');
  });

  it.each([
    ['a backend that has no search', 'mas', 'Search is not available for mas'],
    // The recording holds no search, so the runner throws a fixture miss.
    // A failed search has no check-again key to offer.
    [
      'a search that throws',
      'npm',
      'The npm search failed. Fixture miss: npm search --json prettier',
    ],
  ])('says why it found nothing for %s, and never rejects', async (_case, backend, reason) => {
    const { session } = await npmSession(applist);

    const outcome = await session.search(backend, 'prettier');

    expect(outcome).toEqual({ kind: 'failed', reason: expect.stringContaining(reason) });
  });

  it('runs an elevating verb under one authorization, asked before the first command', async () => {
    const commands = await updateAll(applist, 'npm: [typescript]\n', {
      verb: 'update-all',
      backends: ['npm', 'system'],
    });

    expect(commands.filter((c) => c.startsWith('authorize'))).toEqual([
      'authorize npm,system update',
    ]);
    expect(commands[0]).toBe('authorize npm,system update');
    expect(commands).toContain('npm update -g typescript');
    expect(commands).toContain(
      'sudo -n softwareupdate --install Safari17.5-20H30SafariSeed1 --verbose',
    );
  });

  it('leaves a backend listed under skip.all out of the ALL tab update, so it asks no root', async () => {
    const commands = await updateAll(applist, 'npm: [typescript]\nskip:\n  all: [system]\n', {
      verb: 'update-all',
      backends: ['npm', 'system'],
      composite: true,
    });

    expect(commands).toEqual([
      'authorize npm update',
      'npm update -g typescript',
      'npm list -g --json',
      'npm outdated -g --json',
    ]);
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

  it('untracks a tap-qualified entry from the row brew lists by its bare name (#268)', async () => {
    const store = await applist.store('brew:\n  formulas: [user/tap/foo]\n');
    const plugins = [brewPlugin];
    const listed: BackendCheck = {
      state: 'loaded',
      statuses: [
        { ref: { kind: 'formula', name: 'foo' }, installed: true, updateStatus: 'current' },
      ],
    };
    const checks = new Map([['brew', listed]]);
    const session = new DashboardSession({
      plugins,
      exec: new FixtureExecRunner({ fixtures: [] }),
      signal: new AbortController().signal,
      store,
      check: async () => listed,
      authorize: async () => undefined,
      bundles: noBundles(store),
    });
    const rows = tableRows(plugins, trackedPackages(plugins, store), checks, 'all', 'installed');

    const untracked = await session.run({ verb: 'untrack', rows }, checks, () => {});

    expect(untracked.applist?.tracked).toEqual([]);
  });

  // #408: each group's untrack is all-or-nothing, and the selection must be too.
  // The formulas group comes first in table order, so a loop that writes as it
  // goes saves it before the casks group refuses.
  it('writes nothing when one subtype group of the selection refuses (#408)', async () => {
    const text = 'brew:\n  formulas: [git]\n  casks: [one/tap/foo, two/tap/foo]\n';
    const store = await applist.store(text);
    const plugins = [brewPlugin];
    const listed: BackendCheck = {
      state: 'loaded',
      statuses: [
        { ref: { kind: 'formula', name: 'git' }, installed: true, updateStatus: 'current' },
        { ref: { kind: 'cask', name: 'foo' }, installed: true, updateStatus: 'current' },
      ],
    };
    const checks = new Map([['brew', listed]]);
    const session = new DashboardSession({
      plugins,
      exec: new FixtureExecRunner({ fixtures: [] }),
      signal: new AbortController().signal,
      store,
      check: async () => listed,
      authorize: async () => undefined,
      bundles: noBundles(store),
    });
    const rows = tableRows(plugins, trackedPackages(plugins, store), checks, 'all', 'installed')
      .filter((r) => r.name === 'git' || r.name === 'foo')
      .map((r) => ({ ...r, tracked: true }));

    await session.run({ verb: 'untrack', rows }, checks, () => {});

    expect(await readFile(store.paths.applistPath, 'utf8')).toBe(text);
  });
});
