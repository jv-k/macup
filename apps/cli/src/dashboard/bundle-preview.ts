/**
 * The preview a bundle install or back-out shows in place of the bundles
 * tab's body, until its confirm key runs it or Escape drops it (#351, ADR
 * 0057). Enter runs an install. A back-out takes `y`, because a bare Enter
 * must not delete software (ADR 0039, #400).
 *
 * The rows are the mutation report before the fact, from the renderer every
 * bundle report uses (`renderText` through `bundleReportText`'s options), so
 * the dashboard's preview and the CLI's are one render. A back-out's report
 * carries each kept package's reason on the line under it. Around the rows
 * come the bundle's name and description, where it is defined and its
 * `extends` list, the resolve warnings, and what the run does to the applist.
 * Where it is defined reads as the Selected card says it, from the home
 * directory as `~` (#447).
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { bundleRenderOptions } from '../commands/bundle-render';
import { type ReportRow, renderRows } from '../plugins/mutation-report';
import type { Plugin } from '../plugins/types';
import type { BundlePreview } from './session';
// A type import, erased at run time, so OpenTUI stays out of this module.
import type { ViewLine } from './window-lines';

/** What the confirm key does on each preview, as its title and its hint say it. */
export const PREVIEW_ACTION: Readonly<Record<BundlePreview['verb'], string>> = {
  'bundle-install': 'Install',
  'bundle-uninstall': 'Back out',
};

/**
 * The key that runs each preview, as `KeyEvent.name` reports it. A back-out
 * takes an explicit `y` and ignores Enter (ADR 0039).
 */
export const PREVIEW_CONFIRM: Readonly<Record<BundlePreview['verb'], 'enter' | 'y'>> = {
  'bundle-install': 'enter',
  'bundle-uninstall': 'y',
};

// The indent the report's rows open with, which the lines around them share.
const INDENT = '  ';

// The report's rows, as the CLI prints them without colour. The line under a
// row, a backend's message or a kept package's reason, reads muted.
function reportLines(rows: readonly ReportRow[]): ViewLine[] {
  return rows.map(({ text, detail }) =>
    text === '' ? [] : [{ text, role: detail ? 'muted' : 'text' }],
  );
}

/** The preview's lines, top to bottom, for the bundle defined at `where` (`BundleEntry.where`). */
export function previewLines(
  preview: BundlePreview,
  plugins: readonly Plugin[],
  where: string,
): ViewLine[] {
  const options = bundleRenderOptions(plugins, false);
  const title = (name: string, description?: string): ViewLine => [
    { text: `${INDENT}${PREVIEW_ACTION[preview.verb]} ${name}`, role: 'text', bold: true },
    ...(description === undefined ? [] : [{ text: `  ${description}`, role: 'muted' as const }]),
  ];
  if (preview.verb === 'bundle-install') {
    const { plan } = preview;
    const parents = plan.extends.length > 0 ? [`extends ${plan.extends.join(', ')}`] : [];
    return [
      title(plan.name, plan.description),
      [{ text: `${INDENT}${[where, ...parents].join(', ')}`, role: 'muted' }],
      ...plan.warnings.map((w): ViewLine => [{ text: `${INDENT}${w}`, role: 'warning' }]),
      [],
      ...reportLines(renderRows(plan.preview, options)),
      [],
      [
        {
          text: `${INDENT}${
            plan.track && plan.portable !== undefined
              ? `Tracks ${plan.portable} under bundles: in the applist.`
              : 'Leaves bundles: in the applist as it is.'
          }`,
          role: 'info',
        },
      ],
    ];
  }
  const { plan } = preview;
  const { applistRef } = plan.forget;
  return [
    title(plan.bundle),
    [],
    ...reportLines(renderRows(plan.preview, options)),
    [],
    [
      {
        text: `${INDENT}${
          applistRef === undefined
            ? `${plan.bundle} is not under bundles: in the applist, so only state.yaml forgets it.`
            : `Drops ${applistRef} from bundles: in the applist.`
        }`,
        role: 'info',
      },
    ],
  ];
}
