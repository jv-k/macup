/**
 * `state.yaml`: what macup observed on this machine about bundles, as against
 * the declared intent in `applist.yaml` (ADR 0080).
 *
 * One versioned document with three record lists: provenance (what macup
 * itself installed), residue (what a back-out could not remove) and the
 * last-known set of each adopted bundle. It is never committed and differs on
 * every machine, so it lives in the state directory beside the run records.
 *
 * Three parts. The reader returns missing, valid or damaged, and never reads a
 * damaged file as empty, because an empty file would drop every last-known set
 * without notice. The writer checks the document with zod and writes it
 * atomically, with no backup. The lock, `state.yaml.lock`, holds the writer's
 * process ID so two bundle verbs cannot interleave a read-modify-write. The
 * pure helpers the bundle verbs share sit below them.
 *
 * @module
 */

import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import YAML, { parseDocument } from 'yaml';
import { z } from 'zod';
import { stateDir } from '../config/runs';
import { formatApplistIssueLines } from '../config/schema';
import { atomicWriteFile } from '../config/store';
import { ErrInvalidConfig, ErrStateLocked } from '../errors';

/** The `state.yaml` format version this build reads and writes. A file declaring a higher one is damaged. */
export const STATE_VERSION = 1;

const PackageRecordSchema = z.object({
  target: z.string().min(1),
  kind: z.string().min(1).optional(),
  name: z.string().min(1),
  // An App Store app's id. A record an older macup wrote has none, and no
  // format bump came with it (ADR 0080, ADR 0090).
  id: z.string().min(1).optional(),
});

const ProvenanceRecordSchema = PackageRecordSchema.extend({ at: z.string().min(1) });

/** Why a back-out left a package behind (ADR 0080, ADR 0099). */
export const RESIDUE_REASONS = [
  'refused',
  'unavailable',
  'disabled',
  'declined-elevation',
  'failed',
] as const;

const ResidueRecordSchema = ProvenanceRecordSchema.extend({
  bundle: z.string().min(1),
  reason: z.enum(RESIDUE_REASONS),
});

const PinRecordSchema = PackageRecordSchema.extend({ version: z.string().min(1) });

const LastKnownSetSchema = z.object({
  // Where the definition came from: the three sources ADR 0062 names, and
  // a starter bundle built into macup (ADR 0095).
  source: z.object({
    kind: z.enum(['inline', 'file', 'cache', 'built-in']),
    origin: z.string().min(1),
  }),
  resolvedAt: z.string().min(1),
  packages: z.array(PackageRecordSchema).default([]),
  pins: z.array(PinRecordSchema).default([]),
});

/** The schema of `state.yaml` (ADR 0080). */
export const StateSchema = z.object({
  // The writer checks the same ceiling the reader does, so macup never
  // writes a file it would read as damaged.
  version: z.number().int().positive().max(STATE_VERSION),
  provenance: z.array(ProvenanceRecordSchema).default([]),
  residue: z.array(ResidueRecordSchema).default([]),
  bundles: z.record(z.string(), LastKnownSetSchema).default({}),
});

/** The whole state document. @see {@link StateSchema} */
export type State = z.infer<typeof StateSchema>;
/** One package as the state file names it: a target, brew's `formula` or `cask` kind, the name the backend lists, and an App Store app's id. */
export type PackageRecord = z.infer<typeof PackageRecordSchema>;
/** A package macup itself installed, and when. It names no bundle (ADR 0080). */
export type ProvenanceRecord = z.infer<typeof ProvenanceRecordSchema>;
/** A package a back-out could not remove, the bundle whose back-out left it, and why. */
export type ResidueRecord = z.infer<typeof ResidueRecordSchema>;
/** One adopted bundle's resolution as of the last `bundle install` or `bundle update`. */
export type LastKnownSet = z.infer<typeof LastKnownSetSchema>;

/** What a read found: no file (read as empty), a valid file, or a damaged one with the reasons. */
export type StateRead =
  | { readonly status: 'missing'; readonly state: State }
  | { readonly status: 'valid'; readonly state: State }
  | { readonly status: 'damaged'; readonly issues: readonly string[] };

/** A read of `state.yaml` and where the file is, to name in an error or a hint. */
export interface StateAt {
  readonly path: string;
  readonly read: StateRead;
}

