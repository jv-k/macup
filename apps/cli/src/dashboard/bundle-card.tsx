/**
 * The bundle card on the BUNDLES tab (layout H): the bundle at the cursor,
 * docked beside the bundle list, or floating over it where it cannot dock.
 * It shows the bundle's Status, Source and Packages, where it is defined and
 * why it is in its state, then its packages with a Tracked column.
 *
 * Enter on a bundle moves the cursor into the card's package list, and Enter
 * there opens the Actions menu for the package at it (`keymap.ts`).
 *
 * @module
 */

import type { ReactNode } from 'react';
import { wrapText } from '../ui/log';
import { GLYPHS, type Role } from '../ui/theme';
import { Blank } from './blank';
import { BUNDLE_STATES, type BundleRow, bundleNote, bundleWhere, stateLabel } from './bundles';
import { HeadLine, NO_PACKAGES, TableLine } from './bundles-view';
import { spaces } from './layout';
import type { Palette } from './pill';
import { type Row, STATES, stateText, targetText } from './rows';
import { type FixedColumn, ROW_MARKER, fitColumns } from './size';

/** Cells a fact's label takes, its gap included. */
const FACT_LABEL = 10;

/** Rows between the facts and the package list: a blank row, then the list's head. */
const FACT_GAP_ROWS = 2;

type PackageColumn = 'name' | 'target' | 'installed' | 'latest' | 'pin' | 'tracked' | 'state';

/** The package list's columns and their floors, the gap included. */
const PACKAGE_COLUMNS: readonly FixedColumn<PackageColumn>[] = [
  { id: 'name', cells: 16 },
  { id: 'target', cells: 15 },
  { id: 'installed', cells: 11 },
  { id: 'latest', cells: 11 },
  { id: 'pin', cells: 8 },
  { id: 'tracked', cells: 9 },
  { id: 'state', cells: 15 },
];
const PACKAGE_DROP: readonly PackageColumn[] = ['pin', 'installed', 'target', 'latest'];

const PACKAGE_HEADS: Readonly<Record<PackageColumn, string>> = {
  name: 'Name',
  target: 'Target',
  installed: 'Installed',
  latest: 'Latest',
  pin: 'Pin',
  tracked: 'Tracked',
  state: 'Status',
};

function packageCell(
  row: Row,
  tracked: boolean,
  column: PackageColumn,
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
    case 'tracked':
      return [tracked ? GLYPHS.success : '', 'good'];
    case 'state':
      return [stateText(row.state), STATES[row.state][2]];
  }
}

/**
 * One line of the card's facts: a label, or an empty one on a line a long
 * value wraps onto, then its text. A note's line has no label column.
 */
interface FactLine {
  readonly label: string | undefined;
  readonly text: string;
  readonly role: Role;
}

/**
 * The card's facts for `row`, `width` cells wide: Status, Source where the
 * bundle has one, Packages and Where, each value wrapped under its label,
 * then the bundle's note across the card (`bundleNote`).
 *
 * A card `docked` beside the bundle list leaves out what the list's row
 * already says: the Status, the Source and the installed count. Where says
 * nothing a Source of built-in does not, so a built-in bundle has none.
 */
