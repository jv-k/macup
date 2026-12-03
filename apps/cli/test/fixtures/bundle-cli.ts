// One mkdtemp sandbox per test for the bundle verbs as a user runs them
// (#348): HOME and the three XDG directories inside it, the applist, bundle
// files and cache entries at the paths macup reads, and `macup <args>` run
// in-process over a runner the test hands in.

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import YAML from 'yaml';
import { type State, readState, statePath, writeState } from '../../src/bundles/state';
import type { ExecRunner } from '../../src/plugins/types';
import { type MainRun, runMain } from './run-main';

/** This test's sandbox. See {@link bundleCli}. */
export interface BundleCli {
  /** The sandbox root, which is also HOME and the working directory. */
  readonly home: string;
  /** The XDG variables, all inside the sandbox. */
  readonly env: Record<string, string>;
  readonly applistPath: string;
  /** A bundle file's path in the bundles directory. */
  bundleFile(name: string): string;
  /** A cache entry's path, relative to the bundle cache. */
  cacheFile(rel: string): string;
  /** Write YAML for an object, or the text as given, creating the directory. */
  put(path: string, body: object | string): Promise<void>;
  /** The YAML file at a path, parsed. */
  yamlAt(path: string): Promise<Record<string, unknown>>;
  /** Write `state.yaml`, over an empty state. */
  state(over: Partial<State>): Promise<void>;
  /** The state file as it is on disk: undefined when there is none. */
  stateOnDisk(): Promise<State | undefined>;
  /** Run `macup <args>` over this runner. */
  run(args: readonly string[], exec: ExecRunner): Promise<MainRun>;
}

/** Registers a fresh sandbox for every test in the enclosing suite. */
export function bundleCli(): BundleCli {
  let home = '';
  let env: Record<string, string> = {};
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'macup-bundle-cli-'));
    env = {
      HOME: home,
      XDG_CONFIG_HOME: join(home, 'config'),
      XDG_STATE_HOME: join(home, 'state'),
      XDG_CACHE_HOME: join(home, 'cache'),
    };
  });
  afterEach(async () => {
    await rm(home, { recursive: true, force: true });
  });
  const put = async (path: string, body: object | string) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, typeof body === 'string' ? body : YAML.stringify(body));
  };
  return {
    get home() {
      return home;
    },
    get env() {
      return env;
    },
    get applistPath() {
      return join(home, 'config', 'macup', 'applist.yaml');
    },
    bundleFile: (name) => join(home, 'config', 'macup', 'bundles', `${name}.yaml`),
    cacheFile: (rel) => join(home, 'cache', 'macup', 'bundles', rel),
    put,
    yamlAt: async (path) => YAML.parse(await readFile(path, 'utf8')) ?? {},
    state: (over) =>
      writeState(statePath(env, home), {
        version: 1,
        provenance: [],
        residue: [],
        bundles: {},
        ...over,
      }),
    async stateOnDisk() {
      const read = await readState(statePath(env, home));
      return read.status === 'valid' ? read.state : undefined;
    },
    run: (args, exec) => runMain(args, { env, home, cwd: home, exec }),
  };
}
