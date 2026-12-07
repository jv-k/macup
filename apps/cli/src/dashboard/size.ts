/**
 * The dashboard's size rule (ADR 0064, Layout, amended by #445): the view
 * keeps working at any terminal size by dropping table columns (Pin, then
 * Plugin, then State down to its glyph, then Latest), then the Selected card,
 * then the tab markers. Each step has a smaller width floor than the one
 * before it, so the order holds as a terminal narrows. Height decides the
 * Selected card and the blank rows between the cards, because they are the
 * parts that cost rows the table could use. The blank rows go first: a card
 * keeps its gap only while the table keeps its floor.
 *
 * Pure arithmetic over the terminal's size, so it is tested under vitest and
 * not in the render suite (ADR 0066). It imports nothing from OpenTUI.
 *
 * @module
 */

import { visualWidth } from '../ui/width';
import {
  ACTIVITY_ROWS,
  ALT_CAP_GAP,
  ALT_CAP_PADDING,
  BAR_GAP,
  BIG_WINDOW_FOOT_GAP,
  BIG_WINDOW_MAX_WIDTH,
  BIG_WINDOW_TOP_GAP,
  BUTTON_PADDING,
  BUTTON_WORDS_SHARE,
  CARD_BORDER_ROWS,
  CARD_GAP,
  CARD_HEADER_ROWS,
  CLIP_GAP,
  COLUMN_GAP,
  CONTROL_GAP,
  DIVIDER_ROWS,
  GLYPH_CELLS,
  HINT_ROWS,
  PAGER_STATUS_GAP,
  PAGER_STATUS_ROWS,
  PILL_CAP,
  PILL_PADDING,
  RESULT_NAME_SHARE,
  SCREEN_PADDING,
  SHADOW_OFFSET_CELLS,
  SHADOW_OFFSET_ROWS,
  TABLE_HEAD_ROWS,
  TAB_BAR_ROWS,
  TAB_GAP,
  WINDOW_BORDER,
  WINDOW_MARGIN,
  WINDOW_PADDING,
  cardInner,
  screenInner,
} from './layout';

/** A package table column. */
export type ColumnId = 'name' | 'backend' | 'installed' | 'latest' | 'pin' | 'state';

/**
 * Cells each column takes, its {@link COLUMN_GAP} included unless it is the
 * last. These are floors: `name` and the versions grow into the room a wide
 * terminal leaves ({@link columnWidths}). `backend` fits `appstore`, the
 * versions fit their heads, and `state`, always last, fits its longest
 * label, an icon and `not installed`.
 */
export const COLUMN_WIDTHS: Readonly<Record<ColumnId, number>> = {
  name: 15,
  backend: 10,
  installed: 11,
  latest: 11,
  pin: 8,
  state: 15,
};

/** Cells the State column takes once it shows only its glyph. */
export const SHORT_STATE_CELLS = GLYPH_CELLS;

/** The columns that grow to fit their longest text, in the order they get the room. */
const GROW_ORDER: readonly ColumnId[] = ['name', 'installed', 'latest'];

/** The columns in the order a row shows them. */
const DISPLAY_ORDER: readonly ColumnId[] = [
  'name',
  'backend',
  'installed',
  'latest',
  'pin',
  'state',
];

/**
 * The steps the rule takes while the row is too wide, the first one first:
 * drop a column, or shorten State to its glyph. `name`, `installed` and
 * `state` always stay.
 */
const DROP_ORDER: readonly (ColumnId | 'short-state')[] = [
  'pin',
  'backend',
  'short-state',
  'latest',
];

/** The cursor and mark cells at the start of every row. */
export const ROW_MARKER = 4;

/**
 * Rows the view spends around the table body: the top bar, the package
 * card's border and header, the column heads, the activity line and the
 * bottom bar.
 */
const ROWS_AROUND_TABLE =
  TAB_BAR_ROWS + CARD_BORDER_ROWS + CARD_HEADER_ROWS + TABLE_HEAD_ROWS + ACTIVITY_ROWS + HINT_ROWS;

/** Package rows the table keeps before the Selected card gives up its rows. */
const TABLE_FLOOR = 3;

/** Lines inside the Selected card: the package line and its facts. */
export const DETAIL_LINES = 2;

/** Rows the Selected card takes: its border, its lines and the divider between them. */
export const DETAIL_ROWS = CARD_BORDER_ROWS + DETAIL_LINES + DIVIDER_ROWS;

