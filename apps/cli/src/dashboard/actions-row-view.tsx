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
import { ACTION_FILLS, type ActionButton, spinning } from './actions-row';
import { ACTIONS_ROWS, CARD_BORDER, CARD_PADDING, CONTROL_GAP, PILL_CAP, spaces } from './layout';
import { AltCap, type Palette, brightFill } from './pill';
import { altCapCells } from './size';

/**
 * One button `cells` wide, its Alt key cap first while Alt is held, then its
 * label in the middle of its fill, cut to fit. A live button takes its kind's
 * fill, or the faint fill where its kind has none, and a dead one is faint on
 * the faint fill and takes no click. Its ends are round where the theme's
 * pills are round, and square elsewhere.
 */
function ActionButtonView({
  button,
  label,
  live,
  cells,
  alt,
  roundPills,
  colors,
  onPress,
}: {
  button: ActionButton;
  label: string;
  live: boolean;
  cells: number;
  alt: boolean;
  roundPills: boolean;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  const cap = alt ? button.key : undefined;
  const body = Math.max(0, cells - 2 * PILL_CAP - altCapCells(cap));
  const text = clipToWidth(label, body);
  const room = body - visualWidth(text);
  const role = ACTION_FILLS[button.kind];
  const style: { fg?: ColorInput | undefined; bg?: ColorInput | undefined; attributes?: number } =
    !live
      ? { fg: colors.muted, bg: colors.cap }
      : role === undefined
        ? { fg: colors.text, bg: colors.cap }
        : brightFill(colors, colors[role]);
  const end = (glyph: string) =>
    roundPills && style.bg !== undefined ? (
      <span fg={style.bg}>{glyph}</span>
    ) : (
      <span {...style}>{spaces(PILL_CAP)}</span>
    );
  return (
    <text wrapMode="none" flexShrink={0} {...(live ? { onMouseDown: onPress } : {})}>
      <AltCap cap={cap} colors={colors} />
      {end(GLYPHS.pillLeft)}
      <span
        {...style}
      >{`${spaces(Math.floor(room / 2))}${text}${spaces(Math.ceil(room / 2))}`}</span>
      {end(GLYPHS.pillRight)}
    </text>
  );
}

/**
 * The Actions row: `buttons` each `cells` wide, the list's on the left and
 * the rest on the right, `middle` between them. `side` is the width of the
 * docked side card's contents, which the right group takes, or undefined
 * while none docks. A button that `spins` shows the spinner before its label
 * and stays live, and a click on it calls `onPress` as on any live button.
 */
export function ActionsRow({
  buttons,
  cells,
  side,
  middle,
  spinner,
  spins,
  alt,
  roundPills,
  colors,
  onPress,
}: {
  buttons: readonly ActionButton[];
  cells: number;
  side: number | undefined;
  middle: ReactNode;
  spinner: string;
  spins: (button: ActionButton) => boolean;
  alt: boolean;
  roundPills: boolean;
  colors: Palette;
  onPress: (button: ActionButton) => void;
}): ReactNode {
  const draw = (button: ActionButton, i: number) => {
    const turning = spins(button);
    return (
      <box key={button.label} marginLeft={i === 0 ? 0 : CONTROL_GAP} flexShrink={0}>
        <ActionButtonView
          button={button}
          label={turning ? spinning(button.label, spinner) : button.label}
          live={button.live || turning}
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
