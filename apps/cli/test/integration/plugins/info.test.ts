// Each built-in plugin's `infoCommand` (#497, ADR 0094) against the
// FixtureExecRunner: the backend's own info command for one package, worked
// out without running it, then run by the host's `runInfoCommand`. No live
// subprocess: a call with no fixture throws, so a plugin that runs a command
// other than the one named here fails.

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
import { infoCommandLine, packageInfo, runInfoCommand } from '../../../src/plugins/operations';
import type {
  ExecResult,
  ExecRunOptions,
  ExecRunner,
  InfoCommand,
  PackageRef,
  Plugin,
  PluginContext,
} from '../../../src/plugins/types';

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

/** One call a plugin made through the runner, with the options it passed. */
interface Call {
  readonly cmd: string;
  readonly args: readonly string[];
  readonly opts: ExecRunOptions | undefined;
}

/** A FixtureExecRunner that keeps every call, so a test can count the lookups. */
class RecordingRunner implements ExecRunner {
  readonly calls: Call[] = [];
  private readonly inner: FixtureExecRunner;

  constructor(fixtures: readonly FixtureEntry[]) {
    this.inner = new FixtureExecRunner({ fixtures });
  }

  run(cmd: string, args: readonly string[], opts?: ExecRunOptions): Promise<ExecResult> {
    this.calls.push({ cmd, args, opts });
    return this.inner.run(cmd, args);
  }

  onPath(cmd: string): boolean {
    return this.inner.onPath(cmd);
  }
}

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

