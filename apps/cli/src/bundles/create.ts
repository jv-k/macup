/**
 * `bundle create`'s capture: the rows a new bundle file can hold, read from
 * the applist and, under `--all`, from `init`'s detection pass (ADR 0061).
 *
 * A bundle the applist adopts by name becomes one `extends` row. A bundle
 * adopted by spec or URL is flattened, and its packages carry `from <spec>`.
 * Pins come along at their effective value, applist first, and only for a
 * captured package. Skips never come. App Store names become `id: name` through
 * the plugin's `list()`, and a name with no id is left out and reported.
 *
 * The capture reads the applist and never writes it. It returns data, and the
 * command filters, prints and writes (ADR 0054).
 *
 * @module
 */

import {
  type DetectionPlan,
  type SkippedBackend,
  detectInstalled,
} from '../commands/init-scaffold';
import type { ApplistRead } from '../config/store';
import { ErrInvalidConfig, ErrUsage } from '../errors';
import { probe, probeOutcomeReason } from '../plugins/probe';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { Plugin, PluginContext } from '../plugins/types';
import { type DocumentPin, bundleDocument } from './document';
import {
  BUNDLE_FILE_EXT,
  type ResolvedBundle,
  classifyReference,
  identityRuleFor,
} from './resolve';
import { BARE_IDENTITY, LABELED_TARGETS } from './schema';

/** A package row: one name under one target key. */
export interface PackageRow {
  readonly kind: 'package';
  /** The target key: `brew.formulas`, `npm`, `appstore`. */
  readonly key: string;
  /** The package name, or an App Store app's label. */
  readonly name: string;
  /** The App Store id. */
  readonly id?: string;
  /** The spec or URL a flattened package came from (ADR 0057's `from <spec>`). */
  readonly from?: string;
  /** True for a row `--all` found that the applist does not track. */
  readonly untracked?: boolean;
}

/** A bundle the applist adopts by name, which the new file extends. One row, however many packages. */
export interface ExtendsRow {
  readonly kind: 'extends';
  /** The bundle name, as `extends:` will spell it. */
  readonly name: string;
  /** How many packages it resolves to, for the row's label. */
  readonly count: number;
}

/** One row of the capture. */
export type CaptureRow = PackageRow | ExtendsRow;

/** An adopted bundle the capture could not resolve offline, and why. */
export interface UnresolvedBundle {
  readonly ref: string;
  readonly reason: string;
}

/** What the capture found, before the filter. */
export interface CreatePlan {
  /** The rows, extends rows first, then packages in target order. */
  readonly rows: readonly CaptureRow[];
  /** Every pin that may come along. {@link createDocument} keeps those of the rows it writes. */
  readonly pins: readonly DocumentPin[];
  /** App Store names with no id on this machine, left out. */
  readonly omitted: readonly string[];
  /** Backends that could not answer: `appstore` without `mas`, and under `--all` any the scan skipped. */
  readonly unavailable: readonly SkippedBackend[];
  /** Adopted bundles that did not resolve, left out. */
  readonly unresolved: readonly UnresolvedBundle[];
}

/** What {@link planBundleCreate} reads. */
export interface CreateInput {
  /** Widen the pool with `init`'s detection pass. */
  readonly all: boolean;
  /** The applist, as a read that never writes. */
  readonly applist: Pick<ApplistRead, 'tracked' | 'pins' | 'bundles'>;
  /**
   * Resolve an adopted reference offline.
   * @throws ErrInvalidConfig when it does not resolve.
   */
  readonly resolve: (ref: string) => Promise<ResolvedBundle>;
  /** The plugins available on this machine. */
  readonly plugins: readonly Plugin[];
  readonly ctx: PluginContext;
}

/**
 * Refuse a name that is not a bare identity, with a hint for the three usual
 * mistakes: a path, a `.yaml` suffix, a slash (ADR 0061).
 * @throws ErrUsage when the name does not match {@link BARE_IDENTITY}.
 */
export function checkBundleName(name: string): void {
  if (BARE_IDENTITY.test(name)) return;
  const hint = name.includes('/')
    ? 'create writes the bundles directory, so a name has no slash; to put a bundle elsewhere, use cp or `macup bundle export`'
    : BUNDLE_FILE_EXT.test(name)
      ? `create adds the .yaml itself: try \`macup bundle create ${name.replace(BUNDLE_FILE_EXT, '')}\``
      : 'a name is lowercase letters, digits, - and _, and starts with a letter or digit';
  throw new ErrUsage(`"${name}" is not a bundle name: ${hint}`);
}

const identity = identityRuleFor(BUILTIN_PLUGINS);

// The plugin whose applist keys hold `key`, from the built-ins, since the keys
// are the same on every machine.
function pluginForKey(key: string): string | undefined {
  return BUILTIN_PLUGINS.find((p) => (p.manifest.configKeys as readonly string[]).includes(key))
    ?.manifest.id;
}

const slotOf = (row: Pick<PackageRow, 'key' | 'name'>): string =>
  `${row.key}\0${identity(pluginForKey(row.key) ?? row.key, row.name)}`;

const isLabeled = (key: string): boolean => (LABELED_TARGETS as readonly string[]).includes(key);

// The App Store ids behind the names, from one `list()`. Unavailable when the
// plugin is not on this machine or its probe fails.
async function appStoreIds(
  plugins: readonly Plugin[],
  ctx: PluginContext,
): Promise<{ ids: Map<string, string> } | { unavailable: SkippedBackend }> {
  const plugin = plugins.find((p) => p.manifest.id === 'appstore');
  if (plugin === undefined) {
    return { unavailable: { pluginId: 'appstore', reason: '`mas` was not found on PATH' } };
  }
  const outcome = await probe(plugin, ctx, {});
  if (outcome.kind !== 'ok') {
    return { unavailable: { pluginId: 'appstore', reason: probeOutcomeReason(outcome) } };
  }
  const ids = new Map<string, string>();
  for (const s of outcome.statuses) {
    if (s.ref.id !== undefined) ids.set(identity('appstore', s.ref.name), s.ref.id);
  }
  return { ids };
}

