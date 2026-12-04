// #433: the bundle view names who claims each tracked name, and which adopted
// bundles contribute nothing, so the Drift module can tell an applist entry
// from a bundle's. Driven over a hand-built AdoptedSet: no resolve, no state
// file.

import { describe, expect, it } from 'vitest';
import { type AdoptedBundle, type AdoptedSet, claimsOn } from '../../../src/bundles/adopted';
import { identityRuleFor } from '../../../src/bundles/resolve';
import { trackedView } from '../../../src/bundles/tracked-store';
import type { ApplistKey } from '../../../src/config/schema';
import type { PolicyStore } from '../../../src/plugins/operations';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';

const FORMULAS = 'brew.formulas' as ApplistKey;
const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });

function bundle(ref: string, names: string[], over: Partial<AdoptedBundle> = {}): AdoptedBundle {
  return {
    ref,
    packages: names.map(formula),
    pins: [],
    warnings: [],
    shadows: [],
    surplus: [],
    ...over,
  };
}

function adopted(bundles: AdoptedBundle[], literal: string[] = []): AdoptedSet {
  return {
    bundles,
    state: 'valid',
    stateIssues: [],
    literal: literal.map(formula),
    stateOnly: [],
    noState: [],
    residue: [],
    identity: identityRuleFor(BUILTIN_PLUGINS),
  };
}

// The literal store, as a live object the test can write to after the view opens.
function literalStore(tracked: Partial<Record<ApplistKey, string[]>>): PolicyStore {
  return {
    list: (key) => tracked[key] ?? [],
    selectionFor: () => ({ pinned: new Map(), skipped: new Set<string>() }),
  };
}

describe('trackedView claims', () => {
  it('names the applist first, then each adopted bundle that lists the package, by identity, as claimsOn does', () => {
    // The applist spells wget with its tap, and work spells git with its tap.
    const set = adopted(
      [bundle('dev', ['wget', 'git']), bundle('work', ['jv-k/tap/git'])],
      ['jv-k/tap/wget'],
    );
    const view = trackedView(literalStore({ [FORMULAS]: ['jv-k/tap/wget'] }), set);

    expect(view.claims?.(FORMULAS, 'wget')).toEqual(['applist', 'dev']);
    expect(view.claims?.(FORMULAS, 'git')).toEqual(['dev', 'work']);
    expect(view.claims?.(FORMULAS, 'ripgrep')).toEqual([]);
    for (const name of ['wget', 'git', 'ripgrep']) {
      expect(view.claims?.(FORMULAS, name)).toEqual(claimsOn(set, formula(name)));
    }
  });

  it('reads the applist claim from the literal store live, not from the resolve-time snapshot', () => {
    const tracked: Partial<Record<ApplistKey, string[]>> = { [FORMULAS]: [] };
    const view = trackedView(literalStore(tracked), adopted([bundle('dev', ['jq'])]));

    tracked[FORMULAS] = ['jq'];

    expect(view.claims?.(FORMULAS, 'jq')).toEqual(['applist', 'dev']);
  });
});

describe('trackedView unresolved', () => {
  it('lists only the dangling bundles with no last-known set to stand in', () => {
    const lastKnown = {
      source: { kind: 'file' as const, origin: '/bundles/old.yaml' },
      resolvedAt: '2026-12-01T00:00:00Z',
      packages: [formula('git')],
      pins: [],
    };
    const set = adopted([
      bundle('dev', ['git']),
      bundle('old', ['git'], { dangling: 'old.yaml is gone', lastKnown }),
      bundle('work', [], { dangling: 'not cached: run `macup bundle fetch work`' }),
    ]);
    const view = trackedView(literalStore({}), set);

    expect(view.unresolved?.()).toEqual([
      { ref: 'work', reason: 'not cached: run `macup bundle fetch work`' },
    ]);
  });
});
