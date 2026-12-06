/**
 * The one macOS notification an install, update or outdated run sends when it
 * ends, for a person who is not watching the terminal (#88, ADR 0079).
 *
 * The words come from the report the run already built, so the notification
 * and the report cannot disagree. The notification leaves through
 * `terminal-notifier` when it is on PATH and through `osascript` otherwise,
 * both by way of `ExecRunner`. When neither works, the run prints one hint
 * and goes on: a notification is a courtesy, so it never changes the exit
 * code and never throws.
 *
 * @module
 */

import type { ConfigStore } from '../config/store';
import type { MutationReport } from '../plugins/mutation-report';
import { errorMessage } from '../plugins/probe';
import type { PluginContext } from '../plugins/types';
import type { OutdatedReport } from './outdated';

/** The title every notification carries. */
export const NOTIFICATION_TITLE = 'macup';

/** The hint a run prints once when no notification could be sent. */
export const NOTIFY_HINT =
  'Could not send a notification. Install terminal-notifier (`brew install terminal-notifier`), or allow notifications for Script Editor in System Settings.';

/** How a notification left the machine. */
export type NotifyChannel = 'terminal-notifier' | 'osascript';

// `1 package`, `2 packages`.
function counted(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

/**
 * What an install or update run did, in one line: the packages it changed,
 * the backends they came from, and how many failed. A backend that failed as
 * a whole counts once when none of its packages has an entry of its own, so
 * every failure is counted and none twice.
 */
export function mutationNotificationText(report: MutationReport): string {
  const done = report.mode === 'install' ? 'installed' : 'updated';
  const changed = report.packages.filter((p) => p.outcome === done);
  const backends = new Set(changed.map((p) => p.pluginId)).size;
  const withEntries = new Set(report.packages.map((p) => p.pluginId));
  const failedBackends = report.plugins.filter(
    (p) => p.status === 'failed' && !withEntries.has(p.pluginId),
  ).length;
  const failed = report.packages.filter((p) => p.outcome === 'failed').length + failedBackends;
  const verb = report.mode === 'install' ? 'Installed' : 'Updated';
  return `${verb} ${counted(changed.length, 'package')} across ${counted(backends, 'backend')}. ${failed} failed.`;
}

/**
 * What `outdated` found, in one line: the outdated packages, the backends
 * they sit in, and how many backends could not be checked.
 */
export function outdatedNotificationText(report: OutdatedReport): string {
  const backends = report.plugins.filter((p) => p.outdated.length > 0).length;
  const failed = report.plugins.filter((p) => p.checkFailed).length;
  return `${counted(report.totalOutdated, 'package')} outdated across ${counted(backends, 'backend')}. ${failed} failed.`;
}

// AppleScript string literal: backslashes and double quotes escaped, so the
// message cannot end the string early.
function appleScriptString(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// One attempt through one channel. A spawn that throws counts as a failure,
// not as an error, because nothing about the run depends on it.
async function tryRun(ctx: PluginContext, cmd: string, args: readonly string[]): Promise<boolean> {
  try {
    const result = await ctx.exec.run(cmd, args, { signal: ctx.signal, kind: 'check' });
    return result.exitCode === 0;
  } catch (err) {
    ctx.log.debug(`${cmd} failed: ${errorMessage(err)}`);
    return false;
  }
}

/**
 * Post one notification: through `terminal-notifier` when it is on PATH, and
 * through `osascript` when it is not or when it failed. When neither works,
 * warn once with {@link NOTIFY_HINT}.
 * @returns the channel that worked, or undefined when none did. Never throws.
 */
export async function sendNotification(
  ctx: PluginContext,
  message: string,
): Promise<NotifyChannel | undefined> {
  if (
    ctx.exec.onPath('terminal-notifier') &&
    (await tryRun(ctx, 'terminal-notifier', ['-title', NOTIFICATION_TITLE, '-message', message]))
  ) {
    return 'terminal-notifier';
  }
  const script = `display notification ${appleScriptString(message)} with title ${appleScriptString(NOTIFICATION_TITLE)}`;
  if (await tryRun(ctx, 'osascript', ['-e', script])) return 'osascript';
  ctx.log.warn(NOTIFY_HINT);
  return undefined;
}

/** What decides whether a run that just ended sends its notification. */
export interface NotifyRequest {
  /** `--notify` on the command line. */
  readonly flag: boolean;
  /**
   * Opens the applist, read for `notify: true` only when the flag is off.
   * Absent for a run that names its packages: the applist asks on behalf of
   * the runs over everything tracked or installed, and a one-package install
   * must not open an applist it has no other reason to read.
   */
  readonly getStore?: () => Promise<ConfigStore>;
  /** A dry run is a preview at the terminal, so it sends nothing. */
  readonly dryRun?: boolean;
}

// `notify: true` in the applist. A store that cannot be opened asks for
// nothing: `outdated` reads no applist otherwise, and must not start failing
// on one for the sake of a courtesy. A run that does read it has already
// reported the problem.
async function applistAsks(ctx: PluginContext, getStore?: () => Promise<ConfigStore>) {
  if (!getStore) return false;
  try {
    return (await getStore()).notify();
  } catch (err) {
    ctx.log.debug(`notify: could not read the applist: ${errorMessage(err)}`);
    return false;
  }
}

/**
 * Send the run's notification when `--notify` or the applist asks for one
 * and the run was not a dry run. The message is built only then.
 */
export async function notifyIfAsked(
  ctx: PluginContext,
  request: NotifyRequest,
  message: () => string,
): Promise<void> {
  if (request.dryRun) return;
  if (!request.flag && !(await applistAsks(ctx, request.getStore))) return;
  await sendNotification(ctx, message());
}
