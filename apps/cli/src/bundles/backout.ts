/**
 * The back-out behind `bundle uninstall`: plan, then apply (ADR 0039,
 * ADR 0080, ADR 0082 decisions 2, 3 and 7).
 *
 * The plan resolves the argument offline and takes its portable identity. It
 * finds the bundle under `bundles:`, or else among the last-known sets, so a
 * bundle whose name left the applist by hand is still backed out. The
 * candidates are the union of the fresh resolution and the last-known set,
 * and a bundle that is only in `state.yaml` uses its last-known set alone.
 *
 * A candidate is removed only when macup installed it and nothing else claims
 * it, with this bundle left out of the claims. Every other candidate is kept
 * with its reason, and a keep is the rule working, not a shortfall. The plan
 * probes each target with a removal: a missing backend, or a plugin with no
 * `uninstall`, is `unavailable`. It says which plugins need root and, under
 * `zap`, which removals are casks. Confirmation is the command's.
 *
 * Apply takes the state lock first. It runs `uninstall` per target, and a
 * target that needs root runs only under a granted elevation. An after
 * snapshot is the verdict. A removed package loses its provenance. A package
 * that stays is residue with its reason (`unavailable`, `declined-elevation`,
 * `refused` or `failed`) and keeps its provenance. The name leaves `bundles:`
 * and the last-known set is deleted whatever the machine outcome, and
 * `bundle-definitions:` is never touched. A dry run plans, prints what each
 * plugin would run, and writes nothing, and it asks for no root.
 *
 * {@link planPackageBackout} backs out a given package set for a bundle under
 * the same rules, with no applist edit: the prune of `bundle update --prune`.
 *
 * The operations return data. They print nothing, read no TTY, and set no
 * exit code (ADR 0054).
 *
 * @module
 */

import { ErrInvalidConfig, ErrUsage } from '../errors';
import { type Elevation, elevates } from '../plugins/elevation';
import {
  type PackageOutcomeEntry,
  type PluginSummary,
  type UninstallOutcome,
  type UninstallReport,
  buildUninstallReport,
} from '../plugins/mutation-report';
import { applyRefs, failureForRef, runBatch } from '../plugins/operations';
import type { PackageRef, Plugin } from '../plugins/types';
import {
  type AdoptedSet,
  adoptedEntryOf,
  keepReasonOf,
  lastKnownOf,
  spellingsOf,
  stateForWrite,
  viewWithout,
} from './adopted';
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
import { bundleRecords, listedRow, refFor } from './package';
import type { ResolvedBundle } from './resolve';
import {
  type IdentityRule,
  type PackageRecord,
  type RESIDUE_REASONS,
  type State,
  addResidue,
  clearResidue,
  deleteLastKnown,
  dropProvenance,
  samePackage,
} from './state';

/** Why a back-out left a package behind (ADR 0080). */
export type ResidueReason = (typeof RESIDUE_REASONS)[number];

/** How one back-out runs. */
export interface BackoutOptions {
  /** Plan and report, and write nothing (ADR 0056). */
  readonly dryRun?: boolean;
  /** Remove a cask's support files too (`brew uninstall --cask --zap`). */
  readonly zap?: boolean;
}

/** One package the back-out acts on: its state record and the ref its plugin removes. */
export interface BackoutRow {
  readonly record: PackageRecord;
  readonly ref: PackageRef;
}

/** One package the back-out keeps, and why (ADR 0082 decision 2). */
export interface KeptPackage extends BackoutRow {
  /** `claimed by <bundle>`, `tracked in the applist`, or `not installed by macup`. */
  readonly reason: string;
}

/** One target with a removal: how it probed, and what it removes. */
export interface BackoutTarget {
  readonly target: string;
  /** Its plugin. Absent when this plugin set has none for the target. */
  readonly plugin?: Plugin;
  /** The probe, or why the target cannot remove anything. */
  readonly probe: TargetProbe;
  /** Listed on the machine: the refs `uninstall` gets. */
  readonly remove: readonly BackoutRow[];
  /** No longer listed: removed already, so only the state forgets them. */
  readonly gone: readonly BackoutRow[];
}

