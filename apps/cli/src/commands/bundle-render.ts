/**
 * The text the acting bundle verbs print around their reports: the preview's
 * header, the applist effect line, the surplus section, and `bundle update`'s
 * one table (ADR 0057, ADR 0063, ADR 0082 decision 12).
 *
 * The rows themselves come from `renderTable` in `mutation-report.ts`, the
 * renderer every install and update report uses, so the preview, the dry run
 * and the end-of-run report are one render at three moments (ADR 0057).
 *
 * Pure: each function returns text and prints nothing.
 *
 * @module
 */

import type { BundleInstallPlan } from '../bundles/install';
import type { BundleSource } from '../bundles/resolve';
import type { PackageRecord } from '../bundles/state';
import type { BundleUpdateResult } from '../bundles/update';
import {
  type MutationReport,
  type PackageOutcomeEntry,
  type PluginSummary,
  type RenderOptions,
  renderTable,
  renderText,
} from '../plugins/mutation-report';
import { refKey } from '../plugins/operations';
import type { Plugin } from '../plugins/types';
import * as logui from '../ui/log';
import { visualWidth } from '../ui/width';

/** `text` padded with spaces to `width` terminal columns, for a column of a bundle table. */
export const pad = (text: string, width: number): string =>
  `${text}${' '.repeat(Math.max(0, width - visualWidth(text)))}`;

/** Where a bundle definition came from, as the dim line under the header names it. */
export function sourceLine(source: BundleSource): string {
  switch (source.kind) {
    case 'inline':
      return `inline in ${source.applistPath}`;
    case 'cache':
      return `cached from ${source.origin} at ${source.path}`;
    case 'built-in':
      return 'built into macup';
    default:
      return `${source.kind} ${source.path}`;
  }
}

// Whether a plugin's packages name their kind, `raycast (cask)`: true where
// a formula and a cask can share a name (ADR 0035).
function hasKinds(plugins: readonly Plugin[], id: string): boolean {
  return (plugins.find((p) => p.manifest.id === id)?.manifest.subtypes?.length ?? 0) > 1;
}

/** The render options a bundle report takes: colour, and the kind suffix for a plugin with subtypes. */
export function bundleRenderOptions(plugins: readonly Plugin[], color: boolean): RenderOptions {
  return { color, kindSuffix: (id) => hasKinds(plugins, id) };
}

/** A bundle's report as text, with the bundle columns and the kind suffix. */
export function bundleReportText(
  report: MutationReport,
  plugins: readonly Plugin[],
  color: boolean,
): string {
  return renderText(report, bundleRenderOptions(plugins, color));
}

/**
 * The preview's header: a pill with the bundle's name and description, a dim
 * line with its source and `extends` list, then the resolve warnings
 * (ADR 0057).
 */
export function previewHeader(plan: BundleInstallPlan, color: boolean): string {
  const p = logui.paint(color);
  const { description } = plan;
  const parents = plan.extends.length > 0 ? [`extends ${plan.extends.join(', ')}`] : [];
  return [
    `  ${logui.header(plan.name, undefined, color)}${description ? `  ${description}` : ''}`,
    `  ${p.muted([sourceLine(plan.source), ...parents].join(', '))}`,
    ...plan.resolved.warnings.map((w) => logui.warning(w)),
  ].join('\n');
}

/**
 * The one line after the summary that says what the run does to the applist:
 * would track, tracked, or untracked. A local path is untracked with a
 * warning, because it is machine-specific (ADR 0041, ADR 0057).
 */
export function applistEffect(
  plan: BundleInstallPlan,
  adopted: boolean,
  applistPath: string,
): string {
  if (plan.source.kind === 'path') {
    return logui.warning(
      `untracked: ${plan.ref} is a local path, so the applist does not adopt it. Name the bundle by name, URL or GitHub spec to track it.`,
    );
  }
  if (!plan.track || plan.portable === undefined) {
    return logui.info(`untracked: --no-track leaves bundles: in ${applistPath} as it is`);
  }
  if (plan.dryRun)
    return logui.info(`would track ${plan.portable} under bundles: in ${applistPath}`);
  return adopted
    ? logui.info(`tracked: ${plan.portable} is under bundles: in ${applistPath}`)
    : logui.info(`untracked: ${plan.portable} is not under bundles: in ${applistPath}`);
}

/** A package's name, with its kind for a plugin with subtypes: `iterm2 (cask)`. */
export function recordLabel(plugins: readonly Plugin[], record: PackageRecord): string {
  return hasKinds(plugins, record.target) && record.kind !== undefined
    ? `${record.name} (${record.kind})`
    : record.name;
}

/** One package as the confirmation and the surplus section list it: `brew  wget (formula)`. */
export function packageLine(plugins: readonly Plugin[], record: PackageRecord): string {
  return `${record.target}  ${recordLabel(plugins, record)}`;
}

/**
 * The `no longer in <bundle>` section: what macup installed for the bundle
 * that it no longer lists (ADR 0063). Empty when there is no surplus. `hint`
 * names the command that would remove them.
 */
export function surplusSection(
  bundle: string,
  surplus: readonly PackageRecord[],
  plugins: readonly Plugin[],
  color: boolean,
  hint?: string,
): string[] {
  if (surplus.length === 0) return [];
  const p = logui.paint(color);
  return [
    '',
    `  ${logui.subHeader(`no longer in ${bundle}`, surplus.length, color)}`,
    ...surplus.map((r) => `    ${p.muted(logui.GLYPHS.bullet)} ${packageLine(plugins, r)}`),
    ...(hint === undefined ? [] : [logui.trace(hint)]),
  ];
}

const UPDATE_ORDER = [
  'planned',
  'installed',
  'updated',
  'already-present',
  'deferred',
  'failed',
  'unavailable',
] as const;

const rowKey = (e: PackageOutcomeEntry) => `${e.pluginId}/${refKey(e.ref)}`;

/**
 * `bundle update`'s one table: the place phase's rows, with an upgrade row
 * taking the place of the package's place row, then the upgrade rows no place
 * row named (ADR 0082 decision 12). A package already present and then
 * updated reads `updated`.
 */
export function updateTable(
  result: BundleUpdateResult,
  plugins: readonly Plugin[],
  color: boolean,
): string {
  const upgraded = new Map(result.upgrade.packages.map((e) => [rowKey(e), e]));
  const rows: PackageOutcomeEntry[] = result.place.packages.map((e) => {
    const up = upgraded.get(rowKey(e));
    if (up === undefined) return e;
    upgraded.delete(rowKey(e));
    return {
      ...up,
      ...(e.pin === undefined ? {} : { pin: e.pin }),
      ...(e.from === undefined ? {} : { from: e.from }),
    };
  });
  rows.push(...upgraded.values());
  const summaries = new Map<string, PluginSummary>();
  for (const s of [...result.place.plugins, ...result.upgrade.plugins]) {
    if (summaries.get(s.pluginId)?.status !== 'ran' && summaries.has(s.pluginId)) continue;
    summaries.set(s.pluginId, s);
  }
  return renderTable(
    {
      dryRun: result.place.dryRun,
      plugins: [...summaries.values()],
      packages: rows,
      order: UPDATE_ORDER,
      verb: 'update',
    },
    bundleRenderOptions(plugins, color),
  );
}
