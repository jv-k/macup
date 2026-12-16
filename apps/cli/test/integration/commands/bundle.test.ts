// #347: `macup bundle <verb>` through the whole entry point, over mkdtemp
// config and cache directories and a FixtureExecRunner. The surface parses
// each verb's flags, no verb is left unbuilt, `list`, `show` and `export`
// read offline, and `create` writes one bundle file from the applist and
// never writes the applist (ADR 0057, ADR 0061, ADR 0062, ADR 0082).

import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ArgsDef, CommandDef } from 'citty';
import { parseArgs, runCommand } from 'citty';
import { LogLevels, consola } from 'consola';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import { BundleSchema } from '../../../src/bundles/schema';
import { bootstrap } from '../../../src/cli/bootstrap';
import type { CliDeps } from '../../../src/cli/types';
import {
  type BundlePrompts,
  UNBUILT_BUNDLE_VERBS,
  buildBundleCommand,
} from '../../../src/commands/bundle';
import { ErrBundleNotFound, ErrUsage } from '../../../src/errors';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { type MainEnv, recording, runMain } from '../../fixtures/run-main';

let home: string;
let env: Record<string, string>;

// citty prints its usage and its parse errors through consola, which stays
// silent under a test runner and drops a message repeated within a second.
// Both are lifted for this file, so each run's output reaches the capture.
const consolaWas = { level: consola.level, throttle: consola.options.throttle };

beforeEach(async () => {
  consola.level = LogLevels.info;
  consola.options.throttle = 0;
  home = await mkdtemp(join(tmpdir(), 'macup-bundle-cmd-'));
  env = {
    HOME: home,
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_STATE_HOME: join(home, 'state'),
    XDG_CACHE_HOME: join(home, 'cache'),
  };
});

afterEach(async () => {
  consola.level = consolaWas.level;
  consola.options.throttle = consolaWas.throttle;
  await rm(home, { recursive: true, force: true });
});

const applistPath = () => join(home, 'config', 'macup', 'applist.yaml');
const bundleFile = (name: string) => join(home, 'config', 'macup', 'bundles', `${name}.yaml`);
const cacheFile = (rel: string) => join(home, 'cache', 'macup', 'bundles', rel);

async function put(path: string, body: object | string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, typeof body === 'string' ? body : YAML.stringify(body));
}

const run = (args: readonly string[], over: Partial<MainEnv> = {}) =>
  runMain(args, { env, home, cwd: home, fixtures: [], onPath: [], ...over });

// The command itself, past the error boundary, so a test sees the error class
// it throws, and with the prompts a test passes in place of a terminal's.
function bundleCommand(prompts?: BundlePrompts): CommandDef {
  const deps = bootstrap({
    debug: false,
    verbose: false,
    env,
    home,
    cwd: home,
    exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
    registry: [],
  });
  return buildBundleCommand(deps, prompts);
}

const missing = (path: string) =>
  stat(path).then(
    () => false,
    () => true,
  );

