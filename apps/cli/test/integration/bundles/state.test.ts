// ADR 0080: state.yaml is a versioned record list. A damaged file is never
// read as empty, and the bundle verbs write it under a lock.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type State,
  emptyState,
  readState,
  residueStillInstalled,
  statePath,
  takeStateLock,
  writeState,
} from '../../../src/bundles/state';
import { ErrInvalidConfig, ErrStateLocked } from '../../../src/errors';

let home: string;
let path: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'macup-state-'));
  path = statePath({ XDG_STATE_HOME: join(home, 'state') }, home);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const STATE: State = {
  version: 1,
  provenance: [
    { target: 'brew', kind: 'cask', name: 'iterm2', at: '2026-12-03T10:00:00Z' },
    { target: 'npm', name: 'typescript', at: '2026-12-03T10:00:00Z' },
  ],
  residue: [
    {
      target: 'appstore',
      name: 'Xcode',
      bundle: 'jv-k/bundles/base',
      reason: 'declined-elevation',
      at: '2026-12-03T11:00:00Z',
    },
  ],
  bundles: {
    'jv-k/bundles/base': {
      source: { kind: 'cache', origin: 'jv-k/bundles/base' },
      resolvedAt: '2026-12-03T10:00:00Z',
      packages: [{ target: 'brew', kind: 'formula', name: 'ripgrep' }],
      pins: [{ target: 'brew', name: 'node', version: '22' }],
    },
  },
};

describe('state.yaml', () => {
  it('writes state.yaml in the state directory and reads all three lists back', async () => {
    expect(path).toBe(join(home, 'state', 'macup', 'state.yaml'));
    await writeState(path, STATE);
    expect(await readState(path)).toEqual({ status: 'valid', state: STATE });
  });

  it.each([
    ['does not parse', 'version: 1\nprovenance: [\n', /./],
    [
      'fails the schema',
      'version: 1\nresidue:\n  - {target: brew, name: x, reason: lost}\n',
      /residue\[0\]/,
    ],
    ['declares a newer version', 'version: 2\n', /version 2 is newer/],
  ])('reads a file that %s as damaged, never as empty', async (_label, text, issue) => {
    await mkdir(join(home, 'state', 'macup'), { recursive: true });
    await writeFile(path, text, 'utf8');
    const read = await readState(path);
    expect(read.status).toBe('damaged');
    expect(read).not.toHaveProperty('state');
    expect(read.status === 'damaged' && read.issues.join('\n')).toMatch(issue);
  });

  it('reads a missing file as empty', async () => {
    expect(await readState(path)).toEqual({ status: 'missing', state: emptyState() });
  });

  it('refuses to write a state that fails the schema, and leaves the file alone', async () => {
    await writeState(path, STATE);
    const bad = { ...STATE, provenance: [{ target: 'npm', at: 'now' }] } as unknown as State;
    const refused = await writeState(path, bad).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ErrInvalidConfig);
    expect((refused as ErrInvalidConfig).exitCode).toBe(1);
    expect(await readState(path)).toEqual({ status: 'valid', state: STATE });
  });

  it('holds the lock against a live process and takes over a dead one', async () => {
    const alive = new Set([100]);
    const isAlive = (pid: number) => alive.has(pid);

    const first = await takeStateLock(path, { pid: 100, isAlive });
    expect(await readFile(`${path}.lock`, 'utf8')).toBe('100');

    const refused = await takeStateLock(path, { pid: 200, isAlive }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ErrStateLocked);
    expect((refused as ErrStateLocked).exitCode).toBe(1);
    expect((refused as ErrStateLocked).message).toMatch(/another macup run holds the state lock/i);

    alive.delete(100);
    const second = await takeStateLock(path, { pid: 200, isAlive });
    expect(await readFile(`${path}.lock`, 'utf8')).toBe('200');

    await first.release();
    expect(await readFile(`${path}.lock`, 'utf8')).toBe('200');
    await second.release();
    await expect(takeStateLock(path, { pid: 300, isAlive })).resolves.toBeDefined();
  });

  it('hides residue whose package is gone from the reader view, and leaves the file unchanged', async () => {
    const gone = {
      target: 'npm',
      name: 'left-pad',
      bundle: 'jv-k/bundles/base',
      reason: 'failed',
      at: '2026-12-03T11:00:00Z',
    } as const;
    await writeState(path, { ...STATE, residue: [...STATE.residue, gone] });
    const before = await readFile(path, 'utf8');
    const read = await readState(path);
    if (read.status !== 'valid') throw new Error(read.status);

    const view = residueStillInstalled(
      read.state,
      [{ target: 'appstore', name: 'Xcode' }],
      (_t, n) => n,
    );
    expect(view.residue).toEqual(STATE.residue);
    expect(await readFile(path, 'utf8')).toBe(before);
  });
});
