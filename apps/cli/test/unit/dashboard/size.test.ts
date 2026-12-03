// The dashboard's size rule (ADR 0064, #260): as the terminal shrinks it drops
// table columns first, then the detail strip, then the tab badges. Pure
// arithmetic, so it is proved here under vitest and not in the render suite
// (ADR 0066).

import { describe, expect, it } from 'vitest';
import { fitView, tabWindow } from '../../../src/dashboard/size';

describe('fitView', () => {
  it.each([
    { size: '120x40', width: 120, height: 40, columns: 6, detail: true, badges: true },
    { size: '70x40', width: 70, height: 40, columns: 5, detail: true, badges: true },
    { size: '50x40', width: 50, height: 40, columns: 3, detail: true, badges: true },
    { size: '40x40', width: 40, height: 40, columns: 2, detail: true, badges: true },
    { size: '30x40', width: 30, height: 40, columns: 2, detail: false, badges: true },
    { size: '20x40', width: 20, height: 40, columns: 2, detail: false, badges: false },
    { size: '120x12', width: 120, height: 12, columns: 6, detail: false, badges: true },
  ])('at $size keeps $columns columns, detail $detail, badges $badges', (c) => {
    const fit = fitView(c.width, c.height);
    expect([fit.columns.length, fit.detail, fit.badges]).toEqual([c.columns, c.detail, c.badges]);
    // The name and state columns are never dropped.
    expect(fit.columns).toEqual(expect.arrayContaining(['name', 'state']));
  });
});

describe('tabWindow', () => {
  it.each([
    { case: 'all fit', widths: [5, 5, 5], selected: 1, room: 40, window: [0, 3] },
    { case: 'grows right first', widths: [5, 5, 5, 5], selected: 0, room: 12, window: [0, 2] },
    {
      case: 'keeps the selected tab at the end',
      widths: [5, 5, 5, 5],
      selected: 3,
      room: 12,
      window: [2, 4],
    },
    { case: 'only the selected tab', widths: [5, 9, 5], selected: 1, room: 4, window: [1, 2] },
  ])('$case', (c) => {
    expect(tabWindow(c.widths, c.selected, c.room)).toEqual(c.window);
  });
});
