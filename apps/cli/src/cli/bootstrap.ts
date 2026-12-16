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

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  type TrackedOpenerDeps,
  createRoundOpener,
  createTrackedOpener,
} from '../bundles/tracked-store';
import { type PathResolution, expandUserPath, resolveConfigPaths } from '../config/paths';
import { type RecordRun, RunStore, runsDir } from '../config/runs';
import {
  PLUGIN_IDS,
  UiSchema,
  type UnknownApplistKey,
  formatApplistIssueLines,
  unknownKeyMessage,
} from '../config/schema';
import { ConfigStore, unknownKeysIn } from '../config/store';
import { ErrUsage } from '../errors';
import { buildExecRunner } from '../exec/build';
import { fileLogSink, guardedSink, runRecordLine } from '../exec/logging';
import { ExecaExecRunner } from '../exec/run';
import { NULL_SINK, type UiSink } from '../exec/streaming';
import { errorMessage } from '../plugins/probe';
import { defaultRegistry, splitDisabled } from '../plugins/registry';
import type { ExecRunner, Plugin, PluginContext } from '../plugins/types';
import { useColor } from '../runtime';
import * as logui from '../ui/log';
import { StreamSink } from '../ui/stream-sink';
import {
  DEFAULT_THEME,
  type PillStyle,
  type ThemeName,
  isThemeName,
  setPillStyle,
  setTheme,
  setTrueColor,
  trueColor,
  unknownThemeMessage,
} from '../ui/theme';
import { getVersion } from '../version';
import type { CliDeps, StoreOpenOptions } from './types';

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
  /** The user's arguments as typed, for the log's run record (#124). */
  readonly argv?: readonly string[];
  /** `--theme <name>`, already stripped from argv (#248). Outranks the applist's `ui.theme`. */
  readonly theme?: string;
  /**
   * `--json` is on the command line, read once from the raw argv: stdout
   * belongs to the document, so bootstrap sets the json bit at the print seam
   * and no spinner draws (ADR 0086).
   */
  readonly json?: boolean;
  /**
   * `--dry-run` is on the command line, read once from the raw argv, so the
   * store keeps a pre-1.x migration in memory and writes nothing (#708).
   */
  readonly dryRun?: boolean;
  /** Base for a relative --applist / --log; defaults to the live process cwd. */
  readonly cwd?: string;
  /** Filesystem probe for path resolution; injectable so the precedence order is testable in-process. */
  readonly exists?: (path: string) => boolean;
  /**
   * The plugins usable on this machine; defaults to the built-ins on this OS
   * and PATH. The applist's `plugins.disabled` is taken out of it here.
   */
  readonly registry?: readonly Plugin[];
  /**
   * The runner every subprocess goes through, before the --debug, streaming,
   * and --log decorators wrap it; defaults to the live execa runner. A test
   * passes a FixtureExecRunner here so nothing real is spawned.
   */
  readonly exec?: ExecRunner;
}

/** The look a run draws with: the theme and how pill ends are drawn. */
export interface UiSettings {
  readonly theme: ThemeName;
  readonly pills: PillStyle;
  /** One line per setting the applist's `ui` block got wrong and the run ignored. */
  readonly ignored: readonly string[];
}

// The `ui` block at its place in the applist, so a problem's path reads
// `ui.theme`, the way the store words it.
const UiBlock = z.object({ ui: UiSchema.optional() });

/**
 * The applist's `ui` block, read on its own so the look is settled before the
 * first line prints, even for a command that never loads the store.
 *
 * Lenient on purpose: a missing or unreadable file, or YAML that does not
 * parse, reads as no block, and a setting that fails the schema is ignored
 * while the valid ones beside it still apply. The ignored settings come back
 * as lines for a warning. The store still rejects the whole applist for every
 * command that reads it; failing here as well would stop `macup config` and
 * `macup doctor`, the commands that diagnose a broken applist.
 */
function readUiBlock(applistPath: string): {
  theme?: ThemeName;
  pills?: PillStyle;
  ignored: string[];
} {
  let doc: unknown;
  try {
    doc = parseYaml(readFileSync(applistPath, 'utf8'));
  } catch {
    return { ignored: [] };
  }
  const ui = (doc as { ui?: unknown } | null)?.ui;
  const parsed = UiBlock.safeParse({ ui });
  if (parsed.success) return { ...parsed.data.ui, ignored: [] };
  const fields = (ui ?? {}) as Record<string, unknown>;
  const theme = UiSchema.shape.theme.safeParse(fields.theme);
  const pills = UiSchema.shape.pills.safeParse(fields.pills);
  return {
    theme: theme.success ? theme.data : undefined,
    pills: pills.success ? pills.data : undefined,
    ignored: formatApplistIssueLines(parsed.error),
  };
}

/**
 * The plugin ids the applist's `plugins.disabled` lists, read on their own so
 * the command tree can be built before the store loads (ADR 0099). Lenient as
 * {@link readUiBlock} is: an unreadable file or an id that names no plugin is
 * left out, and the store rejects the applist for every command that loads it.
 */
