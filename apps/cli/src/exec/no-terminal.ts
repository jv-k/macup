/**
 * The dashboard's runner (ADR 0101): every command runs with no controlling
 * terminal, so a command that asks for a password by itself cannot draw over
 * the dashboard or take its keyboard (#718). It fails at once, and the run
 * window says why.
 *
 * sudo alone keeps the terminal. macOS keys sudo's cached credentials to the
 * terminal (`timestamp_type=tty`), so `sudo -n <cmd>` finds the password the
 * one `sudo -v` took only from the same terminal. The host starts sudo only as
 * that `sudo -v`, on the normal screen, or as `sudo -n`, which never asks.
 *
 * @module
 */

import type { ExecResult, ExecRunOptions, ExecRunner } from '../plugins/types';

/** Runs every command but `sudo` with {@link ExecRunOptions.noTerminal} set. */
export class NoTerminalExecRunner implements ExecRunner {
  private readonly inner: ExecRunner;

  constructor(inner: ExecRunner) {
    this.inner = inner;
  }

  run(cmd: string, args: readonly string[], opts: ExecRunOptions = {}): Promise<ExecResult> {
    return this.inner.run(cmd, args, cmd === 'sudo' ? opts : { ...opts, noTerminal: true });
  }

  onPath(cmd: string): boolean {
    return this.inner.onPath(cmd);
  }
}