/** Below this inner width the tab bar drops its markers: a marked tab would fill it alone. */
const BADGE_MIN_WIDTH = 20;

/** What fits at one terminal size. */
export interface Fit {
  /** The table columns that fit, in display order. */
  readonly columns: readonly ColumnId[];
  /** Whether the State column shows only its glyph. */
  readonly shortState: boolean;
  /** Whether the Selected card shows. */
  readonly detail: boolean;
  /** Blank rows between the package card and the Selected card. */
  readonly gap: number;
  /** Blank rows between the top bar and the package card. */
  readonly barGap: number;
  /** Whether the tabs carry their markers. */
  readonly badges: boolean;
  /** Package rows the table body holds, after the Selected card and the gaps. */
  readonly rows: number;
}

const rowWidth = (columns: readonly ColumnId[], shortState = false): number =>
  columns.reduce(
    (sum, id) => sum + (id === 'state' && shortState ? SHORT_STATE_CELLS : COLUMN_WIDTHS[id]),
    ROW_MARKER,
  );

/** What the dashboard shows in a terminal `width` columns wide and `height` rows tall. */
export function fitView(width: number, height: number): Fit {
  const inner = cardInner(width);
  let columns = DISPLAY_ORDER;
  let shortState = false;
  for (const step of DROP_ORDER) {
    if (rowWidth(columns, shortState) <= inner) break;
    if (step === 'short-state') shortState = true;
    else columns = columns.filter((id) => id !== step);
  }
  // Once the table is down to its last columns and still too wide, the
  // Selected card goes next. It would be narrower than the row it describes.
  const detail =
    rowWidth(columns, shortState) <= inner &&
    height >= ROWS_AROUND_TABLE + TABLE_FLOOR + DETAIL_ROWS;
  let rows = Math.max(0, height - ROWS_AROUND_TABLE - (detail ? DETAIL_ROWS : 0));
  // The gap between the cards goes first, then the one under the top bar.
  const gap = detail && rows - CARD_GAP >= TABLE_FLOOR ? CARD_GAP : 0;
  rows -= gap;
  const barGap = rows - BAR_GAP >= TABLE_FLOOR ? BAR_GAP : 0;
  rows -= barGap;
  // The top bar sits on the screen's padding, outside any card.
  const badges = screenInner(width) >= BADGE_MIN_WIDTH;
  return { columns, shortState, detail, gap, barGap, badges, rows };
}

/**
 * Rows a view drawn in the table's place may use when it hides the Selected
 * card, as the help overlay and the doctor tab do: the `table` body rows,
 * the card header's and the column heads' rows, and the Selected card's rows
 * and gap when it would show at this size.
 */
export function overlayRows(fit: Fit, table: number): number {
  return table + CARD_HEADER_ROWS + TABLE_HEAD_ROWS + (fit.detail ? DETAIL_ROWS + fit.gap : 0);
}

/** What the open drawer takes from the table body, and what the table keeps. */
export interface DrawerSplit {
  /** Lines the drawer card shows inside its border. Zero when there is no room for it. */
  readonly drawer: number;
  /** Blank rows between the table and the drawer. */
  readonly gap: number;
  /** Package rows the table keeps. */
  readonly table: number;
}

/**
 * How the drawer shares `rows` table rows with the table when a verb opens
 * it: a blank row, the drawer card's border, then half of what is left, so
 * the package being changed stays in view above the output. The blank row
 * goes first when the table would drop under its floor. Below a border, a
 * line and a row, the drawer stays shut.
 */
export function drawerSplit(rows: number): DrawerSplit {
  for (const gap of [CARD_GAP, 0]) {
    const drawer = Math.floor((rows - gap - CARD_BORDER_ROWS) / 2);
    const table = rows - gap - CARD_BORDER_ROWS - drawer;
    if (drawer >= 1 && (table >= TABLE_FLOOR || gap === 0)) return { drawer, gap, table };
  }
  return { drawer: 0, gap: 0, table: rows };
}

/** The cells the longest text of each column takes, so the column can grow to fit it. */
export type ColumnWants = Readonly<Partial<Record<ColumnId, number>>>;

/**
 * Cells each of `columns` takes in a row `inner` cells wide. Past the
 * floors, the room left over goes first to `name`, then to each version,
 * each up to what its longest text in `wants` needs, so a wide terminal cuts
 * no name and no version. What is still left goes to `name`. A `shortState`
 * State column takes only its glyph's cells.
 */
