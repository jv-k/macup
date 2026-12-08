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
import { BUNDLES_KEY, INFO_KEY, tabKey } from './keymap';
import { CONTROL_GAP } from './layout';
import { AltCap, type Palette, brightFill } from './pill';
import type { TabMark } from './rows';
import { HeaderButton, markText } from './tab-bar';
import { BUNDLES_TAB, type Tab } from './tabs';

/** Rows the folder tabs take: their tops and their labels. The card's top edge is the third. */
export const FOLDER_ROWS = 3;

const pad = (n: number) => ' '.repeat(Math.max(0, n));
/** Cells from the card's left corner to the first tab. */
const LEAD = 2;

/** One tab's label text, its mark, and its cells inside its sides. */
function tabFace(tab: Tab, mark: TabMark | undefined, cap: string | undefined) {
  // PROTOTYPE H: the BUNDLES tab reads + BUNDLES.
  const label = `${tab.id === BUNDLES_TAB ? '+ ' : ''}${tab.label.toUpperCase()}`;
  const m = markText(mark);
  const capCells = cap === undefined ? 0 : visualWidth(cap) + 3;
  const inner =
    1 + capCells + visualWidth(label) + (m === undefined ? 0 : 1 + visualWidth(m[0])) + 1;
  return { label, m, inner };
}

