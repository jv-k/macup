// The Update window's queue and progress (#718 follow-up): how each queued
// package stands, the lines the window keeps at its top, and how far the
// run has got for the status row's bar and the Update button.
import { describe, expect, it } from 'vitest';
import type { Row } from '../../../src/dashboard/rows';
import {
  type QueueEntry,
  progressBar,
  progressCells,
  queueLines,
  queueStates,
  runFraction,
  updateQueue,
} from '../../../src/dashboard/run-queue';
import type { RunLine } from '../../../src/dashboard/session';

const entry = (name: string): QueueEntry => ({
  key: `brew:formula:${name}`,
  name,
  backend: 'brew',
  versions: '1.0 → 2.0',
});

const step = (name: string, index: number, total: number): RunLine => ({
  tone: 'step',
  text: `${index}/${total} Updating ${name}…`,
  step: {
    index,
    total,
    action: 'Update',
    name,
    backend: 'brew',
    kind: 'formula',
    key: `brew:formula:${name}`,
  },
});

const result = (name: string, tone: 'good' | 'bad'): RunLine => ({
  tone,
  text: `${tone === 'good' ? 'Updated' : 'Failed'}: ${name}`,
  key: `brew:formula:${name}`,
});

const text = (line: readonly { text: string }[]): string => line.map((r) => r.text).join('');

describe('updateQueue', () => {
  it('keeps the outdated rows, with their versions', () => {
    const rows = [
      {
        key: 'a',
        name: 'git',
        backend: 'brew',
        state: 'outdated',
        installed: '2.40',
        latest: '2.43',
      },
      { key: 'b', name: 'jq', backend: 'brew', state: 'current', installed: '1.7' },
      { key: 'c', name: 'fd', backend: 'brew', state: 'outdated', latest: '10.0' },
    ] as unknown as Row[];

    expect(updateQueue(rows)).toEqual([
      { key: 'a', name: 'git', backend: 'brew', versions: '2.40 → 2.43' },
      { key: 'c', name: 'fd', backend: 'brew', versions: '' },
    ]);
  });
});

describe('queueStates', () => {
  const queue = ['git', 'jq', 'fd'].map(entry);

  it.each<[string, RunLine[], boolean, string[]]>([
    ['every package waits before the first step', [], false, ['waiting', 'waiting', 'waiting']],
    [
      'the last step runs, and an earlier one ran',
      [step('git', 1, 3), step('jq', 2, 3)],
      false,
      ['ran', 'running', 'waiting'],
    ],
    [
      'a result line wins over the step',
      [step('git', 1, 3), result('git', 'good'), step('jq', 2, 3), result('jq', 'bad')],
      false,
      ['good', 'bad', 'waiting'],
    ],
    [
      'a finished run marks what it never reached as skipped',
      [step('git', 1, 2), result('git', 'good'), step('jq', 2, 2), result('jq', 'good')],
      true,
      ['good', 'good', 'skipped'],
    ],
  ])('%s', (_case, said, done, want) => {
    expect(queueStates(queue, said, done)).toEqual(want);
  });
});

describe('queueLines', () => {
  it('lists nothing for a queue of one, which the step heading names', () => {
    expect(queueLines([entry('git')], ['running'], '◐')).toEqual([]);
  });

  it('lines up each package with its glyph, the running one with the spinner', () => {
    const lines = queueLines([entry('git'), entry('ripgrep')], ['good', 'running'], '◓');

    expect(lines.map(text)).toEqual([' ✔ git      brew  1.0 → 2.0', ' ◓ ripgrep  brew  1.0 → 2.0']);
  });

  // Catches a long queue that pushes the running package out of view.
  it('keeps the running package in view, and says how many more there are', () => {
    const queue = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(entry);
    const states = queueStates(queue, [step('a', 1, 7), step('e', 5, 7)], false);
    const lines = queueLines(queue, states, '◐').map(text);

    expect(lines).toHaveLength(5);
    expect(lines.slice(0, 4).map((l) => l.trim()[2])).toEqual(['d', 'e', 'f', 'g']);
    expect(lines[1]).toContain('◐ e');
    expect(lines[4]).toBe('   And 3 more: 3 before, 0 after.');
  });
});

describe('runFraction', () => {
  it.each<[string, RunLine[], boolean, number | undefined]>([
    ['unknown before the first step', [], false, undefined],
    ['the steps before the running one, over all of them', [step('jq', 3, 4)], false, 0.5],
    ['whole once the run ends', [step('jq', 3, 4)], true, 1],
    ['whole for a run that ended with no step', [], true, 1],
  ])('%s', (_case, said, done, want) => {
    expect(runFraction(said, done)).toBe(want);
  });
});

describe('progressBar', () => {
  it('fills the done cells, rounded down, and leaves the rest to do', () => {
    expect(progressBar(0.5, 10)).toEqual({ done: '━━━━━', todo: '─────' });
    expect(progressBar(0.33, 10)).toEqual({ done: '━━━', todo: '───────' });
    expect(progressBar(1, 4)).toEqual({ done: '━━━━', todo: '' });
  });

  it('takes a quarter of the row, at most 20 cells', () => {
    expect(progressCells(40)).toBe(10);
    expect(progressCells(104)).toBe(20);
  });
});
