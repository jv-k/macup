/**
 * The one bundle resolver: what `bundles:`, `extends` and
 * `bundle install <name>` share (ADR 0062).
 *
 * A reference string is a path, a URL, a GitHub spec (`owner/repo/path`) or a
 * bare name. The ladder tries them in that order, and a bare name tries the
 * inline body under `bundle-definitions:`, then the file in the bundles
 * directory, then a cached remote. The URL, spec and cache rungs go through a
 * {@link RemoteSource}, so this module starts no subprocess and makes no
 * network call itself.
 *
 * Resolve then flattens `extends` as ADR 0046 says: depth first, left to
 * right, parents before the child, a diamond expanded once, a cycle refused
 * with its path. Package lists merge as a union with first-occurrence dedupe,
 * and pins and App Store labels resolve nearest first.
 *
 * Every failure is an {@link ErrInvalidConfig} raised before any caller
 * writes (ADR 0038). Warnings come back as data, and the command prints them.
 *
 * @module
 */

import { access, readFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve as resolvePath } from 'node:path';
import { parseDocument } from 'yaml';
import { expandUserPath } from '../config/paths';
import { formatApplistIssueLines } from '../config/schema';
import { ErrInvalidConfig } from '../errors';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { PackageRef, Plugin } from '../plugins/types';
import { type BundleBody, BundleSchema, LABELED_TARGETS } from './schema';
import type { IdentityRule } from './state';

/** The extensions of a bundle file, which also mark a reference as a path. */
export const BUNDLE_FILE_EXT = /\.ya?ml$/;

/** What a reference string names, by its spelling alone. */
export type ReferenceKind = 'path' | 'url' | 'spec' | 'name';

/**
 * Classify a reference by its spelling. A URL is `http://` or `https://`. A
 * path ends in `.yaml` or `.yml`, or starts with `/`, `./`, `../` or `~`. Any
 * other string with a slash is a GitHub spec, and the rest are bare names.
 */
export function classifyReference(ref: string): ReferenceKind {
  if (/^https?:\/\//.test(ref)) return 'url';
  if (BUNDLE_FILE_EXT.test(ref) || /^(\/|\.\/|\.\.\/|~)/.test(ref)) return 'path';
  if (ref.includes('/')) return 'spec';
  return 'name';
}

/**
 * Where a bundle definition came from: an inline body in the applist, a file
 * in the bundles directory, a file named by path, or a cached remote with the
 * reference it was fetched from.
 */
export type BundleSource =
  | { readonly kind: 'inline'; readonly applistPath: string }
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'path'; readonly path: string }
  | { readonly kind: 'cache'; readonly path: string; readonly origin: string };

/** A remote body the {@link RemoteSource} produced: its cache file, its text, and any warning. */
export interface RemoteBody {
  /** The cache file that holds the body. */
  readonly path: string;
  /** The body as fetched or as cached. */
  readonly text: string;
  /** Such as a failed fetch that fell back to the cache. */
  readonly warnings: readonly string[];
}

/** A cached remote that answers a bare name, and the reference it was fetched from. */
export interface CachedRemote {
  /** The cache file. */
  readonly path: string;
  /** The URL or GitHub spec, which is its portable identity (ADR 0062). */
  readonly origin: string;
}

/**
 * The URL, spec and cache rungs of the ladder. `bundles/remote.ts` holds the
 * real one, and {@link nullRemoteSource} stands in where there is no cache.
 */
export interface RemoteSource {
  /**
   * The body for a URL or a GitHub spec, from the cache or a fetch.
   * @throws ErrInvalidConfig when the body cannot be had.
   */
  load(ref: string): Promise<RemoteBody>;
  /** The cached remotes whose file stem is `name`, in sorted path order. */
  cached(name: string): Promise<readonly CachedRemote[]>;
}

/** A remote source with no cached entries that refuses every fetch. */
export const nullRemoteSource: RemoteSource = {
  /** @throws ErrInvalidConfig always, because this source fetches nothing. */
  load(ref) {
    return Promise.reject(
      new ErrInvalidConfig(
        ref,
        'remote bundles cannot be resolved here: there is no remote source',
      ),
    );
  },
  cached() {
    return Promise.resolve([]);
  },
};

