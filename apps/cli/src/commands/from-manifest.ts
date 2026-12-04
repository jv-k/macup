/**
 * The factory that turns a plugin manifest into its citty command tree, and
 * the three backend verbs it registers (`runList`, `runInstall`, `runUpdate`)
 * as functions of a plugin and a scope.
 *
 * This is why adding a backend needs no edit to dispatch, help, or completions
 * (`CLAUDE.md`): only the verbs a manifest advertises are registered, with the
 * flags each accepts, so the manifest is the input and the CLI surface is the
 * output.
 *
 * The verbs are exported because the command tree is one of their two
 * consumers (ADR 0054). Each calls the operation and renders what comes back;
 * `install` and `update` start the Install run / Update run
 * (`plugins/run.ts`, ADR 0087) and print, prompt and report around it. The
 * citty `run()` bodies parse the flags into a scope and call one (#144).
 *
 * @module
 */

import { type CommandDef, defineCommand } from 'citty';
import type { TrackedOpener, TrackedUse } from '../bundles/tracked-store';
import { type Verb, type VerbName, commandDefOf, pluginSurface } from '../cli/surface';
import type { RecordRun } from '../config/runs';
import type { ConfigStore } from '../config/store';
import { ErrUsage } from '../errors';
import { authorizeRun, dryRunElevationNote } from '../plugins/elevation';
import {
  type ApplistWriteResult,
  MUTATE_VERBS,
  type PolicyStore,
  listPackages,
  pinPackage,
  skipPackages,
  trackPackages,
  unpinPackage,
  unskipPackages,
  untrackPackages,
  withMarker,
} from '../plugins/operations';
import { errorMessage } from '../plugins/probe';
import {
  type Authorize,
  type BackendPlan,
  type PlanEnv,
  type RunAdapters,
  type RunPlan,
  type RunProgress,
  type Withheld,
  applyRun,
  planInstallRun,
  planUpdateRun,
} from '../plugins/run';
import { flagForSubtype } from '../plugins/subtype-table';
import type {
  ExecRunner,
  Logger,
  PackageStatus,
  Plugin,
  PluginContext,
  PluginManifest,
} from '../plugins/types';
import * as log from '../ui/log';
import {
  type MutationMode,
  type MutationReport,
  buildMutationReport,
  printMutationReport,
} from './mutation-report';
import { mutationNotificationText, notifyIfAsked } from './notify';
import { type Asker, offerQuit } from './open-apps';
import { renderList } from './render-list';
import { type SpinnerDeps, withSpinner, withUserActionSpinner } from './spinner';
import { resolveSubtypeOrExit } from './subtype';

/** What the generated per-plugin commands need. @see {@link commandsFromManifest} */
export interface CommandDeps extends SpinnerDeps {
  readonly exec: ExecRunner;
  readonly log: Logger;
  readonly getStore: () => Promise<ConfigStore>;
  /**
   * Lays the adopted bundles over the literal store for the read and plan
   * paths (#81). Absent, those paths read the literal store: a test's deps
   * block, unless it asks.
   */
  readonly trackedView?: TrackedOpener;
  /** Process-wide cancellation signal — aborted on SIGINT by the caller. */
  readonly signal: AbortSignal;
  /** The terminal `update --no-defer` asks before it quits an app; the real one when absent. */
  readonly ask?: Asker;
  /**
   * Where an update hands what it is about to change, for `undo --run` (ADR
   * 0074). Absent, nothing is recorded: a test's deps block, unless it asks.
   */
  readonly recordRun?: RecordRun;
  /**
   * The shared plugin context built once at bootstrap (`CliDeps.pluginContext`,
   * #136). Optional so a test can hand this factory a hand-rolled
   * `CommandDeps` with no outer bootstrap in the loop — {@link makeCtx} falls
   * back to assembling the triple from the fields above when it's absent.
   */
  readonly pluginContext?: PluginContext;
  /**
   * A person is at a terminal to answer a password prompt. Decides how the
   * host pre-authorizes an elevated operation (ADR 0040): `sudo -v` when
   * true, the never-prompting `sudo -n -v` when false. Read from
   * `process.stdin.isTTY` when unset; a test sets it.
   */
  readonly interactive?: boolean;
}

