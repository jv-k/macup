/**
 * The Settings window's lines (ADR 0099, #697). Its Plugins section lists
 * every plugin this OS supports, in registry order, each with its three
 * settings, the one in force marked. An Unavailable plugin says so beside
 * its settings, and can still be changed. Under the list, a status line says
 * that a change writes the applist at once, or why a setting cannot change
 * now, or why the last change did not save.
 *
 * Imports nothing from OpenTUI, so its lines are tested under vitest (ADR 0066).
 *
 * @module
 */

import { PLUGIN_SETTINGS, type PluginSetting } from '../plugins/operations';
import { GLYPHS } from '../ui/theme';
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

/** What the status line under the list says. */
export type SettingsStatus =
  /** A change writes the applist at once. */
  | { readonly kind: 'idle' }
  /** A verb runs, so no setting can change until it ends. */
  | { readonly kind: 'running' }
  /** The last change did not save, and this is why. */
  | { readonly kind: 'failed'; readonly error: string };

/** The setting `step` places after `setting` in the window's order, wrapping at the ends. */
export function stepSetting(setting: PluginSetting, step: 1 | -1): PluginSetting {
  const at = PLUGIN_SETTINGS.indexOf(setting);
  const count = PLUGIN_SETTINGS.length;
  return PLUGIN_SETTINGS[(at + step + count) % count] as PluginSetting;
}

/** The status line's words and colour. */
function statusLine(status: SettingsStatus): LineRun {
  switch (status.kind) {
    case 'idle':
      return { text: 'A change writes the applist at once.', role: 'muted' };
    case 'running':
      return {
        text: 'A verb runs, so the settings stay as they are until it ends.',
        role: 'warning',
      };
    case 'failed':
      return { text: `The setting did not change. ${status.error}`, role: 'bad' };
  }
}

/**
 * The window's lines for `rows`, with the cursor on the row at `cursor`, and
 * the status line wrapped at the list's width, or at `cells` where that is less.
 */
export function settingsLines(
  rows: readonly SettingsRow[],
  cursor: number,
  status: SettingsStatus,
  cells: number,
): ViewLine[] {
  const nameCells = Math.max(0, ...rows.map((row) => visualWidth(tabLabel(row.id))));
  const gap = { text: spaces(LABEL_GAP) };
  const plugins = rows.map((row, i): ViewLine => {
    const here = i === cursor;
    const name = tabLabel(row.id);
    return [
      { text: `${here ? GLYPHS.cursor : ' '} `, role: 'accent' },
      {
        text: `${name}${spaces(nameCells - visualWidth(name))}`,
        role: here ? 'accent' : 'text',
        bold: here,
      },
      ...PLUGIN_SETTINGS.flatMap((setting): LineRun[] => {
        const chosen = setting === row.setting;
        return [
          gap,
          {
            text: `${chosen ? GLYPHS.mark : GLYPHS.unmarked} ${SETTING_WORDS[setting]}`,
            role: chosen ? 'accent' : 'muted',
            bold: chosen,
          },
        ];
      }),
      ...(row.available ? [] : [gap, { text: 'not available', role: 'warning' as const }]),
    ];
  });
  // The status line wraps at the list's width, so it does not widen the window.
  const listCells = Math.max(
    0,
    ...plugins.map((line) => line.reduce((sum, run) => sum + visualWidth(run.text), 0)),
  );
  const said = statusLine(status);
  return [
    [{ text: 'Plugins', role: 'section', bold: true }],
    [],
    ...plugins,
    [],
    ...wrap(said.text, Math.min(cells, listCells)).map((text): ViewLine => [{ ...said, text }]),
  ];
}
