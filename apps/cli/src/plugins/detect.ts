/**
 * The detection pass `macup init` and `bundle create --all` share: a
 * read-only scan of the registry for what is installed, grouped by the
 * applist key that would track it.
 *
 * Every plugin the host knows about already reports what it has installed
 * through `list()`, and one that can tell a chosen install from a dependency
 * reports the chosen ones through `leaves()` (#128, ADR 0051). This asks each
 * available one, preferring `leaves()` where it exists, and files the answers
 * under the applist key that plugin's track verb would have written to.
 * Nothing here invents per-backend knowledge: which backends have a
 * dependency closure, and how to ask, stays inside the plugin.
 *
 * It sits below `src/commands/` so `src/bundles/` can use it without reaching
 * up into a command module (#374).
 *
 * @module
 */

import type { ApplistKey } from '../config/schema';
import { ErrPluginUnavailable } from '../errors';
import { trackedKeys } from './operations';
import { errorMessage, probe, probeOutcomeReason } from './probe';
import type { PackageRef, Plugin, PluginContext, PluginManifest } from './types';

/** One applist key's worth of detected packages. */
export interface DetectedGroup {
  readonly pluginId: string;
  readonly displayName: string;
  readonly subtype?: string;
  readonly key: ApplistKey;
  readonly names: string[];
  /** The id the backend gave each name, for a package that installs by id: an App Store app (#730). */
  readonly ids?: Readonly<Record<string, string>>;
}

/** A backend that was asked but could not answer, with why. */
export interface SkippedBackend {
  readonly pluginId: string;
  readonly reason: string;
}

/** What a scan found, with unavailable and failed backends kept apart from the results. */
export interface DetectionPlan {
  readonly groups: DetectedGroup[];
  /**
   * Every key whose listing succeeded this run, including ones that came back
   * empty. A prune may touch these and only these (#127): an unavailable or
   * failed backend never appears here, so it can never cost the user its keys.
   */
  readonly scanned: ApplistKey[];
  /** Backend missing from this machine — the ordinary case, not a failure. */
  readonly unavailable: SkippedBackend[];
  /** Backend present but whose listing errored. Worth reporting louder. */
  readonly failed: SkippedBackend[];
  /**
   * Per scanned key, what a tracked name is compared against. Absent for a
   * key, or absent altogether, means the filed names and the names as
   * spelled.
   */
  readonly listings?: Partial<Record<ApplistKey, KeyListing>>;
}

/** What one scanned key's tracked names are compared against (#170, #178). */
export interface KeyListing {
  /**
   * Every name installed under the key, dependencies included. Recorded only
   * when the scan was asked for it and the plugin files its leaves, because a
   * tracked dependency is not a leaf but is installed (#178).
   */
  readonly installed?: readonly string[];
  /**
   * The package a name denotes, from the plugin's manifest, so a tracked
   * `user/tap/foo` matches the `foo` brew lists (#170). Absent: the name.
   */
  readonly identity?: (name: string) => string;
}

/** @see {@link detectInstalled} */
export interface DetectOptions {
  /**
   * Also record each key's full installed listing where the scan files
   * leaves. `--prune` asks for it: whether a tracked name is installed is a
   * question about the whole listing, not the leaves (#178).
   */
  readonly fullListing?: boolean;
}

/**
 * The names one subtype of a plugin would have the scaffold track: its leaves
 * when it can tell a chosen install from a dependency (#128), otherwise
 * everything it reports installed. `check()` has already passed for the
 * plugin, so a throw here is a listing fault of this subtype alone, and it is
 * classified the way the probe classifies one so the caller sees one shape.
 */
async function askNames(
  plugin: Plugin,
  ctx: PluginContext,
  subtype: string | undefined,
): Promise<Named | { reason: string }> {
  const scope = subtype ? { subtype } : {};
  if (plugin.leaves) {
    try {
      return named(await plugin.leaves(ctx, scope));
    } catch (err) {
      return { reason: errorMessage(err) };
    }
  }
  return askInstalled(plugin, ctx, subtype);
}

/** Everything one subtype reports installed, dependencies included. */
async function askInstalled(
  plugin: Plugin,
  ctx: PluginContext,
  subtype: string | undefined,
): Promise<Named | { reason: string }> {
  const outcome = await probe(plugin, ctx, subtype ? { subtype } : {}, { skipCheck: true });
  if (outcome.kind !== 'ok') return { reason: probeOutcomeReason(outcome) };
  return named(outcome.statuses.filter((s) => s.installed).map((s) => s.ref));
}

/** The names a scan files, and the id of each ref that carries one (#730). */
interface Named {
  readonly names: string[];
  readonly ids: Record<string, string>;
}

