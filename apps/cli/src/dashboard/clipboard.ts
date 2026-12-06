/**
 * Copy to clipboard, for the finished Update window (#446). OSC 52 comes
 * first: the terminal puts the text on the clipboard, so it works over SSH
 * and runs nothing. A terminal that does not take OSC 52, such as Apple's
 * Terminal, gets `pbcopy` through the {@link ExecRunner}, so the copy has the
 * runner's logging and the hermetic tests can see it.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import type { ExecRunner } from '../plugins/types';

/** What a copy needs: the terminal's OSC 52 write, and the runner for the fallback. */
export interface ClipboardDeps {
  /** Write `text` through OSC 52. False when the terminal does not take it. */
  readonly osc52: (text: string) => boolean;
  readonly exec: ExecRunner;
  readonly signal?: AbortSignal;
}

/** How a copy went: through the terminal, through `pbcopy`, or not at all, and why. */
export type CopyOutcome =
  | { readonly via: 'osc52' | 'pbcopy' }
  | { readonly via: 'none'; readonly reason: string };

/** Put `text` on the clipboard: OSC 52, else `pbcopy`. Never rejects. */
export async function copyText(text: string, deps: ClipboardDeps): Promise<CopyOutcome> {
  if (deps.osc52(text)) return { via: 'osc52' };
  try {
    const result = await deps.exec.run('pbcopy', [], {
      input: text,
      kind: 'query',
      ...(deps.signal === undefined ? {} : { signal: deps.signal }),
    });
    if (result.exitCode === 0) return { via: 'pbcopy' };
    return { via: 'none', reason: result.stderr.trim() || `pbcopy exited ${result.exitCode}` };
  } catch (err) {
    return { via: 'none', reason: err instanceof Error ? err.message : String(err) };
  }
}
