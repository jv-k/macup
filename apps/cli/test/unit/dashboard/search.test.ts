// Where the search and track overlay can search (ADR 0064, #264): every
// backend that can search and track on the ALL tab, the tab's own backend
// elsewhere, and one target for each subtype of a backend that has several.

import { describe, expect, it } from 'vitest';
import appstore from '../../../plugins/appstore';
import brew from '../../../plugins/brew';
import npm from '../../../plugins/npm';
import { searchTargets } from '../../../src/dashboard/search';

const PLUGINS = [brew, npm, appstore];

describe('searchTargets', () => {
  it.each([
    ['all', ['brew formulas', 'brew casks', 'npm']],
    ['brew', ['brew formulas', 'brew casks']],
    ['npm', ['npm']],
    // The App Store cannot search, so its tab offers nothing.
    ['appstore', []],
  ])('offers on the %s tab: %j', (tab, labels) => {
    expect(searchTargets(PLUGINS, tab).map((t) => t.label)).toEqual(labels);
  });
});
