// #348 part 4: `macup bundle add`, `bundle remove` and `bundle fetch` as a
// user runs them, over mkdtemp files and a fixture runner. add and remove
// edit one bundle file through the YAML syntax tree and act only on a file in
// the bundles directory, and fetch fills the cache with one curl call
// (ADR 0062, ADR 0082).
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { bundleCli } from '../../fixtures/bundle-cli';
import { MachineRunner } from '../../fixtures/machine-runner';

const cli = bundleCli();

const COMMENTED = `# The tools every laptop gets.
description: Dev tools # shown in the preview
version: 1

brew:
  formulas:
    - jq # for the scripts
    - fd
  casks:
    - iterm2 # the terminal
npm:
  - typescript
`;

const text = (path: string) => readFile(path, 'utf8');
const quiet = () => new FixtureExecRunner({ fixtures: [], onPath: [] });

describe('bundle add and remove (#348)', () => {
  it('adds a cask and removes it again, leaving every other line and comment as it was', async () => {
    await cli.put(cli.applistPath, {});
    await cli.put(cli.bundleFile('dev'), COMMENTED);

    const added = await cli.run(['bundle', 'add', 'dev', 'brew', 'raycast', '--cask'], quiet());

    expect(added.code).toBe(0);
    const lines = COMMENTED.split('\n');
    lines.splice(10, 0, '    - raycast');
    expect(await text(cli.bundleFile('dev'))).toBe(lines.join('\n'));

    const removed = await cli.run(
      ['bundle', 'remove', 'dev', 'brew', 'raycast', '--cask'],
      quiet(),
    );

    expect(removed.code).toBe(0);
    expect(await text(cli.bundleFile('dev'))).toBe(COMMENTED);
  });

  const fileScene = async () => {
    await cli.put(cli.applistPath, {});
    await cli.put(cli.bundleFile('dev'), COMMENTED);
  };

  it.each([
    {
      where: 'an inline name',
      setup: () =>
        cli.put(cli.applistPath, { 'bundle-definitions': { dev: { npm: ['typescript'] } } }),
      refusal: /defined inline under bundle-definitions: in .*applist\.yaml, so edit it there/,
    },
    {
      where: 'a cached name',
      setup: async () => {
        await cli.put(cli.applistPath, {});
        await cli.put(cli.cacheFile('github/acme/kit/dev.yaml'), { npm: ['typescript'] });
      },
      refusal:
        /"dev" is a cached copy of acme\/kit\/dev, and `macup bundle fetch` writes the cache again/,
    },
    {
      where: 'a starter bundle (ADR 0095)',
      setup: () => cli.put(cli.applistPath, {}),
      name: 'design',
      refusal:
        /"design" is a starter bundle built into macup, so it cannot be edited\. Copy it into a file of its name, which shadows it: `macup bundle export design > .*\/bundles\/design\.yaml`/,
    },
    {
      where: 'a plugin that is not a bundle target',
      setup: fileScene,
      argv: ['system', 'macOS'],
      refusal: /system is not a bundle target\. The targets are brew, /,
    },
    {
      where: '--formula with --cask',
      setup: fileScene,
      argv: ['brew', 'jq', '--formula', '--cask'],
      refusal: /--formula and --cask are mutually exclusive/,
    },
  ])(
    'refuses $where and writes nothing',
    async ({ setup, name = 'dev', argv = ['npm', 'tsx'], refusal }) => {
      await setup();
      const before = await text(cli.applistPath);

      const r = await cli.run(['bundle', 'add', name, ...argv], quiet());

      expect(r.code).toBe(1);
      expect(r.stderr).toMatch(refusal);
      expect(await text(cli.applistPath)).toBe(before);
    },
  );

  it('--dry-run says what it would add and leaves the file unchanged', async () => {
    await cli.put(cli.applistPath, {});
    await cli.put(cli.bundleFile('dev'), COMMENTED);

    const r = await cli.run(['bundle', 'add', 'dev', 'npm', 'tsx', '--dry-run'], quiet());

    expect(r.code).toBe(0);
    expect(r.stdout).toContain(`[dry-run] would add npm tsx to ${cli.bundleFile('dev')}`);
    expect(await text(cli.bundleFile('dev'))).toBe(COMMENTED);
  });

  it.each([
    {
      what: 'add of a package the bundle lists under another spelling',
      argv: ['add', 'dev', 'brew', 'homebrew/core/jq'],
      says: 'brew homebrew/core/jq is already in dev, so nothing changed.',
    },
    {
      what: 'remove of a package the bundle does not list',
      argv: ['remove', 'dev', 'npm', 'tsx'],
      says: 'npm tsx is not in dev, so nothing changed.',
    },
  ])('$what reports it and writes nothing', async ({ argv, says }) => {
    await cli.put(cli.applistPath, {});
    await cli.put(cli.bundleFile('dev'), COMMENTED);

    const r = await cli.run(['bundle', ...argv], quiet());

    expect(r.code).toBe(0);
    expect(r.stdout).toContain(says);
    expect(await text(cli.bundleFile('dev'))).toBe(COMMENTED);
  });

  it('adds an App Store app by its id, with the label list() gives it', async () => {
    await cli.put(cli.applistPath, {});
    await cli.put(cli.bundleFile('apps'), { npm: ['typescript'] });
    const machine = new MachineRunner({ apps: { '409183694': 'Keynote' } });

    const r = await cli.run(['bundle', 'add', 'apps', 'appstore', '409183694'], machine);

    expect(r.code).toBe(0);
    expect(YAML.parse(await text(cli.bundleFile('apps'))).appstore).toEqual({
      '409183694': 'Keynote',
    });
  });

  it('refuses to name an App Store app when the applist disables appstore, and asks it nothing (ADR 0099)', async () => {
    await cli.put(cli.applistPath, { plugins: { disabled: ['appstore'] } });
    await cli.put(cli.bundleFile('apps'), { npm: ['typescript'] });
    const machine = new MachineRunner({ apps: { '409183694': 'Keynote' } });

    const r = await cli.run(['bundle', 'add', 'apps', 'appstore', '409183694'], machine);

    expect(r.code).toBe(1);
    expect(r.stderr).toContain('appstore is disabled');
    expect(machine.ran('mas')).toBe(false);
    expect(YAML.parse(await text(cli.bundleFile('apps'))).appstore).toBeUndefined();
  });
});

describe('bundle fetch (#348)', () => {
  it('fetches a spec into the cache with one curl call, and a second fetch makes none', async () => {
    await cli.put(cli.applistPath, {});
    const raw = 'https://raw.githubusercontent.com/acme/kit/HEAD/dev.yaml';
    const body = YAML.stringify({ npm: ['typescript'] });
    const machine = new MachineRunner({
      onPath: ['curl'],
      fixtures: [
        {
          cmd: 'curl',
          args: ['-fsSL', '--max-time', '20', raw],
          result: { stdout: body, stderr: '', exitCode: 0 },
        },
      ],
    });

    const first = await cli.run(['bundle', 'fetch', 'acme/kit/dev'], machine);

    const cached = cli.cacheFile('github/acme/kit/dev.yaml');
    expect(first.code).toBe(0);
    expect(first.stdout).toContain(`Fetched acme/kit/dev into ${cached}`);
    expect(await text(cached)).toBe(body);

    const second = await cli.run(['bundle', 'fetch', 'acme/kit/dev'], machine);

    expect(second.stdout).toContain(`acme/kit/dev is cached at ${cached}`);
    expect(machine.calls.filter((c) => c.startsWith('curl'))).toEqual([
      `curl -fsSL --max-time 20 ${raw}`,
    ]);
  });
});
