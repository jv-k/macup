// #348 part 3: `macup bundle update` as a user runs it, over a fixture
// runner with a machine behind it and a mkdtemp sandbox. One table for the
// place and upgrade phases, a `no longer in` section for the surplus, and
// --prune through the back-out's confirmation (ADR 0063, ADR 0082 decision 12).
// A pinned package's withheld line prints under the table, and on stderr under
// --json, out of the document (#466).
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import type { State } from '../../../src/bundles/state';
import { bundleCli } from '../../fixtures/bundle-cli';
import { MachineRunner } from '../../fixtures/machine-runner';

const cli = bundleCli();

const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });

// dev was installed with jq and fd, and macup put both there.
const installed = (bundle: string): Partial<State> => ({
  provenance: [formula('jq'), formula('fd')].map((f) => ({ ...f, at: '2026-12-01T10:00:00Z' })),
  bundles: {
    [bundle]: {
      source: { kind: 'file', origin: bundle },
      resolvedAt: '2026-12-01T10:00:00Z',
      packages: [formula('jq'), formula('fd')],
      pins: [],
    },
  },
});

// dev moved: it dropped fd and gained wget. jq is behind.
async function moved(): Promise<MachineRunner> {
  await cli.put(cli.applistPath, { bundles: ['dev'] });
  await cli.put(cli.bundleFile('dev'), { brew: { formulas: ['jq', 'wget'] } });
  await cli.state(installed('dev'));
  return new MachineRunner({ formulas: ['jq', 'fd'], outdated: { jq: '1.7.0' } });
}

describe('bundle update (#348)', () => {
  it('prints one table for both phases, then the surplus under no longer in dev', async () => {
    const machine = await moved();

    const r = await cli.run(['bundle', 'update', 'dev'], machine);

    expect(r.code).toBe(0);
    expect(r.stdout).toContain(
      [
        '  ✔ brew  jq (formula)    updated',
        '  ✔ brew  wget (formula)  installed',
        '',
        '  1 installed, 1 updated',
      ].join('\n'),
    );
    expect(r.stdout).toMatch(/NO LONGER IN DEV \(1\)\s*\n\s+• brew {2}fd \(formula\)\n/);
    expect(r.stdout).toContain('Remove them with `macup bundle update dev --prune`.');
    expect(machine.ran('brew uninstall')).toBe(false);
  });

  it('--prune with no terminal aborts before any uninstall without --yes, and removes the surplus with it', async () => {
    const machine = await moved();

    const refused = await cli.run(['bundle', 'update', 'dev', '--prune'], machine);

    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('`macup bundle update dev --prune` would remove 1 package');
    expect(
      machine.calls.filter((c) => c.startsWith('brew install') || c.includes('uninstall')),
    ).toEqual([]);

    const pruned = await cli.run(['bundle', 'update', 'dev', '--prune', '--yes'], machine);

    expect(pruned.code).toBe(0);
    expect(machine.ran('brew uninstall --formula fd')).toBe(true);
    expect(pruned.stdout).toContain('  ✔ brew  fd (formula)  removed');
  });

  it('--refresh fetches the remote definition once', async () => {
    const spec = 'acme/kit/dev';
    const raw = 'https://raw.githubusercontent.com/acme/kit/HEAD/dev.yaml';
    await cli.put(cli.applistPath, { bundles: [spec] });
    await cli.put(cli.cacheFile('github/acme/kit/dev.yaml'), { brew: { formulas: ['jq'] } });
    await cli.state(installed(spec));
    const body = YAML.stringify({ brew: { formulas: ['jq', 'wget'] } });
    const machine = new MachineRunner({
      formulas: ['jq', 'fd'],
      onPath: ['brew', 'mas', 'curl'],
      fixtures: [
        {
          cmd: 'curl',
          args: ['-fsSL', '--max-time', '20', raw],
          result: { stdout: body, stderr: '', exitCode: 0 },
        },
      ],
    });

    const r = await cli.run(['bundle', 'update', spec, '--refresh'], machine);

    expect(r.code).toBe(0);
    expect(machine.calls.filter((c) => c.startsWith('curl'))).toEqual([
      `curl -fsSL --max-time 20 ${raw}`,
    ]);
    expect(r.stdout).toContain('✔ brew  wget (formula)  installed');
  });

  it('--json prints the place and upgrade reports and the surplus as one document', async () => {
    const machine = await moved();

    const r = await cli.run(['bundle', 'update', 'dev', '--json'], machine);

    const doc = JSON.parse(r.stdout);
    expect(doc.place.mode).toBe('install');
    expect(doc.upgrade.mode).toBe('update');
    expect(doc.upgrade.packages).toEqual([
      expect.objectContaining({ ref: expect.objectContaining({ name: 'jq' }), outcome: 'updated' }),
    ]);
    expect(doc.surplus).toEqual([{ record: formula('fd'), reason: 'no longer in dev' }]);
  });

  it('says a pinned, outdated package under the table, and on stderr under --json, out of the document (#466)', async () => {
    await cli.put(cli.applistPath, { bundles: ['dev'] });
    await cli.put(cli.bundleFile('dev'), {
      brew: { formulas: ['jq', 'fd'] },
      pins: { brew: { jq: '1.6.0' } },
    });
    await cli.state(installed('dev'));
    const machine = new MachineRunner({ formulas: ['jq', 'fd'], outdated: { jq: '1.7.0' } });

    const text = await cli.run(['bundle', 'update', 'dev'], machine);

    expect(text.code).toBe(0);
    expect(text.stdout).toContain(
      ['  2 already installed', '', 'brew: Pinned (skipping): jq@1.6.0'].join('\n'),
    );
    expect(machine.ran('brew upgrade')).toBe(false);

    const json = await cli.run(['bundle', 'update', 'dev', '--json'], machine);

    expect(json.code).toBe(0);
    expect(json.stderr).toContain('brew: Pinned (skipping): jq@1.6.0');
    expect(JSON.parse(json.stdout)).not.toHaveProperty('withheld');
  });
});
