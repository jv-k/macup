// No blank panel names a key (#479, the owner's rule in #445): a key hint
// shows only in the hint line and the help, so a blank state says what to do
// next in words and carries no key list.

import { describe, expect, it } from 'vitest';
import {
  type BlankState,
  NOTHING_SELECTED,
  NO_OUTPUT,
  type TableBlankInput,
  noResults,
  searchFailed,
  tableBlank,
} from '../../../src/dashboard/blank';
import {
  NO_BUNDLES,
  NO_PACKAGES,
  planning,
  readFailed,
  reading,
} from '../../../src/dashboard/bundles-view';
import { type BackendCheck, CHECKING, type CheckProblem } from '../../../src/dashboard/checks';

const LOADED: BackendCheck = { state: 'loaded', statuses: [] };

/** An empty npm tab with nothing tracked, which each case below varies. */
const TABLE: TableBlankInput = {
  tab: 'npm',
  checks: new Map([['npm', LOADED]]),
  tracks: true,
  view: 'tracked',
  filter: undefined,
  trackable: true,
  spinner: '⠋',
};

/** The npm tab with its check in `check`, as `checkBackend` words each one. */
const npmCheck = (check: BackendCheck): BlankState =>
  tableBlank({ ...TABLE, checks: new Map([['npm', check]]) });

/** The problems as `checkBackend` words them, which names no key (#518). */
const TIMED_OUT: CheckProblem = {
  state: 'timed-out',
  reason: 'The npm check took longer than 30 seconds.',
};
const FAILED: CheckProblem = {
  state: 'failed',
  reason: 'The npm check failed. Fixture miss',
  detail: 'Fixture miss',
};
const UNAVAILABLE: CheckProblem = {
  state: 'unavailable',
  reason: 'The npm command is not installed. Install it, or remove npm from the applist.',
};

/**
 * A key, named or implied: a key's name, "press", an arrow, or a lone key
 * character. A lone "a" counts only where a hint would put it, before its
 * action's capitalised word or at the end, so the article stays allowed.
 */
const KEYS = [
  /\b(esc|escape|tab|enter|return|space|shift|ctrl|alt|cmd|press)\b/i,
  /(^|\s)[b-z?/](?=[\s.,;:]|$)/,
  /(^|\s)a(?=\s+[A-Z]|\s*$)/,
  /[↑↓←→]/,
];

describe('the blank states', () => {
  it.each<[string, BlankState]>([
    ['a filter that matches nothing', tableBlank({ ...TABLE, filter: 'zzz' })],
    [
      'the ALL tab while backends check',
      tableBlank({ ...TABLE, tab: 'all', checks: new Map([['npm', CHECKING]]) }),
    ],
    ['a backend tab while it checks', npmCheck(CHECKING)],
    ['a backend that tracks nothing', tableBlank({ ...TABLE, tab: 'xcode', tracks: false })],
    ['nothing installed', tableBlank({ ...TABLE, view: 'installed' })],
    [
      'nothing installed, with no view to switch to',
      tableBlank({ ...TABLE, view: 'installed', trackable: false }),
    ],
    ['nothing tracked', tableBlank(TABLE)],
    ['nothing tracked, with no view to switch to', tableBlank({ ...TABLE, trackable: false })],
    ['nothing selected', NOTHING_SELECTED],
    ['no output yet', NO_OUTPUT],
    ['no search results', noResults('npm', 'zzz')],
    ['a search that failed', searchFailed('The npm search failed. Fixture miss')],
    ['the bundles being read', reading('⠋')],
    ['the bundles not read', readFailed('state.yaml is not valid YAML')],
    ['no bundles', NO_BUNDLES],
    ['an open bundle with no package', NO_PACKAGES],
    ['a bundle plan running', planning('bundle-install', 'web', '⠋')],
  ])('%s names no key and carries no key list', (_, state) => {
    expect('keys' in state).toBe(false);
    for (const text of [state.title, state.why, state.next ?? ''])
      for (const key of KEYS) expect(text).not.toMatch(key);
  });

  // checks.ts owns each problem's sentence (#518), so the panel says the
  // check's reason as it is and words none of its own.
  it.each([UNAVAILABLE, TIMED_OUT, FAILED])('says the $state check in its own words', (check) => {
    expect(npmCheck(check).why).toBe(check.reason);
  });

  // The bundles tab reads again on r only while no verb runs, and its failed
  // read can show while one does, so its words offer nothing to do.
  it('offers no action when the bundles were not read', () => {
    expect(readFailed('state.yaml is not valid YAML').next).toBeUndefined();
  });
});

describe('the ALL tab with every plugin disabled (ADR 0099)', () => {
  it('says every plugin is off and how to turn one on, not that nothing is tracked', () => {
    const state = tableBlank({ ...TABLE, tab: 'all', checks: new Map(), everyDisabled: true });
    expect(state).toMatchObject({ title: 'Every plugin is disabled' });
    expect(state.next).toContain('plugins.disabled');
  });
});
