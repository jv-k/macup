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

import { useColor } from '../runtime';
import { CLEAR_LINE, HIDE_CURSOR, SHOW_CURSOR, type TerminalIO } from './terminal';
import { SPINNER_FRAMES, paint } from './theme';
import { clipAnsiToWidth } from './width';

const FRAME_MS = 80;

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
export function spinner(io: TerminalIO = {}): Spinner {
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
      // An empty line clears the spinner and leaves nothing in its place.
      output.write(
        line === '' ? `${CLEAR_LINE}${SHOW_CURSOR}` : `${CLEAR_LINE}${line}\n${SHOW_CURSOR}`,
      );
    },
  };
}
