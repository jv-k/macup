// `macup undo --run` (#252, ADR 0078): an update run records what it is
// about to change, and the undo puts each package back to the recorded
// version through its plugin's `rollback`, against a FixtureExecRunner. A
// backend with no rollback is reported not reverted. Which entries a run
// records is proven at `recordUpdateRun` (test/integration/config/runs.test.ts),
// the exit code at `exitCodeFor` (test/unit/plugins/mutation-report.test.ts).

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CommandDef, type SubCommandsDef, parseArgs, runCommand } from 'citty';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import npmPlugin from '../../../plugins/npm';
import { UNDO_ARGS } from '../../../src/cli/surface';
import type { CliDeps } from '../../../src/cli/types';
import { buildCompositeCommand } from '../../../src/commands/composite';
import { runUndoCommand, undoTarget } from '../../../src/commands/undo';
import { type UndoRunDeps, runUndoRun } from '../../../src/commands/undo-run';
import { RunStore } from '../../../src/config/runs';
import { ErrUsage } from '../../../src/errors';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import { exitCodeFor, renderText } from '../../../src/plugins/mutation-report';
import type { ExecRunner, Logger, Plugin } from '../../../src/plugins/types';
import { tempApplist } from '../../fixtures/applist';
import { captureConsole, fakePlugin } from '../../fixtures/fake-plugin';
import { underJson } from '../../fixtures/json-output';
import { RecordingRunner } from '../../fixtures/recording-runner';
import { fakeTerminal } from '../../fixtures/terminal';

// A confirm that says no: when undo --run's rollback runs, its gate went
// ahead unasked, and when it does not, the gate asked.
vi.mock('../../../src/ui/prompt', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/ui/prompt')>()),
  confirm: vi.fn(async () => false),
}));

const silent: Logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

// npm's global listing with typescript at `version`: outdated until 5.4.0.
function npmFixtures(version: string): FixtureEntry[] {
  const current = version === '5.4.0';
  return [
    {
      cmd: 'npm',
      args: ['list', '-g', '--json'],
      result: {
        stdout: JSON.stringify({ dependencies: { typescript: { version } } }),
        stderr: '',
        exitCode: 0,
      },
    },
    {
      cmd: 'npm',
      args: ['outdated', '-g', '--json'],
      result: current
        ? { stdout: '{}', stderr: '', exitCode: 0 }
        : {
            stdout: JSON.stringify({
              typescript: { current: version, wanted: '5.4.0', latest: '5.4.0' },
            }),
            stderr: '',
            exitCode: 1,
          },
    },
    {
      cmd: 'npm',
      args: ['update', '-g', 'typescript'],
      result: { stdout: '', stderr: '', exitCode: 0 },
    },
    {
      cmd: 'npm',
      args: ['install', '-g', 'typescript@5.3.3'],
      result: { stdout: '', stderr: '', exitCode: 0 },
    },
  ];
}

// A machine whose npm answers from the fixtures for its current state, and
// moves typescript's version when a mutating command succeeds.
function npmMachine(start = '5.3.3'): RecordingRunner {
  let version = start;
  const moves: Record<string, string> = {
    'update -g typescript': '5.4.0',
    'install -g typescript@5.3.3': '5.3.3',
  };
  return new RecordingRunner({
    onPath: (cmd) => cmd === 'npm',
    async run(cmd, args) {
      const result = await new FixtureExecRunner({ fixtures: npmFixtures(version) }).run(cmd, args);
      version = moves[args.join(' ')] ?? version;
      return result;
    },
  });
}

let workDir: string;
let runs: RunStore;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-undo-run-'));
  runs = new RunStore(join(workDir, 'runs'));
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

function undoDeps(
  registry: readonly Plugin[],
  exec: ExecRunner,
  over: Partial<UndoRunDeps> = {},
  log: Logger = silent,
) {
  const printed: string[] = [];
  const deps: UndoRunDeps = {
    runs,
    registry,
    ctx: { exec, log, signal: new AbortController().signal },
    confirm: async () => true,
    print: (line) => printed.push(line),
    ...over,
  };
  return { deps, printed };
}

const typescriptRun = [{ plugin: 'npm', kind: 'npm', name: 'typescript', version: '5.3.3' }];

