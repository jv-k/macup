/**
 * `macup plugins`: which backends are usable on this machine, and why the rest
 * are not.
 *
 * Machine facts are injected, so availability is assertable without depending on
 * the developer's PATH.
 *
 * @module
 */

import { type CommandDef, defineCommand } from 'citty';
import { PLUGINS_VERBS, type PluginsVerbName, nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { PLUGIN_IDS, unknownPluginMessage } from '../config/schema';
import { ErrUsage } from '../errors';
import { INSTALL_HINTS, unquoted, withHint } from '../plugins/install-hints';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { Plugin, PluginCapabilities } from '../plugins/types';
import {
  GLYPHS,
  header,
  info,
  isJsonOutput,
  paint,
  print,
  printDocument,
  success,
  terminalColumns,
  trace,
} from '../ui/log';
import { visualWidth, wrapAnsiToWidth } from '../ui/width';
import { withComposite } from './composite';

/** One plugin's availability on this machine, with the resolved binary path when it has one. */
export interface PluginStatus {
  id: string;
  displayName: string;
  available: boolean;
  /**
   * The applist disables it (ADR 0099). A disabled plugin is not available,
   * and reads as Disabled even when its binary is off PATH.
   */
  disabled?: boolean;
  /** Short reason string when `available` is false. */
  reason?: string;
  supportedOS: readonly NodeJS.Platform[];
  requires: readonly string[];
  /** Subset of `requires` not found on PATH. */
  missing: readonly string[];
  capabilities: PluginCapabilities;
  subtypes?: readonly string[];
  category?: string;
}

/** The availability overview, plus the counts the header line quotes. */
export interface PluginsReport {
  platform: NodeJS.Platform;
  total: number;
  available: number;
  statuses: PluginStatus[];
}

/** Machine facts, injected so availability can be asserted without the real PATH. */
export interface PluginsReportDeps {
  platform: NodeJS.Platform;
  onPath: (binary: string) => boolean;
  /** The ids the applist's `plugins.disabled` lists. None when absent. */
  disabled?: readonly string[];
}

/** Which plugins are usable here and why the rest are not. */
export function buildPluginsReport(
  plugins: readonly Plugin[],
  deps: PluginsReportDeps,
): PluginsReport {
  const statuses: PluginStatus[] = plugins.map((p) => {
    const m = p.manifest;
    const osSupported = m.supportedOS.includes(deps.platform);
    const missing = m.requires.filter((bin) => !deps.onPath(bin));

    const disabled = osSupported && deps.disabled?.includes(m.id) === true;
    const available = osSupported && missing.length === 0 && !disabled;
    let reason: string | undefined;
    if (!osSupported) {
      reason = `unsupported on ${deps.platform} (needs ${m.supportedOS.join('/')})`;
    } else if (disabled) {
      reason = 'disabled';
    } else if (missing.length > 0) {
      // The surrounding line quotes nothing, so neither does the hint (#739).
      reason = `missing: ${missing.map((bin) => withHint(bin, INSTALL_HINTS[bin], unquoted)).join(', ')}`;
    }

    return {
      id: m.id,
      displayName: m.displayName,
      available,
      ...(disabled ? { disabled } : {}),
      reason,
      supportedOS: m.supportedOS,
      requires: m.requires,
      missing,
      capabilities: m.capabilities,
      subtypes: m.subtypes?.map((s) => s.id),
      category: m.category,
    };
  });

  return {
    platform: deps.platform,
    total: statuses.length,
    available: statuses.filter((s) => s.available).length,
    statuses,
  };
}

/** Rendering choices for the plugins overview. */
export interface FormatOptions {
  /** If true, wraps status glyphs and labels in ANSI. Otherwise plain ASCII. */
  color?: boolean;
  /** The terminal's columns, which a long last column wraps to. Omitted, as in a pipe, each row stays on one line. */
  wrap?: number;
}

/** The fewest cells the last column wraps into: on a narrower terminal it runs on and the terminal wraps it. */
const MIN_TRAILING_CELLS = 16;

/**
 * Render a plugins report for TTY output. Layout:
 *
 *    PLUGINS (7)   6 available
 *
 * The count of available plugins shows only when it differs from the total.
 * With `wrap`, a last column too wide for the terminal wraps under itself.
 *
 *     ✔ brew       Homebrew (formulas, casks)  list, install, update, track, untrack
 *     ✖ appstore   App Store (mas)       missing: mas (install with brew install mas)
 *     • pip        pip (global)          disabled
 *     ✔ all        All (composite)       list, install, update
 */
export function formatPluginsReport(report: PluginsReport, opts: FormatOptions = {}): string {
  const color = opts.color ?? false;
  const { good, bad, muted } = paint(color);

  const idPad = Math.max(4, ...report.statuses.map((s) => s.id.length));
  // A plugin with subtypes names them after its name, so the row holds no
  // bracketed list that would run past a narrow terminal.
  const nameOf = (s: (typeof report.statuses)[number]): string =>
    s.subtypes && s.subtypes.length > 1
      ? `${s.displayName} (${s.subtypes.join(', ')})`
      : s.displayName;
  const namePad = Math.max(4, ...report.statuses.map((s) => nameOf(s).length));

  const lines: string[] = [];
  const available =
    report.available === report.total ? '' : `  ${muted(`${report.available} available`)}`;
  lines.push(`  ${header('plugins', report.total, color)}${available}`);
  lines.push('');
  // The last column starts after the glyph, the id and the name.
  const lead = 2 + 2 + idPad + 2 + namePad + 2;
  const room = opts.wrap === undefined ? Number.POSITIVE_INFINITY : opts.wrap - lead;

  for (const s of report.statuses) {
    const glyph = s.available
      ? good(GLYPHS.success)
      : s.disabled
        ? muted(GLYPHS.bullet)
        : bad(GLYPHS.error);
    const id = s.id.padEnd(idPad);
    const name = nameOf(s).padEnd(namePad);

    let trailing: string;
    let tone: (text: string) => string = muted;
    if (s.disabled) {
      // A person's own choice, not a fault, so it is muted rather than red.
      trailing = 'disabled';
    } else if (!s.available) {
      trailing = s.reason ?? 'unavailable';
      tone = bad;
    } else {
      const cmds: string[] = [];
      if (s.capabilities.list) cmds.push('list');
      if (s.capabilities.install) cmds.push('install');
      if (s.capabilities.update) cmds.push('update');
      if (s.capabilities.track) cmds.push('track');
      if (s.capabilities.untrack) cmds.push('untrack');
      trailing = cmds.join(', ');
    }

    const [first = '', ...more] =
      room >= MIN_TRAILING_CELLS && visualWidth(trailing) > room
        ? wrapAnsiToWidth(trailing, room).map((row) => row.trimEnd())
        : [trailing];
    lines.push(
      `  ${glyph} ${id}  ${name}  ${tone(first)}`,
      ...more.map((row) => `${' '.repeat(lead)}${tone(row)}`),
    );
  }

  return lines.join('\n');
}

/**
 * `macup plugins`: one line per built-in plugin, flagging any whose binary is
 * missing. It reads `BUILTIN_PLUGINS`, not `deps.registry`: the registry is
 * already filtered to what is available, so a backend with a missing binary
 * would never reach the report that exists to name it. The composite `all`
 * is appended from its own declaration (ADR 0033, ADR 0053).
 */
export async function runPlugins(
  _args: ParsedArgs,
  deps: CliDeps,
  plugins: readonly Plugin[] = BUILTIN_PLUGINS,
): Promise<void> {
  const report = buildPluginsReport(withComposite(plugins), {
    platform: deps.platform,
    onPath: (b) => deps.exec.onPath(b),
    disabled: (deps.disabled ?? []).map((p) => p.manifest.id),
  });
  const columns = terminalColumns();
  print(formatPluginsReport(report, { color: deps.color, ...(columns ? { wrap: columns } : {}) }));
}

// ─── disable and enable ──────────────────────────────────────────────────────

/** The `--json` document of `plugins disable` and `plugins enable`. */
export interface PluginsToggleReport {
  readonly verb: PluginsVerbName;
  /** The ids this run added to `plugins.disabled`, or took out of it. */
  readonly changed: string[];
  /** The ids named that were already in the state asked for. */
  readonly unchanged: string[];
  /** `plugins.disabled` after the edit. */
  readonly disabled: string[];
  readonly dryRun: boolean;
}

const VALID_IDS = PLUGIN_IDS.join(', ');

/**
 * The plugin ids a toggle verb names, each checked before the applist is
 * read, so a refusal writes nothing. A repeated id counts once.
 * @throws ErrUsage when none is named, one names no plugin, or one is `all`.
 */
function toggleIds(verb: PluginsVerbName, args: ParsedArgs): string[] {
  const ids = ((args._ as unknown[] | undefined) ?? []).map(String);
  if (ids.length === 0) {
    throw new ErrUsage(`name the plugins to ${verb}: one or more of ${VALID_IDS}`);
  }
  for (const id of ids) {
    if (id === 'all') {
      throw new ErrUsage(
        `\`all\` is not a plugin, so it cannot be ${verb}d: name the plugins, one or more of ${VALID_IDS}`,
      );
    }
    if (!(PLUGIN_IDS as readonly string[]).includes(id)) {
      throw new ErrUsage(unknownPluginMessage(id));
    }
  }
  return [...new Set(ids)];
}

/**
 * `macup plugins disable <id>...` and `macup plugins enable <id>...`: add the
 * ids to the applist's `plugins.disabled`, or take them out, through the
 * comment-preserving writer (ADR 0099, ADR 0022). An id already in the state
 * asked for is reported and exits 0. A plugin that is Unavailable can be
 * disabled, since the ids are the schema's, not the registry's. Under
 * `--names` it prints the ids the verb can act on, for the shells.
 * @throws ErrUsage when no id is named, an id names no plugin, or one is `all`.
 * @throws ErrInvalidConfig when the applist does not load, or the edit would not.
 */
export async function runPluginsToggle(
  verb: PluginsVerbName,
  args: ParsedArgs,
  deps: CliDeps,
): Promise<void> {
  if (args.names === true) {
    const off = new Set((deps.disabled ?? []).map((p) => p.manifest.id));
    const ids = PLUGIN_IDS.filter((id) => off.has(id) === (verb === 'enable'));
    for (const id of ids) process.stdout.write(`${id}\n`);
    return;
  }
  const ids = toggleIds(verb, args);
  const dryRun = args['dry-run'] === true;
  const store = await deps.getStore();
  const { changed, unchanged } =
    verb === 'disable' ? store.disablePlugins(ids) : store.enablePlugins(ids);
  const disabled = store.disabledPlugins();
  const { applistPath } = deps.resolvePaths();

  let backupPath: string | undefined;
  if (dryRun) store.discard();
  else if (changed.length > 0) backupPath = (await store.save(verb)).backupPath;

  const state = verb === 'disable' ? 'disabled' : 'enabled';
  for (const id of unchanged) {
    print(info(`${id} is already ${state}, so nothing changed.`));
  }
  if (changed.length > 0) {
    const shown = changed.join(', ');
    print(
      dryRun
        ? info(`[dry-run] would ${verb} ${shown}`)
        : success(`${verb === 'disable' ? 'Disabled' : 'Enabled'} ${shown}`),
    );
    print(
      trace(`plugins.disabled: ${disabled.length > 0 ? `[${disabled.join(', ')}]` : '(none)'}`),
    );
    if (backupPath) print(trace(`Backup: ${backupPath}`));
  }
  if (isJsonOutput()) {
    const report: PluginsToggleReport = { verb, changed, unchanged, disabled, dryRun };
    printDocument(report);
  }
}

/**
 * `macup plugins`: the availability report bare, and the verbs that disable
 * and enable a plugin. citty runs a parent's `run` after the verb's, so the
 * report prints only when no verb was named.
 */
export function buildPluginsCommand(deps: CliDeps): CommandDef {
  return defineCommand({
    ...nounCommandDef('plugins'),
    subCommands: Object.fromEntries(
      PLUGINS_VERBS.map((verb) => [
        verb.name,
        defineCommand({
          meta: { name: verb.name, description: verb.description },
          args: verb.args,
          run: ({ args }) => runPluginsToggle(verb.name, args as ParsedArgs, deps),
        }),
      ]),
    ),
    run: async ({ args }) => {
      if ((args._ as unknown[]).length > 0) return;
      await runPlugins(args, deps);
    },
  });
}