/** What {@link applyBackout} does to the applist and the last-known sets. */
export interface BackoutForget {
  /** The reference to drop from `bundles:`. Absent when the bundle is only in `state.yaml`. */
  readonly applistRef?: string;
  /** The last-known set to delete. Absent when there is none. */
  readonly stateKey?: string;
}

/** What {@link planBackout} and {@link planPackageBackout} return. */
export interface BackoutPlan {
  /** The bundle the residue names: its portable identity. */
  readonly bundle: string;
  /** Whether the bundle is only in `state.yaml`. */
  readonly stateOnly: boolean;
  readonly dryRun: boolean;
  readonly zap: boolean;
  /** The targets with a removal, in candidate order. */
  readonly targets: readonly BackoutTarget[];
  /** The candidates the rule keeps, with their reasons. */
  readonly kept: readonly KeptPackage[];
  /** The removal set: every package macup would take off, whether listed or gone. */
  readonly removal: readonly PackageRecord[];
  /** The plugins that need root for their removals, for the command to authorize (ADR 0040). */
  readonly elevating: readonly Plugin[];
  /** The removals that are casks, when `zap` is set, for the command's warning. */
  readonly casks: readonly PackageRecord[];
  /** What the back-out forgets. Empty for a package back-out. */
  readonly forget: BackoutForget;
  /** The report before the fact: `planned`, `kept`, `unavailable` or `failed`. */
  readonly preview: UninstallReport;
  /** The adopted set the plan was judged against, which apply reuses (ADR 0054). */
  readonly set: AdoptedSet;
}

/** How {@link applyBackout} runs, beyond the plan. */
export interface BackoutApplyOptions {
  /** The run's one pre-authorization. Absent or declined, a target that needs root removes nothing. */
  readonly elevation?: Elevation;
}

function uniquePackages(
  records: readonly PackageRecord[],
  identity: IdentityRule,
): PackageRecord[] {
  const out: PackageRecord[] = [];
  for (const r of records) if (!out.some((o) => samePackage(o, r, identity))) out.push(r);
  return out;
}

function rowFor(plugins: readonly Plugin[], record: PackageRecord): BackoutRow {
  return { record, ref: refFor(plugins, record) };
}

async function probeFor(
  plugin: Plugin | undefined,
  target: string,
  deps: BundleDeps,
): Promise<TargetProbe> {
  if (plugin === undefined) {
    return { status: 'unavailable', reason: `no plugin for ${target} on this machine` };
  }
  if (plugin.uninstall === undefined) {
    return { status: 'unavailable', reason: `${target} cannot uninstall a package` };
  }
  return probeTarget(plugin, deps.ctx);
}

function entry(
  pluginId: string,
  ref: PackageRef,
  outcome: UninstallOutcome,
  detail?: string,
): PackageOutcomeEntry<UninstallOutcome> {
  return detail === undefined ? { pluginId, ref, outcome } : { pluginId, ref, outcome, detail };
}

function summaryOf(target: BackoutTarget): PluginSummary {
  return target.probe.status === 'ok'
    ? { pluginId: target.target, status: 'ran' }
    : { pluginId: target.target, status: target.probe.status, reason: target.probe.reason };
}

// A target that never ran leaves its packages as residue: `unavailable` for
// a missing backend or a plugin with no `uninstall`, `failed` for a probe
// that errored. Undefined for a target that can remove.
function stranded(
  target: BackoutTarget,
): { readonly reason: ResidueReason; readonly message: string } | undefined {
  const { probe } = target;
  if (probe.status === 'ok') {
    return target.plugin === undefined
      ? { reason: 'unavailable', message: 'no plugin' }
      : undefined;
  }
  return { reason: probe.status === 'failed' ? 'failed' : 'unavailable', message: probe.reason };
}

