/**
 * Cross-cutting types for the CLI's top-level dispatch.
 *
 * `CliDeps` is the bag of everything wired up at startup (exec runner,
 * status bar, plugin registry, lazy config store, log, env-resolved
 * paths, color/verbose/debug flags). It's threaded through every command
 * noun's factory (`commands/nouns.ts`); each run body grabs what it needs
 * and ignores the rest. A single deps shape keeps the wiring trivial — no
 * per-noun wiring in main.ts.
 *
 * @module
 */

import type { RoundOpener, TrackedOpener } from '../bundles/tracked-store';
import type { PathResolution } from '../config/paths';
import type { RecordRun } from '../config/runs';
import type { ConfigStore } from '../config/store';
import type { UiSink } from '../exec/streaming';
import type { Plugin } from '../plugins/types';
import type { ExecRunner, Logger, PluginContext } from '../plugins/types';

/** citty's parsed args, untyped at this boundary because each command knows its own shape. */
export type ParsedArgs = Record<string, unknown>;

/** How {@link CliDeps.getStore} opens the applist for one caller. */
export interface StoreOpenOptions {
  /**
   * Where the migration line prints. `stdout` by default. `check` asks for
   * `stderr`, because the shell notice prints check's stdout (#735).
   */
  readonly notices?: 'stdout' | 'stderr';
}

/**
 * Everything a command is handed: the exec runner, the registry, config access,
 * and the machine facts. Assembled once by `bootstrap` (`src/cli/bootstrap.ts`)
 * and passed down, so no command reaches for a global. The one exception is the
 * json bit at the print seam (`ui/log.ts`), set once by bootstrap (ADR 0086).
 */
export interface CliDeps {
  /** The assembled runner, decorators included. @see {@link ExecRunner} */
  readonly exec: ExecRunner;
  /** Host-routed output. @see {@link Logger} */
  readonly log: Logger;
  /** Suppress spinners and progress; set under `--debug`, where the tracer owns output, and under `--json`, where the document owns stdout. */
  readonly suppressBar: boolean;
  /** `--verbose`. */
  readonly verbose: boolean;
  /** `--debug`. */
  readonly debug: boolean;
  /** Whether ANSI is wanted, resolved once from `NO_COLOR` and TTY state. */
  readonly color: boolean;
  /**
   * Whether `--theme` chose the run's theme, so the Dashboard's theme keys
   * change it for this run only and save nothing (#535). Absent in deps a
   * test builds by hand, where it reads as false.
   */
  readonly themeFromFlag?: boolean;
  /** Plugins usable on this machine, already filtered by OS and PATH. */
  readonly registry: readonly Plugin[];
  /**
   * The plugins the applist disables, on this OS, whether on PATH or not
   * (ADR 0099). None of them is in {@link CliDeps.registry}. A read command
   * names them, and a run reports their packages as `disabled`. Absent in
   * deps a test builds by hand, where it reads as none.
   */
  readonly disabled?: readonly Plugin[];
  /** Where config lives for this run. Cheap and side-effect free, unlike {@link CliDeps.getStore}. */
  readonly resolvePaths: () => PathResolution;
  /**
   * Open the applist. Not side-effect free: loading migrates a pre-1.x layout
   * and refuses a named-but-missing applist (ADR 0044). Under --dry-run the
   * migration stays in memory and nothing is written (#708). The line that
   * says so prints on stdout, unless `notices` sends it to stderr.
   */
  readonly getStore: (options?: StoreOpenOptions) => Promise<ConfigStore>;
  /**
   * Lay the adopted bundles over a literal store, for the read and plan
   * paths (#81). Resolves once per run and prints its warnings once.
   */
  readonly trackedView?: TrackedOpener;
  /**
   * Open one Dashboard round of the adopted set over a literal store. Opens
   * the set again on every call, and only the first call warns (ADR 0093).
   */
  readonly trackedRound: RoundOpener;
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
