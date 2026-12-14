// One backend's check for the dashboard (ADR 0064, #261): the list operation
// over the backend, classified so a missing backend is unavailable and any
// other error is a failure, and neither stops the rest of the dashboard. A
// check that did not load says what happened, and names no key (#518). Each
// check has a time limit, longer for brew (#303).

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import xcodePlugin from '../../../plugins/xcode';
import { checkBackend, checkTimeoutMs } from '../../../src/dashboard/checks';
import { ErrPluginUnavailable } from '../../../src/errors';
import { FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';
import { tempApplist } from '../../fixtures/applist';

const NPM_RECORDING = join(__dirname, '../../fixtures/recordings/npm.json');

// A backend whose commands are all on PATH, unavailable for a reason of its own.
const npmTooOld = {
  ...npmPlugin,
  manifest: { ...npmPlugin.manifest, id: 'npm-old' },
  check: async () => {
    throw new ErrPluginUnavailable('npm-old', 'npm 6 is too old');
  },
};

describe('checkBackend', () => {
  const applist = tempApplist();

  it.each([
    { outcome: 'loaded', plugin: npmPlugin, recorded: true, onPath: ['npm'], reason: undefined },
    {
      outcome: 'unavailable',
      plugin: npmPlugin,
      recorded: true,
      onPath: [],
      reason:
        /^The npm command is not installed\. Install it, or disable npm in Settings \(alt\+,\)\.$/,
    },
    {
      // A backend with no applist key is disabled the same way (ADR 0099).
      outcome: 'unavailable',
      plugin: xcodePlugin,
      recorded: true,
      onPath: [],
      reason:
        /^The mas command is not installed\. Install it, or disable xcode in Settings \(alt\+,\)\.$/,
    },
    {
      outcome: 'failed',
      plugin: npmPlugin,
      recorded: false,
      onPath: ['npm'],
      reason: /^The npm check failed\. Fixture miss: [^—]+\.$/,
    },
    {
      outcome: 'unavailable',
      plugin: npmTooOld,
      recorded: true,
      onPath: ['npm'],
      reason:
        /^The npm-old plugin is not available \(npm 6 is too old\)\. Fix that, or disable npm-old in Settings \(alt\+,\)\.$/,
    },
  ])(
    'reads as $outcome for $plugin.manifest.id',
    async ({ outcome, plugin, recorded, onPath, reason }) => {
      const store = await applist.store('npm: [typescript]\n');
      const exec = new FixtureExecRunner({
        fixtures: recorded ? await loadFixtures(NPM_RECORDING) : [],
        onPath,
      });

      const check = await checkBackend(
        plugin,
        { exec, signal: new AbortController().signal },
        store,
      );

      expect(check.state).toBe(outcome);
      if (check.state === 'loaded') {
        // Everything installed, as `macup npm list --all` lists it, so an
        // untracked package reaches the table too (#331).
        expect(check.statuses.map((s) => [s.ref.name, s.updateStatus])).toEqual([
          ['typescript', 'outdated'],
          ['nodemon', 'current'],
          ['eslint', 'outdated'],
          ['bun', 'current'],
        ]);
      } else {
        expect(check).toMatchObject({ reason: expect.stringMatching(reason as RegExp) });
      }
    },
  );
});

// #399 part 8: the limit is the plugin's own declaration (ADR 0084), so a
// backend the dashboard has never heard of times out at the limit it names.
describe('checkBackend under a declared time limit', () => {
  const applist = tempApplist();

  it('times out at the checkTimeoutMs the manifest declares, and says how long it waited', async () => {
    const slow = {
      ...npmPlugin,
      manifest: { ...npmPlugin.manifest, id: 'slowpoke', checkTimeoutMs: 20 },
      list: () => new Promise<never>(() => {}),
    };
    const exec = new FixtureExecRunner({ fixtures: [], onPath: ['npm'] });
    const check = await checkBackend(
      slow,
      { exec, signal: new AbortController().signal },
      await applist.store('npm: []\n'),
    );
    expect(check).toEqual({
      state: 'timed-out',
      reason: 'The slowpoke check took longer than 1 second.',
    });
  });
});

describe('checkTimeoutMs', () => {
  it('gives brew 90 seconds for brew outdated, and every other backend 30', () => {
    expect([brewPlugin, npmPlugin, xcodePlugin].map(checkTimeoutMs)).toEqual([
      90_000, 30_000, 30_000,
    ]);
  });
});
