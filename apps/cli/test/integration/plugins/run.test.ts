// The Install run / Update run (ADR 0087): plan, then apply, over several fake
// backends, one case per run rule. Every surface that installs or updates
// starts this run, so a rule proven here holds on `macup <plugin>`, `all` and
// the Dashboard alike; the surfaces' own tests keep only their flags, prompts,
// rendering and exit codes. The Backend batch's own rules (the listing after,
// the health check order) are proven at `runBatch` in backend-batch.test.ts.
// Every subprocess (lsappinfo, sudo) is a fixture, the Run record goes to a
// spy, and the applist is a real one on disk.

import { type Mock, describe, expect, it, vi } from 'vitest';
import type { RunPackage } from '../../../src/config/runs';
import { ErrMutateFailed, ErrPluginUnavailable } from '../../../src/errors';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import { authorizeRun } from '../../../src/plugins/elevation';
import {
  type PlanEnv,
  type RunAdapters,
  type RunPlan,
  type RunPolicy,
  type RunScope,
  applyRun,
  planInstallRun,
  planUpdateRun,
} from '../../../src/plugins/run';
import type {
  ExecRunner,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
} from '../../../src/plugins/types';
import { type TempApplist, tempApplist } from '../../fixtures/applist';
import { lsappinfo } from '../../fixtures/open-apps';

const silent = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

interface BackendOptions {
  readonly id: string;
  /** Update: the rows the backend lists outdated before the run, `kind/name` or a bare name of kind `id`. */
  readonly outdated?: readonly string[];
  /** Install: the names installed before the run. */
  readonly installed?: readonly string[];
  readonly failWith?: Readonly<Record<string, string>>;
  readonly check?: () => Promise<void>;
  /** Throws from `list()`, for a backend whose listing cannot be taken. */
  readonly listError?: string;
  readonly apps?: Readonly<Record<string, string>>;
  readonly elevates?: boolean;
}

// A stateful backend with both verbs, whose listing changes under them: an
// update drains the outdated set and an install fills the installed one, so
// the listing after each batch judges what the verb managed to do.
function backend(opts: BackendOptions): Plugin {
  const { id } = opts;
  const parse = (row: string): PackageRef => {
    const [kind, name] = row.includes('/') ? row.split('/') : [id, row];
    return { kind: kind as string, name: name as string };
  };
  const outdated = new Map((opts.outdated ?? []).map((r) => [r, parse(r)]));
  const installed = new Set(opts.installed);
  const key = (ref: PackageRef) => (ref.kind === id ? ref.name : `${ref.kind}/${ref.name}`);
  const mutate = (onSuccess: (ref: PackageRef) => void) =>
    vi.fn(async (_ctx: PluginContext, refs: readonly PackageRef[]) => {
      for (const ref of refs) {
        const fail = opts.failWith?.[ref.name];
        if (fail) throw new ErrMutateFailed([{ ref, message: fail }]);
        onSuccess(ref);
      }
    });
  const { apps } = opts;
  return {
    manifest: {
      id,
      displayName: id,
      supportedOS: ['darwin'],
      requires: [],
      configKeys: id === 'brew' ? ['brew.formulas'] : id === 'npm' ? ['npm'] : [],
      capabilities: {
        list: true,
        install: true,
        update: true,
        track: true,
        untrack: true,
        outdated: true,
      },
      ...(opts.elevates ? { elevates: ['install', 'update'] as const } : {}),
    },
    check: opts.check ?? (async () => {}),
    list: vi.fn(async (_ctx, listOpts): Promise<PackageStatus[]> => {
      if (opts.listError) throw new Error(opts.listError);
      const rows: PackageStatus[] = [
        ...[...outdated.values()].map((ref) => ({
          ref,
          installed: true,
          installedVersion: '1.0.0',
          latestVersion: '1.1.0',
          updateStatus: 'outdated' as const,
        })),
        ...[...installed].map((name) => ({
          ref: { kind: id, name },
          installed: true,
          installedVersion: '1.0.0',
          updateStatus: 'current' as const,
        })),
      ];
      return rows.filter((s) => !listOpts?.onlyOutdated || s.updateStatus === 'outdated');
    }),
    update: mutate((ref) => outdated.delete(key(ref))),
    install: mutate((ref) => installed.add(ref.name)),
    ...(apps
      ? {
          appBundles: async (_ctx: PluginContext, refs: readonly PackageRef[]) =>
            refs.map((r) => apps[r.name]),
        }
      : {}),
  };
}

