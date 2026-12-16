/**
 * Operation-scoped elevation (ADR 0040, ADR 0075): macup never runs as root,
 * and raises privilege only for an operation a plugin names in its manifest's
 * `elevates`.
 *
 * The host asks for the password once, before the batch renders, with
 * {@link authorizeRun}. The operation then runs through
 * {@link ElevatedExecRunner}, which turns each command into `sudo -n
 * <command>`, so no password prompt can land inside the output pane. A refusal
 * is data, not a throw: `applyRefs` turns it into one failure per ref and the
 * rest of the run carries on. A dry run never gets here.
 *
 * @module
 */

import { boundFailureText } from './helpers';
import type {
  ElevatableOperation,
  ExecResult,
  ExecRunOptions,
  ExecRunner,
  Plugin,
  PluginManifest,
} from './types';

/**
 * The outcome of the run's one pre-authorization: granted, or declined with
 * the reason sudo gave (a wrong password, no sudo rights, no terminal).
 */
export type Elevation =
  | { readonly granted: true }
  | { readonly granted: false; readonly reason: string };

/** Whether this manifest declares `operation` as needing root. */
export function elevates(manifest: PluginManifest, operation: ElevatableOperation): boolean {
  return manifest.elevates?.includes(operation) ?? false;
}

/** The plugins that declare `operation` in `elevates`, in the order given. */
export function elevating(plugins: readonly Plugin[], operation: ElevatableOperation): Plugin[] {
  return plugins.filter((p) => elevates(p.manifest, operation));
}

/** How one {@link authorizeRun} call runs. */
export interface AuthorizeOptions {
  /** Prints and runs nothing, so it never escalates. */
  readonly dryRun: boolean;
  /**
   * A person is at a terminal to type a password. Without one, the check
   * never prompts: it succeeds only where sudo needs no password (cached
   * credentials, a NOPASSWD rule), so an unattended run degrades rather than
   * hangs.
   */
  readonly interactive: boolean;
  readonly signal: AbortSignal;
}

/**
 * The first line sudo wrote, which carries its reason ("a password is
 * required", "Sorry, try again."), or the exit code when it wrote nothing.
 */
export function refusalReason(r: ExecResult): string {
  const line = r.stderr
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '');
  return line ?? `sudo exited ${r.exitCode}`;
}

/**
 * Pre-authorize once for a run, when any of the plugins that will act
 * declares `operation` in `elevates` and the run is not a dry run: `sudo -v`
 * at a terminal, `sudo -n -v` without one. Call it at the confirmation step,
 * before any spinner or output pane exists, since that is the one moment the
 * terminal is quiet.
 * @returns undefined when nothing needs root, so nothing was asked.
 */
export async function authorizeRun(
  plugins: readonly Plugin[],
  operation: ElevatableOperation,
  exec: ExecRunner,
  opts: AuthorizeOptions,
): Promise<Elevation | undefined> {
  if (opts.dryRun || !plugins.some((p) => elevates(p.manifest, operation))) return undefined;
  const args = opts.interactive ? ['-v'] : ['-n', '-v'];
  const r = await exec.run('sudo', args, { signal: opts.signal, kind: 'check' });
  return r.exitCode === 0 ? { granted: true } : { granted: false, reason: refusalReason(r) };
}

/**
 * Runs every command as root without prompting, `sudo -n <cmd> <args...>`,
 * through the runner it wraps, so dry-run, logging, and redaction still apply.
 * `-n` fails at once with "a password is required" if the credentials the
 * run pre-authorized have lapsed, rather than prompting mid-render.
 *
 * sudo's default `env_reset` drops the environment sudo was started with, so
 * a command's `opts.env` goes through sudo as arguments instead,
 * `sudo -n env KEY=VALUE <cmd> <args...>`, and sudo itself gets no env. The
 * values are then on the command line, so they must not be secrets.
 */
export class ElevatedExecRunner implements ExecRunner {
  private readonly inner: ExecRunner;

  constructor(inner: ExecRunner) {
    this.inner = inner;
  }

  run(cmd: string, args: readonly string[], opts: ExecRunOptions = {}): Promise<ExecResult> {
    const { env, ...rest } = opts;
    const assignments = Object.entries(env ?? {}).map(([k, v]) => `${k}=${v}`);
    const command = assignments.length > 0 ? ['env', ...assignments, cmd] : [cmd];
    return this.inner.run('sudo', ['-n', ...command, ...args], rest);
  }

  onPath(cmd: string): boolean {
    return this.inner.onPath(cmd);
  }
}

/** The failure each ref carries when its operation needed root and the run had none. */
export function declinedMessage(reason: string): string {
  return boundFailureText(
    `not run: this needs root, and sudo did not grant it (${reason}). Run it again at a terminal and enter your password.`,
  );
}

/**
 * The line a dry run prints when any of these plugins declares `operation`
 * in `elevates`, since a dry run asks for no password.
 * @returns undefined when none of them does, so there is nothing to say.
 */
export function dryRunElevationNote(
  plugins: readonly Plugin[],
  operation: ElevatableOperation,
): string | undefined {
  const ids = elevating(plugins, operation).map((p) => p.manifest.id);
  if (ids.length === 0) return undefined;
  return `${ids.join(', ')} ${operation} would run each command above as root, as \`sudo -n <command>\`, after one password check. A dry run asks for none.`;
}
