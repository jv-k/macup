// #446: the large windows' lines. Each wraps at its own indent, so the pager
// counts real rows, the pager says where it is in a form that fits, and Copy
// puts the run on the clipboard as plain text.

import { describe, expect, it } from 'vitest';
import {
  type ViewLine,
  type WindowLine,
  layoutLines,
  placeText,
  plainText,
} from '../../../src/dashboard/window-lines';
import { visualWidth } from '../../../src/ui/width';

const text = (line: ViewLine): string => line.map((run) => run.text).join('');
const LONG = 'one two three four five six seven eight nine ten eleven twelve';

describe('layoutLines', () => {
  // Catches a line that runs past the window's side, so one line takes two
  // terminal rows and the pager's count is wrong, and a continuation row that
  // starts at the window's edge instead of under its own column.
  it.each([
    { kind: 'out', line: { kind: 'out', text: LONG }, column: '│ ' },
    { kind: 'result', line: { kind: 'result', tone: 'good', text: LONG }, column: 'one' },
    {
      kind: 'check',
      line: { kind: 'check', tone: 'bad', name: 'pnpm', text: LONG },
      column: 'one',
    },
    { kind: 'fix', line: { kind: 'fix', text: LONG }, column: 'one' },
    { kind: 'key', line: { kind: 'key', key: 'shift+tab', text: LONG }, column: 'one' },
    { kind: 'text', line: { kind: 'text', text: LONG }, column: 'one' },
  ] as const)('wraps a $kind line at its own indent', ({ line, column }) => {
    const width = 30;
    const rows = layoutLines([line as WindowLine], width).map(text);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(visualWidth(row)).toBeLessThanOrEqual(width);
    // The first row's column: where the gutter or the first word starts.
    const at = (rows[0] as string).indexOf(column);
    for (const row of rows.slice(1)) {
      const starts = column === '│ ' ? row.indexOf(column) : row.length - row.trimStart().length;
      expect(starts, row).toBe(at);
    }
    // No word is lost to the wrap.
    const words = rows.join(' ').split(/\s+/);
    for (const word of LONG.split(' ')) expect(words).toContain(word);
  });

  // Catches messages that start in a different column for each check.
  it('starts every check message in one column, as wide as the longest name', () => {
    const rows = layoutLines(
      [
        { kind: 'check', tone: 'good', name: 'node', text: 'v22' },
        { kind: 'check', tone: 'warning', name: 'PATH', text: 'Homebrew is not first' },
        { kind: 'check', tone: 'bad', name: 'Xcode tools', text: 'Missing' },
      ],
      60,
    ).map(text);
    const columns = rows.map((row, i) => row.indexOf(['v22', 'Homebrew', 'Missing'][i] as string));
    expect(new Set(columns).size).toBe(1);
    expect(columns[0]).toBeGreaterThan((rows[2] as string).indexOf('Xcode tools') + 11);
  });
});

describe('placeText', () => {
  // Catches a status row that overflows a narrow window, and a counter shown
  // when every line is in view.
  it.each([
    { first: 34, rows: 13, total: 47, room: 40, following: false, says: 'Lines 35 to 47 of 47' },
    {
      first: 34,
      rows: 13,
      total: 47,
      room: 40,
      following: true,
      says: 'Lines 35 to 47 of 47, following',
    },
    { first: 34, rows: 13, total: 47, room: 15, following: true, says: '35-47 of 47 ↓' },
    { first: 0, rows: 13, total: 13, room: 40, following: false, says: '' },
  ])('says "$says"', ({ first, rows, total, room, following, says }) => {
    expect(placeText(first, rows, total, room, following)).toBe(says);
  });
});

describe('plainText', () => {
  // Catches colour codes on the clipboard, and a heading that loses its
  // step or its place.
  it('reads the run as plain lines, its glyphs kept and no colour', () => {
    const copied = plainText([
      { kind: 'head', lead: '2 of 11', title: 'Update git', right: 'brew formula' },
      { kind: 'out', text: '==> Upgrading git' },
      { kind: 'blank' },
      { kind: 'result', tone: 'good', text: 'Updated: git' },
    ]);
    expect(copied).toBe(
      '2 of 11  Update git  (brew formula)\n      ==> Upgrading git\n\n   ✔ Updated: git',
    );
    // biome-ignore lint/suspicious/noControlCharactersInRegex: checking for ANSI on purpose
    expect(copied).not.toMatch(/\x1b/);
  });
});
