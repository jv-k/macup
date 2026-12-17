/**
 * The doctor in the Dashboard (#332, #446): the checks `macup doctor` runs,
 * from the same checks and report types it prints
 * (`commands/doctor/report.ts`). D opens them in the Doctor window, which
 * runs them the first time, and r runs them again. The System window shows
 * the report's machine facts. While the checks run the window says so, and
 * when they do not finish it says why.
 *
 * The report is longer than most terminals, so the Doctor window pages it.
 * A finding with a fix, App Store apps with no ID (#730), gives the window a
 * Fix IDs button: it tracks the apps again, which writes their IDs, says what
 * it wrote and the candidates for an app it could not match, then runs the
 * checks again.
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import type { CheckLevel, DoctorFix, DoctorReport } from '../commands/doctor/report';
import { ErrPluginUnavailable } from '../errors';
import { trackByIdCommand } from '../plugins/helpers';
import {
  type ApplistStore,
  type ApplistWriteResult,
  type TrackChange,
  trackPackages,
  unmatchedWhy,
} from '../plugins/operations';
import { errorMessage } from '../plugins/probe';
import type { Plugin, PluginContext } from '../plugins/types';
import { capital } from '../ui/log';
import { type FactPart, systemFacts } from '../ui/system-box';
import { clipToWidth, visualWidth } from '../ui/width';
import { FACT_GAP } from './layout';
import type { Palette } from './pill';
import type { LineRun, Tone, ViewLine, WindowLine } from './window-lines';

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
 * The doctor's checks. `check` runs them and resolves with the report. A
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

/** What the Fix IDs button's track wrote, or why it did not (#730). */
export type FixResult = ApplistWriteResult<TrackChange>;

/** Where the Fix IDs button's track is: not run, running, done, or stopped short. */
export type FixState =
  | { readonly step: 'idle' }
  | { readonly step: 'running' }
  | { readonly step: 'done'; readonly fix: DoctorFix; readonly result: FixResult }
  | { readonly step: 'failed'; readonly reason: string };

/** The fix's state, and the function that runs it. */
export interface Fix {
  readonly state: FixState;
  run(fix: DoctorFix): void;
}

/**
 * What the Fix IDs button runs (#730): the track `macup <plugin> track
 * <names>` runs, through the plugin the fix names, so the button writes what
 * the doctor's hint would.
 * @throws ErrPluginUnavailable when no plugin here has the fix's id.
 */
export function trackForFix(
  plugins: readonly Plugin[],
  store: ApplistStore,
  ctx: PluginContext,
): (fix: DoctorFix) => Promise<FixResult> {
  return async (fix) => {
    const plugin = plugins.find((p) => p.manifest.id === fix.plugin);
    if (plugin === undefined)
      throw new ErrPluginUnavailable(fix.plugin, 'its plugin is not on this Mac');
    return trackPackages(plugin, store, fix.names, undefined, { ctx });
  };
}

/**
 * The Fix IDs button's track (#730). `track` runs it and resolves with what
 * it wrote, then `after` runs the checks again, so the window shows the
 * finding gone, or still there for an app it could not match.
 */
export function useFix(track: (fix: DoctorFix) => Promise<FixResult>, after: () => void): Fix {
  const [state, setState] = useState<FixState>({ step: 'idle' });
  const run = useCallback(
    (fix: DoctorFix) => {
      setState({ step: 'running' });
      track(fix).then(
        (result) => {
          setState({ step: 'done', fix, result });
          after();
        },
        (err: unknown) => setState({ step: 'failed', reason: errorMessage(err) }),
      );
    },
    [track, after],
  );
  return { state, run };
}

/** The first fix the report offers, or undefined when no finding has one. */
export function doctorFix(state: DoctorState): DoctorFix | undefined {
  if (state.step !== 'done') return undefined;
  for (const section of state.report.sections)
    for (const r of section.results) if (r.fix !== undefined) return r.fix;
  return undefined;
}

export type { LineRun, ViewLine } from './window-lines';

const TONES: Readonly<Record<CheckLevel, Tone>> = {
  ok: 'good',
  warn: 'warning',
  error: 'bad',
};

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

/**
 * The System window's card (#446): each fact's label in a muted column, then
 * its value, a long value wrapped under its own column, `width` cells wide.
 */
export function systemLines(report: DoctorReport, width: number): ViewLine[] {
  if (report.system === undefined) return [];
  const facts = systemFacts(report.system);
  const labelCells = Math.max(...facts.map((f) => f.label.length)) + FACT_GAP;
  return facts.flatMap(({ label, value }) =>
    wrapParts(value, Math.max(1, width - labelCells)).map(
      (parts, i): ViewLine => [
        { text: (i === 0 ? label : '').padEnd(labelCells), role: 'muted' },
        ...parts.map((part): LineRun => ({ text: part.text, role: part.role ?? 'text' })),
      ],
    ),
  );
}