// The row of a package that stays: `unavailable` for that residue reason,
// `failed` for every other, with the reason in `detail` (ADR 0082 decision 2).
function residueEntry(
  row: BackoutRow,
  reason: ResidueReason,
  message: string,
): PackageOutcomeEntry<UninstallOutcome> {
  const outcome = reason === 'unavailable' ? 'unavailable' : 'failed';
  return entry(row.record.target, row.ref, outcome, `${reason}: ${message}`);
}

function keptEntries(kept: readonly KeptPackage[]): PackageOutcomeEntry<UninstallOutcome>[] {
  return kept.map((k) => entry(k.record.target, k.ref, 'kept', k.reason));
}

function previewOf(
  targets: readonly BackoutTarget[],
  kept: readonly KeptPackage[],
  dryRun: boolean,
): UninstallReport {
  const entries = targets.flatMap((t) => {
    const rows = [...t.remove, ...t.gone];
    const stays = stranded(t);
    if (stays === undefined) return rows.map((r) => entry(t.target, r.ref, 'planned'));
    return rows.map((r) => residueEntry(r, stays.reason, stays.message));
  });
  return buildUninstallReport(targets.map(summaryOf), [...entries, ...keptEntries(kept)], {
    dryRun,
  });
}

/** What {@link planPackageBackout} reads beyond the packages. */
export interface PackageBackoutInput {
  /** The bundle the residue names. */
  readonly bundle: string;
  readonly packages: readonly PackageRecord[];
  /** Every spelling of the bundle under `bundles:`, left out of the claims. */
  readonly leaveOut: readonly string[];
  /** The adopted set the caller opened, with the state it read. */
  readonly set: AdoptedSet;
  /** What apply forgets: nothing for a package back-out. */
  readonly forget?: BackoutForget;
  /** Whether the bundle is only in `state.yaml`. */
  readonly stateOnly?: boolean;
}

/**
 * Plan backing out a given package set for a bundle, under the back-out's
 * rules and with no applist edit. Probes each target that has a removal.
 * Writes nothing.
 */
export async function planPackageBackout(
  input: PackageBackoutInput,
  deps: BundleDeps,
  opts: BackoutOptions = {},
): Promise<BackoutPlan> {
  const plugins = pluginsOf(deps);
  const identity = identityOf(deps);
  const others = viewWithout(input.set, input.leaveOut);
  const kept: KeptPackage[] = [];
  const removable: BackoutRow[] = [];
  for (const record of uniquePackages(input.packages, identity)) {
    const row = rowFor(plugins, record);
    const reason = keepReasonOf(others, record);
    if (reason === undefined) removable.push(row);
    else kept.push({ ...row, reason });
  }

  const targets: BackoutTarget[] = [];
  for (const target of [...new Set(removable.map((r) => r.record.target))]) {
    const plugin = plugins.find((p) => p.manifest.id === target);
    const rows = removable.filter((r) => r.record.target === target);
    const probe = await probeFor(plugin, target, deps);
    if (probe.status !== 'ok' || plugin === undefined) {
      targets.push({ target, ...(plugin ? { plugin } : {}), probe, remove: rows, gone: [] });
      continue;
    }
    // The listed ref carries what the plugin removes by, such as an App
    // Store id, which a record an older macup wrote does not hold.
    const remove: BackoutRow[] = [];
    const gone: BackoutRow[] = [];
    for (const row of rows) {
      const listed = listedRow(probe.statuses, plugin, row.ref);
      if (listed?.installed === true) remove.push({ record: row.record, ref: listed.ref });
      else gone.push(row);
    }
    targets.push({ target, plugin, probe, remove, gone });
  }

  const dryRun = opts.dryRun ?? false;
  const zap = opts.zap ?? false;
  const acting = targets.filter((t) => t.probe.status === 'ok' && t.remove.length > 0);
  return {
    bundle: input.bundle,
    stateOnly: input.stateOnly ?? false,
    dryRun,
    zap,
    targets,
    kept,
    removal: removable.map((r) => r.record),
    elevating: acting.flatMap((t) =>
      t.plugin !== undefined && elevates(t.plugin.manifest, 'uninstall') ? [t.plugin] : [],
    ),
    casks: zap
      ? acting.flatMap((t) => t.remove.filter((r) => r.ref.kind === 'cask').map((r) => r.record))
      : [],
    forget: input.forget ?? {},
    preview: previewOf(targets, kept, dryRun),
    set: input.set,
  };
}

