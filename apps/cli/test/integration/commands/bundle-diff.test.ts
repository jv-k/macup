// #349 part 1: `macup bundle diff` as a user runs it, over a fixture runner
// with a machine behind it and a mkdtemp sandbox. It prints as `macup list`
// prints: rows grouped by target, each installed, outdated or missing, the
// `added` and `removed` markers of a moved bundle, and a final "No longer
// listed" section naming what `--prune` would take (ADR 0063, ADR 0082
// decision 8). It probes and never plans a mutation.
import { describe, expect, it } from 'vitest';
import type { State } from '../../../src/bundles/state';
import { bundleCli } from '../../fixtures/bundle-cli';
import { MachineRunner } from '../../fixtures/machine-runner';

const cli = bundleCli();

const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });
const cask = (name: string) => ({ target: 'brew', kind: 'cask', name });
const at = '2026-12-01T10:00:00Z';

// dev was installed with jq, fd and bat, the iterm2 cask and Keynote, and
// macup put jq, fd and bat there. It has since dropped fd and bat, and gained
// git and wget. The applist lists bat itself.
async function movedDev(): Promise<MachineRunner> {
  await cli.put(cli.applistPath, { brew: { formulas: ['bat'] }, bundles: ['dev'] });
  await cli.put(cli.bundleFile('dev'), {
    description: 'Work laptop',
    brew: { formulas: ['jq', 'git', 'wget'], casks: ['iterm2'] },
    appstore: { '409183694': 'Keynote' },
  });
  const lastKnown: Partial<State> = {
    provenance: [formula('jq'), formula('fd'), formula('bat')].map((f) => ({ ...f, at })),
    bundles: {
      dev: {
        source: { kind: 'file', origin: 'dev' },
        resolvedAt: at,
        packages: [
          formula('jq'),
          formula('fd'),
          formula('bat'),
          cask('iterm2'),
          { target: 'appstore', name: 'Keynote' },
        ],
        pins: [],
      },
    },
  };
  await cli.state(lastKnown);
  return new MachineRunner({
    formulas: ['jq', 'git', 'fd', 'bat'],
    casks: ['iterm2'],
    outdated: { git: '2.0.0' },
  });
}

describe('bundle diff (#349)', () => {
  it('prints the rows grouped by target, each installed, outdated or missing, with both markers', async () => {
    const machine = await movedDev();

    const r = await cli.run(['bundle', 'diff', 'dev'], machine);

    expect(r.code).toBe(0);
    const brew = r.stdout.slice(r.stdout.indexOf('BREW'), r.stdout.indexOf('APPSTORE'));
    expect(brew.split('\n').map((l) => l.trimEnd())).toEqual([
      'BREW (6)',
      '    ✔ jq (formula)    1.0.0',
      '    ! git (formula)   1.0.0 → 2.0.0  added',
      '    ✖ wget (formula)  missing        added',
      '    ✔ iterm2 (cask)   1.0.0',
      '    ✔ fd (formula)    1.0.0          removed',
      '    ✔ bat (formula)   1.0.0          removed',
      '',
      '',
    ]);
    expect(r.stdout).toMatch(/APPSTORE \(1\)\n {4}✖ Keynote {2}missing\n/);
    expect(r.stdout).toContain('2 installed, 1 outdated, 2 missing');
  });

  it('names only the surplus under No longer listed: a removed package the applist claims stays out', async () => {
    const machine = await movedDev();

    const r = await cli.run(['bundle', 'diff', 'dev'], machine);

    const tail = r.stdout.slice(r.stdout.indexOf('NO LONGER LISTED'));
    expect(tail.split('\n').map((l) => l.trimEnd())).toEqual([
      'NO LONGER LISTED (1)',
      '    • brew  fd (formula)',
      '    ↳ Remove them with `macup bundle update dev --prune`.',
      '',
    ]);
  });

  it('--json prints the rows with their markers, and diff runs no mutating command', async () => {
    const machine = await movedDev();

    const r = await cli.run(['bundle', 'diff', 'dev', '--json'], machine);

    expect(r.code).toBe(0);
    const doc = JSON.parse(r.stdout) as {
      bundle: string;
      targets: {
        pluginId: string;
        packages: { ref: { name: string }; state: string; marker?: string }[];
      }[];
      surplus: { name: string }[];
    };
    expect(doc.bundle).toBe('dev');
    const rows = Object.fromEntries(
      doc.targets.flatMap((t) =>
        t.packages.map((p) => [`${t.pluginId}/${p.ref.name}`, [p.state, p.marker]]),
      ),
    );
    expect(rows).toEqual({
      'brew/jq': ['installed', undefined],
      'brew/git': ['outdated', 'added'],
      'brew/wget': ['missing', 'added'],
      'brew/iterm2': ['installed', undefined],
      'brew/fd': ['installed', 'removed'],
      'brew/bat': ['installed', 'removed'],
      'appstore/Keynote': ['missing', undefined],
    });
    expect(doc.surplus.map((p) => p.name)).toEqual(['fd']);
    // Every command it ran is one of the two targets' read-only listings.
    const reads = /^(brew (list|outdated) |mas (list|outdated)$|find )/;
    expect(machine.calls.filter((c) => !reads.test(c))).toEqual([]);
  });
});

