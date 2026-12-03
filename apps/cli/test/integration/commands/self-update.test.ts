import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type SelfUpdateDeps,
  describeSelfUpdate,
  detectChannel,
  runSelfUpdate,
  runningCopy,
  runningPaths,
} from '../../../src/commands/self-update';
import { ErrSelfUpdate, ErrUsage } from '../../../src/errors';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ExecResult, ExecRunOptions, ExecRunner } from '../../../src/plugins/types';

// Real layouts, one per channel. The pnpm pair covers the directory pnpm used
// through v10 and the one it moved to afterwards.
const PATHS = {
  brew: '/opt/homebrew/Cellar/macup/1.0.0/bin/macup',
  npm: '/opt/homebrew/lib/node_modules/macup/dist/cli.mjs',
  npmNvm: '/Users/u/.nvm/versions/node/v22.11.0/lib/node_modules/macup/dist/cli.mjs',
  npmLauncher: '/usr/local/lib/node_modules/macup/node_modules/macup-darwin-arm64/bin/macup',
  pnpmOld: '/Users/u/Library/pnpm/global/5/.pnpm/macup@1.0.0/node_modules/macup/dist/cli.mjs',
  pnpmNew: '/Users/u/.pnpm/store/global/v11/be1-19ededd22eb/node_modules/macup/dist/cli.mjs',
  bun: '/Users/u/.bun/install/global/node_modules/macup/dist/cli.mjs',
  yarn: '/Users/u/.config/yarn/global/node_modules/macup/dist/cli.mjs',
  local: '/Users/u/project/node_modules/macup/dist/cli.mjs',
  localPnpm: '/Users/u/project/node_modules/.pnpm/macup@1.0.0/node_modules/macup/dist/cli.mjs',
  binary: '/Users/u/bin/macup',
  source: '/Users/u/Dev/macup/apps/cli/src/cli.ts',
} as const;

const ok = (stdout = ''): ExecResult => ({ stdout, stderr: '', exitCode: 0 });
const fail = (stderr: string): ExecResult => ({ stdout: '', stderr, exitCode: 1 });

const REGISTRY_ARGS = ['-fsSL', '--max-time', '20', 'https://registry.npmjs.org/macup/latest'];
const registryLatest = (version: string): FixtureEntry => ({
  cmd: 'curl',
  args: REGISTRY_ARGS,
  result: ok(JSON.stringify({ name: 'macup', version })),
});
const brewLatest = (version: string): FixtureEntry[] => [
  { cmd: 'brew', args: ['update'], result: ok('Already up-to-date.') },
  {
    cmd: 'brew',
    args: ['info', '--json=v2', 'macup'],
    result: ok(JSON.stringify({ formulae: [{ versions: { stable: version } }], casks: [] })),
  },
];

/** Records every call, so a test can assert that nothing mutating ran. */
class RecordingRunner implements ExecRunner {
  readonly calls: { cmd: string; args: readonly string[]; kind?: string }[] = [];
  constructor(private readonly inner: ExecRunner) {}
  async run(cmd: string, args: readonly string[], opts?: ExecRunOptions): Promise<ExecResult> {
    this.calls.push({ cmd, args, kind: opts?.kind });
    return this.inner.run(cmd, args, opts);
  }
  onPath(cmd: string): boolean {
    return this.inner.onPath(cmd);
  }
}

function harness(
  path: string,
  fixtures: readonly FixtureEntry[],
  over: Partial<SelfUpdateDeps> & { onPath?: readonly string[] } = {},
): { deps: SelfUpdateDeps; exec: RecordingRunner } {
  const { onPath, ...rest } = over;
  const exec = new RecordingRunner(
    new FixtureExecRunner({
      fixtures,
      onPath: onPath ?? ['brew', 'npm', 'pnpm', 'bun', 'yarn', 'curl'],
    }),
  );
  return {
    exec,
    deps: {
      exec,
      signal: new AbortController().signal,
      paths: [path],
      currentVersion: '1.0.0',
      env: {},
      compiled: false,
      arch: 'arm64',
      ...rest,
    },
  };
}

