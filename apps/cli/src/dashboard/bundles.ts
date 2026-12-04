/**
 * The BUNDLES tab as data (#350, the verdict on #29): one row for each
 * bundle a bare name reaches, and for each adopted reference the catalog
 * does not hold, then a bundle's packages when Enter opens it.
 *
 * {@link loadBundles} reads, offline and once per round: the catalog
 * (`bundles/catalog.ts`), the adopted set and its moved and surplus packages
 * from `state.yaml` (`bundles/adopted.ts`), and the resolution of every other
 * definition through the one resolver, with the cache rung only (ADR 0082
 * decision 5). It writes no file and starts no subprocess.
 *
 * {@link bundleRows} then judges each bundle against the backends' checks
 * the dashboard already runs, so the n/m installed count fills in as each
 * backend answers. A package matches its backend's listing through the
 * plugin's `packageIdentity` rule (ADR 0074). {@link supplierOrder} is the
 * order `f` steps through: every package, each parent in resolve order, then
 * the bundle itself (ADR 0046).
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import {
  type AdoptedBundle,
  type PinRecord,
  keyForRecord,
  manifestForKey,
  resolveAdopted,
  subtypeForRecord,
} from '../bundles/adopted';
import { type CatalogEntry, listBundles } from '../bundles/catalog';
import { createRemoteSource } from '../bundles/remote';
import {
  type BundleSource,
  type FlatBundle,
  type ResolveContext,
  type ResolvedBundle,
  classifyReference,
  identityRuleFor,
  resolveBundle,
} from '../bundles/resolve';
import type { IdentityRule, PackageRecord } from '../bundles/state';
import type { AdoptingStore } from '../bundles/tracked-store';
import { bundleCacheDir, bundlesDir } from '../config/paths';
import type { ApplistKey } from '../config/schema';
import { ErrInvalidConfig } from '../errors';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import { kindForConfigKey } from '../plugins/subtype-table';
import type { ExecRunner, PackageKind, Plugin } from '../plugins/types';
import { GLYPHS, type Role } from '../ui/theme';
import { type BackendCheck, CHECKING } from './checks';
import { type Row, judgedRow, rowKey } from './rows';
import { type ScrollKey, scrollKey } from './scroll';
import type { VerbRequest } from './session';
import { isReturn } from './widgets';

/** Where a definition lives, as the source column says it. */
export type BundleSourceLabel = 'inline' | 'file' | 'path' | 'remote';

/** One package a bundle resolves to, before any backend answers. */
export interface BundlePackage {
  /** The plugin id of its bundle target. */
  readonly backend: string;
  /** Its PackageKind, to match it against the backend's listing. */
  readonly kind: PackageKind;
  /** The subtype whose key lists it, for a target with subtypes. */
  readonly subtype?: string;
  /** The package name, or the label of an App Store id. */
  readonly name: string;
  /** The App Store id. */
  readonly id?: string;
  /** The version ceiling the bundle's chain pins it at, nearest first. */
  readonly pin?: string;
  /** The first bundle in resolve order that listed it (ADR 0057). */
  readonly from: string;
}

/** One bundle the tab lists, as {@link loadBundles} read it. */
export interface BundleEntry {
  /** Unique across the tab. */
  readonly key: string;
  readonly name: string;
  /**
   * The reference a bundle verb takes to reach this definition: the spelling
   * under `bundles:` for an adopted one, else the bare name, or a shadowed
   * one's file or origin (ADR 0062).
   */
  readonly ref: string;
  /** Absent for a dangling bare name that nothing on this machine places. */
  readonly source?: BundleSourceLabel;
  /** The definition's path, or its origin and cache file, `~` for the home directory. */
  readonly where: string;
  readonly description?: string;
  /** Its `extends` entries as written. */
  readonly extends: readonly string[];
  /** Every bundle its `extends` chain reaches, in resolve order, each once. */
  readonly parents: readonly string[];
  /** Whether `bundles:` adopts this definition. */
  readonly adopted: boolean;
  /**
   * Where the definition that wins its name lives. Present only when this one
   * is shadowed. An adopted one still reads by its adopted state (#400).
   */
  readonly shadowedBy?: string;
  /** What it resolves to, or, when it does not resolve, its last-known set. */
  readonly packages: readonly BundlePackage[];
  /** The package names it gained and lost since its last-known set. Present only when it moved. */
  readonly moved?: { readonly added: readonly string[]; readonly dropped: readonly string[] };
  /** Dropped packages macup installed and nothing else claims (ADR 0063). */
  readonly surplus: readonly string[];
  /** Why it does not resolve. */
  readonly problem?: string;
}