const ctxWith = (exec: ExecRunner): PluginContext => ({
  exec,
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

const MAS_LIST = { cmd: 'mas', args: ['list'], result: ok('1333542190 1Password 7 (7.9.11)\n') };

const MAS_ENV = { MAS_NO_AUTO_INDEX: '1' };

interface Case {
  readonly name: string;
  readonly plugin: Plugin;
  readonly ref: PackageRef;
  /** The lookups working out the command runs, in order, each once. */
  readonly lookups: readonly FixtureEntry[];
  /** The command it works out. */
  readonly command: InfoCommand;
  /** What the command prints when it runs. */
  readonly stdout: string;
}

const CASES: readonly Case[] = [
  {
    name: 'brew, a formula',
    plugin: brew,
    ref: { kind: 'formula', name: 'git' },
    lookups: [],
    command: { cmd: 'brew', args: ['info', 'git'] },
    stdout: '==> git: stable 2.43.0\n',
  },
  {
    name: 'brew, a cask',
    plugin: brew,
    ref: { kind: 'cask', name: 'iterm2' },
    lookups: [],
    command: { cmd: 'brew', args: ['info', '--cask', 'iterm2'] },
    stdout: '==> iterm2: 3.5.0\n',
  },
  {
    name: 'npm',
    plugin: npm,
    ref: { kind: 'npm', name: 'typescript' },
    lookups: [],
    command: { cmd: 'npm', args: ['view', 'typescript'] },
    stdout: 'typescript@5.4.5\n',
  },
  {
    name: 'pnpm',
    plugin: pnpm,
    ref: { kind: 'pnpm', name: 'turbo' },
    lookups: [],
    command: { cmd: 'pnpm', args: ['view', 'turbo'] },
    stdout: 'turbo@2.0.0\n',
  },
  {
    name: 'pip',
    plugin: pip,
    ref: { kind: 'pip', name: 'httpie' },
    lookups: [],
    command: { cmd: 'pip3', args: ['show', 'httpie'] },
    stdout: 'Name: httpie\n',
  },
  {
    name: 'cargo',
    plugin: cargo,
    ref: { kind: 'cargo', name: 'ripgrep' },
    lookups: [],
    command: { cmd: 'cargo', args: ['info', 'ripgrep'] },
    stdout: 'ripgrep #search\n',
  },
  {
    name: 'go, on the binary that has the import path',
    plugin: go,
    ref: { kind: 'go', name: 'golang.org/x/tools/gopls' },
    lookups: GO_BIN,
    command: { cmd: 'go', args: ['version', '-m', '/Users/me/go/bin/gopls'] },
    stdout: '/Users/me/go/bin/gopls: go1.22.0\n',
  },
  {
    name: 'appstore, by the app id the listing carries',
    plugin: appstore,
    ref: { kind: 'appstore', name: '1Password 7', id: '1333542190' },
    lookups: [],
    command: { cmd: 'mas', args: ['info', '1333542190'], env: MAS_ENV },
    stdout: '1Password 7 7.9.11\n',
  },
  {
    name: 'appstore, by a typed name, through the id mas list gives it',
    plugin: appstore,
    ref: { kind: 'appstore', name: '1Password 7' },
    lookups: [MAS_LIST],
    command: { cmd: 'mas', args: ['info', '1333542190'], env: MAS_ENV },
    stdout: '1Password 7 7.9.11\n',
  },
];

/** The fixture that answers `command` with `stdout`. */
const answering = ({ command, stdout }: Case): FixtureEntry => ({
  cmd: command.cmd,
  args: command.args,
  result: ok(stdout),
});

describe("each built-in plugin's infoCommand (#497)", () => {
  // Catches a plugin that names the wrong command, misses the cask flag,
  // passes go's import path where the binary goes, or hands mas a name; one
  // that runs the command while working it out, which would leave the
  // Dashboard nothing to show first; and a lookup that runs twice.
  it.each(CASES)(
    '$name works out its command from its lookups, each once, and runs nothing more',
    async (c) => {
      const runner = new RecordingRunner([...c.lookups, answering(c)]);
      expect(await c.plugin.infoCommand?.(ctxWith(runner), c.ref)).toEqual(c.command);
      expect(runner.calls.map(({ cmd, args }) => ({ cmd, args }))).toEqual(
        c.lookups.map(({ cmd, args }) => ({ cmd, args })),
      );
    },
  );

  // Catches a command that runs under the wrong environment or not as a
  // query, an output that differs from `macup <plugin> info`'s, and a lookup
  // that runs again when the command runs.
  it.each(CASES)(
    '$name answers its output through packageInfo, with each lookup once',
    async (c) => {
      const runner = new RecordingRunner([...c.lookups, answering(c)]);
      const info = await packageInfo(c.plugin, ctxWith(runner), c.ref);
      expect(info).toEqual({ command: infoCommandLine(c.command), lines: [c.stdout.trimEnd()] });
      expect(runner.calls).toHaveLength(c.lookups.length + 1);
      expect(runner.calls.at(-1)).toMatchObject({
        cmd: c.command.cmd,
        args: c.command.args,
        opts: { kind: 'query', ...(c.command.env === undefined ? {} : { env: c.command.env }) },
      });
    },
  );

  // Catches a go info that runs `go version -m` on a path no binary has, and
  // a failure that escapes the CLI's error boundary as a stack trace.
  it('go throws ErrInfoFailed for an import path with no binary in the install directory', async () => {
    const runner = new RecordingRunner(GO_BIN);
    expectInfoFailed(
      await rejection(go.infoCommand?.(ctxWith(runner), { kind: 'go', name: 'example.com/none' })),
      'No binary for example.com/none in the go install directory',
    );
  });

  // Catches an App Store info that hands mas a name it cannot look up.
  it('appstore throws ErrInfoFailed for a name mas list does not know', async () => {
    const runner = new RecordingRunner([MAS_LIST]);
    expectInfoFailed(
      await rejection(
        appstore.infoCommand?.(ctxWith(runner), { kind: 'appstore', name: 'Keynote' }),
      ),
      'No App Store id for Keynote, so mas cannot show it',
    );
  });
});

describe('runInfoCommand, the host step that runs every info command', () => {
  // Catches trailing blank lines kept as empty rows, and a failure that comes
  // back as output rather than an error naming the command.
  it('keeps the lines up to the last one printed, and throws ErrInfoFailed naming the command on a non-zero exit', async () => {
    const ctx = ctxWith(
      new RecordingRunner([
        { cmd: 'brew', args: ['info', 'git'], result: ok('==> git\n\nFrom: core\n\n\n') },
        {
          cmd: 'brew',
          args: ['info', 'nope'],
          result: { stdout: '', stderr: 'Error: No available formula', exitCode: 1 },
        },
      ]),
    );
    expect(await runInfoCommand(ctx, { cmd: 'brew', args: ['info', 'git'] })).toEqual({
      command: 'brew info git',
      lines: ['==> git', '', 'From: core'],
    });
    expectInfoFailed(
      await rejection(runInfoCommand(ctx, { cmd: 'brew', args: ['info', 'nope'] })),
      'brew info nope exited 1: Error: No available formula',
    );
  });

  // Catches a command that printed nothing drawn as one empty row.
  it('answers no lines for a command that printed nothing', async () => {
    const ctx = ctxWith(
      new RecordingRunner([{ cmd: 'pip3', args: ['show', 'x'], result: ok('\n') }]),
    );
    expect(await runInfoCommand(ctx, { cmd: 'pip3', args: ['show', 'x'] })).toEqual({
      command: 'pip3 show x',
      lines: [],
    });
  });
});
