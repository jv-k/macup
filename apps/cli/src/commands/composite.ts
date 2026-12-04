/**
 * The composite `all` host surface (ADR 0033, ADR 0053, issue #140).
 *
 * `all` is not a plugin: it is the single "do it across every backend" view
 * the host builds over the real, registered plugins. This module owns:
 *
 *   - {@link COMPOSITE_MANIFEST} / {@link COMPOSITE_DECLARATION} — the
 *     composite's own self-declaration, read by help, completions, the docs
 *     reference, and `macup plugins` so `all` keeps appearing in those
 *     surfaces without living in `BUILTIN_PLUGINS` (`plugins/registry.ts`
 *     holds real backends only);
 *   - {@link listComposite} — the `list` fan-out with per-backend isolation
 *     through the probe, settling ADR 0033's open question in favor of a
 *     host loop rather than a plugin method;
 *   - {@link buildCompositeCommand} — the `all` subcommand tree (list,
 *     install, update), built directly from the constituent plugin list
 *     rather than through `commandsFromManifest` (which now only ever sees
 *     real backends).
 *
 * No code outside this module asks whether a plugin is `all` (`CLAUDE.md`).
 * install/update stay host-owned via `composite-mutate.ts`'s
 * `planComposite`/`applyComposite` (ADR 0033) — this module only adds the
 * CLI wiring (confirmation prompt, the combined end-of-run report) around
 * them.
 *
 * @module
 */

import { type CommandDef, defineCommand } from 'citty';
import { type Verb, type VerbName, commandDefOf, pluginSurface } from '../cli/surface';
import { recordUpdateRun } from '../config/runs';
import { dryRunElevationNote } from '../plugins/elevation';
import {
  MUTATE_VERBS,
  type RowMarker,
  type TrackedStore,
  markersOf,
  mutateFor,
  refKey,
  withMarker,
} from '../plugins/operations';
import { probe, probeOutcomeReason } from '../plugins/probe';
import type {
  ListOptions,
  PackageStatus,
  Plugin,
  PluginContext,
  PluginManifest,
} from '../plugins/types';
import * as log from '../ui/log';
import { confirm, confirmed } from '../ui/prompt';
import {
  type ConstituentOutcome,
  type ConstituentPlan,
  applyComposite,
  planComposite,
} from './composite-mutate';
import {
  type CommandDeps,
  authorizeFor,
  makeCtx,
  openTracked,
  rejectFlagBeforeVerb,
  verbNames,
} from './from-manifest';
import {
  type MutationMode,
  type PluginRun,
  buildMutationReport,
  dryRan,
  printMutationReport,
} from './mutation-report';
import { mutationNotificationText, notifyIfAsked } from './notify';
import { checkOpenApps, offerQuit } from './open-apps';
import { renderList } from './render-list';
import { routeOutput, withSpinner } from './spinner';

/**
 * The composite's self-declaration. Not a plugin — held here rather than in
 * `BUILTIN_PLUGINS` — but the same shape every other manifest has, so the
 * handful of surfaces that render `all` alongside the real backends need no
 * special case of their own.
 */
export const COMPOSITE_MANIFEST: PluginManifest = {
  id: 'all',
  displayName: 'All backends',
  supportedOS: ['darwin'],
  requires: [],
  configKeys: [],
  capabilities: {
    list: true,
    install: true,
    update: true,
    track: false,
    untrack: false,
    outdated: true,
  },
};

/**
 * A `Plugin`-shaped view of {@link COMPOSITE_MANIFEST}, for the read-only
 * surfaces (help, completions, the docs reference, `macup plugins`) whose
 * signatures are typed against `Plugin[]` but only ever read `.manifest`.
 * `check`/`list` are never called on this object in production — the host
 * owns `all`'s list/install/update via {@link buildCompositeCommand} — so
 * they throw rather than pretend to do the constituents' work.
 */
export const COMPOSITE_DECLARATION: Plugin = {
  manifest: COMPOSITE_MANIFEST,
  /** @throws always — this declaration is read-only; see {@link buildCompositeCommand}. */
  async check(): Promise<void> {
    throw new Error(
      "COMPOSITE_DECLARATION is read-only; the host owns `all`'s check (commands/composite.ts)",
    );
  },
  /** @throws always — this declaration is read-only; see {@link listComposite}. */
  async list(): Promise<PackageStatus[]> {
    throw new Error(
      "COMPOSITE_DECLARATION is read-only; the host owns `all`'s list (commands/composite.ts)",
    );
  },
};

