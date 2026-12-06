import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isCompiledBinary, runSelfUpdate } from '../../../src/commands/self-update';
import {
  type BinaryUpdateDeps,
  DEFAULT_RELEASES_URL,
  expectedChecksum,
  updateBinary,
} from '../../../src/commands/self-update-binary';
import { ErrSelfUpdate } from '../../../src/errors';
import type { ExecResult, ExecRunner } from '../../../src/plugins/types';
import { RecordingRunner } from '../../fixtures/recording-runner';

const ASSET = 'macup-darwin-arm64';
const ASSET_URL = `https://example.test/download/v1.0.1/${ASSET}`;
const SUMS_URL = 'https://example.test/download/v1.0.1/checksums.txt';
const OLD = 'old binary 1.0.0';
const NEW = Buffer.from('new binary 1.0.1');
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

const ok = (stdout = ''): ExecResult => ({ stdout, stderr: '', exitCode: 0 });
const fail = (stderr: string): ExecResult => ({ stdout: '', stderr, exitCode: 22 });

interface FakeRelease {
  /** The release JSON, or a failure for the request. */
  release?: unknown | ExecResult;
  /** Bytes `curl -o` writes for the asset. */
  binary?: Buffer;
  checksums?: string;
  /** What `<path> --version` answers; default: every candidate runs as 1.0.1. */
  version?: (path: string) => ExecResult;
  releasesUrl?: string;
  onPath?: boolean;
}

/**
 * Stands in for curl and for the candidate binary. Unlike the fixture runner it
 * has a side effect: `curl -o <file>` writes the file, because the swap under
 * test reads it back from disk.
 */
class ReleaseRunner implements ExecRunner {
  constructor(private readonly fake: FakeRelease) {}

  async run(cmd: string, args: readonly string[]): Promise<ExecResult> {
    if (cmd === 'curl') {
      const url = args.at(-1);
      if (url === (this.fake.releasesUrl ?? DEFAULT_RELEASES_URL)) {
        const release = this.fake.release ?? defaultRelease();
        return isResult(release) ? release : ok(JSON.stringify(release));
      }
      if (url === ASSET_URL) {
        await writeFile(args[args.indexOf('-o') + 1] as string, this.fake.binary ?? NEW);
        return ok();
      }
      if (url === SUMS_URL) return ok(this.fake.checksums ?? `${sha(NEW)}  ${ASSET}\n`);
    }
    if (args[0] === '--version') return (this.fake.version ?? (() => ok('macup v1.0.1')))(cmd);
    throw new Error(`unexpected call: ${cmd} ${args.join(' ')}`);
  }

  onPath(): boolean {
    return this.fake.onPath ?? true;
  }
}

function isResult(value: unknown): value is ExecResult {
  return typeof value === 'object' && value !== null && 'exitCode' in value;
}

function defaultRelease(tag = 'v1.0.1') {
  return {
    tag_name: tag,
    assets: [
      { name: ASSET, browser_download_url: ASSET_URL },
      { name: 'macup-darwin-x64', browser_download_url: 'https://example.test/x64' },
      { name: 'checksums.txt', browser_download_url: SUMS_URL },
    ],
  };
}

let dir: string;
let target: string;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'macup-binary-')));
  target = join(dir, 'macup');
  await writeFile(target, OLD, { mode: 0o755 });
});

afterEach(async () => {
  await chmod(dir, 0o755);
  await rm(dir, { recursive: true, force: true });
});

function harness(fake: FakeRelease = {}, env: NodeJS.ProcessEnv = {}) {
  const exec = new RecordingRunner(new ReleaseRunner(fake));
  const deps: BinaryUpdateDeps = {
    exec,
    signal: new AbortController().signal,
    target,
    currentVersion: '1.0.0',
    arch: 'arm64',
    env,
  };
  return { exec, deps };
}

