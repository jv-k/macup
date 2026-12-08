/**
 * The BUNDLES tab (#350), variant C of the verdict on #29: one full-width
 * table of bundles with a detail strip, the shape of a backend tab. Enter
 * opens the bundle at the cursor as a package table with the bundle that
 * supplied each package, `f` steps that table through its suppliers, and
 * Escape goes back. The tab reads its bundles the first time it opens, and
 * r reads them again with the backends' checks.
 *
 * i installs, u updates and x backs out the bundle at the cursor, or the
 * open bundle (#351). Install and back-out plan first and show the preview
 * of ADR 0057 in place of the table (`bundle-preview.ts`). Enter runs an
 * install, y runs a back-out (ADR 0039), and Escape drops either with nothing
 * run. The run streams into the drawer.
 *
 * A click on a row puts the cursor there, as it does on a package table (#447).
 *
 * The rows, counts and states are data from `bundles.ts`, so this file only
 * draws them, in the theme's roles and the layout's gaps, with the designed
 * states of `blank.tsx` while the read runs, when it fails, and when there
 * is nothing to show.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { errorMessage } from '../plugins/probe';
import type { Plugin } from '../plugins/types';
import { capital } from '../ui/log';
import type { ScrollMove } from '../ui/scroll-keys';
import { GLYPHS, type Role } from '../ui/theme';
import { Blank, type BlankState, NOTHING_SELECTED, blankRows } from './blank';
import { PREVIEW_ACTION, previewLines } from './bundle-preview';
import {
  BUNDLE_STATES,
  type BundleEntry,
  type BundlePackageRow,
  type BundleRow,
  type BundleTabView,
  type Cursor,
  type CursorStep,
  bundleWhere,
  stateLabel,
  stepCursor,
  tabView,
} from './bundles';
import type { SelectedRows } from './card';
import type { BackendCheck } from './checks';
import { LinesView } from './doctor';
import { DETAIL_GAP, DETAIL_STATE_GAP, HEAD_GAP, TAB_GAP, spaces } from './layout';
import { PackageLine } from './package-line';
import { type Palette, Pill } from './pill';
import { CentrePill, HeadText } from './proto-folder';
import { STATES, columnText, fitCell, fitWords, stateText, targetText } from './rows';
import { scrollTo } from './scroll';
import type { BundlePreview, DashboardSession } from './session';
import { type FixedColumn, ROW_MARKER, fitColumns } from './size';
import type { ViewLine } from './window-lines';

/** Where the read of the bundles is: not run yet, running, done, or stopped short. */
export type BundleLoadState =
  | { readonly step: 'idle' }
  | { readonly step: 'loading' }
  | { readonly step: 'done'; readonly entries: readonly BundleEntry[] }
  | { readonly step: 'failed'; readonly reason: string };

/** The read's state, and the function that reads again. */
export interface BundleLoad {
  readonly state: BundleLoadState;
  run(): void;
}

/** The tab's read. A read that answers after a newer one started is dropped. */
export function useBundleLoad(load: () => Promise<readonly BundleEntry[]>): BundleLoad {
  const [state, setState] = useState<BundleLoadState>({ step: 'idle' });
  const round = useRef(0);
  const run = useCallback(() => {
    const mine = ++round.current;
    setState({ step: 'loading' });
    load().then(
      (entries) => {
        if (round.current === mine) setState({ step: 'done', entries });
      },
      (err: unknown) => {
        if (round.current === mine) setState({ step: 'failed', reason: errorMessage(err) });
      },
    );
  }, [load]);
  return { state, run };
}

/** The tab: what it shows, and how its cursors move. */
export interface BundleTab {
  readonly view: BundleTabView;
  /** Move the cursors by one step the key map routed, with `page` rows in view. */
  step(step: CursorStep, page: number): void;
  /**
   * Put the cursor on row `index` of the list in view, the bundles or an open
   * bundle's packages, as the wheel does to keep it in the view it moves to (#543).
   */
  place(index: number): void;
}

