/**
 * The Settings window's lines (ADR 0099, #697, #698). Its Plugins section
 * lists every plugin this OS supports, in registry order, each with its three
 * settings, the one in force marked. An Unavailable plugin says so beside
 * its settings, and can still be changed. The Appearance section holds the
 * theme and the pill style, and the Notifications section `notify`. Each of
 * the three shows the applist's value, or the default where the key is
 * absent, and says which. Where `--theme` or `MACUP_PILLS` holds the value
 * for this run, a line under the row says so. Under the list, a status line
 * says that a change writes the applist at once, or why a setting cannot
 * change now, or why the last change did not save.
 *
 * Imports nothing from OpenTUI, so its lines are tested under vitest (ADR 0066).
 *
 * @module
 */

import {
  PLUGIN_SETTINGS,
  type PluginSetting,
  type PreferenceValues,
  type Preferences,
} from '../plugins/operations';
import { GLYPHS, PILL_STYLES, type PillStyle, THEME_LABELS, type ThemeName } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { LABEL_GAP, spaces } from './layout';
import type { SettingsRow } from './session';
import { tabLabel } from './tabs';
import { type LineRun, type ViewLine, wrap } from './window-lines';

/** How each setting reads in the window. */
const SETTING_WORDS: Readonly<Record<PluginSetting, string>> = {
  enabled: 'Enabled',
  'not-in-all': 'Not in all',
  disabled: 'Disabled',
};

/** The preferences in the order the window lists them, after the plugins. */
export const PREFERENCE_KEYS: readonly (keyof Preferences)[] = ['theme', 'pills', 'notify'];

/** How each preference's row is named. */
const PREFERENCE_LABELS: Readonly<Record<keyof Preferences, string>> = {
  theme: 'Theme',
  pills: 'Pill style',
  notify: 'Notify',
};

/** What outranks the applist for this run (ADR 0064): the theme `--theme` holds, and the pill style `MACUP_PILLS` holds. */
export interface Outranked {
  readonly theme?: ThemeName;
  readonly pills?: PillStyle;
}

/** What the status line under the list says. */
export type SettingsStatus =
  /** A change writes the applist at once. */
  | { readonly kind: 'idle' }
  /** A verb runs, so no setting can change until it ends. */
  | { readonly kind: 'running' }
  /** The last change did not save, and this is why. */
  | { readonly kind: 'failed'; readonly error: string }
  /** The last change saved, and shows once the flag or the variable that outranks it is gone. */
  | { readonly kind: 'outranked'; readonly by: string };

/** The value `step` places after `value` in `list`, wrapping at the ends. */
function stepIn<T>(list: readonly T[], value: T, step: 1 | -1): T {
  const at = list.indexOf(value);
  return list[(at + step + list.length) % list.length] as T;
}

/** The setting `step` places after `setting` in the window's order, wrapping at the ends. */
export const stepSetting = (setting: PluginSetting, step: 1 | -1): PluginSetting =>
  stepIn(PLUGIN_SETTINGS, setting, step);

/** The pill style `step` places after `style`, wrapping at the ends. */
export const stepPills = (style: PillStyle, step: 1 | -1): PillStyle =>
  stepIn(PILL_STYLES, style, step);

/**
 * What outranks preference `key` for this run, where something does: the
 * flag or the variable, and the value it holds, as the row's note names it.
 */
export function outrankedBy(
  key: keyof Preferences,
  outranked: Outranked,
): { readonly by: string; readonly holds: string } | undefined {
  if (key === 'theme' && outranked.theme !== undefined) {
    return { by: '--theme', holds: THEME_LABELS[outranked.theme] };
  }
  if (key === 'pills' && outranked.pills !== undefined) {
    return { by: 'MACUP_PILLS', holds: outranked.pills };
  }
  return undefined;
}

/** The status line's words and colour. */
function statusLine(status: SettingsStatus): LineRun {
  switch (status.kind) {
    case 'idle':
      return { text: 'Changes save at once.', role: 'muted' };
    case 'running':
      return {
        text: 'A verb runs, so the settings stay as they are until it ends.',
        role: 'warning',
      };
    case 'failed':
      return { text: `The setting did not change. ${status.error}`, role: 'bad' };
    case 'outranked':
      return {
        text: `Saved. It takes effect once ${status.by} is gone.`,
        role: 'warning',
      };
  }
}

