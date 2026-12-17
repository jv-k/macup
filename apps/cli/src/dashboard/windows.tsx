/**
 * The Dashboard's floating windows (#446, ADR 0064): a card above the
 * Dashboard with a title, its own scroll track, a fill of the theme's panel
 * colour and a drop shadow, over a backdrop that dims what is behind it. Only
 * the window on top takes keys (`keymap.ts`), and esc, q, a click on the
 * backdrop or a click on the `✕` in its top edge (layout H) closes it. No
 * window shows key hints of its own: the bottom bar shows the keys of the
 * open window.
 *
 * Doctor, Help and the run window are large windows that page their lines
 * (`window-lines.ts`): a status row under the lines says how the work goes,
 * and the window's bottom edge holds its button and where the view is
 * (layout H). System is a card of the machine's facts, Settings each
 * plugin's setting (ADR 0099), About the wordmark,
 * the package's facts and a Star on GitHub button (#564), and the loading
 * card lists each plugin's check while the first checks run, beside the
 * Apple logo with the wordmark under it. Both draw the version as a plain
 * square tag, dark text on the good colour (#535), and the loading card
 * draws it in its bottom edge.
 *
 * Colours come from the theme's roles, the panel's fill and the shadow
 * included. A theme that paints no background fills a window with the
 * terminal's own, so the Dashboard does not show through it.
 *
 * @module
 */

import { type ColorInput, type MouseEvent, RGBA, TextAttributes } from '@opentui/core';
import { type ReactNode, createContext, useContext } from 'react';
import { GLYPHS } from '../ui/theme';
import { clipToWidth, visualWidth } from '../ui/width';
import {
  ABOUT,
  APPLE_SCALES,
  type Apple,
  type BrandCell,
  VERSION_TEXT,
  WORDMARK_WIDTH,
  apple,
  wordmark,
} from './brand';
import { Card, type CardMouse, type Track } from './card';
import { sgrColor } from './colors';
import { LinesView } from './doctor';
import {
  ACTIONS_ROWS,
  BRAND_GAP,
  CARD_BORDER_ROWS,
  CLOSE_INSET,
  CONTROL_GAP,
  FOLDER_ROWS,
  GLYPH_CELLS,
  GLYPH_GAP,
  HINT_ROWS,
  LABEL_GAP,
  LINE_ROWS,
  LOADING_LIST_CELLS,
  PAGER_FOOT_ROWS,
  PAGER_HEAD_GAP,
  PAGER_STATUS_GAP,
  PAGER_STATUS_ROWS,
  PILL_PADDING,
  SHADOW_OFFSET_CELLS,
  SHADOW_OFFSET_ROWS,
  SMALL_WINDOW_MAX_WIDTH,
  TAB_BAR_ROWS,
  TAG_PADDING,
  WINDOW_BLOCK_GAP,
  WINDOW_BORDER,
  WINDOW_PADDING,
  spaces,
} from './layout';
import { AltCap, type Palette, brightFill } from './pill';
import { fitWords } from './rows';
import { progressBar, progressCells } from './run-queue';
import {
  type Screen,
  WINDOW_FRAME_CELLS,
  type WindowBox,
  altCapCells,
  centredBox,
  contentBox,
  innerCells,
  pagerRows,
  windowInner,
  windowTitleCells,
  windowTitleRoom,
} from './size';
import { type ViewLine, placeText, wrap } from './window-lines';

/** The layer the windows draw on, above the Dashboard's cards. */
export const WINDOW_Z = 20;

/** The layers a window takes from {@link WINDOW_Z} up: its backdrop, its shadow and its card. */
export const WINDOW_LAYERS = 3;

/**
 * The layer the Quit question draws from, above the windows, since it can
 * open over any of them while a verb runs. Its backdrop then dims the window
 * under it and takes a click on that window as Cancel.
 */
export const QUESTION_Z = WINDOW_Z + WINDOW_LAYERS;

