// #327: the hint line's rule, shared by the dashboard and the pager. Each key
// is a cap, on the cap background or between brackets where there is none.
// The line fits its width: hints drop in their fixed order, a hint never shows
// cut, and the hints that never drop sit at the right end.

import { describe, expect, it } from 'vitest';
import { type KeyHint, capText, fitHints } from '../../../src/ui/hints';

const HINTS: readonly KeyHint[] = [
  { key: 'tab', action: 'next', drop: 2 },
  { key: 'shift+tab', action: 'back', drop: 1 },
  { key: 'u', action: 'update', drop: 3 },
  { key: '?', action: 'help' },
  { key: 'q', action: 'quit' },
];

describe('capText', () => {
  it.each([
    { background: true, cap: 'q' },
    { background: false, cap: '⟨q⟩' },
  ])('draws the key with background $background as $cap', ({ background, cap }) => {
    expect(capText('q', background)).toBe(cap);
  });
});

describe('fitHints', () => {
  const keys = (hints: readonly KeyHint[]) => hints.map((h) => h.key);

  it.each([
    // Everything fits: tab next (8) shift+tab back (14) u update (8), the
    // gaps, and ? help q quit (14) at the end.
    { width: 60, background: true, start: ['tab', 'shift+tab', 'u'], fill: 12 },
    // shift+tab drops first, then tab, and the order of the rest holds.
    { width: 40, background: true, start: ['tab', 'u'], fill: 8 },
    { width: 30, background: true, start: ['u'], fill: 8 },
    // The pinned pair alone, at the right end of the line.
    { width: 20, background: true, start: [], fill: 6 },
    // Brackets take two cells a cap, so tab drops sooner.
    { width: 40, background: false, start: ['u'], fill: 12 },
  ])(
    'keeps $start at $width cells (background $background)',
    ({ width, background, start, fill }) => {
      const fitted = fitHints(HINTS, width, background);
      expect(keys(fitted.start)).toEqual(start);
      expect(keys(fitted.end)).toEqual(['?', 'q']);
      expect(fitted.fill).toBe(fill);
    },
  );
});
