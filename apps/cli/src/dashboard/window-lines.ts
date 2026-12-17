/**
 * The lines of the Dashboard's large windows (#446): Update, Doctor and
 * Help. A window says what it holds as {@link WindowLine}s, and
 * {@link layoutLines} lays them out at the window's width as rows of styled
 * runs. Every line wraps at its own indent, a check's message under its
 * message column and a key's words under their column, so one row is one
 * terminal row and the pager counts real rows.
 *
 * {@link placeText} is the pager's place in the lines, and {@link plainText}
 * is what Copy to clipboard puts there: the same words and glyphs, no colour.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { GLYPHS, type Role } from '../ui/theme';
import { visualWidth, wrapAnsiToWidth } from '../ui/width';
import type { HelpGroup } from './keymap';
import {
  CHECK_NAME_MAX,
  GLYPH_CELLS,
  GLYPH_GAP,
  HEAD_LEAD_GAP,
  HEAD_RULE_CELLS,
  HEAD_TITLE_GAP,
  LABEL_GAP,
  PILL_PADDING,
  WINDOW_LINE_INDENT,
  spaces,
} from './layout';
import type { RunLine, RunTone } from './session';

/**
 * One run of a drawn line: its text, its role, whether it is bold, and the
 * role of its fill. The doctor report's lines, a bundle preview's and a
 * window's share it.
 */
export interface LineRun {
  readonly text: string;
  readonly role?: Role;
  readonly bold?: boolean;
  readonly fill?: Role;
}

/** One drawn line. An empty line is a gap. */
export type ViewLine = readonly LineRun[];

/** How a result or a check came out, or that it still runs. */
export type Tone = 'good' | 'warning' | 'bad' | 'running';

/** A step's place in the run, as against a pager's place in its lines ({@link placeText}). */
export interface StepPlace {
  readonly index: number;
  readonly total: number;
}

/**
 * A step's place as it reads, `3 / 11`. Every surface that shows the place
 * builds it here, so the screen and the clipboard cannot drift apart (#601).
 */
export function placeLabel({ index, total }: StepPlace): string {
  return `${index} / ${total}`;
}

/** One line a window holds, before it is laid out at a width. */
export type WindowLine =
  | { readonly kind: 'blank' }
  /** A heading rule: `── 3 / 11   Upgrade fd ───────── brew formula ──`. */
  | {
      readonly kind: 'head';
      readonly title: string;
      /** The step's place in the run, read through {@link placeLabel}. */
      readonly place?: StepPlace;
      readonly right?: string;
    }
  /** A line of a tool's output, indented level with the results' words. */
  | { readonly kind: 'out'; readonly text: string }
  /** What an action came to, after its glyph. */
  | { readonly kind: 'result'; readonly tone: Tone; readonly text: string }
  /** One check: its glyph, its name in a fixed column, and its message. */
  | { readonly kind: 'check'; readonly tone: Tone; readonly name: string; readonly text: string }
  /** More about the check above, under its message and above its fix. */
  | { readonly kind: 'detail'; readonly text: string }
  /** How to fix the check above, after `↳`. */
  | { readonly kind: 'fix'; readonly text: string }
  /** A paragraph, in `role` or the body text's. */
  | { readonly kind: 'text'; readonly text: string; readonly role?: Role }
  /** A key on its cap, then what it does. */
  | { readonly kind: 'key'; readonly key: string; readonly text: string };

/** Each tone's glyph and role. A running line takes the spinner's frame for its glyph. */
const TONES: Readonly<Record<Tone, readonly [glyph: string, role: Role]>> = {
  good: [GLYPHS.success, 'good'],
  warning: [GLYPHS.warning, 'warning'],
  bad: [GLYPHS.error, 'bad'],
  running: [GLYPHS.ellipsis, 'accent'],
};

const toneGlyph = (tone: Tone, spinner: string | undefined): string =>
  tone === 'running' && spinner !== undefined ? spinner : TONES[tone][0];

