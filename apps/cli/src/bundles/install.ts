/**
 * The operations behind `bundle install`: plan, then apply (ADR 0038,
 * ADR 0057, ADR 0063).
 *
 * The plan resolves the reference and aborts on any resolve failure, or on a
 * damaged `state.yaml`, before anything is written. It then probes each
 * target once: a target whose `check()` throws `ErrPluginUnavailable` is
 * `unavailable`, and every other target gets a `list()` snapshot. A package
 * the snapshot already lists is `already-present`, and only the rest go to
 * `install()`. The plan carries what the preview renders: the bundle's name,
 * description, source and `extends` list, the resolve warnings, and each
 * package's pin ceiling and parent bundle.
 *
 * Apply takes the state lock first, so a live lock stops it before any
 * `install()` call. It runs every target and never rolls one back, then
 * classifies each new package from an after snapshot. Provenance goes only to
 * an `installed` package, under the name the backend lists after the
 * install. Whatever the install outcome, a tracked run advances the bundle's
 * last-known set, clears the residue the bundle claims again, and adopts the
 * portable identity under `bundles:`. A path reference is never adopted, and
 * `--no-track` writes nothing to `state.yaml` or the applist. A dry run
 * writes nothing at all (ADR 0063).
 *
 * The operations return data. They print nothing, read no TTY, and set no
 * exit code (ADR 0054).
 *
 * @module
 */

import {
  type InstallOutcome,
  type InstallReport,
  type PackageOutcomeEntry,
  type PluginSummary,
  buildInstallReport,
} from '../commands/mutation-report';
import type { Elevation } from '../plugins/elevation';
import { refKey, runBatch } from '../plugins/operations';
import type { PackageRef, Plugin } from '../plugins/types';
import { flatRecords } from './adopted';
import {
  type BundleDeps,
  type TargetProbe,
  adoptedWithout,
  findListed,
  identityOf,
  listAfter,
  pluginsOf,
  probeTarget,
  readStateForWrite,
  recordOf,
  resolveRef,
  stamp,
  surplusOf,
  withStateLock,
} from './machine';
import { type BundleSource, type FlatPin, type ResolvedBundle, resolvedPackages } from './resolve';
import {
  type IdentityRule,
  type LastKnownSet,
  type PackageRecord,
  type State,
  addProvenance,
  clearResidue,
  emptyState,
  setLastKnown,
} from './state';

/** How one `bundle install` runs. */
export interface BundleInstallOptions {
  /** Plan and report, and write nothing (ADR 0056). */
  readonly dryRun?: boolean;
  /** False for `--no-track`: no name, no provenance, no last-known set. True by default. */
  readonly track?: boolean;
  /** Fetch a remote even when the cache holds it (ADR 0082 decision 5). */
  readonly refresh?: boolean;
}

/** One package the bundle resolves to under a target, with its two bundle columns (ADR 0057). */
export interface BundleRef {
  /** The ref the target's plugin installs. */
  readonly ref: PackageRef;
  /** The version ceiling the bundle sets for it, when it sets one. */
  readonly pin?: string;
  /** The parent bundle that first listed it. Absent for the bundle's own packages. */
  readonly from?: string;
}

/** One target in a plan: its probe, and its packages split by the snapshot. */
export interface InstallTarget {
  readonly plugin: Plugin;
  /** The before snapshot, or why the target never ran. */
  readonly probe: TargetProbe;
  /** In the snapshot already. Never sent to `install()`. */
  readonly present: readonly BundleRef[];
  /** Not in the snapshot: the refs `install()` gets. Every ref when the target never ran. */
  readonly absent: readonly BundleRef[];
}

