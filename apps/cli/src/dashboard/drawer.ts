/**
 * The drawer's lines and where it is scrolled (#330). The drawer keeps the
 * last {@link DRAWER_KEEP} lines a verb said, each wrapped to the drawer's
 * width rather than cut, and follows the tail as they arrive. Once the person
 * scrolls it back it holds its place while new lines arrive below, and counts
 * the lines that arrived since, until End or a scroll to the bottom returns it
 * to the tail. It
 * scrolls through the window helper (`scroll.ts`), with the pager's keys.
 *
 * Imports nothing from OpenTUI.
 *
 * @module
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { wrapAnsiToWidth } from '../ui/width';
import { GLYPH_CELLS, MARKER_ROWS } from './layout';
import { type ScrollKey, scrollKey } from './scroll';
import type { DashboardSession, DrawerLine, DrawerTone } from './session';

/** The most drawer lines the dashboard keeps. The JSON-lines log keeps the full record (ADR 0045). */
export const DRAWER_KEEP = 500;

/** One row of the drawer: a line, or the part of a long line that wrapped onto it. */
export interface DrawerRow {
  /** The line's place among every line the session said, the first at 0. */
  readonly line: number;
  /** The row's place in its line. The first, 0, carries the line's glyph. */
  readonly part: number;
  readonly tone: DrawerTone;
  readonly text: string;
}

/** What the drawer shows now. */
export interface DrawerView {
  /** The rows in view, the oldest first. */
  readonly rows: readonly DrawerRow[];
  /** Whether the person scrolled it back from the tail, so its marker shows. */
  readonly back: boolean;
  /** Lines that arrived since the person scrolled it back. */
  readonly arrived: number;
}

/** The drawer for one session. */
export interface Drawer {
  /** The newest line the session said, for the activity line. */
  readonly newest: DrawerLine | undefined;
  /** Whether the session has said nothing yet. */
  readonly empty: boolean;
  /** What the drawer shows, `height` rows tall, the marker's rows included. */
  readonly view: DrawerView;
  /** Scroll the drawer for one key. False when the key does not scroll. */
  key(key: ScrollKey): boolean;
  /** Return to the tail. */
  follow(): void;
}

/** Where a scrolled-back drawer holds: a row of one line, and how many lines the session had said when it was scrolled back. */
interface Place {
  readonly line: number;
  readonly row: number;
  readonly seen: number;
}

/** The kept lines, and how many older ones were let go to keep them. */
interface Kept {
  readonly lines: readonly DrawerLine[];
  readonly dropped: number;
}

/** `lines` as rows `width` cells wide: each line's text in the cells its glyph leaves. */
function drawerRows(lines: readonly DrawerLine[], dropped: number, width: number): DrawerRow[] {
  const cells = Math.max(1, width - GLYPH_CELLS);
  return lines.flatMap((line, i) =>
    wrapAnsiToWidth(line.text, cells, { hard: true }).map((text, row) => ({
      line: dropped + i,
      part: row,
      tone: line.tone,
      text,
    })),
  );
}

/** The drawer over `session`'s lines, `width` cells wide and `height` rows tall. */
export function useDrawer(session: DashboardSession, width: number, height: number): Drawer {
  const [kept, setKept] = useState<Kept>({ lines: [], dropped: 0 });
  // Undefined while the drawer follows the tail.
  const [place, setPlace] = useState<Place | undefined>();
  useEffect(
    () =>
      session.listen((line) =>
        setKept((prev) => {
          const lines = [...prev.lines, line];
          const over = Math.max(0, lines.length - DRAWER_KEEP);
          return { lines: lines.slice(over), dropped: prev.dropped + over };
        }),
      ),
    [session],
  );
  const rows = useMemo(
    () => drawerRows(kept.lines, kept.dropped, width),
    [kept.lines, kept.dropped, width],
  );

  // Every line the session said, the let-go ones included.
  const said = kept.dropped + kept.lines.length;
  const tail = Math.max(0, rows.length - height);
  const start = place === undefined ? -1 : rows.findIndex((r) => r.line === place.line);
  // A held line that was let go to keep the newest holds the oldest row instead.
  const held = place === undefined ? tail : start < 0 ? 0 : start + place.row;
  const top = Math.min(tail, held);
  const back = top < tail;
  // The marker takes the foot of the drawer while it is scrolled back, so a page is the rows above it.
  const page = Math.max(0, height - MARKER_ROWS);
  const view: DrawerView = {
    rows: rows.slice(top, top + (back ? page : height)),
    back,
    arrived: back && place !== undefined ? said - place.seen : 0,
  };

  const key = (pressed: ScrollKey): boolean => {
    const to = scrollKey(pressed, top, tail + 1, page);
    if (to === undefined) return false;
    const row = rows[to];
    if (to >= tail || row === undefined) setPlace(undefined);
    // Lines count as new from the moment the person first scrolls back.
    else setPlace({ line: row.line, row: row.part, seen: back ? (place?.seen ?? said) : said });
    return true;
  };
  const follow = useCallback(() => setPlace(undefined), []);

  return { newest: kept.lines.at(-1), empty: kept.lines.length === 0, view, key, follow };
}
