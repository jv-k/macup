/**
 * citty's `runMain`, minus the `process.exit()` calls (#150).
 *
 * `runMain` exits the process itself on a subcommand `--help` and on any error
 * that escapes the command tree. That is right for a binary and wrong for
 * {@link main}, whose contract is to resolve to the exit code and leave exiting
 * to the process adapter, so a test can drive the entry point in-process. This
 * keeps runMain's branches and its consola output as they are, and returns
 * the code it would have exited with.
 *
 * One branch is added: a MacupError raised by a command's `setup` hook, which
 * the error boundary does not reach, prints as the boundary prints it (#405).
 *
 * The one runMain branch left out is its bare `--version`: the entry point
 * answers every `--version` before the tree is built, so citty never sees one.
 *
 * @module
 */

import type { CommandDef } from 'citty';
import { runCommand, showUsage } from 'citty';
import consola from 'consola';
import { MacupError } from '../errors';
import { reportMacupError } from './error-boundary';

type Resolvable<T> = T | Promise<T> | (() => T) | (() => Promise<T>);

async function resolveValue<T>(input: Resolvable<T>): Promise<T> {
  return typeof input === 'function' ? await (input as () => T | Promise<T>)() : await input;
}

/**
 * The command a `--help` names, and its parent. A copy of citty's own
 * resolver, which it does not export, so the usage printed is the one
 * runMain would print.
 */
async function resolveSubCommand(
  cmd: CommandDef,
  rawArgs: readonly string[],
  parent?: CommandDef,
): Promise<[CommandDef, CommandDef?]> {
  const subCommands = await resolveValue(cmd.subCommands as Resolvable<Record<string, unknown>>);
  if (subCommands && Object.keys(subCommands).length > 0) {
    const index = rawArgs.findIndex((arg) => !arg.startsWith('-'));
    const name = rawArgs[index];
    const sub =
      name === undefined
        ? undefined
        : await resolveValue(subCommands[name] as Resolvable<CommandDef | undefined>);
    if (sub) return resolveSubCommand(sub, rawArgs.slice(index + 1), cmd);
  }
  return [cmd, parent];
}

/**
 * Run a citty command tree the way `runMain` does and resolve to the exit code
 * it would have exited with: 0 after a `--help`, 1 after an error escapes the
 * tree, and otherwise whatever the command left in `process.exitCode`.
 * @param rawArgs argv without the node binary and script path.
 * @returns the process exit code
 */
export async function dispatch(cmd: CommandDef, rawArgs: string[]): Promise<number> {
  try {
    if (rawArgs.includes('--help') || rawArgs.includes('-h')) {
      await showUsage(...(await resolveSubCommand(cmd, rawArgs)));
      return 0;
    }
    await runCommand(cmd, { rawArgs });
    return Number(process.exitCode ?? 0);
  } catch (error) {
    // A command's `setup` runs before citty picks its verb, outside the error
    // boundary, which wraps only `run`. A usage error raised there prints as
    // the boundary would print it, with no trace (#405).
    if (error instanceof MacupError) return reportMacupError(error);
    // citty's CLIError (unknown command, missing argument) is not exported, so
    // it is recognised by the name its constructor sets.
    const isCLIError = error instanceof Error && error.name === 'CLIError';
    if (isCLIError) {
      await showUsage(...(await resolveSubCommand(cmd, rawArgs)));
    } else {
      consola.error(error, '\n');
    }
    consola.error((error as Error).message);
    return 1;
  }
}
