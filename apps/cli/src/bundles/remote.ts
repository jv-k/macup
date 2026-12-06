/**
 * The real {@link RemoteSource}: remote bundles fetched with `curl` through
 * the `ExecRunner` and kept in a cache (ADR 0082).
 *
 * A URL is fetched as given. A GitHub spec `owner/repo/path` is the raw file
 * at the repository's default branch. The cache lives at
 * `$XDG_CACHE_HOME/macup/bundles`: a spec under `github/<owner>/<repo>/`, a
 * URL under `url/<host>/`. A body reaches the cache only after it passes the
 * bundle schema, so the cache never holds a file that fails resolve. Beside
 * each body, an origin file holds the reference it was fetched from as given,
 * because the layout keeps no URL scheme (#400).
 *
 * A cache hit is used as it is. Only the bundle verbs fetch on a miss
 * (decision 5), a refresh always fetches (ADR 0063), and a dry run never
 * fetches or writes (decision 6). A failed fetch falls back to the cache with
 * a warning, and with no cache entry it is a config error. There are no shell
 * hooks and no signing: the preview shows the resolved list before any
 * install, which is the trust step (ADR 0057).
 *
 * @module
 */

import { mkdir, readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { atomicWriteFile } from '../config/store';
import { ErrInvalidConfig } from '../errors';
import { boundedFailureMessage } from '../plugins/helpers';
import type { ExecRunner } from '../plugins/types';
import {
  BUNDLE_FILE_EXT,
  type CachedRemote,
  type NameContext,
  type RemoteBody,
  type RemoteSource,
  bundleFileStem,
  checkExtends,
  classifyReference,
  lookupName,
  parseBundleText,
} from './resolve';

const SPEC_FORM = 'a GitHub spec is owner/repo/path, such as jv-k/bundles/base';

/** How a remote source reaches the network and the cache. */
export interface RemoteOptions {
  /** The runner `curl` goes through. */
  readonly exec: ExecRunner;
  /** The cache root. @see bundleCacheDir in `config/paths.ts` */
  readonly cacheDir: string;
  /** Cancels a fetch. */
  readonly signal?: AbortSignal;
  /** Fetch nothing and write nothing (ADR 0082 decision 6). */
  readonly dryRun?: boolean;
  /** Fetch even when the cache has the body (ADR 0063). */
  readonly refresh?: boolean;
  /** Read the cache only. Every verb but the bundle verbs resolves offline (ADR 0082 decision 5). */
  readonly offline?: boolean;
}

const isUrl = (ref: string) => classifyReference(ref) === 'url';

function parseSpec(spec: string): { owner: string; repo: string; file: string } {
  const [owner, repo, ...rest] = spec.split('/');
  const segments = [owner, repo, ...rest];
  if (rest.length === 0 || segments.some((s) => !s || s === '.' || s === '..')) {
    throw new ErrInvalidConfig(spec, `not a GitHub spec: ${SPEC_FORM}`);
  }
  const path = rest.join('/');
  return {
    owner: owner as string,
    repo: repo as string,
    file: BUNDLE_FILE_EXT.test(path) ? path : `${path}.yaml`,
  };
}

function parseUrl(ref: string): URL {
  try {
    return new URL(ref);
  } catch {
    throw new ErrInvalidConfig(ref, 'not a valid URL');
  }
}

/**
 * The URL a remote reference is fetched from. A GitHub spec maps to
 * `https://raw.githubusercontent.com/<owner>/<repo>/HEAD/<path>.yaml`, and
 * `.yaml` is not added twice.
 * @throws ErrInvalidConfig when a spec has no path.
 */
export function remoteUrl(ref: string): string {
  if (isUrl(ref)) return ref;
  const { owner, repo, file } = parseSpec(ref);
  return `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${file}`;
}

/**
 * Where a remote reference is cached: `github/<owner>/<repo>/<path>.yaml` for
 * a spec, `url/<host>/<path>` for a URL.
 * @throws ErrInvalidConfig when the reference is malformed or would land outside the cache.
 */
export function remoteCachePath(ref: string, cacheDir: string): string {
  let path: string;
  if (isUrl(ref)) {
    const url = parseUrl(ref);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length === 0) throw new ErrInvalidConfig(ref, 'a bundle URL must name a file');
    path = join(cacheDir, 'url', url.host, ...parts);
  } else {
    const { owner, repo, file } = parseSpec(ref);
    path = join(cacheDir, 'github', owner, repo, file);
  }
  if (!resolve(path).startsWith(resolve(cacheDir) + sep)) {
    throw new ErrInvalidConfig(ref, 'the reference would be cached outside the cache directory');
  }
  return path;
}