describe('the bundle verbs parse the surface', () => {
  const tree = buildBundleCommand({} as CliDeps).subCommands as Record<string, CommandDef>;

  // Booleans come before the positionals, so a boolean declared as a string
  // would take the bundle name as its value and the name would go missing.
  it.each<{ verb: string; argv: string[]; parsed: Record<string, unknown> }>([
    { verb: 'list', argv: ['--json'], parsed: { json: true } },
    { verb: 'show', argv: ['base'], parsed: { name: 'base' } },
    {
      verb: 'install',
      argv: ['--no-track', '--refresh', '--dry-run', '--json', 'base'],
      parsed: { name: 'base', track: false, refresh: true, 'dry-run': true, json: true },
    },
    { verb: 'install', argv: ['base'], parsed: { name: 'base', track: true } },
    {
      verb: 'uninstall',
      argv: ['--zap', '--yes', '--dry-run', '--json', 'base'],
      parsed: { name: 'base', zap: true, yes: true, 'dry-run': true, json: true },
    },
    {
      verb: 'update',
      argv: ['--prune', '--refresh', '--yes', '--dry-run', '--json', 'base'],
      parsed: { name: 'base', prune: true, refresh: true, yes: true, 'dry-run': true, json: true },
    },
    {
      verb: 'create',
      argv: ['--all', '--force', '--dry-run', 'work', '--description', 'Work laptop'],
      parsed: { name: 'work', all: true, force: true, 'dry-run': true, description: 'Work laptop' },
    },
    {
      verb: 'create',
      argv: ['--description=Work laptop', 'work'],
      parsed: { name: 'work', description: 'Work laptop' },
    },
    {
      verb: 'add',
      argv: ['--cask', '--dry-run', 'base', 'brew', 'jq'],
      parsed: { name: 'base', plugin: 'brew', pkg: 'jq', cask: true, 'dry-run': true },
    },
    {
      verb: 'remove',
      argv: ['--formula', 'base', 'brew', 'x'],
      parsed: { name: 'base', plugin: 'brew', pkg: 'x', formula: true },
    },
    {
      verb: 'fetch',
      argv: ['--refresh', 'jv-k/bundles/base'],
      parsed: { ref: 'jv-k/bundles/base', refresh: true },
    },
    { verb: 'export', argv: ['base'], parsed: { name: 'base' } },
    { verb: 'diff', argv: ['--json', 'base'], parsed: { name: 'base', json: true } },
  ])('$verb $argv', ({ verb, argv, parsed }) => {
    const args = tree[verb]?.args as ArgsDef;
    const got = parseArgs(argv, args) as Record<string, unknown>;
    expect(Object.fromEntries(Object.keys(parsed).map((k) => [k, got[k]]))).toEqual(parsed);
    for (const flag of argv.filter((a) => a.startsWith('--'))) {
      expect(Object.keys(args), flag).toContain(flag.replace(/^--(no-)?/, '').split('=')[0]);
    }
  });

  it.each([
    ...['show', 'install', 'uninstall', 'create', 'add', 'remove', 'export', 'update', 'diff'].map(
      (verb) => ({ argv: [verb], arg: 'NAME' }),
    ),
    { argv: ['fetch'], arg: 'REF' },
    { argv: ['add', 'base'], arg: 'PLUGIN' },
    { argv: ['remove', 'base', 'brew'], arg: 'PKG' },
  ])('$argv without its next positional exits 1 and names $arg', async ({ argv, arg }) => {
    const r = await run(['bundle', ...argv]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`Missing required positional argument: ${arg}`);
  });

  it('leaves no bundle verb unbuilt (#349)', () => {
    expect(UNBUILT_BUNDLE_VERBS).toEqual([]);
  });
});

it('macup --help lists the bundle noun, and no help or reference lists --names', async () => {
  const top = await run(['--help']);
  expect(top.stdout).toMatch(/bundle <verb>\s+Inspect, share and install bundles/);
  const noun = await run(['bundle', '--help']);
  expect(noun.stdout).toContain('create');
  const list = await run(['bundle', 'list', '--help']);
  expect(list.stdout).toContain('--json');
  for (const out of [top, noun, list]) expect(out.stdout).not.toContain('--names');
});

// An inline `base` shadows the file `base`, and the file `tools` shadows a
// cached `tools`. The applist adopts `base` by name, `web` by its spec, and
// `lint`, which only the cache answers, by its bare name.
async function scene(): Promise<void> {
  await put(applistPath(), {
    bundles: ['base', 'jv-k/bundles/web', 'lint'],
    'bundle-definitions': { base: { brew: { formulas: ['git'] } } },
  });
  await put(bundleFile('base'), { brew: { formulas: ['curl'] } });
  await put(cacheFile('github/acme/kit/lint.yaml'), { npm: ['eslint'] });
  await put(bundleFile('tools'), {
    description: 'Dev tools',
    brew: { formulas: ['git'] },
    npm: ['typescript'],
  });
  await put(cacheFile('github/jv-k/bundles/web.yaml'), { npm: ['eslint'] });
  await put(cacheFile('github/acme/kit/tools.yaml'), { npm: ['prettier'] });
}

