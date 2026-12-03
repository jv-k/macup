// #254, ADR 0073: the host decides which packages wait for their app to quit.
// A plugin names the bundle each ref installs, one `lsappinfo list` call
// says which bundles are running, and the quit loop asks each app to quit
// and watches `lsappinfo` until it is gone or the time runs out.

import { describe, expect, it, vi } from 'vitest';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import { type OpenApp, findOpenApps, quitApps } from '../../../src/plugins/open-apps';
import type {
  ExecResult,
  ExecRunner,
  PackageRef,
  Plugin,
  PluginContext,
} from '../../../src/plugins/types';

const silent = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

function ctxOf(exec: ExecRunner): PluginContext {
  return { exec, log: silent, signal: new AbortController().signal };
}

// What `lsappinfo list` prints, trimmed to the line the match reads.
function lsappinfo(...paths: string[]): ExecResult {
  const stdout = paths
    .map((p, i) => `${i + 1}) "${p}" ASN:0x0-0x${i}:\n    bundle path="${p}"\n    pid = ${i}`)
    .join('\n');
  return { stdout, stderr: '', exitCode: 0 };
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

  // A runner whose lsappinfo answers come from a queue, the last one repeating,
  // so a test can make an app go away after its quit.
  function sequenced(answers: ExecResult[]) {
    const calls: string[] = [];
    const exec: ExecRunner = {
      run: async (cmd, args) => {
        calls.push([cmd, ...args].join(' '));
        if (cmd === 'osascript') return { stdout: '', stderr: '', exitCode: 0 };
        return answers.length > 1 ? (answers.shift() as ExecResult) : (answers[0] as ExecResult);
      },
      onPath: () => true,
    };
    return { exec, calls };
  }

  it.each([
    { when: 'the app quits', answers: [lsappinfo()], stillOpen: [] as OpenApp[], sleeps: 0 },
    {
      when: 'the app outlasts the timeout',
      answers: [lsappinfo('/Applications/iTerm.app')],
      stillOpen: [iterm],
      sleeps: 3,
    },
  ])(
    'asks the app to quit, then watches lsappinfo: $when',
    async ({ answers, stillOpen, sleeps }) => {
      const { exec, calls } = sequenced(answers);
      const sleep = vi.fn(async () => {});
      const left = await quitApps(ctxOf(exec), [iterm], { timeoutMs: 1500, pollMs: 500, sleep });

      expect(calls[0]).toBe('osascript -e quit app "iTerm"');
      expect(left).toEqual(stillOpen);
      expect(sleep).toHaveBeenCalledTimes(sleeps);
    },
  );
});
