/**
 * `macup diff` (#256): a read-only report of the drift between the applist and
 * the machine. For each backend that tracks packages, the names installed but
 * not tracked, and the names tracked but not installed.
 *
 * The comparison is `driftOf()` in `src/plugins/drift.ts`, the one bare
 * `macup init` reads, over the same scan with the full listing asked for:
 * "installed" is what init would file, and "not installed" tests against
 * everything the backend lists, as `init --prune` does. The applist is read
 * through the store's read, which never migrates or writes (ADR 0058).
 *
 * A tracked name that is not installed takes the remedy of each claim on it
 * (ADR 0085): the applist's is `install` or `untrack`, and a bundle's is
 * `macup bundle update <ref>`. The JSON names the claims on each such entry.
 *
 * A backend that cannot answer is reported as such and is not drift by itself
 * (ADR 0036). So is one that the applist names and the PATH filter dropped
 * (#401), which never reaches the registry, and so is an adopted bundle that
 * does not resolve and has no last-known set. The exit code is 1 when there
 * is drift and 0 when there is none, so a script can gate on it.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps } from '../cli/types';
import type { ApplistKey } from '../config/schema';
import { ConfigStore, literalStore } from '../config/store';
import { type DetectionPlan, detectInstalled, tracksPackages } from '../plugins/detect';
import { type Remedies, driftOf, remediesOf } from '../plugins/drift';
import type { TrackedStore, UnresolvedBundle } from '../plugins/operations';
import { type DroppedBackend, droppedByPath } from '../plugins/registry';
import type { Plugin, PluginContext, PluginManifest } from '../plugins/types';
import * as log from '../ui/log';
import { withSpinner } from './spinner';

/** One drifted name, under the applist key it belongs to. */
export interface DriftEntry {
  readonly key: ApplistKey;
  readonly name: string;
}

/**
 * A tracked name that is not installed, with its claims: `applist` first, then
 * each adopted bundle that holds it (#433). The remedy follows the claim.
 */
export interface MissingEntry extends DriftEntry {
  readonly claims: readonly string[];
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
  /**
   * Tracked and not installed. An applist claim is resolved by `install` or
   * `untrack`, and a bundle claim by `macup bundle update <ref>` (ADR 0085).
   */
  readonly missing: MissingEntry[];
}

/** The whole `macup diff` result, shared by the text and JSON renderers. */
export interface DriftReport {
  /** Drifted names across every backend that answered. */
  readonly drift: number;
  /** One section per backend that tracks packages, in registry order. */
  readonly backends: BackendDrift[];
  /**
   * Adopted bundles that did not resolve and have no last-known set, so their
   * packages are on neither side. Reported, and not drift by themselves.
   */
  readonly unresolved: readonly UnresolvedBundle[];
}

/** The report from one scan and the tracked names. Pure, so both renderers read one shape. */
export function driftReport(
  registry: readonly Plugin[],
  plan: DetectionPlan,
  tracked: TrackedStore,
): DriftReport {
  // A key the scan did not cover has nothing on either side, so a backend
  // that could not answer is never drift by itself.
  const { perKey, unresolved } = driftOf(plan, tracked);
  const byKey = new Map(perKey.map((d) => [d.key, d]));

  const backends = registry
    .filter((p) => tracksPackages(p.manifest))
    .map((p): BackendDrift => {
      const m = p.manifest;
      const drift = m.configKeys.flatMap((key) => {
        const d = byKey.get(key);
        return d ? [d] : [];
      });
      const untracked = drift.flatMap((d) => d.untracked.map((name) => ({ key: d.key, name })));
      const missing = drift.flatMap((d) =>
        d.missing.map(({ name, claims }) => ({ key: d.key, name, claims })),
      );
      const unavailable = plan.unavailable.find((s) => s.pluginId === m.id);
      const failed = plan.failed.filter((s) => s.pluginId === m.id).map((s) => s.reason);
      const status: DriftStatus = unavailable ? 'unavailable' : failed.length > 0 ? 'failed' : 'ok';
      const reason = unavailable?.reason ?? (failed.length > 0 ? failed.join('; ') : undefined);
      return {
        pluginId: m.id,
        displayName: m.displayName,
        status,
        ...(reason ? { reason } : {}),
        untracked,
        missing,
      };
    });

  const drift = backends.reduce((n, b) => n + b.untracked.length + b.missing.length, 0);
  return { drift, backends, unresolved };
}

// How a command reaches one key: the subtype's shortcut flag where it has one,
// `--subtype=<id>` where it does not, and nothing for a single-key plugin.
function scopeFlag(m: PluginManifest, key: ApplistKey): string {
  const subtype = m.subtypes?.find((s) => s.configKey === key);
  if (!subtype) return '';
  return subtype.flag ? ` --${subtype.flag}` : ` --subtype=${subtype.id}`;
}

