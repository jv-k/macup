// The build carries the commit it comes from: `--version` from the built
// bundle shows the version with the short hash after it. The compiled
// binary's own check is in test/e2e/binary-smoke.test.ts.

import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { getVersion } from '../../src/version';
import { CLI } from '../fixtures/built-cli';

describe('build tag', () => {
  it('shows the commit after the version in `--version`', () => {
    const stdout = execFileSync('node', [CLI, '--version'], {
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    expect(stdout).toMatch(
      new RegExp(`macup v${getVersion().replaceAll('.', '\\.')} \\([0-9a-f]{7,}\\)`),
    );
  });
});
