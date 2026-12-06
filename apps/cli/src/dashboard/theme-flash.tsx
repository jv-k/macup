/**
 * Theme cycling (#535): `c` picks the next theme and `C` the previous one,
 * round the theme set, and the Dashboard redraws in it at once. The new
 * theme's name flashes in the middle of the screen for
 * {@link THEME_FLASH_MS}, with "Saved as your theme" when the choice is saved
 * as the applist's `ui.theme` (ADR 0064), or a note that it lasts for this
 * run only when `--theme` chose the run's theme and nothing is saved.
 *
 * Saves run one after another, and each saves the theme picked last, so a
 * run of presses ends with the last pick on disk. A save that fails says so
 * on the activity line.
 *
 * @module
 */

import { type Clock, RGBA, TextAttributes } from '@opentui/core';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { ConfigStore } from '../config/store';
import { errorMessage } from '../plugins/probe';
import { THEME_LABELS, type ThemeName, stepTheme } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { LINE_ROWS, THEME_FLASH_MS, WINDOW_BORDER, WINDOW_PADDING } from './layout';
import type { Palette } from './pill';
import { WINDOW_FRAME_CELLS, centredBox } from './size';

/** The layer the flash draws on, above the floating windows'. */
const FLASH_Z = 30;

/** Rows the flash holds inside its border: the theme's name and the note under it. */
const FLASH_LINES = 2 * LINE_ROWS;

/** A theme change on show: the theme picked, and whether it was saved. */
export interface ThemeChange {
  readonly name: ThemeName;
  readonly saved: boolean;
}

/** The theme on show, the change flashing, if any, and the step c and C take. */
export interface ThemeCycle {
  readonly name: ThemeName;
  readonly flash: ThemeChange | undefined;
  readonly step: (by: 1 | -1) => void;
}

/**
 * The theme the Dashboard draws in, from `first`. `save` writes a pick as
 * `ui.theme`, and is absent when `--theme` chose the run's theme. `failed`
 * hears why a save failed.
 */
export function useThemeCycle(
  first: ThemeName,
  save: ((theme: ThemeName) => Promise<void>) | undefined,
  clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>,
  failed: (text: string) => void,
): ThemeCycle {
  const [name, setName] = useState(first);
  const [flash, setFlash] = useState<ThemeChange | undefined>();
  const latest = useRef(first);
  const timer = useRef<ReturnType<Clock['setTimeout']> | undefined>(undefined);
  const saving = useRef<Promise<void>>(Promise.resolve());
  useEffect(
    () => () => {
      if (timer.current !== undefined) clock.clearTimeout(timer.current);
    },
    [clock],
  );
  const step = (by: 1 | -1) => {
    const next = stepTheme(latest.current, by);
    latest.current = next;
    setName(next);
    setFlash({ name: next, saved: save !== undefined });
    if (timer.current !== undefined) clock.clearTimeout(timer.current);
    timer.current = clock.setTimeout(() => setFlash(undefined), THEME_FLASH_MS);
    if (save === undefined) return;
    saving.current = saving.current
      .then(() => save(latest.current))
      .catch((err: unknown) => failed(`Could not save the theme. ${errorMessage(err)}`));
  };
  return { name, flash, step };
}

/** Saving a pick as the applist's `ui.theme`, through `store`'s own write path. */
export const themeSaver =
  (store: Pick<ConfigStore, 'setUiTheme' | 'save'>) =>
  async (theme: ThemeName): Promise<void> => {
    store.setUiTheme(theme);
    await store.save('theme');
  };

/** The flash's note under the theme's name. */
const noteText = (change: ThemeChange): string =>
  change.saved ? 'Saved as your theme' : 'For this run only, since --theme set it';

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
  const note = noteText(change);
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
