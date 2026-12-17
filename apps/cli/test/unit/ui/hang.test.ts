import { afterEach, describe, expect, it, vi } from 'vitest';
import { withUserActionSpinner } from '../../../src/commands/spinner';
import {
  activity,
  counter,
  error,
  info,
  setWrapColumns,
  streamLine,
  success,
  trace,
  traceError,
  warning,
} from '../../../src/ui/log';
import { paint } from '../../../src/ui/theme';
import { stripAnsi, visualWidth } from '../../../src/ui/width';
import { settle } from '../../fixtures/settle';
import { fakeTerminal } from '../../fixtures/terminal';

// The width dial is module state (ADR 0060), so every test restores it: a
// leaked width would wrap unrelated tests' rows.
afterEach(() => {
  setWrapColumns(undefined);
  vi.restoreAllMocks();
});

const NOTICES = { success, warning, error, info } as const;
// Every formatter that hangs: the four notices, the activity header with a
// plain message (the shape the spec names for the composite path; today's one
// caller always passes a counter), and the two traces under a notice.
const HANGING = { ...NOTICES, activity, trace, traceError } as const;

const LONG =
  'Homebrew reports 14 outdated formulae and 3 casks; run macup brew update to bring them current';
// A cask token long enough to wrap at 80: the header is
// macup's own text, so the break is hard and lands mid-token.
const NAME = 'homebrew/cask-versions/visual-studio-code-insiders-with-every-optional-component';

describe('hanging formatters with the width unset or zero', () => {
  it('return one row, the same string as before wrapping existed', () => {
    for (const formatter of Object.values(HANGING)) {
      const before = formatter(LONG);
      expect(before).not.toContain('\n');
      setWrapColumns(undefined);
      expect(formatter(LONG)).toBe(before);
      setWrapColumns(0);
      expect(formatter(LONG)).toBe(before);
    }
  });
});

/** The rows a person sees: the formatter's output split on newlines. */
function rows(text: string): string[] {
  return text.split('\n');
}

/**
 * Whether `rows`, read in order, are `message` with nothing lost or added
 * beyond the one separator space a break may consume at each row boundary.
 */
