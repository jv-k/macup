// The pure helpers the bundle verbs share over state.yaml (ADR 0080). Every
// package comparison goes through the identity rule the caller passes
// (ADR 0074), never through the text of the name.
import { describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import {
  type IdentityRule,
  type LastKnownSet,
  type PackageRecord,
  addProvenance,
  addResidue,
  clearResidue,
  deleteLastKnown,
  emptyState,
  hasProvenance,
  samePackage,
  setLastKnown,
  writableState,
} from '../../../src/bundles/state';
import { ErrInvalidConfig } from '../../../src/errors';

const byName: IdentityRule = (_target, name) => name;
const brewRule: IdentityRule = (target, name) =>
  target === 'brew' ? (brewPlugin.manifest.packageIdentity?.(name) ?? name) : name;

const AT = '2026-12-03T10:00:00Z';

describe('state helpers', () => {
  it('add provenance and residue once, clear residue, and set and delete a last-known set', () => {
    const set: LastKnownSet = {
      source: { kind: 'file', origin: '/bundles/base.yaml' },
      resolvedAt: AT,
      packages: [{ target: 'npm', name: 'tsx' }],
      pins: [],
    };
    const residue = {
      target: 'npm',
      name: 'tsx',
      bundle: 'base',
      reason: 'failed',
      at: AT,
    } as const;

    let state = emptyState();
    state = addProvenance(state, { target: 'npm', name: 'tsx', at: AT }, byName);
    state = addProvenance(
      state,
      { target: 'npm', name: 'tsx', at: '2026-12-04T00:00:00Z' },
      byName,
    );
    state = addResidue(state, residue, byName);
    state = addResidue(state, { ...residue, reason: 'refused' }, byName);
    state = setLastKnown(state, 'base', set);
    expect(state).toEqual({
      version: 1,
      provenance: [{ target: 'npm', name: 'tsx', at: AT }],
      residue: [{ ...residue, reason: 'refused' }],
      bundles: { base: set },
    });

    state = clearResidue(state, { target: 'npm', name: 'tsx' }, byName);
    state = deleteLastKnown(state, 'base');
    expect(state.residue).toEqual([]);
    expect(state.bundles).toEqual({});
  });

  it('finds provenance for user/tap/foo when foo is asked for under the brew identity rule', () => {
    const state = addProvenance(
      emptyState(),
      { target: 'brew', kind: 'formula', name: 'user/tap/foo', at: AT },
      brewRule,
    );
    const foo = { target: 'brew', kind: 'formula', name: 'foo' };
    expect(hasProvenance(state, foo, brewRule)).toBe(true);
    expect(hasProvenance(state, foo, byName)).toBe(false);
    expect(hasProvenance(state, { ...foo, kind: 'cask' }, brewRule)).toBe(false);
  });

  // #431: an App Store record carries the app's id. Two ids decide alone, and a
  // record with no id, such as one an older macup wrote, falls back to the name.
  it.each<[string, PackageRecord, PackageRecord, boolean]>([
    [
      'one id under two labels is one app',
      { target: 'appstore', name: 'Keynote', id: '409183694' },
      { target: 'appstore', name: 'My Keynote', id: '409183694' },
      true,
    ],
    [
      'two ids under one label are two apps',
      { target: 'appstore', name: 'Keynote', id: '409183694' },
      { target: 'appstore', name: 'Keynote', id: '1' },
      false,
    ],
    [
      'an old record with no id matches by name',
      { target: 'appstore', name: 'Keynote' },
      { target: 'appstore', name: 'Keynote', id: '409183694' },
      true,
    ],
    [
      'an old record with no id under another name is another app',
      { target: 'appstore', name: 'Keynote' },
      { target: 'appstore', name: 'My Keynote', id: '409183694' },
      false,
    ],
  ])('samePackage: %s', (_, a, b, same) => {
    expect(samePackage(a, b, byName)).toBe(same);
    expect(samePackage(b, a, byName)).toBe(same);
  });

  // ADR 0080: a writer never treats a damaged file as empty. A missing or valid
  // read yields its state, and a damaged one refuses the write, naming the file.
  it('writableState yields a missing or valid read and refuses a damaged one', () => {
    const path = '/state/state.yaml';
    const state = setLastKnown(emptyState(), 'base', {
      source: { kind: 'file', origin: '/bundles/base.yaml' },
      resolvedAt: AT,
      packages: [],
      pins: [],
    });
    const empty = emptyState();
    expect(writableState({ path, read: { status: 'missing', state: empty } })).toBe(empty);
    expect(writableState({ path, read: { status: 'valid', state } })).toBe(state);

    const damaged = { path, read: { status: 'damaged', issues: ['bad', 'worse'] } } as const;
    expect(() => writableState(damaged)).toThrow(ErrInvalidConfig);
    expect(() => writableState(damaged)).toThrow(
      'Invalid configuration at /state/state.yaml: state.yaml is damaged, so no bundle verb can write it (bad; worse). Run `macup doctor`.',
    );
  });
});
