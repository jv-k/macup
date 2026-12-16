/**
 * The typed failures macup raises, and the exit codes they carry.
 *
 * A `MacupError` is a condition macup diagnosed and worded for the user; the
 * CLI's error boundary prints its message alone. Anything else escaping is a
 * bug, and keeps its stack trace so it reads like one. New failure modes add a
 * subclass here rather than throwing a bare Error (`docs/CODING_STANDARDS.md`).
 *
 * @module
 */

import type { PackageRef } from './plugins/types';

/**
 * A failure macup diagnosed and worded for the user, as opposed to a crash.
 * The CLI's error boundary catches this and prints the message alone, so a
 * subclass's text is the whole of what the user sees — anything else escapes
 * with its stack trace, which is the right outcome for a genuine bug.
 *
 * The boundary itself lives in `src/cli/error-boundary.ts`.
 */
export class MacupError extends Error {
  /** Stable discriminator, so a caller can branch on the failure without matching message text. */
  readonly kind: string = 'macup-error';
  /** The process exit code this failure produces. @see docs/CODING_STANDARDS.md */
  readonly exitCode: number = 1;
}

/**
 * A backend is unavailable on this machine: a required binary does not resolve
 * on PATH. A fact about the machine, never a user choice, which is why
 * `CONTEXT.md` keeps it distinct from a skip. Plugins throw this from `check()`
 * rather than a bare Error (ADR 0011), because the composite `all` catches
 * exactly this class to isolate an unavailable backend and carry on (ADR 0033).
 */
export class ErrPluginUnavailable extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'plugin-unavailable';

  constructor(
    readonly pluginId: string,
    readonly reason: string,
  ) {
    super(`Plugin "${pluginId}" is unavailable: ${reason}`);
  }
}

/**
 * An invocation named a plugin the applist disables (ADR 0099). A user choice,
 * unlike {@link ErrPluginUnavailable}: the named verb is refused whatever it is,
 * and the message names the command that turns the plugin back on.
 */
export class ErrPluginDisabled extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'plugin-disabled';

  constructor(readonly pluginId: string) {
    super(
      `${pluginId} is disabled: skipping its packages. Enable it with \`macup plugins enable ${pluginId}\``,
    );
  }
}

/**
 * The applist on disk does not satisfy the schema, or a staged mutation would
 * not. Raised on the way in and on the way out: validating only on load let a
 * bad in-memory edit overwrite good data and surface a file already lost (#48).
 * The message names the path and, when backups exist, how to roll back.
 */
export class ErrInvalidConfig extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'invalid-config';

  constructor(
    readonly configPath: string,
    message: string,
  ) {
    super(`Invalid configuration at ${configPath}: ${message}`);
  }
}

/**
 * A malformed invocation macup rejected before doing any work — a flag
 * missing its value, say. Distinct from ErrInvalidConfig: nothing was read,
 * so there is no file to blame and no backup to offer.
 */
export class ErrUsage extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'usage';
}

/**
 * An applist the user named explicitly (`--applist` / `$MACUP_APPLIST`) that
 * isn't on disk. The default locations create the file on first write; a
 * named one is far more likely a typo, so macup stops and shows the absolute
 * path it resolved (ADR 0044).
 */
export class ErrApplistNotFound extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'applist-not-found';

  constructor(
    readonly applistPath: string,
    readonly source: string,
  ) {
    super(`No applist at ${applistPath} (selected by ${source})`);
  }
}

/**
 * A name given to `untrack` that two or more tracked entries under one key
 * answer to by package identity, as `foo` does to `a/tap/foo` and `b/tap/foo`
 * (ADR 0074). macup will not guess which one the user means, so the verb
 * removes nothing and the message lists each spelling to choose from.
 */
export class ErrAmbiguousPackage extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'ambiguous-package';

  constructor(
    readonly key: string,
    /** Each ambiguous name, and the tracked spellings it matches in file order. */
    readonly matches: ReadonlyMap<string, readonly string[]>,
  ) {
    super(
      [...matches]
        .map(
          ([name, spellings]) =>
            `${name} matches more than one entry in ${key}: ${spellings.join(', ')}`,
        )
        .concat('Give the full spelling of the entry to untrack. Nothing was untracked.')
        .join('\n'),
    );
  }
}

/**
 * A bundle verb that reads one bundle was given a bare name that no source
 * has (#732): no inline body, no file, no cached remote and no starter
 * bundle. The applist is not at fault, so the message names no file. It lists
 * the bundles there are, so the reader can pick one.
 */
