/**
 * What the three bundle verbs share when they act on the machine:
 * `bundle install`, `bundle uninstall` and `bundle update` (ADR 0038,
 * ADR 0039, ADR 0063).
 *
 * The verbs read the same deps, open the adopted set once for their plan,
 * resolve through the one resolver, probe each target once, match a package
 * against a listing through `./package`, and rewrite `state.yaml` under the
 * state lock (ADR 0080). Those pieces live here so the three verbs cannot
 * disagree on them.
 *
 * Nothing here prints, reads the TTY or sets the exit code (ADR 0054).
 *
 * @module
 */

import { bundleCacheDir, bundlesDir } from '../config/paths';
import type { ConfigStore } from '../config/store';
import { DISABLED_REASON } from '../plugins/plugin-run';
import { probe, probeOutcomeReason } from '../plugins/probe';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { PackageStatus, Plugin, PluginContext } from '../plugins/types';
import { type AdoptedMachine, type AdoptedSet, openAdoptedSet } from './adopted';
import { identityRuleFor } from './package';
import { createRemoteSource } from './remote';
import { type ResolvedBundle, resolveBundle } from './resolve';
import {
  type IdentityRule,
  type State,
  type StateLockDeps,
  readState,
  statePath,
  takeStateLock,
  writableState,
  writeState,
} from './state';

/**
 * The applist reads and writes a bundle verb makes: the literal lists and
 * policy, the bundle keys, and the staged adopt and drop with their save.
 * A real `ConfigStore` satisfies it.
 */
export type BundleApplist = Pick<
  ConfigStore,
  | 'list'
  | 'selectionFor'
  | 'adoptedBundles'
  | 'bundleDefinitions'
  | 'adoptBundle'
  | 'dropBundle'
  | 'save'
>;

/** What every bundle verb reads: the machine, less the runner, which `ctx` carries. */
export interface BundleDeps extends Omit<AdoptedMachine, 'exec'> {
  /** The applist this run reads and writes. */
  readonly store: BundleApplist;
  /** The runner, logger and signal every plugin call and fetch goes through. */
  readonly ctx: PluginContext;
  /** The process facts the state lock reads, for a test to fake. */
  readonly lock?: StateLockDeps;
  /** The clock for the times `state.yaml` records. */
  readonly now?: () => Date;
  /** The ids of the plugins the applist disables, never probed (ADR 0099). None when absent. */
  readonly disabled?: readonly string[];
}

/** The plugin set a verb works over. */
export function pluginsOf(deps: Pick<BundleDeps, 'plugins'>): readonly Plugin[] {
  return deps.plugins ?? BUILTIN_PLUGINS;
}

/** The time a state record carries, as an ISO string. */
export function stamp(deps: Pick<BundleDeps, 'now'>): string {
  return (deps.now?.() ?? new Date()).toISOString();
}

/** How one resolve may reach the network (ADR 0082 decisions 5 and 6). */
export interface ResolveMode {
  /** Fetch nothing and write no cache: a cache miss stops resolve with a hint. */
  readonly dryRun?: boolean;
  /** Fetch a remote even when the cache holds it. */
  readonly refresh?: boolean;
  /** The cache rung only, never a fetch. */
  readonly offline?: boolean;
}

/**
 * Resolve a reference through the ladder (ADR 0062).
 * @throws ErrInvalidConfig on any resolve failure, before anything is written (ADR 0038).
 */
export function resolveRef(
  deps: BundleDeps,
  ref: string,
  mode: ResolveMode,
): Promise<ResolvedBundle> {
  const remote = createRemoteSource({
    exec: deps.ctx.exec,
    cacheDir: bundleCacheDir(deps.env, deps.home),
    signal: deps.ctx.signal,
    ...(mode.dryRun === true ? { dryRun: true } : {}),
    ...(mode.refresh === true ? { refresh: true } : {}),
    ...(mode.offline === true ? { offline: true } : {}),
  });
  return resolveBundle(ref, {
    definitions: deps.store.bundleDefinitions(),
    applistPath: deps.applistPath,
    bundlesDir: bundlesDir(deps.env, deps.home),
    home: deps.home,
    cwd: deps.cwd,
    remote,
  });
}

