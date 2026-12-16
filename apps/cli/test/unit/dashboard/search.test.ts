// Where the search and track overlay can search (ADR 0064, #264): every
// backend that can search and track on the ALL tab, the tab's own backend
// elsewhere, and one target for each subtype of a backend that has several.

import { describe, expect, it } from 'vitest';
import appstore from '../../../plugins/appstore';
import brew from '../../../plugins/brew';
import go from '../../../plugins/go';
import npm from '../../../plugins/npm';
import { type Overlay, highlighted, searchTargets } from '../../../src/dashboard/search';

const PLUGINS = [brew, npm, appstore, go];

describe('searchTargets', () => {
  it.each([
    ['all', ['brew formulas', 'brew casks', 'npm', 'appstore']],
    ['brew', ['brew formulas', 'brew casks']],
    ['npm', ['npm']],
    ['appstore', ['appstore']],
    // go has no search (ADR 0107), so its tab offers nothing.
    ['go', []],
  ])('offers on the %s tab: %j', (tab, labels) => {
    expect(searchTargets(PLUGINS, tab).map((t) => t.label)).toEqual(labels);
  });
});

// The highlighted result is the Info sidebar's package in the search (#561).
// Catches a result keyed apart from the package table's row for the same
// package, so its info would run again or show another kind's, and a
// package offered before there are results to highlight.
describe('highlighted', () => {
  const results = (backend: string, subtype: string | undefined, names: string[]): Overlay => ({
    step: 'results',
    target: { backend, ...(subtype === undefined ? {} : { subtype }), label: backend },
    query: 'q',
    outcome: { kind: 'found', results: names.map((name) => ({ name })) },
    cursor: 1,
  });
  it.each([
    [
      'a brew cask, keyed as the casks table keys it',
      results('brew', 'casks', ['iterm2', 'iterm2@beta']),
      { key: 'brew:cask:iterm2@beta', backend: 'brew', name: 'iterm2@beta', subtype: 'casks' },
    ],
    [
      'an npm package',
      results('npm', undefined, ['prettier', 'typescript']),
      { key: 'npm:npm:typescript', backend: 'npm', name: 'typescript' },
    ],
    [
      'nothing while the query is typed',
      { step: 'query', target: { backend: 'npm', label: 'npm' } },
      undefined,
    ],
  ] as const)('%s', (_, overlay, subject) => {
    expect(highlighted(overlay as Overlay, PLUGINS)).toEqual(subject);
  });
});
