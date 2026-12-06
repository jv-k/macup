/**
 * The dashboard's hint line (#327, #331), the bottom bar under the activity
 * line. Which keys it shows comes from the key map (`keymap.ts`, ADR 0091),
 * and this module only draws them. The hint line drops hints in a fixed order
 * as the width falls (the rule is `fitHints` in `ui/hints.ts`), so `alt+? Help`
 * and `alt+q Quit` show at every width. While a window is open it shows that
 * window's keys (#446). The Help window lists every key (`window-lines.ts`).
 *
 * The bar opens with a SHORTCUTS pill, pointed as the top bar's PLUGINS pill
 * is and in its muted fill (#533), and the pill gives way where it would
 * crowd out the hints that never drop (#543). The hints are quiet: each key in bold in the
 * muted colour with no cap fill, and its action dimmer still (#445, round 8).
 * The card borders it sits under are the muted colour, so there is no colour
 * between them to take, and the action takes the muted colour dimmed.
 *
 * @module
 */

import { type MouseEvent, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { type KeyHint, fitHints, fixedCells } from '../ui/hints';
import { CAP_GAP, HINT_GAP, HINT_ROWS, spaces } from './layout';
import { type Palette, PointedPill } from './pill';
import { pointedPillCells } from './size';

/** The pill that opens the bar. */
const SHORTCUTS = 'SHORTCUTS';

/** One hint: its key in muted bold, then its action dimmed. */
function Hint({ hint, colors }: { hint: KeyHint; colors: Palette }): ReactNode {
  return (
    <>
      <span fg={colors.muted} attributes={TextAttributes.BOLD}>
        {hint.key}
      </span>
      <span fg={colors.muted} attributes={TextAttributes.DIM}>
        {`${spaces(CAP_GAP)}${hint.action}`}
      </span>
    </>
  );
}

/**
 * A run of the hint line's hints, {@link HINT_GAP} cells apart. Each hint is
 * its own text, so a click on it can send its key (#445).
 */
const hintRun = (
  hints: readonly KeyHint[],
  colors: Palette,
  onPress: ((cap: string) => void) | undefined,
): ReactNode[] =>
  hints.map((hint, i) => (
    <text
      key={hint.key}
      wrapMode="none"
      {...(onPress === undefined
        ? {}
        : {
            // The hint's key is the whole of the click, so nothing under it takes it too.
            onMouseDown: (event: MouseEvent) => {
              event.stopPropagation();
              onPress(hint.key);
            },
          })}
    >
      {i > 0 ? spaces(HINT_GAP) : ''}
      <Hint hint={hint} colors={colors} />
    </text>
  ));

/**
 * The hint line, `width` cells wide: the SHORTCUTS pill where the hints that
 * never drop still fit beside it, the hints that fit, then the ones that
 * never drop at its right end. A click on a hint calls `onPress` with its cap.
 * The keys carry no cap fill, so they take no brackets either.
 */
export function HintLine({
  hints,
  width,
  roundPills,
  colors,
  onPress,
}: {
  hints: readonly KeyHint[];
  width: number;
  /** Whether the pill ends in the Powerline arrow, or square where the terminal draws no caps. */
  roundPills: boolean;
  colors: Palette;
  onPress?: (cap: string) => void;
}): ReactNode {
  const lead = pointedPillCells(SHORTCUTS) + HINT_GAP;
  const pill = fixedCells(hints, true) <= width - lead;
  const { start, fill, end } = fitHints(hints, pill ? width - lead : width, true);
  return (
    <box flexDirection="row" height={HINT_ROWS} flexShrink={0}>
      {pill ? (
        <text wrapMode="none">
          <PointedPill
            text={SHORTCUTS}
            fill={colors.muted}
            roundPills={roundPills}
            colors={colors}
          />
          <span>{spaces(HINT_GAP)}</span>
        </text>
      ) : null}
      {hintRun(start, colors, onPress)}
      <text>{spaces(fill)}</text>
      {hintRun(end, colors, onPress)}
    </box>
  );
}
