/**
 * The top bar's tabs and the package card's section control (#445, ADR 0064).
 *
 * The open tab's label is drawn in the accent colour and underlined, and the
 * others in muted text, so the open tab reads without colour too. After a
 * label comes its marker (`rows.ts`, `tabMark`): `↓N` in the warning colour
 * when N packages of its Tracked section have an update, `✔` in the good
 * colour when every one is current. When the tabs overflow, `‹N` and `N›` at the ends say how
 * many are hidden on each side, and a click on one opens the nearest hidden
 * tab. A click on a tab opens it. At the right end sit the macup pill and
 * the buttons (#446, #533, #677): Update macup, in the warning colour and
 * only while a newer macup is out (ADR 0098), Refresh, which opens its menu, then the
 * ones that open the floating windows, Info, Doctor, System, Help and About,
 * each pressed by a click as its key presses it. They take only the room
 * the tabs leave, and show their key caps where their words do not fit. The pill shows only in the room the buttons leave, and
 * hides where the plugin count is short. The plugin count and the macup
 * pill are pointed pills (`PointedPill`).
 *
 * While Alt is held (#535), each tab shows its number key, and each button
 * its key, as a bright cap to the left of its label (`AltCap`), and the bar
 * counts the caps' cells as it fits the tabs and buttons.
 *
 * The section control switches the package card between the tracked
 * packages and every installed one. The active half is filled, as a selected
 * pill is, and each half shows its count. A click on a half picks it. While
 * Alt is held, the key that switches it shows before it (#447).
 *
 * @module
 */

import { type ColorInput, type MouseEvent, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { tabKey } from './keymap';
import {
  BUTTON_PADDING,
  CARD_HEADER_ROWS,
  CLIP_GAP,
  CONTROL_GAP,
  TAB_BAR_ROWS,
  TAB_GAP,
  TAB_PADDING,
  spaces,
} from './layout';
import { AltCap, type Palette, PointedPill, brightFill, selectedFill } from './pill';
import type { TabMark } from './rows';
import { type BarForm, altCapCells, pointedPillCells, topBarFit } from './size';
import type { Tab } from './tabs';

/** A marker's text and its colour's role. */
export function markText(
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
 * Cells one tab takes: its Alt key cap when it shows one, its label and
 * marker, then its padding. The padding of both sides goes after the label,
 * so the first tab starts on the left edge the cards and the hint line share.
 */
const tabCells = (
  tab: Tab,
  mark: TabMark | undefined,
  badges: boolean,
  cap: string | undefined,
): number =>
  altCapCells(cap, true) +
  visualWidth(tab.label) +
  visualWidth(markerText(mark, badges)) +
  2 * TAB_PADDING;

/** The plugin count that opens the top bar: `9 PLUGINS`, or only the number when `short`. */
const countText = (plugins: number, short: boolean): string =>
  short ? String(plugins) : `${plugins} PLUGINS`;

/** The brand pill's word, before the window buttons (#533). */
const BRAND = 'macup';

/** A button at the right end of the top bar, which opens a window: its word, its key cap, and its press. */
export interface BarButton extends BarForm {
  /** The press, with the click, which it may keep from the screen behind the bar. */
  readonly onPress: (event: MouseEvent) => void;
  /** Whether it takes a click. One that does not is drawn faint, as Refresh is while a verb or a check runs (#677). */
  readonly live?: boolean;
  /**
   * Whether it calls for a press, as Update macup does (ADR 0098): drawn in
   * dark letters on the warning colour, the theme's orange.
   */
  readonly call?: boolean;
}

/**
 * The top bar: the plugin count, then the tabs that fit around the open one,
 * then the macup pill and the window buttons at the right end in the cells
 * the tabs leave, `width` cells in all, with the hidden tabs counted at each
 * end ({@link topBarFit}). A click on a tab, or on a count of hidden tabs,
 * calls `onOpen` with the tab's place.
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
  keep,
  alt = false,
  roundPills,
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
  /** The window buttons at the right end, in display order, which show only in the room the tabs leave. */
  buttons?: readonly BarButton[];
  /** The buttons' labels in the order a narrow bar keeps them, the one kept longest first (#533). */
  keep?: readonly string[];
  /** Whether Alt is held, so each tab and button shows its key (#535). */
  alt?: boolean;
  /** Whether the pills end in the Powerline arrow, or square where the terminal draws no caps. */
  roundPills: boolean;
  colors: Palette;
  onOpen: (index: number) => void;
}): ReactNode {
  const count = countText(plugins, short);
  const room = width - pointedPillCells(count) - CLIP_GAP;
  const capOf = (i: number) => (alt ? tabKey(i) : undefined);
  const cells = tabs.map((t, i) => tabCells(t, marks[i], badges, capOf(i)));
  const brandCells = short ? 0 : CONTROL_GAP + pointedPillCells(BRAND);
  const fit = topBarFit(cells, selected, room, buttons, { alt, keep, brandCells });
  const { start, end, labels, shown } = fit;
  const pad = spaces(TAB_PADDING);
  const parts: ReactNode[] = [
    <text key="count" wrapMode="none">
      {/* The count is present but not the point, so it takes the muted fill, as SHORTCUTS does below. */}
      <PointedPill text={count} fill={colors.muted} roundPills={roundPills} colors={colors} />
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
        <AltCap cap={capOf(i)} gap colors={colors} />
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
      {fit.brand ? (
        <text key="brand" wrapMode="none" flexShrink={0}>
          <span>{spaces(CONTROL_GAP)}</span>
          <PointedPill text={BRAND} fill={colors.good} roundPills={roundPills} colors={colors} />
        </text>
      ) : null}
      {labels.map((label, i) => {
        const button = buttons[shown[i] ?? -1];
        // A button that shows only its key needs no cap to show it again.
        const cap = button?.cap;
        return (
          <box key={label} flexDirection="row" flexShrink={0}>
            <text>{spaces(CONTROL_GAP)}</text>
            <HeaderButton
              label={label}
              cap={alt && cap !== label ? cap : undefined}
              live={button?.live !== false}
              call={button?.call === true}
              colors={colors}
              onPress={(event) => button?.onPress(event)}
            />
          </box>
        );
      })}
    </box>
  );
}

