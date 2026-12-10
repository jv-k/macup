/**
 * `macup plugins`: which backends are usable on this machine, and why the rest
 * are not.
 *
 * Machine facts are injected, so availability is assertable without depending on
 * the developer's PATH.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { Plugin, PluginCapabilities } from '../plugins/types';
import { GLYPHS, paint, print } from '../ui/log';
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
      reason = `missing: ${missing.join(', ')}`;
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
}

/**
 * Render a plugins report for TTY output. Layout:
 *
 *   plugins: 6 / 7 available
 *
 *     ✔ brew       Homebrew              list, install, update, track, untrack  [formulas|casks]
 *     ✖ appstore   App Store (mas)       missing: mas
 *     • pip        pip (global)          disabled
 *     ✔ all        All (composite)       list, install, update
 */
export function formatPluginsReport(report: PluginsReport, opts: FormatOptions = {}): string {
  const color = opts.color ?? false;
  const { good, bad, muted } = paint(color);

  const idPad = Math.max(4, ...report.statuses.map((s) => s.id.length));
  const namePad = Math.max(4, ...report.statuses.map((s) => s.displayName.length));

  const lines: string[] = [];
  lines.push(
    `plugins: ${report.available} / ${report.total} available  (platform: ${report.platform})`,
  );
  lines.push('');

  for (const s of report.statuses) {
    const glyph = s.available
      ? good(GLYPHS.success)
      : s.disabled
        ? muted(GLYPHS.bullet)
        : bad(GLYPHS.error);
    const id = s.id.padEnd(idPad);
    const name = s.displayName.padEnd(namePad);

    let trailing: string;
    if (s.disabled) {
      // A person's own choice, not a fault, so it is muted rather than red.
      trailing = muted('disabled');
    } else if (!s.available) {
      trailing = bad(s.reason ?? 'unavailable');
    } else {
      const cmds: string[] = [];
      if (s.capabilities.list) cmds.push('list');
      if (s.capabilities.install) cmds.push('install');
      if (s.capabilities.update) cmds.push('update');
      if (s.capabilities.track) cmds.push('track');
      if (s.capabilities.untrack) cmds.push('untrack');
      trailing = muted(cmds.join(', '));
      if (s.subtypes && s.subtypes.length > 1) {
        trailing += muted(`  [${s.subtypes.join('|')}]`);
      }
    }

    lines.push(`  ${glyph} ${id}  ${name}  ${trailing}`);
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
  print(formatPluginsReport(report, { color: deps.color }));
}

/** `macup plugins`. */
export function buildPluginsCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('plugins'),
    run: ({ args }) => runPlugins(args, deps),
  });
}
