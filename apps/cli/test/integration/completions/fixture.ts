// The helpers the completions integration tests share (#500): a probe for a
// shell or tool they drive, a stub `macup` the bundle name lookup runs at TAB
// time, and the env that puts that stub first on PATH.
import { execFileSync } from 'node:child_process';
import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Whether `bin` is found on PATH and exits 0 for `args`: the probe a test skips on. */
export function runs(bin: string, args: readonly string[] = ['-c', 'true']): boolean {
  try {
    execFileSync(bin, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Write an executable `macup` in `dir` that runs `body` under /bin/sh. */
export async function stubMacup(dir: string, body: string): Promise<void> {
  const path = join(dir, 'macup');
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
}

/**
 * The test process's env with `dir`, where the stub lives, first on PATH. The
 * real PATH stays behind it, because the shells and the bounded lookup run
 * system tools such as `sleep` that the stub dir does not hold.
 */
export function stubEnv(dir: string): NodeJS.ProcessEnv {
  return { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` };
}
