// The BUNDLES tab's row model (#350): each bundle's state and its n/m
// installed count from the backends' checks, and the order `f` steps through
// the suppliers of a bundle's packages. Pure, so it is proved here and the
// render suite keeps to frames (ADR 0066).

import { describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import pipPlugin from '../../../plugins/pip';
import pnpmPlugin from '../../../plugins/pnpm';
import type { PackageRecord } from '../../../src/bundles/state';
import {
  type BundleEntry,
  type TabPackage,
  bundleRows,
  bundleWhere,
  stateLabel,
  suppliedBy,
  supplierOrder,
  tabPackages,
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
