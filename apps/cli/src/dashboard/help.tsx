/**
 * The dashboard's keys (#327, #331): the hint line under the activity line, and the
 * help overlay that ? opens in place of the table. The hint line names the
 * keys used most, and drops them in a fixed order as the width falls (the
 * rule is `fitHints` in `ui/hints.ts`), so `? Help` and `q Quit` show at every
 * width. The help lists every key, grouped as Navigate, Select, Act and View,
 * in as many columns as the width holds. Escape or ? closes it.
 *
 * Each key is drawn as a key cap: the key on the cap background, or in bold
 * between thin brackets under a theme with no cap background, such as `mono`.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { ARROW_KEYS, type KeyHint, capText, fitHints } from '../ui/hints';
import { GLYPHS } from '../ui/theme';
import {
  CAP_GAP,
  GLYPH_GAP,
  HEAD_GAP,
  HELP_COLUMN_GAP,
  HELP_KEY_GAP,
  HINT_GAP,
  OVERLAY_HEAD_ROWS,
  spaces,
} from './layout';
import { type Palette, Pill } from './pill';
import type { TableView } from './rows';
import { ROW_MARKER } from './size';

/**
 * The hint line on the table, in the order the help lists the keys. A hint's
 * drop rank is its place in the order it leaves a narrowing line: shift+tab
 * first, the arrows last. `? Help` and `q Quit` never leave. `a` names the
 * view it switches to, `t` what it does in the view on show, and a tab that cannot track (Xcode, System, doctor)
 * offers neither `a` nor `t` (#331). A tab with no backend to search offers no `s` (#332).
 */
export function keyHints(
  view: TableView,
  trackable: boolean,
  searchable: boolean,
): readonly KeyHint[] {
  return [
    { key: 'tab', action: 'Next', drop: 8 },
    { key: 'shift+tab', action: 'Back', drop: 1 },
    { key: ARROW_KEYS, action: 'Move', drop: 13 },
    { key: 'space', action: 'Mark', drop: 12 },
    { key: '/', action: 'Filter', drop: 10 },
    { key: 'u', action: 'Update', drop: 11 },
    { key: 'U', action: 'All', drop: 4 },
    { key: 'i', action: 'Install', drop: 5 },
    // In the tracked view every row is tracked, so t there untracks.
    ...(trackable ? [{ key: 't', action: view === 'tracked' ? 'Untrack' : 'Track', drop: 9 }] : []),
    ...(searchable ? [{ key: 's', action: 'Search', drop: 6 }] : []),
    { key: 'r', action: 'Check', drop: 3 },
    ...(trackable
      ? [{ key: 'a', action: view === 'tracked' ? 'Installed' : 'Tracked', drop: 7 }]
      : []),
    { key: 'o', action: 'Output', drop: 2 },
    { key: '?', action: 'Help' },
    { key: 'q', action: 'Quit' },
  ];
}

/** The hint line while a filter is typed: Return keeps it, Escape clears it. */
export const FILTER_HINTS: readonly KeyHint[] = [
  { key: 'enter', action: 'Keep', drop: 1 },
  { key: 'esc', action: 'Clear' },
];

/** The hint line while an untrack waits to be confirmed: y untracks, any other key cancels. */
export const CONFIRM_HINTS: readonly KeyHint[] = [
  { key: 'y', action: 'Untrack' },
  { key: 'esc', action: 'Cancel' },
];

/**
 * The hint line on the doctor tab: the scroll keys move its report, and r
 * runs the checks again.
 */
export const DOCTOR_HINTS: readonly KeyHint[] = [
  { key: 'tab', action: 'Next', drop: 4 },
  { key: 'shift+tab', action: 'Back', drop: 1 },
  { key: ARROW_KEYS, action: 'Scroll', drop: 3 },
  { key: 'r', action: 'Run again', drop: 2 },
  { key: '?', action: 'Help' },
  { key: 'q', action: 'Quit' },
];

/** The hint line while the help is open: Escape or ? closes it, and Escape drops first. */
export const HELP_HINTS: readonly KeyHint[] = [
  { key: 'esc', action: 'Close', drop: 1 },
  { key: '?', action: 'Help' },
  { key: 'q', action: 'Quit' },
];