/** What {@link loadBundles} reads. */
export interface BundleLoadInput {
  /** The literal applist: its lists, `bundles:` and `bundle-definitions:`. */
  readonly store: Pick<AdoptingStore, 'list' | 'adoptedBundles' | 'bundleDefinitions'>;
  /** The applist this run reads. */
  readonly applistPath: string;
  /** For the bundles, cache and state directories. */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  /** For a relative path reference. */
  readonly cwd: string;
  /** The runner a fetch would go through. The read is offline, so nothing reaches it. */
  readonly exec: ExecRunner;
  /** The plugins whose keys and identity rules apply. The built-ins when absent. */
  readonly plugins?: readonly Plugin[];
}

const homeRelative = (path: string, home: string): string =>
  path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;

function sourceLabel(source: BundleSource): BundleSourceLabel {
  return source.kind === 'cache' ? 'remote' : source.kind;
}

function whereOf(source: BundleSource, home: string): string {
  switch (source.kind) {
    case 'inline':
      return `inline in ${homeRelative(source.applistPath, home)}`;
    case 'cache':
      return `${source.origin}, cached at ${homeRelative(source.path, home)}`;
    default:
      return homeRelative(source.path, home);
  }
}

/** A pin as {@link pinOf} reads it: a flat pin has no subtype. */
interface PinSlot {
  readonly target: string;
  readonly subtype?: string;
  readonly name: string;
  readonly version: string;
}

// The pin `pinFor` in `bundles/install.ts` enforces, so the tab shows that one:
// a pin matches by Package identity, a flat pin covers every subtype, and a
// pin on the package's own subtype beats a flat one (ADR 0035).
function pinOf(
  pins: readonly PinSlot[],
  target: string,
  subtype: string | undefined,
  name: string,
  identity: IdentityRule,
): string | undefined {
  const same = identity(target, name);
  const matches = pins.filter(
    (p) =>
      p.target === target &&
      (p.subtype === undefined || p.subtype === subtype) &&
      identity(target, p.name) === same,
  );
  return (matches.find((p) => p.subtype !== undefined) ?? matches[0])?.version;
}

// A last-known set's pins as slots. A pin with no kind is flat, as
// `flatRecords` writes it. A kind no subtype of its target names covers nothing.
function pinSlots(pins: readonly PinRecord[], plugins: readonly Plugin[]): PinSlot[] {
  return pins.flatMap((pin): PinSlot[] => {
    if (pin.kind === undefined) return [pin];
    const subtype = subtypeForRecord(plugins, pin);
    return subtype === undefined ? [] : [{ ...pin, subtype }];
  });
}

function flatPackages(
  flat: FlatBundle,
  plugins: readonly Plugin[],
  identity: IdentityRule,
): BundlePackage[] {
  return flat.packages.flatMap((pkg): BundlePackage[] => {
    const manifest = manifestForKey(plugins, pkg.key);
    if (manifest === undefined) return [];
    const subtype = manifest.subtypes?.find((s) => s.configKey === pkg.key)?.id;
    const pin = pinOf(flat.pins, manifest.id, subtype, pkg.name, identity);
    return [
      {
        backend: manifest.id,
        kind: kindForConfigKey(manifest, pkg.key as ApplistKey),
        ...(subtype === undefined ? {} : { subtype }),
        name: pkg.name,
        ...(pkg.id === undefined ? {} : { id: pkg.id }),
        ...(pin === undefined ? {} : { pin }),
        from: pkg.from,
      },
    ];
  });
}