/** The names a backend's verb was handed, one call per ref, in order. */
const attempted = (plugin: Plugin, verb: 'install' | 'update'): string[] =>
  (plugin[verb] as Mock).mock.calls.map((c) => c[1][0].name);

interface Harness {
  readonly exec: ExecRunner;
  readonly env: PlanEnv;
  readonly adapters: RunAdapters;
  readonly authorize: Mock;
  readonly recordRun: Mock;
  readonly recorded: RunPackage[][];
}

// One run's plan environment and apply adapters over a fixture runner and the
// test's applist. The authorize adapter is the real `sudo` pre-authorization
// without a terminal, so a fixture answers it; the Run record goes to a spy.
function harness(applist: TempApplist, yaml = '', fixtures: readonly FixtureEntry[] = []): Harness {
  const exec = new FixtureExecRunner({ fixtures: [...fixtures], strictConsume: true });
  const ctx = (): PluginContext => ({ exec, log: silent, signal: new AbortController().signal });
  const recorded: RunPackage[][] = [];
  const recordRun = vi.fn(async (packages: readonly RunPackage[]) => {
    recorded.push([...packages]);
  });
  const authorize = vi.fn((plugins: readonly Plugin[], verb: 'install' | 'update') =>
    authorizeRun(plugins, verb, exec, {
      dryRun: false,
      interactive: false,
      signal: new AbortController().signal,
    }),
  );
  return {
    exec,
    env: { ctx, openStore: applist.open(yaml) },
    adapters: { ctx, authorize, recordRun },
    authorize,
    recordRun,
    recorded,
  };
}

async function update(
  h: Harness,
  backends: readonly Plugin[],
  scope: RunScope = { showAll: true },
  policy: RunPolicy = {},
): Promise<{ plan: RunPlan; result: Awaited<ReturnType<typeof applyRun>> }> {
  const plan = await planUpdateRun(backends, scope, policy, h.env);
  return { plan, result: await applyRun(plan, h.adapters) };
}

const sudo = (exitCode: number): FixtureEntry => ({
  cmd: 'sudo',
  args: ['-n', '-v'],
  result: { stdout: '', stderr: exitCode === 0 ? '' : 'sudo: a password is required', exitCode },
});

