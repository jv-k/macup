// The Settings window's lines (ADR 0099): each plugin with its three
// settings, the one in force marked.

import { describe, expect, it } from 'vitest';
import { settingsLines } from '../../../src/dashboard/settings';

describe('settingsLines', () => {
  // Catches an Unavailable plugin listed with no word of it, so a person
  // enables a plugin whose command is not on PATH and wonders why no tab shows.
  it('says `not available` beside an Unavailable plugin, and nothing beside an Available one', () => {
    const lines = settingsLines(
      [
        { id: 'brew', setting: 'enabled', available: true },
        { id: 'pip', setting: 'disabled', available: false },
      ],
      0,
      { kind: 'idle' },
      68,
    );
    const text = lines.map((line) => line.map((run) => run.text).join(''));
    expect(text.find((line) => line.includes('brew'))).not.toContain('not available');
    expect(text.find((line) => line.includes('pip'))).toMatch(/● Disabled {2}not available$/);
  });
});
