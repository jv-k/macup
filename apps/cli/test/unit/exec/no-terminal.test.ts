// ADR 0101 (#718): the dashboard's runner takes the terminal away from every
// command but sudo, whose cached credentials are keyed to it.
import { describe, expect, it } from 'vitest';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { NoTerminalExecRunner } from '../../../src/exec/no-terminal';
import type { ExecRunOptions } from '../../../src/plugins/types';

function recording() {
  const seen: [string, ExecRunOptions | undefined][] = [];
  const inner = new FixtureExecRunner({ fixtures: [], onPath: ['mas'] });
  const runner = new NoTerminalExecRunner({
    run: async (cmd, args, opts) => {
      seen.push([cmd, opts]);
      return { stdout: '', stderr: '', exitCode: 0 };
    },
    onPath: (cmd) => inner.onPath(cmd),
  });
  return { runner, seen };
}

describe('NoTerminalExecRunner', () => {
  it('runs a command with no terminal, and keeps the options it was given', async () => {
    const { runner, seen } = recording();
    await runner.run('mas', ['upgrade', '1'], { kind: 'user-action', env: { A: '1' } });

    expect(seen).toEqual([['mas', { kind: 'user-action', env: { A: '1' }, noTerminal: true }]]);
  });

  it('leaves sudo on the terminal, for -v and for -n', async () => {
    const { runner, seen } = recording();
    await runner.run('sudo', ['-v'], { kind: 'check' });
    await runner.run('sudo', ['-n', 'softwareupdate', '--install', '--all']);

    expect(seen).toEqual([
      ['sudo', { kind: 'check' }],
      ['sudo', {}],
    ]);
  });

  it('asks the runner it wraps whether a command is on PATH', () => {
    const { runner } = recording();
    expect(runner.onPath('mas')).toBe(true);
    expect(runner.onPath('brew')).toBe(false);
  });
});