/**
 * The tab's cursors over the read in `load`, with each package judged by
 * `checks`, and the bundle table kept to the names that hold `filter` (#558).
 */
export function useBundleTab(
  load: BundleLoad,
  plugins: readonly Plugin[],
  checks: ReadonlyMap<string, BackendCheck>,
  filter: string,
): BundleTab {
  const [cursor, setCursor] = useState<Cursor>({ at: 0, packageAt: 0, supplier: 0 });
  // Keys that land in one frame each move the cursor the one before left.
  const latest = useRef(cursor);
  latest.current = cursor;
  const entries = load.state.step === 'done' ? load.state.entries : [];
  const viewAt = (current: Cursor) => tabView(entries, current, plugins, checks, filter);
  const view = viewAt(cursor);
  const move = (next: Cursor) => {
    latest.current = next;
    setCursor(next);
  };
  const step = (taken: CursorStep, page: number) =>
    move(stepCursor(latest.current, viewAt(latest.current), taken, page));
  const place = (index: number) => {
    const now = latest.current;
    const open = viewAt(now).open !== undefined;
    move(open ? { ...now, packageAt: index } : { ...now, at: index });
  };
  return { view, step, place };
}

const bundleStateText = (row: BundleRow): string =>
  `${BUNDLE_STATES[row.state][0]} ${stateLabel(row)}`;

type BundleColumn =
  | 'bundle'
  | 'source'
  | 'extends'
  | 'packages'
  | 'installed'
  | 'outdated'
  | 'state';
type PackageColumn = 'name' | 'target' | 'installed' | 'latest' | 'pin' | 'from' | 'state';

/** The bundle table's columns and their floors, the gap included: `state` fits `✖ Does not resolve`. */
const BUNDLE_COLUMNS: readonly FixedColumn<BundleColumn>[] = [
  { id: 'bundle', cells: 16 },
  { id: 'source', cells: 10 },
  { id: 'extends', cells: 16 },
  { id: 'packages', cells: 10 },
  { id: 'installed', cells: 11 },
  { id: 'outdated', cells: 10 },
  { id: 'state', cells: 18 },
];
const BUNDLE_DROP: readonly BundleColumn[] = [
  'extends',
  'outdated',
  'packages',
  'source',
  'installed',
];

/** The package table's columns and their floors, the gap included. */
const PACKAGE_COLUMNS: readonly FixedColumn<PackageColumn>[] = [
  { id: 'name', cells: 16 },
  { id: 'target', cells: 15 },
  { id: 'installed', cells: 11 },
  { id: 'latest', cells: 11 },
  { id: 'pin', cells: 8 },
  { id: 'from', cells: 14 },
  { id: 'state', cells: 15 },
];
const PACKAGE_DROP: readonly PackageColumn[] = ['pin', 'installed', 'target', 'latest', 'from'];

const BUNDLE_HEADS: Readonly<Record<BundleColumn, string>> = {
  bundle: 'Bundle',
  source: 'Source',
  extends: 'Extends',
  packages: 'Packages',
  installed: 'Installed',
  outdated: 'Outdated',
  state: 'State',
};

const PACKAGE_HEADS: Readonly<Record<PackageColumn, string>> = {
  name: 'Name',
  target: 'Target',
  installed: 'Installed',
  latest: 'Latest',
  pin: 'Pin',
  from: 'Supplied by',
  state: 'State',
};

function bundleCell(row: BundleRow, column: BundleColumn): readonly [text: string, role: Role] {
  const total = row.packages.length;
  switch (column) {
    case 'bundle':
      return [row.entry.name, row.state === 'shadowed' ? 'muted' : 'text'];
    case 'source':
      return [row.entry.source ?? '', 'muted'];
    case 'extends':
      return [row.entry.extends.join(', '), 'info'];
    case 'packages':
      return [String(total), 'muted'];
    case 'installed':
      return [`${row.installed}/${total}`, row.installed === total ? 'good' : 'text'];
    case 'outdated':
      return row.outdated === 0 ? ['', 'muted'] : [`${GLYPHS.up}${row.outdated}`, 'accent'];
    case 'state':
      return [bundleStateText(row), BUNDLE_STATES[row.state][1]];
  }
}