export function columnWidths(
  columns: readonly ColumnId[],
  inner: number,
  wants: ColumnWants,
  shortState = false,
): Readonly<Record<ColumnId, number>> {
  const widths = { ...COLUMN_WIDTHS, ...(shortState ? { state: SHORT_STATE_CELLS } : {}) };
  let spare = inner - rowWidth(columns, shortState);
  for (const id of GROW_ORDER) {
    if (!columns.includes(id)) continue;
    const grow = Math.min(spare, (wants[id] ?? 0) + COLUMN_GAP - widths[id]);
    if (grow <= 0) continue;
    widths[id] += grow;
    spare -= grow;
  }
  return { ...widths, name: widths.name + Math.max(0, spare) };
}

/**
 * Cells the names' column takes in a search overlay `width` cells wide, so
 * the notes line up after it: what the longest of `names` needs, up to the
 * names' share of the row past its markers.
 */
export function resultNameCells(names: readonly string[], width: number): number {
  return Math.min(
    Math.max(0, ...names.map(visualWidth)),
    Math.floor((width - ROW_MARKER) * RESULT_NAME_SHARE),
  );
}

/**
 * The tabs that fit in `room` cells, as a `[start, end)` range that always
 * holds `selected`. Tabs are `widths[i]` cells each with `TAB_GAP` cells
 * between them. The window grows to the right first, then to the left, so the bar
 * reads from the selected tab onwards.
 */
export function tabWindow(
  widths: readonly number[],
  selected: number,
  room: number,
): [start: number, end: number] {
  let start = selected;
  let end = selected + 1;
  let used = widths[selected] ?? 0;
  for (;;) {
    const right = widths[end];
    if (right !== undefined && used + TAB_GAP + right <= room) {
      used += TAB_GAP + right;
      end++;
      continue;
    }
    const left = widths[start - 1];
    if (left !== undefined && used + TAB_GAP + left <= room) {
      used += TAB_GAP + left;
      start--;
      continue;
    }
    return [start, end];
  }
}

/** The cells an overflow arrow and its gap take, for `hidden` tabs: `‹2 ` or ` 2›`. */
export const clipCells = (hidden: number): number => 1 + String(hidden).length + CLIP_GAP;

/**
 * Cells an Alt key cap takes, or none where there is no cap (#535). A cap
 * meets a button's fill, whose own padding parts the two, and takes `gap`
 * after it before a bare label, as a tab's is.
 */
export const altCapCells = (cap: string | undefined, gap = false): number =>
  cap === undefined ? 0 : visualWidth(cap) + 2 * ALT_CAP_PADDING + (gap ? ALT_CAP_GAP : 0);

/** Cells a pointed pill takes around `text`: its padding, and its pointed or square right end (#533). */
export const pointedPillCells = (text: string): number =>
  visualWidth(text) + 2 * PILL_PADDING + PILL_CAP;

/** Cells a header button takes around its `label`: its padding, and its Alt key cap when it shows one. */
export const headerButtonCells = (label: string, cap?: string): number =>
  // PROTOTYPE H: plus the button's two round ends.
  2 + altCapCells(cap) + visualWidth(label) + 2 * BUTTON_PADDING;

/** A window button in the top bar: its word, and its key cap, the short form a narrow bar shows. */
export interface BarForm {
  readonly label: string;
  readonly cap: string;
}

/** Cells `labels` take as top bar buttons, each after a gap and with its Alt key cap in `caps`. */
const buttonsCells = (
  labels: readonly string[],
  caps: readonly (string | undefined)[] = [],
): number =>
  labels.reduce((sum, label, i) => sum + CONTROL_GAP + headerButtonCells(label, caps[i]), 0);

/** How the top bar fits its right group, past the tabs and the buttons in display order. */
export interface TopBarOptions {
  /** Whether Alt is held, so each word takes its Alt key cap's cells too (#535). */
  readonly alt?: boolean;
  /**
   * The buttons' labels in the order a narrow bar keeps them, the one kept
   * longest first (#533). A label it leaves out goes before any it names.
   * The display order when absent.
   */
  readonly keep?: readonly string[];
  /** Cells the macup pill takes with its gap, or none where it hides (#533). */
  readonly brandCells?: number;
}

