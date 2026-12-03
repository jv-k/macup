// `main(argv, deps)` is the entry point's interface (#150): it resolves to the
// exit code the process adapter hands to `process.exit`, and never exits the
// process itself. Vitest turns a `process.exit()` into a thrown error, so each
// case here fails loudly if a path still exits instead of resolving.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LogLevels, consola } from 'consola';
import { describe, expect, it } from 'vitest';
import { getVersion } from '../../../src/version';
import { runMain } from '../../fixtures/run-main';

const ENV = { MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-main-')), 'applist.yaml') };

describe('main', () => {
  // `macup v<version>` is the string the compiled-binary smoke asserts
  // (test/e2e), so the in-process answer and the binary's are held to one
  // expectation.
  it.each([
    { args: ['--version'], shows: `macup v${getVersion()}` },
    { args: ['--help'], shows: 'USAGE' },
    // citty's own usage for a subcommand, printed through consola: the branch
    // runMain ended with exit(0).
    { args: ['brew', '--help'], shows: 'macup brew <command> --help' },
  ])('resolves $args to 0 rather than exiting', async ({ args, shows }) => {
    // consola stays silent under a test runner; this lifts it to its CLI
    // default so citty's usage screen reaches the captured stdout.
    const level = consola.level;
    consola.level = LogLevels.info;
    try {
      const { code, stdout } = await runMain(args, { env: ENV });
      expect(code).toBe(0);
      expect(stdout).toContain(shows);
    } finally {
      consola.level = level;
    }
  });

  it("returns each run's own code and leaves process.exitCode as it found it", async () => {
    const before = process.exitCode;
    // A caller's own code, which a run must neither read nor overwrite.
    process.exitCode = 3;
    try {
      expect((await runMain(['--bogus'], { env: ENV })).code).toBe(1);
      expect((await runMain(['brew', 'track', 'ripgrep'], { env: ENV })).code).toBe(0);
      expect(process.exitCode).toBe(3);
    } finally {
      process.exitCode = before;
    }
  });
});
