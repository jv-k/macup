/**
 * The search and track overlay (ADR 0064, Behaviour): an input, then results
 * in place of the table. / opens it on a backend tab. On the ALL tab, and on
 * a backend with subtypes, it first asks which backend or subtype to search.
 * The query goes into the filter input, the backend's search runs through
 * the session, and Return tracks the marked results, or the one at the
 * cursor, with the session's track verb. Escape closes it at any step.
 *
 * @module
 */

import { type KeyEvent, TextAttributes } from '@opentui/core';
import { type ReactNode, useRef, useState } from 'react';
import type { Plugin } from '../plugins/types';
import { ARROW_KEYS, type KeyHint } from '../ui/hints';
import { GLYPHS } from '../ui/theme';
import { clipToWidth, visualWidth } from '../ui/width';
import { Blank, noResults, searchFailed } from './blank';
import { HEAD_GAP, NOTE_GAP, OVERLAY_HEAD_ROWS, RESULT_NAME_SHARE, spaces } from './layout';
import { type Palette, Pill } from './pill';
import type { TrackedPackage } from './rows';
import { scrollKey, useWindow } from './scroll';
import { type SearchTarget, searchTargets } from './search';
import type { DashboardSession, SearchOutcome } from './session';
import { ROW_MARKER } from './size';
import {
  type FilterInput,
  type MultiSelect,
  isReturn,
  useFilterInput,
  useMultiSelect,
} from './widgets';

/** Where the overlay is: picking a target, typing a query, searching, or showing what it found. */
export type Overlay =
  | { readonly step: 'pick'; readonly targets: readonly SearchTarget[]; readonly cursor: number }
  | { readonly step: 'query'; readonly target: SearchTarget }
  | { readonly step: 'searching'; readonly target: SearchTarget; readonly query: string }
  | {
      readonly step: 'results';
      readonly target: SearchTarget;
      readonly query: string;
      readonly outcome: SearchOutcome;
      readonly cursor: number;
    };

type Hints = readonly KeyHint[];

/** Escape closes the overlay at every step, so its hint never drops. */
const CLOSE: KeyHint = { key: 'esc', action: 'Close' };

const MOVE: KeyHint = { key: ARROW_KEYS, action: 'Move', drop: 1 };

const CLOSE_ONLY: Hints = [CLOSE];

/** The results the overlay can track from, or undefined while it has none to show. */
const found = (overlay: Overlay): (SearchOutcome & { kind: 'found' }) | undefined =>
  overlay.step === 'results' &&
  overlay.outcome.kind === 'found' &&
  overlay.outcome.results.length > 0
    ? overlay.outcome
    : undefined;

/** The keys the overlay answers to where it is now, for the hint line. */
export function overlayHints(overlay: Overlay): Hints {
  if (overlay.step === 'pick') return [MOVE, { key: 'enter', action: 'Choose', drop: 2 }, CLOSE];
  if (overlay.step === 'query') return [{ key: 'enter', action: 'Search', drop: 1 }, CLOSE];
  if (found(overlay) === undefined) return CLOSE_ONLY;
  return [
    MOVE,
    { key: 'space', action: 'Mark', drop: 2 },
    { key: 'enter', action: 'Track', drop: 3 },
    CLOSE,
  ];
}

/** The overlay's state and the keys that drive it. */
export interface SearchOverlay {
  /** Where the overlay is, or undefined when it is closed. */
  readonly overlay: Overlay | undefined;
  readonly input: FilterInput;
  /** The results marked to track, by name. */
  readonly marks: MultiSelect;
  /** Open the overlay on tab `tabId`. Does nothing on a tab with no backend to search. */
  open(tabId: string): void;
  /** Answer one key while the overlay is open. */
  key(key: KeyEvent): void;
}

/** The names the applist already tracks under `target`. */
const trackedUnder = (tracked: readonly TrackedPackage[], target: SearchTarget): Set<string> =>
  new Set(
    tracked
      .filter((t) => t.backend === target.backend && t.subtype === target.subtype)
      .map((t) => t.name),
  );

/**
 * The overlay for one dashboard. `track` runs the track verb for the names
 * picked under a target, and the overlay closes as it starts. Its lists page
 * by `page` rows, the rows they show under the head.
 */