/** `text` in rows of at most `cells` cells, broken between words, a long word cut. */
export function wrap(text: string, cells: number): string[] {
  if (text === '') return [''];
  return wrapAnsiToWidth(text, Math.max(1, cells), { hard: true });
}

/** The first row of `text` after `head`, and each row after it under `indent` blank cells. */
function hanging(
  head: readonly LineRun[],
  indent: number,
  text: string,
  width: number,
  role: Role | undefined,
): ViewLine[] {
  const [first = '', ...more] = wrap(text, width - indent);
  const run = (t: string): LineRun => (role === undefined ? { text: t } : { text: t, role });
  return [
    [...head, run(first)],
    ...more.map((row): ViewLine => [{ text: spaces(indent) }, run(row)]),
  ];
}

/**
 * The cells a column of `labels` takes, its gap included, at most `max`
 * before the gap. None where there are no labels, so a fix under a result
 * starts under the result's words.
 */
const columnCells = (labels: readonly string[], max: number): number =>
  labels.length === 0 ? 0 : Math.min(max, Math.max(...labels.map(visualWidth))) + LABEL_GAP;

/** `text` cut or padded to `cells` cells. */
const fit = (text: string, cells: number): string => {
  const cut = wrap(text, cells)[0] ?? '';
  return `${cut}${spaces(Math.max(0, cells - visualWidth(cut)))}`;
};

/** A heading rule across `width` cells. */
function headLine(line: Extract<WindowLine, { kind: 'head' }>, width: number): ViewLine {
  const ends = GLYPHS.rule.repeat(HEAD_RULE_CELLS);
  const lead = line.place === undefined ? '' : `${placeLabel(line.place)}${spaces(HEAD_LEAD_GAP)}`;
  const gap = spaces(HEAD_TITLE_GAP);
  const right = line.right === undefined ? '' : `${gap}${line.right}${gap}`;
  const used =
    HEAD_RULE_CELLS +
    HEAD_TITLE_GAP +
    visualWidth(lead) +
    visualWidth(line.title) +
    HEAD_TITLE_GAP +
    visualWidth(right) +
    (line.right === undefined ? 0 : HEAD_RULE_CELLS);
  const fill = GLYPHS.rule.repeat(Math.max(HEAD_RULE_CELLS, width - used));
  return [
    { text: `${ends}${gap}`, role: 'muted' },
    ...(lead === '' ? [] : [{ text: lead, role: 'muted' as const }]),
    { text: line.title, role: 'accent', bold: true },
    { text: `${gap}${fill}`, role: 'muted' },
    ...(line.right === undefined
      ? []
      : [
          { text: right, role: 'muted' as const },
          { text: ends, role: 'muted' as const },
        ]),
  ];
}

/**
 * `lines` laid out `width` cells wide: one {@link ViewLine} for each
 * terminal row. A check's name column and a key's column are as wide as the
 * longest name or key, so every message and every key's words start in one
 * column. `spinner` is the glyph of a line that still runs.
 */
