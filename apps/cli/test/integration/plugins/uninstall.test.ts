// `uninstall()` on every bundle target (#343, ADR 0039, ADR 0082): the argv
// each backend's removal runs, what a dry run prints instead, brew's refusal
// mark, go's binary lookup, and the App Store's removal under the host's
// elevation. Driven through FixtureExecRunner, so a command with no fixture
// fails the test as a miss and nothing reaches a live subprocess.

import { describe, expect, it, vi } from 'vitest';
import appstorePlugin from '../../../plugins/appstore';
import brewPlugin from '../../../plugins/brew';
import cargoPlugin from '../../../plugins/cargo';
import goPlugin from '../../../plugins/go';
import npmPlugin from '../../../plugins/npm';
import pipPlugin from '../../../plugins/pip';
import pnpmPlugin from '../../../plugins/pnpm';
import { ErrMutateFailed } from '../../../src/errors';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import type { Elevation } from '../../../src/plugins/elevation';
import { applyRefs } from '../../../src/plugins/operations';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import type { PackageRef, Plugin, PluginContext } from '../../../src/plugins/types';

const ok = (cmd: string, args: readonly string[], stdout = ''): FixtureEntry => ({
  cmd,
  args: [...args],
  result: { stdout, stderr: '', exitCode: 0 },
});

/** A context over these fixtures, with every `info` line kept and every run recorded. */
function harness(fixtures: FixtureEntry[], onPath: string[] = []) {
  const logged: string[] = [];
  const exec = new FixtureExecRunner({ fixtures, onPath });
  const run = vi.spyOn(exec, 'run');
  const ctx: PluginContext = {
    exec,
    log: { info: (m) => logged.push(m), warn: () => {}, error: () => {}, debug: () => {} },
    signal: new AbortController().signal,
  };
  const calls = () => run.mock.calls.map(([cmd, args]) => [cmd, ...args].join(' '));
  return { ctx, logged, calls };
}

/** The failures an `uninstall()` threw, asserting the error class and its exit code. */
async function failuresOf(attempt: Promise<void>) {
  const err = await attempt.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ErrMutateFailed);
  expect((err as ErrMutateFailed).exitCode).toBe(1);
  return (err as ErrMutateFailed).failures;
}

describe('uninstall: the user-level targets', () => {
  it.each<[string, Plugin, PackageRef, boolean, string]>([
    ['npm', npmPlugin, { kind: 'npm', name: 'eslint' }, false, 'npm uninstall -g eslint'],
    ['pnpm', pnpmPlugin, { kind: 'pnpm', name: 'eslint' }, false, 'pnpm remove -g eslint'],
    ['pip', pipPlugin, { kind: 'pip', name: 'black' }, false, 'pip3 uninstall -y black'],
    ['cargo', cargoPlugin, { kind: 'cargo', name: 'ripgrep' }, false, 'cargo uninstall ripgrep'],
    [
      'brew formula',
      brewPlugin,
      { kind: 'formula', name: 'jq' },
      false,
      'brew uninstall --formula jq',
    ],
    [
      'brew formula, zap',
      brewPlugin,
      { kind: 'formula', name: 'jq' },
      true,
      'brew uninstall --formula jq',
    ],
    [
      'brew cask',
      brewPlugin,
      { kind: 'cask', name: 'iterm2' },
      false,
      'brew uninstall --cask iterm2',
    ],
    [
      'brew cask, zap',
      brewPlugin,
      { kind: 'cask', name: 'iterm2' },
      true,
      'brew uninstall --cask --zap iterm2',
    ],
  ])(
    '%s: runs the exact argv, and a dry run prints it and runs nothing',
    async (_, plugin, ref, zap, line) => {
      const [cmd, ...args] = line.split(' ') as [string, ...string[]];
      const wet = harness([ok(cmd, args)]);
      await plugin.uninstall?.(wet.ctx, [ref], { zap });
      expect(wet.calls()).toEqual([line]);

      const dry = harness([]);
      await plugin.uninstall?.(dry.ctx, [ref], { dryRun: true, zap });
      expect(dry.calls()).toEqual([]);
      expect(dry.logged).toEqual([`[dry-run] ${line}`]);
    },
  );

  it('brew: marks a removal Homebrew refuses as refused, and still runs the next ref', async () => {
    const refusal = [
      'Error: Refusing to uninstall /opt/homebrew/Cellar/openssl@3/3.3.1',
      'because it is required by curl, which is currently installed.',
    ].join('\n');
    const { ctx, calls } = harness([
      {
        cmd: 'brew',
        args: ['uninstall', '--formula', 'openssl@3'],
        result: { stdout: '', stderr: refusal, exitCode: 1 },
      },
      ok('brew', ['uninstall', '--formula', 'jq']),
    ]);
    const failures = await failuresOf(
      brewPlugin.uninstall?.(
        ctx,
        [
          { kind: 'formula', name: 'openssl@3' },
          { kind: 'formula', name: 'jq' },
        ],
        {},
      ) ?? Promise.resolve(),
    );

    expect(failures).toEqual([
      { ref: { kind: 'formula', name: 'openssl@3' }, message: refusal, refused: true },
    ]);
    expect(calls()).toEqual(['brew uninstall --formula openssl@3', 'brew uninstall --formula jq']);
  });
});

