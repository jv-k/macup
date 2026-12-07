// #508: the verbs that printed with a raw console.log write through the ui/log
// seam (docs/CODING_STANDARDS.md, "CLI / UX discipline"). Under the json bit
// the seam moves a human line to stderr and keeps a payload on stdout, so the
// stream a line reaches shows which helper wrote it (ADR 0086).

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CommandDef, runCommand } from 'citty';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { printVersionSplash } from '../../../src/cli/help';
import type { CliDeps } from '../../../src/cli/types';
import { buildCheckCommand } from '../../../src/commands/check';
import { runCleanupAction } from '../../../src/commands/cleanup';
import { runCompletions } from '../../../src/commands/completions';
import { runConfig } from '../../../src/commands/config';
import { buildInitCommand, renderInitSnippet } from '../../../src/commands/init';
import { runInstallCompletions } from '../../../src/commands/install-completions';
import { runLogo } from '../../../src/commands/logo';
import { runPlugins } from '../../../src/commands/plugins';
import { runRestoreAction } from '../../../src/commands/restore';
import { runUndoAction } from '../../../src/commands/undo';
import { completionScript } from '../../../src/completions';
import { underJson } from '../../fixtures/json-output';
import { captureStreams } from '../../fixtures/streams';

const EXEC = {
  run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
  onPath: () => false,
};
const LOG = { info() {}, warn() {}, error() {}, debug() {} };
// A fresh sandbox per test (docs/TESTING_STRATEGY.md): its home takes the
// completion script install-completions writes, and its config dir does not
// exist, so every verb below has nothing to scan, restore or prompt for, and
// prints one report.
function sandbox(home: string): CliDeps {
  const missing = join(home, 'no-config');
  return {
    registry: [],
    color: false,
    platform: 'darwin',
    env: {},
    home,
    exec: EXEC,
    log: LOG,
    signal: new AbortController().signal,
    pluginContext: { exec: EXEC, log: LOG, signal: new AbortController().signal },
    resolvePaths: () => ({
      applistPath: join(missing, 'applist.yaml'),
      configDir: missing,
      backupDir: join(missing, 'backups'),
      source: 'home-macup' as const,
      explicit: false,
    }),
    getStore: async () => ({
      list: () => [],
      add: () => ({ added: [], skipped: [] }),
      save: async () => ({ changed: false }),
    }),
  } as unknown as CliDeps;
}

let deps: CliDeps;
const savedExitCode = process.exitCode;
beforeEach(() => {
  deps = sandbox(mkdtempSync(join(tmpdir(), 'macup-508-')));
});
afterEach(() => {
  rmSync(deps.home, { recursive: true, force: true });
  process.exitCode = savedExitCode;
  vi.restoreAllMocks();
});

async function run(def: unknown, rawArgs: string[]): Promise<void> {
  await runCommand(def as CommandDef, { rawArgs });
}

describe('under the json bit, the ui/log seam places each verb’s output (#508)', () => {
  it.each([
    { verb: 'init', write: () => run(buildInitCommand(deps), []), line: /no packages/i },
    { verb: 'logo', write: () => runLogo({}, deps), line: /\S/ },
    { verb: 'check', write: () => run(buildCheckCommand(deps), []), line: /up to date/ },
    { verb: 'plugins', write: () => runPlugins({}, deps, []), line: /all/ },
    { verb: 'config', write: () => runConfig({}, deps), line: /no-config/ },
    { verb: '--version', write: async () => printVersionSplash(deps), line: /macup/ },
    {
      verb: 'install-completions',
      write: () => runInstallCompletions({ shell: 'zsh' }, deps),
      line: /wrote /,
    },
    { verb: 'cleanup', write: () => runCleanupAction({}, deps), line: /No backups found/ },
    { verb: 'restore', write: () => runRestoreAction({}, deps), line: /No backups found/ },
    { verb: 'undo', write: () => runUndoAction({}, deps), line: /No backups found/ },
  ])('macup $verb prints its human lines on stderr', async ({ write, line }) => {
    const { stdout, stderr } = await underJson(() => captureStreams(write, { console: true }));
    expect(stdout).toBe('');
    expect(stderr).toMatch(line);
  });

  it.each([
    {
      verb: 'completions zsh',
      write: () => runCompletions({ shell: 'zsh' }, deps),
      payload: `${completionScript('zsh', [])}\n`,
    },
    {
      verb: 'init zsh',
      write: () => run(buildInitCommand(deps), ['zsh']),
      payload: renderInitSnippet('zsh'),
    },
  ])('macup $verb keeps its payload on stdout, byte for byte', async ({ write, payload }) => {
    const { stdout, stderr } = await underJson(() => captureStreams(write, { console: true }));
    expect({ stdout, stderr }).toEqual({ stdout: payload, stderr: '' });
  });
});
