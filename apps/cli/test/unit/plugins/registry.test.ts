import { describe, expect, it } from 'vitest';
import { buildRegistry, droppedByPath, isOnPath } from '../../../src/plugins/registry';
import type { Plugin, PluginManifest } from '../../../src/plugins/types';

function plugin(manifest: Partial<PluginManifest> & Pick<PluginManifest, 'id'>): Plugin {
  return {
    manifest: {
      displayName: manifest.id,
      supportedOS: ['darwin'],
      requires: [],
      configKeys: [],
      capabilities: {
        list: true,
        install: false,
        update: false,
        track: false,
        untrack: false,
        outdated: false,
      },
      ...manifest,
    },
    check: async () => undefined,
    list: async () => [],
  };
}

describe('buildRegistry', () => {
  it('returns empty for empty plugin list', () => {
    expect(buildRegistry([], { platform: 'darwin', onPath: () => true })).toEqual([]);
  });

  it('includes plugins whose supportedOS contains the current platform', () => {
    const p = plugin({ id: 'brew', supportedOS: ['darwin', 'linux'] });
    expect(buildRegistry([p], { platform: 'darwin', onPath: () => true })).toEqual([p]);
  });

  it('filters out plugins whose supportedOS does not include the current platform', () => {
    const p = plugin({ id: 'apt', supportedOS: ['linux'] });
    expect(buildRegistry([p], { platform: 'darwin', onPath: () => true })).toEqual([]);
  });

  it('filters out plugins whose required binary is missing on PATH', () => {
    const p = plugin({ id: 'brew', requires: ['brew'] });
    expect(buildRegistry([p], { platform: 'darwin', onPath: () => false })).toEqual([]);
  });

  it('includes plugins whose requires binaries are all on PATH', () => {
    const p = plugin({ id: 'brew', requires: ['brew', 'git'] });
    const have = new Set(['brew', 'git']);
    expect(buildRegistry([p], { platform: 'darwin', onPath: (b) => have.has(b) })).toEqual([p]);
  });

  it('includes plugins with empty requires regardless of onPath', () => {
    const p = plugin({ id: 'pure', requires: [] });
    expect(buildRegistry([p], { platform: 'darwin', onPath: () => false })).toEqual([p]);
  });
});

describe('isOnPath', () => {
  it('finds a binary that exists on the current PATH', () => {
    // `node` must exist since we're running under it.
    expect(isOnPath('node')).toBe(true);
  });

  it('returns false for a binary that cannot exist', () => {
    expect(isOnPath('definitely-not-a-real-binary-xyz-123')).toBe(false);
  });

  it('respects a custom env', () => {
    expect(isOnPath('node', { PATH: '' })).toBe(false);
  });
});

describe('droppedByPath (#401)', () => {
  // Only `mas` is missing from PATH, and the applist tracks `appstore` and `npm`.
  const onPath = (bin: string) => bin !== 'mas';
  const tracked = [{ key: 'appstore' as const }, { key: 'npm' as const }];

  it.each([
    ['named, off PATH and not in the registry', {}, [], ['`mas` not on PATH']],
    ['not named by the applist', { configKeys: ['pnpm' as const] }, [], []],
    ['on another OS', { supportedOS: ['linux' as const] }, [], []],
    ['with every binary on PATH', { requires: ['npm'] }, [], []],
    ['already in the registry', {}, ['appstore'], []],
  ])('reports a backend %s accordingly', (_when, over, kept, reasons) => {
    const p = plugin({ id: 'appstore', requires: ['mas'], configKeys: ['appstore'], ...over });
    const registry = kept.map((id) => plugin({ id }));
    const dropped = droppedByPath(registry, { platform: 'darwin', onPath }, tracked, [p]);
    expect(dropped.map((d) => d.reason)).toEqual(reasons);
  });
});