/**
 * The top bar's fit in `room` cells (#446): the tabs that show, as
 * {@link tabWindow} gives them with the overflow arrows a clipped bar
 * needs, then the window buttons in the cells the tabs leave. The tabs give
 * up room to the buttons in two cases only (#547): to the buttons' words
 * where those take at most {@link BUTTON_WORDS_SHARE} of the bar, and to
 * the key cap of the button `keep` names first, so no bar drops every
 * button. Otherwise a button never hides a tab. The buttons show their words
 * where all fit, else their key caps, else the caps that fit, dropped in
 * reverse `keep` order, and `shown` gives each shown one's place in
 * `buttons`. While Alt is held (`alt`), each word takes its Alt key cap's
 * cells too (#535), and a key cap alone needs none, since it already shows
 * the key. The macup pill (`brandCells`) takes its room from the tabs, after
 * the buttons have theirs (#570): where the tabs leave too little, as many
 * as it needs clip behind the arrows, so the pill never costs a button its
 * word or its key cap. It hides only where the selected tab alone leaves no
 * room.
 */
export function topBarFit(
  widths: readonly number[],
  selected: number,
  room: number,
  buttons: readonly BarForm[],
  { alt = false, keep = [], brandCells = 0 }: TopBarOptions = {},
): { start: number; end: number; labels: string[]; shown: number[]; brand: boolean } {
  const all = buttons.map((_, i) => i);
  const words = buttons.map((b) => b.label);
  const altCaps = alt ? buttons.map((b) => b.cap) : [];
  const capsOf = (shown: readonly number[]) => shown.map((i) => buttons[i]?.cap ?? '');
  // A label `keep` leaves out drops before any it names, then in reverse `keep` order.
  const rank = (i: number) => {
    const at = keep.indexOf(buttons[i]?.label ?? '');
    return at < 0 ? keep.length + i : at;
  };
  const kept = [...all].sort((a, b) => rank(a) - rank(b));
  const wordCells = buttonsCells(words, altCaps);
  const firstCap = buttonsCells(capsOf(kept.slice(0, 1)));
  const reserve = wordCells <= room * BUTTON_WORDS_SHARE ? wordCells : firstCap;
  const arrowsOf = (from: number, to: number) =>
    (from > 0 ? clipCells(from) : 0) + (to < widths.length ? clipCells(widths.length - to) : 0);
  // The cells the tabs `[from, to)` take with their arrows.
  const cellsOf = (from: number, to: number) =>
    widths.slice(from, to).reduce((sum, w) => sum + w, 0) +
    TAB_GAP * (to - from - 1) +
    arrowsOf(from, to);
  // The tabs that fit in `tabRoom`, and the cells they take with their arrows.
  const fitTabs = (tabRoom: number) => {
    let [start, end] = tabWindow(widths, selected, tabRoom);
    if (start > 0 || end < widths.length) {
      // A clipped bar keeps room for an arrow at each end, wide enough for any count.
      [start, end] = tabWindow(widths, selected, tabRoom - 2 * clipCells(widths.length));
      // Then the room the arrows it shows leave goes back to the tabs. A wider
      // window that grows to the right of a window that reached the first tab
      // can hide one on the left, so it stands only where its own arrows fit
      // (#677).
      const [wider, widerEnd] = tabWindow(widths, selected, tabRoom - arrowsOf(start, end));
      if (cellsOf(wider, widerEnd) <= tabRoom) [start, end] = [wider, widerEnd];
    }
    return { start, end, cells: cellsOf(start, end) };
  };
  const tabs = fitTabs(room - reserve);
  const left = room - tabs.cells;
  let shown = all;
  let labels = words;
  let used = wordCells;
  if (used > left) {
    const showing = () => all.filter((i) => kept.includes(i));
    while (kept.length > 0 && buttonsCells(capsOf(showing())) > left) kept.pop();
    shown = showing();
    labels = capsOf(shown);
    used = buttonsCells(labels);
  }
  // The pill takes its room from the tabs, past the buttons as they stand (#570).
  const pillTabs = used + brandCells > left ? fitTabs(room - used - brandCells) : tabs;
  const brand = brandCells > 0 && pillTabs.cells + used + brandCells <= room;
  const { start, end } = brand ? pillTabs : tabs;
  return { start, end, labels, shown, brand };
}

/** One column of a fixed table: its id, and the cells it takes, its gap included unless it is last. */
export interface FixedColumn<Id extends string> {
  readonly id: Id;
  readonly cells: number;
}

