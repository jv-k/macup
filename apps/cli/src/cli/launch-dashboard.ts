/**
 * The one way the command line opens the Dashboard: bare `macup` and
 * `macup setup` both come through here (ADR 0064, #674).
 *
 * The import is dynamic so no verb loads OpenTUI or its native library.
 * OpenTUI runs only under Bun: the compiled binary carries it (ADR 0065), and
 * `pnpm dev` runs the source under it.
 *
 * @module
 */

import { MacupError } from '../errors';
import type { CliDeps } from './types';

/** How the Dashboard opens. @see {@link launchDashboard} */
export interface LaunchOptions {
  /**
   * Open the first-run wizard over it whatever is on disk, as `macup setup`
   * does (#674). Without it the wizard opens only when the default applist
   * is missing.
   */
  readonly setup?: boolean;
}

/**
 * Open the Dashboard and resolve when the person quits. The caller has
 * already checked that stdin and stdout are a terminal.
 * @throws {MacupError} When the run is not under Bun, the only runtime OpenTUI draws in.
 */
export async function launchDashboard(deps: CliDeps, options?: LaunchOptions): Promise<void> {
  if (!process.versions.bun) {
    throw new MacupError(
      'the dashboard needs Bun: run the compiled macup binary, or run the source with `bun`',
    );
  }
  const { openDashboard } = await import('../dashboard/open');
  await openDashboard(deps, options);
}
