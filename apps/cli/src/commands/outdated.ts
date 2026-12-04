/**
 * `macup outdated`: one pane covering every available backend.
 *
 * A backend that cannot answer is reported as such rather than omitted, so an
 * empty section and a broken probe never look the same (ADR 0036). That holds
 * for one the applist names and the PATH filter dropped (#401), too.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { OUTDATED_ARGS } from '../cli/surface';
import type { CliDeps } from '../cli/types';
import { ConfigStore } from '../config/store';
import { probe } from '../plugins/probe';
import { BUILTIN_PLUGINS, type DroppedBackend, droppedByPath } from '../plugins/registry';
import type { PackageChanges, PackageStatus, Plugin, PluginContext } from '../plugins/types';
import * as log from '../ui/log';
import { notifyIfAsked, outdatedNotificationText } from './notify';
import { withSpinner } from './spinner';

/**
 * One outdated package in the report. Under `--changes` it also carries where
 * to read what changed, when the plugin knew (#12); otherwise it is the
 * plugin's `PackageStatus` unchanged, so no field is renamed.
 */
export interface OutdatedEntry extends PackageStatus {
  /** The page to read: a releases page, a homepage, or a repository. */
  changesUrl?: string;
  /** The backend's description of the update when it has no page, such as a `softwareupdate` title (ADR 0083). */
  changesTitle?: string;
}

/** One backend's contribution to the cross-plugin report, including why it could not answer. */
export interface OutdatedPluginSummary {
  pluginId: string;
  displayName: string;
  /** False when the plugin's `check()` threw — we couldn't even ask. */
  available: boolean;
  /** Short reason string when `available` is false. */
  reason?: string;
  /**
   * True when `available` is false for an UNEXPECTED reason — the plugin's
   * check/list threw something other than `ErrPluginUnavailable`. A benign
   * missing backend (`ErrPluginUnavailable`) leaves this false; a real
   * failure to determine state sets it, so callers like `macup check` can
   * refuse to report a clean bill of health they couldn't actually verify.
   */
  checkFailed: boolean;
  /** Outdated packages reported by the plugin (empty when up-to-date). */
  outdated: readonly OutdatedEntry[];
  /**
   * Packages whose currency the backend couldn't determine (updateStatus
   * 'unknown', e.g. App Store apps mas can't see). Surfaced so `check` won't
   * report a clean bill of health it couldn't actually verify (ADR 0036).
   */
  uncheckable: readonly PackageStatus[];
}

/** The whole `macup outdated` result, shared by the text and JSON renderers. */
export interface OutdatedReport {
  /** Sum of `outdated.length` across all available plugins. */
  totalOutdated: number;
  /** Sum of `uncheckable.length` across all available plugins. */
  totalUncheckable: number;
  /** One row per plugin in registry order. */
  plugins: readonly OutdatedPluginSummary[];
}

/** Progress callbacks, so the spinner can name the backend currently being queried. */
export interface OutdatedProgress {
  readonly pluginId: string;
  readonly displayName: string;
  /** Total plugins being queried. */
  readonly total: number;
  /** 1-based count of plugins that have settled (success or failure) so far. */
  readonly completed: number;
}

/** @see the report builder these drive. */
export interface OutdatedReportDeps {
  readonly plugins: readonly Plugin[];
  /**
   * Factory rather than a single context: each plugin gets its own so an
   * abort on one (e.g. via the spinner) doesn't propagate to siblings.
   */
  readonly makeCtx: () => PluginContext;
  /**
   * Optional progress hook fired once per plugin as its check+list settles.
   * Used by the CLI to drive a spinner; tests can omit it.
   */
  readonly onProgress?: (event: OutdatedProgress) => void;
  /**
   * `--changes`: ask each plugin that has the optional `changes` lookup where
   * to read what changed for its outdated packages. Off, no lookup runs, so
   * the report costs no extra subprocess (#12).
   */
  readonly changes?: boolean;
  /**
   * Backends the applist names that the PATH filter dropped (#401). Each gets
   * an unavailable row after the registry's, a benign one, so `checkFailed`
   * stays false.
   */
  readonly dropped?: readonly DroppedBackend[];
}

