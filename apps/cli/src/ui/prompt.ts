/**
 * macup's own yes/no, pick-one and pick-many prompts, for the few verbs that
 * ask before they act (`init`, `restore`, `undo`, `cleanup`,
 * `all install|update`, `bundle create`).
 *
 * They replace the clack prompts (#250) and draw with the theme tokens: a
 * question line with the question icon, the choice as an inverted pill in
 * capitals, the settled answer as a green value, and muted key hints. The
 * question prints once and stays; only the rows under it redraw while keys
 * arrive, and they settle to one answer line, so the command line stays a
 * transcript (ADR 0043).
 *
 * Keys are read in raw mode. Escape and Ctrl-C cancel, which the caller treats
 * as a no, as it treated a clack cancel. Raw mode and the cursor are restored
 * when the prompt settles, on SIGINT, and on process exit. With no terminal at
 * either end nobody can answer, so a prompt settles at once without drawing:
 * confirm with its default, select with a cancel, multiselect with every row.
 *
 * A prompt draws on stdout, or on stderr under `--json`, where stdout holds
 * the one JSON document (ADR 0086). An output the caller gives wins over both.
 *
 * @module
 */

import { emitKeypressEvents } from 'node:readline';
import { useColor } from '../runtime';
import { isJsonOutput, subHeader } from './log';
import {
  CLEAR_LINE,
  HIDE_CURSOR,
  SHOW_CURSOR,
  type TerminalIO,
  type TtyIn,
  type TtyOut,
  rewindRows,
} from './terminal';
import { GLYPHS, type Painter, paint } from './theme';
import { clipAnsiToWidth, visualWidth } from './width';

/** What a prompt returns when the user pressed Escape or Ctrl-C, or a SIGINT arrived. */
export const CANCEL: unique symbol = Symbol('macup:cancel');
/** @see {@link CANCEL} */
export type Cancel = typeof CANCEL;

/** Whether a prompt's answer is a cancel. */
export function isCancel(value: unknown): value is Cancel {
  return value === CANCEL;
}

/**
 * Whether a yes/no answer is a yes: a cancel is a no, as it was with clack,
 * so every caller that asks before it acts reads the answer the same way.
 */
export function confirmed(answer: boolean | Cancel): boolean {
  return answer === true;
}

/**
 * Where a prompt reads and draws: the terminal a spinner draws on, plus the
 * keys. With no `output` it draws on stdout, or on stderr under `--json`.
 */
export interface PromptIO extends TerminalIO {
  /** Where keys arrive; the live stdin when omitted. */
  readonly input?: TtyIn;
}

/** One key as readline reports it. */
interface Key {
  readonly name?: string;
  readonly ctrl?: boolean;
}

interface Live {
  readonly input: TtyIn;
  readonly output: TtyOut;
  readonly p: Painter;
  readonly color: boolean;
  readonly signals: Pick<NodeJS.EventEmitter, 'on' | 'off'>;
}

/** The streams a prompt reads and draws on: the given ones, or stdin and stdout (stderr under `--json`). */
function streams(io: PromptIO): { input: TtyIn; output: TtyOut } {
  return {
    input: io.input ?? (process.stdin as TtyIn),
    output: io.output ?? ((isJsonOutput() ? process.stderr : process.stdout) as TtyOut),
  };
}

/**
 * Whether a person can answer a prompt: stdin is a terminal, and so is the
 * stream the prompt draws on, which is stderr under `--json` and stdout
 * otherwise. A verb that asks before it acts gates on this, and every prompt
 * here checks it too, so the gate and its prompt never read different streams
 * (#460, ADR 0086 amendment).
 */
export function canPrompt(io: PromptIO = {}): boolean {
  const { input, output } = streams(io);
  return input.isTTY === true && output.isTTY === true;
}

/** The live streams, or null when nobody can answer ({@link canPrompt}). */
function live(io: PromptIO): Live | null {
  const { input, output } = streams(io);
  if (!canPrompt({ input, output })) return null;
  const color = io.color ?? useColor();
  return { input, output, color, p: paint(color), signals: io.signals ?? process };
}

/** The question line every prompt opens with. */
function questionLine({ p }: Live, message: string): string {
  return `  ${p.accent(GLYPHS.question)} ${p.bold(message)}`;
}

/** The muted key hints, dropped when the row has no room for them so the row never wraps. */
function withHints(row: string, hints: string, { p, output }: Live): string {
  const full = `${row}   ${p.muted(hints)}`;
  return visualWidth(full) < (output.columns ?? 80) ? full : row;
}

/** The line a prompt settles to: the answer as a green value, or a muted cancel. */
function settledLine({ p }: Live, answer: string | Cancel): string {
  return answer === CANCEL
    ? `    ${p.bad(GLYPHS.error)} ${p.muted('Cancelled')}`
    : `    ${p.good(GLYPHS.success)} ${p.good(answer)}`;
}

