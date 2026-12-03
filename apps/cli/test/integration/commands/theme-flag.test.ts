// #248: `--theme <name>` reaches bootstrap from anywhere on the command line,
// and an unknown name stops the run with the names it accepts rather than a
// stack trace. Under a pipe a theme never shows, so the output with the flag
// is the output without it, byte for byte.
//
// Spawns the built CLI with MACUP_CONFIG pointed at a sandbox applist so the
// real config is never touched (T-1).

import { exec as execCb } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const exec = promisify(execCb);
const CLI = join(dirname(fileURLToPath(import.meta.url)), '../../../dist/cli.mjs');

async function run(args: string): Promise<{ stdout: string; stderr: string; code: number }> {
  const dir = mkdtempSync(join(tmpdir(), 'macup-theme-'));
  const applist = join(dir, 'applist.yaml');
  writeFileSync(applist, 'version: 1\nui:\n  theme: nord\n', 'utf8');
  const env = { ...process.env, MACUP_CONFIG: applist, NO_COLOR: '' };
  try {
    const { stdout, stderr } = await exec(`node "${CLI}" ${args}`, { timeout: 20_000, env });
    return { stdout, stderr, code: 0 };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number };
    return { stdout: e.stdout ?? '', stderr: e.stderr ?? '', code: e.code ?? 1 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('--theme (#248)', () => {
  it('leaves piped output unchanged, and refuses an unknown name with the names it accepts', async () => {
    const plain = await run('plugins');
    const themed = await run('plugins --theme dracula');
    expect(plain.code).toBe(0);
    expect(themed.code).toBe(0);
    expect(themed.stdout).toBe(plain.stdout);

    const unknown = await run('--theme neon plugins');
    expect(unknown.code).toBe(1);
    expect(unknown.stdout).toBe('');
    // One line, no stack trace; the wording is bootstrap's, tested there.
    expect(unknown.stderr).toMatch(
      /^error: --theme: unknown theme "neon" \(choose one of: [^\n]+\)\n$/,
    );
  });
});
