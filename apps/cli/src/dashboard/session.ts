/**
 * The dashboard's verbs and the session's record of them (ADR 0064,
 * Behaviour). Install, update the marked packages, update all, track and
 * untrack each run through the operations module (ADR 0054), so the dashboard
 * selects, applies and writes exactly as the command line does. A verb tells
 * the table which package it is changing, and every line it has to say,
 * subprocess output included, goes to the drawer: {@link DashboardSession.sink}
 * is the `StreamSink` the exec runner feeds while the dashboard is open.
 *
 * An install or update asks the session's one authorization first (ADR
 * 0040), over the backends about to act, and runs a backend that declares
 * the verb in `elevates` under it as `sudo -n`.
 *
 * The session keeps what each verb did. On exit {@link DashboardSession.printReport}
 * prints the mutation report (ADR 0056) for the session to scrollback through
 * `ui/log.ts`, and prints nothing when nothing changed.
 *
 * The search and track overlay searches a backend through the session too,
 * with the same context the verbs run with, and tracks its picks with the
 * track verb.
 *
 * The bundles tab's verbs call the bundle operations (#346, #351): install
 * and back-out plan first through {@link DashboardSession.planBundle}, and the
 * plan's preview shows until Enter runs it; update runs at once. Each asks
 * its one authorization before the first command, as the CLI's bundle verbs
 * do, and each outcome goes to the drawer and the exit report.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { stripVTControlCharacters } from 'node:util';
import { type BackoutPlan, applyBackout, planBackout } from '../bundles/backout';
import {
  type BundleInstallPlan,
  applyBundleInstall,
  placingPlugins,
  planBundleInstall,
} from '../bundles/install';
import { type BundleDeps, pluginsOf } from '../bundles/machine';
import type { PackageRecord } from '../bundles/state';
import { applyBundleUpdate, planBundleUpdate, upgradingPlugins } from '../bundles/update';
import { withElevation } from '../commands/bundle-confirm';
import { bundleReportText, surplusSection, updateTable } from '../commands/bundle-render';
import {
  type MutationMode,
  type PackageOutcome,
  type PackageOutcomeEntry,
  type PluginRun,
  buildMutationReport,
  outcomeWord,
  renderText,
} from '../commands/mutation-report';
import type { ApplistKey } from '../config/schema';
import type { UiSink } from '../exec/streaming';
import type { Elevation } from '../plugins/elevation';
import {
  type ApplistStore,
  type PolicyStore,
  type UserMutateVerb,
  applyRefs,
  planInstall,
  resolveUntrack,
  selectUpdate,
  trackPackages,
  untrackPackages,
} from '../plugins/operations';
import { errorMessage } from '../plugins/probe';
import type {
  ElevatableOperation,
  ExecRunner,
  Logger,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
  SearchResult,
} from '../plugins/types';
import * as log from '../ui/log';
import { StreamSink } from '../ui/stream-sink';
import { type BackendCheck, isProblem, problemText } from './checks';
import {
  type Row,
  type TableStore,
  type TrackedPackage,
  canTrack,
  rowKey,
  trackedPackages,
} from './rows';
import { type Tab, buildTabs } from './tabs';

/** How a drawer line reads. */
export type DrawerTone = 'step' | 'stream' | 'good' | 'warning' | 'bad';

/** One line of the drawer the activity line opens into while a verb runs. */
export interface DrawerLine {
  readonly tone: DrawerTone;
  /** Plain text: no ANSI, because the renderer styles it from {@link tone}. */
  readonly text: string;
}

