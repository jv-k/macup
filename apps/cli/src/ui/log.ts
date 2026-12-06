/**
 * Every piece of formatted output macup prints: section pills, package rows,
 * notices, and the column formatter.
 *
 * Colour is resolved per call from `NO_COLOR` and TTY state rather than at
 * import, so piped output is plain without the caller branching.
 *
 * @module
 */

import { useColor as useColorFn } from '../runtime';
import { renderAppleLogo } from './logo';
import { GLYPHS, type Style, hasFill, paint, pillEnd, roundPills } from './theme';
import { splitLeadingSpaces, visualWidth, wrapAnsiToWidth } from './width';
import { renderWordmark } from './wordmark';

// Re-exported so existing importers (ui/pager, tests) keep importing
// visualWidth from ui/log; the implementation now lives in ui/width, shared
// with the status bar so there is one ANSI-strip + width definition.
export { visualWidth };

// The theme tokens live in ui/theme (ADR 0064): this module composes them
// into the pills, notices and package rows every view prints, and draws no
// colour or glyph of its own. Re-exported so renderers that already import
// this module reach the tokens through it.
export { GLYPHS, paint };
export type { Painter } from './theme';

// The status glyphs in their role colours. Getters, so the colour decision
// and the theme are read on every emit rather than fixed at import, and this
// module can be imported before stdout and NO_COLOR are settled (tests).
const SYM = {
  get success() {
    return paint().good(GLYPHS.success);
  },
  get warning() {
    return paint().warning(GLYPHS.warning);
  },
  get error() {
    return paint().bad(GLYPHS.error);
  },
  get info() {
    return paint().info(GLYPHS.info);
  },
  get bullet() {
    // The question role is the palette's magenta, the colour the bullet has always had.
    return paint().question(GLYPHS.bullet);
  },
  get arrow() {
    return paint().muted(GLYPHS.arrow);
  },
  get question() {
    return paint().accent(GLYPHS.question);
  },
};

// ── Section headers ─────────────────────────────────────────────
// Ink-inspired inverted-video titles: the label renders with fg/bg
// swapped so it reads as a solid pill rather than just tinted text.
// The pill ends are rounded powerline caps where the terminal is known
// to draw them, and a single-space pad elsewhere (ADR 0064). Both ends
// take one cell, so a pill is the same width in either style. Inside the
// ends the label has one cell of padding on each side (#401, was #362).

/** The label with its one cell of padding on each side, inside the pill's ends. */
const padded = (label: string): string => ` ${label} `;

/**
 * One inverted pill around `label`. `tone` sets the pill colour; pass the
 * identity function for a pill in the terminal's default foreground.
 */
function pill(label: string, tone: Style, color: boolean): string {
  if (!color) return label;
  const p = paint(true);
  if (!roundPills()) return tone(p.inverse(p.bold(` ${padded(label)} `)));
  const body = tone(p.inverse(p.bold(padded(label))));
  return `${tone(GLYPHS.pillLeft)}${body}${tone(GLYPHS.pillRight)}`;
}

/**
 * One pill around `label` in the theme's muted pill colours: its text over
 * its fill, the caps in the fill's colour. A theme that leaves the fill to the
 * terminal gets the inverted pill in the terminal's own colours.
 */
function mutedPill(label: string, color: boolean): string {
  if (!color) return label;
  if (!hasFill('pillMuted')) return pill(label, (s) => s, color);
  const p = paint(true);
  const body: Style = (s) => p.pillMuted(p.pillMutedText(p.bold(s)));
  if (!roundPills()) return body(` ${padded(label)} `);
  const end = pillEnd('pillMuted', true);
  return `${end(GLYPHS.pillLeft)}${body(padded(label))}${end(GLYPHS.pillRight)}`;
}

/** A section label in capitals, `count` as a parenthesised suffix. */
const sectionLabel = (text: string, count: number | undefined): string =>
  `${text.toUpperCase()}${count !== undefined ? ` (${count})` : ''}`;

function invertedLabel(
  text: string,
  count: number | undefined,
  tone: Style,
  color: boolean,
): string {
  return pill(sectionLabel(text, count), tone, color);
}

/** Section pill for what the command is about. The section role. `count` renders as a parenthesised suffix. */
export function header(text: string, count?: number, color: boolean = useColorFn()): string {
  return invertedLabel(text, count, paint(color).section, color);
}

