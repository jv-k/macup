/**
 * The host-owned fan-out behind `all install` and `all update`.
 *
 * Lives here rather than in a backend-less plugin (ADR 0033) so each
 * constituent's failure is isolated: one unavailable backend is reported and
 * stepped over instead of aborting the run.
 *
 * @module
 */

import type { MutateFailure } from '../errors';
import {
  type AfterListing,
  type ApplyOptions,
  MUTATE_VERBS,
  type PolicyStore,
  mutateFor,
  planInstall,
  runBatch,
  selectUpdate,
} from '../plugins/operations';
import type { PluginRun } from '../plugins/plugin-run';
import { type ProbeOutcome, probe, probeOutcomeReason } from '../plugins/probe';
import type {
  MutateOptions,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
} from '../plugins/types';
import type { MutationMode } from './mutation-report';

/** Why a constituent won't run, or the refs it will act on (status 'planned'). */
export interface ConstituentPlan {
  readonly plugin: Plugin;
  readonly status: 'planned' | 'excluded' | 'unavailable' | 'error';
  /**
   * The refs the constituent acts on when `planned`. On `unavailable` or
   * `error`, the refs it would have acted on where selecting them needs no
   * backend (`install`, from the tracked applist), so the report can name
   * each under a backend that never ran. Empty where the listing was to
   * select them (`update`).
   */
  readonly refs: readonly PackageRef[];
  /**
   * The planning probe's listing, kept so the end-of-run report has a
   * `before` snapshot to pair with its `after` (ADR 0052 rule 2). Empty where
   * planning took no listing: a constituent that never ran, or an `install`
   * whose report reads no snapshot (see {@link PlanOptions.dryRun}).
   */
  readonly before: readonly PackageStatus[];
  readonly message?: string;
}

/**
 * How {@link applyComposite} runs: the dry-run switch and the run's one
 * pre-authorization, each constituent's Backend batch reading both (ADR
 * 0040), and the wrapper around each constituent's listing after its batch.
 */
export interface ApplyCompositeOptions extends Pick<ApplyOptions, 'dryRun' | 'elevation'> {
  /** Wraps one constituent's listing after its batch, where the consumer frames the wait. */
  readonly onListAfter?: (
    plugin: Plugin,
    list: () => Promise<AfterListing>,
  ) => Promise<AfterListing>;
}

/** What {@link planComposite} needs to know about the run beyond its mode. */
export interface PlanOptions {
  /**
   * A dry run mutates nothing and its report reads no snapshot (ADR 0056), so
   * `install` planning takes no `before` listing: a wet report is that
   * listing's only reader. `update` lists regardless, since selecting its
   * refs needs the listing.
   */
  readonly dryRun?: boolean;
}

// What every constituent outcome carries, whatever its status.
interface OutcomeFields {
  readonly pluginId: string;
  readonly refs: readonly PackageRef[];
  readonly message?: string;
}

/**
 * How one backend fared inside an `all` run. Recorded per backend so a single
 * failure is isolated rather than aborting the fan-out (ADR 0033). acted: its
 * Backend batch ran, every ref attempted, with `failures` the per-ref detail
 * for the refs whose mutate threw and `run` the batch judged from the listing
 * after it. nothing: no work, with the empty batch's `run` where the backend
 * has the verb. excluded: skip.all. unavailable: backend not installed
 * (ErrPluginUnavailable). error: the backend errored out before any ref could
 * be selected, with `message`.
 */
export type ConstituentOutcome =
  | (OutcomeFields & {
      readonly status: 'acted';
      readonly failures?: readonly MutateFailure[];
      readonly run: PluginRun;
    })
  | (OutcomeFields & {
      readonly status: 'nothing';
      readonly failures?: undefined;
      readonly run?: PluginRun;
    })
  | (OutcomeFields & {
      readonly status: 'excluded' | 'unavailable' | 'error';
      readonly failures?: undefined;
      readonly run?: undefined;
    });

/**
 * Plan the composite `all` fan-out (ADR 0033) WITHOUT mutating: drop backends
 * listed in skip.all (ADR 0037), then per constituent resolve the refs it would
 * act on through the same plan operations the individual commands use
 * (`plugins/operations.ts`, so skip and pin bind on `all` too). A missing
 * backend is `unavailable` (ErrPluginUnavailable), distinct from a real
 * `error` — mirroring the read path (buildOutdatedReport). Planning first lets
 * the caller show a count and skip the confirmation prompt when there is
 * nothing to do.
 *
 * Both modes go through the promoted probe (ADR 0050), check() then list(),
 * for one listing that serves two ends. `update` selects its refs from it,
 * so it lists `onlyOutdated`, then hands the listing to the plan's selection
 * (`selectUpdate`, the half of `planUpdate` below the probe, since the probe
 * here is classified rather than thrown). `install` plans from the tracked
 * applist (`planInstall`, every key) and lists for the report alone: its
 * `before` snapshot (ADR 0052 rule 2), a full listing so a present ref that
 * is up to date is not misread as freshly installed. Where no report will
 * read that snapshot (a dry run, or nothing tracked), availability alone
 * decides the install plan: the probe runs check() and skips the listing
 * (`skipList`), so the unavailable-vs-error split is read off the probe in
 * every case.
 */
