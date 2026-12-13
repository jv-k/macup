// The applist verbs as operations (#143, ADR 0054): track, untrack, pin,
// unpin, skip and unskip each run mutate then save on the store and return
// what changed and where the backup went. Driven here at that interface with
// a real ConfigStore over a mkdtemp applist, parsing the file back after each
// write, so the tests see exactly what the generated subcommands render.

import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import appstorePlugin from '../../../plugins/appstore';
import brewPlugin from '../../../plugins/brew';
import npmPlugin from '../../../plugins/npm';
import { ConfigStore } from '../../../src/config/store';
import { ErrAmbiguousPackage, ErrInvalidConfig } from '../../../src/errors';
import {
  type ApplistWriteResult,
  pinPackage,
  skipPackages,
  trackGroups,
  trackPackages,
  unpinPackage,
  unskipPackages,
  untrackPackages,
} from '../../../src/plugins/operations';

let workDir: string;
let applistPath: string;
let backupDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-applist-ops-'));
  applistPath = join(workDir, 'applist.yaml');
  backupDir = join(workDir, 'backups');
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

async function storeFrom(applist: string): Promise<ConfigStore> {
  await writeFile(applistPath, applist, 'utf8');
  const store = new ConfigStore({ applistPath, backupDir });
  await store.load();
  return store;
}

async function onDisk(): Promise<unknown> {
  return parse(await readFile(applistPath, 'utf8'));
}

async function backups(): Promise<string[]> {
  return readdir(backupDir).catch(() => []);
}

/** Asserts the write saved and narrows to that arm, so each case reads the change directly. */
function saved<T>(result: ApplistWriteResult<T>): Extract<ApplistWriteResult<T>, { saved: true }> {
  expect(result.saved).toBe(true);
  if (!result.saved) throw new Error(`save failed: ${String(result.error)}`);
  return result;
}

describe('trackPackages', () => {
  it('adds the new names under the subtype’s key, reports the rest as skipped, and backs up', async () => {
    const store = await storeFrom('brew:\n  formulas:\n    - git\n');
    const result = saved(await trackPackages(brewPlugin, store, ['git', 'jq'], 'formulas'));

    expect(result.change).toEqual({
      key: 'brew.formulas',
      added: ['jq'],
      skipped: ['git'],
      identified: [],
      ids: {},
      unmatched: [],
    });
    expect(result.changed).toBe(true);
    expect(result.backupPath).toBeDefined();
    expect(await backups()).toHaveLength(1);
    expect(await onDisk()).toMatchObject({ brew: { formulas: ['git', 'jq'] } });
  });

  it('resolves a plugin with no subtypes to its one key', async () => {
    const store = await storeFrom('npm:\n  - typescript\n');
    const result = saved(await trackPackages(npmPlugin, store, ['eslint']));

    expect(result.change).toEqual({
      key: 'npm',
      added: ['eslint'],
      skipped: [],
      identified: [],
      ids: {},
      unmatched: [],
    });
    expect(await onDisk()).toMatchObject({ npm: ['typescript', 'eslint'] });
  });

  it('writes nothing and takes no backup when every name was already tracked', async () => {
    const before = 'brew:\n  formulas:\n    - git\n';
    const store = await storeFrom(before);
    const result = saved(await trackPackages(brewPlugin, store, ['git'], 'formulas'));

    expect(result.change).toEqual({
      key: 'brew.formulas',
      added: [],
      skipped: ['git'],
      identified: [],
      ids: {},
      unmatched: [],
    });
    expect(result.changed).toBe(false);
    expect(result.backupPath).toBeUndefined();
    expect(await backups()).toEqual([]);
    expect(await readFile(applistPath, 'utf8')).toBe(before);
  });

  it('returns the save failure as a result rather than throwing', async () => {
    const store = await storeFrom('brew:\n  formulas:\n    - git\n');
    const boom = new Error('EACCES: permission denied');
    store.save = async () => {
      throw boom;
    };
    const result = await trackPackages(brewPlugin, store, ['jq'], 'formulas');

    expect(result.saved).toBe(false);
    if (result.saved) return;
    expect(result.error).toBe(boom);
  });
});