/**
 * The layer the shortcuts bar draws on over the bottom row while Alt is held,
 * above the windows and the Quit question, so a window that reaches the
 * bottom row, or its shadow, does not hide the keys it takes.
 */
export const BAR_Z = QUESTION_Z + WINDOW_LAYERS;

/**
 * Whether the shortcuts bar shows. While it is hidden, the bottom row is the
 * Actions row, so a window with live hints dims that row as well.
 */
export const BarShown = createContext(true);

/** How much of the Dashboard's colour the backdrop takes away, from 0 to 1. */
const BACKDROP_ALPHA = 0.6;

/** How much of what is under it the shadow covers. Under 1, so the characters there still show, dark. */
const SHADOW_ALPHA = 0.85;

/** The theme's shadow colour, see-through by `alpha`. None where the theme has no shadow. */
function seeThrough(colors: Palette, alpha: number): RGBA | undefined {
  const shadow = colors.shadow;
  if (!(shadow instanceof RGBA)) return undefined;
  const [r, g, b] = shadow.toInts();
  return RGBA.fromInts(r, g, b, Math.round(alpha * 255));
}

/**
 * A floating window in `box`: the backdrop over the whole screen, which
 * closes the window on a click, the shadow, then the window's card, with a
 * `✕` in its top edge near the right end that closes it too (layout H). A
 * `footer` sits in its bottom edge at the same inset, as a pager's button and
 * place do. With `hintsLive`, the backdrop stops above the shortcuts bar while it shows, so a
 * click on a hint runs its key as it does on the Dashboard. A window that `stays` keeps open
 * on a click outside it, and closes only through its keys and its `✕`.
 */
export function FloatingWindow({
  box,
  screen,
  title,
  track,
  mouse,
  hintsLive = false,
  stays = false,
  z = WINDOW_Z,
  footer,
  colors,
  onClose,
  children,
}: {
  box: WindowBox;
  screen: Screen;
  title: string;
  track?: Track | undefined;
  mouse?: CardMouse | undefined;
  /** What sits in the bottom edge, near its right end. */
  footer?: ReactNode;
  /** Whether the bottom bar stays out from under the backdrop, its hints live to a click. */
  hintsLive?: boolean;
  /** Whether a click on the backdrop leaves the window open. */
  stays?: boolean;
  /** The layer the backdrop draws on, with the shadow and the card above it. */
  z?: number;
  colors: Palette;
  /** Closes the window, as esc does. */
  onClose: () => void;
  children: ReactNode;
}): ReactNode {
  const live = useContext(BarShown) && hintsLive;
  const dim = seeThrough(colors, BACKDROP_ALPHA);
  // A window flush with the Dashboard card covers it to the edge, so it casts no shadow.
  const shadow = box.flush === true ? undefined : seeThrough(colors, SHADOW_ALPHA);
  return (
    <>
      <box
        position="absolute"
        left={0}
        top={0}
        width={screen.width}
        height={Math.max(0, screen.height - (live ? HINT_ROWS : 0))}
        zIndex={z}
        {...(dim === undefined ? {} : { backgroundColor: dim })}
        onMouseDown={(event: MouseEvent) => {
          event.stopPropagation();
          if (!stays) onClose();
        }}
      />
      {shadow === undefined ? null : (
        <box
          position="absolute"
          left={box.left + SHADOW_OFFSET_CELLS}
          top={box.top + SHADOW_OFFSET_ROWS}
          width={box.width}
          height={box.height}
          zIndex={z + 1}
          backgroundColor={shadow}
        />
      )}
      <box
        position="absolute"
        left={box.left}
        top={box.top}
        width={box.width}
        height={box.height}
        zIndex={z + WINDOW_LAYERS - 1}
        backgroundColor={colors.panel ?? RGBA.defaultBackground()}
        shouldFill
        flexDirection="column"
        onMouseDown={(event: MouseEvent) => event.stopPropagation()}
      >
        <Card
          title={clipToWidth(title, windowTitleRoom(box.width))}
          focused
          rows={Math.max(0, box.height - CARD_BORDER_ROWS)}
          padding={WINDOW_PADDING}
          track={track}
          mouse={mouse}
          colors={colors}
        >
          {children}
        </Card>
        <box
          position="absolute"
          top={0}
          right={CLOSE_INSET}
          zIndex={1}
          flexDirection="row"
          backgroundColor={colors.panel ?? RGBA.defaultBackground()}
          shouldFill
        >
          <text>{spaces(CONTROL_GAP)}</text>
          <WindowButton label={GLYPHS.close} colors={colors} onPress={onClose} />
          <text>{spaces(CONTROL_GAP)}</text>
        </box>
        {footer === undefined ? null : (
          <box
            position="absolute"
            bottom={0}
            right={CLOSE_INSET}
            zIndex={1}
            flexDirection="row"
            backgroundColor={colors.panel ?? RGBA.defaultBackground()}
            shouldFill
          >
            <text>{spaces(CONTROL_GAP)}</text>
            {footer}
            <text>{spaces(CONTROL_GAP)}</text>
          </box>
        )}
      </box>
    </>
  );
}

