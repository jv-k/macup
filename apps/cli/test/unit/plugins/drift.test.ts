// #433: the one comparison `macup diff` and bare `macup init` read. Hand-built
// scans and a test-object tracked store, so each rule is pinned here once and
// the command suites test only their rendering, consent and writes.

import { describe, expect, it } from 'vitest';
import type { ApplistKey } from '../../../src/config/schema';
import type { DetectionPlan } from '../../../src/plugins/detect';
import { driftOf, remediesOf } from '../../../src/plugins/drift';
import type { TrackedStore } from '../../../src/plugins/operations';

const FORMULAS = 'brew.formulas' as ApplistKey;
const NPM = 'npm' as ApplistKey;

const tapless = (name: string): string => name.split('/').at(-1) ?? name;

// One brew key the scan covered: its leaves filed, its full listing and the
// tap naming rule recorded, as detectInstalled does with the full listing.
function brewPlan(leaves: string[], installed: string[] = leaves): DetectionPlan {
  return {
    groups: [
      { pluginId: 'brew', displayName: 'brew', subtype: 'formulas', key: FORMULAS, names: leaves },
    ],
    scanned: [FORMULAS],
    unavailable: [],
    failed: [],
    listings: { [FORMULAS]: { installed, identity: tapless } },
  };
}

// A store with only list(): the literal applist, as init and diff hand it today.
const literal = (tracked: Partial<Record<ApplistKey, string[]>>): TrackedStore => ({
  list: (key) => tracked[key] ?? [],
});

describe('driftOf', () => {
  it('names each side of the drift, the claims on each missing name, and what init and --prune may touch', () => {
    // The view lists git and jq from the dev bundle, wget from the applist
    // and dev both. ripgrep is installed and nothing claims it.
    const claims: Record<string, string[]> = {
      git: ['dev'],
      jq: ['dev'],
      wget: ['applist', 'dev'],
    };
    const store: TrackedStore = {
      list: (key) => (key === FORMULAS ? ['wget', 'git', 'jq'] : []),
      claims: (_key, name) => claims[name] ?? [],
      unresolved: () => [{ ref: 'work', reason: 'run `macup bundle fetch work`' }],
    };

    const drift = driftOf(brewPlan(['git', 'ripgrep']), store);

    expect(drift.perKey).toEqual([
      {
        key: FORMULAS,
        untracked: ['ripgrep'],
        missing: [
          { name: 'wget', claims: ['applist', 'dev'] },
          { name: 'jq', claims: ['dev'] },
        ],
        additions: ['ripgrep'],
        prunable: ['wget'],
      },
    ]);
    expect(drift.unresolved).toEqual([{ ref: 'work', reason: 'run `macup bundle fetch work`' }]);
  });

  it('reads a store with only list() as the applist: every missing name is its claim, and nothing is unresolved', () => {
    const drift = driftOf(brewPlan(['git']), literal({ [FORMULAS]: ['git', 'wget'] }));

    expect(drift.perKey[0]?.missing).toEqual([{ name: 'wget', claims: ['applist'] }]);
    expect(drift.perKey[0]?.prunable).toEqual(['wget']);
    expect(drift.unresolved).toEqual([]);
  });

  it('reports nothing missing, and nothing to report, under a key the scan filed but did not cover (#127)', () => {
    // npm's leaves were filed, but its full listing failed, so the key is not
    // covered: its tracked names cannot be tested and must never look stale.
    const plan: DetectionPlan = {
      groups: [{ pluginId: 'npm', displayName: 'npm', key: NPM, names: ['typescript'] }],
      scanned: [],
      unavailable: [],
      failed: [{ pluginId: 'npm', reason: 'listing broke' }],
    };

    const drift = driftOf(plan, literal({ [NPM]: ['nodemon'] }));

    expect(drift.perKey).toEqual([
      { key: NPM, untracked: [], missing: [], additions: ['typescript'], prunable: [] },
    ]);
  });

  it('matches a tap-qualified tracked name to its bare listed name, on both sides (#170)', () => {
    const drift = driftOf(brewPlan(['foo']), literal({ [FORMULAS]: ['jv-k/tap/foo'] }));

    expect(drift.perKey).toEqual([
      { key: FORMULAS, untracked: [], missing: [], additions: [], prunable: [] },
    ]);
  });

  it('judges a tracked name missing by the full listing, so a tracked dependency is installed (#178)', () => {
    const drift = driftOf(
      brewPlan(['ripgrep'], ['pcre2', 'ripgrep']),
      literal({ [FORMULAS]: ['ripgrep', 'pcre2', 'jq'] }),
    );

    expect(drift.perKey[0]?.missing).toEqual([{ name: 'jq', claims: ['applist'] }]);
  });
});

describe('remediesOf', () => {
  // The remedy follows the claim (ADR 0085): the applist's claim is resolved
  // per package, by install or untrack, and a bundle's by one bundle update.
  it.each([
    {
      rule: 'the applist alone: the package verbs, and no bundle',
      missing: [{ name: 'wget', claims: ['applist'] }],
      want: { packages: ['wget'], bundles: [] },
    },
    {
      rule: 'a bundle alone: no package verb, and one bundle update',
      missing: [{ name: 'wget', claims: ['dev'] }],
      want: { packages: [], bundles: ['dev'] },
    },
    {
      rule: 'both: the package verbs and the bundle update',
      missing: [{ name: 'wget', claims: ['applist', 'dev'] }],
      want: { packages: ['wget'], bundles: ['dev'] },
    },
    {
      rule: 'several names: each bundle once, in first-claim order',
      missing: [
        { name: 'wget', claims: ['work', 'dev'] },
        { name: 'jq', claims: ['applist', 'dev'] },
        { name: 'fd', claims: ['dev'] },
      ],
      want: { packages: ['jq'], bundles: ['work', 'dev'] },
    },
  ])('$rule', ({ missing, want }) => {
    expect(remediesOf(missing)).toEqual(want);
  });
});
