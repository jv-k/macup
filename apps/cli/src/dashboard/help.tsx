/**
 * The dashboard's hint line (#327, #331), under the activity line. Which
 * keys it shows comes from the key map (`keymap.ts`, ADR 0091), and this
 * module only draws them. The hint line drops hints in a fixed order as the
 * width falls (the rule is `fitHints` in `ui/hints.ts`), so `? Help` and
 * `q Quit` show at every width. While a window is open it shows that
 * window's keys (#446). The Help window lists every key (`window-lines.ts`).
 *
 * Each key is drawn as a key cap: the key on the cap background, or in bold
 * between thin brackets under a theme with no cap background, such as `mono`.
 *
 * @module
 */

import { type MouseEvent, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { type KeyHint, capText, fitHints } from '../ui/hints';
import { CAP_GAP, HINT_GAP, HINT_ROWS, spaces } from './layout';
import type { Palette } from './pill';

/** Whether the theme gives key caps a background. Without one, as under `mono`, caps take brackets. */
const capBackground = (colors: Palette): boolean => colors.cap !== undefined;

/** A key's cap: on the cap background, or between brackets where the theme has none. */
function Cap({ name, colors }: { name: string; colors: Palette }): ReactNode {
  return (
    <span fg={colors.text} bg={colors.cap} attributes={TextAttributes.BOLD}>
      {capText(name, capBackground(colors))}
    </span>
  );
}

/** One hint: its cap, then its action in the muted role. */
function Hint({ hint, colors }: { hint: KeyHint; colors: Palette }): ReactNode {
  return (
    <>
      <Cap name={hint.key} colors={colors} />
      <span fg={colors.muted}>{`${spaces(CAP_GAP)}${hint.action}`}</span>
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
 * The hint line, `width` cells wide: the hints that fit, then the ones that
 * never drop at its right end. A click on a hint calls `onPress` with its cap.
 */
export function HintLine({
  hints,
  width,
  colors,
  onPress,
}: {
  hints: readonly KeyHint[];
  width: number;
  colors: Palette;
  onPress?: (cap: string) => void;
}): ReactNode {
  const { start, fill, end } = fitHints(hints, width, capBackground(colors));
  return (
    <box flexDirection="row" height={HINT_ROWS} flexShrink={0}>
      {hintRun(start, colors, onPress)}
      <text>{spaces(fill)}</text>
      {hintRun(end, colors, onPress)}
    </box>
  );
}