function packageCell(
  row: BundlePackageRow,
  column: PackageColumn,
  bundle: string,
): readonly [text: string, role: Role] {
  const pending = row.state === 'checking' ? GLYPHS.ellipsis : '';
  switch (column) {
    case 'name':
      return [row.name, 'text'];
    case 'target':
      return [targetText(row), 'muted'];
    case 'installed':
      return [row.installed ?? pending, 'muted'];
    case 'latest':
      return [row.latest ?? pending, row.state === 'outdated' ? 'good' : 'muted'];
    case 'pin':
      return [row.pin ?? '', 'info'];
    case 'from':
      return [row.from, row.from === bundle ? 'muted' : 'info'];
    case 'state':
      return [stateText(row.state), STATES[row.state][2]];
  }
}

/** One row of either table: the cursor's marker, then each cell in its role. A click on it presses it. */
function TableLine<Id extends string>({
  cells,
  columns,
  cursor,
  first,
  colors,
  onPress,
}: {
  cells: (id: Id) => readonly [text: string, role: Role];
  columns: readonly FixedColumn<Id>[];
  cursor: boolean;
  first: Id;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  return (
    <text wrapMode="none" onMouseDown={onPress}>
      <span fg={colors.selection}>{fitCell(cursor ? GLYPHS.cursor : '', ROW_MARKER)}</span>
      {columns.map((column, i) => {
        const [text, role] = cells(column.id);
        const fitted = columnText(text, column.cells, i === columns.length - 1);
        return column.id === first && cursor ? (
          <span key={column.id} fg={colors.selection} attributes={TextAttributes.BOLD}>
            {fitted}
          </span>
        ) : (
          <span key={column.id} fg={colors[role]}>
            {fitted}
          </span>
        );
      })}
    </text>
  );
}

function HeadLine<Id extends string>({
  columns,
  heads,
  colors,
}: {
  columns: readonly FixedColumn<Id>[];
  heads: Readonly<Record<Id, string>>;
  colors: Palette;
}): ReactNode {
  const text = columns
    .map((c, i) => columnText(heads[c.id], c.cells, i === columns.length - 1))
    .join('');
  return <HeadText text={`${spaces(ROW_MARKER)}${text}`} colors={colors} />;
}

/** The row above an open bundle's table: its name, then its suppliers, the one `f` is on as a pill. */
function SupplierLine({
  view,
  roundPills,
  colors,
}: {
  view: BundleTabView;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const name = view.open?.entry.name ?? '';
  return (
    <text wrapMode="none">
      <span>{spaces(ROW_MARKER)}</span>
      <span fg={colors.text} attributes={TextAttributes.BOLD}>
        {name}
      </span>
      <span fg={colors.muted}>{`${spaces(DETAIL_GAP)}Supplied by${spaces(HEAD_GAP)}`}</span>
      {view.suppliers.map((s, i) => {
        const label = (s ?? 'all').toUpperCase();
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a supplier's place in the order is its identity
          <span key={i}>
            {i > 0 ? spaces(TAB_GAP) : ''}
            {s === view.supplier ? (
              <Pill text={label} roundPills={roundPills} colors={colors} />
            ) : (
              // Where a pill would be, so the line holds still as `f` moves.
              <span fg={colors.muted}>{`  ${label}  `}</span>
            )}
          </span>
        );
      })}
    </text>
  );
}

/** The tab's state while the read runs. */
export const reading = (spinner: string): BlankState => ({
  glyph: spinner,
  role: 'muted',
  title: 'Reading bundles',
  why: 'Reading the bundle definitions, the cache and state.yaml.',
});

/**
 * The tab's state when the read did not finish. It can show while a verb
 * runs, when the tab reads nothing again, so it offers no retry (#479).
 */
export const readFailed = (reason: string): BlankState => ({
  glyph: GLYPHS.error,
  role: 'bad',
  title: 'Could not read bundles',
  why: reason,
});

/** The tab's state when no bundle is defined or adopted. */
export const NO_BUNDLES: BlankState = {
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'No bundles',
  why: 'No bundle is defined inline, in the bundles directory or in the cache, and the applist adopts none.',
};

/** The detail strip's state when the cursor is on no bundle, as the package card says it (#447). */
export const NO_BUNDLE_SELECTED: BlankState = {
  ...NOTHING_SELECTED,
  why: 'The bundle at the cursor shows here.',
};

/** An open bundle's state when the supplier filter keeps no package. */
export const noPackages = (supplier: string | undefined): BlankState => ({
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'No packages',
  why:
    supplier === undefined
      ? 'This bundle resolves to no package.'
      : `${supplier} supplies no package that a bundle before it did not.`,
});

/** The tab's state while the plan for `verb` on bundle `name` runs. */
export const planning = (
  verb: BundlePreview['verb'],
  name: string,
  spinner: string,
): BlankState => ({
  glyph: spinner,
  role: 'muted',
  title: `Planning ${PREVIEW_ACTION[verb].toLowerCase()} ${name}`,
  why: 'Resolving the bundle and checking each plugin. Nothing runs until you confirm it.',
});

/**
 * The tab's body in `rows` rows: the read's state, the bundle table, or the
 * open bundle's supplier line and package table, each from row `first`. A
 * click on a row calls `onPress` with its index in the list.
 */
export function BundleTabBody({
  load,
  view,
  first,
  rows,
  width,
  spinner,
  roundPills,
  colors,
  onPress,
}: {
  load: BundleLoadState;
  view: BundleTabView;
  first: number;
  rows: number;
  width: number;
  spinner: string;
  roundPills: boolean;
  colors: Palette;
  onPress: (index: number) => void;
}): ReactNode {
  const blank = (state: BlankState, height: number) => (
    <Blank state={state} rows={height} width={width} indent={ROW_MARKER} colors={colors} />
  );
  if (load.step === 'idle' || load.step === 'loading') return blank(reading(spinner), rows);
  if (load.step === 'failed') return blank(readFailed(load.reason), rows);
  const { open } = view;
  if (open === undefined) {
    // PROTOTYPE H: the Display card says there are none; the body shows a NONE pill in its middle.
    if (view.rows.length === 0)
      return (
        <box
          width={width}
          height={rows}
          flexDirection="column"
          justifyContent="center"
          alignItems="center"
          flexShrink={0}
        >
          <text wrapMode="none">
            <span fg={colors.pillMuted}>{GLYPHS.pillLeft}</span>
            <span fg={colors.muted} bg={colors.pillMuted} attributes={TextAttributes.BOLD}>
              {' NONE '}
            </span>
            <span fg={colors.pillMuted}>{GLYPHS.pillRight}</span>
          </text>
        </box>
      );
  }
  // PROTOTYPE H: the list on the left, the sidebar of the bundle at the
  // cursor on the right. Enter moves the cursor into the sidebar.
  const side = bundleSideCells(width);
  const listWidth = width - side - SIDE_DIVIDER;
  const columns = fitColumns(BUNDLE_COLUMNS, BUNDLE_DROP, listWidth);
  const page = bundleBodyRows(rows, false);
  // While the sidebar has the cursor, `first` scrolls its packages, so the
  // list keeps its own cursor in view.
  const listFirst =
    open === undefined
      ? first
      : Math.max(0, Math.min(view.rows.length - page, view.at - Math.floor(page / 2)));
  const shown = open ?? view.rows[view.at];
  return (
    <box flexDirection="row" width={width} height={rows} flexShrink={0}>
      <box width={listWidth} height={rows} flexDirection="column" flexShrink={0}>
        <HeadLine columns={columns} heads={BUNDLE_HEADS} colors={colors} />
        {view.rows.slice(listFirst, listFirst + page).map((row, i) => (
          <TableLine
            key={row.entry.key}
            cells={(id: BundleColumn) => bundleCell(row, id)}
            columns={columns}
            cursor={listFirst + i === view.at}
            first="bundle"
            colors={colors}
            onPress={() => (open === undefined ? onPress(listFirst + i) : undefined)}
          />
        ))}
      </box>
      <box width={SIDE_DIVIDER} height={rows} flexDirection="column" flexShrink={0}>
        {Array.from({ length: rows }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed column of rule cells
          <text key={i} fg={open === undefined ? colors.muted : colors.selection}>
            {'│'}
          </text>
        ))}
      </box>
      {shown === undefined ? null : (
        <BundleSide
          row={shown}
          focus={open === undefined ? undefined : view.packageAt}
          rows={rows}
          width={side}
          colors={colors}
          onPress={(i) => (open === undefined ? undefined : onPress(i))}
        />
      )}
    </box>
  );
  return null;
}