/** The state of a machine no bundle verb has written to yet. */
export function emptyState(): State {
  return { version: STATE_VERSION, provenance: [], residue: [], bundles: {} };
}

/** Where `state.yaml` lives: in macup's state directory. */
export function statePath(env: Readonly<Record<string, string | undefined>>, home: string): string {
  return join(stateDir(env, home), 'state.yaml');
}

// The migration hook: brings a file written at an older format version up to
// the current one before zod sees it. Version 1 is the first, so nothing is
// older yet and the hook passes the document through. The next format bump
// adds its step here, and the upgraded document reaches the disk at the next
// write (ADR 0080).
function migrate(raw: unknown): unknown {
  return raw;
}

function declaredVersion(raw: unknown): unknown {
  return raw !== null && typeof raw === 'object'
    ? (raw as { version?: unknown }).version
    : undefined;
}

/**
 * Read `state.yaml`. A missing file reads as empty. A file that does not
 * parse, fails the schema, or declares a newer version is damaged, and the
 * result carries the reasons and no state, so no caller can mistake it for an
 * empty one.
 * @throws when the file exists but cannot be read, such as a permissions error.
 */
export async function readState(path: string): Promise<StateRead> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { status: 'missing', state: emptyState() };
    }
    throw err;
  }
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    return { status: 'damaged', issues: doc.errors.map((e) => e.message) };
  }
  const raw = doc.toJS() as unknown;
  const version = declaredVersion(raw);
  if (typeof version === 'number' && version > STATE_VERSION) {
    return {
      status: 'damaged',
      issues: [
        `version ${version} is newer than this macup supports (${STATE_VERSION}); upgrade macup`,
      ],
    };
  }
  const parsed = StateSchema.safeParse(migrate(raw));
  if (!parsed.success) {
    return { status: 'damaged', issues: formatApplistIssueLines(parsed.error) };
  }
  return { status: 'valid', state: parsed.data };
}

// Why no bundle verb writes a damaged state file: a writer never treats it as empty (ADR 0080).
function damagedForWrite(path: string, issues: readonly string[]): ErrInvalidConfig {
  return new ErrInvalidConfig(
    path,
    `state.yaml is damaged, so no bundle verb can write it (${issues.join('; ')}). Run \`macup doctor\`.`,
  );
}

/**
 * The state a read found, for a writer: a missing file's empty state or a
 * valid file's own (ADR 0080).
 * @throws ErrInvalidConfig when the read is damaged: a writer never treats it as empty.
 */
export function writableState({ path, read }: StateAt): State {
  if (read.status === 'damaged') throw damagedForWrite(path, read.issues);
  return read.state;
}

/**
 * Write `state.yaml` atomically. No backup: the file holds no comments, and a
 * lost provenance record makes a back-out remove less, the safe direction
 * (ADR 0080).
 * @throws ErrInvalidConfig when the state fails the schema. Nothing is written.
 */
export async function writeState(path: string, state: State): Promise<void> {
  const parsed = StateSchema.safeParse(state);
  if (!parsed.success) {
    throw new ErrInvalidConfig(
      path,
      `refusing to write an invalid state file; the file on disk is unchanged:\n${formatApplistIssueLines(parsed.error).join('\n')}`,
    );
  }
  await mkdir(dirname(path), { recursive: true });
  await atomicWriteFile(path, YAML.stringify(parsed.data));
}

/** The process facts the lock depends on, injected so a test can fake them. */
export interface StateLockDeps {
  /** This process's ID, written into the lock. */
  readonly pid?: number;
  /** Whether a process with this ID is running. */
  readonly isAlive?: (pid: number) => boolean;
}

/** A held state lock. */
export interface StateLock {
  /** The lock file. */
  readonly path: string;
  /** Give the lock up. Leaves a lock that another process has since taken over. */
  release(): Promise<void>;
}

