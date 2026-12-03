/**
 * The path of the built CLI, for tests that spawn it.
 *
 * The root `pnpm test` builds first (turbo.json), but `vitest` run inside
 * apps/cli does not. Without this check a missing bundle fails with a bare
 * ENOENT, and an old one quietly tests old code. Importing this module stops
 * the importing file with a message that says how to fix it. Only the files
 * that spawn the bundle import it, so in-process tests never need a build.
 */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The `apps/cli` package root. */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** `apps/cli/dist/cli.mjs`, checked to exist and to be newer than the source. */
export const CLI = join(ROOT, 'dist', 'cli.mjs');

const FIX = 'Run `pnpm --filter macup build` first.';

function newestMtime(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const mtime = entry.isDirectory() ? newestMtime(path) : statSync(path).mtimeMs;
    if (mtime > newest) newest = mtime;
  }
  return newest;
}

if (!existsSync(CLI)) {
  throw new Error(`dist/cli.mjs is missing, and this test spawns it. ${FIX}`);
}
if (
  statSync(CLI).mtimeMs <
  Math.max(newestMtime(join(ROOT, 'src')), newestMtime(join(ROOT, 'plugins')))
) {
  throw new Error(`dist/cli.mjs is older than src/ or plugins/. ${FIX}`);
}
