// The dashboard's size rule (ADR 0064, #260): as the terminal shrinks it drops
// table columns first, then the detail strip, then the tab badges. Pure
// arithmetic, so it is proved here under vitest and not in the render suite
// (ADR 0066).

import { describe, expect, it } from 'vitest';
import {
  columnWidths,
  drawerSplit,
  fitColumns,
  fitView,
  overlayRows,
  resultNameCells,
  tabWindow,
} from '../../../src/dashboard/size';

describe('fitView', () => {
  it.each([
    {
      size: '120x40',
      width: 120,
      height: 40,
      columns: 6,
      detail: true,
      gap: 1,
      badges: true,
      rows: 29,
    },
    {
      size: '72x40',
      width: 72,
      height: 40,
      columns: 5,
      detail: true,
      gap: 1,
      badges: true,
      rows: 29,
    },
    {
      size: '52x40',
      width: 52,
      height: 40,
      columns: 3,
      detail: true,
      gap: 1,
      badges: true,
      rows: 29,
    },
    {
      size: '42x40',
      width: 42,
      height: 40,
      columns: 2,
      detail: true,
      gap: 1,
      badges: true,
      rows: 29,
    },
    // Without the strip the table takes its rows, and no blank row stands under it.
    {
      size: '30x40',
      width: 30,
      height: 40,
      columns: 2,
      detail: false,
      gap: 0,
      badges: true,
      rows: 33,
    },
    {
      size: '20x40',
      width: 20,
      height: 40,
      columns: 2,
      detail: false,
      gap: 0,
      badges: false,
      rows: 33,
    },
    {
      size: '120x12',
      width: 120,
      height: 12,
      columns: 6,
      detail: false,
      gap: 0,
      badges: true,
      rows: 5,
    },
    // Short of height, the blank row goes before the table drops under its floor.
    {
      size: '120x13',
      width: 120,
      height: 13,
      columns: 6,
      detail: true,
      gap: 0,
      badges: true,
      rows: 3,
    },
  ])(
    'at $size keeps $columns columns, detail $detail, gap $gap, badges $badges, $rows rows',
    (c) => {
      const fit = fitView(c.width, c.height);
      expect([fit.columns.length, fit.detail, fit.gap, fit.badges, fit.rows]).toEqual([
        c.columns,
        c.detail,
        c.gap,
        c.badges,
        c.rows,
      ]);
      // The name and state columns are never dropped.
      expect(fit.columns).toEqual(expect.arrayContaining(['name', 'state']));
    },
  );
});

describe('columnWidths', () => {
  it.each([
    // name takes what the row marker (4), latest (11) and state (15) leave.
    { case: 'gives name the room left', inner: 60, wants: {}, name: 30, latest: 11 },
    { case: 'keeps the floors in a narrow row', inner: 30, wants: {}, name: 15, latest: 11 },
    // name needs no more than its floor, so latest grows to fit its 20 cells
    // and its gap, and name takes the 4 cells still left.
    {
      case: 'grows a version to fit its longest text',
      inner: 60,
      wants: { name: 10, latest: 20 },
      name: 19,
      latest: 22,
    },
  ])('$case', ({ inner, wants, name, latest }) => {
    expect(columnWidths(['name', 'latest', 'state'], inner, wants)).toMatchObject({
      name,
      latest,
      state: 15,
    });
  });
});

describe('fitColumns', () => {
  const COLUMNS = [
    { id: 'a', cells: 10 },
    { id: 'b', cells: 8 },
    { id: 'c', cells: 6 },
  ] as const;

  // The row marker takes 4 cells before the columns.
  it.each([
    { case: 'gives the first column the room left', inner: 40, kept: { a: 22, b: 8, c: 6 } },
    { case: 'drops columns in the drop order', inner: 20, kept: { a: 10, c: 6 } },
    { case: 'keeps the first column when nothing is left to drop', inner: 4, kept: { a: 10 } },
  ])('$case', ({ inner, kept }) => {
    const fitted = fitColumns(COLUMNS, ['b', 'c'], inner);

    expect(Object.fromEntries(fitted.map((c) => [c.id, c.cells]))).toEqual(kept);
  });
});

describe('resultNameCells', () => {
  it.each([
    // The row past its 4 marker cells is 36 cells, so names may take 18.
    { case: 'fits the longest name', names: ['git', 'prettier'], cells: 8 },
    { case: 'stops at half the row', names: ['a-name-of-twenty-six-cells'], cells: 18 },
  ])('$case', ({ names, cells }) => {
    expect(resultNameCells(names, 40)).toBe(cells);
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

describe('drawerSplit', () => {
  it.each([
    // A blank row, a rule, then half of what is left, and the table keeps the other half.
    { rows: 30, drawer: 14, gap: 1, table: 14 },
    // The blank row goes first, before the table drops under its floor.
    { rows: 6, drawer: 2, gap: 0, table: 3 },
    { rows: 3, drawer: 1, gap: 0, table: 1 },
    // No room for a rule, a line and a row: the drawer stays shut.
    { rows: 2, drawer: 0, gap: 0, table: 2 },
  ])('gives the drawer $drawer of $rows rows', ({ rows, drawer, gap, table }) => {
    expect(drawerSplit(rows)).toEqual({ drawer, gap, table });
  });
});

// #399 part 4: the help overlay and the doctor tab take the table's place and
// hide the detail strip, so they get every row between the rule under the tab
// bar and the activity line: the terminal less the frame (2), the tab bar,
// its rule, the activity line and the key hints, whether or not the strip
// would have shown.
describe('overlayRows', () => {
  it.each([
    { size: '120x40, strip shown', width: 120, height: 40, detail: true, rows: 34 },
    { size: '120x12, strip dropped', width: 120, height: 12, detail: false, rows: 6 },
  ])('fills the body at $size', ({ width, height, detail, rows }) => {
    const fit = fitView(width, height);
    expect(fit.detail).toBe(detail);
    expect(overlayRows(fit, fit.rows)).toBe(rows);
  });
});
