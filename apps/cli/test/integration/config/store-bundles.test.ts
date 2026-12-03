// ADR 0041: the applist gains `bundles:` (adopted references) and
// `bundle-definitions:` (inline bodies), and the store reads and edits them
// through the YAML syntax tree like every other key.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigStore } from '../../../src/config/store';

let workDir: string;
let applistPath: string;
let backupDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'macup-store-bundles-'));
  applistPath = join(workDir, 'applist.yaml');
  backupDir = join(workDir, 'backups');
});

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true });
});

const APPLIST = `version: 1
# what this laptop runs
npm:
  - typescript # the compiler
pins:
  brew:
    node: "22"
    casks:
      docker: "4.30"
bundles:
  - frontend-dev # the team's
bundle-definitions:
  base:
    description: Every laptop
    npm:
      - tsx
    appstore:
      "497799835": Xcode
`;

describe('ConfigStore: bundles', () => {
  it('loads bundles, bundle-definitions and a mixed pin entry, and reads them back', async () => {
    await writeFile(applistPath, APPLIST, 'utf8');
    const store = new ConfigStore({ applistPath, backupDir });

    const found = await store.read();
    expect(found.issues).toEqual([]);
    expect(found.bundles).toEqual(['frontend-dev']);
    expect(found.bundleDefinitions.base).toMatchObject({
      description: 'Every laptop',
      npm: ['tsx'],
      appstore: { '497799835': 'Xcode' },
    });
    expect(found.pins).toEqual([
      { pluginId: 'brew', name: 'node', maxVersion: '22' },
      { pluginId: 'brew', subtype: 'casks', name: 'docker', maxVersion: '4.30' },
    ]);

    await store.load();
    expect(store.adoptedBundles()).toEqual(['frontend-dev']);
    expect(Object.keys(store.bundleDefinitions())).toEqual(['base']);
  });

  it('adopts and drops a reference with every unchanged line byte-equal, comments included', async () => {
    await writeFile(applistPath, APPLIST, 'utf8');
    const store = new ConfigStore({ applistPath, backupDir });
    await store.load();

    expect(store.adoptBundle('jv-k/bundles/base')).toBe(true);
    expect(store.adoptBundle('jv-k/bundles/base')).toBe(false);
    await store.save('bundle-install');
    expect(await readFile(applistPath, 'utf8')).toBe(
      APPLIST.replace("  - frontend-dev # the team's\n", '$&  - jv-k/bundles/base\n'),
    );

    expect(store.dropBundle('jv-k/bundles/base')).toBe(true);
    expect(store.dropBundle('jv-k/bundles/base')).toBe(false);
    await store.save('bundle-uninstall');
    expect(await readFile(applistPath, 'utf8')).toBe(APPLIST);
  });
});
