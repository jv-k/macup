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
 * the citty `run()` bodies parse the flags into a scope and call one (#144).
 *
 * @module
 */

import { type CommandDef, defineCommand } from 'citty';
import type { TrackedOpener, TrackedUse } from '../bundles/tracked-store';
import { type Verb, type VerbName, commandDefOf, pluginSurface } from '../cli/surface';
import { type RecordRun, recordUpdateRun } from '../config/runs';
import type { ConfigStore } from '../config/store';
import { ErrUsage } from '../errors';
import { type Elevation, authorizeRun, dryRunElevationNote } from '../plugins/elevation';
import {
  type ApplistWriteResult,
  MUTATE_VERBS,
  type PolicyStore,
  applyRefs,
  listPackages,
  pinPackage,
  planInstall,
  planUpdate,
  refKey,
  skipPackages,
  trackPackages,
  unpinPackage,
  unskipPackages,
  untrackPackages,
  withMarker,
} from '../plugins/operations';
import { errorMessage, probeOrThrow } from '../plugins/probe';
import { flagForSubtype } from '../plugins/subtype-table';
import type {
  ExecRunner,
  ListOptions,
  Logger,
  PackageRef,
  PackageStatus,
  Plugin,
  PluginContext,
  PluginManifest,
} from '../plugins/types';
import * as log from '../ui/log';
import {
  type DeferredPackage,
  type MutationMode,
  type MutationReport,
  type PluginRun,
  buildMutationReport,
  dryRan,
  printMutationReport,
} from './mutation-report';
import { mutationNotificationText, notifyIfAsked } from './notify';
import { type Asker, checkOpenApps, offerQuit } from './open-apps';
import { renderList } from './render-list';
import { type SpinnerDeps, routeOutput, withSpinner, withUserActionSpinner } from './spinner';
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
 * The run's one pre-authorization for `mode` over the plugins that will act
 * (`authorizeRun`, ADR 0040), with the runner, terminal and signal read off
 * `deps`. Call it at the confirmation step, before the first spinner.
 * @returns undefined when no plugin needs root for `mode` or the run is dry.
 */
export function authorizeFor(
  deps: CommandDeps,
  plugins: readonly Plugin[],
  mode: MutationMode,
  dryRun: boolean,
): Promise<Elevation | undefined> {
  const exec = deps.pluginContext?.exec ?? deps.exec;
  const interactive = deps.interactive ?? process.stdin.isTTY === true;
  return authorizeRun(plugins, mode, exec, { dryRun, interactive, signal: deps.signal });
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

/** What {@link finishMutation} needs to know about the run beyond the plugin. */
interface MutationRun {
  readonly mode: MutationMode;
  readonly refs: readonly PackageRef[];
  /**
   * The listing the verb already took to select its refs (`update`'s outdated
   * set). Absent, the tail takes a full listing before the batch, the snapshot
   * that tells `already-present` from `installed` (`install`, ADR 0052 rule 2).
   */
  readonly before?: readonly PackageStatus[];
  readonly subtype: string | undefined;
  readonly dryRun: boolean;
  readonly showJson: boolean;
  /** Held back because their app is open (ADR 0077), none of them in `refs`; reported `deferred`. */
  readonly deferred?: readonly DeferredPackage[];
}

/**
 * The apply → verify → report tail `install` and `update` share (#188): the
 * header, the apply operation with its counter lines and health check, the
 * after probe, the render, and the exit code. A dry run takes no snapshot and
 * reports every ref `planned` (ADR 0056). Callers plan the refs and print
 * their own pre-run lines; the invariant tail lived in both verbs before.
 * @returns the report, printed or not, so the caller can notify from it (#88).
 * @throws Error when the manifest advertises the verb without the method, which
 * a capability must not (the conformance suite holds every built-in to it);
 * otherwise whatever `list()` raised from either probe, or a ref's own
 * `install()`/`update()` under cancellation.
 */
async function finishMutation(
  deps: CommandDeps,
  plugin: Plugin,
  run: MutationRun,
): Promise<MutationReport> {
  const { manifest } = plugin;
  const { mode, refs, dryRun, showJson } = run;
  const reportOpts = { dryRun, deferred: run.deferred ?? [] };
  const { deps: spinnerDeps, printHuman } = routeOutput(deps, showJson);
  // The same listing at both ends, so an unavailable backend surfaces the same
  // way at each. Which listing each verb takes is the table's (`MUTATE_VERBS`).
  const { label, listOptions } = MUTATE_VERBS[mode];
  const listOpts: ListOptions = { subtype: run.subtype, ...listOptions };

  if (refs.length === 0) {
    // Nothing ran, so text mode has nothing to report unless a package was
    // held back; --json still owes its caller a document, and the empty
    // report is that document.
    const snapshot = run.before ?? [];
    const none: PluginRun = dryRun
      ? dryRan(manifest.id, [])
      : { kind: 'ran', pluginId: manifest.id, refs: [], before: snapshot, after: snapshot };
    const report = buildMutationReport(mode, [none], reportOpts);
    if (showJson || reportOpts.deferred.length > 0) printMutationReport(report, showJson);
    return report;
  }

  // Pre-authorize here, before the first spinner, if the verb needs root:
  // the terminal is quiet, so the password prompt cannot land in the
  // output. A refusal comes back as data and the verb is reported as not
  // run (ADR 0040). A dry run asks nothing.
  const elevation = await authorizeFor(deps, [plugin], mode, dryRun);

  // The before snapshot's only reader is a wet report, so a dry run takes
  // none.
  const before =
    run.before ??
    (dryRun
      ? []
      : await withSpinner(spinnerDeps, `Checking ${manifest.displayName} packages…`, () =>
          probeOrThrow(plugin, makeCtx(deps), listOpts),
        ));

  printHuman('');
  printHuman(log.header(`${label} ${manifest.displayName}`, refs.length));
  printHuman('');
  // Every ref is attempted whatever happened to the one before it (ADR 0052),
  // dry run or not (ADR 0056 rule 7), with the counter line around each and
  // the health check after the batch (#152), all inside the operation. A dry
  // health check runs nothing, so no spinner frames its `[dry-run]` line (#200).
  const applied = await applyRefs(plugin, makeCtx(deps), mode, refs, {
    dryRun,
    elevation,
    onAttempt: (ref, index, total, attempt) =>
      withUserActionSpinner(spinnerDeps, log.counter(index, total, label, ref.name), attempt),
    onHealthCheck: dryRun
      ? undefined
      : (check) => withSpinner(spinnerDeps, `Checking ${manifest.id} health…`, check),
  });

  const failures = applied.failures.length > 0 ? { failures: applied.failures } : {};
  // A dry run mutates nothing, so an after snapshot would call every ref
  // failed. Each ref is what the run would have done instead (ADR 0056).
  if (dryRun) {
    const note = dryRunElevationNote([plugin], mode);
    if (note) printHuman(log.info(note));
    const planned = dryRan(manifest.id, refs, applied.failures);
    const report = buildMutationReport(mode, [planned], reportOpts);
    printMutationReport(report, showJson);
    return report;
  }

  // The verdict is the backend's own listing, not the exit code (ADR 0052
  // rule 2): a ref on disk, or no longer behind, afterwards succeeded whatever
  // `install()` or `update()` said.
  const after = await withSpinner(spinnerDeps, `Verifying ${manifest.displayName} packages…`, () =>
    probeOrThrow(plugin, makeCtx(deps), listOpts),
  );
  const ran: PluginRun = { kind: 'ran', pluginId: manifest.id, refs, before, after, ...failures };
  const report = buildMutationReport(mode, [ran], reportOpts);
  printMutationReport(report, showJson);
  return report;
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
  const verb = rawArgs.findIndex((a) => !a.startsWith('-'));
  const flag = (verb === -1 ? rawArgs : rawArgs.slice(0, verb))[0];
  if (flag !== undefined) {
    throw new ErrUsage(
      `unknown option ${flag.split('=')[0]} for \`macup ${command}\`: a verb's flags go after the verb`,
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
  readonly showJson?: boolean;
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
  const { subtype, onlyOutdated = false, showAll = false, showJson = false } = run;
  const { deps: spinnerDeps, printHuman } = routeOutput(deps, showJson);

  // Tracked scoping, the fell-back verdict, the plugin's warnings, and
  // `--all`'s tracked names all come back as data from the operation
  // (#141, #5).
  const result = await withSpinner(spinnerDeps, `Fetching ${manifest.displayName} packages…`, () =>
    listPackages(plugin, makeCtx(deps), openTracked(deps, 'read'), {
      subtype,
      onlyOutdated,
      showAll,
    }),
  );

  if (result.fellBackToAll) {
    // Advice for a human, not part of the payload.
    printHuman(
      log.warning(
        `No tracked packages. Showing all installed. Track with: macup ${manifest.id} track <name...>`,
      ),
    );
  }

  if (showJson) {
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
    console.log(JSON.stringify(payload, null, 2));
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

/** How one `install` runs: the verb's flags and positionals, resolved. */
export interface InstallRun {
  /** The subtype whose applist key the tracked refs come from; the first declared when unset. */
  readonly subtype?: string;
  /** Explicit names; the tracked set under the subtype's key when empty. */
  readonly names?: readonly string[];
  readonly dryRun?: boolean;
  readonly showJson?: boolean;
  /** `--notify`: send one notification when the run ends (#88). The applist's `notify: true` asks too. */
  readonly notify?: boolean;
}

/**
 * `macup <plugin> install` for this scope: availability, the plan (#142),
 * then the apply → verify → report tail.
 * @throws whatever `check()`, `list()` or the store raised: an unavailable
 * backend still aborts the run before any ref is attempted (ADR 0052 rule 5).
 * A ref's own `install()` failure is caught and reported rather than thrown,
 * dry run or not, unless the run was cancelled (`deps.signal`): Ctrl-C ends
 * the run.
 */
export async function runInstall(
  plugin: Plugin,
  deps: CommandDeps,
  run: InstallRun,
): Promise<void> {
  const { manifest } = plugin;
  const { subtype, names = [], dryRun = false, showJson = false } = run;
  const { printHuman } = routeOutput(deps, showJson);

  // Availability first, before the applist is read or a snapshot taken,
  // so an unavailable backend fails outright exactly as it did before
  // the report existed (ADR 0052 rule 5). The snapshots the tail takes
  // run `check()` again inside the probe; it is a PATH lookup, so the
  // repeat costs nothing and keeps both probes the shape `update` uses.
  await plugin.check(makeCtx(deps));
  // The explicit names, or the tracked set under the subtype's key; a
  // plugin with no applist (system, xcode) installs explicit names only,
  // so an argless invocation has nothing to do and no key to point at.
  const plan = await planInstall(plugin, openTracked(deps, 'act'), { subtype, names });
  if (plan.emptyKey !== undefined) {
    printHuman(log.info(`No packages tracked in ${plan.emptyKey}.`));
    printHuman(log.trace(`macup ${manifest.id} track ${subtypeCliFlag(manifest, subtype)}<name>`));
  }
  const report = await finishMutation(deps, plugin, {
    mode: 'install',
    refs: plan.refs,
    subtype,
    dryRun,
    showJson,
  });
  await notifyAfterRun(deps, report, { notify: run.notify, names, dryRun });
}

/** How one `update` runs: the verb's flags and positionals, resolved. */
export interface UpdateRun {
  /** The subtype the listing and the tracked read are bound to; the first declared when unset. */
  readonly subtype?: string;
  /** Explicit names: only these, and tracked scoping does not apply. */
  readonly names?: readonly string[];
  /** Everything outdated, with no tracked scoping (`--all`). */
  readonly showAll?: boolean;
  readonly dryRun?: boolean;
  readonly showJson?: boolean;
  /** Hold back a package whose app is open (ADR 0077). On unless `--no-defer`. */
  readonly defer?: boolean;
  /** `--yes`: ask nothing, so `--no-defer` quits no app. */
  readonly yes?: boolean;
  /** `--notify`: send one notification when the run ends (#88). The applist's `notify: true` asks too. */
  readonly notify?: boolean;
}

/**
 * `macup <plugin> update` for this scope: the plan (#142) with its withheld
 * buckets said first, then the open apps (ADR 0077): held back, or under
 * `--no-defer` offered a quit, then the apply → verify → report tail.
 * @throws whatever `check()`, `list()` or the store raised: an unavailable
 * backend still aborts the run before any ref is attempted (ADR 0052 rule 5).
 * A ref's own `update()` failure is caught and reported rather than thrown,
 * dry run or not, unless the run was cancelled (`deps.signal`): Ctrl-C ends
 * the run.
 */
export async function runUpdate(plugin: Plugin, deps: CommandDeps, run: UpdateRun): Promise<void> {
  const { manifest } = plugin;
  const { subtype, names = [], showAll = false, dryRun = false, showJson = false } = run;
  const { defer = true, yes = false } = run;
  const { deps: spinnerDeps, printHuman } = routeOutput(deps, showJson);

  // The outdated listing, the pin/skip selection over it, and the scoping
  // to explicit names or the tracked set all come back as data from the
  // operation (#142). ConfigStore.load() returns an empty doc on ENOENT, so
  // the "no config yet" case flows through with empty pin/skip sets and no
  // filtering. Anything the store throws (invalid YAML, permission denied)
  // is a real error and propagates, so the user finds out their pins aren't
  // honored rather than silently upgrading across them.
  const plan = await withSpinner(
    spinnerDeps,
    `Checking ${manifest.displayName} for outdated packages…`,
    () => planUpdate(plugin, makeCtx(deps), openTracked(deps, 'act'), { subtype, names, showAll }),
  );
  // Unenforceable pins still upgrade (ADR 0023 stays permissive), but we
  // say so first instead of applying them silently (ADR 0034).
  if (plan.pinnedBlocked.length > 0) {
    printHuman(
      `Pinned (skipping): ${plan.pinnedBlocked.map((s) => `${s.ref.name}@${s.pinnedAt}`).join(', ')}`,
    );
  }
  if (plan.pinUnenforceable.length > 0) {
    printHuman(
      `Pin not enforceable (upgrading anyway): ${plan.pinUnenforceable
        .map((s) => `${s.ref.name}@${s.pinnedAt}`)
        .join(', ')}`,
    );
  }
  if (plan.skipped.length > 0) {
    printHuman(`Skipped: ${plan.skipped.map((s) => s.ref.name).join(', ')}`);
  }

  // Carry the whole plugin-reported ref as listed — appstore mutations
  // resolve by Adam ID / bundle ID, so a name-only ref makes `mas upgrade`
  // fail on any app whose name isn't its ID, and the kind is the one the
  // listing reported (#183): xcode lists `xcode-app` and `xcode-clt` under
  // the id `xcode`, and the report matches each ref to its after-snapshot
  // entry by kind and name.
  const open = await checkOpenApps(spinnerDeps, makeCtx(deps), [{ plugin, refs: plan.refs }]);
  const deferred = defer ? open : [];
  if (!defer) {
    await offerQuit(open, { ctx: makeCtx(deps), printHuman, ask: deps.ask, yes, dryRun });
  }
  const held = new Set(deferred.map((d) => refKey(d.ref)));
  const refs = plan.refs.filter((r) => !held.has(refKey(r)));
  if (plan.refs.length === 0) {
    if (names.length > 0) {
      printHuman(
        log.info(
          `No matching outdated packages for: ${plan.unmatched.join(', ')}. (Use \`${manifest.id} list --only-outdated\` to see what's outdated.)`,
        ),
      );
    } else {
      printHuman(log.success(`All ${manifest.displayName} packages are up-to-date!`));
    }
  }
  // Before the batch, so a run cut short still leaves what it started from.
  await recordUpdateRun(
    deps.recordRun,
    [{ pluginId: manifest.id, refs, before: plan.statuses }],
    dryRun,
  );
  const report = await finishMutation(deps, plugin, {
    mode: 'update',
    refs,
    before: plan.statuses,
    subtype,
    dryRun,
    showJson,
    deferred,
  });
  await notifyAfterRun(deps, report, { notify: run.notify, names, dryRun });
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
          showJson: Boolean(args.json),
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
          showJson: Boolean(args.json),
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
          showJson: Boolean(args.json),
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
