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
 * Each check has a time limit, in the dashboard alone (#303): 30 seconds, or
 * 90 for brew, whose `brew outdated` asks the network for every formula and
 * cask. A check that runs out of time is timed out, a state of its own apart
 * from failed, because nothing went wrong that a person must fix, and r tries
 * it again.
 *
 * The check runs with a logger that writes nothing, because a plugin's warning
 * printed to the terminal would draw over the dashboard. What the dashboard
 * shows comes back as data.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { ErrPluginUnavailable, ProbeTimeoutError } from '../errors';
import { type TrackedStore, listPackages } from '../plugins/operations';
import { errorMessage } from '../plugins/probe';
import type { Logger, PackageStatus, Plugin, PluginContext } from '../plugins/types';

/** Where one backend's check stands. */
export type BackendCheck =
  | { readonly state: 'checking' }
  | { readonly state: 'loaded'; readonly statuses: readonly PackageStatus[] }
  | {
      readonly state: 'unavailable' | 'failed' | 'timed-out';
      /** The line the dashboard draws: what happened, then what to do. */
      readonly reason: string;
      /** The backend's own message, as the exit report prints it. */
      readonly detail?: string;
    };

/** A check that answered without loading: unavailable, failed or timed out. */
export type CheckProblem = Extract<BackendCheck, { readonly reason: string }>;

/** Whether `check` answered without loading. */
export const isProblem = (check: BackendCheck): check is CheckProblem =>
  check.state !== 'checking' && check.state !== 'loaded';

/** A check that has not answered yet. */
export const CHECKING: BackendCheck = { state: 'checking' };

/** How long a backend's check may take before it is timed out (#303). */
export const CHECK_TIMEOUT_MS = 30_000;

/** The backends whose check may take longer: brew's `brew outdated` asks the network (#303). */
const SLOW_CHECKS: Readonly<Record<string, number>> = { brew: 90_000 };

/** How long `plugin`'s check may take, in milliseconds. */
export const checkTimeoutMs = (plugin: Plugin): number =>
  SLOW_CHECKS[plugin.manifest.id] ?? CHECK_TIMEOUT_MS;

/** `ms` in whole seconds, as a person reads a time limit. */
const seconds = (ms: number): string => {
  const s = Math.max(1, Math.round(ms / 1000));
  return `${s} ${s === 1 ? 'second' : 'seconds'}`;
};

const SILENT: Logger = { info() {}, warn() {}, error() {}, debug() {} };

/**
 * What a backend's failed check or search says: what happened, then what to
 * do, then the backend's own message as it gave it. An unavailable backend
 * names the command it misses, read again from `onPath`, and a backend with
 * no applist key has nothing to remove.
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
    const [what, fix] =
      missing === undefined
        ? [`The ${id} backend is not available (${err.reason}).`, 'Fix that']
        : [`The ${missing} command is not installed.`, 'Install it'];
    const todo =
      configKeys.length === 0
        ? `${fix} to check ${id}.`
        : `${fix}, or remove ${id} from the applist.`;
    return `${what} ${todo}`;
  }
  // What to do comes before the backend's message, so a cut line keeps it.
  const again = doing === 'check' ? ' Press r to check again.' : '';
  return `The ${id} ${doing} failed.${again} ${errorMessage(err)}`;
}

/**
 * Ask one backend everything it has installed, tracked or not, as
 * `list --all` does (ADR 0073), so the table can show the packages nobody
 * tracks yet (#331). The table marks the tracked rows from the tracked
 * packages it holds, which a track or untrack rewrites without checking the
 * backend again, so the check's own tracked names would be stale by then.
 * The check stops after `timeoutMs`, {@link checkTimeoutMs} unless given.
 * Never throws: every outcome is a {@link BackendCheck}.
 */
export async function checkBackend(
  plugin: Plugin,
  deps: Pick<PluginContext, 'exec' | 'signal'>,
  store: TrackedStore,
  timeoutMs: number = checkTimeoutMs(plugin),
): Promise<BackendCheck> {
  try {
    const { statuses } = await listPackages(
      plugin,
      { ...deps, log: SILENT },
      async () => store,
      { showAll: true },
      { timeoutMs },
    );
    return { state: 'loaded', statuses };
  } catch (err) {
    if (err instanceof ProbeTimeoutError) {
      // No backend message to relay: the time limit is the whole story.
      const what = `The ${plugin.manifest.id} check took longer than ${seconds(timeoutMs)}.`;
      return { state: 'timed-out', reason: `${what} Press r to check again.`, detail: what };
    }
    const state = err instanceof ErrPluginUnavailable ? 'unavailable' : 'failed';
    const reason = problemText(plugin, err, (cmd) => deps.exec.onPath(cmd));
    return { state, reason, detail: errorMessage(err) };
  }
}