/**
 * A window's status row: a glyph in a role, then words, cut to the room the
 * row gives them. With `progress`, the row reads `lead`, then a progress bar
 * that far along, then the words, as `◐ 2 / 5  ━━━━━───────  Update git`.
 */
export interface PagerStatus {
  readonly glyph?: string;
  readonly glyphColor?: ColorInput | undefined;
  readonly text: string;
  /** Words before the bar, as the step's place. */
  readonly lead?: string;
  /** How far the work has got, from 0 to 1. */
  readonly progress?: number;
}

/**
 * A large window that pages `lines` (#446): the lines in view from `top`,
 * or the last ones while it is `following`, its scroll track on its right
 * side, then a status row and a blank row under it. `head` lines stay at
 * its top, above the lines it pages, as the Update window's queue. An
 * optional button and where the view is in the
 * lines sit in its bottom edge (layout H). The wheel scrolls it, and a drag
 * on the thumb moves the view.
 */
export function PagerWindow({
  box,
  screen,
  title,
  head = [],
  lines,
  top,
  following,
  status,
  button,
  counted = true,
  colors,
  onClose,
  onScroll,
  onDrag,
}: {
  box: WindowBox;
  screen: Screen;
  title: string;
  head?: readonly ViewLine[];
  /** Whether the bottom edge says where the view is: not while the lines are still loading. */
  counted?: boolean;
  lines: readonly ViewLine[];
  top: number;
  following: boolean;
  status: PagerStatus;
  button?: { readonly node: ReactNode; readonly cells: number } | undefined;
  colors: Palette;
  onClose: () => void;
  /** The wheel turned `notches` notches, down when positive. */
  onScroll: (notches: number) => void;
  /** The thumb pressed with the view at `from` was dragged `cells` cells. */
  onDrag: (from: number, cells: number) => void;
}): ReactNode {
  const rows = pagerRows(box, head.length);
  const inner = windowInner(box);
  const last = Math.max(0, lines.length - rows);
  const first = following ? last : Math.min(top, last);
  const buttonCells = button === undefined ? 0 : button.cells + CONTROL_GAP;
  const place = counted ? placeText(first, rows, lines.length, inner - buttonCells, following) : '';
  const lead = status.glyph === undefined ? '' : `${status.glyph}${spaces(GLYPH_GAP)}`;
  const at = status.lead === undefined ? '' : `${status.lead}${spaces(CONTROL_GAP)}`;
  const barCells = status.progress === undefined ? 0 : progressCells(inner);
  const bar = progressBar(status.progress ?? 0, barCells);
  const before = visualWidth(lead) + visualWidth(at) + (barCells > 0 ? barCells + CONTROL_GAP : 0);
  const words = fitWords(status.text, Math.max(0, inner - before)).trimEnd();
  return (
    <FloatingWindow
      box={box}
      screen={screen}
      title={title}
      track={{ length: lines.length, size: rows, first, offset: 0 }}
      mouse={{ wheel: onScroll, drag: onDrag }}
      footer={
        button === undefined && place === '' ? undefined : (
          <>
            {button === undefined ? null : button.node}
            {button === undefined || place === '' ? null : <text>{spaces(CONTROL_GAP)}</text>}
            <text wrapMode="none" fg={colors.muted}>
              {place}
            </text>
          </>
        )
      }
      colors={colors}
      onClose={onClose}
    >
      {head.length === 0 ? null : (
        <>
          <box height={head.length} flexDirection="column" flexShrink={0}>
            <LinesView lines={head} top={0} rows={head.length} colors={colors} />
          </box>
          <box height={PAGER_HEAD_GAP} flexShrink={0} />
        </>
      )}
      <box height={rows} flexDirection="column" flexShrink={0}>
        <LinesView lines={lines} top={first} rows={rows} colors={colors} />
      </box>
      <box height={PAGER_STATUS_GAP} flexShrink={0} />
      <box height={PAGER_STATUS_ROWS} flexDirection="row" flexShrink={0}>
        <text wrapMode="none">
          <span fg={status.glyphColor}>{lead}</span>
          <span fg={colors.muted}>{at}</span>
          {barCells === 0 ? null : (
            <>
              <span fg={colors.accent}>{bar.done}</span>
              <span fg={colors.muted}>{bar.todo}</span>
              <span>{spaces(CONTROL_GAP)}</span>
            </>
          )}
          <span fg={colors.muted}>{words}</span>
        </text>
      </box>
      <box height={PAGER_FOOT_ROWS} flexShrink={0} />
    </FloatingWindow>
  );
}

