// The BUNDLES tab's row model (#350): each bundle's state and its n/m
// installed count from the backends' checks, and the tab's cursors. Pure, so
// it is proved here and the render suite keeps to frames (ADR 0066).

import { describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import pipPlugin from '../../../plugins/pip';
import pnpmPlugin from '../../../plugins/pnpm';
import type { PackageRecord } from '../../../src/bundles/state';
import {
  type BundleEntry,
  type Cursor,
  type CursorStep,
  type TabPackage,
  bundleNote,
  bundleRows,
  bundleWhere,
  stateLabel,
  stepCursor,
  tabPackages,
  tabView,
} from '../../../src/dashboard/bundles';
import { type BackendCheck, CHECKING } from '../../../src/dashboard/checks';
import type { PackageStatus } from '../../../src/plugins/types';

const PLUGINS = [brewPlugin, npmPlugin, pnpmPlugin];

const status = (kind: string, name: string, extra: Partial<PackageStatus> = {}): PackageStatus => ({
  ref: { kind, name },
  installed: true,
  installedVersion: '1.0.0',
  updateStatus: 'current',
  ...extra,
});

const CHECKS = new Map<string, BackendCheck>([
  [
    'brew',
    {
      state: 'loaded',
      statuses: [
        status('formula', 'git', { updateStatus: 'outdated', latestVersion: '2.0.0' }),
        status('formula', 'ripgrep'),
      ],
    },
  ],
  ['npm', { state: 'loaded', statuses: [status('npm', 'typescript')] }],
  ['pnpm', CHECKING],
]);

// One package as the tab reads it, built through the Bundle package module
// from a Last-known record, as a dangling bundle's would be. pip builds here
// but is not in PLUGINS, so its row is a target with no backend on this machine.
const tabPackage = (record: PackageRecord): TabPackage => {
  const [pkg] = tabPackages([...PLUGINS, pipPlugin], {
    lastKnown: { packages: [record], pins: [] },
  });
  if (pkg === undefined) throw new Error(`no row for ${record.target}:${record.name}`);
  return pkg;
};

const formula = (name: string): TabPackage => tabPackage({ target: 'brew', kind: 'formula', name });

const entry = (over: Partial<BundleEntry>): BundleEntry => ({
  key: 'b',
  name: 'b',
  ref: 'b',
  source: 'file',
  where: '~/.config/macup/bundles/b.yaml',
  adopted: true,
  packages: [],
  surplus: [],
  ...over,
});

describe('bundleRows', () => {
  it.each([
    [
      'realized',
      entry({ packages: [formula('git'), formula('ripgrep')] }),
      'Fully realized',
      2,
      2,
      1,
    ],
    ['partial', entry({ packages: [formula('git'), formula('jq')] }), '1/2 installed', 1, 2, 1],
    [
      // A target with no backend on this machine counts as not installed.
      'partial',
      entry({ packages: [tabPackage({ target: 'pip', name: 'httpie' })] }),
      '0/1 installed',
      0,
      1,
      0,
    ],
    ['not-adopted', entry({ adopted: false, packages: [formula('git')] }), 'Not adopted', 1, 1, 1],
    [
      'shadowed',
      entry({ adopted: false, shadowedBy: 'inline in ~/applist.yaml' }),
      'Shadowed',
      0,
      0,
      0,
    ],
    [
      // An adopted definition a nearer bare name shadows reads by its adopted
      // state (ADR 0062, #400): the strip names the shadow instead.
      'realized',
      entry({ packages: [formula('ripgrep')], shadowedBy: 'inline in ~/applist.yaml' }),
      'Fully realized',
      1,
      1,
      0,
    ],
    [
      'moved',
      entry({
        packages: [formula('ripgrep'), formula('jq')],
        moved: { added: ['jq'], dropped: ['wget', 'fd'] },
      }),
      'Moved +1 −2',
      1,
      2,
      0,
    ],
    [
      'checking',
      entry({
        packages: [formula('ripgrep'), tabPackage({ target: 'pnpm', name: 'turbo' })],
      }),
      'Checking',
      1,
      2,
      0,
    ],
    ['unresolved', entry({ problem: 'no bundle named "b"' }), 'Does not resolve', 0, 0, 0],
  ])('says %s', (state, given, label, installed, total, outdated) => {
    const [row] = bundleRows([given], PLUGINS, CHECKS);

    expect(
      row && [row.state, stateLabel(row), row.installed, row.packages.length, row.outdated],
    ).toEqual([state, label, installed, total, outdated]);
  });
});

describe('bundleWhere', () => {
  // Catches a card that drops where a bundle lives, or that hides which
  // definition an adopted bundle's bare name reaches (ADR 0062, #400).
  it.each([
    ['a definition', entry({}), '~/.config/macup/bundles/b.yaml'],
    [
      // The note names the winner of a shadowed definition nothing adopts.
      'a shadowed definition nothing adopts',
      entry({ adopted: false, shadowedBy: 'inline in ~/applist.yaml' }),
      '~/.config/macup/bundles/b.yaml',
    ],
    [
      'an adopted definition a nearer bare name shadows',
      entry({ shadowedBy: 'inline in ~/applist.yaml' }),
      '~/.config/macup/bundles/b.yaml, its bare name reaches the nearer definition: inline in ~/applist.yaml',
    ],
  ])('places %s', (_, given, where) => {
    expect(bundleWhere(given)).toBe(where);
  });
});

describe('bundleNote', () => {
  // Catches a card that loses why a bundle is in its state: the problem of
  // one that does not resolve, the shadow over one, or a moved bundle's
  // changes. A bundle its counts explain has no note.
  it.each([
    ['unresolved', entry({ problem: 'no bundle named "b"' }), 'no bundle named "b"', 'bad'],
    [
      'shadowed',
      entry({ adopted: false, shadowedBy: 'inline in ~/applist.yaml' }),
      'Shadowed by the nearer definition: inline in ~/applist.yaml',
      'muted',
    ],
    [
      'moved',
      entry({
        packages: [formula('ripgrep')],
        moved: { added: ['ripgrep'], dropped: ['fd'] },
        surplus: ['fd'],
      }),
      'Moved since it was last installed: adds ripgrep, drops fd, surplus fd',
      'accent',
    ],
    ['realized', entry({ packages: [formula('ripgrep')] }), undefined, undefined],
  ])('notes a bundle %s', (state, given, text, role) => {
    const [row] = bundleRows([given], PLUGINS, CHECKS);

    expect(row?.state).toBe(state);
    const note = row && bundleNote(row);
    expect(note && [note.text, note.role]).toEqual(text && [text, role]);
  });
});

// Two bundles: stack, with three packages, and an empty one.
const STACK = entry({
  key: 'stack',
  name: 'stack',
  packages: [formula('git'), formula('jq'), formula('ripgrep')],
});
const ENTRIES = [entry({}), STACK];
const at = (cursor: Partial<Cursor>): Cursor => ({ at: 0, packageAt: 0, ...cursor });
const view = (cursor: Cursor) => tabView(ENTRIES, cursor, PLUGINS, CHECKS);
const shown = (cursor: Cursor) => {
  const v = view(cursor);
  return [v.at, v.open?.entry.key, v.packages.map((p) => p.name), v.packageAt];
};

describe('tabView', () => {
  it.each([
    ['the table holds a cursor past its rows on the last', at({ at: 9 }), [1, undefined, [], 0]],
    [
      'an open bundle holds a cursor past its packages on the last',
      at({ at: 1, opened: 'stack', packageAt: 5 }),
      [1, 'stack', ['git', 'jq', 'ripgrep'], 2],
    ],
    // A read again that drops the open bundle shows the table.
    ['a bundle no longer read is not open', at({ opened: 'gone' }), [0, undefined, [], 0]],
  ])('%s', (_case, cursor, expected) => {
    expect(shown(cursor)).toEqual(expected);
  });

  // Catches a typed filter (#558) that leaves the bundle table whole, or
  // matches only in the case it was typed.
  it('keeps the bundles whose name holds the filter, ignoring case', () => {
    const rows = tabView(ENTRIES, at({}), PLUGINS, CHECKS, 'STA').rows;
    expect(rows.map((r) => r.entry.name)).toEqual(['stack']);
  });
});

describe('stepCursor', () => {
  // Catches a step applied to the wrong list, and an open that forgets where
  // the table's cursor was.
  it.each<[string, Cursor, CursorStep, Cursor]>([
    [
      'a move on the table moves its cursor',
      at({}),
      { kind: 'move', move: 'row-down' },
      at({ at: 1 }),
    ],
    [
      'a move in a bundle moves through its packages',
      at({ at: 1, opened: 'stack' }),
      { kind: 'move', move: 'end' },
      at({ at: 1, opened: 'stack', packageAt: 2 }),
    ],
    [
      'open opens the bundle at the cursor',
      at({ at: 1 }),
      { kind: 'open' },
      at({ at: 1, opened: 'stack' }),
    ],
    [
      'back goes back to the bundle the table had',
      at({ at: 1, opened: 'stack', packageAt: 2 }),
      { kind: 'back' },
      at({ at: 1 }),
    ],
  ])('%s', (_case, cursor, step, expected) => {
    expect(stepCursor(cursor, view(cursor), step, 10)).toEqual(expected);
  });

  // Catches an open on an empty table that opens nothing yet leaves the
  // cursor pointing at a bundle key of undefined.
  it('opens nothing on a table with no bundles', () => {
    const cursor = at({});
    const empty = tabView([], cursor, PLUGINS, CHECKS);
    expect(stepCursor(cursor, empty, { kind: 'open' }, 10)).toEqual(cursor);
  });
});
