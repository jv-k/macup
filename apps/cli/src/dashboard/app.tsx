/**
 * The dashboard's shell (ADR 0064, #260): the rounded frame, the tab bar and
 * the key hints. Tab and Shift-Tab move between tabs, and q or Ctrl-C quits.
 * The table, the detail strip and the activity line join in later slices.
 *
 * Every colour comes from the theme tokens through {@link sgrColor}, and every
 * glyph from `GLYPHS`, so a theme restyles this surface and the command line
 * together.
 *
 * @module
 */

import { type ColorInput, RGBA, TextAttributes } from '@opentui/core';
import { useKeyboard, useTerminalDimensions } from '@opentui/react';
import { type ReactNode, useState } from 'react';
import { GLYPHS, type Role } from '../ui/theme';
import { sgrColor } from './colors';
import { FRAME_WIDTH, fitView, tabWindow } from './size';
import type { Tab } from './tabs';

/** The keys the shell answers to and what each does, for the hint line. */
const KEY_HINTS: readonly (readonly [key: string, action: string])[] = [
  ['tab', 'next'],
  ['shift+tab', 'back'],
  ['q', 'quit'],
];

/** What the shell draws. */
export interface DashboardProps {
  /** The tabs, in bar order. */
  readonly tabs: readonly Tab[];
  /** The theme's colour for each role, as SGR parameters from the theme tokens. */
  readonly colors: Readonly<Record<Role, string>>;
  /** Whether pills get rounded powerline caps (`roundPills()`). */
  readonly roundPills: boolean;
  /** Called on q or Ctrl-C. The caller tears the renderer down. */
  readonly onQuit: () => void;
}

type Palette = Readonly<Record<Role, ColorInput | undefined>>;

function palette(colors: Readonly<Record<Role, string>>): Palette {
  const out: Partial<Record<Role, ColorInput | undefined>> = {};
  for (const [role, params] of Object.entries(colors) as [Role, string][]) {
    const spec = sgrColor(params);
    out[role] =
      spec === undefined
        ? undefined
        : 'rgb' in spec
          ? RGBA.fromInts(...spec.rgb)
          : RGBA.fromIndex(spec.index);
  }
  return out as Palette;
}

/** The text inside a tab: its label in capitals, then its badge. */
const tabText = (tab: Tab, badges: boolean): string =>
  `${tab.label.toUpperCase()}${badges && tab.badge !== undefined ? ` ${tab.badge}` : ''}`;

/** Cells one tab takes: its text with one cell either side, for the pill's caps or padding. */
const tabCells = (tab: Tab, badges: boolean): number => tabText(tab, badges).length + 2;

function TabCell({
  tab,
  selected,
  badges,
  roundPills,
  colors,
}: {
  tab: Tab;
  selected: boolean;
  badges: boolean;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const label = tab.label.toUpperCase();
  const badge = badges && tab.badge !== undefined ? ` ${tab.badge}` : '';
  if (selected) {
    const pill = TextAttributes.INVERSE | TextAttributes.BOLD;
    const body = `${label}${badge}`;
    return roundPills ? (
      <>
        <span fg={colors.selection}>{GLYPHS.pillLeft}</span>
        <span fg={colors.selection} attributes={pill}>
          {body}
        </span>
        <span fg={colors.selection}>{GLYPHS.pillRight}</span>
      </>
    ) : (
      <span fg={colors.selection} attributes={pill}>{` ${body} `}</span>
    );
  }
  return (
    <>
      <span fg={colors.text}>{` ${label}`}</span>
      <span fg={colors.muted}>{`${badge} `}</span>
    </>
  );
}

function TabBar({
  tabs,
  selected,
  width,
  badges,
  roundPills,
  colors,
}: {
  tabs: readonly Tab[];
  selected: number;
  width: number;
  badges: boolean;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  const cells = tabs.map((t) => tabCells(t, badges));
  let [start, end] = tabWindow(cells, selected, width);
  // A clipped bar marks each cut side with an ellipsis and a space.
  if (start > 0 || end < tabs.length) [start, end] = tabWindow(cells, selected, width - 4);
  const parts: ReactNode[] = [];
  if (start > 0) parts.push(<span key="before" fg={colors.muted}>{`${GLYPHS.ellipsis} `}</span>);
  for (let i = start; i < end; i++) {
    const tab = tabs[i] as Tab;
    if (i > start) parts.push(<span key={`gap-${tab.id}`}> </span>);
    parts.push(
      <TabCell
        key={tab.id}
        tab={tab}
        selected={i === selected}
        badges={badges}
        roundPills={roundPills}
        colors={colors}
      />,
    );
  }
  if (end < tabs.length)
    parts.push(<span key="after" fg={colors.muted}>{` ${GLYPHS.ellipsis}`}</span>);
  return <text>{parts}</text>;
}

/** The whole dashboard surface. */
export function Dashboard({ tabs, colors, roundPills, onQuit }: DashboardProps): ReactNode {
  const { width, height } = useTerminalDimensions();
  const [selected, setSelected] = useState(0);
  const fit = fitView(width, height);
  const theme = palette(colors);

  useKeyboard((key) => {
    if (key.name === 'tab') {
      const step = key.shift ? -1 : 1;
      setSelected((i) => (i + step + tabs.length) % tabs.length);
      return;
    }
    if (key.name === 'q' || (key.ctrl && key.name === 'c')) onQuit();
  });

  return (
    <box
      width="100%"
      height="100%"
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={theme.muted}
      paddingLeft={1}
      paddingRight={1}
    >
      <TabBar
        tabs={tabs}
        selected={selected}
        width={width - FRAME_WIDTH}
        badges={fit.badges}
        roundPills={roundPills}
        colors={theme}
      />
      <box flexGrow={1} border={['top']} borderColor={theme.selection} />
      <text wrapMode="none">
        {KEY_HINTS.map(([key, action], i) => (
          <span key={key}>
            <span fg={theme.text} attributes={TextAttributes.BOLD}>
              {key}
            </span>
            <span fg={theme.muted}>{` ${action}${i < KEY_HINTS.length - 1 ? '   ' : ''}`}</span>
          </span>
        ))}
      </text>
    </box>
  );
}
