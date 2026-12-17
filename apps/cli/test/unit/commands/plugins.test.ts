import { describe, expect, it, vi } from 'vitest';
import type { CliDeps } from '../../../src/cli/types';
import { buildPluginsReport, formatPluginsReport, runPlugins } from '../../../src/commands/plugins';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import type { Plugin, PluginCapabilities, PluginManifest } from '../../../src/plugins/types';

const caps = (over: Partial<PluginCapabilities> = {}): PluginCapabilities => ({
  list: true,
  install: false,
  update: false,
  track: false,
  untrack: false,
  outdated: false,
  ...over,
});

function mkPlugin(partial: Partial<PluginManifest> & { id: string }): Plugin {
  const manifest: PluginManifest = {
    id: partial.id,
    displayName: partial.displayName ?? partial.id,
    supportedOS: partial.supportedOS ?? (['darwin'] as const),
    requires: partial.requires ?? [],
    configKeys: partial.configKeys ?? [],
    capabilities: partial.capabilities ?? caps(),
    subtypes: partial.subtypes,
    category: partial.category,
  };
  return {
    manifest,
    check: async () => {},
    list: async () => [],
  };
}

describe('buildPluginsReport', () => {
  it('marks a plugin available when OS matches and requires are on PATH', () => {
    const plugins = [mkPlugin({ id: 'brew', requires: ['brew'] })];
    const r = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: () => true,
    });
    expect(r.total).toBe(1);
    expect(r.available).toBe(1);
    expect(r.statuses[0]?.available).toBe(true);
    expect(r.statuses[0]?.reason).toBeUndefined();
  });

  it('marks a plugin unavailable with a reason when a required binary is missing', () => {
    const plugins = [mkPlugin({ id: 'brew', requires: ['brew', 'ruby'] })];
    const r = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: (b) => b === 'brew',
    });
    expect(r.available).toBe(0);
    expect(r.statuses[0]?.available).toBe(false);
    expect(r.statuses[0]?.missing).toEqual(['ruby']);
    expect(r.statuses[0]?.reason).toBe('missing: ruby');
  });

  it('marks a disabled plugin Disabled, also when its binary is off PATH (ADR 0099)', () => {
    const plugins = [mkPlugin({ id: 'pip', displayName: 'pip (global)', requires: ['pip3'] })];
    const r = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: () => false,
      disabled: ['pip'],
    });
    expect(r.statuses[0]).toMatchObject({ available: false, disabled: true, reason: 'disabled' });
    expect(formatPluginsReport(r).split('\n')[2]).toBe('  • pip   pip (global)  disabled');
  });

  it('marks a plugin unavailable when OS does not match', () => {
    const plugins = [mkPlugin({ id: 'mas', supportedOS: ['darwin'], requires: [] })];
    const r = buildPluginsReport(plugins, {
      platform: 'linux',
      onPath: () => true,
    });
    expect(r.statuses[0]?.available).toBe(false);
    expect(r.statuses[0]?.reason).toContain('unsupported on linux');
  });

  it('always reports the composite `all` plugin as available', () => {
    // `all` has no requires of its own but should always show as available.
    const plugins = [mkPlugin({ id: 'all', requires: [] })];
    const r = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: () => false,
    });
    expect(r.statuses[0]?.available).toBe(true);
  });

  it('counts available vs total across a mixed set', () => {
    const plugins = [
      mkPlugin({ id: 'brew', requires: ['brew'] }),
      mkPlugin({ id: 'npm', requires: ['npm'] }),
      mkPlugin({ id: 'mas', requires: ['mas'] }),
    ];
    const r = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: (b) => b === 'brew' || b === 'npm',
    });
    expect(r.total).toBe(3);
    expect(r.available).toBe(2);
  });
});

