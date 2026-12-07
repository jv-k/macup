// ADR 0046 and ADR 0062: one resolver climbs the ladder for a reference and
// flattens its extends chain. Every file lives under a mkdtemp sandbox.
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

describe('resolveBundle: extends (ADR 0046)', () => {
  it('expands a diamond once in stable order, dedupes by identity, and takes the nearest App Store label in silence', async () => {
    await file('base', {
      brew: { formulas: ['git', 'user/tap/foo'] },
      appstore: { '497799835': 'Xcode (old)' },
    });
    // Two spellings of one file, so the diamond is also two names for one visit.
    await file('left', {
      extends: ['base'],
      brew: { formulas: ['ripgrep', 'git'] },
      appstore: { '497799835': 'Xcode' },
    });
    await file('right', { extends: ['./base.yaml'], npm: ['tsx'] });
    await file('app', { extends: ['left', 'right'], brew: { formulas: ['foo', 'jq'] } });

    const resolved = await resolveBundle('app', context());

    // A second visit to base after left would put its old label back.
    expect(resolved.flat.packages).toEqual([
      { key: 'brew.formulas', name: 'git', from: 'base' },
      { key: 'brew.formulas', name: 'user/tap/foo', from: 'base' },
      { key: 'appstore', id: '497799835', name: 'Xcode', from: 'base' },
      { key: 'brew.formulas', name: 'ripgrep', from: 'left' },
      { key: 'npm', name: 'tsx', from: 'right' },
      { key: 'brew.formulas', name: 'jq', from: 'app' },
    ]);
    // The chain the flatten visited, base once, the bundle itself last.
    expect(resolved.chain).toEqual(['base', 'left', 'right', 'app']);
    expect(resolved.warnings).toEqual([]);
  });

  it('refuses a cycle and names its path', async () => {
    await file('a', { extends: ['b'] });
    await file('b', { extends: ['c'] });
    await file('c', { extends: ['a'] });
    await expectConfigError(resolveBundle('a', context()), /extends cycle: a -> b -> c -> a/);
  });

  it('resolves pins nearest first, and warns once for a different value and never for an equal one', async () => {
    await file('base', {
      pins: { brew: { node: '20', casks: { docker: '4.30' } }, npm: { tsx: '4' } },
    });
    await file('dev', { extends: ['base'], pins: { brew: { node: '22' }, npm: { tsx: '4' } } });

    const resolved = await resolveBundle('dev', context());

    expect(resolved.flat.pins).toEqual([
      { target: 'brew', name: 'node', version: '22', from: 'dev' },
      { target: 'brew', subtype: 'casks', name: 'docker', version: '4.30', from: 'base' },
      { target: 'npm', name: 'tsx', version: '4', from: 'dev' },
    ]);
    expect(resolved.warnings).toEqual([
      'pin brew node: dev pins 22 and base pins 20; using 22 from dev',
    ]);
  });

  it.each([
    ['a parent with a newer format version', { version: 2 }, /base\.yaml.*version 2 is newer/s],
    [
      'a file whose name: is not its file name',
      { name: 'other' },
      /name: "other" does not match the file name "base"/,
    ],
  ])('refuses %s as the file loads', async (_label, parent, message) => {
    await file('base', parent);
    await file('dev', { extends: ['base'] });
    await expectConfigError(resolveBundle('dev', context()), message);
  });

  it.each([
    ['an absolute path', 'file', '/etc/base.yaml', /an absolute path is not allowed/],
    ['a home path', 'file', '~/base.yaml', /an absolute path is not allowed/],
    ['a URL', 'file', 'https://example.com/base.yaml', /a URL is not allowed/],
    ['a GitHub spec', 'file', 'jv-k/bundles/base', /a GitHub spec is not allowed/],
    [
      'a relative path from an inline body',
      'inline',
      './base.yaml',
      /a relative path needs a bundle file/,
    ],
  ])('refuses an extends entry that is %s', async (_label, where, entry, message) => {
    await file('base', {});
    if (where === 'file') await file('dev', { extends: [entry] });
    const ctx =
      where === 'inline'
        ? context({ definitions: { dev: inline({ extends: [entry] }) } })
        : context();
    await expectConfigError(resolveBundle('dev', ctx), message);
  });
});

describe('resolveBundle: the ladder (ADR 0062)', () => {
  it('takes an inline body over a file of the same name, warns once naming both, and reaches the file by path', async () => {
    const path = await file('base', { npm: ['from-file'] });
    const ctx = context({ definitions: { base: inline({ npm: ['from-inline'] }) } });

    const byName = await resolveBundle('base', ctx);
    expect(byName.source).toEqual({ kind: 'inline', applistPath: ctx.applistPath });
    expect(byName.flat.packages).toEqual([{ key: 'npm', name: 'from-inline', from: 'base' }]);
    expect(byName.warnings).toEqual([
      `bundle "base" is defined in 2 places; using inline in ${ctx.applistPath}, which shadows file ${path}`,
    ]);

    const byPath = await resolveBundle('./bundles/base.yaml', ctx);
    expect(byPath.source).toEqual({ kind: 'path', path });
    expect(byPath.flat.packages).toEqual([{ key: 'npm', name: 'from-file', from: 'base' }]);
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
      expect(resolved.body.description).toEqual(expect.any(String));
      expect(resolved.flat.packages.map((p) => [p.key, p.name, ...(p.id ? [p.id] : [])])).toEqual(
        packages,
      );
      expect(resolved.warnings).toEqual([]);
    },
  );

  it('lets a file of a starter bundle name shadow it, with the shadow warning (ADR 0095)', async () => {
    const path = await file('design', { brew: { casks: ['sketch'] } });

    const resolved = await resolveBundle('design', context());

    expect(resolved.source).toEqual({ kind: 'file', path });
    expect(resolved.flat.packages).toEqual([{ key: 'brew.casks', name: 'sketch', from: 'design' }]);
    expect(resolved.warnings).toEqual([
      `bundle "design" is defined in 2 places; using file ${path}, which shadows the built-in starter bundle`,
    ]);
  });

  it('reaches a starter bundle from extends, which never reaches the cache (ADR 0095)', async () => {
    await file('mine', { extends: ['design'], npm: ['tsx'] });

    const resolved = await resolveBundle('mine', context());

    expect(resolved.chain).toEqual(['design', 'mine']);
    expect(resolved.flat.packages.at(-1)).toEqual({ key: 'npm', name: 'tsx', from: 'mine' });
    expect(resolved.flat.packages[0]).toEqual({
      key: 'brew.casks',
      name: 'figma',
      from: 'design',
    });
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
