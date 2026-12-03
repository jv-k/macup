/**
 * The dashboard (ADR 0064): the rounded frame, the tab bar, the package table,
 * the detail strip for the package at the cursor, the activity line and the
 * key hints. Tracked packages show at once from the applist, every backend is
 * checked in parallel with a checking mark on its tab until it answers, and r
 * checks every backend again. Tab and Shift-Tab move between tabs, the arrow
 * keys move the cursor, and q or Ctrl-C quits.
 *
 * Every colour comes from the theme tokens through {@link sgrColor}, and every
 * glyph from `GLYPHS`, so a theme restyles this surface and the command line
 * together.
 *
 * @module
 */

import { type ColorInput, RGBA, TextAttributes } from '@opentui/core';
import { useKeyboard, useTerminalDimensions } from '@opentui/react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { Plugin } from '../plugins/types';
import { GLYPHS, type Role } from '../ui/theme';
import { type BackendCheck, CHECKING } from './checks';
import { sgrColor } from './colors';
import {
  type Activity,
  type Row,
  type RowState,
  type TabMark,
  type TrackedPackage,
  activity,
  fitCell,
  tabMark,
  tableRows,
} from './rows';
import {
  COLUMN_WIDTHS,
  type ColumnId,
  DETAIL_ROWS,
  FRAME_WIDTH,
  ROW_MARKER,
  fitView,
  tabWindow,
} from './size';
import { ALL_TAB, DOCTOR_TAB, type Tab } from './tabs';

/** The keys the dashboard answers to and what each does, for the hint line. */
const KEY_HINTS: readonly (readonly [key: string, action: string])[] = [
  ['tab', 'next'],
  ['shift+tab', 'back'],
  [`${GLYPHS.up}${GLYPHS.down}`, 'move'],
  ['r', 'check again'],
  ['q', 'quit'],
];

/**
 * Rows the view spends outside the table body: the frame (2), the tab bar,
 * the rule under it, the column heads, the activity line and the key hints.
 */
const ROWS_OUTSIDE_TABLE = 7;

/** What the dashboard draws. */
export interface DashboardProps {
  /** The tabs, in bar order. */
  readonly tabs: readonly Tab[];
  /** The backends to check, in registry order: one tab each. */
  readonly plugins: readonly Plugin[];
  /** What the applist tracks, shown before any backend answers. */
  readonly tracked: readonly TrackedPackage[];
  /** Check one backend. Resolves with the outcome and never rejects. */
  readonly check: (plugin: Plugin) => Promise<BackendCheck>;
  /** The theme's colour for each role, as SGR parameters from the theme tokens. */
  readonly colors: Readonly<Record<Role, string>>;
  /** Whether pills get rounded powerline caps (`roundPills()`). */
  readonly roundPills: boolean;
  /** Called on q or Ctrl-C. The caller tears the renderer down. */
  readonly onQuit: () => void;
}

type Palette = Readonly<Record<Role, ColorInput | undefined>>;

function palette(colors: Readonly<Record<Role, string>>): Palette {
  const out: Partial<Record<Role, ColorInput | undefined>> = {};
  for (const [role, params] of Object.entries(colors) as [Role, string][]) {
    const spec = sgrColor(params);
    out[role] =
      spec === undefined
        ? undefined
        : 'rgb' in spec
          ? RGBA.fromInts(...spec.rgb)
          : RGBA.fromIndex(spec.index);
  }
  return out as Palette;
}

/** How each check mark reads after a tab's badge. */
const MARKS: Readonly<Record<TabMark, readonly [glyph: string, role: Role]>> = {
  checking: [GLYPHS.activity, 'muted'],
  failed: [GLYPHS.error, 'bad'],
  unavailable: [GLYPHS.warning, 'warning'],
};

/** The text after a tab's label: its badge, then its check mark. */
const badgeText = (tab: Tab, mark: TabMark | undefined, badges: boolean): string => {
  if (!badges) return '';
  const badge = tab.badge === undefined ? '' : ` ${tab.badge}`;
  return mark === undefined ? badge : `${badge} ${MARKS[mark][0]}`;
};

/** Cells one tab takes: its text with one cell either side, for the pill's caps or padding. */
const tabCells = (tab: Tab, mark: TabMark | undefined, badges: boolean): number =>
  tab.label.length + badgeText(tab, mark, badges).length + 2;

