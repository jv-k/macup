/**
 * The pin and skip resolver: which outdated packages will actually be upgraded,
 * and why the rest will not.
 *
 * Precedence is skip over pin over outdated (`CONTEXT.md`), and every withheld
 * package is reported rather than silently dropped, so a pin is never a silent
 * no-op (ADR 0034).
 *
 * @module
 */

import semver from 'semver';
import type { PackageRef, PackageStatus } from './types';

/** The pin/skip pair that applies to one scope (a whole plugin, or one subtype). */
export interface SelectionScope {
  /** Map of package name → maximum allowed version (pin). */
  readonly pinned: ReadonlyMap<string, string>;
  /** Set of package names to skip entirely. */
  readonly skipped: ReadonlySet<string>;
}

/** The whole pin/skip policy for one plugin: its flat scope plus any per-subtype layers. */
export interface SelectionPolicy extends SelectionScope {
  /**
   * Per-subtype layers, keyed by subtype name (e.g. 'casks'). A package whose
   * `ref.subtype` matches a layer is subject to the flat scope UNIONED with
   * that layer, so `skip.brew.casks` binds casks without touching formulas
   * (ADR 0035). A subtype pin overrides the flat pin for the same name.
   */
  readonly bySubtype?: ReadonlyMap<string, SelectionScope>;
}

/** The package a name denotes: a plugin's `identityRule` in `operations.ts` (ADR 0074). */
export type NameIdentity = (name: string) => string;

/** The identity a plugin with no `packageIdentity` rule gives a name: the name itself. */
export const ownName: NameIdentity = (name) => name;

/** The parts of a listed ref a pin or skip key is matched against. */
export type PolicyRef = Pick<PackageRef, 'name' | 'subtype' | 'id'>;

/**
 * The pin and skip lookups under one identity rule. A policy key names a
 * package when it is the same spelling, else a key equal to the ref's
 * backend id, so a pin or skip on an App Store app id binds the app `mas
 * list` prints under another name (#485, ADR 0090), else the first key with
 * the same Package identity, so a pin or skip on `user/tap/foo` binds the
 * `foo` brew lists (#429, ADR 0074).
 */
function policyLookups(identity: NameIdentity) {
  const policyKey = (keys: Iterable<string>, ref: PolicyRef): string | undefined => {
    const all = [...keys];
    if (all.includes(ref.name)) return ref.name;
    if (ref.id !== undefined && all.includes(ref.id)) return ref.id;
    const id = identity(ref.name);
    return all.find((key) => identity(key) === id);
  };
  return {
    pinIn(scope: SelectionScope | undefined, ref: PolicyRef): string | undefined {
      const key = scope === undefined ? undefined : policyKey(scope.pinned.keys(), ref);
      return key === undefined ? undefined : scope?.pinned.get(key);
    },
    skippedIn: (scope: SelectionScope | undefined, ref: PolicyRef): boolean =>
      scope !== undefined && policyKey(scope.skipped, ref) !== undefined,
  };
}

/**
 * The pin in force for one package: its subtype layer's pin when it has one,
 * since a subtype pin is more specific, else the flat pin (ADR 0035). Within
 * a scope, a pin on the same spelling wins, then one on the ref's id, then
 * one on a spelling with the same Package identity (ADR 0074).
 */
export function pinFor(
  policy: SelectionPolicy,
  ref: PolicyRef,
  identity: NameIdentity,
): string | undefined {
  const { pinIn } = policyLookups(identity);
  const layer = ref.subtype === undefined ? undefined : policy.bySubtype?.get(ref.subtype);
  return pinIn(layer, ref) ?? pinIn(policy, ref);
}

/**
 * Outdated packages sorted into what will and will not be upgraded, with the
 * reason preserved. Precedence is skip over pin over outdated (`CONTEXT.md`),
 * and each bucket is reported rather than silently dropped so a withheld
 * upgrade is always explainable.
 */
export interface SelectionResult {
  /** Will be upgraded. */
  upgradable: PackageStatus[];
  /** Outdated, but a pin holds them at or below the current version. */
  pinnedBlocked: PackageStatus[];
  /** Excluded by the user entirely; skip wins over pin and over outdated (`CONTEXT.md`). */
  skipped: PackageStatus[];
  /**
   * Outdated with a pin, but latest-vs-pin couldn't be ordered (ADR 0034).
   * Surfaced so the pin isn't a silent no-op; still upgraded (ADR 0023 stays
   * permissive), so the command unions this with `upgradable`.
   */
  pinUnenforceable: PackageStatus[];
  /** updateStatus 'unknown': currency couldn't be determined; never upgraded (ADR 0036). */
  uncheckable: PackageStatus[];
}