export function layoutLines(
  lines: readonly WindowLine[],
  width: number,
  spinner?: string,
): ViewLine[] {
  const nameCells = columnCells(
    lines.flatMap((l) => (l.kind === 'check' ? [l.name] : [])),
    CHECK_NAME_MAX,
  );
  const keyCells = columnCells(
    lines.flatMap((l) => (l.kind === 'key' ? [l.key] : [])),
    Number.POSITIVE_INFINITY,
  );
  const indent = spaces(WINDOW_LINE_INDENT);
  // Where a check's message starts, and so its detail and fix too.
  const message = WINDOW_LINE_INDENT + GLYPH_CELLS + nameCells;
  return lines.flatMap((line): ViewLine[] => {
    switch (line.kind) {
      case 'blank':
        return [[]];
      case 'head':
        return [headLine(line, width)];
      // A tool's output keeps the results' indent, with no rule down its left (layout H).
      case 'out': {
        const lead = spaces(WINDOW_LINE_INDENT + GLYPH_CELLS);
        return wrap(line.text, width - visualWidth(lead)).map(
          (row): ViewLine => [
            { text: lead, role: 'muted' },
            { text: row, role: 'muted' },
          ],
        );
      }
      case 'result': {
        const [, role] = TONES[line.tone];
        const head: LineRun = {
          text: `${indent}${toneGlyph(line.tone, spinner)}${spaces(GLYPH_GAP)}`,
          role,
        };
        return hanging(
          [head],
          WINDOW_LINE_INDENT + GLYPH_CELLS,
          line.text,
          width,
          line.tone === 'running' ? 'muted' : 'text',
        );
      }
      case 'check': {
        const [, role] = TONES[line.tone];
        const head: LineRun[] = [
          { text: `${indent}${toneGlyph(line.tone, spinner)}${spaces(GLYPH_GAP)}`, role },
          { text: fit(line.name, nameCells - LABEL_GAP) + spaces(LABEL_GAP), role: 'text' },
        ];
        return hanging(
          head,
          message,
          line.text,
          width,
          line.tone === 'good' || line.tone === 'running' ? 'muted' : 'text',
        );
      }
      case 'detail':
        return hanging([{ text: spaces(message) }], message, line.text, width, 'muted');
      case 'fix': {
        const head = `${GLYPHS.trace}${spaces(GLYPH_GAP)}`;
        return hanging(
          [{ text: spaces(message) }, { text: head, role: 'info' }],
          message + visualWidth(head),
          line.text,
          width,
          'info',
        );
      }
      case 'text':
        return hanging(
          [{ text: indent }],
          WINDOW_LINE_INDENT,
          line.text,
          width,
          line.role ?? 'text',
        );
      case 'key': {
        // The cap's padding sits left of the indent, so the key starts in the paragraphs' column.
        const pad = spaces(PILL_PADDING);
        const lead = spaces(Math.max(0, WINDOW_LINE_INDENT - PILL_PADDING));
        const cap: LineRun = {
          text: `${pad}${line.key}${pad}`,
          role: 'text',
          bold: true,
          fill: 'cap',
        };
        const after = spaces(Math.max(LABEL_GAP, keyCells - visualWidth(line.key)));
        return hanging(
          [{ text: lead }, cap, { text: after }],
          visualWidth(lead) + visualWidth(cap.text) + visualWidth(after),
          line.text,
          width,
          'muted',
        );
      }
    }
  });
}

/**
 * Where a pager is in its lines, in at most `room` cells (#445 Round 7):
 * `Lines 90 → 131 / 200`, or `90→131 / 200` where that does not fit, with
 * `, following` or `↓` while it follows new output. Empty while every line
 * is in view: there is nothing to say where the view is.
 */
export function placeText(
  first: number,
  rows: number,
  total: number,
  room: number,
  following: boolean,
): string {
  if (total <= rows && first === 0) return '';
  const from = first + 1;
  const to = Math.min(total, first + rows);
  const wide = `Lines ${from} ${GLYPHS.arrow} ${to} / ${total}${following ? ', following' : ''}`;
  if (visualWidth(wide) <= room) return wide;
  return `${from}${GLYPHS.arrow}${to} / ${total}${following ? ` ${GLYPHS.down}` : ''}`;
}

/**
 * `lines` as plain text for the clipboard: one line each, no colour, the
 * glyphs kept. A heading reads `2 / 11  Update git  (brew formula)`.
 */