/** Section pill for a completed group inside a section. The good role. `count` renders as a parenthesised suffix. */
export function subHeader(text: string, count?: number, color: boolean = useColorFn()): string {
  return invertedLabel(text, count, paint(color).good, color);
}

/** Section pill for a group needing action. The accent role. `count` renders as a parenthesised suffix. */
export function outdatedHeader(
  text: string,
  count?: number,
  color: boolean = useColorFn(),
): string {
  return invertedLabel(text, count, paint(color).accent, color);
}

/** Section pill for a group that failed. The bad role. `count` renders as a parenthesised suffix. */
export function errorHeader(text: string, count?: number, color: boolean = useColorFn()): string {
  return invertedLabel(text, count, paint(color).bad, color);
}

/** Section pill for a group that is present but not the point. The muted pill roles. `count` renders as a parenthesised suffix. */
export function dimmedHeader(text: string, count?: number, color: boolean = useColorFn()): string {
  // The pill's own fill and text colours, never the dim attribute: terminals
  // dim the text of an inverted cell but not its fill, so a dim cap would not
  // match a dim pill body. The fill serves the caps and the body.
  return mutedPill(sectionLabel(text, count), color);
}

/**
 * Inverse-video command badge (` macup `), the sibling of the pill headers:
 * same inverted-bold treatment, good tone. Used by the --version/--help splash so "this is a macup command" always
 * looks the same.
 */
export function badge(text: string, color: boolean = useColorFn()): string {
  return pill(text, paint(color).good, color);
}

// ── Hanging indent (ADR 0060) ───────────────────────────────────
// A notice wider than the terminal wraps at the terminal width, with every
// continuation row indented to the column where its message starts, so the
// message reads as one block under its glyph. The wrap
// lives here, in the formatter that built the prefix, because only the
// formatter knows where the message column is; `print` sees a finished row.
//
// The width is module state like the colour decision: `undefined` reads stdout's
// columns on every call (append-only rows never redraw, so a per-call read is
// the resize handling), a number forces it for tests, and 0 disables the wrap.

let wrapColumns: number | undefined;

/** Force the wrap width: a number fixes it, `0` disables wrapping, `undefined` restores the stdout read. */
export function setWrapColumns(columns: number | undefined): void {
  wrapColumns = columns;
}

/** Every notice formatter's own indent: the two spaces before the glyph. */
const BASE_INDENT = 2;
/** Below this many cells a hang makes rows too short to read, so the indent gives way, then the wrap. */
const WRAP_FLOOR = 20;

/** The width to fit output to: the forced dial, else stdout's columns when it is a terminal, else `undefined`. */
export function terminalColumns(): number | undefined {
  if (wrapColumns !== undefined) return wrapColumns;
  return process.stdout.isTTY ? process.stdout.columns : undefined;
}

/**
 * Wrap `body` under `prefix` with a hanging indent at the message column.
 * The indent is the prefix's visual width plus the body's leading spaces,
 * so a body that carries its own indent hangs under its text, not under the
 * glyph, whether or not colour put those spaces inside a span. Available
 * width is the terminal's less the indent; if that is under
 * the floor the indent falls back to the base two cells, and if it is still
 * under the floor the row goes out unwrapped, because a ribbon of three-word
 * rows reads worse than the terminal's own wrap. With no width (a pipe, CI,
 * or `setWrapColumns(0)`) the row is returned as built, byte for byte.
 * Colour is already on the body: the wrapper closes a span at a row end and
 * reopens it after the indent, so the indent spaces carry none. `hard` is
 * the wrapper's: on by default, since macup's own text splits a word wider
 * than the row rather than overflow it, and off for {@link streamLine}.
 */
