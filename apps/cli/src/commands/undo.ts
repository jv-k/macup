/**
 * `macup undo` — one-step revert to the most recent backup (issue #6).
 *
 * A shortcut over `--restore`: instead of picking from a list, undo takes
 * the newest backup, previews the change as a diff, and reverts on
 * confirmation. Before overwriting it snapshots the current applist (a
 * backup labelled `undo`), so the revert is itself undoable — a second
 * `macup undo` walks back the first.
 *
 * The core (runUndo) takes injected deps so tests drive every branch
 * without a real filesystem or TTY; runUndoAction wires it to the CLI.
 *
 * `undo --run` reverts the most recent update run instead (ADR 0078,
 * `commands/undo-run.ts`). Plain `undo` keeps its meaning, and refuses the
 * flags that belong to `--run` rather than ignoring them.
 *
 * @module
 */

import { readFile } from 'node:fs/promises';
import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { type BackupEntry, BackupStore } from '../config/backup';
import { RunStore, runsDir } from '../config/runs';
import { ErrUsage } from '../errors';
import { printMutationReport } from '../plugins/mutation-report';
import { computeLineDiff, formatDiff, hasDiff } from '../ui/diff';
import * as log from '../ui/log';
import { canPrompt, confirm, confirmed } from '../ui/prompt';
import { runUndoRun } from './undo-run';

/** Injected so the diff, prompt, and output belong to the caller. @see {@link runUndo} */
export interface UndoDeps {
  readonly backups: BackupStore;
  /** Current applist text, or null when the file doesn't exist yet. */
  readonly readCurrent: () => Promise<string | null>;
  /** Render the pending revert (current → backup) for the user to inspect. */
  readonly showDiff: (current: string, backup: string) => void;
  readonly confirm: (entry: BackupEntry) => Promise<boolean>;
  readonly print: (line: string) => void;
}

/**
 * Revert to the most recent backup, showing the diff first.
 *
 * Snapshots the current applist before overwriting it, so the undo is itself
 * undoable. @returns the entry restored, or null when there was nothing to undo.
 */
export async function runUndo(deps: UndoDeps): Promise<BackupEntry | null> {
  const target = await deps.backups.latest();
  if (!target) {
    deps.print('No backups found — nothing to undo.');
    return null;
  }

  const current = (await deps.readCurrent()) ?? '';
  const backupText = await readFile(target.path, 'utf8');

  // Reverting to a backup with no meaningful difference (hasDiff ignores a
  // lone trailing-newline change) would just churn the file and stack a
  // redundant safety snapshot. Nothing to do.
  if (!hasDiff(current, backupText)) {
    deps.print(`Config already matches the most recent backup (${target.filename}).`);
    return null;
  }

  deps.showDiff(current, backupText);

  const confirmed = await deps.confirm(target);
  if (!confirmed) {
    deps.print('Undo cancelled.');
    return null;
  }

  // Snapshot the current state first so this revert is itself reversible.
  const safety = await deps.backups.snapshot('undo');
  await deps.backups.restore(target);

  deps.print(`Reverted to ${target.filename}.`);
  if (safety)
    deps.print(`Saved the previous state to ${safety.filename} (run undo again to redo).`);
  return target;
}

/** Wires {@link runUndo} to the real backup store and macup's prompts. */
export async function runUndoAction(_args: ParsedArgs, deps: CliDeps): Promise<void> {
  const paths = deps.resolvePaths();
  const backups = new BackupStore(paths);
  const reverted = await runUndo({
    backups,
    readCurrent: async () => {
      try {
        return await readFile(paths.applistPath, 'utf8');
      } catch {
        return null;
      }
    },
    showDiff: (current, backup) => {
      log.print('The following change will be applied:');
      log.print(formatDiff(computeLineDiff(current, backup), { useColor: () => deps.color }));
      log.print('');
    },
    confirm: async (entry) => {
      const ans = await confirm({
        message: `Revert ${paths.applistPath} to ${entry.filename}?`,
        initialValue: false,
      });
      return confirmed(ans);
    },
    print: log.print,
  });
  // Nothing reverted has already said why, so Done would contradict it (#732).
  if (reverted) log.print(log.success('Done.'));
}

/**
 * Which history an `undo` reverts: the applist, or with `--run` the most
 * recent update run (ADR 0078).
 * @throws ErrUsage when `--dry-run`, `--yes` or `--json` comes without
 * `--run`. Plain `undo` has no dry run, so ignoring the flag would revert the
 * applist for real.
 */
export function undoTarget(args: ParsedArgs): 'applist' | 'run' {
  if (args.run === true) return 'run';
  const stray = (['dry-run', 'yes', 'json'] as const).filter((f) => args[f] === true);
  if (stray.length > 0) {
    throw new ErrUsage(
      `${stray.map((f) => `--${f}`).join(' and ')} applies to \`undo --run\` only.`,
    );
  }
  return 'applist';
}

/**
 * Wires {@link runUndoRun} to the run records, the registry and macup's
 * confirm. Under `--json` the print seam puts the preview and the notices on
 * stderr, and the prompt draws there by default, so stdout holds the report
 * document alone (ADR 0052 rule 7, ADR 0086).
 */
export async function runUndoRunAction(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const dryRun = args['dry-run'] === true;
  const yes = args.yes === true;
  const report = await runUndoRun(
    {
      runs: new RunStore(runsDir(deps.env, deps.home)),
      registry: deps.registry,
      disabled: (deps.disabled ?? []).map((p) => p.manifest.id),
      ctx: deps.pluginContext,
      // With nobody to answer where the prompt draws, it proceeds unasked, as
      // `all update` does.
      confirm: async (count) => {
        if (yes || !canPrompt()) return true;
        const ans = await confirm({
          message: `Put ${count} package(s) back to the versions they had before the run?`,
          initialValue: false,
        });
        return confirmed(ans);
      },
      print: log.print,
    },
    { dryRun },
  );
  if (report) printMutationReport(report);
}

/**
 * `macup undo`'s run body: the applist revert, or the update run's with `--run`.
 * @throws ErrUsage from {@link undoTarget}.
 */
export function runUndoCommand(args: ParsedArgs, deps: CliDeps): Promise<void> {
  return undoTarget(args) === 'run' ? runUndoRunAction(args, deps) : runUndoAction(args, deps);
}

/** `macup undo`, and `macup undo --run`. */
export function buildUndoCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('undo'),
    run: ({ args }) => runUndoCommand(args, deps),
  });
}
