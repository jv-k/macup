/**
 * `macup config`: where config lives, whether it parses, and what it holds.
 *
 * The report builder is shared with doctor's Applist section, so the two cannot
 * drift on what "valid" means.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import type { PathResolution } from '../config/paths';
import type { UnknownApplistKey } from '../config/schema';
import { ConfigStore, type Tracked } from '../config/store';
import { print } from '../ui/log';
import { GLYPHS } from '../ui/theme';

/** Everything `macup config` and doctor's Applist section report, computed once so the two cannot disagree on what "valid" means. */
export interface ConfigReport {
  applistPath: string;
  source: PathResolution['source'];
  exists: boolean;
  schemaValid: boolean;
  schemaError?: string;
  /** Declared or defaulted schema version; undefined when the file is absent or invalid. */
  schemaVersion?: number;
  /** True when `--applist` / `$MACUP_APPLIST` named this file (#17). */
  explicit: boolean;
  pinsCount: number;
  skipCount: number;
  /** Every tracked name with the id it carries, as the store reads them. Empty unless the file validates. */
  tracked: readonly Tracked[];
  /** The top-level keys the schema does not know, which macup ignores (#732). Empty when the file does not parse. */
  unknownKeys: readonly UnknownApplistKey[];
  backupDir: string;
  deprecationWarning?: string;
  legacyLocation?: PathResolution['legacyLocation'];
}

/**
 * Inspect the applist without mutating it: existence, schema validity, pin and
 * skip counts, and any migration still pending. Everything about the file
 * comes from the store's read (ADR 0058), so this cannot judge a file
 * differently from the load that follows, and never writes.
 */
export async function buildConfigReport(paths: PathResolution): Promise<ConfigReport> {
  const found = await new ConfigStore(paths).read();
  return {
    applistPath: paths.applistPath,
    source: paths.source,
    exists: found.exists,
    explicit: paths.explicit,
    // A missing file has nothing to violate, so it reads as valid here.
    schemaValid: found.issues.length === 0,
    // The store's own lines, inlined: a path is spelled `brew.casks[0]` here
    // and in the load error alike, never `brew.casks.0` on one of them.
    ...(found.issues.length > 0 ? { schemaError: found.issues.join('; ') } : {}),
    // Kept next to the reason when the version itself is what was rejected.
    ...(found.version !== undefined ? { schemaVersion: found.version } : {}),
    pinsCount: found.pins.length,
    skipCount: found.skips.length,
    tracked: found.tracked,
    unknownKeys: found.unknownKeys,
    backupDir: paths.backupDir,
    deprecationWarning: paths.deprecationWarning,
    legacyLocation: paths.legacyLocation,
  };
}

// What "no file here" means depends on who chose the path. The default
// locations create it on first write; an applist named with --applist /
// $MACUP_APPLIST is refused instead (ADR 0044), so promising creation would
// point the reader away from the actual problem.
function missingFileNote(report: ConfigReport): string {
  return report.explicit
    ? 'no, and macup does not create an applist named with a flag or a variable'
    : 'no, and macup will create it on first write';
}

/** Who chose the applist's path, as `macup config` says it. */
const CHOSEN_BY: Readonly<Record<ConfigReport['source'], string>> = {
  'flag-applist': '--applist',
  'env-applist': '$MACUP_APPLIST',
  'env-macup': '$MACUP_CONFIG',
  'env-legacy': '$MACOS_UPDATETOOL_CONFIG',
  'xdg-macup': 'the default location, under $XDG_CONFIG_HOME',
  'home-macup': 'the default location',
  'legacy-home': 'the old default location',
};

/** {@link ConfigReport} as the labelled block `macup config` prints. */
export function formatConfigReport(report: ConfigReport): string {
  const valid = report.schemaValid
    ? `yes${report.schemaVersion ? `, version ${report.schemaVersion}` : ''}`
    : `no: ${report.schemaError ?? 'unknown'}`;
  const facts: [label: string, value: string][] = [
    ['Applist', report.applistPath],
    ['Chosen by', CHOSEN_BY[report.source] ?? report.source],
    ['Exists', report.exists ? 'yes' : missingFileNote(report)],
    ['Valid', valid],
    ['Pins', String(report.pinsCount)],
    ['Skipped', String(report.skipCount)],
    ['Backups', report.backupDir],
  ];
  const labelCells = Math.max(...facts.map(([label]) => label.length)) + 2;
  const lines: string[] = facts.map(([label, value]) => `${label.padEnd(labelCells)}${value}`);
  if (report.deprecationWarning) {
    lines.push('', `warning: ${report.deprecationWarning}`);
  }
  if (report.legacyLocation) {
    lines.push(
      '',
      `legacy config location: ${report.legacyLocation.from}`,
      `  ${GLYPHS.arrow} macup reads and writes it there; move it to ${report.legacyLocation.to} to adopt the current location`,
    );
  }
  return lines.join('\n');
}

/** `macup config`: where config lives, whether it parses, and what it holds. */
export async function runConfig(_args: ParsedArgs, deps: CliDeps): Promise<void> {
  const paths = deps.resolvePaths();
  const report = await buildConfigReport(paths);
  print(formatConfigReport(report));
}

/**
 * `macup config`. Its one description is the surface entry's, so the help
 * screen, the shells and citty's per-command help agree on it (#146).
 */
export function buildConfigCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('config'),
    run: ({ args }) => runConfig(args, deps),
  });
}
