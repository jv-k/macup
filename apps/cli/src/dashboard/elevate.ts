/**
 * Elevation in the dashboard (ADR 0040). sudo reads the password from the
 * terminal, and the dashboard owns the terminal, so the renderer steps off
 * the screen first: {@link authorizeOnNormalScreen} suspends it, runs the
 * one `sudo -v` on the normal screen, and resumes it, whatever sudo said.
 * A verb no backend declares in `elevates` never leaves the dashboard, and
 * nor does one sudo already holds credentials for.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { type Elevation, authorizeRun, elevating } from '../plugins/elevation';
import type { ElevatableOperation, ExecRunner, Plugin } from '../plugins/types';

/** Each operation's verb, as the line above sudo's prompt says it. */
const DOING: Readonly<Record<ElevatableOperation, string>> = {
  install: 'install',
  update: 'update',
  uninstall: 'remove',
};

/** What the dashboard draws on: the OpenTUI renderer, which can leave the terminal and come back. */
export interface Screen {
  suspend(): Promise<void>;
  resume(): Promise<void>;
}

/** What one {@link authorizeOnNormalScreen} call runs with. */
export interface ElevateDeps {
  readonly exec: ExecRunner;
  readonly signal: AbortSignal;
  /** Writes one line to the normal screen, above sudo's prompt. */
  readonly print: (text: string) => void;
}

/**
 * The verb's one pre-authorization (`authorizeRun`) when any of `plugins`
 * declares `verb` in `elevates`. The never-prompting `sudo -n -v` goes
 * first, so cached credentials keep the dashboard on screen. Otherwise the
 * renderer suspends, a line says why, `sudo -v` asks for the password on the
 * normal screen, and the renderer resumes.
 * @returns undefined when no plugin needs root for `verb`, so nothing was asked.
 */
export async function authorizeOnNormalScreen(
  screen: Screen,
  plugins: readonly Plugin[],
  verb: ElevatableOperation,
  deps: ElevateDeps,
): Promise<Elevation | undefined> {
  const needs = elevating(plugins, verb);
  if (needs.length === 0) return undefined;
  const run = (interactive: boolean) =>
    authorizeRun(needs, verb, deps.exec, { dryRun: false, interactive, signal: deps.signal });
  const cached = await run(false);
  if (cached?.granted) return cached;
  await screen.suspend();
  try {
    const ids = needs.map((p) => p.manifest.id).join(', ');
    // An update by the system plugin alone reads as the system. Its other
    // verbs name the plugin, so installing one macOS update does not read as
    // installing the system, and the rest name their plugins.
    const what =
      ids === 'system'
        ? verb === 'update'
          ? 'the system'
          : 'with the system plugin'
        : `with ${ids}`;
    deps.print(`To ${DOING[verb]} ${what}, please enter your password.`);
    return await run(true);
  } finally {
    await screen.resume();
  }
}