/**
 * The run's one pre-authorization (`authorizeRun`, ADR 0040), with the
 * runner, terminal and signal read off `deps`: the authorize adapter every
 * run the command line starts hands to `applyRun`, which calls it at most
 * once, after the caller's prompts and before the first spinner, and never on
 * a dry run.
 */
export function authorizeFor(deps: CommandDeps): Authorize {
  const exec = deps.pluginContext?.exec ?? deps.exec;
  const interactive = deps.interactive ?? process.stdin.isTTY === true;
  return (plugins, verb) =>
    authorizeRun(plugins, verb, exec, { dryRun: false, interactive, signal: deps.signal });
}

/**
 * The store a read or plan path opens: the literal store with the adopted
 * bundles over it, when the host built the view. The applist verbs open
 * `getStore` instead, so they never see a bundle's package as a literal
 * entry.
 */
export function openTracked(deps: CommandDeps, use: TrackedUse): () => Promise<PolicyStore> {
  return async () => {
    const literal = await deps.getStore();
    return deps.trackedView === undefined ? literal : deps.trackedView(literal, use);
  };
}

/** Exported for the unit test proving the shared-vs-fallback behaviour (#136). */
export function makeCtx(deps: CommandDeps): PluginContext {
  return deps.pluginContext ?? { exec: deps.exec, log: deps.log, signal: deps.signal };
}

/**
 * Render what an applist verb (track, untrack, pin, unpin, skip, unskip)
 * returned (#143): the failed save as a friendly stderr line plus exit 1
 * rather than an unhandled stack trace, since the in-memory doc is already
 * mutated and the run must not read as a success; otherwise the caller's
 * report, then the backup path. The operation itself never prints (ADR 0054).
 */
function reportWrite<T>(
  result: ApplistWriteResult<T>,
  operation: string,
  report: (change: T) => void,
): void {
  if (!result.saved) {
    log.printErr(`error: failed to save ${operation} changes (${errorMessage(result.error)})`);
    process.exitCode = 1;
    return;
  }
  report(result.change);
  if (result.backupPath) log.print(log.trace(`Backup: ${result.backupPath}`));
}

/**
 * The adapters every run the command line starts hands to `applyRun`: the
 * runner's one pre-authorization (`authorizeRun`, ADR 0040), at a terminal
 * when a person is there to type a password, and the Run record sink.
 */
export function runAdapters(deps: CommandDeps, progress: RunProgress): RunAdapters {
  return {
    ctx: () => makeCtx(deps),
    authorize: authorizeFor(deps),
    ...(deps.recordRun ? { recordRun: deps.recordRun } : {}),
    progress,
  };
}

/**
 * What a run the command line starts plans with: the tracked store, and a
 * spinner around each backend's planning probe when `checking` names one,
 * and around the open-app lookup.
 */
export function planEnv(deps: CommandDeps, checking?: string): PlanEnv {
  return {
    ctx: () => makeCtx(deps),
    openStore: openTracked(deps, 'act'),
    ...(checking ? { onProbe: (_plugin, probe) => withSpinner(deps, checking, probe) } : {}),
    onFindOpenApps: (find) => withSpinner(deps, 'Checking for open apps…', find),
  };
}

/**
 * Print a backend's withheld buckets (ADR 0034), each on its own line, with
 * `prefix` ahead of each where the run spans several backends. Unenforceable
 * pins still upgrade (ADR 0023 stays permissive), but the run says so first
 * instead of applying them silently.
 */
export function printWithheld(withheld: Withheld, prefix = ''): void {
  const pinned = (rows: readonly PackageStatus[]) =>
    rows.map((s) => `${s.ref.name}@${s.pinnedAt}`).join(', ');
  if (withheld.pinnedBlocked.length > 0) {
    log.print(`${prefix}Pinned (skipping): ${pinned(withheld.pinnedBlocked)}`);
  }
  if (withheld.pinUnenforceable.length > 0) {
    log.print(
      `${prefix}Pin not enforceable (upgrading anyway): ${pinned(withheld.pinUnenforceable)}`,
    );
  }
  if (withheld.skipped.length > 0) {
    log.print(`${prefix}Skipped: ${withheld.skipped.map((s) => s.ref.name).join(', ')}`);
  }
}

