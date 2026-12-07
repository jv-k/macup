// The dashboard's size rule (ADR 0064, #260, #445): as the terminal shrinks it
// drops table columns first, then the Selected card, then the tab markers. Pure
// arithmetic, so it is proved here under vitest and not in the render suite
// (ADR 0066).

import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_ROWS,
  HINT_ROWS,
  SCREEN_PADDING,
  WINDOW_MARGIN,
} from '../../../src/dashboard/layout';
import {
  bigWindowBox,
  columnWidths,
  contentBox,
  drawerSplit,
  fitColumns,
  fitView,
  overlayRows,
  resultNameCells,
  tabWindow,
  topBarFit,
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
      rows: 26,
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
      rows: 10,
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
      rows: 26,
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
      rows: 26,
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
      rows: 26,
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
    // The Selected card's divider is one of its rows (#560), so one row
    // less and the card goes whole.
    {
      size: '120x14',
      width: 120,
      height: 14,
      columns: 6,
      shortState: false,
      detail: false,
      gap: 0,
      barGap: 1,
      badges: true,
      rows: 6,
    },
    {
      size: '120x15',
      width: 120,
      height: 15,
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

describe('topBarFit', () => {
  // Catches window buttons that push a tab out of the bar when their caps
  // need not (#446), a bar that drops a button it had room for, one that
  // mixes labels and caps, one that drops every button where a tab could
  // clip to keep Doctor's, and one that clips a tab for an arrow it does not
  // draw (#547).
  const BUTTONS = [
    { label: 'Doctor', cap: 'D' },
    { label: 'Help', cap: '?' },
  ];
  const TWO = [5, 5];
  it.each([
    // Two tabs of 5 cells, then Doctor and Help, each after a gap and padded a cell each side: 9 + 7.
    {
      case: 'full labels where they fit',
      tabs: TWO,
      room: 26,
      window: [0, 2],
      labels: ['Doctor', 'Help'],
    },
    {
      case: 'key caps where labels do not',
      tabs: TWO,
      room: 25,
      window: [0, 2],
      labels: ['D', '?'],
    },
    { case: 'the first caps that fit', tabs: TWO, room: 17, window: [0, 2], labels: ['D'] },
    // One tab and its ` 1›` arrow, 8 cells, leave Doctor's 4 where both tabs left 3.
    {
      case: 'a tab clipped for the first cap',
      tabs: TWO,
      room: 13,
      window: [0, 1],
      labels: ['D'],
    },
    // The words' 16 cells are two fifths of 40, so four tabs and their ` 1›`
    // take the rest, with no room kept for an arrow the bar does not show.
    {
      case: 'words that clip a tab within their share',
      tabs: [5, 5, 5, 5, 5],
      room: 40,
      window: [0, 4],
      labels: ['Doctor', 'Help'],
    },
    // Clipped to one tab and its ` 2›` arrow, 8 cells, as the bar with no buttons shows it.
    {
      case: 'the tabs a clipped bar shows',
      tabs: [5, 5, 5],
      room: 14,
      window: [0, 1],
      labels: ['D'],
    },
  ])('$case', ({ tabs, room, window, labels }) => {
    const fit = topBarFit(tabs, 0, room, BUTTONS);
    expect([fit.start, fit.end]).toEqual(window);
    expect(fit.labels).toEqual(labels);
  });

  // Catches a bar that drops the button drawn last rather than the one kept
  // least (#533): Info shows first, yet a narrow bar keeps Doctor longest.
  it.each([
    // Info, Doctor and Help as words: 7 + 9 + 7 after the two tabs' 10.
    { room: 33, labels: ['Info', 'Doctor', 'Help'], shown: [0, 1, 2] },
    // Caps alone, 4 cells each: Info goes first, then Help.
    { room: 18, labels: ['D', '?'], shown: [1, 2] },
    { room: 14, labels: ['D'], shown: [1] },
  ])('keeps the buttons in their keep order in $room cells', ({ room, labels, shown }) => {
    const buttons = [{ label: 'Info', cap: 'I' }, ...BUTTONS];
    const fit = topBarFit(TWO, 0, room, buttons, { keep: ['Doctor', 'Help', 'Info'] });
    expect(fit.labels).toEqual(labels);
    expect(fit.shown).toEqual(shown);
  });

  // Catches a macup pill that takes a button's room or the selected tab's,
  // overlaps the buttons, or hides where a tab could clip to make its room
  // (#533, #570). The pill takes 9 cells with its gap.
  const FIVE = [
    { label: 'Info', cap: 'I' },
    { label: 'Doctor', cap: 'D' },
    { label: 'System', cap: 'S' },
    { label: 'Help', cap: '?' },
    { label: 'About', cap: 'A' },
  ];
  // The Dashboard's eleven tabs at 120 columns, ALL to BUNDLES, in the 105
  // cells the count leaves: eight tabs, ` 3›` and the five words take 101.
  const DASHBOARD_TABS = [8, 9, 8, 6, 5, 4, 7, 11, 10, 11, 9];
  it.each([
    // Doctor and Help as words take 16 after the two tabs' 10.
    {
      case: 'beside the words',
      tabs: TWO,
      room: 35,
      buttons: BUTTONS,
      window: [0, 2],
      labels: ['Doctor', 'Help'],
      brand: true,
    },
    {
      case: 'by clipping a tab at 120 columns',
      tabs: DASHBOARD_TABS,
      room: 105,
      buttons: FIVE,
      window: [0, 7],
      labels: ['Info', 'Doctor', 'System', 'Help', 'About'],
      brand: true,
    },
    // The selected tab and its ` 1›` take 8, one more than the words leave.
    {
      case: 'not in place of the selected tab',
      tabs: TWO,
      room: 32,
      buttons: BUTTONS,
      window: [0, 2],
      labels: ['Doctor', 'Help'],
      brand: false,
    },
  ])(
    'shows the macup pill before a tab: $case',
    ({ tabs, room, buttons, window, labels, brand }) => {
      const fit = topBarFit(tabs, 0, room, buttons, { keep: ['Doctor'], brandCells: 9 });
      expect([fit.start, fit.end]).toEqual(window);
      expect(fit.labels).toEqual(labels);
      // The buttons the bar shows without the pill.
      expect(fit.labels).toEqual(topBarFit(tabs, 0, room, buttons, { keep: ['Doctor'] }).labels);
      expect(fit.brand).toBe(brand);
    },
  );

  // Catches tabs that take more than the room the words leave, so the words
  // turn to caps, where the window grown right past a clipped one would hide
  // a tab on the left (#677): BREW selected at 120 columns, with Refresh.
  it('keeps the words where a wider tab window would hide a tab on the left', () => {
    const six = [{ label: 'Refresh', cap: 'R' }, ...FIVE];
    const fit = topBarFit(DASHBOARD_TABS, 1, 105, six);
    expect([fit.start, fit.end]).toEqual([0, 7]);
    expect(fit.labels).toEqual(six.map((b) => b.label));
  });
});

describe('bigWindowBox', () => {
  // Catches a large window whose side runs one cell from the Dashboard
  // card's side, so two borders stand side by side (#446), at a width the
  // gallery does not draw.
  it.each([80, 100, 110, 111, 113, 115, 116, 120, 200])(
    'draws one border at %i columns',
    (width) => {
      const height = 40;
      const box = bigWindowBox(width, height);
      const right = box.left + box.width - 1;
      const cardRight = width - SCREEN_PADDING - 1;
      // On the card: its sides and its bottom row are the card's own.
      const onCard =
        box.left === SCREEN_PADDING &&
        right === cardRight &&
        box.top + box.height === height - ACTIVITY_ROWS - HINT_ROWS;
      const clear = box.left - SCREEN_PADDING > WINDOW_MARGIN && cardRight - right > WINDOW_MARGIN;
      expect(onCard || clear, JSON.stringify(box)).toBe(true);
    },
  );
});

// #552: a centred window round its content, the frame's cells and the
// border's rows added before it is centred on the screen.
describe('contentBox', () => {
  it('adds the frame and border to the content, then centres the window', () => {
    expect(contentBox(10, 3, { width: 80, height: 24 })).toEqual({
      left: 31,
      top: 9,
      width: 16,
      height: 5,
    });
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