/**
 * The folder tabs over the package card: a row of tab tops, a row of labels
 * between the tabs' sides, then the card's top edge, which opens under the
 * selected tab. The plugin tabs sit on the left; the BUNDLES tab sits on its
 * own at the right end. Plugin tabs that do not fit are counted at the ends.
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
  onInfo,
  spinner,
}: {
  /** The spinner's frame, drawn as the mark of a tab that is still checking. */
  spinner?: string | undefined;
  /** PROTOTYPE H: where set, an INFO tab after BUNDLES that opens the Info panel. */
  onInfo?: (() => void) | undefined;
  tabs: readonly Tab[];
  marks: readonly (TabMark | undefined)[];
  selected: number;
  width: number;
  focused: boolean;
  alt: boolean;
  colors: Palette;
  onOpen: (index: number) => void;
}): ReactNode {
  // The INFO tab, where there is one, takes the index past the last tab.
  const INFO = tabs.length;
  const keyOf = (i: number): string | undefined =>
    i === INFO ? INFO_KEY : tabs[i]?.id === BUNDLES_TAB ? BUNDLES_KEY : tabKey(i);
  const faces = [
    ...tabs.map((t, i) => tabFace(t, marks[i], alt ? keyOf(i) : undefined)),
    { label: 'INFO', m: undefined, inner: 1 + (alt ? visualWidth(INFO_KEY) + 3 : 0) + 4 + 1 },
  ];
  const cells = faces.map((f) => f.inner + 2);
  const bundles = tabs.findIndex((t) => t.id === BUNDLES_TAB);
  const left = tabs.map((_, i) => i).filter((i) => i !== bundles);
  const group = [...(bundles < 0 ? [] : [bundles]), ...(onInfo === undefined ? [] : [INFO])];
  const right = group.length === 0 ? -1 : 0;
  const rightCells = group.reduce((n, i) => n + (cells[i] as number), 0);
  // Room for the plugin tabs: the edge's corners, the leads, a count at each
  // end, a gap, and the BUNDLES tab.
  const room = width - 2 - 2 * LEAD - 6 - (right < 0 ? 0 : rightCells + 1);
  const sum = (a: number, b: number) =>
    left.slice(a, b).reduce((n, i) => n + (cells[i] as number), 0);
  let start = 0;
  let end = 0;
  while (end < left.length && sum(start, end + 1) <= room) end++;
  const at = left.indexOf(selected);
  while (at >= end && end < left.length) {
    end++;
    while (sum(start, end) > room) start++;
  }
  const shown = left.slice(start, end);
  const edge = borderColor(focused, colors);
  const lineOf = (i: number) => (i === selected ? edge : colors.muted);
  const before = start > 0 ? `${GLYPHS.overflowLeft}${start} ` : '';
  const after = end < left.length ? ` ${left.length - end}${GLYPHS.overflowRight}` : '';
  const head = pad(LEAD + 1);
  const used = 1 + LEAD + sum(start, end);
  const afterCells = visualWidth(after);
  // Cells between the last plugin tab and the BUNDLES tab, on every row.
  const between = Math.max(1, width - used - rightCells - LEAD - 1);

  const top = (i: number) => (
    <span
      key={`t${i}`}
      fg={lineOf(i)}
    >{`╭${'─'.repeat((faces[i] as { inner: number }).inner)}╮`}</span>
  );
  const face = (i: number) => {
    const f = faces[i] as ReturnType<typeof tabFace>;
    const open = i === selected;
    return (
      <text key={`f${i}`} wrapMode="none" onMouseDown={() => (i === INFO ? onInfo?.() : onOpen(i))}>
        <span fg={lineOf(i)}>│ </span>
        {alt ? <AltCap cap={keyOf(i)} gap colors={colors} /> : null}
        <span
          fg={open ? colors.accent : colors.muted}
          {...(open ? { attributes: TextAttributes.BOLD } : {})}
        >
          {f.label}
        </span>
        {f.m === undefined ? null : (
          <span fg={colors[f.m[1]]}>
            {` ${marks[i]?.kind === 'checking' && spinner !== undefined && spinner !== '' ? spinner : f.m[0]}`}
          </span>
        )}
        <span fg={lineOf(i)}> │</span>
      </text>
    );
  };
  const foot = (i: number) => {
    const inner = (faces[i] as { inner: number }).inner;
    return (
      <span key={`e${i}`} fg={edge}>
        {i === selected ? `╯${pad(inner)}╰` : `┴${'─'.repeat(inner)}┴`}
      </span>
    );
  };
  return (
    <box flexDirection="column" height={FOLDER_ROWS} flexShrink={0}>
      <text wrapMode="none">
        <span>{head}</span>
        {shown.map(top)}
        {right < 0 ? null : (
          <>
            <span>{pad(between)}</span>
            {group.map(top)}
          </>
        )}
      </text>
      <box flexDirection="row" height={1}>
        <text
          wrapMode="none"
          fg={colors.muted}
          onMouseDown={() => start > 0 && onOpen(left[start - 1] as number)}
        >
          {before === '' ? head : `${pad(LEAD + 1 - visualWidth(before))}${before}`}
        </text>
        {shown.map(face)}
        {after === '' ? null : (
          <text
            wrapMode="none"
            fg={colors.muted}
            onMouseDown={() => end < left.length && onOpen(left[end] as number)}
          >
            {after}
          </text>
        )}
        {right < 0 ? null : (
          <>
            {between - afterCells > 0 ? (
              <text wrapMode="none">{pad(between - afterCells)}</text>
            ) : null}
            {group.map(face)}
          </>
        )}
      </box>
      <text wrapMode="none">
        <span fg={edge}>{`╭${'─'.repeat(LEAD)}`}</span>
        {shown.map(foot)}
        {right < 0 ? (
          <span fg={edge}>{`${'─'.repeat(Math.max(0, width - used - 1))}╮`}</span>
        ) : (
          <>
            <span fg={edge}>{'─'.repeat(between)}</span>
            {group.map(foot)}
            <span fg={edge}>{`${'─'.repeat(LEAD)}╮`}</span>
          </>
        )}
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
  buttons: readonly {
    label: string;
    cap: string;
    /** Whether it is switched on, filled as the selected row is. */
    on?: boolean;
    /** A live fill of its own, as the quit button's red. */
    fill?: ColorInput | undefined;
    /** Whether it takes a click. One that does not is drawn faint. */
    live?: boolean;
    onPress: (event: MouseEvent) => void;
  }[];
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
            fill={b.fill ?? (b.on === true ? 'selected' : undefined)}
            live={b.live !== false}
            colors={colors}
            onPress={(event) => b.onPress(event)}
          />
        </box>
      ))}
    </box>
  );
}

