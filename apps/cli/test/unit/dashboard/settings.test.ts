// The Settings window's lines (ADR 0099): each plugin with its three
// settings, the one in force marked, then the theme, the pill style and
// notify, each with its value and where the value comes from (#698).

import { describe, expect, it } from 'vitest';
import { type Outranked, settingsLines } from '../../../src/dashboard/settings';
import type { PreferenceValues } from '../../../src/plugins/operations';

/** Every preference at its default, with no key in the applist. */
const DEFAULTS: PreferenceValues = {
  theme: { value: 'monokai-modern', set: false },
  pills: { value: 'auto', set: false },
  notify: { value: false, set: false },
};

/** The window's lines as plain text, for `values` and what outranks them. */
const text = (values: PreferenceValues, outranked: Outranked = {}): string[] =>
  settingsLines(
    [{ id: 'brew', setting: 'enabled', available: true }],
    { values, outranked },
    0,
    { kind: 'idle' },
    68,
  ).map((line) => line.map((run) => run.text).join(''));

/** The text from the line naming `label` to the end, joined, so a note under it shows. */
const rowOf = (lines: string[], label: string): string =>
  lines.slice(lines.findIndex((line) => line.includes(label))).join('\n');

describe('settingsLines', () => {
  // Catches an Unavailable plugin listed with no word of it, so a person
  // enables a plugin whose command is not on PATH and wonders why no tab shows.
  it('says `not available` beside an Unavailable plugin, and nothing beside an Available one', () => {
    const lines = settingsLines(
      [
        { id: 'brew', setting: 'enabled', available: true },
        { id: 'pip', setting: 'disabled', available: false },
      ],
      { values: DEFAULTS, outranked: {} },
      0,
      { kind: 'idle' },
      68,
    );
    const text = lines.map((line) => line.map((run) => run.text).join(''));
    expect(text.find((line) => line.includes('brew'))).not.toContain('not available');
    expect(text.find((line) => line.includes('pip'))).toMatch(/● Disabled {2}not available$/);
  });

  // Catches a row that shows a default as though the applist held it, or the
  // other way round, so a person cannot tell whether a key is set.
  it('shows each value, and says whether the applist holds it or it is the default', () => {
    const set = text({
      theme: { value: 'nord', set: true },
      pills: { value: 'square', set: true },
      notify: { value: true, set: true },
    });
    expect(set.find((line) => line.includes('Theme'))).toMatch(/← Nord → {2}in the applist$/);
    expect(set.find((line) => line.includes('Pill style'))).toMatch(
      /○ auto {2}○ round {2}● square {2}in the applist$/,
    );
    expect(set.find((line) => line.includes('Notify'))).toMatch(/● On {2}○ Off {2}in the applist$/);
    const unset = text(DEFAULTS);
    expect(unset.find((line) => line.includes('Theme'))).toMatch(/← Monokai Modern → {2}default$/);
    expect(unset.find((line) => line.includes('Pill style'))).toMatch(/● auto .*default$/);
    expect(unset.find((line) => line.includes('Notify'))).toMatch(/○ On {2}● Off {2}default$/);
  });

  // Catches a row that shows the applist's value with no word that --theme
  // or MACUP_PILLS draws another one this run.
  it('names the flag and the variable that outrank the applist, under their rows only', () => {
    const lines = text(DEFAULTS, { theme: 'dracula', pills: 'round' });
    expect(rowOf(lines, 'Theme')).toMatch(/default\n +--theme sets Dracula for this run\n/);
    expect(rowOf(lines, 'Pill style')).toMatch(/default\n +MACUP_PILLS sets round for this run\n/);
    expect(rowOf(lines, 'Notify')).not.toContain('for this run');
  });
});
