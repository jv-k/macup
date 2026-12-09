/**
 * `macup install-completions`: write the completion script where the shell will
 * find it, detecting the shell when not told.
 *
 * The filesystem and environment are injected, so installation is exercised
 * without writing into a real home directory.
 *
 * @module
 */

import { existsSync } from 'node:fs';
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { completionScript } from '../completions';
import type { Plugin } from '../plugins/types';
import { print } from '../ui/log';
import { type Shell, resolveShellArg } from './shell';

export type { Shell };

/** Filesystem and environment seams, injected so installation is testable without writing to a real home directory. */
export interface InstallDeps {
  home: string;
  env: NodeJS.ProcessEnv;
}

/** Where the script went, how big it was, and what the user must do next. */
export interface InstallReport {
  shell: Shell;
  path: string;
  bytes: number;
  dirCreated: boolean;
  zcompdumpsRemoved?: string[];
  hint: string;
}

/**
 * Where to write completions for a given shell. Uses XDG dirs when the
 * corresponding env var is set, else defaults to standard locations.
 * All returned paths sit on each shells default completion lookup path
 * without requiring user config edits.
 */
export function resolveInstallPath(shell: Shell, deps: InstallDeps): string {
  const { home, env } = deps;
  const xdgData = env.XDG_DATA_HOME || join(home, '.local', 'share');
  const xdgConfig = env.XDG_CONFIG_HOME || join(home, '.config');

  switch (shell) {
    case 'zsh':
      return join(xdgData, 'zsh', 'site-functions', '_macup');
    case 'bash':
      return join(xdgData, 'bash-completion', 'completions', 'macup');
    case 'fish':
      return join(xdgConfig, 'fish', 'completions', 'macup.fish');
  }
}

const HINTS: Record<Shell, string> = {
  zsh: "Run 'exec zsh' or open a new tab to load completions.",
  bash: "Start a new shell (or 'source ~/.bashrc') to load completions.",
  fish: 'Completions load automatically in new fish sessions.',
};

/**
 * Write {@link completionScript}'s script for `shell` to the canonical
 * install path. For zsh, also wipes any `.zcompdump*` caches so the
 * next `compinit` picks up the new file.
 * @param registry the real backends, as {@link completionScript} takes them.
 * @param disabled the disabled plugins, which the script lists marked disabled.
 */
export async function installCompletions(
  shell: Shell,
  registry: readonly Plugin[],
  deps: InstallDeps,
  disabled: readonly Plugin[] = [],
): Promise<InstallReport> {
  const path = resolveInstallPath(shell, deps);
  const dir = dirname(path);
  const dirCreated = !existsSync(dir);
  await mkdir(dir, { recursive: true });

  const content = completionScript(shell, registry, disabled);
  await writeFile(path, content, 'utf8');

  let zcompdumpsRemoved: string[] | undefined;
  if (shell === 'zsh') {
    zcompdumpsRemoved = await removeZcompdumps(deps);
  }

  return {
    shell,
    path,
    bytes: Buffer.byteLength(content, 'utf8'),
    dirCreated,
    zcompdumpsRemoved,
    hint: HINTS[shell],
  };
}

async function removeZcompdumps(deps: InstallDeps): Promise<string[]> {
  const { home, env } = deps;
  const xdgConfig = env.XDG_CONFIG_HOME || join(home, '.config');
  // Candidate dirs where zsh may have written .zcompdump files. Most
  // users have a subset of these; unlink errors are ignored.
  const candidates = [
    env.ZDOTDIR,
    env.ZSH_COMPDUMP ? dirname(env.ZSH_COMPDUMP) : undefined,
    join(xdgConfig, 'zsh'),
    join(home, '.config', 'zsh'),
    home,
  ].filter((d): d is string => typeof d === 'string');

  const seen = new Set<string>();
  const removed: string[] = [];
  for (const dir of candidates) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    let entries: string[];
    try {
      entries = await readdir(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!name.startsWith('.zcompdump')) continue;
      const full = join(dir, name);
      try {
        await unlink(full);
        removed.push(full);
      } catch {
        // ignore — best effort
      }
    }
  }
  return removed;
}

/** {@link InstallReport} as the confirmation the user sees, including the reload hint. */
export function formatInstallReport(report: InstallReport): string {
  const lines: string[] = [];
  lines.push(`wrote ${report.path} (${report.bytes} bytes)`);
  if (report.dirCreated) {
    lines.push(`  created ${dirname(report.path)}`);
  }
  if (report.zcompdumpsRemoved && report.zcompdumpsRemoved.length > 0) {
    lines.push(`  cleared ${report.zcompdumpsRemoved.length} cached .zcompdump file(s)`);
  }
  lines.push(`  ${report.hint}`);
  return lines.join('\n');
}

/** `macup install-completions`: write the script to the shell's standard location, detecting the shell when not told. */
export async function runInstallCompletions(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const shell = resolveShellArg(args.shell, deps.env);

  const report = await installCompletions(
    shell,
    deps.registry,
    { home: deps.home, env: deps.env },
    deps.disabled,
  );
  print(formatInstallReport(report));
}

/** `macup install-completions [shell]`. */
export function buildInstallCompletionsCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('install-completions'),
    run: ({ args }) => runInstallCompletions(args, deps),
  });
}