/**
 * Plan backing out a bundle by its reference (ADR 0039, ADR 0080). It opens
 * the adopted set unless the caller hands it one, as the Dashboard hands its
 * round's (ADR 0093).
 * @throws ErrInvalidConfig when `state.yaml` is damaged, or when the
 * reference does not resolve and no last-known set answers it.
 * @throws ErrUsage when the bundle is neither under `bundles:` nor in `state.yaml`.
 */
export async function planBackout(
  ref: string,
  deps: BundleDeps,
  opts: BackoutOptions = {},
  adopted?: AdoptedSet,
): Promise<BackoutPlan> {
  const set = adopted ?? (await openAdoptedFor(deps));
  // A writer stops on a damaged state file before it resolves or probes (ADR 0080).
  stateForWrite(set);
  let resolved: ResolvedBundle | undefined;
  let unresolved: ErrInvalidConfig | undefined;
  try {
    // Offline: only `bundle install`, `bundle update` and `bundle fetch`
    // reach the network (ADR 0082 decision 5).
    resolved = await resolveRef(deps, ref, { offline: true });
  } catch (err) {
    if (!(err instanceof ErrInvalidConfig)) throw err;
    unresolved = err;
  }
  const keys = spellingsOf(ref, resolved?.portable);
  const applistRef = adoptedEntryOf(set, keys)?.ref;
  const known = lastKnownOf(set, keys);
  const stateKey = known?.key;
  const bundle = applistRef ?? stateKey;
  if (bundle === undefined) {
    if (unresolved !== undefined) throw unresolved;
    throw new ErrUsage(
      `bundle "${ref}" is not adopted here: it is not under bundles: in the applist, and state.yaml has no last-known set for it.`,
    );
  }
  const lastKnown = known?.lastKnown.packages ?? [];
  // A bundle only in state.yaml uses its last-known set alone (ADR 0082
  // decision 7). An adopted one adds its fresh resolution, so a moved
  // bundle's surplus comes off with the rest.
  const fresh =
    applistRef !== undefined && resolved !== undefined
      ? bundleRecords(pluginsOf(deps), resolved.flat).packages
      : [];
  return planPackageBackout(
    {
      bundle,
      packages: [...fresh, ...lastKnown],
      leaveOut: keys,
      set,
      forget: {
        ...(applistRef === undefined ? {} : { applistRef }),
        ...(stateKey === undefined ? {} : { stateKey }),
      },
      stateOnly: applistRef === undefined,
    },
    deps,
    opts,
  );
}

/** What backing a plan out produced: the report, and the state with its provenance and residue. */
export interface BackedOut {
  readonly report: UninstallReport;
  readonly state: State;
}

/**
 * Back a plan out against a state the caller holds under the lock: remove,
 * reconcile against an after snapshot, and record provenance and residue.
 * Forgets the last-known set the plan names. Writes no file. A dry run hands
 * the refs to `uninstall` under the dry-run flag, asks for no root, and
 * returns the state unchanged.
 */
