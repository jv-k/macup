/**
 * How far an Update run has got, for the Update window and the Actions row
 * (#718 follow-up). An Update of two or more packages lists its queue at the
 * top of the window, each package with how it stands: waiting, running, ran,
 * or the result it came to. The status row draws a progress bar beside the
 * step's place, and the Update button fills as the same bar while the window
 * is closed.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { GLYPHS, type Role } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { COLUMN_GAP, WINDOW_LINE_INDENT, spaces } from './layout';
import { type Row, fitCell } from './rows';
import type { RunLine, RunStep } from './session';
import type { ViewLine } from './window-lines';

/** One package an Update run will update, as the queue lists it. */
export interface QueueEntry {
  readonly key: string;
  readonly name: string;
  readonly backend: string;
  /** `2.40.0 → 2.43.0`, or empty where a version is not known. */
  readonly versions: string;
}

/** The queue of an Update run: the outdated rows among `rows`, in their order. */
export function updateQueue(rows: readonly Row[]): QueueEntry[] {
  return rows
    .filter((r) => r.state === 'outdated')
    .map((r) => ({
      key: r.key,
      name: r.name,
      backend: r.backend,
      versions:
        r.installed !== undefined && r.latest !== undefined
          ? `${r.installed} ${GLYPHS.arrow} ${r.latest}`
          : '',
    }));
}

/**
 * How one queued package stands. `ran` is a step that ended before its
 * backend said the results, and `skipped` is one the finished run never
 * reached, as a pinned package held back.
 */
export type QueueState = 'waiting' | 'running' | 'ran' | 'skipped' | 'good' | 'warning' | 'bad';

/** The step the run is on: the last step line it said. */
export function lastStep(said: readonly RunLine[]): RunStep | undefined {
  for (let i = said.length - 1; i >= 0; i--) {
    const step = said[i]?.step;
    if (step !== undefined) return step;
  }
  return undefined;
}

/** How each of `queue` stands, by the step and result lines the run said. */
export function queueStates(
  queue: readonly QueueEntry[],
  said: readonly RunLine[],
  done: boolean,
): QueueState[] {
  const stepped = new Set<string>();
  const results = new Map<string, QueueState>();
  for (const line of said) {
    if (line.step !== undefined) stepped.add(line.step.key);
    if (
      line.key !== undefined &&
      (line.tone === 'good' || line.tone === 'warning' || line.tone === 'bad')
    )
      results.set(line.key, line.tone);
  }
  const current = done ? undefined : lastStep(said)?.key;
  return queue.map(({ key }) => {
    const result = results.get(key);
    if (result !== undefined) return result;
    if (key === current) return 'running';
    if (stepped.has(key)) return 'ran';
    return done ? 'skipped' : 'waiting';
  });
}

/** Each state's glyph and role. A running package takes the spinner's frame. */
const STATES: Readonly<Record<QueueState, readonly [glyph: string, role: Role]>> = {
  waiting: [GLYPHS.unmarked, 'muted'],
  running: [GLYPHS.activity, 'accent'],
  ran: [GLYPHS.mark, 'muted'],
  skipped: [GLYPHS.range, 'muted'],
  good: [GLYPHS.success, 'good'],
  warning: [GLYPHS.warning, 'warning'],
  bad: [GLYPHS.error, 'bad'],
};

/** The most queue rows the Update window shows above its output. */
export const QUEUE_ROWS = 5;

/**
 * The queue's lines for the top of the Update window: at most
 * {@link QUEUE_ROWS} packages, each with its glyph, name, plugin and
 * versions in columns that line up, the running one kept in view. A line
 * past them says how many more there are. Empty for a queue of one, which
 * the step heading already names.
 */
export function queueLines(
  queue: readonly QueueEntry[],
  states: readonly QueueState[],
  spinner: string,
): ViewLine[] {
  if (queue.length < 2) return [];
  const fits = queue.length <= QUEUE_ROWS;
  const shown = fits ? QUEUE_ROWS : QUEUE_ROWS - 1;
  const running = states.indexOf('running');
  const firstWaiting = states.indexOf('waiting');
  const focus = running >= 0 ? running : firstWaiting >= 0 ? firstWaiting : 0;
  // The running package second from the top, so the one before it stays in view.
  const from = Math.max(0, Math.min(focus - 1, queue.length - shown));
  const view = queue.slice(from, from + shown);
  const nameCells = Math.max(...view.map((e) => visualWidth(e.name)));
  const backendCells = Math.max(...view.map((e) => visualWidth(e.backend)));
  const indent = spaces(WINDOW_LINE_INDENT);
  const gap = spaces(COLUMN_GAP);
  const lines: ViewLine[] = view.map((entry, i) => {
    const state = states[from + i] ?? 'waiting';
    const [still, role] = STATES[state];
    const glyph = state === 'running' ? spinner : still;
    const muted = state === 'waiting' || state === 'skipped';
    const words = [
      fitCell(entry.name, nameCells),
      fitCell(entry.backend, backendCells),
      entry.versions,
    ]
      .join(gap)
      .trimEnd();
    return [
      { text: `${indent}${glyph} `, role },
      { text: words, ...(muted ? { role: 'muted' as const } : {}) },
    ];
  });
  const hidden = queue.length - view.length;
  if (hidden > 0) {
    lines.push([
      {
        text: `${indent}  And ${hidden} more: ${from} before, ${hidden - from} after.`,
        role: 'muted',
      },
    ]);
  }
  return lines;
}

/**
 * How far the run has got, from 0 to 1: the steps that ended over all the
 * run's steps. The step running now has not ended, and a finished run is
 * whole. Undefined before the first step.
 */
export function runFraction(said: readonly RunLine[], done: boolean): number | undefined {
  const step = lastStep(said);
  if (step === undefined) return done ? 1 : undefined;
  if (done || step.total <= 0) return 1;
  return Math.max(0, Math.min(1, (step.index - 1) / step.total));
}

/** The glyph of a progress bar's done cells. */
export const BAR_DONE = '━';

/** The glyph of a progress bar's cells still to do. */
export const BAR_TODO = GLYPHS.rule;

/** The cells of a bar `cells` wide that `fraction` of the run fills, rounded down. */
export const filledCells = (fraction: number, cells: number): number =>
  Math.max(0, Math.min(cells, Math.floor(fraction * cells)));

/** A progress bar `cells` wide, as its done part and its part still to do. */
export function progressBar(fraction: number, cells: number): { done: string; todo: string } {
  const filled = filledCells(fraction, cells);
  return { done: BAR_DONE.repeat(filled), todo: BAR_TODO.repeat(cells - filled) };
}

/** The widest a status row's progress bar grows. */
export const PROGRESS_MAX_CELLS = 20;

/** The share of the status row its progress bar takes at most. */
export const PROGRESS_SHARE = 0.25;

/** Cells the status row's progress bar takes in a row `room` cells wide. */
export const progressCells = (room: number): number =>
  Math.max(0, Math.min(PROGRESS_MAX_CELLS, Math.floor(room * PROGRESS_SHARE)));