/**
 * A window button, as Copy to clipboard: its word on the cap's fill, or in
 * brackets where there is none, after its Alt key cap while Alt is held.
 */
export function WindowButton({
  label,
  cap,
  colors,
  onPress,
}: {
  label: string;
  /** The key that presses it, shown while Alt is held (#535). */
  cap?: string | undefined;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  const pad = spaces(PILL_PADDING);
  return (
    <text wrapMode="none" onMouseDown={onPress}>
      <AltCap cap={cap} colors={colors} />
      <span fg={colors.text} bg={colors.cap} attributes={TextAttributes.BOLD}>
        {colors.cap === undefined
          ? `${GLYPHS.capLeft}${label}${GLYPHS.capRight}`
          : `${pad}${label}${pad}`}
      </span>
    </text>
  );
}

/** Cells a {@link WindowButton} takes, its Alt key cap included when it shows one. */
export const windowButtonCells = (label: string, cap?: string): number =>
  altCapCells(cap) + visualWidth(label) + 2 * PILL_PADDING;

/** The first row a small window may take: the package card's top edge, under the folder tabs. */
const CLEAR_TOP = TAB_BAR_ROWS + FOLDER_ROWS - 1;

/**
 * A small window of drawn lines, as wide as its longest line up to the small
 * windows' width, with a gap above and below them: System and Settings.
 */
function LinesWindow({
  title,
  lines,
  screen,
  colors,
  onClose,
}: {
  title: string;
  lines: readonly ViewLine[];
  screen: Screen;
  colors: Palette;
  onClose: () => void;
}): ReactNode {
  // Never narrower than its title, so a window with one short line, such as
  // System while it waits, does not cut its own name.
  const widest = Math.max(
    windowTitleCells(title),
    ...lines.map((line) => line.reduce((sum, run) => sum + visualWidth(run.text), 0)),
  );
  // A window too tall for the room under the folder tabs first gives up its
  // gaps, then its blank lines, then its section headings, and sits just
  // under the tabs.
  const room = roomUnderTabs(screen);
  const gap = lines.length + 2 * WINDOW_BLOCK_GAP + WINDOW_BORDER > room ? 0 : WINDOW_BLOCK_GAP;
  const filled = (ls: readonly ViewLine[]) =>
    ls.filter((line) => line.some((run) => run.text.trim() !== ''));
  // Still too tall, it drops its section headings too: each row still names
  // what it sets, such as a plugin or Theme.
  const unheaded = (ls: readonly ViewLine[]) =>
    ls.filter((line) => !(line.length === 1 && line[0]?.role === 'section'));
  const compact = filled(lines);
  const shown =
    gap === 0 && lines.length + WINDOW_BORDER > room
      ? compact.length + WINDOW_BORDER > room
        ? unheaded(compact)
        : compact
      : lines;
  const centred = contentBox(
    Math.min(innerCells(smallWindowWidth(screen.width)), widest),
    shown.length + 2 * gap,
    screen,
  );
  const box = underTabs(centred, room);
  return (
    <FloatingWindow box={box} screen={screen} title={title} colors={colors} onClose={onClose}>
      <box height={gap} flexShrink={0} />
      <LinesView lines={shown} top={0} rows={shown.length} colors={colors} />
    </FloatingWindow>
  );
}

/**
 * The System window (#446): the machine's facts as a card of two columns,
 * the labels muted and the values after them, as wide as the facts. While
 * the doctor's checks gather them, it says so.
 */
export function SystemWindow({
  lines,
  waiting,
  screen,
  colors,
  onClose,
}: {
  /** The facts, laid out at the inner width of {@link smallWindowWidth}. */
  lines: readonly ViewLine[];
  /** What it says while there are no facts yet. */
  waiting: string;
  screen: Screen;
  colors: Palette;
  onClose: () => void;
}): ReactNode {
  const shown: readonly ViewLine[] =
    lines.length > 0 ? lines : [[{ text: waiting, role: 'muted' }]];
  return (
    <LinesWindow title="System" lines={shown} screen={screen} colors={colors} onClose={onClose} />
  );
}

/**
 * The Settings window (ADR 0099): each plugin with its setting, laid out by
 * `settingsLines` in `settings.ts`. Its keys are in the key map.
 */
export function SettingsWindow({
  lines,
  screen,
  colors,
  onClose,
}: {
  /** The lines, laid out at the inner width of {@link smallWindowWidth}. */
  lines: readonly ViewLine[];
  screen: Screen;
  colors: Palette;
  onClose: () => void;
}): ReactNode {
  return (
    <LinesWindow title="Settings" lines={lines} screen={screen} colors={colors} onClose={onClose} />
  );
}

/**
 * The rows a small window has between the folder tabs and the Actions row,
 * the shadow's row off. A window taller than that, centred, would cover the
 * tabs and cut their labels.
 */
const roomUnderTabs = (screen: Screen): number =>
  screen.height - CLEAR_TOP - ACTIONS_ROWS - HINT_ROWS - SHADOW_OFFSET_ROWS;

/** `box`, moved down to sit just under the folder tabs where it would cover them and the room holds it. */
const underTabs = (box: WindowBox, room: number): WindowBox =>
  box.top < CLEAR_TOP && box.height <= room ? { ...box, top: CLEAR_TOP } : box;

/** The width of the System and About windows on a screen `width` wide. */
export const smallWindowWidth = (width: number): number => Math.min(SMALL_WINDOW_MAX_WIDTH, width);

/** One row of the brand's cells, each in its colour, or plain where colour is off. */
function BrandRow({
  cells,
  colored,
}: { cells: readonly BrandCell[]; colored: boolean }): ReactNode {
  return (
    <text wrapMode="none">
      {cells.map((cell, x) => {
        const spec = colored && cell.params !== undefined ? sgrColor(cell.params) : undefined;
        const fg =
          spec === undefined
            ? undefined
            : 'rgb' in spec
              ? RGBA.fromInts(...spec.rgb)
              : RGBA.fromIndex(spec.index);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of cells
          <span key={x} fg={fg}>
            {cell.char}
          </span>
        );
      })}
    </text>
  );
}

