// Elevation in the dashboard (ADR 0040, #265): the renderer steps off the
// screen, sudo asks for the password on the normal screen, and the renderer
// comes back. OpenTUI's test renderer cannot suspend, so a fake screen stands
// in for it and records the order.

import { describe, expect, it } from 'vitest';
import npmPlugin from '../../../plugins/npm';
import systemPlugin from '../../../plugins/system';
import { authorizeOnNormalScreen } from '../../../src/dashboard/elevate';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ExecRunner } from '../../../src/plugins/types';

/** A screen and a runner that write every step they take to one list. */
function recorder() {
  const steps: string[] = [];
  const fixtures = new FixtureExecRunner({
    fixtures: [{ cmd: 'sudo', args: ['-v'], result: { stdout: '', stderr: '', exitCode: 0 } }],
  });
  const exec: ExecRunner = {
    run: (cmd, args, opts) => {
      steps.push(`${cmd} ${args.join(' ')}`);
      return fixtures.run(cmd, args);
    },
    onPath: () => true,
  };
  const screen = {
    suspend: async () => void steps.push('suspend'),
    resume: async () => void steps.push('resume'),
  };
  const print = (text: string) => void steps.push(`print ${text}`);
  return { steps, exec, screen, print, signal: new AbortController().signal };
}

describe('authorizeOnNormalScreen', () => {
  it('suspends the renderer, asks sudo on the normal screen, then resumes', async () => {
    const { steps, exec, screen, print, signal } = recorder();

    const elevation = await authorizeOnNormalScreen(screen, [npmPlugin, systemPlugin], 'update', {
      exec,
      signal,
      print,
    });

    expect(elevation).toEqual({ granted: true });
    expect(steps).toEqual([
      'suspend',
      expect.stringMatching(/^print .*system update needs root/),
      'sudo -v',
      'resume',
    ]);
  });

  it('leaves the screen alone when no backend needs root for the verb', async () => {
    const { steps, exec, screen, print, signal } = recorder();

    const elevation = await authorizeOnNormalScreen(screen, [npmPlugin], 'update', {
      exec,
      signal,
      print,
    });

    expect(elevation).toBeUndefined();
    expect(steps).toEqual([]);
  });
});
