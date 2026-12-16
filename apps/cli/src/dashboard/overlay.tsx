/**
 * The search overlay (ADR 0064, ADR 0107): an input, then results in place
 * of the table. alt+s opens it with the tab's targets: the tab's plugin, or
 * every plugin that can search on the ALL tab, each subtype its Display card
 * shows. The query goes into the filter input, and every target searches at
 * once through the session, each result list showing as it lands. Return on
 * a result, or on the marked ones, opens a small window that asks whether to
 * install and track them or only track them. Escape closes that window, and
 * the overlay at any other step.
 *
 * @module
 */

import { type KeyEvent, TextAttributes } from '@opentui/core';
import { type ReactNode, useRef, useState } from 'react';
import { GLYPHS } from '../ui/theme';
import { clipToWidth, visualWidth } from '../ui/width';
import { Blank, NO_RESULTS, searchFailed } from './blank';
import { NOTE_GAP, OVERLAY_HEAD_ROWS, spaces } from './layout';
import { type Palette, Pill } from './pill';
import type { TrackedPackage } from './rows';
import { scrollKey, useWindow } from './scroll';
import {
  type Overlay,
  SEARCH_CHOICES,
  type SearchChoice,
  type SearchTarget,
  hitKey,
  hits,
  picked,
  picksOf,
  searchTitle,
  targetLines,
} from './search';
import type { DashboardSession, SearchPick } from './session';
import { ROW_MARKER, resultNameCells } from './size';
import {
  type FilterInput,
  type MultiSelect,
  isReturn,
  useFilterInput,
  useMultiSelect,
} from './widgets';

/** The overlay's state and the keys that drive it. */
export interface SearchOverlay {
  /** Where the overlay is, or undefined when it is closed. */
  readonly overlay: Overlay | undefined;
  readonly input: FilterInput;
  /** The results marked, by {@link hitKey}. */
  readonly marks: MultiSelect;
  /** Open the overlay to search `targets`. Does nothing with none. */
  open(targets: readonly SearchTarget[]): void;
  /** Answer one key while the overlay is open. */
  key(key: KeyEvent): void;
  /** Run the choice window's entry at `index`, as a click on it does. */
  choose(index: number): void;
  /** Close the choice window, as a click outside it does. */
  back(): void;
}

/** The names the applist already tracks under `target`. */
const trackedUnder = (tracked: readonly TrackedPackage[], target: SearchTarget): Set<string> =>
  new Set(
    tracked
      .filter((t) => t.backend === target.backend && t.subtype === target.subtype)
      .map((t) => t.name),
  );

/**
 * The overlay for one dashboard. `act` runs Install and track, or Track only,
 * for the picks, and the overlay closes as it starts. Its lists page by
 * `page` rows, the rows they show under the head.
 */
export function useSearchOverlay(
  session: DashboardSession,
  tracked: readonly TrackedPackage[],
  act: (verb: SearchChoice['id'], picks: readonly SearchPick[]) => void,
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
  // Every target searches at once, and each one's results show as they land.
  const search = (targets: readonly SearchTarget[], query: string) => {
    const mine = ++round.current;
    marks.clear();
    setOverlay({
      step: 'results',
      targets,
      query,
      outcomes: targets.map(() => undefined),
      cursor: 0,
    });
    targets.forEach((target, i) => {
      void session.search(target.backend, query, target.subtype).then((outcome) => {
        if (round.current !== mine) return;
        setOverlay((now) =>
          now?.step === 'results'
            ? { ...now, outcomes: now.outcomes.map((o, j) => (j === i ? outcome : o)) }
            : now,
        );
      });
    });
  };

  const open = (targets: readonly SearchTarget[]) => {
    if (targets.length === 0) return;
    input.clear();
    setOverlay({ step: 'query', targets });
  };

  // Install and track everything picked, or track only what the applist does not track yet.
  const run = (now: Overlay & { step: 'results' }, index: number) => {
    const choice = SEARCH_CHOICES[index];
    if (choice === undefined) return;
    const chosen = picked(now, marks.marked);
    const picks =
      choice.id === 'track'
        ? picksOf(chosen, (h) => !trackedUnder(tracked, h.target).has(h.result.name))
        : picksOf(chosen);
    // Every pick is tracked already, so there is nothing to do and the results stay.
    if (picks.length === 0) return setOverlay({ ...now, choosing: undefined });
    close();
    act(choice.id, picks);
  };

  const key = (pressed: KeyEvent) => {
    if (overlay === undefined) return;
    if (overlay.step === 'query') {
      const edit = input.key(pressed);
      if (edit.kind === 'cancel') close();
      else if (edit.kind === 'submit' && edit.value.trim().length > 0)
        search(overlay.targets, edit.value.trim());
      return;
    }
    const enter = isReturn(pressed);
    if (overlay.choosing !== undefined) {
      if (pressed.name === 'escape') return setOverlay({ ...overlay, choosing: undefined });
      if (enter) return run(overlay, overlay.choosing);
      return setOverlay({
        ...overlay,
        choosing: move(overlay.choosing, pressed, SEARCH_CHOICES.length),
      });
    }
    if (pressed.name === 'escape') return close();
    // While nothing is found yet, only Escape does anything.
    const found = hits(overlay);
    if (found.length === 0) return;
    const at = found[overlay.cursor];
    if (pressed.name === 'space' && at !== undefined) return marks.toggle(hitKey(at));
    if (enter) return setOverlay({ ...overlay, choosing: 0 });
    setOverlay({ ...overlay, cursor: move(overlay.cursor, pressed, found.length) });
  };

  const choose = (index: number) => {
    if (overlay?.step === 'results' && overlay.choosing !== undefined) run(overlay, index);
  };
  const back = () => {
    if (overlay?.step === 'results') setOverlay({ ...overlay, choosing: undefined });
  };

  return { overlay, input, marks, open, key, choose, back };
}

