/**
 * The Dashboard's floating windows (#446, ADR 0064): a card above the
 * Dashboard with a title, its own scroll track, a fill of the theme's panel
 * colour and a drop shadow, over a backdrop that dims what is behind it. Only
 * the window on top takes keys (`keymap.ts`), and esc, q or a click on the
 * backdrop closes it. No window shows key hints of its own: the bottom bar
 * shows the keys of the open window.
 *
 * Doctor, Help and Update are large windows that page their lines
 * (`window-lines.ts`): a status row under the lines says where the view is.
 * System is a card of the machine's facts, About the wordmark and the
 * package's facts, and the loading card lists each plugin's check while the
 * first checks run, beside the Apple logo and the wordmark.
 *
 * Colours come from the theme's roles, the panel's fill and the shadow
 * included. A theme that paints no background fills a window with the
 * terminal's own, so the Dashboard does not show through it.
 *
 * @module
 */

import { type ColorInput, type MouseEvent, RGBA, TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { visualWidth } from '../ui/width';
import {
  ABOUT,
  APPLE_SCALES,
  type Apple,
  type BrandCell,
  WORDMARK_WIDTH,
  apple,
  wordmark,
} from './brand';
import { Card, type CardMouse, type Track } from './card';
import { sgrColor } from './colors';
import { LinesView } from './doctor';
import {
  BRAND_GAP,
  CARD_BORDER_ROWS,
  CONTROL_GAP,
  GLYPH_CELLS,
  GLYPH_GAP,
  LABEL_GAP,
  LINE_ROWS,
  LOADING_LIST_CELLS,
  PAGER_STATUS_GAP,
  PAGER_STATUS_ROWS,
  PILL_CAP_CELLS,
  PILL_PADDING,
  SHADOW_OFFSET_CELLS,
  SHADOW_OFFSET_ROWS,
  SMALL_WINDOW_MAX_WIDTH,
  WINDOW_BLOCK_GAP,
  WINDOW_BORDER,
  WINDOW_PADDING,
  spaces,
} from './layout';
import type { Palette } from './pill';
import { fitWords } from './rows';
import {
  WINDOW_FRAME_CELLS,
  type WindowBox,
  centredBox,
  innerCells,
  pagerRows,
  windowInner,
} from './size';
import { type ViewLine, placeText, wrap } from './window-lines';

/** The layer the windows draw on, above the Dashboard's cards. */
const WINDOW_Z = 20;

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

/** The screen the windows sit on. */
export interface Screen {
  readonly width: number;
  readonly height: number;
}

/**
 * A floating window in `box`: the backdrop over the whole screen, which
 * closes the window on a click, the shadow, then the window's card.
 */
export function FloatingWindow({
  box,
  screen,
  title,
  track,
  mouse,
  colors,
  onClose,
  children,
}: {
  box: WindowBox;
  screen: Screen;
  title: string;
  track?: Track | undefined;
  mouse?: CardMouse | undefined;
  colors: Palette;
  onClose: () => void;
  children: ReactNode;
}): ReactNode {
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
        height={screen.height}
        zIndex={WINDOW_Z}
        {...(dim === undefined ? {} : { backgroundColor: dim })}
        onMouseDown={(event: MouseEvent) => {
          event.stopPropagation();
          onClose();
        }}
      />
      {shadow === undefined ? null : (
        <box
          position="absolute"
          left={box.left + SHADOW_OFFSET_CELLS}
          top={box.top + SHADOW_OFFSET_ROWS}
          width={box.width}
          height={box.height}
          zIndex={WINDOW_Z + 1}
          backgroundColor={shadow}
        />
      )}
      <box
        position="absolute"
        left={box.left}
        top={box.top}
        width={box.width}
        height={box.height}
        zIndex={WINDOW_Z + 2}
        backgroundColor={colors.panel ?? RGBA.defaultBackground()}
        shouldFill
        flexDirection="column"
        onMouseDown={(event: MouseEvent) => event.stopPropagation()}
      >
        <Card
          title={title}
          focused
          rows={Math.max(0, box.height - CARD_BORDER_ROWS)}
          padding={WINDOW_PADDING}
          track={track}
          mouse={mouse}
          colors={colors}
        >
          {children}
        </Card>
      </box>
    </>
  );
}

/** A window's status row: a glyph in a role, then words, cut to the room the row gives it. */
export interface PagerStatus {
  readonly glyph?: string;
  readonly glyphColor?: ColorInput | undefined;
  readonly text: string;
}

