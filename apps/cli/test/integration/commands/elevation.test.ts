// Operation-scoped elevation (ADR 0040, ADR 0075, #119): the host, not the
// plugin, pre-authorizes once before the batch renders, then runs the declared
// operation's commands under `sudo -n` through the ExecRunner. Driven with the
// real `system` plugin, the first plugin to declare `elevates`, on a fixture
// runner: no live subprocess and no real sudo.
//
// What these prove is the shape of the calls. Whether the real `softwareupdate`
// accepts a `sudo -n` invocation is the maintainer's check on real hardware.
// That a declined elevation fails only its own backend's refs, and keeps them
// off the Run record, is the Update run's rule (test/integration/plugins/run.test.ts).

import { type CommandDef, type SubCommandsDef, runCommand } from 'citty';
import { describe, expect, it } from 'vitest';
import systemPlugin from '../../../plugins/system';
import type { CommandDeps } from '../../../src/commands/from-manifest';
import { commandsFromManifest } from '../../../src/commands/from-manifest';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ExecResult, ExecRunOptions, ExecRunner } from '../../../src/plugins/types';
import { tempApplist } from '../../fixtures/applist';
import { captureConsole } from '../../fixtures/fake-plugin';
import { RecordingRunner } from '../../fixtures/recording-runner';

const LABEL = 'Safari17.5-20H30SafariSeed1';
const INSTALL = ['softwareupdate', '--install', LABEL, '--verbose'];

const result = (exitCode: number, stderr = ''): ExecResult => ({ stdout: '', stderr, exitCode });

/**
 * A Mac with pending system updates: `softwareupdate -l` lists what is still
 * pending, and a successful elevated install takes its label off the list.
 * Every other command must have a fixture, so an unexpected `sudo` call fails
 * the test as a fixture miss.
 */
class SystemMachine extends FixtureExecRunner {
  private readonly pending: Set<string>;

  constructor(fixtures: readonly FixtureEntry[], pending: readonly string[] = [LABEL]) {
    super({ fixtures, onPath: ['softwareupdate', 'sudo'] });
    this.pending = new Set(pending);
  }

  override async run(
    cmd: string,
    args: readonly string[],
    _opts?: ExecRunOptions,
  ): Promise<ExecResult> {
    if (cmd === 'softwareupdate' && args[0] === '-l') {
      const rows = [...this.pending].map((l) => `* Label: ${l}\n\tTitle: ${l}, Version: 1,\n`);
      return { stdout: rows.join(''), stderr: '', exitCode: 0 };
    }
    const r = await super.run(cmd, args);
    if (cmd === 'sudo' && args[1] === 'softwareupdate' && r.exitCode === 0) {
      this.pending.delete(args[3] as string);
    }
    return r;
  }
}

/** The system machine behind a runner that records every command line it is asked to run. */
const machine = (fixtures: readonly FixtureEntry[]): RecordingRunner =>
  new RecordingRunner(new SystemMachine(fixtures));

const sudoCalls = (exec: RecordingRunner): string[] =>
  exec.calls.filter((c) => c.startsWith('sudo'));

const applist = tempApplist();

function depsFor(exec: ExecRunner, overrides: Partial<CommandDeps>): CommandDeps {
  return {
    exec,
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    getStore: applist.open(''),
    suppressBar: true,
    signal: new AbortController().signal,
    ...overrides,
  };
}

function systemCommand(
  verb: 'install' | 'update',
  exec: ExecRunner,
  overrides: Partial<CommandDeps> = {},
): CommandDef {
  const deps = depsFor(exec, overrides);
  return (commandsFromManifest(systemPlugin, deps).subCommands as SubCommandsDef)[
    verb
  ] as CommandDef;
}

describe('system install and update run elevated (#119)', () => {
  const io = captureConsole();

  it.each([
    ['install', 'installed'],
    ['update', 'updated'],
  ] as const)(
    '%s pre-authorizes with sudo -v, then runs softwareupdate under sudo -n',
    async (verb, outcome) => {
      const exec = machine([
        { cmd: 'sudo', args: ['-v'], result: result(0) },
        { cmd: 'sudo', args: ['-n', ...INSTALL], result: result(0) },
      ]);
      await runCommand(systemCommand(verb, exec, { interactive: true }), { rawArgs: [LABEL] });

      expect(sudoCalls(exec)).toEqual(['sudo -v', `sudo -n ${INSTALL.join(' ')}`]);
      expect(exec.calls).not.toContain(INSTALL.join(' '));
      expect(io.stdout()).toMatch(new RegExp(`${LABEL}\\s+${outcome}`));
      expect(process.exitCode).not.toBe(1);
    },
  );

  // A refusal at a terminal and a run with no terminal at all end the same
  // way: softwareupdate never runs, the label is reported failed with sudo's
  // reason, and the run exits 1. Without a terminal the check must be one
  // that cannot prompt, or an unattended run would hang.
  it.each([
    {
      interactive: true,
      validate: ['-v'],
      stderr: 'Sorry, try again.\nsudo: 3 incorrect password attempts',
    },
    { interactive: false, validate: ['-n', '-v'], stderr: 'sudo: a password is required' },
  ])(
    'a declined elevation (interactive: $interactive) is a reported shortfall, not a run',
    async ({ interactive, validate, stderr }) => {
      const exec = machine([{ cmd: 'sudo', args: validate, result: result(1, stderr) }]);
      await runCommand(systemCommand('update', exec, { interactive }), { rawArgs: [LABEL] });

      expect(sudoCalls(exec)).toEqual([`sudo ${validate.join(' ')}`]);
      expect(exec.calls.some((c) => c.includes('--install'))).toBe(false);
      const out = io.stdout();
      expect(out).toMatch(new RegExp(`${LABEL}\\s+failed`));
      expect(out).toContain(stderr.split('\n')[0]);
      expect(process.exitCode).toBe(1);
    },
  );

  it('--dry-run prints the command and asks sudo nothing', async () => {
    // No sudo fixture: any sudo call is a fixture miss and fails the run.
    const exec = machine([]);
    const info: string[] = [];
    const log = {
      info: (m: string) => info.push(m),
      warn: () => {},
      error: () => {},
      debug: () => {},
    };
    await runCommand(systemCommand('install', exec, { interactive: true, log }), {
      rawArgs: [LABEL, '--dry-run'],
    });

    expect(sudoCalls(exec)).toEqual([]);
    expect(info).toContain(`[dry-run] ${INSTALL.join(' ')}`);
    expect(io.stderr() + io.stdout()).toContain('sudo -n <command>');
    expect(process.exitCode).not.toBe(1);
  });
});