function factLines(row: BundleRow, width: number, docked: boolean): FactLine[] {
  const { entry } = row;
  const [glyph, stateRole] = BUNDLE_STATES[row.state];
  const counts = [
    String(row.packages.length),
    ...(docked ? [] : [`${row.installed} installed`]),
    ...(row.outdated === 0 ? [] : [`${row.outdated} outdated`]),
  ].join(', ');
  const facts: (readonly [label: string, text: string, role: Role])[] = [
    ...(docked ? [] : ([['Status', `${glyph} ${stateLabel(row)}`, stateRole]] as const)),
    ...(docked || entry.source === undefined ? [] : ([['Source', entry.source, 'muted']] as const)),
    // Docked, the list's row counts the packages, so the card says only how
    // many are outdated, and nothing where none is.
    ...(docked && row.outdated === 0 ? [] : ([['Packages', counts, 'text']] as const)),
    ...(entry.source === 'built-in' ? [] : ([['Where', bundleWhere(entry), 'muted']] as const)),
  ];
  const valueCells = Math.max(1, width - ROW_MARKER - FACT_LABEL);
  const note = bundleNote(row);
  return [
    ...facts.flatMap(([label, text, role]) =>
      wrapText(text, valueCells).map((line, i) => ({
        label: i === 0 ? label : '',
        text: line,
        role,
      })),
    ),
    ...(note === undefined
      ? []
      : wrapText(note.text, Math.max(1, width - ROW_MARKER)).map((line) => ({
          label: undefined,
          text: line,
          role: note.role,
        }))),
  ];
}

/** Rows the card's package list holds in `rows` rows of the card, past the facts, the gap and the head. */
export const bundleCardPage = (
  row: BundleRow,
  rows: number,
  width: number,
  docked: boolean,
): number => Math.max(0, rows - factLines(row, width, docked).length - FACT_GAP_ROWS);

/** Rows the card needs to show every line of `row` at `width`: the floating window's height inside its border. */
export const bundleCardLines = (row: BundleRow, width: number, docked: boolean): number =>
  factLines(row, width, docked).length + FACT_GAP_ROWS + Math.max(1, row.packages.length);

/**
 * The bundle card's contents, `rows` rows of `width` cells: the facts of
 * `row`, then its packages from `first`, each with a `✔` where the applist
 * tracks it (`tracked`, by row key). `focus` is the package at the cursor
 * once Enter moved the cursor into the card. A click on a package calls
 * `onPress` with its index. A `docked` card leaves out what the list says.
 */
export function BundleCard({
  row,
  focus,
  first,
  rows,
  width,
  docked,
  tracked,
  colors,
  onPress,
}: {
  row: BundleRow;
  focus: number | undefined;
  first: number;
  rows: number;
  width: number;
  docked: boolean;
  tracked: ReadonlySet<string>;
  colors: Palette;
  onPress: (index: number) => void;
}): ReactNode {
  const facts = factLines(row, width, docked);
  const page = bundleCardPage(row, rows, width, docked);
  // A column with nothing in it for any package, such as Latest before a
  // bundle is installed, is left out, so the card shows only what it knows.
  const filled = PACKAGE_COLUMNS.filter(
    (c) =>
      c.id === 'name' ||
      c.id === 'state' ||
      row.packages.some((pkg) => packageCell(pkg, tracked.has(pkg.key), c.id)[0] !== ''),
  );
  const columns = fitColumns(filled, PACKAGE_DROP, width);
  return (
    <box width={width} height={rows} flexDirection="column" flexShrink={0}>
      {facts.slice(0, rows).map((fact, i) => (
        <text key={`${fact.label ?? ''}${i}`} wrapMode="none">
          <span
            fg={colors.muted}
          >{`${spaces(ROW_MARKER)}${fact.label?.padEnd(FACT_LABEL) ?? ''}`}</span>
          <span fg={colors[fact.role]}>{fact.text}</span>
        </text>
      ))}
      {rows - facts.length < FACT_GAP_ROWS ? null : (
        <>
          <text> </text>
          <HeadLine columns={columns} heads={PACKAGE_HEADS} colors={colors} />
          {row.packages.length === 0 ? (
            <Blank state={NO_PACKAGES} rows={page} width={width} colors={colors} />
          ) : (
            row.packages
              .slice(first, first + page)
              .map((pkg, i) => (
                <TableLine
                  key={pkg.key}
                  cells={(id: PackageColumn) => packageCell(pkg, tracked.has(pkg.key), id)}
                  columns={columns}
                  cursor={first + i === focus}
                  first="name"
                  colors={colors}
                  onPress={() => onPress(first + i)}
                />
              ))
          )}
        </>
      )}
    </box>
  );
}