export function plainText(lines: readonly WindowLine[]): string {
  const pad = spaces(WINDOW_LINE_INDENT + GLYPH_CELLS);
  return lines
    .map((line) => {
      switch (line.kind) {
        case 'blank':
          return '';
        case 'head':
          return [
            line.place === undefined ? undefined : placeLabel(line.place),
            line.title,
            line.right === undefined ? undefined : `(${line.right})`,
          ]
            .filter((part) => part !== undefined)
            .join(spaces(LABEL_GAP));
        case 'out':
          return `${pad}${pad}${line.text}`;
        case 'result':
          return `${pad}${TONES[line.tone][0]} ${line.text}`;
        case 'check':
          return `${pad}${TONES[line.tone][0]} ${line.name}${spaces(LABEL_GAP)}${line.text}`;
        case 'detail':
          return `${pad}${pad}${line.text}`;
        case 'fix':
          return `${pad}${pad}${GLYPHS.trace} ${line.text}`;
        case 'text':
          return line.text;
        case 'key':
          return `${pad}${line.key}${spaces(LABEL_GAP)}${line.text}`;
      }
    })
    .join('\n');
}

/** The tone of a run's result line, by the tone the session said it in. */
const RESULT_TONES: Readonly<Partial<Record<RunTone, Tone>>> = {
  good: 'good',
  warning: 'warning',
  bad: 'bad',
};

/** How many of a run's output lines the run window keeps, past its step lines. */
export const RUN_KEEP = 500;

/**
 * A run's lines with the oldest output dropped past {@link RUN_KEEP}. Each
 * step line stays, so the run window keeps every package's heading. A run
 * says its results last, so they stay as well.
 */
export function keepRunLines(said: readonly RunLine[]): readonly RunLine[] {
  if (said.length <= RUN_KEEP) return said;
  const cut = said.length - RUN_KEEP;
  return said.filter((line, i) => i >= cut || line.step !== undefined);
}

/**
 * The run window's lines (#446) from the lines a run said: a heading rule
 * for each package's step, `── 3 / 11   Update fd  9.0.0 → 10.1.0 ──── brew
 * formula ──`, the tool's output under it, then a blank line
 * and each result with its glyph. `versions` gives a step's versions, from
 * its row. Once the run is `done`, a Summary heading ends it, with how many
 * results came out each way, where the run worked on a package. With
 * `summary` false, as when the queue at the window's top already lists each
 * package's outcome and versions, it has none, and a heading leaves the
 * versions to the queue.
 */
export function updateWindowLines(
  said: readonly RunLine[],
  done: boolean,
  versions: (key: string) => string | undefined,
  summary = true,
): WindowLine[] {
  const lines: WindowLine[] = [];
  // A blank line goes before the first result after a step's output.
  let resulting = false;
  for (const line of said) {
    if (line.tone === 'step') {
      if (lines.length > 0) lines.push({ kind: 'blank' });
      const step = line.step;
      if (step === undefined) {
        lines.push({ kind: 'head', title: line.text });
      } else {
        const range = summary ? versions(step.key) : undefined;
        lines.push({
          kind: 'head',
          place: { index: step.index, total: step.total },
          title: `${step.action} ${step.name}${range === undefined ? '' : `${spaces(LABEL_GAP)}${range}`}`,
          // `brew formula`, or `npm` alone where the kind is the plugin's name.
          right: step.kind === step.backend ? step.backend : `${step.backend} ${step.kind}`,
        });
      }
      resulting = false;
      continue;
    }
    const tone = RESULT_TONES[line.tone];
    if (tone === undefined) {
      lines.push({ kind: 'out', text: line.text });
      continue;
    }
    if (!resulting && lines.length > 0) lines.push({ kind: 'blank' });
    resulting = true;
    lines.push({ kind: 'result', tone, text: line.text });
  }
  // Where the queue lists how each package went, a line that only says one
  // went well repeats it; a warning or a failure says more, so it stays.
  if (!summary) {
    const kept = lines.filter((l) => !(l.kind === 'result' && l.tone === 'good'));
    // A dropped result leaves its blank line beside the next step's: keep one.
    return trimBlanks(
      kept.filter((l, i) => !(l.kind === 'blank' && kept[i - 1]?.kind === 'blank')),
    );
  }
  if (!done) return lines;
  const counts = new Map<string, { tone: Tone; count: number }>();
  for (const line of lines) {
    // `Updated: git` counts under `Updated`. A line with no package, such as
    // `Nothing to do`, counts under none.
    if (line.kind !== 'result' || !line.text.includes(':')) continue;
    const word = line.text.split(':')[0] ?? line.text;
    const now = counts.get(word);
    counts.set(word, { tone: line.tone, count: (now?.count ?? 0) + 1 });
  }
  // A Summary that would only repeat the run's one result, or its line with
  // no package such as `Nothing to do`, is left out: the result says it.
  const results = [...counts.values()].reduce((sum, c) => sum + c.count, 0);
  const steps = lines.some((l) => l.kind === 'head' && l.place !== undefined);
  if (lines.length > 0 && !steps && results <= 1) return lines;
  return [
    ...lines,
    ...(lines.length > 0 ? [{ kind: 'blank' } as const] : []),
    { kind: 'head', title: 'Summary' },
    { kind: 'blank' },
    ...(counts.size === 0
      ? [{ kind: 'result', tone: 'warning', text: 'Nothing changed' } as const]
      : [...counts].map(
          ([word, { tone, count }]): WindowLine => ({
            kind: 'result',
            tone,
            text: `${word}: ${count} ${count === 1 ? 'package' : 'packages'}`,
          }),
        )),
  ];
}

