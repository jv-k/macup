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
 * It plans no mutation and writes nothing: a damaged state file gives no
 * markers and no surplus, and a warning says so. It prints nothing, reads no
 * TTY, and sets no exit code (ADR 0054).
 *
 * @module
 */

import type { RowMarker } from '../plugins/operations';
import type { PackageRef, PackageStatus } from '../plugins/types';
import { moveOf } from './adopted';
import {
  type BundleDeps,
  adoptedWithout,
  identityOf,
  pluginsOf,
  probeTarget,
  resolveRef,
  surplusOf,
} from './machine';
import { bundlePackages, listedRow, refFor } from './package';
import type { BundleSource } from './resolve';
import { type PackageRecord, readState, samePackage, statePath } from './state';
import { damagedStateWarning } from './tracked-store';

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
  /** Present when the bundle moved: `added` since its last-known set, or `removed` from it. */
  readonly marker?: RowMarker;
}

/** One target's rows, and whether it probed. */
export interface DiffTarget {
  /** The plugin id of the bundle target. */
  readonly pluginId: string;
  readonly status: 'ok' | 'unavailable' | 'failed';
  /** Why the target did not probe. */
  readonly reason?: string;
  /** The resolved packages in resolve order, then the removed ones. */
  readonly packages: readonly DiffRow[];
}

/** What {@link diffBundle} returns. */
export interface BundleDiff {
  /** The bundle's name. */
  readonly bundle: string;
  /** The reference as given. */
  readonly ref: string;
  readonly description?: string;
  /** Where the definition came from. */
  readonly source: BundleSource;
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

/**
 * Compare one bundle with the machine. Writes nothing and starts no mutating
 * command.
 * @throws ErrInvalidConfig when the reference does not resolve offline.
 */
export async function diffBundle(ref: string, deps: BundleDeps): Promise<BundleDiff> {
  const plugins = pluginsOf(deps);
  const identity = identityOf(deps);
  const resolved = await resolveRef(deps, ref, { offline: true });
  const read = await readState(statePath(deps.env, deps.home));
  const state = read.status === 'damaged' ? undefined : read.state;
  const portable = resolved.portable;
  const lastKnown =
    state === undefined || portable === undefined ? undefined : state.bundles[portable];

  const rows = bundlePackages(plugins, { flat: resolved.flat });
  const fresh = rows.map((row) => row.record);
  const moved = lastKnown === undefined ? undefined : moveOf(fresh, lastKnown.packages, identity);

  const targets: DiffTarget[] = [];
  for (const plugin of plugins) {
    const id = plugin.manifest.id;
    const targetRows: { ref: PackageRef; marker?: RowMarker }[] = [
      ...rows
        .filter((row) => row.target === id)
        .map(({ ref: pkg, record }) => {
          const added = moved?.added.some((a) => samePackage(a, record, identity));
          return added === true ? { ref: pkg, marker: 'added' as const } : { ref: pkg };
        }),
      ...(moved?.dropped ?? [])
        .filter((r) => r.target === id)
        .map((r) => ({ ref: refFor(plugins, r), marker: 'removed' as const })),
    ];
    if (targetRows.length === 0) continue;
    const probe = await probeTarget(plugin, deps.ctx);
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

  const surplus =
    state === undefined || portable === undefined
      ? []
      : surplusOf(lastKnown, fresh, await adoptedWithout(deps, [ref, portable]), state);
  const damaged = damagedStateWarning({
    state: read.status,
    stateIssues: read.status === 'damaged' ? read.issues : [],
  });
  return {
    bundle: resolved.name,
    ref,
    ...(resolved.body.description === undefined ? {} : { description: resolved.body.description }),
    source: resolved.source,
    targets,
    surplus,
    warnings: [...resolved.warnings, ...(damaged === undefined ? [] : [damaged])],
  };
}
