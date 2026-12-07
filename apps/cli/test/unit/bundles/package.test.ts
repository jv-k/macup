// #431: a bundle package is translated in one module. One table at its
// interface: each row is one package as a bundle file spells it, with the
// bundle pins around it, and checks the row a fresh bundle and a dangling one
// build, the record, the ref, the applist key and the listed match. The fake
// subtyped plugin shares brew's keys under another id, so a row that passes
// for it proves the module holds no brew literal.

import { describe, expect, it } from 'vitest';
import appstore from '../../../plugins/appstore';
import brew from '../../../plugins/brew';
import npm from '../../../plugins/npm';
import {
  bundlePackages,
  bundleRecords,
  keyFor,
  listedRow,
  recordFor,
  refFor,
  removalVerdict,
} from '../../../src/bundles/package';
import type { FlatPackage, FlatPin } from '../../../src/bundles/resolve';
import type { PackageRecord } from '../../../src/bundles/state';
import type { MutateFailure } from '../../../src/errors';
import type { BatchResult } from '../../../src/plugins/operations';
import type { PackageRef, PackageStatus, Plugin } from '../../../src/plugins/types';
import { fakeSubtypedPlugin } from '../../fixtures/fake-plugin';

const BUILT_INS: readonly Plugin[] = [brew, appstore, npm];

const listed = (kind: string, name: string, id?: string): PackageStatus => ({
  ref: id === undefined ? { kind, name } : { kind, name, id },
  installed: true,
  updateStatus: 'current',
});

interface Case {
  readonly plugins: readonly Plugin[];
  readonly pkg: FlatPackage;
  readonly pins: readonly FlatPin[];
  readonly target: string;
  readonly ref: PackageRef;
  readonly record: PackageRecord;
  readonly pin?: string;
  readonly listing: readonly PackageStatus[];
  /** The index of the listing row that is this package, or undefined for none. */
  readonly match?: number;
}

const CASES: Record<string, Case> = {
  'a formula takes a flat pin, and a cask of the same name is not it': {
    plugins: BUILT_INS,
    pkg: { key: 'brew.formulas', name: 'git', from: 'base' },
    pins: [{ target: 'brew', name: 'git', version: '2.40', from: 'base' }],
    target: 'brew',
    ref: { kind: 'formula', subtype: 'formulas', name: 'git' },
    record: { target: 'brew', kind: 'formula', name: 'git' },
    pin: '2.40',
    listing: [listed('cask', 'git'), listed('formula', 'git')],
    match: 1,
  },
  'a cask pin beats a flat pin on a cask': {
    plugins: BUILT_INS,
    pkg: { key: 'brew.casks', name: 'iterm2', from: 'dev' },
    pins: [
      { target: 'brew', name: 'iterm2', version: '3.4', from: 'base' },
      { target: 'brew', subtype: 'casks', name: 'iterm2', version: '3.5', from: 'dev' },
    ],
    target: 'brew',
    ref: { kind: 'cask', subtype: 'casks', name: 'iterm2' },
    record: { target: 'brew', kind: 'cask', name: 'iterm2' },
    pin: '3.5',
    listing: [listed('cask', 'iterm2')],
    match: 0,
  },
  'a tapped name matches its pin and its listing by identity, and a cask pin does not cover a formula':
    {
      plugins: BUILT_INS,
      pkg: { key: 'brew.formulas', name: 'user/tap/foo', from: 'base' },
      pins: [
        { target: 'brew', subtype: 'casks', name: 'foo', version: '9.0', from: 'base' },
        { target: 'brew', name: 'foo', version: '1.0', from: 'base' },
      ],
      target: 'brew',
      ref: { kind: 'formula', subtype: 'formulas', name: 'user/tap/foo' },
      record: { target: 'brew', kind: 'formula', name: 'user/tap/foo' },
      pin: '1.0',
      listing: [listed('formula', 'foo')],
      match: 0,
    },
  'an App Store app keeps its label as the name and its id in the record, and matches its listing by id':
    {
      plugins: BUILT_INS,
      pkg: { key: 'appstore', id: '497799835', name: 'Xcode', from: 'base' },
      pins: [],
      target: 'appstore',
      ref: { kind: 'appstore', name: 'Xcode', id: '497799835' },
      record: { target: 'appstore', name: 'Xcode', id: '497799835' },
      listing: [listed('appstore', 'Xcode-beta', '1'), listed('appstore', 'Xcode 16', '497799835')],
      match: 1,
    },
  // #475: the receipt fallback lists an app with no id, so it matches by name.
  'an App Store app with an id matches a fallback row of the same name, which has no id': {
    plugins: BUILT_INS,
    pkg: { key: 'appstore', id: '1', name: 'Boop', from: 'base' },
    pins: [],
    target: 'appstore',
    ref: { kind: 'appstore', name: 'Boop', id: '1' },
    record: { target: 'appstore', name: 'Boop', id: '1' },
    listing: [listed('appstore', 'Velja'), listed('appstore', 'Boop')],
    match: 1,
  },
  'an npm package has no kind in its record, and another name is not it': {
    plugins: BUILT_INS,
    pkg: { key: 'npm', name: 'tsx', from: 'dev' },
    pins: [{ target: 'npm', name: 'tsx', version: '4.0', from: 'dev' }],
    target: 'npm',
    ref: { kind: 'npm', name: 'tsx' },
    record: { target: 'npm', name: 'tsx' },
    pin: '4.0',
    listing: [listed('npm', 'tsc')],
  },
  'a subtyped plugin other than brew gets its id, kinds and subtype pin from its table': {
    plugins: [fakeSubtypedPlugin()],
    pkg: { key: 'brew.casks', name: 'zed', from: 'base' },
    pins: [
      { target: 'fake', subtype: 'casks', name: 'zed', version: '2.0', from: 'base' },
      { target: 'fake', name: 'zed', version: '1.0', from: 'base' },
    ],
    target: 'fake',
    ref: { kind: 'cask', subtype: 'casks', name: 'zed' },
    record: { target: 'fake', kind: 'cask', name: 'zed' },
    pin: '2.0',
    listing: [listed('formula', 'zed'), listed('cask', 'zed')],
    match: 1,
  },
};

