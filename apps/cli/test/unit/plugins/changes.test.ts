import { describe, expect, it } from 'vitest';
import { changesFrom } from '../../../src/plugins/changes';

describe('changesFrom (#12)', () => {
  // Catches a repository spelling from npm or PyPI metadata that yields a
  // broken link, a GitHub one that misses its releases page, a non-GitHub
  // download offered as the link, or a non-URL that yields a link at all.
  it.each([
    [['git+https://github.com/eslint/eslint.git'], [], 'https://github.com/eslint/eslint/releases'],
    [['git://github.com/foo/bar.git'], [], 'https://github.com/foo/bar/releases'],
    [['ssh://git@github.com/foo/bar.git'], [], 'https://github.com/foo/bar/releases'],
    [['git@github.com:foo/bar.git'], [], 'https://github.com/foo/bar/releases'],
    [['github:foo/bar'], [], 'https://github.com/foo/bar/releases'],
    [['foo/bar'], [], 'https://github.com/foo/bar/releases'],
    [['https://github.com/foo/bar/tree/main/pkg'], [], 'https://github.com/foo/bar/releases'],
    [['git+https://gitlab.com/foo/bar.git#main'], [], 'https://gitlab.com/foo/bar'],
    [['https://www.mozilla.org/firefox/'], [], 'https://www.mozilla.org/firefox/'],
    [
      ['https://docs.example', 'https://github.com/foo/bar'],
      [],
      'https://github.com/foo/bar/releases',
    ],
    [
      ['https://git-scm.com'],
      ['https://github.com/git/git/archive/v2.tar.gz'],
      'https://github.com/git/git/releases',
    ],
    [['https://example.org'], ['https://cdn.example.org/x-1.0.dmg'], 'https://example.org'],
    [[undefined], ['https://cdn.example.org/x-1.0.dmg'], undefined],
    [['\n'], [], undefined],
    [['not a url'], [], undefined],
  ])('pages %j, sources %j give %j', (pages, sources, expected) => {
    expect(changesFrom(pages, sources)?.url).toBe(expected);
  });
});