/** `lines` without the blank lines at its end. */
function trimBlanks(lines: WindowLine[]): WindowLine[] {
  let end = lines.length;
  while (end > 0 && lines[end - 1]?.kind === 'blank') end--;
  return lines.slice(0, end);
}

/**
 * The Help window's lines (#446): what macup is and does, then every key in
 * its group, each group under a heading rule, as the key map lists them.
 * `plugins` names the plugins the first paragraph lists.
 */
export function helpWindowLines(
  groups: readonly HelpGroup[],
  plugins: readonly string[],
): WindowLine[] {
  const about = [
    `One place to keep every package and app on your Mac up to date, and to install bundles of apps and tools for your workflows. Each source has a plugin: ${plugins.join(', ')}.`,
    'You list the packages you care about in one file, and macup calls them tracked. It asks each plugin for the installed and the latest versions, shows what is out of date, and updates what you choose. A pin sets the highest version macup installs for a package, and a skip list leaves a package alone. A bundle is a named set of packages you install on a new Mac in one step.',
    'This Dashboard shows the same packages as the command line and runs the same installs and updates. Every action here is also a command, such as macup brew update or macup doctor.',
  ];
  // How the keys work (#558), and the setting a Mac terminal needs for Alt.
  const keys = [
    'Typing filters the table at once, and Backspace takes a character off the filter. Every shortcut is Alt with a key, as alt+u updates. Inside a window, a menu or a dialog, its own keys work without Alt. esc steps back: it closes the window or menu on top, then clears the filter, then the marks, then quits.',
    'Terminal.app and iTerm2 type a character such as ü for Option with a key, unless Option acts as Meta. In Terminal.app, turn on Use Option as Meta key in Settings, Profiles, Keyboard. In iTerm2, set the Option key to Esc+ in Settings, Profiles, Keys. Ghostty, kitty and WezTerm report Alt by themselves.',
  ];
  // Each paragraph after a blank line.
  const paragraphs = (texts: readonly string[]): WindowLine[] =>
    texts.flatMap((text): WindowLine[] => [{ kind: 'blank' }, { kind: 'text', text }]);
  return [
    { kind: 'head', title: 'About macup' },
    ...paragraphs(about),
    { kind: 'blank' },
    { kind: 'head', title: 'Keys' },
    ...paragraphs(keys),
    ...groups.flatMap((group): WindowLine[] => [
      { kind: 'blank' },
      { kind: 'head', title: group.head },
      { kind: 'blank' },
      ...group.keys.map(([key, text]): WindowLine => ({ kind: 'key', key, text })),
    ]),
  ];
}
