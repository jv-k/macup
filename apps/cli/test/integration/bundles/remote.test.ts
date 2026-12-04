// ADR 0082 decisions 4 to 6 and 13: remote bundles come through curl on the
// ExecRunner into a cache. The runner is a FixtureExecRunner, so no test
// starts a subprocess or touches the network.
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';
import {
  type RemoteOptions,
  createRemoteSource,
  fetchBundle,
  remoteCachePath,
  remoteUrl,
} from '../../../src/bundles/remote';
import {
  type ResolveContext,
  classifyReference,
  resolveBundle,
} from '../../../src/bundles/resolve';
import { bundleCacheDir, bundlesDir } from '../../../src/config/paths';
import { InlineBundleSchema } from '../../../src/config/schema';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import { expectConfigError } from './config-error';

const SPEC = 'jv-k/bundles/base';
const RAW = 'https://raw.githubusercontent.com/jv-k/bundles/HEAD/base.yaml';
const CURL_ARGS = ['-fsSL', '--max-time', '20', RAW];
const ok = (body: object) => ({ stdout: YAML.stringify(body), stderr: '', exitCode: 0 });
const failed = { stdout: '', stderr: 'curl: (6) Could not resolve host', exitCode: 6 };

let home: string;
let cacheDir: string;
let dir: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'macup-remote-'));
  cacheDir = bundleCacheDir({ XDG_CACHE_HOME: join(home, 'cache') }, home);
  dir = bundlesDir({ XDG_CONFIG_HOME: join(home, 'config') }, home);
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function put(path: string, body: object): Promise<string> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, YAML.stringify(body));
  return path;
}

const cachedSpec = () => join(cacheDir, 'github', 'jv-k', 'bundles', 'base.yaml');
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

function runner(result = ok({ npm: ['fetched'] }), onPath = ['curl']) {
  const exec = new FixtureExecRunner({
    fixtures: [{ cmd: 'curl', args: CURL_ARGS, result }],
    onPath,
  });
  return { exec, run: vi.spyOn(exec, 'run') };
}

function context(
  remote: Omit<RemoteOptions, 'cacheDir'>,
  over: Partial<ResolveContext> = {},
): ResolveContext {
  return {
    definitions: {},
    applistPath: join(home, 'config', 'macup', 'applist.yaml'),
    bundlesDir: dir,
    home,
    cwd: home,
    remote: createRemoteSource({ ...remote, cacheDir }),
    ...over,
  };
}

const names = (r: Awaited<ReturnType<typeof resolveBundle>>) => r.flat.packages.map((p) => p.name);

describe('remote bundles: the cache (ADR 0082)', () => {
  it.each([
    {
      label: 'a cache hit makes no curl call',
      cached: true,
      refresh: false,
      result: ok({ npm: ['fetched'] }),
      calls: 0,
      got: ['cached'],
      warns: 0,
    },
    {
      label: 'a cache miss fetches once',
      cached: false,
      refresh: false,
      result: ok({ npm: ['fetched'] }),
      calls: 1,
      got: ['fetched'],
      warns: 0,
    },
    {
      label: 'a refresh fetches although cached',
      cached: true,
      refresh: true,
      result: ok({ npm: ['fetched'] }),
      calls: 1,
      got: ['fetched'],
      warns: 0,
    },
    {
      label: 'a failed fetch falls back to the cache with a warning',
      cached: true,
      refresh: true,
      result: failed,
      calls: 1,
      got: ['cached'],
      warns: 1,
    },
  ])('$label', async ({ cached, refresh, result, calls, got, warns }) => {
    if (cached) await put(cachedSpec(), { npm: ['cached'] });
    const { exec, run } = runner(result);

    const resolved = await resolveBundle(SPEC, context({ exec, refresh }));

    expect(run).toHaveBeenCalledTimes(calls);
    expect(names(resolved)).toEqual(got);
    expect(resolved.warnings).toHaveLength(warns);
    expect(YAML.parse(await readFile(cachedSpec(), 'utf8'))).toEqual({ npm: got });
  });

  it.each([
    [
      'a failed fetch with no cache entry',
      failed,
      ['curl'],
      /could not fetch .*Could not resolve host/,
    ],
    ['curl missing from PATH', ok({}), [], /curl is not on PATH/],
    ['a fetched body that fails the schema', ok({ xcode: ['16.0'] }), ['curl'], /Unrecognized key/],
    [
      'a fetched body whose extends a cached bundle cannot use',
      ok({ extends: ['./common.yaml'] }),
      ['curl'],
      /a relative path needs a bundle file to be relative to, and this one is cache/,
    ],
  ])(
    'fails resolve with a config error, and caches nothing, for %s',
    async (_label, result, onPath, message) => {
      const { exec } = runner(result, onPath);
      await expectConfigError(resolveBundle(SPEC, context({ exec })), message);
      expect(await exists(cachedSpec())).toBe(false);
    },
  );

  it.each([
    [
      'a dry run',
      { dryRun: true },
      /\[dry-run\] curl -fsSL --max-time 20 https:\/\/raw\.githubusercontent\.com\/jv-k\/bundles\/HEAD\/base\.yaml\nRun `macup bundle fetch jv-k\/bundles\/base` first/,
    ],
    [
      'a verb that resolves offline',
      { offline: true },
      /only the bundle verbs fetch\. Run `macup bundle fetch jv-k\/bundles\/base` first/,
    ],
  ])('makes no curl call and writes no cache on a miss under %s', async (_label, mode, message) => {
    const { exec, run } = runner();
    await expectConfigError(resolveBundle(SPEC, context({ exec, ...mode })), message);
    expect(run).not.toHaveBeenCalled();
    expect(await exists(cacheDir)).toBe(false);
  });

  it.each([
    [SPEC, RAW, 'github/jv-k/bundles/base.yaml'],
    [
      'jv-k/bundles/roles/web.yaml',
      'https://raw.githubusercontent.com/jv-k/bundles/HEAD/roles/web.yaml',
      'github/jv-k/bundles/roles/web.yaml',
    ],
    [
      'https://example.com/team/base.yaml',
      'https://example.com/team/base.yaml',
      'url/example.com/team/base.yaml',
    ],
  ])('maps %s to its fetch URL and cache path', (ref, url, path) => {
    expect(remoteUrl(ref)).toBe(url);
    expect(remoteCachePath(ref, cacheDir)).toBe(join(cacheDir, path));
  });

  it('refuses a spec with no path, and shows the expected form', () => {
    expect(() => remoteUrl('jv-k/bundles')).toThrow(
      expect.objectContaining({
        exitCode: 1,
        message: expect.stringMatching(/owner\/repo\/path, such as jv-k\/bundles\/base/),
      }),
    );
  });
});

