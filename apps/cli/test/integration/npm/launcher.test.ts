// The `macup` npm package is a launcher (ADR 0065): its bin finds the binary
// package for this machine and runs it. These tests lay out a node_modules the
// way a package manager would, with a shell script in place of the compiled
// binary, and run the launcher as npm's bin link would.

import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const LAUNCHER = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'npm',
  'launcher.cjs',
);
const BINARY_PACKAGE = `macup-darwin-${process.arch}`;

let dir: string;
let bin: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'macup-launcher-'));
  bin = join(dir, 'node_modules', 'macup', 'bin', 'macup.cjs');
  mkdirSync(dirname(bin), { recursive: true });
  copyFileSync(LAUNCHER, bin);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function installBinary(script: string): void {
  const root = join(dir, 'node_modules', BINARY_PACKAGE);
  mkdirSync(join(root, 'bin'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: BINARY_PACKAGE }));
  writeFileSync(join(root, 'bin', 'macup'), script);
  chmodSync(join(root, 'bin', 'macup'), 0o755);
}

function launch(args: readonly string[]) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
}

describe.skipIf(process.platform !== 'darwin')('npm launcher', () => {
  it('runs the binary package for this machine with the same arguments, and exits with its code', () => {
    installBinary('#!/bin/sh\nprintf "%s|" "$@"\nprintf "%s" "$MACUP_LAUNCHER" >&2\nexit 7\n');

    const r = launch(['brew', 'list', '--json']);

    expect(r.stdout).toBe('brew|list|--json|');
    expect(r.stderr).toBe(bin);
    expect(r.status).toBe(7);
  });

  it('says what to do when optional dependencies were skipped and no binary package is installed', () => {
    const r = launch(['--version']);

    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain(`${BINARY_PACKAGE} is not installed`);
    expect(r.stderr).toContain('npm install -g macup --include=optional');
  });
});
