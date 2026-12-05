// #81, ADR 0063 and ADR 0080: the adopted set resolves every reference in
// `bundles:` offline and compares it with state.yaml. Every file lives under a
// mkdtemp sandbox, and the runner is a fixture runner with nothing recorded.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import {
  type AdoptedMachine,
  type AdoptedSet,
  claimsOn,
  openAdoptedSet,
} from '../../../src/bundles/adopted';
import type { BundleBody } from '../../../src/bundles/body';
import { type LastKnownSet, type State, statePath, writeState } from '../../../src/bundles/state';
import { bundlesDir } from '../../../src/config/paths';
import { InlineBundleSchema } from '../../../src/config/schema';
import { FixtureExecRunner } from '../../../src/exec/fixtures';

let home: string;
let env: Record<string, string>;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'macup-adopted-'));
  env = {
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_STATE_HOME: join(home, 'state'),
    XDG_CACHE_HOME: join(home, 'cache'),
  };
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function bundle(name: string, body: object): Promise<void> {
  const path = join(bundlesDir(env, home), `${name}.yaml`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, YAML.stringify(body));
}

const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });

function lastKnown(packages: LastKnownSet['packages'], pins: LastKnownSet['pins'] = []) {
  return {
    source: { kind: 'file' as const, origin: 'x' },
    resolvedAt: '2026-12-01T10:00:00Z',
    packages,
    pins,
  };
}

async function state(over: Partial<State>): Promise<void> {
  await writeState(statePath(env, home), {
    version: 1,
    provenance: [],
    residue: [],
    bundles: {},
    ...over,
  });
}

interface Open extends Partial<AdoptedMachine> {
  readonly refs?: readonly string[];
  readonly lists?: Record<string, string[]>;
  readonly definitions?: Readonly<Record<string, BundleBody>>;
}

function open(over: Open): Promise<AdoptedSet> {
  const { refs = [], lists = {}, definitions = {}, ...machine } = over;
  return openAdoptedSet(
    {
      list: (key) => lists[key] ?? [],
      adoptedBundles: () => refs,
      bundleDefinitions: () => definitions,
    },
    {
      applistPath: join(home, 'config', 'macup', 'applist.yaml'),
      env,
      home,
      cwd: home,
      exec: new FixtureExecRunner({ fixtures: [], onPath: ['curl'] }),
      ...machine,
    },
  );
}

describe('openAdoptedSet', () => {
  it('claims a shared package for both bundles and a literal entry for the applist, and passes the resolver warnings on', async () => {
    await bundle('a', { brew: { formulas: ['git', 'jq'] } });
    await bundle('b', { brew: { formulas: ['jq'] }, npm: ['tsx'] });
    const definitions = { a: InlineBundleSchema.parse({ brew: { formulas: ['git', 'jq'] } }) };

    const set = await open({ refs: ['a', 'b'], definitions, lists: { 'brew.formulas': ['git'] } });

    expect(set.bundles.map((b) => b.packages)).toEqual([
      [formula('git'), formula('jq')],
      [formula('jq'), { target: 'npm', name: 'tsx' }],
    ]);
    expect(claimsOn(set, formula('jq'))).toEqual(['a', 'b']);
    expect(claimsOn(set, formula('git'))).toEqual(['applist', 'a']);
    expect(claimsOn(set, formula('wget'))).toEqual([]);
    // The inline body shadows the file of the same name (ADR 0062).
    expect(set.bundles[0]?.warnings).toEqual([
      expect.stringContaining('bundle "a" is defined in 2 places'),
    ]);
  });

  it('degrades a dangling reference to its last-known set, and one with none contributes nothing', async () => {
    const pin = { target: 'brew', name: 'node', version: '22' };
    await state({ bundles: { kept: lastKnown([formula('wget')], [pin]) } });

    const set = await open({ refs: ['kept', 'lost'] });

    const [kept, lost] = set.bundles;
    expect(kept).toMatchObject({ packages: [formula('wget')], pins: [pin] });
    expect(kept?.dangling).toContain('no bundle named "kept"');
    expect(lost).toMatchObject({ packages: [], pins: [] });
    expect(lost?.dangling).toContain('no bundle named "lost"');
  });

  it('reads a damaged state file as damaged, with no last-known set, move or surplus', async () => {
    await bundle('a', { brew: { formulas: ['git'] } });
    const path = statePath(env, home);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, 'version: 1\nbundles: [not, a, map]\n');

    const set = await open({ refs: ['a', 'lost'] });

    expect(set.state).toBe('damaged');
    expect(set.stateIssues.length).toBeGreaterThan(0);
    expect(set.bundles.map((b) => [b.lastKnown, b.moved, b.surplus])).toEqual([
      [undefined, undefined, []],
      [undefined, undefined, []],
    ]);
    expect(set.bundles[1]?.packages).toEqual([]);
    expect(set.noState).toEqual([]);
  });

  it('marks a bundle moved when it adds one package and drops one, and not when only a pin changed', async () => {
    await bundle('a', { brew: { formulas: ['git', 'jq'] } });
    await bundle('p', { brew: { formulas: ['git'] }, pins: { brew: { git: '2.44' } } });
    await state({
      bundles: {
        a: lastKnown([formula('git'), formula('wget')]),
        p: lastKnown([formula('git')], [{ target: 'brew', name: 'git', version: '2.40' }]),
      },
    });

    const set = await open({ refs: ['a', 'p'] });

    expect(set.bundles[0]?.moved).toEqual({ added: [formula('jq')], dropped: [formula('wget')] });
    expect(set.bundles[1]?.moved).toBeUndefined();
  });

  it('calls a dropped package surplus only with provenance and no other claim', async () => {
    // a dropped wget, curl and jq. Only wget has provenance and no claimant:
    // curl has no provenance, and bundle b still claims jq.
    await bundle('a', { brew: { formulas: ['git'] } });
    await bundle('b', { brew: { formulas: ['jq'] } });
    const at = '2026-12-01T10:00:00Z';
    await state({
      provenance: [
        { ...formula('wget'), at },
        { ...formula('jq'), at },
      ],
      bundles: {
        a: lastKnown([formula('git'), formula('wget'), formula('curl'), formula('jq')]),
        b: lastKnown([formula('jq')]),
      },
    });

    const set = await open({ refs: ['a', 'b'] });

    expect(set.bundles[0]?.surplus).toEqual([formula('wget')]);
  });

  it('matches user/tap/foo in a bundle with foo in the state through the brew identity rule', async () => {
    await bundle('a', { brew: { formulas: ['user/tap/foo'] } });
    await state({ bundles: { a: lastKnown([formula('foo')]) } });

    const set = await open({ refs: ['a'] });

    expect(set.bundles[0]?.moved).toBeUndefined();
    expect(claimsOn(set, formula('foo'))).toEqual(['a']);
  });

  it('runs no curl for a spec reference with no cache entry, and leaves it dangling', async () => {
    const exec = new FixtureExecRunner({ fixtures: [], onPath: ['curl'] });
    const run = vi.spyOn(exec, 'run');

    const set = await open({ refs: ['jv-k/bundles/base'], exec });

    expect(run).not.toHaveBeenCalled();
    expect(set.bundles[0]?.dangling).toContain('not cached');
  });

  it('names the last-known sets gone from bundles: and the references with no state', async () => {
    await bundle('a', { npm: ['tsx'] });
    await state({ bundles: { old: lastKnown([formula('wget')]) } });

    const set = await open({ refs: ['a'] });

    expect(set.stateOnly).toEqual(['old']);
    expect(set.noState).toEqual(['a']);
  });
});