/**
 * The columns of a fixed table that fit a row `inner` cells wide, after the
 * row marker, in display order with the cells each takes. Columns leave in
 * `drop` order while the row is too wide, and the first column takes the
 * room left over. The bundles tab's tables size themselves this way.
 */
export function fitColumns<Id extends string>(
  columns: readonly FixedColumn<Id>[],
  drop: readonly Id[],
  inner: number,
): FixedColumn<Id>[] {
  let kept = [...columns];
  const width = () => kept.reduce((sum, c) => sum + c.cells, ROW_MARKER);
  for (const id of drop) {
    if (width() <= inner) break;
    kept = kept.filter((c) => c.id !== id);
  }
  const spare = Math.max(0, inner - width());
  return kept.map((c, i) => (i === 0 ? { ...c, cells: c.cells + spare } : c));
}

/** Where a floating window sits on the screen, its border included (#446). */
export interface WindowBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** Whether the window sits on the Dashboard card's border, so it casts no shadow. */
  readonly flush?: boolean;
}

/**
 * The box of a large window, Update, Doctor or Help, on a screen `width` by
 * `height`: as wide as fits up to its most, from one free row under the top
 * bar down to a row above the activity line, which its shadow takes, so the
 * activity line and the bottom bar stay in sight. Where that would leave its
 * side less than {@link WINDOW_MARGIN} cells inside the Dashboard card's, so
 * two borders would stand side by side, it takes the card's own sides and
 * bottom row instead, and casts no shadow.
 */
export function bigWindowBox(width: number, height: number): WindowBox {
  const boxWidth = Math.max(0, Math.min(BIG_WINDOW_MAX_WIDTH, width - 2 * WINDOW_MARGIN));
  const top = TAB_BAR_ROWS + BIG_WINDOW_TOP_GAP;
  const left = Math.max(0, Math.floor((width - boxWidth) / 2));
  const cardRight = width - SCREEN_PADDING;
  const room = HINT_ROWS + ACTIVITY_ROWS;
  if (left - SCREEN_PADDING <= WINDOW_MARGIN || cardRight - (left + boxWidth) <= WINDOW_MARGIN)
    return {
      left: SCREEN_PADDING,
      top,
      width: screenInner(width),
      height: Math.max(0, height - top - room),
      flush: true,
    };
  return {
    left,
    top,
    width: boxWidth,
    height: Math.max(0, height - top - BIG_WINDOW_FOOT_GAP - room),
  };
}

/** The screen the windows sit on. */
export interface Screen {
  readonly width: number;
  readonly height: number;
}

/**
 * A window `boxWidth` by `boxHeight` in the middle of the screen, cut to the
 * screen less its margins and the room its shadow takes.
 */
export function centredBox(boxWidth: number, boxHeight: number, screen: Screen): WindowBox {
  const { width, height } = screen;
  const w = Math.max(0, Math.min(boxWidth, width - 2 * WINDOW_MARGIN));
  const h = Math.max(0, Math.min(boxHeight, height - 2 * SHADOW_OFFSET_ROWS));
  return {
    left: Math.max(0, Math.floor((width - w - SHADOW_OFFSET_CELLS) / 2)),
    top: Math.max(0, Math.floor((height - h - SHADOW_OFFSET_ROWS) / 2)),
    width: w,
    height: h,
  };
}

/**
 * A window round content `cells` wide and `rows` tall: its border and
 * padding added to the width, its border to the height, then centred on the
 * screen by {@link centredBox}.
 */
export const contentBox = (cells: number, rows: number, screen: Screen): WindowBox =>
  centredBox(cells + WINDOW_FRAME_CELLS, rows + WINDOW_BORDER, screen);

/** Cells a window's lines take inside its border and padding. */
export const windowInner = (box: WindowBox): number => innerCells(box.width);

/** Cells a floating window's border and padding take from its width, both sides. */
export const WINDOW_FRAME_CELLS = WINDOW_BORDER + 2 * WINDOW_PADDING;

/** Cells inside a floating window `width` cells wide, its border and padding taken off. */
export const innerCells = (width: number): number => Math.max(0, width - WINDOW_FRAME_CELLS);

/** Rows of lines a pager shows in `box`: inside the border, above its gap and its status row. */
export const pagerRows = (box: WindowBox): number =>
  Math.max(0, box.height - WINDOW_BORDER - PAGER_STATUS_GAP - PAGER_STATUS_ROWS);