// One side of a section: per key, the names, then the commands that resolve
// them. `remedies` splits the names by claim. Each verb runs over the names
// it returns as packages. Each bundle it names gets one `bundle update` line
// in the whole report, under the first key it claims a name in (ADR 0085), so
// `updated` holds the bundles already given one.
function sideLines<E extends DriftEntry>(
  m: PluginManifest,
  label: string,
  entries: readonly E[],
  verbs: readonly string[],
  remedies: (under: readonly E[]) => Remedies,
  updated: Set<string>,
  dim: (s: string) => string,
): string[] {
  const lines: string[] = [];
  for (const key of m.configKeys) {
    const under = entries.filter((e) => e.key === key);
    if (under.length === 0) continue;
    lines.push(`      ${key}  ${label}: ${under.map((e) => e.name).join(', ')}`);
    const { packages, bundles } = remedies(under);
    if (packages.length > 0) {
      for (const verb of verbs) {
        lines.push(dim(`        macup ${m.id} ${verb}${scopeFlag(m, key)} ${packages.join(' ')}`));
      }
    }
    for (const ref of bundles) {
      if (updated.has(ref)) continue;
      updated.add(ref);
      lines.push(dim(`        macup bundle update ${ref}`));
    }
  }
  return lines;
}

// An untracked name has no claim, so each is tracked by its own package verb.
const trackEach = (under: readonly DriftEntry[]): Remedies => ({
  packages: under.map((e) => e.name),
  bundles: [],
});

// The closing line with no drift, which never claims the whole machine is in
// step while a backend or a bundle could not take part.
function noDriftLine(report: DriftReport): string {
  const among = [
    ...(report.backends.some((b) => b.status !== 'ok') ? ['the backends that answered'] : []),
    ...(report.unresolved.length > 0 ? ['the bundles that resolved'] : []),
  ];
  return among.length > 0 ? `No drift among ${among.join(' and ')}.` : 'No drift.';
}

/**
 * Render the report as text. Layout:
 *
 *     ! brew
 *         brew.formulas  installed, not tracked: ripgrep
 *           macup brew track --formula ripgrep
 *         brew.formulas  tracked, not installed: wget, jq
 *           macup brew install --formula wget
 *           macup brew untrack --formula wget
 *           macup bundle update dev
 *     ✔ npm       no drift
 *     ? appstore  unavailable: `mas` was not found on PATH
 *     ? bundle "work"  unresolved: not cached, and only the bundle verbs fetch. …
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
  const updated = new Set<string>();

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
    const verbs = ['install', 'untrack'];
    lines.push(
      ...sideLines(m, 'installed, not tracked', b.untracked, ['track'], trackEach, updated, dim),
      ...sideLines(m, 'tracked, not installed', b.missing, verbs, remediesOf, updated, dim),
    );
  }
  // Like an unavailable backend: reported once, and not drift by itself.
  for (const u of report.unresolved) {
    lines.push(
      `  ${dim(log.GLYPHS.question)} bundle "${u.ref}"  ${dim(`unresolved: ${u.reason}`)}`,
    );
  }

  lines.push('');
  if (report.drift === 0) {
    lines.push(`  ${green(noDriftLine(report))}`);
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
  /** The tracked set, from a read that never writes, with the claims on each name where it names them. */
  readonly tracked: TrackedStore;
  readonly json: boolean;
  readonly print: (text: string) => void;
  readonly color?: boolean;
  /** Wraps the scan, so the CLI can show a spinner over it. Defaults to running it bare. */
  readonly during?: <T>(work: () => Promise<T>) => Promise<T>;
  /** Backends the applist names that the PATH filter dropped, each reported unavailable after the registry's. */
  readonly dropped?: readonly DroppedBackend[];
}

/**
 * Scan, compare and print. Returns the exit code: 1 with drift, 0 without.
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

/** `macup diff`: the drift between the applist and the machine, written nowhere. */
export function buildDiffCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('diff'),
    async run({ args }) {
      const json = args.json === true;
      // The strict read: it refuses a broken or missing named applist, as
      // load() would, and never migrates or writes (ADR 0058).
      const applist = await new ConfigStore(deps.resolvePaths()).readStrict();
      const literal = {
        ...literalStore(applist),
        // diff compares names only, so the pin and skip policy plays no part.
        selectionFor: () => ({ pinned: new Map(), skipped: new Set<string>() }),
        adoptedBundles: () => applist.bundles,
        bundleDefinitions: () => applist.bundleDefinitions,
      };
      // The adopted bundles count as tracked (#81). A read verb prints no
      // bundle warning but the damaged state file's (ADR 0063).
      const store = deps.trackedView ? await deps.trackedView(literal, 'read') : literal;
      const dropped = droppedByPath(
        deps.registry,
        { platform: deps.platform, onPath: (bin) => deps.exec.onPath(bin) },
        applist.tracked,
      );
      const code = await runDiff({
        registry: deps.registry,
        ctx: deps.pluginContext,
        tracked: store,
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
