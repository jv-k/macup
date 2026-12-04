import { describe, expect, it } from 'vitest';
import { failureForRef } from '../../../src/plugins/operations';

// #399 part 1: every failure-for-ref lookup goes through this one helper, so
// the kind-and-name match is proved here once. A formula and a cask may share
// a name (ADR 0035), and each must read only its own failure.
describe('failureForRef', () => {
  const formula = { kind: 'formula', name: 'docker' };
  const cask = { kind: 'cask', name: 'docker' };
  const failures = [
    { ref: cask, message: 'cask failed' },
    { ref: formula, message: 'formula failed' },
  ];

  it.each([
    { ref: formula, list: failures, message: 'formula failed' },
    { ref: cask, list: failures, message: 'cask failed' },
    { ref: { kind: 'formula', name: 'jq' }, list: failures, message: undefined },
    { ref: formula, list: undefined, message: undefined },
  ])('finds $message for $ref.kind/$ref.name', ({ ref, list, message }) => {
    expect(failureForRef(list, ref)?.message).toBe(message);
  });
});
