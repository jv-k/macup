import { describe, expect, it } from 'vitest';
import {
  buildRegistry,
  droppedByPath,
  isOnPath,
  splitDisabled,
} from '../../../src/plugins/registry';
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

describe('splitDisabled (ADR 0099)', () => {
  it('takes a disabled plugin out of the enabled set and names it, on PATH or not', () => {
    const brew = plugin({ id: 'brew' });
    const pip = plugin({ id: 'pip', requires: ['pip3'] });
    const mise = plugin({ id: 'mise', supportedOS: ['linux'] });
    // pip is off PATH, so the registry already dropped it; mise is for another OS.
    const set = splitDisabled([brew], ['pip', 'mise'], 'darwin', [brew, pip, mise]);
    expect(set.enabled.map((p) => p.manifest.id)).toEqual(['brew']);
    expect(set.disabled.map((p) => p.manifest.id)).toEqual(['pip']);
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
    [
      'named, off PATH and not in the registry',
      {},
      [],
      ['`mas` not on PATH (install with `brew install mas`)'],
    ],
    ['not named by the applist', { configKeys: ['pnpm' as const] }, [], []],
    ['on another OS', { supportedOS: ['linux' as const] }, [], []],
    ['with every binary on PATH', { requires: ['npm'] }, [], []],
    ['already in the registry', {}, ['appstore'], []],
    ['disabled, which outranks off PATH (ADR 0099)', {}, [], [], true],
  ])('reports a backend %s accordingly', (_when, over, kept, reasons, isDisabled = false) => {
    const p = plugin({ id: 'appstore', requires: ['mas'], configKeys: ['appstore'], ...over });
    const registry = kept.map((id) => plugin({ id }));
    const off = isDisabled ? [p] : [];
    const dropped = droppedByPath(registry, { platform: 'darwin', onPath }, tracked, [p], off);
    expect(dropped.map((d) => d.reason)).toEqual(reasons);
  });
});