/** What the resolver reads. Passed in, so a test can point every source at a temporary directory. */
export interface ResolveContext {
  /** The inline bodies under `bundle-definitions:` in the applist this run reads (ADR 0062). */
  readonly definitions: Readonly<Record<string, BundleBody>>;
  /** That applist, to name in messages about an inline body. */
  readonly applistPath: string;
  /** The bundles directory. @see bundlesDir in `config/paths.ts` */
  readonly bundlesDir: string;
  /** For `~` in a path reference. */
  readonly home: string;
  /** For a relative path reference. */
  readonly cwd: string;
  /** The URL, spec and cache rungs. */
  readonly remote: RemoteSource;
}

/** One package in a flattened bundle, under its target key, with the first bundle that supplied it. */
export interface FlatPackage {
  /** The target key as the applist spells it: `brew.formulas`, `npm`, `appstore`. */
  readonly key: string;
  /** The package name, or the label of an `appstore` id. */
  readonly name: string;
  /** The `appstore` id. */
  readonly id?: string;
  /** The first bundle in traversal order that listed it, for the `from <bundle>` column (ADR 0057). */
  readonly from: string;
}

/** One pin in a flattened bundle, and the bundle whose value won. */
export interface FlatPin {
  /** The plugin id the pin sits under. */
  readonly target: string;
  /** The subtype map the pin sits in, such as `casks`, when it is nested. */
  readonly subtype?: string;
  /** The package name. */
  readonly name: string;
  /** The version ceiling. */
  readonly version: string;
  /** The nearest bundle that set it. */
  readonly from: string;
}

/** A bundle with its `extends` chain merged in. No envelope field survives (ADR 0046). */
export interface FlatBundle {
  /** The union of every package list, most-inherited first. */
  readonly packages: readonly FlatPackage[];
  /** The pins in the order each first appears, each with its nearest value. */
  readonly pins: readonly FlatPin[];
}

/** What a reference resolved to. */
export interface ResolvedBundle {
  /** The bundle's name: the file stem, or the inline map key. */
  readonly name: string;
  /** Where the winning definition came from. `bundle list` and the preview show it. */
  readonly source: BundleSource;
  /**
   * What `bundles:` records: the bare name for an inline or file hit, the
   * reference as given for a URL or spec, and the origin of a cache hit.
   * Absent for a path, which the caller installs untracked (ADR 0041).
   */
  readonly portable?: string;
  /** The winning definition as written. */
  readonly body: BundleBody;
  /** The definition with its `extends` chain merged in. */
  readonly flat: FlatBundle;
  /**
   * The name of each bundle the flatten visited, in resolve order: the
   * parents depth first, each once, and this bundle last (ADR 0046).
   */
  readonly chain: readonly string[];
  /** Shadows, pin conflicts and fetch fallbacks, each once. */
  readonly warnings: readonly string[];
  /** The shadow warnings alone, the chain's parents included, so `doctor` can report them by kind. */
  readonly shadows: readonly string[];
}

/** The part of a {@link ResolveContext} the bare-name rungs read. */
export type NameContext = Pick<
  ResolveContext,
  'definitions' | 'applistPath' | 'bundlesDir' | 'remote'
>;

// One loaded definition. `key` is the visited-set identity: the absolute
// path of a file, or the map key of an inline body (ADR 0046).
interface Loaded {
  readonly key: string;
  readonly name: string;
  readonly source: BundleSource;
  readonly body: BundleBody;
}

const ENVELOPE = new Set(['name', 'description', 'version', 'extends', 'pins']);

// The warnings of one resolve, each once, with the shadows also kept apart.
class Notes extends Set<string> {
  readonly shadows = new Set<string>();
}

/**
 * The package identity rule of a plugin set: each plugin's `packageIdentity`,
 * or the name itself (ADR 0074).
 */
export function identityRuleFor(plugins: readonly Plugin[]): IdentityRule {
  return (target, name) =>
    plugins.find((p) => p.manifest.id === target)?.manifest.packageIdentity?.(name) ?? name;
}

/** The bundle name a file answers to: its base name without `.yaml` or `.yml`. */
export function bundleFileStem(path: string): string {
  return basename(path).replace(BUNDLE_FILE_EXT, '');
}

/**
 * Parse a bundle file's text. Its `version` is checked here, as each file in
 * an `extends` chain loads (ADR 0046), and a `name:` must agree with the file
 * name, which is the identity (ADR 0041).
 * @throws ErrInvalidConfig when the text is not YAML, fails the bundle schema, or names another bundle.
 */
