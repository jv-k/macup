/**
 * The adopted set: what every reference under `bundles:` resolves to on this
 * machine, and what that means against `state.yaml` (#81, ADR 0063,
 * ADR 0080).
 *
 * Each reference resolves through the one resolver, offline: the cache rung
 * only, never a fetch (ADR 0082 decision 5). A reference that does not
 * resolve is dangling. A dangling reference with a last-known set degrades to
 * that set's packages and pins. One with no last-known set contributes
 * nothing, and the result says so.
 *
 * Against the state file it computes, as data: the claims on a package, the
 * moved bundles, the surplus of each bundle, the last-known sets no longer in
 * `bundles:`, and the references with no state on this machine. A damaged
 * state file gives no last-known sets and no provenance, and the result says
 * it is damaged, so the caller skips the moved and dangling checks.
 *
 * The set is a data record that keeps the state it read, and the functions
 * here take it as an argument, so a bundle plan that carries it stays data
 * (ADR 0054). They judge in memory, with no second read or resolve: the
 * last-known set and the adopted entry by every spelling, the claims and keep
 * reason of a package, the "without" and "with-fresh" views, the move and
 * surplus of a fresh resolution, and the writers' plan-time state.
 *
 * Every comparison goes through the plugin's `packageIdentity` rule
 * (ADR 0074). This module reads only: it writes no file.
 *
 * @module
 */

import { bundleCacheDir, bundlesDir } from '../config/paths';
import { ErrInvalidConfig } from '../errors';
import { APPLIST_CLAIM, type TrackedStore } from '../plugins/operations';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { ExecRunner, Plugin } from '../plugins/types';
import type { BundleBody } from './body';
import { type PinRecord, bundleRecords, identityRuleFor, recordForKey } from './package';
import { createRemoteSource } from './remote';
import { type ResolvedBundle, resolveBundle } from './resolve';
import { bundleTargetKeys } from './schema';
import {
  type IdentityRule,
  type LastKnownSet,
  type PackageRecord,
  type ResidueRecord,
  type State,
  type StateRead,
  damagedForWrite,
  hasProvenance,
  readState,
  samePackage,
  statePath,
} from './state';

/** What an adopted bundle moved by since its last-known set: packages only, never pins (ADR 0080). */
export interface BundleMove {
  /** In the fresh resolution and not in the last-known set. */
  readonly added: readonly PackageRecord[];
  /** In the last-known set and no longer in the fresh resolution. */
  readonly dropped: readonly PackageRecord[];
}

/** One reference under `bundles:`, resolved or dangling. */
export interface AdoptedBundle {
  /** The reference as `bundles:` holds it. */
  readonly ref: string;
  /** The fresh resolution. Absent when the reference is dangling. */
  readonly resolved?: ResolvedBundle;
  /** Why the reference did not resolve. Present only when it is dangling. */
  readonly dangling?: string;
  /** The last-known set from `state.yaml`. Absent when there is none or the file is damaged. */
  readonly lastKnown?: LastKnownSet;
  /** What the bundle contributes: the fresh packages, else the last-known ones, else none. */
  readonly packages: readonly PackageRecord[];
  /** The pins that go with {@link packages}, each with its nearest value. */
  readonly pins: readonly PinRecord[];
  /** The resolver's shadow and pin-collision warnings, for a consumer to print once per run. */
  readonly warnings: readonly string[];
  /** The shadow warnings alone, for `doctor`'s shadowed-name finding. */
  readonly shadows: readonly string[];
  /** Present when the fresh packages differ from the last-known set. */
  readonly moved?: BundleMove;
  /** Dropped packages that macup installed and that nothing else claims (ADR 0063). */
  readonly surplus: readonly PackageRecord[];
}

/** Everything {@link openAdoptedSet} found, all of it data. */
export interface AdoptedSet {
  /** One entry per reference, in `bundles:` order. */
  readonly bundles: readonly AdoptedBundle[];
  /** How the state file read. `damaged` means no moved, surplus or dangling-degrade data. */
  readonly state: StateRead['status'];
  /** Why the state file is damaged. Empty unless it is. */
  readonly stateIssues: readonly string[];
  /** The state file as read, once: undefined when it is damaged. A writer's plan reads it through {@link stateForWrite}. */
  readonly stateFile: State | undefined;
  /** Where the state file is, to name in a writer's error. */
  readonly statePath: string;
  /** The packages the applist lists literally, as records. */
  readonly literal: readonly PackageRecord[];
  /** Last-known sets whose identity is not in `bundles:`. */
  readonly stateOnly: readonly string[];
  /** References in `bundles:` with no last-known set on this machine. Empty when the file is damaged. */
  readonly noState: readonly string[];
  /** The residue records, unfiltered. A reader hides the ones whose package is gone. */
  readonly residue: readonly ResidueRecord[];
  /** The identity rule every comparison here used. */
  readonly identity: IdentityRule;
}

