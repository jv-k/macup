/**
 * The About window's Star on GitHub button (#564): it opens macup's page on
 * GitHub in the browser with `open`, through the {@link ExecRunner}, so the
 * call has the runner's logging and the hermetic tests can see it. This is
 * the only place macup asks for a star.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import type { ExecRunner } from '../plugins/types';

/** macup's page on GitHub, which the button opens. */
export const GITHUB_URL = 'https://github.com/jv-k/macup';

/** What opening the page needs: the runner, and the signal that stops it on quit. */
export interface StarDeps {
  readonly exec: ExecRunner;
  readonly signal?: AbortSignal;
}

/** Whether the page opened, and why not when it did not. */
export type StarOutcome =
  | { readonly opened: true }
  | { readonly opened: false; readonly reason: string };

/** Open macup's GitHub page in the browser. Never rejects. */
export async function openGitHub(deps: StarDeps): Promise<StarOutcome> {
  try {
    const result = await deps.exec.run('open', [GITHUB_URL], {
      kind: 'query',
      ...(deps.signal === undefined ? {} : { signal: deps.signal }),
    });
    if (result.exitCode === 0) return { opened: true };
    return { opened: false, reason: result.stderr.trim() || `open exited ${result.exitCode}` };
  } catch (err) {
    return { opened: false, reason: err instanceof Error ? err.message : String(err) };
  }
}