export class ErrBundleNotFound extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'bundle-not-found';

  constructor(
    /** The name as the command line gave it. */
    readonly bundle: string,
    /** Every bundle name the catalog holds, once each, in catalog order. */
    readonly known: readonly string[],
  ) {
    const last = known.at(-1);
    const list = known.length > 1 ? `${known.slice(0, -1).join(', ')} and ${last}` : last;
    super(
      `No bundle is named "${bundle}".${list === undefined ? '' : ` The bundles are ${list}.`}`,
    );
  }
}

/** A backup listed a moment ago is gone — deleted or moved between listing and restore. */
export class ErrBackupNotFound extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'backup-not-found';

  constructor(readonly path: string) {
    super(`Backup not found: ${path}`);
  }
}

/**
 * `macup self-update` could not upgrade macup: no package manager owns this
 * copy, the manager is missing, the latest version could not be read, or the
 * upgrade command failed. The message says which, and what to do instead.
 */
export class ErrSelfUpdate extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'self-update';
}

/**
 * `macup schedule` could not install or remove the LaunchAgent: macup is not
 * on PATH for launchd to start, or `launchctl` refused the job. The message
 * says which, with launchctl's own words.
 */
export class ErrSchedule extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'schedule';
}

/**
 * A bundle verb could not take `state.yaml.lock`, because a live macup process
 * holds it (ADR 0080). Only `bundle install`, `bundle update` and
 * `bundle uninstall` write the state file, and two at once could lose a
 * provenance record, so the second one stops rather than waits.
 */
export class ErrStateLocked extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'state-locked';

  constructor(
    readonly lockPath: string,
    readonly holderPid: number | undefined,
  ) {
    super(
      `Another macup run holds the state lock (${holderPid === undefined ? 'a process that has just taken it' : `process ${holderPid}`}, ${lockPath}). Wait for it to finish, then try again.`,
    );
  }
}

/**
 * A backend's probe outlived the time limit its caller set, so a caller can
 * tell a backend that took too long from one that failed. `probeOrThrow`
 * throws it (`src/plugins/probe.ts`), and the dashboard's checks show it as a
 * `Timed out` state. Exit code 1, as for every other diagnosed failure: the
 * backend did not answer, and a script reads that as it reads a failure.
 */
export class ProbeTimeoutError extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'probe-timeout';

  constructor(readonly timeoutMs: number) {
    super(`probe timed out after ${Math.round(timeoutMs / 1000)}s`);
  }
}

/** One failed ref inside an install/update batch, and its bounded failure text. */
export interface MutateFailure {
  /**
   * The package ref that failed: a non-zero exit, or an exit-0 no-op the
   * plugin recognises as one (system's `No such update`).
   */
  readonly ref: PackageRef;
  /** Bounded/truncated text: a subprocess's stderr (falling back to stdout) from `mutateRefs`, or the message of an error the command loop caught (#162). Never the raw unbounded output. */
  readonly message: string;
  /**
   * Set when the backend refused an uninstall by its own rule, as brew does
   * for a formula another installed formula depends on. The back-out records
   * such a package as residue with the reason `refused` rather than `failed`
   * (ADR 0080, ADR 0082 decision 3).
   */
  readonly refused?: true;
}

/**
 * An install or update batch attempts every ref rather than aborting at the
 * first failure, then throws this once after the batch finishes, naming every
 * ref that failed and its message. `mutateRefs` (the shared per-ref loop in
 * `src/plugins/helpers.ts`, used by brew/npm/cargo/pip/go/pnpm) throws it, and
 * so do the loops mas, system and xcode keep for themselves (#160). Replaces
 * the bare `Error` those loops used to throw on a non-zero exit, which escaped
 * the CLI's error boundary as a raw stack trace instead of a one-line message (#122).
 */
export class ErrMutateFailed extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'mutate-failed';

  constructor(readonly failures: readonly MutateFailure[]) {
    super(
      `${failures.length} ${failures.length === 1 ? 'ref' : 'refs'} failed:\n${failures
        .map((f) => `  ${f.ref.name}: ${f.message}`)
        .join('\n')}`,
    );
  }
}

/**
 * A backend's info command could not answer for one package (#497): it exited
 * non-zero, or the plugin could not name the package to it, as go cannot for
 * an import path with no binary in its install directory, or the App Store for
 * a name `mas list` does not know. `macup <plugin> info` prints the message
 * alone, and the Dashboard's Info sidebar shows it in place of the output.
 */
export class ErrInfoFailed extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'info-failed';
}

/**
 * A backend's search command failed, as when the registry cannot be reached
 * (#778). Finding nothing is not this: a plugin returns no results for that.
 * The Dashboard's search shows the message on its Search failed card, so the
 * reader is never told there is no such package when the search did not run.
 */
export class ErrSearchFailed extends MacupError {
  /** @see {@link MacupError.kind} */
  override readonly kind = 'search-failed';
}
