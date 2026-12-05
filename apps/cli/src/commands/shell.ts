/**
 * Shell detection, the type guard, and the one shell-argument resolution
 * shared by `macup completions` and `macup install-completions`. Detection
 * reads $SHELL, takes the basename, and returns it iff it's one of the three
 * supported shells. `init` uses the guard with its own check, because bare
 * `init` is the scaffolder rather than an auto-detect.
 *
 * @module
 */

import { ErrUsage } from '../errors';
import { printErr } from '../ui/log';

/** The shells macup emits integration and completions for. */
export type Shell = 'zsh' | 'bash' | 'fish';

/** {@link Shell} as a list, for prompts, completion values, and error messages. */
export const SUPPORTED_SHELLS: readonly Shell[] = ['zsh', 'bash', 'fish'];

/** Narrows a user-supplied string, so an unknown shell is rejected with a message rather than dispatched. */
export function isShell(value: string): value is Shell {
  return (SUPPORTED_SHELLS as readonly string[]).includes(value);
}

/** Best guess at the running shell from `$SHELL`. @returns undefined when it cannot tell, so the caller can ask instead of assuming. */
export function detectShellFromEnv(env: NodeJS.ProcessEnv): Shell | undefined {
  const shellPath = env.SHELL;
  if (!shellPath) return undefined;
  const base = shellPath.split('/').pop()?.toLowerCase();
  if (!base) return undefined;
  return isShell(base) ? base : undefined;
}

/**
 * A completion command's shell argument as a {@link Shell}: the named shell, or
 * the one `$SHELL` names when the value is empty, with a note on stderr saying
 * which it detected.
 * @param value the `shell` positional as citty parsed it; omitted or `''` asks
 * for auto-detection.
 * @throws ErrUsage when the shell is unknown or cannot be detected. The error
 * boundary prints it as `error: <message>` and exits 1.
 */
export function resolveShellArg(value: unknown, env: NodeJS.ProcessEnv): Shell {
  if (value === undefined || value === '') {
    const detected = detectShellFromEnv(env);
    if (!detected) {
      throw new ErrUsage(
        `could not detect shell from $SHELL. Pass one of: ${SUPPORTED_SHELLS.join(', ')}.`,
      );
    }
    printErr(`[detected ${detected} from $SHELL]`);
    return detected;
  }
  if (typeof value === 'string' && isShell(value)) return value;
  throw new ErrUsage(
    `unknown shell "${String(value)}". Supported: ${SUPPORTED_SHELLS.join(', ')}.`,
  );
}