/**
 * `plugins` with {@link COMPOSITE_DECLARATION} appended. The one shape the
 * four read-only surfaces (help, completions, the docs reference, `macup
 * plugins`) all want: their real-backend list, plus `all`, in the same
 * append-at-the-end order the composite always rendered in when it lived in
 * `BUILTIN_PLUGINS`.
 */
export function withComposite(plugins: readonly Plugin[]): Plugin[] {
  return [...plugins, COMPOSITE_DECLARATION];
}

/** What the `list` fan-out returns: every constituent's rows, and the ones a moved bundle marks. */
export interface CompositeListing {
  readonly statuses: PackageStatus[];
  /** The rows a moved bundle marks, by `refKey`. Empty when none is marked (ADR 0063). */
  readonly markers: ReadonlyMap<string, RowMarker>;
}

/**
 * The `list` fan-out: ask every constituent, isolating one backend's failure
 * from the rest. It is a host loop rather than a plugin method (ADR 0033).
 * `openStore` is the tracked opener the per-backend `list` reads its markers
 * through, so `all list` marks the rows a moved bundle added or removed
 * (#400). It runs once, after the first probe of a constituent that has
 * applist keys answers, and never without one.
 */
export async function listComposite(
  constituents: readonly Plugin[],
  ctx: PluginContext,
  opts: ListOptions,
  openStore?: () => Promise<TrackedStore>,
): Promise<CompositeListing> {
  const statuses: PackageStatus[] = [];
  const markers = new Map<string, RowMarker>();
  let store: Promise<TrackedStore> | undefined;
  for (const plugin of constituents) {
    const outcome = await probe(plugin, ctx, opts);
    if (outcome.kind === 'ok') {
      statuses.push(...outcome.statuses);
      if (openStore !== undefined && plugin.manifest.configKeys.length > 0) {
        store ??= openStore();
        for (const [key, marker] of markersOf(plugin, await store, outcome.statuses)) {
          markers.set(key, marker);
        }
      }
    } else {
      const message = outcome.kind === 'timeout' ? 'probe timed out' : outcome.message;
      ctx.log.warn(`[${plugin.manifest.id}] skipped: ${message}`);
    }
  }
  return { statuses, markers };
}

// What one constituent of `all install` or `all update` contributes to the
// combined report, or nothing for one that is not a run at all: excluded by
// skip.all, or with no verb to run. A backend that ran gets its after
// snapshot here, through the same probe that planned it (ADR 0052 rule 2),
// so the verdict is its own listing rather than its exit code: the outdated
// listing for update, the full listing for install, the same shape its
// before snapshot has, so a ref present at both ends reads as
// `already-present` rather than dropping out of one of them. A probe that
// fails afterwards is a whole-backend failure with the refs known, not a run
// the report could classify: it must not read as `updated` or `installed` on
// an empty listing. `nothing` is a backend that ran and had no work, so its
// planning listing stands in for both snapshots, and it is not probed a
// second time for a report that has nothing to reconcile. Under a dry run a
// backend that ran is reported dry, with no snapshot at either end and every
// ref it would have attempted `planned` (ADR 0056). An excluded, unavailable
// or failed backend reports as it does in a wet run.
async function compositeRunFor(
  deps: CommandDeps,
  mode: MutationMode,
  plan: ConstituentPlan,
  o: ConstituentOutcome,
  dryRun: boolean,
): Promise<PluginRun | undefined> {
  const pluginId = plan.plugin.manifest.id;
  switch (o.status) {
    case 'excluded':
      return undefined;
    case 'unavailable':
      return { kind: 'unavailable', pluginId, refs: plan.refs, reason: o.message ?? 'unavailable' };
    case 'error':
      return { kind: 'failed', pluginId, refs: plan.refs, reason: o.message ?? 'error' };
    case 'nothing':
      if (!mutateFor(mode, plan.plugin)) return undefined;
      if (dryRun) return dryRan(pluginId, []);
      return { kind: 'ran', pluginId, refs: [], before: plan.before, after: plan.before };
    case 'acted':
      break;
  }
  if (dryRun) return dryRan(pluginId, o.refs, o.failures);
  const after = await withSpinner(
    deps,
    `Verifying ${plan.plugin.manifest.displayName} packages…`,
    () => probe(plan.plugin, makeCtx(deps), MUTATE_VERBS[mode].listOptions),
  );
  const failures = o.failures ? { failures: o.failures } : {};
  if (after.kind !== 'ok') {
    const reason = `verifying after the batch: ${probeOutcomeReason(after)}`;
    return { kind: 'failed', pluginId, refs: o.refs, reason, ...failures };
  }
  return {
    kind: 'ran',
    pluginId,
    refs: o.refs,
    before: plan.before,
    after: after.statuses,
    ...failures,
  };
}

