// ADR 0064: OpenTUI is for the dashboard only, loaded by a dynamic import() on
// its own path, so no verb loads the renderer or its native library (#260).
// The promise belongs to the bundle tsup emits, not to the source: a bundler
// that inlines the dashboard module hoists its package imports to the top of
// cli.mjs, where every run evaluates them. So this spawns the built CLI with a
// resolve hook that records each package the process loads, runs a verb, and
// reads the record.

import { execFile as execFileCb } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFile = promisify(execFileCb);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = join(ROOT, 'dist', 'cli.mjs');
const HOOK = join(ROOT, 'test', 'fixtures', 'import-log', 'register.mjs');

describe('regression: a verb does not load OpenTUI', () => {
  it('resolves no @opentui package while running `macup config`', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'macup-imports-'));
    const applist = join(dir, 'applist.yaml');
    const log = join(dir, 'imports.log');
    writeFileSync(applist, 'version: 1\n', 'utf8');
    writeFileSync(log, '', 'utf8');

    await execFile(process.execPath, ['--import', HOOK, CLI, 'config'], {
      cwd: ROOT,
      timeout: 15_000,
      env: { ...process.env, MACUP_CONFIG: applist, MACUP_IMPORT_LOG: log, NO_COLOR: '1' },
    });

    const loaded = readFileSync(log, 'utf8').split('\n').filter(Boolean);
    // The hook saw the run's own packages, so an empty record cannot pass.
    expect(loaded).toContain('citty');
    expect(loaded.filter((s) => s.startsWith('@opentui/') || s === 'react')).toEqual([]);
  });
});
