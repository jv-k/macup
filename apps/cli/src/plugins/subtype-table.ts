/**
 * Host-side reads of a plugin's `subtypes` table (issue #138). Everything
 * that used to re-derive brew's `formulas`/`casks` mapping by hand — the
 * command factory's `casks → cask` ternaries, the wizard's four copies of
 * the configKeyFor-or-first-key fallback, the composite's key-to-kind
 * mapper, the init scan, and the bundle package module — reads it through
 * these instead, so a new subtyped backend needs no edit here.
 *
 * @module
 */

import type { ApplistKey } from '../config/schema';
import type { PackageKind, PackageRef, Plugin, PluginManifest, SubtypeEntry } from './types';

// A subtyped plugin's manifest declares its entries in `subtypes`, and
// `subtype: undefined` resolves to the table's first entry. Which subtype a
// verb acts on when its command line names none is the verb's Subtype
// default, declared on the verb catalogue (`cli/surface.ts`) and read by
// `commands/verb-args.ts` (ADR 0092).
function entryFor(manifest: PluginManifest, subtype: string | undefined) {
  const entries = manifest.subtypes;
  if (!entries || entries.length === 0) return undefined;
  return subtype !== undefined ? entries.find((e) => e.id === subtype) : entries[0];
}

/**
 * Resolve a subtype (or `undefined`, meaning the first entry) to the
 * applist key track/untrack should mutate. Falls back to the plugin's own
 * `configKeys[0]` for a plugin with no subtypes table, so one helper covers
 * every plugin rather than branching per call site on whether `subtypes` is
 * declared.
 */
export function configKeyForSubtype(
  manifest: PluginManifest,
  subtype: string | undefined,
): ApplistKey | undefined {
  return entryFor(manifest, subtype)?.configKey ?? manifest.configKeys[0];
}

/**
 * Resolve a subtype (or `undefined`, meaning the first entry) to its
 * PackageKind. Falls back to the plugin's own id for a plugin with no
 * subtypes table. That fallback is not every such plugin's listed kind:
 * xcode lists `xcode-app` and `xcode-clt` under the id `xcode`, so a ref
 * taken from a listing keeps the listed kind (#183), and an explicit name
 * asks the plugin's `kindForName` first (#213).
 */
function kindForSubtype(manifest: PluginManifest, subtype: string | undefined): PackageKind {
  return entryFor(manifest, subtype)?.kind ?? manifest.id;
}

/**
 * Build a `PackageRef` from a name and a subtype, resolving the kind via
 * the table. Replaces the inline `casks → cask` ternaries that used to sit
 * in the command factory.
 */
export function packageRefForSubtype(
  manifest: PluginManifest,
  name: string,
  subtype: string | undefined,
): PackageRef {
  const kind = kindForSubtype(manifest, subtype);
  return subtype !== undefined ? { kind, name, subtype } : { kind, name };
}

/**
 * Resolve an applist key back to the PackageKind it holds, for callers that
 * iterate `configKeys` directly rather than a subtype id (the composite's
 * `all install` fan-out). Replaces the composite's own key-to-kind mapper.
 */
export function kindForConfigKey(manifest: PluginManifest, key: ApplistKey): PackageKind {
  const entries = manifest.subtypes;
  const entry = entries?.find((e) => e.configKey === key);
  return entry?.kind ?? manifest.id;
}

/**
 * The manifest of the plugin in `plugins` that declares an applist key, the
 * reverse of {@link configKeyForSubtype}. Undefined when no plugin in the set
 * declares it. The key is a string because a bundle file spells it as one.
 */
export function manifestForConfigKey(
  plugins: readonly Plugin[],
  key: string,
): PluginManifest | undefined {
  return plugins.find((p) => (p.manifest.configKeys as readonly string[]).includes(key))?.manifest;
}

/**
 * The subtype entry whose kind is `kind`, the reverse of the table's
 * subtype-to-kind mapping: brew's `cask` gives its `casks` entry. Undefined
 * for no kind, for a kind no entry names, and for a plugin with no subtypes.
 */
export function subtypeForKind(
  manifest: PluginManifest,
  kind: PackageKind | undefined,
): SubtypeEntry | undefined {
  if (kind === undefined) return undefined;
  return manifest.subtypes?.find((e) => e.kind === kind);
}

/**
 * The CLI shortcut flag (without its leading `--`) a subtype renders as, if
 * it declared one. Replaces the subtype-to-flag renderer that used to
 * hard-code `--cask`/`--formula`.
 */
export function flagForSubtype(manifest: PluginManifest, subtype: string): string | undefined {
  return entryFor(manifest, subtype)?.flag;
}
