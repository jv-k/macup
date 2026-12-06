/**
 * The theme flash (#535): the name of the theme `c` or `C` picked, and its
 * note, centred on the screen above everything else and drawn in the new
 * theme. `theme-cycle.ts` decides what it says and how long it stays.
 *
 * @module
 */

import { RGBA, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { THEME_LABELS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { LINE_ROWS, WINDOW_BORDER, WINDOW_PADDING } from './layout';
import type { Palette } from './pill';
import { WINDOW_FRAME_CELLS, centredBox } from './size';
import type { ThemeChange } from './theme-cycle';
import { WINDOW_LAYERS, WINDOW_Z } from './windows';

/** The layer the flash draws on, above a floating window's backdrop, shadow and card. */
const FLASH_Z = WINDOW_Z + WINDOW_LAYERS;

/** Rows the flash holds inside its border: the theme's name and the note under it. */
const FLASH_LINES = 2 * LINE_ROWS;

/** The theme's name and its note, centred on the screen, drawn in the new theme. */
export function ThemeFlash({
  change,
  screen,
  colors,
}: {
  change: ThemeChange;
  screen: { readonly width: number; readonly height: number };
  colors: Palette;
}): ReactNode {
  const label = THEME_LABELS[change.name];
  const { note } = change;
  const box = centredBox(
    Math.max(visualWidth(label), visualWidth(note)) + WINDOW_FRAME_CELLS,
    FLASH_LINES + WINDOW_BORDER,
    screen.width,
    screen.height,
  );
  return (
    <box
      position="absolute"
      left={box.left}
      top={box.top}
      width={box.width}
      height={box.height}
      zIndex={FLASH_Z}
      border
      borderStyle="rounded"
      borderColor={colors.accent}
      backgroundColor={colors.panel ?? RGBA.defaultBackground()}
      shouldFill
      flexDirection="column"
      alignItems="center"
      paddingLeft={WINDOW_PADDING}
      paddingRight={WINDOW_PADDING}
    >
      <text wrapMode="none" fg={colors.accent} attributes={TextAttributes.BOLD}>
        {label}
      </text>
      <text wrapMode="none" fg={colors.muted}>
        {note}
      </text>
    </box>
  );
}
