/**
 * Run one command for a dashboard button and never reject (#588). The Star
 * on GitHub button (`star.ts`) and the Copy button's `pbcopy` fallback
 * (`clipboard.ts`) both run through here, so they share one rule for what
 * counts as success and one wording for why a run failed.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import type { ExecRunner } from '../plugins/types';

/** What a run may pass on: the child's stdin, and the signal that stops it on quit. */
export interface RunSettledOptions {
  readonly input?: string;
  readonly signal?: AbortSignal;
}

/** Whether the command succeeded, and why not when it did not. */
export type RunSettledOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/**
 * Run `cmd` through the runner as a query. Exit 0 is success. Otherwise the
 * reason is the trimmed stderr, or "<cmd> exited N" when stderr is empty, and
 * a thrown error becomes its message. Never rejects.
 */
export async function runSettled(
  exec: ExecRunner,
  cmd: string,
  args: readonly string[],
  opts: RunSettledOptions = {},
): Promise<RunSettledOutcome> {
  try {
    const result = await exec.run(cmd, args, {
      kind: 'query',
      ...(opts.input === undefined ? {} : { input: opts.input }),
      ...(opts.signal === undefined ? {} : { signal: opts.signal }),
    });
    if (result.exitCode === 0) return { ok: true };
    return { ok: false, reason: result.stderr.trim() || `${cmd} exited ${result.exitCode}` };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}