export function readDisabledIds(applistPath: string): string[] {
  let doc: unknown;
  try {
    doc = parseYaml(readFileSync(applistPath, 'utf8'));
  } catch {
    return [];
  }
  const disabled = (doc as { plugins?: { disabled?: unknown } } | null)?.plugins?.disabled;
  if (!Array.isArray(disabled)) return [];
  const known = new Set<string>(PLUGIN_IDS);
  return disabled.filter((id): id is string => typeof id === 'string' && known.has(id));
}

// The applist's unknown top-level keys, read once per run (#732). Lenient as
// readUiBlock is: a file that is missing or cannot be read has none.
function readUnknownKeys(applistPath: string): UnknownApplistKey[] {
  try {
    return unknownKeysIn(readFileSync(applistPath, 'utf8'));
  } catch {
    return [];
  }
}

/**
 * The run's theme and pill style: `--theme` over the applist's `ui.theme`
 * over the default, and `ui.pills` over `auto`. (`MACUP_PILLS` outranks
 * `ui.pills` later, where the pill is drawn.)
 * @throws ErrUsage when `--theme` names no theme in the set.
 */
export function resolveUiSettings(themeFlag: string | undefined, applistPath: string): UiSettings {
  if (themeFlag !== undefined && !isThemeName(themeFlag)) {
    throw new ErrUsage(`--theme: ${unknownThemeMessage(themeFlag)}`);
  }
  const block = readUiBlock(applistPath);
  return {
    theme: themeFlag ?? block.theme ?? DEFAULT_THEME,
    pills: block.pills ?? 'auto',
    ignored: block.ignored,
  };
}

// The guarded sink for `--log`, else `$MACUP_LOG`; none when neither is set.
function logSinkFor(
  input: RunRecordInput,
  env: NodeJS.ProcessEnv,
  home: string,
): ((line: string) => void) | undefined {
  const logPath = input.log ?? env.MACUP_LOG;
  return logPath
    ? guardedSink(fileLogSink(expandUserPath(logPath, home, input.cwd ?? process.cwd())))
    : undefined;
}

// The applist and config paths for `--applist`, else the env vars, else the default.
function configPathsFor(
  input: RunRecordInput,
  env: NodeJS.ProcessEnv,
  home: string,
  exists: (path: string) => boolean,
): PathResolution {
  return resolveConfigPaths({
    env: env as Partial<Record<string, string>>,
    home,
    exists,
    applist: input.applist,
    cwd: input.cwd,
  });
}

/** What the run record needs: where the log goes, which applist, and the argv as typed. */
export type RunRecordInput = Pick<
  BootstrapInput,
  'env' | 'home' | 'cwd' | 'exists' | 'applist' | 'log' | 'argv'
>;

/**
 * Write the run record (#124) for a run that stopped before {@link bootstrap},
 * on a global flag with no value (#395). It goes where the log would go and
 * names the applist the run would read, as bootstrap's own record does. With
 * no `--log` and no `$MACUP_LOG` there is no log, and nothing is written.
 */
export function writeRunRecord(input: RunRecordInput): void {
  const env = input.env ?? process.env;
  const home = input.home ?? homedir();
  const logSink = logSinkFor(input, env, home);
  if (!logSink) return;
  const { applistPath } = configPathsFor(input, env, home, input.exists ?? existsSync);
  logSink(runRecordLine({ version: getVersion(), argv: input.argv ?? [], applist: applistPath }));
}