/** Asserts the update failed and that the old binary is exactly where it was, with nothing left beside it. */
async function expectRolledBack(fake: FakeRelease): Promise<ErrSelfUpdate> {
  const { deps } = harness(fake);
  const err = await updateBinary(deps).catch((e) => e);

  expect(err).toBeInstanceOf(ErrSelfUpdate);
  expect(err.exitCode).toBe(1);
  expect(await readFile(target, 'utf8')).toBe(OLD);
  expect(await readdir(dir)).toEqual(['macup']);
  return err;
}

describe('updateBinary', () => {
  it('replaces the binary with the release asset for this CPU', async () => {
    const { deps, exec } = harness();

    expect(await updateBinary(deps)).toEqual({
      status: 'updated',
      current: '1.0.0',
      latest: '1.0.1',
    });
    expect(await readFile(target)).toEqual(NEW);
    expect((await stat(target)).mode & 0o111).not.toBe(0);
    // No download and no backup is left behind.
    expect(await readdir(dir)).toEqual(['macup']);
    // The candidate runs once before the swap and once from the final path.
    expect(exec.calls).toEqual([
      `curl -fsSL ${DEFAULT_RELEASES_URL}`,
      `curl -fsSL -o ${target}.download ${ASSET_URL}`,
      `curl -fsSL ${SUMS_URL}`,
      `${target}.download --version`,
      `${target} --version`,
    ]);
  });

  it('downloads nothing when the release is not newer', async () => {
    const { deps, exec } = harness({ release: defaultRelease('v1.0.0') });

    expect(await updateBinary(deps)).toMatchObject({ status: 'current', latest: '1.0.0' });
    expect(exec.calls).toHaveLength(1);
    expect(await readFile(target, 'utf8')).toBe(OLD);
  });

  it('reports a newer release under check and downloads nothing', async () => {
    const { deps, exec } = harness();

    expect(await updateBinary(deps, { check: true })).toMatchObject({
      status: 'available',
      latest: '1.0.1',
    });
    expect(exec.calls).toHaveLength(1);
    expect(await readFile(target, 'utf8')).toBe(OLD);
  });

  it('reads the release from MACUP_RELEASES_URL when it is set', async () => {
    const releasesUrl = 'file:///tmp/latest.json';
    const { deps, exec } = harness({ releasesUrl }, { MACUP_RELEASES_URL: releasesUrl });

    expect(await updateBinary(deps, { check: true })).toMatchObject({ status: 'available' });
    expect(exec.calls).toEqual([`curl -fsSL ${releasesUrl}`]);
  });

  describe('leaves the old binary in place', () => {
    it('when the release cannot be fetched', async () => {
      const err = await expectRolledBack({ release: fail('curl: (22) 403 rate limit') });
      expect(err.message).toContain('rate limit');
    });

    it('when the release answer is not a release', async () => {
      const err = await expectRolledBack({ release: { message: 'Not Found' } });
      expect(err.message).toContain('Could not read the latest macup release');
    });

    it('when the release has no binary for this CPU', async () => {
      const release = defaultRelease();
      release.assets = release.assets.filter((a) => a.name !== ASSET);
      const err = await expectRolledBack({ release });
      expect(err.message).toContain(`has no ${ASSET}`);
    });

    it('when the release has no checksums file', async () => {
      const release = defaultRelease();
      release.assets = release.assets.filter((a) => a.name !== 'checksums.txt');
      const err = await expectRolledBack({ release });
      expect(err.message).toContain('has no checksums.txt');
    });

    it('when the download does not match its checksum', async () => {
      const err = await expectRolledBack({ binary: Buffer.from('tampered') });
      expect(err.message).toContain('does not match its checksum');
      expect(err.message).toContain(sha(NEW));
    });

    it('when checksums.txt does not list the binary', async () => {
      const err = await expectRolledBack({ checksums: `${sha(NEW)}  macup-darwin-x64\n` });
      expect(err.message).toContain(`does not list ${ASSET}`);
    });

    it('when the download does not run', async () => {
      const err = await expectRolledBack({ version: () => fail('killed') });
      expect(err.message).toContain('did not run as macup 1.0.1');
    });

    it('when the download runs as a different version', async () => {
      await expectRolledBack({ version: () => ok('macup v1.0.0') });
    });

    it('when the new binary runs before the swap and not after it', async () => {
      const err = await expectRolledBack({
        version: (path) => (path.endsWith('.download') ? ok('macup v1.0.1') : fail('killed')),
      });
      expect(err.message).toContain('put 1.0.0 back');
    });

    it('when its directory is not writable', async () => {
      await chmod(dir, 0o555);
      const err = await expectRolledBack({});
      expect(err.message).toContain(`cannot write to ${dir}`);
    });
  });
});