export async function planComposite(
  mode: MutationMode,
  constituents: readonly Plugin[],
  store: PolicyStore,
  makeCtx: () => PluginContext,
  opts: PlanOptions = {},
): Promise<ConstituentPlan[]> {
  const excluded = store.selectionFor('all').skipped;
  const plans: ConstituentPlan[] = [];
  for (const plugin of constituents) {
    if (excluded.has(plugin.manifest.id)) {
      plans.push({ plugin, status: 'excluded', refs: [], before: [] });
      continue;
    }
    if (!mutateFor(mode, plugin)) {
      plans.push({ plugin, status: 'planned', refs: [], before: [] });
      continue;
    }
    const ctx = makeCtx();
    const { listOptions } = MUTATE_VERBS[mode];
    if (mode === 'update') {
      // `all update` is the "update everything outdated" command, so it is
      // not scoped to the tracked applist (`showAll`), but skip and pin still
      // bind (ADR 0033), and unenforceable pins upgrade anyway (ADR 0034).
      const outcome = await probe(plugin, ctx, listOptions);
      plans.push(
        planFromProbe(
          plugin,
          outcome,
          (statuses) => selectUpdate(plugin, statuses, store, { showAll: true }).refs,
        ),
      );
      continue;
    }
    // install: each constituent's whole tracked set (the backend skips what
    // is already installed). Not list-based: plugin.list() enumerates only
    // what is installed, so filtering it for not-installed would be empty
    // and `all install` would silently no-op.
    const { refs } = await planInstall(plugin, async () => store, {});
    const skipList = opts.dryRun || refs.length === 0;
    plans.push(planFromProbe(plugin, await probe(plugin, ctx, listOptions, { skipList }), refs));
  }
  return plans;
}

// `refs` is either already selected without the backend (install, from the
// tracked applist), and then the plan names them whatever the probe found,
// or a selector over the listing (update), and then a backend that never ran
// names nothing. A probe that skipped its listing reports `ok` with no
// statuses, which is the empty `before` an install plan without a report
// wants.
function planFromProbe(
  plugin: Plugin,
  outcome: ProbeOutcome,
  refs: readonly PackageRef[] | ((statuses: readonly PackageStatus[]) => PackageRef[]),
): ConstituentPlan {
  if (outcome.kind === 'ok') {
    const planned = typeof refs === 'function' ? refs(outcome.statuses) : refs;
    return { plugin, status: 'planned', refs: planned, before: outcome.statuses };
  }
  const status = outcome.kind === 'unavailable' ? 'unavailable' : 'error';
  const known = typeof refs === 'function' ? [] : refs;
  return { plugin, status, refs: known, before: [], message: probeOutcomeReason(outcome) };
}

/**
 * Apply a plan: each planned constituent's refs through its Backend batch
 * (`runBatch`), one call per ref, every ref attempted whatever happened to
 * the one before it (ADR 0052), so a constituent whose `update()` fails
 * atomically on one ref still gets the rest of its batch. Each constituent is
 * listed again right after its own batch, before the next one starts, and
 * its run is judged from that listing, the same verb listing that planned it.
 * A listing that cannot be taken fails that constituent as a whole, its refs
 * keeping their own failures. A ref's failure is recorded as detail on the
 * outcome, never as a verdict here. The one exception is cancellation:
 * a failure after the signal aborted is what a SIGINT-cancelled subprocess
 * threw, and the run must end there rather than march through the remaining
 * refs and backends. A constituent whose verb needs root runs under
 * `opts.elevation`, or is recorded as failed without running when the run
 * has none (ADR 0040). No constituent's health check runs: `all` never ran
 * them, and the e2e dry-run guard reads every `[dry-run]` line as a mutating
 * call.
 *
 * @throws the constituent's own error, only once `ctx.signal` has aborted.
 */
export async function applyComposite(
  mode: MutationMode,
  plans: readonly ConstituentPlan[],
  makeCtx: () => PluginContext,
  opts: ApplyCompositeOptions,
): Promise<ConstituentOutcome[]> {
  const outcomes: ConstituentOutcome[] = [];
  for (const plan of plans) {
    const pluginId = plan.plugin.manifest.id;
    if (plan.status !== 'planned') {
      outcomes.push({ pluginId, status: plan.status, refs: [], message: plan.message });
      continue;
    }
    if (!mutateFor(mode, plan.plugin)) {
      outcomes.push({ pluginId, status: 'nothing', refs: [] });
      continue;
    }
    if (plan.refs.length === 0) {
      // The empty batch lists nothing: its planning listing stands for both ends.
      const { run } = await runBatch(plan.plugin, makeCtx(), mode, [], {
        before: plan.before,
        dryRun: opts.dryRun,
      });
      outcomes.push({ pluginId, status: 'nothing', refs: [], run });
      continue;
    }
    const { onListAfter } = opts;
    const { failures, run } = await runBatch(plan.plugin, makeCtx(), mode, plan.refs, {
      before: plan.before,
      dryRun: opts.dryRun,
      elevation: opts.elevation,
      healthCheck: false,
      ...(onListAfter ? { onListAfter: (list) => onListAfter(plan.plugin, list) } : {}),
    });
    outcomes.push({
      pluginId,
      status: 'acted',
      refs: plan.refs,
      ...(failures.length > 0 ? { failures } : {}),
      run,
    });
  }
  return outcomes;
}

/** Plan then apply in one call. The command layer splits them to prompt with a count. */
export async function fanOutComposite(
  mode: MutationMode,
  constituents: readonly Plugin[],
  store: PolicyStore,
  makeCtx: () => PluginContext,
  opts: MutateOptions,
): Promise<ConstituentOutcome[]> {
  const plans = await planComposite(mode, constituents, store, makeCtx, { dryRun: opts.dryRun });
  return applyComposite(mode, plans, makeCtx, opts);
}
