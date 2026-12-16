/**
 * The dashboard's size rule (ADR 0064, Layout, amended by #445): the view
 * keeps working at any terminal size by dropping table columns (Pin, then
 * Plugin, then State down to its glyph, then Latest), then the Actions row,
 * then the tab markers. Each step has a smaller width floor than the one
 * before it, so the order holds as a terminal narrows. Height decides the
 * Actions row too, because it costs a row the table could use: it shows only
 * while the table keeps its floor (layout H).
 *
 * Pure arithmetic over the terminal's size, so it is tested under vitest and
 * not in the render suite (ADR 0066). It imports nothing from OpenTUI.
 *
 * @module
 */

import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import {
  ACTIONS_ROWS,
  ACTIVITY_ROWS,
  ALT_CAP_GAP,
  ALT_CAP_PADDING,
  BIG_WINDOW_FOOT_GAP,
  BIG_WINDOW_MAX_WIDTH,
  BUNDLE_CARD_MAX_CELLS,
  BUNDLE_CARD_MIN_CELLS,
  BUNDLE_CARD_SHARE,
  BUTTON_PADDING,
  CARD_BORDER,
  CARD_HEADER_ROWS,
  CLIP_GAP,
  CLOSE_INSET,
  COLUMN_GAP,
  CONTROL_GAP,
  DISPLAY_ROWS,
  FOLDER_ROWS,
  GLYPH_CELLS,
  HINT_ROWS,
  PAGER_FOOT_ROWS,
  PAGER_HEAD_GAP,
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
  TITLE_GAP,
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
 * Rows the view spends around the table body: the top bar, the folder tabs,
 * whose last row is the package card's top edge, the card's bottom edge, the
 * Display card, whose row holds the activity line, and the column heads
 * (layout H). The shortcuts bar adds its row only while Shortcuts is on.
 */
const ROWS_AROUND_TABLE = TAB_BAR_ROWS + FOLDER_ROWS + CARD_BORDER + DISPLAY_ROWS + TABLE_HEAD_ROWS;

/** Package rows the table keeps before the Actions row gives up its row. */
const TABLE_FLOOR = 3;

/** Below this inner width the folder tabs drop their markers: a marked tab would fill the row alone. */
const BADGE_MIN_WIDTH = 20;

/** What fits at one terminal size. */
export interface Fit {
  /** The table columns that fit, in display order. */
  readonly columns: readonly ColumnId[];
  /** Whether the State column shows only its glyph. */
  readonly shortState: boolean;
  /**
   * Whether the Actions row shows under the cards (layout H). Where it does
   * not, the Update and Update all buttons sit in the Display row.
   */
  readonly actions: boolean;
  /** Whether the tabs carry their markers. */
  readonly badges: boolean;
  /** Package rows the table body holds, after the Actions row. */
  readonly rows: number;
}

const rowWidth = (columns: readonly ColumnId[], shortState = false): number =>
  columns.reduce(
    (sum, id) => sum + (id === 'state' && shortState ? SHORT_STATE_CELLS : COLUMN_WIDTHS[id]),
    ROW_MARKER,
  );

/**
 * What the dashboard shows in a terminal `width` columns wide and `height`
 * rows tall. With `bar`, Shortcuts is on and the shortcuts bar takes a row
 * of its own. Without it, the bar draws over the bottom row while Alt is held.
 */
export function fitView(width: number, height: number, bar = false): Fit {
  const inner = cardInner(width);
  let columns = DISPLAY_ORDER;
  let shortState = false;
  for (const step of DROP_ORDER) {
    if (rowWidth(columns, shortState) <= inner) break;
    if (step === 'short-state') shortState = true;
    else columns = columns.filter((id) => id !== step);
  }
  // Once the table is down to its last columns and still too wide, the
  // Actions row goes next. Its buttons would be narrower than their words.
  const around = ROWS_AROUND_TABLE + (bar ? HINT_ROWS : 0);
  const actions =
    rowWidth(columns, shortState) <= inner && height >= around + TABLE_FLOOR + ACTIONS_ROWS;
  const rows = Math.max(0, height - around - (actions ? ACTIONS_ROWS : 0));
  // The tabs sit on the screen's padding, over the package card.
  const badges = screenInner(width) >= BADGE_MIN_WIDTH;
  return { columns, shortState, actions, badges, rows };
}

/**
 * The rows a view in the table's place has, as the search results and the
 * bundles tab are, at `fit`: it draws no Display card, and the activity line
 * under the cards takes one of the card's rows (layout H). Where the Actions
 * row shows, the search hides it, and the bundles tab draws the activity line
 * in it, so either view takes that row back.
 */
export const placeRows = (fit: Pick<Fit, 'rows' | 'actions'>): number =>
  fit.rows + (fit.actions ? ACTIONS_ROWS : 0) + DISPLAY_ROWS - CARD_HEADER_ROWS - ACTIVITY_ROWS;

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

/** The cells an overflow count and its gap take, for `hidden` tabs: `‹2 ` or ` 2›`. */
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

/**
 * Cells a header button takes around its `label`: its padding, its Alt key
 * cap when it shows one, and its two ends where it has them, as the top
 * bar's buttons do (layout H).
 */
export const headerButtonCells = (label: string, cap?: string, ends = false): number =>
  altCapCells(cap) + visualWidth(label) + 2 * BUTTON_PADDING + (ends ? 2 * PILL_CAP : 0);

/**
 * The tabs that fit in `room` cells (#547, #677): the window {@link tabWindow}
 * gives around `selected`, and the cells it takes with the overflow counts a
 * clipped row draws at its ends. A clipped row first keeps room for a count
 * at each end, wide enough for any count. Then the room the counts it shows
 * leave goes back to the tabs. A wider window that grows to the right of one
 * that reached the first tab can hide a tab on the left, so it stands only
 * where its own counts fit.
 */
export function tabsFit(
  widths: readonly number[],
  selected: number,
  room: number,
): { start: number; end: number; cells: number } {
  const countsOf = (from: number, to: number) =>
    (from > 0 ? clipCells(from) : 0) + (to < widths.length ? clipCells(widths.length - to) : 0);
  const cellsOf = (from: number, to: number) =>
    widths.slice(from, to).reduce((sum, w) => sum + w, 0) +
    TAB_GAP * Math.max(0, to - from - 1) +
    countsOf(from, to);
  let [start, end] = tabWindow(widths, selected, room);
  if (start > 0 || end < widths.length) {
    [start, end] = tabWindow(widths, selected, room - 2 * clipCells(widths.length));
    const [wider, widerEnd] = tabWindow(widths, selected, room - countsOf(start, end));
    if (cellsOf(wider, widerEnd) <= room) [start, end] = [wider, widerEnd];
  }
  return { start, end, cells: cellsOf(start, end) };
}

/** A button in the top bar: its word, and its key cap, the short form a narrow bar shows. */
export interface BarForm {
  readonly label: string;
  readonly cap: string;
}

/** How the top bar fits its buttons. */
export interface ButtonsOptions {
  /** Whether Alt is held, so each word takes its Alt key cap's cells too (#535). */
  readonly alt?: boolean;
  /**
   * The buttons' labels in the order a narrow bar keeps them, the one kept
   * longest first (#533). A label it leaves out goes before any it names.
   * The display order when absent.
   */
  readonly keep?: readonly string[];
}

/**
 * The top bar's buttons that fit in `room` cells, each after a gap and with
 * its two ends (#446, #533). They show their words where all fit, else the
 * words that fit, dropped in reverse `keep` order, while at least
 * {@link WORDS_KEPT} fit. Below that they show their key caps, dropped in the
 * same order, so no button runs off the screen. `shown` gives each shown one's place in
 * `buttons`. While Alt is held (`alt`), each word takes its Alt key cap's
 * cells too, and a key cap alone needs none, since it already shows the key.
 */
export function buttonsFit(
  buttons: readonly BarForm[],
  room: number,
  { alt = false, keep = [] }: ButtonsOptions = {},
): { labels: string[]; shown: number[] } {
  const cellsOf = (labels: readonly string[], caps: readonly (string | undefined)[] = []) =>
    labels.reduce(
      (sum, label, i) =>
        sum + CONTROL_GAP + headerButtonCells(label, caps[i] === label ? undefined : caps[i], true),
      0,
    );
  const all = buttons.map((_, i) => i);
  const words = buttons.map((b) => b.label);
  if (cellsOf(words, alt ? buttons.map((b) => b.cap) : []) <= room)
    return { labels: words, shown: all };
  // A label `keep` leaves out drops before any it names, then in reverse `keep` order.
  const rank = (i: number) => {
    const at = keep.indexOf(buttons[i]?.label ?? '');
    return at < 0 ? keep.length + i : at;
  };
  const order = [...all].sort((a, b) => rank(a) - rank(b));
  const wordsOf = (shown: readonly number[]) => shown.map((i) => buttons[i]?.label ?? '');
  const capsOf = (shown: readonly number[]) => shown.map((i) => buttons[i]?.cap ?? '');
  // Words first: a word reads at once where a bare key such as `,` does not,
  // so the bar drops its least kept buttons before it turns to the keys.
  const kept = [...order];
  const showing = () => all.filter((i) => kept.includes(i));
  const wordCells = (shown: readonly number[]) => cellsOf(wordsOf(shown), alt ? capsOf(shown) : []);
  while (kept.length > 0 && wordCells(showing()) > room) kept.pop();
  if (kept.length >= Math.min(WORDS_KEPT, buttons.length)) {
    const shown = showing();
    return { labels: wordsOf(shown), shown };
  }
  kept.splice(0, kept.length, ...order);
  while (kept.length > 0 && cellsOf(capsOf(showing())) > room) kept.pop();
  const shown = showing();
  return { labels: capsOf(shown), shown };
}

/** The fewest buttons a narrow top bar shows as words before it shows their keys instead. */
const WORDS_KEPT = 4;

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
 * `height`: as wide as fits up to its most, from the package card's top edge,
 * under the folder tabs' labels, down to a row above the bottom row, or
 * above the activity line where it shows under the cards, `activityBelow`,
 * which its shadow takes, so the activity line and the bottom row stay in
 * sight. With `bar`, the shortcuts bar has a row of its own under the bottom
 * row, and the window keeps above it too. Where that would leave its
 * side less than {@link WINDOW_MARGIN} cells inside the Dashboard card's, so
 * two borders would stand side by side, it takes the card's own sides and
 * bottom row instead, and casts no shadow.
 */
export function bigWindowBox(
  width: number,
  height: number,
  activityBelow = true,
  bar = false,
): WindowBox {
  const boxWidth = Math.max(0, Math.min(BIG_WINDOW_MAX_WIDTH, width - 2 * WINDOW_MARGIN));
  const top = TAB_BAR_ROWS + FOLDER_ROWS - CARD_BORDER;
  const left = Math.max(0, Math.floor((width - boxWidth) / 2));
  const cardRight = width - SCREEN_PADDING;
  const room = (bar ? HINT_ROWS : 0) + (activityBelow ? ACTIVITY_ROWS : 0);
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

/**
 * Cells a window's top edge keeps round its title: the corner and a rule on
 * the left, a gap each side of the title, a rule, then the `✕` with a gap
 * each side of it, and the inset to the right side (layout H).
 */
export const WINDOW_TITLE_FRAME =
  2 * CARD_BORDER +
  2 * TITLE_GAP +
  CARD_BORDER +
  2 * CONTROL_GAP +
  visualWidth(GLYPHS.close) +
  2 * PILL_PADDING +
  CLOSE_INSET;

/** Cells a window `width` cells wide has for its title, clear of its `✕`. */
export const windowTitleRoom = (width: number): number => Math.max(0, width - WINDOW_TITLE_FRAME);

/** Cells of content a window needs so `title` fits clear of its `✕`. */
export const windowTitleCells = (title: string): number =>
  visualWidth(title) + WINDOW_TITLE_FRAME - WINDOW_FRAME_CELLS;

/** Cells inside a floating window `width` cells wide, its border and padding taken off. */
export const innerCells = (width: number): number => Math.max(0, width - WINDOW_FRAME_CELLS);

/** Rows of lines a pager shows in `box`: inside the border, above its gap and its status row. */
export const pagerRows = (box: WindowBox, headRows = 0): number =>
  Math.max(
    0,
    box.height -
      WINDOW_BORDER -
      PAGER_STATUS_GAP -
      PAGER_STATUS_ROWS -
      PAGER_FOOT_ROWS -
      (headRows > 0 ? headRows + PAGER_HEAD_GAP : 0),
  );

/**
 * Cells the bundle card takes on BUNDLES (layout H), its border included:
 * 48% of the package card's `content` width, from 44 to 76.
 */
export const bundleCardCells = (content: number): number =>
  Math.max(
    BUNDLE_CARD_MIN_CELLS,
    Math.min(BUNDLE_CARD_MAX_CELLS, Math.floor(content * BUNDLE_CARD_SHARE)),
  );