/** One choice of a row, marked where it is the value in force. */
function choice(text: string, chosen: boolean): LineRun {
  return {
    text: `${chosen ? GLYPHS.mark : GLYPHS.unmarked} ${text}`,
    role: chosen ? 'accent' : 'muted',
    bold: chosen,
  };
}

/** The choices of preference `key`, the value in force marked, and the theme as one name between arrows. */
function preferenceChoices(key: keyof Preferences, values: PreferenceValues): LineRun[] {
  const gap = { text: spaces(LABEL_GAP) };
  switch (key) {
    case 'theme':
      return [
        gap,
        {
          text: `${GLYPHS.left} ${THEME_LABELS[values.theme.value]} ${GLYPHS.right}`,
          role: 'accent',
          bold: true,
        },
      ];
    case 'pills':
      return PILL_STYLES.flatMap((style) => [gap, choice(style, style === values.pills.value)]);
    case 'notify':
      return [gap, choice('On', values.notify.value), gap, choice('Off', !values.notify.value)];
  }
}

/**
 * The window's lines for the plugins' `rows` and the `preferences`, with the
 * cursor on the row at `cursor`, counting the plugins first and then the
 * preferences in {@link PREFERENCE_KEYS} order, and the status line wrapped
 * at the list's width, or at `cells` where that is less.
 */
export function settingsLines(
  rows: readonly SettingsRow[],
  preferences: { readonly values: PreferenceValues; readonly outranked: Outranked },
  cursor: number,
  status: SettingsStatus,
  cells: number,
): ViewLine[] {
  const nameCells = Math.max(
    0,
    ...rows.map((row) => visualWidth(tabLabel(row.id))),
    ...PREFERENCE_KEYS.map((key) => visualWidth(PREFERENCE_LABELS[key])),
  );
  const gap = { text: spaces(LABEL_GAP) };
  // Every row's name pads to one column, so the plugins' and the
  // preferences' choices start at the same cell.
  const head = (name: string, here: boolean): LineRun[] => [
    { text: `${here ? GLYPHS.cursor : ' '} `, role: 'accent' },
    {
      text: `${name}${spaces(nameCells - visualWidth(name))}`,
      role: here ? 'accent' : 'text',
      bold: here,
    },
  ];
  const plugins = rows.map(
    (row, i): ViewLine => [
      ...head(tabLabel(row.id), i === cursor),
      ...PLUGIN_SETTINGS.flatMap((setting) => [
        gap,
        choice(SETTING_WORDS[setting], setting === row.setting),
      ]),
      ...(row.available ? [] : [gap, { text: 'not available', role: 'warning' as const }]),
    ],
  );
  const preference = (key: keyof Preferences): ViewLine[] => {
    const outrank = outrankedBy(key, preferences.outranked);
    const note = outrank && `${outrank.by} sets ${outrank.holds} for this run`;
    return [
      [
        ...head(PREFERENCE_LABELS[key], rows.length + PREFERENCE_KEYS.indexOf(key) === cursor),
        ...preferenceChoices(key, preferences.values),
        // Only a value the person never chose says so: a chosen one shows by its mark.
        ...(preferences.values[key].set ? [] : [gap, { text: 'default', role: 'muted' as const }]),
      ],
      ...(note === undefined
        ? []
        : [
            [{ text: spaces(2 + nameCells + LABEL_GAP) }, { text: note, role: 'warning' as const }],
          ]),
    ];
  };
  const list = [
    [{ text: 'Plugins', role: 'section', bold: true }],
    ...plugins,
    [],
    [{ text: 'Appearance', role: 'section', bold: true }],
    ...preference('theme'),
    ...preference('pills'),
    [],
    [{ text: 'Notifications', role: 'section', bold: true }],
    ...preference('notify'),
  ] satisfies ViewLine[];
  // The status line wraps at the list's width, so it does not widen the window.
  const listCells = Math.max(
    0,
    ...list.map((line) => line.reduce((sum, run) => sum + visualWidth(run.text), 0)),
  );
  const said = statusLine(status);
  return [
    ...list,
    [],
    ...wrap(said.text, Math.min(cells, listCells)).map((text): ViewLine => [{ ...said, text }]),
  ];
}