describe('remote bundles: the cache rung of a bare name (ADR 0062)', () => {
  it('reaches a cached remote, records its origin spec, and loses to a file of the same name with a shadow warning', async () => {
    await put(cachedSpec(), { npm: ['cached'] });
    const { exec, run } = runner();
    const ctx = context({ exec });

    const cachedOnly = await resolveBundle('base', ctx);
    expect(cachedOnly.source).toEqual({ kind: 'cache', path: cachedSpec(), origin: SPEC });
    expect(cachedOnly.portable).toBe(SPEC);

    const file = await put(join(dir, 'base.yaml'), { npm: ['local'] });
    const shadowed = await resolveBundle('base', ctx);
    expect(shadowed.portable).toBe('base');
    expect(names(shadowed)).toEqual(['local']);
    expect(shadowed.warnings).toEqual([
      `bundle "base" is defined in 2 places; using file ${file}, which shadows cached ${SPEC} at ${cachedSpec()}`,
    ]);
    expect(run).not.toHaveBeenCalled();
  });

  it('records the full origin of a cached URL, its http scheme and .yml extension kept (#400)', async () => {
    const url = 'http://example.com/team/base.yml';
    const exec = new FixtureExecRunner({
      fixtures: [
        { cmd: 'curl', args: ['-fsSL', '--max-time', '20', url], result: ok({ npm: ['x'] }) },
      ],
      onPath: ['curl'],
    });
    await resolveBundle(url, context({ exec }));

    const resolved = await resolveBundle('base', context({ exec, offline: true }));

    expect(resolved.portable).toBe(url);
    // A spec spelled with .yml stays a local path, so a remote .yml file is named by its URL.
    expect([classifyReference('jv-k/bundles/base.yml'), classifyReference(url)]).toEqual([
      'path',
      'url',
    ]);
  });

  it('picks the first of two cached origins in sorted path order, and names both', async () => {
    const first = await put(join(cacheDir, 'github', 'acme', 'dots', 'base.yaml'), {
      npm: ['acme'],
    });
    await put(cachedSpec(), { npm: ['jv-k'] });
    const { exec } = runner();

    const resolved = await resolveBundle('base', context({ exec }));

    expect(resolved.portable).toBe('acme/dots/base');
    expect(resolved.warnings).toEqual([
      `bundle "base" is defined in 2 places; using cached acme/dots/base at ${first}, which shadows cached ${SPEC} at ${cachedSpec()}`,
    ]);
  });
});

describe('fetchBundle', () => {
  it('fetches into the cache, reports the shadow it caused, and plans the fetch under a dry run', async () => {
    const { exec, run } = runner();
    const definitions = { base: InlineBundleSchema.parse({ npm: ['inline'] }) };
    const applistPath = join(home, 'applist.yaml');
    const deps = { exec, cacheDir, definitions, applistPath, bundlesDir: dir };

    expect(await fetchBundle(SPEC, {}, { ...deps, dryRun: true })).toEqual({
      path: cachedSpec(),
      fetched: false,
      planned: `[dry-run] curl -fsSL --max-time 20 ${RAW}`,
      warnings: [],
    });
    expect(run).not.toHaveBeenCalled();

    expect(await fetchBundle(SPEC, {}, deps)).toEqual({
      path: cachedSpec(),
      fetched: true,
      shadow: `bundle "base" is defined in 2 places; using inline in ${applistPath}, which shadows cached ${SPEC} at ${cachedSpec()}`,
      warnings: [],
    });
    // Once cached, a dry run plans nothing, because a real run would fetch nothing.
    expect((await fetchBundle(SPEC, {}, { ...deps, dryRun: true })).planned).toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
