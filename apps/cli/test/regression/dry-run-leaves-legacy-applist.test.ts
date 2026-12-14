// Regression guard for #708: with an applist in the pre-1.x layout, a verb
// run with --dry-run loaded the store before it checked the flag, and the
// load migrated the file in place and took a migration backup. The store
// decides the rule, so one verb through the whole entry point proves the
// flag reaches it; the store's own test covers what it keeps in memory.

import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runMain } from '../fixtures/run-main';

describe('--dry-run on a pre-1.x applist (#708)', () => {
  it('leaves the file and the backups folder as they were, and says a real run would migrate', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'macup-dry-legacy-'));
    const applistPath = join(dir, 'applist.yaml');
    const legacy = 'brew_formulas:\n  - git\n';
    writeFileSync(applistPath, legacy, 'utf8');

    const { stdout, code } = await runMain(['brew', 'track', 'ripgrep', '--dry-run'], {
      env: { MACUP_CONFIG: applistPath },
    });

    expect(code).toBe(0);
    expect(stdout).toContain('[dry-run] would migrate applist.yaml to the new layout');
    expect(stdout).toContain('[dry-run] would track in brew.formulas: ripgrep');
    expect(readFileSync(applistPath, 'utf8')).toBe(legacy);
    expect(readdirSync(dir)).toEqual(['applist.yaml']);
  });
});