export function parseBundleText(text: string, where: string, name: string): BundleBody {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    throw new ErrInvalidConfig(where, doc.errors.map((e) => e.message).join('\n'));
  }
  const parsed = BundleSchema.safeParse(doc.toJS() ?? {});
  if (!parsed.success) {
    throw new ErrInvalidConfig(where, formatApplistIssueLines(parsed.error).join('\n'));
  }
  if (parsed.data.name !== undefined && parsed.data.name !== name) {
    throw new ErrInvalidConfig(
      where,
      `name: "${parsed.data.name}" does not match the file name "${name}"; the file name is the bundle's identity`,
    );
  }
  return parsed.data;
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

// Any read failure is a config error, a missing file and a directory alike
// (ADR 0038).
async function readBundleFile(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    throw new ErrInvalidConfig(
      path,
      code === 'ENOENT'
        ? 'no bundle file here'
        : `cannot read the bundle file: ${(err as Error).message}`,
    );
  }
}

async function loadFile(kind: 'file' | 'path', path: string): Promise<Loaded> {
  const text = await readBundleFile(path);
  const name = bundleFileStem(path);
  return { key: path, name, source: { kind, path }, body: parseBundleText(text, path, name) };
}

function describeSource(source: BundleSource): string {
  switch (source.kind) {
    case 'inline':
      return `inline in ${source.applistPath}`;
    case 'cache':
      return `cached ${source.origin} at ${source.path}`;
    default:
      return `${source.kind} ${source.path}`;
  }
}

/**
 * Every source a bare name reaches, in ladder order: inline, file, then the
 * cache when `cache` is set. The first is the one that wins.
 */
async function sourcesForName(
  name: string,
  ctx: NameContext,
  cache: boolean,
): Promise<BundleSource[]> {
  const found: BundleSource[] = [];
  if (Object.hasOwn(ctx.definitions, name)) {
    found.push({ kind: 'inline', applistPath: ctx.applistPath });
  }
  const file = join(ctx.bundlesDir, `${name}.yaml`);
  if (await exists(file)) found.push({ kind: 'file', path: file });
  if (cache) {
    for (const hit of await ctx.remote.cached(name)) {
      found.push({ kind: 'cache', path: hit.path, origin: hit.origin });
    }
  }
  return found;
}

/**
 * The shadow warning for a bare name that more than one source answers, or
 * undefined when one or none does. It names every source and the winner, and
 * never aborts (ADR 0062).
 */
export function shadowWarning(name: string, sources: readonly BundleSource[]): string | undefined {
  const [winner, ...shadowed] = sources;
  if (winner === undefined || shadowed.length === 0) return undefined;
  return `bundle "${name}" is defined in ${sources.length} places; using ${describeSource(winner)}, which shadows ${shadowed.map(describeSource).join(' and ')}`;
}

/**
 * The bare-name rungs of the ladder for `name`, with the shadow warning when
 * more than one answers. `bundle fetch` reads it to report the shadow a fetch
 * caused.
 */
export async function lookupName(
  name: string,
  ctx: NameContext,
): Promise<{ readonly sources: readonly BundleSource[]; readonly shadow?: string }> {
  const sources = await sourcesForName(name, ctx, true);
  const shadow = shadowWarning(name, sources);
  return shadow === undefined ? { sources } : { sources, shadow };
}

async function loadSource(
  name: string,
  source: BundleSource,
  ctx: ResolveContext,
): Promise<Loaded> {
  switch (source.kind) {
    case 'inline':
      return { key: `inline:${name}`, name, source, body: ctx.definitions[name] as BundleBody };
    case 'cache': {
      const text = await readBundleFile(source.path);
      const body = parseBundleText(text, source.path, name);
      return { key: source.path, name, source, body };
    }
    default:
      return loadFile(source.kind, source.path);
  }
}

// A bare name: the first source the ladder reaches wins, and a second is a
// shadow. `extends` passes cache=false, because a hand-written bundle must
// not resolve differently depending on what was last fetched (ADR 0062).
async function loadName(
  name: string,
  ctx: ResolveContext,
  cache: boolean,
  warnings: Notes,
  where: string,
): Promise<Loaded> {
  const sources = await sourcesForName(name, ctx, cache);
  const [winner] = sources;
  if (winner === undefined) {
    const places = [
      `bundle-definitions in ${ctx.applistPath}`,
      join(ctx.bundlesDir, `${name}.yaml`),
      ...(cache ? ['the remote cache'] : []),
    ];
    throw new ErrInvalidConfig(where, `no bundle named "${name}" in ${places.join(', ')}`);
  }
  const shadow = shadowWarning(name, sources);
  if (shadow !== undefined) {
    warnings.add(shadow);
    warnings.shadows.add(shadow);
  }
  return loadSource(name, winner, ctx);
}

