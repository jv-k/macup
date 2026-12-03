/**
 * One backend's check for the dashboard (ADR 0064, Behaviour): the list
 * operation over the backend (ADR 0054), classified the way the `all`
 * fan-out classifies it. A backend whose `check()` throws
 * `ErrPluginUnavailable` is unavailable, any other error is a failure, and
 * neither stops the checks of the other backends.
 *
 * The check runs with a logger that writes nothing, because a plugin's warning
 * printed to the terminal would draw over the dashboard. What the dashboard
 * shows comes back as data.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { ErrPluginUnavailable } from '../errors';
import { type TrackedStore, listPackages } from '../plugins/operations';
import { errorMessage } from '../plugins/probe';
import type { Logger, PackageStatus, Plugin, PluginContext } from '../plugins/types';

/** Where one backend's check stands. */
export type BackendCheck =
  | { readonly state: 'checking' }
  | { readonly state: 'loaded'; readonly statuses: readonly PackageStatus[] }
  | { readonly state: 'unavailable' | 'failed'; readonly reason: string };

/** A check that has not answered yet. */
export const CHECKING: BackendCheck = { state: 'checking' };

const SILENT: Logger = { info() {}, warn() {}, error() {}, debug() {} };

/**
 * Ask one backend what it has, scoped to what `store` tracks for it. Never
 * throws: every outcome is a {@link BackendCheck}.
 */
export async function checkBackend(
  plugin: Plugin,
  deps: Pick<PluginContext, 'exec' | 'signal'>,
  store: TrackedStore,
): Promise<BackendCheck> {
  try {
    const { statuses } = await listPackages(
      plugin,
      { ...deps, log: SILENT },
      async () => store,
      {},
    );
    return { state: 'loaded', statuses };
  } catch (err) {
    const state = err instanceof ErrPluginUnavailable ? 'unavailable' : 'failed';
    return { state, reason: errorMessage(err) };
  }
}
