// #256: `macup diff` reports the drift between the applist and the machine,
// through the same Drift comparison bare `macup init` reads. Driven with the
// real brew and appstore plugins against the FixtureExecRunner: no live
// subprocess.
// The comparison rules themselves (identity, leaves, covered keys, claims) are
// the Drift module's, and test/unit/plugins/drift.test.ts pins them there.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import appstore from '../../../plugins/appstore';
import brew from '../../../plugins/brew';
import { type DriftReport, runDiff } from '../../../src/commands/diff';
import type { ApplistKey } from '../../../src/config/schema';
import { type FixtureEntry, FixtureExecRunner } from '../../../src/exec/fixtures';
import type { TrackedStore } from '../../../src/plugins/operations';
import type { PluginContext } from '../../../src/plugins/types';
import { snapshotDir } from '../../fixtures/dir-snapshot';
import { underJson } from '../../fixtures/json-output';
import { runMain } from '../../fixtures/run-main';

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

// pcre2 is installed as a dependency of ripgrep: `brew leaves` leaves it out,
// and only the full listing reports it.
const BREW: readonly FixtureEntry[] = [
  {
    cmd: 'brew',
    args: ['list', '--versions'],
    result: ok('ripgrep 14.1.0\nfd 10.1.0\npcre2 10.44\n'),
  },
  { cmd: 'brew', args: ['leaves'], result: ok('ripgrep\nfd\n') },
  {
    cmd: 'brew',
    args: ['outdated', '--json=v2', '--formula'],
    result: ok('{"formulae":[],"casks":[]}'),
  },
  { cmd: 'brew', args: ['list', '--cask', '--versions'], result: ok('firefox 130.0\n') },
  { cmd: 'brew', args: ['list', '--cask'], result: ok('firefox\n') },
  {
    cmd: 'brew',
    args: ['outdated', '--json=v2', '--cask'],
    result: ok('{"formulae":[],"casks":[]}'),
  },
];

// `mas` is not on PATH, so appstore's check() reports it unavailable.
function ctx(fixtures: readonly FixtureEntry[] = BREW): PluginContext {
  return {
    exec: new FixtureExecRunner({ fixtures, onPath: ['brew'] }),
    log: { info() {}, warn() {}, error() {}, debug() {} },
    signal: new AbortController().signal,
  };
}

// The applist's own lists, as a store that names no claims.
const literal = (tracked: Partial<Record<ApplistKey, string[]>>): TrackedStore => ({
  list: (key) => tracked[key] ?? [],
});

async function diff(
  tracked: TrackedStore,
  json: boolean,
  fixtures: readonly FixtureEntry[] = BREW,
) {
  const out: string[] = [];
  // The text goes to `print`, and the document to the print seam's stdout.
  const document = vi.spyOn(console, 'log').mockImplementation((s) => void out.push(String(s)));
  try {
    const run = () =>
      runDiff({
        registry: [brew, appstore],
        ctx: ctx(fixtures),
        tracked,
        print: (s) => out.push(s),
      });
    const code = await (json ? underJson(run) : run());
    return { code, stdout: out.join('\n') };
  } finally {
    document.mockRestore();
  }
}

// fd is tracked and a leaf, pcre2 is tracked and only a dependency, wget is
// tracked and not installed; ripgrep and firefox are installed and untracked.
const DRIFTED = { 'brew.formulas': ['fd', 'pcre2', 'wget'] };
const MATCHED = { 'brew.formulas': ['fd', 'ripgrep'], 'brew.casks': ['firefox'] };

describe('macup diff', () => {
  it('lists each side of the drift with the command that resolves it, and exits 1', async () => {
    const { code, stdout } = await diff(literal(DRIFTED), false);
    expect(code).toBe(1);
    expect(stdout).toContain('installed, not tracked: 1 package');
    expect(stdout).toContain('macup brew track --formula ripgrep');
    expect(stdout).toMatch(/casks {2}installed, not tracked: 1 package/);
    expect(stdout).toContain('macup brew track --cask firefox');
    expect(stdout).toContain('formulas  tracked, not installed: 1 package');
    expect(stdout).toContain('macup brew install --formula wget');
    expect(stdout).toContain('macup brew untrack --formula wget');
    // A tracked dependency is installed, so it is not drift (#178).
    expect(stdout).not.toContain('pcre2');
  });

  it('puts one JSON document on stdout, an entry per backend', async () => {
    const { code, stdout } = await diff(literal(DRIFTED), true);
    expect(code).toBe(1);
    const report = JSON.parse(stdout) as DriftReport;
    expect(report.drift).toBe(3);
    expect(report.backends.find((b) => b.pluginId === 'brew')).toMatchObject({
      status: 'ok',
      untracked: [
        { key: 'brew.formulas', name: 'ripgrep' },
        { key: 'brew.casks', name: 'firefox' },
      ],
      missing: [{ key: 'brew.formulas', name: 'wget' }],
    });
  });

  it.each([false, true])(
    'exits 0 with no drift, and an unavailable backend is reported but is not drift (json: %s)',
    async (json) => {
      const { code, stdout } = await diff(literal(MATCHED), json);
      expect(code).toBe(0);
      if (json) {
        const report = JSON.parse(stdout) as DriftReport;
        expect(report.drift).toBe(0);
        expect(report.backends).toEqual([
          { pluginId: 'brew', displayName: 'Homebrew', status: 'ok', untracked: [], missing: [] },
          {
            pluginId: 'appstore',
            displayName: 'Mac App Store',
            status: 'unavailable',
            reason: expect.stringContaining('mas'),
            untracked: [],
            missing: [],
          },
        ]);
      } else {
        expect(stdout).toMatch(/brew\s+no drift/);
        expect(stdout).toMatch(/appstore\s+unavailable: .*mas/);
      }
    },
  );

  it('reports a backend whose listing broke, and counts none of its uncovered names as drift', async () => {
    // `brew leaves` fails, so brew.formulas is not covered: wget is not
    // reported missing, while the casks key still answers.
    const broken = BREW.map((f) =>
      f.args[0] === 'leaves'
        ? { ...f, result: { stdout: '', stderr: 'tap broke', exitCode: 1 } }
        : f,
    );
    const { code, stdout } = await diff(
      literal({ ...DRIFTED, 'brew.casks': ['firefox'] }),
      false,
      broken,
    );
    expect(code).toBe(0);
    expect(stdout).toMatch(/brew\s+failed: brew leaves exited 1: tap broke/);
    expect(stdout).not.toContain('wget');
    expect(stdout).toContain('No drift among the plugins that answered.');
  });
});

