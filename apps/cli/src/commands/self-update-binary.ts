/**
 * The half of `macup self-update` that replaces a release binary in place
 * (issue #34, ADR 0069).
 *
 * It applies only to the compiled binary when no package manager owns it: a
 * file someone downloaded from the releases page. Every other copy is upgraded
 * by its package manager (`self-update.ts`).
 *
 * The swap is built so that a failure leaves the old binary where it was. The
 * new file is downloaded beside the target, checked against the release's
 * `checksums.txt`, and run once before it replaces anything. The old binary is
 * moved aside, not deleted, until the new one has run from the final path, and
 * it is moved back when that run fails.
 *
 * Downloads go through the ExecRunner with `curl`, so `--debug` and `--log`
 * show them and the tests replay them with no network.
 *
 * @module
 */

import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, chmod, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import semver from 'semver';
import { z } from 'zod';
import { ErrSelfUpdate } from '../errors';
import { boundedFailureMessage, safeParseJson } from '../plugins/helpers';
import type { ExecResult, ExecRunner } from '../plugins/types';

/** The GitHub endpoint that describes the newest release. `MACUP_RELEASES_URL` replaces it. */
export const DEFAULT_RELEASES_URL = 'https://api.github.com/repos/jv-k/macup/releases/latest';

const CHECKSUMS = 'checksums.txt';

const Release = z.object({
  tag_name: z.string(),
  assets: z.array(z.object({ name: z.string(), browser_download_url: z.string() })),
});

/** What {@link updateBinary} reads, injected so the swap is testable in a temp directory. */
export interface BinaryUpdateDeps {
  readonly exec: ExecRunner;
  readonly signal: AbortSignal;
  /** The resolved path of the running binary, which is the file to replace. */
  readonly target: string;
  /** The running version. */
  readonly currentVersion: string;
  /** `process.arch`, which names the release asset. */
  readonly arch: string;
  /** Read for `MACUP_RELEASES_URL`. */
  readonly env: NodeJS.ProcessEnv;
}

/** What a binary update found or did. */
export interface BinaryUpdateResult {
  readonly status: 'current' | 'available' | 'updated';
  readonly current: string;
  readonly latest: string;
}

/** The release asset for a CPU architecture, as `apps/cli/scripts/build-binary.ts` names it. */
export function binaryAssetName(arch: string): string {
  return `macup-darwin-${arch}`;
}

/** The URL the newest release is read from. */
export function releasesUrl(env: NodeJS.ProcessEnv): string {
  return env.MACUP_RELEASES_URL || DEFAULT_RELEASES_URL;
}

/** The commands a real binary update starts first, for `--dry-run`. The downloads that follow depend on the release, so they are described, not listed. */
export function binaryDryRun(deps: Pick<BinaryUpdateDeps, 'target' | 'arch' | 'env'>): string[] {
  return [
    `curl -fsSL ${releasesUrl(deps.env)}`,
    `replace ${deps.target} with the ${binaryAssetName(deps.arch)} of the latest release, after a checksum check`,
  ];
}

/**
 * The SHA-256 a `checksums.txt` lists for one file, or undefined when it lists
 * none. Lines are `<hex>  <name>`, the `shasum -a 256` format the release
 * workflow writes.
 */
export function expectedChecksum(checksums: string, name: string): string | undefined {
  for (const line of checksums.split('\n')) {
    const [hash, file] = line.trim().split(/\s+/);
    if (hash && file?.replace(/^\*/, '') === name && /^[0-9a-f]{64}$/i.test(hash)) {
      return hash.toLowerCase();
    }
  }
  return undefined;
}

async function curl(
  deps: BinaryUpdateDeps,
  args: readonly string[],
  what: string,
): Promise<ExecResult> {
  const result = await deps.exec.run('curl', ['-fsSL', ...args], {
    signal: deps.signal,
    kind: 'query',
  });
  if (result.exitCode !== 0) {
    throw new ErrSelfUpdate(`Could not download ${what}.\n${boundedFailureMessage(result)}`);
  }
  return result;
}

