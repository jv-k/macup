// The machine the open-app suites (#254, ADR 0077) run against: what
// `lsappinfo list` prints, and a runner whose answers to it change over the
// run, which FixtureExecRunner cannot do. A quit has to make an app go away
// between one listing and the next.

import { vi } from 'vitest';
import type { ExecResult, ExecRunner } from '../../src/plugins/types';

/** What `lsappinfo list` prints for these running bundles, trimmed to the line the match reads. */
export function lsappinfo(...paths: string[]): ExecResult {
  const stdout = paths
    .map((p, i) => `${i + 1}) "app" ASN:0x0-0x${i}:\n    bundle path="${p}"\n    pid = ${i}`)
    .join('\n');
  return { stdout, stderr: '', exitCode: 0 };
}

/**
 * A runner that answers `lsappinfo` from a queue whose last answer repeats,
 * and `osascript` with success. `run` is one spy, so a test can read every
 * call and its order against a plugin's own spies.
 */
export function queuedRunner(answers: ExecResult[]) {
  const queue = [...answers];
  const run = vi.fn(async (cmd: string, _args: readonly string[]): Promise<ExecResult> => {
    if (cmd === 'osascript') return { stdout: '', stderr: '', exitCode: 0 };
    return (queue.length > 1 ? queue.shift() : queue[0]) as ExecResult;
  });
  const exec: ExecRunner = { run, onPath: () => true };
  return { exec, run };
}

/** The `[cmd, ...args]` of every call a {@link queuedRunner} saw, joined by spaces. */
export function commandsRun(run: ReturnType<typeof queuedRunner>['run']): string[] {
  return run.mock.calls.map(([cmd, args]) => [cmd, ...args].join(' '));
}
