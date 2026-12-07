/**
 * Every bundle a bare name can reach, the operation behind `bundle list` and
 * the shells' name completion (ADR 0062, ADR 0082 decision 9).
 *
 * The ladder's bare-name rungs are the inline bodies under
 * `bundle-definitions:`, the `.yaml` files in the bundles directory, the
 * cached remotes, and the starter bundles built into macup (ADR 0095). Each definition is one entry, and an entry that a nearer
 * rung answers first is marked shadowed. The read is offline and starts no
 * subprocess. Nothing here prints (ADR 0054).
 *
 * @module
 */

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { cachedRemotes } from './remote';
import {
  type BundleSource,
  type CachedRemote,
  bundleFileStem,
  lookupName,
  nullRemoteSource,
  parseBundleText,
  starterBundleText,
} from './resolve';
import type { BundleBody } from './schema';
import { STARTER_BUNDLES } from './starter';

/** One definition a bare name reaches. */
export interface CatalogEntry {
  /** The name it answers to. */
  readonly name: string;
  /** Where it is defined: inline, a file, the cache with its origin, or built in. */
  readonly source: BundleSource;
  /** True when a nearer rung of the ladder answers the same name (ADR 0062). */
  readonly shadowed: boolean;
  /** True when the applist's `bundles:` adopts this definition. */
  readonly adopted: boolean;
  /** Its `extends` entries, when it parses. */
  readonly extends?: readonly string[];
  /** Its description, when it parses and has one. */
  readonly description?: string;
  /** Why it does not parse. The entry is still listed, since the name still reaches it. */
  readonly problem?: string;
}

/** What {@link listBundles} reads. */
export interface CatalogInput {
  /** The inline bodies under `bundle-definitions:`. */
  readonly definitions: Readonly<Record<string, BundleBody>>;
  /** The applist that holds them. */
  readonly applistPath: string;
  /** The references under `bundles:`, as the applist records them. */
  readonly adopted: readonly string[];
  /** The bundles directory. */
  readonly bundlesDir: string;
  /** The remote cache. */
  readonly cacheDir: string;
}

// The `.yaml` files a bare name finds in the bundles directory. A `.yml`
// file is reachable by its path only, since resolve looks for `<name>.yaml`.
async function fileNames(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isFile() && e.name.endsWith('.yaml'))
      .map((e) => bundleFileStem(e.name));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

async function envelopeOf(
  name: string,
  source: BundleSource,
  definitions: CatalogInput['definitions'],
): Promise<Pick<CatalogEntry, 'extends' | 'description' | 'problem'>> {
  try {
    const body =
      source.kind === 'inline'
        ? (definitions[name] as BundleBody)
        : source.kind === 'built-in'
          ? parseBundleText(starterBundleText(name), "macup's starter bundles", name)
          : parseBundleText(await readFile(source.path, 'utf8'), source.path, name);
    return {
      extends: body.extends,
      ...(body.description === undefined ? {} : { description: body.description }),
    };
  } catch (err) {
    return { problem: (err as Error).message };
  }
}

// The definition that wins a name is adopted by that bare name, wherever it
// lives. A cached remote is also adopted by its origin, which is how
// `bundles:` records a name only the cache answers (ADR 0062).
function isAdopted(name: string, source: BundleSource, winner: boolean, adopted: Set<string>) {
  if (winner && adopted.has(name)) return true;
  return source.kind === 'cache' && adopted.has(source.origin);
}

/**
 * Every definition a bare name reaches, sorted by name and then in ladder
 * order, so the entry that wins a name comes first.
 * @throws Error when the bundles directory or the cache exists and cannot be read.
 */
export async function listBundles(input: CatalogInput): Promise<CatalogEntry[]> {
  const cached = await cachedRemotes(input.cacheDir);
  const names = new Set([
    ...Object.keys(input.definitions),
    ...(await fileNames(input.bundlesDir)),
    ...cached.map((hit) => bundleFileStem(hit.path)),
    ...Object.keys(STARTER_BUNDLES),
  ]);
  const remote = {
    ...nullRemoteSource,
    cached: async (name: string): Promise<CachedRemote[]> =>
      cached.filter((hit) => bundleFileStem(hit.path) === name),
  };
  const adopted = new Set(input.adopted);
  const entries: CatalogEntry[] = [];
  for (const name of [...names].sort()) {
    const { sources } = await lookupName(name, { ...input, remote });
    for (const [i, source] of sources.entries()) {
      entries.push({
        name,
        source,
        shadowed: i > 0,
        adopted: isAdopted(name, source, i === 0, adopted),
        ...(await envelopeOf(name, source, input.definitions)),
      });
    }
  }
  return entries;
}

/** Each name the catalog holds, once, in order: what `bundle list --names` prints. */
export function catalogNames(entries: readonly CatalogEntry[]): string[] {
  return [...new Set(entries.map((e) => e.name))];
}
