/**
 * `macup setup`: open the first-run wizard over the Dashboard on a machine
 * that may already have an applist (#509, #674, ADR 0096). Its scan merges
 * what it finds into the applist as `init` does, and never prunes. No
 * Dashboard key opens the wizard: this command is the way back to it.
 *
 * The wizard needs a person at a terminal. A pipe gets a usage error rather
 * than the hint bare `macup` prints, because it asked for the wizard by name.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { launchDashboard } from '../cli/launch-dashboard';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps } from '../cli/types';
import { ErrUsage } from '../errors';

/**
 * Open the Dashboard with the wizard on top.
 * @throws {ErrUsage} When stdin or stdout is not a terminal.
 * @throws {MacupError} When the run is not under Bun.
 */
export async function runSetup(deps: CliDeps): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new ErrUsage(
      '`macup setup` needs a terminal. In a script, run `macup init` to track what is installed.',
    );
  }
  await launchDashboard(deps, { setup: true });
}

/** `macup setup`. */
export function buildSetupCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('setup'),
    run: () => runSetup(deps),
  });
}
