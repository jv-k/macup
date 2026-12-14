/**
 * The BUNDLES tab as data (#350, the verdict on #29): one row for each
 * bundle a bare name reaches, and for each adopted reference the catalog
 * does not hold, then a bundle's packages when Enter opens it.
 *
 * {@link loadBundles} reads, offline: the catalog (`bundles/catalog.ts`)
 * and the resolution of every definition the adopted set does not hold,
 * through the one resolver, with the cache rung only (ADR 0082 decision 5).
 * The adopted bundles, and their moved and surplus packages, come from the
 * round's adopted set (`bundles/adopted.ts`), the one the ALL tab and the
 * bundle plans read (ADR 0093). It writes no file and starts no subprocess.
 *
 * {@link bundleRows} then judges each bundle against the backends' checks
 * the dashboard already runs, so the n/m installed count fills in as each
 * backend answers. A bundle's packages, their pins and their match against
 * a backend's listing all come from the Bundle package module
 * (`bundles/package.ts`, ADR 0089), so the tab gives the CLI's answers.
 *
 * Imports nothing from OpenTUI, so it is tested under vitest (ADR 0066).
 *
 * @module
 */

import {
  type AdoptedBundle,
  type AdoptedMachine,
  type AdoptedSet,
  type AdoptedSource,
  offlineContext,
} from '../bundles/adopted';
import { type CatalogEntry, listBundles } from '../bundles/catalog';
import {
  type BundlePackage,
  type BundlePackageSource,
  bundlePackages,
  listedRow,
} from '../bundles/package';
import {
  type BundleSource,
  type ResolveContext,
  type ResolvedBundle,
  classifyReference,
  resolveBundle,
} from '../bundles/resolve';
import type { PackageRecord } from '../bundles/state';
import { bundleCacheDir } from '../config/paths';
import { ErrInvalidConfig } from '../errors';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { Plugin } from '../plugins/types';
import type { ScrollMove } from '../ui/scroll-keys';
import { GLYPHS, type Role } from '../ui/theme';
import { type BackendCheck, CHECKING } from './checks';
import { type Row, judgedRow, rowKey } from './rows';
import { scrollTo } from './scroll';

/** Where a definition lives, as the source column says it. */
export type BundleSourceLabel = 'inline' | 'file' | 'path' | 'remote' | 'built-in';

/**
 * One package of a bundle as the tab lists it, before any backend answers:
 * its Bundle package row, with the backend and name its package table shows.
 */
export interface TabPackage extends BundlePackage {
  /** The plugin id of its bundle target. */
  readonly backend: string;
  /** The package name, or the label of an App Store app. */
  readonly name: string;
}

/** A bundle's packages as the tab lists them, one Bundle package row each. */
export function tabPackages(plugins: readonly Plugin[], source: BundlePackageSource): TabPackage[] {
  return bundlePackages(plugins, source).map((pkg) => ({
    ...pkg,
    backend: pkg.target,
    name: pkg.ref.name,
  }));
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
  /** Whether `bundles:` adopts this definition. */
  readonly adopted: boolean;
  /**
   * Where the definition that wins its name lives. Present only when this one
   * is shadowed. An adopted one still reads by its adopted state (#400).
   */
  readonly shadowedBy?: string;
  /** What it resolves to, or, when it does not resolve, its last-known set. */
  readonly packages: readonly TabPackage[];
  /** The package names it gained and lost since its last-known set. Present only when it moved. */
  readonly moved?: { readonly added: readonly string[]; readonly dropped: readonly string[] };
  /** Dropped packages macup installed and nothing else claims (ADR 0063). */
  readonly surplus: readonly string[];
  /** Why it does not resolve. */
  readonly problem?: string;
}

/** What {@link loadBundles} reads beside the round's set: the applist, and the machine the other definitions resolve on. */
export interface BundleLoadInput extends AdoptedMachine {
  /** The literal applist: its lists, `bundles:` and `bundle-definitions:`. */
  readonly store: AdoptedSource;
}

/** `path` from the home directory as `~`, as the bundles tab and the first-run wizard name a file. */
export const homeRelative = (path: string, home: string): string =>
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
    case 'built-in':
      return 'built into macup';
    default:
      return homeRelative(source.path, home);
  }
}

