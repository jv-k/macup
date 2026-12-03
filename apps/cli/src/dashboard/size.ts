/**
 * The dashboard's size rule (ADR 0064, Layout): the view keeps working at any
 * terminal size by dropping table columns, then the detail strip, then the tab
 * badges. Each step has a smaller width floor than the one before it, so the
 * order holds as a terminal narrows. Height decides the detail strip and the
 * blank rows between panels, because they are the parts that cost rows the
 * table could use. The blank rows go first: a panel keeps its gap only while
 * the table keeps its floor.
 *
 * Pure arithmetic over the terminal's size, so it is tested under vitest and
 * not in the render suite (ADR 0066). It imports nothing from OpenTUI.
 *
 * @module
 */

import { FRAME_ROWS, PANEL_GAP, RULE_ROWS, TAB_GAP, frameInner, panelInner } from './layout';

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

/**
 * Rows the view spends around the table body: the frame, the rule under the
 * tab bar, and one row each for the tab bar, the column heads, the activity
 * line and the key hints.
 */
const ROWS_AROUND_TABLE = FRAME_ROWS + RULE_ROWS + 4;

/** Package rows the table keeps before the detail strip gives up its rows. */
const TABLE_FLOOR = 3;

/** Rows the detail strip takes: a rule and two lines. */
export const DETAIL_ROWS = RULE_ROWS + 2;

/** Below this inner width the tab bar drops its badges: a badged tab would fill it alone. */
const BADGE_MIN_WIDTH = 20;

/** What fits at one terminal size. */
export interface Fit {
  /** The table columns that fit, in display order. */
  readonly columns: readonly ColumnId[];
  /** Whether the detail strip shows. */
  readonly detail: boolean;
  /** Blank rows between the table and the detail strip. */
  readonly gap: number;
  /** Whether the tabs carry their badges. */
  readonly badges: boolean;
  /** Package rows the table body holds, after the detail strip and its gap when it shows. */
  readonly rows: number;
}

const rowWidth = (columns: readonly ColumnId[]): number =>
  columns.reduce((sum, id) => sum + COLUMN_WIDTHS[id], ROW_MARKER);

/** What the dashboard shows in a terminal `width` columns wide and `height` rows tall. */
export function fitView(width: number, height: number): Fit {
  const inner = panelInner(width);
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
  const gap = detail && rows - PANEL_GAP >= TABLE_FLOOR ? PANEL_GAP : 0;
  // The tab bar sits in the frame, outside any panel's padding.
  const badges = frameInner(width) >= BADGE_MIN_WIDTH;
  return { columns, detail, gap, badges, rows: rows - gap };
}

/** What the open drawer takes from the table body, and what the table keeps. */
export interface DrawerSplit {
  /** Lines the drawer shows under its rule. Zero when there is no room for it. */
  readonly drawer: number;
  /** Blank rows between the table and the drawer. */
  readonly gap: number;
  /** Package rows the table keeps. */
  readonly table: number;
}

/**
 * How the drawer shares `rows` table rows with the table when a verb opens
 * it: a blank row, a rule, then half of what is left, so the package being
 * changed stays in view above the output. The blank row goes first when the
 * table would drop under its floor. Below a rule, a line and a row, the
 * drawer stays shut.
 */
export function drawerSplit(rows: number): DrawerSplit {
  for (const gap of [PANEL_GAP, 0]) {
    const drawer = Math.floor((rows - gap - RULE_ROWS) / 2);
    const table = rows - gap - RULE_ROWS - drawer;
    if (drawer >= 1 && (table >= TABLE_FLOOR || gap === 0)) return { drawer, gap, table };
  }
  return { drawer: 0, gap: 0, table: rows };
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
