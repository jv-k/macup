/**
 * The dashboard (ADR 0064, #445): the top bar of tabs, then the cards, the
 * package card and the Selected card for the package at the cursor, then the
 * activity line and the key hints. The cards are the only borders (`card.tsx`).
 * Tracked packages show at once from the applist, every backend is checked in
 * parallel with a checking mark on its tab until it answers, and r checks
 * every backend again. Tab, Shift-Tab and 1 to 9 move between tabs, the
 * pager's keys move the cursor (`scroll.ts`), and q or Ctrl-C quits. A table
 * longer than its view scrolls only when the cursor would leave it, and its
 * card's scroll track shows which rows are in view.
 *
 * The mouse does what the keys do (#445): a click opens a tab, moves the
 * cursor to a row, picks a half of the section control or runs a hint's key,
 * a double click on a row runs its verb (`primaryAction`), and the wheel or a
 * drag on the scroll thumb moves the package card's view.
 *
 * The verbs run through the session (ADR 0054): space marks rows, u updates
 * the marked rows or the row at the cursor, U updates the tab's outdated
 * tracked packages, or on the ALL tab everything outdated, as `macup all
 * update` does, i installs, and t tracks the untracked rows or, once y
 * confirms, untracks the tracked ones. While a verb runs, the activity line opens into a
 * drawer of its output, which o shows, then scrolls, then hides
 * (`drawer.ts`), and the cursor follows the package being changed, onto the
 * ALL tab when the open tab does not hold it. s opens the search and track
 * overlay in place of the table, and ? opens the Help window, which lists
 * every key.
 *
 * A card with nothing to show draws a designed state instead (`blank.tsx`,
 * #332): a short title, why, and the key that helps. The spinner turns while
 * any backend is checked, and each check has a time limit, past which its
 * tab is timed out until r checks it again.
 *
 * Floating windows sit above it all (#446, `windows.tsx`): the loading card
 * while the first checks run, which closes by itself once every plugin has
 * answered, Doctor on D, System on S, About on A, Help on ?, and Update,
 * which u and U open with the run's output. The top bar's buttons open
 * Doctor, System and About too. Only the window on top takes keys, and esc,
 * q or a click outside it closes it. The Actions menu on enter, and Update
 * all's and Uninstall's confirm dialogs, float on the same layer (#536,
 * `dialog.tsx`), and esc or a click outside closes them too. Inside the menu
 * r reinstalls and d asks before it uninstalls (#534).
 *
 * The first-run wizard floats above everything when bare `macup` finds no
 * applist at the default path (#673, ADR 0096, `wizard-view.tsx`). It takes
 * every key until it ends: its finish writes the applist and installs the
 * ticked bundles in the Update window, then the ALL tab shows the new tracked
 * rows, and its skip writes an empty applist. `macup setup` opens it over
 * an applist on disk (#674): its finish merges into it, and its skip leaves
 * it as it is.
 *
 * The top bar's Refresh button, or Alt with R, opens a menu of two entries
 * (#677, `rescan.ts`): Check for updates checks again as alt+r does, and
 * Rescan for new packages opens the wizard's Scan step in a window of its
 * own, over the Dashboard's plugins that track packages, showing only what
 * the applist does not track yet. Its enter tracks the accepted lists, merged
 * as `init` merges, and the ALL tab shows the new rows. While a verb or a
 * check runs, the button and both entries are faint and take no click or key.
 *
 * As the Dashboard opens it asks once whether a newer macup is out (ADR
 * 0098, `self-update.ts`). When one is, the top bar shows an Update macup
 * button in the warning colour, the theme's orange, before Refresh. The
 * button, or Alt with M, opens a dialog that asks first, and yes runs the
 * self-update in the Update window. Once it has updated, the button goes,
 * and the Dashboard open now stays on the old version until it is opened
 * again. While a verb runs the button is faint.
 *
 * The bundles tab lists every bundle and opens one as its package table
 * (`bundles-view.tsx`, #350). There i installs, u updates and x backs out the
 * bundle at the cursor (#351). Install and back-out show their preview in
 * place of the table first: Enter runs an install, y runs a back-out (a bare
 * Enter must not delete software, ADR 0039), Escape drops it with nothing
 * run, and the preview takes every other key but q while it shows.
 *
 * Alt with a, or the section control in the package card's header, switches
 * a tab that can track between its tracked packages and everything
 * installed, where a bullet marks the tracked rows as `list --all` marks
 * them. Typing filters the table, or the bundle table, by a part of the name
 * at once (#331, #558): the filter shows in the card's header, Backspace
 * edits it, and Escape clears it.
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

import {
  type ColorInput,
  type KeyEvent,
  type MouseEvent,
  RGBA,
  TextAttributes,
} from '@opentui/core';
import { useKeyboard, useRenderer, useTerminalDimensions } from '@opentui/react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { DoctorReport } from '../commands/doctor/report';
import type { Plugin } from '../plugins/types';
import { GLYPHS, type Role, type ThemeName } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { actionsFor, primaryAction } from './actions';
import { Blank, NOTHING_SELECTED, NO_OUTPUT, blankRows, tableBlank } from './blank';
import { ABOUT } from './brand';
import type { BundleEntry } from './bundles';
import {
  BUNDLE_DETAIL_LINES,
  BundlePreviewBody,
  BundleSide,
  BundleTabBody,
  bundleBodyRows,
  bundleSideCells,
  bundleStrip,
  useBundleAction,
  useBundleLoad,
  useBundleTab,
} from './bundles-view';
import { Card, SelectedCard, type SelectedRows, scrollable } from './card';
import { type BackendCheck, CHECKING } from './checks';
import type { CopyOutcome } from './clipboard';
import { sgrColor } from './colors';
import {
  ActionsMenu,
  SelfUpdateDialog,
  SkipSetupDialog,
  UninstallDialog,
  UpdateAllDialog,
} from './dialog';
import { LinesView, doctorWindowLines, systemLines, useDoctor } from './doctor';
import { type DrawerView, useDrawer } from './drawer';
import { HintLine } from './help';
import {
  type InfoCache,
  hasInfo,
  infoCells,
  infoDocks,
  infoLines,
  infoWindowRows,
  loadInfo,
} from './info';
import {
  type Action,
  BUTTON_KEYS,
  INFO_KEY,
  type Modal,
  type Mode,
  REFRESH_KEY,
  SELF_UPDATE_KEY,
  SUBTYPE_KEY,
  WINDOW_KEYS,
  type WindowId,
  actionKey,
  altCap,
  altHeld,
  helpGroups,
  hintKey,
  isModifier,
  hints as keyMapHints,
  refreshKey,
  refreshes,
  route,
  selfUpdates,
} from './keymap';
import {
  ACTIVITY_ROWS,
  CARD_BORDER,
  CARD_BORDER_ROWS,
  CARD_FRAME_CELLS,
  CARD_HEADER_ROWS,
  CARD_PADDING,
  CONTROL_GAP,
  DIVIDER_ROWS,
  DOUBLE_CLICK_MS,
  GLYPH_CELLS,
  GLYPH_GAP,
  HINT_ROWS,
  INFO_GAP,
  LABEL_GAP,
  PLUGIN_COUNT_MIN_WIDTH,
  SCREEN_PADDING,
  TABLE_HEAD_ROWS,
  TAG_GAP,
  TAG_PADDING,
  TITLE_GAP,
  WHEEL_ROWS,
  cardInner,
  screenInner,
  spaces,
} from './layout';
import { SearchOverlayView, overlayListRows, useSearchOverlay } from './overlay';
import { PackageLine } from './package-line';
import type { Palette } from './pill';
import {
  CentrePill,
  CrumbBar,
  FOLDER_ROWS,
  FilterPill,
  FolderTabs,
  HeadText,
  InfoTab,
  SelectedChip,
  filterPillCells,
  selectedChipCells,
} from './proto-folder';
import { type RefreshId, refreshEntries } from './rescan';
import { RescanWindow, useRescan } from './rescan-view';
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
  rowTags,
  stateText,
  tabMark,
  tableRows,
  targetText,
} from './rows';
import { scrollTo, useMovableWindow } from './scroll';
import { cursorInView, topForDrag } from './scrollbar';
import { highlighted, searchTargets } from './search';
import { type MacupUpdate, SELF_UPDATE_LABEL } from './self-update';
import {
  type DashboardSession,
  type DrawerLine,
  type DrawerTone,
  type InfoSubject,
  RUNNING,
  type VerbRequest,
  canRemove,
} from './session';
import {
  type ColumnId,
  type ColumnWants,
  DETAIL_LINES,
  DETAIL_ROWS,
  ROW_MARKER,
  bigWindowBox,
  centredBox,
  columnWidths,
  drawerSplit,
  fitView,
  innerCells,
  overlayRows,
  pagerRows,
  windowInner,
} from './size';
import type { StarOutcome } from './star';
import { HeaderButton, Segments, TabBar, headerButtonCells, segmentCells } from './tab-bar';
import { ALL_TAB, BUNDLES_TAB, type Tab } from './tabs';
import { useThemeCycle } from './theme-cycle';
import { ThemeFlash } from './theme-flash';
import { useFilterInput, useMultiSelect, useSpinner } from './widgets';
import {
  type WindowLine,
  helpWindowLines,
  layoutLines,
  placeLabel,
  plainText,
  updateWindowLines,
} from './window-lines';
import {
  AboutWindow,
  FloatingWindow,
  LoadingCard,
  type LoadingLine,
  type PagerStatus,
  PagerWindow,
  SystemWindow,
  WindowButton,
  smallWindowWidth,
  windowButtonCells,
} from './windows';
import { type WizardKey, scanning, skipQuestion, wizardBusy } from './wizard';
import { WizardWindow, useWizard } from './wizard-view';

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
  /** Run the doctor's checks for the Doctor and System windows, and resolve with its report. */
  readonly doctor: () => Promise<DoctorReport>;
  /** Put a finished update's output on the clipboard (`clipboard.ts`). */
  readonly copy: (text: string) => Promise<CopyOutcome>;
  /** Open macup's GitHub page from About's Star on GitHub button (`star.ts`, #564). */
  readonly star: () => Promise<StarOutcome>;
  /**
   * Ask whether a newer macup is out, once, as the Dashboard opens (ADR
   * 0098). Resolves undefined when none is or the check fails, and never
   * rejects. Absent, the Dashboard never asks.
   */
  readonly selfUpdate?: () => Promise<MacupUpdate | undefined>;
  /** Read every bundle for the bundles tab. Reads only, and never fetches. */
  readonly bundles: () => Promise<readonly BundleEntry[]>;
  /** Runs the verbs, records them for the exit report, and feeds the drawer. */
  readonly session: DashboardSession;
  /** The theme the Dashboard opens in, which c and C step from (#535). */
  readonly theme: ThemeName;
  /** A theme's colour for each role, as SGR parameters from the theme tokens. */
  readonly colorsFor: (theme: ThemeName) => Readonly<Record<Role, string>>;
  /**
   * Save the theme c or C picked as the applist's `ui.theme` (#535). Absent
   * when `--theme` chose the run's theme, so a pick lasts for this run only.
   */
  readonly saveTheme?: (theme: ThemeName) => Promise<void>;
  /** Whether the terminal takes no colour, as under `NO_COLOR`, so every theme draws as mono. */
  readonly plain?: boolean;
  /** Whether pills get rounded powerline caps (`roundPills()`). */
  readonly roundPills: boolean;
  /** Called on q or Ctrl-C. The caller tears the renderer down. */
  readonly onQuit: () => void;
  /**
   * The first-run wizard, open over the Dashboard from the first frame, and
   * the applist it writes (#673), and whether that applist is on disk
   * already, as when `macup setup` opens it (#674). Absent, the Dashboard
   * opens as it is.
   */
  readonly wizard?: { readonly applistPath: string; readonly existing?: boolean };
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
  // A scheme that paints its own background gives its body text for it (#446).
  if (out.screen !== undefined && out.ink !== undefined) out.text = out.ink;
  return out as Palette;
}

