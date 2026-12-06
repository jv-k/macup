// The Actions menu's entries (#445): what enter offers for the marked rows or
// the row at the cursor, each with how many rows it changes.

import { describe, expect, it } from 'vitest';
import { actionsFor, primaryAction } from '../../../src/dashboard/actions';
import type { Row } from '../../../src/dashboard/rows';

const row = (name: string, extra: Partial<Row>): Row =>
  ({ key: name, backend: 'brew', name, state: 'current', tracked: true, ...extra }) as Row;

describe('actionsFor', () => {
  it.each([
    {
      case: 'counts each entry over the marked rows, in the menu order',
      rows: [
        row('git', { state: 'outdated' }),
        row('jq', { state: 'outdated', tracked: false }),
        row('iterm2', { state: 'not-installed' }),
      ],
      tracks: true,
      labels: ['Update 2 packages', 'Install 1 package', 'Track 1 package', 'Untrack 2 packages'],
    },
    // One row closes the list with its info (#497), which marked rows never offer.
    {
      case: 'leaves out tracking where the plugin cannot track, and shows one row its info',
      rows: [row('Xcode', { backend: 'xcode', state: 'outdated', tracked: false })],
      tracks: false,
      labels: ['Update 1 package', 'Show the info'],
    },
    {
      case: 'offers nothing that changes no row',
      rows: [row('ripgrep', { tracked: false }), row('fd', { tracked: false })],
      tracks: false,
      labels: [],
    },
  ])('$case', ({ rows, tracks, labels }) => {
    expect(actionsFor(rows, () => tracks).map((entry) => entry.label)).toEqual(labels);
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