/**
 * The one backend of a `macup <plugin>` run. An unavailable backend still
 * aborts the run before any ref is attempted (ADR 0052 rule 5), with the
 * error its probe threw.
 * @throws the probe's `ErrPluginUnavailable` when the backend is unavailable.
 */
function soleBackend(plan: RunPlan): BackendPlan | undefined {
  const [backend] = plan.backends;
  if (backend?.status === 'unavailable') throw backend.error;
  return backend;
}

/**
 * The apply → report tail `install` and `update` share (#188): the run with
 * its header, counter lines, health check and the listing after the batch,
 * then the render. A dry run reports every ref `planned` and says which
 * commands would run as root (ADR 0056, ADR 0040). A planning listing or a
 * listing after the batch that cannot be taken is a failed backend in the
 * printed report, text or `--json`, with exit 1 (ADR 0052 rules 4 and 7).
 * With nothing run, text mode prints no report unless a package was held back
 * or the backend failed; `--json` still owes its caller a document.
 * @returns the report, printed or not, so the caller can notify from it (#88).
 * @throws a ref's own `install()`/`update()` failure once the run is cancelled.
 */
async function finishRun(
  deps: CommandDeps,
  plugin: Plugin,
  plan: RunPlan,
): Promise<MutationReport> {
  const { manifest } = plugin;
  const { label } = MUTATE_VERBS[plan.verb];
  const result = await applyRun(
    plan,
    runAdapters(deps, {
      begin: () => {
        log.print('');
        log.print(log.header(`${label} ${manifest.displayName}`, plan.count));
        log.print('');
      },
      onAttempt: (_plugin, ref, index, total, attempt) =>
        withUserActionSpinner(deps, log.counter(index, total, label, ref.name), attempt),
      onHealthCheck: (_plugin, check) =>
        withSpinner(deps, `Checking ${manifest.id} health…`, check),
      onListAfter: (_plugin, list) =>
        withSpinner(deps, `Verifying ${manifest.displayName} packages…`, list),
    }),
  );
  printElevationNote(result.wouldElevate, plan.verb);
  const report = buildMutationReport(plan.verb, result.runs, {
    dryRun: plan.policy.dryRun,
    deferred: result.deferred,
  });
  const failed = result.runs.some((r) => r.kind === 'failed');
  if (plan.count > 0 || failed || result.deferred.length > 0 || log.isJsonOutput()) {
    printMutationReport(report);
  }
  return report;
}

/**
 * The line a dry run prints above its report when any backend would have run
 * as root, since a dry run asks for no password (ADR 0040).
 */
export function printElevationNote(wouldElevate: readonly Plugin[], verb: MutationMode): void {
  const note = dryRunElevationNote(wouldElevate, verb);
  if (note) log.print(log.info(note));
}

/**
 * Send the run's notification when asked (#88). `--notify` asks for any run.
 * The applist's `notify: true` asks only for a run that names no packages,
 * so a one-package install never opens an applist it has no other reason to
 * read.
 */
async function notifyAfterRun(
  deps: CommandDeps,
  report: MutationReport,
  run: { readonly notify?: boolean; readonly names: readonly string[]; readonly dryRun: boolean },
): Promise<void> {
  await notifyIfAsked(
    makeCtx(deps),
    {
      flag: run.notify ?? false,
      ...(run.names.length === 0 ? { getStore: deps.getStore } : {}),
      dryRun: run.dryRun,
    },
    () => mutationNotificationText(report),
  );
}

/**
 * The names a verb read ({@link verbNames}), or prints usage + sets exit 1 and
 * returns null when there are none.
 * @throws ErrUsage on a flag the verb does not declare.
 */
function requireNames(
  pluginId: string,
  verb: Verb,
  rawArgs: readonly string[],
  usage: string,
): string[] | null {
  const names = verbNames(pluginId, verb, rawArgs);
  if (names.length === 0) {
    log.printErr(`Usage: macup ${pluginId} ${usage} <name...>`);
    process.exitCode = 1;
    return null;
  }
  return names;
}

