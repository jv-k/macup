// The scroll track a scrolling card draws on its right border (#445): the
// thumb's size and place show the part in view, and a drag on the thumb
// moves the view. Pure arithmetic, so it is proved here and not in the
// render suite (ADR 0066).

import { describe, expect, it } from 'vitest';
import { cursorInView, thumb, topForDrag } from '../../../src/dashboard/scrollbar';

describe('thumb', () => {
  it.each([
    // 10 of 40 rows in view: a quarter of the track, at the top, the middle and the end.
    { case: 'at the top', length: 40, size: 10, first: 0, start: 0, cells: 3 },
    { case: 'in the middle', length: 40, size: 10, first: 15, start: 4, cells: 3 },
    { case: 'at the end', length: 40, size: 10, first: 30, start: 7, cells: 3 },
    // A long list keeps a thumb of one cell, never none.
    { case: 'one cell at least', length: 1000, size: 10, first: 0, start: 0, cells: 1 },
    // A list that fits draws no track at all.
    { case: 'not at all when it fits', length: 10, size: 10, first: 0, start: -1, cells: 0 },
  ])('sizes and places the thumb $case', ({ length, size, first, start, cells }) => {
    expect(thumb(length, size, first)).toEqual(start < 0 ? undefined : { start, cells });
  });
});

describe('topForDrag', () => {
  it.each([
    // The thumb is 3 cells of a 10-cell track over 40 rows: each cell the
    // thumb moves is 30 / 7 rows of the list.
    { case: 'moves the view down', from: 0, rows: 2, top: 9 },
    { case: 'stops at the end', from: 0, rows: 50, top: 30 },
    { case: 'stops at the top', from: 15, rows: -50, top: 0 },
  ])('$case', ({ from, rows, top }) => {
    expect(topForDrag(40, 10, from, rows)).toBe(top);
  });
});

describe('cursorInView', () => {
  it.each([
    // Two rows of context keep the cursor off the view's edges.
    { case: 'keeps a cursor already in view', cursor: 14, top: 10, at: 14 },
    { case: 'pulls a cursor above the view down', cursor: 0, top: 10, at: 12 },
    { case: 'pulls a cursor below the view up', cursor: 39, top: 10, at: 17 },
  ])('$case', ({ cursor, top, at }) => {
    expect(cursorInView(cursor, top, 10, 40)).toBe(at);
  });
});