// A dangling bundle's last-known set, which stands in for it (ADR 0080),
// each package supplied by `from`, the name the row goes by.
function recordPackages(
  bundle: AdoptedBundle,
  from: string,
  plugins: readonly Plugin[],
  identity: IdentityRule,
): BundlePackage[] {
  return bundle.packages.flatMap((record): BundlePackage[] => {
    const key = keyForRecord(plugins, record);
    const manifest = key === undefined ? undefined : manifestForKey(plugins, key);
    if (key === undefined || manifest === undefined) return [];
    const subtype = subtypeForRecord(plugins, record);
    const pin = pinOf(pinSlots(bundle.pins, plugins), manifest.id, subtype, record.name, identity);
    return [
      {
        backend: manifest.id,
        kind: kindForConfigKey(manifest, key as ApplistKey),
        ...(subtype === undefined ? {} : { subtype }),
        name: record.name,
        ...(pin === undefined ? {} : { pin }),
        from,
      },
    ];
  });
}

/** What a bundle resolves to, else its last-known set, else nothing. */
function packagesOf(
  resolved: ResolvedBundle | undefined,
  adopted: AdoptedBundle | undefined,
  name: string,
  plugins: readonly Plugin[],
  identity: IdentityRule,
): BundlePackage[] {
  if (resolved !== undefined) return flatPackages(resolved.flat, plugins, identity);
  return adopted === undefined ? [] : recordPackages(adopted, name, plugins, identity);
}

// Where a reference the catalog does not hold was defined: its last-known
// source, else what its spelling says. A bare name with neither says nothing.
function danglingSource(bundle: AdoptedBundle): BundleSourceLabel | undefined {
  const kind = bundle.lastKnown?.source.kind;
  if (kind !== undefined) return kind === 'cache' ? 'remote' : kind;
  const spelled = classifyReference(bundle.ref);
  if (spelled === 'name') return undefined;
  return spelled === 'path' ? 'path' : 'remote';
}

const names = (records: readonly PackageRecord[]): string[] => records.map((r) => r.name);

/** What the adopted set says about one bundle: whether it moved, and its surplus. */
function drift(bundle: AdoptedBundle | undefined): Pick<BundleEntry, 'moved' | 'surplus'> {
  const moved = bundle?.moved;
  return {
    ...(moved === undefined
      ? {}
      : { moved: { added: names(moved.added), dropped: names(moved.dropped) } }),
    surplus: names(bundle?.surplus ?? []),
  };
}

/** The parents a resolve visited, in resolve order, each once. */
function parentsOf(resolved: ResolvedBundle | undefined): string[] {
  if (resolved === undefined) return [];
  return [...new Set(resolved.chain.slice(0, -1))].filter((n) => n !== resolved.name);
}

// The reference that reaches this definition: the bare name for the one that
// wins it, and for a shadowed one its file or its origin (ADR 0062).
function referenceOf(entry: CatalogEntry): string {
  if (!entry.shadowed) return entry.name;
  return entry.source.kind === 'cache'
    ? entry.source.origin
    : entry.source.kind === 'inline'
      ? entry.name
      : entry.source.path;
}

async function resolveQuietly(
  ref: string,
  ctx: ResolveContext,
): Promise<{ resolved?: ResolvedBundle; problem?: string }> {
  try {
    return { resolved: await resolveBundle(ref, ctx) };
  } catch (err) {
    // Every resolve failure is a config error (ADR 0038), and the row says it.
    if (err instanceof ErrInvalidConfig) return { problem: err.message };
    throw err;
  }
}

/**
 * Every bundle the tab lists: each definition a bare name reaches, in the
 * catalog's order, then each adopted reference the catalog does not hold,
 * such as a dangling one, in `bundles:` order.
 * @throws whatever reading the bundles directory, the cache or `state.yaml`
 * throws other than a missing or damaged file.
 */
