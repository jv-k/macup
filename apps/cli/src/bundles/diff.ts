/**
 * The operation behind `bundle diff`: the status view of one bundle, which is
 * `macup list` scoped to what the bundle resolves to (ADR 0063, ADR 0082
 * decision 8).
 *
 * It resolves offline, as every verb but install, update and fetch does
 * (ADR 0082 decision 5), and probes each target the bundle names once. Each
 * package is installed, outdated or missing, or unknown when its target did
 * not probe. When the bundle moved since its last-known set, a package it
 * gained is marked `added`, and a package it dropped gets a row of its own
 * marked `removed`. The surplus, what `bundle update --prune` would take, is
 * named apart (ADR 0063).
 *
 * An adopted bundle that does not resolve offline is Dangling: its
 * last-known set stands in, with no markers and no surplus, as it does for
 * every other reader. With no last-known set it has no rows.
 *
 * It plans no mutation and writes nothing: a damaged state file gives no
 * markers and no surplus, and a warning says so. It prints nothing, reads no
 * TTY, and sets no exit code (ADR 0054).
 *
 * @module
 */

import { ErrInvalidConfig } from '../errors';
import type { RowMarker } from '../plugins/operations';
import type { PackageRef, PackageStatus, Plugin } from '../plugins/types';
import {
  type AdoptedBundle,
  type AdoptedSet,
  adoptedEntryOf,
  freshMove,
  freshSurplus,
  spellingsOf,
} from './adopted';
import {
  type BundleDeps,
  identityOf,
  openAdoptedFor,
  pluginsOf,
  probeUnlessDisabled,
  resolveRef,
} from './machine';
import { bundlePackages, listedRow, refFor } from './package';
import type { BundleSource, ResolvedBundle } from './resolve';
import { type PackageRecord, samePackage } from './state';
import { damagedStateWarning, danglingWarning } from './tracked-store';

/** Where one package stands on this machine. `unknown` when its target did not probe. */
export type DiffState = 'installed' | 'outdated' | 'missing' | 'unknown';

/** One row of a bundle diff. */
export interface DiffRow {
  /** The ref the target's plugin lists it by. */
  readonly ref: PackageRef;
  readonly state: DiffState;
  /** The version on disk, when the backend reports one. */
  readonly installedVersion?: string;
  /** The version the backend offers, for an outdated package. */
  readonly latestVersion?: string;
  /** Present when the bundle moved: `added` since its last-known set, or `removed` from it. Never on a Dangling bundle's rows. */
  readonly marker?: RowMarker;
}

/** One target's rows, and whether it probed. */
export interface DiffTarget {
  /** The plugin id of the bundle target. */
  readonly pluginId: string;
  readonly status: 'ok' | 'unavailable' | 'failed' | 'disabled';
  /** Why the target did not probe, or that the applist disables it (ADR 0099). */
  readonly reason?: string;
  /** The resolved packages in resolve order, then the removed ones. */
  readonly packages: readonly DiffRow[];
}

/**
 * The exit code a bundle diff earns: 1 for a Dangling bundle with no
 * last-known set, which `doctor` reports as an error, else 0.
 */
export function diffExitCode(diff: BundleDiff): 0 | 1 {
  return diff.dangling !== undefined && diff.dangling.lastKnownAt === undefined ? 1 : 0;
}

/** What {@link diffBundle} returns. */
export interface BundleDiff {
  /** The bundle's name. */
  readonly bundle: string;
  /** The reference as given. */
  readonly ref: string;
  readonly description?: string;
  /** Where the definition came from. Absent when the bundle is Dangling. */
  readonly source?: BundleSource;
  /**
   * Present when the bundle is adopted and does not resolve offline: why, and
   * when its last-known set, which the rows show, was resolved. No
   * `lastKnownAt` means this machine has no last-known set for it, and no rows.
   */
  readonly dangling?: { readonly reason: string; readonly lastKnownAt?: string };
  /** One entry per target with a row, in registry order. */
  readonly targets: readonly DiffTarget[];
  /** The surplus, which text names "No longer listed": what `bundle update --prune` would take (ADR 0063). */
  readonly surplus: readonly PackageRecord[];
  /** The resolve warnings, and the damaged-state line. */
  readonly warnings: readonly string[];
}

function rowState(status: PackageStatus | undefined): DiffState {
  if (status?.installed !== true) return 'missing';
  return status.updateStatus === 'outdated' ? 'outdated' : 'installed';
}

// A row from its target's listing, or `unknown` when the target did not
// probe and there is no listing to read.
function diffRow(
  ref: PackageRef,
  marker: RowMarker | undefined,
  listing: { readonly status: PackageStatus | undefined } | undefined,
): DiffRow {
  const status = listing?.status;
  const state = listing === undefined ? 'unknown' : rowState(status);
  return {
    ref,
    state,
    ...(state !== 'missing' && status?.installedVersion !== undefined
      ? { installedVersion: status.installedVersion }
      : {}),
    ...(state === 'outdated' && status?.latestVersion !== undefined
      ? { latestVersion: status.latestVersion }
      : {}),
    ...(marker === undefined ? {} : { marker }),
  };
}

