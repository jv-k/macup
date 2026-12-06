// The Info sidebar's pure part (#497): its width, the result each row keeps,
// and the lines its card draws.

import { describe, expect, it } from 'vitest';
import {
  infoArrived,
  infoCells,
  infoLines,
  infoStarted,
  infoWindowRows,
} from '../../../src/dashboard/info';
import type { InfoOutcome } from '../../../src/dashboard/session';

const shown = (command: string, lines: string[]): InfoOutcome => ({
  kind: 'shown',
  info: { command, lines },
});

describe('infoCells', () => {
  // Catches a sidebar that is not a third of the width, or runs past 36 to 48.
  it.each([
    [100, 36],
    [120, 40],
    [144, 48],
    [200, 48],
  ])('takes %i columns to %i cells', (width, cells) => {
    expect(infoCells(width)).toBe(cells);
  });
});

describe('infoWindowRows', () => {
  // Catches a floating window taller than its lines, or one that runs under
  // the top bar or the bottom bar rather than scroll.
  it.each([
    [5, 24, 7],
    [40, 24, 20],
  ])('takes %i lines on %i rows to %i rows', (lines, height, rows) => {
    expect(infoWindowRows(lines, height)).toBe(rows);
  });
});

describe('the result each row keeps', () => {
  // Catches a result shown for a row the cursor has left, and one kept so
  // the row never runs its command again when the cursor comes back.
  it('keeps a result for the row selected, and drops one for a row the cursor left', () => {
    const running = infoStarted(infoStarted(new Map(), 'brew:git'), 'npm:typescript');
    const outcome = shown('brew info git', ['==> git']);

    const kept = infoArrived(running, 'brew:git', 'brew:git', outcome);
    expect(kept.get('brew:git')).toEqual(outcome);

    const dropped = infoArrived(running, 'brew:git', 'npm:typescript', outcome);
    expect(dropped.has('brew:git')).toBe(false);
    expect(dropped.get('npm:typescript')).toEqual({ kind: 'running' });
  });
});

describe('infoLines', () => {
  const text = (line: readonly { text: string }[]) => line.map((run) => run.text).join('');

  // Catches a command without its `$`, a `==>` heading out of the accent
  // colour, and a long line cut rather than wrapped, its rest two cells in
  // and a URL that fits a row kept whole.
  it('draws the command after $, then the output, its headings in the accent colour and its long lines wrapped two cells in', () => {
    const url = 'https://formulae.brew.sh/formula/git';
    const lines = infoLines(shown('brew info git', ['==> git: stable', `From: ${url}`]), 40, '⠋');
    expect(lines.map(text)).toEqual([
      '$ brew info git',
      '',
      '==> git: stable',
      'From:',
      `  ${url}`,
    ]);
    expect(lines[0]?.[0]).toEqual({ text: '$ ', role: 'muted' });
    expect(lines[2]?.[0]?.role).toBe('accent');
  });
});
