/**
 * The Display card at the top of the package card (layout H, ADR 0100). Its
 * one row holds, from the left, the Tracked and All installed segments, the
 * subtype control where the plugin has subtypes, the filter as a pill
 * `✕ Filter: <text>`, and the marked count as a chip `✕ N selected`. The
 * activity line sits at the right end. On a screen too short for the Actions
 * row, the Update and Update all buttons follow it (layout H).
 *
 * A click on the pill's `✕` clears the filter, and a click on the chip's
 * `✕` clears the marks. A filter longer than its room shows its end, after an
 * ellipsis, so the pill scrolls as the person types. The pill leaves
 * {@link ACTIVITY_ROOM} cells to the activity line, which takes what the row
 * has left and hides where that is too little to say anything.
 *
 * The pill and the chip are on the faint fill, as the segments are, and their
 * ends are round where the theme's pills are round, and square elsewhere.
 *
 * @module
 */

import { type ColorInput, type MouseEvent, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { Card } from './card';
import {
  ACTIVITY_ROOM,
  CARD_FRAME_CELLS,
  CARD_HEADER_ROWS,
  CONTROL_GAP,
  GLYPH_CELLS,
  PILL_CAP,
  spaces,
} from './layout';
import type { Palette } from './pill';
import { fitEnd } from './rows';
import { type Segment, Segments, segmentCells } from './tab-bar';

/** The cross a click on clears the filter or the marks, with a cell of padding each side. */
const CLEAR = ` ${GLYPHS.close} `;

/** The word before the filter's text in its pill. */
const FILTER_WORD = 'Filter: ';

/** The word after the marked count in its chip. */
const MARKED_WORD = ' selected ';

/** Cells of the filter's text the pill keeps at the least: the ellipsis and one character. */
const FILTER_TAIL_MIN = 2;

/** Cells the filter pill takes for `value`, at most `max`: its ends, the cross, the word and the value. */
export const filterPillCells = (value: string, max = Number.POSITIVE_INFINITY): number =>
  Math.min(
    max,
    2 * PILL_CAP + visualWidth(CLEAR) + visualWidth(FILTER_WORD) + visualWidth(value) + 1,
  );

/** Cells the marked chip takes for `count` marked rows: its ends, the cross, the count and the word. */
export const markedChipCells = (count: number): number =>
  2 * PILL_CAP + visualWidth(CLEAR) + String(count).length + visualWidth(MARKED_WORD);

/** One end of a pill on `fill`: a round cap where the theme's pills are round, else a blank cell of the fill. */
function End({
  glyph,
  fill,
  roundPills,
}: {
  glyph: string;
  fill: ColorInput | undefined;
  roundPills: boolean;
}): ReactNode {
  return roundPills && fill !== undefined ? (
    <span fg={fill}>{glyph}</span>
  ) : (
    <span bg={fill}>{spaces(PILL_CAP)}</span>
  );
}

/**
 * A pill on the faint fill whose cross `onClear` answers: the cross, then
 * `body`. Only a click on the cross clears.
 */
function ClearPill({
  roundPills,
  colors,
  onClear,
  children,
}: {
  roundPills: boolean;
  colors: Palette;
  onClear: (event: MouseEvent) => void;
  children: ReactNode;
}): ReactNode {
  const fill = colors.cap;
  return (
    <box flexDirection="row" flexShrink={0}>
      <text wrapMode="none" onMouseDown={onClear}>
        <End glyph={GLYPHS.pillLeft} fill={fill} roundPills={roundPills} />
        <span fg={colors.bad} bg={fill} attributes={TextAttributes.BOLD}>
          {CLEAR}
        </span>
      </text>
      <text wrapMode="none">
        {children}
        <End glyph={GLYPHS.pillRight} fill={fill} roundPills={roundPills} />
      </text>
    </box>
  );
}

/** The filter as a pill, `✕ Filter: <text>`, at most `max` cells. A long filter shows its end. */
export function FilterPill({
  value,
  max,
  roundPills,
  colors,
  onClear,
}: {
  value: string;
  max: number;
  roundPills: boolean;
  colors: Palette;
  onClear: (event: MouseEvent) => void;
}): ReactNode {
  const room = Math.max(FILTER_TAIL_MIN, max - filterPillCells(''));
  return (
    <ClearPill roundPills={roundPills} colors={colors} onClear={onClear}>
      <span fg={colors.muted} bg={colors.cap}>
        {FILTER_WORD}
      </span>
      <span fg={colors.text} bg={colors.cap} attributes={TextAttributes.BOLD}>
        {`${fitEnd(value, room)} `}
      </span>
    </ClearPill>
  );
}

/** The marked count as a chip, `✕ N selected`. */
export function MarkedChip({
  count,
  roundPills,
  colors,
  onClear,
}: {
  count: number;
  roundPills: boolean;
  colors: Palette;
  onClear: (event: MouseEvent) => void;
}): ReactNode {
  return (
    <ClearPill roundPills={roundPills} colors={colors} onClear={onClear}>
      <span fg={colors.text} bg={colors.cap} attributes={TextAttributes.BOLD}>
        {String(count)}
      </span>
      <span fg={colors.muted} bg={colors.cap}>
        {MARKED_WORD}
      </span>
    </ClearPill>
  );
}

/** A segmented control on the Display row: its halves, the one shown, its key cap and its pick. */
export interface DisplayControl {
  readonly segments: readonly Segment[];
  readonly active: number;
  readonly cap: string | undefined;
  readonly onPick: (index: number) => void;
}

/**
 * The Display card `width` cells wide, the package card's inner width. The
 * controls it is not given do not show. `activity` draws the activity line
 * in the cells it is given, and is absent while a window says what the line
 * would. `buttons` are the Update buttons and the cells they take, where the
 * row holds them, and they keep their place at every width. The parts on the left show in their
 * order where each fits whole in the room the buttons leave, so a narrow
 * row cuts no part: a control that does not fit shows only the half it
 * shows the rows of, which a click steps on, and the filter pill keeps
 * down to the ellipsis and a character. While the activity line asks a
 * question or warns, `urgent`, it takes the room of the parts on the left.
 */
export function DisplayCard({
  width,
  sections,
  subtypes,
  filter,
  marked,
  activity,
  urgent,
  buttons,
  roundPills,
  colors,
  onClearFilter,
  onClearMarks,
}: {
  width: number;
  sections: DisplayControl | undefined;
  subtypes: DisplayControl | undefined;
  filter: string;
  marked: number;
  activity: ((cells: number) => ReactNode) | undefined;
  urgent: boolean;
  buttons?: { readonly node: ReactNode; readonly cells: number } | undefined;
  roundPills: boolean;
  colors: Palette;
  onClearFilter: (event: MouseEvent) => void;
  onClearMarks: (event: MouseEvent) => void;
}): ReactNode {
  const chip = marked > 0 ? markedChipCells(marked) : 0;
  // The room the buttons and the gap before them leave.
  let room = width - CARD_FRAME_CELLS - (buttons === undefined ? 0 : buttons.cells + CONTROL_GAP);
  const parts: ReactNode[] = [];
  const fits = (cells: number) => cells + (parts.length > 0 ? CONTROL_GAP : 0) <= room;
  const show = (cells: number, node: ReactNode, key: string) => {
    if (urgent || !fits(cells)) return;
    const gap = parts.length > 0 ? CONTROL_GAP : 0;
    room -= cells + gap;
    parts.push(
      <box key={key} marginLeft={gap} flexShrink={0}>
        {node}
      </box>,
    );
  };
  for (const [i, c] of [sections, subtypes].entries()) {
    if (c === undefined) continue;
    const whole = fits(segmentCells(c.segments, c.cap));
    const shown = c.segments[c.active];
    const segments = whole || shown === undefined ? c.segments : [shown];
    show(
      segmentCells(segments, c.cap),
      <Segments
        segments={segments}
        active={whole ? c.active : 0}
        cap={c.cap}
        roundPills={roundPills}
        colors={colors}
        onPick={whole ? c.onPick : () => c.onPick((c.active + 1) % c.segments.length)}
      />,
      `control-${i}`,
    );
  }
  if (filter !== '') {
    // The pill takes what the row has past the chip, short of the activity line's room.
    const gaps = (parts.length > 0 ? CONTROL_GAP : 0) + (chip > 0 ? CONTROL_GAP : 0);
    const max = Math.max(
      filterPillCells('') + FILTER_TAIL_MIN,
      room - gaps - chip - CONTROL_GAP - ACTIVITY_ROOM,
    );
    show(
      filterPillCells(filter, max),
      <FilterPill
        value={filter}
        max={max}
        roundPills={roundPills}
        colors={colors}
        onClear={onClearFilter}
      />,
      'filter',
    );
  }
  if (chip > 0) {
    show(
      chip,
      <MarkedChip count={marked} roundPills={roundPills} colors={colors} onClear={onClearMarks} />,
      'marked',
    );
  }
  const activityCells = room - (parts.length > 0 ? CONTROL_GAP : 0);
  return (
    <Card title="Display" focused={false} rows={CARD_HEADER_ROWS} colors={colors}>
      <box flexDirection="row" height={CARD_HEADER_ROWS} flexShrink={0}>
        {parts}
        <box flexGrow={1} />
        {activity === undefined || activityCells <= GLYPH_CELLS ? null : (
          <box flexShrink={0} marginRight={buttons === undefined ? 0 : CONTROL_GAP}>
            {activity(activityCells)}
          </box>
        )}
        {buttons?.node}
      </box>
    </Card>
  );
}