/** PROTOTYPE H: cells the bundle sidebar takes of `width`, its divider included. */
export const bundleSideCells = (width: number): number =>
  Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.floor(width * SIDE_SHARE)));
const SIDE_MIN = 44;
const SIDE_MAX = 76;
const SIDE_SHARE = 0.48;
const SIDE_DIVIDER = 2;
const SIDE_FACT = 10;
const SIDE_COLUMNS = PACKAGE_COLUMNS.filter((c) => c.id !== 'from');
const SIDE_DROP = PACKAGE_DROP.filter((c) => c !== 'from');

/**
 * PROTOTYPE H: the sidebar beside the bundle list. It shows the bundle at
 * the cursor: its facts, then its packages under the bundle each comes from.
 * `focus` is the package the cursor is on once Enter moved into the sidebar.
 */
function BundleSide({
  row,
  focus,
  rows,
  width,
  colors,
  onPress,
}: {
  row: BundleRow;
  focus: number | undefined;
  rows: number;
  width: number;
  colors: Palette;
  onPress: (index: number) => void;
}): ReactNode {
  const { entry } = row;
  const facts: (readonly [string, string, Role])[] = [
    ['State', bundleStateText(row), BUNDLE_STATES[row.state][1]],
    ...(entry.source === undefined ? [] : ([['Source', entry.source, 'muted']] as const)),
    ...(entry.extends.length === 0
      ? []
      : ([['Extends', entry.extends.join(', '), 'info']] as const)),
    [
      'Packages',
      `${row.packages.length}, ${row.installed} installed${row.outdated === 0 ? '' : `, ${row.outdated} outdated`}`,
      'text',
    ],
  ];
  const columns = fitColumns(SIDE_COLUMNS, SIDE_DROP, width);
  // Each package in its place, a heading above the first of each bundle.
  const lines: ({ head: string; count: number } | { at: number })[] = [];
  row.packages.forEach((p, at) => {
    if (at === 0 || row.packages[at - 1]?.from !== p.from)
      lines.push({ head: p.from, count: row.packages.filter((q) => q.from === p.from).length });
    lines.push({ at });
  });
  const room = Math.max(1, rows - facts.length - 2);
  const cursorLine = focus === undefined ? 0 : lines.findIndex((l) => 'at' in l && l.at === focus);
  const top = Math.max(
    0,
    Math.min(lines.length - room, focus === undefined ? 0 : cursorLine - Math.floor(room / 2)),
  );
  return (
    <box width={width} height={rows} flexDirection="column" flexShrink={0}>
      {facts.map(([label, value, role]) => (
        <text key={label} wrapMode="none">
          <span fg={colors.muted}>{`${spaces(ROW_MARKER)}${label.padEnd(SIDE_FACT)}`}</span>
          <span fg={colors[role]}>
            {columnText(value, Math.max(1, width - ROW_MARKER - SIDE_FACT), true)}
          </span>
        </text>
      ))}
      <text> </text>
      <HeadLine columns={columns} heads={PACKAGE_HEADS} colors={colors} />
      {row.packages.length === 0 ? (
        <CentrePill text="NO PACKAGES" width={width} rows={room} colors={colors} />
      ) : (
        lines.slice(top, top + room).map((line) =>
          'head' in line ? (
            <text key={`h-${line.head}`} wrapMode="none">
              <span fg={colors.section} attributes={TextAttributes.BOLD}>
                {`${spaces(ROW_MARKER - 2)}${line.head}`}
              </span>
              <span fg={colors.muted}>
                {`  ${line.count}${line.head === entry.name ? '' : '  inherited'}`}
              </span>
            </text>
          ) : (
            <TableLine
              key={row.packages[line.at]?.key ?? line.at}
              cells={(id: PackageColumn) =>
                packageCell(row.packages[line.at] as BundlePackageRow, id, entry.name)
              }
              columns={columns}
              cursor={line.at === focus}
              first="name"
              colors={colors}
              onPress={() => onPress(line.at)}
            />
          ),
        )
      )}
    </box>
  );
}