describe('untrackPackages', () => {
  it('removes the names it finds, reports the rest as missing, and backs up', async () => {
    const store = await storeFrom('brew:\n  formulas:\n    - git\n    - jq\n');
    const result = saved(await untrackPackages(brewPlugin, store, ['jq', 'curl'], 'formulas'));

    expect(result.change).toEqual({ key: 'brew.formulas', removed: ['jq'], missing: ['curl'] });
    expect(result.changed).toBe(true);
    expect(result.backupPath).toBeDefined();
    expect(await backups()).toHaveLength(1);
    expect(await onDisk()).toMatchObject({ brew: { formulas: ['git'] } });
  });

  it('writes nothing and takes no backup when no name was tracked', async () => {
    const before = 'brew:\n  formulas:\n    - git\n';
    const store = await storeFrom(before);
    const result = saved(await untrackPackages(brewPlugin, store, ['curl'], 'formulas'));

    expect(result.change).toEqual({ key: 'brew.formulas', removed: [], missing: ['curl'] });
    expect(result.changed).toBe(false);
    expect(await backups()).toEqual([]);
    expect(await readFile(applistPath, 'utf8')).toBe(before);
  });

  // ADR 0074 (#268): a request matches a tracked entry by package identity,
  // the same spelling first, and the applist's own spelling is what goes.
  it.each([
    {
      case: 'a bare name removes the tap-qualified entry',
      plugin: brewPlugin,
      applist: 'brew:\n  formulas: [user/tap/foo, git]\n',
      request: 'foo',
      removed: ['user/tap/foo'],
      left: { brew: { formulas: ['git'] } },
    },
    {
      case: 'a tap-qualified name removes the bare entry',
      plugin: brewPlugin,
      applist: 'brew:\n  formulas: [foo, git]\n',
      request: 'user/tap/foo',
      removed: ['foo'],
      left: { brew: { formulas: ['git'] } },
    },
    {
      case: 'the same spelling wins over an identity match',
      plugin: brewPlugin,
      applist: 'brew:\n  formulas: [foo, user/tap/foo]\n',
      request: 'foo',
      removed: ['foo'],
      left: { brew: { formulas: ['user/tap/foo'] } },
    },
    {
      case: 'a plugin with no identity rule matches the spelling only',
      plugin: npmPlugin,
      applist: 'npm: [user/tap/foo]\n',
      request: 'foo',
      removed: [],
      left: { npm: ['user/tap/foo'] },
    },
  ])('$case', async ({ plugin, applist, request, removed, left }) => {
    const store = await storeFrom(applist);
    const result = saved(await untrackPackages(plugin, store, [request]));

    expect(result.change.removed).toEqual(removed);
    expect(await onDisk()).toMatchObject(left);
  });

  it('refuses a name two tracked entries answer to, and writes nothing for the others', async () => {
    const before = 'brew:\n  formulas: [a/tap/foo, b/tap/foo, bar]\n';
    const store = await storeFrom(before);

    const refused = untrackPackages(brewPlugin, store, ['foo', 'bar'], 'formulas');

    await expect(refused).rejects.toThrow(ErrAmbiguousPackage);
    await expect(refused).rejects.toMatchObject({ exitCode: 1 });
    await expect(refused).rejects.toThrow(/foo.*a\/tap\/foo, b\/tap\/foo/);
    expect(await backups()).toEqual([]);
    expect(await readFile(applistPath, 'utf8')).toBe(before);
  });
});

describe('pinPackage / unpinPackage', () => {
  it('writes the flat form when no subtype is given (ADR 0035)', async () => {
    const store = await storeFrom('brew:\n  formulas:\n    - git\n');
    const result = saved(await pinPackage(brewPlugin, store, 'git', '2.40'));

    expect(result.change).toEqual({
      pluginId: 'brew',
      subtype: undefined,
      name: 'git',
      maxVersion: '2.40',
    });
    expect(result.changed).toBe(true);
    expect(await onDisk()).toMatchObject({ pins: { brew: { git: '2.40' } } });
  });

  it('writes the subtype form when a subtype is given (ADR 0035)', async () => {
    const store = await storeFrom('brew:\n  casks:\n    - docker\n');
    const result = saved(await pinPackage(brewPlugin, store, 'docker', '4.0', 'casks'));

    expect(result.change).toMatchObject({ pluginId: 'brew', subtype: 'casks', name: 'docker' });
    expect(await onDisk()).toMatchObject({ pins: { brew: { casks: { docker: '4.0' } } } });
  });

  it('re-pinning a name to its current ceiling writes nothing and takes no backup', async () => {
    const before = 'pins:\n  brew:\n    git: "2.40"\n';
    const store = await storeFrom(before);
    const result = saved(await pinPackage(brewPlugin, store, 'git', '2.40'));

    expect(result.change).toMatchObject({ name: 'git', maxVersion: '2.40' });
    expect(result.changed).toBe(false);
    expect(result.backupPath).toBeUndefined();
    expect(await backups()).toEqual([]);
    expect(await readFile(applistPath, 'utf8')).toBe(before);
  });

  it('unpin removes the ceiling from the form it was written in', async () => {
    const store = await storeFrom('pins:\n  brew:\n    casks:\n      docker: "4.0"\n');
    const result = saved(await unpinPackage(brewPlugin, store, 'docker', 'casks'));

    expect(result.change).toEqual({ pluginId: 'brew', subtype: 'casks', name: 'docker' });
    expect(result.changed).toBe(true);
    expect(await onDisk()).toMatchObject({ pins: { brew: { casks: {} } } });
  });

  it('unpin of a name with no pin writes nothing and takes no backup', async () => {
    const before = 'pins:\n  brew:\n    git: "2.40"\n';
    const store = await storeFrom(before);
    const result = saved(await unpinPackage(brewPlugin, store, 'jq'));

    expect(result.changed).toBe(false);
    expect(await backups()).toEqual([]);
    expect(await readFile(applistPath, 'utf8')).toBe(before);
  });
});

