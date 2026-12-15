/**
 * Elevation in the dashboard (ADR 0040, ADR 0107). The one password check
 * asks in a macOS dialog when it can: `sudo -A -v` with an askpass helper,
 * and the renderer stays on the screen. Otherwise sudo reads the password
 * from the terminal, which the dashboard owns, so {@link authorizeOnNormalScreen}
 * suspends the renderer, runs `sudo -v` on the normal screen, and resumes it,
 * whatever sudo said. A verb no backend declares in `elevates` never asks,
 * and nor does one sudo already holds credentials for.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { type Askpass, sudoPrompt } from '../exec/askpass';
import { type Elevation, authorizeRun, elevating, refusalReason } from '../plugins/elevation';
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
  /**
   * Writes the askpass helper for a dialog prompt (ADR 0107). Absent, the
   * password is asked on the normal screen.
   */
  readonly askpass?: () => Promise<Askpass>;
}

// The line that says why macup needs the password, in the dialog or above
// sudo's prompt. An update by the system plugin alone reads as the system.
// Its other verbs name the plugin, so installing one macOS update does not
// read as installing the system, and the rest name their plugins.
function reasonLine(needs: readonly Plugin[], verb: ElevatableOperation): string {
  const ids = needs.map((p) => p.manifest.id).join(', ');
  const what =
    ids === 'system'
      ? verb === 'update'
        ? 'the system'
        : 'with the system plugin'
      : `with ${ids}`;
  return `To ${DOING[verb]} ${what}, please enter your password.`;
}

// `sudo -A -v`: sudo runs the helper, which shows the dialog, and caches the
// credential against the dashboard's terminal, where the later `sudo -n`
// commands find it. A cancelled dialog is a refusal like any other.
async function authorizeInDialog(
  askpass: () => Promise<Askpass>,
  line: string,
  deps: ElevateDeps,
): Promise<Elevation> {
  const helper = await askpass();
  try {
    const r = await deps.exec.run('sudo', ['-A', '-v', '-p', sudoPrompt(line)], {
      signal: deps.signal,
      kind: 'check',
      env: { SUDO_ASKPASS: helper.path },
    });
    return r.exitCode === 0 ? { granted: true } : { granted: false, reason: refusalReason(r) };
  } finally {
    await helper.dispose();
  }
}

/**
 * The verb's one pre-authorization (`authorizeRun`) when any of `plugins`
 * declares `verb` in `elevates`. The never-prompting `sudo -n -v` goes
 * first, so cached credentials keep the dashboard on screen. Then, with an
 * askpass helper, a dialog asks for the password and the dashboard stays on
 * screen. Without one, the renderer suspends, a line says why, `sudo -v` asks
 * for the password on the normal screen, and the renderer resumes.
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
  const line = reasonLine(needs, verb);
  if (deps.askpass) return authorizeInDialog(deps.askpass, line, deps);
  await screen.suspend();
  try {
    deps.print(line);
    return await run(true);
  } finally {
    await screen.resume();
  }
}
