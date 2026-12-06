/**
 * The top bar's tabs and the package card's section control (#445, ADR 0064).
 *
 * The open tab's label is drawn in the accent colour and underlined, and the
 * others in muted text, so the open tab reads without colour too. After a
 * label comes its marker (`rows.ts`, `tabMark`): `↓N` in the warning colour
 * when N tracked packages have an update, `✔` in the good colour when every
 * one is current. When the tabs overflow, `‹N` and `N›` at the ends say how
 * many are hidden on each side, and a click on one opens the nearest hidden
 * tab. A click on a tab opens it. At the right end sit the buttons that open
 * the floating windows (#446): Doctor, System and About, each opened by a
 * click as its key opens it.
 *
 * The section control switches the package card between the tracked
 * packages and every installed one. The active half is filled, as a selected
 * pill is, and each half shows its count. A click on a half picks it.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import {
  BUTTON_PADDING,
  CARD_HEADER_ROWS,
  CLIP_GAP,
  CONTROL_GAP,
  PILL_PADDING,
  TAB_BAR_ROWS,
  TAB_GAP,
  TAB_PADDING,
  spaces,
} from './layout';
import { type Palette, selectedFill } from './pill';
import type { TabMark } from './rows';
import { tabWindow } from './size';
import type { Tab } from './tabs';

/** A marker's text and its colour's role. */
function markText(
  mark: TabMark | undefined,
): readonly [text: string, role: 'muted' | 'warning' | 'good'] | undefined {
  if (mark === undefined) return undefined;
  switch (mark.kind) {
    case 'checking':
      return [GLYPHS.activity, 'muted'];
    case 'outdated':
      return [`${GLYPHS.down}${mark.count}`, 'warning'];
    case 'current':
      return [GLYPHS.success, 'good'];
  }
}

/** The text after a tab's label: a blank, then its marker, when the bar has room for markers. */
const markerText = (mark: TabMark | undefined, badges: boolean): string => {
  const text = badges ? markText(mark)?.[0] : undefined;
  return text === undefined ? '' : `${spaces(TAB_PADDING)}${text}`;
};

/**
 * Cells one tab takes: its label and marker, then its padding. The padding
 * of both sides goes after the label, so the first tab starts on the left
 * edge the cards and the hint line share.
 */
const tabCells = (tab: Tab, mark: TabMark | undefined, badges: boolean): number =>
  visualWidth(tab.label) + visualWidth(markerText(mark, badges)) + 2 * TAB_PADDING;

/** The cells an overflow arrow and its gap take, for `hidden` tabs. */
const clipCells = (hidden: number): number => 1 + String(hidden).length + CLIP_GAP;

/** The plugin count that opens the top bar: `9 PLUGINS`, or only the number when `short`. */
const countText = (plugins: number, short: boolean): string =>
  `${spaces(PILL_PADDING)}${plugins}${short ? '' : ' PLUGINS'}${spaces(PILL_PADDING)}`;

/** A button at the right end of the top bar, which opens a window. */
export interface BarButton {
  readonly label: string;
  readonly onPress: () => void;
}

/** Cells the top bar's buttons take, each after a gap. */
const buttonsCells = (buttons: readonly BarButton[]): number =>
  buttons.reduce((sum, b) => sum + CONTROL_GAP + headerButtonCells(b.label), 0);

/**
 * The top bar: the plugin count, then the tabs that fit around the open one,
 * then the window buttons at the right end, `width` cells in all, with the
 * hidden tabs counted at each end. A click on a tab, or on a count of hidden
 * tabs, calls `onOpen` with the tab's place.
 */
