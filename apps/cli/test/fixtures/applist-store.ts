// The runner-free half of `applist.ts`: write an applist into a directory and
// load a real ConfigStore over it. Kept free of vitest so the dashboard's
// render suite under bun test opens its applist the same way the vitest
// suite does (ADR 0066).

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConfigStore } from '../../src/config/store';

/** Write `yaml` as `dir/applist.yaml` and load a real store over it. */
export async function writeApplistStore(dir: string, yaml: string): Promise<ConfigStore> {
  const applistPath = join(dir, 'applist.yaml');
  await writeFile(applistPath, yaml, 'utf8');
  const loaded = new ConfigStore({ applistPath, backupDir: join(dir, 'backups') });
  await loaded.load();
  return loaded;
}
