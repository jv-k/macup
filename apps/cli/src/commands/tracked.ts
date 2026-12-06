/**
 * How a verb opens the tracked view, and how it keeps the exit code the view
 * set. The host builds the view's opener (#81); a test's deps block may leave
 * it out, and then a verb reads the literal store. This module holds that
 * fallback, and the exit rule `init` and `diff` share (ADR 0080), so each verb
 * states neither again (#454).
 *
 * @module
 */

import type { AdoptingStore, TrackedOpener, TrackedUse } from '../bundles/tracked-store';
import type { ConfigStore } from '../config/store';
import type { PolicyStore } from '../plugins/operations';

/** What {@link viewOver} reads off a verb's deps. */
export interface ViewDeps {
  /** Lays the adopted bundles over a literal store. Absent, a verb reads the literal store. */
  readonly trackedView?: TrackedOpener;
}

/** What {@link openTracked} reads off a verb's deps. */
export interface OpenTrackedDeps extends ViewDeps {
  readonly getStore: () => Promise<ConfigStore>;
}

/**
 * The tracked view over `literal`, opened for `use`, or `literal` itself when
 * the host built no opener. A caller that also writes keeps `literal` for
 * the writes.
 */
export function viewOver(
  deps: ViewDeps,
  literal: AdoptingStore,
  use: TrackedUse,
): Promise<PolicyStore> {
  return deps.trackedView === undefined ? Promise.resolve(literal) : deps.trackedView(literal, use);
}

/**
 * The store a read or plan path opens: the literal store with the adopted
 * bundles over it, when the host built the view. The applist verbs open
 * `getStore` instead, so they never see a bundle's package as a literal
 * entry.
 */
export function openTracked(deps: OpenTrackedDeps, use: TrackedUse): () => Promise<PolicyStore> {
  return async () => viewOver(deps, await deps.getStore(), use);
}

/**
 * End a verb with `code` unless the run already holds a larger one. The
 * tracked view may have failed the run while it opened (ADR 0080), and a
 * verb that then finds nothing wrong must not undo that.
 */
export function keepExitCode(code: number): void {
  process.exitCode = Math.max(code, Number(process.exitCode ?? 0));
}
