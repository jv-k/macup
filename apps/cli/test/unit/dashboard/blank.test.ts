// No empty state names a key (#479, the owner's rule in #445): a key hint
// shows only in the hint line and the help, so an empty state carries no key
// list. How each state draws is in test-dashboard/empty-states.test.tsx.

import { describe, expect, it } from 'vitest';
import {
  type BlankState,
  NO_RESULTS,
  type TableBlankInput,
  searchFailed,
  tableBlank,
} from '../../../src/dashboard/blank';
import {
  NO_BUNDLES,
  NO_PACKAGES,
  READING,
  planning,
  readFailed,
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
  reason: 'The npm command is not installed. Install it, or disable npm in Settings (alt+,).',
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
    ['nothing tracked', tableBlank(TABLE)],
    ['no search results', NO_RESULTS],
    ['a search that failed', searchFailed('The npm search failed. Fixture miss')],
    ['the bundles being read', READING],
    ['the bundles not read', readFailed('state.yaml is not valid YAML')],
    ['no bundles', NO_BUNDLES],
    ['an open bundle with no package', NO_PACKAGES],
    ['a bundle plan running', planning('bundle-install', 'web')],
  ])('%s names no key and carries no key list', (_, state) => {
    expect('keys' in state).toBe(false);
    for (const text of [state.title, state.problem?.reason ?? ''])
      for (const key of KEYS) expect(text).not.toMatch(key);
  });

  // checks.ts owns each problem's sentence (#518), so the card says the
  // check's reason as it is and words none of its own.
  it.each([UNAVAILABLE, TIMED_OUT, FAILED])('says the $state check in its own words', (check) => {
    expect(npmCheck(check).problem?.reason).toBe(check.reason);
  });

  // Catches a subtype with no rows drawn as the whole plugin's empty state,
  // which says the plugin tracks nothing while its other subtype has rows,
  // and a subtype's state that hides a check still running or one that failed.
  it.each<[string, BackendCheck, string]>([
    ['checked', LOADED, 'No Casks'],
    ['checking', CHECKING, 'Checking…'],
    ['failed', FAILED, 'Check failed'],
  ])('draws an empty subtype under a %s check as its own state', (_, check, title) => {
    const state = tableBlank({
      ...TABLE,
      tab: 'npm',
      checks: new Map([['npm', check]]),
      subtype: 'Casks',
    });
    expect(state.title).toBe(title);
  });
});

describe('the ALL tab with every plugin disabled (ADR 0099)', () => {
  it('says every plugin is off and how to turn one on, not that nothing is tracked', () => {
    const state = tableBlank({ ...TABLE, tab: 'all', checks: new Map(), everyDisabled: true });
    expect(state).toMatchObject({ title: 'Every plugin is disabled' });
    expect(state.problem?.reason).toContain('Press alt+, to open Settings');
  });
});

describe('the ALL tab with nothing tracked (#740)', () => {
  // Catches the way back shown where rows exist but a filter or the view
  // hides them, or on a plugin's own tab, and missing from an empty applist.
  const ALL = { ...TABLE, tab: 'all', checks: new Map() };
  it.each<[string, TableBlankInput, string, string | undefined]>([
    [
      'an empty applist',
      { ...ALL, tracksNothing: true },
      'Nothing tracked',
      'Run macup setup to scan this Mac, or press alt+a to see everything installed.',
    ],
    ['a filter', { ...ALL, tracksNothing: true, filter: 'zzz' }, 'No match', undefined],
    [
      'the All installed view',
      { ...ALL, tracksNothing: true, view: 'installed' },
      'Nothing installed',
      undefined,
    ],
    ['an applist that tracks some', { ...ALL, tracksNothing: false }, 'Nothing tracked', undefined],
    ['a plugin tab', { ...TABLE, tracksNothing: true }, 'Nothing tracked', undefined],
  ])('under %s says %s', (_, input, title, reason) => {
    const state = tableBlank(input);
    expect(state.title).toBe(title);
    expect(state.problem?.reason).toBe(reason);
  });
});
