/**
 * The terminal escape codes and stream shapes the line-drawing UI shares.
 *
 * The prompts, the spinner and the pager each draw on a raw terminal, and
 * each once defined its own copy of the cursor codes and its own stream
 * types (#399). They live here so a fix to one sequence reaches every
 * surface. The theme's colours stay in `theme.ts`: these codes move the
 * cursor and clear rows, and never paint.
 *
 * @module
 */

import type { Readable, Writable } from 'node:stream';

/** Hide the cursor while a surface redraws in place. */
export const HIDE_CURSOR = '\x1b[?25l';
/** Show the cursor again once the surface settles or the process exits. */
export const SHOW_CURSOR = '\x1b[?25h';
/** Clear from the cursor to the end of its row. */
export const CLEAR_TO_LINE_END = '\x1b[K';
/** Clear from the cursor to the end of the screen. */
export const CLEAR_BELOW = '\x1b[J';
/** Return to the row's first column and clear the row, for a redraw in place. */
export const CLEAR_LINE = `\r${CLEAR_TO_LINE_END}`;
/** Move the cursor to the top-left cell. */
export const CURSOR_HOME = '\x1b[H';
/** Switch to the alternate screen, which leaves the scrollback untouched. */
export const ENTER_ALT_SCREEN = '\x1b[?1049h';
/** Switch back to the normal screen. */
export const LEAVE_ALT_SCREEN = '\x1b[?1049l';
/** DECSET 1007: on the alternate screen the wheel arrives as up/down arrows. */
export const WHEEL_AS_ARROWS_ON = '\x1b[?1007h';
/** Turn the wheel-as-arrows mode off again. */
export const WHEEL_AS_ARROWS_OFF = '\x1b[?1007l';

/** Move the cursor up `n` rows; nothing for zero, which some terminals read as one. */
export function cursorUp(n: number): string {
  return n > 0 ? `\x1b[${n}A` : '';
}

/**
 * Back to the first column of a block of `rows` rows the cursor sits at the
 * foot of, with the block cleared, so the block can be drawn again in place.
 */
export function rewindRows(rows: number): string {
  return `${cursorUp(rows - 1)}\r${CLEAR_BELOW}`;
}

/** An input stream that may be a terminal, with raw mode when it is one. */
export type TtyIn = Readable & { isTTY?: boolean; setRawMode?: (raw: boolean) => void };

/** An output stream that may be a terminal, with its size when it is one. */
export type TtyOut = Writable & { isTTY?: boolean; columns?: number; rows?: number };

/** Where a line-drawing surface writes. Each field is the live process's when omitted. */
export interface TerminalIO {
  /** The stream the surface draws on. */
  readonly output?: TtyOut;
  /** Whether to colour; the run's colour decision by default. */
  readonly color?: boolean;
  /** Where SIGINT and exit are heard, so the cursor comes back however the run ends. */
  readonly signals?: Pick<NodeJS.EventEmitter, 'on' | 'off'>;
}
