/**
 * Runtime predicates resolved against the live process. Centralised so
 * that color/TTY/env decisions have one definition and consumers can't
 * drift apart over time. Each function reads on demand — no module-load
 * caching — so the answer reflects the *current* state at call time
 * (important when stdout is redirected after import, e.g. in tests).
 *
 * Add an override mechanism here when the first runtime flag (`--no-color`,
 * `--force-color`, etc.) lands. For now the predicates are pure reads.
 *
 * @module
 */

import { DEFAULT_PILLS, type PillStyle } from './ui/theme';

/** Whether to emit ANSI: honours `NO_COLOR` and a non-TTY stdout, so piped output is plain without a flag. */
export function useColor(): boolean {
  if (process.env.NO_COLOR) return false;
  return process.stdout.isTTY === true;
}

// Terminals that draw the powerline range themselves, whatever the font:
// iTerm2 (built-in Powerline glyphs), Ghostty, WezTerm, kitty, and the VS Code
// terminal (custom glyphs). Apple Terminal is absent on purpose.
const ROUND_PILL_PROGRAMS = new Set(['iTerm.app', 'ghostty', 'WezTerm', 'kitty', 'vscode']);

/** The pill style `MACUP_PILLS` holds, `round` or `square`, which outranks the applist's `ui.pills`. */
export function pillsVariable(env: NodeJS.ProcessEnv): 'round' | 'square' | undefined {
  const style = env.MACUP_PILLS?.toLowerCase();
  return style === 'round' || style === 'square' ? style : undefined;
}

/**
 * Whether pill headers get rounded powerline caps (U+E0B6 / U+E0B4) instead of
 * square ends (ADR 0064). The caps sit in the Private Use Area, so a terminal
 * draws them only when it paints powerline glyphs itself or its font carries
 * them; anywhere else they show as a missing-glyph box. This returns true for
 * terminals known to draw them and false otherwise. The applist's `ui.pills`
 * (`configured`) overrides the guess, and `MACUP_PILLS=round` or
 * `MACUP_PILLS=square` overrides both, as an environment variable outranks a
 * config file.
 *
 * tmux and screen replace `TERM_PROGRAM`, so the check also reads the
 * variables the outer terminal leaves behind (`LC_TERMINAL`, session ids).
 */
export function useRoundPills(
  env: NodeJS.ProcessEnv = process.env,
  configured: PillStyle = DEFAULT_PILLS,
): boolean {
  const override = pillsVariable(env);
  if (override === 'round') return true;
  if (override === 'square') return false;
  if (configured !== 'auto') return configured === 'round';

  const program = env.TERM_PROGRAM ?? '';
  const term = env.TERM ?? '';
  return (
    ROUND_PILL_PROGRAMS.has(program) ||
    env.LC_TERMINAL === 'iTerm2' ||
    Boolean(env.ITERM_SESSION_ID) ||
    Boolean(env.KITTY_WINDOW_ID) ||
    Boolean(env.GHOSTTY_RESOURCES_DIR) ||
    Boolean(env.WEZTERM_PANE) ||
    term === 'xterm-kitty' ||
    term === 'xterm-ghostty'
  );
}
