// `--subtype` on a plugin verb: an unknown value is a usage error naming the
// valid ones, and a valid one reaches the backend. Driven in-process through
// `main` (#150) against the committed brew recording, so no real `brew` runs
// (ADR 0012, #198) and the valid case can assert what was listed.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runMain } from '../fixtures/run-main';

// Isolation (T-1): never let a run read or migrate the real config.
const ENV = { MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-rt-')), 'applist.yaml') };

describe('--subtype CLI flag', () => {
  it('`macup brew list --subtype=bogus` exits 1 with a clear error', async () => {
    const { code, stderr } = await runMain(['brew', 'list', '--subtype=bogus'], { env: ENV });
    expect(code).toBe(1);
    expect(stderr).toContain('unknown subtype "bogus"');
    expect(stderr).toContain('formulas');
    expect(stderr).toContain('casks');
  });

  it('`macup brew list --subtype=formulas` lists the formulas and not the casks', async () => {
    const { code, stdout, stderr } = await runMain(['brew', 'list', '--subtype=formulas'], {
      env: ENV,
    });
    expect(stderr).not.toContain('unknown subtype');
    expect(code).toBe(0);
    expect(stdout).toContain('ripgrep');
    expect(stdout).not.toContain('firefox');
  });
});
