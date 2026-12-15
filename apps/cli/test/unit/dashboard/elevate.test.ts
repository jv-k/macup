// Elevation in the dashboard (ADR 0040, #265, ADR 0107): a dialog asks for
// the password and the screen stays, or the renderer steps off the screen,
// sudo asks on the normal screen, and the renderer comes back. OpenTUI's test
// renderer cannot suspend, so a fake screen stands in for it and records the
// order.

import { describe, expect, it } from 'vitest';
import npmPlugin from '../../../plugins/npm';
import systemPlugin from '../../../plugins/system';
import { authorizeOnNormalScreen } from '../../../src/dashboard/elevate';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ExecRunner } from '../../../src/plugins/types';

const DIALOG_ARGS = ['-A', '-v', '-p', 'To update the system, please enter your password.'];

/**
 * A screen and a runner that write every step they take to one list. `cached`
 * says whether sudo already holds credentials, so `sudo -n -v` succeeds.
 * `dialog` is what the askpass helper hands sudo: a password, or a cancel.
 */
function recorder(cached: boolean, dialog: 'password' | 'cancel' = 'password') {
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
      {
        cmd: 'sudo',
        args: DIALOG_ARGS,
        result:
          dialog === 'password'
            ? { stdout: '', stderr: '', exitCode: 0 }
            : { stdout: '', stderr: 'sudo: no password was provided\n', exitCode: 1 },
      },
    ],
  });
  const exec: ExecRunner = {
    run: (cmd, args, opts) => {
      const env = opts?.env ? ` [${Object.entries(opts.env).map(([k, v]) => `${k}=${v}`)}]` : '';
      steps.push(`${cmd} ${args.join(' ')}${env}`);
      return fixtures.run(cmd, args);
    },
    onPath: () => true,
  };
  const screen = {
    suspend: async () => void steps.push('suspend'),
    resume: async () => void steps.push('resume'),
  };
  const print = (text: string) => void steps.push(`print ${text}`);
  const askpass = async () => {
    steps.push('write helper');
    return { path: '/tmp/x/askpass', dispose: async () => void steps.push('remove helper') };
  };
  const deps = { exec, print, signal: new AbortController().signal };
  return { steps, deps, dialogDeps: { ...deps, askpass }, screen };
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

  describe('with a dialog prompt', () => {
    it('asks in a dialog through sudo -A and leaves the screen alone', async () => {
      const { steps, dialogDeps, screen } = recorder(false);

      const elevation = await authorizeOnNormalScreen(screen, [systemPlugin], 'update', dialogDeps);

      expect(elevation).toEqual({ granted: true });
      expect(steps).toEqual([
        'sudo -n -v',
        'write helper',
        `sudo ${DIALOG_ARGS.join(' ')} [SUDO_ASKPASS=/tmp/x/askpass]`,
        'remove helper',
      ]);
    });

    it('reports a cancelled dialog as sudo refused it, and removes the helper', async () => {
      const { steps, dialogDeps, screen } = recorder(false, 'cancel');

      const elevation = await authorizeOnNormalScreen(screen, [systemPlugin], 'update', dialogDeps);

      expect(elevation).toEqual({ granted: false, reason: 'sudo: no password was provided' });
      expect(steps).not.toContain('suspend');
      expect(steps.at(-1)).toBe('remove helper');
    });

    it('writes no helper when sudo already holds credentials', async () => {
      const { steps, dialogDeps, screen } = recorder(true);

      await authorizeOnNormalScreen(screen, [systemPlugin], 'update', dialogDeps);

      expect(steps).toEqual(['sudo -n -v']);
    });
  });
});
