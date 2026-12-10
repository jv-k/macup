/**
 * The folder tabs over the package card (layout H, ADR 0100): three rows of
 * box-drawing characters. The first holds the tabs' tops, the second their
 * labels between their sides, and the third is the package card's top edge,
 * which opens under the selected tab.
 *
 * The plugin tabs sit on the left. Those that do not fit are counted as
 * `‹N` and `N›` at the ends, and a click on a count opens the nearest
 * hidden tab, so the tabs scroll. `+ BUNDLES` sits on its own at the right
 * end, and an INFO tab follows it while Info is available and not docked.
 * A tab's marker follows its label (`rows.ts`, `tabMark`), and a tab whose
 * check still runs shows the spinner as its marker. While Alt is held, each
 * tab shows its key before its label: `1` to `9`, `b` for BUNDLES and `I`
 * for INFO.
 *
 * The card's title, where it has one, sits in the top edge between the
 * plugin tabs and BUNDLES.
 *
 * @module
 */

import { type MouseEvent, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { borderColor } from './card';
import { BUNDLES_KEY, INFO_KEY, tabKey } from './keymap';
import { FOLDER_LEAD, FOLDER_ROWS, TITLE_GAP, spaces } from './layout';
import { AltCap, type Palette } from './pill';
import type { TabMark } from './rows';
import { altCapCells, tabsFit } from './size';
import { markText } from './tab-bar';
import { BUNDLES_TAB, type Tab } from './tabs';

/** The INFO tab's label. */
const INFO_LABEL = 'INFO';

/** Cells of edge either end of the row: the corner, then the lead up to the first tab. */
const EDGE_END = 1 + FOLDER_LEAD;

/** Cells between the plugin tabs and the tabs at the right end, at the least. */
const GROUP_GAP = 1;

/** One tab as the row draws it. */
interface Face {
  /** Its place in `tabs`, or `tabs.length` for the INFO tab. */
  readonly index: number;
  readonly label: string;
  /** Its Alt key, shown while Alt is held. */
  readonly cap: string | undefined;
  /** Its marker's text and colour's role. */
  readonly mark: readonly [text: string, role: 'muted' | 'warning' | 'good'] | undefined;
  /** Cells between its two sides. */
  readonly inner: number;
}

/** Cells a tab takes with its two sides. */
const faceCells = (face: Face): number => face.inner + 2;

/** A tab's face: its label, its key while Alt is held, its marker, and the cells between its sides. */
function faceOf(index: number, label: string, cap: string | undefined, mark: Face['mark']): Face {
  const inner =
    1 +
    altCapCells(cap, true) +
    visualWidth(label) +
    (mark === undefined ? 0 : 1 + visualWidth(mark[0])) +
    1;
  return { index, label, cap, mark, inner };
}

/**
 * The folder tabs `width` cells wide, the package card's width. A click on a
 * tab or on a count of hidden tabs calls `onOpen` with the tab's place, and
 * a click on the INFO tab calls `onInfo`. `info` says whether the INFO tab
 * shows.
 */
export function FolderTabs({
  tabs,
  marks,
  selected,
  width,
  badges,
  focused,
  alt,
  spinner,
  title,
  info,
  colors,
  onOpen,
  onInfo,
}: {
  tabs: readonly Tab[];
  marks: readonly (TabMark | undefined)[];
  selected: number;
  width: number;
  /** Whether the tabs carry their markers. */
  badges: boolean;
  /** Whether the package card is focused, so its edge takes the accent colour. */
  focused: boolean;
  /** Whether Alt is held, so each tab shows its key. */
  alt: boolean;
  /** The spinner's frame, the marker of a tab whose check still runs. */
  spinner?: string | undefined;
  /** The package card's title, in the edge between the plugin tabs and BUNDLES. */
  title?: string | undefined;
  info: boolean;
  colors: Palette;
  onOpen: (index: number) => void;
  /** The press on the INFO tab, with the click, which it may keep from the screen behind the tabs. */
  onInfo: (event: MouseEvent) => void;
}): ReactNode {
  const markOf = (i: number): Face['mark'] => {
    const mark = badges ? markText(marks[i]) : undefined;
    if (mark === undefined || marks[i]?.kind !== 'checking' || !spinner) return mark;
    return [spinner, mark[1]];
  };
  const faces = tabs.map((tab, i) => {
    const bundles = tab.id === BUNDLES_TAB;
    const key = bundles ? BUNDLES_KEY : tabKey(i);
    const label = `${bundles ? '+ ' : ''}${tab.label.toUpperCase()}`;
    return faceOf(i, label, alt ? key : undefined, markOf(i));
  });
  const left = faces.filter((f) => tabs[f.index]?.id !== BUNDLES_TAB);
  const right = [
    ...faces.filter((f) => tabs[f.index]?.id === BUNDLES_TAB),
    ...(info ? [faceOf(tabs.length, INFO_LABEL, alt ? INFO_KEY : undefined, undefined)] : []),
  ];
  const rightCells = right.reduce((sum, f) => sum + faceCells(f), 0);
  // The title keeps its room, a rule cell either side, before the plugin tabs take theirs.
  const titleText = title === undefined ? '' : `${spaces(TITLE_GAP)}${title}${spaces(TITLE_GAP)}`;
  const titleCells = titleText === '' ? 0 : visualWidth(titleText) + 2;
  const room = width - 2 * EDGE_END - rightCells - Math.max(GROUP_GAP, titleCells);
  const at = left.findIndex((f) => f.index === selected);
  const fit = tabsFit(left.map(faceCells), Math.max(0, at), room);
  const shown = left.slice(fit.start, fit.end);
  const before = fit.start > 0 ? `${GLYPHS.overflowLeft}${fit.start} ` : '';
  const after = fit.end < left.length ? ` ${left.length - fit.end}${GLYPHS.overflowRight}` : '';
  const tabCells = shown.reduce((sum, f) => sum + faceCells(f), 0);
  // Cells between the plugin tabs and the right end's, on every row.
  const between = Math.max(
    GROUP_GAP,
    width - 2 * EDGE_END - visualWidth(before) - tabCells - rightCells,
  );
  const edge = borderColor(focused, colors);
  const sideColor = (f: Face) => (f.index === selected ? edge : colors.muted);
  const press = (f: Face) => (event: MouseEvent) =>
    f.index === tabs.length ? onInfo(event) : onOpen(f.index);

  const top = (f: Face) => (
    <span key={f.index} fg={sideColor(f)}>
      {`${GLYPHS.cornerTopLeft}${GLYPHS.rule.repeat(f.inner)}${GLYPHS.cornerTopRight}`}
    </span>
  );
  const face = (f: Face) => {
    const open = f.index === selected;
    return (
      <text key={f.index} wrapMode="none" flexShrink={0} onMouseDown={press(f)}>
        <span fg={sideColor(f)}>{`${GLYPHS.side} `}</span>
        <AltCap cap={f.cap} gap colors={colors} />
        <span
          fg={open ? colors.accent : colors.muted}
          {...(open ? { attributes: TextAttributes.BOLD } : {})}
        >
          {f.label}
        </span>
        {f.mark === undefined ? null : <span fg={colors[f.mark[1]]}>{` ${f.mark[0]}`}</span>}
        <span fg={sideColor(f)}>{` ${GLYPHS.side}`}</span>
      </text>
    );
  };
  const foot = (f: Face) => (
    <span key={f.index}>
      {f.index === selected
        ? `${GLYPHS.cornerBottomRight}${spaces(f.inner)}${GLYPHS.cornerBottomLeft}`
        : `${GLYPHS.joinUp}${GLYPHS.rule.repeat(f.inner)}${GLYPHS.joinUp}`}
    </span>
  );
  // The title sits in the edge between the groups, where it fits with a rule either side.
  const titled = titleCells > 0 && titleCells <= between;
  const lead = GLYPHS.rule.repeat(EDGE_END - 1 + visualWidth(before));

  return (
    <box flexDirection="column" height={FOLDER_ROWS} flexShrink={0}>
      <text wrapMode="none">
        <span>{spaces(EDGE_END + visualWidth(before))}</span>
        {shown.map(top)}
        <span>{spaces(between)}</span>
        {right.map(top)}
      </text>
      <box flexDirection="row" height={1}>
        <text wrapMode="none" flexShrink={0}>
          {spaces(EDGE_END)}
        </text>
        {before === '' ? null : (
          <text
            wrapMode="none"
            flexShrink={0}
            fg={colors.muted}
            onMouseDown={() => onOpen((left[fit.start - 1] as Face).index)}
          >
            {before}
          </text>
        )}
        {shown.map(face)}
        {after === '' ? null : (
          <text
            wrapMode="none"
            flexShrink={0}
            fg={colors.muted}
            onMouseDown={() => onOpen((left[fit.end] as Face).index)}
          >
            {after}
          </text>
        )}
        <text wrapMode="none" flexShrink={0}>
          {spaces(Math.max(0, between - visualWidth(after)))}
        </text>
        {right.map(face)}
      </box>
      <text wrapMode="none" fg={edge}>
        <span>{`${GLYPHS.cornerTopLeft}${lead}`}</span>
        {shown.map(foot)}
        {titled ? (
          <>
            <span>{GLYPHS.rule}</span>
            <span fg={focused ? colors.accent : colors.muted}>{titleText}</span>
            <span>{GLYPHS.rule.repeat(between - visualWidth(titleText) - 1)}</span>
          </>
        ) : (
          <span>{GLYPHS.rule.repeat(between)}</span>
        )}
        {right.map(foot)}
        <span>{`${GLYPHS.rule.repeat(EDGE_END - 1)}${GLYPHS.cornerTopRight}`}</span>
      </text>
    </box>
  );
}
