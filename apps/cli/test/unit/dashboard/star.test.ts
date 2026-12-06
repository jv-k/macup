// #564: the About window's Star on GitHub button opens macup's GitHub page in
// the browser with `open`, through the ExecRunner.

import { describe, expect, it } from 'vitest';
import { openGitHub } from '../../../src/dashboard/star';
import { FixtureExecRunner } from '../../../src/exec/fixtures';

describe('openGitHub', () => {
  // Catches a star that opens the wrong page, or runs around the runner. The
  // fixture runner throws on any other command, which reads as not opened.
  it('runs open with the GitHub page through the runner', async () => {
    const exec = new FixtureExecRunner({
      fixtures: [
        {
          cmd: 'open',
          args: ['https://github.com/jv-k/macup'],
          result: { stdout: '', stderr: '', exitCode: 0 },
        },
      ],
    });
    expect(await openGitHub({ exec })).toEqual({ opened: true });
  });

  // Catches a failed open read as opened, or its reason dropped, so the
  // button says nothing when the browser never came up.
  it('says why the page did not open', async () => {
    const exec = new FixtureExecRunner({
      fixtures: [
        {
          cmd: 'open',
          args: ['https://github.com/jv-k/macup'],
          result: { stdout: '', stderr: 'no browser', exitCode: 1 },
        },
      ],
    });
    expect(await openGitHub({ exec })).toEqual({ opened: false, reason: 'no browser' });
  });
});
