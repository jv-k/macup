/**
 * A card (#445, ADR 0064): a box with a rounded border and a title in its
 * top edge. The package card, the Selected card and the output drawer are
 * each one, and they are the screen's only borders. The focused card draws
 * its border in the accent colour, the others in the muted one.
 *
 * A card that scrolls draws its scroll track on its right border, along the
 * rows of its list, with a thumb whose size and place show the part in view
 * (`scrollbar.ts`). A card whose list fits draws a plain side. The wheel over
 * a card scrolls it, and a drag on the thumb moves the view.
 *
 * @module
 */

import type { ColorInput, MouseEvent } from '@opentui/core';
import { type ReactNode, useRef } from 'react';
import { GLYPHS } from '../ui/theme';
import {
  CARD_BORDER,
  CARD_BORDER_ROWS,
  CARD_PADDING,
  DIVIDER_ROWS,
  TITLE_GAP,
  WHEEL_ROWS,
  spaces,
} from './layout';
import type { Palette } from './pill';
import { type Thumb, thumb, topForDrag } from './scrollbar';

/** What a card's list holds and shows, for its scroll track. */
export interface Track {
  /** Rows in the list. */
  readonly length: number;
  /** Rows of the list in view. */
  readonly size: number;
  /** The first row in view. */
  readonly first: number;
  /** Rows inside the border above the list, such as a header and column heads. */
  readonly offset: number;
}

/** What a card does with the mouse: the wheel, and a drag on its thumb. */
export interface CardMouse {
  /** The wheel turned over the card, `rows` down when positive. */
  readonly wheel?: (rows: number) => void;
  /** The thumb pressed with the view at `from` was dragged `cells` cells, down when positive. */
  readonly drag?: (from: number, cells: number) => void;
}

/**
 * The track and the mouse of a card whose list moves through `viewTo`, which
 * takes the first row to show: the wheel moves it {@link WHEEL_ROWS} rows a
 * notch, and a drag on the thumb moves it as far as the thumb went. The
 * package card, the bundles card and the output drawer share it (#543).
 */
export const scrollable = (
  track: Track,
  viewTo: (top: number) => void,
): { track: Track; mouse: CardMouse } => ({
  track,
  mouse: {
    wheel: (notches) => viewTo(track.first + notches * WHEEL_ROWS),
    drag: (from, cells) => viewTo(topForDrag(track.length, track.size, from, cells)),
  },
});

/** One cell of the right side: a corner, a divider's join, the plain side, the track, or the thumb. */
function sideCell(
  row: number,
  rows: number,
  divider: number | readonly number[] | undefined,
  track: Track | undefined,
  at: Thumb | undefined,
  top = CARD_BORDER,
) {
  if (row === 0 && top > 0) return { glyph: GLYPHS.cornerTopRight, part: 'side' as const };
  if (row === rows - 1) return { glyph: GLYPHS.cornerBottomRight, part: 'side' as const };
  const dividers = divider === undefined ? [] : typeof divider === 'number' ? [divider] : divider;
  if (dividers.some((d) => row === top + d)) {
    return { glyph: GLYPHS.joinRight, part: 'side' as const };
  }
  if (track === undefined || at === undefined) return { glyph: GLYPHS.side, part: 'side' as const };
  const cell = row - top - track.offset;
  if (cell < 0 || cell >= track.size) return { glyph: GLYPHS.side, part: 'side' as const };
  return cell >= at.start && cell < at.start + at.cells
    ? { glyph: GLYPHS.thumb, part: 'thumb' as const }
    : { glyph: GLYPHS.side, part: 'track' as const };
}

/** The card's right side, drawn cell by cell so the scroll track can sit in it. */
function Side({
  rows,
  border,
  divider,
  track,
  mouse,
  colors,
  top = CARD_BORDER,
}: {
  /** PROTOTYPE: rows of top border, 0 under the folder tabs. */
  top?: number;
  rows: number;
  border: ColorInput | undefined;
  divider: number | readonly number[] | undefined;
  track: Track | undefined;
  mouse: CardMouse | undefined;
  colors: Palette;
}): ReactNode {
  const at = track === undefined ? undefined : thumb(track.length, track.size, track.first);
  // Where a drag on the thumb started: the row pressed and the view then.
  const pressed = useRef<{ y: number; from: number } | undefined>(undefined);
  const drag = mouse?.drag;
  const cells = Array.from({ length: rows }, (_, row) =>
    sideCell(row, rows, divider, track, at, top),
  );
  return (
    <box flexDirection="column" width={1} flexShrink={0}>
      {cells.map(({ glyph, part }, row) => (
        <text
          // The side never reorders, so its row is its key.
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed column of cells
          key={row}
          fg={part === 'thumb' ? colors.text : part === 'track' ? colors.muted : border}
          // Every cell takes the drag, because the thumb moves away from the
          // cell that was pressed while it is dragged. Only a press on the
          // thumb starts one.
          {...(drag !== undefined && track !== undefined
            ? {
                onMouseDown: (event: MouseEvent) => {
                  pressed.current =
                    part === 'thumb' ? { y: event.y, from: track.first } : undefined;
                },
                onMouseDrag: (event: MouseEvent) => {
                  const start = pressed.current;
                  if (start !== undefined) drag(start.from, event.y - start.y);
                },
                onMouseDragEnd: () => {
                  pressed.current = undefined;
                },
              }
            : {})}
        >
          {glyph}
        </text>
      ))}
    </box>
  );
}

/** A card's border colour: the accent when it is focused, the muted colour when not. */
export const borderColor = (focused: boolean, colors: Palette): ColorInput | undefined =>
  focused ? colors.accent : colors.muted;

