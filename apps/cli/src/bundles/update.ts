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
 * provenance, as `bundle install` does, then starts an Update run
 * (`src/plugins/run.ts`, ADR 0087) over the resolved set under the ordinary
 * pin and skip policy, with the bundle pins laid under the applist's as the
 * tracked view lays them (#81). That run holds back a package whose app is
 * open (ADR 0077), writes the Run record (ADR 0078), and hands its one
 * authorization the elevation the bundle update already holds (ADR 0040).
 * With `prune` it then backs out the surplus. The last-known set advances
 * whenever resolve succeeded, and a dry run advances nothing and writes
 * nothing.
 *
 * The result is four parts, rendered by the command as one table: the place
 * phase as an install report, the upgrade phase as an update report, the
 * surplus, and the prune report when one ran. Beside them it carries the
 * upgrade's withheld buckets, for the command to say (ADR 0034). Exit
 * follows the fully realized rule: surplus alone never forces non-zero, and a
 * prune that leaves residue does (ADR 0038, ADR 0063).
 *
 * The operation returns data. It prints nothing, reads no TTY, and sets no
 * exit code (ADR 0054).
 *
 * @module
 */

import {
  type InstallReport,
  type UninstallReport,
  type UpdateReport,
  buildMutationReport,
  exitCodeFor,
} from '../commands/mutation-report';
import type { RecordRun } from '../config/runs';
import type { Elevation } from '../plugins/elevation';
import type { PolicyStore } from '../plugins/operations';
import { type BackendWithheld, applyRun, planUpdateRun } from '../plugins/run';
import type { Plugin } from '../plugins/types';
import type { AdoptedBundle, AdoptedSet } from './adopted';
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
import { bundleRecords } from './package';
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
  /** Where the upgrade phase's Run record goes (ADR 0078). Absent, nothing is recorded. */
  readonly recordRun?: RecordRun;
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
  /** The upgrade phase's withheld buckets, per backend it planned (ADR 0034), for the command to say. */
  readonly withheld: readonly BackendWithheld[];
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
  const { packages, pins } = bundleRecords(pluginsOf(deps), plan.resolved.flat);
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
// names, each App Store label with its id so the app `mas list` names is
// matched by it (#429), and the applist's pins and skips with the bundle pins
// laid under.
function upgradeStore(resolved: ResolvedBundle, set: AdoptedSet, deps: BundleDeps): PolicyStore {
  const view = trackedView(deps.store, set, pluginsOf(deps));
  const own = (key: string) => resolved.flat.packages.filter((p) => p.key === key);
  return {
    list: (key) => own(key).map((p) => p.name),
    id: (key, name) => own(key).find((p) => p.name === name)?.id,
    selectionFor: (pluginId) => view.selectionFor(pluginId),
  };
}

// The upgrade phase: an Update run over the targets the place phase could
// probe. A target that never ran is in the place report already, so it is
// not counted twice. Its one authorization is the elevation the bundle
// update already holds, so root is never asked for twice (ADR 0040).
async function upgrade(
  plan: BundleUpdatePlan,
  deps: BundleDeps,
  opts: BundleUpdateApplyOptions,
): Promise<{ report: UpdateReport; withheld: readonly BackendWithheld[] }> {
  const store = upgradeStore(plan.place.resolved, await adoptedWithFresh(plan.place, deps), deps);
  const { dryRun } = plan.place;
  const run = await planUpdateRun(
    upgradingPlugins(plan),
    {},
    { dryRun },
    { ctx: () => deps.ctx, openStore: async () => store },
  );
  const result = await applyRun(run, {
    ctx: () => deps.ctx,
    authorize: async () => opts.elevation,
    ...(opts.recordRun === undefined ? {} : { recordRun: opts.recordRun }),
    listAfter,
  });
  const report = buildMutationReport('update', result.runs, {
    dryRun,
    deferred: result.deferred,
  }) as UpdateReport;
  return { report, withheld: result.withheld };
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
      upgrade: upgraded.report,
      surplus: plan.surplus,
      withheld: upgraded.withheld,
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
