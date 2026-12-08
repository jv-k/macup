/**
 * The one bundle resolver: what `bundles:` and `bundle install <name>` share
 * (ADR 0062).
 *
 * A reference string is a path, a URL, a GitHub spec (`owner/repo/path`) or a
 * bare name. The ladder tries them in that order, and a bare name tries the
 * inline body under `bundle-definitions:`, then the file in the bundles
 * directory, then a cached remote. The URL, spec and cache rungs go through a
 * {@link RemoteSource}, so this module starts no subprocess and makes no
 * network call itself.
 *
 * A bundle is stand-alone (ADR 0097): it holds its own packages and nothing
 * else, so resolve reads the one definition the ladder reaches into its
 * contents: a list of packages, each once, and its pins.
 *
 * Every failure is an {@link ErrInvalidConfig} raised before any caller
 * writes (ADR 0038). Warnings come back as data, and the command prints them.
 *
 * @module
 */

import { access, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { parseDocument } from 'yaml';
import { expandUserPath } from '../config/paths';
import { formatApplistIssueLines } from '../config/schema';
import { ErrInvalidConfig } from '../errors';
import { BUILTIN_PLUGINS } from '../plugins/registry';
import { identityRuleFor } from './package';
import { type BundleBody, BundleSchema, LABELED_TARGETS } from './schema';
import { STARTER_WHERE, isStarterBundle, starterBundleText } from './starter';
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
 * in the bundles directory, a file named by path, a cached remote with the
 * reference it was fetched from, or a starter bundle built into macup
 * (ADR 0095).
 */
export type BundleSource =
  | { readonly kind: 'inline'; readonly applistPath: string }
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'path'; readonly path: string }
  | { readonly kind: 'cache'; readonly path: string; readonly origin: string }
  | { readonly kind: 'built-in' };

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

/** One package of a bundle, under its target key. */
export interface ContentsPackage {
  /** The target key as the applist spells it: `brew.formulas`, `npm`, `appstore`. */
  readonly key: string;
  /** The package name, or the label of an `appstore` id. */
  readonly name: string;
  /** The `appstore` id. */
  readonly id?: string;
}

/** One pin of a bundle. */
export interface ContentsPin {
  /** The plugin id the pin sits under. */
  readonly target: string;
  /** The subtype map the pin sits in, such as `casks`, when it is nested. */
  readonly subtype?: string;
  /** The package name. */
  readonly name: string;
  /** The version ceiling. */
  readonly version: string;
}

/**
 * A bundle's contents, its own packages and pins: each target's packages as
 * one list, the subtype maps opened out to `brew.formulas` keys, and no
 * envelope field.
 */
export interface BundleContents {
  /** Every package the definition lists, in its order, each once by Package identity. */
  readonly packages: readonly ContentsPackage[];
  /** The pins in the order each first appears. */
  readonly pins: readonly ContentsPin[];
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
  /** What the definition lists, the envelope left out. */
  readonly contents: BundleContents;
  /** Shadows and fetch fallbacks, each once. */
  readonly warnings: readonly string[];
  /** The shadow warnings alone, so `doctor` can report them by kind. */
  readonly shadows: readonly string[];
}

/** The part of a {@link ResolveContext} the bare-name rungs read. */
export type NameContext = Pick<
  ResolveContext,
  'definitions' | 'applistPath' | 'bundlesDir' | 'remote'
>;

// One loaded definition.
interface Loaded {
  readonly name: string;
  readonly source: BundleSource;
  readonly body: BundleBody;
}

const ENVELOPE = new Set(['name', 'description', 'version', 'pins']);

// The warnings of one resolve, each once, with the shadows also kept apart.
class Notes extends Set<string> {
  readonly shadows = new Set<string>();
}

/** The bundle name a file answers to: its base name without `.yaml` or `.yml`. */
export function bundleFileStem(path: string): string {
  return basename(path).replace(BUNDLE_FILE_EXT, '');
}

/**
 * Parse a bundle file's text. Its `version` is checked here, and a `name:`
 * must agree with the file name, which is the identity (ADR 0041).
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
  return { name, source: { kind, path }, body: parseBundleText(text, path, name) };
}

function describeSource(source: BundleSource): string {
  switch (source.kind) {
    case 'inline':
      return `inline in ${source.applistPath}`;
    case 'cache':
      return `cached ${source.origin} at ${source.path}`;
    case 'built-in':
      return 'the built-in starter bundle';
    default:
      return `${source.kind} ${source.path}`;
  }
}

/**
 * A starter bundle's body, parsed and checked as a file's is (ADR 0095).
 * @throws Error when `name` is not a starter bundle.
 */
export function parseStarterBundle(name: string): BundleBody {
  return parseBundleText(starterBundleText(name), STARTER_WHERE, name);
}

/**
 * Every source a bare name reaches, in ladder order: inline, file, the cache,
 * then the starter bundles (ADR 0095). The first is the one that wins.
 */
