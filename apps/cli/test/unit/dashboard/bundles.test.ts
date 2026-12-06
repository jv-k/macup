// The BUNDLES tab's row model (#350): each bundle's state and its n/m
// installed count from the backends' checks, the order `f` steps through
// the suppliers of a bundle's packages, and the tab's cursors. Pure, so it is proved here and the
// render suite keeps to frames (ADR 0066).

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
  bundleRows,
  bundleWhere,
  stateLabel,
  stepCursor,
  suppliedBy,
  supplierOrder,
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
const tabPackage = (record: PackageRecord, from = 'b'): TabPackage => {
  const [pkg] = tabPackages([...PLUGINS, pipPlugin], {
    lastKnown: { packages: [record], pins: [] },
    from,
  });
  if (pkg === undefined) throw new Error(`no row for ${record.target}:${record.name}`);
  return pkg;
};

const formula = (name: string, from = 'b'): TabPackage =>
  tabPackage({ target: 'brew', kind: 'formula', name }, from);

const entry = (over: Partial<BundleEntry>): BundleEntry => ({
  key: 'b',
  name: 'b',
  ref: 'b',
  source: 'file',
  where: '~/.config/macup/bundles/b.yaml',
  extends: [],
  parents: [],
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
  it.each([
    ['a definition with no parents', entry({}), '~/.config/macup/bundles/b.yaml'],
    [
      'a definition that extends others',
      entry({ parents: ['base', 'cli'] }),
      '~/.config/macup/bundles/b.yaml, resolves through base → cli → b',
    ],
    [
      // The state column says Shadowed, and the strip's note names the winner.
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

describe('supplierOrder', () => {
  it('steps from every package through each parent in resolve order to the bundle itself', () => {
    // A diamond: stack extends cli and web, and both extend base.
    const stack = entry({
      name: 'stack',
      parents: ['base', 'cli', 'web'],
      packages: [formula('git', 'base'), formula('jq', 'cli'), formula('ripgrep', 'stack')],
    });
    const [row] = bundleRows([stack], PLUGINS, CHECKS);
    const order = supplierOrder(stack);

    expect(order).toEqual([undefined, 'base', 'cli', 'web', 'stack']);
    expect(order.map((s) => suppliedBy(row?.packages ?? [], s).map((p) => p.name))).toEqual([
      ['git', 'jq', 'ripgrep'],
      ['git'],
      ['jq'],
      [],
      ['ripgrep'],
    ]);
  });
});

// Two bundles: a diamond's top, stack, whose packages come from base, cli and
// itself, and a lone one.
const STACK = entry({
  key: 'stack',
  name: 'stack',
  parents: ['base', 'cli'],
  packages: [formula('git', 'base'), formula('jq', 'cli'), formula('ripgrep', 'stack')],
});
const ENTRIES = [entry({}), STACK];
const at = (cursor: Partial<Cursor>): Cursor => ({ at: 0, packageAt: 0, supplier: 0, ...cursor });
const view = (cursor: Cursor) => tabView(ENTRIES, cursor, PLUGINS, CHECKS);
const shown = (cursor: Cursor) => {
  const v = view(cursor);
  return [v.at, v.open?.entry.key, v.supplier, v.packages.map((p) => p.name), v.packageAt];
};

describe('tabView', () => {
  it.each([
    [
      'the table holds a cursor past its rows on the last',
      at({ at: 9 }),
      [1, undefined, undefined, [], 0],
    ],
    [
      'an open bundle keeps the packages its supplier gave, the cursor on the last',
      at({ at: 1, opened: 'stack', supplier: 2, packageAt: 5 }),
      [1, 'stack', 'cli', ['jq'], 0],
    ],
    [
      'the supplier wraps past the bundle itself to every package',
      at({ at: 1, opened: 'stack', supplier: 5 }),
      [1, 'stack', 'base', ['git'], 0],
    ],
    // A read again that drops the open bundle shows the table.
    [
      'a bundle no longer read is not open',
      at({ opened: 'gone' }),
      [0, undefined, undefined, [], 0],
    ],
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
  // Catches a step applied to the wrong list, an open that forgets where the
  // table's cursor was, and a supplier step that keeps a stale package cursor.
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
      at({ at: 1, opened: 'stack', packageAt: 2, supplier: 1 }),
      { kind: 'back' },
      at({ at: 1 }),
    ],
    [
      'supplier steps to the next and starts its packages from the top',
      at({ at: 1, opened: 'stack', packageAt: 2, supplier: 1 }),
      { kind: 'supplier' },
      at({ at: 1, opened: 'stack', supplier: 2 }),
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
