// `main(argv, deps)` is the entry point's interface (#150): it resolves to the
// exit code the process adapter hands to `process.exit`, and never exits the
// process itself. Vitest turns a `process.exit()` into a thrown error, so each
// case here fails loudly if a path still exits instead of resolving.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LogLevels, consola } from 'consola';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rejectUnknownTopLevelFlag } from '../../../src/cli/main';
import { ErrUsage } from '../../../src/errors';
import { getVersion } from '../../../src/version';
import { runMain } from '../../fixtures/run-main';
import { fakeTerminal } from '../../fixtures/terminal';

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
    let restoreTerminal = () => {};
    afterEach(() => {
      restoreTerminal();
      Reflect.deleteProperty(process.versions, 'bun');
      openDashboard.mockClear();
    });

    const HINT = 'Run with --help or a command.';
    const NO_BUN =
      'the dashboard needs Bun: run the compiled macup binary, or run the source with `bun`';
    it.each([
      { stdin: true, stdout: true, bun: true, code: 0, opens: true, says: '' },
      { stdin: false, stdout: true, bun: true, code: 0, opens: false, says: HINT },
      { stdin: true, stdout: false, bun: true, code: 0, opens: false, says: HINT },
      // Node at a terminal: OpenTUI needs Bun.
      { stdin: true, stdout: true, bun: false, code: 1, opens: false, says: NO_BUN },
    ])('stdin TTY $stdin, stdout TTY $stdout, Bun $bun: dashboard $opens', async (row) => {
      restoreTerminal = fakeTerminal({ stdin: row.stdin, stdout: row.stdout });
      if (row.bun)
        Object.defineProperty(process.versions, 'bun', { value: '1.3.0', configurable: true });

      const { code, stdout, stderr } = await runMain([], { env: ENV });

      expect(code).toBe(row.code);
      expect(openDashboard).toHaveBeenCalledTimes(row.opens ? 1 : 0);
      expect(`${stdout}${stderr}`).toContain(row.says);
      expect(stdout.includes(HINT)).toBe(row.says === HINT);
    });

    // #674: `macup setup` opens the wizard over the Dashboard whatever is on
    // disk, and a pipe gets a usage error rather than bare macup's hint, since
    // it asked for something only a terminal can show.
    const NEEDS_TERMINAL = '`macup setup` needs a terminal';
    it.each([
      { stdin: true, stdout: true, code: 0, opens: true, says: '' },
      { stdin: false, stdout: true, code: 1, opens: false, says: NEEDS_TERMINAL },
      { stdin: true, stdout: false, code: 1, opens: false, says: NEEDS_TERMINAL },
    ])('setup with stdin TTY $stdin, stdout TTY $stdout: wizard $opens', async (row) => {
      restoreTerminal = fakeTerminal({ stdin: row.stdin, stdout: row.stdout });
      Object.defineProperty(process.versions, 'bun', { value: '1.3.0', configurable: true });

      const { code, stdout, stderr } = await runMain(['setup'], { env: ENV });

      expect(code).toBe(row.code);
      expect(openDashboard.mock.calls).toEqual(
        row.opens ? [[expect.anything(), { setup: true }]] : [],
      );
      expect(`${stdout}${stderr}`).toContain(row.says);
    });
  });
});

// The rejection below main() (#614): through main() only the printed text and
// the exit code are visible, so the subclass the error boundary reads is pinned
// here, where the thrown error is.
describe('rejectUnknownTopLevelFlag', () => {
  it('throws an ErrUsage with exit code 1 for a top-level flag macup does not know', () => {
    const reject = () => rejectUnknownTopLevelFlag(['--bogus'], []);

    expect(reject).toThrow(ErrUsage);
    expect(reject).toThrow(expect.objectContaining({ exitCode: 1 }));
  });
});