/**
 * The version tag (#535): the version on a plain square fill of the good
 * colour in dark text, with no rounded or pointed ends, or inverted where
 * the theme has no colour.
 */
function VersionTag({ colors }: { colors: Palette }): ReactNode {
  const pad = spaces(TAG_PADDING);
  return <span {...brightFill(colors, colors.good)}>{`${pad}${VERSION_TEXT}${pad}`}</span>;
}

/** Whether the theme has colour, so the brand draws its own colours. Under `mono` it is plain. */
const hasColour = (colors: Palette): boolean => colors.good !== undefined;

/** The About window's button (#564). */
const STAR_LABEL = `${GLYPHS.star} Star on GitHub`;

/**
 * The About window (#446): the wordmark, the version tag under it, the
 * package's description, then the author, the homepage and the licence as
 * bullet rows, and last the Star on GitHub button (#564). The wordmark names
 * macup, so no pill beside the tag says it again (#535).
 */
export function AboutWindow({
  screen,
  colors,
  cap,
  onStar,
  onClose,
}: {
  screen: Screen;
  colors: Palette;
  /** The key that presses Star on GitHub, shown while Alt is held (#535). */
  cap?: string | undefined;
  onStar: () => void;
  onClose: () => void;
}): ReactNode {
  const width = smallWindowWidth(screen.width);
  const inner = Math.max(1, innerCells(width));
  const description = wrap(ABOUT.description, inner);
  const facts: readonly (readonly [string, string])[] = [
    ['Author', ABOUT.author],
    ['Homepage', ABOUT.homepage],
    ['Licence', ABOUT.license],
  ];
  const labelCells = Math.max(...facts.map(([label]) => visualWidth(label))) + LABEL_GAP;
  // The blocks, and the six gaps around and between them. A window too tall
  // for the room under the folder tabs gives up its gaps and sits under them.
  const blocks = wordmark().length + LINE_ROWS + description.length + facts.length + LINE_ROWS;
  const room = roomUnderTabs(screen);
  const gap = blocks + 6 * WINDOW_BLOCK_GAP + WINDOW_BORDER > room ? 0 : WINDOW_BLOCK_GAP;
  const box = underTabs(centredBox(width, blocks + 6 * gap + WINDOW_BORDER, screen), room);
  return (
    <FloatingWindow box={box} screen={screen} title="About" colors={colors} onClose={onClose}>
      <box height={gap} flexShrink={0} />
      {wordmark().map((cells, y) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the wordmark's rows never reorder
        <BrandRow key={y} cells={cells} colored={hasColour(colors)} />
      ))}
      <box height={gap} flexShrink={0} />
      <text wrapMode="none">
        <VersionTag colors={colors} />
      </text>
      <box height={gap} flexShrink={0} />
      {description.map((line) => (
        <text key={line} wrapMode="none" fg={colors.muted}>
          {line}
        </text>
      ))}
      <box height={gap} flexShrink={0} />
      {facts.map(([label, value]) => (
        <text key={label} wrapMode="none">
          <span fg={colors.accent}>{`${GLYPHS.bullet}${spaces(GLYPH_GAP)}`}</span>
          <span fg={colors.muted}>{label.padEnd(labelCells)}</span>
          <span fg={colors.text}>
            {fitWords(value, inner - GLYPH_CELLS - labelCells).trimEnd()}
          </span>
        </text>
      ))}
      <box height={gap} flexShrink={0} />
      <WindowButton label={STAR_LABEL} cap={cap} colors={colors} onPress={onStar} />
    </FloatingWindow>
  );
}

