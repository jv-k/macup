/**
 * macup's brand in the Dashboard (#446): the wordmark, the Apple logo the
 * loading card shows, and the facts the About window lists.
 *
 * The wordmark lives in `ui/wordmark.ts`, since `--help` prints it too.
 * The Apple is the art `macup logo` prints (`ui/logo.ts`), scaled down, its
 * full-width characters folded to ASCII so each row keeps its width. Each of
 * its characters takes a colour from a seeded random, so the colours hold
 * still between frames, drawn from the bright cells of xterm's colour cube
 * so each one shows on a dark background, and sent at the run's colour depth.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import pkg from '../../package.json';
import { renderAppleLogo } from '../ui/logo';
import { rgbAtRunDepth } from '../ui/theme';
import { type BrandCell, WORDMARK_WIDTH, wordmark } from '../ui/wordmark';
import { getVersionLabel } from '../version';

export { type BrandCell, WORDMARK_WIDTH, wordmark };

/** What the About window lists, from `package.json`, and the build tag the version carries. */
export const ABOUT = {
  name: 'macup',
  version: pkg.version,
  versionLabel: getVersionLabel(),
  description: pkg.description,
  author: pkg.author,
  homepage: pkg.homepage,
  license: pkg.license,
} as const;

/** The version as every screen writes it, as `macup --version` does: `v1.0.0 (e8aff93b)`. */
export const VERSION_TEXT = `v${ABOUT.versionLabel}`;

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

/** A bright colour of the cube, from `random`, at the run's colour depth (#650). */
function brightColour(random: () => number): string {
  for (;;) {
    const [r, g, b] = [0, 0, 0].map(() => Math.floor(random() * CUBE.length)) as [
      number,
      number,
      number,
    ];
    if (r + g + b >= BRIGHT)
      return rgbAtRunDepth(CUBE[r] as number, CUBE[g] as number, CUBE[b] as number);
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
