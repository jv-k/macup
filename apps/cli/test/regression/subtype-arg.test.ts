import { exec as execCb } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { CLI, ROOT } from '../fixtures/built-cli';
import { stubBrewPath } from '../fixtures/stub-brew';

const exec = promisify(execCb);

// Isolation (T-1): MACUP_CONFIG points at a throwaway path so the spawned CLI
// never reads or migrates the real config, and PATH holds only a stub `brew`
// so no real backend runs.
const SANDBOX = mkdtempSync(join(tmpdir(), 'macup-rt-'));
const ENV = {
  ...process.env,
  MACUP_CONFIG: join(SANDBOX, 'applist.yaml'),
  PATH: stubBrewPath(SANDBOX),
};
const NODE = process.execPath;

describe('--subtype CLI flag', () => {
  it('`macup brew list --subtype=bogus` exits 1 with a clear error', async () => {
    const run = exec(`"${NODE}" "${CLI}" brew list --subtype=bogus`, {
      timeout: 10_000,
      cwd: ROOT,
      env: ENV,
    });
    await expect(run).rejects.toMatchObject({ code: 1 });
    const { stderr } = (await run.catch((e) => e)) as { stderr: string };
    expect(stderr).toContain('unknown subtype "bogus"');
    expect(stderr).toContain('formulas');
    expect(stderr).toContain('casks');
  }, 15_000);

  it('`macup brew list --subtype=formulas` is accepted and lists the formulas', async () => {
    const { stdout, stderr } = await exec(`"${NODE}" "${CLI}" brew list --subtype=formulas`, {
      timeout: 15_000,
      cwd: ROOT,
      env: ENV,
    });
    expect(stderr).not.toContain('unknown subtype');
    expect(stdout).toContain('ripgrep');
  }, 20_000);
});
