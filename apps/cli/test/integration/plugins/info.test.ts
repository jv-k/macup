// Each built-in plugin's `info` (#497) against the FixtureExecRunner: the
// backend's own info command for one package, and what it printed as lines.
// No live subprocess: a call with no fixture throws, so a plugin that runs a
// command other than the one named here fails.

import { describe, expect, it } from 'vitest';
import appstore from '../../../plugins/appstore';
import brew from '../../../plugins/brew';
import cargo from '../../../plugins/cargo';
import go from '../../../plugins/go';
import npm from '../../../plugins/npm';
import pip from '../../../plugins/pip';
import pnpm from '../../../plugins/pnpm';
import { ErrInfoFailed } from '../../../src/errors';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import { runInfo } from '../../../src/plugins/helpers';
import type { PackageRef, Plugin, PluginContext } from '../../../src/plugins/types';

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

/** What a call rejected with, so a test can check its class and exit code as well as its words. */
const rejection = (call: Promise<unknown> | undefined): Promise<unknown> =>
  (call ?? Promise.resolve()).then(
    () => undefined,
    (err: unknown) => err,
  );

/** Holds `err` to an ErrInfoFailed that exits 1 and says `message`. */
function expectInfoFailed(err: unknown, message: string): void {
  expect(err).toBeInstanceOf(ErrInfoFailed);
  expect(err).toMatchObject({ exitCode: 1, message });
}

const ctxFor = (fixtures: readonly FixtureEntry[]): PluginContext => ({
  exec: new FixtureExecRunner({ fixtures }),
  log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  signal: new AbortController().signal,
});

// The go install directory holds two binaries. gopls is the one asked about.
const GO_BIN = [
  { cmd: 'go', args: ['env', 'GOBIN', 'GOPATH'], result: ok('\n/Users/me/go\n') },
  {
    cmd: 'go',
    args: ['version', '-m', '/Users/me/go/bin'],
    result: ok(
      [
        '/Users/me/go/bin/gopls: go1.22.0',
        '\tpath\tgolang.org/x/tools/gopls',
        '\tmod\tgolang.org/x/tools/gopls\tv0.15.0\th1:abc=',
        '/Users/me/go/bin/dlv: go1.22.0',
        '\tpath\tgithub.com/go-delve/delve/cmd/dlv',
        '',
      ].join('\n'),
    ),
  },
];

interface Case {
  readonly name: string;
  readonly plugin: Plugin;
  readonly ref: PackageRef;
  readonly fixtures: readonly FixtureEntry[];
  readonly command: string;
}

const CASES: readonly Case[] = [
  {
    name: 'brew, a formula',
    plugin: brew,
    ref: { kind: 'formula', name: 'git' },
    fixtures: [{ cmd: 'brew', args: ['info', 'git'], result: ok('==> git: stable 2.43.0\n') }],
    command: 'brew info git',
  },
  {
    name: 'brew, a cask',
    plugin: brew,
    ref: { kind: 'cask', name: 'iterm2' },
    fixtures: [
      { cmd: 'brew', args: ['info', '--cask', 'iterm2'], result: ok('==> iterm2: 3.5.0\n') },
    ],
    command: 'brew info --cask iterm2',
  },
  {
    name: 'npm',
    plugin: npm,
    ref: { kind: 'npm', name: 'typescript' },
    fixtures: [{ cmd: 'npm', args: ['view', 'typescript'], result: ok('typescript@5.4.5\n') }],
    command: 'npm view typescript',
  },
  {
    name: 'pnpm',
    plugin: pnpm,
    ref: { kind: 'pnpm', name: 'turbo' },
    fixtures: [{ cmd: 'pnpm', args: ['view', 'turbo'], result: ok('turbo@2.0.0\n') }],
    command: 'pnpm view turbo',
  },
  {
    name: 'pip',
    plugin: pip,
    ref: { kind: 'pip', name: 'httpie' },
    fixtures: [{ cmd: 'pip3', args: ['show', 'httpie'], result: ok('Name: httpie\n') }],
    command: 'pip3 show httpie',
  },
  {
    name: 'cargo',
    plugin: cargo,
    ref: { kind: 'cargo', name: 'ripgrep' },
    fixtures: [{ cmd: 'cargo', args: ['info', 'ripgrep'], result: ok('ripgrep #search\n') }],
    command: 'cargo info ripgrep',
  },
  {
    name: 'go, on the binary that has the import path',
    plugin: go,
    ref: { kind: 'go', name: 'golang.org/x/tools/gopls' },
    fixtures: [
      ...GO_BIN,
      {
        cmd: 'go',
        args: ['version', '-m', '/Users/me/go/bin/gopls'],
        result: ok('/Users/me/go/bin/gopls: go1.22.0\n'),
      },
    ],
    command: 'go version -m /Users/me/go/bin/gopls',
  },
  {
    name: 'appstore, by the app id the listing carries',
    plugin: appstore,
    ref: { kind: 'appstore', name: '1Password 7', id: '1333542190' },
    fixtures: [{ cmd: 'mas', args: ['info', '1333542190'], result: ok('1Password 7 7.9.11\n') }],
    command: 'mas info 1333542190',
  },
  {
    name: 'appstore, by a typed name, through the id mas list gives it',
    plugin: appstore,
    ref: { kind: 'appstore', name: '1Password 7' },
    fixtures: [
      { cmd: 'mas', args: ['list'], result: ok('1333542190 1Password 7 (7.9.11)\n') },
      { cmd: 'mas', args: ['info', '1333542190'], result: ok('1Password 7 7.9.11\n') },
    ],
    command: 'mas info 1333542190',
  },
];

describe("each built-in plugin's info (#497)", () => {
  // Catches a plugin that runs the wrong command, misses the cask flag,
  // passes go's import path where the binary goes, or hands mas a name.
  it.each(CASES)('$name runs `$command`', async ({ plugin, ref, fixtures, command }) => {
    const stdout = fixtures.at(-1)?.result.stdout ?? '';
    const info = await plugin.info?.(ctxFor(fixtures), ref);
    expect(info).toEqual({ command, lines: [stdout.trimEnd()] });
  });

  // Catches a go info that runs `go version -m` on a path no binary has, and
  // a failure that escapes the CLI's error boundary as a stack trace.
  it('go throws ErrInfoFailed for an import path with no binary in the install directory', async () => {
    expectInfoFailed(
      await rejection(go.info?.(ctxFor(GO_BIN), { kind: 'go', name: 'example.com/none' })),
      'No binary for example.com/none in the go install directory',
    );
  });
});

describe('runInfo, the helper under every plugin', () => {
  // Catches trailing blank lines kept as empty rows, and a failure that comes
  // back as output rather than an error naming the command.
  it('keeps the lines up to the last one printed, and throws ErrInfoFailed naming the command on a non-zero exit', async () => {
    const ctx = ctxFor([
      { cmd: 'brew', args: ['info', 'git'], result: ok('==> git\n\nFrom: core\n\n\n') },
      {
        cmd: 'brew',
        args: ['info', 'nope'],
        result: { stdout: '', stderr: 'Error: No available formula', exitCode: 1 },
      },
    ]);
    expect(await runInfo(ctx, ['brew', ['info', 'git']])).toEqual({
      command: 'brew info git',
      lines: ['==> git', '', 'From: core'],
    });
    expectInfoFailed(
      await rejection(runInfo(ctx, ['brew', ['info', 'nope']])),
      'brew info nope exited 1: Error: No available formula',
    );
  });
});
