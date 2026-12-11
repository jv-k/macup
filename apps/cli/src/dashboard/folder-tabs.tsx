/**
 * The folder tabs over the package card (layout H, ADR 0100): three rows of
 * box-drawing characters. The first holds the tabs' tops, the second their
 * labels between their sides, and the third is the package card's top edge,
 * which opens under the selected tab.
 *
 * The plugin tabs sit on the left. Those that do not fit are counted as
 * `‹N` and `N›` at the ends, and a click on a count opens the nearest
 * hidden tab, so the tabs scroll. `+ BUNDLES` sits on its own at the right
 * end, and an INFO tab follows it while Info is available. While the applist
 * disables any plugin, a plain note before `+ BUNDLES` counts them, as
 * `+ 2 disabled`, and a click on it opens Settings (ADR 0099). The note
 * shows only where every plugin tab fits beside it, so it drops before any
 * tab does and never hides a count.
 * A tab's marker follows its label (`rows.ts`, `tabMark`), and a tab whose
 * check still runs shows the spinner as its marker. While Alt is held, each
 * tab shows its key before its label: `1` to `9`, `b` for BUNDLES and `I`
 * for INFO.
 *
 * The card's title, where it has one, sits in the top edge between the
 * plugin tabs and BUNDLES. A filter after it, as the BUNDLES tab's, keeps
 * {@link FILTER_ROOM} cells from the tabs at the most, and a filter longer
 * than its room shows its end after an ellipsis, so a long one hides neither
 * the tabs nor its own end.
 *
 * The docked Info card has a folder tab of its own, {@link InfoTab}:
 * `✕ INFO <name>`, whose cross closes the card. The INFO tab here hides while
 * it shows.
 *
 * @module
 */

