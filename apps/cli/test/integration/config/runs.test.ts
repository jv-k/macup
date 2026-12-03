// The run record (#252, ADR 0074): one YAML file per update run under the
// state directory, the last ten kept, read back newest first by `undo --run`.

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RUNS_KEPT,
  type RunPackage,
  RunStore,
  recordUpdateRun,
  runsDir,
} from '../../../src/config/runs';

let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-runs-'));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

// A clock that ticks one second per call, so each record gets its own name.
function ticking(): () => Date {
  let t = Date.parse('2026-12-03T10:00:00.000Z');
  return () => {
    t += 1000;
    return new Date(t);
  };
}

const pkg = (name: string, version: string): RunPackage => ({
  plugin: 'npm',
  kind: 'npm',
  name,
  version,
});

describe('RunStore', () => {
  it('reads back the newest record it wrote', async () => {
    const store = new RunStore(join(workDir, 'runs'), ticking());
    await store.write([pkg('eslint', '8.0.0')]);
    await store.write([pkg('typescript', '5.3.3'), { ...pkg('mas-app', '1.0'), id: '497799835' }]);

    const latest = await store.latest();
    expect(latest?.record.packages).toEqual([
      pkg('typescript', '5.3.3'),
      { ...pkg('mas-app', '1.0'), id: '497799835' },
    ]);
    expect(latest?.record.startedAt).toBe('2026-12-03T10:00:02.000Z');
  });

  it(`keeps only the last ${RUNS_KEPT} records`, async () => {
    const dir = join(workDir, 'runs');
    const store = new RunStore(dir, ticking());
    for (let i = 0; i < RUNS_KEPT + 2; i++) await store.write([pkg('eslint', `8.0.${i}`)]);

    expect(await readdir(dir)).toHaveLength(RUNS_KEPT);
    expect((await store.latest())?.record.packages).toEqual([
      pkg('eslint', `8.0.${RUNS_KEPT + 1}`),
    ]);
  });
});

describe('runsDir', () => {
  it.each([
    [{ XDG_STATE_HOME: '/state' }, '/state/macup/runs'],
    [{}, '/home/me/.local/state/macup/runs'],
  ])('resolves %o to %s', (env, expected) => {
    expect(runsDir(env, '/home/me')).toBe(expected);
  });
});

describe('recordUpdateRun', () => {
  it('records each ref with the version the before listing gave it, and skips one with none', async () => {
    const store = new RunStore(join(workDir, 'runs'));
    await recordUpdateRun(
      async (packages) => {
        await store.write(packages);
      },
      [
        {
          pluginId: 'brew',
          refs: [
            { kind: 'formula', name: 'jq' },
            { kind: 'cask', name: 'jq' },
            { kind: 'formula', name: 'mystery' },
          ],
          before: [
            {
              ref: { kind: 'cask', name: 'jq' },
              installed: true,
              installedVersion: '2.0',
              updateStatus: 'outdated',
            },
            {
              ref: { kind: 'formula', name: 'jq' },
              installed: true,
              installedVersion: '1.7.1',
              updateStatus: 'outdated',
            },
            {
              ref: { kind: 'formula', name: 'mystery' },
              installed: true,
              updateStatus: 'outdated',
            },
          ],
        },
      ],
      false,
    );
    expect((await store.latest())?.record.packages).toEqual([
      { plugin: 'brew', kind: 'formula', name: 'jq', version: '1.7.1' },
      { plugin: 'brew', kind: 'cask', name: 'jq', version: '2.0' },
    ]);
  });

  it('records nothing under a dry run', async () => {
    const store = new RunStore(join(workDir, 'runs'));
    const record = async (packages: readonly RunPackage[]) => {
      await store.write(packages);
    };
    const ref = { kind: 'npm', name: 'eslint' };
    const before = [
      { ref, installed: true, installedVersion: '8.0.0', updateStatus: 'outdated' as const },
    ];
    await recordUpdateRun(record, [{ pluginId: 'npm', refs: [ref], before }], true);
    expect(await store.latest()).toBeNull();
  });
});
