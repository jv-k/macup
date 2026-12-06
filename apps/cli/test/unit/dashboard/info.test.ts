// The Info sidebar's pure part (#497): its width, the result each row keeps,
// the two steps each row goes through (ADR 0094), and the lines its card draws.

import { describe, expect, it } from 'vitest';
import {
  type InfoCache,
  hasInfo,
  infoArrived,
  infoCells,
  infoDocks,
  infoLines,
  infoResolved,
  infoStarted,
  infoWindowRows,
  loadInfo,
} from '../../../src/dashboard/info';
import type { InfoOutcome, InfoResolution } from '../../../src/dashboard/session';

const shown = (command: string, lines: string[]): InfoOutcome => ({
  kind: 'shown',
  info: { command, lines },
});

describe('hasInfo', () => {
  // Catches Info that changes where it is offered as it moves to one
  // decision for alt+I and the Info button (#597): a selected package has it
  // anywhere, a package table has it even with no rows, and the bundle table,
  // a bundle's preview and a search with no result highlighted do not.
  it.each([
    ['a package table at a row', 'table', false, true, true],
    ['a package table with no rows', 'table', false, false, true],
    ['the search at a result', 'table', true, true, true],
    ['the search with no result', 'table', true, false, false],
    ['an open bundle at a package', 'bundles', false, true, true],
    ['the bundle table, or a preview', 'bundles', false, false, false],
  ] as const)('%s', (_case, tab, searching, selected, info) => {
    expect(hasInfo({ tab, searching, selected })).toBe(info);
  });
});

describe('infoCells', () => {
  // Catches a sidebar that is not 41% of the width, or runs past 43 to 58.
  it.each([
    [100, 43],
    [110, 45],
    [120, 49],
    [200, 58],
  ])('takes %i columns to %i cells', (width, cells) => {
    expect(infoCells(width)).toBe(cells);
  });
});

describe('infoDocks', () => {
  // Catches a sidebar that docks on a screen too narrow for it, or floats on one wide enough.
  it.each([
    [109, false],
    [110, true],
  ])('docks at %i columns: %s', (width, docks) => {
    expect(infoDocks(width)).toBe(docks);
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
    expect(dropped.get('npm:typescript')).toEqual({ kind: 'resolving' });
  });

  // Catches a command kept for a row the cursor has left, which would show
  // it under another row's title.
  it('keeps a worked-out command for the row selected, and drops it for a row the cursor left', () => {
    const resolving = infoStarted(new Map(), 'brew:git');
    expect(
      infoResolved(resolving, 'brew:git', 'brew:git', 'brew info git').get('brew:git'),
    ).toEqual({ kind: 'running', command: 'brew info git' });
    expect(infoResolved(resolving, 'brew:git', 'npm:typescript', 'brew info git').size).toBe(0);
  });
});

/** A promise and the call that settles it, so a test lands each step when it chooses. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/**
 * One row's load, its two steps held until the test lands them: the cache as
 * the Dashboard would hold it, the cursor's row, and how often the command ran.
 */
function load(key: string) {
  const state = { cache: new Map() as InfoCache, selected: key as string | undefined, runs: 0 };
  const resolution = deferred<InfoResolution>();
  const outcome = deferred<InfoOutcome>();
  const done = loadInfo(
    key,
    () => resolution.promise,
    () => state.selected,
    (change) => {
      state.cache = change(state.cache);
    },
  );
  /** Land the resolution, `command` worked out, then let its continuation run. */
  const resolve = async (command: string) => {
    resolution.resolve({
      kind: 'resolved',
      command,
      run: () => {
        state.runs++;
        return outcome.promise;
      },
    });
    await Promise.resolve();
  };
  return { state, resolution, outcome, resolve, done };
}

describe('loadInfo, the two steps a row goes through (ADR 0094)', () => {
  // Catches a sidebar that waits for the output to show the command, and one
  // that shows the command before it is known.
  it('goes from resolving to the command running to its output', async () => {
    const row = load('brew:git');
    expect(row.state.cache.get('brew:git')).toEqual({ kind: 'resolving' });

    await row.resolve('brew info git');
    expect(row.state.cache.get('brew:git')).toEqual({ kind: 'running', command: 'brew info git' });
    expect(row.state.runs).toBe(1);

    const outcome = shown('brew info git', ['==> git']);
    row.outcome.resolve(outcome);
    await row.done;
    expect(row.state.cache.get('brew:git')).toEqual(outcome);
    expect(row.state.runs).toBe(1);
  });

  // Catches a command run for a row the cursor has left, a query nobody
  // waits for, and its command kept so the row never starts again.
  it('drops a command worked out after the cursor left the row, and does not run it', async () => {
    const row = load('brew:git');
    row.state.selected = 'npm:typescript';
    await row.resolve('brew info git');
    await row.done;
    expect(row.state.cache.has('brew:git')).toBe(false);
    expect(row.state.runs).toBe(0);
  });

  // Catches an output kept for a row the cursor left while its command ran.
  it('drops an output that lands after the cursor left the row', async () => {
    const row = load('brew:git');
    await row.resolve('brew info git');
    row.state.selected = 'npm:typescript';
    row.outcome.resolve(shown('brew info git', ['==> git']));
    await row.done;
    expect(row.state.cache.has('brew:git')).toBe(false);
  });

  // Catches a backend with no info command, or a lookup that failed, left
  // on the spinner, and either one dropped for the row still selected.
  it.each([
    [{ kind: 'none' } as const],
    [{ kind: 'failed', reason: 'No binary for x in the go install directory' } as const],
  ])('keeps %o from working out the command, and runs nothing', async (outcome) => {
    const row = load('go:x');
    row.resolution.resolve(outcome);
    await row.done;
    expect(row.state.cache.get('go:x')).toEqual(outcome);
    expect(row.state.runs).toBe(0);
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

  // Catches a command shown before it is known, and one hidden while it runs
  // (ADR 0094): the spinner alone while the command is worked out, then the
  // command with the spinner where its output will go.
  it('draws the spinner alone while resolving, and the command above the spinner while it runs', () => {
    expect(infoLines({ kind: 'resolving' }, 40, '⠋').map(text)).toEqual(['⠋ Running']);
    const running = infoLines({ kind: 'running', command: 'brew info --cask iterm2' }, 40, '⠋');
    expect(running.map(text)).toEqual(['$ brew info --cask iterm2', '', '⠋ Running']);
    expect(running[0]?.[0]).toEqual({ text: '$ ', role: 'muted' });
    expect(running[2]?.[0]?.role).toBe('accent');
  });
});
