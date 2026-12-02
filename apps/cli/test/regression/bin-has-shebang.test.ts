// `npm install -g macup` links `bin/macup` straight to dist/cli.mjs, so the
// file is executed by the kernel, not by `node`. Without a shebang the shell
// tries to run JavaScript as a shell script. pnpm hid this, because its bin
// shim calls `node` itself. Found by docs/qa/self-update/e2e-npm.sh, the first
// time the published package was installed by npm.

import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist', 'cli.mjs');

describe('regression: the published bin runs without naming node', () => {
  it('starts with a node shebang', () => {
    expect(readFileSync(CLI, 'utf8').split('\n')[0]).toBe('#!/usr/bin/env node');
  });

  it('is executable', () => {
    expect(statSync(CLI).mode & 0o111).not.toBe(0);
  });
});