/**
 * `null` means "can't order these two" — distinct from 0 ("equal"). It routes
 * a pin to `pinUnenforceable` instead of silently letting the upgrade through
 * as if the ceiling had been honored (ADR 0034).
 */
export type VersionComparator = (a: string, b: string) => -1 | 0 | 1 | null;

/**
 * The default {@link VersionComparator}: semver order, or `null` when either side is not semver. The one comparator, shared with `doctor` so an incomparable pair means the same thing there as in `update` (#147).
 */
export const semverCompare: VersionComparator = (a, b) => {
  // Pins/skips are user-provided and some ecosystems use non-semver strings
  // (brew date versions, mas build IDs, etc.). semver.compare throws on
  // non-semver — guard with semver.valid. Plugins with non-semver versions
  // should provide their own `manifest.compareVersions`.
  if (semver.valid(a) && semver.valid(b)) {
    const result = semver.compare(a, b);
    if (result < 0) return -1;
    if (result > 0) return 1;
    return 0;
  }
  // Can't compare reliably — signal it so the caller surfaces the
  // unenforceable pin rather than treating it as a satisfied ceiling. The
  // upgrade still proceeds (ADR 0023 stays permissive); it's just no longer
  // silent.
  return null;
};

/**
 * Classifies package statuses into the five {@link SelectionResult} buckets,
 * deciding them in this order:
 *  - skipped: the name, its id, or a spelling with the same `identity` is in the flat or subtype skip set (wins over all)
 *  - uncheckable: updateStatus is 'unknown' (ADR 0036)
 *  - pinnedBlocked: outdated, a pin is in force ({@link pinFor}), and `compare` orders latestVersion above it
 *  - pinUnenforceable: outdated, a pin is in force, and `compare` cannot order latestVersion against it (ADR 0034)
 *  - upgradable: outdated, with no pin, no latestVersion, or a latestVersion at or below the pin
 * Any other status lands in none of the buckets. A status sorted by its pin carries it as `pinnedAt`.
 *
 * `identity` is the plugin's Package identity rule, required and passed by the
 * caller: a skip or pin key matches a listed package by the same spelling,
 * then by its id, then by a spelling with the same identity (ADR 0074).
 */
export function resolveSelection(
  statuses: readonly PackageStatus[],
  policy: SelectionPolicy,
  identity: NameIdentity,
  compare: VersionComparator = semverCompare,
): SelectionResult {
  const { skippedIn } = policyLookups(identity);
  const result: SelectionResult = {
    upgradable: [],
    pinnedBlocked: [],
    skipped: [],
    pinUnenforceable: [],
    uncheckable: [],
  };

  for (const status of statuses) {
    const { ref } = status;
    // A subtyped package is governed by the flat scope UNIONED with its
    // subtype layer; a subtype pin is more specific, so it wins over the flat
    // pin for the same name (ADR 0035).
    const layer = ref.subtype !== undefined ? policy.bySubtype?.get(ref.subtype) : undefined;

    if (skippedIn(policy, ref) || skippedIn(layer, ref)) {
      result.skipped.push(status);
      continue;
    }

    // Currency couldn't be determined — surface it, never upgrade it (skip
    // still wins above, per "skip over everything").
    if (status.updateStatus === 'unknown') {
      result.uncheckable.push(status);
      continue;
    }

    if (status.updateStatus !== 'outdated') {
      continue;
    }

    const pin = pinFor(policy, ref, identity);
    if (pin !== undefined && status.latestVersion !== undefined) {
      const cmp = compare(status.latestVersion, pin);
      if (cmp === null) {
        result.pinUnenforceable.push({ ...status, pinnedAt: pin });
      } else if (cmp > 0) {
        result.pinnedBlocked.push({ ...status, pinnedAt: pin });
      } else {
        result.upgradable.push({ ...status, pinnedAt: pin });
      }
      continue;
    }

    result.upgradable.push(status);
  }

  return result;
}
