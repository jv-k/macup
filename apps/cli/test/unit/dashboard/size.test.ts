// The dashboard's size rule (ADR 0064, #260, #445): as the terminal shrinks it
// drops table columns first, then the Actions row, then the tab markers. Pure
// arithmetic, so it is proved here under vitest and not in the render suite
// (ADR 0066).

import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_ROWS,
  CARD_BORDER,
  FOLDER_ROWS,
  HINT_ROWS,
  SCREEN_PADDING,
  TAB_BAR_ROWS,
  WINDOW_MARGIN,
} from '../../../src/dashboard/layout';
import {
  bigWindowBox,
  bundleCardCells,
  buttonsFit,
  columnWidths,
  contentBox,
  fitColumns,
  fitView,
  placeRows,
  resultNameCells,
  tabWindow,
  tabsFit,
  windowTitleCells,
  windowTitleRoom,
} from '../../../src/dashboard/size';
import { GLYPHS } from '../../../src/ui/theme';

describe('fitView', () => {
  it.each([
    {
      size: '120x40',
      width: 120,
      height: 40,
      columns: 6,
      shortState: false,
      actions: true,
      badges: true,
      rows: 30,
    },
    // The standard terminal keeps more than ten package rows under the Actions row (layout H).
    {
      size: '80x24',
      width: 80,
      height: 24,
      columns: 6,
      shortState: false,
      actions: true,
      badges: true,
      rows: 14,
    },
    // Pin goes first, then the Plugin column.
    {
      size: '72x40',
      width: 72,
      height: 40,
      columns: 5,
      shortState: false,
      actions: true,
      badges: true,
      rows: 30,
    },
    // Then State keeps only its glyph, before Latest goes.
    {
      size: '52x40',
      width: 52,
      height: 40,
      columns: 4,
      shortState: true,
      actions: true,
      badges: true,
      rows: 30,
    },
    {
      size: '42x40',
      width: 42,
      height: 40,
      columns: 3,
      shortState: true,
      actions: true,
      badges: true,
      rows: 30,
    },
    // Without the Actions row the table takes its row.
    {
      size: '30x40',
      width: 30,
      height: 40,
      columns: 3,
      shortState: true,
      actions: false,
      badges: true,
      rows: 31,
    },
    {
      size: '20x40',
      width: 20,
      height: 40,
      columns: 3,
      shortState: true,
      actions: false,
      badges: false,
      rows: 31,
    },
    // Short of height, the Actions row goes before the table drops under its floor.
    {
      size: '120x12',
      width: 120,
      height: 12,
      columns: 6,
      shortState: false,
      actions: false,
      badges: true,
      rows: 3,
    },
    {
      size: '120x13',
      width: 120,
      height: 13,
      columns: 6,
      shortState: false,
      actions: true,
      badges: true,
      rows: 3,
    },
    // While Shortcuts is on, the shortcuts bar takes a row of its own from the table.
    {
      size: '120x40, Shortcuts on',
      width: 120,
      height: 40,
      bar: true,
      columns: 6,
      shortState: false,
      actions: true,
      badges: true,
      rows: 29,
    },
  ])('fits the view at $size', ({ size: _size, width, height, bar, columns, ...want }) => {
    const { columns: kept, ...fit } = fitView(width, height, bar);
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

describe('tabsFit', () => {
  // Catches a clipped row that keeps no room for its counts, or keeps room
  // for a count it does not draw (#547), and one whose wider window hides a
  // tab on the left behind a count it has no room for (#677). Each count of
  // one digit takes 3 cells with its gap.
  it.each([
    { case: 'all fit', widths: [5, 5, 5], selected: 0, room: 15, fit: [0, 3, 15] },
    {
      case: 'the room a lone count leaves goes back to the tabs',
      widths: [5, 5, 5],
      selected: 0,
      room: 14,
      fit: [0, 2, 13],
    },
    {
      case: 'clipped to the selected tab',
      widths: [5, 5, 5],
      selected: 0,
      room: 12,
      fit: [0, 1, 8],
    },
    {
      case: 'no wider window that hides the first tab',
      widths: [5, 5, 9, 5],
      selected: 1,
      room: 18,
      fit: [0, 2, 13],
    },
  ])('$case', ({ widths, selected, room, fit }) => {
    const { start, end, cells } = tabsFit(widths, selected, room);
    expect([start, end, cells]).toEqual(fit);
  });
});

describe('buttonsFit', () => {
  // Catches a bar that mixes words and caps, drops a button it had room
  // for, or counts no cells for the round ends (layout H) or the Alt caps
  // (#535). Doctor takes 11 cells with its gap and ends, Help 9, and a cap 6.
  const BUTTONS = [
    { label: 'Doctor', cap: 'D' },
    { label: 'Help', cap: '?' },
  ];
  it.each([
    {
      case: 'words where they fit',
      buttons: BUTTONS,
      room: 20,
      alt: false,
      labels: ['Doctor', 'Help'],
    },
    { case: 'caps where words do not', buttons: BUTTONS, room: 19, alt: false, labels: ['D', '?'] },
    { case: 'the first caps that fit', buttons: BUTTONS, room: 11, alt: false, labels: ['D'] },
    // Alt adds each word's cap, 3 cells each.
    {
      case: 'words with their Alt caps',
      buttons: BUTTONS,
      room: 26,
      alt: true,
      labels: ['Doctor', 'Help'],
    },
    {
      case: 'caps where Alt leaves no room',
      buttons: BUTTONS,
      room: 25,
      alt: true,
      labels: ['D', '?'],
    },
    // A button whose word is its key shows no cap before it.
    {
      case: 'no cap before a key',
      buttons: [{ label: '✕', cap: '✕' }],
      room: 6,
      alt: true,
      labels: ['✕'],
    },
  ])('$case', ({ buttons, room, alt, labels }) => {
    expect(buttonsFit(buttons, room, { alt }).labels).toEqual(labels);
  });

  // Catches a bar that drops the button drawn last rather than the one kept
  // least (#533): Info shows first, yet a narrow bar keeps Doctor longest.
  it.each([
    { room: 29, labels: ['Info', 'Doctor', 'Help'], shown: [0, 1, 2] },
    { room: 12, labels: ['D', '?'], shown: [1, 2] },
    { room: 6, labels: ['D'], shown: [1] },
  ])('keeps the buttons in their keep order in $room cells', ({ room, labels, shown }) => {
    const buttons = [{ label: 'Info', cap: 'I' }, ...BUTTONS];
    const fit = buttonsFit(buttons, room, { keep: ['Doctor', 'Help', 'Info'] });
    expect(fit.labels).toEqual(labels);
    expect(fit.shown).toEqual(shown);
  });

  // Catches a bar that turns every button into a bare key such as `,` while
  // four or more of them still fit as words: it drops the least kept first.
  it('drops buttons before it shows bare keys while four words fit', () => {
    const buttons = [
      { label: 'Refresh', cap: 'R' },
      { label: 'Doctor', cap: 'D' },
      { label: 'Settings', cap: ',' },
      { label: 'Help', cap: '?' },
      { label: '✕', cap: '✕' },
    ];
    const keep = ['✕', 'Doctor', 'Help', 'Settings', 'Refresh'];
    const all = buttonsFit(buttons, 200, { keep });
    expect(all.labels).toEqual(['Refresh', 'Doctor', 'Settings', 'Help', '✕']);
    // Refresh, kept least, goes first: the other four take 39 cells.
    expect(buttonsFit(buttons, 45, { keep }).labels).toEqual(['Doctor', 'Settings', 'Help', '✕']);
    // Below four words the bar shows keys.
    expect(buttonsFit(buttons, 30, { keep }).labels.every((l) => l.length === 1)).toBe(true);
  });
});

describe('bigWindowBox', () => {
  // Catches a large window whose side runs one cell from the Dashboard
  // card's side, so two borders stand side by side (#446), at a width the
  // gallery does not draw, and one whose top sits on the folder tabs' labels
  // rather than on the package card's top edge.
  // Under a package tab the activity line sits in the Display row, so the
  // card's bottom row is the one over the bottom row, and over the shortcuts
  // bar's own row while Shortcuts is on (layout H).
  it.each(
    [80, 100, 110, 111, 113, 115, 116, 120, 200].flatMap((width) =>
      [true, false].flatMap((bar) => [
        { width, activityBelow: true, bar },
        { width, activityBelow: false, bar },
      ]),
    ),
  )(
    'draws one border at $width columns, the activity line below: $activityBelow, the bar on: $bar',
    ({ width, activityBelow, bar }) => {
      const height = 40;
      const box = bigWindowBox(width, height, activityBelow, bar);
      expect(box.top).toBe(TAB_BAR_ROWS + FOLDER_ROWS - CARD_BORDER);
      const right = box.left + box.width - 1;
      const cardRight = width - SCREEN_PADDING - 1;
      // On the card: its sides and its bottom row are the card's own.
      const onCard =
        box.left === SCREEN_PADDING &&
        right === cardRight &&
        box.top + box.height ===
          height - (activityBelow ? ACTIVITY_ROWS : 0) - (bar ? HINT_ROWS : 0);
      const clear = box.left - SCREEN_PADDING > WINDOW_MARGIN && cardRight - right > WINDOW_MARGIN;
      expect(onCard || clear, JSON.stringify(box)).toBe(true);
    },
  );
});

describe('windowTitleCells', () => {
  // Catches a window as wide as its title alone, so the `✕` in its top edge
  // covers the title's end: `╭─ title ─  ✕  ─╮` must fit.
  it.each(['Actions for: @typescript-eslint/eslint-plugin', 'Update all', 'Info git'])(
    'leaves %s clear of the close button',
    (title) => {
      const box = contentBox(windowTitleCells(title), 1, { width: 200, height: 40 });
      const edge = `╭─ ${title} ─  ${GLYPHS.close}  ─╮`;
      expect(box.width).toBe(edge.length);
      expect(windowTitleRoom(box.width)).toBe(title.length);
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

// #399 part 4, layout H: the search results and the bundles tab take the
// table's place, and get every row inside the package card's border past its
// header and column heads: the terminal less the top bar, the folder tabs over
// the card's top edge (3), its bottom edge and the activity line. The Actions
// row's row is theirs too, where it would show.
describe('placeRows', () => {
  it.each([
    { size: '120x40, the Actions row shown', width: 120, height: 40, actions: true, rows: 32 },
    { size: '120x12, the Actions row dropped', width: 120, height: 12, actions: false, rows: 4 },
  ])('fills the body at $size', ({ width, height, actions, rows }) => {
    const fit = fitView(width, height);
    expect(fit.actions).toBe(actions);
    expect(placeRows(fit)).toBe(rows);
  });
});

// Layout H: the bundle card takes 48% of the content width, held between 44
// and 76 cells, so it neither starves the bundle list nor crowds it out.
describe('bundleCardCells', () => {
  it.each([
    { held: 'at its floor', content: 80, cells: 44 },
    { held: 'at its share', content: 120, cells: 57 },
    { held: 'at its ceiling', content: 200, cells: 76 },
  ])('holds the card $held', ({ content, cells }) => {
    expect(bundleCardCells(content)).toBe(cells);
  });
});
