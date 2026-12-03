// The dashboard's window helper (#330): which rows of a long list are in view,
// and where a key moves the cursor. Pure arithmetic, so it is proved here under
// vitest and not in the render suite (ADR 0066).

import { describe, expect, it } from 'vitest';
import { keepInView, scrollKey } from '../../../src/dashboard/scroll';

describe('keepInView', () => {
  // A view of 10 rows over 100 unless the case says, keeping 2 rows of context
  // each side of the cursor.
  it.each([
    { case: 'stays while the cursor is inside the context', first: 20, cursor: 25, want: 20 },
    { case: 'stays at the lowest cursor the context allows', first: 20, cursor: 27, want: 20 },
    { case: 'moves down one row past the lower context', first: 20, cursor: 28, want: 21 },
    { case: 'stays at the highest cursor the context allows', first: 20, cursor: 22, want: 20 },
    { case: 'moves up one row past the upper context', first: 20, cursor: 21, want: 19 },
    { case: 'jumps to keep a far cursor in its context', first: 0, cursor: 60, want: 53 },
    { case: 'never starts above the first row', first: 5, cursor: 0, want: 0 },
    { case: 'never leaves blank rows past the last row', first: 0, cursor: 99, want: 90 },
    { case: 'never scrolls a list shorter than the view', first: 0, cursor: 3, want: 0, length: 4 },
    { case: 'keeps what context fits a short view', first: 0, cursor: 20, want: 19, size: 3 },
    { case: 'keeps the cursor in a view of one row', first: 0, cursor: 20, want: 20, size: 1 },
  ])('$case', ({ first, cursor, want, size = 10, length = 100 }) => {
    expect(keepInView(first, cursor, size, length, 2)).toBe(want);
  });
});

describe('scrollKey', () => {
  // A cursor at 50 of 100, in a view that pages by 10.
  it.each([
    { key: 'down', at: 50, want: 51 },
    { key: 'j', at: 50, want: 51 },
    { key: 'up', at: 50, want: 49 },
    { key: 'k', at: 50, want: 49 },
    { key: 'pagedown', at: 50, want: 60 },
    { key: 'pageup', at: 50, want: 40 },
    { key: 'home', at: 50, want: 0 },
    { key: 'g', at: 50, want: 0 },
    { key: 'end', at: 50, want: 99 },
    { key: 'G', at: 50, want: 99 },
    { key: 'down', at: 99, want: 99 },
    { key: 'up', at: 0, want: 0 },
    { key: 'pagedown', at: 95, want: 99 },
    { key: 'pageup', at: 5, want: 0 },
    { key: 'x', at: 50, want: undefined },
  ])('moves $key from $at to $want', ({ key, at, want }) => {
    const pressed = { name: key.toLowerCase(), shift: key !== key.toLowerCase() };
    expect(scrollKey(pressed, at, 100, 10)).toBe(want);
  });
});