/**
 * Where the adopted set's applist facts come from: the literal package lists,
 * the references under `bundles:` and the inline bodies under
 * `bundle-definitions:`. The loaded `ConfigStore` satisfies it, and
 * `adoptedSource` in `config/store` adapts a read that never writes to it.
 */
export interface AdoptedSource extends TrackedStore {
  /** The references under `bundles:`, in file order. */
  adoptedBundles(): readonly string[];
  /** The inline bodies under `bundle-definitions:`. */
  bundleDefinitions(): Readonly<Record<string, BundleBody>>;
}

/** The machine the adopted set resolves on, and the applist it names in messages. */
export interface AdoptedMachine {
  /** The applist this run reads, to name in messages. */
  readonly applistPath: string;
  /** For the bundles, cache and state directories. */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  /** For a relative path reference. */
  readonly cwd: string;
  /** The runner a fetch would go through. Offline, nothing reaches it. */
  readonly exec: ExecRunner;
  /** The plugins whose identity rules and keys apply. The built-ins when absent. */
  readonly plugins?: readonly Plugin[];
}

/** Package names for a message, comma-separated, or `none`. */
export function recordNames(records: readonly { readonly name: string }[]): string {
  return records.length === 0 ? 'none' : records.map((r) => r.name).join(', ');
}

function without(
  from: readonly PackageRecord[],
  minus: readonly PackageRecord[],
  identity: IdentityRule,
): PackageRecord[] {
  return from.filter((a) => !minus.some((b) => samePackage(a, b, identity)));
}

// What a bundle moved by: the fresh packages its last-known set lacks, and
// the last-known packages the fresh resolution no longer lists. Undefined
// when the two sets hold the same packages.
function moveOf(
  fresh: readonly PackageRecord[],
  lastKnown: readonly PackageRecord[],
  identity: IdentityRule,
): BundleMove | undefined {
  const added = without(fresh, lastKnown, identity);
  const dropped = without(lastKnown, fresh, identity);
  return added.length > 0 || dropped.length > 0 ? { added, dropped } : undefined;
}

function literalRecords(plugins: readonly Plugin[], literal: TrackedStore): PackageRecord[] {
  return bundleTargetKeys(plugins).flatMap((key) =>
    literal.list(key).flatMap((name) => recordForKey(plugins, key, name) ?? []),
  );
}

/**
 * Every spelling a bundle may have under `bundles:` and in `state.yaml`: the
 * reference as given, then its portable identity when that differs.
 */
export function spellingsOf(ref: string, portable: string | undefined): string[] {
  return portable === undefined || portable === ref ? [ref] : [ref, portable];
}

// The first spelling `state.yaml` holds a last-known set under. Writers
// record one only under the portable identity (ADR 0080), and a reader tries
// the reference first.
function lastKnownKey(state: State | undefined, spellings: readonly string[]): string | undefined {
  if (state === undefined) return undefined;
  return spellings.find((key) => Object.hasOwn(state.bundles, key));
}

/** A last-known set, and the key `state.yaml` holds it under. */
export interface LastKnownEntry {
  readonly key: string;
  readonly lastKnown: LastKnownSet;
}

/**
 * A bundle's last-known set by every spelling, in the order given. Undefined
 * when `state.yaml` holds none of them, or the file is damaged.
 */
export function lastKnownOf(
  set: AdoptedSet,
  spellings: readonly string[],
): LastKnownEntry | undefined {
  const key = lastKnownKey(set.stateFile, spellings);
  const lastKnown = key === undefined ? undefined : set.stateFile?.bundles[key];
  return key === undefined || lastKnown === undefined ? undefined : { key, lastKnown };
}

/** A bundle's entry under `bundles:` by every spelling, in the order given. */
export function adoptedEntryOf(
  set: AdoptedSet,
  spellings: readonly string[],
): AdoptedBundle | undefined {
  for (const key of spellings) {
    const entry = set.bundles.find((b) => b.ref === key);
    if (entry !== undefined) return entry;
  }
  return undefined;
}

/**
 * Who claims a package: `applist` for a literal entry, then each adopted
 * bundle whose contribution lists it, by reference. Empty when nothing does.
 */
