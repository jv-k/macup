// The bundles tab's read (#350): an adopted reference the catalog does not
// hold still gets a row, from its last-known set when this machine has one.
// Every file lives under a mkdtemp sandbox, and the runner has nothing
// recorded, so the read is offline.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { statePath, writeState } from '../../../src/bundles/state';
import { loadBundles, suppliedBy, supplierOrder } from '../../../src/dashboard/bundles';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { writeApplistStore } from '../../fixtures/applist-store';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'macup-bundle-load-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe('loadBundles', () => {
  it('lists a dangling reference from its last-known set, and one with none by its name alone', async () => {
    const env = {
      XDG_CONFIG_HOME: join(home, 'config'),
      XDG_STATE_HOME: join(home, 'state'),
      XDG_CACHE_HOME: join(home, 'cache'),
    };
    await writeState(statePath(env, home), {
      version: 1,
      provenance: [],
      residue: [],
      bundles: {
        kept: {
          source: { kind: 'file', origin: 'kept' },
          resolvedAt: '2026-12-01T10:00:00Z',
          packages: [{ target: 'brew', kind: 'formula', name: 'wget' }],
          pins: [{ target: 'brew', kind: 'formula', name: 'wget', version: '1.24' }],
        },
      },
    });
    const store = await writeApplistStore(home, 'bundles: [kept, lost]\n');

    const entries = await loadBundles({
      store,
      applistPath: join(home, 'applist.yaml'),
      env,
      home,
      cwd: home,
      exec: new FixtureExecRunner({ fixtures: [], onPath: ['curl'] }),
    });

    const [kept, lost] = entries;
    expect(kept).toMatchObject({
      name: 'kept',
      source: 'file',
      adopted: true,
      packages: [{ backend: 'brew', name: 'wget', pin: '1.24', from: 'kept' }],
      problem: expect.stringContaining('no bundle named "kept"'),
    });
    // The last `f` step, the bundle itself, keeps what its last-known set supplied.
    expect(kept && suppliedBy(kept.packages, supplierOrder(kept).at(-1))).toHaveLength(1);
    expect(lost).toMatchObject({ name: 'lost', adopted: true, packages: [] });
    expect(lost?.source).toBeUndefined();
  });
});
