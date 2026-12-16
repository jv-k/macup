/**
 * The Actions row drawn (layout H, ADR 0100): its buttons in one row under the
 * cards, in line with the cards' contents, with no card. The buttons that act
 * on the list sit on the left and the rest on the right. While a side card
 * docks, the right group sits under it, as wide as its contents. The middle
 * between the groups holds what the Dashboard gives it: the hint to hold
 * Alt, or on the BUNDLES tab the activity line.
 *
 * Which buttons show, whether each is live, and their one width come from
 * `actions-row.ts`.
 *
 * @module
 */

import type { ColorInput } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { clipToWidth, visualWidth } from '../ui/width';
import { ACTION_FILLS, type ActionButton, working } from './actions-row';
import { ACTIONS_ROWS, CARD_BORDER, CARD_PADDING, CONTROL_GAP, PILL_CAP, spaces } from './layout';
import { AltCap, type Palette, brightFill } from './pill';
import { filledCells } from './run-queue';
import { altCapCells } from './size';

/**
 * `label` in `body` cells: whole where it fits, else with the button's short
 * label in place of its long one, and only then cut with an ellipsis.
 */
function fitLabel(button: ActionButton, label: string, body: number): string {
  if (visualWidth(label) <= body || button.short === undefined) return clipToWidth(label, body);
  return clipToWidth(label.replace(button.label, button.short), body);
}

/**
 * One button `cells` wide, its Alt key cap first while Alt is held, then its
 * label in the middle of its fill, its short label where the label does not
 * fit, cut to fit. A live button takes its kind's
 * fill, or the faint fill where its kind has none, and a dead one is faint on
 * the faint fill and takes no click. Its ends are round where the theme's
 * pills are round, and square elsewhere.
 *
 * With `progress`, the button is a progress bar: the part of it, from the
 * left, that the run has done takes the kind's fill, and the rest the faint
 * fill. Its label stays one piece across the two.
 */
function ActionButtonView({
  button,
  label,
  live,
  progress,
  cells,
  alt,
  roundPills,
  colors,
  onPress,
}: {
  button: ActionButton;
  label: string;
  live: boolean;
  progress?: number | undefined;
  cells: number;
  alt: boolean;
  roundPills: boolean;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  const cap = alt ? button.key : undefined;
  const body = Math.max(0, cells - 2 * PILL_CAP - altCapCells(cap));
  const text = fitLabel(button, label, body);
  const room = body - visualWidth(text);
  const role = ACTION_FILLS[button.kind];
  const style: { fg?: ColorInput | undefined; bg?: ColorInput | undefined; attributes?: number } =
    !live
      ? { fg: colors.muted, bg: colors.cap }
      : role === undefined
        ? { fg: colors.text, bg: colors.cap }
        : brightFill(colors, colors[role]);
  const todo = { fg: colors.text, bg: colors.cap };
  const end = (glyph: string, at: typeof style) =>
    roundPills && at.bg !== undefined ? (
      <span fg={at.bg}>{glyph}</span>
    ) : (
      <span {...at}>{spaces(PILL_CAP)}</span>
    );
  const face = `${spaces(Math.floor(room / 2))}${text}${spaces(Math.ceil(room / 2))}`;
  if (progress !== undefined) {
    // The ends count as cells of the bar, so a whole run fills both.
    const filled = filledCells(progress, body + 2 * PILL_CAP);
    const chars = [...face];
    const split = Math.max(0, Math.min(chars.length, filled - PILL_CAP));
    return (
      <text wrapMode="none" flexShrink={0} onMouseDown={onPress}>
        <AltCap cap={cap} colors={colors} />
        {end(GLYPHS.pillLeft, filled > 0 ? style : todo)}
        <span {...style}>{chars.slice(0, split).join('')}</span>
        <span {...todo}>{chars.slice(split).join('')}</span>
        {end(GLYPHS.pillRight, filled >= body + 2 * PILL_CAP ? style : todo)}
      </text>
    );
  }
  return (
    <text wrapMode="none" flexShrink={0} {...(live ? { onMouseDown: onPress } : {})}>
      <AltCap cap={cap} colors={colors} />
      {end(GLYPHS.pillLeft, style)}
      <span {...style}>{face}</span>
      {end(GLYPHS.pillRight, style)}
    </text>
  );
}

/**
 * The Actions row: `buttons` each `cells` wide, the list's on the left and
 * the rest on the right, `middle` between them. `side` is the width of the
 * docked side card's contents, which the right group takes, or undefined
 * while none docks. A button that {@link showsRun} ends its label in an
 * ellipsis, fills as a bar `progress` along, and stays live: a click on it
 * calls `onPress` as on any live button.
 */
export function ActionsRow({
  buttons,
  cells,
  side,
  middle,
  progress,
  showsRun,
  alt,
  roundPills,
  colors,
  onPress,
}: {
  buttons: readonly ActionButton[];
  cells: number;
  side: number | undefined;
  middle: ReactNode;
  /** How far the run has got, from 0 to 1, or undefined before its first step. */
  progress: number | undefined;
  showsRun: (button: ActionButton) => boolean;
  alt: boolean;
  roundPills: boolean;
  colors: Palette;
  onPress: (button: ActionButton) => void;
}): ReactNode {
  const draw = (button: ActionButton, i: number) => {
    const shows = showsRun(button);
    return (
      <box key={button.label} marginLeft={i === 0 ? 0 : CONTROL_GAP} flexShrink={0}>
        <ActionButtonView
          button={button}
          label={shows ? working(button.label) : button.label}
          live={button.live || shows}
          progress={shows ? (progress ?? 0) : undefined}
          cells={cells}
          alt={alt}
          roundPills={roundPills}
          colors={colors}
          onPress={() => onPress(button)}
        />
      </box>
    );
  };
  const rest = buttons.filter((b) => !b.list).map(draw);
  return (
    <box
      flexDirection="row"
      height={ACTIONS_ROWS}
      flexShrink={0}
      paddingLeft={CARD_BORDER + CARD_PADDING}
      paddingRight={CARD_BORDER + CARD_PADDING}
    >
      {buttons.filter((b) => b.list).map(draw)}
      <box
        flexGrow={1}
        flexShrink={1}
        flexDirection="row"
        justifyContent="center"
        marginLeft={CONTROL_GAP}
        marginRight={CONTROL_GAP}
        overflow="hidden"
      >
        {middle}
      </box>
      {side === undefined ? (
        rest
      ) : (
        <box flexDirection="row" justifyContent="flex-end" width={side} flexShrink={0}>
          {rest}
        </box>
      )}
    </box>
  );
}
