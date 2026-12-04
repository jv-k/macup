/**
 * `macup diff` (#256): a read-only report of the drift between the applist and
 * the machine. For each backend that tracks packages, the names installed but
 * not tracked, and the names tracked but not installed.
 *
 * The comparison is `reconcile()` in ./init-scaffold, the one bare `macup init`
 * makes, over the same scan with the full listing asked for: "installed" is
 * what init would file, and "not installed" tests against everything the
 * backend lists, as `init --prune` does. The applist is read through the
 * store's read, which never migrates or writes (ADR 0058).
 *
 * A backend that cannot answer is reported as such and is not drift by itself
 * (ADR 0036). So is one that the applist names and the PATH filter dropped
 * (#401), which never reaches the registry. The exit code is 1 when there is drift and 0 when there is none,
 * so a script can gate on it.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { DIFF_ARGS, TOP_LEVEL_COMMANDS } from '../cli/surface';
import type { CliDeps } from '../cli/types';
import type { ApplistKey } from '../config/schema';
import { ConfigStore } from '../config/store';
import { BUILTIN_PLUGINS, type DroppedBackend, droppedByPath } from '../plugins/registry';
import type { Plugin, PluginContext, PluginManifest } from '../plugins/types';
import * as log from '../ui/log';
import { type DetectionPlan, detectInstalled, reconcile, tracksPackages } from './init-scaffold';
import { withSpinner } from './spinner';

/** One drifted name, under the applist key it belongs to. */
export interface DriftEntry {
  readonly key: ApplistKey;
  readonly name: string;
}

/** Whether a backend answered: `unavailable` is a missing backend, `failed` a listing that broke. */
export type DriftStatus = 'ok' | 'unavailable' | 'failed';

/** One backend's section of the report. */
export interface BackendDrift {
  readonly pluginId: string;
  readonly displayName: string;
  readonly status: DriftStatus;
  /** Why the backend could not answer, when it could not. */
  readonly reason?: string;
  /** Installed and not tracked. Resolved by `track`. */
  readonly untracked: DriftEntry[];
  /** Tracked and not installed. Resolved by `install`, or by `untrack`. */
  readonly missing: DriftEntry[];
}

/** The whole `macup diff` result, shared by the text and JSON renderers. */
export interface DriftReport {
  /** Drifted names across every backend that answered. */
  readonly drift: number;
  /** One section per backend that tracks packages, in registry order. */
  readonly backends: BackendDrift[];
}

/** The report from one scan and the tracked names. Pure, so both renderers read one shape. */
export function driftReport(
  registry: readonly Plugin[],
  plan: DetectionPlan,
  tracked: (key: ApplistKey) => readonly string[],
): DriftReport {
  // Only keys the scan covered: a key whose listing failed reports nothing,
  // so a backend that could not answer is never drift by itself.
  const byKey = new Map(
    reconcile(plan, tracked)
      .filter((d) => plan.scanned.includes(d.key))
      .map((d) => [d.key, d]),
  );

  const backends = registry
    .filter((p) => tracksPackages(p.manifest))
    .map((p): BackendDrift => {
      const m = p.manifest;
      const drift = m.configKeys.flatMap((key) => {
        const d = byKey.get(key);
        return d ? [d] : [];
      });
      const entries = (pick: 'untracked' | 'missing') =>
        drift.flatMap((d) => d[pick].map((name) => ({ key: d.key, name })));
      const unavailable = plan.unavailable.find((s) => s.pluginId === m.id);
      const failed = plan.failed.filter((s) => s.pluginId === m.id).map((s) => s.reason);
      const status: DriftStatus = unavailable ? 'unavailable' : failed.length > 0 ? 'failed' : 'ok';
      const reason = unavailable?.reason ?? (failed.length > 0 ? failed.join('; ') : undefined);
      return {
        pluginId: m.id,
        displayName: m.displayName,
        status,
        ...(reason ? { reason } : {}),
        untracked: entries('untracked'),
        missing: entries('missing'),
      };
    });

  const drift = backends.reduce((n, b) => n + b.untracked.length + b.missing.length, 0);
  return { drift, backends };
}

// How a command reaches one key: the subtype's shortcut flag where it has one,
// `--subtype=<id>` where it does not, and nothing for a single-key plugin.
function scopeFlag(m: PluginManifest, key: ApplistKey): string {
  const subtype = m.subtypes?.find((s) => s.configKey === key);
  if (!subtype) return '';
  return subtype.flag ? ` --${subtype.flag}` : ` --subtype=${subtype.id}`;
}

// One side of a section: per key, the names and the commands that resolve them.
function sideLines(
  m: PluginManifest,
  label: string,
  entries: readonly DriftEntry[],
  verbs: readonly string[],
  dim: (s: string) => string,
): string[] {
  const lines: string[] = [];
  for (const key of m.configKeys) {
    const names = entries.filter((e) => e.key === key).map((e) => e.name);
    if (names.length === 0) continue;
    lines.push(`      ${key}  ${label}: ${names.join(', ')}`);
    for (const verb of verbs) {
      lines.push(dim(`        macup ${m.id} ${verb}${scopeFlag(m, key)} ${names.join(' ')}`));
    }
  }
  return lines;
}

/**
 * Render the report as text. Layout:
 *
 *     ! brew
 *         brew.formulas  installed, not tracked: ripgrep
 *           macup brew track --formula ripgrep
 *         brew.formulas  tracked, not installed: wget
 *           macup brew install --formula wget
 *           macup brew untrack --formula wget
 *     ✔ npm       no drift
 *     ? appstore  unavailable: `mas` was not found on PATH
 *
 *     3 packages drifted
 */
