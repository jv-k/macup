// A plugin's setting as the Settings window writes it (ADR 0099): enabled,
// enabled and out of `all`, or disabled. Driven at the operation with a real
// ConfigStore over a mkdtemp applist, parsing the file back after each write.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ConfigStore } from '../../../src/config/store';
import {
  type PluginSetting,
  pluginSetting,
  writePluginSetting,
} from '../../../src/plugins/operations';

let workDir: string;
let applistPath: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-plugin-setting-'));
  applistPath = join(workDir, 'applist.yaml');
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

async function storeFrom(applist: string): Promise<ConfigStore> {
  await writeFile(applistPath, applist, 'utf8');
  const store = new ConfigStore({ applistPath, backupDir: join(workDir, 'backups') });
  await store.load();
  return store;
}

describe('writePluginSetting', () => {
  it.each<[string, string, PluginSetting, unknown]>([
    [
      'disabling adds the id to plugins.disabled',
      'version: 1\npip: [black]\n',
      'disabled',
      { version: 1, pip: ['black'], plugins: { disabled: ['pip'] } },
    ],
    [
      'enabling takes the id out, and the emptied block with it',
      'version: 1\npip: [black]\nplugins:\n  disabled: [pip]\n',
      'enabled',
      { version: 1, pip: ['black'] },
    ],
    [
      'out of all enables the plugin and lists it under skip.all',
      'version: 1\npip: [black]\nplugins:\n  disabled: [pip]\n',
      'not-in-all',
      { version: 1, pip: ['black'], skip: { all: ['pip'] } },
    ],
    [
      'enabling from out of all takes it off skip.all',
      'version: 1\npip: [black]\nskip:\n  all: [pip]\n',
      'enabled',
      { version: 1, pip: ['black'], skip: { all: [] } },
    ],
  ])('%s', async (_name, applist, setting, written) => {
    const store = await storeFrom(applist);

    const result = await writePluginSetting(store, 'pip', setting);

    expect(result).toMatchObject({ saved: true, changed: true });
    expect(parse(await readFile(applistPath, 'utf8'))).toEqual(written);
    expect(pluginSetting(store, 'pip')).toBe(setting);
  });

  // Catches a failed write that leaves the change staged, so the window shows a
  // setting the file never took and the next save writes it.
  it('returns a failed save as a result and leaves the setting as it was', async () => {
    const applist = 'version: 1\npip: [black]\n';
    const store = await storeFrom(applist);
    store.save = async () => {
      throw new Error('EACCES: permission denied');
    };

    const result = await writePluginSetting(store, 'pip', 'disabled');

    expect(result).toMatchObject({ saved: false, error: new Error('EACCES: permission denied') });
    expect(pluginSetting(store, 'pip')).toBe('enabled');
    expect(await readFile(applistPath, 'utf8')).toBe(applist);
  });
});