export async function loadBundles(input: BundleLoadInput): Promise<BundleEntry[]> {
  const plugins = input.plugins ?? BUILTIN_PLUGINS;
  const identity = identityRuleFor(plugins);
  const { env, home } = input;
  const refs = input.store.adoptedBundles();
  const definitions = input.store.bundleDefinitions();
  const cacheDir = bundleCacheDir(env, home);
  const ctx: ResolveContext = {
    definitions,
    applistPath: input.applistPath,
    bundlesDir: bundlesDir(env, home),
    home,
    cwd: input.cwd,
    // Offline: the cache rung only, so no curl call can start (ADR 0082 decision 5).
    remote: createRemoteSource({ exec: input.exec, cacheDir, offline: true }),
  };
  const catalog = await listBundles({
    definitions,
    applistPath: input.applistPath,
    adopted: refs,
    bundlesDir: ctx.bundlesDir,
    cacheDir,
  });
  const set = await resolveAdopted({
    refs,
    literal: input.store,
    definitions,
    applistPath: input.applistPath,
    env,
    home,
    cwd: input.cwd,
    exec: input.exec,
    plugins,
  });

  const shown = new Set<AdoptedBundle>();
  const entries: BundleEntry[] = [];
  for (const [i, entry] of catalog.entries()) {
    const { source } = entry;
    const adopted = entry.adopted
      ? set.bundles.find(
          (b) => b.ref === entry.name || (source.kind === 'cache' && b.ref === source.origin),
        )
      : undefined;
    if (adopted !== undefined) shown.add(adopted);
    const { resolved, problem } =
      entry.problem !== undefined
        ? { resolved: undefined, problem: entry.problem }
        : adopted !== undefined
          ? { resolved: adopted.resolved, problem: adopted.dangling }
          : await resolveQuietly(referenceOf(entry), ctx);
    const winner = entry.shadowed
      ? catalog.slice(0, i).find((w) => w.name === entry.name && !w.shadowed)
      : undefined;
    entries.push({
      key: `${entry.name}\0${i}`,
      name: entry.name,
      // A shadowed row is reached by its file or origin, never by the bare
      // name its winner answers to, even when that name is adopted too.
      ref: entry.shadowed ? referenceOf(entry) : (adopted?.ref ?? entry.name),
      source: sourceLabel(source),
      where: whereOf(source, home),
      ...(entry.description === undefined ? {} : { description: entry.description }),
      extends: entry.extends ?? [],
      parents: parentsOf(resolved),
      adopted: entry.adopted,
      ...(winner === undefined ? {} : { shadowedBy: whereOf(winner.source, home) }),
      packages: packagesOf(resolved, adopted, entry.name, plugins, identity),
      ...drift(adopted),
      ...(problem === undefined ? {} : { problem }),
    });
  }
  for (const bundle of set.bundles) {
    if (shown.has(bundle)) continue;
    const { resolved } = bundle;
    const name = resolved?.name ?? bundle.ref;
    const source = resolved === undefined ? danglingSource(bundle) : sourceLabel(resolved.source);
    entries.push({
      key: `adopted\0${bundle.ref}`,
      name,
      ref: bundle.ref,
      ...(source === undefined ? {} : { source }),
      where: resolved === undefined ? bundle.ref : whereOf(resolved.source, home),
      ...(resolved?.body.description === undefined
        ? {}
        : { description: resolved.body.description }),
      extends: resolved?.body.extends ?? [],
      parents: parentsOf(resolved),
      adopted: true,
      packages: packagesOf(resolved, bundle, name, plugins, identity),
      ...drift(bundle),
      ...(bundle.dangling === undefined ? {} : { problem: bundle.dangling }),
    });
  }
  return entries;
}

/** One row of a bundle's package table: a package row, and the bundle that supplied it. */
export interface BundlePackageRow extends Row {
  /** The first bundle in resolve order that listed it. */
  readonly from: string;
}

/** What the state column says about one bundle. */
export type BundleState =
  | 'realized'
  | 'partial'
  | 'not-adopted'
  | 'moved'
  | 'shadowed'
  | 'checking'
  | 'unresolved';

/** One row of the bundle table. */
export interface BundleRow {
  readonly entry: BundleEntry;
  /** Its packages, each judged by its backend's check. */
  readonly packages: readonly BundlePackageRow[];
  /** How many of {@link packages} are installed. */
  readonly installed: number;
  /** How many of {@link packages} are outdated. */
  readonly outdated: number;
  readonly state: BundleState;
}

/** The row states of a package that is on the machine. */
const INSTALLED: ReadonlySet<Row['state']> = new Set(['current', 'outdated', 'uncheckable']);

