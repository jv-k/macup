/**
 * The dashboard's colours as OpenTUI takes them, and its pill: text in the
 * selected pill's colours with one cell of padding each side, closed by
 * rounded powerline caps where the terminal draws them and square ends
 * elsewhere, the same width either way (ADR 0064, Look). The caps take the
 * pill's fill as their foreground, so they meet the body with no seam. A
 * theme with no colour leaves the pill to the terminal, inverted. The tab bar
 * and the overlays share it. The top and bottom bars' pills are pointed
 * instead: a square left edge, and a Powerline arrow on the right (#533).
 *
 * Here too is the Alt key cap (#535): the key that presses a button, tab or
 * menu item, drawn to the left of its label while Alt is held.
 *
 * @module
 */

import { type ColorInput, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS, type Role } from '../ui/theme';
import { ALT_CAP_GAP, ALT_CAP_PADDING, PILL_CAP, PILL_PADDING, spaces } from './layout';

/** The theme's colour for each role, as the renderer takes it. */
export type Palette = Readonly<Record<Role, ColorInput | undefined>>;

/**
 * The style of what is selected and filled, as a selected pill is: the
 * selected pill's colours, or the terminal's own pair inverted where the
 * theme gives no fill. The section control, the dialog's focused button and
 * the menu's cursor share it.
 */
export const selectedFill = (colors: Palette) =>
  colors.pillSelected === undefined
    ? { attributes: TextAttributes.INVERSE | TextAttributes.BOLD }
    : { fg: colors.pillSelectedText, bg: colors.pillSelected, attributes: TextAttributes.BOLD };

/** `text` as a selected pill. */
export function Pill({
  text,
  roundPills,
  colors,
}: { text: string; roundPills: boolean; colors: Palette }): ReactNode {
  const fill = colors.pillSelected;
  const body = `${spaces(PILL_PADDING)}${text}${spaces(PILL_PADDING)}`;
  // Without a fill the pill inverts the terminal's own pair, and its caps
  // draw in the terminal's text colour, the colour the inverted body fills with.
  const style =
    fill === undefined
      ? { attributes: TextAttributes.INVERSE | TextAttributes.BOLD }
      : { fg: colors.pillSelectedText, bg: fill, attributes: TextAttributes.BOLD };
  if (!roundPills) {
    const end = spaces(PILL_CAP);
    return <span {...style}>{`${end}${body}${end}`}</span>;
  }
  return (
    <>
      <span fg={fill}>{GLYPHS.pillLeft}</span>
      <span {...style}>{body}</span>
      <span fg={fill}>{GLYPHS.pillRight}</span>
    </>
  );
}

/** The ink on a filled tag or cap: the screen's colour, or the selected pill's text where there is none. */
const fillInk = (colors: Palette): ColorInput | undefined =>
  colors.screen ?? colors.pillSelectedText;

/**
 * The style of a fill in `fill`, dark text in bold on it, or the terminal's
 * own pair inverted where the theme gives no colour, as `mono` does. The Alt
 * key caps and the version tag share it.
 */
export const brightFill = (colors: Palette, fill: ColorInput | undefined) =>
  fill === undefined
    ? { attributes: TextAttributes.INVERSE | TextAttributes.BOLD }
    : { fg: fillInk(colors), bg: fill, attributes: TextAttributes.BOLD };

/**
 * A pointed pill (#533): `text` in bold dark letters on `fill`, as
 * {@link brightFill} draws them, with a square left edge and the Powerline
 * arrow on its right in the fill's colour. Where `roundPills` is false,
 * because the terminal draws no powerline glyphs, or the theme gives no fill,
 * as `mono` does, the right end is a blank cell in the fill, the same width
 * (`pointedPillCells` in `size.ts`). The top bar's macup pill takes the good
 * colour, and its PLUGINS pill and the bottom bar's SHORTCUTS pill the muted
 * one, quieter than the brand (#445).
 */
export function PointedPill({
  text,
  fill,
  roundPills,
  colors,
}: {
  text: string;
  fill: ColorInput | undefined;
  /** Whether the terminal draws powerline glyphs: the round caps' decision, which the arrow shares. */
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const style = brightFill(colors, fill);
  const body = `${spaces(PILL_PADDING)}${text}${spaces(PILL_PADDING)}`;
  if (!roundPills || fill === undefined)
    return <span {...style}>{`${body}${spaces(PILL_CAP)}`}</span>;
  return (
    <>
      <span {...style}>{body}</span>
      <span fg={fill}>{GLYPHS.pillPoint}</span>
    </>
  );
}

/**
 * The Alt key cap (#535): `cap` in bold on the accent, or inverted under a
 * theme with no colour, then a gap before a bare label when `gap` asks for
 * it (`altCapCells` in `size.ts`). Nothing where there is no cap, so a caller passes
 * the cap only while Alt is held.
 */
export function AltCap({
  cap,
  gap = false,
  colors,
}: {
  cap: string | undefined;
  gap?: boolean;
  colors: Palette;
}): ReactNode {
  if (cap === undefined) return null;
  const pad = spaces(ALT_CAP_PADDING);
  return (
    <>
      <span {...brightFill(colors, colors.accent)}>{`${pad}${cap}${pad}`}</span>
      {gap ? <span>{spaces(ALT_CAP_GAP)}</span> : null}
    </>
  );
}