/** Rows a table body of the tab holds in `rows`: past its head, and the supplier line of an open bundle. */
export const bundleBodyRows = (rows: number, open: boolean): number =>
  Math.max(0, rows - 1 - (open ? 1 : 0));

/** Lines the tab's detail strip takes, past its divider: one more than a backend tab's. */
export const BUNDLE_DETAIL_LINES = 3;

/**
 * The rows of the Selected card under the bundle table: the bundle at the
 * cursor, or the package in an open bundle, its top line as the head (#560).
 */
export function bundleStrip({
  view,
  width,
  colors,
}: {
  view: BundleTabView;
  width: number;
  colors: Palette;
}): SelectedRows {
  const line = (text: string, role: Role = 'muted') => (
    <text wrapMode="none" fg={colors[role]}>
      {fitWords(text, width).trimEnd()}
    </text>
  );
  const { open } = view;
  if (open !== undefined) {
    const row = view.packages[view.packageAt];
    if (row === undefined) {
      return { head: line(`${open.entry.name} has no package to show here.`), rest: null };
    }
    const where = [
      `${capital(targetText(row))}, supplied by ${row.from}`,
      ...(row.pin === undefined ? [] : [`pinned at ${row.pin}`]),
    ].join(', ');
    return {
      head: <PackageLine row={row} colors={colors} />,
      rest: (
        <>
          {line(row.reason ?? where)}
          {line(
            `${view.packages.length} of ${open.packages.length} packages, ${
              view.supplier === undefined ? 'from every supplier' : `supplied by ${view.supplier}`
            }`,
          )}
        </>
      ),
    };
  }
  const row = view.rows[view.at];
  if (row === undefined) {
    return blankRows({
      state: NO_BUNDLE_SELECTED,
      rows: BUNDLE_DETAIL_LINES,
      width,
      indent: 0,
      colors,
    });
  }
  const { entry } = row;
  const [, role] = BUNDLE_STATES[row.state];
  const where = capital(bundleWhere(entry));
  return {
    head: (
      <text wrapMode="none">
        <span fg={colors.text} attributes={TextAttributes.BOLD}>
          {entry.name}
        </span>
        {entry.description === undefined ? null : (
          <span fg={colors.muted}>{`${spaces(DETAIL_GAP)}${entry.description}`}</span>
        )}
        <span fg={colors[role]}>{`${spaces(DETAIL_STATE_GAP)}${bundleStateText(row)}`}</span>
      </text>
    ),
    rest: (
      <>
        {line(where)}
        {line(...stripNote(row))}
      </>
    ),
  };
}

