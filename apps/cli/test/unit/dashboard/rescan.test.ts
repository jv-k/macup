// The Refresh menu's entries and the rescan window's keys (#677) as plain
// data, below the render the Bun suite draws (ADR 0066). The rows and the
// accept or reject toggle are the wizard's Scan step, tested in wizard.test.ts.

import { describe, expect, it } from 'vitest';
import {
  type Rescan,
  type RescanOutcome,
  landRescan,
  newRescan,
  refreshEntries,
  rescanKey,
} from '../../../src/dashboard/rescan';
import type { DetectedGroup } from '../../../src/plugins/detect';

const group = (pluginId: string, key: DetectedGroup['key'], names: string[]): DetectedGroup => ({
  pluginId,
  displayName: pluginId,
  key,
  names,
});

const BREW = group('brew', 'brew.formulas', ['jq']);
const NPM = group('npm', 'npm', ['eslint']);

/** A rescan of brew, npm and pnpm with each outcome in `landed` landed. */
const rescanOf = (landed: Readonly<Record<string, RescanOutcome>>): Rescan =>
  Object.entries(landed).reduce(
    (r, [id, outcome]) => landRescan(r, id, outcome),
    newRescan(['brew', 'npm', 'pnpm']),
  );

const ALL_FOUND = {
  brew: { kind: 'found', groups: [BREW] },
  npm: { kind: 'found', groups: [NPM] },
  pnpm: { kind: 'failed', reason: 'pnpm ls exited 1' },
} as const;

describe('rescanKey', () => {
  // Catches an enter that closes before every scan lands, one that tracks a
  // rejected list, one that writes when nothing was accepted, and an esc
  // that writes.
  it.each([
    ['enter while npm still scans keeps it open', { brew: ALL_FOUND.brew }, [], 'return', true, []],
    ['enter tracks the lists not rejected', ALL_FOUND, ['down', 'space'], 'return', false, [BREW]],
    [
      'enter with nothing new closes and tracks nothing',
      {
        brew: { kind: 'found', groups: [] },
        npm: { kind: 'found', groups: [] },
        pnpm: ALL_FOUND.pnpm,
      },
      [],
      'return',
      false,
      [],
    ],
    ['esc closes and tracks nothing', ALL_FOUND, [], 'escape', false, []],
  ] as const)('%s', (_, landed, before, last, open, tracks) => {
    let r = rescanOf(landed as Readonly<Record<string, RescanOutcome>>);
    for (const name of before) r = rescanKey(r, { name }, 5).rescan ?? r;
    const result = rescanKey(r, { name: last }, 5);
    expect(result.rescan !== undefined).toBe(open);
    expect(result.track ?? []).toEqual(tracks);
  });
});

describe('landRescan', () => {
  // Catches a plugin that cannot run here left on the list as a spinner, and
  // a cursor left past the last row.
  it('drops a plugin that cannot run here, and keeps the cursor on a row', () => {
    let r = newRescan(['brew', 'npm']);
    r = rescanKey(r, { name: 'down' }, 5).rescan ?? r;
    r = landRescan(r, 'npm', { kind: 'unavailable' });
    expect([...r.scans.keys()]).toEqual(['brew']);
    expect(r.cursor).toBe(0);
  });
});

describe('refreshEntries', () => {
  // Catches an entry that stays live while a verb or a check runs.
  it.each([
    [false, undefined],
    [true, true],
  ])('busy %s: faint %s', (busy, faint) => {
    expect(refreshEntries(busy).map((e) => [e.label, e.faint])).toEqual([
      ['Check for updates', faint],
      ['Rescan for new packages', faint],
    ]);
  });
});