describe('detectChannel', () => {
  it.each([
    ['brew', PATHS.brew],
    ['npm', PATHS.npm],
    ['npm', PATHS.npmNvm],
    ['npm', PATHS.npmLauncher],
    ['pnpm', PATHS.pnpmOld],
    ['pnpm', PATHS.pnpmNew],
    ['bun', PATHS.bun],
    ['yarn', PATHS.yarn],
  ] as const)('names %s for %s', (channel, path) => {
    expect(detectChannel([path])).toBe(channel);
  });

  it.each([PATHS.local, PATHS.localPnpm, PATHS.binary, PATHS.source])(
    'names no channel for %s',
    (path) => {
      expect(detectChannel([path])).toBeUndefined();
    },
  );

  it('reads the entry script before the executable', () => {
    // Under Node the executable is `node`, which Homebrew may own while npm
    // owns macup.
    expect(detectChannel([PATHS.npm, '/opt/homebrew/Cellar/node/23.1.0/bin/node'])).toBe('npm');
  });

  it('names pnpm from the path its shim gave, when the resolved path is in the store', () => {
    // pnpm 11 and later: the global package is a link into the shared store,
    // so the resolved path has no `global` segment. Found by e2e-npm.sh.
    const resolved =
      '/Users/u/.pnpm/store/v11/links/@/macup/1.0.0/770973f9b2ff/node_modules/macup/dist/cli.mjs';
    expect(detectChannel([resolved])).toBeUndefined();
    expect(detectChannel([resolved, PATHS.pnpmNew, '/opt/homebrew/bin/node'])).toBe('pnpm');
  });

  it('does not take a Homebrew node for a Homebrew macup', () => {
    expect(detectChannel(['/opt/homebrew/Cellar/node/23.1.0/bin/node'])).toBeUndefined();
  });
});

describe('runningPaths', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'macup-self-update-')));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('resolves symlinks, so a bin shim leads to the install, and keeps the script path as given', async () => {
    const target = join(dir, 'cli.mjs');
    const shim = join(dir, 'macup');
    await writeFile(target, '');
    await symlink(target, shim);
    expect(runningPaths(['node', shim], target)).toEqual([target, shim, target]);
  });

  it('lists a script path once when it has no symlink in it', async () => {
    const script = join(dir, 'cli.mjs');
    await writeFile(script, '');
    expect(runningPaths(['node', script], script)).toEqual([script, script]);
  });

  it("drops a path that is not on disk, like the compiled binary's virtual entry", async () => {
    const exe = join(dir, 'macup');
    await writeFile(exe, '');
    expect(runningPaths(['bun', '/$bunfs/root/macup'], exe)).toEqual([exe]);
  });

  it('reads the npm launcher first, and does not take the binary it started for an unowned one', async () => {
    // Under the launcher the compiled binary's own path is all it has, and
    // pnpm 11's resolves into the store with no `global` segment.
    const launcher = join(dir, 'macup.cjs');
    const shim = join(dir, 'macup');
    const exe = join(dir, 'binary');
    await writeFile(launcher, '');
    await symlink(launcher, shim);
    await writeFile(exe, '');
    const argv = ['bun', '/$bunfs/root/macup'];

    expect(runningCopy(argv, exe, { MACUP_LAUNCHER: shim })).toEqual({
      paths: [launcher, shim, exe],
      compiled: false,
    });
    expect(runningCopy(argv, exe, {})).toEqual({ paths: [exe], compiled: true });
  });
});