/**
 * Read keys in raw mode until `onKey` or a cancel settles the prompt. Escape,
 * Ctrl-C and SIGINT cancel. Whatever settles it, raw mode goes off, the cursor
 * comes back, and `settle` draws the last state before the promise resolves.
 */
function readKeys<T>(
  io: Live,
  onKey: (key: Key, finish: (answer: T) => void) => void,
  settle: (answer: T | Cancel) => void,
): Promise<T | Cancel> {
  const { input, output, signals } = io;
  return new Promise((resolve) => {
    // Exit can come from a handler that never returns here (main's SIGINT
    // handler exits 130), so the terminal is put back there too.
    const restore = (): void => {
      input.setRawMode?.(false);
      output.write(SHOW_CURSOR);
    };
    const finish = (answer: T | Cancel): void => {
      input.off('keypress', handle);
      signals.off('SIGINT', cancel);
      signals.off('exit', restore);
      input.setRawMode?.(false);
      input.pause();
      settle(answer);
      output.write(SHOW_CURSOR);
      resolve(answer);
    };
    const cancel = (): void => finish(CANCEL);
    const handle = (_ch: string | undefined, key: Key | undefined): void => {
      if (!key) return;
      if (key.name === 'escape' || (key.ctrl && key.name === 'c')) cancel();
      else onKey(key, finish);
    };

    emitKeypressEvents(input);
    input.setRawMode?.(true);
    input.resume();
    output.write(HIDE_CURSOR);
    input.on('keypress', handle);
    signals.on('SIGINT', cancel);
    signals.on('exit', restore);
  });
}

/** Options for {@link confirm}. */
export interface ConfirmOptions extends PromptIO {
  readonly message: string;
  /** The answer Enter gives before any key moves it, and the answer with no terminal. */
  readonly initialValue: boolean;
}

/**
 * Ask a yes/no question. Left, right, Tab, `h` and `l` move the choice, `y`
 * and `n` answer at once, Enter takes the choice.
 * @returns the answer, or {@link CANCEL}; with no terminal, `initialValue`.
 */
export async function confirm(opts: ConfirmOptions): Promise<boolean | Cancel> {
  const io = live(opts);
  if (!io) return opts.initialValue;
  const { output, p, color } = io;
  let value = opts.initialValue;

  // An unpicked choice takes the pill's width, so the row does not shift.
  const choice = (label: string, on: boolean): string =>
    on ? subHeader(label, undefined, color) : p.muted(` ${label.toUpperCase()} `);
  const row = (): string =>
    withHints(
      `    ${choice('Yes', value)} ${choice('No', !value)}`,
      `${GLYPHS.left}/${GLYPHS.right} Choose   y/n Answer   enter Confirm   esc Cancel`,
      io,
    );

  output.write(`${questionLine(io, opts.message)}\n${row()}`);
  return readKeys<boolean>(
    io,
    (key, finish) => {
      if (key.name === 'y') return finish(true);
      if (key.name === 'n') return finish(false);
      if (key.name === 'return' || key.name === 'enter') return finish(value);
      if (['left', 'right', 'tab', 'h', 'l'].includes(key.name ?? '')) {
        value = !value;
        output.write(`${CLEAR_LINE}${row()}`);
      }
    },
    (answer) => {
      const shown = answer === CANCEL ? CANCEL : answer ? 'Yes' : 'No';
      output.write(`${CLEAR_LINE}${settledLine(io, shown)}\n`);
    },
  );
}

/** How far each cursor key moves a {@link select}'s cursor. */
const STEPS: Readonly<Record<string, number>> = { up: -1, k: -1, down: 1, j: 1 };

/** One choice in a {@link select}. */
export interface SelectOption<T extends string> {
  readonly label: string;
  readonly value: T;
}

/** Options for {@link select}. */
export interface SelectOptions<T extends string> extends PromptIO {
  readonly message: string;
  readonly options: readonly SelectOption<T>[];
}

/**
 * Ask for one of `options`. Up and down (or `k` and `j`) move the cursor,
 * Enter takes the row under it. A list taller than the terminal scrolls in a
 * window around the cursor.
 * @returns the picked value, or {@link CANCEL}; with no terminal, a cancel.
 */
