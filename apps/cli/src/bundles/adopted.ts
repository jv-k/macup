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
 * Every comparison goes through the plugin's `packageIdentity` rule
 * (ADR 0074). This module reads only: it writes no file.
 *
 * @module
 */

import { bundleCacheDir, bundlesDir } from '../config/paths';
import { ErrInvalidConfig } from '../errors';
import { APPLIST_CLAIM, type TrackedStore } from '../plugins/operations';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { ExecRunner, Plugin, PluginManifest } from '../plugins/types';
import type { BundleBody } from './body';
import { createRemoteSource } from './remote';
import { type FlatBundle, type ResolvedBundle, identityRuleFor, resolveBundle } from './resolve';
import {
  type IdentityRule,
  type LastKnownSet,
  type PackageRecord,
  type ResidueRecord,
  type StateRead,
  hasProvenance,
  readState,
  samePackage,
  statePath,
} from './state';

/** One pin as `state.yaml` names it: a package record with its version ceiling. */
export type PinRecord = LastKnownSet['pins'][number];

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

/** Everything {@link resolveAdopted} found, all of it data. */
export interface AdoptedSet {
  /** One entry per reference, in `bundles:` order. */
  readonly bundles: readonly AdoptedBundle[];
  /** How the state file read. `damaged` means no moved, surplus or dangling-degrade data. */
  readonly state: StateRead['status'];
  /** Why the state file is damaged. Empty unless it is. */
  readonly stateIssues: readonly string[];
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

/** What {@link resolveAdopted} reads. */
export interface AdoptedInput {
  /** The references under `bundles:`, in file order. */
  readonly refs: readonly string[];
  /** The applist's literal package lists. */
  readonly literal: TrackedStore;
  /** The inline bodies under `bundle-definitions:`. */
  readonly definitions: Readonly<Record<string, BundleBody>>;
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

function manifestFor(plugins: readonly Plugin[], target: string): PluginManifest | undefined {
  return plugins.find((p) => p.manifest.id === target)?.manifest;
}

// A record carries a kind only for a plugin with subtypes, as brew's
// `formula` and `cask` (ADR 0035, ADR 0080).
/** The manifest of the plugin that declares an applist key, if any in this set does. */
export function manifestForKey(
  plugins: readonly Plugin[],
  key: string,
): PluginManifest | undefined {
  return plugins.find((p) => (p.manifest.configKeys as readonly string[]).includes(key))?.manifest;
}

/** Package names for a message, comma-separated, or `none`. */
export function recordNames(records: readonly { readonly name: string }[]): string {
  return records.length === 0 ? 'none' : records.map((r) => r.name).join(', ');
}

function recordForKey(
  plugins: readonly Plugin[],
  key: string,
  name: string,
): PackageRecord | undefined {
  const manifest = manifestForKey(plugins, key);
  if (manifest === undefined) return undefined;
  const kind = manifest.subtypes?.find((s) => s.configKey === key)?.kind;
  return kind === undefined ? { target: manifest.id, name } : { target: manifest.id, kind, name };
}

/**
 * The applist key a package record belongs under: its subtype's key, or the
 * plugin's one key. Undefined for a target this plugin set does not know.
 */
export function keyForRecord(
  plugins: readonly Plugin[],
  record: PackageRecord,
): string | undefined {
  const manifest = manifestFor(plugins, record.target);
  if (manifest === undefined) return undefined;
  if (record.kind !== undefined) {
    return manifest.subtypes?.find((s) => s.kind === record.kind)?.configKey;
  }
  return manifest.configKeys[0];
}

/** The subtype id a pin record's kind names, such as `casks` for brew's `cask`. */
export function subtypeForRecord(
  plugins: readonly Plugin[],
  record: PackageRecord,
): string | undefined {
  if (record.kind === undefined) return undefined;
  return manifestFor(plugins, record.target)?.subtypes?.find((s) => s.kind === record.kind)?.id;
}

/**
 * A flattened bundle as `state.yaml` records it: its packages and its pins,
 * each with the kind its plugin's subtype gives it. What a last-known set
 * stores (ADR 0080).
 */
export function flatRecords(
  plugins: readonly Plugin[],
  flat: FlatBundle,
): { packages: PackageRecord[]; pins: PinRecord[] } {
  const packages = flat.packages.flatMap((p) => recordForKey(plugins, p.key, p.name) ?? []);
  const pins = flat.pins.map((pin): PinRecord => {
    const kind =
      pin.subtype === undefined
        ? undefined
        : manifestFor(plugins, pin.target)?.subtypes?.find((s) => s.id === pin.subtype)?.kind;
    return kind === undefined
      ? { target: pin.target, name: pin.name, version: pin.version }
      : { target: pin.target, kind, name: pin.name, version: pin.version };
  });
  return { packages, pins };
}

function without(
  from: readonly PackageRecord[],
  minus: readonly PackageRecord[],
  identity: IdentityRule,
): PackageRecord[] {
  return from.filter((a) => !minus.some((b) => samePackage(a, b, identity)));
}

/**
 * What a bundle moved by: the fresh packages its last-known set lacks, and
 * the last-known packages the fresh resolution no longer lists. Undefined
 * when the two sets hold the same packages.
 */
export function moveOf(
  fresh: readonly PackageRecord[],
  lastKnown: readonly PackageRecord[],
  identity: IdentityRule,
): BundleMove | undefined {
  const added = without(fresh, lastKnown, identity);
  const dropped = without(lastKnown, fresh, identity);
  return added.length > 0 || dropped.length > 0 ? { added, dropped } : undefined;
}

function literalRecords(plugins: readonly Plugin[], literal: TrackedStore): PackageRecord[] {
  return plugins.flatMap((p) =>
    p.manifest.configKeys.flatMap((key) =>
      literal.list(key).flatMap((name) => recordForKey(plugins, key, name) ?? []),
    ),
  );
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

interface Resolution {
  readonly ref: string;
  readonly resolved?: ResolvedBundle;
  readonly dangling?: string;
}

async function resolveOffline(
  ref: string,
  input: AdoptedInput,
  remote: ReturnType<typeof createRemoteSource>,
): Promise<Resolution> {
  try {
    const resolved = await resolveBundle(ref, {
      definitions: input.definitions,
      applistPath: input.applistPath,
      bundlesDir: bundlesDir(input.env, input.home),
      home: input.home,
      cwd: input.cwd,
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
 * Resolve every adopted reference offline and compare it with `state.yaml`.
 * @throws whatever reading the state file throws other than a missing or
 * damaged file, such as a permissions error, and any error from resolve that
 * is not a config error.
 */
export async function resolveAdopted(input: AdoptedInput): Promise<AdoptedSet> {
  const plugins = input.plugins ?? BUILTIN_PLUGINS;
  const identity = identityRuleFor(plugins);
  const read = await readState(statePath(input.env, input.home));
  const state = read.status === 'damaged' ? undefined : read.state;
  // Offline: the cache rung only, so no curl call can start (ADR 0082 decision 5).
  const remote = createRemoteSource({
    exec: input.exec,
    cacheDir: bundleCacheDir(input.env, input.home),
    offline: true,
  });
  const resolutions: Resolution[] = [];
  for (const ref of input.refs) resolutions.push(await resolveOffline(ref, input, remote));

  // A last-known set is keyed by the portable identity `bundles:` records,
  // which is the reference itself, or the origin a bare name reached.
  const usedKeys = new Set<string>();
  const lastKnownOf = (r: Resolution): LastKnownSet | undefined => {
    if (state === undefined) return undefined;
    for (const key of [r.ref, r.resolved?.portable]) {
      if (key !== undefined && Object.hasOwn(state.bundles, key)) {
        usedKeys.add(key);
        return state.bundles[key];
      }
    }
    return undefined;
  };

  const partial = resolutions.map((r) => {
    const lastKnown = lastKnownOf(r);
    const fresh = r.resolved === undefined ? undefined : flatRecords(plugins, r.resolved.flat);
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
  });

  const literal = literalRecords(plugins, input.literal);
  const base: AdoptedSet = {
    bundles: partial.map((b) => ({ ...b, surplus: [] })),
    state: read.status,
    stateIssues: read.status === 'damaged' ? read.issues : [],
    literal,
    stateOnly:
      state === undefined ? [] : Object.keys(state.bundles).filter((k) => !usedKeys.has(k)),
    noState: state === undefined ? [] : partial.filter((b) => !b.lastKnown).map((b) => b.ref),
    residue: state?.residue ?? [],
    identity,
  };
  // Surplus needs every bundle's contribution first, because a package
  // another bundle claims is never surplus (ADR 0063).
  return {
    ...base,
    bundles: base.bundles.map((b) => ({
      ...b,
      surplus:
        state === undefined
          ? []
          : (b.moved?.dropped ?? []).filter(
              (pkg) => hasProvenance(state, pkg, identity) && claimsOn(base, pkg).length === 0,
            ),
    })),
  };
}