function whereOf(source: BundleSource): string {
  return source.kind === 'inline' ? source.applistPath : source.path;
}

// An `extends` entry is a bare name or a path relative to the extending file
// (ADR 0041). The network and the cache are out of reach, so a chain
// resolves the same offline as on.
function extendsRefusal(entry: string, from: BundleSource['kind']): string | undefined {
  const kind = classifyReference(entry);
  if (kind === 'url') return 'a URL is not allowed';
  if (kind === 'spec') return 'a GitHub spec is not allowed';
  if (kind === 'name') return undefined;
  if (isAbsolute(entry) || entry.startsWith('~')) return 'an absolute path is not allowed';
  if (from === 'inline' || from === 'cache') {
    return `a relative path needs a bundle file to be relative to, and this one is ${from}`;
  }
  return undefined;
}

/**
 * Refuse a bundle whose `extends` holds an entry its source may not use: a
 * URL, a spec or an absolute path anywhere, and a relative path in an inline
 * or cached bundle. The remote source runs it before a body reaches the cache.
 * @throws ErrInvalidConfig naming the first entry refused.
 */
export function checkExtends(
  body: Pick<BundleBody, 'extends'>,
  name: string,
  from: BundleSource['kind'],
  where: string,
): void {
  for (const entry of body.extends) {
    const why = extendsRefusal(entry, from);
    if (why !== undefined) {
      throw new ErrInvalidConfig(
        where,
        `${name} extends "${entry}": ${why}; extends takes a bundle name or a path relative to the extending file`,
      );
    }
  }
}

async function loadParent(
  child: Loaded,
  entry: string,
  ctx: ResolveContext,
  warnings: Notes,
): Promise<Loaded> {
  const where = whereOf(child.source);
  checkExtends({ extends: [entry] }, child.name, child.source.kind, where);
  if (classifyReference(entry) === 'name') return loadName(entry, ctx, false, warnings, where);
  // checkExtends has refused a relative path from an inline or cached bundle.
  return loadFile('path', resolvePath(dirname(whereOf(child.source)), entry));
}

// Depth first, left to right, parents before the child. The visited set
// expands a diamond once; the in-progress stack is what finds a cycle, so a
// diamond is never mistaken for one (ADR 0046).
async function traverse(root: Loaded, ctx: ResolveContext, warnings: Notes): Promise<Loaded[]> {
  const visited = new Set<string>();
  const stack: Loaded[] = [];
  const order: Loaded[] = [];
  const visit = async (node: Loaded): Promise<void> => {
    const open = stack.findIndex((n) => n.key === node.key);
    if (open !== -1) {
      const cycle = [...stack.slice(open), node].map((n) => n.name).join(' -> ');
      throw new ErrInvalidConfig(whereOf(node.source), `extends cycle: ${cycle}`);
    }
    if (visited.has(node.key)) return;
    stack.push(node);
    for (const entry of node.body.extends) {
      await visit(await loadParent(node, entry, ctx, warnings));
    }
    stack.pop();
    visited.add(node.key);
    order.push(node);
  };
  await visit(root);
  return order;
}

function targetEntries(body: BundleBody): [string, unknown][] {
  return Object.entries(body).filter(([key]) => !ENVELOPE.has(key));
}

// Merges in traversal order, so a later bundle is a nearer one. A package
// keeps its first position and its first bundle; an App Store label and a pin
// take the nearest value (ADR 0046).
function merge(order: readonly Loaded[], identity: IdentityRule, warnings: Notes): FlatBundle {
  const packages = new Map<string, FlatPackage>();
  const pins = new Map<string, FlatPin>();
  const addName = (target: string, key: string, name: string, from: string) => {
    const slot = `${key}\0${identity(target, name)}`;
    if (!packages.has(slot)) packages.set(slot, { key, name, from });
  };
  for (const node of order) {
    for (const [target, value] of targetEntries(node.body)) {
      if (Array.isArray(value)) {
        for (const name of value as string[]) addName(target, target, name, node.name);
      } else if ((LABELED_TARGETS as readonly string[]).includes(target)) {
        for (const [id, label] of Object.entries(value as Record<string, string>)) {
          const slot = `${target}\0${id}`;
          const first = packages.get(slot);
          packages.set(slot, { key: target, id, name: label, from: first?.from ?? node.name });
        }
      } else {
        for (const [leaf, names] of Object.entries(value as Record<string, string[]>)) {
          for (const name of names) addName(target, `${target}.${leaf}`, name, node.name);
        }
      }
    }
    for (const [target, entry] of Object.entries(node.body.pins)) {
      for (const [key, value] of Object.entries(entry)) {
        const nested =
          typeof value === 'string'
            ? [[undefined, key, value] as const]
            : Object.entries(value).map(([name, v]) => [key, name, v] as const);
        for (const [subtype, name, version] of nested) {
          const slot = `${target}\0${subtype ?? ''}\0${identity(target, name)}`;
          const before = pins.get(slot);
          if (before !== undefined && before.version !== version) {
            const at = subtype === undefined ? target : `${target}.${subtype}`;
            warnings.add(
              `pin ${at} ${name}: ${node.name} pins ${version} and ${before.from} pins ${before.version}; using ${version} from ${node.name}`,
            );
          }
          pins.set(slot, {
            target,
            ...(subtype === undefined ? {} : { subtype }),
            name,
            version,
            from: node.name,
          });
        }
      }
    }
  }
  return { packages: [...packages.values()], pins: [...pins.values()] };
}