function reads(rows: string[], message: string): boolean {
  const escaped = rows.map((row) => row.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join(' ?')}$`).test(message);
}

/** The SGR parameters in `s`, in order: `39`, or `38;2;166;226;46` for a 24-bit colour. */
function sgrCodes(s: string): string[] {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: reading ANSI on purpose
  return [...s.matchAll(/\x1b\[([\d;]+)m/g)].map((m) => m[1] as string);
}

// The opening sequence of a role in the default theme, which paints in 24-bit
// colour: the form the wrapper has to carry across a break itself.
const opener = (style: (s: string) => string): string => style('x').split('x')[0] as string;
const GOOD = opener(paint(true).good);
const BAD = opener(paint(true).bad);
const MUTED = opener(paint(true).muted);

// What closes an SGR open these rows use: bold and dim, or a foreground.
function closeOf(code: string): string | undefined {
  if (code === '1' || code === '2') return '22';
  if (/^(3[0-7]|9[0-7]|38;[\d;]+)$/.test(code)) return '39';
  return undefined;
}

/** The SGR opens still unclosed at the end of `row`, so a painted span cannot bleed past it. */
function openSpans(row: string): string[] {
  const open: string[] = [];
  for (const code of sgrCodes(row)) {
    if (closeOf(code)) {
      open.push(code);
      continue;
    }
    // A close ends the innermost span it matches.
    for (let i = open.length - 1; i >= 0; i--) {
      if (closeOf(open[i] ?? '') === code) {
        open.splice(i, 1);
        break;
      }
    }
  }
  return open;
}

/** What a wrapped output must show: its width, where its rows hang, and the text they carry. */
interface HangExpectation {
  /** The terminal width every row must fit. */
  readonly columns: number;
  /** Where every continuation row's text starts. */
  readonly indent: number;
  /** The text the rows read back as, past the indents. */
  readonly text: string;
  /** Where the first row's text starts when the floor moved the indent back; else `indent`. */
  readonly first?: number;
  /** Names the formatter in a failure, for a loop over several. */
  readonly label?: string;
}

/**
 * The hang every wrapped output shares: more than one row, every row fits,
 * no row leaves a span open for the next row to inherit, every continuation
 * row is spaces up to `indent` and text from there, and the rows read back
 * as `text`. Returns those rows past the indents, for a case that asserts
 * more about the text.
 */
function expectHangs(out: string[], expected: HangExpectation): string[] {
  const { columns, indent, text, first = indent, label = '' } = expected;
  expect(out.length, label).toBeGreaterThan(1);
  for (const row of out) {
    expect(visualWidth(row), `${label} ${row}`).toBeLessThanOrEqual(columns);
    expect(openSpans(row), `${label} ${row}`).toEqual([]);
  }
  for (const row of out.slice(1)) {
    const plain = stripAnsi(row);
    expect(plain.slice(0, indent), `${label} ${row}`).toBe(' '.repeat(indent));
    expect(plain[indent], `${label} ${row}`).not.toBe(' ');
  }
  const body = out.map((row, i) => stripAnsi(row).slice(i === 0 ? first : indent));
  expect(reads(body, text), `${label} ${body.join('|')}`).toBe(true);
  return body;
}

/** Where the message column starts: cells before the message in the first row of an unwrapped notice. */
function messageColumn(notice: (msg: string) => string): number {
  setWrapColumns(0);
  const col = visualWidth(notice('x')) - 1;
  setWrapColumns(undefined);
  return col;
}

describe('hanging formatters at a set width', () => {
  for (const columns of [40, 60, 80]) {
    it(`at ${columns} columns, every row fits and every continuation hangs at the message column`, () => {
      for (const [name, formatter] of Object.entries(HANGING)) {
        const indent = messageColumn(formatter);
        setWrapColumns(columns);
        // Past the message column, the rows are the message again: the
        // prefix on the first row and the indent on the rest occupy the
        // same cells.
        expectHangs(rows(formatter(LONG)), { columns, indent, text: LONG, label: name });
      }
    });
  }
});

/**
 * Run `fn` with stdout reporting a TTY and `NO_COLOR` unset, so `useColor()`
 * paints; restores both after, once a returned promise settles.
 */
function withTty<T>(fn: () => T): T {
  const restoreTerminal = fakeTerminal({ stdout: true });
  vi.stubEnv('NO_COLOR', undefined);
  return settle(fn, () => {
    restoreTerminal();
    vi.unstubAllEnvs();
  });
}

describe('a coloured notice body', () => {
  it('closes its span at every row end and paints none of the indent', () => {
    withTty(() => {
      const indent = messageColumn(success);
      setWrapColumns(40);
      const out = rows(success(LONG));
      expectHangs(out, { columns: 40, indent, text: LONG });
      for (const row of out) {
        expect(row).toContain(GOOD);
        // The last SGR on a row is the foreground reset, so nothing bleeds
        // into the newline or the next row.
        expect(sgrCodes(row).at(-1), row).toBe('39');
      }
      for (const row of out.slice(1)) {
        // Plain spaces first, then the reopened green: the wrapper closes
        // before the newline and the formatter inserts the indent before
        // the reopen.
        expect(row.startsWith(`${' '.repeat(indent)}${GOOD}`), row).toBe(true);
      }
    });
  });
});

describe('a message with an embedded newline', () => {
  it('hangs its second paragraph at the message column, even when both fit', () => {
    setWrapColumns(80);
    const out = rows(warning('first paragraph\nsecond paragraph')).map(stripAnsi);
    expect(out).toEqual(['  ! first paragraph', '    second paragraph']);
  });

  it('wraps each paragraph and hangs every row of both', () => {
    const indent = messageColumn(info);
    setWrapColumns(40);
    // Without the indent the rows are the two paragraphs again; the
    // paragraph break reads like any other row boundary.
    expectHangs(rows(info(`${LONG}\n${LONG}`)), { columns: 40, indent, text: `${LONG} ${LONG}` });
  });
});

describe('the floor', () => {
  it('at 23 columns hangs at the base two cells, and every row still fits', () => {
    setWrapColumns(23);
    const out = rows(error(LONG));
    // At 23 cells the message column would leave 19, under the floor, so
    // the indent gives way to two. Below the floor a wrapped row would be at
    // most 21 cells wide; the rows should use that room.
    expectHangs(out, { columns: 23, indent: 2, first: 4, text: LONG });
    expect(Math.max(...out.map(visualWidth))).toBeGreaterThan(22);
  });

  it('at 12 columns returns the row unwrapped', () => {
    setWrapColumns(0);
    const plain = error(LONG);
    setWrapColumns(12);
    expect(error(LONG)).toBe(plain);
  });
});

describe('a fullwidth message', () => {
  it('counts two cells per character and every row still fits', () => {
    const indent = messageColumn(success);
    setWrapColumns(37);
    const wide = '日本語のパッケージ名'.repeat(4);
    const out = rows(success(wide));
    expectHangs(out, { columns: 37, indent, text: wide });
    // 37 less the message column leaves 33 cells: 16 characters a row,
    // never 33, which is what a code-unit count would have packed.
    expect([...stripAnsi(out[0] ?? '')].length - 4).toBe(16);
  });
});

describe('a body with leading spaces', () => {
  // The composite's per-package failure rows nest two spaces under their
  // backend's warning; the hang absorbs them so a wrapped row lands under
  // the name, whether or not colour put them inside a span.
  for (const colour of [false, true]) {
    it(`hangs under its text, colour ${colour ? 'on' : 'off'}`, () => {
      const run = colour ? withTty : <T>(fn: () => T) => fn();
      run(() => {
        const indent = messageColumn(warning) + 2;
        setWrapColumns(60);
        const out = rows(warning(`  ripgrep: ${LONG}`));
        expect(stripAnsi(out[0] ?? '').startsWith('  !   ripgrep:')).toBe(true);
        expectHangs(out, { columns: 60, indent, text: `ripgrep: ${LONG}` });
      });
    });
  }
});

describe('the activity header with a nested counter', () => {
  const TEXT = `3/12 Updating ${NAME}`;
  for (const columns of [40, 60, 80]) {
    it(`at ${columns} columns, every row fits and every continuation starts under 3/12`, () => {
      setWrapColumns(columns);
      const out = rows(activity(counter(3, 12, 'Updating', NAME)));
      const first = stripAnsi(out[0] ?? '');
      // The counter keeps its own two spaces after the glyph, so 3/12 sits
      // two cells past the header's message column, and the hang follows it.
      expect(first.startsWith('  ◐   3/12 Updating ')).toBe(true);
      const indent = first.indexOf('3/12');
      expect(indent).toBe(messageColumn(activity) + 2);
      expectHangs(out, { columns, indent, text: TEXT });
    });
  }

  it('with colour on, keeps the muted counter and the good name inside their rows', () => {
    withTty(() => {
      const indent = messageColumn(activity) + 2;
      setWrapColumns(40);
      const out = rows(activity(counter(3, 12, 'Updating', NAME)));
      expect(out[0]).toContain(`${MUTED}3/12\x1b[39m`);
      expectHangs(out, { columns: 40, indent, text: TEXT });
      for (const row of out.slice(1)) {
        // Plain cells up to 3/12, then the colour the wrapper reopened for the name.
        expect(row.startsWith(`${' '.repeat(indent)}${GOOD}`), row).toBe(true);
      }
    });
  });

  it('at 23 columns hangs at the base two cells, and at 12 goes out unwrapped', () => {
    setWrapColumns(23);
    // Under 3/12 would leave 17 cells, so the hang falls back to two, which
    // leaves 21.
    expectHangs(rows(activity(counter(3, 12, 'Updating', NAME))), {
      columns: 23,
      indent: 2,
      first: 6,
      text: TEXT,
    });

    setWrapColumns(0);
    const plain = activity(counter(3, 12, 'Updating', NAME));
    setWrapColumns(12);
    expect(activity(counter(3, 12, 'Updating', NAME))).toBe(plain);
  });
});

describe('the closer under its activity header', () => {
  // #237: the closer trimmed the counter's two spaces, so its 3/12 sat two
  // cells left of the header's. A step that succeeds prints no closer (ADR
  // 0108), so the failed closer is the one that lines up.
  it('puts its 3/12 at the column where the header put 3/12', async () => {
    const out: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((text: unknown) => {
      out.push(stripAnsi(String(text)));
    });
    setWrapColumns(80);
    await withTty(() =>
      withUserActionSpinner(
        { suppressBar: false },
        counter(3, 12, 'Updating', 'ripgrep'),
        async () => {
          throw new Error('no network');
        },
      ),
    ).catch(() => {});
    const [header = '', closer = ''] = out;
    expect(out).toHaveLength(2);
    expect(header.startsWith('  ◐ '), header).toBe(true);
    expect(closer.endsWith('3/12 Updating ripgrep failed.'), closer).toBe(true);
    expect(closer.indexOf('3/12')).toBe(header.indexOf('3/12'));
  });

  // Catches a closer that repeats the header when the step succeeds: the
  // run's report names the outcome.
  it('prints only the header when the step succeeds', async () => {
    const out: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((text: unknown) => {
      out.push(stripAnsi(String(text)));
    });
    await withTty(() =>
      withUserActionSpinner(
        { suppressBar: false },
        counter(3, 12, 'Updating', 'ripgrep'),
        async () => {},
      ),
    );
    expect(out).toHaveLength(1);
  });
});

describe('a trace under a wrapped notice', () => {
  it('hangs under its own detail text, two cells past the notice', () => {
    const noticeColumn = messageColumn(warning);
    const traceColumn = messageColumn(trace);
    expect(traceColumn).toBe(noticeColumn + 2);
    setWrapColumns(40);
    // Each hangs where its own text starts.
    const notice = rows(warning(LONG));
    const detail = rows(trace(LONG));
    const [noticeHead = '', detailHead = ''] = [notice[0], detail[0]].map((row) =>
      stripAnsi(row ?? ''),
    );
    expect(noticeHead.startsWith('  ! Homebrew')).toBe(true);
    expect(detailHead.startsWith('    ↳ Homebrew')).toBe(true);
    expectHangs(notice, { columns: 40, indent: noticeColumn, text: LONG });
    expectHangs(detail, { columns: 40, indent: traceColumn, text: LONG });
  });

  it('with colour on, keeps the muted detail closed at every row end and reopened after the indent', () => {
    withTty(() => {
      const indent = messageColumn(traceError);
      setWrapColumns(40);
      const out = rows(traceError(LONG));
      expect(out[0]).toContain(`${BAD}↳\x1b[39m`);
      expectHangs(out, { columns: 40, indent, text: LONG });
      for (const row of out.slice(1)) {
        expect(row.startsWith(`${' '.repeat(indent)}${MUTED}`), row).toBe(true);
      }
    });
  });
});

describe('the counter on its own', () => {
  // It is a body for `activity` and the closer, never printed alone, so it
  // carries no width logic: the same one row at any width.
  it('is one row at any width, the same string it was before wrapping existed', () => {
    setWrapColumns(0);
    const plain = counter(3, 12, 'Updating', NAME);
    expect(plain).toBe(`  3/12 Updating ${NAME}`);
    setWrapColumns(40);
    expect(counter(3, 12, 'Updating', NAME)).toBe(plain);
  });
});

describe('a streamed backend line', () => {
  // The one soft path (ADR 0060): breaks fall at spaces only, never inside a token.
  const PROSE =
    'npm WARN deprecated request@2.88.2: request has been deprecated, see the readme of the package for alternatives';
  const BLOB_URL = `https://ghcr.io/v2/homebrew/core/ripgrep/blobs/sha256:${'0123456789abcdef'.repeat(2)}0123`;
  // The base indent: the formatter's own two spaces, with no glyph after them.
  const INDENT = messageColumn(streamLine);

  it('with the width unset, zero, or under the floor returns one row, the same string as before', () => {
    expect(INDENT).toBe(2);
    const before = streamLine(PROSE);
    expect(before).not.toContain('\n');
    for (const columns of [undefined, 0, 12]) {
      setWrapColumns(columns);
      expect(streamLine(PROSE), String(columns)).toBe(before);
    }
  });

  it('at 40 columns folds at spaces and hangs every continuation at the base indent', () => {
    setWrapColumns(40);
    const out = rows(streamLine(PROSE));
    const body = expectHangs(out, { columns: 40, indent: INDENT, text: PROSE });
    // Every break landed on a space: the rows joined with one are the line
    // again, which a break inside a word would have padded.
    expect(body.map((row) => row.trimEnd()).join(' ')).toBe(PROSE);
  });

  it('at 40 columns leaves a 90-character URL whole on one row wider than 40', () => {
    expect(BLOB_URL.length).toBe(90);
    setWrapColumns(40);
    expect(streamLine(BLOB_URL)).toBe(`  ${BLOB_URL}`);
  });

  it('hangs the URL of a brew download line whole under the base indent', () => {
    setWrapColumns(40);
    const out = rows(streamLine(`==> Downloading ${BLOB_URL}`)).map((row) =>
      stripAnsi(row).trimEnd(),
    );
    expect(out).toEqual(['  ==> Downloading', `  ${BLOB_URL}`]);
  });

  it('puts a hash and a path that each overflow the row on one row each, with no blank row between', () => {
    const HASH = `sha256:${'0123456789abcdef'.repeat(4)}`;
    const PATH = '/opt/homebrew/Cellar/ripgrep/14.1.1/share/zsh/site-functions/_rg';
    setWrapColumns(50);
    const out = rows(streamLine(`${HASH} ${PATH}`)).map((row) => stripAnsi(row).trimEnd());
    expect(out).toEqual([`  ${HASH}`, `  ${PATH}`]);
  });

  it('hangs a line with its own leading spaces under its text, like a notice body', () => {
    // brew indents its caveats; the hang absorbs the indent as it does for
    // the composite's nested rows, so a wrapped caveat stays under itself.
    const CAVEAT =
      '    Please run brew doctor and report any problems you find before opening an issue';
    const indent = messageColumn(streamLine) + 4;
    setWrapColumns(40);
    const out = rows(streamLine(CAVEAT));
    expect(stripAnsi(out[0] ?? '').startsWith('      Please')).toBe(true);
    expectHangs(out, { columns: 40, indent, text: CAVEAT.trimStart() });
  });

  it('under the floor, keeps an indented line whose first token overflows on one row', () => {
    // At 24 columns the hang falls back to the base indent, and the path is
    // wider than the room past the line's own spaces; it stays on the first
    // row rather than leaving that row as spaces alone.
    const PATH = '    /opt/homebrew/Cellar/ripgrep/14.1.1/share/zsh/site-functions/_rg';
    setWrapColumns(24);
    expect(streamLine(PATH)).toBe(`  ${PATH}`);
  });

  it('with colour on, closes the muted span at every row end and reopens it after the indent', () => {
    withTty(() => {
      setWrapColumns(40);
      const out = rows(streamLine(PROSE));
      expectHangs(out, { columns: 40, indent: INDENT, text: PROSE });
      for (const row of out) expect(row).toContain(MUTED);
      for (const row of out.slice(1)) {
        // The indent is plain cells; the colour the wrapper closed at the
        // previous row end reopens only past it.
        expect(row.startsWith(`${' '.repeat(INDENT)}${MUTED}`), row).toBe(true);
      }
    });
  });
});