const listed = (names: readonly string[]): string =>
  names.length === 0 ? 'none' : names.join(', ');

/** The strip's last line: why a bundle is in its state, or its counts. */
function stripNote(row: BundleRow): [text: string, role: Role] {
  const { entry } = row;
  const total = row.packages.length;
  switch (row.state) {
    case 'unresolved':
      return [entry.problem ?? '', 'bad'];
    case 'shadowed':
      return [`Shadowed by the nearer definition: ${entry.shadowedBy ?? ''}`.trimEnd(), 'muted'];
    case 'moved':
      return [
        `Moved since it was last installed: adds ${listed(entry.moved?.added ?? [])}, drops ${listed(
          entry.moved?.dropped ?? [],
        )}, surplus ${listed(entry.surplus)}`,
        'accent',
      ];
    default:
      return [`${row.installed} of ${total} installed, ${row.outdated} outdated`, 'muted'];
  }
}

/** Where a bundle install or back-out is before it runs: planning, or its preview showing. */
export type BundleActionState =
  | {
      readonly step: 'planning';
      readonly verb: BundlePreview['verb'];
      readonly name: string;
    }
  | {
      readonly step: 'preview';
      readonly preview: BundlePreview;
      readonly lines: readonly ViewLine[];
      /** The first line in view. */
      readonly top: number;
    };

