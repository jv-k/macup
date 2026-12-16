// #446: the large windows' lines. Each wraps at its own indent, so the pager
// counts real rows, the pager says where it is in a form that fits, and Copy
// puts the run on the clipboard as plain text.

import { describe, expect, it } from 'vitest';
import { GLYPH_CELLS, WINDOW_LINE_INDENT } from '../../../src/dashboard/layout';
import type { RunLine } from '../../../src/dashboard/session';
import {
  RUN_KEEP,
  type ViewLine,
  type WindowLine,
  keepRunLines,
  layoutLines,
  placeLabel,
  placeText,
  plainText,
  updateWindowLines,
} from '../../../src/dashboard/window-lines';
import { visualWidth } from '../../../src/ui/width';

const text = (line: ViewLine): string => line.map((run) => run.text).join('');
const LONG = 'one two three four five six seven eight nine ten eleven twelve';

describe('layoutLines', () => {
  // Catches a line that runs past the window's side, so one line takes two
  // terminal rows and the pager's count is wrong, and a continuation row that
  // starts at the window's edge instead of under its own column.
  it.each([
    { kind: 'out', line: { kind: 'out', text: LONG }, column: 'one' },
    { kind: 'result', line: { kind: 'result', tone: 'good', text: LONG }, column: 'one' },
    {
      kind: 'check',
      line: { kind: 'check', tone: 'bad', name: 'pnpm', text: LONG },
      column: 'one',
    },
    { kind: 'detail', line: { kind: 'detail', text: LONG }, column: 'one' },
    { kind: 'fix', line: { kind: 'fix', text: LONG }, column: 'one' },
    { kind: 'key', line: { kind: 'key', key: 'shift+tab', text: LONG }, column: 'one' },
    { kind: 'text', line: { kind: 'text', text: LONG }, column: 'one' },
  ] as const)('wraps a $kind line at its own indent', ({ line, column }) => {
    const width = 30;
    const rows = layoutLines([line as WindowLine], width).map(text);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(visualWidth(row)).toBeLessThanOrEqual(width);
    // The first row's column: where the first word starts.
    const at = (rows[0] as string).indexOf(column);
    for (const row of rows.slice(1)) expect(row.length - row.trimStart().length, row).toBe(at);
    // No word is lost to the wrap.
    const words = rows.join(' ').split(/\s+/);
    for (const word of LONG.split(' ')) expect(words).toContain(word);
  });

  // Catches a rule back down the left of a tool's output in the run window
  // (layout H), or output that starts out of line with a result's words.
  it("puts a tool's output level with a result's words, with no rule on its left", () => {
    const [out, result] = layoutLines(
      [
        { kind: 'out', text: 'Pouring git' },
        { kind: 'result', tone: 'good', text: 'Updated: git' },
      ],
      60,
    ).map(text);
    expect(out).toBe(`${' '.repeat(WINDOW_LINE_INDENT + GLYPH_CELLS)}Pouring git`);
    expect(out?.indexOf('Pouring')).toBe(result?.indexOf('Updated'));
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
  // Catches a key row whose key sits a cell right of the paragraphs (#446),
  // and a fix under a result, as a failed doctor run has, that starts past
  // the result's words.
  it('starts each kind of line in the column the paragraphs share', () => {
    const rows = layoutLines(
      [
        { kind: 'text', text: 'Para' },
        { kind: 'key', key: 'y', text: 'Copy' },
        { kind: 'result', tone: 'bad', text: 'Failed.' },
        { kind: 'fix', text: 'Again' },
      ],
      40,
    ).map(text);
    expect(rows.map((row, i) => row.indexOf(['Para', 'y', '✖', '↳'][i] as string))).toEqual([
      WINDOW_LINE_INDENT,
      WINDOW_LINE_INDENT,
      WINDOW_LINE_INDENT,
      WINDOW_LINE_INDENT + GLYPH_CELLS,
    ]);
  });

  // Catches a step heading whose place is missing from the rule's lead, or
  // sits against its title instead of a gap before it.
  it('leads a step heading with its place as index / total', () => {
    const [row] = layoutLines(
      [{ kind: 'head', place: { index: 3, total: 11 }, title: 'Upgrading git' }],
      60,
    ).map(text);
    expect(row).toMatch(/^── 3 \/ 11 {3}Upgrading git ─/);
  });
});

describe('placeLabel', () => {
  // Catches a step's place that reads `3 of 11` where #445 Round 7 says
  // `3 / 11`, on the heading, the clipboard and the status row alike (#601).
  it('reads a step place as index / total', () => {
    expect(placeLabel({ index: 3, total: 11 })).toBe('3 / 11');
  });
});

describe('placeText', () => {
  // Catches a status row that overflows a narrow window, a counter missing
  // when every line is in view (#446), and a counter that reads `X of Y`
  // where #445 Round 7 says `X / Y`.
  it.each([
    { first: 89, rows: 42, total: 200, room: 40, following: false, says: 'Lines 90 → 131 / 200' },
    {
      first: 89,
      rows: 42,
      total: 200,
      room: 40,
      following: true,
      says: 'Lines 90 → 131 / 200, following',
    },
    { first: 89, rows: 42, total: 200, room: 15, following: false, says: '90→131 / 200' },
    { first: 89, rows: 42, total: 200, room: 15, following: true, says: '90→131 / 200 ↓' },
    { first: 0, rows: 13, total: 9, room: 40, following: false, says: 'Lines 1 → 9 / 9' },
    { first: 0, rows: 13, total: 0, room: 40, following: false, says: '' },
  ])('says "$says"', ({ first, rows, total, room, following, says }) => {
    expect(placeText(first, rows, total, room, following)).toBe(says);
  });
});

describe('plainText', () => {
  // Catches colour codes on the clipboard, and a heading that loses its
  // step or its place.
  it('reads the run as plain lines, its glyphs kept and no colour', () => {
    const copied = plainText([
      { kind: 'head', place: { index: 2, total: 11 }, title: 'Update git', right: 'brew formula' },
      { kind: 'out', text: '==> Upgrading git' },
      { kind: 'blank' },
      { kind: 'result', tone: 'good', text: 'Updated: git' },
    ]);
    expect(copied).toBe(
      '2 / 11  Update git  (brew formula)\n      ==> Upgrading git\n\n   ✔ Updated: git',
    );
    // biome-ignore lint/suspicious/noControlCharactersInRegex: checking for ANSI on purpose
    expect(copied).not.toMatch(/\x1b/);
  });
});

describe('updateWindowLines', () => {
  const step = (index: number, name: string): RunLine => ({
    tone: 'step',
    text: `Update ${name}`,
    step: { index, total: 2, action: 'Update', name, backend: 'brew', kind: 'formula', key: name },
  });
  const said: RunLine[] = [
    step(1, 'git'),
    { tone: 'stream', text: '==> Upgrading git' },
    { tone: 'good', text: 'Updated: git' },
    step(2, 'fd'),
    { tone: 'bad', text: 'Failed: fd' },
  ];

  // Catches a step without its heading rule or versions, output read as a
  // result, a result with no blank line before it, and a Summary that counts
  // the wrong word.
  it('heads each step, puts a blank line before its results, and counts them in a Summary', () => {
    const lines = updateWindowLines(said, true, (key) =>
      key === 'git' ? '2.40.0 → 2.43.0' : undefined,
    );
    expect(lines).toEqual([
      {
        kind: 'head',
        place: { index: 1, total: 2 },
        title: 'Update git  2.40.0 → 2.43.0',
        right: 'brew formula',
      },
      { kind: 'out', text: '==> Upgrading git' },
      { kind: 'blank' },
      { kind: 'result', tone: 'good', text: 'Updated: git' },
      { kind: 'blank' },
      { kind: 'head', place: { index: 2, total: 2 }, title: 'Update fd', right: 'brew formula' },
      { kind: 'blank' },
      { kind: 'result', tone: 'bad', text: 'Failed: fd' },
      { kind: 'blank' },
      { kind: 'head', title: 'Summary' },
      { kind: 'blank' },
      { kind: 'result', tone: 'good', text: 'Updated: 1 package' },
      { kind: 'result', tone: 'bad', text: 'Failed: 1 package' },
    ]);
    // Running, there is no Summary yet.
    expect(updateWindowLines(said, false, () => undefined).at(-1)).toEqual({
      kind: 'result',
      tone: 'bad',
      text: 'Failed: fd',
    });
  });

  // Catches a heading that repeats the versions the queue above already
  // gives, and a good result that repeats the queue's tick (#446 follow-up).
  it('leaves the versions and the good results to the queue when it lists every package', () => {
    const lines = updateWindowLines(said, true, () => '2.40.0 → 2.43.0', false);
    expect(lines).toEqual([
      { kind: 'head', place: { index: 1, total: 2 }, title: 'Update git', right: 'brew formula' },
      { kind: 'out', text: '==> Upgrading git' },
      { kind: 'blank' },
      { kind: 'head', place: { index: 2, total: 2 }, title: 'Update fd', right: 'brew formula' },
      { kind: 'blank' },
      { kind: 'result', tone: 'bad', text: 'Failed: fd' },
    ]);
  });

  // Catches a finished run with no results that ends on an empty Summary.
  it('says Nothing changed when the run had no results', () => {
    expect(updateWindowLines([step(1, 'git')], true, () => undefined).slice(-1)).toEqual([
      { kind: 'result', tone: 'warning', text: 'Nothing changed' },
    ]);
  });
});

describe('keepRunLines', () => {
  // Catches a run log that grows without end, which slows every frame of a
  // long install, and a cap that drops a package's step heading with it.
  it('keeps the newest output past the cap, and every step line', () => {
    const step: RunLine = {
      tone: 'step',
      text: 'Update fd',
      step: {
        index: 1,
        total: 1,
        action: 'Update',
        name: 'fd',
        backend: 'brew',
        kind: 'formula',
        key: 'fd',
      },
    };
    const output = Array.from(
      { length: RUN_KEEP + 10 },
      (_, i): RunLine => ({ tone: 'stream', text: `line ${i}` }),
    );
    const kept = keepRunLines([step, ...output]);
    expect(kept).toHaveLength(RUN_KEEP + 1);
    expect(kept[0]).toBe(step);
    expect(kept[1]?.text).toBe('line 10');
    expect(kept.at(-1)?.text).toBe(`line ${RUN_KEEP + 9}`);
  });
});