/** One row of a list in the overlay: the cursor, the mark, then the text. */
function ListRow({
  cursor,
  marked,
  name,
  note,
  noteRole,
  nameCells,
  group,
  groupCells = 0,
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
  /** The target that found the result, in its own column after the name, when several searched. */
  group?: string;
  /** Cells the targets' column takes. */
  groupCells?: number;
  width: number;
  colors: Palette;
}): ReactNode {
  const marker = `${cursor ? GLYPHS.cursor : ' '} ${marked ? GLYPHS.mark : ' '}`.padEnd(ROW_MARKER);
  // Cut in terminal cells, on a cell boundary: the name to its column, the
  // target to its own, then the note in what the columns leave.
  const nameWidth = Math.min(nameCells ?? width, width - ROW_MARKER);
  const nameText = clipToWidth(name, nameWidth);
  const groupText =
    group === undefined
      ? ''
      : clipToWidth(
          `${spaces(nameWidth - visualWidth(nameText) + NOTE_GAP)}${group.padEnd(groupCells)}`,
          width - ROW_MARKER - visualWidth(nameText),
        );
  const used = ROW_MARKER + visualWidth(nameText) + visualWidth(groupText);
  const noteText =
    note === ''
      ? ''
      : clipToWidth(
          `${spaces(group === undefined ? nameWidth - visualWidth(nameText) + NOTE_GAP : NOTE_GAP)}${note}`,
          width - used,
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
      <span fg={colors.muted}>{groupText}</span>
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
  const found = overlay === undefined ? [] : hits(overlay);
  // With several targets, a target with nothing to list says so on a line under the results.
  const several = (overlay?.targets.length ?? 0) > 1;
  const lines = several && overlay !== undefined ? targetLines(overlay) : [];
  // The head takes its rows, the targets' lines theirs, and the results
  // scroll to keep the cursor in view in what is left.
  const shown = Math.max(1, overlayListRows(rows) - lines.length);
  const cursor = overlay?.step === 'results' ? overlay.cursor : 0;
  const first = useWindow(cursor, shown, found.length);
  if (overlay === undefined) return null;
  const indent = spaces(ROW_MARKER);

  const typing = overlay.step === 'query';
  const query = typing ? input.value : overlay.query;
  const head = (
    <text wrapMode="none">
      <span>{indent}</span>
      <Pill
        text={`SEARCH ${searchTitle(overlay.targets)}`}
        roundPills={roundPills}
        colors={colors}
      />
      <span fg={colors.text}>{` ${query}`}</span>
      {typing ? <span attributes={TextAttributes.INVERSE}> </span> : null}
    </text>
  );
  if (overlay.step === 'query') return head;

  const [only] = overlay.outcomes;
  if (!several) {
    if (only === undefined) {
      return (
        <>
          {head}
          <text wrapMode="none" fg={colors.muted}>
            {`${indent}${spinner} Searching ${overlay.targets[0]?.label ?? ''} for "${query}"${GLYPHS.ellipsis}`}
          </text>
        </>
      );
    }
    if (only.kind === 'failed' || found.length === 0) {
      return (
        <>
          {head}
          <Blank
            state={only.kind === 'failed' ? searchFailed(only.reason) : NO_RESULTS}
            rows={overlayListRows(rows)}
            width={width}
            colors={colors}
          />
        </>
      );
    }
  } else if (found.length === 0 && lines.every((l) => l.kind === 'none')) {
    return (
      <>
        {head}
        <Blank state={NO_RESULTS} rows={overlayListRows(rows)} width={width} colors={colors} />
      </>
    );
  }

  const nameCells = resultNameCells(
    found.map((h) => h.result.name),
    width,
  );
  const labels = overlay.targets.map((t) => t.label);
  const groupCells = Math.max(0, ...labels.map(visualWidth));
  const already = new Map(overlay.targets.map((t) => [t.label, trackedUnder(tracked, t)]));
  return (
    <>
      {head}
      {found.slice(first, first + shown).map((hit, i) => {
        const isTracked = already.get(hit.target.label)?.has(hit.result.name) === true;
        return (
          <ListRow
            key={hitKey(hit)}
            cursor={first + i === overlay.cursor}
            marked={marks.marked.has(hitKey(hit))}
            name={hit.result.name}
            note={isTracked ? 'Tracked' : (hit.result.description ?? '')}
            noteRole={isTracked ? 'good' : 'muted'}
            nameCells={nameCells}
            {...(several ? { group: hit.target.label, groupCells } : {})}
            width={width}
            colors={colors}
          />
        );
      })}
      {lines.map((line) => {
        const text =
          line.kind === 'searching'
            ? `${spinner} Searching${GLYPHS.ellipsis}`
            : line.kind === 'failed'
              ? line.reason
              : 'No results';
        return (
          <text key={`${line.target.label} line`} wrapMode="none">
            <span fg={colors.muted}>
              {clipToWidth(
                `${indent}${line.target.label.padEnd(groupCells)}${spaces(NOTE_GAP)}`,
                width,
              )}
            </span>
            <span fg={line.kind === 'failed' ? colors.bad : colors.muted}>
              {clipToWidth(text, Math.max(0, width - ROW_MARKER - groupCells - NOTE_GAP))}
            </span>
          </text>
        );
      })}
    </>
  );
}
