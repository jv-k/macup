/**
 * The dashboard's size rule (ADR 0064, Layout): the view keeps working at any
 * terminal size by dropping table columns, then the detail strip, then the tab
 * badges. Each step has a smaller width floor than the one before it, so the
 * order holds as a terminal narrows. Height only decides the detail strip,
 * because the strip is the one part that costs rows the table could use.
 *
 * Pure arithmetic over the terminal's size, so it is tested under vitest and
 * not in the render suite (ADR 0066). It imports nothing from OpenTUI.
 *
 * @module
 */

/** A package table column. */
export type ColumnId = 'name' | 'backend' | 'installed' | 'latest' | 'pin' | 'state';

/**
 * Cells each column takes. `name` is a floor: it takes the room left over.
 * `state` fits its longest label, an icon and `not installed`.
 */
export const COLUMN_WIDTHS: Readonly<Record<ColumnId, number>> = {
  name: 16,
  backend: 10,
  installed: 10,
  latest: 10,
  pin: 8,
  state: 15,
};

/** The columns in the order a row shows them. */
const DISPLAY_ORDER: readonly ColumnId[] = [
  'name',
  'backend',
  'installed',
  'latest',
  'pin',
  'state',
];

/** The columns the rule may drop, the first one first. `name` and `state` always stay. */
const DROP_ORDER: readonly ColumnId[] = ['pin', 'backend', 'installed', 'latest'];

/** The cursor and mark cells at the start of every row. */
export const ROW_MARKER = 4;

/** Cells the rounded frame and its padding take from the terminal's width. */
export const FRAME_WIDTH = 4;

/**
 * Rows the view spends around the table body: the frame (2), the tab bar, the
 * rule under it, the column heads, the activity line and the key hints.
 */
const ROWS_AROUND_TABLE = 7;

/** Package rows the table keeps before the detail strip gives up its rows. */
const TABLE_FLOOR = 3;

/** Rows the detail strip takes: a rule and two lines. */
export const DETAIL_ROWS = 3;

/** Below this inner width the tab bar drops its badges: a badged tab would fill it alone. */
const BADGE_MIN_WIDTH = 20;

/** What fits at one terminal size. */
export interface Fit {
  /** The table columns that fit, in display order. */
  readonly columns: readonly ColumnId[];
  /** Whether the detail strip shows. */
  readonly detail: boolean;
  /** Whether the tabs carry their badges. */
  readonly badges: boolean;
  /** Package rows the table body holds, after the detail strip when it shows. */
  readonly rows: number;
}

const rowWidth = (columns: readonly ColumnId[]): number =>
  columns.reduce((sum, id) => sum + COLUMN_WIDTHS[id], ROW_MARKER);

/** What the dashboard shows in a terminal `width` columns wide and `height` rows tall. */
export function fitView(width: number, height: number): Fit {
  const inner = width - FRAME_WIDTH;
  let columns = DISPLAY_ORDER;
  for (const drop of DROP_ORDER) {
    if (rowWidth(columns) <= inner) break;
    columns = columns.filter((id) => id !== drop);
  }
  // Once the table is down to its last columns and still too wide, the strip
  // goes next. It would be narrower than the row it describes.
  const detail =
    rowWidth(columns) <= inner && height >= ROWS_AROUND_TABLE + TABLE_FLOOR + DETAIL_ROWS;
  const rows = Math.max(0, height - ROWS_AROUND_TABLE - (detail ? DETAIL_ROWS : 0));
  return { columns, detail, badges: inner >= BADGE_MIN_WIDTH, rows };
}

/** What the open drawer takes from the table body, and what the table keeps. */
export interface DrawerSplit {
  /** Lines the drawer shows under its rule. Zero when there is no room for it. */
  readonly drawer: number;
  /** Package rows the table keeps. */
  readonly table: number;
}

/**
 * How the drawer shares `rows` table rows with the table when a verb opens
 * it: a rule, then half of what is left, so the package being changed stays
 * in view above the output. Below a rule, a line and a row, it stays shut.
 */
export function drawerSplit(rows: number): DrawerSplit {
  const drawer = Math.floor((rows - 1) / 2);
  if (drawer < 1) return { drawer: 0, table: rows };
  return { drawer, table: rows - 1 - drawer };
}

/**
 * Cells each of `columns` takes in a row `inner` cells wide: the fixed widths,
 * and `name` everything left over, never less than its floor.
 */
export function columnWidths(
  columns: readonly ColumnId[],
  inner: number,
): Readonly<Record<ColumnId, number>> {
  const others = rowWidth(columns.filter((c) => c !== 'name'));
  return { ...COLUMN_WIDTHS, name: Math.max(COLUMN_WIDTHS.name, inner - others) };
}

/**
 * The tabs that fit in `room` cells, as a `[start, end)` range that always
 * holds `selected`. Tabs are `widths[i]` cells each with one cell between
 * them. The window grows to the right first, then to the left, so the bar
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
    if (right !== undefined && used + 1 + right <= room) {
      used += 1 + right;
      end++;
      continue;
    }
    const left = widths[start - 1];
    if (left !== undefined && used + 1 + left <= room) {
      used += 1 + left;
      start--;
      continue;
    }
    return [start, end];
  }
}
