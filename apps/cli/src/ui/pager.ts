/**
 * An in-process scrolling viewport for output that outgrows the terminal.
 *
 * The help screen is ~83 lines against a 24-row terminal, so the logo,
 * usage and half the plugin table scrolled away before the user could read
 * them. `git` solves this by piping to $PAGER, but that means spawning a
 * process, and ExecRunner (the one sanctioned way to do that here) buffers
 * output rather than handing a child the TTY, which is exactly what a pager
 * needs. Scrolling in-process sidesteps both: no subprocess, no $PAGER to
 * disagree with, and it drives over injectable streams so tests exercise
 * the real thing without a terminal.
 *
 * The text opens at its top on the alternate screen and moves a row at a
 * time, the way `less` does. Alternate scroll mode makes the terminal send
 * the mouse wheel as arrow keys there, so the wheel scrolls without mouse
 * capture and text selection keeps working. On quit the whole text goes to
 * the normal screen, so it stays in scrollback once the viewport is gone.
 *
 * Piped output is left exactly as it was. `macup --help | grep` and CI logs
 * must not learn that this module exists.
 *
 * @module
 */

import { emitKeypressEvents } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { type KeyHint, paintHints } from './hints';
import { GLYPHS, paint } from './theme';
import { wrapAnsiToWidth } from './width';

const ENTER_ALT_SCREEN = '\x1b[?1049h';
const LEAVE_ALT_SCREEN = '\x1b[?1049l';
// DECSET 1007: on the alternate screen the wheel arrives as up/down arrows.
const WHEEL_AS_ARROWS_ON = '\x1b[?1007h';
const WHEEL_AS_ARROWS_OFF = '\x1b[?1007l';
const HIDE_CURSOR = '\x1b[?25l';
const SHOW_CURSOR = '\x1b[?25h';
const CURSOR_HOME = '\x1b[H';
const CLEAR_TO_LINE_END = '\x1b[K';
const CLEAR_BELOW = '\x1b[J';

type TtyIn = Readable & { isTTY?: boolean; setRawMode?: (raw: boolean) => void };
type TtyOut = Writable & { isTTY?: boolean; rows?: number; columns?: number };

/** The streams to scroll over and whether to colour the status line; the pager owns the terminal until the reader quits. */
export interface PagerOptions {
  input?: TtyIn;
  output?: TtyOut;
  color?: boolean;
}

/**
 * The text as terminal rows. A line wider than the terminal becomes the rows
 * it wraps to, so one entry is always one row and scrolling by entries never
 * drifts on the narrow terminals that need scrolling most.
 */
function toRows(text: string, columns: number): string[] {
  return wrapAnsiToWidth(text, Math.max(1, columns), { hard: true });
}

/** The pager's keys, with the dashboard's key caps and drop rule (`ui/hints.ts`). */
const PAGER_HINTS: readonly KeyHint[] = [
  { key: `${GLYPHS.up}${GLYPHS.down}`, action: 'scroll', drop: 5 },
  { key: 'space', action: 'page down', drop: 4 },
  { key: 'b', action: 'page up', drop: 3 },
  { key: 'g', action: 'top', drop: 2 },
  { key: 'G', action: 'bottom', drop: 1 },
  { key: 'q', action: 'quit' },
];

/**
 * The status line: where the viewport is, then the keys, fitted a cell short
 * of `columns`. A character in the last column would leave the cursor waiting
 * to wrap, and the clear that follows the line would erase it.
 */
function statusLine(bottom: number, total: number, color: boolean, columns: number): string {
  const pos = bottom >= total ? 'END' : `${Math.round((bottom / total) * 100)}%`;
  const rule = GLYPHS.rule.repeat(2);
  const head = `${rule} ${pos} ${rule} `;
  return `${paint(color).muted(head)}${paintHints(PAGER_HINTS, columns - head.length - 1, color)}`;
}

/**
 * Shows `text` in a viewport that scrolls a row at a time when the output is
 * a terminal too short for it. Falls through to a plain write otherwise: not
 * a TTY, no row count, or it already fits.
 */
export async function page(text: string, opts: PagerOptions = {}): Promise<void> {
  const out = opts.output ?? (process.stdout as unknown as TtyOut);
  const input = opts.input ?? (process.stdin as unknown as TtyIn);
  const color = opts.color ?? true;

  let rows = toRows(text, out.columns ?? 80);
  const height = out.rows ?? 0;

  const interactive =
    Boolean(out.isTTY) && Boolean(input.isTTY) && height > 2 && rows.length > height;
  if (!interactive) {
    out.write(`${text}\n`);
    return;
  }

  // One row is spent on the status line, so the viewport is the height less one.
  let viewport = height - 1;
  let top = 0;
  const maxTop = (): number => Math.max(0, rows.length - viewport);

  const render = (): void => {
    const visible = rows.slice(top, top + viewport);
    // Each row clears its own tail and the frame clears what is below it, so
    // a redraw never blanks the whole screen and the text does not flicker.
    const body = visible.map((row) => `${row}${CLEAR_TO_LINE_END}\n`).join('');
    const status = statusLine(top + visible.length, rows.length, color, out.columns ?? 80);
    out.write(`${CURSOR_HOME}${body}${status}${CLEAR_TO_LINE_END}${CLEAR_BELOW}`);
  };

  await new Promise<void>((resolve) => {
    emitKeypressEvents(input);
    input.setRawMode?.(true);
    input.resume();
    out.write(`${ENTER_ALT_SCREEN}${WHEEL_AS_ARROWS_ON}${HIDE_CURSOR}`);

    const onResize = (): void => {
      rows = toRows(text, out.columns ?? 80);
      viewport = Math.max(1, (out.rows ?? height) - 1);
      top = Math.min(top, maxTop());
      render();
    };

    const finish = (): void => {
      input.off('keypress', onKey);
      out.off('resize', onResize);
      input.setRawMode?.(false);
      input.pause();
      // Back on the normal screen the viewport is gone, so write the whole
      // text there: the reader keeps it in scrollback beside the next command.
      out.write(`${WHEEL_AS_ARROWS_OFF}${LEAVE_ALT_SCREEN}${text}\n${SHOW_CURSOR}`);
      resolve();
    };

    const onKey = (
      _ch: string | undefined,
      key: { name?: string; ctrl?: boolean; shift?: boolean } | undefined,
    ) => {
      const name = key?.name;
      if (name === 'q' || name === 'escape' || (key?.ctrl && name === 'c')) return finish();

      let next = top;
      if (name === 'down' || name === 'j' || name === 'return') {
        next = top + 1;
      } else if (name === 'up' || name === 'k') {
        next = top - 1;
      } else if (name === 'space' || name === 'f' || name === 'pagedown') {
        // Quitting at the end matches every pager's muscle memory: one more
        // space at the bottom leaves, rather than doing nothing.
        if (top >= maxTop()) return finish();
        next = top + viewport;
      } else if (name === 'b' || name === 'pageup') {
        next = top - viewport;
      } else if (name === 'g') {
        // readline reports `G` as name 'g' with shift set — there is no
        // 'G' name to match on, so keying off the letter alone would send
        // shift+G to the top, the opposite of what every pager does.
        next = key?.shift ? maxTop() : 0;
      } else if (name === 'home') {
        next = 0;
      } else if (name === 'end') {
        next = maxTop();
      } else {
        return;
      }

      next = Math.min(maxTop(), Math.max(0, next));
      if (next === top) return;
      top = next;
      render();
    };

    input.on('keypress', onKey);
    out.on('resize', onResize);
    render();
  });
}
