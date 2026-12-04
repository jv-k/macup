// #81: every verb that reads the tracked set sees the adopted bundles, and the
// verbs that edit the applist never do. Drives the whole entry point in
// process with a fixture runner, and every file lives under a mkdtemp sandbox.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { type State, statePath, writeState } from '../../../src/bundles/state';
import type { DriftReport } from '../../../src/commands/diff';
import { bundlesDir } from '../../../src/config/paths';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import type { PackageStatus } from '../../../src/plugins/types';
import { recording, runMain } from '../../fixtures/run-main';

let home: string;
let env: Record<string, string>;
let applistPath: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'macup-tracked-'));
  applistPath = join(home, 'applist.yaml');
  env = {
    MACUP_CONFIG: applistPath,
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_STATE_HOME: join(home, 'state'),
    XDG_CACHE_HOME: join(home, 'cache'),
  };
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function put(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

// The recording has git outdated (2.40.0 to 2.43.0), and jq, curl and
// ripgrep current.
async function setUp(applist: object, bundles: Record<string, object>): Promise<void> {
  await put(applistPath, YAML.stringify(applist));
  for (const [name, body] of Object.entries(bundles)) {
    await put(join(bundlesDir(env, home), `${name}.yaml`), YAML.stringify(body));
  }
}

const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });

async function state(over: Partial<State>): Promise<void> {
  await writeState(statePath(env, home), {
    version: 1,
    provenance: [],
    residue: [],
    bundles: {},
    ...over,
  });
}

function watchedRunner() {
  const exec = new FixtureExecRunner({ fixtures: recording('brew'), onPath: ['brew'] });
  return { exec, run: vi.spyOn(exec, 'run') };
}

const upgradedGit = (run: ReturnType<typeof watchedRunner>['run']) =>
  run.mock.calls.some(([cmd, args]) => cmd === 'brew' && args.join(' ') === 'upgrade git');

const count = (text: string, needle: string) => text.split(needle).length - 1;

type Marked = PackageStatus & { marker?: string };