export { headerButtonCells } from './size';

/**
 * A button in the package card's header: its word on the theme's faint
 * fill, in the text colour, after its Alt key cap while Alt is held. A
 * button with nothing to do is drawn faint and takes no click. One that
 * calls for a press is filled with the warning colour, as a pill is filled
 * ({@link brightFill}).
 */
export function HeaderButton({
  label,
  cap,
  live,
  call = false,
  colors,
  onPress,
  fill,
  ink,
  round = true,
  width,
}: {
  /** PROTOTYPE: a live button's word colour on the faint fill, where it takes no fill. */
  ink?: ColorInput | undefined;
  /** PROTOTYPE: the cells the button takes, its label centred in them. */
  width?: number | undefined;
  /** PROTOTYPE: a live button's fill: the selected row's, or a colour with dark text on it. */
  fill?: 'selected' | ColorInput | undefined;
  /** PROTOTYPE: close the ends with Powerline half-circles. */
  round?: boolean;
  label: string;
  /** The key that presses it, shown while Alt is held (#535). */
  cap?: string | undefined;
  live: boolean;
  /** Whether it is filled with the warning colour, to call for a press (ADR 0098). */
  call?: boolean;
  colors: Palette;
  onPress: (event: MouseEvent) => void;
}): ReactNode {
  const pad = spaces(BUTTON_PADDING);
  const room =
    width === undefined ? 0 : width - (round ? 2 : 0) - altCapCells(cap) - visualWidth(label);
  const body =
    width === undefined
      ? `${pad}${label}${pad}`
      : `${spaces(Math.floor(room / 2))}${label}${spaces(Math.ceil(room / 2))}`;
  const style: { fg?: ColorInput | undefined; bg?: ColorInput | undefined; attributes?: number } =
    !live
      ? { fg: colors.muted, bg: colors.cap }
      : fill === 'selected'
        ? selectedFill(colors)
        : fill !== undefined
          ? brightFill(colors, fill)
          : call
            ? brightFill(colors, colors.warning)
            : ink !== undefined
              ? { fg: ink, bg: colors.cap, attributes: TextAttributes.BOLD }
              : { fg: colors.text, bg: colors.cap };
  return (
    <text wrapMode="none" {...(live ? { onMouseDown: onPress } : {})}>
      <AltCap cap={cap} colors={colors} />
      {/* PROTOTYPE: a dead button keeps the faint fill, as the unselected segment does. */}
      {round ? <span fg={style.bg ?? colors.cap}>{GLYPHS.pillLeft}</span> : null}
      <span {...style}>{body}</span>
      {round ? <span fg={style.bg ?? colors.cap}>{GLYPHS.pillRight}</span> : null}
    </text>
  );
}

/** One half of the section control. */
export interface Segment {
  readonly label: string;
  readonly count: number;
}

/** Cells the section control takes, with its Alt key cap when it shows one. */
export const segmentCells = (segments: readonly Segment[], cap?: string): number =>
  segments.reduce(
    (sum, s) => sum + visualWidth(s.label) + String(s.count).length + 3 * TAB_PADDING,
    altCapCells(cap),
  );

/** The section control: its Alt key cap while Alt is held, then each half's label and count, the active one filled. */
export function Segments({
  segments,
  active,
  cap,
  colors,
  onPick,
  faint = false,
  round = false,
}: {
  /** PROTOTYPE: fill the unselected segment faintly, with the key cap's background. */
  faint?: boolean;
  /** PROTOTYPE: close the control's ends with Powerline half-circles. */
  round?: boolean;
  segments: readonly Segment[];
  active: number;
  /** The key that switches it, shown while Alt is held. */
  cap?: string | undefined;
  colors: Palette;
  onPick: (index: number) => void;
}): ReactNode {
  const pad = spaces(TAB_PADDING);
  return (
    <box flexDirection="row" height={CARD_HEADER_ROWS} flexShrink={0}>
      {cap === undefined ? null : (
        <text wrapMode="none">
          <AltCap cap={cap} colors={colors} />
        </text>
      )}
      {segments.map((segment, i) => {
        const on = i === active;
        // Filled as a selected pill is, or inverted where the theme gives no fill.
        const style = on
          ? selectedFill(colors)
          : faint && colors.cap !== undefined
            ? { fg: colors.muted, bg: colors.cap }
            : { fg: colors.muted };
        const edge = (style as { bg?: ColorInput }).bg;
        return (
          <text key={segment.label} wrapMode="none" onMouseDown={() => onPick(i)}>
            {round && i === 0 ? <span fg={edge}>{GLYPHS.pillLeft}</span> : null}
            <span {...style}>{`${pad}${segment.label}${pad}${segment.count}${pad}`}</span>
            {round && i === segments.length - 1 ? <span fg={edge}>{GLYPHS.pillRight}</span> : null}
          </text>
        );
      })}
    </box>
  );
}
