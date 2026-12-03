/**
 * Startup wiring. Reads the parsed verbosity flags, constructs the
 * status bar, picks the right exec runner via the buildExecRunner
 * factory, and assembles a CliDeps bag for everything downstream.
 *
 * Kept here (vs inline in main.ts) so the entry point can stay declarative:
 * main() strips the global flags from argv, hands them and its own
 * overrides to bootstrap(), and builds the command tree over the result.
 *
 * @module
 */

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { expandUserPath, resolveConfigPaths } from '../config/paths';
import { ConfigStore } from '../config/store';
import { buildExecRunner } from '../exec/build';
import { fileLogSink } from '../exec/logging';
import { ExecaExecRunner } from '../exec/run';
import { defaultRegistry } from '../plugins/registry';
import type { ExecRunner, Plugin, PluginContext } from '../plugins/types';
import { useColor } from '../runtime';
import * as logui from '../ui/log';
import { StreamSink } from '../ui/stream-sink';
import type { CliDeps } from './types';

/**
 * What bootstrap needs from the outside world. The env, home, cwd, existence
 * probe, registry, and exec runner are all overridable so the whole startup
 * path can be driven in-process by a test rather than only by spawning the
 * binary (#150).
 */
export interface BootstrapInput {
  readonly debug: boolean;
  readonly verbose: boolean;
  /** Override env / home for tests; defaults to the live process. */
  readonly env?: NodeJS.ProcessEnv;
  readonly home?: string;
  /** `--applist <path>`, already stripped from argv (#17). */
  readonly applist?: string;
  /** `--log <path>`, already stripped from argv (#16). */
  readonly log?: string;
  /**
   * `--json` is on the command line: stdout belongs to the document, so a
   * plugin's informational lines go to stderr (ADR 0056 rule 6).
   */
  readonly json?: boolean;
  /** Base for a relative --applist / --log; defaults to the live process cwd. */
  readonly cwd?: string;
  /** Filesystem probe for path resolution; injectable so the precedence order is testable in-process. */
  readonly exists?: (path: string) => boolean;
  /** The plugins this run dispatches to; defaults to the built-ins on this OS and PATH. */
  readonly registry?: readonly Plugin[];
  /**
   * The runner every subprocess goes through, before the --debug, streaming,
   * and --log decorators wrap it; defaults to the live execa runner. A test
   * passes a FixtureExecRunner here so nothing real is spawned.
   */
  readonly exec?: ExecRunner;
}

/**
 * Assemble everything the commands need: the exec runner with its decorators,
 * the plugin registry, config path resolution, and the store accessor.
 *
 * Also the natural seam for tests — construct deps here and the rest of the CLI
 * follows, with no subprocess and no real config.
 *
 * @returns the dependency bag every command receives
 */
export function bootstrap(input: BootstrapInput): CliDeps {
  const env = input.env ?? process.env;
  const home = input.home ?? homedir();
  const exists = input.exists ?? existsSync;
  const color = useColor();

  // Streaming feedback (ADR 0043): the runner routes subprocess chunks
  // through a UiSink that prints them as gutter lines. On a real TTY (and
  // not --debug) the sink is attached; under a pipe/CI it stays null so
  // piped output isn't polluted, and under --debug the tracer owns output.
  const useStreaming = !input.debug && process.stdout.isTTY === true;

  const registry = input.registry ?? defaultRegistry();
  const sigintController = new AbortController();
  const baseExec = input.exec ?? new ExecaExecRunner();
  const streamingSink = useStreaming ? new StreamSink() : undefined;

  // File logging (#16, ADR 0045). The flag wins over the env var, matching
  // --applist / $MACUP_APPLIST. Absent both, no sink is built and the runner
  // is exactly what it was before, so the default path pays nothing.
  const logPath = input.log ?? env.MACUP_LOG;
  const logSink = logPath
    ? fileLogSink(expandUserPath(logPath, home, input.cwd ?? process.cwd()))
    : undefined;

  const exec = buildExecRunner({ baseExec, debug: input.debug, streamingSink, color, logSink });

  // Frame-aware (ADR 0033): plugin warnings emitted mid-wizard must join
  // the gutter like every other line, so the Logger writes through the
  // theme's print seams. Outside the wizard framed() is the identity and
  // these are plain console writes on the same streams as before. Under
  // --json, info joins warn and error on stderr, so stdout holds one
  // document whatever the plugin says (ADR 0056 rule 6). The wizard takes
  // no --json, so its framed info lines are unchanged.
  const log = {
    info: input.json ? (m: string) => logui.printErr(m) : (m: string) => logui.print(m),
    warn: (m: string) => console.warn(logui.framed(m)),
    error: (m: string) => logui.printErr(m),
    debug: () => {},
  };

  // Built once, here, so every command/wizard call site hands a plugin this
  // same object instead of re-assembling the triple by hand (#136).
  const pluginContext: PluginContext = { exec, log, signal: sigintController.signal };

  const resolvePaths = () =>
    resolveConfigPaths({
      env: env as Partial<Record<string, string>>,
      home,
      exists,
      applist: input.applist,
      cwd: input.cwd,
    });

  const getStore = async (): Promise<ConfigStore> => {
    // The store refuses a named-but-missing applist itself (ADR 0044, ADR
    // 0058); the diagnostics read through the same store without loading.
    const store = new ConfigStore(resolvePaths());
    const result = await store.load();
    if (result.migrated) {
      const suffix = result.migrationBackupPath ? ` (backup: ${result.migrationBackupPath})` : '';
      console.log(logui.info(`migrated applist.yaml to new layout${suffix}`));
    }
    return store;
  };

  return {
    exec,
    log,
    suppressBar: input.debug,
    verbose: input.verbose,
    debug: input.debug,
    color,
    registry,
    resolvePaths,
    getStore,
    env,
    home,
    platform: process.platform,
    signal: sigintController.signal,
    abort: () => sigintController.abort(),
    pluginContext,
  };
}