// Attach each plugin's answer to its rows. A lookup that throws leaves every
// row without a link and the report intact: links are an aid, and a registry
// that is down must not fail `outdated` (#12).
async function withChanges(
  plugin: Plugin,
  ctx: PluginContext,
  outdated: readonly PackageStatus[],
): Promise<OutdatedEntry[]> {
  if (!plugin.changes || outdated.length === 0) return [...outdated];
  let answers: ReadonlyArray<PackageChanges | undefined> = [];
  try {
    answers = await plugin.changes(
      ctx,
      outdated.map((s) => s.ref),
    );
  } catch (err) {
    ctx.log.debug(`${plugin.manifest.id} changes lookup failed: ${String(err)}`);
  }
  return outdated.map((s, i) => {
    const { url, title } = answers[i] ?? {};
    return {
      ...s,
      ...(url === undefined ? {} : { changesUrl: url }),
      ...(title === undefined ? {} : { changesTitle: title }),
    };
  });
}

/**
 * Run `list({})` against every plugin in parallel and split the result into
 * outdated and uncheckable, isolating per-plugin failures so one missing
 * binary doesn't kill the whole report. Listing fully (not `onlyOutdated`) is
 * what lets `check` see uncheckable packages, which `onlyOutdated` filters out.
 * `deps.plugins` is expected to be real backends only — the composite `all`
 * is a host surface, not a plugin (ADR 0033, ADR 0053), so it is never in
 * that list and this no longer needs to filter it out itself.
 */
export async function buildOutdatedReport(deps: OutdatedReportDeps): Promise<OutdatedReport> {
  const total = deps.plugins.length;
  let completed = 0;

  const summaries = await Promise.all(
    deps.plugins.map(async (plugin): Promise<OutdatedPluginSummary> => {
      const ctx = deps.makeCtx();
      try {
        const outcome = await probe(plugin, ctx, {});
        if (outcome.kind === 'ok') {
          const statuses = outcome.statuses;
          // Every row the backend reports outdated, installed or not: a
          // pending system update is listed `installed: false` (#401).
          const outdated = statuses.filter((s) => s.updateStatus === 'outdated');
          return {
            pluginId: plugin.manifest.id,
            displayName: plugin.manifest.displayName,
            available: true,
            checkFailed: false,
            outdated: deps.changes ? await withChanges(plugin, ctx, outdated) : outdated,
            uncheckable: statuses.filter((s) => s.installed && s.updateStatus === 'unknown'),
          };
        }
        // 'unavailable' mirrors a benign ErrPluginUnavailable from check() or
        // list() (we couldn't ask); 'failed'/'timeout' are a genuine failure
        // to determine state. checkFailed distinguishes the two so `check`
        // never reports a clean bill of health it couldn't actually verify.
        return {
          pluginId: plugin.manifest.id,
          displayName: plugin.manifest.displayName,
          available: false,
          reason: outcome.kind === 'timeout' ? 'probe timed out' : outcome.message,
          checkFailed: outcome.kind !== 'unavailable',
          outdated: [],
          uncheckable: [],
        };
      } finally {
        completed += 1;
        deps.onProgress?.({
          pluginId: plugin.manifest.id,
          displayName: plugin.manifest.displayName,
          total,
          completed,
        });
      }
    }),
  );

  for (const d of deps.dropped ?? []) {
    summaries.push({ ...d, available: false, checkFailed: false, outdated: [], uncheckable: [] });
  }

  const totalOutdated = summaries.reduce((sum, s) => sum + s.outdated.length, 0);
  const totalUncheckable = summaries.reduce((sum, s) => sum + s.uncheckable.length, 0);
  return { plugins: summaries, totalOutdated, totalUncheckable };
}