export async function backOutPlan(
  plan: BackoutPlan,
  state: State,
  deps: BundleDeps,
  opts: BackoutApplyOptions = {},
): Promise<BackedOut> {
  const identity = identityOf(deps);
  const at = stamp(deps);
  let next = state;
  const entries: PackageOutcomeEntry<UninstallOutcome>[] = [];
  const residue = (row: BackoutRow, reason: ResidueReason, message: string) => {
    next = addResidue(next, { ...row.record, bundle: plan.bundle, reason, at }, identity);
    entries.push(residueEntry(row, reason, message));
  };
  const removed = (row: BackoutRow) => {
    next = clearResidue(dropProvenance(next, row.record, identity), row.record, identity);
    entries.push(entry(row.record.target, row.ref, 'removed'));
  };

  for (const target of plan.targets) {
    const { plugin, probe } = target;
    const stays = stranded(target);
    if (stays !== undefined || plugin === undefined) {
      const { reason, message } = stays ?? { reason: 'unavailable' as const, message: 'no plugin' };
      for (const row of [...target.remove, ...target.gone]) {
        if (plan.dryRun) entries.push(residueEntry(row, reason, message));
        else residue(row, reason, message);
      }
      continue;
    }
    if (plan.dryRun) {
      if (target.remove.length > 0) {
        await applyRefs(
          plugin,
          deps.ctx,
          'uninstall',
          target.remove.map((r) => r.ref),
          {
            dryRun: true,
            zap: plan.zap,
          },
        );
      }
      for (const row of [...target.remove, ...target.gone]) {
        entries.push(entry(target.target, row.ref, 'planned'));
      }
      continue;
    }
    for (const row of target.gone) removed(row);
    if (target.remove.length === 0) continue;
    if (elevates(plugin.manifest, 'uninstall') && opts.elevation?.granted !== true) {
      const why =
        opts.elevation?.granted === false
          ? opts.elevation.reason
          : 'no authorization was requested';
      for (const row of target.remove) residue(row, 'declined-elevation', why);
      continue;
    }
    const refs = target.remove.map((r) => r.ref);
    // A back-out removes packages, and the Install run and the Update run
    // each plan an install or an update, never a removal, so it runs its own
    // uninstall batch (ADR 0087 amendment, #471).
    const { failures, run } = await runBatch(plugin, deps.ctx, 'uninstall', refs, {
      before: probe.status === 'ok' ? probe.statuses : [],
      zap: plan.zap,
      listAfter,
      ...(opts.elevation === undefined ? {} : { elevation: opts.elevation }),
    });
    // The back-out classifies by package identity (ADR 0074), so it reads
    // the batch's listing rather than the report's classifier. A wet batch
    // is never dry-ran.
    for (const row of target.remove) {
      const failure = failureForRef(failures, row.ref);
      if (run.kind === 'failed') {
        residue(row, 'failed', failure?.message ?? run.reason);
      } else if (run.kind === 'ran' && listedRow(run.after, plugin, row.ref)?.installed === true) {
        residue(
          row,
          failure?.refused === true ? 'refused' : 'failed',
          failure?.message ?? 'still installed',
        );
      } else {
        removed(row);
      }
    }
  }
  entries.push(...keptEntries(plan.kept));
  if (!plan.dryRun && plan.forget.stateKey !== undefined) {
    next = deleteLastKnown(next, plan.forget.stateKey);
  }
  return {
    report: buildUninstallReport(plan.targets.map(summaryOf), entries, { dryRun: plan.dryRun }),
    state: next,
  };
}

/**
 * Apply a back-out plan. A dry run writes nothing and takes no lock, and
 * reads the state its plan carries. A wet run takes the state lock before any
 * `uninstall` call, removes, records the outcome in `state.yaml`, gives the
 * lock up, and drops the name from `bundles:` whatever the machine outcome
 * (ADR 0039).
 * @throws ErrStateLocked when a live process holds the state lock. Nothing has run.
 * @throws ErrInvalidConfig when `state.yaml` became damaged since the plan.
 */
export async function applyBackout(
  plan: BackoutPlan,
  deps: BundleDeps,
  opts: BackoutApplyOptions = {},
): Promise<UninstallReport> {
  if (plan.dryRun) return (await backOutPlan(plan, stateForWrite(plan.set), deps, opts)).report;
  const report = await withStateLock(deps, async (state) => {
    const done = await backOutPlan(plan, state, deps, opts);
    return { state: done.state, result: done.report };
  });
  const { applistRef } = plan.forget;
  if (applistRef !== undefined && deps.store.dropBundle(applistRef)) {
    await deps.store.save('bundle uninstall');
  }
  return report;
}
