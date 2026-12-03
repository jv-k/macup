/**
 * The operation behind `bundle update`: reconcile up (ADR 0063, ADR 0082
 * decision 12).
 *
 * The plan resolves like `bundle install`, reading the cache unless asked to
 * refresh. It plans the place phase through the install path and names each
 * surplus package as `no longer in <bundle>`. With `prune`, it also plans the
 * surplus's back-out through the package back-out, and the command confirms
 * that before apply (#348).
 *
 * Apply takes the state lock once. It places every absent package with
 * provenance, as `bundle install` does, then runs `update` over the resolved
 * set under the ordinary pin and skip policy, with the bundle pins laid under
 * the applist's as the tracked view lays them (#81). With `prune` it then
 * backs out the surplus. The last-known set advances whenever resolve
 * succeeded, and a dry run advances nothing and writes nothing.
 *
 * The result is four parts, rendered by the command as one table: the place
 * phase as an install report, the upgrade phase as an update report, the
 * surplus, and the prune report when one ran. Exit follows the fully realized
 * rule: surplus alone never forces non-zero, and a prune that leaves residue
 * does (ADR 0038, ADR 0063).
 *
 * The operation returns data. It prints nothing, reads no TTY, and sets no
 * exit code (ADR 0054).
 *
 * @module
 */

import {
  type InstallReport,
  type PluginRun,
  type UninstallReport,
  type UpdateReport,
  buildMutationReport,
  dryRan,
  exitCodeFor,
} from '../commands/mutation-report';
import type { Elevation } from '../plugins/elevation';
import { type PolicyStore, applyRefs, selectUpdate } from '../plugins/operations';
import { probe, probeOutcomeReason } from '../plugins/probe';
import type { Plugin } from '../plugins/types';
import type { AdoptedBundle, AdoptedSet } from './adopted';
import { flatRecords } from './adopted';
import { type BackoutPlan, backOutPlan, planPackageBackout } from './backout';
import {
  type BundleInstallPlan,
  adoptPlan,
  bundleExitCode,
  placePlan,
  planResolved,
  recordResolution,
} from './install';
import {
  type BundleDeps,
  adoptedWithout,
  listAfter,
  pluginsOf,
  readStateForWrite,
  resolveRef,
  withStateLock,
} from './machine';
import type { ResolvedBundle } from './resolve';
import type { PackageRecord, State } from './state';
import { trackedView } from './tracked-store';

/** How one `bundle update` runs. */
export interface BundleUpdateOptions {
  /** Plan and report, and write nothing (ADR 0056). */
  readonly dryRun?: boolean;
  /** Fetch a remote even when the cache holds it. Without it, resolve reads the cache only (ADR 0082 decision 5). */
  readonly refresh?: boolean;
  /** Back the surplus out (`--prune`). */
  readonly prune?: boolean;
  /** With `prune`, remove a surplus cask's support files too. */
  readonly zap?: boolean;
}

/** A package the bundle no longer lists, that macup installed and nothing else claims (ADR 0063). */
export interface SurplusPackage {
  readonly record: PackageRecord;
  /** `no longer in <bundle>`. */
  readonly reason: string;
}

/** What {@link planBundleUpdate} returns. */
export interface BundleUpdatePlan {
  /** The place phase: the install plan of the fresh resolution. */
  readonly place: BundleInstallPlan;
  /** The surplus, named and left unless `prune`. */
  readonly surplus: readonly SurplusPackage[];
  /** The surplus's back-out, planned when `prune` is set and there is surplus. */
  readonly prune?: BackoutPlan;
}

/** How {@link applyBundleUpdate} runs, beyond the plan. */
export interface BundleUpdateApplyOptions {
  /** The run's one pre-authorization, for every phase (ADR 0040). */
  readonly elevation?: Elevation;
}

