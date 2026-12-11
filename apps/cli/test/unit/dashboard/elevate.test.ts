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

/**
 * A screen and a runner that write every step they take to one list. `cached`
 * says whether sudo already holds credentials, so `sudo -n -v` succeeds.
 */
function recorder(cached: boolean) {
  const steps: string[] = [];
  const fixtures = new FixtureExecRunner({
    fixtures: [
      {
        cmd: 'sudo',
        args: ['-n', '-v'],
        result: cached
          ? { stdout: '', stderr: '', exitCode: 0 }
          : { stdout: '', stderr: 'sudo: a password is required\n', exitCode: 1 },
      },
      { cmd: 'sudo', args: ['-v'], result: { stdout: '', stderr: '', exitCode: 0 } },
    ],
  });
  const exec: ExecRunner = {
    run: (cmd, args) => {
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
  return { steps, deps: { exec, print, signal: new AbortController().signal }, screen };
}

describe('authorizeOnNormalScreen', () => {
  it('suspends the renderer, asks sudo on the normal screen, then resumes', async () => {
    const { steps, deps, screen } = recorder(false);

    const elevation = await authorizeOnNormalScreen(
      screen,
      [npmPlugin, systemPlugin],
      'update',
      deps,
    );

    expect(elevation).toEqual({ granted: true });
    expect(steps).toEqual([
      'sudo -n -v',
      'suspend',
      'print To update the system, please enter your password.',
      'sudo -v',
      'resume',
    ]);
  });

  // Catches a line that names the system for an install by the system
  // plugin, which installs one macOS update and not the system.
  it.each([
    ['update', 'To update the system, please enter your password.'],
    ['install', 'To install with the system plugin, please enter your password.'],
  ] as const)('names what the %s by the system plugin needs root for', async (verb, line) => {
    const { steps, deps, screen } = recorder(false);
    await authorizeOnNormalScreen(screen, [systemPlugin], verb, deps);
    expect(steps).toContain(`print ${line}`);
  });

  it.each([
    ['no backend needs root for the verb', [npmPlugin], false, undefined, []],
    ['sudo already holds credentials', [systemPlugin], true, { granted: true }, ['sudo -n -v']],
  ])('leaves the screen alone when %s', async (_case, plugins, cached, elevation, steps) => {
    const rec = recorder(cached);

    expect(await authorizeOnNormalScreen(rec.screen, plugins, 'update', rec.deps)).toEqual(
      elevation,
    );
    expect(rec.steps).toEqual(steps);
  });
});
