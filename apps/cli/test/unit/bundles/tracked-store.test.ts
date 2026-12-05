// #433: the bundle view names who claims each tracked name, and which adopted
// bundles contribute nothing, so the Drift module can tell an applist entry
// from a bundle's. Driven over a hand-built AdoptedSet: no resolve, no state
// file. The Dashboard's round opener (#434) opens a real set in a mkdtemp
// sandbox, over a runner that records nothing.

import { describe, expect, it } from 'vitest';
import { type AdoptedBundle, type AdoptedSet, claimsOn } from '../../../src/bundles/adopted';
import { identityRuleFor } from '../../../src/bundles/package';
import { emptyState } from '../../../src/bundles/state';
import { createRoundOpener, trackedView } from '../../../src/bundles/tracked-store';
import type { ApplistKey } from '../../../src/config/schema';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import type { PolicyStore } from '../../../src/plugins/operations';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { ownName, pinFor } from '../../../src/plugins/selection';
import { bundleSandbox } from '../../fixtures/bundle-sandbox';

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
    stateFile: emptyState(),
    statePath: '/nowhere/state.yaml',
    literal: literal.map(formula),
    stateOnly: [],
    noState: [],
    residue: [],
    identity: identityRuleFor(BUILTIN_PLUGINS),
  };
}

// The literal store, as a live object the test can write to after the view opens.
function applistOf(
  tracked: Partial<Record<ApplistKey, string[]>>,
  pins: Record<string, string> = {},
): PolicyStore {
  return {
    list: (key) => tracked[key] ?? [],
    selectionFor: () => ({ pinned: new Map(Object.entries(pins)), skipped: new Set<string>() }),
  };
}

describe('trackedView claims', () => {
  it('names the applist first, then each adopted bundle that lists the package, by identity, as claimsOn does', () => {
    // The applist spells wget with its tap, and work spells git with its tap.
    const set = adopted(
      [bundle('dev', ['wget', 'git']), bundle('work', ['jv-k/tap/git'])],
      ['jv-k/tap/wget'],
    );
    const view = trackedView(applistOf({ [FORMULAS]: ['jv-k/tap/wget'] }), set);

    expect(view.claims?.(FORMULAS, 'wget')).toEqual(['applist', 'dev']);
    expect(view.claims?.(FORMULAS, 'git')).toEqual(['dev', 'work']);
    expect(view.claims?.(FORMULAS, 'ripgrep')).toEqual([]);
    for (const name of ['wget', 'git', 'ripgrep']) {
      expect(view.claims?.(FORMULAS, name)).toEqual(claimsOn(set, formula(name)));
    }
  });

  it('reads the applist claim from the literal store live, not from the resolve-time snapshot', () => {
    const tracked: Partial<Record<ApplistKey, string[]>> = { [FORMULAS]: [] };
    const view = trackedView(applistOf(tracked), adopted([bundle('dev', ['jq'])]));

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
    const view = trackedView(applistOf({}), set);

    expect(view.unresolved?.()).toEqual([
      { ref: 'work', reason: 'not cached: run `macup bundle fetch work`' },
    ]);
  });
});

// #429: an adopted bundle lists an App Store app by id under a label, and the
// host matches the listed app by that id, so the view gives it with the label.
describe('trackedView id', () => {
  it('gives the App Store id an adopted bundle lists a label under, and none for a name without one', () => {
    const slides = { target: 'appstore', name: 'Slides', id: '409183694' };
    const set = adopted([bundle('dev', ['git'], { packages: [formula('git'), slides] })]);
    const view = trackedView(applistOf({ appstore: ['Pages'] }), set);

    expect(view.list('appstore')).toEqual(['Pages', 'Slides']);
    expect(view.id?.('appstore', 'Slides')).toBe('409183694');
    expect(view.id?.('appstore', 'Pages')).toBeUndefined();
    expect(view.id?.(FORMULAS, 'git')).toBeUndefined();
  });
});

// #434: the Dashboard opens the adopted set again for each round, and only
// the first open prints, before the screen is taken (ADR 0093).
describe('createRoundOpener', () => {
  const box = bundleSandbox();

  it.each([
    {
      case: 'a first round that adopts',
      first: ['gone'],
      said: ['bundle "gone" does not resolve'],
    },
    // A bundle installed from the tab is adopted only in a later round, with the screen up.
    { case: 'a first round that adopts nothing', first: [], said: [] },
  ])(
    'opens the set again on every call, and warns only on the first, after $case',
    async ({ first, said }) => {
      await box.bundle('dev', { brew: { formulas: ['jq'] } });
      const warned: string[] = [];
      const open = createRoundOpener({
        env: box.env,
        home: box.home,
        cwd: box.home,
        exec: new FixtureExecRunner({ fixtures: [] }),
        applistPath: () => `${box.home}/applist.yaml`,
        warn: (line) => warned.push(line),
        fail: () => warned.push('fail'),
      });

      const opened = await open(await box.applist({ bundles: first }));
      const next = await open(await box.applist({ bundles: ['gone', 'dev'] }));

      expect(warned).toEqual(said.map((line) => expect.stringContaining(line)));
      expect(opened.set.bundles.map((b) => b.ref)).toEqual(first);
      expect(next.set.bundles.map((b) => b.ref)).toEqual(['gone', 'dev']);
      expect(next.view.list(FORMULAS)).toEqual(['jq']);
    },
  );
});

describe('trackedView selectionFor', () => {
  it('keeps a kind-less bundle pin flat, so it covers every subtype (#473)', () => {
    const pins = [
      { target: 'brew', name: 'git', version: '2.40' },
      { target: 'brew', kind: 'cask', name: 'zed', version: '0.1' },
    ];
    const view = trackedView(applistOf({}), adopted([bundle('dev', ['git'], { pins })]));

    const policy = view.selectionFor('brew');
    expect([...policy.pinned]).toEqual([['git', '2.40']]);
    expect([...(policy.bySubtype?.keys() ?? [])]).toEqual(['casks']);
  });

  // #485: a bundle lists an App Store app by id under a label, so its pin on
  // the label holds the app `mas list` prints under another name, and an
  // applist pin on that id still wins.
  it.each<{ case: string; applist: Record<string, string>; pin: string }>([
    { case: 'the bundle pin on its label', applist: {}, pin: '13.0.0' },
    {
      case: 'an applist pin on its id, over the bundle pin',
      applist: { '409183694': '12.0.0' },
      pin: '12.0.0',
    },
  ])('holds the relabelled app at $case', ({ applist, pin }) => {
    const slides = { target: 'appstore', name: 'Slides', id: '409183694' };
    const pins = [{ target: 'appstore', name: 'Slides', version: '13.0.0' }];
    const set = adopted([bundle('dev', [], { packages: [slides], pins })]);
    const view = trackedView(applistOf({}, applist), set);

    const keynote = { name: 'Keynote', id: '409183694' };
    expect(pinFor(view.selectionFor('appstore'), keynote, ownName)).toBe(pin);
  });
});