/** The `curl` arguments for a fetch (ADR 0082 decision 4). */
function curlArgs(url: string): string[] {
  return ['-fsSL', '--max-time', '20', url];
}

/** The line a dry run shows for the fetch it did not make. */
function dryRunLine(url: string): string {
  return `[dry-run] curl ${curlArgs(url).join(' ')}`;
}

async function readCached(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new ErrInvalidConfig(path, `cannot read the cached bundle: ${(err as Error).message}`);
  }
}

/** A remote body and whether this call fetched it. */
interface Obtained extends RemoteBody {
  readonly fetched: boolean;
}

async function obtain(ref: string, opts: RemoteOptions): Promise<Obtained> {
  const url = remoteUrl(ref);
  const path = remoteCachePath(ref, opts.cacheDir);
  const cached = await readCached(path);
  const mayFetch = !opts.dryRun && !opts.offline;
  if (cached !== undefined && (!opts.refresh || !mayFetch)) {
    return { path, text: cached, warnings: [], fetched: false };
  }
  if (!mayFetch) {
    const hint = `Run \`macup bundle fetch ${ref}\` first.`;
    throw new ErrInvalidConfig(
      ref,
      opts.dryRun
        ? `not cached, and a dry run fetches nothing:\n${dryRunLine(url)}\n${hint}`
        : `not cached, and only the bundle verbs fetch. ${hint}`,
    );
  }
  if (!opts.exec.onPath('curl')) {
    throw new ErrInvalidConfig(ref, 'curl is not on PATH, so a remote bundle cannot be fetched');
  }
  const result = await opts.exec.run('curl', curlArgs(url), {
    kind: 'query',
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  if (result.exitCode !== 0) {
    const why = boundedFailureMessage(result);
    if (cached === undefined) throw new ErrInvalidConfig(ref, `could not fetch ${url}: ${why}`);
    return {
      path,
      text: cached,
      warnings: [`could not fetch ${ref} (${why}); using the cached copy at ${path}`],
      fetched: false,
    };
  }
  // Validate before the write, so the cache never holds a body that fails resolve.
  const name = bundleFileStem(path);
  checkExtends(parseBundleText(result.stdout, url, name), name, 'cache', url);
  await mkdir(dirname(path), { recursive: true });
  await atomicWriteFile(path, result.stdout);
  await atomicWriteFile(originFile(path), `${ref}\n`);
  return { path, text: result.stdout, warnings: [], fetched: true };
}

/** The file beside a cache entry that holds the reference it was fetched from (#400). */
const originFile = (path: string): string => `${path}.origin`;

// A cache path back to the reference it was fetched from: the entry's origin
// file, which keeps the URL's scheme and extension as given. An entry cached
// before origin files existed falls back to its path, which keeps no scheme,
// so https stands in for it.
async function originOf(cacheDir: string, rel: string): Promise<string> {
  const recorded = originFile(join(cacheDir, rel));
  try {
    return (await readFile(recorded, 'utf8')).trim();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new ErrInvalidConfig(
        recorded,
        `cannot read the cached bundle's origin: ${(err as Error).message}`,
      );
    }
  }
  const [root, ...rest] = rel.split(sep);
  const tail = rest.join('/');
  return root === 'github' ? tail.replace(/\.ya?ml$/, '') : `https://${tail}`;
}

/** Whether `rel`, a path under the cache root, is a cached bundle body rather than its origin file or a stray. */
export function isCachedBody(rel: string): boolean {
  return (
    BUNDLE_FILE_EXT.test(rel) && (rel.startsWith(`github${sep}`) || rel.startsWith(`url${sep}`))
  );
}

/**
 * Every bundle in the cache, with the reference it was fetched from, in
 * sorted path order. Sorted path order decides between two origins with one
 * stem (ADR 0082 decision 13).
 * @throws ErrInvalidConfig when the cache directory, or an entry's origin
 * file, exists and cannot be read.
 */
export async function cachedRemotes(cacheDir: string): Promise<CachedRemote[]> {
  let entries: string[];
  try {
    entries = await readdir(cacheDir, { recursive: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new ErrInvalidConfig(cacheDir, `cannot read the bundle cache: ${(err as Error).message}`);
  }
  const bodies = entries.filter(isCachedBody).sort();
  return Promise.all(
    bodies.map(async (rel) => ({
      path: join(cacheDir, rel),
      origin: await originOf(cacheDir, rel),
    })),
  );
}

async function cachedNamed(cacheDir: string, name: string): Promise<CachedRemote[]> {
  return (await cachedRemotes(cacheDir)).filter((hit) => bundleFileStem(hit.path) === name);
}

/**
 * The remote source a resolve reads through: the cache, and `curl` on a miss
 * or a refresh unless `dryRun` or `offline` forbids it.
 */
export function createRemoteSource(opts: RemoteOptions): RemoteSource {
  return {
    /** @throws ErrInvalidConfig when the body is neither cached nor fetchable, or fails the schema. */
    load: async (ref) => {
      const { fetched: _fetched, ...body } = await obtain(ref, opts);
      return body;
    },
    cached: (name) => cachedNamed(opts.cacheDir, name),
  };
}

/** What `bundle fetch` did for one reference. */
export interface FetchResult {
  /** The cache file. */
  readonly path: string;
  /** False on a cache hit, a fallback to the cache, or a dry run. */
  readonly fetched: boolean;
  /** The shadow the cached bundle takes part in, when its name has more than one source (ADR 0062). */
  readonly shadow?: string;
  /** Under a dry run, the fetch that would have run. */
  readonly planned?: string;
  /** Such as a failed refresh that kept the cached copy. */
  readonly warnings: readonly string[];
}

/** What {@link fetchBundle} reads: the remote options, and the ladder's bare-name rungs for the shadow. */
export type FetchDeps = Omit<RemoteOptions, 'refresh' | 'offline'> & Omit<NameContext, 'remote'>;

/**
 * Fetch a URL or GitHub spec into the cache, the operation behind
 * `bundle fetch`. A cache hit fetches nothing unless `refresh` is set.
 * @throws ErrInvalidConfig when the reference is malformed, the fetch fails
 * with no cache entry, or the body fails the schema.
 */
export async function fetchBundle(
  ref: string,
  options: { readonly refresh?: boolean },
  deps: FetchDeps,
): Promise<FetchResult> {
  const path = remoteCachePath(ref, deps.cacheDir);
  // A dry run plans the fetch a real run would make: none on a cache hit
  // without a refresh, which reads the cache as a real run does.
  if (deps.dryRun && (options.refresh || (await readCached(path)) === undefined)) {
    return { path, fetched: false, planned: dryRunLine(remoteUrl(ref)), warnings: [] };
  }
  const remoteOpts = { ...deps, refresh: options.refresh ?? false };
  const got = await obtain(ref, remoteOpts);
  const { shadow } = await lookupName(bundleFileStem(path), {
    ...deps,
    remote: createRemoteSource(remoteOpts),
  });
  return {
    path,
    fetched: got.fetched,
    ...(shadow === undefined ? {} : { shadow }),
    warnings: got.warnings,
  };
}
