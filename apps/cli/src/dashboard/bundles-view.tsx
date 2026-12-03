/**
 * The BUNDLES tab (#350), variant C of the verdict on #29: one full-width
 * table of bundles with a detail strip, the shape of a backend tab. Enter
 * opens the bundle at the cursor as a package table with the bundle that
 * supplied each package, `f` steps that table through its suppliers, and
 * Escape goes back. The tab reads its bundles the first time it opens, and
 * r reads them again with the backends' checks.
 *
 * It reads only. No action key does anything here yet.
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
import type { KeyHint } from '../ui/hints';
import { ARROW_KEYS } from '../ui/hints';
import { capital } from '../ui/log';
import { GLYPHS, type Role } from '../ui/theme';
import { Blank, type BlankState } from './blank';
import {
  type BundleEntry,
  type BundlePackageRow,
  type BundleRow,
  type BundleState,
  bundleRows,
  stateLabel,
  suppliedBy,
  supplierOrder,
} from './bundles';
import type { BackendCheck } from './checks';
import { COLUMN_GAP, DETAIL_GAP, DETAIL_STATE_GAP, HEAD_GAP, TAB_GAP, spaces } from './layout';
import { type Palette, Pill } from './pill';
import { STATES, fitCell, fitWords, stateText } from './rows';
import { scrollKey } from './scroll';
import { type FixedColumn, ROW_MARKER, fitColumns } from './size';
import { isReturn } from './widgets';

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

/** Where the tab's cursors are: on the bundle table, or in one bundle's package table. */
interface Cursor {
  readonly at: number;
  /** The key of the bundle Enter opened. */
  readonly opened?: string;
  readonly packageAt: number;
  /** The place in the bundle's supplier order `f` has reached. */
  readonly supplier: number;
}

/** What the tab shows now, from its read, its cursors and the backends' checks. */
export interface BundleTabView {
  readonly rows: readonly BundleRow[];
  readonly at: number;
  /** The bundle Enter opened, while its package table shows. */
  readonly open?: BundleRow;
  /** The suppliers `f` steps through, and the one it is on: undefined for every package. */
  readonly suppliers: readonly (string | undefined)[];
  readonly supplier: string | undefined;
  /** The open bundle's packages the supplier filter keeps. */
  readonly packages: readonly BundlePackageRow[];
  readonly packageAt: number;
}

const last = (length: number): number => Math.max(0, length - 1);

/** The view `cursor` gives over `entries`, each package judged by `checks`. */
function tabView(
  entries: readonly BundleEntry[],
  cursor: Cursor,
  plugins: readonly Plugin[],
  checks: ReadonlyMap<string, BackendCheck>,
): BundleTabView {
  const rows = bundleRows(entries, plugins, checks);
  const at = Math.min(cursor.at, last(rows.length));
  const open = rows.find((r) => r.entry.key === cursor.opened);
  if (open === undefined)
    return { rows, at, suppliers: [], supplier: undefined, packages: [], packageAt: 0 };
  const suppliers = supplierOrder(open.entry);
  const supplier = suppliers[cursor.supplier % suppliers.length];
  const packages = suppliedBy(open.packages, supplier);
  return {
    rows,
    at,
    open,
    suppliers,
    supplier,
    packages,
    packageAt: Math.min(cursor.packageAt, last(packages.length)),
  };
}

/** The tab: what it shows, and its keys. */
export interface BundleTab {
  readonly view: BundleTabView;
  /**
   * Answer one key with `page` rows in view. True when the tab took it: a
   * scroll key, Enter on a bundle, and Escape or `f` in a bundle.
   */
  key(key: { readonly name: string; readonly shift: boolean }, page: number): boolean;
}

/** The tab's cursors over the read in `load`, with each package judged by `checks`. */
export function useBundleTab(
  load: BundleLoad,
  plugins: readonly Plugin[],
  checks: ReadonlyMap<string, BackendCheck>,
): BundleTab {
  const [cursor, setCursor] = useState<Cursor>({ at: 0, packageAt: 0, supplier: 0 });
  // Keys that land in one frame each move the cursor the one before left.
  const latest = useRef(cursor);
  latest.current = cursor;
  const entries = load.state.step === 'done' ? load.state.entries : [];
  const view = tabView(entries, cursor, plugins, checks);
  const key = (pressed: { readonly name: string; readonly shift: boolean }, page: number) => {
    const now = tabView(entries, latest.current, plugins, checks);
    const move = (next: Cursor) => {
      latest.current = next;
      setCursor(next);
      return true;
    };
    if (now.open === undefined) {
      const to = scrollKey(pressed, now.at, now.rows.length, page);
      if (to !== undefined) return move({ ...latest.current, at: to });
      const row = now.rows[now.at];
      if (isReturn(pressed) && row !== undefined) {
        return move({ at: now.at, opened: row.entry.key, packageAt: 0, supplier: 0 });
      }
      return false;
    }
    const to = scrollKey(pressed, now.packageAt, now.packages.length, page);
    if (to !== undefined) return move({ ...latest.current, packageAt: to });
    if (pressed.name === 'escape') return move({ at: now.at, packageAt: 0, supplier: 0 });
    if (pressed.name === 'f') {
      const supplier = (latest.current.supplier + 1) % now.suppliers.length;
      return move({ ...latest.current, packageAt: 0, supplier });
    }
    return false;
  };
  return { view, key };
}

