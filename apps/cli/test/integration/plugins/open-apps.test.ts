// #254, ADR 0077: the host decides which packages wait for their app to quit.
// A plugin names the bundle each ref installs, one `lsappinfo list` call
// says which bundles are running, and the quit loop asks each app to quit
// and watches `lsappinfo` until it is gone or the time runs out.

import { describe, expect, it } from 'vitest';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import { type OpenApp, findOpenApps, quitApps } from '../../../src/plugins/open-apps';
import type { ExecRunner, PackageRef, Plugin, PluginContext } from '../../../src/plugins/types';
import { commandsRun, lsappinfo, queuedRunner } from '../../fixtures/open-apps';

const silent = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

function ctxOf(exec: ExecRunner): PluginContext {
  return { exec, log: silent, signal: new AbortController().signal };
}

const cask = (name: string): PackageRef => ({ kind: 'cask', name });

function plugin(id: string, appBundles?: Plugin['appBundles']): Plugin {
  return {
    manifest: { id } as Plugin['manifest'],
    check: async () => {},
    list: async () => [],
    ...(appBundles ? { appBundles } : {}),
  };
}

describe('findOpenApps', () => {
  it('matches every plugin’s bundles against one lsappinfo call, and skips a package with no app', async () => {
    const brew = plugin('brew', async () => [
      '/Applications/iTerm.app',
      undefined,
      '/Applications/Zed.app',
    ]);
    const npm = plugin('npm');
    const fixtures: FixtureEntry[] = [
      {
        cmd: 'lsappinfo',
        args: ['list'],
        result: lsappinfo('/System/Finder.app', '/Applications/iTerm.app'),
      },
    ];
    // strictConsume: a second lsappinfo call would throw.
    const ctx = ctxOf(new FixtureExecRunner({ fixtures, strictConsume: true }));

    const open = await findOpenApps(
      [
        { plugin: brew, refs: [cask('iterm2'), cask('font-x'), cask('zed')] },
        { plugin: npm, refs: [{ kind: 'npm', name: 'eslint' }] },
      ],
      ctx,
    );
    expect(open).toEqual([
      { pluginId: 'brew', ref: cask('iterm2'), bundlePath: '/Applications/iTerm.app' },
    ]);
  });

  it.each([
    {
      when: 'lsappinfo fails',
      appBundles: async () => ['/Applications/iTerm.app'],
      fixtures: [
        { cmd: 'lsappinfo', args: ['list'], result: { stdout: '', stderr: 'no', exitCode: 1 } },
      ],
    },
    {
      when: 'the plugin cannot name its bundles',
      appBundles: async () => {
        throw new Error('brew info failed');
      },
      fixtures: [
        { cmd: 'lsappinfo', args: ['list'], result: lsappinfo('/Applications/iTerm.app') },
      ],
    },
  ])('holds back nothing when $when', async ({ appBundles, fixtures }) => {
    const ctx = ctxOf(new FixtureExecRunner({ fixtures }));
    await expect(
      findOpenApps([{ plugin: plugin('brew', appBundles), refs: [cask('iterm2')] }], ctx),
    ).resolves.toEqual([]);
  });
});

describe('quitApps', () => {
  const iterm: OpenApp = {
    pluginId: 'brew',
    ref: cask('iterm2'),
    bundlePath: '/Applications/iTerm.app',
  };

  // The listing is the verdict: polled until the app is gone, or once more
  // than the timeout allows at the poll interval.
  it.each([
    { when: 'the app quits', answers: [lsappinfo()], stillOpen: [] as OpenApp[], polls: 1 },
    {
      when: 'the app outlasts the timeout',
      answers: [lsappinfo('/Applications/iTerm.app')],
      stillOpen: [iterm],
      polls: 4,
    },
  ])(
    'asks the app to quit, then watches lsappinfo: $when',
    async ({ answers, stillOpen, polls }) => {
      const { exec, run } = queuedRunner(answers);
      const left = await quitApps(ctxOf(exec), [iterm], {
        timeoutMs: 1500,
        pollMs: 500,
        sleep: async () => {},
      });

      expect(left).toEqual(stillOpen);
      expect(commandsRun(run)).toEqual([
        'osascript -e quit app "iTerm"',
        ...Array(polls).fill('lsappinfo list'),
      ]);
    },
  );
});