/**
 * A large window that pages `lines` (#446): the lines in view from `top`,
 * or the last ones while it is `following`, its scroll track on its right
 * side, then a status row: the status, an optional button, and where the
 * view is in the lines. The wheel scrolls it, and a drag on the thumb moves
 * the view.
 */
export function PagerWindow({
  box,
  screen,
  title,
  lines,
  top,
  following,
  status,
  button,
  colors,
  onClose,
  onScroll,
  onDrag,
}: {
  box: WindowBox;
  screen: Screen;
  title: string;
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
  const rows = pagerRows(box);
  const inner = windowInner(box);
  const last = Math.max(0, lines.length - rows);
  const first = following ? last : Math.min(top, last);
  const buttonCells = button === undefined ? 0 : button.cells + CONTROL_GAP;
  const place = placeText(first, rows, lines.length, inner - buttonCells, following);
  // The status gets the cells the button and the place leave it.
  const room = Math.max(
    0,
    inner - buttonCells - (place === '' ? 0 : visualWidth(place) + CONTROL_GAP),
  );
  const lead = status.glyph === undefined ? '' : `${status.glyph}${spaces(GLYPH_GAP)}`;
  const words = fitWords(status.text, Math.max(0, room - visualWidth(lead))).trimEnd();
  return (
    <FloatingWindow
      box={box}
      screen={screen}
      title={title}
      track={{ length: lines.length, size: rows, first, offset: 0 }}
      mouse={{ wheel: onScroll, drag: onDrag }}
      colors={colors}
      onClose={onClose}
    >
      <box height={rows} flexDirection="column" flexShrink={0}>
        <LinesView lines={lines} top={first} rows={rows} colors={colors} />
      </box>
      <box height={PAGER_STATUS_GAP} flexShrink={0} />
      <box height={PAGER_STATUS_ROWS} flexDirection="row" flexShrink={0}>
        <text wrapMode="none">
          <span fg={status.glyphColor}>{lead}</span>
          <span fg={colors.muted}>{words}</span>
        </text>
        <box flexGrow={1} />
        {button === undefined ? null : (
          <>
            {button.node}
            <text>{spaces(CONTROL_GAP)}</text>
          </>
        )}
        <text wrapMode="none" fg={colors.muted}>
          {place}
        </text>
      </box>
    </FloatingWindow>
  );
}

/** A window button, as Copy to clipboard: its word on the cap's fill, or in brackets where there is none. */
export function WindowButton({
  label,
  colors,
  onPress,
}: {
  label: string;
  colors: Palette;
  onPress: () => void;
}): ReactNode {
  const pad = spaces(PILL_PADDING);
  return (
    <text wrapMode="none" onMouseDown={onPress}>
      <span fg={colors.text} bg={colors.cap} attributes={TextAttributes.BOLD}>
        {colors.cap === undefined
          ? `${GLYPHS.capLeft}${label}${GLYPHS.capRight}`
          : `${pad}${label}${pad}`}
      </span>
    </text>
  );
}

/** Cells a {@link WindowButton} takes. */
export const windowButtonCells = (label: string): number => visualWidth(label) + 2 * PILL_PADDING;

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
  // As wide as its longest line, up to the small windows' width.
  const widest = Math.max(
    ...shown.map((line) => line.reduce((sum, run) => sum + visualWidth(run.text), 0)),
  );
  const box = centredBox(
    Math.min(smallWindowWidth(screen.width), widest + WINDOW_FRAME_CELLS),
    shown.length + WINDOW_BORDER + 2 * WINDOW_BLOCK_GAP,
    screen.width,
    screen.height,
  );
  return (
    <FloatingWindow box={box} screen={screen} title="System" colors={colors} onClose={onClose}>
      <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
      <LinesView lines={shown} top={0} rows={shown.length} colors={colors} />
    </FloatingWindow>
  );
}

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

/** A pill rounded at both ends, its words on `fill` in `ink`, or inverted where there is no fill. */
function RoundPill({
  text,
  fill,
  ink,
}: { text: string; fill: ColorInput | undefined; ink: ColorInput | undefined }): ReactNode {
  const body = `${spaces(PILL_PADDING)}${text}${spaces(PILL_PADDING)}`;
  // With no fill there are no rounded ends to draw, so blanks keep their cells and the pill's place.
  if (fill === undefined)
    return (
      <>
        <span>{spaces(PILL_CAP_CELLS)}</span>
        <span attributes={TextAttributes.INVERSE | TextAttributes.BOLD}>{body}</span>
        <span>{spaces(PILL_CAP_CELLS)}</span>
      </>
    );
  return (
    <>
      <span fg={fill}>{GLYPHS.pillLeft}</span>
      <span fg={ink} bg={fill} attributes={TextAttributes.BOLD}>
        {body}
      </span>
      <span fg={fill}>{GLYPHS.pillRight}</span>
    </>
  );
}