describe('undo --run (#252)', () => {
  const applist = tempApplist();
  captureConsole();

  it('puts back the versions `all update` recorded, and reports a backend with no rollback not reverted', async () => {
    const machine = npmMachine();
    const fake = fakePlugin({ verb: 'update', outdated: ['alpha'] });
    const all = buildCompositeCommand([npmPlugin, fake], {
      exec: machine,
      log: silent,
      getStore: applist.open(''),
      suppressBar: true,
      signal: new AbortController().signal,
      recordRun: async (packages) => {
        await runs.write(packages);
      },
    });
    await runCommand((all.subCommands as SubCommandsDef).update as CommandDef, {
      rawArgs: ['--yes'],
    });
    expect(machine.calls).toContain('npm update -g typescript');

    const { deps, printed } = undoDeps([npmPlugin, fake], machine);
    const report = await runUndoRun(deps);

    expect(machine.calls).toContain('npm install -g typescript@5.3.3');
    expect(printed).toContain('  npm  typescript  back to 5.3.3');
    expect(report?.packages).toEqual([
      { pluginId: 'npm', ref: { kind: 'npm', name: 'typescript' }, outcome: 'reverted' },
      {
        pluginId: 'fake',
        ref: { kind: 'fake', name: 'alpha' },
        outcome: 'not-reverted',
        detail: 'was 1.0.0 before the run; Fake cannot install an earlier version',
      },
    ]);
    // Nothing in it is left to retry, so the record is used up.
    expect(await runs.latest()).toBeNull();
  });

  it('under --dry-run prints each command, runs none, and keeps the record', async () => {
    await runs.write(typescriptRun);
    const lines: string[] = [];
    const confirm = vi.fn(async () => true);
    const log: Logger = { ...silent, info: (m) => lines.push(m) };
    // No fixtures: any command would throw.
    const exec = new FixtureExecRunner({ fixtures: [], onPath: ['npm'] });
    const { deps } = undoDeps([npmPlugin], exec, { confirm }, log);
    const report = await runUndoRun(deps, { dryRun: true });

    expect(lines).toEqual(['[dry-run] npm install -g typescript@5.3.3']);
    expect(report?.packages.map((p) => p.outcome)).toEqual(['planned']);
    expect(confirm).not.toHaveBeenCalled();
    expect(await runs.latest()).not.toBeNull();
  });

  it('runs nothing when the person declines', async () => {
    await runs.write(typescriptRun);
    // No fixtures: any command would throw.
    const { deps, printed } = undoDeps(
      [npmPlugin],
      new FixtureExecRunner({ fixtures: [], onPath: ['npm'] }),
      {
        confirm: async () => false,
      },
    );

    expect(await runUndoRun(deps)).toBeNull();
    expect(printed).toContain('Undo cancelled.');
    expect(await runs.latest()).not.toBeNull();
  });

  it('says so when no run is recorded', async () => {
    const { deps, printed } = undoDeps([npmPlugin], new FixtureExecRunner({ fixtures: [] }));
    expect(await runUndoRun(deps)).toBeNull();
    expect(printed).toEqual(['No update runs recorded, so there is nothing to undo.']);
  });

  it('does not revert the package of a disabled plugin, asks it nothing, and keeps the record (ADR 0099)', async () => {
    await runs.write(typescriptRun);
    const exec = new RecordingRunner(new FixtureExecRunner({ fixtures: [], onPath: ['npm'] }));
    const { deps } = undoDeps([], exec, { disabled: ['npm'] });
    const report = await runUndoRun(deps);

    expect(report?.packages).toEqual([
      {
        pluginId: 'npm',
        ref: { kind: 'npm', name: 'typescript' },
        outcome: 'not-reverted',
        detail: 'was 5.3.3 before the run; the plugin is disabled',
      },
    ]);
    expect(report && exitCodeFor(report)).toBe(1);
    expect(report && renderText(report)).toContain(
      'skipping 1 package in npm: the plugin is disabled',
    );
    expect(exec.calls).toEqual([]);
    expect(await runs.latest()).not.toBeNull();
  });

  it('reports a rollback the listing does not bear out as failed, and keeps the record to retry', async () => {
    await runs.write(typescriptRun);
    // The install exits 1, and the listing still shows the updated version.
    const fixtures = npmFixtures('5.4.0').map((f) =>
      f.args[0] === 'install' ? { ...f, result: { stdout: '', stderr: 'E404', exitCode: 1 } } : f,
    );
    const { deps } = undoDeps([npmPlugin], new FixtureExecRunner({ fixtures, onPath: ['npm'] }));
    const report = await runUndoRun(deps);

    expect(report?.packages).toEqual([
      {
        pluginId: 'npm',
        ref: { kind: 'npm', name: 'typescript' },
        outcome: 'failed',
        detail: expect.stringContaining('E404'),
      },
    ]);
    expect(await runs.latest()).not.toBeNull();
  });
});