/** Rendering choices for the outdated report: colour and terminal width. */
export interface FormatOptions {
  /** If true, wraps status glyphs and labels in ANSI. */
  color?: boolean;
  /**
   * How many package names to show per plugin before truncating to a
   * `+N` suffix. Truncation keeps the line scannable for plugins with
   * dozens of outdated entries (brew, mostly).
   */
  maxNames?: number;
  /**
   * `--changes`: follow each outdated plugin's line with one row per package,
   * its version step, a `major` mark, and its link when one is known (#12), or
   * its title when the backend has no link (ADR 0083).
   */
  changes?: boolean;
}

// The leading number of a version string: `10` for `10.2.0` and `v10.2`.
function majorOf(version: string | undefined): number | undefined {
  const match = version === undefined ? null : /^v?(\d+)/.exec(version);
  return match ? Number(match[1]) : undefined;
}

/**
 * Whether going from `from` to `to` raises the leading version number, the
 * step most likely to break something. A version with no leading number is
 * never marked, since nothing says it is a major step.
 */
export function isMajorStep(from: string | undefined, to: string | undefined): boolean {
  const a = majorOf(from);
  const b = majorOf(to);
  return a !== undefined && b !== undefined && b > a;
}

// The `--changes` rows under one plugin's line: name, step, mark, and the link
// or, with no link, the title, with the columns aligned within the plugin.
function changesRows(
  entries: readonly OutdatedEntry[],
  paint: ReturnType<typeof log.paint>,
): string[] {
  const { warning: yellow, muted: dim } = paint;
  const steps = entries.map((e) => `${e.installedVersion ?? '?'} → ${e.latestVersion ?? '?'}`);
  const majors = entries.map((e) => isMajorStep(e.installedVersion, e.latestVersion));
  const nameWidth = Math.max(...entries.map((e) => e.ref.name.length));
  const stepWidth = Math.max(...steps.map((s) => s.length));
  const anyMajor = majors.some(Boolean);
  return entries.map((e, i) => {
    const mark = anyMajor ? `  ${majors[i] ? yellow('major') : '     '}` : '';
    const note = e.changesUrl ?? e.changesTitle;
    const link = note === undefined ? '' : `  ${dim(note)}`;
    const row = `      ${e.ref.name.padEnd(nameWidth)}  ${(steps[i] as string).padEnd(stepWidth)}${mark}${link}`;
    return row.trimEnd();
  });
}

/**
 * Render a one-pane outdated summary. Layout:
 *
 *     ! brew      (8 outdated)  deno, gh, netlify-cli, pipenv +4
 *     ! npm       (3 outdated)  bun, eslint, prettier
 *     ✔ pnpm      up to date
 *     ? appstore  unavailable: mas not on PATH
 *
 *     11 packages outdated. Run `macup all update` to upgrade.
 */