function TabCell({
  tab,
  mark,
  selected,
  badges,
  roundPills,
  colors,
}: {
  tab: Tab;
  mark: TabMark | undefined;
  selected: boolean;
  badges: boolean;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const label = tab.label.toUpperCase();
  const badge = badgeText(tab, mark, badges);
  if (selected) {
    const pill = TextAttributes.INVERSE | TextAttributes.BOLD;
    const body = `${label}${badge}`;
    return roundPills ? (
      <>
        <span fg={colors.selection}>{GLYPHS.pillLeft}</span>
        <span fg={colors.selection} attributes={pill}>
          {body}
        </span>
        <span fg={colors.selection}>{GLYPHS.pillRight}</span>
      </>
    ) : (
      <span fg={colors.selection} attributes={pill}>{` ${body} `}</span>
    );
  }
  return (
    <>
      <span fg={colors.text}>{` ${label}`}</span>
      <span fg={mark === undefined ? colors.muted : colors[MARKS[mark][1]]}>{`${badge} `}</span>
    </>
  );
}

function TabBar({
  tabs,
  marks,
  selected,
  width,
  badges,
  roundPills,
  colors,
}: {
  tabs: readonly Tab[];
  marks: readonly (TabMark | undefined)[];
  selected: number;
  width: number;
  badges: boolean;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const cells = tabs.map((t, i) => tabCells(t, marks[i], badges));
  let [start, end] = tabWindow(cells, selected, width);
  // A clipped bar marks each cut side with an ellipsis and a space.
  if (start > 0 || end < tabs.length) [start, end] = tabWindow(cells, selected, width - 4);
  const parts: ReactNode[] = [];
  if (start > 0) parts.push(<span key="before" fg={colors.muted}>{`${GLYPHS.ellipsis} `}</span>);
  for (let i = start; i < end; i++) {
    const tab = tabs[i] as Tab;
    if (i > start) parts.push(<span key={`gap-${tab.id}`}> </span>);
    parts.push(
      <TabCell
        key={tab.id}
        tab={tab}
        mark={marks[i]}
        selected={i === selected}
        badges={badges}
        roundPills={roundPills}
        colors={colors}
      />,
    );
  }
  if (end < tabs.length)
    parts.push(<span key="after" fg={colors.muted}>{` ${GLYPHS.ellipsis}`}</span>);
  return <text>{parts}</text>;
}

/** How each row state reads in the state column and the detail strip. */
const STATES: Readonly<Record<RowState, readonly [glyph: string, word: string, role: Role]>> = {
  checking: [GLYPHS.activity, 'checking', 'muted'],
  current: [GLYPHS.success, 'current', 'good'],
  outdated: [GLYPHS.up, 'outdated', 'accent'],
  uncheckable: [GLYPHS.question, 'uncheckable', 'muted'],
  'not-installed': [GLYPHS.bullet, 'not installed', 'muted'],
  unavailable: [GLYPHS.warning, 'unavailable', 'warning'],
  failed: [GLYPHS.error, 'failed', 'bad'],
};

const stateText = (state: RowState): string => `${STATES[state][0]} ${STATES[state][1]}`;

/** The column heads, as the table writes them. */
const HEADS: Readonly<Record<ColumnId, string>> = {
  name: 'name',
  backend: 'backend',
  installed: 'installed',
  latest: 'latest',
  pin: 'pin',
  state: 'state',
};

/** What one cell of `row` says, and in which role. */
function cell(row: Row, column: ColumnId): readonly [text: string, role: Role] {
  const pending = row.state === 'checking' ? GLYPHS.ellipsis : '';
  switch (column) {
    case 'name':
      return [row.name, 'text'];
    case 'backend':
      return [row.backend, 'muted'];
    case 'installed':
      return [row.installed ?? pending, 'muted'];
    case 'latest':
      return [row.latest ?? pending, row.state === 'outdated' ? 'good' : 'muted'];
    case 'pin':
      return [row.pin ?? '', 'info'];
    case 'state':
      return [stateText(row.state), STATES[row.state][2]];
  }
}

/** Cells each column takes in `inner` cells: the fixed widths, and `name` the rest. */
function columnWidths(columns: readonly ColumnId[], inner: number): Record<ColumnId, number> {
  const fixed = columns
    .filter((c) => c !== 'name')
    .reduce((sum, c) => sum + COLUMN_WIDTHS[c], ROW_MARKER);
  return { ...COLUMN_WIDTHS, name: Math.max(COLUMN_WIDTHS.name, inner - fixed) };
}

function TableHead({
  columns,
  widths,
  colors,
}: {
  columns: readonly ColumnId[];
  widths: Record<ColumnId, number>;
  colors: Palette;
}): ReactNode {
  const heads = columns.map((c) => fitCell(HEADS[c], widths[c])).join('');
  return <text wrapMode="none" fg={colors.muted}>{`${' '.repeat(ROW_MARKER)}${heads}`}</text>;
}

function TableRow({
  row,
  cursor,
  columns,
  widths,
  colors,
}: {
  row: Row;
  cursor: boolean;
  columns: readonly ColumnId[];
  widths: Record<ColumnId, number>;
  colors: Palette;
}): ReactNode {
  return (
    <text wrapMode="none">
      <span fg={colors.selection}>{fitCell(cursor ? GLYPHS.cursor : '', ROW_MARKER)}</span>
      {columns.map((column) => {
        const [text, role] = cell(row, column);
        const fitted = fitCell(text, widths[column]);
        return column === 'name' && cursor ? (
          <span key={column} fg={colors.selection} attributes={TextAttributes.BOLD}>
            {fitted}
          </span>
        ) : (
          <span key={column} fg={colors[role]}>
            {fitted}
          </span>
        );
      })}
    </text>
  );
}

/** What an empty table says: the check's reason when it did not load. */
function emptyText(check: BackendCheck | undefined): string {
  if (check?.state === 'checking') return stateText('checking');
  if (check?.state === 'failed' || check?.state === 'unavailable') return check.reason;
  return 'nothing tracked';
}

function DetailStrip({
  row,
  width,
  colors,
}: { row: Row | undefined; width: number; colors: Palette }): ReactNode {
  if (row === undefined) {
    return <text fg={colors.muted}>nothing selected</text>;
  }
  const [, , role] = STATES[row.state];
  const where = [
    row.subtype === undefined ? row.backend : `${row.backend} ${row.subtype}`,
    row.tracked ? 'tracked in the applist' : 'not tracked in the applist',
    ...(row.pin === undefined ? [] : [`pinned at ${row.pin}`]),
  ].join(', ');
  return (
    <>
      <text wrapMode="none">
        <span fg={colors.text} attributes={TextAttributes.BOLD}>
          {row.name}
        </span>
        {row.installed === undefined ? null : <span fg={colors.muted}>{`  ${row.installed}`}</span>}
        {row.state === 'outdated' && row.latest !== undefined ? (
          <span fg={colors.good}>{` ${GLYPHS.arrow} ${row.latest}`}</span>
        ) : null}
        <span fg={colors[role]}>{`   ${stateText(row.state)}`}</span>
      </text>
      <text wrapMode="none" fg={colors.muted}>
        {fitCell(
          row.reason === undefined ? where : `${row.backend}: ${row.reason}`,
          width,
        ).trimEnd()}
      </text>
    </>
  );
}

const ACTIVITY: Readonly<Record<Activity['tone'], readonly [glyph: string, role: Role]>> = {
  checking: [GLYPHS.activity, 'muted'],
  good: [GLYPHS.success, 'good'],
  warning: [GLYPHS.warning, 'warning'],
};

function ActivityLine({
  line,
  width,
  colors,
}: { line: Activity; width: number; colors: Palette }): ReactNode {
  const [glyph, role] = ACTIVITY[line.tone];
  return (
    <text wrapMode="none">
      <span fg={colors[role]}>{`${glyph} `}</span>
      <span fg={colors.text}>{fitCell(line.text, width - 2).trimEnd()}</span>
    </text>
  );
}

/**
 * Every backend's check, started together, and a function that starts them
 * all again. A check that answers after a newer round started is dropped, so
 * a slow first answer never overwrites a fresh checking state.
 */
function useChecks(
  plugins: readonly Plugin[],
  check: DashboardProps['check'],
): [ReadonlyMap<string, BackendCheck>, () => void] {
  const allChecking = useCallback(
    () => new Map(plugins.map((p): [string, BackendCheck] => [p.manifest.id, CHECKING])),
    [plugins],
  );
  const [checks, setChecks] = useState(allChecking);
  const round = useRef(0);
  const run = useCallback(() => {
    const mine = ++round.current;
    setChecks(allChecking());
    for (const plugin of plugins) {
      void check(plugin).then((outcome) => {
        if (round.current !== mine) return;
        setChecks((prev) => new Map(prev).set(plugin.manifest.id, outcome));
      });
    }
  }, [plugins, check, allChecking]);
  useEffect(() => run(), [run]);
  return [checks, run];
}

/** The whole dashboard surface. */
export function Dashboard({
  tabs,
  plugins,
  tracked,
  check,
  colors,
  roundPills,
  onQuit,
}: DashboardProps): ReactNode {
  const { width, height } = useTerminalDimensions();
  const [selected, setSelected] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [checks, checkAgain] = useChecks(plugins, check);
  const fit = fitView(width, height);
  const theme = palette(colors);
  const tabId = tabs[selected]?.id ?? ALL_TAB;
  const rows = tableRows(plugins, tracked, checks, tabId);
  const at = Math.min(cursor, Math.max(0, rows.length - 1));

  useKeyboard((key) => {
    if (key.name === 'tab') {
      const step = key.shift ? -1 : 1;
      setSelected((i) => (i + step + tabs.length) % tabs.length);
      setCursor(0);
      return;
    }
    if (key.name === 'down') return setCursor(Math.min(rows.length - 1, at + 1));
    if (key.name === 'up') return setCursor(Math.max(0, at - 1));
    if (key.name === 'r') return checkAgain();
    if (key.name === 'q' || (key.ctrl && key.name === 'c')) onQuit();
  });

  const inner = width - FRAME_WIDTH;
  const doctor = tabId === DOCTOR_TAB;
  const detail = fit.detail && !doctor;
  // The backend column only tells rows apart on the ALL tab.
  const columns = fit.columns.filter((c) => c !== 'backend' || tabId === ALL_TAB);
  const widths = columnWidths(columns, inner);
  const room = Math.max(0, height - ROWS_OUTSIDE_TABLE - (detail ? DETAIL_ROWS : 0));
  const start = Math.max(0, at - room + 1);

  return (
    <box
      width="100%"
      height="100%"
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={theme.muted}
      paddingLeft={1}
      paddingRight={1}
    >
      <TabBar
        tabs={tabs}
        marks={tabs.map((t) => tabMark(t.id, checks))}
        selected={selected}
        width={inner}
        badges={fit.badges}
        roundPills={roundPills}
        colors={theme}
      />
      <box flexGrow={1} flexDirection="column" border={['top']} borderColor={theme.selection}>
        {doctor ? null : (
          <>
            <TableHead columns={columns} widths={widths} colors={theme} />
            {rows.length === 0 ? (
              <text wrapMode="none" fg={theme.muted}>
                {`${' '.repeat(ROW_MARKER)}${fitCell(emptyText(checks.get(tabId)), inner - ROW_MARKER).trimEnd()}`}
              </text>
            ) : (
              rows
                .slice(start, start + room)
                .map((row, i) => (
                  <TableRow
                    key={row.key}
                    row={row}
                    cursor={start + i === at}
                    columns={columns}
                    widths={widths}
                    colors={theme}
                  />
                ))
            )}
          </>
        )}
      </box>
      {detail ? (
        <box height={DETAIL_ROWS} flexDirection="column" border={['top']} borderColor={theme.muted}>
          <DetailStrip row={rows[at]} width={inner} colors={theme} />
        </box>
      ) : null}
      <ActivityLine
        line={activity(checks, tableRows(plugins, tracked, checks, ALL_TAB))}
        width={inner}
        colors={theme}
      />
      <text wrapMode="none">
        {KEY_HINTS.map(([key, action], i) => (
          <span key={key}>
            <span fg={theme.text} attributes={TextAttributes.BOLD}>
              {key}
            </span>
            <span fg={theme.muted}>{` ${action}${i < KEY_HINTS.length - 1 ? '   ' : ''}`}</span>
          </span>
        ))}
      </text>
    </box>
  );
}
