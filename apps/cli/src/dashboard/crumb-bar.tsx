/**
 * The top bar (layout H, ADR 0100): a breadcrumb on the left, `MACUP › 9
 * PLUGINS`, or `MACUP › 4 BUNDLES` on the BUNDLES tab, and the buttons on
 * the right. The open folder tab names the plugin (ADR 0110).
 *
 * The breadcrumb is a chain of pills, each in bold dark letters on its
 * fill. Where the theme's pills are round (`roundPills`), each ends in the
 * Powerline arrow, drawn on the next pill's fill so it points into it.
 * Elsewhere a blank cell parts them. The breadcrumb never uses the Apple
 * logo glyph, because only an Apple font draws it.
 *
 * The buttons take the room the breadcrumb leaves. They show their words
 * where all fit, else their key caps, else the caps that fit, dropped in
 * reverse `keep` order, so no button runs off the screen
 * (`buttonsFit` in `size.ts`). While Alt is held, each word shows its key
 * cap before it.
 *
 * @module
 */

import type { ColorInput, MouseEvent } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { CONTROL_GAP, PILL_CAP, PILL_PADDING, TAB_BAR_ROWS, spaces } from './layout';
import { type Palette, brightFill } from './pill';
import { type BarForm, buttonsFit } from './size';
import { HeaderButton } from './tab-bar';

/** One pill of the breadcrumb: its words and its fill. */
export interface Crumb {
  readonly text: string;
  readonly fill: ColorInput | undefined;
}

/** A button in the top bar: its word, its key cap, and its press. */
export interface CrumbButton extends BarForm {
  /** The press, with the click, which it may keep from the screen behind the bar. */
  readonly onPress: (event: MouseEvent) => void;
  /** Whether it takes a click. One that does not is drawn faint, as Refresh is while a verb or a check runs (#677). */
  readonly live?: boolean;
  /** Whether it calls for a press, as Update macup does (ADR 0098): filled with the warning colour. */
  readonly call?: boolean;
  /** Whether it is switched on, as the Shortcuts toggle is: filled as a selected pill is. */
  readonly on?: boolean;
}

/** Cells the breadcrumb takes: each pill's words, its padding and its end. */
export const crumbCells = (crumbs: readonly Crumb[]): number =>
  crumbs.reduce((sum, c) => sum + visualWidth(c.text) + 2 * PILL_PADDING + PILL_CAP, 0);

/** The breadcrumb: each pill points into the next where the theme's pills are round. */
function Breadcrumb({
  crumbs,
  roundPills,
  colors,
}: {
  crumbs: readonly Crumb[];
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const pad = spaces(PILL_PADDING);
  return (
    <text wrapMode="none" flexShrink={0}>
      {crumbs.map((crumb, i) => {
        const next = crumbs[i + 1]?.fill;
        return (
          // The crumbs never reorder, so a crumb's place is its key.
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed chain of pills
          <span key={i}>
            <span {...brightFill(colors, crumb.fill)}>{`${pad}${crumb.text}${pad}`}</span>
            {roundPills && crumb.fill !== undefined ? (
              <span fg={crumb.fill} {...(next === undefined ? {} : { bg: next })}>
                {GLYPHS.pillPoint}
              </span>
            ) : (
              <span>{spaces(PILL_CAP)}</span>
            )}
          </span>
        );
      })}
    </text>
  );
}

/**
 * The top bar, `width` cells wide: the breadcrumb, then the `buttons` that
 * fit in the cells it leaves, in display order.
 */
export function CrumbBar({
  crumbs,
  buttons,
  keep,
  width,
  alt,
  roundPills,
  colors,
}: {
  crumbs: readonly Crumb[];
  buttons: readonly CrumbButton[];
  /** The buttons' labels in the order a narrow bar keeps them, the one kept longest first. */
  keep: readonly string[];
  width: number;
  /** Whether Alt is held, so each word shows its key cap. */
  alt: boolean;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const { labels, shown } = buttonsFit(buttons, width - crumbCells(crumbs), { alt, keep });
  return (
    <box flexDirection="row" height={TAB_BAR_ROWS} flexShrink={0}>
      <Breadcrumb crumbs={crumbs} roundPills={roundPills} colors={colors} />
      <box flexGrow={1} />
      {labels.map((label, i) => {
        const button = buttons[shown[i] ?? -1];
        // A button that shows only its key needs no cap to show it again.
        const cap = button?.cap;
        return (
          <box key={label} flexDirection="row" flexShrink={0}>
            <text>{spaces(CONTROL_GAP)}</text>
            <HeaderButton
              label={label}
              cap={alt && cap !== label ? cap : undefined}
              live={button?.live !== false}
              call={button?.call === true}
              on={button?.on === true}
              roundPills={roundPills}
              colors={colors}
              onPress={(event) => button?.onPress(event)}
            />
          </box>
        );
      })}
    </box>
  );
}
