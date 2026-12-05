// ADR 0080: doctor's Bundles section reports each bundle drift finding as one
// CheckResult with the level and hint from the ADR's table, and repairs
// nothing. Drives runDoctorChecks with a fixture runner over mkdtemp files.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import YAML from 'yaml';
import brew from '../../../plugins/brew';
import { type State, statePath, writeState } from '../../../src/bundles/state';
import { runDoctorChecks } from '../../../src/commands/doctor';
import type { CheckDeps, CheckResult, DoctorReport } from '../../../src/commands/doctor/report';
import { bundlesDir } from '../../../src/config/paths';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { snapshotDir } from '../../fixtures/dir-snapshot';
import { recording, runMain } from '../../fixtures/run-main';

let home: string;
let env: Record<string, string>;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'macup-doctor-bundles-'));
  env = {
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

const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });
const at = '2026-12-01T10:00:00Z';
const lastKnown = (...names: string[]) => ({
  source: { kind: 'file' as const, origin: 'dev' },
  resolvedAt: at,
  packages: names.map(formula),
  pins: [],
});

/** One machine: the applist, the bundle files, and state.yaml as a record or as raw text. */
interface Scene {
  readonly applist?: object;
  readonly bundles?: Record<string, object>;
  readonly state?: Partial<State> | string;
}

async function setScene(scene: Scene): Promise<void> {
  await put(join(home, 'applist.yaml'), YAML.stringify(scene.applist ?? {}));
  for (const [name, body] of Object.entries(scene.bundles ?? {})) {
    await put(join(bundlesDir(env, home), `${name}.yaml`), YAML.stringify(body));
  }
  if (typeof scene.state === 'string') await put(statePath(env, home), scene.state);
  else if (scene.state !== undefined) {
    await writeState(statePath(env, home), {
      version: 1,
      provenance: [],
      residue: [],
      bundles: {},
      ...scene.state,
    });
  }
}

function checks(): Promise<DoctorReport> {
  const deps: CheckDeps = {
    env,
    home,
    cwd: home,
    // The recording lists git, curl, jq and ripgrep as installed formulas.
    exec: new FixtureExecRunner({ fixtures: recording('brew'), onPath: ['brew'] }),
    log: { info() {}, warn() {}, error() {}, debug() {} },
    signal: new AbortController().signal,
    plugins: [brew],
    paths: {
      applistPath: join(home, 'applist.yaml'),
      configDir: home,
      backupDir: join(home, 'backups'),
      source: 'home-macup',
      explicit: false,
    },
    platform: 'darwin',
    arch: 'arm64',
    nodeVersion: 'v22.11.0',
    macupVersion: '1.0.0',
    probeTimeoutMs: 5_000,
  };
  return runDoctorChecks(deps);
}

async function doctor(scene: Scene): Promise<DoctorReport> {
  await setScene(scene);
  return checks();
}

const bundlesSection = (report: DoctorReport): readonly CheckResult[] =>
  report.sections.find((s) => s.title === 'Bundles')?.results ?? [];

const moved: Scene = {
  applist: { bundles: ['dev'] },
  bundles: { dev: { brew: { formulas: ['jq', 'git'] } } },
  state: { bundles: { dev: lastKnown('jq') } },
};

