// #588: one helper runs a dashboard button's command through the ExecRunner
// and never rejects, so the Star and Copy buttons share its failure reasons.

import { describe, expect, it } from 'vitest';
import { runSettled } from '../../../src/dashboard/run-settled';
import type { ExecResult, ExecRunOptions, ExecRunner } from '../../../src/plugins/types';

/** One call the stub runner saw. */
interface Call {
  readonly cmd: string;
  readonly args: readonly string[];
  readonly opts: ExecRunOptions;
}

/** A runner that answers every call with `outcome` and keeps each call it was given. */
function stub(outcome: ExecResult | (() => never)): ExecRunner & { readonly calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async run(cmd: string, args: readonly string[], opts: ExecRunOptions = {}) {
      calls.push({ cmd, args, opts });
      return typeof outcome === 'function' ? outcome() : outcome;
    },
    onPath: () => true,
  };
}

describe('runSettled', () => {
  // Catches a button command run as an action rather than a query, one run
  // with the wrong command or arguments, or one that drops its stdin or the
  // quit signal.
  it('runs the command as a query with its arguments, input and signal, and exit 0 is success', async () => {
    const exec = stub({ stdout: '', stderr: '', exitCode: 0 });
    const signal = new AbortController().signal;
    const outcome = await runSettled(exec, 'open', ['https://example.com'], {
      input: 'text',
      signal,
    });
    expect(outcome).toEqual({ ok: true });
    expect(exec.calls).toEqual([
      {
        cmd: 'open',
        args: ['https://example.com'],
        opts: { kind: 'query', input: 'text', signal },
      },
    ]);
  });

  // Catches a failed run read as success, a rejection that escapes to the
  // button, or a reason left empty so the button cannot say why.
  it.each([
    {
      case: 'exits with a message',
      outcome: { stdout: '', stderr: ' no pasteboard\n', exitCode: 1 },
      says: 'no pasteboard',
    },
    {
      case: 'exits without one',
      outcome: { stdout: '', stderr: '', exitCode: 3 },
      says: 'open exited 3',
    },
    {
      case: 'throws an error',
      outcome: () => {
        throw new Error('spawn open ENOENT');
      },
      says: 'spawn open ENOENT',
    },
    {
      case: 'throws a non-error',
      outcome: () => {
        throw 'aborted';
      },
      says: 'aborted',
    },
  ])('says why when the command $case', async ({ outcome, says }) => {
    expect(await runSettled(stub(outcome), 'open', [])).toEqual({ ok: false, reason: says });
  });
});
