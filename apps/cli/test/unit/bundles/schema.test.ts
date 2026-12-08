import { describe, expect, it } from 'vitest';
import brewPlugin from '../../../plugins/brew';
import {
  BUNDLE_SKIP_MESSAGE,
  BundleSchema,
  bundleSchemaFor,
  inertPinWarnings,
} from '../../../src/bundles/schema';
import type { ApplistKey } from '../../../src/config/schema';
import type { Plugin } from '../../../src/plugins/types';

describe('BundleSchema', () => {
  it('parses a bundle with every target key, nested brew keys, an appstore map and mixed pins', () => {
    const input = {
      name: 'frontend-dev',
      description: 'What a frontend laptop needs',
      brew: { formulas: ['ripgrep'], casks: ['iterm2'] },
      npm: ['typescript'],
      pnpm: ['prettier'],
      pip: ['ruff'],
      go: ['golang.org/x/tools/gopls'],
      cargo: ['bat'],
      appstore: { '497799835': 'Xcode' },
      pins: { brew: { node: '22', casks: { docker: '4.30' } }, npm: { typescript: '5.6' } },
    };
    expect(BundleSchema.parse(input)).toEqual({ ...input, version: 1 });
  });

  it.each([
    ['an unknown key', { author: 'me' }, /Unrecognized key/],
    [
      'extends, which a stand-alone bundle no longer has (ADR 0097)',
      { extends: ['base'] },
      /Unrecognized key/,
    ],
    ['zap, which ADR 0039 leaves out of bundles', { zap: ['iterm2'] }, /Unrecognized key/],
    ['a plugin that is not a bundle target', { xcode: ['16.0'] }, /Unrecognized key/],
    ['a format version from a newer macup', { version: 2 }, /version 2 is newer/],
  ])('rejects %s', (_label, input, message) => {
    const result = BundleSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message).join('\n')).toMatch(message);
  });

  it('rejects skip with a message that sends it to applist.yaml', () => {
    const result = BundleSchema.safeParse({ skip: { brew: ['node'] } });
    expect(result.error?.issues).toMatchObject([{ path: ['skip'], message: BUNDLE_SKIP_MESSAGE }]);
  });

  it('takes its target keys from the manifests, so a new track-capable plugin is a target', () => {
    const fake: Plugin = {
      ...brewPlugin,
      manifest: { ...brewPlugin.manifest, id: 'fake', configKeys: ['fake' as ApplistKey] },
    };
    expect(BundleSchema.safeParse({ fake: ['x'] }).success).toBe(false);
    expect(bundleSchemaFor([fake]).parse({ fake: ['x'] })).toMatchObject({ fake: ['x'] });
  });

  it('reports pins.appstore as inert', () => {
    const bundle = BundleSchema.parse({ pins: { appstore: { Xcode: '16' }, npm: { tsx: '4' } } });
    expect(inertPinWarnings(bundle)).toEqual([
      'pins.appstore has no effect: appstore packages cannot be pinned',
    ]);
  });
});
