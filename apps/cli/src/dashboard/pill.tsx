/**
 * The dashboard's colours as OpenTUI takes them, and its pill: text in the
 * selected pill's colours with one cell of padding each side, closed by
 * rounded powerline caps where the terminal draws them and square ends
 * elsewhere, the same width either way (ADR 0064, Look). The caps take the
 * pill's fill as their foreground, so they meet the body with no seam. A
 * theme with no colour leaves the pill to the terminal, inverted. The tab bar
 * and the overlays share it.
 *
 * @module
 */

import { type ColorInput, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS, type Role } from '../ui/theme';
import { PILL_CAP, PILL_PADDING, spaces } from './layout';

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