/**
 * Capture what a new bundle can hold. Offline unless `all` is set or the
 * capture holds an App Store name, when it asks the plugins. An adopted bundle
 * that does not resolve is left out and reported in `unresolved`.
 * @throws Error when resolving an adopted bundle fails other than as an ErrInvalidConfig, which is a bug.
 */
export async function planBundleCreate(input: CreateInput): Promise<CreatePlan> {
  const extendsRows: ExtendsRow[] = [];
  const packages = new Map<string, PackageRow>();
  const pins: DocumentPin[] = input.applist.pins.map((p) => ({
    target: p.pluginId,
    ...(p.subtype === undefined ? {} : { subtype: p.subtype }),
    name: p.name,
    version: p.maxVersion,
  }));
  const unresolved: UnresolvedBundle[] = [];
  const unavailable: SkippedBackend[] = [];
  const add = (row: PackageRow) => {
    if (!packages.has(slotOf(row))) packages.set(slotOf(row), row);
  };

  for (const t of input.applist.tracked) add({ kind: 'package', key: t.key, name: t.name });

  for (const ref of input.applist.bundles) {
    let resolved: ResolvedBundle;
    try {
      resolved = await input.resolve(ref);
    } catch (err) {
      if (!(err instanceof ErrInvalidConfig)) throw err;
      unresolved.push({ ref, reason: err.message });
      continue;
    }
    // A name that reached an inline body or a file is a legal extends parent.
    // A spec, a URL, or a name only the cache answers is not (ADR 0041), so
    // its packages are flattened in.
    const local = resolved.source.kind === 'inline' || resolved.source.kind === 'file';
    if (classifyReference(ref) === 'name' && local) {
      extendsRows.push({ kind: 'extends', name: ref, count: resolved.flat.packages.length });
      continue;
    }
    for (const p of resolved.flat.packages) {
      add({ kind: 'package', key: p.key, name: p.name, ...(p.id ? { id: p.id } : {}), from: ref });
    }
    // The applist's pin wins, then the bundle's (ADR 0061).
    const pinned = new Set(pins.map(pinSlot));
    pins.push(...resolved.flat.pins.filter((p) => !pinned.has(pinSlot(p))));
  }

  if (input.all) {
    const plan: DetectionPlan = await detectInstalled(input.plugins, input.ctx);
    unavailable.push(...plan.unavailable, ...plan.failed);
    for (const g of plan.groups) {
      for (const name of g.names) add({ kind: 'package', key: g.key, name, untracked: true });
    }
  }

  const omitted: string[] = [];
  const needIds = [...packages.values()].filter((r) => isLabeled(r.key) && r.id === undefined);
  if (needIds.length > 0) {
    const found = await appStoreIds(input.plugins, input.ctx);
    if ('unavailable' in found && !unavailable.some((u) => u.pluginId === 'appstore')) {
      unavailable.push(found.unavailable);
    }
    for (const row of needIds) {
      const id = 'ids' in found ? found.ids.get(identity('appstore', row.name)) : undefined;
      if (id === undefined) {
        packages.delete(slotOf(row));
        if ('ids' in found) omitted.push(row.name);
      } else packages.set(slotOf(row), { ...row, id });
    }
  }

  const keyOrder = (row: PackageRow) => {
    const i = BUILTIN_PLUGINS.flatMap((p) => p.manifest.configKeys as readonly string[]).indexOf(
      row.key,
    );
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const packageRows = [...packages.values()].sort((a, b) => keyOrder(a) - keyOrder(b));
  return { rows: [...extendsRows, ...packageRows], pins, omitted, unavailable, unresolved };
}

function pinSlot(pin: DocumentPin): string {
  return `${pin.target}\0${pin.subtype ?? ''}\0${identity(pin.target, pin.name)}`;
}

// Whether a pin governs a captured row: same plugin, same package, and the
// same subtype when the pin names one.
function pinMatches(pin: DocumentPin, row: PackageRow): boolean {
  if (pluginForKey(row.key) !== pin.target) return false;
  if (pin.subtype !== undefined && row.key !== `${pin.target}.${pin.subtype}`) return false;
  return identity(pin.target, pin.name) === identity(pin.target, row.name);
}

/** The pins that come along with `rows`: each pin that governs one of them. */
export function capturedPins(
  pins: readonly DocumentPin[],
  rows: readonly CaptureRow[],
): DocumentPin[] {
  const kept = rows.filter((r): r is PackageRow => r.kind === 'package');
  return pins.filter((pin) => kept.some((row) => pinMatches(pin, row)));
}

/**
 * The new bundle file's document for the rows the filter kept: `version: 1`,
 * the description, `extends` for the name-adopted rows, the packages, and
 * their pins (ADR 0061).
 */
export function createDocument(
  plan: Pick<CreatePlan, 'pins'>,
  rows: readonly CaptureRow[],
  description: string | undefined,
): Record<string, unknown> {
  const packages = rows.filter((r): r is PackageRow => r.kind === 'package');
  return bundleDocument({
    ...(description === undefined ? {} : { description }),
    extends: rows.filter((r) => r.kind === 'extends').map((r) => r.name),
    packages,
    pins: capturedPins(plan.pins, rows),
  });
}