export function claimsOn(set: AdoptedSet, pkg: PackageRecord): string[] {
  const claims: string[] = [];
  if (set.literal.some((r) => samePackage(r, pkg, set.identity))) claims.push(APPLIST_CLAIM);
  for (const bundle of set.bundles) {
    if (bundle.packages.some((r) => samePackage(r, pkg, set.identity))) claims.push(bundle.ref);
  }
  return claims;
}

/**
 * Why a back-out keeps a package, or undefined when it may remove it: the
 * applist lists it, a bundle in the set claims it, or macup did not install
 * it (ADR 0039, ADR 0082 decision 2). A claim is named before missing
 * provenance, because it is the reason that would still hold if provenance
 * were there. A damaged state file proves no provenance, so it keeps.
 */
export function keepReasonOf(set: AdoptedSet, pkg: PackageRecord): string | undefined {
  const claims = claimsOn(set, pkg);
  if (claims.includes(APPLIST_CLAIM)) return 'tracked in the applist';
  const bundle = claims[0];
  if (bundle !== undefined) return `claimed by ${bundle}`;
  if (set.stateFile === undefined || !hasProvenance(set.stateFile, pkg, set.identity)) {
    return 'not installed by macup';
  }
  return undefined;
}

/**
 * The state file as read, for a writer's plan (ADR 0080). The writer's read
 * under the state lock is its own.
 * @throws ErrInvalidConfig when the file is damaged: a writer never treats it as empty.
 */
export function stateForWrite(set: AdoptedSet): State {
  if (set.stateFile === undefined) throw damagedForWrite(set.statePath, set.stateIssues);
  return set.stateFile;
}

interface Resolution {
  readonly ref: string;
  readonly resolved?: ResolvedBundle;
  readonly dangling?: string;
}

/** One bundle before the set judges its surplus, which needs every other bundle. */
type Judged = Omit<AdoptedBundle, 'surplus'>;

/** What the set holds beside its bundles and the answers judged over them. */
type SetBase = Omit<AdoptedSet, 'bundles' | 'stateOnly' | 'noState'>;

function entryOf(
  r: Resolution,
  state: State | undefined,
  plugins: readonly Plugin[],
  identity: IdentityRule,
): Judged {
  const key = lastKnownKey(state, spellingsOf(r.ref, r.resolved?.portable));
  const lastKnown = key === undefined ? undefined : state?.bundles[key];
  const fresh = r.resolved === undefined ? undefined : bundleRecords(plugins, r.resolved.flat);
  const contribution = fresh ?? lastKnown ?? { packages: [], pins: [] };
  const moved =
    fresh === undefined || lastKnown === undefined
      ? undefined
      : moveOf(fresh.packages, lastKnown.packages, identity);
  return {
    ref: r.ref,
    ...(r.resolved === undefined ? {} : { resolved: r.resolved }),
    ...(r.dangling === undefined ? {} : { dangling: r.dangling }),
    ...(lastKnown === undefined ? {} : { lastKnown }),
    packages: contribution.packages,
    pins: contribution.pins,
    warnings: r.resolved?.warnings ?? [],
    shadows: r.resolved?.shadows ?? [],
    ...(moved === undefined ? {} : { moved }),
  };
}

// The answers over a list of bundles: each one's surplus, the last-known sets
// none of them reads, and the bundles with none. Surplus needs every bundle's
// contribution first, because a package another bundle claims is never
// surplus (ADR 0063).
function judge(base: SetBase, entries: readonly Judged[]): AdoptedSet {
  const state = base.stateFile;
  const claims: AdoptedSet = {
    ...base,
    bundles: entries.map((e) => ({ ...e, surplus: [] })),
    stateOnly: [],
    noState: [],
  };
  const used = new Set(
    entries.flatMap((e) => lastKnownKey(state, spellingsOf(e.ref, e.resolved?.portable)) ?? []),
  );
  return {
    ...base,
    bundles: entries.map((e) => ({
      ...e,
      surplus: (e.moved?.dropped ?? []).filter((pkg) => keepReasonOf(claims, pkg) === undefined),
    })),
    stateOnly: state === undefined ? [] : Object.keys(state.bundles).filter((k) => !used.has(k)),
    noState: state === undefined ? [] : entries.filter((e) => !e.lastKnown).map((e) => e.ref),
  };
}

/**
 * The "without" view: the set with some bundles left out, by every spelling,
 * judged in memory. It gives the answers a fresh open of the shorter
 * `bundles:` would: what claims a package once those bundles are gone
 * (ADR 0039).
 */
