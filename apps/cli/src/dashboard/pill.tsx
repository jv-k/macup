/**
 * The dashboard's colours as OpenTUI takes them, and its pill: inverted text
 * with rounded powerline caps where the terminal draws them, and square ends
 * elsewhere (ADR 0064, Look). The tab bar and the search overlay share it.
 *
 * @module
 */

import { type ColorInput, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS, type Role } from '../ui/theme';
import { PILL_PADDING, spaces } from './layout';

/** The theme's colour for each role, as the renderer takes it. */
export type Palette = Readonly<Record<Role, ColorInput | undefined>>;

/** `text` as a pill in the selection colour. */
export function Pill({
  text,
  roundPills,
  colors,
}: { text: string; roundPills: boolean; colors: Palette }): ReactNode {
  const pill = TextAttributes.INVERSE | TextAttributes.BOLD;
  return roundPills ? (
    <>
      <span fg={colors.selection}>{GLYPHS.pillLeft}</span>
      <span fg={colors.selection} attributes={pill}>
        {text}
      </span>
      <span fg={colors.selection}>{GLYPHS.pillRight}</span>
    </>
  ) : (
    <span fg={colors.selection} attributes={pill}>
      {`${spaces(PILL_PADDING)}${text}${spaces(PILL_PADDING)}`}
    </span>
  );
}