// Signal 0 checks that a process exists without touching it. EPERM means it
// exists under another user, which still holds the lock.
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function readHolder(lockPath: string): Promise<number | undefined> {
  try {
    const pid = Number.parseInt(await readFile(lockPath, 'utf8'), 10);
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

// The lock appears with the process ID already in it: the ID goes into a
// file of this process's own, and a hard link puts that file at the lock path,
// failing if a lock is there. Creating the lock and then writing the ID would
// let another process read an empty lock in between, call it stale and take it.
async function createLock(lockPath: string, pid: number): Promise<boolean> {
  const own = `${lockPath}.${pid}`;
  await writeFile(own, String(pid), 'utf8');
  try {
    await link(own, lockPath);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw err;
  } finally {
    await unlink(own);
  }
}

/**
 * Take `state.yaml.lock` for a read-modify-write of `state.yaml`. A lock whose
 * process has ended, or that names no process, is stale and is taken over.
 * @throws ErrStateLocked when a live process holds the lock.
 */
export async function takeStateLock(
  statePath: string,
  deps: StateLockDeps = {},
): Promise<StateLock> {
  const pid = deps.pid ?? process.pid;
  const isAlive = deps.isAlive ?? processAlive;
  const lockPath = `${statePath}.lock`;
  await mkdir(dirname(lockPath), { recursive: true });
  // Two tries: the first finds a stale lock and clears it, the second claims
  // the path. A process that claims it in between wins, and this one stops.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await createLock(lockPath, pid)) {
      return {
        path: lockPath,
        release: async () => {
          if ((await readHolder(lockPath)) === pid) await unlink(lockPath);
        },
      };
    }
    const holder = await readHolder(lockPath);
    if (holder !== undefined && isAlive(holder)) throw new ErrStateLocked(lockPath, holder);
    await unlink(lockPath).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOENT') throw err;
    });
  }
  throw new ErrStateLocked(lockPath, await readHolder(lockPath));
}

/**
 * Maps a package name under a target to the package it denotes: the plugin's
 * `packageIdentity` rule, or the name itself (ADR 0074). The helpers below
 * compare packages through it, never through the text of the name.
 */
export type IdentityRule = (target: string, name: string) => string;

/**
 * Whether two records name one package, whichever spelling each side used.
 * When both carry an id (an App Store app), the same target and id make one
 * package, whatever each is labelled (ADR 0090). Otherwise, as for a record an
 * older macup wrote with no id: same target, same kind (a brew formula and
 * cask sharing a name are two packages, ADR 0035), same identity.
 */
export function samePackage(a: PackageRecord, b: PackageRecord, identity: IdentityRule): boolean {
  if (a.target !== b.target) return false;
  if (a.id !== undefined && b.id !== undefined) return a.id === b.id;
  return a.kind === b.kind && identity(a.target, a.name) === identity(b.target, b.name);
}

/** Whether macup installed this package, by identity. */
export function hasProvenance(state: State, pkg: PackageRecord, identity: IdentityRule): boolean {
  return state.provenance.some((record) => samePackage(record, pkg, identity));
}

/** Record that macup installed a package. A package already recorded keeps its first record. */
export function addProvenance(
  state: State,
  record: ProvenanceRecord,
  identity: IdentityRule,
): State {
  if (hasProvenance(state, record, identity)) return state;
  return { ...state, provenance: [...state.provenance, record] };
}

/** Forget that macup installed a package, as a back-out does once the package is gone. */
export function dropProvenance(state: State, pkg: PackageRecord, identity: IdentityRule): State {
  return {
    ...state,
    provenance: state.provenance.filter((r) => !samePackage(r, pkg, identity)),
  };
}

/** Record residue. It replaces an earlier record for the same package from the same bundle. */
export function addResidue(state: State, record: ResidueRecord, identity: IdentityRule): State {
  const others = state.residue.filter(
    (r) => !(r.bundle === record.bundle && samePackage(r, record, identity)),
  );
  return { ...state, residue: [...others, record] };
}

/** Clear every residue record for a package: it is gone, or something claims it again (ADR 0080). */
export function clearResidue(state: State, pkg: PackageRecord, identity: IdentityRule): State {
  return { ...state, residue: state.residue.filter((r) => !samePackage(r, pkg, identity)) };
}

/**
 * Set a bundle's last-known set, keyed by the portable identity `bundles:`
 * records. Takes no package identity rule, because it compares no packages.
 */
export function setLastKnown(state: State, bundle: string, set: LastKnownSet): State {
  return { ...state, bundles: { ...state.bundles, [bundle]: set } };
}

/** Delete a bundle's last-known set, as `bundle uninstall` does. */
export function deleteLastKnown(state: State, bundle: string): State {
  const { [bundle]: _dropped, ...rest } = state.bundles;
  return { ...state, bundles: rest };
}
