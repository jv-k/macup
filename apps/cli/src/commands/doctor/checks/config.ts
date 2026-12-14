/**
 * Doctor section 2: Applist — config dir writable, applist.yaml parses
 * and validates against the zod schema (the Zod error is shown in
 * detail, not swallowed), a warning per unknown top-level key (#732),
 * backup dir with count + size. Reuses
 * buildConfigReport from the --config command so the two surfaces can't
 * drift on what "valid" means.
 *
 * @module
 */

import { constants, accessSync, existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { backupFileRe, backupPrefixFor } from '../../../config/backup';
import { selectorLabel } from '../../../config/paths';
import { unknownKeyMessage } from '../../../config/schema';
import type { Tracked } from '../../../config/store';
import { trackByIdCommand } from '../../../plugins/helpers';
import { errorMessage } from '../../../plugins/probe';
import { buildConfigReport } from '../../config';
import { type CheckDeps, type CheckResult, type Section, formatBytes } from '../report';

function checkConfigDir(deps: Pick<CheckDeps, 'paths'>): CheckResult {
  const dir = deps.paths.configDir;
  if (!existsSync(dir)) {
    return { level: 'ok', label: 'Config dir', detail: `${dir} — not created yet` };
  }
  try {
    // A directory needs execute as well as write to create/replace entries
    // inside it; W_OK alone can call a dir writable when macup still can't
    // write the applist. Check both.
    accessSync(dir, constants.W_OK | constants.X_OK);
    return { level: 'ok', label: 'Config dir', detail: `${dir} — writable` };
  } catch {
    return {
      level: 'error',
      label: 'Config dir',
      detail: `${dir} — not writable`,
      hint: `run: chmod u+wx ${dir}`,
    };
  }
}

async function checkBackups(deps: Pick<CheckDeps, 'paths'>): Promise<CheckResult> {
  const dir = deps.paths.backupDir;
  // Scoped to the active applist (#17): another applist's snapshots can share
  // this directory, and counting them here would credit them to the wrong
  // list — the same set `restore` and `cleanup` deliberately exclude.
  const mine = backupFileRe(backupPrefixFor(deps.paths.applistPath));
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return { level: 'ok', label: 'Backups', detail: `${dir} — none yet` };
    }
    // Unreadable backup dir is a warning, not a crash (issue #42).
    return { level: 'warn', label: 'Backups', detail: `${dir} — unreadable: ${errorMessage(err)}` };
  }

  let bytes = 0;
  let count = 0;
  for (const name of entries) {
    if (!mine.test(name)) continue;
    try {
      const s = await stat(join(dir, name));
      if (!s.isFile()) continue;
      count++;
      bytes += s.size;
    } catch {
      // A vanished or unreadable entry shouldn't sink the whole check.
    }
  }
  return {
    level: 'ok',
    label: 'Backups',
    detail: `${count} file${count === 1 ? '' : 's'}, ${formatBytes(bytes)} (${dir})`,
  };
}

/**
 * One warning per plugin that installs by id (`identify`, #730) whose
 * tracked names carry none: `mas install` takes only an App Store id, so a
 * new Mac cannot install them. The hint and the Dashboard's fix both track
 * them again, which writes their ids.
 */
function missingIds(deps: Pick<CheckDeps, 'plugins'>, tracked: readonly Tracked[]): CheckResult[] {
  return deps.plugins.flatMap((plugin): CheckResult[] => {
    const { id, displayName, configKeys } = plugin.manifest;
    if (plugin.identify === undefined) return [];
    const names = tracked
      .filter((t) => configKeys.includes(t.key) && t.id === undefined)
      .map((t) => t.name);
    if (names.length === 0) return [];
    const one = names.length === 1;
    const apps = `${names.length} ${one ? 'app has' : 'apps have'} no ID`;
    return [
      {
        level: 'warn',
        label: `${displayName} IDs`,
        detail: `${apps}, so a new Mac cannot install ${one ? 'it' : 'them'}: ${names.join(', ')}`,
        hint: `run: ${trackByIdCommand(id, names)}`,
        fix: { plugin: id, names },
      },
    ];
  });
}

/** Doctor section: config directory writability, the applist's schema, and the backup set. */
export async function check(deps: Pick<CheckDeps, 'paths' | 'plugins'>): Promise<Section> {
  const results: CheckResult[] = [];

  // Every other line in this section is about "the applist", and a reader
  // assumes that means the default one. When the run was scoped to a named
  // applist (#17), say which selector chose it before reporting on it.
  if (deps.paths.explicit) {
    results.push({
      level: 'ok',
      label: 'Applist',
      detail: `${deps.paths.applistPath} — selected by ${selectorLabel(deps.paths)}`,
    });
  }

  results.push(checkConfigDir(deps));

  const report = await buildConfigReport(deps.paths);
  // The row is about the file this run actually opened, which is no longer
  // always named applist.yaml (#17) — labelling it so named a file the run
  // never touched.
  const applistLabel = basename(report.applistPath);
  if (!report.exists && deps.paths.explicit) {
    // macup creates the default applist on first write but refuses to create
    // a named one (ADR 0044), so this is a broken run, not a fresh install.
    results.push({
      level: 'error',
      label: applistLabel,
      detail: `${report.applistPath} — missing`,
      hint: `create it first, or correct the path passed to ${selectorLabel(deps.paths)}`,
    });
  } else if (!report.exists) {
    results.push({
      level: 'ok',
      label: applistLabel,
      detail: `${report.applistPath} — not created yet (defaults apply)`,
    });
  } else if (report.schemaValid) {
    results.push({
      level: 'ok',
      label: applistLabel,
      detail: `${report.applistPath} — valid (${report.pinsCount} pins, ${report.skipCount} skips)`,
    });
    results.push(...missingIds(deps, report.tracked));
  } else {
    results.push({
      level: 'error',
      label: applistLabel,
      detail: `${report.applistPath} — ${report.schemaError ?? 'failed validation'}`,
      hint: 'fix the schema error, or restore a backup: macup restore',
    });
  }

  // A key zod drops tracks nothing, so a typo warns, valid file or not. It
  // never fails the run.
  for (const unknown of report.unknownKeys) {
    results.push({ level: 'warn', label: 'Unknown key', detail: unknownKeyMessage(unknown) });
  }
  if (report.deprecationWarning) {
    results.push({ level: 'warn', label: 'Config source', detail: report.deprecationWarning });
  }
  if (report.legacyLocation) {
    results.push({
      level: 'warn',
      label: 'Legacy config',
      detail: `${report.legacyLocation.from} is used in place; move it to ${report.legacyLocation.to} to adopt the current location`,
    });
  }

  results.push(await checkBackups(deps));
  return { title: 'Applist', results };
}