/** What {@link planBundleInstall} returns: everything the preview renders and apply acts on. */
export interface BundleInstallPlan {
  readonly ref: string;
  /** The bundle's name. */
  readonly name: string;
  /** Its one-line description, when it has one. */
  readonly description?: string;
  /** Where the definition came from. */
  readonly source: BundleSource;
  /** The bundle's own `extends` list, as written. */
  readonly extends: readonly string[];
  /** The resolve warnings, then the untracked warning for a path reference. */
  readonly warnings: readonly string[];
  /** What `bundles:` records. Absent for a path reference. */
  readonly portable?: string;
  /** Whether apply adopts the bundle and writes its state: tracking is on and the reference is portable. */
  readonly track: boolean;
  readonly dryRun: boolean;
  /** The resolution, which apply records as the last-known set. */
  readonly resolved: ResolvedBundle;
  /** One entry per target the bundle names, in registry order. */
  readonly targets: readonly InstallTarget[];
  /** The report before the fact: `planned`, `already-present` or `unavailable` (ADR 0057). */
  readonly preview: InstallReport;
  /** Packages the last-known set lists and this resolution no longer does (ADR 0063). Never pruned here. */
  readonly surplus: readonly PackageRecord[];
}

/** How {@link applyBundleInstall} runs, beyond the plan. */
export interface BundleApplyOptions {
  /** The run's one pre-authorization, for a target that elevates `install` (ADR 0040). */
  readonly elevation?: Elevation;
}

/** What {@link applyBundleInstall} returns. */
export interface BundleInstallResult {
  /** The end-of-run report, with the bundle columns on each row. */
  readonly report: InstallReport;
  /** Whether the portable identity is under `bundles:` after the run. */
  readonly adopted: boolean;
  /** The plan's warnings, carried through for the command to print. */
  readonly warnings: readonly string[];
  /** The plan's surplus, carried through. */
  readonly surplus: readonly PackageRecord[];
}

// The warning a path install carries: a path is machine-specific, so it is
// never adopted (ADR 0041).
function untrackedWarning(ref: string): string {
  return `${ref} is a local path, so this install is untracked: the applist does not adopt it and macup records no provenance for it. Name the bundle by name, URL or GitHub spec to track it.`;
}

function pinFor(
  pins: readonly FlatPin[],
  pluginId: string,
  ref: PackageRef,
  identity: IdentityRule,
): string | undefined {
  const matches = pins.filter(
    (p) =>
      p.target === pluginId &&
      (p.subtype === undefined || p.subtype === ref.subtype) &&
      identity(pluginId, p.name) === identity(pluginId, ref.name),
  );
  // A pin on the package's own subtype beats a flat one, as the applist's does (ADR 0035).
  return (matches.find((p) => p.subtype !== undefined) ?? matches[0])?.version;
}

function bundleRefs(
  resolved: ResolvedBundle,
  plugins: readonly Plugin[],
  identity: IdentityRule,
): Map<Plugin, BundleRef[]> {
  const byTarget = resolvedPackages(resolved.flat, plugins);
  const out = new Map<Plugin, BundleRef[]>();
  for (const plugin of plugins) {
    const pkgs = byTarget[plugin.manifest.id];
    if (pkgs === undefined) continue;
    out.set(
      plugin,
      pkgs.map(({ ref, from }) => {
        const pin = pinFor(resolved.flat.pins, plugin.manifest.id, ref, identity);
        return {
          ref,
          ...(pin === undefined ? {} : { pin }),
          ...(from === resolved.name ? {} : { from }),
        };
      }),
    );
  }
  return out;
}

// A report row for one bundle package, with its bundle columns.
function bundleEntry<O extends InstallOutcome>(
  pluginId: string,
  row: BundleRef,
  outcome: O,
  detail?: string,
): PackageOutcomeEntry<O> {
  return {
    pluginId,
    ref: row.ref,
    outcome,
    ...(detail === undefined ? {} : { detail }),
    ...(row.pin === undefined ? {} : { pin: row.pin }),
    ...(row.from === undefined ? {} : { from: row.from }),
  };
}

function summaryOf(target: InstallTarget, failed?: string): PluginSummary {
  const id = target.plugin.manifest.id;
  if (target.probe.status !== 'ok') {
    return { pluginId: id, status: target.probe.status, reason: target.probe.reason };
  }
  return failed === undefined
    ? { pluginId: id, status: 'ran' }
    : { pluginId: id, status: 'failed', reason: failed };
}

