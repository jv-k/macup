// #446: Copy to clipboard puts the finished update on the clipboard through
// OSC 52, and through pbcopy, by the ExecRunner, where the terminal does not
// take OSC 52, as Apple's Terminal does not.

import { describe, expect, it } from 'vitest';
import { copyText } from '../../../src/dashboard/clipboard';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ExecRunOptions, ExecRunner } from '../../../src/plugins/types';

const PBCOPY = { cmd: 'pbcopy', args: [], result: { stdout: '', stderr: '', exitCode: 0 } };

/** The fixture runner, keeping what each call wrote to the child's stdin. */
function recording(
  fixtures: readonly (typeof PBCOPY)[] = [PBCOPY],
): ExecRunner & { readonly calls: { cmd: string; input?: string }[] } {
  const inner = new FixtureExecRunner({ fixtures: [...fixtures] });
  const calls: { cmd: string; input?: string }[] = [];
  return {
    calls,
    run(cmd: string, args: readonly string[], opts: ExecRunOptions = {}) {
      calls.push({ cmd, ...(opts.input === undefined ? {} : { input: opts.input }) });
      return inner.run(cmd, args);
    },
    onPath: (cmd: string) => inner.onPath(cmd),
  };
}

describe('copyText', () => {
  // Catches a copy that runs a subprocess when the terminal took OSC 52.
  it('copies through OSC 52 and runs nothing when the terminal takes it', async () => {
    const exec = recording();
    const written: string[] = [];
    const outcome = await copyText('✔ Updated: git', {
      osc52: (text) => written.push(text) > 0,
      exec,
    });
    expect(outcome).toEqual({ via: 'osc52' });
    expect(written).toEqual(['✔ Updated: git']);
    expect(exec.calls).toEqual([]);
  });

  // Catches a copy lost in a terminal without OSC 52.
  it('falls back to pbcopy through the runner, with the text on its stdin', async () => {
    const exec = recording();
    const outcome = await copyText('✔ Updated: git', { osc52: () => false, exec });
    expect(outcome).toEqual({ via: 'pbcopy' });
    expect(exec.calls).toEqual([{ cmd: 'pbcopy', input: '✔ Updated: git' }]);
  });

  // Catches a pbcopy that failed read as a copy, so the button says Copied
  // when nothing reached the clipboard.
  it.each([
    { case: 'exits with a message', stderr: 'no pasteboard', exitCode: 1, says: 'no pasteboard' },
    { case: 'exits without one', stderr: '', exitCode: 1, says: 'pbcopy exited 1' },
  ])('says why when pbcopy $case', async ({ stderr, exitCode, says }) => {
    const exec = recording([{ ...PBCOPY, result: { stdout: '', stderr, exitCode } }]);
    const outcome = await copyText('✔ Updated: git', { osc52: () => false, exec });
    expect(outcome).toEqual({ via: 'none', reason: says });
  });
});
