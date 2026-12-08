/**
 * macup's own update in the Dashboard (ADR 0098): what the top bar's orange
 * button reads and says. The Dashboard asks once, as it opens, whether a
 * newer macup is out, through the read-only check `macup self-update --check`
 * runs (ADR 0069). The button shows only when one is. Its press asks first,
 * then the session runs the self-update in the Update window, and the copy
 * that is running stays the old one until the person opens macup again.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { type SelfUpdateResult, routeLabel } from '../commands/self-update';
import { GLYPHS } from '../ui/theme';

/** A newer macup that this copy can update to. */
export interface MacupUpdate {
  /** The running version. */
  readonly current: string;
  /** The newest published version. */
  readonly latest: string;
  /** What installs it, as prose: `Homebrew`, or `release binary`. */
  readonly via: string;
  /** Whether macup replaces its own file, as it does a release binary no manager owns. */
  readonly inPlace: boolean;
}

/** The top bar button's word. */
export const SELF_UPDATE_LABEL = 'Update macup';

/**
 * Ask whether a newer macup is out. `check` is the read-only self-update
 * check. Never rejects: a copy nothing can update, as a source checkout is,
 * a machine with no network and a check that fails all answer undefined, so
 * the button stays hidden and the Dashboard says nothing.
 */
export async function newerMacup(
  check: () => Promise<SelfUpdateResult>,
): Promise<MacupUpdate | undefined> {
  try {
    const result = await check();
    if (result.status !== 'available') return undefined;
    return {
      current: result.current,
      latest: result.latest,
      via: routeLabel(result.channel),
      inPlace: result.channel === 'binary',
    };
  } catch {
    return undefined;
  }
}

/** The versions an update moves between, as `1.2.0 → 1.3.0`. */
export const versionRange = (update: Pick<MacupUpdate, 'current' | 'latest'>): string =>
  `${update.current} ${GLYPHS.arrow} ${update.latest}`;

/** How the update is installed, as the dialog and the result say it. */
const how = (update: Pick<MacupUpdate, 'via' | 'inPlace'>): string =>
  update.inPlace ? 'in place of this binary' : `with ${update.via}`;

/** What the confirm dialog says: its question, then the lines under it. */
export function selfUpdateQuestion(update: MacupUpdate): {
  readonly question: string;
  readonly lines: readonly string[];
} {
  return {
    question: `Update macup ${versionRange(update)}?`,
    lines: [
      `macup installs it ${how(update)}.`,
      'This Dashboard stays on the old version until you quit and open macup again.',
    ],
  };
}

/**
 * What the Update window says a self-update did: the line, and whether it
 * changed macup. An update reads `Updated: macup …`, so the window's Summary
 * counts it under `Updated`.
 */
export function selfUpdateSaid(result: SelfUpdateResult): {
  readonly updated: boolean;
  readonly text: string;
} {
  if (result.status === 'updated') {
    const via = routeLabel(result.channel);
    const done = how({ via, inPlace: result.channel === 'binary' });
    return {
      updated: true,
      text: `Updated: macup ${versionRange(result)} ${done}. Quit and open macup again to use it.`,
    };
  }
  if (result.status === 'dry-run') return { updated: false, text: result.commands.join('\n') };
  return { updated: false, text: `macup ${result.current} is the latest version.` };
}
