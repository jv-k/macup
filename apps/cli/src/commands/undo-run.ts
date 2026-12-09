/**
 * `macup undo --run`: put the packages of the most recent update run back to
 * the versions the run record holds (#252, ADR 0078).
 *
 * The record is read, then previewed: each package with the version it goes
 * back to, or why it cannot. After one confirmation, each package whose
 * plugin declares `rollback` is put back, one call each, every one attempted
 * whatever happened to the one before (ADR 0052). A package whose plugin
 * lacks the method is `not-reverted`, with the version it had. The verdict is
 * the backend's own listing afterwards, not the exit code (ADR 0052 rule 2):
 * a package listed at the recorded version is `reverted`, anything else is
 * `failed`. A dry run prints each command, runs none, and reports `planned`
 * (ADR 0056).
 *
 * Plain `macup undo` still reverts the applist (`commands/undo.ts`): the two
 * histories stay apart, and `--run` is the selector between them.
 *
 * The core takes injected deps so the tests drive it with a fixture runner and
 * no TTY.
 *
 * @module
 */

import { type RunPackage, type RunStore, type StoredRun, runPackageRef } from '../config/runs';
import { boundFailureText } from '../plugins/helpers';
import {
  type PackageOutcomeEntry,
  type PluginSummary,
  type UndoOutcome,
  type UndoReport,
  buildUndoReport,
} from '../plugins/mutation-report';
import { failureForRef, failuresFor, refKey } from '../plugins/operations';
import { DISABLED_REASON } from '../plugins/plugin-run';
import { errorMessage, probe, probeOutcomeReason } from '../plugins/probe';
import type { PackageRef, Plugin, PluginContext } from '../plugins/types';

/** What {@link runUndoRun} is handed. */
export interface UndoRunDeps {
  /** The run records. Only the newest is read, and removed once it is used up. */
  readonly runs: Pick<RunStore, 'latest' | 'remove'>;
  /** The plugins usable on this machine, already filtered by OS and PATH. */
  readonly registry: readonly Plugin[];
  /** The ids the applist disables: their packages are not reverted (ADR 0099). None when absent. */
  readonly disabled?: readonly string[];
  /** What each rollback and the listing after it run through. */
  readonly ctx: PluginContext;
  /** Asked once, before anything runs, with how many packages will be put back. Never asked under a dry run. */
  readonly confirm: (count: number) => Promise<boolean>;
  /** Where the preview and the one-line notices go. */
  readonly print: (line: string) => void;
}

/** How one `undo --run` runs. */
export interface UndoRunOptions {
  /** Print each command and run none (ADR 0056). */
  readonly dryRun?: boolean;
}

// One package from the record, with the plugin that can put it back.
interface Target {
  readonly pkg: RunPackage;
  readonly ref: PackageRef;
  readonly plugin: Plugin;
}

function entry(
  pkg: RunPackage,
  outcome: UndoOutcome,
  detail?: string,
): PackageOutcomeEntry<UndoOutcome> {
  const base = { pluginId: pkg.plugin, ref: runPackageRef(pkg), outcome };
  return detail === undefined ? base : { ...base, detail };
}

// The record's packages split by what can happen to each: a rollback, or a
// verdict already known before anything runs.
function classify(
  run: StoredRun,
  registry: readonly Plugin[],
  disabled: ReadonlySet<string>,
): { targets: Target[]; settled: PackageOutcomeEntry<UndoOutcome>[]; missing: Set<string> } {
  const targets: Target[] = [];
  const settled: PackageOutcomeEntry<UndoOutcome>[] = [];
  const missing = new Set<string>();
  for (const pkg of run.record.packages) {
    const plugin = registry.find((p) => p.manifest.id === pkg.plugin);
    if (disabled.has(pkg.plugin)) {
      settled.push(
        entry(pkg, 'not-reverted', `was ${pkg.version} before the run; ${DISABLED_REASON}`),
      );
    } else if (!plugin) {
      missing.add(pkg.plugin);
      settled.push(entry(pkg, 'unavailable', `was ${pkg.version} before the run`));
    } else if (!plugin.rollback) {
      const why = `was ${pkg.version} before the run; ${plugin.manifest.displayName} cannot install an earlier version`;
      settled.push(entry(pkg, 'not-reverted', why));
    } else {
      targets.push({ pkg, ref: runPackageRef(pkg), plugin });
    }
  }
  return { targets, settled, missing };
}

// Each package as the report will name it: going back, not reverted, or
// unavailable because its plugin is not usable here.
function preview(
  run: StoredRun,
  targets: readonly Target[],
  missing: ReadonlySet<string>,
  deps: UndoRunDeps,
  disabled: ReadonlySet<string>,
): void {
  const reverting = new Set(targets.map((t) => t.pkg));
  const why = (plugin: string) =>
    disabled.has(plugin) ? 'disabled' : missing.has(plugin) ? 'unavailable' : 'not reverted';
  deps.print(`Undo the update run of ${run.record.startedAt}:`);
  for (const pkg of run.record.packages) {
    const what = reverting.has(pkg)
      ? `back to ${pkg.version}`
      : `${why(pkg.plugin)} (was ${pkg.version})`;
    deps.print(`  ${pkg.plugin}  ${pkg.name}  ${what}`);
  }
  deps.print('');
}

