// ADR 0041: the bundle derives its target keys from the plugin manifests and
// the applist keeps a literal list. This holds the two together, and when they
// drift it names the key a plugin author has to add.
import { describe, expect, it } from 'vitest';
import { BUNDLE_TARGET_KEYS } from '../../../src/bundles/schema';
import { packageBlockDrift } from '../../../src/config/package-block';
import { ApplistKeySchema } from '../../../src/config/schema';

describe('package block conformance', () => {
  it('the derived bundle block and the static applist block have the same keys', () => {
    expect(packageBlockDrift(BUNDLE_TARGET_KEYS, ApplistKeySchema.options)).toEqual([]);
  });

  it.each([
    ['the applist', [...BUNDLE_TARGET_KEYS, 'mise'], ApplistKeySchema.options, 'mise'],
    [
      'the bundle',
      BUNDLE_TARGET_KEYS.filter((k) => k !== 'cargo'),
      ApplistKeySchema.options,
      'cargo',
    ],
  ])('names the key when %s drops it', (_side, bundleKeys, applistKeys, missing) => {
    const drift = packageBlockDrift(bundleKeys, applistKeys);
    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatch(new RegExp(`^${missing}: `));
  });
});