function hang(prefix: string, body: string, opts: { hard?: boolean } = {}): string {
  const row = `${prefix}${body}`;
  const width = terminalColumns();
  if (!width) return row;
  if (!body.includes('\n') && visualWidth(row) <= width) return row;

  const { opens, lead, rest } = splitLeadingSpaces(body);
  const column = visualWidth(prefix) + lead.length;
  const indent = width - column >= WRAP_FLOOR ? column : BASE_INDENT;
  const available = width - indent;
  // The first row starts at the message column, the rest at the indent. When
  // the floor moved the indent back, the text is padded by the difference so
  // the wrapper sees the first row's true start, and the padding comes off
  // again; the wrapper trims nothing, so it is spaces in, spaces out. A
  // prefix that fills the row on its own leaves nothing to wrap.
  const pad = column - indent;
  if (available < WRAP_FLOOR || pad >= available) return row;

  const hard = opts.hard ?? true;
  const wrapped = wrapAnsiToWidth(`${' '.repeat(pad)}${opens}${rest}`, available, { hard });
  const [padded = '', ...more] = wrapped;
  const first = padded.slice(pad);
  // A soft-wrapped token wider than the room past the padding goes to the
  // next row whole, which would leave the first row as padding alone. The
  // token takes the first row instead, since spilling is the rule for it.
  const [head = '', ...tail] = !hard && first === '' && more.length > 0 ? more : [first, ...more];
  const hangStr = ' '.repeat(indent);
  return [`${prefix}${lead}${head}`, ...tail.map((r) => `${hangStr}${r}`)].join('\n');
}

// ── JSON owns stdout (ADR 0086) ─────────────────────────────────
// Under `--json`, stdout holds one JSON document and every human line goes to
// stderr (ADR 0056 rule 6, ADR 0067). The bit is module state like the wrap
// width and the look: bootstrap sets it once from the raw argv, `print` applies
// it at the write seam, and a verb asks it whether to build the document, so
// no verb chooses where a line goes.

let jsonOutput = false;

/** Set once by bootstrap from `--json`; tests set it and put it back, as with {@link setWrapColumns}. */
export function setJsonOutput(on: boolean): void {
  jsonOutput = on;
}

/** True when this run writes a JSON document: the verb builds it, and every human line goes to stderr. */
export function isJsonOutput(): boolean {
  return jsonOutput;
}

/**
 * A human line: console.log, or console.error under the json bit, so stdout
 * holds only the document. The one seam for view output.
 */
export function print(text: string): void {
  if (jsonOutput) console.error(text);
  else console.log(text);
}

/**
 * The run's JSON document on stdout, unframed (ADR 0042), two-space indented.
 * The only stdout write under the json bit.
 */
