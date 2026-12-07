/**
 * macup's wordmark: figlet's "future" font, three rows of box-drawing cells,
 * with a diagonal gradient through {@link WORDMARK_STOPS}, as VerBump's. The
 * Dashboard's About window and loading card draw it (#446), and `--help`
 * prints it above the version. A terminal of 256 colours gets the nearest of
 * xterm's 256 for each cell, as a theme's colours fall back (#582).
 *
 * @module
 */

import { WORDMARK_STOPS, atRunDepth, rgbParams } from './theme';

/** One drawn cell of the brand: its character and its colour, as an SGR parameter. */
export interface BrandCell {
  readonly char: string;
  /** The colour, or undefined for a blank cell. */
  readonly params: string | undefined;
}

// One string a row, each letter three cells wide, with no gap, as in VerBump.
const WORDMARK_ROWS = ['┏┳┓┏━┓┏━╸╻ ╻┏━┓', '┃┃┃┣━┫┃  ┃ ┃┣━┛', '╹ ╹╹ ╹┗━╸┗━┛╹  '];
// The diagonal: a cell's place along the gradient is its column plus this times its row.
const WORDMARK_SHIFT = 2;

/** The wordmark's width in cells. */
export const WORDMARK_WIDTH = [...(WORDMARK_ROWS[0] as string)].length;

const channels = (hex: string): number[] =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/**
 * The colour at `k` of a gradient `span` long, blended evenly between the
 * stops, at the run's colour depth (#582).
 */
function gradient(k: number, span: number): string {
  const segments = WORDMARK_STOPS.length - 1;
  const at = (Math.max(0, Math.min(span, k)) * segments) / Math.max(1, span);
  const i = Math.min(segments - 1, Math.floor(at));
  const f = at - i;
  const [a, b] = [channels(WORDMARK_STOPS[i] as string), channels(WORDMARK_STOPS[i + 1] as string)];
  const [r = 0, g = 0, bl = 0] = a.map((v, n) => v + ((b[n] as number) - v) * f);
  return atRunDepth(rgbParams(r, g, bl));
}

/** The wordmark's rows, each cell in its colour along the diagonal gradient. */
export function wordmark(): BrandCell[][] {
  const span = WORDMARK_WIDTH - 1 + WORDMARK_SHIFT * (WORDMARK_ROWS.length - 1);
  return WORDMARK_ROWS.map((row, y) =>
    [...row].map((char, x) => ({
      char,
      params: char === ' ' ? undefined : gradient(x + WORDMARK_SHIFT * y, span),
    })),
  );
}

/** The wordmark as text, one line a row: each cell in its colour, or plain when `color` is false. */
export function renderWordmark(color: boolean): string {
  return wordmark()
    .map((row) =>
      row
        .map(({ char, params }) => (color && params ? `\x1b[${params}m${char}\x1b[0m` : char))
        .join('')
        .trimEnd(),
    )
    .join('\n');
}