/** The flags the composite reads off `all install` / `all update`. */
interface CompositeFlags {
  readonly dryRun: boolean;
  /** Render the end-of-run report as one JSON document on stdout. */
  readonly json: boolean;
  /** `update` only: hold back a package whose app is open (ADR 0077). On unless `--no-defer`. */
  readonly defer: boolean;
  /** Ask nothing: skip the confirmation, and under `update --no-defer` quit no app. */
  readonly yes: boolean;
  /** `--notify`: send one notification when the run ends (#88). The applist's `notify: true` asks too. */
  readonly notify: boolean;
}

/**
 * `all install` / `all update`: the host fans out over the constituents
 * (ADR 0033), honoring per-plugin skip/pin and the `skip.all` backend
 * exclusion (ADR 0037), attempts every ref of every backend, and isolates
 * each failure (ADR 0052). Planning first (no mutation) lets us prompt with
 * a count and skip the prompt on a no-op. Both verbs end in one combined
 * report, always printed, whose exit code a whole-backend error forces
 * non-zero and an unavailable backend never does (#164, #165). An excluded
 * backend is not a run at all, so it keeps its own info line rather than a
 * report status. An update holds back every constituent's open apps after
 * planning them all, so one `lsappinfo` call serves the run, and under
 * `--no-defer` asks about the quit after the confirmation (ADR 0077).
 */
async function runCompositeMutation(
  constituents: readonly Plugin[],
  deps: CommandDeps,
  mode: MutationMode,
  flags: CompositeFlags,
): Promise<void> {
  const { dryRun } = flags;
  const showJson = flags.json;
  const { deps: runDeps, printHuman } = routeOutput(deps, showJson);
  const verb = MUTATE_VERBS[mode].label;
  const store = await deps.getStore();
  const tracked = deps.trackedView === undefined ? store : await deps.trackedView(store, 'act');
  const planned = await planComposite(mode, constituents, tracked, () => makeCtx(deps), {
    dryRun,
  });
  const open =
    mode === 'update'
      ? await checkOpenApps(
          runDeps,
          makeCtx(deps),
          planned.filter((p) => p.status === 'planned'),
        )
      : [];
  const deferred = flags.defer ? open : [];
  const held = new Set(deferred.map((d) => `${d.pluginId}/${refKey(d.ref)}`));
  const plans = planned.map((p) => ({
    ...p,
    refs: p.refs.filter((r) => !held.has(`${p.plugin.manifest.id}/${refKey(r)}`)),
  }));
  // Only what will run counts toward the prompt: a backend that never runs
  // may still name its refs, for the report.
  const total = plans.reduce((n, p) => n + (p.status === 'planned' ? p.refs.length : 0), 0);

  if (total > 0) {
    if (process.stdout.isTTY && !flags.yes) {
      const ans = await confirm({
        message: `This ${mode}s ${total} package(s) across all backends. Continue?`,
        initialValue: true,
      });
      if (!confirmed(ans)) {
        printHuman(log.warning(`${verb} cancelled.`));
        return;
      }
    }
    if (!flags.defer) {
      await offerQuit(open, {
        ctx: makeCtx(deps),
        printHuman,
        ask: deps.ask,
        yes: flags.yes,
        dryRun,
      });
    }
  }
  // The constituents that will act, and of those the ones whose verb needs
  // root. Pre-authorized once, here at the confirmation step, before the
  // header and any pane: a refusal is a shortfall for those constituents
  // alone, and every other one still runs (ADR 0040).
  const acting = plans
    .filter((p) => p.status === 'planned' && p.refs.length > 0)
    .map((p) => p.plugin);
  const elevation = await authorizeFor(deps, acting, mode, dryRun);
  if (total > 0) {
    printHuman('');
    printHuman(log.header(`${verb} ${COMPOSITE_MANIFEST.displayName}`));
    printHuman('');
  }
  if (mode === 'update') {
    // One record for the whole run, before any backend changes anything.
    const batches = plans
      .filter((p) => p.status === 'planned')
      .map((p) => ({ pluginId: p.plugin.manifest.id, refs: p.refs, before: p.before }));
    await recordUpdateRun(deps.recordRun, batches, dryRun);
  }
  const outcomes = await applyComposite(mode, plans, () => makeCtx(deps), { dryRun, elevation });

  // A dry run that would run commands as root says so once, above the
  // report (ADR 0040). It asks for nothing.
  if (dryRun) {
    const note = dryRunElevationNote(acting, mode);
    if (note) printHuman(log.info(note));
  }

  const planFor = new Map(plans.map((p) => [p.plugin.manifest.id, p]));
  const runs: PluginRun[] = [];
  for (const o of outcomes) {
    if (o.status === 'excluded') printHuman(log.info(`${o.pluginId}: excluded (skip.all)`));
    const plan = planFor.get(o.pluginId);
    const run = plan && (await compositeRunFor(runDeps, mode, plan, o, dryRun));
    if (run) runs.push(run);
  }
  const report = buildMutationReport(mode, runs, { dryRun, deferred });
  printMutationReport(report, showJson);
  await notifyIfAsked(
    makeCtx(deps),
    { flag: flags.notify, getStore: async () => store, dryRun },
    () => mutationNotificationText(report),
  );
}