export function printDocument(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

/**
 * {@link print} straight to stdout, past `console`. For a full-screen
 * renderer that captures `console.log` while it runs, as OpenTUI does, and for
 * raw text that is the run's payload (a completion script, the init snippet),
 * which keeps stdout under the json bit.
 */
export function printDirect(text: string): void {
  process.stdout.write(`${text}\n`);
}

/** console.error for error output, the stderr twin of {@link print}. */
export function printErr(text: string): void {
  console.error(text);
}

// ── Package lines ───────────────────────────────────────────────

/**
 * The one rendering of "current → latest". Every surface that shows a
 * version bump (list rows, picker hints, outdated summary) goes through
 * this so the colours and the arrow always match: accent current, muted
 * arrow, good latest.
 */
export function versionTransition(
  current: string,
  latest: string,
  color: boolean = useColorFn(),
): string {
  const p = paint(color);
  return `${p.accent(current)} ${p.muted(GLYPHS.arrow)} ${p.good(latest)}`;
}

/** A package row that needs nothing. `pad` right-pads the name so a block of rows aligns. */
export function pkgUpToDate(name: string, version: string, pad: number): string {
  const p = paint();
  return `  ${SYM.success} ${p.bold(name.padEnd(pad))} ${p.good(version)}`;
}

/**
 * `curPad` right-pads the current version so the `→` arrows of a block
 * line up in a column; callers that render rows standalone leave it 0.
 */
export function pkgOutdated(
  name: string,
  current: string,
  latest: string,
  pad: number,
  curPad = 0,
): string {
  return `  ${SYM.warning} ${paint().bold(name.padEnd(pad))} ${versionTransition(current.padEnd(curPad), latest)}`;
}

/** A tracked package that is absent from the machine: muted and italic, since it is intent rather than state. */
export function pkgNotInstalled(name: string, pad: number): string {
  const p = paint();
  return `  ${SYM.error} ${p.italic(p.muted(name.padEnd(pad)))}`;
}

/**
 * Installed, but currency couldn't be determined (updateStatus 'unknown').
 * An accent `?` (SYM.question) marks it as "not verified", distinct from the
 * good up-to-date glyph (ADR 0036).
 */
export function pkgUncheckable(name: string, version: string, pad: number): string {
  const p = paint();
  const nm = p.muted(name.padEnd(pad));
  const ver = p.muted(version);
  return version ? `  ${SYM.question} ${nm} ${ver}` : `  ${SYM.question} ${nm}`;
}

/**
 * A package row the applist tracks, as `list --all` shows it (#5): the theme's
 * bullet (U+2022, never a middle dot) takes the first cell of the row's
 * two-space gutter, the way `git branch` marks the current branch, so a
 * marked row keeps its width and its columns.
 */
export function markTracked(row: string): string {
  return `${SYM.bullet}${row.slice(1)}`;
}

/** `text` with a capital first, for the start of a line. */
export const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** The one muted line under a listing with {@link markTracked} rows that says what the mark means. */
export function trackedLegend(): string {
  return `  ${paint().muted(`${GLYPHS.bullet} Tracked in applist.yaml`)}`;
}

// ── Per-package progress counter ────────────────────────────────

/**
 * `3/12 Updating ripgrep`: per-item progress during a bulk run. A body for
 * {@link activity} and for the `done.` closer, never printed alone, so it
 * composes the text and leaves the wrap to the formatter that prints it.
 */
export function counter(idx: number, total: number, action: string, name: string): string {
  const p = paint();
  return `  ${p.muted(`${idx}/${total}`)} ${action} ${p.good(name)}`;
}

// ── Secondary trace lines (one dim line under a message) ────────

// The shape both traces share: four spaces, the arrow, the muted detail, hung
// under the detail text, which is two cells past where the notice above hangs.
const TRACE_LEAD = '    ';
function traceRow(arrow: string, detail: string): string {
  return hang(`${TRACE_LEAD}${arrow} `, paint().muted(detail));
}

/** Where a trace's text starts: its lead, the arrow and the space after it. */
const TRACE_TEXT_COLUMN = ' '.repeat(visualWidth(`${TRACE_LEAD}${GLYPHS.trace} `));

/** A muted secondary line under a message: doctor's per-finding hints, and the "did you mean" on an unknown flag. */
export function trace(detail: string): string {
  return traceRow(paint().muted(GLYPHS.trace), detail);
}

/** A muted line with no arrow, in the column a {@link trace}'s text starts: doctor's detail lines, above its hint. */
export function traceDetail(detail: string): string {
  return hang(TRACE_TEXT_COLUMN, paint().muted(detail));
}

/** {@link trace} for a failure: same muted secondary shape, the arrow in the bad role. */
export function traceError(detail: string): string {
  return traceRow(paint().bad(GLYPHS.trace), detail);
}

// ── Message types ───────────────────────────────────────────────
// One row each until the message is wider than the terminal, then the rows
// hang at the message column (ADR 0060). Under a pipe they stay one row.

/** Notice with no verdict attached: progress, or a fact the user should see. */
export function info(msg: string): string {
  return hang(`  ${SYM.info} `, paint().info(msg));
}

/** Notice that an operation completed. Paired with the success glyph. */
export function success(msg: string): string {
  return hang(`  ${SYM.success} `, paint().good(msg));
}

/** Notice that something needs attention without having failed the run, so the exit code is unaffected. */
export function warning(msg: string): string {
  return hang(`  ${SYM.warning} `, paint().warning(msg));
}

/** Failure notice. Callers route it to stderr, so piped stdout stays parseable. */
export function error(msg: string): string {
  return hang(`  ${SYM.error} `, paint().bad(msg));
}

// ── Activity + streamed output (ADR 0043) ───────────────────────
// An install/update opens with an `activity()` header, streams the
// subprocess's own lines through `streamLine()`, and closes with
// `success()`/`error()`. All of it goes through print()/printErr(), so it
// stays one append-only transcript for direct commands
// — one path, no reserved rows.

/**
 * Opening line for a streamed operation: `◐ Updating homebrew…`. Hangs like
 * a notice. A {@link counter} body carries its own two spaces, and the hang
 * step folds them into the indent, so a wrapped header continues under `3/12`.
 */
export function activity(msg: string): string {
  return hang(`  ${paint().accent(GLYPHS.activity)} `, msg);
}

/**
 * One line of raw subprocess output, muted so it reads as subordinate
 * detail beneath the activity header and counters. Hangs like a notice, at
 * the base indent plus any leading spaces of its own, with soft breaks: the
 * text folds at spaces, and a token wider than the row (a URL, a hash) is
 * left whole on its own row, the one thing allowed to spill past the width,
 * so it stays one token a person can copy or grep for.
 */
export function streamLine(line: string): string {
  return hang('  ', paint().muted(line), { hard: false });
}

export { SYM };

// ── Layout helpers ──────────────────────────────────────────────

/**
 * Zip two multi-line strings into two columns. Shorter block is padded
 * vertically (centered by default) so the two columns align visually.
 */
export function sideBySide(
  left: string,
  right: string,
  opts: { gap?: number; vAlign?: 'top' | 'center' } = {},
): string {
  const gap = opts.gap ?? 2;
  const vAlign = opts.vAlign ?? 'center';
  const L = left.split('\n');
  const R = right.split('\n');
  const pad = (arr: string[], extra: number) => {
    if (extra <= 0) return;
    const top = vAlign === 'center' ? Math.floor(extra / 2) : 0;
    const bottom = extra - top;
    for (let i = 0; i < top; i++) arr.unshift('');
    for (let i = 0; i < bottom; i++) arr.push('');
  };
  if (L.length < R.length) pad(L, R.length - L.length);
  else if (R.length < L.length) pad(R, L.length - R.length);

  const maxL = Math.max(0, ...L.map(visualWidth));
  const spacer = ' '.repeat(gap);
  return L.map((line, i) => {
    const padding = ' '.repeat(Math.max(0, maxL - visualWidth(line)));
    return `${line}${padding}${spacer}${R[i] ?? ''}`;
  }).join('\n');
}

/**
 * Word-wrap `text` to `width` columns. Preserves embedded line breaks.
 * Words longer than `width` are placed on their own line (not broken
 * mid-word) — acceptable for URLs and short descriptions.
 */
export function wrapText(text: string, width: number): string[] {
  if (width <= 0) return [text];
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/\s+/).filter((w) => w.length > 0);
    let line = '';
    for (const w of words) {
      if (!line) {
        line = w;
      } else if (line.length + 1 + w.length <= width) {
        line = `${line} ${w}`;
      } else {
        out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  return out;
}

/** One label/description pair for the column formatter. */
export interface ColumnRow {
  /** Left column. May carry ANSI — it's measured with visualWidth and never wrapped. */
  label: string;
  /** Right column. MUST be plain text — it gets word-wrapped, so ANSI would corrupt widths. */
  desc: string;
}

/**
 * Render `{label, desc}` rows as an aligned two-column block sized to
 * `width`. The label column is the widest label plus `gap`, capped at 40%
 * of the width so one long label can't starve the descriptions; a label
 * wider than that cap takes its own line with the description hang-indented
 * beneath. Descriptions wrap to the remaining width and continuation lines
 * align under the first. Used by `--help` so it stays aligned from 40 to
 * 120 columns and falls back cleanly to 80 when piped. `descStyle` colors
 * the (plain, already-wrapped) description; labels are pre-styled by the
 * caller.
 */
export function formatColumns(
  rows: readonly ColumnRow[],
  opts: {
    width?: number;
    gap?: number;
    indent?: number;
    descStyle?: (s: string) => string;
  } = {},
): string {
  const width = opts.width ?? 80;
  const gap = opts.gap ?? 2;
  const indent = opts.indent ?? 2;
  const descStyle = opts.descStyle ?? ((s: string) => s);

  const maxLabel = Math.max(0, ...rows.map((r) => visualWidth(r.label)));
  const cap = Math.max(1, Math.floor(width * 0.4));
  const labelCol = Math.min(maxLabel, cap);
  // Fill the remaining width; floor at 1 so wrapText still makes progress on
  // an absurdly narrow terminal. No oversized minimum here — forcing e.g. 8
  // would push lines past `width` and break the sized-to-width contract.
  const descWidth = Math.max(1, width - indent - labelCol - gap);
  const lead = ' '.repeat(indent);
  const hang = ' '.repeat(indent + labelCol + gap);

  const out: string[] = [];
  for (const row of rows) {
    const descLines = wrapText(row.desc, descWidth);
    const labelWidth = visualWidth(row.label);
    if (labelWidth > labelCol) {
      // Label overflows its column: give it a line, hang-indent the desc.
      out.push(`${lead}${row.label}`);
      for (const line of descLines) out.push(`${hang}${descStyle(line)}`);
    } else {
      const spacer = ' '.repeat(labelCol - labelWidth + gap);
      out.push(`${lead}${row.label}${spacer}${descStyle(descLines[0] ?? '')}`);
      for (let i = 1; i < descLines.length; i++)
        out.push(`${hang}${descStyle(descLines[i] ?? '')}`);
    }
  }
  return out.join('\n');
}

/**
 * Compact splash for --version and --help. Layout:
 *
 *   [logo]    macup v1.0.0
 *   [logo]
 *   [logo]    • Author:   ...
 *   [logo]    • Homepage: ...
 *   [logo]
 *   [logo]    Install bundles of apps and tools
 *   [logo]    for your workflows, and keep every
 *   [logo]    package and app on your Mac up to
 *   [logo]    date from one place.
 *
 * The description wraps to the remaining column width so it never
 * overflows the terminal or leaks under the logo.
 *
 * With `art: 'wordmark'`, as `--help` asks, the macup wordmark sits on top
 * and the version below it, as in the Dashboard's About window, and no
 * Apple is drawn:
 *
 *   ┏┳┓┏━┓┏━╸╻ ╻┏━┓
 *   ┃┃┃┣━┫┃  ┃ ┃┣━┛
 *   ╹ ╹╹ ╹┗━╸┗━┛╹
 *
 *    v1.0.0
 *
 *   • Author:   ...
 */
export function splashBlock(opts: {
  version: string;
  description: string;
  author: string;
  homepage: string;
  color?: boolean;
  /** Set false to omit the Apple logo and render the header block alone. */
  logo?: boolean;
  /** `wordmark` draws the macup wordmark above the version in place of the Apple beside it. */
  art?: 'apple' | 'wordmark';
  /** Override terminal width (mostly for tests). Defaults to stdout.columns || 80. */
  termWidth?: number;
}): string {
  const color = opts.color ?? useColorFn();
  const termWidth = opts.termWidth ?? process.stdout.columns ?? 80;
  if (opts.art === 'wordmark') {
    const p = paint(color);
    return [
      renderWordmark(color),
      '',
      badge(`v${opts.version}`, color),
      '',
      `${SYM.bullet} Author:   ${opts.author}`,
      `${SYM.bullet} Homepage: ${p.underline(opts.homepage)}`,
      '',
      ...wrapText(opts.description, Math.max(24, termWidth - 2)).map((l) => p.muted(l)),
    ].join('\n');
  }
  const logo = opts.logo === false ? '' : renderAppleLogo({ color, scale: 0.76 });
  const logoWidth = Math.max(0, ...logo.split('\n').map(visualWidth));

  const gap = 3;

  // Author/Homepage lines can't be wrapped (URL + name are atomic), so
  // their plain width sets a hard floor on the right column. If that
  // floor plus the logo can't fit, fall back to a stacked layout —
  // otherwise the terminal reflows the Homepage line and shreds the
  // logo columns.
  const plainAuthor = `${SYM.bullet} Author:   ${opts.author}`;
  const plainHomepage = `${SYM.bullet} Homepage: ${opts.homepage}`;
  const rightFloor = Math.max(visualWidth(plainAuthor), visualWidth(plainHomepage));
  const sideBySideFits = logoWidth + gap + rightFloor + 2 <= termWidth;

  const rightWidth = sideBySideFits
    ? Math.max(rightFloor, termWidth - logoWidth - gap - 2)
    : Math.max(24, termWidth - 2);

  const versionBadge = badge(`macup v${opts.version}`, color);
  const p = paint(color);
  const homepage = p.underline(opts.homepage);
  const descLines = wrapText(opts.description, rightWidth).map((l) => p.muted(l));

  const header = [
    versionBadge,
    '',
    `${SYM.bullet} Author:   ${opts.author}`,
    `${SYM.bullet} Homepage: ${homepage}`,
    '',
    ...descLines,
  ].join('\n');

  if (opts.logo === false) return header;

  if (!sideBySideFits) {
    // Stacked: logo on top, blank line, then the header block. Keeps
    // the logo intact at any terminal width.
    return `${logo}\n\n${header}`;
  }

  return sideBySide(header, logo, { gap, vAlign: 'top' });
}
