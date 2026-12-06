/**
 * The key hint line (#327): the dashboard's bottom bar, its search overlay and
 * the pager's status line. On the command line each key is a cap: the key on
 * the theme's cap background, or in bold between thin brackets where the
 * theme gives the cap none, then its action in the muted role. The
 * dashboard's bar draws its keys bare and quieter (`dashboard/help.tsx`,
 * #543). Hints sit {@link HINT_GAP} cells apart.
 *
 * The line fits its width. Hints drop in their fixed order as the width falls,
 * a hint never shows cut, and the hints that never drop sit at the right end.
 * This module holds that rule, so the dashboard and the command line share
 * it, and {@link paintHints} draws it for the command line.
 *
 * @module
 */

import { GLYPHS, THEMES, currentTheme, paint } from './theme';

/** One key hint: the key's name, and what it does in a word or two. */
export interface KeyHint {
  readonly key: string;
  readonly action: string;
  /**
   * The hint's place in the drop order as the width falls: 1 drops first. A
   * hint with none never drops, and sits at the right end of the line.
   */
  readonly drop?: number;
}

/** The arrow keys' one name, as every hint and the help spell it. */
export const ARROW_KEYS = `${GLYPHS.up}${GLYPHS.down}`;

/** Cells between one hint and the next: the hint line's separator. */
export const HINT_GAP = 2;

/** Cells between a key cap and its action. */
export const CAP_GAP = 1;

/** The key as its cap reads: alone on the cap background, or between thin brackets without one. */
export const capText = (key: string, background: boolean): string =>
  background ? key : `${GLYPHS.capLeft}${key}${GLYPHS.capRight}`;

/** Cells a hint takes: its cap, the gap, and its action. */
const hintCells = (hint: KeyHint, background: boolean): number =>
  capText(hint.key, background).length + CAP_GAP + hint.action.length;

/** Cells a run of hints takes, gaps included. */
export const runCells = (hints: readonly KeyHint[], background: boolean): number =>
  hints.reduce((sum, h, i) => sum + hintCells(h, background) + (i > 0 ? HINT_GAP : 0), 0);

/** The hints a line of a given width shows. */
export interface FittedHints {
  /** The hints that fit, in their own order, from the start of the line. */
  readonly start: readonly KeyHint[];
  /** Blank cells between the two runs, which put {@link end} at the right end. */
  readonly fill: number;
  /** The hints that never drop, at the right end of the line. */
  readonly end: readonly KeyHint[];
}

/**
 * The hints that fit in `width` cells. The hints with a drop rank are kept
 * from the highest rank down while they fit, so a hint drops only after every
 * hint ranked below it, and the kept ones keep their order in `hints`.
 * `background` says whether caps have the cap background, since brackets take
 * two cells more.
 */
export function fitHints(
  hints: readonly KeyHint[],
  width: number,
  background: boolean,
): FittedHints {
  const end = hints.filter((h) => h.drop === undefined);
  const endCells = runCells(end, background);
  const room = width - endCells - (end.length > 0 ? HINT_GAP : 0);
  const kept = new Set<KeyHint>();
  let used = 0;
  const ranked = hints
    .filter((h) => h.drop !== undefined)
    .sort((a, b) => (b.drop ?? 0) - (a.drop ?? 0));
  for (const hint of ranked) {
    const cells = hintCells(hint, background) + (kept.size > 0 ? HINT_GAP : 0);
    if (used + cells > room) break;
    kept.add(hint);
    used += cells;
  }
  const start = hints.filter((h) => kept.has(h));
  return { start, fill: Math.max(0, width - used - endCells), end };
}

/**
 * The hints as one line of `width` cells for the command line, such as the
 * pager's status line. `color` is the resolved colour decision: without it,
 * or under a theme with no cap background, the caps take their brackets.
 */
export function paintHints(hints: readonly KeyHint[], width: number, color: boolean): string {
  const p = paint(color);
  const background = color && THEMES[currentTheme()].colors.cap !== '';
  const run = (part: readonly KeyHint[]): string =>
    part
      .map(
        (h) =>
          `${p.cap(p.text(p.bold(capText(h.key, background))))}${p.muted(`${' '.repeat(CAP_GAP)}${h.action}`)}`,
      )
      .join(' '.repeat(HINT_GAP));
  const { start, fill, end } = fitHints(hints, width, background);
  return `${run(start)}${' '.repeat(fill)}${run(end)}`;
}
