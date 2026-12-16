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
 * Two outputs differ from runMain's. Usage prints as plain text, without the
 * clock time consola's reporter adds to each line. A usage error, such as an
 * unknown command, prints one `error:` line as every other error does, a
 * close command where there is one, and the `--help` to run, rather than the
 * whole usage with the error last.
 *
 * The one runMain branch left out is its bare `--version`: the entry point
 * answers every `--version` before the tree is built, so citty never sees one.
 *
 * @module
 */

import type { CommandDef } from 'citty';
import { renderUsage, runCommand } from 'citty';
import consola from 'consola';
import { MacupError } from '../errors';
import { print, printErr, terminalColumns } from '../ui/log';
import { paint } from '../ui/theme';
import { visualWidth, wrapAnsiToWidth } from '../ui/width';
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

/** The command names `rawArgs` walks down from the root, `brew` for `brew outdated`. */
async function commandPath(cmd: CommandDef, rawArgs: readonly string[]): Promise<string[]> {
  const subCommands = await resolveValue(cmd.subCommands as Resolvable<Record<string, unknown>>);
  if (!subCommands) return [];
  const index = rawArgs.findIndex((arg) => !arg.startsWith('-'));
  const name = rawArgs[index];
  if (name === undefined || !(name in subCommands)) return [];
  const sub = await resolveValue(subCommands[name] as Resolvable<CommandDef>);
  return [name, ...(await commandPath(sub, rawArgs.slice(index + 1)))];
}

/** How many single-character edits turn `a` into `b`. */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[b.length] ?? 0;
}

/** The command among `names` closest to `typed`, where one is two edits or fewer away. */
export function closestCommand(typed: string, names: readonly string[]): string | undefined {
  let best: { name: string; distance: number } | undefined;
  for (const name of names) {
    const distance = editDistance(typed, name);
    if (distance <= 2 && (best === undefined || distance < best.distance))
      best = { name, distance };
  }
  return best?.name;
}

/**
 * Print the usage of the command `rawArgs` names. citty marks a command or a
 * flag as `code`, for consola to colour, so each takes the theme's accent
 * here, or loses its backticks where there is no colour.
 */
async function printUsage(cmd: CommandDef, rawArgs: readonly string[]): Promise<void> {
  const usage = await renderUsage(...(await resolveSubCommand(cmd, rawArgs)));
  const { accent } = paint();
  const text = usage
    .replace(/[ \t]+$/gm, '')
    .replace(/`([^`]+)`/g, (_, code: string) => accent(code));
  const width = terminalColumns();
  const lines = width === undefined ? [text] : text.split('\n').map((l) => fitUsageLine(l, width));
  print(`${lines.join('\n')}\n`);
}

/** The fewest cells a usage line's text wraps into: narrower, the terminal wraps it. */
const MIN_USAGE_CELLS = 24;

/**
 * One line of citty's usage, wrapped at `width` so no word breaks at the
 * terminal's edge. A row of a label then its text, two spaces or more
 * apart, hangs its text under itself; any other line under its own indent.
 */
export function fitUsageLine(line: string, width: number): string {
  if (visualWidth(line) <= width) return line;
  const row = /^(\s*\S.*?\S {2,})(\S.*)$/.exec(line);
  const head = row?.[1] ?? /^\s*/.exec(line)?.[0] ?? '';
  const body = row?.[2] ?? line.slice(head.length);
  const room = width - visualWidth(head);
  if (room < MIN_USAGE_CELLS) return line;
  const indent = ' '.repeat(visualWidth(head));
  return wrapAnsiToWidth(body, room)
    .map((part, i) => `${i === 0 ? head : indent}${part.trimEnd()}`)
    .join('\n');
}

/**
 * Print a usage error as one `error:` line, then a close command where
 * `typed` is near one, then where to read the usage.
 */
async function reportUsageError(
  cmd: CommandDef,
  rawArgs: readonly string[],
  message: string,
): Promise<void> {
  const path = await commandPath(cmd, rawArgs);
  const [named] = await resolveSubCommand(cmd, rawArgs);
  const subCommands = await resolveValue(
    named.subCommands as Resolvable<Record<string, unknown> | undefined>,
  );
  const typed = rawArgs.filter((arg) => !arg.startsWith('-'))[path.length];
  const near =
    typed === undefined || subCommands === undefined
      ? undefined
      : closestCommand(typed, Object.keys(subCommands));
  const prefix = ['macup', ...path].join(' ');
  printErr(`error: ${message}`);
  if (near !== undefined) printErr(`Did you mean \`${prefix} ${near}\`?`);
  printErr(`Run \`${prefix} --help\` to see the commands.`);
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
      await printUsage(cmd, rawArgs);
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
      await reportUsageError(cmd, rawArgs, (error as Error).message);
      return 1;
    }
    consola.error(error, '\n');
    consola.error((error as Error).message);
    return 1;
  }
}
