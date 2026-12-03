import { describe, expect, it } from 'vitest';
import { changesUrl } from '../../../src/plugins/changes';

describe('changesUrl (#12)', () => {
  // Catches a repository spelling from npm or PyPI metadata that yields a
  // broken link, a GitHub one that misses its releases page, or a non-URL
  // that yields a link at all.
  it.each([
    ['git+https://github.com/eslint/eslint.git', 'https://github.com/eslint/eslint/releases'],
    ['git://github.com/foo/bar.git', 'https://github.com/foo/bar/releases'],
    ['ssh://git@github.com/foo/bar.git', 'https://github.com/foo/bar/releases'],
    ['git@github.com:foo/bar.git', 'https://github.com/foo/bar/releases'],
    ['github:foo/bar', 'https://github.com/foo/bar/releases'],
    ['foo/bar', 'https://github.com/foo/bar/releases'],
    ['https://github.com/foo/bar/tree/main/packages/baz', 'https://github.com/foo/bar/releases'],
    ['git+https://gitlab.com/foo/bar.git#main', 'https://gitlab.com/foo/bar'],
    ['https://www.mozilla.org/firefox/', 'https://www.mozilla.org/firefox/'],
    ['\n', undefined],
    ['not a url', undefined],
  ])('%j gives %j', (raw, expected) => {
    expect(changesUrl(raw)).toBe(expected);
  });
});