// Read `state.yaml` under the lock. A missing file reads as empty, and a
// damaged one throws ErrInvalidConfig: a writer never treats it as empty
// (ADR 0080).
async function readStateForWrite(deps: BundleDeps): Promise<State> {
  const path = statePath(deps.env, deps.home);
  return writableState({ path, read: await readState(path) });
}

/**
 * Run a read-modify-write of `state.yaml` under the state lock: take the
 * lock, read the file, hand it to `work`, write what `work` returns, and give
 * the lock up whatever happened.
 * @throws ErrStateLocked when a live process holds the lock, before `work` runs.
 * @throws ErrInvalidConfig when the file is damaged, before `work` runs.
 */
export async function withStateLock<T>(
  deps: BundleDeps,
  work: (state: State) => Promise<{ readonly state: State; readonly result: T }>,
): Promise<T> {
  const path = statePath(deps.env, deps.home);
  const lock = await takeStateLock(path, deps.lock);
  try {
    const before = await readStateForWrite(deps);
    const { state, result } = await work(before);
    if (state !== before) await writeState(path, state);
    return result;
  } finally {
    await lock.release();
  }
}

/** What probing a target answered: its full listing, or why it could not run. */
export type ProbedTarget =
  | { readonly status: 'ok'; readonly statuses: readonly PackageStatus[] }
  | { readonly status: 'unavailable' | 'failed'; readonly reason: string };

/** One target's probe, or the applist's word that it is disabled and was never probed. */
export type TargetProbe =
  | ProbedTarget
  | { readonly status: 'disabled'; readonly reason: typeof DISABLED_REASON };

/**
 * A target's probe, unless the applist disables it: a disabled target is
 * never asked, and every package under it stays where it is (ADR 0099).
 */
export function probeUnlessDisabled(
  plugin: Plugin,
  deps: Pick<BundleDeps, 'ctx' | 'disabled'>,
): Promise<TargetProbe> {
  if (deps.disabled?.includes(plugin.manifest.id) === true) {
    return Promise.resolve({ status: 'disabled', reason: DISABLED_REASON });
  }
  return probeTarget(plugin, deps.ctx);
}

/**
 * Probe a target with `check()` then a full `list()` (ADR 0050). A target
 * whose `check()` throws `ErrPluginUnavailable` is `unavailable`. Any other
 * error, or a timeout, is `failed`.
 */
export async function probeTarget(plugin: Plugin, ctx: PluginContext): Promise<ProbedTarget> {
  const outcome = await probe(plugin, ctx, {});
  if (outcome.kind === 'ok') return { status: 'ok', statuses: outcome.statuses };
  return {
    status: outcome.kind === 'unavailable' ? 'unavailable' : 'failed',
    reason: probeOutcomeReason(outcome),
  };
}

/**
 * The full listing after a batch, or the error message when it could not be
 * taken. A listing that fails proves nothing, so the caller counts its refs
 * as failed: the safe direction (ADR 0038 rule 3).
 * @throws whatever the listing threw once `ctx.signal` has aborted, so a cancelled run ends there.
 */
export async function listAfter(
  plugin: Plugin,
  ctx: PluginContext,
): Promise<readonly PackageStatus[] | { readonly error: string }> {
  try {
    return await plugin.list(ctx, {});
  } catch (err) {
    if (ctx.signal.aborted) throw err;
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

// The machine a verb opens the adopted set on.
function adoptedMachineOf(deps: BundleDeps): AdoptedMachine {
  return {
    applistPath: deps.applistPath,
    env: deps.env,
    home: deps.home,
    cwd: deps.cwd,
    exec: deps.ctx.exec,
    plugins: pluginsOf(deps),
  };
}

/** Open the adopted set a verb's plan is judged against, once (ADR 0063, ADR 0080). */
export function openAdoptedFor(deps: BundleDeps): Promise<AdoptedSet> {
  return openAdoptedSet(deps.store, adoptedMachineOf(deps));
}

/** The identity rule of a verb's plugin set. */
export function identityOf(deps: Pick<BundleDeps, 'plugins'>): IdentityRule {
  return identityRuleFor(pluginsOf(deps));
}
