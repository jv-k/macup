import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import pnpmPlugin from '../../../plugins/pnpm';
import { type FixtureEntry, FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';
import type { PluginContext } from '../../../src/plugins/types';

/** Every call a spied `ctx.exec.run` received, as `[cmd, ...args]`. */
const argv = (run: { mock: { calls: unknown[][] } }): string[][] =>
  run.mock.calls.map(([cmd, args]) => [cmd as string, ...(args as string[])]);

const FIXTURE_PATH = join(__dirname, '../../fixtures/recordings/pnpm.json');

async function makeCtx(): Promise<PluginContext> {
  const fixtures = await loadFixtures(FIXTURE_PATH);
  return {
    exec: new FixtureExecRunner({ fixtures, onPath: ['pnpm'] }),
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    signal: new AbortController().signal,
  };
}

describe('pnpm plugin — manifest', () => {
  it('declares pnpm configKey, no subtypes, pnpm required', () => {
    expect(pnpmPlugin.manifest.id).toBe('pnpm');
    expect(pnpmPlugin.manifest.subtypes).toBeUndefined();
    expect(pnpmPlugin.manifest.configKeys).toEqual(['pnpm']);
    expect(pnpmPlugin.manifest.requires).toContain('pnpm');
  });
});

describe('pnpm plugin — check()', () => {
  it('resolves when pnpm is on PATH', async () => {
    const ctx = await makeCtx();
    await expect(pnpmPlugin.check(ctx)).resolves.toBeUndefined();
  });

  it('throws when pnpm is missing', async () => {
    const ctx: PluginContext = {
      exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      signal: new AbortController().signal,
    };
    await expect(pnpmPlugin.check(ctx)).rejects.toThrow(/pnpm/);
  });
});

describe('pnpm plugin — query failure (A-2)', () => {
  it('warns instead of silently returning empty when `pnpm list -g` fails', async () => {
    const warnings: string[] = [];
    const exec = new FixtureExecRunner({
      fixtures: [
        {
          cmd: 'pnpm',
          args: ['list', '-g', '--json'],
          result: {
            stdout: '',
            stderr: 'ERR_PNPM_NO_GLOBAL_BIN_DIR  global bin dir not in PATH',
            exitCode: 1,
          },
        },
        {
          cmd: 'pnpm',
          args: ['outdated', '-g', '--json'],
          result: { stdout: '{}', stderr: '', exitCode: 0 },
        },
      ],
      onPath: ['pnpm'],
    });
    const ctx: PluginContext = {
      exec,
      log: {
        info: () => {},
        warn: (m: string) => warnings.push(m),
        error: () => {},
        debug: () => {},
      },
      signal: new AbortController().signal,
    };
    const result = await pnpmPlugin.list(ctx, {});
    expect(result).toEqual([]); // still graceful — no crash
    expect(warnings.some((w) => /pnpm list/i.test(w))).toBe(true);
  });
});

describe('pnpm plugin — list', () => {
  it('returns every globally installed pnpm package', async () => {
    const ctx = await makeCtx();
    const result = await pnpmPlugin.list(ctx, {});
    const names = result.map((p) => p.ref.name).sort();
    expect(names).toEqual(['next', 'prettier', 'typescript']);
    expect(result.every((p) => p.ref.kind === 'pnpm')).toBe(true);
  });

  it('flags outdated packages from `pnpm outdated -g --json`', async () => {
    const ctx = await makeCtx();
    const result = await pnpmPlugin.list(ctx, {});
    const ts = result.find((p) => p.ref.name === 'typescript');
    expect(ts?.updateStatus).toBe('outdated');
    expect(ts?.installedVersion).toBe('5.3.3');
    expect(ts?.latestVersion).toBe('6.0.3');
  });

  it('marks non-outdated packages correctly', async () => {
    const ctx = await makeCtx();
    const result = await pnpmPlugin.list(ctx, {});
    const prettier = result.find((p) => p.ref.name === 'prettier');
    expect(prettier?.updateStatus).toBe('current');
  });

  it('filters to only outdated', async () => {
    const ctx = await makeCtx();
    const result = await pnpmPlugin.list(ctx, { onlyOutdated: true });
    expect(result.map((p) => p.ref.name).sort()).toEqual(['next', 'typescript']);
  });
});

describe('pnpm plugin — install', () => {
  it('invokes `pnpm add -g <name>`', async () => {
    const ctx = await makeCtx();
    const run = vi.spyOn(ctx.exec, 'run');
    await expect(
      pnpmPlugin.install?.(ctx, [{ kind: 'pnpm', name: 'typescript' }], {}),
    ).resolves.toBeUndefined();
    expect(argv(run)).toContainEqual(['pnpm', 'add', '-g', 'typescript']);
  });
});

describe('pnpm plugin — update', () => {
  it('invokes `pnpm update -g <name>` for each ref', async () => {
    const ctx = await makeCtx();
    const run = vi.spyOn(ctx.exec, 'run');
    await expect(
      pnpmPlugin.update?.(
        ctx,
        [
          { kind: 'pnpm', name: 'typescript' },
          { kind: 'pnpm', name: 'next' },
        ],
        {},
      ),
    ).resolves.toBeUndefined();
    expect(argv(run)).toContainEqual(['pnpm', 'update', '-g', 'typescript']);
    expect(argv(run)).toContainEqual(['pnpm', 'update', '-g', 'next']);
  });
});

describe('pnpm plugin — healthCheck', () => {
  function healthCtx(fixtures: FixtureEntry[], lines: string[]): PluginContext {
    return {
      exec: new FixtureExecRunner({ fixtures, onPath: ['pnpm'] }),
      log: { info: (m) => lines.push(m), warn: () => {}, error: () => {}, debug: () => {} },
      signal: new AbortController().signal,
    };
  }

  it('invokes `pnpm doctor`', async () => {
    const lines: string[] = [];
    const ctx = healthCtx(
      [{ cmd: 'pnpm', args: ['doctor'], result: { stdout: '', stderr: '', exitCode: 0 } }],
      lines,
    );
    await expect(pnpmPlugin.healthCheck?.(ctx, {})).resolves.toBeUndefined();
    expect(lines).toEqual([]);
  });

  // No `doctor` fixture: a FixtureExecRunner miss throws, so resolving is
  // the proof that nothing ran (#152).
  it('under dryRun prints `[dry-run] pnpm doctor` and runs nothing', async () => {
    const lines: string[] = [];
    const ctx = healthCtx([], lines);
    await expect(pnpmPlugin.healthCheck?.(ctx, { dryRun: true })).resolves.toBeUndefined();
    expect(lines).toEqual(['[dry-run] pnpm doctor']);
  });
});