describe('verbs that read the tracked set see adopted bundles (#81)', () => {
  it('lists a bundle formula as tracked, plans it on install and upgrades it on update', async () => {
    await setUp({ bundles: ['dev'] }, { dev: { brew: { formulas: ['jq', 'git'] } } });

    const list = await runMain(['brew', 'list', '--json'], { env, home });
    const listed = (JSON.parse(list.stdout) as PackageStatus[]).map((s) => s.ref.name);
    expect(listed.sort()).toEqual(['git', 'jq']);

    const install = await runMain(['brew', 'install', '--dry-run', '--json'], { env, home });
    const planned = JSON.parse(install.stdout) as { packages: { ref: { name: string } }[] };
    expect(planned.packages.map((p) => p.ref.name)).toEqual(['jq', 'git']);

    const { exec, run } = watchedRunner();
    await runMain(['brew', 'update'], { env, home, exec });
    expect(upgradedGit(run)).toBe(true);
  });

  it('holds an update back for a bundle pin, and lets an applist pin on the same package win', async () => {
    const dev = { brew: { formulas: ['git'] }, pins: { brew: { git: '2.40.0' } } };
    await setUp({ bundles: ['dev'] }, { dev });
    const held = watchedRunner();
    const first = await runMain(['brew', 'update'], { env, home, exec: held.exec });
    expect(first.stdout).toContain('Pinned (skipping): git@2.40.0');
    expect(upgradedGit(held.run)).toBe(false);

    await setUp({ bundles: ['dev'], pins: { brew: { git: '2.50.0' } } }, { dev });
    const freed = watchedRunner();
    await runMain(['brew', 'update'], { env, home, exec: freed.exec });
    expect(upgradedGit(freed.run)).toBe(true);
  });

  it('track writes a bundle-supplied name to the literal list, and untrack never removes a bundle package', async () => {
    const dev = { brew: { formulas: ['jq', 'git'] } };
    await setUp({ bundles: ['dev'] }, { dev });

    await runMain(['brew', 'track', 'jq'], { env, home });
    const tracked = YAML.parse(await readFile(applistPath, 'utf8'));
    expect(tracked.brew.formulas).toEqual(['jq']);

    await runMain(['brew', 'untrack', 'git'], { env, home });
    expect(YAML.parse(await readFile(applistPath, 'utf8'))).toEqual(tracked);
    const list = await runMain(['brew', 'list', '--json'], { env, home });
    expect((JSON.parse(list.stdout) as PackageStatus[]).map((s) => s.ref.name)).toContain('git');
  });

  it('init --prune never untracks a package because a bundle supplies it', async () => {
    // wget is not installed: a prune that read the bundle as literal entries
    // would try to drop it, and with it the adopted reference.
    const dev = { brew: { formulas: ['wget', 'jq'] } };
    await setUp({ brew: { formulas: ['jq'] }, bundles: ['dev'] }, { dev });

    const res = await runMain(['init', '--prune', '--force'], { env, home });

    expect(res.code).toBe(0);
    const after = YAML.parse(await readFile(applistPath, 'utf8'));
    expect(after.bundles).toEqual(['dev']);
    expect(after.brew.formulas).toContain('jq');
    expect(`${res.stdout}${res.stderr}`).not.toContain('wget');
  });

  it('init adds an installed leaf nothing claims, and never copies a bundle package into the applist (#433)', async () => {
    // The recording's leaves are git and ripgrep, and dev already claims git.
    await setUp({ bundles: ['dev'] }, { dev: { brew: { formulas: ['git', 'jq'] } } });

    const res = await runMain(['init', '--force'], { env, home });

    expect(res.code).toBe(0);
    const after = YAML.parse(await readFile(applistPath, 'utf8'));
    expect(after.brew.formulas).toEqual(['ripgrep']);
    expect(after.bundles).toEqual(['dev']);
  });

  it('diff offers a bundle update, and no package verb, for a missing name only a bundle claims (#433)', async () => {
    // The recording installs git and not wget, and only dev claims wget.
    await setUp({ bundles: ['dev'] }, { dev: { brew: { formulas: ['git', 'wget'] } } });

    const text = await runMain(['diff'], { env, home });
    expect(text.stdout).toContain('tracked, not installed: wget');
    expect(text.stdout).toContain('macup bundle update dev');
    expect(text.stdout).not.toMatch(/macup brew (install|untrack)\b.*wget/);

    const json = await runMain(['diff', '--json'], { env, home });
    const report = JSON.parse(json.stdout) as DriftReport;
    expect(report.backends.find((b) => b.pluginId === 'brew')?.missing).toEqual([
      { key: 'brew.formulas', name: 'wget', claims: ['dev'] },
    ]);
  });

  it('warns once that a bundle moved on update, on stderr under --json', async () => {
    await setUp({ bundles: ['dev'] }, { dev: { brew: { formulas: ['jq', 'git'] } } });
    await state({
      bundles: {
        dev: {
          source: { kind: 'file', origin: 'dev' },
          resolvedAt: '2026-12-01T10:00:00Z',
          packages: [formula('jq')],
          pins: [],
        },
      },
    });

    const update = await runMain(['brew', 'update', '--dry-run', '--json'], { env, home });
    expect(count(update.stderr, 'bundle "dev" has moved')).toBe(1);
    expect(update.stderr).toContain('adds git');
    expect(() => JSON.parse(update.stdout)).not.toThrow();
  });

  // `all list` marks the same rows through the same tracked opener (#400).
  it.each([['brew'], ['all']])(
    'marks a moved bundle on %s list rows, added and removed, and prints no stderr line (#349)',
    async (noun) => {
      // dev gained git and dropped curl, which macup installed and nothing
      // else claims, so curl keeps a row marked removed.
      await setUp({ bundles: ['dev'] }, { dev: { brew: { formulas: ['jq', 'git'] } } });
      await state({
        provenance: [{ ...formula('curl'), at: '2026-12-01T10:00:00Z' }],
        bundles: {
          dev: {
            source: { kind: 'file', origin: 'dev' },
            resolvedAt: '2026-12-01T10:00:00Z',
            packages: [formula('jq'), formula('curl')],
            pins: [],
          },
        },
      });

      const list = await runMain([noun, 'list'], { env, home });

      expect(list.stderr).not.toContain('bundle "dev"');
      // Each row's version cell, then its marker.
      expect(list.stdout).toMatch(/ git +\S+ → \S+ {2}added/);
      expect(list.stdout).toMatch(/ curl +\S+ {2}removed/);
      expect(list.stdout).not.toMatch(/ jq +\S+ {2}(added|removed)/);
      const json = await runMain([noun, 'list', '--json'], { env, home });
      // `all` lists every backend, and the ones not on PATH put an error beside the packages.
      const payload = JSON.parse(json.stdout) as Marked[] | { packages: Marked[] };
      const marks = (Array.isArray(payload) ? payload : payload.packages)
        .filter((s) => ['curl', 'git', 'jq'].includes(s.ref.name))
        .map((s) => [s.ref.name, s.marker]);
      expect(marks.sort()).toEqual([
        ['curl', 'removed'],
        ['git', 'added'],
        ['jq', undefined],
      ]);
    },
  );

  it('warns once about a damaged state file and exits non-zero when an adopted bundle is dangling', async () => {
    await setUp({ bundles: ['dev', 'gone'] }, { dev: { brew: { formulas: ['jq'] } } });
    await put(statePath(env, home), 'version: 1\nbundles: [not, a, map]\n');

    const res = await runMain(['brew', 'list'], { env, home });

    expect(count(res.stderr, 'state.yaml is damaged')).toBe(1);
    expect(res.code).toBe(1);
  });

  it('init keeps the failure the tracked view set, even when it has nothing to write (#433)', async () => {
    await setUp({ bundles: ['dev', 'gone'] }, { dev: { brew: { formulas: ['jq'] } } });
    await put(statePath(env, home), 'version: 1\nbundles: [not, a, map]\n');

    // No backend on PATH, so the scan finds nothing and init's own answer is 0.
    const res = await runMain(['init', '--force'], { env, home, onPath: [] });

    expect(res.stdout).toContain('Nothing to write.');
    expect(res.code).toBe(1);
  });
});
