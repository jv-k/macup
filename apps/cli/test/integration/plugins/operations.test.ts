// The operations module (#141): "what does this plugin track for this scope"
// and "list this plugin for this scope" as functions returning data. Driven
// here at that interface with the real brew and npm plugins over their
// recordings, and a real ConfigStore over a tmp-dir applist, so the tests see
// exactly what the `list` subcommand, the wizard, and the bundle work will.

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import pnpmPlugin from '../../../plugins/pnpm';
import systemPlugin from '../../../plugins/system';
import { ConfigStore } from '../../../src/config/store';
import { ErrPluginUnavailable, ProbeTimeoutError } from '../../../src/errors';
import { FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';
import {
  type TrackedEntry,
  identityRule,
  listPackages,
  sameTracked,
  trackedNames,
} from '../../../src/plugins/operations';
import type { Logger, PackageRef, PluginContext } from '../../../src/plugins/types';

let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-operations-'));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

const RECORDINGS = join(__dirname, '../../fixtures/recordings');

const silentLog: Logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

async function ctxFrom(
  recording: string,
  bin: string,
  log: Logger = silentLog,
): Promise<PluginContext> {
  const fixtures = await loadFixtures(join(RECORDINGS, recording));
  return {
    exec: new FixtureExecRunner({ fixtures, onPath: [bin] }),
    log,
    signal: new AbortController().signal,
  };
}

async function storeFrom(applist: string): Promise<ConfigStore> {
  const applistPath = join(workDir, 'applist.yaml');
  await writeFile(applistPath, applist, 'utf8');
  const store = new ConfigStore({ applistPath, backupDir: join(workDir, 'backups') });
  await store.load();
  return store;
}

describe('trackedNames', () => {
  it('reads one subtype’s applist key when a subtype is given', async () => {
    const store = await storeFrom(
      'brew:\n  formulas:\n    - git\n    - jq\n  casks:\n    - firefox\n',
    );
    expect(trackedNames(brewPlugin, store, 'casks')).toEqual(['firefox']);
  });

  it('reads every declared key when no subtype is given', async () => {
    const store = await storeFrom(
      'brew:\n  formulas:\n    - git\n    - jq\n  casks:\n    - firefox\n',
    );
    expect(trackedNames(brewPlugin, store)).toEqual(['git', 'jq', 'firefox']);
  });

  it('is empty for a plugin that declares no applist keys', async () => {
    const store = await storeFrom('brew:\n  formulas:\n    - git\n');
    expect(trackedNames(systemPlugin, store)).toEqual([]);
  });
});

// #429: the one rule the host's tracked scoping matches a listed package by,
// in list, update and the dashboard's tracked rows (ADR 0074).
describe('sameTracked', () => {
  const brew = identityRule(brewPlugin.manifest);
  const formula = (name: string): PackageRef => ({ kind: 'formula', name });
  const app = (name: string, id: string): PackageRef => ({ kind: 'appstore', name, id });

  it.each<[string, TrackedEntry, PackageRef, boolean]>([
    ['the same spelling', { name: 'foo' }, formula('foo'), true],
    ['a tapped spelling of the listed name', { name: 'user/tap/foo' }, formula('foo'), true],
    ['another package', { name: 'user/tap/bar' }, formula('foo'), false],
    [
      'an App Store id under another label',
      { name: 'Slides', id: '409183694' },
      app('Keynote', '409183694'),
      true,
    ],
    [
      'another App Store id under the same label',
      { name: 'Keynote', id: '1' },
      app('Keynote', '2'),
      false,
    ],
    ['an App Store name with no id to compare', { name: 'Keynote' }, app('Keynote', '2'), true],
  ])('matches %s: %#', (_case, entry, ref, same) => {
    expect(sameTracked(entry, ref, brew)).toBe(same);
  });
});

describe('listPackages', () => {
  it('scopes the statuses to the tracked set', async () => {
    const store = await storeFrom('npm:\n  - typescript\n  - eslint\n');
    const result = await listPackages(
      npmPlugin,
      await ctxFrom('npm.json', 'npm'),
      async () => store,
      {},
    );
    expect(result.statuses.map((s) => s.ref.name)).toEqual(['typescript', 'eslint']);
    expect(result.fellBackToAll).toBe(false);
  });

  it('falls back to everything installed, and says so, when nothing is tracked', async () => {
    const store = await storeFrom('brew:\n  formulas:\n    - git\n');
    const result = await listPackages(
      npmPlugin,
      await ctxFrom('npm.json', 'npm'),
      async () => store,
      {},
    );
    expect(result.statuses.map((s) => s.ref.name)).toEqual([
      'typescript',
      'nodemon',
      'eslint',
      'bun',
    ]);
    expect(result.fellBackToAll).toBe(true);
  });

  it('scopes one subtype against that subtype’s tracked key alone', async () => {
    // `visual-studio-code` is installed as a cask but tracked only under
    // formulas, so a listing scoped to casks that read every key would show
    // it. Reading the casks key alone leaves `firefox`.
    const store = await storeFrom(
      'brew:\n  formulas:\n    - visual-studio-code\n  casks:\n    - firefox\n',
    );
    const result = await listPackages(
      brewPlugin,
      await ctxFrom('brew.json', 'brew'),
      async () => store,
      {
        subtype: 'casks',
      },
    );
    expect(result.statuses.map((s) => s.ref.name)).toEqual(['firefox']);
    expect(result.statuses.every((s) => s.ref.subtype === 'casks')).toBe(true);
    expect(result.fellBackToAll).toBe(false);
  });

  it('keeps only outdated packages under onlyOutdated, still within the tracked set', async () => {
    // typescript and eslint are outdated in the recording. Of the tracked
    // pair, typescript is the outdated one and nodemon is current.
    const store = await storeFrom('npm:\n  - typescript\n  - nodemon\n');
    const result = await listPackages(
      npmPlugin,
      await ctxFrom('npm.json', 'npm'),
      async () => store,
      {
        onlyOutdated: true,
      },
    );
    expect(result.statuses.map((s) => s.ref.name)).toEqual(['typescript']);
    expect(result.statuses[0]?.updateStatus).toBe('outdated');
  });

  it('returns the warnings the plugin logged during the query as data, and still logs them', async () => {
    // pnpm's global listing fails the way it does when the global bin dir is
    // not on PATH: it warns and reports nothing installed (#51).
    const fixtures = [
      {
        cmd: 'pnpm',
        args: ['list', '-g', '--json'],
        result: { stdout: '', stderr: 'ERR_PNPM_NO_GLOBAL_BIN_DIR', exitCode: 1 },
      },
      {
        cmd: 'pnpm',
        args: ['outdated', '-g', '--json'],
        result: { stdout: '{}', stderr: '', exitCode: 0 },
      },
    ];
    const logged: string[] = [];
    const ctx: PluginContext = {
      exec: new FixtureExecRunner({ fixtures, onPath: ['pnpm'] }),
      log: { ...silentLog, warn: (m) => logged.push(m) },
      signal: new AbortController().signal,
    };
    const store = await storeFrom('pnpm:\n  - typescript\n');
    const result = await listPackages(pnpmPlugin, ctx, async () => store, {});
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/pnpm list -g failed/);
    expect(logged).toEqual(result.warnings);
    expect(result.statuses).toEqual([]);
  });

  it('under showAll, lists everything installed and names the tracked set rather than scoping to it', async () => {
    const store = await storeFrom('npm:\n  - typescript\n');
    const result = await listPackages(
      npmPlugin,
      await ctxFrom('npm.json', 'npm'),
      async () => store,
      { showAll: true },
    );
    expect(result.statuses).toHaveLength(4);
    expect(result.tracked).toEqual(new Set(['typescript']));
    expect(result.fellBackToAll).toBe(false);
  });

  it('scopes to, and under showAll marks, a tracked tapped spelling of the name brew lists (#429)', async () => {
    const store = await storeFrom('brew:\n  formulas:\n    - homebrew/core/git\n');
    const list = (showAll: boolean) =>
      ctxFrom('brew.json', 'brew').then((ctx) =>
        listPackages(brewPlugin, ctx, async () => store, { subtype: 'formulas', showAll }),
      );

    expect((await list(false)).statuses.map((s) => s.ref.name)).toEqual(['git']);
    expect((await list(true)).tracked).toEqual(new Set(['git']));
  });

  it('never opens the applist for a plugin that declares no keys, and never falls back', async () => {
    const result = await listPackages(
      systemPlugin,
      await ctxFrom('system-none.json', 'softwareupdate'),
      async () => {
        throw new Error('the applist must not be opened for an untracked plugin');
      },
      {},
    );
    expect(result.statuses).toEqual([]);
    expect(result.fellBackToAll).toBe(false);
  });

  it('rethrows ErrPluginUnavailable when the backend is missing, before any applist read', async () => {
    const ctx: PluginContext = {
      exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
      log: silentLog,
      signal: new AbortController().signal,
    };
    const attempt = listPackages(
      npmPlugin,
      ctx,
      async () => {
        throw new Error('the applist must not be opened when the probe fails');
      },
      {},
    );
    await expect(attempt).rejects.toBeInstanceOf(ErrPluginUnavailable);
    await expect(attempt).rejects.toMatchObject({ exitCode: 1, pluginId: 'npm' });
  });

  // #399 part 7: the one probeOrThrow caller that passes a time limit, so the
  // one where a timeout reaches a consumer (the dashboard's checks).
  it('rejects with ProbeTimeoutError, exit code 1, when the probe outlives timeoutMs', async () => {
    const stuck = { ...npmPlugin, list: () => new Promise<never>(() => {}) };
    const ctx = await ctxFrom('npm.json', 'npm');
    const attempt = listPackages(
      stuck,
      ctx,
      async () => storeFrom('npm: []\n'),
      {},
      { timeoutMs: 10 },
    );
    await expect(attempt).rejects.toBeInstanceOf(ProbeTimeoutError);
    await expect(attempt).rejects.toMatchObject({ exitCode: 1, timeoutMs: 10 });
  });
});
