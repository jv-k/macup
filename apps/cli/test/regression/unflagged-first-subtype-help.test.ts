// #487: on a verb whose Subtype default is `first`, `--help` called the first
// *flagged* subtype "the default", while `readVerbArgs` defaults to the first
// *declared* one, flag or not. No built-in has a first subtype without a
// `flag`, so this drives `main` in-process (#150) through `runMain` with a
// registry holding a synthetic plugin that does, and reads the help the user
// would see. The help names no backend call, and the runner has no fixtures,
// so nothing is spawned (ADR 0012).

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LogLevels, consola } from 'consola';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Plugin, PluginManifest } from '../../src/plugins/types';
import { runMain } from '../fixtures/run-main';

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

// The verbs whose Subtype default is `first` (`cli/surface.ts`), named here
// rather than derived from the surface, so a change there cannot empty the table.
const FIRST_VERBS = ['install', 'update', 'track', 'untrack'];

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

  it.each(FIRST_VERBS)(
    '`macup synthetic %s --help` calls no shortcut the default',
    async (verb) => {
      const { code, stdout } = await runMain(['synthetic', verb, '--help'], {
        env: ENV,
        fixtures: [],
        onPath: [],
        registry: [synthetic],
      });
      expect(code).toBe(0);
      expect(stdout).toContain('--beta');
      expect(stdout).toContain('Operate on beta instead of the default.');
      expect(stdout).not.toContain('(the default');
    },
  );
});
