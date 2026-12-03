/**
 * Cross-cutting types for the CLI's top-level dispatch.
 *
 * `CliDeps` is the bag of everything wired up at startup (exec runner,
 * status bar, plugin registry, lazy config store, log, env-resolved
 * paths, color/verbose/debug flags). It's threaded through every
 * ActionCommand.run(); each action grabs what it needs and ignores the
 * rest. A single deps shape keeps the wiring trivial — no per-action
 * wiring in main.ts.
 *
 * `ActionCommand` covers the stand-alone commands: `macup cleanup`,
 * `restore`, `logo`, `plugins`, `config`, `completions`,
 * `install-completions`, `undo`, `doctor`, `self-update`. Each carries its own `args`
 * schema and a `run()`; main.ts adapts them into citty subcommands
 * (ADR 0029). They were `FlagAction`s — flag-triggered actions on the
 * main command with a `matches()` predicate — back when they were
 * spelled `--restore`.
 *
 * @module
 */

import type { ArgsDef } from 'citty';
import type { TrackedOpener } from '../bundles/tracked-store';
import type { PathResolution } from '../config/paths';
import type { RecordRun } from '../config/runs';
import type { ConfigStore } from '../config/store';
import type { UiSink } from '../exec/streaming';
import type { Plugin } from '../plugins/types';
import type { ExecRunner, Logger, PluginContext } from '../plugins/types';

/** citty's parsed args, untyped at this boundary because each command knows its own shape. */
export type ParsedArgs = Record<string, unknown>;

/**
 * Everything a command is handed: the exec runner, the registry, config access,
 * and the machine facts. Assembled once by `bootstrap` (`src/cli/bootstrap.ts`)
 * and passed down, so no command reaches for a global.
 */
export interface CliDeps {
  /** The assembled runner, decorators included. @see {@link ExecRunner} */
  readonly exec: ExecRunner;
  /** Host-routed output. @see {@link Logger} */
  readonly log: Logger;
  /** Suppress spinners and progress; set under `--debug`, where the tracer owns output. */
  readonly suppressBar: boolean;
  /** `--verbose`. */
  readonly verbose: boolean;
  /** `--debug`. */
  readonly debug: boolean;
  /** Whether ANSI is wanted, resolved once from `NO_COLOR` and TTY state. */
  readonly color: boolean;
  /** Plugins usable on this machine, already filtered by OS and PATH. */
  readonly registry: readonly Plugin[];
  /** Where config lives for this run. Cheap and side-effect free, unlike {@link CliDeps.getStore}. */
  readonly resolvePaths: () => PathResolution;
  /**
   * Open the applist. Not side-effect free: loading migrates a pre-1.x layout
   * and refuses a named-but-missing applist (ADR 0044), so a dry-run path uses
   * {@link CliDeps.resolvePaths} instead.
   */
  readonly getStore: () => Promise<ConfigStore>;
  /**
   * Lay the adopted bundles over a literal store, for the read and plan
   * paths (#81). Resolves once per run and prints its warnings once.
   */
  readonly trackedView?: TrackedOpener;
  /** The environment, passed rather than read so tests can vary it. */
  readonly env: NodeJS.ProcessEnv;
  /** Home directory, passed rather than read for the same reason as {@link CliDeps.env}. */
  readonly home: string;
  /** The base for a relative path argument. The live process's when absent. */
  readonly cwd?: string;
  /** Host platform, resolved once at startup so commands don't read process.platform. */
  readonly platform: NodeJS.Platform;
  /** Process-wide cancellation signal. Aborted on SIGINT by main.ts. */
  readonly signal: AbortSignal;
  /** Trip the cancellation signal. Used by the SIGINT handler. */
  readonly abort: () => void;
  /**
   * The exec/log/signal triple every plugin call needs, built once here so
   * host modules stop hand-assembling it themselves (#136). Exactly `{ exec,
   * log, signal }` above — bundled for the one shape plugins actually take.
   */
  readonly pluginContext: PluginContext;
  /**
   * Where an update hands what it is about to change, for `undo --run` (ADR
   * 0074). Optional so a test's hand-built deps record nothing unless it asks;
   * `bootstrap` always sets it.
   */
  readonly recordRun?: RecordRun;
  /**
   * Send the streamed subprocess output (ADR 0043) to `sink` instead of the
   * terminal, until the returned function puts the terminal sink back. The
   * dashboard takes it while it is open, because a line printed to the
   * terminal would draw over the screen. Absent where nothing streams (a
   * pipe, `--debug`) and in deps a test builds by hand.
   */
  readonly streamTo?: (sink: UiSink) => () => void;
}

/**
 * A command noun with no plugin of its own (`restore`, `doctor`, `cleanup`).
 * Adapted into a citty subcommand by the entry point, which is what let these
 * stop being root flags without rewriting each one (ADR 0029).
 */
export interface ActionCommand {
  /** The command word: `macup <name>`. Also the key of the trigger arg in `args`. */
  readonly name: string;
  /** One line, shown in help and the shells' completions. */
  readonly description: string;
  /**
   * The action's own arg schema. The entry keyed by `name` is the trigger:
   * `boolean` for a plain command, `string` when the command takes a value
   * (the shell, for the completion commands). main.ts reads that type to
   * decide the subcommand's shape, so keep the two in step.
   */
  readonly args: ArgsDef;
  /** Do the thing. Sets `process.exitCode` rather than calling exit, so piped output finishes flushing. */
  run(args: ParsedArgs, deps: CliDeps): Promise<void>;
}