/** The preview's state, and what its keys do. */
export interface BundleAction {
  /** Undefined while no preview is planned or showing. */
  readonly state: BundleActionState | undefined;
  /** Plan `verb` for `entry`, and show its preview once the plan answers. */
  open(verb: BundlePreview['verb'], entry: BundleEntry): void;
  /** Drop the preview, or the plan still running, with nothing run. */
  cancel(): void;
  /** Scroll the preview by `move` with `page` lines in view, once it shows. */
  scroll(move: ScrollMove, page: number): void;
}

/**
 * The bundles tab's preview (#351). A plan that answers after Escape, or
 * after a newer plan started, is dropped. A plan that fails calls `failed`
 * with why, from a capital as the activity line starts every line (#447), and
 * no preview shows.
 */
export function useBundleAction(
  session: DashboardSession,
  plugins: readonly Plugin[],
  failed: (reason: string) => void,
): BundleAction {
  const [state, setState] = useState<BundleActionState | undefined>();
  const round = useRef(0);
  const open = (verb: BundlePreview['verb'], entry: BundleEntry) => {
    const mine = ++round.current;
    setState({ step: 'planning', verb, name: entry.name });
    void session.planBundle(verb, entry.ref).then((outcome) => {
      if (round.current !== mine) return;
      if (outcome.kind === 'failed') {
        setState(undefined);
        failed(capital(outcome.reason));
        return;
      }
      const { preview } = outcome;
      setState({
        step: 'preview',
        preview,
        lines: previewLines(preview, plugins, entry.where),
        top: 0,
      });
    });
  };
  const cancel = () => {
    round.current++;
    setState(undefined);
  };
  const scroll = (move: ScrollMove, page: number) => {
    if (state?.step !== 'preview') return;
    const last = Math.max(0, state.lines.length - page);
    setState({ ...state, top: scrollTo(move, state.top, last + 1, page) });
  };
  return { state, open, cancel, scroll };
}

/** The tab's body while a preview is planned or shows, in `rows` rows. */
export function BundlePreviewBody({
  state,
  rows,
  width,
  spinner,
  colors,
}: {
  state: BundleActionState;
  rows: number;
  width: number;
  spinner: string;
  colors: Palette;
}): ReactNode {
  if (state.step === 'planning') {
    return (
      <Blank
        state={planning(state.verb, state.name, spinner)}
        rows={rows}
        width={width}
        indent={ROW_MARKER}
        colors={colors}
      />
    );
  }
  return <LinesView lines={state.lines} top={state.top} rows={rows} colors={colors} />;
}