// The rows of a target that never ran: each package `unavailable`, or
// `failed` with the probe's reason.
function strandedEntries(target: InstallTarget): PackageOutcomeEntry<InstallOutcome>[] {
  const { probe, plugin } = target;
  if (probe.status === 'ok') return [];
  const id = plugin.manifest.id;
  return target.absent.map((row) =>
    probe.status === 'unavailable'
      ? bundleEntry(id, row, 'unavailable')
      : bundleEntry(id, row, 'failed', probe.reason),
  );
}

function previewOf(targets: readonly InstallTarget[], dryRun: boolean): InstallReport {
  const entries = targets.flatMap((t) => {
    const id = t.plugin.manifest.id;
    return [
      ...t.present.map((row) => bundleEntry(id, row, 'already-present')),
      ...(t.probe.status === 'ok' ? t.absent.map((row) => bundleEntry(id, row, 'planned')) : []),
      ...strandedEntries(t),
    ];
  });
  return buildInstallReport(
    targets.map((t) => summaryOf(t)),
    entries,
    { dryRun },
  );
}

/**
 * The plugins a plan installs with: each target that probed and has an
 * absent package. The set the run's one authorization covers (ADR 0040).
 */
export function placingPlugins(plan: BundleInstallPlan): Plugin[] {
  return plan.targets
    .filter((t) => t.probe.status === 'ok' && t.absent.length > 0)
    .map((t) => t.plugin);
}

/**
 * Plan a bundle install: resolve, read the state file, probe each target and
 * split its packages by the snapshot. Writes nothing.
 * @throws ErrInvalidConfig when the reference does not resolve or `state.yaml`
 * is damaged (ADR 0038, ADR 0080). Nothing has run or been written.
 */
export async function planBundleInstall(
  ref: string,
  deps: BundleDeps,
  opts: BundleInstallOptions = {},
): Promise<BundleInstallPlan> {
  const dryRun = opts.dryRun ?? false;
  const resolved = await resolveRef(deps, ref, {
    dryRun,
    ...(opts.refresh === true ? { refresh: true } : {}),
  });
  return planResolved(ref, resolved, deps, { ...opts, dryRun });
}

/**
 * The plan for a reference already resolved: what `bundle update` shares
 * with `bundle install`, so both place packages one way (ADR 0063).
 * @throws ErrInvalidConfig when `state.yaml` is damaged.
 */
export async function planResolved(
  ref: string,
  resolved: ResolvedBundle,
  deps: BundleDeps,
  opts: BundleInstallOptions,
): Promise<BundleInstallPlan> {
  const dryRun = opts.dryRun ?? false;
  const plugins = pluginsOf(deps);
  const identity = identityOf(deps);
  const state = await readStateForWrite(deps);
  const track = (opts.track ?? true) && resolved.portable !== undefined;

  const targets: InstallTarget[] = [];
  for (const [plugin, rows] of bundleRefs(resolved, plugins, identity)) {
    const probe = await probeTarget(plugin, deps.ctx);
    if (probe.status !== 'ok') {
      targets.push({ plugin, probe, present: [], absent: rows });
      continue;
    }
    const listed = (row: BundleRef) =>
      findListed(probe.statuses, plugin, row.ref, identity)?.installed === true;
    targets.push({
      plugin,
      probe,
      present: rows.filter(listed),
      absent: rows.filter((row) => !listed(row)),
    });
  }

  const portable = resolved.portable;
  const fresh = flatRecords(plugins, resolved.flat).packages;
  const surplus =
    portable === undefined
      ? []
      : surplusOf(
          state.bundles[portable],
          fresh,
          await adoptedWithout(deps, [ref, portable]),
          state,
        );
  const warnings = [
    ...resolved.warnings,
    ...(resolved.source.kind === 'path' ? [untrackedWarning(ref)] : []),
  ];
  return {
    ref,
    name: resolved.name,
    ...(resolved.body.description === undefined ? {} : { description: resolved.body.description }),
    source: resolved.source,
    extends: resolved.body.extends,
    warnings,
    ...(portable === undefined ? {} : { portable }),
    track,
    dryRun,
    resolved,
    targets,
    preview: previewOf(targets, dryRun),
    surplus,
  };
}

