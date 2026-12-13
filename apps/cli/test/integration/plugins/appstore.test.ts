import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import appstorePlugin, { APP_STORE_SEARCH_DIRS } from '../../../plugins/appstore';
import { literalStore } from '../../../src/config/store';
import { ErrMutateFailed } from '../../../src/errors';
import { FixtureExecRunner, loadFixtures } from '../../../src/exec/fixtures';
import type { FixtureEntry } from '../../../src/exec/fixtures';
import { planInstall } from '../../../src/plugins/operations';
import type { PluginContext } from '../../../src/plugins/types';
import { BOOP, receiptFallback } from '../../fixtures/receipt-fallback';

/** Every call a spied `ctx.exec.run` received, as `[cmd, ...args]`. */
const argv = (run: { mock: { calls: unknown[][] } }): string[][] =>
  run.mock.calls.map(([cmd, args]) => [cmd as string, ...(args as string[])]);

const FIXTURE_PATH = join(__dirname, '../../fixtures/recordings/mas.json');

async function makeCtx(): Promise<PluginContext> {
  const fixtures = await loadFixtures(FIXTURE_PATH);
  return {
    exec: new FixtureExecRunner({ fixtures, onPath: ['mas'] }),
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    signal: new AbortController().signal,
  };
}

describe('appstore plugin — manifest', () => {
  it('declares the canonical `appstore` id and appstore configKey', () => {
    expect(appstorePlugin.manifest.id).toBe('appstore');
    expect(appstorePlugin.manifest.configKeys).toEqual(['appstore']);
    expect(appstorePlugin.manifest.supportedOS).toEqual(['darwin']);
    expect(appstorePlugin.manifest.requires).toContain('mas');
  });
});

describe('appstore plugin — check()', () => {
  it('resolves when mas is on PATH', async () => {
    const ctx = await makeCtx();
    await expect(appstorePlugin.check(ctx)).resolves.toBeUndefined();
  });

  it('throws ErrPluginUnavailable when mas is missing', async () => {
    const ctx: PluginContext = {
      exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      signal: new AbortController().signal,
    };
    await expect(appstorePlugin.check(ctx)).rejects.toThrow(/appstore/);
  });
});

describe('appstore plugin — list', () => {
  it('excludes Xcode from the list (owned by the xcode plugin)', async () => {
    const ctx = await makeCtx();
    const result = await appstorePlugin.list(ctx, {});
    expect(result.find((p) => p.ref.name === 'Xcode')).toBeUndefined();
  });

  it('includes non-Xcode App Store apps with version info', async () => {
    const ctx = await makeCtx();
    const result = await appstorePlugin.list(ctx, {});
    const names = result.map((p) => p.ref.name).sort();
    expect(names).toEqual(['1Password 7', 'GarageBand']);
  });

  it('filters to only outdated (Xcode is outdated but belongs elsewhere; result is empty)', async () => {
    const ctx = await makeCtx();
    const result = await appstorePlugin.list(ctx, { onlyOutdated: true });
    expect(result).toEqual([]);
  });
});

describe('appstore plugin — list filesystem fallback', () => {
  it('exposes the default search dirs (/Applications and ~/Applications)', () => {
    expect(APP_STORE_SEARCH_DIRS).toEqual(['/Applications', join(homedir(), 'Applications')]);
  });

  it('falls back to filesystem discovery when `mas list` is empty', async () => {
    // mas returns nothing on stdout (the v6 broken-Spotlight case)
    const fixtures = receiptFallback([
      BOOP,
      {
        bundle: 'Xcode',
        CFBundleIdentifier: 'com.apple.dt.Xcode',
        CFBundleName: 'Xcode',
        CFBundleShortVersionString: '15.4',
      },
    ]);
    const ctx: PluginContext = {
      exec: new FixtureExecRunner({ fixtures, onPath: ['mas', 'find', 'plutil'] }),
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      signal: new AbortController().signal,
    };
    const result = await appstorePlugin.list(ctx, {});
    // Boop is reported by name with no id: its bundle identifier is not an App
    // Store id, so it stays off the ref (#475). Xcode is filtered out (handled
    // by the xcode plugin).
    expect(result).toEqual([
      {
        ref: { kind: 'appstore', name: 'Boop' },
        installed: true,
        installedVersion: '1.4.0',
        // Discovered off the filesystem: `mas outdated` is keyed by
        // Adam id, so currency is undeterminable — report 'unknown', never a
        // false 'current' (ADR 0036).
        updateStatus: 'unknown',
      },
    ]);
  });
});

describe('appstore plugin — install / update', () => {
  it('invokes mas with id when ref has id', async () => {
    const ctx = await makeCtx();
    const run = vi.spyOn(ctx.exec, 'run');
    await expect(
      appstorePlugin.install?.(ctx, [{ kind: 'appstore', name: 'Xcode', id: '497799835' }], {}),
    ).resolves.toBeUndefined();
    await expect(
      appstorePlugin.update?.(ctx, [{ kind: 'appstore', name: 'Xcode', id: '497799835' }], {}),
    ).resolves.toBeUndefined();
    expect(argv(run)).toContainEqual(['mas', 'install', '497799835']);
    expect(argv(run)).toContainEqual(['mas', 'upgrade', '497799835']);
  });
});

describe('appstore plugin: install from the applist (#730)', () => {
  // Catches an applist id that never reaches the plan's ref, so mas 7 gets a
  // name it cannot install, and a name-only failure that does not say how to
  // fix the entry.
  it('installs an entry with an id by its id, and a name-only failure names the track that fixes it', async () => {
    const store = literalStore({
      tracked: [
        { key: 'appstore', name: 'Things 3', id: '904280696' },
        { key: 'appstore', name: 'Bear' },
      ],
    });
    const plan = await planInstall(appstorePlugin, async () => store, {});
    const exec = new FixtureExecRunner({
      fixtures: [
        {
          cmd: 'mas',
          args: ['install', '904280696'],
          result: { stdout: '', stderr: '', exitCode: 0 },
        },
        {
          cmd: 'mas',
          args: ['install', 'Bear'],
          result: { stdout: '', stderr: 'Error: Invalid app ID: Bear', exitCode: 1 },
        },
      ],
      onPath: ['mas'],
    });
    const run = vi.spyOn(exec, 'run');
    const ctx: PluginContext = {
      exec,
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      signal: new AbortController().signal,
    };
    const failed = await appstorePlugin.install?.(ctx, plan.refs, {}).catch((e: unknown) => e);
    expect(argv(run)).toEqual([
      ['mas', 'install', '904280696'],
      ['mas', 'install', 'Bear'],
    ]);
    expect(failed).toBeInstanceOf(ErrMutateFailed);
    expect((failed as ErrMutateFailed).exitCode).toBe(1);
    const [bear] = (failed as ErrMutateFailed).failures;
    expect(bear?.ref.name).toBe('Bear');
    expect(bear?.message).toContain('Invalid app ID: Bear');
    expect(bear?.message).toContain('macup appstore track Bear');
  });
});

describe('appstore plugin — appBundles (#254)', () => {
  it('names /Applications/<name>.app from the name `mas list` printed, and runs nothing', async () => {
    const ctx: PluginContext = {
      exec: new FixtureExecRunner({ fixtures: [], onPath: ['mas'] }),
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      signal: new AbortController().signal,
    };
    const refs = [{ kind: 'appstore', name: 'Things 3', id: '904280696' }];
    await expect(appstorePlugin.appBundles?.(ctx, refs)).resolves.toEqual([
      '/Applications/Things 3.app',
    ]);
  });
});
