// Regression guard for bin/utils.zsh:419 — validate_package_names_required()
// returned `exit 0` on failure, silently masking "missing packages" as success.
// In the TS design, the track sub-command's run() handler explicitly checks
// for zero package names and sets process.exitCode = 1. Spelled here via the
// deprecated `add` alias (ADR 0031), which routes to `track` — so this also
// pins that the alias still enforces the required-args contract.

import { exec as execCb } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { CLI, ROOT } from '../fixtures/built-cli';
import { stubBrewPath } from '../fixtures/stub-brew';

const exec = promisify(execCb);

// Isolation (T-1): never let a spawned CLI read or migrate the real config,
// and keep the real Homebrew off PATH.
const SANDBOX = mkdtempSync(join(tmpdir(), 'macup-rt-'));
const ENV = {
  ...process.env,
  MACUP_CONFIG: join(SANDBOX, 'applist.yaml'),
  PATH: stubBrewPath(SANDBOX),
};

describe('regression: `add` with zero packages exits non-zero', () => {
  it('`macup brew add` with no package args produces exit code 1', async () => {
    await expect(
      exec(`"${process.execPath}" "${CLI}" brew add`, { timeout: 10_000, cwd: ROOT, env: ENV }),
    ).rejects.toMatchObject({ code: 1 });
  });
});