/**
 * Build the `all` subcommand tree from the constituent plugin list: `list`
 * fans out through {@link listComposite}, `install`/`update` through the
 * host-owned {@link runCompositeMutation}. The verbs and their args are what
 * the surface (`cli/surface.ts`, #148) declares for {@link COMPOSITE_MANIFEST}:
 * list, install, and update, with no subtype args and none of track, untrack,
 * pin, unpin, skip, or unskip, since the manifest declares no `track` and no
 * `configKeys`. This module owns only the `run` bodies, which fan out rather
 * than call one backend.
 * @throws Error when the composite manifest stops admitting one of its three verbs, which would leave `all` without the surface it advertises.
 */
export function buildCompositeCommand(
  constituents: readonly Plugin[],
  deps: CommandDeps,
): CommandDef {
  const { manifest } = COMPOSITE_DECLARATION;
  const surface = pluginSurface(manifest);
  const verbOf = (name: VerbName): Verb => {
    const verb = surface.verbs.find((v) => v.name === name);
    if (!verb) throw new Error(`composite manifest does not admit \`${name}\``);
    return verb;
  };
  // The composite takes no package names, but a flag its verb does not
  // declare is a usage error, as on a plugin's verb (#404).
  const define = (name: VerbName) => {
    const verb = verbOf(name);
    return {
      ...commandDefOf(verb),
      /** @throws ErrUsage on a flag the verb does not declare (see {@link verbNames}). */
      setup: ({ rawArgs }: { rawArgs: string[] }) => {
        verbNames(manifest.id, verb, rawArgs);
      },
    };
  };

  const list = defineCommand({
    ...define('list'),
    async run({ args }) {
      const showJson = Boolean(args.json);
      const onlyOutdated = Boolean(args['only-outdated']);

      // Same query-warning capture as the generic list command
      // (from-manifest.ts): a failed constituent's warning becomes the
      // JSON payload's `error` field instead of an empty list (#51).
      const queryWarnings: string[] = [];
      const listCtx: PluginContext = {
        ...makeCtx(deps),
        log: {
          ...deps.log,
          warn: (m: string) => {
            queryWarnings.push(m);
            deps.log.warn(m);
          },
        },
      };

      const { statuses, markers } = await withSpinner(
        routeOutput(deps, showJson).deps,
        `Fetching ${manifest.displayName} packages…`,
        () => listComposite(constituents, listCtx, { onlyOutdated }, openTracked(deps, 'read')),
      );

      if (showJson) {
        // A row a moved bundle marks gains `marker`, as `list` gives it (ADR 0063).
        const packages = statuses.map((s) => withMarker(s, markers));
        const payload =
          queryWarnings.length > 0 ? { error: queryWarnings.join('; '), packages } : packages;
        console.log(JSON.stringify(payload, null, 2));
      } else {
        log.print(renderList(manifest.displayName, statuses, onlyOutdated, undefined, markers));
      }
    },
  });

  const install = defineCommand({
    ...define('install'),
    async run({ args }) {
      await runCompositeMutation(constituents, deps, 'install', {
        dryRun: Boolean(args['dry-run']),
        json: Boolean(args.json),
        defer: true,
        yes: Boolean(args.yes),
        notify: Boolean(args.notify),
      });
    },
  });

  const update = defineCommand({
    ...define('update'),
    async run({ args }) {
      await runCompositeMutation(constituents, deps, 'update', {
        dryRun: Boolean(args['dry-run']),
        json: Boolean(args.json),
        defer: args.defer !== false,
        yes: Boolean(args.yes),
        notify: Boolean(args.notify),
      });
    },
  });

  return defineCommand({
    meta: { name: manifest.id, description: manifest.displayName },
    /** @throws ErrUsage on a flag before the verb (see {@link rejectFlagBeforeVerb}). */
    setup: ({ rawArgs }) => rejectFlagBeforeVerb(manifest.id, rawArgs),
    subCommands: { list, install, update },
  });
}
