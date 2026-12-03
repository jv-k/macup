/**
 * The spinner a query shows while it waits (#250), in place of clack's.
 *
 * It owns one row: the frame and the message redraw there in place, and
 * `stop()` replaces them with the line the caller passes, so the transcript
 * keeps the outcome and not the animation (ADR 0043). The frames are the
 * theme's. The cursor is hidden while it spins and shown again on stop or on
 * process exit, which also covers main's SIGINT exit.
 *
 * Callers decide whether to spin at all: `commands/spinner.ts` skips it under
 * a pipe or a suppressed bar.
 *
 * @module
 */

import type { Writable } from 'node:stream';
import { useColor } from '../runtime';
import { SPINNER_FRAMES, paint } from './theme';
import { clipAnsiToWidth } from './width';

const HIDE_CURSOR = '\x1b[?25l';
const SHOW_CURSOR = '\x1b[?25h';
const CLEAR_LINE = '\r\x1b[K';
const FRAME_MS = 80;

/** Where a spinner draws. Each field is the live process's when omitted. */
export interface SpinnerIO {
  readonly output?: Writable & { columns?: number };
  /** Whether to colour; the run's colour decision by default. */
  readonly color?: boolean;
  /** Where process exit is heard. */
  readonly signals?: Pick<NodeJS.EventEmitter, 'on' | 'off'>;
}

/** A running spinner. */
export interface Spinner {
  /** Start spinning beside `message`. */
  start(message: string): void;
  /** Change the message beside the frame. */
  message(message: string): void;
  /** Stop, and leave `line` in the spinner's row. */
  stop(line: string): void;
}

/** A spinner over `io`, idle until {@link Spinner.start}. */
export function spinner(io: SpinnerIO = {}): Spinner {
  const output = io.output ?? process.stdout;
  const signals = io.signals ?? process;
  const p = paint(io.color ?? useColor());
  let text = '';
  let frame = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  const showCursor = (): void => {
    output.write(SHOW_CURSOR);
  };
  // Clipped so the row never wraps: a wrapped row would not clear in place.
  const draw = (): void => {
    const glyph = SPINNER_FRAMES[frame % SPINNER_FRAMES.length] as string;
    const row = `  ${p.accent(glyph)} ${text}`;
    output.write(`${CLEAR_LINE}${clipAnsiToWidth(row, (output.columns ?? 80) - 1)}`);
  };

  return {
    start(message) {
      text = message;
      output.write(HIDE_CURSOR);
      signals.on('exit', showCursor);
      draw();
      timer = setInterval(() => {
        frame += 1;
        draw();
      }, FRAME_MS);
    },
    message(message) {
      text = message;
      draw();
    },
    stop(line) {
      clearInterval(timer);
      signals.off('exit', showCursor);
      output.write(`${CLEAR_LINE}${line}\n${SHOW_CURSOR}`);
    },
  };
}