describe('skipPackages / unskipPackages', () => {
  it('writes the flat list when no subtype is given (ADR 0035)', async () => {
    const store = await storeFrom('npm:\n  - typescript\n');
    const result = saved(await skipPackages(npmPlugin, store, ['typescript', 'eslint']));

    expect(result.change).toEqual({
      pluginId: 'npm',
      subtype: undefined,
      names: ['typescript', 'eslint'],
    });
    expect(result.changed).toBe(true);
    expect(await onDisk()).toMatchObject({ skip: { npm: ['typescript', 'eslint'] } });
  });

  it('writes the subtype list when a subtype is given (ADR 0035)', async () => {
    const store = await storeFrom('brew:\n  casks:\n    - docker\n');
    const result = saved(await skipPackages(brewPlugin, store, ['docker'], 'casks'));

    expect(result.change).toEqual({ pluginId: 'brew', subtype: 'casks', names: ['docker'] });
    expect(await onDisk()).toMatchObject({ skip: { brew: { casks: ['docker'] } } });
  });

  it('rethrows the store’s either/or refusal when the forms would mix (ADR 0035)', async () => {
    const store = await storeFrom('skip:\n  brew:\n    - docker\n');
    const attempt = skipPackages(brewPlugin, store, ['wireshark'], 'casks');
    await expect(attempt).rejects.toBeInstanceOf(ErrInvalidConfig);
    await expect(attempt).rejects.toMatchObject({ exitCode: 1 });
  });

  it('skip of names already skipped writes nothing and takes no backup', async () => {
    const before = 'skip:\n  npm:\n    - typescript\n';
    const store = await storeFrom(before);
    const result = saved(await skipPackages(npmPlugin, store, ['typescript']));

    expect(result.changed).toBe(false);
    expect(await backups()).toEqual([]);
    expect(await readFile(applistPath, 'utf8')).toBe(before);
  });

  it('unskip removes the names from the form they were written in', async () => {
    const store = await storeFrom('skip:\n  brew:\n    casks:\n      - docker\n      - firefox\n');
    const result = saved(await unskipPackages(brewPlugin, store, ['docker'], 'casks'));

    expect(result.change).toEqual({ pluginId: 'brew', subtype: 'casks', names: ['docker'] });
    expect(result.changed).toBe(true);
    expect(await onDisk()).toMatchObject({ skip: { brew: { casks: ['firefox'] } } });
  });

  it('unskip of a name never skipped writes nothing and takes no backup', async () => {
    const before = 'skip:\n  npm:\n    - typescript\n';
    const store = await storeFrom(before);
    const result = saved(await unskipPackages(npmPlugin, store, ['eslint']));

    expect(result.changed).toBe(false);
    expect(await backups()).toEqual([]);
    expect(await readFile(applistPath, 'utf8')).toBe(before);
  });
});

describe('trackGroups', () => {
  // Catches a Dashboard track or first-run setup that drops the id the
  // backend listed, which leaves the App Store app name-only (#730).
  it('writes the id each group carries beside its name', async () => {
    const store = await storeFrom('notify: true\n');
    const result = await trackGroups(store, [
      { plugin: appstorePlugin, names: ['GarageBand'], ids: { GarageBand: '682658836' } },
    ]);
    expect(result.saved).toBe(true);
    expect(await readFile(applistPath, 'utf8')).toContain(
      'appstore:\n  - { name: GarageBand, id: 682658836 }\n',
    );
  });
});