/**
 * The hint line while the drawer takes the scroll keys: they scroll it, End
 * follows the tail again, Escape gives the keys back to the table, and o
 * hides the drawer.
 */
export const DRAWER_HINTS: readonly KeyHint[] = [
  { key: ARROW_KEYS, action: 'Scroll', drop: 5 },
  { key: 'pgup pgdn', action: 'Page', drop: 2 },
  { key: 'end', action: 'Follow', drop: 3 },
  { key: 'esc', action: 'Back', drop: 1 },
  { key: 'o', action: 'Hide', drop: 4 },
  { key: '?', action: 'Help' },
  { key: 'q', action: 'Quit' },
];

/** One group of keys in the help: its head, then each key and what it does. */
interface HelpGroup {
  readonly head: string;
  readonly keys: readonly (readonly [key: string, says: string])[];
}

/** Every key the dashboard answers to, by group. */
const HELP_GROUPS: readonly HelpGroup[] = [
  {
    head: 'Navigate',
    keys: [
      ['tab', 'Next tab'],
      ['shift+tab', 'Previous tab'],
      [`${ARROW_KEYS} j k`, 'Move the cursor'],
      ['pgup pgdn', 'Move a page'],
      ['home g', 'Jump to the top'],
      ['end G', 'Jump to the bottom'],
      ['enter', 'Open a bundle'],
    ],
  },
  {
    head: 'Select',
    keys: [
      ['space', 'Mark the row'],
      ['/', 'Filter by name'],
      ['enter', 'Track in the search'],
    ],
  },
  {
    head: 'Act',
    keys: [
      ['u', 'Update'],
      ['U', 'Update all outdated'],
      ['i', 'Install'],
      ['x', 'Back out a bundle'],
      ['t', 'Track or untrack'],
      ['s', 'Search and track'],
      ['r', 'Check again'],
    ],
  },
  {
    head: 'View',
    keys: [
      ['a', 'Tracked or all installed'],
      ['f', 'Bundle packages by supplier'],
      ['o', 'Show, scroll or hide output'],
      ['?', 'Show this help'],
      ['esc', 'Go back or clear the filter'],
      ['q', 'Quit, as ctrl+c does'],
    ],
  },
];

/** Whether the theme gives key caps a background. Without one, as under `mono`, caps take brackets. */
const capBackground = (colors: Palette): boolean => colors.cap !== undefined;

/** A key's cap: on the cap background, or between brackets where the theme has none. */
function Cap({ name, colors }: { name: string; colors: Palette }): ReactNode {
  return (
    <span fg={colors.text} bg={colors.cap} attributes={TextAttributes.BOLD}>
      {capText(name, capBackground(colors))}
    </span>
  );
}

/** One hint: its cap, then its action in the muted role. */
function Hint({ hint, colors }: { hint: KeyHint; colors: Palette }): ReactNode {
  return (
    <>
      <Cap name={hint.key} colors={colors} />
      <span fg={colors.muted}>{`${spaces(CAP_GAP)}${hint.action}`}</span>
    </>
  );
}

/** A run of hints, {@link HINT_GAP} cells apart: the hint line's, and a blank panel's keys. */
export const hintRun = (hints: readonly KeyHint[], colors: Palette): ReactNode[] =>
  hints.map((hint, i) => (
    <span key={hint.key}>
      {i > 0 ? spaces(HINT_GAP) : ''}
      <Hint hint={hint} colors={colors} />
    </span>
  ));

/** The hint line, `width` cells wide: the hints that fit, then the ones that never drop at its right end. */
export function HintLine({
  hints,
  width,
  colors,
}: {
  hints: readonly KeyHint[];
  width: number;
  colors: Palette;
}): ReactNode {
  const { start, fill, end } = fitHints(hints, width, capBackground(colors));
  return (
    <text wrapMode="none">
      {hintRun(start, colors)}
      <span>{spaces(fill)}</span>
      {hintRun(end, colors)}
    </text>
  );
}

/** One cell of the help's grid: a group head, a key, or a blank row between groups. */
type HelpCell =
  | { readonly kind: 'head'; readonly text: string }
  | { readonly kind: 'key'; readonly name: string; readonly says: string }
  | { readonly kind: 'blank' };

