// Regression guard for bin/helpsystem.zsh:286, where a stray `s` in
// `printf s"..."` corrupted sub-command help output. In the TS design citty
// renders help from the plugin manifests, so there is no hand-written printf
// layer left to break. What remains worth pinning is that the manifests the
// help is built from are complete. Id format, displayName and the
// install/update method checks live in test/unit/plugins/conformance.test.ts.

import { describe, expect, it } from 'vitest';
import { BUILTIN_PLUGINS } from '../../src/plugins/registry';
import type { Plugin } from '../../src/plugins/types';

describe('regression: the manifests that help is built from are complete', () => {
  it('every plugin with capabilities.list declares it', () => {
    for (const plugin of BUILTIN_PLUGINS) {
      if (plugin.manifest.capabilities.list) {
        expect(typeof plugin.list).toBe('function');
      }
    }
  });

  it('brew declares list/install/update/track/untrack and at least one configKey', () => {
    const brew = BUILTIN_PLUGINS.find((p: Plugin) => p.manifest.id === 'brew');
    expect(brew).toBeDefined();
    expect(brew?.manifest.capabilities.list).toBe(true);
    expect(brew?.manifest.capabilities.install).toBe(true);
    expect(brew?.manifest.capabilities.update).toBe(true);
    expect(brew?.manifest.capabilities.track).toBe(true);
    expect(brew?.manifest.capabilities.untrack).toBe(true);
    expect(brew?.manifest.configKeys.length).toBeGreaterThan(0);
  });
});
