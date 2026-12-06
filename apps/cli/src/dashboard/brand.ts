/**
 * macup's brand in the Dashboard (#446): the wordmark, the Apple logo the
 * loading card shows, and the facts the About window lists.
 *
 * The wordmark copies VerBump's: figlet's "future" font, three rows of
 * box-drawing cells, with a diagonal gradient through {@link WORDMARK_STOPS}.
 * The Apple is the art `macup logo` prints (`ui/logo.ts`), scaled down, its
 * full-width characters folded to ASCII so each row keeps its width. Each of
 * its characters takes a colour from a seeded random, so the colours hold
 * still between frames, drawn from the bright cells of xterm's colour cube
 * so each one shows on a dark background.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import pkg from '../../package.json';
import { renderAppleLogo } from '../ui/logo';
import { WORDMARK_STOPS, rgbParams } from '../ui/theme';

/**
 * What the About window lists. The version, author, homepage and licence come
 * from `package.json`. The description is the Dashboard's own, in the house
 * style, since the npm one runs its list after a dash.
 */
export const ABOUT = {
  name: 'macup',
  version: pkg.version,
  description:
    'Install bundles of apps and tools for your workflows, and keep every package and app on your Mac up to date from one place.',
  author: pkg.author,
  homepage: pkg.homepage,
  license: pkg.license,
} as const;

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

/** The colour at `k` of a gradient `span` long, blended evenly between the stops. */
function gradient(k: number, span: number): string {
  const segments = WORDMARK_STOPS.length - 1;
  const at = (Math.max(0, Math.min(span, k)) * segments) / Math.max(1, span);
  const i = Math.min(segments - 1, Math.floor(at));
  const f = at - i;
  const [a, b] = [channels(WORDMARK_STOPS[i] as string), channels(WORDMARK_STOPS[i + 1] as string)];
  const [r = 0, g = 0, bl = 0] = a.map((v, n) => v + ((b[n] as number) - v) * f);
  return rgbParams(r, g, bl);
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

/** The Apple's scales, the largest first: the loading card takes the largest that fits. */
export const APPLE_SCALES: readonly number[] = [0.6, 0.5, 0.41, 0.34];

// The seed of the Apple's colours: the commit the logo was ported from.
const APPLE_SEED = 1864090;
// The levels of xterm's 6x6x6 colour cube, and the least sum of levels a
// colour needs to show on a dark background.
const CUBE = [0, 95, 135, 175, 215, 255];
const BRIGHT = 6;

/** A random in [0, 1) from `seed`, the same sequence every time (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A bright colour of the cube, from `random`. */
function brightColour(random: () => number): string {
  for (;;) {
    const [r, g, b] = [0, 0, 0].map(() => Math.floor(random() * CUBE.length)) as [
      number,
      number,
      number,
    ];
    if (r + g + b >= BRIGHT)
      return rgbParams(CUBE[r] as number, CUBE[g] as number, CUBE[b] as number);
  }
}

/** The Apple at one scale: its rows of coloured cells, and its size. */
export interface Apple {
  readonly scale: number;
  readonly rows: readonly (readonly BrandCell[])[];
  readonly width: number;
  readonly height: number;
}

/** The Apple at `scale`, its full-width characters folded to ASCII and coloured from the seed. */
export function apple(scale: number): Apple {
  const random = seeded(APPLE_SEED);
  const lines = renderAppleLogo({ color: false, scale })
    // ＠ ＃ ＊ ～ and their kind take two cells: fold each to its ASCII twin.
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .split('\n');
  const width = Math.max(...lines.map((l) => [...l].length));
  const rows = lines.map((line) =>
    [...line.padEnd(width)].map((char) => ({
      char,
      params: char === ' ' ? undefined : brightColour(random),
    })),
  );
  return { scale, rows, width, height: rows.length };
}