describe('runSelfUpdate', () => {
  it.each([
    ['npm', PATHS.npm, ['install', '-g', 'macup@latest']],
    ['pnpm', PATHS.pnpmNew, ['add', '-g', 'macup@latest']],
    ['bun', PATHS.bun, ['add', '-g', 'macup@latest']],
    ['yarn', PATHS.yarn, ['global', 'add', 'macup@latest']],
  ] as const)('upgrades a %s install with its own manager', async (channel, path, args) => {
    const { deps, exec } = harness(path, [
      registryLatest('1.0.1'),
      { cmd: channel, args, result: ok() },
    ]);

    expect(await runSelfUpdate(deps)).toEqual({
      status: 'updated',
      channel,
      current: '1.0.0',
      latest: '1.0.1',
    });
    // The upgrade streams to the terminal; the lookup stays quiet.
    expect(exec.calls).toEqual([
      { cmd: 'curl', args: REGISTRY_ARGS, kind: 'query' },
      { cmd: channel, args, kind: 'user-action' },
    ]);
  });

  it('upgrades a Homebrew install after refreshing the tap', async () => {
    const { deps, exec } = harness(PATHS.brew, [
      ...brewLatest('1.1.0'),
      { cmd: 'brew', args: ['upgrade', 'macup'], result: ok() },
    ]);

    expect(await runSelfUpdate(deps)).toMatchObject({
      status: 'updated',
      channel: 'brew',
      latest: '1.1.0',
    });
    expect(exec.calls.map((c) => c.args.join(' '))).toEqual([
      'update',
      'info --json=v2 macup',
      'upgrade macup',
    ]);
  });

  it('runs no upgrade when the installed version is the latest', async () => {
    const { deps, exec } = harness(PATHS.npm, [registryLatest('1.0.0')]);

    expect(await runSelfUpdate(deps)).toMatchObject({ status: 'current', latest: '1.0.0' });
    expect(exec.calls.map((c) => c.cmd)).toEqual(['curl']);
  });

  it('runs no upgrade when the installed version is ahead of the registry', async () => {
    const { deps } = harness(PATHS.npm, [registryLatest('1.0.0')], {
      currentVersion: '1.1.0-rc.1',
    });

    expect(await runSelfUpdate(deps)).toMatchObject({ status: 'current' });
  });

  it('reads the registry named by npm_config_registry', async () => {
    const args = ['-fsSL', '--max-time', '20', 'http://localhost:4873/macup/latest'];
    const { deps } = harness(
      PATHS.npm,
      [{ cmd: 'curl', args, result: ok(JSON.stringify({ version: '1.0.0' })) }],
      { env: { npm_config_registry: 'http://localhost:4873/' } },
    );

    expect(await runSelfUpdate(deps)).toMatchObject({ status: 'current' });
  });

  describe('--check', () => {
    it('reports a newer version and installs nothing', async () => {
      const { deps, exec } = harness(PATHS.npm, [registryLatest('2.0.0')]);

      expect(await runSelfUpdate(deps, { check: true })).toEqual({
        status: 'available',
        channel: 'npm',
        current: '1.0.0',
        latest: '2.0.0',
      });
      expect(exec.calls.map((c) => c.cmd)).toEqual(['curl']);
    });

    it('reports current when there is nothing newer', async () => {
      const { deps } = harness(PATHS.brew, brewLatest('1.0.0'));

      expect(await runSelfUpdate(deps, { check: true })).toMatchObject({ status: 'current' });
    });
  });

  describe('--dry-run', () => {
    it('names the upgrade command and starts no subprocess', async () => {
      const { deps, exec } = harness(PATHS.npm, []);

      expect(await runSelfUpdate(deps, { dryRun: true })).toEqual({
        status: 'dry-run',
        channel: 'npm',
        commands: ['npm install -g macup@latest'],
      });
      expect(exec.calls).toEqual([]);
    });

    it('names the tap refresh too for Homebrew', async () => {
      const { deps, exec } = harness(PATHS.brew, []);

      expect(await runSelfUpdate(deps, { dryRun: true })).toMatchObject({
        commands: ['brew update', 'brew upgrade macup'],
      });
      expect(exec.calls).toEqual([]);
    });

    it('rejects --check with --dry-run', async () => {
      const { deps } = harness(PATHS.npm, []);
      const err = await runSelfUpdate(deps, { check: true, dryRun: true }).catch((e) => e);

      expect(err).toBeInstanceOf(ErrUsage);
      expect(err.exitCode).toBe(1);
    });
  });

  describe('failures', () => {
    async function failure(
      path: string,
      fixtures: readonly FixtureEntry[],
      over: Parameters<typeof harness>[2] = {},
    ): Promise<{ err: ErrSelfUpdate; exec: RecordingRunner }> {
      const { deps, exec } = harness(path, fixtures, over);
      const err = await runSelfUpdate(deps).catch((e) => e);
      expect(err).toBeInstanceOf(ErrSelfUpdate);
      expect(err.exitCode).toBe(1);
      expect(err.kind).toBe('self-update');
      return { err, exec };
    }

    it.each([PATHS.binary, PATHS.local, PATHS.source])(
      'refuses a copy no package manager owns: %s',
      async (path) => {
        const { err, exec } = await failure(path, []);

        expect(err.message).toContain(path);
        expect(err.message).toContain('no package manager owns');
        expect(exec.calls).toEqual([]);
      },
    );

    it('says so when the owning manager is not on PATH', async () => {
      const { err, exec } = await failure(PATHS.pnpmNew, [], { onPath: ['curl'] });

      expect(err.message).toContain('`pnpm` is not on PATH');
      expect(exec.calls).toEqual([]);
    });

    it('stops when the latest version cannot be fetched', async () => {
      const { err, exec } = await failure(PATHS.npm, [
        { cmd: 'curl', args: REGISTRY_ARGS, result: fail('curl: (22) error: 404') },
      ]);

      expect(err.message).toContain('Could not read the latest macup version from npm');
      expect(err.message).toContain('404');
      expect(exec.calls.map((c) => c.cmd)).toEqual(['curl']);
    });

    it('stops when the answer holds no usable version', async () => {
      const { err } = await failure(PATHS.npm, [
        { cmd: 'curl', args: REGISTRY_ARGS, result: ok('{"version":"not-a-version"}') },
      ]);

      expect(err.message).toContain('held no version');
    });

    it('stops when Homebrew cannot refresh, before asking it for a version', async () => {
      const { exec } = await failure(PATHS.brew, [
        { cmd: 'brew', args: ['update'], result: fail('fatal: unable to access') },
      ]);

      expect(exec.calls.map((c) => c.args.join(' '))).toEqual(['update']);
    });

    it('reports a failed upgrade with the manager’s own words', async () => {
      const { err } = await failure(PATHS.npm, [
        registryLatest('1.0.1'),
        {
          cmd: 'npm',
          args: ['install', '-g', 'macup@latest'],
          result: fail('npm error code EACCES'),
        },
      ]);

      expect(err.message).toContain('`npm install -g macup@latest` failed');
      expect(err.message).toContain('still 1.0.0');
      expect(err.message).toContain('EACCES');
    });
  });
});

describe('describeSelfUpdate', () => {
  const base = { channel: 'brew', current: '1.0.0', latest: '1.1.0' } as const;

  it('words each outcome', () => {
    expect(describeSelfUpdate({ ...base, status: 'updated' })).toEqual([
      'Updated macup 1.0.0 → 1.1.0 with Homebrew.',
    ]);
    expect(describeSelfUpdate({ ...base, status: 'current', latest: '1.0.0' })).toEqual([
      'macup 1.0.0 is the latest version (Homebrew).',
    ]);
    expect(describeSelfUpdate({ ...base, status: 'available' })[0]).toContain(
      'macup 1.1.0 is available (installed: 1.0.0)',
    );
    expect(
      describeSelfUpdate({ status: 'dry-run', channel: 'brew', commands: ['brew upgrade macup'] }),
    ).toEqual(['[dry-run] brew upgrade macup']);
  });
});
