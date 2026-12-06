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
import { runSettled } from './run-settled';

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
  const run = await runSettled(deps.exec, 'open', [GITHUB_URL], {
    ...(deps.signal === undefined ? {} : { signal: deps.signal }),
  });
  return run.ok ? { opened: true } : { opened: false, reason: run.reason };
}