export async function select<T extends string>(opts: SelectOptions<T>): Promise<T | Cancel> {
  const io = live(opts);
  if (!io || opts.options.length === 0) return CANCEL;
  const { output, p } = io;
  const { options } = opts;
  const columns = output.columns ?? 80;
  // The question and the hint row take two of the terminal's rows.
  const height = Math.max(1, Math.min(options.length, (output.rows ?? 24) - 3));
  let cursor = 0;
  let top = 0;
  let drawn = 0;

  const rows = (): string[] => {
    top = Math.min(Math.max(top, cursor - height + 1), cursor);
    const shown = options.slice(top, top + height).map((o, i) => {
      const row =
        top + i === cursor
          ? `  ${p.selection(GLYPHS.cursor)} ${p.selection(o.label)}`
          : `    ${o.label}`;
      return clipAnsiToWidth(row, columns - 1);
    });
    const position = options.length > height ? `${cursor + 1}/${options.length}   ` : '';
    const hints = `${position}${GLYPHS.up}/${GLYPHS.down} Choose   enter Confirm   esc Cancel`;
    return [...shown, withHints('   ', hints, io)];
  };
  // Back to the first row this prompt drew under its question, and clear down.
  const draw = (): void => {
    const lines = rows();
    output.write(`${drawn > 0 ? rewindRows(drawn) : ''}${lines.join('\n')}`);
    drawn = lines.length;
  };

  output.write(`${questionLine(io, opts.message)}\n`);
  draw();
  return readKeys<T>(
    io,
    (key, finish) => {
      const option = options[cursor] as SelectOption<T>;
      if (key.name === 'return' || key.name === 'enter') return finish(option.value);
      const step = STEPS[key.name ?? ''];
      if (step === undefined) return;
      cursor = (cursor + step + options.length) % options.length;
      draw();
    },
    (answer) => {
      const label =
        answer === CANCEL ? CANCEL : (options.find((o) => o.value === answer)?.label ?? answer);
      output.write(`${rewindRows(drawn)}${settledLine(io, label)}\n`);
    },
  );
}

/** One row in a {@link multiselect}, under the group it is drawn in. */
export interface MultiselectOption<T> {
  readonly label: string;
  readonly value: T;
  /** The header the row sits under. Rows of one group are adjacent. */
  readonly group: string;
}

/** Options for {@link multiselect}. */
export interface MultiselectOptions<T> extends PromptIO {
  readonly message: string;
  readonly options: readonly MultiselectOption<T>[];
}

/**
 * Ask which of `options` to keep, every row checked to start, so Enter alone
 * keeps them all. Up and down (or `k` and `j`) move the cursor, Space toggles
 * the row under it, `a` checks or clears every row, Enter takes the checked
 * rows. Each group's header is drawn above its first row, and a list taller
 * than the terminal scrolls in a window around the cursor.
 * @returns the checked values in option order, or {@link CANCEL}; with no
 * terminal, every value, which is what Enter gives.
 */
export async function multiselect<T>(opts: MultiselectOptions<T>): Promise<T[] | Cancel> {
  const { options } = opts;
  const io = live(opts);
  if (!io || options.length === 0) return options.map((o) => o.value);
  const { output, p } = io;
  const columns = output.columns ?? 80;
  const checked = options.map(() => true);
  // The drawn lines: a header where the group changes, then each row.
  const lines: ({ header: string } | { row: number })[] = [];
  options.forEach((o, i) => {
    if (i === 0 || options[i - 1]?.group !== o.group) lines.push({ header: o.group });
    lines.push({ row: i });
  });
  const lineOf = (row: number) => lines.findIndex((l) => 'row' in l && l.row === row);
  const height = Math.max(1, Math.min(lines.length, (output.rows ?? 24) - 3));
  let cursor = 0;
  let top = 0;
  let drawn = 0;

  const render = (): string[] => {
    const at = lineOf(cursor);
    top = Math.min(Math.max(top, at - height + 1), at);
    // Keep the header of the cursor's group in view when it fits.
    if (at === top && top > 0 && 'header' in (lines[top - 1] as object)) top -= 1;
    const shown = lines.slice(top, top + height).map((l) => {
      if ('header' in l) return clipAnsiToWidth(`  ${p.muted(l.header)}`, columns - 1);
      const o = options[l.row] as MultiselectOption<T>;
      const box = checked[l.row] ? p.good(GLYPHS.mark) : p.muted(GLYPHS.unmarked);
      const row =
        l.row === cursor
          ? `  ${p.selection(GLYPHS.cursor)} ${box} ${p.selection(o.label)}`
          : `    ${box} ${o.label}`;
      return clipAnsiToWidth(row, columns - 1);
    });
    const count = checked.filter(Boolean).length;
    const hints = `${count}/${options.length}   space toggle   a all   enter confirm   esc cancel`;
    return [...shown, withHints('   ', hints, io)];
  };
  const draw = (): void => {
    const next = render();
    output.write(`${drawn > 0 ? rewindRows(drawn) : ''}${next.join('\n')}`);
    drawn = next.length;
  };

  output.write(`${questionLine(io, opts.message)}\n`);
  draw();
  return readKeys<T[]>(
    io,
    (key, finish) => {
      if (key.name === 'return' || key.name === 'enter') {
        return finish(options.filter((_, i) => checked[i]).map((o) => o.value));
      }
      if (key.name === 'space') checked[cursor] = !checked[cursor];
      else if (key.name === 'a') checked.fill(!checked.every(Boolean));
      else {
        const step = STEPS[key.name ?? ''];
        if (step === undefined) return;
        cursor = (cursor + step + options.length) % options.length;
      }
      draw();
    },
    (answer) => {
      const label = answer === CANCEL ? CANCEL : `${answer.length} of ${options.length} selected`;
      output.write(`${rewindRows(drawn)}${settledLine(io, label)}\n`);
    },
  );
}
