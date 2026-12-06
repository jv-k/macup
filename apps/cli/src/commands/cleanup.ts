/**
 * `macup cleanup`: delete this applist's backups after confirming.
 *
 * The decision logic takes its prompt and its output as parameters, so the
 * confirm-then-delete flow is testable without a terminal.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { BackupStore } from '../config/backup';
import { print } from '../ui/log';
import { confirm, confirmed } from '../ui/prompt';

/** Injected so the confirmation and output are the caller's, keeping the decision logic testable. */
export interface CleanupDeps {
  readonly backups: BackupStore;
  readonly confirm: () => Promise<boolean>;
  readonly print: (line: string) => void;
}

/** Delete this applist's backups after confirmation. @returns how many files were removed. */
export async function runCleanup(deps: CleanupDeps): Promise<number> {
  const entries = await deps.backups.list();
  if (entries.length === 0) {
    deps.print('No backups found — nothing to clean up.');
    return 0;
  }

  deps.print(`Found ${entries.length} backup file(s):`);
  for (const e of entries) {
    deps.print(`  - ${e.filename}`);
  }

  const ok = await deps.confirm();
  if (!ok) {
    deps.print('Cleanup cancelled — no files removed.');
    return 0;
  }

  const count = await deps.backups.cleanup(true);
  deps.print(`Removed ${count} backup file(s).`);
  return count;
}

/** Wires {@link runCleanup} to the real backup store and macup's confirm. */
export async function runCleanupAction(_args: ParsedArgs, deps: CliDeps): Promise<void> {
  const paths = deps.resolvePaths();
  const backups = new BackupStore(paths);
  await runCleanup({
    backups,
    confirm: async () => {
      const ans = await confirm({
        message: 'Delete ALL backup files? This cannot be undone.',
        initialValue: false,
      });
      return confirmed(ans);
    },
    print,
  });
}

/** `macup cleanup`. */
export function buildCleanupCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('cleanup'),
    run: ({ args }) => runCleanupAction(args, deps),
  });
}