/** The package table of one bundle, each package judged by its backend's check. */
export function packageRows(
  entry: BundleEntry,
  plugins: readonly Plugin[],
  checks: ReadonlyMap<string, BackendCheck>,
): BundlePackageRow[] {
  const identity = identityRuleFor(plugins);
  return entry.packages.map((pkg): BundlePackageRow => {
    const base = {
      key: rowKey(pkg.backend, pkg.kind, pkg.name),
      backend: pkg.backend,
      name: pkg.name,
      tracked: entry.adopted,
      ...(pkg.subtype === undefined ? {} : { subtype: pkg.subtype }),
      ...(pkg.pin === undefined ? {} : { pin: pkg.pin }),
    };
    if (!plugins.some((p) => p.manifest.id === pkg.backend)) {
      return {
        ...base,
        state: 'unavailable',
        reason: `The ${pkg.backend} backend is not available on this machine.`,
        from: pkg.from,
      };
    }
    const same = identity(pkg.backend, pkg.name);
    const row = judgedRow(
      base,
      checks.get(pkg.backend) ?? CHECKING,
      (s) =>
        s.ref.kind === pkg.kind &&
        (pkg.id !== undefined && s.ref.id !== undefined
          ? s.ref.id === pkg.id
          : identity(pkg.backend, s.ref.name) === same),
    );
    return { ...row, from: pkg.from };
  });
}

function stateOf(entry: BundleEntry, rows: readonly BundlePackageRow[], installed: number) {
  if (entry.problem !== undefined) return 'unresolved';
  if (!entry.adopted) return entry.shadowedBy === undefined ? 'not-adopted' : 'shadowed';
  if (entry.moved !== undefined) return 'moved';
  if (rows.some((r) => r.state === 'checking')) return 'checking';
  return installed === rows.length ? 'realized' : 'partial';
}

/**
 * The bundle table: each bundle with its packages judged, its counts, and
 * its state. A bundle that does not resolve says so first, then one `bundles:`
 * does not adopt is shadowed or not adopted, then an adopted one, shadowed
 * or not (ADR 0062, #400), is moved, checking while a backend has not
 * answered, fully realized, or n/m installed.
 */
export function bundleRows(
  entries: readonly BundleEntry[],
  plugins: readonly Plugin[],
  checks: ReadonlyMap<string, BackendCheck>,
): BundleRow[] {
  return entries.map((entry) => {
    const packages = packageRows(entry, plugins, checks);
    const installed = packages.filter((p) => INSTALLED.has(p.state)).length;
    const outdated = packages.filter((p) => p.state === 'outdated').length;
    return { entry, packages, installed, outdated, state: stateOf(entry, packages, installed) };
  });
}

/** What the state column says for `row`, in words. */
export function stateLabel(row: BundleRow): string {
  switch (row.state) {
    case 'realized':
      return 'Fully realized';
    case 'partial':
      return `${row.installed}/${row.packages.length} installed`;
    case 'not-adopted':
      return 'Not adopted';
    case 'moved':
      return `Moved +${row.entry.moved?.added.length ?? 0} ${GLYPHS.minus}${row.entry.moved?.dropped.length ?? 0}`;
    case 'shadowed':
      return 'Shadowed';
    case 'checking':
      return 'Checking';
    case 'unresolved':
      return 'Does not resolve';
  }
}

/**
 * The detail strip's second line for a bundle: where its definition lives,
 * and the chain it resolves through when it extends others. An adopted
 * definition that a nearer bare name shadows keeps its adopted state, so this
 * line names the definition the bare name reaches instead (ADR 0062, #400).
 */
export function bundleWhere(entry: BundleEntry): string {
  const chain = entry.parents.length === 0 ? [] : [...entry.parents, entry.name];
  return [
    entry.where,
    ...(chain.length === 0 ? [] : [`resolves through ${chain.join(` ${GLYPHS.arrow} `)}`]),
    ...(entry.adopted && entry.shadowedBy !== undefined
      ? [`its bare name reaches the nearer definition: ${entry.shadowedBy}`]
      : []),
  ].join(', ');
}

/**
 * The suppliers `f` steps through on a bundle's package table: undefined for
 * every package, each parent in resolve order, then the bundle itself.
 */
export function supplierOrder(entry: BundleEntry): readonly (string | undefined)[] {
  return [undefined, ...entry.parents, entry.name];
}

/** The rows `supplier` supplied, or every row when it is undefined. */
export function suppliedBy<T extends { readonly from: string }>(
  rows: readonly T[],
  supplier: string | undefined,
): T[] {
  return supplier === undefined ? [...rows] : rows.filter((r) => r.from === supplier);
}

