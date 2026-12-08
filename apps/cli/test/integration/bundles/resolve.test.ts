// ADR 0062 and ADR 0097: one resolver climbs the ladder for a reference and
// reads the one stand-alone body it reaches. Every file lives under a mkdtemp sandbox.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import YAML from 'yaml';
import type { BundleBody } from '../../../src/bundles/body';
import {
  type RemoteSource,
  type ResolveContext,
  nullRemoteSource,
  resolveBundle,
} from '../../../src/bundles/resolve';
import { bundlesDir } from '../../../src/config/paths';
import { InlineBundleSchema } from '../../../src/config/schema';
import { expectConfigError } from './config-error';

let home: string;
let dir: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'macup-resolve-'));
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

const file = (name: string, body: object) => put(join(dir, `${name}.yaml`), body);
const inline = (body: object): BundleBody => InlineBundleSchema.parse(body);

function context(over: Partial<ResolveContext> = {}): ResolveContext {
  return {
    definitions: {},
    applistPath: join(home, 'config', 'macup', 'applist.yaml'),
    bundlesDir: dir,
    home,
    cwd: join(home, 'config', 'macup'),
    remote: nullRemoteSource,
    ...over,
  };
}

describe('resolveBundle: one stand-alone body (ADR 0097)', () => {
  it('reads the definition into its contents in order, each package once by identity, with its pins', async () => {
    await file('app', {
      brew: { formulas: ['git', 'user/tap/foo', 'foo', 'jq'] },
      appstore: { '497799835': 'Xcode' },
      npm: ['tsx'],
      pins: { brew: { node: '22', casks: { docker: '4.30' } }, npm: { tsx: '4' } },
    });

    const resolved = await resolveBundle('app', context());

    expect(resolved.contents.packages).toEqual([
      { key: 'brew.formulas', name: 'git' },
      { key: 'brew.formulas', name: 'user/tap/foo' },
      { key: 'brew.formulas', name: 'jq' },
      { key: 'npm', name: 'tsx' },
      { key: 'appstore', id: '497799835', name: 'Xcode' },
    ]);
    expect(resolved.contents.pins).toEqual([
      { target: 'brew', name: 'node', version: '22' },
      { target: 'brew', subtype: 'casks', name: 'docker', version: '4.30' },
      { target: 'npm', name: 'tsx', version: '4' },
    ]);
    expect(resolved.warnings).toEqual([]);
  });

  it.each([
    ['a newer format version', { version: 2 }, /app\.yaml.*version 2 is newer/s],
    [
      'a file whose name: is not its file name',
      { name: 'other' },
      /name: "other" does not match the file name "app"/,
    ],
  ])('refuses %s as the file loads', async (_label, body, message) => {
    await file('app', body);
    await expectConfigError(resolveBundle('app', context()), message);
  });
});