describe('`macup undo --run --json` (#401, was #305)', () => {
  const output = captureConsole();

  // Catches a --json run that prints the report as text. Where each line
  // lands is the print seam's, proven in json-owns-stdout.test.ts.
  it('prints the report as the JSON document', async () => {
    await new RunStore(join(workDir, 'macup', 'runs')).write(typescriptRun);
    const exec = new FixtureExecRunner({ fixtures: [], onPath: ['npm'] });
    const signal = new AbortController().signal;
    const deps = {
      env: { XDG_STATE_HOME: workDir },
      home: workDir,
      registry: [npmPlugin],
      pluginContext: { exec, log: silent, signal },
    } as unknown as CliDeps;

    const args = parseArgs(['--run', '--json', '--dry-run'], UNDO_ARGS);
    await underJson(() => runUndoCommand(args, deps));

    const report = JSON.parse(output.stdout());
    expect(report.packages.map((p: { outcome: string }) => p.outcome)).toEqual(['planned']);
  });
});

// #460: under --json the prompt draws on stderr, so the gate asks stderr too.
// Stdin and stdout are terminals in both rows; only stderr decides.
describe('`macup undo --run --json` asks only where its prompt can draw (#460)', () => {
  captureConsole();
  let restoreTerminal = () => {};
  afterEach(() => restoreTerminal());

  it.each([
    { stderr: false, asks: false },
    { stderr: true, asks: true },
  ])('stderr TTY $stderr: asks $asks', async ({ stderr, asks }) => {
    restoreTerminal = fakeTerminal({ stdin: true, stdout: true, stderr });
    await new RunStore(join(workDir, 'macup', 'runs')).write(typescriptRun);
    const machine = npmMachine('5.4.0');
    const deps = {
      env: { XDG_STATE_HOME: workDir },
      home: workDir,
      registry: [npmPlugin],
      pluginContext: { exec: machine, log: silent, signal: new AbortController().signal },
    } as unknown as CliDeps;

    await underJson(() => runUndoCommand(parseArgs(['--run', '--json'], UNDO_ARGS), deps));

    // Asked, the confirm says no; unasked, the rollback runs.
    expect(machine.calls.includes('npm install -g typescript@5.3.3')).toBe(!asks);
  });
});

describe('undoTarget', () => {
  // Parsed by citty against the surface's args, as the CLI parses them.
  const parse = (rawArgs: string[]) => parseArgs(rawArgs, UNDO_ARGS);

  it.each([
    [[], 'applist'],
    [['--run'], 'run'],
    [['--run', '--dry-run', '--yes'], 'run'],
    [['--dry-run'], '--dry-run applies'],
    [['--yes'], '--yes applies'],
    [['--dry-run', '--yes'], '--dry-run and --yes applies'],
    [['--json'], '--json applies'],
  ])('%o reverts the %s, or is refused', (rawArgs, expected) => {
    let target: string | undefined;
    let thrown: unknown;
    try {
      target = undoTarget(parse(rawArgs));
    } catch (err) {
      thrown = err;
    }
    if (expected === 'applist' || expected === 'run') {
      expect(target).toBe(expected);
      return;
    }
    // Refused rather than ignored: plain `undo` has no dry run, so it would
    // revert the applist for real.
    expect(thrown).toBeInstanceOf(ErrUsage);
    expect((thrown as ErrUsage).exitCode).toBe(1);
    expect((thrown as ErrUsage).message).toContain(expected);
  });
});