/**
 * The package names on a verb's command line, read against the flags the verb
 * declares (#395). A declared flag that takes a value keeps it, so
 * `--subtype casks` names no package called `casks`, and `--` ends the flags.
 * A flag the verb does not declare is a usage error: dropping it would leave
 * its value behind as a name, and `install --token SEKRET` would install the
 * secret.
 * @throws ErrUsage on a flag the verb does not declare, or a dash-led name after `--`.
 */
export function verbNames(pluginId: string, verb: Verb, rawArgs: readonly string[]): string[] {
  const takesValue = new Set<string>();
  const known = new Set<string>();
  for (const [name, def] of Object.entries(verb.args)) {
    if (def.type === 'positional') continue;
    known.add(`--${name}`);
    // citty reads `--no-<name>` as false for any boolean, as `--no-defer` is.
    if (def.type === 'boolean') known.add(`--no-${name}`);
    else takesValue.add(`--${name}`);
  }
  const names: string[] = [];
  for (let i = 0; i < rawArgs.length; i++) {
    const tok = rawArgs[i] as string;
    if (tok === '--') {
      // The end of the flags, but not a way past the check: every name goes
      // to the backend's argv, where a dash-led one is read as its flag.
      const rest = rawArgs.slice(i + 1);
      const dashed = rest.find((a) => a.startsWith('-'));
      if (dashed !== undefined) {
        throw new ErrUsage(`${dashed} is not a package name: a name cannot start with a dash`);
      }
      names.push(...rest);
      break;
    }
    if (!tok.startsWith('-')) {
      names.push(tok);
      continue;
    }
    const flag = tok.split('=')[0] as string;
    if (!known.has(flag)) {
      throw new ErrUsage(`unknown option ${flag} for \`macup ${pluginId} ${verb.name}\``);
    }
    if (takesValue.has(flag) && !tok.includes('=')) i++;
  }
  return names;
}

/**
 * The check a command whose children are verbs (a plugin, or `all`) runs before
 * citty picks the verb: a flag typed between the command and its verb is a
 * usage error (#405). citty hands the verb only the tokens after it, so
 * {@link verbNames} never sees a flag there, and even a flag the verb declares
 * would be dropped without a word.
 * @throws ErrUsage on a dash-led token before the verb.
 */
export function rejectFlagBeforeVerb(command: string, rawArgs: readonly string[]): void {
  const first = rawArgs[0];
  if (first?.startsWith('-')) {
    throw new ErrUsage(
      `${first.split('=')[0]} goes after the verb: \`macup ${command}\` takes no option of its own`,
    );
  }
}

// Render the CLI flag a user would type to scope a command to `subtype`, read
// from the manifest's subtype table. Empty when the subtype is unset or
// declares no shortcut; trailing space lets callers compose directly into a
// command string without conditional whitespace.
function subtypeCliFlag(manifest: PluginManifest, subtype: string | undefined): string {
  if (subtype === undefined) return '';
  const flag = flagForSubtype(manifest, subtype);
  return flag ? `--${flag} ` : '';
}

// The three backend verbs below are the consumers ADR 0054 names: each calls
// the operation and renders what comes back. The citty tree hands them its
// parsed flags (#144). Every field is optional because a caller may set none
// of the flags.

/** How one `list` runs: the verb's flags, resolved. */
export interface ListRun {
  /** One subtype's scope; every subtype when unset (`list` shows all by default). */
  readonly subtype?: string;
  readonly onlyOutdated?: boolean;
  /** Everything installed, with no tracked scoping (`--all`). */
  readonly showAll?: boolean;
}

/**
 * `macup <plugin> list` for this scope: the operation (#141), then the render.
 * @throws whatever `check()`, `list()` or the store raised. ConfigStore.load()
 * handles "no file" by starting with an empty doc, so anything the store
 * throws here is a real error (invalid YAML, permission denied) and
 * propagates rather than silently dropping the user into "show all" mode.
 */