/** The summary at the top of the Doctor window: how many checks came out each way. */
function summary(report: DoctorReport): WindowLine {
  const { ok, warnings, errors } = report.summary;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  return {
    kind: 'result',
    tone: errors > 0 ? 'bad' : warnings > 0 ? 'warning' : 'good',
    // A count of none is left out, as `macup bundle list`'s total does.
    text: [
      `${ok} passed`,
      ...(warnings > 0 ? [plural(warnings, 'warning')] : []),
      ...(errors > 0 ? [plural(errors, 'error')] : []),
    ].join(', '),
  };
}

/** `text` as a sentence: a full stop at its end unless it ends in one already. */
const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/**
 * What the Fix IDs button did (#730), above the report: the IDs it wrote, and
 * each app it could not match with its candidates, ID first. Nothing before
 * it runs.
 */
function fixLines(state: FixState): WindowLine[] {
  if (state.step === 'idle') return [];
  if (state.step === 'running')
    return [{ kind: 'result', tone: 'running', text: 'Looking up the IDs' }, { kind: 'blank' }];
  if (state.step === 'failed')
    return [
      { kind: 'result', tone: 'bad', text: `The IDs were not written. ${sentence(state.reason)}` },
      { kind: 'blank' },
    ];
  const { fix, result } = state;
  if (!result.saved)
    return [
      {
        kind: 'result',
        tone: 'bad',
        text: `The IDs were not saved. ${sentence(errorMessage(result.error))}`,
      },
      { kind: 'blank' },
    ];
  const { added, identified, ids, unmatched } = result.change;
  const wrote = [...identified, ...added].map((n) => `${n} (${ids[n]})`);
  return [
    ...(wrote.length > 0
      ? [
          {
            kind: 'result' as const,
            tone: 'good' as const,
            text: `Wrote the ID of ${wrote.join(', ')}`,
          },
        ]
      : []),
    ...unmatched.flatMap((u): WindowLine[] => [
      {
        kind: 'check',
        tone: 'warning',
        name: u.input,
        text: `${capital(unmatchedWhy(u))}.${u.candidates.length > 0 ? ' Its candidates:' : ''}`,
      },
      ...u.candidates.map((c): WindowLine => ({ kind: 'detail', text: `${c.id}  ${c.name}` })),
      { kind: 'fix', text: `Track it by ID: ${trackByIdCommand(fix.plugin)}` },
    ]),
    { kind: 'blank' },
  ];
}

/**
 * The Doctor window's lines (#446): the summary, then each section of the
 * report under a heading rule that counts its checks, each check with its
 * glyph, its name and its message, its detail lines under the message, and
 * the fix under one that has a hint. What the Fix IDs button did comes
 * first (#730). A run that did not finish says why.
 */
export function doctorWindowLines(
  state: DoctorState,
  fix: FixState = { step: 'idle' },
): WindowLine[] {
  const above = fixLines(fix);
  if (state.step === 'failed')
    return [
      ...above,
      { kind: 'result', tone: 'bad', text: `The checks did not finish. ${sentence(state.reason)}` },
    ];
  if (state.step !== 'done')
    return [...above, { kind: 'result', tone: 'running', text: 'Checking' }];
  const { report } = state;
  return [
    ...above,
    summary(report),
    ...report.sections.flatMap((section): WindowLine[] => [
      { kind: 'blank' },
      {
        kind: 'head',
        title: section.title,
        right: `${section.results.length} ${section.results.length === 1 ? 'check' : 'checks'}`,
      },
      { kind: 'blank' },
      ...section.results.flatMap((r): WindowLine[] => [
        { kind: 'check', tone: TONES[r.level], name: r.label, text: r.detail ?? '' },
        ...(r.detailLines ?? []).map((text): WindowLine => ({ kind: 'detail', text })),
        ...(r.hint === undefined ? [] : [{ kind: 'fix' as const, text: r.hint }]),
      ]),
    ]),
  ];
}

/** `rows` of `lines` from `top`: a bundle preview's, or a window's. */
export function LinesView({
  lines,
  top,
  rows,
  colors,
}: {
  lines: readonly ViewLine[];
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
              {...(run.fill === undefined ? {} : { bg: colors[run.fill] })}
              attributes={run.bold ? TextAttributes.BOLD : 0}
            >
              {run.text}
            </span>
          ))}
    </text>
  ));
}