// Runs a candidate binary once. A wrong architecture, a broken signature or a
// truncated file all fail here, before or after the swap, with the old binary
// still on disk.
async function reportsVersion(
  deps: BinaryUpdateDeps,
  path: string,
  version: string,
): Promise<boolean> {
  const result = await deps.exec.run(path, ['--version'], { signal: deps.signal, kind: 'check' });
  return result.exitCode === 0 && result.stdout.includes(version);
}

/**
 * Replace the running release binary with the newest one.
 * @throws {@link ErrSelfUpdate} when the release cannot be read, has no binary for this CPU, fails its checksum, does not run, or the target directory is not writable. The old binary is in place after every one of these.
 */
export async function updateBinary(
  deps: BinaryUpdateDeps,
  opts: { readonly check?: boolean } = {},
): Promise<BinaryUpdateResult> {
  const url = releasesUrl(deps.env);
  const release = Release.safeParse(
    safeParseJson<unknown>((await curl(deps, [url], `the latest release from ${url}`)).stdout),
  );
  const latest = release.success ? release.data.tag_name.replace(/^v/, '') : undefined;
  if (!release.success || !latest || !semver.valid(latest)) {
    throw new ErrSelfUpdate(`Could not read the latest macup release from ${url}.`);
  }

  const current = deps.currentVersion;
  if (!semver.gt(latest, current)) return { status: 'current', current, latest };
  if (opts.check) return { status: 'available', current, latest };

  const assetName = binaryAssetName(deps.arch);
  const urlOf = (name: string) =>
    release.data.assets.find((a) => a.name === name)?.browser_download_url;
  const assetUrl = urlOf(assetName);
  const checksumsUrl = urlOf(CHECKSUMS);
  if (!assetUrl || !checksumsUrl) {
    throw new ErrSelfUpdate(
      `Release ${latest} has no ${assetUrl ? CHECKSUMS : assetName}, so macup cannot update this binary.`,
    );
  }

  const directory = dirname(deps.target);
  try {
    await access(directory, constants.W_OK);
  } catch {
    throw new ErrSelfUpdate(
      `macup cannot write to ${directory}, so it cannot replace ${deps.target}.\nMove the binary to a directory you own, or download ${latest} by hand.`,
    );
  }

  // Beside the target, so the rename below stays on one filesystem and is atomic.
  const fresh = `${deps.target}.download`;
  const previous = `${deps.target}.previous`;
  try {
    await curl(deps, ['-o', fresh, assetUrl], `${assetName} ${latest}`);
    const checksums = (await curl(deps, [checksumsUrl], `${CHECKSUMS} for ${latest}`)).stdout;
    const expected = expectedChecksum(checksums, assetName);
    if (!expected) {
      throw new ErrSelfUpdate(`${CHECKSUMS} for ${latest} does not list ${assetName}.`);
    }
    const actual = createHash('sha256')
      .update(await readFile(fresh))
      .digest('hex');
    if (actual !== expected) {
      throw new ErrSelfUpdate(
        `The downloaded ${assetName} does not match its checksum, so macup is still ${current}.\nexpected ${expected}\nactual   ${actual}`,
      );
    }
    await chmod(fresh, 0o755);
    if (!(await reportsVersion(deps, fresh, latest))) {
      throw new ErrSelfUpdate(
        `The downloaded ${assetName} did not run as macup ${latest}, so macup is still ${current}.`,
      );
    }
  } catch (err) {
    await rm(fresh, { force: true });
    throw err;
  }

  await rm(previous, { force: true });
  await rename(deps.target, previous);
  let swapped = false;
  try {
    await rename(fresh, deps.target);
    swapped = await reportsVersion(deps, deps.target, latest);
  } catch {
    // Any failure here is a failed swap, and is rolled back below.
  }
  if (!swapped) {
    // The old binary returns to its path whatever went wrong.
    await rm(deps.target, { force: true });
    await rename(previous, deps.target);
    await rm(fresh, { force: true });
    throw new ErrSelfUpdate(
      `The new binary did not run from ${deps.target}, so macup put ${current} back.`,
    );
  }
  await rm(previous, { force: true });
  return { status: 'updated', current, latest };
}