// #434 PR 4: `gone` is adopted, and no definition of it is on this machine,
// so it does not resolve offline: it is Dangling (ADR 0082 decision 5).
describe('bundle diff on a Dangling bundle (#434)', () => {
  const machine = () => new MachineRunner({ formulas: ['jq'], casks: [] });

  it('shows the Last-known packages with no markers, and warns with the dangling cause', async () => {
    await cli.put(cli.applistPath, { bundles: ['gone'] });
    await cli.state({
      bundles: {
        gone: {
          source: { kind: 'file', origin: 'gone' },
          resolvedAt: at,
          packages: [formula('jq'), cask('iterm2')],
          pins: [],
        },
      },
    });

    const r = await cli.run(['bundle', 'diff', 'gone'], machine());

    expect(r.code).toBe(0);
    const brew = r.stdout.slice(r.stdout.indexOf('BREW'));
    expect(brew.split('\n').slice(0, 3)).toEqual([
      'BREW (2)',
      '    ✔ jq (formula)   1.0.0',
      '    ✖ iterm2 (cask)  missing',
    ]);
    expect(r.stdout).not.toMatch(/added|removed|NO LONGER LISTED/);
    // The whole line resolveWarnings gives this bundle, cause and hint included.
    expect(r.stderr).toMatch(
      new RegExp(
        `bundle "gone" does not resolve, so its last-known set from ${at} stands in \\(Invalid configuration .*: no bundle named "gone" .*\\)\\. Restore the definition\\.\n`,
      ),
    );
  });

  it('with no Last-known set shows no rows, warns that this machine has none, and exits 1', async () => {
    await cli.put(cli.applistPath, { bundles: ['gone'] });

    const r = await cli.run(['bundle', 'diff', 'gone'], machine());

    expect(r.code).toBe(1);
    expect(r.stdout).not.toContain('BREW');
    expect(r.stderr).toContain(
      'bundle "gone" does not resolve, and this machine has no last-known set for it',
    );
  });

  it('a reference that is not adopted and does not resolve still stops with the resolve error', async () => {
    await cli.put(cli.applistPath, { bundles: [] });

    const r = await cli.run(['bundle', 'diff', 'gone'], machine());

    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('error: Invalid configuration');
    expect(r.stderr).toContain('no bundle named "gone"');
    expect(r.stderr).not.toContain('does not resolve');
  });
});

describe('bundle diff with a disabled target (ADR 0099)', () => {
  it('asks the disabled plugin nothing and says it is disabled', async () => {
    await cli.put(cli.applistPath, { bundles: ['dev'], plugins: { disabled: ['appstore'] } });
    await cli.put(cli.bundleFile('dev'), {
      brew: { formulas: ['jq'] },
      appstore: { '409183694': 'Keynote' },
    });
    const machine = new MachineRunner({ formulas: ['jq'], apps: { '409183694': 'Keynote' } });

    const r = await cli.run(['bundle', 'diff', 'dev'], machine);

    expect(machine.ran('mas')).toBe(false);
    expect(r.stdout + r.stderr).toContain('the plugin is disabled');
  });
});