/** The hint line on the bundle table, and in an open bundle. */
export function bundleHints(open: boolean): readonly KeyHint[] {
  return [
    ...(open
      ? [
          { key: 'esc', action: 'Back', drop: 6 },
          { key: ARROW_KEYS, action: 'Move', drop: 5 },
          { key: 'f', action: 'Supplied by', drop: 4 },
        ]
      : [
          { key: 'tab', action: 'Next', drop: 5 },
          { key: 'shift+tab', action: 'Back', drop: 1 },
          { key: ARROW_KEYS, action: 'Move', drop: 6 },
          { key: 'enter', action: 'Open', drop: 4 },
        ]),
    { key: 'r', action: 'Check', drop: 3 },
    { key: 'o', action: 'Output', drop: 2 },
    { key: '?', action: 'Help' },
    { key: 'q', action: 'Quit' },
  ];
}

/** How each bundle state reads in the state column and the detail strip. */
const BUNDLE_STATES: Readonly<Record<BundleState, readonly [glyph: string, role: Role]>> = {
  realized: [GLYPHS.success, 'good'],
  partial: [GLYPHS.warning, 'warning'],
  'not-adopted': [GLYPHS.unmarked, 'muted'],
  moved: [GLYPHS.warning, 'accent'],
  shadowed: [GLYPHS.bullet, 'muted'],
  checking: [GLYPHS.activity, 'muted'],
  unresolved: [GLYPHS.error, 'bad'],
};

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
  { id: 'source', cells: 8 },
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

/** `text` in a column of `cells` cells, the gap last unless the column is. */
const columnText = (text: string, cells: number, lastColumn: boolean): string =>
  lastColumn ? fitCell(text, cells) : `${fitCell(text, cells - COLUMN_GAP)}${spaces(COLUMN_GAP)}`;