export function useSearchOverlay(
  session: DashboardSession,
  plugins: readonly Plugin[],
  tracked: readonly TrackedPackage[],
  track: (target: SearchTarget, names: readonly string[]) => void,
  page: number,
): SearchOverlay {
  // The cursor where a scroll key moves it in a list of `length`, or where it was.
  const move = (cursor: number, key: KeyEvent, length: number): number =>
    scrollKey(key, cursor, length, page) ?? cursor;
  const [overlay, setOverlay] = useState<Overlay | undefined>();
  const input = useFilterInput();
  const marks = useMultiSelect();
  // A search that answers after the overlay moved on is dropped.
  const round = useRef(0);

  const close = () => {
    round.current++;
    setOverlay(undefined);
    input.clear();
    marks.clear();
  };
  const ask = (target: SearchTarget) => {
    input.clear();
    setOverlay({ step: 'query', target });
  };
  const search = (target: SearchTarget, query: string) => {
    const mine = ++round.current;
    setOverlay({ step: 'searching', target, query });
    void session.search(target.backend, query, target.subtype).then((outcome) => {
      if (round.current === mine)
        setOverlay({ step: 'results', target, query, outcome, cursor: 0 });
    });
  };

  const open = (tabId: string) => {
    const targets = searchTargets(plugins, tabId);
    const [only] = targets;
    if (only === undefined) return;
    if (targets.length === 1) ask(only);
    else setOverlay({ step: 'pick', targets, cursor: 0 });
  };

  const key = (pressed: KeyEvent) => {
    if (overlay === undefined) return;
    if (overlay.step === 'query') {
      const edit = input.key(pressed);
      if (edit.kind === 'cancel') close();
      else if (edit.kind === 'submit' && edit.value.trim().length > 0)
        search(overlay.target, edit.value.trim());
      return;
    }
    if (pressed.name === 'escape') return close();
    const enter = isReturn(pressed);
    if (overlay.step === 'pick') {
      const target = overlay.targets[overlay.cursor];
      if (enter && target !== undefined) return ask(target);
      return setOverlay({
        ...overlay,
        cursor: move(overlay.cursor, pressed, overlay.targets.length),
      });
    }
    // While it searches, and when it found nothing, only Escape does anything.
    const outcome = found(overlay);
    if (overlay.step !== 'results' || outcome === undefined) return;
    const { results } = outcome;
    const at = results[overlay.cursor];
    if (pressed.name === 'space' && at !== undefined) return marks.toggle(at.name);
    if (enter) {
      const picked =
        marks.marked.size > 0
          ? results.filter((r) => marks.marked.has(r.name)).map((r) => r.name)
          : at === undefined
            ? []
            : [at.name];
      const already = trackedUnder(tracked, overlay.target);
      const names = picked.filter((name) => !already.has(name));
      // Every pick is tracked already, so there is nothing to do and the results stay.
      if (names.length === 0) return;
      close();
      track(overlay.target, names);
      return;
    }
    setOverlay({ ...overlay, cursor: move(overlay.cursor, pressed, results.length) });
  };

  return { overlay, input, marks, open, key };
}

/** One row of a list in the overlay: the cursor, the mark, then the text. */
function ListRow({
  cursor,
  marked,
  name,
  note,
  noteRole,
  nameCells,
  width,
  colors,
}: {
  cursor: boolean;
  marked: boolean;
  name: string;
  note: string;
  noteRole: 'muted' | 'good';
  /** Cells the names' column takes, so the notes line up after it. The whole row when absent. */
  nameCells?: number;
  width: number;
  colors: Palette;
}): ReactNode {
  const marker = `${cursor ? GLYPHS.cursor : ' '} ${marked ? GLYPHS.mark : ' '}`.padEnd(ROW_MARKER);
  // Cut in terminal cells, on a cell boundary: the name to its column, then
  // the note in what the column leaves.
  const column = Math.min(nameCells ?? width, width - ROW_MARKER);
  const nameText = clipToWidth(name, column);
  const noteText =
    note === ''
      ? ''
      : clipToWidth(
          `${spaces(column - visualWidth(nameText) + NOTE_GAP)}${note}`,
          width - ROW_MARKER - visualWidth(nameText),
        );
  return (
    <text wrapMode="none">
      <span fg={colors.selection}>{marker}</span>
      {cursor ? (
        <span fg={colors.selection} attributes={TextAttributes.BOLD}>
          {nameText}
        </span>
      ) : (
        <span fg={colors.text}>{nameText}</span>
      )}
      <span fg={colors[noteRole]}>{noteText}</span>
    </text>
  );
}

