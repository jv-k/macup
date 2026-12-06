/**
 * The scroll track a scrolling card draws on its right border (#445, ADR
 * 0064): a thumb whose size and place show the part of the list in view. A
 * card whose list fits draws no track. A drag on the thumb moves the view,
 * and the wheel moves it too, and either keeps the cursor in the view it
 * lands on, so the window that follows the cursor (`scroll.ts`) stays put.
 *
 * Pure arithmetic, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { SCROLL_CONTEXT } from './layout';

const clamp = (n: number, low: number, high: number): number => Math.max(low, Math.min(high, n));

/** The thumb on a track `size` cells tall: its first cell and how many cells it takes. */
export interface Thumb {
  readonly start: number;
  readonly cells: number;
}

/**
 * The thumb for a list of `length` rows seen `size` rows at a time from row
 * `first`, or undefined when the whole list fits and the card draws no track.
 * The thumb takes the share of the track the view takes of the list, one
 * cell at least.
 */
export function thumb(length: number, size: number, first: number): Thumb | undefined {
  if (length <= size || size <= 0) return undefined;
  const cells = clamp(Math.round((size * size) / length), 1, size);
  const room = size - cells;
  const start = Math.round((clamp(first, 0, length - size) / (length - size)) * room);
  return { start, cells };
}

/**
 * The first row in view once a thumb pressed with the view at `from` is
 * dragged `rows` cells, down when positive. The thumb stops at either end of
 * its track.
 */
export function topForDrag(length: number, size: number, from: number, rows: number): number {
  const pressed = thumb(length, size, from);
  if (pressed === undefined) return 0;
  const room = size - pressed.cells;
  if (room === 0) return from;
  const start = clamp(pressed.start + rows, 0, room);
  return Math.round((start / room) * (length - size));
}

/**
 * Where the cursor goes when the view moves to `top`: where it is when it
 * is in view, with `context` rows either side as the window keeps them, and
 * otherwise to the nearest row that is.
 */
export function cursorInView(
  cursor: number,
  top: number,
  size: number,
  length: number,
  context: number = SCROLL_CONTEXT,
): number {
  const margin = Math.min(context, Math.floor((size - 1) / 2));
  const low = top === 0 ? 0 : top + margin;
  const high = top + size >= length ? length - 1 : top + size - 1 - margin;
  return clamp(cursor, low, Math.max(low, high));
}