export async function runList(plugin: Plugin, deps: CommandDeps, run: ListRun): Promise<void> {
  const { manifest } = plugin;
  const { subtype, onlyOutdated = false, showAll = false } = run;

  // Tracked scoping, the fell-back verdict, the plugin's warnings, and
  // `--all`'s tracked names all come back as data from the operation
  // (#141, #5).
  const result = await withSpinner(deps, `Fetching ${manifest.displayName} packages…`, () =>
    listPackages(plugin, makeCtx(deps), openTracked(deps, 'read'), {
      subtype,
      onlyOutdated,
      showAll,
    }),
  );

  if (result.fellBackToAll) {
    // Advice for a human, not part of the payload.
    log.print(
      log.warning(
        `No tracked packages. Showing all installed. Track with: macup ${manifest.id} track <name...>`,
      ),
    );
  }

  if (log.isJsonOutput()) {
    // On a query failure, emit an object with an `error` field instead
    // of a bare array, so a consumer can tell "errored" from "empty"
    // (#51). The success path keeps the documented PackageStatus[] shape,
    // under `--all` each entry gains `tracked` (#5), and a row a moved
    // bundle marks gains `marker` (ADR 0063).
    const { tracked, markers } = result;
    const packages = result.statuses.map((s) => ({
      ...withMarker(s, markers),
      ...(tracked ? { tracked: tracked.has(s.ref.name) } : {}),
    }));
    const payload =
      result.warnings.length > 0 ? { error: result.warnings.join('; '), packages } : packages;
    log.printDocument(payload);
  } else {
    log.print(
      renderList(
        manifest.displayName,
        result.statuses,
        onlyOutdated,
        result.tracked,
        result.markers,
      ),
    );
  }
}

/** The flags and positionals one `install` takes, resolved. */
export interface InstallFlags {
  /** The subtype whose applist key the tracked refs come from; the first declared when unset. */
  readonly subtype?: string;
  /** Explicit names; the tracked set under the subtype's key when empty. */
  readonly names?: readonly string[];
  readonly dryRun?: boolean;
  /** `--notify`: send one notification when the run ends (#88). The applist's `notify: true` asks too. */
  readonly notify?: boolean;
}

/**
 * `macup <plugin> install` for this scope: the Install run's plan (ADR 0087),
 * with the listing before taken now, ahead of any password prompt, then the
 * run and its report.
 * @throws the backend's `ErrPluginUnavailable` before any ref is attempted
 * (ADR 0052 rule 5), and whatever the store raised. A ref's own `install()`
 * failure, or a listing that cannot be taken, is reported rather than thrown,
 * dry run or not, unless the run was cancelled (`deps.signal`): Ctrl-C ends
 * the run.
 */
export async function runInstall(
  plugin: Plugin,
  deps: CommandDeps,
  flags: InstallFlags,
): Promise<void> {
  const { manifest } = plugin;
  const { subtype, names = [], dryRun = false } = flags;
  // The explicit names, or the tracked set under the subtype's key; a
  // plugin with no applist (system, xcode) installs explicit names only,
  // so an argless invocation has nothing to do and no key to point at.
  const plan = await planInstallRun(
    [plugin],
    { subtype, names },
    { dryRun },
    planEnv(deps, `Checking ${manifest.displayName} packages…`),
  );
  const emptyKey = soleBackend(plan)?.emptyKey;
  if (emptyKey !== undefined) {
    log.print(log.info(`No packages tracked in ${emptyKey}.`));
    log.print(log.trace(`macup ${manifest.id} track ${subtypeCliFlag(manifest, subtype)}<name>`));
  }
  const report = await finishRun(deps, plugin, plan);
  await notifyAfterRun(deps, report, { notify: flags.notify, names, dryRun });
}

/** The flags and positionals one `update` takes, resolved. */
export interface UpdateFlags {
  /** The subtype the listing and the tracked read are bound to; the first declared when unset. */
  readonly subtype?: string;
  /** Explicit names: only these, and tracked scoping does not apply. */
  readonly names?: readonly string[];
  /** Everything outdated, with no tracked scoping (`--all`). */
  readonly showAll?: boolean;
  readonly dryRun?: boolean;
  /** Hold back a package whose app is open (ADR 0077). On unless `--no-defer`. */
  readonly defer?: boolean;
  /** `--yes`: ask nothing, so `--no-defer` quits no app. */
  readonly yes?: boolean;
  /** `--notify`: send one notification when the run ends (#88). The applist's `notify: true` asks too. */
  readonly notify?: boolean;
}