/**
 * What a bundle resolves to, else its last-known set, else nothing. A
 * dangling bundle's last-known set stands in for it (ADR 0080).
 */
function packagesOf(
  resolved: ResolvedBundle | undefined,
  adopted: AdoptedBundle | undefined,
  plugins: readonly Plugin[],
): TabPackage[] {
  if (resolved !== undefined) return tabPackages(plugins, { contents: resolved.contents });
  return adopted === undefined ? [] : tabPackages(plugins, { lastKnown: adopted });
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

// The reference that reaches this definition: the bare name for the one that
// wins it, and for a shadowed one its file or its origin (ADR 0062).
function referenceOf(entry: CatalogEntry): string {
  if (!entry.shadowed) return entry.name;
  switch (entry.source.kind) {
    case 'cache':
      return entry.source.origin;
    case 'inline':
    case 'built-in':
      return entry.name;
    default:
      return entry.source.path;
  }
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
 * such as a dangling one, in `bundles:` order. The starter bundles are listed
 * whether or not the applist adopts them, so a person can find and preview
 * one here (ADR 0095). The adopted ones read `set`, the round's adopted set.
 * @throws whatever reading the bundles directory or the cache throws other
 * than a missing file.
 */
export async function loadBundles(input: BundleLoadInput, set: AdoptedSet): Promise<BundleEntry[]> {
  const plugins = input.plugins ?? BUILTIN_PLUGINS;
  const { env, home } = input;
  const definitions = input.store.bundleDefinitions();
  // The definitions the set does not hold resolve as the set's did.
  const ctx = offlineContext(definitions, input);
  const catalog = await listBundles({
    definitions,
    applistPath: input.applistPath,
    adopted: input.store.adoptedBundles(),
    bundlesDir: ctx.bundlesDir,
    cacheDir: bundleCacheDir(env, home),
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
      adopted: entry.adopted,
      ...(winner === undefined ? {} : { shadowedBy: whereOf(winner.source, home) }),
      packages: packagesOf(resolved, adopted, plugins),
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
      adopted: true,
      packages: packagesOf(resolved, bundle, plugins),
      ...drift(bundle),
      ...(bundle.dangling === undefined ? {} : { problem: bundle.dangling }),
    });
  }
  return entries;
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
  readonly packages: readonly Row[];
  /** How many of {@link packages} are installed. */
  readonly installed: number;
  /** How many of {@link packages} are outdated. */
  readonly outdated: number;
  readonly state: BundleState;
}

/** The row states of a package that is on the machine. */
const INSTALLED: ReadonlySet<Row['state']> = new Set([
  'current',
  'outdated',
  'skipped',
  'pinned',
  'uncheckable',
]);

/** The package table of one bundle, each package judged by its backend's check. */
export function packageRows(
  entry: BundleEntry,
  plugins: readonly Plugin[],
  checks: ReadonlyMap<string, BackendCheck>,
): Row[] {
  return entry.packages.map((pkg): Row => {
    const base = {
      key: rowKey(pkg.backend, pkg.ref.kind, pkg.name),
      backend: pkg.backend,
      name: pkg.name,
      tracked: entry.adopted,
      ...(pkg.ref.subtype === undefined ? {} : { subtype: pkg.ref.subtype }),
      ...(pkg.pin === undefined ? {} : { pin: pkg.pin }),
    };
    const plugin = plugins.find((p) => p.manifest.id === pkg.backend);
    if (plugin === undefined) {
      return {
        ...base,
        state: 'unavailable',
        reason: `The ${pkg.backend} plugin is not available on this machine.`,
      };
    }
    return judgedRow(
      base,
      checks.get(pkg.backend) ?? CHECKING,
      (s) => listedRow([s], plugin, pkg.ref) !== undefined,
    );
  });
}

function stateOf(entry: BundleEntry, rows: readonly Row[], installed: number) {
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
 * Where a bundle's definition lives, as the bundle card says it (layout H).
 * An adopted definition that a nearer bare name shadows keeps its adopted
 * state, so the card names the definition the bare name reaches too (ADR
 * 0062, #400).
 */
export function bundleWhere(entry: BundleEntry): string {
  return [
    entry.where,
    ...(entry.adopted && entry.shadowedBy !== undefined
      ? [`its bare name reaches the nearer definition: ${entry.shadowedBy}`]
      : []),
  ].join(', ');
}

const listed = (names: readonly string[]): string =>
  names.length === 0 ? 'none' : names.join(', ');

/**
 * Why a bundle is in its state, as the bundle card says it under its facts
 * (layout H): why it does not resolve, which definition shadows it, or what
 * it gained, lost and left surplus since its last install. A bundle in any
 * other state has no note, because its counts say it.
 */
export function bundleNote(
  row: BundleRow,
): { readonly text: string; readonly role: Role } | undefined {
  const { entry } = row;
  switch (row.state) {
    case 'unresolved':
      return { text: entry.problem ?? '', role: 'bad' };
    case 'shadowed':
      return {
        text: `Shadowed by the nearer definition: ${entry.shadowedBy ?? ''}`.trimEnd(),
        role: 'muted',
      };
    case 'moved':
      return {
        text: `Moved since it was last installed: adds ${listed(entry.moved?.added ?? [])}, drops ${listed(
          entry.moved?.dropped ?? [],
        )}, surplus ${listed(entry.surplus)}`,
        role: 'accent',
      };
    default:
      return undefined;
  }
}

/** How each bundle state reads in the state column: its glyph and role. */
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

/** Where the tab's cursors are: on the bundle table, or in the bundle card's packages. */
export interface Cursor {
  readonly at: number;
  /** The key of the bundle Enter opened. */
  readonly opened?: string;
  readonly packageAt: number;
}

/** What the tab shows now, from its read, its cursors and the backends' checks. */
export interface BundleTabView {
  readonly rows: readonly BundleRow[];
  readonly at: number;
  /** The bundle Enter moved the cursor into, while the cursor is in its card. */
  readonly open?: BundleRow;
  /** The open bundle's packages. */
  readonly packages: readonly Row[];
  readonly packageAt: number;
}

const last = (length: number): number => Math.max(0, length - 1);

/**
 * The view `cursor` gives over `entries`, each package judged by `checks`.
 * The bundle table keeps the bundles whose name holds `filter`, ignoring case
 * (#558).
 */
export function tabView(
  entries: readonly BundleEntry[],
  cursor: Cursor,
  plugins: readonly Plugin[],
  checks: ReadonlyMap<string, BackendCheck>,
  filter = '',
): BundleTabView {
  const every = bundleRows(entries, plugins, checks);
  const needle = filter.toLowerCase();
  const rows = every.filter((r) => r.entry.name.toLowerCase().includes(needle));
  const at = Math.min(cursor.at, last(rows.length));
  const open = every.find((r) => r.entry.key === cursor.opened);
  if (open === undefined) return { rows, at, packages: [], packageAt: 0 };
  const { packages } = open;
  return { rows, at, open, packages, packageAt: Math.min(cursor.packageAt, last(packages.length)) };
}

/**
 * What a bundles tab key does to its cursors, as the key map routes it
 * (`keymap.ts`): a scroll move, open the bundle at the cursor, or go back to
 * the table.
 */
export type CursorStep =
  | { readonly kind: 'move'; readonly move: ScrollMove }
  | { readonly kind: 'open' }
  | { readonly kind: 'back' };

/**
 * The cursors after `step` with `page` rows in view. A move moves the cursor
 * on the bundle table, or through an open bundle's packages. Open does
 * nothing on a table with no bundles.
 */
export function stepCursor(
  cursor: Cursor,
  view: BundleTabView,
  step: CursorStep,
  page: number,
): Cursor {
  switch (step.kind) {
    case 'move':
      return view.open === undefined
        ? { ...cursor, at: scrollTo(step.move, view.at, view.rows.length, page) }
        : { ...cursor, packageAt: scrollTo(step.move, view.packageAt, view.packages.length, page) };
    case 'open': {
      const row = view.rows[view.at];
      return row === undefined ? cursor : { at: view.at, opened: row.entry.key, packageAt: 0 };
    }
    case 'back':
      return { at: view.at, packageAt: 0 };
  }
}