describe('formatPluginsReport', () => {
  it('renders a header with counts and one line per plugin', () => {
    const plugins = [
      mkPlugin({
        id: 'brew',
        displayName: 'Homebrew',
        capabilities: caps({ install: true, update: true, track: true, untrack: true }),
      }),
      mkPlugin({ id: 'mas', displayName: 'App Store', requires: ['mas'] }),
    ];
    const report = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: (b) => b !== 'mas',
    });
    const out = formatPluginsReport(report, { color: false });

    expect(out).toContain('PLUGINS (2)  1 available');
    expect(out).toMatch(/✔\s+brew\s+Homebrew/);
    expect(out).toMatch(/✖\s+mas\s+App Store\s+missing: mas/);
    expect(out).toContain('list, install, update, track, untrack');
  });

  // Catches a header that says the total twice when every plugin is
  // available, and a last column that runs past a narrow terminal.
  it('leaves out the available count when it is the total, and wraps the last column to the terminal', () => {
    const plugins = [
      mkPlugin({
        id: 'brew',
        displayName: 'Homebrew',
        capabilities: caps({ install: true, update: true, track: true, untrack: true }),
      }),
    ];
    const report = buildPluginsReport(plugins, { platform: 'darwin', onPath: () => true });
    expect(formatPluginsReport(report).split('\n')[0]).toBe('  PLUGINS (1)');
    // The last column starts at cell 20: 2 + glyph 2 + id 4 + 2 + name 8 + 2.
    expect(formatPluginsReport(report, { wrap: 44 }).split('\n').slice(2)).toEqual([
      '  ✔ brew  Homebrew  list, install, update,',
      '                    track, untrack',
    ]);
    // In a pipe, the row stays whole.
    expect(formatPluginsReport(report).split('\n')[2]).toBe(
      '  ✔ brew  Homebrew  list, install, update, track, untrack',
    );
  });

  it('names the subtypes after the plugin name when it has more than one', () => {
    const plugins = [
      mkPlugin({
        id: 'brew',
        displayName: 'Homebrew',
        subtypes: [
          {
            id: 'formulas',
            displayName: 'Formulas',
            kind: 'formula',
            configKey: 'brew.formulas',
            flag: 'formula',
          },
          {
            id: 'casks',
            displayName: 'Casks',
            kind: 'cask',
            configKey: 'brew.casks',
            flag: 'cask',
          },
        ],
      }),
    ];
    const report = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: () => true,
    });
    const out = formatPluginsReport(report, { color: false });
    expect(out).toMatch(/Homebrew \(formulas, casks\)\s+list/);
  });

  it('omits ANSI escapes when color is false', () => {
    const ansiStart = `${String.fromCharCode(0x1b)}[`;
    const plugins = [mkPlugin({ id: 'brew' })];
    const report = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: () => true,
    });
    const out = formatPluginsReport(report, { color: false });
    expect(out).not.toContain(ansiStart);
  });

  it('includes ANSI escapes when color is true', () => {
    const ansiStart = `${String.fromCharCode(0x1b)}[`;
    const plugins = [mkPlugin({ id: 'brew' })];
    const report = buildPluginsReport(plugins, {
      platform: 'darwin',
      onPath: () => true,
    });
    const out = formatPluginsReport(report, { color: true });
    expect(out).toContain(ansiStart);
  });
});

describe('runPlugins (wiring)', () => {
  async function render(deps: CliDeps, plugins?: readonly Plugin[]): Promise<string> {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m?: unknown) => {
      lines.push(String(m));
    });
    try {
      await runPlugins({}, deps, plugins);
    } finally {
      spy.mockRestore();
    }
    return lines.join('\n');
  }

  it('renders the report from the given plugins, platform, and onPath', async () => {
    const deps = {
      registry: [],
      platform: 'darwin',
      exec: { onPath: (b: string) => b === 'brew' },
      color: false,
    } as unknown as CliDeps;
    const out = await render(deps, [
      mkPlugin({ id: 'brew', displayName: 'Homebrew', requires: ['brew'] }),
      mkPlugin({ id: 'npm', displayName: 'npm', requires: ['npm'] }),
    ]);
    // The composite `all` is appended from its own declaration (ADR 0033,
    // ADR 0053) and is always available, so both counts are one higher.
    expect(out).toContain('PLUGINS (3)  2 available');
    expect(out).toContain('brew');
    expect(out).toContain('missing: npm');
    expect(out).toMatch(/✔\s+all\s+All plugins/);
  });

  it('lists every built-in, including those the filtered registry dropped', async () => {
    // deps.registry holds only available backends. Reading it here hid every
    // backend with a missing binary, which is the one thing the report is for.
    const deps = {
      registry: [],
      platform: 'darwin',
      exec: { onPath: (b: string) => b !== 'mas' },
      color: false,
    } as unknown as CliDeps;
    const out = await render(deps);
    // appstore and xcode both need `mas`; `all` is always available.
    const available = BUILTIN_PLUGINS.filter((p) => !p.manifest.requires.includes('mas')).length;
    expect(out).toContain(`PLUGINS (${BUILTIN_PLUGINS.length + 1})  ${available + 1} available`);
    expect(out).toMatch(/✖\s+appstore\s+.*missing: mas/);
  });

  it('says how to install each missing command, on a clean Mac (#739)', async () => {
    // Only the commands macOS ships are on PATH.
    const shipped = ['xcode-select', 'pkgutil', 'softwareupdate'];
    const deps = {
      registry: [],
      platform: 'darwin',
      exec: { onPath: (b: string) => shipped.includes(b) },
      color: false,
    } as unknown as CliDeps;
    const out = await render(deps);
    expect(out).toMatch(/✖\s+brew\s+.*missing: brew \(install from https:\/\/brew\.sh\)$/m);
    expect(out).toMatch(/✖\s+npm\s+.*missing: npm \(install with brew install node\)$/m);
    expect(out).toMatch(/✖\s+xcode\s+.*missing: mas \(install with brew install mas\)$/m);
  });
});
