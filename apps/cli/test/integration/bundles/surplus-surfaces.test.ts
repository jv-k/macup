// #434: every surface that names a moved bundle's Surplus asks the one
// adopted set, so `bundle diff`, the BUNDLES tab, doctor's Bundles section and
// the `brew list` marker name the same packages (ADR 0063). One mkdtemp
// sandbox, a fixture runner with a machine behind it, and no live subprocess.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openAdoptedSet } from '../../../src/bundles/adopted';
import { ConfigStore } from '../../../src/config/store';
import { loadBundles } from '../../../src/dashboard/bundles';
import { bundleCli } from '../../fixtures/bundle-cli';
import { MachineRunner } from '../../fixtures/machine-runner';

const cli = bundleCli();

const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });
const at = '2026-12-01T10:00:00Z';
const lastKnown = (...names: string[]) => ({
  source: { kind: 'file' as const, origin: 'x' },
  resolvedAt: at,
  packages: names.map(formula),
  pins: [],
});

// dev was installed with jq, fd, bat, wget and rg, and now lists jq and git.
// Of what it dropped, the applist lists bat, tools claims wget, and macup did
// not install rg, so fd alone is surplus.
async function movedDev(): Promise<MachineRunner> {
  await cli.put(cli.applistPath, { brew: { formulas: ['bat'] }, bundles: ['dev', 'tools'] });
  await cli.put(cli.bundleFile('dev'), { brew: { formulas: ['jq', 'git'] } });
  await cli.put(cli.bundleFile('tools'), { brew: { formulas: ['wget'] } });
  await cli.state({
    provenance: ['jq', 'fd', 'bat', 'wget'].map((name) => ({ ...formula(name), at })),
    bundles: { dev: lastKnown('jq', 'fd', 'bat', 'wget', 'rg'), tools: lastKnown('wget') },
  });
  return new MachineRunner({ formulas: ['jq', 'git', 'fd', 'bat', 'wget', 'rg'] });
}

describe('the Surplus of a moved bundle (#434)', () => {
  it('is the same on bundle diff, the BUNDLES tab, doctor and the brew list marker', async () => {
    const machine = await movedDev();

    const diff = await cli.run(['bundle', 'diff', 'dev', '--json'], machine);
    const fromDiff = (JSON.parse(diff.stdout) as { surplus: { name: string }[] }).surplus.map(
      (p) => p.name,
    );

    const store = new ConfigStore({
      applistPath: cli.applistPath,
      backupDir: join(cli.home, 'backups'),
    });
    await store.load();
    const input = {
      store,
      applistPath: cli.applistPath,
      env: cli.env,
      home: cli.home,
      cwd: cli.home,
      exec: machine,
    };
    const entries = await loadBundles(input, await openAdoptedSet(store, input));
    const fromTab = entries.find((e) => e.name === 'dev')?.surplus;

    const doctor = await cli.run(['doctor', '--json'], machine);
    const sections = (
      JSON.parse(doctor.stdout) as {
        sections: { title: string; results: { label: string; detail?: string }[] }[];
      }
    ).sections;
    const fromDoctor = (sections.find((s) => s.title === 'Bundles')?.results ?? [])
      .filter((r) => r.label === 'Surplus package')
      .map((r) => /^brew:(\S+) is no longer in dev/.exec(r.detail ?? '')?.[1]);

    const list = await cli.run(['brew', 'list', '--json'], machine);
    const fromMarker = (JSON.parse(list.stdout) as { ref: { name: string }; marker?: string }[])
      .filter((row) => row.marker === 'removed')
      .map((row) => row.ref.name);

    expect(fromDiff).toEqual(['fd']);
    expect({ fromTab, fromDoctor, fromMarker }).toEqual({
      fromTab: fromDiff,
      fromDoctor: fromDiff,
      fromMarker: fromDiff,
    });
  });
});