/**
 * PROTOTYPE H: a table's column heads, each head's words underlined and in
 * bold, the gaps between them plain. A gap is two spaces or more, so a head
 * of two words keeps one line under both.
 */
export function HeadText({ text, colors }: { text: string; colors: Palette }): ReactNode {
  // Each head and the spaces after it are one column: the line runs under
  // all of it but the last HEAD_GAP cells, and to the end under the last.
  const lead = text.length - text.trimStart().length;
  const runs: { under: string; gap: string }[] = [];
  for (const m of text.slice(lead).matchAll(/(\S(?:.*?\S)??)( {2,}|$)/g)) {
    const [, word = '', spaces = ''] = m;
    if (word === '') continue;
    const last = (m.index ?? 0) + m[0].length >= text.length - lead;
    const gap = last ? 0 : Math.min(HEAD_UNDERLINE_GAP, spaces.length);
    runs.push({ under: `${word}${spaces.slice(gap)}`, gap: spaces.slice(0, gap) });
  }
  return (
    <text wrapMode="none" fg={colors.muted}>
      <span>{pad(lead)}</span>
      {runs.map((r, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed line of runs
        <span key={n}>
          <span attributes={TextAttributes.BOLD | TextAttributes.UNDERLINE}>{r.under}</span>
          {r.gap}
        </span>
      ))}
    </text>
  );
}

/** Cells left plain between one column head's underline and the next. */
const HEAD_UNDERLINE_GAP = 2;

/** PROTOTYPE H: cells the filter pill takes, at most `max`: its caps, the cross, the word and the value. */
export const filterPillCells = (value: string, max = Number.POSITIVE_INFINITY): number =>
  Math.min(max, 2 + visualWidth(` ✕  Filter: ${value} `));

/**
 * The filter's value as it fits `cells`: its tail, after an ellipsis, where
 * it is longer, so the text scrolls left as the person types.
 */
const filterTail = (value: string, cells: number): string => {
  if (visualWidth(value) <= cells) return value;
  const chars = [...value];
  let out = '';
  for (let i = chars.length - 1; i >= 0; i--) {
    const next = `${chars[i]}${out}`;
    if (visualWidth(next) + 1 > cells) break;
    out = next;
  }
  return `…${out}`;
};

/**
 * PROTOTYPE H: the filter as a round pill on the Display card's left, with a
 * cross that clears it: ( ✕  Filter: value ).
 */
export function FilterPill({
  value,
  max,
  colors,
  onClear,
}: {
  /** The most cells the pill takes; a longer value shows its tail. */
  max: number;
  value: string;
  colors: Palette;
  onClear: () => void;
}): ReactNode {
  const bg = colors.cap;
  return (
    <box flexDirection="row" flexShrink={0}>
      <text wrapMode="none" onMouseDown={onClear}>
        <span fg={bg}>{GLYPHS.pillLeft}</span>
        <span fg={colors.bad} bg={bg} attributes={TextAttributes.BOLD}>
          {' ✕ '}
        </span>
      </text>
      <text wrapMode="none">
        <span fg={colors.muted} bg={bg}>
          {' Filter: '}
        </span>
        <span fg={colors.text} bg={bg} attributes={TextAttributes.BOLD}>
          {`${filterTail(value, Math.max(1, max - filterPillCells('')))} `}
        </span>
        <span fg={bg}>{GLYPHS.pillRight}</span>
      </text>
    </box>
  );
}

/** Cells the selected chip takes for `count` rows. */
export const selectedChipCells = (count: number): number =>
  count === 0 ? 0 : 1 + 3 + visualWidth(` ${count} selected `) + 1;