function named(refs: readonly PackageRef[]): Named {
  const ids: Record<string, string> = {};
  for (const r of refs) if (r.id !== undefined) ids[r.name] = r.id;
  return { names: refs.map((r) => r.name), ids };
}

// Sorted and de-duplicated: the same machine should scaffold the same file
// twice, and a backend listing a name twice is not the user's problem.
function sortedUnique(names: readonly string[]): string[] {
  return [...new Set(names)].sort();
}

/** Whether an applist can hold this plugin's packages: it tracks, and declares a key to track under. */
export function tracksPackages(m: PluginManifest): boolean {
  return m.capabilities.track && m.configKeys.length > 0;
}

/**
 * Read-only scan: what is installed, grouped by the applist key that would
 * hold it. One unavailable or broken backend is recorded and stepped over —
 * a machine without `mas` is the normal case, and it must not cost the user
 * the rest of the scaffold.
 */
export async function detectInstalled(
  registry: readonly Plugin[],
  ctx: PluginContext,
  opts: DetectOptions = {},
): Promise<DetectionPlan> {
  const groups: DetectedGroup[] = [];
  const scanned: ApplistKey[] = [];
  const unavailable: SkippedBackend[] = [];
  const failed: SkippedBackend[] = [];
  const listings: Partial<Record<ApplistKey, KeyListing>> = {};

  for (const plugin of registry) {
    const m = plugin.manifest;
    // Nothing about an untrackable plugin belongs in an applist: `system` and
    // `xcode` are update-only and declare no config keys. The composite `all`
    // is a host surface, not a plugin (ADR 0033, ADR 0053), so `registry`
    // never carries it — no separate exclusion needed here any more.
    if (!tracksPackages(m)) continue;

    // check() once per plugin, same as before this scan routed through the
    // promoted probe: an availability verdict (or a genuine check() failure)
    // is one fact about the plugin, not one per subtype, so it is settled
    // here rather than inside the subtype loop below — which would otherwise
    // repeat an identical failure once per subtype for a multi-subtype
    // plugin like brew.
    try {
      await plugin.check(ctx);
    } catch (err) {
      if (err instanceof ErrPluginUnavailable) {
        unavailable.push({ pluginId: m.id, reason: err.reason });
      } else {
        failed.push({ pluginId: m.id, reason: errorMessage(err) });
      }
      continue;
    }

    // One pass per subtype, so brew's formulas and casks land in their own
    // keys rather than being merged into whichever came first. Availability
    // is already settled above, so each subtype is asked with skipCheck in
    // effect, isolating a per-subtype failure without re-running check() or
    // repeating a verdict already recorded once for the whole plugin.
    const subtypeIds =
      m.subtypes && m.subtypes.length > 0 ? m.subtypes.map((s) => s.id) : [undefined];
    for (const subtype of subtypeIds) {
      // The key this subtype's tracked scope reads (#141), so the scaffold
      // files names where `list` will later look for them. One key per pass:
      // a subtype resolves to its own entry, and a plugin without subtypes
      // declares exactly one key, which is also the one `track` writes to.
      const [key] = trackedKeys(m, subtype);
      if (!key) continue;

      const asked = await askNames(plugin, ctx, subtype);
      if ('reason' in asked) {
        failed.push({ pluginId: m.id, reason: asked.reason });
        continue;
      }
      const names = sortedUnique(asked.names);
      if (names.length > 0) {
        groups.push({
          pluginId: m.id,
          displayName: m.displayName,
          ...(subtype ? { subtype } : {}),
          key,
          names,
          ...(Object.keys(asked.ids).length > 0 ? { ids: asked.ids } : {}),
        });
      }

      // A leaf scan files fewer names than are installed. When the full
      // listing was asked for and fails, the key is left uncovered: judged
      // by its leaves alone, every tracked dependency would look stale.
      let installed: string[] | undefined;
      if (opts.fullListing && plugin.leaves) {
        const all = await askInstalled(plugin, ctx, subtype);
        if ('reason' in all) {
          failed.push({ pluginId: m.id, reason: all.reason });
          continue;
        }
        installed = sortedUnique(all.names);
      }
      // Recorded whatever the count: an empty listing still covers the key.
      scanned.push(key);
      if (installed || m.packageIdentity) {
        listings[key] = {
          ...(installed ? { installed } : {}),
          ...(m.packageIdentity ? { identity: m.packageIdentity } : {}),
        };
      }
    }
  }

  return { groups, scanned, unavailable, failed, listings };
}

/** Total packages across every group, for one-line summaries. */
export function countDetected(plan: DetectionPlan): number {
  return plan.groups.reduce((n, g) => n + g.names.length, 0);
}
