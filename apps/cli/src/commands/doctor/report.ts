/**
 * Typed report shape + renderers for `macup --doctor` (issue #42).
 *
 * Every check module (checks/*.ts) exports a uniform
 * `check(deps: CheckDeps): Promise<Section>`; the orchestrator in
 * ../doctor.ts runs them in parallel and hands the collected sections
 * to the renderers here. Text output goes through the color-aware
 * glyphs in src/ui/log so NO_COLOR / non-TTY stripping works the same
 * as everywhere else; JSON output is plain and uniform across
 * environments (it feeds bug reports and CI).
 *
 * @module
 */

import type { AdoptedMachine } from '../../bundles/adopted';
import type { PathResolution } from '../../config/paths';
import type { ExecRunner, Logger, Plugin } from '../../plugins/types';
import type { SystemInfo } from '../../system-info';
import * as logui from '../../ui/log';
import { renderSystemBox } from '../../ui/system-box';
import { visualWidth, wrapAnsiToWidth } from '../../ui/width';

/** Severity of one finding. The worst level present decides the exit code. */
export type CheckLevel = 'ok' | 'warn' | 'error';

/** One finding: what was checked, what was found, and a hint for fixing it. */
export interface CheckResult {
  level: CheckLevel;
  label: string;
  /** The check's message, printed after the label. */
  detail?: string;
  /**
   * More to say than the message holds, one line each, drawn under the
   * message and above the hint: the command a failed probe ran and what the
   * tool said, say. Absent for a check with nothing more to say.
   */
  detailLines?: readonly string[];
  /** Actionable next step, rendered dimmed under the line. */
  hint?: string;
  /** The fix the Dashboard's Doctor window runs for the finding, where it can run one. */
  fix?: DoctorFix;
}

/**
 * A fix for a finding (#730): track the named packages under the plugin
 * again, which writes the id each is missing. The Doctor window's Fix IDs
 * button runs it, as `hint` tells a person to.
 */
export interface DoctorFix {
  readonly plugin: string;
  readonly names: readonly string[];
}

/** A named group of findings, rendered as one block. */
export interface Section {
  title: string;
  results: readonly CheckResult[];
}

/** Everything a check needs, injected so tests can drive the checks
 * against a FixtureExecRunner + tmp dirs without touching the machine. */
export interface CheckDeps extends Omit<AdoptedMachine, 'applistPath'> {
  readonly env: NodeJS.ProcessEnv;
  /** The runner every plugin probe goes through. The bundles check's resolve is offline. */
  readonly exec: ExecRunner;
  /** Logger handed to plugin probes. Doctor passes a silent one — probe
   * chatter becomes CheckResults, not loose console lines. */
  readonly log: Logger;
  readonly signal: AbortSignal;
  /** Plugins to deep-probe. The orchestrator passes every built-in
   * except the composite `all` (probing it would re-run each backend). */
  readonly plugins: readonly Plugin[];
  /**
   * The ids the applist disables (ADR 0099): reported as Disabled, never
   * probed, and never warned about for a missing binary. None when absent.
   */
  readonly disabled?: readonly string[];
  readonly paths: PathResolution;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  /** e.g. 'v22.11.0' (process.version). */
  readonly nodeVersion: string;
  readonly macupVersion: string;
  /** Hard cap per plugin list() probe. */
  readonly probeTimeoutMs: number;
}

/** Counts per level, so the reader sees the shape of the report before reading it. */
export interface DoctorSummary {
  ok: number;
  warnings: number;
  errors: number;
}

/** The whole diagnostic, shared by the text and JSON renderers so they cannot diverge. */
export interface DoctorReport {
  version: string;
  /** The machine facts the system box draws, absent from a report built without them. */
  system?: SystemInfo;
  sections: readonly Section[];
  summary: DoctorSummary;
}

/** Assemble sections, and the machine facts when there are any, into a report and compute its summary. */
export function buildReport(
  version: string,
  sections: readonly Section[],
  system?: SystemInfo,
): DoctorReport {
  const summary: DoctorSummary = { ok: 0, warnings: 0, errors: 0 };
  for (const section of sections) {
    for (const r of section.results) {
      if (r.level === 'ok') summary.ok++;
      else if (r.level === 'warn') summary.warnings++;
      else summary.errors++;
    }
  }
  return { version, ...(system ? { system } : {}), sections, summary };
}

/** `bytes` as B, KB or MB, one decimal past B: the Backups and Cache sizes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** Warnings never fail the exit — only errors do (issue #42). */
export function exitCodeFor(report: DoctorReport): 0 | 1 {
  return report.summary.errors > 0 ? 1 : 0;
}

function glyphFor(level: CheckLevel): string {
  if (level === 'ok') return logui.SYM.success;
  if (level === 'warn') return logui.SYM.warning;
  return logui.SYM.error;
}

/** The fewest cells a detail wraps into: on a narrower terminal it runs on and the terminal wraps it. */
const MIN_DETAIL_CELLS = 24;

/** Options for {@link renderText}. */
export interface RenderTextOptions {
  /** The terminal's columns, which the system box fits. Omitted, the box takes its natural width. */
  readonly width?: number;
  /** The terminal's columns, which a long detail wraps to. Omitted, as in a pipe, each detail stays on one line, so a script reads a path whole. */
  readonly wrap?: number;
}

/** The human report: the system box, when the report has its facts, then the sections and the summary. */
export function renderText(report: DoctorReport, opts: RenderTextOptions = {}): string {
  const lines: string[] = [];
  if (report.system)
    lines.push(renderSystemBox(report.system, { width: opts.width, plugins: false }));
  for (const section of report.sections) {
    if (lines.length > 0) lines.push('');
    // The same section pill `outdated`, `plugins` and `bundle list` head with.
    lines.push(logui.header(section.title.toUpperCase()));
    const pad = Math.max(12, ...section.results.map((r) => r.label.length));
    // A detail wider than the terminal wraps under itself, not under the glyph.
    const lead = 2 + 2 + pad + 2;
    for (const r of section.results) {
      const head = `  ${glyphFor(r.level)} ${r.label.padEnd(pad)}`;
      if (!r.detail) {
        lines.push(head.trimEnd());
      } else {
        const room = opts.wrap === undefined ? Number.POSITIVE_INFINITY : opts.wrap - lead;
        const [first = '', ...more] =
          room >= MIN_DETAIL_CELLS && visualWidth(r.detail) > room
            ? wrapAnsiToWidth(r.detail, room, { hard: true })
            : [r.detail];
        lines.push(`${head}  ${first}`, ...more.map((row) => `${' '.repeat(lead)}${row}`));
      }
      for (const line of r.detailLines ?? []) lines.push(logui.traceDetail(line));
      if (r.hint) lines.push(logui.trace(r.hint));
    }
  }
  const { ok, warnings, errors } = report.summary;
  lines.push('');
  // Worded as the Dashboard's Doctor window words it, a count of none left out.
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  lines.push(
    `  ${[`${ok} passed`, ...(warnings > 0 ? [plural(warnings, 'warning')] : []), ...(errors > 0 ? [plural(errors, 'error')] : [])].join(', ')}`,
  );
  return lines.join('\n');
}
