/**
 * The command-line half of deferring an update while its app is open (#254,
 * ADR 0077): the spinner around the check, and what `--no-defer` does with
 * the open apps it finds. The operations in `plugins/open-apps.ts` decide
 * and act; this module is where a person is asked, and told.
 *
 * Shared by single-plugin `update` and `all update`, so the two cannot ask
 * differently.
 *
 * @module
 */

import {
  type AppTarget,
  type OpenApp,
  type QuitOptions,
  appName,
  findOpenApps,
  quitApps,
  quitArgs,
} from '../plugins/open-apps';
import type { PluginContext } from '../plugins/types';
import * as log from '../ui/log';
import { confirm, isCancel } from '../ui/prompt';
import { type SpinnerDeps, withSpinner } from './spinner';

/** Where `--no-defer` asks its one question, injected so a test can be the terminal. */
export interface Asker {
  /** Whether a person is there to answer: stdin and stdout are both a terminal. */
  isTerminal(): boolean;
  /** Ask a yes/no question. A cancel is a no. */
  confirm(message: string): Promise<boolean>;
}

/** The real terminal, through macup's confirm. The default answer is no: macup quits nothing unasked. */
export const TERMINAL_ASKER: Asker = {
  isTerminal: () => process.stdin.isTTY === true && process.stdout.isTTY === true,
  confirm: async (message) => {
    const answer = await confirm({ message, initialValue: false });
    return !isCancel(answer) && answer === true;
  },
};

/**
 * The packages among `targets` whose app is open, behind a spinner. No
 * spinner and no call at all when no target can name an app, so an update
 * of npm globals prints nothing new.
 */
export async function checkOpenApps(
  spinner: SpinnerDeps,
  ctx: PluginContext,
  targets: readonly AppTarget[],
): Promise<OpenApp[]> {
  if (!targets.some((t) => t.plugin.appBundles && t.refs.length > 0)) return [];
  return withSpinner(spinner, 'Checking for open apps…', () => findOpenApps(targets, ctx));
}

/** How one {@link offerQuit} call runs. */
export interface OfferQuitOptions {
  readonly ctx: PluginContext;
  readonly printHuman: (text: string) => void;
  /** The terminal to ask; {@link TERMINAL_ASKER} by default. */
  readonly ask?: Asker;
  /** `--yes`: ask nothing, so quit nothing. */
  readonly yes: boolean;
  readonly dryRun: boolean;
  /** The quit loop's timing; its defaults otherwise. */
  readonly quit?: QuitOptions;
}

/**
 * What `--no-defer` does with the open apps before the update runs over
 * them. With no terminal, or under `--yes`, it quits nothing, because macup
 * never quits an app without a yes from a person. Otherwise a dry run prints
 * each quit command and runs none, and a real run lists the apps and asks once:
 * on yes it quits them and names any that outlast the wait, on no it leaves
 * them open. Either way the caller updates every package afterwards.
 */
export async function offerQuit(open: readonly OpenApp[], opts: OfferQuitOptions): Promise<void> {
  if (open.length === 0) return;
  const { ctx, printHuman, ask = TERMINAL_ASKER } = opts;
  // The gate comes first, so a dry run previews only the quits a real run
  // could ask for.
  if (opts.yes || !ask.isTerminal()) return;
  if (opts.dryRun) {
    for (const app of open) ctx.log.info(`[dry-run] osascript -e '${quitArgs(app)[1]}'`);
    return;
  }

  printHuman(log.info('These apps are open, and their update replaces them:'));
  for (const app of open) printHuman(`  ${appName(app)} (${app.pluginId} ${app.ref.name})`);
  const them = open.length === 1 ? appName(open[0] as OpenApp) : `these ${open.length} apps`;
  if (!(await ask.confirm(`Quit ${them} before the update? macup does not reopen them.`))) return;

  for (const app of await quitApps(ctx, open, opts.quit)) {
    printHuman(log.warning(`${appName(app)} did not quit in time. Updating it while it is open.`));
  }
}
