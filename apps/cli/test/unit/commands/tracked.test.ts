// How a verb opens the tracked view and keeps the view's exit code (#454):
// the one fallback for a host that built no opener, and the one exit rule
// (ADR 0080) that init and diff share.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AdoptingStore, TrackedUse } from '../../../src/bundles/tracked-store';
import { keepExitCode, viewOver } from '../../../src/commands/tracked';
import type { PolicyStore } from '../../../src/plugins/operations';

const literal = { name: 'literal' } as unknown as AdoptingStore;
const view = { name: 'view' } as unknown as PolicyStore;

describe('viewOver', () => {
  it('opens the view over the literal store through the host opener, for the use asked', async () => {
    const opened: [AdoptingStore, TrackedUse][] = [];
    const trackedView = async (store: AdoptingStore, use: TrackedUse) => {
      opened.push([store, use]);
      return view;
    };
    expect(await viewOver({ trackedView }, literal, 'act')).toBe(view);
    expect(opened).toEqual([[literal, 'act']]);
  });

  it('returns the literal store itself when the host built no opener', async () => {
    expect(await viewOver({}, literal, 'read')).toBe(literal);
  });
});

describe('keepExitCode', () => {
  let saved: typeof process.exitCode;
  beforeEach(() => {
    saved = process.exitCode;
  });
  afterEach(() => {
    process.exitCode = saved;
  });

  it.each([
    { set: 1, code: 0, exit: 1 },
    { set: undefined, code: 0, exit: 0 },
    { set: 0, code: 1, exit: 1 },
  ])(
    'keeps the larger of the code and the one already set (set: $set, code: $code)',
    ({ set, code, exit }) => {
      process.exitCode = set;
      keepExitCode(code);
      expect(process.exitCode).toBe(exit);
    },
  );
});
