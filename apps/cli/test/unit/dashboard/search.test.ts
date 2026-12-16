// Where the search overlay searches, and what it does with what it found
// (ADR 0064, ADR 0107): the tab decides who answers, a plugin with subtypes
// follows its Display card, every target's results show grouped in the
// targets' order, and a pick names its target, with an App Store app's id.

import { describe, expect, it } from 'vitest';
import appstore from '../../../plugins/appstore';
import brew from '../../../plugins/brew';
import go from '../../../plugins/go';
import npm from '../../../plugins/npm';
import pnpm from '../../../plugins/pnpm';
import {
  type Overlay,
  type SearchTarget,
  highlighted,
  hitKey,
  hits,
  overlayHints,
  picked,
  picksOf,
  searchTargets,
  searchTitle,
  targetLines,
} from '../../../src/dashboard/search';
import type { SearchOutcome } from '../../../src/dashboard/session';

const PLUGINS = [brew, npm, pnpm, appstore, go];

const labels = (targets: readonly SearchTarget[]) => targets.map((t) => t.label);

describe('searchTargets', () => {
  it.each([
    // The ALL tab searches every plugin that can, and brew's every subtype.
    ['all', undefined, ['brew formulas', 'brew casks', 'npm', 'pnpm', 'appstore']],
    // A plugin's tab searches what its Display card shows.
    ['brew', undefined, ['brew formulas', 'brew casks']],
    ['brew', 'casks', ['brew casks']],
    ['brew', 'formulas', ['brew formulas']],
    ['npm', undefined, ['npm']],
    ['appstore', undefined, ['appstore']],
    // go has no search (ADR 0107), so its tab offers nothing.
    ['go', undefined, []],
  ])('on the %s tab with %s shown, searches %j', (tab, subtype, want) => {
    expect(labels(searchTargets(PLUGINS, tab, subtype))).toEqual(want);
  });

  it('names the search after its one target, its one plugin, or ALL', () => {
    expect(searchTitle(searchTargets(PLUGINS, 'brew', 'casks'))).toBe('BREW CASKS');
    expect(searchTitle(searchTargets(PLUGINS, 'brew'))).toBe('BREW');
    expect(searchTitle(searchTargets(PLUGINS, 'all'))).toBe('ALL');
  });
});

const NPM: SearchTarget = { backend: 'npm', label: 'npm' };
const PNPM: SearchTarget = { backend: 'pnpm', label: 'pnpm' };
const APPS: SearchTarget = { backend: 'appstore', label: 'appstore' };
const CASKS: SearchTarget = { backend: 'brew', subtype: 'casks', label: 'brew casks' };

const found = (...names: string[]): SearchOutcome => ({
  kind: 'found',
  results: names.map((name) => ({ name })),
});

const results = (
  targets: readonly SearchTarget[],
  outcomes: readonly (SearchOutcome | undefined)[],
  cursor = 0,
): Overlay => ({ step: 'results', targets, query: 'q', outcomes, cursor });

describe('what the targets found', () => {
  // npm and pnpm search one registry, so a name shows under each (ADR 0107),
  // and each is its own mark, so the group picked decides the installer.
  it('lists each target in turn, the same name under npm and under pnpm', () => {
    const overlay = results([NPM, PNPM], [found('prettier', 'eslint'), found('prettier')]);
    const all = hits(overlay);
    expect(all.map((h) => `${h.target.label} ${h.result.name}`)).toEqual([
      'npm prettier',
      'npm eslint',
      'pnpm prettier',
    ]);
    expect(new Set(all.map(hitKey)).size).toBe(3);
  });

  // A target still searching, failed or empty says so on its own line, and
  // holds back no other target's results.
  it('gives each target with nothing to list its own line', () => {
    const overlay = results(
      [NPM, CASKS, APPS, PNPM],
      [found('prettier'), undefined, { kind: 'failed', reason: 'mas is not installed' }, found()],
    );
    expect(hits(overlay)).toHaveLength(1);
    expect(targetLines(overlay).map((l) => `${l.target.label} ${l.kind}`)).toEqual([
      'brew casks searching',
      'appstore failed',
      'pnpm none',
    ]);
  });
});

describe('picks', () => {
  const overlay = results(
    [APPS, CASKS],
    [
      {
        kind: 'found',
        results: [
          { name: 'Things 3', id: '904280696' },
          { name: 'Slack', id: '803453959' },
        ],
      },
      found('iterm2', 'iterm2@beta'),
    ],
    2,
  );

  it('picks the result at the cursor when nothing is marked', () => {
    expect(picksOf(picked(overlay, new Set()))).toEqual([
      { backend: 'brew', subtype: 'casks', names: ['iterm2'] },
    ]);
  });

  // An App Store pick carries its id, so tracking it writes `{ name, id }` (ADR 0090).
  it('groups the marked results by target, with each App Store id', () => {
    const marked = new Set(
      hits(overlay)
        .filter((h) => h.result.name !== 'Slack')
        .map(hitKey),
    );
    expect(picksOf(picked(overlay, marked))).toEqual([
      { backend: 'appstore', names: ['Things 3'], ids: { 'Things 3': '904280696' } },
      { backend: 'brew', subtype: 'casks', names: ['iterm2', 'iterm2@beta'] },
    ]);
  });

  it('leaves out what keep refuses, as Track only does for what is tracked', () => {
    const all = hits(overlay);
    expect(picksOf(all, (h) => h.target.backend !== 'appstore')).toEqual([
      { backend: 'brew', subtype: 'casks', names: ['iterm2', 'iterm2@beta'] },
    ]);
  });
});

describe('hints', () => {
  it.each([
    ['typing', { step: 'query', targets: [NPM] } as Overlay, ['enter Search', 'esc Close']],
    ['searching', results([NPM], [undefined]), ['esc Close']],
    [
      'with results',
      results([NPM], [found('prettier')]),
      ['↑↓ Move', 'space Mark', 'enter Add', 'esc Close'],
    ],
    [
      'asking what to do',
      { ...results([NPM], [found('prettier')]), choosing: 0 } as Overlay,
      ['↑↓ Move', 'enter Choose', 'esc Back'],
    ],
  ])('offers the keys for %s', (_, overlay, want) => {
    expect(overlayHints(overlay).map((h) => `${h.key} ${h.action}`)).toEqual(want);
  });
});

// The highlighted result is the Info sidebar's package in the search (#561).
// Catches a result keyed apart from the package table's row for the same
// package, so its info would run again or show another kind's, and a
// package offered before there are results to highlight.
describe('highlighted', () => {
  it.each([
    [
      'a brew cask, keyed as the casks table keys it',
      results([CASKS], [found('iterm2', 'iterm2@beta')], 1),
      { key: 'brew:cask:iterm2@beta', backend: 'brew', name: 'iterm2@beta', subtype: 'casks' },
    ],
    [
      'an npm package',
      results([NPM], [found('prettier', 'typescript')], 1),
      { key: 'npm:npm:typescript', backend: 'npm', name: 'typescript' },
    ],
    [
      'the pnpm one after npm’s, from the group it sits in',
      results([NPM, PNPM], [found('prettier'), found('prettier')], 1),
      { key: 'pnpm:pnpm:prettier', backend: 'pnpm', name: 'prettier' },
    ],
    ['nothing while the query is typed', { step: 'query', targets: [NPM] } as Overlay, undefined],
  ] as const)('%s', (_, overlay, subject) => {
    expect(highlighted(overlay, PLUGINS)).toEqual(subject);
  });
});
