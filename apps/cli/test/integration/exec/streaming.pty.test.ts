// Real-pty integration test for StreamingExecRunner. Confirms that
// subprocess chunks reach the user's terminal in order via process.stdout
// when the inner runner streams them.

import { chmodSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = join(__dirname, '..', '..', '..');
const DRIVER = join(__dirname, '_streaming-driver.ts');
const TSX_BIN = join(REPO_ROOT, 'node_modules', '.bin', 'tsx');

// node-pty 1.1.0 installs its prebuilt `spawn-helper` without the execute bit,
// so every spawn fails with `posix_spawnp failed` and this file used to skip
// on every machine. Restore the bit before the probe.
function makeSpawnHelperExecutable(): void {
  const pkg = dirname(createRequire(import.meta.url).resolve('node-pty/package.json'));
  const helper = join(pkg, 'prebuilds', `${process.platform}-${process.arch}`, 'spawn-helper');
  if (existsSync(helper) && (statSync(helper).mode & 0o111) === 0) chmodSync(helper, 0o755);
}

async function loadPtyOrSkip(): Promise<typeof import('node-pty') | null> {
  try {
    makeSpawnHelperExecutable();
    const mod = await import('node-pty');
    const probe = mod.spawn('/bin/true', [], { cols: 1, rows: 1 });
    await new Promise<void>((resolve) => probe.onExit(() => resolve()));
    return mod;
  } catch {
    return null;
  }
}

const pty = await loadPtyOrSkip();
// Skipping is fine on a sandbox that cannot open a pty, but in CI a skip
// would hide the only real-terminal test, so there it fails instead.
if (!pty && process.env.CI) throw new Error('node-pty cannot spawn a pty in CI');
const describeIfPty = pty ? describe : describe.skip;

describeIfPty('StreamingExecRunner — pty integration', () => {
  it('forwards subprocess chunks to stdout in order', async () => {
    if (!pty) throw new Error('unreachable');

    const captured: string[] = [];
    const env: { [k: string]: string } = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (typeof v === 'string') env[k] = v;
    }
    const proc = pty.spawn(TSX_BIN, [DRIVER], {
      cwd: REPO_ROOT,
      cols: 80,
      rows: 24,
      env,
    });
    proc.onData((d) => captured.push(d));
    const exitCode = await new Promise<number>((resolve) => {
      proc.onExit(({ exitCode: c }) => resolve(c ?? 1));
    });
    const all = captured.join('');

    expect(exitCode).toBe(0);
    expect(all).toContain('STREAM_DRIVER_DONE');
    // Subprocess chunks reached the terminal in order.
    const idxAlpha = all.indexOf('alpha');
    const idxBeta = all.indexOf('beta');
    const idxGamma = all.indexOf('gamma');
    expect(idxAlpha).toBeGreaterThanOrEqual(0);
    expect(idxBeta).toBeGreaterThan(idxAlpha);
    expect(idxGamma).toBeGreaterThan(idxBeta);
  });
});
