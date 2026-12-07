// #348 part 1: `macup bundle install` as a user runs it. Real plugins run
// over a fixture runner with a machine behind it, and every file lives in a
// mkdtemp sandbox, so each test reads the preview, the report and the exit
// code from what the command printed (ADR 0057).
import { describe, expect, it } from 'vitest';
import { bundleCli } from '../../fixtures/bundle-cli';
import { MachineRunner, failed } from '../../fixtures/machine-runner';

const cli = bundleCli();

// dev extends base, which pins node. jq is on the machine already.
async function scene(): Promise<void> {
  await cli.put(cli.applistPath, {});
  await cli.put(cli.bundleFile('base'), {
    brew: { formulas: ['node'] },
    pins: { brew: { node: '22' } },
  });
  await cli.put(cli.bundleFile('dev'), {
    description: 'Dev tools',
    extends: ['base'],
    brew: { formulas: ['jq'], casks: ['raycast'] },
  });
}

describe('bundle install (#348)', () => {
  it('prints the preview with the pin and parent columns, runs, and prints the table again resolved', async () => {
    await scene();
    const machine = new MachineRunner({ formulas: ['jq'] });

    const r = await cli.run(['bundle', 'install', 'dev'], machine);

    expect(r.code).toBe(0);
    const [preview, report] = r.stdout.split('2 planned, 1 already installed');
    expect(preview).toContain(`  DEV  Dev tools\n  file ${cli.bundleFile('dev')}, extends base\n`);
    expect(preview).toContain(
      [
        '  • brew  jq (formula)    already installed',
        '  ℹ brew  node (formula)  planned            ≤ 22  from base',
        '  ℹ brew  raycast (cask)  planned',
      ].join('\n'),
    );
    expect(report).toContain(
      [
        '  • brew  jq (formula)    already installed',
        '  ✔ brew  node (formula)  installed          ≤ 22  from base',
        '  ✔ brew  raycast (cask)  installed',
        '',
        '  2 installed, 1 already installed',
      ].join('\n'),
    );
    expect(machine.ran('brew install jq')).toBe(false);
  });

  it('a dry run prints a [dry-run] line only for each package it would install, and writes nothing', async () => {
    await scene();
    const machine = new MachineRunner({ formulas: ['jq'] });

    const r = await cli.run(['bundle', 'install', 'dev', '--dry-run'], machine);

    expect(r.code).toBe(0);
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('[dry-run] brew install'));
    expect(lines).toEqual(['[dry-run] brew install node', '[dry-run] brew install --cask raycast']);
    expect(r.stdout).toContain('Dry run: 2 planned, 1 already installed');
    expect(await cli.stateOnDisk()).toBeUndefined();
    expect(await cli.yamlAt(cli.applistPath)).toEqual({});
  });

  it.each([
    { effect: 'would track', argv: ['dev', '--dry-run'], line: /ℹ would track dev under bundles:/ },
    { effect: 'tracked', argv: ['dev'], line: /ℹ tracked: dev is under bundles:/ },
    {
      effect: 'untracked',
      argv: ['./config/macup/bundles/dev.yaml'],
      line: /! untracked: \.\/config\/macup\/bundles\/dev\.yaml is a local path/,
    },
  ])('after the summary, the applist effect line says $effect', async ({ argv, line }) => {
    await scene();

    const r = await cli.run(['bundle', 'install', ...argv], new MachineRunner());

    expect(r.stdout).toMatch(new RegExp(`\\d+ (planned|installed)\\n\\s+${line.source}`));
  });

  it('--json prints the report document alone, with dryRun, the outcomes and the bundle columns', async () => {
    await scene();

    const r = await cli.run(
      ['bundle', 'install', 'dev', '--dry-run', '--json'],
      new MachineRunner({ formulas: ['jq'] }),
    );

    const report = JSON.parse(r.stdout);
    expect(report.dryRun).toBe(true);
    expect(report.packages).toEqual([
      expect.objectContaining({
        ref: expect.objectContaining({ name: 'jq' }),
        outcome: 'already-present',
      }),
      expect.objectContaining({
        ref: expect.objectContaining({ name: 'node' }),
        outcome: 'planned',
        pin: '22',
        from: 'base',
      }),
      expect.objectContaining({
        ref: expect.objectContaining({ name: 'raycast' }),
        outcome: 'planned',
      }),
    ]);
    expect(report.packages[2]).not.toHaveProperty('from');
  });

  it.each([
    {
      case: 'a failed package',
      machine: () => new MachineRunner({ fail: { 'brew install node': failed('no bottle') } }),
    },
    {
      case: 'an unavailable target',
      machine: () => new MachineRunner({ onPath: ['mas'] }),
    },
  ])('exits 1 for $case, where full realization (the first test) exits 0', async ({ machine }) => {
    await scene();

    const r = await cli.run(['bundle', 'install', 'dev'], machine());

    expect(r.code).toBe(1);
  });
});

describe('bundle install of a starter bundle (ADR 0095)', () => {
  it('installs the bundle macup carries, tracks its bare name, and records its source as built-in', async () => {
    await cli.put(cli.applistPath, {});
    const masInstall = { stdout: '', stderr: '', exitCode: 0 };
    const machine = new MachineRunner({
      fixtures: [{ cmd: 'mas', args: ['install', '1287239339'], result: masInstall }],
    });

    const r = await cli.run(['bundle', 'install', 'design'], machine);

    expect(r.code).toBe(0);
    expect(r.stdout).toContain('  DESIGN  Design apps and a colour picker\n  built into macup\n');
    for (const line of [
      'brew install --cask figma',
      'brew install --cask imageoptim',
      'mas install 1287239339',
    ]) {
      expect(machine.ran(line), line).toBe(true);
    }
    expect((await cli.yamlAt(cli.applistPath)).bundles).toEqual(['design']);
    expect((await cli.stateOnDisk())?.bundles.design?.source).toEqual({
      kind: 'built-in',
      origin: 'design',
    });
  });

  it('installs a local file of a starter name in its place, and prints the shadow warning', async () => {
    await cli.put(cli.applistPath, {});
    await cli.put(cli.bundleFile('design'), { brew: { casks: ['sketch'] } });
    const machine = new MachineRunner();

    const r = await cli.run(['bundle', 'install', 'design'], machine);

    expect(r.code).toBe(0);
    // The preview carries the plan's warnings (ADR 0057).
    expect(r.stdout).toContain(
      `! bundle "design" is defined in 2 places; using file ${cli.bundleFile('design')}, which shadows the built-in starter bundle`,
    );
    expect(machine.ran('brew install --cask sketch')).toBe(true);
    expect(machine.ran('brew install --cask figma')).toBe(false);
  });
});