/** One plugin's line in the loading card: its glyph in a role, its name, and how its check went. */
export interface LoadingLine {
  readonly glyph: string;
  readonly role: 'accent' | 'good' | 'bad' | 'warning' | 'muted';
  readonly name: string;
  readonly text: string;
}

/** The Apples by scale, worked out once. */
let apples: readonly Apple[] | undefined;

/**
 * The loading card (#446): how many plugins have answered, then one line for
 * each, and on the right the Apple logo with the wordmark under it, the logo
 * at the largest scale that fits. Where none fits, the list alone. The
 * version sits in the card's bottom edge (layout H).
 */
export function LoadingCard({
  lines,
  answered,
  screen,
  colors,
  onClose,
}: {
  lines: readonly LoadingLine[];
  answered: number;
  screen: Screen;
  colors: Palette;
  onClose: () => void;
}): ReactNode {
  apples ??= APPLE_SCALES.map(apple);
  const listRows = LINE_ROWS + WINDOW_BLOCK_GAP + lines.length;
  const nameCells = Math.max(...lines.map((l) => visualWidth(l.name))) + LABEL_GAP;
  const frame = WINDOW_FRAME_CELLS;
  const sizeOf = (art: Apple) => {
    const brand = Math.max(art.width, WORDMARK_WIDTH);
    return {
      width: frame + LOADING_LIST_CELLS + BRAND_GAP + brand,
      height:
        WINDOW_BORDER +
        2 * WINDOW_BLOCK_GAP +
        Math.max(listRows, art.height + WINDOW_BLOCK_GAP + wordmark().length),
    };
  };
  const art = apples.find((a) => {
    const size = sizeOf(a);
    return (
      size.width <= screen.width - 2 * SHADOW_OFFSET_CELLS &&
      size.height <= screen.height - 2 * SHADOW_OFFSET_ROWS - CARD_BORDER_ROWS
    );
  });
  const size =
    art === undefined
      ? {
          width: frame + LOADING_LIST_CELLS,
          height: WINDOW_BORDER + 2 * WINDOW_BLOCK_GAP + listRows,
        }
      : sizeOf(art);
  const box = centredBox(size.width, size.height, screen);
  const listCells = Math.min(LOADING_LIST_CELLS, windowInner(box));
  return (
    <FloatingWindow
      box={box}
      screen={screen}
      title="Checking for updates"
      footer={
        <text wrapMode="none">
          <VersionTag colors={colors} />
        </text>
      }
      colors={colors}
      onClose={onClose}
    >
      <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
      <box flexDirection="row">
        <box flexDirection="column" width={listCells} flexShrink={0}>
          <text wrapMode="none" fg={colors.muted}>
            {`Checked ${answered} / ${lines.length} plugins`}
          </text>
          <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
          {lines.map((line) => (
            <text key={line.name} wrapMode="none">
              <span fg={colors[line.role]}>{`${line.glyph}${spaces(GLYPH_GAP)}`}</span>
              <span fg={colors.text}>{line.name.padEnd(nameCells)}</span>
              <span fg={line.role === 'bad' ? colors.bad : colors.muted}>
                {fitWords(line.text, Math.max(0, listCells - GLYPH_CELLS - nameCells)).trimEnd()}
              </span>
            </text>
          ))}
        </box>
        {art === undefined ? null : (
          <box flexDirection="column" alignItems="center" flexGrow={1} marginLeft={BRAND_GAP}>
            {art.rows.map((cells, y) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the art's rows never reorder
              <BrandRow key={y} cells={cells} colored={hasColour(colors)} />
            ))}
            <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
            {wordmark().map((cells, y) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the wordmark's rows never reorder
              <BrandRow key={`wordmark-${y}`} cells={cells} colored={hasColour(colors)} />
            ))}
          </box>
        )}
      </box>
    </FloatingWindow>
  );
}
