/**
 * Doctor section: Cache. What macup keeps under `$XDG_CACHE_HOME/macup`: the
 * remote bundle cache (ADR 0082), how many bundles it holds and how much disk
 * it takes. Reads only, offline, from the env and home the deps carry.
 *
 * @module
 */

import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isCachedBody } from '../../../bundles/remote';
import { bundleCacheDir } from '../../../config/paths';
import { errorMessage } from '../../../plugins/probe';
import type { CheckDeps, CheckResult, Section } from '../report';
import { formatBytes } from './config';

async function bundleCache(dir: string): Promise<CheckResult> {
  let entries: string[];
  try {
    entries = await readdir(dir, { recursive: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { level: 'ok', label: 'Bundles', detail: `${dir} — none yet` };
    }
    // The bundle verbs fall back to this cache offline, so a reader that
    // cannot list it is worth a warning, and never a crash.
    return {
      level: 'warn',
      label: 'Bundles',
      detail: `${dir} — unreadable`,
      detailLines: [errorMessage(err)],
    };
  }
  let bytes = 0;
  for (const rel of entries) {
    try {
      const s = await stat(join(dir, rel));
      if (s.isFile()) bytes += s.size;
    } catch {
      // A vanished entry shouldn't sink the whole check.
    }
  }
  const n = entries.filter(isCachedBody).length;
  return {
    level: 'ok',
    label: 'Bundles',
    detail: `${n} entr${n === 1 ? 'y' : 'ies'}, ${formatBytes(bytes)} (${dir})`,
  };
}

/** Doctor section: the bundle cache's entries and size. */
export async function check(deps: CheckDeps): Promise<Section> {
  return { title: 'Cache', results: [await bundleCache(bundleCacheDir(deps.env, deps.home))] };
}
