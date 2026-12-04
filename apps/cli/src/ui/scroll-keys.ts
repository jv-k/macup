/**
 * The movement keys every scrolling surface answers the same way (#399): the
 * arrows and `j`/`k` move a row, PgUp and PgDn a page, and Home and End, or
 * `g` and `G`, jump to either end.
 *
 * The pager (`ui/pager.ts`) and the dashboard's window helper
 * (`dashboard/scroll.ts`) both read this one map, so a key added here reaches
 * both. A surface's own keys stay with it and come in as `extras`: the pager
 * pages on `space`, `f` and `b`, which the dashboard gives to other actions.
 *
 * @module
 */

/** How a key moves a position through a list. */
export type ScrollMove = 'row-down' | 'row-up' | 'page-down' | 'page-up' | 'start' | 'end';

/** The parts of a key press that move through a list, as readline and OpenTUI report them. */
export interface ScrollKeyPress {
  /** The key's name: `down`, `pageup`, or the letter. */
  readonly name?: string;
  /** Whether shift was held, which is how a terminal reports `G`. */
  readonly shift?: boolean;
}

/** The shared movement keys, `g` aside, whose move depends on shift. */
const MOVES: ReadonlyMap<string, ScrollMove> = new Map([
  ['down', 'row-down'],
  ['j', 'row-down'],
  ['up', 'row-up'],
  ['k', 'row-up'],
  ['pagedown', 'page-down'],
  ['pageup', 'page-up'],
  ['home', 'start'],
  ['end', 'end'],
]);

/**
 * The move `key` makes, from the shared map or the surface's `extras`, or
 * undefined when the key does not move. A terminal names `G` as `g` with
 * shift held, so `g` goes to the start and `G` to the end.
 */
export function scrollMove(
  key: ScrollKeyPress,
  extras: ReadonlyMap<string, ScrollMove> = new Map(),
): ScrollMove | undefined {
  const { name } = key;
  if (name === undefined) return undefined;
  if (name === 'g') return key.shift ? 'end' : 'start';
  return MOVES.get(name) ?? extras.get(name);
}

/** Where `move` takes position `at` between 0 and `last`, paging by `page` rows. */
export function moveTo(move: ScrollMove, at: number, last: number, page: number): number {
  const target = {
    'row-down': at + 1,
    'row-up': at - 1,
    'page-down': at + page,
    'page-up': at - page,
    start: 0,
    end: last,
  }[move];
  return Math.max(0, Math.min(last, target));
}