describe('resolveBundle: the ladder (ADR 0062)', () => {
  it('takes an inline body over a file of the same name, warns once naming both, and reaches the file by path', async () => {
    const path = await file('base', { npm: ['from-file'] });
    const ctx = context({ definitions: { base: inline({ npm: ['from-inline'] }) } });

    const byName = await resolveBundle('base', ctx);
    expect(byName.source).toEqual({ kind: 'inline', applistPath: ctx.applistPath });
    expect(byName.contents.packages).toEqual([{ key: 'npm', name: 'from-inline' }]);
    expect(byName.warnings).toEqual([
      `bundle "base" is defined in 2 places; using inline in ${ctx.applistPath}, which shadows file ${path}`,
    ]);

    const byPath = await resolveBundle('./bundles/base.yaml', ctx);
    expect(byPath.source).toEqual({ kind: 'path', path });
    expect(byPath.contents.packages).toEqual([{ key: 'npm', name: 'from-file' }]);
    expect(byPath.warnings).toEqual([]);
  });

  it('returns the portable identity of each rung, and none for a path', async () => {
    const cache = join(home, 'cache');
    const cached = await put(join(cache, 'github', 'jv-k', 'bundles', 'cached.yaml'), {});
    const loads: string[] = [];
    const remote: RemoteSource = {
      load: async (ref) => {
        loads.push(ref);
        return {
          path: await put(join(cache, 'fetched', 'team.yaml'), {}),
          text: '{}',
          warnings: [],
        };
      },
      cached: async (name) =>
        name === 'cached' ? [{ path: cached, origin: 'jv-k/bundles/cached' }] : [],
    };
    await file('local', {});
    const ctx = context({ definitions: { mine: inline({}) }, remote });

    const portable = async (ref: string) => {
      const r = await resolveBundle(ref, ctx);
      return [r.source.kind, r.portable];
    };
    expect(await portable('mine')).toEqual(['inline', 'mine']);
    expect(await portable('local')).toEqual(['file', 'local']);
    expect(await portable('cached')).toEqual(['cache', 'jv-k/bundles/cached']);
    expect(await portable('./bundles/local.yaml')).toEqual(['path', undefined]);
    expect(await portable('https://example.com/team.yaml')).toEqual([
      'cache',
      'https://example.com/team.yaml',
    ]);
    expect(await portable('jv-k/bundles/team')).toEqual(['cache', 'jv-k/bundles/team']);
    expect(loads).toEqual(['https://example.com/team.yaml', 'jv-k/bundles/team']);
  });

  it.each([
    {
      name: 'cli-essentials',
      packages: ['git', 'gh', 'jq', 'ripgrep', 'fd', 'bat', 'fzf', 'eza', 'zoxide', 'tmux'].map(
        (name) => ['brew.formulas', name],
      ),
    },
    {
      name: 'web-dev',
      packages: [
        ['brew.formulas', 'node'],
        ['brew.formulas', 'pnpm'],
        ['brew.casks', 'visual-studio-code'],
        ['brew.casks', 'docker-desktop'],
        ['brew.casks', 'firefox'],
        ['brew.casks', 'google-chrome'],
        ['npm', 'typescript'],
      ],
    },
    {
      name: 'design',
      packages: [
        ['brew.casks', 'figma'],
        ['brew.casks', 'imageoptim'],
        ['appstore', 'ColorSlurp', '1287239339'],
      ],
    },
  ])(
    'resolves the starter bundle $name from the binary, on the lowest rung (ADR 0095)',
    async ({ name, packages }) => {
      const resolved = await resolveBundle(name, context());

      expect(resolved.source).toEqual({ kind: 'built-in' });
      expect(resolved.portable).toBe(name);
      expect(resolved.body.description).toMatch(/\S/);
      expect(
        resolved.contents.packages.map((p) => [p.key, p.name, ...(p.id ? [p.id] : [])]),
      ).toEqual(packages);
      expect(resolved.warnings).toEqual([]);
    },
  );

  it('lets a file of a starter bundle name shadow it, with the shadow warning (ADR 0095)', async () => {
    const path = await file('design', { brew: { casks: ['sketch'] } });

    const resolved = await resolveBundle('design', context());

    expect(resolved.source).toEqual({ kind: 'file', path });
    expect(resolved.contents.packages).toEqual([{ key: 'brew.casks', name: 'sketch' }]);
    expect(resolved.warnings).toEqual([
      `bundle "design" is defined in 2 places; using file ${path}, which shadows the built-in starter bundle`,
    ]);
  });

  it('fails a URL or spec with a config error when the remote source is the null one', async () => {
    for (const ref of ['https://example.com/team.yaml', 'jv-k/bundles/team']) {
      await expectConfigError(resolveBundle(ref, context()), /there is no remote source/);
    }
  });

  it('fails a path it cannot read with a config error, as it fails a missing one', async () => {
    await expectConfigError(resolveBundle('~', context()), /cannot read the bundle file: EISDIR/);
    await expectConfigError(resolveBundle('./none.yaml', context()), /no bundle file here/);
  });
});
