/**
 * Theme cycling (#535): `c` picks the next theme and `C` the previous one,
 * round the theme set, and the Dashboard redraws in it at once. The new
 * theme's name flashes for {@link THEME_FLASH_MS} (`theme-flash.tsx` draws
 * it), with a note that says whether the pick was saved as the applist's
 * `ui.theme` (ADR 0064). Nothing is saved when `--theme` chose the run's
 * theme. Without colour, as under `NO_COLOR`, every theme draws as mono, so
 * the note says the saved theme shows once colour is on.
 *
 * Saves run one after another, and each saves the theme picked last, so a
 * run of presses ends with the last pick on disk. A save that fails says so
 * on the activity line.
 *
 * The Settings window steps the theme through the same cycle and the same
 * save (#698), so the two never disagree. A Settings pick whose save fails
 * goes back to the theme before it, and the window shows why.
 *
 * Imports nothing from OpenTUI at run time, so it is tested under vitest
 * (ADR 0066).
 *
 * @module
 */

import type { Clock } from '@opentui/core';
import { useEffect, useRef, useState } from 'react';
import type { ConfigStore } from '../config/store';
import { errorMessage } from '../plugins/probe';
import { type ThemeName, stepTheme } from '../ui/theme';
import { THEME_FLASH_MS } from './layout';

/** A theme change on show: the theme picked, and what its note says. */
export interface ThemeChange {
  readonly name: ThemeName;
  readonly note: string;
}

/** The theme on show, the change flashing, if any, and the step c and C take. */
export interface ThemeCycle {
  readonly name: ThemeName;
  readonly flash: ThemeChange | undefined;
  readonly step: (by: 1 | -1) => void;
  /**
   * The step Settings takes (#698): the same pick and save as {@link step},
   * resolving with why the save failed, or undefined once it lands. A failed
   * save shows the theme before it again.
   */
  readonly pick: (by: 1 | -1) => Promise<string | undefined>;
  /** How many saves have landed, so a reader of the applist draws again after each. */
  readonly saves: number;
}

/** What the flash says under the theme's name: whether the pick was saved, and whether it shows. */
export function themeNote(saved: boolean, plain: boolean): string {
  if (!saved) return 'For this run only, since --theme set it';
  return plain ? 'Saved as your theme, for when colour is on' : 'Saved as your theme';
}

/**
 * Save each pick as the applist's `ui.theme` through `store`'s own write
 * path, which backs the file up first. A pick waits for the save before it,
 * and saves the theme picked last, so the last pick is what lands. A save
 * that fails drops the staged theme, so a later save does not write it (#530).
 */
export function themeSaver(
  store: Pick<ConfigStore, 'setUiTheme' | 'save' | 'discard'>,
): (theme: ThemeName) => Promise<void> {
  let latest: ThemeName | undefined;
  let queue: Promise<void> = Promise.resolve();
  return (theme) => {
    latest = theme;
    queue = queue
      .catch(() => {})
      .then(async () => {
        if (latest === undefined) return;
        store.setUiTheme(latest);
        try {
          await store.save('theme');
        } catch (error) {
          store.discard();
          throw error;
        }
      });
    return queue;
  };
}

/**
 * The theme the Dashboard draws in, from `first`. `save` keeps a pick as
 * `ui.theme`, and is absent when `--theme` chose the run's theme. `plain`
 * says every theme draws as mono. `failed` hears why a save failed.
 */
export function useThemeCycle(
  first: ThemeName,
  save: ((theme: ThemeName) => Promise<void>) | undefined,
  plain: boolean,
  clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>,
  failed: (text: string) => void,
): ThemeCycle {
  const [name, setName] = useState(first);
  const [flash, setFlash] = useState<ThemeChange | undefined>();
  const [saves, setSaves] = useState(0);
  // The pick so far, read by a second press before the first has drawn.
  const latest = useRef(first);
  const timer = useRef<ReturnType<Clock['setTimeout']> | undefined>(undefined);
  useEffect(
    () => () => {
      if (timer.current !== undefined) clock.clearTimeout(timer.current);
    },
    [clock],
  );
  // Show the theme `by` steps to, flash its name, and save it.
  const change = (by: 1 | -1): { next: ThemeName; saved: Promise<void> | undefined } => {
    const next = stepTheme(latest.current, by);
    latest.current = next;
    setName(next);
    setFlash({ name: next, note: themeNote(save !== undefined, plain) });
    if (timer.current !== undefined) clock.clearTimeout(timer.current);
    timer.current = clock.setTimeout(() => setFlash(undefined), THEME_FLASH_MS);
    const saved = save?.(next);
    void saved?.then(() => setSaves((n) => n + 1)).catch(() => {});
    return { next, saved };
  };
  const step = (by: 1 | -1) => {
    change(by).saved?.catch((err: unknown) =>
      failed(`Could not save the theme. ${errorMessage(err)}`),
    );
  };
  const pick = async (by: 1 | -1): Promise<string | undefined> => {
    const before = latest.current;
    const { next, saved } = change(by);
    try {
      await saved;
      return undefined;
    } catch (err) {
      // A later pick stands. Only this one goes back.
      if (latest.current === next) {
        latest.current = before;
        setName(before);
        setFlash(undefined);
      }
      return errorMessage(err);
    }
  };
  return { name, flash, step, pick, saves };
}
