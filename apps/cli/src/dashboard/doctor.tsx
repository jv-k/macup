/**
 * The doctor tab (#332): the system box, then each section of the doctor's
 * report and its summary, from the same checks and report types `macup
 * doctor` prints (`commands/doctor/report.ts`). The checks run the first time
 * the tab opens, and r runs them again. While they run the tab says so, and
 * when they do not finish it says why.
 *
 * The report is longer than most terminals, so it is drawn as lines the
 * scroll keys move through, the way the pager moves through text.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import type { CheckLevel, DoctorReport } from '../commands/doctor/report';
import { errorMessage } from '../plugins/probe';
import { type FactPart, SYSTEM_TITLE, systemFacts } from '../ui/system-box';
import { GLYPHS, type Role } from '../ui/theme';
import { clipToWidth, visualWidth } from '../ui/width';
import {
  BLOCK_GAP,
  BOX_PADDING,
  FACT_GAP,
  GLYPH_CELLS,
  GLYPH_GAP,
  TITLE_GAP,
  spaces,
} from './layout';
import type { Palette } from './pill';

/** Where the doctor's checks are: not run yet, running, done, or stopped short. */
export type DoctorState =
  | { readonly step: 'idle' }
  | { readonly step: 'running' }
  | { readonly step: 'done'; readonly report: DoctorReport }
  | { readonly step: 'failed'; readonly reason: string };

/** The doctor's state, and the function that runs its checks again. */
export interface Doctor {
  readonly state: DoctorState;
  run(): void;
}

/**
 * The doctor tab's checks. `check` runs them and resolves with the report. A
 * run that answers after a newer one started is dropped.
 */
export function useDoctor(check: () => Promise<DoctorReport>): Doctor {
  const [state, setState] = useState<DoctorState>({ step: 'idle' });
  const round = useRef(0);
  const run = useCallback(() => {
    const mine = ++round.current;
    setState({ step: 'running' });
    check().then(
      (report) => {
        if (round.current === mine) setState({ step: 'done', report });
      },
      (err: unknown) => {
        if (round.current === mine) setState({ step: 'failed', reason: errorMessage(err) });
      },
    );
  }, [check]);
  return { state, run };
}

/**
 * One run of a line {@link DoctorView} draws: its text, its role, and whether
 * it is bold. The doctor report's lines and a bundle preview's share it.
 */
export interface LineRun {
  readonly text: string;
  readonly role?: Role;
  readonly bold?: boolean;
}

/** One line {@link DoctorView} draws: the doctor tab's, or a bundle preview's. An empty line is a gap. */
export type DoctorLine = readonly LineRun[];

const LEVELS: Readonly<Record<CheckLevel, readonly [glyph: string, role: Role]>> = {
  ok: [GLYPHS.success, 'good'],
  warn: [GLYPHS.warning, 'warning'],
  error: [GLYPHS.error, 'bad'],
};

/** The blank lines between two blocks of the report. */
const gap = (): DoctorLine[] => Array.from({ length: BLOCK_GAP }, () => []);

const cells = (parts: readonly FactPart[]): number =>
  parts.reduce((sum, part) => sum + visualWidth(part.text), 0);

/**
 * A fact's value in rows of at most `room` cells, broken between its runs, so
 * a long backend list wraps under its own column. A run wider than a whole
 * row is cut.
 */
function wrapParts(parts: readonly FactPart[], room: number): FactPart[][] {
  const out: FactPart[][] = [[]];
  for (const part of parts) {
    const row = out[out.length - 1] as FactPart[];
    if (row.length > 0 && cells(row) + visualWidth(part.text) > room) {
      // A new row starts with a word, never the space or comma between two.
      if (part.text.trim() === '' || part.text.trim() === ',') continue;
      out.push([{ ...part, text: clipToWidth(part.text, room) }]);
    } else {
      row.push({ ...part, text: clipToWidth(part.text, room - cells(row)) });
    }
  }
  return out;
}