/** What {@link applyBundleUpdate} returns: the four parts of ADR 0082 decision 12. */
export interface BundleUpdateResult {
  /** The place phase. */
  readonly place: InstallReport;
  /** The upgrade phase. */
  readonly upgrade: UpdateReport;
  /** The surplus the run named. */
  readonly surplus: readonly SurplusPackage[];
  /** The prune report, when a prune ran. */
  readonly prune?: UninstallReport;
  /** The resolve warnings, for the command to print. */
  readonly warnings: readonly string[];
}

/**
 * The plugins the upgrade phase can run: each target that probed and has an
 * `update`. With `placingPlugins` of the place phase, the sets the
 * run's authorization covers (ADR 0040).
 */
export function upgradingPlugins(plan: BundleUpdatePlan): Plugin[] {
  return plan.place.targets
    .filter((t) => t.probe.status === 'ok' && t.plugin.update !== undefined)
    .map((t) => t.plugin);
}

/**
 * Plan a bundle update: resolve, plan the place phase, name the surplus, and
 * plan its prune when asked. Writes nothing.
 * @throws ErrInvalidConfig when the reference does not resolve or `state.yaml` is damaged.
 */
export async function planBundleUpdate(
  ref: string,
  deps: BundleDeps,
  opts: BundleUpdateOptions = {},
): Promise<BundleUpdatePlan> {
  const dryRun = opts.dryRun ?? false;
  const refresh = opts.refresh ?? false;
  const resolved = await resolveRef(deps, ref, { dryRun, refresh, offline: !refresh });
  const place = await planResolved(ref, resolved, deps, { dryRun });
  const bundle = place.portable ?? place.name;
  const surplus = place.surplus.map((record) => ({ record, reason: `no longer in ${bundle}` }));
  if (opts.prune !== true || surplus.length === 0) return { place, surplus };
  const prune = await planPackageBackout(
    {
      bundle,
      packages: place.surplus,
      leaveOut: [ref, bundle],
      state: await readStateForWrite(deps),
    },
    deps,
    { dryRun, ...(opts.zap === true ? { zap: true } : {}) },
  );
  return { place, surplus, prune };
}

// The adopted set as this run sees it: the other adopted bundles, with this
// one's fresh resolution at its place under `bundles:`, so its pins rank
// where the tracked view ranks them (#81).
async function adoptedWithFresh(plan: BundleInstallPlan, deps: BundleDeps): Promise<AdoptedSet> {
  const keys = [plan.ref, ...(plan.portable === undefined ? [] : [plan.portable])];
  const others = await adoptedWithout(deps, keys);
  const { packages, pins } = flatRecords(pluginsOf(deps), plan.resolved.flat);
  const own: AdoptedBundle = {
    ref: plan.portable ?? plan.ref,
    resolved: plan.resolved,
    packages,
    pins,
    warnings: [],
    shadows: [],
    surplus: [],
  };
  const at = deps.store.adoptedBundles().findIndex((r) => keys.includes(r));
  const bundles = [...others.bundles];
  bundles.splice(at === -1 ? bundles.length : at, 0, own);
  return { ...others, bundles };
}

// The policy the upgrade selects under: the resolved set as the tracked
// names, and the applist's pins and skips with the bundle pins laid under.
function upgradeStore(resolved: ResolvedBundle, set: AdoptedSet, deps: BundleDeps): PolicyStore {
  const view = trackedView(deps.store, set, pluginsOf(deps));
  return {
    list: (key) => resolved.flat.packages.filter((p) => p.key === key).map((p) => p.name),
    selectionFor: (pluginId) => view.selectionFor(pluginId),
  };
}

