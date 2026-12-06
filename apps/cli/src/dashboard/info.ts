/**
 * The Info sidebar (#497): what the backend's own info command says about the
 * row at the cursor, in a card on the right of the package card, or in a
 * floating window where the screen is too narrow for it. This module is its
 * pure part: how wide the card is, whether it docks, the result each row
 * keeps for the session, and the lines the card draws.
 *
 * The card's first line is the command, after a faint `$`. The output follows
 * a blank line, its `==>` heading lines in the accent colour. A line too long
 * for the card wraps between words, and its rest sits two cells in, so a path
 * or a URL stays whole.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { stripVTControlCharacters } from 'node:util';
import { GLYPHS, type Role } from '../ui/theme';
import { visualWidth, wrapAnsiToWidth } from '../ui/width';
import {
  CARD_BORDER_ROWS,
  GLYPH_GAP,
  INFO_DOCK_MIN_WIDTH,
  INFO_MAX_CELLS,
  INFO_MIN_CELLS,
  INFO_SHARE,
  INFO_WINDOW_ROOM,
  INFO_WRAP_INDENT,
  spaces,
} from './layout';
import type { InfoOutcome } from './session';
import type { LineRun, ViewLine } from './window-lines';

/** What the sidebar holds for one row: its command still running, or what it came to. */
export type InfoEntry = { readonly kind: 'running' } | InfoOutcome;

/** Each row's entry, by its row key, kept for the session. */
export type InfoCache = ReadonlyMap<string, InfoEntry>;

/** What the card says for a row whose backend has no info command. */
export const NO_INFO = 'This backend has no info command.';

/** Cells a tab in a backend's output takes, so the columns `go version -m` prints stay apart. */
const TAB_CELLS = 4;

/** Cells the Info sidebar takes on a screen `width` wide: a third, from 36 to 48. */
export const infoCells = (width: number): number =>
  Math.min(INFO_MAX_CELLS, Math.max(INFO_MIN_CELLS, Math.floor(width * INFO_SHARE)));

/** Whether a screen `width` wide has room for the sidebar, rather than a floating window. */
export const infoDocks = (width: number): boolean => width >= INFO_DOCK_MIN_WIDTH;

/**
 * Rows the floating Info window takes, its border with them, for `lines`
 * lines on a screen `height` rows tall: as many as the lines need, short of
 * the top bar and the bottom bar. Past that the window scrolls.
 */
export const infoWindowRows = (lines: number, height: number): number =>
  Math.min(lines + CARD_BORDER_ROWS, height - INFO_WINDOW_ROOM);

/** The cache once the command for the row `key` starts. */
export function infoStarted(cache: InfoCache, key: string): InfoCache {
  return new Map(cache).set(key, { kind: 'running' });
}

/**
 * The cache once the command for the row `key` came to `outcome`. The row
 * keeps it while it is the row `selected`. Otherwise it is dropped, so the
 * row runs its command again when the cursor comes back to it.
 */
export function infoArrived(
  cache: InfoCache,
  key: string,
  selected: string | undefined,
  outcome: InfoOutcome,
): InfoCache {
  const next = new Map(cache);
  if (key === selected) next.set(key, outcome);
  else next.delete(key);
  return next;
}

/** `row` cut into pieces of at most `cells` cells, for a word wider than its row. */
function pieces(row: string, cells: number): string[] {
  const out: string[] = [];
  let piece = '';
  for (const ch of row) {
    if (piece !== '' && visualWidth(piece + ch) > cells) {
      out.push(piece);
      piece = '';
    }
    piece += ch;
  }
  return [...out, piece];
}

/**
 * `text` in rows of at most `cells` cells, broken between words. A word, as
 * a path or a URL, that fits no row starts a row of its own, and only a word
 * wider than the row is cut.
 */
function rowsOf(text: string, cells: number): string[] {
  const width = Math.max(1, cells);
  return wrapAnsiToWidth(text, width).flatMap((row) => pieces(row, width));
}

/**
 * `text` after `head` in rows `cells` wide: its first row beside the head,
 * then the rest in rows {@link INFO_WRAP_INDENT} cells in.
 */
function hangRows(head: readonly LineRun[], text: string, cells: number, role: Role): ViewLine[] {
  const headCells = head.reduce((sum, run) => sum + visualWidth(run.text), 0);
  const [first = ''] = rowsOf(text, cells - headCells);
  // The rows joined are the text, the space at a break kept at a row's end
  // or the next row's start.
  const rest = text.slice(first.length).replace(/^ /, '');
  return [
    [...head, { text: first.trimEnd(), role }],
    ...(rest === ''
      ? []
      : rowsOf(rest, cells - INFO_WRAP_INDENT).map(
          (row): ViewLine => [{ text: spaces(INFO_WRAP_INDENT) }, { text: row, role }],
        )),
  ];
}

/** One line of a backend's output as it can be drawn: no escapes, and tabs as spaces. */
const plain = (line: string): string =>
  stripVTControlCharacters(line).replaceAll('\t', spaces(TAB_CELLS));

/** The role of the output line at `index`: a `==>` heading in the accent colour, the first line as body text. */
const outputRole = (line: string, index: number): Role =>
  line.startsWith('==>') ? 'accent' : index === 0 ? 'text' : 'muted';

/**
 * The lines the card draws for `entry`, `cells` wide: the spinner while the
 * command runs, then the command after a faint `$`, a blank line and the
 * output, or what stopped it.
 */
export function infoLines(
  entry: InfoEntry | undefined,
  cells: number,
  spinner: string,
): ViewLine[] {
  if (entry === undefined || entry.kind === 'running') {
    return [
      [
        { text: `${spinner}${spaces(GLYPH_GAP)}`, role: 'accent' },
        { text: 'Running', role: 'muted' },
      ],
    ];
  }
  if (entry.kind === 'none') return hangRows([], NO_INFO, cells, 'muted');
  if (entry.kind === 'failed') {
    return hangRows(
      [{ text: `${GLYPHS.error}${spaces(GLYPH_GAP)}`, role: 'bad' }],
      entry.reason,
      cells,
      'bad',
    );
  }
  const { command, lines } = entry.info;
  return [
    ...hangRows([{ text: `$${spaces(GLYPH_GAP)}`, role: 'muted' }], command, cells, 'text'),
    [],
    ...lines.flatMap((line, i) =>
      line.trim() === '' ? [[]] : hangRows([], plain(line), cells, outputRole(line, i)),
    ),
  ];
}
