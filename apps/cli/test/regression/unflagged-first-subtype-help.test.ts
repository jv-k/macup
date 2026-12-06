// #487: on a verb whose Subtype default is `first`, `--help` called the first
// *flagged* subtype "the default", while `readVerbArgs` defaults to the first
// *declared* one, flag or not. No built-in has a first subtype without a
// `flag`, so this drives `main(argv, deps)` in-process (#150) with a registry
// holding a synthetic plugin that does, and reads the help the user would see.
// The help names no backend call, and the runner has no fixtures, so nothing
// is spawned (ADR 0012).

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LogLevels, consola } from 'consola';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../../src/cli/main';
import { pluginSurface } from '../../src/cli/surface';
import { FixtureExecRunner } from '../../src/exec/fixtures';
import type { Plugin, PluginManifest } from '../../src/plugins/types';
import { captureStreams } from '../fixtures/streams';

// Isolation (T-1): never let a run read or migrate the real config.
const ENV = { MACUP_CONFIG: join(mkdtempSync(join(tmpdir(), 'macup-rt-')), 'applist.yaml') };

// The default subtype, `alpha`, declares no shortcut; `beta` does.
const synthetic: Plugin = {
  manifest: {
    id: 'synthetic',
    displayName: 'Synthetic',
    supportedOS: ['darwin'],
    requires: [],
    configKeys: ['npm', 'pnpm'],
    subtypes: [
      { id: 'alpha', kind: 'alpha', configKey: 'npm' },
      { id: 'beta', kind: 'beta', configKey: 'pnpm', flag: 'beta' },
    ],
    capabilities: {
      list: true,
      install: true,
      update: true,
      track: true,
      untrack: true,
      outdated: true,
    },
  } as PluginManifest,
  check: async () => {},
  list: async () => [],
  install: async () => {},
  update: async () => {},
};

const firstVerbs = pluginSurface(synthetic.manifest)
  .verbs.filter((v) => v.subtypeDefault === 'first')
  .map((v) => v.name);

describe('regression: --help on an unflagged first subtype (#487)', () => {
  // consola stays silent under a test runner, and citty prints a subcommand's
  // usage through it: lift it to its CLI default so the help reaches stdout.
  const level = consola.level;
  beforeEach(() => {
    consola.level = LogLevels.info;
  });
  afterEach(() => {
    consola.level = level;
  });

  it.each(firstVerbs)('`macup synthetic %s --help` calls no shortcut the default', async (verb) => {
    const deps = {
      env: ENV,
      home: '/nonexistent-home',
      exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
      registry: [synthetic],
    };
    const { result: code, stdout } = await captureStreams(
      () => main(['node', 'macup', 'synthetic', verb, '--help'], deps),
      { console: true },
    );
    expect(code).toBe(0);
    expect(stdout).toContain('--beta');
    expect(stdout).toContain('Operate on beta instead of the default.');
    expect(stdout).not.toContain('(the default');
  });
});
