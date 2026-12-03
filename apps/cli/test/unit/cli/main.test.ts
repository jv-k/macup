// `main(argv, deps)` is the entry point's interface (#150): it resolves to the
// exit code the process adapter hands to `process.exit`, and never exits the
// process itself. Vitest turns a `process.exit()` into a thrown error, so each
// case here fails loudly if a path still exits instead of resolving.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LogLevels, consola } from 'consola';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getVersion } from '../../../src/version';
import { runMain } from '../../fixtures/run-main';

// The dashboard itself needs Bun and a terminal; here it only has to be opened.
const openDashboard = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../src/dashboard/open', () => ({ openDashboard }));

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

  // #250: bare `macup` opens the dashboard where someone can use it, and
  // prints the one-line hint to a pipe or CI, as the wizard did.
  describe('bare macup', () => {
    const saved = {
      stdin: Object.getOwnPropertyDescriptor(process.stdin, 'isTTY'),
      stdout: Object.getOwnPropertyDescriptor(process.stdout, 'isTTY'),
    };
    afterEach(() => {
      for (const [name, desc] of Object.entries(saved)) {
        const stream = process[name as 'stdin' | 'stdout'];
        if (desc) Object.defineProperty(stream, 'isTTY', desc);
        else Reflect.deleteProperty(stream, 'isTTY');
      }
      Reflect.deleteProperty(process.versions, 'bun');
      openDashboard.mockClear();
    });

    it.each([
      { stdin: true, stdout: true, opens: true },
      { stdin: false, stdout: true, opens: false },
      { stdin: true, stdout: false, opens: false },
    ])('stdin TTY $stdin, stdout TTY $stdout: dashboard $opens', async (tty) => {
      Object.defineProperty(process.stdin, 'isTTY', { value: tty.stdin, configurable: true });
      Object.defineProperty(process.stdout, 'isTTY', { value: tty.stdout, configurable: true });
      // The compiled binary's runtime, which the dashboard requires.
      Object.defineProperty(process.versions, 'bun', { value: '1.3.0', configurable: true });

      const { code, stdout } = await runMain([], { env: ENV });

      expect(code).toBe(0);
      expect(openDashboard).toHaveBeenCalledTimes(tty.opens ? 1 : 0);
      expect(stdout.includes('Run with --help or a command.')).toBe(!tty.opens);
    });
  });
});
