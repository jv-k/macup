// One mkdtemp sandbox per test for the bundle verbs (#346): HOME and the
// three XDG directories inside it, an applist on disk under a real
// ConfigStore, bundle files in the bundles directory, and the state file.

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import YAML from 'yaml';
import type { BundleDeps } from '../../src/bundles/machine';
import { type State, readState, statePath, writeState } from '../../src/bundles/state';
import { bundlesDir } from '../../src/config/paths';
import type { ConfigStore } from '../../src/config/store';
import type { ExecRunner } from '../../src/plugins/types';
import { writeApplistStore } from './applist-store';

/** This test's sandbox. See {@link bundleSandbox}. */
export interface BundleSandbox {
  /** The sandbox root, which is also HOME. */
  readonly home: string;
  /** The XDG variables, all inside the sandbox. */
  readonly env: Record<string, string>;
  /** Write a bundle file into the bundles directory. */
  bundle(name: string, body: object): Promise<string>;
  /** Write the applist and load a real store over it. */
  applist(body: object): Promise<ConfigStore>;
  /** The applist as it is on disk. */
  applistOnDisk(): Promise<Record<string, unknown>>;
  /** Write `state.yaml`, over an empty state. */
  state(over: Partial<State>): Promise<void>;
  /** The state file as it is on disk: undefined when there is none. */
  stateOnDisk(): Promise<State | undefined>;
  /** The deps a bundle verb takes, over this store and runner. */
  deps(store: ConfigStore, exec: ExecRunner, over?: Partial<BundleDeps>): BundleDeps;
}

/** Registers a fresh sandbox for every test in the enclosing suite. */
export function bundleSandbox(): BundleSandbox {
  let home = '';
  let env: Record<string, string> = {};
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'macup-bundle-'));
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

  const applistPath = () => join(home, 'applist.yaml');
  return {
    get home() {
      return home;
    },
    get env() {
      return env;
    },
    async bundle(name, body) {
      const path = join(bundlesDir(env, home), `${name}.yaml`);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, YAML.stringify(body));
      return path;
    },
    applist: (body) => writeApplistStore(home, YAML.stringify(body)),
    async applistOnDisk() {
      return YAML.parse(await readFile(applistPath(), 'utf8')) ?? {};
    },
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
    deps: (store, exec, over = {}) => ({
      store,
      applistPath: applistPath(),
      env,
      home,
      cwd: home,
      ctx: {
        exec,
        log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
        signal: new AbortController().signal,
      },
      now: () => new Date('2026-12-03T12:00:00Z'),
      ...over,
    }),
  };
}

/** A brew formula as `state.yaml` records it. */
export const formula = (name: string) => ({ target: 'brew', kind: 'formula', name });

/** A provenance record for a brew formula. */
export const provenance = (name: string) => ({ ...formula(name), at: '2026-12-01T10:00:00Z' });

/** Each package's outcome in a report, by name. */
export const outcomes = (report: {
  readonly packages: readonly {
    readonly ref: { readonly name: string };
    readonly outcome: string;
  }[];
}) => Object.fromEntries(report.packages.map((p) => [p.ref.name, p.outcome]));
