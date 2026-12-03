// The BUNDLES tab's row model (#350): each bundle's state and its n/m
// installed count from the backends' checks, and the order `f` steps through
// the suppliers of a bundle's packages. Pure, so it is proved here and the
// render suite keeps to frames (ADR 0066).

import { describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import pnpmPlugin from '../../../plugins/pnpm';
import {
  type BundleEntry,
  type BundlePackage,
  bundleRows,
  stateLabel,
  suppliedBy,
  supplierOrder,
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

const formula = (name: string, from = 'b'): BundlePackage => ({
  backend: 'brew',
  kind: 'formula',
  subtype: 'formulas',
  name,
  from,
});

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
      entry({ packages: [{ backend: 'pip', kind: 'pip', name: 'httpie', from: 'b' }] }),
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
        packages: [formula('ripgrep'), { backend: 'pnpm', kind: 'pnpm', name: 'turbo', from: 'b' }],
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
