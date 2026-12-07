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
 * install and, for an App Store app, its id (ADR 0090). Whatever the install
 * outcome, a tracked run advances the bundle's last-known set, clears the residue the bundle claims again, and adopts the
 * portable identity under `bundles:`. A path reference is never adopted, and
 * `--no-track` writes nothing to `state.yaml` or the applist. A dry run
 * writes nothing at all (ADR 0063).
 *
 * The operations return data. They print nothing, read no TTY, and set no
 * exit code (ADR 0054).
 *
 * @module
 */

import type { Elevation } from '../plugins/elevation';
import {
  type InstallOutcome,
  type InstallReport,
  type PackageOutcomeEntry,
  type PluginSummary,
  buildInstallReport,
} from '../plugins/mutation-report';
import { failureForRef } from '../plugins/operations';
import type { PluginRun } from '../plugins/plugin-run';
import { applyRun, planInstallRun } from '../plugins/run';
import type { PackageRef, PackageStatus, Plugin } from '../plugins/types';
import { type AdoptedSet, freshSurplus, spellingsOf, stateForWrite } from './adopted';
import {
  type BundleDeps,
  type TargetProbe,
  identityOf,
  listAfter,
  openAdoptedFor,
  pluginsOf,
  probeTarget,
  resolveRef,
  stamp,
  withStateLock,
} from './machine';
import { type BundlePackage, bundlePackages, bundleRecords, listedRow, recordFor } from './package';
import type { BundleSource, ResolvedBundle } from './resolve';
import {
  type LastKnownSet,
  type PackageRecord,
  type State,
  addProvenance,
  clearResidue,
  setLastKnown,
} from './state';
import { trackedView } from './tracked-store';

/** How one `bundle install` runs. */
export interface BundleInstallOptions {
  /** Plan and report, and write nothing (ADR 0056). */
  readonly dryRun?: boolean;
  /** False for `--no-track`: no name, no provenance, no last-known set. True by default. */
  readonly track?: boolean;
  /** Fetch a remote even when the cache holds it (ADR 0082 decision 5). */
  readonly refresh?: boolean;
}

