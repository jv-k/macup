/**
 * `macup completions <shell>`: print the completion script for zsh, bash or
 * fish to stdout. With no shell it detects one from $SHELL.
 *
 * This is the read-only sibling of `macup install-completions`: the same shell
 * resolution and the same script, written to stdout instead of the XDG
 * completions path. The Homebrew formula and `macup completions > file`
 * setups use it.
 *
 * @module
 */

import type { ActionCommand, CliDeps, ParsedArgs } from '../cli/types';
import { completionScript } from '../completions';
import { SUPPORTED_SHELLS, resolveShellArg } from './shell';

/** `macup completions <shell>`: emit the script to stdout, for redirecting into a dotfile. */
export async function runCompletions(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const value = args.completions;
  if (typeof value !== 'string') return;
  const shell = resolveShellArg(value, deps.env);
  if (!shell) return;

  console.log(completionScript(shell, deps.registry));
}

/** `macup completions`. */
export class CompletionsAction implements ActionCommand {
  readonly name = 'completions';
  readonly description =
    `Emit shell completions for ${SUPPORTED_SHELLS.join('|')} (omit value to auto-detect from $SHELL).`;
  readonly args = {
    completions: {
      type: 'string' as const,
      required: false,
      description: `Emit shell completions for ${SUPPORTED_SHELLS.join('|')} (omit value to auto-detect from $SHELL).`,
    },
  };

  run = runCompletions;
}
