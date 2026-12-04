// Drives the whole entry point in-process (#150): `main(argv, deps)` with a
// FixtureExecRunner and a registry filtered by what that runner reports on
// PATH, so nothing real is spawned and no real backend is asked (ADR 0012).
// The regression suites that used to spawn `dist/cli.mjs` call this instead,
// and assert on the captured streams and the code `main` resolves to, which is
// the code the process adapter hands to `process.exit`.
//
// Output is captured at both layers a command can write through: the console
// methods (vitest swaps in its own console, so these never reach
// `process.stdout`) and the raw stream writes the pager and consola use.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';
import { type MainDeps, main } from '../../src/cli/main';
import { type FixtureEntry, FixtureExecRunner } from '../../src/exec/fixtures';
import { BUILTIN_PLUGINS, buildRegistry } from '../../src/plugins/registry';
import type { ExecRunner } from '../../src/plugins/types';
import { setJsonOutput } from '../../src/ui/log';

/** What one in-process run produced. */
export interface MainRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** The environment a run sees: everything else is the live process's. */
export interface MainEnv {
  /** The run's env, in place of `process.env`. Set MACUP_CONFIG to a sandbox. */
  readonly env: NodeJS.ProcessEnv;
  /** Base for a relative `--applist` / `--log`; defaults to the live cwd. */
  readonly cwd?: string;
  /** Home for `~` expansion; defaults to a path that does not exist. */
  readonly home?: string;
  /** What the backends answer; defaults to the committed brew recording. */
  readonly fixtures?: readonly FixtureEntry[];
  /** Binaries on PATH, which also decides the registry; defaults to `brew` alone. */
  readonly onPath?: readonly string[];
  /** A runner in place of the one built from `fixtures`, so a test can watch its calls. */
  readonly exec?: ExecRunner;
  /**
   * Fake a terminal on both streams for the run: `process.stdout.isTTY` and
   * `process.stderr.isTTY` read true, and are put back when it ends. Off by
   * default, so a run sees the pipe vitest gives it.
   */
  readonly tty?: boolean;
}

// Set `isTTY` on both streams for the length of a run, and return the undo.
// Defined as an own property, so a stream that had none gets none back.
function fakeTerminal(): () => void {
  const streams = [process.stdout, process.stderr];
  const saved = streams.map((s) => Object.getOwnPropertyDescriptor(s, 'isTTY'));
  for (const s of streams) {
    Object.defineProperty(s, 'isTTY', { value: true, configurable: true, writable: true });
  }
  return () => {
    streams.forEach((s, i) => {
      const was = saved[i];
      if (was) Object.defineProperty(s, 'isTTY', was);
      else Reflect.deleteProperty(s, 'isTTY');
    });
  };
}

const RECORDINGS = join(import.meta.dirname, 'recordings');

/** A committed recording from `test/fixtures/recordings/`, read synchronously. */
export function recording(name: string): FixtureEntry[] {
  return JSON.parse(readFileSync(join(RECORDINGS, `${name}.json`), 'utf8')) as FixtureEntry[];
}

/**
 * Run `macup <args>` in-process and capture what it wrote.
 * @param args the user's arguments, without the node binary and script path.
 */
export async function runMain(args: readonly string[], sandbox: MainEnv): Promise<MainRun> {
  const out: string[] = [];
  const err: string[] = [];
  const line =
    (into: string[]) =>
    (...parts: unknown[]) =>
      void into.push(`${parts.map(String).join(' ')}\n`);
  const raw =
    (into: string[]) =>
    (chunk: unknown, encoding?: unknown, cb?: unknown): boolean => {
      into.push(String(chunk));
      const done = typeof encoding === 'function' ? encoding : cb;
      if (typeof done === 'function') done();
      return true;
    };
  const spies = [
    vi.spyOn(console, 'log').mockImplementation(line(out)),
    vi.spyOn(console, 'info').mockImplementation(line(out)),
    vi.spyOn(console, 'error').mockImplementation(line(err)),
    vi.spyOn(console, 'warn').mockImplementation(line(err)),
    vi.spyOn(process.stdout, 'write').mockImplementation(raw(out) as typeof process.stdout.write),
    vi.spyOn(process.stderr, 'write').mockImplementation(raw(err) as typeof process.stderr.write),
  ];
  const exec =
    sandbox.exec ??
    new FixtureExecRunner({
      fixtures: sandbox.fixtures ?? recording('brew'),
      onPath: sandbox.onPath ?? ['brew'],
    });
  const deps: MainDeps = {
    env: sandbox.env,
    cwd: sandbox.cwd,
    home: sandbox.home ?? '/nonexistent-home',
    exec,
    registry: buildRegistry(BUILTIN_PLUGINS, {
      platform: 'darwin',
      onPath: (bin) => exec.onPath(bin),
    }),
  };
  const restoreTerminal = sandbox.tty ? fakeTerminal() : () => {};
  try {
    const code = await main(['node', 'macup', ...args], deps);
    return { code, stdout: out.join(''), stderr: err.join('') };
  } finally {
    for (const spy of spies) spy.mockRestore();
    restoreTerminal();
    // Bootstrap set the json bit from this run's argv; the next test starts without it.
    setJsonOutput(false);
  }
}