// One row to show before its target probes: the ref, and its marker when the
// bundle moved.
interface PendingRow {
  readonly target: string;
  readonly ref: PackageRef;
  readonly marker?: RowMarker;
}

// Probe each target with a row once, in registry order, and read each row
// from its target's listing.
async function diffTargets(
  plugins: readonly Plugin[],
  pending: readonly PendingRow[],
  deps: BundleDeps,
): Promise<DiffTarget[]> {
  const targets: DiffTarget[] = [];
  for (const plugin of plugins) {
    const id = plugin.manifest.id;
    const targetRows = pending.filter((row) => row.target === id);
    if (targetRows.length === 0) continue;
    const probe = await probeUnlessDisabled(plugin, deps);
    if (probe.status !== 'ok') {
      targets.push({
        pluginId: id,
        status: probe.status,
        reason: probe.reason,
        packages: targetRows.map((r) => diffRow(r.ref, r.marker, undefined)),
      });
      continue;
    }
    targets.push({
      pluginId: id,
      status: 'ok',
      packages: targetRows.map((r) =>
        diffRow(r.ref, r.marker, { status: listedRow(probe.statuses, plugin, r.ref) }),
      ),
    });
  }
  return targets;
}

/** An adopted bundle that did not resolve, and why. */
type DanglingBundle = AdoptedBundle & { readonly dangling: string };

function isDangling(bundle: AdoptedBundle | undefined): bundle is DanglingBundle {
  return bundle?.dangling !== undefined;
}

// A Dangling adopted bundle: its last-known packages with no markers, or no
// rows when there is no last-known set, and the line the resolve warnings
// give it (ADR 0082 decision 5). A damaged state file gives the damaged-state
// line in its place, as it does there (ADR 0080).
async function danglingDiff(
  ref: string,
  bundle: DanglingBundle,
  set: AdoptedSet,
  deps: BundleDeps,
): Promise<BundleDiff> {
  const plugins = pluginsOf(deps);
  const { lastKnown } = bundle;
  const rows = lastKnown === undefined ? [] : bundlePackages(plugins, { lastKnown });
  const warning = damagedStateWarning(set) ?? danglingWarning(bundle);
  return {
    bundle: bundle.ref,
    ref,
    dangling: {
      reason: bundle.dangling,
      ...(lastKnown === undefined ? {} : { lastKnownAt: lastKnown.resolvedAt }),
    },
    targets: await diffTargets(plugins, rows, deps),
    surplus: [],
    warnings: warning === undefined ? [] : [warning],
  };
}

/**
 * Compare one bundle with the machine. Writes nothing and starts no mutating
 * command. A Dangling adopted bundle reads as its last-known set.
 * @throws ErrInvalidConfig when the reference does not resolve offline and is not adopted.
 */
export async function diffBundle(ref: string, deps: BundleDeps): Promise<BundleDiff> {
  const plugins = pluginsOf(deps);
  const identity = identityOf(deps);
  let resolved: ResolvedBundle;
  try {
    resolved = await resolveRef(deps, ref, { offline: true });
  } catch (err) {
    if (!(err instanceof ErrInvalidConfig)) throw err;
    // A Dangling bundle has no resolution to give a portable identity, so the
    // set is asked by the reference as given, the spelling `bundles:` holds.
    const set = await openAdoptedFor(deps);
    const adopted = adoptedEntryOf(set, [ref]);
    if (!isDangling(adopted)) throw err;
    return danglingDiff(ref, adopted, set, deps);
  }
  const set = await openAdoptedFor(deps);
  // A path reference is never tracked, so it has no last-known set to move from (ADR 0041).
  const spellings = resolved.portable === undefined ? [] : spellingsOf(ref, resolved.portable);

  const rows = bundlePackages(plugins, { contents: resolved.contents });
  const fresh = rows.map((row) => row.record);
  const moved = freshMove(set, spellings, fresh);
  const pending: PendingRow[] = [
    ...rows.map(({ target, ref: pkg, record }) =>
      moved?.added.some((a) => samePackage(a, record, identity)) === true
        ? { target, ref: pkg, marker: 'added' as const }
        : { target, ref: pkg },
    ),
    ...(moved?.dropped ?? []).map((r) => ({
      target: r.target,
      ref: refFor(plugins, r),
      marker: 'removed' as const,
    })),
  ];

  const surplus = freshSurplus(set, spellings, fresh);
  const damaged = damagedStateWarning(set);
  return {
    bundle: resolved.name,
    ref,
    ...(resolved.body.description === undefined ? {} : { description: resolved.body.description }),
    source: resolved.source,
    targets: await diffTargets(plugins, pending, deps),
    surplus,
    warnings: [...resolved.warnings, ...(damaged === undefined ? [] : [damaged])],
  };
}
