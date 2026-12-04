// #399 part 5: the pager and the dashboard read one movement map. A surface's
// own keys come in as extras and reach only that surface, so the pager's
// `space` never scrolls the dashboard, and an inherited name is no key.

import { describe, expect, it } from 'vitest';
import { type ScrollMove, scrollMove } from '../../../src/ui/scroll-keys';

const PAGER_EXTRAS: ReadonlyMap<string, ScrollMove> = new Map([['space', 'page-down']]);

describe('scrollMove', () => {
  it.each([
    { name: 'j', shift: false, extras: undefined, move: 'row-down' },
    { name: 'g', shift: true, extras: undefined, move: 'end' },
    { name: 'space', shift: false, extras: PAGER_EXTRAS, move: 'page-down' },
    { name: 'space', shift: false, extras: undefined, move: undefined },
    { name: 'toString', shift: false, extras: PAGER_EXTRAS, move: undefined },
  ])('reads $name (shift $shift) as $move', ({ name, shift, extras, move }) => {
    expect(scrollMove({ name, shift }, extras)).toBe(move);
  });
});