/** What a key asked the session to do. */
export type VerbRequest =
  | {
      /**
       * Install, update, track or untrack these rows. A row the verb does not
       * apply to is passed over: track takes the untracked rows of a backend
       * that can track, and untrack the tracked rows.
       */
      readonly verb: 'install' | 'update' | 'track' | 'untrack';
      readonly rows: readonly Row[];
    }
  | {
      /** Update everything outdated on these backends that pins and skips allow. */
      readonly verb: 'update-all';
      readonly backends: readonly string[];
      /**
       * Sent from the ALL tab: a backend listed under `skip.all` sits it out,
       * as it does `macup all update` (ADR 0037).
       */
      readonly composite?: boolean;
    }
  | {
      /** Track names under one backend's applist key. */
      readonly verb: 'track';
      readonly backend: string;
      readonly names: readonly string[];
      readonly subtype?: string;
    }
  | BundlePreview
  | {
      /** Update the bundle `ref` reaches: place what is absent, then upgrade (ADR 0063). */
      readonly verb: 'bundle-update';
      readonly ref: string;
    };

/** A bundle verb whose plan shows before it runs: what Enter on the preview runs. */
export type BundlePreview =
  | { readonly verb: 'bundle-install'; readonly plan: BundleInstallPlan }
  | { readonly verb: 'bundle-uninstall'; readonly plan: BackoutPlan };

/** What planning a bundle verb found: the preview to show, or why there is none. */
export type BundlePlanOutcome =
  | { readonly kind: 'ready'; readonly preview: BundlePreview }
  | { readonly kind: 'failed'; readonly reason: string };

