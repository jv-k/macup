/**
 * The chokepoint between the backends under `plugins/` and the rest of the app.
 *
 * Holds the closed set of built-ins and filters it by supported OS and by which
 * binaries resolve on PATH. Adding a backend is one import and one line here
 * (`CLAUDE.md`).
 *
 * @module
 */

import appstorePlugin from '../../plugins/appstore';
import brewPlugin from '../../plugins/brew';
import cargoPlugin from '../../plugins/cargo';
import goPlugin from '../../plugins/go';
import npmPlugin from '../../plugins/npm';
import pipPlugin from '../../plugins/pip';
import pnpmPlugin from '../../plugins/pnpm';
import systemPlugin from '../../plugins/system';
import xcodePlugin from '../../plugins/xcode';
import type { ApplistKey } from '../config/schema';
import { isOnPath, pathTo } from '../exec/on-path';
import type { Plugin } from './types';

/** The two machine facts registry filtering depends on, injected so it is testable. */
export interface RegistryDeps {
  readonly platform: NodeJS.Platform;
  readonly onPath: (binary: string) => boolean;
}

/**
 * Filters a list of Plugin candidates down to those whose manifest
 *   - declares `platform` in `supportedOS`, AND
 *   - has every entry in `requires` resolvable on PATH.
 * Adding a new plugin is a one-line import + registration edit here; the
 * registry is the sole chokepoint between the plugin implementations
 * (/plugins/) and the rest of the app (src/).
 */
export function buildRegistry(plugins: readonly Plugin[], deps: RegistryDeps): Plugin[] {
  return plugins.filter((p) => {
    if (!p.manifest.supportedOS.includes(deps.platform)) return false;
    return p.manifest.requires.every((bin) => deps.onPath(bin));
  });
}

/** A backend the PATH filter dropped, as a read command reports it. */
export interface DroppedBackend {
  readonly pluginId: string;
  readonly displayName: string;
  /** Which binaries are missing: `` `mas` not on PATH ``. */
  readonly reason: string;
}

/**
 * The backends that the PATH filter dropped and the applist names, so `diff`
 * and `outdated` can report each one rather than omit it (#401). A backend
 * counts when it supports `deps.platform`, is not in `registry`, misses a
 * required binary on PATH, and has a config key with a `tracked` entry, the
 * applist as written. Order follows `plugins`, the built-ins by default.
 */
export function droppedByPath(
  registry: readonly Plugin[],
  deps: RegistryDeps,
  tracked: readonly { readonly key: ApplistKey }[],
  plugins: readonly Plugin[] = BUILTIN_PLUGINS,
): DroppedBackend[] {
  const kept = new Set(registry.map((p) => p.manifest.id));
  const named = new Set(tracked.map((t) => t.key));
  return plugins.flatMap(({ manifest: m }) => {
    if (kept.has(m.id) || !m.supportedOS.includes(deps.platform)) return [];
    if (!m.configKeys.some((key) => named.has(key))) return [];
    const missing = m.requires.filter((bin) => !deps.onPath(bin));
    if (missing.length === 0) return [];
    const bins = missing.map((bin) => `\`${bin}\``).join(', ');
    return [{ pluginId: m.id, displayName: m.displayName, reason: `${bins} not on PATH` }];
  });
}

// isOnPath / pathTo live in src/exec/on-path.ts (a leaf module with no plugin
// imports) so exec/run.ts can do its PATH lookup without importing the registry.
// Re-exported here for the existing consumers (doctor report, buildRegistry).
export { isOnPath, pathTo };

/**
 * Every plugin macup ships, in the order they appear in help, completions, and
 * the dashboard's tabs. Closed by design: this list plus one file under `plugins/` is the
 * entire cost of adding a package manager, and the only chokepoint between the
 * backends and the rest of the app (`CLAUDE.md`).
 *
 * Real backends only — the composite `all` is a host surface built over this
 * list, not a member of it (ADR 0033, ADR 0053, issue #140). Its own
 * declaration lives in `commands/composite.ts`.
 */
export const BUILTIN_PLUGINS: readonly Plugin[] = [
  brewPlugin,
  npmPlugin,
  pnpmPlugin,
  pipPlugin,
  goPlugin,
  cargoPlugin,
  appstorePlugin,
  xcodePlugin,
  systemPlugin,
];

/** Convenience: registry computed from BUILTIN_PLUGINS against the current process. */
export function defaultRegistry(): Plugin[] {
  return buildRegistry(BUILTIN_PLUGINS, {
    platform: process.platform,
    onPath: (b) => isOnPath(b),
  });
}
