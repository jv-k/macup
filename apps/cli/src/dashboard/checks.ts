/**
 * One backend's check for the dashboard (ADR 0064, Behaviour): the list
 * operation over the backend (ADR 0054), classified the way the `all`
 * fan-out classifies it. A backend whose `check()` throws
 * `ErrPluginUnavailable` is unavailable, any other error is a failure, and
 * neither stops the checks of the other backends.
 *
 * A check that did not load carries its reason as the line a person reads,
 * with no repeated prefix (#328): what happened, then what to do where a
 * person must fix something. The reason names no key, because a key hint
 * shows only in the hint bar and the help (#445, #518). The activity line,
 * the ALL table and the blank panel all draw this one sentence.
 *
 * A loaded check also says which outdated packages `update` would hold back,
 * and why, by the rule `update`, `outdated` and `check` share (#734), so the
 * table draws them as held back and Update all does not count them.
 *
 * Each check has a time limit, in the dashboard alone (#303): 30 seconds, or
 * the longer limit a plugin declares as `checkTimeoutMs` in its manifest, as
 * brew does for `brew outdated` (ADR 0084). A check that runs out of time is
 * timed out, a state of its own apart from failed, because nothing went
 * wrong that a person must fix, and the next check tries it again.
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
import { INSTALL_HINTS, type InstallHint, installWay, unquoted } from '../plugins/install-hints';
import {
  type HeldBackReason,
  type PolicyStore,
  heldBackOf,
  listPackages,
  selectionOf,
} from '../plugins/operations';
import { errorMessage } from '../plugins/probe';
import type { Logger, PackageRef, PackageStatus, Plugin, PluginContext } from '../plugins/types';
import { WINDOW_KEYS } from './keymap';

/** Where one backend's check stands. */
export type BackendCheck =
  | { readonly state: 'checking' }
  | {
      readonly state: 'loaded';
      readonly statuses: readonly PackageStatus[];
      /** Why `update` holds each listed package back, by {@link listedKey}. None held back when absent. */
      readonly heldBack?: ReadonlyMap<string, HeldBackReason>;
    }
  | {
      readonly state: 'unavailable' | 'failed' | 'timed-out';
      /** The line the dashboard draws: what happened, then any fix. Names no key. */
      readonly reason: string;
      /** The backend's own message, as the exit report prints it. */
      readonly detail?: string;
    };

/** A check that answered without loading: unavailable, failed or timed out. */
export type CheckProblem = Extract<BackendCheck, { readonly reason: string }>;

/** Whether `check` answered without loading. */
export const isProblem = (check: BackendCheck): check is CheckProblem =>
  check.state !== 'checking' && check.state !== 'loaded';

/**
 * A listed package's key in a check's {@link BackendCheck} `heldBack`: its kind
 * and its name. One check lists one backend, so the key leaves out the backend
 * that a table row's key starts with.
 */
export const listedKey = (ref: Pick<PackageRef, 'kind' | 'name'>): string =>
  `${ref.kind}:${ref.name}`;

/** Why `update` holds `status` back, by the check that listed it, or undefined when it does not. */
export const heldBackIn = (
  check: BackendCheck,
  status: PackageStatus,
): HeldBackReason | undefined =>
  check.state === 'loaded' ? check.heldBack?.get(listedKey(status.ref)) : undefined;

/** A check that has not answered yet. */
export const CHECKING: BackendCheck = { state: 'checking' };

/** How long a backend's check may take before it is timed out, unless its manifest says otherwise (#303). */
export const CHECK_TIMEOUT_MS = 30_000;

/** How long `plugin`'s check may take, in milliseconds: its manifest's `checkTimeoutMs`, or the default. */
export const checkTimeoutMs = (plugin: Plugin): number =>
  plugin.manifest.checkTimeoutMs ?? CHECK_TIMEOUT_MS;

/** `ms` in whole seconds, as a person reads a time limit. */
const seconds = (ms: number): string => {
  const s = Math.max(1, Math.round(ms / 1000));
  return `${s} ${s === 1 ? 'second' : 'seconds'}`;
};

/** "Install it", then the way to install the command when there is a hint. The dashboard quotes nothing. */
const installIt = (hint: InstallHint | undefined): string =>
  hint === undefined ? 'Install it' : `Install it ${installWay(hint, unquoted)}`;

const SILENT: Logger = { info() {}, warn() {}, error() {}, debug() {} };

/**
 * What a backend's failed check, search or info command says: what happened,
 * then the backend's own message as it gave it, and no key to press. An
 * unavailable backend names the command it misses, read again from `onPath`,
 * how to install it where the hint table says (#739), and that disabling the
 * plugin in Settings stops its checks (ADR 0099).
 */
export function problemText(
  plugin: Plugin,
  err: unknown,
  onPath: (cmd: string) => boolean,
  doing: 'check' | 'search' | 'info' = 'check',
): string {
  const { id, requires } = plugin.manifest;
  if (err instanceof ErrPluginUnavailable) {
    const missing = requires.find((bin) => !onPath(bin));
    const [what, fix] =
      missing === undefined
        ? [`The ${id} plugin is not available (${err.reason}).`, 'Fix that']
        : [`The ${missing} command is not installed.`, installIt(INSTALL_HINTS[missing])];
    return `${what} ${fix}, or disable ${id} in Settings (alt+${WINDOW_KEYS.settings}).`;
  }
  return `The ${id} ${doing} failed. ${errorMessage(err)}`;
}

/**
 * Ask one backend everything it has installed, tracked or not, as
 * `list --all` does (ADR 0073), so the table can show the packages nobody
 * tracks yet (#331). The table marks the tracked rows from the tracked
 * packages it holds, which a track or untrack rewrites without checking the
 * backend again, so the check's own tracked names would be stale by then.
 * The pins and skips `store` holds decide which outdated packages are held
 * back, through `selectionOf` (#734).
 * The check stops after `timeoutMs`, {@link checkTimeoutMs} unless given.
 * Never throws: every outcome is a {@link BackendCheck}.
 */
export async function checkBackend(
  plugin: Plugin,
  deps: Pick<PluginContext, 'exec' | 'signal'>,
  store: PolicyStore,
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
    const heldBack = new Map(
      heldBackOf(selectionOf(plugin, statuses, store)).map((s) => [listedKey(s.ref), s.reason]),
    );
    return { state: 'loaded', statuses, ...(heldBack.size === 0 ? {} : { heldBack }) };
  } catch (err) {
    if (err instanceof ProbeTimeoutError) {
      // No backend message to relay: the time limit is the whole story.
      const reason = `The ${plugin.manifest.id} check took longer than ${seconds(timeoutMs)}.`;
      return { state: 'timed-out', reason };
    }
    const state = err instanceof ErrPluginUnavailable ? 'unavailable' : 'failed';
    const reason = problemText(plugin, err, (cmd) => deps.exec.onPath(cmd));
    return { state, reason, detail: errorMessage(err) };
  }
}