describe('uninstall: go deletes the installed binary', () => {
  // GOBIN empty and GOPATH with two entries: `go install` used the first
  // entry's bin. The v2 module installs `golangci-lint`, not `v2`.
  const env = ok('go', ['env', 'GOBIN', 'GOPATH'], '\n/Users/me/go:/Users/me/other\n');
  const scan = ok(
    'go',
    ['version', '-m', '/Users/me/go/bin'],
    [
      '/Users/me/go/bin/golangci-lint: go1.26.2',
      '\tpath\tgithub.com/golangci/golangci-lint/v2/cmd/golangci-lint/v2',
      '\tmod\tgithub.com/golangci/golangci-lint/v2\tv2.1.0\th1:abc=',
      '',
    ].join('\n'),
  );
  const lint: PackageRef = {
    kind: 'go',
    name: 'github.com/golangci/golangci-lint/v2/cmd/golangci-lint/v2',
  };
  const rm = 'rm /Users/me/go/bin/golangci-lint';

  it('removes the file `go version -m` names for the import path, and a dry run only prints it', async () => {
    const wet = harness([env, scan, ok('rm', ['/Users/me/go/bin/golangci-lint'])]);
    await goPlugin.uninstall?.(wet.ctx, [lint], {});
    expect(wet.calls().at(-1)).toBe(rm);

    const dry = harness([env, scan]);
    await goPlugin.uninstall?.(dry.ctx, [lint], { dryRun: true });
    expect(dry.calls().some((c) => c.startsWith('rm'))).toBe(false);
    expect(dry.logged).toEqual([`[dry-run] ${rm}`]);
  });

  it('fails a ref with no binary in the directory, still removes the next, and names failures in ref order', async () => {
    const dlv = ok(
      'go',
      ['version', '-m', '/Users/me/go/bin'],
      `${scan.result.stdout}${[
        '/Users/me/go/bin/dlv: go1.26.2',
        '\tpath\tgithub.com/go-delve/delve/cmd/dlv',
        '',
      ].join('\n')}`,
    );
    const busy = {
      cmd: 'rm',
      args: ['/Users/me/go/bin/golangci-lint'],
      result: { stdout: '', stderr: 'rm: Permission denied', exitCode: 1 },
    };
    const { ctx, calls } = harness([env, dlv, busy, ok('rm', ['/Users/me/go/bin/dlv'])]);
    const gone: PackageRef = { kind: 'go', name: 'golang.org/x/tools/gopls' };
    const delve: PackageRef = { kind: 'go', name: 'github.com/go-delve/delve/cmd/dlv' };
    const failures = await failuresOf(
      goPlugin.uninstall?.(ctx, [lint, gone, delve], {}) ?? Promise.resolve(),
    );

    expect(failures).toEqual([
      { ref: lint, message: 'rm: Permission denied' },
      { ref: gone, message: 'no binary for golang.org/x/tools/gopls in the go install directory' },
    ]);
    expect(calls()).toContain('rm /Users/me/go/bin/dlv');
  });
});

