// Regression guard for bin/utils.zsh:419 — validate_package_names_required()
// returned `exit 0` on failure, silently masking "missing packages" as success.
// In the TS design, citty rejects the missing PACKAGES positional that
// `track` declares as required, before the run handler is reached, and the
// run exits 1. Spelled here via the
// deprecated `add` alias (ADR 0031), which routes to `track` — so this also
// pins that the alias still enforces the required-args contract.
//
// Driven in-process through `main` (#150); the code it resolves to is the one
// the process adapter exits with.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runMain } from '../fixtures/run-main';

// Isolation (T-1): never let a run read or migrate the real config.
const ENV = { MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-rt-')), 'applist.yaml') };

describe('regression: `add` with zero packages exits non-zero', () => {
  it('`macup brew add` with no package args produces exit code 1', async () => {
    const { code } = await runMain(['brew', 'add'], { env: ENV });
    expect(code).toBe(1);
  });
});

describe('regression: unknown top-level flag exits non-zero (A-1)', () => {
  it('`macup --bogus-flag` exits 1 with an "unknown option" error', async () => {
    const { code, stderr } = await runMain(['--bogus-flag'], { env: ENV });
    expect(code).toBe(1);
    expect(stderr).toContain('unknown option');
  });
});