/** What placing a plan's packages produced: the report and the state with its provenance. */
export interface Placed {
  readonly report: InstallReport;
  readonly state: State;
}

// One target's batch: only the absent refs reach `install()`, every ref is
// attempted, and the after snapshot is the verdict where it has evidence. A
// clean batch is trusted where it has none (ADR 0038 rule 3).
async function placeTarget(
  target: InstallTarget,
  state: State,
  deps: BundleDeps,
  opts: BundleApplyOptions & { readonly dryRun: boolean; readonly track: boolean },
): Promise<{
  entries: PackageOutcomeEntry<InstallOutcome>[];
  summary: PluginSummary;
  state: State;
}> {
  const { plugin } = target;
  const id = plugin.manifest.id;
  const present = target.present.map((row) => bundleEntry(id, row, 'already-present'));
  if (target.probe.status !== 'ok') {
    return { entries: strandedEntries(target), summary: summaryOf(target), state };
  }
  if (target.absent.length === 0) return { entries: present, summary: summaryOf(target), state };

  const refs = target.absent.map((row) => row.ref);
  const { outcomes, run, after } = await runBatch(plugin, deps.ctx, 'install', refs, {
    before: target.probe.statuses,
    dryRun: opts.dryRun,
    listAfter,
    ...(opts.elevation === undefined ? {} : { elevation: opts.elevation }),
  });
  const failure = (ref: PackageRef) => outcomes.find((o) => refKey(o.ref) === refKey(ref))?.failure;
  if (opts.dryRun) {
    const entries = target.absent.map((row) => {
      const why = failure(row.ref);
      return why === undefined
        ? bundleEntry(id, row, 'planned')
        : bundleEntry(id, row, 'failed', why);
    });
    return { entries: [...present, ...entries], summary: summaryOf(target), state };
  }

  // The bundle classifies by package identity (ADR 0074), so it reads the
  // batch's listing rather than its run, and a listing that could not be
  // taken fails every ref it attempted.
  if (after === undefined) {
    const reason = run.kind === 'failed' ? run.reason : 'not listed after the batch';
    const entries = target.absent.map((row) =>
      bundleEntry(id, row, 'failed', failure(row.ref) ?? reason),
    );
    return { entries: [...present, ...entries], summary: summaryOf(target, reason), state };
  }
  const identity = identityOf(deps);
  let next = state;
  const at = stamp(deps);
  const entries = target.absent.map((row) => {
    const listed = findListed(after, plugin, row.ref, identity);
    const why = failure(row.ref);
    if (listed?.installed !== true && why !== undefined) {
      return bundleEntry(id, row, 'failed', why);
    }
    // Provenance under the name the backend lists, so a later back-out
    // compares like with like (ADR 0080).
    if (opts.track) {
      next = addProvenance(next, { ...recordOf(plugin, listed?.ref ?? row.ref), at }, identity);
    }
    return bundleEntry(id, row, 'installed');
  });
  return { entries: [...present, ...entries], summary: summaryOf(target), state: next };
}

/**
 * Install a plan's absent packages, every target in turn, and classify them.
 * Provenance is added to `state` for each `installed` package when the plan
 * tracks. Writes no file: the caller holds the lock and writes the state.
 * A dry run hands the refs to `install()` under the dry-run flag, so each
 * plugin prints what it would run, and every one is `planned`.
 */