describe('the Update run', () => {
  const applist = tempApplist();

  it('attempts every backend and every ref past a failure, and returns one run per backend (ADR 0033)', async () => {
    const h = harness(applist);
    const brew = backend({
      id: 'brew',
      outdated: ['git', 'jq', 'fd'],
      failWith: { jq: 'checksum' },
    });
    const npm = backend({ id: 'npm', outdated: ['tsx'] });
    const { result } = await update(h, [brew, npm]);

    expect(attempted(brew, 'update')).toEqual(['git', 'jq', 'fd']);
    expect(attempted(npm, 'update')).toEqual(['tsx']);
    expect(result.runs.map((r) => [r.pluginId, r.kind])).toEqual([
      ['brew', 'ran'],
      ['npm', 'ran'],
    ]);
    expect(result.runs[0]).toMatchObject({
      failures: [{ ref: { kind: 'brew', name: 'jq' }, message: 'checksum' }],
    });
  });

  it('returns each backend’s withheld buckets, and runs past a pin it cannot enforce (ADR 0034)', async () => {
    const h = harness(
      applist,
      'pins:\n  brew:\n    git: 1.0.0\n    jq: latest\nskip:\n  brew:\n    - fd\n',
    );
    const brew = backend({ id: 'brew', outdated: ['git', 'jq', 'fd', 'bat'] });
    const { result } = await update(h, [brew]);

    const names = (rows: readonly PackageStatus[]) => rows.map((s) => s.ref.name);
    const [withheld] = result.withheld;
    expect(withheld?.pluginId).toBe('brew');
    expect(names(withheld?.pinnedBlocked ?? [])).toEqual(['git']);
    expect(names(withheld?.pinUnenforceable ?? [])).toEqual(['jq']);
    expect(names(withheld?.skipped ?? [])).toEqual(['fd']);
    expect(attempted(brew, 'update')).toEqual(['bat', 'jq']);
  });

  it('drops a backend skip.all names on a Composite run only, and never probes it (ADR 0037)', async () => {
    const yaml = 'skip:\n  all:\n    - system\n';
    const composite = backend({ id: 'system', outdated: ['macos'] });
    const { plan } = await update(harness(applist, yaml), [composite], {
      showAll: true,
      composite: true,
    });
    expect(plan.excluded).toEqual(['system']);
    expect(plan.backends).toEqual([]);
    expect(composite.list).not.toHaveBeenCalled();

    const own = backend({ id: 'system', outdated: ['macos'] });
    await update(harness(applist, yaml), [own]);
    expect(attempted(own, 'update')).toEqual(['macos']);
  });

  it('authorizes once for every backend that needs root, and a declined one fails its refs and keeps them off the record (ADR 0040)', async () => {
    const h = harness(applist, '', [sudo(1)]);
    const system = backend({ id: 'system', outdated: ['macos'], elevates: true });
    const xcode = backend({ id: 'xcode', outdated: ['clt'], elevates: true });
    const npm = backend({ id: 'npm', outdated: ['tsx'] });
    const { result } = await update(h, [system, xcode, npm]);

    expect(h.authorize).toHaveBeenCalledTimes(1);
    expect(h.authorize.mock.calls[0]?.[0].map((p: Plugin) => p.manifest.id)).toEqual([
      'system',
      'xcode',
    ]);
    expect(system.update).not.toHaveBeenCalled();
    expect(attempted(npm, 'update')).toEqual(['tsx']);
    expect(result.runs[0]).toMatchObject({
      kind: 'ran',
      failures: [{ message: expect.stringContaining('a password is required') }],
    });
    expect(h.recorded).toEqual([[{ plugin: 'npm', kind: 'npm', name: 'tsx', version: '1.0.0' }]]);
  });

  it('reports a backend whose planning listing fails as failed and one that is missing as unavailable, with the probe’s error, and runs the rest (ADR 0052)', async () => {
    const h = harness(applist, 'npm:\n  - tsx\n');
    const missing = new ErrPluginUnavailable('mas', 'mas not on PATH');
    const mas = backend({
      id: 'mas',
      check: async () => {
        throw missing;
      },
    });
    const npm = backend({ id: 'npm', listError: 'registry down' });
    const brew = backend({ id: 'brew', outdated: ['git'] });
    const { plan, result } = await update(h, [mas, npm, brew]);

    expect(plan.backends.map((b) => [b.status, b.reason])).toEqual([
      ['unavailable', expect.stringContaining('mas not on PATH')],
      ['failed', 'registry down'],
      ['planned', undefined],
    ]);
    expect(plan.backends[0]?.error).toBe(missing);
    expect(result.runs.map((r) => r.kind)).toEqual(['unavailable', 'failed', 'ran']);
    expect(attempted(brew, 'update')).toEqual(['git']);

    // An install selects from the applist, so a backend that never ran still
    // names what it would have installed. An update cannot.
    const install = await planInstallRun([npm], {}, {}, harness(applist, 'npm:\n  - tsx\n').env);
    expect(install.backends[0]).toMatchObject({ status: 'failed', refs: [{ name: 'tsx' }] });

    // A missing backend fails before the applist is read, so a broken
    // applist cannot hide it from a single-backend run (rule 5).
    const openStore = vi.fn(h.env.openStore);
    const npmGone = backend({
      id: 'npm',
      check: async () => {
        throw missing;
      },
    });
    const gone = await planInstallRun([npmGone], {}, {}, { ...h.env, openStore });
    expect(gone.backends[0]?.error).toBe(missing);
    expect(openStore).not.toHaveBeenCalled();
  });

  it('asks for nothing, records nothing and lists nothing after a dry run, and names the backends that would run as root (ADR 0056)', async () => {
    const ITERM = '/Applications/iTerm.app';
    const h = harness(applist, '', [
      { cmd: 'lsappinfo', args: ['list'], result: lsappinfo(ITERM) },
    ]);
    const system = backend({ id: 'system', outdated: ['macos'], elevates: true });
    const brew = backend({ id: 'brew', outdated: ['git', 'iterm'], apps: { iterm: ITERM } });
    const { result } = await update(h, [system, brew], { showAll: true }, { dryRun: true });

    expect(h.authorize).not.toHaveBeenCalled();
    expect(h.recordRun).not.toHaveBeenCalled();
    expect(brew.list).toHaveBeenCalledTimes(1);
    expect(attempted(system, 'update')).toEqual(['macos']);
    expect((system.update as Mock).mock.calls[0]?.[2]).toEqual({ dryRun: true });
    expect(result.runs.map((r) => r.kind)).toEqual(['dry-ran', 'dry-ran']);
    expect(result.deferred.map((d) => d.ref.name)).toEqual(['iterm']);
    expect(result.wouldElevate.map((p) => p.manifest.id)).toEqual(['system']);
  });

  it.each([
    { defer: true, held: ['iterm', 'Things'], ran: [['git'], []] },
    { defer: false, held: [], ran: [['git', 'iterm'], ['Things']] },
  ])(
    'finds every backend’s open apps in one lookup, and holds them back when defer is $defer (ADR 0077)',
    async ({ defer, held, ran }) => {
      const running = lsappinfo('/Applications/iTerm.app', '/Applications/Things.app');
      // strictConsume: a second lookup would miss.
      const h = harness(applist, '', [{ cmd: 'lsappinfo', args: ['list'], result: running }]);
      const brew = backend({
        id: 'brew',
        outdated: ['git', 'iterm'],
        apps: { iterm: '/Applications/iTerm.app' },
      });
      const appstore = backend({
        id: 'appstore',
        outdated: ['Things'],
        apps: { Things: '/Applications/Things.app' },
      });
      const { plan, result } = await update(h, [brew, appstore], { showAll: true }, { defer });

      expect(plan.open.map((o) => o.ref.name)).toEqual(['iterm', 'Things']);
      expect(result.deferred.map((d) => d.ref.name)).toEqual(held);
      expect([attempted(brew, 'update'), attempted(appstore, 'update')]).toEqual(ran);
      expect(plan.count).toBe(ran.flat().length);
      expect(h.recorded.flat().map((p) => p.name)).toEqual(ran.flat());
    },
  );

  it('writes the Run record after the one authorization and before the first batch (ADR 0078)', async () => {
    const h = harness(applist);
    const order: string[] = [];
    h.authorize.mockImplementation(async () => {
      order.push('authorize');
      return { granted: true };
    });
    h.recordRun.mockImplementation(async (packages: readonly RunPackage[]) => {
      order.push(`record ${packages.map((p) => p.name).join(' ')}`);
    });
    const system = backend({ id: 'system', outdated: ['macos'], elevates: true });
    (system.update as Mock).mockImplementation(async () => {
      order.push('update');
    });
    await update(h, [system]);

    expect(order).toEqual(['authorize', 'record macos', 'update']);
  });

  it('runs only the refs it is handed per backend, by kind, from the listing it is handed (scope)', async () => {
    const h = harness(applist);
    const brew = backend({ id: 'brew', outdated: ['formula/docker', 'cask/docker'] });
    const listing = await brew.list(h.env.ctx(), { onlyOutdated: true });
    (brew.list as Mock).mockClear();
    const scope: RunScope = {
      refs: new Map([['brew', [{ kind: 'cask', name: 'docker' }]]]),
      listings: new Map([['brew', listing]]),
    };
    const { plan } = await update(h, [brew], scope);

    expect(plan.backends[0]?.refs).toEqual([{ kind: 'cask', name: 'docker' }]);
    expect((brew.update as Mock).mock.calls.map((c) => c[1][0])).toEqual([
      { kind: 'cask', name: 'docker' },
    ]);
    // The listing after the batch is the run's own, so only that one probes.
    expect(brew.list).toHaveBeenCalledTimes(1);
  });

  it('lists each backend after its batch through the lister it is handed, and hears each run as its batch ends (adapters)', async () => {
    const h = harness(applist);
    const brew = backend({ id: 'brew', outdated: ['git'] });
    const npm = backend({ id: 'npm', outdated: ['tsx'] });
    const heard: string[] = [];
    const plan = await planUpdateRun([brew, npm], { showAll: true }, {}, h.env);
    (brew.list as Mock).mockClear();
    await applyRun(plan, {
      ...h.adapters,
      listAfter: async (plugin) => {
        heard.push(`list ${plugin.manifest.id}`);
        return [];
      },
      progress: { onRun: (run) => heard.push(`run ${run.pluginId} ${run.kind}`) },
    });

    // npm's batch starts only after brew's run is heard.
    expect(heard).toEqual(['list brew', 'run brew ran', 'list npm', 'run npm ran']);
    expect(brew.list).not.toHaveBeenCalled();
  });

  it('runs no health check where the policy turns it off', async () => {
    const h = harness(applist);
    const on = backend({ id: 'brew', outdated: ['git'] });
    on.healthCheck = vi.fn(async () => {});
    const off = backend({ id: 'npm', outdated: ['tsx'] });
    off.healthCheck = vi.fn(async () => {});
    await update(h, [on]);
    await update(h, [off], { showAll: true }, { healthCheck: false });

    expect(on.healthCheck).toHaveBeenCalledTimes(1);
    expect(off.healthCheck).not.toHaveBeenCalled();
  });
});

