// #254, ADR 0073: `update` holds back a package whose app is open, and
// `--no-defer` updates it anyway, asking first on a terminal whether to quit
// the app. Which apps are open and how the quit loop waits are proven at the
// operations (test/integration/plugins/open-apps.test.ts), and the deferred
// entry at the report (test/unit/commands/mutation-report.test.ts). These
// cases own the verb's wiring: what it holds back, what it asks, and what it
// runs. The applist is a real one on disk and every subprocess is a fixture.

import { runCommand } from 'citty';
import { type Mock, describe, expect, it, vi } from 'vitest';
import type { Asker } from '../../../src/commands/open-apps';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ExecResult, ExecRunner } from '../../../src/plugins/types';
import { tempApplist } from '../../fixtures/applist';
import { attemptedNames, captureConsole, commandFor, fakePlugin } from '../../fixtures/fake-plugin';

const ITERM = '/Applications/iTerm.app';

// What `lsappinfo list` prints for these running bundles.
function lsappinfo(...paths: string[]): ExecResult {
  const stdout = paths
    .map((p, i) => `${i + 1}) "app" ASN:0x0-0x${i}:\n    bundle path="${p}"`)
    .join('\n');
  return { stdout, stderr: '', exitCode: 0 };
}

const ITERM_OPEN: FixtureEntry[] = [{ cmd: 'lsappinfo', args: ['list'], result: lsappinfo(ITERM) }];

// alpha installs no app, iterm installs iTerm.app.
const plugin = (outdated = ['alpha', 'iterm']) =>
  fakePlugin({ verb: 'update', outdated, apps: { iterm: ITERM } });

const report = (log: Mock | { mock: { calls: unknown[][] } }) =>
  JSON.parse(log.mock.calls[0]?.[0] as string);

describe('update defers a package whose app is open (#254)', () => {
  const applist = tempApplist();
  const io = captureConsole();

  it('updates one package and defers the other in the same run, with the reason in the report', async () => {
    const p = plugin();
    const exec = new FixtureExecRunner({ fixtures: ITERM_OPEN });
    await runCommand(commandFor(p, applist, { exec }), { rawArgs: ['--all', '--json'] });

    expect(attemptedNames(p)).toEqual(['alpha']);
    const r = report(io.log);
    expect(r.packages).toEqual([
      { pluginId: 'fake', ref: { kind: 'fake', name: 'alpha' }, outcome: 'updated' },
      {
        pluginId: 'fake',
        ref: { kind: 'fake', name: 'iterm' },
        outcome: 'deferred',
        detail: 'app is open',
      },
    ]);
    expect(r.summary).toEqual({ updated: 1, failed: 0, unavailable: 0, planned: 0, deferred: 1 });
  });

  it('reports a run of deferred packages alone, and exits 0', async () => {
    const p = plugin(['iterm']);
    const exec = new FixtureExecRunner({ fixtures: ITERM_OPEN });
    await runCommand(commandFor(p, applist, { exec }), { rawArgs: ['--all'] });

    expect(p.update).not.toHaveBeenCalled();
    expect(io.stdout()).toMatch(/iterm\s+deferred/);
    expect(io.stdout()).toContain('app is open');
    expect(io.stdout()).not.toContain('up-to-date');
    expect(process.exitCode).toBe(io.savedExitCode);
  });

  it('--dry-run reports what it would defer', async () => {
    const p = plugin();
    (p.update as Mock).mockImplementation(async () => {});
    const exec = new FixtureExecRunner({ fixtures: ITERM_OPEN });
    await runCommand(commandFor(p, applist, { exec }), {
      rawArgs: ['--all', '--dry-run', '--json'],
    });

    expect(attemptedNames(p)).toEqual(['alpha']);
    const r = report(io.log);
    expect(r.dryRun).toBe(true);
    expect(r.packages.map((e: { outcome: string }) => e.outcome)).toEqual(['planned', 'deferred']);
  });

  // The lsappinfo answers come from a queue whose last answer repeats, so
  // iTerm can be gone once it is asked to quit. Every call is one spy, so its
  // order against the plugin's update() is readable.
  function machine(answers: ExecResult[]) {
    const run = vi.fn(async (cmd: string): Promise<ExecResult> => {
      if (cmd === 'osascript') return { stdout: '', stderr: '', exitCode: 0 };
      return (answers.length > 1 ? answers.shift() : answers[0]) as ExecResult;
    });
    const exec: ExecRunner = { run, onPath: () => true };
    return { exec, run };
  }

  it.each([
    {
      when: 'on a terminal with a yes',
      terminal: true,
      answer: true,
      args: [],
      asked: true,
      quit: true,
    },
    {
      when: 'on a terminal with a no',
      terminal: true,
      answer: false,
      args: [],
      asked: true,
      quit: false,
    },
    {
      when: 'with no terminal',
      terminal: false,
      answer: true,
      args: [],
      asked: false,
      quit: false,
    },
    {
      when: 'under --yes',
      terminal: true,
      answer: true,
      args: ['--yes'],
      asked: false,
      quit: false,
    },
  ])('--no-defer $when updates every package, and quits the app only after a yes', async (row) => {
    const p = plugin();
    const { exec, run } = machine([lsappinfo(ITERM), lsappinfo()]);
    const ask: Asker = { isTerminal: () => row.terminal, confirm: vi.fn(async () => row.answer) };
    await runCommand(commandFor(p, applist, { exec, ask }), {
      rawArgs: ['--all', '--no-defer', ...row.args],
    });

    expect(attemptedNames(p)).toEqual(['alpha', 'iterm']);
    expect(ask.confirm).toHaveBeenCalledTimes(row.asked ? 1 : 0);
    const quits = run.mock.calls.flatMap((c, i) => (c[0] === 'osascript' ? [i] : []));
    expect(quits.length).toBe(row.quit ? 1 : 0);
    if (row.quit) {
      expect(run.mock.calls[quits[0] as number]).toEqual([
        'osascript',
        ['-e', 'quit app "iTerm"'],
        expect.anything(),
      ]);
      const quitOrder = run.mock.invocationCallOrder[quits[0] as number] as number;
      expect(quitOrder).toBeLessThan((p.update as Mock).mock.invocationCallOrder[0] as number);
    }
    expect(io.stdout()).not.toContain('deferred');
  });

  it('--dry-run --no-defer prints the quit command and runs none', async () => {
    const p = plugin();
    (p.update as Mock).mockImplementation(async () => {});
    const { exec, run } = machine([lsappinfo(ITERM)]);
    const lines: string[] = [];
    const log = {
      info: (m: string) => lines.push(m),
      warn: () => {},
      error: () => {},
      debug: () => {},
    };
    const ask: Asker = { isTerminal: () => true, confirm: vi.fn(async () => true) };
    await runCommand(commandFor(p, applist, { exec, ask, log }), {
      rawArgs: ['--all', '--dry-run', '--no-defer'],
    });

    expect(lines).toContain(`[dry-run] osascript -e 'quit app "iTerm"'`);
    expect(run.mock.calls.some((c) => c[0] === 'osascript')).toBe(false);
    expect(ask.confirm).not.toHaveBeenCalled();
    expect(attemptedNames(p)).toEqual(['alpha', 'iterm']);
  });
});
