/**
 * PROTOTYPE (prototype/plugin-controls, owner 2026-12-07): folder tabs drawn
 * in box-drawing characters that open into the package card below them, and
 * a breadcrumb top bar, "macup › 9 PLUGINS › BREW". Not for main.
 *
 * @module
 */

import { type ColorInput, type MouseEvent, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import { borderColor } from './card';
import { tabKey } from './keymap';
import { CONTROL_GAP } from './layout';
import { AltCap, type Palette, brightFill } from './pill';
import type { TabMark } from './rows';
import { HeaderButton, markText } from './tab-bar';
import type { Tab } from './tabs';

/** Rows the folder tabs take: their tops and their labels. The card's top edge is the third. */
export const FOLDER_ROWS = 3;

const pad = (n: number) => ' '.repeat(Math.max(0, n));
/** Cells from the card's left corner to the first tab. */
const LEAD = 2;

/** One tab's label text, its mark, and its cells inside its sides. */
function tabFace(tab: Tab, mark: TabMark | undefined, cap: string | undefined) {
  const label = tab.label.toUpperCase();
  const m = markText(mark);
  const capCells = cap === undefined ? 0 : visualWidth(cap) + 3;
  const inner =
    1 + capCells + visualWidth(label) + (m === undefined ? 0 : 1 + visualWidth(m[0])) + 1;
  return { label, m, inner };
}

/**
 * The folder tabs over the package card: a row of tab tops, a row of labels
 * between the tabs' sides, then the card's top edge, which opens under the
 * selected tab. Tabs that do not fit are counted at the ends.
 */
export function FolderTabs({
  tabs,
  marks,
  selected,
  width,
  focused,
  alt,
  colors,
  onOpen,
}: {
  tabs: readonly Tab[];
  marks: readonly (TabMark | undefined)[];
  selected: number;
  width: number;
  focused: boolean;
  alt: boolean;
  colors: Palette;
  onOpen: (index: number) => void;
}): ReactNode {
  const faces = tabs.map((t, i) => tabFace(t, marks[i], alt ? tabKey(i) : undefined));
  const cells = faces.map((f) => f.inner + 2);
  // Room for tabs: the edge's corners, the lead, and a count at each end.
  const room = width - 2 - LEAD - 6;
  let start = 0;
  let end = 0;
  const fits = (a: number, b: number) => cells.slice(a, b).reduce((n, c) => n + c, 0) <= room;
  while (end < tabs.length && fits(start, end + 1)) end++;
  while (selected >= end && end < tabs.length) {
    end++;
    while (!fits(start, end)) start++;
  }
  const edge = borderColor(focused, colors);
  const tabLine = (i: number) => (i === selected ? edge : colors.muted);
  const before = start > 0 ? `${GLYPHS.overflowLeft}${start} ` : '';
  const after = end < tabs.length ? ` ${tabs.length - end}${GLYPHS.overflowRight}` : '';
  const lead = pad(LEAD + 1);

  const tops: ReactNode[] = [];
  const faceRow: ReactNode[] = [];
  const edgeRow: ReactNode[] = [];
  let used = 1 + LEAD;
  for (let i = start; i < end; i++) {
    const f = faces[i] as ReturnType<typeof tabFace>;
    const w = cells[i] as number;
    const open = i === selected;
    const line = tabLine(i);
    tops.push(<span key={`t${i}`} fg={line}>{`╭${'─'.repeat(f.inner)}╮`}</span>);
    faceRow.push(
      <text key={`f${i}`} wrapMode="none" onMouseDown={() => onOpen(i)}>
        <span fg={line}>│ </span>
        {alt ? <AltCap cap={tabKey(i)} gap colors={colors} /> : null}
        <span
          fg={open ? colors.accent : colors.muted}
          {...(open ? { attributes: TextAttributes.BOLD } : {})}
        >
          {f.label}
        </span>
        {f.m === undefined ? null : <span fg={colors[f.m[1]]}>{` ${f.m[0]}`}</span>}
        <span fg={line}> │</span>
      </text>,
    );
    edgeRow.push(
      <span key={`e${i}`} fg={edge}>
        {open ? `╯${pad(f.inner)}╰` : `┴${'─'.repeat(f.inner)}┴`}
      </span>,
    );
    used += w;
  }
  const rest = Math.max(0, width - used - 1);
  return (
    <box flexDirection="column" height={FOLDER_ROWS} flexShrink={0}>
      <text wrapMode="none">
        <span>{lead}</span>
        {tops}
      </text>
      <box flexDirection="row" height={1}>
        <text wrapMode="none" fg={colors.muted} onMouseDown={() => start > 0 && onOpen(start - 1)}>
          {before === '' ? lead : `${pad(LEAD + 1 - visualWidth(before))}${before}`}
        </text>
        {faceRow}
        <text
          wrapMode="none"
          fg={colors.muted}
          onMouseDown={() => end < tabs.length && onOpen(end)}
        >
          {after}
        </text>
      </box>
      <text wrapMode="none">
        <span fg={edge}>{`╭${'─'.repeat(LEAD)}`}</span>
        {edgeRow}
        <span fg={edge}>{`${'─'.repeat(rest)}╮`}</span>
      </text>
    </box>
  );
}

/** A powerline chain of pills, each pointing into the next. */
export function Breadcrumb({
  parts,
  roundPills,
  colors,
}: {
  parts: readonly { text: string; fill: ColorInput | undefined }[];
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  return (
    <text wrapMode="none">
      {parts.map((p, i) => {
        const next = parts[i + 1]?.fill;
        return [
          <span key={`b${i}`} {...brightFill(colors, p.fill)}>{` ${p.text} `}</span>,
          roundPills && p.fill !== undefined ? (
            <span key={`a${i}`} fg={p.fill} {...(next === undefined ? {} : { bg: next })}>
              {GLYPHS.pillPoint}
            </span>
          ) : (
            <span key={`a${i}`}> </span>
          ),
        ];
      })}
    </text>
  );
}

/** The top bar: the breadcrumb on the left, the window buttons on the right. */
export function CrumbBar({
  parts,
  buttons,
  alt,
  roundPills,
  colors,
}: {
  parts: readonly { text: string; fill: ColorInput | undefined }[];
  buttons: readonly { label: string; cap: string; onPress: (event: MouseEvent) => void }[];
  alt: boolean;
  roundPills: boolean;
  colors: Palette;
}): ReactNode {
  return (
    <box flexDirection="row" height={1} flexShrink={0}>
      <Breadcrumb parts={parts} roundPills={roundPills} colors={colors} />
      <box flexGrow={1} />
      {buttons.map((b) => (
        <box key={b.label} flexDirection="row" flexShrink={0}>
          <text>{pad(CONTROL_GAP)}</text>
          <HeaderButton
            label={b.label}
            cap={alt && b.cap !== b.label ? b.cap : undefined}
            live
            colors={colors}
            onPress={(event) => b.onPress(event)}
          />
        </box>
      ))}
    </box>
  );
}