/** Cells a {@link RoundPill} takes. */
const roundPillCells = (text: string): number =>
  visualWidth(text) + 2 * PILL_PADDING + 2 * PILL_CAP_CELLS;

/** The version pill: the version in the good colour's fill, rounded at both ends. */
const versionText = `v${ABOUT.version}`;

/** Whether the theme has colour, so the brand draws its own colours. Under `mono` it is plain. */
const hasColour = (colors: Palette): boolean => colors.good !== undefined;

/** The ink on a filled pill: the screen's colour, or the selected pill's text where there is none. */
const pillInk = (colors: Palette): ColorInput | undefined =>
  colors.screen ?? colors.pillSelectedText;

/** The wordmark with the version pill to its right, its middle row level with the pill. */
function WordmarkWithVersion({ colors }: { colors: Palette }): ReactNode {
  const rows = wordmark();
  return (
    <box flexDirection="column" flexShrink={0}>
      {rows.map((cells, y) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the wordmark's rows never reorder
        <box key={y} flexDirection="row" height={1}>
          <BrandRow cells={cells} colored={hasColour(colors)} />
          {y === 1 ? (
            <text wrapMode="none">
              {spaces(CONTROL_GAP)}
              <RoundPill text={versionText} fill={colors.good} ink={pillInk(colors)} />
            </text>
          ) : null}
        </box>
      ))}
    </box>
  );
}

/** Cells the wordmark and its version pill take. */
const WORDMARK_ROW_CELLS = WORDMARK_WIDTH + CONTROL_GAP + roundPillCells(versionText);

/**
 * The About window (#446): the wordmark, a `macup` pill and a version pill,
 * the package's description, then the author, the homepage and the licence
 * as bullet rows.
 */
export function AboutWindow({
  screen,
  colors,
  onClose,
}: {
  screen: Screen;
  colors: Palette;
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
  const rows =
    wordmark().length +
    WINDOW_BLOCK_GAP +
    LINE_ROWS +
    WINDOW_BLOCK_GAP +
    description.length +
    WINDOW_BLOCK_GAP +
    facts.length;
  const box = centredBox(
    width,
    rows + WINDOW_BORDER + 2 * WINDOW_BLOCK_GAP,
    screen.width,
    screen.height,
  );
  return (
    <FloatingWindow box={box} screen={screen} title="About" colors={colors} onClose={onClose}>
      <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
      {wordmark().map((cells, y) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the wordmark's rows never reorder
        <BrandRow key={y} cells={cells} colored={hasColour(colors)} />
      ))}
      <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
      <text wrapMode="none">
        <RoundPill text={ABOUT.name} fill={colors.pillSelected} ink={colors.pillSelectedText} />
        {spaces(CONTROL_GAP)}
        <RoundPill text={versionText} fill={colors.good} ink={pillInk(colors)} />
      </text>
      <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
      {description.map((line) => (
        <text key={line} wrapMode="none" fg={colors.muted}>
          {line}
        </text>
      ))}
      <box height={WINDOW_BLOCK_GAP} flexShrink={0} />
      {facts.map(([label, value]) => (
        <text key={label} wrapMode="none">
          <span fg={colors.accent}>{`${GLYPHS.bullet}${spaces(GLYPH_GAP)}`}</span>
          <span fg={colors.muted}>{label.padEnd(labelCells)}</span>
          <span fg={colors.text}>
            {fitWords(value, inner - GLYPH_CELLS - labelCells).trimEnd()}
          </span>
        </text>
      ))}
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
 * each, and on the right the Apple logo with the wordmark and version under
 * it, at the largest scale that fits. Where none fits, the list alone.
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
    const brand = Math.max(art.width, WORDMARK_ROW_CELLS);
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
  const box = centredBox(size.width, size.height, screen.width, screen.height);
  const listCells = Math.min(LOADING_LIST_CELLS, windowInner(box));
  return (
    <FloatingWindow
      box={box}
      screen={screen}
      title="Checking for updates"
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
            <WordmarkWithVersion colors={colors} />
          </box>
        )}
      </box>
    </FloatingWindow>
  );
}
