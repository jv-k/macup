import { describe, expect, it } from 'vitest';
import { getCommit, getVersion, getVersionLabel } from '../../src/version';

describe('getVersion', () => {
  it('returns a semver-looking string', () => {
    const v = getVersion();
    expect(v).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe('getVersionLabel', () => {
  it('puts the build tag after the version', () => {
    expect(getVersionLabel('abc1234')).toBe(`${getVersion()} (abc1234)`);
  });

  it('is the bare version when there is no build tag', () => {
    expect(getVersionLabel(undefined)).toBe(getVersion());
  });

  // Nothing defines the tag when the tests run from source.
  it('has no build tag from source', () => {
    expect(getCommit()).toBeUndefined();
    expect(getVersionLabel()).toBe(getVersion());
  });
});