/** The system box in `width` cells: a rounded frame with its title in the top border. */
function systemBox(report: DoctorReport, width: number): DoctorLine[] {
  if (report.system === undefined) return [];
  const facts = systemFacts(report.system);
  const labelCells = Math.max(...facts.map((f) => f.label.length)) + FACT_GAP;
  const natural = labelCells + Math.max(...facts.map((f) => cells(f.value)));
  const edge = visualWidth(GLYPHS.side) + BOX_PADDING;
  const inner = Math.max(labelCells + 1, Math.min(natural, width - 2 * edge));
  const side: LineRun = { text: GLYPHS.side, role: 'muted' };
  const pad = spaces(BOX_PADDING);
  const body = facts.flatMap(({ label, value }) =>
    wrapParts(value, inner - labelCells).map(
      (parts, i): DoctorLine => [
        side,
        { text: `${pad}${(i === 0 ? label : '').padEnd(labelCells)}`, role: 'muted' },
        ...parts.map((part): LineRun => (part.role === undefined ? { text: part.text } : part)),
        { text: `${spaces(inner - labelCells - cells(parts))}${pad}` },
        side,
      ],
    ),
  );
  // The title sits in the top border after one rule segment: `╭─ SYSTEM ───╮`.
  const lead = `${GLYPHS.cornerTopLeft}${GLYPHS.rule}`;
  const title = `${spaces(TITLE_GAP)}${SYSTEM_TITLE}${spaces(TITLE_GAP)}`;
  const across = inner + 2 * BOX_PADDING;
  const rule = (n: number) => GLYPHS.rule.repeat(Math.max(0, n));
  return [
    [
      { text: lead, role: 'muted' },
      { text: title, role: 'section', bold: true },
      {
        text: `${rule(across - (visualWidth(lead) - visualWidth(GLYPHS.cornerTopLeft)) - title.length)}${GLYPHS.cornerTopRight}`,
        role: 'muted',
      },
    ],
    ...body,
    [
      {
        text: `${GLYPHS.cornerBottomLeft}${rule(across)}${GLYPHS.cornerBottomRight}`,
        role: 'muted',
      },
    ],
  ];
}

/** The report's sections: each head, its findings with a hint under any that has one. */
function sections(report: DoctorReport): DoctorLine[] {
  return report.sections.flatMap((section) => {
    const pad = Math.max(...section.results.map((r) => r.label.length)) + FACT_GAP;
    return [
      ...gap(),
      [{ text: section.title.toUpperCase(), role: 'section', bold: true }],
      ...section.results.flatMap((r): DoctorLine[] => {
        const [glyph, role] = LEVELS[r.level];
        return [
          [
            { text: `${glyph}${spaces(GLYPH_GAP)}`, role },
            { text: r.label.padEnd(pad), role: 'text' },
            { text: r.detail ?? '', role: 'muted' },
          ],
          ...(r.hint === undefined
            ? []
            : [
                [
                  {
                    text: `${spaces(GLYPH_CELLS)}${GLYPHS.trace}${spaces(GLYPH_GAP)}${r.hint}`,
                    role: 'muted' as const,
                  },
                ],
              ]),
        ];
      }),
    ];
  });
}

/** The summary line: how many findings at each level, in the role of the worst. */
function summary(report: DoctorReport): DoctorLine {
  const { ok, warnings, errors } = report.summary;
  const level: CheckLevel = errors > 0 ? 'error' : warnings > 0 ? 'warn' : 'ok';
  const [glyph, role] = LEVELS[level];
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  return [
    { text: `${glyph}${spaces(GLYPH_GAP)}`, role },
    {
      text: `${ok} ok, ${plural(warnings, 'warning')}, ${plural(errors, 'error')}`,
      role,
      bold: true,
    },
  ];
}

/** The whole report as lines `width` cells wide: the system box, the sections, then the summary. */
export function doctorLines(report: DoctorReport, width: number): DoctorLine[] {
  return [...systemBox(report, width), ...sections(report), ...gap(), summary(report)];
}

/** `rows` lines of the report from `top`. */
export function DoctorView({
  lines,
  top,
  rows,
  colors,
}: {
  lines: readonly DoctorLine[];
  top: number;
  rows: number;
  colors: Palette;
}): ReactNode {
  return lines.slice(top, top + rows).map((line, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a line's place in the view is its identity
    <text key={i} wrapMode="none">
      {line.length === 0
        ? ' '
        : line.map((run, j) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: the runs of a line never reorder
              key={j}
              fg={run.role === undefined ? undefined : colors[run.role]}
              attributes={run.bold ? TextAttributes.BOLD : 0}
            >
              {run.text}
            </span>
          ))}
    </text>
  ));
}