describe('macup diff with claims (#433)', () => {
  // wget is tracked by the applist and the dev bundle, jq and the slack cask
  // by dev alone, and none is installed. fd and firefox are the applist's
  // and installed.
  const CLAIMS: Record<string, string[]> = {
    wget: ['applist', 'dev'],
    jq: ['dev'],
    slack: ['dev'],
  };
  const claimed: TrackedStore = {
    ...literal({ 'brew.formulas': ['fd', 'wget', 'jq'], 'brew.casks': ['firefox', 'slack'] }),
    claims: (_key, name) => CLAIMS[name] ?? ['applist'],
  };

  it('offers the package verbs only for the applist claim, one bundle update per bundle across keys, and names the claims in JSON', async () => {
    const text = await diff(claimed, false);
    expect(text.code).toBe(1);
    expect(text.stdout).toContain('tracked, not installed: wget, jq');
    expect(text.stdout).toContain('macup brew install --formula wget\n');
    expect(text.stdout).toContain('macup brew untrack --formula wget\n');
    expect(text.stdout).toContain('tracked, not installed: slack');
    expect(text.stdout).not.toMatch(/macup brew (install|untrack) .*(jq|slack)/);
    // dev claims a formula and a cask, and one update places both.
    expect(text.stdout.split('macup bundle update dev').length - 1).toBe(1);

    const json = await diff(claimed, true);
    const report = JSON.parse(json.stdout) as DriftReport;
    expect(report.backends.find((b) => b.pluginId === 'brew')?.missing).toEqual([
      { key: 'brew.formulas', name: 'wget', claims: ['applist', 'dev'] },
      { key: 'brew.formulas', name: 'jq', claims: ['dev'] },
      { key: 'brew.casks', name: 'slack', claims: ['dev'] },
    ]);
    expect(report.unresolved).toEqual([]);
  });

  it('lists an unresolved bundle once, and it is neither drift nor a plain "No drift."', async () => {
    const reason =
      'not cached, and only the bundle verbs fetch. Run `macup bundle fetch work` first.';
    const store: TrackedStore = {
      ...literal(MATCHED),
      unresolved: () => [{ ref: 'work', reason }],
    };

    const text = await diff(store, false);
    expect(text.code).toBe(0);
    expect(text.stdout.split('"work"').length - 1).toBe(1);
    expect(text.stdout).toMatch(/bundle "work"\s+unresolved: not cached/);
    expect(text.stdout).not.toMatch(/No drift\.$/m);

    const json = await diff(store, true);
    expect(json.code).toBe(0);
    const report = JSON.parse(json.stdout) as DriftReport;
    expect(report.drift).toBe(0);
    expect(report.unresolved).toEqual([{ ref: 'work', reason }]);
  });
});

describe('`macup diff` through the entry point', () => {
  it('prints the JSON report and leaves the applist and its directory byte-identical', async () => {
    // The pre-1.x flat layout: opening the store with load() would migrate it
    // in place and take a backup, so only the store's read leaves it alone.
    const dir = mkdtempSync(join(tmpdir(), 'macup-diff-'));
    const applist = join(dir, 'applist.yaml');
    writeFileSync(applist, 'brew_formulas:\n  - wget # keep\n', 'utf8');
    const before = await snapshotDir(dir);

    const run = await runMain(['diff', '--json'], {
      env: { MACUP_CONFIG: applist },
      fixtures: BREW,
      onPath: ['brew'],
    });

    expect(run.code).toBe(1);
    const report = JSON.parse(run.stdout) as DriftReport;
    expect(report.backends.map((b) => b.pluginId)).toEqual(['brew']);
    expect(report.backends[0]?.missing).toEqual([
      { key: 'brew.formulas', name: 'wget', claims: ['applist'] },
    ]);
    expect(await snapshotDir(dir)).toEqual(before);
  });
});