export async function placePlan(
  plan: BundleInstallPlan,
  state: State,
  deps: BundleDeps,
  opts: BundleApplyOptions = {},
): Promise<Placed> {
  let next = state;
  const entries: PackageOutcomeEntry<InstallOutcome>[] = [];
  const summaries: PluginSummary[] = [];
  for (const target of plan.targets) {
    const placed = await placeTarget(target, next, deps, {
      ...opts,
      dryRun: plan.dryRun,
      track: plan.track,
    });
    entries.push(...placed.entries);
    summaries.push(placed.summary);
    next = placed.state;
  }
  return {
    report: buildInstallReport(summaries, entries, { dryRun: plan.dryRun }),
    state: next,
  };
}

/** The last-known set a resolution records: its packages, pins, source and time (ADR 0080). */
export function lastKnownSetOf(
  resolved: ResolvedBundle,
  plugins: readonly Plugin[],
  at: string,
): LastKnownSet {
  const { packages, pins } = flatRecords(plugins, resolved.flat);
  const { source } = resolved;
  // A path reference is never tracked, so it never reaches here as a path.
  const recorded: LastKnownSet['source'] =
    source.kind === 'inline'
      ? { kind: 'inline', origin: resolved.name }
      : source.kind === 'cache'
        ? { kind: 'cache', origin: source.origin }
        : { kind: 'file', origin: source.path };
  return {
    source: recorded,
    resolvedAt: at,
    packages,
    pins,
  };
}

/**
 * Record a tracked plan's resolution: advance its last-known set, and clear
 * the residue it claims again (ADR 0063, ADR 0080). The state is unchanged for
 * a plan that does not track.
 */
export function recordResolution(plan: BundleInstallPlan, state: State, deps: BundleDeps): State {
  if (!plan.track || plan.portable === undefined) return state;
  const plugins = pluginsOf(deps);
  const identity = identityOf(deps);
  const set = lastKnownSetOf(plan.resolved, plugins, stamp(deps));
  let next = setLastKnown(state, plan.portable, set);
  for (const pkg of set.packages) next = clearResidue(next, pkg, identity);
  return next;
}

/** Adopt a tracked plan's portable identity under `bundles:`, through the store. */
export async function adoptPlan(plan: BundleInstallPlan, deps: BundleDeps): Promise<boolean> {
  if (!plan.track || plan.portable === undefined) return false;
  if (deps.store.adoptBundle(plan.portable)) await deps.store.save('bundle install');
  return true;
}

/**
 * Apply a plan. A dry run writes nothing and takes no lock. A wet run takes
 * the state lock before any `install()` call, installs, records provenance
 * and the last-known set, gives the lock up, and adopts the name. It never
 * rolls back and never prunes.
 * @throws ErrStateLocked when a live process holds the state lock. Nothing has run.
 * @throws ErrInvalidConfig when `state.yaml` became damaged since the plan.
 */
export async function applyBundleInstall(
  plan: BundleInstallPlan,
  deps: BundleDeps,
  opts: BundleApplyOptions = {},
): Promise<BundleInstallResult> {
  const carried = { warnings: plan.warnings, surplus: plan.surplus };
  if (plan.dryRun) {
    const { report } = await placePlan(plan, emptyState(), deps, opts);
    return { report, adopted: false, ...carried };
  }
  const report = await withStateLock(deps, async (state) => {
    const placed = await placePlan(plan, state, deps, opts);
    return { state: recordResolution(plan, placed.state, deps), result: placed.report };
  });
  return { report, adopted: await adoptPlan(plan, deps), ...carried };
}

/**
 * The exit code of a bundle install: zero only when the bundle is fully
 * realized, every package `installed` or `already-present`. A failed
 * package, a package under an unavailable target, or a failed backend is
 * non-zero (ADR 0038 rule 4). A dry run is held to the same rule over its
 * plan, so `planned` alone is zero.
 */
export function bundleExitCode(report: InstallReport): 0 | 1 {
  const { failed, unavailable } = report.summary;
  const backendFailed = report.plugins.some((p) => p.status !== 'ran');
  return failed + unavailable > 0 || backendFailed ? 1 : 0;
}
