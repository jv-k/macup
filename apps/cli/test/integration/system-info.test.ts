// #262: the system box's facts, read through the fixture runner. The facts
// are orientation for a bug report, so an unreadable one is null and the
// rest still arrive.

import { describe, expect, it } from 'vitest';
import { FixtureExecRunner } from '../../src/exec/fixtures';
import type { FixtureEntry } from '../../src/exec/fixtures';
import type { Plugin } from '../../src/plugins/types';
import { type SystemInfoDeps, collectSystemInfo } from '../../src/system-info';

function plugin(id: string, requires: string[]): Plugin {
  return { manifest: { id, supportedOS: ['darwin'], requires } } as unknown as Plugin;
}

const ok = (cmd: string, args: string[], stdout: string): FixtureEntry => ({
  cmd,
  args,
  result: { stdout, stderr: '', exitCode: 0 },
});

function deps(exec: FixtureExecRunner, plugins: Plugin[]): SystemInfoDeps {
  return {
    exec,
    env: { SHELL: '/bin/zsh' },
    signal: new AbortController().signal,
    plugins,
    platform: 'darwin',
    arch: 'arm64',
    macupVersion: '1.4.0',
  };
}

describe('collectSystemInfo', () => {
  it('reads every fact, and versions each available backend binary once', async () => {
    const exec = new FixtureExecRunner({
      fixtures: [
        ok(
          'sw_vers',
          [],
          'ProductName:\t\tmacOS\nProductVersion:\t\t26.7\nBuildVersion:\t\t25G227\n',
        ),
        ok('sysctl', ['-n', 'hw.model'], 'Mac16,11\n'),
        ok('sysctl', ['-n', 'machdep.cpu.brand_string'], 'Apple M4 Pro\n'),
        ok('sysctl', ['-n', 'hw.memsize'], '25769803776\n'),
        ok(
          'df',
          ['-k', '/'],
          'Filesystem     1024-blocks      Used Available Capacity iused     ifree %iused  Mounted on\n' +
            '/dev/disk3s1s1   482766932  24653828  18669600    57%  458736 186696000    0%   /\n',
        ),
        ok('brew', ['--version'], 'Homebrew 7.0.19-2-g1cb0bdd\n'),
        ok('mas', ['--version'], '1.8.6\n'),
      ],
      onPath: ['brew', 'mas', 'xcode-select'],
    });
    const plugins = [
      plugin('brew', ['brew']),
      plugin('appstore', ['mas']),
      plugin('xcode', ['mas', 'xcode-select']),
      plugin('npm', ['npm']),
    ];

    expect(await collectSystemInfo(deps(exec, plugins))).toEqual({
      os: { name: 'macOS Tahoe', version: '26.7', build: '25G227' },
      model: 'Mac16,11',
      chip: 'Apple M4 Pro',
      arch: 'arm64',
      memoryBytes: 25_769_803_776,
      disk: { freeBytes: 18_669_600 * 1024, totalBytes: 482_766_932 * 1024 },
      shell: '/bin/zsh',
      macupVersion: '1.4.0',
      backends: [
        { bin: 'brew', version: '7.0.19' },
        { bin: 'mas', version: '1.8.6' },
      ],
    });
  });

  it('reports each fact it cannot read as null and still returns the rest', async () => {
    const exec = new FixtureExecRunner({
      fixtures: [
        // A failing command, output with nothing to parse, and output that
        // is not a number each leave their fact unknown.
        { cmd: 'sw_vers', args: [], result: { stdout: '', stderr: 'boom', exitCode: 1 } },
        ok('sysctl', ['-n', 'hw.memsize'], 'not a number\n'),
        ok('df', ['-k', '/'], 'df: /: No such file or directory\n'),
        ok('softwareupdate', ['--version'], ''),
      ],
      onPath: ['softwareupdate'],
    });
    const info = await collectSystemInfo({
      ...deps(exec, [plugin('system', ['softwareupdate'])]),
      env: {},
    });

    expect(info).toEqual({
      os: { name: null, version: null, build: null },
      model: null,
      chip: null,
      arch: 'arm64',
      memoryBytes: null,
      disk: null,
      shell: null,
      macupVersion: '1.4.0',
      backends: [{ bin: 'softwareupdate', version: null }],
    });
  });
});
