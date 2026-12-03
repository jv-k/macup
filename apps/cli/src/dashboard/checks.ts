/**
 * One backend's check for the dashboard (ADR 0064, Behaviour): the list
 * operation over the backend (ADR 0054), classified the way the `all`
 * fan-out classifies it. A backend whose `check()` throws
 * `ErrPluginUnavailable` is unavailable, any other error is a failure, and
 * neither stops the checks of the other backends.
 *
 * A check that did not load carries its reason as the line a person reads:
 * what happened, then what to do, with no repeated prefix (#328).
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

/** `text` with a capital first, for the start of a line. */
export const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** `text` as a sentence: a capital first and a full stop last, unless it ends in one already. */
export function sentence(text: string): string {
  const capped = capital(text.trim());
  return capped === '' || /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

/** What to do about a failed check, while the dashboard is open to do it. */
export const CHECK_AGAIN = 'Press r to check again.';

/**
 * What a backend's failed check or search says: what happened, then what to
 * do, then the backend's own message. An unavailable backend names the
 * command it misses, read again from `onPath`, and a backend with no applist
 * key has nothing to remove.
 */
export function problemText(
  plugin: Plugin,
  err: unknown,
  onPath: (cmd: string) => boolean,
  doing: 'check' | 'search' = 'check',
): string {
  const { id, requires, configKeys } = plugin.manifest;
  if (err instanceof ErrPluginUnavailable) {
    const missing = requires.find((bin) => !onPath(bin));
    if (missing === undefined) return `The ${id} backend is not available. ${sentence(err.reason)}`;
    const todo =
      configKeys.length === 0
        ? `Install it to check ${id}.`
        : `Install it, or remove ${id} from the applist.`;
    return `The ${missing} command is not installed. ${todo}`;
  }
  // What to do comes before the backend's message, so a cut line keeps it.
  const again = doing === 'check' ? ` ${CHECK_AGAIN}` : '';
  return `The ${id} ${doing} failed.${again} ${sentence(errorMessage(err))}`;
}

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
    return { state, reason: problemText(plugin, err, (cmd) => deps.exec.onPath(cmd)) };
  }
}