/**
 * The top bar's window buttons in the order it draws them (#533), and the
 * key each sends when clicked, as the key map routes it. A narrow bar shows
 * the keys alone, and keeps them in {@link WINDOW_BUTTONS_KEPT} order.
 */
const WINDOW_BUTTONS = [
  // Shown only while a newer macup is out (ADR 0098).
  [SELF_UPDATE_LABEL, SELF_UPDATE_KEY],
  ['Refresh', REFRESH_KEY],
  ['Info', INFO_KEY],
  ['Doctor', WINDOW_KEYS.doctor],
  ['System', WINDOW_KEYS.system],
  ['Help', WINDOW_KEYS.help],
  ['About', WINDOW_KEYS.about],
] as const satisfies readonly (readonly [label: string, cap: string])[];

/**
 * The order a narrow top bar keeps its buttons in, the one kept longest
 * first: Doctor stays, then Update macup while it shows (ADR 0098), Info
 * drops first, then Refresh (#497, #677).
 */
const WINDOW_BUTTONS_KEPT: readonly (typeof WINDOW_BUTTONS)[number][0][] = [
  'Doctor',
  SELF_UPDATE_LABEL,
  'System',
  'Help',
  'About',
  'Refresh',
  'Info',
];

/** How long Copy to clipboard reads `✔ Copied` after it copies, in milliseconds. */
const COPIED_MS = 2000;

/** What a click on the skip question's buttons sends the wizard, as its keys do (#673). */
const KEY_YES: WizardKey = { name: 'y' };
const KEY_NO: WizardKey = { name: 'n' };

/** The verbs whose run opens in the Update window rather than the drawer (#446). */
const UPDATE_VERBS: ReadonlySet<VerbRequest['verb']> = new Set([
  'update',
  'update-all',
  'bundle-update',
  'setup',
  'self-update',
]);

/** A check's line in the loading card: its glyph and role, and what it says. */
function loadingLine(
  check: BackendCheck | undefined,
  ms: number | undefined,
  spinner: string,
): Pick<LoadingLine, 'glyph' | 'role' | 'text'> {
  switch (check?.state) {
    case undefined:
    case 'checking':
      return { glyph: spinner, role: 'accent', text: 'Checking' };
    case 'loaded':
      return { glyph: GLYPHS.success, role: 'good', text: ms === undefined ? 'Done' : took(ms) };
    case 'unavailable':
      return { glyph: GLYPHS.unmarked, role: 'muted', text: withTime(check.reason, ms) };
    case 'timed-out':
      return { glyph: GLYPHS.timeout, role: 'warning', text: withTime(check.reason, ms) };
    case 'failed':
      return { glyph: GLYPHS.error, role: 'bad', text: withTime(check.reason, ms) };
  }
}

/** A check's time, as the loading card shows it: `2.1 s`. */
const took = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** A check's time, then what it came to: `30.0 s  Timed out after 30 s`. */
const withTime = (reason: string, ms: number | undefined): string =>
  ms === undefined ? reason : `${took(ms)}${spaces(LABEL_GAP)}${reason}`;

/** The marker a tab that reads on its own shows: checking while it reads, and none after. */
const loadMark = (reading: boolean): TabMark | undefined =>
  reading ? { kind: 'checking' } : undefined;

/** A list's place, as a card's title shows it: `12–30 / 214`. */
const counter = (from: number, to: number, of: number): string =>
  `${from}${GLYPHS.range}${to} / ${of}`;