async function sourcesForName(name: string, ctx: NameContext): Promise<BundleSource[]> {
  const found: BundleSource[] = [];
  if (Object.hasOwn(ctx.definitions, name)) {
    found.push({ kind: 'inline', applistPath: ctx.applistPath });
  }
  const file = join(ctx.bundlesDir, `${name}.yaml`);
  if (await exists(file)) found.push({ kind: 'file', path: file });
  for (const hit of await ctx.remote.cached(name)) {
    found.push({ kind: 'cache', path: hit.path, origin: hit.origin });
  }
  if (isStarterBundle(name)) found.push({ kind: 'built-in' });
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
  const sources = await sourcesForName(name, ctx);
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
      return { name, source, body: ctx.definitions[name] as BundleBody };
    case 'cache': {
      const text = await readBundleFile(source.path);
      return { name, source, body: parseBundleText(text, source.path, name) };
    }
    case 'built-in': {
      return { name, source, body: parseStarterBundle(name) };
    }
    default:
      return loadFile(source.kind, source.path);
  }
}

// A bare name: the first source the ladder reaches wins, and a second is a
// shadow (ADR 0062).
async function loadName(name: string, ctx: ResolveContext, warnings: Notes): Promise<Loaded> {
  const sources = await sourcesForName(name, ctx);
  const [winner] = sources;
  if (winner === undefined) {
    const places = [
      `bundle-definitions in ${ctx.applistPath}`,
      join(ctx.bundlesDir, `${name}.yaml`),
      'the remote cache',
      STARTER_WHERE,
    ];
    throw new ErrInvalidConfig(
      ctx.applistPath,
      `no bundle named "${name}" in ${places.join(', ')}`,
    );
  }
  const shadow = shadowWarning(name, sources);
  if (shadow !== undefined) {
    warnings.add(shadow);
    warnings.shadows.add(shadow);
  }
  return loadSource(name, winner, ctx);
}

/** A body's target keys and their packages, the envelope left out. */
export function targetEntries(body: BundleBody): [string, unknown][] {
  return Object.entries(body).filter(([key]) => !ENVELOPE.has(key));
}

// One definition's contents. A package keeps its first position, and a pin
// its last value, each by Package identity.
function contentsOf(body: BundleBody, identity: IdentityRule): BundleContents {
  const packages = new Map<string, ContentsPackage>();
  const pins = new Map<string, ContentsPin>();
  const addName = (target: string, key: string, name: string) => {
    const slot = `${key}\0${identity(target, name)}`;
    if (!packages.has(slot)) packages.set(slot, { key, name });
  };
  for (const [target, value] of targetEntries(body)) {
    if (Array.isArray(value)) {
      for (const name of value as string[]) addName(target, target, name);
    } else if ((LABELED_TARGETS as readonly string[]).includes(target)) {
      for (const [id, label] of Object.entries(value as Record<string, string>)) {
        packages.set(`${target}\0${id}`, { key: target, id, name: label });
      }
    } else {
      for (const [leaf, names] of Object.entries(value as Record<string, string[]>)) {
        for (const name of names) addName(target, `${target}.${leaf}`, name);
      }
    }
  }
  for (const [target, entry] of Object.entries(body.pins)) {
    for (const [key, value] of Object.entries(entry)) {
      const nested =
        typeof value === 'string'
          ? [[undefined, key, value] as const]
          : Object.entries(value).map(([name, v]) => [key, name, v] as const);
      for (const [subtype, name, version] of nested) {
        const slot = `${target}\0${subtype ?? ''}\0${identity(target, name)}`;
        pins.set(slot, { target, ...(subtype === undefined ? {} : { subtype }), name, version });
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
    const root = await loadName(ref, ctx, warnings);
    const portable = root.source.kind === 'cache' ? root.source.origin : ref;
    return { root, portable };
  }
  const remote = await ctx.remote.load(ref);
  for (const w of remote.warnings) warnings.add(w);
  const name = bundleFileStem(remote.path);
  const body = parseBundleText(remote.text, remote.path, name);
  const source: BundleSource = { kind: 'cache', path: remote.path, origin: ref };
  return { root: { name, source, body }, portable: ref };
}

/**
 * Resolve a reference through the ladder and read its definition's contents.
 * @throws ErrInvalidConfig when the reference reaches no bundle, or a file
 * fails the schema or names another bundle. Nothing has been written when it
 * throws.
 */
export async function resolveBundle(ref: string, ctx: ResolveContext): Promise<ResolvedBundle> {
  const warnings = new Notes();
  const { root, portable } = await loadReference(ref, ctx, warnings);
  const contents = contentsOf(root.body, identityRuleFor(BUILTIN_PLUGINS));
  return {
    name: root.name,
    source: root.source,
    ...(portable === undefined ? {} : { portable }),
    body: root.body,
    contents,
    warnings: [...warnings],
    shadows: [...warnings.shadows],
  };
}
