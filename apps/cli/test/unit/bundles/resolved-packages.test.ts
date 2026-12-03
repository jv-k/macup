// ADR 0057: the preview lists each package as its plugin acts on it, with
// the bundle that first supplied it.
import { describe, expect, it } from 'vitest';
import { resolvedPackages } from '../../../src/bundles/resolve';

describe('resolvedPackages', () => {
  it('gives brew kinds from the subtype table, the App Store id and label, and the from bundle', () => {
    const flat = {
      packages: [
        { key: 'brew.formulas', name: 'git', from: 'base' },
        { key: 'brew.casks', name: 'iterm2', from: 'dev' },
        { key: 'appstore', id: '497799835', name: 'Xcode', from: 'base' },
        { key: 'npm', name: 'tsx', from: 'dev' },
      ],
      pins: [],
    };
    expect(resolvedPackages(flat)).toEqual({
      brew: [
        { ref: { kind: 'formula', subtype: 'formulas', name: 'git' }, from: 'base' },
        { ref: { kind: 'cask', subtype: 'casks', name: 'iterm2' }, from: 'dev' },
      ],
      appstore: [{ ref: { kind: 'appstore', id: '497799835', name: 'Xcode' }, from: 'base' }],
      npm: [{ ref: { kind: 'npm', name: 'tsx' }, from: 'dev' }],
    });
  });
});