/** Each column's head. */
const HEADS: Readonly<Record<ColumnId, string>> = {
  name: 'Name',
  backend: 'Plugin',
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
 * state cell says while a verb works on it, `showTracked` puts the tracked mark
 * before the name, and `short` keeps only the state's glyph.
 */
function cell(
  row: Row,
  column: ColumnId,
  changing: string | undefined,
  showTracked: boolean,
  short = false,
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
      if (short)
        return changing === undefined
          ? [STATES[row.state][0], STATES[row.state][2]]
          : [[...changing][0] ?? '', 'accent'];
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
  short: boolean,
): ColumnWants {
  return Object.fromEntries(
    columns.map((column) => [
      column,
      Math.max(
        0,
        ...rows.map((row) => visualWidth(cell(row, column, undefined, showTracked, short)[0])),
      ),
    ]),
  );
}

function TableHead({
  columns,
  widths,
  showTracked,
  short,
  colors,
}: {
  columns: readonly ColumnId[];
  widths: Readonly<Record<ColumnId, number>>;
  showTracked: boolean;
  short: boolean;
  colors: Palette;
}): ReactNode {
  // The name's head sits over the names, past the tracked mark. A State
  // column cut to its glyph has no room for its head.
  const head = (c: ColumnId) =>
    c === 'name' && showTracked
      ? `${spaces(GLYPH_CELLS)}${HEADS[c]}`
      : c === 'state' && short
        ? ''
        : HEADS[c];
  const heads = columns
    .map((c, i) => columnText(head(c), widths[c], i === columns.length - 1))
    .join('');
  return <HeadText text={`${spaces(ROW_MARKER)}${heads}`} colors={colors} />;
}

function TableRow({
  row,
  cursor,
  marked,
  changing,
  showTracked,
  short,
  columns,
  widths,
  colors,
  onPress,
}: {
  row: Row;
  cursor: boolean;
  marked: boolean;
  changing: string | undefined;
  showTracked: boolean;
  short: boolean;
  columns: readonly ColumnId[];
  widths: Readonly<Record<ColumnId, number>>;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  // The mark shares the cursor's marker cells, so a marked row keeps its columns in line.
  const marker = `${cursor ? GLYPHS.cursor : ' '} ${marked ? GLYPHS.marked : ' '}`;
  // The cursor row is a bar across the card, where the theme has one (#446).
  const bar = cursor ? colors.cursorRow : undefined;
  return (
    <box height={1} flexShrink={0} {...(bar === undefined ? {} : { backgroundColor: bar })}>
      <text wrapMode="none" onMouseDown={onPress}>
        <span fg={colors.selection}>{fitCell(marker, ROW_MARKER)}</span>
        {columns.map((column, i) => {
          const [text, role] = cell(row, column, changing, showTracked, short);
          const fitted = columnText(text, widths[column], i === columns.length - 1);
          // PROTOTYPE H: an outdated row points from its installed version to the latest.
          const latest = cell(row, 'latest', changing, showTracked, short)[0];
          if (
            column === 'installed' &&
            latest !== '' &&
            columns.includes('latest') &&
            visualWidth(text) + 3 <= widths[column]
          ) {
            const w = widths[column];
            return (
              <span key={column}>
                <span fg={colors[role]}>{fitted.slice(0, w - 2)}</span>
                <span fg={colors.warning}>{`${GLYPHS.arrow} `}</span>
              </span>
            );
          }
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
    </box>
  );
}

/** The other button of a dialog's two. */
const other = (focus: 0 | 1): 0 | 1 => (focus === 0 ? 1 : 0);

/** What the activity line asks before t untracks `rows`. */
function confirmText(rows: readonly Row[]): string {
  const [only] = rows;
  const what = rows.length === 1 && only !== undefined ? only.name : `${rows.length} packages`;
  return `Untrack ${what}?`;
}

/**
 * The rows of the Selected card: the package line for the row at the cursor
 * as the head, then its facts as tags on the faint fill (`rowTags`), as many
 * as fit, and a failed check's reason after them.
 */
function detailStrip({
  row,
  marked,
  width,
  colors,
}: { row: Row | undefined; marked: number; width: number; colors: Palette }): SelectedRows {
  if (row === undefined) {
    return blankRows({ state: NOTHING_SELECTED, rows: DETAIL_LINES, width, indent: 0, colors });
  }
  const pad = spaces(TAG_PADDING);
  let room = width;
  const tags: ReactNode[] = [];
  // PROTOTYPE H: the marked count no longer shows here.
  for (const [word, role] of rowTags(row, 0)) {
    const cells = visualWidth(word) + 2 * TAG_PADDING + (tags.length > 0 ? TAG_GAP : 0);
    if (cells > room) break;
    room -= cells;
    tags.push(
      <span key={word}>
        {tags.length > 0 ? spaces(TAG_GAP) : ''}
        <span fg={colors[role]} bg={colors.pillMuted} attributes={TextAttributes.BOLD}>
          {`${pad}${word}${pad}`}
        </span>
      </span>,
    );
  }
  const reason = row.reason === undefined ? '' : fitWords(` ${row.reason}`, room).trimEnd();
  return {
    head: <PackageLine row={row} colors={colors} />,
    rest: (
      <text wrapMode="none">
        {tags}
        <span fg={colors.muted}>{reason}</span>
      </text>
    ),
  };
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
 * The drawer: a card of the lines a verb said, the newest at the bottom,
 * `gap` blank rows below the card above it. It follows the tail until the
 * person scrolls it back, when its last row counts the lines that arrived
 * since. While it
 * takes the scroll keys, it is the focused card and its title carries the
 * cursor. Its scroll track shows where the view is in what it keeps, and the
 * wheel or a drag on the thumb scrolls it, as the package card (#543).
 */
function Drawer({
  view,
  empty,
  focused,
  height,
  gap,
  width,
  colors,
  onView,
}: {
  view: DrawerView;
  empty: boolean;
  focused: boolean;
  height: number;
  gap: number;
  width: number;
  colors: Palette;
  /** The wheel or a drag on the thumb moved the view to start at row `from` (#543). */
  onView: (from: number) => void;
}): ReactNode {
  return (
    <Card
      title={focused ? `${GLYPHS.cursor} Output` : 'Output'}
      focused={focused}
      rows={height}
      gap={gap}
      {...scrollable(
        { length: view.length, size: view.size, first: view.first, offset: 0 },
        onView,
      )}
      colors={colors}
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
    </Card>
  );
}

/**
 * Every backend's check, started together, and a function that starts them
 * all again. A check that answers after a newer round started is dropped, so
 * a slow first answer never overwrites a fresh checking state. Each answer's
 * time since its round started, in milliseconds by `clock`, is kept for the
 * loading card.
 */
function useChecks(
  plugins: readonly Plugin[],
  check: DashboardProps['check'],
  clock: { now(): number },
): [
  ReadonlyMap<string, BackendCheck>,
  () => void,
  (fresh: ReadonlyMap<string, BackendCheck>) => void,
  ReadonlyMap<string, number>,
] {
  const allChecking = useCallback(
    () => new Map(plugins.map((p): [string, BackendCheck] => [p.manifest.id, CHECKING])),
    [plugins],
  );
  const [checks, setChecks] = useState(allChecking);
  const [times, setTimes] = useState<ReadonlyMap<string, number>>(() => new Map());
  const round = useRef(0);
  const run = useCallback(() => {
    const mine = ++round.current;
    const started = clock.now();
    setChecks(allChecking());
    setTimes(new Map());
    for (const plugin of plugins) {
      void check(plugin).then((outcome) => {
        if (round.current !== mine) return;
        setChecks((prev) => new Map(prev).set(plugin.manifest.id, outcome));
        setTimes((prev) => new Map(prev).set(plugin.manifest.id, clock.now() - started));
      });
    }
  }, [plugins, check, allChecking, clock]);
  useEffect(() => run(), [run]);
  // A verb's listing after it ran is the backend's check from then on.
  const mergeChecks = useCallback((fresh: ReadonlyMap<string, BackendCheck>) => {
    if (fresh.size > 0) setChecks((prev) => new Map([...prev, ...fresh]));
  }, []);
  return [checks, run, mergeChecks, times];
}

/**
 * What a run said, from the moment `start` is called, for the Update window.
 * Lines said before it, or after `stop`, are not kept.
 */
function useRunLog(session: DashboardSession): {
  readonly said: readonly DrawerLine[];
  start(): void;
  stop(): void;
} {
  const [said, setSaid] = useState<readonly DrawerLine[]>([]);
  const recording = useRef(false);
  useEffect(
    () =>
      session.listen((line) => {
        if (recording.current) setSaid((prev) => [...prev, line]);
      }),
    [session],
  );
  const start = useCallback(() => {
    recording.current = true;
    setSaid([]);
  }, []);
  const stop = useCallback(() => {
    recording.current = false;
  }, []);
  return { said, start, stop };
}

/** The whole dashboard surface. */
// PROTOTYPE H: the Display card's border and row, and a round button's two end caps.
const PROTO_DISPLAY_ROWS = CARD_BORDER_ROWS + CARD_HEADER_ROWS;
const ROUND_CAP_CELLS = 2;
// PROTOTYPE H: the shortcuts bar shown by Alt sits over the cards, under any window.
const PROTO_KEYS_Z = 10;
// PROTOTYPE H: what the run window's title calls each verb once it ends.
const RUN_NOUN: Readonly<Record<VerbRequest['verb'], string>> = {
  install: 'Install',
  update: 'Update',
  'update-all': 'Update',
  reinstall: 'Reinstall',
  track: 'Track',
  untrack: 'Untrack',
  uninstall: 'Uninstall',
  'bundle-install': 'Install',
  'bundle-update': 'Update',
  'bundle-uninstall': 'Back out',
  setup: 'Setup',
  rescan: 'Rescan',
  'self-update': 'Update',
};
// PROTOTYPE H: the cells the Display card keeps for the activity beside a long filter.
const PROTO_ACTIVITY_ROOM = 36;
// PROTOTYPE H: the Actions row (one row, no card) takes fewer rows than
// the Selected card did, and the table and bundles take the rest.
const PROTO_BOTTOM_GAIN = DETAIL_ROWS - CARD_HEADER_ROWS;
// PROTOTYPE H: what an Actions button does, which the colour schemes read.
type ProtoKind = 'add' | 'bulk' | 'remove' | 'neutral';
// PROTOTYPE H: the Actions buttons' colour scheme, from MACUP_ACTION_COLORS:
// `mixed` as before, `quiet` (coloured words on the faint fill), `primary`
// (one filled button) or `risk` (a fill by what the button does).
const PROTO_SCHEME = process.env.MACUP_ACTION_COLORS ?? 'mixed';

export function Dashboard({
  tabs: firstTabs,
  plugins,
  tracked: firstTracked,
  check,
  doctor: runDoctor,
  copy,
  star,
  selfUpdate: askSelfUpdate,
  bundles: readBundles,
  session,
  theme: firstTheme,
  colorsFor,
  saveTheme,
  plain = false,
  roundPills,
  onQuit,
  wizard: firstRun,
}: DashboardProps): ReactNode {
  const { width, height } = useTerminalDimensions();
  const { clock } = useRenderer();
  const [tabs, setTabs] = useState(firstTabs);
  const [tracked, setTracked] = useState(firstTracked);
  const [selected, setSelected] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [checks, checkAgain, mergeChecks, checkTimes] = useChecks(plugins, check, clock);
  const marks = useMultiSelect();
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Which card the scroll keys move: the table, or the open drawer once o gives it them.
  const [focus, setFocus] = useState<'table' | 'drawer'>('table');
  // The floating window on top (#446): the loading card while the first checks run.
  const [shownWindow, setShownWindow] = useState<WindowId | undefined>('loading');
  // A large window's first line in view, and whether Update follows new output.
  const [windowTop, setWindowTop] = useState(0);
  const [following, setFollowing] = useState(false);
  // Whether Copy to clipboard reads `✔ Copied`.
  const [copied, setCopied] = useState(false);
  const runLog = useRunLog(session);
  // Each outdated row's versions when the update started, for its step's heading.
  const versionsAtStart = useRef<ReadonlyMap<string, string>>(new Map());
  // The tabs that show everything installed rather than what the applist tracks.
  const [installedTabs, setInstalledTabs] = useState<ReadonlySet<string>>(() => new Set());
  // The table's filter, or the bundle table's, which typing fills (#558).
  const filter = useFilterInput();
  // A line the activity line says until the next key, and the rows an untrack waits to untrack.
  const [notice, setNotice] = useState<string | undefined>();
  const [confirming, setConfirming] = useState<readonly Row[] | undefined>();
  // The Actions menu while it is open, and the entry at its cursor.
  const [menu, setMenu] = useState<{ readonly cursor: number } | undefined>();
  // The Refresh menu while it is open, and the entry at its cursor (#677).
  const [refreshMenu, setRefreshMenu] = useState<{ readonly cursor: number } | undefined>();
  // The newer macup the top bar's Update macup button offers (ADR 0098),
  // asked once as the Dashboard opens, and dropped once a self-update lands.
  const [newer, setNewer] = useState<MacupUpdate | undefined>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once, on mount.
  useEffect(() => {
    let live = true;
    void askSelfUpdate?.().then((update) => {
      if (live) setNewer(update);
    });
    return () => {
      live = false;
    };
  }, []);
  // The confirm dialog while one is open, as its key layer, and the button
  // with the focus: 0 for yes. Update all's opens on yes, and Uninstall's
  // (#534) holds the rows it removes and opens on Cancel. Untrack asks on the
  // activity line instead, through `confirming` above.
  const [dialog, setDialog] = useState<
    | { readonly kind: 'confirm-all' | 'confirm-self-update'; readonly focus: 0 | 1 }
    | { readonly kind: 'confirm-uninstall'; readonly rows: readonly Row[]; readonly focus: 0 | 1 }
    | undefined
  >();
  // The verb running now, and the row key of the package it is changing.
  const [running, setRunning] = useState<VerbRequest['verb'] | undefined>();
  const [changing, setChanging] = useState<string | undefined>();
  // Whether Alt is held, so each button, tab and menu entry shows its key (#535).
  const [alt, setAlt] = useState(false);
  // PROTOTYPE H: whether the Shortcuts button keeps the shortcuts bar shown.
  const [keysPinned, setKeysPinned] = useState(false);
  const [subtypeBy, setSubtypeBy] = useState<Readonly<Record<string, number>>>({});
  const [bundleInfoOff, setBundleInfoOff] = useState(false);
  // Whether I has shown the Info sidebar, what each row's info command came
  // to this session, and the sidebar's first line in view (#497).
  const [infoShown, setInfoShown] = useState(false);
  const [infoCache, setInfoCache] = useState<InfoCache>(() => new Map());
  const [infoTop, setInfoTop] = useState(0);
  // The theme c and C step through, and the change flashing on screen (#535).
  const themes = useThemeCycle(firstTheme, saveTheme, plain, clock, setNotice);
  // The doctor's checks, for the Doctor and System windows.
  const doctor = useDoctor(runDoctor);
  // The bundles tab's read, and its cursors over the bundles and an open bundle.
  const bundleLoad = useBundleLoad(readBundles);
  const bundleTab = useBundleTab(bundleLoad, plugins, checks, filter.value);
  // An install or back-out's preview, while it is planned or shows. A plan
  // that fails says why on the activity line.
  const bundleAction = useBundleAction(session, plugins, setNotice);
  const previewing = bundleAction.state;
  // The ALL tab's place in the bar.
  const allTab = Math.max(
    0,
    tabs.findIndex((t) => t.id === ALL_TAB),
  );
  // The first-run wizard (#673). Its finish runs the setup verb in the Update
  // window and opens the ALL tab on the new tracked rows. Its skip writes an
  // empty applist with no window, so the empty Dashboard shows, and says so
  // on the activity line when the write fails, since the wizard opens again.
  const wizardHook = useWizard(session, firstRun !== undefined, {
    finish: (groups, bundles) => {
      openTab(allTab);
      start({ verb: 'setup', groups, bundles });
    },
    skip: () => {
      setRunning('setup');
      void session
        .run({ verb: 'setup', groups: [], bundles: [] }, checks, () => {})
        .then((result) => {
          setRunning(undefined);
          if (result.applist === undefined)
            setNotice(
              'The applist was not written, so setup opens again next time. The output says why.',
            );
        });
    },
  });
  const openWizard = wizardHook.wizard;
  // The rescan the Refresh menu opens (#677). Its enter tracks the accepted
  // lists, and the ALL tab shows the new rows.
  const rescanHook = useRescan(session, (groups) => {
    openTab(allTab);
    start({ verb: 'rescan', groups });
  });
  const openRescan = rescanHook.rescan;
  const wizardTurns =
    openWizard !== undefined &&
    (wizardBusy(openWizard) || [...wizardHook.glances.values()].some((g) => g.kind === 'planning'));
  const fit = fitView(width, height);
  // PROTOTYPE H: the folder tabs' tops and labels take two rows from every
  // view, and the activity line gives its row back: it shows in Display.
  // The shortcuts bar gives its row back while it hides (it shows over the
  // bottom row while Alt is held).
  const protoRows =
    fit.rows -
    (FOLDER_ROWS - CARD_BORDER - ACTIVITY_ROWS) +
    (keysPinned || alt ? 0 : HINT_ROWS) +
    fit.barGap;
  const split = drawerOpen ? drawerSplit(protoRows) : { drawer: 0, gap: 0, table: protoRows };
  // The cards' contents sit inside their border and padding.
  const content = cardInner(width);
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
      bundleLoad.state.step === 'loading' ||
      wizardTurns ||
      (openRescan !== undefined && scanning(openRescan)),
    clock,
  );
  const theme = palette(colorsFor(themes.name));
  const tabId = tabs[selected]?.id ?? ALL_TAB;
  // The ALL tab can track when any backend can. Xcode, System and doctor cannot.
  const tracks = (backend: string): boolean =>
    plugins.some((p) => p.manifest.id === backend && canTrack(p));
  const trackable = tabId === ALL_TAB ? plugins.some(canTrack) : tracks(tabId);
  // s searches only where a backend on the tab can search and track what it finds.
  const searchable = searchTargets(plugins, tabId).length > 0;
  const view: TableView = trackable && installedTabs.has(tabId) ? 'installed' : 'tracked';
  // PROTOTYPE H: a plugin with subtypes shows one of them, or all.
  const everyViewRow = tableRows(plugins, tracked, checks, tabId, view);
  const tabSubtypes = plugins.find((p) => p.manifest.id === tabId)?.manifest.subtypes ?? [];
  const subtypeAt = tabSubtypes.length < 2 ? 0 : (subtypeBy[tabId] ?? 0) % (tabSubtypes.length + 1);
  const ofSubtype = (index: number) => {
    const kind = tabSubtypes[index - 1]?.kind;
    return kind === undefined
      ? everyViewRow
      : everyViewRow.filter((r) => r.key.split(':')[1] === kind);
  };
  const viewRows = ofSubtype(subtypeAt);
  const subtypeSegments =
    tabSubtypes.length < 2
      ? []
      : [
          { label: 'All', count: everyViewRow.length },
          ...tabSubtypes.map((s, i) => ({
            label: `${s.id.charAt(0).toUpperCase()}${s.id.slice(1)}`,
            count: ofSubtype(i + 1).length,
          })),
        ];
  const subtypeCells =
    subtypeSegments.length === 0
      ? 0
      : segmentCells(subtypeSegments) + ROUND_CAP_CELLS + CONTROL_GAP;
  const pickSubtype = (index: number) => {
    setSubtypeBy((prev) => ({ ...prev, [tabId]: index }));
    setCursor(0);
  };
  const needle = filter.value.toLowerCase();
  const rows =
    needle === '' ? viewRows : viewRows.filter((r) => r.name.toLowerCase().includes(needle));
  const allRows = tableRows(plugins, tracked, checks, ALL_TAB);
  const at = Math.min(cursor, Math.max(0, rows.length - 1));
  // The table scrolls only when the cursor would leave it.
  // PROTOTYPE H: the Display card over the table takes its border from the
  // table's rows; its own row is the one the header row had.
  const protoTable = tabId !== BUNDLES_TAB && search.overlay === undefined;
  const tableSpan = protoTable
    ? split.table - CARD_BORDER_ROWS + (fit.detail ? PROTO_BOTTOM_GAIN + fit.gap : 0)
    : split.table;
  const [first, moveView] = useMovableWindow(at, tableSpan, rows.length);
  const { state: doctorState, run: runDoctorAgain } = doctor;
  // The loading card closes by itself once every plugin has answered or run
  // out of time. Later checks show on the activity line instead.
  useEffect(() => {
    if (shownWindow === 'loading' && !checking) setShownWindow(undefined);
  }, [shownWindow, checking]);
  // The bundles tab reads its bundles the first time it opens. Its strip has
  // a line more than a backend tab's, taken from the table.
  const onBundles = tabId === BUNDLES_TAB;
  const { state: bundleState, run: readBundlesAgain } = bundleLoad;
  useEffect(() => {
    if (onBundles && bundleState.step === 'idle') readBundlesAgain();
  }, [onBundles, bundleState.step, readBundlesAgain]);
  const bundleView = bundleTab.view;
  const bundleOpen = bundleView.open !== undefined;
  // The Info sidebar shows the selection (#497, #561): the row at a package
  // table's cursor, the package at an open bundle's, or the search result
  // highlighted. `hasInfo` decides where it has something to show, once for
  // alt+I, through the mode, and the Info button alike (#597).
  // It docks where the screen has room for it and floats where it does not.
  // It works out the info command of its package, shows it, then runs it,
  // once a session for each package. A step that lands after the selection
  // moved on is dropped, and a command worked out for a package no longer
  // selected does not run (ADR 0094).
  const infoSubject: InfoSubject | undefined = onBundles
    ? previewing === undefined
      ? bundleView.packages[bundleView.packageAt]
      : undefined
    : search.overlay === undefined
      ? rows[at]
      : highlighted(search.overlay, plugins);
  const infoHere = hasInfo({
    tab: onBundles ? 'bundles' : 'table',
    searching: search.overlay !== undefined,
    selected: infoSubject !== undefined,
  });
  const infoOn = infoShown && infoHere;
  const infoDocked = infoOn && infoDocks(width);
  const infoFloats = infoOn && !infoDocked;
  const infoKey = infoOn ? infoSubject?.key : undefined;
  const currentInfoKey = useRef<string | undefined>(undefined);
  currentInfoKey.current = infoKey;
  useEffect(() => {
    if (infoKey === undefined || infoSubject === undefined || infoCache.has(infoKey)) return;
    void loadInfo(
      infoKey,
      () => session.resolveInfo(infoSubject, checks),
      () => currentInfoKey.current,
      setInfoCache,
    );
  }, [infoKey, infoSubject, infoCache, session, checks]);
  // A new package's info starts at its top.
  useEffect(() => {
    if (infoKey !== undefined) setInfoTop(0);
  }, [infoKey]);
  // The bundles tab draws no header row, so its body takes that row too.
  const bundleArea =
    split.table +
    CARD_HEADER_ROWS +
    TABLE_HEAD_ROWS +
    (fit.detail ? PROTO_BOTTOM_GAIN + fit.gap : 0);
  const bundlePage = bundleBodyRows(bundleArea);
  const bundleLength = bundleOpen ? bundleView.packages.length : bundleView.rows.length;
  const bundleAt = bundleOpen ? bundleView.packageAt : bundleView.at;
  const [bundleFirst, moveBundleView] = useMovableWindow(bundleAt, bundlePage, bundleLength);
  // The large window's lines, laid out at its width, and the part in view.
  const bigBox = bigWindowBox(width, height);
  const pageRows = pagerRows(bigBox);
  const pluginNames = plugins.map(
    (p) => tabs.find((t) => t.id === p.manifest.id)?.label ?? p.manifest.id,
  );
  const runDone = running === undefined;
  const windowLines: readonly WindowLine[] =
    shownWindow === 'doctor'
      ? doctorWindowLines(doctorState)
      : shownWindow === 'help'
        ? helpWindowLines(helpGroups(), pluginNames)
        : shownWindow === 'update'
          ? updateWindowLines(runLog.said, runDone, (key) => versionsAtStart.current.get(key))
          : [];
  const laidOut = layoutLines(windowLines, windowInner(bigBox), spinner);
  const lastWindowTop = Math.max(0, laidOut.length - pageRows);
  const windowFirst = following ? lastWindowTop : Math.min(windowTop, lastWindowTop);
  // Move the large window's view to `to`. Update follows its output again once the view reaches its end.
  const windowTo = (to: number) => {
    const top = Math.max(0, Math.min(lastWindowTop, to));
    setWindowTop(top);
    setFollowing(shownWindow === 'update' && top >= lastWindowTop);
  };

  // Follow the package being changed: the cursor moves to its row, on the ALL
  // tab when the open tab does not hold it.
  const followAt = changing === undefined ? -1 : rows.findIndex((r) => r.key === changing);
  useEffect(() => {
    if (changing === undefined) return;
    if (followAt >= 0) setCursor(followAt);
    else if (tabId !== ALL_TAB) {
      // The filter belongs to the table it was typed on.
      filter.clear();
      setSelected(allTab);
    }
  }, [changing, followAt, tabId, allTab, filter.clear]);

  const lastVerb = useRef<VerbRequest['verb']>('update');
  const start = (request: VerbRequest) => {
    setRunning(request.verb);
    // PROTOTYPE H: every verb runs in the run window, which follows its
    // output. The drawer no longer opens.
    lastVerb.current = request.verb;
    versionsAtStart.current = new Map(
      allRows.flatMap((r): [string, string][] =>
        r.installed !== undefined && r.latest !== undefined
          ? [[r.key, `${r.installed} ${GLYPHS.arrow} ${r.latest}`]]
          : [],
      ),
    );
    runLog.start();
    setCopied(false);
    setWindowTop(0);
    setFollowing(true);
    setShownWindow('update');
    drawer.follow();
    marks.clear();
    void session.run(request, checks, setChanging).then((result) => {
      mergeChecks(result.checks);
      if (result.applist !== undefined) {
        setTabs(result.applist.tabs);
        setTracked(result.applist.tracked);
      }
      // A bundle verb, even one that stopped part way, or an applist write
      // opened the next round, so the bundles tab reads its set (ADR 0093).
      if (request.verb.startsWith('bundle-') || result.applist !== undefined) readBundlesAgain();
      // The newer macup is on disk, so the button has no more to offer (ADR 0098).
      if (result.selfUpdated === true) setNewer(undefined);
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
    // PROTOTYPE H: in a bundle's Info card, the package at its cursor.
    const row =
      onBundles && bundleView.open !== undefined
        ? bundleView.packages[bundleView.packageAt]
        : rows[at];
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
      return setNotice('Mark only tracked or only untracked packages, then press alt+t again');
    setConfirming(picked);
  };

  // The Actions menu's entries for the marked rows or the row at the cursor,
  // and running one: the verbs run at once, and an untrack and an uninstall
  // ask first. A faint entry takes no key or click, and the cursor passes it.
  const removes = (backend: string): boolean =>
    plugins.some((p) => p.manifest.id === backend && canRemove(p));
  // PROTOTYPE H: a bundle's Info card holds the bundle, so its packages offer no Info entry.
  const entries = actionsFor(targets(), tracks, removes).filter(
    (e) => !(onBundles && e.id === 'info'),
  );
  const runnable = entries.flatMap((entry, i) => (entry.faint ? [] : [i]));
  const runEntry = (index: number) => {
    const entry = entries[index];
    if (entry === undefined || entry.faint) return;
    setMenu(undefined);
    if (entry.id === 'info') return setInfoShown(true);
    if (entry.id === 'untrack') return setConfirming(entry.rows);
    if (entry.id === 'uninstall')
      return setDialog({ kind: 'confirm-uninstall', rows: entry.rows, focus: 1 });
    start({ verb: entry.id, rows: entry.rows });
  };
  const uninstall = () => {
    setDialog(undefined);
    if (dialog?.kind === 'confirm-uninstall') start({ verb: 'uninstall', rows: dialog.rows });
  };

  // Check every backend again, as alt+r does, and on the bundles tab read
  // the bundles again too.
  const checkHere = () => {
    checkAgain();
    if (onBundles) readBundlesAgain();
  };

  // The Refresh menu's entries, faint while a verb or a check runs, and
  // running one (#677): the check runs as alt+r runs it on the open tab, and
  // the rescan scans every plugin on the Dashboard that tracks packages.
  const busy = !refreshes({ running: running !== undefined, checking });
  const refreshItems = refreshEntries(busy);
  const runRefresh = (id: RefreshId | undefined) => {
    setRefreshMenu(undefined);
    if (busy || id === undefined) return;
    if (id === 'rescan') return rescanHook.open(plugins.filter(canTrack).map((p) => p.manifest.id));
    checkHere();
  };

  // The tracked packages on the tab with an update, which Update all updates.
  const trackedRows = tableRows(plugins, tracked, checks, tabId, 'tracked');
  const outdated = trackedRows.filter((r) => r.state === 'outdated');
  const updateAll = () => {
    setDialog(undefined);
    if (tabId !== ALL_TAB) return start({ verb: 'update-all', backends: [tabId] });
    start({ verb: 'update-all', backends: plugins.map((p) => p.manifest.id), composite: true });
  };

  // Update macup itself, once its dialog says yes (ADR 0098).
  const selfUpdate = () => {
    setDialog(undefined);
    if (newer !== undefined && running === undefined) start({ verb: 'self-update' });
  };
  // The dialog's yes, by the dialog open.
  const dialogYes = () =>
    dialog?.kind === 'confirm-uninstall'
      ? uninstall()
      : dialog?.kind === 'confirm-self-update'
        ? selfUpdate()
        : updateAll();

  // Clear the filter, and put the table's cursor on its first row.
  const clearFilter = () => {
    filter.clear();
    setCursor(0);
  };

  // The cursor on the first row of the open list: the bundle table or the package table.
  const toFirstRow = () => (onBundles ? bundleTab.place(0) : setCursor(0));

  // Open the tab at `index`, as alt+1 to alt+9 and a click on a tab do.
  const openTab = (index: number) => {
    if (index < 0 || index >= tabs.length || index === selected) return;
    setSelected(index);
    clearFilter();
  };

  // Open a window on top (#446). Doctor and System read the doctor's checks,
  // which run the first time either opens.
  const openWindow = (id: WindowId) => {
    setShownWindow(id);
    setWindowTop(0);
    setFollowing(false);
    if ((id === 'doctor' || id === 'system') && doctorState.step === 'idle') runDoctorAgain();
  };

  // Copy the finished update's output, as plain text, and say so on its button.
  const copyRun = () => {
    void copy(plainText(windowLines)).then((outcome) => {
      if (outcome.via === 'none') return setNotice(`Could not copy the output. ${outcome.reason}`);
      setCopied(true);
      clock.setTimeout(() => setCopied(false), COPIED_MS);
    });
  };

  // Open macup's GitHub page from About, and say so when it does not open (#564).
  const starRun = () => {
    void star().then((outcome) => {
      if (!outcome.opened) setNotice(`Could not open GitHub. ${outcome.reason}`);
    });
  };

  // The window on top: one a key opened, or else Info where it floats.
  const onTop: WindowId | undefined = shownWindow ?? (infoFloats ? 'info' : undefined);
  // Close the window on top. Closing the Info window hides the sidebar too.
  const closeWindow = () =>
    shownWindow === undefined ? setInfoShown(false) : setShownWindow(undefined);

  // What the Dashboard shows that decides what its keys do (`keymap.ts`).
  // The window on top takes the keys before anything under it.
  const modal: Modal | undefined =
    openWizard !== undefined
      ? { kind: 'wizard', wizard: openWizard }
      : openRescan !== undefined
        ? { kind: 'rescan', rescan: openRescan }
        : onTop !== undefined
          ? {
              kind: 'window',
              window: { id: onTop, checking: doctorState.step === 'running', done: runDone },
            }
          : search.overlay !== undefined
            ? { kind: 'overlay', overlay: search.overlay }
            : previewing !== undefined
              ? {
                  kind: 'preview',
                  verb: previewing.step === 'preview' ? previewing.preview.verb : previewing.verb,
                  shows: previewing.step === 'preview',
                }
              : menu !== undefined
                ? { kind: 'actions' }
                : refreshMenu !== undefined
                  ? { kind: 'refresh' }
                  : dialog !== undefined
                    ? { kind: dialog.kind }
                    : confirming !== undefined
                      ? { kind: 'confirm' }
                      : undefined;
  const mode: Mode = {
    ...(modal === undefined ? {} : { modal }),
    drawer: { open: drawerOpen, room: split.drawer > 0, focused: scrolling },
    tab: onBundles
      ? {
          kind: 'bundles',
          open: bundleOpen,
          filtered: filter.value !== '',
          empty: bundleView.rows.length === 0,
        }
      : {
          kind: 'table',
          trackable,
          searchable,
          view,
          filtered: filter.value !== '',
          marked: marks.marked.size > 0,
        },
    info: infoHere,
    running: running !== undefined,
    checking,
    selfUpdate: newer !== undefined,
  };

  // Carries out what a key does in the key map. `key` is the press itself,
  // which the filter's input and the search overlay read.
  const dispatch = (action: Action, key: KeyEvent) => {
    switch (action.kind) {
      case 'quit':
        return onQuit();
      case 'open-window':
        return openWindow(action.window);
      case 'close-window':
        return closeWindow();
      // The key map offers Info only where `hasInfo` says it has something
      // to show (#561, #597).
      case 'info':
        return setInfoShown((shown) => !shown);
      case 'copy':
        return copyRun();
      case 'star':
        return starRun();
      // o shows the drawer, then gives it the scroll keys, then hides it, and
      // Escape gives the keys back and leaves it shown.
      case 'output':
        // PROTOTYPE H: the output key opens the run window, not the drawer.
        if (action.to === 'open') return setShownWindow('update');
        setFocus(action.to === 'focus' ? 'drawer' : 'table');
        if (action.to === 'close') setDrawerOpen(false);
        return;
      case 'tab':
        setSelected((i) => (i + action.step + tabs.length) % tabs.length);
        return clearFilter();
      case 'open-tab':
        return openTab(
          action.index < 0 ? tabs.findIndex((t) => t.id === BUNDLES_TAB) : action.index,
        );
      case 'theme':
        return themes.step(action.step);
      case 'move':
        return setCursor(scrollTo(action.move, at, rows.length, tableSpan));
      case 'scroll':
        if (action.pane === 'drawer') return drawer.scroll(action.move);
        if (action.pane === 'preview') return bundleAction.scroll(action.move, bundleArea);
        return windowTo(scrollTo(action.move, windowFirst, lastWindowTop + 1, pageRows));
      // A typed key or Backspace edits the filter, and Escape clears it. The
      // cursor goes back to the first row of the list the filter narrows.
      case 'type':
        filter.key(key);
        return toFirstRow();
      case 'clear-filter':
        filter.clear();
        return toFirstRow();
      case 'clear-marks':
        return marks.clear();
      case 'subtype':
        if (subtypeSegments.length === 0) return;
        return pickSubtype((subtypeAt + 1) % subtypeSegments.length);
      case 'view':
        setInstalledTabs((prev) => {
          const next = new Set(prev);
          if (!next.delete(tabId)) next.add(tabId);
          return next;
        });
        return setCursor(0);
      case 'check':
        return checkHere();
      case 'run-doctor':
        return runDoctorAgain();
      case 'search':
        return search.open(tabId);
      case 'no-search': {
        const label = (tabs[selected]?.label ?? tabId).toUpperCase();
        return setNotice(`${label} has no search. Search from a tab that tracks packages.`);
      }
      // space marks the row and moves on to the next, so a run of rows marks in one go.
      case 'mark': {
        const row = rows[at];
        if (row !== undefined) marks.toggle(row.key);
        return setCursor(scrollTo('row-down', at, rows.length, tableSpan));
      }
      // Alt with U asks first, in a dialog that lists what it will update (#445).
      case 'update-all':
        if (outdated.length === 0) return setNotice('Every tracked package here is current');
        return setDialog({ kind: 'confirm-all', focus: 0 });
      case 'confirm-all':
        return updateAll();
      case 'press-dialog':
        if (dialog?.focus === 1) return setDialog(undefined);
        return dialogYes();
      // Alt with M asks first, in a dialog that names the two versions (ADR 0098).
      case 'self-update':
        return setDialog({ kind: 'confirm-self-update', focus: 0 });
      case 'confirm-self-update':
        return selfUpdate();
      case 'dialog-focus':
        return setDialog((now) => (now === undefined ? now : { ...now, focus: other(now.focus) }));
      case 'uninstall':
        return uninstall();
      case 'cancel-dialog':
        return setDialog(undefined);
      case 'open-actions':
        if (entries.length === 0) return setNotice('Nothing to do for this row');
        return setMenu({ cursor: runnable[0] ?? -1 });
      case 'actions-move':
        return setMenu((now) => {
          if (now === undefined || runnable.length === 0) return now;
          const at = runnable.indexOf(now.cursor);
          const next = (at + action.step + runnable.length) % runnable.length;
          return { cursor: runnable[next] ?? now.cursor };
        });
      case 'actions-run':
        return runEntry(menu?.cursor ?? 0);
      case 'actions-key':
        return runEntry(entries.findIndex((e) => e.id === action.id));
      case 'actions-close':
        return setMenu(undefined);
      case 'open-refresh':
        return setRefreshMenu({ cursor: 0 });
      case 'refresh-move':
        return setRefreshMenu((now) =>
          now === undefined
            ? now
            : { cursor: (now.cursor + action.step + refreshItems.length) % refreshItems.length },
        );
      case 'refresh-run':
        return runRefresh(refreshItems[refreshMenu?.cursor ?? 0]?.id);
      case 'refresh-key':
        return runRefresh(action.id);
      case 'refresh-close':
        return setRefreshMenu(undefined);
      case 'update':
        return start({ verb: 'update', rows: targets() });
      case 'install':
        return start({ verb: 'install', rows: targets() });
      case 'track':
        return trackOrUntrack();
      case 'untrack':
        setConfirming(undefined);
        if (confirming !== undefined) start({ verb: 'untrack', rows: confirming });
        return;
      case 'cancel':
        return setConfirming(undefined);
      case 'bundle-cursor':
        return bundleTab.step(action.step, bundlePage);
      case 'read-bundles':
        return checkHere();
      case 'bundle-verb': {
        const entry = (bundleView.open ?? bundleView.rows[bundleView.at])?.entry;
        if (entry === undefined) return;
        if (action.verb === 'bundle-update') return start({ verb: action.verb, ref: entry.ref });
        return bundleAction.open(action.verb, entry);
      }
      case 'run-preview':
        if (previewing?.step !== 'preview') return;
        bundleAction.cancel();
        return start(previewing.preview);
      case 'cancel-preview':
        return bundleAction.cancel();
      case 'search-key':
        return search.key(key);
      case 'wizard-key':
        return wizardHook.key(key);
      case 'rescan-key':
        return rescanHook.key(key);
    }
  };

  // A key, or a click that sends one: a hint's (`hintKey`).
  const press = (key: KeyEvent) => {
    const action = route(mode, key);
    // A notice lasts until the next key, but for one typed into the search.
    if (action?.kind !== 'search-key') setNotice(undefined);
    if (action !== undefined) dispatch(action, key);
  };
  // Every key event says whether Alt is held, its release too. A modifier on
  // its own, which the kitty protocol sends as a key, acts as nothing (#535).
  useKeyboard(
    (key) => {
      setAlt(altHeld(key));
      if (key.eventType !== 'release' && !isModifier(key)) press(key);
    },
    { release: true },
  );

  // A click outside an overlay in the package card's place, or outside the
  // question on the activity line, closes it as Escape does. A click in the
  // package card goes no further while one is open. The Actions menu and
  // Update all's dialog float, so their backdrop closes them, and only a
  // click on the bottom bar beside its hints reaches here.
  const layered = mode.modal !== undefined;
  const closeLayer = () => {
    const esc = hintKey('esc');
    if (layered && esc !== undefined) press(esc as KeyEvent);
  };
  const keepLayer = (event: MouseEvent) => {
    const inCard = search.overlay !== undefined || previewing !== undefined;
    if (layered && inCard) event.stopPropagation();
  };

  // A click on a hint runs its key, as the key map routes it.
  const pressHint = (cap: string) => {
    const key = hintKey(cap);
    if (key !== undefined) press(key as KeyEvent);
  };
  // A click on a button sends Alt with its key, as a table needs (#558).
  const pressButton = (key: string) => pressHint(altCap(key));

  // The wheel over the package card, or a drag on its thumb, moves its view,
  // and the cursor stays in the view it lands on.
  const viewTo = (top: number) =>
    setCursor(cursorInView(at, moveView(top), tableSpan, rows.length));

  // The wheel over the bundles card moves its view, and the cursor stays in
  // the view it lands on, as on the package card (#543).
  const bundleViewTo = (top: number) =>
    bundleTab.place(cursorInView(bundleAt, moveBundleView(top), bundlePage, bundleLength));

  // A click on a row moves the cursor to it, and a second click on it soon
  // after runs its verb (`primaryAction`).
  const lastClick = useRef<{ key: string; at: number } | undefined>(undefined);
  const pressRow = (index: number) => {
    const row = rows[index];
    if (row === undefined) return;
    const now = Date.now();
    const before = lastClick.current;
    lastClick.current = { key: row.key, at: now };
    setCursor(index);
    if (before === undefined || before.key !== row.key || now - before.at > DOUBLE_CLICK_MS) return;
    lastClick.current = undefined;
    const entry = running === undefined ? primaryAction(row, tracks) : undefined;
    if (entry !== undefined) start({ verb: entry.id, rows: entry.rows });
  };

  // A click on a half of the section control shows that view.
  const pickView = (installed: boolean) => {
    if (!trackable || installed === (view === 'installed')) return;
    setInstalledTabs((prev) => {
      const next = new Set(prev);
      if (installed) next.add(tabId);
      else next.delete(tabId);
      return next;
    });
    setCursor(0);
  };

  // The top bar and the status lines sit on the screen's padding.
  const inner = screenInner(width);
  const overlay = search.overlay !== undefined;
  const detail = fit.detail && !overlay;
  const hints = keyMapHints(mode);
  // The docked Info sidebar takes its cells and its gap from the package and
  // Selected cards, and the table, an open bundle or the search results fit
  // what is left (#497, #561).
  // PROTOTYPE H: on the BUNDLES tab the Info card shows the bundle at the cursor.
  const bundleShown = bundleView.open ?? bundleView.rows[bundleView.at];
  const bundleDock =
    onBundles &&
    previewing === undefined &&
    bundleShown !== undefined &&
    !bundleInfoOff &&
    infoDocks(width);
  const docked = infoDocked || bundleDock;
  const sideCells = bundleDock ? bundleSideCells(content) : infoDocked ? infoCells(width) : 0;
  const sideRoom = docked ? sideCells + INFO_GAP : 0;
  const tableContent = content - sideRoom;
  const tableFit = docked ? fitView(width - sideRoom, height) : fit;
  // The plugin column only tells rows apart on the ALL tab, and gives its
  // cells to the table while the sidebar is open.
  const columns = tableFit.columns.filter(
    (c) => c !== 'backend' || (tabId === ALL_TAB && !infoDocked),
  );
  const marksTracked = view === 'installed';
  const short = tableFit.shortState;
  // The widths fit every row the view holds, not only the ones in sight, so
  // the columns hold still while the table scrolls.
  const widths = columnWidths(
    columns,
    tableContent,
    columnWants(rows, columns, marksTracked, short),
    short,
  );
  // The package table: a header row, the column heads, then the rows.
  const table = !overlay && !onBundles;
  // The bundles card scrolls while it lists the bundles or an open bundle's
  // packages, and not while a preview takes its place.
  const bundleList = !overlay && onBundles && previewing === undefined;
  // The package card's rows inside its border. Without the Selected card, a
  // view in the table's place takes its rows and its gap too.
  const cardRows = detail
    ? CARD_HEADER_ROWS + TABLE_HEAD_ROWS + split.table + PROTO_BOTTOM_GAIN + fit.gap
    : overlayRows(fit, split.table);
  const tableCardRows = cardRows;
  const label = (tabs[selected]?.label ?? tabId).toUpperCase();
  // The package card's title: what the card shows, and where a longer list is.
  const cardTitle = overlay
    ? 'Search'
    : onBundles
      ? `${
          bundleLength > bundlePage
            ? `Bundles ${counter(bundleFirst + 1, bundleFirst + bundlePage, bundleLength)}`
            : 'Bundles'
        }${bundleOpen || filter.value === '' ? '' : `  Filter: ${filter.value}`}`
      : tabId === ALL_TAB
        ? 'Showing from all plugins'
        : `${label} packages`;
  // The header's right end: the filter, the two update buttons, and the
  // cursor's place in the list, which hides when the header has no room for it.
  const filterText = filter.value !== '' ? `Filter: ${filter.value}` : '';
  const counterText = rows.length > 0 ? `${at + 1} / ${rows.length}` : '';
  const canUpdate = running === undefined && targets().some((r) => r.state === 'outdated');
  const trackedCount = trackable ? trackedRows.length : viewRows.length;
  const installedCount = trackable
    ? tableRows(plugins, tracked, checks, tabId, 'installed').length
    : 0;
  const segments = [
    { label: 'Tracked', count: trackedCount },
    { label: 'All installed', count: installedCount },
  ];
  const updateLabel = marks.marked.size > 0 ? `Update ${marks.marked.size} marked` : 'Update';
  const updateAllLabel = `Update all ${outdated.length}`;
  // While Alt is held, each button shows the key that presses it (#535).
  const capFor = (key: string): string | undefined => (alt ? key : undefined);
  const showCounter =
    counterText !== '' &&
    (trackable ? segmentCells(segments, capFor(BUTTON_KEYS.view)) : 0) +
      (filterText === '' ? 0 : visualWidth(filterText) + CONTROL_GAP) +
      headerButtonCells(updateLabel, capFor(BUTTON_KEYS.update)) +
      CONTROL_GAP +
      headerButtonCells(updateAllLabel, capFor(BUTTON_KEYS.updateAll)) +
      CONTROL_GAP +
      visualWidth(counterText) <=
      tableContent;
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
  // The loading card and a running update's window say how the work goes, so
  // the activity line under them says nothing rather than say it twice.
  const windowSays =
    shownActivity === activityLine &&
    (shownWindow === 'loading' || (shownWindow === 'update' && running !== undefined));

  // The windows' screen.
  const screen = { width, height };
  // The wizard names each plugin as its manifest does.
  const wizardNames = new Map(
    session.wizardPlugins().map((p) => [p.manifest.id, p.manifest.displayName]),
  );
  // A large window's wheel and thumb drag move its view.
  const pagerMouse = {
    onScroll: (notches: number) => windowTo(windowFirst + notches * WHEEL_ROWS),
    onDrag: (from: number, cells: number) =>
      windowTo(topForDrag(laidOut.length, pageRows, from, cells)),
  };
  const pager = (
    title: string,
    status: PagerStatus,
    button?: { node: ReactNode; cells: number },
  ) => (
    <PagerWindow
      box={bigBox}
      screen={screen}
      title={title}
      lines={laidOut}
      top={windowFirst}
      following={following && !runDone}
      status={status}
      button={button}
      colors={theme}
      onClose={closeWindow}
      {...pagerMouse}
    />
  );
  // The step the update is on, from the last step line it said.
  const lastStep = [...runLog.said].reverse().find((line) => line.step !== undefined)?.step;
  const copyLabel = copied ? `${GLYPHS.success} Copied` : 'Copy to clipboard';
  const window =
    shownWindow === 'loading' ? (
      <LoadingCard
        lines={plugins.map((p) => ({
          name: pluginNames[plugins.indexOf(p)] ?? p.manifest.id,
          ...loadingLine(checks.get(p.manifest.id), checkTimes.get(p.manifest.id), spinner),
        }))}
        answered={[...checks.values()].filter((c) => c.state !== 'checking').length}
        screen={screen}
        colors={theme}
        onClose={closeWindow}
      />
    ) : shownWindow === 'doctor' ? (
      pager(
        'Doctor',
        doctorState.step === 'running'
          ? { glyph: spinner, glyphColor: theme.accent, text: 'Checking' }
          : {
              text:
                doctorState.step === 'done'
                  ? `Ran ${doctorState.report.sections.reduce((n, sec) => n + sec.results.length, 0)} checks`
                  : '',
            },
      )
    ) : shownWindow === 'help' ? (
      pager('Help', { text: `macup ${ABOUT.version}` })
    ) : shownWindow === 'update' ? (
      pager(
        runDone ? `${RUN_NOUN[lastVerb.current]} finished` : RUNNING[lastVerb.current],
        // Once the run ends, its Summary says how it went, so the row holds only Copy and the place.
        runDone || lastStep === undefined
          ? { text: '' }
          : {
              glyph: spinner,
              glyphColor: theme.accent,
              // The step reads as the design gives it (#446, #548).
              text: `${placeLabel(lastStep)}${spaces(CONTROL_GAP)}${lastStep.action} ${lastStep.name}`,
            },
        runDone
          ? {
              node: (
                <WindowButton
                  label={copyLabel}
                  cap={capFor(BUTTON_KEYS.copy)}
                  colors={theme}
                  onPress={() => pressButton(BUTTON_KEYS.copy)}
                />
              ),
              cells: windowButtonCells(copyLabel, capFor(BUTTON_KEYS.copy)),
            }
          : undefined,
      )
    ) : shownWindow === 'system' ? (
      <SystemWindow
        lines={
          doctorState.step === 'done'
            ? systemLines(
                doctorState.report,
                windowInner({ ...bigBox, width: smallWindowWidth(width) }),
              )
            : []
        }
        waiting={doctorState.step === 'failed' ? doctorState.reason : 'Checking'}
        screen={screen}
        colors={theme}
        onClose={closeWindow}
      />
    ) : shownWindow === 'about' ? (
      <AboutWindow
        screen={screen}
        colors={theme}
        cap={capFor(BUTTON_KEYS.star)}
        onStar={() => pressButton(BUTTON_KEYS.star)}
        onClose={closeWindow}
      />
    ) : null;

  // The Selected card's rows: the bundle or package at the cursor.
  // PROTOTYPE G: the Update card's cells, and what the Selected card keeps
  // beside it inside the outer card.
  const protoWrap = table || (onBundles && previewing === undefined);
  const protoUpdateOuter =
    Math.max(
      headerButtonCells(updateLabel, BUTTON_KEYS.update),
      // Room for any count, so the card keeps its width on every tab.
      headerButtonCells('Update all 999', BUTTON_KEYS.updateAll),
      headerButtonCells('◐ ↓ Install bundle', 'i'),
      headerButtonCells('↩ Back out', 'x'),
      headerButtonCells('Untrack', 't'),
    ) + CARD_FRAME_CELLS;
  const protoSelectedOuter = content + CARD_FRAME_CELLS - protoUpdateOuter - CONTROL_GAP;
  const selectedWidth = protoWrap ? protoSelectedOuter - CARD_FRAME_CELLS : content;
  const selectedRows = onBundles
    ? bundleStrip({ view: bundleView, width: selectedWidth, colors: theme })
    : detailStrip({
        row: rows[at],
        marked: marks.marked.size,
        width: selectedWidth,
        colors: theme,
      });

  // PROTOTYPE H: the Display card's row (the section control, the filter and
  // the place), and the Update buttons, which go in the Selected card.
  const protoUpdateButtons = (
    <>
      <HeaderButton
        label={updateLabel}
        cap={capFor(BUTTON_KEYS.update)}
        live={canUpdate}
        colors={theme}
        onPress={() => pressButton(BUTTON_KEYS.update)}
      />
      <text>{spaces(CONTROL_GAP)}</text>
      <HeaderButton
        label={updateAllLabel}
        cap={capFor(BUTTON_KEYS.updateAll)}
        live={outdated.length > 0 && running === undefined}
        fill={theme.warning}
        colors={theme}
        onPress={() => pressButton(BUTTON_KEYS.updateAll)}
      />
    </>
  );
  // PROTOTYPE H: the bundles tab read no bundle at all.
  const protoNoBundles =
    onBundles &&
    bundleState.step !== 'idle' &&
    bundleState.step !== 'loading' &&
    bundleState.step !== 'failed' &&
    bundleView.open === undefined &&
    bundleView.rows.length === 0;
  // PROTOTYPE H: the filter pill takes what the row has past the section
  // control, short of room for the activity.
  const protoFilterMax = Math.max(
    filterPillCells('') + 4,
    tableContent -
      CARD_FRAME_CELLS -
      (trackable ? segmentCells(segments) + ROUND_CAP_CELLS + CONTROL_GAP : 0) -
      subtypeCells -
      PROTO_ACTIVITY_ROOM,
  );
  const protoBundleName = (bundleView.open ?? bundleView.rows[bundleView.at])?.entry.name;
  const protoViewRow = (
    <box flexDirection="row" height={CARD_HEADER_ROWS} flexShrink={0}>
      {trackable ? (
        <Segments
          segments={segments}
          active={view === 'installed' ? 1 : 0}
          cap={capFor(BUTTON_KEYS.view)}
          colors={theme}
          onPick={(i) => pickView(i === 1)}
          faint
          round
        />
      ) : null}
      {subtypeSegments.length === 0 ? null : (
        <box marginLeft={trackable ? CONTROL_GAP : 0} flexShrink={0}>
          <Segments
            segments={subtypeSegments}
            active={subtypeAt}
            cap={capFor(SUBTYPE_KEY)}
            colors={theme}
            onPick={pickSubtype}
            faint
            round
          />
        </box>
      )}
      {protoNoBundles ? (
        <text wrapMode="none">
          <span fg={theme.bad}>{'✕ '}</span>
          <span fg={theme.muted}>No bundles defined</span>
        </text>
      ) : null}
      {onBundles && !protoNoBundles && protoBundleName !== undefined ? (
        <text wrapMode="none">
          <span fg={theme.muted}>{'Bundle  '}</span>
          <span fg={theme.selection} attributes={TextAttributes.BOLD}>
            {protoBundleName}
          </span>
        </text>
      ) : null}
      {filter.value === '' ? null : (
        <box marginLeft={trackable || onBundles ? CONTROL_GAP : 0} flexShrink={0}>
          <FilterPill
            value={filter.value}
            max={protoFilterMax}
            colors={theme}
            onClear={filter.clear}
          />
        </box>
      )}
      {marks.marked.size === 0 ? null : (
        <box marginLeft={trackable || filter.value !== '' ? CONTROL_GAP : 0} flexShrink={0}>
          <SelectedChip count={marks.marked.size} colors={theme} onClear={marks.clear} />
        </box>
      )}
      <box flexGrow={1} />
      {fit.detail ? null : protoUpdateButtons}
      {windowSays ? null : (
        <ActivityLine
          line={shownActivity}
          spinner={shownActivity.tone === 'checking' ? spinner : undefined}
          width={Math.max(
            0,
            tableContent -
              CARD_FRAME_CELLS -
              (trackable ? segmentCells(segments) + ROUND_CAP_CELLS : 0) -
              subtypeCells -
              (filter.value === ''
                ? 0
                : filterPillCells(filter.value, protoFilterMax) + CONTROL_GAP) -
              (marks.marked.size === 0 ? 0 : selectedChipCells(marks.marked.size) + CONTROL_GAP) -
              CONTROL_GAP,
          )}
          colors={theme}
        />
      )}
    </box>
  );
  const displayCard = (
    <Card title="Display" rows={CARD_HEADER_ROWS} focused={false} colors={theme}>
      {protoViewRow}
    </Card>
  );

  // The folder tabs and the package card. PROTOTYPE H: Info docks beside
  // these only, and the bottom cards keep the whole width under both.
  const topCards = (
    <>
      <box flexShrink={0}>
        <FolderTabs
          tabs={tabs}
          marks={tabs.map((t) =>
            t.id === BUNDLES_TAB
              ? loadMark(bundleState.step === 'loading')
              : tabMark(t.id, plugins, tracked, checks),
          )}
          selected={selected}
          width={inner - sideRoom}
          focused={!scrolling}
          alt={alt}
          colors={theme}
          onOpen={openTab}
          onInfo={
            onBundles && bundleInfoOff
              ? () => setBundleInfoOff(false)
              : infoHere && !infoDocked && !bundleDock
                ? () => pressButton(INFO_KEY)
                : undefined
          }
          spinner={spinner}
        />
      </box>
      <Card
        openTop
        bottomTitle={table && counterText !== '' ? ` ${counterText} ` : undefined}
        focused={!scrolling}
        rows={tableCardRows}
        gap={0}
        onMouseDown={keepLayer}
        colors={theme}
        {...(table
          ? scrollable(
              {
                length: rows.length,
                size: tableSpan,
                first,
                offset: PROTO_DISPLAY_ROWS + TABLE_HEAD_ROWS,
              },
              viewTo,
            )
          : bundleList
            ? scrollable(
                {
                  length: bundleLength,
                  size: bundlePage,
                  first: bundleFirst,
                  // Above the list: its head.
                  offset: bundleArea - bundlePage,
                },
                bundleViewTo,
              )
            : {})}
      >
        {overlay ? (
          <SearchOverlayView
            search={search}
            tracked={tracked}
            spinner={spinner}
            rows={split.table}
            width={tableContent}
            roundPills={roundPills}
            colors={theme}
          />
        ) : onBundles && previewing !== undefined ? (
          <>
            <BundlePreviewBody
              state={previewing}
              rows={bundleArea}
              width={tableContent}
              spinner={spinner}
              colors={theme}
            />
          </>
        ) : onBundles ? (
          <>
            <BundleTabBody
              load={bundleState}
              view={bundleView}
              first={bundleFirst}
              rows={bundleArea}
              width={tableContent}
              spinner={spinner}
              colors={theme}
              onPress={bundleTab.place}
            />
          </>
        ) : (
          <>
            {displayCard}
            <TableHead
              columns={columns}
              widths={widths}
              showTracked={marksTracked}
              short={short}
              colors={theme}
            />
            {rows.length === 0 && filter.value !== '' && viewRows.length > 0 ? (
              // PROTOTYPE H: a filter that matches nothing shows only this.
              <CentrePill text="NOT FOUND" width={tableContent} rows={tableSpan} colors={theme} />
            ) : rows.length === 0 ? (
              <Blank
                state={tableBlank({
                  tab: tabId,
                  checks,
                  tracks: tabId !== ALL_TAB && tracks(tabId),
                  view,
                  filter: viewRows.length > 0 ? filter.value : undefined,
                  trackable,
                  spinner,
                })}
                rows={tableSpan}
                width={tableContent}
                indent={ROW_MARKER}
                colors={theme}
              />
            ) : (
              rows
                .slice(first, first + tableSpan)
                .map((row, i) => (
                  <TableRow
                    key={row.key}
                    row={row}
                    cursor={first + i === at}
                    marked={marks.marked.has(row.key)}
                    changing={row.key === changing ? changingText : undefined}
                    showTracked={marksTracked}
                    short={short}
                    columns={columns}
                    widths={widths}
                    colors={theme}
                    onPress={() => pressRow(first + i)}
                  />
                ))
            )}
          </>
        )}
      </Card>
    </>
  );
  // PROTOTYPE H: the Actions row: one card under the package card, its
  // buttons the same width, against its right end.
  const bundleShownRow = bundleView.open ?? bundleView.rows[bundleView.at];
  const protoActions: readonly {
    label: string;
    key: string;
    fill: 'selected' | ColorInput | undefined;
    live: boolean;
    /** The verbs this button stands for while one runs with its window closed. */
    verbs: readonly VerbRequest['verb'][];
    /** Whether it acts on the whole list, so it sits under the list beside a docked side card. */
    list?: true;
    kind: ProtoKind;
    /** Whether it is the view's main action. */
    primary?: true;
  }[] = onBundles
    ? [
        {
          label: `${GLYPHS.down} Install bundle`,
          key: 'i',
          fill: theme.good,
          kind: 'add',
          primary: true,
          verbs: ['bundle-install', 'bundle-update', 'install', 'update', 'reinstall'],
          live: previewing === undefined && bundleView.rows[bundleView.at] !== undefined,
        },
        {
          label: '↩ Back out',
          key: 'x',
          fill: 'selected',
          kind: 'remove',
          verbs: ['bundle-uninstall', 'uninstall'],
          // A bundle that is not adopted has nothing to back out.
          live:
            previewing === undefined &&
            bundleShownRow !== undefined &&
            bundleShownRow.state !== 'not-adopted',
        },
      ]
    : [
        {
          label: view === 'installed' ? 'Track' : 'Untrack',
          key: 't',
          fill: undefined,
          kind: view === 'installed' ? 'neutral' : 'remove',
          verbs: ['track', 'untrack', 'rescan', 'setup'],
          live: trackable && rows[at] !== undefined,
        },
        {
          label: updateLabel,
          key: BUTTON_KEYS.update,
          fill: theme.good,
          kind: 'add',
          primary: true,
          verbs: [
            'update',
            'install',
            'reinstall',
            'uninstall',
            'bundle-install',
            'bundle-update',
            'bundle-uninstall',
          ],
          live: canUpdate,
        },
        {
          label: updateAllLabel,
          key: BUTTON_KEYS.updateAll,
          fill: theme.warning,
          verbs: ['update-all'],
          list: true,
          kind: 'bulk',
          live: outdated.length > 0 && running === undefined,
        },
      ];
  const protoButtonCells = protoUpdateOuter - CARD_FRAME_CELLS;
  // PROTOTYPE H: a verb still runs and its window is closed: its button
  // spins and opens the window again.
  const runsHidden = (verbs: readonly VerbRequest['verb'][]): boolean =>
    running !== undefined && shownWindow !== 'update' && verbs.includes(running);
  const protoRole: Readonly<Record<ProtoKind, ColorInput | undefined>> = {
    add: theme.good,
    bulk: theme.warning,
    remove: theme.bad,
    neutral: undefined,
  };
  const protoColors = (
    b: (typeof protoActions)[number],
  ): { fill?: 'selected' | ColorInput | undefined; ink?: ColorInput | undefined } =>
    PROTO_SCHEME === 'quiet'
      ? { ink: protoRole[b.kind] }
      : PROTO_SCHEME === 'primary'
        ? { fill: b.primary ? 'selected' : undefined }
        : PROTO_SCHEME === 'risk'
          ? { fill: protoRole[b.kind] }
          : { fill: b.fill };
  const protoButton = (b: (typeof protoActions)[number]): ReactNode => (
    <box key={b.key} marginLeft={CONTROL_GAP} flexShrink={0}>
      <HeaderButton
        width={protoButtonCells}
        label={runsHidden(b.verbs) ? `${spinner} ${b.label}` : b.label}
        cap={capFor(b.key)}
        {...protoColors(b)}
        live={b.live || runsHidden(b.verbs)}
        colors={theme}
        onPress={() => (runsHidden(b.verbs) ? setShownWindow('update') : pressButton(b.key))}
      />
    </box>
  );
  // PROTOTYPE H: where the shortcuts are, until the bar shows them.
  const protoHint = (
    <box flexGrow={1} justifyContent="center" flexDirection="row">
      {keysPinned || alt ? null : (
        <text wrapMode="none" fg={theme.muted}>
          Hint: hold down alt
        </text>
      )}
    </box>
  );
  // PROTOTYPE H: the Actions row has no card: it sits in line with the
  // cards' contents, across both columns.
  const bottomCards = detail ? (
    <>
      <box
        flexDirection="row"
        height={CARD_HEADER_ROWS}
        flexShrink={0}
        paddingLeft={CARD_BORDER + CARD_PADDING}
        paddingRight={CARD_BORDER + CARD_PADDING}
      >
        <HeaderButton
          width={protoButtonCells}
          label="Rescan"
          live={!busy}
          colors={theme}
          onPress={() => runRefresh('rescan')}
        />
        {docked ? (
          // PROTOTYPE H: beside a docked side card the buttons split by
          // column: the list's under the list, the subject's under the card.
          <>
            {protoActions.filter((b) => b.list).map(protoButton)}
            {protoHint}
            <box
              flexDirection="row"
              justifyContent="flex-end"
              width={sideCells - CARD_FRAME_CELLS}
              flexShrink={0}
            >
              {protoActions.filter((b) => !b.list).map(protoButton)}
            </box>
          </>
        ) : (
          <>
            {protoHint}
            {protoActions.map(protoButton)}
          </>
        )}
      </box>
    </>
  ) : null;

  // The Info sidebar's card, or its window where the screen is too narrow
  // (#497): the package's name in its title, then what its command printed,
  // scrolled by the wheel and its thumb when it is longer than the card.
  const infoTitle = `Info ${infoSubject?.name ?? ''}`.trimEnd();
  const infoEntry = infoKey === undefined ? undefined : infoCache.get(infoKey);
  // The window is as wide as the small windows, and as tall as its lines,
  // short of the top bar and the bottom bar.
  const infoWindowWidth = centredBox(smallWindowWidth(width), 0, screen).width;
  const infoInner = infoFloats ? innerCells(infoWindowWidth) : sideCells - CARD_FRAME_CELLS;
  const infoView = infoLines(infoEntry, infoInner, spinner);
  const infoBox = centredBox(infoWindowWidth, infoWindowRows(infoView.length, height), screen);
  const infoSize = infoFloats
    ? Math.max(0, infoBox.height - CARD_BORDER_ROWS)
    : // PROTOTYPE H: the Actions card spans both columns, so the side card ends with the list's.
      tableCardRows;
  const lastInfoTop = Math.max(0, infoView.length - infoSize);
  const infoFirst = Math.min(infoTop, lastInfoTop);
  const infoScroll = scrollable(
    { length: infoView.length, size: infoSize, first: infoFirst, offset: 0 },
    (top) => setInfoTop(Math.max(0, Math.min(lastInfoTop, top))),
  );
  const infoBody = <LinesView lines={infoView} top={infoFirst} rows={infoSize} colors={theme} />;
  const infoCard = (
    <Card openTop focused={false} rows={infoSize} gap={0} colors={theme} {...infoScroll}>
      {infoBody}
    </Card>
  );

  return (
    <box
      width="100%"
      height="100%"
      {...(theme.screen === undefined ? {} : { backgroundColor: theme.screen })}
    >
      <box
        width="100%"
        height="100%"
        flexDirection="column"
        paddingLeft={SCREEN_PADDING}
        paddingRight={SCREEN_PADDING}
        onMouseDown={closeLayer}
      >
        <CrumbBar
          parts={[
            { text: '\uF8FF MACUP', fill: theme.accent },
            ...(onBundles
              ? [
                  {
                    text: `${bundleView.rows.length} BUNDLES`,
                    fill: theme.pillSelected ?? theme.selection,
                  },
                ]
              : [
                  { text: `${plugins.length} PLUGINS`, fill: theme.muted },
                  { text: label, fill: theme.pillSelected ?? theme.selection },
                ]),
          ]}
          buttons={[
            {
              label: 'Shortcuts',
              cap: 'Shortcuts',
              on: keysPinned,
              onPress: () => setKeysPinned((v) => !v),
            },
            ...WINDOW_BUTTONS.filter(
              ([, cap]) => cap !== INFO_KEY && (cap !== SELF_UPDATE_KEY || newer !== undefined),
            ).map(([label, cap]) => ({
              label,
              cap,
              // Refresh waits for a verb or a check, as its key does (#677).
              ...(cap === REFRESH_KEY ? { live: !busy } : {}),
              // Update macup is filled with the warning colour, the theme's
              // orange, and waits for a verb (ADR 0098).
              ...(cap === SELF_UPDATE_KEY ? { fill: theme.warning, live: selfUpdates(mode) } : {}),
              onPress: (event: MouseEvent) => {
                // Info shows beside the search results, so its click is
                // not one outside them that closes them (#561).
                if (cap === INFO_KEY) event.stopPropagation();
                pressButton(cap);
              },
            })),
            { label: '✕', cap: '✕', onPress: () => onQuit() },
          ]}
          alt={alt}
          roundPills={roundPills}
          colors={theme}
        />
        {docked ? (
          <box flexDirection="row" flexShrink={0}>
            <box flexDirection="column" flexGrow={1}>
              {topCards}
            </box>
            <box width={sideCells} marginLeft={INFO_GAP} flexDirection="column" flexShrink={0}>
              <box flexShrink={0}>
                <InfoTab
                  name={bundleDock ? (bundleShown?.entry.name ?? '') : (infoSubject?.name ?? '')}
                  width={sideCells}
                  colors={theme}
                  onClose={() => (bundleDock ? setBundleInfoOff(true) : pressButton(INFO_KEY))}
                  cap={alt && !bundleDock ? INFO_KEY : undefined}
                />
              </box>
              {bundleDock && bundleShown !== undefined ? (
                <Card openTop focused={bundleOpen} rows={infoSize} gap={0} colors={theme}>
                  <BundleSide
                    row={bundleShown}
                    focus={bundleOpen ? bundleView.packageAt : undefined}
                    tracked={new Set(allRows.filter((r) => r.tracked).map((r) => r.key))}
                    rows={infoSize}
                    width={sideCells - CARD_FRAME_CELLS}
                    colors={theme}
                    onPress={(i) => (bundleOpen ? bundleTab.place(i) : undefined)}
                  />
                </Card>
              ) : (
                infoCard
              )}
            </box>
          </box>
        ) : (
          topCards
        )}
        {bottomCards}
        {split.drawer > 0 ? (
          <Drawer
            view={drawer.view}
            empty={drawer.empty}
            focused={scrolling}
            height={split.drawer}
            gap={split.gap}
            width={content}
            colors={theme}
            onView={drawer.viewFrom}
          />
        ) : null}
        {keysPinned || alt ? (
          <HintLine
            hints={hints}
            width={inner}
            roundPills={roundPills}
            colors={theme}
            onPress={pressHint}
          />
        ) : null}
      </box>
      {openWizard !== undefined && firstRun !== undefined ? (
        <>
          <WizardWindow
            wizard={openWizard}
            glances={wizardHook.glances}
            applistPath={firstRun.applistPath}
            existing={firstRun.existing === true}
            names={wizardNames}
            spinner={spinner}
            screen={screen}
            colors={theme}
          />
          {openWizard.asking === undefined ? null : (
            <SkipSetupDialog
              {...skipQuestion(firstRun.applistPath, firstRun.existing === true)}
              focus={openWizard.asking.focus}
              alt={alt}
              screen={screen}
              colors={theme}
              onYes={() => wizardHook.key(KEY_YES)}
              onNo={() => wizardHook.key(KEY_NO)}
            />
          )}
        </>
      ) : openRescan !== undefined ? (
        <RescanWindow
          rescan={openRescan}
          spinner={spinner}
          screen={screen}
          colors={theme}
          onClose={() => rescanHook.key({ name: 'escape' })}
        />
      ) : (
        window
      )}
      {shownWindow === undefined && infoFloats ? (
        <FloatingWindow
          box={infoBox}
          screen={screen}
          title={infoTitle}
          colors={theme}
          onClose={closeWindow}
          {...infoScroll}
        >
          {infoBody}
        </FloatingWindow>
      ) : null}
      {menu !== undefined ? (
        <ActionsMenu
          title={
            marks.marked.size > 0
              ? `Actions for: ${marks.marked.size} marked ${marks.marked.size === 1 ? 'row' : 'rows'}`
              : `Actions for: ${targets()[0]?.name ?? ''}`
          }
          entries={entries}
          keyOf={(entry) => actionKey(entry.id)}
          cursor={menu.cursor}
          alt={alt}
          screen={screen}
          colors={theme}
          onRun={runEntry}
          onClose={() => setMenu(undefined)}
        />
      ) : refreshMenu !== undefined ? (
        <ActionsMenu
          title="Refresh"
          entries={refreshItems}
          keyOf={(entry) => refreshKey(entry.id)}
          cursor={refreshMenu.cursor}
          alt={alt}
          screen={screen}
          colors={theme}
          onRun={(index) => runRefresh(refreshItems[index]?.id)}
          onClose={() => setRefreshMenu(undefined)}
        />
      ) : dialog?.kind === 'confirm-uninstall' ? (
        <UninstallDialog
          rows={dialog.rows}
          focus={dialog.focus}
          alt={alt}
          screen={screen}
          colors={theme}
          onYes={uninstall}
          onNo={() => setDialog(undefined)}
        />
      ) : dialog?.kind === 'confirm-self-update' && newer !== undefined ? (
        <SelfUpdateDialog
          update={newer}
          focus={dialog.focus}
          alt={alt}
          screen={screen}
          colors={theme}
          onYes={selfUpdate}
          onNo={() => setDialog(undefined)}
        />
      ) : dialog?.kind === 'confirm-all' ? (
        <UpdateAllDialog
          rows={outdated}
          where={tabId === ALL_TAB ? 'in every plugin' : `in ${label}`}
          focus={dialog.focus}
          alt={alt}
          screen={screen}
          colors={theme}
          onYes={updateAll}
          onNo={() => setDialog(undefined)}
        />
      ) : null}
      {themes.flash === undefined ? null : (
        <ThemeFlash change={themes.flash} screen={screen} colors={theme} />
      )}
    </box>
  );
}