export function TabBar({
  tabs,
  plugins,
  short,
  marks,
  selected,
  width,
  badges,
  buttons = [],
  colors,
  onOpen,
}: {
  tabs: readonly Tab[];
  /** How many plugins the bar's count shows. */
  plugins: number;
  /** Whether the count shows only its number, as it does in a narrow terminal. */
  short: boolean;
  marks: readonly (TabMark | undefined)[];
  selected: number;
  width: number;
  badges: boolean;
  /** The window buttons at the right end, which show only where the bar has room for them. */
  buttons?: readonly BarButton[];
  colors: Palette;
  onOpen: (index: number) => void;
}): ReactNode {
  const count = countText(plugins, short);
  const room = width - visualWidth(count) - CLIP_GAP - buttonsCells(buttons);
  const cells = tabs.map((t, i) => tabCells(t, marks[i], badges));
  let [start, end] = tabWindow(cells, selected, room);
  // A clipped bar keeps room for an arrow at each end, wide enough for any count.
  if (start > 0 || end < tabs.length)
    [start, end] = tabWindow(cells, selected, room - 2 * clipCells(tabs.length));
  const pad = spaces(TAB_PADDING);
  // The count is a muted pill, filled where the theme gives it a fill and inverted where not.
  const fill =
    colors.pillMuted === undefined
      ? { attributes: TextAttributes.INVERSE | TextAttributes.BOLD }
      : { fg: colors.pillMutedText, bg: colors.pillMuted, attributes: TextAttributes.BOLD };
  const parts: ReactNode[] = [
    <text key="count" wrapMode="none">
      <span {...fill}>{count}</span>
      <span>{spaces(CLIP_GAP)}</span>
    </text>,
  ];
  if (start > 0)
    parts.push(
      <text key="before" fg={colors.muted} onMouseDown={() => onOpen(start - 1)}>
        {`${GLYPHS.overflowLeft}${start}${spaces(CLIP_GAP)}`}
      </text>,
    );
  for (let i = start; i < end; i++) {
    const tab = tabs[i] as Tab;
    const open = i === selected;
    const mark = badges ? markText(marks[i]) : undefined;
    if (i > start && TAB_GAP > 0) parts.push(<text key={`gap-${tab.id}`}>{spaces(TAB_GAP)}</text>);
    parts.push(
      <text key={tab.id} wrapMode="none" onMouseDown={() => onOpen(i)}>
        <span
          fg={open ? colors.accent : colors.muted}
          {...(open ? { attributes: TextAttributes.BOLD | TextAttributes.UNDERLINE } : {})}
        >
          {tab.label.toUpperCase()}
        </span>
        {mark === undefined ? null : <span fg={colors[mark[1]]}>{`${pad}${mark[0]}`}</span>}
        <span>{`${pad}${pad}`}</span>
      </text>,
    );
  }
  if (end < tabs.length)
    parts.push(
      <text key="after" fg={colors.muted} onMouseDown={() => onOpen(end)}>
        {`${spaces(CLIP_GAP)}${tabs.length - end}${GLYPHS.overflowRight}`}
      </text>,
    );
  return (
    <box flexDirection="row" height={TAB_BAR_ROWS} flexShrink={0}>
      {parts}
      <box flexGrow={1} />
      {buttons.map((button) => (
        <box key={button.label} flexDirection="row" flexShrink={0}>
          <text>{spaces(CONTROL_GAP)}</text>
          <HeaderButton label={button.label} live colors={colors} onPress={button.onPress} />
        </box>
      ))}
    </box>
  );
}

/** Cells a header button takes around its `label`: its padding. */
export const headerButtonCells = (label: string): number => visualWidth(label) + 2 * BUTTON_PADDING;

/**
 * A button in the package card's header: its word on the theme's faint
 * fill, in the text colour. A button with nothing to do is drawn faint and
 * takes no click.
 */
export function HeaderButton({
  label,
  live,
  colors,
  onPress,
}: {
  label: string;
  live: boolean;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  const pad = spaces(BUTTON_PADDING);
  return (
    <text wrapMode="none" {...(live ? { onMouseDown: onPress } : {})}>
      <span {...(live ? { fg: colors.text, bg: colors.cap } : { fg: colors.muted })}>
        {`${pad}${label}${pad}`}
      </span>
    </text>
  );
}

/** One half of the section control. */
export interface Segment {
  readonly label: string;
  readonly count: number;
}

/** Cells the section control takes. */
export const segmentCells = (segments: readonly Segment[]): number =>
  segments.reduce(
    (sum, s) => sum + visualWidth(s.label) + String(s.count).length + 3 * TAB_PADDING,
    0,
  );

/** The section control: each half's label and count, the active one filled. */
export function Segments({
  segments,
  active,
  colors,
  onPick,
}: {
  segments: readonly Segment[];
  active: number;
  colors: Palette;
  onPick: (index: number) => void;
}): ReactNode {
  const pad = spaces(TAB_PADDING);
  return (
    <box flexDirection="row" height={CARD_HEADER_ROWS} flexShrink={0}>
      {segments.map((segment, i) => {
        const on = i === active;
        // Filled as a selected pill is, or inverted where the theme gives no fill.
        const style = on ? selectedFill(colors) : { fg: colors.muted };
        return (
          <text key={segment.label} wrapMode="none" onMouseDown={() => onPick(i)}>
            <span {...style}>{`${pad}${segment.label}${pad}${segment.count}${pad}`}</span>
          </text>
        );
      })}
    </box>
  );
}