describe('uninstall: the App Store under elevation', () => {
  const pages: PackageRef = { kind: 'appstore', name: 'Pages', id: '409201541' };
  const keynote: PackageRef = { kind: 'appstore', name: 'Keynote', id: '409183694' };
  const sudoMas = (id: string) =>
    ok('sudo', ['-n', 'env', 'MAS_NO_AUTO_INDEX=1', 'mas', 'uninstall', id]);

  it.each<[string, Elevation, string[], number]>([
    [
      'granted: each ref runs as sudo -n env MAS_NO_AUTO_INDEX=1 mas uninstall <id>',
      { granted: true },
      [
        'sudo -n env MAS_NO_AUTO_INDEX=1 mas uninstall 409201541',
        'sudo -n env MAS_NO_AUTO_INDEX=1 mas uninstall 409183694',
      ],
      0,
    ],
    [
      'declined: no mas runs and each ref fails',
      { granted: false, reason: 'a password is required' },
      [],
      2,
    ],
  ])('%s', async (_, elevation, expected, failed) => {
    const { ctx, calls } = harness([sudoMas('409201541'), sudoMas('409183694')], ['mas']);
    const result = await applyRefs(appstorePlugin, ctx, 'uninstall', [pages, keynote], {
      elevation,
    });

    expect(calls()).toEqual(expected);
    expect(result.failures).toHaveLength(failed);
    if (!elevation.granted) {
      expect(result.failures.every((f) => f.message.includes(elevation.reason))).toBe(true);
    }
  });

  // mas 7 needs root to install and update too (#718, ADR 0101), so mas never
  // asks for the password itself, over the dashboard.
  it.each([
    ['install', 'install'],
    ['update', 'upgrade'],
  ] as const)('%s runs as sudo -n env MAS_NO_AUTO_INDEX=1 mas %s <id>', async (verb, masVerb) => {
    const args = ['-n', 'env', 'MAS_NO_AUTO_INDEX=1', 'mas', masVerb, '409201541'];
    const { ctx, calls } = harness([ok('sudo', args)], ['mas']);
    const result = await applyRefs(appstorePlugin, ctx, verb, [pages], {
      elevation: { granted: true },
    });

    expect(result.failures).toEqual([]);
    expect(calls()).toEqual([['sudo', ...args].join(' ')]);
  });

  it('prints the command under a dry run and calls nothing, sudo included', async () => {
    const { ctx, calls, logged } = harness([], ['mas']);
    const result = await applyRefs(appstorePlugin, ctx, 'uninstall', [pages], { dryRun: true });

    expect(result.failures).toEqual([]);
    expect(calls()).toEqual([]);
    expect(logged).toEqual(['[dry-run] mas uninstall 409201541']);
  });

  it('fails a ref with no id rather than removing by its display name', async () => {
    const { ctx, calls } = harness([sudoMas('409201541')], ['mas']);
    const nameless: PackageRef = { kind: 'appstore', name: 'Numbers' };
    const result = await applyRefs(appstorePlugin, ctx, 'uninstall', [nameless, pages], {
      elevation: { granted: true },
    });

    expect(result.failures).toEqual([
      { ref: nameless, message: 'no App Store id for Numbers, so mas cannot remove it' },
    ]);
    expect(calls()).toEqual(['sudo -n env MAS_NO_AUTO_INDEX=1 mas uninstall 409201541']);
  });
});

describe('the elevation surface', () => {
  it('names every operation a built-in runs as root', () => {
    const surface = Object.fromEntries(
      BUILTIN_PLUGINS.filter((p) => p.manifest.elevates).map((p) => [
        p.manifest.id,
        p.manifest.elevates,
      ]),
    );
    // xcode runs the same `mas install` and `mas upgrade` as appstore (#732).
    expect(surface).toEqual({
      system: ['install', 'update'],
      appstore: ['install', 'update', 'uninstall'],
      xcode: ['install', 'update'],
    });
  });
});
