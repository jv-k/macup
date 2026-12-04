/**
 * What the three bundle verbs share when they act on the machine:
 * `bundle install`, `bundle uninstall` and `bundle update` (ADR 0038,
 * ADR 0039, ADR 0063).
 *
 * The verbs read the same deps, resolve through the one resolver, probe each
 * target once, match a package against a listing by its identity (ADR 0074),
 * and rewrite `state.yaml` under the state lock (ADR 0080). Those pieces live
 * here so the three verbs cannot disagree on them.
 *
 * Nothing here prints, reads the TTY or sets the exit code (ADR 0054).
 *
 * @module
 */

import { bundleCacheDir, bundlesDir } from '../config/paths';
import type { ConfigStore } from '../config/store';
import { ErrInvalidConfig } from '../errors';
import { APPLIST_CLAIM } from '../plugins/operations';
import { probe, probeOutcomeReason } from '../plugins/probe';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { PackageRef, PackageStatus, Plugin, PluginContext } from '../plugins/types';
import { type AdoptedSet, claimsOn, resolveAdopted } from './adopted';
import { createRemoteSource } from './remote';
import { type ResolvedBundle, identityRuleFor, resolveBundle } from './resolve';
import {
  type IdentityRule,
  type LastKnownSet,
  type PackageRecord,
  type State,
  type StateLockDeps,
  hasProvenance,
  readState,
  samePackage,
  statePath,
  takeStateLock,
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

/** What every bundle verb reads. */
export interface BundleDeps {
  /** The applist this run reads and writes. */
  readonly store: BundleApplist;
  /** That applist's path, to name in messages. */
  readonly applistPath: string;
  /** For the bundles, cache and state directories. */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  /** For a relative path reference. */
  readonly cwd: string;
  /** The runner, logger and signal every plugin call and fetch goes through. */
  readonly ctx: PluginContext;
  /** The plugins whose targets apply. The built-ins when absent. */
  readonly plugins?: readonly Plugin[];
  /** The process facts the state lock reads, for a test to fake. */
  readonly lock?: StateLockDeps;
  /** The clock for the times `state.yaml` records. */
  readonly now?: () => Date;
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

/**
 * Read `state.yaml` for a bundle verb. A missing file reads as empty.
 * @throws ErrInvalidConfig when the file is damaged: a writer never treats it as empty (ADR 0080).
 */
export async function readStateForWrite(deps: BundleDeps): Promise<State> {
  const path = statePath(deps.env, deps.home);
  const read = await readState(path);
  if (read.status === 'damaged') {
    throw new ErrInvalidConfig(
      path,
      `state.yaml is damaged, so no bundle verb can write it (${read.issues.join('; ')}). Run \`macup doctor\`.`,
    );
  }
  return read.state;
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

/** A package as `state.yaml` names it. A kind is kept only for a plugin with subtypes (ADR 0080). */
export function recordOf(plugin: Plugin, ref: PackageRef): PackageRecord {
  return plugin.manifest.subtypes === undefined
    ? { target: plugin.manifest.id, name: ref.name }
    : { target: plugin.manifest.id, kind: ref.kind, name: ref.name };
}

/** The ref a plugin acts on for a state record: its kind and subtype from the manifest. */
export function refOf(plugin: Plugin, record: PackageRecord): PackageRef {
  const subtype = plugin.manifest.subtypes?.find((s) => s.kind === record.kind);
  return subtype === undefined
    ? { kind: record.kind ?? plugin.manifest.id, name: record.name }
    : { kind: subtype.kind, name: record.name, subtype: subtype.id };
}

/**
 * The row of a listing that is this ref: by the backend id where the ref has
 * one (an App Store app), otherwise by kind and package identity, so
 * `user/tap/foo` finds the `foo` that brew lists (ADR 0074).
 */
export function findListed(
  statuses: readonly PackageStatus[],
  plugin: Plugin,
  ref: PackageRef,
  identity: IdentityRule,
): PackageStatus | undefined {
  const id = plugin.manifest.id;
  return statuses.find((s) =>
    ref.id !== undefined && s.ref.id !== undefined
      ? s.ref.id === ref.id
      : s.ref.kind === ref.kind && identity(id, s.ref.name) === identity(id, ref.name),
  );
}

/** One target's probe: its full listing, or why it never ran. */
export type TargetProbe =
  | { readonly status: 'ok'; readonly statuses: readonly PackageStatus[] }
  | { readonly status: 'unavailable' | 'failed'; readonly reason: string };

/**
 * Probe a target with `check()` then a full `list()` (ADR 0050). A target
 * whose `check()` throws `ErrPluginUnavailable` is `unavailable`. Any other
 * error, or a timeout, is `failed`.
 */
export async function probeTarget(plugin: Plugin, ctx: PluginContext): Promise<TargetProbe> {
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

/**
 * The adopted set with some bundles left out, resolved offline: what claims a
 * package once those bundles are gone (ADR 0039). `keys` holds every spelling
 * the bundle's own entry may have under `bundles:`.
 */
export function adoptedWithout(deps: BundleDeps, keys: readonly string[]): Promise<AdoptedSet> {
  return resolveAdopted({
    refs: deps.store.adoptedBundles().filter((r) => !keys.includes(r)),
    literal: deps.store,
    definitions: deps.store.bundleDefinitions(),
    applistPath: deps.applistPath,
    env: deps.env,
    home: deps.home,
    cwd: deps.cwd,
    exec: deps.ctx.exec,
    plugins: pluginsOf(deps),
  });
}

/**
 * Why a back-out keeps a package, or undefined when it may remove it: the
 * applist lists it, another bundle claims it, or macup did not install it
 * (ADR 0039, ADR 0082 decision 2). A claim is named before missing
 * provenance, because it is the reason that would still hold if provenance
 * were there.
 */
export function keepReason(
  others: AdoptedSet,
  state: State,
  pkg: PackageRecord,
): string | undefined {
  const claims = claimsOn(others, pkg);
  if (claims.includes(APPLIST_CLAIM)) return 'tracked in the applist';
  const bundle = claims[0];
  if (bundle !== undefined) return `claimed by ${bundle}`;
  if (!hasProvenance(state, pkg, others.identity)) return 'not installed by macup';
  return undefined;
}

/**
 * A bundle's surplus: what its last-known set lists and its fresh resolution
 * no longer does, that macup installed and that nothing else claims
 * (ADR 0063, ADR 0080).
 */
export function surplusOf(
  lastKnown: LastKnownSet | undefined,
  fresh: readonly PackageRecord[],
  others: AdoptedSet,
  state: State,
): PackageRecord[] {
  if (lastKnown === undefined) return [];
  return lastKnown.packages.filter(
    (pkg) =>
      !fresh.some((f) => samePackage(f, pkg, others.identity)) &&
      keepReason(others, state, pkg) === undefined,
  );
}

/** The identity rule of a verb's plugin set. */
export function identityOf(deps: Pick<BundleDeps, 'plugins'>): IdentityRule {
  return identityRuleFor(pluginsOf(deps));
}
