// The real xcode plugin driven through its generated `update` and `install`
// subcommands (#183, #213). xcode lists two kinds, `xcode-app` and
// `xcode-clt`, under the plugin id `xcode` and declares no subtypes, so a ref
// whose kind the host derived from the manifest misses both of the plugin's
// branches and the report's `kind/name` lookup. These cases hold that every
// ref reaches the plugin under the kind the plugin itself reports. The
// subcommands are taken directly rather than through `commandFor`, which picks
// `install` for a plugin declaring both verbs. No live subprocess: the mas
// call is a fixture, and `list()` is stubbed so the after snapshot can differ.

import type { CommandDef, SubCommandsDef } from 'citty';
import { runCommand } from 'citty';
import { type Mock, describe, expect, it, vi } from 'vitest';
import xcodePlugin from '../../plugins/xcode';
import { commandsFromManifest } from '../../src/commands/from-manifest';
import { FixtureExecRunner } from '../../src/exec/fixtures';
import type { PackageRef, PackageStatus, Plugin } from '../../src/plugins/types';
import { tempApplist } from '../fixtures/applist';
import { captureConsole, fakeDeps } from '../fixtures/fake-plugin';

const app: PackageRef = { kind: 'xcode-app', name: 'Xcode', id: '497799835' };
const clt: PackageRef = { kind: 'xcode-clt', name: 'Command Line Tools' };

function status(ref: PackageRef, outdated: boolean): PackageStatus {
  return {
    ref,
    installed: true,
    installedVersion: '1.0',
    updateStatus: outdated ? 'outdated' : 'current',
  };
}

/** The real plugin with its mutators spied on and, when given, `list()` answering in turn. */
function spiedXcode(listings: readonly PackageStatus[][] = []): Plugin {
  const list = vi.fn();
  for (const listing of listings) list.mockResolvedValueOnce(listing);
  return {
    ...xcodePlugin,
    ...(listings.length > 0 ? { list } : {}),
    install: vi.fn(xcodePlugin.install),
    update: vi.fn(xcodePlugin.update),
  };
}

describe('xcode refs keep the kind the plugin reports (#183, #213)', () => {
  const applist = tempApplist();
  const io = captureConsole();

  function subcommand(plugin: Plugin, verb: 'install' | 'update', logged: string[]): CommandDef {
    const runner = new FixtureExecRunner({
      // xcode elevates install and update (#732): the host asks sudo once,
      // then runs mas as `sudo -n`.
      fixtures: [
        { cmd: 'sudo', args: ['-n', '-v'], result: { stdout: '', stderr: '', exitCode: 0 } },
        {
          cmd: 'sudo',
          args: ['-n', 'env', 'MAS_NO_AUTO_INDEX=1', 'mas', 'upgrade', '497799835'],
          result: { stdout: '', stderr: '', exitCode: 0 },
        },
      ],
      onPath: ['mas', 'xcode-select', 'pkgutil', 'sudo'],
    });
    const log = {
      info: (m: string) => void logged.push(m),
      warn: () => {},
      error: () => {},
      debug: () => {},
    };
    const deps = { ...fakeDeps(applist, { log }), exec: runner };
    return (commandsFromManifest(plugin, deps).subCommands as SubCommandsDef)[verb] as CommandDef;
  }

  it.each([
    { after: [status(app, true), status(clt, true)], xcode: 'failed', exitCode: 1 },
    { after: [status(app, false), status(clt, false)], xcode: 'updated', exitCode: undefined },
  ])('update: the listed kinds reach update(), and Xcode reads $xcode', async (row) => {
    const plugin = spiedXcode([[status(app, true), status(clt, true)], row.after]);
    await runCommand(subcommand(plugin, 'update', []), { rawArgs: [] });

    const sent = (plugin.update as Mock).mock.calls.flatMap((c) => c[1] as PackageRef[]);
    expect(sent.map((r) => r.kind)).toEqual(['xcode-app', 'xcode-clt']);
    expect(io.stdout()).toMatch(new RegExp(`Xcode\\s+${row.xcode}`));
    expect(process.exitCode).toBe(row.exitCode ?? io.savedExitCode);
  });

  it.each([
    { name: 'Command Line Tools', kind: 'xcode-clt', dryRun: '[dry-run] xcode-select --install' },
    { name: 'Xcode', kind: 'xcode-app', dryRun: '[dry-run] mas install 497799835' },
  ])('install "$name": reaches install() as $kind and dry-runs its own command', async (row) => {
    const plugin = spiedXcode();
    const logged: string[] = [];
    await runCommand(subcommand(plugin, 'install', logged), { rawArgs: [row.name, '--dry-run'] });

    const sent = (plugin.install as Mock).mock.calls.flatMap((c) => c[1] as PackageRef[]);
    expect(sent.map((r) => r.kind)).toEqual([row.kind]);
    expect(logged).toContain(row.dryRun);
  });

  it('kindForName names no kind for a name it does not list, a prototype member included', () => {
    expect(xcodePlugin.kindForName?.('toString')).toBeUndefined();
    expect(xcodePlugin.kindForName?.('Instruments')).toBeUndefined();
  });
});