/** PROTOTYPE H: ( ✕ 10 selected ), where the cross clears the marks. */
export function SelectedChip({
  count,
  colors,
  onClear,
}: {
  count: number;
  colors: Palette;
  onClear: () => void;
}): ReactNode {
  const bg = colors.cap;
  return (
    <text wrapMode="none" onMouseDown={onClear}>
      <span fg={bg}>{GLYPHS.pillLeft}</span>
      <span fg={colors.bad} bg={bg} attributes={TextAttributes.BOLD}>
        {' ✕ '}
      </span>
      <span fg={colors.text} bg={bg} attributes={TextAttributes.BOLD}>
        {` ${count}`}
      </span>
      <span fg={colors.muted} bg={bg}>
        {' selected '}
      </span>
      <span fg={bg}>{GLYPHS.pillRight}</span>
    </text>
  );
}

/**
 * PROTOTYPE H: the docked Info panel's folder tab, open into its card:
 * ( ✕  INFO  name ), where the cross closes the panel.
 */
export function InfoTab({
  name,
  width,
  colors,
  onClose,
  cap,
}: {
  /** The key cap to show before INFO, while Alt is down. */
  cap?: string | undefined;
  name: string;
  width: number;
  colors: Palette;
  onClose: () => void;
}): ReactNode {
  const close = ' ✕ ';
  const word = ' INFO';
  const capCells = cap === undefined ? 0 : visualWidth(cap) + 3;
  const room = Math.max(
    0,
    width - 2 * LEAD - 4 - visualWidth(close) - visualWidth(word) - 1 - capCells,
  );
  const full = name === '' ? '' : `  ${name}`;
  const shown =
    visualWidth(full) <= room ? full : `${[...full].slice(0, Math.max(0, room - 1)).join('')}…`;
  const inner = visualWidth(close) + visualWidth(word) + visualWidth(shown) + 1 + capCells;
  const edge = borderColor(false, colors);
  return (
    <box flexDirection="column" height={FOLDER_ROWS} flexShrink={0}>
      <text wrapMode="none" fg={edge}>{`${pad(LEAD + 1)}╭${'─'.repeat(inner)}╮`}</text>
      <box flexDirection="row" height={1}>
        <text wrapMode="none" fg={edge}>{`${pad(LEAD + 1)}│`}</text>
        <text wrapMode="none" fg={colors.bad} onMouseDown={onClose}>
          {close}
        </text>
        <text wrapMode="none">
          {cap === undefined ? null : (
            <>
              <span> </span>
              <AltCap cap={cap} gap colors={colors} />
            </>
          )}
          <span fg={colors.accent} attributes={TextAttributes.BOLD}>
            {cap === undefined ? word : word.trimStart()}
          </span>
          <span fg={colors.muted}>{shown}</span>
          <span fg={edge}> │</span>
        </text>
      </box>
      <text wrapMode="none" fg={edge}>
        {`╭${'─'.repeat(LEAD)}╯${pad(inner)}╰${'─'.repeat(Math.max(0, width - 4 - LEAD - inner))}╮`}
      </text>
    </box>
  );
}

/** PROTOTYPE H: a muted round pill in the middle of `width` by `rows`, as an empty view's only word. */
export function CentrePill({
  text,
  width,
  rows,
  colors,
}: {
  text: string;
  width: number;
  rows: number;
  colors: Palette;
}): ReactNode {
  return (
    <box
      width={width}
      height={rows}
      flexDirection="column"
      justifyContent="center"
      alignItems="center"
      flexShrink={0}
    >
      {/* A state, not a control: square ends, where a button's are round. */}
      <text wrapMode="none">
        <span fg={colors.muted} bg={colors.pillMuted} attributes={TextAttributes.BOLD}>
          {`  ${text}  `}
        </span>
      </text>
    </box>
  );
}