/**
 * `macup <plugin> update` for this scope: the Update run's plan (ADR 0087)
 * with its withheld buckets said first, then under `--no-defer` the quit
 * offer for the open apps (ADR 0077), then the run and its report.
 * @throws the backend's `ErrPluginUnavailable` before any ref is attempted
 * (ADR 0052 rule 5), and whatever the store raised: invalid YAML or a denied
 * read propagates, so the user finds out their pins are not honored rather
 * than silently upgrading across them. A ref's own `update()` failure, or a
 * listing that cannot be taken, is reported rather than thrown, dry run or
 * not, unless the run was cancelled (`deps.signal`): Ctrl-C ends the run.
 */
export async function runUpdate(
  plugin: Plugin,
  deps: CommandDeps,
  flags: UpdateFlags,
): Promise<void> {
  const { manifest } = plugin;
  const { subtype, names = [], showAll = false, dryRun = false } = flags;
  const { defer = true, yes = false } = flags;
  const plan = await planUpdateRun(
    [plugin],
    { subtype, names, showAll },
    { dryRun, defer },
    planEnv(deps, `Checking ${manifest.displayName} for outdated packages…`),
  );
  const backend = soleBackend(plan);
  if (backend?.status === 'planned') printWithheld(backend.withheld);
  if (!defer) {
    await offerQuit(plan.open, { ctx: makeCtx(deps), ask: deps.ask, yes, dryRun });
  }
  // Nothing outdated in scope, as against everything held back for an open app.
  if (backend?.status === 'planned' && plan.count === 0 && plan.deferred.length === 0) {
    if (names.length > 0) {
      log.print(
        log.info(
          `No matching outdated packages for: ${backend.unmatched.join(', ')}. (Use \`${manifest.id} list --only-outdated\` to see what's outdated.)`,
        ),
      );
    } else {
      log.print(log.success(`All ${manifest.displayName} packages are up-to-date!`));
    }
  }
  const report = await finishRun(deps, plugin, plan);
  await notifyAfterRun(deps, report, { notify: flags.notify, names, dryRun });
}

/**
 * Build a plugin's whole command tree from its manifest: only the verbs it
 * advertises, with the flags each accepts.
 *
 * This single factory is why adding a backend needs no edit to dispatch, help,
 * or completions (`CLAUDE.md`) — the manifest is the input and the CLI surface
 * is the output. Which verbs exist and what args each takes come from the
 * surface (`cli/surface.ts`, #148); this file owns only the `run` bodies.
 */
