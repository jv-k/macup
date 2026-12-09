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

import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { completionScript } from '../completions';
import { printDirect } from '../ui/log';
import { resolveShellArg } from './shell';

/** `macup completions <shell>`: emit the script to stdout, for redirecting into a dotfile. */
export async function runCompletions(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const shell = resolveShellArg(args.shell, deps.env);

  printDirect(completionScript(shell, deps.registry, deps.disabled));
}

/** `macup completions [shell]`. */
export function buildCompletionsCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('completions'),
    run: ({ args }) => runCompletions(args, deps),
  });
}
