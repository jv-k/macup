/**
 * The bounded name lookup the zsh, bash and fish scripts run at TAB time
 * (#347, #400).
 *
 * macOS ships no `timeout` command, so the bound is a POSIX sh script each
 * generator embeds as one `/bin/sh -c '...'` call: `macup` runs in the
 * background into a temporary file, a watchdog kills it after
 * {@link LOOKUP_BOUND_SECONDS}, and the file is printed only when the call
 * exits zero. A slow or failed call therefore offers nothing, and its stderr
 * goes nowhere, so nothing prints over the prompt. Running it under `sh`
 * rather than the user's shell also keeps the background jobs out of the
 * interactive shell's job table, so no job notice reaches the terminal.
 *
 * @module
 */

import type { NameLookup } from '../cli/surface';

/** How long TAB waits for a name lookup before it offers nothing. */
export const LOOKUP_BOUND_SECONDS = 2;

/**
 * The shell command that prints what `macup <lookup.argv>` prints, or nothing
 * when the call fails or takes longer than {@link LOOKUP_BOUND_SECONDS}. The
 * script holds no single quote, so every shell takes it in one single-quoted
 * word.
 */
export function boundedLookup(lookup: NameLookup): string {
  const script = [
    'f=$(mktemp) || exit 0',
    `macup ${lookup.argv.join(' ')} >"$f" 2>/dev/null & p=$!`,
    `(sleep ${LOOKUP_BOUND_SECONDS}; kill $p) >/dev/null 2>&1 & w=$!`,
    'if wait $p; then cat "$f"; fi',
    'kill $w 2>/dev/null',
    'rm -f "$f"',
  ].join('; ');
  return `/bin/sh -c '${script}' 2>/dev/null`;
}