export function commandsFromManifest(plugin: Plugin, deps: CommandDeps): CommandDef {
  const { manifest } = plugin;
  const surface = pluginSurface(manifest);
  const verb = (name: VerbName): Verb | undefined => surface.verbs.find((v) => v.name === name);

  // Citty's CommandDef is generic over its args; each defineCommand call
  // returns a narrower type. We collect them into an untyped bag and let
  // citty's runtime dispatch figure it out.
  // biome-ignore lint/suspicious/noExplicitAny: citty generics don't compose via Record
  const subCommands: Record<string, any> = {};

  const list = verb('list');
  if (list) {
    subCommands.list = defineCommand({
      ...commandDefOf(list),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}). */
      async run({ args, rawArgs }) {
        // `list` takes no names, but an unknown flag is still an error.
        verbNames(manifest.id, list, rawArgs);
        const resolved = resolveSubtypeOrExit(plugin, args);
        if (!resolved.ok) return;
        // For `list`, "no subtype flag" means "show every subtype" — so we
        // override the resolveSubtypeOrExit default (first subtype) with
        // undefined when neither --subtype nor a shortcut flag was set.
        // install/track/untrack keep the default-to-first behavior because
        // they need a concrete subtype to act on.
        const userSpecifiedSubtype =
          (typeof args.subtype === 'string' && args.subtype !== '') ||
          Boolean(args.cask) ||
          Boolean(args.formula);
        const subtype = userSpecifiedSubtype ? resolved.subtype : undefined;
        await runList(plugin, deps, {
          subtype,
          onlyOutdated: Boolean(args['only-outdated']),
          showAll: Boolean(args.all),
        });
      },
    });
  }

  const install = verb('install');
  if (install) {
    subCommands.install = defineCommand({
      ...commandDefOf(install),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}); otherwise see {@link runInstall}. */
      async run({ args, rawArgs }) {
        const names = verbNames(manifest.id, install, rawArgs);
        const resolved = resolveSubtypeOrExit(plugin, args);
        if (!resolved.ok) return;
        await runInstall(plugin, deps, {
          subtype: resolved.subtype,
          names,
          dryRun: Boolean(args['dry-run']),
          notify: Boolean(args.notify),
        });
      },
    });
  }

  const update = verb('update');
  if (update) {
    subCommands.update = defineCommand({
      ...commandDefOf(update),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}); otherwise see {@link runUpdate}. */
      async run({ args, rawArgs }) {
        const names = verbNames(manifest.id, update, rawArgs);
        const resolved = resolveSubtypeOrExit(plugin, args);
        if (!resolved.ok) return;
        await runUpdate(plugin, deps, {
          subtype: resolved.subtype,
          names,
          showAll: Boolean(args.all),
          dryRun: Boolean(args['dry-run']),
          defer: args.defer !== false,
          yes: Boolean(args.yes),
          notify: Boolean(args.notify),
        });
      },
    });
  }

  const track = verb('track');
  if (track) {
    // The deprecated `add` alias dispatches here via argv rewriting in
    // cli/argv.ts (ADR 0031): it prints a one-line stderr notice and is
    // deliberately not registered as a subcommand, so it stays out of
    // citty's per-plugin help and the generated completions.
    subCommands.track = defineCommand({
      ...commandDefOf(track),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}). */
      async run({ args, rawArgs }) {
        const names = requireNames(manifest.id, track, rawArgs, 'track');
        if (!names) return;
        const resolved = resolveSubtypeOrExit(plugin, args);
        if (!resolved.ok) return;
        const subtype = resolved.subtype;
        const result = await trackPackages(plugin, await deps.getStore(), names, subtype);
        reportWrite(result, 'track', ({ key, added, skipped }) => {
          if (added.length > 0) {
            log.print(log.success(`Tracked in ${key}: ${added.join(', ')}`));
            if (skipped.length > 0) {
              log.print(log.info(`Already tracked: ${skipped.join(', ')}`));
            }
          } else {
            // Every name was already tracked. Echo them and suggest install
            // (the action a user typing `track <name>` is most likely after).
            log.print(log.info(`Already tracked in ${key}: ${skipped.join(', ')}`));
            if (manifest.capabilities.install) {
              log.print(
                log.trace(
                  `macup ${manifest.id} install ${subtypeCliFlag(manifest, subtype)}${skipped.join(' ')}`,
                ),
              );
            }
          }
        });
      },
    });
  }

  const untrack = verb('untrack');
  if (untrack) {
    // Deprecated `remove` alias: see the argv-rewrite note on `track` above.
    subCommands.untrack = defineCommand({
      ...commandDefOf(untrack),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}). */
      async run({ args, rawArgs }) {
        const names = requireNames(manifest.id, untrack, rawArgs, 'untrack');
        if (!names) return;
        const resolved = resolveSubtypeOrExit(plugin, args);
        if (!resolved.ok) return;
        const subtype = resolved.subtype;
        const result = await untrackPackages(plugin, await deps.getStore(), names, subtype);
        reportWrite(result, 'untrack', ({ key, removed, missing }) => {
          if (removed.length > 0) {
            log.print(log.success(`Untracked from ${key}: ${removed.join(', ')}`));
            if (missing.length > 0) {
              log.print(log.info(`Not present: ${missing.join(', ')}`));
            }
          } else {
            // Nothing matched. Echo the names so the user sees what they
            // typed and point at `list` to find the tracked equivalents.
            log.print(log.info(`Not tracked in ${key}: ${missing.join(', ')}`));
            if (manifest.capabilities.list) {
              log.print(
                log.trace(
                  `macup ${manifest.id} list ${subtypeCliFlag(manifest, subtype)}`.trimEnd(),
                ),
              );
            }
          }
        });
      },
    });
  }

  // Pin/unpin/skip/unskip are config-only commands available to any plugin
  // with configKeys (i.e. any plugin that tracks packages in applist.yaml);
  // the surface admits all four together, so one lookup gates the block.
  const pin = verb('pin');
  const unpin = verb('unpin');
  const skip = verb('skip');
  const unskip = verb('unskip');
  if (pin && unpin && skip && unskip) {
    // skip/pin default to the FLAT form (binds every subtype); a subtype scopes
    // the write only when --cask/--formula/--subtype is given explicitly. This
    // differs from track/update, which default to the first subtype (ADR 0035).
    const configSubtype = (
      args: Record<string, unknown>,
    ): { ok: true; subtype: string | undefined } | { ok: false } => {
      const resolved = resolveSubtypeOrExit(plugin, args);
      if (!resolved.ok) return { ok: false };
      const flagGiven =
        Boolean(args.cask) ||
        Boolean(args.formula) ||
        (typeof args.subtype === 'string' && args.subtype !== '');
      return { ok: true, subtype: flagGiven ? resolved.subtype : undefined };
    };

    subCommands.pin = defineCommand({
      ...commandDefOf(pin),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}). */
      async run({ args, rawArgs }) {
        const positionals = requireNames(manifest.id, pin, rawArgs, 'pin <name> <version>');
        if (!positionals || positionals.length < 2) {
          if (positionals) {
            log.printErr(`Usage: macup ${manifest.id} pin <name> <version>`);
            process.exitCode = 1;
          }
          return;
        }
        const sub = configSubtype(args);
        if (!sub.ok) return;
        const [name, version] = positionals as [string, string];
        const result = await pinPackage(plugin, await deps.getStore(), name, version, sub.subtype);
        reportWrite(result, 'pin', (pinned) =>
          log.print(
            log.success(`Pinned ${pinned.name} to ${pinned.maxVersion} (${pinned.pluginId})`),
          ),
        );
      },
    });

    subCommands.unpin = defineCommand({
      ...commandDefOf(unpin),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}). */
      async run({ args, rawArgs }) {
        const names = requireNames(manifest.id, unpin, rawArgs, 'unpin');
        if (!names) return;
        const sub = configSubtype(args);
        if (!sub.ok) return;
        const result = await unpinPackage(
          plugin,
          await deps.getStore(),
          names[0] as string,
          sub.subtype,
        );
        reportWrite(result, 'unpin', (unpinned) =>
          log.print(log.success(`Unpinned ${unpinned.name} (${unpinned.pluginId})`)),
        );
      },
    });

    subCommands.skip = defineCommand({
      ...commandDefOf(skip),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}). */
      async run({ args, rawArgs }) {
        const names = requireNames(manifest.id, skip, rawArgs, 'skip');
        if (!names) return;
        const sub = configSubtype(args);
        if (!sub.ok) return;
        const result = await skipPackages(plugin, await deps.getStore(), names, sub.subtype);
        reportWrite(result, 'skip', ({ pluginId, names: skipped }) =>
          log.print(log.success(`Skipped from ${pluginId} updates: ${skipped.join(', ')}`)),
        );
      },
    });

    subCommands.unskip = defineCommand({
      ...commandDefOf(unskip),
      /** @throws ErrUsage on an undeclared flag (see {@link verbNames}). */
      async run({ args, rawArgs }) {
        const names = requireNames(manifest.id, unskip, rawArgs, 'unskip');
        if (!names) return;
        const sub = configSubtype(args);
        if (!sub.ok) return;
        const result = await unskipPackages(plugin, await deps.getStore(), names, sub.subtype);
        reportWrite(result, 'unskip', ({ pluginId, names: unskipped }) =>
          log.print(log.success(`Unskipped (${pluginId}): ${unskipped.join(', ')}`)),
        );
      },
    });
  }

  return defineCommand({
    meta: { name: manifest.id, description: manifest.displayName },
    /** @throws ErrUsage on a flag before the verb (see {@link rejectFlagBeforeVerb}). */
    setup: ({ rawArgs }) => rejectFlagBeforeVerb(manifest.id, rawArgs),
    subCommands,
  });
}
