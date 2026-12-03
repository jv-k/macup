/**
 * The one window helper (#330): which rows of a list longer than its view are
 * in view, and where a key moves the cursor. The table, the drawer, and the
 * search overlay's pick list and results all scroll through it, so they keep
 * the same context rows and answer the same keys as the pager (`ui/pager.ts`).
 *
 * The view moves only when the cursor would leave it, and keeps
 * {@link SCROLL_CONTEXT} rows of context above and below the cursor, the way
 * lazygit and k9s scroll. OpenTUI's ScrollBox does not fit here: it keeps its
 * own scroll offset, has no context rows around a cursor, and would measure
 * rows that the size rule (`size.ts`) already counts.
 *
 * Pure arithmetic, so it is tested under vitest (ADR 0066). It imports
 * nothing from OpenTUI.
 *
 * @module
 */

import { useRef } from 'react';
import { SCROLL_CONTEXT } from './layout';

const clamp = (n: number, low: number, high: number): number => Math.max(low, Math.min(high, n));

/**
 * The first row a view `size` rows tall shows of `length` rows. It moves from
 * `first` only as far as it must to keep `cursor`, and `context` rows either
 * side of it, in view. A view too short for the context keeps what fits.
 */
export function keepInView(
  first: number,
  cursor: number,
  size: number,
  length: number,
  context: number = SCROLL_CONTEXT,
): number {
  if (length <= size) return 0;
  const margin = Math.min(context, Math.floor((size - 1) / 2));
  let top = first;
  if (cursor - margin < top) top = cursor - margin;
  if (cursor + margin > top + size - 1) top = cursor + margin - size + 1;
  return clamp(top, 0, length - size);
}

/** The parts of a key press that move through a list. OpenTUI's key events have them. */
export interface ScrollKey {
  readonly name: string;
  readonly shift: boolean;
}

/**
 * Where `key` moves position `at` in a list of `length`, paging by `page`
 * rows, or undefined when the key does not move. The keys are the pager's:
 * the arrows and `j`/`k` move a row, PgUp and PgDn a page, and Home and End,
 * or `g` and `G`, jump to either end.
 */
export function scrollKey(
  key: ScrollKey,
  at: number,
  length: number,
  page: number,
): number | undefined {
  const last = Math.max(0, length - 1);
  const step = Math.max(1, page);
  switch (key.name) {
    case 'down':
    case 'j':
      return clamp(at + 1, 0, last);
    case 'up':
    case 'k':
      return clamp(at - 1, 0, last);
    case 'pagedown':
      return clamp(at + step, 0, last);
    case 'pageup':
      return clamp(at - step, 0, last);
    case 'home':
      return 0;
    case 'end':
      return last;
    case 'g':
      // A terminal names `G` as `g` with shift held.
      return key.shift ? last : 0;
    default:
      return undefined;
  }
}

/**
 * The first row a view `size` rows tall shows of `length` rows, for a
 * component whose cursor moves. It remembers where the view was, so it moves
 * only when the cursor would leave it ({@link keepInView}).
 */
export function useWindow(cursor: number, size: number, length: number): number {
  const first = useRef(0);
  first.current = keepInView(first.current, cursor, size, length);
  return first.current;
}
