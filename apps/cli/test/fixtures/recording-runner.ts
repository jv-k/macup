// The call-recording ExecRunner (#406): wraps another runner, hands every call
// through to it, and keeps each command line it was asked to run, so a test
// can prove which subprocesses ran and which never did.

import type { ExecResult, ExecRunOptions, ExecRunner } from '../../src/plugins/types';

/** Runs every command on `inner`. `calls` holds each command line, `cmd` and its args joined by a space. */
export class RecordingRunner implements ExecRunner {
  readonly calls: string[] = [];
  constructor(private readonly inner: ExecRunner) {}

  run(cmd: string, args: readonly string[], opts?: ExecRunOptions): Promise<ExecResult> {
    this.calls.push([cmd, ...args].join(' '));
    return this.inner.run(cmd, args, opts);
  }

  onPath(cmd: string): boolean {
    return this.inner.onPath(cmd);
  }
}
