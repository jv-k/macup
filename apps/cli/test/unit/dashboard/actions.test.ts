// The Actions menu's entries (#445): what enter offers for the marked rows or
// the row at the cursor, each with how many rows it changes, and Reinstall and
// Uninstall drawn faint where the plugin cannot uninstall (#534).

import { describe, expect, it } from 'vitest';
import { actionsFor, primaryAction } from '../../../src/dashboard/actions';
import type { Row } from '../../../src/dashboard/rows';
import { GLYPHS } from '../../../src/ui/theme';

const row = (name: string, extra: Partial<Row>): Row =>
  ({ key: name, backend: 'brew', name, state: 'current', tracked: true, ...extra }) as Row;

describe('actionsFor', () => {
  // A faint entry reads `(faint)` here: it is drawn but takes no key or click.
  it.each([
    {
      case: 'counts each entry over the marked rows, in the menu order',
      rows: [
        row('git', { state: 'outdated' }),
        row('jq', { state: 'outdated', tracked: false }),
        row('iterm2', { state: 'not-installed' }),
        row('ripgrep', {}),
      ],
      tracks: true,
      removes: true,
      labels: [
        'Update 2 packages',
        'Install 1 package',
        'Reinstall 1 package',
        'Track 1 package',
        'Untrack 3 packages',
        `Uninstall 3 packages${GLYPHS.ellipsis}`,
      ],
    },
    // One row closes the list with its info (#497), which marked rows never offer.
    {
      case: 'leaves out tracking where the plugin cannot track, and shows one row its info',
      rows: [row('Xcode', { backend: 'xcode', state: 'outdated', tracked: false })],
      tracks: false,
      removes: false,
      labels: [
        'Update 1 package',
        'Show the info',
        `Uninstall 1 package${GLYPHS.ellipsis} (faint)`,
      ],
    },
    // A plugin with no uninstall can neither reinstall nor uninstall (#534).
    {
      case: 'draws reinstall and uninstall faint where the plugin cannot uninstall',
      rows: [row('ripgrep', { tracked: false }), row('fd', { tracked: false })],
      tracks: false,
      removes: false,
      labels: ['Reinstall 2 packages (faint)', `Uninstall 2 packages${GLYPHS.ellipsis} (faint)`],
    },
    {
      case: 'offers nothing that changes no row',
      rows: [row('git', { state: 'failed', tracked: false }), row('fd', { state: 'checking' })],
      tracks: false,
      removes: true,
      labels: [],
    },
  ])('$case', ({ rows, tracks, removes, labels }) => {
    const entries = actionsFor(
      rows,
      () => tracks,
      () => removes,
    );
    expect(entries.map((e) => `${e.label}${e.faint ? ' (faint)' : ''}`)).toEqual(labels);
  });
});

// What a double click on a row runs: the first entry, but never an untrack.
describe('primaryAction', () => {
  it.each([
    { case: 'updates an outdated row', row: row('git', { state: 'outdated' }), id: 'update' },
    {
      case: 'installs a row not installed',
      row: row('iterm2', { state: 'not-installed' }),
      id: 'install',
    },
    { case: 'tracks an untracked row', row: row('jq', { tracked: false }), id: 'track' },
    { case: 'leaves a tracked current row', row: row('ripgrep', {}), id: undefined },
  ])('$case', ({ row, id }) => {
    expect(primaryAction(row, () => true)?.id).toBe(id);
  });
});
