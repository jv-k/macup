// #564: the About window's Star on GitHub button opens macup's GitHub page in
// the browser with `open`, through the ExecRunner.

import { describe, expect, it } from 'vitest';
import { openGitHub } from '../../../src/dashboard/star';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ExecRunner } from '../../../src/plugins/types';

describe('openGitHub', () => {
  // Catches a star that opens the wrong page, or runs around the runner.
  it('runs open with the GitHub page through the runner', async () => {
    const inner = new FixtureExecRunner({
      fixtures: [
        {
          cmd: 'open',
          args: ['https://github.com/jv-k/macup'],
          result: { stdout: '', stderr: '', exitCode: 0 },
        },
      ],
    });
    const calls: string[][] = [];
    const exec: ExecRunner = {
      run: (cmd, args) => {
        calls.push([cmd, ...args]);
        return inner.run(cmd, args);
      },
      onPath: (cmd) => inner.onPath(cmd),
    };
    expect(await openGitHub({ exec })).toEqual({ opened: true });
    expect(calls).toEqual([['open', 'https://github.com/jv-k/macup']]);
  });
});