/**
 * A rule across a card `width` cells wide inside its padding (#560), in the
 * border's colour: it runs over the padding to the left border and joins it
 * with ├. It takes one of the card's rows, which the card names as its
 * `divider` so its right side joins the rule with ┤. Only
 * {@link SelectedCard} draws one, placing both.
 */
function Divider({
  width,
  focused,
  colors,
}: {
  width: number;
  /** Whether the card is focused, as the card was told, so the rule takes its border's colour. */
  focused: boolean;
  colors: Palette;
}): ReactNode {
  const padding = CARD_PADDING;
  return (
    <text
      wrapMode="none"
      fg={borderColor(focused, colors)}
      flexShrink={0}
      marginLeft={-(CARD_BORDER + padding)}
      marginRight={-padding}
    >
      {`${GLYPHS.joinLeft}${GLYPHS.rule.repeat(width + 2 * padding)}`}
    </text>
  );
}

/**
 * A card `rows` rows tall inside its border, `gap` blank rows below what is
 * above it. Its `title` sits in the top edge. `focused` draws the border in
 * the accent colour. `divider` names the row inside the border a
 * {@link Divider} takes, which the right side joins.
 */
export function Card({
  title,
  titleColor,
  focused,
  rows,
  gap = 0,
  padding = CARD_PADDING,
  divider,
  track,
  mouse,
  onMouseDown,
  colors,
  children,
  openTop = false,
  bottomTitle,
  bottomAlign = 'right',
}: {
  bottomAlign?: 'left' | 'center' | 'right';
  /** PROTOTYPE: text in the bottom edge, at its right end. */
  bottomTitle?: string | undefined;
  /** PROTOTYPE: no top border, for a card the folder tabs sit on. */
  openTop?: boolean;
  title?: string | undefined;
  titleColor?: ColorInput | undefined;
  focused: boolean;
  rows: number;
  gap?: number;
  /** Cells between the border and what the card holds, each side: a floating window's is wider. */
  padding?: number;
  /** The row inside the border a {@link Divider} takes, from 0. */
  divider?: number | readonly number[] | undefined;
  track?: Track | undefined;
  mouse?: CardMouse | undefined;
  /** A press anywhere on the card. */
  onMouseDown?: ((event: MouseEvent) => void) | undefined;
  colors: Palette;
  children: ReactNode;
}): ReactNode {
  const border = borderColor(focused, colors);
  const wheel = mouse?.wheel;
  return (
    <box
      flexDirection="row"
      height={rows + CARD_BORDER_ROWS - (openTop ? CARD_BORDER : 0)}
      marginTop={gap}
      flexShrink={0}
      {...(onMouseDown === undefined ? {} : { onMouseDown })}
      {...(wheel === undefined
        ? {}
        : {
            onMouseScroll: (event: MouseEvent) => {
              const direction = event.scroll?.direction;
              if (direction === 'down') wheel(1);
              else if (direction === 'up') wheel(-1);
            },
          })}
    >
      <box
        flexGrow={1}
        flexDirection="column"
        border={openTop ? ['left', 'bottom'] : ['top', 'left', 'bottom']}
        borderStyle="rounded"
        borderColor={border}
        paddingLeft={padding}
        paddingRight={padding}
        {...(bottomTitle === undefined
          ? {}
          : {
              bottomTitle,
              bottomTitleAlignment: bottomAlign,
            })}
        {...(title === undefined
          ? {}
          : {
              title: `${spaces(TITLE_GAP)}${title}${spaces(TITLE_GAP)}`,
              titleAlignment: 'left' as const,
              titleColor: titleColor ?? (focused ? colors.accent : colors.muted),
            })}
      >
        {children}
      </box>
      <Side
        top={openTop ? 0 : CARD_BORDER}
        rows={rows + CARD_BORDER_ROWS - (openTop ? CARD_BORDER : 0)}
        border={border}
        divider={divider}
        track={track}
        mouse={mouse}
        colors={colors}
      />
    </box>
  );
}

/** What the Selected card holds: its one top row, and the rows under its rule. */
export interface SelectedRows {
  /** The one row above the rule. A taller head is cut to that row, so the joins stay level. */
  head: ReactNode;
  /** The rows under the rule. */
  rest: ReactNode;
}

/** Rows above the Selected card's rule: its head's one row. */
const HEAD_ROWS = 1;

/** PROTOTYPE: the Selected card's footer row. */
const FOOTER_ROWS = 1;

/**
 * The Selected card: `lines` rows `width` cells wide inside its border, with
 * a rule between its `head` and the `rest` (#560). It places the rule and
 * names the row it takes, so the rule's ├ and the side's ┤ cannot drift
 * apart (#586).
 */
export function SelectedCard({
  lines,
  width,
  gap,
  colors,
  head,
  rest,
  footer,
}: SelectedRows & {
  /** PROTOTYPE: one more row under a second rule, for the Update buttons. */
  footer?: ReactNode;
  /** Rows the head and the rest take, past the rule. */
  lines: number;
  width: number;
  gap: number;
  colors: Palette;
}): ReactNode {
  return (
    <Card
      title="Selected"
      focused={false}
      rows={lines + DIVIDER_ROWS + (footer === undefined ? 0 : DIVIDER_ROWS + FOOTER_ROWS)}
      divider={footer === undefined ? HEAD_ROWS : [HEAD_ROWS, DIVIDER_ROWS + lines]}
      gap={gap}
      colors={colors}
    >
      <box height={HEAD_ROWS} flexShrink={0} overflow="hidden">
        {head}
      </box>
      <Divider width={width} focused={false} colors={colors} />
      {rest}
      {footer === undefined ? null : (
        <>
          <Divider width={width} focused={false} colors={colors} />
          <box flexDirection="row" height={FOOTER_ROWS} flexShrink={0}>
            {footer}
          </box>
        </>
      )}
    </Card>
  );
}
