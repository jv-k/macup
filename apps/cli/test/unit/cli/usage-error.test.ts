// The usage helpers dispatch prints with: the command a mistyped one is near,
// and a usage line fitted to the terminal so no word breaks at its edge.
import { describe, expect, it } from 'vitest';
import { closestCommand, fitUsageLine } from '../../../src/cli/dispatch';
import { visualWidth } from '../../../src/ui/width';

describe('closestCommand', () => {
  const names = ['list', 'install', 'update', 'track', 'untrack', 'outdated'];

  it.each([
    ['updte', 'update'],
    ['instal', 'install'],
    ['trak', 'track'],
    ['lst', 'list'],
  ])('suggests %s → %s', (typed, near) => {
    expect(closestCommand(typed, names)).toBe(near);
  });

  it('suggests nothing for a word far from every command', () => {
    expect(closestCommand('frobnicate', names)).toBeUndefined();
  });
});

describe('fitUsageLine', () => {
  it('leaves a line that fits as it is', () => {
    expect(fitUsageLine('  --yes    Ask nothing.', 80)).toBe('  --yes    Ask nothing.');
  });

  it('hangs a long option text under itself, every row inside the width', () => {
    const line = `      --run    ${'Put the packages of the most recent update run back. '.repeat(3).trim()}`;
    const rows = fitUsageLine(line, 60).split('\n');
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(visualWidth(row)).toBeLessThanOrEqual(60);
    for (const row of rows.slice(1)) expect(row).toMatch(/^ {15}\S/);
  });

  it('wraps a long title under its own indent', () => {
    const rows = fitUsageLine(`${'word '.repeat(30).trim()}`, 40).split('\n');
    for (const row of rows) expect(visualWidth(row)).toBeLessThanOrEqual(40);
    expect(rows.join(' ')).toBe('word '.repeat(30).trim());
  });

  it('leaves a line alone where too little room is left for its text', () => {
    const line = `${' '.repeat(30)}--flag    some long text that does not fit`;
    expect(fitUsageLine(line, 50)).toBe(line);
  });
});