import { type MouseEvent, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { clipToWidth, visualWidth } from '../ui/width';
import { borderColor } from './card';
import { BUNDLES_KEY, INFO_KEY, tabKey } from './keymap';
import { FOLDER_LEAD, FOLDER_ROWS, TITLE_GAP, spaces } from './layout';
import { AltCap, type Palette } from './pill';
import { type TabMark, fitEnd } from './rows';
import { altCapCells, tabsFit } from './size';
import { markText } from './tab-bar';
import { BUNDLES_TAB, type Tab } from './tabs';

/** The INFO tab's label. */
const INFO_LABEL = 'INFO';

/** Cells of edge either end of the row: the corner, then the lead up to the first tab. */
const EDGE_END = 1 + FOLDER_LEAD;

/** Cells between the plugin tabs and the tabs at the right end, at the least. */
const GROUP_GAP = 1;

/** Cells between the card's title and the filter after it. */
const FILTER_GAP = 2;

/** The fewest cells of the filter that show: the ellipsis and a few characters. */
const FILTER_MIN = 4;

/** The most cells a filter after the title keeps from the plugin tabs: the ellipsis and its last characters. */
const FILTER_ROOM = 12;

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
  alt,
  spinner,
  title,
  filter,
  info,
  disabled = 0,
  colors,
  onOpen,
  onInfo,
  onDisabled,
}: {
  tabs: readonly Tab[];
  marks: readonly (TabMark | undefined)[];
  selected: number;
  width: number;
  /** Whether the tabs carry their markers. */
  badges: boolean;
  /** Whether Alt is held, so each tab shows its key. */
  alt: boolean;
  /** The spinner's frame, the marker of a tab whose check still runs. */
  spinner?: string | undefined;
  /** The package card's title, in the edge between the plugin tabs and BUNDLES. */
  title?: string | undefined;
  /** A filter after the title, which takes only the room the tabs leave it. */
  filter?: string | undefined;
  info: boolean;
  /** How many plugins the applist disables, which the note counts. None when absent. */
  disabled?: number;
  colors: Palette;
  onOpen: (index: number) => void;
  /** The press on the note, which opens Settings. */
  onDisabled?: () => void;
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
  const filterCells =
    filter === undefined ? 0 : FILTER_GAP + Math.min(visualWidth(filter), FILTER_ROOM);
  const room = width - 2 * EDGE_END - rightCells - Math.max(GROUP_GAP, titleCells + filterCells);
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
  // The note keeps a gap from the tabs and from `+ BUNDLES`, and shows only
  // where every plugin tab does.
  const noteText = disabled > 0 ? `+ ${disabled} disabled` : '';
  const note =
    noteText !== '' &&
    fit.start === 0 &&
    fit.end === left.length &&
    between >= visualWidth(noteText) + 2 * GROUP_GAP
      ? noteText
      : '';
  // The package card is the focused card, so its edge takes the accent colour.
  const edge = borderColor(true, colors);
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
  // The title sits in the edge between the groups, where it fits with a rule
  // either side, and the filter after it in what is left, its end in view.
  const filterRoom = between - titleCells - FILTER_GAP;
  const shownTitle =
    filter === undefined || filterRoom < FILTER_MIN
      ? titleText
      : `${titleText}${spaces(FILTER_GAP - TITLE_GAP)}${fitEnd(filter, filterRoom)}${spaces(TITLE_GAP)}`;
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
          {spaces(
            Math.max(0, between - visualWidth(after) - (note === '' ? 0 : visualWidth(note) + 1)),
          )}
        </text>
        {note === '' ? null : (
          <text wrapMode="none" flexShrink={0} fg={colors.muted} onMouseDown={onDisabled}>
            {`${note} `}
          </text>
        )}
        {right.map(face)}
      </box>
      <text wrapMode="none" fg={edge}>
        <span>{`${GLYPHS.cornerTopLeft}${lead}`}</span>
        {shown.map(foot)}
        {titled ? (
          <>
            <span>{GLYPHS.rule}</span>
            <span fg={colors.accent}>{shownTitle}</span>
            <span>{GLYPHS.rule.repeat(between - visualWidth(shownTitle) - 1)}</span>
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

/** The Info tab's cross, with a cell of padding each side. */
const INFO_CLOSE = ` ${GLYPHS.close} `;

/** Cells between the INFO word and the package's name. */
const INFO_NAME_GAP = 2;

/**
 * The docked Info card's folder tab (layout H), `width` cells wide, the
 * card's width: `✕ INFO <name>` over the card, whose top edge it draws and
 * opens under the tab. A click on the cross calls `onClose`. While Alt is
 * held, the INFO key shows before the word. A name too long for the tab is
 * cut with an ellipsis.
 */
export function InfoTab({
  name,
  width,
  alt,
  colors,
  onClose,
}: {
  name: string;
  width: number;
  alt: boolean;
  colors: Palette;
  onClose: (event: MouseEvent) => void;
}): ReactNode {
  const cap = alt ? INFO_KEY : undefined;
  // The tab's cells inside its sides past the name, and the room the name has.
  const fixed = visualWidth(INFO_CLOSE) + altCapCells(cap, true) + visualWidth(INFO_LABEL) + 1;
  const room = width - 2 * EDGE_END - 2 - fixed - INFO_NAME_GAP;
  const shownName = name === '' || room < 1 ? '' : clipToWidth(name, room);
  const nameText = shownName === '' ? '' : `${spaces(INFO_NAME_GAP)}${shownName}`;
  const inner = fixed + visualWidth(nameText);
  const edge = borderColor(false, colors);
  return (
    <box flexDirection="column" height={FOLDER_ROWS} flexShrink={0}>
      <text wrapMode="none" fg={edge}>
        {`${spaces(EDGE_END)}${GLYPHS.cornerTopLeft}${GLYPHS.rule.repeat(inner)}${GLYPHS.cornerTopRight}`}
      </text>
      <box flexDirection="row" height={1}>
        <text wrapMode="none" flexShrink={0} fg={edge}>
          {`${spaces(EDGE_END)}${GLYPHS.side}`}
        </text>
        <text wrapMode="none" flexShrink={0} fg={colors.bad} onMouseDown={onClose}>
          {INFO_CLOSE}
        </text>
        <text wrapMode="none" flexShrink={0}>
          <AltCap cap={cap} gap colors={colors} />
          <span fg={colors.accent} attributes={TextAttributes.BOLD}>
            {INFO_LABEL}
          </span>
          <span fg={colors.muted}>{nameText}</span>
          <span fg={edge}>{` ${GLYPHS.side}`}</span>
        </text>
      </box>
      <text wrapMode="none" fg={edge}>
        {`${GLYPHS.cornerTopLeft}${GLYPHS.rule.repeat(EDGE_END - 1)}${GLYPHS.cornerBottomRight}${spaces(inner)}${GLYPHS.cornerBottomLeft}${GLYPHS.rule.repeat(Math.max(0, width - EDGE_END - inner - 3))}${GLYPHS.cornerTopRight}`}
      </text>
    </box>
  );
}