describe('bundle list', () => {
  it('lists inline, file, cached and built-in bundles with their source, shadow and adoption', async () => {
    await scene();

    const json = await run(['bundle', 'list', '--json']);
    expect(json.code).toBe(0);
    const rows = JSON.parse(json.stdout) as Record<string, unknown>[];
    expect(rows.map((r) => [r.name, r.source, r.origin, r.shadowed, r.adopted])).toEqual([
      ['base', 'inline', undefined, false, true],
      ['base', 'file', undefined, true, false],
      ['cli-essentials', 'built-in', undefined, false, false],
      ['design', 'built-in', undefined, false, false],
      ['lint', 'cache', 'acme/kit/lint', false, true],
      ['tools', 'file', undefined, false, false],
      ['tools', 'cache', 'acme/kit/tools', true, false],
      ['web', 'cache', 'jv-k/bundles/web', false, true],
      ['web-dev', 'built-in', undefined, false, false],
    ]);
    // A starter bundle has no file to point at (ADR 0095).
    expect(rows.find((r) => r.name === 'design')).not.toHaveProperty('path');

    const text = await run(['bundle', 'list']);
    expect(text.stdout).toMatch(/base\s+inline\s+✔ Tracked/);
    expect(text.stdout).toMatch(
      /base\s+file\s+○ Not tracked\n\s+↳ shadowed by the inline definition/,
    );
    expect(text.stdout).toMatch(/tools\s+file\s+○ Not tracked/);
    expect(text.stdout).toMatch(
      /tools\s+cached acme\/kit\/tools\s+○ Not tracked\n\s+↳ shadowed by the file/,
    );
    expect(text.stdout).toMatch(/web\s+cached jv-k\/bundles\/web\s+✔ Tracked/);
    expect(text.stdout).toMatch(/cli-essentials\s+built-in\s+○ Not tracked/);
    expect(text.stdout).toContain('9 bundles, 3 tracked, 2 shadowed');

    // The shells' lookup: each name once, one per line, and nothing else.
    const names = await run(['bundle', 'list', '--names']);
    expect(names.stdout).toBe('base\ncli-essentials\ndesign\nlint\ntools\nweb\nweb-dev\n');
  });
});

describe('bundle show and export', () => {
  it('show prints the definition and what it resolves to, and calls no ExecRunner', async () => {
    await scene();
    const exec = new FixtureExecRunner({ fixtures: [], onPath: [] });
    const runs = vi.spyOn(exec, 'run');

    const r = await run(['bundle', 'show', 'tools'], { exec });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Dev tools');
    expect(r.stdout).toContain(`file ${bundleFile('tools')}`);
    expect(r.stdout).toContain('resolves to 2 packages across 2 targets');
    expect(r.stderr).toContain('bundle "tools" is defined in 2 places');
    expect(runs).not.toHaveBeenCalled();
  });

  it('export prints an inline body as a bundle file, and a file as its bytes', async () => {
    await scene();

    const inline = await run(['bundle', 'export', 'base']);
    const parsed = BundleSchema.safeParse(YAML.parse(inline.stdout));
    expect(parsed.success).toBe(true);
    expect(YAML.parse(inline.stdout)).toEqual({ version: 1, brew: { formulas: ['git'] } });

    const file = await run(['bundle', 'export', 'tools']);
    expect(file.stdout).toBe(await readFile(bundleFile('tools'), 'utf8'));
  });

  // #732: a name no bundle has blamed the applist, `Invalid configuration at
  // <applist>`, and named no bundle the reader could pick.
  it.each(['show', 'export'])(
    '%s of a name no bundle has says so and names the bundles',
    async (verb) => {
      await scene();
      const err = await runCommand(bundleCommand(), { rawArgs: [verb, 'tols'] }).catch(
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ErrBundleNotFound);
      expect((err as ErrBundleNotFound).exitCode).toBe(1);
      expect((err as ErrBundleNotFound).message).toBe(
        'No bundle is named "tols". The bundles are base, cli-essentials, design, lint, tools, web and web-dev.',
      );
    },
  );
});