export function formatDriftReport(
  report: DriftReport,
  registry: readonly Plugin[],
  opts: { color?: boolean } = {},
): string {
  const { good: green, warning: yellow, bad: red, muted: dim } = log.paint(opts.color ?? false);
  const idPad = Math.max(4, ...report.backends.map((b) => b.pluginId.length));
  const lines: string[] = [];

  for (const b of report.backends) {
    const id = b.pluginId.padEnd(idPad);
    const m = registry.find((p) => p.manifest.id === b.pluginId)?.manifest;
    if (b.status === 'unavailable') {
      lines.push(`  ${dim(log.GLYPHS.question)} ${id}  ${dim(`unavailable: ${b.reason ?? ''}`)}`);
      continue;
    }
    if (b.status === 'failed') {
      lines.push(`  ${red(log.GLYPHS.error)} ${id}  ${red(`failed: ${b.reason ?? ''}`)}`);
    }
    if (b.untracked.length === 0 && b.missing.length === 0) {
      if (b.status === 'ok') lines.push(`  ${green(log.GLYPHS.success)} ${id}  ${dim('no drift')}`);
      continue;
    }
    if (b.status === 'ok') lines.push(`  ${yellow(log.GLYPHS.warning)} ${b.pluginId}`);
    if (!m) continue;
    lines.push(...sideLines(m, 'installed, not tracked', b.untracked, ['track'], dim));
    lines.push(...sideLines(m, 'tracked, not installed', b.missing, ['install', 'untrack'], dim));
  }

  lines.push('');
  if (report.drift === 0) {
    const partial = report.backends.some((b) => b.status !== 'ok');
    lines.push(`  ${green(partial ? 'No drift among the backends that answered.' : 'No drift.')}`);
  } else {
    const noun = report.drift === 1 ? 'package' : 'packages';
    lines.push(`  ${yellow(`${report.drift} ${noun} drifted`)}`);
  }
  return lines.join('\n');
}

/** @see {@link runDiff} */
export interface DiffInput {
  readonly registry: readonly Plugin[];
  readonly ctx: PluginContext;
  /** The tracked names under a key, from a read that never writes. */
  readonly tracked: (key: ApplistKey) => readonly string[];
  readonly json: boolean;
  readonly print: (text: string) => void;
  readonly color?: boolean;
  /** Wraps the scan, so the CLI can show a spinner over it. Defaults to running it bare. */
  readonly during?: <T>(work: () => Promise<T>) => Promise<T>;
  /** Backends the applist names that the PATH filter dropped, each reported unavailable after the registry's. */
  readonly dropped?: readonly DroppedBackend[];
}

/**
 * Scan, reconcile and print. Returns the exit code: 1 with drift, 0 without.
 * The scan asks for the full listing, so a tracked dependency is installed
 * rather than missing (#178).
 */
export async function runDiff(input: DiffInput): Promise<number> {
  const scan = () => detectInstalled(input.registry, input.ctx, { fullListing: true });
  const plan = await (input.during ? input.during(scan) : scan());
  const scanned = driftReport(input.registry, plan, input.tracked);
  const dropped = (input.dropped ?? []).map(
    (d): BackendDrift => ({ ...d, status: 'unavailable', untracked: [], missing: [] }),
  );
  const report: DriftReport = { ...scanned, backends: [...scanned.backends, ...dropped] };
  input.print(
    input.json
      ? JSON.stringify(report, null, 2)
      : formatDriftReport(report, input.registry, { color: input.color ?? false }),
  );
  return report.drift > 0 ? 1 : 0;
}

/**
 * `macup diff`: the drift between the applist and the machine, written nowhere.
 *
 * @throws Error when `diff` is missing from `TOP_LEVEL_COMMANDS`, a wiring
 * error that fails at build rather than rendering an empty description.
 */
export function buildDiffCommand(deps: CliDeps) {
  const entry = TOP_LEVEL_COMMANDS.find((c) => c.name === 'diff');
  if (!entry) throw new Error('`diff` is missing from TOP_LEVEL_COMMANDS');
  return defineCommand({
    meta: { name: entry.name, description: entry.description },
    args: DIFF_ARGS,
    async run({ args }) {
      const json = args.json === true;
      // The strict read: it refuses a broken or missing named applist, as
      // load() would, and never migrates or writes (ADR 0058).
      const applist = await new ConfigStore(deps.resolvePaths()).readStrict();
      const literal = {
        list: (key: ApplistKey) => applist.tracked.filter((t) => t.key === key).map((t) => t.name),
        // diff compares names only, so the pin and skip policy plays no part.
        selectionFor: () => ({ pinned: new Map(), skipped: new Set<string>() }),
        adoptedBundles: () => applist.bundles,
        bundleDefinitions: () => applist.bundleDefinitions,
      };
      // The adopted bundles count as tracked (#81). A read verb prints no
      // bundle warning but the damaged state file's (ADR 0063).
      const store = deps.trackedView ? await deps.trackedView(literal, 'read') : literal;
      const dropped = droppedByPath(
        BUILTIN_PLUGINS,
        deps.registry,
        { platform: deps.platform, onPath: (bin) => deps.exec.onPath(bin) },
        (key) => store.list(key).length > 0,
      );
      const code = await runDiff({
        registry: deps.registry,
        ctx: deps.pluginContext,
        tracked: (key) => store.list(key),
        json,
        print: (s) => console.log(s),
        color: deps.color,
        dropped,
        // JSON callers get a pristine stdout, so no spinner draws there.
        ...(json
          ? {}
          : {
              during: <T>(work: () => Promise<T>) => withSpinner(deps, 'Scanning backends…', work),
            }),
      });
      // The view may already have failed the run (ADR 0080), and no drift
      // must not undo that.
      process.exitCode = Math.max(code, Number(process.exitCode ?? 0));
    },
  });
}
