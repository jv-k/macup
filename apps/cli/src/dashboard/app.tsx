/**
 * The dashboard (ADR 0064): the rounded frame, the tab bar, the package table,
 * the detail strip for the package at the cursor, the activity line and the
 * key hints. Tracked packages show at once from the applist, every backend is
 * checked in parallel with a checking mark on its tab until it answers, and r
 * checks every backend again. Tab and Shift-Tab move between tabs, the pager's
 * keys move the cursor (`scroll.ts`), and q or Ctrl-C quits. A table longer
 * than its view scrolls only when the cursor would leave it, and its rule
 * says which rows are in view.
 *
 * The verbs run through the session (ADR 0054): space marks rows, u updates
 * the marked rows or the row at the cursor, U updates the tab's outdated
 * tracked packages, or on the ALL tab everything outdated, as `macup all
 * update` does, i installs, and t tracks the untracked rows or, once y
 * confirms, untracks the tracked ones. While a verb runs, the activity line opens into a
 * drawer of its output, which o shows, then scrolls, then hides
 * (`drawer.ts`), and the cursor follows the package being changed, onto the
 * ALL tab when the open tab does not hold it. s opens the search and track
 * overlay in place of the table, and ? opens the help, which lists every key
 * (`help.tsx`).
 *
 * A panel with nothing to show draws a designed state instead (`blank.tsx`,
 * #332): a short title, why, and the key that helps. The spinner turns while
 * any backend is checked, and each check has a time limit, past which its
 * tab is timed out until r checks it again. The doctor tab runs the doctor's
 * checks and shows its report (`doctor.tsx`).
 *
 * The bundles tab lists every bundle and opens one as its package table
 * (`bundles-view.tsx`, #350). There i installs, u updates and x backs out the
 * bundle at the cursor (#351). Install and back-out show their preview in
 * place of the table first: Enter runs an install, y runs a back-out (a bare
 * Enter must not delete software, ADR 0039), Escape drops it with nothing
 * run, and the preview takes every other key but q while it shows.
 *
 * a switches a tab that can track between its tracked packages and
 * everything installed, where a bullet marks the tracked rows as `list --all`
 * marks them. / filters the table by a part of the name, the filter shows in
 * the table's top rule, and Escape clears it (#331).
 *
 * What each key does in each mode, and its hint, come from the key map
 * (`keymap.ts`, ADR 0091). The key handler sends each key through its
 * `route`, and one dispatcher here carries out the action it returns.
 *
 * Every colour comes from the theme tokens through {@link sgrColor}, every
 * glyph from `GLYPHS`, and every gap from `layout.ts`, so a theme restyles
 * this surface and the command line together, and the spacing keeps one
 * rhythm.
 *
 * @module
 */

import { type ColorInput, RGBA, TextAttributes } from '@opentui/core';
import { useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { DoctorReport } from '../commands/doctor/report';
import type { Plugin } from '../plugins/types';
import { GLYPHS, type Role } from '../ui/theme';
import { visualWidth } from '../ui/width';
import {
  Blank,
  NOTHING_SELECTED,
  NO_OUTPUT,
  doctorFailed,
  doctorRunning,
  tableBlank,
} from './blank';
import { PREVIEW_CONFIRM } from './bundle-preview';
import { BUNDLE_KEYS, type BundleEntry } from './bundles';
import {
  BUNDLE_DETAIL_LINES,
  BundlePreviewBody,
  BundleStrip,
  BundleTabBody,
  bundleBodyRows,
  bundleHints,
  previewHints,
  useBundleAction,
  useBundleLoad,
  useBundleTab,
} from './bundles-view';
import { type BackendCheck, CHECKING } from './checks';
import { sgrColor } from './colors';
import { DoctorView, doctorLines, useDoctor } from './doctor';
import { type DrawerView, useDrawer } from './drawer';
import {
  CONFIRM_HINTS,
  DOCTOR_HINTS,
  DRAWER_HINTS,
  FILTER_HINTS,
  HELP_HINTS,
  HelpOverlayView,
  HintLine,
} from './help';
import { type Action, type Modal, type Mode, hints as keyMapHints, route } from './keymap';
import {
  CLIP_GAP,
  CLIP_MARK,
  COLUMN_GAP,
  FRAME_PADDING,
  GLYPH_CELLS,
  GLYPH_GAP,
  PANEL_PADDING,
  PILL_CAP,
  PILL_PADDING,
  RULE_ROWS,
  TABLE_HEAD_ROWS,
  TAB_GAP,
  TITLE_GAP,
  TITLE_PART_GAP,
  frameInner,
  panelInner,
  pillCells,
  spaces,
} from './layout';
import { SearchOverlayView, overlayHints, overlayListRows, useSearchOverlay } from './overlay';
import { PackageLine } from './package-line';
import { type Palette, Pill } from './pill';
import {
  type Activity,
  type Row,
  STATES,
  type TabMark,
  type TableView,
  type TrackedPackage,
  activity,
  canTrack,
  columnText,
  fitCell,
  fitWords,
  stateText,
  tabMark,
  tableRows,
  targetText,
} from './rows';
import { scrollKey, scrollTo, useWindow } from './scroll';
import { searchTargets } from './search';
import { type DashboardSession, type DrawerTone, RUNNING, type VerbRequest } from './session';
import {
  type ColumnId,
  type ColumnWants,
  DETAIL_ROWS,
  ROW_MARKER,
  columnWidths,
  drawerSplit,
  fitView,
  overlayRows,
  tabWindow,
} from './size';
import { ALL_TAB, BUNDLES_TAB, DOCTOR_TAB, type Tab } from './tabs';
import { isReturn, useFilterInput, useMultiSelect, useSpinner } from './widgets';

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
  /** Run the doctor's checks for the doctor tab, and resolve with its report. */
  readonly doctor: () => Promise<DoctorReport>;
  /** Read every bundle for the bundles tab. Reads only, and never fetches. */
  readonly bundles: () => Promise<readonly BundleEntry[]>;
  /** Runs the verbs, records them for the exit report, and feeds the drawer. */
  readonly session: DashboardSession;
  /** The theme's colour for each role, as SGR parameters from the theme tokens. */
  readonly colors: Readonly<Record<Role, string>>;
  /** Whether pills get rounded powerline caps (`roundPills()`). */
  readonly roundPills: boolean;
  /** Called on q or Ctrl-C. The caller tears the renderer down. */
  readonly onQuit: () => void;
}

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