export function formatOutdatedReport(report: OutdatedReport, opts: FormatOptions = {}): string {
  const color = opts.color ?? false;
  const maxNames = opts.maxNames ?? 6;
  const paint = log.paint(color);
  const { good, accent, warning, muted } = paint;

  const idPad = Math.max(4, ...report.plugins.map((p) => p.pluginId.length));
  // Pad the "(N outdated)" column so the package-name lists start in one
  // column across rows.
  const countPad = Math.max(
    0,
    ...report.plugins.map((p) =>
      p.outdated.length > 0 ? `(${p.outdated.length} outdated)`.length : 0,
    ),
  );

  const lines: string[] = [];
  for (const p of report.plugins) {
    const id = p.pluginId.padEnd(idPad);
    if (!p.available) {
      lines.push(
        `  ${muted(log.GLYPHS.question)} ${id}  ${muted(`unavailable: ${p.reason ?? 'unknown'}`)}`,
      );
      continue;
    }
    if (p.outdated.length === 0) {
      // Don't claim "up to date" when currency couldn't be verified (ADR 0036).
      if (p.uncheckable.length > 0) {
        lines.push(
          `  ${accent(log.GLYPHS.question)} ${id}  ${muted(`${p.uncheckable.length} uncheckable`)}`,
        );
      } else {
        lines.push(`  ${good(log.GLYPHS.success)} ${id}  ${muted('up to date')}`);
      }
      continue;
    }
    const names = p.outdated.slice(0, maxNames).map((s) => s.ref.name);
    const more = p.outdated.length > maxNames ? ` +${p.outdated.length - maxNames}` : '';
    const namesStr = `${names.join(', ')}${more}`;
    const count = `(${p.outdated.length} outdated)`.padEnd(countPad);
    lines.push(`  ${warning(log.GLYPHS.warning)} ${id}  ${accent(count)}  ${muted(namesStr)}`);
    if (opts.changes) lines.push(...changesRows(p.outdated, paint));
  }

  lines.push('');
  if (report.totalOutdated === 0 && report.totalUncheckable === 0) {
    lines.push(`  ${good('Everything up to date.')}`);
  } else if (report.totalOutdated === 0) {
    const noun = report.totalUncheckable === 1 ? 'package' : 'packages';
    lines.push(
      `  ${accent(`${report.totalUncheckable} ${noun} uncheckable.`)} ${muted('Currency could not be determined.')}`,
    );
  } else {
    const noun = report.totalOutdated === 1 ? 'package' : 'packages';
    const unk = report.totalUncheckable > 0 ? `, ${report.totalUncheckable} uncheckable` : '';
    lines.push(
      `  ${accent(`${report.totalOutdated} ${noun} outdated${unk}.`)} ${muted('Run `macup all update` to upgrade.')}`,
    );
  }

  return lines.join('\n');
}

/**
 * Citty CommandDef factory for the cross-plugin `macup outdated` subcommand.
 * Lives here (not in cli/main.ts) so the dispatch + spinner orchestration sits
 * alongside the report builder/formatter it drives.
 */
export function buildOutdatedCommand(deps: CliDeps) {
  return defineCommand({
    meta: {
      name: 'outdated',
      description: 'Show outdated packages across every registered plugin in one pane.',
    },
    args: OUTDATED_ARGS,
    async run({ args }) {
      // The lenient read: no applist names nothing, and outdated still runs.
      const applist = await new ConfigStore(deps.resolvePaths()).read();
      const dropped = droppedByPath(
        BUILTIN_PLUGINS,
        deps.registry,
        { platform: deps.platform, onPath: (bin) => deps.exec.onPath(bin) },
        (key) => applist.tracked.some((t) => t.key === key),
      );
      // JSON callers want a pristine payload — skip both the pill header
      // and the spinner so nothing leaks onto stdout before the JSON.
      const notify = (report: OutdatedReport) =>
        notifyIfAsked(
          deps.pluginContext,
          { flag: Boolean(args.notify), getStore: deps.getStore },
          () => outdatedNotificationText(report),
        );
      if (args.json) {
        const report = await buildOutdatedReport({
          plugins: deps.registry,
          makeCtx: () => deps.pluginContext,
          changes: Boolean(args.changes),
          dropped,
        });
        console.log(JSON.stringify(report, null, 2));
        await notify(report);
        return;
      }

      // Print the pill upfront so it stays visible above the spinner
      // throughout aggregation.
      process.stdout.write(`\n  ${log.outdatedHeader('Outdated', undefined, deps.color)}\n`);

      // Same spinner seam as every other query wait (list/health): one
      // inline row that settles to its done line (ADR 0043).
      const report = await withSpinner(deps, 'Checking plugins…', async (update) =>
        buildOutdatedReport({
          plugins: deps.registry,
          makeCtx: () => deps.pluginContext,
          onProgress: (e) => {
            update(`Checking plugins… (${e.completed}/${e.total}) ${e.displayName}`);
          },
          changes: Boolean(args.changes),
          dropped,
        }),
      );
      console.log(
        formatOutdatedReport(report, { color: deps.color, changes: Boolean(args.changes) }),
      );
      await notify(report);
    },
  });
}