async function upgradeTarget(
  plugin: Plugin,
  store: PolicyStore,
  deps: BundleDeps,
  opts: { readonly dryRun: boolean; readonly elevation?: Elevation },
): Promise<PluginRun> {
  const pluginId = plugin.manifest.id;
  const outcome = await probe(plugin, deps.ctx, { onlyOutdated: true });
  if (outcome.kind !== 'ok') {
    return { kind: 'failed', pluginId, refs: [], reason: probeOutcomeReason(outcome) };
  }
  const { refs } = selectUpdate(plugin, outcome.statuses, store, {});
  if (refs.length === 0)
    return { kind: 'ran', pluginId, refs, before: outcome.statuses, after: [] };
  const { failures } = await applyRefs(plugin, deps.ctx, 'update', refs, {
    dryRun: opts.dryRun,
    ...(opts.elevation === undefined ? {} : { elevation: opts.elevation }),
  });
  if (opts.dryRun) return dryRan(pluginId, refs, failures);
  const after = await listAfter(plugin, deps.ctx);
  if ('error' in after) return { kind: 'failed', pluginId, refs, reason: after.error, failures };
  const run = { kind: 'ran' as const, pluginId, refs, before: outcome.statuses, after };
  return failures.length > 0 ? { ...run, failures } : run;
}

// The upgrade phase: only the targets the place phase could probe. A target
// that never ran is in the place report already, so it is not counted twice.
async function upgrade(
  plan: BundleUpdatePlan,
  deps: BundleDeps,
  opts: BundleUpdateApplyOptions,
): Promise<UpdateReport> {
  const store = upgradeStore(plan.place.resolved, await adoptedWithFresh(plan.place, deps), deps);
  const runs: PluginRun[] = [];
  for (const target of plan.place.targets) {
    if (target.probe.status !== 'ok' || target.plugin.update === undefined) continue;
    runs.push(
      await upgradeTarget(target.plugin, store, deps, {
        dryRun: plan.place.dryRun,
        ...(opts.elevation === undefined ? {} : { elevation: opts.elevation }),
      }),
    );
  }
  return buildMutationReport('update', runs, { dryRun: plan.place.dryRun }) as UpdateReport;
}

async function runPhases(
  plan: BundleUpdatePlan,
  state: State,
  deps: BundleDeps,
  opts: BundleUpdateApplyOptions,
): Promise<{ state: State; result: BundleUpdateResult }> {
  const placed = await placePlan(plan.place, state, deps, opts);
  let next = plan.place.dryRun ? state : recordResolution(plan.place, placed.state, deps);
  const upgraded = await upgrade(plan, deps, opts);
  let prune: UninstallReport | undefined;
  if (plan.prune !== undefined) {
    const done = await backOutPlan(plan.prune, next, deps, opts);
    prune = done.report;
    if (!plan.place.dryRun) next = done.state;
  }
  return {
    state: next,
    result: {
      place: placed.report,
      upgrade: upgraded,
      surplus: plan.surplus,
      ...(prune === undefined ? {} : { prune }),
      warnings: plan.place.warnings,
    },
  };
}

/**
 * Apply a bundle update plan. A dry run writes nothing and takes no lock. A
 * wet run holds the state lock across all three phases, then adopts the name
 * as `bundle install` does.
 * @throws ErrStateLocked when a live process holds the state lock. Nothing has run.
 * @throws ErrInvalidConfig when `state.yaml` became damaged since the plan.
 */
export async function applyBundleUpdate(
  plan: BundleUpdatePlan,
  deps: BundleDeps,
  opts: BundleUpdateApplyOptions = {},
): Promise<BundleUpdateResult> {
  if (plan.place.dryRun) {
    return (await runPhases(plan, await readStateForWrite(deps), deps, opts)).result;
  }
  const result = await withStateLock(deps, (state) => runPhases(plan, state, deps, opts));
  await adoptPlan(plan.place, deps);
  return result;
}

/**
 * The exit code of a bundle update: the fully realized rule over the place
 * phase, the update rule over the upgrade phase, and the back-out rule over a
 * prune. Surplus alone never forces non-zero (ADR 0063).
 */
export function bundleUpdateExitCode(result: BundleUpdateResult): 0 | 1 {
  const codes = [
    bundleExitCode(result.place),
    exitCodeFor(result.upgrade),
    result.prune === undefined ? 0 : exitCodeFor(result.prune),
  ];
  return codes.some((c) => c === 1) ? 1 : 0;
}