/** How each bundle state reads in the state column and the detail strip: its glyph and role. */
export const BUNDLE_STATES: Readonly<Record<BundleState, readonly [glyph: string, role: Role]>> = {
  realized: [GLYPHS.success, 'good'],
  partial: [GLYPHS.warning, 'warning'],
  'not-adopted': [GLYPHS.unmarked, 'muted'],
  moved: [GLYPHS.warning, 'accent'],
  shadowed: [GLYPHS.bullet, 'muted'],
  checking: [GLYPHS.activity, 'muted'],
  unresolved: [GLYPHS.error, 'bad'],
};

const bundleStateText = (row: BundleRow): string =>
  `${BUNDLE_STATES[row.state][0]} ${stateLabel(row)}`;

/** Where the tab's cursors are: on the bundle table, or in one bundle's package table. */
export interface Cursor {
  readonly at: number;
  /** The key of the bundle Enter opened. */
  readonly opened?: string;
  readonly packageAt: number;
  /** The place in the bundle's supplier order `f` has reached. */
  readonly supplier: number;
}

/** What the tab shows now, from its read, its cursors and the backends' checks. */
export interface BundleTabView {
  readonly rows: readonly BundleRow[];
  readonly at: number;
  /** The bundle Enter opened, while its package table shows. */
  readonly open?: BundleRow;
  /** The suppliers `f` steps through, and the one it is on: undefined for every package. */
  readonly suppliers: readonly (string | undefined)[];
  readonly supplier: string | undefined;
  /** The open bundle's packages the supplier filter keeps. */
  readonly packages: readonly BundlePackageRow[];
  readonly packageAt: number;
}

const last = (length: number): number => Math.max(0, length - 1);

/** The view `cursor` gives over `entries`, each package judged by `checks`. */
export function tabView(
  entries: readonly BundleEntry[],
  cursor: Cursor,
  plugins: readonly Plugin[],
  checks: ReadonlyMap<string, BackendCheck>,
): BundleTabView {
  const rows = bundleRows(entries, plugins, checks);
  const at = Math.min(cursor.at, last(rows.length));
  const open = rows.find((r) => r.entry.key === cursor.opened);
  if (open === undefined)
    return { rows, at, suppliers: [], supplier: undefined, packages: [], packageAt: 0 };
  const suppliers = supplierOrder(open.entry);
  const supplier = suppliers[cursor.supplier % suppliers.length];
  const packages = suppliedBy(open.packages, supplier);
  return {
    rows,
    at,
    open,
    suppliers,
    supplier,
    packages,
    packageAt: Math.min(cursor.packageAt, last(packages.length)),
  };
}

/**
 * The cursors after one key with `page` rows in view, or undefined when the
 * tab does not take the key. On the bundle table the scroll keys move the
 * cursor and Enter opens the bundle at it. In a bundle the scroll keys move
 * through its packages, `f` steps to the next supplier and Escape goes back.
 */
export function cursorKey(
  cursor: Cursor,
  view: BundleTabView,
  key: ScrollKey,
  page: number,
): Cursor | undefined {
  if (view.open === undefined) {
    const to = scrollKey(key, view.at, view.rows.length, page);
    if (to !== undefined) return { ...cursor, at: to };
    const row = view.rows[view.at];
    if (isReturn(key) && row !== undefined) {
      return { at: view.at, opened: row.entry.key, packageAt: 0, supplier: 0 };
    }
    return undefined;
  }
  const to = scrollKey(key, view.packageAt, view.packages.length, page);
  if (to !== undefined) return { ...cursor, packageAt: to };
  if (key.name === 'escape') return { at: view.at, packageAt: 0, supplier: 0 };
  if (key.name === 'f') {
    return { ...cursor, packageAt: 0, supplier: (cursor.supplier + 1) % view.suppliers.length };
  }
  return undefined;
}

/** The bundle verb each action key runs on the bundle at the cursor (#351). */
export const BUNDLE_KEYS: Readonly<
  Record<'i' | 'u' | 'x', Extract<VerbRequest['verb'], `bundle-${string}`>>
> = {
  i: 'bundle-install',
  u: 'bundle-update',
  x: 'bundle-uninstall',
};