function bundleCell(row: BundleRow, column: BundleColumn): readonly [text: string, role: Role] {
  const total = row.packages.length;
  switch (column) {
    case 'bundle':
      return [row.entry.name, row.state === 'shadowed' ? 'muted' : 'text'];
    case 'source':
      return [row.entry.source, 'muted'];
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
      return [row.subtype === undefined ? row.backend : `${row.backend} ${row.subtype}`, 'muted'];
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

/** One row of either table: the cursor's marker, then each cell in its role. */
function TableLine<Id extends string>({
  cells,
  columns,
  cursor,
  first,
  colors,
}: {
  cells: (id: Id) => readonly [text: string, role: Role];
  columns: readonly FixedColumn<Id>[];
  cursor: boolean;
  first: Id;
  colors: Palette;
}): ReactNode {
  return (
    <text wrapMode="none">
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
  return <text wrapMode="none" fg={colors.muted}>{`${spaces(ROW_MARKER)}${text}`}</text>;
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

const NEXT_TAB: KeyHint = { key: 'tab', action: 'Next tab' };

/** The tab's state while the read runs. */
const reading = (spinner: string): BlankState => ({
  glyph: spinner,
  role: 'muted',
  title: 'Reading bundles',
  why: 'Reading the bundle definitions, the cache and state.yaml.',
  keys: [NEXT_TAB],
});

/** The tab's state when the read did not finish. */
const readFailed = (reason: string): BlankState => ({
  glyph: GLYPHS.error,
  role: 'bad',
  title: 'Could not read bundles',
  why: reason,
  keys: [{ key: 'r', action: 'Read again' }],
});

/** The tab's state when no bundle is defined or adopted. */
const NO_BUNDLES: BlankState = {
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'No bundles',
  why: 'No bundle is defined inline, in the bundles directory or in the cache, and the applist adopts none.',
  keys: [NEXT_TAB],
};

/** An open bundle's state when the supplier filter keeps no package. */
const noPackages = (supplier: string | undefined): BlankState => ({
  glyph: GLYPHS.info,
  role: 'muted',
  title: 'No packages',
  why:
    supplier === undefined
      ? 'This bundle resolves to no package.'
      : `${supplier} supplies no package that a bundle before it did not.`,
  keys: [
    { key: 'f', action: 'Supplied by' },
    { key: 'esc', action: 'Back' },
  ],
});

/**
 * The tab's body in `rows` rows: the read's state, the bundle table, or the
 * open bundle's supplier line and package table, each from row `first`.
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
}: {
  load: BundleLoadState;
  view: BundleTabView;
  first: number;
  rows: number;
  width: number;
  spinner: string;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const blank = (state: BlankState, height: number) => (
    <Blank state={state} rows={height} width={width} indent={ROW_MARKER} colors={colors} />
  );
  if (load.step === 'idle' || load.step === 'loading') return blank(reading(spinner), rows);
  if (load.step === 'failed') return blank(readFailed(load.reason), rows);
  const { open } = view;
  if (open === undefined) {
    const columns = fitColumns(BUNDLE_COLUMNS, BUNDLE_DROP, width);
    if (view.rows.length === 0) return blank(NO_BUNDLES, rows);
    return (
      <>
        <HeadLine columns={columns} heads={BUNDLE_HEADS} colors={colors} />
        {view.rows.slice(first, first + bundleBodyRows(rows, false)).map((row, i) => (
          <TableLine
            key={row.entry.key}
            cells={(id: BundleColumn) => bundleCell(row, id)}
            columns={columns}
            cursor={first + i === view.at}
            first="bundle"
            colors={colors}
          />
        ))}
      </>
    );
  }
  const columns = fitColumns(PACKAGE_COLUMNS, PACKAGE_DROP, width);
  return (
    <>
      <SupplierLine view={view} roundPills={roundPills} colors={colors} />
      <HeadLine columns={columns} heads={PACKAGE_HEADS} colors={colors} />
      {view.packages.length === 0
        ? blank(noPackages(view.supplier), bundleBodyRows(rows, true))
        : view.packages
            .slice(first, first + bundleBodyRows(rows, true))
            .map((row, i) => (
              <TableLine
                key={row.key}
                cells={(id: PackageColumn) => packageCell(row, id, open.entry.name)}
                columns={columns}
                cursor={first + i === view.packageAt}
                first="name"
                colors={colors}
              />
            ))}
    </>
  );
}

/** Rows a table body of the tab holds in `rows`: past its head, and the supplier line of an open bundle. */
export const bundleBodyRows = (rows: number, open: boolean): number =>
  Math.max(0, rows - 1 - (open ? 1 : 0));

/** Lines the tab's detail strip takes under its rule: one more than a backend tab's. */
export const BUNDLE_DETAIL_LINES = 3;

/** The strip under the bundle table: the bundle at the cursor, or the package in an open bundle. */
export function BundleStrip({
  view,
  width,
  colors,
}: {
  view: BundleTabView;
  width: number;
  colors: Palette;
}): ReactNode {
  const line = (text: string, role: Role = 'muted') => (
    <text wrapMode="none" fg={colors[role]}>
      {fitWords(text, width).trimEnd()}
    </text>
  );
  const { open } = view;
  if (open !== undefined) {
    const row = view.packages[view.packageAt];
    if (row === undefined) return line(`${open.entry.name} has no package to show here.`);
    const target = row.subtype === undefined ? row.backend : `${row.backend} ${row.subtype}`;
    const where = [
      `${capital(target)}, supplied by ${row.from}`,
      ...(row.pin === undefined ? [] : [`pinned at ${row.pin}`]),
    ].join(', ');
    return (
      <>
        <text wrapMode="none">
          <span fg={colors.text} attributes={TextAttributes.BOLD}>
            {row.name}
          </span>
          {row.installed === undefined ? null : (
            <span fg={colors.muted}>{`${spaces(DETAIL_GAP)}${row.installed}`}</span>
          )}
          {row.state === 'outdated' && row.latest !== undefined ? (
            <span fg={colors.good}>{` ${GLYPHS.arrow} ${row.latest}`}</span>
          ) : null}
          <span fg={colors[STATES[row.state][2]]}>
            {`${spaces(DETAIL_STATE_GAP)}${stateText(row.state)}`}
          </span>
        </text>
        {line(row.reason ?? where)}
        {line(
          `${view.packages.length} of ${open.packages.length} packages, ${
            view.supplier === undefined ? 'from every supplier' : `supplied by ${view.supplier}`
          }`,
        )}
      </>
    );
  }
  const row = view.rows[view.at];
  if (row === undefined) return line('The bundle at the cursor shows here.');
  const { entry } = row;
  const [, role] = BUNDLE_STATES[row.state];
  const chain = entry.parents.length === 0 ? [] : [...entry.parents, entry.name];
  const where = `${capital(entry.where)}${
    chain.length === 0 ? '' : `, resolves through ${chain.join(` ${GLYPHS.arrow} `)}`
  }`;
  return (
    <>
      <text wrapMode="none">
        <span fg={colors.text} attributes={TextAttributes.BOLD}>
          {entry.name}
        </span>
        {entry.description === undefined ? null : (
          <span fg={colors.muted}>{`${spaces(DETAIL_GAP)}${entry.description}`}</span>
        )}
        <span fg={colors[role]}>{`${spaces(DETAIL_STATE_GAP)}${bundleStateText(row)}`}</span>
      </text>
      {line(where)}
      {line(...stripNote(row))}
    </>
  );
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