export function viewWithout(set: AdoptedSet, spellings: readonly string[]): AdoptedSet {
  return judge(
    set,
    set.bundles.filter((b) => !spellings.includes(b.ref)),
  );
}

/**
 * The "with-fresh" view: the set with one bundle's fresh resolution at its
 * place under `bundles:`, or appended when it is not adopted, so its pins
 * rank where the tracked view ranks them (#81). The entry takes the portable
 * identity when there is one.
 */
export function viewWithFresh(
  set: AdoptedSet,
  ref: string,
  resolved: ResolvedBundle,
  plugins: readonly Plugin[],
): AdoptedSet {
  const spellings = spellingsOf(ref, resolved.portable);
  const own = entryOf(
    { ref: resolved.portable ?? ref, resolved },
    set.stateFile,
    plugins,
    set.identity,
  );
  const at = set.bundles.findIndex((b) => spellings.includes(b.ref));
  const bundles: Judged[] = set.bundles.filter((b) => !spellings.includes(b.ref));
  bundles.splice(at === -1 ? bundles.length : at, 0, own);
  return judge(set, bundles);
}

/**
 * What a fresh resolution of a bundle moved by since its last-known set, found
 * by every spelling. Undefined when there is no last-known set or nothing
 * moved.
 */
export function freshMove(
  set: AdoptedSet,
  spellings: readonly string[],
  fresh: readonly PackageRecord[],
): BundleMove | undefined {
  const known = lastKnownOf(set, spellings);
  return known === undefined ? undefined : moveOf(fresh, known.lastKnown.packages, set.identity);
}

/**
 * The surplus of a fresh resolution: what it dropped since its last-known set
 * that macup installed and nothing claims with this bundle left out
 * (ADR 0063, ADR 0080).
 */
export function freshSurplus(
  set: AdoptedSet,
  spellings: readonly string[],
  fresh: readonly PackageRecord[],
): PackageRecord[] {
  const dropped = freshMove(set, spellings, fresh)?.dropped ?? [];
  if (dropped.length === 0) return [];
  const others = viewWithout(set, spellings);
  return dropped.filter((pkg) => keepReasonOf(others, pkg) === undefined);
}

async function resolveOffline(
  ref: string,
  definitions: Readonly<Record<string, BundleBody>>,
  machine: AdoptedMachine,
  remote: ReturnType<typeof createRemoteSource>,
): Promise<Resolution> {
  try {
    const resolved = await resolveBundle(ref, {
      definitions,
      applistPath: machine.applistPath,
      bundlesDir: bundlesDir(machine.env, machine.home),
      home: machine.home,
      cwd: machine.cwd,
      remote,
    });
    return { ref, resolved };
  } catch (err) {
    // Every resolve failure is a config error (ADR 0038), and each one leaves
    // the reference dangling. Anything else is a bug and propagates.
    if (err instanceof ErrInvalidConfig) return { ref, dangling: err.message };
    throw err;
  }
}

/**
 * Open the adopted set: resolve every reference under `bundles:` offline and
 * compare it with `state.yaml`, read once. The set keeps that read, so the
 * module's functions answer from it in memory.
 * @throws whatever reading the state file throws other than a missing or
 * damaged file, such as a permissions error, and any error from resolve that
 * is not a config error.
 */
export async function openAdoptedSet(
  source: AdoptedSource,
  machine: AdoptedMachine,
): Promise<AdoptedSet> {
  const plugins = machine.plugins ?? BUILTIN_PLUGINS;
  const identity = identityRuleFor(plugins);
  const definitions = source.bundleDefinitions();
  const path = statePath(machine.env, machine.home);
  const read = await readState(path);
  const state = read.status === 'damaged' ? undefined : read.state;
  // Offline: the cache rung only, so no curl call can start (ADR 0082 decision 5).
  const remote = createRemoteSource({
    exec: machine.exec,
    cacheDir: bundleCacheDir(machine.env, machine.home),
    offline: true,
  });
  const entries: Judged[] = [];
  for (const ref of source.adoptedBundles()) {
    const resolution = await resolveOffline(ref, definitions, machine, remote);
    entries.push(entryOf(resolution, state, plugins, identity));
  }
  return judge(
    {
      state: read.status,
      stateIssues: read.status === 'damaged' ? read.issues : [],
      stateFile: state,
      statePath: path,
      literal: literalRecords(plugins, source),
      residue: state?.residue ?? [],
      identity,
    },
    entries,
  );
}
