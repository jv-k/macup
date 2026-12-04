// ElevatedExecRunner (ADR 0075, #396): sudo's default `env_reset` drops the
// environment it was started with, so the runner carries a command's
// `opts.env` through sudo as `env KEY=VALUE` arguments and hands sudo itself
// no env. Driven over a fixture runner: no live subprocess and no real sudo.

import { describe, expect, it, vi } from 'vitest';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { ElevatedExecRunner } from '../../../src/plugins/elevation';
import type { ExecRunner } from '../../../src/plugins/types';

describe('ElevatedExecRunner', () => {
  it.each<[string, Readonly<Record<string, string>> | undefined, string[]]>([
    ['no env: sudo -n <cmd>', undefined, ['-n', 'mas', 'uninstall', '1']],
    [
      'an env: sudo -n env KEY=VALUE <cmd>, every key in order',
      { MAS_NO_AUTO_INDEX: '1', LANG: 'C' },
      ['-n', 'env', 'MAS_NO_AUTO_INDEX=1', 'LANG=C', 'mas', 'uninstall', '1'],
    ],
  ])('%s', async (_, env, sudoArgs) => {
    const inner = new FixtureExecRunner({
      fixtures: [{ cmd: 'sudo', args: sudoArgs, result: { stdout: '', stderr: '', exitCode: 0 } }],
    });
    const run = vi.spyOn(inner as ExecRunner, 'run');
    const signal = new AbortController().signal;

    const r = await new ElevatedExecRunner(inner).run('mas', ['uninstall', '1'], {
      signal,
      kind: 'user-action',
      ...(env ? { env } : {}),
    });

    expect(r.exitCode).toBe(0);
    expect(run).toHaveBeenCalledTimes(1);
    // sudo resets its environment, so an env handed to it would be dropped.
    expect(run).toHaveBeenCalledWith('sudo', sudoArgs, { signal, kind: 'user-action' });
  });
});