describe('bundle create', () => {
  it('captures the applist under a pipe: the packages of each adopted bundle, by name or by spec, and their pins', async () => {
    await put(applistPath(), {
      brew: { formulas: ['git', 'jq'] },
      npm: ['typescript'],
      pins: { brew: { jq: '1.6' }, npm: { 'left-pad': '1.0.0' } },
      bundles: ['base', 'jv-k/bundles/web'],
      'bundle-definitions': { base: { brew: { formulas: ['curl'] } } },
    });
    await put(cacheFile('github/jv-k/bundles/web.yaml'), {
      npm: ['eslint'],
      pins: { npm: { eslint: '8.0.0' } },
    });
    const before = await readFile(applistPath(), 'utf8');

    const r = await run(['bundle', 'create', 'work', '--description', 'Work laptop']);
    expect(r.code).toBe(0);
    expect(r.stdout).not.toContain('?');
    expect(YAML.parse(await readFile(bundleFile('work'), 'utf8'))).toEqual({
      description: 'Work laptop',
      version: 1,
      brew: { formulas: ['git', 'jq', 'curl'] },
      npm: ['typescript', 'eslint'],
      pins: { brew: { jq: '1.6' }, npm: { eslint: '8.0.0' } },
    });
    expect(r.stdout).toContain(`Wrote ${bundleFile('work')}`);
    expect(await readFile(applistPath(), 'utf8')).toBe(before);
  });

  it('writes App Store apps as id: name, and names the app with no id in the summary', async () => {
    await put(applistPath(), { appstore: ['1Password 7', 'Pixelmator'] });

    const r = await run(['bundle', 'create', 'apps'], {
      fixtures: recording('mas'),
      onPath: ['mas'],
    });
    expect(r.code).toBe(0);
    expect(YAML.parse(await readFile(bundleFile('apps'), 'utf8'))).toEqual({
      version: 1,
      appstore: { '1333542190': '1Password 7' },
    });
    expect(r.stdout).toContain('left out, with no App Store id on this machine: Pixelmator');
  });

  it('--all adds what init would detect, beside what the applist tracks', async () => {
    await put(applistPath(), { brew: { formulas: ['jq'] } });

    const r = await run(['bundle', 'create', 'laptop', '--all'], {
      fixtures: recording('brew'),
      onPath: ['brew'],
    });
    expect(r.code).toBe(0);
    const doc = YAML.parse(await readFile(bundleFile('laptop'), 'utf8'));
    expect(doc.brew.formulas).toEqual(['jq', 'git', 'ripgrep']);
  });

  it.each([
    {
      what: 'an existing file',
      name: 'work',
      before: () => put(bundleFile('work'), 'npm: [old]\n'),
    },
    {
      what: 'an inline definition',
      name: 'base',
      before: () =>
        put(applistPath(), { npm: ['x'], 'bundle-definitions': { base: { npm: ['y'] } } }),
    },
  ])('$what: a pipe refuses and names --force, and --force writes', async ({ name, before }) => {
    await put(applistPath(), { npm: ['x'] });
    await before();
    const was = await readFile(bundleFile(name), 'utf8').catch(() => undefined);

    const refused = await run(['bundle', 'create', name]);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('--force');
    expect(await readFile(bundleFile(name), 'utf8').catch(() => undefined)).toBe(was);

    const forced = await run(['bundle', 'create', name, '--force']);
    expect(forced.code).toBe(0);
    expect(YAML.parse(await readFile(bundleFile(name), 'utf8'))).toEqual({
      version: 1,
      npm: ['x'],
    });
  });

  it.each([
    { argv: ['team/work'], hint: 'a name has no slash' },
    { argv: ['work.yaml'], hint: 'try `macup bundle create work`' },
    { argv: ['Work'], hint: 'lowercase letters, digits, - and _' },
    { argv: ['work', '--description='], hint: '--description needs a line of text' },
  ])('refuses $argv with a usage error and a hint', async ({ argv, hint }) => {
    await put(applistPath(), { npm: ['x'] });
    const refused = runCommand(bundleCommand(), { rawArgs: ['create', ...argv] });
    await expect(refused).rejects.toBeInstanceOf(ErrUsage);
    await expect(refused).rejects.toMatchObject({ exitCode: 1 });
    await expect(refused).rejects.toThrow(hint);
    expect(await missing(bundleFile('work'))).toBe(true);
  });

  it('on a terminal, writes the rows the filter keeps, and asks before overwriting', async () => {
    await put(applistPath(), { npm: ['x', 'y'] });
    await put(bundleFile('work'), 'npm: [old]\n');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    let overwrite = false;
    const prompts: BundlePrompts = {
      canPrompt: () => true,
      multiselect: async ({ options }) =>
        options.filter((o) => o.label !== 'y').map((o) => o.value),
      confirm: async () => overwrite,
    };

    await runCommand(bundleCommand(prompts), { rawArgs: ['create', 'work'] });
    expect(await readFile(bundleFile('work'), 'utf8')).toBe('npm: [old]\n');

    overwrite = true;
    await runCommand(bundleCommand(prompts), { rawArgs: ['create', 'work'] });
    expect(YAML.parse(await readFile(bundleFile('work'), 'utf8'))).toEqual({
      version: 1,
      npm: ['x'],
    });
  });

  it('--dry-run prints the YAML and writes nothing', async () => {
    await put(applistPath(), { npm: ['x'] });

    const r = await run(['bundle', 'create', 'work', '--dry-run']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('version: 1\nnpm:\n  - x\n');
    expect(r.stdout).toContain(`[dry-run] would write ${bundleFile('work')}`);
    expect(await missing(dirname(bundleFile('work')))).toBe(true);
  });

  it('an empty capture exits 1 and names --all and init', async () => {
    await put(applistPath(), {});
    const r = await run(['bundle', 'create', 'work']);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Pass --all');
    expect(r.stderr).toContain('macup init');
    expect(await missing(bundleFile('work'))).toBe(true);
  });
});