/** One target in a plan: its probe, and its packages split by the snapshot. */
export interface InstallTarget {
  readonly plugin: Plugin;
  /** The name of the bundle the plan installs, which a row's `from` names for its own packages. */
  readonly bundle: string;
  /** The before snapshot, or why the target never ran. */
  readonly probe: TargetProbe;
  /** In the snapshot already. Never sent to `install()`. */
  readonly present: readonly BundlePackage[];
  /** Not in the snapshot: the refs `install()` gets. Every ref when the target never ran. */
  readonly absent: readonly BundlePackage[];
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
  /** The adopted set the plan was judged against, which apply reuses (ADR 0054). */
  readonly set: AdoptedSet;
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

// The bundle's packages by target plugin, in registry order.
function packagesByTarget(
  resolved: ResolvedBundle,
  plugins: readonly Plugin[],
): Map<Plugin, BundlePackage[]> {
  const rows = bundlePackages(plugins, { flat: resolved.flat });
  const out = new Map<Plugin, BundlePackage[]>();
  for (const plugin of plugins) {
    const own = rows.filter((row) => row.target === plugin.manifest.id);
    if (own.length > 0) out.set(plugin, own);
  }
  return out;
}

// A report row for one bundle package, with its bundle columns. The `from`
// column names a parent, so a package the bundle itself lists has none.
function bundleEntry<O extends InstallOutcome>(
  target: InstallTarget,
  row: BundlePackage,
  outcome: O,
  detail?: string,
): PackageOutcomeEntry<O> {
  return {
    pluginId: target.plugin.manifest.id,
    ref: row.ref,
    outcome,
    ...(detail === undefined ? {} : { detail }),
    ...(row.pin === undefined ? {} : { pin: row.pin }),
    ...(row.from === target.bundle ? {} : { from: row.from }),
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
  const { probe } = target;
  if (probe.status === 'ok') return [];
  return target.absent.map((row) =>
    probe.status === 'unavailable'
      ? bundleEntry(target, row, 'unavailable')
      : bundleEntry(target, row, 'failed', probe.reason),
  );
}

function previewOf(targets: readonly InstallTarget[], dryRun: boolean): InstallReport {
  const entries = targets.flatMap((t) => [
    ...t.present.map((row) => bundleEntry(t, row, 'already-present')),
    ...(t.probe.status === 'ok' ? t.absent.map((row) => bundleEntry(t, row, 'planned')) : []),
    ...strandedEntries(t),
  ]);
  return buildInstallReport(
    targets.map((t) => summaryOf(t)),
    entries,
    { dryRun },
  );
}

// A target the install phase runs: it probed, and has an absent package.
function places(
  target: InstallTarget,
): target is InstallTarget & { readonly probe: Extract<TargetProbe, { status: 'ok' }> } {
  return target.probe.status === 'ok' && target.absent.length > 0;
}

/**
 * The plugins a plan installs with: each target that probed and has an
 * absent package. The set the run's one authorization covers (ADR 0040).
 */
export function placingPlugins(plan: BundleInstallPlan): Plugin[] {
  return plan.targets.filter(places).map((t) => t.plugin);
}

/**
 * Plan a bundle install: resolve, read the state file, probe each target and
 * split its packages by the snapshot. Writes nothing. It opens the adopted
 * set unless the caller hands it one, as the Dashboard hands its round's
 * (ADR 0093).
 * @throws ErrInvalidConfig when the reference does not resolve or `state.yaml`
 * is damaged (ADR 0038, ADR 0080). Nothing has run or been written.
 */
export async function planBundleInstall(
  ref: string,
  deps: BundleDeps,
  opts: BundleInstallOptions = {},
  adopted?: AdoptedSet,
): Promise<BundleInstallPlan> {
  const dryRun = opts.dryRun ?? false;
  const resolved = await resolveRef(deps, ref, {
    dryRun,
    ...(opts.refresh === true ? { refresh: true } : {}),
  });
  return planResolved(ref, resolved, deps, { ...opts, dryRun }, adopted);
}

/**
 * The plan for a reference already resolved: what `bundle update` shares
 * with `bundle install`, so both place packages one way (ADR 0063). It opens
 * the adopted set unless the caller hands it one.
 * @throws ErrInvalidConfig when `state.yaml` is damaged, before any probe.
 */
export async function planResolved(
  ref: string,
  resolved: ResolvedBundle,
  deps: BundleDeps,
  opts: BundleInstallOptions,
  adopted?: AdoptedSet,
): Promise<BundleInstallPlan> {
  const dryRun = opts.dryRun ?? false;
  const plugins = pluginsOf(deps);
  const set = adopted ?? (await openAdoptedFor(deps));
  // A writer stops on a damaged state file before any probe (ADR 0080).
  stateForWrite(set);
  const track = (opts.track ?? true) && resolved.portable !== undefined;
  const bundle = resolved.name;

  const targets: InstallTarget[] = [];
  for (const [plugin, rows] of packagesByTarget(resolved, plugins)) {
    const probe = await probeTarget(plugin, deps.ctx);
    if (probe.status !== 'ok') {
      targets.push({ plugin, bundle, probe, present: [], absent: rows });
      continue;
    }
    const listed = (row: BundlePackage) =>
      listedRow(probe.statuses, plugin, row.ref)?.installed === true;
    targets.push({
      plugin,
      bundle,
      probe,
      present: rows.filter(listed),
      absent: rows.filter((row) => !listed(row)),
    });
  }

  const portable = resolved.portable;
  const fresh = bundleRecords(plugins, resolved.flat).packages;
  const surplus =
    portable === undefined ? [] : freshSurplus(set, spellingsOf(ref, portable), fresh);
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
    set,
  };
}

/** What placing a plan's packages produced: the report and the state with its provenance. */
export interface Placed {
  readonly report: InstallReport;
  readonly state: State;
}

// The install phase: one Install run over the targets that probed and have an
// absent package (ADR 0087). It plans over each target's own snapshot, so no
// target is probed again between the preview and the install, and its one
// authorization is the elevation the caller already holds, so root is never
// asked for twice (ADR 0040). Every ref is attempted, and the listing after
// each batch is the verdict where it has evidence.
async function installRun(
  plan: BundleInstallPlan,
  deps: BundleDeps,
  opts: BundleApplyOptions,
): Promise<ReadonlyMap<string, PluginRun>> {
  const refs = new Map<string, PackageRef[]>();
  const listings = new Map<string, readonly PackageStatus[]>();
  const placing = plan.targets.filter(places);
  for (const { plugin, probe, absent } of placing) {
    refs.set(
      plugin.manifest.id,
      absent.map((row) => row.ref),
    );
    listings.set(plugin.manifest.id, probe.statuses);
  }
  if (placing.length === 0) return new Map();
  // Every target carries its refs and listing, so the run never reads the
  // applist. The tracked view stands behind it all the same.
  const openStore = async () => trackedView(deps.store, plan.set, pluginsOf(deps));
  const run = await planInstallRun(
    placing.map((t) => t.plugin),
    { refs, listings },
    { dryRun: plan.dryRun },
    { ctx: () => deps.ctx, openStore },
  );
  const result = await applyRun(run, {
    ctx: () => deps.ctx,
    authorize: async () => opts.elevation,
    listAfter,
  });
  return new Map(result.runs.map((r) => [r.pluginId, r]));
}

// One target's rows from its batch. The bundle classifies by package identity
// (ADR 0074), so it reads the batch's listing rather than the report's
// classifier, and a listing that could not be taken fails every ref it
// attempted. A clean batch is trusted where the listing has no evidence (ADR
// 0038 rule 3).
function placeTarget(
  target: InstallTarget,
  run: PluginRun | undefined,
  state: State,
  deps: BundleDeps,
  track: boolean,
): {
  entries: PackageOutcomeEntry<InstallOutcome>[];
  summary: PluginSummary;
  state: State;
} {
  const { plugin } = target;
  const present = target.present.map((row) => bundleEntry(target, row, 'already-present'));
  // A target that never probed has no present rows, and one that probed has no stranded rows.
  if (!places(target)) {
    return { entries: [...present, ...strandedEntries(target)], summary: summaryOf(target), state };
  }
  // The run leaves out a backend without the verb, which a target must not be.
  if (run === undefined) throw new Error(`Plugin ${plugin.manifest.id} has no install()`);

  const failure = (ref: PackageRef) =>
    'failures' in run ? failureForRef(run.failures, ref)?.message : undefined;
  if (run.kind === 'dry-ran') {
    const entries = target.absent.map((row) => {
      const why = failure(row.ref);
      return why === undefined
        ? bundleEntry(target, row, 'planned')
        : bundleEntry(target, row, 'failed', why);
    });
    return { entries: [...present, ...entries], summary: summaryOf(target), state };
  }
  if (run.kind !== 'ran') {
    const entries = target.absent.map((row) =>
      bundleEntry(target, row, 'failed', failure(row.ref) ?? run.reason),
    );
    return { entries: [...present, ...entries], summary: summaryOf(target, run.reason), state };
  }
  const identity = identityOf(deps);
  let next = state;
  const at = stamp(deps);
  const entries = target.absent.map((row) => {
    const listed = listedRow(run.after, plugin, row.ref);
    const why = failure(row.ref);
    if (listed?.installed !== true && why !== undefined) {
      return bundleEntry(target, row, 'failed', why);
    }
    // Provenance under the name the backend lists and an App Store id, so a
    // later back-out compares like with like (ADR 0080, ADR 0090).
    if (track) {
      next = addProvenance(next, { ...recordFor(plugin, listed?.ref ?? row.ref), at }, identity);
    }
    return bundleEntry(target, row, 'installed');
  });
  return { entries: [...present, ...entries], summary: summaryOf(target), state: next };
}

/**
 * Install a plan's absent packages through one Install run, and classify
 * them target by target. Provenance is added to `state` for each `installed`
 * package when the plan tracks. Writes no file: the caller holds the lock and
 * writes the state. A dry run hands the refs to `install()` under the dry-run
 * flag, so each plugin prints what it would run, and every one is `planned`.
 */
export async function placePlan(
  plan: BundleInstallPlan,
  state: State,
  deps: BundleDeps,
  opts: BundleApplyOptions = {},
): Promise<Placed> {
  const runs = await installRun(plan, deps, opts);
  let next = state;
  const entries: PackageOutcomeEntry<InstallOutcome>[] = [];
  const summaries: PluginSummary[] = [];
  for (const target of plan.targets) {
    const run = runs.get(target.plugin.manifest.id);
    const placed = placeTarget(target, run, next, deps, plan.track);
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
  const { packages, pins } = bundleRecords(plugins, resolved.flat);
  const { source } = resolved;
  // A path reference is never tracked, so it never reaches here as a path.
  const recorded: LastKnownSet['source'] =
    source.kind === 'inline' || source.kind === 'built-in'
      ? { kind: source.kind, origin: resolved.name }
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
 * Apply a plan. A dry run writes nothing and takes no lock, and reads the
 * state its plan carries. A wet run takes the state lock before any
 * `install()` call, installs, records provenance and the last-known set, gives
 * the lock up, and adopts the name. It never rolls back and never prunes.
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
    const { report } = await placePlan(plan, stateForWrite(plan.set), deps, opts);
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
