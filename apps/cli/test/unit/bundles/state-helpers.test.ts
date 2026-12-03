// The pure helpers the bundle verbs share over state.yaml (ADR 0080). Every
// package comparison goes through the identity rule the caller passes
// (ADR 0074), never through the text of the name.
import { describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import {
  type IdentityRule,
  type LastKnownSet,
  addProvenance,
  addResidue,
  clearResidue,
  deleteLastKnown,
  emptyState,
  hasProvenance,
  setLastKnown,
} from '../../../src/bundles/state';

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
});