/** The mark a tab that reads on its own shows: checking while it reads, failed when it failed. */
const loadMark = (reading: boolean, failed: boolean): TabMark | undefined =>
  reading ? 'checking' : failed ? 'failed' : undefined;

/** How each check mark reads after a tab's badge. */
const MARKS: Readonly<Record<TabMark, readonly [glyph: string, role: Role]>> = {
  checking: [GLYPHS.activity, 'muted'],
  failed: [GLYPHS.error, 'bad'],
  unavailable: [GLYPHS.warning, 'warning'],
  'timed-out': [GLYPHS.timeout, 'warning'],
};

/** The text after a tab's label: its badge, then its check mark. */
const badgeText = (tab: Tab, mark: TabMark | undefined, badges: boolean): string => {
  if (!badges) return '';
  const badge = tab.badge === undefined ? '' : ` ${tab.badge}`;
  return mark === undefined ? badge : `${badge} ${MARKS[mark][0]}`;
};

/** Cells one tab takes, in terminal columns: a pill's, selected or not, so the bar never moves. */
const tabCells = (tab: Tab, mark: TabMark | undefined, badges: boolean): number =>
  pillCells(visualWidth(`${tab.label}${badgeText(tab, mark, badges)}`));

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
  if (selected) return <Pill text={`${label}${badge}`} roundPills={roundPills} colors={colors} />;
  // Where a pill would be: its ends and padding as blanks, so the label and
  // the badge sit in the cells they take when the tab is selected.
  const end = spaces(PILL_CAP + PILL_PADDING);
  return (
    <>
      <span fg={colors.muted}>{`${end}${label}`}</span>
      <span fg={mark === undefined ? colors.muted : colors[MARKS[mark][1]]}>
        {`${badge}${end}`}
      </span>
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
  // A clipped bar marks each cut side with an ellipsis and a gap.
  if (start > 0 || end < tabs.length)
    [start, end] = tabWindow(cells, selected, width - 2 * CLIP_MARK);
  const parts: ReactNode[] = [];
  if (start > 0)
    parts.push(
      <span key="before" fg={colors.muted}>{`${GLYPHS.ellipsis}${spaces(CLIP_GAP)}`}</span>,
    );
  for (let i = start; i < end; i++) {
    const tab = tabs[i] as Tab;
    if (i > start) parts.push(<span key={`gap-${tab.id}`}>{spaces(TAB_GAP)}</span>);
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
    parts.push(
      <span key="after" fg={colors.muted}>{`${spaces(CLIP_GAP)}${GLYPHS.ellipsis}`}</span>,
    );
  return <text>{parts}</text>;
}

/** Each column's head. */
const HEADS: Readonly<Record<ColumnId, string>> = {
  name: 'Name',
  backend: 'Backend',
  installed: 'Installed',
  latest: 'Latest',
  pin: 'Pin',
  state: 'State',
};

/** The cells before each name in the installed view, where a bullet marks a tracked row. */
const trackedMark = (row: Row): string =>
  `${row.tracked ? GLYPHS.bullet : ' '}${spaces(GLYPH_CELLS - 1)}`;

/**
 * What one cell of `row` says, and in which role. `changing` is what its
 * state cell says while a verb works on it, and `showTracked` puts the tracked mark
 * before the name.
 */
function cell(
  row: Row,
  column: ColumnId,
  changing: string | undefined,
  showTracked: boolean,
): readonly [text: string, role: Role] {
  const pending = row.state === 'checking' ? GLYPHS.ellipsis : '';
  switch (column) {
    case 'name':
      return [showTracked ? `${trackedMark(row)}${row.name}` : row.name, 'text'];
    case 'backend':
      return [row.backend, 'muted'];
    case 'installed':
      return [row.installed ?? pending, 'muted'];
    case 'latest':
      return [row.latest ?? pending, row.state === 'outdated' ? 'good' : 'muted'];
    case 'pin':
      return [row.pin ?? '', 'info'];
    case 'state':
      return changing === undefined
        ? [stateText(row.state), STATES[row.state][2]]
        : [changing, 'accent'];
  }
}

/** The cells the longest text of each of `columns` takes over `rows`, for {@link columnWidths}. */
function columnWants(
  rows: readonly Row[],
  columns: readonly ColumnId[],
  showTracked: boolean,
): ColumnWants {
  return Object.fromEntries(
    columns.map((column) => [
      column,
      Math.max(0, ...rows.map((row) => visualWidth(cell(row, column, undefined, showTracked)[0]))),
    ]),
  );
}

function TableHead({
  columns,
  widths,
  showTracked,
  colors,
}: {
  columns: readonly ColumnId[];
  widths: Readonly<Record<ColumnId, number>>;
  showTracked: boolean;
  colors: Palette;
}): ReactNode {
  // The name's head sits over the names, past the tracked mark.
  const head = (c: ColumnId) =>
    c === 'name' && showTracked ? `${spaces(GLYPH_CELLS)}${HEADS[c]}` : HEADS[c];
  const heads = columns
    .map((c, i) => columnText(head(c), widths[c], i === columns.length - 1))
    .join('');
  return <text wrapMode="none" fg={colors.muted}>{`${spaces(ROW_MARKER)}${heads}`}</text>;
}

function TableRow({
  row,
  cursor,
  marked,
  changing,
  showTracked,
  columns,
  widths,
  colors,
}: {
  row: Row;
  cursor: boolean;
  marked: boolean;
  changing: string | undefined;
  showTracked: boolean;
  columns: readonly ColumnId[];
  widths: Readonly<Record<ColumnId, number>>;
  colors: Palette;
}): ReactNode {
  // The mark shares the cursor's marker cells, so a marked row keeps its columns in line.
  const marker = `${cursor ? GLYPHS.cursor : ' '} ${marked ? GLYPHS.mark : ' '}`;
  return (
    <text wrapMode="none">
      <span fg={colors.selection}>{fitCell(marker, ROW_MARKER)}</span>
      {columns.map((column, i) => {
        const [text, role] = cell(row, column, changing, showTracked);
        const fitted = columnText(text, widths[column], i === columns.length - 1);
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

/** What the activity line asks before t untracks `rows`. */
function confirmText(rows: readonly Row[]): string {
  const [only] = rows;
  const what = rows.length === 1 && only !== undefined ? only.name : `${rows.length} packages`;
  return `Untrack ${what}? Nothing is uninstalled.`;
}

function DetailStrip({
  row,
  width,
  colors,
}: { row: Row | undefined; width: number; colors: Palette }): ReactNode {
  if (row === undefined) {
    return (
      <Blank
        state={NOTHING_SELECTED}
        rows={DETAIL_ROWS - RULE_ROWS}
        width={width}
        indent={0}
        colors={colors}
      />
    );
  }
  const from = targetText(row);
  const where = [
    row.tracked
      ? `Tracked in the applist under ${from}`
      : `From ${from}, not tracked in the applist`,
    ...(row.pin === undefined ? [] : [`pinned at ${row.pin}`]),
  ].join(', ');
  return (
    <>
      <PackageLine row={row} colors={colors} />
      <text wrapMode="none" fg={colors.muted}>
        {fitWords(row.reason ?? where, width).trimEnd()}
      </text>
    </>
  );
}

const ACTIVITY: Readonly<Record<Activity['tone'], readonly [glyph: string, role: Role]>> = {
  checking: [GLYPHS.activity, 'muted'],
  good: [GLYPHS.success, 'good'],
  warning: [GLYPHS.warning, 'warning'],
};

/** A line of `width` cells that opens with a status glyph: the activity line, or a drawer line. */
function GlyphLine({
  glyph,
  glyphColor,
  text,
  textColor,
  width,
}: {
  glyph: string;
  glyphColor: ColorInput | undefined;
  text: string;
  textColor: ColorInput | undefined;
  width: number;
}): ReactNode {
  return (
    <text wrapMode="none">
      <span fg={glyphColor}>{`${glyph}${spaces(GLYPH_GAP)}`}</span>
      <span fg={textColor}>{fitWords(text, width - GLYPH_CELLS).trimEnd()}</span>
    </text>
  );
}

/** Words set into a panel's rule, at its left or its right end. */
interface PanelTitle {
  readonly text: string;
  readonly color: ColorInput | undefined;
  readonly align: 'left' | 'right';
}

/**
 * A panel: a rule along its top, then its content inside the panel padding,
 * `gap` blank rows below the panel above it. It takes `height` rows, or the
 * rows left over when it grows. A title sits in the rule.
 */
function Panel({
  rule,
  title,
  gap = 0,
  height,
  grow = false,
  children,
}: {
  rule: ColorInput | undefined;
  title?: PanelTitle | undefined;
  gap?: number;
  height?: number;
  grow?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <box
      {...(height === undefined ? {} : { height })}
      {...(grow ? { flexGrow: 1 } : {})}
      {...(title === undefined
        ? {}
        : {
            title: `${spaces(TITLE_GAP)}${title.text}${spaces(TITLE_GAP)}`,
            titleAlignment: title.align,
            ...(title.color === undefined ? {} : { titleColor: title.color }),
          })}
      marginTop={gap}
      flexDirection="column"
      border={['top']}
      borderColor={rule}
      paddingLeft={PANEL_PADDING}
      paddingRight={PANEL_PADDING}
    >
      {children}
    </box>
  );
}

function ActivityLine({
  line,
  spinner,
  width,
  colors,
}: { line: Activity; spinner: string | undefined; width: number; colors: Palette }): ReactNode {
  const [still, role] = ACTIVITY[line.tone];
  return (
    <GlyphLine
      glyph={spinner ?? still}
      glyphColor={colors[role]}
      text={line.text}
      textColor={colors.text}
      width={width}
    />
  );
}

/** How each drawer line reads: its leading glyph and its role. */
const DRAWER: Readonly<Record<DrawerTone, readonly [glyph: string, role: Role]>> = {
  step: [GLYPHS.arrow, 'accent'],
  stream: [' ', 'muted'],
  good: [GLYPHS.success, 'good'],
  warning: [GLYPHS.warning, 'warning'],
  bad: [GLYPHS.error, 'bad'],
};

/** What the marker of a scrolled-back drawer says after its arrow: how many lines arrived since. */
const newLinesText = (arrived: number): string =>
  arrived === 0 ? 'No new lines' : `${arrived} new ${arrived === 1 ? 'line' : 'lines'}`;

/**
 * The drawer: the lines a verb said, under a rule, the newest at the bottom,
 * `gap` blank rows below the panel above it. It follows the tail until the
 * person scrolls it back, when its last row counts the lines that arrived
 * since. While it
 * takes the scroll keys, its rule is drawn as the table's is and its title
 * carries the cursor.
 */
function Drawer({
  view,
  empty,
  focused,
  height,
  gap,
  width,
  colors,
}: {
  view: DrawerView;
  empty: boolean;
  focused: boolean;
  height: number;
  gap: number;
  width: number;
  colors: Palette;
}): ReactNode {
  const title: PanelTitle = {
    text: focused ? `${GLYPHS.cursor} Output` : 'Output',
    color: focused ? colors.selection : colors.muted,
    align: 'left',
  };
  return (
    <Panel
      rule={focused ? colors.selection : colors.muted}
      title={title}
      gap={gap}
      height={height + RULE_ROWS}
    >
      {empty ? (
        <Blank state={NO_OUTPUT} rows={height} width={width} indent={0} colors={colors} />
      ) : (
        view.rows.map((row) => {
          const [glyph, role] = DRAWER[row.tone];
          return (
            <GlyphLine
              key={`${row.line}-${row.part}`}
              glyph={row.part === 0 ? glyph : ' '}
              glyphColor={colors[role]}
              text={row.text}
              textColor={row.tone === 'stream' ? colors.muted : colors.text}
              width={width}
            />
          );
        })
      )}
      {view.back ? (
        <GlyphLine
          glyph={GLYPHS.down}
          glyphColor={colors.accent}
          text={newLinesText(view.arrived)}
          textColor={colors.accent}
          width={width}
        />
      ) : null}
    </Panel>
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
): [
  ReadonlyMap<string, BackendCheck>,
  () => void,
  (fresh: ReadonlyMap<string, BackendCheck>) => void,
] {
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
  // A verb's listing after it ran is the backend's check from then on.
  const mergeChecks = useCallback((fresh: ReadonlyMap<string, BackendCheck>) => {
    if (fresh.size > 0) setChecks((prev) => new Map([...prev, ...fresh]));
  }, []);
  return [checks, run, mergeChecks];
}

/** The whole dashboard surface. */
export function Dashboard({
  tabs: firstTabs,
  plugins,
  tracked: firstTracked,
  check,
  doctor: runDoctor,
  bundles: readBundles,
  session,
  colors,
  roundPills,
  onQuit,
}: DashboardProps): ReactNode {
  const { width, height } = useTerminalDimensions();
  const [tabs, setTabs] = useState(firstTabs);
  const [tracked, setTracked] = useState(firstTracked);
  const [selected, setSelected] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [checks, checkAgain, mergeChecks] = useChecks(plugins, check);
  const marks = useMultiSelect();
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Which panel the scroll keys move: the table, or the open drawer once o gives it them.
  const [focus, setFocus] = useState<'table' | 'drawer'>('table');
  const [helpOpen, setHelpOpen] = useState(false);
  // The tabs that show everything installed rather than what the applist tracks.
  const [installedTabs, setInstalledTabs] = useState<ReadonlySet<string>>(() => new Set());
  // The table's filter, and whether keys go to it while it is typed.
  const filter = useFilterInput();
  const [filtering, setFiltering] = useState(false);
  // A line the activity line says until the next key, and the rows an untrack waits to untrack.
  const [notice, setNotice] = useState<string | undefined>();
  const [confirming, setConfirming] = useState<readonly Row[] | undefined>();
  // The verb running now, and the row key of the package it is changing.
  const [running, setRunning] = useState<VerbRequest['verb'] | undefined>();
  const [changing, setChanging] = useState<string | undefined>();
  // The doctor's checks, and the first line of its report in view.
  const doctor = useDoctor(runDoctor);
  const [doctorTop, setDoctorTop] = useState(0);
  // The bundles tab's read, and its cursors over the bundles and an open bundle.
  const bundleLoad = useBundleLoad(readBundles);
  const bundleTab = useBundleTab(bundleLoad, plugins, checks);
  // An install or back-out's preview, while it is planned or shows. A plan
  // that fails says why on the activity line.
  const bundleAction = useBundleAction(session, plugins, setNotice);
  const previewing = bundleAction.state;
  const fit = fitView(width, height);
  const split = drawerOpen ? drawerSplit(fit.rows) : { drawer: 0, gap: 0, table: fit.rows };
  // The panels sit inside their own padding.
  const content = panelInner(width);
  const drawer = useDrawer(session, content, split.drawer);
  const scrolling = focus === 'drawer' && split.drawer > 0;
  const search = useSearchOverlay(
    session,
    plugins,
    tracked,
    (target, names) =>
      start({
        verb: 'track',
        backend: target.backend,
        names,
        ...(target.subtype === undefined ? {} : { subtype: target.subtype }),
      }),
    overlayListRows(split.table),
  );
  // The spinner turns while anything runs: a verb, a search, a backend's check or the doctor.
  const checking = [...checks.values()].some((c) => c.state === 'checking');
  const spinner = useSpinner(
    running !== undefined ||
      search.overlay?.step === 'searching' ||
      checking ||
      doctor.state.step === 'running' ||
      bundleLoad.state.step === 'loading',
    useRenderer().clock,
  );
  const theme = palette(colors);
  const tabId = tabs[selected]?.id ?? ALL_TAB;
  // The ALL tab can track when any backend can. Xcode, System and doctor cannot.
  const tracks = (backend: string): boolean =>
    plugins.some((p) => p.manifest.id === backend && canTrack(p));
  const trackable = tabId === ALL_TAB ? plugins.some(canTrack) : tracks(tabId);
  // s searches only where a backend on the tab can search and track what it finds.
  const searchable = searchTargets(plugins, tabId).length > 0;
  const view: TableView = trackable && installedTabs.has(tabId) ? 'installed' : 'tracked';
  const viewRows = tableRows(plugins, tracked, checks, tabId, view);
  const needle = filter.value.toLowerCase();
  const rows =
    needle === '' ? viewRows : viewRows.filter((r) => r.name.toLowerCase().includes(needle));
  const allRows = tableRows(plugins, tracked, checks, ALL_TAB);
  const at = Math.min(cursor, Math.max(0, rows.length - 1));
  // The table scrolls only when the cursor would leave it.
  const first = useWindow(at, split.table, rows.length);
  // The doctor tab runs its checks the first time it opens.
  const onDoctor = tabId === DOCTOR_TAB;
  const { state: doctorState, run: runDoctorAgain } = doctor;
  useEffect(() => {
    if (onDoctor && doctorState.step === 'idle') runDoctorAgain();
  }, [onDoctor, doctorState.step, runDoctorAgain]);
  // The doctor tab takes the rows the table, its head and the detail strip take.
  const doctorRows = overlayRows(fit, split.table);
  const report = doctorState.step === 'done' ? doctorLines(doctorState.report, content) : undefined;
  // The bundles tab reads its bundles the first time it opens. Its strip has
  // a line more than a backend tab's, taken from the table.
  const onBundles = tabId === BUNDLES_TAB;
  const { state: bundleState, run: readBundlesAgain } = bundleLoad;
  useEffect(() => {
    if (onBundles && bundleState.step === 'idle') readBundlesAgain();
  }, [onBundles, bundleState.step, readBundlesAgain]);
  const bundleView = bundleTab.view;
  const bundleOpen = bundleView.open !== undefined;
  const bundleArea =
    split.table +
    TABLE_HEAD_ROWS -
    (fit.detail ? BUNDLE_DETAIL_LINES - (DETAIL_ROWS - RULE_ROWS) : 0);
  const bundlePage = bundleBodyRows(bundleArea, bundleOpen);
  const bundleLength = bundleOpen ? bundleView.packages.length : bundleView.rows.length;
  const bundleFirst = useWindow(
    bundleOpen ? bundleView.packageAt : bundleView.at,
    bundlePage,
    bundleLength,
  );
  const lastTop = Math.max(0, (report?.length ?? 0) - doctorRows);
  const top = Math.min(doctorTop, lastTop);

  // Clear the filter and stop typing it, wherever the cursor is.
  const dropFilter = useCallback(() => {
    filter.clear();
    setFiltering(false);
  }, [filter.clear]);

  // Follow the package being changed: the cursor moves to its row, on the ALL
  // tab when the open tab does not hold it.
  const followAt = changing === undefined ? -1 : rows.findIndex((r) => r.key === changing);
  useEffect(() => {
    if (changing === undefined) return;
    if (followAt >= 0) setCursor(followAt);
    else if (tabId !== ALL_TAB) {
      // The filter belongs to the table it was typed on.
      dropFilter();
      setSelected(
        Math.max(
          0,
          tabs.findIndex((t) => t.id === ALL_TAB),
        ),
      );
    }
  }, [changing, followAt, tabId, tabs, dropFilter]);

  const start = (request: VerbRequest) => {
    setRunning(request.verb);
    setDrawerOpen(true);
    drawer.follow();
    marks.clear();
    void session.run(request, checks, setChanging).then((result) => {
      mergeChecks(result.checks);
      if (result.applist !== undefined) {
        setTabs(result.applist.tabs);
        setTracked(result.applist.tracked);
      }
      // A bundle verb changed the applist's bundles or state.yaml, so the tab reads them again.
      if (request.verb.startsWith('bundle-')) readBundlesAgain();
      setChanging(undefined);
      setRunning(undefined);
    });
  };

  // The rows a verb acts on: the marked rows, wherever they are and in
  // either view, or else the row at the cursor.
  const targets = (): Row[] => {
    if (marks.marked.size > 0) {
      const every = [...allRows, ...tableRows(plugins, tracked, checks, ALL_TAB, 'installed')];
      return [...new Map(every.map((r) => [r.key, r])).values()].filter((r) =>
        marks.marked.has(r.key),
      );
    }
    const row = rows[at];
    return row === undefined ? [] : [row];
  };

  // t tracks rows that are all untracked, and asks before it untracks rows
  // that are all tracked. A mark of both, or of a backend that cannot track,
  // changes nothing and says why.
  const trackOrUntrack = () => {
    const picked = targets();
    if (picked.length === 0) return;
    const untrackable = [
      ...new Set(picked.filter((r) => !tracks(r.backend)).map((r) => r.backend)),
    ];
    if (untrackable.length > 0)
      return setNotice(`Packages from ${untrackable.join(', ')} cannot be tracked`);
    const untracked = picked.filter((r) => !r.tracked).length;
    if (untracked === picked.length) return start({ verb: 'track', rows: picked });
    if (untracked > 0)
      return setNotice('Mark only tracked or only untracked packages, then press t again');
    setConfirming(picked);
  };

  const clearFilter = () => {
    dropFilter();
    setCursor(0);
  };

  // What the Dashboard shows that decides what its keys do (`keymap.ts`).
  const modal: Modal | undefined =
    search.overlay !== undefined
      ? 'overlay'
      : previewing !== undefined
        ? 'preview'
        : confirming !== undefined
          ? 'confirm'
          : filtering
            ? 'filter'
            : helpOpen
              ? 'help'
              : undefined;
  const mode: Mode = {
    ...(modal === undefined ? {} : { modal }),
    drawer: { open: drawerOpen, room: split.drawer > 0, focused: scrolling },
    tab: onBundles
      ? { kind: 'bundles' }
      : onDoctor
        ? { kind: 'doctor' }
        : { kind: 'table', trackable, searchable, view, filtered: filter.value !== '' },
    running: running !== undefined,
  };

  // Carries out what a key does in the key map.
  const dispatch = (action: Action) => {
    if (action.kind === 'quit') return onQuit();
    // A notice lasts until the next key.
    setNotice(undefined);
    switch (action.kind) {
      case 'help':
        return setHelpOpen(true);
      // o shows the drawer, then gives it the scroll keys, then hides it.
      case 'output':
        if (action.to === 'focus') return setFocus('drawer');
        return setDrawerOpen(action.to === 'open');
      case 'tab':
        setSelected((i) => (i + action.step + tabs.length) % tabs.length);
        return clearFilter();
      case 'clear-filter':
        return clearFilter();
      case 'move':
        return setCursor(scrollTo(action.move, at, rows.length, split.table));
      case 'filter':
        return setFiltering(true);
      case 'view':
        setInstalledTabs((prev) => {
          const next = new Set(prev);
          if (!next.delete(tabId)) next.add(tabId);
          return next;
        });
        return setCursor(0);
      case 'check':
        return checkAgain();
      case 'search':
        return search.open(tabId);
      case 'no-search': {
        const label = (tabs[selected]?.label ?? tabId).toUpperCase();
        return setNotice(`${label} has no search. Press s on a tab that tracks packages.`);
      }
      case 'mark': {
        const row = rows[at];
        if (row !== undefined) marks.toggle(row.key);
        return;
      }
      case 'update-all':
        if (tabId !== ALL_TAB) return start({ verb: 'update-all', backends: [tabId] });
        return start({
          verb: 'update-all',
          backends: plugins.map((p) => p.manifest.id),
          composite: true,
        });
      case 'update':
        return start({ verb: 'update', rows: targets() });
      case 'install':
        return start({ verb: 'install', rows: targets() });
      case 'track':
        return trackOrUntrack();
    }
  };

  useKeyboard((key) => {
    const action = route(mode, key);
    if (action !== undefined) return dispatch(action);
    // The layers the key map does not hold yet. The overlay takes every key
    // but Ctrl-C while it is open.
    if (search.overlay !== undefined) return search.key(key);
    // A notice lasts until the next key.
    setNotice(undefined);
    // A bundle's preview takes every key while it is planned or shows: its
    // confirm key runs it once it shows, Enter for an install and y for a
    // back-out (ADR 0039), Escape drops it, and q still quits.
    if (previewing !== undefined) {
      if (key.name === 'q') return onQuit();
      if (key.name === 'escape') return bundleAction.cancel();
      if (previewing.step !== 'preview') return;
      if (bundleAction.scroll(key, bundleArea)) return;
      const confirm = PREVIEW_CONFIRM[previewing.preview.verb];
      if (confirm === 'enter' ? isReturn(key) : key.name === confirm) {
        bundleAction.cancel();
        start(previewing.preview);
      }
      return;
    }
    // An untrack waiting to be confirmed takes the next key: y untracks, q
    // still quits, and any other key cancels.
    if (confirming !== undefined) {
      if (key.name === 'q') return onQuit();
      setConfirming(undefined);
      if (key.name === 'y') start({ verb: 'untrack', rows: confirming });
      return;
    }
    // The filter takes every key while it is typed: Return keeps it, Escape clears it.
    if (filtering) {
      const edit = filter.key(key);
      if (edit.kind === 'cancel') clearFilter();
      else if (edit.kind === 'submit') setFiltering(false);
      else setCursor(0);
      return;
    }
    // The help takes every other key while it is open: q quits, and Escape or ? closes it.
    if (helpOpen) {
      if (key.name === 'q') return onQuit();
      if (key.name === 'escape' || key.sequence === '?') setHelpOpen(false);
      return;
    }
    // While the drawer has the scroll keys, they scroll it, Escape gives them
    // back and leaves the drawer open, and o hides it.
    if (scrolling) {
      if (key.name === 'escape') return setFocus('table');
      if (key.name === 'o') {
        setFocus('table');
        return setDrawerOpen(false);
      }
      if (drawer.key(key)) return;
    }
    // The bundles tab: its own keys, r reads the bundles and checks every
    // backend again, and i, u and x act on the open bundle, else the one at
    // the cursor. One verb at a time, as on every tab.
    if (onBundles) {
      if (bundleTab.key(key, bundlePage)) return;
      if (running !== undefined) return;
      if (key.name === 'r') {
        checkAgain();
        readBundlesAgain();
        return;
      }
      if (key.shift || !Object.hasOwn(BUNDLE_KEYS, key.name)) return;
      const verb = BUNDLE_KEYS[key.name as keyof typeof BUNDLE_KEYS];
      const entry = (bundleView.open ?? bundleView.rows[bundleView.at])?.entry;
      if (entry === undefined) return;
      if (verb === 'bundle-update') return start({ verb, ref: entry.ref });
      return bundleAction.open(verb, entry);
    }
    // The scroll keys move the doctor's report, and r runs its checks again.
    if (onDoctor) {
      const to = scrollKey(key, top, lastTop + 1, doctorRows);
      if (to !== undefined) return setDoctorTop(to);
      if (key.name === 'r' && doctorState.step !== 'running') runDoctorAgain();
    }
  });

  // The tab bar and the status lines sit in the frame.
  const inner = frameInner(width);
  const overlay = search.overlay !== undefined;
  const help = helpOpen && !overlay;
  const detail = fit.detail && !onDoctor && !overlay && !help;
  const hints =
    search.overlay !== undefined
      ? overlayHints(search.overlay)
      : previewing !== undefined
        ? previewHints(previewing)
        : confirming !== undefined
          ? CONFIRM_HINTS
          : filtering
            ? FILTER_HINTS
            : help
              ? HELP_HINTS
              : scrolling
                ? DRAWER_HINTS
                : onDoctor
                  ? DOCTOR_HINTS
                  : onBundles
                    ? bundleHints(bundleOpen)
                    : keyMapHints(mode);
  // The backend column only tells rows apart on the ALL tab.
  const columns = fit.columns.filter((c) => c !== 'backend' || tabId === ALL_TAB);
  const marksTracked = view === 'installed';
  // The widths fit every row the view holds, not only the ones in sight, so
  // the columns hold still while the table scrolls.
  const widths = columnWidths(columns, content, columnWants(rows, columns, marksTracked));
  // Set into the table's rule: the view when it is everything installed, with
  // what its bullet means, the filter, and where the table is in a list
  // longer than its view.
  const titleParts =
    help || overlay
      ? []
      : onDoctor
        ? report !== undefined && report.length > doctorRows
          ? [`${top + 1}${GLYPHS.range}${top + doctorRows} of ${report.length}`]
          : []
        : onBundles
          ? bundleLength > bundlePage
            ? [`${bundleFirst + 1}${GLYPHS.range}${bundleFirst + bundlePage} of ${bundleLength}`]
            : []
          : [
              ...(marksTracked ? [`All installed, ${GLYPHS.bullet} tracked`] : []),
              ...(filtering || filter.value !== '' ? [`/${filter.value}`] : []),
              ...(rows.length > split.table
                ? [`${first + 1}${GLYPHS.range}${first + split.table} of ${rows.length}`]
                : []),
            ];
  const changingText =
    running === undefined ? undefined : `${spinner} ${RUNNING[running]}${GLYPHS.ellipsis}`;
  // The activity line shows the newest line the verb said, the drawer the ones before it.
  const { newest } = drawer;
  const activityLine: Activity =
    running === undefined
      ? activity(checks, allRows)
      : { tone: 'checking', text: newest?.text ?? `${RUNNING[running]}${GLYPHS.ellipsis}` };
  const shownActivity: Activity =
    confirming !== undefined
      ? { tone: 'warning', text: confirmText(confirming) }
      : notice !== undefined
        ? { tone: 'warning', text: notice }
        : activityLine;

  return (
    <box
      width="100%"
      height="100%"
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={theme.muted}
      paddingLeft={FRAME_PADDING}
      paddingRight={FRAME_PADDING}
    >
      <TabBar
        tabs={tabs}
        marks={tabs.map((t) =>
          t.id === DOCTOR_TAB
            ? loadMark(doctorState.step === 'running', doctorState.step === 'failed')
            : t.id === BUNDLES_TAB
              ? loadMark(bundleState.step === 'loading', bundleState.step === 'failed')
              : tabMark(t.id, checks),
        )}
        selected={selected}
        width={inner}
        badges={fit.badges}
        roundPills={roundPills}
        colors={theme}
      />
      <Panel
        rule={scrolling ? theme.muted : theme.selection}
        title={
          titleParts.length === 0
            ? undefined
            : {
                text: titleParts.join(spaces(TITLE_PART_GAP)),
                // While the filter is typed, the rule's words take the cursor's colour.
                color: filtering ? theme.selection : theme.muted,
                align: 'right',
              }
        }
        grow
      >
        {help ? (
          // The help has the table's rows, its head's, and the detail strip's it hides.
          <HelpOverlayView
            rows={overlayRows(fit, split.table)}
            width={content}
            roundPills={roundPills}
            colors={theme}
          />
        ) : overlay ? (
          <SearchOverlayView
            search={search}
            tracked={tracked}
            spinner={spinner}
            rows={split.table}
            width={content}
            roundPills={roundPills}
            colors={theme}
          />
        ) : onBundles && previewing !== undefined ? (
          <BundlePreviewBody
            state={previewing}
            rows={bundleArea}
            width={content}
            spinner={spinner}
            colors={theme}
          />
        ) : onBundles ? (
          <BundleTabBody
            load={bundleState}
            view={bundleView}
            first={bundleFirst}
            rows={bundleArea}
            width={content}
            spinner={spinner}
            roundPills={roundPills}
            colors={theme}
          />
        ) : onDoctor ? (
          report !== undefined ? (
            <DoctorView lines={report} top={top} rows={doctorRows} colors={theme} />
          ) : (
            <Blank
              state={
                doctorState.step === 'failed'
                  ? doctorFailed(doctorState.reason)
                  : doctorRunning(spinner)
              }
              rows={doctorRows}
              width={content}
              indent={0}
              colors={theme}
            />
          )
        ) : (
          <>
            <TableHead
              columns={columns}
              widths={widths}
              showTracked={marksTracked}
              colors={theme}
            />
            {rows.length === 0 ? (
              <Blank
                state={tableBlank({
                  tab: tabId,
                  checks,
                  tracks: tabId !== ALL_TAB && tracks(tabId),
                  view,
                  filter: viewRows.length > 0 ? filter.value : undefined,
                  trackable,
                  searchable,
                  spinner,
                })}
                rows={split.table}
                width={content}
                indent={ROW_MARKER}
                colors={theme}
              />
            ) : (
              rows
                .slice(first, first + split.table)
                .map((row, i) => (
                  <TableRow
                    key={row.key}
                    row={row}
                    cursor={first + i === at}
                    marked={marks.marked.has(row.key)}
                    changing={row.key === changing ? changingText : undefined}
                    showTracked={marksTracked}
                    columns={columns}
                    widths={widths}
                    colors={theme}
                  />
                ))
            )}
          </>
        )}
      </Panel>
      {detail && onBundles ? (
        <Panel rule={theme.muted} gap={fit.gap} height={RULE_ROWS + BUNDLE_DETAIL_LINES}>
          <BundleStrip view={bundleView} width={content} colors={theme} />
        </Panel>
      ) : detail ? (
        <Panel rule={theme.muted} gap={fit.gap} height={DETAIL_ROWS}>
          <DetailStrip row={rows[at]} width={content} colors={theme} />
        </Panel>
      ) : null}
      {split.drawer > 0 ? (
        <Drawer
          view={drawer.view}
          empty={drawer.empty}
          focused={scrolling}
          height={split.drawer}
          gap={split.gap}
          width={content}
          colors={theme}
        />
      ) : null}
      <ActivityLine
        line={shownActivity}
        spinner={shownActivity.tone === 'checking' ? spinner : undefined}
        width={inner}
        colors={theme}
      />
      <HintLine hints={hints} width={inner} colors={theme} />
    </box>
  );
}
