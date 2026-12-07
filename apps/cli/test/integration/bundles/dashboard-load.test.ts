// The bundles tab's read (#350): an adopted reference the catalog does not
// hold still gets a row, from its last-known set when this machine has one.
// Every file lives under a mkdtemp sandbox, and the runner has nothing
// recorded, so the read is offline.

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openAdoptedSet } from '../../../src/bundles/adopted';
import { type State, statePath, writeState } from '../../../src/bundles/state';
import { bundleRows, loadBundles, suppliedBy, supplierOrder } from '../../../src/dashboard/bundles';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { writeApplistStore } from '../../fixtures/applist-store';

let home: string;

const sandboxEnv = () => ({
  XDG_CONFIG_HOME: join(home, 'config'),
  XDG_STATE_HOME: join(home, 'state'),
  XDG_CACHE_HOME: join(home, 'cache'),
});

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'macup-bundle-load-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

describe('loadBundles', () => {
  it('lists a dangling reference from its last-known set, and one with none by its name alone', async () => {
    const env = sandboxEnv();
    await writeState(statePath(env, home), {
      version: 1,
      provenance: [],
      residue: [],
      bundles: {
        kept: {
          source: { kind: 'file', origin: 'kept' },
          resolvedAt: '2026-12-01T10:00:00Z',
          packages: [{ target: 'brew', kind: 'formula', name: 'wget' }],
          // A flat pin has no kind: `bundleRecords` writes it so, and it covers every subtype.
          pins: [{ target: 'brew', name: 'wget', version: '1.24' }],
        },
      },
    });
    const store = await writeApplistStore(home, 'bundles: [kept, lost]\n');

    const input = {
      store,
      applistPath: join(home, 'applist.yaml'),
      env,
      home,
      cwd: home,
      exec: new FixtureExecRunner({ fixtures: [], onPath: ['curl'] }),
    };
    const entries = await loadBundles(input, await openAdoptedSet(store, input));

    // The starter bundles come first, from the catalog, and the dangling ones after.
    const kept = entries.find((e) => e.name === 'kept');
    const lost = entries.find((e) => e.name === 'lost');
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

  it('lists every starter bundle with a built-in source, adopted or not (ADR 0095, #675)', async () => {
    const store = await writeApplistStore(home, 'bundles: [design]\n');
    const input = {
      store,
      applistPath: join(home, 'applist.yaml'),
      env: sandboxEnv(),
      home,
      cwd: home,
      exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
    };

    const entries = await loadBundles(input, await openAdoptedSet(store, input));

    expect(entries.map((e) => [e.name, e.source, e.adopted])).toEqual([
      ['cli-essentials', 'built-in', false],
      ['design', 'built-in', true],
      ['web-dev', 'built-in', false],
    ]);
  });

  // The CLI enforces a subtype pin over a flat one (`bundles/package.ts`, ADR 0035), and
  // the tab shows the pin the CLI enforces, on either path the tab reads.
  it.each<{ path: string; applist: string; bundles: State['bundles'] }>([
    {
      path: 'a fresh bundle',
      applist: `bundles: [web]
bundle-definitions:
  web:
    brew:
      casks: [firefox]
    pins:
      brew:
        firefox: "1"
        casks:
          firefox: "2"
`,
      bundles: {},
    },
    {
      path: 'a dangling bundle',
      applist: 'bundles: [web]\n',
      bundles: {
        web: {
          source: { kind: 'file', origin: 'web' },
          resolvedAt: '2026-12-01T10:00:00Z',
          packages: [{ target: 'brew', kind: 'cask', name: 'firefox' }],
          pins: [
            { target: 'brew', name: 'firefox', version: '1' },
            { target: 'brew', kind: 'cask', name: 'firefox', version: '2' },
          ],
        },
      },
    },
  ])('shows the casks pin over the flat pin for $path', async ({ applist, bundles }) => {
    const env = sandboxEnv();
    await writeState(statePath(env, home), { version: 1, provenance: [], residue: [], bundles });
    const store = await writeApplistStore(home, applist);

    const input = {
      store,
      applistPath: join(home, 'applist.yaml'),
      env,
      home,
      cwd: home,
      exec: new FixtureExecRunner({ fixtures: [], onPath: ['curl'] }),
    };
    const entries = await loadBundles(input, await openAdoptedSet(store, input));

    const web = bundleRows(entries, BUILTIN_PLUGINS, new Map()).find((r) => r.entry.name === 'web');
    expect(web?.packages).toMatchObject([
      { backend: 'brew', subtype: 'casks', name: 'firefox', pin: '2' },
    ]);
  });
});
