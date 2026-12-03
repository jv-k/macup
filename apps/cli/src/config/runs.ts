/**
 * The run record: what an update run is about to change, written before the
 * batch so `macup undo --run` can put each package back (#252, ADR 0074).
 *
 * One YAML file per run under `$XDG_STATE_HOME/macup/runs/`, named by the
 * time the run started, holding each package the run will change with its
 * plugin, kind, name and the version it had. macup keeps the last
 * {@link RUNS_KEPT}. It is state, not config: observed fact about one machine,
 * never committed, so it lives apart from the applist and its backups, and
 * apart from `state.yaml` (#234) too, so neither waits on the other.
 *
 * The record is macup's own file, but it is still read back from disk, so it
 * goes through a zod schema on the way in like every other external input
 * (`docs/CODING_STANDARDS.md`).
 *
 * @module
 */

import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import YAML from 'yaml';
import { z } from 'zod';
import { ErrInvalidConfig } from '../errors';
import { refKey } from '../plugins/operations';
import type { PackageRef, PackageStatus } from '../plugins/types';

/** How many run records macup keeps. The oldest goes when a new one would make more. */
export const RUNS_KEPT = 10;

/** One package an update run was about to change, as the record stores it. */
export interface RunPackage {
  /** The plugin id that updated it, and the one `undo --run` asks to put it back. */
  readonly plugin: string;
  /** @see {@link PackageRef.kind} */
  readonly kind: string;
  /** @see {@link PackageRef.name} */
  readonly name: string;
  /** @see {@link PackageRef.id} */
  readonly id?: string;
  /** The version installed before the run: the one `undo --run` reinstalls. */
  readonly version: string;
}

/** One update run's record. */
export interface RunRecord {
  /** When the run started, as an ISO 8601 UTC timestamp. */
  readonly startedAt: string;
  /** Every package the run was about to change, in the order it planned them. */
  readonly packages: readonly RunPackage[];
}

/** A record read back, with the file it came from so the caller can remove it. */
export interface StoredRun {
  /** Absolute path of the record's file. */
  readonly path: string;
  /** What the file holds. @see {@link RunRecord} */
  readonly record: RunRecord;
}

const RunPackageSchema = z.object({
  plugin: z.string().min(1),
  kind: z.string().min(1),
  name: z.string().min(1),
  id: z.string().optional(),
  version: z.string().min(1),
});

const RunRecordSchema = z.object({
  startedAt: z.string(),
  packages: z.array(RunPackageSchema),
});

// `2026-12-03T10:00:00.000Z` becomes `2026-12-03T10-00-00-000Z.yaml`: no colon,
// which Finder shows as a slash, and names that sort in time order.
const RECORD_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(?:_\d+)?\.yaml$/;

/**
 * Where the run records live: `$XDG_STATE_HOME/macup/runs`, else
 * `~/.local/state/macup/runs`, the XDG default for state.
 */
export function runsDir(env: Readonly<Record<string, string | undefined>>, home: string): string {
  return join(stateDir(env, home), 'runs');
}

/**
 * macup's state directory: `$XDG_STATE_HOME/macup`, else
 * `~/.local/state/macup`. The run records live under it, and so does the log a
 * scheduled run writes (#88).
 */
export function stateDir(env: Readonly<Record<string, string | undefined>>, home: string): string {
  return join(env.XDG_STATE_HOME || join(home, '.local', 'state'), 'macup');
}

/**
 * The run records in one directory. The clock is injected so a test can give
 * each record its own name without waiting.
 */
export class RunStore {
  constructor(
    private readonly dir: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Write a record for a run starting now, then drop the oldest beyond
   * {@link RUNS_KEPT}. Written to a temporary name and renamed, so a reader
   * never sees half a record.
   * @returns the path written.
   */
  async write(packages: readonly RunPackage[]): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    const startedAt = this.now().toISOString();
    const stem = startedAt.replace(/[:.]/g, '-');
    const existing = new Set(await this.names());
    let name = `${stem}.yaml`;
    for (let n = 1; existing.has(name); n++) name = `${stem}_${n}.yaml`;
    const path = join(this.dir, name);
    const record: RunRecord = { startedAt, packages };
    const tmp = `${path}.tmp`;
    await writeFile(tmp, YAML.stringify(record), 'utf8');
    await rename(tmp, path);
    await this.prune();
    return path;
  }

  /**
   * The newest record, or null when there is none.
   * @throws ErrInvalidConfig when the newest file does not satisfy the
   * schema. Falling back to an older one would undo the wrong run.
   */
  async latest(): Promise<StoredRun | null> {
    const newest = (await this.names()).at(-1);
    if (newest === undefined) return null;
    const path = join(this.dir, newest);
    const parsed = RunRecordSchema.safeParse(YAML.parse(await readFile(path, 'utf8')));
    if (!parsed.success) throw new ErrInvalidConfig(path, parsed.error.message);
    return { path, record: parsed.data };
  }

  /** Remove a record once `undo --run` has put its packages back. */
  async remove(run: StoredRun): Promise<void> {
    await unlink(run.path);
  }

  // Record file names, oldest first. A directory not made yet holds none.
  private async names(): Promise<string[]> {
    let entries: string[];
    try {
      entries = await readdir(this.dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    return entries.filter((n) => RECORD_RE.test(n)).sort();
  }

  private async prune(): Promise<void> {
    const names = await this.names();
    for (const name of names.slice(0, Math.max(0, names.length - RUNS_KEPT))) {
      await unlink(join(this.dir, name));
    }
  }
}

/** The ref a recorded package stands for, id included, so `rollback` acts on the package the run updated. */
export function runPackageRef(pkg: RunPackage): PackageRef {
  return { kind: pkg.kind, name: pkg.name, ...(pkg.id !== undefined ? { id: pkg.id } : {}) };
}

/** Hands a run's packages to the record store. The CLI wires it to {@link RunStore.write}. */
export type RecordRun = (packages: readonly RunPackage[]) => Promise<void>;

/** One backend's part of an update run: the refs it will update, and the listing they were selected from. */
export interface UpdateBatch {
  /** The plugin that will update them. */
  readonly pluginId: string;
  /** The refs it will update, after any were held back. */
  readonly refs: readonly PackageRef[];
  /** The listing the plan read, which holds each ref's version before the run. */
  readonly before: readonly PackageStatus[];
}

/**
 * Record what an update run is about to change, before it changes it: each
 * ref with the version its before listing reported, matched by kind and name
 * so a formula and a cask sharing a name keep their own versions (ADR 0035).
 * A ref with no version reported has nothing to go back to, so it is left out.
 * A dry run changes nothing, so it records nothing, and neither does a run
 * with no recorder or nothing to record.
 */
export async function recordUpdateRun(
  record: RecordRun | undefined,
  batches: readonly UpdateBatch[],
  dryRun: boolean,
): Promise<void> {
  if (dryRun || !record) return;
  const packages: RunPackage[] = [];
  for (const { pluginId, refs, before } of batches) {
    const versions = new Map(before.map((s) => [refKey(s.ref), s.installedVersion]));
    for (const ref of refs) {
      const version = versions.get(refKey(ref));
      if (version === undefined) continue;
      packages.push({
        plugin: pluginId,
        kind: ref.kind,
        name: ref.name,
        ...(ref.id !== undefined ? { id: ref.id } : {}),
        version,
      });
    }
  }
  if (packages.length > 0) await record(packages);
}