/**
 * Assemble everything the commands need: the exec runner with its decorators,
 * the plugin registry, config path resolution, and the store accessor.
 *
 * Also the natural seam for tests — construct deps here and the rest of the CLI
 * follows, with no subprocess and no real config.
 *
 * @returns the dependency bag every command receives
 * @throws ErrUsage when `--theme` names no theme in the set.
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

  const sigintController = new AbortController();
  const baseExec = input.exec ?? new ExecaExecRunner();
  // The sink the runner streams to forwards to whichever sink is current, the
  // terminal's by default, so the dashboard can take the stream while it is
  // open (`streamTo`).
  let streamTarget: UiSink = useStreaming ? new StreamSink() : NULL_SINK;
  const streamingSink: UiSink | undefined = useStreaming
    ? {
        onUserAction: (chunk, source) => streamTarget.onUserAction(chunk, source),
        onQuery: (chunk, source) => streamTarget.onQuery(chunk, source),
        onCheck: (chunk, source) => streamTarget.onCheck(chunk, source),
        flush: (kind) => streamTarget.flush?.(kind),
      }
    : undefined;

  // File logging (#16, ADR 0045). The flag wins over the env var, matching
  // --applist / $MACUP_APPLIST. Absent both, no sink is built and the runner
  // is exactly what it was before, so the default path pays nothing. Guarded
  // once and shared, so the run record and the subprocess records report one
  // unwritable log between them.
  const logSink = logSinkFor(input, env, home);

  const exec = buildExecRunner({ baseExec, debug: input.debug, streamingSink, color, logSink });

  // The json bit is module state at the print seam, set here once before any
  // command prints, like the look below (ADR 0086). Every bootstrap sets it,
  // so a run never inherits the one before it.
  logui.setJsonOutput(input.json === true);

  // The Logger writes through the theme's print seams, like every other
  // line (ADR 0033). The seam puts info on stderr under --json, so stdout
  // holds one document whatever the plugin says (ADR 0086). A plugin's info,
  // such as a `[dry-run]` line, is detail of the step that runs it, so it
  // hangs under the step as the tool's own output does.
  const log = {
    info: (m: string) => logui.print(logui.streamLine(m)),
    warn: (m: string) => console.warn(m),
    error: (m: string) => logui.printErr(m),
    debug: () => {},
  };

  // Built once, here, so every command and dashboard call site hands a plugin this
  // same object instead of re-assembling the triple by hand (#136).
  const pluginContext: PluginContext = { exec, log, signal: sigintController.signal };

  const resolvePaths = () => configPathsFor(input, env, home, exists);

  const { applistPath } = resolvePaths();

  // The one split of the plugin set by `plugins.disabled` (ADR 0099): every
  // command builds over `registry`, and a disabled plugin is never in it.
  const plugins = splitDisabled(
    input.registry ?? defaultRegistry(),
    readDisabledIds(applistPath),
    process.platform,
  );

  // The run record (#124, ADR 0045): written before anything can fail or shell
  // out, so a run that dies on a usage error or a bad applist still leaves it.
  logSink?.(runRecordLine({ version: getVersion(), argv: input.argv ?? [], applist: applistPath }));

  // The look is module state, like the colour decision, so it is set here,
  // once, before any command prints (ADR 0064). A terminal that draws 256
  // colours gets the theme's fallback (#551). This is the one place the run's
  // colour depth is decided: the Dashboard reads it back (#581).
  const ui = resolveUiSettings(input.theme, applistPath);
  setTheme(ui.theme);
  setPillStyle(ui.pills);
  setTrueColor(trueColor(env));
  for (const line of ui.ignored) console.warn(logui.warning(`applist setting ignored: ${line}`));
  // zod drops a key it does not know, so a typo such as `brw:` tracked
  // nothing in silence. It warns here, once per run, and the run goes on.
  for (const unknown of readUnknownKeys(applistPath)) {
    log.warn(logui.warning(unknownKeyMessage(unknown)));
  }

  const getStore = async (options: StoreOpenOptions = {}): Promise<ConfigStore> => {
    // The store refuses a named-but-missing applist itself (ADR 0044, ADR
    // 0058); the diagnostics read through the same store without loading.
    const store = new ConfigStore(resolvePaths(), { dryRun: input.dryRun });
    const result = await store.load();
    const notice = options.notices === 'stderr' ? logui.printErr : logui.print;
    if (result.wouldMigrate) {
      notice(logui.info('[dry-run] would migrate applist.yaml to the new layout'));
    }
    if (result.migrated) {
      const suffix = result.migrationBackupPath ? ` (backup: ${result.migrationBackupPath})` : '';
      notice(logui.info(`migrated applist.yaml to new layout${suffix}`));
    }
    return store;
  };

  // One adopted-set resolve per run, offline, with its warnings on stderr
  // whatever `--json` says (ADR 0056 rule 6). The Dashboard opens one per
  // round, and only its first prints (ADR 0093).
  const openerDeps: TrackedOpenerDeps = {
    env,
    home,
    cwd: input.cwd ?? process.cwd(),
    exec,
    applistPath: () => resolvePaths().applistPath,
    warn: (line) => console.warn(logui.warning(line)),
    fail: () => {
      process.exitCode = 1;
    },
  };
  const trackedView = createTrackedOpener(openerDeps);
  const trackedRound = createRoundOpener(openerDeps);

  // The run record is a safety net for `undo --run` (ADR 0078), so a state
  // directory macup cannot write warns and lets the update go ahead.
  const runs = new RunStore(runsDir(env, home));
  const recordRun: RecordRun = async (packages) => {
    try {
      await runs.write(packages);
    } catch (err) {
      log.warn(logui.warning(`Could not record this run for \`undo --run\`: ${errorMessage(err)}`));
    }
  };

  return {
    exec,
    log,
    // Under --json no spinner draws, so stdout holds only the document (#436).
    suppressBar: input.debug || input.json === true,
    verbose: input.verbose,
    debug: input.debug,
    color,
    themeFromFlag: input.theme !== undefined,
    registry: plugins.enabled,
    disabled: plugins.disabled,
    resolvePaths,
    getStore,
    trackedView,
    trackedRound,
    env,
    home,
    cwd: input.cwd ?? process.cwd(),
    platform: process.platform,
    signal: sigintController.signal,
    abort: () => sigintController.abort(),
    pluginContext,
    recordRun,
    ...(useStreaming
      ? {
          streamTo: (sink: UiSink) => {
            const previous = streamTarget;
            streamTarget = sink;
            return () => {
              streamTarget = previous;
            };
          },
        }
      : {}),
  };
}
