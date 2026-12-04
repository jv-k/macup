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
 * come the bundle's name and description, its source and `extends` list, the
 * resolve warnings, and what the run does to the applist.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import { bundleRenderOptions, sourceLine } from '../commands/bundle-render';
import { renderText } from '../commands/mutation-report';
import type { Plugin } from '../plugins/types';
import type { Role } from '../ui/theme';
import type { BundlePreview } from './session';

/** One run of a preview line: its text, its role, and whether it is bold. */
export interface PreviewRun {
  readonly text: string;
  readonly role?: Role;
  readonly bold?: boolean;
}

/** One line of the preview. An empty line is a gap. */
export type PreviewLine = readonly PreviewRun[];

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
function reportLines(text: string): PreviewLine[] {
  return text
    .split('\n')
    .map((line) =>
      line === '' ? [] : [{ text: line, role: line.startsWith('    ') ? 'muted' : 'text' }],
    );
}

/** The preview's lines, top to bottom. */
export function previewLines(preview: BundlePreview, plugins: readonly Plugin[]): PreviewLine[] {
  const options = bundleRenderOptions(plugins, false);
  const title = (name: string, description?: string): PreviewLine => [
    { text: `${INDENT}${PREVIEW_ACTION[preview.verb]} ${name}`, role: 'text', bold: true },
    ...(description === undefined ? [] : [{ text: `  ${description}`, role: 'muted' as const }]),
  ];
  if (preview.verb === 'bundle-install') {
    const { plan } = preview;
    const parents = plan.extends.length > 0 ? [`extends ${plan.extends.join(', ')}`] : [];
    return [
      title(plan.name, plan.description),
      [{ text: `${INDENT}${[sourceLine(plan.source), ...parents].join(', ')}`, role: 'muted' }],
      ...plan.warnings.map((w): PreviewLine => [{ text: `${INDENT}${w}`, role: 'warning' }]),
      [],
      ...reportLines(renderText(plan.preview, options)),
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
    ...reportLines(renderText(plan.preview, options)),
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