/** Rows the overlay's lists show under its head, in a view `rows` tall. They page by as many. */
export const overlayListRows = (rows: number): number => Math.max(1, rows - OVERLAY_HEAD_ROWS);

/** What the overlay draws in place of the table, `rows` high and `width` wide. */
export function SearchOverlayView({
  search,
  tracked,
  spinner,
  rows,
  width,
  roundPills,
  colors,
}: {
  search: SearchOverlay;
  tracked: readonly TrackedPackage[];
  spinner: string;
  rows: number;
  width: number;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const { overlay, input, marks } = search;
  // The head takes its rows, and the lists scroll to keep the cursor in view.
  const shown = overlayListRows(rows);
  const list =
    overlay?.step === 'pick'
      ? { cursor: overlay.cursor, length: overlay.targets.length }
      : overlay?.step === 'results' && overlay.outcome.kind === 'found'
        ? { cursor: overlay.cursor, length: overlay.outcome.results.length }
        : { cursor: 0, length: 0 };
  const first = useWindow(list.cursor, shown, list.length);
  if (overlay === undefined) return null;
  const indent = spaces(ROW_MARKER);

  if (overlay.step === 'pick') {
    return (
      <>
        <text wrapMode="none">
          <span>{indent}</span>
          <Pill text="SEARCH" roundPills={roundPills} colors={colors} />
          <span fg={colors.muted}>{`${spaces(HEAD_GAP)}Which backend?`}</span>
        </text>
        {overlay.targets.slice(first, first + shown).map((target, i) => (
          <ListRow
            key={target.label}
            cursor={first + i === overlay.cursor}
            marked={false}
            name={target.label}
            note=""
            noteRole="muted"
            width={width}
            colors={colors}
          />
        ))}
      </>
    );
  }

  const typing = overlay.step === 'query';
  const query = typing ? input.value : overlay.query;
  const head = (
    <text wrapMode="none">
      <span>{indent}</span>
      <Pill
        text={`SEARCH ${overlay.target.label.toUpperCase()}`}
        roundPills={roundPills}
        colors={colors}
      />
      <span fg={colors.text}>{` ${query}`}</span>
      {typing ? <span attributes={TextAttributes.INVERSE}> </span> : null}
    </text>
  );
  if (overlay.step === 'query') return head;
  if (overlay.step === 'searching') {
    return (
      <>
        {head}
        <text wrapMode="none" fg={colors.muted}>
          {`${indent}${spinner} Searching ${overlay.target.label} for "${query}"${GLYPHS.ellipsis}`}
        </text>
      </>
    );
  }

  const { outcome } = overlay;
  if (outcome.kind === 'failed' || outcome.results.length === 0) {
    return (
      <>
        {head}
        <Blank
          state={
            outcome.kind === 'failed'
              ? searchFailed(outcome.reason)
              : noResults(overlay.target.label, query)
          }
          rows={shown}
          width={width}
          indent={ROW_MARKER}
          colors={colors}
        />
      </>
    );
  }
  const { results } = outcome;
  const already = trackedUnder(tracked, overlay.target);
  // The names take the cells the longest needs, up to their share of the row, and the notes line up after them.
  const nameCells = Math.min(
    Math.max(...results.map((r) => visualWidth(r.name))),
    Math.floor((width - ROW_MARKER) * RESULT_NAME_SHARE),
  );
  return (
    <>
      {head}
      {results.slice(first, first + shown).map((result, i) => {
        const isTracked = already.has(result.name);
        return (
          <ListRow
            key={result.name}
            cursor={first + i === overlay.cursor}
            marked={marks.marked.has(result.name)}
            name={result.name}
            note={isTracked ? 'Tracked' : (result.description ?? '')}
            noteRole={isTracked ? 'good' : 'muted'}
            nameCells={nameCells}
            width={width}
            colors={colors}
          />
        );
      })}
    </>
  );
}