describe('doctor: the Bundles section (ADR 0080)', () => {
  it.each<[string, Scene, Pick<CheckResult, 'level' | 'label' | 'hint'>]>([
    [
      'a damaged state file',
      { state: 'version: 1\nbundles: [not, a, map]\n' },
      { level: 'error', label: 'state.yaml', hint: expect.stringMatching(/^delete the file: /) },
    ],
    [
      'a dangling reference with no last-known set',
      { applist: { bundles: ['gone'] }, state: {} },
      {
        level: 'error',
        label: 'Dangling bundle gone',
        hint: 'restore the definition, or run: macup bundle uninstall gone',
      },
    ],
    [
      'a dangling reference with a last-known set',
      { applist: { bundles: ['gone'] }, state: { bundles: { gone: lastKnown('jq') } } },
      { level: 'warn', label: 'Dangling bundle gone', hint: 'restore the definition' },
    ],
    [
      // The shadowed name is a parent in dev's extends chain, which a lookup
      // of the adopted names alone would miss.
      'a shadowed name',
      {
        applist: { bundles: ['dev'], 'bundle-definitions': { base: { npm: ['tsx'] } } },
        bundles: { dev: { extends: ['base'] }, base: { npm: ['tsx'] } },
        state: { bundles: { dev: { ...lastKnown(), packages: [{ target: 'npm', name: 'tsx' }] } } },
      },
      {
        level: 'warn',
        label: 'Shadowed bundle in dev',
        hint: 'rename one definition, or name it by path',
      },
    ],
    [
      'a moved bundle',
      moved,
      { level: 'warn', label: 'Moved bundle dev', hint: 'run: macup bundle update dev' },
    ],
    [
      'a surplus package',
      {
        applist: { bundles: ['dev'] },
        bundles: { dev: { brew: { formulas: ['jq'] } } },
        state: {
          provenance: [{ ...formula('wget'), at }],
          bundles: { dev: lastKnown('jq', 'wget') },
        },
      },
      { level: 'warn', label: 'Surplus package', hint: 'run: macup bundle update dev --prune' },
    ],
    [
      // Two records, and wget is not installed, so the probe hides it.
      'residue',
      {
        state: {
          residue: [
            { ...formula('jq'), at, bundle: 'old', reason: 'failed' },
            { ...formula('wget'), at, bundle: 'old', reason: 'refused' },
          ],
        },
      },
      {
        level: 'warn',
        label: 'Residue',
        hint: 'run: macup bundle uninstall old again, or remove it by hand',
      },
    ],
    [
      'a reference with no state on this machine',
      { applist: { bundles: ['dev'] }, bundles: { dev: { npm: ['tsx'] } } },
      { level: 'warn', label: 'Bundle dev', hint: 'run: macup bundle install dev' },
    ],
    [
      'a last-known set gone from bundles:',
      { state: { bundles: { old: lastKnown('jq') } } },
      { level: 'warn', label: 'Bundle old', hint: 'run: macup bundle uninstall old' },
    ],
  ])('reports %s', async (_name, scene, expected) => {
    const results = bundlesSection(await doctor(scene));
    expect(results.filter((r) => r.label === expected.label)).toEqual([
      expect.objectContaining(expected),
    ]);
  });

  it("resolves a relative path reference from the run's cwd, not the process cwd", async () => {
    await put(join(home, 'team.yaml'), YAML.stringify({ npm: ['tsx'] }));
    const results = bundlesSection(await doctor({ applist: { bundles: ['./team.yaml'] } }));
    expect(results.map((r) => r.label)).toEqual(['Bundle ./team.yaml']);
  });

  it('shows one ok line when there are no adopted bundles and no state', async () => {
    expect(bundlesSection(await doctor({}))).toEqual([
      { level: 'ok', label: 'Bundles', detail: 'no adopted bundles and no bundle state' },
    ]);
  });

  it('exits 1 for the two error findings and 0 for warnings only, and --json prints a DoctorReport', async () => {
    const cases: [Scene, 'error' | 'warn', number][] = [
      [{ state: 'version: [' }, 'error', 1],
      [{ applist: { bundles: ['gone'] }, state: {} }, 'error', 1],
      [moved, 'warn', 0],
    ];
    for (const [scene, level, code] of cases) {
      await rm(home, { recursive: true, force: true });
      await setScene(scene);
      const run = await runMain(['doctor', '--json'], {
        env: { ...env, MACUP_CONFIG: join(home, 'applist.yaml') },
        home,
      });
      const report = JSON.parse(run.stdout) as DoctorReport;
      expect(report).toMatchObject({ version: expect.any(String), summary: expect.any(Object) });
      expect(bundlesSection(report).map((r) => r.level)).toContain(level);
      expect(run.code).toBe(code);
    }
  });

  it('writes nothing in the state directory', async () => {
    await setScene(moved);
    const stateDir = dirname(statePath(env, home));
    const before = await snapshotDir(stateDir);

    const report = await checks();

    expect(await snapshotDir(stateDir)).toEqual(before);
    expect(bundlesSection(report)).toContainEqual(
      expect.objectContaining({ label: 'Moved bundle dev' }),
    );
  });
});
