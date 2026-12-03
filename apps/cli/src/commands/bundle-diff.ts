/**
 * `macup bundle diff <name>`: the bundle's status view, rendered as
 * `macup list` renders (ADR 0063, ADR 0082 decision 8).
 *
 * The rows are grouped by target, each with its state, and a moved bundle's
 * rows carry `added` and `removed` markers. A final "No longer listed"
 * section names what `bundle update --prune` would take. `--json` prints the
 * operation's document alone on stdout, and every warning goes to stderr.
 *
 * @module
 */

import { type BundleDiff, type DiffRow, type DiffTarget, diffBundle } from '../bundles/diff';
import { pluginsOf } from '../bundles/machine';
import type { CliDeps, ParsedArgs } from '../cli/types';
import type { Plugin } from '../plugins/types';
import * as logui from '../ui/log';
import { visualWidth } from '../ui/width';
import { bundleDeps, warnAll } from './bundle-act';
import { packageLine, recordLabel, sourceLine } from './bundle-render';
import { markerText } from './render-list';

const pad = (text: string, width: number): string =>
  `${text}${' '.repeat(Math.max(0, width - visualWidth(text)))}`;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function rowName(plugins: readonly Plugin[], pluginId: string, row: DiffRow): string {
  return recordLabel(plugins, { target: pluginId, kind: row.ref.kind, name: row.ref.name });
}

// The version cell: what is on disk, the upgrade an outdated package waits
// on, or the state word where there is no version to show.
function versionCell(row: DiffRow): string {
  switch (row.state) {
    case 'outdated':
      return `${row.installedVersion ?? '?'} ${logui.GLYPHS.arrow} ${row.latestVersion ?? '?'}`;
    case 'installed':
      return row.installedVersion ?? '';
    case 'missing':
      return 'missing';
    default:
      return 'not checked';
  }
}

function targetBlock(target: DiffTarget, plugins: readonly Plugin[], color: boolean): string[] {
  const p = logui.paint(color);
  const glyph: Record<DiffRow['state'], string> = {
    installed: p.good(logui.GLYPHS.success),
    outdated: p.warning(logui.GLYPHS.warning),
    missing: p.bad(logui.GLYPHS.error),
    unknown: p.muted(logui.GLYPHS.question),
  };
  const names = target.packages.map((r) => rowName(plugins, target.pluginId, r));
  const nameW = Math.max(...names.map(visualWidth));
  const cellW = Math.max(...target.packages.map((r) => visualWidth(versionCell(r))));
  return [
    `  ${logui.header(target.pluginId, target.packages.length, color)}`,
    ...(target.reason === undefined ? [] : [logui.traceError(target.reason)]),
    ...target.packages.map((row, i) => {
      const cell = pad(versionCell(row), cellW);
      const version = row.state === 'installed' || row.state === 'outdated' ? cell : p.muted(cell);
      const marker = row.marker === undefined ? '' : `  ${markerText(row.marker, color)}`;
      return `    ${glyph[row.state]} ${pad(names[i] ?? '', nameW)}  ${version}${marker}`.trimEnd();
    }),
  ];
}

function summaryLine(diff: BundleDiff, color: boolean): string {
  const rows = diff.targets.flatMap((t) => t.packages).filter((r) => r.marker !== 'removed');
  const count = (state: DiffRow['state']) => rows.filter((r) => r.state === state).length;
  const unknown = count('unknown');
  const parts = [
    `${count('installed')} installed`,
    `${count('outdated')} outdated`,
    `${count('missing')} missing`,
    ...(unknown > 0 ? [`${unknown} not checked`] : []),
  ];
  return `  ${logui.paint(color).bold(parts.join(', '))}`;
}

/**
 * A bundle diff as text: the header, one block per target, the counts over
 * the resolved packages, and the "No longer listed" section when there is
 * surplus.
 */
export function diffText(diff: BundleDiff, plugins: readonly Plugin[], color: boolean): string {
  const p = logui.paint(color);
  const lines = [
    `  ${logui.header(diff.bundle, undefined, color)}${diff.description ? `  ${diff.description}` : ''}`,
    `  ${p.muted(sourceLine(diff.source))}`,
  ];
  for (const target of diff.targets) lines.push('', ...targetBlock(target, plugins, color));
  if (diff.targets.length === 0) lines.push('', logui.info(`${diff.bundle} lists no packages.`));
  lines.push('', summaryLine(diff, color));
  if (diff.noLongerListed.length > 0) {
    lines.push(
      '',
      `  ${logui.subHeader('No longer listed', diff.noLongerListed.length, color)}`,
      ...diff.noLongerListed.map(
        (r) => `    ${p.muted(logui.GLYPHS.bullet)} ${packageLine(plugins, r)}`,
      ),
      logui.trace(`Remove them with \`macup bundle update ${diff.ref} --prune\`.`),
    );
  }
  return lines.join('\n');
}

/**
 * `macup bundle diff <name>`: the operation, then the render.
 * @throws ErrInvalidConfig when the bundle does not resolve offline.
 */
export async function diffVerb(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const bdeps = await bundleDeps(deps);
  const diff = await diffBundle(String(args.name), bdeps);
  warnAll(diff.warnings);
  if (args.json === true) {
    console.log(JSON.stringify(diff, null, 2));
    return;
  }
  logui.print(diffText(diff, pluginsOf(bdeps), deps.color));
}