describe('the Install run', () => {
  const applist = tempApplist();

  it('takes the full listing before at plan time, ahead of the authorization, and none on a dry run or with nothing to install', async () => {
    const h = harness(applist, 'brew:\n  formulas:\n    - git\n    - jq\n');
    const order: string[] = [];
    const brew = backend({ id: 'brew', installed: ['git'], elevates: true });
    const list = brew.list as Mock;
    const listed = list.getMockImplementation() as NonNullable<
      ReturnType<Mock['getMockImplementation']>
    >;
    list.mockImplementation(async (...args: unknown[]) => {
      order.push('list');
      return listed(...args);
    });
    h.authorize.mockImplementation(async () => {
      order.push('authorize');
      return { granted: true };
    });
    const npm = backend({ id: 'npm' });
    const plan = await planInstallRun([brew, npm], {}, {}, h.env);
    await applyRun(plan, h.adapters);

    expect(list.mock.calls[0]?.[1]).toEqual({ subtype: undefined });
    expect(plan.backends.map((b) => b.before.map((s) => s.ref.name))).toEqual([['git'], []]);
    expect(npm.list).not.toHaveBeenCalled();
    expect(order.slice(0, 2)).toEqual(['list', 'authorize']);
    expect(h.recordRun).not.toHaveBeenCalled();

    list.mockClear();
    await planInstallRun(
      [brew],
      {},
      { dryRun: true },
      harness(applist, 'brew:\n  formulas:\n    - git\n').env,
    );
    expect(list).not.toHaveBeenCalled();
  });
});
