// The dashboard's size rule (ADR 0064, #260, #445): as the terminal shrinks it
// drops table columns first, then the Selected card, then the tab markers. Pure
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
      shortState: false,
      detail: true,
      gap: 1,
      barGap: 1,
      badges: true,
      rows: 27,
    },
    {
      size: '80x24',
      width: 80,
      height: 24,
      columns: 6,
      shortState: false,
      detail: true,
      gap: 1,
      barGap: 1,
      badges: true,
      rows: 11,
    },
    // Pin goes first, then the Plugin column.
    {
      size: '72x40',
      width: 72,
      height: 40,
      columns: 5,
      shortState: false,
      detail: true,
      gap: 1,
      barGap: 1,
      badges: true,
      rows: 27,
    },
    // Then State keeps only its glyph, before Latest goes.
    {
      size: '52x40',
      width: 52,
      height: 40,
      columns: 4,
      shortState: true,
      detail: true,
      gap: 1,
      barGap: 1,
      badges: true,
      rows: 27,
    },
    {
      size: '42x40',
      width: 42,
      height: 40,
      columns: 3,
      shortState: true,
      detail: true,
      gap: 1,
      barGap: 1,
      badges: true,
      rows: 27,
    },
    // Without the Selected card the table takes its rows.
    {
      size: '30x40',
      width: 30,
      height: 40,
      columns: 3,
      shortState: true,
      detail: false,
      gap: 0,
      barGap: 1,
      badges: true,
      rows: 32,
    },
    {
      size: '20x40',
      width: 20,
      height: 40,
      columns: 3,
      shortState: true,
      detail: false,
      gap: 0,
      barGap: 1,
      badges: false,
      rows: 32,
    },
    {
      size: '120x12',
      width: 120,
      height: 12,
      columns: 6,
      shortState: false,
      detail: false,
      gap: 0,
      barGap: 1,
      badges: true,
      rows: 4,
    },
    // Short of height, the gaps go before the table drops under its floor.
    {
      size: '120x14',
      width: 120,
      height: 14,
      columns: 6,
      shortState: false,
      detail: true,
      gap: 0,
      barGap: 0,
      badges: true,
      rows: 3,
    },
  ])('fits the view at $size', ({ size: _size, width, height, columns, ...want }) => {
    const { columns: kept, ...fit } = fitView(width, height);
    expect({ columns: kept.length, ...fit }).toEqual({ columns, ...want });
    // The name, installed and state columns are never dropped.
    expect(kept).toEqual(expect.arrayContaining(['name', 'installed', 'state']));
  });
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
    // A blank row, the card's border, then half of what is left, and the table keeps the other half.
    { rows: 30, drawer: 13, gap: 1, table: 14 },
    // The blank row goes first, before the table drops under its floor.
    { rows: 7, drawer: 2, gap: 0, table: 3 },
    { rows: 4, drawer: 1, gap: 0, table: 1 },
    // No room for a border, a line and a row: the drawer stays shut.
    { rows: 3, drawer: 0, gap: 0, table: 3 },
  ])('gives the drawer $drawer of $rows rows', ({ rows, drawer, gap, table }) => {
    expect(drawerSplit(rows)).toEqual({ drawer, gap, table });
  });
});

// #399 part 4: the help overlay and the doctor tab take the table's place and
// hide the Selected card, so they get every row inside the package card's
// border: the terminal less the top bar and its gap, the card's border (2),
// the activity line and the bottom bar, whether or not the Selected card
// would have shown.
describe('overlayRows', () => {
  it.each([
    { size: '120x40, Selected shown', width: 120, height: 40, detail: true, rows: 34 },
    { size: '120x12, Selected dropped', width: 120, height: 12, detail: false, rows: 6 },
  ])('fills the body at $size', ({ width, height, detail, rows }) => {
    const fit = fitView(width, height);
    expect(fit.detail).toBe(detail);
    expect(overlayRows(fit, fit.rows)).toBe(rows);
  });
});
