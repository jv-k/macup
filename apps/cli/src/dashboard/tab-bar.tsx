/**
 * The tabs' markers, the header button and the package card's section
 * control (#445, ADR 0064).
 *
 * A tab's marker follows its label (`rows.ts`, `tabMark`): `↓N` in the
 * warning colour when N packages of its Tracked section have an update, `✔`
 * in the good colour when every one is current. The folder tabs draw them
 * (`folder-tabs.tsx`).
 *
 * A header button is a word on the theme's faint fill. The top bar's buttons
 * close their ends: round where the theme's pills are round, square
 * elsewhere (layout H).
 *
 * The section control switches the package card between the tracked
 * packages and every installed one. The active half is filled, as a selected
 * pill is, the other on the faint fill, and each half shows its count. A
 * click on a half picks it. While Alt is held, the key that switches it shows
 * before it (#447). The subtype control is drawn the same way (layout H), and
 * both close their ends as the top bar's buttons do.
 *
 * @module
 */

import type { ColorInput, MouseEvent } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { BUTTON_PADDING, CARD_HEADER_ROWS, PILL_CAP, TAB_PADDING, spaces } from './layout';
import { AltCap, type Palette, brightFill, selectedFill } from './pill';
import type { TabMark } from './rows';
import { altCapCells } from './size';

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

export { headerButtonCells } from './size';

/**
 * A header button: its word on the theme's faint fill, in the text colour,
 * after its Alt key cap while Alt is held. A button with nothing to do is
 * drawn faint and takes no click. One that calls for a press is filled with
 * the warning colour, as a pill is filled ({@link brightFill}), and one that
 * is switched on is filled as a selected pill is. Where `roundPills` is
 * given, as the top bar gives it, the fill ends in round caps where it is
 * true and in a blank cell of the fill where it is false, the same width
 * (`headerButtonCells` in `size.ts`).
 */
export function HeaderButton({
  label,
  cap,
  live,
  call = false,
  on = false,
  roundPills,
  colors,
  onPress,
}: {
  label: string;
  /** The key that presses it, shown while Alt is held (#535). */
  cap?: string | undefined;
  live: boolean;
  /** Whether it is filled with the warning colour, to call for a press (ADR 0098). */
  call?: boolean;
  /** Whether it is switched on, as the Shortcuts toggle is (layout H). */
  on?: boolean;
  /** Whether its ends are round, or square where false. No ends where absent. */
  roundPills?: boolean | undefined;
  colors: Palette;
  onPress: (event: MouseEvent) => void;
}): ReactNode {
  const pad = spaces(BUTTON_PADDING);
  const style: { fg?: ColorInput | undefined; bg?: ColorInput | undefined; attributes?: number } =
    !live
      ? { fg: colors.muted }
      : on
        ? selectedFill(colors)
        : call
          ? brightFill(colors, colors.warning)
          : { fg: colors.text, bg: colors.cap };
  const fill = style.bg;
  const end = (glyph: string) =>
    roundPills === undefined ? null : roundPills && fill !== undefined ? (
      <span fg={fill}>{glyph}</span>
    ) : (
      <span {...style}>{spaces(PILL_CAP)}</span>
    );
  return (
    <text wrapMode="none" {...(live ? { onMouseDown: onPress } : {})}>
      <AltCap cap={cap} colors={colors} />
      {end(GLYPHS.pillLeft)}
      <span {...style}>{`${pad}${label}${pad}`}</span>
      {end(GLYPHS.pillRight)}
    </text>
  );
}

/** One half of the section control. */
export interface Segment {
  readonly label: string;
  /** How many rows it shows, or none where another segment already says it. */
  readonly count?: number | undefined;
}

/** A segment's words: its label, then its count when it has one. */
const segmentText = (s: Segment, pad: string): string =>
  s.count === undefined ? `${pad}${s.label}${pad}` : `${pad}${s.label}${pad}${s.count}${pad}`;

/** Cells the section control takes, with its Alt key cap when it shows one, and its two ends. */
export const segmentCells = (segments: readonly Segment[], cap?: string): number =>
  segments.reduce(
    (sum, s) => sum + visualWidth(segmentText(s, spaces(TAB_PADDING))),
    altCapCells(cap) + 2 * PILL_CAP,
  );

/**
 * The section control: its Alt key cap while Alt is held, then each half's
 * label and count, the active one filled and the others on the faint fill.
 * Its ends are round where `roundPills` is true, and square elsewhere.
 */
export function Segments({
  segments,
  active,
  cap,
  roundPills,
  colors,
  onPick,
}: {
  segments: readonly Segment[];
  active: number;
  /** The key that switches it, shown while Alt is held. */
  cap?: string | undefined;
  /** Whether its ends are round, or square where false. */
  roundPills: boolean;
  colors: Palette;
  onPick: (index: number) => void;
}): ReactNode {
  const pad = spaces(TAB_PADDING);
  // Filled as a selected pill is, or inverted where the theme gives no fill.
  const styleOf = (
    i: number,
  ): { fg?: ColorInput | undefined; bg?: ColorInput | undefined; attributes?: number } =>
    i === active ? selectedFill(colors) : { fg: colors.muted, bg: colors.cap };
  // An end takes the fill of the segment beside it.
  const end = (i: number, glyph: string) => {
    const style = styleOf(i);
    return roundPills && style.bg !== undefined ? (
      <span fg={style.bg}>{glyph}</span>
    ) : (
      <span {...style}>{spaces(PILL_CAP)}</span>
    );
  };
  return (
    <box flexDirection="row" height={CARD_HEADER_ROWS} flexShrink={0}>
      {cap === undefined ? null : (
        <text wrapMode="none">
          <AltCap cap={cap} colors={colors} />
        </text>
      )}
      {segments.map((segment, i) => (
        <text key={segment.label} wrapMode="none" onMouseDown={() => onPick(i)}>
          {i === 0 ? end(i, GLYPHS.pillLeft) : null}
          <span {...styleOf(i)}>{segmentText(segment, pad)}</span>
          {i === segments.length - 1 ? end(i, GLYPHS.pillRight) : null}
        </text>
      ))}
    </box>
  );
}