async function loadReference(
  ref: string,
  ctx: ResolveContext,
  warnings: Notes,
): Promise<{ root: Loaded; portable?: string }> {
  const kind = classifyReference(ref);
  if (kind === 'path')
    return { root: await loadFile('path', expandUserPath(ref, ctx.home, ctx.cwd)) };
  if (kind === 'name') {
    const root = await loadName(ref, ctx, true, warnings, ctx.applistPath);
    const portable = root.source.kind === 'cache' ? root.source.origin : ref;
    return { root, portable };
  }
  const remote = await ctx.remote.load(ref);
  for (const w of remote.warnings) warnings.add(w);
  const name = bundleFileStem(remote.path);
  const body = parseBundleText(remote.text, remote.path, name);
  const source: BundleSource = { kind: 'cache', path: remote.path, origin: ref };
  return { root: { key: remote.path, name, source, body }, portable: ref };
}

/**
 * Resolve a reference through the ladder and flatten its `extends` chain.
 * @throws ErrInvalidConfig when the reference reaches no bundle, a file fails
 * the schema or names another bundle, an `extends` entry is not allowed, or
 * the chain has a cycle. Nothing has been written when it throws.
 */
export async function resolveBundle(ref: string, ctx: ResolveContext): Promise<ResolvedBundle> {
  const warnings = new Notes();
  const { root, portable } = await loadReference(ref, ctx, warnings);
  const order = await traverse(root, ctx, warnings);
  const flat = merge(order, identityRuleFor(BUILTIN_PLUGINS), warnings);
  return {
    name: root.name,
    source: root.source,
    ...(portable === undefined ? {} : { portable }),
    body: root.body,
    flat,
    chain: order.map((node) => node.name),
    warnings: [...warnings],
    shadows: [...warnings.shadows],
  };
}

/** One package a bundle resolves to, as a plugin acts on it, with the bundle that first supplied it. */
export interface BundlePackage {
  /** The ref the target's plugin installs. */
  readonly ref: PackageRef;
  /** The first bundle in traversal order that listed it (ADR 0057). */
  readonly from: string;
}

/**
 * A flattened bundle as `PackageRef`s per target plugin id. `kind` and
 * `subtype` come from the manifest's subtype table, and an `appstore` entry
 * carries its id in `ref.id` and its label in `ref.name`.
 */
export function resolvedPackages(
  flat: FlatBundle,
  plugins: readonly Plugin[] = BUILTIN_PLUGINS,
): Record<string, BundlePackage[]> {
  const out: Record<string, BundlePackage[]> = {};
  for (const pkg of flat.packages) {
    const manifest = plugins.find((p) =>
      (p.manifest.configKeys as readonly string[]).includes(pkg.key),
    )?.manifest;
    // The bundle schema derives its keys from the same manifests, so a key
    // with no plugin only arises from a caller passing a narrower set.
    if (manifest === undefined) continue;
    const subtype = manifest.subtypes?.find((s) => s.configKey === pkg.key);
    const ref: PackageRef = {
      kind: subtype?.kind ?? manifest.id,
      name: pkg.name,
      ...(subtype === undefined ? {} : { subtype: subtype.id }),
      ...(pkg.id === undefined ? {} : { id: pkg.id }),
    };
    out[manifest.id] = [...(out[manifest.id] ?? []), { ref, from: pkg.from }];
  }
  return out;
}
