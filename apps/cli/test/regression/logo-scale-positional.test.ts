// #432: `macup logo` takes its scale as a `[scale]` positional the surface
// declares. It used to reach the scale only through the adapter's shell
// positional, so `macup logo --help` labelled the argument SHELL, and a bad
// scale was reported as `invalid --logo scale`, a flag that no longer exists.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LogLevels, consola } from 'consola';
import { describe, expect, it } from 'vitest';
import { renderAppleLogo } from '../../src/ui/logo';
import { runMain } from '../fixtures/run-main';

const ENV = {
  NO_COLOR: '1',
  MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-logo-')), 'applist.yaml'),
};
const run = (args: string[]) => runMain(args, { env: ENV });

describe('regression: macup logo takes its scale as a positional (#432)', () => {
  it('prints the logo at the scale given', async () => {
    const { code, stdout } = await run(['logo', '0.5']);

    expect(code).toBe(0);
    expect(stdout).toContain(renderAppleLogo({ color: false, scale: 0.5 }));
    expect(stdout).not.toContain(renderAppleLogo({ color: false, scale: 1 }));
  });

  // Catches an out-of-range scale reported against the retired `--logo` flag.
  it('refuses a scale outside (0, 1] without naming a flag', async () => {
    const { code, stderr } = await run(['logo', '2']);

    expect(code).toBe(1);
    expect(stderr).toContain('scale');
    expect(stderr).not.toContain('--logo');
  });

  // Catches the positional labelled SHELL, as the adapter's synthesised one was.
  it('names the scale argument in its help', async () => {
    // consola stays silent under a test runner; this lifts it to its CLI
    // default so citty's usage screen reaches the captured stdout.
    const level = consola.level;
    consola.level = LogLevels.info;
    try {
      const { stdout } = await run(['logo', '--help']);

      expect(stdout).toContain('SCALE');
      expect(stdout).not.toContain('SHELL');
    } finally {
      consola.level = level;
    }
  });
});