describe('expectedChecksum', () => {
  const hash = sha('x');

  it('reads the shasum format, text and binary mode', () => {
    expect(expectedChecksum(`${hash}  ${ASSET}\n`, ASSET)).toBe(hash);
    expect(expectedChecksum(`${hash} *${ASSET}\n`, ASSET)).toBe(hash);
    expect(expectedChecksum(`${hash.toUpperCase()}  ${ASSET}`, ASSET)).toBe(hash);
  });

  it('ignores other files and malformed hashes', () => {
    expect(expectedChecksum(`${hash}  other\n`, ASSET)).toBeUndefined();
    expect(expectedChecksum(`abc123  ${ASSET}\n`, ASSET)).toBeUndefined();
    expect(expectedChecksum('', ASSET)).toBeUndefined();
  });
});

describe('isCompiledBinary', () => {
  it('is true only for the virtual entry bun embeds', () => {
    expect(isCompiledBinary(['bun', '/$bunfs/root/macup-darwin-arm64'])).toBe(true);
    expect(isCompiledBinary(['node', '/opt/homebrew/lib/node_modules/macup/dist/cli.mjs'])).toBe(
      false,
    );
    expect(isCompiledBinary(['node'])).toBe(false);
  });
});

describe('runSelfUpdate, for a release binary no package manager owns', () => {
  function deps(fake: FakeRelease = {}, compiled = true) {
    const exec = new RecordingRunner(new ReleaseRunner(fake));
    return {
      exec,
      deps: {
        exec,
        signal: new AbortController().signal,
        paths: [target],
        currentVersion: '1.0.0',
        env: {},
        compiled,
        arch: 'arm64',
      },
    };
  }

  it('replaces it in place', async () => {
    const { deps: d } = deps();

    expect(await runSelfUpdate(d)).toEqual({
      status: 'updated',
      channel: 'binary',
      current: '1.0.0',
      latest: '1.0.1',
    });
    expect(await readFile(target)).toEqual(NEW);
  });

  it('names the release lookup and the swap under --dry-run, and starts nothing', async () => {
    const { deps: d, exec } = deps();

    expect(await runSelfUpdate(d, { dryRun: true })).toEqual({
      status: 'dry-run',
      channel: 'binary',
      commands: [
        `curl -fsSL ${DEFAULT_RELEASES_URL}`,
        `replace ${target} with the ${ASSET} of the latest release, after a checksum check`,
      ],
    });
    expect(exec.calls).toEqual([]);
  });

  it('says so when curl is not on PATH', async () => {
    const { deps: d } = deps({ onPath: false });
    const err = await runSelfUpdate(d).catch((e) => e);

    expect(err).toBeInstanceOf(ErrSelfUpdate);
    expect(err.message).toContain('`curl`, which is not on PATH');
  });

  it('still refuses the same path when macup is not the compiled binary', async () => {
    const { deps: d, exec } = deps({}, false);
    const err = await runSelfUpdate(d).catch((e) => e);

    expect(err).toBeInstanceOf(ErrSelfUpdate);
    expect(err.message).toContain('no package manager owns');
    expect(exec.calls).toEqual([]);
  });
});
