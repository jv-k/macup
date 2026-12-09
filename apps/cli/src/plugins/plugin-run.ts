/**
 * What the host knows about one backend at the end of an install or update
 * run: it ran its batch, ran it dry, was unavailable, or failed as a whole.
 * The data the report classifies, and what a Backend batch returns
 * (`runBatch` in `operations.ts`), so it lives in the plugin layer: the
 * command layer imports from this one, never the reverse.
 *
 * @module
 */

import type { MutateFailure } from '../errors';
import type { PackageRef, PackageStatus } from './types';

/** A plugin that ran its batch: what it was asked, its `list()` before and after, and any per-ref failure detail. */
export interface RanPlugin {
  readonly kind: 'ran';
  readonly pluginId: string;
  /** The refs the run asked the plugin to act on; every one gets an entry. */
  readonly refs: readonly PackageRef[];
  /** `list()` before the batch. Install reads it to split installed from already-present; update ignores it. */
  readonly before: readonly PackageStatus[];
  /** `list()` after the batch. Where it has evidence, it is the verdict. */
  readonly after: readonly PackageStatus[];
  /**
   * `ErrMutateFailed.failures` when the batch threw one; absent for a clean
   * batch. A batch that threw without per-ref detail (a bare Error) is handed
   * in as one failure per requested ref, so every ref caught in it is
   * reconciled rather than trusted (ADR 0038 rule 3).
   */
  readonly failures?: readonly MutateFailure[];
}

/**
 * A plugin that ran its batch under a dry run (ADR 0056): no snapshot at
 * either end, since nothing changed for one to show. Reported `ran`, like
 * {@link RanPlugin}.
 */
export interface DryRanPlugin {
  readonly kind: 'dry-ran';
  readonly pluginId: string;
  /** The refs the run would have acted on; every one gets an entry. */
  readonly refs: readonly PackageRef[];
  /** What a ref's call threw anyway, absent when every call returned. */
  readonly failures?: readonly MutateFailure[];
}

/**
 * The {@link DryRanPlugin} for these refs, with `failures` kept off it when
 * none was recorded, so the dry-run callers spell it one way.
 */
export function dryRan(
  pluginId: string,
  refs: readonly PackageRef[],
  failures: readonly MutateFailure[] = [],
): DryRanPlugin {
  return failures.length > 0
    ? { kind: 'dry-ran', pluginId, refs, failures }
    : { kind: 'dry-ran', pluginId, refs };
}

/** A plugin whose `check()` threw `ErrPluginUnavailable`, so none of its refs were attempted. */
export interface UnavailablePlugin {
  readonly kind: 'unavailable';
  readonly pluginId: string;
  /** The refs that would have run. Empty when the run could not even select them (an update's outdated set needs the backend). */
  readonly refs: readonly PackageRef[];
  readonly reason: string;
}

/**
 * A plugin that errored out entirely: its probe threw a real error (not
 * `ErrPluginUnavailable`) or timed out, or its listing after the batch could
 * not be taken. A real failure rather than a fact about the machine, so
 * unlike {@link UnavailablePlugin} it forces a non-zero exit even when it
 * left no per-package entry to count (#164, the gap ADR 0052 names).
 */
export interface FailedPlugin {
  readonly kind: 'failed';
  readonly pluginId: string;
  /** The refs it was asked to act on, each reported `failed`. Empty when the error came before they could be selected. */
  readonly refs: readonly PackageRef[];
  readonly reason: string;
  /** The per-ref detail the batch recorded before the backend failed as a whole (ADR 0052 rule 2); a ref without one carries `reason`. */
  readonly failures?: readonly MutateFailure[];
}

/** Why a disabled plugin's packages were left alone, as a report says it (ADR 0099). */
export const DISABLED_REASON = 'the plugin is disabled';

/**
 * A plugin the applist disables, so none of its refs were attempted and it was
 * never probed (ADR 0099). A person's own choice: it never forces a non-zero
 * exit.
 */
export interface DisabledPlugin {
  readonly kind: 'disabled';
  readonly pluginId: string;
  /** Its tracked refs the run would have acted on, read from the applist alone. */
  readonly refs: readonly PackageRef[];
  readonly reason: typeof DISABLED_REASON;
}

/** What the caller knows about one plugin at the end of the run. */
export type PluginRun =
  | RanPlugin
  | DryRanPlugin
  | UnavailablePlugin
  | FailedPlugin
  | DisabledPlugin;

/** One package an update held back before the batch because its app is open (ADR 0077). */
export interface DeferredPackage {
  readonly pluginId: string;
  readonly ref: PackageRef;
}
