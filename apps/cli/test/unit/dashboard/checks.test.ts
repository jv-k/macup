// One backend's check for the dashboard (ADR 0064, #261): the list operation
// over the backend, classified so a missing backend is unavailable and any
// other error is a failure, and neither stops the rest of the dashboard.

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import npmPlugin from '../../../plugins/npm';
import { checkBackend } from '../../../src/dashboard/checks';
import { FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';
import { tempApplist } from '../../fixtures/applist';

const NPM_RECORDING = join(__dirname, '../../fixtures/recordings/npm.json');

describe('checkBackend', () => {
  const applist = tempApplist();

  it.each([
    { outcome: 'loaded', recorded: true, onPath: ['npm'] },
    { outcome: 'unavailable', recorded: true, onPath: [] },
    { outcome: 'failed', recorded: false, onPath: ['npm'] },
  ])('reads as $outcome', async ({ outcome, recorded, onPath }) => {
    const store = await applist.store('npm: [typescript]\n');
    const exec = new FixtureExecRunner({
      fixtures: recorded ? await loadFixtures(NPM_RECORDING) : [],
      onPath,
    });

    const check = await checkBackend(
      npmPlugin,
      { exec, signal: new AbortController().signal },
      store,
    );

    expect(check.state).toBe(outcome);
    if (check.state === 'loaded') {
      // Scoped to what the applist tracks, as `macup npm list` is.
      expect(check.statuses.map((s) => [s.ref.name, s.updateStatus])).toEqual([
        ['typescript', 'outdated'],
      ]);
    } else {
      expect(check).toMatchObject({ reason: expect.stringMatching(/\S/) });
    }
  });
});