// Each target's rollback, every one attempted. The message a throw carried,
// by target; a cancelled run ends here, as an update does.
async function rollBack(
  targets: readonly Target[],
  ctx: PluginContext,
  dryRun: boolean,
): Promise<Map<Target, string>> {
  const failures = new Map<Target, string>();
  for (const target of targets) {
    try {
      await target.plugin.rollback?.(ctx, target.ref, target.pkg.version, { dryRun });
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      const named = failuresFor(target.ref, err);
      const own = failureForRef(named, target.ref) ?? named[0];
      failures.set(target, own?.message ?? boundFailureText(errorMessage(err)));
    }
  }
  return failures;
}

// The verdict for each target from its plugin's listing after the rollbacks.
async function verify(
  targets: readonly Target[],
  failures: ReadonlyMap<Target, string>,
  ctx: PluginContext,
): Promise<{ entries: PackageOutcomeEntry<UndoOutcome>[]; plugins: PluginSummary[] }> {
  const entries: PackageOutcomeEntry<UndoOutcome>[] = [];
  const plugins: PluginSummary[] = [];
  for (const plugin of new Set(targets.map((t) => t.plugin))) {
    const own = targets.filter((t) => t.plugin === plugin);
    const pluginId = plugin.manifest.id;
    const after = await probe(plugin, ctx, {});
    if (after.kind !== 'ok') {
      const reason = `verifying after the rollback: ${probeOutcomeReason(after)}`;
      plugins.push({ pluginId, status: 'failed', reason });
      for (const t of own) entries.push(entry(t.pkg, 'failed', failures.get(t) ?? reason));
      continue;
    }
    plugins.push({ pluginId, status: 'ran' });
    const versions = new Map(after.statuses.map((s) => [refKey(s.ref), s.installedVersion]));
    for (const t of own) {
      const now = versions.get(refKey(t.ref));
      if (now === t.pkg.version) {
        entries.push(entry(t.pkg, 'reverted'));
        continue;
      }
      const seen = now === undefined ? 'not listed afterwards' : `still at ${now}`;
      entries.push(entry(t.pkg, 'failed', failures.get(t) ?? seen));
    }
  }
  return { entries, plugins };
}

// The entries in the order the run planned its packages, so the report reads
// like the preview whichever path each package took.
function inRecordOrder(
  run: StoredRun,
  entries: readonly PackageOutcomeEntry<UndoOutcome>[],
): PackageOutcomeEntry<UndoOutcome>[] {
  const key = (pluginId: string, ref: PackageRef) => `${pluginId}/${refKey(ref)}`;
  const byKey = new Map(entries.map((e) => [key(e.pluginId, e.ref), e]));
  return run.record.packages.flatMap((pkg) => byKey.get(key(pkg.plugin, runPackageRef(pkg))) ?? []);
}

/**
 * Put the most recent update run's packages back, after a preview and one
 * confirmation. The record is removed once nothing in it is left to retry:
 * every package reverted or one no backend here can revert. A failed or
 * unavailable package keeps it, so the next `undo --run` tries again, and so
 * does one under a disabled plugin, which is not reverted (ADR 0099).
 * @returns the report, or null when there was no run to undo or the person
 * declined.
 * @throws ErrInvalidConfig when the newest record is malformed; whatever a
 * rollback threw once `ctx.signal` has aborted.
 */
export async function runUndoRun(
  deps: UndoRunDeps,
  opts: UndoRunOptions = {},
): Promise<UndoReport | null> {
  const dryRun = opts.dryRun ?? false;
  const run = await deps.runs.latest();
  if (!run) {
    deps.print('No update runs recorded, so there is nothing to undo.');
    return null;
  }

  const disabled = new Set(
    (deps.disabled ?? []).filter((id) => run.record.packages.some((p) => p.plugin === id)),
  );
  const { targets, settled, missing } = classify(run, deps.registry, disabled);
  preview(run, targets, missing, deps, disabled);
  if (targets.length > 0 && !dryRun && !(await deps.confirm(targets.length))) {
    deps.print('Undo cancelled.');
    return null;
  }

  const failures = await rollBack(targets, deps.ctx, dryRun);
  const unavailable: PluginSummary[] = [
    ...[...missing].map(
      (pluginId): PluginSummary => ({
        pluginId,
        status: 'unavailable',
        reason: 'not available on this machine',
      }),
    ),
    ...[...disabled].map(
      (pluginId): PluginSummary => ({
        pluginId,
        status: 'disabled',
        reason: DISABLED_REASON,
      }),
    ),
  ];

  if (dryRun) {
    const planned = targets.map((t) => {
      const failure = failures.get(t);
      return failure === undefined ? entry(t.pkg, 'planned') : entry(t.pkg, 'failed', failure);
    });
    return buildUndoReport(unavailable, inRecordOrder(run, [...planned, ...settled]), { dryRun });
  }

  const { entries, plugins } = await verify(targets, failures, deps.ctx);
  const report = buildUndoReport(
    [...plugins, ...unavailable],
    inRecordOrder(run, [...entries, ...settled]),
  );
  if (report.summary.failed === 0 && report.summary.unavailable === 0 && disabled.size === 0) {
    await deps.runs.remove(run);
  }
  return report;
}
