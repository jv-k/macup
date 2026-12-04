// The Backend batch (#430, ADR 0052, ADR 0056): one backend's refs applied,
// the backend listed once more, and the run judged from that listing. Driven
// at `runBatch` over a fake plugin whose verb and listing are spies, on a
// FixtureExecRunner, so no subprocess runs. The apply loop itself (every ref
// attempted, the bounded messages, the abort) is proven at `applyRefs` in
// operations-mutate.test.ts; these cases own what the batch adds around it.

import { describe, expect, it, vi } from 'vitest';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { runBatch } from '../../../src/plugins/operations';
import type { PackageRef, PackageStatus, Plugin, PluginContext } from '../../../src/plugins/types';

const ref = (name: string): PackageRef => ({ kind: 'fake', name });

const row = (name: string, updateStatus: 'current' | 'outdated'): PackageStatus => ({
  ref: ref(name),
  installed: true,
  installedVersion: '1.0.0',
  updateStatus,
});

// A backend whose `update()` drains an outdated set, or throws what `failWith`
// names for a ref, and whose listing shows every name it was given.
function fakePlugin(
  outdated: readonly string[],
  failWith: Readonly<Record<string, string>> = {},
  extra: Partial<Plugin> = {},
): Plugin {
  const behind = new Set(outdated);
  return {
    manifest: {
      id: 'fake',
      displayName: 'Fake',
      supportedOS: ['darwin'],
      requires: [],
      configKeys: [],
      capabilities: {
        list: true,
        install: false,
        update: true,
        track: false,
        untrack: false,
        outdated: true,
      },
    },
    check: vi.fn(async () => {}),
    list: vi.fn(async () =>
      outdated.map((name) => row(name, behind.has(name) ? 'outdated' : 'current')),
    ),
    update: vi.fn(async (_ctx, refs: readonly PackageRef[]) => {
      for (const r of refs) {
        const message = failWith[r.name];
        if (message !== undefined) throw new Error(message);
        behind.delete(r.name);
      }
    }),
    ...extra,
  };
}

function ctx(): PluginContext {
  return {
    exec: new FixtureExecRunner({ fixtures: [], onPath: ['fake'] }),
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    signal: new AbortController().signal,
  };
}

describe('runBatch', () => {
  it("applies every ref, lists the backend with the verb's options and the subtype, and returns the run judged from that listing", async () => {
    const plugin = fakePlugin(['a', 'b'], { b: 'b: no bottle' });
    const before = [row('a', 'outdated'), row('b', 'outdated')];

    const wrapped: string[] = [];
    const result = await runBatch(plugin, ctx(), 'update', [ref('a'), ref('b')], {
      before,
      subtype: 'formulas',
      onListAfter: async (list) => {
        wrapped.push('verifying');
        return list();
      },
    });

    expect(wrapped).toEqual(['verifying']);
    expect(plugin.list).toHaveBeenCalledTimes(1);
    expect(plugin.list).toHaveBeenCalledWith(expect.anything(), {
      subtype: 'formulas',
      onlyOutdated: true,
    });
    const after = [row('a', 'current'), row('b', 'outdated')];
    expect(result.after).toEqual(after);
    expect(result.run).toEqual({
      kind: 'ran',
      pluginId: 'fake',
      refs: [ref('a'), ref('b')],
      before,
      after,
      failures: [{ ref: ref('b'), message: 'b: no bottle' }],
    });
  });

  it('takes the listing from an injected lister, and never lists the backend itself', async () => {
    const plugin = fakePlugin(['a']);
    const listing = [row('a', 'current')];
    const listAfter = vi.fn(async () => listing);

    const result = await runBatch(plugin, ctx(), 'update', [ref('a')], { before: [], listAfter });

    expect(listAfter).toHaveBeenCalledWith(plugin, expect.anything());
    expect(plugin.list).not.toHaveBeenCalled();
    expect(result.after).toBe(listing);
    expect(result.run).toMatchObject({ kind: 'ran', after: listing });
  });

  it("fails the backend as a whole when the listing after the batch cannot be taken, keeping the refs and each one's own failure (ADR 0052 rule 4)", async () => {
    const plugin = fakePlugin(['a', 'b'], { b: 'b: no bottle' });
    (plugin.list as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('database locked'));

    const result = await runBatch(plugin, ctx(), 'update', [ref('a'), ref('b')], { before: [] });

    expect(plugin.update).toHaveBeenCalledTimes(2);
    expect(result.after).toBeUndefined();
    expect(result.run).toEqual({
      kind: 'failed',
      pluginId: 'fake',
      refs: [ref('a'), ref('b')],
      reason: 'verifying after the batch: database locked',
      failures: [{ ref: ref('b'), message: 'b: no bottle' }],
    });
  });

  it('takes no listing under a dry run, and reports every ref it would have attempted (ADR 0056)', async () => {
    const plugin = fakePlugin(['a', 'b'], { b: 'b: no bottle' });

    const result = await runBatch(plugin, ctx(), 'update', [ref('a'), ref('b')], {
      before: [],
      dryRun: true,
    });

    expect(plugin.update).toHaveBeenCalledTimes(2);
    expect(plugin.list).not.toHaveBeenCalled();
    expect(result.run).toEqual({
      kind: 'dry-ran',
      pluginId: 'fake',
      refs: [ref('a'), ref('b')],
      failures: [{ ref: ref('b'), message: 'b: no bottle' }],
    });
  });

  it('applies and lists nothing with no refs, and the listing before stands for both ends', async () => {
    const plugin = fakePlugin(['a']);
    const before = [row('a', 'current')];

    const result = await runBatch(plugin, ctx(), 'update', [], { before });

    expect(plugin.update).not.toHaveBeenCalled();
    expect(plugin.list).not.toHaveBeenCalled();
    expect(result.run).toEqual({ kind: 'ran', pluginId: 'fake', refs: [], before, after: before });
  });

  it.each([
    [undefined, 1],
    [true, 1],
    [false, 0],
  ])('runs the health check after the batch when the flag is %s', async (healthCheck, calls) => {
    const check = vi.fn(async () => {});
    const plugin = fakePlugin(['a'], {}, { healthCheck: check });

    await runBatch(plugin, ctx(), 'update', [ref('a')], {
      before: [],
      ...(healthCheck === undefined ? {} : { healthCheck }),
    });

    expect(check).toHaveBeenCalledTimes(calls);
  });

  it('fails every ref with the reason when the elevation the verb needs was declined, and still lists after', async () => {
    const plugin = fakePlugin(['a', 'b']);
    const elevating: Plugin = { ...plugin, manifest: { ...plugin.manifest, elevates: ['update'] } };

    const result = await runBatch(elevating, ctx(), 'update', [ref('a'), ref('b')], {
      before: [],
      elevation: { granted: false, reason: 'a password is required' },
    });

    expect(plugin.update).not.toHaveBeenCalled();
    expect(plugin.list).toHaveBeenCalledTimes(1);
    expect(result.run.kind).toBe('ran');
    const failures = result.run.kind === 'ran' ? (result.run.failures ?? []) : [];
    expect(failures.map((f) => f.ref.name)).toEqual(['a', 'b']);
    expect(failures.every((f) => f.message.includes('a password is required'))).toBe(true);
  });
});