describe('bundle package', () => {
  it.each(Object.entries(CASES))('%s', (_, c) => {
    const flat = { packages: [c.pkg], pins: c.pins };
    const plugin = c.plugins.find((p) => p.manifest.id === c.target) as Plugin;
    const pin = c.pin === undefined ? {} : { pin: c.pin };

    expect(bundlePackages(c.plugins, { flat })).toEqual([
      { target: c.target, ref: c.ref, record: c.record, ...pin, from: c.pkg.from },
    ]);
    // A dangling bundle's last-known set builds the same row, its pin included.
    const lastKnown = bundleRecords(c.plugins, flat);
    expect(bundlePackages(c.plugins, { lastKnown, from: 'gone' })).toEqual([
      { target: c.target, ref: c.ref, record: c.record, ...pin, from: 'gone' },
    ]);
    expect(refFor(c.plugins, c.record)).toEqual(c.ref);
    expect(recordFor(plugin, c.ref)).toEqual(c.record);
    expect(keyFor(c.plugins, c.record)).toBe(c.pkg.key);
    expect(listedRow(c.listing, plugin, c.ref)).toBe(
      c.match === undefined ? undefined : c.listing[c.match],
    );
  });
});

// #473: a kind-less record, which only an old or hand-edited `state.yaml`
// holds, takes its target's first subtype, so a brew one is a formula and
// matches brew's listing. A target with no subtypes keeps its id as the kind,
// as the npm row of the table above shows.
describe('a kind-less record', () => {
  it('of brew is a formula, and matches the listed formula rather than the cask', () => {
    const listing = [listed('cask', 'git'), listed('formula', 'git')];

    const ref = refFor(BUILT_INS, { target: 'brew', name: 'git' });
    expect(ref).toEqual({ kind: 'formula', subtype: 'formulas', name: 'git' });
    expect(listedRow(listing, brew, ref)).toBe(listing[1]);
  });
});

// #572: the one verdict the bundle back-out and the Dashboard's Uninstall
// share. A tapped brew formula is listed by its short name, so a ref still
// listed is found by package identity, not by its spelling.
describe('removalVerdict', () => {
  const ref: PackageRef = { kind: 'formula', name: 'user/tap/foo' };
  const stays = [listed('formula', 'foo')];
  const fail = (message: string, refused?: true): MutateFailure[] => [
    { ref, message, ...(refused === undefined ? {} : { refused }) },
  ];
  const ran = (after: readonly PackageStatus[]): BatchResult['run'] => ({
    kind: 'ran',
    pluginId: 'brew',
    refs: [ref],
    before: stays,
    after,
  });
  const failed: BatchResult['run'] = {
    kind: 'failed',
    pluginId: 'brew',
    refs: [ref],
    reason: 'verifying after the batch: boom',
  };
  const cases: Record<
    string,
    { batch: Pick<BatchResult, 'run' | 'failures'>; verdict: ReturnType<typeof removalVerdict> }
  > = {
    'a failed batch gives the backend message': {
      batch: { run: failed, failures: fail('locked') },
      verdict: { outcome: 'failed', detail: 'locked' },
    },
    "a failed batch with no message gives the run's reason": {
      batch: { run: failed, failures: [] },
      verdict: { outcome: 'failed', detail: 'verifying after the batch: boom' },
    },
    'a ref still listed that the backend refused is refused': {
      batch: { run: ran(stays), failures: fail('required by bar', true) },
      verdict: { outcome: 'refused', detail: 'required by bar' },
    },
    'a ref still listed with a message failed with it': {
      batch: { run: ran(stays), failures: fail('permission denied') },
      verdict: { outcome: 'failed', detail: 'permission denied' },
    },
    'a ref still listed with no message failed as still installed': {
      batch: { run: ran(stays), failures: [] },
      verdict: { outcome: 'failed', detail: 'still installed' },
    },
    'a ref gone from the listing is removed, even with a message': {
      batch: { run: ran([]), failures: fail('warning: leftover files') },
      verdict: { outcome: 'removed' },
    },
  };

  it.each(Object.entries(cases))('%s', (_, c) => {
    expect(removalVerdict(brew, ref, c.batch)).toEqual(c.verdict);
  });
});