/** One column of the help: its cells top to bottom, and the cells its keys and its text take. */
interface HelpColumn {
  readonly cells: readonly HelpCell[];
  readonly keyWidth: number;
  readonly width: number;
}

/** The groups as one column, a blank row between each. */
function helpColumn(groups: readonly HelpGroup[], background: boolean): HelpColumn {
  const cells: HelpCell[] = [];
  for (const group of groups) {
    if (cells.length > 0) cells.push({ kind: 'blank' });
    cells.push({ kind: 'head', text: group.head });
    for (const [name, says] of group.keys) cells.push({ kind: 'key', name, says });
  }
  const keys = groups.flatMap((g) => g.keys);
  const keyWidth = Math.max(...keys.map(([name]) => capText(name, background).length));
  const text = Math.max(...keys.map(([, says]) => says.length));
  const heads = Math.max(...groups.map((g) => g.head.length));
  return { cells, keyWidth, width: Math.max(heads, keyWidth + HELP_KEY_GAP + text) };
}

/** The help's columns: every group side by side where they fit, then two columns, then one. */
function helpColumns(width: number, background: boolean): readonly HelpColumn[] {
  for (const count of [HELP_GROUPS.length, 2]) {
    const per = Math.ceil(HELP_GROUPS.length / count);
    const columns = Array.from({ length: count }, (_, i) =>
      helpColumn(HELP_GROUPS.slice(i * per, (i + 1) * per), background),
    );
    const cells = columns.reduce((sum, c) => sum + c.width, 0);
    if (cells + HELP_COLUMN_GAP * (count - 1) <= width) return columns;
  }
  return [helpColumn(HELP_GROUPS, background)];
}

/** One cell of the help, padded to its column's width. */
function HelpCellView({
  cell,
  column,
  colors,
}: {
  cell: HelpCell | undefined;
  column: HelpColumn;
  colors: Palette;
}): ReactNode {
  if (cell === undefined || cell.kind === 'blank') return <span>{spaces(column.width)}</span>;
  if (cell.kind === 'head') {
    return (
      <span fg={colors.section} attributes={TextAttributes.BOLD}>
        {cell.text.padEnd(column.width)}
      </span>
    );
  }
  const cap = capText(cell.name, capBackground(colors));
  const after = column.width - column.keyWidth - HELP_KEY_GAP;
  return (
    <>
      <Cap name={cell.name} colors={colors} />
      <span>{spaces(column.keyWidth - cap.length + HELP_KEY_GAP)}</span>
      <span fg={colors.text}>{cell.says.padEnd(after)}</span>
    </>
  );
}

/** The help, drawn in place of the table: `rows` high and `width` wide. */
export function HelpOverlayView({
  rows,
  width,
  roundPills,
  colors,
}: {
  rows: number;
  width: number;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const indent = spaces(ROW_MARKER);
  const columns = helpColumns(width - ROW_MARKER, capBackground(colors));
  const height = Math.max(...columns.map((c) => c.cells.length));
  // The head takes a row. A help taller than the room left is cut at its
  // foot, and its last row says so.
  const room = Math.max(0, rows - OVERLAY_HEAD_ROWS);
  const cut = height > room;
  const shown = cut ? Math.max(0, room - 1) : height;
  return (
    <>
      <text wrapMode="none">
        <span>{indent}</span>
        <Pill text="HELP" roundPills={roundPills} colors={colors} />
        <span fg={colors.muted}>{`${spaces(HEAD_GAP)}Every key the dashboard answers to`}</span>
      </text>
      {Array.from({ length: shown }, (_, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a row's place in the grid is its identity
        <text key={row} wrapMode="none">
          <span>{indent}</span>
          {columns.map((column, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the columns never reorder
            <span key={i}>
              {i > 0 ? spaces(HELP_COLUMN_GAP) : ''}
              <HelpCellView cell={column.cells[row]} column={column} colors={colors} />
            </span>
          ))}
        </text>
      ))}
      {cut && room > 0 ? (
        <text wrapMode="none" fg={colors.muted}>
          {`${indent}${GLYPHS.ellipsis}${spaces(GLYPH_GAP)}More keys show in a taller terminal`}
        </text>
      ) : null}
    </>
  );
}