/** What a search found: its results, or why it found none. */
export type SearchOutcome =
  | { readonly kind: 'found'; readonly results: readonly SearchResult[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** What a verb left for the dashboard to draw. */
export interface VerbResult {
  /** A fresh check for each backend the verb changed, from the listing that judged it. */
  readonly checks: ReadonlyMap<string, BackendCheck>;
  /** The tabs and the tracked packages again, when the verb wrote the applist. */
  readonly applist?: { readonly tabs: Tab[]; readonly tracked: TrackedPackage[] };
}

/** The applist a session reads and writes. */
export type SessionStore = TableStore & PolicyStore & ApplistStore;

/** What a session runs its verbs with. */
export interface SessionDeps {
  /** The backends, in registry order. */
  readonly plugins: readonly Plugin[];
  /** The runner whose stream sink is {@link DashboardSession.sink}. */
  readonly exec: ExecRunner;
  readonly signal: AbortSignal;
  /** The literal applist, which `track` and `untrack` write. */
  readonly store: SessionStore;
  /**
   * What the table and the plans read: the literal applist with the adopted
   * bundles over it (#81). The literal store when absent.
   */
  readonly tracked?: TableStore & PolicyStore;
  /** Check one backend, as the table does. It is the listing after a verb. */
  readonly check: (plugin: Plugin) => Promise<BackendCheck>;
  /**
   * The verb's one pre-authorization over the backends about to act (ADR
   * 0040), asked before the first command. Resolves undefined when none of
   * them needs root for the verb. The dashboard suspends its renderer around
   * it, so sudo asks on the normal screen.
   */
  readonly authorize: (
    plugins: readonly Plugin[],
    verb: ElevatableOperation,
  ) => Promise<Elevation | undefined>;
  /** What the bundle operations read, but the plugin context, which the session gives them. */
  readonly bundles: Omit<BundleDeps, 'ctx'>;
}

/** One applist write the session made, for the exit report. */
interface ApplistChange {
  readonly verb: 'track' | 'untrack';
  readonly key: ApplistKey;
  readonly names: readonly string[];
}

/** One backend's share of an install or update: the refs its operation applies. */
interface Job {
  readonly plugin: Plugin;
  readonly refs: readonly PackageRef[];
}

/** The rows of one backend and subtype: one applist key, one call to the operation. */
interface Group {
  readonly plugin: Plugin;
  readonly subtype: string | undefined;
  readonly names: string[];
}

/** What each verb is doing while it runs, as the drawer and the activity line say it. */
export const RUNNING: Readonly<Record<VerbRequest['verb'], string>> = {
  install: 'Installing',
  update: 'Updating',
  'update-all': 'Updating',
  track: 'Tracking',
  untrack: 'Untracking',
  'bundle-install': 'Installing',
  'bundle-update': 'Updating',
  'bundle-uninstall': 'Backing out',
};

/** How each package outcome reads in the drawer, in the tone the report gives it. */
const OUTCOME_TONE: Readonly<Record<PackageOutcome, DrawerTone>> = {
  installed: 'good',
  updated: 'good',
  'already-present': 'stream',
  failed: 'bad',
  unavailable: 'bad',
  planned: 'step',
  deferred: 'warning',
  reverted: 'good',
  'not-reverted': 'warning',
  removed: 'good',
  kept: 'stream',
};

/** One applist write, as the drawer and the exit report say it. */
const writeText = ({ verb, key, names }: ApplistChange): string =>
  `${verb === 'track' ? 'Tracked in' : 'Untracked from'} ${key}: ${names.join(', ')}`;

/**
 * The dashboard's verbs for one session, and its record of what they did.
 * One verb runs at a time: the dashboard starts the next only after
 * {@link run} settles.
 */
export class DashboardSession {
  /** The `StreamSink` that feeds subprocess lines into the drawer. */
  readonly sink: UiSink;
  private readonly listeners = new Set<(line: DrawerLine) => void>();
  private readonly runs: Record<MutationMode, PluginRun[]> = { install: [], update: [] };
  private readonly writes: ApplistChange[] = [];
  /** Each bundle verb's report, rendered for the exit report in the colour asked then. */
  private readonly bundleReports: ((color: boolean) => string)[] = [];
  private inFlight: Promise<unknown> = Promise.resolve();
  private readonly ctx: PluginContext;

  constructor(private readonly deps: SessionDeps) {
    this.sink = new StreamSink({
      emitStream: (text) => this.say('stream', text),
      // A notice comes styled for the terminal. The drawer styles its own.
      emitNotice: (text) => this.say('warning', stripVTControlCharacters(text).trim()),
    });
    // A plugin's own warnings go to the drawer too: printed, they would draw
    // over the dashboard.
    const logger: Logger = {
      info: (m) => this.say('stream', m),
      warn: (m) => this.say('warning', m),
      error: (m) => this.say('bad', m),
      debug() {},
    };
    this.ctx = { exec: deps.exec, signal: deps.signal, log: logger };
  }

  /** Hear every drawer line from now on. Returns the function that stops it. */
  listen(listener: (line: DrawerLine) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Run one verb. `checks` is what the table shows now, and an install or
   * update reads its before listing from it. `changing` hears the row key of
   * each package as the verb starts on it. Never rejects: a backend that fails
   * mid-verb is recorded, said in the drawer, and keeps its last check.
   */
  run(
    request: VerbRequest,
    checks: ReadonlyMap<string, BackendCheck>,
    changing: (key: string) => void,
  ): Promise<VerbResult> {
    const work = this.dispatch(request, checks, changing).catch((err: unknown) => {
      this.say('bad', `${RUNNING[request.verb]} stopped. ${errorMessage(err)}`);
      return { checks: new Map() };
    });
    this.inFlight = work;
    return work;
  }

  /**
   * Search one backend's registry, scoped to `subtype` when it has one.
   * Never rejects: a backend that is missing or fails says why instead.
   */
  search(backend: string, query: string, subtype?: string): Promise<SearchOutcome> {
    const plugin = this.plugin(backend);
    const work = (async (): Promise<SearchOutcome> => {
      if (plugin?.search === undefined)
        return { kind: 'failed', reason: `Search is not available for ${backend}` };
      try {
        await plugin.check(this.ctx);
        return {
          kind: 'found',
          results: await plugin.search(this.ctx, query, subtype === undefined ? {} : { subtype }),
        };
      } catch (err) {
        const onPath = (cmd: string) => this.deps.exec.onPath(cmd);
        return { kind: 'failed', reason: problemText(plugin, err, onPath, 'search') };
      }
    })();
    this.inFlight = work;
    return work;
  }

  /**
   * Plan a bundle install or back-out of `ref` for its preview (ADR 0057):
   * resolve, read `state.yaml` and probe each target. Runs nothing that
   * changes the machine. An install of a remote the cache does not hold
   * fetches it into the cache first, as `bundle install` does (ADR 0082
   * decision 5), and the cache keeps it after Escape. Never rejects: a
   * reference that does not resolve, or a back-out of a bundle that is not
   * adopted, says why.
   */
  planBundle(verb: BundlePreview['verb'], ref: string): Promise<BundlePlanOutcome> {
    const deps = this.bundleDeps();
    const work = (async (): Promise<BundlePlanOutcome> => {
      try {
        const preview: BundlePreview =
          verb === 'bundle-install'
            ? { verb, plan: await planBundleInstall(ref, deps) }
            : { verb, plan: await planBackout(ref, deps) };
        return { kind: 'ready', preview };
      } catch (err) {
        return { kind: 'failed', reason: errorMessage(err) };
      }
    })();
    this.inFlight = work;
    return work;
  }

  /** Resolves once the verb or search in flight, if any, has finished. */
  async settled(): Promise<void> {
    await this.inFlight;
  }

  /**
   * Print the session's report to scrollback: the applist writes, then the
   * install and the update report. Prints nothing when no verb acted on a
   * package and the applist was not written.
   */
  printReport(color: boolean, print: (text: string) => void = log.print): void {
    const p = log.paint(color);
    const blocks: string[] = [];
    if (this.writes.length > 0) {
      blocks.push(
        this.writes
          .map((change) => `  ${p.good(log.GLYPHS.success)} ${writeText(change)}`)
          .join('\n'),
      );
    }
    for (const mode of ['install', 'update'] as const) {
      if (this.runs[mode].length === 0) continue;
      const report = buildMutationReport(mode, this.runs[mode]);
      blocks.push(`${log.header(mode, undefined, color)}\n${renderText(report, { color })}`);
    }
    for (const render of this.bundleReports) blocks.push(render(color));
    if (blocks.length > 0) print(blocks.join('\n\n'));
  }

  private say(tone: DrawerTone, text: string): void {
    for (const listener of this.listeners) listener({ tone, text });
  }

  private plugin(id: string): Plugin | undefined {
    return this.deps.plugins.find((p) => p.manifest.id === id);
  }

  // The rows of each backend and subtype, in table order.
  private groups(rows: readonly Row[]): Group[] {
    const out = new Map<string, Group>();
    for (const row of rows) {
      const plugin = this.plugin(row.backend);
      if (plugin === undefined) continue;
      const id = `${row.backend}\0${row.subtype ?? ''}`;
      const group = out.get(id) ?? { plugin, subtype: row.subtype, names: [] };
      group.names.push(row.name);
      out.set(id, group);
    }
    return [...out.values()];
  }

  private async dispatch(
    request: VerbRequest,
    checks: ReadonlyMap<string, BackendCheck>,
    changing: (key: string) => void,
  ): Promise<VerbResult> {
    const store = this.deps.tracked ?? this.deps.store;
    const statuses = (plugin: Plugin): readonly PackageStatus[] => {
      const check = checks.get(plugin.manifest.id);
      return check?.state === 'loaded' ? check.statuses : [];
    };
    const jobs: Job[] = [];

    switch (request.verb) {
      case 'update': {
        const outdated = request.rows.filter((r) => r.state === 'outdated');
        for (const { plugin, names } of this.groups(outdated)) {
          const plan = selectUpdate(plugin, statuses(plugin), store, { names });
          if (plan.unmatched.length > 0) {
            this.say('warning', `Held by a pin or the skip list: ${plan.unmatched.join(', ')}`);
          }
          jobs.push({ plugin, refs: plan.refs });
        }
        return this.apply('update', jobs, statuses, changing);
      }
      case 'update-all': {
        const excluded = request.composite ? store.selectionFor('all').skipped : new Set();
        for (const id of request.backends) {
          const plugin = this.plugin(id);
          if (plugin === undefined || !plugin.manifest.capabilities.update) continue;
          if (excluded.has(id)) {
            this.say('warning', `Excluded by skip.all: ${id}`);
            continue;
          }
          jobs.push({ plugin, refs: selectUpdate(plugin, statuses(plugin), store, {}).refs });
        }
        return this.apply('update', jobs, statuses, changing);
      }
      case 'install': {
        const missing = request.rows.filter((r) => r.tracked && r.state === 'not-installed');
        for (const { plugin, subtype, names } of this.groups(missing)) {
          const plan = await planInstall(plugin, async () => store, { names, subtype });
          jobs.push({ plugin, refs: plan.refs });
        }
        return this.apply('install', jobs, statuses, changing);
      }
      case 'untrack': {
        const groups = this.groups(request.rows.filter((r) => r.tracked));
        // Each write is one group's, so every group resolves first: an
        // ambiguous name in a later group would otherwise stop the selection
        // after an earlier group had saved (#408).
        for (const { plugin, subtype, names } of groups) {
          resolveUntrack(plugin, this.deps.store, names, subtype);
        }
        let wrote = false;
        for (const { plugin, subtype, names } of groups) {
          wrote = (await this.write('untrack', plugin, names, subtype)) || wrote;
        }
        return this.afterWrite(wrote);
      }
      case 'track': {
        if ('rows' in request) {
          const untracked = request.rows.filter((r) => !r.tracked);
          let wrote = false;
          for (const { plugin, subtype, names } of this.groups(untracked)) {
            if (!canTrack(plugin)) continue;
            wrote = (await this.write('track', plugin, names, subtype)) || wrote;
          }
          return this.afterWrite(wrote);
        }
        const plugin = this.plugin(request.backend);
        const wrote =
          plugin !== undefined &&
          (await this.write('track', plugin, request.names, request.subtype));
        return this.afterWrite(wrote);
      }
      case 'bundle-install':
        return this.bundleInstall(request.plan);
      case 'bundle-uninstall':
        return this.bundleBackout(request.plan);
      case 'bundle-update':
        return this.bundleUpdate(request.ref);
    }
  }

  // The bundle operations' deps, with the session's context, so a plugin's
  // lines go to the drawer.
  private bundleDeps(): BundleDeps {
    return { ...this.deps.bundles, ctx: this.ctx };
  }

  // Install a previewed plan's absent packages under the one authorization
  // asked at the confirmation, before any command (ADR 0040).
  private async bundleInstall(plan: BundleInstallPlan): Promise<VerbResult> {
    const deps = this.bundleDeps();
    const elevation = await this.deps.authorize(placingPlugins(plan), 'install');
    const bundle = plan.portable ?? plan.name;
    this.say('step', `${RUNNING['bundle-install']} ${bundle}${log.GLYPHS.ellipsis}`);
    const { report, surplus } = await applyBundleInstall(plan, deps, withElevation(elevation));
    this.sayEntries(report.packages);
    this.saySurplus(bundle, surplus);
    this.keepBundleReport(`bundle install ${bundle}`, (color) =>
      [
        bundleReportText(report, pluginsOf(deps), color),
        ...surplusSection(bundle, surplus, pluginsOf(deps), color),
      ].join('\n'),
    );
    return this.checkAgain(plan.targets.map((t) => t.plugin));
  }

  // Back a previewed plan out. A plugin that needs root to remove, such as
  // the App Store's, is authorized before any command (ADR 0040).
  private async bundleBackout(plan: BackoutPlan): Promise<VerbResult> {
    const deps = this.bundleDeps();
    const elevation = await this.deps.authorize(plan.elevating, 'uninstall');
    this.say('step', `${RUNNING['bundle-uninstall']} ${plan.bundle}${log.GLYPHS.ellipsis}`);
    const report = await applyBackout(plan, deps, withElevation(elevation));
    this.sayEntries(report.packages);
    this.keepBundleReport(`bundle uninstall ${plan.bundle}`, (color) =>
      bundleReportText(report, pluginsOf(deps), color),
    );
    return this.checkAgain(plan.targets.flatMap((t) => (t.plugin === undefined ? [] : [t.plugin])));
  }

  // Plan and run a bundle update. Root is asked for the place phase's
  // install, else the upgrade's, as `bundle update` asks (ADR 0040).
  private async bundleUpdate(ref: string): Promise<VerbResult> {
    const deps = this.bundleDeps();
    const plan = await planBundleUpdate(ref, deps);
    const elevation =
      (await this.deps.authorize(placingPlugins(plan.place), 'install')) ??
      (await this.deps.authorize(upgradingPlugins(plan), 'update'));
    const bundle = plan.place.portable ?? plan.place.name;
    this.say('step', `${RUNNING['bundle-update']} ${bundle}${log.GLYPHS.ellipsis}`);
    const result = await applyBundleUpdate(plan, deps, withElevation(elevation));
    this.sayEntries([...result.place.packages, ...result.upgrade.packages]);
    const surplus = result.surplus.map((s) => s.record);
    this.saySurplus(bundle, surplus);
    this.keepBundleReport(`bundle update ${bundle}`, (color) =>
      [
        updateTable(result, pluginsOf(deps), color),
        ...surplusSection(bundle, surplus, pluginsOf(deps), color),
      ].join('\n'),
    );
    return this.checkAgain(plan.place.targets.map((t) => t.plugin));
  }

  // What macup installed for the bundle that it no longer lists (ADR 0063).
  // The dashboard leaves it installed: `macup bundle update --prune` removes it.
  private saySurplus(bundle: string, surplus: readonly PackageRecord[]): void {
    if (surplus.length === 0) return;
    this.say('warning', `No longer in ${bundle}: ${surplus.map((r) => r.name).join(', ')}`);
  }

  private keepBundleReport(title: string, render: (color: boolean) => string): void {
    this.bundleReports.push((color) => `${log.header(title, undefined, color)}\n${render(color)}`);
  }

  // Check again each backend a bundle verb touched that the dashboard shows,
  // so its tab and the bundle's counts show the machine as it is now.
  private async checkAgain(touched: readonly Plugin[]): Promise<VerbResult> {
    const fresh = new Map<string, BackendCheck>();
    for (const { manifest } of touched) {
      const plugin = this.plugin(manifest.id);
      if (plugin !== undefined && !fresh.has(manifest.id)) {
        fresh.set(manifest.id, await this.deps.check(plugin));
      }
    }
    return { checks: fresh };
  }

  // Install or update each backend's refs in turn, under the one
  // authorization asked for the backends that act, before the first command
  // (ADR 0040).
  private async apply(
    verb: UserMutateVerb,
    jobs: readonly Job[],
    statuses: (plugin: Plugin) => readonly PackageStatus[],
    changing: (key: string) => void,
  ): Promise<VerbResult> {
    const acting = jobs.filter((job) => job.refs.length > 0);
    const fresh = new Map<string, BackendCheck>();
    if (acting.length > 0) {
      const elevation = await this.deps.authorize(
        acting.map((job) => job.plugin),
        verb,
      );
      for (const { plugin, refs } of acting) {
        const after = await this.mutate(verb, plugin, refs, statuses(plugin), changing, elevation);
        if (after !== undefined) fresh.set(plugin.manifest.id, after);
      }
    }
    if (fresh.size === 0) this.say('warning', 'Nothing to do');
    return { checks: fresh };
  }

  // An applist verb changes nothing on the machine, so no backend is checked
  // again. When it wrote, the tabs and the tracked rows are read again.
  private afterWrite(wrote: boolean): VerbResult {
    if (!wrote) return { checks: new Map() };
    const { plugins } = this.deps;
    const store = this.deps.tracked ?? this.deps.store;
    return {
      checks: new Map(),
      applist: { tabs: buildTabs(plugins, store), tracked: trackedPackages(plugins, store) },
    };
  }

  // One backend's verb over `refs`: every ref attempted (ADR 0052), then the
  // backend checked again for the listing that judges it. The health check
  // does not run, as in the `all` fan-out the update-all key stands for. The
  // check after is the one the table shows next, or undefined when the verb
  // failed before there was one.
  private async mutate(
    verb: UserMutateVerb,
    plugin: Plugin,
    refs: readonly PackageRef[],
    before: readonly PackageStatus[],
    changing: (key: string) => void,
    elevation: Elevation | undefined,
  ): Promise<BackendCheck | undefined> {
    const id = plugin.manifest.id;
    let failures: Awaited<ReturnType<typeof applyRefs>>['failures'] = [];
    try {
      ({ failures } = await applyRefs(plugin, this.ctx, verb, refs, {
        healthCheck: false,
        elevation,
        onAttempt: async (ref, index, total, attempt) => {
          changing(rowKey(id, ref.kind, ref.name));
          this.say('step', `${index}/${total} ${RUNNING[verb]} ${ref.name}${log.GLYPHS.ellipsis}`);
          await attempt();
        },
      }));
    } catch (err) {
      this.record(verb, { kind: 'failed', pluginId: id, refs, reason: errorMessage(err) });
      return undefined;
    }
    const after = await this.deps.check(plugin);
    const failed = failures.length > 0 ? { failures } : {};
    this.record(
      verb,
      after.state === 'loaded'
        ? { kind: 'ran', pluginId: id, refs, before, after: after.statuses, ...failed }
        : { kind: 'failed', pluginId: id, refs, reason: reasonOf(after), ...failed },
    );
    return after;
  }

  // Keep the run for the exit report, and say each package's outcome in the
  // drawer in its display words, the backend's message on the line below.
  private record(mode: MutationMode, run: PluginRun): void {
    this.runs[mode].push(run);
    this.sayEntries(buildMutationReport(mode, [run]).packages);
  }

  // Each package's outcome in its display words, and the first line of its
  // detail below it: a backend's message, or why a back-out kept it.
  private sayEntries(entries: readonly PackageOutcomeEntry[]): void {
    for (const entry of entries) {
      this.say(
        OUTCOME_TONE[entry.outcome],
        `${log.capital(outcomeWord(entry.outcome))}: ${entry.ref.name}`,
      );
      const detail = entry.detail?.split('\n')[0];
      if (detail !== undefined && detail !== '') this.say('stream', detail);
    }
  }

  // One applist write, recorded when it changed the applist. True when it did.
  private async write(
    verb: 'track' | 'untrack',
    plugin: Plugin,
    names: readonly string[],
    subtype: string | undefined,
  ): Promise<boolean> {
    const { store } = this.deps;
    const result =
      verb === 'track'
        ? await trackPackages(plugin, store, names, subtype)
        : await untrackPackages(plugin, store, names, subtype);
    if (!result.saved) {
      this.say('bad', `Could not save the applist: ${errorMessage(result.error)}`);
      return false;
    }
    const { key } = result.change;
    const done = 'added' in result.change ? result.change.added : result.change.removed;
    if (!result.changed || done.length === 0) return false;
    const change: ApplistChange = { verb, key, names: done };
    this.writes.push(change);
    this.say('good', writeText(change));
    return true;
  }
}

// The exit report prints after the dashboard closes and says "failed" on its
// own, so it takes the backend's message, not the dashboard's line.
function reasonOf(check: BackendCheck): string {
  return isProblem(check)
    ? (check.detail ?? check.reason)
    : 'The check after the verb did not finish';
}
